/*
  How a group chat stands and what its parts say (BotGroup: one lead bot and one helper), worked out from the engine's state
  alone: which groups the Bots list shows, the line under a group's name, how each row of the plan card and each piece of the
  group's work stands, and the words of the box while a plan waits or the group is held. No React and no alias imports here,
  so plain Node can test it (engine/test/bots-groups-ui.test.ts).
*/
import type { Bot, BotGroup, BotTask, GroupPlan, GroupRow, Thread } from "../../../../contracts/src/index.ts";
import { GROUP_BETWEEN_MAX } from "../../../../contracts/src/bots.ts";
import { botAsks, taskWords } from "./words.ts";

/** The groups the Bots list shows: not the ended ones, whose work stays under Sessions (Undo brings one back). */
export const liveGroups = (groups: readonly BotGroup[]) => groups.filter((g) => !g.ended);
/** A group by id, an ended one included, for the words on its old work. */
export const groupById = (groups: readonly BotGroup[], id: string | undefined) => (id ? groups.find((g) => g.id === id) : undefined);
/** The group whose chat this is (Thread.room). */
export const groupOfChat = (groups: readonly BotGroup[], chat: Pick<Thread, "id" | "room"> | undefined) => (chat?.room ? groups.find((g) => g.id === chat.room) : undefined);

/** The group's work, every plan's. */
export const groupTasks = (g: Pick<BotGroup, "id">, tasks: readonly BotTask[]) => tasks.filter((t) => t.groupId === g.id);
/** The piece of work a row of this plan became at Start, if it did. */
export const rowTask = (g: Pick<BotGroup, "id">, plan: Pick<GroupPlan, "id">, who: GroupRow["who"], tasks: readonly BotTask[]) => tasks.find((t) => t.groupId === g.id && t.planId === plan.id && (who === "helper" ? Boolean(t.helper) : !t.helper));
/** Whether any of the group's work is working or in line and not held: Stop all work has something to stop. */
export const groupGoing = (g: Pick<BotGroup, "id">, tasks: readonly BotTask[]) => tasks.some((t) => t.groupId === g.id && !t.held && (t.state === "working" || t.state === "line"));
/** A plan the person hasn't pressed Start on: it can still change, and the box asks "Start like this?". */
export const planWaits = (g: Pick<BotGroup, "plan" | "state" | "ended">) => Boolean(g.plan && !g.plan.started && !g.ended && g.state === "plan");
/** Whether anything is left to start: Start is off with every row that has work left out. */
export const canStart = (plan: Pick<GroupPlan, "rows" | "started"> | undefined) => Boolean(plan && !plan.started && plan.rows.some((r) => r.title && !r.out));

/**
  How one piece of a group's work stands, in the words its row in the group chat and its line on the plan card say: "In line",
  "Working", "Waiting on you", "Stopped" (held by Stop, or ended so), "Done", "Ready for you", "Landed", "Failed".
*/
export function groupTaskWords(task: BotTask, thread: Thread | undefined, at?: (ms: number) => string): string {
  if (task.held && (task.state === "working" || task.state === "line")) return "Stopped";
  if (task.state === "line") return "In line";
  const w = taskWords(task, thread, at);
  return w === "Asks you" ? "Waiting on you" : w;
}

/**
  A row of the plan card, how it stands: before Start nothing (its part says what it will do), after Start its work's words, or
  "Leads" for the lead's row with no work of its own, and "Left out" for a row the person left out.
*/
export function rowState(row: GroupRow, task: BotTask | undefined, thread: Thread | undefined, started: boolean): string {
  if (!started) return "";
  if (row.out) return "Left out";
  if (!row.title) return row.who === "lead" ? "Leads" : "";
  return task ? groupTaskWords(task, thread) : "Starting";
}

/** Why the group is held, as the box's head and the list's line say it. */
export const heldWords = (g: Pick<BotGroup, "heldBy">) => (g.heldBy === "count" ? `Stopped after ${GROUP_BETWEEN_MAX} messages between bots` : "Stopped by you");

/**
  The line under a group's name in the Bots list, the first of these that holds: the lead's question to you (with the Asks tag),
  a plan that waits for Start (with the Asks tag), that its lead is paused, that it is held, its work going and in line, work
  ready for you to land, Done once the newest plan's work has all ended, what its chat does now, else Quiet.
*/
export function groupLine(g: BotGroup, lead: Bot | undefined, chat: Thread | undefined, tasks: readonly BotTask[], threads: readonly Thread[]): { text: string; asks?: true; tone?: "warn" } {
  const name = lead?.name ?? "The lead";
  if (chat && botAsks(chat)) return { text: `${name} asks you something`, asks: true };
  if (planWaits(g)) return { text: "Start like this?", asks: true };
  if (lead?.paused) return { text: `${name} is paused` };
  if (g.state === "held") return { text: heldWords(g) };
  const mine = groupTasks(g, tasks);
  const working = mine.filter((t) => t.state === "working" && !t.held).length;
  const line = mine.filter((t) => t.state === "line" && !t.held).length;
  if (working || line) return { text: [working ? `${working} working` : "", line ? `${line} in line` : ""].filter(Boolean).join(", ") };
  const threadOf = (t: BotTask) => (t.threadId ? threads.find((x) => x.id === t.threadId) : undefined);
  if (mine.some((t) => taskWords(t, threadOf(t)) === "Ready for you")) return { text: "Done, ready for you" };
  // The newest plan's work has all ended and nothing waits for Land: Done, not Quiet.
  const newest = g.plan?.started ? mine.filter((t) => t.planId === g.plan?.id) : [];
  if (newest.length && chat?.status !== "running") return { text: "Done" };
  if (chat?.status === "running") return { text: chat.doing?.text || "Writing to you" };
  return { text: "Quiet" };
}

/**
  What the box says under "Start like this?": files left out of the copies (only when there are any), or that a project with no
  commits has the helper work in the folder itself. Nothing while the facts aren't in yet.
*/
export function startNote(facts: { left: number; noCommits: boolean } | null | undefined, project: string): string {
  if (!facts) return "";
  if (facts.noCommits) return `${project} has no commits, so the helper works in the folder itself.`;
  const n = facts.left;
  if (n > 0) return `${n} ${n === 1 ? "file" : "files"} you have not committed won't be in the copies.`;
  return "";
}

/** Why Start is off: every row with work is left out. */
export const NOTHING_TO_START = "Nothing to start. Bring a row back, or ask for another plan.";

/** The menu's note on how many messages went between the bots: it stops and asks at the limit. */
export const betweenWords = (between: number) => `It stops and asks you after ${GROUP_BETWEEN_MAX} messages between bots. ${Math.min(between, GROUP_BETWEEN_MAX)} so far.`;

/** The line a group's work shows in Sessions, and on its page: where it was asked for. */
export const fromWords = (g: Pick<BotGroup, "name"> | undefined) => (g ? `From ${g.name}` : undefined);

/** A group's work row's words in Sessions: "From <group>" in place of words that only say it works or ended; a question, a problem, files to review or a pull request keep theirs. */
export function fromGroupSaid<T extends { text: string; tone?: string; asks?: boolean; pr?: boolean }>(said: T, from: string | undefined): T {
  return from && !said.asks && !said.tone && !said.pr ? { ...said, text: from } : said;
}
