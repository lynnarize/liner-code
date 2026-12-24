/*
  Telegram's Bot API, called with one bot's token. The token is part of every address here, so nothing of a failed call is passed on
  as it came: fetch's own errors name the address, and so does their cause. What leaves this file is a TgError with words of its own.

  A call ends in one of three ways, and a message to a customer hangs on which: Telegram did it; Telegram said no (`refused`), so it
  isn't done; or nobody knows (`lost`: no answer in time, a line cut in the middle, a server fault), when it may have been done and
  is never tried again by itself. `away` is a no too: the call never left this computer.

  What Telegram answers is read as anybody's: a limit on its size, and only fields whose types were checked (as* below).
*/

/** Telegram's own address. Another is taken only from the environment, and only on this computer (a stand-in for tests), so no setting can send a token elsewhere. */
export const TELEGRAM_API = "https://api.telegram.org";
export function telegramApi(env: NodeJS.ProcessEnv): string | undefined {
  const other = env.LINER_TELEGRAM_API;
  if (!other) return TELEGRAM_API;
  const u = URL.parse(other);
  // One that is set and isn't on this computer is no address at all: falling back to the real one would send it a stand-in's token.
  return u && u.protocol === "http:" && u.hostname === "127.0.0.1" && !u.username && !u.password && u.pathname === "/" && !u.search ? u.origin : undefined;
}

/** How a token looks: the bot's own number, a colon and its secret. Checked before it is put in an address. */
const TOKEN = /^(\d{5,20}):[A-Za-z0-9_-]{30,100}$/;
export const tokenOk = (s: string) => TOKEN.test(s);
/** The Telegram bot a token is of, by its number: the same for a token made anew. */
export const botOfToken = (s: string) => Number(TOKEN.exec(s)?.[1] ?? 0);

export type TgEnd = "refused" | "lost" | "away" | "stopped";
export class TgError extends Error {
  readonly end: TgEnd;
  /** Telegram's own code (401, 409, 429) and words, with a no of its. */
  readonly status: number;
  readonly said: string;
  /** How many seconds it asks to wait. */
  readonly after: number;
  constructor(end: TgEnd, words: string, o: { status?: number; said?: string; after?: number } = {}) {
    super(words);
    this.end = end;
    this.status = o.status ?? 0;
    this.said = o.said ?? "";
    this.after = o.after ?? 0;
  }
}

/** How long a call may take, and the most of an answer that is read. */
export const CALL_MS = 20_000;
const ANSWER_MAX = 16_000_000;
/** What fails before anything was sent: no name for the address, nobody there, no way to it. */
const NEVER_LEFT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "ENETDOWN", "EHOSTUNREACH", "EHOSTDOWN", "EADDRNOTAVAIL", "UND_ERR_CONNECT_TIMEOUT"]);
const codeOf = (e: unknown): string => {
  const x = e as { code?: unknown; cause?: unknown; errors?: unknown[] } | undefined;
  if (typeof x?.code === "string") return x.code;
  if (Array.isArray(x?.errors) && x.errors.length) return codeOf(x.errors[0]);
  return x?.cause ? codeOf(x.cause) : "";
};

async function textOf(res: Response): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body ?? []) {
    size += part.length;
    if (size > ANSWER_MAX) throw new Error("too long");
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

export class TgApi {
  private base: string | undefined;
  private token: string;
  /** Told what time it is at Telegram, by the date each answer carries: this computer's own clock may be days off. */
  private clock?: (at: number) => void;
  constructor(base: string | undefined, token: string, clock?: (at: number) => void) {
    this.base = base;
    this.token = token;
    this.clock = clock;
  }

  /** One call. `ms`: how long it may take; `signal`: stops it. Throws a TgError and nothing else. */
  async call(method: string, params: Record<string, unknown> = {}, o: { ms?: number; signal?: AbortSignal } = {}): Promise<unknown> {
    if (!this.base) throw new TgError("away", "LINER_TELEGRAM_API has to be an address on this computer, like http://127.0.0.1:7801.");
    if (!tokenOk(this.token)) throw new TgError("refused", "Telegram refused the token.", { status: 401 });
    // A clock of its own, so it can be let go: a signal that times out by itself keeps going after the call ended.
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), o.ms ?? CALL_MS);
    const over = () => stop.abort();
    if (o.signal?.aborted) stop.abort();
    o.signal?.addEventListener("abort", over, { once: true });
    let status = 0;
    let text = "";
    try {
      const res = await fetch(`${this.base}/bot${this.token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(params), redirect: "error", signal: stop.signal });
      status = res.status;
      const at = Date.parse(res.headers.get("date") ?? "");
      if (at > 0) this.clock?.(at);
      text = await textOf(res);
    } catch (e) {
      // Only its code is looked at: its words hold the address, and the address holds the token.
      if (o.signal?.aborted) throw new TgError("stopped", "Stopped.");
      if (NEVER_LEFT.has(codeOf(e))) throw new TgError("away", "Telegram can't be reached now.");
      throw new TgError("lost", "Telegram didn't answer.");
    } finally {
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", over);
    }
    let body: Record<string, unknown> | undefined;
    try {
      body = asRecord(JSON.parse(text));
    } catch {
      // not Telegram's kind of answer: below
    }
    if (body?.ok === true) return body.result;
    const code = asInt(body?.error_code) ?? status;
    // A fault of the server's own says nothing about whether the call was done, whatever words it comes with.
    if (body?.ok !== false || code >= 500 || code < 400) throw new TgError("lost", "Telegram answered in a way that can't be read.", { status: code });
    const said = asText(body.description, 200).replaceAll(this.token, "…");
    throw new TgError("refused", `Telegram said no${said ? `: ${said}` : "."}`, { status: code, said, after: Math.max(0, asInt(asRecord(body.parameters)?.retry_after) ?? 0) });
  }
}

/* What an answer holds, by its type and nothing taken for granted. */

export const asRecord = (x: unknown): Record<string, unknown> | undefined => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined);
/** A whole number a computer counts exactly: Telegram's ids stay under 2^52. */
export const asInt = (x: unknown): number | undefined => (typeof x === "number" && Number.isSafeInteger(x) ? x : undefined);
export const asText = (x: unknown, max: number): string => (typeof x === "string" ? x.slice(0, max) : "");
