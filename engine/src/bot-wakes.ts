/*
  Bots waking by themselves (contracts/src/wakes.ts): a bot's routines, the waits a local command ends, and the log of each time a
  bot woke. A wake is one ordinary turn of the bot's own tool in its own chat, given through the bot's one gate (bots.ts deliver):
  one turn of a bot at a time, the person first, after what came back to its own chat and before its group work. Nothing here
  decides with a model: a time is a time, a check is a command Liner runs with no shell, and a wait ends when its command posts
  to the engine with its own key.

  Everything runs on the person's own plan, so before a run is due it meets the routine's and the bot's weekly caps, and the last
  tenth of each plan window is left for the person (WAKE_PLAN_KEEP); at a limit a run waits for the reset or is skipped, as its
  routine says. A run's next time is saved before it starts and its state is kept in the store, so a crash never runs it twice:
  a run cut by a restart is marked from the turn that carries its chat on (runtime.ts continueAfterRestart), or as stopped.

  Only the person's own presses (api.ts, bots.addRoutine and the rest) make, change or lift a routine. The bot can only offer one
  (bot_routine), as a card the person answers.
*/
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AwayView, Bot, BotRoutine, BotWait, CheckTest, Item, ProblemKind, ProviderInfo, RoutineDraft, Thread, ToolLimits, WakeRun, WakeWhen } from "../../contracts/src/index.ts";
import {
  LIMIT_AGAIN_MS,
  limitKey,
  limitPassed,
  planWord,
  sameWeek,
  swarmFits,
  toolWord,
  windowsOf,
  UNREAD_POSTS_MAX,
  WATCH_DAYS,
  WAKE_BOT_WEEK,
  WAKE_CATCH_UP_MS,
  WAKE_CHECK_BACKOFF_MAX,
  WAKE_CHECKS_A_DAY,
  WAKE_FAILS_MAX,
  WAKE_LIMIT_DAYS,
  WAKE_LIMIT_TRIES,
  WAKE_PLAN_KEEP,
  WAKE_QUIET_MS,
  EVENT_COMMANDS,
  eventOf,
  mergeCommand,
  WAKE_ROUTINE_WEEK,
  WAKE_SIZE_FLOOR,
  WAKE_SIZE_TIMES,
  WAKE_STOPPED_KEY_MS,
  WAKE_TURN_MS,
  WAKE_WAIT_DAYS,
  WAKE_WAITS_AN_HOUR,
  WAKE_WORK_MAX,
  wakeTokens,
  WAKES_AT_ONCE,
  weekFrom,
} from "../../contracts/src/index.ts";
import type { McpResult } from "./agent-tools.ts";
import { begun } from "./again.ts";
import { botHome } from "./bot-memory.ts";
import { watchTurn, type Edges } from "./bot-edges.ts";
import { OFFER_SHOWN, offerAnswered, ONLY_IN_A_WAKE, routineNow, routinePrompt, waitPrompt, whenWords } from "./bot-wake-words.ts";
import { Apps } from "./apps-composio/service.ts";
import type { Bots, BotsRuntime } from "./bots.ts";
import { agentNow } from "./bot-backup.ts";
import { longWindow } from "./bot-plan-share.ts";
import { CANT_WRITE, cantWrite, runCheck, testOf, watchWait, type CheckRun } from "./bot-watch.ts";
import { uid, type Store } from "./store.ts";

/** How often the schedule is looked at. */
export const WAKE_TICK_MS = 30_000;
/** A time looked at this much too late was missed: with a look every WAKE_TICK_MS, only a computer that slept is that late. */
export const WAKE_LATE_MS = 5 * 60_000;
/** How long a reading of the memory is good for, as teams have it (swarm.ts memoryForMs). */
const MEMORY_FOR_MS = 1500;
/** When a run goes again whose model's service was busy or out of reach before it did anything. */
const BUSY_AGAIN_MS = [5 * 60_000, 15 * 60_000, 30 * 60_000];
/** The ways a turn fails that say nothing of what it was to do. */
const BUSY = new Set<ProblemKind>(["rate-limit", "network", "timeout"]);
/** A plan reading is good for this long; a read that failed waits this long, doubling to READ_FAIL_MAX. */
export const READ_GOOD_MS = 4 * 60_000;
export const READ_FAIL_MS = 5 * 60_000;
export const READ_FAIL_MAX = 60 * 60_000;
/** A check's limit, and the most of what it printed that is kept and given to the bot. */
export const CHECK_MS = 60_000;
export const CHECK_SAID_MAX = 4000;
/** The most of what a wait's command passed along that is kept, and the most its post may send. */
export const WAIT_SAID_MAX = 2000;
export const WAIT_BODY_MAX = 4096;
/** The header a wait's command sends its key in, as its key file holds it whole: the key never shows on a command line. */
export const WAKE_HEADER = "x-liner-wake";
/** How long after a plan's reset a waiting run goes, and the most bots are spread by, so many don't start in one moment. */
const RESET_AFTER_MS = 30_000;
const SPREAD_MS = 30_000;
/** A run waiting out a limit the tool gave no time for looks again after this long. */
const UNKNOWN_RESET_MS = 30 * 60_000;
/** The sizes of a routine's last runs kept for its size stop. */
const SIZES_KEPT = 5;

/** The states of a run that hasn't ended: while a routine has one, a newly due time of it joins that run. */
const OPEN = new Set<WakeRun["state"]>(["due", "waiting", "running"]);
/** The ways a run ends without the person hearing what it was for. */
const UNTOLD = new Set<WakeRun["state"]>(["skipped", "failed", "stopped"]);
/** What a turn that isn't shown holds: its mark, and the bot's own words and steps (the app leaves the same out, wake-words.ts hideQuiet). */
const QUIET_OWN = new Set<Item["kind"]>(["turn", "text", "reasoning", "plan", "tool"]);

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const DAY_MS = 24 * 3_600_000;
const Cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A count of tokens in words: "1 million", "250 thousand". */
const tokensWords = (n: number) => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)} million` : n >= 1000 ? `${Math.round(n / 1000)} thousand` : String(n));

/** The provider a bot's model is on ("@claude:claude-opus-5-5" → "claude"). */
export const providerOf = (agent: string) => /^@([\w.-]+):/.exec(agent)?.[1] ?? "";

/** Whether a check's output says nothing happened: empty, `[]`, `{}`, or JSON with wakeAgent false. */
export function saysNothing(out: string) {
  const s = out.trim();
  if (!s || s === "[]" || s === "{}") return true;
  try {
    const v = JSON.parse(s) as unknown;
    return Boolean(v && typeof v === "object" && !Array.isArray(v) && (v as { wakeAgent?: unknown }).wakeAgent === false);
  } catch {
    return false;
  }
}

/** "07:00" from "7:00" or "07:00"; null for anything else. */
const hhmm = (s: unknown) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? "").trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
};

/** This engine's own time zone (IANA): its TZ, which a server's service sets to the Mac's as it is installed. */
export const engineZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Whether a time zone name is one this computer knows (IANA, "Asia/Jakarta"). */
export function knownZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const zoneFormats = new Map<string, Intl.DateTimeFormat>();
/** What the clock in `zone` reads at a moment, to the second. */
function wallIn(zone: string, at: number) {
  let f = zoneFormats.get(zone);
  if (!f) zoneFormats.set(zone, (f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })));
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, min: Number(p.minute), s: Number(p.second) };
}
/** How far the clock in `zone` is ahead of UTC at a moment. */
function offsetIn(zone: string, at: number) {
  const w = wallIn(zone, at);
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s) - Math.floor(at / 1000) * 1000;
}
/**
  The moment the clock in `zone` reads that day and time. The offsets a day either side are the only two the time can have (a
  zone changes its clock at most once a day), so the earliest of the two readings whose clock shows that time is it: a time a
  clock change repeats is its first. A time a change skips (02:30 the night the clocks go forward) shows on neither, and is read
  with the offset before the change: the moment after it, as a local Date makes it.
*/
function momentIn(zone: string, y: number, m: number, d: number, h: number, min: number) {
  const wall = Date.UTC(y, m - 1, d, h, min);
  const before = wall - offsetIn(zone, wall - DAY_MS);
  const after = wall - offsetIn(zone, wall + DAY_MS);
  for (const at of [Math.min(before, after), Math.max(before, after)]) {
    const w = wallIn(zone, at);
    if (w.h === h && w.min === min) return at;
  }
  return before;
}

/**
  The first time a schedule is due after `from`: a `once` at its moment (none once it passed), a daily time on its days, `every`
  stepping on from `prev` (or from `from`), and a check after its minutes (or its wait after a failed check). A daily time with a
  zone is read on the clock and the days of that zone, so a server in UTC wakes at the person's 07:00; without one, on this
  engine's own clock.
*/
export function nextAt(w: WakeWhen, from: number, prev?: number, backoff?: number): number | undefined {
  const at = timeAfter(w, from, prev, backoff);
  return at !== undefined && at >= endOf(w) ? undefined : at;
}
/** The moment a schedule's last day ends, where it has one. */
export function endOf(w: WakeWhen): number {
  if (!("until" in w) || !w.until) return Infinity;
  const [y, m, d] = w.until.split("-").map(Number);
  // The day after, as a calendar date (UTC only counts the days here), at its midnight.
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return w.zone && knownZone(w.zone) ? momentIn(w.zone, next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0) : new Date(y, m - 1, d + 1).getTime();
}
function timeAfter(w: WakeWhen, from: number, prev?: number, backoff?: number): number | undefined {
  if (w.kind === "once") return w.at > from ? w.at : undefined;
  if (w.kind === "check") return from + (backoff ?? w.minutes) * 60_000;
  // Asked of the tool itself, a moment from now, then again until it names a reset (reset).
  if (w.kind === "reset") return from + 60_000;
  if (w.kind === "every") {
    const step = w.minutes * 60_000;
    if (prev === undefined) return from + step;
    return prev > from ? prev : prev + (Math.floor((from - prev) / step) + 1) * step;
  }
  const [h, m] = (hhmm(w.at) ?? "09:00").split(":").map(Number);
  const days = w.days?.length ? new Set(w.days) : undefined;
  if (w.zone && knownZone(w.zone)) {
    const today = wallIn(w.zone, from);
    for (let i = 0; i < 9; i++) {
      // The date i days on, as a calendar date (UTC only counts the days here), then its time on the zone's clock.
      const date = new Date(Date.UTC(today.y, today.m - 1, today.d + i));
      const at = momentIn(w.zone, date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), h, m);
      if (at > from && (!days || days.has(date.getUTCDay()))) return at;
    }
    return undefined;
  }
  const day = new Date(from);
  // Each day's time is made afresh from its date: one Date moved on a day at a time keeps the hour a clock change gave it
  // (01:30 on the night the clocks go forward is 02:30), and every day after would run an hour late.
  for (let i = 0; i < 9; i++) {
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate() + i, h, m, 0, 0);
    if (at.getTime() > from && (!days || days.has(at.getDay()))) return at.getTime();
  }
  return undefined;
}

/** How many times a schedule was due from `first` (due itself) to `to`, and the latest of them. */
export function dueBetween(w: WakeWhen, first: number, to: number): { count: number; latest: number } {
  if (first > to) return { count: 0, latest: first };
  if (w.kind === "once" || w.kind === "check" || w.kind === "reset") return { count: 1, latest: first };
  if (w.kind === "every") {
    const step = w.minutes * 60_000;
    const n = Math.max(0, Math.floor((Math.min(to, endOf(w) - 1) - first) / step));
    return { count: n + 1, latest: first + n * step };
  }
  let count = 1;
  let latest = first;
  for (let at = nextAt(w, first); at !== undefined && at <= to && count < 10_000; at = nextAt(w, at)) {
    count++;
    latest = at;
  }
  return { count, latest };
}

/** What a change card changes of its routine, against how that read as the card was made: a switch or a word the person changed since stays theirs. */
function differs(d: RoutineDraft) {
  const was = d.changes?.was;
  if (!was) return {};
  return {
    ...(d.title !== was.title ? { title: d.title } : {}),
    ...(d.what !== was.what ? { what: d.what } : {}),
    ...(JSON.stringify(d.when) !== JSON.stringify(was.when) ? { when: d.when } : {}),
    ...(d.projectId !== was.projectId ? { projectId: d.projectId ?? null } : {}),
    ...(d.atLimit !== was.atLimit ? { atLimit: d.atLimit } : {}),
    ...(d.missed !== was.missed ? { missed: d.missed } : {}),
    ...(d.weekCap !== undefined && d.weekCap !== was.weekCap ? { weekCap: d.weekCap } : {}),
  };
}

/** A time read on somebody's clock, a daily one or one with a last day, that doesn't say whose yet. */
const zoneless = (w: WakeWhen) => (w.kind === "daily" || ("until" in w && w.until !== undefined)) && !("zone" in w && w.zone);

/** Checks a schedule as the person or the bot gave it; throws in words the person reads. `now`: a `once` must be later. */
export function checkWhen(raw: unknown, now: number): WakeWhen {
  const w = (raw ?? {}) as Record<string, unknown>;
  const last = w.until === undefined || w.until === null || w.until === "" ? undefined : w.until;
  if (last !== undefined) {
    if (w.kind === "once" || w.kind === "reset" || w.once === true) throw new Error("Only a routine that runs again and again has a last day.");
    // A date the calendar doesn't have (30 February) reads back as another.
    const day = typeof last === "string" && /^\d{4}-\d{2}-\d{2}$/.test(last) ? new Date(`${last}T00:00:00Z`) : undefined;
    if (!day || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== last) throw new Error("A routine's last day is a date, as YYYY-MM-DD.");
    const { until: _u, ...rest } = w;
    const zone = w.zone === undefined || w.zone === null || w.zone === "" ? undefined : w.zone;
    if (zone !== undefined && !knownZone(zone)) throw new Error("That time zone isn't one this computer knows.");
    const when = { ...checkWhen(rest, now), ...(zone ? { zone } : {}), until: last } as WakeWhen;
    if (nextAt(when, now) === undefined && now > 0) throw new Error("Its last day comes before its first run. Pick a later one.");
    return when;
  }
  if (w.kind === "once") {
    const at = typeof w.at === "number" ? w.at : Date.parse(String(w.at ?? ""));
    if (!Number.isFinite(at) || at <= now) throw new Error("A routine that runs once needs a time still to come.");
    return { kind: "once", at };
  }
  if (w.kind === "daily") {
    const at = hhmm(w.at);
    if (!at) throw new Error("A daily routine runs at a time of day, as HH:MM.");
    // The person's own zone, as the app sends it, is kept: the time is theirs wherever the engine runs.
    const zone = w.zone === undefined || w.zone === null || w.zone === "" ? undefined : w.zone;
    if (zone !== undefined && !knownZone(zone)) throw new Error("That time zone isn't one this computer knows.");
    const z = zone ? { zone } : {};
    if (w.days === undefined || w.days === null) return { kind: "daily", at, ...z };
    const days = Array.isArray(w.days) ? [...new Set(w.days)] : [];
    if (!days.length || days.some((d) => !Number.isInteger(d) || (d as number) < 0 || (d as number) > 6)) throw new Error("Its days are numbers from 0 (Sunday) to 6 (Saturday), at least one.");
    return { kind: "daily", at, days: (days as number[]).sort((a, b) => a - b), ...z };
  }
  if (w.kind === "every") {
    const minutes = Number(w.minutes);
    if (!Number.isInteger(minutes) || minutes < 60 || minutes > 1440) throw new Error("A routine on a rhythm runs every 60 to 1,440 minutes.");
    return { kind: "every", minutes };
  }
  if (w.kind === "check") {
    const minutes = Number(w.minutes ?? 15);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) throw new Error("A check runs every 5 to 240 minutes.");
    const command = Array.isArray(w.command) ? w.command.map((x) => String(x ?? "")) : [];
    if (!command.length || !command[0].trim() || command.length > 50 || command.some((x) => x.length > 1000 || x.includes("\0"))) throw new Error("A check's command is a program and its arguments, as a list of words (no shell).");
    return { kind: "check", command, minutes, ...(w.once === true ? { once: true as const } : {}) };
  }
  if (w.kind === "reset") return { kind: "reset" };
  throw new Error("When is once, daily, every, check or reset.");
}

/** A run's tool calls in its turn, as the tools hear them: whether it said quiet or failed, and the work it started. */
type Live = { runId: string; botId: string; chat: string; before: number; quiet?: boolean; failed?: string; work: number; edges?: Edges; sizeCut?: string; off?: () => void; limit?: number; /** The light tool it runs on, as its memory is counted, and since when. */ light?: string; since: number; /** Nothing in its chat was unread as it began, or the person looked at it since. */ read: boolean; /** It goes on with a turn that was cut. */ resumed: boolean };
/** What a plan stands at for a run: full (at or past the line, or out of usage) with its window and when it resets. */
type Full = { label: string; percent?: number; resetsAt?: number };
/** A run's words at a limit: of the plan, or, for a model with no plan (an API endpoint's, one OpenCode runs on a key), of its service's limit. */
const LIMIT_NOTES = {
  plan: { gaveUp: "Gave up waiting for the plan.", out: "Skipped: its plan was out.", waits: "Waits for its plan to reset.", skipped: "Skipped: its plan ran out during the run.", goesOn: "Its plan ran out during the run: it goes on after the reset." },
  none: { gaveUp: "Gave up waiting for its model's limit to pass.", out: "Skipped: its model was at its limit.", waits: "Waits for its model's limit to pass.", skipped: "Skipped: its model reached its limit during the run.", goesOn: "Its model reached its limit during the run: it goes on when that has passed." },
};
const notesOf = (b: Bot | undefined) => LIMIT_NOTES[!b || planWord(agentNow(b)) ? "plan" : "none"];
/** The same where what holds it back has a name of its own ("Claude Code's 5-hour window"). */
const skipNote = (b: Bot, full: Full) => (full.percent !== undefined ? `Skipped: ${full.label} was at ${Math.round(full.percent)}%.` : planWord(agentNow(b)) ? `Skipped: ${full.label} was out.` : `Skipped: ${full.label} was reached.`);
const waitNote = (b: Bot, full: Full) => `Waits for ${full.label} to ${full.percent !== undefined || planWord(agentNow(b)) ? "reset" : "pass"}.`;
/** Whether a run has waited for as many resets of a plan, or for as long, as one may. */
const waitedOut = (w: WakeRun["waited"], now: number) => w !== undefined && (w.tries >= WAKE_LIMIT_TRIES || now - w.since >= WAKE_LIMIT_DAYS * DAY_MS);
/** The wait a run begins now, counted on from those it has behind it: one that meets its limit each time it goes gives up too. */
const nextWait = (run: WakeRun, now: number) => ({ tries: (run.waited?.tries ?? 0) + 1, since: run.waited?.since ?? now });
type Reading = { at: number; r?: ToolLimits; next?: number; wait?: number };

/** What the wakes need of the runtime beyond the bots' own (runtime.ts limitedTill, clearLimit). */
export type WakesRuntime = BotsRuntime;

export class BotWakes {
  private bots: Bots;
  private store: Store;
  private runtime: WakesRuntime;
  private env: NodeJS.ProcessEnv;
  /** The clock, the command runner and a check's limit: tests stand in for them. */
  now = () => Date.now();
  checkMs = CHECK_MS;
  run: CheckRun = runCheck;
  /** Reads a tool's plan windows (api.ts askLimits); unset or undefined: the tool says none (an API key), so no 90% line. */
  readPlan?: (provider: string) => Promise<ToolLimits | undefined>;
  private timer?: NodeJS.Timeout;
  /** When the schedule was last looked at: much longer ago than WAKE_TICK_MS, this computer slept. */
  private looked?: number;
  /** Each run's turn while it goes, by run; and the run a bot chat's running turn is, by chat. */
  private live = new Map<string, Live>();
  private liveChat = new Map<string, string>();
  /** The computer's memory as last read, for bots on a light tool, and whether it is being read. */
  private memory?: { at: number; free: number; total: number };
  private looking = false;
  /** Routines with a check or a plan read going now: one at a time each. */
  private busy = new Set<string>();
  /** The skipped row of a check's news its bot couldn't be woken for, by routine: found again at the next look, it goes on that row. */
  private untoldRow = new Map<string, string>();
  /** Plan readings by provider, paced: one at a time, good for READ_GOOD_MS, a failed one waits longer each time. */
  private readings = new Map<string, Reading>();
  private reading = new Map<string, Promise<ToolLimits | undefined>>();
  /**
    Runs a restart cut whose chat carries on, by chat: marked from what the turn Liner carries on (`turn`, the one after the cut)
    does, as it ends (`off` stops listening for that).
  */
  private adopted = new Map<string, { runId: string; before: number; turn: number; off: () => void; why: string }>();

  constructor(bots: Bots, store: Store, runtime: WakesRuntime, env: NodeJS.ProcessEnv) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
    this.env = env;
    // The person looked at a bot's chat: every post there is opened, whichever routine wrote it.
    store.on((e) => {
      if (e.type !== "thread" || e.thread.bot === undefined || e.thread.unread) return;
      const live = this.liveFor(e.thread.id);
      if (live) live.read = true;
      for (const r of store.botRoutines.filter((x) => x.botId === e.thread.bot && x.unread)) {
        const { unread: _u, ...rest } = r;
        store.putRoutine(rest);
      }
    });
  }

  /** The folder of the waits' scripts and keys, only the person's (0700). */
  get dir() {
    return join(this.store.home, "wakes");
  }
  private ensureDir() {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    chmodSync(this.dir, 0o700);
  }
  /** main.ts writes the engine's port where the waits' scripts read it as they run, so a command keeps working after the port changes. */
  writePort(port: number) {
    this.ensureDir();
    writeFileSync(join(this.dir, "port"), `${port}\n`, { mode: 0o600 });
  }

  /* Starting and the schedule. */

  /**
    As the engine starts, after cut turns have carried on (runtime.ts continueAfterRestart) and before the bots are given what
    waits: runs cut mid-turn are marked from their chat's carry-on or as stopped, runs missed while Liner Code wasn't running are
    joined into one or skipped as each routine says, and the schedule starts ticking.
  */
  start(now = this.now()) {
    for (const run of this.store.wakeRuns.filter((x) => x.state === "running")) {
      const b = this.store.bots.find((x) => x.id === run.botId);
      // A bot that moved away carries nothing on here: it lives on the other computer.
      if (b?.lives) continue;
      const chat = b && !b.retired ? this.store.threads.find((t) => t.id === b.threadId) : undefined;
      if (chat && (this.runtime.isRunning(chat.id) || this.bots.carriesLater(chat.id) || this.runtime.waitsForLine?.(chat.id))) this.adopt(chat, run);
      // Cut by Pause all, and the engine went before that turn's end was seen to: it goes on with Resume, as it would have.
      else if (chat && run.turn !== undefined && this.bots.pause.gives(chat.id, run.turn)) this.putRun({ ...run, state: "due", note: "Held while all bots are paused." });
      else this.putRun({ ...run, state: "stopped", note: "Cut by a restart.", endedAt: now });
    }
    this.overslept(now, "while Liner Code wasn't running");
    this.tidySaid();
    this.catchUp(this.store.botRoutines, now, "while Liner Code wasn't running");
    clearInterval(this.timer);
    this.timer = setInterval(() => void this.tick(), WAKE_TICK_MS);
    this.timer.unref?.();
  }

  /**
    Whether a chat's cut turn was a run that said and did nothing yet (bots.ts wentNowhere): its tool may never have had the run's words,
    so the run is due again (cutAtOnce) in place of a "Continue", which says nothing of them.
  */
  goesWhole(chatId: string, turn: number) {
    return this.store.wakeRuns.some((x) => x.state === "running" && x.threadId === chatId && x.turn === turn);
  }
  /** As the engine starts, before any chat is given a turn (bots.ts start): such runs are due again, by their routine's own rules, unless Settings says cut work stays where it stopped. */
  cutAtOnce() {
    if (this.store.settings.continueAfterRestart === false) return;
    for (const run of this.store.wakeRuns.filter((x) => x.state === "running" && x.turn !== undefined)) {
      const b = this.store.bots.find((x) => x.id === run.botId);
      if (!b || b.retired || b.lives || run.threadId !== b.threadId || this.runtime.isRunning(b.threadId) || !this.bots.wentNowhere(b.threadId, run.turn!)) continue;
      // Cut before that as well, after it had begun (it ran out of plan, say): it goes on with that, not from the start.
      const items = this.store.timeline(b.threadId);
      const had = items.some((x) => x.kind === "turn" && x.turn < run.turn! && x.wake?.runId === run.id && begun(items, x.turn));
      const { at: _a, turn: _t, ...rest } = run;
      this.dueAgain(had ? run : rest);
    }
  }

  /**
    A run that was still to go as Liner Code quit or this computer slept (for its bot, or for its model's busy service) is as late now
    as a time that came since, and its routine says the same of it. One that had begun its work goes on, a check's news is news whenever
    it is told, and a week that started is still that week.
  */
  private overslept(now: number, why: string) {
    for (const run of this.store.wakeRuns.filter((x) => (x.state === "due" && x.at === undefined && now - x.dueAt > WAKE_LATE_MS) || (x.state === "waiting" && x.goAt !== undefined && now - x.goAt > WAKE_LATE_MS))) {
      const r = this.store.botRoutines.find((x) => x.id === run.routineId);
      if (!r || r.when.kind === "check") continue;
      if (!(r.missed === "skip" && !run.asked) && (r.when.kind === "reset" || now - run.dueAt < WAKE_CATCH_UP_MS)) continue;
      const { waiting: _w, ...rest } = r;
      if (r.waiting) this.store.putRoutine({ ...rest, updatedAt: now });
      this.putRun({ ...run, state: "skipped", note: `Missed ${why}.`, endedAt: now });
    }
  }

  /**
    Routines whose time passed while nothing here could run them (Liner Code wasn't running, this computer slept, or the bot was on
    its way from another computer, bot-move.ts): joined into one run or skipped, as each says. `why` ends the skipped run's note.
  */
  catchUp(routines: readonly BotRoutine[], now = this.now(), why = "while Liner Code wasn't running") {
    for (const r of [...routines]) {
      const b = this.botOf(r);
      if (!b || !r.on || r.nextAt === undefined || r.nextAt > now || r.when.kind === "check" || r.when.kind === "reset") continue;
      // Due while the bot was paused or the routine stopped: not missed, it just didn't happen.
      if (b.paused || r.stopped || r.waiting) {
        this.advance(r, now);
        this.onceOver(r.id);
        continue;
      }
      const { count, latest } = dueBetween(r.when, r.nextAt, now);
      const was = this.advance(r, now);
      if (!was) continue;
      if (r.missed === "once" && now - latest < WAKE_CATCH_UP_MS) void this.fire(was, latest, { joined: count });
      else this.skip(was, latest, `Missed ${count} run${count === 1 ? "" : "s"} ${why}.`, { joined: count });
    }
  }
  /** After Resume, checks whose time passed look one after another, a tick apart, rather than all in the same moment. */
  spreadChecks(now = this.now()) {
    const due = this.store.botRoutines.filter((r) => r.on && !r.stopped && r.when.kind === "check" && r.nextAt !== undefined && r.nextAt <= now && this.botOf(r));
    due.forEach((r, i) => i && this.store.putRoutine({ ...r, nextAt: now + i * WAKE_TICK_MS }));
  }
  stop() {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** The schedule, looked at every WAKE_TICK_MS: weeks that turned, due runs and checks, waits on a limit, waits that ran out. */
  async tick(now = this.now()) {
    this.weeks(now);
    const slept = now - (this.looked ?? now) > WAKE_LATE_MS;
    this.looked = now;
    // All bots paused: every time that comes waits for Resume, which joins what was missed (bot-pause.ts).
    if (this.bots.pause.on) return;
    if (slept) this.overslept(now, "while this computer was asleep");
    const going: Promise<unknown>[] = [];
    for (const r of [...this.store.botRoutines]) {
      const b = this.botOf(r);
      if (!b || !r.on) continue;
      if (r.waiting) {
        if (now >= r.waiting.until && !this.busy.has(r.id)) going.push(this.retry(r, now));
        // Its times meanwhile are what the waiting run stands for.
        if (r.nextAt !== undefined && r.nextAt <= now) {
          const { count } = dueBetween(r.when, r.nextAt, now);
          const open = this.advance(r, now) && this.openRun(r.id);
          if (open) this.store.putRun({ ...open, joined: (open.joined ?? 1) + count });
        }
        continue;
      }
      // Past its last day, with no run left to come. Not while its last check looks: what that finds is still told.
      if (r.nextAt === undefined && !this.busy.has(r.id)) this.onceOver(r.id);
      if (r.nextAt === undefined || r.nextAt > now) continue;
      if (b.paused || r.stopped) {
        this.advance(r, now);
        this.onceOver(r.id);
        continue;
      }
      if (r.when.kind === "check") {
        // Not while its run's turn goes: what it printed then would join a turn that has already been told what to look at.
        if (!this.busy.has(r.id) && this.openRun(r.id)?.state !== "running") going.push(this.check(r, now));
        continue;
      }
      if (r.when.kind === "reset") {
        if (!this.busy.has(r.id)) going.push(this.reset(r, now));
        continue;
      }
      // Long past, though the schedule is looked at every WAKE_TICK_MS: this computer slept, which is as good as off.
      if (now - r.nextAt > WAKE_LATE_MS) {
        this.catchUp([r], now, "while this computer was asleep");
        continue;
      }
      const due = r.nextAt;
      const was = this.advance(r, now);
      if (was) going.push(this.fire(was, due, { joined: dueBetween(r.when, due, now).count }));
    }
    this.saidMeanwhile();
    for (const w of this.store.botWaits.filter((x) => x.state === "waiting" && x.until <= now)) this.closeWait(w, "expired");
    // A wait's run cut by a plan limit goes once its chat's limit has passed; one waiting longer than the days a limit is waited gives up.
    // One whose model's service was busy goes at its own time.
    for (const run of this.store.wakeRuns.filter((x) => x.state === "waiting" && x.waitId)) {
      const b = this.store.bots.find((x) => x.id === run.botId);
      if (!b || b.retired || b.lives) continue;
      if (run.goAt !== undefined) {
        if (now >= run.goAt) this.dueAgain(run);
      } else if (now - run.dueAt > WAKE_LIMIT_DAYS * DAY_MS) this.putRun({ ...run, state: "skipped", note: notesOf(b).gaveUp, endedAt: now });
      else if (!this.allUsed(b, now) && (this.runtime.clearLimit?.(b.threadId, now) ?? true)) this.dueAgain(run);
    }
    this.settleAdopted(now);
    await Promise.all(going);
    // Due runs whose bot was busy before: the gate is asked again, as a run must never sit due for good.
    for (const botId of new Set(this.store.wakeRuns.filter((x) => x.state === "due").map((x) => x.botId))) this.bots.deliver(botId);
    // A bot's chat out of plan with something waiting there is free once its reset passed: no routine need be due for it.
    this.bots.freeLimits(now);
    // So is one with a message of a wake's chain held back by its week or its plan (mayTake).
    for (const botId of new Set(this.store.botAsks.filter((x) => x.woke && !x.heard).map((x) => (x.state === "waiting" ? x.to : x.from)))) this.bots.deliver(botId);
  }

  /**
    The routine's next time from `now`, saved before any run starts; returns it as it was. A `once` has none after it is due, but
    stays on while its one run is due, waits or goes, so the schedule still retries it and gives up on it (onceOver turns it off).
    Nothing when it can't be saved: the routine stays due, and runs once it can be.
  */
  private advance(r: BotRoutine, now: number): BotRoutine | undefined {
    const next = r.when.kind === "once" ? undefined : nextAt(r.when, now, r.nextAt, r.backoff);
    // A reset that passed unused is gone: its next time is only when to ask the tool again.
    const { armed: _a, ...rest } = r;
    const put = this.store.putRoutine({ ...rest, nextAt: next, updatedAt: now });
    // Written at once: a crash right after must not run it again.
    if (!this.saved()) {
      this.store.putRoutine(r);
      return undefined;
    }
    return { ...put, nextAt: r.nextAt };
  }
  /** Writes the state to disk now; false when it can't be (a full disk, a folder that can't be written), which the store tells the person. */
  private saved(): boolean {
    try {
      this.store.flush();
      return true;
    } catch {
      return false;
    }
  }

  /** A run of a routine that hasn't ended (due, waiting or running), if it has one: there is never more than one. */
  private openRun(routineId: string) {
    return this.store.wakeRuns.find((x) => x.routineId === routineId && OPEN.has(x.state));
  }

  /** A run written; one that has ended may end its `once` routine, or leave what its check found to be told again (over). */
  private putRun(run: WakeRun) {
    const put = this.store.putRun(run);
    if (run.routineId && !OPEN.has(run.state)) this.over(run);
    return put;
  }
  /** A run that waited, due again: it says no more what it waited for. `waited`: the waits for a plan's reset it has behind it now. */
  private dueAgain(run: WakeRun, waited?: WakeRun["waited"]) {
    const { note: _n, goAt: _g, ...rest } = run;
    this.store.putRun({ ...rest, state: "due", ...(waited ? { waited } : {}) });
  }

  /**
    A routine's run has ended. What its check found counts as told only once a run told it, or the person stopped the run
    themselves (`byThem`): else what it printed before stands again, so the next look finds the same news. After WAKE_FAILS_MAX runs
    in a row that got nowhere it is let go, so news no turn can deal with doesn't take one turn after another.
  */
  private over(run: WakeRun, byThem = false) {
    const r = this.store.botRoutines.find((x) => x.id === run.routineId);
    // Another run of it is still to go (a check that failed meanwhile has its own row): the news is that one's.
    if (!r || this.openRun(r.id)) return;
    const told = byThem || !UNTOLD.has(run.state) || this.nowhere(r.id) >= WAKE_FAILS_MAX;
    if (r.untold) {
      const { untold, lastSaid, ...rest } = r;
      const said = told ? lastSaid : untold.before;
      this.store.putRoutine({ ...rest, ...(said === undefined ? {} : { lastSaid: said }) });
      if (run.state === "skipped") this.untoldRow.set(r.id, run.id);
    }
    this.onceOver(r.id, told);
  }
  /** How many of a routine's runs in a row, up to its last, began and got nowhere. Not one whose model's service couldn't be reached: it did nothing, and cost nothing. */
  private nowhere(routineId: string) {
    let n = 0;
    for (const x of this.store.wakeRuns.filter((x) => x.routineId === routineId).reverse()) {
      if (x.state === "skipped" || (x.busy ?? 0) >= BUSY_AGAIN_MS.length) continue;
      if (!UNTOLD.has(x.state)) break;
      n++;
    }
    return n;
  }

  /** When the first of a routine's failed runs in a row, up to its last, began. */
  private failedSince(routineId: string, now: number) {
    let since = now;
    for (const x of this.store.wakeRuns.filter((x) => x.routineId === routineId).reverse()) {
      if (x.state === "skipped") continue;
      if (x.state !== "failed") break;
      since = x.at ?? x.dueAt;
    }
    return since;
  }

  /** A `once` routine turns itself off once its one run has ended (posted, quiet, failed, stopped, skipped or given up), or never came to be. So does one whose last day is over, after its last run. */
  private onceOver(routineId: string, told = true) {
    const r = this.store.botRoutines.find((x) => x.id === routineId);
    const watch = r?.when.kind === "check" && r.when.once === true;
    if (!r || (r.when.kind !== "once" && !watch && !("until" in r.when && r.when.until)) || !r.on || r.nextAt !== undefined || this.openRun(r.id)) return;
    // A watch whose report didn't get to the person (a cap, a limit it skips, a run that failed) hasn't reported: it looks again later.
    if (watch && !told) {
      const { lastSaid: _s, ...again } = r;
      this.store.putRoutine({ ...again, nextAt: this.now() + 4 * 3_600_000, updatedAt: this.now() });
      return;
    }
    const { waiting: _w, ...rest } = r;
    this.store.putRoutine({ ...rest, on: false, ...("until" in r.when && r.when.until ? { ended: true as const } : {}), updatedAt: this.now() });
  }

  /** A new week clears the weekly counts, and a routine stopped by its cap starts again. */
  private weeks(now: number) {
    const from = weekFrom(now);
    for (const r of this.store.botRoutines) {
      if (sameWeek(r.week.from, from)) continue;
      const turned = { ...r, week: { from, tokens: 0 }, updatedAt: now };
      if (r.stopped?.by === "cap") delete turned.stopped;
      this.store.putRoutine(turned);
    }
    for (const b of this.store.bots) if (b.wakeWeek && !sameWeek(b.wakeWeek.from, from)) this.store.putBot({ ...b, wakeWeek: { from, tokens: 0 } });
  }

  /** The routine's bot if it lives here: one deleted, or one that moved to another computer (Bot.lives), runs none of its routines. */
  private botOf(r: Pick<BotRoutine, "botId">) {
    const b = this.store.bots.find((x) => x.id === r.botId);
    return b && !b.retired && !b.lives ? b : undefined;
  }

  /** A run row that didn't run, saying why. */
  private skip(r: BotRoutine | undefined, dueAt: number, note: string, o: { joined?: number; botId?: string } = {}) {
    return this.putRun({ id: uid("wr"), botId: r?.botId ?? o.botId ?? "", ...(r ? { routineId: r.id } : {}), dueAt, state: "skipped", note, ...(o.joined && o.joined > 1 ? { joined: o.joined } : {}), endedAt: this.now() });
  }

  /** Whether a routine reached its own weekly cap. */
  private usedUp(r: BotRoutine) {
    return (sameWeek(r.week.from, weekFrom(this.now())) ? r.week.tokens : 0) >= r.weekCap;
  }
  /** The tokens a bot's wakes used this week. */
  private spent(b: Bot) {
    return b.wakeWeek && sameWeek(b.wakeWeek.from, weekFrom(this.now())) ? b.wakeWeek.tokens : 0;
  }
  /** Stops a routine at a cap until Monday; one that is off, or stopped for more than a week's cap, stays as it is. Its own cap is told once, as nothing else says it; the bot's has a card that asks (capAsks). */
  private stopAtCap(r: BotRoutine, b: Bot, why: string, asked?: boolean) {
    if (r.stopped || !r.on) return;
    this.store.putRoutine({ ...r, stopped: { by: "cap", why, at: this.now() }, updatedAt: this.now() });
    if (this.usedUp(r) && !asked) this.store.emit({ type: "notify", threadId: b.threadId, kind: "error", title: `${b.name}'s routine waits until Monday`, body: `${r.title}: ${why}` });
  }
  /** Why a routine can't run this week, or nothing: its own cap, or its bot's for all its wakes. */
  private capped(r: BotRoutine, b: Bot): string | undefined {
    const from = weekFrom(this.now());
    if (this.usedUp(r)) return `It used its ${tokensWords(r.weekCap)} tokens for this week, so it starts again Monday.`;
    const cap = b.wakeCap ?? WAKE_BOT_WEEK;
    // The person let it go on this week (capAnswer).
    if (sameWeek(b.capGo, from)) return undefined;
    if (this.spent(b) >= cap) return `${b.name}'s wakes used their ${tokensWords(cap)} tokens for this week, so its routines start again Monday.`;
    return undefined;
  }

  /**
    A routine's run comes due: its caps, then its plan, then a run waits for the bot's turn at the gate. At a cap the routine stops
    until Monday; at the plan's line or limit it waits for the reset or is skipped. One at a time per routine; returns the run.
    While a run of the routine hasn't ended (the bot is busy, or it waits out a limit), the time joins that run instead, as runs
    missed while Liner Code wasn't running do: they don't pile up to run back to back. `asked`: the person's own Run now.
  */
  async fire(r: BotRoutine, dueAt: number, o: { joined?: number; asked?: boolean }): Promise<WakeRun | undefined> {
    if (this.busy.has(r.id)) return undefined;
    this.busy.add(r.id);
    try {
      const b = this.botOf(r);
      if (!b) return undefined;
      const open = this.openRun(r.id);
      if (open) return this.store.putRun({ ...open, joined: (open.joined ?? 1) + (o.joined ?? 1) });
      const now = this.now();
      const cap = this.capped(r, b);
      if (cap) {
        this.stopAtCap(this.store.botRoutines.find((x) => x.id === r.id) ?? r, b, cap, o.asked);
        return this.skip(r, dueAt, cap, o);
      }
      // Its last posts weren't opened, up to now: it pauses itself here, as it would run again, rather than go on spending the plan.
      const quiet = this.unopened(r.id, b);
      if (quiet) return this.skip(r, dueAt, quiet, o);
      // Written before the plan is read, which can take half a minute: a quit meanwhile leaves the run due, not lost.
      const last = this.store.wakeRuns.findLast((x) => x.routineId === r.id);
      const id = last?.state === "skipped" && last.id === this.untoldRow.get(r.id) ? last.id : uid("wr");
      this.store.putRun({ id, botId: b.id, routineId: r.id, dueAt, state: "due", ...(o.joined && o.joined > 1 ? { joined: o.joined } : {}), ...(o.asked ? { asked: true as const } : {}) });
      this.saved();
      const full = await this.full(b);
      const cur = this.store.botRoutines.find((x) => x.id === r.id);
      const run = this.store.wakeRuns.find((x) => x.id === id);
      // The gate may have taken it up meanwhile, by the same reading (give).
      if (!cur || run?.state !== "due") return run;
      if (full) {
        // The schedule looks at no routine that is off, so nothing would end its wait.
        if (cur.atLimit === "skip" || !cur.on) return this.putRun({ ...run, state: "skipped", note: skipNote(b, full), endedAt: this.now() });
        this.store.putRoutine({ ...cur, waiting: { until: this.after(full.resetsAt, b.id, now), tries: 1, since: now }, updatedAt: now });
        return this.store.putRun({ ...run, state: "waiting", note: waitNote(b, full) });
      }
      this.bots.deliver(b.id);
      return this.store.wakeRuns.find((x) => x.id === id) ?? run;
    } finally {
      this.busy.delete(r.id);
    }
  }

  /**
    A routine whose own last UNREAD_POSTS_MAX posts are still unopened pauses itself, said in its chat and on its row. Only its own
    count, from the last time the person looked at the chat (the constructor), so another routine's posts never pause it.
  */
  private unopened(id: string, b: Bot): string | undefined {
    const r = this.store.botRoutines.find((x) => x.id === id);
    if (!r || b.keepUnread || r.stopped || (r.unread ?? 0) < UNREAD_POSTS_MAX) return undefined;
    const now = this.now();
    const why = `You didn't open its last ${UNREAD_POSTS_MAX} posts.`;
    this.store.putRoutine({ ...r, on: false, stopped: { by: "unread", why, at: now }, updatedAt: now });
    const chat = this.store.threads.find((t) => t.id === b.threadId);
    if (chat) this.store.putItem(chat.id, { kind: "notice", id: uid("it"), turn: chat.turns, at: now, text: `“${r.title}” paused itself: you didn't open its last ${UNREAD_POSTS_MAX} posts. Turn it on again on ${b.name}'s page.` });
    return why;
  }

  /** When a run waiting on a reset goes: 30 seconds after it, spread by the bot by up to 30 more; a reset not said is looked at again later. */
  private after(resetsAt: number | undefined, botId: string, now: number) {
    if (!resetsAt || resetsAt <= now) return now + UNKNOWN_RESET_MS;
    let h = 0;
    for (const c of botId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return resetsAt + RESET_AFTER_MS + (h % SPREAD_MS);
  }

  /**
    A routine's run waiting out a limit, its time come: it goes only on proof (a fresh reading under the line, or a reset passed);
    else it waits again, giving up after WAKE_LIMIT_TRIES waits or WAKE_LIMIT_DAYS days. One that waited for its model's service to
    answer again is simply due, and meets the plan at the gate as any due run does.
  */
  private async retry(r: BotRoutine, now: number) {
    if (!r.waiting) return;
    this.busy.add(r.id);
    try {
      const b = this.botOf(r);
      if (!b) return;
      const its = () => this.store.wakeRuns.findLast((x) => x.routineId === r.id && x.state === "waiting");
      const full = await (its()?.goAt === undefined ? this.full(b, true) : undefined);
      const cur = this.store.botRoutines.find((x) => x.id === r.id);
      if (!cur?.waiting) return;
      const run = its();
      const { waiting, ...rest } = cur;
      if (!full) {
        this.store.putRoutine({ ...rest, updatedAt: now });
        if (run) this.dueAgain(run, run.goAt === undefined ? { tries: waiting.tries, since: waiting.since } : undefined);
        this.bots.deliver(b.id);
        return;
      }
      if (waitedOut(waiting, now)) {
        this.store.putRoutine({ ...rest, updatedAt: now });
        if (run) this.putRun({ ...run, state: "skipped", note: notesOf(b).gaveUp, endedAt: now });
        return;
      }
      this.store.putRoutine({ ...cur, waiting: { ...waiting, until: this.after(full.resetsAt, b.id, now), tries: waiting.tries + 1 }, updatedAt: now });
    } finally {
      this.busy.delete(r.id);
    }
  }

  /**
    Whether the bot's plan is at its line for a wake: a window of its tool at WAKE_PLAN_KEEP% or more (one whose reset has passed
    doesn't count), or the tool out of usage as the runtime last heard. A tool that reports no windows (an API key) has no line.
  */
  async full(b: Bot, fresh = false): Promise<Full | undefined> {
    const had = this.fullOf(b, await this.read(providerOf(agentNow(b)), fresh));
    // At the line, it goes on with its backup when it has one that can take it (bot-backup.ts); its plan is then the one that counts.
    if (had) this.bots.backup.look(b.id);
    // It may also have moved while the plan was read, as each reading is looked at as it comes.
    const now = this.store.bots.find((x) => x.id === b.id) ?? b;
    if (agentNow(now) === agentNow(b)) return had;
    return this.fullOf(now, await this.read(providerOf(agentNow(now)), fresh));
  }
  /**
    full, from a reading already had. `chat`: the bot's chat out of plan counts too; give leaves that out, as it looks at its
    chat's limit itself (and lets it go once the reset passed).
  */
  private fullOf(b: Bot, r: ToolLimits | undefined, o: { chat?: boolean } = { chat: true }): Full | undefined {
    const now = this.now();
    const agent = agentNow(b);
    const w = windowsOf(r, agent).filter((x) => x.usedPercent >= WAKE_PLAN_KEEP && !(x.resetsAt !== undefined && x.resetsAt <= now)).sort((x, y) => y.usedPercent - x.usedPercent)[0];
    const label = r?.label ?? toolWord({ agent }, this.runtime.providerInfo as ProviderInfo[]);
    if (w) return { label: `${label}'s ${w.label}`, percent: w.usedPercent, resetsAt: w.resetsAt };
    const till = this.runtime.limitedTill?.(limitKey(agent));
    const chat = o.chat ? this.store.threads.find((t) => t.id === b.threadId) : undefined;
    const chatTill = chat?.status === "limited" ? chat.limit?.until : undefined;
    const until = Math.max(till ?? 0, chatTill ?? 0);
    if (until > now || (chat?.status === "limited" && !chatTill && !limitPassed(chat, now))) return { label: `${label}'s ${planWord(agent) ? "usage" : "limit"}`, resetsAt: until > now ? until : undefined };
    return undefined;
  }

  /**
    Whether the plan a bot runs on has nothing left, as last read: a window all used whose reset hasn't come. What waits for such a
    plan doesn't try it every hour (limitPassed). It is read when it never was, and once an hour while it is full, as it may be topped up.
  */
  private allUsed(b: Bot, now: number) {
    const agent = agentNow(b);
    const provider = providerOf(agent);
    if (!this.readPlan || !provider) return false;
    const had = this.readings.get(provider);
    // Never read (Liner Code was just opened): the next look knows.
    const out = !had || windowsOf(had.r, agent).some((w) => w.usedPercent >= 100 && w.resetsAt !== undefined && w.resetsAt > now);
    if (!had || (out && now - had.at >= LIMIT_AGAIN_MS)) void this.read(provider);
    return out;
  }

  /**
    Whether a tool's plan reading is old enough to read again, as the pacing allows (or one is being read): a run due a while
    looks at a fresh one as its turn would begin (give), and never makes a read the pacing doesn't.
  */
  private stale(provider: string) {
    if (!this.readPlan || !provider) return false;
    if (this.reading.has(provider)) return true;
    const had = this.readings.get(provider);
    if (!had) return true;
    if (had.next !== undefined) return this.now() >= had.next;
    return this.now() - had.at >= READ_GOOD_MS;
  }

  /** A plan reading, paced: one at a time a tool, good for READ_GOOD_MS (`fresh` asks again past a minute), a failed read waits 5 to 60 minutes. */
  private async read(provider: string, fresh = false): Promise<ToolLimits | undefined> {
    if (!this.readPlan || !provider) return undefined;
    // One that is going is the one to wait for, also where the last is still good: to the gate (stale) it isn't while this one goes, so
    // given the last at once it would ask again and again, and nothing else of the engine would ever run.
    const going = this.reading.get(provider);
    if (going) return going;
    const now = this.now();
    const had = this.readings.get(provider);
    if (had?.next !== undefined && now < had.next) return had.r;
    if (had && had.next === undefined && now - had.at < (fresh ? 60_000 : READ_GOOD_MS)) return had.r;
    const p = (async () => {
      try {
        const r = await this.readPlan!(provider);
        // A tool that couldn't say this time (its detail, no windows) failed: what it said before stands meanwhile.
        if (r && !r.windows.length && r.detail) throw new Error(r.detail);
        this.readings.set(provider, { at: this.now(), r });
        return r;
      } catch {
        const wait = had?.wait ? Math.min(had.wait * 2, READ_FAIL_MAX) : READ_FAIL_MS;
        this.readings.set(provider, { at: had?.at ?? 0, r: had?.r, wait, next: this.now() + wait });
        return had?.r;
      } finally {
        this.reading.delete(provider);
      }
    })();
    this.reading.set(provider, p);
    return p;
  }

  /* Checks. */

  /**
    A check's turn: its command runs with no shell, in its project (or the bot's hidden home), for a minute at most. Nothing new
    (empty, [], {}, wakeAgent false, the same words as last time, or the first check after it was added or turned on) wakes
    nothing and costs no turn; something new is a run, with what it printed as information. A check that fails waits longer.
  */
  async check(r: BotRoutine, now = this.now()) {
    if (r.when.kind !== "check" || this.busy.has(r.id)) return;
    this.busy.add(r.id);
    let fire: BotRoutine | undefined;
    try {
      // Its next time first, so a check that hangs or a crash doesn't run it again at once.
      this.store.putRoutine({ ...r, nextAt: nextAt(r.when, now, undefined, r.backoff), updatedAt: now });
      const project = r.projectId ? this.store.projects.find((p) => p.id === r.projectId) : undefined;
      const cwd = project && existsSync(project.path) ? project.path : botHome(this.store.home, r.botId);
      mkdirSync(cwd, { recursive: true });
      const [cmd, ...args] = r.when.command;
      const res = await this.ran(cmd, args, { cwd, env: this.env, timeout: this.checkMs, maxBuffer: 4 * 1024 * 1024, keep: this.keep(project?.path), own: botHome(this.store.home, r.botId) });
      const cur = this.store.botRoutines.find((x) => x.id === r.id);
      if (!cur || cur.when.kind !== "check") return;
      const at = this.now();
      // It failed with no internet here: that says nothing of what it looks at, so it isn't counted and looks again at its usual time.
      if (res.code !== 0 && this.runtime.net?.now) return void this.store.putRoutine({ ...cur, nextAt: nextAt(cur.when, at), updatedAt: at });
      if (res.code !== 0) {
        const backoff = Math.min((cur.backoff ?? cur.when.minutes) * 2, WAKE_CHECK_BACKOFF_MAX);
        this.store.putRoutine({ ...cur, checkedAt: at, backoff, nextAt: nextAt(cur.when, at, undefined, backoff), updatedAt: at });
        // Said once as it starts failing, not every time it fails again.
        if (cur.backoff === undefined) this.skip(cur, now, `Its check failed: ${clip((res.stderr || res.stdout).trim().split("\n")[0] || `exit ${res.code}`, 200)}. ${cantWrite(res) ? `${CANT_WRITE} ` : ""}It waits longer each time.`);
        return;
      }
      const out = clip(res.stdout.trim(), CHECK_SAID_MAX);
      // Its first look that worked, not its first look: one that failed noted nothing.
      const first = cur.baseline === true;
      const { backoff: _b, baseline: _f, ...rest } = cur;
      const watch = cur.when.once === true;
      const looks = (cur.looks ?? 0) + 1;
      const next = { ...rest, checkedAt: at, nextAt: watch ? at + watchWait(cur.when.minutes, looks) * 60_000 : nextAt(cur.when, at), ...(watch ? { looks } : {}), updatedAt: at };
      // A watch that ends at its first report ends without one after its days: it says so, rather than look for good.
      if (watch && saysNothing(out) && at - this.watchFrom(cur) > WATCH_DAYS * DAY_MS) {
        const { nextAt: _n, ...over } = next;
        this.store.putRoutine({ ...over, on: false });
        this.skip(cur, now, `Nothing came in ${WATCH_DAYS} days, so it stopped looking.`);
        return;
      }
      if (saysNothing(out)) {
        // Nothing is what stands for a run still to go, too.
        const { lastSaid: _l, untold, ...none } = next;
        this.store.putRoutine({ ...none, ...(untold ? { untold: {} } : {}) });
        return;
      }
      // A watch for one thing reports it whenever it is there, also at its first look.
      if ((first && !watch) || out === cur.lastSaid) {
        this.store.putRoutine({ ...next, lastSaid: out });
        return;
      }
      const today = new Date(at);
      today.setHours(0, 0, 0, 0);
      const woke = this.store.wakeRuns.filter((x) => x.routineId === r.id && x.dueAt >= today.getTime() && x.state !== "skipped").length;
      // What joins a run still to go is no wake more.
      if (woke >= WAKE_CHECKS_A_DAY && !this.openRun(r.id)) {
        // Not noted, so tomorrow's first look finds it and wakes the bot.
        const tomorrow = new Date(today);
        tomorrow.setDate(tomorrow.getDate() + 1);
        this.skip(this.store.putRoutine({ ...next, nextAt: tomorrow.getTime() }), at, `It woke ${WAKE_CHECKS_A_DAY} times today already, so it waits for tomorrow.`);
        return;
      }
      // Noted, so the same words don't start a second run while this one is to go; what it printed before stands by, should it not be told (over).
      fire = this.store.putRoutine({ ...next, lastSaid: out, untold: cur.untold ?? (cur.lastSaid === undefined ? {} : { before: cur.lastSaid }), ...(watch ? { nextAt: undefined } : {}) });
    } finally {
      this.busy.delete(r.id);
    }
    if (fire) await this.fire(fire, now, {});
  }

  /** A secret the person keeps in Vault or Settings, out of what a command printed or passed along: Liner Code hands it to the bot itself, and keeps it. Whole values, before anything is cut (vault-hide.ts text). */
  private hide = (s: string) => this.runtime.vault?.hider.text(s, true) ?? s;
  /** A check's command, run, with what it printed cleaned. */
  private ran: CheckRun = async (...a) => {
    const r = await this.run(...a);
    return { ...r, stdout: this.hide(r.stdout), stderr: this.hide(r.stderr) };
  };
  /** The folders a check may read and not write: the project's own, which work changes only through a copy, and Liner's (bot-watch.ts). */
  private keep(project: string | undefined) {
    return [...(project ? [project] : []), this.store.home];
  }
  /** When a watch last began looking: as it was added or last turned on. */
  private watchFrom(r: BotRoutine) {
    return r.watchFrom ?? r.createdAt;
  }

  /** Test now (bots.testCheck): the check once, as its routine would run it. Nothing is noted, counted or woken. */
  async test(p: { botId: string; command: string[]; projectId?: string }): Promise<CheckTest> {
    const b = this.bots.live(p.botId);
    const w = checkWhen({ kind: "check", command: p.command, minutes: 15 }, this.now());
    if (w.kind !== "check") throw new Error("That isn't a check.");
    const projectId = this.checkProject(p.projectId);
    const project = projectId ? this.store.projects.find((x) => x.id === projectId) : undefined;
    const cwd = project && existsSync(project.path) ? project.path : botHome(this.store.home, b.id);
    mkdirSync(cwd, { recursive: true });
    const [cmd, ...args] = w.command;
    const from = Date.now();
    const res = await this.ran(cmd, args, { cwd, env: this.env, timeout: this.checkMs, maxBuffer: 4 * 1024 * 1024, keep: this.keep(project?.path), own: botHome(this.store.home, b.id) });
    return testOf(res, (Date.now() - from) / 1000, saysNothing);
  }

  /**
    A routine for when the plan starts afresh: its time is the reset its tool names for the longest window. A reset it waited for
    that has come is a run; a tool that names none is asked again later, and nothing runs until it does. One that came while this
    computer was off is run when it is on again, however late, unless its routine skips what it missed.
  */
  private async reset(r: BotRoutine, now: number) {
    const came = r.armed === true;
    this.busy.add(r.id);
    try {
      const b = this.botOf(r);
      if (!b) return;
      const read = await this.read(providerOf(b.agent), true);
      const cur = this.store.botRoutines.find((x) => x.id === r.id);
      if (!cur || cur.when.kind !== "reset") return;
      const at = longWindow(windowsOf(read, b.agent))?.resetsAt;
      const { armed: _a, ...rest } = cur;
      const next = at !== undefined && at > now ? { ...rest, armed: true as const, nextAt: this.after(at, b.id, now) } : { ...rest, nextAt: now + UNKNOWN_RESET_MS };
      this.store.putRoutine({ ...next, updatedAt: now });
      // Still to come, then, as every time that can't be saved (advance).
      if (!this.saved()) return void this.store.putRoutine(cur);
    } finally {
      this.busy.delete(r.id);
    }
    if (!came) return;
    const due = r.nextAt ?? now;
    if (r.missed === "skip" && now - due > WAKE_LATE_MS) this.skip(r, due, "Missed 1 run while this computer was off or asleep.");
    else await this.fire(this.store.botRoutines.find((x) => x.id === r.id) ?? r, due, {});
  }

  /** Whether a run in the bot's own chat waits out a plan's limit: its cut turn goes on as that run. */
  waitsIn(botId: string) {
    return this.store.wakeRuns.some((x) => x.botId === botId && x.state === "waiting" && x.turn !== undefined);
  }
  /** Whether a run whose turn ran out of plan goes again as that run (settle), so nothing else carries that turn on: asked before its end is seen to as well as after. */
  goesAgain(chatId: string, turn: number) {
    // The turn that carries a run on after a restart is that run's too, before it has ended (adopt).
    const a = this.adopted.get(chatId);
    const run = this.store.wakeRuns.find((x) => x.threadId === chatId && (x.turn === turn || (a?.turn === turn && a.runId === x.id)));
    if (run?.state !== "running") return run?.state === "waiting" || run?.state === "due";
    const r = run.routineId ? this.store.botRoutines.find((x) => x.id === run.routineId) : undefined;
    return !(r && (r.atLimit === "skip" || !r.on)) && !waitedOut(run.waited, this.now());
  }
  /** The bot changed the plan it runs on (bot-backup.ts): runs that waited for the other one's reset are due now. */
  goNow(botId: string) {
    const now = this.now();
    for (const r of this.store.botRoutines.filter((x) => x.botId === botId && x.waiting)) {
      const { waiting: _w, ...rest } = r;
      this.store.putRoutine({ ...rest, updatedAt: now });
    }
    for (const run of this.store.wakeRuns.filter((x) => x.botId === botId && x.state === "waiting")) this.dueAgain(run);
  }

  /* The gate: a due run's turn. */

  /** The run a bot chat's running turn is for, if it woke by itself. */
  liveFor(chatId: string): Live | undefined {
    const id = this.liveChat.get(chatId);
    return id ? this.live.get(id) : undefined;
  }

  /**
    The bot's oldest due run, given one turn in its own chat (bots.ts deliver, after what came back there and before group work).
    False when there is none or the chat can't take a turn now (the runtime says: the person's turn, a question, a queue).
    A routine's run may have waited long for the bot, so what held when it came due is looked at again as its turn would begin:
    its routine still on and not stopped (unless the person asked for this run), its caps, and the plan's line (from a reading as
    fresh as the pacing allows). WAKES_AT_ONCE bots at a time, more on a light tool (hasPlace): the rest stay due, and go as those end (ended).
  */
  give(b: Bot): boolean {
    const runs = this.store.wakeRuns.filter((x) => x.botId === b.id && x.state === "due").sort((x, y) => x.dueAt - y.dueAt);
    const now = this.now();
    for (const run of runs) {
      const r = run.routineId ? this.store.botRoutines.find((x) => x.id === run.routineId) : undefined;
      const w = run.waitId ? this.store.botWaits.find((x) => x.id === run.waitId) : undefined;
      if (run.routineId && !r) {
        this.putRun({ ...run, state: "skipped", note: "Its routine was removed.", endedAt: now });
        continue;
      }
      if (r?.stopped && !run.asked) {
        this.putRun({ ...run, state: "skipped", note: r.stopped.by === "cap" ? r.stopped.why : "Its routine was stopped.", endedAt: now });
        continue;
      }
      if (r && !r.on && !run.asked) {
        this.putRun({ ...run, state: "skipped", note: "Its routine was turned off.", endedAt: now });
        continue;
      }
      if (run.waitId && !w) {
        this.store.putRun({ ...run, state: "skipped", note: "Its wait is gone.", endedAt: now });
        continue;
      }
      const cap = r && this.capped(r, b);
      if (r && cap) {
        this.stopAtCap(r, b, cap, run.asked);
        this.putRun({ ...run, state: "skipped", note: cap, endedAt: now });
        continue;
      }
      if (r) {
        const provider = providerOf(agentNow(b));
        // A reading too old to go on: one is read (paced), and the bot's gate is asked again once it is in. The gate is held
        // meanwhile (true), so its group work doesn't go before the wake.
        if (this.stale(provider)) {
          void this.read(provider).then(() => this.bots.deliver(b.id));
          return true;
        }
        const full = this.fullOf(b, this.readings.get(provider)?.r, {});
        // Its backup takes it from here: the gate is asked again on that plan.
        if (full && this.bots.backup.look(b.id)) return true;
        if (full) {
          if (r.atLimit === "skip" || !r.on) this.putRun({ ...run, state: "skipped", note: skipNote(b, full), endedAt: now });
          else if (waitedOut(run.waited, now)) this.putRun({ ...run, state: "skipped", note: notesOf(b).gaveUp, endedAt: now });
          else {
            this.store.putRun({ ...run, state: "waiting", note: waitNote(b, full) });
            this.store.putRoutine({ ...r, waiting: { until: this.after(full.resetsAt, b.id, now), ...nextWait(run, now) }, updatedAt: now });
          }
          continue;
        }
      }
      const chat = this.store.threads.find((t) => t.id === b.threadId);
      if (!chat) return false;
      // Its chat ran out of plan meanwhile: free again once the reset passed, else the run waits for it as its routine says.
      if (chat.status === "limited" && !this.runtime.clearLimit?.(chat.id, now)) {
        if (r && (r.atLimit === "skip" || !r.on)) this.putRun({ ...run, state: "skipped", note: notesOf(b).out, endedAt: now });
        else if (r && waitedOut(run.waited, now)) this.putRun({ ...run, state: "skipped", note: notesOf(b).gaveUp, endedAt: now });
        else {
          this.store.putRun({ ...run, state: "waiting", note: notesOf(b).waits });
          if (r) this.store.putRoutine({ ...r, waiting: { until: this.after(chat.limit?.until, b.id, now), ...nextWait(run, now) }, updatedAt: now });
        }
        return false;
      }
      if (!this.hasPlace(chat.id)) return false;
      const resumed = run.turn !== undefined;
      const prompt = r ? routinePrompt(r, { said: r.when.kind === "check" ? r.lastSaid : undefined, joined: run.joined, resumed }) : waitPrompt(w!, { resumed });
      const why = r ? ("routine" as const) : ("wait" as const);
      const mark = { runId: run.id, ...(r ? { routineId: r.id } : {}), ...(w ? { waitId: w.id } : {}) };
      const went = this.runtime.wakeBot(b.threadId, {
        prompt,
        from: { kind: "wake", botId: b.id, why, ...mark },
        woke: mark,
        begins: () => this.began(b, run.id),
        ended: (end) => this.ended(run.id, end),
      });
      // One that never began after all keeps no place.
      if (!went) this.unlive(run.id);
      return went;
    }
    return false;
  }

  /**
    Whether one more bot may take a turn of a wake: WAKES_AT_ONCE of them on any tool, as ever. Past that only one on a light tool, by what
    the free memory holds beside those and the workers of teams, and those on light tools take no place of the others'. Where the memory
    isn't known, or is too old to go by, it is read and the due runs are looked at again.
  */
  private hasPlace(chatId: string): boolean {
    if (this.live.size < WAKES_AT_ONCE) return true;
    const family = this.runtime.lightOf?.(chatId);
    const light = [...this.live.values()].flatMap((l) => (l.light ? [{ family: l.light, reads: true, since: l.since }] : []));
    if (!family) return this.live.size - light.length < WAKES_AT_ONCE;
    const now = performance.now();
    if (!this.memory || now - this.memory.at > MEMORY_FOR_MS) return (this.lookAtMemory(), false);
    // A bot's chat has no commands, so it is counted as a worker that only reads.
    return swarmFits({ totalBytes: this.memory.total, freeBytes: this.memory.free, running: [...light, ...(this.runtime.workersTaking?.() ?? [])], next: { family, reads: true }, now }) > 0;
  }

  /** Reads the memory, once however many ask. One that can't be read has no room: the bots then go WAKES_AT_ONCE at a time, and it is asked again. */
  private lookAtMemory() {
    if (this.looking || !this.runtime.memoryNow) return;
    this.looking = true;
    void this.runtime
      .memoryNow()
      .catch(() => ({ free: 0, total: 0 }))
      .then((m) => {
        this.looking = false;
        this.memory = { at: performance.now(), ...m };
        this.giveDue();
      });
  }

  /** Gives the bots whose runs are due a turn, the oldest first, as far as there is a place. */
  private giveDue(not?: string) {
    if (this.bots.pause.on) return;
    for (const x of this.store.wakeRuns.filter((x) => x.state === "due" && x.botId !== not).sort((x, y) => x.dueAt - y.dueAt)) {
      const chat = this.store.bots.find((b) => b.id === x.botId)?.threadId;
      if (chat && this.hasPlace(chat)) this.bots.deliver(x.botId);
    }
  }

  /** As a run's turn begins: running, watched for its edges and its size. */
  private began(b: Bot, runId: string) {
    const chat = this.store.thread(b.threadId);
    const run = this.store.wakeRuns.find((x) => x.id === runId)!;
    const r = run.routineId ? this.store.botRoutines.find((x) => x.id === run.routineId) : undefined;
    const live: Live = { runId, botId: b.id, chat: chat.id, before: wakeTokens(chat.usage), work: 0, limit: r ? this.sizeLimit(r) : undefined, light: this.runtime.lightOf?.(chat.id), since: performance.now(), read: !chat.unread, resumed: run.turn !== undefined };
    this.live.set(runId, live);
    if (r) this.bots.asks.runBegins(b.id);
    this.liveChat.set(chat.id, runId);
    this.store.putRun({ ...run, state: "running", at: this.now(), threadId: chat.id, turn: chat.turns + 1, note: undefined });
    live.edges = watchTurn({ on: (fn) => this.store.on(fn), stop: (id) => this.runtime.stop(id, "other", { queue: "goes" }), threadId: chat.id, maxMs: WAKE_TURN_MS, quietMs: WAKE_QUIET_MS });
    // The size stop, as usage comes in during the turn (a tool that only reports at the end is judged at the end instead).
    if (live.limit !== undefined) {
      const limit = live.limit;
      live.off = this.store.on((e) => {
        if (e.type !== "thread" || e.thread.id !== chat.id || live.sizeCut || this.liveChat.get(chat.id) !== runId) return;
        if (wakeTokens(e.thread.usage) - live.before <= limit) return;
        live.sizeCut = `It passed ${WAKE_SIZE_TIMES} times its usual size and was stopped.`;
        this.runtime.stop(chat.id, "other", { queue: "goes" });
      });
    }
  }

  /** A run's turn is over: nothing watches it any more. */
  private unlive(runId: string): Live | undefined {
    const live = this.live.get(runId);
    this.live.delete(runId);
    if (live && this.liveChat.get(live.chat) === runId) this.liveChat.delete(live.chat);
    live?.edges?.done();
    live?.off?.();
    return live;
  }

  /** The most a routine's run may use before it is stopped: WAKE_SIZE_TIMES its middle size once it has three runs, never under the floor. */
  private sizeLimit(r: BotRoutine): number | undefined {
    if (r.sizes.length < 3) return undefined;
    const v = [...r.sizes].sort((a, b) => a - b);
    const mid = v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
    return Math.max(WAKE_SIZE_TIMES * mid, WAKE_SIZE_FLOOR);
  }

  /**
    A run's turn ended: how it went (quiet, posted, failed, stopped, or waiting out a limit), its tokens counted against its
    routine and its bot, its routine's failures and size, and one notification for a post.
  */
  private ended(runId: string, end: { turn: number; status: string } | null) {
    const live = this.unlive(runId);
    const run = this.store.wakeRuns.find((x) => x.id === runId);
    if (!run) return;
    const chat = this.store.threads.find((t) => t.id === run.threadId);
    const tokens = chat && live ? Math.max(0, wakeTokens(chat.usage) - live.before) : 0;
    this.settle(run, end, { tokens, quiet: live?.quiet, failed: live?.failed, cut: live?.sizeCut ?? live?.edges?.cut, sized: Boolean(live?.sizeCut), read: live?.read, resumed: live?.resumed });
    const b = this.store.bots.find((x) => x.id === run.botId);
    // The bot moved to its backup as this turn ran out, before its end was seen to: the run goes on there now, not at the reset.
    if (b && end?.status === "limited" && chat && this.store.threads.find((t) => t.id === chat.id)?.status !== "limited") this.goNow(b.id);
    if (b) this.bots.deliver(b.id);
    // Its place is free: the next bots whose wakes waited for one, the oldest first.
    this.giveDue(run.botId);
  }

  /**
    How a run's turn went, written on the run, its routine and its bot. Shared by a turn that ended and a restart's carry-on. `read`:
    the person had read the chat as it began. `resumed`: it went on with a turn that was cut.
  */
  private settle(run: WakeRun, end: { turn: number; status: string } | null, o: { tokens: number; quiet?: boolean; failed?: string; cut?: string; sized?: boolean; read?: boolean; resumed?: boolean }) {
    const now = this.now();
    const r = run.routineId ? this.store.botRoutines.find((x) => x.id === run.routineId) : undefined;
    const w = run.waitId ? this.store.botWaits.find((x) => x.id === run.waitId) : undefined;
    const b = this.store.bots.find((x) => x.id === run.botId);
    const chat = run.threadId ? this.store.threads.find((t) => t.id === run.threadId) : undefined;
    const items = chat && end ? this.store.timeline(chat.id).filter((x) => x.turn === end.turn) : [];
    // The internet went in the middle of it: due again, and given as the line is back (offline.ts) with its own words, mark and
    // caps, unless Settings says cut work stays where it stopped. Neither is a failure of its routine.
    const line = Boolean(chat && end?.status === "error" && !o.failed && !o.cut && this.runtime.waitsForLine?.(chat.id));
    // Its model's service was busy or out of reach: no fault of what the run was to do. Before it did anything it goes again soon, a few times.
    const away = Boolean(!line && end?.status === "error" && !o.failed && !o.cut && chat?.problem && BUSY.has(chat.problem.kind));
    const again = away && (!r || r.on) && !items.some((x) => x.kind === "tool" || (x.kind === "text" && x.text.trim())) ? BUSY_AGAIN_MS[run.busy ?? 0] : undefined;
    let state: WakeRun["state"];
    let note: string | undefined;
    // Cut by Pause all: due again, and it goes on with Resume.
    if (chat && this.bots.pause.cuts(chat.id) && !o.cut && end?.status === "stopped") [state, note] = ["due", "Held while all bots are paused."];
    else if (line) [state, note] = this.store.settings.continueAfterRestart === false ? ["stopped", "Cut as the internet went, and not carried on."] : ["due", "Waits for the internet."];
    else if (!end) [state, note] = ["stopped", "It didn't start."];
    else if (o.cut) [state, note] = ["stopped", Cap(o.cut)];
    else if (end.status === "limited") {
      // Nothing would end the wait of a routine that is off: the person turned it off meanwhile, or asked for this one run.
      if (r && (r.atLimit === "skip" || !r.on)) [state, note] = ["skipped", notesOf(b).skipped];
      else if (waitedOut(run.waited, now)) [state, note] = ["skipped", notesOf(b).gaveUp];
      else [state, note] = ["waiting", notesOf(b).goesOn];
    } else if (again !== undefined) [state, note] = ["waiting", `Its model's service was busy, so it tries again in ${again / 60_000} minutes.`];
    else if (o.failed || end.status === "error") {
      state = "failed";
      // Set by itself, not in a pair: so the words of it are found for the window's language (ui/lang/collect.ts).
      note = o.failed ?? (chat?.problem?.message ? `Its turn failed: ${clip(chat.problem.message, 200)}` : "Its turn failed.");
    } else if (end.status === "stopped") [state, note] = ["stopped", "It was stopped."];
    // A card about an app that waits for the person shows, whatever the bot said of the turn: hidden, nobody would ever answer it.
    else if (!Apps.waitsIn(items) && (o.quiet || !items.some((x) => (x.kind === "text" && x.text.trim()) || x.kind === "tool"))) state = "quiet";
    else state = "posted";
    // A quiet run's turn is kept, but not shown: its mark says so.
    if (state === "quiet" && chat) {
      const mark = items.find((x): x is Extract<Item, { kind: "turn" }> => x.kind === "turn");
      if (mark) this.store.putItem(chat.id, { ...mark, wake: { ...(mark.wake ?? { runId: run.id, ...(r ? { routineId: r.id } : {}), ...(w ? { waitId: w.id } : {}) }), quiet: true } });
      // Nor is it news: a chat the person had read stays read, unless the turn left something there all the same (work, a question, a card).
      if (o.read && end?.status !== "waiting" && items.every((x) => QUIET_OWN.has(x.kind) || (x.kind === "user" && x.from?.kind === "wake")) && this.store.thread(chat.id).unread) this.store.patchThread(chat.id, { unread: undefined });
    }
    // Tokens: the run's, its routine's week and sizes, its bot's week.
    const from = weekFrom(now);
    if (b && o.tokens) this.store.putBot({ ...this.store.bot(b.id), wakeWeek: { from, tokens: this.spent(b) + o.tokens } });
    // One that did nothing yet is given whole the next time, not told to pick up where it left off.
    const off = again === undefined ? {} : { busy: (run.busy ?? 0) + 1, goAt: now + again, turn: o.resumed ? run.turn : undefined };
    const ran = this.store.putRun({ ...run, state, ...(note ? { note } : { note: undefined }), ...off, tokens: (run.tokens ?? 0) + o.tokens, ...(state === "waiting" || state === "due" ? {} : { endedAt: now }) });
    if (r) {
      let next: BotRoutine = { ...r, week: { from, tokens: (sameWeek(r.week.from, from) ? r.week.tokens : 0) + o.tokens }, updatedAt: now };
      // Sized at the end too, for a tool that only says what a turn used once it has ended.
      const limit = this.sizeLimit(r);
      if (o.sized || (limit !== undefined && o.tokens > limit)) {
        next = { ...next, on: false, stopped: { by: "size", why: `A run used ${tokensWords(o.tokens)} tokens, ${WAKE_SIZE_TIMES} times its usual size, so it stopped. Turn it on again to start it afresh.`, at: now } };
        if (!o.sized) this.store.putRun({ ...ran, note: `It was ${WAKE_SIZE_TIMES} times its usual size, so its routine stopped.` });
      }
      // A try its model's service cut short says nothing of the usual size: a few of those, and a usual run would look too big.
      if (o.tokens && state !== "stopped" && state !== "due" && !away) next.sizes = [...r.sizes, o.tokens].slice(-SIZES_KEPT);
      if (state === "failed") {
        const failures = [...r.failures, note!].slice(-WAKE_FAILS_MAX);
        next.failures = failures;
        // A service that is down for some hours doesn't turn off what rests on it. One out of reach for a day may be set up wrong, and says so.
        // One that is off has nothing to stop: the person tries it with Run now.
        if (r.on && !b?.keepFailing && failures.length >= WAKE_FAILS_MAX && failures.every((f) => f === failures[0]) && (!away || now - this.failedSince(r.id, now) >= DAY_MS)) {
          // Its sign-in was refused each time: that is put right in the tool, and then it goes on by itself (signedInAgain).
          const signIn = Boolean(b && chat && !o.failed && chat.problem?.kind === "auth");
          next = { ...next, on: false, stopped: { by: "failures", why: note!, at: now, ...(signIn ? { signIn: this.bots.main.signedOut(chat!.agent) ? ("out" as const) : ("refused" as const) } : {}) } };
          if (signIn) {
            this.refusedAt.set(r.id, this.bots.main.standing(chat!.agent).own);
            // The last look may have read signed in: a new one says how it stands.
            void this.runtime.lookAgain?.().catch(() => {});
          }
          if (chat) this.store.putItem(chat.id, { kind: "notice", id: uid("it"), turn: chat.turns, at: now, text: signIn ? `“${r.title}” stopped after ${WAKE_FAILS_MAX} runs failed the same way: ${note}. It turns on again once you've signed in.` : `“${r.title}” stopped after ${WAKE_FAILS_MAX} runs failed the same way: ${note}. Turning it on again starts it afresh.` });
          if (b && chat) this.store.emit({ type: "notify", threadId: chat.id, kind: "error", title: `${b.name}'s routine stopped`, body: `${r.title}: ${note}` });
        }
      } else if (state === "posted" || state === "quiet") next.failures = [];
      // One more post of its own the person hasn't opened yet; whether that is too many is asked as it would run next (unopened).
      if (state === "posted") next.unread = (r.unread ?? 0) + 1;
      if (again !== undefined) next.waiting = { until: now + again, tries: 1, since: now };
      else if (state === "waiting") next.waiting = { until: this.after(chat?.limit?.until ?? this.runtime.limitedTill?.(limitKey(b ? agentNow(b) : "")), run.botId, now), ...nextWait(run, now) };
      this.store.putRoutine(next);
      if (!OPEN.has(state)) this.over(ran, state === "stopped" && end?.status === "stopped" && !o.cut);
    }
    // What has no next time (a wait, a `once`) and got nowhere is told once: nothing comes after it. A routine that stopped has said so.
    const after = r && this.store.botRoutines.find((x) => x.id === r.id);
    const last = r ? r.on && after?.on === false && !after.stopped : Boolean(w);
    if (last && b && chat && (state === "failed" || (state === "stopped" && o.cut))) this.store.emit({ type: "notify", threadId: chat.id, kind: "error", title: `${b.name} couldn't do it`, body: `${r?.title ?? `The wait for ${w!.for}`}: ${note}` });
    // A post is told once; a question it left the person is told by the runtime already.
    if (state === "posted" && b && chat && end?.status !== "waiting") this.store.emit({ type: "notify", threadId: chat.id, kind: "done", title: b.name, body: r?.title ?? (w ? `The wait for ${w.for}` : "Woke by itself") });
  }

  /** How each such routine's model stood as it stopped, only ever compared. It can hold a key, so it is never saved: after a restart the other two signs do. */
  private refusedAt = new Map<string, string>();
  /**
    Routines that stopped as their tool refused the sign-in, looked at again: after a look at the tools, a key added or changed, or a
    turn that went well (`worked`: the model it ran on, and when it began). One goes on once its tool, seen signed out since, is signed in; once its bot's
    model, key or sign-in is another; or once a turn on that tool worked, as a tool can call a refused sign-in signed in all along.
    It starts afresh at its next time: what it missed meanwhile isn't made up for.
  */
  signedInAgain(worked?: { agent: string; at: number }) {
    for (const r of [...this.store.botRoutines]) {
      const how = r.stopped?.signIn;
      const b = how && this.botOf(r);
      if (!how || !b) continue;
      const agent = agentNow(b);
      if (this.bots.main.signedOut(agent)) {
        if (how !== "out") this.store.putRoutine({ ...r, stopped: { ...r.stopped!, signIn: "out" } });
        continue;
      }
      const was = this.refusedAt.get(r.id);
      const moved = was !== undefined && was !== this.bots.main.standing(agent).own;
      if (!this.bots.main.ready(agent) || !(how === "out" || moved || (worked !== undefined && worked.at > r.stopped!.at && providerOf(worked.agent) === providerOf(agent)))) continue;
      this.refusedAt.delete(r.id);
      try {
        this.updateRoutine({ id: r.id, on: true });
      } catch {
        // Its last day passed meanwhile, or its project is gone: it stays off, and its row says why it stopped.
        const { signIn: _s, ...stopped } = r.stopped!;
        this.store.putRoutine({ ...r, stopped });
        continue;
      }
      const chat = this.store.threads.find((t) => t.id === b.threadId);
      if (chat) this.store.putItem(chat.id, { kind: "notice", id: uid("it"), turn: chat.turns, at: this.now(), text: `“${r.title}” is on again, now that you're signed in.` });
    }
  }

  /**
    A run a restart cut, whose chat carries on (now, or once the bot is free): marked from the turn after its cut one as that turn
    ends, before anything after it (the person's queued message) adds to the chat's tokens.
  */
  private adopt(chat: Thread, run: WakeRun, why = "Cut by a restart.") {
    // The turn that carries it on: the one going now, else the chat's next. Not the one after the run's own, which a second
    // restart had cut as well, so the run was marked stopped though it went on and said its words.
    const last = this.store.timeline(chat.id).findLast((x): x is Extract<Item, { kind: "turn" }> => x.kind === "turn");
    const turn = last?.status === "running" ? last.turn : Math.max(run.turn ?? 0, chat.turns) + 1;
    const off = this.store.on((e) => {
      if (e.type === "item" && e.threadId === chat.id && e.item.kind === "turn" && e.item.turn === turn && e.item.status !== "running") queueMicrotask(() => this.settleAdopted(this.now(), chat.id));
    });
    this.adopted.set(chat.id, { runId: run.id, before: wakeTokens(chat.usage), turn, off, why });
  }

  /** A bot chat's hold ended (bots.ts idle): a run a restart cut, carried on there, is marked from that turn. */
  idle(threadId: string) {
    this.settleAdopted(this.now(), threadId);
  }
  private settleAdopted(now: number, only?: string) {
    for (const [chatId, a] of [...this.adopted]) {
      if (only && chatId !== only) continue;
      const done = () => (a.off(), this.adopted.delete(chatId));
      const run = this.store.wakeRuns.find((x) => x.id === a.runId);
      if (!run || run.state !== "running") {
        done();
        continue;
      }
      const chat = this.store.threads.find((t) => t.id === chatId);
      const of = chat ? this.store.timeline(chatId).filter((x) => x.turn === a.turn) : [];
      const mark = of.find((x): x is Extract<Item, { kind: "turn" }> => x.kind === "turn");
      if (chat && mark) {
        if (mark.status === "running" && of[0] === mark) continue;
        // Out of plan, its mark says no more than that it ended: seen to once the chat says so too, with when its plan is back.
        const out = of.some((x) => x.kind === "limit");
        if (out && this.runtime.isRunning(chatId)) continue;
        done();
        // Liner's carry-on shows no message in a bot's chat, so its mark comes first; a turn the person's message started has
        // their message first, and is theirs: the run was cut by the restart, and none of that turn goes on its routine.
        if (of[0] !== mark) this.putRun({ ...run, state: "stopped", note: a.why, endedAt: now });
        // It is that turn's now, so one that waits out a limit goes again as this run and isn't carried on beside it (goesAgain).
        else this.settle({ ...run, turn: a.turn }, { turn: a.turn, status: out ? "limited" : mark.status }, { tokens: Math.max(0, wakeTokens(chat.usage) - a.before), resumed: true });
        continue;
      }
      if (chat && (this.runtime.isRunning(chatId) || this.bots.carriesLater(chatId) || this.runtime.waitsForLine?.(chatId))) continue;
      // Not carried on after all (its cut turn is still the last): cut by the restart.
      done();
      this.putRun({ ...run, state: "stopped", note: a.why, endedAt: now });
    }
  }

  /* Waits. */

  /** Ends a wait: its key and script go, so its command wakes nothing; one that ran out says so quietly in the chat. */
  private closeWait(w: BotWait, state: "woken" | "expired" | "dropped", said?: string) {
    const now = this.now();
    for (const f of [`${w.id}.key`, `${w.id}.sh`, `${w.id}.said`]) rmSync(join(this.dir, f), { force: true });
    const put = this.store.putWait({ ...w, state, ...(state === "woken" ? { wokenAt: now, ...(said ? { said } : {}) } : {}) });
    if (state === "expired") {
      const b = this.store.bots.find((x) => x.id === w.botId);
      const chat = b && this.store.threads.find((t) => t.id === b.threadId);
      if (chat) this.store.putItem(chat.id, { kind: "notice", id: uid("it"), turn: chat.turns, at: now, text: `The wait for ${w.for} ran out, so its command wakes nothing now.` });
    }
    return put;
  }

  /**
    Whether a post to /wake/<id> may wake its wait (server.ts), before its body is read: 200, or 404 (no such wait, or it ended),
    401 (not its key), 429 (the bot's waits woke it WAKE_WAITS_AN_HOUR times in the last hour).
  */
  knows(id: string, key: string): number {
    const w = this.store.botWaits.find((x) => x.id === id);
    if (!w || w.state !== "waiting") return 404;
    let want = "";
    try {
      want = readFileSync(join(this.dir, `${w.id}.key`), "utf8").replace(new RegExp(`^${WAKE_HEADER}:`, "i"), "").trim();
    } catch {
      return 404;
    }
    const got = Buffer.from(key.trim());
    const ok = Buffer.from(want);
    if (!want || got.length !== ok.length || !timingSafeEqual(got, ok)) return 401;
    // A bot that moved away wakes nothing here: it lives on the other computer now.
    if (this.store.bots.find((b) => b.id === w.botId)?.lives) return 404;
    return this.tooMany(w) ? 429 : 200;
  }
  /** Whether the wait's bot woke WAKE_WAITS_AN_HOUR times from its waits in the last hour. */
  private tooMany(w: BotWait) {
    const hour = this.now() - 3_600_000;
    return this.store.botWaits.filter((x) => x.botId === w.botId && x.wokenAt !== undefined && x.wokenAt > hour).length >= WAKE_WAITS_AN_HOUR;
  }

  /** A wait's command posted (its key checked by knows): the wait ends as woken and a run comes due, with what the command said. */
  woke(id: string, said: string): number {
    const w = this.store.botWaits.find((x) => x.id === id);
    if (!w || w.state !== "waiting" || this.store.bots.find((b) => b.id === w.botId)?.lives) return 404;
    const text = clip(this.hide(said).trim(), WAIT_SAID_MAX);
    this.closeWait(w, "woken", text || undefined);
    this.store.putRun({ id: uid("wr"), botId: w.botId, waitId: w.id, dueAt: this.now(), state: "due" });
    this.bots.deliver(w.botId);
    return 200;
  }
  /** Waits whose command ran while nothing here listened (waitScript): what it was given was kept beside its key, and wakes the bot now. */
  private saidMeanwhile() {
    for (const w of this.store.botWaits.filter((x) => x.state === "waiting" && existsSync(join(this.dir, `${x.id}.said`)))) {
      if (this.tooMany(w)) continue;
      let said = "";
      try {
        said = readFileSync(join(this.dir, `${w.id}.said`), "utf8");
      } catch {
        // Its words can't be read, but its command ran, which is what the bot waits for.
      }
      this.woke(w.id, said);
    }
  }
  /** What a wait's command left here for a wait that has ended since goes: nothing would read it. */
  private tidySaid() {
    let there: string[] = [];
    try {
      there = readdirSync(this.dir);
    } catch {
      // No wait was ever made here.
    }
    for (const f of there) {
      const id = /^(.+)\.(?:said|new)$/.exec(f)?.[1];
      if (id !== undefined && !this.store.botWaits.some((w) => w.id === id && w.state === "waiting")) rmSync(join(this.dir, f), { force: true });
    }
  }

  /** bot_wait: a wait, its key (0600) and its script (0700) in the wakes folder, and a row in the chat with the command. */
  private makeWait(b: Bot, chat: Thread, args: Record<string, unknown>): McpResult {
    const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });
    const what = String(args.for ?? "").replace(/\s+/g, " ").trim();
    const request = String(args.request ?? "").trim();
    const days = args.days === undefined || args.days === null ? 7 : Number(args.days);
    if (!what || what.length > 200) return fail("for says what you wait for, in a few words (200 characters at most).");
    if (!request || request.length > 4000) return fail("request says what you will do then, in up to 4,000 characters.");
    if (!Number.isInteger(days) || days < 1 || days > WAKE_WAIT_DAYS) return fail(`days is a whole number from 1 to ${WAKE_WAIT_DAYS}.`);
    const now = this.now();
    const id = uid("w");
    const key = randomBytes(32).toString("hex");
    this.ensureDir();
    const keyFile = join(this.dir, `${id}.key`);
    const script = join(this.dir, `${id}.sh`);
    writeFileSync(keyFile, `${WAKE_HEADER}: ${key}\n`, { mode: 0o600 });
    chmodSync(keyFile, 0o600);
    writeFileSync(script, waitScript(id, b.name, what), { mode: 0o700 });
    chmodSync(script, 0o700);
    const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
    const command = `sh ${q(script)} "done"`;
    const w = this.store.putWait({ id, botId: b.id, for: what, request, command, state: "waiting", until: now + days * DAY_MS, createdAt: now });
    this.store.putItem(chat.id, { kind: "botwait", id: `wait_${w.id}`, turn: chat.turns, at: now, waitId: w.id });
    return { content: [{ type: "text", text: `Set: the person sees it as a row in this chat. Give them this command to put after what they wait for (the word in quotes is what it passes along, and they may change it): ${command}\nIt wakes you once, within ${days} day${days === 1 ? "" : "s"}. Say so in a sentence and end your turn.` }] };
  }

  /* The bot's tools (bot-wake-tools.ts), from its own chat (bots.ts call). */

  async call(chat: Thread, b: Bot, tool: string, args: Record<string, unknown>): Promise<McpResult> {
    const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
    const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });
    if (tool === "wake_quiet" || tool === "wake_failed") {
      const live = this.liveFor(chat.id);
      if (!live) return fail(ONLY_IN_A_WAKE);
      if (tool === "wake_quiet") {
        live.quiet = true;
        // One word, not none: OpenCode asks a model that ends on silence twice more for its answer, and Claude Code once.
        return text("Noted: nothing of this turn shows in your chat. End your turn now, with the one word ok.");
      }
      const reason = this.hide(String(args.reason ?? "")).replace(/\s+/g, " ").trim();
      if (!reason || reason.length > 300) return fail("reason says why, in a few words (300 characters at most).");
      live.failed = reason;
      return text("Noted: the routine's row says why. End your turn now.");
    }
    if (tool === "bot_wait") return this.makeWait(b, chat, args);
    if (tool === "bot_routine") {
      const had = this.named(b, args.change);
      // Named alone, it is read, not changed: the person writes "change this one", and the bot asks them what is to differ.
      if (had && !["title", "what", "when", "project", "at_limit", "if_missed", "week_tokens"].some((k) => args[k] !== undefined && args[k] !== "")) return text(routineNow({ ...had, on: had.on && !had.stopped }, this.bots.projects(b).find((p) => p.id === had.projectId)?.name));
      const draft = this.draftOf(b, args, had);
      this.store.putItem(chat.id, { kind: "routineoffer", id: uid("it"), turn: chat.turns, at: this.now(), draft, state: "asking" });
      return text(OFFER_SHOWN);
    }
    return fail(`There's no bot tool called ${tool}.`);
  }

  /** The routine of its own a bot names in `change`: by its title as the person sees it, or its id. */
  private named(b: Bot, change: unknown): BotRoutine | undefined {
    const asked = String(change ?? "").replace(/\s+/g, " ").trim();
    if (!asked) return undefined;
    const mine = this.store.botRoutines.filter((x) => x.botId === b.id);
    const same = mine.filter((x) => x.id === asked || x.title.toLowerCase() === asked.toLowerCase());
    if (same.length === 1) return same[0];
    if (same.length) throw new Error(`You have ${same.length} routines called “${clip(asked, 80)}”. Give the id of the one the person means as change: ${same.map((x) => `${x.id} (${whenWords(x.when)})`).join(", ")}.`);
    throw new Error(mine.length ? `You have no routine called “${clip(asked, 80)}”. Yours are: ${mine.map((x) => `“${x.title}”`).join(", ")}.` : "You have no routines yet, so there is none to change. Offer a new one, without change.");
  }

  /** When a bot offers it for, in its own words' shape: an event by name becomes the check behind it. */
  private whenOf(b: Bot, given: unknown): WakeWhen {
    const raw = (given ?? {}) as Record<string, unknown>;
    if (raw.kind !== "event") return this.resets(b, checkWhen({ ...raw, ...(raw.kind === "once" ? { at: raw.once_at ?? raw.at } : {}) }, this.now()));
    if (raw.event === "merged") {
      const n = Number(raw.pr);
      if (!Number.isInteger(n) || n < 1) throw new Error("For merged, pr is the pull request's number.");
      return checkWhen({ kind: "check", command: mergeCommand(n), minutes: raw.minutes, once: true, until: raw.until }, this.now());
    }
    if (raw.event !== "build" && raw.event !== "pr") throw new Error("event is build (a build fails), pr (a pull request opens) or merged (one merges or closes).");
    return checkWhen({ kind: "check", command: EVENT_COMMANDS[raw.event], minutes: raw.minutes, until: raw.until }, this.now());
  }

  /** A routine as the bot offers it (bot_routine), checked as the person's own would be. `had`: the one it changes, whose rest stays as it is. */
  private draftOf(b: Bot, args: Record<string, unknown>, had?: BotRoutine): RoutineDraft {
    const title = String(args.title || had?.title || "").replace(/\s+/g, " ").trim();
    const what = String(args.what || had?.what || "").trim();
    if (!title || title.length > 80) throw new Error("title names the routine in a few words (80 characters at most).");
    if (!what || what.length > 4000) throw new Error("what says what you do each time, in up to 4,000 characters.");
    const twin = title !== had?.title && this.store.botRoutines.find((x) => x.botId === b.id && x.id !== had?.id && x.title.toLowerCase() === title.toLowerCase());
    if (twin) throw new Error(`You have a routine called “${twin.title}” already. To change that one, name it in change; for another one, give it another title.`);
    let when = had && !args.when ? had.when : this.whenOf(b, args.when);
    // The person's own zone stays on a time that only moves. Checked with it, the same time reads the same as the one it has.
    if (had && zoneless(when) && "zone" in had.when && had.when.zone) when = checkWhen({ ...when, zone: had.when.zone }, this.now());
    const asked = String(args.project ?? "").trim();
    const mine = this.bots.projects(b);
    const project = asked ? (mine.find((p) => p.id === asked) ?? mine.find((p) => p.name.toLowerCase() === asked.toLowerCase())) : undefined;
    const none = Boolean(had) && !project && asked.toLowerCase() === "none";
    if (asked && !project && !none) throw new Error(mine.length ? `There's no project called “${clip(asked, 60)}”. The projects are: ${mine.map((p) => p.name).join(", ")}.` : "The person has no projects yet.");
    const projectId = none ? undefined : (project?.id ?? had?.projectId);
    if (when.kind === "check" && !projectId && ((args.when as Record<string, unknown> | undefined)?.kind === "event" || eventOf(when.command))) throw new Error("That event is of one project's repository: say which one in project.");
    const atLimit = (args.at_limit || had?.atLimit) === "skip" ? "skip" : "wait";
    const missed = (args.if_missed || had?.missed) === "skip" ? "skip" : "once";
    const cap = args.week_tokens === undefined ? undefined : this.checkCap(args.week_tokens);
    const draft: RoutineDraft = { title, what, when, ...(projectId ? { projectId } : {}), atLimit, missed, ...(cap !== undefined ? { weekCap: cap } : {}) };
    if (!had) return draft;
    const was = { title: had.title, what: had.what, when: had.when, ...(had.projectId ? { projectId: had.projectId } : {}), atLimit: had.atLimit, missed: had.missed, weekCap: had.weekCap };
    const changed = { ...draft, changes: { id: had.id, was } };
    if (!Object.keys(differs(changed)).length) throw new Error(`“${had.title}” is like that already, so there is nothing to change.`);
    return changed;
  }

  /**
    What a bot's own chat hears with its next turn (runtime.ts noteFor): the person's answers on its offer cards since its last
    turn, each once.
  */
  noteFor(threadId: string): string | undefined {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || t.bot === undefined) return undefined;
    const answered = this.store.timeline(threadId).filter((x): x is Extract<Item, { kind: "routineoffer" }> => x.kind === "routineoffer" && x.state !== "asking" && !x.heard);
    if (!answered.length) return undefined;
    for (const x of answered) this.store.putItem(threadId, { ...x, heard: true });
    return answered
      .map((x) => {
        if (!x.draft.changes) return offerAnswered(x.draft.title, x.state === "added", x.draft.when);
        const now = this.store.botRoutines.find((r) => r.id === x.draft.changes?.id);
        return offerAnswered(x.state === "added" ? x.draft.title : x.draft.changes.was.title, x.state === "added", now?.when ?? x.draft.when, { off: now !== undefined && (!now.on || now.stopped !== undefined) });
      })
      .join("\n");
  }

  /** Work a wake's turn starts (bots.ts bot_work): why it can't, or nothing. Counted once it starts (worked). */
  mayWork(chatId: string, had?: { state: string; endedAt?: number }): string | undefined {
    const live = this.liveFor(chatId);
    if (!live) return undefined;
    if (had?.state === "stopped" && had.endedAt !== undefined && this.now() - had.endedAt < WAKE_STOPPED_KEY_MS) return "The person stopped that work less than a day ago, so a wake doesn't start it again. Say so if it matters, and end your turn.";
    if (live.work >= WAKE_WORK_MAX) return `A turn you woke for by yourself starts at most ${WAKE_WORK_MAX} pieces of work. Say what is left, and end your turn.`;
    return undefined;
  }
  worked(chatId: string) {
    const live = this.liveFor(chatId);
    if (live) live.work++;
  }

  /* What a wake sets off in other bots' chats (bot-asks.ts, a chain that began in one): it stays inside what holds the wake. */

  /** Whether the turn running in a chat is one the bot woke for by itself. */
  wokeNow(chatId: string) {
    return this.liveFor(chatId) !== undefined;
  }
  /** Whether it is a routine's, not a wait's. */
  routineNow(chatId: string) {
    const live = this.liveFor(chatId);
    return this.store.wakeRuns.find((r) => r.id === live?.runId)?.routineId !== undefined;
  }
  /** Whether a turn such a chain asks of this bot may go now: the bot's own week of wakes, and its plan's line, from a reading as fresh as the pacing allows (deliver is asked again once it is in). */
  mayTake(b: Bot): boolean {
    // The person let it go on this week (capAnswer), and its backup's plan is the one that counts while it runs on it: as for its own wakes.
    if (!sameWeek(b.capGo, weekFrom(this.now())) && this.spent(b) >= (b.wakeCap ?? WAKE_BOT_WEEK)) return false;
    const provider = providerOf(agentNow(b));
    if (this.stale(provider)) {
      void this.read(provider).then(() => this.bots.deliver(b.id));
      return false;
    }
    return !this.fullOf(b, this.readings.get(provider)?.r, {});
  }
  /** The tokens a chat has used, as a wake's are counted. */
  tokensOf(chatId: string) {
    const t = this.store.threads.find((x) => x.id === chatId);
    return t ? wakeTokens(t.usage) : 0;
  }
  /** Tokens such a turn used, to its bot's week. */
  charge(botId: string, tokens: number) {
    const b = this.store.bots.find((x) => x.id === botId);
    if (!b || !(tokens > 0)) return;
    this.store.putBot({ ...b, wakeWeek: { from: weekFrom(this.now()), tokens: this.spent(b) + tokens } });
  }

  /* The person's presses (api.ts). */

  private routine(id: string) {
    const r = this.store.botRoutines.find((x) => x.id === id);
    if (!r) throw new Error("There's no such routine.");
    return r;
  }
  private checkWords(title: unknown, what: unknown) {
    const t = String(title ?? "").replace(/\s+/g, " ").trim();
    const w = String(what ?? "").trim();
    if (!t || t.length > 80) throw new Error("A routine's name is 1 to 80 characters.");
    if (!w || w.length > 4000) throw new Error("What it does is 1 to 4,000 characters.");
    return { title: t, what: w };
  }
  private checkProject(projectId: unknown) {
    if (projectId === undefined || projectId === null || projectId === "") return undefined;
    if (!this.bots.projects().some((p) => p.id === projectId)) throw new Error("That isn't one of your projects.");
    return String(projectId);
  }
  private checkCap(cap: unknown) {
    if (cap === undefined) return WAKE_ROUTINE_WEEK;
    const n = Number(cap);
    if (!Number.isInteger(n) || n < 10_000) throw new Error("A weekly cap is a whole number of tokens, 10,000 or more.");
    return n;
  }
  /** A routine made on the person's yes, first due at its time (a check looks first, to note what it prints, at the next tick). */
  private make(botId: string, d: RoutineDraft & { weekCap?: number }, by: "you" | "bot", on = true): BotRoutine {
    const now = this.now();
    const r: BotRoutine = { id: uid("rt"), botId, title: d.title, what: d.what, when: d.when, ...(d.projectId ? { projectId: d.projectId } : {}), on, atLimit: d.atLimit, missed: d.missed, weekCap: d.weekCap ?? WAKE_ROUTINE_WEEK, ...(on ? { nextAt: d.when.kind === "check" ? now : nextAt(d.when, now) } : {}), ...(d.when.kind === "check" ? { baseline: true as const } : {}), failures: [], week: { from: weekFrom(now), tokens: 0 }, sizes: [], by, createdAt: now, updatedAt: now };
    return this.store.putRoutine(r);
  }

  addRoutine(p: { botId: string; title: string; what: string; when: WakeWhen; projectId?: string; atLimit?: "wait" | "skip"; missed?: "skip" | "once"; weekCap?: number; /** False: it comes with a role or an import, and waits for the person to turn it on. */ on?: false }) {
    const b = this.bots.live(p.botId);
    const { title, what } = this.checkWords(p.title, p.what);
    const when = this.resets(b, checkWhen(p.when, this.now()));
    const projectId = this.checkProject(p.projectId);
    return this.make(b.id, { title, what, when, ...(projectId ? { projectId } : {}), atLimit: p.atLimit === "skip" ? "skip" : "wait", missed: p.missed === "skip" ? "skip" : "once", weekCap: this.checkCap(p.weekCap) }, "you", p.on !== false);
  }

  /** A routine for the week a plan starts afresh needs a plan: on a model with none (planWord) it would wait for good. */
  private resets(b: Bot, when: WakeWhen): WakeWhen {
    if (when.kind === "reset" && planWord(b.agent) === undefined) throw new Error(`${b.name}'s model has no plan that starts a new week. Pick a time instead.`);
    return when;
  }

  /**
    Its switch, words, time or policies. Turning it on starts it afresh: what stopped it, its failures and its wait go, and a check
    looks again first. Only another time than the one it has moves its next run: the app sends the time with every Save.
  */
  updateRoutine(p: { id: string; on?: boolean; title?: string; what?: string; when?: WakeWhen; projectId?: string | null; atLimit?: "wait" | "skip"; missed?: "skip" | "once"; weekCap?: number }) {
    const r = this.routine(p.id);
    this.bots.here(r.botId);
    const now = this.now();
    let next: BotRoutine = { ...r, updatedAt: now };
    if (p.title !== undefined || p.what !== undefined) Object.assign(next, this.checkWords(p.title ?? r.title, p.what ?? r.what));
    if (p.projectId !== undefined) {
      const projectId = this.checkProject(p.projectId);
      if (projectId) next.projectId = projectId;
      else delete next.projectId;
    }
    if (p.atLimit !== undefined) next.atLimit = p.atLimit === "skip" ? "skip" : "wait";
    if (p.missed !== undefined) next.missed = p.missed === "skip" ? "skip" : "once";
    if (p.weekCap !== undefined) {
      next.weekCap = this.checkCap(p.weekCap);
      if (next.stopped?.by === "cap" && !this.capped(next, this.bots.live(r.botId))) delete next.stopped;
    }
    // The same as it is, before it is checked: a `once` that has run may get other words.
    const same = (w: unknown) => JSON.stringify(w) === JSON.stringify(r.when);
    const when = p.when === undefined || same(p.when) ? r.when : checkWhen(p.when, now);
    const retimed = !same(when);
    if (retimed) {
      next.when = this.resets(this.bots.live(r.botId), when);
      delete next.armed;
    }
    const starts = p.on === true && (!r.on || r.stopped !== undefined);
    // A role's or an import's comes with no project: GitHub's lists are of one repository, so it would only fail there.
    if (starts && next.when.kind === "check" && eventOf(next.when.command) && !next.projectId) throw new Error("It has no project to look at yet. Ask for one with Edit, on the routine's card.");
    if (starts && next.when.kind === "once" && next.when.at <= now) throw new Error("Its time has passed. Ask for a new one with Edit, on the routine's card.");
    if (starts && next.when.kind !== "once" && nextAt(next.when, now) === undefined) throw new Error("Its last day has passed. Ask for a later one first.");
    if (starts) {
      // Stopped for the size of a run, it is judged by its next three: the work has grown, and by the old size each run would be stopped again.
      next = { ...next, on: true, failures: [], ...(r.stopped?.by === "size" ? { sizes: [] } : {}) };
      for (const k of ["stopped", "waiting", "checkedAt", "lastSaid", "untold", "backoff", "unread", "looks", "armed", "ended"] as const) delete next[k];
      if (next.when.kind === "check" && next.when.once) next.watchFrom = now;
    }
    if (p.on === false) {
      next = { ...next, on: false };
      // Off by the person's own hand: a sign-in doesn't turn it on again.
      if (next.stopped?.signIn) {
        const { signIn: _s, ...stopped } = next.stopped;
        next.stopped = stopped;
      }
      delete next.waiting;
      delete next.nextAt;
    }
    if (next.on && (starts || retimed)) next.nextAt = next.when.kind === "check" ? now : nextAt(next.when, now);
    // A check whose command changed notes what the new one prints before it wakes anyone.
    if (retimed && next.when.kind === "check" && JSON.stringify(next.when.command) !== JSON.stringify(r.when.kind === "check" ? r.when.command : null)) {
      for (const k of ["checkedAt", "lastSaid", "untold", "backoff"] as const) delete next[k];
      next.baseline = true;
    }
    if (starts && next.when.kind === "check") next.baseline = true;
    if (next.when.kind !== "check") delete next.baseline;
    // Off, its run due or waiting goes too: turned off means nothing more of it runs.
    if (!next.on || starts) for (const run of this.store.wakeRuns.filter((x) => x.routineId === r.id && (x.state === "waiting" || (!next.on && x.state === "due")))) this.store.putRun({ ...run, state: "skipped", note: next.on ? "It started afresh." : "Its routine was turned off.", endedAt: now });
    return this.store.putRoutine(next);
  }

  removeRoutine(p: { id: string }) {
    const r = this.routine(p.id);
    this.bots.here(r.botId);
    this.store.removeRoutine(r.id);
    for (const run of this.store.wakeRuns.filter((x) => x.routineId === r.id && (x.state === "due" || x.state === "waiting"))) this.store.putRun({ ...run, state: "skipped", note: "Its routine was removed.", endedAt: this.now() });
    return null;
  }

  /** Run now: one run through the same gate as any wake, its caps and its plan line still holding. Also of a routine that is off, which stays off. */
  async runRoutine(p: { id: string }): Promise<WakeRun> {
    const r = this.routine(p.id);
    this.bots.live(r.botId);
    if (this.bots.pause.on) throw new Error("All bots are paused. Resume them first.");
    // Asked for by hand, its posts are wanted.
    if (r.unread) this.store.putRoutine({ ...r, unread: undefined });
    if (this.store.wakeRuns.some((x) => x.routineId === r.id && (x.state === "due" || x.state === "running" || x.state === "waiting"))) throw new Error("It has a run waiting or going already.");
    const run = await this.fire(r, this.now(), { asked: true });
    if (!run) throw new Error("It is being looked at now. Try again in a moment.");
    return run;
  }

  /** The person's answer on a bot's offer card: Add makes the routine as the card showed it (or changes the one it names), No declines it. The bot hears which with its next turn. */
  answerRoutine(p: { threadId: string; item: string; yes: boolean; zone?: string }): BotRoutine | null {
    const chat = this.store.thread(p.threadId);
    if (chat.bot === undefined || chat.room !== undefined || chat.seat !== undefined) throw new Error("That isn't a bot's own chat.");
    const b = this.bots.live(chat.bot);
    const item = this.store.timeline(chat.id).find((x) => x.id === p.item);
    if (item?.kind !== "routineoffer") throw new Error("There's no such offer.");
    if (item.state !== "asking") throw new Error("That offer was answered already.");
    if (!p.yes) {
      this.store.putItem(chat.id, { ...item, state: "declined" });
      return null;
    }
    const d = item.draft;
    if (d.changes) {
      const was = this.store.botRoutines.find((x) => x.id === d.changes?.id && x.botId === b.id);
      if (!was) throw new Error("That routine was deleted, so there is nothing to change.");
      const { when: moved, ...rest } = differs(d);
      const when = moved && zoneless(moved) ? { ...moved, zone: knownZone(p.zone) ? p.zone : engineZone() } : moved;
      // One that ran once and is over, or that ended after its last day, gets a new time only to run again.
      const again = when !== undefined && !was.on && (was.ended === true || (was.when.kind === "once" && was.when.at <= this.now()));
      const r = this.updateRoutine({ id: was.id, ...rest, ...(when ? { when } : {}), ...(again ? { on: true } : {}) });
      this.store.putItem(chat.id, { ...item, state: "added", routineId: r.id });
      return r;
    }
    // A daily time is the person's: the zone the app sends (or this engine's own) goes on it, so it stays theirs on a server.
    const zone = knownZone(p.zone) ? p.zone : engineZone();
    const when = checkWhen(zoneless(d.when) ? { ...d.when, zone } : d.when, this.now());
    const projectId = d.projectId && this.bots.projects().some((x) => x.id === d.projectId) ? d.projectId : undefined;
    const r = this.make(b.id, { ...d, when, ...(projectId ? { projectId } : { projectId: undefined }) }, "bot");
    this.store.putItem(chat.id, { ...item, state: "added", routineId: r.id });
    return r;
  }

  dropWait(p: { id: string }): BotWait {
    const w = this.store.botWaits.find((x) => x.id === p.id);
    if (!w) throw new Error("There's no such wait.");
    this.bots.here(w.botId);
    return w.state === "waiting" ? this.closeWait(w, "dropped") : w;
  }

  /** A wait that ends because its bot moved to another computer (bot-move.ts): dropped, its key and script gone. */
  dropWaitOf(id: string) {
    const w = this.store.botWaits.find((x) => x.id === id);
    if (w?.state === "waiting") this.closeWait(w, "dropped");
  }

  /**
    bots.endWait: End it now on a wait's row, also from the Mac through its tunnel to a server: the wait ends as its command would
    end it, with `words` as what it said, through the same way in (woke) and the same hourly limit.
  */
  endWait(p: { id: string; words?: string }): BotWait {
    const w = this.store.botWaits.find((x) => x.id === p.id);
    if (!w) throw new Error("There's no such wait.");
    this.bots.here(w.botId);
    if (w.state !== "waiting") throw new Error("That wait has ended already.");
    if (this.tooMany(w)) throw new Error(`Its waits woke ${this.store.bots.find((b) => b.id === w.botId)?.name ?? "the bot"} ${WAKE_WAITS_AN_HOUR} times in the last hour. Try again later.`);
    this.woke(w.id, String(p.words ?? ""));
    return this.store.botWaits.find((x) => x.id === w.id) ?? w;
  }

  /** A deleted bot's routines go and its waits drop; what of it waited to run won't. */
  botGone(botId: string) {
    const now = this.now();
    for (const r of this.store.botRoutines.filter((x) => x.botId === botId)) this.store.removeRoutine(r.id);
    for (const w of this.store.botWaits.filter((x) => x.botId === botId && x.state === "waiting")) this.closeWait(w, "dropped");
    for (const run of this.store.wakeRuns.filter((x) => x.botId === botId && (x.state === "due" || x.state === "waiting"))) this.store.putRun({ ...run, state: "skipped", note: "Its bot was deleted.", endedAt: now });
  }

  /**
    "While you were away": what the bots did since `since`, gathered. Each bot's wakes as bars; then what is worth reading, oldest
    first: posts (with the bot's first words), failures, skipped runs, work that came back to its chat, questions still open, and
    routines that stopped. Tokens are the wakes' own, as Liner counts them.
  */
  away(p: { since: number }): AwayView {
    const to = this.now();
    const since = Number(p.since) || 0;
    const name = (id: string) => this.store.bots.find((b) => b.id === id)?.name ?? "A bot";
    const titleOf = (run: WakeRun) => (run.routineId ? (this.store.botRoutines.find((r) => r.id === run.routineId)?.title ?? "A routine") : `The wait for ${this.store.botWaits.find((w) => w.id === run.waitId)?.for ?? "something"}`);
    const runs = this.store.wakeRuns.filter((x) => (x.at ?? x.endedAt ?? x.dueAt) >= since);
    const lanes = new Map<string, AwayView["lanes"][number]>();
    for (const run of runs) {
      if (run.at === undefined) continue;
      const lane = lanes.get(run.botId) ?? { botId: run.botId, runs: [] };
      lane.runs.push({ at: run.at, endedAt: run.endedAt ?? to, state: run.state });
      lanes.set(run.botId, lane);
    }
    const rows: AwayView["rows"] = [];
    for (const run of runs) {
      const at = run.endedAt ?? run.at ?? run.dueAt;
      if (run.state === "posted" && run.threadId) {
        const said = this.store.timeline(run.threadId).filter((x) => x.turn === run.turn && x.kind === "text" && x.text.trim());
        const first = said[0];
        const words = first?.kind === "text" ? clip(first.text.trim().replace(/\s+/g, " "), 160) : "it said something";
        rows.push({ at, botId: run.botId, kind: "posted", text: `${titleOf(run)}: ${words}`, title: titleOf(run), detail: words, threadId: run.threadId, ...(first ? { itemId: first.id } : {}) });
      } else if (run.state === "failed") rows.push({ at, botId: run.botId, kind: "failed", text: `${titleOf(run)} failed: ${run.note ?? "its turn failed."}`, title: `${titleOf(run)} failed`, detail: run.note ?? "Its turn failed.", ...(run.threadId ? { threadId: run.threadId } : {}) });
      else if (run.state === "skipped" || run.state === "stopped") rows.push({ at, botId: run.botId, kind: "skipped", text: `${titleOf(run)}: ${run.note ?? run.state}`, title: `${titleOf(run)} ${run.state === "stopped" ? "was stopped" : "skipped"}`, detail: Cap((run.note ?? "").replace(/^Skipped: /, "")), ...(run.threadId ? { threadId: run.threadId } : {}) });
    }
    for (const b of this.store.bots.filter((x) => !x.retired)) {
      if (!this.store.threads.some((t) => t.id === b.threadId)) continue;
      for (const x of this.store.timeline(b.threadId)) {
        if (x.kind === "result" && x.at >= since) rows.push({ at: x.at, botId: b.id, kind: "result", text: `${x.title}: ${x.state === "done" ? "done" : x.state}`, title: `${x.title} came back`, detail: x.state === "done" ? (x.files ? "Ready for you to look at" : "Done") : x.state === "gone" ? "Its session was deleted" : Cap(x.state), threadId: b.threadId, itemId: x.id });
        if ((x.kind === "appask" || x.kind === "appoffer") && x.state === "asking" && x.at >= since) {
          const asks = x.kind === "appask" ? `${x.title} with ${x.app.name}?` : x.connected ? `Let it use ${x.app.name}?` : `Connect ${x.app.name}?`;
          rows.push({ at: x.at, botId: b.id, kind: "asks", text: `${name(b.id)} asks: ${asks}`, title: "Waits for you", detail: asks, threadId: b.threadId, itemId: x.id });
        }
        if (x.kind === "tooloffer" && x.state === "asking" && x.at >= since) rows.push({ at: x.at, botId: b.id, kind: "asks", text: `${name(b.id)} asks: Install ${x.draft.name}?`, title: "Waits for you", detail: `Install ${x.draft.name}?`, threadId: b.threadId, itemId: x.id });
        if (x.kind === "deskask" && x.state === "asking" && x.at >= since) rows.push({ at: x.at, botId: b.id, kind: "asks", text: `${name(b.id)} asks: ${x.what}`, title: "Waits for you", detail: x.what, threadId: b.threadId, itemId: x.id });
        if (x.kind === "question" && x.state === "asking" && x.at >= since) rows.push({ at: x.at, botId: b.id, kind: "asks", text: `${name(b.id)} asks: ${x.questions[0]?.question ?? "a question"}`, title: "Waits for you", detail: x.questions[0]?.question ?? "A question", threadId: b.threadId, itemId: x.id });
      }
    }
    for (const r of this.store.botRoutines) if (r.stopped && r.stopped.at >= since) rows.push({ at: r.stopped.at, botId: r.botId, kind: "paused", text: `${r.title} stopped: ${r.stopped.why}`, title: `${r.title} paused`, detail: Cap(r.stopped.why), threadId: this.store.bots.find((b) => b.id === r.botId)?.threadId });
    rows.sort((a, b) => a.at - b.at);
    return { from: since, to, lanes: [...lanes.values()], rows, tokens: runs.reduce((n, r) => n + (r.tokens ?? 0), 0) };
  }

  /** bots.update's wakeCap: unset (0 or less) for WAKE_BOT_WEEK; a routine stopped by the bot's cap starts again once under it. */
  setCap(b: Bot, cap: number | undefined): Bot {
    const n = cap === undefined || cap === null ? undefined : Number(cap);
    if (n !== undefined && (!Number.isFinite(n) || (n > 0 && (!Number.isInteger(n) || n < 10_000)))) throw new Error("A bot's weekly cap for its wakes is a whole number of tokens, 10,000 or more.");
    const next: Bot = { ...b };
    if (n && n > 0) next.wakeCap = n;
    else delete next.wakeCap;
    return next;
  }
  /** At its weekly cap, the person's answer: go on this week past it, or wait until Monday. Either way it isn't asked again this week. */
  capAnswer(p: { id: string; goOn: boolean }): Bot {
    const b = this.bots.live(p.id);
    const week = weekFrom(this.now());
    const { capGo: _g, capWait: _w, ...rest } = b;
    this.store.putBot({ ...rest, ...(p.goOn ? { capGo: week } : { capWait: week }), updatedAt: this.now() });
    if (p.goOn) this.capChanged(b.id);
    return this.store.bot(b.id);
  }
  /** Whether its routines pause themselves after posts nobody opened, and after runs that fail the same way. */
  selfPause(p: { id: string; unread?: boolean; failures?: boolean }): Bot {
    const next: Bot = { ...this.bots.live(p.id), updatedAt: this.now() };
    if (p.unread !== undefined) p.unread ? delete next.keepUnread : (next.keepUnread = true);
    if (p.failures !== undefined) p.failures ? delete next.keepFailing : (next.keepFailing = true);
    return this.store.putBot(next);
  }
  /** After its cap changed: its routines stopped by a cap start again if they are under it now. */
  capChanged(botId: string) {
    const b = this.store.bots.find((x) => x.id === botId);
    if (!b) return;
    for (const r of this.store.botRoutines.filter((x) => x.botId === botId && x.stopped?.by === "cap")) if (!this.capped(r, b)) {
      const { stopped: _s, ...rest } = r;
      this.store.putRoutine({ ...rest, updatedAt: this.now() });
    }
  }
}

/**
  The small script a wait's command runs: it posts what it was given to the engine on the computer it runs on, with the wait's key
  from its 0600 file. When nothing answers there (Liner Code is closed, or starts again), it keeps the words beside the key, only
  the person's to read, and the bot wakes when Liner Code opens (saidMeanwhile).
*/
function waitScript(id: string, bot: string, what: string) {
  const safe = (s: string) => s.replace(/[^\w .,:;()'-]/g, " ").slice(0, 120);
  return [
    "#!/bin/sh",
    `# Wakes ${safe(bot)} once, for: ${safe(what)}. Made by Liner Code. It reaches only the engine on this computer (127.0.0.1).`,
    'dir="$(cd "$(dirname "$0")" && pwd)"',
    'port="$(cat "$dir/port" 2>/dev/null)"',
    `if [ ! -f "$dir/${id}.key" ]; then echo "This wait has ended, so nothing was woken." >&2; exit 0; fi`,
    // The words go on stdin: given as --data-binary's own value, words starting with @ would make curl send a file of this Mac.
    'code=""',
    `if [ -n "$port" ]; then code="$(printf '%s' "$*" | curl -s -o /dev/null -w '%{http_code}' -m 10 -X POST -H @"$dir/${id}.key" -H 'content-type: text/plain' --data-binary @- "http://127.0.0.1:$port/wake/${id}")"; fi`,
    'if [ "${code:-000}" = "000" ]; then',
    // Its key gone, the engine took it and was only slow to say so.
    `  if [ ! -f "$dir/${id}.key" ]; then exit 0; fi`,
    // Whole or not at all: the engine may look while it is written.
    `  (umask 077; printf '%s' "$*" | head -c ${WAIT_BODY_MAX} > "$dir/${id}.new" && mv "$dir/${id}.new" "$dir/${id}.said") || exit 0`,
    '  echo "Liner Code isn\'t running, so the bot wakes when it opens again." >&2',
    "  exit 0",
    "fi",
    'if [ "$code" != "200" ]; then echo "Liner Code didn\'t take it (HTTP $code)." >&2; fi',
    "exit 0",
    "",
  ].join("\n");
}
