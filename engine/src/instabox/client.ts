/*
  What Liner Code asks of Instabox's API (https://instabox.sh/docs), and the only place that does. The person's key or sign-in goes in a
  header of these calls and nowhere else: to INSTABOX_API alone, with no redirect followed, and it is never in an error, a log line or
  an address. An answer is data: read up to a size and within a time, and each part of it is checked by whoever uses it.

  Every change carries an Idempotency-Key of its own, so one sent again after its answer was lost is done once. What went wrong is a
  BoxError: one plain sentence for the person, and what kind of thing it is.
*/
import { randomUUID } from "node:crypto";
import { INSTABOX_API, type InstaboxProblem } from "../../../contracts/src/instabox.ts";

/**
  Instabox's address. Another is taken only from the environment, and only on this computer (a stand-in for tests), so no setting can
  send a key elsewhere. One that is set and isn't on this computer is no address at all.
*/
export function instaboxUrl(env: NodeJS.ProcessEnv): string | undefined {
  const other = env.LINER_INSTABOX_URL;
  if (!other) return INSTABOX_API;
  const u = URL.parse(other);
  return u && u.protocol === "http:" && u.hostname === "127.0.0.1" && !u.username && !u.password && u.pathname === "/" && !u.search && !u.hash ? u.origin : undefined;
}

/** `code`: Instabox's own word for it ("" when none came). `unclear`: no answer came, so what was asked may have been done all the same. */
export class BoxError extends Error {
  readonly kind: InstaboxProblem["kind"];
  readonly code: string;
  readonly status: number;
  readonly unclear: boolean;
  /** Until when it isn't to be tried again, where Instabox said. */
  readonly until?: number;
  /** The change that is under way there already. */
  readonly operationId?: string;
  /** One line for the person to run on the computer itself, where the message asks for it. */
  readonly command?: string;
  constructor(kind: InstaboxProblem["kind"], message: string, o: { code?: string; status?: number; unclear?: boolean; until?: number; operationId?: string; command?: string } = {}) {
    super(message);
    this.kind = kind;
    this.code = o.code ?? "";
    this.status = o.status ?? 0;
    this.unclear = o.unclear === true;
    this.until = o.until;
    this.operationId = o.operationId;
    this.command = o.command;
  }
}

export const AWAY = "Instabox can't be reached now. Look at your internet connection, then try again.";
const ODD = "Instabox answered in a way Liner Code can't read. Try again in a few minutes.";
export const BAD_KEY = "Instabox doesn't take this key. Make a new one there, then connect again.";
export const SIGN_AGAIN = "Instabox takes this sign-in no more. Sign in again.";
/** Not the person's doing and not a check of what they did: the host under it is being worked on. */
export const HELD = "Instabox paused this computer for maintenance of its own. Try again later.";
/** An answer to a question asked with another account than the one connected by now: nothing of it is taken in. */
export const SWITCHED = "The Instabox account changed meanwhile. Try again.";
const SCOPE = "This key isn't allowed to do that. Make one that can read, write and delete machines, then connect again.";

/** How long a call may take, how long one that waits for a change there (a long poll) may, and the most that is read of an answer. */
const CALL_MS = 30_000;
const MOST_BYTES = 4 * 1024 * 1024;

export const asRecord = (x: unknown): Record<string, unknown> | undefined => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined);
/** A line of someone else's words as the app shows it: no control characters, and short. */
export const line = (x: unknown, max = 160) => (typeof x === "string" ? x.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, " ").trim().slice(0, max) : "");
export const timeOf = (x: unknown): number | undefined => {
  const n = typeof x === "string" && x.length < 60 ? Date.parse(x) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

const LIMITS: Record<string, string> = {
  quota_exceeded: "Your Instabox plan has no room for that. Delete a computer there, or change the plan.",
  template_limit: "Your Instabox plan has no room for that. Delete a computer there, or change the plan.",
  concurrency_limit: "Your Instabox plan has no room for that. Delete a computer there, or change the plan.",
  spec_not_allowed: "Your Instabox plan doesn't have that size, or doesn't let a computer stay on.",
  credit_exhausted: "The free hours of your Instabox account are used up for this month.",
  early_allowance_ended: "Your Instabox plan runs fewer computers at once now. Let another one sleep first.",
  spend_limit_reached: "Your Instabox account has reached the spending limit you set there.",
  subscription_required: "Your Instabox plan has ended. Look at its page.",
  payment_failed: "Instabox couldn't take a payment. Look at its page.",
};

/** The errors of its own side that say nothing was done. After any other the change may have been made all the same, and only a look tells. */
const NOT_DONE = new Set(["no_capacity", "host_unavailable", "queue_expired"]);

/** What an answer that isn't a yes means, in words. `hide`: what of the call's own secrets must not come back in them. */
export function errorOf(status: number, body: unknown, o: { now?: number; retryAfter?: string | null; signIn?: boolean; /** The account pays, so it has credits rather than free hours. */ paid?: boolean; hide?: string[] } = {}): BoxError {
  const e = asRecord(asRecord(body)?.error) ?? {};
  const code = typeof e.code === "string" && /^[a-z_]{1,60}$/.test(e.code) ? e.code : "";
  const reason = typeof e.reason === "string" ? e.reason : "";
  const wait = Number(e.retryAfterSeconds ?? o.retryAfter);
  const until = Number.isFinite(wait) && wait > 0 ? (o.now ?? Date.now()) + Math.min(wait, 7 * 86_400) * 1000 : undefined;
  const operationId = typeof e.operationId === "string" && /^[\w-]{1,80}$/.test(e.operationId) ? e.operationId : undefined;
  const more = { code, status, until, operationId, unclear: status >= 500 && !NOT_DONE.has(code) };
  if (code === "credit_exhausted" && o.paid) return new BoxError("limit", "Your Instabox account has run out of credits. Look at its page.", more);
  if (code === "missing_scope" || code === "insufficient_scope") return new BoxError("account", SCOPE, more);
  if (status === 401) return new BoxError("account", o.signIn ? SIGN_AGAIN : BAD_KEY, more);
  if (code === "account_disabled") return new BoxError("account", "Instabox has closed this account. Look at its page.", more);
  if (code === "invite_required") return new BoxError("account", "Instabox hasn't let this account in yet: it asks for an invite code. Look at its page.", more);
  if (code === "card_required" || code === "payment_method_required") return new BoxError("card", "Instabox wants a card on your account first. Add one on its page, then try again.", more);
  if (code === "machine_cooldown" && reason === "admin_hold") return new BoxError("other", HELD, more);
  if (code === "machine_cooldown") return new BoxError("other", reason ? "Instabox has locked this computer after a check of its own. Look at its page." : "It ran as long as the free plan lets it, so it rests for a while.", more);
  if (Object.hasOwn(LIMITS, code)) return new BoxError("limit", LIMITS[code], more);
  if (code === "rate_limited" || status === 429) return new BoxError("limit", reason === "creates_per_day" || reason === "starts_per_day" ? "Your Instabox account has started as many computers as it may today." : "That was too many starts in a short time. Wait a few minutes, then try again.", more);
  if (status >= 500 || code === "internal" || NOT_DONE.has(code)) return new BoxError("busy", "Instabox is busy now. Try again in a few minutes.", more);
  if (code === "operation_conflict" || code === "runtime_not_ready") return new BoxError("busy", "Something else is being done with that computer at Instabox. Try again in a moment.", more);
  if (code === "machine_not_running") return new BoxError("other", "That computer isn't running at Instabox.", more);
  if (status === 404) return new BoxError("other", "Instabox doesn't have that any more.", more);
  if (status === 403) return new BoxError("account", "Instabox doesn't let this account do that.", more);
  let said = line(e.message);
  for (const s of o.hide ?? []) if (s) said = said.split(s).join("…");
  return new BoxError("other", said ? `Instabox refused that: ${said}` : ODD, more);
}

/** What opens the account: the header of a call, and what to do when it isn't taken (a sign-in may have a newer one: true to try once more). */
export type Opens = { signIn: boolean; header(): Promise<Record<string, string>>; refused(sent: Record<string, string>): Promise<boolean> };

/** Reads an answer's body up to `max` bytes; more is no answer of Instabox's. */
export async function readUpTo(r: Response, max: number): Promise<string> {
  const got: Uint8Array[] = [];
  let size = 0;
  for await (const c of (r.body ?? []) as AsyncIterable<Uint8Array>) {
    size += c.length;
    if (size > max) throw new Error("too large");
    got.push(c);
  }
  return Buffer.concat(got).toString("utf8");
}

/** A port of a computer's that Instabox gives an https address: only who has its token gets through, which `open` carries for a browser. Both come once, as the address is made or its token is another one. */
export type PublishedPort = { url: string; token?: string; open?: string };
/** What came back for one, looked at: an address over https with nothing in it but its host, and a way in that leads there and nowhere else. */
function portOf(raw: unknown, port: number): PublishedPort | undefined {
  const r = asRecord(raw);
  const u = typeof r?.url === "string" && r.url.length < 500 ? URL.parse(r.url) : null;
  if (!r || r.port !== port || r.access !== "private" || !u || u.protocol !== "https:" || !u.hostname || u.username || u.password || u.pathname !== "/" || u.search || u.hash) return undefined;
  const token = typeof r.token === "string" && /^[\x21-\x7e]{8,500}$/.test(r.token) ? r.token : undefined;
  const open = token && typeof r.tokenUrl === "string" && r.tokenUrl.length < 2000 ? URL.parse(r.tokenUrl) : null;
  return { url: u.origin, ...(token && open && open.origin === u.origin ? { token, open: open.href } : {}) };
}

type Ask = { body?: unknown; key?: string; headers?: Record<string, string>; ms?: number; opens?: Opens };

export class Client {
  private base: () => string | undefined;
  private opens: () => Opens | undefined;
  private paid: () => boolean;
  private who: () => string;
  now: () => number;

  /** `who`: a word for the account connected now, another one for another. */
  constructor(o: { env: NodeJS.ProcessEnv; opens: () => Opens | undefined; paid?: () => boolean; who?: () => string; now?: () => number }) {
    this.base = () => instaboxUrl(o.env);
    this.opens = o.opens;
    this.paid = o.paid ?? (() => false);
    this.who = o.who ?? (() => "");
    this.now = o.now ?? Date.now;
  }

  get(path: string, o: Ask = {}) {
    return this.ask("GET", path, o);
  }

  /**
    Gives a port of a computer's an https address that only its token opens. Done again it is the same address and the same token, which
    isn't said twice; `anew` makes another token, and the one before opens nothing any more. An answer that isn't of a private port is
    taken back at once: this is never one that anybody can open.
  */
  async publish(id: string, port: number, o: { name: string; anew?: boolean }): Promise<PublishedPort> {
    if (!/^[\w-]{1,80}$/.test(id) || !Number.isInteger(port) || port < 1024 || port > 65_535 || port === 5901 || port === 6768) throw new BoxError("other", "Instabox can't give that port an address.");
    let raw: unknown;
    try {
      raw = await this.ask("POST", `/v1/machines/${id}/ports`, { key: randomUUID(), body: { port, name: o.name, protocol: "http", access: "private", ...(o.anew ? { rotateToken: true } : {}) } });
    } catch (e) {
      // The words for too many are those of too many starts everywhere else.
      if (e instanceof BoxError && e.status === 429 && e.code !== "rate_limited") throw new BoxError("limit", "That computer has as many public addresses as Instabox allows. Take one away on its page there.", { code: e.code, status: e.status });
      throw e;
    }
    const got = portOf(raw, port);
    if (got) return got;
    await this.unpublish(id, port).catch(() => {});
    throw new BoxError("other", ODD);
  }
  /** Takes the address away, and ends what goes through it. One that isn't there is no fault. */
  async unpublish(id: string, port: number): Promise<void> {
    if (!/^[\w-]{1,80}$/.test(id) || !Number.isInteger(port)) return;
    try {
      await this.ask("DELETE", `/v1/machines/${id}/ports/${port}`, { key: randomUUID() });
    } catch (e) {
      if (!(e instanceof BoxError) || e.status !== 404) throw e;
    }
  }

  /** One call. `key`: the Idempotency-Key of a change. A path is made here from ids that were checked. */
  async ask(method: string, path: string, o: Ask = {}): Promise<unknown> {
    const base = this.base();
    if (!base) throw new BoxError("other", "LINER_INSTABOX_URL has to be an address on this computer, like http://127.0.0.1:7802.");
    const opens = o.opens ?? this.opens();
    if (!opens) throw new BoxError("account", "Connect Instabox again to use it.");
    // One that brings its own way in is weighed by whoever asked (an account that is being tried).
    const who = o.opens ? undefined : this.who();
    for (let again = false; ; again = true) {
      const auth = await opens.header();
      let r: Response;
      let text: string;
      try {
        r = await fetch(`${base}${path}`, {
          method,
          headers: { accept: "application/json", ...(o.body !== undefined ? { "content-type": "application/json" } : {}), ...(o.key ? { "idempotency-key": o.key } : {}), ...(o.headers ?? {}), ...auth },
          ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {}),
          redirect: "manual",
          signal: AbortSignal.timeout(o.ms ?? CALL_MS),
        });
        text = await readUpTo(r, MOST_BYTES);
      } catch {
        // The error itself may name the address or a header: only that nothing came is said.
        throw new BoxError("busy", AWAY, { unclear: true });
      }
      if (who !== undefined && who !== this.who()) throw new BoxError("account", SWITCHED, { code: "account_switched", unclear: method !== "GET" });
      // A redirect is none of its answers: what opens the account goes nowhere else.
      if (r.status >= 300 && r.status < 400) throw new BoxError("other", ODD, { status: r.status, unclear: method !== "GET" });
      if (r.status === 401 && !again && (await opens.refused(auth))) continue;
      let body: unknown;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        if (r.ok) throw new BoxError("other", ODD, { status: r.status, unclear: method !== "GET" });
      }
      if (!r.ok) {
        throw errorOf(r.status, body, { now: this.now(), retryAfter: r.headers.get("retry-after"), signIn: opens.signIn, paid: this.paid(), hide: Object.values(auth).flatMap((v) => [v, v.replace(/^Bearer /, "")]) });
      }
      return body;
    }
  }
}
