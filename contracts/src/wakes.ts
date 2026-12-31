/*
  Bots waking up by themselves: a bot's routines (a time, or a check Liner runs without a model), the waits a local command ends,
  and the log of each time a bot woke. This is the bots' own wake list. The old Routines (ROUTINES_ON in index.ts) stay off and
  share nothing with it.

  A wake is one ordinary turn of the bot's own tool in its own chat, through the same gate as every other turn of the bot (one turn
  at a time, the person first). Deciding whether to wake never calls a model: a time is a time, and a check is a command Liner runs.
  Everything runs on the person's own plan, so each routine and each bot has a weekly cap in tokens, a run stops at three times its
  usual size, and a routine leaves the last tenth of each plan window for the person.
*/

/**
  When a routine wakes its bot. `once`: at one moment, then it turns itself off. `daily`: at a local time ("07:00") on the days
  given (0 Sunday to 6 Saturday; unset every day). `every`: every `minutes` (60 to 1440) from when it was set. `check`: Liner runs
  `command` (no shell, 60 seconds at most) in the routine's project every `minutes` (5 to 240); it prints `{"wakeAgent": false}` to
  mean nothing happened, and anything else wakes the bot with what it printed, but never twice for the same words.
  `until`: the last day it runs ("2027-01-03", in its `zone`), for "every morning for five days"; after it the routine turns itself off.
*/
export type WakeWhen =
  | { kind: "once"; at: number }
  /** `zone`: the person's time zone (IANA, "Asia/Jakarta") the time is read in, so a server on UTC wakes at their 07:00; unset: the engine's own. */
  | { kind: "daily"; at: string; days?: number[]; zone?: string; until?: string }
  /** `zone`, here and on a check: only with `until`, for whose midnight ends it. */
  | { kind: "every"; minutes: number; zone?: string; until?: string }
  /** `once`: a watch that ends at its first report, looking less often as it waits (its minutes doubled each look, to 240), for WATCH_DAYS at most. */
  | { kind: "check"; command: string[]; minutes: number; once?: true; zone?: string; until?: string }
  /** Once each time the longest window of its bot's plan (the week's) starts afresh, as its tool says when. */
  | { kind: "reset" };

/** A routine of one bot, which exists only once the person said yes to it (their own Add, or Add on the bot's offer card). */
export type BotRoutine = {
  id: string;
  botId: string;
  /** A few words for its row: "Morning note". */
  title: string;
  /** What the bot does each time it wakes, as the person agreed it: the request of every run. */
  what: string;
  when: WakeWhen;
  /** The project it is about: a check runs in its folder. Unset: none (a check then runs in the bot's own hidden home). */
  projectId?: string;
  /** Its switch. Off: nothing runs, nothing is counted as missed. */
  on: boolean;
  /** At a plan limit (or within the tenth kept for the person): wait for the reset, or skip this run. */
  atLimit: "wait" | "skip";
  /** Runs missed while Liner Code wasn't running: skip them, or run once for all of them when the last is under WAKE_CATCH_UP_MS late. */
  missed: "skip" | "once";
  /** Tokens (counted as wakeTokens counts them) its runs may use in a week; at it, it waits for Monday. The bot still answers you. */
  weekCap: number;
  /** When it is due next, saved before a run starts, so a crash never runs it twice. Unset: off, or a `once` whose time came (on until its run has ended). */
  nextAt?: number;
  /** A run due while the plan was at its limit, waiting for the reset: when it goes, how many times it waited, since when. */
  waiting?: { until: number; tries: number; since: number };
  /**
    Liner turned it off by itself: three runs failed the same way, the week's cap, a run three times its usual size, or a check that
    moved here from another computer (its command runs here only once the person turns it on). Turning it on clears it.
  */
  stopped?: { by: "failures" | "cap" | "size" | "move" | "unread"; why: string; at: number; /** Its model's tool refused the sign-in each time, so it turns on again once that works. `out`: the tool itself has said since that it is signed out. */ signIn?: "refused" | "out" };
  /** It turned itself off as its last day (`when.until`) was over. Turning it on clears it. */
  ended?: true;
  /** Its own posts since the person last looked at the bot's chat (UNREAD_POSTS_MAX pauses it, as it would run next). */
  unread?: number;
  /** A watch's looks so far, for how long it waits until the next. */
  looks?: number;
  /** When a watch began looking, for WATCH_DAYS; unset: as it was made. */
  watchFrom?: number;
  /** `reset`: `nextAt` is a reset its tool named, not only the next time to ask it. */
  armed?: true;
  /** The reasons of its last failed runs, newest last (three the same stop it); a run that ends well clears them. */
  failures: string[];
  /** A check: when it last ran, what it printed that last woke the bot (the same words never wake it twice), and its wait after a check that failed. */
  checkedAt?: number;
  lastSaid?: string;
  /** While a run is to tell what it printed last (`lastSaid`): what it had printed before (nothing: no `before`). A run that didn't tell it puts this back, so the next look finds the news again. */
  untold?: { before?: string };
  backoff?: number;
  /** A check whose next look that works only notes what it prints: set as it is added, turned on or given a new command, so a look that fails doesn't count. */
  baseline?: true;
  /** Tokens its runs used in the week that began at `from` (Monday 00:00, local), and the sizes of its last runs, for the size stop. */
  week: { from: number; tokens: number };
  sizes: number[];
  /** Who first wrote it down: the person (Add) or the bot (its offer, which the person said yes to). */
  by: "you" | "bot";
  createdAt: number;
  updatedAt: number;
};

/**
  A bot waiting for something outside, said in its chat ("I'll pick this up when the build ends", bot_wait). A local command,
  `command`, wakes it once with `request` (what it was asked, in its own words) and what the command said. It ends there, or
  when it runs out (`until`, at most WAKE_WAIT_DAYS), or when the person drops it.
*/
export type BotWait = {
  id: string;
  botId: string;
  /** What it waits for, in a few words: "the build ends". */
  for: string;
  /** What to do then, in the bot's words; given back to it as it wakes. */
  request: string;
  /** The line to run on this Mac to wake it, with the path of its own key file (0600): shown to the person to put after their build. */
  command: string;
  state: "waiting" | "woken" | "expired" | "dropped";
  /** What the command passed along ("exit 1"), clipped. */
  said?: string;
  until: number;
  wokenAt?: number;
  createdAt: number;
};

/**
  One time a bot woke, or a run that didn't (skipped, joined), newest kept (WAKE_RUNS_MAX). `state`: `due` while it waits for the bot's
  turn (the gate: one turn at a time, the person first), `running` while its turn goes;
  `posted` (it said something), `quiet` (nothing worth telling: nothing shows in the chat), `failed` (it said why, or its turn failed),
  `stopped` (Liner cut it: too long, no progress, three times its usual size, or the person stopped it), `skipped` (not run: at a
  limit, its cap, the Mac was off, still busy), `waiting` (waits out a plan limit). `joined`: runs missed while the Mac was off that
  this one stands for.
*/
export type WakeRun = {
  id: string;
  botId: string;
  routineId?: string;
  waitId?: string;
  dueAt: number;
  /** When its turn began, and ended. */
  at?: number;
  endedAt?: number;
  state: "due" | "running" | "posted" | "quiet" | "failed" | "stopped" | "skipped" | "waiting";
  /** Why it failed, stopped or was skipped, in a few words the person reads. */
  note?: string;
  joined?: number;
  tokens?: number;
  /** The person's own Run now: it goes though its routine is off or stopped. */
  asked?: true;
  /** The waits for a plan's reset it had behind it as it last went: how many, and since when. */
  waited?: { tries: number; since: number };
  /** Times it was put off as its model's service was busy or out of reach; and, while it waits for that, when it goes again. */
  busy?: number;
  goAt?: number;
  /** The bot's chat and the turn it ran as. */
  threadId?: string;
  turn?: number;
};

/** What a bot's offer card holds: a routine as the bot proposed it (bot_routine). It becomes a BotRoutine only on the person's Add. */
export type RoutineDraft = Pick<BotRoutine, "title" | "what" | "when" | "projectId" | "atLimit" | "missed"> & {
  /** The most tokens it may use in a week, when the person said one. Unset: WAKE_ROUTINE_WEEK, or as it was for a change. */
  weekCap?: number;
  /** It changes this routine of the bot's, which read `was` as the card was made: Add takes over only what differs from that. */
  changes?: { id: string; was: Pick<BotRoutine, "title" | "what" | "when" | "projectId" | "atLimit" | "missed" | "weekCap"> };
};

/**
  "While you were away": what the bots did since the person was last here, gathered into one view. `lanes`: each bot's wakes
  as bars; `rows`: what is worth reading, newest last, each opening where it happened.
*/
export type AwayView = {
  from: number;
  to: number;
  lanes: { botId: string; runs: { at: number; endedAt: number; state: WakeRun["state"] }[] }[];
  rows: { at: number; botId: string; kind: "posted" | "failed" | "result" | "asks" | "paused" | "skipped"; text: string; /** The same in two parts for the card: what happened, and what it says of it. */ title?: string; detail?: string; threadId?: string; itemId?: string }[];
  /** Tokens the bots' wakes used in that time (Liner's count, not the plan's own). */
  tokens: number;
};

/** A routine's default weekly cap, and a bot's for all its wakes together, in counted tokens. */
export const WAKE_ROUTINE_WEEK = 1_000_000;
export const WAKE_BOT_WEEK = 3_000_000;
/** A run is stopped past this many times the middle size of its routine's last runs (once it has three), and never under WAKE_SIZE_FLOOR. */
export const WAKE_SIZE_TIMES = 3;
export const WAKE_SIZE_FLOOR = 100_000;
/** Each plan window keeps its last tenth for the person: a routine doesn't start at or past this share. */
export const WAKE_PLAN_KEEP = 90;
/** The latest a missed run is still run once (Mac off); later ones are skipped. */
export const WAKE_CATCH_UP_MS = 12 * 3_600_000;
/** The most bots that take a turn of a wake at once: each has its agent program, and many routines are due at the same hour. Those on a light one (Liner Code Cli) go past it, as the memory holds. */
export const WAKES_AT_ONCE = 4;
/** Three identical failures stop a routine. */
export const WAKE_FAILS_MAX = 3;
/** A wait for a plan reset gives up after this many waits, or this long. */
export const WAKE_LIMIT_TRIES = 3;
export const WAKE_LIMIT_DAYS = 8;
/** A wake turn is stopped past this long, or after this long with nothing from its tool: past the five minutes at which the tools themselves ask a silent API again (STUCK_MS). */
export const WAKE_TURN_MS = 20 * 60_000;
export const WAKE_QUIET_MS = 7 * 60_000;
/** Checks: their waits after a failed check double from their own minutes to this; wakes from checks at most this many a day per routine. */
export const WAKE_CHECK_BACKOFF_MAX = 240;
export const WAKE_CHECKS_A_DAY = 24;
/** Waits: the longest one lasts, and how many times a bot's waits may wake it in an hour. */
export const WAKE_WAIT_DAYS = 30;
export const WAKE_WAITS_AN_HOUR = 30;
/** Work a wake's turn may start, and how long work the person stopped can't be started again by a wake. */
export const WAKE_WORK_MAX = 8;
export const WAKE_STOPPED_KEY_MS = 24 * 3_600_000;
export const WAKE_RUNS_MAX = 500;
/** A wake in a chat whose context is at least this many tokens, this long after its last turn, opens it afresh with the conversation so far: the tool's cache has gone cold by then, so all of it would be paid for again each time. */
export const WAKE_FRESH_CONTEXT = 60_000;
export const WAKE_FRESH_AFTER_MS = 55 * 60_000;
/** But never in a talk of the person's: while they wrote there within this long, the chat keeps all of its context, so one that goes on after lunch still knows every word. */
export const WAKE_FRESH_TALK_MS = 4 * 3_600_000;

/** Tokens as wakes count them: what was read and written, with cached reads at a tenth (they weigh about that much on a plan). */
export const wakeTokens = (u: { inputTokens: number; outputTokens: number; cacheReadTokens: number }) => Math.round(u.inputTokens + u.outputTokens + u.cacheReadTokens / 10);

/** Monday 00:00 (local) of the week `at` is in: where weekly caps start again. */
export function weekFrom(at: number) {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
/**
  Whether two week starts are of one week. The Monday is the clock's of whoever asks, and the app, the engine and a server may be in
  different time zones (at most 26 hours apart), so the same week's starts are never compared with ===.
*/
export const sameWeek = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 36 * 3_600_000;
/** Whether a bot answers customers on Telegram now: its token given, nothing missing, and its answers on. Their replies count to its week. */
export const answersCustomers = (b: { telegram?: { answers: boolean; needs: readonly unknown[] } }) => Boolean(b.telegram?.answers && !b.telegram.needs.length);
/**
  A bot reached its week's part of the plan and the person hasn't said whether it may go on: the card in its chat asks. The one
  test for that card, its row, Inbox and a server's word of its bots. A bot with no routine and no customers does nothing by itself,
  so nothing is asked.
*/
export const capAsks = (b: { id: string; wakeCap?: number; wakeWeek?: { from: number; tokens: number }; capGo?: number; capWait?: number; telegram?: { answers: boolean; needs: readonly unknown[] } }, routines: readonly { botId: string }[], now: number) => {
  const week = weekFrom(now);
  return sameWeek(b.wakeWeek?.from, week) && b.wakeWeek!.tokens >= (b.wakeCap ?? WAKE_BOT_WEEK) && !sameWeek(b.capGo, week) && !sameWeek(b.capWait, week) && (answersCustomers(b) || routines.some((r) => r.botId === b.id));
};
