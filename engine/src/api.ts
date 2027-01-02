/*
  The commands the app can send, one handler each. Anything slow (a turn) runs in the
  background and reports through events; handlers answer as soon as the command is accepted.
*/
import { NO_HOOKS, signerOf } from "./land.ts";
import { fileURLToPath } from "node:url";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, type Dirent } from "node:fs";
import { readdir as readdirAsync, stat as statAsync } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { homedir, hostname, userInfo } from "node:os";
import { ALL_BOTS, ASKS, canFollow, isOwnProject, keptAnswer, ownRun, castOf, checkBotDefaults, CodedError, endpointKey, familyOf, hostedName, IMPORT_NAMES, isPair, isRemote, LINER_CLI_ID, LINER_CLI_PROVIDER, NO_PROJECT, READS_GO_KEY, RESTORED, ROUTINES_ON, sealable, sessionIconOf, splitModel, startIn, startOf, runsFast, throughPair, VOUCHER, WRITER_CANCELLED } from "../../contracts/src/index.ts";
import type { Vault } from "./vault.ts";
import type { AddedAgent, AskMethod, CommandInfo, DayModelUse, Effort, Endpoint, FileChange, Item, FoundRepo, GitCommit, ListedModel, ModelInfo, ModelUser, OnceRun, PairTuning, Project, SkillInfo, ProviderId, ProviderInfo, QueuedMessage, Rpc, RpcMethod, RpcParams, RestoredSettings, RpcResult, ServerBot, ServerFacts, SessionInfo, Snapshot, SystemCheck, Thread, ToolLimits, UsageRecord, UsageSummary } from "../../contracts/src/index.ts";
import { CLASSES, classWaysIn, pairShare, TUNING } from "./sidekick.ts";
import { accountId, emptyUsage, keptSince, languageOf, prChecksOf, prTitle, speedOf, speedOver, USUAL_MIN_TURNS, type SpeedInsight } from "../../contracts/src/index.ts";
import { branchOf, capture, changes, diffFiles, forget, isRepo, keep, literal, local, lookChanged, PATCH, prefixOf, through, undo } from "./checkpoints.ts";
import { filtersOut, filterWords, unsureOf, type Whose } from "./own-git.ts";
import { portOffsetFor, recreateWorktree, removeWorktree, resolveWorktreePath, submodules, worktreeHookPath, worktreeRootOf, wouldKeep } from "./worktrees.ts";
import { saveExport, sessionJson, sessionMarkdown } from "./export.ts";
import { linerFolders, recentSessions, streamTranscript } from "./imports.ts";
import { Imported } from "./imported.ts";
import { folderAt, inside } from "./main-folder.ts";
import { outside, run, shellOf, which } from "./exec.ts";
import { editors, openWith } from "./apps.ts";
import type { DeskHelp } from "./desk/setup.ts";
import type { OwnCli } from "./own-cli.ts";
import { LINER_CLI_NEEDS } from "./headless/runners.ts";
import { Backgrounds } from "./backgrounds.ts";
import { Voice } from "./voice.ts";
import { findFiles, gitStatus, readInside, tree } from "./files.ts";
import { savedModelsNamed } from "./providers/claude.ts";
import { ensureSampleProject } from "./providers/demo.ts";
import { callsAt, detectOnce, endpointModels, withFacts } from "./providers/endpoint.ts";
import { learnt, levelsSaid, serviceOf } from "./providers/endpoint-levels.ts";
import { effortOf } from "./providers/models.ts";
import { skillsIn, toolLevels } from "./providers/models.ts";
import { onAcpCommands, onAcpEfforts } from "./providers/acp.ts";
import { onOpenCodeModels } from "./providers/opencode-server.ts";
import type { Routines } from "./routines.ts";
import { MIRROR, providers, readsOnlyTag, runsOwnCli, shownOf, syncProviders, titleFrom, type Runtime } from "./runtime.ts";
import { accountEnv, fromRegistry, listRegistry, readRegistry, slugFor, splitCommand } from "./providers/added.ts";
import { turnWindows, undoMemory } from "./memory-rewind.ts";
import { nameIn } from "./person-name.ts";
import { picture } from "./prflow.ts";
import { defaultSettings, uid, type Store } from "./store.ts";
import { draftCheck, tasksOf } from "./precheck.ts";
import { appearance, boot, devices, ghState, htmlPages, listeningPorts, pagePath, stopServers, prCreate, prFor, prList, prMerge, readFile, screenshot, type DeviceLogs, type Terminals } from "./surfaces.ts";
import type { Launcher } from "./launch.ts";
import type { Proxies } from "./proxy.ts";
import type { AgentTools } from "./agent-tools.ts";
import type { Designs } from "./designs.ts";
import * as canvas from "./canvas.ts";
import * as lean from "./lean.ts";
import * as buildlinks from "./buildlinks.ts";
import * as pictures from "./pictures.ts";
import * as iconSets from "./icon-sets.ts";
import * as start from "./design-start.ts";
import * as security from "./security.ts";
import { wake as wakeSecurity } from "./security-scan.ts";
import { demoOnUse } from "./security-demo.ts";
import { touched as touchedDesign } from "./design-start.ts";
import { Search } from "./search.ts";
import { distillSessionToMemory, factsOf, forget as forgetFact, readWorkspaceMemory, remember, searchSessions, writeWorkspaceMemory } from "./memory.ts";
import { Titles } from "./titles.ts";
import { checkManifest } from "./addons.ts";
import { refusal, type PanelEnv, type PanelMethod, type PanelWhere } from "./panels.ts";
import type { Offers } from "./offers.ts";
import type { Sources } from "./sources.ts";
import type { DshHosts } from "./dsh-hosts.ts";
import { Updater } from "./updates.ts";
import { filesIn, keepsFor, looseIn, Maintenance, onNoBranch, repoOf, rulesFor, setPower, Sizes } from "./maintenance.ts";
import { Doctor } from "./doctor.ts";
import { SourceControl, checkScmPatch, commitStyleNote, mergeMethodFor, prTemplateNote } from "./sourcecontrol.ts";
import { LINEAR_HOST, useWorklists } from "./worklists.ts";
import { checkMcpPatch, type LinerMcp } from "./mcp-http.ts";
import type { Computers } from "./computers.ts";
import type { ServerApis } from "./server-models.ts";
import { GO_KEY } from "../../contracts/src/computers.ts";
import { contextPartsOf, forMeter, instructionFiles } from "./context-parts.ts";
import type { Instabox } from "./instabox/boxes.ts";
import type { Vps } from "./vps/vps.ts";
import type { AlwaysOnKeeper } from "./always-on.ts";
import type { Phones } from "./phones.ts";
import type { PhoneListener } from "./phone/door.ts";
import { startOn, type SshEnv } from "./ssh-env.ts";
import { machineLoadNow } from "./machine.ts";
import { landHere } from "./land-here.ts";
import { Library } from "./library.ts";
import type { Bots } from "./bots.ts";
import { livesWords, writtenNote } from "./bot-words.ts";
import type { Trips } from "./trips.ts";
import type { TripGuests } from "./trip-guest.ts";
import { isSaid, ownChat, react, replyTo } from "./bot-reply.ts";
import { GROUPS_OFF } from "./groups-off.ts";
import { agentNow } from "./bot-backup.ts";
import { planShares, threadBots } from "./bot-plan-share.ts";
import { plansShown, tasksShown, waitsShown } from "./bot-shown.ts";

type Handlers = { [M in RpcMethod]: (p: Rpc[M][0]) => Promise<Rpc[M][1]> | Rpc[M][1] };

/**
  An item copied into a fork or a side chat, under an id of its own and settled: what the session is
  in the middle of (a reply streaming, a step running, a card asking) goes on there, not in the copy,
  which would otherwise show it running or asking for good. A fork of a session at rest keeps a plan
  or question that waits for you (`keepAsks`): answering it there carries the fork on.
*/
export function settledCopy(it: Item, keepAsks = false): Item {
  const copy = { ...it, id: uid("it") } as Item;
  if ((copy.kind === "text" || copy.kind === "reasoning") && copy.streaming) copy.streaming = false;
  if (copy.kind === "tool" && copy.status === "running") copy.status = "failed";
  if (copy.kind === "turn" && copy.status === "running") copy.status = "stopped";
  if (copy.kind === "review" && copy.status === "running") copy.status = "error";
  if ((copy.kind === "approval" || (!keepAsks && (copy.kind === "question" || copy.kind === "proposal"))) && copy.state === "asking") copy.state = "expired";
  return copy;
}

const git = (cwd: string, args: string[], whose?: Whose) => run("git", ["-c", "log.showSignature=false", ...args], { cwd, timeout: 120000, git: whose });
/** Why git refused to switch branches, with the files it names, which it lists over the "Aborting" it ends on. */
function whyNoSwitch(said: string) {
  const files = /would be overwritten by checkout:\s*\n((?:[ \t]+\S.*\n?)+)/.exec(said)?.[1].split("\n").map((f) => f.trim()).filter(Boolean) ?? [];
  if (files.length) {
    const some = `${files.slice(0, 3).join(", ")}${files.length > 3 ? ` and ${files.length - 3} more` : ""}`;
    return /untracked/.test(said) ? `That branch has ${some} too, and git doesn't track yours, so switching would write over ${files.length === 1 ? "it" : "them"}. Move or commit ${files.length === 1 ? "it" : "them"} first. Nothing changed.` : `You have changes in ${some} that you haven't committed, and that branch has other versions. Commit or stash them first. Nothing changed.`;
  }
  return said.trim().split("\n").filter((l) => !/^(?:hint:|Aborting$)/.test(l)).pop() || "git couldn't switch branches.";
}
/**
  A branch or a stash writes files, which go through the repository's filters. Where those don't run (own-git.ts) git would leave its
  own form of each file in the folder, so it isn't done: the sentence says why. `full`: for a session at Full access they run.
*/
async function noFilters(cwd: string, full: boolean, what: string) {
  const unsure = unsureOf(cwd, full ? "full" : undefined);
  if (unsure) throw new Error(`${what} isn't done from here: ${unsure}. Trust it when a session asks, or use git yourself. Nothing changed.`);
  const out = filtersOut(cwd, full ? "full" : undefined);
  if (out.length && (await through(cwd, out)).size) throw new Error(`${what} here writes files that go through ${filterWords(out)}. Trust it when a session asks, or use git yourself. Nothing changed.`);
}
/** Said in a session whose worktree was made without the repository's filters: its files there are git's own form of them. */
const unfiltered = async (root: string, full: boolean) => {
  const out = filtersOut(root, full ? "full" : undefined);
  const n = out.length ? (await through(root, out)).size : 0;
  return n ? `${n === 1 ? "A file" : `${n} files`} in this session's worktree ${n === 1 ? "stands as git keeps it" : "stand as git keeps them"}, as ${n === 1 ? "it goes" : "they go"} through ${filterWords(out)}.` : undefined;
};
/** The names of a folder's package.json scripts: none when it has no package.json or one that isn't JSON. */
const npmScriptsOf = (cwd: string): string[] => {
  try {
    const scripts = (JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as { scripts?: unknown } | null)?.scripts;
    return scripts && typeof scripts === "object" ? Object.keys(scripts) : [];
  } catch {
    return [];
  }
};

/** What Run now and Test answer while routines are switched off (contracts, ROUTINES_ON). */
const routinesOff = (): never => {
  throw new Error("Routines are switched off for now, so nothing runs. Your routines and their past runs are kept.");
};

/** Git and Python, for real: Apple's stubs in /usr/bin only work once the command line tools are in. */
export async function systemCheck(env: NodeJS.ProcessEnv): Promise<SystemCheck> {
  // Found on PATH, or linked into Liner Code's helpers from another tool's copy.
  const rg = Boolean(which("rg", env));
  const rgInstall = rg ? undefined : which("brew", env) ? "brew install ripgrep" : undefined;
  if (process.platform !== "darwin") return { git: Boolean(which("git", env)), python: Boolean(which("python3", env)), clt: true, rg, rgInstall };
  const clt = (await run("xcode-select", ["-p"], { env, timeout: 10000 })).code === 0;
  const real = (cmd: string) => {
    const path = which(cmd, env);
    return Boolean(path) && (clt || path !== `/usr/bin/${cmd}`);
  };
  const git = real("git");
  const python = real("python3");
  return { git, python, clt, install: git && python ? undefined : "xcode-select --install", rg, rgInstall };
}

/** "git@github.com:halcyon/app.git" or "https://github.com/halcyon/app" → "halcyon/app". */
export const githubName = (url: string) => /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1];

async function repoInfo(path: string) {
  const [branch, last, origin] = await Promise.all([branchOf(path), git(path, ["log", "-1", "--format=%ct"]), git(path, ["remote", "get-url", "origin"])]);
  return { branch, lastCommitAt: last.code === 0 && last.stdout.trim() ? Number(last.stdout.trim()) * 1000 : undefined, remote: origin.code === 0 ? githubName(origin.stdout) : undefined };
}

/** A folder as the disk has it: links followed, and each name in its own case (~/code is ~/Code on a Mac). */
const onDisk = (path: string) => {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
};

/**
  Git repositories in the usual places people keep code, three levels down. Each once, by where it
  really is: ~/Code and ~/code are one folder on a disk that ignores case (a Mac's, a PC's), and the
  path given back is the disk's own spelling, whichever was walked; two real folders on a disk that
  minds case are both looked in. Off the engine's loop: each folder is read with the disk awaited, so a home with big trees
  of code doesn't stall every session's stream while it's walked; folders are walked in the same order as before.
*/
export async function findRepos(roots: string[]) {
  const out: string[] = [];
  const seen = new Set<string>();
  const walked = new Set<string>();
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (out.length > 200 || depth > 3) return;
    let names: Dirent[] = [];
    try {
      names = await readdirAsync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (names.some((d) => d.name === ".git")) {
      const real = onDisk(dir);
      if (!seen.has(real)) out.push(real);
      seen.add(real);
      return;
    }
    for (const d of names) {
      const n = d.name;
      if (n.startsWith(".") || n === "node_modules" || n === "Library") continue;
      const abs = join(dir, n);
      try {
        // A link is followed, as before: only it needs a stat of its own.
        if (d.isDirectory() || (d.isSymbolicLink() && (await statAsync(abs)).isDirectory())) await walk(abs, depth + 1);
      } catch {
        // unreadable
      }
    }
  };
  for (const r of roots) {
    if (!existsSync(r)) continue;
    const real = onDisk(r);
    if (walked.has(real)) continue;
    walked.add(real);
    await walk(r, 0);
  }
  return out;
}

/** What a commit message or a pull request is written from, and how it should read. */
function writePrompt(kind: "commit" | "pr", asks: string[], diff: string, paths: string[], log = "", checks: string[] = []) {
  const cut = diff.length > 40000 ? `${diff.slice(0, 40000)}\n… (the rest of the diff is cut off)` : diff;
  const why = asks.length ? `What was asked in the session:\n${asks.map((a) => `- ${a.slice(0, 500)}`).join("\n")}\n\n` : "";
  if (kind === "commit")
    return `${why}Write the commit message for these changes${paths.length ? ` (${paths.join(", ")})` : ""}. A subject line in the imperative, at most 72 characters, saying what changed and why it matters; then, only if it helps, a blank line and a few short lines on the reasons. No headings, no "This commit". Answer with the message alone, inside <message></message>.\n\n<diff>\n${cut}\n</diff>`;
  return `${why}Write the pull request for this branch.${log ? `\n\nIts commits:\n${log}` : ""}${checks.length ? `\n\nWhat the session ran that passed:\n${checks.map((c) => `- ${c}`).join("\n")}` : ""}\n\nA title of at most 70 characters, plain and specific. A description in Markdown: what changed and why, in a few sentences; then a short list of the notable changes; then how it was checked${checks.length ? " (from what passed above)" : ""}. No filler. Answer as <title>…</title><body>…</body>.\n\n<diff>\n${cut}\n</diff>`;
}

/** Commands Liner Code runs itself, on any tool (thread.send takes them before the tool sees the message). */
export const LINER_COMMANDS: CommandInfo[] = [
  { name: "goal", description: "Keep working, turn after turn, until this is done", hint: "<what done means>", source: "liner" },
  { name: "teamwork", description: "A lead plans the work and hands its parts to a tree of agents", hint: "<what to build>", source: "liner" },
  { name: "swarm", description: "Peers on one board take the work between them, parked while they wait", hint: "<the goal>", source: "liner" },
  { name: "reviewer", description: "Have the Reviewer, another model family, read the changes now", source: "liner" },
  { name: "compact", description: "Sum up the conversation so far, so the context has room again", source: "liner" },
  { name: "pr", description: "Open a pull request from this branch, right here in the chat", source: "liner" },
];
/** The commands that turn a team on, which a side chat and a scan never take (thread.send leaves them to the tool there). */
const TEAM_COMMANDS = new Set(["teamwork", "swarm"]);
/**
  What the composer's "/" lists: Liner Code's own first, then the tool's. A tool command with the same name stays the
  tool's, every time it is asked, the cached answer as the fresh one (the cached one listed both). A session with no team
  (a side chat, a scan) has no Teamwork or Swarm. /compact is in a side chat and a scan too, since the turn compacts there
  as anywhere (runtime.ts COMPACT), but not on the Demo, which the runtime hands the words to as they are.
*/
export function commandsWith(tool: CommandInfo[], team = true, compacts = true): CommandInfo[] {
  return [...LINER_COMMANDS.filter((c) => (team || !TEAM_COMMANDS.has(c.name)) && (compacts || c.name !== "compact") && !tool.some((x) => x.name === c.name)), ...tool];
}
/**
  Whether the "/" list offers /teamwork and /swarm: not in a side chat or a scan, and not when the box says it takes no
  team (a side chat asks before its first turn, with no thread yet). The box's word can only take them away.
*/
export const takesTeam = (t: Pick<Thread, "sideOf" | "security"> | undefined, team?: boolean) => team !== false && !t?.sideOf && !t?.security;

/** A project's CLAUDE.md and AGENTS.md, as they are at its root. */
function rulesOf(root: string) {
  const read = (name: string) => {
    try {
      return readFileSync(join(root, name), "utf8").slice(0, 200_000);
    } catch {
      return undefined;
    }
  };
  const claude = read("CLAUDE.md");
  const agents = read("AGENTS.md");
  return { claude, agents, linked: claude?.trim() === "@AGENTS.md" };
}

const ROOTS = ["Code", "code", "Projects", "projects", "Project", "Developer", "dev", "src", "repos", "GitHub", "Documents/GitHub", "AndroidStudioProjects", "Sites", "work"];

/**
  How the tools' model lists are asked, counted up when a way changes so a list saved from the old way is asked again at
  once. 2: OpenCode's comes from its server once the folder's models are loaded; before, the first answer of a server just
  started (an empty list) left its session's list in its place, with no effort levels or prices. 3: Claude Code's says which models
  have its fast mode.
*/
const LIST_WAY = 3;

/** A saved tool as the snapshot needs it, checked before last launch's list stands in for this one's look. */
const isInfo = (d: unknown): d is ProviderInfo => {
  const x = d as ProviderInfo;
  return Boolean(x) && typeof x === "object" && typeof x.id === "string" && typeof x.label === "string" && typeof x.available === "boolean" && typeof x.adapter === "boolean" && typeof x.login === "string" && Array.isArray(x.models) && x.models.every((m) => Boolean(m) && typeof m.id === "string" && typeof m.label === "string") && Boolean(x.supports) && typeof x.supports === "object";
};
/**
  What starts or asks a tool waits for this launch's own look; last launch's list only paints. Codex's app server is
  known only from a look (codex.ts appServerFor), so a turn opened before it would run through exec, which can't stop
  to ask; and a tool gone since the list was saved then fails in its own words, as one gone mid-session does.
  defaultStart (thread.create) and limited() (usage.limits) read the look too.
*/
const LOOK_FIRST = new Set(["thread.create", "thread.send", "thread.carryOn", "thread.tryAgain", "compare.start", "git.message", "pr.draft", "thread.retitle", "titles.look", "titles.regenerate", "agent.commands", "usage.limits", "bots.create", "bots.hello", "bots.pickModel", "bots.answerProposal", "bots.importMake", "telegram.try"]);

/** How long the first look at the tools waits for the app's window, which asks within a tenth of a second or two (Extras.windowFirst). */
const WINDOW_FIRST_MS = 1000;

/** An output longer than this is sent cut when a session opens (loadedCopy). */
export const LOAD_OUTPUT_MAX = 4096;
/** How much of a cut output's end is sent: its last lines, whole, and never less than the whole last line's start. */
const LOAD_OUTPUT_TAIL = 1000;
/**
  Kinds of call whose shut row reads nothing of what they printed, or only its last line (the trail's steps, Timeline.tsx
  trailSteps): a read, an edit, a fetch, another tool's call. A command (its test count, its exit and the line that says
  why), a search (its count of matches), an agent's brief (Crew's report) and Liner Code's own tools (the Browser's page,
  a server's address, the PR card's test run) read the whole, and are sent whole.
*/
const TAIL_ONLY = new Set(["read", "edit", "write", "fetch", "think", "web", "other"]);
const LINERS = /^(?:mcp__liner__|liner[._])/;
/** A long output's end as the shut row reads it: the last line kept from its start (cut after LOAD_OUTPUT_TAIL), whole lines before it. */
export function outputTail(out: string, keep = LOAD_OUTPUT_TAIL) {
  const end = out.replace(/\s+$/, "");
  const last = end.slice(end.lastIndexOf("\n") + 1);
  if (last.length >= keep) return last.slice(0, keep);
  const from = Math.max(0, end.length - keep);
  return end.slice(from && end.indexOf("\n", from - 1) + 1);
}
/** An item as a session opening gets it: a finished call's long output cut to its end (outputCut), where its row reads no more of it shut. */
export function loadedCopy(it: Item): Item {
  if (it.kind !== "tool" || it.status === "running" || it.agent || !it.output || it.output.length <= LOAD_OUTPUT_MAX || !TAIL_ONLY.has(it.toolKind) || LINERS.test(it.tool)) return it;
  const tail = outputTail(it.output);
  return tail.trim() ? { ...it, output: tail, outputCut: true } : it;
}

/** thread.send's `once` as it is taken: a model ref, and an effort only as one short word. Anything else is none, so the message goes on the session's own. */
const onceOf = (x: unknown): OnceRun | undefined => {
  const o = typeof x === "string" ? { model: x } : x && typeof x === "object" ? (x as { model?: unknown; effort?: unknown }) : {};
  if (typeof o.model !== "string" || !/^[\w.@/-]+:[\w.:/@-]+$/.test(o.model)) return undefined;
  const effort = "effort" in o ? o.effort : undefined;
  return { model: o.model, ...(typeof effort === "string" && /^[\w-]{0,40}$/.test(effort) ? { effort } : {}) };
};

/** What you do to another computer's mirror that goes to that computer's inbox (computers.ts command). */
const MIRROR_SENDS = new Set(["thread.send", "thread.stop", "approval.answer", "question.answer", "proposal.answer"]);
/**
  What only reads a mirror from the store (its timeline, its usage, what it waits on): passed to the handler as for any session.
  Nothing here touches a file, git, a process or a tool on this Mac.
*/
const MIRROR_READS = new Set(["thread.items", "thread.load", "thread.output", "thread.shares", "thread.info", "usage.speed", "question.partial", "approval.rules", "term.list"]);
/** What the app asks of a mirror's own computer (computers.ts ask), from the list both sides keep. */
const MIRROR_ASKS = new Set<string>(ASKS);
/**
  What the app asks as a session opens or as you type, answered for a mirror as for a session with nothing there, without
  looking: its folder, ports, servers, terminals, team and designs are that computer's, and no tool is opened or asked.
*/
const MIRROR_QUIET: Record<string, unknown> = { "thread.warm": null, "precheck.draft": null, "launch.seen": null, "agent.commands": { commands: [], skills: [] }, "ports.list": [], "launch.list": { servers: [], file: false }, "swarm.get": null, "design.list": [] };
/** A mirror's own fields here: where it sits in your sidebar and the icon you know it by, never how it runs. */
const MIRROR_OWN = new Set(["pinned", "snoozedUntil", "done", "group", "archived", "unread", "icon"]);
/**
  What may be done with a session that is on a server of the person's, or on its way there or back (Thread.lives): it is read, sorted,
  and written to, which waits in its queue. Everything else is refused with where it is: a list of what goes, so a call added later
  is refused until someone looks at it. A guest of another computer's (Thread.guest) is only read here.
*/
const AWAY_GOES = new Set([...MIRROR_READS, "checkpoint.diff", "thread.send", "thread.queue"]);
/** What starts a session of this Mac's, refused in a computer's project or from its mirror. */
const MIRROR_MAKES = new Set(["thread.create", "thread.warmNew", "compare.start", "precheck.split"]);

/** The Mac's servers (servers.ts), by what the api asks of them: a method for each servers.* call but Land here, named after it. */
export type ServersApi = { [M in RpcMethod as M extends `servers.${infer N}` ? (N extends "landHere" ? never : N) : never]: (p: RpcParams<M>) => RpcResult<M> | Promise<RpcResult<M>> };
/** How long server.facts waits for a look at the server's tools before it answers with what is known: under any caller's own wait. */
const LOOK_WAIT_MS = 5_000;
/** A server's own engine (server-mode.ts), by what the api asks of it. */
export type ServerModeApi = { name: string; zone: string; facts(): ServerFacts; /** A tool was installed or signed in there since this was last asked. */ changed(): boolean; botsNow(): ServerBot[]; restartWhenIdle(): { busy: number }; setKey(p: RpcParams<"server.setKey">): null; /** The API endpoints and Go its bots may use (server-models.ts). */ apis?: Pick<ServerApis, "set" | "look" | "listed" | "hasCli"> };

type Extras = { /** The Liner Code Cli of Liner Code's own (own-cli.ts): only on the person's computer, where its build runs. */ ownCli?: OwnCli; /** The app is opening its window on this engine: its sessions go to it before the tools are looked for (WINDOW_FIRST_MS). */ windowFirst?: boolean; /** Your shell's environment, while it is still on its way: nothing is looked for on the PATH of the last launch (main.ts). */ shellKnown?: Promise<void>; /** What this computer does for its bots' computers, here and on its servers (desk/setup.ts). */ deskHelp?: DeskHelp; /** A server added with its address and password (vps/): only the Mac's own engine adds one. */ vps?: Vps; alwaysOn?: AlwaysOnKeeper; phones?: Phones; phoneDoor?: PhoneListener; routines: Routines; terms: Terminals; logs: DeviceLogs; proxies: Proxies; tools?: AgentTools; designs?: Designs; design?: canvas.DesignCtx; outside?: { apply(): void }; mcp?: LinerMcp; offers?: Offers; sources?: Sources; launch?: Launcher; dsh?: DshHosts; security?: security.Security; /** Bots (bots.ts): none headless, where the bots.* calls say so. */ bots?: Bots; /** Vault (vault.ts): none headless. */ vault?: Vault; computers?: Computers; environments?: SshEnv; /** false: no Library (headless, where nothing can reach it). */ library?: false; /** The Mac's servers (servers.ts): none on a server's engine or headless. */ servers?: ServersApi & { /** The backups of a bot made on a server that is nowhere any more, deleted (servers.ts); false where there are none. */ removeBackup?(botId: string): Promise<boolean>; /** A call to a server's own engine through its tunnel (servers.ts). */ rpcVia?(serverId: string, method: string, params?: unknown, ms?: number): Promise<unknown>; /** Whether a server is in the list. */ has?(id: string): boolean }; /** Set on a server's engine (LINER_SERVER, server-mode.ts). */ server?: ServerModeApi; /** Sessions that go on on a server: the Mac's half (trips.ts), and a server's (trip-guest.ts). */ trips?: Trips; guests?: TripGuests; /** The person's computers at Instabox (instabox/): only the Mac's own engine has them. */ instabox?: Instabox };

export function createApi(store: Store, runtime: Runtime, env: NodeJS.ProcessEnv, x: Extras) {
  if (x.ownCli?.possible) {
    x.ownCli.start();
    const own = x.ownCli;
    runsOwnCli(store.home, { now: () => own.here, openCode: () => which("opencode", env) !== null, lend: (id, url, key) => own.lend(id, url, key) });
  } else runsOwnCli(x.server?.apis?.hasCli ? store.home : undefined);
  syncProviders(store.settings, runtime.keys, runtime.promo, runtime.stuckKeys);
  // Liner Design's ChatGPT pictures go through Codex as the runtime found it: installed, signed in, and in its own environment.
  pictures.useCodex(store, { info: () => runtime.providerInfo.find((p) => p.id === "codex"), env: () => runtime.envFor("codex") });
  let detected: ProviderInfo[] = [];
  // Model ids you added go after the tool's own. With no effort levels: the tool doesn't list them, so it hasn't said which
  // they take, and another model's would be a guess (levels differ by model). Unless the tool showed its levels are the same
  // for every model (toolLevels): then an id you added takes them too.
  const withCustom = (d: ProviderInfo): ProviderInfo => {
    const mine = (store.settings.customModels ?? []).filter((c) => c.provider === d.id && !d.models.some((m) => m.id === c.id));
    if (!mine.length) return d;
    const wide = toolLevels(d.models);
    return { ...d, models: [...d.models, ...mine.map((c): ModelInfo => ({ id: c.id, label: c.label?.trim() || hostedName(c.id) || c.id, description: "A model id you added", custom: true, ...(wide ? { efforts: wide } : {}) }))] };
  };
  // A model the tool's own settings send to this computer needs no internet, and the app says so (tool-address.ts).
  const withHere = (d: ProviderInfo): ProviderInfo => {
    if (d.id === "demo" || d.endpoint || !d.available) return d;
    const here = runtime.modelsHere(d.id, homedir());
    return d.models.some((m) => here(m.id)) ? { ...d, models: d.models.map((m) => (here(m.id) ? { ...m, here: true as const } : m)) } : d;
  };
  const shown = () => detected.map(withCustom).map(withHere);
  const apply = () => {
    runtime.providerInfo = shown();
    // An agent that's gone stands in as your sidekick's model, the quicker of your two, never as another of your agents.
    store.standIn = castOf(runtime.providerInfo, { picks: store.settings.picks })?.sidekick ?? store.standIn;
  };
  // The last look at the tools, kept on disk so the app's first snapshot doesn't wait the two seconds a look takes:
  // it shows what was found last time, and this launch's own look replaces it through publish() once it's done.
  // An endpoint's key stays in runtime.keys (its address here is only the host), but an agent you added names its whole
  // command line in `login` and `detail`, which can carry a key as an argument: those two aren't kept for it, and the
  // look fills them in again within seconds. The file is yours alone to read, as settings are.
  const toolsFile = join(store.home, "tools.json");
  const keptOf = (d: ProviderInfo): ProviderInfo => (d.added ? { ...d, login: "", detail: undefined } : d);
  /** Whether a look has finished in this launch, so `detected` is no longer the saved list. */
  let looked = false;
  const publish = () => {
    apply();
    if (looked) {
      try {
        writeFileSync(toolsFile, JSON.stringify(detected.map(keptOf)), { mode: 0o600 });
        chmodSync(toolsFile, 0o600);
      } catch (e) {
        console.error("[tools] not saved:", e instanceof Error ? e.message : e);
      }
    }
    store.emit({ type: "providers", providers: runtime.providerInfo });
  };
  // Settings decide which of your own tools there are (endpoints, accounts, added agents): one removed since the file was
  // written doesn't come back from it, and one it doesn't know yet means waiting for the look, so none is hidden.
  // A list from another version still paints; one that isn't the right shape, or doesn't read, is as good as none.
  const seeded = (() => {
    try {
      const saved: unknown = JSON.parse(readFileSync(toolsFile, "utf8"));
      if (!Array.isArray(saved) || !saved.length || !saved.every(isInfo)) return false;
      const kept = saved.filter((d) => Object.hasOwn(providers, d.id));
      // Liner Code Cli is in no list from before Liner Code had it: it joins at the look, which the window need not wait for.
      if (Object.keys(providers).some((id) => id.includes(".") && id !== LINER_CLI_PROVIDER && !kept.some((d) => d.id === id))) return false;
      // A tool's own list is named as models.json's is (a price out of Claude Code's descriptions, no levels copied onto an older
      // model); an endpoint's models are ids you typed, and a list from before the tool answered is no list of its own.
      detected = kept.map((d) => (d.modelsFrom === "cli" && !d.endpoint ? { ...d, models: savedModelsNamed(d.id, d.models) } : d));
      apply();
      return true;
    } catch {
      return false;
    }
  })();

  // Each tool's own model list. Asking takes a second or more (it starts the tool), so the last
  // answer is kept on disk and shown at once; the tool is asked again in the background when it
  // was updated, after half a day, or when you press Look again.
  const modelsFile = join(store.home, "models.json");
  // `way` is how the lists were asked (LIST_WAY): one saved from an older way is asked again rather than kept its half day.
  type Listed = { version?: string; at: number; models: ModelInfo[]; way?: number };
  let listed: Record<string, Listed> = {};
  try {
    listed = JSON.parse(readFileSync(modelsFile, "utf8")) as Record<string, Listed>;
    for (const [id, had] of Object.entries(listed)) if (Array.isArray(had?.models)) listed[id] = { ...had, models: savedModelsNamed(id, had.models) };
  } catch {
    // first run
  }
  const asking = new Set<string>();
  const commandsCache = new Map<string, { at: number; commands: CommandInfo[]; skills: SkillInfo[] }>();
  /** When each project's base branch was last fetched, for the pull request card. */
  const fetched = new Map<string, number>();
  // `quiet` is an ask nobody pressed for (the tool said its models changed): an answer the same as the one shown changes nothing.
  const askModels = async (id: ProviderInfo["id"], force: boolean, quiet = false) => {
    const p = providers[id];
    const info = detected.find((d) => d.id === id);
    const had = listed[id];
    if (!p?.models || !info?.available || !info.adapter || asking.has(id)) return;
    if (!force && had && had.way === LIST_WAY && had.version === info.version && Date.now() - had.at < 12 * 3600_000) return;
    asking.add(id);
    try {
      const models = await p.models(env, join(store.home, "probe"));
      if (!models.length) return;
      if (quiet && had?.way === LIST_WAY && JSON.stringify(had.models) === JSON.stringify(models)) return;
      listed = { ...listed, [id]: { version: info.version, at: Date.now(), models, way: LIST_WAY } };
      writeFileSync(modelsFile, JSON.stringify(listed));
      const hasEffort = models.some((m) => Boolean(m.efforts?.length));
      detected = detected.map((d) => (d.id === id ? { ...d, models, modelsFrom: "cli", modelsAt: listed[id].at, supports: { ...d.supports, effort: d.supports.effort || hasEffort } } : d));
      publish();
    } catch (e) {
      console.error(`[models] ${id}:`, e instanceof Error ? e.message : e);
    } finally {
      asking.delete(id);
    }
  };
  // The effort levels of the endpoints' models, asked of OpenCode's catalogue: their services don't list them (endpoint-levels.ts).
  // At a Scan and at Look again, and else once a run for a service with a model whose levels aren't known: one saved before
  // there were any, or one the catalogue hadn't yet.
  const learned = new Set<string>();
  const learnLevels = async (es: Pick<Endpoint, "url" | "protocol">[], wanted: Promise<readonly string[]>): Promise<void> => {
    const tool = providers.opencode.endpoints ?? providers.opencode;
    const services = [...new Set(es.flatMap((e) => serviceOf(e) ?? []))];
    if (!services.length || !tool.catalogue) return;
    for (const s of services) learned.add(s);
    learnt((await tool.catalogue(env, join(store.home, "probe"), services, wanted).catch(() => null)) ?? []);
  };
  /** The endpoints as they are kept, with what was read of their models since. True when that changed any. */
  const keepFacts = (): boolean => {
    const was = store.settings.endpoints ?? [];
    const now = was.map((e) => withFacts(e, e));
    if (JSON.stringify(now) === JSON.stringify(was)) return false;
    syncProviders(store.setSettings({ endpoints: now }), runtime.keys, runtime.promo, runtime.stuckKeys);
    return true;
  };
  /** Asks for the levels that aren't known, or all of them again (`all`), and looks at the tools again when that brought any. */
  const lookLevels = async (all: boolean) => {
    const es = (store.settings.endpoints ?? []).filter((e) => all || (!learned.has(serviceOf(e) ?? "") && e.models.some((m) => !e.levels?.[m])));
    if (!es.some((e) => serviceOf(e))) return;
    await learnLevels(es, Promise.resolve(es.flatMap((e) => (serviceOf(e) ? e.models : []))));
    if (keepFacts()) void detect();
  };
  // Overlapping looks (a key and its endpoint saved together, an agent added then removed) can
  // finish out of order: only the newest one's answer counts, and an older one waits for it.
  let detectGen = 0;
  let detecting: Promise<ProviderInfo[]> | undefined;
  let forcing = false;
  // The first look holds the engine up (it reads Claude's SDK and starts the tools), just as the window asks for its sessions. So it
  // comes after them, while the window draws. Without a list from the last launch it is the window that waits for the look.
  let windowHas: () => void = () => {};
  const windowAsked = x.windowFirst && seeded ? new Promise<void>((r) => ((windowHas = r), setTimeout(r, WINDOW_FIRST_MS))) : undefined;
  const detect = (force = false): Promise<ProviderInfo[]> => {
    const gen = ++detectGen;
    forcing ||= force;
    const run = (async () => {
      if (x.shellKnown) await x.shellKnown;
      await windowAsked;
      const found = await Promise.all(
        Object.values(providers).map((p) =>
          // One look per tool a round: a base tool's own and its endpoints' share one start of it (endpoint.ts detectOnce).
          detectOnce(p, env).catch((e): ProviderInfo => ({ id: p.id, label: p.id, available: false, adapter: false, login: "", detail: String(e), models: [], supports: { approvals: false, resume: false, effort: false, plan: false } })),
        ),
      );
      if (gen !== detectGen) return detecting!;
      const forced = forcing;
      forcing = false;
      looked = true;
      detected = found.map((d) => {
        const had = listed[d.id];
        if (had && d.modelsFrom !== "cli" && had.version === d.version) {
          const hasEffort = had.models.some((m) => Boolean(m.efforts?.length));
          return { ...d, models: had.models, modelsFrom: "cli", modelsAt: had.at, supports: { ...d.supports, effort: d.supports.effort || hasEffort } };
        }
        return d;
      });
      publish();
      for (const d of detected) void askModels(d.id, forced);
      // Its opencode is needed for the ask, and a server's endpoints come from the person's Mac with their levels on them.
      if (!x.server && detected.some((d) => d.id === "opencode" && d.available)) void lookLevels(forced).catch((e) => console.error("[levels]", e instanceof Error ? e.message : e));
      return detected;
    })();
    detecting = run;
    return run;
  };
  // Publish live ACP slash-command updates so Composer's `/` menu refreshes immediately.
  // The list kept for agent.commands (commandsCache) takes the new one first: the app asks again on the event, and the
  // kept list from before would otherwise come back for up to five minutes.
  onAcpCommands((provider, cwd, commands) => {
    const key = `${provider}|${cwd}`;
    commandsCache.set(key, { at: Date.now(), commands, skills: commandsCache.get(key)?.skills ?? [] });
    store.emit({ type: "commands", provider, commands });
  });
  // When an ACP session switches to a non-default model and reports thought_level options, cache them in models.json so the picker knows that model's effort levels.
  // A tool whose levels were found the same for every model (toolLevels) that now lists others for one of them was a guess
  // for the rest after all: that model keeps what it said, and the others' copies go until a session on each says (the next
  // listing, after the tool updates, asks again).
  onAcpEfforts((providerId, modelId, efforts) => {
    const cur = detected.find((d) => d.id === providerId);
    if (!cur || !efforts.length) return;
    const same = (a: ModelInfo["efforts"], b: ModelInfo["efforts"]) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
    const wide = toolLevels(cur.models);
    const broken = wide !== undefined && !same(wide, efforts);
    let changed = !cur.supports.effort;
    const models = cur.models.map((m) => {
      if (m.id !== modelId) {
        if (!broken || !same(m.efforts, wide)) return m;
        changed = true;
        return { ...m, efforts: undefined };
      }
      if (same(m.efforts, efforts)) return m;
      changed = true;
      return { ...m, efforts };
    });
    if (!changed) return;
    listed = { ...listed, [providerId]: { version: cur.version, at: Date.now(), models, way: listed[providerId]?.way } };
    try {
      writeFileSync(modelsFile, JSON.stringify(listed));
    } catch {
      // models cache write is best-effort
    }
    detected = detected.map((d) => (d.id === providerId ? { ...d, models, supports: { ...d.supports, effort: true } } : d));
    publish();
  });
  // OpenCode's server says when its models change (a sign-in, a provider or plugin added): its list is asked again then, so
  // the picker has a model's levels while the app runs.
  onOpenCodeModels(() => void askModels("opencode", true, true));
  // On a server, OpenCode was fetched for what the person's Mac lets its bots use, or said which of Go's models it has: looked at again, and
  // its list asked for once an ask that may be under way is over, as that one may have begun before the change.
  const lookGo = async (go: boolean) => {
    await detect();
    for (let i = 0; go && asking.has("opencode") && i < 600; i++) await new Promise((r) => setTimeout(r, 200));
    if (go) await askModels("opencode", true);
  };
  if (x.server?.apis) {
    x.server.apis.listed = () => detected.find((d) => d.id === "opencode")?.models;
    x.server.apis.look = (go) => void lookGo(go).catch((e) => console.error("[models]", e instanceof Error ? e.message : e));
  }
  // Each tool's plan windows, asked of the tool: once its tools are found, again after a turn on
  // it (fifteen seconds apart at most: Claude Code's answer starts it), and when you press Look
  // again. A minute's answer is reused otherwise. The app is sent them as they come.
  const limits = new Map<ProviderId, ToolLimits>();
  const askingLimits = new Map<ProviderId, Promise<void>>();
  const limited = () => detected.filter((d) => d.available && d.adapter && providers[d.id]?.limits).map((d) => d.id);
  const askLimits = (id: ProviderId, fresh = false): Promise<void> => {
    const d = detected.find((x) => x.id === id);
    const had = limits.get(id);
    if (!d?.available || !d.adapter || !providers[id]?.limits) {
      if (limits.delete(id)) store.emit({ type: "limits", tools: [...limits.values()] });
      return Promise.resolve();
    }
    if (had && Date.now() - had.at < (fresh ? 15_000 : 60_000)) return Promise.resolve();
    const going = askingLimits.get(id);
    if (going) return going;
    // An answer read with the Go key after the person took their consent back (or without it after they gave it) is
    // dropped and the tool asked again, so the Go windows never outlive the consent they were read under.
    const withKey = store.settings.readGoKey === true;
    const moved = () => (READS_GO_KEY as readonly ProviderId[]).includes(id) && (store.settings.readGoKey === true) !== withKey;
    const ask = (async () => {
      try {
        const r = await providers[id].limits!(env, join(store.home, "probe"), { readGoKey: withKey });
        if (moved()) return;
        // A tool with nothing to say this time (Claude Code before it has fetched them) keeps the windows its turns reported.
        const kept = r && !r.windows.length && had?.windows.length && had.plan === r.plan ? { windows: had.windows, detail: undefined } : {};
        if (r) limits.set(id, { provider: id, label: d.label, at: Date.now(), ...r, ...kept });
        else limits.delete(id);
      } catch (e) {
        if (moved()) return;
        // A tool that didn't answer this time keeps what it said last; one that never did says why.
        if (had?.windows.length) limits.set(id, { ...had, at: Date.now() - 45_000 });
        else limits.set(id, { provider: id, label: d.label, at: Date.now(), windows: [], detail: e instanceof Error ? e.message : String(e) });
      }
      store.emit({ type: "limits", tools: [...limits.values()] });
    })().finally(() => {
      askingLimits.delete(id);
      if (moved()) return askLimits(id, true);
    });
    askingLimits.set(id, ask);
    return ask;
  };
  store.onUsage = (r) => void askLimits(r.provider, true);
  // A bot's wakes read its tool's plan windows before a run, paced on their side (bot-wakes.ts read).
  if (x.bots) x.bots.pause.tellServer = (id, on) => (x.servers?.rpcVia ? x.servers.rpcVia(id, "bots.pauseAll", { on }, 10_000) : Promise.reject(new Error("no servers")));
  if (x.bots) x.bots.wakes.readPlan = (id) => askLimits(id as ProviderId).then(() => limits.get(id as ProviderId));
  // Agreeing to (or taking back) reading OpenCode's and Hermes's Go key asks them again at once, past the minute's answer.
  let readGoKey = store.settings.readGoKey === true;
  store.on((e) => {
    if (e.type !== "settings" || (store.settings.readGoKey === true) === readGoKey) return;
    readGoKey = store.settings.readGoKey === true;
    for (const id of READS_GO_KEY) if (limits.delete(id) || readGoKey) void askLimits(id, true);
    store.emit({ type: "limits", tools: [...limits.values()] });
  });
  const ORDER = { session: 0, weekly: 1, monthly: 2 };
  store.onWindow = (id, w) => {
    const had = limits.get(id);
    const windows = [...(had?.windows ?? []).filter((x) => x.label !== w.label), w].sort((a, b) => (ORDER[a.kind!] ?? 3) - (ORDER[b.kind!] ?? 3));
    limits.set(id, { provider: id, label: detected.find((x) => x.id === id)?.label ?? id, ...had, windows, detail: undefined, at: Date.now() });
    store.emit({ type: "limits", tools: [...limits.values()] });
  };
  const ready = detect();
  void ready.then(() => limited().forEach((id) => void askLimits(id)));
  // Sessions that name an agent deleted before this was handled carry on with the model it ran on.
  void ready.then(() => store.repairAgents(new Map(), store.standIn));
  // Liner Code's releases and the tools' own updaters; a tool that was updated is found again.
  // Before a turn in Fast, where a sign-in may have changed: after the look that may be under way, which may have asked before it did.
  runtime.lookAgain = () => (detecting ?? Promise.resolve([])).then(() => detect(), () => detect());
  const updates = new Updater(store, env, runtime, () => void detect(), { away: Boolean(x.server), cli: x.ownCli });
  const keyList = () => [...runtime.keys.keys()];
  // Settings › Source control & issues, and the Pull requests and Issues lists (one Worklists, shared with Liner's MCP server).
  const scm = new SourceControl({ env, keys: runtime.keys });
  // A request to Linear carries its key: when it last went is noted for its row in Vault.
  const lists = useWorklists({ env, keys: runtime.keys, instabox: () => Boolean(x.instabox?.state().account), fetch: (to, init) => (String(to).startsWith(`https://${LINEAR_HOST}/`) && x.vault?.keyUses.given("scm.linear"), fetch(to, init)) });
  // A side chat works in its session's own folder, so letting it go never touches the worktree.
  const dropSide = (id: string) => {
    store.thread(id);
    runtime.closeThread(id);
    store.removeThread(id);
    store.emit({ type: "thread.removed", id });
  };

  // A new worktree has none of the checkout's installed packages; the project's setup command
  // runs there before the first turn, and says how it went on the timeline.
  const setups = new Map<string, Promise<void>>();
  /** How many times each session was stopped, so a message waiting to start can tell. */
  const stops = new Map<string, number>();
  /**
    Work in flight in a session: a turn, or its new worktree still being set up (up to 15 minutes),
    which a rewind, an undo, a commit or a branch switch mustn't pull files out from under: a run still being prepared counts as active.
  */
  const working = (id: string) => runtime.isRunning(id) || setups.has(id);
  /** The same for who else is in a folder: a session that only compacts beside its chat touches no file, and is no reason to hold another one there. */
  const inFolder = (id: string) => runtime.inFolder(id) || setups.has(id);
  const SETTING_UP = "Its new worktree is still being set up. Wait for that to finish.";
  /** The session looks at rest while it is compacted beside its chat, so "stop the session" would say nothing to the person. */
  const COMPACTING = "Its conversation is being compacted. Wait for that to finish, or stop it over the message box.";
  /** Refused while the session works: its worktree still being set up says so, anything else in the caller's words (`why`). */
  const idleOr = (id: string, why: string) => {
    if (working(id)) throw new Error(setups.has(id) ? SETTING_UP : runtime.compacting(id) ? COMPACTING : why);
  };
  /** The branch a session is on: its worktree's, else what its folder has checked out (undefined when detached or no repository). */
  const branchFor = async (threadId: string) => store.thread(threadId).worktree?.branch ?? (await branchOf(cwdOf(threadId)));
  /** The remote a branch goes to: origin, else the first there is; null with none. */
  const remoteOf = async (cwd: string) => {
    const remotes = (await git(cwd, ["remote"])).stdout.split("\n").map((r) => r.trim()).filter(Boolean);
    return remotes.includes("origin") ? "origin" : (remotes[0] ?? null);
  };
  const prCache = new Map<string, { at: number; items: { number: number; title: string; branch: string; url: string }[] }>();
  const asksOf = (threadId: string) => store.timeline(threadId).flatMap((x) => (x.kind === "user" && !x.text.startsWith("/") ? [x.text] : x.kind === "proposal" && x.state === "approved" ? [`(approved plan) ${x.title}`] : [])).slice(-6);
  // One rule with the swarm's writers (worktrees.ts worktreeRootOf), so a team's worktrees go where a session's do.
  const worktreeRoot = () => worktreeRootOf(store.settings, store.home);
  const setUp = async (threadId: string, cwd: string, command: string) => {
    const note = (text: string) => store.putItem(threadId, { kind: "notice", id: uid("it"), turn: 0, at: Date.now(), text });
    const t0 = Date.now();
    note(`Setting up the worktree: ${command}`);
    try {
      const hookEnv = { ...env, LINER_WORKTREE_PORT_OFFSET: String(portOffsetFor(threadId)), LINER_THREAD_ID: threadId };
      const sh = shellOf(command, hookEnv, true);
      const r = await run(sh.cmd, sh.args, { cwd, env: hookEnv, timeout: 15 * 60_000, verbatim: sh.verbatim });
      const secs = Math.round((Date.now() - t0) / 1000);
      note(r.code === 0 ? `Set up in ${secs}s.` : `The setup command failed (${r.code}) after ${secs}s: ${(r.stderr || r.stdout).trim().split("\n").slice(-2).join(" ").slice(0, 300)}. The session carries on without it.`);
    } catch (e) {
      note(`The setup command didn't run: ${e instanceof Error ? e.message : String(e)}. The session carries on without it.`);
    } finally {
      setups.delete(threadId);
    }
  };
  /** What sets up a new worktree: the project's setup command, then its scripts marked to run there. */
  const setupSteps = (projectId: string) => {
    const p = store.project(projectId);
    return [p.setup, ...(p.scripts ?? []).filter((x) => x.onWorktree).map((x) => x.command)].filter((x): x is string => Boolean(x));
  };
  /** A folder by its real path: /var is /private/var on a Mac, and git says the latter. */
  const realOf = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return resolve(p);
    }
  };
  /** Liner Code made this worktree, not you: marked since it could say, before that a session's folder under the worktree root. */
  const madeHere = (w: NonNullable<Thread["worktree"]>) => {
    if (w.made !== undefined) return w.made;
    const root = w.root ?? w.path;
    return realOf(dirname(root)) === realOf(worktreeRoot()) && /^th_/.test(basename(root));
  };
  /**
    Whether a folder is, or is in, a worktree Liner Code made: one a session here says so of, or one named as it names them (th_…,
    swarm-…) where it makes them. The folder they go in isn't Liner Code's own: it may be the one all of the person's code is in.
  */
  const inMade = () => {
    const root = onDisk(worktreeRoot());
    const known = new Set(store.threads.flatMap((t) => (t.worktree && madeHere(t.worktree) ? [onDisk(t.worktree.root ?? t.worktree.path)] : [])));
    return (path: string) => {
      for (let at = path; dirname(at) !== at; at = dirname(at)) {
        if (known.has(at)) return true;
        const up = dirname(at);
        if (/^(th_|swarm-)/.test(basename(at)) && (up === root || basename(up) === ".worktrees") && lstatSync(join(at, ".git"), { throwIfNoEntry: false })?.isFile()) return true;
      }
      return false;
    };
  };
  // Settings › Maintenance: the clean-up by your rules, What's running and this week's failures (main.ts starts its hour).
  const maintenance = new Maintenance({ store, working, worktreeRoot, madeHere, elsewhere: (id) => Boolean(x.computers?.ofProject(id)), look: () => ({ titleOf: (id) => store.threads.find((t) => t.id === id)?.title }) });
  /**
    A session's worktree, put back on its branch when it's gone (a clean-up took it, or it was
    deleted by hand) and the session is opened again or sent a message. Only one Liner Code made;
    one you picked is yours.
  */
  const restoring = new Map<string, Promise<void>>();
  const ensureWorktree = (threadId: string): Promise<void> => {
    const t = store.thread(threadId);
    const w = t.worktree;
    const root = w ? (w.root ?? w.path) : "";
    if (!w || existsSync(root) || !madeHere(w)) return Promise.resolve();
    const busy = restoring.get(root);
    if (busy) return busy;
    const note = (text: string) => store.putItem(threadId, { kind: "notice", id: uid("it"), turn: t.turns, at: Date.now(), text });
    const back = (async () => {
      await recreateWorktree(store.project(t.projectId).path, root, w.branch, t.access === "full" ? "full" : undefined);
      note(`This session's worktree was gone, so it's back at ${root}, on ${w.branch}.`);
      const as = await unfiltered(root, t.access === "full");
      if (as) note(as);
      // Made from another session's work: nothing of the project runs in it by itself, now as when it was made.
      if (w.asIs) return;
      const sub = await submodules(root, t.access === "full" ? "full" : undefined);
      if (sub) note(`Its submodules didn't check out (${sub}), so their folders are empty.`);
      const steps = setupSteps(t.projectId);
      if (steps.length) await setUp(threadId, w.path, steps.join(" && "));
    })().finally(() => restoring.delete(root));
    restoring.set(root, back);
    return back;
  };
  runtime.worktreeBack = ensureWorktree;
  // A session whose worktree is being set up or put back isn't idle: its tool isn't closed for idleness meanwhile (runtime.ts idleNow).
  runtime.settingUp = (id) => {
    const w = store.threads.find((x) => x.id === id)?.worktree;
    return setups.has(id) || Boolean(w && restoring.has(w.root ?? w.path));
  };
  /** A session that will work in another folder from its next turn (moved to another project, or its project's folder found somewhere else): a tool keeps its sessions by the folder they ran in. */
  const startAfresh = (threadId: string) => runtime.startAfresh(threadId);

  /*
    A model an app asks (access.ai): the one you picked for it in the window (settings.addonModels),
    as just a model (runtime.plain). Two answers at a time per app, AI_DAILY a day, three minutes
    each; the window stops one whose frame closed (panel.cancel), by the `call` it gave, streamed or not.
  */
  const aiAsking = new Map<string, AbortController>();
  /*
    The commit message and PR draft being written, one per session and kind: the card that closes stops its own
    (writer.cancel), and a new ask for the same stops the one before it. A stopped one fails with WRITER_CANCELLED, writes
    nothing into the session, and its tokens are still logged (runtime.quiet logs them however it ends).
  */
  const writing = new Map<string, AbortController>();
  const written = async <T>(threadId: string, kind: "message" | "draft", work: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const key = `${threadId}:${kind}`;
    writing.get(key)?.abort();
    const ctl = new AbortController();
    writing.set(key, ctl);
    try {
      return await work(ctl.signal);
    } catch (e) {
      if (ctl.signal.aborted) throw new CodedError("WRITER_CANCELLED", WRITER_CANCELLED);
      throw e;
    } finally {
      if (writing.get(key) === ctl) writing.delete(key);
    }
  };
  const titles = new Titles({ store, runtime, cwd: (id) => cwdOf(id), hide: (text) => x.vault?.hide(text) ?? text });
  const aiBusy = new Map<string, number>();
  const aiToday = new Map<string, number>();
  const AI_DAILY = 300;
  const aiFor = (addon: string, name: string): NonNullable<PanelEnv["ai"]> => {
    const picked = () => store.settings.addonModels?.[addon];
    return {
      model: () => (picked() ? { name: runtime.labelOf(picked()!) } : null),
      pick: () => {
        throw new Error("The window opens the model picker: liner.ai.pick() only works in Liner Code's window.");
      },
      ask: async ({ prompt, system, call, stream, onText }) => {
        const ref = picked();
        if (!ref) throw new Error(`No model is allowed for ${name} yet: the person picks one when it first asks.`);
        if ((aiBusy.get(addon) ?? 0) >= 2) throw new Error(`${name} is already waiting on two answers: ask one at a time.`);
        const day = `${addon}:${new Date().toDateString()}`;
        if ((aiToday.get(day) ?? 0) >= AI_DAILY) throw new Error(`${name} has asked a model ${AI_DAILY} times today, the most an app may in a day.`);
        // Only today's counts are kept: yesterday's can't refuse anything any more.
        for (const k of aiToday.keys()) if (!k.endsWith(`:${new Date().toDateString()}`)) aiToday.delete(k);
        aiToday.set(day, (aiToday.get(day) ?? 0) + 1);
        aiBusy.set(addon, (aiBusy.get(addon) ?? 0) + 1);
        const ctl = new AbortController();
        const key = call ?? uid("ai");
        aiAsking.set(key, ctl);
        const timer = setTimeout(() => ctl.abort(), 180_000);
        try {
          const text = await runtime.plain(ref, { prompt, system, signal: ctl.signal, as: `addon:${addon}`, onText: onText ?? (call && stream ? (t) => store.emit({ type: "panel.ai", call, text: t }) : undefined) });
          return { text, model: runtime.labelOf(ref) };
        } catch (e) {
          if (ctl.signal.aborted) throw new Error("The model took too long, or the app closed, so it was stopped.");
          throw e;
        } finally {
          clearTimeout(timer);
          aiAsking.delete(key);
          aiBusy.set(addon, (aiBusy.get(addon) ?? 1) - 1);
        }
      },
    };
  };

  /**
    Marks each project whose folder is gone (moved, renamed, deleted) as `missing`, and clears it once the folder is back: one
    existsSync a project, looked at as the app connects (snapshot) and as a session starts in one. Settings › Projects and the
    sidebar offer Find it… for a missing one (project.relocate).
  */
  const lookFolders = (ps: Project[] = store.projects) => {
    for (const p of ps) {
      // The Sample project's stand-in name and anything else not a path on this disk is left as it is.
      if (!p.path.startsWith(sep) && !/^[a-z]:[\\/]/i.test(p.path)) continue;
      const gone = !existsSync(p.path);
      if (gone === Boolean(p.missing)) continue;
      const { missing: _m, ...rest } = p;
      store.putProject(gone ? { ...rest, missing: true } : rest);
    }
  };
  const snapshot = (): Snapshot => (lookFolders(), { version: updates.state.app.current, seq: store.seq, keys: keyList(), home: store.home, platform: process.platform, projects: store.projects, threads: x.server ? store.threads.filter((t) => !t.guest) : store.threads, agents: store.agents, providers: shown(), settings: store.settings, groups: store.groups, ...(x.server ? { server: { name: x.server.name, zone: x.server.zone } } : {}), routines: x.routines.routines, runs: x.routines.recent, updates: updates.state, limits: [...limits.values()], addons: runtime.addons?.list() ?? [], addonsOff: runtime.addons?.off ?? false, bots: store.bots, botTasks: tasksShown(store.botTasks), botFolders: store.botFolders, botGroups: store.botGroups, botAsks: store.botAsks, botRoutines: store.botRoutines, botWaits: waitsShown(store.botWaits), wakeRuns: store.wakeRuns, botPlans: plansShown(store.botPlans), botTalks: store.botTalks, ...(x.bots?.pause.state ? { botsPause: x.bots.pause.state } : {}), botHolds: x.bots?.holds.list() ?? [], ...(x.bots?.apps ? { apps: x.bots.apps.status(), desks: x.bots.desks.status() } : {}), ...(x.trips ? { trips: [...store.trips], ...(x.trips.strays().length ? { tripStrays: x.trips.strays() } : {}), ...(x.trips.on ? { tripsOn: true as const } : {}) } : {}) });

  // Each change to your add-ons reaches the app; the sessions get theirs from the runtime (relink), and a
  // ported DeepSeek Harness plugin whose add-on went off, or to another version, has its program stopped.
  if (runtime.addons)
    runtime.addons.onChange = (addons) => {
      store.emit({ type: "addons", addons, off: runtime.addons?.off ?? false });
      x.dsh?.changed();
    };
  // A ported plugin's program asks its model as an app does, and hears when you pick another.
  if (x.dsh) {
    x.dsh.ask = (addon, name, o) => aiFor(addon, name).ask(o);
    x.dsh.cancel = (call) => aiAsking.get(call)?.abort();
    x.dsh.modelOf = (addon) => aiFor(addon, addon).model()?.name ?? null;
    let picks = JSON.stringify(store.settings.addonModels ?? {});
    store.on((e) => {
      if (e.type !== "settings") return;
      const now = JSON.stringify(store.settings.addonModels ?? {});
      if (now !== picks) (picks = now), x.dsh?.models();
    });
  }
  const addons = () => {
    if (!runtime.addons) throw new Error("Add-ons aren't available here.");
    return runtime.addons;
  };

  /**
    Mentioned files and attachments, said in words the agent can act on. Attachments are saved and
    go with the message as files: the runtime names them in what the agent is sent, and images and
    PDFs reach the model as they are where its tool takes them; your message shows them as files.
  */
  const withContext = (t: Thread, text: string, files: { name: string; data: string }[] = []) => {
    const project = store.project(t.projectId);
    const cwd = t.worktree?.path ?? project.path;
    const mentioned = [...text.matchAll(/(?:^|\s)@([\w./-]+)/g)].map((m) => m[1]).filter((p) => existsSync(join(cwd, p)));
    let saved: string[] = [];
    if (files.length) {
      const dir = join(store.home, "attachments", t.id);
      mkdirSync(dir, { recursive: true });
      const stamp = Date.now().toString(36);
      saved = files.map((f, i) => {
        const path = join(dir, `${stamp}${i ? `-${i}` : ""}-${basename(f.name)}`);
        writeFileSync(path, Buffer.from(f.data, "base64"));
        return path;
      });
    }
    // A folder is named as one, so it isn't opened as a file.
    const dirs = mentioned.some((p) => p.endsWith("/"));
    return { text: mentioned.length ? `${text}\n\n${dirs ? "Files and folders" : "Files"} I pointed at: ${[...new Set(mentioned)].join(", ")}` : text, files: saved.length ? saved : undefined };
  };

  /** A message that couldn't start isn't lost: it waits in the queue, and the timeline says why. */
  const keepMessage = (id: string, text: string, files: { name: string; data: string }[] | undefined, anchor: QueuedMessage["anchor"], why: string, shown?: QueuedMessage["shown"], once?: OnceRun, reply?: QueuedMessage["reply"]) => {
    const t = store.threads.find((x) => x.id === id);
    if (!t) return;
    let saved: string[] | undefined;
    let lost = false;
    try {
      saved = withContext(t, "", files).files;
    } catch {
      lost = Boolean(files?.length);
    }
    runtime.keepQueued(id, text, saved, anchor, shown, once, reply);
    store.putItem(id, { kind: "notice", id: uid("it"), turn: t.turns, at: Date.now(), text: `${why} Your message is in the queue.${lost ? " Its files couldn't be kept, so add them again." : ""}` });
  };

  /** The project whose folder this is, under any spelling; `here`: the folder as the disk has it. */
  const projectAt = (abs: string, here = onDisk(abs)) => store.projects.find((p) => p.path === abs || onDisk(p.path) === here);
  /** One kept only for sessions opened from Imported is yours once you ask for its folder yourself. */
  const asked = (p: Project) => {
    if (!p.imported) return p;
    const { imported: _i, ...rest } = p;
    return store.putProject(rest);
  };
  /** `quiet`: made for a session opened from Imported, so it is in no list yet (Project.imported). */
  const addProject = async (abs: string, name?: string, agent?: string, quiet = false) => {
    if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new Error("That folder doesn't exist.");
    // The same folder under another spelling (~/Code/app for ~/code/app, or through a link) is the project you have.
    let here = onDisk(abs);
    let have = projectAt(abs, here);
    // A git worktree is the folder it came from: the project is that one, and a session picks the worktree to work in.
    const main = have ? undefined : await folderAt(here);
    if (main?.tree) {
      abs = here = main.path;
      have = projectAt(abs, here);
    }
    if (have) return quiet ? have : asked(have);
    // Kept in the disk's own case (~/code/App, typed as ~/code/app), the folder the tools themselves name their sessions by; a link is kept as you gave it.
    const path = here !== abs && here.toLowerCase() === abs.toLowerCase() ? here : abs;
    const isGit = await isRepo(path);
    const info = isGit ? await repoInfo(path) : {};
    // Asked for twice at once (two sessions of a new folder opened from Imported), the other one made it while git was read: one folder is one project.
    const made = projectAt(abs, here);
    if (made) return quiet ? made : asked(made);
    return store.putProject({ id: uid("pr"), name: name ?? basename(path), path, agent, git: isGit, ...info, createdAt: Date.now(), ...(quiet ? { imported: true as const } : {}) });
  };

  /**
    The repositories in the usual places on this Mac (findRepos), each as the folder it is: a worktree is the one it came from, and
    Liner Code's own folders are never listed.
  */
  const reposHere = async (roots?: string[]) => {
    const home = homedir();
    const found = await findRepos((roots?.length ? roots : ROOTS.map((r) => join(home, r))).map((r) => r.replace(/^~(?=\/|$)/, home)));
    const own = linerFolders(store.home, env).map(onDisk);
    const made = inMade();
    const folders = await Promise.all(found.filter((p) => !made(p)).map(async (p) => (await folderAt(p))?.path ?? p));
    return [...new Set(folders)].filter((p) => !made(p) && !own.some((o) => inside(p, o)));
  };

  /** A folder that's a Git repository with one commit of these files, made once. */
  const seedRepo = async (dir: string, files: Record<string, string>, message: string) => {
    if (existsSync(join(dir, ".git"))) return;
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    const who = { ...env, GIT_AUTHOR_NAME: "Liner Code", GIT_AUTHOR_EMAIL: "scratch@liner.local", GIT_COMMITTER_NAME: "Liner Code", GIT_COMMITTER_EMAIL: "scratch@liner.local" };
    await run("git", ["init", "-q", "-b", "main"], { cwd: dir, env: who });
    await run("git", ["add", "-A"], { cwd: dir, env: who });
    await run("git", ["commit", "-q", "-m", message], { cwd: dir, env: who });
  };

  const backgrounds = new Backgrounds(store.home);
  const voice = new Voice(store.home, env.LINER_VOICE_FROM ? { from: env.LINER_VOICE_FROM } : {});
  // Check my tools (Settings › Agent tools): its results stay in memory, with the time each ran (doctor.ts).
  const doctor = new Doctor({ store, runtime, env, look: () => detect(), mcp: x.tools });
  /** Liner Code Cli came or went: its last check, and those of the endpoints that run on it, said otherwise, which Settings would go on showing. */
  const cliChanged = () => Promise.all([LINER_CLI_PROVIDER, ...runtime.providerInfo.flatMap((p) => (p.endpoint !== undefined ? [p.id] : []))].map((id) => doctor.changed(id).catch(() => {})));

  /** A design on its own's design file, for a session made there without one named: the one named like its folder, else the first. */
  const designOf = (p: { kind?: Project["kind"]; path: string }) => {
    if (p.kind !== "design") return undefined;
    try {
      const dir = join(p.path, ".liner", "designs");
      const own = basename(p.path);
      const all = readdirSync(dir).filter((n) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(n) && lstatSync(join(dir, n)).isDirectory()).sort();
      const file = all.includes(own) ? own : all[0];
      return file ? { file } : undefined;
    } catch {
      return undefined;
    }
  };

  /** What starting a design (design-start.ts) needs of the engine. */
  const startHost: start.StartHost = {
    store,
    ctx: () => design(),
    env,
    busy: (id) => working(id),
    closeThread: (id) => void runtime.closeThread(id).catch(() => {}),
    release: (id) => leftBehind(id),
    addProject: (abs) => addProject(abs),
    removeProject: async (id) => handlers["project.remove"]({ id }),
    addons: runtime.addons,
    routines: {
      get routines() {
        return x.routines.routines;
      },
      put: (r) => x.routines.put(r as Parameters<Routines["put"]>[0]),
    },
  };
  // The Library (library.ts): what agents made, kept up from the store's events and the folders' servers. What it sends and
  // starts goes through the handlers as the app's calls do (own, below), so a mirror's, a queue's and a worktree's rules hold.
  const library = x.library === false ? undefined : new Library({
    store,
    cwdOf: (id) => cwdOf(id),
    // Looked at without writing: a design.json someone removed must not come back because the Library looked.
    designs: x.design ? (only) => start.allDesigns(startHost, true, only) : undefined,
    launcher: x.launch,
    serve: (root) => x.proxies.files(root),
    send: (id, text, shown, files) => Promise.resolve(own["thread.send"]({ id, text, shown, ...(files ? { files } : {}) })),
    create: (projectId, title) => Promise.resolve(own["thread.create"]({ projectId, title, worktree: Boolean(store.settings.worktrees && store.project(projectId).git) })) as Promise<Thread>,
    // This computer's own turns only: another computer's mirror working there reads nothing here.
    quiet: () => !store.threads.some((t) => t.status === "running" && !t.remote),
  });
  // ⌘K's search over every session, bot's chat and project: it holds nothing until the first search.
  const search = new Search(store);
  /** Runs a call that makes, names, moves or removes a design, then has the Library look again: these calls send no news of their own. */
  const shelf = () => {
    if (!library) throw new Error("The Library isn't available here.");
    return library;
  };
  const thenLibrary = async <T>(run: () => T | Promise<T>): Promise<T> => {
    const r = await run();
    library?.designsMoved();
    return r;
  };
  // Moves a crash cut short are put right, and their staging folders cleared, as the engine starts (design-start.ts).
  try {
    start.recoverAttaches(startHost);
  } catch (e) {
    console.error("[design.attach] recovery", e);
  }

  /**
    A session going for good, held from start to end: what's sent to it meanwhile starts nothing and
    goes with it. `quiet`: a fork that never was, with nothing to say about the worktree it shared.
  */
  const dropThread = async (id: string, quiet = false, still?: () => boolean) => {
    store.thread(id);
    if (still && !still()) return null;
    // A bot's work going this way is gone, not ended as stopped while it winds down (bots.ts dropping).
    x.bots?.dropping(id);
    try {
      return await runtime.exclusive(id, () => letGo(id, quiet, still));
    } finally {
      x.bots?.dropped(id);
    }
  };
  /**
    All it kept goes: its turn stopped and wound down, its snapshots, its worktree when nothing in it
    would be lost, its log, its design versions and its attachments. A fork holds its own copies of
    those (thread.create), so it loses nothing. Returns why a worktree stayed. `still`: whether it is to go after all, asked again once
    everything waited for is done, right before anything of it goes: a message that came meanwhile keeps it, and goes as this ends.
  */
  const letGo = async (id: string, quiet: boolean, still?: () => boolean) => {
    const t = store.thread(id);
    if (still) {
      runtime.closeThread(id);
      await runtime.idle(id, 10_000, 1);
      if (!store.threads.some((o) => o.id === id) || !still()) return null;
      // Nothing of it but its words is Liner Code's: no snapshots, no worktree of ours. So nothing more is waited for.
      leftBehind(id);
      for (const s of store.threads.filter((o) => o.sideOf === id)) dropSide(s.id);
      stops.delete(id);
      store.removeThread(id);
      for (const dir of ["designs", "attachments"]) rmSync(join(store.home, dir, id), { recursive: true, force: true });
      store.emit({ type: "thread.removed", id });
      return null;
    }
    leftBehind(id);
    for (const s of store.threads.filter((x) => x.sideOf === id)) dropSide(s.id);
    runtime.closeThread(id);
    // A turn that was running winds down first: its last snapshot and items land before they're forgotten,
    // and its tool is out of the worktree before that goes: the delete cancels the run as part of it.
    await runtime.idle(id, 10_000, 1);
    // A worktree still being set up finishes first, so it isn't taken out from under its setup command.
    await setups.get(id)?.catch(() => {});
    const project = store.project(t.projectId);
    await forget(project.path, id).catch(() => {});
    // Its worktree goes too, never forced: it stays while another session works there or it holds
    // changes, and one Liner Code didn't make is yours.
    let kept: string | null = null;
    const root = t.worktree ? (t.worktree.root ?? t.worktree.path) : "";
    if (t.worktree) {
      const others = store.threads.filter((o) => o.id !== id && o.sideOf !== id && o.worktree && (o.worktree.root ?? o.worktree.path) === root);
      if (others.length) kept = others.length === 1 ? `"${others[0].title}" works there too` : `${others.length} other sessions work there`;
      else if (madeHere(t.worktree)) kept = await removeWorktree(project.path, root).catch((e) => String(e?.message ?? e));
    }
    stops.delete(id);
    store.removeThread(id);
    // A fork made before forks kept copies of their own still reads its attachments from here: those stay.
    const sent = join(store.home, "attachments", id);
    const lent = store.threads.some((o) => o.forkOf && !o.sideOf && store.peek(o.id, ["user"]).some((x) => x.kind === "user" && x.files?.some((f) => f.startsWith(`${sent}${sep}`))));
    for (const dir of lent ? ["designs"] : ["designs", "attachments"]) rmSync(join(store.home, dir, id), { recursive: true, force: true });
    store.emit({ type: "thread.removed", id });
    if (kept && !quiet) store.emit({ type: "notify", threadId: id, kind: "done", title: "Kept its worktree", body: `${root} stays: ${kept}. Its branch ${t.worktree!.branch} stays too.` });
    return kept;
  };

  /** A session's mode by a name there is: Standard, Workshop, or one of your named agents. */
  const modeKnown = (mode?: string) => mode === undefined || mode === "standard" || mode === "creator" || (mode.startsWith("agent:") && store.agents.some((a) => `agent:${a.id}` === mode));
  /** Fast for a session that several are started with at once, by the rule the switch shows by: turned on for one tool, it is never another's, whose own may be billed. */
  const fastFor = (fast: string | undefined, on: { provider: string; model: string }): { fast?: string } =>
    runsFast({ fast, provider: on.provider, model: runtime.providerInfo.find((p) => p.id === on.provider)?.models.find((x) => x.id === on.model), told: store.settings.fastTold }) ? { fast } : {};

  /**
    The thread thread.create makes from what it's asked, saved nowhere: thread.create saves it, and thread.warmNew opens a session
    ahead for it as you write on Home, so the two can't drift. `agent` is who it's asked for (else the parent's, else the project's);
    `more`: a fork's parent and whether its last turn is half done, and the worktree made for it.
  */
  const draftThread = (o: Omit<RpcParams<"thread.create">, "id" | "worktree" | "base" | "inWorktree">, tid: string, now: number, more: { parent?: Thread; live?: boolean; tree?: Thread["worktree"] } = {}): Thread => {
    const { projectId, agent, sidekick, swarm, review, title, forkOf, access, effort, effortAlone, fast, model, mode, design: drawn, sidekickEffort } = o;
    const { parent, live = false, tree } = more;
    // A fork of a Security session is one too: sealed and Read only as its parent was, never the parent's scan itself.
    const tag = o.security ?? heldTag(parent?.security);
    const project = store.project(projectId);
    const who = agent ?? parent?.agent ?? project.agent;
    // A model, or an agent you have. With none, or one that's gone (a project's, an outside agent's guess), it starts as Settings say a new session starts (startOf).
    const known = (id?: string): id is string => Boolean(id && (id.startsWith("@") || store.agents.some((a) => a.id === id)));
    const start = known(who) ? undefined : defaultStart();
    const writer = start ? start.agent : who!;
    const tuning = tuningOf(o.tuning) ?? parent?.tuning;
    // A fork keeps the level of its parent's sidekick only with that very sidekick: the level was picked for that model.
    const helper = (sidekick ?? parent?.sidekick ?? start?.sidekick)?.replace(/^@/, "");
    const sideLevel = helper ? (sideEffortOf(sidekickEffort) ?? (helper === parent?.sidekick ? parent.sidekickEffort : undefined)) : undefined;
    const t: Thread = {
      id: tid,
      projectId,
      title: title ?? parent?.title ?? "New session",
      // A fork has its parent's name, and whose it is.
      ...(title === undefined && parent?.named ? { named: parent.named } : {}),
      agent: writer,
      // A pair's sidekick, as a model ref; a fork keeps its parent's, and a session started as Settings say gets theirs.
      ...(helper ? { sidekick: helper } : {}),
      ...(swarm?.enabled ? { swarm } : {}),
      // The session's own word on the Reviewer; a fork keeps its parent's.
      ...((review ?? parent?.review) !== undefined ? { review: review ?? parent?.review } : {}),
      status: "idle",
      access: tag?.kind === "scan" || tag?.kind === "ask" ? "read" : (access ?? parent?.access ?? store.settings.defaultAccess),
      // The parent's own, not what one message of it is running on now.
      model: model ?? (parent && ownRun(parent).model),
      effort: effort ?? (parent && ownRun(parent).effort),
      ...((sidekick ?? parent?.sidekick) && (effortAlone ?? parent?.effortAlone) !== undefined ? { effortAlone: effortAlone ?? parent?.effortAlone } : {}),
      // Off unless you turned it on for this one; a fork keeps its parent's, as it keeps its effort.
      ...(fastIn(fast ?? parent?.fast) ? { fast: fastIn(fast ?? parent?.fast) } : {}),
      forkOf,
      forkSession: parent ? (live ? "" : (parent.providerSession ?? "")) : undefined,
      worktree: tree ?? parent?.worktree,
      // A fork keeps its parent's mode, as it keeps its conversation.
      ...((mode && mode !== "standard") || parent?.mode ? { mode: mode && mode !== "standard" ? mode : parent?.mode } : {}),
      ...((drawn ?? parent?.design ?? designOf(project)) ? { design: { file: (drawn ?? parent?.design ?? designOf(project))!.file } } : {}),
      // How its pair works, its own changes; a fork keeps its parent's, as it keeps its sidekick.
      ...(tuning ? { tuning } : {}),
      ...(sideLevel ? { sidekickEffort: sideLevel } : {}),
      // Liner Security's tag, as checked (securityTag); a scan only reads, whatever was asked (and Store.putThread holds it there).
      ...(tag ? { security: tag } : {}),
      // The connections switched off in the parent stay off in a fork, as it starts; from then on its switches are its own, as a
      // session's are (a side chat, which has none, follows its session's instead: runtime.ts connectionsOf).
      ...(parent?.connectionsOff?.length ? { connectionsOff: [...parent.connectionsOff] } : {}),
      turns: parent ? parent.turns - (live ? 1 : 0) : 0,
      usage: emptyUsage(),
      createdAt: now,
      updatedAt: now,
    };
    // A new session that starts as a pair with no effort said ("" is none, as unset is) works at the pair's effort when you set
    // one (Settings.pairEffort), as near as its lead's model has one (resolve, nearestEffort); else at the level the lead's tool
    // marks as that model's default, else none. Never a word nobody picked. A fork keeps its parent's, which the person may have set.
    if (!parent && !t.effort && isPair(t)) {
      const lead = runtime.resolve({ ...t, effort: "" });
      t.effort = store.settings.pairEffort ? runtime.resolve({ ...t, effort: store.settings.pairEffort }).effort : runtime.defaultEffortOf(lead.provider, lead.model);
    }
    return t;
  };

  /** The tools' sessions being brought in now (sessions.import), by "<tool>:<id>". */
  const importing = new Map<string, Promise<Thread>>();
  /** A tool's session brought in: a session of its own on that model, in the project folder where the tool kept it. */
  /** A past session's model as its tool lists it: OpenCode and Hermes name one by its service too, which their record leaves out or spells otherwise, so one not found goes on with the tool's own default. */
  const modelOf = (tool: string, model: string) => {
    if (!model || tool === "claude" || tool === "codex") return model || "default";
    return runtime.providerInfo.find((p) => p.id === tool)?.models.find((m) => m.id === model || m.id.endsWith(`/${model}`) || m.id.endsWith(`:${model}`))?.id ?? "default";
  };
  const bringIn = async (projectId: string, tool: Parameters<typeof streamTranscript>[0], id: string, path: string) => {
    const s = await streamTranscript(tool, id, path, env);
    const t = await handlers["thread.create"]({ projectId, agent: `@${tool}:${modelOf(tool, s.model)}`, title: s.title || "A session brought in" });
    const label = IMPORT_NAMES[tool];
    store.putItem(t.id, { kind: "notice", id: uid("it"), turn: 0, at: s.started || Date.now(), text: `Brought in from ${label}: ${s.turns} ${s.turns === 1 ? "turn" : "turns"}. The next turn carries on ${label}'s own session.` });
    for (const it of s.items) store.putItem(t.id, it);
    return store.patchThread(t.id, { providerSession: `${tool}:${id}`, turns: s.turns, status: "done" });
  };
  /** Every Claude Code and Codex session already brought in here ("claude:<id>"), so neither list offers it again. */
  const broughtIn = () => new Set(store.threads.flatMap((t) => [t.providerSession, ...Object.values(t.sessions ?? {})].filter((s): s is string => Boolean(s))));
  // Imported (contracts/src/imports.ts): the other tools' sessions that wait to be carried on.
  const imported = new Imported({
    store,
    env,
    own: () => ({ roots: linerFolders(store.home, env), made: inMade() }),
    // A worktree that is a project itself, from before a worktree was the folder it came from, stays the one its sessions are in.
    project: async (path, tree) => (path ? ((tree ? [tree.path, tree.root].map((p) => projectAt(p, p)).find((p) => p && isOwnProject(p)) : undefined) ?? addProject(path, undefined, undefined, true)) : handlers["project.scratch"]({})),
    folders: () => new Map(store.projects.filter((p) => !p.kind && !p.missing && !p.id.startsWith("pc_")).map((p) => [onDisk(p.path), p.path])),
    branch: branchOf,
    draft: (o, id, now) => draftThread(o, id, now),
    model: modelOf,
    coming: (ref) => importing.get(ref),
    cold: (id) => runtime.closeAhead(id),
    drop: (id, still) => dropThread(id, true, still),
    dropProject: async (id) => handlers["project.remove"]({ id }),
  });
  // One picture drawn for the dots at a time: each is billed, so a second press while one is on its way (the panel closed and opened again) isn't sent.
  let drawing = false;
  const mcpOf = () => {
    if (!x.mcp) throw new Error("Liner MCP isn't running.");
    return x.mcp;
  };
  const computersOf = () => {
    if (!x.computers) throw new Error("Other computers can't report to this Liner Code.");
    return x.computers;
  };
  const botsOf = () => {
    if (!x.bots) throw new Error("Bots aren't available here.");
    return x.bots;
  };
  /** Group chats, or why not: switched off (contracts, GROUPS_ON), every press answers so. */
  const groupsOf = () => {
    const b = botsOf();
    if (!b.groupsOn) throw new Error(GROUPS_OFF);
    return b.groups;
  };
  const serversOf = () => {
    if (!x.servers) throw new Error("Servers aren't available here.");
    return x.servers;
  };
  const boxesOf = () => {
    if (!x.instabox) throw new Error("Instabox isn't available here.");
    return x.instabox;
  };
  const deskHelpOf = () => {
    if (!x.deskHelp) throw new Error("That is done on your own computer.");
    return x.deskHelp;
  };
  const vpsOf = () => {
    if (!x.vps) throw new Error("A server can't be added from here.");
    return x.vps;
  };
  const alwaysOnOf = () => {
    if (!x.alwaysOn) throw new Error("Always on isn't available here.");
    return x.alwaysOn;
  };
  const phonesOf = () => {
    if (!x.phones) throw new Error("Phones aren't available here.");
    return x.phones;
  };
  const doorOf = () => {
    if (!x.phoneDoor) throw new Error("No phone comes in on this computer.");
    return x.phoneDoor;
  };
  const vaultOf = () => {
    if (!x.vault) throw new Error("Vault isn't available here.");
    return x.vault;
  };
  const serverOf = () => {
    if (!x.server) throw new Error("This engine isn't a server's.");
    return x.server;
  };
  /** Sessions that go on on a server, where this engine has them: the Mac's half, and a server's own. */
  const tripsOf = () => {
    if (!x.trips) throw new Error("Servers aren't available here.");
    return x.trips;
  };
  const guestsOf = () => {
    if (!x.guests) throw new Error("This engine isn't a server's.");
    return x.guests;
  };
  /** The look at a server's tools that server.facts started, while it goes. */
  let looking: Promise<void> | undefined;
  const envsOf = () => {
    if (!x.environments) throw new Error("Environments over SSH aren't set up in this Liner Code.");
    return x.environments;
  };
  const handlers: Handlers = {
    "state.get": async () => {
      // With last launch's list on disk the snapshot answers at once; the look's answer follows as a providers event.
      if (!seeded) await ready;
      return snapshot();
    },
    "providers.refresh": async () => (await detect(true), shown()),
    "acp.registry": async ({ force }) => {
      const r = await readRegistry(store.home, Boolean(force));
      return { agents: listRegistry(r.entries, store.settings.addedAgents ?? [], env), at: r.at, error: r.error };
    },
    "acp.add": async (p) => {
      const have = store.settings.addedAgents ?? [];
      // An id is held for Liner Code's own Liner Code Cli, which would take the place of an agent with it.
      const taken = [...have.map((a) => a.id), ...Object.keys(providers), LINER_CLI_ID];
      let agent: AddedAgent;
      if ("registryId" in p) {
        const entry = (await readRegistry(store.home, false)).entries.find((e) => e.id === p.registryId);
        if (!entry) throw new Error("That agent isn't in the registry any more.");
        agent = await fromRegistry(entry, store.home, taken, env);
      } else {
        const command = splitCommand(p.command);
        if (!command.length) throw new Error("Type the command that starts the agent in ACP mode.");
        if (!which(command[0], env)) throw new Error(`${command[0]} isn't on your PATH.`);
        agent = { id: slugFor(p.label || command[0].split("/").pop() || "agent", taken), label: p.label.trim() || (command[0].split("/").pop() ?? "Agent"), command, from: "local" };
      }
      store.setSettings({ addedAgents: [...have.filter((a) => !(agent.registryId && a.registryId === agent.registryId)), agent] });
      syncProviders(store.settings, runtime.keys, runtime.promo, runtime.stuckKeys);
      await detect(true);
      return agent;
    },
    "acp.remove": async ({ id }) => {
      const settings = store.setSettings({ addedAgents: (store.settings.addedAgents ?? []).filter((a) => a.id !== id), customModels: (store.settings.customModels ?? []).filter((c) => c.provider !== `acp.${id}`) });
      syncProviders(settings, runtime.keys, runtime.promo, runtime.stuckKeys);
      await detect();
      return settings;
    },
    "linerCli.install": async () => {
      if (!x.ownCli?.possible) throw new Error(`Liner Code Cli can't be installed here. ${LINER_CLI_NEEDS}.`);
      await x.ownCli.install();
      await detect(true);
      await cliChanged();
      void updates.cliChanged().catch(() => {});
      return shown();
    },
    "linerCli.remove": async () => {
      x.ownCli?.remove();
      await detect(true);
      await cliChanged();
      void updates.cliChanged().catch(() => {});
      return shown();
    },
    "agent.commands": async ({ projectId, agent, threadId, team: hint }) => {
      const cwd = threadId ? cwdOf(threadId) : store.project(projectId).path;
      const ref = agent.startsWith("@") ? agent.slice(1) : store.agent(agent).model;
      const { provider } = splitModel(ref);
      const key = `${provider}|${cwd}`;
      const had = commandsCache.get(key);
      const t = threadId ? store.threads.find((x) => x.id === threadId) : undefined;
      const team = takesTeam(t, hint);
      const compacts = familyOf(provider) !== "demo";
      const own = { commands: commandsWith([], team, compacts), skills: [] as SkillInfo[] };
      if (had && Date.now() - had.at < 5 * 60_000) return { commands: commandsWith(had.commands, team, compacts), skills: had.skills };
      const p = providers[provider];
      if (!p?.commands) return own;
      try {
        const r = await p.commands(runtime.envFor(provider), cwd);
        commandsCache.set(key, { at: Date.now(), ...r });
        return { commands: commandsWith(r.commands, team, compacts), skills: r.skills };
      } catch {
        return own;
      }
    },
    // Read each time the picker opens: settings change under it, and reading them starts nothing.
    "agent.autoOff": async ({ projectId, model, threadId }) => {
      const cwd = threadId ? cwdOf(threadId) : store.project(projectId).path;
      const { provider } = splitModel(model);
      const p = providers[provider];
      const why = await p?.autoOff?.(runtime.envFor(provider), cwd).catch(() => undefined);
      return { why: why ?? null };
    },
    "usage.limits": async ({ fresh }) => {
      await Promise.all(limited().map((id) => askLimits(id, fresh)));
      return { tools: [...limits.values()] };
    },
    "machine.info": () => {
      const u = userInfo();
      return { name: env.LINER_MACHINE || hostname().replace(/\.local$/, ""), user: env.LINER_USER_NAME || u.username, home: homedir() };
    },
    // Its free memory, disk, load and how much of the processors is in use, for the app's notice when one runs short and the row over a big
    // team: cheap, so it can be asked every few seconds.
    "machine.load": () => machineLoadNow(),

    "project.add": async ({ path, agent }) => {
      if (path === "@sample") return addProject(await ensureSampleProject(store.home), "Sample project", "demo");
      const abs = resolve(path.replace(/^~(?=\/|$)/, homedir()));
      // A design on its own is the Design face's, never one of the Code face's projects.
      if (store.projects.some((p) => p.kind === "design" && resolve(p.path) === abs)) throw new Error("That folder is a design on its own. Open it in Design, or use Build in a project there to move it into a project.");
      // A bot's home is Liner Code's own, never a project of yours.
      if (store.projects.some((p) => p.kind === "bot" && resolve(p.path) === abs)) throw new Error("That folder is a bot's own, kept by Liner Code: it can't be a project.");
      return addProject(abs, undefined, agent);
    },
    // An empty agent clears it: new sessions there start with whoever Home would pick.
    "sessions.recent": ({ limit, each }) => recentSessions(store.projects.filter((p) => p.kind !== "design" && p.kind !== "bot"), env, broughtIn(), Math.max(1, Math.min(50, limit ?? 6)), each, imported.sources),
    "sessions.import": async ({ projectId, tool, id }) => {
      const project = store.project(projectId);
      const key = `${tool}:${id}`;
      // One tool session is one session here, also one opened from Imported, or being opened.
      const taken = imported.at(key);
      if (taken) return taken;
      // A second ask while the first still reads the transcript (a double click on Carry on's row) gets the same session.
      const going = importing.get(key);
      if (going) return going;
      const made = bringIn(projectId, tool, id, project.path).finally(() => importing.delete(key));
      importing.set(key, made);
      return made;
    },
    "imports.sources": ({ fresh }) => imported.count(fresh === true),
    "imports.bring": ({ sources }) => imported.bring(sources),
    "imports.list": () => imported.list(),
    "imports.open": ({ key }) => imported.open(key),
    "imports.clear": () => imported.clear(),
    "project.rules": ({ id }) => rulesOf(store.project(id).path),
    "project.rules.save": ({ id, text }) => {
      const root = store.project(id).path;
      const agents = join(root, "AGENTS.md");
      const claude = join(root, "CLAUDE.md");
      // One file under both names, by a link: it takes the text. The line below, written through the link, would replace it.
      const same = existsSync(agents) && existsSync(claude) && realOf(agents) === realOf(claude);
      writeFileSync(agents, `${text.trim()}\n`);
      if (same) return rulesOf(root);
      // A link to a file somewhere else goes, and that file stays as it is.
      if (lstatSync(claude, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(claude);
      // Claude Code reads CLAUDE.md, and follows an @ import in it: one line keeps the two in step.
      writeFileSync(claude, "@AGENTS.md\n");
      return rulesOf(root);
    },
    "project.update": ({ id, name, agent, setup, scripts, cleanup, cleanupRules, offRecents }) =>
      store.putProject({
        ...store.project(id),
        ...(name ? { name } : {}),
        ...(agent !== undefined ? { agent: agent || undefined } : {}),
        ...(setup !== undefined ? { setup: setup.trim() || undefined } : {}),
        ...(scripts !== undefined ? { scripts: scripts.filter((x) => x.name.trim() && x.command.trim()).map((x) => ({ ...x, name: x.name.trim(), command: x.command.trim() })) } : {}),
        // Maintenance's choice for this project (Settings › Projects): "inherit" is the same as none, so it isn't kept.
        ...(cleanup !== undefined ? { cleanup: cleanup === "never" || cleanup === "own" ? cleanup : undefined } : {}),
        ...(cleanupRules !== undefined ? { cleanupRules } : {}),
        // Off the folder menu's Recents from now: its sessions stay, and one with a later message brings it back (Project.offRecents).
        ...(offRecents !== undefined ? { offRecents: offRecents ? Date.now() : undefined } : {}),
      }),
    // A project whose folder moved (or went): pointed at where it is now, its git facts read again there, its sessions kept.
    // A session working in the project's own folder starts its tool's session afresh, told the conversation so far: a tool keeps
    // its sessions by the folder they ran in, and the one it kept is at the old place. One in a worktree works where it did.
    "project.relocate": async ({ id, path }) => {
      const p = store.project(id);
      if (p.kind === "design") throw new Error("A design on its own lives in Liner Designs: it isn't moved from here.");
      if (x.computers?.ofProject(id)) throw new Error("This project is another computer's sessions: its folder is on that computer.");
      const abs = resolve(path.trim().replace(/^~(?=\/|$)/, homedir()));
      if (!path.trim() || !existsSync(abs) || !statSync(abs).isDirectory()) throw new Error("That folder doesn't exist.");
      const here = onDisk(abs);
      const other = store.projects.find((x) => x.id !== id && (x.path === abs || onDisk(x.path) === here));
      if (other) throw new Error(`That folder is already the project “${other.name}”.`);
      const old = p.path;
      const to = here !== abs && here.toLowerCase() === abs.toLowerCase() ? here : abs;
      // Worktrees that sat inside the old folder (.worktrees/, a project inside a bigger repository) moved with it: whatever session
      // works in one (of this project or, after a move, another) works where it went now.
      const under = (q?: string) => Boolean(q && (q === old || q.startsWith(old.endsWith(sep) ? old : old + sep)));
      const moved = (q: string) => (under(q) ? join(to, q.slice(old.length)) : q);
      const shifted = old === to ? [] : store.threads.filter((t) => t.worktree && (under(t.worktree.path) || under(t.worktree.root)));
      const sessions = store.threads.filter((t) => t.projectId === id);
      const busy = [...sessions, ...shifted].find((t) => working(t.id));
      if (busy) throw new Error(`“${busy.title}” is working there. Stop it, or wait for it to finish, then find the folder again.`);
      if (onDisk(old) !== here) for (const t of sessions) if (!t.worktree) await startAfresh(t.id);
      for (const t of shifted) {
        await startAfresh(t.id);
        const w = store.thread(t.id).worktree!;
        store.patchThread(t.id, { worktree: { ...w, path: moved(w.path), ...(w.root ? { root: moved(w.root) } : {}) } });
      }
      const isGit = await isRepo(to);
      if (isGit && old !== to) {
        // The repository's links both ways: a worktree beside the folder finds it again (run in the main worktree), and one that moved
        // with it is named where it is now, as git still lists it at the old place.
        const listed = (await git(to, ["worktree", "list", "--porcelain"])).stdout.split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9));
        const went = [...new Set([...listed.filter((q) => under(q)).map(moved), ...shifted.map((t) => moved(t.worktree!.root ?? t.worktree!.path))])].filter((q) => q !== to && existsSync(q));
        const r = await git(to, ["worktree", "repair", ...went]);
        if (r.code !== 0) console.error(`[project.relocate] git worktree repair in ${to}: ${r.stderr.trim().slice(0, 300)}`);
      }
      // Read again from scratch: a folder that is no longer a repository keeps no branch or remote from the old one, and it is found.
      const { branch: _b, remote: _r, lastCommitAt: _l, missing: _m, ...kept } = p;
      return store.putProject({ ...kept, path: to, git: isGit, ...(isGit ? await repoInfo(to) : {}) });
    },
    // Settings › Projects wants only these, for every project at once: read without the four or more git calls the branches take.
    "project.npmScripts": ({ projectId }) => npmScriptsOf(store.project(projectId).path),
    "git.branches": async ({ projectId }) => {
      const project = store.project(projectId);
      const cwd = project.path;
      const [cur, list, trees, base] = await Promise.all([
        branchOf(cwd),
        git(cwd, ["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)%09%(committerdate:unix)%09%(objectname)", "refs/heads"]),
        git(cwd, ["worktree", "list", "--porcelain"]),
        mainBranch(cwd),
      ]);
      const branches = list.stdout.split("\n").filter(Boolean).slice(0, 60).map((l) => {
        // Its tip's SHA too: a pull request's branch is only used as a base when its tip is the pull request's head (PullRequests.tsx).
        const [name, at, sha] = l.split("\t");
        return { name, lastCommitAt: at ? Number(at) * 1000 : undefined, ...(sha ? { sha } : {}) };
      });
      // Worktrees other than the checkout itself, with the session that made each, if any.
      const worktrees: { path: string; branch?: string; threadId?: string; sha?: string }[] = [];
      let cur2: { path?: string; branch?: string; sha?: string } = {};
      // Real paths on both sides, as worktrees.clean does; one deleted by hand is still listed (prunable) and skipped.
      const here = realOf(cwd);
      for (const line of [...trees.stdout.split("\n"), ""]) {
        if (line.startsWith("worktree ")) cur2 = { path: line.slice(9) };
        else if (line.startsWith("HEAD ")) cur2.sha = line.slice(5).trim();
        else if (line.startsWith("branch ")) cur2.branch = line.slice(7).replace(/^refs\/heads\//, "");
        else if (!line && cur2.path) {
          const real = existsSync(cur2.path) ? realOf(cur2.path) : undefined;
          if (real && real !== here) worktrees.push({ path: cur2.path, branch: cur2.branch, ...(cur2.sha ? { sha: cur2.sha } : {}), threadId: store.threads.find((t) => t.worktree && !t.archived && realOf(t.worktree.root ?? t.worktree.path) === real)?.id });
          cur2 = {};
        }
      }
      return { current: cur, base, branches, worktrees, npmScripts: npmScriptsOf(cwd) };
    },
    "maintenance.get": () => maintenance.get(),
    "maintenance.clean": ({ dry }) => maintenance.clean("now", Boolean(dry)),
    "maintenance.room": async () => {
      // What one press frees: what the rules that are on would take now, and the worktrees of sessions put away. One both would take is counted once,
      // and each is measured once: the bar's own reading of the places they are in comes first, and says the size of each.
      const sizes = new Sizes();
      const kept = await maintenance.room(sizes);
      const rules = await maintenance.clean("now", true, sizes);
      const away = await putAway({ dry: true, sizes });
      const taken = rules.items.filter((i) => i.outcome === "removed");
      const byRules = new Set(taken.flatMap((i) => (i.kind === "worktree" && i.path ? [realOf(i.path)] : [])));
      let bytes = rules.bytes;
      const going = new Set(byRules);
      for (const x of away.went) if (!going.has(realOf(x.path))) (going.add(realOf(x.path)), (bytes += x.bytes));
      // What they hold that is in no branch is gone with them, so the question names it.
      const loose = [...new Set((await Promise.all([...going].map((path) => looseIn(path)))).flat())];
      const SAID = 4;
      return { ...kept, free: { bytes, worktrees: going.size, others: taken.filter((i) => i.kind !== "worktree").length, ...(loose.length ? { loose: { names: loose.slice(0, SAID), more: Math.max(0, loose.length - SAID) } } : {}), ...(away.went.length ? { away: away.went.map((x) => x.path) } : {}) } };
    },
    "maintenance.stop": ({ pid }) => maintenance.stopProcess(pid),
    "maintenance.power": ({ locked, battery }) => (setPower({ locked, battery }), null),
    "worktrees.clean": async ({ projectId, dry, sizes, only }) => {
      const { went, ...r } = await putAway({ projectId, dry, only, ...(sizes ? { sizes: new Sizes() } : {}) });
      return { ...r, ...(sizes ? { bytes: went.reduce((n, x) => n + x.bytes, 0), paths: went } : {}) };
    },
    "project.remove": async ({ id }) => {
      // What it does on a server comes back into this project.
      const away = store.threads.find((t) => t.projectId === id && t.lives);
      if (away) throw new Error(`“${away.title}” is on ${away.lives!.name}. Bring it back first, then remove the project.`);
      // Each of its sessions goes as one deleted by itself would (its side chats with it), so its logs,
      // snapshots, designs and the worktrees Liner made don't stay behind. Its folder, and what you keep
      // about it in memory, are yours and stay.
      // A bot's work waiting in line for it doesn't start while it goes (bots.ts projectGoing).
      x.bots?.projectGoing(id);
      try {
        const sessions = store.threads.filter((x) => x.projectId === id && !x.sideOf);
        const folders = [...store.projects.flatMap((p) => (p.id === id ? [p.path] : [])), ...store.threads.flatMap((t) => (t.projectId === id && t.worktree?.path ? [t.worktree.path] : []))];
        for (const t of sessions) x.terms.closeThread?.(t.id);
        for (const t of sessions) await dropThread(t.id).catch((e) => console.error("[project.remove]", e));
        for (const t of store.threads.filter((x) => x.projectId === id)) await dropThread(t.id).catch(() => {});
        // Its routines go with it: they'd only fail on every schedule, with no project to run in.
        for (const r of x.routines.routines.filter((r) => r.projectId === id)) x.routines.remove(r.id);
        store.removeProject(id);
        closeFoldersOf(folders);
        return null;
      } finally {
        x.bots?.projectKept(id);
      }
    },
    "projects.scan": async ({ roots }) => {
      const paths = await reposHere(roots);
      // Added under any spelling of the same folder, as addProject matches it. One kept only for sessions in Imported isn't added yet.
      const have = new Map(store.projects.filter((x) => !x.imported).map((x) => [onDisk(x.path), x.id]));
      const found: FoundRepo[] = await Promise.all(paths.map(async (p) => ({ path: p, name: basename(p), ...(await repoInfo(p)), added: have.has(p), ...(have.has(p) ? { projectId: have.get(p) } : {}) })));
      return found.sort((a, b) => (b.lastCommitAt ?? 0) - (a.lastCommitAt ?? 0));
    },
    "github.repos": async () => {
      if (!which("gh", env)) return { gh: "missing", detail: "The GitHub CLI isn't installed.", repos: [] };
      const auth = await run("gh", ["auth", "status"], { env, timeout: 15000 });
      if (auth.code !== 0) return { gh: "signed-out", detail: "The GitHub CLI isn't signed in.", repos: [] };
      const [me, list] = await Promise.all([
        run("gh", ["api", "user", "--jq", ".login"], { env, timeout: 20000 }),
        run("gh", ["api", "user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member"], { env, timeout: 30000 }),
      ]);
      if (list.code !== 0) throw new Error(list.stderr.trim().split("\n").pop() || "GitHub didn't answer.");
      // Projects already here, by their GitHub remote, so a repo you have says so instead of cloning again. Another computer's mirror
      // and a folder that is gone are no copy on this Mac; of two copies, the project made first is it.
      const here = new Map<string, { path: string; projectId?: string }>();
      const mine = store.projects.filter((p) => isOwnProject(p) && !p.missing && !x.computers?.ofProject(p.id)).sort((a, b) => a.createdAt - b.createdAt);
      const remotes = await Promise.all(mine.map(async (p) => p.remote ?? (p.git ? (await repoInfo(p.path)).remote : undefined)));
      for (const [i, p] of mine.entries()) {
        const name = remotes[i];
        if (name && !here.has(name.toLowerCase())) here.set(name.toLowerCase(), { path: p.path, projectId: p.id });
        if (name && !p.remote) store.putProject({ ...store.project(p.id), remote: name });
      }
      // And copies in the usual places that are no project yet.
      const known = new Set(mine.map((p) => onDisk(p.path)));
      const others = (await reposHere()).filter((p) => !known.has(p));
      const origins = await Promise.all(others.map((p) => git(p, ["remote", "get-url", "origin"])));
      for (const [i, path] of others.entries()) {
        const name = origins[i].code === 0 ? githubName(origins[i].stdout)?.toLowerCase() : undefined;
        if (name && !here.has(name)) here.set(name, { path });
      }
      const repos = (JSON.parse(list.stdout) as { full_name: string; description?: string | null; private: boolean; html_url: string; pushed_at?: string }[]).map((r) => ({
        fullName: r.full_name,
        description: r.description ?? undefined,
        private: r.private,
        url: r.html_url,
        pushedAt: r.pushed_at ? Date.parse(r.pushed_at) : undefined,
        ...here.get(r.full_name.toLowerCase()),
      }));
      return { gh: "ready", login: me.stdout.trim() || undefined, repos };
    },
    "project.clone": async ({ url, into }) => {
      const spec = url.trim();
      const remote = /^[\w.-]+\/[\w.-]+$/.test(spec) ? `https://github.com/${spec}.git` : spec;
      if (!/^(https:\/\/|git@|ssh:\/\/)/.test(remote)) throw new Error("Give a GitHub owner/repo, or an https or ssh URL.");
      const root = into ?? store.settings.projectsRoot ?? join(homedir(), "Code");
      mkdirSync(root, { recursive: true });
      const name = basename(remote).replace(/\.git$/, "");
      const dest = join(root, name);
      if (existsSync(dest)) throw new Error(`${dest} already exists.`);
      const r = await run("git", ["clone", remote, dest], { timeout: 600000, env, git: "pressed" });
      if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || "The clone failed.");
      return addProject(dest);
    },

    "thread.create": async ({ asIs, projectId, agent, sidekick, swarm, review, title, forkOf, forkTurn, id, access, effort, effortAlone, fast, model, worktree, base, inWorktree, mode, design: drawn, tuning, sidekickEffort, security: tagged }) => {
      // Checked before anything is made for it (a worktree): one it can't take fails here.
      tuningOf(tuning);
      sideEffortOf(sidekickEffort);
      const tag = securityTag(tagged);
      const project = store.project(projectId);
      lookFolders([project]);
      const sealedFrom = tag?.sealed || (forkOf ? store.threads.find((x) => x.id === forkOf)?.security?.sealed : false);
      if (sealedFrom) {
        const off = unsealable(agent ?? (forkOf ? undefined : "?"), sidekick, (a) => store.agents.find((x) => x.id === a)?.model);
        if (off) throw new Error(off);
      }
      // Begun from a design: its design file, by slug. Every session of a design on its own draws its design, said or not.
      if (drawn !== undefined && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(String(drawn?.file ?? ""))) throw new Error("That isn't a design file's name.");
      // A session in a design on its own makes it the person's: never discarded as untouched after.
      if (project.kind === "design") touchedDesign(store.home, project.path);
      // It goes to git as an argument of its own: one starting with - would be an option.
      if (base?.startsWith("-")) throw new Error("That base isn't a branch or a commit.");
      // A mode is set once, as the session starts; a custom one is one of your named agents.
      if (!modeKnown(mode)) throw new Error("There's no mode by that name.");
      const parent = forkOf ? store.thread(forkOf) : undefined;
      const now = Date.now();
      // An id the app picked (a side chat or a comparison it names ahead) names files too: one of its own, never another's.
      if (id !== undefined && (!/^[\w-]{1,64}$/.test(id) || store.threads.some((t) => t.id === id))) throw new Error("That session id can't be used.");
      const tid = id ?? uid("th");
      let tree: Thread["worktree"];
      let notice: string | undefined;
      if (inWorktree && project.git) {
        // Carry on in a worktree that's already there, on its branch.
        const top = (await git(inWorktree, ["rev-parse", "--show-toplevel"])).stdout.trim();
        if (!top) throw new Error("That worktree isn't there any more.");
        const branch = (await branchOf(top)) ?? "HEAD";
        const sub = relative((await git(project.path, ["rev-parse", "--show-toplevel"])).stdout.trim(), realpathSync(project.path));
        tree = sub ? { path: join(top, sub), branch, root: top, made: false } : { path: top, branch, made: false };
      } else if (worktree && project.git) {
        // A worktree of its own, so parallel sessions never edit the same files. A repository with no
        // commits (or a folder that isn't one any more) has nothing to check out, so the session stays in the folder instead.
        const [head, top] = await Promise.all([git(project.path, ["rev-parse", "--verify", "-q", "HEAD"]), git(project.path, ["rev-parse", "--show-toplevel"])]);
        // A Liner Security fix never works in the folder itself: its brief is words a scan or a report wrote.
        if (top.code !== 0 && tag?.kind === "fix") throw new Error("A fix works in a separate copy of the project, and this folder isn't a git repository.");
        if (head.code !== 0 && tag?.kind === "fix") throw new Error("A fix works in a separate copy of the project, and this repository has no commits yet, so none can be made. Commit once, then try Fix again.");
        if (top.code !== 0) {
          notice = "This project's folder isn't a git repository, so no worktree can be made. This session works in the project folder instead.";
        } else if (head.code !== 0) {
          notice = "This project's repository has no commits yet, so a new worktree would be empty. This session works in the project folder instead.";
        } else if (unsureOf(project.path, access === "full" ? "full" : undefined)) {
          const why = `No worktree was made: ${unsureOf(project.path)}.`;
          if (tag?.kind === "fix") throw new Error(`A fix works in a separate copy of the project. ${why} Trust it when a session asks, then try Fix again.`);
          notice = `${why} This session works in the project folder instead.`;
        } else {
          const prefix = store.settings.branchPrefix.trim() || "liner/";
          // The short name is the id's time: two sessions made in the same moment (a group's Start) would share it, so the
          // second takes the whole id.
          const short = `${prefix}${tid.slice(3, 11)}`;
          const branch = (await git(project.path, ["show-ref", "--verify", "-q", `refs/heads/${short}`])).code === 0 ? `${prefix}${tid.slice(3)}` : short;
          const root = resolveWorktreePath(top.stdout.trim(), tid, worktreeRoot(), project.worktreePlace ?? store.settings.worktreePlace);
          const r = await git(project.path, [...NO_HOOKS, "worktree", "add", "-b", branch, root, ...(base ? [base] : [])], access === "full" ? "full" : undefined);
          if (r.code !== 0) throw new Error(r.stderr.trim() || "Couldn't make a worktree.");
          const as = await unfiltered(root, access === "full");
          // A project inside a bigger repository works in the same folder of the worktree.
          const sub = relative(top.stdout.trim(), realpathSync(project.path));
          tree = sub ? { path: join(root, sub), branch, root, made: true } : { path: root, branch, made: true };
          // Setting up a new worktree: its submodules, which git leaves empty, then the project's setup
          // command, optional trusted `.liner/worktree-setup.sh`, and scripts marked to run there.
          // A fix of a pull request starts at its head, someone else's code: the setup command (an install runs the scripts its
          // package.json names) and its hook would run that code as you, outside the session's level, so neither runs.
          // A copy that starts from another session's work the same (`asIs`): that session may have changed what the setup runs.
          const others = asIs === true && Boolean(base);
          const foreign = others || (tag?.kind === "fix" && Boolean(base));
          if (others) tree = { ...tree, asIs: true };
          const steps = foreign ? [] : setupSteps(projectId);
          const hookFile = foreign ? null : worktreeHookPath(tree.path);
          const hookTrusted = Boolean(hookFile && store.settings.worktreeHooksTrusted?.includes(projectId));
          // The hook you trusted is the one in the project's folder: a branch the worktree starts from (a pull request's head)
          // may have rewritten it, and trust in yours isn't trust in that.
          const hookSame = hookTrusted && sameFile(hookFile, worktreeHookPath(project.path));
          if (hookSame) steps.push(`sh ${JSON.stringify(hookFile)}`);
          else if (hookTrusted) notice = "This worktree's .liner/worktree-setup.sh isn't the one you trusted in the project's folder (the branch it starts from changed it), so it didn't run. Read it, then run it yourself if it's right.";
          else if (hookFile) notice = "Found .liner/worktree-setup.sh — trust worktree setup hooks for this project in Settings to run it automatically.";
          if (others) notice = setupSteps(projectId).length || worktreeHookPath(tree.path) ? "This copy starts from another session's work, which may have changed what the project's setup runs, so the setup didn't run here by itself." : undefined;
          else if (foreign && (setupSteps(projectId).length || worktreeHookPath(tree.path))) notice = "This fix starts at the pull request's head, someone else's code, so the worktree wasn't set up: the project's setup command and setup hook would have run that code as you. Set it up yourself once you've read the changes.";
          if (as) notice = [notice, as].filter(Boolean).join(" ");
          // Its submodules too, unless they come from where yours do: another list would fetch from wherever that work says.
          const mods = existsSync(join(root, ".gitmodules")) && (!others || sameFile(join(root, ".gitmodules"), join(top.stdout.trim(), ".gitmodules")));
          const at = tree.path;
          const prep = async () => {
            const why = mods ? await submodules(root, access === "full" ? "full" : undefined) : null;
            if (why) store.putItem(tid, { kind: "notice", id: uid("it"), turn: 0, at: Date.now(), text: `The worktree's submodules didn't check out (${why}), so their folders are empty.` });
            if (steps.length) await setUp(tid, at, steps.join(" && "));
          };
          if (steps.length || mods) setups.set(tid, prep().finally(() => setups.delete(tid)));
        }
      }
      // A fork of a session at work branches from its last turn that ended, not from one half done
      // (a fork comes from the last stable run), and gets the conversation as text.
      // Half done is its last turn still running, by that turn's own status: one the Reviewer reads now has ended.
      const live = parent ? runtime.isRunning(parent.id) && store.timeline(parent.id).some((x) => x.kind === "turn" && x.turn === parent.turns && x.status === "running") : false;
      const cutTurn = parent && typeof forkTurn === "number" && Number.isFinite(forkTurn) && forkTurn >= 0 && forkTurn < parent.turns ? Math.floor(forkTurn) : undefined;
      const drafted = draftThread({ projectId, agent, sidekick, swarm, review, title, forkOf, access, effort, effortAlone, fast, model, mode, design: drawn, tuning, sidekickEffort, security: tag }, tid, now, { parent, live: live || cutTurn !== undefined, tree });
      // A turn-anchored fork starts from the conversation text up to `cutTurn` rather than branching the parent's later turns.
      const t = cutTurn !== undefined ? { ...drafted, turns: cutTurn, forkSession: "" } : drafted;
      store.putThread(t);
      if (notice) store.putItem(t.id, { kind: "notice", id: uid("it"), turn: 0, at: now, text: notice });
      // A fork starts with its parent's timeline, so you can see where it branched.
      if (parent) {
        try {
          // Your attachments come along under the fork's own folder, so they outlive the session they were sent in.
          const sent = join(store.home, "attachments", parent.id);
          const mine = join(store.home, "attachments", t.id);
          const had = existsSync(sent);
          if (had) cpSync(sent, mine, { recursive: true });
          const moved = (f: string) => (had && f.startsWith(`${sent}${sep}`) ? join(mine, f.slice(sent.length + 1)) : f);
          // Its design versions, the canvas's kept copies by links rather than bytes and off the engine's loop (canvas.forkVersions),
          // before the timeline: each copied turn's end is then measured against them, as it was when this copy was made at once.
          await canvas.forkVersions(store.home, parent.id, t.id);
          for (const it of store.timeline(parent.id)) {
            if (live && it.turn >= parent.turns) continue;
            if (cutTurn !== undefined && it.turn > cutTurn) continue;
            const copy = settledCopy(it, !live && cutTurn === undefined);
            store.putItem(t.id, copy.kind === "user" && copy.files ? { ...copy, files: copy.files.map(moved) } : copy);
          }
          // Its own hold on what it copied: deleting the session it came from leaves its diffs, undo and design versions whole.
          const commits = store.timeline(t.id).flatMap((x) => (x.kind === "checkpoint" ? [x.from, x.to, x.redo].filter((c): c is string => Boolean(c)) : []));
          if (commits.length) await keep(t.worktree?.path ?? project.path, t.id, commits).catch(() => {});
        } catch (e) {
          // A copy that failed (a full disk, permissions) leaves no half-made fork in the sidebar: a failed copy is rolled back.
          await dropThread(t.id, true).catch(() => {});
          throw e;
        }
      }
      // A session opened ahead for this id as you wrote on Home (thread.warmNew) is its own now, if it opens as this thread would.
      await runtime.adopt(t);
      return t;
    },
    "thread.update": ({ id, ...patch }) => {
      // null clears a field; undefined leaves it.
      const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined).map(([k, v]) => [k, v === null ? undefined : k === "sidekick" ? String(v).replace(/^@/, "") : v]));
      const t = store.thread(id);
      if (clean.connectionsOff !== undefined && (!Array.isArray(clean.connectionsOff) || clean.connectionsOff.some((x) => typeof x !== "string"))) throw new Error("connectionsOff is a list of add-on ids.");
      // Its own icon: one of the app's, in one of its colours, and nothing else is kept with it.
      if (clean.icon !== undefined) clean.icon = sessionIconOf(clean.icon);
      if ("fast" in clean) clean.fast = fastIn(clean.fast);
      // Followed from now: what was said before is no news, but checks that fail already are (pr-follow.ts).
      if ("follow" in clean) {
        if (clean.follow && !canFollow(t)) throw new Error(t.access === "read" ? "This session only reads, so its agent can't fix its pull request." : "This session has no open pull request to follow.");
        (clean as Partial<Thread>).follow = clean.follow ? (t.follow ?? { pr: t.pr!.number, seen: Date.now() }) : undefined;
      }
      if (clean.access !== undefined) clean.fullAgain = undefined;
      // Typed by you, and yours from now on: Regenerate titles leaves it be (titles.ts).
      if (typeof clean.title === "string" && clean.title !== t.title) clean.named = "you";
      // A pair begun or ended, by whoever asks: the level the lead had alone is kept, or comes back (contracts' throughPair). The
      // session's own level, not the one a single message is running at now.
      Object.assign(clean, throughPair({ ...t, effort: ownRun(t).effort }, clean as Partial<Thread>));
      if (clean.spendLimit !== undefined && (typeof clean.spendLimit !== "number" || !Number.isFinite(clean.spendLimit) || clean.spendLimit < 0)) throw new Error("spendLimit must be a non-negative dollar amount.");
      // A security scan only reads: no level above Read only, from the composer or anywhere else; nor does a question about a finding.
      if (t.security?.kind === "scan" && clean.access !== undefined && clean.access !== "read") throw new Error("A security scan stays at Read only.");
      if (t.security?.kind === "ask" && clean.access !== undefined && clean.access !== "read") throw new Error("A question about a finding stays at Read only.");
      // A side chat only reads, and what it asks comes to you: at another level its tool would act unasked.
      if (t.sideOf && clean.access !== undefined && clean.access !== "read") throw new Error("A side chat stays at Read only.");
      // A bot's work that only reads stays there: the bot's limit is changed on its page, never in one of its sessions.
      if (t.work?.reads && clean.access !== undefined && clean.access !== "read") throw new Error(`${store.bots.find((b) => b.id === t.work!.botId)?.name ?? "This bot"} only reads. Change it on its page.`);
      // A sealed scan stays on a tool that can seal it.
      if (t.security?.sealed) {
        const off = unsealable(clean.agent as string | undefined, clean.sidekick as string | undefined, (a) => store.agents.find((x) => x.id === a)?.model);
        if (off) throw new Error(off);
      }
      // The pair's own ways: stored as sent (an empty set, like null, clears them), heard by the lead's next turn, which opens
      // its session again, resuming, as its words changed (runtime.ts shapeOf, kit), as another sidekick does.
      if ("tuning" in clean) clean.tuning = tuningOf(clean.tuning);
      // Another sidekick without a word on the ways: the session's own brief, exploring, reading and taking back were for the
      // last one's class, so they go; how its lead hands over is the lead's, so it stays.
      else if (clean.sidekick !== undefined && clean.sidekick !== t.sidekick && t.tuning) {
        const left = t.tuning.handOver ? { handOver: t.tuning.handOver } : undefined;
        clean.tuning = left;
      }
      // The sidekick's own level, heard by its next brief as the lead's is by its next turn. With no sidekick there is nobody it is for.
      if ("sidekickEffort" in clean) clean.sidekickEffort = ("sidekick" in clean ? clean.sidekick : t.sidekick) ? sideEffortOf(clean.sidekickEffort) : undefined;
      if (patch.archived && !t.archived) leftBehind(id);
      // Opened again: a worktree a clean-up took is put back.
      if (patch.archived === false && t.archived) void ensureWorktree(id).catch((e) => store.emit({ type: "notify", threadId: id, kind: "error", title: "Its worktree didn't come back", body: String(e?.message ?? e) }));
      // An effort picked while one message runs at another is the session's from now on, so the way back keeps only the model.
      if (clean.effort !== undefined && t.onceFrom?.onceEffort !== undefined) (clean as Partial<Thread>).onceFrom = { ...t.onceFrom, effort: undefined, onceEffort: undefined };
      const next = clean;
      // A lower (or higher) level reaches a turn under way at once, not from the next turn.
      if (clean.access !== undefined && clean.access !== t.access) queueMicrotask(() => void runtime.accessChanged(id, t.access));
      // Another model: the last one's context window says nothing about this one's, until its first turn reports.
      const moved = ("model" in clean && clean.model !== t.model) || (clean.agent !== undefined && clean.agent !== t.agent);
      // Another tool, account, lead or sidekick: what the session ran on ends now, a turn at work on it stopped first (runtime.retool).
      if (moved || ("sidekick" in clean && clean.sidekick !== t.sidekick)) queueMicrotask(() => void runtime.retool(id).catch(() => {}));
      // A connection switched off or on for this session: it alone relinks, as a change in Add-ons relinks them all.
      if ("connectionsOff" in clean && String(clean.connectionsOff ?? "") !== String(t.connectionsOff ?? "")) queueMicrotask(() => void runtime.relink(id).catch(() => {}));
      // Put away: its sessions end as a deleted one's do, by the one close (runtime.closeThread).
      if (patch.archived && !t.archived) queueMicrotask(() => void runtime.closeThread(id, "You archived this session").catch(() => {}));
      const quick = runtime.resolve(t).fast;
      const saved = store.patchThread(id, moved ? { ...next, usage: { ...t.usage, contextWindow: undefined } } : next);
      if (quick && !runtime.resolve(saved).fast) runtime.fastOff(id);
      return saved;
    },
    // Names from what was said in a session, by the quick model (titles.ts): one's, and many at once.
    "thread.retitle": ({ id }) => titles.one(id),
    "titles.look": () => titles.look(),
    "titles.regenerate": ({ which }) => titles.regenerate(which),
    "titles.stop": async () => (await titles.stop(), null),
    "titles.undo": ({ id }) => titles.undo(id),
    "thread.items": ({ id }) => store.timeline(store.thread(id).id),
    // Opening a session sends each long output only as far as its row shows it shut; the row asks for the rest as it opens
    // (thread.output). What's saved stays whole, and so does every event of a turn under way.
    "thread.load": ({ id }) => ({ items: store.timeline(store.thread(id).id).map(loadedCopy), seq: store.seq }),
    "thread.output": ({ threadId, itemId }) => {
      const it = store.item(store.thread(threadId).id, itemId);
      return { output: it.kind === "tool" ? it.output : undefined };
    },
    "thread.export": async ({ id, format, copy }) => {
      const cwd = cwdOf(id);
      // Known values out before a long one is cut to size (export.ts), and all of it once more below.
      const diff = async (from: string, to: string) => ((d) => x.vault?.hide(d) ?? d)((await git(cwd, ["diff", "--relative", ...PATCH, "-M", from, to])).stdout);
      const said = format === "json" ? await sessionJson(store, id, diff) : await sessionMarkdown(store, id, diff);
      // Its diffs come from git as they are: a known value in one stays out of a file made to be shared.
      const content = x.vault?.hide(said) ?? said;
      // Copied rather than saved (the ··· menu's Copy): the same words, with the Vault's values out of them too, and no file left behind.
      if (copy === true) return { path: "", text: content };
      return { path: saveExport(store.thread(id).title, content, { format }) };
    },
    // Its usage records are read from when it was made: none of its own is older. Finished turns only: mid-turn a brief's use
    // is logged as the brief ends but the lead's only as its turn does, so counting the turn at work would show the sidekick
    // with all of it. The app says so from the session's status. A record of the very millisecond the turn began is the last
    // turn's (its lead's, logged as it ended): nothing of the new one is logged before a brief has snapshotted and run.
    "thread.shares": ({ id }) => {
      const t = store.thread(id);
      const items = store.timeline(t.id);
      const live = liveTurn(t, items);
      const records = store.usage(t.createdAt).filter((r) => r.threadId === t.id && (!live || r.at <= live.at));
      return pairShare(records, live ? items.filter((x) => x.turn < live.turn) : items);
    },
    "thread.info": async ({ id }) => {
      const t = store.thread(id);
      const project = store.project(t.projectId);
      const path = cwdOf(id);
      const [s, branch] = await Promise.all([runtime.inspect(id), project.git ? branchOf(path) : undefined]);
      // Before the tool can say (no open session yet), the last turn's total is what there is.
      const u = t.usage;
      const last = u?.contextTokens && u.contextWindow ? { used: u.contextTokens, max: u.contextWindow, parts: [], measured: false, ...(u.compactAt ? { compactAt: u.compactAt } : {}) } : undefined;
      const context: SessionInfo["context"] = s.context ? { ...s.context, measured: true } : last;
      // A tool that says only how much is in it: what fills it is worked out from what the session holds.
      const files = () => (t.bot !== undefined || t.security || isRemote(t) ? [] : instructionFiles(runtime.runsOn(s.provider, t, t.providerSession), path, runtime.envFor(s.provider)));
      const worked = context && !context.sources?.length ? forMeter(() => contextPartsOf(store.timeline(id), context.used, { at: s.context ? undefined : u.contextAt, sees: runtime.seesPictures(id), cut: u.contextCut, wrote: u.contextWrote, keepsYours: familyOf(s.provider) === "codex", files })) : undefined;
      return {
        machine: env.LINER_MACHINE || hostname().replace(/\.local$/, ""),
        project: project.name,
        path,
        worktree: Boolean(t.worktree),
        branch,
        tool: detected.find((p) => p.id === s.provider)?.label ?? s.provider,
        provider: s.provider,
        model: s.model,
        access: s.access,
        live: s.live,
        context: context && worked?.length ? { ...context, sources: worked, worked: true as const } : context,
        // Any Claude Code account compacts on request (a second one is "claude.work"), and OpenCode (its server or its ACP); another
        // tool where its look says it does, and Codex before that look.
        compact: ((f) => f === "claude" || f === "opencode")(familyOf(runtime.runsOn(s.provider, t, t.providerSession))) || (detected.find((p) => p.id === s.provider)?.supports.compact ?? s.provider === "codex"),
        compactPick: runtime.compactPick(id, s.context),
      };
    },
    "thread.compactAt": async ({ id, at }) => {
      if (at !== null && typeof at !== "number") throw new Error("Pick a size to compact at, or Auto.");
      await runtime.setCompactAt(id, at);
      return handlers["thread.info"]({ id });
    },
    "outside.info": () => {
      // How its MCP server starts: on the app's own Node when this is the app, else on this Node.
      const script = fileURLToPath(new URL(import.meta.url.endsWith(".ts") ? "./outside.ts" : "./outside.js", import.meta.url)); // outside.js inside the app, beside the bundle (paths.ts)
      const electron = Boolean(process.versions.electron);
      const home = store.home === join(homedir(), ".liner-code") ? [] : [`LINER_HOME=${store.home}`];
      const vars = [...(electron ? ["ELECTRON_RUN_AS_NODE=1"] : []), ...home];
      // Quoted for the shell you'd paste it in: on Windows, double quotes, which cmd.exe and PowerShell both take.
      const q = (v: string) => (process.platform === "win32" ? (/^[\w.\\/:=-]+$/.test(v) ? v : `"${v}"`) : /^[\w./:=-]+$/.test(v) ? v : `'${v.replace(/'/g, "'\\''")}'`);
      const argv = [process.execPath, script].map(q).join(" ");
      return {
        on: store.settings.outside === true,
        claude: `claude mcp add liner-code${vars.map((v) => ` -e ${q(v)}`).join("")} -- ${argv}`,
        codex: `codex mcp add liner-code${vars.map((v) => ` --env ${q(v)}`).join("")} -- ${argv}`,
      };
    },
    // Liner MCP (mcp-http.ts): set up after the api, so it's asked for when called.
    "mcp.status": () => mcpOf().status(),
    "mcp.cards": () => mcpOf().cards(),
    "mcp.addApp": (p) => mcpOf().addApp(p),
    "mcp.setLevel": ({ id, level }) => mcpOf().setLevel(id, level),
    "mcp.revoke": ({ id }) => (mcpOf().apps.revoke(id), null),
    "mcp.decide": ({ id, allow, trust }) => (mcpOf().gate.decide(id, allow === true, trust === true), null),
    "mcp.signIn": ({ id, allow, level }) => (mcpOf().oauth.decide(id, allow === true, level), null),
    "mcp.retry": async () => (await mcpOf().retry(), mcpOf().status()),
    "mcp.checkAgain": async () => (await mcpOf().tunnel.checkAgain(), mcpOf().status()),
    "mcp.halt": async () => (await mcpOf().tunnel.halt(), mcpOf().status()),
    "mcp.unblock": ({ id }) => (mcpOf().apps.unblock(id), null),
    "mcp.rename": ({ id, name }) => mcpOf().apps.rename(id, String(name ?? "")),
    "mcp.expectSignIn": ({ kind }) => (mcpOf().oauth.expect(kind === "claude" || kind === "chatgpt" ? kind : "other"), null),
    "computers.list": () => computersOf().list(),
    "computers.pair": ({ name }) => computersOf().pair(typeof name === "string" ? name : undefined),
    "computers.update": ({ id, name, endpoints, botAnswers, keepKeys, access, opencodeGo, linerCli }) => computersOf().update(String(id ?? ""), { name, endpoints, botAnswers, keepKeys, access, opencodeGo, linerCli }),
    "computers.goSource": () => computersOf().goSource(),
    // One added over SSH keeps its tunnel a moment after, so it hears it was forgotten (ssh-env.ts forgotten).
    // How an SSH environment was reached is read before it is forgotten: what Liner Code started there is removed over that ssh.
    "computers.forget": ({ id }) => {
      const via = computersOf().list().find((c) => c.id === String(id ?? ""))?.ssh;
      computersOf().forget(String(id ?? ""));
      x.environments?.forgotten(String(id ?? ""), via);
      return null;
    },
    "environments.hosts": () => envsOf().hosts(),
    "environments.add": ({ target, fetchNode }) => envsOf().add(target, fetchNode === true),
    "environments.run": ({ runId }) => envsOf().run(runId),
    "environments.cancel": ({ runId }) => envsOf().cancel(runId),
    "environments.links": () => envsOf().linkStates(),
    // Refuses an environment's own project itself: the mirror guard below looks only at what starts a session of this Mac's.
    "environments.start": (p) => startOn(computersOf(), store, p),
    // Whether opencode.ai still takes the Go key is asked with it where that isn't known (computers.ts goWord): a moment, so an expired one isn't shown first.
    "environments.agents": async () => (await computersOf().goWord(1500), computersOf().agents()),
    "environments.update": ({ computerId }) => envsOf().update(computerId),
    "memory.list": ({ projectId }) => factsOf(store.home, store.project(projectId).id),
    "memory.add": ({ projectId, fact }) => remember(store.home, store.project(projectId).id, fact).facts,
    "memory.forget": ({ projectId, fact }) => forgetFact(store.home, store.project(projectId).id, fact),
    "memory.file.read": ({ projectId }) => readWorkspaceMemory(store.project(projectId).path),
    "memory.file.write": ({ projectId, text }) => writeWorkspaceMemory(store.project(projectId).path, text),
    "memory.distill": ({ threadId }) => distillSessionToMemory(store, threadId),
    // The person's own search: it may match and show what they read of a message (shown); an agent's never does.
    // Archive's find looks for every archived session that matches, so it can narrow its whole list, not the ten best.
    "sessions.search": ({ projectId, query, archived }) => searchSessions(store, store.project(projectId).id, query, archived ? { person: true, archived: true, limit: 500 } : { person: true, limit: 10 }),
    "search.messages": ({ query, limit }) => search.messages(typeof query === "string" ? query : "", Math.min(Number(limit) || 10, 50)),
    "search.files": ({ query, limit }) => search.files(typeof query === "string" ? query : "", Math.min(Number(limit) || 8, 50)),
    "thread.carryOn": async ({ id, model }) => (runtime.swarm.personSpoke(id), await ensureWorktree(id), await runtime.carryOn(id, model), null),
    // A bot's turn that says it made another one goes again as that turn, not as a "Continue" (bot-main.ts).
    "thread.tryAgain": async ({ id }) => (x.bots?.main?.tellsAgain(id) ? null : (runtime.swarm.personSpoke(id), await ensureWorktree(id), await runtime.tryAgain(id), null)),
    "thread.sendAnyway": async ({ id }) => (await ensureWorktree(id), await runtime.sendAnyway(id), null),
    "net.online": ({ online }) => (runtime.net.tell(online === true), null),
    "thread.send": ({ id, text, files, mode, anchor, design, shown: said, once, about, reply: answers }) => {
      runtime.yours(id);
      const t = store.thread(id);
      // A server going down or restarting starts no new turn (server-mode.ts): the message is refused, never lost in a queue.
      if (runtime.draining) throw new Error(runtime.draining);
      // What the person reads of it (Liner Design's asks): kept on the item and in the queue, never in what the agent is sent.
      let shown = shownOf(said);
      // A bot's chat runs on the bot's own model, which its page changes.
      const run = t.bot === undefined ? onceOf(once) : undefined;
      // A bot's chat: words go as they are (no /goal, /teamwork, /swarm or /reviewer there), and not to a bot that is paused.
      const bot = t.bot !== undefined ? store.bots.find((b) => b.id === t.bot) : undefined;
      if (t.bot !== undefined) {
        if (!bot || bot.retired) throw new Error("This bot was deleted.");
        // A bot that moved to another computer, or a group one of its bots moved with, is written to there.
        const away = runtime.frozenWords(t);
        if (away) throw new Error(away);
        if (bot.paused) throw new Error(`${bot.name} is paused. Turn it on on its page to write to it.`);
        // An ended group's chat is closed: Undo brings it back.
        if ((t.room ?? t.seat) !== undefined && store.botGroups.find((g) => g.id === (t.room ?? t.seat))?.ended !== undefined) throw new Error("This group was ended.");
      }
      // From here on it is the person's session, whatever lets go of Imported while the message is on its way.
      store.carried(id);
      const chat = Boolean(bot);
      // It answers one message of the chat: only its id comes from the app, and its words are read here (bot-reply.ts).
      let reply: QueuedMessage["reply"];
      if (answers !== undefined) {
        if (!ownChat(t)) throw new Error("Only a message in a bot's own chat can be answered on its own.");
        const to = replyTo(store.timeline(id), answers);
        // A card with one question that still asks takes them as its answer, with what is ticked on it where it takes several, as
        // its own row would: the app says a word in the box answers it by naming it here. Picks are read from the card, never sent.
        if (to.it.kind === "question" && to.it.state === "asking" && to.it.questions.length === 1 && text.trim() && !files?.length) {
          const [q] = to.it.questions;
          const ticked = q.multiSelect ? keptAnswer(q, to.it.partial) : undefined;
          runtime.answerQuestion(id, to.it.id, { [q.question]: ticked && !ticked.split(", ").includes(text.trim()) ? `${ticked}, ${text.trim()}` : (ticked ?? text.trim()) });
          return null;
        }
        reply = to.reply;
      }
      // Written with @ somewhere else: the bot is told where, and its chat shows your words alone.
      if (bot && about && typeof about === "object") {
        const from = store.threads.find((x) => x.id === about.threadId);
        const project = store.projects.find((p) => p.id === (from?.projectId ?? about.projectId) && isOwnProject(p));
        if (from || project) {
          shown = { text };
          text = `${text}\n\n${writtenNote({ ...(from ? { session: from.title } : {}), ...(project ? { project: project.name } : {}) })}`;
        }
      }
      // Liner Code's own commands, whichever tool the session runs on.
      const goal = chat ? null : /^\/goal(?:\s+([\s\S]*))?$/.exec(text.trim());
      const what = (goal?.[1] ?? "").trim();
      if (goal && (!what || /^(stop|clear|off)$/i.test(what))) {
        store.patchThread(id, { goal: t.goal ? { ...t.goal, status: "stopped" } : undefined });
        store.putItem(id, { kind: "notice", id: uid("it"), turn: t.turns, at: Date.now(), text: t.goal ? "You stopped the goal." : "There's no goal to stop. Give one: /goal all tests in packages/api pass" });
        return null;
      }
      if (!chat && /^\/reviewer\s*$/.test(text.trim()) && !runtime.isRunning(id)) {
        void runtime.review(id, t.turns, 1);
        return null;
      }
      // Universal /teamwork or /swarm trigger: works from Home, Session, or any external caller across every CLI and API.
      const tw = !t.sideOf && !t.security && !chat ? /^\/(teamwork|swarm)(?:\s+([\s\S]*))?$/i.exec(text.trim()) : null;
      let twSwitched = false;
      if (tw) {
        const wantMode = tw[1].toLowerCase() === "swarm" ? "swarm" : "teamwork";
        if (!t.swarm?.enabled || (t.swarm.mode ?? "teamwork") !== wantMode) {
          twSwitched = true;
          runtime.swarm.enable(id, { enabled: true, mode: wantMode });
        }
        const body = (tw[2] ?? "").trim();
        if (!body && !files?.length) {
          store.putItem(id, {
            kind: "notice",
            id: uid("it"),
            turn: t.turns,
            at: Date.now(),
            text: wantMode === "swarm" ? "Swarm (peer board) is on for this session. Describe the goal and the lead will assemble the roster." : "Teamwork (delegation tree) is on for this session. Describe the goal and the lead will organize the team.",
          });
          return null;
        }
        text = body;
      }
      // A message the person sends carries a paused team on (the swarm's own wakes go through runtime.send, never here).
      runtime.swarm.personSpoke(id);
      // The turn runs on; its progress comes back as events. A new worktree finishes setting up
      // first, and one that's gone is put back. A side chat works in its session's worktree, so it
      // waits for that one.
      const asked = stops.get(id) ?? 0;
      const stopped = () => (stops.get(id) ?? 0) !== asked;
      void (async () => {
        let c: ReturnType<typeof withContext>;
        try {
          await setups.get(t.sideOf ?? id);
          if (!stopped()) await ensureWorktree(id);
          if (stopped()) return keepMessage(id, text, files, anchor, "You stopped this before it started.", shown, run, reply);
          c = withContext(t, text, files);
        } catch (e) {
          const why = String((e as Error)?.message ?? e);
          store.emit({ type: "notify", threadId: id, kind: "error", title: "That didn't start", body: why });
          return keepMessage(id, text, files, anchor, `That didn't start: ${why}.`, shown, run, reply);
        }
        // A goal with work in flight waits in the queue, like any message, and starts from there.
        if (goal && !runtime.isRunning(id)) return void (await runtime.startGoal(id, what).catch((e) => store.emit({ type: "notify", threadId: id, kind: "error", title: "The goal didn't start", body: String(e?.message ?? e) })));
        // Sent from Liner Design: the turn hears where the design is and what's selected (runtime.ts, lean.ts designNote).
        // `once`: another model or effort for this message only (Runtime.dispatch), a model ref of the session's own tool.
        await runtime.send(id, c.text, twSwitched ? "queue" : mode, anchor, c.files, design?.file ? { file: String(design.file), ...(design.sel ? { sel: design.sel } : {}) } : undefined, shown, run, undefined, reply);
      })().catch((e) => store.emit({ type: "notify", threadId: id, kind: "error", title: "That didn't start", body: String(e?.message ?? e) }));
      return null;
    },
    // It starts nothing and costs nothing: the bot hears of it with the person's next message (Runtime.reactedIn).
    "thread.react": ({ id, itemId, emoji, on }) => {
      const t = store.thread(id);
      if (!ownChat(t)) throw new Error("Only messages in a bot's own chat take a reaction.");
      const bot = store.bots.find((b) => b.id === t.bot);
      if (!bot || bot.retired) throw new Error("This bot was deleted.");
      const away = runtime.frozenWords(t);
      if (away) throw new Error(away);
      if (bot.paused) throw new Error(`${bot.name} is paused. Turn it on on its page first.`);
      const it = store.timeline(id).find((x) => x.id === itemId);
      if (!isSaid(it)) throw new Error("That message isn't in this chat.");
      const now = react(it, emoji, on);
      if (now !== it) store.putItem(id, now);
      return null;
    },
    // You started writing in a session: its tool opens now, behind an answer that comes at once. The open waits for this launch's
    // own look, as a send does (LOOK_FIRST), since a Codex opened before it would run through exec; a session still setting up
    // its worktree, or having it put back (runtime.settingUp, asked again by Runtime.warm as it opens), isn't opened ahead, and
    // one that fails here is opened again by the turn, which says why.
    "thread.warm": ({ id }) => {
      if (!setups.has(id)) void ready.then(() => runtime.warm(id)).catch(() => {});
      return null;
    },
    /*
      You started writing on Home: the session it would start opens its tool now, under the id Home picked for it, which
      thread.create then takes (runtime.ts warmNew, adopt). Answers at once; the open waits for this launch's look, as
      thread.warm does. Only where nothing about the session needs making first: no worktree (new or picked), no fork, no
      design, a project that isn't a design on its own, a mode there is, an id no session has. Anything else opens nothing,
      and closes what was opened for this id before.
    */
    "thread.warmNew": (o) => {
      const { id, projectId, worktree, base, inWorktree, forkOf, design: drawn, mode, compare } = o;
      if (!/^[\w-]{1,64}$/.test(id ?? "") || store.threads.some((t) => t.id === id)) return null;
      const project = store.projects.find((p) => p.id === projectId);
      const plain = project && project.kind !== "design" && !(worktree && project.git) && !base && !inWorktree && !forkOf && !drawn && !compare && !o.security && modeKnown(mode);
      if (plain) void ready.then(() => runtime.warmNew(draftThread(o, id, Date.now()))).catch(() => {});
      else void ready.then(() => runtime.letGoAhead(id)).catch(() => {});
      return null;
    },
    // The draft on Home it was opened for is gone (cleared, or Home left): its session closes now, not after warmMs.
    "thread.unwarmNew": ({ id }) => {
      void ready.then(() => runtime.letGoAhead(id)).catch(() => {});
      return null;
    },
    "thread.queue": ({ id, queue }) => runtime.setQueue(id, queue),
    "thread.rewind": async ({ threadId, itemId, files, force }) => {
      // Edit from here: the conversation goes back to just before this message.
      const it = store.item(threadId, itemId);
      if (it.kind !== "user") throw new Error("Only a message you sent can be edited.");
      idleOr(threadId, "Stop the session before going back.");
      const from = it.turn;
      return runtime.exclusive(threadId, async () => {
        const later = store.timeline(threadId).flatMap((x) => (x.kind === "checkpoint" && x.turn >= from && !x.reverted ? [x] : []));
        let undone = 0;
        if (files && later.length) {
          const committed = later.find((x) => x.committed);
          if (committed) throw new Error(`Turn ${committed.turn}'s changes are committed (${committed.committed}). Revert the commit first, or keep the changes.`);
          const other = busyBeside(threadId);
          if (other) throw new Error(`"${other.title}" is working in this folder now. Wait for it to finish before putting files back.`);
          // A worktree that's gone comes back first, as for a message.
          await ensureWorktree(threadId);
          // Newest first, so each file ends as it was before the first of these turns. The files as they
          // are now are kept in a snapshot first, and one changed after its turn stops it unless forced.
          const turns = [...later].reverse().flatMap((cp) => (cp.from ? [{ from: cp.from, to: cp.to, files: cp.files }] : []));
          await undo(cwdOf(threadId), `${threadId}/undo-${Date.now().toString(36)}`, turns, force, store.thread(threadId).access === "full" ? "full" : undefined);
          undone = new Set(later.flatMap((x) => x.files.map((f) => f.path))).size;
        }
        // Claude's memory notes those turns wrote go back too: they live outside the project, where the undo above never
        // reaches, and the next session would read them again (memory-rewind.ts). A fork's copied turns are its parent's.
        const t = store.thread(threadId);
        const since = turnWindows(store.timeline(threadId), from, t.forkOf ? t.createdAt : 0);
        // Files you keep stay, in the project under either spelling of its path (Claude names it as the disk has it).
        const cwd = cwdOf(threadId);
        const here = [cwd, onDisk(cwd)];
        const memory = undoMemory(claudeSessions(t), cwd, since, files ? undefined : (p) => here.some((d) => p === d || p.startsWith(d + sep)));
        // A side chat that holds turns coming off answers from a conversation that no longer is: the next one starts fresh.
        for (const s of store.threads.filter((x) => x.sideOf === threadId && (x.sideFrom ?? from) >= from)) dropSide(s.id);
        runtime.closeThread(threadId);
        const left = store.truncate(threadId, from);
        // The tools' own sessions remember the turns that came off, so the next turn starts fresh
        // and gets the conversation that's left as text.
        // Taken back to before a turn, the conversation starts again: how full the old one was no longer holds.
        // What waits in the queue stays, held for your next message: going back is no reason to lose it.
        // Its row says how the turn it is back to ended (Thread.stopped), not how the last of those taken off did.
        // What the tool suggested you send next answered a turn that came off, so it goes too.
        const mark = left.findLast((x) => x.kind === "turn");
        store.patchThread(threadId, { usage: { ...store.thread(threadId).usage, contextTokens: undefined, contextWindow: undefined }, turns: from - 1, status: "idle", held: undefined, suggestion: undefined, blocked: undefined, cutWork: undefined, providerSession: undefined, sessions: undefined, forkSession: undefined, verdict: undefined, reviewSince: undefined, toReview: runtime.toReview(threadId), unread: false, done: false, stopped: mark?.kind === "turn" && mark.status === "stopped" ? true : undefined });
        return { turn: from, files: undone, ...(memory ? { memory } : {}) };
      });
    },
    "thread.stop": ({ id, app }) => {
      // A message still waiting for its worktree doesn't start after this.
      stops.set(id, (stops.get(id) ?? 0) + 1);
      // Only a compaction beside the chat runs: it alone ends, and what you wrote meanwhile goes.
      if (runtime.stopCompact(id)) return null;
      // An app outside Liner Code stopped it, not you: its turn is news.
      runtime.stop(id, app ? "other" : "you");
      return null;
    },
    "thread.compact": ({ id, stop }) => {
      // The strip's own Stop: it ends the compaction it was pressed for, and never a turn that began in that very moment.
      if (stop) return void runtime.stopCompact(id), null;
      // Pressed twice, it is one.
      if (runtime.compacting(id)) return null;
      idleOr(id, "This session is at work. Compact it when it has finished.");
      void runtime.compact(id);
      return null;
    },
    "thread.stopAgent": ({ id, item }) => runtime.stopAgent(id, item),
    "thread.agentChat": ({ id, item, from }) => runtime.agentChat(id, item, from),
    "thread.steerAgent": ({ id, item, text }) => runtime.steerAgent(id, item, text),
    /*
      A side chat: a fork of the session that only reads and answers. Who you talk to there is who
      you talk to in the session (its lead), continuing that conversation where the tool can branch
      it (Claude Code) and given it as text otherwise. A sidekick doesn't come along: it's one
      agent answering.
    */
    "thread.side": ({ id, fresh }) => {
      const parent = store.thread(id);
      const old = store.threads.find((t) => t.sideOf === id);
      if (old && !fresh) return old;
      if (old) dropSide(old.id);
      const now = Date.now();
      // Made whole in one go, so nothing ever sees it as a session of its own. No connectionsOff of its own: it follows the
      // session's switches as they change, so one switched off there never reaches it (runtime.ts connectionsOf, relink).
      const t = store.putThread({
        id: uid("th"),
        projectId: parent.projectId,
        title: `Side chat · ${parent.title}`,
        agent: parent.agent,
        status: "idle",
        access: "read",
        ...ownRun(parent),
        forkOf: id,
        forkSession: parent.providerSession ?? "",
        sideOf: id,
        sideFrom: parent.turns,
        // A side chat of a Security session keeps its tag (sealed stays sealed: none of your skills or add-ons), not its scan.
        ...(parent.security ? { security: heldTag(parent.security) } : {}),
        worktree: parent.worktree,
        turns: parent.turns,
        usage: emptyUsage(),
        createdAt: now,
        updatedAt: now,
      });
      // The session's timeline comes along (out of sight), so a tool that can't branch it gets it as text.
      for (const it of store.timeline(id)) store.putItem(t.id, settledCopy(it));
      return t;
    },
    "thread.remove": async ({ id }) => {
      const kept = await dropThread(id);
      return kept ? { kept } : null;
    },
    // A session moved to another project, its side chats with it: its conversation, undo points, Pinned, Snoozed, Settled and
    // archive with it, and the sidebar lists it there. One working on its own folder works on the new project's from its next
    // turn (startAfresh); one in a worktree keeps working there.
    "thread.move": async ({ id, projectId }) => {
      const t = store.thread(id);
      const to = store.project(projectId);
      if (t.projectId === projectId) return t;
      // Put in a project by the person, one opened from Imported is a session of that project.
      store.carried(id);
      if (t.sideOf) throw new Error("A side chat goes where its session goes: move that one.");
      if (to.kind === "design" || to.demoFor) throw new Error("A session can only move to one of your projects.");
      if (x.computers?.ofProject(projectId)) throw new Error(`${x.computers.ofProject(projectId)?.name ?? "Another computer"}'s sessions start there: a session of this Mac's can't move into them.`);
      if (t.security) throw new Error("A Security session stays with the project it looks at.");
      if (t.swarm) throw new Error("A team's worktrees are this project's: the session stays with it.");
      // Its design file is in this project's folder, which the next turn wouldn't find in the other.
      if (t.design && !t.worktree) throw new Error("This session's design is in this project's folder: it stays with it.");
      const sides = store.threads.filter((s) => s.sideOf === id);
      for (const s of [t, ...sides]) idleOr(s.id, `“${s.title}” is working. Stop it, or wait for it to finish, then move it.`);
      const from = store.project(t.projectId);
      for (const s of [t, ...sides]) if (!s.worktree) await startAfresh(s.id);
      // A worktree of the old project's repository: it stays where it is, but is the person's from now on, never put back from or
      // cleaned up by the new project's repository, which doesn't have it.
      const common = async (dir: string) => (await git(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"])).stdout.trim();
      const was = [t, ...sides].some((s) => s.worktree) && from.git && to.git ? await common(from.path) : "";
      const sameRepo = Boolean(was) && was === (await common(to.path));
      // Side chats carry their own copy of the worktree: theirs is the person's too, or one of them could put it back from the new repository.
      const yours = (s: Thread) => (s.worktree && !sameRepo && madeHere(s.worktree) ? { worktree: { ...s.worktree, made: false } } : {});
      for (const s of sides) store.patchThread(s.id, { projectId, ...yours(s) });
      return store.patchThread(id, { projectId, ...yours(t) });
    },

    "approval.answer": ({ threadId, itemId, allow, reason, always, scope, grant }) => {
      runtime.answer(threadId, itemId, allow, reason, always, scope, grant);
      return null;
    },
    "approval.rules": ({ threadId }) => {
      store.thread(threadId);
      return runtime.grantsOf(threadId);
    },
    "approval.forget": ({ threadId, kind, label }) => {
      store.thread(threadId);
      runtime.forget(threadId, kind, label);
      return null;
    },
    "addons.update": ({ id, enabled, version, removed, project, bots }) => {
      if (project) store.project(project);
      // Only bots that are there; one deleted meanwhile is left out by the window's next press.
      const gone = Array.isArray(bots) ? bots.find((b) => b !== ALL_BOTS && !store.bots.some((x) => x.id === b && !x.retired)) : undefined;
      if (gone !== undefined || (bots !== undefined && bots !== null && !Array.isArray(bots))) throw new Error("There's no such bot.");
      const list = addons().update(id, { enabled, version, removed, project, ...(bots !== undefined ? { bots } : {}) });
      void runtime.relink();
      return list;
    },
    "addons.add": ({ manifest, project }) => {
      let raw: unknown;
      try {
        raw = JSON.parse(manifest);
      } catch (e) {
        throw new Error(`That isn't JSON: ${e instanceof Error ? e.message : String(e)}`);
      }
      const m = checkManifest(raw);
      if (m.kind === "panel") throw new Error("A panel comes with its files: ask an agent for one, and it shows you a card.");
      if (project) store.project(project);
      addons().install(m, { project, by: { agent: "You", at: Date.now() } });
      // Added by hand it is yours, also where a bot had brought one by that id for its own work.
      if (addons().get(m.id)?.bots) addons().update(m.id, { bots: null });
      void runtime.relink();
      return addons().list();
    },
    "addons.read": ({ id, version }) => {
      const m = addons().manifest(id, version);
      if (!m) throw new Error("There's no such add-on, or no such version of it.");
      return { manifest: JSON.stringify(m, null, 2), dir: join(addons().dir, id) };
    },
    "addons.files": async (p) => {
      // A panel whose card is up: the draft exactly as it was asked about.
      if ("itemId" in p) {
        const d = x.tools?.pending.get(p.itemId);
        if (!d || d.threadId !== p.threadId) throw new Error("That panel isn't waiting on a card any more.");
        if (addons().off) throw new Error("Add-ons are off until Liner Code starts again.");
        // The network is the card's hold to give: until then the preview runs without it.
        const { network: _held, ...access } = d.manifest.access;
        return { id: d.manifest.id, name: d.manifest.name, place: d.manifest.place, entry: d.manifest.entry, access, files: d.files };
      }
      const a = addons();
      const m = a.manifest(p.id, p.version);
      const files = a.files(p.id, p.version);
      if (!m || m.kind !== "panel" || !files) throw new Error("There's no such panel, or no such version of it.");
      const version = p.version ?? a.get(p.id)?.version;
      // A ported DeepSeek Harness plugin's frame also gets its path on the engine, and its program started (or why it didn't).
      const dsh = m.dsh && version !== undefined && x.dsh && a.panel(m.id) ? await x.dsh.frame(m, version) : m.dsh ? { package: m.dsh.package, slot: m.dsh.slot, ...(m.dsh.config ? { config: m.dsh.config } : {}) } : undefined;
      return { id: m.id, name: m.name, place: m.place, entry: m.entry, access: m.access, files, version, ...(dsh ? { dsh } : {}) };
    },
    "panel.call": async ({ addon, threadId, preview, method, args, apiVersion }) => {
      // Whatever the frame says, its access is read here: the panel in use, or the draft on its card.
      let where: PanelWhere;
      let name = addon;
      let storage: { all(): Record<string, unknown>; put(k: string, v: unknown): void };
      let quota = 0;
      if (preview) {
        const d = x.tools?.pending.get(preview);
        if (!d || d.threadId !== threadId || d.manifest.id !== addon) throw new Error("That preview is over.");
        if (addons().off) throw new Error("Add-ons are off until Liner Code starts again.");
        where = { access: { ...d.manifest.access, network: undefined }, place: d.manifest.place, threadId: d.manifest.place === "page" ? undefined : threadId };
        name = d.manifest.name;
        // A preview plays with storage that's gone when its card is.
        storage = { all: () => d.storage, put: (k, v) => (v === undefined ? delete d.storage[k] : (d.storage[k] = v)) };
        quota = d.manifest.access.storage ?? 0;
      } else {
        const project = threadId ? store.thread(threadId).projectId : undefined;
        const m = addons().panel(addon, project);
        if (!m) throw new Error("That panel is off, removed, or not for this project.");
        where = { access: m.access, place: m.place, threadId: m.place === "page" ? undefined : threadId };
        name = m.name;
        const a = addons();
        storage = { all: () => a.storage(addon), put: (k, v) => a.store(addon, k, v, m.access.storage ?? 0) };
        quota = m.access.storage ?? 0;
      }
      const no = refusal(where, method, apiVersion);
      if (no) throw new Error(no);
      if (!x.tools) throw new Error("Panels aren't available here.");
      return x.tools.panelCall(where, method as PanelMethod, (args ?? {}) as Record<string, unknown>, storage, quota, where.access.ai ? aiFor(addon, name) : undefined);
    },
    "panel.cancel": ({ call }) => {
      aiAsking.get(call)?.abort();
      return null;
    },
    "addons.source": async ({ source }) => {
      if (!x.sources) throw new Error("Adding from GitHub or a folder isn't available here.");
      return x.sources.open(source);
    },
    "addons.adopt": async ({ token }) => {
      if (!x.sources) throw new Error("Adding from GitHub or a folder isn't available here.");
      x.sources.adopt(token);
      void runtime.relink();
      return addons().list();
    },
    "addons.drop": ({ token }) => (x.sources?.drop(token), null),
    "addons.list": () => {
      const list = addons().list();
      store.emit({ type: "addons", addons: list, off: addons().off });
      return list;
    },
    "offer.answer": async ({ threadId, itemId, act, place, custom }) => {
      if (!x.offers) throw new Error("Offers aren't available here.");
      await x.offers.answer(threadId, itemId, act, place, custom);
      return null;
    },
    "addons.off": ({ next }) => {
      addons().turnOff(Boolean(next));
      void runtime.relink();
      return null;
    },
    "question.partial": ({ threadId, itemId, answers }) => {
      const it = store.item(threadId, itemId);
      if (it.kind !== "question") throw new Error("That isn't a question.");
      if (it.state !== "asking") return null;
      if (!answers || typeof answers !== "object" || Array.isArray(answers)) throw new Error("answers is a set of question and answer.");
      const asked = new Set(it.questions.map((q) => q.question));
      const kept = Object.fromEntries(Object.entries(answers).filter(([q, a]) => asked.has(q) && typeof a === "string" && a.trim()).map(([q, a]) => [q, a.slice(0, 2000)]));
      store.putItem(threadId, { ...it, partial: kept });
      return null;
    },
    "question.answer": ({ threadId, itemId, answers }) => {
      runtime.answerQuestion(threadId, itemId, answers);
      return null;
    },
    "proposal.answer": ({ threadId, itemId, approve, note, plan }) => {
      runtime.answerProposal(threadId, itemId, approve, note, plan);
      return null;
    },

    "checkpoint.diff": async ({ threadId, itemId }) => {
      // "all": every turn in the session, from before the first one to the tree as it is now.
      if (itemId === "all") {
        const first = store.timeline(threadId).find((x) => x.kind === "checkpoint");
        if (first?.kind !== "checkpoint" || !first.from) return { files: [], total: 0 };
        const cwd = cwdOf(threadId);
        const now = await capture(cwd, `${threadId}/now`, { like: first.from, ...atFull(threadId) });
        return now ? diffOf(cwd, first.from, now, await changes(cwd, first.from, now)) : { files: [], total: 0 };
      }
      // "branch": what a pull request from this branch would carry, from where it left the main branch.
      if (itemId === "branch") {
        const cwd = cwdOf(threadId);
        const base = await mainBranch(cwd);
        const mb = base ? (await git(cwd, ["merge-base", "HEAD", base])).stdout.trim() : "";
        const now = mb ? await capture(cwd, `${threadId}/now`, { like: mb, ...atFull(threadId) }) : null;
        return mb && now ? noted(cwd, await diffOf(cwd, mb, now, await changes(cwd, mb, now))) : { files: [], total: 0 };
      }
      // "worktree": what is changed and not committed, against the last commit, for Changes before any turn changed a file:
      // the lines behind the working tree's "+4 −2" (board 4 topic 5), in the view a turn's diff uses. A side chat and a
      // Liner Security session that only reads leave no refs/liner/… in the folder, as their turns don't (Runtime). In a
      // repository with no commit yet every file is new: the diff is against git's empty tree, in the repository's own hash.
      if (itemId === "worktree") {
        const t = store.thread(threadId);
        if (t.sideOf || readsOnlyTag(t)) return { files: [], total: 0 };
        const cwd = cwdOf(threadId);
        const head = (await git(cwd, ["rev-parse", "--verify", "-q", "HEAD"])).stdout.trim();
        const from = head || (await isRepo(cwd) ? (await run("git", ["hash-object", "-t", "tree", "--stdin"], { cwd, input: "" })).stdout.trim() : "");
        const now = from ? await capture(cwd, `${threadId}/now`, { like: head || undefined, ...atFull(threadId) }) : null;
        return from && now ? noted(cwd, await diffOf(cwd, from, now, await changes(cwd, from, now))) : { files: [], total: 0 };
      }
      const it = store.item(threadId, itemId);
      if (it.kind !== "checkpoint" || !it.from || !it.to) return { files: [], total: 0 };
      return diffOf(cwdOf(threadId), it.from, it.to, it.files);
    },
    "checkpoint.revert": async ({ threadId, itemId, force }) => {
      const it = store.item(threadId, itemId);
      if (it.kind !== "checkpoint" || !it.from) throw new Error("That turn has no snapshot to go back to.");
      // Again would snapshot the tree without its work as the way back.
      if (it.reverted) throw new Error("That turn is already undone.");
      idleOr(threadId, "Stop the session before undoing a turn.");
      if (it.committed) throw new Error("Those changes are committed. Revert the commit instead.");
      const other = busyBeside(threadId);
      if (other) throw new Error(`"${other.title}" is working in this folder now. Wait for it to finish before undoing a turn.`);
      return runtime.exclusive(threadId, async () => {
        await ensureWorktree(threadId);
        // The files as they are now are kept first, so the undo can be taken back too; a file changed
        // after the turn stops it unless forced, since putting the turn back would lose that change.
        const redo = await undo(cwdOf(threadId), `${threadId}/undo-${it.turn}-${Date.now().toString(36)}`, [{ from: it.from!, to: it.to, files: it.files }], force, store.thread(threadId).access === "full" ? "full" : undefined);
        const next = store.putItem(threadId, { ...it, reverted: true, redo });
        store.patchThread(threadId, { toReview: runtime.toReview(threadId) });
        return next;
      });
    },
    "git.push": async ({ threadId }) => {
      idleOr(threadId, "Wait for the turn to finish before pushing.");
      const cwd = cwdOf(threadId);
      const branch = await branchFor(threadId);
      if (!branch) throw new Error("This session isn't on a branch.");
      const remote = await remoteOf(cwd);
      if (!remote) throw new Error("This project has no remote to push to. Add one with gh repo create, or git remote add.");
      const r = await run("git", ["push", "-u", remote, branch], { cwd, env, timeout: 120000, git: "pressed" });
      if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || "The push failed.");
      return { branch, remote };
    },
    "git.outgoing": async ({ threadId }) => {
      const cwd = cwdOf(threadId);
      const branch = await branchFor(threadId) ?? "HEAD";
      const remote = await remoteOf(cwd);
      const upstream = (await git(cwd, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])).stdout.trim();
      // Before its first push a branch is measured from the base it left: main, master, or what origin calls HEAD.
      const head = remote ? (await git(cwd, ["symbolic-ref", "--short", `refs/remotes/${remote}/HEAD`])).stdout.trim() : "";
      let base = "";
      for (const b of [head, "main", "master"].filter(Boolean)) if ((await git(cwd, ["rev-parse", "--verify", "--quiet", b])).code === 0 && b !== branch) { base = b; break; }
      const from = upstream || base;
      const fork = base ? (await git(cwd, ["merge-base", base, "HEAD"])).stdout.trim() : "";
      const log = async (range: string[]) => {
        const r = await git(cwd, ["log", "--format=%h%x1f%s%x1f%ct", "--shortstat", "-n", "30", ...range]);
        const out: GitCommit[] = [];
        for (const line of r.stdout.split("\n")) {
          const [sha, subject, at] = line.split("\x1f");
          if (sha && subject !== undefined && at) out.push({ sha, subject, at: Number(at) * 1000 });
          else if (out.length && /changed/.test(line)) {
            const last = out[out.length - 1];
            last.added = Number(/(\d+) insertion/.exec(line)?.[1] ?? 0);
            last.removed = Number(/(\d+) deletion/.exec(line)?.[1] ?? 0);
          }
        }
        return out;
      };
      const commits = from ? await log([`${from}..HEAD`]) : await log(["-n", "1", "HEAD"]);
      const at = fork ? (await log(["-n", "1", fork]))[0] : undefined;
      const ahead = fork ? Number((await git(cwd, ["rev-list", "--count", `${fork}..HEAD`])).stdout.trim()) || 0 : commits.length;
      // The log stops at thirty; the push carries them all, so the card counts them here.
      const outgoing = from ? Number((await git(cwd, ["rev-list", "--count", `${from}..HEAD`])).stdout.trim()) || 0 : commits.length;
      // Without an upstream the push publishes the branch, so "nothing to push" would be untrue even with no commits.
      return { branch, remote, commits, base: at ? { ...at, branch: base.replace(/^[^/]+\//, "") } : undefined, ahead, outgoing, published: Boolean(upstream) };
    },
    "git.switch": async ({ threadId, branch, create }) => {
      const t = store.thread(threadId);
      idleOr(threadId, "Wait for the turn to finish before switching branches.");
      if (t.worktree && !create) throw new Error(`This session works in a worktree of its own, on ${t.worktree.branch}.`);
      const other = !t.worktree ? busyBeside(threadId) : undefined;
      if (other) throw new Error(`"${other.title}" is working in this folder now. Wait for it to finish before switching branches.`);
      const name = branch.trim();
      if (!name || name.startsWith("-") || /[\s~^:?*[\\]|\.\.|@\{/.test(name)) throw new Error("That isn't a name git takes for a branch.");
      const cwd = t.worktree ? t.worktree.path : store.project(t.projectId).path;
      if (!create) await noFilters(cwd, t.access === "full", "Switching branches");
      const r = await run("git", ["switch", ...(create ? ["-c"] : []), name], { cwd, env, timeout: 30000, git: t.access === "full" ? "full" : undefined });
      if (r.code !== 0) throw new Error(whyNoSwitch(r.stderr || r.stdout));
      if (t.worktree) store.patchThread(threadId, { worktree: { ...t.worktree, branch: name } });
      else store.putProject({ ...store.project(t.projectId), branch: name });
      return { branch: name };
    },
    "apps.editors": () => editors(env),
    "system.check": () => systemCheck(env),
    "tools.check": async ({ tool, tier }) => {
      if (tier !== 1 && tier !== 2 && tier !== 3) throw new Error("There are three tiers of checks: 1, 2 and 3.");
      // This launch's own look first: Codex can ask only through its app server, which only a look finds (codex.ts appServerFor).
      await ready;
      return doctor.check(tier, tool);
    },
    "tools.checked": () => doctor.rows(),
    "voice.state": () => voice.state(),
    "voice.get": ({ pack }) => voice.get(pack),
    "voice.cancel": () => voice.cancel(),
    "voice.remove": ({ pack }) => voice.remove(pack),
    "background.list": () => backgrounds.list(),
    "background.image": ({ id, dark }) => backgrounds.image(id, dark),
    "background.save": async ({ data, name }) => (await backgrounds.save(data, name), null),
    "background.remove": () => (backgrounds.remove(), null),
    "wallpaper.info": () => ({ picture: backgrounds.has("dots"), models: pictures.models({ store }).filter((m) => m.kind === "openai-images").map((m) => ({ id: m.id, name: m.name })) }),
    "wallpaper.image": () => backgrounds.image("dots"),
    "wallpaper.save": async ({ data, name }) => (await backgrounds.save(data, name, "dots"), null),
    "wallpaper.remove": () => (backgrounds.remove("dots"), null),
    // Drawn into the dots' slot the way your own picture is kept; the person's press is their yes, as in the inspector's Picture pane.
    "wallpaper.draw": async ({ prompt, model }) => {
      if (drawing) throw new Error("A picture is already being drawn for the dots. Wait for it before asking for another.");
      drawing = true;
      try {
        const r = await pictures.drawOne({ store, keys: runtime.keys }, { prompt, model, size: "1536x1024" });
        // What sips can't read here came from the model, not from you: the sentence says so, rather than asking for a JPEG.
        await backgrounds.keep(r.bytes, r.kind, "dots").catch(() => {
          throw new Error(`${r.model} sent a picture Liner Code couldn't read, so nothing was kept.`);
        });
        return { model: r.model, ms: r.ms, ...(r.cost !== undefined ? { cost: r.cost } : {}) };
      } finally {
        drawing = false;
      }
    },
    "apps.open": async ({ path, app }) => (await openWith(path, app, env), null),
    "git.commit": async ({ threadId, message, paths: only }) => {
      const t = store.thread(threadId);
      idleOr(threadId, "Wait for the turn to finish before committing.");
      const cwd = cwdOf(threadId);
      const open = store.timeline(threadId).flatMap((x) => (x.kind === "checkpoint" && !x.reverted && !x.committed ? [x] : []));
      // Some of the files, when you picked: a rename takes its old path along.
      const picked = (f: FileChange) => !only?.length || only.includes(f.path);
      // Paths in the project's folder, as git reads them from here (an older checkpoint's from the repository's top).
      const prefix = await prefixOf(cwd);
      const paths = [...new Set(open.flatMap((x) => x.files.filter(picked).flatMap((f) => [f.path, ...(f.from ? [f.from] : [])].map((p) => local(p, prefix, f.rel)))))];
      if (!paths.length) throw new Error("Nothing to commit.");
      // A file made in one turn and gone by a later one is on no side of a commit, and git stops
      // at a path it can't find. What's only in HEAD (an agent's git rm) is staged already: add
      // can't find it, and commit can.
      const listed = async (...o: string[]) => new Set((await git(cwd, ["ls-files", "-z", ...o, "--", ...literal(paths)])).stdout.split("\0"));
      const [staged, committed] = [await listed(), await listed("--with-tree=HEAD")];
      const here = (p: string) => Boolean(lstatSync(join(cwd, p), { throwIfNoEntry: false }));
      const adding = paths.filter((p) => here(p) || staged.has(p));
      const going = paths.filter((p) => here(p) || staged.has(p) || committed.has(p));
      if (!going.length) throw new Error("Nothing to commit.");
      // Never with no paths: that would add the whole folder.
      if (adding.length) {
        const add = await git(cwd, ["add", "-A", "--", ...literal(adding)], "pressed");
        if (add.code !== 0) throw new Error(add.stderr.trim() || "git add failed.");
      }
      // The approved plan's title, or the first line of what you asked, says what the commit is.
      const items = store.timeline(threadId);
      const plan = [...items].reverse().find((x) => x.kind === "proposal" && x.state === "approved");
      const asked = items.find((x) => x.kind === "user");
      const line = (plan?.kind === "proposal" ? plan.title : asked?.kind === "user" ? (asked.shown?.text || asked.text).split("\n")[0] : t.title).trim();
      const subject = message ?? (line.length > 72 ? `${line.slice(0, 71).trimEnd()}…` : line);
      // Hooks and signing can take minutes, and nothing here can answer a prompt. What they say, all of it, is why it failed.
      // A name or email git doesn't know here (a server as it comes, a new computer) is filled in, as Land does.
      const c = await run("git", ["commit", "-m", subject, "--", ...literal(going)], { cwd, env: { ...env, ...(await signerOf(cwd, env)), GIT_TERMINAL_PROMPT: "0" }, input: "", timeout: 10 * 60_000, git: "pressed" });
      if (c.code !== 0) throw new Error(c.stderr.trim() || c.stdout.trim() || "The commit failed.");
      const sha = (await git(cwd, ["rev-parse", "--short", "HEAD"])).stdout.trim();
      // A turn is committed once all its files are; until then the committed ones wait in `done`,
      // so what's left to commit or undo is only the rest.
      for (const it of open) {
        const took = it.files.filter(picked);
        if (!took.length) continue;
        const left = it.files.filter((f) => !picked(f));
        const done = [...(it.done ?? []), ...took];
        store.putItem(threadId, left.length ? { ...it, files: left, done } : { ...it, files: done, done: undefined, committed: sha });
      }
      store.patchThread(threadId, { toReview: runtime.toReview(threadId) });
      return { sha, files: new Set(open.flatMap((x) => x.files.filter(picked).map((f) => f.path))).size };
    },

    "usage.summary": ({ days = 30, projectId }) => summarize(store, days, projectId),
    "usage.speed": ({ threadId }) => speedInsight(store, threadId),
    "keys.set": ({ provider, key }) => {
      if (x.server && (provider.startsWith("endpoint.") || provider === GO_KEY)) throw new Error("That key comes from your Mac: change it there.");
      const other = (key || undefined) !== runtime.keys.get(provider);
      if (key) runtime.keys.set(provider, key);
      else runtime.keys.delete(provider);
      // Pasted again or taken away: nothing is kept any more that doesn't open.
      runtime.stuckKeys.delete(provider);
      // What was checked with the key from before isn't told of this one.
      if (other) doctor.keyChanged(provider);
      store.emit({ type: "keys", keys: keyList() });
      // An endpoint's key decides whether it's ready.
      if (provider.startsWith("endpoint.")) void detect();
      // A connection's key reaches the sessions that have it.
      if (provider.startsWith("addon.") && runtime.addons?.get(provider.split(".")[1])?.enabled) void runtime.relink();
      return keyList();
    },
    // Vault (vault.ts): only the person's presses, here; no agent tool and no other computer reaches these.
    "vault.list": () => vaultOf().view(),
    // The three that may be the first thing Vault ever holds (vault.ts saving).
    "vault.add": (p) => vaultOf().saving(() => vaultOf().add(p)),
    "vault.replace": (p) => vaultOf().replace(p),
    "vault.update": (p) => vaultOf().update(p),
    "vault.remove": (p) => vaultOf().remove(p),
    "vault.answer": (p) => vaultOf().saving(() => vaultOf().answer(p, store.item(store.thread(p.threadId).id, p.itemId))),
    "vault.login.add": (p) => vaultOf().saving(() => (vaultOf().logins.add(p), vaultOf().view())),
    "vault.login.update": (p) => (vaultOf().logins.update(p), vaultOf().view()),
    "vault.login.remove": (p) => (vaultOf().logins.remove(p), vaultOf().view()),
    "vault.spot": (p) => vaultOf().spot(p),
    "vault.startOver": () => vaultOf().startOver(),
    "voucher.redeem": async ({ code }) => {
      const k = code?.trim();
      if (k) {
        // Liner Code's site says whether it's one of its vouchers: the code is all that's sent.
        const r = await fetch(`${VOUCHER.url}/usage`, { headers: { authorization: `Bearer ${k}` }, signal: AbortSignal.timeout(8000), redirect: "error" }).catch(() => null);
        if (!r) throw new Error("Liner Code's site didn't answer. Try again in a minute.");
        if (r.status === 401 || r.status === 403) throw new Error("That voucher isn't valid.");
        if (!r.ok) throw new Error(`Liner Code's site answered ${r.status}. Try again in a minute.`);
        runtime.keys.set(endpointKey(VOUCHER.id), k);
      } else runtime.keys.delete(endpointKey(VOUCHER.id));
      runtime.stuckKeys.delete(endpointKey(VOUCHER.id));
      store.emit({ type: "keys", keys: keyList() });
      const settings = store.setSettings({ voucher: Boolean(k) });
      syncProviders(settings, runtime.keys, runtime.promo, runtime.stuckKeys);
      void detect();
      return settings;
    },
    "endpoint.models": async (p) => {
      // Its levels are asked for beside its list, which never waits on them for long, nor fails with them.
      const listed = async (at: Pick<Endpoint, "url" | "protocol">, ask: Promise<string[]>): Promise<ListedModel[]> => {
        const [ids] = await Promise.all([ask, learnLevels([at], ask)]);
        return ids.map((id) => ((l) => ({ id, ...(l ? { efforts: l.map((x) => effortOf(x)) } : {}) }))(levelsSaid(at, id)));
      };
      if (!("id" in p)) return listed(p, endpointModels(p.url, p.protocol, p.key));
      // A saved one by its id alone: a key kept for one address is never sent to another that a call names.
      const e = (store.settings.endpoints ?? []).find((x) => x.id === p.id);
      if (!e) throw new Error("That API endpoint isn't on this computer any more.");
      const all = await listed(e, endpointModels(callsAt(e), e.protocol, runtime.keys.get(endpointKey(e.id))));
      // What was read of its models' sizes and levels is kept on it at once: a session opened after this goes by it, and the picker shows it.
      if (keepFacts()) void detect();
      return all;
    },

    "agents.save": ({ agents }) => {
      // Sessions of an agent you removed carry on with the model it ran on.
      const gone = new Map(store.agents.filter((a) => !agents.some((b) => b.id === a.id)).map((a) => [a.id, a.model]));
      const saved = store.setAgents(agents);
      if (gone.size) store.repairAgents(gone, store.standIn);
      // An agent that runs on another tool now: its sessions' old tool ends (runtime.retool).
      void runtime.retoolAll().catch(() => {});
      return saved;
    },
    "skills.list": ({ projectId }) => {
      const env = process.env;
      const file = (x: SkillInfo) => ({ ...x, path: join(x.path!, "SKILL.md") });
      const yours = skillsIn([join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "skills"), join(env.CODEX_HOME || join(homedir(), ".codex"), "skills")]).map(file);
      const root = projectId ? store.project(projectId).path : undefined;
      // A project's own skills are kept relative, so an agent finds the same one in each project that has it.
      const project = root ? skillsIn([join(root, ".claude", "skills"), join(root, ".codex", "skills")]).map((x) => ({ ...file(x), path: relative(root, join(x.path!, "SKILL.md")) })) : [];
      return { yours, project };
    },
    "settings.defaults": () => defaultSettings,
    "settings.restore": async ({ keys, was }) => {
      // Only a place's switches and choices: a name that isn't one (a list of accounts, a project's rules) is never emptied from here.
      if (!Array.isArray(keys) || keys.some((k) => !RESTORED.has(k))) throw new Error("That isn't a setting with a default to go back to.");
      const to: RestoredSettings = was ?? defaultSettings;
      const before = Object.fromEntries(keys.map((k) => [k, store.settings[k]])) as RestoredSettings;
      // Through settings.save, so each is checked and takes effect as it does when it is changed by hand; one the defaults have no word for goes unset.
      await handlers["settings.save"](Object.fromEntries(keys.filter((k) => k !== "outside").map((k) => [k, to[k]])) as RestoredSettings);
      // Let other apps in goes on or off here and not through settings.save, where switching it on by hand also forgets the terminal agents you turned
      // away: put back, by Undo or by itself, it lets in nobody who was kept out.
      if (keys.includes("outside")) {
        if (to.outside !== undefined && typeof to.outside !== "boolean") throw new Error("Other apps are let in or not.");
        store.setSettings({ outside: to.outside });
        x.outside?.apply();
      }
      if (keys.some((k) => k === "outside" || k === "mcpReach" || k === "mcpStdioLevel")) void x.mcp?.apply().catch((e) => console.error("[mcp]", e));
      return before;
    },
    "settings.save": (patch) => {
      // A server's endpoints are the ones the person's Mac lets its bots use (server.setModels), each with its key in the relay: a window's own list never takes their place.
      if (x.server) delete patch.endpoints;
      // A picture model's key goes only to an https address (or one on this Mac): refused before anything is kept.
      if (patch.pictures) for (const e of patch.pictures) pictures.checkEndpointUrl(e?.url);
      if (patch.openIn !== undefined && patch.openIn !== "code" && patch.openIn !== "design" && patch.openIn !== "security") throw new Error("Liner opens in Code, Design or Security.");
      if (patch.securityEndpoints !== undefined && (!Array.isArray(patch.securityEndpoints) || patch.securityEndpoints.some((e) => typeof e !== "string"))) throw new Error("securityEndpoints is a list of endpoint ids.");
      // Home's picker and a session started without an agent read it (startOf): only its forms are kept, and null clears it.
      if (patch.start !== undefined && patch.start !== null && !startIn(patch.start)) throw new Error('A new session starts as "pair", "best", "fast" or "@" and a model.');
      if (patch.start === null) patch.start = undefined;
      // The window's alone: a server's engine keeps none, since a name stays on the computer it was typed on.
      if (patch.name !== undefined) patch.name = x.server ? undefined : nameIn(patch.name);
      // One the app speaks; anything else is English.
      if (patch.language !== undefined) patch.language = languageOf(patch.language);
      // Home and the sidebar read it as on unless it is false, so only a yes or a no is kept.
      if (patch.carryOn !== undefined && typeof patch.carryOn !== "boolean") throw new Error("Carry on is on or off.");
      // It uses the plan with nobody there, so only a plain yes turns it on.
      if (patch.compactAhead !== undefined && typeof patch.compactAhead !== "boolean") throw new Error("Compact before the cache expires is on or off.");
      // Bots are shown unless it is false, so only a yes or a no is kept.
      if (patch.showBots !== undefined && typeof patch.showBots !== "boolean") throw new Error("Bots are shown in the sidebar or not.");
      if (patch.cliSecondLook !== undefined && typeof patch.cliSecondLook !== "boolean") throw new Error("The second look is on or off.");
      if (patch.maxActiveSubagents !== undefined && (!Number.isInteger(patch.maxActiveSubagents) || patch.maxActiveSubagents < 1 || patch.maxActiveSubagents > 8)) throw new Error("Parallel subagents must be a whole number from 1 to 8.");
      if (patch.swarmMaxActive !== undefined && patch.swarmMaxActive !== "auto" && (!Number.isInteger(patch.swarmMaxActive) || patch.swarmMaxActive < 1 || patch.swarmMaxActive > 4)) throw new Error('Workers at once must be "auto" or a whole number from 1 to 4.');
      if (patch.swarmHibernateSec !== undefined && (!Number.isInteger(patch.swarmHibernateSec) || patch.swarmHibernateSec < 0 || patch.swarmHibernateSec > 300)) throw new Error("Swarm hibernation delay must be a whole number of seconds from 0 to 300.");
      if (patch.swarmWorkspace !== undefined && patch.swarmWorkspace !== "share" && patch.swarmWorkspace !== "inherit") throw new Error('Swarm workspace must be "share" or "inherit".');
      if (patch.swarmWorkerModel !== undefined) {
        const ref = typeof patch.swarmWorkerModel === "string" ? patch.swarmWorkerModel.trim() : "";
        patch.swarmWorkerModel = !ref || ref === "same" ? undefined : ref;
      }
      if (patch.swarmReaderModel !== undefined) {
        const ref = typeof patch.swarmReaderModel === "string" ? patch.swarmReaderModel.trim() : "";
        patch.swarmReaderModel = !ref || ref === "same" ? undefined : ref;
      }
      if (patch.swarmReaderEffort !== undefined && patch.swarmReaderEffort !== "same" && patch.swarmReaderEffort !== "lower") throw new Error('Reader effort must be "same" or "lower".');
      // Where an app's sessions run: this Mac, or a computer paired now (computers.ts); null clears it to this Mac.
      if (patch.appSessionsOn !== undefined) {
        const on = patch.appSessionsOn as unknown;
        if (on === null) patch.appSessionsOn = undefined;
        else if (on !== "mac" && on !== "ask" && !(typeof on === "string" && x.computers?.list().some((c) => c.id === on))) throw new Error("Apps' sessions run on this Mac, on a computer paired with it, or where you say each time.");
      }
      // Where new sessions run and new bots live by default: a computer that is there now, or this one (null clears it).
      if (patch.newSessionsOn !== undefined) {
        const on = patch.newSessionsOn as string | null;
        if (on === null || on === "") patch.newSessionsOn = undefined;
        else if (!x.computers?.list().some((c) => c.id === on)) throw new Error("New sessions run on this Mac or on a computer you added.");
      }
      if (patch.newBotsOn !== undefined) {
        const on = patch.newBotsOn as string | null;
        if (on === null || on === "") patch.newBotsOn = undefined;
        else if (!(x.servers?.list({}) as RpcResult<"servers.list"> | undefined)?.servers.some((y) => y.id === on)) throw new Error("New bots live on this Mac or on a server you added.");
      }
      // The backup every bot has: a model a bot may run on, or none (null or "none" clears it).
      if (patch.botBackup !== undefined) patch.botBackup = patch.botBackup === null || patch.botBackup === "none" || patch.botBackup === "" ? undefined : botsOf().backup.check(String(patch.botBackup));
      checkScmPatch(patch);
      checkMcpPatch(patch);
      if (patch.botDefaults !== undefined && patch.botDefaults !== null) patch.botDefaults = checkBotDefaults(patch.botDefaults);
      pairSettings(patch as Record<string, unknown>);
      // Picked for a model as thread.compactAt offers it, and no other way: a size its tool can't take would be told to it all the same.
      delete patch.compactAt;
      // Always on's own (alwaysOn.on, off and set): which computers there are, and what the person was told, is asked there.
      delete patch.alwaysOn;
      // How much each model holds and which effort levels it takes is the engine's to know: it read them, where the page only has the ids that were picked.
      if (patch.endpoints) patch.endpoints = patch.endpoints.map((e) => withFacts(e, (store.settings.endpoints ?? []).find((x) => x.id === e.id)));
      if (patch.accounts) patch.accounts = patch.accounts.map((a) => ({ ...a, id: accountId(a.id) }));
      const settings = store.setSettings(patch);
      if ("swarmMaxActive" in patch) runtime.swarm.settingChanged();
      if (patch.hosts || patch.trackers) lists.forget();
      if (patch.outside !== undefined) x.outside?.apply();
      // Let in again: the terminal agents you turned away one by one are let in with the rest.
      if (patch.outside === true) x.mcp?.apps.unblockStdio();
      if (patch.outside !== undefined || patch.mcpReach !== undefined || patch.mcpOwnUrl !== undefined || patch.mcpStdioLevel !== undefined) void x.mcp?.apply().catch((e) => console.error("[mcp]", e));
      // A new or changed account or endpoint is a tool to find; a model id you added only changes the lists.
      if (patch.accounts || patch.endpoints) {
        syncProviders(settings, runtime.keys, runtime.promo, runtime.stuckKeys);
        void detect();
      } else if (patch.customModels) publish();
      // Turned on: it looks now rather than in six hours.
      if (patch.updateApp === "auto" || patch.updateTools === "auto") void updates.auto();
      if (patch.updateApp !== undefined) updates.modeChanged();
      return settings;
    },

    "updates.check": () => updates.check(),
    "updates.download": () => updates.download(),
    "updates.refused": () => updates.refused(),
    "updates.tool": ({ id }) => updates.updateTool(id),
    "updates.dismiss": ({ key }) => updates.dismiss(key),
    "updates.notes": (q) => updates.notes(q),
    "updates.picture": ({ version }) => updates.picture(version),
    "updates.notesSeen": ({ version }) => updates.notesSeen(version),

    "fs.files": ({ projectId, threadId, query, limit, folders }) => findFiles(threadId ? cwdOf(threadId) : store.project(projectId).path, query, limit, folders === true),
    "fs.tree": ({ projectId, threadId }) => tree(threadId ? cwdOf(threadId) : store.project(projectId).path),
    "fs.read": ({ threadId, path }) => readFile(cwdOf(threadId), path),
    // Only inside the session's folder, with links followed first, so a symlink can't reach out of it.
    "files.raw": ({ threadId, path }) => readInside(realpathSync(cwdOf(threadId)), path, { gone: "That file isn't there any more.", out: "That file is outside the session's folder.", cap: 10, big: "That file is over 10 MB, too big to preview.", ico: true }),
    "attachment.read": ({ path }) => {
      // Only what was attached to a message: inside the attachments folder, links followed first.
      const dir = join(store.home, "attachments");
      // Outside the folder is refused before anything is looked up, so it says nothing about other files.
      const asked = relative(dir, resolve(dir, path));
      if (!asked || outside(asked)) throw new Error("That file isn't an attachment.");
      if (!existsSync(dir)) throw new Error("That attachment isn't there any more.");
      return readInside(realpathSync(dir), path, { gone: "That attachment isn't there any more.", out: "That file isn't an attachment.", cap: 20, big: "That attachment is over 20 MB, too big to show." }, dir);
    },
    "git.status": ({ projectId, threadId }) => gitStatus(threadId ? cwdOf(threadId) : store.project(projectId).path),
    "git.sync": async ({ projectId, threadId, rebase }) => {
      if (threadId) idleOr(threadId, "Wait for the turn to finish before syncing.");
      const cwd = threadId ? cwdOf(threadId) : store.project(projectId).path;
      // A pull rewrites the files under any other session working in this folder, as a branch switch would.
      const other = busyIn(cwd, threadId);
      if (other) throw new Error(`"${other.title}" is working in this folder now. Wait for it to finish before pulling.`);
      const fetchedRes = await run("git", ["fetch", "--prune"], { cwd, env, timeout: 60000, git: "pressed" });
      if (fetchedRes.code !== 0) throw new Error(fetchedRes.stderr.trim().split("\n").pop() || "git fetch failed.");
      const before = await gitStatus(cwd);
      let pulled = false;
      if (before.behind > 0) {
        const pullArgs = rebase ? ["pull", "--rebase"] : ["pull", "--ff-only"];
        // A rebase writes your commits again, which git refuses with no name and email, as it does a commit.
        const r = await run("git", pullArgs, { cwd, env: rebase ? { ...env, ...(await signerOf(cwd, env)) } : env, timeout: 60000, git: "pressed" });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || "git pull failed.");
        pulled = true;
      }
      const after = await gitStatus(cwd);
      return { branch: after.branch, ahead: after.ahead, behind: after.behind, pulled };
    },
    "git.stash": async ({ projectId, threadId, action, message, ref }) => {
      if (threadId && action !== "list") idleOr(threadId, "Wait for the turn to finish before changing the stash.");
      const cwd = threadId ? cwdOf(threadId) : store.project(projectId).path;
      // Stashing takes every uncommitted file away, and popping puts others down: never under another session working here.
      const other = action !== "list" ? busyIn(cwd, threadId) : undefined;
      if (other) throw new Error(`"${other.title}" is working in this folder now. Wait for it to finish before changing the stash.`);
      let output: string | undefined;
      const full = threadId ? store.thread(threadId).access === "full" : false;
      if (action !== "list") await noFilters(cwd, full, "The stash");
      const whose = full ? "full" : undefined;
      if (action === "push") {
        const args = ["stash", "push", "-u", ...(message?.trim() ? ["-m", message.trim()] : [])];
        const r = await run("git", args, { cwd, env, timeout: 30000, git: whose });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || "git stash push failed.");
        output = r.stdout.trim() || undefined;
      } else if (action === "pop") {
        if (ref && !/^stash@\{\d+\}$/.test(ref)) throw new Error("That isn't a valid stash reference.");
        const args = ["stash", "pop", ...(ref ? [ref] : [])];
        const r = await run("git", args, { cwd, env, timeout: 30000, git: whose });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || "git stash pop failed.");
        output = r.stdout.trim() || undefined;
      }
      const list = await run("git", ["stash", "list", "--format=%gd%x1f%gs"], { cwd, env, timeout: 15000 });
      const stashes = list.code === 0
        ? list.stdout.split("\n").filter(Boolean).map((line) => {
            const [r, msg] = line.split("\x1f");
            return { ref: r ?? "", message: msg ?? "" };
          }).filter((s) => s.ref)
        : [];
      return { stashes, ...(output ? { output } : {}) };
    },
    "git.prs": async ({ projectId, query }) => {
      const p = store.project(projectId);
      if (!p.git) return [];
      const cached = prCache.get(projectId);
      let items = cached && Date.now() - cached.at < 30_000 ? cached.items : null;
      if (!items) {
        const gh = which("gh", env);
        if (!gh) return [];
        const r = await run(gh, ["pr", "list", "--limit", "25", "--json", "number,title,headRefName,url"], { cwd: p.path, env, timeout: 10_000 });
        if (r.code !== 0) return [];
        try {
          const parsed = JSON.parse(r.stdout) as { number?: number; title?: string; headRefName?: string; url?: string }[];
          items = parsed
            .filter((x): x is { number: number; title: string; headRefName?: string; url?: string } => typeof x.number === "number" && typeof x.title === "string")
            .map((x) => ({ number: x.number, title: x.title, branch: x.headRefName ?? "", url: x.url ?? "" }));
          prCache.set(projectId, { at: Date.now(), items });
        } catch {
          return [];
        }
      }
      const q = (query ?? "").trim().toLowerCase();
      if (!q) return items.slice(0, 10);
      return items.filter((x) => String(x.number).includes(q) || x.title.toLowerCase().includes(q) || x.branch.toLowerCase().includes(q)).slice(0, 10);
    },

    "groups.save": ({ groups }) => store.setGroups(groups),

    "project.scratch": async () => {
      // A folder for quick tasks with no project, kept as a Git repo so every turn can be undone. It is named "No project";
      // the folder keeps the name it was made with (Scratch), so the sessions already in it stay where
      // they are, and one that was listed as "Scratch" before takes the new name here.
      const dir = join(store.home, "Scratch");
      await seedRepo(dir, { "README.md": "# No project\n\nQuick tasks with no project of their own.\n" }, "No project");
      const p = await addProject(dir, NO_PROJECT);
      return p.name === "Scratch" ? store.putProject({ ...p, name: NO_PROJECT }) : p;
    },

    "compare.start": async ({ projectId, text, files, models, effort, access, fast }) => {
      const project = store.project(projectId);
      if (!project.git || (await git(project.path, ["rev-parse", "--verify", "-q", "HEAD"])).code !== 0) throw new Error("Comparing models needs a Git project with at least one commit: each one works in a worktree of its own.");
      if (models.length < 2) throw new Error("Pick at least two to compare.");
      const id = uid("cmp");
      const base = (await git(project.path, ["rev-parse", "HEAD"])).stdout.trim();
      const made: Thread[] = [];
      for (const m of models.slice(0, 4)) {
        // "@claude:claude-sonnet-5-5" reads as "Sonnet 5.5"; an agent by its name.
        const ref = m.startsWith("@") ? splitModel(m.slice(1)) : null;
        const label = ref ? (detected.find((p) => p.id === ref.provider)?.models.find((x) => x.id === ref.model)?.label ?? (ref.model === "default" || !ref.model ? (detected.find((p) => p.id === ref.provider)?.label ?? ref.provider) : ref.model)) : store.agent(m).name;
        const t = await handlers["thread.create"]({ projectId, agent: m, effort, access, ...fastFor(fast, ref ?? splitModel(store.agent(m).model)), worktree: true, title: `${titleFrom(text)} · ${label}` });
        made.push(store.patchThread(t.id, { compare: { id, base } }));
      }
      for (const t of made) {
        const c = withContext(t, text, files);
        // Each starts once its new worktree is set up, as a message sent there would (thread.send).
        void (setups.get(t.id) ?? Promise.resolve()).then(() => runtime.send(t.id, c.text, "queue", undefined, c.files)).catch((e) => keepMessage(t.id, text, files, undefined, `That didn't start: ${String(e?.message ?? e)}.`));
      }
      return made;
    },
    "compare.keep": async ({ threadId }) => {
      const t = store.thread(threadId);
      if (!t.compare || !t.worktree) throw new Error("That session isn't part of a comparison.");
      const project = store.project(t.projectId);
      const now = await capture(t.worktree.root ?? t.worktree.path, `${threadId}/keep`, { whose: "pressed" });
      if (!now) throw new Error("Couldn't read that session's changes.");
      const diff = await run("git", ["diff", "--binary", ...PATCH, t.compare.base, now], { cwd: t.worktree.root ?? t.worktree.path, maxBuffer: 256 * 1024 * 1024, timeout: 120000 });
      // Cut short by its limits, what's read would apply as far as it goes and look kept.
      if (diff.code !== 0) throw new Error(`Couldn't read that session's changes: ${diff.stderr.trim().split("\n").pop() || "git stopped."}`);
      const patch = diff.stdout;
      const files = (patch.match(/^diff --git /gm) ?? []).length;
      if (!files) throw new Error("That one didn't change anything.");
      const top = (await git(project.path, ["rev-parse", "--show-toplevel"])).stdout.trim() || project.path;
      const applied = await run("git", ["apply", "--3way", "--whitespace=nowarn", "-"], { cwd: top, input: patch, env, git: "pressed" });
      if (applied.code !== 0) throw new Error(applied.stderr.trim().split("\n").pop() || "The changes didn't apply to this checkout.");
      // The others are put away, as archiving each would: a turn still running stops, and their shells
      // and servers go. Their worktrees stay until you delete them.
      for (const o of store.threads.filter((x) => x.compare?.id === t.compare!.id && x.id !== t.id)) {
        void runtime.closeThread(o.id, `You kept another take of this comparison (${t.title})`).catch(() => {});
        leftBehind(o.id);
        store.patchThread(o.id, { archived: true });
      }
      store.patchThread(t.id, { done: true, unread: false });
      return { files };
    },

    // The prompt check (precheck.ts): as you type (no model), on Send (the quick model, three seconds at most), and its split.
    "precheck.draft": ({ text, threadId }) => {
      if (store.settings.precheck === false || typeof text !== "string") return null;
      if (threadId) return runtime.precheckDraft(threadId, text);
      // Home: a draft that would start a session, so only the split applies; Home doesn't ask in Workshop or a design.
      return draftCheck({ text, first: true });
    },
    "precheck.send": ({ threadId, text }) => (typeof text === "string" ? runtime.precheckSend(threadId, text) : null),
    /*
      Several tasks, one session each, as Compare starts its takes: a worktree of its own for each from the same commit, with
      the same tool, model, effort and access, Fast where the chip said it. A session's first message keeps the first task for itself, where it is; Home's
      draft starts them all. Each task goes as that session's first message.
    */
    "precheck.split": async ({ projectId, threadId, text, tasks, agent, sidekick, model, effort, effortAlone, fast, access, mode, tuning, sidekickEffort, review }) => {
      const project = store.project(projectId);
      // The tasks are read again from the draft as it is now: words changed since the last check split as they now read, or not at all.
      const read = typeof text === "string" ? tasksOf(text.trim()) : undefined;
      if (read === null) throw new Error("The draft doesn't read as separate tasks any more, so it wasn't split.");
      const list = (read ?? (Array.isArray(tasks) ? tasks : [])).map((x) => String(x).trim()).filter(Boolean).slice(0, 6);
      if (list.length < 2) throw new Error("There's nothing to split.");
      const here = threadId ? store.thread(threadId) : undefined;
      if (here && (here.turns > 0 || runtime.isRunning(here.id) || store.timeline(here.id).some((x) => x.kind === "user"))) throw new Error("Only a session's first message can be split.");
      // From the commit the draft's folder is on: a session in a worktree splits from that worktree's HEAD, not the project's.
      const where = here ? cwdOf(here.id) : project.path;
      const head = project.git ? await git(where, ["rev-parse", "--verify", "-q", "HEAD"]) : null;
      const base = head?.code === 0 ? head.stdout.trim() : "";
      if (!base) throw new Error("Splitting needs a Git project with at least one commit: each task works in a worktree of its own.");
      // Each task starts as soon as its session is made, so a failure partway doesn't take back what started: it answers with
      // what was made and the tasks left, and the composer keeps only those (Precheck.tsx), so nothing starts twice.
      if (here) void handlers["thread.send"]({ id: here.id, text: list[0] });
      const rest = here ? list.slice(1) : list;
      const quick = fast ? fastFor(fast, splitModel(model ?? store.agent(agent).model)) : {};
      const made: Thread[] = [];
      for (const [i, task] of rest.entries()) {
        try {
          const t = await handlers["thread.create"]({ projectId, agent, sidekick, model, effort, effortAlone, ...quick, access, mode, tuning, sidekickEffort, review, worktree: true, base, title: titleFrom(task) });
          made.push(t);
          void handlers["thread.send"]({ id: t.id, text: task });
        } catch (e) {
          return { made, left: rest.slice(i), why: String((e as Error)?.message ?? e) };
        }
      }
      return { made, left: [] };
    },

    "swarm.get": ({ threadId }) => runtime.swarm.snapshot(threadId),
    "swarm.enable": ({ threadId, enabled, mode, preset, title, maxActive, hibernateSec }) => runtime.swarm.enable(threadId, { enabled, mode, preset, title, maxActive, hibernateSec }),
    "swarm.config": ({ threadId, maxActive, hibernateSec, stallMonitor, title }) => runtime.swarm.updateConfig(threadId, { maxActive, hibernateSec, stallMonitor, title }),
    "swarm.post": ({ threadId, text, channel }) => runtime.swarm.post(threadId, { from: "you", text, channel, kind: "user" }).snapshot,
    "swarm.addWorker": async ({ threadId, name, role, model, workspace, mode, channels, brief, parent, canDelegate, n, tasks, fork, audit, of }) => (await runtime.swarm.addWorkers(threadId, { name, role, model, workspace, mode, channels, brief, parent, canDelegate, n, tasks, fork, audit: audit === true, of })).snapshot,
    "swarm.swapModel": ({ threadId, name, model, reason }) => runtime.swarm.swapModel(threadId, name, model, reason),
    "swarm.wake": ({ threadId, name, note }) => runtime.swarm.wake(threadId, name, note),
    "swarm.hibernate": ({ threadId, name }) => runtime.swarm.hibernate(threadId, name),
    "swarm.killWorker": ({ threadId, name }) => runtime.swarm.killWorker(threadId, name),
    "swarm.gather": ({ threadId }) => runtime.swarm.gather(threadId),
    "swarm.stopAll": ({ threadId }) => runtime.swarm.stopAllWorkers(threadId, false) ?? runtime.swarm.snapshot(threadId)!,
    "swarm.resume": ({ threadId }) => runtime.swarm.resume(threadId),

    "term.open": ({ threadId, cols, rows, command, title }) => x.terms.open(cwdOf(threadId), cols, rows, command, threadId, title),
    "term.attach": ({ id }) => x.terms.attach(id),
    "term.list": ({ threadId }) => x.terms.list(threadId),
    "term.write": ({ id, data }) => (x.terms.write(id, data), null),
    "term.resize": ({ id, cols, rows }) => (x.terms.resize(id, cols, rows), null),
    "term.clear": ({ id }) => (x.terms.clear(id), null),
    "term.close": ({ id }) => (x.terms.close(id), null),

    "pr.status": async ({ threadId }) => {
      const t = store.thread(threadId);
      const cwd = cwdOf(threadId);
      const gh = await ghState(cwd, env);
      const branch = await branchFor(threadId);
      const base = await mainBranch(cwd);
      const ahead = base ? Number((await git(cwd, ["rev-list", "--count", `${base}..HEAD`])).stdout.trim()) || 0 : 0;
      if (gh.state !== "ready" || !branch) return { pr: null, branch, ahead, gh: gh.state, detail: gh.detail };
      const pr = await prFor(cwd, branch, env);
      // Its checks come with it (prChecksOf), so the session's row says how they stand as of this read; running, when they
      // were first read so is kept, which bounds how long the minute's watch follows them (watch.ts).
      const checks = pr ? keptSince(t.pr?.number === pr.number ? t.pr.checks : undefined, prChecksOf(pr.checks)) : undefined;
      const named = prTitle(pr?.title);
      if (pr) store.readPr(threadId, { number: pr.number, url: pr.url, state: pr.state, ...(checks ? { checks } : {}), ...(named ? { title: named } : {}) });
      return { pr, branch, ahead, gh: "ready" };
    },
    "pr.test": ({ threadId, itemId }) => runtime.prTest(threadId, itemId),
    "pr.picture": async ({ threadId }) => {
      const t = store.thread(threadId);
      const cwd = cwdOf(threadId);
      const branch = await branchFor(threadId) ?? "HEAD";
      const ref = (await mainBranch(cwd)) ?? "main";
      // What reached the base on GitHub, looked for at most once a minute per project.
      const name = ref.replace(/^origin\//, "");
      const key = `${t.projectId}:${name}`;
      if (Date.now() - (fetched.get(key) ?? 0) > 60_000) {
        fetched.set(key, Date.now());
        await run("git", ["fetch", "--quiet", "origin", name], { cwd, env, timeout: 30000 }).catch(() => null);
      }
      const remote = (await git(cwd, ["rev-parse", "--verify", "-q", `origin/${name}`])).code === 0;
      return { branch, base: name, ...(await picture(cwd, remote ? `origin/${name}` : name)) };
    },
    "git.message": ({ threadId }) => written(threadId, "message", async (signal) => {
      const t = store.thread(threadId);
      const cwd = cwdOf(threadId);
      const open = store.timeline(threadId).flatMap((x) => (x.kind === "checkpoint" && !x.reverted && !x.committed ? [x] : []));
      const prefix = await prefixOf(cwd);
      const paths = [...new Set(open.flatMap((x) => x.files.map((f) => local(f.path, prefix, f.rel))))];
      if (!paths.length) throw new Error("Nothing to commit.");
      const diff = (await run("git", ["diff", "--relative", ...PATCH, "-U2", "HEAD", "--", ...literal(paths)], { cwd, timeout: 30000 })).stdout || (await run("git", ["diff", "--relative", ...PATCH, "--cached", "-U2", "--", ...literal(paths)], { cwd, timeout: 30000 })).stdout;
      const by = runtime.writerFor(t);
      // A few lines of text: three minutes is plenty, and a model that never answers says so rather than spinning for good.
      signal.throwIfAborted();
      const out = await runtime.quiet(threadId, by, cwd, writePrompt("commit", asksOf(threadId), diff, paths) + commitStyleNote(store.settings), signal, "reviewer", 3 * 60_000);
      const m = /<message>([\s\S]*?)<\/message>/.exec(out)?.[1]?.trim() || out.trim().split("\n\n")[0];
      if (!m) throw new Error("The model didn't write a message.");
      return { message: m, by };
    }),
    "pr.draft": ({ threadId }) => written(threadId, "draft", async (signal) => {
      const t = store.thread(threadId);
      const cwd = cwdOf(threadId);
      const base = await mainBranch(cwd);
      const mb = base ? (await git(cwd, ["merge-base", "HEAD", base])).stdout.trim() : "";
      const [diff, log] = await Promise.all([run("git", ["diff", ...PATCH, "-U2", mb || "HEAD~1", "HEAD"], { cwd, timeout: 30000 }), run("git", ["log", "--format=- %s", `${mb || "HEAD~1"}..HEAD`], { cwd, timeout: 15000 })]);
      // What the session checked: the commands it ran that passed, like the tests.
      const checks = store.timeline(threadId).flatMap((x) => (x.kind === "tool" && x.toolKind === "exec" && x.status === "done" && /test|lint|check|build|tsc/i.test(x.title) ? [x.title.replace(/^Run /, "")] : []));
      const by = runtime.writerFor(t);
      signal.throwIfAborted();
      const out = await runtime.quiet(threadId, by, cwd, writePrompt("pr", asksOf(threadId), diff.stdout, [], log.stdout, [...new Set(checks)].slice(0, 8)) + prTemplateNote(store.settings, cwd), signal, "reviewer", 3 * 60_000);
      const title = /<title>([\s\S]*?)<\/title>/.exec(out)?.[1]?.trim();
      const body = /<body>([\s\S]*?)<\/body>/.exec(out)?.[1]?.trim();
      if (!title) throw new Error("The model didn't write a title.");
      return { title, body: body ?? "", by };
    }),
    "writer.cancel": ({ threadId, kind }) => {
      writing.get(`${threadId}:${kind}`)?.abort();
      return null;
    },
    "pr.create": async ({ threadId, title, body, draft, base: baseArg, reviewers, labels }) => {
      const cwd = cwdOf(threadId);
      const branch = await branchFor(threadId);
      if (!branch) throw new Error("This session isn't on a branch.");
      const base = await mainBranch(cwd);
      if (base && base.replace(/^origin\//, "") === branch) throw new Error(`This session works on ${branch} itself. Start it in a worktree to open a pull request from a branch of its own.`);
      const pr = await prCreate(cwd, branch, { title, body, draft, base: baseArg, reviewers, labels }, env);
      // A new pull request shows on the Pull requests page at once, not when the kept list runs out.
      lists.forget(store.thread(threadId).projectId);
      const checks = keptSince(undefined, prChecksOf(pr.checks));
      const named = prTitle(pr.title);
      store.patchThread(threadId, { pr: { number: pr.number, url: pr.url, state: pr.state, ...(checks ? { checks } : {}), ...(named ? { title: named } : {}) } });
      return pr;
    },
    "pr.list": async ({ projectId }) => {
      const cwd = store.project(projectId).path;
      const gh = await ghState(cwd, env);
      if (gh.state !== "ready") return { prs: [], gh: gh.state, detail: gh.detail };
      const prs = (await prList(cwd, env)).map((p) => ({ ...p, threadId: store.threads.find((t) => t.projectId === projectId && (t.pr?.number === p.number || t.worktree?.branch === p.head))?.id }));
      return { prs, gh: "ready" };
    },
    "pr.merge": async ({ projectId, number, method, deleteBranch }) => {
      // None picked: Settings › Source control's default merge method.
      await prMerge(store.project(projectId).path, number, env, { method: mergeMethodFor(store.settings, method), deleteBranch });
      // The Pull requests page's next read finds it merged, and the issues it closed closed, rather than the kept list.
      lists.forget(projectId);
      return null;
    },
    "worklists.prs": (q) => lists.prs(store, q ?? {}),
    "worklists.issues": (q) => lists.issues(store, q ?? {}),
    "worklists.pr": ({ projectId, number }) => lists.pr(store, projectId, number),
    "worklists.issue": ({ projectId, key }) => lists.issue(store, projectId, key),
    "worklists.checks": async ({ projectId, number }) => ({ checks: await lists.checks(store, projectId, number) }),
    "worklists.checkLog": async ({ projectId, number, check }) => ({ log: await lists.checkLog(store, projectId, number, String(check ?? "")) }),
    "worklists.comments": (t) => lists.comments(store, t),
    "worklists.comment": async ({ body, ...t }) => (await lists.comment(store, t, body), null),
    "worklists.review": async ({ projectId, number, event, body }) => (await lists.review(store, projectId, number, event, body), null),
    "worklists.runners": ({ projectId }) => lists.runners(store, projectId),
    "worklists.moveChecks": ({ projectId, picks }) => lists.moveChecks(store, projectId, picks),
    "sourcecontrol.scan": (p) => scm.scan(p?.force === true),
    "sourcecontrol.setToken": async ({ id, token }) => {
      if (id !== "bitbucket" && id !== "linear") throw new Error("Liner keeps a key for Bitbucket or Linear only.");
      const tool = await scm.setToken(id, token);
      lists.forget();
      store.emit({ type: "keys", keys: keyList() });
      return tool;
    },
    "sourcecontrol.clearToken": ({ id }) => {
      if (id !== "bitbucket" && id !== "linear") throw new Error("Liner keeps a key for Bitbucket or Linear only.");
      scm.clearToken(id);
      lists.forget();
      store.emit({ type: "keys", keys: keyList() });
      return null;
    },
    "ports.list": ({ threadId }) => (threadId ? listeningPorts(env, mine(threadId)) : listeningPorts(env)),
    "ports.stop": ({ threadId, port }) => stopServers(env, mine(threadId), { port }),
    "launch.list": ({ threadId }) => launcher().list(threadId),
    // A press of Run or Restart: an entry nobody said yes to comes back with what it would run, and runs on `allow`.
    "launch.start": ({ threadId, name, allow }) => launcher().press(threadId, name, { allow }),
    "launch.stop": ({ threadId, name }) => launcher().stop(threadId, name),
    "launch.restart": ({ threadId, name, allow }) => launcher().press(threadId, name, { allow, again: true }),
    "launch.seen": ({ threadId }) => (x.launch?.seen(threadId), null),
    "browser.proxy": async ({ port }) => ({ url: await x.proxies.url(port) }),
    "browser.files": async ({ threadId, path }) => {
      const root = cwdOf(threadId);
      return { url: await x.proxies.files(root), path: pagePath(root, path ?? ""), pages: htmlPages(root) };
    },
    "agent.browser.reply": ({ id, ok, value, error }) => (x.tools?.reply(id, ok, value, error), null),

    "design.list": ({ threadId }) => designs(threadId).list(threadId),
    "design.read": async ({ threadId, design, version }) => ({ ...designs(threadId).read(threadId, design, version), url: await x.proxies.files(cwdOf(threadId)) }),
    "design.save": ({ threadId, title, html, design, size }) => designs(threadId).show(threadId, { title, html, design, size }).item,
    "design.restore": ({ threadId, design, version }) => designs(threadId).restore(threadId, design, version),
    "design.built": ({ threadId, design, version }) => designs(threadId).built(threadId, design, version),
    "design.watch": ({ threadId, on }) => (x.designs?.watch(threadId, on), null),

    // Starting a design (design-start.ts): on its own, or in a project.
    "design.new": (p) => thenLibrary(() => start.newDesign(startHost, p)),
    "design.all": () => start.allDesigns(startHost),
    "library.list": () => shelf().list(),
    "library.read": ({ id }) => shelf().read(id),
    "library.seen": ({ id }) => shelf().seen(id),
    "library.start": ({ id, allow }) => shelf().start(id, allow),
    "library.stop": ({ id }) => shelf().stop(id),
    "library.shot": ({ id, png }) => shelf().shot(id, png),
    "library.picture": ({ id, part }) => shelf().picture(id, part),
    "library.pictured": ({ id, part, jpg, at }) => shelf().pictured(id, jpg, at, part),
    "library.open": ({ id }) => shelf().open(id),
    "library.change": ({ id, text }) => shelf().change(id, text),
    "design.attach": (p) => thenLibrary(() => start.attachDesign(startHost, p)),
    "design.rename": (p) => thenLibrary(() => start.renameDesign(startHost, p)),
    "design.remove": (p) => thenLibrary(() => start.removeDesignFile(startHost, p)),
    "design.unremove": (p) => thenLibrary(() => start.unremoveDesignFile(startHost, p)),
    "design.discard": (p) => thenLibrary(() => start.discardDesign(startHost, p)),

    // Liner Design, one line per module: each fills in its own handlers.
    ...canvas.rpc(design),
    ...lean.rpc(design),
    ...buildlinks.rpc(design),
    ...pictures.rpc(design),
    ...iconSets.rpc(design, runtime),

    // Liner Security (security.ts), and the parts it calls through to.
    ...security.rpc(secure),

    "device.list": () => devices(env),
    "device.boot": async ({ udid }) => (await boot(udid, env), null),
    "device.shot": async ({ udid }) => ({ png: await screenshot(udid, env) }),
    "device.appearance": async ({ udid, mode }) => (await appearance(udid, mode, env), null),
    "device.log": ({ udid, filter, on }) => (x.logs.set(udid, on, filter), null),

    "routine.save": ({ routine }) => x.routines.put(routine),
    "routine.remove": ({ id }) => (x.routines.remove(id), null),
    // Switched off (contracts, ROUTINES_ON): nothing starts a run, by hand or as a test.
    "routine.run": ({ id }) => (ROUTINES_ON ? x.routines.fire(id, "You ran it by hand") : routinesOff()),
    "routine.test": ({ id, number }) => (ROUTINES_ON ? x.routines.test(id, number) : routinesOff()),
    "routine.stop": ({ runId }) => (x.routines.stopRun(runId), null),
    // Bots (bots.ts): none where the engine runs without them (headless).
    "bots.create": (p) => botsOf().create(p),
    "bots.update": (p) => botsOf().update(p),
    "bots.hello": (p) => botsOf().sayHello(p),
    "bots.makeMain": (p) => botsOf().main.make(p),
    "bots.pickModel": (p) => botsOf().main.pickModel(p),
    "bots.answerProposal": (p) => botsOf().main.answer(p),
    "bots.answerModel": (p) => botsOf().main.answerModel(p),
    "bots.undoJob": (p) => botsOf().undoJob(p),
    // One that moved to a server is that server's to delete. Once it is gone there, its frozen copy here goes with the same press.
    "bots.remove": async (p) => {
      const b = store.bots.find((y) => y.id === p.id && !y.retired);
      // One that was made on a server, and is in this Mac's backups alone.
      if (!b && (await x.servers?.removeBackup?.(String(p.id)))) return null;
      if (b?.lives?.state !== "gone" || !x.servers) return botsOf().remove(p);
      const on = b.lives;
      // Its server is in the list no more: nobody is left to ask.
      if (x.servers.has && !x.servers.has(on.on)) return botsOf().removeCopy(b.id);
      const there = await Promise.resolve(x.servers.bots({ id: on.on })).catch((e: unknown) => {
        throw new Error(`${on.name} can't say now whether ${b.name} is still there: ${e instanceof Error ? e.message : String(e)} If ${on.name} is gone for good, forget it in Where bots live.`);
      });
      if (there.some((y) => y.id === b.id)) throw new Error(livesWords(b));
      return botsOf().removeCopy(b.id);
    },
    // The person's Bots list (bot-folders.ts): only their presses, here; no agent tool reaches these.
    "bots.hide": (p) => botsOf().folders.hide(p),
    "bots.folder.add": (p) => botsOf().folders.add(p),
    "bots.folder.update": (p) => botsOf().folders.update(p),
    "bots.folder.order": (p) => botsOf().folders.order(p),
    "bots.folder.remove": (p) => botsOf().folders.remove(p),
    "bots.folder.put": (p) => botsOf().folders.put(p),
    "bots.memory": (p) => botsOf().memory(p),
    "bots.forget": (p) => botsOf().forget(p),
    "bots.undoMemory": (p) => botsOf().undoMemory(p),
    // Its skills, files and the rest of its settings, a copy to share and Import bots (bot-kit.ts): the person's presses.
    "bots.skills": (p) => botsOf().kit.skills(p),
    "bots.saveSkill": (p) => botsOf().kit.saveSkill(p),
    "bots.setSkill": (p) => botsOf().kit.setSkill(p),
    "bots.undoSkill": (p) => botsOf().kit.undoSkill(p),
    "bots.removeSkill": (p) => botsOf().kit.removeSkill(p),
    "bots.giveSkill": (p) => botsOf().kit.giveSkill(p),
    "bots.foundSkills": (p) => botsOf().kit.foundSkills(p),
    "bots.takeSkill": (p) => botsOf().kit.takeSkill(p),
    "bots.lookUp": (p) => botsOf().kit.lookUp(p),
    "bots.answerTool": (p) => botsOf().installs.answer(p),
    "bots.answerSkill": (p) => botsOf().kit.answerSkill(p),
    "bots.saveMemory": (p) => botsOf().kit.saveMemory(p),
    "bots.files": (p) => botsOf().kit.files(p),
    "bots.addFile": (p) => botsOf().kit.addFile(p),
    "bots.removeFile": (p) => botsOf().kit.removeFile(p),
    "bots.freshChat": (p) => botsOf().kit.freshChat(p),
    "bots.share": (p) => botsOf().kit.share(p),
    "bots.importFound": () => botsOf().kit.importFound(),
    "bots.importRead": (p) => botsOf().kit.importRead(p),
    "bots.importFile": (p) => botsOf().kit.importFile(p),
    "bots.importMake": (p) => botsOf().kit.importMake(p),
    "bots.importMemory": (p) => botsOf().kit.importMemory(p),
    "bots.addMemory": (p) => botsOf().kit.addMemory(p),
    "bots.stopTask": (p) => botsOf().stopTask(p),
    "bots.landing": (p) => botsOf().landing(p),
    "bots.land": (p) => botsOf().land(p),
    // Plans in bots' own chats, and Stop and Go on for what goes between bots there (bot-plan.ts, bot-asks.ts): only the person's presses, no agent tool.
    "bots.plan.row": (p) => botsOf().plans.row(p),
    "bots.plan.facts": (p) => botsOf().plans.facts(p),
    "bots.plan.start": (p) => botsOf().plans.start(p),
    "bots.plan.later": (p) => botsOf().plans.later(p),
    "bots.plan.again": (p) => botsOf().plans.again(p),
    "bots.plan.toHelper": (p) => botsOf().plans.toHelper(p),
    "bots.talk.stop": (p) => botsOf().asks.stop(p),
    "bots.talk.goOn": (p) => botsOf().asks.goOn(p),
    // Group chats (bot-groups.ts): only the person's presses, here; no agent tool reaches these.
    "bots.addRoutine": (p) => botsOf().wakes.addRoutine(p),
    "bots.updateRoutine": (p) => botsOf().wakes.updateRoutine(p),
    "bots.removeRoutine": (p) => botsOf().wakes.removeRoutine(p),
    "bots.runRoutine": (p) => botsOf().wakes.runRoutine(p),
    "bots.answerRoutine": (p) => botsOf().wakes.answerRoutine(p),
    "bots.dropWait": (p) => botsOf().wakes.dropWait(p),
    "bots.away": (p) => botsOf().wakes.away(p),
    "bots.endWait": (p) => botsOf().wakes.endWait(p),
    // What keeps bots in hand (contracts/src/bot-safety.ts), the person's own presses.
    "bots.pauseAll": async ({ on }) => {
      const bots = botsOf();
      if (typeof on !== "boolean") throw new Error("Pause all bots is on or off.");
      // Bots on your servers are paused there too, those that moved and those made there, which this engine has no record of: every
      // server that listed a bot, and any that answers, as one may have been made there since. A server that doesn't answer is named,
      // never passed over; one out of reach that never had a bot isn't. A bot on its way there or back counts: it may be awake there next.
      const list = x.servers?.list({}) as RpcResult<"servers.list"> | undefined;
      const there = new Map(store.bots.flatMap((b) => (!b.retired && b.lives && b.lives.on !== "mac" ? [[b.lives.on, b.lives.name] as const] : [])));
      for (const s of list?.servers ?? []) if (s.bots?.length || list!.links[s.id]?.state === "connected") there.set(s.id, s.name);
      // Whoever heard the pause hears the end of it, whatever its bots are by now.
      if (!on) for (const s of bots.pause.told) if (list?.servers.some((y) => y.id === s.id)) there.set(s.id, s.name);
      if (on) bots.pause.pause();
      else bots.pause.resume();
      const missed = await bots.pause.tellServers(on, [...there].map(([id, name]) => ({ id, name })));
      if (!on && missed.length) throw new Error(`The bots here go on. ${missed.join(" and ")} didn't answer, so bots there are still paused: Liner tells ${missed.length === 1 ? "it" : "them"} to resume as soon as ${missed.length === 1 ? "it" : "they"} can be reached.`);
      return bots.pause.state ?? null;
    },
    "bots.tryAgain": (p) => botsOf().stuck.again(p),
    "bots.lookAgain": (p) => botsOf().lookAgain(p),
    "bots.hold": (p) => botsOf().holds.press(p),
    "bots.backup": (p) => botsOf().backup.set(p),
    "bots.backups": (p) => botsOf().backup.choices(p),
    "bots.testCheck": (p) => botsOf().wakes.test(p),
    "bots.capAnswer": (p) => botsOf().wakes.capAnswer(p),
    "bots.selfPause": (p) => botsOf().wakes.selfPause(p),
    "bots.planShares": ({ id }) => {
      const b = store.bots.find((y) => y.id === id && !y.retired);
      if (!b) throw new Error("There's no such bot.");
      return planShares(store, b, limits.get((/^@([\w.-]+):/.exec(agentNow(b))?.[1] ?? "") as ProviderId));
    },
    // Customers on Telegram (telegram/telegram.ts), and what a bot knows for them (telegram/knowledge.ts): only the person's presses in
    // this window, here; no agent tool, outside app, panel or add-on reaches these. Each is refused for a bot that lives on another
    // computer, which answers its own.
    "telegram.connect": (p) => botsOf().telegram.connect(p),
    "telegram.look": (p) => botsOf().telegram.look(p),
    "telegram.update": (p) => botsOf().telegram.update(p),
    "telegram.disconnect": (p) => botsOf().telegram.disconnect(p),
    "telegram.later": (p) => botsOf().telegram.later(p),
    "telegram.customers": (p) => botsOf().telegram.customers(p),
    "telegram.chat": (p) => botsOf().telegram.chat(p),
    "telegram.mine": (p) => botsOf().telegram.mine(p),
    "telegram.answer": (p) => botsOf().telegram.answer(p),
    "telegram.learn": (p) => botsOf().telegram.taught(p),
    "telegram.try": (p) => botsOf().telegram.try(p),
    // The apps bots may use, through the person's own Composio account (apps-composio/service.ts): only the person's presses in this
    // window, here. No answer has a key or a token in it; a page to open in their browser is given to the press that asked for it alone.
    "apps.status": () => botsOf().apps.status(),
    "apps.signIn": () => botsOf().apps.signIn(),
    "apps.key": (p) => botsOf().apps.key(p),
    "apps.cancel": () => botsOf().apps.cancel(),
    "apps.signOut": () => botsOf().apps.signOut(),
    "apps.look": (p) => botsOf().apps.look(p),
    "apps.connect": (p) => botsOf().apps.connect(p),
    "apps.set": (p) => botsOf().apps.set(p),
    "apps.disconnect": (p) => botsOf().apps.disconnect(p),
    "apps.answer": (p) => botsOf().apps.answer(p),
    // The bots' computers (desk/service.ts), and what only the person's own computer does for one on a server: its Vault, and setting it up.
    "desk.status": () => botsOf().desks.lookNow(),
    "desk.watch": (p) => botsOf().desks.watch(p),
    "desk.take": (p) => botsOf().desks.take(p),
    "desk.back": (p) => botsOf().desks.back(p),
    "desk.sleep": (p) => botsOf().desks.sleep({ botId: botsOf().live(p.botId).id }),
    "desk.shot": (p) => botsOf().desks.shot(p),
    "desk.show": (p) => botsOf().desks.show(p),
    "desk.wipe": (p) => botsOf().desks.wipe(p),
    "desk.decline": (p) => botsOf().desks.decline(p),
    "desk.allow": (p) => botsOf().desks.allow(p),
    "desk.site": (p) => botsOf().desks.site(p),
    "desk.fill": (p) => botsOf().desks.fill(p),
    "desk.logins": (p) => deskHelpOf().logins(p),
    "desk.signIn": (p) => deskHelpOf().signIn(p),
    "desk.setUp": (p) => deskHelpOf().setUp(p),
    "bots.knowledge": (p) => botsOf().writer.knowledge(botsOf().live(p.id).id),
    "bots.fileFor": (p) => botsOf().writer.fileFor({ id: botsOf().live(p.id).id, name: String(p.name ?? ""), customers: p.customers === true }),
    "bots.saveAnswer": (p) => botsOf().writer.saveAnswer(botsOf().live(p.id).id, { ...(p.answer !== undefined ? { answer: String(p.answer) } : {}), q: String(p.q ?? ""), a: String(p.a ?? "") }).knowledge,
    "bots.removeAnswer": (p) => botsOf().writer.removeAnswer({ id: botsOf().live(p.id).id, answer: String(p.answer ?? "") }),
    "bots.undoAnswer": (p) => botsOf().writer.undoAnswer({ id: botsOf().live(p.id).id, item: String(p.item ?? "") }),
    // Your server (contracts/src/servers.ts): the Mac's list, the halves of a move every engine answers, and a server's own.
    "servers.hosts": (p) => serversOf().hosts(p),
    "servers.list": (p) => serversOf().list(p),
    "servers.add": (p) => serversOf().add(p),
    "servers.run": (p) => serversOf().run(p),
    "servers.cancel": (p) => serversOf().cancel(p),
    "servers.update": (p) => serversOf().update(p),
    "servers.forget": (p) => serversOf().forget(p),
    "servers.facts": (p) => serversOf().facts(p),
    "servers.bots": (p) => serversOf().bots(p),
    "servers.planMove": (p) => serversOf().planMove(p),
    "servers.move": (p) => serversOf().move(p),
    "servers.moves": (p) => serversOf().moves(p),
    "servers.retryMove": (p) => serversOf().retryMove(p),
    "servers.keepHere": (p) => serversOf().keepHere(p),
    "servers.takeBack": (p) => serversOf().takeBack(p),
    "servers.settle": (p) => serversOf().settle(p),
    "servers.wakeHere": (p) => serversOf().wakeHere(p),
    "servers.backups": () => serversOf().backups({}),
    "servers.backUp": (p) => serversOf().backUp(p),
    "servers.mayUse": (p) => serversOf().mayUse(p),
    // Computers at Instabox (contracts/src/instabox.ts): only the person's presses, here; no agent tool and no other computer reaches these.
    "instabox.state": (p) => boxesOf().asked(p),
    "instabox.key": (p) => boxesOf().key(p),
    "instabox.signIn": () => boxesOf().signInUrl(),
    "instabox.signInCancel": () => boxesOf().signInCancel(),
    "instabox.make": (p) => boxesOf().make(p),
    "instabox.use": (p) => boxesOf().takeIn(p),
    "instabox.finish": (p) => boxesOf().finish(p),
    "instabox.stop": () => boxesOf().stopRun(),
    "instabox.putAway": () => boxesOf().putAway(),
    "instabox.seen": (p) => boxesOf().seen(p),
    "instabox.wake": (p) => boxesOf().wake(p),
    "instabox.sleep": (p) => boxesOf().sleep(p),
    "instabox.size": (p) => boxesOf().size(p),
    "instabox.staysOn": (p) => boxesOf().staysOn(p),
    "instabox.screen": (p) => boxesOf().screen(p),
    "instabox.terminal": (p) => boxesOf().terminal(p),
    "instabox.forget": (p) => boxesOf().forget(p),
    "instabox.delete": (p) => boxesOf().delete(p),
    // A server of the person's own added with its address and password (vps/): only the person's presses, here; no agent tool and no other computer reaches these.
    "vps.look": (p) => vpsOf().look(p),
    "vps.line": () => vpsOf().line(),
    "vps.start": (p) => vpsOf().start(p),
    "vps.again": (p) => vpsOf().again(p),
    "vps.run": (p) => vpsOf().run(p),
    "vps.cancel": (p) => vpsOf().cancel(p),
    "vps.safer": (p) => vpsOf().safer(p),
    "vps.done": (p) => vpsOf().done(p),

    // Bots that stay on with this Mac off (always-on.ts), and the person's phones (phones.ts): only the person's presses, on the Mac.
    "alwaysOn.state": () => alwaysOnOf().state(),
    "alwaysOn.plan": (p) => alwaysOnOf().plan(p),
    "alwaysOn.on": (p) => alwaysOnOf().on(p),
    "alwaysOn.off": (p) => alwaysOnOf().off(p),
    "alwaysOn.set": (p) => alwaysOnOf().set(p),
    "alwaysOn.seen": () => alwaysOnOf().seen(),
    "alwaysOn.hold": (p) => alwaysOnOf().hold(p),
    "alwaysOn.held": (p) => alwaysOnOf().held(p),
    "phones.state": (p) => phonesOf().state(p),
    "phones.add": (p) => phonesOf().add(p),
    "phones.remove": (p) => phonesOf().remove(p),
    "phones.close": (p) => phonesOf().close(p),
    // The computer a phone comes in to (phone/door.ts), asked by the Mac through its tunnel.
    "phone.state": () => doorOf().state(),
    "phone.open": (p) => doorOf().open(p),
    "phone.code": () => doorOf().code(),
    "phone.remove": (p) => doorOf().remove(p),
    "phone.close": () => doorOf().close(),
    "phone.others": (p) => doorOf().others(p),
    "phone.tailscale": (p) => doorOf().tailscale(p),
    // A server's folder isn't the person's: Land here is the Mac's, into its own folder of the repository.
    "servers.landHere": (p) => {
      if (x.server ?? x.bots?.server) throw new Error("Land here brings work into your own folder, so it is the Mac's to do.");
      return landHere(store, env, p, (folder) => busyFor(folder)?.title);
    },
    // A session that goes on on a server (contracts/src/trips.ts): the Mac's half, then what a server answers the Mac.
    "trips.plan": (p) => tripsOf().plan(p),
    "trips.answer": (p) => tripsOf().answer(p),
    "trips.send": (p) => tripsOf().send(p),
    "trips.back": (p) => tripsOf().back(p),
    "trips.stray": (p) => tripsOf().stray(p),
    "trips.here": (p) => tripsOf().here(p),
    "trips.use": (p) => tripsOf().use(p),
    // The shell says these of every sleep: with no server, or on a server, there is nothing to do.
    "trips.sleep": () => x.trips?.sleep() ?? { went: 0 },
    "trips.wake": () => x.trips?.wake() ?? null,
    "trip.can": (p) => guestsOf().can(p),
    "trip.put": (p) => guestsOf().put(p),
    "trip.go": (p) => guestsOf().go(p),
    "trip.recall": (p) => guestsOf().recall(p),
    "trip.out": (p) => guestsOf().out(p),
    "trip.done": (p) => guestsOf().done(p),
    "trip.disown": (p) => guestsOf().disown(p),
    "trip.held": (p) => guestsOf().heldList(p),
    "trip.drop": (p) => guestsOf().drop(p),
    "move.plan": (p) => botsOf().move.plan(p),
    "move.prepare": (p) => botsOf().move.prepare(p),
    "move.out": (p) => botsOf().move.out(p),
    "move.adopt": (p) => botsOf().move.adopt(p),
    "move.gone": (p) => botsOf().move.gone(p),
    "move.live": (p) => botsOf().move.live(p),
    "move.holds": (p) => botsOf().move.holds(p),
    "move.keep": (p) => botsOf().move.keep(p),
    "move.disown": (p) => botsOf().move.disown(p),
    "move.freeze": (p) => botsOf().move.freeze(p),
    "move.letGo": (p) => botsOf().move.letGo(p),
    "move.taken": (p) => botsOf().move.taken(p),
    // What goes beside a bundle (move-along.ts): the two that hold a token and customers' words are answered only from one engine to another (server.ts).
    "move.takes": (p) => botsOf().move.takes(p),
    "move.carry": (p) => botsOf().move.carry(p),
    "move.take": (p) => botsOf().move.take(p),
    // For a backup on the Mac (bot-backups.ts), only from a server's engine to the Mac's.
    "move.copy": (p) => botsOf().move.copy(p),
    "move.copyChats": (p) => botsOf().move.copyChats(p),
    // A tool the person installed or signed in there since the last look is looked at again now, by whoever asks: its card, or the
    // minute's ping with no window open. Nothing else on a server would, and the bots would go on being told it isn't there. Answered
    // in a few seconds whatever the tools do, as the caller stops waiting after ten.
    "server.facts": async () => {
      const server = serverOf();
      if (server.changed()) {
        // After the look that may be under way: it is shared by whoever asks meanwhile (detectOnce), and it may have asked the tool before this change.
        const look: Promise<void> = (detecting ?? Promise.resolve([])).then(() => detect(), () => detect()).then(() => {}, () => {}).then(() => void (looking === look && (looking = undefined)));
        looking = look;
      }
      if (looking) {
        let late: NodeJS.Timeout | undefined;
        await Promise.race([looking, new Promise<void>((r) => (late = setTimeout(r, LOOK_WAIT_MS)))]).finally(() => clearTimeout(late));
      }
      return server.facts();
    },
    "server.bots": () => serverOf().botsNow(),
    "server.restartWhenIdle": () => serverOf().restartWhenIdle(),
    "server.setModels": (p) => {
      const apis = serverOf().apis;
      if (!apis) throw new Error("This engine runs bots on Claude Code and Codex alone.");
      const { endpoints, go, why } = apis.set(p);
      runsOwnCli(apis.hasCli ? store.home : undefined);
      // Saved here and not through settings.save, which leaves them as they are on a server: they are the Mac's to change.
      syncProviders(store.setSettings({ endpoints }), runtime.keys, runtime.promo, runtime.stuckKeys);
      store.emit({ type: "keys", keys: keyList() });
      apis.look(go);
      if (why) throw new Error(why);
      return null;
    },
    "server.setKey": async (p) => {
      serverOf().setKey(p);
      // Claude Code bills to its key from then on, as setup does with one added on the Mac, and to its own sign-in again without one.
      if (p.tool === "claude") await handlers["settings.save"]({ claudeBilling: p.key ? "key" : "plan" });
      store.emit({ type: "keys", keys: keyList() });
      // Whether its tool can think now is told by looking at the tool again.
      void detect();
      return null;
    },
    "botGroups.create": (p) => groupsOf().create(p),
    "botGroups.update": (p) => groupsOf().update(p),
    "botGroups.row": (p) => groupsOf().row(p),
    "botGroups.bringIn": (p) => groupsOf().bringIn(p),
    "botGroups.takeOut": (p) => groupsOf().takeOut(p),
    "botGroups.again": (p) => groupsOf().again(p),
    "botGroups.toHelper": (p) => groupsOf().toHelper(p),
    "botGroups.say": (p) => groupsOf().say(p),
    "botGroups.facts": (p) => groupsOf().facts(p),
    "botGroups.start": (p) => groupsOf().start(p),
    "botGroups.stop": (p) => groupsOf().stop(p),
    "botGroups.goOn": (p) => groupsOf().goOn(p),
    "botGroups.end": (p) => groupsOf().end(p),
    "botGroups.undoEnd": (p) => groupsOf().undoEnd(p),
  };

  /** The branch pull requests go into: origin's default, else main or master. */
  async function mainBranch(cwd: string) {
    const head = (await git(cwd, ["rev-parse", "--abbrev-ref", "origin/HEAD"])).stdout.trim();
    if (head && head !== "origin/HEAD") return head;
    for (const b of ["main", "master"]) if ((await git(cwd, ["rev-parse", "--verify", "-q", b])).code === 0) return b;
    return undefined;
  }

  /**
    The worktrees of sessions put away, all of whose sessions are archived or deleted: they only take room, unless something in one would be
    lost. One with changes stays, one Liner Code didn't make, and one its project's rules keep: every one of a project set to Never, and one
    with any local file where any local file keeps it. `dry` counts the same way and touches nothing, so the question before the press is true.
  */
  async function putAway({ projectId, dry, sizes, only }: { projectId?: string; dry?: boolean; sizes?: Sizes; only?: string[] }) {
    let removed = 0;
    let kept = 0;
    const reasons: { path: string; reason: string }[] = [];
    const went: { path: string; bytes: number }[] = [];
    const base = `${realOf(worktreeRoot())}${sep}`;
    const asked = only && new Set(only.map(realOf));
    const projects = store.projects.filter((x) => x.git);
    const repos = new Map(await Promise.all(projects.map(async (p) => [p.id, await repoOf(p.path)] as const)));
    const seen = new Set<string>();
    for (const p of projects.filter((x) => !projectId || x.id === projectId)) {
      const r = await git(p.path, ["worktree", "list", "--porcelain"]);
      const paths = r.stdout.split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9));
      const insideBase = `${realOf(join(p.path, ".worktrees"))}${sep}`;
      for (const path of paths) {
        const rp = realOf(path);
        // One listed from two projects of the same repository is looked at once.
        if ((!rp.startsWith(base) && !rp.startsWith(insideBase)) || (asked && !asked.has(rp)) || seen.has(rp)) continue;
        seen.add(rp);
        const users = store.threads.filter((t) => t.worktree && realOf(t.worktree.root ?? t.worktree.path) === rp);
        if (users.some((t) => !t.archived || working(t.id) || t.lives || t.guest)) {
          kept++;
          continue;
        }
        // No session names a Teamwork writer's worktree (swarm.ts, swarm-<last six of its session's id>-<name>): one whose session
        // is gone, or archived and idle, was left behind; one a live session's team may still use stays.
        const team = /^swarm-([a-zA-Z0-9]+)-/.exec(basename(path))?.[1];
        const teamLeft = team !== undefined && !store.threads.some((t) => (t.id.replace(/[^a-zA-Z0-9]/g, "").slice(-6) || "s") === team && (!t.archived || working(t.id)));
        const ours = users.length ? users.every((t) => madeHere(t.worktree!)) : /^th_/.test(basename(path)) || teamLeft;
        // Its sessions' projects say what keeps it; with none left, whose it was can't be told, so every project of its repository has a word.
        const rules = projects.filter((q) => (users.length ? users.some((t) => t.projectId === q.id) : repos.get(q.id) === repos.get(p.id))).map((q) => rulesFor(q, store.settings));
        const held = async () => {
          if (!ours) return "Liner Code didn't make it";
          if (rules.some((x) => x === null)) return "its project keeps its worktrees";
          // Its folder already gone by hand: there is nothing in it to lose.
          if (!existsSync(path)) return null;
          if (rules.some((x) => x?.keep === "any-local")) {
            const files = await filesIn(path);
            if (!files || keepsFor(files, "any-local")) return "it has local files, which your rules keep";
          }
          if (await onNoBranch(path)) return "it has commits that are on no branch";
          return null;
        };
        const stays = await held();
        // Measured before it goes, and only when asked.
        const size = sizes && !stays ? await sizes.of(path) : 0;
        const why = stays ?? (dry ? await wouldKeep(p.path, path) : await removeWorktree(p.path, path));
        if (!why) (removed++, went.push({ path, bytes: size }));
        else {
          kept++;
          reasons.push({ path, reason: why });
        }
      }
      if (!dry) await git(p.path, ["worktree", "prune"]);
    }
    return { removed, kept, reasons, went };
  }

  /** A session, as the dev servers on this Mac are told apart: by its id, and its folders. */
  function mine(threadId: string) {
    return { threadId, folders: [...new Set([cwdOf(threadId), store.project(store.thread(threadId).projectId).path])] };
  }
  /**
    A project removed: the servers that served its folder's files (and its sessions' worktrees') close now, not when the engine
    quits, unless another project or session's worktree is that same folder. Only then: while the folder is still a project's,
    the Design face, a Browser panel or an agent's browser may hold a page, a frame's base or a picture from its server and
    never ask again, so archiving or deleting a session leaves it open (a few idle sockets, until the engine quits, rather than
    a page that stops loading). Once the folder is no project's, nothing can be served from it (ctx.folder refuses it).
  */
  function closeFoldersOf(roots: string[]) {
    if (typeof x.proxies.folderRoots !== "function") return;
    const used = (r: string) => store.projects.some((p) => resolve(p.path) === resolve(r)) || store.threads.some((t) => Boolean(t.worktree?.path) && resolve(t.worktree!.path) === resolve(r));
    for (const open of x.proxies.folderRoots()) if (roots.some((r) => resolve(open) === resolve(r)) && !used(open)) x.proxies.closeFolder(open);
  }
  /** What a session started stops with it, when it's archived or removed. */
  function leftBehind(threadId: string) {
    // Its Terminal's shells too: they outlive the surface, not the session. (Tests pass no Terminals.)
    x.terms.closeThread?.(threadId);
    // Its launch.json servers first, so they end saying why (they'd be among the scan's below too).
    x.launch?.forget(threadId);
    void stopServers(env, mine(threadId), { only: "session" }).catch(() => {});
  }
  function launcher() {
    if (!x.launch) throw new Error("This engine runs no launch.json servers.");
    return x.launch;
  }
  /** A diff card's files, and how many there are past the ones it holds. */
  async function diffOf(cwd: string, from: string, to: string, files: FileChange[]) {
    return { files: await diffFiles(cwd, from, to, files), total: files.length };
  }
  /** What a snapshot for a session at Full is told (checkpoints.ts capture). */
  function atFull(threadId: string) {
    return store.thread(threadId).access === "full" ? { whose: "full" as const } : {};
  }
  /** That diff with why a file in it may not have changed, where it was measured without the repository's filters. */
  async function noted(cwd: string, d: Awaited<ReturnType<typeof diffOf>>) {
    const note = await lookChanged(cwd, d.files.flatMap((f) => (f.status === "modified" ? [f.path] : [])));
    return { ...d, ...(note ? { note } : {}) };
  }
  /** The Claude sessions a thread holds (its lead's and a sidekick's), each with its account's environment. */
  function claudeSessions(t: Thread) {
    return [t.providerSession, ...Object.values(t.sessions ?? {})].flatMap((ref) => {
      const at = ref?.indexOf(":") ?? -1;
      const provider = at > 0 ? ref!.slice(0, at) : "";
      if (!provider || familyOf(provider as ProviderId) !== "claude") return [];
      const account = (store.settings.accounts ?? []).find((a) => `${a.provider}.${a.id}` === provider);
      return [{ env: { ...runtime.envFor("claude"), ...(account ? accountEnv(account) : {}) }, id: ref!.slice(at + 1) }];
    });
  }
  function cwdOf(threadId: string) {
    const t = store.thread(threadId);
    return t.worktree?.path ?? store.project(t.projectId).path;
  }
  /** Liner Security, asked for only when a security RPC is called. */
  function secure() {
    if (!x.security) throw new Error("Liner Security isn't available here.");
    // With the Demo shown and nothing of Security's own yet, the mockup's sample is put in place (once, in the Demo's own folders).
    demoOnUse(x.security);
    return x.security;
  }
  /** What Liner Design's modules are handed (canvas.ts), asked for only when a design RPC is called. */
  function design() {
    if (!x.design) throw new Error("Liner Design isn't available here.");
    return x.design;
  }
  /** The designs, for a session that's there: an id from the app is never a path of its own (designs/<id>/…). */
  function designs(threadId: string) {
    store.thread(threadId);
    if (!x.designs) throw new Error("Designs aren't available here.");
    return x.designs;
  }
  /**
    Another session running now in this one's folder (or one inside it, or around it): putting
    files back or switching branches there would pull them out from under it. A side chat only
    reads.
  */
  function busyBeside(threadId: string) {
    return busyIn(cwdOf(threadId), threadId);
  }
  /** Another session running now in `folder` (or inside it, or around it), leaving out `except`: busyBeside for a folder with no session of its own. */
  function busyIn(folder: string, except?: string) {
    const inside = (a: string, b: string) => {
      const r = relative(a, b);
      return r === "" || !outside(r);
    };
    const cwd = realOf(folder);
    return store.threads.find((o) => {
      if (o.id === except || o.sideOf || !inFolder(o.id)) return false;
      const there = realOf(cwdOf(o.id));
      return inside(cwd, there) || inside(there, cwd);
    });
  }
  /** Who a session started without an agent gets: what Settings say a new session starts with, else the first tool that's there, else the Demo. */
  function defaultStart(): { agent: string; sidekick?: string } {
    const start = startOf(store.settings, shown());
    const p = detected.find((x) => x.available && x.adapter && x.id !== "demo");
    return start ?? { agent: p ? `@${p.id}:${p.models[0]?.id ?? "default"}` : "demo" };
  }

  // The wait is on the handler itself, so one handler calling another (sessions.import and compare.start make their
  // sessions through thread.create) waits as a call from the app does.
  const own = handlers as Record<string, (p: unknown) => unknown>;
  for (const method of LOOK_FIRST) {
    const h = own[method];
    own[method] = async (p: unknown) => (looked || (await ready), h(p));
  }
  // A create that fails, wherever it fails (its worktree, a fork's copy), closes a session opened ahead for its id (thread.warmNew).
  const create = own["thread.create"];
  own["thread.create"] = async (p: unknown) => {
    try {
      return await create(p);
    } catch (e) {
      const id = (p as { id?: unknown } | null)?.id;
      if (typeof id === "string") void runtime.dropAhead(id);
      throw e;
    }
  };

  /*
    A bot's chat (Thread.bot) and its home (Project.kind "bot") are the bot's: they go only with it (bots.remove), and the
    chat only talks. What would put the chat away, move it, branch it, rewind it, team it or change what it runs on is
    refused, as is anything that would make a session, a routine or a scan in its home, move or bring one in there, or change
    that home. Its unread mark, its pin in the Bots list and its spending cap stay the person's. A paused bot's chat runs nothing: an answer to its
    question waits, and its card stays, until the bot is on again. While group chats are switched off, a group's chat and its
    seats run nothing either, whichever way it is asked: what was said there can still be read.
  */
  const BOT_CHAT_REFUSED = new Set(["thread.remove", "thread.retitle", "thread.move", "thread.side", "thread.rewind", "compare.keep", "precheck.split"]);
  const BOT_CHAT_OWN = new Set(["id", "unread", "spendLimit"]);
  const BOT_CHAT_RUNS = new Set(["question.answer", "thread.carryOn", "thread.tryAgain", "thread.sendAnyway", "thread.compact"]);
  const GROUP_CHAT_RUNS = new Set([...BOT_CHAT_RUNS, "thread.send", "thread.queue", "thread.steerAgent", "proposal.answer", "approval.answer", "offer.answer"]);
  const BOT_HOME_REFUSED = new Set(["project.remove", "project.update", "project.relocate", "project.rules.save", "thread.create", "thread.move", "sessions.import", "compare.start", "precheck.split", "routine.save", "memory.add", "memory.forget", "memory.file.write", "worktrees.clean", "git.sync", "git.stash"]);
  for (const method of Object.keys(own)) {
    const h = own[method];
    own[method] = (p: unknown) => {
      const q = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
      const tid = typeof q.threadId === "string" ? q.threadId : method.startsWith("thread.") && typeof q.id === "string" ? q.id : undefined;
      const chat = tid ? store.threads.find((y) => y.id === tid && y.bot !== undefined) : undefined;
      const fork = typeof q.forkOf === "string" ? store.threads.find((y) => y.id === q.forkOf && y.bot !== undefined) : undefined;
      const pid = typeof q.projectId === "string" ? q.projectId : method.startsWith("project.") && typeof q.id === "string" ? q.id : undefined;
      const home = pid ? store.projects.find((y) => y.id === pid && y.kind === "bot") : undefined;
      if (chat || fork) {
        const words = "A bot's chat goes only with its bot: change the bot on its page.";
        if (fork || BOT_CHAT_REFUSED.has(method) || method.startsWith("swarm.")) throw new Error(words);
        if (method === "thread.update" && Object.entries(q).some(([k, v]) => v !== undefined && !BOT_CHAT_OWN.has(k) && !(k === "pinned" && (chat!.room ?? chat!.seat) === undefined))) throw new Error(words);
        if (chat && (chat.room ?? chat.seat) !== undefined && !runtime.groupsOn) {
          if (method === "thread.warm") return null;
          if (GROUP_CHAT_RUNS.has(method)) throw new Error(GROUPS_OFF);
        }
        const bot = chat ? store.bots.find((b) => b.id === chat.bot) : undefined;
        // One that lives on another computer is answered there: here an answer would go nowhere, and its card would say it was taken.
        const away = chat && bot && !bot.retired && (BOT_CHAT_RUNS.has(method) || method === "question.partial") ? runtime.frozenWords(chat) : undefined;
        if (away) throw new Error(away);
        if (bot?.paused && !bot.retired && BOT_CHAT_RUNS.has(method)) throw new Error(`${bot.name} is paused. Turn it on on its page to write to it.`);
      }
      if (home) {
        if (method === "thread.warmNew") return null;
        if (BOT_HOME_REFUSED.has(method) || method.startsWith("security.") || method.startsWith("routine.")) throw new Error("That is a bot's own home, kept by Liner Code: it isn't a project of yours.");
      }
      return h(p);
    };
  }

  /*
    Another computer's mirror (Thread.remote, computers.ts) runs nothing here. A message, a stop or an answer goes to that
    computer's inbox; deleting it removes only the mirror; reading its timeline from the store and your own sorting of it
    (pin, snooze, settle, group, archive, read) work as for any session; a few calls the app makes as a session opens answer
    as for one with nothing there; everything else, export included, is refused. A mirror's project takes no sessions of this Mac's. Put around every
    handler last, so it is checked first, before any wait for the tools.
  */
  for (const method of Object.keys(own)) {
    const h = own[method];
    own[method] = (p: unknown) => {
      const q = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
      const tid = typeof q.threadId === "string" ? q.threadId : method.startsWith("thread.") && typeof q.id === "string" ? q.id : undefined;
      const t = tid ? store.threads.find((y) => y.id === tid) : undefined;
      if (t && isRemote(t)) return onMirror(method, t, q, () => h(p));
      if (t && (t.lives || t.guest) && !method.startsWith("trip.") && !method.startsWith("trips.")) return onAway(method, t, q, () => h(p));
      const fork = typeof q.forkOf === "string" ? store.threads.find((y) => y.id === q.forkOf) : undefined;
      // A mirror's id is made from the computer's: a session of this Mac's never takes one, so no push can land on it.
      if (MIRROR_MAKES.has(method) && typeof q.id === "string" && q.id.startsWith("r-")) {
        if (method === "thread.warmNew") return null;
        throw new Error("That session id can't be used.");
      }
      if (MIRROR_MAKES.has(method) && (x.computers?.ofProject(q.projectId) || isRemote(fork))) {
        // Opened ahead as you type on Home: nothing is, there, and typing isn't an error.
        if (method === "thread.warmNew") return null;
        throw new Error(`${x.computers?.ofProject(q.projectId ?? fork?.projectId)?.name ?? "Another computer"}'s sessions start there: from its terminal, with liner run.`);
      }
      if (method === "project.remove" && x.computers?.ofProject(q.id)) throw new Error("This project is another computer's sessions. Forget the computer in Settings › Computers and devices to take it away.");
      return h(p);
    };
  }
  /** A session that is on a server, or a guest of another computer's here (AWAY_GOES). */
  function onAway(method: string, t: Thread, q: Record<string, unknown>, pass: () => unknown) {
    if (t.lives && method === "thread.update" && Object.keys(q).every((k) => k === "id" || MIRROR_OWN.has(k) || k === "staysHere")) return pass();
    if (Object.hasOwn(MIRROR_QUIET, method)) return MIRROR_QUIET[method];
    if (t.lives ? AWAY_GOES.has(method) : MIRROR_READS.has(method)) return pass();
    throw new Error(runtime.awayWords(t) ?? "This session is another computer's.");
  }
  function onMirror(method: string, t: Thread, q: Record<string, unknown>, pass: () => unknown) {
    if (MIRROR_SENDS.has(method)) {
      if (!x.computers) throw new Error(MIRROR);
      return x.computers.command(t, method, q);
    }
    if (method === "thread.remove") {
      x.terms.closeThread?.(t.id);
      if (x.computers) x.computers.dropMirror(t.id);
      else (store.removeThread(t.id), store.emit({ type: "thread.removed", id: t.id }));
      return null;
    }
    if (method === "thread.update") {
      // Its title and its access are that computer's to change: it is asked, and says so with its next push.
      const theirs = Object.keys(q).filter((k) => k !== "id" && q[k] !== undefined);
      if (x.computers && theirs.length && theirs.every((k) => k === "title" || k === "access")) return x.computers.ask(t, "thread.update", q);
      const bad = Object.keys(q).find((k) => k !== "id" && !MIRROR_OWN.has(k));
      if (bad) throw new Error(`${x.computers?.nameOf(t.remote!.computerId) ?? "Another computer"} decides that for this session: only where it sits in your sidebar is yours here.`);
      const patch = Object.fromEntries(Object.entries(q).filter(([k, v]) => k !== "id" && v !== undefined).map(([k, v]) => [k, v === null ? undefined : k === "icon" ? sessionIconOf(v) : v]));
      return store.patchThread(t.id, patch);
    }
    const computer = x.computers?.list().find((c) => c.id === t.remote!.computerId);
    // A Terminal there, and a site it serves, over the person's own ssh (env-reach.ts); the folder is only where that shell starts, on that computer.
    if (method === "term.open" && x.environments && computer?.shell) {
      const { cols, rows, command, title } = q as RpcParams<"term.open">;
      return x.terms.open(store.project(t.projectId).path, cols, rows, command, t.id, title, x.environments.opens.terminal(computer, t.there?.folder));
    }
    if (method === "browser.proxy" && x.environments && computer?.shell) return x.environments.opens.site(computer.id, computer, q.port).then(async (port) => ({ url: await x.proxies.url(port, computer.id.toLowerCase()) }));
    if (MIRROR_ASKS.has(method) && x.computers && computer?.facts?.asks) {
      const asked = x.computers.ask(t, method as AskMethod, q);
      // What the app asks by itself, as a session opens or while its panel is up: a computer that sleeps has nothing to say, which is no error.
      return Object.hasOwn(MIRROR_QUIET, method) ? asked.catch(() => MIRROR_QUIET[method]) : asked;
    }
    if (Object.hasOwn(MIRROR_QUIET, method)) return MIRROR_QUIET[method];
    if (MIRROR_READS.has(method)) return pass();
    throw new Error(`“${t.title}” runs on ${x.computers?.nameOf(t.remote!.computerId) ?? "another computer"}. Liner Code here only shows it, and sends that computer your messages, stops and answers.`);
  }

  /** A session working now in or around a folder, not in a copy of its own (or in one too, with `copies`), leaving out `except`: as the bots ask. */
  function busyFor(folder: string, except?: string, copies?: boolean) {
    const cwd = realOf(folder);
    const near = (a: string, b: string) => {
      const r = relative(a, b);
      return r === "" || !outside(r);
    };
    // A side chat raised above Read only may change files where its session works, so it counts; one that only reads doesn't.
    return store.threads.find((o) => o.id !== except && !(o.sideOf && o.access === "read") && (copies || !o.worktree) && !o.bot && inFolder(o.id) && store.projects.some((p) => p.id === o.projectId) && (near(cwd, realOf(cwdOf(o.id))) || near(realOf(cwdOf(o.id)), cwd)));
  }

  // The bots make their work's sessions through the same handlers (and waits) the app's calls go through, and wait for a copy's
  // setup as a message does.
  x.bots?.bind({
    call: (method, params) => Promise.resolve(own[method](params)),
    dropThread: (id) => dropThread(id),
    setup: (id) => setups.get(id),
    busyIn: (folder, except, copies) => busyFor(folder, except, copies),
    working: (id) => working(id),
    elsewhere: (id) => Boolean(x.computers?.ofProject(id)),
  });
  // Liner Security makes its sessions and asks for its tools through the same handlers (and waits) the app's calls go through.
  x.security?.bind({ call: (method, params) => Promise.resolve(own[method](params)) as never, runtime, providers: () => shown(), refreshProviders: async () => (await detect(true), shown()) });
  // It watches its scans from here: one whose turn ended is finished, one an earlier engine left running is closed (security-scan.ts).
  if (x.security) wakeSecurity(x.security);

  return {
    ready,
    library,
    voice: (file: string) => voice.path(file),
    hello: async () => {
      // Once it is on its way: what is waiting for it would otherwise run before it is written.
      setImmediate(windowHas);
      return store.settings.onboarded ? handlers["state.get"]({}) : snapshot();
    },
    updates,
    maintenance,
    async call(method: string, params: unknown) {
      const h = Object.hasOwn(handlers, method) ? (handlers as Record<string, (p: unknown) => unknown>)[method] : undefined;
      if (!h) throw new Error(`Unknown method ${method}`);
      try {
        return await h(params ?? {});
      } catch (e) {
        // What went wrong may quote a value (a command's own words, an address with a password): it is shown and logged without it.
        if (x.vault && e instanceof Error) e.message = x.vault.hide(e.message);
        throw e;
      }
    },
  };
}

/** The tag a side chat or a fork of a Security session carries: its kind, finding and seal, never its scan (it reports to none). */
function heldTag(t: Thread["security"]): Thread["security"] {
  if (!t) return undefined;
  return { kind: t.kind, ...(t.finding ? { finding: t.finding } : {}), ...(t.sealed && t.kind === "scan" ? { sealed: true } : {}) };
}

/**
  Why a sealed scan can't run on this lead or sidekick (a model ref, "@<tool>:<model>" or "<tool>:<model>"), or undefined when
  it can: only a tool that can seal a session (sealable: Claude Code, the Demo) runs one.
*/
function unsealable(agent?: string, sidekick?: string, profile: (id: string) => string | undefined = () => undefined): string | undefined {
  const tool = (ref: string) => splitModel(ref.replace(/^@/, "")).provider;
  // One of your agents runs on its own model ("demo:demo"): that model's tool is the one that has to seal.
  const ref = agent === undefined ? undefined : agent.startsWith("@") ? agent : profile(agent);
  if (agent !== undefined && (!ref || !sealable(tool(ref)))) return "A Specialist scan is sealed, and only Claude Code can run a sealed session: pick a Claude Code model.";
  if (sidekick && !sealable(tool(sidekick))) return "A Specialist scan is sealed, and only Claude Code can run a sealed session: its sidekick has to be a Claude Code model, or none.";
  return undefined;
}

/** Whether two files hold the same bytes; false when either isn't there or can't be read. */
function sameFile(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  try {
    return readFileSync(a).equals(readFileSync(b));
  } catch {
    return false;
  }
}

/**
  Liner Security's tag on a new session (Thread.security), checked field by field so nothing else is stored; undefined for none.
  A sealed session is only ever a scan.
*/
function securityTag(x: unknown): Thread["security"] {
  if (x === undefined || x === null) return undefined;
  const t = x as Record<string, unknown>;
  if (typeof x !== "object" || !["scan", "fix", "ask"].includes(String(t.kind))) throw new Error("security is a scan, a fix or a question about a finding.");
  for (const k of ["scan", "finding"]) if (t[k] !== undefined && (typeof t[k] !== "string" || !/^[\w-]{1,64}$/.test(t[k] as string))) throw new Error(`security.${k} is an id.`);
  if (t.sealed !== undefined && typeof t.sealed !== "boolean") throw new Error("security.sealed is true or false.");
  const kind = t.kind as "scan" | "fix" | "ask";
  return { kind, ...(t.scan ? { scan: t.scan as string } : {}), ...(t.finding ? { finding: t.finding as string } : {}), ...(t.sealed && kind === "scan" ? { sealed: true } : {}) };
}

/**
  A session's own ways as sent (thread.create, thread.update), checked key by key so nothing else is
  stored on the thread; undefined for none (null, or an empty set). A value the engine can't say to
  a lead throws.
*/
function tuningOf(x: unknown): PairTuning | undefined {
  if (x === undefined || x === null) return undefined;
  if (typeof x !== "object" || Array.isArray(x)) throw new Error("tuning is a set of Fusion's ways.");
  for (const [k, v] of Object.entries(x)) if (!Object.hasOwn(TUNING, k) || !TUNING[k as keyof PairTuning].includes(v)) throw new Error(`Fusion has no way "${k}: ${String(v)}".`);
  return Object.keys(x).length ? (x as PairTuning) : undefined;
}

/** The level of a pair's sidekick as sent (thread.create, thread.update): a level's name, kept as it is since each tool names its own; none (null, or "") is its tool's own default. Anything else throws. */
function sideEffortOf(x: unknown): Effort | undefined {
  if (x === undefined || x === null || x === "") return undefined;
  if (typeof x !== "string" || !x.trim() || x.length > 80) throw new Error("sidekickEffort is an effort's name.");
  return x;
}

/**
  Settings' word on how pairs work, checked as a session's own is (tuningOf), in place on the patch: a model moved to a
  class there isn't is dropped (the rest are kept), a hand-over there isn't, or an effort that isn't a word, throws, and
  null (or no models moved) clears the setting to unset, so automatic reads it as unset rather than as null.
*/
function pairSettings(patch: Record<string, unknown>) {
  if ("classes" in patch) {
    const c = patch.classes;
    if (c !== null && c !== undefined && (typeof c !== "object" || Array.isArray(c))) throw new Error("classes is a set of models and their classes.");
    const kept = Object.entries((c ?? {}) as Record<string, unknown>).filter(([, v]) => CLASSES.includes(v as never));
    patch.classes = kept.length ? Object.fromEntries(kept) : undefined;
  }
  // A class's way that is what the class gets anyway isn't kept, so the page and Restore defaults read it as unchanged.
  if ("classWays" in patch) {
    if (patch.classWays !== null && patch.classWays !== undefined && (typeof patch.classWays !== "object" || Array.isArray(patch.classWays))) throw new Error("classWays is a set of classes and their ways.");
    patch.classWays = classWaysIn(patch.classWays);
  }
  if ("handOver" in patch) {
    if (patch.handOver !== null && patch.handOver !== undefined && !TUNING.handOver.includes(patch.handOver)) throw new Error(`Fusion's lead has no way to hand over called "${String(patch.handOver)}".`);
    patch.handOver = patch.handOver ?? undefined;
  }
  if ("pairEffort" in patch) {
    if (patch.pairEffort !== null && patch.pairEffort !== undefined && (typeof patch.pairEffort !== "string" || !patch.pairEffort.trim())) throw new Error("pairEffort is an effort's name.");
    patch.pairEffort = patch.pairEffort ?? undefined;
  }
  if ("modelSources" in patch) patch.modelSources = sourcesIn(patch.modelSources);
  // Which tools you were told bill their Fast extra: a list of tool ids, or nothing. Anything else is nothing, so it is said again rather than sent unsaid.
  if ("fastTold" in patch) patch.fastTold = Array.isArray(patch.fastTold) ? [...new Set(patch.fastTold.flatMap((id) => fastIn(id) ?? []))] : undefined;
}

/** The tool Fast is turned on for, as it may be kept (Thread.fast): a tool's id, else off. */
const fastIn = (x: unknown): string | undefined => (typeof x === "string" && /^[\w.-]{1,120}$/.test(x) ? x : undefined);

/** At most this many sources are kept, each key and value this long: a picker's memory, not a store for anything sent. */
export const SOURCES_MAX = 500;
const SOURCE_LEN = 300;

/**
  modelSources as it may be kept: an object of strings, at most SOURCES_MAX of them and none longer than SOURCE_LEN. Anything
  else in it is dropped rather than refused, since it only remembers where a picker was left; nothing left clears it.
*/
export function sourcesIn(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const kept = Object.entries(value as Record<string, unknown>).filter(([k, v]) => typeof v === "string" && k.length <= SOURCE_LEN && v.length <= SOURCE_LEN).slice(0, SOURCES_MAX);
  return kept.length ? Object.fromEntries(kept) as Record<string, string> : undefined;
}

/**
  The turn of a session still at work, by its mark (the turn's number and when it began), else undefined. Its mark settles
  in the same step that logs the lead's use (runtime.ts, a turn's end), so while it reads running the lead's use of it isn't
  logged yet, though its briefs' may be (thread.shares leaves both out).
*/
function liveTurn(t: Thread, items: Item[]) {
  if (t.status !== "running") return undefined;
  const mark = items.findLast((x) => x.kind === "turn" && x.status === "running");
  return mark ? { turn: mark.turn, at: mark.at } : undefined;
}

// Local calendar days: the engine runs on your machine, so its zone is yours (the app labels days the same way).
const dayOf = (at: number) => {
  const x = new Date(at);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

/**
  A count that came after its turn had ended (UsageRecord.late) added to that turn's own record, so it reads as one turn with
  all its tokens and cost. One whose turn's record is outside the rows (an earlier day than asked for) stays, counted as no
  turn. The records are usage()'s own, shared between calls: a sum is a new object, never written into one.
*/
export function foldLate(rows: UsageRecord[]): UsageRecord[] {
  if (!rows.some((r) => r.late)) return rows;
  const out: UsageRecord[] = [];
  const at = new Map<string, number>();
  const key = (r: UsageRecord) => `${r.threadId}\0${r.agent}\0${r.turn}`;
  for (const r of rows) {
    const i = r.late && r.turn !== undefined ? at.get(key(r)) : undefined;
    if (i === undefined) {
      if (!r.late && r.turn !== undefined) at.set(key(r), out.length);
      out.push(r);
      continue;
    }
    const m = out[i];
    out[i] = { ...m, inputTokens: m.inputTokens + r.inputTokens, outputTokens: m.outputTokens + r.outputTokens, cacheReadTokens: m.cacheReadTokens + r.cacheReadTokens, costUsd: m.costUsd + r.costUsd };
  }
  return out;
}

/** The records by a key, in their order. Each list is added to as it stands: copied for every record, a month of a busy person's held the engine for seconds. */
function groupOf<K extends string>(rows: UsageRecord[], key: (r: UsageRecord) => K): Map<K, UsageRecord[]> {
  const m = new Map<K, UsageRecord[]>();
  for (const r of rows) {
    const k = key(r);
    const had = m.get(k);
    if (had) had.push(r);
    else m.set(k, [r]);
  }
  return m;
}

/**
  What the speed's pop-up under the message box says (SpeedInsight), from the usage records. Only a session's own turns count (a record
  with its turn, not a late count): the Reviewer's, a sidekick's and a subagent's lines have none. The session's last turn is looked for
  over 30 days; its model's usual, and every model side by side, over the last 7. The usual leaves the last turn out, and is counted the
  same way the last turn was (while writing, or over whole turns), so a tool that sends its words at the end isn't held against one that streams.
*/
export function speedInsight(store: Store, threadId: string, now = Date.now()): SpeedInsight {
  // Turns, and a sidekick's briefs: both are a model writing, and count toward its usual.
  const rows = foldLate(store.usage(now - 30 * 86_400_000)).filter((r) => (r.turn !== undefined || r.during !== undefined) && !r.late);
  const week = rows.filter((r) => r.at >= now - 7 * 86_400_000);
  const ours = rows.filter((r) => r.threadId === threadId);
  const mine = ours.filter((r) => r.turn !== undefined);
  const flat = (s: ReturnType<typeof speedOver>) => s && { tps: s.tps, ...(s.whole ? { whole: true as const } : {}) };
  /** What its model does in its other turns this week, timed the same way. */
  const usualOf = (its: UsageRecord[], whole: boolean) => {
    const alike = week.filter((r) => !its.includes(r) && r.provider === its[0].provider && r.model === its[0].model && speedOf(r) && Boolean(speedOf(r)?.whole) === whole);
    return alike.length >= USUAL_MIN_TURNS ? speedOver(alike)?.tps : undefined;
  };
  // The turn the session's figure is of, so the figure and what is said of it are one turn's: one stopped before a word leaves the figure of
  // the turn before, and is not the one to say facts of. A figure saved before it had its turn is known by itself.
  const said = store.threads.find((t) => t.id === threadId)?.speed;
  const rec = !said ? mine.at(-1) : mine.findLast((r) => (said.turn !== undefined ? r.turn === said.turn : Math.round(speedOf(r)?.tps ?? 0) === said.tps));
  let last: SpeedInsight["last"];
  let usual: number | undefined;
  let sidekick: SpeedInsight["sidekick"];
  if (rec) {
    const fast = speedOf(rec);
    const took = rec.worked ?? rec.seconds;
    last = { turn: rec.turn!, provider: rec.provider, model: rec.model, ...flat(speedOver([rec])), ...(rec.first !== undefined ? { first: rec.first } : {}), seconds: took, outputTokens: rec.outputTokens, ...(rec.outputTokens > 0 && took >= 1 ? { wholeTps: rec.outputTokens / took } : {}) };
    usual = usualOf([rec], Boolean(fast?.whole));
    // Its last brief says who it is: one picked anew mid-turn is another model.
    const all = ours.filter((r) => r.during === rec.turn && (r.outputTokens > 0 || r.wrote));
    const its = all.filter((r) => r.provider === all.at(-1)!.provider && r.model === all.at(-1)!.model);
    if (its.length) {
      const [{ provider, model, first }] = its;
      const s = speedOver(its);
      const u = usualOf(its, Boolean(s?.whole));
      const over = flat(speedOver(ours.filter((r) => r.during !== undefined && r.provider === provider && r.model === model)));
      sidekick = { provider, model, ...flat(s), ...(first !== undefined ? { first } : {}), seconds: its.reduce((n, r) => n + r.seconds, 0), outputTokens: its.reduce((n, r) => n + r.outputTokens, 0), briefs: its.length, ...(u !== undefined ? { usual: u } : {}), ...(over ? { session: over } : {}) };
    }
  }
  const s = flat(speedOver(mine));
  const models = [...groupOf(week, (r) => `${r.provider}:${r.model}`).values()]
    .map((rs) => ({ rs, o: speedOver(rs) }))
    .filter((x) => x.o)
    .map(({ rs, o }) => ({ provider: rs[0].provider, model: rs[0].model, tps: o!.tps, ...(o!.whole ? { whole: true as const } : {}), turns: o!.turns }))
    .sort((a, b) => b.tps - a.tps);
  return { ...(last ? { last } : {}), ...(usual !== undefined ? { usual } : {}), ...(sidekick ? { sidekick } : {}), ...(s ? { session: s } : {}), models };
}

function summarize(store: Store, days: number, projectId?: string): UsageSummary {
  const to = Date.now();
  // Whole days, today included, from midnight: 'This month' (days = today's date) starts on the 1st, not partway into last month.
  days = Math.max(1, Math.floor(days));
  const start = new Date(to);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const from = start.getTime();
  const rows = foldLate(store.usage(from).filter((r) => !projectId || r.projectId === projectId));
  const tokens = (r: { inputTokens: number; outputTokens: number; cacheReadTokens: number }) => r.inputTokens + r.outputTokens + r.cacheReadTokens;
  const turns = (rs: UsageRecord[]) => rs.reduce((n, r) => n + (r.late ? 0 : 1), 0);
  const sum = rows.reduce((s, r) => ({ cost: s.cost + r.costUsd, tokens: s.tokens + tokens(r), cache: s.cache + r.cacheReadTokens, input: s.input + r.inputTokens + r.cacheReadTokens }), { cost: 0, tokens: 0, cache: 0, input: 0 });
  // A count that is no turn of anyone's (a compaction beside the chat) is never the dearest one. On a plan alone, where nothing says a cost, the one with the most tokens is.
  const priciest = rows.reduce<UsageRecord | undefined>((m, r) => (r.late ? m : !m || r.costUsd > m.costUsd || (r.costUsd === m.costUsd && tokens(r) > tokens(m)) ? r : m), undefined);
  const refOf = (r: UsageRecord) => `${r.provider}:${r.model}`;
  type Day = { costUsd: number; tokens: number; turns: number; models: Map<string, DayModelUse> };
  const nothing = (): Day => ({ costUsd: 0, tokens: 0, turns: 0, models: new Map() });
  const dayMap = new Map<string, Day>();
  // Stepped by calendar day, so a clock change doesn't skip or repeat one; every row's day is then already in order.
  for (let d = 0, x = new Date(from); d < days; d++, x.setDate(x.getDate() + 1)) dayMap.set(dayOf(x.getTime()), nothing());
  for (const r of rows) {
    // One written while the clock stood ahead is of today: a day of its own would come after today and shift them all.
    const day = dayOf(Math.min(r.at, to));
    const d = dayMap.get(day) ?? nothing();
    d.costUsd += r.costUsd;
    d.tokens += tokens(r);
    d.turns += r.late ? 0 : 1;
    const ref = refOf(r);
    const m = d.models.get(ref) ?? { provider: r.provider, model: r.model, costUsd: 0, tokens: 0 };
    m.costUsd += r.costUsd;
    m.tokens += tokens(r);
    d.models.set(ref, m);
    dayMap.set(day, d);
  }
  const byAgent = [...groupOf(rows, (r) => r.agent)].map(([agent, rs]) => ({ agent, costUsd: rs.reduce((s, r) => s + r.costUsd, 0), tokens: rs.reduce((s, r) => s + tokens(r), 0), turns: turns(rs) })).sort((a, b) => b.costUsd - a.costUsd || b.tokens - a.tokens);
  // The turns that said a cost, with their own cost and tokens: what a turn costs is worked out from these alone, since one on a plan costs nothing here.
  const paid = rows.filter((r) => !r.late && r.costUsd > 0);
  // Whose turns they were: a bot's, in its chat or its work, is told by its session, and a team's agents, up to a hundred of them, are one.
  const botOf = threadBots(store.threads);
  const usersOf = (rs: UsageRecord[]): ModelUser[] =>
    [...groupOf(rs, (r) => `${botOf.get(r.threadId) ?? ""}\n${/^swarm:/.test(r.agent) ? "swarm" : r.agent}`)]
      .map(([key, of]) => {
        const at = key.indexOf("\n");
        return { agent: key.slice(at + 1), ...(at ? { bot: key.slice(0, at) } : {}), turns: turns(of) };
      })
      .filter((u) => u.turns > 0)
      .sort((a, b) => b.turns - a.turns);
  const byModel = [...groupOf(rows, refOf)]
    .map(([key, rs]) => {
      const input = rs.reduce((s, r) => s + r.inputTokens + r.cacheReadTokens, 0);
      return { model: key.slice(key.indexOf(":") + 1), provider: rs[0].provider, tokens: rs.reduce((s, r) => s + tokens(r), 0), cacheShare: input ? rs.reduce((s, r) => s + r.cacheReadTokens, 0) / input : 0, costUsd: rs.reduce((s, r) => s + r.costUsd, 0), turns: turns(rs), by: usersOf(rs) };
    })
    .sort((a, b) => b.costUsd - a.costUsd || b.tokens - a.tokens);
  // One with no session (an app's ask) or whose session was deleted has no name here: the page says whose it was.
  const title = priciest && store.threads.find((t) => t.id === priciest.threadId)?.title;
  return {
    from,
    to,
    totals: { costUsd: sum.cost, tokens: sum.tokens, turns: turns(rows), cacheShare: sum.input ? sum.cache / sum.input : 0, perTurn: turns(rows) ? sum.cost / turns(rows) : 0, paid: { turns: paid.length, costUsd: paid.reduce((n, r) => n + r.costUsd, 0), tokens: paid.reduce((n, r) => n + tokens(r), 0) }, priciest: priciest ? { costUsd: priciest.costUsd, tokens: tokens(priciest), agent: priciest.agent, ...(title ? { title } : {}) } : undefined },
    days: [...dayMap].map(([day, d]) => ({ day, ...d, models: [...d.models.values()] })),
    byAgent,
    byModel,
  };
}
