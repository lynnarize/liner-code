/*
  Moving bots between this engine and another (contracts/src/servers.ts): both halves, as any engine does them, the Mac's for its
  side and a server's through the tunnel for the other. The Mac drives the move (servers.ts); this only answers each step.

  A bot moves with everything that must stay on one computer with it: each live group it is in, those groups' other bots, their
  groups, and so on (a group lives on one computer), at most GROUP_BOTS_MAX bots. The steps, each saved before it answers:
  - plan: what would go and whether it can go now (nothing turning, working, asking or due);
  - prepare: the target finds a folder of each project by its remote, or clones it (nothing is frozen yet);
  - out: the source freezes the bots (Bot.lives "leaving"), so nothing of them starts here, and gives their bundle; asked again
    with the same id it gives the same bundle and freezes nothing twice;
  - adopt: the target takes the bundle, once for an id, the bots arriving (frozen as well); a bot already live there is refused,
    and so is one whose ownership number (Bot.epoch) is no higher than a copy there;
  - gone: the source marks its frozen records as gone;
  - live: the target wakes the arriving bots, so one that never hears the end of the move runs nothing for them.
  keep unfreezes the source's bots while they never got there; disown freezes for good what this engine holds of a move the person
  took back without it; reclaim is that taking back, on the Mac, with an ownership number above both copies.
  A bot is never live on both engines: the source freezes before the bundle leaves it, the target wakes it only after the source
  let go, and the target refuses a bot it holds live. The newer owner always wins.

  What doesn't go: work sessions (their tasks go as history, read "on <source>"), the CLI's own conversation (the first turn on the
  other side opens fresh with the conversation so far, as a changed job does), and waits (their command is a script on the source).
*/
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Bot, BotAsk, BotGroup, BotRoutine, BotTask, Item, MoveBundle, MovePlan, MoveProject, Project, Thread, WakeRun } from "../../contracts/src/index.ts";
import { emptyUsage, GROUP_BOTS_MAX, isOwnProject, membersOf, MOVE_BUNDLE_MAX, MOVE_RUNS_DAYS, rowKey, SERVER_PROJECTS } from "../../contracts/src/index.ts";
import { botHome, putRawBotMemory, rawBotMemory } from "./bot-memory.ts";
import { checkWhen, engineZone, nextAt } from "./bot-wakes.ts";
import { livesWords } from "./bot-words.ts";
import type { Bots, BotsRuntime } from "./bots.ts";
import { run } from "./exec.ts";
import { cloneUrlProblem, defaultBranchOf, originOf, repoKey } from "./land.ts";
import type { Store } from "./store.ts";

const DAY_MS = 24 * 3_600_000;
/** How long a clone may take before it is given up. */
export const CLONE_MS = 10 * 60_000;
/** Ids that come in a bundle name files here (a timeline's log, a bot's folder): only these characters. */
const ID = /^[\w-]{1,80}$/;
const askOver = (a: BotAsk) => a.state === "answered" || a.state === "dropped";

/** Why a check routine that moved here is off: its command would run on this computer, which the person hasn't said yes to here. */
export const CHECK_OFF = "It moved here. Turn it on to let its command run on this computer.";
/** Why a project can't go with a move: it has no remote the other computer could clone. */
export const noRemote = (name: string) => `“${name}” has no remote the server can clone. Push it first.`;

export class BotMove {
  private bots: Bots;
  private store: Store;
  private runtime: BotsRuntime;
  private env: NodeJS.ProcessEnv;
  /** The clock, and the folder projects are cloned into (~/Liner Projects): tests stand in for them. */
  now = () => Date.now();
  projectsDir = join(homedir(), SERVER_PROJECTS);
  /** The most a move's chats and memory may hold (MOVE_BUNDLE_MAX): a test stands in a smaller one. */
  bundleMax = MOVE_BUNDLE_MAX;

  constructor(bots: Bots, store: Store, runtime: BotsRuntime, env: NodeJS.ProcessEnv) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
    this.env = env;
  }

  /** What this engine calls itself in a bundle: a server's hostname, else this Mac. */
  private self() {
    return { name: this.bots.server?.name ?? "this Mac", zone: this.bots.server?.zone ?? engineZone() };
  }

  /* What goes together. */

  /**
    The bots and live groups that must go with `botId`: each live group a bot is in, and every bot of those groups, until nothing
    new is found. Past GROUP_BOTS_MAX bots it stops: the plan says so.
  */
  private closure(botId: string) {
    const botIds = [botId];
    const groupIds: string[] = [];
    for (let i = 0; i < botIds.length && botIds.length <= GROUP_BOTS_MAX; i++) {
      for (const g of this.store.botGroups.filter((x) => !x.ended && membersOf(x).includes(botIds[i]))) {
        if (!groupIds.includes(g.id)) groupIds.push(g.id);
        for (const id of membersOf(g)) if (!botIds.includes(id)) botIds.push(id);
      }
    }
    return { botIds, groupIds };
  }

  /** The real projects the bots and their groups work from: each group's, and each routine's. Each needs a remote. */
  private async projectsOf(botIds: string[], groupIds: string[]): Promise<MoveProject[]> {
    const ids = new Set<string>();
    for (const g of this.store.botGroups.filter((x) => groupIds.includes(x.id))) ids.add(g.projectId);
    for (const r of this.store.botRoutines.filter((x) => botIds.includes(x.botId) && x.projectId)) ids.add(r.projectId!);
    const out: MoveProject[] = [];
    for (const id of ids) {
      const p = this.store.projects.find((x) => x.id === id);
      if (!p) continue;
      const origin = existsSync(p.path) ? await originOf(p.path, this.env) : "";
      const branch = origin ? ((await defaultBranchOf(p.path, this.env)) ?? ((await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: p.path, env: this.env })).stdout.trim() || undefined)) : undefined;
      out.push({ projectId: p.id, name: p.name, ...(origin ? { origin } : {}), ...(branch && branch !== "HEAD" ? { branch } : {}), ...(!origin || cloneUrlProblem(origin) ? { problem: noRemote(p.name) } : {}) });
    }
    return out;
  }

  /** move.plan: what moving `botId` takes, and whether it can go now (`why` when it can't), for bots living here. */
  async plan(p: { botId: string }): Promise<MovePlan> {
    const first = this.bots.live(String(p.botId ?? ""));
    const { botIds, groupIds } = this.closure(first.id);
    const bots = botIds.map((id) => this.store.bots.find((b) => b.id === id)).filter((b): b is Bot => Boolean(b));
    const groups = this.store.botGroups.filter((g) => groupIds.includes(g.id));
    const projects = await this.projectsOf(botIds, groupIds);
    const waits = this.store.botWaits.filter((w) => botIds.includes(w.botId) && w.state === "waiting").map((w) => ({ id: w.id, botId: w.botId, title: w.for }));
    const routines = this.store.botRoutines.filter((r) => botIds.includes(r.botId)).length;
    const sessions = this.store.threads.filter((t) => t.work && (botIds.includes(t.work.botId) || (t.work.groupId !== undefined && groupIds.includes(t.work.groupId)))).length;
    // Each check's command, for the Move pop-up: it comes in switched off on the other side, and the person sees what it would run.
    const checks = this.store.botRoutines.filter((r) => botIds.includes(r.botId) && r.when.kind === "check").map((r) => ({ id: r.id, title: r.title, command: r.when.kind === "check" ? r.when.command : [] }));
    const why = this.refusal(bots, groups, projects);
    return { botIds, groupIds, bots: bots.map((b) => ({ id: b.id, name: b.name, face: b.face })), groups: groups.map((g) => ({ id: g.id, name: g.name })), projects, waits, routines, checks, sessions, can: !why, ...(why ? { why } : {}) };
  }

  /** Why the bots can't move now, or undefined: each reason the ruling names, in the person's words. */
  private refusal(bots: Bot[], groups: BotGroup[], projects: MoveProject[]): string | undefined {
    if (bots.length > GROUP_BOTS_MAX) return `${bots[0].name}'s groups hold more than ${GROUP_BOTS_MAX} bots together, more than one move can take. Take a bot out of a group first.`;
    const now = this.now();
    const botIds = bots.map((b) => b.id);
    const groupIds = groups.map((g) => g.id);
    for (const b of bots) {
      if (b.retired) return `${b.name} was deleted.`;
      if (b.lives) return livesWords(b);
      const chats = [b.threadId, ...this.bots.groups.chatsOf(b.id)];
      if (chats.some((id) => this.runtime.isRunning(id) || this.bots.carriesLater(id))) return `${b.name} is speaking now. Wait for its turn to end, then move it.`;
      // A chat at its plan's limit carries on by itself at the reset, and one with messages waiting sends them: either would be a
      // turn here after the move.
      const threads = chats.map((id) => this.store.threads.find((t) => t.id === id)).filter((t) => t !== undefined);
      if (threads.some((t) => t.status === "limited" || t.limit)) return `${b.name}'s chat waits for its plan to reset. Move it once that has passed.`;
      if (threads.some((t) => t.queue?.length)) return `${b.name}'s chat has messages waiting to go. Let them go or take them out, then move it.`;
    }
    // The bundle goes in one call, whose body the other engine takes up to its limit.
    let size = 0;
    for (const t of this.store.threads.filter((x) => x.bot !== undefined && botIds.includes(x.bot) && (x.room === undefined || groupIds.includes(x.room)) && (x.seat === undefined || groupIds.includes(x.seat)))) size += Buffer.byteLength(JSON.stringify(this.store.timeline(t.id)));
    for (const id of botIds) size += Buffer.byteLength(JSON.stringify(rawBotMemory(this.store.home, id) ?? null));
    if (size > this.bundleMax) return `Their chats are too long to move in one go (about ${Math.ceil(size / 1_000_000)} MB, at most ${Math.floor(this.bundleMax / 1_000_000)} MB). Delete or archive older chats of theirs, then move.`;
    const task = this.store.botTasks.find((x) => (x.state === "line" || x.state === "working") && (botIds.includes(x.botId) || (x.groupId !== undefined && groupIds.includes(x.groupId))));
    if (task) return `“${task.title}” is ${task.state === "line" ? "waiting in line" : "working"}. Wait for it to end, or stop it, then move.`;
    const held = groups.find((g) => g.state === "held");
    if (held) return `“${held.name}” is stopped with work in it. Go on or end the group first.`;
    const ask = this.store.botAsks.find((a) => groupIds.includes(a.groupId) && (!askOver(a) || a.hearing));
    if (ask) return "A bot is asking another in a group now. Wait for the answer, then move.";
    const run = this.store.wakeRuns.find((r) => botIds.includes(r.botId) && (r.state === "due" || r.state === "running"));
    if (run) return `${this.store.bots.find((b) => b.id === run.botId)?.name ?? "A bot"} is waking now. Wait for it to end, then move.`;
    const due = this.store.botRoutines.find((r) => botIds.includes(r.botId) && r.on && !r.stopped && r.when.kind !== "check" && r.nextAt !== undefined && r.nextAt <= now);
    if (due) return `“${due.title}” is due now. Try again in a minute.`;
    const project = projects.find((x) => x.problem);
    if (project) return project.problem;
    return undefined;
  }

  /* The target: projects. */

  /**
    move.prepare: for each project, a folder here of the same repository (by its remote, however its address is written), else a
    clone of it in ~/Liner Projects, added as any project is. Nothing of the bots changes yet.
  */
  async prepare(p: { projects: MoveProject[] }): Promise<{ map: Record<string, string>; problems: Record<string, string> }> {
    const list = Array.isArray(p.projects) ? p.projects : [];
    const map: Record<string, string> = {};
    const problems: Record<string, string> = {};
    // The remotes of the projects here, read once.
    const here: { project: Project; key: string }[] = [];
    for (const x of this.store.projects.filter((x) => isOwnProject(x) && !x.missing && existsSync(x.path))) {
      const key = repoKey(await originOf(x.path, this.env));
      if (key) here.push({ project: x, key });
    }
    for (const m of list) {
      const id = String(m?.projectId ?? "");
      const name = String(m?.name ?? "project");
      const origin = String(m?.origin ?? "");
      if (!ID.test(id)) continue;
      const bad = origin ? cloneUrlProblem(origin) : noRemote(name);
      // A folder as a remote is a folder on the computer the move comes from, never one a server should read from its own disk:
      // only a test's stand-in server, which shares the disk, is let do it (LINER_ALLOW_LOCAL_ORIGIN=1).
      if (!bad && this.bots.server && this.env.LINER_ALLOW_LOCAL_ORIGIN !== "1" && (/^file:\/\//i.test(origin) || origin.startsWith("/"))) {
        problems[id] = `“${name}”'s remote is a folder on the other computer, which this server can't clone. Push it to a host this server can reach first.`;
        continue;
      }
      if (bad) {
        problems[id] = origin ? `“${name}”: ${bad}` : bad;
        continue;
      }
      const key = repoKey(origin);
      const found = here.find((x) => x.key === key);
      if (found) {
        map[id] = found.project.id;
        continue;
      }
      try {
        const dir = await this.clone(origin, name);
        const made = (await this.bots.a.call("project.add", { path: dir })) as Project;
        here.push({ project: made, key });
        map[id] = made.id;
      } catch (e) {
        problems[id] = `“${name}” couldn't be cloned: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    return { map, problems };
  }

  /** Clones `origin` into a folder of its own under projectsDir, with no hook and no prompt. Its path. */
  private async clone(origin: string, name: string) {
    mkdirSync(this.projectsDir, { recursive: true });
    const base = name.replace(/[^\w.-]+/g, "-").replace(/^[-.]+/, "").slice(0, 60) || "project";
    let dir = join(this.projectsDir, base);
    for (let i = 2; existsSync(dir); i++) dir = join(this.projectsDir, `${base}-${i}`);
    const env = { ...this.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: this.env.GIT_SSH_COMMAND || "ssh -o BatchMode=yes" };
    const r = await run("git", ["-c", "core.hooksPath=/dev/null", "-c", "protocol.ext.allow=never", "clone", "--", origin, dir], { env, input: "", timeout: CLONE_MS });
    if (r.code !== 0) {
      rmSync(dir, { recursive: true, force: true });
      throw new Error((r.stderr || r.stdout).trim().split("\n").filter(Boolean).pop() ?? `git clone ended with ${r.code}`);
    }
    return dir;
  }

  /* The source: freezing and the bundle. */

  /**
    move.out: freezes the bots (saved before it answers), and gives their bundle. The same move asked again gives the bundle
    again, freezing nothing twice. Refused when the plan can't go now, or when what goes together isn't what the Mac asked for.
  */
  async out(p: { moveId: string; botIds: string[]; to: { id: string; name: string } }): Promise<MoveBundle> {
    const moveId = String(p.moveId ?? "");
    if (!ID.test(moveId)) throw new Error("That isn't a move.");
    const asked = Array.isArray(p.botIds) ? p.botIds.map(String) : [];
    const frozen = this.store.bots.filter((b) => b.lives?.moveId === moveId);
    if (frozen.length) return this.bundle(moveId, frozen.map((b) => b.id));
    if (!asked.length) throw new Error("Say which bots move.");
    const plan = await this.plan({ botId: asked[0] });
    if (!plan.can) throw new Error(plan.why ?? "They can't move now.");
    if (plan.botIds.length !== asked.length || plan.botIds.some((id) => !asked.includes(id))) throw new Error("What goes with it changed since the move was planned. Look at the move again.");
    const to = { id: String(p.to?.id ?? ""), name: String(p.to?.name ?? "") || "another computer" };
    const at = this.now();
    for (const id of plan.botIds) this.store.putBot({ ...this.store.bot(id), lives: { on: to.id, name: to.name, state: "leaving", moveId, at } });
    this.store.putMove({ id: moveId, side: "out", botIds: plan.botIds, groupIds: plan.groupIds, other: to, at });
    return this.bundle(moveId, plan.botIds);
  }

  /** The bundle of bots frozen for a move, as they are now: nothing of them changes while they are frozen, so it is the same each time. */
  private async bundle(moveId: string, botIds: string[]): Promise<MoveBundle> {
    const self = this.self();
    const bots = botIds.map((id) => this.store.bot(id)).map(({ lives: _l, ...b }) => b as Bot);
    const { groupIds } = this.closure(botIds[0]);
    const groups = this.store.botGroups.filter((g) => groupIds.includes(g.id));
    const homes = this.store.projects.filter((x) => bots.some((b) => b.projectId === x.id));
    const threadIds = new Set<string>([...bots.map((b) => b.threadId), ...groups.map((g) => g.threadId)]);
    for (const t of this.store.threads) if (t.seat !== undefined && groupIds.includes(t.seat) && t.bot !== undefined && botIds.includes(t.bot)) threadIds.add(t.id);
    const threads = this.store.threads.filter((t) => threadIds.has(t.id));
    const items: Record<string, Item[]> = {};
    for (const t of threads) items[t.id] = this.store.timeline(t.id);
    const memory: Record<string, unknown> = {};
    for (const b of bots) {
      const m = rawBotMemory(this.store.home, b.id);
      if (m !== undefined) memory[b.id] = m;
    }
    // A daily time with no zone was read on this engine's clock: it goes with this engine's zone, so it stays the same time there.
    const routines = this.store.botRoutines.filter((r) => botIds.includes(r.botId)).map((r) => (r.when.kind === "daily" && !r.when.zone ? { ...r, when: { ...r.when, zone: self.zone } } : r));
    const since = this.now() - MOVE_RUNS_DAYS * DAY_MS;
    const runs = this.store.wakeRuns.filter((r) => botIds.includes(r.botId) && ((r.at ?? r.endedAt ?? r.dueAt) >= since || r.state === "waiting"));
    const asks = this.store.botAsks.filter((a) => groupIds.includes(a.groupId));
    const tasks = this.store.botTasks.filter((x) => botIds.includes(x.botId) || (x.groupId !== undefined && groupIds.includes(x.groupId)));
    const work = await this.projectsOf(botIds, groupIds);
    return { v: 1, moveId, from: self, bots, groups, homes, threads, items, memory, routines, runs, asks, tasks, work };
  }

  /* The target: taking the bundle. */

  /**
    move.adopt: takes a bundle, once for a move id (asked again, it answers what it took). Refused for a bot that is live here
    already, or one here whose ownership number is as high as the bundle's (the person took it back since); one here frozen (it
    moved away and now comes back) is replaced by the bundle's. Everything is written, the bots last and arriving, each a number
    on, and saved before it answers; they wake at move.live.

    The bundle is the other computer's word, and that computer may not be what it was: nothing in it may reach past the incoming
    bots' own records (vet). It names only ids that are new here or theirs already, their chats sit in their own homes and grant
    nothing, every schedule is checked as the person's own would be, a check (a command that runs here) comes in switched off,
    and only ended work comes along, as history.
  */
  async adopt(p: { moveId: string; bundle: MoveBundle; projects: Record<string, string>; from: { id: string; name: string } }): Promise<{ adopted: string[] }> {
    const moveId = String(p.moveId ?? "");
    const had = this.store.botMoves.find((m) => m.id === moveId && m.side === "in");
    if (had) return { adopted: had.botIds };
    const b = p.bundle;
    if (!b || b.v !== 1 || b.moveId !== moveId || !Array.isArray(b.bots) || !b.bots.length) throw new Error("That isn't a move's bundle.");
    const arrays = [b.bots, b.groups, b.homes, b.threads, b.routines, b.runs, b.asks, b.tasks] as unknown[];
    if (arrays.some((x) => !Array.isArray(x)) || !b.items || typeof b.items !== "object") throw new Error("That isn't a move's bundle.");
    const named = [...b.bots, ...b.groups, ...b.homes, ...b.threads, ...b.routines, ...b.runs, ...b.asks, ...b.tasks] as { id?: unknown }[];
    if (named.some((x) => !x || typeof x.id !== "string" || !ID.test(x.id))) throw new Error("That bundle names something in a way this engine won't take.");
    const map = p.projects && typeof p.projects === "object" ? p.projects : {};
    const from = { id: String(p.from?.id ?? ""), name: String(p.from?.name ?? b.from?.name ?? "") || "another computer" };
    const self = this.self();
    const now = this.now();
    // Every refusal before anything is written.
    const v = this.vet(b, map);
    for (const bot of b.bots) {
      const here = this.store.bots.find((x) => x.id === bot.id);
      if (here && !here.lives) throw new Error(`${here.name} lives here already, so it can't come here again.`);
      if (here && (here.epoch ?? 0) >= (bot.epoch ?? 0)) throw new Error(`The ${here.name} here is newer than the one ${String(p.from?.name ?? b.from?.name ?? "") || "the other computer"} has, so that one isn't taken.`);
      const same = this.store.bots.find((x) => x.id !== bot.id && !x.retired && x.name.toLowerCase() === bot.name.toLowerCase());
      if (same) throw new Error(`A bot here is called ${same.name} already. Rename one of them first.`);
    }
    const mapped = (id: string | undefined) => (id ? map[id] : undefined);
    for (const g of b.groups) if (!mapped(g.projectId) || !this.store.projects.some((x) => x.id === mapped(g.projectId))) throw new Error(`The project of “${g.name}” isn't ready on ${self.name} yet.`);
    for (const r of b.routines) if (r.projectId && !this.store.projects.some((x) => x.id === mapped(r.projectId))) throw new Error(`The project of “${r.title}” isn't ready on ${self.name} yet.`);
    const botIds = b.bots.map((x) => x.id);
    const groupIds = b.groups.map((x) => x.id);
    // Their homes, in this engine's own folder.
    for (const home of b.homes) {
      const bot = b.bots.find((x) => x.projectId === home.id);
      if (!bot) continue;
      const path = botHome(this.store.home, bot.id);
      mkdirSync(path, { recursive: true });
      this.store.putProject({ ...home, path, kind: "bot", git: false });
    }
    for (const bot of b.bots) if (b.memory?.[bot.id] !== undefined) putRawBotMemory(this.store.home, bot.id, b.memory[bot.id]);
    // Their chats, group chats and seats, as timelines. Nothing of the other computer's tool is resumed: the next turn opens fresh
    // with the conversation so far.
    // Only what a bot's chat is made with goes on (bots.ts, bot-groups.ts): no worktree, grant, queue, limit, remote or access of
    // the other side's, so a chat here reads its own home and nothing more, and no turn of it waits to carry on.
    for (const t of b.threads) {
      const list = Array.isArray(b.items[t.id]) ? b.items[t.id] : [];
      this.store.putTimeline(t.id, list);
      const asking = list.some((x) => x.kind === "question" && x.state === "asking");
      const keep = (k: keyof Thread) => (t[k] !== undefined ? { [k]: t[k] } : {});
      this.store.putThread({ id: t.id, projectId: t.projectId, title: String(t.title ?? ""), agent: t.agent, ...keep("effort"), ...keep("model"), status: asking ? "waiting" : t.status === "error" ? "error" : "idle", access: "read", review: false, bot: t.bot, ...keep("room"), ...keep("seat"), ...keep("botVersion"), ...keep("archived"), ...keep("pinned"), ...keep("unread"), turns: Number(t.turns) || 0, usage: t.usage ?? emptyUsage(), createdAt: Number(t.createdAt) || now, updatedAt: now } as Thread);
    }
    // A group of theirs here that isn't in the bundle went on without this computer and ended or lost them there: it ends here too,
    // so nothing of it starts again with them.
    for (const g of this.store.botGroups.filter((x) => !x.ended && !groupIds.includes(x.id) && membersOf(x).some((id) => botIds.includes(id)))) this.store.putBotGroup({ ...g, ended: now, updatedAt: now });
    for (const g of b.groups) {
      // A helper's session stayed on the other side; a started plan with a row whose work didn't come (only ended work comes) is
      // left as words in the chat, so nothing of it starts here by itself.
      const { helperThreadId: _h, plan, ...rest } = g;
      const keepPlan = plan && (!plan.started || v.planComplete(g, plan));
      this.store.putBotGroup({ ...rest, ...(keepPlan ? { plan } : {}), state: g.state === "plan" && keepPlan ? "plan" : "on", projectId: mapped(g.projectId)! });
    }
    // Their routines as the bundle has them; one here the other computer removed goes.
    for (const r of this.store.botRoutines.filter((x) => botIds.includes(x.botId) && !b.routines.some((y) => y.id === x.id))) this.store.removeRoutine(r.id);
    for (const w of this.store.botWaits.filter((x) => botIds.includes(x.botId) && x.state === "waiting")) this.bots.wakes.dropWaitOf(w.id);
    for (const r of b.routines) {
      const projectId = mapped(r.projectId);
      const next: BotRoutine = { ...r, when: v.when.get(r.id)!, ...(projectId ? { projectId } : {}), updatedAt: now };
      if (!projectId) delete next.projectId;
      // A check runs its command on this computer: the person turns it on here, having seen it (the Move pop-up lists them).
      if (next.when.kind === "check" && next.on) Object.assign(next, { on: false, stopped: { by: "move", why: CHECK_OFF, at: now } });
      // A time still to come is worked out again here (the same moment, now its zone travels with it); one that passed on the way is
      // caught up as a missed one once they wake (live). A check looks again at the first tick after that.
      if (next.on && next.nextAt !== undefined) {
        if (next.when.kind === "check") next.nextAt = Math.min(next.nextAt, now);
        else if (next.when.kind !== "once" && next.nextAt > now) next.nextAt = nextAt(next.when, now, next.nextAt) ?? next.nextAt;
      }
      this.store.putRoutine(next);
    }
    for (const r of b.runs as WakeRun[]) this.store.putRun(v.run(r, now));
    for (const a of b.asks.filter(askOver)) this.store.putBotAsk(a);
    for (const task of v.tasks) {
      const projectId = mapped(task.projectId) ?? task.projectId;
      // Its session is here only when it is that work's own session (it ran here before the bot left); else it stayed there.
      const t = task.threadId !== undefined ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
      const here = t !== undefined && t.work?.taskId === task.id && t.work.botId === task.botId;
      const { on: _o, ...rest } = task;
      this.store.putTask({ ...rest, projectId, ...(here ? {} : { on: task.on ?? from.name }) });
    }
    // The bots last, arriving, each a version on (its chats' next turns open fresh, runtime.ts botFresh) and a number on.
    for (const bot of b.bots) {
      const { lives: _l, ...rest } = bot;
      this.store.putBot({ ...rest, lives: { on: from.id, name: from.name, state: "arriving", moveId, at: now }, version: (bot.version ?? 1) + 1, epoch: (bot.epoch ?? 0) + 1, updatedAt: now } as Bot);
    }
    this.store.putMove({ id: moveId, side: "in", botIds, groupIds, other: from, at: now });
    return { adopted: botIds };
  }

  /**
    move.live: the move's last step, sent once the source marked the bots gone: the bots that arrive under it wake, their routines
    whose time passed on the way catch up, and what waits for them is given. Asked again it does nothing; refused when the person
    took them back meanwhile (disown), so the Mac never counts that move as done.
  */
  live(p: { moveId: string }) {
    const moveId = String(p.moveId ?? "");
    const arriving = this.store.bots.filter((b) => b.lives?.state === "arriving" && b.lives.moveId === moveId);
    if (!arriving.length) {
      const gone = this.store.bots.find((b) => b.lives?.state === "gone" && b.lives.moveId === moveId && this.lastIn(b.id) === moveId);
      if (gone) throw new Error(livesWords(gone));
      if (!this.store.botMoves.some((m) => m.id === moveId && m.side === "in")) throw new Error("This engine didn't take that move in.");
      return null;
    }
    const now = this.now();
    for (const b of arriving) {
      const { lives: _l, ...rest } = b;
      this.store.putBot({ ...rest, updatedAt: now } as Bot);
    }
    this.store.flush();
    this.wake(arriving.map((b) => b.id), now);
    return null;
  }

  /** Bots that live here again: their routines whose time passed while they couldn't run catch up, and what waits for them is given. */
  private wake(botIds: string[], now: number) {
    this.bots.wakes.catchUp(this.store.botRoutines.filter((r) => botIds.includes(r.botId)), now, "on the way here");
    for (const id of botIds) this.bots.deliver(id, true);
    this.bots.pump();
  }

  /**
    What adopt may take of a bundle, or a refusal in words: an id here is taken only when it is already one of the incoming bots'
    own (their frozen copies, their homes, chats, groups, routines, runs, asks and work); every chat sits in one of the bundle's
    homes and belongs to one of its bots; every schedule passes as the person's own would (bot-wakes.ts checkWhen); only ended
    work comes, in a project mapped here or none of this computer's.
  */
  private vet(b: MoveBundle, map: Record<string, string>) {
    const no = (why: string): never => {
      throw new Error(`That bundle ${why}, so nothing of it was taken.`);
    };
    const botIds = new Set(b.bots.map((x) => x.id));
    const groupIds = new Set(b.groups.map((x) => x.id));
    const homeIds = new Set(b.homes.map((x) => x.id));
    const routineIds = new Set(b.routines.map((x) => x.id));
    const ours = (botId: string | undefined) => botId !== undefined && botIds.has(botId);
    for (const id of Object.values(map)) if (!this.store.projects.some((x) => x.id === id && isOwnProject(x))) no("maps a project to one this computer doesn't have");
    for (const bot of b.bots) {
      if (!homeIds.has(bot.projectId ?? "")) no(`puts ${bot.name} outside its own home`);
      const chat = b.threads.find((t) => t.id === bot.threadId);
      if (!chat || chat.bot !== bot.id || chat.room !== undefined || chat.seat !== undefined) no(`gives ${bot.name} a chat that isn't its own`);
    }
    for (const home of b.homes) {
      const owner = b.bots.find((x) => x.projectId === home.id);
      if (!owner) no("carries a home no bot of it lives in");
      const had = this.store.projects.find((x) => x.id === home.id);
      if (had && (had.kind !== "bot" || this.store.bots.find((x) => x.id === owner!.id)?.projectId !== home.id)) no("names a project of this computer's as a bot's home");
    }
    for (const t of b.threads) {
      if (!ours(t.bot) || !homeIds.has(t.projectId)) no("carries a chat that isn't one of its bots' own");
      if ((t.room !== undefined && !groupIds.has(t.room)) || (t.seat !== undefined && !groupIds.has(t.seat))) no("carries a group chat of a group it doesn't carry");
      const had = this.store.threads.find((x) => x.id === t.id);
      if (had && (!ours(had.bot) || had.work !== undefined)) no("names a session of this computer's as a bot's chat");
    }
    for (const g of b.groups) {
      const members = membersOf(g);
      if (!members.length || members.some((id) => !ours(id)) || g.leadId !== members[0]) no(`carries “${g.name}” with a bot it doesn't carry`);
      const chat = b.threads.find((t) => t.id === g.threadId);
      if (!chat || chat.room !== g.id) no(`gives “${g.name}” a chat that isn't its own`);
      const had = this.store.botGroups.find((x) => x.id === g.id);
      if (had && !ours(had.leadId)) no("names a group of this computer's");
    }
    const when = new Map<string, BotRoutine["when"]>();
    for (const r of b.routines) {
      if (!ours(r.botId)) no(`carries “${r.title}” for a bot it doesn't carry`);
      const had = this.store.botRoutines.find((x) => x.id === r.id);
      if (had && !ours(had.botId)) no("names a routine of this computer's");
      try {
        // A time that passed on the way is a missed one, not a wrong one: only a once's time must be a time.
        when.set(r.id, checkWhen(r.when, 0));
      } catch (e) {
        no(`gives “${r.title}” a schedule this computer won't take (${e instanceof Error ? e.message : String(e)})`);
      }
    }
    for (const r of b.runs) {
      if (!ours(r.botId) || (r.routineId !== undefined && !routineIds.has(r.routineId))) no("carries a wake of a bot or routine it doesn't carry");
      const had = this.store.wakeRuns.find((x) => x.id === r.id);
      if (had && !ours(had.botId)) no("names a wake of this computer's");
    }
    for (const a of b.asks) {
      if (!groupIds.has(a.groupId)) no("carries an ask of a group it doesn't carry");
      const had = this.store.botAsks.find((x) => x.id === a.id);
      if (had && !groupIds.has(had.groupId)) no("names an ask of this computer's");
    }
    const tasks: BotTask[] = [];
    for (const task of b.tasks as BotTask[]) {
      if (!ours(task.botId) || (task.groupId !== undefined && !groupIds.has(task.groupId))) no("carries work of a bot it doesn't carry");
      const had = this.store.botTasks.find((x) => x.id === task.id);
      if (had && !ours(had.botId)) no("names work of this computer's");
      // Only ended work, as history: work in line or going would start here, in a folder of the person's. Work in a project not
      // mapped here keeps the other side's id only when it names nothing here.
      if (task.state === "line" || task.state === "working") continue;
      if (!map[task.projectId] && this.store.projects.some((x) => x.id === task.projectId)) continue;
      tasks.push(task);
    }
    // Whether every row of a started plan that would get work has its ended work along, so the plan never makes work here (bot-groups.ts makeTasks).
    const planComplete = (g: BotGroup, plan: NonNullable<BotGroup["plan"]>) =>
      plan.rows.every((r) => {
        if (r.out || !r.title || !r.brief) return true;
        if (r.who === "bot" && (!membersOf(g).includes(r.botId ?? "") || !botIds.has(r.botId ?? ""))) return true;
        if (r.who === "helper" && !g.helper) return true;
        const key = `g-${plan.id}-${rowKey(r)}`;
        return tasks.some((x) => x.groupId === g.id && (x.key === key || (r.who === "bot" && x.key === `g-${plan.id}-lead` && x.botId === r.botId)));
      });
    // A wake that hadn't ended comes as skipped, unless it waits for the plan's reset of one of the routines that came along.
    const run = (r: WakeRun, at: number): WakeRun => (r.state === "due" || r.state === "running" || (r.state === "waiting" && (r.waitId !== undefined || r.routineId === undefined)) ? { ...r, state: "skipped", note: "Moved before it ran.", endedAt: r.endedAt ?? at } : r);
    return { when, tasks, planComplete, run };
  }

  /* After the move. */

  /** move.gone: the other side holds them: the frozen records here are marked gone, and their waits end (their command wakes nothing). */
  gone(p: { moveId: string }) {
    const moveId = String(p.moveId ?? "");
    for (const b of this.store.bots.filter((x) => x.lives?.moveId === moveId && x.lives.state !== "arriving")) {
      if (b.lives!.state !== "gone") this.store.putBot({ ...b, lives: { ...b.lives!, state: "gone" } });
      for (const w of this.store.botWaits.filter((x) => x.botId === b.id && x.state === "waiting")) this.bots.wakes.dropWaitOf(w.id);
    }
    this.store.flush();
    return null;
  }

  /**
    move.holds: whether this engine holds the bots of a move live (it took them in under that move, and they haven't moved on
    since), else whether it holds them frozen for it, and how.
  */
  holds(p: { moveId: string }): { holds: boolean; state?: "leaving" | "arriving" | "gone" } {
    const moveId = String(p.moveId ?? "");
    const held = this.store.bots.filter((b) => !b.retired && (!b.lives || (b.lives.state === "arriving" && b.lives.moveId === moveId)) && this.lastIn(b.id) === moveId);
    // Arriving counts as holding them: Keep it here must not wake the source beside a copy the next step would wake.
    if (held.length) return held.some((b) => b.lives) ? { holds: true, state: "arriving" } : { holds: true };
    const frozen = this.store.bots.find((b) => b.lives?.moveId === moveId);
    return frozen ? { holds: false, state: frozen.lives!.state } : { holds: false };
  }

  /** The move a bot was last taken in under here, if any. */
  private lastIn(botId: string) {
    return this.store.botMoves.findLast((m) => m.side === "in" && m.botIds.includes(botId))?.id;
  }

  /** move.keep: the bots frozen for a move that never reached the other side live here again. Refused once they are gone. */
  keep(p: { moveId: string }) {
    const moveId = String(p.moveId ?? "");
    const frozen = this.store.bots.filter((b) => b.lives?.moveId === moveId && b.lives.state !== "arriving");
    const gone = frozen.find((b) => b.lives!.state === "gone");
    if (gone) throw new Error(`${livesWords(gone)} Move it back instead.`);
    for (const b of frozen) {
      const { lives: _l, ...rest } = b;
      this.store.putBot({ ...rest, updatedAt: this.now() } as Bot);
    }
    this.store.flush();
    for (const b of frozen) this.bots.deliver(b.id, true);
    this.bots.pump();
    return null;
  }

  /**
    move.disown: the person took the bots of a move back to the other computer without this engine (servers.takeBack): the ones
    taken in here under it, live or still arriving, are frozen for good as gone there, and a turn of theirs going now stops; the
    ones this engine froze as the move's source stay frozen for good too, so a later keep can't wake them beside the other copy.
  */
  disown(p: { moveId: string; to: { id: string; name: string } }) {
    const moveId = String(p.moveId ?? "");
    const to = { id: String(p.to?.id ?? ""), name: String(p.to?.name ?? "") || "another computer" };
    const at = this.now();
    for (const b of this.store.bots.filter((x) => !x.retired && (!x.lives || (x.lives.state === "arriving" && x.lives.moveId === moveId)) && this.lastIn(x.id) === moveId)) {
      this.store.putBot({ ...b, lives: { on: to.id, name: to.name, state: "gone", moveId, at } });
      for (const id of [b.threadId, ...this.bots.groups.chatsOf(b.id)]) if (this.runtime.isRunning(id)) this.runtime.stop(id, "other");
    }
    for (const b of this.store.bots.filter((x) => x.lives?.moveId === moveId && x.lives.state === "leaving")) this.store.putBot({ ...b, lives: { ...b.lives!, state: "gone" } });
    this.store.flush();
    return null;
  }

  /**
    Take it back anyway, on the Mac (servers.takeBack): the bots of a stuck move live here again without the other computer, each
    with an ownership number above both copies (its own, and the one the other side took in with), so whatever that side still
    holds is refused here from now on. A move out of here unfreezes what it froze, even once marked gone; a move in takes the kept
    bundle in if it isn't in yet, and wakes it.
  */
  async reclaim(p: { moveId: string; bundle?: MoveBundle; projects: Record<string, string>; from: { id: string; name: string } }): Promise<{ reclaimed: string[] }> {
    const moveId = String(p.moveId ?? "");
    const sent = new Map((p.bundle?.bots ?? []).map((b) => [b.id, b.epoch ?? 0]));
    const above = (b: Bot) => Math.max(b.epoch ?? 0, (sent.get(b.id) ?? b.epoch ?? 0) + 1) + 1;
    const now = this.now();
    let back: Bot[];
    if (this.store.botMoves.some((m) => m.id === moveId && m.side === "out")) {
      back = this.store.bots.filter((b) => b.lives?.moveId === moveId && b.lives.state !== "arriving");
      if (!back.length) throw new Error("None of that move's bots are held here.");
      for (const b of back) {
        const { lives: _l, ...rest } = b;
        this.store.putBot({ ...rest, epoch: above(b), updatedAt: now } as Bot);
      }
    } else {
      if (!p.bundle) throw new Error("There is nothing here to take back yet.");
      await this.adopt({ moveId, bundle: p.bundle, projects: p.projects, from: p.from });
      back = this.store.bots.filter((b) => b.lives?.state === "arriving" && b.lives.moveId === moveId);
      for (const b of back) {
        const { lives: _l, ...rest } = b;
        this.store.putBot({ ...rest, epoch: above(b), updatedAt: now } as Bot);
      }
    }
    this.store.flush();
    this.wake(back.map((b) => b.id), now);
    return { reclaimed: back.map((b) => b.id) };
  }
}
