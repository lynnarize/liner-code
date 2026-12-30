/*
  The words of Settings › Computers and devices, its Add a computer dialog and Home's place chip, kept apart from their React
  (Environments.tsx, AddEnvironment.tsx, Home.tsx) so a test can read them with plain Node: how an environment is reached,
  how it stands, which of your SSH hosts the dialog offers, what each step and problem of adding one says, and what Home
  sends to one or refuses to.
*/
import type { BotServer, Computer, ComputerFacts, ComputerTool, Endpoint, McpReach, ServerMayUse, SshHost, SshLink, SshProblem, SshRun, SshStepKey, Thread } from "../../../../contracts/src/index.ts";
import { isAwake, type MarkState } from "../session-state.ts";
import { point } from "../lang.ts";
import { andList } from "../list-words.ts";
import { onThisComputer } from "../place.ts";

/** Said with Forget, the first time and once it's done: what a computer could still have a copy of, and that only you can revoke it. */
export const REVOKE = "Forget stops it fetching them again. If you think that computer was misused, revoke these at each provider too.";

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
export const RUNNERS: Record<string, string> = { opencode: "OpenCode", claude: "Claude Code" };

const GB = 2 ** 30;
const gb = (n: number) => `${point((n / GB).toFixed(n < 10 * GB ? 1 : 0))} GB`;
/** "Debian GNU/Linux 13 (trixie)" as "Debian 13"; the platform where the computer said no more. */
export const osName = (f: ComputerFacts) => (f.os || [f.platform, f.arch].filter(Boolean).join(" ")).replace(/ GNU\/Linux/, "").replace(/\s*\([^)]*\)\s*$/, "");
/** What the computer is, in one line: its system, cores, free memory, how many agents it takes and the tools it fetched. */
export function factsLine(f: ComputerFacts | undefined) {
  if (!f) return "Nothing heard about it yet";
  // A computer on an older Liner Code may leave a fact out: its phrase is left out with it, never "undefined".
  const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  const tools = Array.isArray(f.runners) ? (f.runners.length ? andList(f.runners.map((r) => RUNNERS[r] ?? r)) : "no agent tools fetched yet") : "";
  return [f.os || f.platform ? osName(f) : "", num(f.cores) ? plural(f.cores, "core") : "", num(f.memoryFree) ? `${gb(f.memoryFree)} free` : "", num(f.maxAgents) ? `up to ${plural(f.maxAgents, "agent")} at once` : "", tools].filter(Boolean).join(" · ");
}

/** How many of a computer's mirrored sessions run or wait on you now: an environment with any is in use. */
export const workingOn = (id: string, threads: Pick<Thread, "remote" | "archived" | "status">[]) => threads.filter((t) => t.remote?.computerId === id && !t.archived && (t.status === "running" || t.status === "waiting")).length;

/** How an environment stands, as the row's mark and word say it; `tip` is the sentence an SSH link gave while it isn't connected. */
export type EnvState = { word: string; mark: MarkState; tip?: string };
/**
  One added over SSH stands as its tunnel does (environments.links): connected, connecting or offline, with the link's own
  sentence. Until the first word on its link comes, it reads as connecting. One paired with a code is awake or asleep, as
  it was heard from. Either is in use while one of its sessions works.
*/
export function envState(c: Pick<Computer, "ssh" | "seenAt">, link: SshLink | undefined, working: number, now: number): EnvState {
  if (c.ssh) {
    const s = link?.state ?? "connecting";
    if (s === "offline") return { word: "Offline", mark: "stopped", ...(link?.error ? { tip: link.error } : {}) };
    if (s === "connecting") return { word: "Connecting", mark: "working" };
    return working ? { word: "In use", mark: "working" } : { word: "Connected", mark: "done" };
  }
  if (!isAwake(c, now)) return { word: "Asleep", mark: "stopped" };
  return working ? { word: "In use", mark: "working" } : { word: "Awake", mark: "done" };
}

/** How a server where bots live stands, from its tunnel, in the words an environment's row uses. */
export function serverState(link: SshLink["state"] | undefined): EnvState {
  if (link === "offline") return { word: "Offline", mark: "stopped" };
  return link === "connected" ? { word: "Connected", mark: "done" } : { word: "Connecting", mark: "working" };
}

/** How many of your own sessions and bots' chats work on this computer now. Other computers' mirrored ones, and archived ones, are theirs or put away. */
export const workingHere = (threads: readonly Pick<Thread, "remote" | "archived" | "status">[]) => threads.filter((t) => t.status === "running" && !t.archived && !t.remote).length;
/** The foot of a computer's card: how many work there, or its state in a word while it can't take any. */
export function cardFoot(s: EnvState | undefined, working: number) {
  // By its mark: stopped, nothing can go there; at work with nothing working there, it is still connecting.
  if (s && (s.mark === "stopped" || (s.mark === "working" && !working))) return s.word;
  return working ? `${working} running` : "Nothing running";
}

/** How the map draws an environment's line: in use, on standby, or offline (dashed) while it sleeps or can't be reached. */
export type LineState = "use" | "standby" | "off";
export const lineState = (s: EnvState & { /** How many work there, for one whose word says only whether it is awake (Instabox's). */ working?: number }): LineState => (s.mark === "stopped" ? "off" : s.word === "In use" || (s.mark === "done" && s.working) ? "use" : "standby");

/** The grey fact at the end of an environment's row in Home's place chip, and whether the row is greyed (it starts the session once it wakes). */
export function envFact(c: Pick<Computer, "ssh" | "seenAt">, link: SshLink | undefined, working: number, now: number): { fact: string; dim: boolean } {
  const s = envState(c, link, working, now);
  if (s.word === "Offline" || s.word === "Asleep") return { fact: s.word, dim: true };
  return { fact: working ? `${working} working` : "", dim: false };
}

/** Whether a version is older than this Mac's: compared number by number, so 0.3.10 is newer than 0.3.9. A version not known is never behind. */
export function isBehind(version: string | undefined, here: string | undefined) {
  if (!version || !here) return false;
  const a = version.split(/[.+-]/).map((x) => parseInt(x, 10));
  const b = here.split(/[.+-]/).map((x) => parseInt(x, 10));
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = Number.isFinite(a[i]) ? a[i] : 0;
    const y = Number.isFinite(b[i]) ? b[i] : 0;
    if (x !== y) return x < y;
  }
  return false;
}

/** A host's grey line in the dialog: "deploy@devbox.example.com", with "· port 2222" when it isn't 22. */
export function hostLine(h: SshHost) {
  const at = h.hostname ? (h.user ? `${h.user}@${h.hostname}` : h.hostname) : h.user ? `${h.user}@${h.alias}` : "";
  const port = h.port && h.port !== 22 ? `port ${h.port}` : "";
  return [at, port].filter(Boolean).join(" · ");
}

/**
  The hosts the dialog lists: those not added already (by the target an environment was added with, its alias or its
  user@hostname), then those whose alias, user or hostname hold what was typed.
*/
export function pickerHosts(hosts: SshHost[], added: Pick<Computer, "ssh">[], query: string) {
  const taken = new Set(added.map((c) => c.ssh?.target.toLowerCase()).filter(Boolean));
  const q = query.trim().toLowerCase();
  return hosts.filter((h) => {
    if (taken.has(h.alias.toLowerCase())) return false;
    if (h.hostname && taken.has(`${h.user ? `${h.user}@` : ""}${h.hostname}`.toLowerCase())) return false;
    return !q || [h.alias, h.user ?? "", h.hostname ?? ""].some((x) => x.toLowerCase().includes(q));
  });
}

/** What Enter takes from the field: a host whose alias was typed whole, else the typed words when they could be a target (no spaces). */
export function typedTarget(query: string, hosts: SshHost[]) {
  const q = query.trim();
  if (!q) return null;
  const named = hosts.find((h) => h.alias.toLowerCase() === q.toLowerCase());
  if (named) return named.alias;
  return /^[^\s@]+@?[^\s@]*$/.test(q) && !q.endsWith("@") ? q : null;
}

/** How a step of a run stands. */
export type StepAt = "waiting" | "working" | "done" | "failed";
/** Each step of adding one over SSH in the dialog's words: what it will do, what it does now, and what it did. */
export function stepWords(key: SshStepKey, target: string, state: StepAt = "waiting") {
  const words: Record<SshStepKey, [string, string, string]> = {
    reach: [`Reach ${target} over SSH`, `Reaching ${target} over SSH`, `Reached ${target} over SSH`],
    node: ["Look for Node 24", "Looking for Node 24", "Found Node 24"],
    copy: ["Copy Liner Code headless from this Mac", "Copying Liner Code headless from this Mac", "Copied Liner Code headless from this Mac"],
    start: ["Start it, and keep it running", "Starting it", "Started it, and it keeps running"],
    pair: ["Pair through the SSH tunnel", "Pairing through the SSH tunnel", "Paired through the SSH tunnel"],
    keys: ["Hand over the keys it may use", "Handing over the keys it may use", "Handed over the keys it may use"],
  };
  return words[key][state === "working" ? 1 : state === "done" ? 2 : 0];
}
/** The quiet line under a step: the fact it came back with, once done, else what it means for that computer. */
export function stepNote(key: SshStepKey, state: StepAt = "waiting", fact?: string): string {
  if (state === "done" && fact) return fact;
  if (state === "done" && key === "node") return "Ready to use";
  const notes: Record<SshStepKey, string> = {
    reach: "With the keys your SSH already uses",
    node: "If it isn't there, you're asked before anything is fetched",
    copy: "Into a folder of its own, nothing system-wide",
    start: "It goes on when you log out there",
    pair: "A private tunnel: no open port, no public address",
    keys: "Your API endpoints' keys. Change which on its page",
  };
  return notes[key];
}

/**
  A run carried on after its problem (Fetch Node): the steps done stay done, the one that failed is in work again, and the
  problem goes, until the engine's next word on it. None before is none after.
*/
export function resumed(run: SshRun | null): SshRun | null {
  if (!run) return null;
  const { problem: _gone, ...rest } = run;
  return { ...rest, steps: run.steps.map((s) => (s.state === "failed" ? { ...s, state: "working" } : s)) };
}

/**
  A run the dialog could no longer read (the engine restarted, or forgot it): the steps it last heard of stay, the one at work
  reads as failed, since nothing works on it now, and the reason is the problem. None heard of before is no steps.
*/
export function lostRun(run: SshRun | null, runId: string, target: string, message: string): SshRun {
  const steps = (run?.steps ?? []).map((s) => (s.state === "working" ? { ...s, state: "failed" as const } : s));
  return { id: runId, target: run?.target || target, steps, problem: { kind: "other", message } };
}

/** What the two buttons under a problem do: go back to the hosts, try the same target again, fetch Node there, or leave Node to you. */
export type ProblemAct = "pick" | "again" | "fetch" | "self";
export type ProblemWords = { title: string; line?: string; command?: string; quiet: { label: string; act: ProblemAct }; main: { label: string; act: ProblemAct } };
const PICK = { label: "Pick another server", act: "pick" } as const;
const AGAIN = { label: "Try again", act: "again" } as const;
/** Why adding stopped, in the panel under the steps: a medium line, a sentence, the command to run when there is one, and its two ways on. */
export function problemWords(p: SshProblem, target: string): ProblemWords {
  const command = p.command ? { command: p.command } : {};
  switch (p.kind) {
    case "key":
      return { title: `${target} refused your key`, line: p.message, ...command, quiet: PICK, main: AGAIN };
    case "host-key":
      return { title: `This Mac hasn't connected to ${target} before`, line: p.message, ...command, quiet: PICK, main: AGAIN };
    case "unreachable":
      return { title: `Couldn't reach ${target}`, line: p.message, ...command, quiet: PICK, main: AGAIN };
    case "node":
      return { title: `Node isn't on ${target}`, line: "Liner Code headless needs Node 24. It can fetch Node into its own folder on the server: no sudo, nothing else on the server changes.", quiet: { label: "I'll install it myself", act: "self" }, main: { label: "Fetch Node", act: "fetch" } };
    default:
      return { title: p.message, ...command, quiet: PICK, main: AGAIN };
  }
}

/** The command line of a pairing message: the one that installs and pairs, which the box shows (its Copy still takes the whole message). */
export function commandLine(message: string) {
  const lines = message.split("\n").map((l) => l.trim());
  return lines.find((l) => l.includes("--pair")) ?? lines.find(Boolean) ?? "";
}

/** How this Mac can be reached, for the With a code check line: the way in Liner MCP has from the internet, or none. */
export function reachHow(reach: McpReach | undefined) {
  return reach === "tailscale" ? "Tailscale Funnel is on" : reach === "cloudflare" ? "a Cloudflare quick tunnel is on" : reach === "own" ? "your own address is set" : null;
}

/**
  Why Home won't send to an environment, said under the box before anything goes, or null when it can: files don't travel
  to an older Liner Code. Nothing else of this Mac's is taken along: the box offers no mode or access while one is picked, and the
  session runs on what that computer has (environments.start takes the words and a model of that computer's).
*/
export function homeRefusal(o: { files: number }, name: string, here: string) {
  return o.files ? `Update Liner Code on ${name} to send it files, or run it on ${here}.` : null;
}

/** Home's box while an environment is picked, until what it can run is known (EnvModel.tsx has the chip from then on). */
export const envWho = (name: string) => `${name}'s own model`;

/** What Home sends to start a session on an environment: the project, the words with what is attached, and the model and its level as the box shows them, nothing more. */
export const envStart = (computerId: string, projectId: string, text: string, as: { agent?: string; effort?: string } = {}, files: { name: string; data: string }[] = []) => ({ computerId, projectId, text, ...as, ...(files.length ? { files } : {}) });

/**
  Home's place menu asks Settings for a computer's part for sessions, on one bots live on already: the page reads (and clears) this word, its
  target, as it opens, and sets that part up at once.
*/
export const ADD_ENV_KEY = "lc:add-environment";
/** The message box and a stopped session's card open a computer's page at a part of it, its keys or its sign-ins (cloud-models.ts PagePart): the page reads (and clears) this word as it opens, and goes there. */
export const ENV_PART_KEY = "lc:environment-part";

/** What a computer over SSH is for. Liner Code sets each up apart, so one of the two can be added later. */
export type ComputerFor = "both" | "sessions" | "bots";
/**
  The computers as the person has them, one for each machine: a computer their sessions run on and a server their bots live on are the
  same one when ssh reaches both by the same target. Those with sessions first, in their order, then the servers alone.
*/
export function oneEach<C extends { ssh?: { target: string } }, S extends { target: string }>(computers: readonly C[], servers: readonly S[]): { computer?: C; server?: S }[] {
  const left = [...servers];
  const rows: { computer?: C; server?: S }[] = computers.map((computer) => {
    const i = computer.ssh ? left.findIndex((s) => s.target.toLowerCase() === computer.ssh!.target.toLowerCase()) : -1;
    return i < 0 ? { computer } : { computer, server: left.splice(i, 1)[0] };
  });
  return [...rows, ...left.map((server) => ({ server }))];
}

/** Whose a machine's sign-ins and keys are, by what it is for: said under both groups' names on its page. */
export const forWhom = (sessions: boolean, bots: boolean): string => (sessions && bots ? "For your sessions and bots there." : sessions ? "For your sessions there." : "For your bots there.");

/** Nothing switched on yet, as a server that isn't one for sessions starts. */
const NOTHING: ServerMayUse = { endpoints: [], opencodeGo: false, keepKeys: false };
/** The computer for sessions that a server is as well, if it is one: the same machine by its SSH target, or both parts of one made at Instabox. */
export const computerOfServer = <C extends Pick<Computer, "id" | "ssh">>(server: Pick<BotServer, "id" | "target">, computers: readonly C[], boxes: readonly { serverId?: string; computerId?: string }[] = []): C | undefined => {
  const box = boxes.find((b) => b.serverId === server.id);
  return computers.find((c) => (box ? c.id === box.computerId : c.ssh?.target.toLowerCase() === server.target.toLowerCase()));
};
/** Which of your keys a machine may use, its sessions and its bots alike: one set of switches, its Computer's where it is one, else its server's own. */
export const mayUse = (c: Pick<Computer, keyof ServerMayUse> | undefined, server: Pick<BotServer, "mayUse"> | undefined): ServerMayUse => c ?? server?.mayUse ?? NOTHING;
/** The endpoints a machine can be given: all of them for one that sessions run on, and for one that only bots live on none whose models run on this Mac itself, which it can't reach. */
export const givable = <E extends Pick<Endpoint, "url">>(endpoints: readonly E[], sessions: boolean): E[] => endpoints.filter((e) => sessions || !onThisComputer(e.url));
/** Those keys by name, for a row: "OpenCode Go and Fireworks", or that there are none. */
export const mayUseNames = (m: ServerMayUse, endpoints: readonly Pick<Endpoint, "id" | "label">[]): string => andList([...(m.opencodeGo ? ["OpenCode Go"] : []), ...m.endpoints.map((id) => endpoints.find((e) => e.id === id)?.label ?? id)]) || "None yet";

/**
  Keep keys there, in its row's line. On, they are in a file there: its user can read it, and so can Codex, where it is installed on Linux, at a
  level below Full access (`codex`). Off, they are in its memory alone, so its bots (`bots`) wait for this Mac once it has restarted.
*/
export const keepKeysLine = (on: boolean, here: string, o: { bots: boolean; codex: boolean }): string =>
  on ? `In a file only its user can read, not encrypted, so it works while ${here} is off.${o.codex ? " Codex there can read that file." : ""}` : o.bots ? `In its memory only. After a restart there, bots on these keys wait for ${here}.` : `In its memory only, fetched from ${here} again when it starts.`;

/**
  What a machine says of a key that is switched on for it, from its sessions' tools and its bots' alike (ComputerTool.why): the most telling
  one, or nothing while all is well. `who` turned the key away: opencode.ai, or an endpoint by its name.
*/
export function keyTrouble(tools: readonly (ComputerTool | undefined)[], who: string): { line: string; tone?: "warn"; refused?: true } | undefined {
  const by = (why: ComputerTool["why"]) => tools.find((t) => t?.why === why);
  if (by("refused")) return { line: `${who} turned this key away. It expired or was taken back.`, tone: "warn", refused: true };
  const failed = by("failed");
  if (failed) return { line: failed.detail ?? "OpenCode, which runs it, couldn’t be fetched there.", tone: "warn" };
  if (by("fetching")) return { line: "OpenCode, which runs it, is still being fetched there." };
  return undefined;
}
