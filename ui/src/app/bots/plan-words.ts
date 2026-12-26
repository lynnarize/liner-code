/*
  How a plan in a bot's own chat stands and what its card says (BotPlan), what waits for you to land, and what went between bots
  (BotAsk with `origin`), worked out from the engine's state alone. No React and no alias imports here, so plain Node can test it
  (engine/test/bots-plan-ui.test.ts).
*/
import type { Bot, BotAsk, BotPlan, BotTalk, BotTask, PlanRow, Thread } from "../../../../contracts/src/index.ts";
import { stoppedAt, GROUP_HOPS_MAX, rowKey } from "../../../../contracts/src/bots.ts";
import { waitsAnswer, type MarkState } from "../session-state.ts";
import { joinNames } from "./groups.ts";
import { botById, taskMark, taskWords } from "./words.ts";
import { hhmm } from "../when.ts";

const threadOf = (t: BotTask | undefined, threads: readonly Thread[]) => (t?.threadId ? threads.find((x) => x.id === t.threadId) : undefined);

/** The plan's pieces, and the newest of each row: Try again and a helper make another for the same row. */
export const planTasks = (plan: Pick<BotPlan, "id">, tasks: readonly BotTask[]) => tasks.filter((t) => t.planIn !== undefined && t.planId === plan.id);
export function rowTask(plan: Pick<BotPlan, "id">, row: Pick<PlanRow, "who" | "botId">, tasks: readonly BotTask[]): BotTask | undefined {
  const head = `g-${plan.id}-${rowKey(row)}`;
  return planTasks(plan, tasks)
    .filter((t) => t.key === head || t.key.startsWith(`${head}-`))
    .reduce<BotTask | undefined>((a, t) => (!a || t.createdAt >= a.createdAt ? t : a), undefined);
}

/** Whether a piece changed files that wait for you to land them: ended done, in a copy of its own, not landed or pushed yet. A piece that read, or changed nothing itself, has nothing to land. */
export const waitsForLand = (t: BotTask, thread: Thread | undefined) => t.state === "done" && !t.inFolder && !t.landed && !t.pushed && !t.on && !thread?.work?.reads && (thread?.toReview ?? 0) > 0 && Boolean(thread?.worktree);
/** The rows with each after the row it waits for, else as the bot gave them: the order their work lands in, as a check holds the change it read. */
export function waitOrder(rows: readonly PlanRow[]): PlanRow[] {
  const out: PlanRow[] = [];
  const add = (r: PlanRow, seen: readonly string[]) => {
    if (out.includes(r) || seen.includes(rowKey(r))) return;
    const on = r.after ? rows.find((x) => rowKey(x) === r.after) : undefined;
    if (on) add(on, [...seen, rowKey(r)]);
    out.push(r);
  };
  for (const r of rows) add(r, []);
  return out;
}
/** Which of these the press can land, in order: one that waits only for another here to land first goes after it. */
export function canLand<T extends { id: string }>(list: readonly T[], facts: Record<string, { can: boolean; needs?: string } | undefined>): T[] {
  const ok: T[] = [];
  for (const t of list) if (facts[t.id]?.can || (facts[t.id]?.needs !== undefined && ok.some((x) => x.id === facts[t.id]!.needs))) ok.push(t);
  return ok;
}
/** The plans of a bot with something to land, finished or with nothing left that goes on without you, newest first, each with those pieces in the order they land. */
export function toLand(botId: string, plans: readonly BotPlan[], tasks: readonly BotTask[], threads: readonly Thread[]): { plan: BotPlan; list: BotTask[] }[] {
  return plans
    .filter((p) => p.botId === botId && p.state === "started" && (p.ended !== undefined || p.stood !== undefined))
    .map((plan) => ({ plan, list: waitOrder(plan.rows).flatMap((r) => rowTask(plan, r, tasks) ?? []).filter((t) => waitsForLand(t, threadOf(t, threads))) }))
    .filter((x) => x.list.length > 0)
    .reverse();
}

/**
  What a bot's plan needs of you, for the amber on its face in the lists and wherever else a bot shows that it needs you: `start`
  while a plan waits for Start (not once you said Not now), `land` while a finished plan, or one whose rest waits for you, has something to land, else nothing.
  Nothing for a bot that moved to another computer (Bot.lives): its presses are there, and its row here opens it there.
*/
export function planNeeds(bot: Pick<Bot, "id" | "lives">, plans: readonly BotPlan[], tasks: readonly BotTask[], threads: readonly Thread[]): "start" | "land" | undefined {
  if (bot.lives) return undefined;
  const botId = bot.id;
  if (plans.some((p) => p.botId === botId && p.state === "asking")) return "start";
  return toLand(botId, plans, tasks, threads).length ? "land" : undefined;
}
/** The line under a bot's name in a list while its plan needs you. */
export const planNeedsWords = (need: "start" | "land" | undefined) => (need === "start" ? "Start like this?" : need === "land" ? "Done, ready to land" : undefined);

/** What a row of the card says and offers. `act`: the one press it has besides opening its session. */
export type PlanRowView = {
  key: string;
  row: PlanRow;
  bot?: Bot;
  title: string;
  /** Under the title: whose it is, and before Start what it will wait for. */
  who: string;
  state: string;
  mark?: MarkState;
  tone?: "warn";
  thread?: string;
  /** Before Start: the x leaves it out, or Bring back. After: `again` on a failure, `helper` on one that is held up, `drop` on one still in line, `model` on one that asks which model it may use. */
  acts: ("out" | "back" | "again" | "helper" | "drop" | "model")[];
  task?: BotTask;
};

/** The state of a piece on the card, short: the row has its title and its bot already. */
function stateOf(task: BotTask, thread: Thread | undefined, o: { bot?: Bot; waits?: string; held: boolean }): string {
  if (task.on && !thread) return `On ${task.on}`;
  if (o.held && task.state === "working") return "Stopped";
  // Held by something other than this chat's Stop, or waiting its turn after Go on: it goes on by itself.
  if (task.held && task.state === "working") return "On hold";
  if (task.state === "line") {
    if (o.waits) return `Waits for ${o.waits}`;
    if (o.held) return "Stopped";
    if (task.ask) return taskWords(task, thread);
    if (task.after?.startsWith("Resume")) return "Paused";
    if (o.bot?.paused) return `${o.bot.name} is paused`;
    if (task.after?.endsWith(", its own job")) return "After its own work";
    return "In line";
  }
  if (task.state === "done") return task.landed ? "Landed" : task.pushed ? "Pushed" : waitsForLand(task, thread) ? "Ready to land" : "Done";
  return taskWords(task, thread, hhmm);
}
function markOf(task: BotTask, thread: Thread | undefined, held: boolean): MarkState {
  if (task.state === "line") return task.ask && !held ? "needs" : "new";
  if ((held || task.held) && task.state === "working") return "stopped";
  if (task.state === "done") return waitsForLand(task, thread) ? "ready" : "done";
  if (task.state === "working") return taskMark(task, thread);
  return task.state === "failed" ? "problem" : "stopped";
}

/** The rows of a plan's card as they stand now. */
export function planRows(plan: BotPlan, o: { bots: readonly Bot[]; tasks: readonly BotTask[]; threads: readonly Thread[]; talk?: BotTalk }): PlanRowView[] {
  const open = plan.state === "asking" || plan.state === "later";
  const held = o.talk?.heldBy !== undefined && !plan.ended;
  const nameOf = (r: Pick<PlanRow, "who" | "botId"> | undefined) => (!r ? "" : r.who === "helper" ? "the helper" : (botById(o.bots, r.botId)?.name ?? "a bot you deleted"));
  return plan.rows.map((row) => {
    const bot = row.who === "bot" ? botById(o.bots, row.botId) : undefined;
    const name = row.who === "helper" ? "A helper" : nameOf(row);
    const base = { key: rowKey(row), row, ...(bot ? { bot } : {}), title: row.title };
    const on = row.after ? plan.rows.find((r) => rowKey(r) === row.after) : undefined;
    if (open) return { ...base, who: on && !on.out ? `${name}, once ${nameOf(on)} is done` : name, state: "", acts: [row.out ? ("back" as const) : ("out" as const)] };
    if (row.out) return { ...base, who: name, state: plan.state === "started" ? "Left out" : "", acts: [] };
    const task = rowTask(plan, row, o.tasks);
    if (plan.state !== "started" || !task) return { ...base, who: name, state: plan.state !== "started" ? "" : plan.ended || !bot ? "Gone" : "Starting", acts: [] };
    const thread = threadOf(task, o.threads);
    const waited = on && !on.out ? rowTask(plan, on, o.tasks) : undefined;
    // One with no work any more lost it with its bot, which you deleted: what waits for it waits still.
    const waits = task.state === "line" && on && !on.out && waited?.state !== "done" ? (waited?.helper ? "the helper" : nameOf(on)) : undefined;
    const askedModel = task.state === "line" && Boolean(task.ask) && !waits && !held;
    const limited = task.state === "working" && thread?.status === "limited";
    const helped = task.helper && row.who === "bot";
    const failed = task.state === "failed" || task.state === "gone" || (task.state === "stopped" && !task.stoppedBy);
    const acts: PlanRowView["acts"] = held || plan.ended && !failed ? [] : failed ? (row.who === "helper" || (bot && !bot.retired && !bot.lives) ? ["again"] : []) : !task.helper && ((task.state === "line" && !waits && bot?.paused) || limited) ? ["helper"] : askedModel ? ["model", "drop"] : task.state === "line" ? ["drop"] : [];
    const asks = task.state === "working" && !held && (thread?.status === "waiting" || thread?.status === "error" || Boolean(thread && waitsAnswer(thread)));
    return { ...base, who: helped ? `A helper, for ${name}` : name, state: stateOf(task, thread, { bot, waits, held }), mark: markOf(task, thread, held), ...(task.state === "failed" || asks || askedModel ? { tone: "warn" as const } : {}), ...(thread ? { thread: thread.id } : {}), acts, task };
  });
}

/** Why a bot's chat holds what it began: your Stop, or the count. */
export const heldNote = (talk: BotTalk | undefined) => (talk?.heldBy === "count" ? `Stopped after ${stoppedAt(talk)} messages between bots. Go on when you're ready.` : "");

/** The same under the bot's name in a list, where a plan you stopped is said too: its card, which has Go on, isn't in sight there. */
export const heldLine = (talk: BotTalk | undefined) => (talk?.heldBy === "you" ? "Stopped until you press Go on" : heldNote(talk));

/** The card's right end: the project before Start, then how the whole of it stands. */
export function planHead(plan: BotPlan, o: { project?: string; rows: readonly PlanRowView[]; talk?: BotTalk; at?: (ms: number) => string }): string {
  const at = o.at ?? hhmm;
  if (plan.state === "asking") return o.project ?? "";
  if (plan.state === "later") return "Not started";
  if (plan.ended) {
    const landed = o.rows.flatMap((r) => (r.task?.landed ? [r.task.landed.at] : []));
    return landed.length && !o.rows.some((r) => r.mark === "ready") ? `Landed ${at(Math.max(...landed))}` : `Finished ${at(plan.ended)}`;
  }
  if (o.talk?.heldBy) return "Stopped";
  return plan.started ? `Started ${at(plan.started)}` : "";
}

export const NOTHING_IN = "There is nothing to start with those left out.";
/** The quiet line under the rows before Start: what is left out of the copies, or that there are none; why Start is off comes first. */
export function planNoteWords(plan: BotPlan, facts: { left: number; noCommits: boolean } | null | undefined, project: string | undefined, lead: Pick<Bot, "name" | "paused"> | undefined, talk: BotTalk | undefined): string {
  if (plan.state !== "asking" && plan.state !== "later") return plan.ended ? "" : heldNote(talk);
  if (!project) return "Its project is gone, so it can't start.";
  if (plan.rows.every((r) => r.out)) return NOTHING_IN;
  if (lead?.paused) return `${lead.name} is paused. Turn it on to start this.`;
  if (talk?.heldBy) return "What this chat started is stopped. Go on first, then start this.";
  if (facts?.noCommits) return `${project} has no commits yet, so this works in the folder itself, one at a time.`;
  const n = facts?.left ?? 0;
  if (n > 0) return `${n} ${n === 1 ? "file" : "files"} you haven't committed won't be in the copies.`;
  return plan.state === "later" ? "Press Start whenever you're ready." : "";
}
/** Whether Start can be pressed: something is in, the project is there, the lead is on, its chat isn't stopped, and the card has said where the work goes. */
export const canStart = (plan: BotPlan, facts: { left: number; noCommits: boolean } | null | undefined, project: string | undefined, lead: Pick<Bot, "paused"> | undefined, talk: BotTalk | undefined) => Boolean(facts && project && !lead?.paused && !talk?.heldBy && plan.rows.some((r) => !r.out));

/** The plan whose card has Stop or Go on: the newest started one with work not ended. */
export const goingPlan = (botId: string, plans: readonly BotPlan[]) => plans.findLast((p) => p.botId === botId && p.state === "started" && !p.ended);

/* Ready to land. */

/** The pieces in words: "Add a week view and Write the release notes, in foreshore." */
export const landWhat = (list: readonly Pick<BotTask, "title">[], project: string | undefined) => `${joinNames(list.map((t) => t.title))}${project ? `, in ${project}` : ""}.`;
/** What the press lands, no more than it says: only the pieces that can. */
export const landButton = (can: number, all: number, verb: "Land" | "Push" = "Land") => (can < all ? `${verb} ${can} of ${all}` : all === 1 ? verb : all === 2 ? `${verb} both` : `${verb} all ${all}`);
/** The files and lines of all of it. A piece made on top of another in the list holds that one's change too, so it counts only its own (`own`, from what came back); so does one whose own files are all of it, as Land's count knows no lines of a new file. */
export function landSums(list: readonly { facts?: { files: number; added: number; removed: number }; own?: { count: number; added: number; removed: number }; onTop: boolean }[]) {
  return list.reduce(
    (n, x) => {
      const f = x.own && (x.onTop || x.own.count === x.facts?.files) ? { files: x.own.count, added: x.own.added, removed: x.own.removed } : (x.facts ?? { files: 0, added: 0, removed: 0 });
      return { files: n.files + f.files, added: n.added + f.added, removed: n.removed + f.removed };
    },
    { files: 0, added: 0, removed: 0 },
  );
}

/* What went between bots. */

/** Messages between bots' own chats, oldest first (a group's asks are its own). */
export const direct = (asks: readonly BotAsk[]) => asks.filter((a) => a.groupId === undefined).sort((x, y) => x.createdAt - y.createdAt);
/** Whether a chat has something going between bots that began in it: what Stop over its box stops when no plan's card has one. */
export const talking = (botId: string, asks: readonly BotAsk[]) => direct(asks).filter((a) => a.origin === botId && (a.state === "waiting" || a.state === "asking" || a.state === "relaying"));
/** Who it waits for, for that Stop's line. */
export const waitingFor = (botId: string, asks: readonly BotAsk[], bots: readonly Bot[]) => joinNames([...new Set(talking(botId, asks).filter((a, _i, all) => !all.some((x) => x.parent === a.id)).map((a) => botById(bots, a.to)?.name ?? "a bot"))]);

/** What was said between two bots, both ways, as it was said: each message, then its answer. */
export function pairSaid(asks: readonly BotAsk[], a: string, b: string): { id: string; by: string; text: string; ask: BotAsk; answer?: true }[] {
  return direct(asks)
    .filter((x) => (x.from === a && x.to === b) || (x.from === b && x.to === a))
    .flatMap((x) => [{ id: x.id, by: x.from, text: x.text, ask: x, at: x.createdAt }, ...(x.answer ? [{ id: `${x.id}-a`, by: x.to, text: x.answer, ask: x, at: x.endedAt ?? x.createdAt, answer: true as const }] : [])])
    .sort((x, y) => x.at - y.at)
    .map(({ at: _at, ...x }) => x);
}

/** The chain a message is part of, from the one it began with: every message and answer in the order it was said. */
export function chainOf(asks: readonly BotAsk[], id: string): { from: string; to: string; text: string; id: string }[] {
  const all = direct(asks);
  let first = all.find((a) => a.id === id);
  for (let up = first; up; up = up.parent ? all.find((a) => a.id === up!.parent) : undefined) first = up;
  if (!first) return [];
  const list = [first];
  for (const a of list) list.push(...all.filter((x) => x.parent === a.id && !list.includes(x)));
  return list
    .flatMap((a) => [{ id: a.id, from: a.from, to: a.to, text: a.text, at: a.createdAt }, ...(a.answer ? [{ id: `${a.id}-a`, from: a.to, to: a.from, text: a.answer, at: a.endedAt ?? a.createdAt }] : [])])
    .sort((x, y) => x.at - y.at)
    .map(({ at: _at, ...x }) => x);
}
/** How far a chain was handed on: its longest line of hand-ons. */
export const handOns = (asks: readonly BotAsk[], id: string) => Math.max(0, ...chainOf(asks, id).map((x) => asks.find((a) => a.id === x.id)?.hop ?? 0));
export const handOnWords = (n: number) => `Passed along ${n === 1 ? "once" : n === 2 ? "twice" : `${n} times`}${n >= GROUP_HOPS_MAX ? ", the most before they ask you" : ""}.`;
/** The bots of a chain besides one: more than one, and the chain is worth a look of its own. */
export const chainOthers = (asks: readonly BotAsk[], id: string, but: string) => [...new Set(chainOf(asks, id).flatMap((x) => [x.from, x.to]))].filter((x) => x !== but);

/** How a message stands, after "Messaged Keel": nothing once it was answered. */
export function sentState(ask: BotAsk | undefined, to: Pick<Bot, "name" | "paused"> | undefined, held: boolean): string {
  if (!ask || ask.state === "answered") return "";
  if (ask.state === "dropped") return `No answer: ${ask.why ?? "it couldn't be asked"}`;
  if (held) return "Stopped";
  if (ask.state === "waiting") return to?.paused ? `${to.name} is paused` : "Not read yet";
  return ask.state === "relaying" ? "Looking into it" : "Answering";
}
