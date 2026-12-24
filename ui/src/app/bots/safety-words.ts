/*
  What the app says about bots kept in hand (contracts/src/bot-safety.ts): the strip while all are paused, a stuck turn, who has the
  Browser, the move to a backup model and back, the facts Liner saw, a week's cap, and what Test now saw. All of it is Liner's own
  words from the engine's state, never a bot's. No React and no alias imports here, so plain Node can test it
  (engine/test/bots-safety-ui.test.ts).
*/
import type { Bot, BotHold, BotsPause, BotTask, CheckTest, Item, LimitWindow, OnBackup, PlanShares, ProviderInfo } from "../../../../contracts/src/index.ts";
import { planWord, toolWord } from "../../../../contracts/src/index.ts";
import { answersCustomers, capAsks, sameWeek, WAKE_BOT_WEEK, weekFrom } from "../../../../contracts/src/wakes.ts";
import { andList as names } from "../list-words.ts";
import { projectSaid } from "../no-project.ts";
import { clockOf, dayOf, tokenWords } from "./wake-words.ts";

type Stuck = Extract<Item, { kind: "botstuck" }>;
type Moved = Extract<Item, { kind: "botbackup" }>;

/** "14:02" today, "yesterday at 14:02", "Tuesday at 14:02" before that. */
const whenAt = (at: number, now: number) => (dayOf(at, now) === "today" ? `at ${clockOf(at)}` : `${/^\d/.test(dayOf(at, now)) ? "on " : ""}${dayOf(at, now)} at ${clockOf(at)}`);

/** The strip's line while all bots are paused: when, whose turn stopped where it was, and a computer that couldn't be reached. */
export function pauseWords(p: BotsPause, bots: readonly Pick<Bot, "id" | "name">[], now = Date.now()): string {
  const stopped = p.stopped.map((id) => bots.find((b) => b.id === id)?.name).filter((n): n is string => Boolean(n));
  const who = stopped.length > 3 ? `${stopped.length} bots` : names(stopped);
  return [
    `You paused all bots ${whenAt(p.at, now)}.`,
    who ? `${who} stopped mid-turn and ${stopped.length === 1 ? "goes" : "go"} on from there; nothing was lost.` : "Nothing was lost.",
    p.elsewhere?.length ? `${names(p.elsewhere)} didn't answer, so bots there may still run.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
/** What the menu's and Search's row says, on and off. */
export const pauseRow = (on: boolean) => (on ? { title: "Resume all bots", note: "Each goes on from where it was." } : { title: "Pause all bots", note: "Routines, waits and turns stop until you resume. Answer a bot's question, and that one turn goes on." });
/** Settings › Bots, under "Show bots in the sidebar": what goes with the icon, and, with bots you have, that switching it off stops none of them and what does. */
export function shownWords(o: { shown: boolean; bots: number; paused: boolean }): string {
  if (o.shown) return "The Bots icon beside your sessions. Off, it goes, and so do bots in Search and on the New session page.";
  if (!o.bots) return "No Bots icon, and no bots in Search or on the New session page.";
  const [they, one, go] = o.bots === 1 ? ["Your bot", "if it needs you, it", "goes"] : [`Your ${o.bots} bots`, "one that needs you", "go"];
  if (o.paused) return `Out of sight. ${they} ${o.bots === 1 ? "is" : "are"} paused: Resume all bots is in Search.`;
  return `Out of sight, but not stopped: ${they.toLowerCase()} ${go} on working, and ${one} is in Inbox. Pause all bots is in Search.`;
}
/** The message box's own line while all are paused. */
export const pausedBox = (name: string) => `Bots are paused. Writing to ${name} wakes only ${name}.`;

/** "5 minutes", "1 minute", "1 hour 10 minutes". */
export function longWords(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  const h = Math.floor(m / 60);
  // Called `unit`, as the build knows it: the words it is given are then said in the window's language too (ui/lang/pieces.ts).
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return h ? [unit(h, "hour"), m % 60 ? unit(m % 60, "minute") : ""].filter(Boolean).join(" ") : unit(m, "minute");
}
/** A stuck turn's card: its head, how long, and what it was at, with what is still there. */
export function stuckCard(it: Pick<Stuck, "tool" | "quietMs" | "doing" | "command" | "title" | "again">, name: string) {
  const at = it.command ? "A command kept running and nothing came from it any more." : it.doing ? `It was at this step: ${it.doing}.` : `Nothing came from ${it.tool} any more.`;
  return { head: `${name} was stopped`, side: `No progress for ${longWords(it.quietMs)}`, text: `${at} Nothing was lost; ${it.title ? "the session is" : "this chat is"} still there.` };
}

/** What a waiting bot's card says: its head, who has it, why it waits, and what can be pressed. */
export function holdCard(h: BotHold, bots: readonly Pick<Bot, "id" | "name">[], now = Date.now()) {
  const name = (id: string | undefined) => bots.find((b) => b.id === id)?.name;
  const me = name(h.botId) ?? "It";
  const by = name(h.by.botId);
  const since = Math.max(0, now - h.by.since);
  const ago = since < 60_000 ? "just now" : longWords(since);
  if (h.what === "browser") return { head: `${me} waits for the Browser`, side: `${by ?? "Another bot"} has it, ${ago}`, text: `${by ?? "Another bot"} is on “${h.by.title}” in it. Its pages share their sign-ins and saved data, so ${me} goes next, by itself.`, first: `Let ${me} go first` };
  return { head: `${me} waits for ${projectSaid(h.project) ?? "the project"}`, side: by ? `${by} is in it` : "You are in it", text: `“${h.by.title}” works in the folder itself, and there are no commits to make a copy from. ${me} goes next, by itself.`, first: undefined };
}
/** The same in a bot's row: "Waits: Pilot has the Browser". */
export const holdLine = (h: BotHold, bots: readonly Pick<Bot, "id" | "name">[]) => {
  const by = bots.find((b) => b.id === h.by.botId)?.name;
  return h.what === "browser" ? `Waits: ${by ?? "another bot"} has the Browser` : `Waits: ${by ? `${by} is` : "you are"} in ${projectSaid(h.project) ?? "the folder"}`;
};

/** The line over a move to the backup, or back, by the plan's name ("Claude plan"), or the tool's where its model has none; the model's mark and name follow it. */
export function movedWords(it: Pick<Moved, "from" | "to" | "why" | "percent" | "back">, providers: readonly ProviderInfo[] = []): string {
  const own = it.back ? it.to : it.from;
  const plan = planWord(own);
  const tool = toolWord({ agent: own }, providers);
  if (it.back) return `${plan ? `${plan} has room again` : `Tries ${tool} again`} · back on`;
  return `${plan ? `${plan} ${it.why === "limit" ? "is used up" : `at ${it.percent ?? 90}%`}` : `${tool} is at its limit`} · now on`;
}
/** "Back on Tuesday", "Back today, 18:00", or that it comes back when there is room. `agent`: its own model, which may have no plan to wait for. */
export function backWords(on: Pick<OnBackup, "until">, now = Date.now(), agent?: string): string {
  if (!on.until || on.until <= now) return !agent || planWord(agent) ? "Back when its plan has room" : "Tries its own model again within the hour";
  const day = dayOf(on.until, now);
  return day === "today" || day === "tomorrow" ? `Back ${day}, ${clockOf(on.until)}` : `Back on ${day}`;
}
/** The Usage row: the window that matters (the fullest; one that has reset counts as empty), how full, and when it starts again. */
export function usageRow(windows: readonly LimitWindow[], now = Date.now()): { percent: number; line: string } | undefined {
  const live = windows.map((w) => (w.resetsAt !== undefined && w.resetsAt <= now ? { ...w, usedPercent: 0, resetsAt: undefined } : w));
  const w = [...live].sort((a, b) => b.usedPercent - a.usedPercent)[0];
  if (!w) return undefined;
  const label = /week/i.test(w.label) ? "Weekly limit" : /limit/i.test(w.label) ? w.label : `${w.label} limit`;
  const day = w.resetsAt ? dayOf(w.resetsAt, now) : "";
  return { percent: Math.round(Math.max(0, Math.min(100, w.usedPercent))), line: w.resetsAt ? `${label} resets ${day === "today" ? `at ${clockOf(w.resetsAt)}` : `${/^\d/.test(day) ? "on " : ""}${day}`}` : label };
}

/** What a bot at its week's cap has done, in its row, Inbox and its card: on a model with no plan it is tokens, not a part of one. */
export const capWords = (agent: string | undefined) => (!agent || planWord(agent) ? "reached its part of your plan" : "reached its tokens for the week");
/** The card's words while a bot is at its week's cap and the person hasn't said what then (contracts capAsks). */
export function capCard(bot: Pick<Bot, "id" | "name" | "wakeCap" | "wakeWeek" | "capGo" | "capWait"> & Partial<Pick<Bot, "agent" | "telegram">>, routines: readonly { botId: string }[], now = Date.now()) {
  if (!capAsks(bot, routines, now)) return undefined;
  const cap = bot.wakeCap ?? WAKE_BOT_WEEK;
  const used = `${tokenWords(cap)} tokens, the most you allowed for a week.`;
  // Replies to customers count to the same week, and stop with it: that is what the person has to know first.
  const text = !answersCustomers(bot) ? `Its wakes used ${used} Its routines wait until Monday; it still answers you.` : routines.some((r) => r.botId === bot.id) ? `It used ${used} It writes customers no replies until Monday, and its routines wait too; it still answers you.` : `It used ${used} It writes customers no replies until Monday; it still answers you.`;
  return { head: `${bot.name} ${capWords(bot.agent)}`, side: "This week", text };
}
/** The week's cap on the page: how it stands. */
export function capLine(bot: Pick<Bot, "wakeCap" | "wakeWeek" | "capGo">, now = Date.now()): { text: string; tone?: "warn" } {
  const week = weekFrom(now);
  const used = bot.wakeWeek && sameWeek(bot.wakeWeek.from, week) ? bot.wakeWeek.tokens : 0;
  const cap = bot.wakeCap ?? WAKE_BOT_WEEK;
  if (sameWeek(bot.capGo, week)) return { text: "Goes on this week" };
  return used >= cap ? { text: "Reached", tone: "warn" } : { text: `${tokenWords(used)} used` };
}
/** The plan card's head: "Your Claude plan, this week". */
export const sharesHead = (s: Pick<PlanShares, "plan" | "label">) => `Your ${s.plan}, ${/week/i.test(s.label) ? "this week" : /month/i.test(s.label) ? "this month" : s.label.toLowerCase()}`;

/** What a check printed, for a person: a JSON object as its values by name, one line; words as they are. */
export function saidPlain(said: string): string {
  try {
    const v = JSON.parse(said) as unknown;
    const one = Array.isArray(v) ? v[0] : v;
    if (one && typeof one === "object") {
      const out = Object.entries(one as Record<string, unknown>).filter(([k, x]) => k !== "wakeAgent" && (typeof x === "string" || typeof x === "number" || typeof x === "boolean") && x !== "" && !/^https?:/.test(String(x)));
      return out.map(([k, x]) => `${k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}: ${/^[A-Z_]{3,}$/.test(String(x)) ? String(x).toLowerCase().replace(/_/g, " ") : String(x)}`).join(", ");
    }
  } catch {
    // Not JSON: its own words.
  }
  return said.replace(/\s+/g, " ").trim();
}
/** Test now's line: what it saw, and what the bot would do about it. */
export function testWords(t: CheckTest, name: string, watch: boolean): string {
  const said = saidPlain(t.said);
  if (!t.ok) return `Test: it failed. ${said}`;
  if (!t.wakes) return `Test: ${said ? `${said}. ` : "nothing there now. "}${name} would stay quiet.`;
  return watch ? `Test: ${said}. ${name} would wake now.` : `Test: ${said}. ${name} wakes when this changes.`;
}

/**
  What a bot's row says before its own line (words.ts botLine), when something here holds it: paused with all (and what waits), a
  turn stopped as stuck, or something another one has. Nothing otherwise.
*/
export function safetyLine(bot: Pick<Bot, "id" | "stuck">, o: { pause?: BotsPause; holds?: readonly BotHold[]; bots?: readonly Pick<Bot, "id" | "name">[]; tasks?: readonly BotTask[] }): { text: string; tone?: "warn" } | undefined {
  if (o.pause) {
    const waits = o.tasks?.find((t) => t.botId === bot.id && !t.helper && t.state === "working") ?? o.tasks?.find((t) => t.botId === bot.id && !t.helper && t.state === "line");
    return { text: waits ? `Paused · ${waits.title} waits` : "Paused" };
  }
  if (bot.stuck) return { text: "Stopped: no progress", tone: "warn" };
  const h = o.holds?.find((x) => x.botId === bot.id);
  return h ? { text: holdLine(h, o.bots ?? []) } : undefined;
}
