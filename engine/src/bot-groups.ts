/*
  Group chats (contracts/src/bots.ts BotGroup): one lead bot and one helper, working in one project of the person's. The chat
  is the lead speaking, in a session of its own in the lead's hidden home (Thread.room, beside Thread.bot), and only talks:
  the lead makes a plan with group_plan, and nothing starts until the person presses Start. Each row with work then becomes
  an ordinary bot task (bots.ts): the lead's goes through the lead's one-at-a-time line, the helper's starts at once in a
  session of its own, a plain one with no bot's name, job or memory, which the group keeps for all its later work.

  Only the person's presses come here (api.ts botGroups.*): make, rename, leave a row out, Start, Stop, Go on, End and Undo.
  The lead's tools reach only the plan and where its work stands (call). Everything is kept in the store, so a restart picks
  up where it was (start): a started plan has its tasks, a held group stays held, an ended one stays ended.
*/
import type { BotGroup, BotTask, BotTaskState, GroupPlan, GroupRow, Thread } from "../../contracts/src/index.ts";
import { emptyUsage, GROUP_BETWEEN_MAX, GROUP_NAME_MAX } from "../../contracts/src/index.ts";
import type { McpResult } from "./agent-tools.ts";
import type { Bots, BotsRuntime } from "./bots.ts";
import { uid, type Store } from "./store.ts";

const ended = (s: BotTaskState) => s !== "line" && s !== "working";
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });

/** What the person sees go back on: words a session cut off mid-turn by the group's Stop is told on Go on. */
export const GO_ON = "Go on from where you stopped.";
export const HELD_COUNT = `Stopped after ${GROUP_BETWEEN_MAX} messages between bots. Go on when you're ready.`;

/** A group's name from the person's first message: its first few words, as they wrote them (a code name keeps its case). */
export function groupNameOf(words: string) {
  const first = words.replace(/\s+/g, " ").trim().split(" ").slice(0, 4).join(" ").replace(/[\s.,;:!?…-]+$/, "");
  return clip(first, GROUP_NAME_MAX) || "Group chat";
}

export class BotGroups {
  private bots: Bots;
  private store: Store;
  private runtime: BotsRuntime;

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

  /** A group not ended, as the person's presses need it. */
  private live(id: string) {
    const g = this.store.botGroup(String(id ?? ""));
    if (g.ended) throw new Error("This group was ended.");
    return g;
  }

  private put(g: BotGroup, patch: Partial<BotGroup>) {
    const next: BotGroup = { ...this.store.botGroup(g.id), ...patch, updatedAt: Date.now() };
    for (const k of Object.keys(next) as (keyof BotGroup)[]) if (next[k] === undefined) delete next[k];
    return this.store.putBotGroup(next);
  }

  /** A quiet line in the group's chat. */
  private note(g: BotGroup, words: string) {
    const chat = this.store.threads.find((t) => t.id === g.threadId);
    if (chat) this.store.putItem(chat.id, { kind: "groupnote", id: uid("it"), turn: chat.turns, at: Date.now(), text: words });
  }

  /** The groups a bot leads that haven't ended. */
  ofLead(botId: string) {
    return this.store.botGroups.filter((g) => g.leadId === botId && !g.ended);
  }

  tasksOf(groupId: string) {
    return this.store.botTasks.filter((x) => x.groupId === groupId);
  }

  private leadName(g: BotGroup) {
    return this.store.bots.find((b) => b.id === g.leadId)?.name ?? "The lead";
  }

  /* The person's presses (api.ts botGroups.*). */

  /**
    botGroups.create: the group, its chat in the lead's home, and the person's first message sent there as theirs, so the lead
    answers it (with a plan). Only with a lead that is on, in a project of the person's own.
  */
  async create(p: { leadId: string; projectId: string; text: string; files?: { name: string; data: string }[] }) {
    const lead = this.bots.live(String(p.leadId ?? ""));
    if (lead.paused) throw new Error(`${lead.name} is paused. Turn it on first.`);
    const words = String(p.text ?? "").trim();
    if (!words) throw new Error("Say what the group should do.");
    const project = this.bots.projects().find((x) => x.id === p.projectId);
    if (!project) throw new Error("A group works in a project of yours. Pick one.");
    const name = groupNameOf(words);
    const now = Date.now();
    const id = uid("grp");
    const chat: Thread = { id: uid("th"), projectId: lead.projectId, title: name, agent: lead.agent, ...(lead.effort ? { effort: lead.effort } : {}), status: "idle", access: "read", review: false, bot: lead.id, room: id, turns: 0, usage: emptyUsage(), createdAt: now, updatedAt: now };
    // The chat first: a crash before the group leaves a chat no group names, which start() takes away.
    this.store.putThread(chat);
    const g = this.store.putBotGroup({ id, name, leadId: lead.id, helper: true, projectId: project.id, threadId: chat.id, state: "on", between: 0, createdAt: now, updatedAt: now });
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

  /** botGroups.row: leaves a row of the plan that waits for Start out, or brings it back. */
  row(p: { id: string; who: GroupRow["who"]; out: boolean }) {
    const g = this.live(p.id);
    if (!g.plan || g.plan.started) throw new Error("There's no plan waiting for Start.");
    const i = g.plan.rows.findIndex((r) => r.who === p.who);
    if (i < 0) throw new Error("That row isn't in the plan.");
    const out = Boolean(p.out);
    if (Boolean(g.plan.rows[i].out) === out) return g;
    const rows = g.plan.rows.map((r, j) => {
      if (j !== i) return r;
      const { out: _o, ...rest } = r;
      return out ? { ...rest, out: true } : rest;
    });
    const next = this.put(g, { plan: { ...g.plan, rows } });
    const who = p.who === "helper" ? "The helper" : this.leadName(g);
    this.note(next, out ? `${who} is left out.` : `${who} is back in.`);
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
    pressed again (each has the plan's id in its name), then the line moves. In a folder with no commits the work is done in the
    folder itself: Start is the person's yes to that, and only one writer works there at a time.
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
    g = this.put(g, { plan: { ...g.plan, started: Date.now() }, state: "on" });
    // The note first, so the chat reads the press, then the work it started.
    this.note(g, "You pressed Start.");
    this.makeTasks(g, noCommits);
    this.bots.pump(g.leadId);
    return this.store.botGroup(g.id);
  }

  /** The tasks of a started plan, each made once: by its key, the plan's id and whose row it is. */
  private makeTasks(g: BotGroup, noCommits: boolean) {
    const plan = g.plan;
    if (!plan?.started) return;
    const chat = this.store.threads.find((t) => t.id === g.threadId);
    for (const r of plan.rows) {
      if (r.out || !r.title || !r.brief) continue;
      const key = `g-${plan.id}-${r.who}`;
      if (this.store.botTasks.some((x) => x.botId === g.leadId && x.key === key)) continue;
      const task: BotTask = { id: uid("task"), botId: g.leadId, key, title: r.title, brief: r.brief, projectId: g.projectId, state: "line", groupId: g.id, planId: plan.id, ...(r.who === "helper" ? { helper: true as const } : {}), ...(noCommits ? { inFolder: true } : {}), createdAt: Date.now() };
      this.store.putTask(task);
      if (chat) this.store.putItem(chat.id, { kind: "work", id: `work_${task.id}`, turn: chat.turns, at: Date.now(), taskId: task.id, title: task.title, projectId: g.projectId });
    }
  }

  /**
    botGroups.stop: the group holds. The turns going now in its sessions and its chat stop; its work is held, not ended (Go on
    carries it on), and work in line stays in line.
  */
  stop(p: { id: string }) {
    const g = this.live(p.id);
    if (g.state === "held" && g.heldBy === "you") return g;
    const next = this.put(g, { state: "held", heldBy: "you" });
    for (const task of this.tasksOf(g.id).filter((x) => x.state === "working")) {
      this.store.putTask({ ...task, held: true });
      if (task.threadId && this.runtime.isRunning(task.threadId)) this.runtime.stop(task.threadId, "you");
    }
    if (this.runtime.isRunning(g.threadId)) this.runtime.stop(g.threadId, "you");
    this.note(next, "Stopped by you.");
    return next;
  }

  /**
    botGroups.goOn: the group goes on. A session cut off mid-turn is told to carry on, one never briefed is briefed, one that
    ended meanwhile ends now; the line moves and what came back meanwhile is given to the lead.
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
    this.bots.pump(g.leadId);
    this.bots.deliver(g.leadId, true);
    return this.store.botGroup(g.id);
  }

  /** botGroups.end: the group ends. Its unfinished work stops for good and its chat closes; its work stays under Sessions. */
  end(p: { id: string }) {
    return this.endNow(this.live(p.id));
  }

  private endNow(g: BotGroup, words?: string) {
    const next = this.put(g, { ended: Date.now(), heldBy: undefined });
    for (const task of this.tasksOf(g.id).filter((x) => !ended(x.state))) {
      if (task.threadId && this.runtime.isRunning(task.threadId)) this.runtime.stop(task.threadId, "you");
      // The group is ended first, so no result goes to its closed chat.
      this.bots.end(task, "stopped", "The group was ended before this work did.");
    }
    if (this.runtime.isRunning(g.threadId)) this.runtime.stop(g.threadId, "you");
    if (words) this.note(next, words);
    this.bots.pump(g.leadId);
    return this.store.botGroup(g.id);
  }

  /** botGroups.undoEnd: the chat comes back; the work stopped as it ended stays stopped. */
  undoEnd(p: { id: string }) {
    const g = this.store.botGroup(String(p.id ?? ""));
    if (!g.ended) return g;
    const lead = this.store.bots.find((b) => b.id === g.leadId);
    if (!lead || lead.retired || !this.store.threads.some((t) => t.id === g.threadId)) throw new Error("Its lead was deleted, so the group can't come back.");
    if (!this.store.projects.some((x) => x.id === g.projectId)) throw new Error("Its project was removed, so the group can't come back.");
    const stopped = this.tasksOf(g.id).some((x) => x.state === "stopped" && x.endedAt !== undefined && x.endedAt >= g.ended!);
    const next = this.put(g, { ended: undefined, state: g.plan && !g.plan.started ? "plan" : "on", heldBy: undefined });
    this.note(next, stopped ? "Brought back. The work that stopped when it ended stays stopped." : "Brought back.");
    // What came back while it was ended, and wasn't heard, is heard now.
    this.bots.deliver(g.leadId, true);
    this.bots.pump(g.leadId);
    return this.store.botGroup(g.id);
  }

  /* What bots.ts asks of the groups. */

  /** The person's words started a turn: in a group chat, the count of messages between bots starts again. */
  private personSpoke(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    const g = t?.room ? this.store.botGroups.find((x) => x.id === t.room) : undefined;
    if (g && g.between !== 0) this.put(g, { between: 0 });
  }

  /** `n` more messages went between bots in a group (a brief sent, results given to the lead): at the most, it holds and asks the person. */
  between(groupId: string, n: number) {
    const g = this.store.botGroups.find((x) => x.id === groupId);
    if (!g || g.ended) return;
    const between = g.between + n;
    if (between >= GROUP_BETWEEN_MAX && g.state !== "held") {
      const next = this.put(g, { between, state: "held", heldBy: "count" });
      this.note(next, HELD_COUNT);
    } else this.put(g, { between });
  }

  /** Whether a lead's task in line may start: one of a group that is stopped or ended waits. */
  mayStart(task: BotTask) {
    if (!task.groupId) return true;
    const g = this.store.botGroups.find((x) => x.id === task.groupId);
    return Boolean(g && !g.ended && g.state !== "held");
  }
  /** Whether a started task may be sent its brief now. */
  mayGo(task: BotTask) {
    return this.mayStart(task);
  }

  /**
    The helpers' work of a lead's groups: not in the lead's line, so it starts at once, but one piece at a time in each group, as
    the helper has one session for all of it. In a project's own folder, one writer at a time.
  */
  pumpHelpers(leadId: string) {
    for (const g of this.ofLead(leadId)) {
      if (g.state === "held") continue;
      const tasks = this.tasksOf(g.id).filter((x) => x.helper);
      const working = tasks.find((x) => x.state === "working");
      const line = tasks.filter((x) => x.state === "line").sort((x, y) => x.createdAt - y.createdAt);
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

  /** The lead was deleted: its groups end, and their chats go with its home. */
  async leadGone(botId: string) {
    for (const g of this.ofLead(botId)) this.endNow(g);
    for (const g of this.store.botGroups.filter((x) => x.leadId === botId)) {
      if (this.store.threads.some((t) => t.id === g.threadId)) await this.bots.a.dropThread(g.threadId).catch((e) => console.error("[groups] lead gone", e));
    }
  }

  /** A project was removed: a group working there can't go on, so it ends, and says so in its chat. */
  projectRemoved(projectId: string) {
    for (const g of this.store.botGroups.filter((x) => x.projectId === projectId && !x.ended)) this.endNow(g, "Its project was removed, so the group ended.");
  }

  /**
    As the engine starts: a group chat no group names goes (a crash as one was made), a group whose lead is gone ends, and a
    plan started before the engine stopped has all its tasks.
  */
  engineStarted() {
    const store = this.store;
    for (const t of store.threads.filter((x) => x.room !== undefined && !store.botGroups.some((g) => g.id === x.room))) {
      store.removeThread(t.id);
      store.emit({ type: "thread.removed", id: t.id });
    }
    for (const g of store.botGroups.filter((x) => !x.ended)) {
      const lead = store.bots.find((b) => b.id === g.leadId);
      if (!lead || lead.retired) this.put(g, { ended: Date.now() });
    }
    for (const g of store.botGroups.filter((x) => !x.ended && x.plan?.started)) {
      const plan = g.plan!;
      if (plan.rows.every((r) => r.out || !r.title || !r.brief || store.botTasks.some((x) => x.key === `g-${plan.id}-${r.who}` && x.botId === g.leadId))) continue;
      const project = store.projects.find((x) => x.id === g.projectId);
      if (!project) continue;
      void this.bots
        .commits(project.path)
        .then((has) => {
          this.makeTasks(store.botGroup(g.id), !has);
          this.bots.pump(g.leadId);
        })
        .catch((e) => console.error("[groups] start", e));
    }
  }

  /* The lead's tools in the group's chat (bot-tools.ts GROUP_TOOLS). */

  call(chat: Thread, tool: string, args: Record<string, unknown>): McpResult {
    const g = chat.room ? this.store.botGroups.find((x) => x.id === chat.room) : undefined;
    if (!g) return fail("This group is gone.");
    if (g.ended) return fail("This group was ended.");
    if (tool === "group_plan") return this.plan(g, args);
    return text(this.status(g));
  }

  /** group_plan: a new card with Start. The plan that waits is replaced; a started one is never changed, so this makes a new one. */
  private plan(g: BotGroup, args: Record<string, unknown>): McpResult {
    const rowOf = (who: GroupRow["who"], v: unknown): GroupRow | string | undefined => {
      if (v === undefined || v === null) return undefined;
      if (typeof v !== "object" || Array.isArray(v)) return `${who} is a row: part, and title and brief for its work.`;
      const o = v as Record<string, unknown>;
      const part = String(o.part ?? "").replace(/\s+/g, " ").trim();
      const title = String(o.title ?? "").replace(/\s+/g, " ").trim();
      const brief = String(o.brief ?? "").trim();
      if (!part || part.length > 120) return `${who}.part says its part in a few words (120 characters at most).`;
      if (title.length > 80) return `${who}.title says its work in a few words (80 characters at most).`;
      if (brief && !title) return `${who} has a brief but no title: give its work a title too.`;
      if (title && (brief.length < 10 || brief.length > 8000)) return `${who}.brief says all its session needs, in 10 to 8,000 characters: it reads nothing of this chat.`;
      return { who, part, ...(title ? { title, brief } : {}) };
    };
    const lead = rowOf("lead", args.lead);
    const helper = rowOf("helper", args.helper);
    for (const r of [lead, helper]) if (typeof r === "string") return fail(r);
    const rows = [(lead as GroupRow | undefined) ?? { who: "lead" as const, part: "Plans, and brings you the results" }, ...(helper ? [helper as GroupRow] : [])];
    if (!rows.some((r) => r.title)) return fail("Give at least one row work: a title and a brief.");
    const plan: GroupPlan = { id: uid("plan"), rows, at: Date.now() };
    // Made while the group is stopped, it waits: Go on brings the card back with Start.
    const next = this.put(g, { plan, ...(g.state === "held" ? {} : { state: "plan" as const }) });
    const chat = this.store.thread(g.threadId);
    this.store.putItem(chat.id, { kind: "groupplan", id: `gp_${plan.id}`, turn: chat.turns, at: Date.now(), groupId: next.id, planId: plan.id });
    return text("The person sees the card with Start. Say in one short sentence that this is the plan, then end your turn.");
  }

  /** group_status: the plan and where each piece of the group's work stands, newest first. */
  private status(g: BotGroup) {
    const lead = this.leadName(g);
    const plan = g.plan;
    const rows = plan
      ? plan.rows.map((r) => `- ${r.who === "lead" ? `You (${lead})` : "The helper"}: ${r.part}${r.title ? `. Work: “${r.title}”` : ". No work of its own"}${r.out ? " (left out by the person)" : ""}`).join("\n")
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
    return [
      plan ? `The plan${plan.started ? " (started)" : ""}:\n${rows}` : "There's no plan yet.",
      where,
      tasks.length ? `The group's work:\n${tasks.map((t) => `- ${this.bots.line(t)}${this.holdsLanded(t) && !t.landed ? " Its copy also holds earlier work of the helper's that is landed already: only its new changes wait for Land." : ""}`).join("\n")}` : "The group has no work yet.",
      `Messages between bots since the person last wrote: ${g.between} of ${GROUP_BETWEEN_MAX}.`,
    ]
      .filter(Boolean)
      .join("\n\n");
  }
}
