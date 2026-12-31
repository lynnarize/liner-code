/*
  The engine's front door, on 127.0.0.1 only:
  - GET  /events   a stream of EngineEvents (newline-delimited JSON), starting with a snapshot
  - POST /rpc      { method, params } → { ok, result } or { ok: false, error }
  - POST /surface  { tool, args } from an agent's Liner Code tools (mcp.ts), with that session's
                   own key (x-liner-surface), which reaches its surfaces and nothing else
  - POST /outside  { tool, args } from an agent outside Liner Code (outside.ts), with the key in
                   outside.json (x-liner-outside), only while that's on in Settings
  - ANY  /dsh/<token>/…  a ported DeepSeek Harness plugin's own program and pictures, for its
                   frame alone: the token, made for this run, stands in for the app's (dsh-hosts.ts)
  - POST /promo/v1/chat/completions, GET /promo/v1/models  the promo's model, for OpenCode, with a
                   key made for this run: sent on to Liner Code's site with the voucher (promo.ts)
  - POST /wake/<id>  a bot's wait ended by a command on this computer (bot-wakes.ts): the wait's own key, from its 0600 file, in
                   x-liner-wake, stands in for the app's token; it wakes that one wait once, and nothing else
  - GET  /apps/signed-in  the person's browser, back from signing in to Composio (apps-composio/account.ts): no token, as a browser
                   opens it. It answers only while a sign-in waits, to that sign-in's own word, once, with one plain page
  - ANY  /remote/<server id>/…  the window reaching one of the Mac's servers (servers.ts): with the app's token, passed on
                   through that server's tunnel with the server's own token in its place, only to servers in the Mac's list
  - GET  /desk/<bot>/live, POST /desk/<bot>/hand  a bot's computer as a window watches it, and the person's mouse and keys there, with
                   the app's token and that window's own view (desk/service.ts)
  - GET  /voice/<file>  a language speech is written down in, for the window that listens (voice.ts), with the app's token
  - GET  /*        the built app, when there is one
  Every other request carries the token the shell made (x-liner-token), so other apps and web
  pages on this machine can't drive your agents.

  A server's engine (LINER_SERVER, server-mode.ts) answers the same on a Unix socket in a 0700 folder of its home too, the only
  thing the Mac's tunnel reaches. Requests there come from the Mac's engine, which names 127.0.0.1 as their Host.
*/
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { chmodSync, createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { timingSafeEqual } from "node:crypto";
import { PANEL_FRAME, checkConnections, panelFrame, rpcErrorCode, type EngineEvent, type Snapshot } from "../../contracts/src/index.ts";
import type { Store } from "./store.ts";
import { PROMO_PATH } from "./promo.ts";

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".json": "application/json", ".wasm": "application/wasm", ".ico": "image/x-icon" };

type Api = { call(method: string, params: unknown): Promise<unknown>; ready: Promise<unknown> };
type Hooks = (id: string, key: string, body: unknown, headers: Record<string, string>) => boolean;
/** `gone`: the caller let go of the call before its answer (its tool cancelled it, or its MCP server went away). */
/** `client`: the name a terminal agent gave the stdio server (outside.ts), for Liner MCP's list of apps. */
type Surface = (key: string, tool: string, args: Record<string, unknown>, gone?: AbortSignal, client?: string) => Promise<unknown> | null;
type Outside = Surface;
/** A panel being checked out of sight (agent-tools.ts): its page, its bridge's calls, its report, and word once it has settled. */
type Check = { open(token: string): boolean; page(token: string): string | null; call(token: string, body: Record<string, unknown>): Promise<unknown>; report(token: string, body: unknown): void; settle(token: string): Promise<void> };
/** A ported plugin's request: true when it was its to answer. */
type Dsh = (token: string, rest: string, search: string, req: IncomingMessage, res: ServerResponse) => boolean;
/** The promo's relay (promo.ts): `rest` is what follows /promo/v1. */
type Promo = (rest: string, req: IncomingMessage, res: ServerResponse) => Promise<void>;
/** A bot's waits (bot-wakes.ts): whether a key may wake a wait, as an HTTP status, asked before the body is read; then the wake. */
type Wake = { knows(id: string, key: string): number; woke(id: string, said: string): number };
/** The browser back from a sign-in at Composio: the page to show, or nothing while none waits. */
type SignedIn = (q: URLSearchParams) => Promise<{ status: number; headers: Record<string, string>; html: string } | undefined>;
type DeskDoor = { stream(res: ServerResponse, botId: string, view: string): void; hand(req: IncomingMessage, res: ServerResponse, botId: string, view: string): Promise<void> };
/** The most a wait's command may send. */
const WAKE_BYTES = 4096;
/**
  The window's request for one of the Mac's servers (servers.ts proxy), its token already checked here: `rest` is the path that
  follows /remote/<id>/ (`rpc`, `events`), still escaped as it came; a query stays on req.url. It answers `res` itself.
*/
export type Remote = (req: IncomingMessage, res: ServerResponse, id: string, rest: string) => void;
/** A Host a request through a server's socket may name: the Mac's engine passes 127.0.0.1 on, with its own port or none. */
const SOCKET_HOST = /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/;
/** What goes beside a move's bundle holds a Telegram token and customers' words (move-along.ts), and a sign-in of the person's Vault goes to a page on the server (desk/): given and taken only between two engines. */
const BETWEEN = new Set(["move.carry", "move.take", "move.copy", "move.copyChats", "desk.site", "desk.fill"]);

/** How long the stream gathers lines before one write to each app: a token streamed is an event, and twenty sessions streaming are a thousand a second. */
export const BATCH_MS = 16;
/**
  What may wait unread for one app before it's let go: one that stopped reading (a frozen window) reconnects to a fresh snapshot
  instead of filling the engine's memory. One big piece on its way (its own first snapshot) isn't counted against it.
*/
export const BEHIND_BYTES = 4 * 1024 * 1024;
/** The most a panel check's report (twenty errors and blocked hosts kept) or one of its bridge calls may send: room for a storage.set of a panel's whole 1 MB (addons.ts STORAGE_MAX). */
const CHECK_BYTES = 2 * 1024 * 1024;

/** `alone`: the last app's event stream closed, so no window is open to let go of what it watched (a reload never says off). */
export function startServer(o: { store: Store; api: Api; snapshot: () => Promise<Snapshot>; token: string; port: number; ui?: string; hooks?: Hooks; surface?: Surface; outside?: Outside; /** Whether a key is one of ours, asked before a call's body is read: a caller without one isn't worth 64 MB of reading. Unset: the call itself says. */ knows?: { surface(key: string): boolean; outside(key: string): boolean }; check?: Check; dsh?: Dsh; promo?: Promo; wake?: Wake; desk?: DeskDoor; signedIn?: SignedIn; alone?: () => void; /** A server's engine: the socket path it answers on too (server-mode.ts serverSocket, its folder 0700 and emptied already). */ socket?: string; /** The Mac's servers, reached at /remote/<id>/… (servers.ts). */ remote?: Remote; /** Where a language's pack is kept, by its file's name, once it is here (voice.ts). */ voice?: (file: string) => string | undefined }) {
  const { store, api, token } = o;
  const clients = new Set<ServerResponse>();
  /** Clients whose snapshot is being taken: what's sent meanwhile waits, numbered, until it's written. */
  const waiting = new Map<ServerResponse, { seq: number; line: string }[]>();
  /** Lines for each app since the last write, each whole and numbered as it was made, sent together every BATCH_MS. Gathered, never merged. */
  const out = new Map<ServerResponse, string[]>();
  /**
    The size of one piece on its way to an app that is big by itself (the first snapshot, a long session's items): the engine made it,
    so it isn't what the app is behind by until it has left. One at a time, so an app that never reads is still let go.
  */
  const whole = new Map<ServerResponse, number>();
  const put = (res: ServerResponse, text: string) => {
    const size = Buffer.byteLength(text);
    if (size < BEHIND_BYTES / 4 || whole.has(res)) return void res.write(text);
    whole.set(res, size);
    // As bytes: a socket counts what waits in it by a string's letters, which are fewer than its bytes.
    res.write(Buffer.from(text), () => whole.delete(res));
  };
  let batch: NodeJS.Timeout | undefined;
  const flush = () => {
    clearTimeout(batch);
    batch = undefined;
    for (const [res, lines] of out) {
      out.delete(res);
      if (res.destroyed) continue;
      // An app that has stopped reading: let go, so it comes back to a snapshot rather than the engine holding all it missed.
      if (res.writableLength - (whole.get(res) ?? 0) > BEHIND_BYTES) {
        res.destroy();
        continue;
      }
      put(res, lines.join(""));
    }
  };
  store.on((e: EngineEvent) => {
    // A session of the person's Mac that goes on on this server is that Mac's to show (contracts/src/trips.ts).
    if (e.type === "thread" && e.thread.guest) return;
    const line = `${JSON.stringify({ ...e, seq: store.seq })}\n`;
    for (const res of clients) {
      const held = waiting.get(res);
      if (held) held.push({ seq: store.seq, line });
      else {
        const lines = out.get(res);
        if (lines) lines.push(line);
        else out.set(res, [line]);
        batch ??= setTimeout(flush, BATCH_MS);
      }
    }
  });

  const authed = (req: IncomingMessage) => {
    const got = Buffer.from(String(req.headers["x-liner-token"] ?? ""));
    const want = Buffer.from(token);
    return got.length === want.length && timingSafeEqual(got, want);
  };

  /**
    A request for this server itself. A web page that points a name of its own at 127.0.0.1 (DNS rebinding) sends that name
    as its Host, and would be read as the app's own origin: only this address is answered, as the Browser's proxy does
    (proxy.ts addressed).
  */
  const addressed = (host?: string) => {
    const a = server.address();
    const port = typeof a === "object" && a ? a.port : -1;
    return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
  };

  const body = async (req: IncomingMessage, max = 64 * 1024 * 1024) => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > max) throw new Error("That's too large to send.");
      chunks.push(c as Buffer);
    }
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  };

  const answer = (socket: boolean) => (req: IncomingMessage, res: ServerResponse) => {
    // Whatever goes wrong below, the caller gets an answer: left alone, it would wait for good.
    void handle(req, res, socket).catch((e) => {
      console.error("[server]", e);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  };
  const server = createServer(answer(false));
  // A server's socket: no web page can reach it (a browser opens no Unix socket), only the Mac's engine through the tunnel, or
  // the person's own account here, which can read the token file anyway.
  const sock = o.socket ? createServer(answer(true)) : undefined;

  const handle = async (req: IncomingMessage, res: ServerResponse, socket = false) => {
    const url = URL.parse(req.url ?? "/", "http://localhost");
    // "//" and the like aren't addresses at all.
    if (!url) return void res.writeHead(400).end("Bad request");
    if (socket ? !SOCKET_HOST.test(String(req.headers.host ?? "")) : !addressed(req.headers.host)) return void res.writeHead(403).end("Forbidden");
    if (url.pathname === "/events" || url.pathname === "/rpc") {
      if (!authed(req)) {
        res.writeHead(401).end("Unauthorized");
        return;
      }
      if (url.pathname === "/events") {
        res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store", "x-accel-buffering": "no" });
        // Listening before the snapshot is taken, so nothing sent while it's taken is lost; what it already holds isn't sent twice.
        clients.add(res);
        waiting.set(res, []);
        // Dropped on close from the start: an app that leaves while the snapshot is taken (a reload while the tools are found) isn't kept.
        let beat: NodeJS.Timeout | undefined;
        const drop = () => {
          clearInterval(beat);
          const was = clients.delete(res);
          waiting.delete(res);
          out.delete(res);
          whole.delete(res);
          // Once, as the last one goes: with two windows, one reloading keeps its count until both have closed.
          if (was && clients.size === 0) o.alone?.();
        };
        res.on("close", drop);
        let snapshot: Snapshot;
        try {
          snapshot = await o.snapshot();
        } catch {
          drop();
          return void res.end();
        }
        if (res.destroyed) return drop();
        put(res, `${JSON.stringify({ type: "hello", snapshot })}\n`);
        for (const x of waiting.get(res) ?? []) if (x.seq > (snapshot.seq ?? 0)) res.write(x.line);
        waiting.delete(res);
        // A heartbeat keeps the stream open and lets the app notice a dead engine.
        beat = setInterval(() => res.write("\n"), 15000);
        return;
      }
      // A JSON call only. A web page can send a plain-text or form post to any address without asking first, and the dev
      // server's proxy adds the token to whatever it passes on (ui/vite.config.ts); a JSON one needs the browser to ask
      // first, and nothing here answers that ask with a yes. Every caller of ours sends JSON.
      if (!/^application\/json\s*(;|$)/i.test(String(req.headers["content-type"] ?? ""))) return void res.writeHead(415).end("Unsupported Media Type");
      try {
        const { method, params } = await body(req);
        // The Mac's own calls through a tunnel say that they are, and what it passes on for a window never does (servers.ts callSocket, proxy).
        if (BETWEEN.has(String(method)) && !(socket && req.headers["x-liner-engine"] === "1")) throw new Error("That is only between two of your computers.");
        const result = await api.call(String(method), params);
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, result: result ?? null }));
      } catch (e) {
        const code = rpcErrorCode(e);
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e), ...(code ? { code } : {}) }));
      }
      return;
    }
    // One of the Mac's servers, for the window: the app's token as for /rpc, then the servers pass it on to one in their list.
    const remote = /^\/remote\/([\w-]{1,64})\/(.*)$/.exec(url.pathname);
    if (remote && o.remote) {
      if (!authed(req)) return void res.writeHead(401).end("Unauthorized");
      return o.remote(req, res, remote[1], remote[2]);
    }
    // A bot's computer, for a window that watches it: what its screen shows, and the hand of the person who took control (desk/service.ts).
    const desk = /^\/desk\/([\w-]{1,80})\/(live|hand)$/.exec(url.pathname);
    if (desk && o.desk) {
      if (!authed(req)) return void res.writeHead(401).end("Unauthorized");
      const view = url.searchParams.get("view") ?? "";
      if (desk[2] === "live" && req.method === "GET") return o.desk.stream(res, desk[1], view);
      if (desk[2] === "hand" && req.method === "POST") return o.desk.hand(req, res, desk[1], view);
      return void res.writeHead(405).end();
    }
    // A language's pack, whole and checked, read by the window's listener (ui/src/app/voice/listener.ts).
    const pack = /^\/voice\/([\w.-]{1,80})$/.exec(url.pathname);
    if (pack && o.voice) {
      if (!authed(req)) return void res.writeHead(401).end("Unauthorized");
      if (req.method !== "GET") return void res.writeHead(405).end();
      const file = o.voice(pack[1]);
      if (!file) return void res.writeHead(404).end("Not found");
      res.writeHead(200, { "content-type": "application/gzip", "content-length": statSync(file).size, "cache-control": "no-store" });
      // The window may let go half way, or the file go: the answer ends, and nothing else does.
      return void createReadStream(file).on("error", () => res.destroy()).pipe(res);
    }
    if ((url.pathname === "/surface" || url.pathname === "/outside") && req.method === "POST") {
      const outside = url.pathname === "/outside";
      const take = outside ? o.outside : o.surface;
      if (!take) return void res.writeHead(404).end();
      const key = String(req.headers[outside ? "x-liner-outside" : "x-liner-surface"] ?? "");
      // The key first: any page in a browser can post here, and its body is read only once it has shown a key of ours.
      if (o.knows && !(outside ? o.knows.outside(key) : o.knows.surface(key))) return void res.writeHead(401).end("Unauthorized");
      try {
        const { tool, args, client } = (await body(req)) as { tool?: string; args?: Record<string, unknown>; client?: unknown };
        const gone = new AbortController();
        res.on("close", () => res.writableEnded || gone.abort());
        const work = take(key, String(tool ?? ""), args ?? {}, gone.signal, typeof client === "string" ? client : undefined);
        if (!work) return void res.writeHead(401).end("Unauthorized");
        // A call can wait on you (an add-on's install card) for minutes: the answer starts at once and a
        // space goes every 20 seconds, which JSON reads past, so the caller's fetch doesn't give up on it.
        res.writeHead(200, { "content-type": "application/json" });
        res.flushHeaders();
        const beat = setInterval(() => res.write(" "), 20_000);
        const done = (b: unknown) => (clearInterval(beat), res.end(JSON.stringify(b)));
        await work.then(
          (result) => done({ ok: true, result }),
          (e: unknown) => done({ ok: false, error: e instanceof Error ? e.message : String(e) }),
        );
      } catch (e) {
        if (!res.headersSent) res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }));
      }
      return;
    }
    // A routine's webhook: its own secret in the URL stands in for the app's token.
    // A panel drawn for its agent to look at (addon_check): the token is its own, made for that one
    // check. The page is its own host, so it reaches itself, and its srcdoc frame inherits the allowlist.
    const check = /^\/addon-check\/([a-f0-9]{36})(?:\/(call|report|settle))?$/.exec(url.pathname);
    if (check && o.check) {
      const [, tok, part] = check;
      // Any page can post here: the body is read only for a check that is open, and a report or a bridge call is small.
      if ((part === "call" || part === "report") && req.method === "POST" && !o.check.open(tok)) return void res.writeHead(404).end();
      try {
        if (!part && req.method === "GET") {
          const page = o.check.page(tok);
          if (!page) return void res.writeHead(404).end();
          return void res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; font-src data:; connect-src 'self'; frame-src 'self' about:; child-src about:", "connection-allowlist": checkConnections(`http://${req.headers.host}`) }).end(page);
        }
        if (part === "settle" && req.method === "GET") {
          await o.check.settle(tok);
          return void res.writeHead(200, { "content-type": "image/gif", "cache-control": "no-store" }).end(Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"));
        }
        if (part === "call" && req.method === "POST") {
          const r = await o.check.call(tok, (await body(req, CHECK_BYTES)) as Record<string, unknown>);
          return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(r));
        }
        if (part === "report" && req.method === "POST") {
          o.check.report(tok, await body(req, CHECK_BYTES));
          return void res.writeHead(204).end();
        }
      } catch (e) {
        return void res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }));
      }
      return void res.writeHead(405).end();
    }
    // A bot's wait, ended by its command: the wait's key first, then at most a few kilobytes of what the command said.
    const wake = /^\/wake\/([\w-]{1,64})$/.exec(url.pathname);
    if (wake && o.wake) {
      if (req.method !== "POST") return void res.writeHead(405).end();
      const status = o.wake.knows(wake[1], String(req.headers["x-liner-wake"] ?? ""));
      if (status !== 200) return void res.writeHead(status).end();
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const c of req) {
        size += (c as Buffer).length;
        if (size > WAKE_BYTES) return void res.writeHead(413).end("That's too large to send.");
        chunks.push(c as Buffer);
      }
      return void res.writeHead(o.wake.woke(wake[1], Buffer.concat(chunks).toString("utf8"))).end();
    }
    // Back from Composio's sign-in, in the person's browser. Never on a server's socket, whose browser isn't theirs.
    if (url.pathname === "/apps/signed-in") {
      const page = req.method === "GET" && !socket ? await o.signedIn?.(url.searchParams) : undefined;
      if (!page) return void res.writeHead(404, { "cache-control": "no-store" }).end("Not found");
      return void res.writeHead(page.status, page.headers).end(page.html);
    }
    const hook = /^\/hooks\/r\/([\w-]+)$/.exec(url.pathname);
    if (hook && req.method === "POST" && o.hooks) {
      let payload: unknown = {};
      try {
        payload = await body(req);
      } catch {
        // not JSON: the routine gets an empty body
      }
      const ok = o.hooks(hook[1], url.searchParams.get("key") ?? "", payload, Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])));
      res.writeHead(ok ? 200 : 404, { "content-type": "application/json" }).end(JSON.stringify({ ok }));
      return;
    }
    // The promo's model, for OpenCode: its key, this run's, is checked before anything is read (promo.ts).
    if (o.promo && (url.pathname === PROMO_PATH || url.pathname.startsWith(`${PROMO_PATH}/`))) return o.promo(url.pathname.slice(PROMO_PATH.length), req, res);
    // A ported DeepSeek Harness plugin's frame reaching its own program or pictures, by its token.
    const dsh = /^\/dsh\/([a-f0-9]{32})\/(.*)$/.exec(url.pathname);
    if (dsh && o.dsh) {
      if (o.dsh(dsh[1], dsh[2], url.search, req, res)) return;
      return void res.writeHead(404).end("Not found");
    }
    // The empty frame a panel is written into: it's asked for by the page, so without the token.
    if (url.pathname === PANEL_FRAME && req.method === "GET") {
      const frame = panelFrame(url.searchParams.get("network"), `http://${req.headers.host}`, url.searchParams.get("dsh"));
      if (!frame) return void res.writeHead(400).end("Bad request");
      return void res.writeHead(200, frame.headers).end(frame.html);
    }
    if (url.pathname === "/health") {
      res.writeHead(200).end("ok");
      return;
    }
    // The app itself.
    if (o.ui && existsSync(o.ui)) {
      let path: string;
      try {
        path = decodeURIComponent(url.pathname);
      } catch {
        // A broken %-escape: answered, not left hanging.
        return void res.writeHead(400).end("Bad request");
      }
      const rel = normalize(path).replace(/^(\.\.[/\\])+/, "");
      let file = join(o.ui, rel);
      if (!file.startsWith(o.ui) || !existsSync(file) || statSync(file).isDirectory()) file = join(o.ui, "index.html");
      const type = TYPES[extname(file)] ?? "application/octet-stream";
      const cache = file.includes(`${join(o.ui, "assets")}`) ? "public, max-age=31536000, immutable" : "no-cache";
      res.writeHead(200, { "content-type": type, "cache-control": cache }).end(readFileSync(file));
      return;
    }
    res.writeHead(404).end("Not found");
  };

  const onSocket = new Promise<void>((done, fail) => {
    if (!sock || !o.socket) return done();
    const path = o.socket;
    sock.once("error", fail);
    sock.listen(path, () => {
      // Only the person's own account may connect, whatever the folder's mode (it is 0700 too).
      chmodSync(path, 0o600);
      done();
    });
  });
  return new Promise<{ port: number; close: () => void; windows: () => number }>((resolve, reject) => {
    server.once("listening", async () => {
      try {
        await onSocket;
      } catch (e) {
        server.close();
        return reject(e);
      }
      const addr = server.address();
      resolve({
        port: typeof addr === "object" && addr ? addr.port : o.port,
        // How many apps are reading the events now: Scan new PRs only looks while one is (security-watch.ts).
        windows: () => clients.size,
        close: () => {
          flush();
          for (const c of clients) c.end();
          server.close();
          sock?.close();
        },
      });
    });
    // The port asked for is taken (another copy, or something else on it): any free one will do.
    server.once("error", (e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" && o.port ? server.listen(0, "127.0.0.1") : reject(e)));
    server.listen(o.port, "127.0.0.1");
  });
}
