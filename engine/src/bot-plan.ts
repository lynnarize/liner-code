/*
  A plan in a bot's own chat (contracts/src/bots.ts BotPlan): the bot says who of the person's bots does what (bot_plan), a row per
  bot or the plain helper, and nothing starts until the person presses Start. Each row then becomes an ordinary bot task (bots.ts)
  of that row's bot, in its one-at-a-time line behind work of its own job; the helper's is a plain session of its own, with no
  bot's name, job or memory. What comes back goes into the lead's chat, never the doer's, and the lead hears it once: when all of
  the plan has ended or what is left of it waits for the person, or as soon as a piece didn't end well.

  A row may wait for another row (PlanRow.after), as a review waits for the change it reads: read from the plan and the tasks each
  time (waitOf, bot-rules.ts), so a restart, Stop and Go on keep it. A plan is tied to its lead by BotTask.planIn, never by a
  group: it goes on with group chats off, and ends with neither.

  Only the person's presses come here (api.ts bots.plan.*): leave a row out, Start, Not now, Try again and Use a helper. Stop and
  Go on hold everything that began in the lead's chat, messages between bots too (bot-asks.ts). The bot's tool only makes a plan.
  Everything is kept in the store, so a restart picks up where it was (engineStarted).
*/
import type { Bot, BotPlan, BotTask, Item, PlanRow, Thread } from "../../contracts/src/index.ts";
import { GROUP_BOTS_MAX, outWords, rowKey } from "../../contracts/src/index.ts";
import type { McpResult } from "./agent-tools.ts";
import { awaitedRow, circleIn, ended, isHelper, waitWhy } from "./bot-rules.ts";
import { livesWords, planNote } from "./bot-words.ts";
import type { Bots, BotsRuntime } from "./bots.ts";
import { uid, type Store } from "./store.ts";

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });
type Result = Extract<Item, { kind: "result" }>;

/** What a plan's piece says when it was stopped for good, by why. */
export const LEAD_GONE = "The bot that made its plan was deleted before this work ended.";
export const HELPER_INSTEAD = "A helper does it instead.";
export const NOTHING_LEFT = "Every row is left out, so there's nothing to start.";
/** Why Start is refused when the folder has no commits and the card didn't say so: the person's yes is to what it said. */
export const inFolderFirst = (project: string) => `${project} has no commits yet, so this would work in the folder itself, with no copies. Look at the plan again, then press Start.`;

export class BotPlans {
  private bots: Bots;
  private store: Store;
  private runtime: BotsRuntime;

  constructor(bots: Bots, store: Store, runtime: BotsRuntime) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
  }

  private find(id: unknown) {
    return this.store.botPlans.find((x) => x.id === id);
  }
  /** A plan as the person's presses need it: there, and its lead living here. */
  private live(id: unknown) {
    const p = this.find(String(id ?? ""));
    if (!p) throw new Error("There's no such plan.");
    this.bots.live(p.botId);
    return p;
  }
  private put(p: BotPlan, patch: Partial<BotPlan>) {
    const next: BotPlan = { ...(this.find(p.id) ?? p), ...patch, updatedAt: Date.now() };
    for (const k of Object.keys(next) as (keyof BotPlan)[]) if (next[k] === undefined) delete next[k];
    return this.store.putPlan(next);
  }
  private nameOf(botId: string | undefined) {
    return this.store.bots.find((b) => b.id === botId)?.name ?? "A bot";
  }
  private rowName(r: Pick<PlanRow, "who" | "botId">) {
    return r.who === "helper" ? "the helper" : this.nameOf(r.botId);
  }
  /** Whether a bot is there and lives on this engine: one that isn't gets no work here. */
  private hereNow(botId: string | undefined) {
    return this.store.bots.some((b) => b.id === botId && !b.retired && !b.lives);
  }

  /** Whether the person lets a bot work in a project (Bot.folders, where bots have it): a plan gives it no more than its own work may have. */
  private mayWorkIn(b: Bot, projectId: string) {
    const folders = (b as Bot & { folders?: string[] }).folders;
    return !folders || folders.includes(projectId);
  }

  tasksOf(planId: string) {
    return this.store.botTasks.filter((x) => x.planIn !== undefined && x.planId === planId);
  }
  /** The plan a piece of work is of, if it is one of a bot's own chat. */
  planOf(task: Pick<BotTask, "planIn" | "planId">) {
    return task.planIn ? this.find(task.planId) : undefined;
  }

  /* The person's presses (api.ts bots.plan.*). */

  /**
    bots.plan.row: leaves a row out before Start, or brings it back. The rows that wait for it go and come with it, as there is
    nothing for them to wait for; one brought back by itself starts at Start, as the person said.
  */
  row(p: { id: string; row: string; out: boolean }): BotPlan {
    const plan = this.live(p.id);
    if (plan.state !== "asking" && plan.state !== "later") throw new Error("This plan doesn't wait for Start any more.");
    const key = String(p.row ?? "");
    const at = plan.rows.find((r) => rowKey(r) === key);
    if (!at) throw new Error("That row isn't in the plan.");
    const out = Boolean(p.out);
    if (Boolean(at.out) === out) return plan;
    return this.put(plan, { rows: this.turned(plan.rows, key, out) });
  }

  /**
    The rows with one left out, or brought back, and with it only those down the chain of waits from it: a row left out takes along
    the ones still in that wait for it, and brings back those it took. Any other row stays as the person has it.
  */
  private turned(rows: PlanRow[], key: string, out: boolean): PlanRow[] {
    const next = rows.map((r): PlanRow => {
      if (rowKey(r) !== key) return r;
      const { out: _o, outWith: _w, ...rest } = r;
      return out ? { ...rest, out: true } : rest;
    });
    const seen = [key];
    for (const at of seen)
      for (const [i, r] of next.entries()) {
        if (r.after !== at || seen.includes(rowKey(r))) continue;
        if (out ? r.out : !r.out || r.outWith !== at) continue;
        const { out: _o, outWith: _w, ...rest } = r;
        next[i] = out ? { ...rest, out: true, outWith: at } : rest;
        seen.push(rowKey(r));
      }
    return next;
  }

  /** bots.plan.facts: for the card before Start, files not committed (not in the copies), and whether there are commits to copy at all. */
  async facts(p: { id: string }) {
    const plan = this.find(String(p.id ?? ""));
    const project = plan && this.store.projects.find((x) => x.id === plan.projectId);
    if (!project) return { left: 0, noCommits: false };
    const noCommits = !(await this.bots.commits(project.path));
    return { left: noCommits ? 0 : await this.bots.uncommitted(project.path), noCommits };
  }

  /** bots.plan.later: Not now. It asks no more; Start still works, and so does asking for another plan. */
  later(p: { id: string }): BotPlan {
    const plan = this.live(p.id);
    return plan.state === "asking" ? this.put(plan, { state: "later" }) : plan;
  }

  /**
    bots.plan.start: the person's Start, the only way a plan's work begins. One task per row, made once whatever is pressed again
    (each has the plan's id in its name), then the lines move. In a folder with no commits the work goes in the folder itself: only
    when the card said so (`inFolder`), and one writer at a time.
  */
  async start(p: { id: string; inFolder?: boolean }): Promise<BotPlan> {
    const check = () => {
      const plan = this.live(p.id);
      if (plan.state === "started") return plan;
      if (plan.state === "replaced") throw new Error("This plan was replaced, so it can't start. Start the newer one, or ask for another.");
      const lead = this.bots.live(plan.botId);
      if (this.bots.allPaused()) throw new Error("All bots are paused. Resume them first.");
      if (lead.paused) throw new Error(`${lead.name} is paused. Turn it on first.`);
      if (this.bots.asks.held(lead.id)) throw new Error(`What ${lead.name}'s chat started is stopped. Press Go on first.`);
      const rows = plan.rows.filter((r) => !r.out);
      if (!rows.length) throw new Error(NOTHING_LEFT);
      for (const r of rows) {
        const b = r.who === "bot" ? this.store.bots.find((x) => x.id === r.botId) : undefined;
        if (r.who === "bot" && (!b || b.retired)) throw new Error("A bot of this plan was deleted. Leave its row out, or ask for another plan.");
        if (b?.lives) throw new Error(`${livesWords(b)} Leave its row out, or move it back first.`);
      }
      return plan;
    };
    const plan = check();
    if (plan.state === "started") return plan;
    const project = this.store.projects.find((x) => x.id === plan.projectId);
    if (!project || project.missing || this.bots.isProjectGoing(project.id)) throw new Error("Its project is gone.");
    const noCommits = !(await this.bots.commits(project.path));
    if (noCommits && !p.inFolder) throw new Error(inFolderFirst(project.name));
    // Looked at again after the wait: a second press meanwhile has started it already, or a row changed.
    const now = check();
    if (now.state === "started") return now;
    if (!this.store.projects.some((x) => x.id === now.projectId)) throw new Error("Its project is gone.");
    const next = this.put(now, { state: "started", started: Date.now(), ...(noCommits ? { inFolder: true as const } : {}), heard: undefined });
    // Start is the person's word in this chat: what went between bots before it, the plan before this one too, doesn't stop this one midway.
    this.bots.asks.startsAfresh(next.botId);
    this.makeTasks(next);
    this.bots.pump();
    return this.find(next.id)!;
  }

  /** The tasks of a started plan, each made once by its key (`g-<plan>-<rowKey>`), and the one line in the lead's chat that says who was told. */
  private makeTasks(plan: BotPlan) {
    if (plan.state !== "started" || plan.ended) return;
    const rows = plan.rows.filter((r) => !r.out && (r.who === "helper" || this.hereNow(r.botId)));
    for (const r of rows) {
      const key = `g-${plan.id}-${rowKey(r)}`;
      if (this.tasksOf(plan.id).some((x) => x.key === key)) continue;
      this.store.putTask({ id: uid("task"), botId: r.who === "helper" ? plan.botId : r.botId!, key, title: r.title, brief: r.brief, projectId: plan.projectId, state: "line", planIn: plan.botId, planId: plan.id, ...(r.who === "helper" ? { helper: true as const } : {}), ...(plan.inFolder ? { inFolder: true } : {}), createdAt: Date.now() });
    }
    const chat = this.store.threads.find((t) => t.id === this.store.bots.find((b) => b.id === plan.botId)?.threadId);
    const told = rows.flatMap((r) => (r.who === "bot" && r.botId !== plan.botId ? [r.botId!] : []));
    const id = `bl_${plan.id}`;
    if (chat && told.length && !this.store.timeline(chat.id).some((x) => x.id === id)) this.store.putItem(chat.id, { kind: "botline", id, turn: chat.turns, at: Date.now(), what: "sent", bots: told, planId: plan.id });
  }

  /** A piece of the plan as the person's presses on it need it: this plan's, started, and nothing of its lead's chat held. */
  private piece(p: { id: string; taskId: string }) {
    const plan = this.live(p.id);
    if (this.bots.asks.held(plan.botId)) throw new Error("This plan is stopped. Press Go on first.");
    const task = this.tasksOf(plan.id).find((x) => x.id === p.taskId);
    if (!task) throw new Error("That work isn't this plan's.");
    if (!this.store.projects.some((x) => x.id === plan.projectId)) throw new Error("Its project is gone.");
    return { plan, task };
  }

  /** bots.plan.again: Try again on a piece that failed or stopped: new work for the same bot (or the helper) with the same brief, made once however often it is pressed. */
  again(p: { id: string; taskId: string }): BotPlan {
    const { plan, task } = this.piece(p);
    // One whose session was deleted can be tried again too: what waits for it would wait for good.
    if (task.state !== "failed" && task.state !== "stopped" && task.state !== "gone") throw new Error("Only work that failed or stopped can be tried again.");
    if (task.stoppedBy) throw new Error(task.stoppedBy === "helper" ? "A helper does it instead, so it isn't tried again." : "It was stopped for good, so it isn't tried again.");
    if (!task.helper) this.bots.live(task.botId);
    return this.newPiece(plan, task, `${task.key}-again`, task.helper ? "helper" : task.botId);
  }

  /** bots.plan.toHelper: a bot's piece that hasn't started, or whose session is out of plan, stops, and a helper gets the same brief. */
  toHelper(p: { id: string; taskId: string }): BotPlan {
    const { plan, task } = this.piece(p);
    if (task.helper) throw new Error("That is the helper's work already.");
    const t = task.threadId ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
    if (!(task.state === "line" || (task.state === "working" && t?.status === "limited"))) throw new Error(`Only work waiting in line, or ${outWords(t?.agent)}, goes to a helper.`);
    // The new piece first, so what waits for this row waits for it, and the plan doesn't read as over in between.
    this.addPiece(plan, task, `${task.key}-helper`, "helper");
    this.halt(task, HELPER_INSTEAD, "helper");
    this.bots.pump();
    return this.find(plan.id)!;
  }

  private newPiece(plan: BotPlan, from: BotTask, key: string, who: string) {
    this.addPiece(plan, from, key, who);
    this.bots.pump();
    return this.find(plan.id)!;
  }
  /** A new piece with another's title and brief, made once by its key; the plan goes again. */
  private addPiece(plan: BotPlan, from: BotTask, key: string, who: string) {
    if (this.tasksOf(plan.id).some((x) => x.key === key)) return;
    const helper = who === "helper";
    this.store.putTask({ id: uid("task"), botId: helper ? plan.botId : who, key, title: from.title, brief: from.brief, projectId: plan.projectId, state: "line", planIn: plan.botId, planId: plan.id, ...(helper ? { helper: true as const } : {}), ...(from.inFolder ? { inFolder: true } : {}), createdAt: Date.now() });
    if (plan.ended || plan.stood) this.put(plan, { ended: undefined, stood: undefined });
  }

  /** A piece ends now, stopped for good, with its words; its session's turn stops. `by`: why, so Try again isn't offered for it. */
  private halt(task: BotTask, said: string, by: NonNullable<BotTask["stoppedBy"]>) {
    if (task.threadId && this.runtime.isRunning(task.threadId)) this.runtime.stop(task.threadId, "you");
    this.bots.end(this.store.putTask({ ...(this.store.botTasks.find((x) => x.id === task.id) ?? task), stoppedBy: by }), "stopped", said);
  }

  /* What bots.ts asks of the plans. */

  /** What a piece in line waits for, if its row waits for another row of its plan: that row's newest work, until it ended done; one that failed or was stopped is waited for still, and says so. */
  private waitOf(task: BotTask): { on?: BotTask; why: string } | undefined {
    const plan = task.state === "line" ? this.planOf(task) : undefined;
    const { on, row } = (plan && awaitedRow(plan.rows, this.tasksOf(plan.id), task)) ?? {};
    if (!row || on?.state === "done") return undefined;
    // A started plan has all its work at once, so a row with none lost it with its bot (bots.ts forgetBot): a check of that change has nothing to read.
    if (!on) return { why: `Waits for “${row.title}”, whose bot was deleted` };
    return { on, why: waitWhy(on, on.helper ? undefined : this.nameOf(row.botId), "whose bot was deleted") };
  }

  /** The work a piece waited for, once it ended done: its copy is made from that work, so a review reads the change it waits for. */
  awaited(task: BotTask): BotTask | undefined {
    const plan = this.planOf(task);
    const on = plan && awaitedRow(plan.rows, this.tasksOf(plan.id), task)?.on;
    return on?.state === "done" ? on : undefined;
  }

  /** Whether a plan's piece may start: its lead is there and here, and its row waits for no other's work. Stop and the count are bot-asks.ts's. */
  mayStart(task: BotTask) {
    if (!task.planIn) return true;
    return this.hereNow(task.planIn) && !this.waitOf(task);
  }

  /** The helpers' pieces: in no bot's line, so each starts at once, unless its row waits or its lead is paused. In a project's own folder, one writer at a time. */
  pumpHelpers() {
    // A helper's piece a Stop held goes on once that chat does: no bot's line has it. While its stopped turn still winds down, once that has ended.
    for (const task of this.store.botTasks.filter((x) => x.planIn !== undefined && x.helper && x.state === "working" && x.held && !(x.threadId && this.runtime.isRunning(x.threadId)) && this.bots.asks.mayStart(x) && !this.bots.holdsBot(x.planIn) && !this.store.bots.find((b) => b.id === x.planIn)?.paused)) this.bots.carryOnHeld([task]);
    for (const task of this.store.botTasks.filter((x) => x.planIn !== undefined && x.state === "line").sort((x, y) => x.createdAt - y.createdAt)) {
      const w = this.waitOf(task);
      // Nothing in the bots' lines writes what such a piece waits for, as they skip it.
      if (w) this.bots.waits(task, w.why);
      if (w || !task.helper || !this.bots.asks.mayStart(task) || !this.mayStart(task) || this.bots.isProjectGoing(task.projectId)) continue;
      if (this.bots.draining || this.bots.holdsBot(task.planIn) || this.store.bots.find((b) => b.id === task.planIn)?.paused) continue;
      const busy = task.inFolder ? this.bots.folderTaken(task) : undefined;
      if (busy) this.bots.waits(task, busy);
      else this.bots.startTask(task);
    }
  }

  /** The pieces of a plan not ended yet; a started plan with a row whose piece isn't made yet has one more. */
  private going(plan: BotPlan) {
    return this.tasksOf(plan.id).filter((x) => !ended(x.state));
  }

  /**
    Whether a piece goes on without the person. One out of plan doesn't, nor one whose bot they paused, nor one that waits for work that
    didn't end well, went with its bot or doesn't go on itself, nor one that asks which model it may use. `later`: one Liner carries on at its plan's reset counts as going on.
  */
  private moves(task: BotTask, later = false): boolean {
    if (task.state === "working") {
      const t = this.store.threads.find((x) => x.id === task.threadId);
      return t?.status !== "limited" || (later && Boolean(this.store.settings.resumeAtReset && t.limit?.until));
    }
    const w = this.waitOf(task);
    if (w) return Boolean(w.on && !ended(w.on.state) && this.moves(w.on, later));
    return task.helper === true || (!task.ask && !this.store.bots.find((b) => b.id === task.botId)?.paused);
  }
  /** Whether nothing that is left of a plan goes on without the person: also when nothing is left. */
  private stands(plan: BotPlan) {
    return !this.going(plan).some((x) => this.moves(x));
  }

  /**
    A piece ended: work of its plan that waited for it moves, or says why it still waits, and when it was the last the person is
    told once that the plan's work is done, as turns between bots tell nothing (runtime.ts). Kept on the plan, so a restart or a
    Try again doesn't tell it twice.
  */
  pieceEnded(task: BotTask) {
    const plan = this.planOf(task);
    if (!plan || plan.state !== "started") return;
    if (this.going(plan).some((x) => x.state === "line")) this.bots.pump();
    const all = this.tasksOf(plan.id);
    // One that asked for its model just now, as this one let it go, has told the person itself.
    const fresh = this.find(plan.id) ?? plan;
    if (this.going(plan).length) return this.stood(fresh, this.store.botTasks.find((x) => x.id === task.id)?.state === "done" && (plan.stood !== undefined || fresh.stood === undefined));
    if (!all.length) return;
    const now = this.put(plan, { ended: Date.now(), ...(plan.told ? {} : { told: Date.now() }) });
    const chat = this.store.bots.find((b) => b.id === plan.botId && !b.retired)?.threadId;
    if (!plan.told && chat && this.store.threads.some((t) => t.id === chat)) this.store.emit({ type: "notify", threadId: chat, kind: "done", title: `${this.nameOf(now.botId)}: the plan's work is done`, body: all.length === 1 ? "Its one piece of work has ended." : `All ${all.length} pieces of its work have ended.` });
  }

  /**
    What is left of a plan doesn't go on without the person: kept on the plan, so what is done can be landed, until a press gives it new
    work. `tell`: a piece ended well just now, the last that went on, so the person is told. One that failed or ran out of plan has said
    so itself.
  */
  stood(plan: BotPlan | undefined, tell = false) {
    if (!plan || plan.state !== "started" || plan.ended || !this.stands(plan)) return;
    if (!plan.stood) this.put(plan, { stood: Date.now() });
    const left = this.going(plan).filter((x) => !this.moves(x, true));
    const chat = this.store.bots.find((b) => b.id === plan.botId && !b.retired)?.threadId;
    if (tell && left.length && chat && this.store.threads.some((t) => t.id === chat)) this.store.emit({ type: "notify", threadId: chat, kind: "waiting", title: `${this.nameOf(plan.botId)}: the plan waits for you`, body: `${left.map((x) => `“${x.title}”`).join(", ")} can't go on by ${left.length === 1 ? "itself" : "themselves"}. The rest has ended.` });
  }
  /** Pieces that went on without the person don't any more (out of plan, their bot just paused, asking for their model): the leads of their plans hear what is back if nothing else goes on. */
  halted(tasks: BotTask[]) {
    for (const id of new Set(tasks.flatMap((x) => (x.planIn !== undefined ? (x.planId ?? []) : [])))) {
      const plan = this.find(id);
      if (plan) (this.stood(plan), this.bots.deliver(plan.botId));
    }
  }

  /**
    Which of a plan's results in the lead's chat may be heard now, all in one turn: once nothing of the plan goes on without the person
    (all of it has ended, or what is left waits for them), or as soon as one didn't end well. One heard alone would cost a turn of the
    lead's to say that the rest still works.
  */
  ready(results: Result[]): { plan: BotPlan; list: Result[] } | undefined {
    const seen = new Set<string>();
    for (const r of results) {
      const task = this.store.botTasks.find((x) => x.id === r.taskId);
      const plan = task && this.planOf(task);
      if (!plan || seen.has(plan.id) || this.bots.asks.held(plan.botId)) continue;
      seen.add(plan.id);
      const list = results.filter((x) => this.store.botTasks.find((y) => y.id === x.taskId)?.planId === plan.id);
      // A piece a helper took over says so by itself, and isn't one that went wrong.
      const bad = list.some((x) => x.state !== "done" && this.store.botTasks.find((y) => y.id === x.taskId)?.stoppedBy !== "helper");
      if (bad || this.stands(plan)) return { plan, list };
    }
    return undefined;
  }
  /** What of a plan is still to come, in words for its lead. */
  stillOut(plan: BotPlan) {
    return this.going(plan).map((x) => `${x.helper ? "The helper" : this.nameOf(x.botId)}: ${this.bots.line(x)}`);
  }
  /** Who did a piece, for the lead's words: the helper's is said apart. */
  whoDid(taskId: string) {
    const task = this.store.botTasks.find((x) => x.id === taskId);
    return task && !task.helper ? this.nameOf(task.botId) : undefined;
  }

  /** What the lead hears of its newest plan with its next turn (runtime.ts noteFor): each time while it waits for Start, once after. */
  noteFor(chat: Thread, name: (tool: string) => string): string | undefined {
    const plan = this.store.botPlans.findLast((x) => x.botId === chat.bot && x.state !== "replaced");
    // A turn that answers another bot isn't about it.
    if (!plan || (plan.state !== "asking" && plan.heard) || this.bots.asks.answeringIn(chat)) return undefined;
    if (plan.state !== "asking") this.put(plan, { heard: true });
    // The turn that hears how it went needs no word that it was started, nor does any after it has ended.
    if (plan.ended || this.bots.hearsPlan(chat.id)) return undefined;
    return planNote(plan, { who: (r) => this.rowName(r), name });
  }

  /* The tool, and where a plan stands in words. */

  /**
    bot_plan: a new card with Start in the bot's own chat, a row per bot with work, itself and the helper among them if it says so.
    One still waiting for Start is replaced; a started one is never changed, and goes on beside the new one.
  */
  plan(chat: Thread, args: Record<string, unknown>): McpResult {
    const lead = this.store.bot(chat.bot!);
    const mine = this.bots.projects();
    const asked = String(args.project ?? "").trim();
    const project = mine.find((p) => p.id === asked) ?? mine.find((p) => p.name.toLowerCase() === asked.toLowerCase());
    if (project) {
      const not = [lead, ...(Array.isArray(args.rows) ? args.rows : []).flatMap((v) => this.bots.asks.botNamed(String((v as { bot?: unknown } | null)?.bot ?? "")) ?? [])].find((b) => !this.mayWorkIn(b, project.id));
      if (not) return fail(`The person hasn't let ${not.id === lead.id ? "you" : not.name} work in ${project.name}. Ask them first, or plan it without ${not.id === lead.id ? "that project" : "that bot"}.`);
    }
    if (!project) return fail(mine.length ? `There's no project called “${clip(asked, 60)}”. The projects are: ${mine.map((p) => p.name).join(", ")}.` : "The person has no projects yet: ask them to add one in Liner Code first.");
    if (!Array.isArray(args.rows) || !args.rows.length) return fail("rows is a list: one row per bot with work, each with bot, title and brief.");
    const names = [...this.store.bots.filter((b) => !b.retired).map((b) => b.name), "helper"].join(", ");
    const given = new Map<string, PlanRow>();
    const named = (said: string) => (isHelper(said) ? "helper" : this.bots.asks.botNamed(said)?.id);
    const nameAt = (k: string) => (k === "helper" ? "the helper" : this.nameOf(k));
    for (const v of args.rows) {
      if (!v || typeof v !== "object" || Array.isArray(v)) return fail("Each row is bot, title and brief, and after when it waits for another row's work.");
      const o = v as Record<string, unknown>;
      const said = String(o.bot ?? "").trim();
      const key = named(said);
      if (!key) return fail(`There's no bot called “${clip(said, 40)}”. The rows can be for: ${names}.`);
      const who = key === "helper" ? "The helper" : this.nameOf(key);
      if (given.has(key)) return fail(`${who} has two rows: give it one.`);
      const b = this.store.bots.find((x) => x.id === key);
      if (b?.lives) return fail(`${livesWords(b)} It can't take part in a plan here: give its work to another.`);
      const title = String(o.title ?? "").replace(/\s+/g, " ").trim();
      const brief = String(o.brief ?? "").trim();
      if (!title || title.length > 80) return fail(`${who}'s title says its work in a few words (80 characters at most).`);
      if (brief.length < 10 || brief.length > 8000) return fail(`${who}'s brief says all its session needs, in 10 to 8,000 characters: it reads nothing of this chat.`);
      const waits = String(o.after ?? "").trim();
      const after = waits ? named(waits) : undefined;
      if (waits && !after) return fail(`${who}'s after names “${clip(waits, 40)}”, which has no row in this plan.`);
      if (after === key) return fail(`${who}'s after names its own row: a row waits for another row's work, or for none.`);
      given.set(key, { ...(key === "helper" ? { who: "helper" as const } : { who: "bot" as const, botId: key }), title, brief, ...(after ? { after } : {}) });
    }
    if ([...given.keys()].filter((k) => k !== "helper").length > GROUP_BOTS_MAX) return fail(`A plan has ${GROUP_BOTS_MAX} bots at most. Give some of them less, or make a second plan after this one.`);
    for (const [key, r] of given) if (r.after && !given.has(r.after)) return fail(`${nameAt(key)} waits for ${nameAt(r.after)}, which has no row in this plan. Give it one, or leave after out.`);
    const circle = circleIn(given);
    if (circle) return fail(`The waits go round in a circle (${circle.map(nameAt).join(" waits for ")}), so none of them could start. Let one of them start at Start.`);
    for (const old of this.store.botPlans.filter((x) => x.botId === lead.id && (x.state === "asking" || x.state === "later"))) this.put(old, { state: "replaced" });
    const now = Date.now();
    const plan = this.store.putPlan({ id: uid("plan"), botId: lead.id, projectId: project.id, rows: [...given.values()], state: "asking", at: now, updatedAt: now });
    this.store.putItem(chat.id, { kind: "botplan", id: `bp_${plan.id}`, turn: this.store.thread(chat.id).turns, at: now, planId: plan.id });
    const paused = plan.rows.filter((r) => r.botId !== undefined && this.store.bots.find((b) => b.id === r.botId)?.paused).map((r) => this.nameOf(r.botId));
    return text(`The person sees the card with Start, and nothing starts before they press it.${paused.length ? ` ${paused.join(", ")} ${paused.length > 1 ? "are" : "is"} paused, so that work waits until the person turns ${paused.length > 1 ? "them" : "it"} on.` : ""} Your turn is over: write nothing more.`);
  }

  /** The lead's newest plan in words for bot_status, with where each row's work stands. "" with none. */
  status(botId: string) {
    const plan = this.store.botPlans.findLast((x) => x.botId === botId && x.state !== "replaced");
    if (!plan) return "";
    const tasks = this.tasksOf(plan.id);
    const head = plan.state === "asking" ? "Your plan waits for the person's Start" : plan.state === "later" ? "Your plan waits: the person said not now" : plan.ended ? "Your last plan, whose work has all ended" : "Your plan, started by the person";
    const rows = plan.rows.map((r) => {
      const who = r.who === "helper" ? "The helper" : r.botId === botId ? "You" : this.nameOf(r.botId);
      const own = tasks.filter((x) => x.key.startsWith(`g-${plan.id}-${rowKey(r)}`)).sort((x, y) => y.createdAt - x.createdAt)[0];
      if (r.out) return `- ${who}: “${r.title}” (left out by the person)`;
      return own ? `- ${own.helper && r.who === "bot" ? `The helper, for ${who === "You" ? "you" : who}` : who}: ${this.bots.line(own)}` : `- ${who}: “${r.title}”${r.after ? `, after ${this.rowName(plan.rows.find((x) => rowKey(x) === r.after) ?? r)}'s work` : ""}`;
    });
    return `${head}:\n${rows.join("\n")}`;
  }

  /* Bots that go, and the engine's start. */

  /**
    A bot is being deleted. A plan it leads ends with its chat: work not ended stops for good. In another's plan its row goes from
    one not started (and the rows that wait for it are left out), and its unfinished work stops, which the lead hears.
  */
  botGone(botId: string) {
    const name = this.nameOf(botId);
    // Its own plans' ends are nothing to tell the person of: they deleted it.
    for (const plan of this.store.botPlans.filter((x) => x.botId === botId && !x.told)) this.put(plan, { told: Date.now() });
    for (const task of this.store.botTasks.filter((x) => x.planIn !== undefined && !ended(x.state) && (x.planIn === botId || (x.botId === botId && !x.helper)))) this.halt(task, task.planIn === botId ? LEAD_GONE : `${name} was deleted before this work ended.`, task.planIn === botId ? "end" : "out");
    for (const plan of this.store.botPlans.filter((x) => (x.state === "asking" || x.state === "later") && x.rows.some((r) => r.botId === botId))) {
      // Left out first, so every row down its waits goes too: none may start with nothing to wait for.
      const rows = this.turned(plan.rows, botId, true).filter((r) => r.botId !== botId).map((r): PlanRow => {
        if (r.after !== botId) return r;
        const { after: _a, outWith: _w, ...rest } = r;
        return { ...rest, out: true };
      });
      this.put(plan, rows.length ? { rows } : { state: "replaced" });
    }
  }

  /** As the engine starts: a plan started before it stopped has all its tasks. One whose work had all ended makes nothing again. */
  engineStarted() {
    for (const plan of this.store.botPlans.filter((x) => x.state === "started" && !x.ended)) {
      if (!this.hereNow(plan.botId) || !this.store.projects.some((x) => x.id === plan.projectId)) continue;
      this.makeTasks(plan);
      const last = this.tasksOf(plan.id).at(-1);
      if (last && !this.going(plan).length) this.pieceEnded(last);
      else if (last) this.stood(this.find(plan.id));
    }
  }
}
