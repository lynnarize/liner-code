/*
  The key relay: the agents on this computer never hold a real key. Each endpoint the Mac allows, and OpenCode Go, is
  registered with the engine pointing here (http://127.0.0.1:<port>/e/<id>/…, /go/… for Go) and with a token made for this
  daemon's run in place of its key, which is all an agent's tool (and so an agent's shell, `echo $LINER_ENDPOINT_KEY`)
  can see. Each call that shows the right token is sent on to the real address with the real key in the same headers it
  came with (Authorization: Bearer, x-api-key, or both), and the answer streamed back as it comes. As the voucher's relay does
  (promo.ts), after a real OpenCode printed the key it was handed.
  Only https goes out (plain http only to this computer itself), and a redirect is never followed: it would carry the key
  elsewhere. Nothing here logs a header or a body.
  It also notes when a service turns the key itself away (refuses), as its answer passes, and forgets that once the service
  answers a model's call or the key is another one. It asks nothing of its own to find out.
  What it doesn't stop: anything running as this user can call the relay with the token while the daemon runs, and read
  keys.json when the Mac lets keys be kept. A separate user or a sandbox for the agents is the stronger step.
*/
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { bearerToo } from "../providers/endpoint.ts";
import { goSession, isGo } from "../providers/opencode-go.ts";
import { VERSION } from "../version.ts";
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

/** The calls that run a model, in each protocol. Another path's 401 or 200 says nothing of the key: it may be a wrong address, or a list anyone may read. */
const RUNS_MODEL = /\/(?:chat\/completions|messages|responses)$/;
/** The most of a refusal that is read for what it is about; it goes on to the tool whole. */
const REFUSAL_CHARS = 16 * 1024;
/** What a 401 or 403 is about when it isn't the key: a model, a region, money, a limit. OpenCode's own service answers 401 for each of these. */
const ELSE_KIND = /model|credit|balance|billing|payment|subscription|limit|quota|region|country/i;
/** The kinds that say the key itself is bad: not `unauthorized`, `authorization_error` or `model_not_authorized`, which say as often that a good one may not do this. */
const KEY_KIND = /authentication_?(?:error|failed)|auth_?error|(?:invalid|expired|revoked|disabled|incorrect|bad)_?(?:api_?)?(?:key|token)|(?:api_?)?key_?(?:is_?)?(?:invalid|expired|revoked|disabled|deleted|not_?(?:found|valid))/i;
const NOUN = "(?:api[ _-]?key|(?:access|bearer|auth(?:entication)?)[ _-]?token|credentials?)";
const BAD = "(?:expired|invalid|revoked|disabled|deactivated|deleted|incorrect|inactive|unknown|not (?:valid|found|recogni[sz]ed)|isn't valid)";
const KEY_WORDS = new RegExp(`\\b${NOUN}\\b.{0,60}\\b${BAD}|\\b${BAD}.{0,40}\\b${NOUN}\\b`, "is");
/**
  Whether a service's 401 or 403 to a model's call turned the key itself away. Its body says what it is about, by the kind it names
  (`error.type`, `error.code`) and its words ("This API key has expired"). A 401 that says neither is about the key, as that is what a 401
  means; a 403 counts only when it says so, since most are about a model, a region or a permission. A good key that is out of money isn't refused.
*/
export function refuses(status: number, body: string): boolean {
  if (status !== 401 && status !== 403) return false;
  let kind = "";
  let words = body;
  try {
    const b = JSON.parse(body) as { error?: unknown; message?: unknown } | null;
    const e = (b?.error && typeof b.error === "object" ? b.error : (b ?? {})) as { type?: unknown; code?: unknown; message?: unknown };
    kind = [e.type, e.code].filter((x) => typeof x === "string").join(" ");
    words = [e.message, b?.error, b?.message].filter((x) => typeof x === "string").join(" ");
  } catch {
    // not JSON: its words are all there is
  }
  if (ELSE_KIND.test(kind) && !KEY_KIND.test(kind)) return false;
  if (KEY_KIND.test(kind)) return true;
  // "Not valid for this model": a 403 whose words are of both is about what the key may do.
  return status === 403 ? KEY_WORDS.test(words) && !/\bmodel|\bregion|\bcountry/i.test(words) : KEY_WORDS.test(words) || !ELSE_KIND.test(words);
}

/** How long a refusal is believed with nothing new said: after it the key may be picked again (doubted), as it may have been put right at its service. */
export const REFUSED_MS = 24 * 3_600_000;
/** A key as its refusal names it: a hash, so that can be kept on disk (go.ts keepRefusals) without the key. */
const mark = (t: { url: string; key: string }) => createHash("sha256").update(`${t.url}\n${t.key}`).digest("hex");

export class KeyRelay {
  private targets = new Map<string, Target>();
  /** By name (an endpoint's id, or GO_PATH), the key its service last turned away, hashed, and when. */
  readonly turnedAway = new Map<string, { key: string; at: number }>();
  /** A key was turned away just now, or taken after all. */
  onTurn: () => void = () => {};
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

  /** It alone keeps no engine running that is otherwise done. */
  unref() {
    this.server?.unref();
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
    // Tidied before it is compared: given again with a slash at its end, the same address keeps the token a running turn holds.
    url = url.trim().replace(/\/+$/, "");
    const had = this.targets.get(name);
    const token = keep ?? (had && had.key === key && had.url === url ? had.token : randomBytes(24).toString("hex"));
    this.tokens.add(token);
    this.targets.set(name, { url, key, token });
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

  /** Whether the key `name` has now was turned away by its service, and nothing since says otherwise. Another key for it isn't refused. */
  refused(name: string, now = Date.now()) {
    const t = this.targets.get(name);
    const r = this.turnedAway.get(name);
    return Boolean(t && r && r.key === mark(t) && now - r.at < REFUSED_MS);
  }
  /** Whether its last word on that key was a refusal, longer ago than that is believed for. A good answer ends it, and another refusal begins it anew. */
  doubted(name: string, now = Date.now()) {
    const t = this.targets.get(name);
    const r = this.turnedAway.get(name);
    return Boolean(t && r && r.key === mark(t) && now - r.at >= REFUSED_MS);
  }
  private turned(name: string, t: Target, away: boolean) {
    const r = this.turnedAway.get(name);
    if (away) this.turnedAway.set(name, { key: mark(t), at: Date.now() });
    else if (r?.key !== mark(t)) return;
    else this.turnedAway.delete(name);
    this.onTurn();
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
    // Liner Code Cli sends one header, and picks it by the address it calls, which is this one: Anthropic's own Messages take the other.
    if (by.bearer && !by.apiKey && !bearerToo(t.url) && /\/messages(?:\/|$)/.test(rest)) {
      delete headers.authorization;
      headers["x-api-key"] = t.key;
    }
    // OpenCode Go refuses a chat that doesn't say which conversation it is, and asks a program for its own name. OpenCode says both by
    // itself. Liner Code Cli can't tell that this address is Go's, and has its conversation's id under another name.
    if (isGo(t.url) && !headers["x-opencode-session"]) Object.assign(headers, goSession(t.url, headers["x-session-affinity"]), { "user-agent": `Liner-Code/${VERSION}` });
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
    const runs = req.method === "POST" && RUNS_MODEL.test(u.pathname);
    if (runs && r.ok) this.turned(name, t, false);
    if (runs && (r.status === 401 || r.status === 403)) {
      // Never streamed: read whole for what it is about, then handed on as it came.
      const said = await r.arrayBuffer().then((b) => Buffer.from(b), () => undefined);
      // Cut short: what it was about isn't known, so nothing is said of the key.
      if (!said) return void res.destroy();
      if (refuses(r.status, said.toString("utf8", 0, REFUSAL_CHARS))) this.turned(name, t, true);
      return void res.writeHead(r.status, out).end(said);
    }
    res.writeHead(r.status, out);
    if (!r.body) return void res.end();
    const body = Readable.fromWeb(r.body as unknown as WebStream);
    body.on("error", () => res.destroy());
    body.pipe(res);
  }
}
