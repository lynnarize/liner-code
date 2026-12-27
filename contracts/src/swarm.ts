/*
  Universal Swarm & Teamwork: a Liner-native multi-agent board and hibernating worker pool that
  works across every CLI and API provider Liner Code drives, with no dependency on any one tool's
  own swarm. Pure types and helpers shared by the engine and the app.
*/
import type { FileChange } from "./index.ts";
import { SWARM_AUTO_MAX } from "./swarm-room.ts";
export * from "./swarm-room.ts";

/** Live lifecycle of a swarm member. Hibernated and queued members hold zero CLI processes in RAM. */
export type SwarmMemberState = "queued" | "working" | "waiting" | "hibernated" | "skipped" | "stopped" | "killed";
/** Orchestration topology: `teamwork` (2-level hierarchy tree) vs `swarm` (peer-to-peer shared board). */
export type SwarmMode = "teamwork" | "swarm";
/** Where a worker runs: `inherit` shares the session folder (read-only by default); `share` gets a git worktree. */
export type SwarmWorkspace = "inherit" | "share";
/** Built-in team layouts offered when starting Teamwork. */
export type SwarmPreset = "squad" | "audit" | "custom";

/** How many workers run at once: a number of the person's, or "auto", as many as the job needs and this computer's memory holds (swarm-room.ts). */
export type SwarmMax = number | "auto";

/** Stored on a thread when Teamwork / Swarm is enabled for that session. */
export type SwarmConfig = {
  enabled: boolean;
  /** Orchestration behavior: `teamwork` (hierarchical tree) or `swarm` (peer-to-peer shared message board). */
  mode?: SwarmMode;
  preset?: SwarmPreset;
  title?: string;
  /** Maximum active CLI worker processes at once (1..4 or "auto"), where one was picked for this session; without one it goes by Settings.swarmMaxActive. */
  maxActive?: SwarmMax;
  /** Seconds a parked worker stays warm before its process closes to 0 MB RAM (overrides Settings.swarmHibernateSec). */
  hibernateSec?: number;
  /** Deterministic engine stall monitor (0 RAM, 0 tokens). Defaults to Settings.swarmStallMonitor (true). */
  stallMonitor?: boolean;
};

/** Screenshot flagged by a worker in a board post (`Screenshot: <path> | <caption>`) for the Swarm Overview timeline. */
export type SwarmScreenshot = {
  path: string;
  caption: string;
};

/** Goal and outcome-thread overview (compact, shown in the Agents surface Overview). */
export type SwarmPlan = {
  goal: { title: string; line: string };
  tasks: Record<string, string>;
  threads: { id: string; title: string; goal: string; tasks: string[] }[];
};

/** One member on the swarm roster (coordinator or named worker). */
export type SwarmMember = {
  name: string;
  role: string;
  /** Roster name of who spawned this member ("coordinator" or an orchestrator name), forming the nested Teamwork tree. */
  parent?: string;
  /** True for mid-level managers (such as Project Orchestrator) that may spawn leaf specialists under themselves (max depth 2). */
  canDelegate?: boolean;
  /** Timeline `Item` id of this member's native `task` row so Fanout and AgentsSurface render the live hierarchy. */
  itemId?: string;
  /** Model ref as `<provider>:<model>` (may differ across members for cross-provider teams). */
  model: string;
  state: SwarmMemberState;
  workspace: SwarmWorkspace;
  /** Read-only workers cannot edit files; write workers use `share` worktrees (or serialize on `inherit`). */
  mode: "read" | "write";
  branch?: string;
  worktreePath?: string;
  portOffset?: number;
  channels: string[];
  brief: string;
  /** What it does, in the lead's 2 to 6 words ("Next high tide"): what its row says. */
  job?: string;
  now?: string;
  lastReadSeq: number;
  lastPostSeq?: number;
  lastPostAt?: number;
  startedAt?: number;
  hibernatedAt?: number;
  tokens: number;
  costUsd: number;
  /** Best-effort resident memory of this worker's active process in MB (0 when hibernated or queued). */
  rssMb?: number;
  /** Measured file changes in this worker's worktree. */
  files?: FileChange[];
  /** True once this worker's work is in the session's folder, uncommitted (engine/src/swarm-gather.ts). */
  landed?: boolean;
  /** Its turn is over and its worktree holds work the session's folder does not have yet: "Year data is ready". */
  ready?: true;
  /** The team is paused, and this one was cut off by it or waits for its turn until the person carries on: it is not finished. */
  held?: true;
  /** On Auto: it waits for its turn because no more fit the free memory now, and for nothing else. */
  short?: true;
  /** The auditor: a reader by mode that runs on the session's own model and effort whatever the reader settings say. */
  audit?: boolean;
  /** For the auditor: the worker whose work it checks, named in add or taken when the team had only one unlanded worktree. It runs in that worker's worktree while it is on disk and not landed. */
  auditOf?: string;
  /** The effort level this worker runs at, among its own model's levels ("" or unset: none given, the tool's own). */
  effort?: string;
};

/** One append-only post on the swarm message board (`board.jsonl`). */
export type SwarmPost = {
  seq: number;
  at: number;
  from: string;
  to: string[];
  channel: string;
  kind: "brief" | "post" | "stall" | "system" | "user";
  text: string;
  /** True when the engine published a worker's final answer because it ended its turn without calling swarm_post. */
  autoPosted?: boolean;
  files?: FileChange[];
  /** Screenshots flagged via `Screenshot: <path> | <caption>` lines in this post. */
  screenshots?: SwarmScreenshot[];
};

/** Full view of a thread's swarm, fetched by `swarm.get` and updated live over SSE (`swarm.changed`). */
export type SwarmSnapshot = {
  threadId: string;
  mode: SwarmMode;
  title?: string;
  active: boolean;
  /** How many may run at once; on Auto, how many may run right now. */
  maxActive: number;
  /** It runs on Auto: `maxActive` follows the free memory and is nobody's choice. */
  auto?: true;
  /** On Auto: some wait because no more fit the free memory now. */
  short?: true;
  hibernateSec: number;
  stallMonitor: boolean;
  plan?: SwarmPlan;
  members: SwarmMember[];
  posts: SwarmPost[];
  activeSlots: number;
  queuedCount: number;
  hibernatedCount: number;
  rssMb: number;
  /** Set while the team waits for the person: it hit the limit of turns it starts by itself, or Liner Code restarted mid-work. */
  paused?: SwarmPause;
  /** How the agents' work is coming together in the session's folder; unset until everyone is done. */
  gather?: SwarmGather;
  updatedAt: number;
};

/**
  The agents' work coming together, which the app does by itself once everyone is done (the owner, 2026-12-26: no Land button;
  the person commits once). `joining`: the app puts the parts together. `sorting`: two agents changed the same lines, and the
  lead joins them (`by` is its name on the roster). `ready`: everything is in the session's folder, uncommitted. `asks`: it
  could not be done without the person, with why in `text`; nothing in their folder was changed.
*/
export type SwarmGather = {
  state: "joining" | "sorting" | "ready" | "asks";
  at: number;
  /** Whose work it is about, by roster name. */
  parts: string[];
  /** The files two agents changed in the same place, while the lead sorts them out. */
  files?: string[];
  by?: string;
  /** For `asks`: what stands in the way, in one or two plain sentences. */
  text?: string;
  /** For `ready`: how many files came in, and what was left out and why, for the answer. */
  count?: number;
  left?: { name: string; why: string }[];
};

/** Why a swarm waits for the person (the turn limit, a restart, or their own Stop), since when, and (for the limit) after how many turns it started by itself. */
export type SwarmPause = { reason: "limit" | "restart" | "stopped"; at: number; turns?: number };

/** Turns a swarm may start by itself (worker turns and coordinator wakes) before it pauses for the person; anything the person does starts the count again. */
export const SWARM_SELF_TURNS_MAX = 40;
/** On Auto the count grows with the team, by this many turns for each worker: a brief, a fix and a check with one to spare. It stays a brake, since a team has at most SWARM_AUTO_MAX of them. */
export const SWARM_TURNS_EACH = 4;
/** How many turns a team on Auto may start by itself with `workers` of them at it since the person last did something. */
export const swarmSelfTurns = (workers: number, least = SWARM_SELF_TURNS_MAX) => Math.max(least, SWARM_TURNS_EACH * Math.min(SWARM_AUTO_MAX, workers));
/** Live workers one swarm may hold at once (the coordinator, killed and skipped members don't count); on Auto SWARM_AUTO_MAX. */
export const SWARM_ROSTER_MAX = 12;
/** The most workers one add makes (`n` or `tasks`); on Auto as many as the team may still hold. */
export const SWARM_BATCH_MAX = 8;
/** A parked worker whose last turn ended longer ago than this (10 minutes) has a cold prompt cache, so a long session of it starts fresh. */
export const SWARM_FRESH_AFTER_MS = 10 * 60_000;
/** The context size its tool last reported (100,000 tokens) at or above which a cold wake starts a worker fresh from its notes. */
export const SWARM_FRESH_ABOVE_CONTEXT = 100_000;

/** Bounds for concurrent active swarm worker processes (light on RAM by default: 2). */
export const SWARM_MAX_DEFAULT = 2;
export const SWARM_MAX_MIN = 1;
export const SWARM_MAX_LIMIT = 4;
/** As a number, for whoever knows no other: "auto" falls to the default, as it does in a Liner Code from before it. */
export const clampSwarmMax = (n?: SwarmMax) => (typeof n === "number" && Number.isFinite(n) ? Math.max(SWARM_MAX_MIN, Math.min(SWARM_MAX_LIMIT, Math.round(n))) : SWARM_MAX_DEFAULT);
/** What was picked: "auto", or a number within its bounds. */
export const swarmMaxOf = (n?: SwarmMax): SwarmMax => (n === "auto" ? n : clampSwarmMax(n));

/** Bounds for parked worker hibernation delay in seconds (0 = immediate, default 30s, max 300s). */
export const SWARM_HIBERNATE_DEFAULT = 30;
export const clampSwarmHibernate = (n?: number) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(300, Math.round(n))) : SWARM_HIBERNATE_DEFAULT);

/** Whether a thread runs in Swarm (Teamwork) mode. Side chats never run a swarm. */
export const isSwarm = (t: { swarm?: SwarmConfig; sideOf?: string }) => Boolean(t.swarm?.enabled && !t.sideOf);

const RESERVED_NAMES = new Set(["all", "coordinator", "you", "user", "monitor", "system", "engine"]);
/** Valid roster worker name: lowercase, starts with a letter or digit, up to 24 chars of a-z, 0-9, - and _. */
export function validWorkerName(raw: string): string | null {
  const name = raw.trim().toLowerCase().replace(/^@+/, "");
  if (!/^[a-z0-9][a-z0-9_-]{0,23}$/.test(name)) return null;
  if (RESERVED_NAMES.has(name) || name.startsWith("coordinator-")) return null;
  return name;
}

/** Extracts normalized `@mention` targets from post text (excluding emails like `a@b.com`). */
export function parseMentions(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const re = /(?:^|[\s([{"'`])@([a-z0-9][a-z0-9_-]{0,23})\b/gi;
  for (const m of text.matchAll(re)) {
    const name = m[1].toLowerCase();
    if (!seen.has(name)) {
      seen.add(name);
      found.push(name);
    }
  }
  return found;
}

/** Extracts `Screenshot: <path> | <caption>` entries flagged by workers for the Swarm visual timeline. */
export function parseScreenshots(text: string): SwarmScreenshot[] {
  const out: SwarmScreenshot[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*Screenshot:\s*([^|]+?)\s*\|\s*(.+?)\s*$/i.exec(line);
    if (!m) continue;
    const path = m[1].trim();
    const caption = m[2].trim().slice(0, 120);
    if (path && caption) out.push({ path, caption });
  }
  return out;
}
