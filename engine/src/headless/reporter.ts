/*
  The reporter: how a headless computer's sessions reach the Mac, and the Mac's answers reach them. This computer starts
  every call (contracts/src/computers.ts).

  Out: the store's events about sessions (a session made, changed or removed, an item, a timeline cut, a notification) go
  into an outbox on disk (outbox.jsonl), each with a seq of its own that keeps counting across restarts, and are pushed to
  the Mac's /events in batches under PUSH_MAX_EVENTS and PUSH_MAX_BYTES, with each session they name as it stands. The Mac
  answers with the last seq it kept, and what's up to there leaves the outbox; so nothing is lost while the Mac sleeps or the
  network is away, and a push that fails is tried again after 2 s, then twice as long each time, at most a minute apart.
  Streamed text isn't sent word by word: at most every DELTA_MS each answer still being written goes as its whole item so
  far, and as itself once it ends. The facts go with the first push and then every minute, with or without events.

  In: the Mac's inbox is long-polled; each command runs through the engine's own api (a message, a stop, an answer to an
  ask, the config again, forget) and is acked. One already run (its ack was lost) is acked again, not run twice. One that may take
  long (a start with its clone, a message that waits for its tool) runs on its own, the messages and stops of its session after it in
  their order, each acked once it ran. A stop ends all that came before it for its session and still waits, also what came in the same
  answer; none of it runs later, as the Mac hands a session's commands out together and in order, all of them again after this Liner started anew.

  A batch the door refuses as such (413, a 4xx other than 401, 408 or 429) is split, down to its head event, which is then
  left out with a line in the log and a notice in its session, so the queue never stalls behind it. Each push carries the
  epoch, the name of this numbering, made afresh only when the numbering starts from nothing.

  A 401 means the Mac took this computer's key back: the inbox is asked once (a forgotten key's inbox answers with forget,
  which is then done in full); otherwise nothing more is sent or asked, and the daemon says it's unpaired.
*/
import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { ANSWER_MAX_BYTES, PUSH_MAX_BYTES, PUSH_MAX_EVENTS, type ComputerFacts, type InboxCommand, SENT_FILES_MAX, type PushedEvent, type PushRequest, type SentFile, type ThereOf } from "../../../contracts/src/computers.ts";
import type { EngineEvent, Item, Thread } from "../../../contracts/src/index.ts";
import { onlyOpened } from "../../../contracts/src/index.ts";
import { uid, type Store } from "../store.ts";
import { DoorError, type Door } from "./door.ts";
import { filesOf, readJson, writeJson } from "./home.ts";

export const BACKOFF_MIN_MS = 2000;
export const BACKOFF_MAX_MS = 60_000;
export const DELTA_MS = 2000;
export const FACTS_MS = 60_000;
/** A moment for the events of one step (an item, its session's change) to go in one push. */
export const GATHER_MS = 250;
/** Past this many waiting events, older copies of an item or a session that a later one replaces are dropped. */
export const OUTBOX_COMPACT = 20_000;
/**
  The most the outbox keeps on disk. Everything waits for the Mac however long it's away, up to here; past it the oldest
  events go (the newest are what the Mac shows), and the daemon says how many went.
*/
export const OUTBOX_MAX_BYTES = 200 * 1024 * 1024;
/** The commands already run that are remembered, against an ack the Mac didn't get. */
const DONE_KEPT = 500;
/** The longest a string in a pushed item may be, so one huge tool output can't make a push the door refuses. */
const FIELD_MAX = 200_000;

/** How long to wait after `fails` failures in a row. */
export const backoff = (fails: number, min = BACKOFF_MIN_MS, max = BACKOFF_MAX_MS) => Math.min(max, min * 2 ** Math.max(0, fails - 1));

/** Which store events go to the Mac. Deltas are folded into items (see above); the rest are this computer's own business. */
const SENT = new Set<EngineEvent["type"]>(["thread", "thread.removed", "item", "timeline", "notify"]);

/** The session an event is about. */
export function threadOf(e: EngineEvent): string | undefined {
  if (e.type === "thread") return e.thread.id;
  if (e.type === "thread.removed") return e.id;
  if (e.type === "item" || e.type === "timeline" || e.type === "notify" || e.type === "delta") return e.threadId;
  return undefined;
}

/** An item with each long string cut to FIELD_MAX, saying so. */
function trimItem(it: Item): Item {
  const out: Record<string, unknown> = { ...it };
  for (const [k, v] of Object.entries(out)) if (typeof v === "string" && v.length > FIELD_MAX) out[k] = `${v.slice(0, FIELD_MAX)}\n… (cut: too long to send)`;
  return out as Item;
}
function trimmed(e: EngineEvent): EngineEvent {
  if (e.type === "item") return { ...e, item: trimItem(e.item) };
  if (e.type === "timeline") return { ...e, items: e.items.map(trimItem) };
  return e;
}

/** Thrown by what runs a command when this computer's Liner stops first: it isn't acked, so the Mac hands it out again. */
export class NotRun extends Error {}

export type ReporterOptions = {
  store: Store;
  home: string;
  door: Door;
  /** The engine's api, as the local server calls it. */
  call: (method: string, params: unknown) => Promise<unknown>;
  facts: () => Promise<ComputerFacts>;
  /** Fetch the config again and apply it. */
  onConfig: () => Promise<void>;
  /** Forget the Mac and stop. Called once the forget is acked. */
  onForget: () => Promise<void>;
  /** The Mac turned the key away. */
  onUnpaired: (why: string) => void;
  /** Whether the Mac answered a push or a poll (true) or didn't (false). */
  onReach?: (ok: boolean) => void;
  /** The most the outbox may hold on disk before its oldest events go. */
  outboxMax?: number;
  /** Where a session works here, for the Mac's own row of it (Thread.there). */
  thereOf?: (t: Thread) => ThereOf | undefined;
  /** Keys out of what's sent (redact.ts): each event as it goes into the outbox, and each session with a push. */
  redact?: (text: string) => string;
  /** The most one push may weigh, in bytes (PUSH_MAX_BYTES), for tests. */
  pushMaxBytes?: number;
  /** A session an app started through the Mac, to make here (InboxCommand "start"); it says any refusal in the session itself. */
  onStart?: (c: Extract<InboxCommand, { kind: "start" }>, stop: AbortSignal) => Promise<void>;
  /** What the Mac asks about a session here (InboxCommand "ask"), answered by this computer's engine (asks.ts). */
  onAsk?: (c: Extract<InboxCommand, { kind: "ask" }>) => Promise<unknown>;
  /** Whether a message of the Mac's may have to wait before it goes (its tool is still being got ready). One with another model always may. */
  mayWait?: (threadId: string) => boolean;
  /**
    Before a message of the Mac's goes: its session's tool is ready once this resolves, and the session on the model it came with (InboxCommand
    "send" with `agent`). False where it can't go, or a stop came for it (`stop`): it isn't sent, and its session says why.
  */
  beforeSend?: (c: Extract<InboxCommand, { kind: "send" }>, stop: AbortSignal) => Promise<boolean>;
  /** Why a message mustn't start a turn now (the memory limit, Teamwork asked for), or undefined when it may. */
  refuseSend?: (threadId: string, text: string) => string | undefined;
  /** Shorter waits, for tests. */
  waits?: { min?: number; max?: number; delta?: number; facts?: number; gather?: number };
};

export class Reporter {
  private o: ReporterOptions;
  private files: ReturnType<typeof filesOf>;
  outbox: PushedEvent[] = [];
  /** The outbox's size on disk, and how many events went because it was full (said by `liner status`). */
  outboxBytes = 0;
  dropped = 0;
  private seq = 0;
  private acked = 0;
  /** Names this numbering of seq: made afresh whenever it starts from nothing (a first start, reporter.json lost). */
  readonly epoch: string;
  /** How many events a push carries now: halved while the door refuses a batch as too large, grown back as pushes go. */
  private limit = PUSH_MAX_EVENTS;
  /** A 401 being looked into (is it a forget?), so both loops wait for the one answer. */
  private checking?: Promise<void>;
  private forgetting = false;
  private done: string[] = [];
  /**
    Sessions the Mac asked to start that are still being made (a clone can take many minutes), with what waits for them:
    the inbox goes on meanwhile, so a stop or an answer for another session isn't held up behind it.
  */
  private starting = new Map<string, Promise<void>>();
  /** The commands that run on their own now or wait their turn to, by id, so one handed out again meanwhile isn't run twice, and what stops each. */
  private onOwn = new Map<string, { threadId: string; stop: AbortController }>();
  /** Whether the Mac was asked since this Liner started (Door.inbox `fresh`). */
  private asked = false;
  /** Items with text streamed in since the last fold, by "<thread>\0<item>". */
  private streaming = new Map<string, { threadId: string; itemId: string }>();
  private factsAt = 0;
  /** Facts asked for out of turn (factsNow): a flag, not a time, so a push already under way doesn't swallow it. */
  private factsAsked = false;
  private stopped = true;
  private off?: () => void;
  /** The loops' waits, each ended early by a stop, and the idle push wait by something new to send. */
  private sleepers = new Set<{ wakes: boolean; done: () => void }>();
  private timers = new Set<NodeJS.Timeout>();
  private polling?: AbortController;
  private loops: Promise<void>[] = [];
  /** The last push: when, whether it went, and why not. */
  last?: { at: number; ok: boolean; error?: string };
  /** Set once the Mac turned the key away. */
  unpaired?: string;
  pushFails = 0;
  pollFails = 0;

  constructor(o: ReporterOptions) {
    this.o = o;
    this.files = filesOf(o.home);
    const kept = readJson<{ acked?: number; done?: string[]; epoch?: string }>(this.files.reporter) ?? {};
    this.acked = Number(kept.acked) || 0;
    this.done = Array.isArray(kept.done) ? kept.done.filter((x) => typeof x === "string").slice(-DONE_KEPT) : [];
    let text = "";
    try {
      text = readFileSync(this.files.outbox, "utf8");
    } catch {
      // none yet
    }
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const p = JSON.parse(line) as PushedEvent;
        // A line cut short by a crash, or one the Mac already kept, is left out.
        if (typeof p.seq === "number" && p.event && p.seq > this.acked) {
          this.outbox.push(p);
          this.outboxBytes += Buffer.byteLength(line) + 1;
        }
      } catch {
        // cut short: the rest still go
      }
    }
    this.seq = Math.max(this.acked, this.outbox.at(-1)?.seq ?? 0);
    this.epoch = typeof kept.epoch === "string" && kept.epoch ? kept.epoch : randomUUID();
    // Kept before anything is sent, so a restart goes on in the same numbering.
    if (kept.epoch !== this.epoch) this.keep();
  }

  private get w() {
    const x = this.o.waits ?? {};
    return { min: x.min ?? BACKOFF_MIN_MS, max: x.max ?? BACKOFF_MAX_MS, delta: x.delta ?? DELTA_MS, facts: x.facts ?? FACTS_MS, gather: x.gather ?? GATHER_MS };
  }

  start() {
    if (!this.stopped || this.unpaired) return;
    this.stopped = false;
    this.off = this.o.store.on((e) => this.take(e));
    const fold = setInterval(() => this.fold(), this.w.delta);
    fold.unref();
    this.timers.add(fold);
    this.loops = [this.pushLoop(), this.pollLoop()];
  }

  /** Stops sending and asking; resolves once both loops have ended. */
  async stop() {
    this.stopped = true;
    this.off?.();
    for (const t of this.timers) clearInterval(t);
    this.timers.clear();
    this.polling?.abort();
    this.kick(true);
    await Promise.allSettled(this.loops);
  }

  /** One store event: kept for the Mac when it's about a session. */
  take(e: EngineEvent) {
    if (e.type === "delta") {
      this.streaming.set(`${e.threadId}\0${e.itemId}`, { threadId: e.threadId, itemId: e.itemId });
      return;
    }
    if (!SENT.has(e.type)) return;
    // A session only opened from Imported is this computer's own look at another tool's: the Mac hears of it once it is carried on.
    const about = threadOf(e);
    const t = e.type === "thread" ? e.thread : about ? this.o.store.threads.find((x) => x.id === about) : undefined;
    if (t && onlyOpened(t, this.o.store.threads)) return;
    if (e.type === "item") this.streaming.delete(`${e.threadId}\0${e.item.id}`);
    this.append(e);
  }

  /** The answers still being written, each as its whole item so far. */
  fold() {
    for (const [k, s] of this.streaming) {
      this.streaming.delete(k);
      try {
        this.append({ type: "item", threadId: s.threadId, item: { ...this.o.store.item(s.threadId, s.itemId) } });
      } catch {
        // its session went meanwhile
      }
    }
  }

  private append(e: EngineEvent) {
    const raw = JSON.stringify({ seq: ++this.seq, event: trimmed(e) });
    const clean = this.o.redact ? this.o.redact(raw) : raw;
    const p = (clean === raw ? JSON.parse(raw) : JSON.parse(clean)) as PushedEvent;
    const line = `${clean}\n`;
    this.outbox.push(p);
    this.outboxBytes += Buffer.byteLength(line);
    try {
      appendFileSync(this.files.outbox, line, { mode: 0o600 });
    } catch (err) {
      console.error("[reporter] outbox:", err instanceof Error ? err.message : err);
    }
    if (this.outbox.length > OUTBOX_COMPACT || this.outboxBytes > (this.o.outboxMax ?? OUTBOX_MAX_BYTES)) this.compact();
    this.kick(false);
  }

  /** Only the latest of each item and each session's state stay: the Mac shows the last one anyway. */
  compact() {
    const seen = new Set<string>();
    const keyOf = (e: EngineEvent) => (e.type === "item" ? `i\0${e.threadId}\0${e.item.id}` : e.type === "thread" ? `t\0${e.thread.id}` : undefined);
    const kept: PushedEvent[] = [];
    for (let i = this.outbox.length - 1; i >= 0; i--) {
      const k = keyOf(this.outbox[i].event);
      if (k && seen.has(k)) continue;
      if (k) seen.add(k);
      kept.push(this.outbox[i]);
    }
    this.outbox = kept.reverse();
    // Still over the cap: the oldest go, down to nine tenths of it so this isn't done again at the next event.
    const max = this.o.outboxMax ?? OUTBOX_MAX_BYTES;
    let bytes = this.outbox.reduce((n, p) => n + Buffer.byteLength(JSON.stringify(p)) + 1, 0);
    if (bytes > max) {
      let cut = 0;
      while (cut < this.outbox.length - 1 && bytes > max * 0.9) bytes -= Buffer.byteLength(JSON.stringify(this.outbox[cut++])) + 1;
      this.outbox = this.outbox.slice(cut);
      this.dropped += cut;
      console.error(`[reporter] the outbox reached ${(max / 1048576).toFixed(max < 1048576 ? 2 : 0)} MB while the Mac was away: its ${cut} oldest events were dropped, the newest kept`);
    }
    this.rewrite();
  }

  private rewrite() {
    const tmp = `${this.files.outbox}.tmp`;
    const text = this.outbox.map((p) => `${JSON.stringify(p)}\n`).join("");
    writeFileSync(tmp, text, { mode: 0o600 });
    renameSync(tmp, this.files.outbox);
    this.outboxBytes = Buffer.byteLength(text);
  }

  private keep() {
    writeJson(this.files.reporter, { epoch: this.epoch, acked: this.acked, done: this.done.slice(-DONE_KEPT) });
  }

  /** The next push: as many waiting events as fit, with the sessions they name as they stand now. */
  batch(withFacts?: ComputerFacts): PushRequest {
    const events: PushedEvent[] = [];
    const threads = new Map<string, Thread>();
    let bytes = withFacts ? Buffer.byteLength(JSON.stringify(withFacts)) : 0;
    for (const p of this.outbox) {
      if (events.length >= this.limit) break;
      const id = threadOf(p.event);
      const found = id && !threads.has(id) ? this.o.store.threads.find((x) => x.id === id) : undefined;
      const there = found && this.o.thereOf?.(found);
      const t = found && there ? { ...found, there } : found;
      // Room for the brackets and keys around them.
      const size = Buffer.byteLength(JSON.stringify(p)) + (t ? Buffer.byteLength(JSON.stringify(t)) : 0) + 2;
      if (events.length && bytes + size > this.maxBytes - 1024) break;
      bytes += size;
      events.push(p);
      if (t) threads.set(t.id, this.o.redact ? (JSON.parse(this.o.redact(JSON.stringify(t))) as Thread) : t);
    }
    return { epoch: this.epoch, ...(withFacts ? { facts: withFacts } : {}), ...(threads.size ? { threads: [...threads.values()] } : {}), events };
  }

  private get maxBytes() {
    return this.o.pushMaxBytes ?? PUSH_MAX_BYTES;
  }

  /** The facts go with the next push, now rather than at the minute (a runner just became ready). */
  factsNow() {
    this.factsAsked = true;
    this.kick(false);
  }

  /** Sends one push; true when it went. Throws the door's error. */
  async pushOnce(): Promise<boolean> {
    const factsDue = this.factsAsked || Date.now() - this.factsAt >= this.w.facts;
    if (!this.outbox.length && !factsDue) return false;
    this.factsAsked = false;
    let facts: ComputerFacts | undefined;
    try {
      facts = factsDue ? await this.o.facts() : undefined;
    } catch (e) {
      this.factsAsked ||= factsDue;
      throw e;
    }
    const req = this.batch(facts);
    // One event alone over the cap, counted in bytes as the door counts them: it would be refused every time, and everything
    // after it would wait for good.
    if (req.events.length === 1 && Buffer.byteLength(JSON.stringify(req)) > this.maxBytes) {
      if (facts) this.factsAsked = true;
      this.leaveOut(req.events[0], "it's larger than one push may be");
      return false;
    }
    let r: { ack?: number };
    try {
      r = await this.o.door.push(req);
    } catch (e) {
      // Not sent: the facts are still due.
      if (facts) this.factsAsked = true;
      // The door refused this batch itself (too large, or one it can't read): a smaller one, down to the one event at its
      // head, which then goes, so nothing behind it waits for good. A 401, a timeout, a rate limit or a Mac away is tried again.
      if (!(e instanceof DoorError) || e.status < 400 || e.status >= 500 || e.status === 401 || e.status === 408 || e.status === 429 || !req.events.length) throw e;
      if (req.events.length > 1) this.limit = Math.max(1, Math.floor(req.events.length / 2));
      else this.leaveOut(req.events[0], `your Mac refused it (${e.status}: ${e.message})`);
      return false;
    }
    this.limit = Math.min(PUSH_MAX_EVENTS, this.limit * 2);
    this.o.onReach?.(true);
    if (facts) this.factsAt = Date.now();
    this.last = { at: Date.now(), ok: true };
    const ack = Number(r?.ack);
    if (Number.isFinite(ack) && ack > this.acked) this.drop(Math.min(ack, this.seq));
    return true;
  }

  /** One event that can't go: out of the outbox, said in the log and in its session (which the Mac then shows). */
  private leaveOut(p: PushedEvent, why: string) {
    console.error(`[reporter] event ${p.seq} (${p.event.type}) left out: ${why}`);
    this.outbox = this.outbox.filter((x) => x !== p);
    this.rewrite();
    const id = threadOf(p.event);
    if (id) this.notice(id, `An update of this session couldn't be sent to your Mac, so it was left out: ${why}. Everything else still goes.`);
  }

  private drop(upTo: number) {
    this.acked = Math.max(this.acked, upTo);
    const before = this.outbox.length;
    this.outbox = this.outbox.filter((p) => p.seq > this.acked);
    if (this.outbox.length !== before) this.rewrite();
    this.keep();
  }

  /** Waits `ms`, or less: for a stop, and when `wakes`, for something new to send. */
  private sleep(ms: number, wakes: boolean) {
    if (this.stopped) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const w = { wakes, done: () => (clearTimeout(t), this.sleepers.delete(w), resolve()) };
      const t = setTimeout(w.done, ms);
      this.sleepers.add(w);
    });
  }
  private kick(all: boolean) {
    for (const w of [...this.sleepers]) if (all || w.wakes) w.done();
  }

  /**
    A 401: the key is no good any more. Forgotten on the Mac, its inbox still answers with a forget for a while, so the
    inbox is asked once: a forget is done in full (pairing, keys and outbox gone); anything else marks this computer unpaired.
  */
  private async refused(e: unknown): Promise<boolean> {
    if (!(e instanceof DoorError && e.status === 401)) return false;
    this.checking ??= this.forgetOr(e.message || "The Mac turned this computer's key away.");
    await this.checking;
    return true;
  }
  private async forgetOr(why: string) {
    this.stopped = true;
    this.polling?.abort();
    this.kick(true);
    try {
      const r = await this.o.door.inbox(AbortSignal.timeout(15_000));
      const forget = (Array.isArray(r?.commands) ? r.commands : []).find((c) => c?.kind === "forget");
      if (forget) return await this.forget([forget.id]);
    } catch {
      // refused again, or no answer: unpaired
    }
    this.turnedAway(why);
  }

  /** The Mac said 401: nothing more is sent or asked, and the daemon is told once. */
  turnedAway(why: string) {
    if (this.unpaired) return;
    this.unpaired = why;
    this.stopped = true;
    this.polling?.abort();
    this.kick(true);
    this.o.onUnpaired(why);
  }

  private async pushLoop() {
    while (!this.stopped) {
      try {
        await this.pushOnce();
        this.pushFails = 0;
        // More waiting than one push carries (or something came while it went): the next one after a moment.
        if (this.outbox.length) {
          await this.sleep(this.w.gather, false);
          continue;
        }
        // Nothing waiting: until something comes, or the facts are due.
        if (!this.factsAsked) await this.sleep(Math.max(this.w.gather, this.factsAt + this.w.facts - Date.now()), true);
        // Something came: a moment so the rest of its step goes with it.
        if (!this.stopped) await this.sleep(this.w.gather, false);
      } catch (e) {
        if (await this.refused(e)) return;
        this.pushFails++;
        this.last = { at: Date.now(), ok: false, error: e instanceof Error ? e.message : String(e) };
        this.o.onReach?.(false);
        await this.sleep(backoff(this.pushFails, this.w.min, this.w.max), false);
      }
    }
  }

  private async pollLoop() {
    while (!this.stopped) {
      try {
        this.polling = new AbortController();
        const r = await this.o.door.inbox(this.polling.signal, !this.asked);
        this.asked = true;
        this.pollFails = 0;
        this.o.onReach?.(true);
        const commands = Array.isArray(r?.commands) ? r.commands : [];
        if (!commands.length) continue;
        const ids: string[] = [];
        let forget = false;
        for (const [i, c] of commands.entries()) {
          if (!c || typeof c.id !== "string") continue;
          // A question is answered beside everything else, and never acked or remembered: the Mac asks it once.
          if (c.kind === "ask") {
            void this.answer(c);
            continue;
          }
          if (this.onOwn.has(c.id)) continue;
          const did = this.done.includes(c.id);
          if (!did && c.kind === "stop") this.stopWaits(c.threadId);
          // Stopped by a later one of the same answer, as after this computer was away: it isn't begun.
          const stopped = (c.kind === "send" || c.kind === "start") && commands.slice(i + 1).some((x) => x?.kind === "stop" && x.threadId === c.threadId && !this.done.includes(x.id));
          // A start is made on its own, and so is a message that may wait, with the messages and stops behind it, in the order the Mac sent them.
          // An answer to an ask isn't held up: the turn that asks goes on meanwhile.
          if (!did && (c.kind === "start" || ((c.kind === "send" || c.kind === "stop") && (stopped || this.starting.has(c.threadId) || (c.kind === "send" && (c.agent !== undefined || this.o.mayWait?.(c.threadId))))))) {
            this.runOnItsOwn(c, stopped);
            continue;
          }
          ids.push(c.id);
          if (c.kind === "forget") {
            forget = true;
            break;
          }
          if (did) continue;
          await this.run(c);
          this.done.push(c.id);
          this.keep();
        }
        if (forget) return await this.forget(ids);
        if (ids.length) await this.o.door.ack(ids);
      } catch (e) {
        if (await this.refused(e)) return;
        if (this.stopped) return;
        this.pollFails++;
        this.o.onReach?.(false);
        await this.sleep(backoff(this.pollFails, this.w.min, this.w.max), false);
      }
    }
  }

  /** One question of the Mac's, answered with what this computer's engine says or why it can't. Keys are taken out of it as out of all that is sent. */
  private async answer(c: Extract<InboxCommand, { kind: "ask" }>) {
    let out: string;
    try {
      const result = this.o.onAsk ? await this.o.onAsk(c) : undefined;
      if (!this.o.onAsk) throw new Error("This computer can't answer that.");
      out = JSON.stringify({ result: result ?? null });
      if (Buffer.byteLength(out) > ANSWER_MAX_BYTES - 1024) throw new Error("That is too big to send to your Mac.");
    } catch (e) {
      out = JSON.stringify({ error: (e instanceof Error ? e.message : String(e)).slice(0, 2000) || "That didn't work there." });
    }
    // Stopped, or the Mac no longer waits for it: nobody to tell.
    if (!this.stopped) await this.o.door.answer(c.id, this.o.redact ? this.o.redact(out) : out).catch((e: unknown) => console.error(`[reporter] ${c.method}: the answer didn't reach the Mac (${e instanceof Error ? e.message : String(e)})`));
  }

  /** A command run without holding up the inbox, after what its session waits for already, then remembered as run and acked by itself. */
  private runOnItsOwn(c: Extract<InboxCommand, { threadId: string }>, stopped = false) {
    const stop = new AbortController();
    if (stopped) stop.abort();
    this.onOwn.set(c.id, { threadId: c.threadId, stop });
    this.after(
      c.threadId,
      (this.starting.get(c.threadId) ?? Promise.resolve())
        .then(() => (this.stopped ? Promise.reject(new NotRun()) : this.run(c, stop.signal)))
        .then(async () => {
          this.done.push(c.id);
          this.keep();
          if (!this.stopped) await this.o.door.ack([c.id]).catch(() => {});
        })
        .catch((e: unknown) => {
          if (!(e instanceof NotRun)) throw e;
        })
        .finally(() => this.onOwn.delete(c.id)),
    );
  }
  /** A stop for a session: whatever came for it before and still waits ends, however much of it there is. */
  stopWaits(threadId: string) {
    for (const o of this.onOwn.values()) if (o.threadId === threadId) o.stop.abort();
  }
  /** `work` is now the last thing to wait for on `threadId`; the session counts as made once it has ended. */
  private after(threadId: string, work: Promise<void>) {
    // One that failed (its record not written) is said, and what waits behind it still runs.
    const settled = work.catch((e: unknown) => console.error(`[reporter] ${threadId}: ${e instanceof Error ? e.message : String(e)}`));
    this.starting.set(threadId, settled);
    void settled.then(() => {
      if (this.starting.get(threadId) === settled) this.starting.delete(threadId);
    });
  }

  /** The Mac forgot this computer: acked, then done once, however many ways it was heard (the inbox, a 401's look). */
  private async forget(ids: string[]) {
    this.stopped = true;
    this.kick(true);
    if (this.forgetting) return;
    this.forgetting = true;
    await this.o.door.ack(ids).catch(() => {});
    await this.o.onForget();
  }

  /** The files of a message, fetched from the Mac, as thread.send takes them. Each keeps its id in its name, by which the Mac knows its own copy again. */
  async filesOf(files: SentFile[]): Promise<{ name: string; data: string }[]> {
    const out: { name: string; data: string }[] = [];
    for (const f of files.slice(0, SENT_FILES_MAX)) {
      const bytes = await this.o.door.file(f).catch((e: unknown) => {
        throw new Error(`${String(f.name).slice(0, 150)} didn't arrive: ${e instanceof Error ? e.message : String(e)}`);
      });
      out.push({ name: `${f.id}-${String(f.name).replace(/[\\/\u0000-\u001f]/g, "-").slice(0, 150)}`, data: bytes.toString("base64") });
    }
    return out;
  }

  /** One command from the Mac, through the engine's api. A failed one is said in the session and still acked. */
  async run(c: InboxCommand, stop: AbortSignal = new AbortController().signal) {
    try {
      switch (c.kind) {
        case "send": {
          const no = this.o.refuseSend?.(c.threadId, c.text);
          if (no) {
            this.notice(c.threadId, no);
            return;
          }
          if (this.o.beforeSend ? !(await this.o.beforeSend(c, stop)) : stop.aborted) return;
          // It may have waited a while: others may be at work now.
          const full = this.o.refuseSend?.(c.threadId, c.text);
          if (full) return this.notice(c.threadId, full);
          await this.o.call("thread.send", { id: c.threadId, text: String(c.text ?? ""), ...(c.files?.length ? { files: await this.filesOf(c.files) } : {}) });
          return;
        }
        case "stop":
          await this.o.call("thread.stop", { id: c.threadId });
          return;
        case "approval":
          await this.o.call("approval.answer", { threadId: c.threadId, itemId: c.itemId, allow: c.allow === true, ...(c.always ? { always: true } : {}), ...(c.reason ? { reason: c.reason } : {}), ...(c.grant ? { grant: c.grant } : {}), ...(c.scope ? { scope: c.scope } : {}) });
          return;
        case "proposal":
          await this.o.call("proposal.answer", { threadId: c.threadId, itemId: c.itemId, approve: c.approve === true, ...(c.note ? { note: c.note } : {}) });
          return;
        case "question":
          await this.o.call("question.answer", { threadId: c.threadId, itemId: c.itemId, ...(c.answers ? { answers: c.answers } : {}) });
          return;
        case "config":
          await this.o.onConfig();
          return;
        case "start":
          await this.o.onStart?.(c, stop);
          return;
      }
    } catch (e) {
      if (e instanceof NotRun) throw e;
      const why = e instanceof Error ? e.message : String(e);
      console.error(`[reporter] ${c.kind} ${c.id}: ${why}`);
      if ("threadId" in c) this.notice(c.threadId, `What your Mac sent didn't run here: ${why}`);
    }
  }

  private notice(threadId: string, text: string) {
    try {
      const t = this.o.store.thread(threadId);
      this.o.store.putItem(threadId, { kind: "notice", id: uid("it"), turn: t.turns, at: Date.now(), text });
    } catch {
      // no such session here
    }
  }
}
