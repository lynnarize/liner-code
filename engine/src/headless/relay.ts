/*
  The key relay: the agents on this computer never hold a real key. Each endpoint the Mac allows, and OpenCode Go, is
  registered with the engine pointing here (http://127.0.0.1:<port>/e/<id>/…, /go/… for Go) and with a token made for this
  daemon's run in place of its key, which is all an agent's tool (and so an agent's shell, `echo $LINER_ENDPOINT_KEY`)
  can see. Each call that shows the right token is sent on to the real address with the real key in the same headers it
  came with (Authorization: Bearer, x-api-key, or both), and the answer streamed back as it comes. As the voucher's relay does
  (promo.ts), after a real OpenCode printed the key it was handed.
  Only https goes out (plain http only to this computer itself), and a redirect is never followed: it would carry the key
  elsewhere. Nothing here logs a header or a body.
  What it doesn't stop: anything running as this user can call the relay with the token while the daemon runs, and read
  keys.json when the Mac lets keys be kept. A separate user or a sandbox for the agents is the stronger step.
*/
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { bearerToo } from "../providers/endpoint.ts";
import type { ReadableStream as WebStream } from "node:stream/web";

/** Where OpenCode Go's API is, for OpenCode's own `opencode-go` provider. */
export const GO_API = "https://opencode.ai/zen/go/v1";
/** The relay's path for Go; endpoints are under /e/<id>. */
export const GO_PATH = "/go";

const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
/** What of a request goes on, besides its body: nothing that names this computer, the relay or the token. */
const DROP_IN = new Set(["host", "authorization", "x-api-key", "content-length", "connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-authorization", "cookie", "origin", "referer"]);
/** What of the answer comes back: fetch has already undone its encoding, and a cookie of the API's is none of the tool's. */
const DROP_OUT = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive", "set-cookie"]);

type Target = { url: string; key: string; token: string };

/** Whether an upstream may be called with a key: https, or http to this computer itself. */
export function upstreamOk(url: string) {
  const u = URL.parse(url.trim());
  return Boolean(u && (u.protocol === "https:" || (u.protocol === "http:" && LOCAL.has(u.hostname))));
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export class KeyRelay {
  private targets = new Map<string, Target>();
  private server?: Server;
  /** http://127.0.0.1:<port>, once it listens. */
  url = "";
  /** Every token made this run, for redaction: an old one is still a secret while the daemon runs. */
  readonly tokens = new Set<string>();

  async start() {
    this.server = createServer((req, res) => void this.serve(req, res).catch(() => (res.headersSent ? res.destroy() : res.writeHead(502).end())));
    await new Promise<void>((resolve, reject) => {
      this.server!.once("error", reject);
      this.server!.listen(0, "127.0.0.1", () => resolve());
    });
    const a = this.server.address();
    this.url = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
    return this;
  }

  close() {
    this.server?.closeAllConnections();
    this.server?.close();
  }

  /**
    Points `name` (an endpoint's id, or GO_PATH) at `url` with its real key; returns what the tool is given instead. `keep`
    is a token the tool already holds and can't be handed anew (OpenCode's sign-in, daemon.ts setGo): it stays the token.
  */
  set(name: string, url: string, key: string, keep?: string): { url: string; token: string } {
    const had = this.targets.get(name);
    const token = keep ?? (had && had.key === key && had.url === url ? had.token : randomBytes(24).toString("hex"));
    this.tokens.add(token);
    this.targets.set(name, { url: url.trim().replace(/\/+$/, ""), key, token });
    return { url: this.addressOf(name), token };
  }
  /** Forgets `name`: its token stops working at once. */
  drop(name: string) {
    this.targets.delete(name);
  }
  /** Every name but these is forgotten. */
  keepOnly(names: string[]) {
    for (const n of [...this.targets.keys()]) if (!names.includes(n)) this.targets.delete(n);
  }

  addressOf(name: string) {
    return name === GO_PATH ? `${this.url}${GO_PATH}` : `${this.url}/e/${encodeURIComponent(name)}`;
  }

  private async serve(req: IncomingMessage, res: ServerResponse) {
    const u = URL.parse(req.url ?? "/", "http://127.0.0.1");
    if (!u) return void res.writeHead(400).end();
    let name: string;
    let rest: string;
    if (u.pathname === GO_PATH || u.pathname.startsWith(`${GO_PATH}/`)) {
      name = GO_PATH;
      rest = u.pathname.slice(GO_PATH.length);
    } else {
      const m = /^\/e\/([^/]+)(\/.*)?$/.exec(u.pathname);
      if (!m) return void res.writeHead(404).end();
      name = decodeURIComponent(m[1]);
      rest = m[2] ?? "";
    }
    const t = this.targets.get(name);
    // The token first, in whichever header the tool sends its key: nothing is read or sent on without it.
    const bearer = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    const apiKey = String(req.headers["x-api-key"] ?? "");
    const by = { bearer: Boolean(t && bearer && same(bearer, t.token)), apiKey: Boolean(t && apiKey && same(apiKey, t.token)) };
    if (!t || (!by.bearer && !by.apiKey)) return void res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Unauthorized", type: "invalid_key" } }));
    if (!upstreamOk(t.url)) return void res.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "That endpoint's address isn't https, so its key isn't sent there.", type: "insecure_upstream" } }));
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) if (!DROP_IN.has(k) && v !== undefined) headers[k] = Array.isArray(v) ? v.join(", ") : v;
    // In each header that carried the token: a service that speaks Anthropic's protocol may read either, and is sent both.
    // The tool can't tell whose service is behind this address, so what Anthropic itself takes (bearerToo) is seen to here.
    if (by.bearer && (!by.apiKey || bearerToo(t.url))) headers.authorization = `Bearer ${t.key}`;
    if (by.apiKey) headers["x-api-key"] = t.key;
    const gone = new AbortController();
    res.on("close", () => res.writableEnded || gone.abort());
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    let r: Response;
    try {
      r = await fetch(`${t.url}${rest}${u.search}`, {
        method: req.method,
        headers,
        ...(hasBody ? { body: Readable.toWeb(req) as unknown as RequestInit["body"], duplex: "half" } : {}),
        redirect: "manual",
        signal: gone.signal,
      } as RequestInit);
    } catch (e) {
      if (gone.signal.aborted) return void res.end();
      return void res.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: `The endpoint didn't answer: ${e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e)}`, type: "unreachable" } }));
    }
    if (r.status >= 300 && r.status < 400) {
      void r.body?.cancel();
      return void res.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: `The endpoint answered with a redirect (${r.status}), which isn't followed: the key would go with it.`, type: "redirect" } }));
    }
    const out: Record<string, string> = {};
    r.headers.forEach((v, k) => void (DROP_OUT.has(k) || (out[k] = v)));
    res.writeHead(r.status, out);
    if (!r.body) return void res.end();
    const body = Readable.fromWeb(r.body as unknown as WebStream);
    body.on("error", () => res.destroy());
    body.pipe(res);
  }
}
