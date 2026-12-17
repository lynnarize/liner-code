/*
  The bots themselves (contracts/src/bots.ts): making, changing and deleting one, the work it was asked for, and what came
  back from that work. A bot has no loop of its own. Its chat is an ordinary session of its own kind, which the runtime
  opens with its job (bot-words.ts); its work is an ordinary session in one of your projects, in a copy of its own, which
  this starts one at a time and watches to its end. What came back is put in its chat once, as a `result`, and given to its
  model in one turn when its chat is free (deliver).

  Everything here is kept in the store (bots, tasks, the chat's timeline) and read again as the engine starts (start), so a
  piece of work is started once and its result delivered once whatever moment the engine stops at: the task is marked
  working with the id its session will have before that session is made, the result is logged before its task is marked
  ended, and a result is marked heard as the turn that hears it begins.
*/
import { existsSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Access, ProviderId, Bot, BotFace, BotLimit, BotTask, BotTaskState, Effort, Item, Project, Question, Sender, Thread, UserShown } from "../../contracts/src/index.ts";
import { accessOfLimit, BOT_JOB_MAX, BOT_NAME_MAX, BOT_NAME_TAKEN, BOT_SHAPES, BOT_TINTS, botNamed, botNameOf, botRuns, emptyUsage, familyOf, isOwnProject } from "../../contracts/src/index.ts";
import { addBotLine, botDir, botHome, botMemory, forgetBotLine, undoBotChange } from "./bot-memory.ts";
import { helloPrompt, resultPrompt } from "./bot-words.ts";
import { run } from "./exec.ts";
import type { McpResult } from "./agent-tools.ts";
import { linerName } from "./runtime.ts";
import { uid, type Store } from "./store.ts";

type Result = Extract<Item, { kind: "result" }>;
type Ended = Exclude<BotTaskState, "line" | "working">;

/** What the bots need of the runtime (runtime.ts), named here so a test can stand in for it. */
export type BotsRuntime = {
  isRunning(threadId: string): boolean;
  stop(threadId: string, by?: "you" | "other"): void;
  accessChanged(threadId: string, was: Access): Promise<void>;
  retool(threadId: string): Promise<void>;
  closeThread(threadId: string, cause?: string): unknown;
  askQuestions(threadId: string, questions: Question[]): { id: string; answer: Promise<Record<string, string> | null>; end: (state: "skipped" | "expired") => void };
  sendAs(threadId: string, text: string, from: Sender, shown?: UserShown): Promise<void>;
  wakeBot(threadId: string, o: { prompt: string; from: Sender; begins?: () => void; ended?: (end: { turn: number; status: string } | null) => void }): boolean;
  leaveQuestion(threadId: string, questions: Question[]): string;
  personSpoke(threadId: string): boolean;
  toolOf(threadId: string): { label: string; family: string };
  providerInfo: { id: string; available: boolean }[];
  onIdle?: (threadId: string) => void;
};

/** What the bots borrow of the API (api.ts bind): its handlers, so a session is made as the app's are, and its waits. */
export type BotsApi = {
  call(method: string, params: unknown): Promise<unknown>;
  /** Deletes a session as thread.remove does. */
  dropThread(id: string): Promise<unknown>;
  /** A new copy's setup, while it runs (thread.send waits for the same). */
  setup(id: string): Promise<void> | undefined;
  /**
    Another session working now in this folder itself (or in or around it), not in a copy of its own, leaving out `except` and
    side chats that only read. `copies`: sessions in a copy count too, for a look into a copy.
  */
  busyIn(folder: string, except?: string, copies?: boolean): Thread | undefined;
  /** A session at work: a turn, or its copy still being set up. */
  working(id: string): boolean;
  /** The project is another computer's sessions. */
  elsewhere(projectId: string): boolean;
};

/** Git's options for a command that must run no hook and no fsmonitor command the work may have put in its copy (swarm.ts has the same). */
const NO_HOOKS = ["-c", `core.hooksPath=${process.platform === "win32" ? "NUL" : "/dev/null"}`, "-c", "core.fsmonitor=false"];
/** The longest result a bot's chat is given. */
export const RESULT_MAX = 4000;
/** A work's short name: what makes asking twice the same work. */
const KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const isEnd = (s: BotTaskState): s is Ended => s !== "line" && s !== "working";

/** Why work that would write over a file or folder of yours git doesn't track can't land. */
const replaceWords = (path: string) => `Your folder has its own ${path}, which git doesn't track, and this work would replace it. Move it or rename it, then land. Nothing changed.`;
/** Why work that moved a submodule can't land: the commit it points to may be only in its copy. */
const subWords = (path: string) => `It changes ${path}, a separate repository inside your project (a submodule), and that change can't be brought over. It can't land. Nothing changed.`;

/** The last words of a session's last turn: what it wrote after its last step, else its last text. */
export function lastWords(items: Item[]): string {
  const last = items.findLast((x) => x.kind === "turn")?.turn ?? items.at(-1)?.turn;
  const turn = items.filter((x) => x.turn === last);
  const step = turn.findLastIndex((x) => x.kind === "tool");
  const after = turn.slice(step + 1).flatMap((x) => (x.kind === "text" && x.text.trim() ? [x.text.trim()] : []));
  const text = after.length ? after.join("\n\n") : (turn.findLast((x) => x.kind === "text" && x.text.trim()) ?? items.findLast((x) => x.kind === "text" && x.text.trim()));
  const said = typeof text === "string" ? text : text?.kind === "text" ? text.text.trim() : "";
  return said.length > RESULT_MAX ? `${said.slice(0, RESULT_MAX - 1)}…` : said;
}

/** The files a session changed, from its checkpoints not taken back: how many, and the lines added and removed. */
export function filesOf(items: Item[]): Result["files"] {
  const by = new Map<string, { added: number; removed: number }>();
  for (const x of items) if (x.kind === "checkpoint" && !x.reverted) for (const f of [...x.files, ...(x.done ?? [])]) by.set(f.path, { added: (by.get(f.path)?.added ?? 0) + f.added, removed: (by.get(f.path)?.removed ?? 0) + f.removed });
  if (!by.size) return undefined;
  return { count: by.size, added: [...by.values()].reduce((n, f) => n + f.added, 0), removed: [...by.values()].reduce((n, f) => n + f.removed, 0) };
}

export class Bots {
  private store: Store;
  private runtime: BotsRuntime;
  private env: NodeJS.ProcessEnv;
  private api?: BotsApi;
  /** Work sessions being deleted now: what they did is `gone` when they go, never ended as stopped on the way. */
  private going = new Set<string>();
  /** Work being stopped by the person: it ends as stopped however its session ends. */
  private stopping = new Set<string>();
  /** bot_work asks waiting on the person's yes (a folder with no commits), by bot and name: asked twice, the same wait. */
  private asking = new Map<string, Promise<McpResult>>();
  /** Work being landed now. */
  private landingNow = new Set<string>();
  /** Projects being removed now: nothing in line starts there meanwhile, and what was in line is gone once they are. */
  private projectsGoing = new Set<string>();

  constructor(store: Store, runtime: BotsRuntime, env: NodeJS.ProcessEnv) {
    this.store = store;
    this.runtime = runtime;
    this.env = env;
    const was = runtime.onIdle;
    runtime.onIdle = (id) => {
      was?.(id);
      this.idle(id);
    };
    store.on((e) => {
      if (e.type === "thread.removed") this.removed(e.id);
      if (e.type === "project.removed") this.projectRemoved(e.id);
      if (e.type === "thread" && e.thread.archived && e.thread.work) this.archived(e.thread);
    });
  }

  /** The API's handlers and waits, lent once it is made (api.ts). */
  bind(api: BotsApi) {
    this.api = api;
  }
  private get a() {
    if (!this.api) throw new Error("Bots aren't ready yet.");
    return this.api;
  }

  /** Live bots: not deleted. */
  private live(id: string) {
    const b = this.store.bots.find((x) => x.id === id);
    if (!b || b.retired) throw new Error("There's no such bot.");
    return b;
  }

  /** `except`: the bot being renamed, whose own name is no other's. */
  private checkName(name: unknown, except?: string) {
    const n = botNameOf(String(name ?? ""));
    if (!n || n.length > BOT_NAME_MAX) throw new Error(`A bot's name is 1 to ${BOT_NAME_MAX} characters.`);
    // Two of one name couldn't be told apart in the list, nor by what the person writes.
    if (botNamed(this.store.bots, n, except)) throw new Error(BOT_NAME_TAKEN);
    return n;
  }
  private checkFace(face: unknown): BotFace {
    const f = (face ?? {}) as Partial<BotFace>;
    if (!(BOT_SHAPES as readonly string[]).includes(String(f.shape)) || !(BOT_TINTS as readonly string[]).includes(String(f.tint))) throw new Error("That isn't a face a bot can have.");
    return { shape: f.shape!, tint: f.tint! };
  }
  /** A model a bot runs on: bare ("@claude:claude-opus-5-5"), on Claude Code or Codex, installed here. */
  private checkAgent(agent: unknown) {
    const m = /^@([\w.-]+):(.+)$/.exec(String(agent ?? ""));
    if (!m || !botRuns(m[1] as ProviderId)) throw new Error("A bot runs on a model of Claude Code or Codex.");
    const info = this.runtime.providerInfo.find((p) => p.id === m[1]);
    if (info && !info.available) throw new Error(`${familyOf(m[1] as never) === "codex" ? "Codex" : "Claude Code"} isn't ready on this computer.`);
    return String(agent);
  }
  private checkJob(job: unknown) {
    const j = String(job ?? "").trim();
    if (j.length > BOT_JOB_MAX) throw new Error(`A job is ${BOT_JOB_MAX} characters at most.`);
    return j;
  }
  private checkLimit(limit: unknown): BotLimit {
    if (limit !== "reads" && limit !== "shows") throw new Error("A bot's limit is Only reads or Shows you first.");
    return limit;
  }

  /** bots.create: the bot, its empty home, its hidden project and its chat, made in one go. With no job its first turn asks for one. */
  create(p: { name: string; face: BotFace; agent: string; effort?: Effort; job?: string; limit?: BotLimit }): Bot {
    const name = this.checkName(p.name);
    const face = this.checkFace(p.face);
    const agent = this.checkAgent(p.agent);
    const job = this.checkJob(p.job);
    const limit = this.checkLimit(p.limit ?? "shows");
    const id = uid("bot");
    const now = Date.now();
    const home = botHome(this.store.home, id);
    mkdirSync(home, { recursive: true });
    const project: Project = { id: uid("pr"), name, path: home, git: false, kind: "bot", createdAt: now };
    const chat: Thread = { id: uid("th"), projectId: project.id, title: name, agent, ...(p.effort ? { effort: p.effort } : {}), status: "idle", access: "read", review: false, bot: id, turns: 0, usage: emptyUsage(), createdAt: now, updatedAt: now };
    const bot: Bot = { id, name, face, job, ...(job ? { jobBy: "you" as const, jobAt: now } : {}), version: 1, agent, ...(p.effort ? { effort: p.effort } : {}), limit, projectId: project.id, threadId: chat.id, createdAt: now, updatedAt: now };
    // The bot last: a crash before it leaves a home no bot names, which start() takes away.
    this.store.putProject(project);
    this.store.putThread(chat);
    this.store.putBot(bot);
    if (!job) this.hello(bot);
    return bot;
  }

  /** A new bot's first turn: a greeting and one question, so its job is asked for in its first message. */
  private hello(bot: Bot) {
    const n = this.namer(bot.threadId);
    this.runtime.wakeBot(bot.threadId, { prompt: helloPrompt(bot, n), from: { kind: "wake", botId: bot.id, why: "hello" } });
  }

  /** Its tools' names as the tool its chat runs on gives them (runtime.ts linerName). */
  private namer(threadId: string) {
    let family = "claude";
    try {
      family = this.runtime.toolOf(threadId).family;
    } catch {
      // a chat not open yet: Claude Code's names
    }
    return linerName(family);
  }

  /** bots.update: what you changed on its page. */
  update(p: { id: string; name?: string; face?: BotFace; agent?: string; effort?: Effort; job?: string; limit?: BotLimit; paused?: boolean }): Bot {
    const b = this.live(p.id);
    const now = Date.now();
    let next: Bot = { ...b, updatedAt: now };
    const chat = this.store.threads.find((t) => t.id === b.threadId);
    if (p.name !== undefined) {
      // Its name as it is stays, whoever else has it: only another is checked.
      next.name = botNameOf(String(p.name ?? "")) === b.name ? b.name : this.checkName(p.name, b.id);
      if (chat) this.store.patchThread(chat.id, { title: next.name });
      const home = this.store.projects.find((x) => x.id === b.projectId);
      if (home) this.store.putProject({ ...home, name: next.name });
    }
    if (p.face !== undefined) next.face = this.checkFace(p.face);
    if ((p.agent !== undefined && p.agent !== b.agent) || (p.effort !== undefined && p.effort !== b.effort)) {
      if (p.agent !== undefined) next.agent = this.checkAgent(p.agent);
      if (p.effort !== undefined) next.effort = p.effort || undefined;
      if (chat) {
        this.store.patchThread(chat.id, { agent: next.agent, effort: next.effort, model: undefined });
        // What it ran on ends now; its next turn opens on the new model with the conversation so far.
        void this.runtime.retool(chat.id).catch(() => {});
      }
    }
    if (p.job !== undefined) {
      const job = this.checkJob(p.job);
      if (job !== b.job) next = { ...next, job, jobBefore: b.job, jobBy: "you", jobAt: now, version: b.version + 1 };
    }
    if (p.limit !== undefined && p.limit !== b.limit) {
      next.limit = this.checkLimit(p.limit);
      // Only reads from now: work not ended reads only, at once. Shows you first: only work started from now.
      if (next.limit === "reads")
        for (const task of this.store.botTasks.filter((x) => x.botId === b.id && !isEnd(x.state) && x.threadId)) {
          const t = this.store.threads.find((x) => x.id === task.threadId);
          if (!t || !t.work) continue;
          const was = t.access;
          this.store.patchThread(t.id, { work: { ...t.work, reads: true }, access: "read" });
          if (was !== "read") void this.runtime.accessChanged(t.id, was).catch(() => {});
        }
    }
    const unpaused = p.paused === false && b.paused;
    if (p.paused !== undefined) next.paused = p.paused || undefined;
    this.store.putBot(next);
    // Turned on again: what waits goes on.
    if (unpaused) {
      this.deliver(b.id, true);
      this.pump(b.id);
    }
    return next;
  }

  /** bots.undoJob: the job as it was before its last change, once. */
  undoJob(p: { id: string; item?: string }): Bot {
    const b = this.live(p.id);
    if (b.jobBefore === undefined) throw new Error("There's no change to the job to undo.");
    const was = b.job;
    const next: Bot = { ...b, job: b.jobBefore, jobBefore: undefined, jobBy: "you", jobAt: Date.now(), version: b.version + 1, updatedAt: Date.now() };
    delete next.jobBefore;
    this.store.putBot(next);
    // The row in its chat that showed the change says it was undone.
    const items = this.store.timeline(b.threadId);
    const row = p.item ? items.find((x) => x.id === p.item) : items.findLast((x) => x.kind === "botchange" && x.what === "job" && !x.undone && x.after === was);
    if (row?.kind === "botchange" && row.what === "job" && !row.undone) this.store.putItem(b.threadId, { ...row, undone: true });
    return next;
  }

  memory(p: { id: string }) {
    const b = this.live(p.id);
    return botMemory(this.store.home, b.id);
  }

  /** The person took a line out: the bot's context opens fresh, so the line leaves it. */
  forget(p: { id: string; line: string }) {
    const b = this.live(p.id);
    forgetBotLine(this.store.home, b.id, String(p.line ?? ""), "you");
    this.store.putBot({ ...this.store.bot(b.id), version: b.version + 1, memoryAt: Date.now(), updatedAt: Date.now() });
    return botMemory(this.store.home, b.id);
  }

  /** The person took a change back: its row in the chat says so, and the bot's context opens fresh. */
  undoMemory(p: { id: string; change: string }) {
    const b = this.live(p.id);
    const s = undoBotChange(this.store.home, b.id, String(p.change ?? ""));
    const row = this.store.timeline(b.threadId).find((x) => x.kind === "botchange" && x.what === "memory" && x.change === p.change);
    if (row?.kind === "botchange" && !row.undone) this.store.putItem(b.threadId, { ...row, undone: true });
    this.store.putBot({ ...this.store.bot(b.id), version: b.version + 1, memoryAt: Date.now(), updatedAt: Date.now() });
    return s;
  }

  /**
    bots.remove: its chat, its home and its memory go for good, work going stops, work in line goes. Its name and face stay as
    a retired record while a session of its work is still there; with none, it goes whole.
  */
  async remove(p: { id: string }) {
    const b = this.live(p.id);
    // Nothing new starts for it from here.
    this.store.putBot({ ...b, paused: true });
    // Work in line ends unstarted, and work going stops; both said as tasks of their own, so the app hears it (a task taken
    // out of the list sends no news), and they go with the bot's record.
    for (const task of this.store.botTasks.filter((x) => x.botId === b.id)) {
      if (task.state === "line") this.store.putTask({ ...task, state: "stopped", after: undefined, endedAt: Date.now() });
      else if (task.state === "working") {
        if (task.threadId) this.runtime.stop(task.threadId, "other");
        this.store.putTask({ ...task, state: "stopped", endedAt: Date.now() });
      }
    }
    if (this.store.threads.some((t) => t.id === b.threadId)) await this.a.dropThread(b.threadId).catch((e) => console.error("[bots.remove]", e));
    if (this.store.projects.some((x) => x.id === b.projectId)) this.store.removeProject(b.projectId);
    rmSync(botDir(this.store.home, b.id), { recursive: true, force: true });
    const worked = this.store.threads.some((t) => t.work?.botId === b.id);
    if (worked) {
      // Its tasks stay with its record, for its sessions' Land, and go with it.
      this.store.putBot({ id: b.id, name: b.name, face: b.face, job: "", version: b.version, agent: b.agent, limit: b.limit, projectId: b.projectId, threadId: b.threadId, retired: Date.now(), createdAt: b.createdAt, updatedAt: Date.now() });
    } else this.forgetBot(b.id);
    return null;
  }

  /** A bot gone whole: its record and its tasks. */
  private forgetBot(id: string) {
    for (const task of this.store.botTasks.filter((x) => x.botId === id)) this.store.removeTask(task.id);
    this.store.removeBot(id);
  }

  /* The work line. */

  /** The next piece of work of a bot starts when nothing of it works: one at a time. */
  pump(botId?: string) {
    for (const b of this.store.bots) {
      if (botId && b.id !== botId) continue;
      if (b.paused || b.retired) continue;
      const tasks = this.store.botTasks.filter((x) => x.botId === b.id);
      const working = tasks.find((x) => x.state === "working");
      const line = tasks.filter((x) => x.state === "line").sort((x, y) => x.createdAt - y.createdAt);
      if (!line.length) continue;
      if (working) {
        // Each in line says what it waits for.
        for (const t of line) this.waits(t, `After “${working.title}”`);
        continue;
      }
      const next = line.find((x) => !this.projectsGoing.has(x.projectId));
      if (!next) continue;
      for (const t of line.filter((x) => x !== next)) this.waits(t, `After “${next.title}”`);
      // One that works in the folder itself, and may change it, waits while another session works there without a copy.
      if (next.inFolder && b.limit === "shows") {
        const project = this.store.projects.find((x) => x.id === next.projectId);
        const busy = project ? this.api?.busyIn(project.path) : undefined;
        if (busy) {
          this.waits(next, `After “${busy.title}” in ${project!.name}`);
          continue;
        }
      }
      this.startTask(next);
    }
  }

  private waits(task: BotTask, after: string) {
    if (task.after !== after) this.store.putTask({ ...task, after });
  }

  /**
    Starts a piece of work: marked working, with the id its session will have, before that session is made, so a second ask or
    a restart can't make another. Then its session, in a copy of its own (never the folder itself without the person's yes),
    tagged as the bot's, and its brief once the copy is set up.
  */
  private startTask(task: BotTask) {
    const b = this.store.bot(task.botId);
    const tid = uid("th");
    const { after: _a, ...rest } = task;
    const started: BotTask = this.store.putTask({ ...rest, state: "working", threadId: tid, startedAt: Date.now() });
    void (async () => {
      try {
        const project = this.store.project(task.projectId);
        const left = task.inFolder ? undefined : await this.uncommitted(project.path);
        const t = (await this.a.call("thread.create", { id: tid, projectId: task.projectId, agent: b.agent, ...(b.effort ? { effort: b.effort } : {}), title: task.title, worktree: !task.inFolder, access: accessOfLimit(b.limit) })) as Thread;
        // thread.create works in the folder when no copy can be made: that is never the bot's to choose.
        if (!task.inFolder && !t.worktree) {
          this.end(this.store.botTasks.find((x) => x.id === task.id) ?? started, "failed", "No copy of the project could be made (it has no commits, or isn't a git repository any more), so nothing started.");
          await this.a.dropThread(tid).catch(() => {});
          return;
        }
        this.store.patchThread(tid, { work: { botId: b.id, taskId: task.id, ...(b.limit === "reads" ? { reads: true as const } : {}) } });
        const now = this.store.botTasks.find((x) => x.id === task.id);
        if (now && left !== undefined) this.store.putTask({ ...now, left });
        await this.brief(task.id);
      } catch (e) {
        const now = this.store.botTasks.find((x) => x.id === task.id);
        if (now?.state === "working" && !this.store.threads.some((t) => t.id === tid)) this.end(now, "failed", `It didn't start: ${e instanceof Error ? e.message : String(e)}`);
      }
    })();
  }

  /** Whether a work session has its brief: the bot's message on its timeline, or waiting in its queue. */
  private briefed(t: Thread) {
    return Boolean(t.queue?.some((q) => q.from?.kind === "bot")) || this.store.timeline(t.id).some((x) => x.kind === "user" && x.from?.kind === "bot");
  }

  /** Sends a work session its brief, once its copy is set up; never twice. */
  private async brief(taskId: string) {
    const task = this.store.botTasks.find((x) => x.id === taskId);
    if (!task?.threadId || task.state !== "working") return;
    const t = this.store.threads.find((x) => x.id === task.threadId);
    if (!t) return;
    const b = this.store.bot(task.botId);
    if (!t.work) this.store.patchThread(t.id, { work: { botId: b.id, taskId: task.id, ...(b.limit === "reads" ? { reads: true as const } : {}) } });
    await this.a.setup(t.id)?.catch(() => {});
    const now = this.store.threads.find((x) => x.id === t.id);
    // Ended meanwhile (archived, stopped, its bot deleted): a brief now would start a turn nobody asked for.
    if (!now || now.archived || this.briefed(now) || this.store.botTasks.find((x) => x.id === taskId)?.state !== "working") return;
    void this.runtime.sendAs(t.id, task.brief, { kind: "bot", botId: b.id }).catch((e) => console.error("[bots] brief", e));
  }

  /** Files with changes not committed in a folder, which a copy made now doesn't have. */
  private async uncommitted(folder: string) {
    // The project's own folder only, also when it is a folder of a bigger repository.
    const r = await run("git", ["status", "--porcelain", "--untracked-files=all", "--", "."], { cwd: folder, env: this.env, timeout: 30_000 });
    return r.code === 0 ? r.stdout.split("\n").filter((l) => l.trim()).length : 0;
  }

  /** Whether a folder's repository has a commit a copy can be made from. */
  private async commits(folder: string) {
    if (!existsSync(folder)) return false;
    const r = await run("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: folder, env: this.env, timeout: 30_000 });
    return r.code === 0;
  }

  /* Ends and results. */

  /** A thread's hold ended: a work session may have ended, a chat may be free to hear what came back, a line may move on. */
  idle(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (t?.bot !== undefined) this.deliver(t.bot);
    else if (t?.work) {
      const task = this.store.botTasks.find((x) => x.id === t.work!.taskId && x.threadId === t.id);
      if (task?.state === "working") this.endIfOver(task);
    }
    this.pump();
  }

  /**
    How a work session stands, if it has ended: done, failed or stopped. Waiting on the person, out of plan, or asking isn't
    an end; a Reviewer's block is (done), as the person reads that in the session.
  */
  private over(task: BotTask): Ended | null {
    const t = this.store.threads.find((x) => x.id === task.threadId);
    if (!t || this.going.has(t.id)) return null;
    if (this.runtime.isRunning(t.id) || this.api?.working(t.id) || t.agentsAtWork || t.queue?.length) return null;
    if (this.stopping.has(task.id)) return "stopped";
    // One that failed before its first turn ran (its tool gone, its folder gone) has ended too.
    if (!t.turns) return t.status === "error" ? "failed" : null;
    const last = this.store.timeline(t.id).findLast((x) => x.kind === "turn");
    if (t.stopped || (last?.kind === "turn" && last.status === "stopped")) return "stopped";
    if (t.status === "error") return "failed";
    if (t.status === "done" || t.status === "idle") return "done";
    if (t.status === "waiting" && t.held === "review") return "done";
    return null;
  }

  private endIfOver(task: BotTask) {
    const how = this.over(task);
    if (how) this.end(task, how);
  }

  /**
    Ends a piece of work: its result in the bot's chat first (put once: its id is the task's, and one there already is kept as
    it is), then the task, then the chat is given it when free. `said`: what the result says in place of the session's words.
  */
  private end(task: BotTask, how: Ended, said?: string) {
    this.stopping.delete(task.id);
    const b = this.store.bots.find((x) => x.id === task.botId);
    const items = task.threadId && this.store.threads.some((t) => t.id === task.threadId) ? this.store.timeline(task.threadId) : [];
    if (b && !b.retired && this.store.threads.some((t) => t.id === b.threadId)) {
      const id = `res_${task.id}`;
      const had = this.store.timeline(b.threadId).find((x) => x.id === id);
      if (!had) {
        const files = filesOf(items);
        const text = said ?? (how === "gone" ? "Its session was deleted before it ended." : lastWords(items));
        const chat = this.store.thread(b.threadId);
        this.store.putItem(b.threadId, { kind: "result", id, turn: chat.turns, at: Date.now(), taskId: task.id, title: task.title, state: how, text, ...(files ? { files } : {}) });
      }
    }
    const now = this.store.botTasks.find((x) => x.id === task.id) ?? task;
    const { after: _a, ...rest } = now;
    this.store.putTask({ ...rest, state: how, endedAt: now.endedAt ?? Date.now() });
    if (b) this.deliver(b.id);
  }

  /**
    What came back and wasn't heard yet goes to the bot's model in one turn, when its chat is free (the runtime says when:
    nothing runs or asks there, nothing of the person's waits, within its cap). Marked heard as that turn begins. Never while paused.
    A turn that ends failed or out of plan with nothing said or done in it heard nothing: what it carried is not heard again.
    While the chat's last turn failed or is out of plan it isn't tried by itself, so a turn that fails can't loop: what waits
    goes after the chat's next turn that ends well, or `again`, as the engine starts and as the bot is turned on again.
  */
  deliver(botId: string, again = false) {
    const b = this.store.bots.find((x) => x.id === botId);
    const chat = b ? this.store.threads.find((t) => t.id === b.threadId) : undefined;
    if (!b || b.paused || b.retired || !chat) return false;
    if (!again && (chat.status === "error" || chat.status === "limited")) return false;
    const waiting = this.store.timeline(b.threadId).filter((x): x is Result => x.kind === "result" && !x.heard);
    if (!waiting.length) return false;
    const prompt = resultPrompt(waiting, { tasks: this.store.botTasks, projectName: (id) => this.store.projects.find((p) => p.id === id)?.name });
    return this.runtime.wakeBot(b.threadId, {
      prompt,
      from: { kind: "wake", botId, why: "result", taskId: waiting[0].taskId },
      begins: () => {
        for (const r of waiting) {
          const now = this.store.timeline(b.threadId).find((x) => x.id === r.id);
          if (now?.kind === "result" && !now.heard) this.store.putItem(b.threadId, { ...now, heard: true });
        }
      },
      ended: (end) => {
        if (end && end.status !== "error" && end.status !== "limited") return;
        if (!this.store.threads.some((t) => t.id === b.threadId)) return;
        const items = this.store.timeline(b.threadId);
        // It wrote or did something: the model had them, so they are never given twice.
        if (end && items.some((x) => x.turn === end.turn && ((x.kind === "text" && x.text.trim()) || x.kind === "tool"))) return;
        for (const r of waiting) {
          const now = items.find((x) => x.id === r.id);
          if (now?.kind !== "result" || !now.heard) continue;
          const { heard: _h, ...back } = now;
          this.store.putItem(b.threadId, back);
        }
      },
    });
  }

  /** api.ts calls this before it deletes a session: work of a bot's there goes as `gone`, not ended on the way. */
  dropping(threadId: string) {
    this.going.add(threadId);
  }
  /** The delete didn't happen (it failed): the session is looked at again. */
  dropped(threadId: string) {
    if (!this.going.delete(threadId)) return;
    if (this.store.threads.some((t) => t.id === threadId)) this.idle(threadId);
  }

  /** A session was deleted: work there that hadn't ended is gone, one that had loses its session; a retired bot with no work left goes. */
  private removed(threadId: string) {
    this.going.delete(threadId);
    for (const task of this.store.botTasks.filter((x) => x.threadId === threadId)) {
      if (!isEnd(task.state)) this.end(task, "gone");
      const now = this.store.botTasks.find((x) => x.id === task.id);
      if (now) {
        const { threadId: _t, ...rest } = now;
        this.store.putTask(rest);
      }
    }
    for (const b of this.store.bots.filter((x) => x.retired && !this.store.threads.some((t) => t.work?.botId === x.id))) this.forgetBot(b.id);
    this.pump();
  }

  /**
    A work session put away before its work ended: the work ends as stopped and the line moves on. Brought back later, it is
    an ordinary session of the bot's ended work: nothing starts in it by itself.
  */
  private archived(t: Thread) {
    const task = this.store.botTasks.find((x) => x.id === t.work!.taskId && x.threadId === t.id);
    if (!task || isEnd(task.state) || this.going.has(t.id)) return;
    this.end(task, "stopped", "You archived its session before it ended.");
    this.pump();
  }

  /** api.ts calls this before it removes a project, and `projectKept` after, however that went. */
  projectGoing(projectId: string) {
    this.projectsGoing.add(projectId);
  }
  projectKept(projectId: string) {
    if (this.projectsGoing.delete(projectId)) this.pump();
  }

  /** A project was removed: its sessions went one by one (removed); work still in line for it is gone too. */
  private projectRemoved(projectId: string) {
    this.projectsGoing.delete(projectId);
    for (const task of this.store.botTasks.filter((x) => x.projectId === projectId && x.state === "line")) this.end(task, "gone", "Its project was removed before the work started.");
    this.pump();
  }

  /**
    As the engine starts, after sessions cut off mid-turn have carried on: what each piece of work at work is now. Its session
    gone: gone. Never briefed: briefed. Ended meanwhile: ended. Then what came back is given, and the lines move. Run twice,
    the same: a result is put once and given once.
  */
  start() {
    const store = this.store;
    // A home no bot names (a crash while one was made or deleted) goes, with whatever is in it.
    for (const p of store.projects.filter((x) => x.kind === "bot" && !store.bots.some((b) => b.projectId === x.id && !b.retired))) {
      for (const t of store.threads.filter((x) => x.projectId === p.id)) {
        store.removeThread(t.id);
        store.emit({ type: "thread.removed", id: t.id });
      }
      store.removeProject(p.id);
    }
    for (const b of store.bots.filter((x) => x.retired && !store.threads.some((t) => t.work?.botId === x.id))) this.forgetBot(b.id);
    for (const task of store.botTasks.filter((x) => x.state === "working")) {
      const t = task.threadId ? store.threads.find((x) => x.id === task.threadId) : undefined;
      if (!t) this.end(task, "gone");
      else if (!this.briefed(t)) void this.brief(task.id).catch((e) => console.error("[bots] brief", e));
      else this.endIfOver(task);
    }
    for (const b of store.bots) {
      if (b.retired) continue;
      // Made, then stopped before its first turn: it still asks for its job.
      if (!b.job && !b.paused && !store.timeline(b.threadId).length) this.hello(b);
      else this.deliver(b.id, true);
    }
    this.pump();
  }

  /** bots.stopTask: work in line comes out of it; work going is stopped, and ends as stopped. */
  stopTask(p: { taskId: string }): BotTask {
    const task = this.store.botTasks.find((x) => x.id === p.taskId);
    if (!task) throw new Error("There's no such work.");
    if (isEnd(task.state)) return task;
    if (task.state === "line") {
      this.end(task, "stopped", "You took it out of the line before it started.");
      this.pump(task.botId);
      return this.store.botTasks.find((x) => x.id === task.id)!;
    }
    this.stopping.add(task.id);
    if (task.threadId && this.runtime.isRunning(task.threadId)) this.runtime.stop(task.threadId, "you");
    else this.end(task, "stopped");
    return this.store.botTasks.find((x) => x.id === task.id)!;
  }

  /* Land. */

  /** What git is in the middle of in a folder (a merge, a rebase, a cherry-pick, a revert), or undefined when nothing. */
  private async midway(folder: string) {
    const marks = [["MERGE_HEAD", "merge"], ["rebase-merge", "rebase"], ["rebase-apply", "rebase"], ["CHERRY_PICK_HEAD", "cherry-pick"], ["REVERT_HEAD", "revert"]] as const;
    for (const [mark, what] of marks) {
      const at = (await run("git", ["rev-parse", "--path-format=absolute", "--git-path", mark], { cwd: folder, env: this.env })).stdout.trim();
      if (at && existsSync(at)) return what;
    }
    return undefined;
  }

  /**
    The paths landing would bring into being in your folder (added, or the new name of a rename), relative to the repository's
    top: from where the copy and your folder part to `to` (a commit of the copy's), or to the copy as it is now, committed or not.
  */
  private async arriving(root: string, base: string, to?: string) {
    const added = await run("git", [...NO_HOOKS, "diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", base, ...(to ? [to] : [])], { cwd: root, env: this.env });
    const fresh = to ? "" : (await run("git", ["ls-files", "--others", "--exclude-standard", "--full-name", "-z"], { cwd: root, env: this.env })).stdout;
    return [...new Set([...added.stdout.split("\0"), ...fresh.split("\0")].filter(Boolean))];
  }

  /**
    The first of `paths` (relative to the top of the repository `folder` is in) that git would write over in your folder though
    it doesn't track it there: a file of yours there, ignored or not, a folder of yours with nothing tracked in it where a file
    comes, or a file of yours where a folder comes. git merges over an ignored file without a word. Read as the disk reads names
    when git says it ignores case (core.ignorecase), as a Mac's disk does.
  */
  private async untrackedIn(folder: string, paths: string[]) {
    if (!paths.length) return undefined;
    const top = (await run("git", ["rev-parse", "--show-toplevel"], { cwd: folder, env: this.env })).stdout.trim();
    if (!top) return undefined;
    const icase = (await run("git", ["config", "--bool", "core.ignorecase"], { cwd: top, env: this.env })).stdout.trim() === "true";
    const key = (p: string) => (icase ? p.toLowerCase() : p);
    const files = new Set<string>();
    const dirs = new Set<string>();
    for (const f of (await run("git", ["ls-files", "-z"], { cwd: top, env: this.env, maxBuffer: 256 * 1024 * 1024 })).stdout.split("\0").filter(Boolean)) {
      files.add(key(f));
      for (let i = f.indexOf("/"); i > 0; i = f.indexOf("/", i + 1)) dirs.add(key(f.slice(0, i)));
    }
    const at = (p: string) => {
      try {
        return lstatSync(join(top, p));
      } catch {
        return undefined;
      }
    };
    for (const p of paths) {
      const parts = p.split("/");
      for (let i = 1; i < parts.length; i++) {
        const up = parts.slice(0, i).join("/");
        const st = at(up);
        if (st && !st.isDirectory() && !files.has(key(up))) return up;
      }
      const st = at(p);
      if (!st) continue;
      if (st.isDirectory() ? !dirs.has(key(p)) : !files.has(key(p))) return p;
    }
    return undefined;
  }

  /** A submodule whose commit the work changed (`to`, or the copy as it is now): only its copy may have that commit. */
  private async submoduleMoved(root: string, base: string, to?: string) {
    const raw = (await run("git", [...NO_HOOKS, "diff", "--raw", "--no-renames", "-z", base, ...(to ? [to] : [])], { cwd: root, env: this.env })).stdout.split("\0");
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const [from, into] = raw[i].replace(/^:/, "").split(" ");
      if (from === "160000" || into === "160000") return raw[i + 1];
    }
    return undefined;
  }

  private async landFacts(taskId: string): Promise<{ task: BotTask; t?: Thread; project?: Project; files: number; added: number; removed: number; onto?: string; can: boolean; why?: string }> {
    const task = this.store.botTasks.find((x) => x.id === taskId);
    if (!task) throw new Error("There's no such work.");
    const t = task.threadId ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
    const project = this.store.projects.find((x) => x.id === task.projectId);
    const no = (why: string, more: Partial<{ files: number; added: number; removed: number; onto: string }> = {}) => ({ files: 0, added: 0, removed: 0, ...more, can: false, why });
    if (!t || !project) return { task, ...no("Its session is gone, so there is nothing to land.") };
    if (!t.worktree) return { task, t, project, ...no("It works in your folder already, so there is nothing to land.") };
    const copy = t.worktree.path;
    // What lands is all the copy has, also for a project in a folder of a bigger repository: count from the copy's top.
    const root = t.worktree.root ?? copy;
    if (!existsSync(copy)) return { task, t, project, ...no("Its copy isn't there any more.") };
    const onto = (await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: project.path, env: this.env })).stdout.trim() || undefined;
    // A merge, rebase or the like the person has open there is theirs to finish: landing would fail in it, and taking a failed
    // landing back (merge --abort) would take their merge back with it.
    const open = await this.midway(project.path);
    if (open) return { task, t, project, ...no(`Your folder is in the middle of a ${open}. Finish it or cancel it, then land.`, { onto }) };
    if (onto === "HEAD") return { task, t, project, ...no("Your folder isn't on a branch now, so there is nowhere to land. Switch it to a branch first.") };
    const head = (await run("git", ["rev-parse", "HEAD"], { cwd: project.path, env: this.env })).stdout.trim();
    const base = head ? (await run("git", ["merge-base", "HEAD", head], { cwd: root, env: this.env })).stdout.trim() : "";
    if (!base) return { task, t, project, ...no("Its copy and your folder share no history, so it can't land.", { onto }) };
    // What landing would bring: the copy as it is now (committed or not) against where it and your folder part.
    const stat = await run("git", [...NO_HOOKS, "diff", "--numstat", base], { cwd: root, env: this.env });
    let files = 0;
    let added = 0;
    let removed = 0;
    for (const line of stat.stdout.split("\n").filter(Boolean)) {
      const [a, r] = line.split("\t");
      files++;
      added += Number(a) || 0;
      removed += Number(r) || 0;
    }
    const fresh = (await run("git", ["ls-files", "--others", "--exclude-standard", "-z"], { cwd: root, env: this.env })).stdout.split("\0").filter(Boolean);
    files += fresh.length;
    const facts = { files, added, removed, ...(onto && onto !== "HEAD" ? { onto } : {}) };
    if (this.runtime.isRunning(t.id) || this.api?.working(t.id)) return { task, t, project, ...facts, can: false, why: "Its session is still working. Wait for it to finish." };
    if (this.landingNow.has(task.id)) return { task, t, project, ...facts, can: false, why: "It's landing now." };
    const busy = this.api?.busyIn(project.path, t.id);
    if (busy) return { task, t, project, ...facts, can: false, why: `“${busy.title}” is working in your folder. Wait for it to finish.` };
    // Another session in the same copy (a fork, a side chat that may change files) could change it while it lands.
    const near = this.api?.busyIn(root, t.id, true);
    if (near) return { task, t, project, ...facts, can: false, why: `“${near.title}” is working in its copy. Wait for it to finish.` };
    if (!files) return { task, t, project, ...facts, can: false, why: task.landed ? "Everything it changed is landed." : "It changed nothing to land." };
    const sub = await this.submoduleMoved(root, base);
    if (sub) return { task, t, project, ...facts, can: false, why: subWords(sub) };
    const mine = await this.untrackedIn(project.path, await this.arriving(root, base));
    if (mine) return { task, t, project, ...facts, can: false, why: replaceWords(mine) };
    return { task, t, project, ...facts, can: true };
  }

  /** bots.landing: what landing would put in your folder, and whether it can now. */
  async landing(p: { taskId: string }) {
    const { files, added, removed, can, why, onto } = await this.landFacts(p.taskId);
    return { files, added, removed, ...(onto ? { onto } : {}), can, ...(why ? { why } : {}) };
  }

  /**
    bots.land: the person pressed Land. What the copy has that isn't committed on its branch is committed there with the work's
    title, and that branch is merged into your folder's checkout. With no hooks, as a copy may have rewritten them. A conflict
    is taken back, never forced; your own uncommitted changes in other files stay, and in the same files git refuses and says
    which. The copy stays: its session goes on there.
  */
  async land(p: { taskId: string }) {
    const f = await this.landFacts(p.taskId);
    if (!f.can || !f.t || !f.project) throw new Error(f.why ?? "It can't land now.");
    const { task, t, project } = f;
    const copy = t.worktree!.path;
    const root = t.worktree!.root ?? copy;
    this.landingNow.add(task.id);
    try {
      const git = (cwd: string, args: string[]) => run("git", [...NO_HOOKS, ...args], { cwd, env: { ...this.env, GIT_TERMINAL_PROMPT: "0" }, input: "", timeout: 120_000 });
      const st = await git(root, ["status", "--porcelain"]);
      if (st.code === 0 && st.stdout.trim()) {
        await git(root, ["add", "-A"]);
        const c = await git(root, ["commit", "--no-verify", "-m", task.title]);
        if (c.code !== 0) throw new Error(`Its copy's changes couldn't be committed: ${(c.stderr || c.stdout).trim().split("\n").slice(-2).join(" ")}`);
      }
      const sha = (await git(root, ["rev-parse", "--short", "HEAD"])).stdout.trim();
      // Looked at again as committed: what the merge would bring is what counts now.
      const head = (await git(project.path, ["rev-parse", "HEAD"])).stdout.trim();
      const base = head ? (await git(root, ["merge-base", "HEAD", head])).stdout.trim() : "";
      if (!base) throw new Error("Its copy and your folder share no history, so it can't land. Nothing changed.");
      const sub = await this.submoduleMoved(root, base, "HEAD");
      if (sub) throw new Error(subWords(sub));
      const theirs = await this.untrackedIn(project.path, await this.arriving(root, base, "HEAD"));
      if (theirs) throw new Error(replaceWords(theirs));
      const merged = await git(project.path, ["merge", "--no-edit", "--no-verify", t.worktree!.branch]);
      if (merged.code !== 0) {
        const out = `${merged.stderr}\n${merged.stdout}`;
        const named = /would be overwritten by merge:\s*\n((?:\s+\S.*\n?)+)/.exec(out)?.[1]?.trim().split(/\s*\n\s*/).filter(Boolean);
        // git names your staged files there too, also ones the work doesn't touch: only those it changes are yours to see.
        const changes = new Set((await git(root, ["diff", "--name-only", "--no-renames", "-z", base, "HEAD"])).stdout.split("\0").filter(Boolean));
        const mine = named?.filter((f) => changes.has(f));
        if (mine?.length) throw new Error(`You have changes you haven't committed in ${mine.slice(0, 3).join(", ")}${mine.length > 3 ? " and more" : ""}, which this work changes too. Commit them or put them aside, then land again. Nothing changed.`);
        if (named?.length || /index contains uncommitted changes/i.test(out)) throw new Error("Your folder has changes staged for a commit, so git won't land this work into it. Commit them or unstage them, then land again. Nothing changed.");
        const conflict = [...out.matchAll(/CONFLICT \([^)]*\): (?:Merge conflict in )?(.+)/g)].map((m) => m[1].trim());
        await git(project.path, ["merge", "--abort"]).catch(() => {});
        throw new Error(conflict.length ? `It changes the same lines as your folder in ${conflict.slice(0, 3).join(", ")}, so it can't land. Nothing changed.` : `It couldn't land: ${out.trim().split("\n").slice(-2).join(" ")}. Nothing changed.`);
      }
      // Its turns are committed now, as git.commit marks them.
      for (const it of this.store.timeline(t.id)) if (it.kind === "checkpoint" && !it.reverted && !it.committed) this.store.putItem(t.id, { ...it, files: [...it.files, ...(it.done ?? [])], done: undefined, committed: sha });
      const now = this.store.botTasks.find((x) => x.id === task.id) ?? task;
      this.store.putTask({ ...now, landed: { at: Date.now(), files: f.files, ...(f.onto ? { onto: f.onto } : {}) } });
      return { files: f.files, ...(f.onto ? { onto: f.onto } : {}) };
    } finally {
      this.landingNow.delete(task.id);
    }
  }

  /* The bot's tools (bot-tools.ts), from its own chat only (agent-tools.ts). */

  async call(threadId: string, tool: string, args: Record<string, unknown>): Promise<McpResult> {
    const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
    const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });
    try {
      const chat = this.store.thread(threadId);
      const b = this.store.bots.find((x) => x.id === chat.bot);
      if (!b || b.retired) return fail("This bot was deleted.");
      switch (tool) {
        case "bot_work":
          return await this.work(b, args);
        case "bot_status":
          return text(this.status(b));
        case "bot_job": {
          if (!this.runtime.personSpoke(threadId)) return fail("Only the person can change your job, in their own words in this chat. Nothing was saved.");
          const job = this.checkJob(args.job);
          if (!job) return fail("Give the whole job as it should read.");
          const was = this.store.bot(b.id);
          if (job === was.job) return text("That is your job already.");
          this.store.putBot({ ...was, job, jobBefore: was.job, jobBy: "bot", jobAt: Date.now(), version: was.version + 1, updatedAt: Date.now() });
          this.store.putItem(threadId, { kind: "botchange", id: uid("it"), turn: chat.turns, at: Date.now(), what: "job", before: was.job, after: job });
          return text("Saved. The person sees the change with Undo. Your next turn opens with it.");
        }
        case "bot_remember": {
          const spoke = this.runtime.personSpoke(threadId);
          const heard = this.store.timeline(threadId).findLast((x): x is Result => x.kind === "result" && Boolean(x.heard));
          const r = addBotLine(this.store.home, b.id, { text: String(args.fact ?? ""), by: spoke ? "you" : "work", ...(!spoke && heard ? { from: heard.title } : {}) }, "bot");
          if (!r.added || !r.line || !r.change) return text("You remember that already.");
          this.store.putItem(threadId, { kind: "botchange", id: uid("it"), turn: chat.turns, at: Date.now(), what: "memory", op: "add", text: r.line.text, change: r.change.id });
          this.store.putBot({ ...this.store.bot(b.id), memoryAt: Date.now() });
          return text("Remembered. The person sees it and can take it back.");
        }
        case "bot_forget": {
          if (!this.runtime.personSpoke(threadId)) return fail("Only the person can ask you to forget something. Nothing changed.");
          const words = String(args.fact ?? "").trim().toLowerCase();
          if (!words) return fail("Say which line to forget, in its words.");
          const lines = botMemory(this.store.home, b.id).lines;
          const exact = lines.filter((l) => l.text.toLowerCase() === words);
          const hits = exact.length ? exact : lines.filter((l) => l.text.toLowerCase().includes(words) || words.includes(l.text.toLowerCase()));
          if (!hits.length) return fail("No line in your memory says that.");
          if (hits.length > 1) return fail(`More than one line says that:\n${hits.map((l) => `- ${l.text}`).join("\n")}\nGive the words of one.`);
          const change = forgetBotLine(this.store.home, b.id, hits[0].id, "bot");
          this.store.putItem(threadId, { kind: "botchange", id: uid("it"), turn: chat.turns, at: Date.now(), what: "memory", op: "forget", text: hits[0].text, change: change.id });
          this.store.putBot({ ...this.store.bot(b.id), memoryAt: Date.now() });
          return text("Forgotten. The person sees it and can take it back.");
        }
        case "bot_ask": {
          const question = String(args.question ?? "").trim();
          const options = Array.isArray(args.options) ? args.options.map((o) => String(o ?? "").trim()).filter(Boolean) : [];
          if (!question || question.length > 300) return fail("Ask one question, in a sentence.");
          if (options.length < 2 || options.length > 4 || options.some((o) => o.length > 80)) return fail("Give two to four short answers to pick from.");
          this.runtime.leaveQuestion(threadId, [{ question, options: options.map((label) => ({ label })) }]);
          return text("Asked. End your turn now: the person's answer comes as their next message.");
        }
      }
      return fail(`There's no bot tool called ${tool}.`);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
  }

  /** The person's own projects a bot may work in: not a design, a bot's home, the Demo's, another computer's, or one whose folder is gone. */
  private projects() {
    return this.store.projects.filter((p) => isOwnProject(p) && !p.missing && !this.api?.elsewhere(p.id));
  }

  /** bot_work: the same name gives the same work; else a new piece, in line, started when its turn comes. */
  private async work(b: Bot, args: Record<string, unknown>): Promise<McpResult> {
    const key = String(args.id ?? "").trim().toLowerCase();
    if (!KEY.test(key)) return { content: [{ type: "text", text: "id is a short name for the work: a-z, 0-9 and -, up to 40 characters." }], isError: true };
    const had = this.store.botTasks.find((x) => x.botId === b.id && x.key === key);
    if (had) return { content: [{ type: "text", text: `That work is already there, so nothing new started: ${this.line(had)}` }] };
    const going = this.asking.get(`${b.id}:${key}`);
    if (going) return going;
    const ask = this.newWork(b, key, args);
    this.asking.set(`${b.id}:${key}`, ask);
    try {
      return await ask;
    } finally {
      this.asking.delete(`${b.id}:${key}`);
    }
  }

  private async newWork(b: Bot, key: string, args: Record<string, unknown>): Promise<McpResult> {
    const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });
    const title = String(args.title ?? "").replace(/\s+/g, " ").trim();
    const brief = String(args.brief ?? "").trim();
    if (!title || title.length > 80) return fail("title says what the work is, in a few words (80 characters at most).");
    if (brief.length < 10 || brief.length > 8000) return fail("brief says all the session needs, in up to 8,000 characters: it reads nothing else of this chat.");
    const asked = String(args.project ?? "").trim();
    const mine = this.projects();
    const project = mine.find((p) => p.id === asked) ?? mine.find((p) => p.name.toLowerCase() === asked.toLowerCase());
    if (!project) return fail(mine.length ? `There's no project called “${clip(asked, 60)}”. The projects are: ${mine.map((p) => p.name).join(", ")}.` : "The person has no projects yet: ask them to add one in Liner Code first.");
    let inFolder = false;
    if (!(await this.commits(project.path))) {
      // No commits, no copy. A bot that only reads works in the folder as it is; one that may change files asks first.
      if (b.limit === "shows") {
        const q = this.runtime.askQuestions(b.threadId, [{ question: `${project.name} has no commits yet, so I can't make a copy. Work in the folder itself?`, options: [{ label: "Yes, in the folder" }, { label: "No" }] }]);
        const answer = await q.answer;
        const said = answer ? Object.values(answer)[0] ?? "" : "";
        if (!/^yes/i.test(said)) return { content: [{ type: "text", text: `The person said no, so nothing started. ${project.name} needs a first commit before work can have a copy of its own.` }] };
        // Asked again meanwhile under the same name: that one is the work.
        const meanwhile = this.store.botTasks.find((x) => x.botId === b.id && x.key === key);
        if (meanwhile) return { content: [{ type: "text", text: `That work is already there, so nothing new started: ${this.line(meanwhile)}` }] };
      }
      inFolder = true;
    }
    const left = inFolder ? 0 : await this.uncommitted(project.path);
    const chat = this.store.thread(b.threadId);
    const task: BotTask = { id: uid("task"), botId: b.id, key, title, brief, projectId: project.id, state: "line", ...(inFolder ? { inFolder: true } : {}), ...(left ? { left } : {}), createdAt: Date.now() };
    this.store.putTask(task);
    this.store.putItem(b.threadId, { kind: "work", id: `work_${task.id}`, turn: chat.turns, at: Date.now(), taskId: task.id, title, projectId: project.id });
    this.pump(b.id);
    const now = this.store.botTasks.find((x) => x.id === task.id) ?? task;
    const where = inFolder ? `in ${project.name}'s own folder` : `in ${project.name}, in a copy of its own`;
    const started = now.state === "working" ? `Started “${title}” ${where}.` : `“${title}” waits in line ${now.after ? now.after.replace(/^After/, "after") : "after your other work"}, ${where}.`;
    const leftWords = left ? ` ${left} ${left === 1 ? "file" : "files"} the person changed and hasn't committed ${left === 1 ? "isn't" : "aren't"} in the copy.` : "";
    return { content: [{ type: "text", text: `${started}${leftWords} Say so in a sentence and end your turn: you hear how it ends here.` }] };
  }

  /** One piece of work in words, for the bot. */
  private line(task: BotTask) {
    const project = this.store.projects.find((p) => p.id === task.projectId)?.name ?? "a project gone now";
    const t = task.threadId ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
    const state =
      task.state === "line"
        ? `waits in line${task.after ? ` (${task.after.replace(/^After/, "after")})` : ""}`
        : task.state === "working"
          ? t?.status === "waiting"
            ? "working, and its session waits on the person"
            : t?.status === "limited"
              ? "working, and its session is out of plan for now"
              : "working"
          : task.state === "done"
            ? "done"
            : task.state === "failed"
              ? "failed"
              : task.state === "stopped"
                ? "stopped"
                : "gone (its session was deleted)";
    const landed = task.landed ? ", landed" : task.state === "done" && !task.inFolder && t?.worktree ? ", not landed" : "";
    return `“${task.title}” (${task.key}) in ${project}: ${state}${landed}.`;
  }

  /** bot_status: its work, newest first, and the projects it may work in. */
  private status(b: Bot) {
    const tasks = this.store.botTasks.filter((x) => x.botId === b.id).sort((x, y) => y.createdAt - x.createdAt).slice(0, 12);
    const projects = this.projects().map((p) => p.name);
    return [tasks.length ? `Your work:\n${tasks.map((t) => `- ${this.line(t)}`).join("\n")}` : "You have no work yet.", projects.length ? `The person's projects: ${projects.join(", ")}.` : "The person has no projects yet."].join("\n\n");
  }
}
