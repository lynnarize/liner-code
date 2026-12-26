/*
  A small client for Composio's MCP server, over HTTP: one address, a session the server names, answers as JSON or as a stream of
  events. Only this and account.ts talk to Composio, and only five of its seven tools are ever called (TOOLS): the two that run
  code where the person's sign-ins are have no name here at all.

  What a call came to is told by how it ended (`AppsError.end`), as a mail hangs on it: Composio said no, so nothing ran (`refused`);
  it never left this computer (`away`); or nobody knows (`lost`: no answer in time, a line cut in the middle, a fault of the server's),
  when it may have run and is never tried again by itself. What Composio answers is read as anybody's: a limit on its size, and only
  fields whose types were checked. Its words are passed on only inside an answer; a failed call has words of its own, as fetch's name
  the address.
*/
import { asRecord, asText } from "../telegram/tg-api.ts";
import { VERSION } from "../version.ts";
import { composioUrl, SIGN_AGAIN, SignError } from "./account.ts";

/** The only tools of Composio's own that are called, by what they are for here. */
export const TOOLS = { find: "COMPOSIO_SEARCH_TOOLS", schemas: "COMPOSIO_GET_TOOL_SCHEMAS", use: "COMPOSIO_MULTI_EXECUTE_TOOL", connect: "COMPOSIO_MANAGE_CONNECTIONS", wait: "COMPOSIO_WAIT_FOR_CONNECTIONS" } as const;
type Tool = (typeof TOOLS)[keyof typeof TOOLS];

/** How long connecting may take, and a call; the most of an answer that is read; and how many calls go at once for the whole app. */
export const OPEN_MS = 30_000;
export const CALL_MS = 60_000;
export const ANSWER_MAX = 2_000_000;
export const AT_ONCE = 3;

export type AppsEnd = "refused" | "lost" | "away" | "stopped" | "signin" | "busy";
export class AppsError extends Error {
  readonly end: AppsEnd;
  /** Seconds until it is worth trying again, where Composio said. */
  readonly after: number;
  /** Asked again the same way, it ends the same way. */
  readonly same: boolean;
  constructor(end: AppsEnd, words: string, after = 0, same = false) {
    super(words);
    this.end = end;
    this.after = after;
    this.same = same;
  }
}
const AWAY = "Composio can't be reached now, so nothing was done.";
const LOST = "Composio didn't answer in time.";
const ODD = "Composio answered in a way Liner Code can't read.";
const FAULT = "Composio had a fault and didn't say what came of this.";
/** The codes of its protocol that say something broke on its side, not that it was asked for something it doesn't do. */
const FAULTS = (code: unknown) => code === -32603 || (typeof code === "number" && code <= -32000 && code >= -32099);
/** What fails before anything was sent: no name for the address, nobody there, no way to it. */
const NEVER_LEFT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "ENETDOWN", "EHOSTUNREACH", "EHOSTDOWN", "EADDRNOTAVAIL", "UND_ERR_CONNECT_TIMEOUT"]);
const codeOf = (e: unknown): string => {
  const x = e as { code?: unknown; cause?: unknown; errors?: unknown[] } | undefined;
  if (typeof x?.code === "string") return x.code;
  if (Array.isArray(x?.errors) && x.errors.length) return codeOf(x.errors[0]);
  return x?.cause ? codeOf(x.cause) : "";
};
const PROTOCOL = "2025-06-18";

/** What opens the account, as the client asks for it (account.ts). */
export type Opens = { header(): Promise<Record<string, string>>; refused(sent: Record<string, string>): Promise<boolean>; ended(): void };
type Session = { id?: string; protocol: string; /** The input schema of each of its tools, as the live server lists them. */ tools: Map<string, Record<string, unknown>>; /** Whose it is: another key or sign-in has another. */ of: Opens };
type Went = { status: number; session?: string; after: number; message?: Record<string, unknown> };

export class Client {
  private env: NodeJS.ProcessEnv;
  private session?: Session;
  private opening?: { of: Opens; p: Promise<Session> };
  private n = 0;
  private going = 0;
  private queue: (() => void)[] = [];
  /** For tests. */
  openMs = OPEN_MS;
  callMs = CALL_MS;
  againMs = 1500;

  constructor(env: NodeJS.ProcessEnv) {
    this.env = env;
  }
  /** Lets go of the session: the account changed. */
  forget() {
    this.session = undefined;
    this.opening = undefined;
  }

  /** Waits for one of the few places a call may go in. Let go of in the queue, it never went. */
  private async place(signal?: AbortSignal) {
    if (signal?.aborted) throw new AppsError("stopped", "Stopped.");
    if (this.going < AT_ONCE) return void this.going++;
    await new Promise<void>((ok, no) => {
      const go = () => (signal?.removeEventListener("abort", over), ok());
      const over = () => ((this.queue = this.queue.filter((x) => x !== go)), no(new AppsError("stopped", "Stopped.")));
      this.queue.push(go);
      signal?.addEventListener("abort", over, { once: true });
    });
  }
  private leave() {
    const next = this.queue.shift();
    // Its place goes straight to the next one, so the count stays.
    if (next) next();
    else this.going--;
  }

  /** Whether the account opens: a session is made and its tools are read. */
  async open(as: Opens, signal?: AbortSignal): Promise<Session> {
    if (this.session?.of === as) return this.session;
    // Two that ask at once wait for one opening; what stops one of them doesn't stop it for the other.
    if (this.opening?.of !== as) {
      const p = this.opened(as).finally(() => this.opening?.p === p && (this.opening = undefined));
      this.opening = { of: as, p };
      p.catch(() => {});
    }
    const p = this.opening!.p;
    if (!signal) return p;
    return new Promise((ok, no) => {
      const over = () => no(new AppsError("stopped", "Stopped."));
      if (signal.aborted) return over();
      signal.addEventListener("abort", over, { once: true });
      p.then(ok, no).finally(() => signal.removeEventListener("abort", over));
    });
  }
  private async opened(as: Opens): Promise<Session> {
    const hello = await this.asked(as, { method: "initialize", params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "liner-code", title: "Liner Code", version: VERSION } } }, { ms: this.openMs });
    const r = asRecord(hello.message?.result);
    const said = asText(r?.protocolVersion, 40);
    const s: Session = { ...(hello.session ? { id: hello.session } : {}), protocol: /^\d{4}-\d{2}-\d{2}$/.test(said) ? said : PROTOCOL, tools: new Map(), of: as };
    if (!r) throw new AppsError("refused", ODD);
    await this.asked(as, { method: "notifications/initialized" }, { ms: this.openMs, session: s, told: true });
    let cursor: string | undefined;
    for (let i = 0; i < 5; i++) {
      const got = asRecord((await this.asked(as, { method: "tools/list", params: cursor ? { cursor } : {} }, { ms: this.openMs, session: s })).message?.result);
      for (const t of Array.isArray(got?.tools) ? got.tools : []) {
        const x = asRecord(t);
        if (x && typeof x.name === "string") s.tools.set(x.name, asRecord(x.inputSchema) ?? {});
      }
      cursor = asText(got?.nextCursor, 2000) || undefined;
      if (!cursor) break;
    }
    if (!s.tools.has(TOOLS.use)) throw new AppsError("refused", "Composio didn't offer the tools apps need. Try again later.");
    this.session = s;
    return s;
  }

  /**
    One of its tools, with what it is given built from what the live server says it takes (`give`). `looks`: it only looks, so one that
    a busy or faulty server didn't answer is tried once more; nothing else ever is.
  */
  async call(as: Opens, tool: Tool, give: (schema: Record<string, unknown>) => Record<string, unknown>, o: { looks?: boolean; signal?: AbortSignal; ms?: number } = {}): Promise<Record<string, unknown>> {
    await this.place(o.signal);
    try {
      for (let tries = 0; ; tries++) {
        try {
          return await this.once(as, tool, give, o);
        } catch (e) {
          const again = o.looks && !tries && !o.signal?.aborted && e instanceof AppsError && !e.same && (e.end === "busy" || e.end === "lost" || e.end === "away") && e.after <= 5;
          if (!again) throw e;
          await new Promise<void>((ok) => {
            const t = setTimeout(done, e.after * 1000 || this.againMs);
            o.signal?.addEventListener("abort", done, { once: true });
            function done() {
              clearTimeout(t);
              o.signal?.removeEventListener("abort", done);
              ok();
            }
          });
        }
      }
    } finally {
      this.leave();
    }
  }
  private async once(as: Opens, tool: Tool, give: (schema: Record<string, unknown>) => Record<string, unknown>, o: { looks?: boolean; signal?: AbortSignal; ms?: number }): Promise<Record<string, unknown>> {
    for (let fresh = false; ; fresh = true) {
      const s = await this.open(as, o.signal).catch((e) => {
        // No answer while it connects: the call itself never went.
        throw e instanceof AppsError && e.end === "lost" ? new AppsError("away", AWAY, e.after) : e;
      });
      const schema = s.tools.get(tool);
      if (!schema) throw new AppsError("refused", "Composio doesn't offer this now. Try again later.");
      const got = await this.asked(as, { method: "tools/call", params: { name: tool, arguments: give(schema) } }, { ms: o.ms ?? this.callMs, session: s, signal: o.signal, lostSession: !fresh });
      // The session ended there: nothing ran, so it goes once more in a new one.
      if (got === GONE) {
        if (this.session === s) this.session = undefined;
        continue;
      }
      const m = got.message;
      const error = asRecord(m?.error);
      // A fault or a time that ran out is no no: it may have run. A look has nothing to have done.
      if (error && !o.looks && FAULTS(error.code) && !/session/i.test(asText(error.message, 300))) throw new AppsError("lost", FAULT);
      if (error) throw new AppsError("refused", `Composio said no: ${asText(error.message, 300) || "it gave no reason"}`);
      const r = asRecord(m?.result);
      if (!r) throw new AppsError("lost", ODD);
      return answerOf(r);
    }
  }

  /** One message there and back. A sign-in taken no more is renewed once and tried again: nothing ran, as it was refused at the door. */
  private async asked(as: Opens, m: { method: string; params?: Record<string, unknown> }, o: { ms: number; session?: Session; signal?: AbortSignal; told?: boolean; lostSession?: boolean }): Promise<Went | typeof GONE> {
    for (let again = false; ; again = true) {
      let header: Record<string, string>;
      try {
        header = await as.header();
      } catch (e) {
        throw e instanceof SignError ? new AppsError(e.out ? "signin" : "away", e.message) : e;
      }
      const went = await this.went(header, m, o);
      if (went.status === 401) {
        let newer = false;
        try {
          newer = !again && (await as.refused(header));
        } catch (e) {
          if (!(e instanceof SignError)) throw e;
          throw new AppsError(e.out ? "signin" : "away", e.message);
        }
        if (newer) continue;
        // The renewed one isn't taken either: another renewal would end the same.
        as.ended();
        throw new AppsError("signin", SIGN_AGAIN);
      }
      if (o.lostSession && o.session?.id && (went.status === 404 || (went.status === 400 && /session/i.test(asText(asRecord(went.message?.error)?.message, 300))))) return GONE;
      if (went.status === 429) throw new AppsError("busy", `Composio takes no more calls just now, so nothing was done.${whenWords(went.after)}`, went.after);
      // A fault of the server's own says nothing about whether the call was done.
      if (went.status >= 500) throw new AppsError("lost", `Composio had a fault and didn't say what came of this.${whenWords(went.after)}`, went.after);
      if (went.status === 403) throw new AppsError("refused", "Composio didn't let this account do that.");
      if (went.status >= 400) throw new AppsError("refused", `Composio refused the call (${went.status}), so nothing was done.`);
      if (!o.told && !went.message) throw new AppsError("lost", ODD);
      return went;
    }
  }

  private async went(header: Record<string, string>, m: { method: string; params?: Record<string, unknown> }, o: { ms: number; session?: Session; signal?: AbortSignal; told?: boolean }): Promise<Went> {
    const url = composioUrl(this.env);
    if (!url) throw new AppsError("away", "LINER_COMPOSIO_URL has to be an address on this computer, like http://127.0.0.1:7802/mcp.");
    if (o.signal?.aborted) throw new AppsError("stopped", "Stopped.");
    const id = o.told ? undefined : ++this.n;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), o.ms);
    const over = () => stop.abort();
    o.signal?.addEventListener("abort", over, { once: true });
    let sent = false;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(o.session ? { "mcp-protocol-version": o.session.protocol, ...(o.session.id ? { "mcp-session-id": o.session.id } : {}) } : {}), ...header },
        body: JSON.stringify({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), ...m }),
        // A key never follows an address somebody else names.
        redirect: "error",
        signal: stop.signal,
      });
      sent = true;
      const session = res.headers.get("mcp-session-id") ?? undefined;
      const after = afterOf(res.headers.get("retry-after"));
      const found = await answered(res, id);
      return { status: res.status, after, ...(session && /^[\x21-\x7e]{1,500}$/.test(session) ? { session } : {}), ...(found ? { message: found } : {}) };
    } catch (e) {
      if (o.signal?.aborted) throw new AppsError("stopped", "Stopped.");
      if (!sent && NEVER_LEFT.has(codeOf(e))) throw new AppsError("away", AWAY);
      if (e instanceof TooLong) throw new AppsError("lost", "Composio's answer is over 2 MB, more than is read here. Ask for less at a time.", 0, true);
      throw new AppsError("lost", LOST);
    } finally {
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", over);
    }
  }
}
const GONE = { status: 0, after: 0 } as Went;

class TooLong extends Error {}
/** Seconds from a retry-after, as a number or a date; none that makes no sense. */
function afterOf(h: string | null): number {
  if (!h) return 0;
  const n = /^\d+$/.test(h.trim()) ? Number(h) : (Date.parse(h) - Date.now()) / 1000;
  return Number.isFinite(n) && n > 0 ? Math.min(Math.ceil(n), 3600) : 0;
}
/** When it is worth trying again, as a sentence after another. */
export const whenWords = (after: number) => (!after ? " Try again in a minute." : after < 90 ? ` Try again in ${after} seconds.` : ` Try again in ${Math.ceil(after / 60)} minutes.`);

/** The message that answers `id`, out of a JSON answer or a stream of events; the stream is let go of once it came. */
async function answered(res: Response, id: number | undefined): Promise<Record<string, unknown> | undefined> {
  const stream = /^text\/event-stream/i.test(res.headers.get("content-type") ?? "");
  const mine = (x: unknown) => (Array.isArray(x) ? x : [x]).map(asRecord).find((m) => m && (m.result !== undefined || m.error !== undefined) && (m.id === id || (m.id === null && m.error !== undefined)));
  const read = (text: string) => {
    try {
      return mine(JSON.parse(text));
    } catch {
      return undefined;
    }
  };
  const decode = new TextDecoder();
  let size = 0;
  let text = "";
  let data: string[] = [];
  for await (const part of res.body ?? []) {
    if ((size += part.length) > ANSWER_MAX) throw new TooLong();
    text += decode.decode(part, { stream: true });
    if (!stream) continue;
    for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n")) {
      const line = text.slice(0, at).replace(/\r$/, "");
      text = text.slice(at + 1);
      if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
      else if (!line && data.length) {
        const found = read(data.join("\n"));
        data = [];
        // Leaving the loop lets go of the stream.
        if (found) return found;
      }
    }
  }
  text += decode.decode();
  if (!stream) return id === undefined ? undefined : read(text);
  if (text.startsWith("data:")) data.push(text.slice(5).replace(/^ /, ""));
  return data.length ? read(data.join("\n")) : undefined;
}

/**
  What one of its tools answered: { data, error, successful }, as its docs have it, from the structured part or from the words it sent.
  Words that aren't that are its error when it says it is one, and its data else.
*/
function answerOf(r: Record<string, unknown>): Record<string, unknown> {
  const words = (Array.isArray(r.content) ? r.content : []).flatMap((c) => ((x) => (x?.type === "text" && typeof x.text === "string" ? [x.text] : []))(asRecord(c))).join("\n");
  let body = asRecord(r.structuredContent);
  if (!body) {
    try {
      body = asRecord(JSON.parse(words));
    } catch {
      // plain words
    }
  }
  if (!body) return r.isError === true ? { successful: false, error: words.slice(0, 2000) } : { successful: true, data: { text: words } };
  if (body.data === undefined && body.successful === undefined && body.error === undefined) body = { data: body };
  return r.isError === true && body.successful === undefined ? { ...body, successful: false } : body;
}

/* What a tool is given, by what the live server says it takes. */

/** Whether a schema lists its fields at all: one that doesn't takes what the docs say. */
const lists = (schema: Record<string, unknown> | undefined) => asRecord(schema?.properties);
/**
  The fields wanted, under the names this schema has for them, and none it doesn't list. `want`: a field's names, the likeliest first,
  and its value; undefined is left out.
*/
export function given(schema: Record<string, unknown> | undefined, want: [names: string[], value: unknown][]): Record<string, unknown> {
  const props = lists(schema);
  const out: Record<string, unknown> = {};
  for (const [names, value] of want) {
    if (value === undefined) continue;
    const name = props ? names.find((n) => n in props) : names[0];
    if (name) out[name] = value;
  }
  return out;
}
/** The schema of one field of a schema, or of what a list of it holds. */
export function fieldOf(schema: Record<string, unknown> | undefined, names: string[], of: "items" | "itself" = "itself"): Record<string, unknown> | undefined {
  const props = lists(schema);
  const f = asRecord(props?.[names.find((n) => props && n in props) ?? ""]);
  return of === "items" ? asRecord(f?.items) : f;
}

