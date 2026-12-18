/*
  Group chats (contracts/src/bots.ts BotGroup): one to six bots (the first leads) and maybe the helper, working in one project
  of the person's. The chat is the lead speaking, in a session of its own in the lead's hidden home (Thread.room, beside
  Thread.bot), and only talks: the lead makes a plan with group_plan, a row per bot, and nothing starts until the person presses
  Start. Each row with work then becomes an ordinary bot task (bots.ts) of that row's bot, in that bot's one-at-a-time line
  behind work of its own job; the helper's starts at once in a session of its own, a plain one with no bot's name, job or
  memory, which the group keeps for all its later work.

  The other bots speak from a seat (Thread.seat): a hidden session that only talks, one per bot and group, in the bot's own
  hidden home, woken only when it is asked (another bot's group_ask, or the person's @). Its last words of each turn are copied
  into the group chat (item `groupsay`). An ask (BotAsk) is words, never work: it is kept in the store, so a restart asks it
  again once and gives its answer once.

  A row of the plan may wait for another row (GroupRow.after), as a review waits for the change it reads: its work is made at
  Start but doesn't start until the latest work of that row ended done. Nothing of a wait is kept but the row's `after`: whether
  a task waits, and for what, is read from the plan and the tasks each time (waitOf), so a restart, Stop and Go on keep it.

  A bot that asks two or more bots in one turn hears all their answers in one turn, once every ask of that turn is over; and a
  turn that answers an ask has edges (contracts/src/wakes.ts): it is cut past a time limit or after a quiet spell, and one that
  ends with no words is asked once more. Which turn an ask was made in, and that it was asked again, are marks kept in its
  `turns` (ASKED_IN, ASKED_AGAIN), so a restart keeps them too.

  Only the person's presses come here (api.ts botGroups.*): make, rename, leave a row out, Start, Stop, Go on, End and Undo,
  bring in, take out, Try again, Use a helper, and @ a bot. The bots' tools reach only the plan, asks and where the work stands
  (call). Everything is kept in the store, so a restart picks up where it was (engineStarted).
*/
import type { BotAsk, BotGroup, BotTask, BotTaskState, GroupPlan, GroupRow, Item, Thread } from "../../contracts/src/index.ts";
import { emptyUsage, GROUP_BETWEEN_MAX, GROUP_BOTS_MAX, GROUP_HOPS_MAX, GROUP_NAME_MAX, membersOf, rowKey } from "../../contracts/src/index.ts";
import { WAKE_QUIET_MS, WAKE_TURN_MS } from "../../contracts/src/wakes.ts";
import type { McpResult } from "./agent-tools.ts";
import { watchTurn, type Edges } from "./bot-edges.ts";
import { answerPrompt, answersPrompt, askAgainPrompt, askPrompt, INFO_ONLY, livesWords } from "./bot-words.ts";
import { lastWords, type Bots, type BotsRuntime } from "./bots.ts";
import { uid, type Store } from "./store.ts";

const ended = (s: BotTaskState) => s !== "line" && s !== "working";
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });
const askOver = (a: BotAsk) => a.state === "answered" || a.state === "dropped";
/**
  Marks kept among an ask's turns, never a turn of their own: the asker's turn it was made in ("asked <thread>:<turn>"), so the
  asks of one turn are heard together, and that the asked bot ended a turn with no words and is asked once more.
*/
const ASKED_IN = "asked ";
const ASKED_AGAIN = "asked again";
const isMark = (k: string) => k.startsWith(ASKED_IN);

/** What the person sees go back on: words a session cut off mid-turn by the group's Stop is told on Go on. */
export const GO_ON = "Go on from where you stopped.";
export const HELD_COUNT = `Stopped after ${GROUP_BETWEEN_MAX} messages between bots. Go on when you're ready.`;
/** The part of a bot's row the lead gave nothing, and of the lead's own row with no work. */
export const NOT_NEEDED = "Not needed for this";
export const LEAD_PART = "Plans, and brings you the results";
/** What a piece of work stopped for good by the person's press says. */
export const TAKEN_OUT = "Taken out of the group before this work ended.";
export const BY_HELPER = "A helper does it instead.";
/** What a group task waiting behind work of its bot's own job waits for. */
export const ownJobFirst = (title: string) => `After “${title}”, its own job`;
/** What a group task whose row waits for another row's work waits for: that work, by its title and whose part it is (no name: the helper's). */
export const afterPart = (title: string, name?: string) => `After “${title}”, ${name ? `${name}'s` : "the helper's"} part`;

/** A time a plan opens again, as the person reads it: "1:05 pm", with the day when it isn't today. */
export function clockOf(at: number, now = Date.now()) {
  const d = new Date(at);
  const h = d.getHours();
  const time = `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(d) - day(new Date(now))) / 86_400_000);
  return days === 0 ? time : days === 1 ? `${time} tomorrow` : `${time} on ${d.toLocaleDateString("en-GB", { weekday: "long" })}`;
}

/** A group's name from the person's first message: its first few words, as they wrote them (a code name keeps its case). */
export function groupNameOf(words: string) {
  const first = words.replace(/\s+/g, " ").trim().split(" ").slice(0, 4).join(" ").replace(/[\s.,;:!?…-]+$/, "");
  return clip(first, GROUP_NAME_MAX) || "Group chat";
}

export class BotGroups {
  private bots: Bots;
  private store: Store;
  private runtime: BotsRuntime;
  /** The edges of each turn answering an ask, by the ask: in memory only, as a restart cuts the turn anyway. */
  private edges = new Map<string, Edges>();
  /** For tests: the clock those edges run on. */
  edgeTimers: { setTimeout?: typeof setTimeout; clearTimeout?: typeof clearTimeout } = {};

  constructor(bots: Bots, store: Store, runtime: BotsRuntime) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
    const was = runtime.onPersonSpoke;
    runtime.onPersonSpoke = (id) => {
      was?.(id);
      this.personSpoke(id);
    };
  }

  /** A group not ended, as the person's presses need it, whose bots all live on this engine. */
  private live(id: string) {
    const g = this.store.botGroup(String(id ?? ""));
    if (g.ended) throw new Error("This group was ended.");
    this.here(g);
    return g;
  }

  /** A bot of the group that moved to another computer, if one did: a group lives on one computer, so it moved with it. */
  frozenIn(g: BotGroup) {
    return membersOf(g).map((id) => this.store.bots.find((b) => b.id === id)).find((b) => b?.lives);
  }
  /** Throws, in the person's words, when the group's bots moved away: nothing of it changes or starts here. */
  private here(g: BotGroup) {
    const b = this.frozenIn(g);
    if (b) throw new Error(livesWords(b));
  }

  private put(g: BotGroup, patch: Partial<BotGroup>) {
    const next: BotGroup = { ...this.store.botGroup(g.id), ...patch, updatedAt: Date.now() };
    for (const k of Object.keys(next) as (keyof BotGroup)[]) if (next[k] === undefined) delete next[k];
    return this.store.putBotGroup(next);
  }

  /** A quiet line in the group's chat; `botId` the bot it is about, for its face. */
  private note(g: BotGroup, words: string, o: { botId?: string; tone?: "warn"; id?: string } = {}) {
    const chat = this.store.threads.find((t) => t.id === g.threadId);
    if (chat) this.store.putItem(chat.id, { kind: "groupnote", id: o.id ?? uid("it"), turn: chat.turns, at: Date.now(), text: words, ...(o.botId ? { botId: o.botId } : {}), ...(o.tone ? { tone: o.tone } : {}) });
  }

  /** The groups a bot leads that haven't ended. */
  ofLead(botId: string) {
    return this.store.botGroups.filter((g) => g.leadId === botId && !g.ended);
  }
  /** The groups a bot is in, not leading, that haven't ended. */
  memberOf(botId: string) {
    return this.store.botGroups.filter((g) => !g.ended && g.leadId !== botId && membersOf(g).includes(botId));
  }
  /** The bot's sessions in groups: the chats it leads and its seats. One turn at a time across them and its own chat (bots.ts deliver). */
  chatsOf(botId: string) {
    return [...this.ofLead(botId).map((g) => g.threadId), ...this.store.threads.filter((t) => t.seat !== undefined && t.bot === botId).map((t) => t.id)];
  }

  tasksOf(groupId: string) {
    return this.store.botTasks.filter((x) => x.groupId === groupId);
  }

  private nameOf(botId: string) {
    return this.store.bots.find((b) => b.id === botId)?.name ?? "A bot";
  }
  /** A bot of the group by what the person or a bot wrote: its id, or its name in any case. */
  private memberNamed(g: BotGroup, words: string) {
    const key = words.replace(/^@/, "").replace(/\s+/g, " ").trim().toLowerCase();
    return membersOf(g).find((id) => id === words.trim() || this.nameOf(id).toLowerCase() === key);
  }
  /** One of the person's bots, not deleted, by its id or its name. */
  private botNamed(words: string) {
    const key = words.replace(/^@/, "").replace(/\s+/g, " ").trim().toLowerCase();
    return this.store.bots.find((b) => !b.retired && (b.id === words.trim() || b.name.toLowerCase() === key));
  }

  /** A bot's seat in a group, if it has one. */
  seatOf(g: Pick<BotGroup, "id">, botId: string) {
    return this.store.threads.find((t) => t.seat === g.id && t.bot === botId);
  }
  /** A bot's seat in a group, made the first time it must speak there: a hidden session that only talks, in its own hidden home. */
  private seatFor(g: BotGroup, botId: string) {
    const had = this.seatOf(g, botId);
    if (had) return had;
    const b = this.store.bot(botId);
    const now = Date.now();
    return this.store.putThread({ id: uid("th"), projectId: b.projectId, title: g.name, agent: b.agent, ...(b.effort ? { effort: b.effort } : {}), status: "idle", access: "read", review: false, bot: b.id, seat: g.id, turns: 0, usage: emptyUsage(), createdAt: now, updatedAt: now });
  }
  /** A seat goes: its turn stops and it is deleted as any session is. */
  private async dropSeat(t: Thread) {
    if (this.runtime.isRunning(t.id)) this.runtime.stop(t.id, "other");
    await this.bots.a.dropThread(t.id).catch((e) => console.error("[groups] seat", e));
  }

  /* The person's presses (api.ts botGroups.*). */

  /**
    botGroups.create: the group, its chat in the lead's home, and the person's first message sent there as theirs, so the lead
    answers it (with a plan). Only with a lead that is on, in a project of the person's own, with at least one more: another
    bot or the helper.
  */
  async create(p: { leadId: string; others?: string[]; helper?: boolean; projectId: string; text: string; files?: { name: string; data: string }[] }) {
    const lead = this.bots.live(String(p.leadId ?? ""));
    if (lead.paused) throw new Error(`${lead.name} is paused. Turn it on first.`);
    const others = Array.isArray(p.others) ? p.others.map((x) => String(x ?? "")) : [];
    if (new Set(others).size < others.length || others.includes(lead.id)) throw new Error("Pick each bot once.");
    for (const id of others) this.bots.live(id);
    if (others.length + 1 > GROUP_BOTS_MAX) throw new Error(`A group has ${GROUP_BOTS_MAX} bots at most.`);
    // As groups first were: a lead and the helper, unless the person picked other bots.
    const helper = p.helper === undefined ? !others.length : Boolean(p.helper);
    if (!others.length && !helper) throw new Error("A group needs one more: pick another bot, or the helper.");
    const words = String(p.text ?? "").trim();
    if (!words) throw new Error("Say what the group should do.");
    const project = this.bots.projects().find((x) => x.id === p.projectId);
    if (!project) throw new Error("A group works in a project of yours. Pick one.");
    const name = groupNameOf(words);
    const now = Date.now();
    const id = uid("grp");
    const chat: Thread = { id: uid("th"), projectId: lead.projectId, title: name, agent: lead.agent, ...(lead.effort ? { effort: lead.effort } : {}), status: "idle", access: "read", review: false, bot: lead.id, room: id, turns: 0, usage: emptyUsage(), createdAt: now, updatedAt: now };
    // The chat first: a crash before the group leaves a chat no group names, which engineStarted takes away.
    this.store.putThread(chat);
    const g = this.store.putBotGroup({ id, name, leadId: lead.id, members: [lead.id, ...others], helper, projectId: project.id, threadId: chat.id, state: "on", between: 0, createdAt: now, updatedAt: now });
    // The way the app sends: it is the person's message, so the turn it starts carries their words (personSpoke).
    // Attachments go on as the app sends them (thread.send checks and saves them).
    const files = Array.isArray(p.files) ? p.files.filter((f) => f && typeof f === "object" && typeof f.name === "string" && typeof f.data === "string") : [];
    try {
      await this.bots.a.call("thread.send", { id: chat.id, text: words, ...(files.length ? { files } : {}) });
    } catch (e) {
      // A first message that didn't go leaves no empty group behind: trying again makes one, not another.
      this.store.removeBotGroup(g.id);
      await this.bots.a.dropThread(chat.id).catch(() => {});
      throw e;
    }
    return this.store.botGroup(g.id);
  }

  /** botGroups.update: a new name, on the group and its chat. */
  update(p: { id: string; name: string }) {
    const g = this.live(p.id);
    const name = String(p.name ?? "").replace(/\s+/g, " ").trim();
    if (!name || name.length > GROUP_NAME_MAX) throw new Error(`A group's name is 1 to ${GROUP_NAME_MAX} characters.`);
    if (name === g.name) return g;
    if (this.store.threads.some((t) => t.id === g.threadId)) this.store.patchThread(g.threadId, { title: name });
    const next = this.put(g, { name });
    this.note(next, `Renamed to “${name}”.`);
    return next;
  }

  /** botGroups.row: leaves a row of the plan that waits for Start out, or brings it back ("Bring in anyway" for one not needed). */
  row(p: { id: string; row: string; out: boolean }) {
    const g = this.live(p.id);
    if (!g.plan || g.plan.started) throw new Error("There's no plan waiting for Start.");
    const i = g.plan.rows.findIndex((r) => rowKey(r) === String(p.row ?? ""));
    if (i < 0) throw new Error("That row isn't in the plan.");
    const out = Boolean(p.out);
    const r = g.plan.rows[i];
    if (Boolean(r.out) === out) return g;
    // The lead with nothing to do still plans and brings the results: it is always in.
    if (out && r.who === "bot" && r.botId === g.leadId && !r.title) throw new Error("The lead plans and brings you the results, so its row can't be left out.");
    const rows = g.plan.rows.map((x, j) => {
      if (j !== i) return x;
      const { out: _o, ...rest } = x;
      return out ? { ...rest, out: true } : rest;
    });
    const next = this.put(g, { plan: { ...g.plan, rows } });
    const who = r.who === "helper" ? "The helper" : this.nameOf(r.botId!);
    this.note(next, out ? `${who} is left out.` : `${who} is back in.`, r.who === "bot" ? { botId: r.botId } : {});
    return next;
  }

  /** botGroups.facts: for the Start box, files not committed (not in the copies) and whether there are commits to copy at all. */
  async facts(p: { id: string }) {
    const g = this.store.botGroup(String(p.id ?? ""));
    const project = this.store.projects.find((x) => x.id === g.projectId);
    if (!project) return { left: 0, noCommits: false };
    const noCommits = !(await this.bots.commits(project.path));
    return { left: noCommits ? 0 : await this.bots.uncommitted(project.path), noCommits };
  }

  /**
    botGroups.start: the person's Start, the only way a group's work begins. One task per row with work, made once whatever is
    pressed again (each has the plan's id in its name), then the lines move. At the group's first Start, a bot whose row is left
    out leaves the group: picking it was only a wish. In a folder with no commits the work is done in the folder itself: Start is
    the person's yes to that, and only one writer works there at a time.
  */
  async start(p: { id: string }) {
    let g = this.live(p.id);
    // Pressed again: the same tasks, nothing new.
    if (g.plan?.started) return g;
    if (g.state !== "plan" || !g.plan) throw new Error(g.state === "held" ? "The group is stopped. Go on first." : "There's no plan waiting for Start.");
    if (!g.plan.rows.some((r) => !r.out && r.title && r.brief)) throw new Error("Every row with work is left out, so there's nothing to start.");
    const lead = this.bots.live(g.leadId);
    if (lead.paused) throw new Error(`${lead.name} is paused. Turn it on first.`);
    const project = this.store.projects.find((x) => x.id === g.projectId);
    if (!project) throw new Error("Its project is gone.");
    const noCommits = !(await this.bots.commits(project.path));
    // Looked at again after the wait: a second press meanwhile has started it already.
    g = this.live(p.id);
    if (g.plan?.started || g.state !== "plan" || !g.plan) return g;
    const first = !this.tasksOf(g.id).length;
    g = this.put(g, { plan: { ...g.plan, started: Date.now() }, state: "on" });
    // The note first, so the chat reads the press, then who left, then the work it started.
    this.note(g, "You pressed Start.");
    if (first)
      for (const r of g.plan!.rows.filter((x) => x.out)) {
        if (r.who === "helper") this.leave(this.store.botGroup(g.id), "helper");
        else if (r.botId && r.botId !== g.leadId) this.leave(this.store.botGroup(g.id), r.botId);
      }
    g = this.store.botGroup(g.id);
    this.makeTasks(g, noCommits);
    this.bots.pump();
    // Each bot whose part waits behind work of its own job, or for another row's work, is named, so the person knows why it hasn't begun.
    for (const task of this.tasksOf(g.id).filter((x) => x.planId === g.plan!.id && x.state === "line" && x.after && (x.after.endsWith(", its own job") || this.waitOf(x)))) {
      this.note(g, `${task.helper ? "The helper" : this.nameOf(task.botId)} begins ${task.after!.replace(/^After/, "after")}.`, task.helper ? {} : { botId: task.botId });
    }
    return this.store.botGroup(g.id);
  }

  /**
    The tasks of a started plan, each made once: by its key, the plan's id and whose row it is (`g-<plan>-<rowKey>`). A plan
    started before groups had members named the lead's row "lead": that key is the lead's row's too, so it is never made again.
  */
  private makeTasks(g: BotGroup, noCommits: boolean) {
    const plan = g.plan;
    if (!plan?.started) return;
    const chat = this.store.threads.find((t) => t.id === g.threadId);
    for (const r of plan.rows) {
      if (r.out || !r.title || !r.brief) continue;
      const k = rowKey(r);
      const key = `g-${plan.id}-${k}`;
      if (this.store.botTasks.some((x) => x.groupId === g.id && (x.key === key || (r.who === "bot" && x.key === `g-${plan.id}-lead` && x.botId === r.botId)))) continue;
      // A bot that left the group (or was deleted) before its row was made gets nothing.
      if (r.who === "bot" && (!membersOf(g).includes(r.botId ?? "") || !this.store.bots.some((b) => b.id === r.botId && !b.retired))) continue;
      if (r.who === "helper" && !g.helper) continue;
      const task: BotTask = { id: uid("task"), botId: r.who === "helper" ? g.leadId : r.botId!, key, title: r.title, brief: r.brief, projectId: g.projectId, state: "line", groupId: g.id, planId: plan.id, ...(r.who === "helper" ? { helper: true as const } : {}), ...(noCommits ? { inFolder: true } : {}), createdAt: Date.now() };
      this.store.putTask(task);
      if (chat) this.store.putItem(chat.id, { kind: "work", id: `work_${task.id}`, turn: chat.turns, at: Date.now(), taskId: task.id, title: task.title, projectId: g.projectId });
    }
  }

  /**
    botGroups.stop: the group holds. The turns going now in its sessions, its chat and its seats stop; its work is held, not
    ended (Go on carries it on), work in line stays in line, and asks wait.
  */
  stop(p: { id: string }) {
    const g = this.live(p.id);
    if (g.state === "held" && g.heldBy === "you") return g;
    const next = this.put(g, { state: "held", heldBy: "you" });
    for (const task of this.tasksOf(g.id).filter((x) => x.state === "working")) {
      this.store.putTask({ ...task, held: true });
      if (task.threadId && this.runtime.isRunning(task.threadId)) this.runtime.stop(task.threadId, "you");
    }
    for (const id of [g.threadId, ...this.seats(g).map((t) => t.id)]) if (this.runtime.isRunning(id)) this.runtime.stop(id, "you");
    this.note(next, "Stopped by you.");
    return next;
  }

  /** The seats of a group's bots. */
  private seats(g: Pick<BotGroup, "id">) {
    return this.store.threads.filter((t) => t.seat === g.id);
  }

  /**
    botGroups.goOn: the group goes on. A session cut off mid-turn is told to carry on, one never briefed is briefed, one that
    ended meanwhile ends now; the lines move, and what came back meanwhile and the asks that waited are given.
  */
  goOn(p: { id: string }) {
    const g = this.live(p.id);
    if (g.state !== "held") return g;
    const next = this.put(g, { state: g.plan && !g.plan.started ? "plan" : "on", heldBy: undefined, between: g.heldBy === "count" ? 0 : g.between });
    this.note(next, "Going on.");
    // Held work, and any working that never got its brief (the group held between its start and its brief).
    for (const task of this.tasksOf(g.id).filter((x) => x.held || x.state === "working")) {
      const { held: _h, ...rest } = task;
      const now = task.held ? this.store.putTask(rest) : task;
      if (now.state !== "working" || !now.threadId) continue;
      const t = this.store.threads.find((x) => x.id === now.threadId);
      if (!t) continue;
      const last = this.store.timeline(t.id).findLast((x) => x.kind === "turn");
      if (!this.bots.briefed(t, now.id)) void this.bots.brief(now.id).catch((e) => console.error("[groups] brief", e));
      else if (!task.held) continue;
      else if (!this.runtime.isRunning(t.id) && (t.stopped || (last?.kind === "turn" && last.status === "stopped"))) {
        void this.runtime
          .sendAs(t.id, GO_ON, { kind: "bot", botId: now.botId, taskId: now.id })
          .then(() => this.runtime.releaseQueue?.(t.id))
          .catch((e) => console.error("[groups] go on", e));
      }
      // A queue its Stop kept (the person wrote to it, or a brief waited behind a turn) goes now: nothing else would send it.
      else if (t.queue?.length) this.runtime.releaseQueue?.(t.id);
      else this.bots.endIfOver(now);
    }
    this.bots.pump();
    for (const id of membersOf(g)) this.bots.deliver(id, true);
    return this.store.botGroup(g.id);
  }

  /** botGroups.end: the group ends. Its unfinished work stops for good, its asks that wait are dropped and its chat closes; its work stays under Sessions. */
  end(p: { id: string }) {
    return this.endNow(this.live(p.id));
  }

  private endNow(g: BotGroup, words?: string) {
    const next = this.put(g, { ended: Date.now(), heldBy: undefined });
    for (const task of this.tasksOf(g.id).filter((x) => !ended(x.state))) this.halt(task, "The group was ended before this work did.", "end");
    // Nobody is told of an ask dropped as the group ends: its chat and seats are closed.
    for (const a of this.store.botAsks.filter((x) => x.groupId === g.id && !askOver(x))) this.drop(a, "the group was ended", true);
    for (const id of [g.threadId, ...this.seats(g).map((t) => t.id)]) if (this.runtime.isRunning(id)) this.runtime.stop(id, "you");
    if (words) this.note(next, words);
    this.bots.pump();
    return this.store.botGroup(g.id);
  }

  /**
    A piece of the group's work ends now, stopped for good by the person's press, with its words; its session's turn stops.
    `by`: which press, so Try again isn't offered for it.
  */
  private halt(task: BotTask, said: string, by: NonNullable<BotTask["stoppedBy"]>) {
    if (task.threadId && this.runtime.isRunning(task.threadId)) this.runtime.stop(task.threadId, "you");
    const now = this.store.putTask({ ...(this.store.botTasks.find((x) => x.id === task.id) ?? task), stoppedBy: by });
    // A group ended first puts no result in its closed chat.
    this.bots.end(now, "stopped", said);
  }

  /** botGroups.undoEnd: the chat comes back; the work stopped as it ended stays stopped, and so do the asks it dropped. */
  undoEnd(p: { id: string }) {
    const g = this.store.botGroup(String(p.id ?? ""));
    if (!g.ended) return g;
    this.here(g);
    const lead = this.store.bots.find((b) => b.id === g.leadId);
    if (!lead || lead.retired || !this.store.threads.some((t) => t.id === g.threadId)) throw new Error("Its lead was deleted, so the group can't come back.");
    if (!this.store.projects.some((x) => x.id === g.projectId)) throw new Error("Its project was removed, so the group can't come back.");
    const stopped = this.tasksOf(g.id).some((x) => x.state === "stopped" && x.endedAt !== undefined && x.endedAt >= g.ended!);
    const next = this.put(g, { ended: undefined, state: g.plan && !g.plan.started ? "plan" : "on", heldBy: undefined });
    this.note(next, stopped ? "Brought back. The work that stopped when it ended stays stopped." : "Brought back.");
    // What came back while it was ended, and wasn't heard, is heard now.
    for (const id of membersOf(next)) this.bots.deliver(id, true);
    this.bots.pump();
    return this.store.botGroup(g.id);
  }

  /**
    botGroups.bringIn: one of the person's bots joins at the end of the group's order (the lead taken out last comes back as the
    lead: the toast's Undo), or the helper does. It reads the group's last lines when it first speaks there.
  */
  bringIn(p: { id: string; botId: string }) {
    const g = this.live(p.id);
    const who = String(p.botId ?? "");
    if (who === "helper") {
      if (g.helper) return g;
      const next = this.put(g, { helper: true, leadBefore: undefined });
      this.note(next, "The helper joined.");
      this.bots.pump();
      return next;
    }
    const b = this.bots.live(who);
    const was = membersOf(g);
    if (was.includes(b.id)) return g;
    if (was.length >= GROUP_BOTS_MAX) throw new Error(`A group has ${GROUP_BOTS_MAX} bots at most. Take one out first.`);
    const asLead = g.leadBefore === b.id;
    const members = asLead ? [b.id, ...was] : [...was, b.id];
    const next = this.put(g, { members, leadId: members[0], leadBefore: undefined });
    if (asLead) {
      this.handOver(next, b.id);
      this.note(next, `${b.name} is back, and leads again.`, { botId: b.id });
    } else this.note(next, `${b.name} joined. It can read what was said here.`, { botId: b.id });
    this.bots.pump();
    this.bots.deliver(b.id);
    return this.store.botGroup(g.id);
  }

  /**
    botGroups.takeOut: a bot (or the helper) leaves the group. Its unfinished work there stops for good, its rows leave a plan
    that waits, its asks are dropped (an asker hears so) and its seat goes. The lead's going hands the lead to the next bot. The
    last bot can't go: the group is ended instead. bringIn is its Undo.
  */
  takeOut(p: { id: string; botId: string }) {
    const g = this.live(p.id);
    const who = String(p.botId ?? "");
    if (who === "helper") {
      if (!g.helper) throw new Error("The helper isn't in this group.");
      return this.leave(g, "helper");
    }
    if (!membersOf(g).includes(who)) throw new Error("That bot isn't in this group.");
    if (membersOf(g).length === 1) throw new Error("A group needs a bot. End the group instead.");
    return this.leave(g, who);
  }

  /** A bot (or the helper) leaves a group: takeOut, a row left out at the first Start, and a deleted bot (botGone) all come here. */
  private leave(g: BotGroup, who: string) {
    if (who === "helper") {
      if (!g.helper) return g;
      for (const task of this.tasksOf(g.id).filter((x) => x.helper && !ended(x.state))) this.halt(task, TAKEN_OUT, "out");
      const plan = g.plan && !g.plan.started ? { ...g.plan, rows: g.plan.rows.filter((r) => r.who !== "helper") } : g.plan;
      g = this.put(g, { helper: false, plan, leadBefore: undefined });
      this.note(g, "The helper left the group.");
    } else {
      const was = membersOf(g);
      if (!was.includes(who)) return g;
      const name = this.nameOf(who);
      const seat = this.seatOf(g, who);
      if (seat) void this.dropSeat(seat);
      const members = was.filter((x) => x !== who);
      const lead = who === g.leadId;
      const plan = g.plan && !g.plan.started ? { ...g.plan, rows: g.plan.rows.filter((r) => rowKey(r) !== who) } : g.plan;
      // The group has its new lead before anything of the bot's ends: what that puts in the chat, and the answers and drops
      // below, are heard by the bots that stay, never by a turn that starts as the bot that left and is stopped by the hand-over.
      g = this.put(g, { members, leadId: members[0] ?? g.leadId, plan, leadBefore: lead ? who : undefined });
      if (lead && members.length) {
        this.handOver(g, members[0], who);
        this.note(g, `${name} left the group. ${this.nameOf(members[0])} leads now.`, { botId: who });
      } else this.note(g, `${name} left the group.`, { botId: who });
      // Asks to it can't be answered now, and the asker hears so; its own asks have nobody to hear them.
      for (const a of this.store.botAsks.filter((x) => x.groupId === g.id && !askOver(x) && (x.to === who || x.from === who))) this.drop(a, `${name} left the group`, a.from === who);
      for (const a of this.store.botAsks.filter((x) => x.groupId === g.id && x.from === who && askOver(x) && !x.heard)) this.store.putBotAsk({ ...a, heard: true });
      for (const task of this.tasksOf(g.id).filter((x) => x.botId === who && !x.helper && !ended(x.state))) this.halt(task, TAKEN_OUT, "out");
    }
    g = this.store.botGroup(g.id);
    const left = membersOf(g);
    if (left.length === 1 && !g.helper && !g.ended) this.note(g, `Only ${this.nameOf(left[0])} is left. Bring someone in, or end the group.`, { botId: left[0] });
    this.bots.pump();
    // A new lead hears what waits in the chat: results that came back, answers to the asks it made. Nothing else wakes it.
    if (!g.ended) this.bots.deliver(g.leadId);
    return this.store.botGroup(g.id);
  }

  /**
    The group chat goes to a new lead: into its hidden home, on its model, and its next turn opens a fresh context with the
    conversation so far (runtime.ts botFresh, as a version it never opened with). Its seat in the group goes, as it speaks in
    the chat itself now, and the helper's unfinished work is the new lead's helper's.
  */
  private handOver(g: BotGroup, leadId: string, was?: string) {
    const b = this.store.bot(leadId);
    if (this.runtime.isRunning(g.threadId)) this.runtime.stop(g.threadId, "other");
    const chat = this.store.threads.find((t) => t.id === g.threadId);
    if (chat) {
      // Turns from before turns named their lead were the outgoing lead's: named now, so its words keep its face after this.
      const old = chat.bot;
      if (old !== undefined && old !== b.id) for (const x of this.store.timeline(chat.id)) if (x.kind === "turn" && x.bot === undefined) this.store.putItem(chat.id, { ...x, bot: old });
      this.store.patchThread(g.threadId, { bot: b.id, projectId: b.projectId, agent: b.agent, effort: b.effort, model: undefined, botVersion: -1 });
      // A question the old lead left for the person was its own: the new lead didn't ask it, and while it stays open nothing
      // wakes the new lead in the chat. It closes, quietly said.
      if (this.runtime.closeQuestions(g.threadId)) this.note(g, `${was ? `${this.nameOf(was)}'s` : "The old lead's"} question to you is closed, as ${b.name} leads now.`);
    }
    const seat = this.seatOf(g, leadId);
    if (seat) void this.dropSeat(seat);
    for (const task of this.tasksOf(g.id).filter((x) => x.helper && !ended(x.state) && x.botId !== leadId)) {
      this.store.putTask({ ...task, botId: leadId });
      const t = task.threadId ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
      if (t?.work?.taskId === task.id) this.store.patchThread(t.id, { work: { ...t.work, botId: leadId } });
    }
  }

  /**
    botGroups.again: Try again on a piece that failed or stopped (not by End, a take-out or Use a helper): new work for the same
    bot (or the helper) with the same title and brief, made once however often it is pressed.
  */
  again(p: { id: string; taskId: string }) {
    const g = this.live(p.id);
    if (g.state === "held") throw new Error("The group is stopped. Go on first.");
    const task = this.tasksOf(g.id).find((x) => x.id === p.taskId);
    if (!task) throw new Error("That work isn't this group's.");
    if (task.state !== "failed" && task.state !== "stopped") throw new Error("Only work that failed or stopped can be tried again.");
    if (task.stoppedBy) throw new Error(task.stoppedBy === "helper" ? "A helper does it instead, so it isn't tried again." : "It was stopped for good, so it isn't tried again.");
    if (task.helper ? !g.helper : !membersOf(g).includes(task.botId)) throw new Error(task.helper ? "The helper isn't in this group now. Bring it in first." : `${this.nameOf(task.botId)} isn't in this group now. Bring it in first.`);
    if (!task.helper) this.bots.live(task.botId);
    this.newPiece(g, task, `${task.key}-again`, task.helper ? "helper" : task.botId);
    return this.store.botGroup(g.id);
  }

  /** A new piece of the group's work with another piece's title and brief, made once by its key, with a row in the chat. */
  private newPiece(g: BotGroup, from: BotTask, key: string, who: string) {
    if (this.tasksOf(g.id).some((x) => x.key === key)) return;
    const helper = who === "helper";
    const task: BotTask = { id: uid("task"), botId: helper ? g.leadId : who, key, title: from.title, brief: from.brief, projectId: g.projectId, state: "line", groupId: g.id, ...(from.planId ? { planId: from.planId } : {}), ...(helper ? { helper: true as const } : {}), ...(from.inFolder ? { inFolder: true } : {}), createdAt: Date.now() };
    this.store.putTask(task);
    const chat = this.store.threads.find((t) => t.id === g.threadId);
    if (chat) this.store.putItem(chat.id, { kind: "work", id: `work_${task.id}`, turn: chat.turns, at: Date.now(), taskId: task.id, title: task.title, projectId: g.projectId });
    this.bots.pump();
  }

  /**
    botGroups.toHelper: Use a helper on a bot's piece that waits in line, or whose session is out of plan: that piece stops (said
    "A helper does it instead") and the group's helper gets the same brief, brought in if it wasn't. No Undo: the piece may have begun.
  */
  toHelper(p: { id: string; taskId: string }) {
    let g = this.live(p.id);
    const task = this.tasksOf(g.id).find((x) => x.id === p.taskId);
    if (!task) throw new Error("That work isn't this group's.");
    if (task.helper) throw new Error("That is the helper's work already.");
    const t = task.threadId ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
    if (!(task.state === "line" || (task.state === "working" && t?.status === "limited"))) throw new Error("Only work waiting in line, or out of plan, goes to a helper.");
    this.halt(task, BY_HELPER, "helper");
    if (!g.helper) {
      g = this.put(g, { helper: true, leadBefore: undefined });
      this.note(g, "The helper joined.");
    }
    this.newPiece(this.store.botGroup(g.id), task, `${task.key}-helper`, "helper");
    return this.store.botGroup(g.id);
  }

  /**
    botGroups.say: the person writes to one bot of the group with @. Shown in the group chat, and sent to that bot's seat as the
    person's own words; the lead isn't woken (it reads it in group_status). To the lead, it is a message in the chat itself. A
    bot of theirs not in the group doesn't get it, and the chat says so.
  */
  async say(p: { id: string; to: string; text: string }) {
    const g = this.live(p.id);
    const words = String(p.text ?? "").trim();
    if (!words) throw new Error("Say something to it.");
    const to = String(p.to ?? "").trim();
    if (/^@?(the )?helper$/i.test(to)) throw new Error("The helper can't be talked to here: write to it in its session.");
    const chat = this.store.thread(g.threadId);
    const member = this.memberNamed(g, to);
    if (!member) {
      const b = this.botNamed(to);
      if (!b) throw new Error(`There's no bot called “${clip(to.replace(/^@/, ""), 40)}”. In this group: ${membersOf(g).map((id) => this.nameOf(id)).join(", ")}.`);
      this.store.putItem(chat.id, { kind: "groupsay", id: uid("it"), turn: chat.turns, at: Date.now(), by: "you", to: b.id, text: words });
      this.note(g, `${b.name} isn't in this group, so it did not get this.`, { botId: b.id });
      return this.store.botGroup(g.id);
    }
    if (member === g.leadId) {
      await this.bots.a.call("thread.send", { id: g.threadId, text: words });
      return this.store.botGroup(g.id);
    }
    const b = this.store.bot(member);
    if (b.paused) throw new Error(`${b.name} is paused. Turn it on on its page to write to it.`);
    const seat = this.seatFor(g, member);
    this.store.putItem(chat.id, { kind: "groupsay", id: uid("it"), turn: chat.turns, at: Date.now(), by: "you", to: member, text: words });
    // Theirs: no sender, so it settles what only they may, and starts the count of messages between bots again (personSpoke).
    await this.bots.a.call("thread.send", { id: seat.id, text: words });
    return this.store.botGroup(g.id);
  }

  /* What bots.ts asks of the groups. */

  /** The person's words started a turn: in a group chat or a seat, the count of messages between bots starts again. */
  private personSpoke(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    const id = t?.room ?? t?.seat;
    const g = id ? this.store.botGroups.find((x) => x.id === id) : undefined;
    if (g && g.between !== 0) this.put(g, { between: 0 });
  }

  /** `n` more messages went between bots in a group (a brief, a result, an ask, an answer): at the most, it holds and asks the person. */
  between(groupId: string, n: number) {
    const g = this.store.botGroups.find((x) => x.id === groupId);
    if (!g || g.ended) return;
    const between = g.between + n;
    if (between >= GROUP_BETWEEN_MAX && g.state !== "held") {
      const next = this.put(g, { between, state: "held", heldBy: "count" });
      this.note(next, HELD_COUNT);
    } else this.put(g, { between });
  }

  /** Whether a bot's task in line may start: one of a group that is stopped or ended waits, and so does one whose row waits for another row's work. */
  mayStart(task: BotTask) {
    if (!task.groupId) return true;
    const g = this.store.botGroups.find((x) => x.id === task.groupId);
    return Boolean(g && !g.ended && g.state !== "held" && !this.frozenIn(g) && !this.waitOf(task));
  }

  /** The row of the plan a group task is the work of, by its key (`g-<plan>-<rowKey>`, with `-again` or `-helper` after it). */
  private rowOf(task: BotTask) {
    const head = `g-${task.planId}-`;
    return task.planId && task.key.startsWith(head) ? task.key.slice(head.length).split("-")[0] : undefined;
  }

  /**
    What a group task in line waits for, if its row waits for another row (GroupRow.after) of its started plan, still the group's
    newest: the newest work of that row, until it ended done. A wait on a row left out, with no work or never made is no wait.
    One whose work failed, was stopped or whose bot was taken out keeps waiting, and says so: Try again on it makes new work,
    which it then waits for.
  */
  private waitOf(task: BotTask): { on: BotTask; why: string } | undefined {
    if (task.state !== "line") return undefined;
    const { on, row } = this.awaitedRow(task) ?? {};
    if (!on || !row || on.state === "done") return undefined;
    const name = row.who === "helper" ? undefined : this.nameOf(row.botId ?? "");
    const waits = `Waits for “${on.title}”`;
    const why =
      on.state === "line" || on.state === "working"
        ? afterPart(on.title, name)
        : on.state === "failed"
          ? `${waits}, which failed`
          : on.state === "gone"
            ? `${waits}, whose session was deleted`
            : on.stoppedBy === "out"
              ? `${waits}, ${name ? "whose bot was taken out" : "as the helper left the group"}`
              : `${waits}, which was stopped`;
    return { on, why };
  }

  /** The row a group task's row waits for, in its started plan still the group's newest, and that row's newest work. */
  private awaitedRow(task: BotTask): { on?: BotTask; row: GroupRow } | undefined {
    if (!task.groupId) return undefined;
    const g = this.store.botGroups.find((x) => x.id === task.groupId);
    const plan = g?.plan;
    if (!g || !plan?.started || plan.id !== task.planId) return undefined;
    const k = this.rowOf(task);
    const after = plan.rows.find((r) => rowKey(r) === k)?.after;
    const row = after ? plan.rows.find((r) => rowKey(r) === after) : undefined;
    if (!row || row.out || !row.title || !row.brief) return undefined;
    const on = this.tasksOf(g.id)
      .filter((x) => x.planId === plan.id && x.id !== task.id && this.rowOf(x) === after)
      .sort((x, y) => y.createdAt - x.createdAt)[0];
    return { on, row };
  }

  /**
    The work a group task waited for, once it ended done. The task's copy is made from it (Bots.startTask): a copy made from the
    folder, as any other is, would leave a review reading the code from before the change it waits for.
  */
  awaited(task: BotTask): BotTask | undefined {
    const on = this.awaitedRow(task)?.on;
    return on?.state === "done" ? on : undefined;
  }

  /** Each group task in line that waits for another row's work says what it waits for: nothing in the bots' lines writes it, as they skip it. */
  private sayWaits() {
    for (const task of this.store.botTasks) {
      if (!task.groupId || task.state !== "line") continue;
      const w = this.waitOf(task);
      if (w) this.bots.waits(task, w.why);
    }
  }
  /** Whether a started task may be sent its brief now. */
  mayGo(task: BotTask) {
    return this.mayStart(task);
  }

  /**
    The helpers' work of every group: not in any bot's line, so it starts at once, but one piece at a time in each group, as the
    helper has one session for all of it. A group whose lead is paused waits. In a project's own folder, one writer at a time.
  */
  pumpHelpers() {
    this.sayWaits();
    for (const g of this.store.botGroups) {
      if (g.ended || g.state === "held" || this.frozenIn(g)) continue;
      const lead = this.store.bots.find((b) => b.id === g.leadId);
      if (!lead || lead.paused || lead.retired) continue;
      const tasks = this.tasksOf(g.id).filter((x) => x.helper);
      const working = tasks.find((x) => x.state === "working");
      // A piece whose row waits for another row's work stands aside: the helper's next piece goes meanwhile.
      const line = tasks.filter((x) => x.state === "line" && !this.waitOf(x)).sort((x, y) => x.createdAt - y.createdAt);
      if (!line.length) continue;
      if (working) {
        for (const t of line) this.bots.waits(t, `After “${working.title}”`);
        continue;
      }
      // Nothing starts in a project being removed: a new copy of it would be made as it goes.
      if (this.bots.isProjectGoing(g.projectId)) continue;
      const next = line[0];
      for (const t of line.slice(1)) this.bots.waits(t, `After “${next.title}”`);
      const busy = next.inFolder ? this.bots.folderTaken(next) : undefined;
      if (busy) {
        this.bots.waits(next, busy);
        continue;
      }
      this.bots.startTask(next);
    }
  }

  /** Whether every row of a started plan with work has its task made (by its key, as makeTasks names it). */
  private allMade(g: BotGroup, plan: GroupPlan) {
    const made = (r: GroupRow) => this.store.botTasks.some((x) => x.groupId === g.id && (x.key === `g-${plan.id}-${rowKey(r)}` || (r.who === "bot" && x.key === `g-${plan.id}-lead` && x.botId === r.botId)));
    return plan.rows.every((r) => r.out || !r.title || !r.brief || made(r));
  }

  /**
    A piece of a group's work ended: when it was the last of its started plan's, the person is told once that the group's work is
    done, as the turns between bots tell nothing (runtime.ts). Kept on the plan, so a restart or a Try again doesn't tell it twice;
    an ended group's isn't told, as the person ended it.
  */
  planEnded(task: BotTask) {
    const g = task.groupId ? this.store.botGroups.find((x) => x.id === task.groupId) : undefined;
    // Work of its plan in line may have waited for this piece: done, it starts now; else it says why it still waits.
    if (g && !g.ended && this.tasksOf(g.id).some((x) => x.state === "line" && x.planId === task.planId)) this.bots.pump();
    const plan = g?.plan;
    if (!g || g.ended || !plan?.started || plan.told || task.planId !== plan.id) return;
    if (!this.allMade(g, plan)) return;
    const work = this.tasksOf(g.id).filter((x) => x.planId === plan.id);
    if (!work.length || !work.every((x) => ended(x.state))) return;
    this.put(g, { plan: { ...plan, told: Date.now() } });
    this.store.emit({ type: "notify", threadId: g.threadId, kind: "done", title: `${g.name}: the work is done`, body: work.length === 1 ? "Its one piece of work has ended." : `All ${work.length} pieces of its work have ended.` });
  }

  /** Whether a helper's work shares its copy with earlier work of the helper's that the person has landed already. */
  holdsLanded(task: BotTask | undefined) {
    return Boolean(task?.helper && task.threadId && this.store.botTasks.some((x) => x.id !== task.id && x.threadId === task.threadId && x.landed));
  }

  /**
    The group's earlier work that changed files, as its results said, for the turn that hears what came back now: whether each
    is landed in the person's folder or waits for Land. Leaves out the work in `now`.
  */
  earlier(groupId: string, now: string[]) {
    const g = this.store.botGroups.find((x) => x.id === groupId);
    const items = g && this.store.threads.some((t) => t.id === g.threadId) ? this.store.timeline(g.threadId) : [];
    return this.tasksOf(groupId).flatMap((task) => {
      if (now.includes(task.id)) return [];
      const r = items.find((x) => x.kind === "result" && x.taskId === task.id);
      if (r?.kind !== "result" || !r.files?.count) return [];
      return [{ title: task.title, helper: Boolean(task.helper), landed: Boolean(task.landed), inFolder: Boolean(task.inFolder) }];
    });
  }

  /** Who did a piece of a group's work, for the lead's words: the helper's is said apart (resultParts). */
  whoDid(taskId: string) {
    const task = this.store.botTasks.find((x) => x.id === taskId);
    return task && !task.helper ? this.nameOf(task.botId) : undefined;
  }

  /** The helper's session a later piece of the group's work goes to, while it is there and not put away; none for the first. */
  helperSession(task: BotTask) {
    if (!task.helper || !task.groupId) return undefined;
    const g = this.store.botGroups.find((x) => x.id === task.groupId);
    const t = g?.helperThreadId ? this.store.threads.find((x) => x.id === g.helperThreadId) : undefined;
    return t && !t.archived ? t : undefined;
  }

  /** A helper's work started in session `threadId`: the group's one helper session from now on. */
  helperStarted(task: BotTask, threadId: string) {
    const g = task.groupId ? this.store.botGroups.find((x) => x.id === task.groupId) : undefined;
    if (g && g.helperThreadId !== threadId) this.put(g, { helperThreadId: threadId });
  }

  /**
    A group's work session went out of plan: the group's chat says whose, and until when, in the warning colour. Once per limit,
    also across restarts (the line's id is the limit's).
  */
  limited(t: Thread) {
    if (t.status !== "limited" || !t.work?.groupId) return;
    const task = this.store.botTasks.find((x) => x.id === t.work!.taskId && x.threadId === t.id);
    const g = this.store.botGroups.find((x) => x.id === t.work!.groupId);
    if (!task || task.state !== "working" || !g || g.ended || !this.store.threads.some((x) => x.id === g.threadId)) return;
    const until = t.limit?.until;
    const said = this.store.timeline(t.id).findLast((x) => x.kind === "limit");
    const id = `gl_${task.id}_${said?.id ?? until ?? "open"}`;
    if (this.store.timeline(g.threadId).some((x) => x.id === id)) return;
    const who = task.helper ? "The helper" : this.nameOf(task.botId);
    this.note(g, until ? `${who}'s plan is used up until ${clockOf(until)}. It goes on then.` : `${who}'s plan is used up. It goes on when it opens again.`, { id, tone: "warn", ...(task.helper ? {} : { botId: task.botId }) });
  }

  /**
    A bot is being deleted: it leaves each group it is in as a take-out does (the next bot leads). A group with no bot left ends,
    and its chat goes with the bot's home; its work stays under Sessions.
  */
  async botGone(botId: string) {
    for (const g of this.store.botGroups.filter((x) => membersOf(x).includes(botId))) {
      const others = membersOf(g).filter((id) => id !== botId && this.store.bots.some((b) => b.id === id && !b.retired));
      if (others.length) {
        this.leave(this.store.botGroup(g.id), botId);
        continue;
      }
      if (!g.ended) this.endNow(g);
      if (this.store.threads.some((t) => t.id === g.threadId)) await this.bots.a.dropThread(g.threadId).catch((e) => console.error("[groups] bot gone", e));
    }
  }

  /** A project was removed: a group working there can't go on, so it ends, and says so in its chat. */
  projectRemoved(projectId: string) {
    for (const g of this.store.botGroups.filter((x) => x.projectId === projectId && !x.ended)) this.endNow(g, "Its project was removed, so the group ended.");
  }

  /* Asks between bots. */

  /** Where a bot answers in a group: the lead in the group chat, any other bot in its seat (none yet before it first speaks). */
  private chatIn(g: BotGroup, botId: string) {
    return botId === g.leadId ? this.store.threads.find((t) => t.id === g.threadId) : this.seatOf(g, botId);
  }

  /** An ask ends without an answer, with why; the asker hears so unless `quiet` (nobody is there to hear it). */
  private drop(a: BotAsk, why: string, quiet = false) {
    this.store.putBotAsk({ ...a, state: "dropped", why, endedAt: Date.now(), ...(quiet ? { heard: true as const } : {}) });
    if (!quiet) this.bots.deliver(a.from);
  }

  /**
    What waits for a bot in a group, given in one turn where it speaks there when it is free (bots.ts deliver): first an answer
    to its own ask (or that one was dropped), then the oldest ask to it. False, and nothing done, when nothing waits or it can't now.
  */
  wake(botId: string, g: BotGroup, again: boolean) {
    if (g.ended || g.state === "held" || this.frozenIn(g)) return false;
    const asks = this.store.botAsks.filter((a) => a.groupId === g.id).sort((x, y) => x.createdAt - y.createdAt);
    // Asks made in one turn are heard together, once all of them are answered or dropped: one answered early waits for the rest.
    // Not for a bot the person paused (or one out of the group): when all still out wait on such bots, what is back is heard
    // now, naming those as coming later, and each of their answers is heard on its own when it comes.
    const later = (a: BotAsk) => a.state === "waiting" && this.away(g, a.to);
    const ready = asks.find((a) => a.from === botId && askOver(a) && !a.heard && this.madeWith(a, asks).every((x) => askOver(x) || later(x)));
    const set = ready ? this.madeWith(ready, asks) : undefined;
    const heard = set?.filter((a) => askOver(a) && !a.heard);
    const asked = asks.find((a) => a.to === botId && a.state === "waiting");
    if (!heard && !asked) return false;
    const chat = this.chatIn(g, botId) ?? this.seatFor(g, botId);
    // An answer whose hearing failed isn't given again by itself while the chat stands failed, so a failing turn can't loop.
    if (heard && (again || chat.status !== "error")) return this.hear(botId, g, chat.id, heard, set!.filter(later));
    // A new ask is tried whatever the turn before it did: each ask is tried a counted number of times (answered drops it).
    return asked ? this.answer(botId, g, chat.id, asked) : false;
  }

  /** Whether a bot can't answer in a group now and won't by itself: the person paused it, or it is out of the group. */
  private away(g: BotGroup, botId: string) {
    const b = this.store.bots.find((x) => x.id === botId);
    return !b || b.paused === true || b.retired !== undefined || !membersOf(g).includes(botId);
  }

  /** A bot was paused: those waiting on its answers to asks made together with others hear the answers already back (wake). */
  paused(botId: string) {
    for (const from of new Set(this.store.botAsks.filter((a) => a.to === botId && a.state === "waiting").map((a) => a.from))) this.bots.deliver(from);
  }

  /** A turn of a chat about to begin, as "thread:turn": the key an ask keeps of the turns that answered or heard it. */
  private nextTurn(chatId: string) {
    return `${chatId}:${this.store.thread(chatId).turns + 1}`;
  }
  /** An ask's turns with `key` last, its marks kept whatever else is let go. */
  private turnsWith(a: BotAsk, key: string) {
    const all = a.turns ?? [];
    return [...all.filter(isMark), ...all.filter((k) => k !== key && !isMark(k)).slice(-6), key];
  }
  /** The asks made in the same turn as `a` (it among them, oldest first); one made before the turn was marked stands alone. */
  private madeWith(a: BotAsk, asks: BotAsk[]) {
    const mark = a.turns?.find((k) => isMark(k) && k !== ASKED_AGAIN);
    return mark ? asks.filter((x) => x.from === a.from && x.turns?.includes(mark)) : [a];
  }

  /**
    The asked bot's turn: the question, as another bot's words (asked once more, after a turn that ended with no words). Its last
    words are the answer (answered). It is cut past WAKE_TURN_MS, or after WAKE_QUIET_MS with nothing from its tool (cut).
  */
  private answer(botId: string, g: BotGroup, chatId: string, a: BotAsk) {
    const words = { from: this.nameOf(a.from), group: g, name: this.bots.namer(chatId) };
    const again = Boolean(a.turns?.includes(ASKED_AGAIN));
    return this.runtime.wakeBot(chatId, {
      prompt: again ? askAgainPrompt(a, words) : askPrompt(a, words),
      from: { kind: "wake", botId, why: "ask", askId: a.id },
      begins: () => {
        this.store.putBotAsk({ ...a, state: "asking", tries: a.tries + 1, turns: this.turnsWith(a, this.nextTurn(chatId)) });
        // The ask given to the asked bot is one message between bots; asked once more, it is the same message.
        if (!again) this.between(g.id, 1);
        this.edges.get(a.id)?.done();
        this.edges.set(a.id, watchTurn({ on: (fn) => this.store.on(fn), stop: (id) => this.runtime.stop(id, "other"), threadId: chatId, maxMs: WAKE_TURN_MS, quietMs: WAKE_QUIET_MS, onCut: (why) => this.cut(a.id, why), ...this.edgeTimers }));
      },
      ended: (end) => {
        this.edges.get(a.id)?.done();
        this.edges.delete(a.id);
        this.answered(a.id, chatId, end);
      },
    });
  }

  /** A turn answering an ask was cut at its edges: the ask is dropped with why, the asker hears so, and the group reads it in the warning colour. */
  private cut(askId: string, why: string) {
    const a = this.store.botAsks.find((x) => x.id === askId);
    if (!a || a.state !== "asking") return;
    const words = `${this.nameOf(a.to)} ${why}`;
    this.drop(a, words);
    const g = this.store.botGroups.find((x) => x.id === a.groupId);
    if (g && !g.ended) this.note(g, `${words}, so its answer to ${this.nameOf(a.from)} was dropped.`, { botId: a.to, tone: "warn" });
  }

  /**
    The asked bot's turn ended. With words, the ask is answered: kept, shown in the group chat when it answered from a seat (the
    lead's words are in the chat already), and given to the asker. Cut off before it began, stopped, or out of plan with nothing
    said, it waits to be asked again; failed with nothing said, it is dropped, and the asker hears so. A turn that asked other
    bots first only said it asked: the ask is relaying, and its answer is the words of the turn that hears theirs (heardEnd).
  */
  private answered(askId: string, chatId: string, end: { turn: number; status: string } | null) {
    const a = this.store.botAsks.find((x) => x.id === askId);
    // Dropped meanwhile (taken out, the group ended): its end says nothing more.
    if (!a || a.state !== "asking") return;
    const back = () => this.store.putBotAsk({ ...a, state: "waiting", tries: Math.max(0, a.tries - 1) });
    if (!end) return void back();
    const items = this.store.threads.some((t) => t.id === chatId) ? this.store.timeline(chatId).filter((x) => x.turn === end.turn) : [];
    const words = lastWords(items);
    const did = items.some((x) => (x.kind === "text" && x.text.trim()) || x.kind === "tool");
    if (end.status === "stopped" || (end.status === "limited" && !did)) return void back();
    if (this.openFor(a.id).length) {
      this.store.putBotAsk({ ...a, state: "relaying" });
      // What it said meanwhile ("I asked Gull") is its own words in the group, not the answer.
      const g = this.store.botGroups.find((x) => x.id === a.groupId);
      if (g && !g.ended && this.store.threads.find((t) => t.id === chatId)?.seat !== undefined) this.sayIn(g, `gs_${chatId}_${end.turn}`, { by: a.to, text: words });
      return;
    }
    if (end.status === "error" && !words) return void this.drop(a, `${this.nameOf(a.to)} couldn't answer: its turn failed`);
    // A turn that ended with no words at all is asked once more (not counted as a cut), and a second one drops the ask.
    if (!words && end.status !== "limited") {
      if (a.turns?.includes(ASKED_AGAIN)) return void this.drop(a, `${this.nameOf(a.to)} gave no answer`);
      this.store.putBotAsk({ ...a, state: "waiting", tries: Math.max(0, a.tries - 1), turns: [...(a.turns ?? []), ASKED_AGAIN] });
      return void this.bots.deliver(a.to);
    }
    this.settle(a, chatId, end.turn, words);
  }

  /** The asks made for an ask that haven't come back and been heard yet: while there are any, its answer waits (relaying). */
  private openFor(askId: string) {
    return this.store.botAsks.filter((c) => c.parent === askId && !(askOver(c) && c.heard && !c.hearing));
  }

  /** An ask is answered with words said in the asked bot's turn `turn` of chat `chatId`: shown from a seat, and given to the asker. */
  private settle(a: BotAsk, chatId: string, turn: number, words: string) {
    this.store.putBotAsk({ ...this.store.botAsks.find((x) => x.id === a.id)!, state: "answered", answer: words, endedAt: Date.now() });
    const g = this.store.botGroups.find((x) => x.id === a.groupId);
    const seat = this.store.threads.find((t) => t.id === chatId);
    if (g && !g.ended && seat?.seat !== undefined) this.sayIn(g, `gs_${chatId}_${turn}`, { by: a.to, to: a.from, text: words, askId: a.id });
    this.bots.deliver(a.from);
  }

  /**
    The asker's turn that hears the answers to its asks of one turn (or that they were dropped), all in one. Marked heard as it
    begins, so each is heard once. `later`: asks of that turn to paused bots, named as answers to come.
  */
  private hear(botId: string, g: BotGroup, chatId: string, list: BotAsk[], later: BotAsk[] = []) {
    const a = list[0];
    // Asked for another bot's ask, whose answer waits for this one's: its words this turn are that answer.
    const owed = a.parent ? this.store.botAsks.find((x) => x.id === a.parent && x.state === "relaying") : undefined;
    const others = owed ? this.openFor(owed.id).filter((x) => !list.some((y) => y.id === x.id)).length : 0;
    const o = { group: g, lead: botId === g.leadId, ...(owed ? { owes: { from: this.nameOf(owed.from), text: owed.text, more: others > 0 } } : {}) };
    return this.runtime.wakeBot(chatId, {
      prompt: list.length === 1 && !later.length ? answerPrompt(a, { ...o, to: this.nameOf(a.to) }) : answersPrompt(list.map((x) => ({ ask: x, to: this.nameOf(x.to) })), { ...o, later: later.map((x) => ({ ask: x, to: this.nameOf(x.to) })) }),
      from: { kind: "wake", botId, why: "answer", askId: a.id },
      begins: () => {
        for (const x of list) {
          const now = this.store.botAsks.find((y) => y.id === x.id)!;
          this.store.putBotAsk({ ...now, heard: true, hearing: true, turns: this.turnsWith(now, this.nextTurn(chatId)) });
        }
        // Each answer given back is one message between bots; a drop is Liner Code's word, not a bot's.
        const answers = list.filter((x) => x.state === "answered").length;
        if (answers) this.between(g.id, answers);
      },
      ended: (end) => this.heardEnd(list.map((x) => x.id), chatId, end),
    });
  }

  /**
    The asker's turn that heard an answer ended. Failed or out of plan with nothing said or done, or stopped (the person's Stop,
    a hand-over), it heard nothing: it is given again, the stopped one when the chat is free. Otherwise its words go to the group
    from a seat; and when the ask was asked for another bot's ask whose answer waits, they are that answer once no other ask
    made for it is still out.
  */
  private heardEnd(askIds: string[], chatId: string, end: { turn: number; status: string } | null) {
    const list = askIds.flatMap((id) => this.store.botAsks.filter((x) => x.id === id)).map(({ hearing: _w, ...rest }) => rest);
    if (!list.length) return;
    const a = list[0];
    const chat = this.store.threads.find((t) => t.id === chatId);
    const items = chat && end ? this.store.timeline(chatId).filter((x) => x.turn === end.turn) : [];
    const did = items.some((x) => (x.kind === "text" && x.text.trim()) || x.kind === "tool");
    if (!end || end.status === "stopped" || ((end.status === "error" || end.status === "limited") && !did)) {
      for (const x of list) {
        const { heard: _h, ...back } = x;
        this.store.putBotAsk(back);
      }
      if (end?.status === "stopped") this.bots.deliver(a.from);
      return;
    }
    for (const x of list) this.store.putBotAsk({ ...x, heard: true });
    const g = this.store.botGroups.find((x) => x.id === a.groupId);
    if (!g || g.ended || !chat) return;
    const words = lastWords(items);
    const owed = a.parent ? this.store.botAsks.find((x) => x.id === a.parent && x.state === "relaying") : undefined;
    if (owed && !this.openFor(owed.id).length) return void this.settle(owed, chatId, end.turn, words);
    if (chat.seat !== undefined) this.sayIn(g, `gs_${chatId}_${end.turn}`, { by: a.from, text: words });
  }

  /** Words said in the group chat by someone other than the lead's own turn, put once by their id. */
  private sayIn(g: BotGroup, id: string, w: { by: string; to?: string; text: string; askId?: string; ask?: true }) {
    const chat = this.store.threads.find((t) => t.id === g.threadId);
    if (!chat || !w.text.trim() || this.store.timeline(chat.id).some((x) => x.id === id)) return;
    this.store.putItem(chat.id, { kind: "groupsay", id, turn: chat.turns, at: Date.now(), by: w.by, ...(w.to ? { to: w.to } : {}), text: w.text, ...(w.askId ? { askId: w.askId } : {}), ...(w.ask ? { ask: true as const } : {}) });
  }

  /**
    A seat's turn ended: its last words are copied into the group chat, once (by the turn), to the person when they started it
    with @. A turn that answered an ask or heard an answer is the ask's: its end puts its words in the chat (answered, heardEnd),
    and one cut off by Stop or a restart puts none, as it is asked or heard again.
  */
  seatIdle(t: Thread) {
    if (t.seat === undefined || t.bot === undefined) return;
    const g = this.store.botGroups.find((x) => x.id === t.seat);
    if (!g || g.ended) return;
    const items = this.store.timeline(t.id);
    const last = items.findLast((x) => x.kind === "turn");
    if (last?.kind !== "turn" || last.status === "running" || this.runtime.isRunning(t.id)) return;
    const key = `${t.id}:${last.turn}`;
    if (this.store.botAsks.some((a) => a.groupId === g.id && a.turns?.includes(key))) return;
    const turn = items.filter((x) => x.turn === last.turn);
    const yours = turn.some((x) => x.kind === "user" && !x.from);
    this.sayIn(g, `gs_${t.id}_${last.turn}`, { by: t.bot, ...(yours ? { to: "you" } : {}), text: lastWords(turn) });
  }

  /**
    The chain of asks the turn running now in a chat goes on with: how far it has gone (0 for a turn the person or a result
    started), and the ask whose answer waits for the asks made in it. Read from the asks kept in the store, so a restart keeps it:
    a turn answering an ask is that ask's (asking), one hearing an answer is that answer's (hearing), and its chain's.
  */
  private chainIn(chat: Thread): { hop: number; parent?: string } {
    if (this.runtime.personSpoke(chat.id)) return { hop: 0 };
    const g = this.store.botGroups.find((x) => x.id === (chat.room ?? chat.seat));
    const asks = g ? this.store.botAsks.filter((a) => a.groupId === g.id) : [];
    const answering = asks.find((a) => a.to === chat.bot && a.state === "asking");
    if (answering) return { hop: answering.hop, parent: answering.id };
    const hearing = asks.find((a) => a.from === chat.bot && a.hearing);
    if (!hearing) return { hop: 0 };
    const owed = hearing.parent ? asks.find((a) => a.id === hearing.parent && a.state === "relaying") : undefined;
    return { hop: hearing.hop, ...(owed ? { parent: owed.id } : {}) };
  }

  /** group_ask: one bot asks another of the group, in words. Never the helper, never itself, and never past GROUP_HOPS_MAX hand-ons. */
  private ask(chat: Thread, g: BotGroup, args: Record<string, unknown>): McpResult {
    const from = chat.bot!;
    if (!membersOf(g).includes(from)) return fail("You aren't in this group now.");
    const to = String(args.to ?? "").trim();
    const question = String(args.question ?? "").trim();
    if (/^@?(the )?helper$/i.test(to)) return fail("The helper can't be asked: it is a plain session with no name or memory. Ask a bot of the group.");
    const target = this.memberNamed(g, to);
    if (!target) return fail(`There's no bot called “${clip(to, 40)}” in this group. Its bots: ${membersOf(g).map((id) => this.nameOf(id)).join(", ")}.`);
    if (target === from) return fail("That is you: ask another bot of the group.");
    if (!question || question.length > 2000) return fail("Ask one question, in up to 2,000 characters.");
    // The same question to the same bot while the first still waits for its answer gets that one: no second ask, and no second
    // message between bots, however often the model asks it again.
    const same = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
    const had = this.store.botAsks.find((x) => x.groupId === g.id && x.from === from && x.to === target && (x.state === "waiting" || x.state === "asking" || x.state === "relaying") && same(x.text) === same(question));
    if (had) return text(`You asked ${this.nameOf(target)} this already, and its answer hasn't come back yet: it was not asked again. Its answer comes back to you here as a message from Liner Code. End your turn now; don't wait for it.`);
    const chain = this.chainIn(chat);
    const hop = chain.hop + 1;
    if (hop > GROUP_HOPS_MAX) return fail(`That would be hand-on ${hop} in one chain of asks, past the ${GROUP_HOPS_MAX} a chain may have, so it wasn't asked. Answer with what you know, or ask the person.`);
    // Marked with the turn it is made in, so the asks of one turn are heard together.
    const a: BotAsk = { id: uid("ask"), groupId: g.id, from, to: target, text: question, hop, state: "waiting", tries: 0, ...(chain.parent ? { parent: chain.parent } : {}), turns: [`${ASKED_IN}${chat.id}:${this.store.thread(chat.id).turns}`], createdAt: Date.now() };
    this.store.putBotAsk(a);
    this.sayIn(g, `ga_${a.id}`, { by: from, to: target, text: question, askId: a.id, ask: true });
    // Asked once the asking turn's call is answered: the asked bot's line is its own.
    queueMicrotask(() => this.bots.deliver(target));
    const name = this.nameOf(target);
    const why = g.state === "held" ? " The group is stopped, so it waits until the person goes on." : this.store.bots.find((b) => b.id === target)?.paused ? ` ${name} is paused, so it waits until the person turns it on.` : "";
    const owed = chain.parent ? this.store.botAsks.find((x) => x.id === chain.parent) : undefined;
    const then = owed ? ` You answer ${this.nameOf(owed.from)} once it is back.` : "";
    return text(`Asked ${name}.${why} Its answer comes back to you here as a message from Liner Code, with those of any other bot you ask in this turn. End your turn now; don't wait for it.${then}`);
  }

  /**
    As the engine starts: a group chat no group names goes (a crash as one was made), and a seat no group or bot of it names; a
    group with no bot left ends, and one whose bot is gone loses it; a plan started before the engine stopped has all its tasks;
    an ask cut off by the stop is asked once more, or dropped at its second cut, and an answer whose hearing it cut is given
    again; and a seat's last words are in the chat.
  */
  engineStarted() {
    const store = this.store;
    for (const t of store.threads.filter((x) => (x.room !== undefined && !store.botGroups.some((g) => g.id === x.room)) || (x.seat !== undefined && !store.botGroups.some((g) => g.id === x.seat && membersOf(g).includes(x.bot ?? "") && g.leadId !== x.bot)))) {
      store.removeThread(t.id);
      store.emit({ type: "thread.removed", id: t.id });
    }
    for (const g of store.botGroups.filter((x) => !x.ended)) {
      const gone = membersOf(g).filter((id) => !store.bots.some((b) => b.id === id && !b.retired));
      // As a delete that finished would have: its unfinished work stops for good and its asks are dropped.
      if (gone.length === membersOf(g).length) this.endNow(g);
      else for (const id of gone) this.leave(store.botGroup(g.id), id);
    }
    // A turn going now (this ran twice) wasn't cut: its end settles its ask.
    const going = (a: BotAsk) => {
      const key = a.turns?.at(-1);
      return key !== undefined && this.runtime.isRunning(key.slice(0, key.lastIndexOf(":")));
    };
    // A group whose bots moved to another computer carries nothing on here: its asks are that computer's.
    const away = (a: BotAsk) => {
      const g = store.botGroups.find((x) => x.id === a.groupId);
      return Boolean(g && this.frozenIn(g));
    };
    for (const a of store.botAsks.filter((x) => x.state === "asking" && !going(x) && !away(x))) {
      if (a.tries >= 2) this.drop(a, "it was cut off twice as Liner Code restarted");
      else store.putBotAsk({ ...a, state: "waiting" });
    }
    for (const a of store.botAsks.filter((x) => x.hearing && !going(x) && !away(x))) {
      const { hearing: _w, heard: _h, ...rest } = a;
      store.putBotAsk(rest);
    }
    for (const t of store.threads.filter((x) => x.seat !== undefined)) this.seatIdle(t);
    for (const g of store.botGroups.filter((x) => !x.ended && x.plan?.started)) {
      if (this.allMade(g, g.plan!) || this.frozenIn(g)) continue;
      const project = store.projects.find((x) => x.id === g.projectId);
      if (!project) continue;
      void this.bots
        .commits(project.path)
        .then((has) => {
          this.makeTasks(store.botGroup(g.id), !has);
          this.bots.pump();
        })
        .catch((e) => console.error("[groups] start", e));
    }
  }

  /* The bots' tools in a group (bot-tools.ts GROUP_TOOLS): the lead's in the group chat, a member's in its seat. */

  call(chat: Thread, tool: string, args: Record<string, unknown>): McpResult {
    const id = chat.room ?? chat.seat;
    const g = id ? this.store.botGroups.find((x) => x.id === id) : undefined;
    if (!g) return fail("This group is gone.");
    if (g.ended) return fail("This group was ended.");
    if (tool === "group_ask") return this.ask(chat, g, args);
    if (tool === "group_plan") return chat.room !== undefined && chat.bot === g.leadId ? this.plan(g, args) : fail("Only the lead makes the group's plan.");
    return text(this.status(g, chat.bot));
  }

  /**
    group_plan: a new card with Start, a row per bot of the group in its order (and the helper's, if it is in). A bot the lead
    gave nothing is left out, "Not needed for this", and the person may bring it in anyway; the lead with nothing to do plans and
    brings the results. A row with work may wait for another row with work (`after`), never its own and never round in a
    circle. The plan that waits is replaced; a started one is never changed, so this makes a new one, but not while work of it
    still waits for another row's: the waits are read from the newest plan, and a new one would start that work at once.
  */
  private plan(g: BotGroup, args: Record<string, unknown>): McpResult {
    if (!Array.isArray(args.rows) || !args.rows.length) return fail("rows is a list: one row per bot with a part, and a title and brief for its work.");
    const waiting = g.plan?.started ? this.tasksOf(g.id).filter((x) => x.planId === g.plan!.id && this.waitOf(x)) : [];
    if (waiting.length) {
      const who = waiting.map((x) => (x.helper ? "the helper" : this.nameOf(x.botId)));
      return fail(`Work of the plan the person started still waits for another row's (${who.join(", ")}), and a new plan now would start it at once. Make the new plan once that work has started, or ask the person to stop it.`);
    }
    const members = membersOf(g);
    const names = [...members.map((id) => this.nameOf(id)), ...(g.helper ? ["helper"] : [])];
    const given = new Map<string, GroupRow>();
    for (const v of args.rows) {
      if (!v || typeof v !== "object" || Array.isArray(v)) return fail("Each row is bot, part, and title and brief for its work.");
      const o = v as Record<string, unknown>;
      const said = String(o.bot ?? "").trim();
      const helper = /^@?(the )?helper$/i.test(said);
      const botId = helper ? undefined : this.memberNamed(g, said);
      if ((helper && !g.helper) || (!helper && !botId)) return fail(`There's no ${helper ? "helper" : `bot called “${clip(said, 40)}”`} in this group. The rows can be for: ${names.join(", ")}.`);
      const key = helper ? "helper" : botId!;
      const who = helper ? "The helper" : this.nameOf(botId!);
      if (given.has(key)) return fail(`${who} has two rows: give it one.`);
      const part = String(o.part ?? "").replace(/\s+/g, " ").trim();
      const title = String(o.title ?? "").replace(/\s+/g, " ").trim();
      const brief = String(o.brief ?? "").trim();
      if (!part || part.length > 120) return fail(`${who}'s part says it in a few words (120 characters at most).`);
      if (title.length > 80) return fail(`${who}'s title says its work in a few words (80 characters at most).`);
      if (brief && !title) return fail(`${who} has a brief but no title: give its work a title too.`);
      if (title && (brief.length < 10 || brief.length > 8000)) return fail(`${who}'s brief says all its session needs, in 10 to 8,000 characters: it reads nothing of this chat.`);
      const waits = String(o.after ?? "").trim();
      let after: string | undefined;
      if (waits) {
        const onHelper = /^@?(the )?helper$/i.test(waits);
        after = onHelper ? (g.helper ? "helper" : undefined) : this.memberNamed(g, waits);
        if (!after) return fail(`${who}'s after names “${clip(waits, 40)}”, which has no row in this plan. after is another row's bot: ${names.join(", ")}.`);
        if (after === key) return fail(`${who}'s after names its own row: a row waits for another row's work, or for none.`);
        if (!title) return fail(`${who} has no work, so it has nothing to wait with: give after only to a row with work.`);
      }
      given.set(key, { ...(helper ? { who: "helper" as const } : { who: "bot" as const, botId }), part, ...(title ? { title, brief } : {}), ...(after ? { after } : {}) });
    }
    if (![...given.values()].some((r) => r.title)) return fail("Give at least one row work: a title and a brief.");
    const rowName = (k: string) => (k === "helper" ? "the helper" : this.nameOf(k));
    for (const [key, r] of given) {
      if (!r.after) continue;
      if (!given.get(r.after)?.title) return fail(`${rowName(key)} waits for ${rowName(r.after)}, which has no work in this plan. Give it work, or leave after out.`);
      // Round in a circle, none of them could ever start.
      const seen = [key];
      for (let at: string | undefined = r.after; at; at = given.get(at)?.after) {
        if (seen.includes(at)) return fail(`The waits go round in a circle (${[...seen.slice(seen.indexOf(at)), at].map(rowName).join(" waits for ")}), so none of them could start. Let one of them start at Start.`);
        seen.push(at);
      }
    }
    const rows: GroupRow[] = members.map((id) => given.get(id) ?? (id === g.leadId ? { who: "bot", botId: id, part: LEAD_PART } : { who: "bot", botId: id, part: NOT_NEEDED, out: true }));
    if (g.helper) rows.push(given.get("helper") ?? { who: "helper", part: NOT_NEEDED, out: true });
    const plan: GroupPlan = { id: uid("plan"), rows, at: Date.now() };
    // Made while the group is stopped, it waits: Go on brings the card back with Start.
    const next = this.put(g, { plan, ...(g.state === "held" ? {} : { state: "plan" as const }) });
    const chat = this.store.thread(g.threadId);
    this.store.putItem(chat.id, { kind: "groupplan", id: `gp_${plan.id}`, turn: chat.turns, at: Date.now(), groupId: next.id, planId: plan.id });
    return text("The person sees the card with Start. Say in one short sentence that this is the plan, then end your turn.");
  }

  /**
    group_status: who is in the group, the plan, where each bot's work stands (out of plan until when included), what was said
    to the group's bots lately, and the count of messages between bots. `you`: the bot reading it.
  */
  private status(g: BotGroup, you?: string) {
    const me = (id: string) => (id === you ? `You (${this.nameOf(id)})` : this.nameOf(id));
    const plan = g.plan;
    const who = [
      ...membersOf(g).map((id) => {
        const b = this.store.bots.find((x) => x.id === id);
        return `- ${me(id)}${id === g.leadId ? ", the lead" : ""}${b?.limit === "reads" ? ", only reads" : ""}${b?.paused ? ", paused by the person: its work and asks wait" : ""}`;
      }),
      ...(g.helper ? ["- The helper: a plain session with no name, job or memory. It can't be asked."] : []),
    ].join("\n");
    const rows = plan
      ? plan.rows.map((r) => `- ${r.who === "helper" ? "The helper" : me(r.botId ?? "")}: ${r.part}${r.title ? `. Work: “${r.title}”` : ". No work of its own"}${r.after ? `, after ${r.after === "helper" ? "the helper's" : `${this.nameOf(r.after)}'s`} work` : ""}${r.out ? " (left out)" : ""}`).join("\n")
      : "";
    const where =
      g.state === "held"
        ? g.heldBy === "count"
          ? `The group is stopped after ${GROUP_BETWEEN_MAX} messages between bots: nothing starts until the person goes on.`
          : "The person stopped the group: nothing starts until they go on."
        : plan && !plan.started
          ? "The plan waits for the person's Start."
          : "";
    const tasks = this.tasksOf(g.id).sort((x, y) => y.createdAt - x.createdAt).slice(0, 12);
    const items: Item[] = this.store.threads.some((t) => t.id === g.threadId) ? this.store.timeline(g.threadId) : [];
    const lately = items
      .filter((x) => x.kind === "groupsay")
      .slice(-8)
      .flatMap((x) => (x.kind === "groupsay" ? [`- ${x.by === "you" ? "The person" : me(x.by)}${x.to ? ` ${x.ask ? "asked" : "to"} ${x.to === "you" ? "the person" : me(x.to)}` : ""}: ${clip(x.text.replace(/\s+/g, " ").trim(), 300)}`] : []));
    return [
      `Who is in the group:\n${who}`,
      plan ? `The plan${plan.started ? " (started)" : ""}:\n${rows}` : "There's no plan yet.",
      where,
      tasks.length
        ? `The group's work:\n${tasks.map((t) => `- ${t.helper ? "The helper" : me(t.botId)}: ${this.bots.line(t)}${this.holdsLanded(t) && !t.landed ? " Its copy also holds earlier work of the helper's that is landed already: only its new changes wait for Land." : ""}`).join("\n")}`
        : "The group has no work yet.",
      lately.length ? `Said in the group lately (${INFO_ONLY}):\n${lately.join("\n")}` : "",
      `Messages between bots since the person last wrote: ${g.between} of ${GROUP_BETWEEN_MAX}.`,
    ]
      .filter(Boolean)
      .join("\n\n");
  }
}
