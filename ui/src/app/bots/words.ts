/*
  How a bot stands and what its rows say, worked out from the engine's state alone: its face's state, the one line under its
  name in the Bots list, the words of a piece of its work, and which bots are listed at all. No React and no alias imports here,
  so plain Node can test it (engine/test/bots-ui.test.ts).
*/
import type { Bot, BotPlan, BotRoutine, BotTalk, BotTask, Thread } from "../../../../contracts/src/index.ts";
import { outWords, stillGoes, teamWaits } from "../../../../contracts/src/index.ts";
import { capAsks } from "../../../../contracts/src/wakes.ts";
import { asksYou, endWords, markStateOf, reviewHeld, type MarkState } from "../session-state.ts";
import type { FaceState } from "./faces.ts";
import { afterWords } from "./after-words.ts";
import { appAskLine } from "./apps/app-words.ts";
import { heldLine, planNeeds, planNeedsWords } from "./plan-words.ts";
import { capWords, safetyLine } from "./safety-words.ts";
import { calmWords, waitWords } from "./telegram/customer-words.ts";
import { locale } from "../lang.ts";
import { andList } from "../list-words.ts";
import { hhmm, whenText } from "../when.ts";

/** The bots the lists show and the pickers offer: not the deleted ones, whose names stay only on the work they did. */
export const liveBots = (bots: readonly Bot[]) => bots.filter((b) => !b.retired);
/** A bot by id, a deleted one included, for the face and name on its old work. */
export const botById = (bots: readonly Bot[], id: string | undefined) => (id ? bots.find((b) => b.id === id) : undefined);

/** Its chat asks you something: a question it left open there. A problem or its plan's limit isn't a question, and says so in its own words. */
export const botAsks = (chat: Thread | undefined) => Boolean(chat && chat.status === "waiting" && !reviewHeld(chat));

/**
  Its work that is going now, and the next in line. A group's helper work carries the lead's id (BotTask.helper) but is the
  helper's, a plain session: never the lead's own row, face or page.
*/
export const workingTask = (bot: Bot, tasks: readonly BotTask[]) => tasks.find((t) => t.botId === bot.id && !t.helper && t.state === "working");
export const tasksOf = (bot: Bot, tasks: readonly BotTask[]) => tasks.filter((t) => t.botId === bot.id && !t.helper);
/** Work that is going or waits in line, going first, then in the order it was asked for. */
export const goingTasks = (bot: Bot, tasks: readonly BotTask[]) =>
  tasksOf(bot, tasks)
    .filter((t) => t.state === "working" || t.state === "line")
    .sort((a, b) => (a.state === b.state ? a.createdAt - b.createdAt : a.state === "working" ? -1 : 1));
/** The last of its work that came back, by when it ended. */
export const lastEnded = (bot: Bot, tasks: readonly BotTask[]) =>
  tasksOf(bot, tasks)
    .filter((t) => t.state !== "working" && t.state !== "line" && t.endedAt)
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))[0];

/** Its work that waits on you in its own session, a step to allow or a question, with that session: its chat asks it too (BotCards.tsx WorkAsks). For the bot that leads a plan, a plain helper's as well. */
export const workAsks = (bot: Bot, tasks: readonly BotTask[], threads: readonly Thread[]): { task: BotTask; thread: Thread }[] =>
  tasks.flatMap((task) => {
    if (task.state !== "working" || task.held || !(task.helper ? task.planIn === bot.id : task.botId === bot.id && !task.groupId)) return [];
    const thread = threads.find((t) => t.id === task.threadId);
    return thread?.status === "waiting" && !reviewHeld(thread) ? [{ task, thread }] : [];
  });
/** A piece of work that waits for your answer about its model (BotTask.ask): its bot's row and face say so, as they do for a question; for a plan's piece the lead's, whose chat has the card you answer on. */
export const modelAsk = (bot: Bot, tasks: readonly BotTask[]) => tasks.find((t) => (t.planIn ?? t.botId) === bot.id && !t.helper && t.state === "line" && t.ask);
/** Its customers on Telegram who wait for you, and its offer to connect: both stand on a card in its chat, on the computer it lives on. */
const customersAsk = (bot: Bot) => !bot.lives && Boolean(waitWords(bot.customersWait) || bot.telegramAsk);
/** A question of the bot's own: in its chat, or on a card there (which model a piece of its work should use, a skill it offers, what the bots it makes should think with, those it once suggested, something in an app of yours or on its computer, a customer who waits). */
const itsQuestion = (bot: Bot, chat: Thread | undefined, tasks: readonly BotTask[]) => Boolean(botAsks(chat) || modelAsk(bot, tasks) || bot.skillAsk || (bot.toolAsk && !bot.lives) || (bot.makeAsk && !bot.lives) || bot.teamAsk || (bot.appAsk && !bot.lives) || (bot.deskAsk && !bot.lives) || customersAsk(bot));
/** What else can hold a bot until you press: the messages between bots it began, and its routines with its week's part of the plan. */
export type Stops = { talks: readonly BotTalk[]; routines: readonly BotRoutine[]; now?: number };
const NO_STOPS: Stops = { talks: [], routines: [] };
/** The message limit stopped what its chat began: only your Go on starts it again. Your own Stop asks nothing of you. */
const atLimit = (bot: Bot, h: Stops) => h.talks.find((t) => t.botId === bot.id && t.heldBy === "count");
const atCap = (bot: Bot, h: Stops) => capAsks(bot, h.routines, h.now ?? Date.now());
/**
  Whether a bot waits for an answer of yours: a question of its own, a plan that waits for Start (plan-words.ts planNeeds), what it
  began stopped at the message limit until you press Go on, or its week's part of the plan used up with the card in its chat not
  answered. One test for its row, its face, Inbox and the rail, so none says another number. Work of a plan that is ready to land isn't here:
  each piece is a session, and that is under Ready.
*/
export const botWaits = (bot: Bot, chat: Thread | undefined, tasks: readonly BotTask[], plans: readonly BotPlan[], stops: Stops) => itsQuestion(bot, chat, tasks) || planNeeds(bot, plans, [], []) === "start" || (!bot.lives && (Boolean(atLimit(bot, stops)) || atCap(bot, stops)));
/** What its plan needs, for the line under its name in the lists; nothing while it asks something of its own, which goes first. */
export const planDot = (bot: Bot, chat: Thread | undefined, tasks: readonly BotTask[], plans: readonly BotPlan[], threads: readonly Thread[]) => (itsQuestion(bot, chat, tasks) ? undefined : planNeeds(bot, plans, tasks, threads));

/** What came back stays the row's line for this long; after it the row says its job again. */
export const CAME_BACK_MS = 24 * 3600_000;

/**
  The face's state: you paused it (asleep), its chat or its work is at it (working), else awake. One that asks you is awake too, also
  when it is paused or has work going: it is up, and waits for you.
*/
export function botState(bot: Bot, chat: Thread | undefined, tasks: readonly BotTask[], threads: readonly Thread[] = [], allPaused = false, plans: readonly BotPlan[] = [], stops = NO_STOPS): FaceState {
  // A skill it offers, the bots it makes and a plan wait for your yes, as a question does (their cards in the chat).
  if (botWaits(bot, chat, tasks, plans, stops)) return "awake";
  // Paused with all, it sleeps, unless it answers the person now.
  if (bot.paused || (allPaused && chat?.status !== "running")) return "asleep";
  if (chat?.status === "running") return "working";
  const going = workingTask(bot, tasks);
  // Work that is stopped with the rest of a plan is nobody at work.
  if (going && !going.held) {
    const t = going.threadId ? threads.find((x) => x.id === going.threadId) : undefined;
    // Work that waits on you in its own session is the session's to say; the bot itself is still at it.
    if (!t || t.status === "running" || t.status === "idle" || asksYou(t) || stillGoes(t)) return "working";
  }
  return "awake";
}

/** The first line of its job, cut to fit a row. */
export const jobLine = (job: string) => {
  const first = job.trim().split(/\n+/)[0]?.trim() ?? "";
  return first.length > 90 ? `${first.slice(0, 89).trimEnd()}…` : first;
};

/** The words of a piece of work that has ended, as the row and its card say it. */
const ENDED: Record<"done" | "failed" | "stopped" | "gone", string> = { done: "Done", failed: "Failed", stopped: "Stopped", gone: "Deleted" };

/**
  The row's second line, the first of these that holds: the question it asks or the customers who wait for you, what its plan needs of you
  (`plan`), Paused, what its chat does now, that what it began is stopped until you go on, the work it is at, the last thing that came back (for a day), how its customers on Telegram stand, its job's first line, else that it is getting to know its job.
  `tone` is for trouble alone (a problem, a plan that ran out): what it asks of you is said in words, in the grey of any other line (the owner, 2026-12-27).
*/
export function botLine(bot: Bot, chat: Thread | undefined, tasks: readonly BotTask[], o: { now?: number; at?: (ms: number) => string; plans?: readonly BotPlan[]; threads?: readonly Thread[]; talks?: readonly BotTalk[]; routines?: readonly BotRoutine[] } & Parameters<typeof safetyLine>[1] = {}): { text: string; asks?: true; /** Liner stopped it, and it asks only whether it may go on. */ stop?: "limit" | "cap"; plan?: "start" | "land"; /** Customers of its wait for you, not the bot itself. */ customers?: true; tone?: "warn" | "danger" } {
  const now = o.now ?? Date.now();
  if (chat && botAsks(chat)) return { text: chat.asking?.text || "Waits for your answer", asks: true };
  // A customer who waits goes before what the bot asks for itself.
  const customers = bot.lives ? undefined : waitWords(bot.customersWait);
  if (customers) return { text: customers, asks: true, customers: true };
  const waits = modelAsk(bot, tasks);
  if (waits?.ask) return { text: waits.ask.why === "stronger" ? "A stronger model?" : waits.ask.why === "every" || waits.ask.why === "gone" ? `Start “${waits.title}”?` : "Which model should I use?", asks: true };
  if (bot.skillAsk) return { text: `Make “${bot.skillAsk}” a skill?`, asks: true };
  if (bot.toolAsk && !bot.lives) return { text: `Install ${bot.toolAsk}?`, asks: true };
  if (bot.makeAsk && !bot.lives) return { text: `Which model for ${andList(bot.makeAsk.split(", "))}?`, asks: true };
  if (bot.teamAsk) return { text: "Make the bots I suggest?", asks: true };
  if (bot.appAsk && !bot.lives) return { text: appAskLine(bot.appAsk), asks: true };
  if (bot.deskAsk && !bot.lives) return { text: bot.deskAsk, asks: true };
  if (bot.telegramAsk && !bot.lives) return { text: "Connect Telegram?", asks: true };
  const plan = planDot(bot, chat, tasks, o.plans ?? [], o.threads ?? []);
  if (plan) return { text: planNeedsWords(plan)!, plan, ...(plan === "start" ? { asks: true as const } : {}) };
  // Stopped at the message limit, or at its week's part of the plan: it goes on only when you say so.
  const stops: Stops = { talks: o.talks ?? [], routines: o.routines ?? [], now };
  const limit = bot.lives ? undefined : atLimit(bot, stops);
  if (limit) return { text: heldLine(limit), asks: true, stop: "limit" };
  if (!bot.lives && atCap(bot, stops)) return { text: capWords(bot.agent).replace(/^./, (c) => c.toUpperCase()), asks: true, stop: "cap" };
  if (bot.paused) return { text: "Paused" };
  // Paused with all bots, stopped as stuck, or waiting for what another one has (safety-words.ts); its answer to the person now goes first.
  const held = chat?.status === "running" ? undefined : safetyLine(bot, { ...o, tasks });
  if (held) return held;
  if (chat) {
    const end = endWords(chat, o.at ?? hhmm);
    if (end && chat.status !== "running") return end;
    if (chat.status === "running") return { text: chat.doing?.text || "Writing to you" };
  }
  const going = workingTask(bot, tasks);
  // Stopped by you: said once for all it began, unless work of its own goes on.
  const stopped = going && !going.held ? "" : heldLine(o.talks?.find((t) => t.botId === bot.id));
  if (stopped) return { text: stopped };
  // Its session asks you something: its card is in the chat, so the row says it too.
  const [asks] = workAsks(bot, tasks, o.threads ?? []);
  if (asks) return { text: `Asks: ${asks.thread.asking?.text ?? asks.task.title}` };
  if (going) return { text: going.held ? `On hold: ${going.title}` : `Working on ${going.title}` };
  const last = lastEnded(bot, tasks);
  if (last && now - (last.endedAt ?? 0) < CAME_BACK_MS) return { text: `${ENDED[last.state as keyof typeof ENDED]}: ${last.title}` };
  // One that answers customers: how Telegram stands, while none of them waits.
  const calm = bot.lives ? undefined : calmWords(bot);
  if (calm) return calm;
  const job = jobLine(bot.job);
  return { text: job || "Getting to know its job" };
}

/**
  How one piece of its work stands, in words for its row in the chat and on its page, live from the task and its session:
  "Waiting after …", "Working", "Asks you", "Out of plan until 13:05", "Ready for you", "Landed", "Failed", "Stopped".
*/
export function taskWords(task: BotTask, thread: Thread | undefined, at: (ms: number) => string = hhmm): string {
  if (task.state === "line") {
    if (task.ask) return "Waits for your OK";
    const after = afterWords(task.after);
    if (!after) return "Waiting";
    // One that waits for work that failed says so itself, and "Waiting for" before it would say it twice.
    if (task.after!.startsWith("Waits for")) return after;
    const low = after.charAt(0).toLowerCase() + after.slice(1);
    return /^\s*after\b/i.test(task.after!) ? `Waiting ${low}` : `Waiting for ${after}`;
  }
  if (task.state === "working") {
    if (thread && ((thread.status === "waiting" && !reviewHeld(thread)) || teamWaits(thread))) return "Asks you";
    if (thread?.status === "limited") return `${outWords(thread.agent).replace(/^./, (c) => c.toUpperCase())}${thread.limit?.until ? ` until ${at(thread.limit.until)}` : ""}`;
    if (thread?.status === "error") return "Ran into a problem";
    return "Working";
  }
  if (task.landed) return "Landed";
  // Work that only read, or changed no file, has nothing to land: it is done, not waiting for you.
  if (task.state === "done") return thread?.toReview && !thread.work?.reads && !task.inFolder ? "Ready for you" : "Done";
  return ENDED[task.state];
}

/** The 3×3 mark a piece of work shows: its session's own once it has one, else waiting (new) or how it ended. */
export function taskMark(task: BotTask, thread: Thread | undefined): MarkState {
  if (thread) return markStateOf(thread, { busy: thread.status === "running" || stillGoes(thread) });
  if (task.state === "line") return "new";
  if (task.state === "working") return "working";
  return task.state === "done" ? "done" : task.state === "failed" ? "problem" : "stopped";
}

/** What the person is told about a copy as work starts: the files it left out, or that it works in the folder itself. */
export function copyNote(task: Pick<BotTask, "left" | "inFolder">): string | undefined {
  if (task.inFolder) return "Works in the folder itself: it has no commits to copy.";
  const n = task.left ?? 0;
  if (n > 0) return `${n} ${n === 1 ? "file" : "files"} you haven't committed ${n === 1 ? "isn't" : "aren't"} in its copy.`;
  return undefined;
}

/** "You said so, 2 December" or "Learned from Fix the login crash", for a line of its memory. */
export function memoryFrom(m: { by: "you" | "work"; from?: string; at: number }): string {
  if (m.by === "work") return m.from ? `Learned from ${m.from}` : "Learned from its work";
  return `You said so, ${new Date(m.at).toLocaleDateString(locale("en-GB"), { day: "numeric", month: "long" })}`;
}

/** Whether the person may still send to a bot's chat, and why not. */
export const sendBlock = (bot: Bot | undefined): string | undefined => (!bot ? "This bot was deleted." : bot.paused ? `${bot.name} is paused` : undefined);

/** A day line between messages of different days: "Today", "Yesterday", else "Tuesday 2 December". */
export function dayWords(at: number, now = Date.now()): string {
  const d = new Date(at);
  const n = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return whenText(at, locale("en-GB"), { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) });
}

/**
  The job editor against a job that changed while it was open (the bot's own change, another window). `base` is the job as the
  editor opened, `text` what is in it, `now` the job now. Nothing typed: it takes the new words (`take`). Something typed: the
  typed words stay, the change is said with the new job shown, and the button says "Save anyway". Save is off with nothing typed.
*/
export function jobEdit(base: string, text: string, now: string): { take?: string; changed: boolean; canSave: boolean; label: "Save" | "Save anyway" } {
  const typed = text.trim() !== base.trim();
  const changed = now.trim() !== base.trim();
  if (changed && !typed) return { take: now, changed: false, canSave: false, label: "Save" };
  return { changed, canSave: typed && text.trim() !== now.trim(), label: changed ? "Save anyway" : "Save" };
}

/** What the chat's live region says as a turn of the bot ends: its words cut to about 200 characters, or why it ended. */
export function saidWords(name: string, chat: Pick<Thread, "status" | "asking" | "limit"> & Partial<Pick<Thread, "agent">>, items: readonly { kind: string; text?: string; status?: string }[]): string {
  if (chat.status === "waiting") return `${name} asks: ${chat.asking?.text ?? "it waits for your answer"}`;
  if (chat.status === "limited") return `${name} is ${outWords(chat.agent)}${chat.limit?.until ? ` until ${hhmm(chat.limit.until)}` : ""}`;
  if (chat.status === "error") return `${name} ran into a problem`;
  const mark = items.findLast((x) => x.kind === "turn");
  if (mark?.status === "stopped") return `${name} stopped`;
  const words = (items.findLast((x) => x.kind === "text")?.text ?? "").replace(/\s+/g, " ").trim();
  if (!words) return `${name} answered`;
  return words.length > 200 ? `${name}: ${words.slice(0, 199).replace(/\s+\S*$/, "")}…` : `${name}: ${words}`;
}
