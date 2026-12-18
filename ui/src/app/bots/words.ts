/*
  How a bot stands and what its rows say, worked out from the engine's state alone: its face's state, the one line under its
  name in the Bots list, the words of a piece of its work, and which bots are listed at all. No React and no alias imports here,
  so plain Node can test it (engine/test/bots-ui.test.ts).
*/
import type { Bot, BotTask, Thread } from "../../../../contracts/src/index.ts";
import { asksYou, endWords, markStateOf, reviewHeld, type MarkState } from "../session-state.ts";
import type { FaceState } from "./faces.ts";

/** The bots the lists show and the pickers offer: not the deleted ones, whose names stay only on the work they did. */
export const liveBots = (bots: readonly Bot[]) => bots.filter((b) => !b.retired);
/** A bot by id, a deleted one included, for the face and name on its old work. */
export const botById = (bots: readonly Bot[], id: string | undefined) => (id ? bots.find((b) => b.id === id) : undefined);

/** "13:05", as the rows write a time. */
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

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

/** What came back stays the row's line for this long; after it the row says its job again. */
export const CAME_BACK_MS = 24 * 3600_000;

/**
  The face's state: it asks you (needs), you paused it (asleep), its chat or its work is at it (working), work it started came
  back done and you haven't read its chat since (glad), else awake.
*/
export function botState(bot: Bot, chat: Thread | undefined, tasks: readonly BotTask[], threads: readonly Thread[] = []): FaceState {
  if (botAsks(chat)) return "needs";
  if (bot.paused) return "asleep";
  if (chat?.status === "running") return "working";
  const going = workingTask(bot, tasks);
  if (going) {
    const t = going.threadId ? threads.find((x) => x.id === going.threadId) : undefined;
    // Work that waits on you in its own session is the session's to say; the bot itself is still at it.
    if (!t || t.status === "running" || t.status === "idle" || asksYou(t) || t.agentsAtWork) return "working";
  }
  const last = lastEnded(bot, tasks);
  if (chat?.unread && last?.state === "done") return "glad";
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
  The row's second line, the first of these that holds: the question it asks (with the Asks tag), Paused, what its chat does now,
  the work it is at, the last thing that came back (for a day), its job's first line, else that it is getting to know its job.
*/
export function botLine(bot: Bot, chat: Thread | undefined, tasks: readonly BotTask[], o: { now?: number; at?: (ms: number) => string } = {}): { text: string; asks?: true; tone?: "warn" | "danger" } {
  const now = o.now ?? Date.now();
  if (chat && botAsks(chat)) return { text: chat.asking?.text || "Waits for your answer", asks: true };
  if (bot.paused) return { text: "Paused" };
  if (chat) {
    const end = endWords(chat, o.at ?? hhmm);
    if (end && chat.status !== "running") return end;
    if (chat.status === "running") return { text: chat.doing?.text || "Writing to you" };
  }
  const going = workingTask(bot, tasks);
  if (going) return { text: `Working on ${going.title}` };
  const last = lastEnded(bot, tasks);
  if (last && now - (last.endedAt ?? 0) < CAME_BACK_MS) return { text: `${ENDED[last.state as keyof typeof ENDED]}: ${last.title}` };
  const job = jobLine(bot.job);
  return { text: job || "Getting to know its job" };
}

/**
  How one piece of its work stands, in words for its row in the chat and on its page, live from the task and its session:
  "Waiting after …", "Working", "Asks you", "Out of plan until 13:05", "Ready for you", "Landed", "Failed", "Stopped".
*/
export function taskWords(task: BotTask, thread: Thread | undefined, at: (ms: number) => string = hhmm): string {
  if (task.state === "line") {
    const after = task.after?.trim();
    return after ? `Waiting ${/^after\b/i.test(after) ? `after${after.slice(5)}` : `for ${after}`}` : "Waiting";
  }
  if (task.state === "working") {
    if (thread?.status === "waiting" && !reviewHeld(thread)) return "Asks you";
    if (thread?.status === "limited") return thread.limit?.until ? `Out of plan until ${at(thread.limit.until)}` : "Out of plan";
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
  if (thread) return markStateOf(thread, { busy: thread.status === "running" || Boolean(thread.agentsAtWork) });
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
  return `You said so, ${new Date(m.at).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`;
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
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) });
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

/** How many bots the sidebar shows before a quiet "N more" row, so many bots never push Sessions away. */
export const BOTS_SHOWN = 6;
/**
  The bots the sidebar shows, in their order: the first six, and besides them any that asks you something and the open one;
  the rest wait behind "N more" until it is opened (`all`).
*/
export function shownBots(live: readonly Bot[], asks: (b: Bot) => boolean, open: string | null | undefined, all: boolean): { shown: Bot[]; more: number } {
  if (all || live.length <= BOTS_SHOWN) return { shown: [...live], more: 0 };
  const shown = live.filter((b, i) => i < BOTS_SHOWN || asks(b) || b.id === open);
  return { shown, more: live.length - shown.length };
}

/** What the chat's live region says as a turn of the bot ends: its words cut to about 200 characters, or why it ended. */
export function saidWords(name: string, chat: Pick<Thread, "status" | "asking" | "limit">, items: readonly { kind: string; text?: string; status?: string }[]): string {
  if (chat.status === "waiting") return `${name} asks: ${chat.asking?.text ?? "it waits for your answer"}`;
  if (chat.status === "limited") return chat.limit?.until ? `${name} is out of plan until ${hhmm(chat.limit.until)}` : `${name} is out of plan`;
  if (chat.status === "error") return `${name} ran into a problem`;
  const mark = items.findLast((x) => x.kind === "turn");
  if (mark?.status === "stopped") return `${name} stopped`;
  const words = (items.findLast((x) => x.kind === "text")?.text ?? "").replace(/\s+/g, " ").trim();
  if (!words) return `${name} answered`;
  return words.length > 200 ? `${name}: ${words.slice(0, 199).replace(/\s+\S*$/, "")}…` : `${name}: ${words}`;
}
