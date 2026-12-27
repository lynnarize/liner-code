/*
  The Mac's load and what Liner Code runs on it: how much memory and disk are free, how busy the processors are, and the
  processes the engine started for agent tools, each with its tool, the session it works for, and what it costs. Read for
  Settings › Maintenance, the app's notice when something runs short, and the machine_load tool agents ask before a heavy build.
  Every look here is cheap: one `ps` for the processes, one more for the environments of the engine's own children.
*/
import { statfs } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { cpus, freemem, homedir, loadavg, totalmem } from "node:os";
import type { MachineLoad, RunningProcess } from "../../contracts/src/index.ts";
import { run, RUN_ENV, THREAD_ENV } from "./exec.ts";

const win = process.platform === "win32";
const GB = 1024 ** 3;
/** Under this much free the disk is short whatever its size, and nothing more is laid out on it by itself (swarm.ts: a worker's worktree). */
const DISK_LOW = 5 * GB;
export const diskLow = (l: Pick<MachineLoad, "diskFreeBytes" | "diskTotalBytes">) => l.diskTotalBytes > 0 && l.diskFreeBytes < DISK_LOW;

/**
  The first thing short enough to warn about, memory before disk before the processors: memory when less than 8% or 1 GB is
  free, disk when less than 5 GB or 5%, the processors when the last minute's load is more than half again their number.
*/
export function loadWarn(l: Omit<MachineLoad, "warn">): MachineLoad["warn"] {
  return shortOf(l)[0];
}

/** Everything that is short, in loadWarn's order. */
export function shortOf(l: Omit<MachineLoad, "warn">): NonNullable<MachineLoad["warn"]>[] {
  const out: NonNullable<MachineLoad["warn"]>[] = [];
  if (l.memTotalBytes > 0 && (l.memFreeBytes < GB || l.memFreeBytes / l.memTotalBytes < 0.08)) out.push("memory");
  if (l.diskTotalBytes > 0 && (l.diskFreeBytes < DISK_LOW || l.diskFreeBytes / l.diskTotalBytes < 0.05)) out.push("disk");
  if (l.cpus > 0 && l.load1 > l.cpus * 1.5) out.push("cpu");
  return out;
}

/**
  What macOS itself counts as free memory, as a share of all of it (`kern.memorystatus_level`, the figure its own memory
  pressure reads). os.freemem() there is the free pages alone, which a Mac keeps near none by filling the rest with caches it
  gives back at once: 72 MB of 16 GB on a Mac with a third of it to spare, which would have warned all day.
*/
export function macFree(level: string, total: number): number | undefined {
  const pct = Number(level.trim());
  return level.trim() && Number.isFinite(pct) && pct >= 0 && pct <= 100 ? Math.round((total * pct) / 100) : undefined;
}

/** The Mac's load now: memory, the disk `home` is on (the person's home folder unless said), and the last minute's load. */
export async function machineLoad(home = homedir()): Promise<MachineLoad> {
  const memTotalBytes = totalmem();
  let memFreeBytes = freemem();
  if (process.platform === "darwin") {
    const r = await run("sysctl", ["-n", "kern.memorystatus_level"], { timeout: 3000 }).catch(() => null);
    memFreeBytes = (r?.code === 0 ? macFree(r.stdout, memTotalBytes) : undefined) ?? memFreeBytes;
  }
  let diskFreeBytes = 0;
  let diskTotalBytes = 0;
  try {
    const s = await statfs(home);
    // What you may write (bavail), not what is free to the system alone (bfree): the figure Finder's "available" starts from.
    diskFreeBytes = Number(s.bavail) * Number(s.bsize);
    diskTotalBytes = Number(s.blocks) * Number(s.bsize);
  } catch {
    // A home that can't be read: the disk isn't warned about, rather than warned about wrongly.
  }
  // Windows has no load average (always 0): its processors are never warned about.
  const load = { memFreeBytes, memTotalBytes, diskFreeBytes, diskTotalBytes, load1: loadavg()[0] ?? 0, cpus: cpus().length || 1 };
  const warn = loadWarn(load);
  return warn ? { ...load, warn } : load;
}

/** The processors' own count of their time since they started, all of them together: at work, and in all. */
export type CpuTimes = { busy: number; all: number };
export function cpuTimes(list: { times: Record<"user" | "nice" | "sys" | "idle" | "irq", number> }[] = cpus()): CpuTimes {
  const out = { busy: 0, all: 0 };
  for (const { times: t } of list) {
    const busy = t.user + t.nice + t.sys + t.irq;
    out.busy += busy;
    out.all += busy + t.idle;
  }
  return out;
}
/** How much of the processors was in use between two counts, in percent. None where their clocks didn't move, or a processor went (the count is lower then). */
export const cpuBetween = (a: CpuTimes, b: CpuTimes): number | undefined => (b.all > a.all ? Math.max(0, Math.min(100, Math.round(((b.busy - a.busy) / (b.all - a.all)) * 100))) : undefined);

/** The shortest time that says something of the processors' use, and the longest that still says how it is now. */
const CPU_LOOK_MS = 250;
const CPU_OLD_MS = 15_000;
/**
  The processors' use now, by what they counted since the last look, as the load average is no percentage and Windows has none. The first
  look, and one long after the last, count over a short moment of their own. Asked again within that moment, or by two windows at
  once, it is one look.
*/
export function cpuWatch(read: () => CpuTimes = cpuTimes, now: () => number = () => performance.now(), wait: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms))) {
  let last: { at: number; times: CpuTimes; use?: number } | undefined;
  let looking: Promise<number | undefined> | undefined;
  const look = async () => {
    const age = last ? now() - last.at : Infinity;
    if (last && age < CPU_LOOK_MS) return last.use;
    if (!last || age > CPU_OLD_MS) {
      last = { at: now(), times: read() };
      await wait(CPU_LOOK_MS);
    }
    const times = read();
    const use = cpuBetween(last.times, times);
    last = { at: now(), times, use };
    return use;
  };
  return () => (looking ??= look().finally(() => (looking = undefined)));
}
const cpuNow = cpuWatch();

/** The load as the app asks for it: with the processors' use in percent, which takes a moment the first time, so what only needs the memory (swarm.ts) doesn't ask for it. */
export async function machineLoadNow(): Promise<MachineLoad> {
  const [load, cpuUse] = await Promise.all([machineLoad(), cpuNow().catch(() => undefined)]);
  return cpuUse === undefined ? load : { ...load, cpuUse };
}

/** "1.1 GB", "16 GB", "640 MB". */
export const size = (bytes: number) => {
  const gb = bytes / GB;
  return gb >= 10 ? `${Math.round(gb)} GB` : gb >= 1 ? `${Math.round(gb * 10) / 10} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
};

/**
  The load in words, for an agent that asks (machine_load) before something heavy: each figure, "short" on what is, and what
  to do about it. "Memory 1.1 GB free of 16 GB — short; disk 36 GB free of 494 GB; load 5.4 on 10 cores."
*/
export function loadSaid(l: MachineLoad): string {
  const all = shortOf(l);
  const short = (kind: NonNullable<MachineLoad["warn"]>) => (all.includes(kind) ? " — short" : "");
  const disk = l.diskTotalBytes > 0 ? `disk ${size(l.diskFreeBytes)} free of ${size(l.diskTotalBytes)}${short("disk")}` : "disk unknown";
  const line = `Memory ${size(l.memFreeBytes)} free of ${size(l.memTotalBytes)}${short("memory")}; ${disk}; load ${Math.round(l.load1 * 10) / 10} on ${l.cpus} cores${short("cpu")}.`;
  if (all[0] === "memory") return `${line} Hold off a heavy build, install or test run, or run it smaller (fewer workers), until memory is freed.`;
  if (all[0] === "disk") return `${line} Don't start anything that writes a lot (an install, a build's output, a cache) until there's room; say so to the person.`;
  if (all[0] === "cpu") return `${line} The processors are busy: a heavy build will be slow, so run it smaller or later.`;
  return `${line} There's room for a heavy build.`;
}

/** One line of `ps -o pid=,ppid=,pcpu=,rss=,uid=,stat=,command=`: rss is in KB as ps prints it, memBytes in bytes. */
export type PsRow = { pid: number; ppid: number; cpu: number; memBytes: number; uid: number; command: string };

/** `ps` output as rows, ended processes (zombies) left out; a line that isn't one is skipped. pcpu may be printed with a comma (a locale's decimal point). */
export function parsePs(out: string): PsRow[] {
  return out.split("\n").flatMap((l): PsRow[] => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+(?:[.,]\d+)?)\s+(\d+)\s+(\d+)\s+(\S+)\s(.*)$/.exec(l);
    if (!m || m[6].startsWith("Z")) return [];
    return [{ pid: Number(m[1]), ppid: Number(m[2]), cpu: Number(m[3].replace(",", ".")), memBytes: Number(m[4]) * 1024, uid: Number(m[5]), command: m[7].trim() }];
  });
}

/**
  The agent tools Liner Code starts, by what their command line says: the program's own name as a word (a path's last part, or
  a node script's), then the argument that says how it was started where one program is started two ways (`opencode serve`
  is the server every OpenCode session shares, `opencode acp` one session's agent).
*/
const TOOLS: [RegExp, string][] = [
  [/(?:^|[\s/\\])opencode(?:\.exe)?\s+serve(?:\s|$)/, "OpenCode server"],
  [/(?:^|[\s/\\])opencode(?:\.exe)?(?:\s|$)|[\s/\\]opencode-ai[/\\]/, "OpenCode"],
  [/(?:^|[\s/\\])claude(?:\.exe)?(?:\s|$)|@anthropic-ai[/\\]claude-(?:code|agent-sdk)[/\\]/, "Claude Code"],
  [/(?:^|[\s/\\])codex(?:\.exe)?(?:\s|$)|@openai[/\\]codex[/\\]/, "Codex"],
  [/(?:^|[\s/\\])hermes(?:\s|$)/, "Hermes"],
  [/(?:^|[\s/\\])agy(?:\s|$)/, "Antigravity CLI"],
  [/(?:^|[\s/\\])cursor-agent(?:\s|$)/, "Cursor"],
  [/(?:^|[\s/\\])grok(?:\s|$)/, "Grok Build"],
];

/** The tool a command line is, by its name ("Claude Code"), or undefined for one that isn't a tool Liner Code knows. */
export function toolOfCommand(command: string): string | undefined {
  return TOOLS.find(([re]) => re.test(command))?.[1];
}

/** A program's name from its command line, for an agent you added that no name above fits: "gemini" from "/opt/homebrew/bin/gemini --acp". */
const programOf = (command: string) => {
  const words = command.split(/\s+/);
  // A script run by its interpreter is named for the script.
  const i = /(?:^|[/\\])(?:node|bun|deno|python\d*(?:\.\d+)?|npx|uvx)(?:\.exe)?$/.test(words[0] ?? "") ? words.findIndex((w, j) => j > 0 && !w.startsWith("-")) : 0;
  const parts = (words[i >= 0 ? i : 0] ?? "").split(/[/\\]/).filter(Boolean);
  const name = parts.pop()?.replace(/\.(?:js|mjs|cjs|ts|py|exe)$/, "");
  // A package's entry (dist/index.js) says nothing: its package's folder does.
  if (name && /^(?:index|main|cli)$/.test(name)) return parts.reverse().find((p) => !/^(?:dist|bin|lib|src|build|out)$/.test(p)) ?? name;
  return name || "Agent";
};

/** The two markers in an environment, as `ps -E` prints it after the command (VAR=value words) or as /proc's environ holds it. */
export function marksIn(env: string): { thread?: string; run?: string } {
  const at = (name: string) => new RegExp(`(?:^|[\\s\\0])${name}=([^\\s\\0]+)`).exec(env)?.[1];
  const thread = at(THREAD_ENV);
  const runId = at(RUN_ENV);
  return { ...(thread ? { thread } : {}), ...(runId ? { run: runId } : {}) };
}

/** What a caller knows that `ps` doesn't: a session's title and the tool it runs on, and how many sessions a shared server serves. */
export type AgentLook = {
  titleOf?: (threadId: string) => string | undefined;
  toolOf?: (threadId: string) => string | undefined;
  /** How many open sessions run on a tool's shared server, by the server's name ("OpenCode server"). */
  sessionsOn?: (tool: string) => number;
};

/**
  The rows for What's running, from one listing: each process the engine started that is an agent tool (known by its command,
  or marked as an agent's run, RUN_ENV, for one you added), with all it started below it counted in, then the engine itself,
  which can't be stopped from here. `marks`: each of the engine's children's markers, read from its environment. What the
  engine started that isn't an agent (git, a Terminal's shell, a server from launch.json, an add-on's host) isn't listed.
*/
export function agentRows(rows: PsRow[], enginePid: number, marks: Map<number, { thread?: string; run?: string }>, look: AgentLook = {}): RunningProcess[] {
  const kids = new Map<number, PsRow[]>();
  for (const r of rows) kids.set(r.ppid, [...(kids.get(r.ppid) ?? []), r]);
  const tree = (pid: number) => {
    const all: PsRow[] = [];
    for (let todo = kids.get(pid) ?? [], n = 0; todo.length && n < 10000; n++) {
      const r = todo.shift()!;
      all.push(r);
      todo.push(...(kids.get(r.pid) ?? []));
    }
    return all;
  };
  const out: RunningProcess[] = [];
  for (const r of kids.get(enginePid) ?? []) {
    const m = marks.get(r.pid) ?? {};
    const known = toolOfCommand(r.command);
    if (!known && !m.run) continue;
    const tool = (m.thread && look.toolOf?.(m.thread)) || known || programOf(r.command);
    const under = tree(r.pid);
    const cpu = r.cpu + under.reduce((s, x) => s + x.cpu, 0);
    const memBytes = r.memBytes + under.reduce((s, x) => s + x.memBytes, 0);
    const title = m.thread ? look.titleOf?.(m.thread) : undefined;
    const shared = !m.thread && known === "OpenCode server" ? look.sessionsOn?.(known) : undefined;
    const label = title ?? (shared !== undefined ? (shared === 1 ? "1 session" : `${shared} sessions`) : m.thread ? "A session" : known === "OpenCode server" ? "Shared by its sessions" : "Started by Liner Code");
    out.push({ pid: r.pid, tool, label, ...(m.thread ? { threadId: m.thread } : {}), cpu: Math.round(cpu * 10) / 10, memBytes, stoppable: true });
  }
  const me = rows.find((r) => r.pid === enginePid);
  out.push({ pid: enginePid, tool: "Liner engine", label: "this Mac", cpu: me ? Math.round(me.cpu * 10) / 10 : 0, memBytes: me?.memBytes ?? process.memoryUsage().rss, stoppable: false });
  return out;
}

/** The engine's own processor share since the last look, for Windows, where there is no `ps`. */
let lastCpu = { at: performance.now(), usage: process.cpuUsage() };
const ownCpu = () => {
  const now = performance.now();
  const usage = process.cpuUsage();
  const spent = (usage.user - lastCpu.usage.user + usage.system - lastCpu.usage.system) / 1000;
  const cpu = now > lastCpu.at ? (spent / (now - lastCpu.at)) * 100 : 0;
  lastCpu = { at: now, usage };
  return Math.round(cpu * 10) / 10;
};

/** Each pid's markers, read from its environment: /proc on Linux, `ps -E` on a Mac (which prints environments for programs not Apple's own, as agent tools are). */
async function marksOf(pids: number[]): Promise<Map<number, { thread?: string; run?: string }>> {
  const out = new Map<number, { thread?: string; run?: string }>();
  if (!pids.length) return out;
  if (process.platform === "linux") {
    for (const pid of pids)
      try {
        out.set(pid, marksIn(readFileSync(`/proc/${pid}/environ`, "utf8")));
      } catch {
        // gone, or not ours to read
      }
    return out;
  }
  const r = await run("ps", ["-E", "-ww", "-o", "pid=", "-o", "command=", "-p", pids.join(",")], { timeout: 5000, maxBuffer: 64 * 1024 * 1024 }).catch(() => null);
  for (const l of r?.stdout.split("\n") ?? []) {
    const m = /^\s*(\d+)\s(.*)$/.exec(l);
    if (m) out.set(Number(m[1]), marksIn(m[2]));
  }
  return out;
}

/**
  The processes Liner Code started for agent tools, and the engine itself, with their processor share (ps's pcpu, its recent
  average) and memory (resident), each counting what it started. Windows: the engine alone, which it can read of itself.
*/
export async function agentProcesses(look: AgentLook = {}): Promise<RunningProcess[]> {
  if (win) return [{ pid: process.pid, tool: "Liner engine", label: "this Mac", cpu: ownCpu(), memBytes: process.memoryUsage().rss, stoppable: false }];
  const uid = process.getuid?.();
  const listed = await run("ps", ["-A", "-ww", "-o", "pid=", "-o", "ppid=", "-o", "pcpu=", "-o", "rss=", "-o", "uid=", "-o", "stat=", "-o", "command="], { timeout: 5000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, LC_ALL: "C" } }).catch(() => null);
  const rows = parsePs(listed?.stdout ?? "").filter((r) => uid === undefined || r.uid === uid);
  const children = rows.filter((r) => r.ppid === process.pid).map((r) => r.pid);
  return agentRows(rows, process.pid, await marksOf(children), look);
}
