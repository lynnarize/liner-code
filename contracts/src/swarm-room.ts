/*
  How many workers a team may run at once on Auto (Settings.swarmMaxActive "auto"), from the computer's memory. Plain arithmetic, so the
  engine that starts them and the screen that says the figure count alike; what is free now is read by engine/src/machine.ts.
*/

const MB = 1024 ** 2;
const GB = 1024 ** 3;

/** The most workers that run at once on Auto, over every team on the computer, and the most one team holds there. */
export const SWARM_AUTO_MAX = 100;
/** How long a tool takes to grow to its size. Until then what it will take isn't missing from the free memory yet, so it is counted. */
export const SWARM_SETTLE_MS = 60_000;

/**
  What one worker costs in MB. `tool`: its agent tool with the servers of its own the tool starts. `server`: one process workers of that
  tool share, counted once for all that are on it (SwarmTaking.server). `work`: room for what it runs, such as a build or its tests, which comes and goes, so it is kept
  for as long as the worker is at it.
*/
type Cost = { tool: number; work: number; server?: number };
/** A typecheck of this repository takes 1.7 GB for ten seconds. Most of a turn is reading and waiting for the model, so each is given a part of that: with twelve at work, four or five may build at once. */
const WORK = 650;
/**
  By tool family, as the processes were on a 16 GB Mac on 2026-12-27, at their largest and with what macOS had compressed (`ps` leaves
  that out and says a half or a third): Claude Code 120 to 280 MB and 90 MB for each server it starts, an OpenCode server 410 to 790 MB,
  Hermes 540 MB. Codex is one small program (24 MB with nothing to do), so its figure is mostly its servers. The rest weren't measured.
*/
const COSTS: Record<string, Cost> = {
  claude: { tool: 450, work: WORK },
  codex: { tool: 250, work: WORK },
  opencode: { tool: 60, work: WORK, server: 800 },
  hermes: { tool: 550, work: WORK },
  demo: { tool: 1, work: 0 },
};
const OTHER: Cost = { tool: 500, work: WORK };
export const swarmCost = (family: string): Cost => COSTS[family] ?? OTHER;

/** What is left to the system and the person's own apps: 2 GB, or 15% of the memory where that is more. */
export const swarmKeptBack = (totalBytes: number) => Math.max(2 * GB, totalBytes * 0.15);

const within = (n: number) => Math.max(1, Math.min(SWARM_AUTO_MAX, Math.floor(n)));

/** Up to about how many workers this computer has room for with little else open, from its memory alone: a figure to say, which stays the same while memory comes and goes. */
export function swarmRoom(totalBytes: number): number {
  const one = swarmCost("claude");
  return within((totalBytes - swarmKeptBack(totalBytes)) / ((one.tool + one.work) * MB));
}

/** And about how many would start as it is now, beside all that is open; at least the one that always may. */
export const swarmRoomNow = (totalBytes: number, freeBytes: number): number => Math.max(1, swarmFits({ totalBytes, freeBytes, running: [], next: { family: "claude" }, now: 0 }));

/** A worker in a turn: its tool's family, which of the tool's shared servers it is on where it has such, and since when that tool has been open. */
export type SwarmTaking = { family: string; server?: string; since: number };

/**
  How many more workers like `next` may start now, 0 when there is no room. `running`: every worker in a turn on this computer, of every
  team, those of a fixed number too. `open`: its tool is open already, so only what it runs is still to come.
*/
export function swarmFits(o: { totalBytes: number; freeBytes: number; running: SwarmTaking[]; next: Omit<SwarmTaking, "since">; open?: boolean; now: number }): number {
  const settled = (w: SwarmTaking) => o.now - w.since >= SWARM_SETTLE_MS;
  let left = o.freeBytes - swarmKeptBack(o.totalBytes);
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
