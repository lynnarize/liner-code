/*
  The Browser surface's window onto a dev server. The app can't reach into a page on another
  origin, so the engine opens a small proxy for each local port you browse: it passes every
  request through (WebSockets too, so hot reload keeps working) and adds one script to each HTML
  page. That script reports console lines and navigation to the app, and answers its commands:
  back, forward, reload, pick an element, simulate offline, and, for an agent, read the page and
  click or type in it. Only ports on this machine, only on its loopback (127.0.0.1, and ::1 for
  localhost), and only requests addressed to the proxy itself. A page that needs no dev server (an index.html with its scripts) is served
  from the session's folder the same way, probe and all.

  A live frame of Liner Design's canvas is the same proxied page with Liner Design's frame agent
  (contracts/src/frame-agent.js) in it too, so it speaks the canvas's bridge. Only a request that
  carries the frame's marker gets it: ?__liner_frame=1 on the frame's address (taken off before the
  dev server sees it), the header x-liner-frame: 1, or a page reached from a marked one (its Referer
  has the marker). The Browser panel never sends it, so its pages are as they were.

  A login the person said yes to (vault-login.ts) reaches its page here: held under a ticket for one fetch, by a page of that very port,
  and never passed on to the dev server by the proxy. The probe asks for it, types it, and from then on says whether a field of the page
  still holds the password (`holds`), while it keeps the page's text and values to itself.
*/
import { randomBytes } from "node:crypto";
import { closeSync, constants, createReadStream, fstatSync, openSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer, request, type IncomingMessage, type Server } from "node:http";
import { connect } from "node:net";
import { brotliDecompressSync, gunzipSync, inflateRawSync, inflateSync } from "node:zlib";
import { extname, join, relative, resolve, sep } from "node:path";
import { COMPUTED, DESIGN_FRAME_STYLE, languageOf, PACE, type Language } from "../../contracts/src/index.ts";
import { FRAME_AGENT } from "./canvas.ts";
import { outside } from "./exec.ts";
import { say } from "./say.ts";

const PROBE_PATH = "/__liner/probe.js";
/** Where a page's probe fetches what one fill types, by its ticket. */
const FILL_PATH = "/__liner/fill";
/** How long a ticket waits for its page. */
const FILL_MS = 10_000;
const FRAME_AGENT_PATH = "/__liner/frame-agent.js";
/** The query a live frame's address carries (FRAME_MARK=1), for its page to get the frame agent. */
export const FRAME_MARK = "__liner_frame";

/** A request from a live frame on the canvas: the marker in its address, its header, or the address of the page it came from. */
export function fromFrame(req: Pick<IncomingMessage, "url" | "headers">) {
  if (req.headers["x-liner-frame"] === "1") return true;
  const marked = (u: string | undefined) => {
    try {
      return new URL(u ?? "/", "http://x").searchParams.get(FRAME_MARK) === "1";
    } catch {
      return false;
    }
  };
  return marked(req.url) || marked(typeof req.headers.referer === "string" ? req.headers.referer : undefined);
}

/**
  The address without the frame's marker, as the dev server is asked for it: only the marker's own
  part of the query is cut out of the raw string, every other byte stays as it came (x=1;y=2, a bare
  ?flag, ~, %20), since re-serialising would ask the dev server something else.
*/
export function unmarked(url: string) {
  const q = url.indexOf("?");
  if (q < 0 || !url.includes(FRAME_MARK, q)) return url;
  const h = url.indexOf("#", q);
  const query = url.slice(q + 1, h < 0 ? undefined : h);
  const kept = query.split("&").filter((p) => p !== FRAME_MARK && !p.startsWith(`${FRAME_MARK}=`));
  return `${url.slice(0, q)}${kept.length ? `?${kept.join("&")}` : ""}${h < 0 ? "" : url.slice(h)}`;
}

/**
  The frame agent: one file the app and the engine share, read again only when it changes (while
  developing, it's edited under a running engine), not for every page a live frame loads.
*/
let agentRead: { at: number; size: number; text: string } | undefined;
const frameAgent = () => {
  try {
    const st = statSync(FRAME_AGENT);
    if (agentRead?.at === st.mtimeMs && agentRead.size === st.size) return agentRead.text;
    agentRead = { at: st.mtimeMs, size: st.size, text: readFileSync(FRAME_AGENT, "utf8") };
    return agentRead.text;
  } catch {
    return "";
  }
};

/**
  A live frame's agent, as one inline <script data-liner-agent> tag that starts by setting the
  computed properties it reads (contracts' COMPUTED), as a drawn frame's tag does (Frame.tsx), so
  the list lives in one place. A "</script" in its text can't end the tag early.
*/
const agentTag = () => `<script data-liner-agent>window.__linerComputed=${JSON.stringify(COMPUTED)};${frameAgent().replace(/<\/script/gi, "<\\/script")}</script>`;

/** The proxy's address under the name a page is given, also where this machine has no IPv6 and the address is 127.0.0.1's. */
const called = (address: string, name?: string) => (name === undefined ? address : address.replace(/\/\/(?:localhost|127\.0\.0\.1):/, `//${name}.localhost:`));

/**
  A request for the proxy itself. A web page that points a name of its own at 127.0.0.1 (DNS
  rebinding) sends that name as its Host, and the dev server's own check for it never sees it,
  since the proxy writes localhost there.
*/
function addressed(server: Server, host?: string, name?: string) {
  const a = server.address();
  const port = typeof a === "object" && a ? a.port : -1;
  return host === `127.0.0.1:${port}` || host === `localhost:${port}` || (name !== undefined && host === `${name}.localhost:${port}`);
}

/**
  A request from the page the proxy serves, whose origin the dev server doesn't know, so it goes.
  Any other origin stays, so the dev server's own checks still turn other sites away.
*/
const fromItself = (req: IncomingMessage) => req.headers.origin === `http://${req.headers.host}`;

const WHITE = "\t\n\f\r ";
/**
  Where a start tag ends (one past its ">"), from just after its name, read as the browser's
  tokenizer reads it: quotes count only round an attribute's value, so a ">" inside one doesn't end
  the tag, and a quote in an attribute's name doesn't start one. -1 when it doesn't end.
*/
function tagEnd(s: string, j: number) {
  const white = (c: string) => WHITE.includes(c);
  for (;;) {
    while (j < s.length && (white(s[j]) || s[j] === "/")) j++;
    if (j >= s.length) return -1;
    if (s[j] === ">") return j + 1;
    // An attribute's name: its first character may be anything (even "="), the rest runs to white space, "/", ">" or "=".
    j++;
    while (j < s.length && !white(s[j]) && s[j] !== "/" && s[j] !== ">" && s[j] !== "=") j++;
    while (j < s.length && white(s[j])) j++;
    if (s[j] !== "=") continue;
    j++;
    while (j < s.length && white(s[j])) j++;
    const q = s[j];
    if (q === '"' || q === "'") {
      const e = s.indexOf(q, j + 1);
      if (e < 0) return -1;
      j = e + 1;
    } else if (q === ">") return j + 1;
    else while (j < s.length && !white(s[j]) && s[j] !== ">") j++;
  }
}

/**
  Where the probe (and a live frame's agent) goes so that it runs before every script of the page:
  after a leading doctype, <html> and <head>, each taken only where nothing but white space comes
  before it, else at the very start. Never by finding a "<head" further on, which may be a
  <header>, sit in a comment, or come after a script of the page. The same as the app's for a drawn
  frame (ui/src/app/design/Frame.tsx agentAt): keep the two alike.
*/
export function agentAt(html: string) {
  let i = 0;
  let at = 0;
  const skip = () => {
    while (i < html.length && WHITE.includes(html[i])) i++;
  };
  skip();
  if (html.slice(i, i + 9).toLowerCase() === "<!doctype") {
    // A doctype ends at its first ">", quoted or not.
    const e = html.indexOf(">", i);
    if (e < 0) return 0;
    at = i = e + 1;
    skip();
  }
  for (const name of ["html", "head"]) {
    const c = html[i + name.length + 1];
    if (html.slice(i, i + name.length + 1).toLowerCase() !== `<${name}` || c === undefined || !`${WHITE}/>`.includes(c)) continue;
    const e = tagEnd(html, i + name.length + 1);
    if (e < 0) return at;
    at = i = e;
    skip();
  }
  return at;
}

/** A page with the probe first of all (agentAt), then `extra`: for a design, the frame's style; for a live frame, its agent. */
const withProbe = (html: string, extra = "") => {
  const tag = `<script src="${PROBE_PATH}"></script>${extra}`;
  const at = agentAt(html);
  return html.slice(0, at) + tag + html.slice(at);
};

/**
  A dev server's page as bytes, its content-encoding undone: the proxy asks for none, but a server
  that compresses anyway (a static server with gzip always on, a precompiled .gz) still sends it.
  Null for an encoding this can't undo, or bytes that don't undo: then the page goes on untouched.
*/
export function unencoded(body: Buffer, encoding: unknown): Buffer | null {
  const e = String(encoding ?? "").trim().toLowerCase();
  try {
    if (!e || e === "identity") return body;
    if (e === "gzip" || e === "x-gzip") return gunzipSync(body);
    if (e === "br") return brotliDecompressSync(body);
    // deflate is meant to be zlib's wrapping, but some servers send it bare.
    if (e === "deflate") {
      try {
        return inflateSync(body);
      } catch {
        return inflateRawSync(body);
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
  A dev server's page with the probe (withProbe), in the bytes it came in: found by reading them
  one byte to a character (latin1), which keeps every offset, since the tags it looks for are ASCII
  in UTF-8 and the other charsets a page is written in. The page's own text is never decoded, so a
  Shift_JIS or Latin-1 page keeps its words. In a page that says it isn't UTF-8, what goes in is
  written in ASCII alone (\uXXXX in the script), so it reads the same whichever charset it's
  read in. Null for a page in UTF-16 or UTF-32, where the tags aren't single bytes: it goes on as it is.
*/
export function probedBytes(body: Buffer, contentType: unknown, extra = ""): Buffer | null {
  const charset = /;\s*charset\s*=\s*"?([\w.:-]+)/i.exec(String(contentType ?? ""))?.[1]?.toLowerCase() ?? "";
  if (/^(utf-?(16|32)|ucs-?[24])/.test(charset)) return null;
  const ascii = !!charset && charset !== "utf-8" && charset !== "utf8";
  // Closed shadow roots the browser makes by itself from the HTML leave no trace for the probe: it is told that there may be some.
  const text = body.toString("latin1");
  const tag = `<script src="${PROBE_PATH}"${/shadowrootmode/i.test(text) ? " data-veiled" : ""}></script>${ascii ? extra.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`) : extra}`;
  const at = agentAt(text);
  return Buffer.concat([body.subarray(0, at), Buffer.from(tag, "utf8"), body.subarray(at)]);
}

/** Opens a server on a port (a free one for 0) of a host and says which. */
const listen = (server: Server, port: number, host: string) =>
  new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const a = server.address();
      resolve(typeof a === "object" && a ? a.port : 0);
    });
  });

/** A proxy's servers (closed together) and the address pages are given. */
type Served = { servers: Server[]; address: Promise<string> };

/**
  Opens a proxy on a free port of 127.0.0.1. Its pages are given as localhost, a site apart from
  the app's 127.0.0.1, so they draw in a process of their own: a live page's frames don't run on
  the app's thread or have its window drawn again. localhost is ::1 as well, so the same port is
  taken there too, for nothing else to answer on it; where it can't be, pages stay on 127.0.0.1.
*/
function serve(server: Server): Served {
  const servers = [server];
  const address = listen(server, 0, "127.0.0.1").then(async (port) => {
    const twin = createServer();
    for (const event of ["request", "upgrade"] as const) for (const on of server.listeners(event)) twin.on(event, on as (...args: unknown[]) => void);
    try {
      await listen(twin, port, "::1");
      servers.push(twin);
      return `http://localhost:${port}`;
    } catch {
      return `http://127.0.0.1:${port}`;
    }
  });
  return { servers, address };
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".map": "application/json", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
  ".otf": "font/otf", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".mp4": "video/mp4", ".webm": "video/webm", ".wasm": "application/wasm", ".pdf": "application/pdf",
};

/** Text from a request, safe in a page: anything with this page's address could otherwise run script on it, and read the folder it serves. */
const escaped = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A page of the proxy's own. It carries the probe too: without it Back and Forward do nothing from here. */
const note = (text: string, language: Language | undefined) => `<!doctype html><html lang="${languageOf(language)}"><meta charset="utf-8"><script src="${PROBE_PATH}"></script><body style="font:14px system-ui;color:#666;display:grid;place-items:center;height:90vh"><div>${say(text, language)}</div>`;

export class Proxies {
  /** What its own notes in the panel are written in (Settings › General). */
  private language: () => Language | undefined;
  constructor(language: () => Language | undefined = () => undefined) {
    this.language = language;
  }
  /** Each with its servers, so a second ask while one opens gets the same one, not a server nothing will close. */
  private open = new Map<number, Served>();
  private folders = new Map<string, Served>();
  /** The ports whose pages are given under a name of their own (url). */
  private names = new Map<number, string>();
  /** What a fill types, waiting for its page: the port it is for, and how long it is good for. */
  private fills = new Map<string, { port: number; body: string; until: number; taken?: () => void }>();

  /** Holds what one fill types, for one fetch by a page of this port. The ticket says nothing of it. `taken`: the page has it now, whatever it does next. */
  hold(port: number, what: { user?: string; password?: string }, taken?: () => void): string {
    const ticket = randomBytes(24).toString("hex");
    this.fills.set(ticket, { port, body: JSON.stringify(what), until: Date.now() + FILL_MS, ...(taken ? { taken } : {}) });
    return ticket;
  }
  drop(ticket: string) {
    this.fills.delete(ticket);
  }
  /** The fetch of one: gone with the first try, whoever makes it, and answered only to a page of its own port asking its own server. */
  private hand(target: number, req: IncomingMessage, res: import("node:http").ServerResponse) {
    const ticket = String(req.headers["x-liner-fill"] ?? "");
    const held = this.fills.get(ticket);
    this.fills.delete(ticket);
    req.resume();
    const site = req.headers["sec-fetch-site"];
    if (!held || held.port !== target || held.until < Date.now() || req.method !== "POST" || !fromItself(req) || (site !== undefined && site !== "same-origin")) return void res.writeHead(404, { "cache-control": "no-store" }).end();
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(held.body);
    held.taken?.();
  }

  /**
    A server for a session folder's own files, for a page that needs no dev server: an
    index.html and the scripts, styles and images beside it. Pages get the probe, nothing is
    cached (so a reload shows the agent's latest edit), and nothing outside the folder or
    hidden in it (.env, .git) is served, but for the session's designs (.liner/designs/).
  */
  async files(root: string): Promise<string> {
    const have = this.folders.get(root);
    if (have) return have.address;
    // The folder as it really is on disk: every path is checked against it after its links are
    // followed, so a link in the folder (one a cloned repository brings, say) can't serve ~/.ssh.
    let realRoot: string;
    try {
      realRoot = realpathSync(root);
    } catch {
      realRoot = resolve(root);
    }
    const server = createServer((req, res) => {
      if (!addressed(server, req.headers.host)) return void res.writeHead(403).end();
      if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405).end();
      if (req.url === PROBE_PATH) return void res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }).end(PROBED);
      let rel: string;
      try {
        rel = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
      } catch {
        return void res.writeHead(400).end();
      }
      let abs = resolve(root, `.${rel}`);
      const inside = relative(root, abs);
      const parts = inside.split(sep);
      const design = parts[0] === ".liner" && parts[1] === "designs" && parts.length > 2;
      const refused = () => void res.writeHead(404, { "content-type": "text/html; charset=utf-8" }).end(note("Not a file of this session's folder.", this.language()));
      /** Not inside the folder, or hidden in it (.env, .git), but for the session's designs. */
      const out = (rel: string) => {
        const p = rel.split(sep);
        const ok = p[0] === ".liner" && p[1] === "designs" && p.length > 2;
        return outside(rel) || p.slice(ok ? 2 : 0).some((x) => x.startsWith("."));
      };
      if (out(inside)) return refused();
      const missing = () => void res.writeHead(404, { "content-type": "text/html; charset=utf-8" }).end(note(`No ${escaped(inside || "index.html")} in this session's folder yet.`, this.language()));
      // Its links followed: where it really is must be in the folder, and not hidden in it, too.
      let real: string;
      try {
        real = realpathSync(abs);
        if (statSync(real).isDirectory()) real = realpathSync(join(real, "index.html"));
      } catch {
        return missing();
      }
      const realRel = relative(realRoot, real);
      if (!realRel || out(realRel)) return refused();
      abs = real;
      // One descriptor, opened without following a link at its end, for the look and the read, so
      // the file can't be swapped for a link between the two.
      let fd: number;
      try {
        fd = openSync(abs, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      } catch {
        return missing();
      }
      let size: number;
      try {
        const st = fstatSync(fd);
        if (!st.isFile()) {
          closeSync(fd);
          return missing();
        }
        size = st.size;
      } catch {
        closeSync(fd);
        return missing();
      }
      const type = TYPES[extname(abs).toLowerCase()] ?? "application/octet-stream";
      const headers = { "content-type": type, "cache-control": "no-store" };
      // A file can go, or be out of reach, between the look above and the read.
      const unread = () => void (res.headersSent ? res.destroy() : res.writeHead(404, { "content-type": "text/html; charset=utf-8" }).end(note(`Couldn't read ${escaped(inside)}.`, this.language())));
      if (type.startsWith("text/html")) {
        let page: string;
        try {
          page = readFileSync(fd, "utf8");
        } catch {
          return unread();
        } finally {
          closeSync(fd);
        }
        return void res.writeHead(200, headers).end(req.method === "HEAD" ? undefined : withProbe(page, design ? DESIGN_FRAME_STYLE : ""));
      }
      if (req.method === "HEAD") {
        closeSync(fd);
        return void res.writeHead(200, { ...headers, "content-length": size }).end();
      }
      const file = createReadStream("", { fd, autoClose: true });
      file.once("error", unread);
      res.writeHead(200, { ...headers, "content-length": size });
      file.pipe(res);
      res.once("close", () => file.destroy());
    });
    const served = serve(server);
    served.address.catch(() => this.folders.delete(root));
    this.folders.set(root, served);
    return served.address;
  }

  /**
    The proxy's address for a local port, opening one the first time. `name`: the port is another computer's site, brought here
    (env-reach.ts), and its page is given as <name>.localhost, a site of its own: cookies are kept by the name alone and not the
    port, so on plain localhost that computer's pages would be sent the cookies of this Mac's.
  */
  async url(target: number, name?: string): Promise<string> {
    if (!Number.isInteger(target) || target < 1024 || target > 65535) throw new Error("That isn't a port on this Mac.");
    if (name !== undefined && !/^[a-z0-9][a-z0-9-]{0,40}$/.test(name)) throw new Error("That isn't a name a page can have.");
    if (name === undefined) this.names.delete(target);
    else this.names.set(target, name);
    const have = this.open.get(target);
    if (have) return called(await have.address, name);
    const server = createServer((req, res) => {
      if (!addressed(server, req.headers.host, this.names.get(target))) return void res.writeHead(403).end();
      if (req.url === PROBE_PATH) {
        res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }).end(PROBED);
        return;
      }
      if (req.url === FILL_PATH) return this.hand(target, req, res);
      if (req.url === FRAME_AGENT_PATH) return void res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }).end(frameAgent());
      const frame = fromFrame(req);
      const headers: import("node:http").OutgoingHttpHeaders = { ...req.headers, host: `localhost:${target}`, "accept-encoding": "identity" };
      if (fromItself(req)) delete headers.origin;
      delete headers.referer;
      delete headers["x-liner-frame"];
      const up = request({ host: "localhost", port: target, method: req.method, path: frame ? unmarked(req.url ?? "/") : req.url, headers }, (r) => this.answer(r, res, target, own(), frame));
      up.on("error", () => {
        // Partway through an answer, a page of ours would land in the middle of it.
        if (res.headersSent) return void res.destroy();
        res.writeHead(502, { "content-type": "text/html; charset=utf-8" }).end(note(`Nothing answers on localhost:${target}. Start the dev server, then reload.`, this.language()));
      });
      // The page went (a reload, a tab closed): an event stream to the dev server would stay open for good.
      res.once("close", () => void (res.writableFinished || up.destroy()));
      req.pipe(up);
    });
    // Hot reload and anything else that upgrades: the raw socket goes straight through.
    server.on("upgrade", (req, socket, head) => {
      if (!addressed(server, req.headers.host, this.names.get(target))) return void socket.destroy();
      const up = connect({ host: "localhost", port: target }, () => {
        const lines = [`${req.method} ${req.url} HTTP/1.1`];
        for (let i = 0; i < req.rawHeaders.length; i += 2) {
          const k = req.rawHeaders[i];
          if (/^host$/i.test(k)) lines.push(`Host: localhost:${target}`);
          else if (!/^origin$/i.test(k) || !fromItself(req)) lines.push(`${k}: ${req.rawHeaders[i + 1]}`);
        }
        up.write(`${lines.join("\r\n")}\r\n\r\n`);
        if (head.length) up.write(head);
        socket.pipe(up).pipe(socket);
      });
      const end = () => {
        socket.destroy();
        up.destroy();
      };
      up.on("error", end);
      socket.on("error", end);
    });
    let address = "";
    const own = () => called(address, this.names.get(target));
    const served = serve(server);
    served.address.catch(() => this.open.delete(target));
    this.open.set(target, served);
    address = await served.address;
    return own();
  }

  private answer(r: IncomingMessage, res: import("node:http").ServerResponse, target: number, own: string, frame = false) {
    // The dev server died partway: without this the page's request waits for an end that never comes.
    r.once("close", () => void (r.complete || res.destroy()));
    const headers = { ...r.headers };
    // The page shows inside the app, so headers that forbid framing come off.
    delete headers["x-frame-options"];
    delete headers["content-security-policy"];
    delete headers["content-security-policy-report-only"];
    if (typeof headers.location === "string") headers.location = headers.location.replace(new RegExp(`^https?://(localhost|127\\.0\\.0\\.1|\\[::1\\]):${target}`), own);
    const html = String(headers["content-type"] ?? "").includes("text/html");
    if (!html) {
      res.writeHead(r.statusCode ?? 200, headers);
      r.pipe(res);
      return;
    }
    const chunks: Buffer[] = [];
    r.on("data", (c: Buffer) => chunks.push(c));
    r.on("end", () => {
      // A live frame's page gets the frame agent after the probe, tagged data-liner-agent (the agent leaves its own tag out of what it serialises); the Browser's gets the probe alone.
      const raw = Buffer.concat(chunks);
      const page = unencoded(raw, headers["content-encoding"]);
      const body = page && probedBytes(page, headers["content-type"], frame ? agentTag() : "");
      // An encoding or a charset the probe can't go into: the page as it came, without the probe.
      if (!body) return void res.writeHead(r.statusCode ?? 200, headers).end(raw);
      delete headers["content-length"];
      delete headers["content-encoding"];
      res.writeHead(r.statusCode ?? 200, headers);
      res.end(body);
    });
  }

  /**
    A session folder's server, closed once no session that is still around works in it (its last
    one archived or deleted): it keeps two listening sockets for the life of the engine otherwise.
    Asked for again, it opens afresh on a new port.
  */
  closeFolder(root: string) {
    const had = this.folders.get(root);
    if (!had) return false;
    this.folders.delete(root);
    for (const server of had.servers) server.close(), server.closeIdleConnections();
    return true;
  }

  /** The folders with a server open now, for the engine to see which no session uses any more. */
  folderRoots() {
    return [...this.folders.keys()];
  }

  closeAll() {
    for (const { servers } of [...this.open.values(), ...this.folders.values()]) for (const server of servers) server.close();
    this.open.clear();
    this.folders.clear();
  }
}

/* The script each page gets. It talks only to the window that framed it. */
const PROBE = `(() => {
  if (window.__linerProbe || window.parent === window) return;
  window.__linerProbe = true;
  // This page, as loaded now: another one, or the same one loaded again, isn't the one an agent was told of, or a person said yes to.
  const DOC = Math.random().toString(36).slice(2) + Date.now().toString(36);
  // Before a page can put a clock of its own in its place.
  const clock = Date.now.bind(Date);
  const post = (m) => { try { window.parent.postMessage(Object.assign({ __liner: true, doc: DOC }, m), "*"); } catch {} };
  // A step later: a message to the app leaves this page only once the step that sent it is over. Not a timer, which a page out of sight has slowed.
  const steps = [];
  let bell = null;
  const soon = (f) => { if (!bell) { bell = new MessageChannel(); bell.port1.onmessage = () => steps.shift()(); } steps.push(f); bell.port2.postMessage(0); };
  const text = (a) => a.map((x) => { if (typeof x === "string") return x; try { return x instanceof Error ? x.stack || x.message : JSON.stringify(x); } catch { return String(x); } }).join(" ");
  // Cut only past the longest value Vault keeps, and marked: what an agent gets of it is cut once values are out (agent-tools.ts told).
  const LONGEST = 34000;
  const most = (s, n) => (s.length > n + LONGEST ? s.slice(0, n + LONGEST) + "\\u2026" : s);
  for (const level of ["log", "info", "warn", "error", "debug"]) {
    const orig = console[level].bind(console);
    console[level] = (...a) => { post({ kind: "console", level, text: most(text(a), 2000), at: Date.now() }); orig(...a); };
  }
  // A ResizeObserver that settles a frame late is reported as an error but harms nothing; DevTools leaves it out too.
  addEventListener("error", (e) => { if (/^ResizeObserver loop/.test(e.message || "")) return; post({ kind: "console", level: "error", text: most(e.message + (e.filename ? " (" + e.filename.split("/").pop() + ":" + e.lineno + ")" : ""), 2000), at: Date.now() }); });
  addEventListener("unhandledrejection", (e) => post({ kind: "console", level: "error", text: most("Unhandled: " + text([e.reason]), 2000), at: Date.now() }));
  // How it landed, so the panel's Back and Forward know a step through history from a new place (ui/src/app/browser-trail.ts).
  const nav = (how, step) => post({ kind: "nav", how, step, path: location.pathname + location.search + location.hash, title: document.title });
  for (const k of ["pushState", "replaceState"]) { const o = history[k].bind(history); history[k] = (...a) => { const r = o(...a); nav(k === "pushState" ? "push" : "replace"); return r; }; }
  // A link to #x fires popstate and hashchange just as a Back does. The Navigation API (Chromium, so the app's window)
  // tells them apart before either fires, and says which way a step went, so a Back onto a place that is also ahead isn't
  // read as a Forward. Without it both read as a step, as before.
  let went = null;
  if (window.navigation) navigation.addEventListener("navigate", (e) => { const t = e.navigationType; went = t === "traverse" ? { how: "pop", step: navigation.currentEntry ? Math.sign(e.destination.index - navigation.currentEntry.index) : 0 } : t === "push" || t === "replace" ? { how: t } : null; });
  addEventListener("popstate", () => (went ? nav(went.how, went.step) : nav("pop")));
  addEventListener("hashchange", () => (went ? nav(went.how, went.step) : nav("pop")));
  addEventListener("DOMContentLoaded", () => nav("load"));

  // Offline, as the page sees it: requests fail and navigator.onLine says so.
  let offline = false;
  const of = window.fetch.bind(window);
  window.fetch = (...a) => offline ? Promise.reject(new TypeError("Failed to fetch (offline in Liner Code)")) : of(...a);
  const xs = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...a) { if (offline) { setTimeout(() => this.dispatchEvent(new Event("error")), 0); return; } return xs.apply(this, a); };
  try { Object.defineProperty(Navigator.prototype, "onLine", { get: () => !offline, configurable: true }); } catch {}

  // Picking an element: a quiet outline follows the pointer; a click reports it.
  let picking = false, box = null, over = null;
  const sel = (el) => {
    const tag = el.tagName.toLowerCase();
    if (el.id) return tag + "#" + el.id;
    const cls = [...el.classList].filter((c) => !/^(css|sc|jsx)-/.test(c)).slice(0, 2);
    return tag + (cls.length ? "." + cls.join(".") : "");
  };
  const path = (el) => { const out = []; for (let e = el; e && e.nodeType === 1 && out.length < 4; e = e.parentElement) out.unshift(sel(e)); return out.join(" > "); };
  const show = (el) => {
    if (!box) { box = document.createElement("div"); box.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;border:1.5px solid #2f7ae5;background:rgba(47,122,229,.08);border-radius:4px;transition:all .08s ease-out"; document.documentElement.appendChild(box); }
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px", display: "block" });
  };
  // A password field's value can be written in its tag (React does): it isn't part of what is asked about.
  const bare = (el) => {
    const secret = "input[type=password], [autocomplete*=password]";
    if (!el.matches(secret) && !el.querySelector(secret) && !filled) return el.outerHTML;
    const copy = el.cloneNode(true);
    for (const x of [copy, ...copy.querySelectorAll("*")]) if (x.matches(secret) || (filled && (x.getAttribute("value") || "").includes(filled))) x.removeAttribute("value");
    return copy.outerHTML;
  };
  const move = (e) => { over = e.target; if (over && over !== box) show(over); };
  const click = (e) => {
    e.preventDefault(); e.stopPropagation();
    const el = e.target; const r = el.getBoundingClientRect();
    post({ kind: "picked", selector: sel(el), path: path(el), text: (el.innerText || "").trim().slice(0, 160), html: bare(el).slice(0, 800), rect: { x: r.left, y: r.top, w: r.width, h: r.height } });
    stop();
  };
  const key = (e) => { if (e.key === "Escape") { stop(); post({ kind: "unpicked" }); } };
  const start = () => { if (picking) return; picking = true; addEventListener("mousemove", move, true); addEventListener("click", click, true); addEventListener("keydown", key, true); document.documentElement.style.cursor = "crosshair"; };
  const stop = () => { picking = false; removeEventListener("mousemove", move, true); removeEventListener("click", click, true); removeEventListener("keydown", key, true); document.documentElement.style.cursor = ""; if (box) box.style.display = "none"; };

  // The sign-in form of this page, and filling it for the person (vault-login.ts). Only in the Browser's own frame, right under the
  // app's window: a page's frame inside it, whoever's it is, is never filled. What it is done with is kept from before the page's own
  // scripts, so one that put its own in their place isn't what reads the answer.
  const bodyOf = Response.prototype.text, parsed = JSON.parse;
  const own = window.parent === window.top;
  const where = () => location.pathname + location.search + location.hash;
  // The password as it was typed here, to know while a field still holds it. Nothing of the page can reach it in here, and it is never sent.
  let filled = "";
  // From the moment a login is on its way to this page until another is loaded: a target is then only what a read listed, by its number.
  let given = false;
  // Closed shadow roots, which a page can fill and nothing else can look into: kept as they are made, for looking through what shows.
  // One the browser made by itself from the page's HTML, or an odd way of asking for one, leaves the page with a part that can't be seen.
  const closed = new WeakMap();
  let veiled = Boolean(document.currentScript && document.currentScript.hasAttribute("data-veiled"));
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) { const root = attach.call(this, init); if (root.mode === "closed") closed.set(this, root); return root; };
  const setHTML = Element.prototype.setHTMLUnsafe;
  if (setHTML) Element.prototype.setHTMLUnsafe = function (html, ...a) { if (/shadowrootmode/i.test(String(html))) veiled = true; return setHTML.call(this, html, ...a); };
  const rootOf = (el) => el.shadowRoot || closed.get(el);
  const every = (sel, root) => {
    const out = [];
    for (const el of (root || document).querySelectorAll("*")) { if (el.matches(sel)) out.push(el); const inner = rootOf(el); if (inner) out.push(...every(sel, inner)); }
    return out;
  };
  const holds = () => Boolean(filled) && every("input, textarea").some((el) => String(el.value).includes(filled) && seen(el));
  const open = (el) => seen(el) && !el.disabled && !el.readOnly;
  const auto = (el) => " " + String(el.getAttribute("autocomplete") || "").toLowerCase() + " ";
  const named = (el) => (String(el.name || "") + " " + String(el.id || "") + " " + auto(el)).toLowerCase();
  const CODE = /one-time|otp|2fa|totp|captcha|passcode|verif/;
  // The port of the dev server behind this page, as the Browser says it (form, fill).
  let at = 0;
  // Where a form, or a button of it (an image one too, which form.elements leaves out), hands what is typed, when that is another site than
  // this page's own: its address and the dev server's. A form that does isn't the saved site's sign-in.
  const home = (to) => { try { const u = new URL(to, document.baseURI); return u.origin === location.origin || (at && u.protocol === "http:" && /^(localhost|127[.]0[.]0[.]1|\\[::1\\])$/.test(u.hostname) && u.port === String(at)); } catch { return false; } };
  const elsewhere = (form) => {
    if (!form) return "";
    for (const to of [form.getAttribute("action"), ...every("[formaction]").filter((x) => x.form === form).map((x) => x.getAttribute("formaction"))]) if (to && !home(to)) { try { return new URL(to, document.baseURI).origin.slice(0, 100); } catch { return "an address that can't be read"; } }
    return "";
  };
  const signIn = () => {
    if (!own) return { why: "This page is a frame inside another page" };
    const all = every("input").filter(open);
    const pass = all.filter((el) => el.type === "password" && !CODE.test(named(el)));
    if (pass.length > 1 || pass.some((el) => auto(el).includes(" new-password "))) return { why: "This page asks for a new password, which isn't a sign-in" };
    const password = pass[0];
    const words = all.filter((el) => /^(text|email|tel)$/.test(el.type) && !CODE.test(named(el)));
    // With a password: the field that says it is the user name, else the last one before it in the same form.
    const near = password ? words.filter((el) => el.form === password.form && el.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING) : words;
    const user = near.find((el) => / (username|email) /.test(auto(el))) || (password ? near[near.length - 1] : near.find((el) => el.type === "email" || /user|login|e-?mail/.test(named(el))));
    const away = elsewhere((password || user) && (password || user).form);
    if (away) return { why: "The form on this page sends what is typed to another site (" + away + ")" };
    return password || user ? { user, password } : { why: "There is no sign-in form on this page" };
  };
  const put = (el, v) => {
    if (el.isContentEditable) el.textContent = v;
    else { const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype; const set = Object.getOwnPropertyDescriptor(proto, "value"); if (set && set.set) set.set.call(el, v); else el.value = v; }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const MOVED = "The page changed since the person said yes, so nothing was typed. Open the sign-in page again and ask once more.";
  const fill = async (d) => {
    if (d.doc !== DOC || d.path !== where()) throw new Error(MOVED);
    at = d.port || at;
    const was = signIn();
    if (!was.user && !was.password) throw new Error(MOVED);
    given = true;
    const r = await of("/__liner/fill", { method: "POST", headers: { "x-liner-fill": d.ticket }, cache: "no-store", credentials: "omit", redirect: "error" });
    if (!r.ok) throw new Error("Liner Code's own server didn't hand it to this page. Ask once more.");
    const v = parsed(await bodyOf.call(r));
    filled = v.password || filled;
    // Looked at once more, in the same step as the typing: nothing can move between the two.
    const f = signIn();
    if (d.path !== where() || f.user !== was.user || f.password !== was.password) throw new Error(MOVED);
    const did = { user: Boolean(f.user && v.user), password: Boolean(f.password && v.password) };
    if (did.user) put(f.user, v.user);
    // The page may have drawn its form again as the user name went in: the password goes into the field that is there now, if one is.
    const to = did.password ? signIn().password : undefined;
    did.password = Boolean(to);
    if (to) put(to, v.password);
    if (!did.user && !did.password) throw new Error("The form has no field for it.");
    return did;
  };
  // All the page shows, frames of its own site and shadow trees too, for the engine to look through before a picture is taken.
  // blind: something that shows can't be looked into: a frame of another site, a closed shadow root that wasn't seen made, and on a page
  // that was given a login a drawing, which may be of anything. tags: the page's own HTML too, for what a selector could be asked.
  const shown = (tags) => {
    const out = [];
    let blind = veiled;
    let left = tags ? 4000000 : 600000;
    const add = (s) => { s = String(s || ""); out.push(s.slice(0, Math.max(0, left))); left -= s.length; };
    const walk = (root) => {
      if (root.body) add(root.body.innerText); else for (const c of root.children) add(c.innerText === undefined ? c.textContent : c.innerText);
      for (const el of root.querySelectorAll("*")) {
        const inner = rootOf(el);
        if (inner) walk(inner);
        for (const when of ["::before", "::after"]) { const c = getComputedStyle(el, when).content; if (c && c !== "none" && c !== "normal") add(c.replace(/["]/g, "")); }
        if (given && /^(CANVAS|VIDEO)$/i.test(el.tagName) && seen(el)) blind = true;
        if (el.tagName === "SELECT" && el.selectedOptions) add([...el.selectedOptions].map((x) => x.text).join(" "));
        if (/^(INPUT|TEXTAREA)$/i.test(el.tagName)) { if (el.type !== "password") add(el.value); add(el.placeholder); }
        else if (/^(I?FRAME|OBJECT|EMBED)$/i.test(el.tagName)) { let d = null; try { d = el.contentDocument; } catch {} if (d) walk(d); else if (seen(el) && (el.src || el.data || /FRAME/i.test(el.tagName))) blind = true; }
      }
    };
    walk(document);
    if (tags) add(document.documentElement.outerHTML);
    return { doc: DOC, holds: holds(), filled: given, blind, text: out.join("\\n"), cut: left < 0 };
  };

  // The agent's hands: what the page shows, with its controls numbered, and clicking or typing.
  let controls = [];
  const seen = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  const field = (el) => /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(submit|button|reset)$/.test(el.type);
  const label = (el, most) => String(el.getAttribute("aria-label") || (field(el) ? (el.labels && el.labels[0] && el.labels[0].innerText) || el.placeholder || el.name || el.title : el.innerText || el.value || el.title) || "").trim().replace(/\\s+/g, " ").slice(0, most || 80);
  let canvases = [];
  const read = () => {
    controls = [...document.querySelectorAll("a[href], button, input:not([type=hidden]), textarea, select, summary, [role=button], [role=link], [role=tab], [role=checkbox], [role=menuitem], [contenteditable=true]")].filter(seen).slice(0, 80);
    // A field here still has the password Liner Code filled: the page is on its form, and what it shows stays in it.
    const kept = holds();
    return {
      doc: DOC,
      holds: kept || undefined,
      filled: given || undefined,
      // A frame the window hasn't laid out yet (a window in the background) reads its scripts as text and has no controls.
      laidOut: innerWidth > 0 && document.documentElement.getBoundingClientRect().width > 0,
      url: location.pathname + location.search + location.hash,
      title: document.title,
      // A little longer than the agent gets: the engine takes known values out first and cuts after (agent-tools.ts), so none is cut in two.
      text: kept ? "" : most((document.body ? document.body.innerText : "").replace(/\\n{3,}/g, "\\n\\n"), 12000),
      controls: controls.map((el, i) => ({ n: i + 1, tag: el.tagName.toLowerCase() + (el.tagName === "INPUT" ? "[" + (el.type || "text") + "]" : ""), label: most(label(el, 81 + LONGEST), 80), value: field(el) && el.value && !kept ? (el.type === "password" ? "(hidden)" : most(String(el.value), 80)) : undefined })),
      // Canvases (a game, a chart): no controls inside, so the agent clicks points on them.
      canvases: (canvases = [...document.querySelectorAll("canvas")].filter(seen).slice(0, 5)).map((el) => { const r = el.getBoundingClientRect(); return { selector: el.id ? "#" + el.id : "canvas", width: el.width, height: el.height, shown: Math.round(r.width) + "×" + Math.round(r.height) }; }),
    };
  };
  const find = (t) => {
    let s = String(t == null ? "" : t).trim().replace(/^\\d+\\.\\s+(?=\\w)/, "");
    if (!s) return null;
    if (/^\\d+$/.test(s)) return controls[Number(s) - 1] || null;
    // The way a read lists a control: button "Say hello", input[email] "Email".
    const listed = /^([a-z]+)(?:\\[([\\w-]+)\\])?\\s+"(.*)"$/i.exec(s);
    if (listed) {
      const [, tag, type, name] = listed;
      const hit = [...document.querySelectorAll(tag)].filter(seen).find((el) => (!type || (el.type || "text") === type) && label(el).toLowerCase() === name.toLowerCase());
      if (hit) return hit;
      s = name;
    }
    try { const el = document.querySelector(s); if (el) return el; } catch {}
    const low = s.toLowerCase();
    const all = [...document.querySelectorAll("a, button, input, textarea, select, summary, label, [role]")].filter(seen);
    const by = (el) => (label(el) + " " + (el.placeholder || "")).toLowerCase();
    return all.find((el) => label(el).toLowerCase() === low) || all.find((el) => by(el).includes(low)) || null;
  };
  const RULE = "A login was filled on this page, so a target here is only what browser_read listed: its number, or its name exactly as it stands there. Read the page again for its list.";
  // What an op acts on: what the engine found in its own list, by number, for the page it was a list of; else what the agent named, which a
  // page that was given a login never looks for. Its answer to every such name is the same.
  const on = (d) => {
    if (d.n !== undefined || d.canvas !== undefined) {
      const el = d.doc === DOC ? (d.n !== undefined ? controls[d.n - 1] : canvases[d.canvas]) : null;
      if (!el || !el.isConnected) throw new Error(RULE);
      return el;
    }
    if (!d.target) return null;
    if (given) throw new Error(RULE);
    const el = find(d.target);
    if (!el) throw new Error("Nothing on the page matches " + JSON.stringify(String(d.target)) + ". Read the page for its numbered controls.");
    return el;
  };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  // A click at a point, as a hand would: pointer and mouse, down and up, then the click, on what's there.
  const tap = (x, y) => {
    const el = document.elementFromPoint(x, y) || document.body;
    const o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0 };
    const p = Object.assign({ pointerId: 1, pointerType: "mouse", isPrimary: true }, o);
    el.dispatchEvent(new PointerEvent("pointerdown", Object.assign({ buttons: 1 }, p)));
    el.dispatchEvent(new MouseEvent("mousedown", Object.assign({ buttons: 1 }, o)));
    el.dispatchEvent(new PointerEvent("pointerup", p));
    el.dispatchEvent(new MouseEvent("mouseup", o));
    el.dispatchEvent(new MouseEvent("click", o));
  };
  const KEYS = { space: [" ", "Space"], " ": [" ", "Space"], enter: ["Enter", "Enter"], return: ["Enter", "Enter"], escape: ["Escape", "Escape"], esc: ["Escape", "Escape"], tab: ["Tab", "Tab"], backspace: ["Backspace", "Backspace"], up: ["ArrowUp", "ArrowUp"], down: ["ArrowDown", "ArrowDown"], left: ["ArrowLeft", "ArrowLeft"], right: ["ArrowRight", "ArrowRight"] };
  const keyOf = (k) => {
    const s = String(k);
    const named = KEYS[s.toLowerCase()] || (/^arrow(up|down|left|right)$/i.test(s) ? KEYS[s.slice(5).toLowerCase()] : null);
    if (named) return { key: named[0], code: named[1] };
    if (s.length === 1) return { key: s, code: /[a-z]/i.test(s) ? "Key" + s.toUpperCase() : /\d/.test(s) ? "Digit" + s : "" };
    return { key: s, code: s };
  };
  const again = async (d, once) => {
    for (let i = 0; i < (d.times || 1); i++) {
      if (i) await pause(d.every || 150);
      once();
    }
  };
  // On a page that was given a login, an agent's press isn't what sends it to another site: the form's address is looked at once more.
  const sends = (el) => {
    const to = given && el ? elsewhere(el.form || el.closest("form")) : "";
    if (to) throw new Error("The form on this page sends what is typed to another site now (" + to + "), so it wasn't pressed. Tell the person.");
  };
  const act = async (op, d) => {
    if (op === "read") return read();
    if (op === "shown") return shown(Boolean(d.tags));
    if (op === "form") { at = d.port || at; const f = signIn(); return { doc: DOC, path: where(), part: f.user && f.password ? "both" : f.password ? "password" : f.user ? "user" : null, why: f.why }; }
    if (op === "fill") return fill(d);
    if (op === "press") {
      const at = on(d);
      sends(at || document.activeElement);
      if (at && at.focus) at.focus();
      const k = keyOf(d.key);
      const o = Object.assign({ bubbles: true, cancelable: true, composed: true }, k, { keyCode: k.key === " " ? 32 : k.key === "Enter" ? 13 : k.key === "Escape" ? 27 : k.key.length === 1 ? k.key.toUpperCase().charCodeAt(0) : { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Tab: 9, Backspace: 8 }[k.key] || 0 });
      await again(d, () => { const el = at || document.activeElement || document.body; el.dispatchEvent(new KeyboardEvent("keydown", o)); el.dispatchEvent(new KeyboardEvent("keyup", o)); });
      return { did: "pressed" };
    }
    if (op === "click" && typeof d.x === "number" && typeof d.y === "number") {
      const it = on(d);
      // On a canvas, the point is in its own pixels (as its code draws), drawn at whatever size the page gives it.
      const point = () => {
        const r = it ? it.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
        const sx = it && it.tagName === "CANVAS" && it.width ? r.width / it.width : 1;
        const sy = it && it.tagName === "CANVAS" && it.height ? r.height / it.height : 1;
        return [r.left + d.x * sx, r.top + d.y * sy];
      };
      let [x, y] = point();
      const off = () => x < 0 || y < 0 || x > innerWidth || y > innerHeight;
      // Further down the page than what shows: brought into view first, as a control clicked by its name is, then the point itself in something larger than that.
      if (it && off()) { it.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }); [x, y] = point(); }
      if (it && off()) { scrollBy({ left: x - innerWidth / 2, top: y - innerHeight / 2, behavior: "instant" }); [x, y] = point(); }
      if (off()) throw new Error("That point is off the page as it's shown (" + innerWidth + "×" + innerHeight + "): x and y count from the top left of what shows, not of the whole page. Give something further down as target.");
      sends(document.elementFromPoint(x, y));
      await again(d, () => tap(x, y));
      // Where it happened, so the Browser can show the agent's cursor there.
      return { did: "clicked", at: { x: x, y: y } };
    }
    let el = on(d);
    if (!el) throw new Error("Nothing on the page matches " + JSON.stringify(String(d.target)) + ". Read the page for its numbered controls.");
    if (el.tagName === "LABEL" && el.control) el = el.control;
    sends(el);
    el.scrollIntoView({ block: "center" });
    const box = el.getBoundingClientRect();
    const mid = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    if (op === "click") { if (el.focus) el.focus(); await again(d, () => el.click()); return { did: "clicked", at: mid }; }
    if (op === "type") {
      el.focus();
      put(el, d.text);
      if (d.submit) { const f = el.form; if (f && f.requestSubmit) f.requestSubmit(); else { el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true })); el.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true })); } }
      return { did: "typed", at: mid };
    }
    throw new Error("The page can't " + op + ".");
  };

  addEventListener("message", (e) => {
    if (e.source !== window.parent || !e.data || !e.data.__linerCmd) return;
    const c = e.data.__linerCmd;
    if (c === "agent") {
      const d = e.data;
      const go = () => void Promise.resolve()
        .then(() => act(d.op, d))
        .then((value) => ({ ok: true, value }), (err) => ({ ok: false, error: String((err && err.message) || err) }))
        .then((r) => post(Object.assign({ kind: "agent", reqId: d.reqId }, r)));
      if (!d.until) return go();
      // A click or keys the Browser stopped waiting for while this page was too busy to hear of them: it told the agent they weren't
      // done, so they aren't. One taken up in time says so first, for an answer that is long in coming (ui/src/app/browser-page.ts).
      if (clock() > d.until) return;
      post({ kind: "agent", reqId: d.reqId, took: true });
      return soon(go);
    }
    if (c === "back") history.back();
    else if (c === "forward") history.forward();
    else if (c === "reload") location.reload();
    else if (c === "pick") start();
    else if (c === "unpick") stop();
    else if (c === "offline") { offline = !!e.data.on; dispatchEvent(new Event(offline ? "offline" : "online")); }
    else if (c === "hello") nav();
  });
  nav();
})();`;

/** What the probe's address answers with: how often the page may move first of all (contracts/src/pace.ts), then the probe. */
const PROBED = `${PACE}\n${PROBE}`;
