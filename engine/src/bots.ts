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

  A group chat a bot leads (bot-groups.ts) is one more chat of the same bot, and its seat in a group it doesn't lead one more:
  its group work goes through the same line, behind work of its own job, its results come back the same way, into the group's
  chat, heard by the group's lead, and each bot speaks one turn at a time across all its chats.

  Bots work together from their own chats too: a plan one makes there and the person starts (bot-plan.ts, BotTask.planIn), whose
  work goes through each doer's same line and comes back to the lead's chat, and messages from one to another (bot-asks.ts), each
  answered in the asked bot's own chat through the same gate. Neither has anything of a group's, so they go on with groups off.

  One engine owns a bot (contracts/src/servers.ts). A bot that moved to another computer stays here frozen (Bot.lives): nothing
  starts for it, no wake, check or work, and every change to it is refused with where it lives now (here). On a server's engine
  Land pushes the work's branch to the project's remote instead of merging into a folder, which there isn't the person's.
*/
import { begun, leftUnheard } from "./again.ts";
import type { Addons } from "./addons.ts";
import type { Vault } from "./vault.ts";
import { Telegram } from "./telegram/telegram.ts";
import { TelegramWriter, type WriterRuntime } from "./telegram/draft.ts";
import type { TokenVault } from "./telegram/token.ts";
import type { AppsVault } from "./apps-composio/account.ts";
import { Apps } from "./apps-composio/service.ts";
import { Desks } from "./desk/service.ts";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BotAsk, BotPlan, Access, Bot, BotAsks, BotFace, BotGroup, BotKitFields, BotLimit, BotPick, BotTask, BotTaskState, Effort, Item, Project, ProviderId, ProviderInfo, Question, Sender, SwarmTaking, Thread, UserShown } from "../../contracts/src/index.ts";
import { accessOfLimit, stillGoes, teamWaits, BOT_JOB_MAX, BOT_NAME_MAX, BOT_NAME_TAKEN, BOT_RUNS_ON, BOT_SHAPES, BOT_TINTS, botNamed, botNameOf, mayRunBots, checkAsks, checkPick, emptyUsage, endpointRef, familyOf, GROUP_BETWEEN_MAX, GROUPS_ON, helloSpent, isEndpoint, isOwnProject, limitKey, limitSaid, neverSpoke, outWords, ranOut, roleOf, runsBots, stoppedAt, toolWord } from "../../contracts/src/index.ts";
import { addBotLine, botDir, botHome, botMemory, forgetBotLine, undoBotChange } from "./bot-memory.ts";
import { groupResultPrompt, helloPrompt, livesWords, mainHelloPrompt, planResultPrompt, resultPrompt } from "./bot-words.ts";
import { BotMain, MAIN_FACE, type Standing } from "./bot-main.ts";
import { BotAsks as TeamAsks, type Chain } from "./bot-asks.ts";
import { BotPlans } from "./bot-plan.ts";
import { BotGroups, clockOf, GO_ON, ownJobFirst } from "./bot-groups.ts";
import { BotFolders } from "./bot-folders.ts";
import { GROUPS_OFF, OFF_ENDED } from "./groups-off.ts";
import { routineLine } from "./bot-wake-words.ts";
import { BotWakes } from "./bot-wakes.ts";
import { BotPause, PAUSED_AFTER } from "./bot-pause.ts";
import { BotRemind } from "./bot-remind.ts";
import { BotStuck } from "./bot-stuck.ts";
import { BotHolds } from "./bot-holds.ts";
import { agentNow, BotBackup } from "./bot-backup.ts";
import { doneFacts, factsWords, landedFacts, lookAgainWords } from "./bot-done.ts";
import { through } from "./checkpoints.ts";
import { run } from "./exec.ts";
import { arriving, branchOk, defaultBranchOf, midway, NO_HOOKS, originOf, replaceWords, signerOf, submoduleMoved, subWords, takeBack, untrackedIn } from "./land.ts";
import { filtersOut, unsureOf } from "./own-git.ts";
import { BotMove } from "./bot-move.ts";
import { giveFiles } from "./bot-files.ts";
import { BotInstalls } from "./bot-installs.ts";
import { BotKit, REMEMBER_ASKED } from "./bot-kit.ts";
import type { McpResult } from "./agent-tools.ts";
import { chatName } from "./runtime.ts";
import { uid, type Store } from "./store.ts";

type Result = Extract<Item, { kind: "result" }>;
type Ended = Exclude<BotTaskState, "line" | "working">;

/** What the bots need of the runtime (runtime.ts), named here so a test can stand in for it. */
export type BotsRuntime = {
  /** The person's add-ons, whose names a move says stay here (bot-move.ts). */
  addons?: Pick<Addons, "list" | "off" | "same" | "giveBot" | "botGone" | "manifest" | "freeId" | "install" | "update">;
  /** Vault's hiding of known values: a bot's memory and chat are looked through with them out. And the tokens of the person's Telegram bots, and what opens their Composio account. */
  vault?: Pick<Vault, "hider"> & Partial<TokenVault> & Partial<AppsVault>;
  /** A model that is only a model, with nothing it can open or do: what writes a reply to a customer (telegram/draft.ts). */
  apart?: WriterRuntime["apart"];
  isRunning(threadId: string): boolean;
  /** Whether the engine is quitting. */
  readonly quits?: boolean;
  /** `queue: "goes"`: what the person wrote there meanwhile isn't kept by this stop, which isn't theirs. */
  stop(threadId: string, by?: "you" | "other", o?: { queue?: "goes" }): void;
  accessChanged(threadId: string, was: Access): Promise<void>;
  /** Ends what a session with no turn open left running. */
  endLeft?(threadId: string): void;
  retool(threadId: string): Promise<void>;
  closeThread(threadId: string, cause?: string): unknown;
  askQuestions(threadId: string, questions: Question[]): { id: string; answer: Promise<Record<string, string> | null>; end: (state: "skipped" | "expired") => void };
  sendAs(threadId: string, text: string, from: Sender, shown?: UserShown): Promise<void>;
  wakeBot(threadId: string, o: { prompt: string; from: Sender; begins?: () => void; ended?: (end: { turn: number; status: string } | null) => void; /** A turn the bot woke for by itself (bot-wakes.ts), put on its mark. */ woke?: { runId: string; routineId?: string; waitId?: string } }): boolean;
  leaveQuestion(threadId: string, questions: Question[]): string;
  /** Questions left for the person in a thread with no turn waiting on them close as expired; how many did. */
  closeQuestions(threadId: string): number;
  /** A turn there was cut as the internet went, and goes on when it is back. */
  waitsForLine?(threadId: string): boolean;
  personSpoke(threadId: string): boolean;
  toolOf(threadId: string): { label: string; family: string };
  /** What a thread's tool is counted as for its memory where it takes little (contracts swarm-room.ts), else undefined. */
  lightOf?(threadId: string): string | undefined;
  /** The computer's free memory and all of it, in bytes, read now. */
  memoryNow?(): Promise<{ free: number; total: number }>;
  /** What the workers of teams in a turn take of it (swarm.ts). */
  workersTaking?(): SwarmTaking[];
  providerInfo: { id: string; available: boolean }[];
  onIdle?: (threadId: string) => void;
  /** A turn began on the person's own words (personSpoke). */
  onPersonSpoke?: (threadId: string) => void;
  /** A queue Stop kept goes now (a group's Go on). */
  releaseQueue?(threadId: string): void;
  /** Takes a bot's cut chats that wait behind another of its turns after a restart (runtime.ts continueAfterRestart). */
  deferCarry?: (botId: string, threadId: string) => void;
  /** Carries one of those on now, if it still may; false if it didn't. */
  carryLater?(threadId: string): boolean;
  /** When what is out of usage has it again, by its limitKey (contracts bot-models.ts), as the runtime last heard (bot-wakes.ts). */
  limitedTill?(key: string): number | undefined;
  /** A bot's chat out of usage whose reset passed is free again; true if it is free. */
  clearLimit?(threadId: string, now?: number): boolean;
  /** Whether a turn of a chat was one between bots (bot-asks.ts turnWas): what it carried is given again, so nothing else carries it on. */
  betweenBots?: (threadId: string, turn: number) => boolean;
  /** What a bot's own chat is told with its next turn (bot-wakes.ts noteFor). */
  noteFor?: (threadId: string) => string | undefined;
  /** Whether bots here have apps at all, so a chat is told that it can use them (apps-composio/service.ts). */
  appsOn?: () => boolean;
  /** Which kind of computer a bot has here, if any, so its chat is told that it can use it (desk/service.ts). */
  deskOn?: (b: Bot) => "desktop" | "browser" | undefined;
  /** Whether group chats are on (Bots.groupsOn): off, no turn starts in a group's chat or a seat. */
  groupsOn?: boolean;
  /** The API keys you added, by maker: one stands in for its tool's sign-in (bot-main.ts signedOut). */
  keys?: ReadonlyMap<string, string>;
  /** On a server: whether the person's Mac lets a bot think with a model, and why not (runtime.ts). */
  lent?: (agent: string) => { no?: string } | undefined;
  /** Looks at the tools again: one signed in since the last look still reads as signed out. */
  lookAgain?(): Promise<unknown>;
  /** What the safety modules need (bot-pause.ts, bot-stuck.ts, bot-backup.ts); see runtime.ts for each. */
  botsHeld?: (t: Thread) => boolean;
  botsWatch?: (t: Thread) => boolean;
  botsBackup?: (t: Thread) => boolean;
  quietOf?(threadId: string): { turn: number; heard: number } | undefined;
  goOn?(threadId: string, why: string, files?: string[]): boolean;
  /** Whether a session is a bot's work that ended with nothing of the person's in it: its tool is closed sooner (Runtime.idleFor), and `rest` starts that clock. */
  botsDone?: (t: Thread) => boolean;
  rest?(threadId: string): void;
  letGo?(threadId: string): void;
  carriesAtReset?(threadId: string): boolean;
  /** Ends the agents a session left at work after its turn (bot-pause.ts). */
  endAgents?(threadId: string): Promise<void>;
  /** Told at the runtime's watchdog beat, once time this computer slept is taken off every turn's silence. */
  onBeat?: (now: number) => void;
  /** This computer's internet, as the app says it (offline.ts). */
  net?: { readonly now: boolean; whenBack(go: () => void): void };
  /** Told each time it is back, once what it cut or held has been seen to. */
  onLine?: () => void;
  /** A session's connections changed: taken at once where its tool can, else from its next turn. */
  relink?(only?: string): Promise<unknown>;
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

/** The longest result a bot's chat is given. */
export const RESULT_MAX = 4000;
/** A work's short name: what makes asking twice the same work. */
const KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
export const isEnd = (s: BotTaskState): s is Ended => s !== "line" && s !== "working";
/** The brief of one piece of work in a session's messages: its own (Sender.taskId), or one from before briefs were named, a session's only one. */
export const briefOf = (from: Sender | undefined, taskId: string) => from?.kind === "bot" && (from.taskId === undefined || from.taskId === taskId);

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
  /**
    Work sessions being made, one after another: a group's Start makes two copies of one repository in the same moment, and
    each copy's branch is named by its session's id, checked free (api.ts thread.create) just before it is made.
  */
  private making: Promise<unknown> = Promise.resolve();
  /** Group chats of bots: a lead, its others and maybe a helper, a plan, and only the person's Start. */
  readonly groups: BotGroups;
  /** Whether group chats are on (contracts GROUPS_ON; a test gives its own). Off, nothing of a group goes on and all of it is kept (groups-off.ts). */
  readonly groupsOn: boolean;
  /** Messages between bots' own chats, with the count, Stop and Go on of each chat; and plans a bot makes in its own chat. */
  readonly asks: TeamAsks;
  readonly plans: BotPlans;
  /** Bots' own chats whose turn now hears what came back from a plan of theirs (deliverIn), by the plan. */
  private hearing = new Map<string, string>();
  /** The person's folders of the Bots list, and which bots are hidden there. */
  readonly folders: BotFolders;
  /**
    Chats of each bot whose turn a restart cut and that wait behind another turn of the same bot (runtime.ts continueAfterRestart),
    in the order they carry on: one turn of a bot at a time, as everything else of it goes (deliver).
  */
  private deferred = new Map<string, string[]>();
  /** Bots waking by themselves: their routines, waits and runs, given turns through the same gate (deliver). */
  readonly wakes: BotWakes;
  /** The main bot, the bots a bot makes, and what a bot's sessions run on (bot-main.ts). */
  readonly main: BotMain;
  /** All bots paused, a stuck turn, who holds what, and the backup model: each in its own file. */
  readonly pause: BotPause;
  readonly stuck: BotStuck;
  readonly remind: BotRemind;
  readonly holds: BotHolds;
  readonly backup: BotBackup;
  private beating?: NodeJS.Timeout;
  /** Both halves of moving bots to or from another computer (bot-move.ts). */
  readonly move: BotMove;
  /** Its skills, files and the rest of its settings, a copy to share, and bringing bots in (bot-kit.ts). */
  readonly kit: BotKit;
  /** Tools a bot installs when the person asks it to, and who has them (bot-installs.ts). */
  readonly installs: BotInstalls;
  /** Answering the person's customers on Telegram (telegram/telegram.ts), and what writes the replies. */
  readonly telegram: Telegram;
  readonly writer: TelegramWriter;
  /** The apps bots may use through the person's own Composio account: Gmail, a calendar, documents (apps-composio/service.ts). */
  readonly apps: Apps;
  /** The computers bots use by themselves: a desktop on a server, a browser on the person's own computer (desk/service.ts). */
  readonly desks: Desks;
  /** Set when this engine is a server's (main.ts, LINER_SERVER): Land pushes there. `name` is its hostname. */
  server?: { name: string; zone: string };
  /** The engine is going down or restarting when idle (a server's SIGTERM, server.restartWhenIdle): nothing new starts. */
  draining = false;
  /** The same, and whether Liner Code is quitting. */
  get goingDown() {
    return this.draining || this.runtime.quits === true;
  }

  constructor(store: Store, runtime: BotsRuntime, env: NodeJS.ProcessEnv, groupsOn = GROUPS_ON) {
    this.store = store;
    this.runtime = runtime;
    this.env = env;
    this.groupsOn = groupsOn;
    runtime.groupsOn = groupsOn;
    this.folders = new BotFolders(store);
    this.groups = new BotGroups(this, store, runtime);
    this.asks = new TeamAsks(this, store, runtime);
    this.plans = new BotPlans(this, store, runtime);
    this.wakes = new BotWakes(this, store, runtime, env);
    this.move = new BotMove(this, store, runtime, env);
    this.main = new BotMain(this, store, runtime);
    this.kit = new BotKit(this, store, runtime, env);
    this.installs = new BotInstalls(this, store, runtime, env);
    this.pause = new BotPause(this, store, runtime);
    this.stuck = new BotStuck(this, store, runtime);
    this.remind = new BotRemind(store, (id) => this.pause.holds(id));
    this.holds = new BotHolds(this, store);
    this.backup = new BotBackup(this, store, runtime);
    this.writer = new TelegramWriter(this, store, runtime as WriterRuntime);
    this.telegram = new Telegram(this, store, runtime, env, this.writer);
    this.apps = new Apps(this, store, runtime, env);
    runtime.appsOn = () => this.apps.offered;
    this.desks = new Desks({ bots: this, store, runtime, env, server: env.LINER_SERVER === "1" });
    runtime.deskOn = (b) => (this.desks.offered(b) ? this.desks.status().kind : undefined);
    runtime.botsHeld = (t) => this.pause.holdsThread(t);
    runtime.botsWatch = (t) => t.seat === undefined && this.pause.botOf(t) !== undefined;
    // Nor does another tool take over from a hello: its chat has nothing to continue, and the hello comes after the reset (owed).
    runtime.botsBackup = (t) => this.backup.covers(t.bot) || this.helloOut(t.id, t.turns);
    runtime.noteFor = (id) => [this.wakes.noteFor(id), this.main.noteFor(id), this.kit.noteFor(id), this.installs.noteFor(id), this.backup.noteFor(id), this.factsFor(id), this.planNote(id), this.apps.noteFor(id), this.desks.noteFor(id)].filter(Boolean).join("\n") || undefined;
    runtime.betweenBots = (id, turn) => (this.store.threads.find((t) => t.id === id)?.status === "limited" ? this.comesAgain(id, turn) : this.asks.turnWas(id, turn) || this.goesWhole(id, turn));
    // Once the person writes there it is a session of theirs, open as long as any.
    runtime.botsDone = (t) => this.store.botTasks.some((x) => x.id === t.work?.taskId && x.threadId === t.id && isEnd(x.state)) && Boolean(this.store.timeline(t.id).findLast((x) => x.kind === "user")?.from);
    runtime.deferCarry = (botId, threadId) => this.deferred.set(botId, [...(this.deferred.get(botId) ?? []).filter((x) => x !== threadId), threadId]);
    const was = runtime.onIdle;
    runtime.onIdle = (id) => {
      was?.(id);
      this.idle(id);
    };
    store.on((e) => {
      if (e.type === "thread.removed") this.removed(e.id);
      if (e.type === "project.removed") {
        this.groups.projectRemoved(e.id);
        this.projectRemoved(e.id);
      }
      if (e.type === "thread" && e.thread.archived && e.thread.work) this.archived(e.thread);
      // A look at the tools or a new key can be what a bot's hello waits for. Not before start, which looks at every bot itself.
      if ((e.type === "providers" || e.type === "keys") && this.beating) for (const b of this.store.bots.filter((x) => x.owesHello)) this.deliver(b.id);
      // It can also be what a routine that lost its sign-in waits for.
      if (e.type === "providers" || e.type === "keys") this.wakes.signedInAgain();
      // A group's work out of plan is said in the group's chat, by whose it is.
      if (e.type === "thread" && e.thread.status === "limited" && e.thread.work?.groupId) this.groups.limited(e.thread);
    });
  }

  /** The API's handlers and waits, lent once it is made (api.ts). */
  bind(api: BotsApi) {
    this.api = api;
  }
  /** The API's handlers and waits (bot-groups.ts borrows them too). */
  get a() {
    if (!this.api) throw new Error("Bots aren't ready yet.");
    return this.api;
  }

  /** Live bots: not deleted, and living on this engine (a change to one that moved away is refused where it lives now). */
  live(id: string) {
    const b = this.store.bots.find((x) => x.id === id);
    if (!b || b.retired) throw new Error("There's no such bot.");
    this.here(b.id);
    return b;
  }

  /** Throws, in the person's words, when the bot moved to another computer: this engine starts and changes nothing of it. */
  here(botId: string) {
    const b = this.store.bots.find((x) => x.id === botId);
    if (b?.lives) throw new Error(livesWords(b));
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
  /** A model a bot runs on: bare ("@claude:claude-opus-5-5"), of a tool bots can run on (mayRunBots, runsBots), installed here. */
  private checkAgent(agent: unknown) {
    // An endpoint of yours, as a card from before it moved to OpenCode names it, is that endpoint.
    const ref = endpointRef(String(agent ?? ""));
    const m = /^@([\w.-]+):(.+)$/.exec(ref);
    if (!m || !mayRunBots(m[1] as ProviderId)) throw new Error(`A bot runs on a model of ${BOT_RUNS_ON}.`);
    // On a server, what the person's Mac lets its bots use is taken before it can run there (OpenCode still being fetched): it says hello once it can (owed).
    const lent = this.runtime.lent?.(m[0]);
    if (lent?.no) throw new Error(lent.no);
    if (lent) return ref;
    const infos = this.runtime.providerInfo as ProviderInfo[];
    const info = infos.find((p) => p.id === m[1]);
    if (!info && isEndpoint(m[1]) && infos.length) throw new Error("That API endpoint isn't on this computer. Add it in Settings, or pick another model.");
    // An agent you added says itself whether it can, so one that isn't here or doesn't say so can't.
    if (familyOf(m[1] as ProviderId) === "acp" && infos.length && !(info?.available === false) && !(info && runsBots(info))) throw new Error(`A bot runs on a model of ${BOT_RUNS_ON}.`);
    if (info && !info.available) throw new Error(`${toolWord({ agent: m[0] }, infos)} isn't ready on this computer.`);
    if (info && !runsBots(info)) throw new Error(`The ${toolWord({ agent: m[0].replace(/\.[\w-]+:/, ":") })} on this computer can't run a bot. Update it, or pick another model.`);
    return ref;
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

  /**
    bots.create: the bot, its empty home, its hidden project and its chat, made in one go. With no job, or asked to (`hello`), it
    speaks first, which is one turn of its model: at once, or as soon as it can (owed). `main`: the person's main bot, which asks for its
    name in that turn. `quiet`: it was brought in from elsewhere, and waits for the person. `made`: another bot made it (bot-main.ts), as
    the person just said which model: its sessions don't ask for one, and it speaks once that bot's card says it is made (greets).
  */
  create(p: { name?: string; face: BotFace; agent: string; effort?: Effort; job?: string; limit?: BotLimit; main?: boolean; hello?: boolean; role?: string }, o: { quiet?: boolean; made?: boolean } = {}): Bot {
    const agent = this.checkAgent(p.agent);
    const first = p.main ? this.main.first(agent) : undefined;
    const name = first && !p.name ? first.name! : this.checkName(p.name);
    const face = first ? { ...this.checkFace(p.face), tint: MAIN_FACE.tint } : this.checkFace(p.face);
    const job = this.checkJob(p.job) || (first?.job ?? "");
    const limit = this.checkLimit(p.limit ?? "shows");
    if (p.role !== undefined && !roleOf(p.role)) throw new Error("There's no such role.");
    const id = uid("bot");
    const now = Date.now();
    // The press that made it is the yes to this one turn.
    const speaks = !o.quiet && (p.hello ?? (Boolean(first) || !job));
    const home = botHome(this.store.home, id);
    mkdirSync(home, { recursive: true });
    const project: Project = { id: uid("pr"), name, path: home, git: false, kind: "bot", createdAt: now };
    const chat: Thread = { id: uid("th"), projectId: project.id, title: name, agent, ...(p.effort ? { effort: p.effort } : {}), status: "idle", access: "read", review: false, bot: id, turns: 0, usage: emptyUsage(), createdAt: now, updatedAt: now };
    const bot: Bot = { id, name, face, job, ...(this.checkJob(p.job) ? { jobBy: "you" as const, jobAt: now } : {}), version: 1, agent, ...(p.effort ? { effort: p.effort } : {}), limit, projectId: project.id, threadId: chat.id, ...(first ? { main: true as const, ...(p.name ? {} : { unnamed: true as const }) } : {}), ...(this.store.settings.botDefaults?.askOnce === false || o.made ? {} : { askOnce: true as const }), ...(speaks ? { owesHello: true as const } : {}), createdAt: now, updatedAt: now };
    // The bot last: a crash before it leaves a home no bot names, which start() takes away.
    this.store.putProject(project);
    this.store.putThread(chat);
    this.store.putBot(bot);
    if (p.role !== undefined) this.kit.fromRole(bot.id, p.role);
    if (speaks && !o.made) this.greets(bot.id);
    return this.store.bot(bot.id);
  }
  /** A new bot's hello, now or as soon as it can (owed). Its tool may have been signed in, or put in, since the last look at it: that look is asked for now, and its answer starts the hello. */
  greets(id: string) {
    if (!this.deliver(id) && !this.main.ready(this.store.bot(id).agent)) void this.runtime.lookAgain?.().catch(() => {});
  }

  /** A new bot's first turn: a greeting and one question, so its job is asked for in its first message. The main bot asks for its name. */
  private hello(bot: Bot) {
    const n = this.namer(bot.threadId);
    const chat = this.store.thread(bot.threadId);
    // Tried again on a chat its last try left out of usage: what the person wrote there meanwhile goes first, and then there is no hello.
    if (chat.status === "limited") {
      this.store.patchThread(chat.id, { status: "idle", limit: undefined });
      this.runtime.releaseQueue?.(chat.id);
      this.runtime.letGo?.(chat.id);
      if (this.runtime.isRunning(chat.id)) return true;
    }
    const went = this.runtime.wakeBot(bot.threadId, {
      prompt: bot.main && bot.unnamed ? mainHelloPrompt(n) : helloPrompt(bot, n, this.main.askedFor(bot.id)),
      from: { kind: "wake", botId: bot.id, why: "hello" },
      begins: () => {
        const { owesHello: _o, ...now } = this.store.bot(bot.id);
        // As it stands now: what is put right while this very try fails is a change all the same.
        this.helloHeld.set(bot.id, this.main.standing(chat.agent));
        this.store.putBot({ ...now, helloIn: this.store.thread(bot.threadId).turns + 1 });
      },
    });
    // No internet: the same press's yes holds until it is back.
    if (!went && this.runtime.net?.now) this.runtime.net.whenBack(() => void this.deliver(bot.id));
    return went;
  }
  /**
    The hello a bot still owes (Bot.owesHello), where it can be said: its tool is here and signed in, and nothing of the person's came
    first. Asked with everything else that waits for the bot (deliver): as the engine starts, on Resume, as the internet is back, after a
    look at the tools, when its model is changed and after its limit's reset (freeLimits). One that failed goes again only once its tool
    stands otherwise than it did then, so it can't go round. After HELLO_TRIES, or out of usage with no reset passed, only for what the
    person changes: a model, a key, a sign-in.
  */
  private owed(b: Bot): boolean {
    const chat = this.store.threads.find((t) => t.id === b.threadId);
    if (!chat) return false;
    const items = this.store.timeline(chat.id);
    if (!neverSpoke(items)) {
      const { owesHello: _o, ...rest } = b;
      this.store.putBot(rest);
      return false;
    }
    const now = this.main.standing(chat.agent);
    const out = chat.status === "limited";
    const spent = helloSpent(items);
    // An engine that didn't see that try doesn't know how its tool stood: it counts from now on.
    if (!this.helloHeld.has(b.id) && (out || spent)) this.helloHeld.set(b.id, now);
    const was = this.helloHeld.get(b.id);
    const reset = !out && !spent && items.some((x) => x.kind === "limit" && x.turn === chat.turns && x.until !== undefined);
    if (was && !reset && (out || spent ? was.own === now.own : was.all === now.all)) return false;
    // Changed, it goes as soon as its tool is ready, also where that is a look or two later.
    this.helloHeld.set(b.id, undefined);
    return this.main.ready(chat.agent) && this.hello(b);
  }
  /** How each bot's tool stood as its last hello began; undefined once that changed since. Not kept over a restart. */
  private helloHeld = new Map<string, Standing | undefined>();
  /** A turn ended: a hello that failed or met a limit is owed again. One the person stopped isn't. */
  private helloFailed(chat: Thread) {
    const b = this.store.bots.find((x) => x.threadId === chat.id && x.helloIn === chat.turns);
    if (!b || b.owesHello || (chat.status !== "error" && chat.status !== "limited") || !neverSpoke(this.store.timeline(chat.id))) return;
    this.store.putBot({ ...b, owesHello: true });
    // Refused for its sign-in while the last look read signed in: a new look says so, and the one after the sign-in starts the hello.
    if (chat.problem?.kind === "auth") void this.runtime.lookAgain?.().catch(() => {});
  }
  /** Whether a turn of a chat was the bot's hello and met a limit before a word: the hello itself comes again (owed), never a "Continue". */
  private helloOut(chatId: string, turn: number) {
    if (!this.store.bots.some((b) => b.threadId === chatId && (b.owesHello || b.helloIn === turn))) return false;
    const items = this.store.timeline(chatId);
    return ranOut(items, turn) && neverSpoke(items);
  }

  /** bots.hello: the person woke a bot that never spoke (brought in from elsewhere, or its hello failed, was stopped or met a limit). Only then: it says hello once. */
  sayHello(p: { id: string }) {
    const b = this.live(p.id);
    if (b.paused) throw new Error(`${b.name} is paused. Turn it on first.`);
    if (this.pause.on) throw new Error("All bots are paused. Resume them first.");
    if (!neverSpoke(this.store.timeline(b.threadId))) throw new Error(`${b.name} said hello already.`);
    if (this.main.signedOut(b.agent)) throw new Error("Its tool isn't signed in yet. Sign in first, then wake it up.");
    // With no internet the press holds as the one that made it does.
    if (!b.owesHello && this.runtime.net?.now) this.store.putBot({ ...b, owesHello: true });
    if (!this.hello(b)) throw new Error(this.runtime.net?.now ? `There's no internet. ${b.name} says hello when it's back.` : `${b.name} can't start right now. Try again in a moment.`);
    return null;
  }

  /** Its tools' names as the tool its chat runs on gives them (runtime.ts chatName). */
  namer(threadId: string) {
    let family = "claude";
    try {
      family = this.runtime.toolOf(threadId).family;
    } catch {
      // a chat not open yet: Claude Code's names
    }
    return chatName(family);
  }

  /** bots.update: what you changed on its page. */
  update(p: { id: string; name?: string; face?: BotFace; agent?: string; effort?: Effort; job?: string; limit?: BotLimit; paused?: boolean; wakeCap?: number; work?: BotPick | null; strong?: BotPick | null; asks?: BotAsks | null; folders?: string[] | null } & BotKitFields): Bot {
    const b = this.live(p.id);
    const now = Date.now();
    let next: Bot = { ...b, updatedAt: now };
    const chat = this.store.threads.find((t) => t.id === b.threadId);
    if (p.name !== undefined) {
      // Its name as it is stays, whoever else has it: only another is checked.
      next.name = botNameOf(String(p.name ?? "")) === b.name ? b.name : this.checkName(p.name, b.id);
      if (next.name !== b.name) delete next.unnamed;
      if (chat) this.store.patchThread(chat.id, { title: next.name });
      const home = this.store.projects.find((x) => x.id === b.projectId);
      if (home) this.store.putProject({ ...home, name: next.name });
    }
    if (p.face !== undefined) next = { ...next, ...this.main.face(b, this.checkFace(p.face)) };
    // What its sessions run on, when it asks and where it may work: null goes back to what Settings says, or to every project.
    if (p.work !== undefined) next.work = p.work === null ? undefined : checkPick(p.work);
    if (p.work) delete next.askOnce;
    if (p.strong !== undefined) next.strong = p.strong === null ? undefined : checkPick(p.strong);
    if (p.asks !== undefined) next.asks = p.asks === null ? undefined : checkAsks(p.asks);
    if (p.folders !== undefined) next.folders = this.main.folders(b, p.folders);
    if ((p.agent !== undefined && p.agent !== b.agent) || (p.effort !== undefined && p.effort !== b.effort)) {
      if (p.agent !== undefined) next.agent = this.checkAgent(p.agent);
      if (p.effort !== undefined) next.effort = p.effort || undefined;
      // Its group chats and its seats in groups are the bot speaking too: they move with its own chat.
      for (const c of [chat, ...this.groups.sessionsOf(b.id).map((id) => this.store.threads.find((t) => t.id === id))]) {
        if (!c) continue;
        // On its backup its chats stay on that; a model picked now is its own from now on, and ends the backup.
        if (p.agent !== undefined) for (const k of ["onBackup", "backupOff"] as const) delete next[k];
        this.store.patchThread(c.id, { agent: agentNow(next), ...(next.onBackup ? {} : { effort: next.effort }), model: undefined });
        // What it ran on ends now; its next turn opens on the new model with the conversation so far. A hello it owes may be sayable on that one.
        const left = this.runtime.retool(c.id).catch(() => {});
        if (c === chat && b.owesHello) void left.then(() => this.deliver(b.id));
      }
    }
    if (p.job !== undefined) {
      const job = this.checkJob(p.job);
      if (job !== b.job) next = { ...next, job, jobBefore: b.job, jobBy: "you", jobAt: now, version: b.version + 1 };
    }
    if (p.limit !== undefined && p.limit !== b.limit) {
      next.limit = this.checkLimit(p.limit);
      // Only reads from now: work not ended reads only, at once. Shows you first: only work started from now. A group's helper
      // isn't the bot's: it keeps its own copy at its own level.
      if (next.limit === "reads")
        for (const task of this.store.botTasks.filter((x) => x.botId === b.id && !x.helper && !isEnd(x.state) && x.threadId)) {
          const t = this.store.threads.find((x) => x.id === task.threadId);
          if (!t || !t.work) continue;
          const was = t.access;
          this.store.patchThread(t.id, { work: { ...t.work, reads: true }, access: "read" });
          if (was !== "read") void this.runtime.accessChanged(t.id, was).catch(() => {});
        }
      // Work of it that ended may have left something running in the background: that ends too, while what the work did stays to land.
      if (next.limit === "reads") for (const task of this.store.botTasks.filter((x) => x.botId === b.id && !x.helper && isEnd(x.state) && x.threadId)) this.runtime.endLeft?.(task.threadId!);
    }
    const unpaused = p.paused === false && b.paused;
    const paused = p.paused === true && !b.paused;
    if (p.paused !== undefined) next.paused = p.paused || undefined;
    if (p.wakeCap !== undefined) next = this.wakes.setCap(next, p.wakeCap);
    next = this.kit.fields(next, p);
    this.store.putBot(next);
    if (p.wakeCap !== undefined) this.wakes.capChanged(b.id);
    // The model its sessions use, picked in its profile, answers what waited for that.
    if (p.work) {
      this.main.firstKnown(b.id);
      this.pump(b.id);
    }
    // Paused: bots waiting on its answers in a group hear what else is back.
    if (paused) this.groups.paused(b.id);
    if (paused) (this.asks.late(b.id), this.plans.halted(this.store.botTasks.filter((x) => x.botId === b.id && !x.helper && x.state === "line")));
    // Turned on again: what waits goes on.
    if (unpaused) {
      this.pause.turnedOn(b.id);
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

  /** Read only, so asked of a bot that moved away too: its memory here is as it was when it left. */
  memory(p: { id: string }) {
    const b = this.store.bots.find((x) => x.id === p.id);
    if (!b || b.retired) throw new Error("There's no such bot.");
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
    return this.drop(this.live(p.id));
  }
  /** The frozen copy of a bot that moved away and was deleted where it lived (api.ts bots.remove has asked there). */
  async removeCopy(id: string) {
    const b = this.store.bots.find((x) => x.id === id && !x.retired);
    if (b?.lives?.state !== "gone") throw new Error("There's no copy of that bot here.");
    if (this.move.settling.has(id)) throw new Error("That bot is being woken or deleted already. Look again in a moment.");
    await this.drop(b);
    this.move.deleted(id);
    return null;
  }
  /** A frozen copy here that is nobody's any more, whatever state it is frozen in (bot-move.ts letGo and remove): never one that lives here. */
  async letGo(id: string) {
    const b = this.store.bots.find((x) => x.id === id && !x.retired);
    if (!b?.lives) return null;
    return this.drop(b);
  }
  private async drop(b: Bot) {
    // Nothing new starts for it from here, nor wakes it: its routines go and its waits drop.
    this.store.putBot({ ...b, paused: true });
    // Its customers' line ends first, so nothing is read or sent for it while it goes, and its token goes.
    this.telegram.botGone(b.id);
    this.apps.botGone(b.id);
    this.desks.botGone(b.id);
    this.runtime.addons?.botGone(b.id);
    this.wakes.botGone(b.id);
    // It leaves its groups as a take-out does, so its group work ends in the group's words and the next bot leads; a group
    // with no bot left ends, and its chat goes with the home.
    await this.groups.botGone(b.id);
    // Its plans end with its chat, its part in others' stops, and messages to and from it drop.
    this.plans.botGone(b.id);
    this.asks.botGone(b.id);
    this.store.removeBotTeam(b.id);
    // Work in line ends unstarted, and work going stops; both said as tasks of their own, so the app hears it (a task taken
    // out of the list sends no news), and they go with the bot's record.
    for (const task of this.store.botTasks.filter((x) => x.botId === b.id)) {
      if (task.state === "line") this.store.putTask({ ...task, state: "stopped", after: undefined, endedAt: Date.now() });
      else if (task.state === "working") {
        if (task.threadId) (this.runtime.stop(task.threadId, "other"), this.endLeft(task.threadId));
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
    if (b.telegram) this.telegram.saveOver();
    return null;
  }

  /** A bot gone whole: its record and its tasks. */
  private forgetBot(id: string) {
    for (const task of this.store.botTasks.filter((x) => x.botId === id)) this.store.removeTask(task.id);
    this.store.removeBot(id);
  }

  /* The work line. */

  /**
    The next piece of work of a bot starts when nothing of it works: one at a time. Its own work (from its own chat) goes before
    group work, and group work in the order it was started; a group piece waiting behind work of its own job says so. A group's
    helper works beside it, in a line of the group's own (bot-groups.ts); work of a group that is stopped or ended stays where it is.
    With groups off their work is in no line, so what one left behind holds up nothing of the bot's own.
  */
  pump(botId?: string): void {
    // All bots paused: what is in line says it waits for Resume.
    if (this.pause.on) {
      for (const t of this.store.botTasks) if (t.state === "line") this.waits(t, PAUSED_AFTER);
      return this.holds.tell();
    }
    this.groups.pumpHelpers();
    this.plans.pumpHelpers();
    if (this.goingDown) return;
    for (const b of this.store.bots) {
      if (botId && b.id !== botId) continue;
      if (b.paused || b.retired || b.lives || this.pause.holds(b.id)) continue;
      const tasks = this.store.botTasks.filter((x) => x.botId === b.id && !x.helper && (this.groupsOn || !x.groupId));
      // Work a Stop in another bot's chat holds doesn't hold up this bot's line; once that goes on, the held piece is next.
      // One let go while its stopped turn still winds down is at work until that turn has ended, and goes on then (idle).
      const winds = (x: BotTask) => this.asks.mayStart(x) && x.threadId !== undefined && this.runtime.isRunning(x.threadId);
      const stopped = (x: BotTask) => x.state === "working" && Boolean(x.held) && this.asks.holderOf(x) !== undefined && !winds(x);
      const now = tasks.find((x) => x.state === "working" && !stopped(x) && !this.outOfPlan(b, x));
      const back = now ? undefined : tasks.find((x) => stopped(x) && this.asks.mayStart(x));
      // Looked at afresh then: the piece may have ended as it was let go, and moved the lines itself.
      if (back) return (this.carryOnHeld([back]), this.pump(botId));
      const working = now;
      // Work of its own job goes before what others ask of it, a group's or a plan's.
      const shared = (x: BotTask) => Boolean(x.groupId || x.planIn);
      const line = tasks.filter((x) => x.state === "line" && !x.ask && this.groups.mayStart(x) && this.plans.mayStart(x) && this.asks.mayStart(x)).sort((x, y) => Number(shared(x)) - Number(shared(y)) || x.createdAt - y.createdAt);
      if (!line.length) continue;
      const next = working ? undefined : line.find((x) => !this.projectsGoing.has(x.projectId));
      const ahead = working ?? next;
      // What each in line waits for: a group piece names the bot's own job it waits behind, if any is ahead of it.
      const own = working && !shared(working) ? working : line.find((x) => !shared(x));
      for (const t of line) {
        if (t === next) continue;
        if (shared(t) && own) this.waits(t, ownJobFirst(own.title));
        else if (ahead) this.waits(t, `After “${ahead.title}”`);
      }
      if (!next) continue;
      // One that works in the folder itself, and may change it, waits while another session works there without a copy.
      if (next.inFolder && b.limit === "shows" && !next.reads) {
        const busy = this.folderTaken(next);
        if (busy) {
          this.waits(next, busy);
          continue;
        }
      }
      // New work starts on the model it may use now: its backup, when its own plan is at the line.
      this.backup.look(b.id);
      // One whose model can't run now asks rather than start on a stronger one, and what comes after it goes on.
      if (this.main.asksInstead(this.store.bot(b.id), next)) {
        // It may be the last of its plan that went on.
        this.plans.halted([next]);
        this.pump(b.id);
        continue;
      }
      this.startTask(next);
    }
    this.holds.tell();
  }

  /**
    Work whose session ran out of plan, where the bot can work again: its reset passed (five minutes on, so one that carries on by
    itself, resumeLimited, comes first; with no reset known an hour on), or the bot is on its backup, whose plan has room. It stays as
    it is, for the person to carry on, but no longer holds up what waits behind it, which would wait for their press for ever.
  */
  private outOfPlan(b: Bot, task: BotTask, now = Date.now()) {
    const t = this.store.threads.find((x) => x.id === task.threadId);
    if (t?.status !== "limited" || this.runtime.isRunning(t.id)) return false;
    if (t.limit?.until ? now > t.limit.until + 300_000 : now - limitSaid(t) > 3_600_000) return true;
    const on = limitKey(agentNow(b));
    return Boolean(t.limit?.provider && on !== limitKey(t.agent) && (this.runtime.limitedTill?.(on) ?? 0) <= now);
  }

  /**
    Why work in a project's own folder that may change files can't start now, or nothing: another session works there without
    a copy, or another such piece of work has started there and its session isn't at work yet. One writer at a time.
  */
  folderTaken(task: BotTask): string | undefined {
    const project = this.store.projects.find((x) => x.id === task.projectId);
    const by = this.folderHolder(task);
    return project && by ? `After “${by.title}” in ${project.name}` : undefined;
  }
  /** Who has the folder that work waits for (folderTaken), for the card that says so (bot-holds.ts). */
  folderHolder(task: BotTask): { threadId: string; title: string; botId?: string } | undefined {
    const project = this.store.projects.find((x) => x.id === task.projectId);
    if (!project) return undefined;
    const busy = this.api?.busyIn(project.path);
    if (busy) return { threadId: busy.id, title: busy.title, ...(this.pause.botOf(busy) ? { botId: this.pause.botOf(busy) } : {}) };
    const other = this.store.botTasks.find((x) => x.id !== task.id && x.state === "working" && x.inFolder && !x.reads && x.projectId === task.projectId && !this.leftFolder(x) && (this.groupsOn || !x.groupId) && (x.helper || this.store.bots.find((b) => b.id === x.botId)?.limit === "shows"));
    return other ? { threadId: other.threadId ?? "", title: other.title, botId: other.botId } : undefined;
  }

  /**
    Work out of plan whose bot can work again (outOfPlan) no longer keeps others out of the folder: only the person carries it on, and
    they may never. One that Liner still carries on at its reset does, or two would write there then.
  */
  private leftFolder(task: BotTask) {
    const b = this.store.bots.find((x) => x.id === task.botId);
    return Boolean(b && this.outOfPlan(b, task)) && !this.runtime.carriesAtReset?.(task.threadId!);
  }

  waits(task: BotTask, after: string) {
    if (task.after !== after) this.store.putTask({ ...task, after });
  }

  /**
    Starts a piece of work: marked working, with the id its session will have, before that session is made, so a second ask or
    a restart can't make another. Then its session, in a copy of its own (never the folder itself without the person's yes),
    tagged as the bot's, and its brief once the copy is set up.
  */
  startTask(task: BotTask) {
    const b = this.store.bot(task.botId);
    // A group's helper keeps one session for the whole group: later work goes there, in the same copy (bot-groups.ts).
    const again = this.groups.helperSession(task);
    const tid = again?.id ?? uid("th");
    const { after: _a, ...rest } = task;
    const pick = this.main.pickOf(b, task);
    const started: BotTask = this.store.putTask({ ...rest, ...(task.groupId ? {} : { pick }), state: "working", threadId: tid, ...(again ? {} : { making: true as const }), startedAt: Date.now() });
    if (task.helper) this.groups.helperStarted(task, tid);
    if (again) {
      this.store.patchThread(tid, { work: this.workTag(b, task) });
      void this.brief(task.id).catch((e) => console.error("[bots] brief", e));
      return;
    }
    void (async () => {
      try {
        const project = this.store.project(task.projectId);
        const left = task.inFolder ? undefined : await this.uncommitted(project.path);
        // A row that waited for another row's work starts from that work, as its copy holds it now: a review reads the change.
        const from = task.inFolder ? undefined : (this.groups.awaited(task) ?? this.plans.awaited(task));
        const base = from ? await this.workOf(from) : undefined;
        if (from && base) {
          const at = this.store.botTasks.find((x) => x.id === task.id);
          if (at) this.store.putTask({ ...at, madeFrom: { taskId: from.id, commit: base } });
        }
        // Stopped, or its bot deleted, meanwhile: nobody asks for this session any more.
        const wanted = () => this.store.botTasks.find((x) => x.id === task.id && x.state === "working");
        if (!wanted()) return;
        // The helper is a plain session that shows the person first, whatever the lead's own limit.
        // Another session's work in it: nothing of the project runs there by itself, as that work may have changed what would run.
        if (base) this.store.putTask({ ...wanted()!, asIs: true });
        const make = this.making.then(() => this.a.call("thread.create", { id: tid, projectId: task.projectId, agent: pick.agent, ...(pick.effort ? { effort: pick.effort } : {}), title: task.title, worktree: !task.inFolder, ...(base ? { base, asIs: true } : {}), access: task.reads ? "read" : task.helper ? "auto" : accessOfLimit(b.limit) }));
        this.making = make.catch(() => {});
        const t = (await make) as Thread;
        // Or while the copy was being made: it goes with that copy.
        if (!wanted()) return void (await this.a.dropThread(tid).catch(() => {}));
        // thread.create works in the folder when no copy can be made: that is never the bot's to choose.
        if (!task.inFolder && !t.worktree) {
          this.end(this.store.botTasks.find((x) => x.id === task.id) ?? started, "failed", "No copy of the project could be made (it has no commits, or isn't a git repository any more), so nothing started.");
          await this.a.dropThread(tid).catch(() => {});
          return;
        }
        this.store.patchThread(tid, { work: this.workTag(b, task) });
        const now = this.store.botTasks.find((x) => x.id === task.id);
        if (now) this.store.putTask({ ...now, making: undefined, ...(left !== undefined ? { left } : {}) });
        // Before the brief: the session is opened with the folders it may read, and these are copies in one of them.
        if (task.files?.length) giveFiles(this.store.home, b.id, tid, task.files);
        await this.brief(task.id);
      } catch (e) {
        const now = this.store.botTasks.find((x) => x.id === task.id);
        const made = this.store.threads.find((t) => t.id === tid);
        if (now?.state !== "working" || (made && this.briefed(made, task.id))) return;
        // Its session may be there with no brief (a file it needs couldn't be copied): it would say it works for good, and hold up the line.
        this.end(now, "failed", `It didn't start: ${e instanceof Error ? e.message : String(e)}`);
        if (made) await this.a.dropThread(tid).catch(() => {});
        this.pump();
      }
    })();
  }

  /**
    A commit of a piece of work as its copy holds it now, for another copy to start from: its commits, and its changes not
    committed (edited and new files, not ignored ones) as one commit on top. It is made with an index of its own, so the copy's
    branch, index and files stay as they are and its own Land still sees its changes. None when the copy is gone: its work is
    then landed, or lost, and a copy from the folder is the best there is.
  */
  private async workOf(task: BotTask): Promise<string | undefined> {
    const t = task.threadId ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
    const dir = t?.worktree?.path;
    if (!dir || !existsSync(dir)) return undefined;
    const by = await this.signer(dir);
    const tmp = mkdtempSync(join(tmpdir(), "lc-work-"));
    const git = (args: string[]) => run("git", [...NO_HOOKS, ...args], { cwd: dir, env: { ...this.env, ...by, GIT_INDEX_FILE: join(tmp, "index"), GIT_TERMINAL_PROMPT: "0" }, input: "", timeout: 60_000 });
    try {
      const head = (await git(["rev-parse", "--verify", "-q", "HEAD^{commit}"])).stdout.trim();
      if (!head) return undefined;
      // What isn't committed is read through whatever its settings name: left where they aren't known (own-git.ts).
      if (unsureOf(dir)) return head;
      if ((await git(["read-tree", "HEAD"])).code !== 0 || (await git(["add", "-A", "--", ".", ...(await this.leaving(dir))])).code !== 0) return head;
      const tree = (await git(["write-tree"])).stdout.trim();
      if (!tree || tree === (await git(["rev-parse", "HEAD^{tree}"])).stdout.trim()) return head;
      // Handed to another copy before: the same commit while nothing changed since, else one on top of it, so every copy made from
      // this work shares what they have in common and all of them land.
      const now = this.store.botTasks.find((x) => x.id === task.id);
      const had = now?.handed && (await git(["merge-base", "--is-ancestor", head, now.handed])).code === 0 ? now.handed : undefined;
      if (had && (await git(["rev-parse", `${had}^{tree}`])).stdout.trim() === tree) return had;
      const c = await git(["commit-tree", tree, "-p", had ?? head, "-m", task.title]);
      // Where it can't be made after all, its commits are still more of the work than the folder.
      const made = c.code === 0 ? c.stdout.trim() : "";
      if (made && now) this.store.putTask({ ...now, handed: made });
      return made || head;
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  /**
    Why a piece whose copy was made from another's work (BotTask.madeFrom) can't land yet, or nothing. What it read comes in with
    it, so that must be in your folder first, by its own press: you may not have looked at it, or may have turned it down. `note`:
    the other work changed after this one read it, said beside whichever answer.
  */
  private async heldByRead(task: BotTask, project: Project): Promise<{ why?: string; needs?: string; note?: string }> {
    const m = task.madeFrom;
    if (!m) return {};
    const git = (args: string[], cwd = project.path) => run("git", [...NO_HOOKS, ...args], { cwd, env: this.env, timeout: 30_000 });
    const read = this.store.botTasks.find((x) => x.id === m.taskId);
    const name = read ? `“${read.title}”` : "other work";
    const tree = (await git(["rev-parse", "--verify", "-q", `${m.commit}^{tree}`])).stdout.trim();
    const dir = read?.threadId ? this.store.threads.find((x) => x.id === read.threadId)?.worktree?.path : undefined;
    const now = dir && existsSync(dir) ? await this.treeNow(dir) : undefined;
    const note = now && tree && now !== tree ? `${name} changed after this read it, so this says nothing of what changed since.` : undefined;
    const no = (why: string, needs?: string) => ({ why, ...(needs ? { needs } : {}), ...(note ? { note } : {}) });
    // On a server nothing goes into a folder: the other piece's own branch has to be on the remote first.
    if (this.server) return read && !read.pushed ? no(`It was made on top of ${name}, which isn't pushed yet. Push that first.`, read.id) : note ? { note } : {};
    // In your folder already: as that very commit, or as one with the same files.
    if ((await git(["merge-base", "--is-ancestor", m.commit, "HEAD"])).code === 0) return note ? { note } : {};
    if (tree && (await git(["log", "-500", "--format=%T", "HEAD"])).stdout.split("\n").includes(tree)) return note ? { note } : {};
    if (read?.landed) return no(`${name} was rewritten after this read it, so landing this would bring the older version back. Have it checked again, then land that.`);
    if (!read || !dir) return no(`It was made on top of ${name}, whose session is gone before it landed, and landing this would bring that in too. Merge its branch yourself if you want both.`);
    return no(`It was made on top of ${name}, which isn't in your folder yet. Land that first.`, read.id);
  }
  /**
    What a commit made for another copy leaves out: files that go through a filter of the repository's that doesn't run here (own-git.ts).
    Kept as they stand they would land in your history as they never should be, unencrypted say. They stay in this copy, for its own Land.
  */
  private async leaving(dir: string): Promise<string[]> {
    const out = filtersOut(dir);
    if (!out.length) return [];
    const fresh = (await run("git", ["ls-files", "-c", "-o", "--exclude-standard", "-z"], { cwd: dir, env: this.env, timeout: 60_000, maxBuffer: 256 * 1024 * 1024 })).stdout.split("\0").filter(Boolean);
    return [...(await through(dir, out, fresh))].map((p) => `:(exclude,literal)${p}`);
  }
  /** The tree of a copy's files as they are now, committed or not, its index left as it is; "" when git can't say. */
  private async treeNow(dir: string): Promise<string> {
    const tmp = mkdtempSync(join(tmpdir(), "lc-tree-"));
    const git = (args: string[]) => run("git", [...NO_HOOKS, ...args], { cwd: dir, env: { ...this.env, GIT_INDEX_FILE: join(tmp, "index"), GIT_TERMINAL_PROMPT: "0" }, input: "", timeout: 60_000 });
    try {
      if ((await git(["read-tree", "HEAD"])).code !== 0 || (await git(["add", "-A", "--", ".", ...(await this.leaving(dir))])).code !== 0) return "";
      return (await git(["write-tree"])).stdout.trim();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  /** Whose name goes on a commit made here (land.ts signerOf). */
  private signer(cwd: string) {
    return signerOf(cwd, this.env);
  }

  /**
    What a copy holds that isn't committed, committed on its own branch with the work's title (Land). When another copy was made
    from this work as it stood (workOf), that very commit goes first, so what the other copy has of it is the same commit in your
    folder: landed as a commit of its own, the two would meet as two changes of the same lines.
  */
  private async commitCopy(task: BotTask, git: (args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>) {
    const st = await git(["status", "--porcelain"]);
    if (st.code !== 0 || !st.stdout.trim()) return;
    await git(["add", "-A"]);
    if (task.handed && /^[0-9a-f]{40,64}$/.test(task.handed)) {
      const head = (await git(["rev-parse", "HEAD"])).stdout.trim();
      if (head && (await git(["merge-base", "--is-ancestor", head, task.handed])).code === 0) await git(["reset", "-q", "--soft", task.handed]);
      if ((await git(["diff", "--cached", "--quiet"])).code === 0) return;
    }
    const c = await git(["commit", "--no-verify", "-m", task.title]);
    if (c.code !== 0) throw new Error(`Its copy's changes couldn't be committed: ${(c.stderr || c.stdout).trim().split("\n").slice(-2).join(" ")}`);
  }

  /** How a work session is tagged: whose it is and which work, and for a group's, the group (and that it is the helper's). */
  private workTag(b: Bot, task: BotTask): NonNullable<Thread["work"]> {
    const whose = { ...(task.groupId ? { groupId: task.groupId } : {}), ...(task.planIn ? { planIn: task.planIn } : {}) };
    if (task.helper) return { botId: b.id, taskId: task.id, helper: true, ...whose };
    return { botId: b.id, taskId: task.id, ...(b.limit === "reads" || task.reads ? { reads: true as const } : {}), ...whose };
  }

  /** Whether a work session has this work's brief: the bot's message on its timeline, or waiting in its queue. */
  briefed(t: Thread, taskId: string) {
    return Boolean(t.queue?.some((q) => briefOf(q.from, taskId))) || this.store.timeline(t.id).some((x) => x.kind === "user" && briefOf(x.from, taskId));
  }

  /** Sends a work session its brief, once its copy is set up; never twice, and not while its group is stopped. */
  async brief(taskId: string) {
    const task = this.store.botTasks.find((x) => x.id === taskId);
    if (!task?.threadId || task.state !== "working" || task.held) return;
    const t = this.store.threads.find((x) => x.id === task.threadId);
    if (!t) return;
    const b = this.store.bot(task.botId);
    if (!t.work) this.store.patchThread(t.id, { work: this.workTag(b, task) });
    await this.a.setup(t.id)?.catch(() => {});
    const now = this.store.threads.find((x) => x.id === t.id);
    const still = this.store.botTasks.find((x) => x.id === taskId);
    // Ended meanwhile (archived, stopped, its bot deleted): a brief now would start a turn nobody asked for.
    if (!now || now.archived || this.briefed(now, taskId) || still?.state !== "working" || still.held) return;
    // Its group held meanwhile (Stop, or the count of messages between bots): held with it, so Go on briefs it.
    if (!this.groups.mayGo(still) || !this.asks.mayStart(still)) return void this.store.putTask({ ...still, held: true });
    // Named by its work, so a helper's session told a second piece knows it from the first.
    // A plan's brief is its lead's words, whoever does the work.
    void this.runtime.sendAs(t.id, task.brief, { kind: "bot", botId: task.planIn ?? b.id, taskId: task.id }).catch((e) => console.error("[bots] brief", e));
    if (task.groupId) this.groups.between(task.groupId, 1);
    if (task.planIn) this.asks.between(task.planIn, 1);
  }

  /**
    Work held by a Stop goes on (a group's or a chat's Go on): a session cut off mid-turn is told to carry on, one never briefed is
    briefed, one that ended meanwhile ends now.
  */
  carryOnHeld(tasks: BotTask[]) {
    // Held work, and any working that never got its brief (held between its start and its brief).
    for (const task of tasks.filter((x) => x.held || x.state === "working")) {
      const { held: _h, ...rest } = task;
      const now = task.held ? this.store.putTask(rest) : task;
      if (now.state !== "working" || !now.threadId) continue;
      const t = this.store.threads.find((x) => x.id === now.threadId);
      if (!t) continue;
      const last = this.store.timeline(t.id).findLast((x) => x.kind === "turn");
      if (!this.briefed(t, now.id)) void this.brief(now.id).catch((e) => console.error("[bots] brief", e));
      else if (!task.held) continue;
      else if (!this.runtime.isRunning(t.id) && (t.stopped || (last?.kind === "turn" && last.status === "stopped"))) {
        void this.runtime
          .sendAs(t.id, GO_ON, { kind: "bot", botId: now.planIn ?? now.botId, taskId: now.id })
          .then(() => this.runtime.releaseQueue?.(t.id))
          .catch((e) => console.error("[bots] go on", e));
      }
      // A queue its Stop kept (the person wrote to it, or a brief waited behind a turn) goes now: nothing else would send it.
      else if (t.queue?.length) this.runtime.releaseQueue?.(t.id);
      else this.endIfOver(now);
    }
  }

  /** Files with changes not committed in a folder, which a copy made now doesn't have. */
  async uncommitted(folder: string) {
    // The project's own folder only, also when it is a folder of a bigger repository.
    const r = await run("git", ["status", "--porcelain", "--untracked-files=all", "--", "."], { cwd: folder, env: this.env, timeout: 30_000 });
    return r.code === 0 ? r.stdout.split("\n").filter((l) => l.trim()).length : 0;
  }

  /** Whether a folder's repository has a commit a copy can be made from. */
  async commits(folder: string) {
    if (!existsSync(folder)) return false;
    const r = await run("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: folder, env: this.env, timeout: 30_000 });
    return r.code === 0;
  }

  /**
    A bot's own chat out of plan, with something waiting to be heard, asked or said there, is free again once its reset passed
    (bot-wakes.ts tick): nothing else would look at it, as only a due routine does. With no reset known it is tried an hour on (clearLimit).
  */
  freeLimits(now = Date.now()) {
    // What waits behind work that ran out of plan goes on once its bot can work again (outOfPlan), and so does another bot's that waited for
    // the folder it was in: nothing else would look.
    if (this.store.botTasks.some((x) => x.state === "working" && this.store.bots.some((b) => b.id === x.botId && this.outOfPlan(b, x, now)))) this.pump();
    for (const b of this.store.bots) {
      if (b.retired || b.lives || b.paused || this.holdsBot(b.id)) continue;
      const chat = this.store.threads.find((t) => t.id === b.threadId);
      if (chat?.status !== "limited" || this.runtime.isRunning(chat.id)) continue;
      const items = this.store.timeline(chat.id);
      // A hello waits for a reset that was named. An empty balance has none, and trying it by the hour would only fail (owed).
      const hello = b.owesHello && chat.limit?.until !== undefined && !helloSpent(items);
      if (!hello && !this.asks.waitsFor(b.id) && !this.apps.waits(b.id) && !this.installs.waits(b.id) && !this.desks.waits(b.id) && !items.some((x) => x.kind === "result" && !x.heard)) continue;
      if (!this.runtime.clearLimit?.(chat.id, now)) continue;
      this.deliver(b.id);
    }
  }

  /* Ends and results. */

  /** A thread's hold ended: a work session may have ended, a chat may be free to hear what came back, a line may move on. */
  idle(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    const left = this.endsAfter.get(threadId);
    if (this.endsAfter.delete(threadId) && left === t?.turns) this.endLeft(threadId);
    // A seat's last words go to its group's chat first, then the bot hears what waits.
    if (t?.seat !== undefined) this.groups.seatIdle(t);
    // A run a restart cut, carried on here, is marked from that turn before anything else is given.
    if (t?.bot !== undefined) this.wakes.idle(threadId);
    // A turn went well, so its tool's sign-in works again: routines that stopped for it go on.
    if (t?.status === "done" && this.store.botRoutines.some((r) => r.stopped?.signIn)) {
      const turn = this.store.timeline(t.id).findLast((x) => x.kind === "turn");
      if (turn) this.wakes.signedInAgain({ agent: t.agent, at: turn.at });
    }
    // Before its backup is looked at, which would say the hello.
    if (t?.bot !== undefined) this.helloFailed(t);
    // Its chat free, it may move to its backup model, or back.
    if (t?.bot !== undefined) (this.landed(t), this.backup.look(t.bot));
    // Its chat out of plan, or asking the person: who waits for its answer beside others' hears those now.
    if (t?.bot !== undefined) this.asks.late(t.bot);
    if (t?.bot !== undefined) this.deliver(t.bot);
    else if (t?.work) {
      const task = this.store.botTasks.find((x) => x.id === t.work!.taskId && x.threadId === t.id);
      if (task?.state === "working" && !task.held) this.endIfOver(task);
      // Out of plan, it may be the last of its plan that went on: the lead hears what is back.
      if (task && t.status === "limited") this.plans.halted([task]);
    }
    this.pump();
  }

  /**
    How a work session stands, if it has ended: done, failed or stopped. Waiting on the person, out of plan, or asking isn't
    an end; a Reviewer's block is (done), as the person reads that in the session.
  */
  private over(task: BotTask): Ended | null {
    const t = this.store.threads.find((x) => x.id === task.threadId);
    if (!t || this.going.has(t.id) || task.held) return null;
    if (this.runtime.isRunning(t.id) || this.api?.working(t.id)) return null;
    // The internet went as it worked: it goes on by itself when the line is back (offline.ts), so it hasn't ended.
    if (this.runtime.waitsForLine?.(t.id)) return null;
    if (this.stopping.has(task.id)) return "stopped";
    // One that failed before its first turn ran (its tool gone, its folder gone) has ended too.
    if (!t.turns) return t.status === "error" ? "failed" : null;
    // A helper's session told a later piece of work: how it stands says nothing of that work until its brief has had a turn.
    const from = this.fromBrief(task, t);
    if (from === null) return null;
    const last = this.store.timeline(t.id).findLast((x) => x.kind === "turn");
    // A stop decides before what it left: a message it kept waits for the person, and its agents end with the work (end).
    if (t.stopped || (last?.kind === "turn" && last.status === "stopped")) return "stopped";
    // A team of its whose work isn't in yet waits on the person: that is an open question, not an end.
    if (stillGoes(t) || t.teamAsks || t.queue?.length) return null;
    if (t.status === "error") return "failed";
    if (t.status === "done" || t.status === "idle") return "done";
    if (t.status === "waiting" && t.held === "review") return "done";
    return null;
  }

  endIfOver(task: BotTask) {
    const how = this.over(task);
    if (how) this.end(task, how);
  }

  /**
    For a group's helper, whose one session is sent more than one piece of work: the turn this work's brief began, null while it
    hasn't begun one (or no turn has run since). Anyone else's session is all its work's: 0.
  */
  private fromBrief(task: BotTask, t: Thread): number | null {
    if (!task.helper) return 0;
    const items = this.store.timeline(t.id);
    const mine = items.find((x) => x.kind === "user" && x.from?.kind === "bot" && x.from.taskId === task.id);
    if (!mine) return null;
    const last = items.findLast((x) => x.kind === "turn");
    return last && last.turn >= mine.turn ? mine.turn : null;
  }

  /**
    Ends a piece of work: its result in the bot's chat first (put once: its id is the task's, and one there already is kept as
    it is), then the task, then the chat is given it when free. `said`: what the result says in place of the session's words.
  */
  end(task: BotTask, how: Ended, said?: string) {
    this.stopping.delete(task.id);
    if (how === "stopped") this.endLeft(task.threadId);
    // What came back is its bot's to hear; a plan's piece, the lead's, whoever did it.
    const b = this.store.bots.find((x) => x.id === (task.planIn ?? task.botId));
    const t = task.threadId ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
    // A helper's session holds its earlier work too: only what came from this work's brief on is this work's.
    const from = t ? (this.fromBrief(task, t) ?? Infinity) : 0;
    const items = t ? this.store.timeline(t.id).filter((x) => x.turn >= from) : [];
    // A group's work comes back to the group's chat, never to the lead's own; an ended group's chat is closed and hears nothing.
    const group = task.groupId ? this.store.botGroups.find((g) => g.id === task.groupId) : undefined;
    const chatId = task.groupId ? (group && !group.ended ? group.threadId : undefined) : b && !b.retired ? b.threadId : undefined;
    if (chatId && this.store.threads.some((x) => x.id === chatId)) {
      // Tried again after it got stuck, how it went now is a row of its own.
      const id = `res_${task.id}${task.again ? `_${task.again}` : ""}`;
      const stuck = this.stuck.said(task.id);
      const had = this.store.timeline(chatId).find((x) => x.id === id);
      if (!had) {
        const files = filesOf(items);
        const text = said ?? stuck ?? (how === "gone" ? "Its session was deleted before it ended." : lastWords(items));
        const chat = this.store.thread(chatId);
        const facts = how === "done" && !said ? doneFacts(items, { brief: task.brief, words: text, changed: files?.count ?? 0, reads: t?.work?.reads || b?.limit === "reads" }) : [];
        this.store.putItem(chatId, { kind: "result", id, turn: chat.turns, at: Date.now(), taskId: task.id, title: task.title, state: how, text, ...(files ? { files } : {}), ...(facts.length ? { facts } : {}), ...(stuck ? { stuck: true as const } : {}), ...(task.helper ? { helper: true as const } : {}) });
      }
    }
    if (how === "done" && !task.helper) this.stuck.settle(task.botId);
    const now = this.store.botTasks.find((x) => x.id === task.id) ?? task;
    const { after: _a, held: _h, ask: _q, making: _m, ...rest } = now;
    this.store.putTask({ ...rest, state: how, endedAt: now.endedAt ?? Date.now() });
    if (task.threadId) this.runtime.rest?.(task.threadId);
    // A group's work is heard by the group's lead as it is now, whichever bot did it.
    if (task.groupId) {
      this.groups.planEnded(now);
      if (group && !group.ended) this.deliver(this.store.botGroup(group.id).leadId);
    } else {
      if (task.planIn) this.plans.pieceEnded(now);
      if (b) this.deliver(b.id);
    }
  }

  /** Ends the agents work that was stopped left behind its turn: they would go on using the person's plan and changing the copy, with nobody to hear them. */
  private endLeft(threadId: string | undefined) {
    const t = threadId ? this.store.threads.find((x) => x.id === threadId) : undefined;
    // Its stopped turn still winds down: once that has ended (idle).
    if (t && this.runtime.isRunning(t.id)) this.endsAfter.set(t.id, t.turns);
    else if (t && stillGoes(t)) void this.runtime.endAgents?.(t.id).catch((e) => console.error("[bots] agents", e));
  }

  /** Sessions of work that ended while its stopped turn wound down, by that turn: what it left ends after it (endLeft), and nothing of a later turn, which is the person's. */
  private endsAfter = new Map<string, number>();

  /**
    What came back and wasn't heard yet goes to the bot's model in one turn, when its chat is free (the runtime says when:
    nothing runs or asks there, nothing of the person's waits, within its cap). Marked heard as that turn begins. Never while paused.
    A turn that ends failed or out of plan with nothing said or done in it heard nothing: what it carried is not heard again.
    While the chat's last turn failed or is out of plan it isn't tried by itself, so a turn that fails can't loop: what waits
    goes after the chat's next turn that ends well, or `again`, as the engine starts and as the bot is turned on again.
  */
  deliver(botId: string, again = false) {
    const b = this.store.bots.find((x) => x.id === botId);
    // A bot that moved away is the other computer's to give turns to; nothing new starts while the engine goes down.
    if (!b || b.paused || b.retired || b.lives || this.goingDown || this.pause.holds(b.id)) return false;
    if (this.asks.unsettled(b.id) || this.asks.starting) return false;
    // One turn at a time for each bot: what came back waits while the bot speaks in any chat of its own (its own, the groups
    // it leads, its seats), and its own chat goes before its groups'. The person's message never waits for this.
    if ([b.threadId, ...this.groups.chatsOf(b.id)].some((id) => this.runtime.isRunning(id))) return false;
    // A turn a restart cut that waited behind another of the bot's goes first: it was the bot's before anything that came since.
    if (this.carryDeferred(b.id)) return true;
    // Its hello is what its chat begins with.
    if (b.owesHello && this.owed(b)) return true;
    // Then that what the person just picked a model for is made: they pressed, and wait to be told.
    if (this.main.tell(b)) return true;
    if (this.deliverIn(b, b.threadId, again)) return true;
    // Then what came of its cards about apps, which the person pressed and may wait to hear of.
    if (this.apps.give(b, again)) return true;
    // And of what they had it install.
    if (this.installs.give(b, again)) return true;
    // And what they did on its computer, once they handed it back.
    if (this.desks.give(b, again)) return true;
    // Then a routine's or a wait's run, in its own chat, before group work.
    if (this.wakes.give(b)) return true;
    // Then what other bots wrote to it, or answered.
    if (this.answersLeft(b) || this.asks.wake(b.id, again)) return true;
    if (!this.groupsOn) return false;
    // In a group it leads: what came back, then answers and asks; in one it doesn't, answers and asks in its seat.
    for (const g of this.groups.ofLead(b.id)) if (g.state !== "held" && (this.deliverIn(b, g.threadId, again, g) || this.groups.wake(b.id, g, again))) return true;
    for (const g of this.groups.memberOf(b.id)) if (this.groups.wake(b.id, g, again)) return true;
    return false;
  }

  /** Bots' own chats whose turn the last stop of the engine cut before it said or did anything (start). */
  private left = new Set<string>();
  /**
    What the person said into such a turn goes with what that turn was for, as that is given again (runtime.ts). It has a turn of its
    own where that never comes (its routine was turned off meanwhile), and before a turn whose words another bot reads.
  */
  private answersLeft(b: Bot): boolean {
    const chat = this.left.has(b.threadId) ? this.store.threads.find((t) => t.id === b.threadId) : undefined;
    if (!chat) return false;
    const went = this.wentNowhere(chat.id, chat.turns) && leftUnheard(this.store.timeline(chat.id), chat.turns + 1, chat.freshAfter).length > 0;
    if (went && this.runtime.goOn?.(chat.id, "(Liner Code restarted while you worked.)")) return this.left.delete(chat.id);
    // Something else ran there since, with those words or after them.
    if (!went) this.left.delete(chat.id);
    return false;
  }

  /** The next cut turn of the bot that waited (deferred) carries on, if one still may; those that may not are let go. */
  private carryDeferred(botId: string) {
    const list = this.deferred.get(botId);
    while (list?.length) {
      const id = list.shift()!;
      if (!list.length) this.deferred.delete(botId);
      if (this.runtime.carryLater?.(id)) return true;
    }
    return false;
  }
  /** Whether a chat's cut turn still waits to carry on (deferred). */
  carriesLater(threadId: string) {
    return [...this.deferred.values()].some((l) => l.includes(threadId));
  }

  /** What came back to one chat of the bot and wasn't heard yet, given in one turn there (deliver). */
  private deliverIn(b: Bot, chatId: string, again: boolean, group?: BotGroup) {
    const botId = b.id;
    const chat = this.store.threads.find((t) => t.id === chatId);
    if (!chat) return false;
    // After a turn that failed only what another bot's message waits on is tried, so one failure there doesn't hold up a chain.
    const failed = !again && chat.status === "error";
    if (!again && (chat.status === "limited" || (failed && group))) return false;
    const batch = this.batchIn(this.store.timeline(chatId).filter((x): x is Result => x.kind === "result" && !x.heard), Boolean(group), failed);
    if (!batch) return false;
    const { list: waiting, plan, ask, chain } = batch;
    if (ask && this.answersLeft(b)) return true;
    const words = { tasks: this.store.botTasks, projectName: (id: string) => this.store.projects.find((p) => p.id === id)?.name };
    const prompt = group
      ? groupResultPrompt(waiting, { ...words, name: this.namer(chatId), holdsLanded: (id) => this.groups.holdsLanded(this.store.botTasks.find((x) => x.id === id)), earlier: this.groups.earlier(group.id, waiting.map((r) => r.taskId)), who: (id) => this.groups.whoDid(id) })
      : plan
        ? planResultPrompt(waiting, { ...words, name: this.namer(chatId), who: (id) => this.plans.whoDid(id), more: this.plans.stillOut(plan) })
        : resultPrompt(waiting, { ...words, ...(ask ? { owes: this.asks.owesFor(ask, waiting.length) } : {}) });
    const ends = (end: { turn: number; status: string } | null) => {
      // In a group chat, a turn cut by the group's Stop or by a hand-over to a new lead heard nothing: what it carried is given
      // again (after Go on, or to the new lead) whatever it said before it was cut.
      // So did one of a plan's cut by the chat's Stop, or one hearing work started to answer another bot, whichever way it was cut.
      // The person's own Stop is not such a cut: they saw it come. One that Pause all cut before a word was (givesAgain).
      this.hearing.delete(chatId);
      if (chain) for (const r of waiting) this.marksHearing(r.taskId, undefined);
      const cut = Boolean(group && end?.status === "stopped") || Boolean((plan || chain) && this.asks.cutShort(chatId, end)) || Boolean(ask && this.asks.workHeardEnd(ask.id, chatId, end)) || this.pause.gaveBack(chatId, end);
      if (end && !cut && end.status !== "error" && end.status !== "limited") return;
      if (!this.store.threads.some((t) => t.id === chatId)) return;
      const items = this.store.timeline(chatId);
      // It wrote or did something: the model had them, so they are never given twice.
      if (end && !cut && items.some((x) => x.turn === end.turn && ((x.kind === "text" && x.text.trim()) || x.kind === "tool"))) return;
      for (const r of waiting) {
        const now = items.find((x) => x.id === r.id);
        if (now?.kind !== "result" || !now.heard) continue;
        // The turn it was given in stays on it, for what asks whether that turn's come again (comesAgain).
        const { heard: _h, ...back } = now;
        this.store.putItem(chatId, back);
      }
      // The chat's lead now (a new one after a hand-over) hears them once the chat is free; a held group waits for Go on.
      // Out of plan and on its backup by now, the bot hears them there: that move looked for them before they were given back.
      const lead = cut || end?.status === "limited" ? this.store.threads.find((t) => t.id === chatId)?.bot : undefined;
      if (lead) this.deliver(lead);
    };
    return this.runtime.wakeBot(chatId, {
      prompt,
      from: { kind: "wake", botId, why: "result", taskId: waiting[0].taskId },
      begins: () => {
        let given = 0;
        for (const r of waiting) {
          const now = this.store.timeline(chatId).find((x) => x.id === r.id);
          if (now?.kind === "result" && !now.heard) {
            this.store.putItem(chatId, { ...now, heard: true, heardIn: this.store.thread(chatId).turns + 1 });
            given++;
          }
        }
        // Each result given to the lead is one message between bots in its group.
        if (group && given) this.groups.between(group.id, given);
        // So is each of a plan's, in the lead's chat.
        if (plan) (this.hearing.set(chatId, plan.id), this.asks.between(plan.botId, given));
        if (ask) this.asks.workHeard(ask.id, chatId);
        // Work of a chain: the turn that hears it goes on with that chain.
        if (chain) for (const r of waiting) this.marksHearing(r.taskId, `${chatId}:${this.store.thread(chatId).turns + 1}`);
        if (plan || ask || chain) this.asks.settling(botId);
      },
      ended: (end) => {
        if (plan || ask || chain) this.asks.settled(botId, chatId, end, () => ends(end));
        else ends(end);
      },
    });
  }
  /**
    Whether the last turn of a bot's own chat got nowhere, as the engine went before that turn said or did anything. Its tool may never
    have had what the turn was given (results, what came of a card about an app, a run's words, the hello), and "Continue" says nothing
    of that: it is given again as the engine starts (start). Not one the person or Pause all stopped, or Liner as stuck; nor after three
    such turns in five minutes, so one that brings the engine down can't loop.
  */
  wentNowhere(chatId: string, turn: number): boolean {
    const items = this.store.bots.some((b) => b.threadId === chatId) && this.store.threads.some((t) => t.id === chatId) ? this.store.timeline(chatId) : [];
    // One with a length was ended by someone, or by a copy of the bot that was made in the middle of it (bot-copy.ts).
    const nowhere = items.filter((x) => x.kind === "turn" && x.status === "stopped" && x.seconds === undefined && !begun(items, x.turn));
    if (nowhere.at(-1)?.turn !== turn || items.findLast((x) => x.kind === "turn")?.turn !== turn) return false;
    return !this.asks.stopHeard(chatId, turn) && !this.pause.cutTurn(chatId, turn) && nowhere.filter((x) => Date.now() - x.at < 5 * 60_000).length < 3;
  }
  /** Whether the engine went in three of a chat's turns in five minutes: what is given again each time it starts would go on so without end. */
  diesIn(chatId: string): boolean {
    return this.store.timeline(chatId).filter((x) => x.kind === "turn" && x.status === "stopped" && x.seconds === undefined && Date.now() - x.at < 5 * 60_000).length >= 3;
  }
  /** Whether such a turn was for something that is given again whole as the engine starts, so nothing else carries it on. */
  private goesWhole(chatId: string, turn: number) {
    return this.wentNowhere(chatId, turn) && (this.unheard(chatId, turn).length > 0 || this.apps.gave(chatId, turn) || this.installs.gave(chatId, turn) || this.desks.gave(chatId, turn) || this.wakes.goesWhole(chatId, turn) || this.helloCut(chatId, turn) || this.lookCut(chatId, turn) !== undefined || this.main.saidNothing(chatId, turn));
  }
  /** Whether such a turn was the bot's hello, by the turn it was to say it in: a chat nobody ever wrote in may as well have had another bot's message or a card's outcome in it. What the person said into such a turn is told it again with the hello (runtime.ts). */
  private helloCut(chatId: string, turn: number) {
    if (!this.store.bots.some((b) => b.threadId === chatId && b.helloIn === turn) || !this.wentNowhere(chatId, turn)) return false;
    const items = this.store.timeline(chatId);
    const left = new Set<Item>(leftUnheard(items, turn + 1));
    return neverSpoke(items.filter((x) => !left.has(x)));
  }
  /** What such a turn was to look at again, as the person had pressed (lookAgain). */
  private lookCut(chatId: string, turn: number) {
    return this.wentNowhere(chatId, turn) ? this.store.timeline(chatId).find((x) => (x.kind === "botfacts" || x.kind === "result") && x.askedIn === turn) : undefined;
  }
  /** The results such a turn was given. */
  private unheard(chatId: string, turn: number): Result[] {
    return this.wentNowhere(chatId, turn) ? this.store.timeline(chatId).filter((x): x is Result => x.kind === "result" && x.heard === true && x.heardIn === turn) : [];
  }
  /** Marks the turn that hears how a piece of a chain ended (BotTask.hearing), or that none does. */
  private marksHearing(taskId: string, turn: string | undefined) {
    const task = this.store.botTasks.find((x) => x.id === taskId);
    if (!task) return;
    const { hearing: _h, ...rest } = task;
    this.store.putTask(turn ? { ...rest, hearing: turn } : rest);
  }

  /** What Pause all holds of a bot, where this engine has it (bot-pause.ts): nothing of it goes by itself then, a plan's or a message's either. */
  holdsBot(botId: string | undefined): boolean {
    const pause = (this as unknown as { pause?: { holds?(id: string): boolean } }).pause;
    return botId !== undefined && Boolean(pause?.holds?.(botId));
  }
  /** Whether all bots are paused: the person's presses that would start work say so. */
  allPaused(): boolean {
    return Boolean((this as unknown as { pause?: { on?: boolean } }).pause?.on);
  }
  /** Whether a Stop, or the count, in some bot's chat holds the work of a session: then only Go on there carries it on, whatever else would (bot-pause.ts, Resume). */
  stopHolds(t: Pick<Thread, "id" | "work">): boolean {
    const task = t.work && this.store.botTasks.find((x) => x.id === t.work!.taskId && x.threadId === t.id);
    return Boolean(task && !this.asks.mayStart(task));
  }
  /**
    Whether a chat's running turn is one whose words or work are given again when it is cut (a message, an answer, a plan's results; what
    came back, or came of a card about an app, while nothing was said or done with it, as its tool may still be starting): Pause all doesn't
    carry such a turn on as well, or it would answer twice.
  */
  givesAgain(chatId: string): boolean {
    const turn = this.store.threads.find((t) => t.id === chatId)?.turns;
    if (turn === undefined || this.runtime.personSpoke(chatId)) return false;
    if (this.hearing.has(chatId) || this.asks.turnWas(chatId, turn)) return true;
    const items = this.store.timeline(chatId);
    return !begun(items, turn) && (this.apps.gave(chatId, turn) || this.installs.gave(chatId, turn) || this.desks.gave(chatId, turn) || this.main.saidNothing(chatId, turn) || items.some((x) => x.kind === "result" && x.heard === true && x.heardIn === turn));
  }

  /**
    Whether what a turn of a bot's chat that ran out of plan was for needs no "Continue": it is given again (what it carried, where nothing
    was said or done), or its words were another bot's, which has them or asks again, or it was a run that goes again as that run, or its hello. Never one with the person's own words in it, which
    nothing else gives again, nor one cut as it told them of something. Asked before that turn's end is seen to, and long after (bot-backup.ts, resumeLimited).
  */
  comesAgain(chatId: string, turn: number): boolean {
    const items = this.store.timeline(chatId);
    if (items.some((x) => x.turn === turn && x.kind === "user" && !x.from)) return false;
    if (this.asks.owed(chatId, turn) || this.wakes.goesAgain(chatId, turn) || this.helloOut(chatId, turn) || this.main.saidNothing(chatId, turn)) return true;
    return !begun(items, turn) && (this.asks.turnWas(chatId, turn) || items.some((x) => x.kind === "result" && x.heardIn === turn));
  }

  /** Whether a bot's own chat now hears what came back from a plan of its (bot-asks.ts stop). */
  hearsPlan(chatId: string) {
    return this.hearing.has(chatId);
  }

  /**
    Which of the results waiting in a chat one turn hears: a group's, all of them. In a bot's own chat, those of its own work
    first; then those of work it started to answer another bot's message, whose words are that answer, while that chain isn't
    stopped; then those of work it started in a chain, by chain; then a plan's, together (bot-plan.ts ready). `failed`: its last
    turn failed, so only what another bot waits on is tried.
  */
  private batchIn(waiting: Result[], group: boolean, failed = false): { list: Result[]; plan?: BotPlan; ask?: BotAsk; chain?: NonNullable<BotTask["chain"]> } | undefined {
    if (group) return waiting.length ? { list: waiting } : undefined;
    const task = (r: Result) => this.store.botTasks.find((x) => x.id === r.taskId);
    const own = waiting.filter((r) => !this.plans.planOf(task(r) ?? {}) && !this.asks.waitsOn(task(r)) && !task(r)?.chain);
    if (own.length && !failed) return { list: own };
    for (const r of waiting) {
      const ask = this.asks.waitsOn(task(r));
      if (ask && !this.asks.held(ask.origin)) return { list: waiting.filter((x) => task(x)?.askId === ask.id), ask };
    }
    if (failed) return undefined;
    for (const r of waiting) {
      const chain = this.asks.waitsOn(task(r)) ? undefined : task(r)?.chain;
      if (chain && !this.asks.held(chain.origin)) return { list: waiting.filter((x) => !this.asks.waitsOn(task(x)) && task(x)?.chain?.origin === chain.origin && Boolean(task(x)?.chain?.woke) === Boolean(chain.woke)), chain };
    }
    return this.plans.ready(waiting);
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

  /** Whether a project is being removed now: nothing starts in it meanwhile (bot-groups.ts asks too). */
  isProjectGoing(projectId: string) {
    return this.projectsGoing.has(projectId);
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
    // A home no bot names (a crash while one was made or deleted) goes, with whatever is in it. Not one whose bot an older version of
    // Liner Code left out as it saved: its chat is all there is of it.
    for (const p of store.projects.filter((x) => x.kind === "bot" && !store.botHomesKept.includes(x.id) && !store.bots.some((b) => b.projectId === x.id && !b.retired))) {
      for (const t of store.threads.filter((x) => x.projectId === p.id)) {
        store.removeThread(t.id);
        store.emit({ type: "thread.removed", id: t.id });
      }
      store.removeProject(p.id);
    }
    for (const b of store.bots.filter((x) => x.retired && !store.threads.some((t) => t.work?.botId === x.id))) this.forgetBot(b.id);
    // Before anything below gives a chat a turn: what a turn cut at its very start was given goes again with the rest.
    const again = new Set<string>();
    const look = new Map<string, string>();
    for (const b of store.bots.filter((x) => !x.retired && !x.lives)) {
      const t = store.threads.find((x) => x.id === b.threadId);
      if (!t || this.runtime.isRunning(t.id)) continue;
      // Such a turn doesn't carry on, so what the person wrote while it went would wait in the queue for good, and hold up what is given again.
      if (this.goesWhole(t.id, t.turns)) again.add(t.id);
      if (store.settings.continueAfterRestart !== false && this.wentNowhere(t.id, t.turns)) this.left.add(t.id);
      for (const { heard: _h, heardIn: _i, ...back } of this.unheard(t.id, t.turns)) store.putItem(t.id, back);
      // The press that made it was the yes to its hello, which it never got to say.
      if (store.settings.continueAfterRestart !== false && !b.owesHello && this.helloCut(t.id, t.turns)) store.putBot({ ...b, owesHello: true });
      // So was the press on Look again. Its row is as it was before, so the person can press it where the bot isn't given it by itself.
      const at = this.lookCut(t.id, t.turns);
      if (at?.kind === "botfacts" || at?.kind === "result") {
        store.putItem(t.id, { ...store.item(t.id, at.id), askedIn: undefined, ...(at.kind === "botfacts" ? { asked: undefined } : {}) } as Item);
        if (store.settings.continueAfterRestart !== false) look.set(b.id, at.id);
      }
    }
    this.apps.cutAtOnce();
    this.installs.cutAtOnce();
    this.wakes.cutAtOnce();
    // Group chats as they were: a chat whose group never came to be goes, a group whose lead is gone ends, a started plan has its work.
    this.groups.engineStarted();
    // A plan started before the engine stopped has its work, and messages between bots cut mid-turn are asked or heard again.
    this.plans.engineStarted();
    this.asks.engineStarted();
    // Paused as the engine stopped, and so still: work stays held (bot-pause.ts).
    this.pause.started(again);
    for (const task of store.botTasks.filter((x) => x.state === "working")) {
      const t = task.threadId ? store.threads.find((x) => x.id === task.threadId) : undefined;
      // Its session was never made: the engine stopped while its copy was being set up. It goes back in line and starts afresh.
      if (!t && task.making) {
        const { threadId: _t, startedAt: _s, held: _h, making: _m, ...rest } = task;
        store.putTask({ ...rest, state: "line" });
      } else if (!t) this.end(task, "gone");
      // Work its group's Stop holds stays held: Go on carries it on.
      else if (task.held) continue;
      // With groups off nothing carries a group's work on: it ends as its session stands, or as stopped, and never says it works.
      else if (task.groupId && !this.groupsOn) {
        this.endIfOver(task);
        const now = store.botTasks.find((x) => x.id === task.id);
        if (now?.state === "working") this.end(now, "stopped", OFF_ENDED);
      }
      else if (!this.briefed(t, task.id)) void this.brief(task.id).catch((e) => console.error("[bots] brief", e));
      else this.endIfOver(task);
    }
    // Stuck turns are looked at from the runtime's own beat, after a sleep is taken off their silence.
    this.runtime.onBeat = (now) => this.stuck.look(now);
    // No wake starts while there is no internet (runtime.ts wakeBot): what waited for it is given as it is back.
    this.runtime.onLine = () => {
      for (const b of [...this.store.bots]) this.deliver(b.id);
    };
    clearInterval(this.beating);
    this.beating = setInterval(() => {
      this.backup.lookAll();
      this.remind.look();
    }, 60_000);
    this.beating.unref?.();
    // Cards about apps as they really are now, before any turn hears of them; nothing is asked of Composio.
    this.apps.start();
    this.desks.start();
    // Runs cut by the restart are marked, missed ones joined or skipped, and the schedule ticks (bot-wakes.ts).
    this.wakes.start();
    // Before any chat is given a turn: which cards wait, and which pick is still to be told of (bot-main.ts).
    this.main.started();
    for (const b of store.bots) if (!b.retired && !b.lives) this.kit.knowsCustomers(b.id);
    for (const id of again) this.asks.freesQueue(id);
    for (const b of store.bots) {
      if (b.retired || b.lives) continue;
      if (look.has(b.id) && !b.paused && !this.pause.holds(b.id)) this.looksAgain(b, look.get(b.id)!);
      this.deliver(b.id, true);
    }
    this.pump();
    // Its customers on Telegram are read again, and what waits for a reply gets one.
    this.telegram.start();
  }

  /**
    A turn in its own chat ended: words of the bot's that say its work is landed, while nothing of it is, get that said beside them
    (bot-done.ts), once a turn. No turn starts for it: the bot is told with its next one, or when the person has it look again.
  */
  private landed(t: Thread) {
    const b = this.store.bots.find((x) => x.id === t.bot);
    if (!b || t.room !== undefined || t.seat !== undefined || t.status !== "done" || t.stopped) return;
    const items = this.store.timeline(t.id).filter((x) => x.turn === t.turns);
    if (items.some((x) => x.kind === "botfacts") || !items.some((x) => x.kind === "text")) return;
    const facts = landedFacts(items.flatMap((x) => (x.kind === "text" ? [x.text] : [])).join("\n"), b, this.store.botTasks);
    if (!facts.length) return;
    const work = this.store.botTasks.findLast((x) => x.botId === b.id && x.threadId);
    this.store.putItem(t.id, { kind: "botfacts", id: uid("it"), turn: t.turns, at: Date.now(), facts, ...(work?.threadId ? { threadId: work.threadId } : {}) });
    this.untold.set(t.id, facts);
  }
  /** Facts put beside a bot's words that it hasn't been given yet, by chat: they go with its next turn. */
  private untold = new Map<string, string[]>();
  private factsFor(threadId: string) {
    const facts = this.untold.get(threadId);
    this.untold.delete(threadId);
    return facts ? `(From Liner Code, about your last message. ${factsWords(facts)})` : undefined;
  }
  /** bots.lookAgain: the person has the bot look again at what it said, with the facts beside it. One turn, in its own chat. */
  lookAgain(p: { botId: string; item: string }): null {
    const b = this.live(p.botId);
    if (this.pause.on) throw new Error("All bots are paused. Resume them first.");
    if (b.paused) throw new Error(`${b.name} is paused. Turn it on first.`);
    const it = this.store.timeline(b.threadId).find((x) => x.id === p.item);
    const facts = it?.kind === "botfacts" || it?.kind === "result" ? it.facts : undefined;
    if (!it || !facts?.length) throw new Error("There's nothing to look at again there.");
    if (!this.looksAgain(b, p.item)) throw new Error(this.runtime.net?.now ? "There's no internet. Try again when it's back." : `${b.name} is busy, or waits for you. Try again in a moment.`);
    return null;
  }
  /** That one turn, and the turn it is on what it looks at: one the engine went in before the bot could look is given again (start). */
  private looksAgain(b: Bot, id: string) {
    const it = this.store.timeline(b.threadId).find((x) => x.id === id);
    if ((it?.kind !== "botfacts" && it?.kind !== "result") || !it.facts?.length) return false;
    const askedIn = this.store.thread(b.threadId).turns + 1;
    return this.runtime.wakeBot(b.threadId, { prompt: lookAgainWords(it.facts), from: { kind: "wake", botId: b.id, why: "hello" }, begins: () => (this.untold.delete(b.threadId), void this.store.putItem(b.threadId, it.kind === "botfacts" ? { ...it, asked: true, askedIn } : { ...it, askedIn })) });
  }

  /** bots.stopTask: work in line comes out of it; work going is stopped, and ends as stopped. */
  stopTask(p: { taskId: string }): BotTask {
    const task = this.store.botTasks.find((x) => x.id === p.taskId);
    if (!task) throw new Error("There's no such work.");
    this.here(task.botId);
    if (isEnd(task.state)) return task;
    if (task.held && !task.groupId) this.store.putTask({ ...task, held: undefined });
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

  private async landFacts(taskId: string): Promise<{ task: BotTask; t?: Thread; project?: Project; files: number; added: number; removed: number; onto?: string; can: boolean; why?: string; needs?: string; note?: string }> {
    const task = this.store.botTasks.find((x) => x.id === taskId);
    if (!task) throw new Error("There's no such work.");
    const t = task.threadId ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
    const project = this.store.projects.find((x) => x.id === task.projectId);
    const no = (why: string, more: Partial<{ files: number; added: number; removed: number; onto: string }> = {}) => ({ files: 0, added: 0, removed: 0, ...more, can: false, why });
    // Work done before the bot moved here: its session stayed on the computer it came from.
    if (task.on && !t) return { task, ...no(`Its session stayed on ${task.on}, so it lands there.`) };
    // Its copy holds the change it read, which is another session's to land.
    if (task.reads) return { task, ...(t ? { t } : {}), ...(project ? { project } : {}), ...no("It only read, so there is nothing to land.") };
    if (!t || !project) return { task, ...no("Its session is gone, so there is nothing to land.") };
    if (!t.worktree) return { task, t, project, ...no("It works in your folder already, so there is nothing to land.") };
    const copy = t.worktree.path;
    // What lands is all the copy has, also for a project in a folder of a bigger repository: count from the copy's top.
    const root = t.worktree.root ?? copy;
    if (!existsSync(copy)) return { task, t, project, ...no("Its copy isn't there any more.") };
    const onto = (await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: project.path, env: this.env })).stdout.trim() || undefined;
    // A merge, rebase or the like the person has open there is theirs to finish: landing would fail in it, and taking a failed
    // landing back (merge --abort) would take their merge back with it.
    const open = await midway(project.path, this.env);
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
    const left = await this.offBranch(root, t.worktree.branch);
    if (left) return { task, t, project, ...facts, can: false, why: left };
    const sub = await submoduleMoved(root, base, this.env);
    if (sub) return { task, t, project, ...facts, can: false, why: subWords(sub) };
    const mine = await untrackedIn(project.path, await arriving(root, base, this.env), this.env);
    if (mine) return { task, t, project, ...facts, can: false, why: replaceWords("Your folder", mine) };
    // Last, so it is the only thing in the way when it says so.
    const read = await this.heldByRead(task, project);
    return { task, t, project, ...facts, can: !read.why, ...read };
  }

  /**
    Why a copy can't land because it left its own branch, or nothing. Its branch is what merges: work committed on another
    branch, or on none, would stay behind while Land said it was in.
  */
  private async offBranch(root: string, branch: string): Promise<string | undefined> {
    const on = (await run("git", ["symbolic-ref", "-q", "HEAD"], { cwd: root, env: this.env })).stdout.trim().replace(/^refs\/heads\//, "");
    if (on === branch) return undefined;
    return `Its copy is on ${on || "no branch"}, not on its own, ${branch}, so its work there wouldn't come along. Bring that work onto ${branch} in ${root}, then land. Nothing changed.`;
  }

  /** bots.landing: what landing would put in your folder (on a server, push to the project's remote), and whether it can now. */
  async landing(p: { taskId: string }) {
    const { files, added, removed, can, why, onto, needs, note } = this.server ? await this.pushFacts(p.taskId) : await this.landFacts(p.taskId);
    return { files, added, removed, ...(onto ? { onto } : {}), can, ...(why ? { why } : {}), ...(needs ? { needs } : {}), ...(note ? { note } : {}) };
  }

  /**
    bots.land: the person pressed Land. What the copy has that isn't committed on its branch is committed there with the work's
    title, and that branch is merged into your folder's checkout. With no hooks, as a copy may have rewritten them. A conflict
    is taken back, never forced; your own uncommitted changes in other files stay, and in the same files git refuses and says
    which. The copy stays: its session goes on there.
  */
  async land(p: { taskId: string }) {
    if (this.server) return this.push(p.taskId);
    const f = await this.landFacts(p.taskId);
    if (!f.can || !f.t || !f.project) throw new Error(f.why ?? "It can't land now.");
    const { task, t, project } = f;
    const copy = t.worktree!.path;
    const root = t.worktree!.root ?? copy;
    this.landingNow.add(task.id);
    try {
      const by = await this.signer(root);
      const git = (cwd: string, args: string[]) => run("git", [...NO_HOOKS, ...args], { cwd, env: { ...this.env, ...by, GIT_TERMINAL_PROMPT: "0" }, input: "", timeout: 120_000, git: "land" });
      // Asked again before the commit, so a copy that left its branch since the check is left as it was too.
      const left = await this.offBranch(root, t.worktree!.branch);
      if (left) throw new Error(left);
      await this.commitCopy(task, (args) => git(root, args));
      const sha = (await git(root, ["rev-parse", "--short", "HEAD"])).stdout.trim();
      // Looked at again as committed: what the merge would bring is what counts now.
      const head = (await git(project.path, ["rev-parse", "HEAD"])).stdout.trim();
      const tip = (await git(root, ["rev-parse", "--verify", "-q", `${t.worktree!.branch}^{commit}`])).stdout.trim();
      const base = head && tip ? (await git(root, ["merge-base", tip, head])).stdout.trim() : "";
      if (!base) throw new Error("Its copy and your folder share no history, so it can't land. Nothing changed.");
      const sub = await submoduleMoved(root, base, this.env, tip);
      if (sub) throw new Error(subWords(sub));
      const theirs = await untrackedIn(project.path, await arriving(root, base, this.env, { head, tip }), this.env);
      if (theirs) throw new Error(replaceWords("Your folder", theirs));
      const merged = await git(project.path, ["merge", "--no-edit", "--no-verify", t.worktree!.branch]);
      if (merged.code !== 0) {
        const out = `${merged.stderr}\n${merged.stdout}`;
        const named = /would be overwritten by merge:\s*\n((?:\s+\S.*\n?)+)/.exec(out)?.[1]?.trim().split(/\s*\n\s*/).filter(Boolean);
        // git names your staged files there too, also ones the work doesn't touch: only those it changes are yours to see.
        const changes = new Set((await git(root, ["diff", "--name-only", "--no-renames", "-z", base, tip])).stdout.split("\0").filter(Boolean));
        const mine = named?.filter((f) => changes.has(f));
        if (mine?.length) throw new Error(`You have changes you haven't committed in ${mine.slice(0, 3).join(", ")}${mine.length > 3 ? " and more" : ""}, which this work changes too. Commit them or put them aside, then land again. Nothing changed.`);
        if (named?.length || /index contains uncommitted changes/i.test(out)) throw new Error("Your folder has changes staged for a commit, so git won't land this work into it. Commit them or unstage them, then land again. Nothing changed.");
        const conflict = [...out.matchAll(/CONFLICT \([^)]*\): (?:Merge conflict in )?(.+)/g)].map((m) => m[1].trim());
        await takeBack(project.path, tip, this.env);
        throw new Error(conflict.length ? `It changes the same lines as your folder in ${conflict.slice(0, 3).join(", ")}, so it can't land. Nothing changed.` : `It couldn't land: ${out.trim().split("\n").slice(-2).join(" ")}. Nothing changed.`);
      }
      // Its turns are committed now, as git.commit marks them.
      for (const it of this.store.timeline(t.id)) if (it.kind === "checkpoint" && !it.reverted && !it.committed) this.store.putItem(t.id, { ...it, files: [...it.files, ...(it.done ?? [])], done: undefined, committed: sha });
      // Nothing of it waits for you any more: the lists and a plan's Ready to land card read this.
      this.store.patchThread(t.id, { toReview: 0 });
      // All the copy had landed: a group's helper's earlier work in the same session is landed with it.
      const landed = { at: Date.now(), files: f.files, ...(f.onto ? { onto: f.onto } : {}) };
      for (const other of this.store.botTasks.filter((x) => x.id === task.id || (x.threadId === t.id && x.helper && task.helper))) this.store.putTask({ ...other, landed });
      return { files: f.files, ...(f.onto ? { onto: f.onto } : {}) };
    } finally {
      this.landingNow.delete(task.id);
    }
  }

  /**
    On a server, what Land would push (bots.landing): the copy as it is now, committed or not, on its own branch, to the project's
    remote under the same name. Nothing is written into the project's folder there, which isn't the person's: so the folder's
    own guards don't apply, and the remote's default branch is never pushed to.
  */
  private async pushFacts(taskId: string): Promise<{ task: BotTask; t?: Thread; project?: Project; files: number; added: number; removed: number; onto?: string; origin?: string; can: boolean; why?: string; needs?: string; note?: string }> {
    const task = this.store.botTasks.find((x) => x.id === taskId);
    if (!task) throw new Error("There's no such work.");
    const t = task.threadId ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
    const project = this.store.projects.find((x) => x.id === task.projectId);
    const no = (why: string, more: Partial<{ files: number; added: number; removed: number; onto: string }> = {}) => ({ files: 0, added: 0, removed: 0, ...more, can: false, why });
    if (task.on && !t) return { task, ...no(`Its session stayed on ${task.on}, so it lands there.`) };
    if (task.reads) return { task, ...(t ? { t } : {}), ...(project ? { project } : {}), ...no("It only read, so there is nothing to push.") };
    if (!t || !project) return { task, ...no("Its session is gone, so there is nothing to push.") };
    if (!t.worktree) return { task, t, project, ...no("It works in the project's folder itself, so it has no branch of its own to push.") };
    const root = t.worktree.root ?? t.worktree.path;
    if (!existsSync(t.worktree.path)) return { task, t, project, ...no("Its copy isn't there any more.") };
    const branch = t.worktree.branch;
    const origin = await originOf(root, this.env);
    if (!origin) return { task, t, project, ...no(`${project.name} has no remote here, so there is nowhere to push.`) };
    const main = await defaultBranchOf(root, this.env);
    if (!(await branchOk(branch, this.env)) || branch === main || (!main && (branch === "main" || branch === "master"))) return { task, t, project, ...no(`Its copy is on ${branch}, the remote's own branch, and Land never pushes there.`) };
    const head = (await run("git", ["rev-parse", "HEAD"], { cwd: project.path, env: this.env })).stdout.trim();
    const base = head ? (await run("git", ["merge-base", "HEAD", head], { cwd: root, env: this.env })).stdout.trim() : "";
    if (!base) return { task, t, project, ...no("Its copy and the project share no history, so it can't be pushed.") };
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
    files += (await run("git", ["ls-files", "--others", "--exclude-standard", "-z"], { cwd: root, env: this.env })).stdout.split("\0").filter(Boolean).length;
    const facts = { files, added, removed, onto: branch, origin };
    if (this.runtime.isRunning(t.id) || this.api?.working(t.id)) return { task, t, project, ...facts, can: false, why: "Its session is still working. Wait for it to finish." };
    if (this.landingNow.has(task.id)) return { task, t, project, ...facts, can: false, why: "It's being pushed now." };
    const near = this.api?.busyIn(root, t.id, true);
    if (near) return { task, t, project, ...facts, can: false, why: `“${near.title}” is working in its copy. Wait for it to finish.` };
    if (!files) return { task, t, project, ...facts, can: false, why: "It changed nothing to push." };
    // Pushed already and nothing new since: the remote's branch is the copy's commit, and nothing waits uncommitted.
    const tip = (await run("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: root, env: this.env })).stdout.trim();
    const there = (await run("git", ["rev-parse", "--verify", "-q", `refs/remotes/origin/${branch}`], { cwd: root, env: this.env })).stdout.trim();
    const dirty = (await run("git", ["status", "--porcelain"], { cwd: root, env: this.env })).stdout.trim();
    if (task.pushed && tip && tip === there && !dirty) return { task, t, project, ...facts, can: false, why: `Everything it changed is pushed to ${branch}.` };
    const left = await this.offBranch(root, branch);
    if (left) return { task, t, project, ...facts, can: false, why: left };
    const sub = await submoduleMoved(root, base, this.env);
    if (sub) return { task, t, project, ...facts, can: false, why: subWords(sub) };
    const read = await this.heldByRead(task, project);
    return { task, t, project, ...facts, can: !read.why, ...read };
  }

  /**
    bots.land on a server: what the copy holds that isn't committed is committed on its own branch with the work's title (no
    hooks, as Land does), then that branch goes to the project's remote under its own name: `git push origin <b>:refs/heads/<b>`,
    never forced, with no hook and no prompt, so a remote branch with commits the copy doesn't have refuses it. The person brings
    it into their own folder with Land here (land-here.ts). The only push Liner Code makes; agents never push.
  */
  private async push(taskId: string) {
    const f = await this.pushFacts(taskId);
    if (!f.can || !f.t || !f.project) throw new Error(f.why ?? "It can't be pushed now.");
    const { task, t } = f;
    const root = t.worktree!.root ?? t.worktree!.path;
    const branch = t.worktree!.branch;
    this.landingNow.add(task.id);
    try {
      const env = { ...this.env, ...(await this.signer(root)), GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: this.env.GIT_SSH_COMMAND || "ssh -o BatchMode=yes" };
      const git = (args: string[]) => run("git", [...NO_HOOKS, ...args], { cwd: root, env, input: "", timeout: 120_000, git: "land" });
      const left = await this.offBranch(root, branch);
      if (left) throw new Error(left);
      await this.commitCopy(task, git);
      const sha = (await git(["rev-parse", "--short", "HEAD"])).stdout.trim();
      // The whole commit pushed, kept with the task: Land here takes that commit and nothing anyone pushed after it.
      const full = (await git(["rev-parse", "HEAD"])).stdout.trim();
      const pushed = await git(["push", "--no-verify", "origin", `${branch}:refs/heads/${branch}`]);
      if (pushed.code !== 0) throw new Error(pushRefused(`${pushed.stderr}\n${pushed.stdout}`, branch));
      for (const it of this.store.timeline(t.id)) if (it.kind === "checkpoint" && !it.reverted && !it.committed) this.store.putItem(t.id, { ...it, files: [...it.files, ...(it.done ?? [])], done: undefined, committed: sha });
      this.store.patchThread(t.id, { toReview: 0 });
      const mark = { at: Date.now(), branch, origin: f.origin!, files: f.files, sha: full };
      for (const other of this.store.botTasks.filter((x) => x.id === task.id || (x.threadId === t.id && x.helper && task.helper))) this.store.putTask({ ...other, pushed: mark });
      return { files: f.files, onto: branch };
    } finally {
      this.landingNow.delete(task.id);
    }
  }

  /* The bot's tools (bot-tools.ts), from its own chat only (agent-tools.ts). */

  /** `gone`: whoever called let go of the call. `sees`: its model takes pictures. */
  async call(threadId: string, tool: string, args: Record<string, unknown>, gone?: AbortSignal, sees = true): Promise<McpResult> {
    const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
    const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });
    try {
      const chat = this.store.thread(threadId);
      const b = this.store.bots.find((x) => x.id === chat.bot);
      if (!b || b.retired) return fail("This bot was deleted.");
      if (b.lives) return fail(livesWords(b));
      // A group chat has the group's tools and bot_ask, and none of the six that start work or change the bot's job or memory.
      // A seat in a group only asks and reads where the work stands.
      const group = tool === "group_plan" || tool === "group_status" || tool === "group_ask";
      if (!this.groupsOn && (group || (chat.room ?? chat.seat) !== undefined)) return fail(GROUPS_OFF);
      if (chat.seat !== undefined) {
        if (tool === "group_ask" || tool === "group_status") return this.groups.call(chat, tool, args);
        return fail(`${tool} isn't used here: in a group you only talk, and can ask another bot (group_ask) or see where the work stands (group_status).`);
      }
      if (chat.room !== undefined) {
        if (group) return this.groups.call(chat, tool, args);
        if (tool !== "bot_ask") return fail(`${tool} isn't used in a group chat: work starts from a plan the person starts (group_plan).`);
      } else if (group) return fail(`${tool} is only for a group chat.`);
      // A turn that goes towards answering another bot is read by that bot, not the person: nothing in it asks them, offers them
      // something, or keeps in memory what another bot said.
      const answering = chat.room === undefined ? this.asks.answeringIn(chat) : undefined;
      if (answering && !["bot_message", "bot_work", "bot_status", "bot_job", "bot_forget"].includes(tool)) return fail(`${tool} isn't used while you answer ${this.asks.nameOf(answering.from)}: this turn's last words go to it, not to the person. If only the person can settle it, say so in your answer, ending with a line that starts "Unblock:".`);
      if (chat.room === undefined && this.main.tellsOnly(chat.id)) return fail("This turn only says that it is done, with no tool: one to three short sentences to the person, then end it.");
      switch (tool) {
        case "bot_message":
          if (this.main.unmet(b)) return fail("The person hasn't written to you yet, so you write to no other bot before they do, and nothing was sent. Say to them what you would ask it, and end your turn.");
          return this.asks.message(chat, args);
        case "bot_plan":
          return this.plans.plan(chat, args);
        case "bot_work":
          return await this.work(b, args, answering, chat.room === undefined ? this.asks.chainIn(chat) : undefined);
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
          if (!spoke && b.remembers === false) return fail(REMEMBER_ASKED);
          const first = args.personal === true ? this.kit.askFirst(chat, b, String(args.fact ?? "")) : undefined;
          if (first) return first;
          const heard = this.store.timeline(threadId).findLast((x): x is Result => x.kind === "result" && Boolean(x.heard));
          // A turn that hears another bot's answer learned it there, not from work.
          const told = spoke ? undefined : this.asks.toldBy(chat);
          const r = addBotLine(this.store.home, b.id, { text: String(args.fact ?? ""), by: spoke ? "you" : "work", ...(!spoke && (told || heard) ? { from: told ? `${told}'s answer` : heard!.title } : {}) }, "bot");
          if (!r.added || !r.line || !r.change) return text("You remember that already.");
          this.store.putItem(threadId, { kind: "botchange", id: uid("it"), turn: chat.turns, at: Date.now(), what: "memory", op: "add", text: r.line.text, change: r.change.id });
          this.store.putBot({ ...this.store.bot(b.id), memoryAt: Date.now() });
          return text("Remembered. The person sees it and can take it back.");
        }
        case "bot_forget": {
          if (!this.runtime.personSpoke(threadId)) return fail("Only the person can ask you to forget something. Nothing changed.");
          const words = String(args.fact ?? "").trim().toLowerCase();
          if (!words) return fail("Say which line to forget, in its words.");
          // Its words came with every known value out (agent-tools.ts call): its memory is looked through the same way, so a no tells nothing of one.
          const lines = botMemory(this.store.home, b.id).lines.map((l) => ({ ...l, text: this.runtime.vault?.hider.text(l.text, true) ?? l.text }));
          const exact = lines.filter((l) => l.text.toLowerCase() === words);
          const hits = exact.length ? exact : lines.filter((l) => l.text.toLowerCase().includes(words) || words.includes(l.text.toLowerCase()));
          if (!hits.length) return fail("No line in your memory says that.");
          if (hits.length > 1) return fail(`More than one line says that:\n${hits.map((l) => `- ${l.text}`).join("\n")}\nGive the words of one.`);
          const change = forgetBotLine(this.store.home, b.id, hits[0].id, "bot");
          this.store.putItem(threadId, { kind: "botchange", id: uid("it"), turn: chat.turns, at: Date.now(), what: "memory", op: "forget", text: hits[0].text, change: change.id });
          this.store.putBot({ ...this.store.bot(b.id), memoryAt: Date.now() });
          return text("Forgotten. The person sees it and can take it back.");
        }
        case "bot_name":
        case "bot_make":
        case "bot_projects":
          return await this.main.call(chat, b, tool, args);
        case "bot_routine":
        case "bot_wait":
        case "wake_quiet":
        case "wake_failed":
          return await this.wakes.call(chat, b, tool, args);
        case "bot_skill":
        case "bot_suggest":
        case "bot_file":
        case "bot_recall":
        case "bot_answer":
        case "bot_telegram":
          return this.kit.call(chat, b, tool, args);
        case "bot_install":
          return await this.installs.call(chat, b, args);
        case "app_find":
        case "app_use":
        case "app_connect":
          return await this.apps.call(chat, b, tool, args, gone);
        case "computer_open":
        case "computer_read":
        case "computer_look":
        case "computer_click":
        case "computer_type":
        case "computer_key":
        case "computer_scroll":
        case "computer_ask":
          return await this.desks.call(chat, b, tool, args, sees, gone);
        case "bot_ask": {
          // `also` was the one more question a card could hold before `more`: a chat opened then still asks with it.
          const also = args.also && typeof args.also === "object" && String((args.also as Record<string, unknown>).question ?? "").trim() ? [args.also] : [];
          const all = [args, ...also, ...(Array.isArray(args.more) ? args.more : args.more ? [args.more] : [])];
          if (all.length > 4) return fail("A card holds four questions at most. Ask the ones that matter most.");
          const asked: Question[] = [];
          for (const one of all) {
            const a = (one && typeof one === "object" ? one : {}) as Record<string, unknown>;
            const question = String(a.question ?? "").trim();
            const options = Array.isArray(a.options) ? a.options.map((o) => String(o ?? "").trim()).filter(Boolean) : [];
            if (!question || question.length > 300 || asked.some((q) => q.question === question)) return fail("Each question is one sentence, and none is asked twice.");
            if (options.length < 2 || options.length > 4 || options.some((o) => o.length > 80) || new Set(options).size < options.length) return fail("Give two to four short answers to pick from, each a different one.");
            asked.push({ question, options: options.map((label) => ({ label })), ...(a.several === true ? { multiSelect: true } : {}) });
          }
          this.runtime.leaveQuestion(threadId, asked);
          return text("Asked: the person sees it as a card. Your turn is over: write nothing more, not even that you are waiting. Their answer comes as their next message.");
        }
      }
      return fail(`There's no bot tool called ${tool}.`);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
  }

  /** The person's own projects a bot may work in: not a design, a bot's home, the Demo's, another computer's, or one whose folder is gone. */
  projects(b?: Pick<Bot, "folders">) {
    return this.store.projects.filter((p) => isOwnProject(p) && !p.missing && !this.api?.elsewhere(p.id) && (!b?.folders || b.folders.includes(p.id)));
  }

  /** bot_work: the same name gives the same work; else a new piece, in line, started when its turn comes. */
  private async work(b: Bot, args: Record<string, unknown>, answering?: BotAsk, chain?: Chain): Promise<McpResult> {
    const key = String(args.id ?? "").trim().toLowerCase();
    if (!KEY.test(key)) return { content: [{ type: "text", text: "id is a short name for the work: a-z, 0-9 and -, up to 40 characters." }], isError: true };
    const had = this.store.botTasks.find((x) => x.botId === b.id && x.key === key);
    // A turn the bot woke for by itself starts only so much, and never again what the person stopped lately.
    const woke = this.wakes.mayWork(b.threadId, had);
    if (woke) return { content: [{ type: "text", text: woke }], isError: true };
    if (had) return { content: [{ type: "text", text: `That work is already there, so nothing new started: ${this.line(had)}${isEnd(had.state) ? ` To do it again, call bot_work with a new id, such as ${this.nextKey(b, key)}.` : ""}` }] };
    const going = this.asking.get(`${b.id}:${key}`);
    if (going) return going;
    const early = this.overFirst(b);
    if (early) return early;
    // One message from another bot starts one piece of work at most, whatever it says.
    const over = this.overOne(answering);
    if (over) return over;
    const ask = this.newWork(b, key, args, answering, chain);
    this.asking.set(`${b.id}:${key}`, ask);
    try {
      return await ask;
    } finally {
      this.asking.delete(`${b.id}:${key}`);
    }
  }

  /** A name for the same work done again, which none of the bot's has yet: a routine asks for its work by one name each time. */
  private nextKey(b: Bot, key: string) {
    for (let n = 2; ; n++) {
      const next = `${key.slice(0, 39 - String(n).length)}-${n}`;
      if (!this.store.botTasks.some((x) => x.botId === b.id && x.key === next)) return next;
    }
  }

  /** Why no more work starts for a message that has its one piece already, or nothing. */
  private overOne(answering: BotAsk | undefined): McpResult | undefined {
    if (!answering || !this.store.botTasks.some((x) => x.askId === answering.id)) return undefined;
    return { content: [{ type: "text", text: `You started work to answer ${this.asks.nameOf(answering.from)} already: one message starts one piece at most. Answer with what you have.` }], isError: true };
  }

  /** Why a bot another one made starts no second piece yet, or nothing: what it begins by itself is one, until the person has said a word to it (bot-main.ts unmet). */
  private overFirst(b: Bot): McpResult | undefined {
    if (!this.store.botTasks.some((x) => x.botId === b.id && !x.helper && !x.planIn && !x.groupId) || !this.main.unmet(b)) return undefined;
    return { content: [{ type: "text", text: "The person hasn't written to you yet, and one piece of work is enough to begin with: it is there already, so nothing new started. Say what you began, what came of it or what you need of them, and end your turn." }], isError: true };
  }

  private async newWork(b: Bot, key: string, args: Record<string, unknown>, answering?: BotAsk, chain?: Chain): Promise<McpResult> {
    const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });
    const title = String(args.title ?? "").replace(/\s+/g, " ").trim();
    const brief = String(args.brief ?? "").trim();
    if (!title || title.length > 80) return fail("title says what the work is, in a few words (80 characters at most).");
    if (brief.length < 10 || brief.length > 8000) return fail("brief says all the session needs, in up to 8,000 characters: it reads nothing else of this chat.");
    const asked = String(args.project ?? "").trim();
    // Only the projects the person lets it work in (Bot.folders), read again now: they may have changed since it asked where it could.
    const mine = this.projects(this.store.bot(b.id));
    const project = mine.find((p) => p.id === asked) ?? mine.find((p) => p.name.toLowerCase() === asked.toLowerCase());
    if (!project && this.projects().some((p) => p.id === asked || p.name.toLowerCase() === asked.toLowerCase())) return fail(`The person hasn't let you work in ${clip(asked, 60)}, so nothing started. Ask them first${b.main ? ", with bot_projects" : ""}.`);
    const kit = this.kit.forWork(b, args);
    if (kit.why) return fail(kit.why);
    if (!project) return fail(mine.length ? `There's no project called “${clip(asked, 60)}”. The projects are: ${mine.map((p) => p.name).join(", ")}.` : "The person has no projects yet: ask them to add one in Liner Code first.");
    let inFolder = false;
    if (!(await this.commits(project.path))) {
      // No commits, no copy. A bot that only reads works in the folder as it is; one that may change files asks first.
      if (b.limit === "shows") {
        if (answering) return fail(`${project.name} has no commits yet, so there is no copy to work in, and only the person can say yes to the folder itself. Say so in your answer to ${this.asks.nameOf(answering.from)}.`);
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
    // Looked at again after the waits above: calls made together would each have found none.
    const over = this.overOne(answering) ?? this.overFirst(b);
    if (over) return over;
    const settled = this.main.settle(this.store.bot(b.id), args.stronger === true);
    // Asked for a stronger model where none is known to be one (OpenCode's and an endpoint's have no order): it hears that, or it would say a stronger one is at it.
    const usual = args.stronger === true && !settled.ask && !settled.pick ? " No stronger model than your usual one is known here, so it runs on that one." : "";
    const task: BotTask = { id: uid("task"), botId: b.id, key, title, brief, projectId: project.id, state: "line", ...(inFolder ? { inFolder: true } : {}), ...(left ? { left } : {}), ...settled, ...(kit.skills ? { skills: kit.skills } : {}), ...(kit.files ? { files: kit.files } : {}), ...(answering ? { askId: answering.id } : {}), ...(chain && (chain.hop || chain.woke) ? { chain: { hop: chain.hop, origin: chain.origin, ...(chain.woke ? { woke: true as const } : {}) } } : {}), createdAt: Date.now() };
    this.store.putTask(task);
    this.store.putItem(b.threadId, { kind: "work", id: `work_${task.id}`, turn: chat.turns, at: Date.now(), taskId: task.id, title, projectId: project.id });
    this.wakes.worked(b.threadId);
    this.pump(b.id);
    const now = this.store.botTasks.find((x) => x.id === task.id) ?? task;
    if (now.ask) {
      this.store.emit({ type: "notify", threadId: b.threadId, kind: "waiting", title: `${b.name} needs you`, body: `“${title}” waits for your answer about its model.` });
      return { content: [{ type: "text", text: `“${title}” ${this.main.waitWords(now)}. ${now.ask.why === "stronger" ? "Say in a sentence why the job needs it" : "Say so in a sentence"} and end your turn: you hear how it ends here.` }] };
    }
    const where = inFolder ? `in ${project.name}'s own folder` : `in ${project.name}, in a copy of its own`;
    const started = now.state === "working" ? `Started “${title}” ${where}.` : `“${title}” waits in line ${now.after ? now.after.replace(/^After/, "after") : "after your other work"}, ${where}.`;
    const leftWords = left ? ` ${left} ${left === 1 ? "file" : "files"} the person changed and hasn't committed ${left === 1 ? "isn't" : "aren't"} in the copy.` : "";
    return { content: [{ type: "text", text: `${started}${usual}${leftWords} Say so in a sentence and end your turn: you hear how it ends here${answering ? `, and your answer to ${this.asks.nameOf(answering.from)} goes back then` : ""}.` }] };
  }

  /** What the lead hears of its plan with its next turn. */
  private planNote(id: string) {
    const chat = this.store.threads.find((t) => t.id === id);
    return chat?.bot !== undefined ? this.plans.noteFor(chat, this.namer(id)) : undefined;
  }
  /** Why a piece is held, in words for the bot: whose Stop, or the count of messages between bots. */
  private heldWords(task: BotTask) {
    const g = task.groupId ? this.store.botGroups.find((x) => x.id === task.groupId) : undefined;
    const talk = g ?? this.asks.talkOf(this.asks.holderOf(task) ?? "");
    const by = talk.heldBy;
    if (by === "count") return `held: ${g ? GROUP_BETWEEN_MAX : stoppedAt(talk)} messages went between bots, and it waits until the person goes on`;
    if (by === "you") return g ? "held: the person stopped the group's work, and Go on carries it on" : "held: the person stopped it, and Go on carries it on";
    return "held for now: it goes on by itself";
  }

  /** One piece of work in words, for the bot. */
  line(task: BotTask) {
    const project = this.store.projects.find((p) => p.id === task.projectId)?.name ?? "a project gone now";
    const t = task.threadId ? this.store.threads.find((x) => x.id === task.threadId) : undefined;
    const state =
      task.held && !isEnd(task.state)
        ? this.heldWords(task)
        : task.ask && task.state === "line"
        ? this.main.waitWords(task)
        : task.state === "line"
        ? `waits in line${task.after ? ` (${task.after.replace(/^After/, "after")})` : ""}`
        : task.state === "working"
          ? t && teamWaits(t)
            ? `working, and its team's work waits on the person: ${t.teamAsks}`
            : t?.status === "waiting"
            ? "working, and its session waits on the person"
            : t?.status === "limited"
              ? t.limit?.until
                ? `working, and its session is ${outWords(t.agent)} until ${clockOf(t.limit.until)}`
                : `working, and its session is ${outWords(t.agent)} for now`
              : "working"
          : task.state === "done"
            ? "done"
            : task.state === "failed"
              ? "failed"
              : task.state === "stopped"
                ? "stopped"
                : "gone (its session was deleted)";
    const landed = task.landed ? ", landed" : task.state === "done" && !task.inFolder && t?.worktree ? ", not landed" : "";
    const group = task.groupId ? this.store.botGroups.find((g) => g.id === task.groupId) : undefined;
    const whose = group ? `, ${task.helper ? "the helper's work" : "work"} for the group “${group.name}”` : task.planIn && task.planIn !== task.botId ? `, in ${this.asks.nameOf(task.planIn)}'s plan` : "";
    // A group's work, and a plan's, has no short name of its own: the person started it, not a tool.
    return `“${task.title}”${task.groupId || task.planIn ? "" : ` (${task.key})`} in ${project}${whose}: ${state}${landed}.`;
  }

  /** bot_status: its work, newest first, the projects it may work in, and its routines. */
  private status(b: Bot) {
    // With groups off, group work that never ended isn't the bot's to wait for.
    const tasks = this.store.botTasks.filter((x) => x.botId === b.id && (this.groupsOn || !x.groupId || isEnd(x.state))).sort((x, y) => y.createdAt - x.createdAt).slice(0, 12);
    const projects = this.projects(b).map((p) => p.name);
    const mine = this.store.botRoutines.filter((x) => x.botId === b.id).map((x) => ({ ...x, on: x.on && !x.stopped }));
    const others = this.store.bots.filter((x) => !x.retired && x.id !== b.id).map((x) => `- ${x.name}, ${x.limit === "reads" ? "only reads" : "shows the person first"}: ${x.job.trim() ? clip(x.job.trim().replace(/\s+/g, " "), 300) : "no job yet"}${x.lives ? ` (${livesWords(x)})` : x.paused ? " (paused by the person: its work and messages to it wait)" : ""}`);
    return [tasks.length ? `Your work:\n${tasks.map((t) => `- ${this.line(t)}`).join("\n")}` : "You have no work yet.", projects.length ? `The person's projects${b.folders ? " you may work in" : ""}: ${projects.join(", ")}.` : b.folders && this.projects().length ? "The person hasn't let you work in any project yet." : "The person has no projects yet.", mine.length ? `Your routines:\n${mine.map(routineLine).join("\n")}` : "", this.installs.said(b), this.plans.status(b.id), this.asks.status(b.id), others.length ? `The person's other bots:\n${others.join("\n")}` : ""].filter(Boolean).join("\n\n");
  }
}

/** git's refusal of a push, in plain words; what it said last when it is none of the known ones. */
export function pushRefused(out: string, branch: string) {
  if (/non-fast-forward|\[rejected\]|fetch first|stale info/i.test(out)) return `The remote's ${branch} has commits this copy doesn't, so it wasn't pushed. Nothing was forced.`;
  if (/permission|denied|403|could not read (username|password)|authentication failed|not allowed|protected branch/i.test(out)) return `The remote refused it: this server can't push there. Sign in there with gh auth login, or add a deploy key with write access, then press Land again.`;
  if (/could not resolve host|unable to access|connection (timed out|refused)|network/i.test(out)) return "The remote couldn't be reached from this server, so nothing was pushed.";
  return `It couldn't be pushed: ${out.trim().split("\n").filter(Boolean).slice(-2).join(" ") || "git gave no reason"}.`;
}
