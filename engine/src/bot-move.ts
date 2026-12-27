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

  A bot takes the plans of its own chat along (BotPlan) only when they need no bot that stays; one that waits for Start with another
  bot in it, one with work not ended, and a message between bots not over keep it here, and the plan says what must end first.

  What doesn't go: work sessions (their tasks go as history, read "on <source>"), the CLI's own conversation (the first turn on the
  other side opens fresh with the conversation so far, as a changed job does), and waits (their command is a script on the source).
*/
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Bot, BotAsk, BotGroup, BotPlan, BotRoutine, BotTask, Item, MoveBundle, MoveParts, MovePlan, MoveProject, Project, ProviderInfo, Thread, WakeRun } from "../../contracts/src/index.ts";
import { emptyUsage, ENDPOINT_TOOL, GROUP_BOTS_MAX, isEndpoint, isOwnProject, membersOf, MOVE_BUNDLE_MAX, MOVE_RUNS_DAYS, planWord, rowKey, SERVER_PROJECTS, splitModel, toolWord } from "../../contracts/src/index.ts";
import { GO_KEY } from "../../contracts/src/computers.ts";
import { botDir, botHome, putRawBotMemory, rawBotMemory } from "./bot-memory.ts";
import { checkWhen, engineZone, nextAt } from "./bot-wakes.ts";
import { BotMain } from "./bot-main.ts";
import { livesWords } from "./bot-words.ts";
import { Apps } from "./apps-composio/service.ts";
import type { Bots, BotsRuntime } from "./bots.ts";
import { run } from "./exec.ts";
import { cloneUrlProblem, defaultBranchOf, originOf, repoKey } from "./land.ts";
import { onThisComputer } from "./offline.ts";
import type { Store } from "./store.ts";

const DAY_MS = 24 * 3_600_000;
/** How long a clone may take before it is given up. */
export const CLONE_MS = 10 * 60_000;
/** Ids that come in a bundle name files here (a timeline's log, a bot's folder): only these characters. */
const ID = /^[\w-]{1,80}$/;
/** Cards that carry customers' words from Telegram (telegram.ts), whose chats stay on the computer they came to: left out of a bundle and never taken from one. */
const CUSTOMERS = new Set<Item["kind"]>(["customerask", "customersdone"]);
const askOver = (a: BotAsk) => a.state === "answered" || a.state === "dropped";

/** Why a check routine that moved here is off: its command would run on this computer, which the person hasn't said yes to here. */
export const CHECK_OFF = "It moved here. Turn it on to let its command run on this computer.";
/** Why nothing moves while Pause all is on. */
const PAUSED = "All bots are paused. Resume them first, then move.";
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
  /** Whether a server is in this Mac's list (servers.ts): a bot that went to one that no longer is may come back from the server that has it now. */
  listed: (serverId: string) => boolean = () => true;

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
    new is found. Past GROUP_BOTS_MAX bots it stops: the plan says so. With groups off a bot goes alone: its groups stay here as
    they are, and are there for it when it comes back.
  */
  private closure(botId: string) {
    const botIds = [botId];
    const groupIds: string[] = [];
    if (!this.bots.groupsOn) return { botIds, groupIds };
    for (let i = 0; i < botIds.length && botIds.length <= GROUP_BOTS_MAX; i++) {
      for (const g of this.store.botGroups.filter((x) => !x.ended && membersOf(x).includes(botIds[i]))) {
        if (!groupIds.includes(g.id)) groupIds.push(g.id);
        for (const id of membersOf(g)) if (!botIds.includes(id)) botIds.push(id);
      }
    }
    return { botIds, groupIds };
  }

  /**
    The plans of the bots' own chats that go along: each needs no bot that stays (its own row, the other moving bots' and the
    helper's), and either waits for Start or has all its work ended. One the person put off (Not now) stays behind as words.
  */
  private plansAlong(botIds: string[]): BotPlan[] {
    return this.store.botPlans.filter((p) => botIds.includes(p.botId) && (p.state === "asking" || (p.state === "started" && p.ended !== undefined)) && p.rows.every((r) => r.who === "helper" || botIds.includes(r.botId ?? "")));
  }
  /** Why what a bot does with others keeps it here now, or undefined: a chat stopped, messages not over, a plan going or waiting for Start with a bot that stays. */
  private teamRefusal(bots: Bot[]): string | undefined {
    const botIds = bots.map((b) => b.id);
    const name = (id: string | undefined) => this.store.bots.find((b) => b.id === id)?.name ?? "a bot";
    for (const b of bots) {
      if (this.bots.asks.held(b.id)) return `What ${b.name}'s chat started is stopped. Press Go on there first, then move it.`;
      const going = this.store.botTasks.find((x) => x.planIn === b.id && (x.state === "line" || x.state === "working"));
      if (going) return `${b.name}'s plan isn't done: “${going.title}” is ${going.state === "line" ? "waiting in line" : "working"}. Wait for it to end, or stop it, then move.`;
      const plan = this.store.botPlans.find((p) => p.botId === b.id && p.state === "asking");
      const stay = plan ? [...new Set(plan.rows.flatMap((r) => (r.who === "bot" && !botIds.includes(r.botId ?? "") ? [name(r.botId)] : [])))] : [];
      if (stay.length) return `${b.name}'s plan waits for your Start, and ${stay.join(" and ")} ${stay.length > 1 ? "stay" : "stays"} here. Start it or press Not now, then move.`;
    }
    const ask = this.store.botAsks.find((a) => a.groupId === undefined && (!askOver(a) ? [a.from, a.to, a.origin] : a.hearing || !a.heard ? [a.from] : []).some((id) => id !== undefined && botIds.includes(id)));
    if (ask) return askOver(ask) ? `${name(ask.from)} hasn't read ${name(ask.to)}'s answer yet. Let it read that, then move.` : `${name(ask.from)} and ${name(ask.to)} are still talking. Wait for the answer, or stop them, then move.`;
    return undefined;
  }

  /**
    The real projects the bots and their groups work from: each group's, and each routine's. Each needs a remote. And the ones the
    person ticked for a bot (Bot.folders), only so that its list finds them on the other side (MoveProject.ticked).
  */
  private async projectsOf(botIds: string[], groupIds: string[]): Promise<MoveProject[]> {
    const ids = new Set<string>();
    for (const g of this.store.botGroups.filter((x) => groupIds.includes(x.id))) ids.add(g.projectId);
    for (const r of this.store.botRoutines.filter((x) => botIds.includes(x.botId) && x.projectId)) ids.add(r.projectId!);
    const ticked = this.store.bots.filter((b) => botIds.includes(b.id)).flatMap((b) => b.folders ?? []).filter((id) => !ids.has(id));
    for (const p of this.plansAlong(botIds)) if (p.state === "asking") ids.add(p.projectId);
    const out: MoveProject[] = [];
    for (const id of [...ids, ...new Set(ticked)]) {
      const p = this.store.projects.find((x) => x.id === id);
      if (!p) continue;
      const origin = existsSync(p.path) ? await originOf(p.path, this.env) : "";
      const branch = origin ? ((await defaultBranchOf(p.path, this.env)) ?? ((await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: p.path, env: this.env })).stdout.trim() || undefined)) : undefined;
      out.push({ projectId: p.id, name: p.name, ...(origin ? { origin } : {}), ...(branch && branch !== "HEAD" ? { branch } : {}), ...(!ids.has(id) ? { ticked: true as const } : !origin || cloneUrlProblem(origin) ? { problem: noRemote(p.name) } : {}) });
    }
    return out;
  }

  /** One bot whole, for the review of Import bots on the computer it would come to. */
  private parts(b: Bot): MoveParts {
    return {
      id: b.id,
      agent: b.agent,
      job: b.job,
      limit: b.limit,
      ...(b.talk ? { talk: b.talk } : {}),
      ...(b.quick?.length ? { quick: b.quick } : {}),
      skills: this.bots.kit.skills({ id: b.id }).map((s) => ({ name: s.name, when: s.when, text: s.text })),
      memory: this.bots.memory({ id: b.id }).lines.map((l) => l.text),
      routines: this.store.botRoutines.filter((r) => r.botId === b.id).map((r) => ({ title: r.title, what: r.what, when: r.when, on: r.on })),
      files: this.bots.kit.files({ id: b.id }).map((f) => ({ name: f.name, size: f.size })),
    };
  }

  /** move.plan: what moving `botId` takes, and whether it can go now (`why` when it can't), for bots living here; with `parts`, each bot whole. `server`: it goes to a server of the person's. */
  async plan(p: { botId: string; parts?: true; server?: true }): Promise<MovePlan> {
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
    const why = (p.server === true ? this.noTool(bots) : undefined) ?? this.refusal(bots, groups, projects);
    const stays = this.stays(bots);
    return { botIds, groupIds, bots: bots.map((b) => ({ id: b.id, name: b.name, face: b.face })), groups: groups.map((g) => ({ id: g.id, name: g.name })), projects, waits, routines, checks, sessions, ...(botIds.some((id) => this.bots.kit.has(id)) ? { kit: true as const } : {}), ...(stays ? { stays } : {}), ...(p.parts === true ? { parts: bots.map((b) => this.parts(b)) } : {}), can: !why, ...(why ? { why } : {}) };
  }

  /** What these bots use that a move leaves on this computer, by name (bundle says why): the Telegram bots they answer customers through, their apps, and the add-ons their work gets. */
  private stays(bots: Bot[]): MovePlan["stays"] {
    const telegram = bots.filter((b) => b.telegram).map((b) => b.name);
    // Not one that is only a name here, from another computer it lived on before.
    const apps = [...new Set(bots.flatMap((b) => (this.bots.apps.packed(b.id) ?? []).filter((a) => !b.appsHad?.some((h) => h.slug === a.slug)).map((a) => a.name)))];
    const addons = this.runtime.addons;
    // The ones with tools to give, as the bot's own settings list them, but for those switched off for it.
    const on = (addons && !addons.off ? addons.list() : []).filter((a) => a.enabled && !a.removed && (a.kind === "connection" ? !a.dsh || Boolean(a.dsh.tools?.length) : Boolean(a.panel?.dsh?.host && a.panel.dsh.tools?.length)));
    const connections = on.filter((a) => bots.some((b) => !b.connectionsOff?.includes(a.id))).map((a) => a.name);
    return telegram.length || apps.length || connections.length ? { ...(telegram.length ? { telegram } : {}), ...(apps.length ? { apps } : {}), ...(connections.length ? { connections } : {}) } : undefined;
  }

  /** move's other half asks this of the Mac's own bots (servers.ts LocalMove): the model each thinks with, and the others it may go on with: its backup, and the ones its work is given. */
  uses(p: { ids: string[] }): { id: string; agent: string; also: string[] }[] {
    return this.store.bots.filter((b) => p.ids.includes(b.id)).map((b) => ({ id: b.id, agent: b.agent, also: [b.onBackup?.model, b.backup, b.work?.agent, b.strong?.agent].filter((x): x is string => Boolean(x) && x !== "none") }));
  }

  /**
    A server has Claude Code and Codex, signed in there by the person, and whichever of their API endpoints and OpenCode Go this Mac lets it
    use. Antigravity CLI, OpenCode's other models and any second account of a tool are set up on this computer alone, so a bot that thinks with
    one could say nothing there. Whether the server has its tool, or can be given its key, is asked of the server (servers.ts planMove).
  */
  private noTool(bots: Bot[]): string | undefined {
    const on = (x: Bot) => splitModel(x.agent.replace(/^@/, "")).provider;
    const second = bots.find((x) => x.agent.startsWith("@") && on(x).includes(".") && !isEndpoint(on(x)) && !/^@opencode\b/.test(x.agent));
    if (second) {
      const account = this.store.settings.accounts?.find((a) => `${a.provider}.${a.id}` === on(second))?.label;
      return `${second.name} thinks with ${account ? `your ${account} account` : "a second account of yours"}, which is only on this Mac. Give it a model of Claude Code or Codex without an account's name first, then move it.`;
    }
    const endpoint = (x: Bot) => this.store.settings.endpoints?.find((e) => `${ENDPOINT_TOOL[e.protocol]}.${e.id}` === on(x));
    const mine = (x: Bot) => endpoint(x) !== undefined;
    // A model of this computer's own (LM Studio, Ollama): there, its address is that computer's, where nothing answers, or something else does.
    const here = bots.find((x) => onThisComputer(endpoint(x)?.url));
    if (here) return `${here.name} thinks with ${endpoint(here)!.label}, which runs on this Mac itself, where a server can't reach it. Give it another model first, then move it.`;
    const go = (x: Bot) => on(x) === "opencode" && splitModel(x.agent.replace(/^@/, "")).model.startsWith(`${GO_KEY}/`);
    const b = bots.find((x) => (/^@(?:opencode|antigravity)\b/.test(x.agent) || isEndpoint(on(x))) && !go(x) && !mine(x));
    return b && `${b.name} thinks with ${toolWord(b, this.store.settings.endpoints?.map((e) => ({ id: `${ENDPOINT_TOOL[e.protocol]}.${e.id}`, label: e.label })) as ProviderInfo[] | undefined)}, and a server has only Claude Code, Codex, OpenCode Go and the API endpoints in Settings. Give it a model of one of those first, then move it.`;
  }

  /** Why the bots can't move now, or undefined: each reason the ruling names, in the person's words. */
  private refusal(bots: Bot[], groups: BotGroup[], projects: MoveProject[]): string | undefined {
    if (bots.length > GROUP_BOTS_MAX) return `${bots[0].name}'s groups hold more than ${GROUP_BOTS_MAX} bots together, more than one move can take. Take a bot out of a group first.`;
    // Refused at the freeze anyway (out): said before the person presses.
    if (this.bots.pause.on) return PAUSED;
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
      const out = threads.find((t) => t.status === "limited" || t.limit);
      if (out) return `${b.name}'s chat waits for its ${planWord(out.agent) ? "plan to reset" : "model's limit to pass"}. Move it once that has passed.`;
      if (threads.some((t) => t.queue?.length)) return `${b.name}'s chat has messages waiting to go. Let them go or take them out, then move it.`;
    }
    const sending = bots.find((b) => this.bots.apps.busy(b.id));
    if (sending) return `Something ${sending.name} does in one of your apps is on its way. Wait a moment, then move it.`;
    // The bundle goes in one call, whose body the other engine takes up to its limit.
    let size = 0;
    for (const t of this.store.threads.filter((x) => x.bot !== undefined && botIds.includes(x.bot) && (x.room === undefined || groupIds.includes(x.room)) && (x.seat === undefined || groupIds.includes(x.seat)))) size += Buffer.byteLength(JSON.stringify(this.store.timeline(t.id)));
    for (const id of botIds) size += Buffer.byteLength(JSON.stringify(rawBotMemory(this.store.home, id) ?? null));
    const files = botIds.reduce((n, id) => n + this.bots.kit.packedSize(id), 0);
    if (size <= this.bundleMax && size + files > this.bundleMax) return `Their files are too big to move in one go with their chats (at most ${Math.floor(this.bundleMax / 1_000_000)} MB). Remove some on the bot's page, then move.`;
    if (size > this.bundleMax) return `Their chats are too long to move in one go (about ${Math.ceil(size / 1_000_000)} MB, at most ${Math.floor(this.bundleMax / 1_000_000)} MB). Delete or archive older chats of theirs, then move.`;
    const task = this.store.botTasks.find((x) => (x.state === "line" || x.state === "working") && (this.bots.groupsOn || !x.groupId) && (botIds.includes(x.botId) || (x.groupId !== undefined && groupIds.includes(x.groupId))));
    if (task) return `“${task.title}” is ${task.state === "line" ? "waiting in line" : "working"}. Wait for it to end, or stop it, then move.`;
    const held = groups.find((g) => g.state === "held");
    if (held) return `“${held.name}” is stopped with work in it. Go on or end the group first.`;
    const team = this.teamRefusal(bots);
    if (team) return team;
    const ask = this.store.botAsks.find((a) => a.groupId !== undefined && groupIds.includes(a.groupId) && (!askOver(a) || a.hearing));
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
      // Only ticked for a bot: its own folder here if there is one, never a clone or a reason not to move.
      if (m?.ticked === true) {
        const mine = origin && here.find((x) => x.key === repoKey(origin));
        if (mine) map[id] = mine.project.id;
        continue;
      }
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
    // What Pause all cut and holds is this engine's to carry on (bot-pause.ts): moved now, it would stay held for good.
    if (this.bots.pause.on) throw new Error(PAUSED);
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
    // Hidden and pinned are this computer's own list's (bot-folders.ts): neither goes along.
    // Its customers on Telegram stay with this computer: the token, who the owner is and their chats. It offers to connect again there,
    // and goes on with them when it comes back (adopt).
    // So does the account that opens its apps: which ones it may use goes along by name.
    const bots = botIds.map((id) => this.store.bot(id)).map(({ lives: _l, hidden: _h, telegram, customersWait: _w, customersWriting: _g, customersOpen: _o, customersLate: _t, customersAt: _c, appAsk: _p, appsHad: _i, ...b }) => ({ ...b, ...(telegram ? { telegramAsk: true as const } : {}), ...((apps) => (apps ? { appsHad: apps } : {}))(this.bots.apps.packed(b.id)) }) as Bot);
    const { groupIds } = this.closure(botIds[0]);
    const groups = this.store.botGroups.filter((g) => groupIds.includes(g.id));
    const homes = this.store.projects.filter((x) => bots.some((b) => b.projectId === x.id));
    const threadIds = new Set<string>([...bots.map((b) => b.threadId), ...groups.map((g) => g.threadId)]);
    for (const t of this.store.threads) if (t.seat !== undefined && groupIds.includes(t.seat) && t.bot !== undefined && botIds.includes(t.bot)) threadIds.add(t.id);
    const threads = this.store.threads.filter((t) => threadIds.has(t.id)).map(({ pinned: _p, ...t }) => t as Thread);
    const items: Record<string, Item[]> = {};
    for (const t of threads) items[t.id] = this.store.timeline(t.id).filter((x) => !CUSTOMERS.has(x.kind)).map(Apps.movable).map(BotMain.movable);
    const memory: Record<string, unknown> = {};
    for (const b of bots) {
      const m = rawBotMemory(this.store.home, b.id);
      if (m !== undefined) memory[b.id] = m;
    }
    // A daily time with no zone was read on this engine's clock: it goes with this engine's zone, so it stays the same time there.
    const routines = this.store.botRoutines.filter((r) => botIds.includes(r.botId)).map((r) => (r.when.kind === "daily" && !r.when.zone ? { ...r, when: { ...r.when, zone: self.zone } } : r));
    const since = this.now() - MOVE_RUNS_DAYS * DAY_MS;
    const runs = this.store.wakeRuns.filter((r) => botIds.includes(r.botId) && ((r.at ?? r.endedAt ?? r.dueAt) >= since || r.state === "waiting"));
    const asks = this.store.botAsks.filter((a) => a.groupId !== undefined && groupIds.includes(a.groupId));
    // Work of a group that stays here (it ended, or groups are off) stays with it: the other side has no such group and refuses it.
    const tasks = this.store.botTasks.filter((x) => (x.groupId === undefined ? botIds.includes(x.botId) : groupIds.includes(x.groupId)));
    const work = await this.projectsOf(botIds, groupIds);
    const kit: Record<string, unknown> = {};
    for (const b of bots) {
      const k = this.bots.kit.packed(b.id);
      if (k !== undefined) kit[b.id] = k;
    }
    return { v: 1, moveId, from: self, bots, groups, homes, threads, items, memory, kit, routines, runs, asks, tasks, work, plans: this.plansAlong(botIds) };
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
      // It comes back from the computer it went to, and from no other that says it has it.
      if (here?.lives?.state === "gone" && here.lives.on !== from.id && this.listed(here.lives.on)) throw new Error(`${here.name} lives on ${here.lives.name}, not on ${from.name}, so it isn't taken from there.`);
      // One still arriving from there under another move never woke, and that move was undone: whatever its owner has now is as new.
      const undone = here?.lives?.state === "arriving" && here.lives.on === from.id;
      if (here && !undone && (here.epoch ?? 0) >= (bot.epoch ?? 0)) throw new Error(`The ${here.name} here is newer than the one ${String(p.from?.name ?? b.from?.name ?? "") || "the other computer"} has, so that one isn't taken.`);
      const same = this.store.bots.find((x) => x.id !== bot.id && !x.retired && x.name.toLowerCase() === bot.name.toLowerCase());
      if (same) throw new Error(`A bot here is called ${same.name} already. Rename one of them first.`);
    }
    const mapped = (id: string | undefined) => (id ? map[id] : undefined);
    for (const g of b.groups) if (!mapped(g.projectId) || !this.store.projects.some((x) => x.id === mapped(g.projectId))) throw new Error(`The project of “${g.name}” isn't ready on ${self.name} yet.`);
    for (const r of b.routines) if (r.projectId && !this.store.projects.some((x) => x.id === mapped(r.projectId))) throw new Error(`The project of “${r.title}” isn't ready on ${self.name} yet.`);
    const botIds = b.bots.map((x) => x.id);
    const groupIds = b.groups.map((x) => x.id);
    // What they bring goes on this disk before anything here says they came: with no room for it the move ends here, and they stay whole
    // where they are. Its skills and files are each checked as its page would check them here. A bundle that says nothing of them comes
    // from an engine too old to have taken them: the ones its frozen copy still holds here stay. What did fit goes again when the rest
    // doesn't: nobody would know it is here, in the room there is so little of.
    const fresh = botIds.map((id) => botDir(this.store.home, id)).filter((dir) => !existsSync(dir));
    try {
      if (b.kit !== undefined) for (const bot of b.bots) this.bots.kit.unpack(bot.id, b.kit[bot.id]);
      for (const bot of b.bots) if (b.memory?.[bot.id] !== undefined) putRawBotMemory(this.store.home, bot.id, b.memory[bot.id]);
    } catch (e) {
      for (const dir of fresh) rmSync(dir, { recursive: true, force: true });
      const { code } = e as NodeJS.ErrnoException;
      const one = b.bots.length === 1;
      throw code === "ENOSPC" || code === "EDQUOT" ? new Error(`There isn't enough room on ${self.name} for the files of ${b.bots.map((x) => x.name).join(", ")}, so ${one ? "it stays" : "they stay"} on ${from.name}.`) : e;
    }
    // Their homes, in this engine's own folder.
    for (const home of b.homes) {
      const bot = b.bots.find((x) => x.projectId === home.id);
      if (!bot) continue;
      const path = botHome(this.store.home, bot.id);
      mkdirSync(path, { recursive: true });
      this.store.putProject({ ...home, path, kind: "bot", git: false });
    }
    // Their chats, group chats and seats, as timelines. Nothing of the other computer's tool is resumed: the next turn opens fresh
    // with the conversation so far.
    // Only what a bot's chat is made with goes on (bots.ts, bot-groups.ts): no worktree, grant, queue, limit, remote or access of
    // the other side's, so a chat here reads its own home and nothing more, and no turn of it waits to carry on.
    for (const t of b.threads) {
      const list = (Array.isArray(b.items[t.id]) ? b.items[t.id] : []).filter((x) => !CUSTOMERS.has(x?.kind)).map((x) => (x ? BotMain.movable(Apps.movable(x)) : x));
      this.store.putTimeline(t.id, list);
      const asking = list.some((x) => x.kind === "question" && x.state === "asking");
      const keep = (k: keyof Thread) => (t[k] !== undefined ? { [k]: t[k] } : {});
      this.store.putThread({ id: t.id, projectId: t.projectId, title: String(t.title ?? ""), agent: t.agent, ...keep("effort"), ...keep("model"), status: asking ? "waiting" : t.status === "error" ? "error" : "idle", access: "read", review: false, bot: t.bot, ...keep("room"), ...keep("seat"), ...keep("botVersion"), ...keep("freshAfter"), ...keep("archived"), ...(this.store.threads.find((x) => x.id === t.id)?.pinned ? { pinned: true } : {}), ...keep("unread"), turns: Number(t.turns) || 0, usage: t.usage ?? emptyUsage(), createdAt: Number(t.createdAt) || now, updatedAt: now } as Thread);
    }
    // A group of theirs here that isn't in the bundle went on without this computer and ended or lost them there: it ends here too,
    // so nothing of it starts again with them. One that never left (its bot went while groups were off) is as it was.
    for (const g of this.store.botGroups.filter((x) => !x.ended && !groupIds.includes(x.id) && this.wentAlong(x, botIds))) this.store.putBotGroup({ ...g, ended: now, updatedAt: now });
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
    // Their own chats' plans; one here that didn't come along can't start any more, as its bot went on without it. The count starts anew.
    for (const p of this.store.botPlans.filter((x) => botIds.includes(x.botId) && (x.state === "asking" || x.state === "later") && !v.plans.some((y) => y.id === x.id))) this.store.putPlan({ ...p, state: "replaced", updatedAt: now });
    for (const p of v.plans) this.store.putPlan({ ...p, projectId: mapped(p.projectId) ?? p.projectId, updatedAt: now });
    for (const id of botIds) if (this.store.botTalks.some((x) => x.botId === id)) this.store.putTalk({ botId: id, between: 0 });
    for (const task of v.tasks) {
      const projectId = mapped(task.projectId) ?? task.projectId;
      // Its session is here only when it is that work's own session (it ran here before the bot left); else it stayed there.
      const t = task.threadId !== undefined ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
      const here = t !== undefined && t.work?.taskId === task.id && t.work.botId === task.botId;
      const { on: _o, planIn, askId: _a, ...rest } = task;
      // Work of a plan whose lead stayed behind is only its doer's history there; back here, it is that plan's again.
      const lead = this.store.botTasks.find((x) => x.id === task.id)?.planIn ?? (planIn !== undefined && botIds.includes(planIn) ? planIn : undefined);
      this.store.putTask({ ...rest, ...(lead ? { planIn: lead } : {}), projectId, ...(here ? {} : { on: task.on ?? from.name }) });
    }
    const was = Object.fromEntries(botIds.flatMap((id) => ((h) => (h ? [[id, h.lives?.state === "arriving" ? 0 : (h.epoch ?? 0)]] : []))(this.store.bots.find((x) => x.id === id && !x.retired))));
    // The bots last, arriving, each a version on (its chats' next turns open fresh, runtime.ts botFresh) and a number on.
    for (const bot of b.bots) {
      const { lives: _l, hidden: _h, telegram: _t, customersWait: _w, customersWriting: _g, customersOpen: _o, customersLate: _e, customersAt: _c, appAsk: _p, appsHad, ...rest } = bot;
      const was = this.store.bots.find((x) => x.id === bot.id);
      const hidden = was?.hidden;
      const folders = this.foldersHere(bot.folders, was, map);
      // The apps it could use there are only names here: who may use one on this computer is what the person said on it.
      const had = this.bots.apps.arrived(bot.id, appsHad);
      // It answered customers on Telegram from this computer before it left: that connection goes on, by this computer's own record and
      // never the bundle's word. In this same save: a record without it, even for a moment, lets the token go (telegram.ts follow).
      const telegram = was && !was.retired ? was.telegram : undefined;
      if (telegram) delete rest.telegramAsk;
      this.store.putBot({ ...rest, folders, ...(telegram ? { telegram } : {}), ...(had ? { appsHad: had } : {}), ...(hidden ? { hidden } : {}), lives: { on: from.id, name: from.name, state: "arriving", moveId, at: now }, version: (bot.version ?? 1) + 1, epoch: (bot.epoch ?? 0) + 1, updatedAt: now } as Bot);
    }
    // One main bot here: the one that comes is main only while there is none. What was kept here of its cards about apps is over.
    for (const id of botIds) (this.bots.main.arrived(id), this.bots.apps.forget(id));
    this.store.putMove({ id: moveId, side: "in", botIds, groupIds, other: from, at: now, ...(Object.keys(was).length ? { was } : {}) });
    return { adopted: botIds };
  }

  /**
    The projects a bot that comes may work in, by their ids here: those with a folder here (move.prepare's map) take its id, and the
    rest keep the id they had, for the way back to the computer that knows them. An id nobody mapped that is a project of this
    computer's counts only if the person ticked it here before the bot left (`was`, its frozen copy), and a list the person made here
    isn't dropped: the other computer's word never lets a bot into more of theirs.
  */
  private foldersHere(folders: string[] | undefined, was: Bot | undefined, map: Record<string, string>): string[] | undefined {
    if (!folders) return was?.folders;
    const mine = (id: string) => this.store.projects.some((x) => x.id === id && isOwnProject(x));
    const kept = folders.map(String).flatMap((id) => (map[id] ? [map[id]] : !mine(id) || !was?.folders || was.folders.includes(id) ? [id] : []));
    return [...new Set(kept)];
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
      if (a.groupId === undefined || !groupIds.has(a.groupId)) no("carries an ask of a group it doesn't carry");
      const had = this.store.botAsks.find((x) => x.id === a.id);
      if (had && (had.groupId === undefined || !groupIds.has(had.groupId))) no("names an ask of this computer's");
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
    // Their own chats' plans, kept to what a plan is: rows of the bundle's bots or the helper only, one that waits only in a project
    // mapped here, and a started one only with all its work ended, so none makes work here.
    const plans = (Array.isArray(b.plans) ? b.plans : []).flatMap((p): BotPlan[] => {
      if (!p || typeof p.id !== "string" || !ID.test(p.id) || !ours(p.botId) || !Array.isArray(p.rows)) return no("carries a plan of a bot it doesn't carry");
      const had = this.store.botPlans.find((x) => x.id === p.id);
      if (had && !ours(had.botId)) no("names a plan of this computer's");
      if (p.rows.some((r) => !r || typeof r.title !== "string" || typeof r.brief !== "string" || (r.who !== "helper" && !(r.who === "bot" && ours(r.botId))))) no("carries a plan with a bot it doesn't carry");
      const rows = p.rows.map((r) => ({ who: r.who, ...(r.who === "bot" ? { botId: r.botId } : {}), title: r.title, brief: r.brief, ...(typeof r.after === "string" ? { after: r.after } : {}), ...(r.out ? { out: true as const } : {}), ...(typeof r.outWith === "string" ? { outWith: r.outWith } : {}) }));
      const at = Number(p.at) || 0;
      const plan = { id: p.id, botId: p.botId, projectId: String(p.projectId ?? ""), rows, at, updatedAt: at };
      if (p.state === "asking") return map[plan.projectId] ? [{ ...plan, state: "asking" }] : [];
      return p.state === "started" && p.ended !== undefined ? [{ ...plan, state: "started", started: Number(p.started) || at, ended: Number(p.ended) || at, told: Number(p.told) || at, heard: true, ...(p.inFolder ? { inFolder: true as const } : {}) }] : [];
    });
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
    return { when, tasks, planComplete, run, plans };
  }

  /* After the move. */

  /**
    move.gone: the other side holds them: the frozen records here are marked gone, and their waits end (their command wakes nothing).
    Refused when this engine holds nothing frozen for that move: the person kept them here meanwhile, and waking them there too would
    leave them awake on both.
  */
  gone(p: { moveId: string }) {
    const moveId = String(p.moveId ?? "");
    const held = this.store.bots.filter((x) => x.lives?.moveId === moveId && x.lives.state !== "arriving");
    if (!held.length) throw new Error("Nothing is held here for that move any more, so its bots stay where they are.");
    for (const b of held) {
      if (b.lives!.state !== "gone") this.store.putBot({ ...b, lives: { ...b.lives!, state: "gone" } });
      for (const w of this.store.botWaits.filter((x) => x.botId === b.id && x.state === "waiting")) this.bots.wakes.dropWaitOf(w.id);
      this.bots.apps.forget(b.id);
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

  /** Whether a group here with bots of `botIds` in it left with them, by the last move out of any of those; never with groups off. */
  private wentAlong(g: BotGroup, botIds: string[]) {
    const mine = membersOf(g).filter((id) => botIds.includes(id));
    if (!mine.length || !this.bots.groupsOn) return false;
    const last = this.store.botMoves.findLast((m) => m.side === "out" && m.botIds.some((id) => mine.includes(id)));
    return !last || last.groupIds.includes(g.id);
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
    move.freeze: a bot that runs here is held awake by the other computer with a number as high (this engine's home was put back from a
    backup): it is frozen here for good as gone there, and a turn of its going now stops. One with a higher number stays: it is the newer.
  */
  freeze(p: { botId: string; epoch: number; to: { id: string; name: string } }): { frozen: boolean } {
    const b = this.store.bots.find((x) => x.id === String(p.botId ?? "") && !x.retired);
    if (!b || b.lives) return { frozen: true };
    if (!(Number.isFinite(p.epoch) && (b.epoch ?? 0) <= p.epoch)) return { frozen: false };
    const to = { id: String(p.to?.id ?? ""), name: String(p.to?.name ?? "") || "another computer" };
    this.store.putBot({ ...b, lives: { on: to.id, name: to.name, state: "gone", moveId: "", at: this.now() } });
    for (const id of [b.threadId, ...this.bots.groups.chatsOf(b.id)]) if (this.runtime.isRunning(id)) this.runtime.stop(id, "other");
    this.store.flush();
    return { frozen: true };
  }

  /**
    move.letGo: the source of a move still runs the bots (they were kept there), so the copies arriving here under it go: they never
    woke. One that had a frozen copy here before is that again, on the computer it lives on, with the number it had, so it can still
    come later; one that never was here is gone from here.
  */
  async letGo(p: { moveId: string }) {
    const moveId = String(p.moveId ?? "");
    const was = this.store.botMoves.find((m) => m.id === moveId && m.side === "in")?.was ?? {};
    for (const b of this.store.bots.filter((x) => x.lives?.state === "arriving" && x.lives.moveId === moveId)) {
      if (was[b.id] === undefined) await this.bots.letGo(b.id);
      else this.store.putBot({ ...b, epoch: was[b.id], lives: { ...b.lives!, state: "gone", moveId: "", at: this.now() } });
    }
    this.store.flush();
    return null;
  }

  /**
    On the Mac (servers.ts): these bots are this Mac's from now on, each with an ownership number above `above`, the highest the other
    computer may have. A frozen copy wakes; one that is awake already only takes the number, so nothing is woken twice.
  */
  own(p: { bots: { id: string; above: number }[] }) {
    const now = this.now();
    const woke: string[] = [];
    for (const { id, above } of p.bots) {
      const b = this.store.bots.find((x) => x.id === id && !x.retired);
      if (!b) continue;
      const { lives, ...rest } = b;
      this.store.putBot({ ...rest, epoch: Math.max(b.epoch ?? 0, above) + 1, updatedAt: now } as Bot);
      if (lives) woke.push(id);
    }
    this.store.flush();
    this.wake(woke, now);
    return null;
  }

  /** On the Mac: the frozen copies here of bots that went to a server that is forgotten, deleted. */
  async remove(p: { ids: string[] }) {
    for (const id of p.ids) await this.bots.letGo(id);
    this.store.flush();
    return null;
  }

  /** move.taken: the first of these bots whose name another bot here has, frozen ones too, as adopt compares them. */
  taken(p: { bots: { id: string; name: string }[] }): { name?: string } {
    for (const x of Array.isArray(p.bots) ? p.bots : []) {
      const same = this.store.bots.find((b) => b.id !== x?.id && !b.retired && b.name.toLowerCase() === String(x?.name ?? "").toLowerCase());
      if (same) return { name: same.name };
    }
    return {};
  }

  /**
    move.disown: the person took the bots of a move back to the other computer without this engine (servers.takeBack): the ones
    taken in here under it, live or still arriving, are frozen for good as gone there, and a turn of theirs going now stops; the
    ones this engine froze as the move's source stay frozen for good too, so a later keep can't wake them beside the other copy.
  */
  disown(p: { moveId: string; to: { id: string; name: string }; bots?: { id: string; epoch: number }[] }) {
    const moveId = String(p.moveId ?? "");
    const to = { id: String(p.to?.id ?? ""), name: String(p.to?.name ?? "") || "another computer" };
    const at = this.now();
    for (const b of this.store.bots.filter((x) => !x.retired && (!x.lives || (x.lives.state === "arriving" && x.lives.moveId === moveId)) && this.lastIn(x.id) === moveId)) {
      this.store.putBot({ ...b, lives: { on: to.id, name: to.name, state: "gone", moveId, at } });
      for (const id of [b.threadId, ...this.bots.groups.chatsOf(b.id)]) if (this.runtime.isRunning(id)) this.runtime.stop(id, "other");
    }
    for (const b of this.store.bots.filter((x) => x.lives?.moveId === moveId && x.lives.state === "leaving")) this.store.putBot({ ...b, lives: { ...b.lives!, state: "gone" } });
    // One this engine had woken again meanwhile (kept here, its answer lost) is no copy of that move any more: told by its number.
    for (const x of Array.isArray(p.bots) ? p.bots : []) this.freeze({ botId: x.id, epoch: x.epoch, to });
    this.store.flush();
    return null;
  }

  /**
    Take it back anyway, on the Mac (servers.takeBack): the bots of a stuck move live here again without the other computer, each
    with an ownership number above both copies (its own, and the one the other side took in with), so whatever that side still
    holds is refused here from now on. A move out of here unfreezes what it froze, even once marked gone; a move in takes the kept
    bundle in if it isn't in yet, and wakes it.
  */
  async reclaim(p: { moveId: string; bundle?: MoveBundle; projects: Record<string, string>; from: { id: string; name: string }; /** A move in: only these wake, the rest stay as they arrived. */ only?: string[] }): Promise<{ reclaimed: string[] }> {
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
      back = this.store.bots.filter((b) => b.lives?.state === "arriving" && b.lives.moveId === moveId && (p.only?.includes(b.id) ?? true));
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
