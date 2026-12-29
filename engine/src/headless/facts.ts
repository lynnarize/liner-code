/*
  What this computer says about itself to the Mac (ComputerFacts), and how many agents it lets work at once. A bot's computer
  has a few GB and no swap: one agent too many and the kernel ends one of them, or the daemon. So the limit is read from the
  free memory when the daemon starts, a GiB kept back for the system and the daemon, a GiB for each agent, never fewer than
  one nor more than three.
*/
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { cpus, freemem, totalmem } from "node:os";
import type { ComputerFacts, ComputerTool } from "../../../contracts/src/computers.ts";
import { VERSION } from "../version.ts";

const GiB = 1024 ** 3;
export const MAX_AGENTS = 3;

/** How many agents may work at once with `free` bytes of free memory. */
export const maxAgentsFor = (free: number) => Math.min(MAX_AGENTS, Math.max(1, Math.floor((free - GiB) / GiB)));

/** "Debian GNU/Linux 13 (trixie)", from /etc/os-release where there is one. */
export function osName(file = "/etc/os-release"): string | undefined {
  try {
    const m = /^PRETTY_NAME=(.*)$/m.exec(readFileSync(file, "utf8"));
    return m ? m[1].trim().replace(/^"(.*)"$/, "$1") || undefined : undefined;
  } catch {
    return undefined;
  }
}

/** git's version, or undefined where there's none. Asked once. */
let gitSaid: Promise<string | undefined> | undefined;
export const gitVersion = () =>
  (gitSaid ??= new Promise((resolve) => execFile("git", ["--version"], { timeout: 5000 }, (err, out) => resolve(err ? undefined : /(\d+\.\d+(\.\d+)?)/.exec(String(out))?.[1]))));

export async function factsOf(o: { maxAgents: number; runners: string[]; tools: ComputerTool[] }): Promise<ComputerFacts> {
  const git = await gitVersion();
  return {
    platform: process.platform,
    arch: process.arch,
    ...(osName() ? { os: osName() } : {}),
    cores: cpus().length,
    memoryTotal: totalmem(),
    memoryFree: freemem(),
    node: process.versions.node,
    ...(git ? { git } : {}),
    version: VERSION,
    runners: o.runners,
    maxAgents: o.maxAgents,
    tools: o.tools,
    asks: true,
  };
}

/** "3.1 GB", for people. */
export const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;
