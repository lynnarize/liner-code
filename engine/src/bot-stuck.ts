/*
  A bot's turn that got stuck: nothing came from its tool for longer than what it is doing explains, so Liner stops it and says so
  in the bot's chat, with what it was at and Try again. Silence alone is no proof, so the time grows with what the driver last
  reported: a model that thinks (longer at a high effort), a step, a command that runs. A command is given half an hour, and as
  long again as it had been printing when that is more, so a long build that prints, or did a while ago, is never cut. A turn that
  waits on the person, or on something another bot has, is waiting, not stuck.

  An agent its work sent off, which goes on after the turn that sent it ended, is watched the same way, with a command's time: the work
  waits for it, and so does the line behind that.

  Only a bot's own turns are watched: its chat, and its work that hasn't ended. The person's own sessions keep the notice they
  always had (runtime.ts watchQuiet), and a turn a bot woke for by itself keeps its own edges (bot-edges.ts), which its run names.
*/
import type { BotTask, Item, Thread } from "../../contracts/src/index.ts";
import { agentState, outWords, stillGoes, STUCK_COMMAND_MS, STUCK_DEEP_MS, STUCK_MS, STUCK_STEP_MS } from "../../contracts/src/index.ts";
import { commandOf } from "./bot-done.ts";
import type { Bots, BotsRuntime } from "./bots.ts";
import { uid, type Store } from "./store.ts";

type Tool = Extract<Item, { kind: "tool" }>;
const DEEP = new Set(["high", "xhigh", "max", "ultra"]);
/** The most one look adds to an agent's silence: looks are half a minute apart, so a longer gap is this computer asleep, which is no silence. */
const LOOK_MS = 60_000;

/** What a turn is doing now, for how long it may be silent: its running step (a command before any other), else nothing. */
export const runningStep = (items: readonly Item[], turn: number): Tool | undefined => {
  const on = items.filter((x): x is Tool => x.kind === "tool" && x.turn === turn && x.status === "running");
  return on.findLast((x) => x.toolKind === "exec") ?? on.at(-1);
};

/** How long a turn may say nothing before it counts as stuck. `heard`: when its tool last said anything. */
export function quietLimit(step: Pick<Tool, "toolKind" | "at"> | undefined, heard: number, effort?: string) {
  if (!step) return effort && DEEP.has(effort) ? STUCK_DEEP_MS : STUCK_MS;
  // A sidekick, a helper of its own or another server's tool may work as long as a command does.
  if (step.toolKind === "exec" || step.toolKind === "task" || step.toolKind === "other") return Math.max(STUCK_COMMAND_MS, heard - step.at);
  return STUCK_STEP_MS;
}

/** A compaction under way: the tool said it compacts, and nothing since. It counts as a command that runs. */
const compacting = (items: readonly Item[], turn: number): Tool | undefined => {
  const last = items.findLast((x) => x.turn === turn && x.kind !== "turn");
  return last?.kind === "notice" && /^Compacting (?!didn't)/.test(last.text) ? { kind: "tool", id: last.id, turn, at: last.at, tool: "compact", toolKind: "exec", title: "Compacting the conversation", status: "running" } : undefined;
};

const minutes = (ms: number) => `${Math.max(1, Math.round(ms / 60_000))} minute${Math.round(ms / 60_000) > 1 ? "s" : ""}`;
/** What a stuck turn's work says as its result, for the bot and the person: only what Liner saw. */
export const stuckWords = (x: { tool: string; quietMs: number; doing?: string; command?: string }) =>
  `Liner stopped it: nothing came from ${x.tool} for ${minutes(x.quietMs)}${x.command ? ` while this command ran: ${x.command}` : x.doing ? ` while it was at this step: ${x.doing}` : ""}. What it did before that is still in its session.`;
/** What the tool is told as the person has it try again. */
const againWords = (x: { quietMs: number; doing?: string; command?: string }) =>
  `(From Liner Code: your last turn was stopped after ${minutes(x.quietMs)} in which nothing came from you${x.command ? ` while this command ran: ${x.command}. If it waits for changes or for input, run it in a way that ends by itself` : x.doing ? `, at this step: ${x.doing}` : ""}. The person asked you to try again: go on from where you were, and redo nothing you did already.)`;

export class BotStuck {
  private bots: Bots;
  private store: Store;
  private runtime: BotsRuntime;
  /** Work whose turn was stopped as stuck and hasn't ended yet, with what its result says. */
  private saying = new Map<string, string>();
  /** Work whose turn has ended while agents it sent go on, by its session: how long none of them has said anything, look by look, and when one last did. */
  private silent = new Map<string, { ms: number; heard: number }>();
  private looked = 0;
  now = () => Date.now();

  constructor(bots: Bots, store: Store, runtime: BotsRuntime) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
    // The person wrote there, or its turn went on some other way: the row stays, and nothing waits for them any more.
    store.on((e) => {
      if (e.type === "item" && e.item.kind === "tool" && e.item.agent) this.silent.delete(e.threadId);
      if (e.type !== "item" || e.item.kind !== "user" || e.item.from) return;
      const b = store.bots.find((x) => x.stuck && (x.threadId === e.threadId || this.itemOf(x.threadId, x.stuck.item)?.threadId === e.threadId));
      if (b) this.settle(b.id);
    });
  }
  private itemOf(chat: string, id: string) {
    const it = this.store.threads.some((t) => t.id === chat) ? this.store.timeline(chat).find((x) => x.id === id) : undefined;
    return it?.kind === "botstuck" ? it : undefined;
  }

  /**
    Looks at every bot's running turn, and stops one that has said nothing for longer than it may. Called at the runtime's own beat
    (runtime.ts onBeat), after time this computer slept is taken off each turn's silence: a timer of its own could come first.
  */
  look(now = this.now()) {
    for (const t of [...this.store.threads]) {
      const botId = this.bots.pause.botOf(t);
      // Its status is waiting while it asks the person something: that is theirs to end.
      if (botId === undefined || t.status !== "running" || !this.runtime.isRunning(t.id)) continue;
      if (this.bots.wakes.liveFor(t.id) || this.bots.holds.waiting(t.id) || t.seat !== undefined) continue;
      const q = this.runtime.quietOf?.(t.id);
      if (!q) continue;
      const items = this.store.timeline(t.id);
      // Compacting a long conversation says nothing until it is done, and may take as long as a command.
      const step = runningStep(items, q.turn) ?? compacting(items, q.turn);
      const quietMs = now - q.heard;
      if (quietMs < quietLimit(step, q.heard, t.effortNow ?? t.effort)) continue;
      this.cut(t, botId, quietMs, step);
    }
    this.lookAgents(now);
  }
  /** Stops work whose turn has ended while an agent it sent says nothing for longer than a command may: nothing else would end that work, and its line would wait for good. */
  private lookAgents(now: number) {
    const since = this.looked ? Math.min(Math.max(0, now - this.looked), LOOK_MS) : 0;
    this.looked = now;
    const on = new Set<string>();
    for (const task of this.store.botTasks.filter((x) => x.state === "working" && !x.held && x.threadId)) {
      const t = this.store.threads.find((x) => x.id === task.threadId);
      // Its session asking the person, out of plan or waiting for the internet is waiting, as a turn is.
      if (!t || !stillGoes(t) || this.runtime.isRunning(t.id) || t.status === "waiting" || t.status === "limited" || this.runtime.waitsForLine?.(t.id) || this.bots.holds.waiting(t.id)) continue;
      on.add(t.id);
      const was = this.silent.get(t.id);
      const is = was ? { ...was, ms: was.ms + since } : { ms: 0, heard: now };
      this.silent.set(t.id, is);
      const agents = this.store.timeline(t.id).filter((x): x is Tool => x.kind === "tool" && Boolean(x.agent) && agentState(x) === "running");
      if (is.ms < Math.max(STUCK_COMMAND_MS, ...agents.map((x) => is.heard - x.at))) continue;
      this.cut(t, task.botId, is.ms, agents.at(-1));
      this.bots.end(this.store.botTasks.find((x) => x.id === task.id)!, "stopped");
      this.bots.pump();
    }
    for (const id of this.silent.keys()) if (!on.has(id)) this.silent.delete(id);
  }

  /** Stops a stuck turn, and says so in the bot's chat. Work ends as stopped with these words, so the bot hears them and its line moves on. */
  private cut(t: Thread, botId: string, quietMs: number, step: Tool | undefined) {
    const b = this.store.bot(botId);
    const task = t.work ? this.store.botTasks.find((x) => x.id === t.work!.taskId) : undefined;
    const chatId = task?.groupId ? this.store.botGroups.find((g) => g.id === task.groupId)?.threadId ?? b.threadId : t.bot !== undefined ? t.id : b.threadId;
    const chat = this.store.threads.find((x) => x.id === chatId);
    if (!chat) return;
    const said = { tool: this.toolName(t.id), quietMs, ...(step?.title ? { doing: step.title } : {}), ...(step && commandOf(step) ? { command: commandOf(step)!.slice(0, 2000) } : {}) };
    const id = uid("it");
    this.store.putItem(chat.id, { kind: "botstuck", id, turn: chat.turns, at: this.now(), threadId: t.id, ...(task ? { taskId: task.id, title: task.title } : {}), ...said });
    this.store.putBot({ ...b, stuck: { item: id, at: this.now() }, updatedAt: this.now() });
    if (task && !task.groupId) this.saying.set(task.id, stuckWords(said));
    // What the person wrote in the bot's chat meanwhile goes now: this stop isn't theirs, and nothing else reaches a chat with a message waiting. Work ends here, so what they wrote there stays in its box.
    this.runtime.stop(t.id, "other", t.bot !== undefined ? { queue: "goes" } : {});
    this.store.emit({ type: "notify", threadId: chat.id, kind: "error", title: `${b.name} was stopped`, body: `No progress for ${minutes(quietMs)}${task ? ` on ${task.title}` : ""}` });
  }
  private toolName(threadId: string) {
    try {
      return this.runtime.toolOf(threadId).label;
    } catch {
      return "its tool";
    }
  }

  /** What a piece of work's result says, when it ends as its turn got stuck (bots.ts end); once. */
  said(taskId: string) {
    const s = this.saying.get(taskId);
    this.saying.delete(taskId);
    return s;
  }

  /** Nothing of a stuck turn waits on the person any more: they tried again or wrote there, or later work of the bot ended done. */
  settle(botId: string) {
    const b = this.store.bots.find((x) => x.id === botId);
    if (!b?.stuck) return;
    const { stuck: _s, ...rest } = b;
    this.store.putBot({ ...rest, updatedAt: this.now() });
  }

  /** Try again on a stuck turn's card: the same session goes on. Work that ended as stopped is the bot's work again, one at a time as ever. */
  again(p: { botId: string; item: string }): null {
    const b = this.bots.live(p.botId);
    const it = this.itemOf(b.threadId, p.item);
    if (!it) throw new Error("There's nothing to try again there.");
    if (this.bots.pause.on) throw new Error("All bots are paused. Resume them first.");
    if (b.paused) throw new Error(`${b.name} is paused. Turn it on first.`);
    const t = this.store.threads.find((x) => x.id === it.threadId);
    if (!t) throw new Error("Its session was deleted.");
    if (this.runtime.isRunning(t.id)) throw new Error("It is at work there already.");
    const task: BotTask | undefined = it.taskId ? this.store.botTasks.find((x) => x.id === it.taskId) : undefined;
    if (task) {
      const busy = this.store.botTasks.find((x) => x.botId === b.id && !x.helper && x.state === "working" && x.id !== task.id);
      if (busy) throw new Error(`${b.name} is on “${busy.title}” now. Try again when that is done.`);
      if (task.landed) throw new Error("That work was landed already.");
      // In the project's own folder another may be writing by now: one at a time there, as the line keeps it (bots.ts pump).
      const taken = task.inFolder && !task.reads && (task.helper || b.limit === "shows") ? this.bots.folderTaken(task) : undefined;
      if (taken) throw new Error(`${taken}. Try again when that is done.`);
      const { endedAt: _e, held: _h, ...rest } = task;
      this.store.putTask({ ...rest, state: "working", again: (task.again ?? 0) + 1 });
    }
    // The turn that says a bot is made goes again as it was (bot-main.ts), not as one that carries on.
    if (!(t.id === b.threadId && this.bots.main.tellsAgain(t.id)) && !this.runtime.goOn?.(t.id, againWords(it))) {
      if (task) this.store.putTask(task);
      throw new Error(`It can't go on now: its session waits for you, is ${outWords(t.agent)}, or was put away.`);
    }
    this.store.putItem(b.threadId, { ...it, again: this.now() });
    this.settle(b.id);
    return null;
  }
}
