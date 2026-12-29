/*
  The engine's memory. Projects, agents, threads and settings live in one state.json; each
  thread's timeline is an append-only log (threads/<id>.jsonl) of item snapshots, the newest
  line for an id winning. Writes are small and atomic, and on disk before they count; text still
  streaming is logged every few seconds, so a crash loses its last seconds, or the last fifth of
  a long answer. The bots' part of the state is kept in a file of its own too (bots-state.json):
  a version from before bots saves state.json without it.
*/
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, closeSync, copyFileSync, existsSync, fchmodSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { agentState, APP_CHANGES, APP_SLUG, endpointRef, NO_PROJECT, sameChecks, SWARM_MAX_DEFAULT, swarmMaxOf, tripOpen, WAKE_RUNS_MAX } from "../../contracts/src/index.ts";
import type { BotPlan, BotTalk, ConnectedApp, Access, AgentProfile, Bot, BotAsk, BotFolder, BotGroup, BotLives, BotRoutine, BotTask, BotWait, EngineEvent, Item, LimitWindow, ModelPicks, MoveTook, Project, ProviderId, Settings, SidebarGroup, Thread, Trip, UsageRecord, WakeRun } from "../../contracts/src/index.ts";
import { readFile } from "node:fs/promises";
import { Streams, UNCHECKED, type Hider } from "./vault-hide.ts";
import { askingOf } from "../../contracts/src/doing.ts";
import { planStepsOf } from "../../contracts/src/plan-steps.ts";
import { startIn } from "../../contracts/src/cast.ts";
import { defaultAgents, modelAgent } from "./agents.ts";
import { moveEndpointIds } from "./endpoint-ids.ts";
import { startedAt } from "./exec.ts";
import { writeAtomic as writeBeside } from "./atomic.ts";

type State = { projects: Project[]; threads: Thread[]; agents: AgentProfile[]; settings: Settings; groups: SidebarGroup[]; bots: Bot[]; botTasks: BotTask[]; botFolders: BotFolder[]; botGroups: BotGroup[]; botAsks: BotAsk[]; botRoutines: BotRoutine[]; botWaits: BotWait[]; wakeRuns: WakeRun[]; botMoves: BotMoveRecord[]; botPlans: BotPlan[]; botTalks: BotTalk[]; apps: ConnectedApp[]; /** Homes of bots that came back with no bot of theirs (botsBack): kept, with their chats. */ botHomesKept?: string[]; /** Sessions' trips to a server and back (trips.ts), in the same file as the sessions: one that leaves and its trip are one write. */ trips: Trip[]; /** On a server: the highest number heard of each session of a Mac's (trip-guest.ts), kept after the session itself went. */ tripSeen: Record<string, number>; /** This home's own random id, which a server knows its sessions by, and a print of the machine it was made on: a home copied to another Mac gets one of its own. */ tripMac?: string; tripMachine?: string; /** Sessions deleted on this Mac that a server may hold still: only those are let go of there without asking. */ tripGone: string[] };

/** The bots' part of the state. A version from before bots knows none of these, and saves state.json without them. */
const BOTS_PART = ["bots", "botTasks", "botFolders", "botGroups", "botAsks", "botRoutines", "botWaits", "wakeRuns", "botMoves", "botPlans", "botTalks", "apps"] as const satisfies readonly (keyof State)[];
type BotsPart = Pick<State, (typeof BOTS_PART)[number]>;
/** Where a copy of that part is kept, beside state.json: written with every save that changes it, and read only when state.json came without it. */
export const BOTS_BESIDE = "bots-state.json";

/**
  The bots' part from the copy beside state.json, for a state an older version saved without it: the bots whose home and chat are
  still there, and what is theirs. Nothing when the state has its bots, or there is no copy that reads.
*/
function botsBack(home: string, saved: Partial<Pick<State, "projects" | "threads" | "bots">>): Partial<BotsPart> | undefined {
  if ("bots" in saved || !Array.isArray(saved.projects) || !existsSync(join(home, BOTS_BESIDE))) return undefined;
  const had = loadState<BotsPart>(join(home, BOTS_BESIDE));
  if (!Array.isArray(had.bots)) return undefined;
  const { projects } = saved;
  const threads = Array.isArray(saved.threads) ? saved.threads : [];
  const bots = had.bots.filter((b) => b && (b.retired ? threads.some((t) => t?.work?.botId === b.id) : projects.some((p) => p?.id === b.projectId) && threads.some((t) => t?.id === b.threadId)));
  const here = new Set(bots.map((b) => b.id));
  const its = <T>(list: T[] | undefined, of: (x: T) => string[]) => (Array.isArray(list) ? list : []).filter((x) => x && of(x).every((id) => here.has(id)));
  return {
    ...had,
    bots,
    botTasks: its(had.botTasks, (x) => [x.botId]),
    botGroups: its(had.botGroups, (x) => [x.leadId]),
    botAsks: its(had.botAsks, (x) => [x.from, x.to]),
    botRoutines: its(had.botRoutines, (x) => [x.botId]),
    botWaits: its(had.botWaits, (x) => [x.botId]),
    wakeRuns: its(had.wakeRuns, (x) => [x.botId]),
    botPlans: its(had.botPlans, (x) => [x.botId]),
    botTalks: its(had.botTalks, (x) => [x.botId]),
  };
}

/**
  One half of a move of bots between this engine and another (bot-move.ts), as this engine did it: "out" froze and gave them,
  "in" took them. Kept so the same move asked again is the same answer, and so this engine can say whether it holds the bots
  a move took in (the newest "in" of a bot is the move it lives here under).
*/
export type BotMoveRecord = { id: string; side: "out" | "in"; botIds: string[]; groupIds: string[]; other: { id: string; name: string }; at: number; /** "in": the ownership number of the frozen copy each bot had here before, for one that had one (bot-move.ts letGo). */ was?: Record<string, number>; /** What went beside the bundle (move-along.ts). "in": what was taken, once all of it was. "out": what the other side has, to be let go of here: at once, or with `held` once the bots are awake there. */ along?: MoveTook; held?: true; /** "in": the bots that had customers here before any of that came, those of them whose chats were kept as they left, and those whose line to Telegram has begun to be written. */ own?: string[]; left?: string[]; came?: string[]; /** "in": no move but a bot woken from its backup on this Mac (bot-move.ts restore), and where its frozen copy here lived until then: undone as the engine starts, if it never woke. */ backup?: { lives?: BotLives } };
/** The most moves kept: older ones go first. */
export const MOVES_KEPT = 100;

/** An item as it reads once nothing works on it any more: the engine that did has stopped, or what is read is a copy of a bot that goes on elsewhere (bot-copy.ts). Changed in place. */
export function settleItem(it: Item) {
  if ((it.kind === "text" || it.kind === "reasoning") && it.streaming) it.streaming = false;
  if (it.kind === "tool" && it.status === "running") it.status = "failed";
  // An agent still at work in the background went with the engine's tool process.
  if (it.kind === "tool" && it.agent?.state === "running") it.agent = { ...it.agent, state: "stopped", now: undefined };
  if (it.kind === "approval" && it.state === "asking") it.state = "expired";
  if (it.kind === "proposal" && it.state === "asking") it.state = "expired";
  if (it.kind === "turn" && it.status === "running") it.status = "stopped";
  if (it.kind === "review" && it.status === "running") it.status = "error";
}

/** The most trips of sessions kept once they are over (trips.ts). */
export const TRIPS_KEPT = 200;

/** The most asks between bots kept: older ones that have ended go first. */
export const ASKS_KEPT = 200;
/** The most plans of bots' own chats kept: the oldest that can't start and have no work going go first. */
export const PLANS_KEPT = 200;
/** The most waits kept, and the most work that ended kept whole: the state is written whole on every save, so what is over can't pile up in it. */
export const WAITS_KEPT = 300;
export const TASKS_KEPT = 500;
/** How much of its brief older work that ended keeps. */
const BRIEF_KEPT = 300;

/**
  A group as it is kept now, from one saved before groups had members: its lead alone, and a plan row that said "lead" as the
  lead's own row. Anything else is as it was.
*/
export function groupAsSaved(g: BotGroup): BotGroup {
  const members = Array.isArray(g.members) && g.members.length ? g.members : [g.leadId];
  const old = (r: { who: string }) => r.who === "lead";
  const plan = g.plan && g.plan.rows.some(old) ? { ...g.plan, rows: g.plan.rows.map((r) => (old(r) ? { ...r, who: "bot" as const, botId: g.leadId } : r)) } : g.plan;
  return members === g.members && plan === g.plan ? g : { ...g, members, ...(plan ? { plan } : {}) };
}

/**
  The person's folders of the Bots list as saved, kept to what a folder is: anything else in the file is left out, and so is a bot
  that isn't there any more, is pinned, or is in a folder before it.
*/
export function foldersAsSaved(saved: unknown, bots: Bot[], threads: Thread[]): BotFolder[] {
  const free = new Set(bots.filter((b) => !b.retired && !threads.some((t) => t.id === b.threadId && t.pinned)).map((b) => b.id));
  return (Array.isArray(saved) ? saved : []).flatMap((f: Partial<BotFolder> | null) => {
    if (!f || typeof f.id !== "string" || typeof f.name !== "string") return [];
    return [{ id: f.id, name: f.name, ...(f.folded ? { folded: true as const } : {}), bots: (Array.isArray(f.bots) ? f.bots : []).filter((id) => free.delete(id)) }];
  });
}

/**
  The apps the person connected for their bots, as saved, kept to what one is: what a file says a bot may do with an app is only taken
  where it is one of the answers there are, and asks else.
*/
export function appsAsSaved(saved: unknown): ConnectedApp[] {
  const seen = new Set<string>();
  return (Array.isArray(saved) ? saved : []).flatMap((a: Partial<ConnectedApp> | null) => {
    if (!a || typeof a.slug !== "string" || !APP_SLUG.test(a.slug) || typeof a.name !== "string" || seen.has(a.slug)) return [];
    seen.add(a.slug);
    return [{ slug: a.slug, name: a.name, changes: APP_CHANGES.includes(a.changes!) ? a.changes! : "asks", bots: (Array.isArray(a.bots) ? a.bots : []).filter((x) => typeof x === "string"), since: Number(a.since) || 0, ...(a.trouble === "signin" ? { trouble: "signin" as const } : {}), ...((at) => (at.length ? { at } : {}))((Array.isArray(a.at) ? a.at : []).filter((x) => typeof x === "string" && /^ca_[\w-]{3,80}$/.test(x)).slice(0, 10)) }];
  });
}

/**
  Whether a session is held at Read only, whatever asks for more (a plan approved, the picker, a patch): a security scan and a
  question about a finding, a bot's own chat (it only talks), and the work of a bot that only reads.
*/
export const heldRead = (t: Pick<Thread, "security" | "bot" | "work">) => t.security?.kind === "scan" || t.security?.kind === "ask" || t.bot !== undefined || Boolean(t.work?.reads);

/** How many timelines stay in memory once they have sat unused for TIMELINE_IDLE_MS (letGoTimelines): the rest are read from their logs again when next asked for. */
export const TIMELINES_KEPT = 30;
export const TIMELINE_IDLE_MS = 10 * 60_000;
/** How often what is still being written is logged (saveStreaming). */
const STREAM_SAVE_MS = 5000;
/** How long after a save that failed the next try is: twice as long each time, up to the longest. */
const SAVE_AGAIN_MS = 2000;
const SAVE_AGAIN_MAX_MS = 30_000;
type Listener = (e: EngineEvent) => void;

/**
  A rename over a file. On Windows it fails for a moment while something else has the file open
  (a virus scan, the search indexer, a reader), so it's tried again for up to half a second, as
  Claude Code's own writes do.
*/
function renameOver(from: string, to: string) {
  for (let i = 0; ; i++) {
    try {
      return renameSync(from, to);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (process.platform !== "win32" || i >= 10 || (code !== "EPERM" && code !== "EACCES" && code !== "EBUSY")) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

/**
  Writes a file whole or not at all: to a temporary file, flushed to disk, then renamed over it,
  and the folder flushed so the rename lasts too. A rename alone can leave an empty file after a
  power cut. With `backup`, the file it replaces is kept as .bak first, the last one that was good. With `mode`, only those it names may
  read it, from before anything is in it.
*/
export function writeAtomic(file: string, text: string, o: { backup?: boolean; mode?: number } = {}) {
  const tmp = `${file}.tmp`;
  const fd = openSync(tmp, "w", o.mode);
  try {
    if (o.mode !== undefined) fchmodSync(fd, o.mode);
    writeFileSync(fd, text);
    fsyncSync(fd);
  } catch (e) {
    // Half of it on a full disk would only take up the room that is left.
    rmSync(tmp, { force: true });
    throw e;
  } finally {
    closeSync(fd);
  }
  if (o.backup && existsSync(file)) copyFileSync(file, `${file}.bak`);
  renameOver(tmp, file);
  try {
    const dir = openSync(dirname(file), "r");
    try {
      fsyncSync(dir);
    } finally {
      closeSync(dir);
    }
  } catch {
    // a folder that can't be flushed: the rename is as safe as the system makes it
  }
}

/**
  Holds `home` for this engine for as long as it runs; returns the letting go. A Store reads state.json once and writes it
  whole on every save, so two engines on one home (npm run dev beside the app) wrote each other's sessions and projects away,
  the last to save winning. A second engine is refused instead.
  Kept out of the Store itself: tests open several Stores on one home to stand for a restart. A hold whose engine has gone (a
  crash, a SIGKILL) is taken over, told by its pid and start time together, since the system gives pids out again; where the
  start can't be read (ps or PowerShell refused), by whether its engine touched it in the last minute and a half. `wait` is how long an engine
  still quitting gets to let go first: the app quit and opened again at once, or an update's restart, find the last one saving.
*/
export function holdHome(home = process.env.LINER_HOME || join(homedir(), ".liner-code"), wait = 0) {
  mkdirSync(home, { recursive: true });
  const file = join(home, "engine.lock");
  const mine = JSON.stringify({ pid: process.pid, at: Math.round(performance.timeOrigin) });
  const until = Date.now() + wait;
  for (let stale = 0; ; ) {
    try {
      writeFileSync(file, mine, { flag: "wx" });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    const held = heldBy(file);
    if (held && holderAlive(held)) {
      if (Date.now() >= until) throw new Error(`Another Liner Code engine (pid ${held.pid}) is using ${home}. Quit it, or set LINER_HOME to run a second one on a folder of its own.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
      continue;
    }
    if (++stale > 3) throw new Error(`Liner Code's engine couldn't hold ${home}: engine.lock there keeps coming back.`);
    rmSync(file, { force: true });
  }
  const beat = setInterval(() => {
    try {
      const now = new Date();
      utimesSync(file, now, now);
    } catch {
      // gone: nothing to keep fresh
    }
  }, 30_000);
  beat.unref();
  return () => {
    clearInterval(beat);
    try {
      if (readFileSync(file, "utf8") === mine) rmSync(file, { force: true });
    } catch {
      // gone already
    }
  };
}

/** The engine a home's hold names, with when the hold was last touched; null for one that doesn't read (cut short). */
function heldBy(file: string): { pid: number; at: number; touched: number } | null {
  try {
    const h = JSON.parse(readFileSync(file, "utf8")) as { pid?: unknown; at?: unknown };
    return typeof h.pid === "number" && typeof h.at === "number" ? { pid: h.pid, at: h.at, touched: statSync(file).mtimeMs } : null;
  } catch {
    return null;
  }
}

/**
  When a process started on Windows, where exec.ts startedAt has no answer: PowerShell's StartTime in UTC, as launch.ts
  sameProcess reads it. Undefined when it can't say. Only asked when a hold names a live pid, which is rare.
*/
function startedOnWindows(pid: number): number | undefined {
  try {
    const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToString('o')`], { encoding: "utf8", timeout: 8000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();
    const t = Date.parse(out);
    return Number.isFinite(t) ? t : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the engine a hold names still runs. `look` stands in for reading a process's start, for tests. */
export function holderAlive(h: { pid: number; at: number; touched: number }, look: { startedAt?: (pid: number) => number | undefined } = {}) {
  if (!Number.isInteger(h.pid) || h.pid <= 0) return false;
  // A hold with this engine's pid and another start was left by an earlier process the system gave this pid to: no other
  // live process can have it, and on Windows, where a start may not read, it would otherwise pass for live for 90 s.
  if (h.pid === process.pid) return h.at === Math.round(performance.timeOrigin);
  try {
    process.kill(h.pid, 0);
  } catch (e) {
    // EPERM: alive, someone else's.
    if ((e as NodeJS.ErrnoException).code !== "EPERM") return false;
  }
  const start = (look.startedAt ?? (process.platform === "win32" ? startedOnWindows : startedAt))(h.pid);
  // ps reads to the second; an engine's own start (performance.timeOrigin) is a moment after its exec (exec.ts engineAlive).
  if (start !== undefined) return Math.abs(start - h.at) < 3000;
  return Date.now() - h.touched < 90_000;
}

/**
  state.json as it was last saved. One that doesn't read (cut short, or garbled) is moved aside as
  state.json.broken, so the next save can't put it over the good .bak, and the .bak is read
  instead. With neither, the engine starts empty rather than not at all.
*/
export function loadState<T = State>(file: string): Partial<T> {
  if (!existsSync(file)) return existsSync(`${file}.bak`) ? loadState<T>(`${file}.bak`) : {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Partial<T>;
  } catch (e) {
    console.error(`[store] ${file} didn't read (${e instanceof Error ? e.message : String(e)}); moved aside as ${file}.broken`);
    renameSync(file, `${file}.broken`);
    return file.endsWith(".bak") ? {} : loadState<T>(file);
  }
}

export const defaultSettings: Settings = { onboarded: false, claudeBilling: "plan", settleDays: 0, notify: true, guardDestructive: true, defaultAccess: "auto", worktrees: false, branchPrefix: "liner/", badge: true, budgetUsd: 0, settleOnMerge: false, settleOnRoutine: false, settleVersion: 2, accessVersion: 2 };

/**
  Settings and sessions from before permissions came down to four, moved once: a default that was
  the old one (Asks first), or a level that's gone, becomes Auto; a session that edited on its own
  is Auto, one that only read is Manual. Side chats and routine runs read only, as Liner sets them.
*/
export function fourLevels(s: Pick<State, "settings" | "threads">): Pick<State, "settings" | "threads"> {
  const level = (a: Access): Access => (a === "edits" ? "auto" : a === "read" ? "ask" : a);
  return {
    settings: { ...s.settings, defaultAccess: s.settings.defaultAccess === "full" || s.settings.defaultAccess === "review" ? s.settings.defaultAccess : "auto", accessVersion: 2 },
    threads: s.threads.map((t) => (t.sideOf || t.routine ? t : { ...t, access: level(t.access) })),
  };
}

/** Where the state from before pairs is kept, beside state.json: written once, never over an earlier copy. */
export const BEFORE_PAIRS = "state.before-pairs.json";
/** The same for the state as the last version without bots left it, since what this one moves in it can't be moved back. */
const BEFORE_BOTS = "state.before-bots.json";

/** Settings as they were saved before pairs: read once by `toPairs`, and what `fromWorkStyle` makes. */
type OldPicks = { frontier?: string; cheaper?: string; second?: string; lead?: string; sidekick?: string; checker?: string };
export type OldSettings = Omit<Settings, "picks"> & { mode?: "solo" | "plan" | "auto"; picks?: OldPicks; dual?: boolean; after?: "check" | "refine" | "off"; route?: { level?: string }; approvePlans?: boolean };
/** A session as it was saved before pairs: a Plan session's planner (`lead`), an Auto session's cast, After and the rest. */
type OldThread = Thread & {
  lead?: string;
  leadSession?: string;
  route?: { cast?: { strong?: string; everyday?: string } };
  dual?: boolean;
  after?: "check" | "refine" | "off";
  checks?: { by: string | null; rounds: number };
  trial?: unknown;
};

/**
  Plan and Auto from before pairs, moved once. A Plan session's planner leads it and its builder
  becomes the sidekick, as a bare model (a builder that was one of your agents is that agent's
  model, or the session's own model when it had one). An Auto session is led by its cast's strong
  model with its everyday one as the sidekick. Two of the same model make no pair. Both drop their
  tools' saved sessions (a fork's too), so the next turn starts from the conversation as text. After "off" (or a
  checker of nobody) turns the Reviewer off for the session; any other After follows Settings. A
  cost test is archived. Settings' Solo starts new sessions fast, Plan and Auto as a pair; your
  frontier model is your lead and your cheaper one your sidekick (Dual frontier's second goes),
  and the old fields are dropped once read. This is the one place that still reads them.
  A session saved so oddly that moving it fails is left as it was and logged, so one odd session
  can't stop the engine (a planner with no builder just leads alone). Every session's saved conversations of other models ("@<ref>", a
  Refine's) go too: a sidekick is kept under that same key and would resume one as its own.
*/
export function toPairs(s: { settings: OldSettings; threads: OldThread[]; agents: AgentProfile[] }): Pick<State, "settings" | "threads"> {
  const bare = (id?: string) => (!id ? undefined : id.startsWith("@") ? id.slice(1) : s.agents.find((a) => a.id === id)?.model);
  const threads = s.threads.map((old): Thread => {
    try {
      return pairOf(old);
    } catch (e) {
      // Its id as JSON: whatever was saved as one, saying so can't throw too.
      console.error(`[store] session ${JSON.stringify(old?.id)} didn't move to pairs (${e instanceof Error ? e.message : String(e)}); left as it was`);
      return old;
    }
  });
  function pairOf(old: OldThread): Thread {
    const { lead, leadSession: _ls, route, dual: _d, after, checks, trial, ...t } = old;
    const moved: Thread = { ...t };
    let pair: { agent: string; sidekick?: string } | undefined;
    // The Demo played planner and builder both: it stays one model.
    if (lead && lead !== t.agent) {
      const sidekick = t.model ?? bare(t.agent);
      pair = { agent: lead, sidekick: sidekick && sidekick !== bare(lead) ? sidekick : undefined };
      // The model and effort were the builder's; the lead goes by its own.
      delete moved.model;
      delete moved.effort;
    } else if (route?.cast?.strong) {
      const { strong, everyday } = route.cast;
      pair = { agent: `@${strong}`, sidekick: everyday && everyday !== strong ? everyday : undefined };
      delete moved.model;
    }
    // A Refine's own conversation, under the key a sidekick of that model keeps its own: it would resume it. The lead's is providerSession.
    if (moved.sessions) {
      const kept = Object.fromEntries(Object.entries(moved.sessions).filter(([k]) => !k.startsWith("@")));
      if (Object.keys(kept).length) moved.sessions = kept;
      else delete moved.sessions;
    }
    if (pair) {
      moved.agent = pair.agent;
      if (pair.sidekick) moved.sidekick = pair.sidekick;
      else delete moved.sidekick;
      delete moved.providerSession;
      delete moved.sessions;
      // A fork that never ran its first turn would branch the old builder's own conversation as the lead's (Runtime.realFork):
      // it starts from the conversation as text instead.
      if (moved.forkSession !== undefined) moved.forkSession = "";
      if (moved.turnBy && moved.turnBy !== moved.agent) delete moved.turnBy;
    }
    if ((after === "off" || checks?.by === null) && moved.review === undefined) moved.review = false;
    if (trial) moved.archived = true;
    return moved;
  }
  // Saved as null, picks are none: a default in the pattern only stands in for undefined.
  const { mode, dual: _d, after, route: _r, approvePlans: _a, picks: was, ...rest } = s.settings;
  const old: OldPicks = was ?? {};
  const start = rest.start ?? (mode === "solo" ? "fast" : mode ? "pair" : undefined);
  const picks = Object.fromEntries(Object.entries({ lead: old.lead ?? old.frontier, sidekick: old.sidekick ?? old.cheaper, checker: old.checker }).filter(([, v]) => v)) as ModelPicks;
  const settings: Settings = { ...rest, ...(Object.keys(picks).length ? { picks } : {}), ...(start ? { start } : {}), ...(after === "off" && rest.review === undefined ? { review: false } : {}), pairVersion: 1 };
  return { settings, threads };
}

/** What settings said before modes, read once by `fromWorkStyle`. */
type Legacy = {
  workStyle?: "model" | "lead" | "team";
  team?: unknown;
  setups?: { id: string; lead: string | null; stages: { who: string; job: string }[] }[];
  setup?: string;
  route?: { level?: string; cast?: { everyday?: string; strong?: string; judge?: string; critics?: string[] } };
};

/**
  Settings from before modes, read once, into the shape `toPairs` reads next. A lead and a coder
  (or a setup with a lead) becomes Plan, the rest Solo. Your picks for routed sessions become your
  models (everyday the cheaper, strong the frontier, the judge the checker). Without them, a setup
  that wrote in stages with bare models (DeepSeek builds, Opus improves) makes its first your
  cheaper model and its last your frontier one; when it was the way you worked, its frontier
  model refined each change, as it did.
*/
export function fromWorkStyle(old: Partial<OldSettings> & Legacy): Partial<OldSettings> {
  const { workStyle, team: _team, setups = [], setup, route, ...rest } = old;
  const active = setups.find((x) => x.id === setup) ?? setups[0];
  const mode = workStyle === "lead" || (workStyle === "team" && active?.lead) ? "plan" : "solo";
  const routed = route?.cast ?? {};
  const staged = setups.find((x) => x.stages.length > 1 && x.stages.every((st) => st.who.startsWith("@")));
  const picks: OldPicks = routed.everyday || routed.strong || routed.judge ? { cheaper: routed.everyday, frontier: routed.strong, checker: routed.judge } : staged ? { cheaper: staged.stages[0].who.slice(1), frontier: staged.stages[staged.stages.length - 1].who.slice(1) } : {};
  const kept = Object.fromEntries(Object.entries(picks).filter(([, v]) => v)) as OldPicks;
  const refined = workStyle === "team" && staged && active?.id === staged.id && !active.lead;
  return { ...rest, mode, ...(Object.keys(kept).length ? { picks: kept } : {}), ...(refined ? { after: "refine" as const } : {}), route: route?.level ? { level: route.level } : undefined };
}

export class Store {
  readonly home: string;
  private state: State;
  private items = new Map<string, Item[]>();
  /** When each timeline in memory was last asked for, so the ones nobody has used in a while can go (letGoTimelines). */
  private usedAt = new Map<string, number>();
  /** Threads removed while this engine runs: a late write from a turn still winding down (sink.end) can't bring back their log. */
  private removed = new Set<string>();
  private listeners = new Set<Listener>();
  private saveTimer: NodeJS.Timeout | null = null;

  /** Known values out of what is shown and saved (vault-hide.ts), once Vault has said which they are; what a streamed text holds back goes by its item. */
  private hiding: { hider: Hider; streams: Streams } | undefined;
  set hider(h: Hider) {
    this.hiding = { hider: h, streams: new Streams(h) };
  }

  constructor(home = process.env.LINER_HOME || join(homedir(), ".liner-code")) {
    this.home = home;
    mkdirSync(join(home, "threads"), { recursive: true });
    const file = join(home, "state.json");
    const saved = loadState<Omit<State, "settings"> & { settings: OldSettings & Legacy }>(file);
    // Saved last by a version from before bots: they come back from the copy beside it. A home still without a bot after that isn't
    // a leftover of a crash, so it is noted and kept, whatever is made of it later (bots.ts start).
    const botless = !("bots" in saved) && Array.isArray(saved.projects);
    if (botless && existsSync(file) && !existsSync(join(home, BEFORE_BOTS))) {
      try {
        writeAtomic(join(home, BEFORE_BOTS), readFileSync(file, "utf8"), { mode: 0o600 });
      } catch (e) {
        // With no room for it the engine starts all the same, and the next start tries again while nothing was saved.
        console.error(`[store] ${BEFORE_BOTS} couldn't be saved (${e instanceof Error ? e.message : String(e)})`);
      }
    }
    const back = botsBack(home, saved);
    if (back) console.error(`[store] state.json came without its bots, as an older version saves it; ${back.bots!.length} back from ${BOTS_BESIDE}`);
    Object.assign(saved, back);
    // Before anything reads one: an API endpoint's id as it is now, and no account's that reads as an endpoint's.
    const moved = moveEndpointIds(saved as Parameters<typeof moveEndpointIds>[0]);
    // Before anything is moved to pairs, the state as it was is kept once beside it, for the owner to find.
    const pairsDue = Boolean(saved.settings && !saved.settings.pairVersion);
    // Settings from before modes had neither a mode nor pairs.
    const beforeModes = Boolean(pairsDue && saved.settings && !saved.settings.mode);
    const before = join(home, BEFORE_PAIRS);
    if (pairsDue && !existsSync(before)) {
      if (existsSync(file)) copyFileSync(file, before);
      else writeFileSync(before, JSON.stringify(saved, null, 2));
    }
    // A session saved as null (or anything else that isn't one) is no session: dropped here, before anything below reads it. So is a
    // bot, its work and all else of bots: one null among them stopped the engine from starting.
    const kept = <T>(list: unknown, one: string): T[] => {
      const all: unknown[] = Array.isArray(list) ? list : [];
      const real = all.filter((x) => x !== null && typeof x === "object" && !Array.isArray(x));
      if (real.length < all.length) console.error(`[store] ${all.length - real.length} saved ${one}(s) that weren't ${one}s left out`);
      return real as T[];
    };
    const threads = kept<Thread>(saved.threads, "session");
    const bots = kept<Bot>(saved.bots, "bot");
    this.state = {
      projects: saved.projects ?? [],
      threads,
      agents: saved.agents?.length ? saved.agents : defaultAgents(),
      // Read as it was saved; `toPairs` below moves what's from before pairs, and only then is it on pairs: a save before
      // that (the moves above it) mustn't mark it moved. A fresh install has nothing to move, so it's on pairs at once.
      settings: { ...defaultSettings, ...(!saved.settings ? { pairVersion: 1, swarmVersion: 1 } : beforeModes ? fromWorkStyle(saved.settings) : saved.settings) } as Settings,
      groups: saved.groups ?? [],
      // A state.json from before bots has none.
      bots,
      botTasks: kept<BotTask>(saved.botTasks, "bot task").map(taskAsRead),
      // Nor one from before folders: every bot is in none.
      botFolders: foldersAsSaved(saved.botFolders, bots, threads),
      // Nor one from before group chats.
      // Groups saved before they had members read as their lead alone.
      botGroups: kept<BotGroup>(saved.botGroups, "group").map(groupAsSaved),
      // Nor asks between bots.
      botAsks: kept<BotAsk>(saved.botAsks, "ask"),
      // Nor bots waking by themselves (contracts/src/wakes.ts).
      botRoutines: kept<BotRoutine>(saved.botRoutines, "routine"),
      botWaits: kept<BotWait>(saved.botWaits, "wait"),
      wakeRuns: kept<WakeRun>(saved.wakeRuns, "wake"),
      // Nor moves between computers (bot-move.ts).
      botMoves: kept<BotMoveRecord>(saved.botMoves, "move"),
      // Nor plans in bots' own chats, or messages between them.
      botPlans: kept<BotPlan>(saved.botPlans, "plan"),
      botTalks: kept<BotTalk>(saved.botTalks, "talk"),
      // Nor the apps bots may use (apps-composio/service.ts).
      apps: appsAsSaved(saved.apps),
      // Nor sessions that went to a server.
      trips: kept<Trip>(saved.trips, "trip"),
      tripSeen: Object.fromEntries(Object.entries(saved.tripSeen && typeof saved.tripSeen === "object" ? saved.tripSeen : {}).filter(([, n]) => Number.isFinite(n))),
      ...(typeof saved.tripMac === "string" ? { tripMac: saved.tripMac } : {}),
      ...(typeof saved.tripMachine === "string" ? { tripMachine: saved.tripMachine } : {}),
      tripGone: Array.isArray(saved.tripGone) ? saved.tripGone.filter((x) => typeof x === "string") : [],
    };
    const left = botless ? this.state.projects.filter((p) => p.kind === "bot" && !bots.some((b) => b.projectId === p.id)).map((p) => p.id) : (Array.isArray(saved.botHomesKept) ? saved.botHomesKept : []).filter((id) => this.state.projects.some((p) => p.id === id));
    if (left.length) this.state.botHomesKept = left;
    if (beforeModes) this.flush();
    // The no-project folder is named "No project" now (api.ts project.scratch): one an older copy listed as Scratch takes the
    // name as the store loads, not only once a session with no project starts. Told by its folder, so a project of yours that
    // happens to be named Scratch keeps its name.
    const scratch = join(home, "Scratch");
    for (const p of this.state.projects) if (p.path === scratch && p.name === "Scratch") p.name = NO_PROJECT;
    // Settling became yours to do: the rules that used to be on by default are switched off once.
    if (saved.settings && (saved.settings.settleVersion ?? 1) < 2) {
      this.state.settings = { ...this.state.settings, settleDays: 0, settleOnMerge: false, settleOnRoutine: false, settleVersion: 2 };
      this.flush();
    }
    // Permissions came down to four: Auto (the default now), Manual, Reviewer decides, Full access.
    if (saved.settings && (saved.settings.accessVersion ?? 1) < 2) {
      Object.assign(this.state, fourLevels(this.state));
      this.flush();
    }
    // Plan and Auto became pairs, and After the Reviewer's switch.
    // One that fails as a whole leaves the state as it was and unmarked, to be tried again on the next start, rather than
    // keeping the engine from starting at all.
    if (pairsDue) {
      try {
        Object.assign(this.state, toPairs(this.state));
        this.flush();
      } catch (e) {
        console.error(`[store] the sessions didn't move to pairs (${e instanceof Error ? e.message : String(e)}); they'll be tried again on the next start`);
      }
    }
    // Turning a team on used to write down on the session how many run at once as the setting was then, though nobody had picked it
    // there, and a change of the setting never reached it. One that says the default, or what the setting says now, goes by the setting
    // again; any other number was somebody's choice, and stays.
    if (saved.settings && !saved.settings.swarmVersion) {
      const now = swarmMaxOf(this.state.settings.swarmMaxActive);
      for (const t of this.state.threads) if (t.swarm && (t.swarm.maxActive === SWARM_MAX_DEFAULT || t.swarm.maxActive === now)) delete t.swarm.maxActive;
      // Written with whatever is saved next: until then the same start moves them the same way.
      this.state.settings = { ...this.state.settings, swarmVersion: 1 };
    }
    // Written down at once, so what came back is in state.json again whatever happens next. With no room for it the engine starts all
    // the same, and it is tried again by itself.
    if (back || moved || (botless && left.length)) this.saveByItself();
    // A start edited by hand into something that isn't one of its forms reads as unset, here once, so neither Home's
    // picker nor Settings has to guard against it (settings.save refuses one through /rpc).
    if (this.state.settings.start !== undefined && !startIn(this.state.settings.start)) delete this.state.settings.start;
    // What still ran in the background went with the engine, and says so to nobody: kept by name before its rows are settled. After a
    // quit it was written down as the quit began (Runtime.shutdown); after a crash it is what the thread last said.
    for (const t of this.state.threads) {
      if (t.remote) continue;
      t.cutWork = this.cutOff(t);
      delete t.leftWork;
    }
    // A thread that was working when the engine stopped is not working any more. One whose question
    // still asks stays in Needs you: it outlives the turn that asked (timeline()). So does one the
    // Reviewer blocked (Thread.held): the block is the Reviewer's last word, not part of a turn.
    // Another computer's mirror (Thread.remote) is as that computer last said: it may well still be working there.
    for (const t of this.state.threads)
      if ((t.status === "running" || t.status === "waiting") && !t.remote) {
        if (t.status === "waiting" && t.held === "review" && t.verdict?.state === "blocked") continue;
        // What it did on a server waits beside the person's files for them to pick (trips.ts), whatever engine runs.
        // So is it with one that asks for something there.
        if (t.status === "waiting" && this.state.trips.some((x) => x.threadId === t.id && ((x.step === "aside" && !x.settled) || (tripOpen(x) && x.there?.status === "waiting")))) continue;
        const asking = t.status === "waiting" && this.timeline(t.id).some((x) => x.kind === "question" && x.state === "asking");
        t.status = asking ? "waiting" : "idle";
        if (!asking) t.held = undefined;
        t.unread = true;
        // The turn it was in the middle of was cut off, and timeline() settles its mark as stopped: its row says Stopped, not
        // Finished. Not when only a review of a turn that had finished was.
        const mark = this.peek(t.id, ["turn"]).findLast((x) => x.kind === "turn");
        if (mark?.kind === "turn" && (mark.status === "running" || mark.status === "stopped")) t.stopped = true;
        // A review it was in the middle of ended with it (its item settles as an error when read).
        if (t.verdict?.state === "checking") t.verdict = undefined;
      }
    // Its agents in the background went with the engine's tool process too (timeline() settles their rows).
    for (const t of this.state.threads) if (t.agentsAtWork || t.teamGoes) t.agentsAtWork = t.teamGoes = undefined;
    // What it was doing went with its turn: a line saved by chance alongside a later save is never read back.
    for (const t of this.state.threads) if (t.doing) t.doing = undefined;
    // So did how fast it was writing: a turn that was cut off has no figure, and what is saved of it would read as still going.
    for (const t of this.state.threads) if (!t.remote && (t.speed?.live || t.speed?.sidekick?.live)) delete t.speed;
    // What only reads (a bot's chat, say) still does where an older version, for which it was a session like any, let it do more.
    for (const t of this.state.threads) if (heldRead(t)) t.access = "read";
    // So did a compaction beside the chat: nothing of it carries on, and the message box offers it again. What was sent while it went only
    // waited for it, so it is marked to go by itself, as what waited for a line is, and isn't held as a queue found on starting up is.
    for (const t of this.state.threads)
      if (t.compacting) {
        const since = t.compacting.at;
        if (t.queue?.some((q) => q.at >= since)) t.queue = t.queue.map((q) => (q.at >= since ? { ...q, offline: true as const } : q));
        delete t.compacting;
      }
    // So did the tool that could take a message mid-turn: no turn runs, so nothing offers Steer.
    for (const t of this.state.threads) if (t.steers) delete t.steers;
    // And a steer it couldn't take only waits in the queue now, like any message: its row stops saying why.
    for (const t of this.state.threads) if (t.queue?.some((q) => q.unsteered)) t.queue = t.queue.map(({ unsteered: _, ...q }) => q);
    // So did its plan's count, which is the timeline's: worked out again as the next turn's mark is put (putSteps).
    for (const t of this.state.threads) if (t.steps) delete t.steps;
    // What it asked goes with the ask: only a question still open keeps its session waiting, and its words. The saved words
    // may be an approval's that just expired over an older question, so a session still waiting has them worked out again.
    for (const t of this.state.threads) {
      const asking = t.status === "waiting" ? this.askingNow(t.id) : undefined;
      if (asking) t.asking = asking;
      else delete t.asking;
    }
  }

  on(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  /** Events sent so far: each goes out numbered, so the app can tell one a snapshot holds from one after it. */
  seq = 0;
  emit(e: EngineEvent) {
    if (e.type === "notify" && this.hiding) e = this.hiding.hider.deep(e);
    this.seq++;
    for (const fn of this.listeners) fn(e);
  }

  get projects() {
    return this.state.projects;
  }
  get threads() {
    return this.state.threads;
  }
  get agents() {
    return this.state.agents;
  }
  get settings() {
    return this.state.settings;
  }
  get groups() {
    return this.state.groups;
  }
  setGroups(groups: SidebarGroup[]) {
    this.state.groups = groups;
    // Sessions in a group that's gone go back to sorting by state.
    for (const t of this.state.threads) if (t.group && !groups.some((g) => g.id === t.group)) t.group = undefined;
    this.save();
    this.emit({ type: "groups", groups });
    return groups;
  }

  get bots() {
    return this.state.bots;
  }
  get botTasks() {
    return this.state.botTasks;
  }
  /** Bots' homes that no bot names since an older version saved the state without its bots: never taken for a crash's leftovers. */
  get botHomesKept(): readonly string[] {
    return this.state.botHomesKept ?? [];
  }
  bot(id: string) {
    const b = this.state.bots.find((x) => x.id === id);
    if (!b) throw new Error(`No bot ${id}`);
    return b;
  }
  putBot(b: Bot) {
    const i = this.state.bots.findIndex((x) => x.id === b.id);
    if (i < 0) this.state.bots.push(b);
    else this.state.bots[i] = b;
    this.save();
    this.emit({ type: "bot", bot: b });
    return b;
  }
  removeBot(id: string) {
    this.state.bots = this.state.bots.filter((b) => b.id !== id);
    this.save();
    this.emit({ type: "bot.removed", id });
  }
  /**
    Keeps a piece of work as it is now. Past TASKS_KEPT that ended, the oldest whose session is gone go, and one whose session is
    still there stays for its Land with only the start of its brief. Left as it is: work of a plan or a group that is kept (its
    card shows it, and Try again gives its brief again), work whose end is still to be heard, and work pushed from a server that
    isn't landed here yet.
  */
  putTask(task: BotTask) {
    const i = this.state.botTasks.findIndex((x) => x.id === task.id);
    if (i < 0) this.state.botTasks.push(task);
    else this.state.botTasks[i] = task;
    const over = this.state.botTasks.length - TASKS_KEPT;
    const old = over > 0 ? new Set(this.state.botTasks.filter((x) => x.state !== "line" && x.state !== "working").slice(0, -TASKS_KEPT)) : undefined;
    if (old?.size) {
      const inUse = new Set([...this.state.botPlans, ...this.state.botGroups, ...this.state.botAsks.filter((x) => !x.heard)].map((x) => x.id));
      const has = new Set(this.state.threads.map((t) => t.id));
      const stays = (x: BotTask) => !old.has(x) || x.id === task.id || x.hearing !== undefined || [x.planId, x.groupId, x.askId].some((id) => id !== undefined && inUse.has(id)) || (x.pushed !== undefined && x.landed === undefined);
      this.state.botTasks = this.state.botTasks.flatMap((x) => (stays(x) ? [x] : x.threadId === undefined || !has.has(x.threadId) ? [] : [x.brief.length > BRIEF_KEPT ? { ...x, brief: `${x.brief.slice(0, BRIEF_KEPT)}…` } : x]));
    }
    this.save();
    this.emit({ type: "bot.task", task });
    return task;
  }
  /** The person's folders in the Bots list, in their order (bot-folders.ts). */
  get botFolders() {
    return this.state.botFolders;
  }
  setBotFolders(folders: BotFolder[]) {
    this.state.botFolders = folders;
    this.save();
    this.emit({ type: "bot.folders", folders });
    return folders;
  }
  get botGroups() {
    return this.state.botGroups;
  }
  botGroup(id: string) {
    const g = this.state.botGroups.find((x) => x.id === id);
    if (!g) throw new Error("There's no such group.");
    return g;
  }
  putBotGroup(g: BotGroup) {
    const i = this.state.botGroups.findIndex((x) => x.id === g.id);
    if (i < 0) this.state.botGroups.push(g);
    else this.state.botGroups[i] = g;
    this.save();
    this.emit({ type: "bot.group", group: g });
    return g;
  }
  removeBotGroup(id: string) {
    this.state.botGroups = this.state.botGroups.filter((g) => g.id !== id);
    this.save();
    this.emit({ type: "bot.group.removed", id });
  }
  get botAsks() {
    return this.state.botAsks;
  }
  /** Keeps an ask as it is now; past ASKS_KEPT, the oldest that ended and were heard go. */
  putBotAsk(a: BotAsk) {
    const i = this.state.botAsks.findIndex((x) => x.id === a.id);
    if (i < 0) this.state.botAsks.push(a);
    else this.state.botAsks[i] = a;
    if (this.state.botAsks.length > ASKS_KEPT) {
      const over = this.state.botAsks.length - ASKS_KEPT;
      const old = new Set(this.state.botAsks.filter((x) => (x.state === "answered" || x.state === "dropped") && x.heard).slice(0, over).map((x) => x.id));
      this.state.botAsks = this.state.botAsks.filter((x) => !old.has(x.id));
    }
    this.save();
    this.emit({ type: "bot.ask", ask: a });
    return a;
  }
  /** Plans in bots' own chats (bot-plan.ts), and what went between bots there since the person last wrote (bot-asks.ts). */
  get botPlans() {
    return this.state.botPlans;
  }
  putPlan(p: BotPlan) {
    const i = this.state.botPlans.findIndex((x) => x.id === p.id);
    if (i < 0) this.state.botPlans.push(p);
    else this.state.botPlans[i] = p;
    const over = this.state.botPlans.length - PLANS_KEPT;
    if (over > 0) {
      const old = new Set(this.state.botPlans.filter((x) => x.id !== p.id && (x.state === "replaced" || x.ended !== undefined)).slice(0, over).map((x) => x.id));
      this.state.botPlans = this.state.botPlans.filter((x) => !old.has(x.id));
    }
    this.save();
    this.emit({ type: "bot.plan", plan: p });
    return p;
  }
  /** The apps the person connected for their bots: who may use each, and what is done with a change (apps-composio/service.ts). */
  get apps() {
    return this.state.apps;
  }
  setApps(apps: ConnectedApp[]) {
    this.state.apps = apps;
    this.save();
  }
  get botTalks() {
    return this.state.botTalks;
  }
  putTalk(t: BotTalk) {
    this.state.botTalks = [...this.state.botTalks.filter((x) => x.botId !== t.botId), t];
    this.save();
    this.emit({ type: "bot.talk", talk: t });
    return t;
  }
  /** A bot's plans and its count go with it: the app drops them as the bot goes. */
  removeBotTeam(botId: string) {
    this.state.botPlans = this.state.botPlans.filter((x) => x.botId !== botId);
    this.state.botTalks = this.state.botTalks.filter((x) => x.botId !== botId);
    this.save();
  }
  /** Bots' routines, their waits and the log of their wakes (contracts/src/wakes.ts, bot-wakes.ts). */
  get botRoutines() {
    return this.state.botRoutines;
  }
  putRoutine(r: BotRoutine) {
    const i = this.state.botRoutines.findIndex((x) => x.id === r.id);
    if (i < 0) this.state.botRoutines.push(r);
    else this.state.botRoutines[i] = r;
    this.save();
    this.emit({ type: "bot.routine", routine: r });
    return r;
  }
  removeRoutine(id: string) {
    this.state.botRoutines = this.state.botRoutines.filter((x) => x.id !== id);
    this.save();
    this.emit({ type: "bot.routine.removed", id });
  }
  get botWaits() {
    return this.state.botWaits;
  }
  /**
    Keeps a wait as it is now; past WAITS_KEPT the oldest that ended go. Never one still waiting, one that woke its bot in the last
    hour (the hourly limit counts it), or one whose run is still to come or going.
  */
  putWait(w: BotWait) {
    const i = this.state.botWaits.findIndex((x) => x.id === w.id);
    if (i < 0) this.state.botWaits.push(w);
    else this.state.botWaits[i] = w;
    const over = this.state.botWaits.length - WAITS_KEPT;
    if (over > 0) {
      const hour = Date.now() - 3_600_000;
      const going = new Set(this.state.wakeRuns.filter((r) => r.state === "due" || r.state === "waiting" || r.state === "running").map((r) => r.waitId));
      const old = new Set(this.state.botWaits.filter((x) => x.id !== w.id && x.state !== "waiting" && (x.wokenAt ?? 0) <= hour && !going.has(x.id)).slice(0, over).map((x) => x.id));
      this.state.botWaits = this.state.botWaits.filter((x) => !old.has(x.id));
    }
    this.save();
    this.emit({ type: "bot.wait", wait: w });
    return w;
  }
  get wakeRuns() {
    return this.state.wakeRuns;
  }
  /** Keeps a run as it is now; past WAKE_RUNS_MAX the oldest that ended go (one due, waiting or running is never let go). */
  putRun(r: WakeRun) {
    const i = this.state.wakeRuns.findIndex((x) => x.id === r.id);
    if (i < 0) this.state.wakeRuns.push(r);
    else this.state.wakeRuns[i] = r;
    if (this.state.wakeRuns.length > WAKE_RUNS_MAX) {
      const over = this.state.wakeRuns.length - WAKE_RUNS_MAX;
      const old = new Set(this.state.wakeRuns.filter((x) => x.state !== "due" && x.state !== "waiting" && x.state !== "running").slice(0, over).map((x) => x.id));
      this.state.wakeRuns = this.state.wakeRuns.filter((x) => !old.has(x.id));
    }
    this.save();
    this.emit({ type: "wake.run", run: r });
    return r;
  }

  /** The halves of moves this engine did (bot-move.ts), oldest first. */
  get botMoves() {
    return this.state.botMoves;
  }
  /** Keeps a move's half, written at once: the other engine is told only after it is on disk. */
  putMove(m: BotMoveRecord) {
    this.state.botMoves = [...this.state.botMoves.filter((x) => x.id !== m.id || x.side !== m.side), m].slice(-MOVES_KEPT);
    this.flush();
    return m;
  }

  /** Sessions' trips to a server and back (trips.ts), oldest first. */
  get trips(): readonly Trip[] {
    return this.state.trips;
  }
  /**
    Keeps a trip as it is now and, with `patch`, what changes with it on its session, in one write that is on disk before this returns:
    a session is frozen and known to be away, or here again and its trip over, never one without the other. When it can't be written
    both are as they were and this throws, so nobody goes on from what only memory holds.
  */
  putTrip(trip: Trip, patch?: Partial<Thread>): Trip {
    const [trips, i] = [this.state.trips, this.state.threads.findIndex((t) => t.id === trip.threadId)];
    const was = i < 0 ? undefined : this.state.threads[i];
    // One trip a session: the last word on it, whoever asks and however it came to that.
    const other = trips.find((x) => x.id !== trip.id && x.threadId === trip.threadId && (tripOpen(x) || x.step === "packing"));
    if (other && (tripOpen(trip) || trip.step === "packing")) throw new Error(`This session is on its way to ${other.server} already.`);
    trip = { ...trip, updatedAt: Date.now() };
    // The ones that are over go, oldest first, but for those the person or the server still has to hear of.
    const all = [...trips.filter((x) => x.id !== trip.id), trip];
    const over = new Set(all.filter((x) => !tripOpen(x) && !x.owes && !(x.step === "aside" && !x.settled) && x.id !== trip.id).slice(0, -TRIPS_KEPT));
    this.state.trips = all.filter((x) => !over.has(x));
    if (patch && was) this.patchThread(trip.threadId, patch);
    try {
      this.flush();
    } catch (e) {
      this.state.trips = trips;
      if (patch && was) ((this.state.threads[this.state.threads.findIndex((t) => t.id === trip.threadId)] = was), this.emit({ type: "thread", thread: was }));
      throw e;
    }
    this.emit({ type: "trip", trip });
    return trip;
  }
  /** What a server last said of a trip, for the app: nothing rests on it, so it is saved with whatever is saved next. */
  showTrip(trip: Trip) {
    if (!this.state.trips.some((x) => x.id === trip.id)) return;
    this.state.trips = this.state.trips.map((x) => (x.id === trip.id ? trip : x));
    this.save();
    this.emit({ type: "trip", trip });
  }
  /** Takes trips out: one that never left, or those of a session deleted. */
  dropTrips(gone: (t: Trip) => boolean) {
    this.state.trips = this.state.trips.filter((t) => !gone(t));
    this.save();
  }
  /**
    This home's own id, made the first time it is asked for. On another machine than the one it was made on (`machine`, a print of its
    hardware) it is another home: it gets an id of its own, and what the first one sent stays that one's (Trip.mac), which nothing here
    calls back by itself.
  */
  tripMac(machine?: string): string {
    const moved = Boolean(this.state.tripMac && machine && this.state.tripMachine && this.state.tripMachine !== machine);
    if (!this.state.tripMac || moved) {
      const [was, all] = [this.state, this.state.trips];
      if (moved) this.state.trips = all.map((t) => (t.mac ? t : { ...t, mac: was.tripMac!, owes: undefined }));
      this.state.tripMac = `mac_${randomBytes(12).toString("hex")}`;
      this.state.tripMachine = machine;
      this.flush();
      for (const t of this.state.trips) if (moved) this.emit({ type: "trip", trip: t });
    } else if (machine && !this.state.tripMachine) {
      this.state.tripMachine = machine;
      this.flush();
    }
    return this.state.tripMac!;
  }
  /** Whether a session was deleted on this Mac; `add` notes one, saved with the deletion itself. */
  tripGone(threadId: string, add = false): boolean {
    if (add && !this.state.tripGone.includes(threadId)) (this.state.tripGone = [...this.state.tripGone, threadId].slice(-5000)), this.save();
    return this.state.tripGone.includes(threadId);
  }
  /** The highest number heard of a session of a Mac's; `raise` notes a higher one, which counts once it is flushed. */
  tripSeen(key: string, raise = 0): number {
    const n = Math.max(this.state.tripSeen[key] ?? 0, raise);
    if (raise && n !== this.state.tripSeen[key]) this.state.tripSeen = { ...this.state.tripSeen, [key]: n };
    return n;
  }

  /** Takes a task out of the list. The app learns it with the bot's other news (bot or bot.removed), as no task is shown on its own. */
  removeTask(id: string) {
    this.state.botTasks = this.state.botTasks.filter((x) => x.id !== id);
    this.save();
  }

  project(id: string) {
    const p = this.state.projects.find((x) => x.id === id);
    if (!p) throw new Error(`No project ${id}`);
    return p;
  }
  thread(id: string) {
    const t = this.state.threads.find((x) => x.id === id);
    if (!t) throw new Error(`No thread ${id}`);
    return t;
  }
  /** The model that stands in for an agent that's gone, until `repairAgents` points its sessions elsewhere: the quicker of your two, once tools are found. */
  standIn = "claude:claude-sonnet-5-5";

  /** An agent by id, or a bare model ("@claude:claude-opus-5-5"). One that's gone is the stand-in model, never another of your agents. */
  agent(id: string): AgentProfile {
    if (id.startsWith("@")) return modelAgent(id, id.slice(id.indexOf(":") + 1));
    return this.state.agents.find((a) => a.id === id) ?? modelAgent(`@${this.standIn}`, this.standIn.slice(this.standIn.indexOf(":") + 1));
  }

  /**
    Sessions that name an agent that's gone carry on with the model it ran on: from `models` (the
    agents you just removed), else its last turn in the session, else `fallback`. A project that
    started with it starts as usual.
  */
  repairAgents(models: Map<string, string>, fallback: string) {
    const known = new Set(this.state.agents.map((a) => a.id));
    const live = (id?: string) => !id || id.startsWith("@") || known.has(id);
    const modelOf = (t: Thread, id: string) => {
      const turn = this.timeline(t.id).findLast((x) => x.kind === "turn" && x.agent === id);
      return models.get(id) ?? (turn?.kind === "turn" ? turn.model : undefined);
    };
    let changed = false;
    for (const t of this.state.threads) {
      if (live(t.agent) && live(t.turnBy)) continue;
      const agent = live(t.agent) ? t.agent : `@${modelOf(t, t.agent) ?? fallback}`;
      // Moved in place, so the session keeps its spot in the sidebar.
      Object.assign(t, { agent, turnBy: live(t.turnBy) ? t.turnBy : agent });
      this.emit({ type: "thread", thread: t });
      changed = true;
    }
    for (const p of this.state.projects)
      if (p.agent && !live(p.agent)) {
        p.agent = undefined;
        this.emit({ type: "project", project: p });
        changed = true;
      }
    if (changed) this.save();
    return changed;
  }

  /** A turn ran on a tool: its plan's windows are asked again. */
  onUsage?: (r: UsageRecord) => void;
  /** A turn reported one of its tool's plan windows. */
  onWindow?: (provider: ProviderId, w: LimitWindow) => void;
  /** Each record as it's logged, for the anonymous daily count (usage-ping.ts). */
  counted?: (r: UsageRecord) => void;
  /** Every turn's tokens and cost, one line each, for the Usage page. */
  logUsage(r: UsageRecord) {
    appendFileSync(join(this.home, "usage.jsonl"), `${JSON.stringify(r)}\n`);
    this.counted?.(r);
    this.onUsage?.(r);
  }
  /** usage.jsonl as read so far: its records, and how far into the file they go. Only what was added since is read next time. */
  private usageRead: { bytes: number; records: UsageRecord[] } = { bytes: 0, records: [] };
  usage(from: number): UsageRecord[] {
    const file = join(this.home, "usage.jsonl");
    const size = statSync(file, { throwIfNoEntry: false })?.size;
    if (size === undefined) return (this.usageRead = { bytes: 0, records: [] }), [];
    // Shorter than what was read: it was replaced, so it's read again from the start.
    if (size < this.usageRead.bytes) this.usageRead = { bytes: 0, records: [] };
    if (size > this.usageRead.bytes) {
      const fd = openSync(file, "r");
      let text: string;
      try {
        const buf = Buffer.alloc(size - this.usageRead.bytes);
        text = buf.subarray(0, readSync(fd, buf, 0, buf.length, this.usageRead.bytes)).toString("utf8");
      } finally {
        closeSync(fd);
      }
      // Up to the last whole line: one still being written is read when it ends.
      const end = text.lastIndexOf("\n") + 1;
      for (const line of text.slice(0, end).split("\n")) {
        if (!line) continue;
        try {
          const r = JSON.parse(line) as UsageRecord;
          // One endpoint is one row, whichever tool ran it when the line was written.
          this.usageRead.records.push(/\.api-/.test(`${r.provider} ${r.agent}`) ? { ...r, provider: endpointRef(r.provider ?? ""), agent: endpointRef(r.agent ?? "") } : r);
        } catch {
          // a torn line
        }
      }
      this.usageRead.bytes += Buffer.byteLength(text.slice(0, end));
    }
    return this.usageRead.records.filter((r) => r.at >= from);
  }

  /** Forgets a thread and its timeline. */
  removeThread(id: string) {
    this.state.threads = this.state.threads.filter((t) => t.id !== id);
    this.items.delete(id);
    this.usedAt.delete(id);
    this.removed.add(id);
    rmSync(this.logFile(id), { force: true });
    this.save();
  }

  putProject(p: Project) {
    const i = this.state.projects.findIndex((x) => x.id === p.id);
    if (i < 0) this.state.projects.push(p);
    else this.state.projects[i] = p;
    this.save();
    this.emit({ type: "project", project: p });
    return p;
  }
  removeProject(id: string) {
    this.state.projects = this.state.projects.filter((p) => p.id !== id);
    this.state.threads = this.state.threads.filter((t) => t.projectId !== id);
    this.save();
    this.emit({ type: "project.removed", id });
  }

  putThread(t: Thread) {
    t = this.cleanThread(t);
    // A security scan (and a question about a finding) only reads: whatever asks for more (a plan approved, a patch) leaves it at Read only.
    // So does a bot's chat (it only talks) and the work of a bot that only reads.
    if (heldRead(t) && t.access !== "read") t = { ...t, access: "read" };
    // A bot's chat never ends and is in no list of sessions: nothing puts it away, settles, snoozes or groups it. Its pin is the
    // bot's own in the Bots list; a group chat and a seat have none.
    if (t.bot !== undefined && (t.archived || t.archivedAt !== undefined || t.done || t.snoozedUntil !== undefined || t.pinned || t.group !== undefined || t.wake)) {
      t = { ...t };
      for (const k of ["archived", "archivedAt", "done", "snoozedUntil", "group", "wake"] as const) delete t[k];
      if (!t.pinned || t.room !== undefined || t.seat !== undefined) delete t.pinned;
    }
    // One opened from Imported is a session like any other, for good, once a message goes to it (its turn runs or it waits in the queue,
    // whichever way it came: carried does it sooner, as it is sent) or the person archives it, gives it a goal or a team. Until then it
    // keeps its own time, so looking at it moves nothing.
    if (t.imported && (t.status === "running" || t.queue?.length || t.archived || t.goal || t.swarm?.enabled)) {
      t = { ...t };
      delete t.imported;
    }
    if (!t.imported) t.updatedAt = Date.now();
    this.removed.delete(t.id);
    // Only a running turn is doing anything: a session that stops, ends, fails or waits on you says so at once.
    if (t.doing && t.status !== "running") t = { ...t, doing: undefined };
    // What it waits on you for is said only while it waits, from the newest ask still open; every way into waiting and out of it comes through here.
    const asking = t.status === "waiting" ? this.askingNow(t.id) : undefined;
    if (asking?.text !== t.asking?.text) {
      t = { ...t, asking };
      if (!asking) delete t.asking;
    }
    const i = this.state.threads.findIndex((x) => x.id === t.id);
    // How far its plan has got is the store's own count (putSteps): a copy of the thread from before it moved can't put an older one back.
    const steps = i < 0 ? undefined : this.state.threads[i].steps;
    if (steps !== t.steps) {
      t = { ...t, steps };
      if (!steps) delete t.steps;
    }
    if (i < 0) this.state.threads.push(t);
    else this.state.threads[i] = t;
    this.save();
    this.emit({ type: "thread", thread: t });
    // A message in its side chat is written in the session too.
    if (t.sideOf && (t.status === "running" || t.queue?.length)) this.carried(t.sideOf);
    return t;
  }
  /**
    A message is on its way to a session, or to its side chat: one opened from Imported is carried on from this moment, before anything
    waits, so nothing that lets go of Imported meanwhile takes the message with it. Nothing for any other session.
  */
  carried(id: string) {
    const t = this.state.threads.find((x) => x.id === id);
    const own = t?.sideOf ? this.state.threads.find((x) => x.id === t.sideOf) : t;
    if (own?.imported) this.patchThread(own.id, { imported: undefined });
  }
  patchThread(id: string, patch: Partial<Thread>) {
    const t = this.thread(id);
    // A session that starts waiting on you is news until you open it, as a notification is: the app clears it as you look
    // (unread.ts), and the sidebar draws a question you have seen in grey. Every way into waiting comes through here; a new ask
    // while it already waits is marked where the ask is put (putItem).
    const news = patch.status === "waiting" && t.status !== "waiting" && patch.unread === undefined ? { unread: true } : {};
    // When it was put away (Thread.archivedAt), set here so every way of archiving keeps it, and only as it's archived: a
    // later change (opened, marked read) moves updatedAt but not this. Brought back, it goes.
    const put = patch.archived && !t.archived ? { archivedAt: Date.now() } : patch.archived === false ? { archivedAt: undefined } : {};
    return this.putThread({ ...t, ...patch, ...news, ...put });
  }
  /** What a session waits on you for now (Thread.asking): the newest approval, question or plan still asking, in a few words. */
  private askingNow(id: string): Thread["asking"] {
    const it = this.askOpen(id);
    const text = it && askingOf(it);
    return text ? { text } : undefined;
  }
  /** The newest approval, question or plan of a session that still asks. */
  askOpen(id: string) {
    return this.timeline(id).findLast((x): x is Extract<Item, { kind: "approval" | "question" | "proposal" }> => (x.kind === "approval" || x.kind === "question" || x.kind === "proposal") && x.state === "asking");
  }
  /**
    What a running session is doing now (Thread.doing), or nothing. It changes often, so it is cheap: sent to the app, but
    it neither moves the session in the sidebar (updatedAt) nor saves by itself, and it is dropped when the engine starts.
    Set only while the session runs; cleared whatever it is doing.
  */
  setDoing(id: string, doing: Thread["doing"]) {
    const i = this.state.threads.findIndex((x) => x.id === id);
    if (i < 0) return;
    const t = this.state.threads[i];
    if (doing && this.hiding) doing = this.hiding.hider.deep(doing);
    if (doing && t.status !== "running") return;
    if (t.doing?.text === doing?.text) return;
    const next: Thread = { ...t, doing };
    if (!doing) delete next.doing;
    this.state.threads[i] = next;
    this.emit({ type: "thread", thread: next });
  }
  /**
    A session's pull request, read again (pr.status, the minute's watch), saved only where it says something new. A title alone, read for
    the first time or reworded on GitHub, is no news of the session's: it doesn't move it in the sidebar (updatedAt).
  */
  readPr(id: string, pr: NonNullable<Thread["pr"]>) {
    const i = this.state.threads.findIndex((x) => x.id === id);
    if (i < 0) return;
    const was = this.state.threads[i].pr;
    if (was?.number !== pr.number || was.state !== pr.state || !sameChecks(was.checks, pr.checks) || was.checks?.since !== pr.checks?.since) return void this.patchThread(id, { pr });
    if (was.title === pr.title) return;
    const next = this.cleanThread({ ...this.state.threads[i], pr });
    this.state.threads[i] = next;
    this.emit({ type: "thread", thread: next });
    this.save();
  }
  /** What a session that follows its pull request has read of it (Thread.follow). Nothing happened in the session, so it doesn't move in the sidebar (updatedAt). */
  keepFollow(id: string, follow: NonNullable<Thread["follow"]>) {
    const i = this.state.threads.findIndex((x) => x.id === id);
    if (i < 0 || !this.state.threads[i].follow) return;
    const next = this.cleanThread({ ...this.state.threads[i], follow });
    this.state.threads[i] = next;
    this.emit({ type: "thread", thread: next });
    this.save();
  }
  /** A session's name as a model wrote it, or as Undo puts it back. Nothing happened in the session, so it doesn't move in the sidebar (updatedAt). */
  setTitle(id: string, title: string, named: Thread["named"]) {
    const i = this.state.threads.findIndex((x) => x.id === id);
    if (i < 0) return;
    const next = this.cleanThread({ ...this.state.threads[i], title, named });
    if (!named) delete next.named;
    this.state.threads[i] = next;
    this.emit({ type: "thread", thread: next });
    this.save();
  }
  /**
    A compaction beside the chat began or ended (Thread.compacting), with what its end changes. The person sees a session at rest, so it
    doesn't move in the sidebar (updatedAt).
  */
  setCompacting(id: string, compacting: Thread["compacting"], more: Partial<Pick<Thread, "cacheUntil" | "usage">> = {}) {
    const i = this.state.threads.findIndex((x) => x.id === id);
    if (i < 0) return;
    const next: Thread = { ...this.state.threads[i], ...more, compacting };
    for (const k of ["compacting", "cacheUntil"] as const) if (next[k] === undefined) delete next[k];
    this.state.threads[i] = next;
    this.emit({ type: "thread", thread: next });
    this.save();
  }
  /**
    A session's usage (Thread.usage), as each report of a turn comes in. It changes often, so like setDoing it is only sent to
    the app: the next save (the turn's end patches its status) or the engine's quit writes it to state.json, rather than every
    token count rewriting the whole file.
  */
  setUsage(id: string, usage: Thread["usage"]) {
    const i = this.state.threads.findIndex((x) => x.id === id);
    if (i < 0) return;
    const next: Thread = { ...this.state.threads[i], usage };
    this.state.threads[i] = next;
    this.emit({ type: "thread", thread: next });
  }
  /** How fast a running turn is writing (Thread.speed, live): as often as usage, so like setUsage it is only sent to the app. */
  setSpeed(id: string, speed: Thread["speed"]) {
    const i = this.state.threads.findIndex((x) => x.id === id);
    if (i < 0 || this.state.threads[i].status !== "running") return;
    const next: Thread = { ...this.state.threads[i], speed };
    this.state.threads[i] = next;
    this.emit({ type: "thread", thread: next });
  }
  /**
    How far a session's plan has got (Thread.steps), counted again from its timeline as a plan or a turn's mark is put, so a
    working session's card in the sidebar never loads the timeline for it. Cheap, as doing is: sent to the app only when the
    count changes, and it neither moves the session in the sidebar (updatedAt) nor saves by itself.
  */
  private putSteps(id: string) {
    const i = this.state.threads.findIndex((x) => x.id === id);
    if (i < 0) return;
    const t = this.state.threads[i];
    const steps = planStepsOf(this.timeline(id)) ?? undefined;
    if (t.steps?.done === steps?.done && t.steps?.current === steps?.current && t.steps?.total === steps?.total) return;
    const next: Thread = { ...t, steps };
    if (!steps) delete next.steps;
    this.state.threads[i] = next;
    this.emit({ type: "thread", thread: next });
  }

  setAgents(agents: AgentProfile[]) {
    this.state.agents = agents;
    this.save();
    this.emit({ type: "agents", agents });
    return agents;
  }
  setSettings(patch: Partial<Settings>) {
    this.state.settings = { ...this.state.settings, ...patch };
    this.save();
    this.emit({ type: "settings", settings: this.state.settings });
    return this.state.settings;
  }

  /** The timeline of a thread, read from its log the first time it is asked for. */
  timeline(threadId: string): Item[] {
    const cached = this.items.get(threadId);
    if (cached) {
      this.usedAt.set(threadId, Date.now());
      return cached;
    }
    // Removed: nothing to read, and nothing kept for it.
    if (this.removed.has(threadId)) return [];
    this.usedAt.set(threadId, Date.now());
    const file = this.logFile(threadId);
    const byId = new Map<string, Item>();
    let lines = 0;
    if (existsSync(file)) {
      const text = readFileSync(file, "utf8");
      // A line a crash cut short: what's written next starts on a line of its own, or it goes with it.
      if (text && !text.endsWith("\n")) appendFileSync(file, "\n");
      for (const line of text.split("\n")) {
        if (!line) continue;
        lines++;
        try {
          const item = JSON.parse(line) as Item;
          byId.set(item.id, item);
        } catch {
          // A torn last line from a crash: skip it.
        }
      }
    }
    const list = [...byId.values()];
    // Anything left mid-stream or mid-step by a stopped engine is settled. A question stays: its
    // answer goes as your next message (Runtime.answerQuestion). A plan or a step to allow has nobody
    // to answer to any more: its turn waited on it, a planner's plan from before pairs included.
    // Not in another computer's mirror: its asks wait there, on that computer, whatever this engine did.
    const remote = this.state.threads.some((t) => t.id === threadId && t.remote);
    if (!remote) for (const it of list) settleItem(it);
    this.items.set(threadId, list);
    // Rewrite the log once it holds many more lines than items.
    if (lines > list.length * 3 + 50) this.rewrite(threadId);
    return list;
  }

  /** A thread's first message, read from its log only as far as it is: for a look at every session, whose logs together can be gigabytes. */
  firstMessage(threadId: string): Extract<Item, { kind: "user" }> | undefined {
    const mine = (x: Item | undefined): x is Extract<Item, { kind: "user" }> => x?.kind === "user";
    const cached = this.items.get(threadId);
    if (cached) return cached.find(mine);
    const file = this.logFile(threadId);
    if (this.removed.has(threadId) || !existsSync(file)) return undefined;
    const fd = openSync(file, "r");
    try {
      const piece = Buffer.alloc(1 << 16);
      const said = (line: Buffer) => {
        if (!line.includes('"kind":"user"')) return undefined;
        try {
          const item = JSON.parse(line.toString()) as Item;
          return mine(item) ? item : undefined;
        } catch {
          // A torn line from a crash: skip it.
          return undefined;
        }
      };
      // The start of a line whose end is in a piece still to come.
      let open: Buffer[] = [];
      for (let n = readSync(fd, piece); n > 0; n = readSync(fd, piece)) {
        const read = piece.subarray(0, n);
        let from = 0;
        for (let end = read.indexOf(10); end >= 0; end = read.indexOf(10, from)) {
          const found = said(Buffer.concat([...open, read.subarray(from, end)]));
          if (found) return found;
          open = [];
          from = end + 1;
        }
        open.push(Buffer.from(read.subarray(from)));
      }
      return said(Buffer.concat(open));
    } finally {
      closeSync(fd);
    }
  }

  /**
    What a thread has at work in the background that goes with the engine (Thread.cutWork), with what an earlier restart ended and its
    agent wasn't told of yet: the agents it sent (a team's workers are the team's to tell of), and what its tool said it runs.
  */
  cutOff(t: Thread): Thread["cutWork"] {
    const agents = t.agentsAtWork ? this.peek(t.id, ["tool"]).flatMap((x) => (x.kind === "tool" && x.agent && agentState(x) === "running" && !x.agent.taskId?.startsWith("swarm:") ? [x.agent.task || x.agent.name] : [])) : [];
    const was = t.cutWork?.names ?? [];
    const names = [...new Set([...was, ...agents, ...(t.leftWork ?? [])])];
    return names.length > was.length ? { names } : t.cutWork;
  }

  /** A thread's items of these kinds, read from its log without keeping the timeline in memory: for numbers and search across many sessions. */
  peek(threadId: string, kinds: Item["kind"][]): Item[] {
    const cached = this.items.get(threadId);
    if (cached) return cached.filter((x) => kinds.includes(x.kind));
    const file = this.logFile(threadId);
    if (!existsSync(file)) return [];
    const byId = new Map<string, Item>();
    const tags = kinds.map((k) => Buffer.from(`"kind":"${k}"`));
    const data = readFileSync(file);
    for (let start = 0; start < data.length; ) {
      const end = data.indexOf(10, start);
      const line = data.subarray(start, end < 0 ? data.length : end);
      start += line.length + 1;
      if (!tags.some((t) => line.includes(t))) continue;
      try {
        const item = JSON.parse(line.toString()) as Item;
        if (kinds.includes(item.kind)) byId.set(item.id, item);
      } catch {
        // A torn last line from a crash: skip it.
      }
    }
    return [...byId.values()];
  }

  /**
    Lets go of timelines in memory past the newest TIMELINES_KEPT, each unused for TIMELINE_IDLE_MS, that `busy` doesn't hold (a
    turn, a hold, a test run: Runtime's) and that hold nothing the log doesn't (nothing streaming, running or asking), so reading
    one again gives the same items. Called from a timer only, never in the middle of a call that holds a list. How many went.
  */
  letGoTimelines(busy: (threadId: string) => boolean, now = Date.now()) {
    let over = this.items.size - TIMELINES_KEPT;
    if (over <= 0) return 0;
    const live = (x: Item) => ((x.kind === "text" || x.kind === "reasoning") && x.streaming) || (x.kind === "tool" && (x.status === "running" || x.agent?.state === "running")) || ((x.kind === "approval" || x.kind === "proposal" || x.kind === "question") && x.state === "asking") || ((x.kind === "turn" || x.kind === "review") && x.status === "running");
    const idle = [...this.items.keys()].map((id) => [id, this.usedAt.get(id) ?? 0] as const).filter(([, at]) => now - at >= TIMELINE_IDLE_MS).sort((a, b) => a[1] - b[1]);
    let gone = 0;
    for (const [id] of idle) {
      if (over <= 0) break;
      const t = this.state.threads.find((x) => x.id === id);
      if (busy(id) || t?.status === "running" || t?.status === "waiting" || this.items.get(id)!.some(live)) continue;
      this.items.delete(id);
      this.usedAt.delete(id);
      over--;
      gone++;
    }
    return gone;
  }

  /** Adds or replaces an item, tells the app, and logs it unless it is still streaming. Nothing, for a thread removed meanwhile. */
  putItem(threadId: string, item: Item, log = true) {
    if (this.removed.has(threadId)) return item;
    if (this.hiding) item = this.cleanItem(item);
    const list = this.timeline(threadId);
    // From the end: the item that changes is nearly always one of the latest.
    const i = list.findLastIndex((x) => x.id === item.id);
    if (i < 0) list.push(item);
    else list[i] = item;
    this.emit({ type: "item", threadId, item });
    // A new ask (an approval, a question, a plan to approve) is news until you open the session, whatever it was doing
    // before: a second one while it already waits, or one after a Reviewer block, too. The app clears it as you look.
    // What it waits on you for follows its asks while it waits (Thread.asking, put right in putThread): a second ask, or one
    // answered while another is still open.
    if (item.kind === "approval" || item.kind === "question" || item.kind === "proposal") {
      const t = this.state.threads.find((x) => x.id === threadId);
      const news = i < 0 && item.state === "asking" && t && !t.unread;
      const said = t?.status === "waiting" && this.askingNow(threadId)?.text !== t.asking?.text;
      if (t && (news || said)) this.patchThread(threadId, news ? { unread: true } : {});
    }
    if (item.kind === "plan" || item.kind === "turn") this.putSteps(threadId);
    if (log) {
      this.logLine(threadId, item);
      this.writing.delete(item.id);
    }
    return item;
  }

  /** Adds an item to its thread's log, whole or not at all: half a line (a full disk) would take the next one written with it, and the last of the room. */
  private logLine(threadId: string, item: Item) {
    const file = this.logFile(threadId);
    const had = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
    try {
      appendFileSync(file, `${JSON.stringify(item)}\n`);
    } catch (e) {
      try {
        truncateSync(file, had);
      } catch {
        // Not there, or it can't be written at all: it is as it was.
      }
      throw e;
    }
  }

  /** On the way out: what's still streaming is logged as it stands, so quitting keeps an answer so far. */
  keepStreaming() {
    for (const [threadId, list] of this.items)
      for (const it of list) if ((it.kind === "text" || it.kind === "reasoning") && it.streaming && it.text) this.logLine(threadId, { ...it, text: it.text + (this.hiding?.streams.end(it.id) ?? ""), streaming: false });
  }

  /**
    A new session's whole timeline at once, before the session itself is put: one write and no event an item, so one brought in with
    thousands of steps doesn't hold the engine or flood the app, which loads it as it opens it.
  */
  fillTimeline(threadId: string, items: Item[]) {
    const kept = this.hiding ? items.map((it) => this.cleanItem(it)) : [...items];
    writeFileSync(this.logFile(threadId), kept.map((it) => `${JSON.stringify(it)}\n`).join(""));
    this.items.set(threadId, kept);
    this.usedAt.set(threadId, Date.now());
  }
  /** Words from elsewhere as they may be shown and saved: known values are in them by their names. */
  wordsKept(text: string): string {
    return this.hiding ? this.hiding.hider.deep(text) : text;
  }

  /** An item as its log and the app get it, for whoever compares one with what is there: known values are in it by their names. */
  asKept(item: Item): Item {
    return this.hiding ? this.hiding.hider.deep(item) : item;
  }
  /** An item as it may be shown and saved: known values out, and with the end of a streamed text let go of what it held back. */
  private cleanItem(item: Item): Item {
    const { hider, streams } = this.hiding!;
    if ((item.kind === "text" || item.kind === "reasoning") && !item.streaming) {
      const rest = streams.end(item.id);
      if (rest) item = { ...item, text: item.text + rest };
    }
    // A step still running sends its output so far, which may stop in the middle of a value.
    if (item.kind === "tool" && item.status === "running" && item.output && hider.on) item = { ...item, output: hider.piece("", item.output).out };
    return hider.deep(item);
  }

  /** The words of a session's record that may hold a value, without it. */
  private cleanThread(t: Thread): Thread {
    if (!this.hiding?.hider.on) return t;
    for (const k of ["title", "suggestion", "asking", "doing", "goal", "problem", "limit", "verdict"] as const) {
      const v = this.hiding.hider.deep(t[k]);
      if (v !== t[k]) t = { ...t, [k]: v };
    }
    return t;
  }

  /**
    A value known only now may be in chats from before: every saved one that holds it is written again without it, the ones in
    memory at once and the rest file by file, a file at a time so the engine goes on answering.
  */
  async hideSaved() {
    const h = this.hiding?.hider;
    if (!h?.on) return;
    for (const [id, list] of this.items) {
      const clean: Item[] = h.deep(list);
      // In place: a running turn finds its items in this same list.
      if (clean !== list) (list.splice(0, list.length, ...clean), this.rewrite(id), this.emit({ type: "timeline", threadId: id, items: list }));
    }
    for (const t of this.state.threads) if (this.cleanThread(t) !== t) this.putThread(t);
    for (const t of [...this.state.threads]) {
      if (this.items.has(t.id)) continue;
      const text = await readFile(this.logFile(t.id), "utf8").catch(() => "");
      if (!text || h.text(text) === text || this.removed.has(t.id)) continue;
      // Opened while it was read: it stays in memory, cleaned.
      const open = this.items.has(t.id);
      const list: Item[] = this.timeline(t.id);
      const clean: Item[] = h.deep(list);
      if (clean !== list) list.splice(0, list.length, ...clean);
      this.rewrite(t.id);
      if (open) this.emit({ type: "timeline", threadId: t.id, items: list });
      else this.items.delete(t.id);
    }
    this.hideInBots(h);
    // Twice: the copy kept of the last save has the old words until it is saved over.
    this.flush();
    this.flush();
  }
  /**
    What bots keep of their own, cleaned the same way: the files of each that hold words it is told or tells customers, their copies
    of before too, and its job. One that changed opens its chat fresh, without the value, and its page reads again. A file that can't be
    read or written is left and said in the log, and every other one is still cleaned.
  */
  private hideInBots(h: Hider) {
    for (const b of [...this.state.bots]) {
      const dir = join(this.home, "bots", b.id.replace(/[^\w-]/g, "_"));
      let changed = false;
      for (const f of existsSync(dir) ? readdirSync(dir) : []) {
        if (!/^(?:memory|skills|answers)\.json(?:\..+)?$/.test(f)) continue;
        try {
          changed = this.hideInFile(h, join(dir, f)) || changed;
        } catch (e) {
          console.error(`[store] ${join(dir, f)} couldn't be cleaned of what Vault keeps (${e instanceof Error ? e.message : String(e)})`);
        }
      }
      const { job, jobBefore, quick, keepAsk } = b;
      const words = h.deep({ job, jobBefore, quick, keepAsk });
      if (!changed && words.job === job && words.jobBefore === jobBefore && words.quick === quick && words.keepAsk === keepAsk) continue;
      const now = Date.now();
      this.putBot({ ...b, ...Object.fromEntries(Object.entries(words).filter(([, v]) => v !== undefined)), version: b.version + 1, memoryAt: now, kitAt: now, updatedAt: now });
    }
  }

  /** One of those files. Whether it held a value. */
  private hideInFile(h: Hider, file: string): boolean {
    const text = readFileSync(file, "utf8");
    if (h.text(text) === text) return false;
    let clean: string;
    try {
      clean = JSON.stringify(h.deep(JSON.parse(text)));
    } catch {
      clean = h.text(text);
    }
    // A text that couldn't be checked says so in its place, which would be all that is left of what it kept.
    if (clean === text || (clean.includes(UNCHECKED) && !text.includes(UNCHECKED))) return false;
    writeAtomic(file, clean, { mode: statSync(file).mode & 0o777 });
    return true;
  }

  /** Texts being written, by item: whose timeline each is in, and how much of it was logged last (saveStreaming). */
  private writing = new Map<string, { threadId: string; saved: number }>();
  private writingTimer: NodeJS.Timeout | null = null;
  /**
    Logs what is still being written as it stands, so a crash or a power cut doesn't take an answer the person has read. Only one that
    grew by a quarter since the last time, so a long answer isn't written again whole every few seconds: all its lines together stay
    a few times its size. One read back is settled as it loads (timeline). Another computer's mirror is that computer's to keep.
  */
  saveStreaming() {
    for (const [id, w] of this.writing) {
      const it = this.removed.has(w.threadId) ? undefined : this.items.get(w.threadId)?.findLast((x) => x.id === id);
      if (!it || (it.kind !== "text" && it.kind !== "reasoning") || !it.streaming) this.writing.delete(id);
      else if (it.text && it.text.length >= w.saved * 1.25 && it.text.length > w.saved) {
        this.logLine(w.threadId, it);
        w.saved = it.text.length;
      }
    }
    if (this.writing.size || !this.writingTimer) return;
    clearInterval(this.writingTimer);
    this.writingTimer = null;
  }

  /** Appends streamed text to a text or reasoning item, in memory; it is logged every few seconds as it grows, and as it ends. */
  appendText(threadId: string, itemId: string, text: string) {
    if (this.removed.has(threadId)) return;
    const it = this.timeline(threadId).findLast((x) => x.id === itemId);
    if (!it || (it.kind !== "text" && it.kind !== "reasoning")) return;
    // What could be the start of a secret waits for the piece after it.
    if (this.hiding && !(text = this.hiding.streams.push(itemId, text))) return;
    it.text += text;
    if (!this.writing.has(itemId) && !this.state.threads.some((t) => t.id === threadId && t.remote)) this.writing.set(itemId, { threadId, saved: 0 });
    this.writingTimer ??= setInterval(() => {
      try {
        this.saveStreaming();
      } catch (e) {
        // A full disk, say: it is tried again at the next beat, and as the text ends.
        console.error("[store] what is being written couldn't be logged:", e instanceof Error ? e.message : String(e));
      }
    }, STREAM_SAVE_MS).unref();
    this.emit({ type: "delta", threadId, itemId, text });
  }

  /** A thread's whole timeline put in place of what it had (a bot's chat moved here, bot-move.ts), written at once, and told to the app. */
  putTimeline(threadId: string, items: Item[]) {
    this.removed.delete(threadId);
    if (this.hiding) items = this.hiding.hider.deep(items);
    this.items.set(threadId, [...items]);
    this.usedAt.set(threadId, Date.now());
    this.rewrite(threadId);
    this.emit({ type: "timeline", threadId, items });
    return items;
  }

  /** Takes turns `from` and later off a thread's timeline, and tells the app. */
  truncate(threadId: string, from: number) {
    const list = this.timeline(threadId).filter((x) => x.turn < from);
    this.items.set(threadId, list);
    this.rewrite(threadId);
    this.emit({ type: "timeline", threadId, items: list });
    return list;
  }

  item(threadId: string, itemId: string) {
    const it = this.timeline(threadId).find((x) => x.id === itemId);
    if (!it) throw new Error(`No item ${itemId}`);
    return it;
  }

  logFile(threadId: string) {
    return join(this.home, "threads", `${threadId}.jsonl`);
  }
  private rewrite(threadId: string) {
    const list = this.items.get(threadId) ?? [];
    const file = this.logFile(threadId);
    // As closed as it was: one that holds customers' words is the person's alone to read (telegram.ts lock).
    const mode = statSync(file, { throwIfNoEntry: false })?.mode;
    writeAtomic(file, list.map((x) => JSON.stringify(x)).join("\n") + (list.length ? "\n" : ""), mode === undefined ? {} : { mode: mode & 0o777 });
  }

  private save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.saveByItself(), 120);
  }
  /** Saves that failed in a row. */
  private unsaved = 0;
  /** A save nobody waits for: one that fails has said so and is tried again (flush). */
  private saveByItself() {
    try {
      this.flush();
    } catch {
      // Tried again by its timer.
    }
  }
  /** A save failed (a full disk, a folder that can't be written): the change is only in memory, so it is tried again until one works, and the person hears of it once it lasts. */
  private saveAgain(e: unknown) {
    this.unsaved++;
    if (this.unsaved === 1) console.error(`[store] state.json couldn't be saved (${e instanceof Error ? e.message : String(e)}); trying again`);
    if (this.unsaved === 3) this.emit({ type: "notify", threadId: "", kind: "error", title: "Liner Code can't save right now", body: "Is the disk full? It tries again by itself. Don't quit until there is room, or the newest changes are lost." });
    // Not for this alone does an engine with nothing else to do stay up.
    this.saveTimer = setTimeout(() => this.saveByItself(), Math.min(SAVE_AGAIN_MS * 2 ** (this.unsaved - 1), SAVE_AGAIN_MAX_MS)).unref();
  }
  /** The state as it goes to disk: a message waiting in line is sent as you wrote it, but no known value in it is written down. */
  private asSaved(): State {
    const h = this.hiding?.hider;
    const state = this.state.botTasks.some((t) => t.ask) ? { ...this.state, botTasks: this.state.botTasks.map(taskAsSaved) } : this.state;
    if (!h?.on || !state.threads.some((t) => t.queue?.length)) return state;
    return { ...state, threads: state.threads.map((t) => (t.queue?.length ? { ...t, queue: h.deep(t.queue) } : t)) };
  }
  /** Saves now what still waits to be saved, if anything does, for a file that must never say more than state.json does. Throws as flush does. */
  flushDue() {
    if (this.saveTimer) this.flush();
  }
  private onSaved = new Set<() => void>();
  /**
    Runs `then` once what waits to be saved is on disk, or now when nothing waits: for such a file whose news can wait. Saving at once
    would put half of a change of several sessions on disk (a design that moves into a project, design-start.ts), which is one save.
  */
  onceSaved(then: () => void) {
    if (this.saveTimer) this.onSaved.add(then);
    else then();
  }
  /** Saves now. Throws when it can't, for whoever goes on only once it is on disk; it is tried again by itself either way. */
  flush() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const state = this.asSaved();
    try {
      // Written plain, not indented: it is rewritten whole as sessions change, and indenting made it about 40% larger.
      writeAtomic(join(this.home, "state.json"), JSON.stringify(state), { backup: true });
    } catch (e) {
      this.saveAgain(e);
      throw e;
    }
    if (this.unsaved) console.error("[store] state.json is saved again");
    this.unsaved = 0;
    this.saveBeside(state);
    const then = [...this.onSaved];
    this.onSaved.clear();
    for (const fn of then) fn();
  }
  /** The bots' part as it stands in BOTS_BESIDE. */
  private beside: string | undefined;
  /**
    The bots' part beside state.json (botsBack), when it changed. Not flushed to disk by itself: state.json is, and holds the same.
    One that can't be written isn't a save that failed; the next save writes it.
  */
  private saveBeside(state: State) {
    const file = join(this.home, BOTS_BESIDE);
    try {
      this.beside ??= existsSync(file) ? readFileSync(file, "utf8") : "";
      // A home that never had a bot gets no such file.
      if (!this.beside && BOTS_PART.every((k) => !state[k].length)) return;
      const text = JSON.stringify(Object.fromEntries(BOTS_PART.map((k) => [k, state[k]])));
      if (text === this.beside) return;
      writeBeside(file, text);
      this.beside = text;
    } catch (e) {
      console.error(`[store] ${BOTS_BESIDE} couldn't be saved (${e instanceof Error ? e.message : String(e)})`);
    }
  }
}

/**
  Work that waits for the person's yes about its model (BotTask.ask) is written down in a state of its own, "asks", and read back
  as waiting in line: a build from before that question knows only the line, and opened on this home it would start the work.
*/
const taskAsSaved = (t: BotTask): BotTask => (t.ask && t.state === "line" ? { ...t, state: "asks" as BotTask["state"] } : t);
const taskAsRead = (t: BotTask): BotTask => ((t.state as string) === "asks" ? { ...t, state: "line" } : t);

let n = 0;
/** Short, sortable ids: time first, then a counter and a little noise. */
export const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}${(n++ % 1296).toString(36).padStart(2, "0")}${Math.random().toString(36).slice(2, 6)}`;
