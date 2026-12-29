/*
  What a bot's routines, waits and wakes say on its page and in its chat, worked out from the engine's state alone: when a
  routine runs and how its last run went, in plain words, a wait's line, token counts, the check commands the New routine
  pop-up offers, the turns a quiet run leaves out of the chat, and the While you were away card's time and hour scale. No
  React and no alias imports here, so plain Node can test it (engine/test/bots-wakes-ui.test.ts).
*/
import type { Bot, BotRoutine, BotWait, Item, LimitWindow, ToolLimits, WakeRun, WakeWhen } from "../../../../contracts/src/index.ts";
import { UNREAD_POSTS_MAX } from "../../../../contracts/src/bot-safety.ts";
import type { AwayView } from "../../../../contracts/src/wakes.ts";
import { sameWeek, WAKE_BOT_WEEK, WAKE_FAILS_MAX, WAKE_SIZE_TIMES, weekFrom } from "../../../../contracts/src/wakes.ts";
import { limitsFor } from "../worklists-logic.ts";
import { otherZone, zoneShort } from "./zone.ts";
import { LANG, locale, short, tr } from "../lang.ts";
import { andList } from "../list-words.ts";
import { askTitle } from "./apps/tool-title.ts";

/** "7:00", "13:05": one way to write a time in everything about wakes. */
export const clockOf = (ms: number) => new Date(ms).toLocaleTimeString(locale("en-GB"), { hour: "numeric", minute: "2-digit", hourCycle: "h23" });

const DAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const startOfDay = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
/** How many days `at` is after `now`'s day (negative: before), counted in calendar days. */
const daysFrom = (at: number, now: number) => Math.round((startOfDay(at) - startOfDay(now)) / 86400000);

/** "today", "yesterday", "tomorrow", a weekday within six days either way, else "18 January". */
export function dayOf(at: number, now = Date.now()): string {
  const n = daysFrom(at, now);
  if (n === 0) return "today";
  if (n === -1) return "yesterday";
  if (n === 1) return "tomorrow";
  if (n > -7 && n < 7) return DAY_NAME[new Date(at).getDay()];
  const d = new Date(at);
  return d.toLocaleDateString(locale("en-GB"), { day: "numeric", month: "long", ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) });
}
/** "today, 7:00", "Friday, 9:00". */
export const whenAt = (at: number, now = Date.now()) => `${dayOf(at, now)}, ${clockOf(at)}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "07:00" as a routine keeps it, written "7:00", or with the point other times have in Indonesian. */
export const dailyClock = (hhmm: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  return m ? `${Number(m[1])}${LANG === "id" ? "." : ":"}${m[2]}` : hhmm;
};

/** "Mondays", "Mondays and Thursdays", "Mondays, Wednesdays and Fridays". */
const daysWords = (days: number[]) => andList([...new Set(days)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => `${DAY_NAME[d]}s`));

/** "every hour", "every 3 hours", "every 90 minutes", "every 15 minutes". */
const everyWords = (minutes: number) => {
  if (minutes === 60) return "every hour";
  if (minutes % 60 === 0) return `every ${minutes / 60} hours`;
  return `every ${minutes} minutes`;
};

/**
  When a routine runs, in plain words: "Every day at 7:00", "Weekdays at 7:00", "Mondays at 8:00", "Every 3 hours",
  "Once, Friday 9:00", "Checks every 15 minutes".
*/
export function whenWords(when: WakeWhen, now = Date.now()): string {
  const last = lastDay(when);
  if (last !== undefined) return `${whenWords({ ...when, until: undefined } as WakeWhen, now)}, until ${dayOf(last, now)}`;
  if (when.kind === "once") {
    const day = dayOf(when.at, now);
    return `Once, ${day} ${clockOf(when.at)}`;
  }
  if (when.kind === "every") return cap(everyWords(when.minutes));
  if (when.kind === "check") return when.once ? "Watches until it happens" : `Checks ${everyWords(when.minutes)}`;
  if (when.kind === "reset") return "When your plan starts a new week";
  // A time kept in another zone than the app's (a routine made on another clock) is read in its own, and says which.
  const zone = otherZone(when);
  const at = zone ? `${dailyClock(when.at)} ${zoneShort(zone, now)}` : dailyClock(when.at);
  const days = [...new Set(when.days ?? [])].sort();
  if (days.length === 0 || days.length === 7) return `Every day at ${at}`;
  if (days.join() === "1,2,3,4,5") return `Weekdays at ${at}`;
  if (days.join() === "0,6") return `Weekends at ${at}`;
  return `${daysWords(days)} at ${at}`;
}

/** The last day a routine runs, as that day's noon here, so it is the same date in every zone's window. */
const lastDay = (when: WakeWhen) => {
  if (!("until" in when) || !when.until) return undefined;
  const [y, m, d] = when.until.split("-").map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

/** Which icon a routine's row shows: a clock for a time, an eye for a check that watches. */
export const routineIcon = (when: WakeWhen): "clock" | "eye" | "reset" => (when.kind === "check" ? "eye" : when.kind === "reset" ? "reset" : "clock");

/** The newest run of a routine, by when it was due. */
export const lastRun = (routineId: string, runs: readonly WakeRun[]) => runs.filter((r) => r.routineId === routineId).reduce<WakeRun | undefined>((a, r) => (!a || r.dueAt >= a.dueAt ? r : a), undefined);

/**
  How a routine stands now, for the second line of its row: stopped (in the warning colour, with Liner's reason), waiting for
  the plan's reset, off, then its newest run ("Last: today, 7:00", "Checked 9:12, nothing new", "Skipped: your plan was at 93%",
  "Failed: …"), a check that ran since without waking it, else when it runs next.
*/
export function lastWords(r: BotRoutine, runs: readonly WakeRun[], now = Date.now()): { text: string; tone?: "warn" } {
  if (r.stopped) return { text: stoppedWords(r.stopped), tone: "warn" };
  const run = lastRun(r.id, runs);
  // Its model's service was busy or out of reach as it ran, which is no limit of a plan's.
  if (r.waiting && run?.state === "waiting" && run.goAt !== undefined) return { text: `Its model was busy. Tries again at ${clockOf(run.goAt)}` };
  // Waiting out a limit, by the engine's own word for it: a model with no plan (an API endpoint's) waits for its limit to pass.
  const plan = !/\blimit to pass\b/.test(run?.note ?? "");
  if (r.waiting) return { text: `Waits ${plan ? "for your plan until" : "for its model until"} ${whenShort(r.waiting.until, now)}` };
  if (!r.on && r.ended) return { text: "Ended" };
  // A routine that ran once turned itself off after its run: how that run went says more than "Off".
  if (!r.on && !(r.when.kind === "once" && run && run.state !== "due" && run.state !== "running" && run.state !== "waiting")) return { text: "Off" };
  const ran = run ? (run.endedAt ?? run.at ?? run.dueAt) : 0;
  // A check that ran since its last wake, and found nothing, says when it looked.
  if (r.when.kind === "check" && r.checkedAt && r.checkedAt > ran && (!run || (run.state !== "due" && run.state !== "running"))) return { text: `Checked ${whenShort(r.checkedAt, now)}, nothing new` };
  if (run) {
    switch (run.state) {
      case "due":
        return { text: "Waits for its turn" };
      case "running":
        return { text: "Running now" };
      case "posted":
        return { text: `Last: ${whenAt(run.at ?? run.dueAt, now)}` };
      case "quiet":
        return { text: `Checked ${whenShort(run.endedAt ?? run.at ?? run.dueAt, now)}, nothing new` };
      case "failed":
        return { text: noted("Failed", run.state, run.note, (first) => tr(run.note, "WakeRun.note") !== run.note && !run.note!.includes(first)), tone: "warn" };
      case "stopped":
        return { text: noted("Stopped", run.state, run.note, (first) => tr(run.note, "WakeRun.note") !== run.note && !run.note!.includes(first)), tone: "warn" };
      case "skipped":
        return { text: noted("Skipped", run.state, run.note, (first) => tr(run.note, "WakeRun.note") !== run.note && !run.note!.includes(first)) };
      case "waiting":
        return { text: plan ? "Waits for your plan" : "Waits for its model" };
    }
  }
  if (r.when.kind === "reset" && !r.armed) return { text: "Waits to hear when your plan starts again" };
  if (r.nextAt) return { text: `${r.when.kind === "check" ? "Next check" : "Next"}: ${whenAt(r.nextAt, now)}` };
  return { text: "Not run yet" };
}
/** Whether Liner paused a routine for how its runs went, which Turn on again starts afresh: not a week's cap, which Monday ends by itself. */
export const pausedItself = (by: NonNullable<BotRoutine["stopped"]>["by"]) => by === "failures" || by === "unread" || by === "size";
/** Why a routine paused, short for its row; its whole reason is under See why (BotRoutines.tsx). */
const stoppedWords = (s: NonNullable<BotRoutine["stopped"]>) => (s.signIn ? "Paused until you sign in again" : s.by === "failures" ? `Paused: failed ${WAKE_FAILS_MAX} times` : s.by === "unread" ? `Paused: ${UNREAD_POSTS_MAX} posts unread` : s.by === "size" ? `Paused: a run was ${WAKE_SIZE_TIMES} times its usual size` : s.by === "cap" ? "Waits until Monday: this week's part is used" : noted("Stopped", "stopped", s.why, (first) => tr(s.why) !== s.why && !s.why.includes(first)));

/**
  "Failed: the repository has no remote": the run's own note after the word for how it ended, once, even when the note already
  starts with it ("Skipped: its plan was out."), its first word in small letters when it is an ordinary one. `state` is that word as
  the engine writes it: a note that was not known whole is English still, so what follows its word is looked up by itself. `own`: the
  window's language has a sentence for it, so it is Liner's own, and its first word is an ordinary one unless the English has that word
  too: then it is a name ("Pilot sudah menghabiskan …"), as a bot's own reason may start with. It is asked where the note is read, as the
  build looks up a note that is handed on but never one that is compared.
*/
function noted(word: string, state: string, note: string | undefined, own: (first: string) => boolean): string {
  let n = tr((note ?? "").trim().replace(new RegExp(`^(?:${word}|${state}):\\s*`, "i"), "")).replace(/\.$/, "");
  // "Stopped: it was stopped" is the same word twice where a language has one for both, and says it once.
  if (!n || n.toLowerCase() === word.toLowerCase()) return word;
  if (own(/^\S+/.exec(n)![0]) || /^(It|Its|The|A|An|Your|This|That|There|No|Nothing)\b/.test(n)) n = n.charAt(0).toLowerCase() + n.slice(1);
  return `${word}: ${n}`;
}
/** "9:12" today, else "yesterday, 9:12". */
const whenShort = (at: number, now: number) => (daysFrom(at, now) === 0 ? clockOf(at) : whenAt(at, now));

/** A count of tokens, short: "950", "1.5k", "140k", "1.2M", "3M", "12M". */
export function tokenWords(n: number): string {
  const v = Math.max(0, Math.round(n));
  const one = (x: number) => (Math.round(x * 10) / 10).toString();
  if (v < 1000) return String(v);
  if (v < 10_000) return short(one(v / 1000), "k");
  if (v < 999_500) return short(Math.round(v / 1000), "k");
  if (v < 9_950_000) return short(one(v / 1_000_000), "M");
  return short(Math.round(v / 1_000_000), "M");
}

/** What a bot's wakes used this week and what they may: its count only while it is for this week (Bot.wakeWeek). */
export function botWeek(bot: Pick<Bot, "wakeCap" | "wakeWeek">, now = Date.now()) {
  const used = bot.wakeWeek && sameWeek(bot.wakeWeek.from, weekFrom(now)) ? bot.wakeWeek.tokens : 0;
  const cap = bot.wakeCap ?? WAKE_BOT_WEEK;
  return { used, cap, words: `Wakes this week: ${tokenWords(used)} of ${tokenWords(cap)} tokens`, pct: cap > 0 ? Math.min(100, (used / cap) * 100) : 0 };
}
/** The same for one routine (BotRoutine.week), said in its pop-up. */
export function routineWeek(r: Pick<BotRoutine, "week" | "weekCap">, now = Date.now()) {
  const used = sameWeek(r.week.from, weekFrom(now)) ? r.week.tokens : 0;
  return `This week: ${tokenWords(used)} of ${tokenWords(r.weekCap)} tokens`;
}
/** The caps the page offers for all of a bot's wakes, and for one routine in its pop-up. */
export const BOT_CAPS = [1_000_000, 3_000_000, 10_000_000];
export const ROUTINE_CAPS = [250_000, 1_000_000, 3_000_000];

/** The plan windows of a bot's tool, as its Limits card lists them, when the tool reported any. */
export const botWindows = (limits: ToolLimits[], agent: string): LimitWindow[] => limitsFor(limits, agent.replace(/^@/, ""))?.windows ?? [];
/** "5-hour window 34%, resets 13:05", "Weekly 80%, resets Monday, 10:00", "Weekly 12%". */
export function windowWords(w: LimitWindow, now = Date.now()): string {
  const used = w.resetsAt !== undefined && w.resetsAt <= now ? 0 : Math.round(Math.max(0, Math.min(100, w.usedPercent)));
  return w.resetsAt !== undefined && w.resetsAt > now ? `${w.label} ${used}%, resets ${whenShort(w.resetsAt, now)}` : `${tr(w.label)} ${used}%`;
}

/** The commands behind "When a build fails" and "When a pull request opens": GitHub's own CLI, newest one only, as JSON. */
export const BUILD_FAILS = ["gh", "run", "list", "--status", "failure", "--limit", "1", "--json", "databaseId,displayTitle,url,createdAt"];
export const PR_OPENS = ["gh", "pr", "list", "--state", "open", "--limit", "1", "--json", "number,title,url,createdAt"];
/** "When a pull request merges": one pull request by its number, quiet while it is open; merged or closed, it says which. Looked at less and less often, until it reports. */
const MERGED_JQ = 'if .state == "OPEN" then {wakeAgent: false, number, title, state} else {number, title, state, url} end';
export const prMerges = (n: number) => ["gh", "pr", "view", String(n), "--json", "number,title,state,url", "--jq", MERGED_JQ];
/** The pull request a "merges" watch looks at, or nothing for any other command. */
export const mergesOf = (command: readonly string[]) => (/^\d+$/.test(command[3] ?? "") && sameArgs(command, prMerges(Number(command[3]))) ? command[3] : undefined);
/**
  Which of several asks an answer is for: one asked again since, or dropped as what it was asked of changed, is no longer the latest,
  and what comes back for it isn't shown.
*/
export function latest() {
  let n = 0;
  return { start: () => ++n, drop: () => void n++, is: (one: number) => one === n };
}
/** How often a check may run, in minutes, as the pop-up offers. */
export const CHECK_MINUTES = [5, 15, 30, 60, 240];
export const EVERY_HOURS = [2, 3, 4, 6, 8, 12];

/**
  A command typed as words, as it will run with no shell: split on spaces, with what is in quotes ("…" or '…') kept as one
  word and the quotes taken off. A backslash keeps the next character as it is.
*/
export function splitCommand(line: string): string[] {
  const out: string[] = [];
  let word = "";
  let has = false;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\" && quote !== "'" && i + 1 < line.length) {
      word += line[++i];
      has = true;
    } else if (quote) {
      if (c === quote) quote = null;
      else word += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      has = true;
    } else if (/\s/.test(c)) {
      if (has) out.push(word);
      word = "";
      has = false;
    } else {
      word += c;
      has = true;
    }
  }
  if (has) out.push(word);
  return out;
}
/** A command as it will run, one line to read back: a word with a space or a quote in it shows in quotes. */
export function commandLine(argv: readonly string[]): string {
  return argv.map((a) => (a === "" ? '""' : /[\s"'\\]/.test(a) ? (a.includes("'") ? `"${a.replace(/(["\\])/g, "\\$1")}"` : `'${a}'`) : a)).join(" ");
}

/** A routine's title from what it does, until the person writes their own: its first words, at most five, starting in capitals. */
export function titleFrom(what: string): string {
  const first = what.trim().split(/\n|(?<=[.!?])\s/)[0]?.trim() ?? "";
  const words = first.split(/\s+/).filter(Boolean);
  const cut = words.slice(0, 5).join(" ").replace(/[.,;:!?]+$/, "");
  return cap(cut.length > 48 ? `${cut.slice(0, 47).trimEnd()}…` : cut);
}

/** The When choices of the New routine pop-up. `keep`: a time the choices can't say (made by the bot), kept as it is. */
export type WhenPick = "daily" | "weekdays" | "weekly" | "hours" | "once" | "build" | "pr" | "merged" | "own" | "reset" | "keep";
export type RoutineForm = {
  pick: WhenPick;
  /** "07:00", for every day, every weekday and every week. */
  time: string;
  /** 0 Sunday to 6 Saturday, for every week. */
  day: number;
  hours: number;
  /** The date and time of a once, as a datetime-local field holds it: "2026-12-19T09:00". */
  onceAt: string;
  /** A check's own command, as typed. */
  command: string;
  minutes: number;
  /** The pull request a "merges" watch looks at, as typed: "42". */
  pr?: string;
  /** What `keep` keeps. */
  kept?: WakeWhen;
};
export const isCheck = (pick: WhenPick, kept?: WakeWhen) => pick === "build" || pick === "pr" || pick === "merged" || pick === "own" || (pick === "keep" && kept?.kind === "check");
/** A check that needs a project to look at: GitHub's lists are of one repository. */
export const needsProject = (pick: WhenPick, kept?: WakeWhen) => pick === "build" || pick === "pr" || pick === "merged" || (pick === "keep" && kept?.kind === "check" && (sameArgs(kept.command, BUILD_FAILS) || sameArgs(kept.command, PR_OPENS)));
const sameArgs = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const pad = (n: number) => String(n).padStart(2, "0");
/** A moment as a datetime-local field holds it. */
export const localInput = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** A fresh form: every weekday at 7:00, a once tomorrow at 9:00. */
export function newForm(now = Date.now()): RoutineForm {
  const t = new Date(now);
  t.setDate(t.getDate() + 1);
  t.setHours(9, 0, 0, 0);
  return { pick: "weekdays", time: "07:00", day: 1, hours: 3, onceAt: localInput(t.getTime()), command: "", minutes: 15 };
}

/** The form a routine's time opens as, to change it. */
export function formOf(when: WakeWhen, now = Date.now()): RoutineForm {
  const f = newForm(now);
  // The choices have no last day: one that has it is kept as it is.
  if (lastDay(when) !== undefined) return { ...f, pick: "keep", kept: when };
  if (when.kind === "once") return { ...f, pick: "once", onceAt: localInput(when.at) };
  if (when.kind === "every") return EVERY_HOURS.includes(when.minutes / 60) ? { ...f, pick: "hours", hours: when.minutes / 60 } : { ...f, pick: "keep", kept: when };
  if (when.kind === "reset") return { ...f, pick: "reset" };
  if (when.kind === "check") {
    const pr = when.once ? mergesOf(when.command) : undefined;
    if (pr) return { ...f, pick: "merged", pr };
    if (when.once) return { ...f, pick: "keep", kept: when };
    if (sameArgs(when.command, BUILD_FAILS) && when.minutes === 15) return { ...f, pick: "build" };
    if (sameArgs(when.command, PR_OPENS) && when.minutes === 15) return { ...f, pick: "pr" };
    return { ...f, pick: "own", command: commandLine(when.command), minutes: when.minutes };
  }
  const days = [...new Set(when.days ?? [])].sort();
  const time = /^\d{1,2}:\d{2}$/.test(when.at) ? when.at.padStart(5, "0") : f.time;
  if (days.length === 0 || days.length === 7) return { ...f, pick: "daily", time };
  if (days.join() === "1,2,3,4,5") return { ...f, pick: "weekdays", time };
  if (days.length === 1) return { ...f, pick: "weekly", time, day: days[0] };
  return { ...f, pick: "keep", kept: when, time };
}

/** What the form says, as a routine's time, or what is missing in words the pop-up shows. */
export function whenOf(f: RoutineForm, now = Date.now()): WakeWhen | { missing: string } {
  const time = /^\d{1,2}:\d{2}$/.test(f.time) ? f.time : "";
  switch (f.pick) {
    case "daily":
      return time ? { kind: "daily", at: time } : { missing: "Pick a time." };
    case "weekdays":
      return time ? { kind: "daily", at: time, days: [1, 2, 3, 4, 5] } : { missing: "Pick a time." };
    case "weekly":
      return time ? { kind: "daily", at: time, days: [f.day] } : { missing: "Pick a time." };
    case "hours":
      return { kind: "every", minutes: f.hours * 60 };
    case "once": {
      const at = new Date(f.onceAt).getTime();
      if (!Number.isFinite(at)) return { missing: "Pick a date and time." };
      return at > now ? { kind: "once", at } : { missing: "Pick a time that hasn't passed." };
    }
    case "build":
      return { kind: "check", command: BUILD_FAILS, minutes: 15 };
    case "pr":
      return { kind: "check", command: PR_OPENS, minutes: 15 };
    case "merged": {
      const n = Number((f.pr ?? "").trim().replace(/^#/, ""));
      return Number.isInteger(n) && n > 0 ? { kind: "check", command: prMerges(n), minutes: 15, once: true } : { missing: "Write the pull request's number." };
    }
    case "reset":
      return { kind: "reset" };
    case "own": {
      const command = splitCommand(f.command);
      return command.length ? { kind: "check", command, minutes: f.minutes } : { missing: "Write the command to run." };
    }
    case "keep":
      return f.kept ?? { missing: "Pick when it runs." };
  }
}

/**
  A wait in words: "Waits until the build ends" when what it waits for says what happens, else "Waits for the build"; its
  state, live from the wait ("Woken at 2:16", "Dropped", "Ran out"), and how long it waits.
*/
export function waitWords(w: Pick<BotWait, "for" | "state" | "until" | "wokenAt">, now = Date.now()): { title: string; state?: string; until?: string } {
  const what = w.for.trim().replace(/[.!]+$/, "");
  // "the build ends" reads after "until"; "the build to end" and "the build" read after "for".
  const happens = !/\bto [a-z]+\b/i.test(what) && /\b(ends|finishes|fails|passes|opens|closes|completes|stops|exits|lands|starts|returns|is done|is over|comes back|goes green|goes red)\b/i.test(what);
  const title = what ? `Waits ${happens ? "until" : "for"} ${what}` : "Waits";
  if (w.state === "woken") return { title, state: w.wokenAt ? `Woken ${daysFrom(w.wokenAt, now) === 0 ? "at" : `${dayOf(w.wokenAt, now)} at`} ${clockOf(w.wokenAt)}` : "Woken" };
  if (w.state === "dropped") return { title, state: "Dropped" };
  if (w.state === "expired") return { title, state: "Ran out" };
  return { title, until: `until ${daysFrom(w.until, now) === 0 ? clockOf(w.until) : dayOf(w.until, now)}` };
}

/** A run's turn the chat leaves out: a wake that found nothing worth telling (its routine's row says when it checked). */
export function quietTurns(items: readonly Item[]): Set<number> {
  const out = new Set<number>();
  for (const it of items) if (it.kind === "turn" && it.wake?.quiet) out.add(it.turn);
  return out;
}
/** What a quiet wake said itself in its turn: its mark, and its own words, thinking, step list and calls. */
const QUIET_OWN = new Set<Item["kind"]>(["turn", "text", "reasoning", "plan", "tool"]);
/**
  The chat's items without what a quiet wake said itself: those (QUIET_OWN) and the hidden words Liner Code woke it with. What
  else carries its turn's number stays: work that came back or started, cards, waits, questions, notices, and the person's own
  words steered into it. The same list when there is no quiet turn.
*/
export function hideQuiet(items: Item[]): Item[] {
  const quiet = quietTurns(items);
  if (!quiet.size) return items;
  const own = (it: Item) => QUIET_OWN.has(it.kind) || (it.kind === "user" && it.from?.kind === "wake" && (it.from.why === "routine" || it.from.why === "wait"));
  return items.filter((it) => !quiet.has(it.turn) || !own(it));
}

export type WakeLabel = { runId: string; routineId?: string; waitId?: string; at: number };
/**
  Where each wake's label goes, by item id: over its turn's first item, the hidden words Liner Code woke the bot with (a user
  item from a routine or a wait), else the turn's own mark when the turn has no such item.
*/
export function wakeLabels(items: readonly Item[]): Map<string, WakeLabel> {
  const out = new Map<string, WakeLabel>();
  const byTurn = new Map<number, Item[]>();
  for (const it of items) byTurn.set(it.turn, [...(byTurn.get(it.turn) ?? []), it]);
  for (const list of byTurn.values()) {
    const mark = list.find((x): x is Extract<Item, { kind: "turn" }> => x.kind === "turn" && Boolean(x.wake));
    if (!mark?.wake || mark.wake.quiet) continue;
    const said = list.find((x) => x.kind === "user" && x.from?.kind === "wake" && (x.from.why === "routine" || x.from.why === "wait"));
    const at = said ?? mark;
    out.set(at.id, { runId: mark.wake.runId, routineId: mark.wake.routineId, waitId: mark.wake.waitId, at: at.at });
  }
  return out;
}

/** "23:40 to 7:02"; across more than a day, "Tuesday 23:40 to today 7:02". */
export function awayRange(from: number, to: number): string {
  if (to - from <= 86400000) return `${clockOf(from)} to ${clockOf(to)}`;
  return `${cap(dayOf(from, to))} ${clockOf(from)} to today ${clockOf(to)}`;
}
/** A row of the card in one line, for a screen reader and the Inbox. What a bot posted is in its own words; of the rest the engine writes a line in English, and the row's two parts say the same in the window's language, but for who asks, which only the line says. */
export function awaySaid(r: AwayView["rows"][number]): string {
  if (LANG === "en" || r.kind === "posted" || !r.title) return r.text;
  const who = r.kind === "asks" && r.detail ? /^(.+?) asks: /.exec(r.text)?.[1] : undefined;
  if (who) return `${who} asks: ${askTitle(r.detail!)}`;
  // "Morning check was stopped" and "It was stopped." can end in the same word there: then the first says it all.
  const [title, detail] = [tr(r.title, "AwayView.rows.title"), tr(r.detail ?? "", "AwayView.rows.detail")];
  return detail && !title.toLowerCase().endsWith(` ${detail.replace(/\.$/, "").toLowerCase()}`) ? `${title}: ${detail}` : title;
}
/** "Wakes used 140k tokens · Liner's count"; nothing when the wakes used none. */
export const awayTokens = (tokens: number) => (tokens > 0 ? `Wakes used ${tokenWords(tokens)} tokens · Liner's count` : undefined);

/**
  The scale under the lanes, at most seven marks: whole hours between `from` and `to`, every 1, 2, 3, 6 or 12 hours, and past a few
  days the days themselves by their date, as every midnight reads the same.
*/
export function hourTicks(from: number, to: number): { at: number; left: number; label: string }[] {
  const span = to - from;
  if (span <= 0) return [];
  const step = [1, 2, 3, 6, 12, 24, 48, 72, 168, 336, 720].find((h) => span / (h * 3600000) < 7) ?? 24 * (Math.floor(span / (7 * 86400000)) + 1);
  const days = step >= 24;
  const first = new Date(from);
  first.setMinutes(0, 0, 0);
  if (first.getTime() < from) first.setHours(first.getHours() + 1);
  while (first.getHours() % (days ? 24 : step) !== 0) first.setHours(first.getHours() + 1);
  const out: { at: number; left: number; label: string }[] = [];
  for (let t = first.getTime(); t <= to; ) {
    out.push({ at: t, left: ((t - from) / span) * 100, label: days ? new Date(t).toLocaleDateString(locale("en-GB"), { day: "numeric", month: "short" }) : clockOf(t) });
    const d = new Date(t);
    d.setHours(d.getHours() + step);
    t = d.getTime();
  }
  return out;
}
/** A run's bar on the scale: where it starts and how wide it is, in percent of the time away (the CSS gives a narrow one its least width). */
export function barOf(run: { at: number; endedAt: number }, from: number, to: number): { left: number; width: number } {
  const span = Math.max(1, to - from);
  const a = Math.min(Math.max(run.at, from), to);
  const b = Math.min(Math.max(run.endedAt, a), to);
  return { left: ((a - from) / span) * 100, width: ((b - a) / span) * 100 };
}
/** The icon an away row shows: a warning for what went wrong or was held back, a question for asks, else a check. */
export const awayIcon = (kind: "posted" | "failed" | "result" | "asks" | "paused" | "skipped"): "alert" | "ask" | "check" => (kind === "failed" || kind === "paused" || kind === "skipped" ? "alert" : kind === "asks" ? "ask" : "check");
