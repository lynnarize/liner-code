/*
  One bot's line to Telegram: who its Telegram bot is, who the owner is, which account it stands behind, and the long poll that brings
  what was written. What it brings is handed on (telegram.ts); nothing is sent from here.

  The offset moves on only after what came was saved, so an engine that stops in the middle is given the same again, and each thing
  seen twice changes nothing the second time. Trouble is told only once it lasts, and cleared by the first call that works. A computer
  that slept is noticed by its clock, and the call that hung through it is let go at once.

  The owner is whoever opens the bot with the code this engine made for the person, in a private chat, once; an id from then on, and
  nobody else is ever taken for them. An account the bot was added to counts only when it is the owner's: anybody can add any bot to
  their own account, and what comes from there is dropped with nothing read or kept.
*/
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { BotAnswer, BotTelegram, TelegramNeeds, TelegramWay } from "../../../contracts/src/index.ts";
import { telegramDir } from "./customers.ts";
import { DiskError, isDisk, writePrivate } from "./private-file.ts";
import { asInt, asRecord, asText, type TgApi, TgError } from "./tg-api.ts";

/** The kinds of news asked for; nothing else is sent, or read when it comes. */
export const UPDATES = ["message", "edited_message", "business_connection", "business_message", "edited_business_message", "deleted_business_messages", "callback_query"] as const;

type Connection = { id: string; user: number; reply: boolean };
/**
  An answer the owner gave on the phone that was kept for every customer, with the button there that takes it out again: which one, what
  it wrote over, and the ask it was for. `key`: what the button names it by.
*/
export type PhoneNote = { key: string; mid?: number; customer: string; ask: string; name: string; kept: { id: string; q: string; a: string; before?: Pick<BotAnswer, "q" | "a" | "at"> } };
/** <home>/bots/<id>/telegram/link.json. No token, no code and no words of a customer's. */
export type KeptLink = {
  v: 1;
  /** The Telegram bot, by its number. */
  tg: number;
  /** The next thing to ask for, and when Telegram last brought anything, by its own clock (Poll asks without an offset after a quiet week). */
  offset: number;
  heard?: number;
  /** When a poll last worked, by Telegram's clock: with more than a day between two, some of what was written meanwhile is gone there. Saved every few minutes. */
  worked?: number;
  /** Secretary Mode as Telegram last said it. */
  secretary: boolean;
  owner?: { id: number; name: string };
  /** The owner's account, taken; and those that came before the owner was known, or that a bot that was disconnected here had, looked at once they are. */
  connection?: Connection;
  before?: Connection[];
  /** Replies written today for all its customers, by the day. */
  day?: { on: string; n: number };
  /** Messages in the owner's chat that ask for the words to send, by their id there: which ask, and which words of it they were for. */
  prompts?: { mid: number; key: string; v: number }[];
  notes?: PhoneNote[];
  /** When the bot left this Mac with its customers: what is kept here of them is as it was then, and another computer has the newer (telegram.ts letGo). */
  left?: number;
};

const linkFile = (home: string, botId: string) => join(telegramDir(home, botId), "link.json");
export function readLink(home: string, botId: string): KeptLink | undefined {
  try {
    const l = JSON.parse(readFileSync(linkFile(home, botId), "utf8")) as KeptLink;
    return l && l.v === 1 && typeof l.tg === "number" && typeof l.offset === "number" ? l : undefined;
  } catch {
    return undefined;
  }
}
export const writeLink = (home: string, botId: string, l: KeptLink) => writePrivate(linkFile(home, botId), JSON.stringify(l), { folder: true, sync: true });
export const removeLink = (home: string, botId: string) => void (existsSync(linkFile(home, botId)) && rmSync(linkFile(home, botId), { force: true }));

/** A line to Telegram as another computer of the person's hands it over with a bot: only the fields there are, each of its kind. Undefined when it isn't one. */
export function linkFrom(x: unknown): KeptLink | undefined {
  const r = asRecord(x);
  const tg = asInt(r?.tg);
  const offset = asInt(r?.offset);
  if (!r || r.v !== 1 || !tg || tg < 0 || offset === undefined || offset < 0) return undefined;
  const time = (k: "heard" | "worked") => (typeof r[k] === "number" && Number.isFinite(r[k]) ? { [k]: r[k] } : {});
  const conn = (y: unknown): Connection | undefined => {
    const c = asRecord(y);
    const id = asText(c?.id, 200);
    const user = asInt(c?.user);
    return id && user ? { id, user, reply: c!.reply === true } : undefined;
  };
  const list = <T>(y: unknown, of: (z: Record<string, unknown>) => T | undefined): T[] => (Array.isArray(y) ? y : []).map(asRecord).flatMap((z) => ((t) => (t === undefined ? [] : [t]))(z && of(z)));
  const owner = asRecord(r.owner);
  const ownerId = asInt(owner?.id);
  const connection = conn(r.connection);
  const before = list(r.before, conn);
  const day = asRecord(r.day);
  const prompts = list(r.prompts, (p) => (asInt(p.mid) && typeof p.key === "string" && asInt(p.v) !== undefined ? { mid: asInt(p.mid)!, key: p.key, v: asInt(p.v)! } : undefined));
  const notes = list(r.notes, (n) => ((k) => (typeof n.key === "string" && typeof n.customer === "string" && typeof n.ask === "string" && typeof n.name === "string" && typeof k?.id === "string" && typeof k.q === "string" && typeof k.a === "string" ? (n as PhoneNote) : undefined))(asRecord(n.kept)));
  return { v: 1, tg, offset, ...time("heard"), ...time("worked"), secretary: r.secretary === true, ...(ownerId ? { owner: { id: ownerId, name: asText(owner!.name, 200) } } : {}), ...(connection ? { connection } : {}), ...(before.length ? { before } : {}), ...(typeof day?.on === "string" && asInt(day.n) !== undefined ? { day: { on: day.on, n: asInt(day.n)! } } : {}), ...(prompts.length ? { prompts } : {}), ...(notes.length ? { notes } : {}) };
}

/** What is still to do in Telegram, in the order to do it. */
export function needsOf(way: TelegramWay, l: KeptLink): TelegramNeeds[] {
  if (way === "bot") return l.owner ? [] : ["start"];
  return [...(l.secretary || l.connection ? [] : ["secretary" as const]), ...(l.owner ? [] : ["start" as const]), ...(!l.connection ? ["account" as const] : !l.connection.reply ? ["reply" as const] : [])];
}

/* The Start code. */

/** How long a link to press Start is good. */
export const CODE_MS = 30 * 60_000;
/** One bot's Start code: used once, good for half an hour, and only ever in memory. */
export class StartCode {
  private code = "";
  private till = 0;
  private now: () => number;
  constructor(now: () => number) {
    this.now = now;
  }
  /** The one that is good now, made anew when none is. */
  get(): string {
    if (!this.live) {
      this.code = randomBytes(16).toString("base64url");
      this.till = this.now() + CODE_MS;
    }
    return this.code;
  }
  /** Whether somebody could press Start with it now. */
  get live() {
    return Boolean(this.code) && this.now() < this.till;
  }
  /** Whether these are its letters, in a time that says nothing of how near they came. Used once: whoever acts on it lets it go (drop) as soon as what it was for is saved. */
  is(said: string): boolean {
    if (!this.live) return false;
    const a = Buffer.from(said);
    const b = Buffer.from(this.code);
    return a.length === b.length && timingSafeEqual(a, b);
  }
  drop() {
    this.code = "";
    this.till = 0;
  }
}

/* The poll. */

export type Pace = {
  /** How long Telegram holds a poll open, in seconds, and how long one may take here. */
  hold: number;
  pollMs: number;
  /** Between tries when one failed: the first, the longest. */
  first: number;
  most: number;
  /** While another program reads this bot's messages. */
  taken: number;
  /** While what came is left at Telegram for the owner's Start: with a link of theirs that is good. With none nobody can press it, and it is asked for as seldom as with `taken`. */
  held: number;
  /** How long trouble lasts before it is told. */
  grace: number;
  /** How often the clock is looked at, and the gap that says the computer slept. */
  beat: number;
  slept: number;
};
export const PACE: Pace = { hold: 25, pollMs: 40_000, first: 1000, most: 60_000, taken: 30_000, held: 1500, grace: 8000, beat: 5000, slept: 20_000 };

export type Trouble = NonNullable<BotTelegram["trouble"]>;
export const TROUBLE: Record<Trouble["why"], string> = {
  token: "Telegram doesn't take this bot's token any more. Get a new one from @BotFather and paste it here.",
  taken: "Another program reads this bot's messages, so none come here. Stop it there, or make a new bot in @BotFather.",
  net: "Telegram can't be reached now. Liner keeps trying. What customers write meanwhile waits at Telegram for one day.",
  key: "The token can't be read from Vault. Open Settings › Vault, or paste a new token here.",
  disk: "Liner Code can't save what customers write on this computer. Make sure its folder can be written to: their messages wait at Telegram for one day.",
};

/** What is said when it can't be saved here: a full disk is the one the person can do something about at once. */
export const diskTrouble = (e: unknown) => ((e instanceof DiskError ? e : new DiskError(e)).full ? "Your disk is full, so what customers write can't be kept. Free some space: their messages wait at Telegram for one day." : TROUBLE.disk);

/**
  How long after the last thing that came the offset is still good. Telegram counts on by one, but picks a number at random once a week
  went by with nothing: one lower than the offset kept here would be told as taken, with nobody having read it. Past this it is asked for
  all it holds, as what was taken before is gone there and what is seen twice changes nothing.
*/
export const QUIET_MS = 6 * 24 * 3_600_000;

export type LinkHooks = {
  /** Takes one thing that came. Its saving is done when this returns. */
  take(update: Record<string, unknown>): void;
  /** How many of a batch, from its first, may be taken now. None: what came stays at Telegram, and is asked for again in a while. */
  first(updates: Record<string, unknown>[]): number;
  /** Whether what is left there may be taken any moment: the owner has a Start link that is good. */
  soon(): boolean;
  /** Before they are taken: looks up an account that isn't known yet. */
  ready(updates: Record<string, unknown>[]): Promise<void>;
  /** The offset, as it is; and moved on, once all that came is saved for good. */
  offset(): number;
  moved(offset: number): void;
  trouble(t: Trouble["why"] | undefined): void;
  /** A poll that worked. */
  works(): void;
};

export class Poll {
  private api: TgApi;
  private hooks: LinkHooks;
  private pace: Pace;
  private stopped = false;
  private going?: AbortController;
  private waiting?: () => void;
  private beat?: NodeJS.Timeout;
  /** Since when it fails, by the clock that only counts: the one on the wall may be put right meanwhile. */
  private since = 0;
  private fails = 0;
  /** A call has worked since it began. */
  private worked = false;
  /** Ends once the poll has. */
  readonly done: Promise<void>;

  constructor(api: TgApi, hooks: LinkHooks, pace: Pace) {
    this.api = api;
    this.hooks = hooks;
    this.pace = pace;
    let at = Date.now();
    // The clock jumped: the computer slept, and the call that was open is held by nobody.
    this.beat = setInterval(() => {
      const t = Date.now();
      if (t - at > pace.beat + pace.slept) this.kick();
      at = t;
    }, pace.beat);
    this.beat.unref?.();
    this.done = this.run().catch((e) => console.error("[telegram] the poll ended:", e instanceof Error ? e.message : "unknown"));
  }

  stop() {
    this.stopped = true;
    clearInterval(this.beat);
    this.kick();
  }
  /** Asks again now: whatever call is open is let go, and no wait is waited out. The next is answered at once, with the time it is at Telegram. */
  kick() {
    this.worked = false;
    this.going?.abort();
    this.waiting?.();
  }

  private wait(ms: number) {
    return new Promise<void>((ok) => {
      const timer = setTimeout(over, ms);
      timer.unref?.();
      function over() {
        clearTimeout(timer);
        ok();
      }
      this.waiting = over;
    }).finally(() => (this.waiting = undefined));
  }

  private async run() {
    while (!this.stopped) {
      const going = (this.going = new AbortController());
      const asked = Date.now();
      // The first, and one after a failure, is asked without being held: what was wrong is cleared the moment it works and not when the
      // call ends, and Telegram's time is known from the start.
      const hold = this.fails || !this.worked ? 0 : this.pace.hold;
      try {
        const got = await this.api.call("getUpdates", { offset: this.hooks.offset(), limit: 100, timeout: hold, allowed_updates: UPDATES }, { ms: this.pace.pollMs, signal: going.signal });
        if (this.stopped) return;
        if (!Array.isArray(got)) throw new TgError("lost", "Telegram answered in a way that can't be read.");
        const all = await this.taken(got);
        this.worked = true;
        this.since = this.fails = 0;
        this.hooks.trouble(undefined);
        this.hooks.works();
        if (!all) await this.wait(this.hooks.soon() ? this.pace.held : this.pace.taken);
        // Nothing, and at once: not how a held call ends, so it isn't asked again in the same moment.
        if (!got.length && hold && Date.now() - asked < 500) await this.wait(this.pace.first);
      } catch (e) {
        if (this.stopped) return;
        if (e instanceof TgError && e.end === "stopped") continue;
        const refused = e instanceof TgError && e.end === "refused" ? e : undefined;
        if (refused && (refused.status === 401 || refused.status === 404)) {
          clearInterval(this.beat);
          return this.hooks.trouble("token");
        }
        // Telegram did its part: that it can't be saved here is told by whoever tried (telegram.ts wrote), never as Telegram's fault.
        const disk = !(e instanceof TgError);
        if (disk) console.error("[telegram] what came couldn't be saved:", e instanceof Error ? e.message : "unknown");
        this.since ||= performance.now();
        this.fails++;
        const lasts = performance.now() - this.since >= this.pace.grace;
        // Asked to wait, it does, and nothing is wrong.
        if (refused?.status === 429) {
          await this.wait(Math.max(this.pace.first, Math.min(refused.after, 3600) * 1000));
          continue;
        }
        if (lasts) this.hooks.trouble(disk ? undefined : refused?.status === 409 ? "taken" : "net");
        const back = Math.min(this.pace.most, this.pace.first * 2 ** Math.min(this.fails - 1, 10));
        await this.wait(lasts && refused?.status === 409 ? this.pace.taken : back * (0.75 + Math.random() / 2));
      } finally {
        if (this.going === going) this.going = undefined;
      }
    }
  }

  /** False when all of it is left at Telegram for now. */
  private async taken(got: unknown[]): Promise<boolean> {
    const came = got.map(asRecord).filter((u): u is Record<string, unknown> => asInt(u?.update_id) !== undefined);
    if (got.length && !came.length) throw new TgError("lost", "Telegram answered in a way that can't be read.");
    const list = came.slice(0, came.length && this.hooks.first(came));
    if (!list.length) return !came.length;
    await this.hooks.ready(list);
    if (this.stopped) return true;
    for (const u of list) {
      try {
        this.hooks.take(u);
      } catch (e) {
        // One that can't be saved comes again; one that is broken in itself would come for ever, so it is left behind.
        if (isDisk(e)) throw e;
        console.error("[telegram] something that came couldn't be taken:", e instanceof Error ? e.message : "unknown");
      }
      if (this.stopped) return true;
    }
    this.hooks.moved(Math.max(...list.map((u) => asInt(u.update_id)!)) + 1);
    return true;
  }
}

/** An account the bot was added to, as Telegram tells of it; undefined when it isn't one. */
export function connectionOf(x: unknown): (Connection & { on: boolean }) | undefined {
  const c = asRecord(x);
  const id = asText(c?.id, 200);
  const user = asInt(asRecord(c?.user)?.id);
  if (!c || !id || !user || asRecord(c.user)?.is_bot === true) return undefined;
  return { id, user, reply: asRecord(c.rights)?.can_reply === true, on: c.is_enabled === true };
}
