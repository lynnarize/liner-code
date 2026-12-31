/*
  How many workers a team may run at once on Auto (Settings.swarmMaxActive "auto"), from the computer's memory. Plain arithmetic, so the
  engine that starts them and the screen that says the figure count alike; what is free now is read by engine/src/machine.ts.
*/
import { familyOf, type ProviderInfo } from "./index.ts";

const MB = 1024 ** 2;
const GB = 1024 ** 3;

/** The most workers that run at once on Auto, over every team on the computer, and the most one team holds there. */
export const SWARM_AUTO_MAX = 100;
/** How long a tool takes to grow to its size. Until then what it will take isn't missing from the free memory yet, so it is counted. */
export const SWARM_SETTLE_MS = 60_000;

/**
  What one worker costs in MB. `tool`: its agent tool with the servers of its own the tool starts. `server`: one process workers of that
  tool share, counted once for all that are on it (SwarmTaking.server). `work`: room for what it runs, such as a build or its tests, which comes and goes, so it is kept
  for as long as the worker is at it. `turns`: the tool asks about every command, so Liner Code can hold one until there is room for it. Its
  workers then keep no room for a build each: one place is kept for all of them, and as many build at once as the memory holds (swarmBuilds).
  One that only reads is refused every command but those that read, so it never builds.
*/
type Cost = { tool: number; work: number; server?: number; turns?: true };
/** A typecheck of this repository takes 1.7 GB for ten seconds. Most of a turn is reading and waiting for the model, so each is given a part of that: with twelve at work, four or five may build at once. */
const WORK = 650;
/** What a command that may be a build is counted at while it is new, and what it may still grow by after that (its size is missing from the free memory by then). */
const BUILD = 1700;
/**
  By tool family, as the processes were on a 16 GB Mac on 2026-12-27, at their largest and with what macOS had compressed (`ps` leaves
  that out and says a half or a third): Claude Code 120 to 280 MB and 90 MB for each server it starts, an OpenCode server 410 to 790 MB,
  Hermes 540 MB. Codex is one small program (24 MB with nothing to do), so its figure is mostly its servers. Liner Code Cli is one too (under
  15 MB at work, on Linux on 2026-12-31), beside the one server it is handed; from 0.7.0 it needs no such server and is alone. The rest
  weren't measured.
*/
const COSTS: Record<string, Cost> = {
  claude: { tool: 450, work: WORK },
  codex: { tool: 250, work: WORK },
  opencode: { tool: 60, work: WORK, server: 800 },
  hermes: { tool: 550, work: WORK },
  "liner-cli": { tool: 120, work: 80, turns: true },
  "liner-cli-alone": { tool: 40, work: 80, turns: true },
  demo: { tool: 1, work: 0 },
};
const OTHER: Cost = { tool: 500, work: WORK };
export const swarmCost = (family: string): Cost => COSTS[family] ?? OTHER;
/** What a tool is counted as: its family, and Liner Code Cli by itself among the agents you added. */
export const swarmFamily = (id: ProviderInfo["id"], tool?: Partial<Pick<ProviderInfo, "supports">>): string => (tool?.supports?.light ? (tool.supports.alone ? "liner-cli-alone" : "liner-cli") : familyOf(id));
/** Whether what a worker of this family builds takes turns with the others' builds. */
export const takesTurns = (family: string): boolean => swarmCost(family).turns === true;
/** Whether this worker may ask for such a turn. */
const builds = (w: { family: string; reads?: boolean }) => takesTurns(w.family) && !w.reads;

/** What is left to the system and the person's own apps: 2 GB, or 15% of the memory where that is more. */
export const swarmKeptBack = (totalBytes: number) => Math.max(2 * GB, totalBytes * 0.15);

const within = (n: number) => Math.max(1, Math.min(SWARM_AUTO_MAX, Math.floor(n)));

/** Up to about how many workers like `one` this computer has room for with little else open, from its memory alone: a figure to say, which stays the same while memory comes and goes. */
export function swarmRoom(totalBytes: number, one: { family: string; reads?: boolean } = { family: "claude" }): number {
  return within((totalBytes - swarmKeptBack(totalBytes) - (builds(one) ? BUILD * MB : 0)) / ((swarmCost(one.family).tool + swarmCost(one.family).work) * MB));
}

/** And about how many would start as it is now, beside all that is open; at least the one that always may. */
export const swarmRoomNow = (totalBytes: number, freeBytes: number, family = "claude"): number => Math.max(1, swarmFits({ totalBytes, freeBytes, running: [], next: { family }, now: 0 }));

/** A worker in a turn: its tool's family, whether it only reads, which of the tool's shared servers it is on where it has such, and since when that tool has been open. */
export type SwarmTaking = { family: string; reads?: boolean; server?: string; since: number };

/**
  How many more workers like `next` may start now, 0 when there is no room. `running`: every worker in a turn on this computer, of every
  team, those of a fixed number too. `open`: its tool is open already, so only what it runs is still to come. `building`: since when each
  build that took its turn runs. With none, the place for one is kept all the same where a worker may ask for it.
*/
export function swarmFits(o: { totalBytes: number; freeBytes: number; running: SwarmTaking[]; next: Omit<SwarmTaking, "since">; open?: boolean; building?: number[]; now: number }): number {
  const settled = (w: SwarmTaking) => o.now - w.since >= SWARM_SETTLE_MS;
  let left = o.freeBytes - swarmKeptBack(o.totalBytes) - buildsTake(o.building, o.now);
  if (!o.building?.length && [...o.running, o.next].some(builds)) left -= BUILD * MB;
  for (const w of o.running) left -= (swarmCost(w.family).work + (settled(w) ? 0 : swarmCost(w.family).tool)) * MB;
  // A shared server is in the free memory once a worker on it has been open for a while, and still to come before that.
  const servers = new Map<string, { mb: number; there: boolean }>();
  for (const w of [...o.running.map((x) => ({ ...x, there: settled(x) })), ...(o.open ? [] : [{ ...o.next, there: false }])]) {
    const mb = swarmCost(w.family).server;
    const key = w.server ?? w.family;
    if (mb) servers.set(key, { mb, there: w.there || servers.get(key)?.there === true });
  }
  for (const s of servers.values()) if (!s.there) left -= s.mb * MB;
  const one = swarmCost(o.next.family);
  const each = ((o.open ? 0 : one.tool) + one.work) * MB;
  const places = Math.max(0, SWARM_AUTO_MAX - o.running.length);
  if (left < each) return 0;
  return each > 0 ? Math.min(places, Math.floor(left / each)) : places;
}

const buildsTake = (since: number[] = [], now: number) => since.reduce((sum, at) => sum + (now - at >= SWARM_SETTLE_MS ? WORK : BUILD) * MB, 0);

/** Whether one more build may start beside those that run (`building`) and what the workers in a turn still take. The first always may: a team goes on, however little is free. */
export function swarmBuilds(o: { totalBytes: number; freeBytes: number; running: SwarmTaking[]; building: number[]; now: number }): boolean {
  if (!o.building.length) return true;
  let left = o.freeBytes - swarmKeptBack(o.totalBytes) - buildsTake(o.building, o.now);
  for (const w of o.running) left -= (swarmCost(w.family).work + (o.now - w.since >= SWARM_SETTLE_MS ? 0 : swarmCost(w.family).tool)) * MB;
  return left >= BUILD * MB;
}
