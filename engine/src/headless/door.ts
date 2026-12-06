/*
  The Mac's door, as this computer calls it: every call starts here, the Mac never calls back. Its address is the Liner MCP
  listener's public one with COMPUTERS_PATH after it. The key goes as a bearer token, so only over https, or plain http to
  this computer itself (a test's fake door, a tunnel's local end). Redirects aren't followed: one would carry the key elsewhere.
*/
import { COMPUTERS_PATH, INBOX_WAIT_MS, type ComputerConfig, type InboxAck, type InboxResponse, type PairRequest, type PairResponse, type PushRequest, type PushResponse } from "../../../contracts/src/computers.ts";

/** An answer the door gave that wasn't a yes; `status` 0 when it didn't answer at all. */
export class DoorError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** The door's address as kept: https (or http to this computer), with COMPUTERS_PATH at its end once. Throws a sentence otherwise. */
export function doorUrl(to: string): string {
  const u = URL.parse(to.trim());
  if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) throw new Error("--to is the address Liner Code on your Mac gave, starting with https://.");
  if (u.protocol === "http:" && !LOCAL.has(u.hostname)) throw new Error("The Mac's address has to start with https://: this computer's key would go over plain http.");
  if (u.search || u.hash || u.username || u.password) throw new Error("The Mac's address is a plain address, with nothing after ? or #.");
  const path = u.pathname.replace(/\/+$/, "");
  return `${u.origin}${path.endsWith(COMPUTERS_PATH) ? path : `${path}${COMPUTERS_PATH}`}`;
}

/** How long one call may take; a long-poll gets the door's own wait and some. */
const CALL_MS = 30_000;
const POLL_MS = INBOX_WAIT_MS + 20_000;

export class Door {
  readonly to: string;
  private key?: string;
  private fetch: typeof fetch;
  constructor(to: string, key?: string, f: typeof fetch = fetch) {
    this.to = doorUrl(to);
    this.key = key;
    this.fetch = f;
  }

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown, o: { ms?: number; signal?: AbortSignal } = {}): Promise<T> {
    const signal = o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(o.ms ?? CALL_MS)]) : AbortSignal.timeout(o.ms ?? CALL_MS);
    let r: Response;
    try {
      r = await this.fetch(`${this.to}${path}`, {
        method,
        headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(this.key ? { authorization: `Bearer ${this.key}` } : {}), accept: "application/json" },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        redirect: "error",
        signal,
      });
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
  inbox(signal?: AbortSignal) {
    return this.call<InboxResponse>("GET", "/inbox?wait=1", undefined, { ms: POLL_MS, signal });
  }
  ack(ids: string[]) {
    return this.call<unknown>("POST", "/inbox/ack", { ids } satisfies InboxAck);
  }
}
