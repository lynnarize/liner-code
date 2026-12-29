/*
  The Mac's door, as this computer calls it: every call starts here, the Mac never calls back. Its address is the Liner MCP
  listener's public one with COMPUTERS_PATH after it. The key goes as a bearer token, so only over https, or plain http to
  this computer itself (a test's fake door). Redirects aren't followed: one would carry the key elsewhere.

  An environment the Mac added over SSH reaches it through a Unix socket instead, `unix:<path>`: the far end of the SSH
  tunnel, inside this computer's own 0700 Liner home. A TCP port on 127.0.0.1 could be taken by any other account here
  while the tunnel is down, and that account would then be the Mac; a socket in a folder only this account can enter can't.
*/
import { createHash } from "node:crypto";
import { request } from "node:http";
import { isAbsolute, normalize, sep } from "node:path";
import { homeOf } from "./home.ts";
import { ANSWER_PATH, COMPUTERS_PATH, FILE_PATH, INBOX_WAIT_MS, SENT_FILE_BYTES, type SentFile, type ComputerConfig, type InboxAck, type InboxResponse, type PairRequest, type PairResponse, type PushRequest, type PushResponse } from "../../../contracts/src/computers.ts";

/** An answer the door gave that wasn't a yes; `status` 0 when it didn't answer at all. */
export class DoorError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/**
  The door's address as kept: https (or http to this computer), with COMPUTERS_PATH at its end once; or `unix:<path>`, a socket
  inside `home` (Liner's own folder here) and nowhere else. Throws a sentence otherwise.
*/
export function doorUrl(to: string, home: string = homeOf()): string {
  if (to.trim().startsWith("unix:")) return `unix:${socketIn(to.trim().slice(5), home)}`;
  const u = URL.parse(to.trim());
  if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) throw new Error("--to is the address Liner Code on your Mac gave, starting with https://.");
  if (u.protocol === "http:" && !LOCAL.has(u.hostname)) throw new Error("The Mac's address has to start with https://: this computer's key would go over plain http.");
  if (u.search || u.hash || u.username || u.password) throw new Error("The Mac's address is a plain address, with nothing after ? or #.");
  const path = u.pathname.replace(/\/+$/, "");
  return `${u.origin}${path.endsWith(COMPUTERS_PATH) ? path : `${path}${COMPUTERS_PATH}`}`;
}

/** A socket path as the tunnel's end may be: absolute, plain (no . or .. parts), inside `home`, short enough for a socket. */
export function socketIn(path: string, home: string): string {
  const root = normalize(home).replace(/[\\/]+$/, "");
  if (!isAbsolute(path) || normalize(path) !== path || !path.startsWith(`${root}${sep}`) || path.length > 100 || /[\u0000-\u001f]/.test(path)) throw new Error(`The Mac's socket has to be in ${root}, this computer's own Liner folder.`);
  return path;
}

/**
  fetch, for a door on a Unix socket: the request goes to the socket with Host localhost and comes back as a Response. No
  redirect is followed (none can be: nothing here reads Location).
*/
export function socketFetch(socketPath: string): typeof fetch {
  return ((input: string | URL | Request, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => {
      const u = new URL(String(input));
      const headers: Record<string, string> = { host: "localhost" };
      new Headers(init.headers).forEach((v, k) => (headers[k] = v));
      const body = typeof init.body === "string" ? Buffer.from(init.body) : undefined;
      if (body) headers["content-length"] = String(body.length);
      const req = request({ socketPath, path: `${u.pathname}${u.search}`, method: init.method ?? "GET", headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("error", reject);
        res.on("end", () => {
          const status = res.statusCode ?? 502;
          const h = new Headers();
          for (const [k, v] of Object.entries(res.headers)) if (typeof v === "string") h.set(k, v);
          resolve(new Response([101, 204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers: h }));
        });
      });
      const signal = init.signal;
      if (signal) {
        if (signal.aborted) return void req.destroy(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
        signal.addEventListener("abort", () => req.destroy(signal.reason instanceof Error ? signal.reason : new Error("aborted")), { once: true });
      }
      req.on("error", reject);
      req.end(body);
    })) as typeof fetch;
}

/** A call to the door at `to` (as doorUrl keeps it) for `path` past COMPUTERS_PATH: over its socket, or by fetch. */
export function doorFetch(to: string, path: string, init: RequestInit, f: typeof fetch = fetch): Promise<Response> {
  if (to.startsWith("unix:")) return socketFetch(to.slice(5))(`http://localhost${COMPUTERS_PATH}${path}`, init);
  return f(`${to}${path}`, init);
}

/** How long one call may take; a long-poll gets the door's own wait and some. */
const CALL_MS = 30_000;
const POLL_MS = INBOX_WAIT_MS + 20_000;
/** An answer or a file may be many megabytes over a slow line. */
const ANSWER_MS = 2 * 60_000;

export class Door {
  readonly to: string;
  private key?: string;
  private fetch: typeof fetch;
  constructor(to: string, key?: string, f: typeof fetch = fetch, home?: string) {
    this.to = doorUrl(to, home);
    this.key = key;
    this.fetch = f;
  }

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown, o: { ms?: number; signal?: AbortSignal; /** `body` holds its JSON as text, sent as it is. */ raw?: true } = {}): Promise<T> {
    const signal = o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(o.ms ?? CALL_MS)]) : AbortSignal.timeout(o.ms ?? CALL_MS);
    let r: Response;
    try {
      r = await doorFetch(this.to, path, {
        method,
        headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(this.key ? { authorization: `Bearer ${this.key}` } : {}), accept: "application/json" },
        ...(body !== undefined ? { body: o.raw ? (body as { json: string }).json : JSON.stringify(body) } : {}),
        redirect: "error",
        signal,
      }, this.fetch);
    } catch (e) {
      throw new DoorError(0, `The Mac didn't answer (${e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e)}).`);
    }
    const text = await r.text().catch(() => "");
    if (!r.ok) {
      let said = "";
      try {
        said = String((JSON.parse(text) as { error?: unknown }).error ?? "");
      } catch {
        said = text.slice(0, 200);
      }
      throw new DoorError(r.status, said || `The Mac answered ${r.status}.`);
    }
    try {
      return (text ? JSON.parse(text) : {}) as T;
    } catch {
      throw new DoorError(r.status, "The Mac's answer wasn't JSON.");
    }
  }

  pair(req: PairRequest) {
    return this.call<PairResponse>("POST", "/pair", req);
  }
  config() {
    return this.call<ComputerConfig>("GET", "/config");
  }
  push(req: PushRequest) {
    return this.call<PushResponse>("POST", "/events", req);
  }
  /** `fresh`: this Liner just started, so what the Mac handed out before and never heard of again is wanted now, not in a minute. A Mac on an older Liner Code ignores it. */
  inbox(signal?: AbortSignal, fresh = false) {
    return this.call<InboxResponse>("GET", `/inbox?wait=1${fresh ? "&fresh=1" : ""}`, undefined, { ms: POLL_MS, signal });
  }
  ack(ids: string[]) {
    return this.call<unknown>("POST", "/inbox/ack", { ids } satisfies InboxAck);
  }
  /** What the Mac asked (InboxCommand "ask"), answered. `body` is JSON already: it was cleaned of keys as text. */
  answer(id: string, body: string) {
    return this.call<unknown>("POST", `${ANSWER_PATH}/${encodeURIComponent(id)}`, { json: body }, { ms: ANSWER_MS, raw: true });
  }
  /** A file the person attached to a message, by the id the message names it with; only the very bytes the Mac said it sent. */
  async file(f: SentFile): Promise<Buffer> {
    if (!/^[0-9a-z]{10}$/.test(f.id) || !(f.size <= SENT_FILE_BYTES)) throw new DoorError(0, "That isn't a file the Mac sent.");
    let r: Response;
    try {
      r = await doorFetch(this.to, `${FILE_PATH}/${f.id}`, { method: "GET", headers: { ...(this.key ? { authorization: `Bearer ${this.key}` } : {}) }, redirect: "error", signal: AbortSignal.timeout(ANSWER_MS) }, this.fetch);
    } catch (e) {
      throw new DoorError(0, `The Mac didn't answer (${e instanceof Error ? e.message : String(e)}).`);
    }
    if (!r.ok) throw new DoorError(r.status, "The Mac doesn't have it any more.");
    const bytes = Buffer.from(await r.arrayBuffer());
    if (bytes.length !== f.size || createHash("sha256").update(bytes).digest("hex") !== f.sha256) throw new DoorError(r.status, "It didn't arrive whole.");
    return bytes;
  }
}
