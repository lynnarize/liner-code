/*
  What an agent's process started that has left its tree: a command sent off with `nohup … &`, setsid or a double fork, a dev
  server say. Its marker (exec.ts Mark) finds most of it, but macOS's `ps -E` prints no environment for Apple's own programs
  (/bin/sleep, /bin/zsh), and one that closed the marker file is found by neither. So the tree is also looked at while the agent
  runs a command, and each process seen in it is remembered by its pid and its start together: still running as the same
  process, with the same start, and no longer below the agent, it's one that left. A pid given out since never passes for it.
*/
import { below, lstartUtc, run, type Proc } from "../exec.ts";

/** A process as one `ps` lists it, with when it started (ms, to the second), which tells it from another given its pid since. */
export type Started = Proc & { start?: number };

/** This user's processes with their parents and starts, in one `ps` (read in UTC, as exec.ts startedAt reads one). Windows: none. */
export async function listed(): Promise<Started[]> {
  if (process.platform === "win32") return [];
  const uid = process.getuid?.();
  const r = await run("ps", ["-A", "-ww", "-o", "pid=", "-o", "ppid=", "-o", "uid=", "-o", "lstart=", "-o", "command="], { env: { ...process.env, LC_ALL: "C", TZ: "UTC" }, timeout: 5000, maxBuffer: 64 * 1024 * 1024 }).catch(() => null);
  if (!r || r.code !== 0) return [];
  return r.stdout.split("\n").flatMap((l): Started[] => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\w{3} \w{3} +\d+ \d\d:\d\d:\d\d \d{4})\s(.*)$/.exec(l);
    return m && (uid === undefined || Number(m[3]) === uid) ? [{ pid: Number(m[1]), ppid: Number(m[2]), start: lstartUtc(m[4]), command: m[5].trim() }] : [];
  });
}

let last: { list: () => Promise<Started[]>; at: number; got: Promise<Started[]> } | undefined;
/**
  A listing no older than `within` ms, for the looks every few seconds while a command runs: with several sessions at work each
  asked for a `ps` of every process of its own, and one answers them all. Never for the look as a command ends, nor for a close:
  what the command started a moment ago is only in a listing made after it.
*/
export function lately(list: () => Promise<Started[]>, within: number): Promise<Started[]> {
  const now = performance.now();
  if (!last || last.list !== list || now - last.at > within) last = { list, at: now, got: list() };
  return last.got;
}

/** The processes seen below an agent's process, each with its start. */
export class Seen {
  private starts = new Map<number, number>();

  get size() {
    return this.starts.size;
  }

  /** Remembers what is below `pid` in this listing now, with each one's start. */
  see(all: Started[], pid: number) {
    // below() keeps the listing's own rows, starts and all.
    for (const p of below(all, pid) as Started[])
      if (p.start !== undefined) {
        this.starts.delete(p.pid);
        this.starts.set(p.pid, p.start);
      }
    // The oldest go first: a session that runs many commands keeps a bounded list.
    for (const old of this.starts.keys()) {
      if (this.starts.size <= 2000) break;
      this.starts.delete(old);
    }
  }

  /** Of those seen, the ones that still run as the same process: the same pid with the same start, in `all`. */
  left(all: Started[]) {
    return all.filter((p) => p.start !== undefined && this.starts.get(p.pid) === p.start);
  }

  /** All seen so far, handed over, and forgotten here. */
  take() {
    const out = new Seen();
    out.starts = this.starts;
    this.starts = new Map();
    return out;
  }
}
