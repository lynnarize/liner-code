/*
  Compact before the cache expires (Settings.compactAhead, off unless the person turned it on). Claude keeps what it read of a session for
  an hour or for five minutes, as its answers say (Usage.cache, Thread.cacheUntil). Past it a long session is read whole again with the
  next message, and compacting it then reads it whole too. Done a little before, the summary is made from what is still kept. So a long
  session that has gone quiet is compacted by itself as its cache's end comes near, by the way the press on the message box takes (Runtime.compact).

  It uses the plan whether or not the person comes back, so it is careful: only where an answer said how long the cache holds, once for
  each quiet spell, only where nothing works, waits or is planned (aheadFits, Runtime.freeToCompact), and never late: one that isn't
  done with the cache is ended, and one it missed, as the computer slept or the app was closed, is left to the person's press.
*/
import { COLD_TOKENS, stillGoes, type Item, type Settings, type Thread } from "../../contracts/src/index.ts";
import type { Store } from "./store.ts";

/**
  How long before a cache of `ms` runs out it begins. It has to be done by then, which takes a long conversation's summary a minute or two and the
  tool a moment to open: five minutes of an hour, two of five.
*/
export const leadOf = (ms: number) => Math.min(5 * 60_000, ms * 0.4);
/** The least the cache must still have as one begins: with less it would be ended before it is done, having cost what it cost. */
export const ROOM_MS = 90_000;
/** How many go side by side. */
export const AT_ONCE = 3;
/** How soon one that wasn't free as its time came is looked at again: what held it (a command in the background, no internet for a moment) may end without a word on the session. */
export const AGAIN_MS = 15_000;
/** The longest the timer sleeps at once. A computer's sleep stops it, so without this it would look at the clock only that much later. */
const LOOK_MS = 60_000;

const COMPACT = /^\/compact\s*$/;
/** Whether the last thing a session did was to compact: the person's /compact, or a line about one with nothing said or done after it. */
const justCompacted = (items: readonly Item[]) => {
  const last = items.findLast((x) => x.kind === "user" || x.kind === "text" || x.kind === "tool" || (x.kind === "notice" && x.compact?.state === "done"));
  return last?.kind === "notice" || items.some((x) => last !== undefined && x.turn === last.turn && x.kind === "user" && COMPACT.test(x.text));
};

/**
  Whether a session is one to compact ahead, by what it is and says of itself: long, quiet, the person's own, its last turn ended well on
  the very model it runs on now (`ref`, since a cache is one model's), nothing in it asked, queued, planned or put away, and not
  just compacted, so a summary is never summed up again.
*/
export function aheadFits(t: Thread, items: readonly Item[], ref: string, now = Date.now()): boolean {
  // Where no answer said how long its cache holds, `cacheUntil` is a guess, and one that is wrong would read it all anew with nobody there.
  if ((t.usage.contextTokens ?? 0) <= COLD_TOKENS || !t.cacheUntil || !t.usage.cache?.ms) return false;
  if (t.archived || t.done || (t.snoozedUntil ?? 0) > now || t.wake) return false;
  if (t.status === "running" || t.status === "waiting" || t.status === "limited" || t.status === "error" || t.held) return false;
  if (t.queue?.length || t.goal?.status === "active" || stillGoes(t) || t.teamAsks) return false;
  // Not a side chat, a scan or a question of Liner Security's, a routine's run, a bot's chat or work a bot started: nobody left those to come back to.
  if (t.sideOf || t.security || t.routine || t.bot !== undefined || t.work) return false;
  if (t.forkSession !== undefined || !t.providerSession?.startsWith(`${ref.slice(0, ref.indexOf(":"))}:`)) return false;
  const mark = items.findLast((x) => x.kind === "turn");
  return mark?.kind === "turn" && mark.status === "done" && mark.agent === t.agent && mark.model === ref && !justCompacted(items);
}

/** What this asks of the runtime. */
export type AheadRuntime = { freeToCompact(threadId: string): Promise<boolean>; compact(threadId: string, o: { before: number }): Promise<void> };
/** The clock and its one timer, here so a test can hold them. */
export type AheadClock = { now(): number; later(fn: () => void, ms: number): () => void };
const CLOCK: AheadClock = {
  now: Date.now,
  later: (fn, ms) => {
    const t = setTimeout(fn, ms);
    // It never keeps the engine up.
    t.unref?.();
    return () => clearTimeout(t);
  },
};

export class CompactAhead {
  private store: Store;
  private runtime: AheadRuntime;
  private clock: AheadClock;
  /** The sessions it may be time for, by when their cache runs out (`until`), each with when it is to be looked at next (`at`). */
  private due = new Map<string, { until: number; at: number }>();
  /** The cache each session was last compacted ahead of: a quiet spell has one, however that ended (stopped, failed). */
  private tried = new Map<string, number>();
  /** Those looked at or compacted now, by the cache they are compacted ahead of. */
  private work = new Map<string, number>();
  private cancel?: () => void;
  private off?: () => void;

  constructor(store: Store, runtime: AheadRuntime, clock: AheadClock = CLOCK) {
    this.store = store;
    this.runtime = runtime;
    this.clock = clock;
  }

  start() {
    this.off ??= this.store.on((e) => {
      if (e.type === "thread") this.look(e.thread);
      else if (e.type === "thread.removed") (this.tried.delete(e.id), this.due.delete(e.id) && this.plan());
      else if (e.type === "settings") this.all();
    });
    this.all();
  }
  stop() {
    this.off?.();
    this.off = undefined;
    this.cancel?.();
    this.cancel = undefined;
    this.due.clear();
  }

  private get on() {
    return this.off !== undefined && (this.store.settings as Settings).compactAhead === true;
  }
  /** Turned on, every session is looked at. Turned off, nothing is planned any more: one that runs is left to end. */
  private all() {
    if (this.on) return void this.store.threads.forEach((t) => this.look(t));
    this.due.clear();
    this.plan();
  }
  /** A session changed: this is asked at every word of a turn, so it only compares what it plans by. */
  private look(t: Thread) {
    if (!this.on) return;
    const ms = t.usage.cache?.ms;
    const until = t.cacheUntil && ms && !t.remote && (t.usage.contextTokens ?? 0) > COLD_TOKENS && this.tried.get(t.id) !== t.cacheUntil && this.work.get(t.id) !== t.cacheUntil && t.cacheUntil - this.clock.now() >= ROOM_MS ? t.cacheUntil : undefined;
    if (this.due.get(t.id)?.until === until) return;
    if (until === undefined) this.due.delete(t.id);
    else this.due.set(t.id, { until, at: until - leadOf(ms!) });
    this.plan();
  }

  private plan() {
    this.cancel?.();
    this.cancel = undefined;
    // With as many at work as may be, the next one is looked for as one of them ends.
    if (this.work.size >= AT_ONCE || !this.due.size) return;
    const next = Math.min(...[...this.due.values()].map((d) => d.at)) - this.clock.now();
    this.cancel = this.clock.later(() => this.run(), Math.min(LOOK_MS, Math.max(0, next)));
  }

  /** The sessions whose time has come, the one with the least left first, a few side by side: one that is slow or hangs doesn't cost another its cache. */
  private run() {
    const come = [...this.due].filter(([, d]) => d.at <= this.clock.now()).sort((a, b) => a[1].until - b[1].until);
    for (const [id, { until }] of come.slice(0, AT_ONCE - this.work.size)) {
      this.due.delete(id);
      this.work.set(id, until);
      void this.one(id, until).then((again) => {
        this.work.delete(id);
        // A newer cache that came meanwhile is planned already.
        if (again && this.on && !this.due.has(id)) this.due.set(id, { until, at: this.clock.now() + AGAIN_MS });
        this.plan();
      });
    }
    this.plan();
  }
  /** One session's, from the look at it to its end. True where something held it and there is time to look again. */
  private async one(id: string, until: number): Promise<boolean> {
    const inTime = () => this.on && until - this.clock.now() >= ROOM_MS && this.store.threads.find((t) => t.id === id)?.cacheUntil === until;
    if (!inTime()) return false;
    const free = await this.runtime.freeToCompact(id).catch(() => false);
    if (!inTime()) return false;
    if (!free) return true;
    this.tried.set(id, until);
    try {
      await this.runtime.compact(id, { before: until });
    } catch {
      // Something of it began in that very moment: it is left to that.
    }
    return false;
  }
}
