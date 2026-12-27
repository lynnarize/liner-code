/*
  What a big team takes of the computer, as the one row over it in the session's list says it (TeamLoad.tsx): the processors and the memory
  in percent, red only while memory is short by the engine's own rule, and why agents wait when they do. Plain code, so
  engine/test/team-load.test.ts runs it.
*/
import type { MachineLoad } from "../../../contracts/src/index.ts";
import type { SwarmSnapshot } from "../../../contracts/src/swarm.ts";

export type LoadSaid = { cpu: number; ram: number; short: boolean };
/** The load in the row's figures. Null from an engine too old to say how much of the processors is in use, or to know the question: then there is no row. */
export function loadOf(l: MachineLoad | null): LoadSaid | null {
  if (l?.cpuUse === undefined || !(l.memTotalBytes > 0)) return null;
  return { cpu: l.cpuUse, ram: Math.max(0, Math.min(100, Math.round((1 - l.memFreeBytes / l.memTotalBytes) * 100))), short: l.warn === "memory" };
}

/**
  Why agents wait, or nothing where that isn't known. On Auto the engine says it of each one that waits for memory; one that waits for
  another to be done is none of them. With a number of your own they wait once that many work, and not before.
*/
export function waitSaid(s: Pick<SwarmSnapshot, "members" | "auto" | "maxActive" | "activeSlots" | "paused">): string {
  const queue = s.paused ? [] : s.members.filter((m) => m.state === "queued" && m.name !== "coordinator");
  if (s.auto) {
    const n = queue.filter((m) => m.short).length;
    return n === 0 ? "" : n === 1 ? "1 agent waits for free memory" : `${n} agents wait for free memory`;
  }
  const n = queue.length;
  if (!n || s.activeSlots < s.maxActive) return "";
  return n === 1 ? `1 agent waits: at most ${s.maxActive} at once` : `${n} agents wait: at most ${s.maxActive} at once`;
}

/** The row in words, for its tooltip and a screen reader. `where`: the computer the agents run on. */
export function loadTip(l: LoadSaid, where: string, wait: string): string {
  const said = l.short ? `${where}: CPU ${l.cpu}%, RAM ${l.ram}%. Little memory is free` : `${where}: CPU ${l.cpu}%, RAM ${l.ram}%`;
  return wait ? `${said}\n${wait}` : said;
}

/** How often the load is asked for while the row can be seen. */
export const LOOK_EVERY_MS = 4000;
type Host = { ask: () => Promise<MachineLoad | null>; tell: (l: LoadSaid | null) => void; hidden: () => boolean; set: (run: () => void, ms: number) => unknown; clear: (timer: unknown) => void };
/**
  Asks for the load at once and then every few seconds, one question at a time, and only while the row is in sight (`seen`) and the
  window shows (`wake`, for one that comes back or goes). An engine that can't say it is asked no more.
*/
export function loadWatch(host: Host) {
  let inSight = false;
  let asking = false;
  let over = false;
  let timer: unknown;
  const rest = () => {
    if (timer !== undefined) host.clear(timer);
    timer = undefined;
  };
  const look = () => {
    rest();
    if (over || asking || !inSight || host.hidden()) return;
    asking = true;
    // One that isn't answered (the engine starts again) leaves the last figures as they are.
    void host.ask().then(loadOf, () => undefined).then((l) => {
      asking = false;
      if (over) return;
      if (l !== undefined) host.tell(l);
      if (l === null) over = true;
      else if (inSight && !host.hidden()) timer = host.set(look, LOOK_EVERY_MS);
    });
  };
  return {
    seen(now: boolean) {
      if (now === inSight) return;
      inSight = now;
      if (now) look();
      else rest();
    },
    wake: () => (host.hidden() ? rest() : look()),
    stop: () => ((over = true), rest()),
  };
}
