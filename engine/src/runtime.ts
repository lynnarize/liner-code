/*
  Runs turns. For each message it opens (or reuses) the session's provider connection,
  snapshots the project, turns the provider's stream into timeline items, holds approvals,
  questions and plans until you answer, and closes the turn with a checkpoint of what changed.

  A message goes to the session's one writer, its lead (`Thread.agent`): a side chat answers, a
  pull request ask opens the PR card, and everything else is one turn (dispatch). In a pair the
  lead may hand briefs to its sidekick inside that turn, through Liner Code's `sidekick` tool
  (delegate, runBrief); the lead waits on each, so one model writes at a time. When the turn
  changed files and the Reviewer is on, the Reviewer (another maker's model) reads the change and
  may send it back to the lead to fix, a set number of rounds, before it's yours (reviewNow).

  Messages you write while a turn runs wait in the queue and go as one message when it ends; a
  steer reaches the agent at its next step instead. A change whose check the queue went ahead of
  is read with the next check (Thread.reviewSince).
*/
import type { Vault } from "./vault.ts";
import type { LoginAsk, SecretAsk } from "../../contracts/src/vault.ts";
import type { Endpoint, Access, TurnProblem, AgentChat, AgentRun, AgentStep, ApprovalGrant, ApprovalWhy, Bot, CompactNote, CompactPick, CompactTool, Effort, FileChange, Finding, Item, ModelHolds, ModelInfo, OnceRun, PlanEntry, PrTestResult, ProviderId, ProviderInfo, Precheck, Question, QueuedMessage, ReplyTo, Risk, Sender, ShownChip, UserShown, Settings, GrantKind, Thread, TurnPart, Usage, UsageRecord } from "../../contracts/src/index.ts";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { ACCESS_NAMES, agentState, GROUPS_ON, handsEdits, isRemote, keptAnswers, membersOf, sameSender, stillGoes, castOf, clampSubagentMax, opencodeFree, swarmFamily, swarmMaxOf, takesTurns, doingOf, type DoingCall, nearestEffort, neverFast, pairLevel, rank, runsFast, emptyUsage, ENDPOINT_TOOL, endpointKey, familyOf, LINER_CLI_PROVIDER, hostedName, isGoModel, isEndpoint, isPair, isSwarm, limitKey, limitPassed, picturesOf, endpointLimit, compactChoices, compactsAuto, compactsFrom, windowSaid, plainWay, reviewerOf, reviewOn, PR_TEST_TOOL, smallChange, splitModel, switchedFrom, VOUCHER, waysOf, speedOf, speedOver, WAKE_FRESH_AFTER_MS, WAKE_FRESH_CONTEXT, WAKE_FRESH_TALK_MS, wakeTokens } from "../../contracts/src/index.ts";
import { capture, changedPaths, changes, isRepo, PATCH, SNAP_MOST } from "./checkpoints.ts";
import { closesOnExit, holders, killTree, markFile, run, shellOf, spawn, THREAD_ENV } from "./exec.ts";
import { writingPace } from "./pace.ts";
import { testCommand, testSummary } from "./prflow.ts";
import { claudeTeam, fixPrompt, parseFindings, parseStep, quickOf, reviewPrompt, stepPrompt, TOO_LONG, tooLongToReview } from "./review.ts";
import { AGY_COMPACT_FROM, antigravity, commandParts, commandWords, cursor, followsLinks, gitInside, grok, hermes, inFolder, keyPlace, linkedWord, listsNames, opencode, outsideWord, readableOutside, runWords, secretPlace, tempPlace, versionAtLeast } from "./providers/acp.ts";
import { shutdownOpenCodeDaemons } from "./providers/opencode-server.ts";
import { effortOf, opencodeApiIn, ULTRACODE, ULTRATHINK } from "./providers/models.ts";
import { accountEnv, accountProvider, addedProvider } from "./providers/added.ts";
import type { OwnCli } from "./own-cli.ts";
import { cliModel, cliReaches, linerCliProvider } from "./providers/liner-cli-own.ts";
import { claude } from "./providers/claude.ts";
import { codex } from "./providers/codex.ts";
import { demo } from "./providers/demo.ts";
import { endpointProvider } from "./providers/endpoint.ts";
import { askEndpoint, PLAIN_SOUL, PlainRefused } from "./providers/plain.ts";
import { asWords, inertSlashes, LINER_WAIT_SEC, ResumeFailed, RunnerExited, scrub, type ApprovalRequest, type OpenOptions, type Provider,type ProviderSession, type TurnSink, type TurnText, type ToolUpdate, type WakeTurn } from "./providers/types.ts";
import { attachedText, attachNote } from "./providers/attachments.ts";
import { besides, moreUnsent, withUnsent } from "./providers/unsent.ts";
import type { AgentTools } from "./agent-tools.ts";
import { fingerprint, type Addons, type Connection } from "./addons.ts";
import { briefOf } from "./agents.ts";
import { modeNote } from "./creator.ts";
import { designNote, type DesignMark } from "./lean.ts";
import { frameRevs, framesChanged, lookFile } from "./canvas.ts";
import { memoryNote, titleFrom } from "./memory.ts";
import { loadLayeredPatch, permissionFor } from "./patches.ts";
import { commandRisk, gitPlace, hazardOf, judge, leavesMac, namesSecret, outwardOf, placesOf, riskOf, routine, ruleFor, ruleParts, shellWords, skillOffer, wordsNamed } from "./risk.ts";
import { onlyReads } from "./reads.ts";
import { heldRead, uid, type Store } from "./store.ts";
import { botMemory } from "./bot-memory.ts";
import { GROUPS_OFF, offHolds } from "./groups-off.ts";
import { kitGiven, kitTold } from "./bot-kit-words.ts";
import { heldCap, heldRule } from "./trip-rules.ts";
import { botMemoryNote, chatOnly, chatSoul, codexChatNote, groupLines, groupSoul, helperSoul, languageAgain, planHelperSoul, livesWords, seatSoul, workSoul } from "./bot-words.ts";
import { EDITS_MS, editsNote, editsSince, type Beside } from "./edits.ts";
import { draftCheck, sendCheck, SEND_LIMIT_MS, type DraftFacts } from "./precheck.ts";
import { BRIEF_MIN_MS, BRIEF_WIND_MS, briefCap, briefPrompt, isSidekickTool, knownWays, leadRules, NOBODY, SIDEKICK_MS, sidekickResult, sidekickRules, sidekickTitle, taskOf, tookBackOf, UNSTARTED, type BriefMark, type BriefOutcome } from "./sidekick.ts";
import { isSubagentTool, needsSubagentTool, SUBAGENT_MS, lightAgentsNote, subagentLeadNote, subagentPrompt, subagentResult, subagentRules, subagentTask, subagentTitle, type SubagentOutcome } from "./subagent.ts";
import { SwarmManager, pickSwarmWorkerModel, roomWords, swarmCoordinatorDirective, swarmCoordinatorRules } from "./swarm.ts";
import { PromoRelay } from "./promo.ts";
import { machineLoad, shortOf } from "./machine.ts";
import { noteFailure } from "./maintenance.ts";
import { KIND_WORDS, outOfCredit, problemOf } from "./problems.ts";
import { begun, leftCut, leftNotes, leftUnheard, sendAgain, steersOf } from "./again.ts";
import { aheadNote, heardAfter, isSaid, ownChat, pairs, reactionsNote, replyAside, replyNote, told as toldOf, untold, type Untold } from "./bot-reply.ts";
import { Offline, onThisComputer } from "./offline.ts";
import { COMPACT_MS, compactEar, compactWords, reason } from "./compaction.ts";
import { aheadFits } from "./compact-ahead.ts";
import { cleared, fell, forMeter, instructionFiles, learned, tokensIn } from "./context-parts.ts";
import { toolHere } from "./tool-address.ts";
import { internetAddress, onNetworkCards } from "./net-address.ts";

export const providers: Record<ProviderId, Provider> = { claude, codex, hermes, opencode, cursor, grok, antigravity, demo };

/** Liner Code's home, once this engine may run its own Liner Code Cli (api.ts): where that keeps its settings and conversations. Unset: it isn't among the tools. */
let cliHome: string | undefined;
/** On the person's own computer, whether it is installed now: their API endpoints run on it there (endpoint.ts). A server's and another computer's stay on OpenCode, and offer its models by themselves. */
type CliHere = { now: () => boolean; openCode: () => boolean; lend?: OwnCli["lend"] };
let cliHere: CliHere | undefined;
export const runsOwnCli = (home: string | undefined, here?: CliHere) => void ((cliHome = home), (cliHere = here));
/** The endpoints the tools were last made from (syncProviders): a session opened before that has its own to compare with them. */
let made: Endpoint[] = [];
/**
  Your other accounts, the agents you added and your API endpoints, as tools beside the known
  ones. Run whenever they change. `keys` is the engine's, read when an endpoint's session opens.
  `promo` is the engine's relay: the voucher's model is run through it, so its tool never holds the voucher.
  `stuck` names the keys that are kept and couldn't be opened (Runtime.stuckKeys).
*/
export function syncProviders(s: Settings, keys?: Map<string, string>, promo?: PromoRelay, stuck?: ReadonlySet<string>) {
  made = s.endpoints ?? [];
  for (const id of Object.keys(providers) as ProviderId[]) if (id.includes(".")) delete providers[id];
  for (const a of s.accounts ?? []) if (a.provider !== "demo" && providers[a.provider]) providers[`${a.provider}.${a.id}`] = accountProvider(providers[a.provider], a);
  if (cliHome) providers[LINER_CLI_PROVIDER] = linerCliProvider({ home: cliHome, endpoints: () => made, key: (id) => keys?.get(endpointKey(id)), unlisted: Boolean(cliHere), lend: cliHere?.lend });
  const own = cliHere && providers[LINER_CLI_PROVIDER];
  const cli = cliHere && own ? { provider: own, here: cliHere.now, openCode: cliHere.openCode, reaches: cliReaches, model: cliModel } : undefined;
  for (const a of s.addedAgents ?? []) providers[`acp.${a.id}`] = addedProvider(a);
  for (const e of s.endpoints ?? []) {
    const tool = ENDPOINT_TOOL[e.protocol];
    const base = providers[tool]?.endpoints ?? providers[tool];
    if (base) providers[`${tool}.${e.id}`] = endpointProvider(base, e, () => keys?.get(endpointKey(e.id)), { stuck: () => Boolean(stuck?.has(endpointKey(e.id))), now: () => made.find((x) => x.id === e.id), cli });
  }
  // A redeemed voucher's model: an endpoint of its own that Settings doesn't list, its tool pointed at the relay.
  const tool = ENDPOINT_TOOL[VOUCHER.protocol];
  if (s.voucher && providers[tool]) providers[`${tool}.${VOUCHER.id}`] = endpointProvider(providers[tool], VOUCHER, () => keys?.get(endpointKey(VOUCHER.id)), { via: () => promo?.via(), stuck: () => Boolean(stuck?.has(endpointKey(VOUCHER.id))) });
}

/**
  links: a fingerprint of the connections the session was given, so a change reaches it. kit: which
  of Liner Code's tools and words it was given for its part in a pair (the lead's `sidekick`, or
  none of it), so a session whose sidekick changed is opened again, resuming, by its next turn.
  unused: opened ahead of a message (warm) and no turn has taken it yet: whether it starts knowing nothing and came from
  another tool, as its opening said, for the first turn to hear (session), and the timer that closes it if none does.
  idle: when something last happened in its thread, and the timer that closes it once it has sat idle (idleCheck); only a
  session whose tool can say it's settled has one.
  from: this computer's address on the internet as its tool was last opened or taken for a turn, for a change of network (cutOff).
*/
type Live = { session: ProviderSession; provider: ProviderId; key: string; links: string; kit: string; from?: string; /** What Liner Code tells it as it opens, in tokens (ContextOpened.ours). */ told?: number; unused?: { fresh: boolean; switched: boolean; at: number; timer: NodeJS.Timeout }; idle?: { at: number; timer: NodeJS.Timeout } };
/** A live session going by any way: its warm and idle timers (Live.unused, Live.idle) go with it. Its session, to close. */
const unwarmed = (l: Live) => {
  if (l.unused) clearTimeout(l.unused.timer);
  if (l.idle) clearTimeout(l.idle.timer);
  l.unused = undefined;
  l.idle = undefined;
  return l.session;
};
/**
  Whether an idle session's connection to its model went with the network (a VPN on or off, another Wi-Fi): its tool would send the
  next message on it all the same, and wait for minutes to give it up with nothing said. Only a session whose tool can say it's settled.
*/
const cutOff = (l: Live, now: string | undefined) => Boolean(now && l.from && l.from !== now && l.session.settled) && !onNetworkCards(l.from!, now!);
type Wrote = Pick<UsageRecord, "provider" | "model" | "outputTokens" | "seconds" | "writing" | "wrote">;
/** A turn's briefs together, in whole tokens a second, as a session has its sidekick's speed (Thread.speed); nothing with nothing to time. Of the last brief's model alone: one picked anew mid-turn is another (speedInsight says the same). */
const speedNow = (rs: Wrote[] | undefined) => {
  const by = rs?.at(-1);
  const s = by && speedOver(rs!.filter((r) => r.provider === by.provider && r.model === by.model));
  return s && { tps: Math.round(s.tps), ...(s.whole ? { whole: true as const } : {}), ref: `${by.provider}:${by.model}` };
};
/** The part of a session's kit that says which of the person's secrets it was opened with (Runtime.shapeOf). */
const secretsPrint = (kit: string) => /^secrets:\w+/.exec(kit)?.[0] ?? "";
/** Who a live session is in a thread. */
const liveKeyOf =(threadId: string, agentId: string) => `${threadId}:${agentId}`;
/**
  heard: when its tool last said anything (text, a step, tokens). quiet: the watchdog said so already.
  agentId: who works it. liner: install cards its agent asked for through Liner Code's tools, which
  expire with the turn like the tool's own requests. ends: what waits on the turn (a brief the lead called).
  winding: those briefs' own ends, which the turn waits for once it has stopped them (BRIEF_WIND_MS at most).
  briefs: the briefs that began in it, in order, with their snapshots, for the turn's end to tell which it took back (tookBackOf).
  wrote: how those briefs wrote, for the sidekick's own speed in the turn (Thread.speed).
*/
type Turn = { abort: AbortController; started: number; session?: ProviderSession; turn: number; heard?: number; quiet?: boolean; agentId?: string; liveKey?: string; liner?: Set<string>; ends?: Set<() => void>; winding?: Set<Promise<void>>; marker?: string; briefs?: BriefMark[]; wrote?: Wrote[]; /** The person's reactions it was given (bot-reply.ts), with the item each lot went in on: marked as told once it is known they were heard. */ told?: { list: Untold; after: string }[] };
/**
  A "don't ask again this session": `rule` a command's rules (ruleParts) or a tool's name (`tool`), `skill` a skill's
  folder in full. `label` is what the card offered and what forgetting it names.
*/
type Grant = { kind: GrantKind; label: string; parts: string[]; tool?: boolean };
/** A sidekick's brief at work in a thread: how to stop it, its session (for a steer), and the row it shows on. */
/** by: who stopped it, when it was stopped: you from its row, the cap, or Liner Code when it tried to send an agent of its own. */
type Brief = { abort: AbortController; row: string; taskId: string; liveKey: string; provider: ProviderId; session?: ProviderSession; by?: "row" | "cap" | "agent" | "replaced" };
/** One ephemeral subagent at work in a thread (subagent.ts): how to stop or steer it, and its mode. */
type SubagentRun = { abort: AbortController; row: string; taskId: string; mode: "read" | "write"; session?: ProviderSession; by?: "row" | "cap" | "agent" };
/** An answer to a request; `scope` is where an add-on goes, from its install card; `level`: a no that no person said (the session's level, a rule, a routine's limits), whose words a driver passes on as they are, never as the person's. */
type Answer = { allow: boolean; reason?: string; scope?: "all" | "project"; level?: boolean };
/** How long a turn may say nothing before the watchdog says so: longer while one of its commands runs (a build, the tests). */
export const QUIET_MS = 4 * 60_000;
export const QUIET_STEP_MS = 12 * 60_000;
/** What a turn shows besides its words that makes it more than empty (Runtime.runTurn): every one of them is work done or said. */
const PRODUCED = new Set<Item["kind"]>(["reasoning", "tool", "plan", "checkpoint", "approval", "question", "proposal", "error", "limit", "notice", "pr", "design", "page", "offer", "review"]);
/** How often the watchdog beats (Runtime.beat). */
const WATCH_MS = 30_000;
/** What the agent is told of a message about lines in its change. */
const aboutLines = (a: NonNullable<QueuedMessage["anchor"]>, text: string) => `About ${a.file}:${a.line}${a.endLine && a.endLine !== a.line ? `-${a.endLine}` : ""} in your last change:\n\n${text}`;

/**
  A compaction beside the chat (Runtime.compact): what ends it, the session it runs on, the messages sent meanwhile by their id in the queue,
  and whether it was given up for taking too long. `before`: nobody pressed it, and it is only worth doing while the cache still
  holds (compact-ahead.ts), until then.
*/
type Compaction = { abort: AbortController; sent: Set<string>; session?: ProviderSession; late?: true; before?: number };
/**
  show: put your message on the timeline. prompt: what the agent is sent, when it differs from what shows. note: a line under your message.
  files: your attachments, saved on disk. wake: a turn the tool began by itself, run on the session that began it instead of sending a message.
  part: a turn that carries on yours (a fix the Reviewer sent back), shown as part of it. why: why it went, said when you ask.
  review: false when nothing it changes goes to the Reviewer (a side chat, a goal's turns, a fix, which its round reads).
  from: who the message is from when it isn't the person (contracts/src/bots.ts Sender): a bot's brief, or Liner Code waking a bot.
*/
type TurnOptions = { from?: Sender; /** Liner Code's own word for the tool with a message given again: why it wasn't answered. */ beside?: string; design?: DesignMark; show?: boolean; /** What the person reads of the message (UserShown), kept on its item only. */ shown?: UserShown; anchor?: { file: string; line: number; endLine?: number }; review?: boolean; prompt?: string; note?: string; files?: string[]; wake?: { session: ProviderSession; w: WakeTurn }; part?: TurnPart; why?: string; /** A bot's turn it woke for by itself (bot-wakes.ts): put on the turn's mark, and it notifies only as its run says. */ woke?: { runId: string; routineId?: string; waitId?: string }; /** A turn of the person's goal (goalTurn). */ goal?: true; /** The person's message given again after a turn that got nowhere (turnAgain): shown already, and theirs all the same. */ again?: boolean; /** What started this turn gives it again itself when it got nowhere (wakeBot's `ended`). */ owned?: true; /** In a bot's own chat: the message this one answers (bot-reply.ts), quoted ahead of its words. */ reply?: ReplyTo; /** In a bot's own chat: what was picked on the card this message settled, told ahead of its words too. */ answered?: Record<string, string> };
/**
  How a turn ended, from runTurn: done, stopped (by you, or by the spending cap), error, waiting
  (something asks you), limited (out of usage); and whether it left a checkpoint.
*/
export type TurnEnd = { turn: number; status: "done" | "stopped" | "error" | "waiting" | "limited"; changed: boolean };
/** What the agent is told of a goal you set, on its first turn. */
const goalAsk = (text: string) => `${text}\n\n(This is a goal: work toward it now and keep going across turns. Check it's really met, by running what proves it. When it is, end your reply with the line GOAL MET. If you can't get there, say why and end with GOAL BLOCKED.)`;
/** What's sent on your behalf to carry a turn on (after a restart, or when a usage window reopens). */
const CONTINUE = "Continue where you left off.";
/** What stands before the person's words that a turn which got nowhere had been told (again.ts leftUnheard). */
const LEFT_WORDS = "(From Liner Code: the person also wrote this, while the turn before this one ran. That turn ended before you answered, so answer it now too.)";
/** Words said into a running turn, as its tool is told them: with the message they answer, or the lines they are about. */
const wordsOf = (said: Extract<Item, { kind: "user" }>[]) => said.map((x) => (x.reply ? `${replyNote(x.reply)}\n\n${x.text}` : x.anchor ? aboutLines(x.anchor, x.text) : x.text)).join("\n\n");
/** What a call that would run something for another computer's mirror is told (Runtime.mirror). */
export const MIRROR = "This session runs on another computer. Liner Code here only shows it, and sends that computer your messages, stops and answers.";
/** The notice a turn that carries on after a restart starts with; counted, so a turn that brings the engine down can't loop. */
const CARRIED = "Liner Code stopped while this turn ran, so it carries on where it left off.";
const GAVE_UP = "Liner Code stopped mid-turn again";
/** How many times the Reviewer sends work back before it's yours. */
const ROUNDS = 2;
/** A command that reaches outside this Mac (a push, a merge or a post, a send, a copy to another machine): risk.ts reads it, with why. */
export { leavesMac };
/** How long a tool counts as out of usage when it doesn't say when that ends. */
const LIMIT_UNKNOWN_MS = 3_600_000;
/** A turn's ETA (Thread.eta): from this session's last few finished turns on its model, when it has enough of them. */
const ETA_TURNS = 5;
const ETA_FEWEST = 3;
/**
  How long a turn should take, in ms: the median of this session's own finished turns on the model when there are
  enough, else of yours on that tool and model over 30 days, else nothing (too little to go by says nothing).
*/
export function etaOf(own: number[], recent: number[]): number | undefined {
  const median = (xs: number[]) => {
    const v = [...xs].sort((a, b) => a - b);
    const mid = v.length >> 1;
    return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  };
  const mine = own.slice(-ETA_TURNS);
  if (mine.length >= ETA_FEWEST) return median(mine);
  return recent.length >= ETA_FEWEST ? median(recent) : undefined;
}
/** How long a tool may take to say how full a session's context is while a pick is made (Runtime.pickCompact). */
const CONTEXT_WAIT_MS = 5000;
/** How long after a window reopened a session still carries on by itself: one left a week wakes on a stale job. */
const LIMIT_STALE_MS = 24 * 3_600_000;
/** How long a queued message that went is remembered as gone (Runtime.drained): an app's copy of the queue is never that old. */
const DRAINED_MS = 3_600_000;
/** The tools that only edit files in the project, by the name each provider asks with (Claude Code's, Codex's apply_patch, ACP's "edit" kind). */
const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit", "apply_patch", "edit"]);
/** The tools that only read or search, by the name each hands over: Claude Code's, and the ACP and OpenCode kinds. */
const READ_TOOLS = new Set(["Read", "NotebookRead", "Grep", "Glob", "LS", "read", "search", "grep", "glob", "list"]);
/** Where a folder really is, or its own path where that can't be told. */
const realpathOf = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};
/** A command naming a key or a folder of them (acp.ts, keyPlace: by the path alone, not by a word like "token" in a search). */
const namesKeys = (command: string) => shellWords(command).some((w) => keyPlace(w.replace(/["']/g, "")));
/**
  Whether an ask's files reach into git's own folder or name a file HEAD (risk.ts, gitPlace), from the project and once
  links are followed (acp.ts, gitInside): a hook written there (`.git/hooks/pre-commit`) runs on the next `git commit`,
  and Auto runs that. Such an edit is never Auto's, nor a rule's: it comes to you below Full.
*/
const editsGit = (fields: { label: string; value: string }[], cwd: string) => fields.some((f) => f.label === "File" && gitInside(cwd, f.value));
/**
  The same for a command that writes: whether a word of it leads into git's own folder through a link of the project (`echo … > x/config`,
  x a link to .git), from the folder it runs in (`at`) and every one a cd takes it to. The allowlist (risk.ts, routine) reads a word by its
  letters, and refuses .git and a HEAD by those itself, so only a word that is neither as written is followed here (`git reset HEAD` names no file).
*/
const linksToGit = (command: string, at: string, cwd: string) => {
  // One that can't be split for sure is never let by on this account (risk.ts, wordsNamed); on Windows the parser doesn't read its commands.
  const named = wordsNamed(command) ?? (process.platform === "win32" ? shellWords(command).map((w) => w.replace(/["']/g, "").replace(/^\d*[<>]+/, "")) : undefined);
  if (!named) return true;
  const words = named.flatMap((w) => [...new Set([w, w.replace(/^[^=]*=/, ""), w.replace(/^-[A-Za-z]+/, "")])].filter(Boolean)).flatMap((w) => (/^[~$]/.test(w) ? [`./${w}`] : w.includes("\\") ? [w, w.replace(/\\/g, "\\\\")] : [w]));
  return runWords(at, undefined, words, homedir()).words.some((w) => !gitPlace(relative(cwd, w.at)) && gitInside(cwd, w.at));
};
/**
  Where a command the allowlist let by for its letters leads all the same, through a link of the project: out of it (acp.ts, linkedWord),
  unless into a temporary folder at Auto (`temp`), or into git's own folder. From the project and from the folder it runs in (`runs`),
  whose links are others than the project's own. Only the words that name a place are looked up on the disk (risk.ts, placesOf).
*/
const ledBy = (command: string, cwd: string, runs: string, temp?: (path: string) => boolean): ApprovalWhy | undefined => {
  const placed = placesOf(command);
  for (const at of new Set([cwd, runs])) {
    const out = linkedWord(placed, at, (p) => inFolder(cwd, p) || Boolean(temp?.(p)));
    if (out !== undefined) return { kind: "outside", text: `it names ${out}, outside the project` };
    if (linksToGit(placed, at, cwd)) return { kind: "changes", text: "it reaches into git's own folder, whose hooks and settings run code" };
  }
  return undefined;
};
/**
  Whether an ask's edit names a file outside `cwd`, once links are followed (acp.ts, inFolder): a swarm worker's worktree keeps
  its changes apart only while it edits inside it, and a link in it can lead into the person's checkout.
*/
const editsOutside = (fields: { label: string; value: string }[], cwd: string) => fields.some((f) => (f.label === "File" || f.label === "Path") && f.value && !inFolder(cwd, resolve(cwd, f.value)));
/**
  What Read only forbids of what a tool asks to do, by the ask itself: a command that changes things (one that only reads is
  allowed), a file edit (Claude Code's Edit and Write, Codex's apply_patch, an ACP agent's edit, delete or move), and more access
  for Codex's sandbox, and what its driver knows to change things (ApprovalRequest.changes: a worktree, a schedule). Other asks (a
  connection's tool, a fetch) aren't the level's to refuse: they still come as a card.
*/
export function readForbids(req: Pick<ApprovalRequest, "tool" | "rule" | "fields" | "changes" | "walled">, cwd?: string) {
  const command = req.fields.find((f) => f.label === "Command")?.value;
  if (req.changes) return true;
  if (command !== undefined) return !onlyReads(command, cwd, undefined, { walled: req.walled });
  return EDIT_TOOLS.has(req.tool) || req.rule === "Edit" || ["delete", "move", "execute", "shell", "permissions"].includes(req.tool);
}
/** What the model hears when a command that only reads names a key, or a place Read only doesn't read by itself. */
const READ_FAR = "This session is Read only, and this command names a key or reads outside the project, so Liner Code refused it without asking anyone. Read files inside the project, or say what you need from there.";
/** What the model hears when Read only refused its step outright. A command may well only read: what form is known goes with it (reads.ts). */
const READ_REFUSED = (command: boolean, setting?: string) => setting ? `This session is Read only, and this repository's own git settings or hooks have a program git would start here, or take in another file: ${setting}. So Liner Code refused this command without asking anyone. Git commands that read files or commits are refused here because of it: read the files themselves, and tell the person which setting it is.` : `This session is Read only, so Liner Code refused this ${command ? "command" : "change"} without asking anyone. Don't try to change files or run commands that change anything; read, and say what you would change instead.${command ? " If it only reads, write it plainly: one program after another with |, && or ;, no loop, no $( ), no script. Of sed and awk only sed -n '10,20p' and awk 'NR>=10 && NR<=20 {print $1}' are known." : ""}`;
/** The setting of the repository's a git command was refused for, where that is all that kept it from being a read (reads.ts gitStarts). */
const settingOf = (req: ApprovalRequest, command: string | undefined, cwd: string) => {
  const names: string[] = [];
  return command !== undefined && onlyReads(command) && !onlyReads(command, cwd, undefined, { walled: req.walled, names }) ? names[0] : undefined;
};
type Waiter<T> = { resolve: (v: T) => void; reject: (e: Error) => void };
/** A compaction: a command to the session the tool has, so nothing can go in front of it. */
const COMPACT = /^\/compact\s*$/;
/**
  What a model wrote for an agent (a bot's brief, a sidekick's, a subagent's), as its tool gets it: words, never one of the person's
  commands, which may run lines of a shell as it is read, with nobody asked. Antigravity finds a command anywhere in a prompt.
*/
const onlyWords = (provider: ProviderId, text: string) => (familyOf(provider) === "antigravity" ? inertSlashes(text, false) : asWords(text));
/**
  A /goal or /reviewer that waited in the queue: Liner Code's own commands, which go as they would
  have, not as words to the agent.
*/
function commandOf(q: Pick<QueuedMessage, "text" | "files" | "anchor">) {
  if (q.files?.length || q.anchor) return null;
  const text = q.text.trim();
  if (/^\/reviewer$/.test(text)) return { reviewer: true as const };
  // Joined with the next message it would be neither: it goes alone, as a turn of its own (below).
  if (/^\/compact$/.test(text)) return { compact: true as const };
  const goal = /^\/goal\s+([\s\S]+)$/.exec(text)?.[1];
  return goal && !/^(stop|clear|off)$/i.test(goal) ? { goal } : null;
}

/**
  How long a one-off read (quiet) may take before it's given up, unless its caller says otherwise. The Reviewer's
  read is the longest there is: a diff of up to 60,000 characters (about 15,000 tokens), and files it opens to
  check it, by a model that may be slow and free. A few minutes covers that; ten leave room for a slow one twice
  over, and still end a read whose model never answers before the session looks stuck for good.
*/
export const READ_MS = 10 * 60_000;
/** How long the Reviewer may take over one read: the longest a quiet read gets. */
export const REVIEW_MS = READ_MS;
/** The least time between two of a session's doing lines (Thread.doing): steps can start many times a second, the sidebar reads one. */
export const DOING_MS = 700;
/** The doing line while the Reviewer reads a change: the tip the session's bar shows for it (Session.tsx). */
export const REVIEWING = "The Reviewer is reading the changes";
/**
  How long a tool has to end its turn after Stop before Liner Code gives up on it (untilStopped): its live session is closed, which
  ends its process and what it marked, the turn ends as stopped, and the next message resumes the session, as a quiet read does when
  it gives up. A tool that winds down normally ends well inside it.
*/
export const STOP_GRACE_MS = 15_000;
/** How long after a finished step's words were said a think or an answer is worth saying ("Thinking", "Writing its answer"): a short one between two steps never shows. */
export const THINK_MS = 2500;
/** How long a session opened ahead of a message (warm) waits for one before it's closed, and how many may wait at once. */
export const WARM_MS = 10 * 60_000;
const WARM_MAX = 2;
/**
  How long a session's tool stays open with nothing happening in its thread before it's closed, to come back by resuming on the
  next turn or warm (idleCheck): an idle Claude Code holds about 130 MB (160 MB with Liner Code's own server beside it), and ten
  sessions used in a day kept ten of them up. A close isn't free, though: each close and resume runs your SessionEnd and
  SessionStart hooks, starts your own MCP servers again (a browser server loses its page while the model still thinks it has
  it), and puts Claude Code's shell back in the session's folder. So it waits 30 minutes:
  a session you come back to within a stretch of work
  keeps its process, and over a working day nearly as much memory comes back as with a shorter wait.
*/
export const IDLE_MS = 30 * 60_000;
/**
  The same for a bot's work that has ended with no message of yours in it: you read what it did, and land it. A few bots working
  through their lines would otherwise leave a tool open for each piece, more than two gigabytes for eighteen of them.
*/
export const IDLE_DONE_MS = 2 * 60_000;
/**
  The same while this computer is short of memory (machine.ts shortOf, the notice the app shows): what a close costs is less than
  every app swapping, so only sessions of the last few minutes keep their tool.
*/
export const IDLE_SHORT_MS = 5 * 60_000;
/** "10 minutes", "1 minute", "30 seconds". */
export const spanOf = (ms: number) => (ms >= 60_000 ? `${Math.round(ms / 60_000)} minute${Math.round(ms / 60_000) === 1 ? "" : "s"}` : `${Math.max(1, Math.round(ms / 1000))} second${Math.max(1, Math.round(ms / 1000)) === 1 ? "" : "s"}`);
/** A quiet read that ran out of time: its model never answered. */
export class QuietTimeout extends Error {
  readonly ms: number;
  constructor(ms: number) {
    super(`The model didn't answer in ${spanOf(ms)}. Try again in a moment.`);
    this.ms = ms;
  }
}

/** Why a model asked apart (Runtime.apart) gave nothing: its plan or its service is at its limit (`limit`), it is asked too much just now (`busy`), or anything else, in words. What was used counts all the same. */
export class ApartFailed extends Error {
  readonly limit: boolean;
  readonly busy: boolean;
  readonly tokens: number;
  constructor(message: string, o: { limit?: boolean; busy?: boolean; tokens?: number } = {}) {
    super(message);
    this.limit = o.limit === true;
    this.busy = o.busy === true;
    this.tokens = o.tokens ?? 0;
  }
}
/** How long a reply to a customer may take before it is given up. */
const APART_MS = 120_000;
/** Claude Code asks a service that says no ten times over, for minutes: a customer's reply is better given up, for the backup or the person. */
const APART_ENV = { CLAUDE_CODE_MAX_RETRIES: "2" };
/**
  Whether a service's no is about something used up, which lasts: it says so (a plan, a quota, a day's or a week's share), or names a time
  more than a minute away. Any other is too many at one moment: that is over by itself, so it holds no model back from anybody.
*/
export const usedUp = (message: string, until?: number) =>
  (until !== undefined && until - Date.now() > 60_000) || /(?<![a-z])(?:usage|quota|plan|credits?|balance|billing|budget|spend(?:ing)?|payment|5-?hour|per day|daily|week(?:ly)?|month(?:ly)?)(?![a-z])/i.test(message);
/** The longest wait a service may ask for before one more try, and the wait where it names none. */
const APART_WAIT_MAX = 20_000;
const APART_WAIT = 4_000;
/**
  A stranger's words as a tool reads them: Claude Code takes "@/etc/hosts" for a file to open and Codex "$name" for a skill to read in,
  wherever they stand in a message. A word joiner after the mark keeps each just words, to the tool and the model alike.
*/
export const inertWords = (s: string) => s.replace(/[@$](?=[\p{L}\p{N}_./~:"'\\{(-])/gu, (m, at: number, all: string) => (m === "$" && /[\d]/.test(all[at + 1]) ? m : m === "@" && at > 0 && /[\p{L}\p{N}._+-]/u.test(all[at - 1]) ? m : `${m}\u2060`));

export class Runtime {
  private live = new Map<string, Live>();
  private turns = new Map<string, Turn>();
  private watchdog: NodeJS.Timeout;
  /** When the watchdog last beat (beat): a gap far longer than its beat is time this computer spent paused. */
  private beatAt = Date.now();
  /**
    Who answers a web search or fetch ask without stopping the turn: Liner headless sets it when the person let its bot answer
    asks. Returns the line the timeline says it with, or undefined to show the card as ever. Unset on the desktop.
  */
  botAnswer?: (threadId: string, what: "web search" | "web fetch", title: string) => string | undefined;
  private approvals = new Map<string, Waiter<Answer>>();
  /** The access level each open card of a tool's was asked at. */
  private cardLevel = new Map<string, Access>();
  private questions = new Map<string, Waiter<Record<string, string> | null>>();
  private proposals = new Map<string, Waiter<{ approve: boolean; note?: string; plan?: string }>>();
  /** "Don't ask again … this session", per thread. */
  private grants = new Map<string, Grant[]>();
  /** "Don't ask again this turn": the turn it was given in, per thread. Cleared as that turn ends, however it ends. */
  private turnGrants = new Map<string, number>();
  /** Notices that describe a setting, said once a session (TurnSink.notice's `once`), per thread. */
  private toldOnce = new Map<string, { setting: string; told: Set<string> }>();
  /** The PR card's test runs, one per thread, and how to stop each. */
  private prTests = new Map<string, Promise<PrTestResult>>();
  private prStops = new Map<string, AbortController>();
  /**
    Work in flight for a thread (a turn, what follows it, a review), counted so it can nest. While
    it lasts, a message waits in the queue rather than starting a second turn beside it, and the
    queue goes when it ends.
  */
  private busy = new Map<string, number>();
  /** Threads you stopped while work was in flight: nothing more starts, and the queue waits for you. */
  private halted = new Set<string>();
  /** Threads whose turn Liner Code stopped, not you: for a lower access level it couldn't hold the turn to (accessChanged), or a tool it no longer runs on (retool). */
  private levelStops = new Set<string>();
  /**
    Threads whose running turn something other than you stopped (stop's `by`): the spending cap, an app through Liner MCP,
    Liner Security. Read as that turn ends: it doesn't say you stopped it, and it's news, since nobody was there to see it.
  */
  private notYours = new Set<string>();
  /** Threads whose queue Stop kept for you: an edit of it doesn't send it, your next message does. */
  private kept = new Set<string>();
  /** Threads you sent a message to after Stop, as the stopped turn wound down: that's your next message, and the queue goes when it has. */
  private released = new Set<string>();
  /**
    The design mark of a message sent from Liner Design (thread.send's `design`) that waits in the queue, by the queued message's
    id: it goes with that message when the message becomes a turn, and nowhere else (a command or a removed message drops it).
    Kept in memory only, on purpose: a message still queued when the engine restarts goes without its note, and the agent reads
    the design through design_files and design_selection instead. Accepted for now.
  */
  private queuedDesign = new Map<string, DesignMark>();
  /**
    Queued messages with a line for the person (shown) that the app just took out of a thread's queue, by thread and then
    by id, the last 20 a thread: put back in that thread's queue, they keep it. One that went (Send now, as a steer or a
    message) is forgotten here when it goes, so putting it back after can't bring its line.
  */
  private leftQueue = new Map<string, Map<string, QueuedMessage>>();
  /** Threads a routine is working in right now, with nobody watching. */
  private unattended = new Set<string>();
  private quitting = false;
  /** Turns the quit itself cut (shutdown), and nobody stopped. */
  private quitCut = new Set<string>();
  /**
    Set while a server's engine goes down or restarts once idle (main.ts, LINER_SERVER): what it says to a message, which starts no
    new turn meanwhile, and no bot wakes. Turns already going run on to their end.
  */
  draining?: string;
  /** When each tool that ran out of usage has it again: a limit is the account's, whichever session met it. */
  private limitedUntil = new Map<string, number>();
  /** Keys you added, by provider; handed to the tools that use them, never written to disk. */
  keys = new Map<string, string>();
  /** The names of keys that are kept on this computer and couldn't be opened, until each is set again: what one is for says so (endpoint.ts detect). */
  stuckKeys = new Set<string>();
  /** On a server (server-models.ts): why a tool the person's Mac let its bots use isn't here now, a sentence; undefined for any other. */
  missing?: (provider: ProviderId) => string | undefined;
  /** On a server (server-models.ts): whether the person's Mac lets a bot there think with a model, and why not; undefined where that isn't the Mac's to say. */
  lent?: (agent: string) => { no?: string } | undefined;
  /** The promo's relay: the voucher stays here, and its model's tool is given a key of this run's (promo.ts). */
  promo = new PromoRelay(() => this.keys.get(endpointKey(VOUCHER.id)));
  /** What's installed, kept up to date by the API, for choosing a Reviewer. */
  providerInfo: ProviderInfo[] = [];
  /** Your add-ons: the connections each session's tool gets beside Liner Code's own server. */
  addons?: Addons;
  /** The person's secrets (vault.ts): what each session's tool is given, and their values out of what comes back. None headless, or on a server. */
  vault?: Vault;
  /** Known values out of a text, for what cuts one short before the store sees it (OpenOptions.hide). */
  private hide = (s: string) => this.vault?.hide(s) ?? s;
  /** Asks for a secret answered with a yes in Vault's own way (answerSecret): the only yes such a card takes. */
  private secretYes = new Map<string, "save" | "once">();
  /** Puts a session's worktree back when it's gone: the API's, which knows how. */
  worktreeBack?: (threadId: string) => Promise<void>;
  /** What a turn waits for before its prompt goes, beside the snapshot and the tool opening: Liner Design's "as it was" copies (canvas.ts turnReady, set by main.ts). */
  beforeTurn?: (threadId: string, turn: number) => Promise<void>;
  private store: Store;
  private env: NodeJS.ProcessEnv;

  private tools?: AgentTools;
  /** The running totals each open session last reported (Codex reports totals, not each step). */
  private totals = new WeakMap<ProviderSession, Partial<Usage>>();
  /** A turn a tool began by itself while the thread was busy: it runs when the thread is free, before your queue. */
  private wakes = new Map<string, { agentId: string; session: ProviderSession; w: WakeTurn }>();
  /** Work that ended well in a thread, and who did it, told once everything that follows it (a check, a fix) is done too. */
  private finished = new Map<string, string>();
  /** Queued messages that went, and when: an edit of the queue made from a copy from before can't bring them back. Kept an hour (DRAINED_MS). */
  private drained = new Map<string, number>();
  /** Limits already carried on from when their window reopened, by thread and reset time, so each goes once. */
  private reopened = new Set<string>();
  /** The lead's `sidekick` calls its tool showed as rows this turn, by thread, for the briefs to take on (sidekickRow). */
  private sideRows = new Map<string, { id: string; input?: string; taken?: boolean }[]>();
  /** The lead's `subagent` calls its tool showed as rows this turn, by thread, for subagents to take on (subagentRow). */
  private subagentRows = new Map<string, { id: string; input?: string; title?: string; taken?: boolean }[]>();
  /** The brief a sidekick works now, by thread. */
  private briefs = new Map<string, Brief>();
  /** Ephemeral subagents at work now, by thread and then taskId (multiple read-only subagents may run in parallel). */
  private subagents = new Map<string, Map<string, SubagentRun>>();
  /** Concurrency slots for parallel read-only subagents, per thread. */
  private subagentSlots = new Map<string, { active: number; waiters: (() => void)[] }>();
  /** The briefs of a thread in line, one after another: the last one's end. */
  private briefLine = new Map<string, Promise<void>>();
  /** Every brief from its call to its end, waiting in line or at work, by its row's taskId: Stop on a waiting one's row cancels it alone. */
  private lined = new Map<string, { threadId: string; stop: AbortController }>();
  /** How long one brief may run (SIDEKICK_MS), here so a test can shorten it. */
  sidekickMs = SIDEKICK_MS;
  /** How long one subagent call may run (SUBAGENT_MS), here so a test can shorten it. */
  subagentMs = SUBAGENT_MS;
  /** Optional override for parallel read-only subagents per thread (otherwise Settings.subagentMax, default 4). */
  subagentMaxConcurrent?: number;
  /** The least time a brief is started with (BRIEF_MIN_MS), here so a test can shorten it. */
  briefMinMs = BRIEF_MIN_MS;
  /** How long a lead's tool waits on a call to Liner Code's tools unless it says less (LINER_WAIT_SEC), here so a test can shorten it. */
  linerWaitMs = LINER_WAIT_SEC * 1000;
  /** How long a turn waits for the briefs it stopped to wind down (BRIEF_WIND_MS), here so a test can shorten it. */
  briefWindMs = BRIEF_WIND_MS;
  /** How long the Reviewer may take over one read (REVIEW_MS), here so a test can shorten it. */
  reviewMs = REVIEW_MS;
  /** The least time between two of a session's doing lines (Thread.doing), here so a test can shorten it. */
  doingMs = DOING_MS;
  /** How long a think or an answer after a finished step waits before it is said (THINK_MS), here so a test can shorten it. */
  thinkMs = THINK_MS;
  /** How long a tool has to end its turn after Stop (STOP_GRACE_MS), here so a test can shorten it. */
  stopGraceMs = STOP_GRACE_MS;
  /** How long a turn waits, once its tool is open, for the note of files changed since the last turn (EDITS_MS), here so a test can shorten it. */
  editsMs = EDITS_MS;
  /** Each running session's doing line as last sent, the newer one waiting out doingMs, and a think or an answer waiting out thinkMs (`later`), by thread. */
  private doingSent = new Map<string, { at: number; next?: string; timer?: NodeJS.Timeout; last?: string; think?: NodeJS.Timeout; later?: string }>();
  /** How long a session opened ahead of a message waits for one (WARM_MS), here so a test can shorten it. */
  warmMs = WARM_MS;
  /** How long a session sits idle before its tool is closed (IDLE_MS), here so a test can shorten it. */
  idleMs = IDLE_MS;
  /** The shorter wait while memory is short (IDLE_SHORT_MS), whether it is, and how that is asked: here so a test can say. */
  idleShortMs = IDLE_SHORT_MS;
  private short = false;
  memoryShort = async () => shortOf(await machineLoad()).includes("memory");
  idleDoneMs = IDLE_DONE_MS;
  /** Whether a session is a bot's work that has ended, with no message of the person's in it (bots.ts). */
  botsDone?: (t: Thread) => boolean;
  /** Whether a thread's worktree is being set up or put back: the API's, which does that. Nothing of it is closed for idleness meanwhile. */
  settingUp?: (threadId: string) => boolean;
  /**
    The openings under way, by live key: a second one for the same key (a message sent while warm opens it) waits for the first
    and then finds its session live, rather than starting a second tool beside it.
  */
  private opening = new Map<string, Promise<unknown>>();
  /** Liner-native Teamwork & Swarm orchestrator (shared board + hibernating worker pool across all CLIs and APIs). */
  readonly swarm: SwarmManager;

  constructor(store: Store, env: NodeJS.ProcessEnv, tools?: AgentTools) {
    this.store = store;
    this.env = env;
    this.tools = tools;
    this.swarm = new SwarmManager({
      home: store.home,
      thread: (id) => this.store.thread(id),
      projectPath: (projectId) => this.store.project(projectId).path,
      projectWorktreePlace: (projectId) => this.store.project(projectId).worktreePlace,
      settings: () => this.store.settings,
      emit: (e) => this.store.emit(e),
      patchThread: (id, patch) => this.store.patchThread(id, patch),
      resolveCoordinator: (threadId) => {
        const r = this.resolve(this.store.thread(threadId));
        const ref = `${r.provider}:${r.model}`;
        return { provider: r.provider, model: r.model, label: this.labelOf(ref), ref };
      },
      resolveModel: (modelRef) => {
        const clean = modelRef.replace(/^@/, "");
        const { provider, model } = splitModel(clean);
        if (!providers[provider]) throw new Error(`Provider "${provider}" is not available.`);
        const ref = `${provider}:${model || "default"}`;
        return { provider, model: model || "default", label: this.labelOf(ref), ref };
      },
      defaultWorkerModel: (threadId, _role, reader) => this.workerModel(threadId, reader),
      modelEfforts: (modelRef) => {
        const { provider, model } = splitModel(modelRef.replace(/^@/, ""));
        const info = this.modelOf(provider, model);
        return info ? { efforts: info.efforts, defaultEffort: info.defaultEffort } : undefined;
      },
      openWorkerSession: ({ threadId, member, cwd, soul, resume, portOffset, effort, turnFor }) => {
        const t = this.store.thread(threadId);
        const { provider, model } = splitModel(member.model);
        const p = providers[provider];
        if (!p) throw new Error(`Provider "${provider}" is not available for @${member.name}.`);
        const access: Access = member.mode === "read" ? "read" : t.access;
        const workerEnv: NodeJS.ProcessEnv = { ...this.envFor(provider), [THREAD_ENV]: threadId, ...(portOffset ? { LINER_WORKTREE_PORT_OFFSET: String(portOffset) } : {}) };
        this.keysGiven(provider, t);
        return p.open({
          home: this.store.home,
          cwd,
          model: model || "default",
          // Resolved by the swarm against the worker's own model's levels, never the session's word passed to a model without it.
          effort: effort ?? "",
          ...this.compactFor(provider, model || "default"),
          access,
          soul: [soul, memoryNote(this.store.home, t.projectId, cwd, this.store.projects.find((p) => p.id === t.projectId)?.path)].filter(Boolean).join("\n\n"),
          resume,
          sidekick: true,
          swarm: true,
          ...this.looksOnce(provider),
          turnFor: takesTurns(this.countedAs(provider)) ? turnFor : undefined,
          guard: this.guardOf(t),
          env: workerEnv,
          hide: this.hide,
          mcp: this.tools?.serverFor(threadId, { swarm: member.canDelegate ? "orchestrator" : "worker", swarmWorker: member.name }) ?? undefined,
        });
      },
      agentEffort: (threadId) => this.store.agent(this.store.thread(threadId).agent).effort,
      // OpenCode runs one server for all on the same provider, and another where the person picked where it compacts (opencode-server.ts wants).
      serverOf: (modelRef) => {
        const { provider, model } = splitModel(modelRef.replace(/^@/, ""));
        const { compactAt, holds } = familyOf(this.runsOn(provider)) === "opencode" ? this.compactFor(provider, model || "default") : {};
        return compactAt && holds?.works ? `${provider} ${opencodeFree(compactAt, holds.works)}` : provider;
      },
      countedAs: (provider) => this.countedAs(provider),
      isCoordinatorBusy: (threadId) => this.isRunning(threadId),
      wakeCoordinator: (threadId, text, shown) => this.send(threadId, text, "queue", undefined, undefined, undefined, shown),
      logUsage: (rec) => this.store.logUsage(rec),
      approve: (threadId, memberName, req, signal, reads, apart) => {
        // A worker that only reads works in the session's own folder, with no worktree to keep its changes apart: what its
        // tool hands over is held to Read only whatever the session's level, or Auto would let it edit the person's checkout.
        if (reads && readForbids(req)) return Promise.resolve({ allow: false, level: true, reason: READ_REFUSED(req.fields.some((f) => f.label === "Command")) });
        const t = this.store.thread(threadId);
        const turn = this.turns.get(threadId)?.turn ?? t.turns;
        // A writer in its own worktree is judged there (apart), not in the session's folder: else a write into the person's
        // checkout reads as in-folder work and goes ahead at Auto.
        const cards = this.sink(threadId, turn, signal, t.agent, true, apart);
        const tagged = { ...req, title: `@${memberName}: ${req.title}` };
        return cards.api.approve(tagged, signal).finally(() => cards.end());
      },
      // A team's rows are agents too: the session counts them as each starts or finishes, as a tool's own agents. The count at a
      // turn's end alone came before the coordinator was marked waiting, and kept "1 agent" at work on a finished session.
      putItem: (threadId, item, log) => {
        const was = item.kind === "tool" && item.agent ? this.store.timeline(threadId).findLast((x) => x.id === item.id) : undefined;
        // Every row of the team is put each time one of them changes: one that reads as it does already is no news, or forty agents tell the app forty rows for each step of one.
        if (log === false && was && JSON.stringify(was) === JSON.stringify(item)) return;
        this.store.putItem(threadId, item, log);
        if (item.kind === "tool" && item.agent && ((was?.kind === "tool" ? agentState(was) : undefined) !== agentState(item) || (was?.kind === "tool" && was.agent?.waits) !== item.agent.waits)) this.countAgents(threadId);
      },
      turnOf: (threadId) => this.turns.get(threadId)?.turn ?? this.store.thread(threadId).turns,
      // A team's work put in the folder between turns is a change of the session's like an agent's own: Changes shows it, it counts
      // to review, a commit takes it and an undo puts it back. During a turn the turn's own snapshots see it.
      beforeGather: async (threadId) => (this.turns.has(threadId) ? null : `${threadId}/gather-${Date.now().toString(36)}`),
      gathered: async (threadId, from, to) => {
        // Asked again where the engine ended before it could say it had: the same change is put once.
        const id = `cp_team_${to.slice(0, 20)}`;
        if (!this.store.threads.some((x) => x.id === threadId) || this.store.timeline(threadId).some((x) => x.id === id)) return;
        const files = await changes(this.folderOf(threadId), from, to);
        if (!files.length || !this.store.threads.some((x) => x.id === threadId)) return;
        this.store.putItem(threadId, { kind: "checkpoint", id, turn: this.store.thread(threadId).turns, at: Date.now(), files, from, to });
        this.store.patchThread(threadId, { toReview: this.toReview(threadId) });
      },
      // The turn it came in after was held back from saying done (hold): said now that the work is in, or as what the person has to do.
      gatherEnded: (threadId, how, text) => {
        if (this.isRunning(threadId)) return;
        // A bot's work isn't told as done (tellDone), but what it asks is, as any question of it.
        const t = this.store.threads.find((x) => x.id === threadId);
        const who = this.finished.get(threadId) ?? (t?.work ? this.nameOf(t, t.agent) : undefined);
        if (how === "asks" || how === "off") {
          this.finished.delete(threadId);
          if (who && how === "asks") this.store.emit({ type: "notify", threadId, kind: "waiting", title: `${who} needs you`, body: text ?? "" });
        } else this.tellDone(threadId);
        this.idleNowFor(threadId);
      },
      forgetWorkerKey: (threadId, worker) => this.tools?.forgetSwarmWorker(threadId, worker),
      resetCoordinatorSession: (threadId) => {
        const cur = this.store.threads.find((x) => x.id === threadId);
        if (!cur) return;
        this.drop(liveKeyOf(threadId, cur.agent));
        if (cur.providerSession || cur.sessions?.[cur.agent]) {
          const nextSessions = cur.sessions ? { ...cur.sessions } : undefined;
          if (nextSessions) delete nextSessions[cur.agent];
          this.store.patchThread(threadId, {
            providerSession: undefined,
            forkSession: undefined,
            sessions: nextSessions && Object.keys(nextSessions).length ? nextSessions : undefined,
          });
        }
      },
      listModels: () =>
        this.providerInfo
          .filter((p) => p.available && p.signedIn !== false && p.id !== "demo")
          .flatMap((p) => p.models.slice(0, 12).map((m) => ({ ref: `${p.id}:${m.id}`, label: m.label, provider: p.label }))),
    });
    // A queue found on starting up is held, as one Stop kept: a thread that doesn't carry on doesn't send it on an edit.
    // One sent as the computer had no internet isn't kept: it was on its way, and goes when the line is back (offline.ts).
    for (const t of store.threads) {
      if (t.queue?.some((q) => !q.offline)) this.kept.add(t.id);
      if (!t.remote && t.queue?.some((q) => q.offline)) this.net.hold(t.id);
      if (t.anyway) store.patchThread(t.id, { anyway: undefined });
    }
    // Restore "this session" approval grants saved on threads so engine restarts don't drop them.
    for (const t of store.threads) if (t.grants?.length) this.grants.set(t.id, t.grants);
    // A "Use <fast model>" message the last run of the engine didn't see to its end: the session's own model comes back.
    // What that message ran on stays known (onceTried), so where its turn goes on, it goes on there.
    for (const t of store.threads)
      if (t.onceFrom && !t.remote) {
        store.patchThread(t.id, { onceTried: { turn: t.turns, run: { model: t.onceFrom.once, ...(t.onceFrom.onceEffort !== undefined ? { effort: t.onceFrom.onceEffort } : {}) } } });
        this.putBackOnce(t.id);
      }
    if (tools) tools.turnOf = (threadId) => this.turns.get(threadId)?.turn ?? this.store.thread(threadId).turns;
    this.watchdog = setInterval(() => {
      this.beat();
      this.resumeLimited();
      void this.easeMemory();
      // Timelines nobody has used in a while go from memory (read again from their logs when asked for): never one at work.
      this.store.letGoTimelines((id) => this.isRunning(id) || this.prTests.has(id) || this.briefs.has(id) || Boolean(this.subagents.get(id)?.size) || this.wakes.has(id));
    }, WATCH_MS);
    this.watchdog.unref?.();
    // A session deleted (its log gone too) leaves nothing of it here.
    store.on((e) => void (e.type === "thread.removed" && this.forgetThread(e.id)));
    if (tools)
      tools.cwdOf = (threadId) => {
        const t = this.store.threads.find((x) => x.id === threadId);
        return t ? (t.worktree?.path ?? this.store.project(t.projectId).path) : null;
      };
  }

  /** Whether the engine is quitting: no turn starts any more (bots.ts goingDown). */
  get quits() {
    return this.quitting;
  }
  isRunning(threadId: string) {
    return this.turns.has(threadId) || this.busy.has(threadId);
  }
  /** Whether a session may be changing files in its folder now: not one that only compacts, which touches none. */
  inFolder(threadId: string) {
    return this.isRunning(threadId) && !this.compactions.has(threadId);
  }
  /** Whether a thread's tool works now, in a turn or compacting beside the chat: nothing closes its session under it. */
  private atWork(threadId: string) {
    return this.turns.has(threadId) || this.compactions.has(threadId);
  }

  /**
    Whether a session is another computer's mirror (Thread.remote, computers.ts): nothing of it runs here, no turn, review,
    check, warm-up or carrying on. What you do to it goes to that computer's inbox from api.ts; these are the last line.
  */
  mirror(threadId: string) {
    return isRemote(this.store.threads.find((x) => x.id === threadId));
  }

  /** A routine's work step in this thread, from start to end: it runs with nobody watching. */
  async unattendedTurn<T>(threadId: string, work: () => Promise<T>) {
    this.unattended.add(threadId);
    try {
      return await work();
    } finally {
      this.unattended.delete(threadId);
    }
  }

  /**
    A queue Stop kept goes now, as the person's next message would let it: a group's Go on (bot-groups.ts) carries a session
    on whose queue its Stop kept, and nothing else would send it.
  */
  releaseQueue(threadId: string) {
    if (!this.kept.delete(threadId)) return;
    if (!this.isRunning(threadId)) this.drain(threadId);
  }

  /**
    A session of a group the person stopped or ended (bot-groups.ts): held work, a held or ended group's chat or work. Nothing in it
    carries on by itself.
  */
  private groupHolds(t: Thread) {
    const task = t.work ? this.store.botTasks?.find((x) => x.id === t.work!.taskId) : undefined;
    if (!this.groupsOn && t.work?.groupId) return offHolds(t, task, this.store.timeline(t.id));
    if (task?.held) return true;
    // Work the group stopped for good (taken out, given to a helper, ended) doesn't carry on by itself either, out of plan as it was.
    if (task?.stoppedBy && task.state !== "line" && task.state !== "working") return true;
    const id = t.room ?? t.seat ?? t.work?.groupId;
    const g = id ? this.store.botGroups?.find((x) => x.id === id) : undefined;
    return Boolean(g && (g.ended !== undefined || g.state === "held"));
  }

  /**
    Holds a thread while `work` runs; when the last hold ends, what you queued meanwhile goes. `aside`: a compaction beside the chat
    (compact), which is no word of yours and no turn: a queue Stop kept stays kept, and a team's lead isn't at work.
  */
  private async hold<T>(threadId: string, work: () => Promise<T>, aside?: Compaction): Promise<T> {
    const n = this.busy.get(threadId) ?? 0;
    // A new piece of work after a stop starts afresh.
    if (!n) {
      this.halted.delete(threadId);
      // One with nothing in it is no queue: a Stop marks the session all the same, and a bot's message would be held by that alone.
      if (!aside || !this.store.threads.find((x) => x.id === threadId)?.queue?.length) this.kept.delete(threadId);
      this.released.delete(threadId);
    }
    this.busy.set(threadId, n + 1);
    if (!n && !aside) this.swarm.onCoordinatorTurn(threadId, "working");
    try {
      return await work();
    } finally {
      const left = (this.busy.get(threadId) ?? 1) - 1;
      if (left > 0) this.busy.set(threadId, left);
      else {
        this.busy.delete(threadId);
        // The work it held (a turn, its review, a wake, a rewind) is something happening: the idle clock starts again from here.
        this.touch(threadId);
        // A team's work that comes in as this turn ends is part of what it set off: done is told once that is in (gatherEnded).
        const comes = !this.halted.has(threadId) && this.swarm.comesIn(threadId);
        if (!comes) this.tellDone(threadId);
        // A yes for one turn ended with it, or a rule changed meanwhile: out of the tool's process before anything else runs in it.
        this.secretsChanged(threadId);
        if (!this.halted.delete(threadId)) {
          this.swarm.onCoordinatorTurn(threadId, "waiting");
          if (comes && !this.swarm.bringing(threadId)) this.tellDone(threadId);
          if (aside) this.drainAside(threadId, aside.sent);
          else this.drain(threadId);
        }
        // You pressed Stop: a turn the tool began by itself meanwhile stops too, like the rest of the work.
        // What you sent after it releases the queue.
        else {
          this.swarm.onCoordinatorTurn(threadId, "waiting", true);
          this.dropWake(threadId);
          if (this.released.delete(threadId)) this.drain(threadId);
          else this.kept.add(threadId);
        }
        this.idleNowFor(threadId);
      }
    }
  }

  /**
    Called when the last hold on a thread ends and nothing followed it (onIdle): the bots look at it then. A thread that is
    busy again (its queue went, a goal took another turn) isn't idle. Whatever it throws stays out of the hold that ended.
  */
  onIdle?: (threadId: string) => void;
  /** Told when a turn takes the person's own words (personSpoke): a group chat's count of messages between bots starts again (bot-groups.ts). */
  onPersonSpoke?: (threadId: string) => void;
  /** Whether group chats are on, as the bots were made (bots.ts Bots.groupsOn). */
  groupsOn = GROUPS_ON;
  /** Whether a turn of a bot's chat was one between bots (bot-asks.ts): it is given again by them, so it never carries on by itself. */
  betweenBots?: (threadId: string, turn: number) => boolean;
  /** What a bot's own chat is told with its next turn and not before (bot-wakes.ts), taken as that turn begins; unset or "" for nothing. */
  noteFor?: (threadId: string) => string | undefined;
  /** Whether bots here have apps to use (bots.ts): their chats are told of them, as they are offered the tools. */
  appsOn?: () => boolean;
  /** Which kind of computer a bot has here, if any (desk/service.ts). */
  deskOn?: (b: Bot) => "desktop" | "browser" | undefined;
  /** Whether nothing of a bot's thread may start by itself now, as all bots are paused (bot-pause.ts): only the person's own message starts a turn there. */
  botsHeld?: (t: Thread) => boolean;
  /** Whether a bot's chat has a backup model of its own to go on with (bot-backup.ts), which Carry on at a limit then leaves to it. */
  botsBackup?: (t: Thread) => boolean;
  /** Whether a thread's turn is a bot's own, which bot-stuck.ts watches: the quiet notice for a turn with no step running is left to it. */
  botsWatch?: (t: Thread) => boolean;
  /** The turn running in a thread and when its tool was last heard, for bot-stuck.ts; undefined with none running. */
  quietOf(threadId: string): { turn: number; heard: number } | undefined {
    const live = this.turns.get(threadId);
    return live ? { turn: live.turn, heard: live.heard ?? live.started } : undefined;
  }
  /**
    A bot's session goes on from where Liner stopped it (Resume after Pause all, Try again after a stuck turn), with no message shown,
    as after a restart: nothing of the person's settles and no cap is lifted. A turn stopped before it said or did anything is given its
    message again: its tool may never have had it (it was still starting), and "Continue" says nothing of it. `files`: what they attached
    to the message it goes on with, for a model that takes over from another and is told the whole conversation (bot-backup.ts). False,
    and nothing done, when it may not start now.
  */
  goOn(threadId: string, why: string, files?: string[], review?: boolean): boolean {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || this.quitting || this.draining || this.mirror(threadId) || this.frozenWords(t) || this.isRunning(threadId) || t.archived || t.status === "limited" || this.asking(threadId) || this.pastCap(t) || this.botOf(t)?.paused) return false;
    const again = files ? null : this.givenAgain(threadId, t.turns);
    void this.hold(threadId, async () => {
      await this.worktreeBack?.(threadId).catch(() => {});
      if (again) return this.turnAgain(threadId, { ...again, o: { ...again.o, beside: why } });
      await this.turn(threadId, CONTINUE, t.agent, { prompt: `${CONTINUE}\n\n${why}`, show: false, review: review ?? (Boolean(t.work) && t.bot === undefined), ...(files?.length ? { files } : {}) });
    }).catch(() => {});
    return true;
  }
  /**
    Ends the agents a session left at work after its turn: each is stopped, then the session that runs them is closed, as a tool that
    can't stop one alone still ends with it. Its rows say stopped, and the session opens again for its next turn.
  */
  async endAgents(threadId: string) {
    const running = () => this.store.timeline(threadId).filter((x): x is Extract<Item, { kind: "tool" }> => x.kind === "tool" && Boolean(x.agent) && agentState(x) === "running");
    await Promise.all(running().map((x) => this.stopAgent(threadId, x.id).catch(() => false)));
    if (!this.isRunning(threadId)) await this.closeThread(threadId);
    if (!this.store.threads.some((t) => t.id === threadId)) return;
    for (const x of running()) this.store.putItem(threadId, { ...x, agent: { ...x.agent!, state: "stopped" }, ...(x.status === "running" ? { status: "stopped" as const } : {}) });
    this.countAgents(threadId);
  }
  /** Told at each beat of the watchdog, once time this computer slept is taken off every turn's silence (beat): bot-stuck.ts looks then. */
  onBeat?: (now: number) => void;
  /** What waited in a bot's thread while all bots were paused (a turn its tool began by itself, a bot's queued message) goes now. */
  letGo(threadId: string) {
    if (!this.isRunning(threadId) && !this.kept.has(threadId)) this.drain(threadId);
  }
  /** The person's words are in the turn running in a thread now (personSpoke). */
  private spokeNow(threadId: string) {
    this.spoke.add(threadId);
    try {
      this.onPersonSpoke?.(threadId);
    } catch (e) {
      console.error("[runtime] onPersonSpoke", e);
    }
  }
  private idleNowFor(threadId: string) {
    // One the quit cut hasn't ended: whoever waits on it hears how it ends once it has carried on.
    // Nor is one whose team's work is on its way into the folder free yet: it is told so as that ends (gatherEnded).
    if (!this.onIdle || this.isRunning(threadId) || this.quitCut.has(threadId) || this.swarm.bringing(threadId)) return;
    try {
      this.onIdle(threadId);
    } catch (e) {
      console.error("[runtime] onIdle", e);
    }
  }

  /**
    Work that rewrites a thread or takes it away (a rewind, an undo, a delete), held from start to end.
    As after Stop, no turn,
    review or wake starts meanwhile. A message sent meanwhile waits in the queue and goes when this
    ends; a queue that was here already stays held for your next message.
  */
  exclusive<T>(threadId: string, work: () => Promise<T>): Promise<T> {
    return this.hold(threadId, () => {
      this.halted.add(threadId);
      return work();
    });
  }

  /** "Done", once for all the work a message set off, when it ended done (not waiting on you, stopped or failed). */
  private tellDone(threadId: string) {
    const who = this.finished.get(threadId);
    this.finished.delete(threadId);
    const t = this.store.threads.find((x) => x.id === threadId);
    // A bot's work that ended well is said by its bot, in its chat: while the bot is there and not paused, and its task hasn't
    // ended, it isn't said twice. A turn the person starts there after the result went is told as any session's is.
    const bot = t?.work ? this.store.bots.find((b) => b.id === t.work!.botId && !b.retired) : undefined;
    const working = t?.work && this.store.botTasks.some((x) => x.id === t.work!.taskId && x.state === "working");
    if (bot && !bot.paused && working) return;
    if (who && t && t.status === "done" && !this.halted.has(threadId)) this.store.emit({ type: "notify", threadId, kind: "done", title: `${who} is done`, body: t.title });
  }

  /**
    A card asked with no turn running has settled (askLiner's, askQuestions', the PR card's tests once they ran): what you
    queued meanwhile waited on it, and nothing else would send it, so it goes now, unless a turn runs, something else still
    waits on you, or Stop kept the queue.
  */
  private afterOutsideAsk(threadId: string) {
    if (!this.store.threads.some((x) => x.id === threadId) || this.isRunning(threadId) || this.kept.has(threadId)) return;
    this.drain(threadId);
  }

  /** What you wrote while it worked goes next, as one message, unless something waits on you. */
  private drain(threadId: string) {
    // Quitting, its tools are being ended: what waits stays, marked to go once the next engine is up.
    if (this.quitting) return this.waitQueued(threadId);
    // No internet: what waits stays in the queue, where you can edit it, and goes when the line is back (offline.ts).
    if (this.offlineFor(threadId)) return this.waitQueued(threadId);
    // Nothing goes in a chat of a bot that moved away, or is still on its way here: it runs on the other computer.
    const frozen = this.store.threads.find((x) => x.id === threadId);
    if (frozen && this.frozenWords(frozen)) {
      this.wakes.delete(threadId);
      return;
    }
    // A turn the tool began by itself goes first: it happened before what you queued.
    // With all bots paused it stays, for Resume (letGo).
    const paused = Boolean(frozen && this.botsHeld?.(frozen));
    const waking = paused ? undefined : this.wakes.get(threadId);
    if (!paused) this.wakes.delete(threadId);
    if (waking?.w.pending()) {
      void this.hold(threadId, () => this.wakeNow(threadId, waking)).catch(() => {});
      return;
    }
    // This engine is going down (server-mode.ts) and starts no turn: what you wrote stays, marked to go once the next one is up.
    if (this.draining) return this.waitQueued(threadId);
    const t = this.store.threads.find((x) => x.id === threadId);
    const queued = t?.queue ?? [];
    if (!t || !queued.length || t.status === "limited" || t.archived) return;
    if (this.asking(threadId, { side: true })) return;
    // Messages from someone other than the person (a bot's brief, contracts/src/bots.ts Sender) never go joined with another
    // sender's: the first run of one sender's goes, the rest next time. One from a bot waits while the session is past its
    // spending cap, which only the person lifts; then the person's own waiting messages go first.
    if (queued.some((q) => q.from)) {
      const capped = this.pastCap(t);
      // Asked of the whole timeline, an ask put before the first turn too.
      const held = capped || paused || this.asking(threadId);
      let start = 0;
      if (queued[0].from && held) {
        start = queued.findIndex((q) => !q.from);
        if (start < 0) return;
      }
      let end = start + 1;
      while (end < queued.length && sameSender(queued[end].from, queued[start].from)) end++;
      const run = queued.slice(start, end);
      // A sender's words are words: no command of the person's is read in them.
      if (run[0].from) return this.drainFrom(threadId, queued, start, end);
      // The person's run, up to the next sender's message: from here on as it always went.
      return this.drainOwn(threadId, queued, start, end);
    }
    this.drainOwn(threadId, queued, 0, queued.length);
  }

  /**
    A compaction beside the chat is over, however it ended: what the person sent meanwhile (`sent`) goes now, by the rules of sending
    and not those of a queue, since it waited for nothing else. It answers a card left open, is the go-ahead past a limit, and goes ahead
    of a queue Stop kept, which goes after it as it always did. With nothing sent, that queue stays kept.
  */
  private drainAside(threadId: string, sent: Set<string>) {
    const t = this.store.threads.find((x) => x.id === threadId);
    const queued = t?.queue ?? [];
    const start = queued.findIndex((q) => sent.has(q.id) && !q.from);
    if (!t || start < 0) return void (this.kept.has(threadId) || this.drain(threadId));
    this.kept.delete(threadId);
    // What holds any message back holds this one too, and a turn the tool began by itself meanwhile goes first (drain).
    if (this.quitting || this.draining || t.archived || this.offlineFor(threadId) || this.frozenWords(t) || this.wakes.get(threadId)?.w.pending()) return this.drain(threadId);
    let end = start + 1;
    while (end < queued.length && sent.has(queued[end].id) && !queued[end].from) end++;
    this.drainOwn(threadId, queued, start, end);
  }

  /** One other sender's waiting messages queued[start, end) go, as one message of theirs. The rest stay. */
  private drainFrom(threadId: string, queued: QueuedMessage[], start: number, end: number) {
    const run = queued.slice(start, end);
    const one = run.length === 1 ? run[0] : undefined;
    const text = one ? one.text : run.map((q) => q.text).join("\n\n");
    const files = run.flatMap((q) => q.files ?? []);
    this.store.patchThread(threadId, { queue: [...queued.slice(0, start), ...queued.slice(end)] });
    for (const [id, at] of this.drained) if (Date.now() - at > DRAINED_MS) this.drained.delete(id);
    for (const q of run) this.drained.set(q.id, Date.now());
    for (const q of run) this.queuedDesign.delete(q.id);
    const from = run[0].from;
    void this.hold(threadId, () => this.dispatch(threadId, text, undefined, files.length ? files : undefined, undefined, one?.shown, undefined, from)).catch(() => {});
  }

  /** With no internet, what would go from a session's queue now is marked to go when the line is back (sendWaited). What waits for something else stays as it is. */
  private waitQueued(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t) return;
    this.net.hold(threadId);
    if (!t.queue?.some((q) => !q.offline) || t.status === "limited" || t.archived || this.asking(threadId, { side: true })) return;
    this.store.patchThread(threadId, { queue: t.queue.map((q) => ({ ...q, offline: true as const })) });
  }

  /**
    The internet is back: what was sent meanwhile goes as it would have with a line, by the rules of sending (dispatch) and not
    those of a queue. It answers a question left open, is the go-ahead past a limit, and wakes a session put away. What Stop kept
    in the same queue stays where it is until then.
  */
  private sendWaited(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t) return;
    // Going down, it keeps its mark for the next engine.
    if (this.draining) return;
    const all = t.queue ?? [];
    const start = all.findIndex((q) => q.offline);
    if (start < 0) {
      if (!this.isRunning(threadId) && !this.kept.has(threadId)) this.drain(threadId);
      return;
    }
    let end = start + 1;
    while (end < all.length && all[end].offline && sameSender(all[end].from, all[start].from)) end++;
    const queued = all.map(({ offline: _, ...q }) => q);
    this.store.patchThread(threadId, { queue: queued });
    // A cut turn that went on sends them as it ends; a bot that moved away is written to where it lives.
    if (this.isRunning(threadId) || this.frozenWords(t)) return;
    // Another sender's words settle nothing of the person's and lift no cap, so they wait on for those.
    if (queued[start].from) return void (this.botsHeld?.(t) || this.asking(threadId) || this.pastCap(t) || this.drainFrom(threadId, queued, start, end));
    this.drainOwn(threadId, queued, start, end);
  }

  /** The person's waiting messages queued[from, to) go, as one message, a command on its own in its place. The rest stay. */
  private drainOwn(threadId: string, all: QueuedMessage[], from: number, to: number) {
    const t = this.store.thread(threadId);
    const queued = all.slice(from, to);
    // A command goes on its own, in its place: what came before it first, what came after once it's done. So does a message sent for one turn on another model, and one that answers a message.
    const at = queued.findIndex((q) => commandOf(q));
    const alone = queued.findIndex((q) => q.once || q.reply || commandOf(q));
    const going = alone > 0 ? queued.slice(0, alone) : alone === 0 ? queued.slice(0, 1) : queued;
    this.store.patchThread(threadId, { queue: [...all.slice(0, from), ...all.slice(from + going.length)] });
    for (const [id, at] of this.drained) if (Date.now() - at > DRAINED_MS) this.drained.delete(id);
    for (const q of going) this.drained.set(q.id, Date.now());
    // The newest design mark among what goes: it rides with them only if they become a turn (a command drops it).
    const design = going.map((q) => this.queuedDesign.get(q.id)).filter(Boolean).at(-1);
    for (const q of going) this.queuedDesign.delete(q.id);
    const command = at === 0 ? commandOf(queued[0]) : null;
    if (command && !command.compact) {
      void (command.goal ? this.startGoal(threadId, command.goal) : this.review(threadId, t.turns, 1)).catch(() => {});
      return;
    }
    const files = going.flatMap((q) => q.files ?? []);
    // On its own it goes as it would have; joined with others, a message about lines says so in words.
    const only = going.length === 1 ? going[0] : undefined;
    const text = only ? only.text : going.map((q) => (q.anchor ? aboutLines(q.anchor, q.text) : q.text)).join("\n\n");
    // What the person reads goes with a message that goes on its own; joined with others, the words are what was said.
    void this.send(threadId, text, "queue", only?.anchor, files.length ? files : undefined, design, only?.shown, only?.once, undefined, only?.reply).catch(() => {});
  }

  /** `unsteered`: it was sent to steer the running turn and its tool couldn't take it, so its row says why it waits. `offline`: it goes by itself when the internet is back (sendWaited). */
  private enqueue(threadId: string, text: string, files?: string[], anchor?: TurnOptions["anchor"], design?: DesignMark, shown?: UserShown, unsteered = false, from?: Sender, offline = false, once?: string | OnceRun, reply?: ReplyTo) {
    const t = this.store.thread(threadId);
    const id = uid("q");
    this.compactions.get(threadId)?.sent.add(id);
    if (design) this.queuedDesign.set(id, design);
    this.store.patchThread(threadId, { queue: [...(t.queue ?? []), { ...(from ? { from } : {}), id, text, at: Date.now(), ...(files?.length ? { files } : {}), ...(anchor ? { anchor } : {}), ...(shown ? { shown } : {}), ...(unsteered ? { unsteered: true } : {}), ...(offline ? { offline: true as const } : {}), ...(once ? { once: typeof once === "string" ? { model: once } : once } : {}), ...(reply ? { reply } : {}) }] });
  }

  /** A message that didn't start waits in the queue, where you can edit, send or drop it, like one Stop kept. */
  keepQueued(threadId: string, text: string, files?: string[], anchor?: TurnOptions["anchor"], shown?: UserShown, once?: OnceRun, reply?: ReplyTo) {
    this.enqueue(threadId, text, files, anchor, undefined, shown, false, undefined, false, once, reply);
    this.kept.add(threadId);
  }

  /**
    You edited, reordered or took out queued messages. The list comes from the app's copy, which may be
    from before the queue went: what already went stays gone, and what's left goes now if nothing runs.
  */
  setQueue(threadId: string, queue: QueuedMessage[]) {
    // What the person reads of a queued message is only ever the engine's own, kept with the text it was stored with: the
    // app's copy can't bring one in, and a text changed in the app is the person's own words now, so its line goes.
    const was = new Map((this.store.thread(threadId).queue ?? []).map((q) => [q.id, q]));
    // One the app took out and puts back (a Send now that failed): its line comes back from what the engine kept of it.
    const left = this.leftQueue.get(threadId) ?? new Map<string, QueuedMessage>();
    for (const [id, q] of left) if (!was.has(id)) was.set(id, q);
    const t = this.store.patchThread(threadId, {
      queue: queue
        .filter((q) => !this.drained.has(q.id))
        .map(({ shown: _, from: _from, reply: _reply, ...q }) => {
          const old = was.get(q.id);
          // Who sent it is the engine's own too (a bot's brief stays a bot's): the app's copy can't make one the person's or a bot's.
          // So is the message it answers: the app's copy can't bring in a quote, and an edited message still answers the same one.
          return { ...(old?.from ? { from: old.from } : {}), ...q, ...(old?.shown && old.text === q.text ? { shown: old.shown } : {}), ...(old?.reply ? { reply: old.reply } : {}) };
        }),
    });
    // What this edit took out, kept a short while for a put-back; what is in the queue again is no longer "taken out".
    const now = new Set((t.queue ?? []).map((q) => q.id));
    for (const id of now) left.delete(id);
    for (const [id, q] of was) if (!now.has(id) && (q.shown || q.reply) && !this.drained.has(id)) left.set(id, q);
    while (left.size > 20) left.delete(left.keys().next().value!);
    if (left.size) this.leftQueue.set(threadId, left);
    else this.leftQueue.delete(threadId);
    // A design mark goes with its message: one neither in the queue nor kept for a put-back has nothing left to ride with.
    for (const id of was.keys()) if (!now.has(id) && !left.has(id)) this.queuedDesign.delete(id);
    // One Stop kept for you waits on, edited: taking a message out of it doesn't send the rest.
    if (t.queue?.length && !this.isRunning(threadId) && !this.kept.has(threadId)) this.drain(threadId);
    return this.store.thread(threadId);
  }

  /**
    The tool began a turn by itself (a wake turn): it runs as a turn
    of its own, now if the thread is free, else when the work in flight ends. After you pressed Stop
    it stops too, unseen, as your queue waits.
  */
  private wake(threadId: string, agentId: string, w: WakeTurn) {
    const session = this.live.get(liveKeyOf(threadId, agentId))?.session;
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!session || !t || t.archived || this.halted.has(threadId) || this.awayWords(t)) return w.cancel();
    if (this.isRunning(threadId) || this.botsHeld?.(t)) {
      this.wakes.get(threadId)?.w.cancel();
      this.wakes.set(threadId, { agentId, session, w });
      return;
    }
    void this.hold(threadId, () => this.wakeNow(threadId, { agentId, session, w })).catch(() => {});
  }
  private async wakeNow(threadId: string, k: { agentId: string; session: ProviderSession; w: WakeTurn }) {
    if (!k.w.pending()) return;
    // Dropped after Stop: let go, as dropWake does, or the tool keeps collecting a turn nobody will run (acp.ts own).
    if (this.halted.has(threadId) || this.away(threadId)) return k.w.cancel();
    // Its process holds a secret the session may no longer have (secretsChanged is ending it): nothing of it runs on.
    const [key, live] = [...this.live].find(([, l]) => l.session === k.session) ?? [];
    const now = key ? this.kitNow(key) : undefined;
    if (!live || (now && secretsPrint(now.kit) !== secretsPrint(live.kit))) return k.w.cancel();
    // Nor in one that loaded the project's own files and they changed since the person trusted them: its next turn opens it again and
    // asks (openSession), and this one has no message to open it with.
    // Nor in one whose endpoint has another key or address now: it would call the service with what was taken away or replaced.
    const old = k.session.outdated?.();
    if (old) {
      k.w.cancel();
      const t = this.store.thread(threadId);
      this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn: t.turns, at: Date.now(), text: `${this.resolve(t, k.agentId).agent.name} was about to carry on by itself${k.w.why ? `: ${k.w.why}` : ""}. ${old === "endpoint" ? "Its API endpoint's key or address changed, so Liner Code stopped it there. Send a message to go on." : "This project's own files changed since you trusted them, so Liner Code stopped it there. Send a message to go on, and you're asked about them first."}` });
      return this.drop(key!);
    }
    const name = this.resolve(this.store.thread(threadId), k.agentId).agent.name;
    // One that answers a message of yours needs no line saying why it runs: your message stands right above it.
    await this.turnNow(threadId, "", k.agentId, { show: false, review: false, wake: { session: k.session, w: k.w }, ...(k.w.answers ? {} : { note: `${name} carries on by itself${k.w.why ? `: ${k.w.why}` : ", with no message from you"}.` }) });
  }
  private dropWake(threadId: string) {
    this.wakes.get(threadId)?.w.cancel();
    this.wakes.delete(threadId);
  }

  /**
    Said when a turn runs at another effort than the one picked: the model doesn't take it, and this is the nearest it has.
    Only a level the person picked (the session's own, or their agent's) is spoken of, since one nobody picked is nothing to
    explain. On a model with no levels at all only the session's own is: an agent's level there is one it carries from
    elsewhere (the Demo's, saved before it had none; an agent made for another model), not a choice made for this model, so
    "Demo has no Low effort" on every first turn told the person of a pick they never made. And only the first turn it applies, since the same words each turn would bury the conversation. A session's
    timeline is what remembers it, so a restart doesn't say it again: another model, level or outcome is said once more.
  */
  effortNote(t: Thread, agentId = t.agent) {
    const r = this.resolve(t, agentId);
    // "" is no level, as unset is: the session's own, else the agent's, else none.
    const own = agentId === t.agent ? t.effort : undefined;
    const picked = own || this.store.agent(agentId).effort;
    // Ultracode in a pair isn't a level the model lacks: it is off there, and the picker says so.
    const asked = agentId === t.agent && isPair(t) ? pairLevel(picked) : picked;
    if (!asked || r.effort === asked) return "";
    // No level sent because its tool hasn't said yet which this model takes (the tool list not read yet after a start, a model
    // its list doesn't hold): that isn't "has none", and a note written now would stay in the timeline, wrong, for good.
    const info = this.modelOf(r.provider, r.model);
    if (!r.effort && !info) return "";
    if (!own && !info?.efforts?.length) return "";
    const word = (id: string) => [ULTRACODE, ULTRATHINK].find((e) => e.id === id)?.label ?? effortOf(id).label;
    const name = this.labelOf(`${r.provider}:${r.model}`);
    const note = r.effort ? `${name} has no ${word(asked)} effort, so this turn runs at ${word(r.effort)}, the nearest it has.` : `${name} has no ${word(asked)} effort, so this turn runs at the effort its tool picks.`;
    return this.store.timeline(t.id).some((x) => x.kind === "notice" && x.text === note) ? "" : note;
  }

  /**
    The effort a model runs at when `asked` is wanted: `asked` when its tool lists it for the model, else the nearest it lists
    (a level picked for another model, or one its tool no longer lists). With none near (a word of another tool's, Ultracode on
    a model without extra high) it is the model's default, else "": the tool is given no level and runs at its own, never at
    one the model doesn't take. Nothing asked, or a model whose tool lists no levels for it (a model id you added, one its
    catalog lists bare, an older Claude model, any model before the tools are known), is given none, since a word the tool
    never offered for it is forwarded as it is and may be refused or misread. Claude Code's Ultracode and Ultrathink are
    levels of the app's own, so they go only where claude.ts (claudeRow) lists them for the model: Ultracode where Claude
    Code lists extra high, Ultrathink where it doesn't say the model lacks adaptive thinking. The tool's default model
    ("default" or none) goes by the model its tool marks as its default.
  */
  effortFor(provider: string, model: string, asked: Effort | undefined): Effort {
    if (!asked) return "";
    const info = this.modelOf(provider, model);
    if (!info?.efforts?.length) return "";
    const near = nearestEffort(asked, info.efforts, info.defaultEffort);
    return info.efforts.some((e) => e.id === near) ? near : (info.defaultEffort ?? "");
  }

  /** The level a model's tool marks as its default, when it lists it for the model; else "", the tool's own. */
  defaultEffortOf(provider: string, model: string): Effort {
    const info = this.modelOf(provider, model);
    return info?.defaultEffort && info.efforts?.some((e) => e.id === info.defaultEffort) ? info.defaultEffort : "";
  }

  /** A model as its tool's list has it, the tool's default model for "default" or none; undefined while the list doesn't hold it (or isn't read yet). */
  private modelOf(provider: string, model: string): ModelInfo | undefined {
    const models = this.providerInfo.find((p) => p.id === provider)?.models ?? [];
    return models.find((m) => m.id === model) ?? (!model || model === "default" ? models.find((m) => m.isDefault) : undefined);
  }

  /** How a tool compacts by itself, for one that can be told where (contracts compactChoices). An API endpoint's model runs on OpenCode, which can only over its server: not an OpenCode 1, nor one kept to ACP. An Antigravity before 1.5.32 read the word for it in a terminal alone. */
  private compactTool(provider: ProviderId): CompactTool | undefined {
    const family = isEndpoint(provider) ? "opencode" : familyOf(provider);
    // Liner Code Cli is told a size as it starts, in OpenCode's steps (endpoint.ts).
    if (family === "opencode" && this.runsOn(provider) === LINER_CLI_PROVIDER) return family;
    const version = this.providerInfo.find((p) => p.id === provider)?.version;
    if (family === "antigravity") return versionAtLeast(version, AGY_COMPACT_FROM) ? family : undefined;
    if (family === "opencode") return this.env.LINER_OPENCODE_ACP === "1" || (version !== undefined && !opencodeApiIn(version)) ? undefined : family;
    return family === "claude" || family === "codex" ? family : undefined;
  }
  /** Where the person had this model's tool compact by itself, as it is kept (Settings.compactAt); undefined is Auto. */
  private compactKept(provider: ProviderId, model: string): number | undefined {
    return this.compactTool(provider) ? this.store.settings.compactAt?.[`${provider}:${model}`] : undefined;
  }
  /** The one its tool is told: a pick made while the model held more is kept and not told, or a tool would compact at every step (contracts compactChoices). Where how much it holds isn't known, the tool itself keeps to what it can. */
  private compactAtOf(provider: ProviderId, model: string, usage?: Usage): number | undefined {
    const at = this.compactKept(provider, model);
    const holds = at === undefined ? undefined : this.holdsOf(provider, model, usage);
    return holds && !compactChoices(this.compactTool(provider)!, holds).includes(at!) ? undefined : at;
  }
  /** The size Claude Code keeps to by itself on a model, as a session with nothing picked last said it: no list of its says it. */
  private claudeAuto = new Map<string, number>();
  /**
    How much a model holds, as far as it is known: an endpoint's as it is declared, else as its tool's list says, else as a session on
    it said (`usage`). Claude Code's list says none, and OpenCode's says it only over the server Liner Code can tell where to compact.
  */
  private holdsOf(provider: ProviderId, model: string, usage?: Usage): ModelHolds | undefined {
    const way = plainWay(provider, this.store.settings);
    if (way?.kind === "http") {
      const { context } = endpointLimit(way.endpoint, !model || model === "default" ? (way.endpoint.models[0] ?? model) : model);
      return { works: context, most: context };
    }
    const listed = this.modelOf(provider, model)?.holds;
    if (listed) return listed;
    const said = usage?.contextWindow;
    const tool = this.compactTool(provider);
    // A session from before this was said has no word of where it compacts, so neither of what its model holds.
    if (!said || (tool === "claude" && !usage.modelWindow && !usage.compactAt)) return undefined;
    const most = usage.modelWindow ?? said;
    if (tool !== "claude") return { works: most, most };
    // What it says it works to is its own size while no pick is told it.
    const kept = this.compactKept(provider, model);
    const told = kept !== undefined && compactChoices(tool, { works: most, most }).includes(kept);
    return { works: this.claudeOwn(`${provider}:${model}`, usage) ?? (told ? most : said), most };
  }
  /** The size Claude Code keeps to by itself on a model (claudeAuto), kept with a session across a restart while something else is picked. */
  private claudeOwn(ref: string, usage?: Usage) {
    return this.claudeAuto.get(ref) ?? usage?.autoWindow;
  }
  /** What a session on this model opens with of where it compacts. `usage`: what one on it has said of its size. */
  private compactFor(provider: ProviderId, model: string, usage?: Usage): Pick<OpenOptions, "compactAt" | "holds"> {
    const at = this.compactAtOf(provider, model, usage);
    const holds = this.holdsOf(provider, model, usage);
    return { ...(at ? { compactAt: at } : {}), ...(holds ? { holds } : {}) };
  }

  /** "Auto-compact at" for the model a session is on (SessionInfo.compactPick). None for a session that runs on another computer, whose own Liner Code tells its tools. While something is picked there is always a row, or it couldn't be undone. */
  compactPick(threadId: string, live?: { autoCompact?: boolean } | null): CompactPick | undefined {
    const t = this.store.thread(threadId);
    if (isRemote(t) || t.lives || t.guest) return undefined;
    const { provider, model } = this.resolve(t);
    const tool = this.compactTool(provider);
    if (!tool) return undefined;
    const kept = this.compactKept(provider, model);
    const holds = this.holdsOf(provider, model, t.usage);
    const choices = holds ? compactChoices(tool, holds).map((at) => ({ at, from: compactsFrom(tool, at, holds.most) })) : [];
    // The person switched it off in the tool's own settings: where it would be makes no difference.
    if (kept === undefined && (!choices.length || live?.autoCompact === false)) return undefined;
    const at = this.compactAtOf(provider, model, t.usage);
    // Claude Code counts by the size it keeps to, the others by where they compact. On Auto a session says where that is itself, by the
    // person's own settings for the tool, or says nothing where those switch it off; else it is the tool's rule, where that is known.
    const said = !at && t.usage.contextWindow ? t.usage.compactAt : !holds || (tool === "claude" && !this.claudeOwn(`${provider}:${model}`, t.usage)) ? undefined : compactsAuto(tool, holds);
    const waits = this.live.get(liveKeyOf(t.id, t.agent))?.session.compactWaits?.();
    return { ...(kept !== undefined ? { at: kept } : {}), ...(kept !== at ? { unfit: true as const } : {}), ...(waits ? { waits: true as const } : {}), ...(said ? { auto: { at: tool === "claude" && holds ? holds.works : said, from: said } } : {}), choices };
  }

  /** The pick being made: another waits for it, or what one hears of a tool on Auto would be of the other's size. */
  private picking: Promise<unknown> = Promise.resolve();
  /**
    Picks where the tool of a session's model compacts by itself, for every session on that model (Settings.compactAt); null is Auto.
    One that is open takes it now where its tool can, else as it opens again for its next turn, resuming. The meters count by it from now on.
  */
  setCompactAt(threadId: string, at: number | null): Promise<void> {
    const made = this.picking.then(() => this.pickCompact(threadId, at));
    this.picking = made.catch(() => {});
    return made;
  }
  private async pickCompact(threadId: string, at: number | null) {
    if (this.mirror(threadId)) throw new Error(MIRROR);
    this.here(threadId);
    const t = this.store.thread(threadId);
    const { provider, model } = this.resolve(t);
    const pick = this.compactPick(threadId);
    const ref = `${provider}:${model}`;
    if (at !== null) {
      if (!pick) throw new Error("This model's tool can't be told where to compact.");
      if (!pick.choices.some((c) => c.at === at)) throw new Error("That isn't a size this model's tool can compact at.");
    }
    const tool = this.compactTool(provider);
    // What its own size is, before the pick takes its place: to say beside Auto, and to count by once Auto is back.
    if (tool === "claude" && pick?.at === undefined && pick?.auto) this.claudeAuto.set(ref, pick.auto.at);
    const { [ref]: _was, ...rest } = this.store.settings.compactAt ?? {};
    const next = at === null ? rest : { ...rest, [ref]: at };
    this.store.setSettings({ compactAt: Object.keys(next).length ? next : undefined });
    const holds = this.holdsOf(provider, model, t.usage);
    let auto: { works: number; from: number } | undefined;
    for (const [key, l] of this.live) {
      if (l.provider !== provider || !l.session.compactsAt) continue;
      const id = key.slice(0, key.indexOf(":"));
      const sidekick = key.endsWith("#sidekick");
      const on = this.store.threads.find((x) => x.id === id);
      const agentId = key.slice(id.length + 1, sidekick ? -"#sidekick".length : undefined);
      if (!on || this.resolve(sidekick ? { ...on, agent: "" } : on, agentId).model !== model) continue;
      // One that doesn't take it now is asked again as its next turn begins (update).
      if (!(await this.inTime(l.session.compactsAt(at ?? undefined))) || at !== null || auto || !holds) continue;
      const late = new Promise<null>((r) => setTimeout(() => r(null), CONTEXT_WAIT_MS).unref());
      const said = await Promise.race([Promise.resolve(l.session.context?.()).catch(() => null), late]);
      // One that opened with a pick says the whole window till it next asks its model (claude.ts compactsAt): that isn't its own size.
      if (said?.max && said.compactAt && said.max < holds.most) auto = { works: said.max, from: said.compactAt };
    }
    // With nothing known of its size there is no meter to put right.
    if (!tool || !holds) return;
    if (auto && tool === "claude") this.claudeAuto.set(ref, auto.works);
    const works = tool === "claude" ? (auto?.works ?? this.claudeOwn(ref, t.usage)) : holds.works;
    const window = at === null ? (works === undefined ? holds.most : windowSaid(tool, works)) : Math.min(at, holds.most);
    const from = at === null ? (auto?.from ?? (works === undefined ? undefined : compactsAuto(tool, holds))) : compactsFrom(tool, at, holds.most);
    for (const x of this.store.threads) {
      // One that runs on another computer counts by what is picked there.
      if (isRemote(x) || x.lives || x.guest || !x.usage.contextWindow) continue;
      const r = this.resolve(x);
      if (r.provider === provider && r.model === model) this.store.patchThread(x.id, { usage: { ...x.usage, contextWindow: window, compactAt: from, modelWindow: holds.most > window || from === undefined ? holds.most : undefined, autoWindow: at === null || tool !== "claude" ? undefined : this.claudeOwn(ref, x.usage) } });
    }
  }

  /**
    The bot a session is of: its chat's (a group chat's lead too), or the one whose work it is, while that bot isn't deleted. A
    deleted bot's work is an ordinary session, and so is a group's helper: it has no bot's name, job, memory or version.
  */
  private botOf(t: Pick<Thread, "bot" | "work">): Bot | undefined {
    if (t.bot === undefined && t.work?.helper) return undefined;
    const id = t.bot ?? t.work?.botId;
    return id === undefined ? undefined : this.store.bots?.find((b) => b.id === id && !b.retired);
  }

  /**
    Why nothing may start in a thread of a bot that moved to another computer (Bot.lives), in the person's words, or undefined:
    its own chat and seats, and a group chat any of whose bots moved, as a group lives on one computer. Nor in any group chat or seat
    while group chats are switched off.
  */
  frozenWords(t: Pick<Thread, "id" | "bot" | "room" | "seat" | "lives" | "guest">): string | undefined {
    const elsewhere = this.awayWords(t);
    if (elsewhere) return elsewhere;
    const bot = t.bot === undefined ? undefined : this.store.bots?.find((b) => b.id === t.bot);
    if (bot?.lives) return livesWords(bot);
    if (!this.groupsOn && (t.room ?? t.seat) !== undefined) return GROUPS_OFF;
    const g = (t.room ?? t.seat) === undefined ? undefined : this.store.botGroups?.find((x) => x.id === (t.room ?? t.seat));
    const away = g && membersOf(g).map((id) => this.store.bots?.find((b) => b.id === id)).find((b) => b?.lives);
    return away ? livesWords(away) : undefined;
  }

  /** Sessions being brought to the end of their step to go to another computer, or given back by this one (trips.ts, trip-guest.ts): nothing more starts in them, and what is written waits in the queue. */
  readonly moving = new Set<string>();
  /**
    Why nothing of a session may start here, in words, or undefined: it is on a server or on its way (Thread.lives), it is another
    computer's and doesn't run here now (Thread.guest), or it is being brought to its step's end to go. The one word on it: every way
    a turn starts asks here, the last of them too (turn, review), so it never runs in two places.
  */
  awayWords(t: Pick<Thread, "id" | "lives" | "guest">): string | undefined {
    if (t.lives) return t.lives.state === "leaving" ? `This session is on its way to ${t.lives.name}.` : `This session is on ${t.lives.name}. Bring it back to go on here.`;
    if (t.guest && t.guest.state !== "live") return "This session is another computer's, and doesn't run here now.";
    return this.moving.has(t.id) ? "This session is on its way to another computer." : undefined;
  }
  private away(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    return t && this.awayWords(t);
  }
  /** Refuses what would start or settle something in a session that isn't here (awayWords). */
  private here(threadId: string) {
    const away = this.away(threadId);
    if (away) throw new Error(away);
  }

  /**
    A bot's session whose context was opened with another of the bot's versions (Thread.botVersion: its job, or its memory as the
    person changed it) lets that context go: its live sessions end and what it would resume is cleared, so the next opening is
    fresh and is given the conversation so far (handoff, "restart"), with the job as it is now. The first turn only notes the version.
    So does a turn the bot woke for by itself (`woke`) in a long chat that went cold (wentCold). Never one the person's words start.
  */
  private botFresh(t: Thread, woke = false): Thread {
    const bot = this.botOf(t);
    const cold = woke && this.wentCold(t);
    if (!bot || (t.botVersion === bot.version && !cold)) return t;
    if (t.botVersion === undefined) return this.store.patchThread(t.id, { botVersion: bot.version });
    for (const key of [...this.live.keys()]) if (key.startsWith(`${t.id}:`)) this.drop(key);
    return this.store.patchThread(t.id, { botVersion: bot.version, providerSession: undefined, sessions: undefined, forkSession: undefined, ...(cold ? { usage: { ...t.usage, contextTokens: undefined } } : {}) });
  }
  /**
    Whether a chat is long and its tool's cache of it is gone (contracts WAKE_FRESH_CONTEXT): a bot's chat never ends, so each wake would
    pay for all of it again. Not while its last turn was cut or ran out of plan: the next one goes on with that work. Nor while agents
    it left at work still run: they end with the session. Nor in a talk of the person's (WAKE_FRESH_TALK_MS), which they go on with
    later the same day: they wrote there, or answered a card, and a summary would lose what they said.
  */
  private wentCold(t: Thread) {
    if ((t.usage.contextTokens ?? 0) < WAKE_FRESH_CONTEXT || stillGoes(t)) return false;
    const items = this.store.timeline(t.id);
    const last = items.findLast((x) => x.kind === "turn");
    if (last?.kind !== "turn" || last.status !== "done" || items.some((x) => x.kind === "limit" && x.turn === last.turn)) return false;
    const now = Date.now();
    if (items.some((x) => (x.kind === "user" && !x.from && now - x.at < WAKE_FRESH_TALK_MS) || (x.kind === "question" && x.state === "answered" && now - (x.answeredAt ?? x.at) < WAKE_FRESH_TALK_MS))) return false;
    return now - (last.at + (last.seconds ?? 0) * 1000 + (last.waited ?? 0)) >= WAKE_FRESH_AFTER_MS;
  }

  /**
    What a bot is told in a group: the group chat it leads (groupSoul), or its seat in one it doesn't (seatSoul, with the group's
    last lines, read as it opens). Both name each bot of the group with its job and limit, and say whether the helper is in.
  */
  private groupSoulOf(t: Thread, bot: Bot, n: (tool: string) => string) {
    const g = this.store.botGroups?.find((x) => x.id === (t.room ?? t.seat));
    const project = this.store.projects.find((p) => p.id === g?.projectId)?.name ?? "a project gone now";
    const memory = botMemory(this.store.home, bot.id).lines;
    const named = (id: string) => this.store.bots?.find((b) => b.id === id);
    const members = (g ? membersOf(g) : [bot.id]).flatMap((id) => {
      const b = named(id);
      return b ? [{ name: b.name, job: b.job, limit: b.limit }] : [];
    });
    const helper = g?.helper ?? true;
    if (t.room !== undefined || !g) return groupSoul(bot, { group: g ?? { name: t.title }, project, name: n, memory, members, helper, language: this.store.settings?.language });
    const lead = named(g.leadId)?.name ?? "the lead";
    const recent = this.store.threads.some((x) => x.id === g.threadId) ? groupLines(this.store.timeline(g.threadId), { name: (id) => named(id)?.name ?? "A bot", lead }) : [];
    return seatSoul(bot, { group: g, lead, project, name: n, memory, members, helper, recent, language: this.store.settings?.language });
  }
  /** Which language the person reads a bot in, said again (languageAgain) where a turn of it starts with other words than theirs. "" for a session that was told none: any but a bot's chat, its work and a helper's. */
  private languageFor(t: Thread): string {
    if (!this.botOf(t) && !t.work?.helper) return "";
    const theirs = t.bot === undefined ? [] : this.store.timeline(t.id).filter((x) => x.kind === "user" && !x.from);
    const spoke = t.bot === undefined || theirs.some((x) => x.turn > (t.freshAfter ?? -1));
    return languageAgain(this.store.settings?.language, { spoke, work: t.bot === undefined, ...(spoke ? {} : { before: theirs.slice(-8).map((x) => (x.kind === "user" ? x.text : "")).join("\n") }) });
  }

  /** What a bot is told of itself, with every value Vault knows by its name: one it was told, or was written in its job, before the value was saved there. */
  private unsaid(words: string) {
    return this.vault?.hider.text(words, true) ?? words;
  }

  /** What an agent runs on in a thread: the thread's own model if set, else the agent's. */
  resolve(t: Thread, agentId = t.agent) {
    const agent = this.store.agent(agentId);
    const own = agentId === t.agent ? t.model : undefined;
    const { provider, model } = splitModel(own ?? agent.model);
    // A session saved with "" has no level of its own, as one saved with none: the agent's, else none.
    const picked: Effort = (agentId === t.agent ? t.effort : undefined) || agent.effort;
    const asked = agentId === t.agent && isPair(t) ? pairLevel(picked) : picked;
    // A level this model doesn't take becomes the nearest it has (the turn says so, effortNote).
    const effort = this.effortFor(provider, model, asked);
    // A bare model goes by its label ("Sonnet 5.5"), in what the timeline and notifications say.
    const named = agent.id.startsWith("@") || !this.store.agents.some((a) => a.id === agent.id) ? { ...agent, name: this.labelOf(`${provider}:${model}`) } : agent;
    // In a bot's chat the one who speaks is the bot: "Keel needs you", not its model's name. Its work keeps the model's.
    const bot = t.bot !== undefined && agentId === t.agent ? this.botOf(t) : undefined;
    // Fast is the session's own, for the one that leads it: never its sidekick's, a worker's or a reviewer's, nor a bot's (neverFast).
    const fast = agentId === t.agent && t.fast && !neverFast(t) ? runsFast({ fast: t.fast, provider, model: this.modelOf(provider, model), told: this.store.settings.fastTold }) : undefined;
    return { agent: bot ? { ...named, name: bot.name } : named, provider, model, effort, access: t.access, ...(fast ? { fast } : {}) };
  }

  /**
    What a pair's sidekick runs on: its bare model at the level picked for it (Thread.sidekickEffort), as near as the model has one,
    and with none picked no level, so its tool runs it at its own. Ultracode is a lead's alone (pairLevel): a sidekick sends no
    agents. The one place that reads the level, so nobody else a session runs (the lead, the Reviewer, a subagent) can get it.
  */
  private sidekickRuns(t: Thread, agentId: string) {
    const r = this.resolve({ ...t, agent: "" }, agentId);
    return t.sidekickEffort ? { ...r, effort: this.effortFor(r.provider, r.model, pairLevel(t.sidekickEffort)) } : r;
  }

  /** What the open session says about itself for the Session surface: what fills its context. */
  async inspect(threadId: string) {
    const t = this.store.thread(threadId);
    const l = this.live.get(`${t.id}:${t.agent}`);
    const session = l?.session;
    // One opened ahead that no turn has used yet holds nothing of the conversation to say.
    const context = (l?.unused ? null : await session?.context?.().catch(() => null)) ?? null;
    return { ...this.resolve(t), live: Boolean(session), context };
  }

  envFor(provider: ProviderId) {
    const env = { ...this.env };
    if (provider === "claude" && this.store.settings.claudeBilling === "key" && this.keys.get("anthropic")) env.ANTHROPIC_API_KEY = this.keys.get("anthropic");
    if (provider === "codex" && this.keys.get("openai")) env.OPENAI_API_KEY = this.keys.get("openai");
    return env;
  }

  /**
    The provider session for an agent in a thread. `fresh`: it starts a conversation of its own, knowing nothing yet.
    `sidekick`: it's the pair's sidekick (agentId "@<its ref>"), in a session of its own even when it's the lead's model too.
  */
  private session(t: Thread, agentId: string, cwd: string, sidekick = false) {
    return this.once(sidekick ? `${liveKeyOf(t.id, agentId)}#sidekick` : liveKeyOf(t.id, agentId), () => this.openSession(t, agentId, cwd, sidekick));
  }
  /** Notes when the keys a tool was just given were used, for Vault's rows (vault-key-uses.ts). */
  private keysGiven(provider: ProviderId, t?: Thread, connections?: Connection[]) {
    this.vault?.keyUses.keysGiven(provider, t, connections, this.providerInfo.find((p) => p.id === provider)?.supports.approvals !== false);
  }

  /** `work` for a live key once nothing else is opening it (opening). */
  private async once<T>(liveKey: string, work: () => Promise<T>): Promise<T> {
    for (let p = this.opening.get(liveKey); p; p = this.opening.get(liveKey)) await p.catch(() => {});
    const p = work();
    this.opening.set(liveKey, p);
    try {
      return await p;
    } finally {
      if (this.opening.get(liveKey) === p) this.opening.delete(liveKey);
    }
  }

  /** A turn's session (session), its tool started at once where it can be (ProviderSession.warm), so it starts while the turn's snapshot is taken. */
  private async openForTurn(t: Thread, agentId: string, cwd: string, sidekick = false) {
    const s = await this.session(t, agentId, cwd, sidekick);
    // Not waited on: the turn's own start waits for what this began, or does it again where it failed, in its own words.
    s.session.warm?.().catch(() => {});
    this.keysGiven(this.resolve(t, agentId).provider, t, this.connectionsOf(t));
    return s;
  }

  /**
    A turn that never got as far as its prompt (its snapshot threw) lets go of a session opened fresh for it, once that opening
    ends: kept, the next turn would find it live, be told `fresh: false`, and a session that knows nothing would get no handoff.
  */
  private unheard(liveKey: string, opening: Promise<{ session: ProviderSession; fresh: boolean }> | null) {
    void opening?.then(
      (s) => {
        if (s.fresh && this.live.get(liveKey)?.session === s.session) this.drop(liveKey);
      },
      () => {},
    );
  }

  /** A live session as a turn takes it: one opened ahead of a message says now what its opening said (Live.unused), once. */
  private taken(l: Live) {
    const u = l.unused;
    if (u) clearTimeout(u.timer);
    l.unused = undefined;
    return { session: l.session, fresh: u?.fresh ?? false, switched: u?.switched ?? false };
  }

  /**
    What a session of an agent in a thread opens as: its tool and settings (`key`), its connections (`links`), its part in a pair
    (`kit`), and everything its tool is opened with (`open`, all but the wake callback). openSession opens by it; a session opened
    ahead of a thread not made yet (warmNew) is the new thread's only when this is the same for both (adopt).
  */
  private shapeOf(t: Thread, agentId: string, cwd: string, sidekick = false) {
    // A sidekick is its bare model, never the thread's own settings, which are the lead's, bar the level picked for it alone.
    const r = sidekick ? this.sidekickRuns(t, agentId) : this.resolve(t, agentId);
    const access: Access = r.access;
    // A Claude Code writer (an agent or a bare model) brings its subagents. A side chat or a sidekick brings none.
    // A sealed session (a Specialist scan) loads none of your skills, plugins, hooks, servers or add-ons, and brings no subagents.
    const sealed = Boolean(t.security?.sealed);
    // A bot's chat (Thread.bot) only talks: its job and memory are all it is told, it gets the bot's tools and none of Liner
    // Code's others, and no subagents, team, pair or connections. A bot's work (Thread.work) is an ordinary session, told who it works for first.
    const chat = t.bot !== undefined;
    const bot = this.botOf(t);
    // Liner-native Swarm coordinator tools and rules when Teamwork / Swarm is enabled on this thread.
    const swarmOn = !sidekick && !sealed && !chat && !readsOnlyTag(t) && agentId === t.agent && isSwarm(t);
    const team = familyOf(r.provider) === "claude" && !t.sideOf && !sidekick && !sealed && !chat && !swarmOn ? claudeTeam(r.agent, r.model) : { model: r.model, agents: {} };
    const liveKey = sidekick ? `${liveKeyOf(t.id, agentId)}#sidekick` : liveKeyOf(t.id, agentId);
    // A scan (and its side chats), and a question about a finding, read the project and nothing else: the tool's own outreach
    // is off (OpenOptions.scan). Both read a repository that may be hostile, beside what a scan or a report wrote.
    const scan = readsOnlyTag(t);
    // Where it compacts by itself: in the key, so a session that couldn't take another at once takes it, or opens again, as its next turn begins.
    const compact = this.compactFor(r.provider, r.model, !sidekick && agentId === t.agent ? t.usage : undefined);
    const key = `${r.provider}|${team.model}|${r.effort}|${access}|${Object.keys(team.agents).join(",")}${sealed ? "|sealed" : ""}${scan ? "|scan" : ""}${swarmOn ? "|swarm" : ""}${chat ? "|chat" : ""}${r.fast ? `|fast:${r.fast}` : ""}${compact.compactAt ? `|at:${compact.compactAt}` : ""}`;
    const connections = this.connectionsOf(t);
    const links = fingerprint(connections);
    // The lead of a pair gets the sidekick tool and its words; the sidekick gets its own words and no such tool.
    const pair = !sidekick && !chat && agentId === t.agent && this.pairOf(t);
    // Providers without working native subagents get Liner Code's `subagent` tool, except side chats, sidekicks, sealed scans and Swarm sessions.
    const subagent = !swarmOn && !chat && agentId === t.agent && this.subagentOn(t, r.provider, sidekick);
    // Liner Code Cli takes that tool's place with agents of its own, which no number of Settings holds.
    const light = takesTurns(this.countedAs(r.provider));
    // On Auto the word itself, never how many the memory holds now: that changes all the time, and the lead's session would open again each time.
    const swarmCap = swarmMaxOf(t.swarm?.maxActive ?? this.store.settings.swarmMaxActive);
    // How the pair works, for both sides' words: in the kit, so a change to it (the session's own, a class or hand-over in
    // Settings, another lead) reopens the session, resuming, by its next turn, as another sidekick does.
    const ways = (pair || sidekick) && t.sidekick ? this.pairWays(t) : undefined;
    const how = ways ? `:${ways.brief}.${ways.explore}.${ways.review}.${ways.takeBack}.${ways.handOver}${ways.firm ? ".firm" : ""}` : "";
    // An endpoint's model that takes pictures or not, how much it holds and the effort levels it takes are declared to OpenCode when it opens: a change in Settings reopens it (resuming).
    const way = plainWay(r.provider, this.store.settings);
    const size = way?.kind === "http" ? endpointLimit(way.endpoint, r.model) : undefined;
    const levels = way?.kind === "http" ? way.endpoint.levels?.[r.model]?.join() : undefined;
    // The sidekick hears only how far it may look around, so only that reopens it.
    const swarmMode = t.swarm?.mode ?? "teamwork";
    // The person's secrets it may have: their print is in the kit, so a change to them (one allowed, replaced or taken away) opens
    // the session again, resuming, by its next turn, unless its tool took them as it ran (giveSecrets).
    const secrets = this.vault?.varsFor(t, r.provider);
    // A bot is told the app's language as it opens (bot-words.ts languageLine), so another one opens it again too.
    const kit = `${secrets?.print ? `secrets:${secrets.print}|` : ""}${sidekick ? `sidekick${ways ? `:${ways.explore}` : ""}` : pair ? `pair:${t.sidekick}${how}` : ""}${this.looksOnce(r.provider).secondLook === false ? "|once" : ""}${subagent ? `|subagent:${light ? "own" : this.subagentMax(t.id)}` : ""}${swarmOn ? `|swarm:${swarmMode}:${t.swarm?.preset ?? "squad"}:${swarmCap}` : ""}${picturesOf(r.provider, r.model, this.store.settings) ? "" : "|text"}${size ? `|holds:${size.context}/${size.output}` : ""}${levels ? `|levels:${levels}` : ""}${(bot || t.work?.helper) && !sidekick && this.store.settings.language === "id" ? "|lang:id" : ""}`;
    const forking = !sidekick && this.realFork(t) && agentId === t.agent;
    // A provider session id is kept as "<provider>:<id>" per part (the lead, the sidekick), so it only resumes into the one that made it.
    const saved = (sidekick ? t.sessions?.[agentId] : savedSession(t, agentId)) ?? "";
    // A tool that lets a server of the person's own take `liner`'s place (Antigravity) gets Liner Code's under a name of its own,
    // made new by the session each time the tool's process starts (acp.ts AcpSession.server) and told to the model in the
    // conversation then: what's written here once names it liner_<tag>.
    const family = familyOf(r.provider);
    const n = chat ? chatName(family) : linerName(family);
    const resume = saved.startsWith(`${r.provider}:`) ? saved.slice(r.provider.length + 1) : undefined;
    // Built only when it opens (or is compared): a turn that finds its session live reads none of it.
    const open = (): Omit<OpenOptions, "wake"> => ({
      cwd,
      model: team.model,
      subagents: team.agents,
      effort: r.effort,
      ...(r.fast ? { fast: r.fast } : {}),
      ...compact,
      access,
      soul: chat
        ? bot
          ? t.room !== undefined || t.seat !== undefined
            ? this.unsaid(this.groupSoulOf(t, bot, n))
            : [this.unsaid(chatSoul(bot, { name: n, memory: botMemory(this.store.home, bot.id).lines, message: this.store.settings?.botDefaults?.message, apps: this.appsOn?.(), desk: this.deskOn?.(bot), language: this.store.settings?.language, ...kitTold(this.store.home, bot.id) })), ...(family === "codex" ? [codexChatNote(n)] : [])].join("\n\n")
          : ""
        : [
        // Who a bot's work is for comes first, before its tool's words (and none for a bot that was deleted: its work is an ordinary session's).
        bot && t.work && !sidekick ? this.unsaid(workSoul(bot, { task: this.store.botTasks.find((x) => x.id === t.work!.taskId), group: t.work.groupId ? this.store.botGroups?.find((g) => g.id === t.work!.groupId) : undefined, ...(t.work.planIn && t.work.planIn !== bot.id ? { lead: this.store.bots?.find((b) => b.id === t.work!.planIn)?.name ?? "another bot" } : {}), language: this.store.settings?.language, ...kitGiven(this.store.home, bot.id, t.id, this.store.botTasks.find((x) => x.id === t.work!.taskId)) })) : "",
        // A group's helper is told only whose helper it is, and nothing of the lead's job or memory.
        t.work?.helper && t.work.planIn && !sidekick ? this.unsaid(planHelperSoul({ lead: this.store.bots?.find((b) => b.id === t.work!.planIn)?.name ?? "a bot", task: this.store.botTasks.find((x) => x.id === t.work!.taskId), language: this.store.settings?.language })) : "",
        t.work?.helper && !t.work.planIn && !sidekick ? helperSoul({ lead: this.store.bots?.find((b) => b.id === t.work!.botId)?.name ?? "the lead", group: this.store.botGroups?.find((g) => g.id === t.work!.groupId) ?? { name: t.title }, task: this.store.botTasks.find((x) => x.id === t.work!.taskId), language: this.store.settings?.language }) : "",
        t.sideOf
          ? [briefOf(r.agent, cwd), SIDE_RULES].filter(Boolean).join("\n\n")
          : sidekick
            ? [briefOf(r.agent, cwd), sidekickRules(this.nameOf(t, t.agent), ways?.explore)].filter(Boolean).join("\n\n")
            : briefOf(r.agent, cwd),
        this.tools ? toolsNote(n, family, undefined, t.sideOf || heldRead(t) ? "held" : access === "read" ? "now" : undefined) : "",
        pair && ways ? leadRules(this.labelOf(t.sidekick!), ways, n) : "",
        // Where the sidekick writes every change, neither note offers the lead an edit: two lines that say otherwise leave it to pick one.
        subagent && light ? lightAgentsNote(Boolean(pair && ways && handsEdits(ways.handOver))) : subagent ? subagentLeadNote(n, this.subagentMax(t.id), Boolean(pair && ways && handsEdits(ways.handOver))) : "",
        swarmOn ? swarmCoordinatorRules(n, t.swarm?.preset ?? "squad", swarmCap, swarmMode, roomWords(...[false, true].map((reader) => this.countedAs(splitModel(this.workerModel(t.id, reader)).provider))), Boolean(pair && ways && handsEdits(ways.handOver))) : "",
        // A session's mode (Workshop, a custom one) is the lead's way of working, not the sidekick's.
        sidekick || sealed ? "" : modeNote(t, this.store.agents, cwd, n, Boolean(this.tools)),
        memoryNote(this.store.home, t.projectId, cwd, this.store.projects.find((p) => p.id === t.projectId)?.path),
        this.vault?.soul(t, r.provider, n) ?? "",
        bot && t.work ? this.unsaid(botMemoryNote(bot, botMemory(this.store.home, bot.id).lines)) : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      side: Boolean(t.sideOf),
      ...(chat ? { chat: true, ...(t.seat !== undefined ? { seat: true } : t.room !== undefined ? { room: true } : {}) } : {}),
      ...(t.work && !chat ? { botWork: true, ...(bot ? { botId: bot.id } : {}) } : {}),
      ...(sidekick ? { sidekick: true } : {}),
      ...(swarmOn ? { swarm: true } : {}),
      ...this.looksOnce(r.provider),
      ...(sealed ? { sealed: true } : {}),
      ...(scan ? { scan: true } : {}),
      ...(this.store.projects.find((p) => p.id === t.projectId)?.kind === "design" && !t.worktree ? { designOnItsOwn: true } : {}),
      resume: forking ? t.forkSession!.slice(t.forkSession!.indexOf(":") + 1) : resume,
      fork: forking,
      guard: this.guardOf(t),
      // Where its attachments are saved, its session's too for a side chat: those from before a restart read without asking.
      dirs: [t.id, ...(t.sideOf ? [t.sideOf] : [])].map((id) => join(this.store.home, "attachments", id)).filter((d) => existsSync(d)),
      // Tagged with the session, so a dev server the agent starts shows in this session's Browser.
      env: { ...this.envFor(r.provider), [THREAD_ENV]: t.id },
      ...(secrets?.print ? { secrets: secrets.vars } : {}),
      hide: this.hide,
      // The session's Browser and Device, and pages shown in it, as tools.
      mcp: this.tools?.serverFor(t.id, chat ? { bot: true } : { pair, sidekick, subagent, ...(swarmOn ? { swarm: "coordinator" as const } : {}) }) ?? undefined,
      connections,
      ...(t.hermesCounted ? { hermesCounted: t.hermesCounted } : {}),
      onHermesCounted: (c) => void (this.store.threads.some((x) => x.id === t.id) && this.store.patchThread(t.id, { hermesCounted: c })),
    });
    return { r, team, access, liveKey, key, compact, connections, links, kit, forking, saved, resume, open };
  }

  /** Looks at the tools again (api.ts detect), for a sign-in that may have changed since the last look. */
  lookAgain?: () => Promise<unknown>;
  /**
    Before a turn would run in Fast: where its tool's sign-in may have changed since it was looked at (ChatGPT to an API key in a
    terminal), it is looked at again first, so Fast that is billed extra now, and never said to be, isn't sent. The turn then runs at
    standard speed and the session says why.
  */
  private async fastStill(t: Thread, agentId: string) {
    const was = this.resolve(t, agentId);
    if (!was.fast || !this.lookAgain || !providers[was.provider]?.signInMoved?.(this.envFor(was.provider))) return;
    await this.lookAgain().catch(() => {});
    // A thread not made yet (warmNew) has nowhere to say it: its first turn comes through here again.
    if (this.resolve(t, agentId).fast || !this.store.threads.some((x) => x.id === t.id)) return;
    const tool = this.providerInfo.find((p) => p.id === was.provider)?.label ?? was.provider;
    const extra = this.modelOf(was.provider, was.model)?.fast?.cost === "extra";
    this.store.putItem(t.id, { kind: "notice", id: uid("it"), turn: t.turns, at: Date.now(), text: extra ? `${tool}'s sign-in changed, and Fast is billed extra on it, so this runs at standard speed. Turn Fast on again in the model card if you want it.` : `${tool}'s sign-in changed, and it doesn't offer Fast on it now, so this runs at standard speed.` });
  }

  /** Fast went off for a session, by its switch or by another model: whatever runs for it is told now, so nothing it does before the next turn is at it (ProviderSession.fastOff). */
  fastOff(threadId: string) {
    for (const [key, l] of this.live) if (key.slice(0, key.indexOf(":")) === threadId) void l.session.fastOff?.().catch(() => {});
  }

  private async openSession(t: Thread, agentId: string, cwd: string, sidekick = false, ahead?: (l: Live) => void): Promise<{ session: ProviderSession; fresh: boolean; switched: boolean }> {
    if (!sidekick) await this.fastStill(t, agentId);
    const { r, team, access, liveKey, key, compact, connections, links, kit, forking, saved, resume, open } = this.shapeOf(t, agentId, cwd, sidekick);
    const from = await this.internetAddress();
    // A session of this thread's still being ended (another tool took over, it broke): nothing of it opens beside that.
    await this.closing.get(t.id);
    let cur = this.live.get(liveKey);
    // Each session this one replaces ends by the one close (ending), checked gone before the new one starts.
    if (cur && (cur.kit !== kit || cur.session.outdated?.())) {
      this.live.delete(liveKey);
      await this.ending(t.id, [unwarmed(cur)]);
      cur = undefined;
    }
    // The network changed since it was last used, and its connection went with it (cutOff): opened again, resuming, unless that would
    // end work of its own, which waits it out this once.
    if (cur && cutOff(cur, from) && (await this.inTime(Promise.resolve(cur.session.settled!()))) === true) {
      this.live.delete(liveKey);
      await this.ending(t.id, [unwarmed(cur)]);
      cur = undefined;
    }
    if (cur && from) cur.from = from;
    // Connections changed since it opened: taken in place where the tool can, else it reopens below and resumes.
    if (cur && cur.links !== links) {
      if (await cur.session.connect?.(connections).catch(() => false)) cur.links = links;
      else {
        this.live.delete(liveKey);
        await this.ending(t.id, [unwarmed(cur)]);
        cur = undefined;
      }
    }
    // One that owes something (an effort it couldn't take yet, Liner Code's tools that didn't start in it) is asked again below, though nothing you set changed.
    if (cur && cur.key === key && !cur.session.owes?.()) return this.taken(cur);
    if (cur && cur.provider === r.provider && cur.session.update) {
      // Same provider, new settings: change them in place where the provider can.
      // One the tool refuses (auto mode isn't on this account) reopens below with the new settings, instead of failing your turn.
      // So does one that doesn't answer in time: it froze between turns, and Stop has nothing to stop until the turn has begun.
      if (await this.inTime(cur.session.update({ model: team.model, effort: r.effort, access, fast: r.fast, compactAt: compact.compactAt, holds: compact.holds }))) {
        // What it couldn't apply yet stays out of the key, so the next turn asks again.
        if (!cur.session.owes?.()) cur.key = key;
        return this.taken(cur);
      }
    }
    if (cur) {
      this.live.delete(liveKey);
      await this.ending(t.id, [unwarmed(cur)]);
    }
    // A model whose tool is gone (an account or an endpoint you removed) doesn't quietly become the Demo.
    const p = providers[r.provider];
    if (!p) throw new Error(this.missing?.(r.provider) ?? toolGone(this.labelOf(`${r.provider}:${r.model}`), "Pick another model for this session."));
    // The level may have gone down while the session before this one was ending (its network changed, say): accessChanged asks only
    // what is live, so what opens now opens at the lower one. The next turn's update finds the key at the level it was asked for.
    const level = this.store.threads.find((x) => x.id === t.id)?.access;
    const asked = open();
    const told = createHash("sha256").update(asked.soul).digest("hex").slice(0, 16);
    const session = p.open({
      home: this.store.home,
      ...asked,
      // Kept once the tool has the words, not as it opens: one opened ahead, or stopped as it started, never got them. A thread from
      // before the print was kept is told once, as nobody knows what it was told.
      ...(sidekick ? {} : { ...(asked.resume && t.told !== told ? { retold: true as const } : {}), onTold: () => void (this.store.threads.some((x) => x.id === t.id && x.told !== told) && this.store.patchThread(t.id, { told })) }),
      ...(level && rank(level) < rank(access) ? { access: level } : {}),
      // A turn it begins by itself (a background task finished) shows as a turn of its own. A sidekick's has no one to go to, and
      // nor has one opened ahead of a thread not made yet (warmNew), which isn't in `live`.
      wake: (w) => (!sidekick && this.live.get(liveKey)?.session === session ? this.wake(t.id, agentId, w) : w.cancel()),
      // Its context said with no turn open (an ACP agent's usage after its answer): the thread's meter only, never a turn's state,
      // so a stopped thread doesn't read as working again. Only while it is this thread's live session.
      onUsage: (u) => void (!sidekick && this.live.get(liveKey)?.session === session && this.store.threads.some((x) => x.id === t.id) && this.addUsage(t.id, u, false, {}, emptyUsage(), { context: true })),
      // A suggested next message that comes after the turn's answer (Claude Code's comes after its result): the lead's, and not
      // once a later turn of yours has begun, which it would only be wrong for.
      onSuggest: (text) => void (!sidekick && this.live.get(liveKey)?.session === session && !this.turns.has(t.id) && this.store.threads.find((x) => x.id === t.id)?.agent === agentId && this.suggested(t.id, text)),
      // Not as the engine quits, which ends it all: what ran then is what the next engine tells of.
      onLeftWork: (names) => {
        if (this.quitting || this.live.get(liveKey)?.session !== session) return;
        const now = this.store.threads.find((x) => x.id === t.id);
        if (now && (now.leftWork ?? []).join("\n") !== names.join("\n")) this.store.patchThread(t.id, { leftWork: names.length ? names.map((x) => this.hide(x).slice(0, 120)) : undefined });
      },
      // What it says with no turn open: a line under the last one, and the session stays as it is.
      onNotice: (text) => void (this.live.get(liveKey)?.session === session && this.store.threads.some((x) => x.id === t.id) && this.store.putItem(t.id, { kind: "notice", id: uid("it"), turn: this.store.thread(t.id).turns, at: Date.now(), text })),
    });
    const live: Live = { session, provider: r.provider, key, links, kit, ...(from ? { from } : {}), told: Math.round(tokensIn(asked.soul)) };
    // Opened ahead of a thread not made yet: handed to the caller, kept apart from `live` (warmNew), with no idle timer until a thread takes it (adopt).
    if (ahead) ahead(live);
    else {
      // Closed once it has sat idle, where its tool can say nothing would end or be lost with it (idleCheck).
      if (session.settled) live.idle = { at: Date.now(), timer: this.idleTimer(live) };
      this.live.set(liveKey, live);
    }
    // A saved session from another tool can't carry over: the new one gets the conversation as text.
    return { session, fresh: !resume && !forking, switched: Boolean(saved) && !saved.startsWith(`${r.provider}:`) };
  }

  /**
    Opens a session's tool ahead of your message, as you start writing it (thread.warm), so the tool's own start isn't between
    send and the model hearing you: exactly as the next turn would open it (session), kept live for that turn. Only the lead of
    an idle session with nothing live for it: never a side chat, an archived session, a fork still to branch, the sidekick or the
    Demo, and only a tool that can open without leaving anything behind (ProviderSession.warm). One nobody sends to is closed
    after warmMs, and at most WARM_MAX wait at once, a third closing the oldest. What fails is let go without a word: the turn
    opens it again and says what's wrong in its own words.
  */
  async warm(threadId: string) {
    if (this.mirror(threadId) || this.away(threadId)) return;
    // Nor one whose worktree is being set up or put back (settingUp): opened in a folder still being made, its tool's own start
    // (Claude Code's SessionStart hooks) would run there half done, and the turn would take that session as it is.
    const idle = () => {
      const t = this.store.threads.find((x) => x.id === threadId);
      return t && !this.quitting && !t.archived && !t.sideOf && t.forkSession === undefined && !this.isRunning(threadId) && !this.settingUp?.(threadId) ? t : null;
    };
    try {
      const ready = idle();
      if (!ready) return;
      // A bot's context that is out of date goes now, so what opens here opens fresh, as the turn would.
      const first = this.botFresh(ready);
      // You're writing in it, which is something happening: a session already up isn't closed for idleness under your hands.
      this.touch(threadId);
      // Asked of the tool before anything opens: one with nothing to start ahead (an ACP tool, Codex through exec, the Demo) is
      // neither opened nor closed, so no close of it holds the message that follows (ending).
      const { provider } = this.resolve(first);
      if (provider === "demo" || !providers[provider]?.warms?.(this.envFor(provider))) return;
      const liveKey = liveKeyOf(threadId, first.agent);
      if (this.live.has(liveKey) || this.opening.has(liveKey)) return;
      await this.once(liveKey, async () => {
        // Looked at again: a turn, another tool or a close may have come while an opening before this one ended.
        const t = idle();
        if (!t || t.agent !== first.agent || this.live.has(liveKey) || this.resolve(t).provider !== provider) return;
        const cwd = t.worktree?.path ?? this.store.project(t.projectId).path;
        if (!existsSync(cwd)) return;
        const { session, fresh, switched } = await this.openSession(t, t.agent, cwd);
        const l = this.live.get(liveKey);
        if (l?.session !== session) return;
        // Marked before anything else: a message sent meanwhile waits on this opening, and its turn must hear what it said.
        l.unused = { fresh, switched, at: Date.now(), timer: this.unusedTimer(l) };
        const now = this.store.threads.find((x) => x.id === threadId);
        // Put away meanwhile, or no longer what the next turn would open: another agent or tool (a retool that ran before this was
        // live couldn't end it), or another conversation to resume (a rewind cleared the one it opened on, which would be taken
        // with `fresh: false` and remember turns you took back). Let go; the turn opens what's right.
        const same = now && now.agent === t.agent && now.providerSession === t.providerSession && now.forkSession === t.forkSession && this.resolve(now).provider === provider;
        if (!same || now.archived || now.sideOf || this.quitting) return this.drop(liveKey);
        this.trimUnused(l);
        void session.warm?.().catch(() => {
          if (l.unused && this.live.get(liveKey) === l) this.drop(liveKey);
        });
      });
    } catch {
      // The turn that follows opens it again, and says what went wrong.
    }
  }

  /**
    Sessions opened ahead of a thread Home is about to make (warmNew), by the id it will have. Never in `live`: nothing that goes by
    a thread (the idle close, a retool, a relink, Stop) sees them, and no thread is theirs until thread.create takes one (adopt).
    `shape`: everything it was opened with, which the new thread must open with too for it to be taken.
  */
  private ahead = new Map<string, { live: Live; agentId: string; cwd: string; shape: string }>();
  /** What holds a marker file (exec.ts holders, by lsof), here so a test can make it slow. */
  markHolders = holders;

  /** What a session opens with, as one string to compare (shapeOf): its connections by their fingerprint, the wake callback left out. */
  private shapeText(t: Thread, agentId: string, cwd: string) {
    const s = this.shapeOf(t, agentId, cwd);
    const { connections: _, secrets: _held, hide: _hide, holds: _holds, ...open } = s.open();
    return JSON.stringify({ provider: s.r.provider, key: s.key, kit: s.kit, links: s.links, open });
  }

  /**
    Opens the tool of a session Home is about to start, as you begin writing its first message there, so its own start isn't
    between send and the model hearing you (thread.warmNew). `t` is the thread thread.create would make from what Home has picked,
    made by the same code and saved nowhere. It opens exactly as that thread's first turn would (shapeOf: the folder, the model,
    effort and access, the instructions, the thread id in its environment, its key to Liner Code's tools), kept apart from `live`
    (ahead) with the bounds of a warm: it counts in WARM_MAX, closes after warmMs, and closes at quit. Asked again for the same id
    with other choices, the one open closes and the new one opens. Only for a thread nothing of which needs making first: the API
    sends none for a worktree, a fork, a comparison or a design, and nothing opens for the Demo or a tool that can't open ahead.
  */
  async warmNew(t: Thread) {
    try {
      if (this.quitting || this.store.threads.some((x) => x.id === t.id) || t.sideOf || t.forkSession !== undefined || t.worktree) return;
      const cwd = this.store.project(t.projectId).path;
      const { provider } = this.resolve(t);
      const can = provider !== "demo" && Boolean(providers[provider]?.warms?.(this.envFor(provider))) && existsSync(cwd);
      const liveKey = liveKeyOf(t.id, t.agent);
      await this.once(liveKey, async () => {
        const was = this.ahead.get(t.id);
        const shape = can ? this.shapeText(t, t.agent, cwd) : "";
        // The same as what's open: nothing to do. Anything else: what's open closes first.
        if (was && was.shape === shape && was.agentId === t.agent) return;
        if (was) await this.dropAhead(t.id, true);
        // Made meanwhile (a create that didn't wait), or quitting: nothing opens.
        if (!can || this.quitting || this.store.threads.some((x) => x.id === t.id)) return;
        let made: Live | undefined;
        const opened = await this.openSession(t, t.agent, cwd, false, (l) => (made = l)).catch((e: unknown) => {
          // The key to Liner Code's tools minted for it (shapeText) reaches nothing now.
          if (!this.store.threads.some((x) => x.id === t.id)) this.tools?.forget(t.id);
          throw e;
        });
        if (!made) return;
        const { session, fresh, switched } = opened;
        made.unused = { fresh, switched, at: Date.now(), timer: this.unusedTimer(made) };
        this.ahead.set(t.id, { live: made, agentId: t.agent, cwd, shape });
        if (this.quitting) return void this.dropAhead(t.id);
        // Made while it opened, by a create whose adopt may have looked before this was here: looked at again, once this opening
        // has ended (adopt waits for it), taken if it opens as the thread does, else closed. Never left beside the thread.
        const now = this.store.threads.find((x) => x.id === t.id);
        if (now) return void this.adopt(now).catch(() => this.dropAhead(t.id));
        this.trimUnused(made);
        const l = made;
        void session.warm?.().catch(() => {
          if (this.ahead.get(t.id)?.live === l) void this.dropAhead(t.id);
        });
      });
    } catch {
      // The turn opens it, and says what went wrong.
    }
  }

  /**
    thread.create made the thread `t`, perhaps with an id a session was opened ahead for (warmNew). Waits for that opening; then, if
    the thread opens exactly as it was opened (shapeOf: the same tool and settings, connections, part in a pair, folder, instructions
    and environment), it becomes the thread's live session, unused, for its first turn to take as a warmed one is (taken), and from
    that turn on the idle close looks after it. Anything else, and it closes (ending), which the turn's own opening waits for.
  */
  async adopt(t: Thread) {
    const liveKey = liveKeyOf(t.id, t.agent);
    // Any opening for this id, whoever it was for (a warmNew under another agent than the thread now names, say).
    const pending = () => [...this.opening].find(([key]) => key.startsWith(`${t.id}:`))?.[1];
    for (let p = pending(); p; p = pending()) await p.catch(() => {});
    const a = this.ahead.get(t.id);
    if (!a) return;
    const cwd = t.worktree?.path ?? this.store.project(t.projectId).path;
    let same = false;
    try {
      same = !this.quitting && !t.archived && a.agentId === t.agent && a.cwd === cwd && !this.live.has(liveKey) && this.shapeText(t, t.agent, cwd) === a.shape;
    } catch {
      // A thread that can't be shaped (its agent gone meanwhile) opens as its turn says.
    }
    if (!same) return this.dropAhead(t.id);
    this.ahead.delete(t.id);
    const l = a.live;
    if (l.session.settled) l.idle = { at: Date.now(), timer: this.idleTimer(l) };
    this.live.set(liveKey, l);
  }

  /** The draft a session was opened ahead for went away (thread.unwarmNew), or can't have one now: closed once any opening of it has ended. */
  async letGoAhead(id: string) {
    const pending = () => [...this.opening].find(([key]) => key.startsWith(`${id}:`))?.[1];
    for (let p = pending(); p; p = pending()) await p.catch(() => {});
    if (!this.store.threads.some((x) => x.id === id)) await this.dropAhead(id);
  }

  /**
    Closes a session opened ahead of a thread (warmNew) by the one close (ending), so a turn of a thread with that id waits for it.
    One no thread took leaves nothing of it: its key to Liner Code's tools is forgotten, so the process it was handed to (or
    anything that read it) reaches nothing, and the session's marker file goes once nothing holds it. `keep`: asked again with other
    choices for the same id, which keeps its key.
  */
  dropAhead(id: string, keep = false): Promise<void> {
    const a = this.ahead.get(id);
    if (!a) return this.closing.get(id) ?? Promise.resolve();
    this.ahead.delete(id);
    const done = this.ending(id, [unwarmed(a.live)]);
    if (!keep && !this.store.threads.some((x) => x.id === id)) {
      this.tools?.forget(id);
      void done.then(() => {
        if (this.store.threads.some((x) => x.id === id)) return;
        const file = markFile("thread", id);
        // Looked at again once lsof has answered, which can take seconds: a thread made meanwhile under this id keeps its marker.
        return this.markHolders(file).then((held) => void (held?.size === 0 && !this.store.threads.some((x) => x.id === id) && rmSync(file, { force: true })));
      }).catch(() => {});
    }
    return done;
  }

  /** Closes a session opened ahead of a message that no turn took in time; one whose thread is busy (a turn about to take it) waits another while. */
  private unusedTimer(l: Live): NodeJS.Timeout {
    const timer = setTimeout(() => {
      if (!l.unused) return;
      // One opened ahead of a thread not made yet (warmNew) that no thread took.
      for (const [id, a] of this.ahead) if (a.live === l) return void this.dropAhead(id);
      for (const [key, x] of this.live) {
        if (x !== l) continue;
        if (this.isRunning(key.slice(0, key.indexOf(":")))) l.unused.timer = this.unusedTimer(l);
        else this.drop(key);
        return;
      }
    }, this.warmMs);
    timer.unref?.();
    return timer;
  }

  /** At most WARM_MAX sessions opened ahead wait for a message: the oldest beyond that close, `keep` (the newest) aside. */
  private trimUnused(keep: Live) {
    // Those opened ahead of a thread not made yet (warmNew) count too.
    const waiting = [
      ...[...this.live].filter(([key, l]) => l.unused && l !== keep && !this.isRunning(key.slice(0, key.indexOf(":")))).map(([key, l]) => ({ l, drop: () => this.drop(key) })),
      ...[...this.ahead].filter(([, a]) => a.live !== keep).map(([id, a]) => ({ l: a.live, drop: () => void this.dropAhead(id) })),
    ].sort((a, b) => a.l.unused!.at - b.l.unused!.at);
    for (const { l, drop } of waiting.slice(0, Math.max(0, waiting.length + 1 - WARM_MAX))) {
      clearTimeout(l.unused!.timer);
      drop();
    }
  }

  /** Something happened in a thread: the clock its live sessions are closed by for idleness starts again (idleCheck). */
  private touch(threadId: string) {
    for (const [key, l] of this.live) if (l.idle && key.startsWith(`${threadId}:`)) l.idle.at = Date.now();
  }

  /** How long a thread's sessions may sit idle before they are closed. */
  private idleFor(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    const ms = this.short ? Math.min(this.idleMs, this.idleShortMs) : this.idleMs;
    return t?.work && this.botsDone?.(t) ? Math.min(ms, this.idleDoneMs) : ms;
  }
  /** Asks whether memory is short, only while a tool has sat idle long enough for that to close it, and closes those it does. */
  async easeMemory() {
    const waits = [...this.live.values()].filter((l) => l.idle && !l.unused && Date.now() - l.idle.at >= this.idleShortMs);
    this.short = waits.length > 0 && !this.quitting && (await this.memoryShort().catch(() => false));
    if (this.short) for (const l of waits) if (l.idle) (clearTimeout(l.idle.timer), (l.idle.timer = this.idleTimer(l, 0)));
  }
  /** A bot's work ended: its session's clock goes by the shorter wait from here (bots.ts end). */
  rest(threadId: string) {
    for (const [key, l] of this.live) if (l.idle && key.startsWith(`${threadId}:`)) (clearTimeout(l.idle.timer), (l.idle.timer = this.idleTimer(l, l.idle.at + this.idleFor(threadId) - Date.now())));
  }

  /** This computer's address on the internet now (net-address.ts), here so a test can change it. */
  internetAddress = internetAddress;

  /** The timer that looks at a live session once it may have sat idle long enough (idleCheck). Unref'd: it never keeps the engine up. */
  private idleTimer(l: Live, ms = this.idleMs): NodeJS.Timeout {
    const timer = setTimeout(() => void this.idleCheck(l).catch(() => {}), Math.max(0, ms));
    timer.unref?.();
    return timer;
  }

  /**
    A session that has sat idle for its time (idleFor) is closed by the one close (drop, ending), so its next turn or warm opens it again,
    resuming where it was, and waits for this close first. Nothing else about the thread changes: its timeline, its unread mark,
    its saved sessions; the page sees only that nothing is live for it, as after a restart. Only when it's idle now (idleNow) and
    its tool says nothing would end or be lost with it (ProviderSession.settled), looked at again after that answer. One that
    isn't is looked at again after as long again: what runs keeps it open for as long as it runs.
  */
  private async idleCheck(l: Live) {
    const keyOf = () => [...this.live].find(([, x]) => x === l)?.[0];
    let key = keyOf();
    if (!key || !l.idle) return;
    const left = l.idle.at + this.idleFor(key.slice(0, key.indexOf(":"))) - Date.now();
    if (left > 0) return void (l.idle.timer = this.idleTimer(l, left));
    if (this.idleNow(key, l) && (await Promise.resolve(l.session.settled?.()).catch(() => false)) === true) {
      // It may have moved (retool), gone, or been used while its tool answered.
      key = keyOf();
      if (key && this.idleNow(key, l)) return this.drop(key);
    }
    key = keyOf();
    if (key && l.idle) l.idle.timer = this.idleTimer(l, this.idleFor(key.slice(0, key.indexOf(":"))));
  }

  /**
    Whether a live session is idle now, by everything the runtime knows of its thread: nothing in flight (a turn, its review, a
    goal's next turn, a rewind, a wake, a brief or one waiting in line, the PR card's tests, an opening or a close), nothing queued,
    nothing waiting on you, no side chat of it at work, no fork still to branch, no worktree being set up; and a session of the
    tool's own saved for it to resume, on the tool it runs on (thread.providerSession, or the sidekick's in thread.sessions), so it
    comes back as it was, never as a new one told the conversation as text (handoff). One opened ahead and unused keeps its own rules (warm).
  */
  private idleNow(key: string, l: Live) {
    const threadId = key.slice(0, key.indexOf(":"));
    const sidekick = key.endsWith("#sidekick");
    const agentId = key.slice(threadId.length + 1, sidekick ? -"#sidekick".length : undefined);
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || this.quitting || this.live.get(key) !== l || !l.idle || l.unused || Date.now() - l.idle.at < this.idleFor(threadId) || l.provider === "demo") return false;
    if (this.isRunning(threadId) || this.opening.has(key) || this.closing.has(threadId) || this.wakes.has(threadId) || this.briefs.has(threadId) || this.briefLine.has(threadId) || Boolean(this.subagents.get(threadId)?.size) || this.prTests.has(threadId) || this.settingUp?.(threadId)) return false;
    if (t.archived || t.queue?.length || t.status === "running" || t.status === "waiting" || t.goal?.status === "active" || t.forkSession !== undefined) return false;
    if (this.store.threads.some((x) => x.sideOf === threadId && this.isRunning(x.id))) return false;
    if (this.asking(threadId)) return false;
    if (this.providerInfo.find((p) => p.id === l.provider)?.supports.resume === false) return false;
    const saved = sidekick ? t.sessions?.[agentId] : savedSession(t, agentId);
    return Boolean(saved?.startsWith(`${l.provider}:`) && saved.length > l.provider.length + 1);
  }

  /**
    The connections a thread's tool gets: your add-ons for its project, less those switched off for it. A side chat gets them too;
    it only reads. A side chat has no switches of its own: it follows its session's, as they are now, not as they were when it was
    made, so a connection you switch off in the session reaches nothing that came from it, a side chat already open included
    (relink takes its side chats along). Copied once instead, one switched off after the side chat opened would still reach it.
    A fork is a session of its own, with its own switches: it starts with its parent's (draftThread) and goes its own way.
  */
  private connectionsOf(t: Thread): Connection[] {
    // A sealed session (a Specialist scan) or a Lean tool preset omits external MCP add-ons. A bot's chat has none: it only talks.
    if (t.security?.sealed || t.bot !== undefined) return [];
    const projPath = this.store.projects.find((p) => p.id === t.projectId)?.path;
    const preset = t.toolPreset ?? loadLayeredPatch(this.store.home, projPath).toolPreset;
    if (preset === "lean") return [];
    const parent = t.sideOf ? this.store.threads.find((x) => x.id === t.sideOf) : undefined;
    // A bot's work goes without what its settings leave out (Bot.connectionsOff), a side chat of it too, and alone gets what came with it.
    const bot = [t, parent].map((x) => x?.work && !x.work.helper && this.botOf(x)).find(Boolean);
    const all = this.addons?.connections(t.projectId, this.keys, (bot && bot.id) || undefined) ?? [];
    const off = [...(t.connectionsOff ?? []), ...(parent?.connectionsOff ?? []), ...((bot && bot.connectionsOff) || [])];
    return off.length ? all.filter((c) => !off.includes(c.name)) : all;
  }

  /**
    Your add-ons changed: each open session gets its connections now where its tool takes them in
    place (Claude Code), and is reopened otherwise: at once when it's idle, for its next turn when it's
    working. Says, for each thread, whether they're there now or from its next turn: for the session
    working its turn, when there is one. `only`: one session's connections changed (thread.update), so only its own, and its side
    chat's, which follows its switches (connectionsOf).
  */
  async relink(only?: string): Promise<Map<string, "now" | "next">> {
    const out = new Map<string, "now" | "next">();
    for (const [key, l] of [...this.live]) {
      const threadId = key.slice(0, key.indexOf(":"));
      const t = this.store.threads.find((x) => x.id === threadId);
      if (only !== undefined && threadId !== only && t?.sideOf !== only) continue;
      if (!t) continue;
      const connections = this.connectionsOf(t);
      const links = fingerprint(connections);
      let now = l.links === links;
      if (!now && (await l.session.connect?.(connections).catch(() => false))) {
        l.links = links;
        now = true;
      }
      // Reopened for the next turn, resuming where it was; one working now is left to finish.
      if (!now && !this.atWork(threadId)) {
        this.live.delete(key);
        void this.ending(threadId, [unwarmed(l)]);
      }
      if (this.turns.get(threadId)?.session === l.session || !out.has(threadId)) out.set(threadId, now ? "now" : "next");
    }
    return out;
  }

  /** A thread that may only read: Read only, or a side chat. Its agent can't add add-ons. */
  readOnly(threadId: string) {
    const t = this.store.thread(threadId);
    return t.access === "read" || Boolean(t.sideOf);
  }

  /** Whether the model a thread's lead (or its sidekick) runs on takes pictures: an API endpoint's as Settings says or its name suggests, any other yes. */
  seesPictures(threadId: string, sidekick = false) {
    const t = this.store.thread(threadId);
    const { provider, model } = sidekick && t.sidekick ? splitModel(t.sidekick) : this.resolve(t);
    return picturesOf(provider, model, this.store.settings);
  }

  /** What a secret's card needs of the runtime (vault.ts VaultHost). The turn a thread runs now, if one does. */
  runningTurn(threadId: string) {
    return this.turns.get(threadId)?.turn;
  }
  tell(threadId: string, text: string, shown: UserShown) {
    return this.send(threadId, text, "queue", undefined, undefined, undefined, shown);
  }
  /**
    A secret was allowed in the middle of a turn: every live session of the thread that can take it as it runs has it now, and is
    counted as open with it (its kit). False when one can't, and has to open again for its next turn.
  */
  async giveSecrets(threadId: string): Promise<boolean> {
    let all = false;
    for (const [key, l] of [...this.live]) {
      if (!key.startsWith(`${threadId}:`)) continue;
      const kit = this.kitNow(key);
      if (kit === undefined) continue;
      if (l.kit === kit.kit) all = true;
      else if (await l.session.secrets?.(kit.vars).catch(() => false)) {
        l.kit = kit.kit;
        all = true;
      } else return false;
    }
    return all;
  }
  /** What a live session's kit would be if it opened now, and its secrets; undefined for one whose thread or tool is gone. */
  private kitNow(key: string): { kit: string; vars: Record<string, string> } | undefined {
    const threadId = key.slice(0, key.indexOf(":"));
    const sidekick = key.endsWith("#sidekick");
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t) return undefined;
    try {
      const s = this.shapeOf(t, key.slice(threadId.length + 1, sidekick ? -"#sidekick".length : undefined), t.worktree?.path ?? this.store.project(t.projectId).path, sidekick);
      return { kit: s.kit, vars: this.vault?.varsFor(t, s.r.provider).vars ?? {} };
    } catch {
      return undefined;
    }
  }
  /**
    Who may have which secret changed, or a yes for one turn ended: an idle session that holds others than it now may takes the change
    as it is where its tool can, else it is closed with what it left running, and opens again as it next runs. One at work keeps
    what it has until its work ends (hold), and is looked at then, before its queue or a turn its tool began goes.
  */
  secretsChanged(only?: string) {
    for (const [key, l] of [...this.live]) {
      const threadId = key.slice(0, key.indexOf(":"));
      if ((only !== undefined && threadId !== only) || this.isRunning(threadId)) continue;
      const now = this.kitNow(key);
      if (!now || secretsPrint(now.kit) === secretsPrint(l.kit)) continue;
      const take = l.session.secrets?.bind(l.session);
      // Out of view at once, so nothing runs on it while its tool is asked; put back once it holds only what it may.
      this.live.delete(key);
      const asked = take ? take(now.vars).catch(() => false) : Promise.resolve(false);
      const settled = asked.then(async (took) => {
        const again = took ? this.kitNow(key) : undefined;
        if (again && secretsPrint(again.kit) === secretsPrint(now.kit) && !this.live.has(key)) {
          l.kit = again.kit;
          this.live.set(key, l);
          return;
        }
        const left = l.session.settled ? !(await Promise.resolve(l.session.settled()).catch(() => true)) : false;
        const t = this.store.threads.find((x) => x.id === threadId);
        if (left && t) this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn: t.turns, at: Date.now(), text: "This session may no longer use a secret it had, so Liner Code ended its tool and what it left running. The next message opens it again." });
        await unwarmed(l).close();
      });
      const closing = Promise.allSettled([this.closing.get(threadId), settled]).then(() => undefined);
      this.closing.set(threadId, closing);
      void closing.then(() => this.closing.get(threadId) === closing && this.closing.delete(threadId));
    }
  }

  /** Nobody is there to answer a card for this thread: a routine's step. */
  unwatched(threadId: string) {
    return this.unattended.has(threadId);
  }

  /** The tool a thread's turn runs on now (or would next), by its label and family ("Claude Code", "claude"). */
  toolOf(threadId: string) {
    const t = this.store.thread(threadId);
    const { provider } = this.resolve(t, this.turns.get(threadId)?.agentId ?? t.agent);
    return { label: this.providerInfo.find((p) => p.id === provider)?.label ?? provider, family: familyOf(provider) };
  }

  /** What that tool is counted as for its memory where it takes little, as Liner Code Cli does: many bots on it may work at once (bot-wakes.ts hasPlace). */
  lightOf(threadId: string): string | undefined {
    const t = this.store.thread(threadId);
    const family = this.countedAs(this.resolve(t, this.turns.get(threadId)?.agentId ?? t.agent).provider);
    return takesTurns(family) ? family : undefined;
  }
  memoryNow = () => this.swarm.memoryNow();
  workersTaking = () => this.swarm.workersTaking();

  /**
    How long, in ms, the tool a thread's turn runs on waits on one of Liner Code's calls before it gives up (Provider.toolWait),
    and its name; `ms` null when it waits Liner's own LINER_WAIT_SEC (Claude Code, Codex, OpenCode, which Liner sets).
  */
  toolWaitOf(threadId: string): { ms: number | null; label: string } {
    const t = this.store.thread(threadId);
    const { provider } = this.resolve(t, this.turns.get(threadId)?.agentId ?? t.agent);
    const ms = providers[provider]?.toolWait?.(this.envFor(provider)) ?? null;
    return { ms: ms && ms > 0 ? ms : null, label: this.providerInfo.find((p) => p.id === provider)?.label ?? provider };
  }

  /** Who works a thread's turn now, or last did, by name ("Opus 5.5"). */
  whoIs(threadId: string) {
    const t = this.store.thread(threadId);
    return this.nameOf(t, this.turns.get(threadId)?.agentId ?? t.turnBy ?? t.agent);
  }

  /**
    A request an agent makes through Liner Code's own tools (an add-on's install card): on the
    timeline like its tool's requests, held until you answer, and expired when its turn ends or stops.
  */
  askLiner(threadId: string, ask: { tool: string; title: string; description?: string; risk: Risk; fields: { label: string; value: string }[]; addon?: Extract<Item, { kind: "approval" }>["addon"]; secret?: SecretAsk; login?: LoginAsk }): { id: string; answer: Promise<Answer> } {
    const store = this.store;
    const t = store.thread(threadId);
    const turn = this.turns.get(threadId);
    const id = uid("it");
    store.putItem(threadId, { kind: "approval", id, turn: turn?.turn ?? t.turns, at: Date.now(), ...ask, state: "asking" });
    this.clock(threadId);
    const was = t.status;
    store.patchThread(threadId, { status: "waiting", held: undefined });
    store.emit({ type: "notify", threadId, kind: "waiting", title: `${this.whoIs(threadId)} needs you`, body: ask.title });
    const answer = new Promise<Answer>((resolve) => {
      // However it settles, it stops listening for Stop: a turn with many cards would otherwise hold one listener for each.
      const off = () => turn?.abort.signal.removeEventListener("abort", gone);
      const gone = () => {
        off();
        if (!this.approvals.delete(id)) return;
        const it = store.item(threadId, id);
        if (it.kind === "approval" && it.state === "asking") store.putItem(threadId, { ...it, state: "expired" });
        resolve({ allow: false, reason: "The turn ended before the person answered." });
      };
      this.approvals.set(id, { resolve: (a) => (off(), resolve(a)), reject: gone });
      if (!turn) return;
      (turn.liner ??= new Set()).add(id);
      if (turn.abort.signal.aborted) gone();
      else turn.abort.signal.addEventListener("abort", gone, { once: true });
    });
    return {
      id,
      answer: answer.finally(() => {
        // Allowed, the call that asked goes ahead.
        const card = store.timeline(threadId).find((x) => x.id === id);
        this.settleWaiting(threadId, card?.kind === "approval" && card.state === "approved");
        // Asked with no turn running (a tool's late call): nothing else takes the session out of Needs you.
        const now = store.threads.find((x) => x.id === threadId);
        if (now?.status === "waiting" && !this.isRunning(threadId) && !this.asking(threadId)) store.patchThread(threadId, { status: was === "waiting" || was === "running" ? "done" : was });
        this.afterOutsideAsk(threadId);
      }),
    };
  }

  /**
    Questions an agent asks through Liner Code's own tools (Liner Security's security_ask): the same question card a tool's
    own question makes, held until you answer or skip, whatever tool runs the session, with no timer on it; null when you
    skipped, or when its turn was stopped first (the card then ends as expired: not answered, not skipped). `end` ends the card from outside, as
    skipped or expired (its tool call was let go of), and resolves the wait with null.
  */
  askQuestions(threadId: string, questions: Question[]): { id: string; answer: Promise<Record<string, string> | null>; end: (state: "skipped" | "expired") => void } {
    const store = this.store;
    const t = store.thread(threadId);
    const turn = this.turns.get(threadId);
    const id = uid("it");
    store.putItem(threadId, { kind: "question", id, turn: turn?.turn ?? t.turns, at: Date.now(), questions, state: "asking" });
    this.clock(threadId);
    const was = t.status;
    store.patchThread(threadId, { status: "waiting", held: undefined });
    store.emit({ type: "notify", threadId, kind: "waiting", title: `${this.whoIs(threadId)} needs you`, body: questions[0]?.question ?? "A question" });
    let end: (state: "skipped" | "expired") => void = () => {};
    const answer = new Promise<Record<string, string> | null>((resolve) => {
      // However it settles, it stops listening for Stop (askLiner).
      const off = () => turn?.abort.signal.removeEventListener("abort", gone);
      end = (state) => {
        off();
        if (!this.questions.delete(id)) return;
        const it = store.item(threadId, id);
        // Stopped while it waited: it ends as skipped (or expired, let go of), never answered for you.
        if (it.kind === "question" && it.state === "asking") store.putItem(threadId, { ...it, state, answeredAt: Date.now() });
        resolve(null);
      };
      // Stopped while it waited: the card ends (expired), never read as your skipping it.
      const gone = () => end("expired");
      this.questions.set(id, { resolve: (a) => (off(), resolve(a)), reject: gone });
      if (!turn) return;
      if (turn.abort.signal.aborted) gone();
      else turn.abort.signal.addEventListener("abort", gone, { once: true });
    });
    return {
      id,
      answer: answer.finally(() => {
        this.settleWaiting(threadId);
        const now = store.threads.find((x) => x.id === threadId);
        if (now?.status === "waiting" && !this.isRunning(threadId) && !this.asking(threadId)) store.patchThread(threadId, { status: was === "waiting" || was === "running" ? "done" : was });
        this.afterOutsideAsk(threadId);
      }),
      end: (state) => end(state),
    };
  }

  /**
    Files Liner itself wrote in a session's folder during its turn (Liner Security's answers and threat model, on your say),
    by thread: they aren't the turn's changes, so its checkpoint leaves them out and a Read only scan never looks as if it
    changed code. Paths are relative to the session's folder.
  */
  private linerWrites = new Map<string, Map<string, string>>();
  /** `text`: what Liner left in the file, so only that is left out: an edit made after it (by the agent, by you) shows. */
  linerWrote(threadId: string, path: string, text: string) {
    const had = this.linerWrites.get(threadId) ?? new Map<string, string>();
    this.linerWrites.set(threadId, had.set(path.split("\\").join("/"), createHash("sha256").update(text).digest("hex")));
  }
  /**
    A turn's changed files without what Liner wrote itself (linerWrote): the exact file it wrote, by its path in the session's
    folder (an agent's own docs/SECURITY.md stays its change), and only while it still holds what Liner left there. Kept
    until then, whichever turn's checkpoint reads it (one cut short and read again later included).
  */
  private notLiners(threadId: string, files: FileChange[], cwd: string) {
    const own = this.linerWrites.get(threadId);
    if (!own?.size) return files;
    return files.filter((f) => {
      const want = own.get(f.path);
      if (!want) return true;
      let now = "";
      try {
        now = createHash("sha256").update(readFileSync(join(cwd, f.path), "utf8")).digest("hex");
      } catch {
        // gone since: that's a change of its own
      }
      if (now === want) return false;
      own.delete(f.path);
      return true;
    });
  }

  /** Only Claude Code can branch a session in place, on the same account; other forks get the conversation as text. */
  private realFork(t: Thread) {
    const { provider } = this.resolve(t);
    return familyOf(provider) === "claude" && Boolean(t.forkSession?.startsWith(`${provider}:`));
  }

  /**
    You sent a message. While a turn runs it waits in the queue, or steers the running turn. `from`: it isn't yours but a bot's
    or Liner Code's (sendAs), which only ever waits in the queue, and waits there too while something asks you or the session is
    past its spending cap, or while a queue Stop kept waits for you.
  */
  async send(threadId: string, text: string, mode: "queue" | "steer" = "queue", anchor?: TurnOptions["anchor"], files?: string[], design?: DesignMark, shown?: UserShown, once?: string | OnceRun, from?: Sender, reply?: ReplyTo) {
    if (this.mirror(threadId)) throw new Error(MIRROR);
    this.store.carried(threadId);
    // What the person writes to a session that is on a server waits in its queue here, and goes as it is back.
    if (this.away(threadId)) {
      if (from) throw new Error(this.away(threadId));
      return this.enqueue(threadId, text, files, anchor, design, shown, false, undefined, false, once, reply);
    }
    // A bot that moved away takes no message here: it lives, and is written to, on the other computer.
    const frozen = this.frozenWords(this.store.thread(threadId));
    if (frozen) throw new Error(frozen);
    if (this.draining) throw new Error(this.draining);
    if (from) {
      if (this.isRunning(threadId) || this.asking(threadId) || this.pastCap(this.store.thread(threadId)) || this.store.thread(threadId).queue?.length) {
        this.enqueue(threadId, text, files, undefined, undefined, shown, false, from);
        if (!this.isRunning(threadId) && !this.kept.has(threadId)) this.drain(threadId);
        return;
      }
      return this.hold(threadId, () => this.dispatch(threadId, text, undefined, files, undefined, shown, undefined, from));
    }
    const store = this.store;
    const running = this.turns.get(threadId);
    // A message taken out of the queue goes now (Send now): what was kept for putting it back goes with it.
    const left = this.leftQueue.get(threadId);
    if (left) for (const [id, q] of left) if (q.text === text) left.delete(id);
    // From Liner Design: the message carries its mark to the turn it becomes (a steer, at once), and only there.
    if (!design?.file) design = undefined;
    if (running || this.busy.has(threadId)) {
      // Whether you had pressed Stop as you sent this: a Stop that comes while the tool is asked to take a steer was meant for the steer too.
      const after = this.halted.has(threadId);
      // A steer the tool couldn't take (its request failed, or the turn ended first) isn't lost: it goes
      // next, from the queue.
      // After Stop nothing is left of that turn to read a steer: it goes next, like any message. So does a command, which is no word to the agent.
      // Nor can one sent for another model go into a turn that runs on this one.
      const steering = mode === "steer" && !once && !after && !commandOf({ text, files, anchor });
      // In a bot's own chat it carries what your next message does there: which message it answers, and your reactions.
      const reacted = steering && running?.session?.steer ? this.reactedIn(threadId) : [];
      if (reply) reply = this.dated(threadId, reply);
      const id = uid("it");
      if (steering && running?.session?.steer && (await running.session.steer([this.designOf(threadId, design, undefined, running.agentId), reply ? replyNote(reply) : "", anchor ? aboutLines(anchor, text) : text, reactionsNote(reacted), this.attached(this.store.thread(threadId), running.agentId, files ?? [])].filter(Boolean).join("\n\n"), files))) {
        store.putItem(threadId, { kind: "user", id, turn: running.turn, at: Date.now(), text, steer: true, ...(anchor ? { anchor } : {}), ...(files?.length ? { files } : {}), ...(shown ? { shown } : {}), ...(reply ? { reply } : {}) });
        if (reacted.length) (running.told ??= []).push({ list: reacted, after: id });
        if (this.turns.get(threadId) === running) this.spokeNow(threadId);
        return;
      }
      // A steer the open tool didn't take (it has no way to, or its request failed) says so on its row: it only waits. Not
      // once the turn has ended as it was tried: that turn's end has settled the queue's rows (unsteer).
      this.enqueue(threadId, text, files, anchor, design, shown, steering && Boolean(running?.session) && this.turns.get(threadId) === running, undefined, false, once, reply);
      // Sent after Stop: it isn't one more for Stop to keep, it's your next message.
      if (after) this.released.add(threadId);
      // The turn ended while the steer was tried: nothing in flight will send the queue now, unless Stop kept it for you.
      if (!this.isRunning(threadId) && !this.kept.has(threadId)) this.drain(threadId);
      return;
    }
    return this.hold(threadId, () => this.dispatch(threadId, text, anchor, files, design, shown, once, undefined, reply));
  }

  /** The person's reactions in a bot's own chat that its model hasn't heard of (bot-reply.ts): they go with the person's next message. Not the ones the turn running now was given. */
  private reactedIn(threadId: string): Untold {
    const t = this.store.thread(threadId);
    if (!ownChat(t)) return [];
    const given = (this.turns.get(threadId)?.told ?? []).flatMap((x) => x.list);
    return untold(this.store.timeline(threadId), t.freshAfter).flatMap((r) => {
      const emoji = r.emoji.filter((e) => !given.some((g) => g.id === r.id && g.emoji.includes(e)));
      return emoji.length ? [{ ...r, emoji }] : [];
    });
  }
  /**
    A turn is over: the reactions it was given are marked as told, those it surely heard. It ended well (`well`), or it said or did
    something after they went in; any other end (out of usage, stopped or failed before that, cut by a quit) leaves them to go with
    the next message, as told late is better than never.
  */
  private toldReactions(threadId: string, live: Turn, well: boolean) {
    for (const { list, after } of live.told ?? []) {
      if (!well && !heardAfter(this.store.timeline(threadId), live.turn, after)) continue;
      for (const r of list) {
        const it = this.store.timeline(threadId).find((x) => x.id === r.id);
        if (isSaid(it)) this.store.putItem(threadId, toldOf(it, r.emoji));
      }
    }
  }
  /** A reply as it goes now: one to a message from before the chat was started fresh says so, since the bot has nothing else of it. */
  private dated(threadId: string, reply: ReplyTo): ReplyTo {
    const { before: _, ...rest } = reply;
    const it = this.store.timeline(threadId).find((x) => x.id === reply.id);
    return it && it.turn <= (this.store.thread(threadId).freshAfter ?? -1) ? { ...rest, before: true } : rest;
  }

  /** What a message says of its attachments: their paths, for an agent that can open them; a bot's chat on Codex or OpenCode has nothing to open one with, so their text goes in the message. */
  private attached(t: Thread, agentId: string | undefined, files: string[]) {
    return t.bot !== undefined && familyOf(this.resolve(t, agentId ?? t.agent).provider) !== "claude" ? attachedText(files) : attachNote(files);
  }

  /** The conversation as a note of it is made for the tool that runs now (handoff): where nothing opens a file, as in attached, one attached earlier goes by its name alone, never by a path. */
  private toTell(t: Thread, provider: ProviderId, items: Item[]): Item[] {
    return t.bot === undefined || familyOf(provider) === "claude" ? items : items.map((x) => (x.kind === "user" && x.files?.length ? { ...x, files: x.files.map((f) => basename(f)) } : x));
  }

  /** A message from a bot or from Liner Code (contracts/src/bots.ts Sender), not the person: the same way in as send, never a steer. */
  sendAs(threadId: string, text: string, from: Sender, shown?: UserShown) {
    return this.send(threadId, text, "queue", undefined, undefined, undefined, shown, undefined, from);
  }

  /** What Settings holds a session to, and for one of the person's Mac that goes on on this server (Thread.guest) what that Mac holds it to as well, the stricter of both (trip-rules.ts). */
  private capOf(t: Thread) {
    return heldCap(this.store.settings.capUsd ?? 0, t.guest?.rules);
  }
  private guardOf(t: Thread) {
    return this.store.settings.guardDestructive || Boolean(t.guest?.rules.guard);
  }
  private ruleFor(t: Thread, target: { command?: string; path?: string }) {
    return heldRule(permissionFor(this.store.settings.permissionRules ?? [], this.store.home, this.store.projects.find((p) => p.id === t.projectId)?.path, target), t.guest?.rules, target);
  }

  /** Whether a session has spent its spending cap (Settings › General), which only the person's next message lifts (dispatch). */
  private pastCap(t: Thread) {
    const cap = this.capOf(t);
    return cap > 0 && t.usage.costUsd >= (t.spendLimit ?? cap);
  }

  /**
    Starts a turn in a bot's session with no message shown (a wake: it was just made, or work it started came back), when it
    may: the session isn't running or held, nothing in it asks the person, no message waits in its queue, it isn't put away,
    it's within its spending cap, its tool can be reached (no internet: whoever wakes it asks again when the line is back), and
    the engine isn't quitting. False, and nothing done, otherwise. `begins` runs right before
    the turn starts: what it gives the model is marked as given there, so it is given once. `ended` is told how the turn ended
    (null: it never started), so what a turn that got nowhere carried can be given again. Not told of one the quit cut: it goes on
    as the engine starts.
  */
  wakeBot(threadId: string, o: { prompt: string; from: Sender; begins?: () => void; ended?: (end: TurnEnd | null) => void; woke?: TurnOptions["woke"] }): boolean {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || this.quitting || this.draining || this.frozenWords(t) || this.mirror(threadId) || this.isRunning(threadId) || this.botsHeld?.(t) || this.offlineFor(threadId) || t.archived || t.status === "limited" || t.queue?.length || this.asking(threadId) || this.pastCap(t)) return false;
    try {
      o.begins?.();
    } catch (e) {
      console.error("[runtime] wakeBot", e);
      return false;
    }
    void this.turn(threadId, "", t.agent, { show: false, prompt: `${o.prompt}\n\n${this.languageFor(t)}`.trimEnd(), from: o.from, review: false, ...(o.woke ? { woke: o.woke } : {}), ...(o.ended ? { owned: true as const } : {}) })
      .catch(() => null)
      .then((end) => (this.quitCut.has(threadId) ? undefined : o.ended?.(end)))
      .catch((e) => console.error("[runtime] wakeBot", e));
    return true;
  }

  /**
    News of the pull request a session follows (watch.ts), as a message from Liner Code: one turn of the session's lead at the
    session's own level. Only while the session is at rest and nothing in it waits on the person, so it never steers, joins or
    overtakes words of theirs; false, and nothing done, otherwise. `line` is what the chat shows of it.
  */
  tellPr(threadId: string, from: Extract<Sender, { kind: "pr" }>, text: string, line: string): boolean {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || this.quitting || this.draining || this.away(threadId) || this.frozenWords(t) || this.mirror(threadId) || this.isRunning(threadId) || this.kept.has(threadId) || this.offlineFor(threadId) || t.archived || t.status === "limited" || t.compacting || stillGoes(t) || t.teamAsks || t.queue?.length || this.asking(threadId) || this.pastCap(t)) return false;
    void this.sendAs(threadId, text, from, { text: line }).catch((e) => console.error("[runtime] tellPr", e));
    return true;
  }

  /**
    A question the agent leaves for the person without waiting on it (a bot's bot_ask): the card is put with nothing holding a
    turn, and the answer goes as the person's next message (answerQuestion), so it may wait for days and across restarts.
    Refused while another question there still asks.
  */
  leaveQuestion(threadId: string, questions: Question[]) {
    const store = this.store;
    const t = store.thread(threadId);
    if (store.timeline(threadId).some((x) => x.kind === "question" && x.state === "asking")) throw new Error("A question is open already: wait for the person's answer.");
    const id = uid("it");
    const turn = this.turns.get(threadId)?.turn ?? t.turns;
    store.putItem(threadId, { kind: "question", id, turn, at: Date.now(), questions, state: "asking" });
    // A turn that runs says it waits on the person as it ends (runTurn); with none running it waits now.
    if (!this.turns.has(threadId)) {
      store.patchThread(threadId, { status: "waiting", held: undefined });
      store.emit({ type: "notify", threadId, kind: "waiting", title: `${this.whoIs(threadId)} needs you`, body: questions[0]?.question ?? "A question" });
    }
    return id;
  }

  /**
    Questions left for the person (leaveQuestion) that no turn waits on close as expired, as when the bot that asked one no
    longer speaks in the thread (a group chat handed to a new lead). The thread waits on the person no more; what it held goes.
  */
  closeQuestions(threadId: string) {
    const open = this.store.timeline(threadId).filter((x) => x.kind === "question" && x.state === "asking" && !this.questions.has(x.id));
    for (const x of open) this.store.putItem(threadId, { ...x, state: "expired" } as Item);
    if (open.length && !this.isRunning(threadId) && !this.asking(threadId)) {
      if (this.store.thread(threadId).status === "waiting") this.store.patchThread(threadId, { status: "done" });
      this.afterOutsideAsk(threadId);
      this.idleNowFor(threadId);
    }
    return open.length;
  }

  /** Threads whose running turn carries the person's own words (personSpoke). */
  private spoke = new Set<string>();
  /**
    Whether the turn running now in a thread carries the person's own words: their message started it or steered it, or they
    answered a question card in it. A turn from a bot, a wake, or Liner Code carrying on doesn't.
  */
  personSpoke(threadId: string) {
    return this.turns.has(threadId) && this.spoke.has(threadId);
  }

  /**
    The "## Design" note of a message sent from Liner Design; "" for any other. A note that can't be read is left out, never the message.
    `agentId`: whose turn it goes to. A pair's lead is told what to hand its sidekick on the canvas; the sidekick only ever gets briefs.
  */
  private designOf(threadId: string, mark: DesignMark | undefined, cwd?: string, agentId?: string) {
    if (!mark) return "";
    try {
      const t = this.store.thread(threadId);
      const lead = (agentId ?? t.agent) === t.agent && this.pairOf(t);
      return designNote(cwd ?? t.worktree?.path ?? this.store.project(t.projectId).path, mark, this.env, lead ? { sidekick: this.labelOf(t.sidekick!), handOver: this.pairWays(t).handOver } : {});
    } catch (e) {
      console.error("[engine] design note", e);
      return "";
    }
  }

  /**
    A message to a thread with nothing in flight: a side chat answers it, a pull request ask opens the PR card, and anything else is one turn of the session's lead.
    `from`: not the person's (sendAs). It settles no question and lifts no spending cap, and is one turn whatever its words say.
  */
  private async dispatch(threadId: string, text: string, anchor?: TurnOptions["anchor"], files?: string[], design?: DesignMark, shown?: UserShown, once?: string | OnceRun, from?: Sender, reply?: ReplyTo): Promise<void> {
    const store = this.store;
    // No internet: it waits in the queue and goes when the line is back (offline.ts), rather than fail in the tool.
    if (this.heldOffline(threadId)) return this.enqueue(threadId, text, files, anchor, design, shown, false, from, true, once, reply);
    if (from) {
      const t = store.thread(threadId);
      // What asks the person, or a cap only they lift, came while it waited to start: it waits in the queue again.
      if (this.asking(threadId) || this.pastCap(t)) return this.enqueue(threadId, text, files, undefined, undefined, shown, false, from);
      return void (await this.turn(threadId, text, t.agent, { review: !t.bot, files, from, ...(shown ? { shown } : {}) }));
    }
    // A "Use <fast model>" left behind (the engine stopped during that message) is put back before anything else goes.
    if (!this.onceLive.has(threadId)) this.putBackOnce(threadId);
    const t = store.thread(threadId);
    // The prompt check's "Use <fast model>": this one message on another model of
    // the session's own tool, or at another effort, then back to what it had. The same tool keeps its session (retool moves it, the next turn sets the model in place), so the
    // conversation goes on; one you changed meanwhile is yours and stays. The way back is kept on the thread (onceFrom)
    // before the switch, so an engine that stops mid-turn puts it back when it starts again (the constructor).
    const run = typeof once === "string" ? { model: once } : once;
    if (run && this.runsOnce(t, run)) return this.onOnce(threadId, run, () => this.dispatch(threadId, text, anchor, files, design, shown, undefined, undefined, reply));
    // What was picked on a bot's card goes with these words, as its answers. A /compact is no word to the bot, so its card stays.
    const answered = ownChat(t) && COMPACT.test(text) ? undefined : this.settleAsks(threadId);
    // Past its spending cap: your message is the go-ahead for another cap's worth.
    const cap = this.capOf(t);
    if (cap > 0 && t.usage.costUsd >= (t.spendLimit ?? cap)) {
      store.patchThread(threadId, { spendLimit: t.usage.costUsd + cap });
      store.putItem(threadId, { kind: "notice", id: uid("it"), turn: t.turns, at: Date.now(), text: `Going on: another $${cap} for this session before it stops again.` });
    }
    // A side chat only answers: no pull request, nothing for the Reviewer, and no design note (it changes nothing).
    if (t.sideOf) return void (await this.turn(threadId, text, t.agent, { review: false, files, ...(shown ? { shown } : {}) }));
    // A bot's chat only talks: no pull request is opened from it, and nothing in it goes to the Reviewer.
    if (t.bot !== undefined) return void (await this.turn(threadId, text, t.agent, { review: false, files, ...(shown ? { shown } : {}), ...(reply ? { reply } : {}), ...(answered ? { answered } : {}) }));
    if (!anchor && !files?.length && isPrAsk(text)) return this.openPr(threadId, text, shown);
    await this.turn(threadId, text, t.agent, { anchor, review: !anchor, files, ...(design ? { design } : {}), ...(shown ? { shown } : {}) });
  }

  /** Whether one message can run on `run` here: a model of the session's own tool, and not what the session runs anyway. */
  private runsOnce(t: Thread, run: OnceRun) {
    const own = this.resolve(t);
    return !t.sideOf && splitModel(run.model).provider === own.provider && (run.model !== `${own.provider}:${own.model}` || (run.effort !== undefined && run.effort !== (t.effort ?? "")));
  }
  /** `work`, one message's turn, on another model or effort, then the session's own back. A turn that failed there says so on the thread, for Try again. */
  private async onOnce(threadId: string, run: OnceRun, work: () => Promise<void>): Promise<void> {
    const t = this.store.thread(threadId);
    const own = this.resolve(t);
    const effort = run.effort;
    this.store.patchThread(threadId, { onceTried: undefined, onceFrom: { ...(t.model ? { model: t.model } : {}), once: run.model, ...(effort !== undefined ? { ...(t.effort ? { effort: t.effort } : {}), onceEffort: effort } : {}) }, model: run.model, ...(effort !== undefined ? { effort } : {}), ...(run.model !== `${own.provider}:${own.model}` ? { usage: { ...t.usage, contextWindow: undefined } } : {}) });
    this.onceLive.add(threadId);
    try {
      await work();
    } finally {
      this.onceLive.delete(threadId);
      this.putBackOnce(threadId);
      const now = this.store.threads.find((x) => x.id === threadId);
      // Cut by a quit it goes on as the engine starts again (carryCut), on the same model.
      if (now?.status === "error" || (now && this.quitting)) this.store.patchThread(threadId, { onceTried: { turn: now.turns, run } });
    }
  }
  /** What the session's last turn was tried on, when it was one message on another model and it failed or was cut. */
  private triedOnce(t: Thread) {
    return t.onceTried?.turn === t.turns ? t.onceTried.run : undefined;
  }

  /** Threads whose one message on the fast model is running now: theirs to put back when it ends (dispatch). */
  private onceLive = new Set<string>();
  /** The model, and the effort where that came with it, that one message switched from, back on the thread, unless you picked another meanwhile. */
  private putBackOnce(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t?.onceFrom) return;
    const { model, once, effort, onceEffort } = t.onceFrom;
    this.store.patchThread(threadId, { onceFrom: undefined, ...(t.model === once ? { model, usage: { ...t.usage, contextWindow: undefined } } : {}), ...(onceEffort !== undefined && (t.effort ?? "") === onceEffort ? { effort } : {}) });
  }

  /** "codex:gpt-6-luna" as its tool calls it ("GPT-6 Luna"), for the lines reviews and the timeline write. */
  labelOf(ref: string) {
    const { provider, model } = splitModel(ref);
    return this.providerInfo.find((p) => p.id === provider)?.models.find((m) => m.id === model)?.label ?? reviewerLabel(ref);
  }

  /** "Create PR": no agent turn, the PR card itself opens the pull request in the chat. */
  private openPr(threadId: string, text: string, shown?: UserShown) {
    const store = this.store;
    const t = store.thread(threadId);
    const turn = t.turns + 1;
    const title = t.title === "New session" || t.title === "New thread" ? titleFrom(shown?.text || text) : t.title;
    store.patchThread(threadId, { turns: turn, title, archived: false, done: false, snoozedUntil: undefined });
    store.putItem(threadId, { kind: "user", id: uid("it"), turn, at: Date.now(), text, ...(shown ? { shown } : {}) });
    store.putItem(threadId, { kind: "pr", id: uid("it"), turn, at: Date.now(), ...(this.resolve(t).provider === "demo" ? { demo: true } : {}) });
  }

  /**
    The PR card's tests on this Mac, before anything is pushed. They run in the card's turn as a
    command with its output, and ask first unless the session works by itself (Auto, Full, a
    routine) or you said not to ask again. Asking again while they run waits for the same run.
  */
  prTest(threadId: string, itemId: string): Promise<PrTestResult> {
    if (this.mirror(threadId)) return Promise.reject(new Error(MIRROR));
    const away = this.away(threadId);
    if (away) return Promise.reject(new Error(away));
    const going = this.prTests.get(threadId);
    if (going) return going;
    const stop = new AbortController();
    const p = this.runPrTest(threadId, itemId, stop.signal).finally(() => {
      this.prTests.delete(threadId);
      this.prStops.delete(threadId);
      this.touch(threadId);
      // Once the tests have run, not as their card is answered: a queued turn doesn't start beside the suite. Stop on the
      // card keeps the queue until your next message, as it does for a turn (hold).
      if (!stop.signal.aborted) this.afterOutsideAsk(threadId);
      else if (this.store.threads.some((x) => x.id === threadId) && this.store.thread(threadId).queue?.length) this.kept.add(threadId);
    });
    this.prTests.set(threadId, p);
    this.prStops.set(threadId, stop);
    return p;
  }

  private async runPrTest(threadId: string, itemId: string, signal: AbortSignal): Promise<PrTestResult> {
    const store = this.store;
    const t = store.thread(threadId);
    const turn = store.item(threadId, itemId).turn;
    const project = store.project(t.projectId);
    const cwd = t.worktree?.path ?? project.path;
    const command = testCommand(cwd, project.scripts);
    if (!command) return { state: "skipped", summary: "No tests found" };

    const rule = ruleFor(command);
    const risk = commandRisk(command);
    if (!(t.access === "auto" || t.access === "review" || t.access === "full" || this.unattended.has(threadId) || (rule && risk !== "high" && this.ruleAllows(threadId, command)))) {
      const id = uid("it");
      // Why: the level asks (it isn't one that runs them by itself), and what can't be undone first when it's that.
      const why = [...(riskOf(command).risk === "high" ? [riskOf(command).why!] : []), { kind: "level" as const, text: `${ACCESS_NAMES[t.access]} asks before running the project's tests` }];
      const grants: ApprovalGrant[] = rule && risk !== "high" ? [{ kind: "rule", label: rule }] : [];
      store.putItem(threadId, { kind: "approval", id, turn, at: Date.now(), tool: PR_TEST_TOOL, title: `Run ${command}`, description: "Runs the project's tests on this Mac before the pull request goes up.", risk, fields: [{ label: "Command", value: command }, { label: "Where", value: cwd }], ...(grants.length ? { rule } : {}), why, grants, state: "asking" });
      this.clock(threadId);
      const was = t.status;
      store.patchThread(threadId, { status: "waiting", held: undefined });
      store.emit({ type: "notify", threadId, kind: "waiting", title: `${this.resolve(t).agent.name} needs you`, body: `Run ${command}` });
      const { allow } = await new Promise<{ allow: boolean }>((resolve) => {
        this.approvals.set(id, { resolve, reject: () => resolve({ allow: false }) });
        signal.addEventListener(
          "abort",
          () => {
            if (!this.approvals.delete(id)) return;
            const it = store.item(threadId, id);
            if (it.kind === "approval" && it.state === "asking") store.putItem(threadId, { ...it, state: "expired" });
            resolve({ allow: false });
          },
          { once: true },
        );
      });
      // Back to how it was, unless a turn started meanwhile or something else waits on you.
      const asking = this.asking(threadId);
      if (store.thread(threadId).status === "waiting" && !this.turns.has(threadId) && !asking) store.patchThread(threadId, { status: was === "waiting" || was === "running" ? "done" : was });
      if (!allow) return { state: "skipped", command, summary: signal.aborted ? "Stopped" : "You said no" };
    }

    const id = uid("it");
    const started = Date.now();
    let out = "";
    const put = (status: "running" | "done" | "failed") =>
      store.putItem(threadId, { kind: "tool", id, turn, at: started, tool: PR_TEST_TOOL, toolKind: "exec", title: `Run ${command}`, input: command, output: tailOf(this.hide(out)), status, seconds: status === "running" ? undefined : (Date.now() - started) / 1000 }, status !== "running");
    put("running");
    // Plain output, and test runners that finish instead of watching.
    const env: NodeJS.ProcessEnv = { ...this.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1" };
    const sh = shellOf(command, env);
    const child = spawn(sh.cmd, sh.args, { cwd, env, detached: true, windowsVerbatimArguments: sh.verbatim, stdio: ["ignore", "pipe", "pipe"] });
    // The suite has ended when its script exits: something it left in the background (a server, a watcher) may hold the pipes for
    // good, and the card would wait on them until the 10 minutes ran out, then say it failed.
    closesOnExit(child);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const take = (d: Buffer) => {
      out += d.toString("utf8");
      // Known values out before the front is cut off, or the end of one would be left.
      if (out.length > 400000) out = this.hide(out).slice(-200000);
      timer ??= setTimeout(() => ((timer = undefined), put("running")), 250);
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    // Its process group, and after a moment by force: a runner that ignores being asked would hold the card at running for good.
    const kill = () => killTree(child);
    signal.addEventListener("abort", kill, { once: true });
    const limit = setTimeout(() => ((out += "\nStopped after 10 minutes."), kill()), 600000);
    const code = await new Promise<number>((resolve) => {
      child.on("error", (e) => ((out += e.message), resolve(1)));
      child.on("close", (c) => resolve(c ?? 1));
    });
    clearTimeout(limit);
    clearTimeout(timer);
    const ok = code === 0 && !signal.aborted;
    put(ok ? "done" : "failed");
    return { state: ok ? "passed" : "failed", command, summary: signal.aborted ? "Stopped" : testSummary(clean(out), ok), seconds: (Date.now() - started) / 1000 };
  }

  /**
    /goal: the coder works toward it turn after turn, by itself, until it says the goal is met,
    you stop it, it needs you, or it has had `max` turns.
  */
  async startGoal(threadId: string, text: string, max = 12) {
    // No internet: it waits in the queue as you wrote it, and starts from there.
    if (this.heldOffline(threadId)) return this.enqueue(threadId, `/goal ${text}`, undefined, undefined, undefined, undefined, false, undefined, true);
    this.store.patchThread(threadId, { goal: { text, status: "active", turns: 0, max } });
    this.settleAsks(threadId);
    await this.goalTurn(threadId, text, true);
  }
  private async goalTurn(threadId: string, text: string, first: boolean) {
    const t = this.store.thread(threadId);
    if (t.goal?.status !== "active") return;
    this.store.patchThread(threadId, { goal: { ...t.goal, turns: t.goal.turns + 1 } });
    const ask = first
      ? goalAsk(text)
      : `Keep going toward the goal: ${text}\n\n(When it's met and checked, end with GOAL MET. If you're stuck, say why and end with GOAL BLOCKED.)`;
    await this.turn(threadId, first ? `/goal ${text}` : ask, t.agent, { show: first, prompt: first ? ask : undefined, review: false, goal: true });
  }
  /** After a turn: a goal that isn't met yet gets another turn. */
  private async afterGoal(threadId: string, turn: number, stopped: boolean, held: boolean) {
    const store = this.store;
    const t = store.thread(threadId);
    const g = t.goal;
    if (g?.status !== "active") return false;
    const said = store.timeline(threadId).filter((x) => x.turn === turn && x.kind === "text").map((x) => (x.kind === "text" ? x.text : "")).join("\n");
    const note = (text: string) => store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text });
    if (/GOAL MET\s*$/m.test(said)) {
      store.patchThread(threadId, { goal: { ...g, status: "met" } });
      note(`Goal met in ${g.turns} ${g.turns === 1 ? "turn" : "turns"}: ${g.text}`);
      return false;
    }
    // The lost internet cut it: its turn goes on when the line is back, and the goal with it (afterOffline).
    if (held && !stopped && t.problem?.waits) return false;
    if (stopped || held || /GOAL BLOCKED\s*$/m.test(said)) {
      store.patchThread(threadId, { goal: { ...g, status: "stopped" } });
      note(stopped ? "The goal stopped with the turn." : held ? "The goal waits for you." : "The goal is blocked; see why above.");
      return false;
    }
    if (g.turns >= g.max) {
      store.patchThread(threadId, { goal: { ...g, status: "stopped" } });
      note(`Stopped after ${g.max} turns without meeting the goal. Send /goal again to keep going.`);
      return false;
    }
    // What you wrote while it worked goes first (when the hold ends); the goal goes on after it.
    if ((t.queue ?? []).length) {
      note("The goal goes on after your message.");
      return false;
    }
    void this.goalTurn(threadId, g.text, false);
    return true;
  }

  /**
    One turn by one agent, and how it ended (null: it didn't start, since you pressed Stop, or the
    session is gone). One that would start after you pressed Stop (a fix round) doesn't.
  */
  private turn(threadId: string, text: string, agentId: string, o: TurnOptions = {}): Promise<TurnEnd | null> {
    if (this.mirror(threadId) || this.away(threadId)) return Promise.resolve(null);
    this.store.carried(threadId);
    return this.hold(threadId, () => (this.halted.has(threadId) || this.quitting || this.away(threadId) ? Promise.resolve(null) : this.turnNow(threadId, text, agentId, o)));
  }
  private async turnNow(threadId: string, text: string, agentId: string, o: TurnOptions = {}): Promise<TurnEnd | null> {
    try {
      return await this.runTurn(threadId, text, agentId, o);
    } catch (e) {
      // A save that fails anywhere around the turn (a full disk) can't leave it looking at work for good,
      // or with every message after it queued behind a turn nobody is running.
      this.turns.delete(threadId);
      this.spoke.delete(threadId);
      this.turnGrants.delete(threadId);
      this.setSteers(threadId, false);
      this.doneDoing(threadId);
      if (!this.store.threads.some((x) => x.id === threadId)) return null;
      // Said on the thread and its timeline too, not only as a notification: a session in error always says why.
      const why = `This turn couldn't be saved: ${e instanceof Error ? e.message : String(e)}`;
      const t = this.store.patchThread(threadId, { status: "error", eta: undefined, problem: problemOf(why, { kind: "unknown" }) });
      try {
        this.store.putItem(threadId, { kind: "error", id: uid("it"), turn: t.turns, at: Date.now(), message: why });
      } catch {
        // The disk that failed the turn may fail this too: the thread's field still says it.
      }
      this.store.emit({ type: "notify", threadId, kind: "error", title: "This turn couldn't be saved", body: e instanceof Error ? e.message : String(e) });
      return { turn: t.turns, status: "error", changed: false };
    }
  }
  private async runTurn(threadId: string, text: string, agentId: string, o: TurnOptions = {}): Promise<TurnEnd | null> {
    const show = o.show ?? true;
    // Your words, shown with this turn or already with the one that got nowhere before it.
    const yours = show || o.again === true;
    const store = this.store;
    // A bot whose job or memory changed since its context opened: that context goes, and this turn opens fresh with the conversation so far.
    let t = this.botFresh(store.thread(threadId), Boolean(o.woke));
    const project = store.project(t.projectId);
    const cwd = t.worktree?.path ?? project.path;
    const turn = t.turns + 1;
    const abort = new AbortController();
    const live: Turn = { abort, started: Date.now(), turn, agentId, liveKey: liveKeyOf(threadId, agentId) };
    this.turns.set(threadId, live);
    if (agentId === t.agent && !o.wake && !o.part) this.given.set(threadId, { turn, text, o });
    // The person's own words start it: not a bot's, a wake's, a fix round's, or Liner Code's carrying on (personSpoke). A turn the
    // tool began to answer a message of theirs carries them too: a bot keeps what they asked it to, say.
    if (o.wake?.w.answers || (yours && !o.from && !o.wake && !o.part && !o.prompt && text !== CONTINUE)) this.spokeNow(threadId);
    else this.spoke.delete(threadId);
    // A session named by its first message is named by what the person read of it, not by the words Liner wrote for the agent.
    const title = t.title === "New session" || t.title === "New thread" ? titleFrom(o.shown?.text || text) : t.title;
    // What the tool suggested you send next answered the turn before: any turn that starts leaves it behind.
    t = store.patchThread(threadId, { status: "running", turns: turn, title, archived: false, done: false, snoozedUntil: undefined, turnBy: agentId, held: undefined, stopped: undefined, blocked: undefined, suggestion: undefined });
    const r = this.resolve(t, agentId);
    // What Liner Code writes around your words (the conversation so far, the Reviewer's notes), as Antigravity is to get it: agy
    // runs a slash command found anywhere in a prompt (inertSlashes). Your own message goes as you wrote it.
    const ours = (words: string) => (familyOf(r.provider) === "antigravity" ? inertSlashes(words) : words);
    const marker: Item = { kind: "turn", id: uid("it"), turn, at: Date.now(), agent: agentId, model: `${r.provider}:${r.model}`, status: "running", ...(o.part ? { part: o.part } : {}), ...(o.why ? { why: o.why } : {}), ...(t.room !== undefined && t.bot !== undefined ? { bot: t.bot } : {}), ...(o.woke ? { wake: o.woke } : {}) };
    const reply = o.reply && this.dated(threadId, o.reply);
    const asked: Extract<Item, { kind: "user" }> | null = show ? { kind: "user", id: uid("it"), turn, at: Date.now(), text, ...(o.anchor ? { anchor: o.anchor } : {}), ...(o.files?.length ? { files: o.files } : {}), ...(o.shown ? { shown: o.shown } : {}), ...(o.from ? { from: o.from } : {}), ...(reply ? { reply } : {}), ...(o.answered ? { answered: o.answered } : {}) } : null;
    if (asked) store.putItem(threadId, asked);
    if (o.note) store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: o.note });
    store.putItem(threadId, marker);
    live.marker = marker.id;
    // How long it should take, for the sidebar and the live line: a turn of your own only, not a fix round.
    const eta = agentId === t.agent && !o.part ? this.expectedMs(threadId, r.provider, r.model) : undefined;
    t = store.patchThread(threadId, { eta: eta ? { from: Date.now(), ms: eta } : undefined });

    // A bot's words are only words: no command of the person's is read in them (onlyWords), a /compact neither.
    let prompt = o.prompt ? o.prompt : o.anchor ? aboutLines(o.anchor, text) : o.from ? onlyWords(r.provider, text) : text;
    const compact = !o.from && COMPACT.test(text);
    // The person's own words in a bot's chat: what they picked on its card and the message they answer, quoted, go ahead of them, and
    // their reactions since the last time after them. A /compact goes to the tool as it is.
    const byHand = yours && !o.from && !o.wake && !o.prompt && !o.part && !COMPACT.test(text);
    const ahead = byHand ? ours(aheadNote({ answered: o.answered, reply })) : "";
    if (ahead) prompt = `${ahead}\n\n${prompt}`;
    const reacted = byHand && agentId === t.agent ? this.reactedIn(threadId) : [];
    if (reacted.length) prompt = `${prompt}\n\n${ours(reactionsNote(reacted))}`;
    // In a bot's own chat, what happened there with no turn since (the person's answer on its offer card) goes with its next turn,
    // whichever starts it, as information: the bot hears it once, and nothing starts a turn only to tell it.
    const told = t.bot !== undefined && t.room === undefined && t.seat === undefined && agentId === t.agent ? [leftNotes(store.timeline(threadId), turn, t.freshAfter), this.noteFor?.(threadId)].filter(Boolean).join("\n") : "";
    if (told) prompt = `${prompt}\n\n${told}`;
    if (o.beside) prompt = `${prompt}\n\n${ours(o.beside)}`;
    // Kept on the turn's mark until it ends, for the next one to tell it where this one gets nowhere.
    if (told) store.putItem(threadId, { ...marker, notes: told });
    // Sent from Liner Design: where the design is, its frames, the lean and what's selected, before the words. A side chat and a fix round don't take it.
    const designed = o.design && yours && !o.wake && !o.prompt && !t.sideOf && !COMPACT.test(text) ? this.designOf(threadId, o.design, cwd, agentId) : "";
    if (designed) prompt = `${designed}\n\n${prompt}`;
    // What the person said into a turn that got nowhere and that no message of theirs began: they are answered with this one. Not behind a command, which is one only by itself, nor in a turn whose words another bot reads (bots.ts answersLeft).
    const left = agentId === t.agent && !o.wake && !o.part && !(o.from?.kind === "wake" && (o.from.why === "ask" || o.from.why === "answer")) && !(byHand && /^\s*\//.test(text)) && !compact ? leftUnheard(store.timeline(threadId), turn, t.freshAfter, o.again) : [];
    if (left.length) {
      this.spokeNow(threadId);
      prompt = `${prompt}\n\n${ours(LEFT_WORDS)}\n\n${wordsOf(left)}`;
    }
    const files = [...(o.files ?? []), ...left.flatMap((x) => x.files ?? [])];
    // Your attachments are named only in what the agent is sent; the timeline shows them as files.
    if (files.length) prompt = [prompt, this.attached(t, agentId, files)].filter(Boolean).join("\n\n");

    // The tool opens while the snapshot is taken, both waited on before the prompt goes: opening doesn't prompt the agent, so
    // the folder is still as it was. A turn the tool began by itself runs on the session that began it, and a folder that's gone opens nothing.
    const there = existsSync(cwd);
    const opening = there && !o.wake ? this.openForTurn(t, agentId, cwd) : null;
    // Waited on below, inside the turn's own try; a snapshot that throws first leaves nothing unhandled behind.
    opening?.catch(() => {});
    // Said, not hidden: a turn with no snapshot can't be shown as a diff or taken back.
    const unsnapped = "Couldn't snapshot this turn, so its changes can't be shown or undone.";
    // Stop, for what the turn waits on before it goes.
    const halt = new Promise<null>((r) => (abort.signal.aborted ? r(null) : abort.signal.addEventListener("abort", () => r(null), { once: true })));
    // Whatever throws before the turn's own try (the snapshot, a save of its notice, its sink) lets go of a session opened fresh for it.
    const { git, from, sink } = await (async () => {
      // A side chat shares its session's folder and changes nothing, so it takes no snapshot: what
      // the session edits meanwhile would read as the side chat's change. Nor does a Liner Security scan or a question about a
      // finding: they change nothing, so they leave nothing (no refs/liner/…) in the repository they read.
      // Nor does a bot's chat, which only talks.
      const git = !t.sideOf && !readsOnlyTag(t) && t.bot === undefined && (await isRepo(cwd));
      // What is just being put into the folder is nobody's change of this turn.
      await this.landed(cwd);
      let none = "";
      // Not past a Stop: a large new file takes seconds to read. Git finishes it by itself, and the next snapshot waits for it (snap).
      const from = git ? await Promise.race([this.snap(threadId, cwd, `${threadId}/${turn}-before`, { why: (w) => (none = `${unsnapped.replace(/\.$/, "")}: ${w}.`) }), halt]) : null;
      // The same reason is said once a session: it holds until the person trusts the folder.
      if (git && !from && !abort.signal.aborted && !(none && store.timeline(threadId).some((x) => x.kind === "notice" && x.text === none))) store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: none || unsnapped });
      return { git, from, sink: this.sink(threadId, turn, abort.signal, agentId) };
    })().catch((e) => {
      this.unheard(liveKeyOf(threadId, agentId), opening);
      throw e;
    });
    // What changed in the folder since the last turn ended, from that turn's "after" and this one's "before" (edits.ts): read
    // while the tool opens, for a message of yours to the session's own lead only, not a fix round, a goal's next turn or a compaction.
    // Its git calls stop with the turn's Stop, or once the turn has waited editsMs for them (the note is left out then).
    const editsStop = new AbortController();
    const edited = asked && from && !o.wake && !o.prompt && !o.part && !o.from && agentId === t.agent && store.settings.shareEdits !== false && !COMPACT.test(text) ? this.editsOf(threadId, cwd, turn, from, editsStop.signal).catch(() => null) : null;
    let failed = false;
    /** What the turn threw, for why it failed (Thread.problem): a tool that exited says how (RunnerExited). */
    let failure: unknown;
    let ran = false;
    /** The tool is given the conversation so far with this turn, in a session that knows nothing of it. */
    let telling = false;
    /** The session it had saved as this turn began: a new one is named only as something goes to it. */
    const was = savedSession(t, agentId);
    try {
      // The tool would fail to start with its own words, naming neither the folder nor what's wrong with it.
      if (!there) throw new Error(`This session's folder isn't there any more: ${cwd}`);
      // A turn the tool began by itself runs on the session that began it, as it is.
      const { session, fresh, switched } = o.wake ? { session: o.wake.session, fresh: false, switched: false } : await opening!;
      live.session = session;
      // The message box offers Steer only while the tool that runs the turn can take one (send, above), and not after a Stop
      // that came while the tool was opening.
      this.setSteers(threadId, Boolean(session.steer) && !abort.signal.aborted);
      // Begun as the turn's marker went out, so mostly done by now; a Stop meanwhile ends the wait, and the turn just below.
      if (this.beforeTurn && !o.wake && !abort.signal.aborted) {
        const stopped = new Promise<void>((r) => abort.signal.addEventListener("abort", () => r(), { once: true }));
        await Promise.race([this.beforeTurn(threadId, turn).catch((e) => console.error("[runtime] before the turn:", e)), stopped]);
      }
      // The level the tool really thinks at is its to say again (TurnSink.effortNow): a session just opened hasn't yet.
      if (fresh && agentId === t.agent && store.thread(threadId).effortNow !== undefined) store.patchThread(threadId, { effortNow: undefined });
      const fit = this.effortNote(t, agentId);
      if (fit) store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: fit });
      // The files changed since the last turn (read while the tool opened), waited for editsMs at most once the tool is open,
      // and not past a Stop: a folder with many changed files and another session in it is a note, never a stall.
      let edits: Awaited<NonNullable<typeof edited>> = null;
      if (edited && abort.signal.aborted) editsStop.abort();
      else if (edited) {
        let timer: NodeJS.Timeout | undefined;
        let onStop = () => {};
        const late = new Promise<null>((r) => {
          timer = setTimeout(() => r(null), this.editsMs);
          onStop = () => r(null);
          abort.signal.addEventListener("abort", onStop, { once: true });
        });
        try {
          edits = await Promise.race([edited, late]);
        } finally {
          clearTimeout(timer);
          abort.signal.removeEventListener("abort", onStop);
          editsStop.abort();
        }
      }
      // Your own words in this turn, and those an earlier Stop kept from a session that goes on (unheardWords).
      const mine = yours && !o.wake && !o.prompt && !o.part && !compact;
      // A "/word" may be a command of the tool's or yours, which is one only with nothing in front of it: they wait for the message after it, as in the drivers.
      const slash = !fresh && /^\s*\//.test(text);
      // As kept where a Stop comes now; the message given again after one is that very one, and isn't carried beside itself.
      const now = mine ? [ahead, ours(o.anchor ? aboutLines(o.anchor, text) : text), o.files?.length ? this.attached(t, agentId, o.files) : ""].filter(Boolean).join("\n\n") : "";
      const kept = mine ? besides(this.unheardWords.get(liveKeyOf(threadId, agentId)), now) : undefined;
      const had = !fresh && !slash ? kept : undefined;
      // So do those of a turn an earlier engine ended and nothing carried on: nobody here knows whether the tool had them.
      const cut = mine && !o.from && !fresh && !slash && agentId === t.agent ? leftCut(store.timeline(threadId), turn, this.since, t.freshAfter, o.again) : [];
      const cutFiles = cut.flatMap((x) => x.files ?? []);
      const carried = cut.length ? moreUnsent(had, [ours(wordsOf(cut)), cutFiles.length ? this.attached(t, agentId, cutFiles) : ""].filter(Boolean).join("\n\n")) : had;
      // Stopped while the snapshot was taken or the tool was opening: the turn never starts.
      if (abort.signal.aborted) {
        // The tool's own turn stops too, or it goes on by itself with nobody running it.
        o.wake?.w.cancel();
        // It heard nothing, so it isn't told next turn unless it's opened again.
        if (fresh) this.drop(liveKeyOf(threadId, agentId));
        // One that goes on from its own session is told: the chat shows your words, so they go in front of your next message (as words alone: a command in them was stopped).
        else if (mine) this.unheardWords.set(liveKeyOf(threadId, agentId), moreUnsent(kept, now));
        throw new Error("stopped");
      }
      // A session that starts knowing nothing (another tool took over, a fork that can't branch in
      // place, a rewind) gets the conversation so far, so the work carries on where it was.
      // A bot's chat the person started fresh is told nothing said before that (Thread.freshAfter).
      // Nor is a message given again told as said before: it follows, and its own turns got nowhere.
      const again = o.again ? sendAgain(store.timeline(threadId), turn - 1)?.turn : undefined;
      const earlier = store.timeline(threadId).filter((x) => x.turn < turn && x.turn > (store.thread(threadId).freshAfter ?? -1) && !(again !== undefined && x.turn >= again && x.kind === "user"));
      // That note is Liner Code's English, so a bot is told behind it which language the person reads, unless what follows says so (wakeBot).
      const retell = () => ((again) => (again && !prompt.includes(again) ? `${again}\n\n` : ""))(agentId === t.agent ? this.languageFor(t) : "");
      // A compaction goes to the tool as it is (compact): put after anything, it's only words to the model.
      let blank = false;
      // The conversation so far, where it is told with this message.
      let retold = "";
      // The files you changed since its last turn, said just before your words. Kept on your message for the grey line under
      // it. The Demo reads its prompt for words, so it's shown the line but not told. An Undo is left to the conversation when
      // the tool is told it again this turn (handoff says which turns were undone), so it isn't said twice.
      if (edits?.length && asked) {
        store.putItem(threadId, { ...asked, edits });
        const retold = fresh && earlier.some((x) => x.kind === "user" || x.kind === "text");
        const note = r.provider === "demo" ? "" : editsNote(edits, { skipUndo: retold });
        if (note) prompt = `${ours(note)}\n\n${prompt}`;
      }
      // What a restart ended in the background: it would wait for word that never comes. Not in front of a command, which is one only with nothing before it.
      const ended = store.thread(threadId).cutWork;
      if (ended && agentId === t.agent && !o.wake && !o.part && !compact && !/^\s*\//.test(text)) {
        if (r.provider !== "demo") prompt = `${ours(`(Liner Code restarted since your last turn, and that ended what you had running in the background: ${ended.names.join("; ")}. It won't report back. Start again what is still needed.)`)}\n\n${prompt}`;
        store.patchThread(threadId, { cutWork: undefined });
      }
      // A /compact said before is no conversation: a session where nothing else was said still has nothing to compact.
      const talked = earlier.some((x) => (x.kind === "user" && !COMPACT.test(x.text)) || x.kind === "text");
      if (fresh && r.provider !== "demo" && talked) {
        if (compact) {
          // A session that knows nothing has nothing to compact, and has to be told the conversation next turn.
          this.drop(liveKeyOf(threadId, agentId));
          store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: "Nothing to compact yet: this session starts again from the conversation so far on your next message." });
          blank = true;
        } else {
          // A switch names who said what, so the tool taking over doesn't read another model's answers as its own. Who it takes
          // over from is the model on the tool it moves off, not the newest turn, which may be its own that failed (switchedFrom).
          const from = switched ? switchedFrom(earlier, r.provider, t.providerSession) : undefined;
          const note = handoff(this.toTell(t, r.provider, earlier), switched ? "switch" : t.forkSession !== undefined ? "fork" : "restart", undefined, switched ? (ref) => this.labelOf(ref) : undefined, from);
          prompt = `${ours(note)}\n\n${retell()}${prompt}`;
          retold = note;
          // Said when you moved the session to another tool: from which model to which, and the note it was sent, to read. A switch
          // whose first turn on the new tool kept no session is still the same switch, made again: its row takes the newer note
          // instead of a second row, unless a turn ran on another tool since.
          const to = `${r.provider}:${r.model}`;
          const shown = earlier.findLast((x) => x.kind === "notice" && Boolean(x.handoff));
          const again = shown?.kind === "notice" && shown.handoff?.to === to && !earlier.slice(earlier.indexOf(shown)).some((x) => x.kind === "turn" && !x.model.startsWith(`${r.provider}:`)) ? shown : undefined;
          if (switched && show) store.putItem(threadId, { kind: "notice", ...(again ? { id: again.id, turn: again.turn, at: again.at } : { id: uid("it"), turn, at: Date.now() }), text: `${this.providerInfo.find((p) => p.id === r.provider)?.label ?? r.provider} takes over here, with the conversation so far.`, handoff: { ...(from ? { from } : {}), to, ...(r.effort ? { effort: r.effort } : {}), note } });
        }
      } else if (compact && r.provider !== "demo" && !talked) {
        // Nothing said yet, so nothing to compact, whatever the tool: it isn't asked, since Codex would compact its own
        // instructions and Claude Code ends without a word.
        store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: "Nothing to compact yet." });
        blank = true;
      } else if (compact && r.provider !== "demo" && !(await this.compactsItself(session, r.provider, abort.signal))) {
        // Providers without native /compact would treat literal "/compact" as chat text; reset the live provider session instead so the next turn starts fresh with Liner's handoff summary.
        this.forgetSession(threadId, agentId);
        // How full it was says nothing of the session that starts next, as after one beside the chat (compact).
        if (agentId === t.agent) store.patchThread(threadId, { usage: { ...store.thread(threadId).usage, contextTokens: undefined } });
        store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: this.compactedHere(r.provider) });
        blank = true;
      }
      // What the Reviewer said about the last change that no model has heard (notes on a change it
      // passed, findings left after its last round) comes before your message, once, so "fix the
      // notes" means something to it.
      if (show && !o.wake && !compact && r.provider !== "demo") {
        const word = reviewerWord(earlier, (ref) => this.labelOf(ref));
        if (word) {
          prompt = `${ours(word.text)}\n\n${prompt}`;
          for (const it of word.reviews) store.putItem(threadId, { ...it, heard: true });
        }
      }
      // When Swarm or Teamwork is enabled and 0 workers have been spawned yet, remind the Coordinator directly on this turn so it delegates via swarm_manage instead of coding solo.
      if (yours && !o.wake && !compact && r.provider !== "demo" && agentId === t.agent && isSwarm(t) && !t.security?.sealed && !readsOnlyTag(t)) {
        const snap = this.swarm.snapshot(threadId);
        const hasWorkers = Boolean(snap?.members.some((m) => m.name !== "coordinator" && m.state !== "killed"));
        if (!hasWorkers && !text.startsWith("[Swarm board")) {
          const directive = swarmCoordinatorDirective(snap?.mode ?? t.swarm?.mode ?? "teamwork", linerName(familyOf(r.provider)), snap?.auto, this.pairOf(t) && handsEdits(this.pairWays(t).handOver));
          prompt = `${ours(directive)}\n\n${prompt}`;
        }
        // A turn the swarm did not start (the person's message, Carry on, Try again) is given the reports the coordinator was
        // holding for the joined wake, so none is skipped; the person's message stays what the session shows.
        if (!text.startsWith("[Swarm board")) {
          const held = this.swarm.heldDigest(threadId);
          if (held) prompt = `${ours(held)}\n\n${prompt}`;
        }
      }
      // A tool that hasn't ended its turn stopGraceMs after Stop is given up (untilStopped): its live session closes, and the turn ends as stopped.
      // The driver is told which words are yours: a message Stop kept from the tool is carried, never what Liner Code wrote around it,
      // but for what it answers in a bot's chat, without which "that one" says nothing: still a quote, as it went.
      const said: TurnText = { ...(mine ? { own: moreUnsent(carried, ahead ? `${ahead}\n\n${text}` : text) } : {}) };
      // Once: from here on they are the tool's, or its driver's to keep. A session opened fresh was told the whole conversation instead.
      if (mine && !slash) this.unheardWords.delete(liveKeyOf(threadId, agentId));
      const go = (p: string) => this.untilStopped(threadId, turn, session, o.wake ? o.wake.w.run(sink.api, abort.signal) : session.turn(p, sink.api, abort.signal, files.length ? files : undefined, said), abort.signal);
      // What of the message is not the person's own words, and whether the tool's conversation begins here, for what fills its context.
      const goesOut = (p: string, begins: boolean) => void forMeter(() => {
        const at = agentId === t.agent && !o.wake ? store.timeline(threadId).findLast((x) => x.id === marker.id) : undefined;
        if (at?.kind !== "turn") return;
        // How full the last conversation was says nothing of this one.
        if (begins && store.thread(threadId).usage.contextTokens) store.patchThread(threadId, { usage: { ...store.thread(threadId).usage, contextTokens: undefined } });
        const given = files.length ? this.attached(t, agentId, files) : "";
        const added = Math.max(0, p.length - (asked ? text.length : 0) - given.length - retold.length);
        store.putItem(threadId, { ...at, sent: { ours: Math.round(added / 4), files: Math.round(tokensIn(given)) }, ...(begins ? { opened: { ours: this.live.get(liveKeyOf(threadId, agentId))?.told ?? 0, ...(retold ? { retold: Math.round(tokensIn(retold)) } : {}), files: t.bot !== undefined || t.security ? [] : instructionFiles(r.provider, cwd, this.envFor(r.provider)) } } : {}) });
      });
      ran = !blank;
      telling = ran && fresh && talked && r.provider !== "demo";
      if (ran && reacted.length) (live.told ??= []).push({ list: reacted, after: marker.id });
      try {
        if (ran) {
          const p = withUnsent(carried, prompt);
          goesOut(p, fresh);
          await go(p);
        }
      } catch (e) {
        // The session it was to resume is gone: the tool opened a new one, which gets the conversation so far.
        if (!(e instanceof ResumeFailed) || abort.signal.aborted) throw e;
        const tool = this.providerInfo.find((p) => p.id === r.provider)?.label ?? r.provider;
        store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: `${tool} couldn't pick up its own session any more, so it starts a new one with the conversation so far.` });
        const talk = earlier.some((x) => x.kind === "user" || x.kind === "text");
        telling = talk;
        const note = talk ? ours(handoff(this.toTell(t, r.provider, earlier), t.forkSession !== undefined ? "fork" : "restart")) : "";
        const p = talk ? `${note}\n\n${retell()}${prompt}` : withUnsent(carried, prompt);
        retold = note;
        goesOut(p, true);
        await go(p);
      }
    } catch (e) {
      if (!abort.signal.aborted) {
        failed = true;
        failure = e;
        sink.api.error(e instanceof Error ? e.message : String(e));
        // A tool that didn't start, broke or stopped answering: Settings › Maintenance says so this week.
        if (r.provider !== "demo") noteFailure(store.home, { tool: this.providerInfo.find((p) => p.id === r.provider)?.label ?? r.provider, words: this.hide(e instanceof Error ? e.message : String(e)) });
        // A session that broke is opened fresh next time.
        this.drop(liveKeyOf(threadId, agentId));
      }
    } finally {
      // A save that fails here (a full disk) can't leave the turn running for good, with every message after it queued.
      try {
        sink.end();
      } catch (e) {
        failed = true;
        store.patchThread(threadId, { status: "error" });
        store.emit({ type: "notify", threadId, kind: "error", title: "This turn couldn't be saved", body: e instanceof Error ? e.message : String(e) });
      }
      // Stopped before the tool had a new session to its name, so it heard nothing: kept, the next turn would find it live and not tell it
      // the conversation, which it would never know of. Opened again, it is told it with that message.
      if (telling && abort.signal.aborted && store.threads.some((x) => x.id === threadId) && savedSession(store.thread(threadId), agentId) === was) this.drop(liveKeyOf(threadId, agentId));
      // An install card its agent stopped waiting on (the turn ended) expires like the tool's own requests.
      for (const id of live.liner ?? []) this.approvals.get(id)?.reject(new Error("The turn ended."));
      // What waits on the turn (a sidekick's brief the lead called) ends with it, and the turn waits for it to have
      // really ended (its tool cancelled, its after snapshot taken, its use logged), so the turn's own snapshot has its
      // last edits for the Reviewer and its use counts while the turn is held. One that never answers is let go.
      for (const end of live.ends ?? []) end();
      if (live.winding?.size) {
        let cap: NodeJS.Timeout | undefined;
        await Promise.race([Promise.allSettled([...live.winding]), new Promise((r) => (cap = setTimeout(r, this.briefWindMs)))]);
        clearTimeout(cap);
      }
      this.sideRows.delete(threadId);
      this.subagentRows.delete(threadId);
      this.turns.delete(threadId);
      this.spoke.delete(threadId);
      this.setSteers(threadId, false);
      // A steer its tool couldn't take only waits now, like any queued message, whether the queue goes next or Stop keeps it.
      this.unsteer(threadId);
      // However the turn ended, even when its sink's end threw.
      this.doneDoing(threadId);
      // "Don't ask again this turn" ends with the turn, however it ended (done, stopped, failed).
      this.turnGrants.delete(threadId);
    }
    // The session was deleted while the turn wound down: nothing of it is written back.
    if (!store.threads.some((x) => x.id === threadId)) return null;
    // Its tool changed while the turn was opening it (the session it opened is the old tool's): that one ends now too.
    if (store.thread(threadId).agent !== t.agent || store.thread(threadId).model !== t.model || store.thread(threadId).sidekick !== t.sidekick) void this.retool(threadId).catch(() => {});
    // When Claude's prompt cache for this thread runs out. Past it a long thread is read again at full price. Counted from its last answer's
    // beginning and by what the answers say of it (Usage.cache): a key in the environment or a Console sign-in has five minutes, which nothing
    // else here knows. Where none said, a guess that is only good for the message box's offer: an hour on a plan, five minutes with a key.
    if (ran && familyOf(r.provider) === "claude") {
      const kept = store.thread(threadId).usage.cache;
      store.patchThread(threadId, { cacheUntil: kept?.ms ? kept.at + kept.ms : Date.now() + (r.provider === "claude" && store.settings.claudeBilling === "key" && this.keys.get("anthropic") ? 5 : 60) * 60_000 });
    }

    const stopped = abort.signal.aborted;
    // Liner Code quits: how it ended isn't known yet, so nothing is written of an end (shutdown).
    if (stopped && this.quitCut.has(threadId)) return null;
    // Stopped by the spending cap, an app or Liner Security (stop's `by`), or by Liner Code for a change you made (levelStops): not by you.
    const notYours = this.notYours.delete(threadId);
    const liners = stopped && this.levelStops.delete(threadId);
    if (stopped && !notYours && !liners) store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: "You stopped this turn." });
    const seconds = (Date.now() - live.started) / 1000;
    let changed = false;
    if (git && from) {
      let none = "";
      const to = await this.snap(threadId, cwd, `${threadId}/${turn}-after`, { like: from, why: (w) => (none = `${unsnapped.replace(/\.$/, "")}: ${w}.`) });
      // Only what the turn wrote: a pull or checkout it ran brings files it didn't.
      const files = to ? this.notLiners(threadId, await changes(cwd, from, to, { turn: true }), cwd) : [];
      if (!to) store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: none || unsnapped });
      if (to && files.length) {
        store.putItem(threadId, { kind: "checkpoint", id: uid("it"), turn, at: Date.now(), files, from, to, seconds });
        changed = true;
      }
      // Which of its briefs the lead took back, from the snapshots already taken: a diff of names per brief, no snapshot more.
      if (live.briefs?.length) await this.markTookBack(threadId, cwd, live.briefs, to).catch(() => {});
    }
    const errored = failed || sink.errored();
    // The turn's clock leaves out the time it waited on you: what was settled, and a wait still open as it ended.
    const kept = store.timeline(threadId).find((x) => x.id === marker.id);
    const m = kept?.kind === "turn" ? kept : marker;
    const waited = (m.waited ?? 0) + (m.waitingSince ? Math.max(0, Date.now() - m.waitingSince) : 0);
    const { waitingSince: _open, notes, ...settled } = m;
    // Its cost on its mark is its usage record's own number (logUsage below): none when the tool reported none.
    const spent = sink.account();
    store.putItem(threadId, { ...settled, status: stopped ? "stopped" : errored ? "error" : "done", seconds: Math.max(0, seconds - waited / 1000), ...(waited ? { waited } : {}), ...(spent.costUsd > 0 ? { costUsd: spent.costUsd } : {}), ...(notes && (errored || notYours || liners) && !begun(store.timeline(threadId), turn) ? { notes } : {}) });

    t = store.thread(threadId);
    // A finished turn of your own counts toward later ETAs (expectedMs): not a side chat's, a routine's or a fix round's.
    const own = !stopped && !errored && !sink.limited() && agentId === t.agent && !o.part && !t.sideOf && !t.routine;
    // How fast it wrote goes on its record, and the lead's last turn says it on the line under the message box (Thread.speed).
    const pace = sink.pace(live.started);
    this.logUsage(t, agentId, spent, seconds, own ? Math.max(0, seconds - waited / 1000) : undefined, { turn }, pace);
    const fast = agentId === t.agent ? speedOf({ outputTokens: spent.outputTokens, seconds: Math.max(0, seconds - waited / 1000), ...pace }) : undefined;
    // A turn with nothing to time (stopped before a word) leaves the last turn's figure, but never a live one standing.
    const sidekick = agentId === t.agent ? speedNow(live.wrote) : undefined;
    const speed: Thread["speed"] = fast || sidekick ? { tps: Math.round(fast?.tps ?? 0), ...(fast?.whole ? { whole: true as const } : {}), ...(sidekick ? { sidekick } : {}), turn } : t.speed?.live || t.speed?.sidekick?.live ? undefined : t.speed;
    // A side chat starts with a copy of its session's timeline; only its own turns can wait on you.
    const asking = this.asking(threadId, { side: true });
    const limited = sink.limited();
    const mine = store.timeline(threadId).filter((x) => x.turn === turn);
    // Why it failed, on the thread and so in every view of it: the error its tool said, or what the turn threw. One that said
    // nothing gets a line saying what is known, so no session sits in error without a reason. A turn that ended well clears it;
    // a stopped one leaves it as it was (a stall's stop says its own).
    let problem: TurnProblem | undefined | null = null;
    if (errored) {
      const said = mine.findLast((x): x is Extract<Item, { kind: "error" }> => x.kind === "error" && Boolean(x.message.trim()));
      const exited = failure instanceof RunnerExited ? failure : undefined;
      // From the tool's own output, so keys and your home are taken out, as each driver does for what it shows (scrub).
      problem = problemOf(this.hide(scrub(said?.message ?? (failure instanceof Error ? failure.message : failure !== undefined ? String(failure) : ""), this.env)), { ...(exited ? { exitCode: exited.exitCode, stderr: this.hide(scrub(exited.stderr, this.env)) } : {}), ...(said?.why === "overloaded" ? { kind: "rate-limit" as const } : said?.why === "refusal" ? { kind: "model" as const } : exited ? { kind: "runner" as const } : {}) });
      // Only the lead's own turn: it is the session's model that waits for the line, or that another could carry on for. With no
      // internet nothing was refused: a sign-in or a clock that failed then failed for the line, and waits for it too.
      if (agentId === t.agent && !t.sideOf) {
        if (this.net.now && ["network", "timeout", "auth"].includes(problem.kind) && !this.answersHere(threadId)) {
          problem = { ...problem, kind: "network", waits: true };
          // Sent anyway, and it did need the line: the next message waits again.
          if (t.anyway) store.patchThread(threadId, { anyway: undefined });
          this.net.cut(threadId, turn);
        } else if (problem.kind === "auth") {
          const fallback = this.fallbackFor(r.provider, r.model);
          problem = { ...problem, tool: r.provider, ...(fallback ? { fallback } : {}) };
        }
      }
      const code = exited ? (exited.exitCode !== null ? `exit code ${exited.exitCode}` : `signal ${exited.signal ?? "unknown"}`) : "";
      if (!said) store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: `This turn failed (${KIND_WORDS[problem.kind]}): ${problem.message}${code ? ` (${code})` : ""}` });
      else if (exited) store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: `The agent tool ended (${code}).` });
    } else if (!stopped) problem = undefined;
    if (!errored) this.given.delete(threadId);
    // An empty turn: it ended well with 0 tokens written and nothing said or done, as a throttled free model's turns do. Counted
    // in a row on the thread, said on the timeline, so a session that looks healthy doesn't hide it.
    // Anything the turn showed counts: words, steps, asks, and what it put on the timeline (a notice, a pull request, a design, a
    // page, an offer, a review). A /compact or another slash command isn't asked for words, so it's never empty.
    const produced = mine.some((x) => (x.kind === "text" && Boolean(x.text.trim())) || PRODUCED.has(x.kind));
    const command = /^\/\S/.test(text.trim());
    const empty = ran && !command && !stopped && !errored && !limited && !asking && !changed && r.provider !== "demo" && agentId === t.agent && !o.wake && spent.outputTokens === 0 && !produced;
    this.toldReactions(threadId, live, !stopped && !errored && !limited && !empty);
    const emptyTurns = empty ? (t.emptyTurns ?? 0) + 1 : stopped ? t.emptyTurns : undefined;
    if (empty) store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: `The last turn came back empty: 0 tokens${emptyTurns! > 1 ? ` (${emptyTurns} in a row)` : ""}. The model may be throttled.` });
    // It ended well for its tool, yet on a step that tool blocked: said as its last line, and the session asks for you. In a bot's
    // chat or a side chat the line is enough, and a turn that asks you something else, or goes on with what you queued, says that.
    const blocked = stopped || errored || limited || asking ? undefined : sink.blocked();
    if (blocked) store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: /[.!?]$/.test(blocked) ? blocked : `${blocked}.` });
    const needs = blocked && agentId === t.agent && !t.sideOf && t.bot === undefined && t.work === undefined && t.seat === undefined && !o.part && !t.queue?.length ? blocked : undefined;
    // A turn that was stopped says so on its row ("Stopped", Thread.stopped). One you stopped isn't news, since you know, and
    // leaves the mark as it was, so an earlier turn's news you hadn't read stays news; one you didn't stop is news.
    t = store.patchThread(threadId, { status: limited ? "limited" : errored ? "error" : asking ? "waiting" : "done", limit: limited ?? undefined, forkSession: undefined, toReview: this.toReview(threadId), ...(stopped && !notYours ? {} : { unread: true }), stopped: stopped || undefined, blocked: needs, eta: undefined, speed, ...(problem !== null ? { problem } : {}), emptyTurns, ...(agentId === t.agent ? { lastTurn: { inputTokens: spent.inputTokens, outputTokens: spent.outputTokens } } : {}) });
    this.countAgents(threadId);
    // You're looking at a side chat when you ask in it, so it doesn't notify.
    if (!stopped && !t.sideOf) {
      const who = this.resolve(t, agentId).agent.name;
      const kind = errored || limited ? "error" : asking || needs ? "waiting" : "done";
      // Only a turn that answers the person says done. A seat's words show in its group's chat; a bot's chat or work that a bot
      // or Liner Code started (a brief, what came back, an ask, an answer) isn't anything the person waits on, and a group says
      // once when the work of its plan has all ended (bot-groups.ts planEnded).
      const unasked = t.seat !== undefined || ((t.bot !== undefined || t.work !== undefined) && o.from !== undefined);
      // Done is told once the work this message set off has all ended (tellDone), so a check or a fix after it doesn't make it twice.
      // A turn a bot woke for by itself is told by its run (bot-wakes.ts): once when it posts, a failure only when it stops its
      // routine. A question it leaves the person is still said, as any is.
      if (kind === "done" && !unasked) this.finished.set(threadId, this.nameOf(t, t.agent));
      // One the lost internet cut goes on by itself (offline.ts): nothing to be told of.
      else if (kind !== "done" && !problem?.waits && (!o.woke || kind === "waiting")) store.emit({ type: "notify", threadId, kind, title: limited ? `${who} hit its usage limit` : errored ? `${who} ran into a problem` : asking || needs ? `${who} needs you` : `${who} is done`, body: needs ? `${t.title}: ${needs}` : limited?.until ? `${t.title}. It resets ${new Date(limited.until).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}.` : t.title });
    }
    const end: TurnEnd = { turn, status: stopped ? "stopped" : limited ? "limited" : errored ? "error" : asking ? "waiting" : "done", changed };
    // Carrying on by itself, when you said so in Settings and another tool is ready.
    if (limited) {
      const lim = store.timeline(threadId).findLast((x) => x.kind === "limit" && x.turn === turn);
      if (!stopped && store.settings.onLimit === "carry" && lim?.kind === "limit" && lim.fallback && !this.botsBackup?.(t) && !t.guest) void this.carryOn(threadId, lim.fallback).catch(() => {});
      return end;
    }
    const lead = agentId === store.thread(threadId).agent;
    // A goal that isn't met yet takes the next turn itself.
    if (lead && (await this.afterGoal(threadId, turn, stopped || this.halted.has(threadId), errored || asking))) return end;
    // The lead's change goes to the Reviewer before it's yours; so does one a skipped check left
    // unread (Thread.reviewSince), even when this turn changed nothing, or it would wait for a turn that does.
    const unread = Boolean(store.thread(threadId).reviewSince);
    if (o.review === false || end.status !== "done" || !(changed || unread) || !lead) return end;
    // What you wrote while it worked goes next (when the hold ends), and this change is read with the next check.
    if ((store.thread(threadId).queue ?? []).length) {
      const now = store.thread(threadId);
      if (from && !now.reviewSince && this.reviewerFor(now)) store.patchThread(threadId, { reviewSince: from });
      return end;
    }
    await this.review(threadId, turn, 1);
    return end;
  }

  /** Compactions beside the chat, by thread (compact). */
  private compactions = new Map<string, Compaction>();
  /** How long one may take before it is given up (COMPACT_MS), here so a test can shorten it. */
  compactMs = COMPACT_MS;
  /** Whether a thread is being compacted beside its chat now. */
  compacting(threadId: string) {
    return this.compactions.has(threadId);
  }
  /**
    Compacts a thread's conversation beside its chat, for the person's Compact now once the cache expired: what a /compact does, with no
    message, no turn and nothing told of it but one line at its end. The thread is held as for a turn, so all that waits for one
    waits for this too (isRunning), and what is sent meanwhile goes as it ends (drainAside). Answers at once. A second press while it goes does nothing.
  */
  compact(threadId: string, o: { before?: number } = {}): Promise<void> {
    if (this.mirror(threadId)) throw new Error(MIRROR);
    this.here(threadId);
    const t = this.store.thread(threadId);
    const frozen = this.frozenWords(t);
    if (frozen) throw new Error(frozen);
    if (this.draining) throw new Error(this.draining);
    if (this.compactions.has(threadId)) return Promise.resolve();
    if (this.isRunning(threadId) || this.settingUp?.(threadId)) throw new Error("This session is at work. Compact it when it has finished.");
    if (this.offlineFor(threadId)) throw new Error("There is no internet now, so the conversation can't be compacted.");
    const { provider } = this.resolve(t);
    const said = this.store.timeline(threadId).some((x) => x.turn > (t.freshAfter ?? -1) && ((x.kind === "user" && !COMPACT.test(x.text)) || x.kind === "text"));
    if (provider === "demo" || !said) throw new Error("There is nothing to compact yet.");
    const going: Compaction = { abort: new AbortController(), sent: new Set(), ...o };
    this.store.carried(threadId);
    this.compactions.set(threadId, going);
    this.store.setCompacting(threadId, { at: Date.now() });
    return this.hold(threadId, () => this.compactNow(threadId, going), going).catch((e) => console.error("[runtime] compact", e));
  }
  /**
    Whether nothing at all goes on or waits in a session, so that it may be compacted with nobody asking (compact-ahead.ts, whose rules on
    the session itself are aheadFits): no work of its tool's, its helpers' or its team's, nothing planned, asked or held, no limit
    and no cap met. Its tool is asked last, for what only it knows of (a command or an agent in the background, a wake it set).
  */
  async freeToCompact(threadId: string): Promise<boolean> {
    const free = () => {
      const t = this.store.threads.find((x) => x.id === threadId);
      if (!t || this.quitting || this.draining || this.mirror(threadId) || this.away(threadId) || this.frozenWords(t) || this.offlineFor(threadId)) return false;
      if (this.isRunning(threadId) || this.settingUp?.(threadId) || this.wakes.has(threadId) || this.briefs.has(threadId) || this.briefLine.has(threadId) || this.subagents.get(threadId)?.size || this.prTests.has(threadId)) return false;
      if (this.asking(threadId) || this.pastCap(t) || this.swarm.bringing(threadId) || this.swarm.comesIn(threadId)) return false;
      const r = this.resolve(t);
      const ref = `${r.provider}:${r.model}`;
      return (this.limitedTill(limitKey(ref)) ?? 0) <= Date.now() && aheadFits(t, this.store.timeline(threadId), ref);
    };
    if (!free()) return false;
    const open = [...this.live].filter(([key]) => key.startsWith(`${threadId}:`));
    const settled = await Promise.all(open.map(([, l]) => this.inTime(Promise.resolve(l.session.settled?.() ?? false))));
    return settled.every(Boolean) && free();
  }
  /** Ends a compaction beside the chat and nothing else: what was sent meanwhile only waited for it, so it goes. False when none runs. */
  stopCompact(threadId: string) {
    const going = this.compactions.get(threadId);
    going?.abort.abort();
    return Boolean(going);
  }
  private async compactNow(threadId: string, going: Compaction): Promise<void> {
    const store = this.store;
    const { signal } = going.abort;
    const started = Date.now();
    const t = store.thread(threadId);
    const agentId = t.agent;
    const r = this.resolve(t, agentId);
    const spent = emptyUsage();
    const by = going.before === undefined ? "person" : "auto";
    let ended: CompactNote | undefined;
    let words = "";
    /**
      The next message opens a session that is told the conversation as a note, so nothing long is read again and how full the old one
      was no longer holds: this one's tool has no /compact of its own or lost it ("own"), or what opened knows nothing yet ("fresh").
    */
    let gone: "own" | "fresh" | undefined;
    // What it used is the session's, and no turn of anyone's (UsageRecord.late). A count that comes once it has ended goes on a line of its own.
    let logged = false;
    const log = (u: Usage) => void ((u.inputTokens || u.outputTokens || u.cacheReadTokens || u.costUsd) && store.logUsage({ at: Date.now(), threadId, projectId: t.projectId, agent: agentId, provider: r.provider, model: r.model, inputTokens: u.inputTokens, outputTokens: u.outputTokens, cacheReadTokens: u.cacheReadTokens, costUsd: u.costUsd, seconds: logged ? 0 : (Date.now() - started) / 1000, late: true }));
    const limit = setTimeout(() => ((going.late = true), going.abort.abort()), this.compactMs);
    let ear: ReturnType<typeof compactEar> | undefined;
    // One nobody pressed is over with the cache, unless its answer is on its way by then: a tool asks again by itself for minutes after a
    // failed request or a dropped line, and would read it all anew at full price. Claude Code says nothing of either while it
    // compacts (2.1.358), nor of its answer before the end, so there one that isn't done in time is ended. The message box offers it.
    const over = going.before === undefined ? undefined : setTimeout(() => void (ear?.answered() || going.abort.abort()), Math.max(0, going.before - Date.now()));
    try {
      await this.worktreeBack?.(threadId).catch(() => {});
      const cwd = this.folderOf(threadId);
      if (!existsSync(cwd)) throw new Error(`This session's folder isn't there any more: ${cwd}`);
      const { session, fresh } = await this.openForTurn(store.thread(threadId), agentId, cwd);
      going.session = session;
      // One that knows nothing has nothing to read again: it is told the conversation with the next message, as a tool with no /compact of its own is.
      const itself = !fresh && !signal.aborted && (await this.compactsItself(session, r.provider, signal));
      // Its tool took so long to open that the cache went meanwhile: only the person pays for reading it all again, when they say so.
      if (going.before !== undefined && Date.now() >= going.before) going.abort.abort();
      if (signal.aborted) {
        // It heard nothing: kept, the next message would find it live and not tell it the conversation.
        if (fresh) this.drop(liveKeyOf(threadId, agentId));
      } else if (itself) {
        ear = compactEar(
          {
            usage: (u, total) => {
              if (!store.threads.some((x) => x.id === threadId)) return;
              const seen = (total && this.totals.get(session)) || {};
              if (total) this.totals.set(session, { ...seen, ...u });
              const was = { ...spent };
              this.addUsage(threadId, u, total, seen, spent, { context: !logged });
              if (logged) log({ ...spent, inputTokens: spent.inputTokens - was.inputTokens, outputTokens: spent.outputTokens - was.outputTokens, cacheReadTokens: spent.cacheReadTokens - was.cacheReadTokens, costUsd: spent.costUsd - was.costUsd });
            },
            session: (id) => void (store.threads.some((x) => x.id === threadId) && this.sessionNamed(threadId, agentId, id)),
            window: (w) => store.onWindow?.(r.provider, w),
            limited: (until) => void this.limitedUntil.set(limitKey(`${r.provider}:${r.model}`), until ?? Date.now() + LIMIT_UNKNOWN_MS),
            retries: () => void (going.before !== undefined && going.abort.abort()),
          },
          ["claude", "codex", "opencode"].includes(familyOf(this.runsOn(r.provider, t, savedSession(t, agentId)))),
          by,
        );
        await this.untilStopped(threadId, t.turns, session, session.turn("/compact", ear.sink, signal, undefined, {}), signal, false);
        ended = ear.end();
      } else gone = fresh ? "fresh" : "own";
    } catch (e) {
      // The session it was to compact is gone from its tool: there is nothing left of it to read again either.
      if (e instanceof ResumeFailed) gone = "own";
      else if (!signal.aborted) {
        const why = reason(e instanceof Error ? e.message : String(e));
        ended = { state: "failed", by, ...(why ? { why } : {}) };
        // A session that broke is opened fresh next time. No longer the compaction's own, whose end this is.
        going.session = undefined;
        this.drop(liveKeyOf(threadId, agentId));
      }
    } finally {
      clearTimeout(limit);
      clearTimeout(over);
      this.compactions.delete(threadId);
      const here = store.threads.some((x) => x.id === threadId);
      // Stopped, or cut by the quit, nothing is said of it: the message box offers it again. Unless it was done all the same.
      const cut = signal.aborted && ended?.state !== "done";
      if (cut) ended = going.late ? { state: "failed", by, why: `it took longer than ${spanOf(this.compactMs)}` } : undefined;
      else if (gone && here) {
        // One moved here from another tool keeps the session it came from, so its next message says the switch.
        if (gone === "own") this.forgetSession(threadId, agentId);
        else this.drop(liveKeyOf(threadId, agentId));
        [ended, words] = [{ state: "done", by }, this.compactedHere(r.provider)];
      }
      try {
        log(spent);
        logged = true;
        if (ended?.why) ended = { ...ended, why: this.hide(scrub(ended.why, this.env)) };
        if (here && ended && !this.quitting) store.putItem(threadId, { kind: "notice", id: uid("it"), turn: store.thread(threadId).turns, at: Date.now(), text: words || compactWords(ended), compact: ended });
      } finally {
        // However that went (a full disk), it isn't compacting any more.
        if (here) store.setCompacting(threadId, undefined, ended?.state === "done" ? { cacheUntil: undefined, ...(gone ? { usage: { ...store.thread(threadId).usage, contextTokens: undefined } } : {}) } : {});
      }
    }
  }
  /** Whether a session's tool has a /compact of its own: asked of the session where it can say, else as its look says. */
  private async compactsItself(session: ProviderSession, provider: ProviderId, signal: AbortSignal) {
    return session.canCompact ? await session.canCompact(signal) : (this.providerInfo.find((p) => p.id === provider)?.supports.compact ?? familyOf(provider) === "claude");
  }
  /** Said without claiming the tool has no /compact of its own: an ACP agent says it has one only once its session is up. */
  private compactedHere(provider: ProviderId) {
    return `Compacted in Liner Code: your next message starts a fresh ${this.providerInfo.find((p) => p.id === provider)?.label ?? provider} session with a summary of the conversation so far.`;
  }
  /** Lets an agent's session in a thread go for good: its next turn opens a fresh one, told the conversation so far (handoff). */
  private forgetSession(threadId: string, agentId: string) {
    this.drop(liveKeyOf(threadId, agentId));
    const cur = this.store.thread(threadId);
    if (agentId === cur.agent) this.store.patchThread(threadId, { providerSession: undefined, forkSession: undefined });
    else if (cur.sessions?.[agentId]) {
      const nextSessions = { ...cur.sessions };
      delete nextSessions[agentId];
      this.store.patchThread(threadId, { sessions: Object.keys(nextSessions).length ? nextSessions : undefined });
    }
  }
  /** The tool's own id for an agent's session in a thread, kept so its next turn resumes it. */
  private sessionNamed(threadId: string, agentId: string, id: string) {
    const t = this.store.thread(threadId);
    const ref = `${this.resolve(t, agentId).provider}:${id}`;
    if (savedSession(t, agentId) === ref) return;
    if (agentId === t.agent) this.store.patchThread(threadId, { providerSession: ref });
    else this.store.patchThread(threadId, { sessions: { ...t.sessions, [agentId]: ref } });
  }

  /**
    The Reviewer: another maker's model reads the lead's change against fixed criteria. A blocking
    finding goes back to the lead to fix, up to ROUNDS times (or your own number); after that it's
    yours. Round 1 reads from where the unread change starts (`since`, else Thread.reviewSince when a
    check was skipped, else the turn's own snapshot); a fix round reads the fix.
  */
  review(threadId: string, turn: number, round: number, since?: string): Promise<void> {
    if (this.mirror(threadId) || this.away(threadId)) return Promise.resolve();
    this.store.carried(threadId);
    return this.hold(threadId, () => (this.halted.has(threadId) || this.quitting || this.away(threadId) ? Promise.resolve() : this.reviewNow(threadId, turn, round, since)));
  }
  private async reviewNow(threadId: string, turn: number, round: number, since?: string): Promise<void> {
    const store = this.store;
    const t = store.thread(threadId);
    const ref = this.reviewerFor(t);
    if (!ref) return;
    const change = await this.changeOf(threadId, turn, { since: round === 1 ? (since ?? t.reviewSince) : since, small: round === 1 && !store.settings.reviewSmall });
    if (!change) return;
    // Stopped while the diff was read: no turn was there for Stop to abort, so the read doesn't start.
    if (this.halted.has(threadId)) return;
    // What a skipped check left unread is read now, or let through as small: either way it's had its check.
    const settled = () => void (round === 1 && store.thread(threadId).reviewSince && store.patchThread(threadId, { reviewSince: undefined }));
    // A few lines, or only docs, go through without a word (the change itself is on the timeline).
    if (change.small) return settled();
    const read = await this.read(threadId, { ref, turn: change.turn, round, prompt: reviewPrompt(this.askOf(threadId), change.diff, round) });
    // A Reviewer that never answered didn't read it: the change stays unread from where it starts, so the next check
    // reads it (as one a queued message went ahead of), rather than it counting as read.
    if (read === "late") return void store.patchThread(threadId, { reviewSince: store.thread(threadId).reviewSince ?? change.from });
    settled();
    if (!read) return;
    const blocking = read.findings.filter((f) => f.severity === "blocking");
    // A fail with nothing marked blocking counts what it did say.
    const count = blocking.length || read.findings.length;
    const n = count ? `${count} ${count === 1 ? "finding" : "findings"}` : "Problems";
    if (read.status === "passed") {
      store.patchThread(threadId, { status: "done", verdict: { state: "verified", note: read.summary, round } });
      return;
    }
    const rounds = Math.min(3, Math.max(1, store.settings.reviewRounds ?? ROUNDS));
    if (round >= rounds) {
      const note = `${n} still blocking after ${rounds === 1 ? "one round" : `${rounds} rounds`}`;
      // Yours to decide, not a question the agent asked: held marks the difference (Thread.held).
      const now = store.patchThread(threadId, { status: "waiting", held: "review", verdict: { state: "blocked", note, round } });
      store.emit({ type: "notify", threadId, kind: "waiting", title: "The Reviewer needs you", body: `${now.title}: ${note}` });
      return;
    }
    // Its findings go back to the lead to fix now: heard.
    store.patchThread(threadId, { verdict: { state: "blocked", note: read.summary, round } });
    store.putItem(threadId, { ...read, heard: true });
    const fix = await this.turn(threadId, fixPrompt(reviewerLabel(ref), read.findings, read.summary), t.agent, { show: false, review: false, part: "fix", why: `${this.labelOf(ref)} found ${n.toLowerCase()} to fix.` });
    if (fix?.status !== "done") return;
    // A fix that changed no file leaves the very diff that was blocked: reading it again costs a full read to
    // say the same. It's yours now, as after the last round.
    if (!fix.changed) {
      const note = `${n} still blocking: the fix changed nothing`;
      // Yours to decide, not a question the agent asked: held marks the difference (Thread.held).
      const now = store.patchThread(threadId, { status: "waiting", held: "review", verdict: { state: "blocked", note, round } });
      store.emit({ type: "notify", threadId, kind: "waiting", title: "The Reviewer needs you", body: `${now.title}: ${note}` });
      return;
    }
    await this.review(threadId, fix.turn, round + 1);
  }

  /**
    A turn's change, for a reader: the last checkpoint up to `turn` that wasn't undone, as a diff cut
    to size, from `since` when the unread change starts earlier. With `small`, a change of a few
    lines or only docs says so instead (smallChange). Null when there's no change to read.
  */
  private async changeOf(threadId: string, turn: number, o: { since?: string; small?: boolean } = {}): Promise<{ turn: number; diff: string; from: string; small?: boolean } | null> {
    const store = this.store;
    const t = store.thread(threadId);
    const cp = store.timeline(threadId).findLast((x) => x.kind === "checkpoint" && x.turn <= turn && !x.reverted);
    if (cp?.kind !== "checkpoint" || !cp.from || !cp.to) return null;
    const cwd = t.worktree?.path ?? store.project(t.projectId).path;
    const from = o.since ?? cp.from;
    if (o.small && smallChange((await run("git", ["diff", "--relative", "--numstat", from, cp.to], { cwd, timeout: 60000 })).stdout)) return { turn: cp.turn, diff: "", from, small: true };
    const diff = (await run("git", ["diff", "--relative", ...PATCH, "-U3", from, cp.to], { cwd, timeout: 60000 })).stdout;
    return { turn: cp.turn, diff: cut(diff), from };
  }

  /**
    One read by a reader, in the turn's place: its review item and the "checking" verdict while it
    reads, a pseudo-turn Stop can abort, the read (quiet) and its verdict (parseFindings). A read
    that's stopped, fails or gives no verdict ends as an error on its item and leaves the session
    done with no verdict; null then, or "late" when the Reviewer didn't answer within its time (reviewMs).
    Otherwise the item as it ended, passed or blocked.
  */
  private async read(threadId: string, o: { ref: string; turn: number; round: number; prompt: string }): Promise<Extract<Item, { kind: "review" }> | "late" | null> {
    const store = this.store;
    const t = store.thread(threadId);
    const cwd = t.worktree?.path ?? store.project(t.projectId).path;
    const started = Date.now();
    const base: Extract<Item, { kind: "review" }> = { kind: "review", id: uid("it"), turn: o.turn, at: started, reviewer: o.ref, round: o.round, status: "running", findings: [] };
    store.putItem(threadId, base);
    store.patchThread(threadId, { status: "running", held: undefined, verdict: { state: "checking", round: o.round } });
    const abort = new AbortController();
    this.turns.set(threadId, { abort, started, turn: store.thread(threadId).turns });
    // What it is doing meanwhile, in the words the session's bar has for it (Session.tsx), rather than a bare "Working".
    store.setDoing(threadId, { text: REVIEWING });
    let found: ReturnType<typeof parseFindings> = null;
    let failed = "";
    let late = false;
    try {
      found = parseFindings(await this.quiet(threadId, o.ref, cwd, o.prompt, abort.signal, "reviewer", this.reviewMs));
      if (!found) failed = "The Reviewer didn't give a verdict.";
    } catch (e) {
      late = e instanceof QuietTimeout;
      failed = late ? `The Reviewer didn't answer in ${spanOf(this.reviewMs)}, so this change wasn't read.` : e instanceof Error ? e.message : String(e);
    } finally {
      this.turns.delete(threadId);
      // The read is over, whatever comes next (a fix round says its own).
      this.doneDoing(threadId);
    }
    const seconds = (Date.now() - started) / 1000;
    // Stopped, even with a verdict in hand: no fix round follows it, so nothing may be left at "running".
    if (!found || abort.signal.aborted) {
      store.putItem(threadId, { ...base, status: "error", summary: abort.signal.aborted ? "You stopped the review." : failed, seconds });
      store.patchThread(threadId, { status: "done", verdict: undefined });
      return late && !abort.signal.aborted ? "late" : null;
    }
    const passed = found.verdict === "pass" && !found.findings.some((f) => f.severity === "blocking");
    return store.putItem(threadId, { ...base, status: passed ? "passed" : "blocked", findings: found.findings, summary: found.summary, seconds }) as Extract<Item, { kind: "review" }>;
  }

  /**
    Reviewer decides, for one step: the Reviewer's quickest model reads it with the ask and says
    ALLOW or ASK. Null when there's no Reviewer, or it gave no call within 40 seconds; you decide then.
  */
  private async stepCall(threadId: string, req: { title: string; fields: { label: string; value: string }[]; risk: Risk }, signal: AbortSignal, at?: string) {
    const t = this.store.thread(threadId);
    const reviewer = this.reviewerFor(t, true);
    if (!reviewer) return null;
    const model = quickOf(reviewer, this.providerInfo);
    const ask = this.store.timeline(threadId).findLast((x) => x.kind === "user");
    const cwd = at ?? t.worktree?.path ?? this.store.project(t.projectId).path;
    const out = await this.quiet(threadId, model, cwd, stepPrompt(ask?.kind === "user" ? ask.text : "", req, cwd), AbortSignal.any([signal, AbortSignal.timeout(40_000)]), "reviewer").catch(() => "");
    const call = parseStep(out);
    return call && { ...call, model };
  }

  /**
    Who reads a turn's change: your pick, else the best reader of another maker than those who wrote
    it, the lead and a pair's sidekick (reviewerOf), never one of them; nobody when the Reviewer is off
    for the session (reviewOn). `always`: the Reviewer deciding single steps (Reviewer decides access),
    which needs one even then.
  */
  reviewerFor(t: Thread, always = false): string | null {
    if (!always && !reviewOn(t, this.store.settings)) return null;
    const r = this.resolve(t);
    return reviewerOf([`${r.provider}:${r.model}`, ...(isPair(t) ? [t.sidekick!] : [])], this.providerInfo, this.store.settings.picks);
  }

  /** Who an id is, as you'd say it: one of your agents by name, a model by its label ("GPT-6-Luna"). */
  nameOf(t: Thread, id: string) {
    const bot = t.bot !== undefined && id === t.agent ? this.botOf(t) : undefined;
    if (bot) return bot.name;
    if (!id.startsWith("@") && this.store.agents.some((a) => a.id === id)) return this.store.agent(id).name;
    const r = this.resolve(t, id);
    return this.labelOf(`${r.provider}:${r.model}`);
  }

  /**
    What changed in a session's folder since its last turn (edits.ts), told apart from what Liner did: a Keep from Compare in
    this checkout, another session's turns in the same folder.
  */
  private editsOf(threadId: string, cwd: string, turn: number, now: string, signal?: AbortSignal) {
    const store = this.store;
    const t = store.thread(threadId);
    const cwdOf = (x: Thread) => x.worktree?.path ?? store.projects.find((p) => p.id === x.projectId)?.path;
    const keeps = t.worktree ? [] : store.threads.filter((x) => x.projectId === t.projectId && x.compare && x.id !== threadId).map((x) => `refs/liner/${x.id}/keep`);
    // The other sessions in the folder, read only once something changed (edits.ts reads `beside` past its "nothing changed"
    // return, hence the getter) and only their checkpoints and turns, with nothing kept in memory (Store.peek): every message
    // once parsed each one's whole log and held it there. A turn a log still says is running, in a session that isn't, was
    // left so by an engine that stopped, as the timeline settles it, else it would claim what changed since its old snapshot.
    // Only those that did something since this session's last turn began (a turn's end and an undo both move updatedAt): the rest
    // changed nothing asked about here, and a project may hold hundreds, each log read whole with every other session waiting.
    const since = store.timeline(threadId).findLast((x) => x.kind === "turn" && x.turn < turn)?.at ?? 0;
    const others = () => store.threads.filter((x) => x.id !== threadId && !x.sideOf && cwdOf(x) === cwd && (this.isRunning(x.id) || x.updatedAt >= since)).map((x): Beside => ({ id: x.id, title: x.title, items: this.isRunning(x.id) ? store.peek(x.id, ["checkpoint", "turn"]) : store.peek(x.id, ["checkpoint", "turn"]).map((it) => (it.kind === "turn" && it.status === "running" ? { ...it, status: "stopped" as const } : it)) }));
    return editsSince(cwd, threadId, turn, store.timeline(threadId).filter((x) => x.turn < turn), now, {
      keeps,
      signal,
      get beside() {
        return others();
      },
    });
  }

  /**
    What the prompt check reads of a session (precheck.ts): how long it is, what it's been about, its model against its tool's
    top and fast ones as the picker's Best and Fast name them (castOf, on that tool alone), and whether it thinks at the most.
    Null where the check never runs: a side chat, a routine's run, Workshop, a design's session, or one that waits on you.
  */
  private factsOf(t: Thread, text: string): DraftFacts | null {
    if (t.sideOf || t.routine || t.bot !== undefined || t.mode === "creator" || t.design || this.store.projects.find((p) => p.id === t.projectId)?.kind === "design") return null;
    if (t.status === "waiting" || this.asking(t.id)) return null;
    const r = this.resolve(t);
    const ref = `${r.provider}:${r.model}`;
    const cast = castOf(this.providerInfo.filter((p) => p.id === r.provider), { picks: this.store.settings.picks, every: this.providerInfo });
    const efforts = this.providerInfo.find((p) => p.id === r.provider)?.models.find((m) => m.id === r.model)?.efforts ?? [];
    const items = this.store.timeline(t.id);
    const yours = items.filter((x): x is Extract<Item, { kind: "user" }> => x.kind === "user").slice(-3).map((x) => x.shown?.text || x.text);
    const u = t.usage;
    return {
      text,
      first: t.turns === 0 && !items.some((x) => x.kind === "user"),
      turns: t.turns,
      context: u?.contextTokens && u.contextWindow ? u.contextTokens / u.contextWindow : undefined,
      recent: [t.title, ...yours].filter((x) => x && x !== "New session" && x !== "New thread"),
      model: ref,
      ...(cast && cast.lead !== cast.sidekick ? { top: cast.lead, fast: cast.sidekick, fastLabel: this.labelOf(cast.sidekick) } : {}),
      highest: efforts.length > 1 && efforts[efforts.length - 1].id === r.effort,
      pair: isPair(t),
    };
  }

  /** The prompt check's rules that run as you type (precheck.ts draftCheck), on a session's draft. No model is asked. */
  precheckDraft(threadId: string, text: string): Precheck | null {
    if (this.store.settings.precheck === false || this.isRunning(threadId) || this.mirror(threadId)) return null;
    const f = this.factsOf(this.store.thread(threadId), text);
    return f ? draftCheck(f) : null;
  }

  /**
    The prompt check on Send (precheck.ts sendCheck): a new subject in a long session is put to its tool's quick model
    (quickOf: Haiku for Claude Code, a mini or flash for the others), one yes or no, given SEND_LIMIT_MS. Its use is logged as
    the prompt check's with no session, so it never counts toward the session's cap. Nothing is asked with the model rule off
    (the default: it starts the tool for one question, and an answer too late may still be billed), with no quick model ready
    in the session's tool, while a turn runs (the message only queues), or where the check never runs.
  */
  async precheckSend(threadId: string, text: string): Promise<Precheck | null> {
    const s = this.store.settings;
    if (s.precheck === false || this.isRunning(threadId) || this.mirror(threadId)) return null;
    const t = this.store.thread(threadId);
    const f = this.factsOf(t, text);
    if (!f) return null;
    const cwd = t.worktree?.path ?? this.store.project(t.projectId).path;
    const own = this.resolve(t);
    const ref = quickOf(`${own.provider}:${own.model}`, this.providerInfo);
    const ready = this.providerInfo.some((p) => p.id === own.provider && p.available);
    // The Demo answers as a script would, so it's never asked; a tool whose quickest is the session's own model has none.
    const useModel = s.precheckModel === true && ready && ref !== `${own.provider}:${own.model}` && own.provider !== "demo" && existsSync(cwd);
    return sendCheck(f, (prompt, signal) => this.quiet(threadId, ref, cwd, prompt, signal, "precheck", SEND_LIMIT_MS, true), { useModel });
  }

  /**
    The model that writes the small things (commit messages, pull request text): Claude Code's
    quickest model when it's ready, else the session's own.
  */
  writerFor(t: Thread) {
    const claude = this.providerInfo.find((p) => p.id === "claude" && p.available);
    const quick = claude?.models.find((m) => /haiku/i.test(m.id) && !m.legacy);
    if (quick) return `claude:${quick.id}`;
    const r = this.resolve(t);
    return `${r.provider}:${r.model}`;
  }

  /**
    A one-off read by another model, outside the session's own conversation; its usage is logged under `as`. `apart`: none of
    it is the session's (the prompt check's question): it's logged with no session and never counts toward a spending cap.
  */
  async quiet(threadId: string, ref: string, cwd: string, prompt: string, signal: AbortSignal, as = "reviewer", limitMs = READ_MS, apart = false): Promise<string> {
    const { provider, model } = splitModel(ref);
    // A model whose tool is gone (an account or an endpoint you removed) doesn't quietly become the Demo.
    const p = providers[provider];
    if (!p) throw new Error(this.missing?.(provider) ?? toolGone(this.labelOf(ref), "Pick another Reviewer in Settings, or another model for this session."));
    // A read for a Liner Security session (a scan's second look) is held as the scan is: off the web, no agents of its own.
    const held = this.store.threads.find((x) => x.id === threadId);
    const scan = as === "design-icons" || (held ? readsOnlyTag(held) : false);
    const session = p.open({ home: this.store.home, cwd, model, effort: this.effortFor(provider, model, "medium"), access: "read", soul: "", guard: true, ephemeral: true, env: this.envFor(provider), hide: this.hide, ...(scan ? { scan: true } : {}) });
    this.keysGiven(provider, held);
    let text = "";
    // Its own tokens and cost, apart from the thread's, so reads side by side don't count each other's.
    const own = emptyUsage();
    // A read in place of a turn (a review) is the tool at work: the watchdog hears it, not the lead's silence.
    const heard = () => {
      const live = this.turns.get(threadId);
      if (live) Object.assign(live, { heard: Date.now(), quiet: false });
    };
    const sink: TurnSink = {
      text: (d) => void ((text += d), heard()),
      reasoning: heard,
      tool: heard,
      heard,
      plan: () => {},
      approve: async () => ({ allow: false, level: true, reason: "Reviewers only read." }),
      ask: async () => null,
      propose: async () => ({ approve: false }),
      // Its own totals so far are what it has reported, so they are both what's seen and what's spent.
      usage: (u, total) => this.addUsage(threadId, u, total, own, own, { apart }),
      session: () => {},
      notice: () => {},
      error: (m) => void (text += `\n${m}`),
      limited: (m) => void (text += `\n${m}`),
    };
    const started = Date.now();
    // A model that never answers can't hold a read for good: at the limit it's given up, as Stop gives it up, even when
    // its tool doesn't hear the abort (closing the session below ends what's left of it).
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), limitMs);
    const both = AbortSignal.any([signal, late.signal]);
    const gaveUp = new Promise<never>((_, no) => (both.aborted ? no(new Error("stopped")) : both.addEventListener("abort", () => no(new Error("stopped")), { once: true })));
    gaveUp.catch(() => {});
    try {
      const turn = session.turn(prompt, sink, both);
      turn.catch(() => {});
      await Promise.race([turn, gaveUp]);
    } catch (e) {
      if (late.signal.aborted && !signal.aborted) throw new QuietTimeout(limitMs);
      throw e;
    } finally {
      clearTimeout(timer);
      session.close();
      // The session may have been deleted while it read: its answer and what it spent are still worth keeping.
      const t = this.store.threads.find((x) => x.id === threadId);
      this.store.logUsage({ at: Date.now(), threadId: apart ? "" : threadId, projectId: apart ? "" : (t?.projectId ?? ""), agent: as, provider, model, inputTokens: own.inputTokens, outputTokens: own.outputTokens, cacheReadTokens: own.cacheReadTokens, costUsd: own.costUsd, seconds: (Date.now() - started) / 1000 });
    }
    return this.vault?.hide(text) ?? text;
  }

  /**
    Just a model, for an app (access.ai): its prompt in, text out, with no tools, files or agent.
    An endpoint's model is asked straight over HTTP; Claude Code's with everything of its own off,
    in an empty folder. Any other can't be asked this way (plainWay), and says so. Its use is
    logged under the app (`as`, "addon:<id>"), with no session.
  */
  async plain(ref: string, o: { prompt: string; system?: string; signal: AbortSignal; onText?: (t: string) => void; as: string }): Promise<string> {
    const { provider, model } = splitModel(ref);
    const way = plainWay(provider, this.store.settings);
    const name = this.labelOf(ref);
    if (!way || !providers[provider]) throw new Error(`${name} can't answer an app: it runs through a tool that brings tools of its own. Pick a Claude Code model or one of your API endpoints'.`);
    const ready = this.providerInfo.find((p) => p.id === provider);
    if (ready && !ready.available) throw new Error(`${name} isn't ready on this Mac right now. Pick another model.`);
    const system = [PLAIN_SOUL, o.system?.trim()].filter(Boolean).join("\n\n");
    const started = Date.now();
    const own = emptyUsage();
    const log = () => this.store.logUsage({ at: Date.now(), threadId: "", projectId: "", agent: o.as, provider, model, inputTokens: own.inputTokens, outputTokens: own.outputTokens, cacheReadTokens: own.cacheReadTokens, costUsd: own.costUsd, seconds: (Date.now() - started) / 1000 });
    if (way.kind === "http") {
      try {
        this.vault?.keyUses.given(endpointKey(way.endpoint.id));
        const r = await askEndpoint(way.endpoint, this.keys.get(endpointKey(way.endpoint.id)), model, { system, prompt: o.prompt, signal: o.signal, onText: o.onText });
        own.inputTokens = r.inputTokens;
        own.outputTokens = r.outputTokens;
        return r.text;
      } finally {
        log();
      }
    }
    // An empty folder of its own: nothing to read even if a tool turned up.
    const cwd = join(this.store.home, "addons", ".ask");
    mkdirSync(cwd, { recursive: true });
    const session = providers[provider].open({ home: this.store.home, cwd, model, effort: this.effortFor(provider, model, "low"), access: "read", soul: system, guard: true, ephemeral: true, plain: true, env: this.envFor(provider) });
    this.keysGiven(provider);
    let text = "";
    let failed = "";
    const sink: TurnSink = {
      text: (d) => {
        text += d;
        o.onText?.(d);
      },
      reasoning: () => {},
      tool: () => {},
      plan: () => {},
      approve: async () => ({ allow: false, level: true, reason: "You have no tools here: answer from what you were given." }),
      ask: async () => null,
      propose: async () => ({ approve: false }),
      usage: (u, total) => {
        for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "costUsd"] as const) if (u[k] !== undefined) own[k] = total ? (u[k] as number) : own[k] + (u[k] as number);
      },
      session: () => {},
      notice: () => {},
      error: (m) => void (failed = m),
      limited: (m) => void (failed = m),
    };
    try {
      // A prompt that starts with "/" would run one of Claude Code's commands (/context answers
      // with what it knows of this Mac): it stays just words.
      await session.turn(asWords(o.prompt), sink, o.signal);
    } finally {
      session.close();
      log();
    }
    if (o.signal.aborted) throw new Error("Stopped.");
    if (!text.trim() && failed) throw new Error(failed);
    return text;
  }

  /**
    Only a model, for words a stranger wrote (telegram/draft.ts): `system` is all it is told, and it is given no tool, no file, nothing
    of the person's settings, instructions, skills, memory or servers, and no other conversation. An endpoint's model is asked over
    HTTP, and Claude Code's with everything of its own off, as an app's are (plain). Codex and OpenCode open as a chat that only talks
    with what is left of theirs taken out as well (OpenOptions.bare), and refuse where they can't be held to it. The folder is an empty
    one named for nobody, as Claude Code and OpenCode say where they run. No session of it is kept, by the tool or here (OpenCode's is
    deleted once it answered; its database lets go of the bytes in its own time). A plan or a quota used up is noted
    as a turn's is, so the bot's backup takes over (bot-backup.ts); a service that is only busy is held against nobody. Throws ApartFailed, or the signal's own reason when it was stopped.
  */
  async apart(ref: string, o: { system: string; prompt: string; signal: AbortSignal; as: string; limitMs?: number }): Promise<{ text: string; tokens: number }> {
    o.signal.throwIfAborted();
    const { provider, model } = splitModel(ref);
    const name = this.labelOf(ref);
    const p = providers[provider];
    const way = plainWay(provider, this.store.settings);
    const family = familyOf(provider);
    if (!p || (!way && family !== "codex" && family !== "opencode")) throw new ApartFailed(`${name} can't write to customers: it can't be kept from tools of its own. Pick another model for this bot.`);
    const ready = this.providerInfo.find((x) => x.id === provider);
    if (ready && !ready.available) throw new ApartFailed(`${name} isn't ready on this computer right now.`);
    const hide = (s: string) => this.vault?.hide(s) ?? s;
    const system = hide(o.system);
    const prompt = hide(o.prompt);
    const own = emptyUsage();
    const started = Date.now();
    const used = () => wakeTokens(own);
    const limited = (message: string, until?: number) => {
      if (!usedUp(message, until)) return new ApartFailed(`${name} is busy right now, so nothing was written. Write it again in a moment.`, { busy: true, tokens: used() });
      this.limitedUntil.set(limitKey(ref), until ?? Date.now() + LIMIT_UNKNOWN_MS);
      return new ApartFailed(message, { limit: true, tokens: used() });
    };
    const late = AbortSignal.timeout(o.limitMs ?? APART_MS);
    const both = AbortSignal.any([o.signal, late]);
    const stopped = () => {
      o.signal.throwIfAborted();
      if (late.aborted) throw new ApartFailed(new QuietTimeout(o.limitMs ?? APART_MS).message, { tokens: used() });
    };
    // Never waited on past the stop or the limit, even where a tool doesn't hear them.
    const gaveUp = new Promise<never>((_, no) => (both.aborted ? no(both.reason) : both.addEventListener("abort", () => no(both.reason), { once: true })));
    gaveUp.catch(() => {});
    let text = "";
    try {
      if (way?.kind === "http") {
        const ask = () => {
          this.vault?.keyUses.given(endpointKey(way.endpoint.id));
          return askEndpoint(way.endpoint, this.keys.get(endpointKey(way.endpoint.id)), model, { system, prompt, signal: both });
        };
        const r = await ask().catch(async (e) => {
          // Too many at once is over in a moment, as often as not: asked once more before it counts as out.
          if (!(e instanceof PlainRefused) || e.status !== 429 || both.aborted || (e.wait ?? 0) > APART_WAIT_MAX) throw e;
          await Promise.race([new Promise((ok) => setTimeout(ok, e.wait ?? APART_WAIT)), gaveUp]);
          return ask();
        });
        own.inputTokens = r.inputTokens;
        own.outputTokens = r.outputTokens;
        text = r.text;
      } else {
        const cwd = mkdtempSync(join(tmpdir(), "liner-apart-"));
        const session = p.open({ home: this.store.home, cwd, model, effort: this.effortFor(provider, model, "low"), access: "read", soul: system, guard: true, ephemeral: true, env: { ...this.envFor(provider), ...APART_ENV }, hide: this.hide, ...(way ? { plain: true } : { chat: true, bare: true }) });
        this.keysGiven(provider);
        let failed = "";
        let out: { message: string; until?: number } | undefined;
        const sink: TurnSink = {
          text: (d) => void (text += d),
          withdraw: () => void (text = ""),
          reasoning: () => {},
          // A step at all means it has a tool after all: what it says then isn't used.
          tool: (t) => void (failed ||= `${name} reached for a tool (${t.tool}) while it wrote to a customer, so what it wrote wasn't used.`),
          plan: () => {},
          approve: async (r) => ((failed ||= `${name} reached for a tool (${r.tool}) while it wrote to a customer, so what it wrote wasn't used.`), { allow: false, level: true, reason: "You have no tools here: answer from what you were given." }),
          ask: async () => null,
          propose: async () => ({ approve: false }),
          usage: (u, total) => {
            for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "costUsd"] as const) if (u[k] !== undefined) own[k] = total ? (u[k] as number) : own[k] + (u[k] as number);
          },
          session: () => {},
          notice: () => {},
          error: (m) => void (failed ||= m),
          limited: (message, until) => void (out ??= { message, until }),
        };
        try {
          const turn = session.turn(inertWords(prompt), sink, both);
          turn.catch(() => {});
          await Promise.race([turn, gaveUp]);
        } finally {
          await Promise.race([Promise.resolve(session.close()).catch(() => {}), new Promise((ok) => setTimeout(ok, 3000).unref())]);
          rmSync(cwd, { recursive: true, force: true });
        }
        if (out) throw limited(out.message, out.until);
        if (failed) throw new ApartFailed(failed, { tokens: used() });
      }
    } catch (e) {
      stopped();
      if (e instanceof ApartFailed) throw e;
      if (e instanceof PlainRefused && (e.status === 429 || e.status === 402)) throw limited(e.status === 402 ? `${e.message} (payment)` : e.message, e.wait ? Date.now() + e.wait : undefined);
      throw new ApartFailed(e instanceof Error ? e.message : String(e), { tokens: used() });
    } finally {
      if (own.inputTokens || own.outputTokens) this.store.logUsage({ at: Date.now(), threadId: "", projectId: "", agent: o.as, provider, model, inputTokens: own.inputTokens, outputTokens: own.outputTokens, cacheReadTokens: own.cacheReadTokens, costUsd: own.costUsd, seconds: (Date.now() - started) / 1000 });
    }
    stopped();
    if (!text.trim()) throw new ApartFailed(`${name} gave no answer.`, { tokens: used() });
    return { text: hide(text), tokens: used() };
  }

  /**
    A turn's own use, as its sink added it up. Not the thread's totals before and after: a Reviewer
    deciding a step mid-turn adds to those too, and is logged on its own already (quiet).
  */
  private logUsage(t: Thread, agentId: string, spent: Usage, seconds: number, worked?: number, of?: { turn: number; late?: boolean }, pace?: { first?: number; writing?: number; wrote?: number }) {
    const r = this.resolve(t, agentId);
    this.store.logUsage({ at: Date.now(), threadId: t.id, projectId: t.projectId, agent: agentId, provider: r.provider, model: r.model, inputTokens: spent.inputTokens, outputTokens: spent.outputTokens, cacheReadTokens: spent.cacheReadTokens, costUsd: spent.costUsd, seconds, ...(worked !== undefined ? { worked } : {}), ...(of ? { turn: of.turn } : {}), ...(of?.late ? { late: true as const } : {}), ...pace });
    if (worked !== undefined) this.etaCache.delete(`${r.provider}:${r.model}`);
  }

  /** Yours over 30 days by tool and model, in ms, read once in a while: usage.jsonl is read whole each time. */
  private etaCache = new Map<string, { at: number; ms: number[] }>();
  /** How long a turn of this session on this tool and model should take (etaOf), in ms; undefined with too little to go by. */
  expectedMs(threadId: string, provider: ProviderId, model: string): number | undefined {
    const ref = `${provider}:${model}`;
    // Its own finished turns, the time they waited on you left out (a turn's `seconds`). A side chat's copy of its session's turns counts too: same work.
    const own = this.store.timeline(threadId).flatMap((x) => (x.kind === "turn" && x.status === "done" && !x.part && x.model === ref && x.seconds !== undefined ? [x.seconds * 1000] : []));
    if (own.length >= ETA_FEWEST) return etaOf(own, []);
    let recent = this.etaCache.get(ref);
    if (!recent || Date.now() - recent.at > 10 * 60_000) {
      const from = Date.now() - 30 * 86_400_000;
      recent = { at: Date.now(), ms: this.store.usage(from).flatMap((u) => (u.worked !== undefined && u.provider === provider && u.model === model ? [u.worked * 1000] : [])) };
      this.etaCache.set(ref, recent);
    }
    return etaOf(own, recent.ms);
  }

  /** The folder a session works in: its worktree, or its project's. */
  private folderOf(threadId: string) {
    const t = this.store.thread(threadId);
    return t.worktree?.path ?? this.store.project(t.projectId).path;
  }

  /** Files from finished turns that are neither committed nor undone. */
  toReview(threadId: string) {
    const pending = new Set<string>();
    for (const it of this.store.timeline(threadId)) if (it.kind === "checkpoint" && !it.reverted && !it.committed) for (const f of it.files) pending.add(f.path);
    return pending.size;
  }

  /**
    The agents a session sent that still work, kept on the session (agentsAtWork) as one starts or ends, and at a turn's end. A team's lead
    is the session itself, and a worker that waits for its turn doesn't work yet: neither is counted, and both say that it goes on (teamGoes).
  */
  private countAgents(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t) return;
    const going = this.store.timeline(threadId).filter((x) => x.kind === "tool" && x.agent && agentState(x) === "running");
    const n = going.filter((x) => x.kind === "tool" && x.agent!.taskId !== "swarm:coordinator" && !x.agent!.waits).length;
    const teamGoes = n < going.length || undefined;
    if ((t.agentsAtWork ?? 0) === n && t.teamGoes === teamGoes) return;
    this.store.patchThread(threadId, { agentsAtWork: n || undefined, teamGoes });
    // The last one ended with no turn open. Its tool mostly begins one to say so; where none comes (it was stopped, or its process went), whoever waits on the session is told that it is free.
    if (!going.length && !this.isRunning(threadId)) setTimeout(() => this.store.threads.some((x) => x.id === threadId) && this.idleNowFor(threadId), this.agentsOverMs).unref?.();
  }
  /** How long a tool has to begin its own turn after its last agent ended, before the session counts as free (countAgents). Lowered by tests. */
  agentsOverMs = 15_000;

  /**
    A session's access level changed: what runs for it goes on at the new one from now. A turn under way whose tool can't be held to a
    lower level is stopped, and says so. A lower level also reaches what runs with no turn open (an agent sent to the background, which
    works on by itself, a team's workers, helpers of Liner Code's own): one that can't be held is ended, and its session opens again,
    resuming, at its next turn. A higher level with no turn open waits for the next turn, which opens at it (update).
  */
  async accessChanged(threadId: string, was: Access) {
    // The session's own tools are asked first, all in the same moment, then its helpers: one that is slow to answer never leaves the
    // others at the level before. One that hasn't taken a lower level in levelMs counts as one that can't.
    const now = this.store.thread(threadId).access;
    if (now === was) return;
    const lower = rank(now) < rank(was);
    if (!lower && !this.turns.get(threadId)) return;
    const asked = new Map<string, { l: Live; answer: Promise<boolean | string> }>();
    const more = () => {
      for (const [key, l] of this.live) if (key.slice(0, key.indexOf(":")) === threadId && !asked.has(key)) asked.set(key, { l, answer: lower ? this.levelTaken(l.session, now) : l.session.setAccess ? l.session.setAccess(now).catch(() => false) : Promise.resolve(true) });
    };
    more();
    const helpers = lower ? this.holdHelpers(threadId, now) : undefined;
    if (lower) {
      // One still opening was opened at the level before.
      const pending = () => [...this.opening].find(([key]) => key.startsWith(`${threadId}:`))?.[1];
      if (!this.turns.get(threadId)) for (let p = pending(); p; p = pending()) await p.catch(() => {});
      more();
    }
    let stopped = false;
    for (const [key, { l, answer }] of asked) {
      const took = await answer;
      if (took === true || this.live.get(key) !== l) continue;
      if (stopped) {
        this.drop(key);
        continue;
      }
      if (!this.turns.get(threadId)) {
        // Nobody waits on a turn here, so there is none to stop: its process ends with what it left running.
        if (lower) this.drop(key);
        continue;
      }
      // The level that stopped it, and only what happened: by the time the tool answered, the level may have moved on again.
      const level = ACCESS_NAMES[now];
      const why = typeof took === "string" ? `: ${took}` : "";
      // Nothing about the next turn: the level may change again before it (a quick drop and raise), and that turn says its own.
      this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn: this.store.thread(threadId).turns, at: Date.now(), text: `Access went down to ${level} during this turn, which ${this.providerInfo.find((p) => p.id === l.provider)?.label ?? l.provider} can't be held to part-way${why}, so Liner Code stopped the turn.` });
      // Liner Code stopped it, not you: the turn doesn't say you did.
      this.levelStops.add(threadId);
      this.stop(threadId);
      // Its agents in the background aren't the turn's to stop, and run on at the level before.
      if (lower) this.drop(key);
      else return;
      stopped = true;
    }
    await helpers;
  }
  /** How long a session or a helper gets to take a lower level, or a session any change between turns (inTime). Lowered by tests. */
  levelMs = 12_000;
  /** Whether a session took a lower level, in time: what isn't answered isn't held. */
  private async levelTaken(session: ProviderSession | undefined, access: Access): Promise<boolean | string> {
    return session?.setAccess ? this.inTime(session.setAccess(access)) : false;
  }
  /** What a tool answers to a change made in place; false once it failed, or had levelMs: one that froze between turns never answers. */
  private inTime<T>(answer: Promise<T>): Promise<T | false> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<false>((r) => (timer = setTimeout(() => r(false), this.levelMs)));
    return Promise.race([answer.catch(() => false as const), late]).finally(() => clearTimeout(timer));
  }

  /** Ends what a session with no turn open left running: its tool's process goes, and opens again, resuming, at the next turn. */
  endLeft(threadId: string) {
    if (this.turns.get(threadId)) return;
    for (const key of [...this.live.keys()]) if (key.startsWith(`${threadId}:`)) this.drop(key);
  }

  /** A snapshot for a session (checkpoints.ts capture), by what its level lets git run. */
  private snap(threadId: string, cwd: string, name: string, o: { like?: string; why?: (words: string) => void } = {}) {
    const take = () => capture(cwd, name, { ...o, most: SNAP_MOST, ...(this.store.thread(threadId).access === "full" ? { whose: "full" as const } : {}) });
    // One a Stop left behind may still read a large file: the next waits for it and finds the file read, rather than read it beside it.
    const left = this.snapping.get(threadId);
    const taken = left ? left.then(take) : take();
    const over = taken.then(() => {}, () => {});
    this.snapping.set(threadId, over);
    void over.then(() => this.snapping.get(threadId) === over && this.snapping.delete(threadId));
    return taken;
  }
  private snapping = new Map<string, Promise<void>>();

  /** Holds the helpers that run in sessions of their own to a lower level: Liner Code's subagents and a team's workers. One that can't be held is stopped, and its row says so. */
  private async holdHelpers(threadId: string, access: Access) {
    const subs = [...(this.subagents.get(threadId)?.values() ?? [])].map(async (sub) => {
      if ((await this.levelTaken(sub.session, access)) !== true) sub.abort.abort();
    });
    await Promise.all([...subs, this.swarm.lower(threadId, (session) => this.levelTaken(session, access))]);
  }

  /**
    Says what a running session does now, in plain words (doingOf): at once when nothing was said for doingMs, else when
    that time is up, the latest words winning. Words that didn't change aren't sent.
  */
  private doing(threadId: string, text: string | undefined) {
    if (!text || !this.turns.has(threadId) || this.turns.get(threadId)!.abort.signal.aborted) return;
    const was = this.doingSent.get(threadId) ?? { at: 0 };
    this.doingSent.set(threadId, was);
    // Something newer is said: a think or an answer waiting to be said has been overtaken.
    if (was.think) clearTimeout(was.think);
    was.think = undefined;
    was.later = undefined;
    was.last = text;
    const wait = was.at + this.doingMs - Date.now();
    if (wait <= 0 && !was.timer) return this.sayDoing(threadId, text);
    was.next = text;
    was.timer ??= setTimeout(() => {
      was.timer = undefined;
      const next = was.next;
      was.next = undefined;
      if (next && this.turns.has(threadId) && this.doingSent.get(threadId) === was) this.sayDoing(threadId, next);
    }, Math.max(0, wait));
  }
  /**
    "Thinking" or "Writing its answer", once `ms` have passed with nothing newer said. One waits at most: the one that
    started last wins (the deadline is the same, from the step's words). Cleared by any newer words and by doneDoing.
  */
  private sayLater(threadId: string, ms: number, words: string) {
    if (ms <= 0) return this.doing(threadId, words);
    if (!this.turns.has(threadId) || this.turns.get(threadId)!.abort.signal.aborted) return;
    // A turn whose first calls weren't steps (a plan, a page) has no line yet: it gets one here.
    const was = this.doingSent.get(threadId) ?? { at: 0 };
    this.doingSent.set(threadId, was);
    was.later = words;
    was.think ??= setTimeout(() => {
      was.think = undefined;
      const later = was.later;
      was.later = undefined;
      if (later && this.doingSent.get(threadId) === was) this.doing(threadId, later);
    }, ms);
  }
  private sayDoing(threadId: string, text: string) {
    if (!this.store.threads.some((x) => x.id === threadId) || this.store.thread(threadId).doing?.text === text) return;
    this.doingSent.get(threadId)!.at = Date.now();
    this.store.setDoing(threadId, { text });
  }
  /** Whether the running turn's tool takes a message mid-turn (Thread.steers), written only when it changes. */
  private setSteers(threadId: string, can: boolean) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || Boolean(t.steers) === can) return;
    this.store.patchThread(threadId, { steers: can || undefined });
  }
  /** Its queued steers stop saying their tool couldn't take them (QueuedMessage.unsteered): the turn they were for has ended. */
  private unsteer(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t?.queue?.some((q) => q.unsteered)) return;
    this.store.patchThread(threadId, { queue: t.queue.map(({ unsteered: _, ...q }) => q) });
  }

  /**
    It isn't doing anything any more (its turn ended, stopped, failed or waits on you): said at once, and nothing waiting
    goes after. `paused`: it waits on you, so its last words are kept for when you answer and the turn goes on (settleWaiting).
  */
  private doneDoing(threadId: string, paused = false) {
    const was = this.doingSent.get(threadId);
    if (was?.timer) clearTimeout(was.timer);
    if (was?.think) clearTimeout(was.think);
    if (was && paused) Object.assign(was, { timer: undefined, next: undefined, think: undefined, later: undefined, at: 0 });
    else this.doingSent.delete(threadId);
    if (this.store.threads.some((x) => x.id === threadId)) this.store.setDoing(threadId, undefined);
  }

  /**
    Stops a thread's work. `by`: "other" when it wasn't you who stopped it but the spending cap, an app through Liner MCP or
    Liner Security (notYours). Marked only for a turn still going, so that turn's end reads it and no later one does, and a
    turn already stopped stays stopped by whoever stopped it first. `queue: "goes"`: a stop of Liner's own of a bot's turn (stuck, or a
    run past its edges), which isn't meant for what you wrote there meanwhile, so that goes once the turn has wound down.
  */
  stop(threadId: string, by: "you" | "other" | "quit" = "you", o: { queue?: "goes" } = {}) {
    if (this.mirror(threadId)) return;
    const going = this.turns.get(threadId);
    // A compaction beside the chat ends with all else of the thread (stopCompact ends it alone).
    this.compactions.get(threadId)?.abort.abort();
    if (o.queue && this.busy.has(threadId) && !this.halted.has(threadId)) this.released.add(threadId);
    if (by === "other" && going && !going.abort.signal.aborted) this.notYours.add(threadId);
    // What it was doing ends with Stop, not when the turn has wound down.
    this.doneDoing(threadId);
    // So does Steer: nothing is left of the turn to read one, so the box stops offering it now.
    this.setSteers(threadId, false);
    // Nothing asked between Stop and the turn's end goes ahead on "don't ask again this turn".
    this.turnGrants.delete(threadId);
    if (this.busy.has(threadId)) this.halted.add(threadId);
    this.turns.get(threadId)?.abort.abort();
    this.prStops.get(threadId)?.abort();
    // A stopped team waits for you to go on, so a quit doesn't stop it: its workers are let go by dispose, and it goes on after.
    if (by !== "quit") this.swarm.stopAllWorkers(threadId, false);
  }

  /** Answers Liner-native Swarm MCP tool calls (AddonHost.swarmTool). */
  swarmTool(threadId: string, worker: string | undefined, tool: string, args: Record<string, unknown>) {
    return this.swarm.handleTool(threadId, worker, tool, args);
  }

  /**
    Stops one agent a model sent off, from its row; the turn goes on without it (the model is told
    it was stopped). Asks the session at work, then any of the thread's, since one in the
    background outlives its turn.
  */
  async stopAgent(threadId: string, itemId: string) {
    const it = this.store.item(threadId, itemId);
    if (it.kind !== "tool" || !it.agent?.taskId || agentState(it) !== "running") return false;
    // The sidekick, from its row: it alone stops, and the lead hears how far it got.
    const brief = this.briefs.get(threadId);
    if (brief?.taskId === it.agent.taskId) {
      brief.by ??= "row";
      brief.abort.abort();
      return true;
    }
    // An ephemeral subagent, from its row: it alone stops, and the parent hears how far it got.
    const sub = this.subagents.get(threadId)?.get(it.agent.taskId);
    if (sub) {
      sub.by ??= "row";
      sub.abort.abort();
      return true;
    }
    // A Liner-native Swarm worker (or the root Teamwork Coordinator): stop it directly.
    if (it.agent.taskId.startsWith("swarm:")) {
      const who = it.agent.taskId.slice("swarm:".length);
      if (who === "coordinator") this.swarm.stopAllWorkers(threadId, false);
      else this.swarm.stopWorker(threadId, who);
      return true;
    }
    // One waiting in line behind it: it's cancelled alone, and never starts.
    const waiting = this.lined.get(it.agent.taskId);
    if (waiting?.threadId === threadId) {
      waiting.stop.abort();
      return true;
    }
    const sessions = new Set([this.turns.get(threadId)?.session, ...[...this.live].filter(([k]) => k.startsWith(`${threadId}:`)).map(([, l]) => l.session)]);
    for (const s of sessions) if (s?.stopAgent && (await s.stopAgent(it.agent.taskId))) return true;
    return false;
  }

  /**
    The whole conversation of an agent a model sent off, as its tool keeps it (AgentRun.chat): asked of the session it works in, or of
    a process started for it once that has ended. Nothing of it is saved here, and the Vault's values are out of it as out of every row.
  */
  async agentChat(threadId: string, itemId: string, from = 0): Promise<AgentChat | null> {
    const it = this.store.item(threadId, itemId);
    const a = it.kind === "tool" ? it.agent : undefined;
    if (!a?.chat || !a.taskId || !Number.isSafeInteger(from) || from < 0) return null;
    const sessions = new Set([this.turns.get(threadId)?.session, ...[...this.live].filter(([k]) => k.startsWith(`${threadId}:`)).map(([, l]) => l.session)]);
    let said: AgentChat | undefined;
    for (const s of sessions) if ((said = await s?.agentChat?.(a.taskId, from))) break;
    const provider = a.chat as ProviderId;
    said ??= await providers[provider]?.agentChat?.(this.envFor(provider), this.store.home, a.taskId, from).catch(() => undefined);
    if (!said) return null;
    const parts = said.parts.map((p) => (p.kind === "call" ? { ...p, title: this.hide(p.title), ...(p.command ? { command: this.hide(p.command) } : {}), ...(p.change ? { change: this.hide(p.change) } : {}) } : { ...p, text: this.hide(p.text) }));
    return { ...said, parts, ...(said.writing ? { writing: this.hide(said.writing) } : {}) };
  }

  /** A word for one agent at work, from its row, where its tool takes one (AgentRun.steerable). */
  async steerAgent(threadId: string, itemId: string, text: string) {
    const it = this.store.item(threadId, itemId);
    if (it.kind !== "tool" || !it.agent?.taskId || !it.agent.steerable || agentState(it) !== "running" || !text.trim()) return false;
    // A word for the sidekick goes to its own session, where its tool takes one.
    const brief = this.briefs.get(threadId);
    if (brief?.taskId === it.agent.taskId) return Boolean(await brief.session?.steer?.(text.trim()));
    const sub = this.subagents.get(threadId)?.get(it.agent.taskId);
    if (sub) return Boolean(await sub.session?.steer?.(text.trim()));
    const sessions = new Set([this.turns.get(threadId)?.session, ...[...this.live].filter(([k]) => k.startsWith(`${threadId}:`)).map(([, l]) => l.session)]);
    for (const s of sessions) if (s?.steerAgent && (await s.steerAgent(it.agent.taskId, text.trim()))) return true;
    return false;
  }

  /** A pair: a session with a sidekick, and Liner Code's tools to hand it work through. Never a side chat, which only reads. */
  pairOf(t: Thread) {
    return isPair(t) && Boolean(this.tools);
  }

  /** The model a team's new worker gets where none is named: the person's pick for it while its tool is ready, else the session's own. */
  private workerModel(threadId: string, reader?: boolean): string {
    const lead = this.resolve(this.store.thread(threadId));
    const leadRef = `${lead.provider}:${lead.model}`;
    const ready = (ref: string) => {
      const { provider } = splitModel(ref);
      const info = this.providerInfo.find((p) => p.id === provider);
      return Boolean(providers[provider] && info?.available && info.signedIn !== false);
    };
    return pickSwarmWorkerModel(leadRef, this.store.settings.swarmWorkerModel, ready, reader ? this.store.settings.swarmReaderModel : undefined);
  }

  /** What really runs a session on `provider`: an API endpoint's may be Liner Code Cli or OpenCode (Provider.under). `saved`: its conversation as it is kept. */
  runsOn(provider: ProviderId, t?: Thread, saved?: string): ProviderId {
    const resume = saved?.startsWith(`${provider}:`) ? saved.slice(provider.length + 1) : undefined;
    return providers[provider]?.under?.({ resume, ...(t ? { scan: readsOnlyTag(t), connections: this.connectionsOf(t) } : {}) }) ?? provider;
  }

  /** What a tool is counted as for its memory (contracts swarmFamily). */
  private countedAs(provider: ProviderId) {
    return swarmFamily(provider, this.providerInfo.find((p) => p.id === provider));
  }

  /** That a tool which looks again at its changes by itself (Liner Code Cli) is told not to, where the person turned it off. */
  private looksOnce(provider: ProviderId): { secondLook?: false } {
    return this.store.settings.cliSecondLook === false && takesTurns(this.countedAs(provider)) ? { secondLook: false } : {};
  }

  /** Whether this thread's provider gets Liner Code's `subagent` MCP tool: only where the provider lacks working native subagents. */
  subagentOn(t: Thread, provider: ProviderId, sidekick = false) {
    return !sidekick && !t.sideOf && !t.security?.sealed && t.security?.kind !== "scan" && Boolean(this.tools) && needsSubagentTool(familyOf(this.runsOn(provider, t, t.providerSession)), this.envFor(provider));
  }

  /** How many read-only subagents may run side by side per session: test override, else patch.json, else Settings.maxActiveSubagents (default 4). */
  subagentMax(threadId?: string) {
    if (this.subagentMaxConcurrent !== undefined) return clampSubagentMax(this.subagentMaxConcurrent);
    const projPath = threadId ? this.store.projects.find((p) => p.id === this.store.threads.find((x) => x.id === threadId)?.projectId)?.path : undefined;
    const patchCap = loadLayeredPatch(this.store.home, projPath).maxActiveSubagents;
    return clampSubagentMax(patchCap ?? this.store.settings.maxActiveSubagents);
  }

  /**
    Puts on each brief's row whether the lead took it back (AgentRun.tookBack, tookBackOf), at the end of the turn they ran
    in, against that turn's after snapshot (`end`). A row whose stretches couldn't all be measured is left as it was.
  */
  private async markTookBack(threadId: string, cwd: string, marks: BriefMark[], end: string | null) {
    const took = await tookBackOf(marks, end, (a, b) => changedPaths(cwd, a, b));
    for (const [rowId, tookBack] of took) {
      const it = this.store.timeline(threadId).find((x) => x.id === rowId);
      if (it?.kind === "tool" && it.agent) this.store.putItem(threadId, { ...it, agent: { ...it.agent, tookBack } });
    }
  }

  /**
    How a pair works (contracts' tuning.ts, waysOf): by the model its lead runs on as it resolves now (the session's own model,
    else its agent's, so one of your agents counts by its model), its sidekick, Settings, and the session's own changes.
  */
  pairWays(t: Thread) {
    const r = this.resolve(t);
    const known = knownWays(this.store.settings, t.tuning);
    return waysOf(`${r.provider}:${r.model}`, t.sidekick!, known.settings, known.own);
  }

  /**
    The lead's `sidekick` call (agent-tools.ts): the brief runs as one turn of the sidekick's own
    session (runBrief), one brief at a time in a thread, and the lead reads back how it went
    (sidekickResult). Only in the lead's own running turn, which waits on the call: Stop stops the
    brief too, waiting or at work, and so does the turn ending, since nothing would read it then, and
    so does `gone`: the lead's tool cancelling the call (it gave up on it), or its MCP server going away.
  */
  async delegate(threadId: string, args: Record<string, unknown>, gone?: AbortSignal): Promise<{ text: string; isError?: boolean }> {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || !this.pairOf(t)) return { text: "This session has no sidekick, so there's no one to hand this to. Do it yourself.", isError: true };
    if (this.awayWords(t)) return { text: this.awayWords(t)!, isError: true };
    const lead = this.turns.get(threadId);
    if (!lead || lead.agentId !== t.agent || lead.abort.signal.aborted) return { text: "The sidekick only takes a brief while you work a turn of this session, and none is running now.", isError: true };
    const brief = String(args.brief ?? "").trim();
    if (!brief) return { text: "Write the brief: the goal, the constraints and how to tell it's done.", isError: true };
    const doneWhen = String(args.done_when ?? "").trim() || undefined;
    // The lead's tool gives up on this call after its wait: Liner Code's (LINER_WAIT_SEC), which it sets in Claude Code, Codex
    // and OpenCode, or less where it can't (Hermes takes its limit from your config, which stays yours). The brief ends in time
    // for the answer to reach it, counted from now, since the call's wait has begun, in line or not: one that waited behind
    // others gets what's left of it, so the lead never gives up on a brief that then goes on writing beside it.
    const { provider } = this.resolve(t);
    const wait = providers[provider]?.toolWait?.(this.envFor(provider));
    const by = Date.now() + briefCap(wait && wait > 0 ? wait : this.linerWaitMs, Infinity);
    const row = await this.sidekickRow(threadId, lead, brief);
    const stop = new AbortController();
    this.lined.set(row.taskId, { threadId, stop });
    const end = () => stop.abort();
    lead.abort.signal.addEventListener("abort", end, { once: true });
    if (gone?.aborted) stop.abort();
    else gone?.addEventListener("abort", end, { once: true });
    (lead.ends ??= new Set()).add(end);
    // Its own end, for the lead's turn to wait on once it has stopped it.
    let wound = () => {};
    const winding = new Promise<void>((r) => (wound = r));
    (lead.winding ??= new Set()).add(winding);
    // One brief at a time: this one goes when those before it have ended.
    const waits = this.briefLine.has(threadId);
    const before = this.briefLine.get(threadId) ?? Promise.resolve();
    let release = () => {};
    const mine = new Promise<void>((r) => (release = r));
    const line = before.then(() => mine);
    this.briefLine.set(threadId, line);
    // Waiting in line ends when the time this call has left gets too short for a brief (BRIEF_MIN_MS): then none starts.
    // The timer ending the wait says so itself: Node's timers can fire a millisecond before Date.now has reached their
    // time, and the clock alone would then read a little over BRIEF_MIN_MS left and start a brief beside the one ahead.
    let late: NodeJS.Timeout | undefined;
    let timedOut = false;
    try {
      if (waits) row.paint({ state: "running", now: "Waiting for the brief before this one" }, true);
      if (!stop.signal.aborted) await Promise.race([before, new Promise((r) => stop.signal.addEventListener("abort", r, { once: true })), new Promise((r) => (late = setTimeout(() => ((timedOut = true), r(undefined)), Math.max(0, by - this.briefMinMs - Date.now()))))]);
      // The sidekick may have been taken off the session while this brief waited (runBrief runs the one it has now).
      const now = this.store.threads.find((x) => x.id === threadId);
      if (!now?.sidekick || !this.pairOf(now)) {
        row.paint({ name: "Sidekick", task: taskOf(brief), brief, state: "stopped", now: undefined, report: "This session has no sidekick now.", files: [] }, true, "failed");
        return { text: "This session has no sidekick now (it was taken off while this brief waited), so nothing was done. Do it yourself.", isError: true };
      }
      const left = by - Date.now();
      if ((timedOut || left < this.briefMinMs) && !stop.signal.aborted) {
        row.paint({ name: "Sidekick", task: taskOf(brief), brief, model: now.sidekick, state: "stopped", now: undefined, report: "No time was left for it.", files: [] }, true, "failed");
        return { text: "Your tool gives up on a call to Liner Code's tools sooner than this brief could run (or the briefs before it used that time up), so the sidekick didn't start on it: nothing was done. Do it yourself, or call it again with a smaller brief.", isError: true };
      }
      // The usual cap, or the time this call has left when that's less: the lead is then told the cap that held.
      const capMs = left < this.sidekickMs ? left : undefined;
      const out = await this.runBrief(threadId, lead.turn, row, { brief, doneWhen, fresh: args.fresh === true, ...(capMs === undefined ? {} : { capMs }) }, stop.signal);
      return { text: sidekickResult(out), isError: out.how === "failed" };
    } finally {
      clearTimeout(late);
      gone?.removeEventListener("abort", end);
      lead.abort.signal.removeEventListener("abort", end);
      lead.ends?.delete(end);
      lead.winding?.delete(winding);
      wound();
      this.lined.delete(row.taskId);
      release();
      if (this.briefLine.get(threadId) === line) this.briefLine.delete(threadId);
    }
  }

  /**
    The row a brief shows on: the one the lead's tool made for its call, which the sink saw begin in
    this turn (the one with this brief when there are two). A tool that shows no such row within a
    few seconds gets one of Liner Code's own, which the brief ends itself.
  */
  private async sidekickRow(threadId: string, lead: Turn, brief: string) {
    const store = this.store;
    let id: string | undefined;
    for (const end = Date.now() + 3000; !id; ) {
      // Not one whose call already ended (a call refused before it): its row says so.
      const ended = (id: string) => store.timeline(threadId).some((x) => x.id === id && x.kind === "tool" && x.status !== "running");
      const free = (this.sideRows.get(threadId) ?? []).filter((r) => !r.taken && !ended(r.id));
      const r = free.find((x) => x.input === brief) ?? free.find((x) => !x.input) ?? free[0];
      if (r) {
        r.taken = true;
        id = r.id;
      } else if (Date.now() > end || lead.abort.signal.aborted) break;
      else await new Promise((ok) => setTimeout(ok, 50));
    }
    const own = !id;
    const rowId = id ?? uid("it");
    const taskId = `sidekick:${rowId}`;
    const started = Date.now();
    if (own) store.putItem(threadId, { kind: "tool", id: rowId, turn: lead.turn, at: started, tool: "liner.sidekick", toolKind: "task", title: sidekickTitle(brief), input: brief, status: "running", agent: { name: "Sidekick", task: taskOf(brief), brief, taskId } });
    /** Puts what it does on the row; `end` ends a row of Liner Code's own, which no tool will. */
    const paint = (a: Partial<AgentRun>, save: boolean, end?: "done" | "failed") => {
      const it = store.timeline(threadId).find((x) => x.id === rowId);
      // Its row is gone (the turn was rewound): nothing to show it on.
      if (it?.kind !== "tool") return;
      const next: Extract<Item, { kind: "tool" }> = { ...it, toolKind: "task", agent: { ...it.agent, name: "Sidekick", ...a, taskId }, ...(own && end ? { status: end, seconds: (Date.now() - started) / 1000 } : {}) };
      store.putItem(threadId, next, save);
      if (agentState(it) !== agentState(next)) this.countAgents(threadId);
    };
    return { id: rowId, taskId, paint };
  }

  /**
    One brief, as one turn of the sidekick's own session in the session's folder, which it keeps
    from brief to brief (and across a restart) in Thread.sessions under "@<its ref>". It works under
    the session's access, with no agents of its own; its requests are the same cards as the lead's,
    its questions get NOBODY, its use counts in the session's (so the spending cap stops it) and is
    logged as "sidekick", the watchdog hears it, and it's stopped at the cap. Its change is measured
    from snapshots before and after. It needs no turn of the lead's, only `stop`: what the lead reads
    of it is the caller's (delegate).
  */
  private async runBrief(threadId: string, turn: number, row: { id: string; taskId: string; paint: (a: Partial<AgentRun>, save: boolean, end?: "done" | "failed") => void }, b: { brief: string; doneWhen?: string; fresh: boolean; capMs?: number }, stop: AbortSignal): Promise<BriefOutcome> {
    const store = this.store;
    const t = store.thread(threadId);
    const ref = t.sidekick!;
    const agentId = `@${ref}`;
    const liveKey = `${liveKeyOf(threadId, agentId)}#sidekick`;
    const { provider, model } = splitModel(ref);
    const who = this.labelOf(ref);
    const cwd = t.worktree?.path ?? store.project(t.projectId).path;
    const started = Date.now();
    // Stopped while it waited in line: it never starts, and the brief at work (if any) stays the one at work.
    if (stop.aborted) {
      row.paint({ name: "Sidekick", task: taskOf(b.brief), brief: b.brief, model: ref, state: "stopped", now: undefined, report: UNSTARTED, files: [] }, true, "failed");
      return { how: "stopped", who, seconds: 0, report: "", files: [], unstarted: true };
    }
    const abort = new AbortController();
    const brief: Brief = { abort, row: row.id, taskId: row.taskId, liveKey, provider };
    const onStop = () => abort.abort();
    if (stop.aborted) abort.abort();
    else stop.addEventListener("abort", onStop, { once: true });
    // Its cap: delegate's, when the lead's tool waits less than the usual one on a call.
    const cap = setTimeout(() => ((brief.by ??= "cap"), abort.abort()), b.capMs ?? this.sidekickMs);
    this.briefs.set(threadId, brief);
    const run: AgentRun = { name: "Sidekick", task: taskOf(b.brief), brief: b.brief, model: ref, steps: [], tools: 0, tokens: 0, state: "running", now: "Starting" };
    row.paint(run, true);
    const steps: AgentStep[] = [];
    const keys = new Map<string, number>();
    /** What it said, in stretches between its steps: the last is its report. */
    const said: string[] = [""];
    const spent = emptyUsage();
    /** The lead's own figure in this turn, 0 before it has one: the turn before's is never said as this one's. */
    const leads = () => {
      const { live: _l, sidekick: _s, ...own } = store.thread(threadId).speed ?? { tps: 0 };
      return own.turn === turn ? own : { tps: 0, turn };
    };
    /** How fast it writes, said beside the lead's own figure while it does (Thread.speed). */
    const pace = writingPace();
    const wrote = (d: string) => {
      const tps = pace.wrote(d);
      if (tps === undefined) return;
      store.setSpeed(threadId, { ...leads(), sidekick: { tps, live: true, ref: `${provider}:${model}` } });
    };
    let problem: string | undefined;
    let limited: string | undefined;
    let from: string | null = null;
    let to: string | null = null;
    let git = false;
    // Kept on the lead's turn from its before snapshot on, so a brief still at work as the turn ends bounds the stretch before it
    // (tookBackOf); one that never began is taken off again below.
    const lead = this.turns.get(threadId);
    const mark: BriefMark | undefined = lead?.turn === turn ? { row: row.id, from: null, to: null, paths: null } : undefined;
    /** What it changed, measured; null when the folder couldn't be snapshotted. */
    let files: FileChange[] | null | undefined;
    /** Whether its turn was sent: one stopped before that did nothing at all. */
    let began = false;
    /** The design files' frames before it began (canvas.ts frameRevs), to tell what it drew. */
    let framesFrom: ReturnType<typeof frameRevs> | undefined;
    /** The agent it tried to send of its own, by its task, which stopped the brief. */
    let sentAgent: string | undefined;
    // Its approvals go through the lead's rules and cards (the same access, the same "don't ask again").
    const cards = this.sink(threadId, turn, abort.signal, agentId, true);
    let session: ProviderSession | undefined;
    const heard = () => {
      const live = this.turns.get(threadId);
      if (live) Object.assign(live, { heard: Date.now(), quiet: false });
    };
    const show = (save = false) => row.paint({ ...run, steps: steps.slice(-40) }, save);
    const sink: TurnSink = {
      steersNow: () => {
        run.steerable = true;
        show();
      },
      text: (d) => {
        heard();
        if (!said[said.length - 1] && d.trim() && steps.length) {
          run.now = "Writing its report";
          show();
        }
        said[said.length - 1] += d;
        wrote(d);
      },
      reasoning: (d) => (heard(), wrote(d)),
      tool: (u) => {
        heard();
        // A sidekick sends no agents of its own. Claude Code's and Codex's can't, and OpenCode's subagents are off, so this
        // only fires where a tool gives no way to switch it off for one process: Hermes always offers delegate_task, and
        // turning it off would mean writing your Hermes config. The first sign of one stops the brief, and with its turn
        // the whole tree (Hermes halts its children with it); what it did so far is measured and the lead is told why.
        if (u.agent) {
          if (brief.by || abort.signal.aborted) return;
          brief.by = "agent";
          sentAgent = u.agent.task || u.agent.name;
          steps.push({ title: `Stopped: it tried to send an agent of its own (${sentAgent})`, toolKind: "task", status: "failed" });
          run.now = undefined;
          show(true);
          abort.abort();
          return;
        }
        const step: AgentStep = { title: u.title || u.tool, toolKind: u.toolKind, status: u.status === "stopped" ? "failed" : u.status, ...(u.path ? { path: u.path } : {}) };
        const at = keys.get(u.key);
        if (at === undefined) {
          keys.set(u.key, steps.length);
          steps.push(step);
          run.tools = (run.tools ?? 0) + 1;
          if (said[said.length - 1].trim()) said.push("");
        } else steps[at] = step;
        if (u.status === "running") run.now = step.title;
        show();
      },
      plan: () => heard(),
      approve: (req, sig) => cards.api.approve(req, sig),
      // Nobody can answer it: each question gets the same words, and it carries on.
      ask: async (questions) => {
        heard();
        for (const q of questions) steps.push({ title: `Asked: ${q.question.slice(0, 80)} (nobody could answer)`, toolKind: "think", status: "done" });
        show();
        return Object.fromEntries(questions.map((q) => [q.question, NOBODY]));
      },
      propose: async () => ({ approve: false, note: "Nobody approves plans in a brief: carry the brief out as it was written." }),
      usage: (u, total) => {
        heard();
        // Running totals add what's new since its last report, as the lead's sink does. Its context is its own, not the lead's:
        // the session's context stays the lead's.
        const seen = (total && session && this.totals.get(session)) || {};
        if (total && session) this.totals.set(session, { ...seen, ...u });
        this.addUsage(threadId, u, total, seen, spent);
        run.tokens = spent.inputTokens + spent.outputTokens;
        show();
      },
      session: (id) => {
        const now = store.thread(threadId);
        const saved = `${provider}:${id}`;
        if (now.sessions?.[agentId] !== saved) store.patchThread(threadId, { sessions: { ...now.sessions, [agentId]: saved } });
      },
      notice: () => heard(),
      heard,
      error: (m) => void (problem = m),
      window: (w) => store.onWindow?.(provider, w),
      limited: (m, until) => {
        limited = m;
        this.limitedUntil.set(limitKey(ref), until ?? Date.now() + LIMIT_UNKNOWN_MS);
      },
    };
    let opening: Promise<{ session: ProviderSession; fresh: boolean }> | null = null;
    try {
      if (abort.signal.aborted) throw new Error("stopped");
      // A model whose tool is gone doesn't quietly become another.
      if (!providers[provider]) throw new Error(this.missing?.(provider) ?? toolGone(this.labelOf(ref), "Pick another sidekick for this session."));
      if (!existsSync(cwd)) throw new Error(`this session's folder isn't there any more: ${cwd}`);
      if (b.fresh) {
        this.drop(liveKey);
        const { [agentId]: _, ...rest } = store.thread(threadId).sessions ?? {};
        store.patchThread(threadId, { sessions: Object.keys(rest).length ? rest : undefined });
      }
      // Its tool opens while the snapshot is taken, as a turn's does (runTurn): nothing is prompted until both are done.
      opening = this.openForTurn(store.thread(threadId), agentId, cwd, true);
      opening.catch(() => {});
      git = !readsOnlyTag(store.thread(threadId)) && (await isRepo(cwd));
      const tag = `${threadId}/${turn}-${uid("sk")}`;
      from = git ? await this.snap(threadId, cwd, `${tag}-before`) : null;
      if (mark) {
        mark.from = from;
        (lead!.briefs ??= []).push(mark);
      }
      // The canvas's frames, which the snapshot leaves out, are measured on their own.
      framesFrom = frameRevs(cwd);
      ({ session } = await opening);
      brief.session = session;
      run.steerable = Boolean(session.steer);
      if (abort.signal.aborted) throw new Error("stopped");
      const basePrompt = onlyWords(provider, briefPrompt(b.brief, b.doneWhen));
      const patch = loadLayeredPatch(store.home, store.projects.find((p) => p.id === t.projectId)?.path);
      const ctxMode = t.sidekickContext ?? patch.sidekickContext ?? "isolated";
      const parentItems = ctxMode === "fork" ? store.timeline(threadId) : [];
      // The conversation so far goes to an Antigravity sidekick with its slash commands made inert, as to a lead (runTurn's ours).
      const told = ctxMode === "fork" && parentItems.some((x) => x.kind === "user" || x.kind === "text") ? handoff(parentItems, "fork", 12000) : "";
      const prompt = told ? `${familyOf(provider) === "antigravity" ? inertSlashes(told) : told}\n\n${basePrompt}` : basePrompt;
      began = true;
      // A tool that doesn't hear Stop or its cap is given up as a turn's is (untilStopped), or the brief would hold this session's
      // line of briefs for good. No notice: the brief's row and what the lead is told say how it ended.
      try {
        await this.untilStopped(threadId, turn, session, session.turn(prompt, sink, abort.signal), abort.signal, false);
      } catch (e) {
        // Its session from before is gone: the tool opened a new one, and the brief is all it needs.
        if (!(e instanceof ResumeFailed) || abort.signal.aborted) throw e;
        await this.untilStopped(threadId, turn, session, session.turn(prompt, sink, abort.signal), abort.signal, false);
      }
      if (git && from) {
        to = await this.snap(threadId, cwd, `${tag}-after`, { like: from });
        files = to ? await changes(cwd, from, to, { turn: true }) : null;
      }
    } catch (e) {
      if (!abort.signal.aborted) {
        problem = e instanceof Error ? e.message : String(e);
        // A session that broke is opened afresh for the next brief; so is a fresh one its snapshot failed before it heard anything.
        this.drop(liveKey);
        this.unheard(liveKey, opening);
      }
      // Stopped before it was prompted (Stop, a brief that replaced it, the lead's turn ending): a session opened fresh for it,
      // its tool already started (openForTurn), heard nothing and has no saved id for the idle close to resume, so it goes, as
      // a stopped turn's does (runTurn). One that resumed stays: it's the sidekick's own, and closes for idleness like any.
      else if (!began) this.unheard(liveKey, opening);
    } finally {
      clearTimeout(cap);
      stop.removeEventListener("abort", onStop);
      if (this.briefs.get(threadId) === brief) this.briefs.delete(threadId);
      // A card it was waiting on expires with it.
      cards.end();
    }
    const unstarted = !began && abort.signal.aborted;
    // Stopped or failed before its after snapshot: what it changed so far is measured now.
    if (unstarted) files = [];
    else if (files === undefined && git && from) {
      to = await this.snap(threadId, cwd, `${threadId}/${turn}-${uid("sk")}-after`, { like: from }).catch(() => null);
      files = to ? await changes(cwd, from, to, { turn: true }).catch(() => null) : null;
    }
    // One that did nothing isn't the lead's to take back, and the stretch it sat in was the lead's alone.
    if (mark && unstarted) lead!.briefs = lead!.briefs?.filter((m) => m !== mark);
    else if (mark) Object.assign(mark, { to, paths: files ? files.flatMap((f) => [f.path, ...(f.from ? [f.from] : [])]) : null });
    const frames = framesFrom && !unstarted ? framesChanged(framesFrom, frameRevs(cwd)) : [];
    const seconds = (Date.now() - started) / 1000;
    const how: BriefOutcome["how"] = brief.by === "cap" ? "capped" : brief.by === "agent" ? "agent" : brief.by === "replaced" ? "replaced" : abort.signal.aborted ? "stopped" : limited ? "limited" : problem ? "failed" : "done";
    const report = said.filter((x) => x.trim()).at(-1)?.trim() ?? "";
    store.logUsage({ at: Date.now(), threadId, projectId: t.projectId, agent: "sidekick", provider, model, inputTokens: spent.inputTokens, outputTokens: spent.outputTokens, cacheReadTokens: spent.cacheReadTokens, costUsd: spent.costUsd, seconds, during: turn, ...pace.record(started) });
    // The briefs of a turn are one figure together, beside the lead's.
    const timed = pace.record(started);
    if (lead?.turn === turn && (spent.outputTokens > 0 || timed.wrote)) (lead.wrote ??= []).push({ provider, model, outputTokens: spent.outputTokens, seconds, ...timed });
    if (store.thread(threadId).speed?.sidekick?.live) {
      const own = leads();
      const all = speedNow(lead?.turn === turn ? lead.wrote : undefined);
      store.setSpeed(threadId, own.tps || all ? { ...own, ...(all ? { sidekick: all } : {}) } : undefined);
    }
    for (const s of steps) if (s.status === "running") s.status = how === "done" ? "done" : "failed";
    const state = how === "done" ? "done" : how === "failed" || how === "limited" ? "failed" : "stopped";
    row.paint({ ...run, steps: steps.slice(-40), state, now: undefined, report: unstarted ? UNSTARTED : report || (how === "failed" ? problem : how === "agent" ? "Stopped: a sidekick may not send agents of its own." : limited) || undefined, files: files ?? undefined, ...(frames.length ? { frames } : {}) }, true, how === "done" ? "done" : "failed");
    return { how, who, seconds, report, files: files ?? null, ...(frames.length ? { frames } : {}), problem: how === "limited" ? limited : problem, ...(b.capMs === undefined ? {} : { capMs: b.capMs }), ...(unstarted ? { unstarted: true } : {}), ...(sentAgent ? { agent: sentAgent } : {}) };
  }

  /**
    The lead's `subagent` call (agent-tools.ts): spawns an ephemeral child session on the session's
    own provider for providers without working native subagents (OpenCode, Cursor, Grok, added ACP).
    Read-only calls run in parallel (up to subagentMaxConcurrent); write calls serialize through
    briefLine so two writers never race on the same working tree.
  */
  async spawnSubagent(threadId: string, args: Record<string, unknown>, gone?: AbortSignal): Promise<{ text: string; isError?: boolean }> {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t) return { text: "This session is gone.", isError: true };
    if (this.awayWords(t)) return { text: this.awayWords(t)!, isError: true };
    const r = this.resolve(t);
    if (!this.subagentOn(t, r.provider)) return { text: "Subagents aren't enabled in this session.", isError: true };
    const lead = this.turns.get(threadId);
    if (!lead || lead.agentId !== t.agent || lead.abort.signal.aborted) return { text: "A subagent can only be started while your turn is running.", isError: true };
    const prompt = String(args.prompt ?? "").trim();
    if (!prompt) return { text: "Write the prompt: the goal, scope, and what the subagent should report.", isError: true };
    const title = String(args.title ?? "").trim() || undefined;
    const mode: "read" | "write" = args.mode === "write" ? "write" : "read";
    const doneWhen = String(args.done_when ?? "").trim() || undefined;
    if (mode === "write" && this.readOnly(threadId)) return { text: 'This session is Read only, so a subagent cannot run in write mode. Use mode: "read" instead.', isError: true };
    const wait = providers[r.provider]?.toolWait?.(this.envFor(r.provider));
    const by = Date.now() + briefCap(wait && wait > 0 ? wait : this.linerWaitMs, Infinity);
    const modelRef = `${r.provider}:${r.model}`;
    const row = await this.subagentRow(threadId, lead, title, prompt, modelRef);
    const stop = new AbortController();
    this.lined.set(row.taskId, { threadId, stop });
    const end = () => stop.abort();
    lead.abort.signal.addEventListener("abort", end, { once: true });
    if (gone?.aborted) stop.abort();
    else gone?.addEventListener("abort", end, { once: true });
    (lead.ends ??= new Set()).add(end);
    let wound = () => {};
    const winding = new Promise<void>((resolve) => (wound = resolve));
    (lead.winding ??= new Set()).add(winding);
    let releaseRead: (() => void) | null = null;
    let releaseWrite = () => {};
    let writeLine: Promise<void> | undefined;
    // As in delegate: the timer ending a writer's wait in line says so, since the clock can read a little behind it.
    let late: NodeJS.Timeout | undefined;
    let timedOut = false;
    try {
      if (mode === "read") {
        releaseRead = await this.acquireSubagentSlot(threadId, stop.signal, by - this.briefMinMs, () => row.paint({ state: "running", now: "Waiting for a subagent slot" }, true));
        if (!releaseRead) {
          if (stop.signal.aborted) {
            row.paint({ name: "Subagent", task: subagentTask(title, prompt), brief: prompt, model: modelRef, state: "stopped", now: undefined, report: UNSTARTED }, true, "failed");
            return { text: subagentResult({ how: "stopped", who: this.labelOf(modelRef), mode, seconds: 0, report: "", unstarted: true }), isError: false };
          }
          row.paint({ name: "Subagent", task: subagentTask(title, prompt), brief: prompt, model: modelRef, state: "stopped", now: undefined, report: "No time was left for it." }, true, "failed");
          return { text: "No time was left for this subagent call after waiting for a slot: nothing was done.", isError: true };
        }
      } else {
        const waits = this.briefLine.has(threadId);
        const before = this.briefLine.get(threadId) ?? Promise.resolve();
        const mine = new Promise<void>((resolve) => (releaseWrite = resolve));
        writeLine = before.then(() => mine);
        this.briefLine.set(threadId, writeLine);
        if (waits) row.paint({ state: "running", now: "Waiting for the current writer to finish" }, true);
        if (!stop.signal.aborted) await Promise.race([before, new Promise((resolve) => stop.signal.addEventListener("abort", resolve, { once: true })), new Promise((resolve) => (late = setTimeout(() => ((timedOut = true), resolve(undefined)), Math.max(0, by - this.briefMinMs - Date.now()))))]);
      }
      const left = by - Date.now();
      if ((timedOut || left < this.briefMinMs) && !stop.signal.aborted) {
        row.paint({ name: "Subagent", task: subagentTask(title, prompt), brief: prompt, model: modelRef, state: "stopped", now: undefined, report: "No time was left for it.", ...(mode === "write" ? { files: [] } : {}) }, true, "failed");
        return { text: "Your tool gives up on a call to Liner Code's tools sooner than this subagent could run, so it didn't start: nothing was done.", isError: true };
      }
      const capMs = left < this.subagentMs ? left : undefined;
      const out = await this.runSubagent(threadId, lead.turn, row, { title, prompt, mode, doneWhen, ...(capMs === undefined ? {} : { capMs }) }, stop.signal);
      return { text: subagentResult(out), isError: out.how === "failed" };
    } finally {
      clearTimeout(late);
      gone?.removeEventListener("abort", end);
      lead.abort.signal.removeEventListener("abort", end);
      lead.ends?.delete(end);
      lead.winding?.delete(winding);
      wound();
      this.lined.delete(row.taskId);
      releaseRead?.();
      if (writeLine) {
        releaseWrite();
        if (this.briefLine.get(threadId) === writeLine) this.briefLine.delete(threadId);
      }
    }
  }

  /** Acquires one parallel read-only subagent slot for a thread, or returns null if stopped/timed out before one opened. */
  private async acquireSubagentSlot(threadId: string, signal: AbortSignal, deadlineMs: number, onWait?: () => void): Promise<(() => void) | null> {
    let slot = this.subagentSlots.get(threadId);
    if (!slot) this.subagentSlots.set(threadId, (slot = { active: 0, waiters: [] }));
    const release = () => {
      const s = this.subagentSlots.get(threadId);
      if (!s) return;
      const next = s.waiters.shift();
      if (next) next();
      else {
        s.active = Math.max(0, s.active - 1);
        if (s.active === 0) this.subagentSlots.delete(threadId);
      }
    };
    const maxConcurrent = this.subagentMax(threadId);
    if (slot.active < maxConcurrent) {
      slot.active++;
      return release;
    }
    if (signal.aborted) return null;
    const waitMs = Math.max(0, deadlineMs - Date.now());
    if (waitMs <= 0) return null;
    onWait?.();
    const got = await new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        if (!ok) {
          const idx = slot!.waiters.indexOf(wake);
          if (idx >= 0) slot!.waiters.splice(idx, 1);
          if (slot!.active === 0 && slot!.waiters.length === 0) this.subagentSlots.delete(threadId);
        }
        resolve(ok);
      };
      const wake = () => finish(true);
      const onAbort = () => finish(false);
      const timer = setTimeout(() => finish(false), waitMs);
      signal.addEventListener("abort", onAbort, { once: true });
      slot!.waiters.push(wake);
    });
    return got ? release : null;
  }

  /** Matches a `subagent` call to the row its tool showed on the timeline, or creates a row of Liner Code's own. */
  private async subagentRow(threadId: string, lead: Turn, title: string | undefined, prompt: string, modelRef: string) {
    const store = this.store;
    let id: string | undefined;
    for (const end = Date.now() + 3000; !id; ) {
      const ended = (rowId: string) => store.timeline(threadId).some((x) => x.id === rowId && x.kind === "tool" && x.status !== "running");
      const free = (this.subagentRows.get(threadId) ?? []).filter((r) => !r.taken && !ended(r.id));
      const r = free.find((x) => x.input === prompt) ?? (title ? free.find((x) => x.title === title) : undefined) ?? free.find((x) => !x.input) ?? free[0];
      if (r) {
        r.taken = true;
        id = r.id;
      } else if (Date.now() > end || lead.abort.signal.aborted) break;
      else await new Promise((ok) => setTimeout(ok, 50));
    }
    const own = !id;
    const rowId = id ?? uid("it");
    const taskId = `subagent:${rowId}`;
    const task = subagentTask(title, prompt);
    const started = Date.now();
    if (own) store.putItem(threadId, { kind: "tool", id: rowId, turn: lead.turn, at: started, tool: "liner.subagent", toolKind: "task", title: subagentTitle(title, prompt), input: prompt, status: "running", agent: { name: "Subagent", task, brief: prompt, model: modelRef, taskId } });
    const paint = (a: Partial<AgentRun>, save: boolean, end?: "done" | "failed") => {
      const it = store.timeline(threadId).find((x) => x.id === rowId);
      if (it?.kind !== "tool") return;
      const next: Extract<Item, { kind: "tool" }> = { ...it, toolKind: "task", agent: { ...it.agent, name: "Subagent", ...a, taskId }, ...(own && end ? { status: end, seconds: (Date.now() - started) / 1000 } : {}) };
      store.putItem(threadId, next, save);
      if (agentState(it) !== agentState(next)) this.countAgents(threadId);
    };
    return { id: rowId, taskId, paint };
  }

  /**
    Runs one ephemeral subagent turn on the session's provider: no Liner MCP server (so no extra
    process per parallel worker and no recursion), strict read-only refusal when mode is "read",
    measured git diff when mode is "write", and full approval + spending-cap enforcement.
  */
  private async runSubagent(
    threadId: string,
    turn: number,
    row: { id: string; taskId: string; paint: (a: Partial<AgentRun>, save: boolean, end?: "done" | "failed") => void },
    b: { title?: string; prompt: string; mode: "read" | "write"; doneWhen?: string; capMs?: number },
    stop: AbortSignal,
  ): Promise<SubagentOutcome> {
    const store = this.store;
    const t = store.thread(threadId);
    const r = this.resolve(t);
    const modelRef = `${r.provider}:${r.model}`;
    const who = this.labelOf(modelRef);
    const cwd = t.worktree?.path ?? store.project(t.projectId).path;
    const started = Date.now();
    const task = subagentTask(b.title, b.prompt);
    if (stop.aborted) {
      row.paint({ name: "Subagent", task, brief: b.prompt, model: modelRef, state: "stopped", now: undefined, report: UNSTARTED, ...(b.mode === "write" ? { files: [] } : {}) }, true, "failed");
      return { how: "stopped", who, mode: b.mode, seconds: 0, report: "", ...(b.mode === "write" ? { files: [] } : {}), unstarted: true };
    }
    const abort = new AbortController();
    const sub: SubagentRun = { abort, row: row.id, taskId: row.taskId, mode: b.mode };
    const onStop = () => abort.abort();
    if (stop.aborted) abort.abort();
    else stop.addEventListener("abort", onStop, { once: true });
    const cap = setTimeout(() => ((sub.by ??= "cap"), abort.abort()), b.capMs ?? this.subagentMs);
    let active = this.subagents.get(threadId);
    if (!active) this.subagents.set(threadId, (active = new Map()));
    active.set(row.taskId, sub);
    const run: AgentRun = { name: "Subagent", task, brief: b.prompt, model: modelRef, steps: [], tools: 0, tokens: 0, state: "running", now: "Starting" };
    row.paint(run, true);
    const steps: AgentStep[] = [];
    const keys = new Map<string, number>();
    const said: string[] = [""];
    const spent = emptyUsage();
    let problem: string | undefined;
    let limited: string | undefined;
    let from: string | null = null;
    let git = false;
    let files: FileChange[] | null | undefined;
    let began = false;
    let sentAgent: string | undefined;
    const cards = this.sink(threadId, turn, abort.signal, t.agent, true);
    let session: ProviderSession | undefined;
    const heard = () => {
      const live = this.turns.get(threadId);
      if (live) Object.assign(live, { heard: Date.now(), quiet: false });
    };
    const show = (save = false) => row.paint({ ...run, steps: steps.slice(-40) }, save);
    const sink: TurnSink = {
      steersNow: () => {
        run.steerable = true;
        show();
      },
      text: (d) => {
        heard();
        if (!said[said.length - 1] && d.trim() && steps.length) {
          run.now = "Writing its report";
          show();
        }
        said[said.length - 1] += d;
      },
      reasoning: () => heard(),
      tool: (u) => {
        heard();
        if (u.agent) {
          if (sub.by || abort.signal.aborted) return;
          sub.by = "agent";
          sentAgent = u.agent.task || u.agent.name;
          steps.push({ title: `Stopped: it tried to spawn another agent (${sentAgent})`, toolKind: "task", status: "failed" });
          run.now = undefined;
          show(true);
          abort.abort();
          return;
        }
        const step: AgentStep = { title: u.title || u.tool, toolKind: u.toolKind, status: u.status === "stopped" ? "failed" : u.status, ...(u.path ? { path: u.path } : {}) };
        const at = keys.get(u.key);
        if (at === undefined) {
          keys.set(u.key, steps.length);
          steps.push(step);
          run.tools = (run.tools ?? 0) + 1;
          if (said[said.length - 1].trim()) said.push("");
        } else steps[at] = step;
        if (u.status === "running") run.now = step.title;
        show();
      },
      plan: () => heard(),
      approve: (req, sig) => {
        if (b.mode === "read" && readForbids(req)) {
          const cmd = req.fields.some((f) => f.label === "Command");
          return Promise.resolve({ allow: false, level: true, reason: `This subagent is read-only, so Liner Code refused this ${cmd ? "command" : "change"}. Only read and search files, then report back.` });
        }
        return cards.api.approve(req, sig);
      },
      ask: async (questions) => {
        heard();
        for (const q of questions) steps.push({ title: `Asked: ${q.question.slice(0, 80)} (nobody could answer)`, toolKind: "think", status: "done" });
        show();
        return Object.fromEntries(questions.map((q) => [q.question, NOBODY]));
      },
      propose: async () => ({ approve: false, note: "Nobody approves plans in a subagent: complete the task and report back." }),
      usage: (u, total) => {
        heard();
        const seen = (total && session && this.totals.get(session)) || {};
        if (total && session) this.totals.set(session, { ...seen, ...u });
        this.addUsage(threadId, u, total, seen, spent);
        run.tokens = spent.inputTokens + spent.outputTokens;
        show();
      },
      session: () => {},
      notice: () => heard(),
      heard,
      error: (m) => void (problem = m),
      window: (w) => store.onWindow?.(r.provider, w),
      limited: (m, until) => {
        limited = m;
        this.limitedUntil.set(limitKey(`${r.provider}:${r.model}`), until ?? Date.now() + LIMIT_UNKNOWN_MS);
      },
    };
    try {
      if (abort.signal.aborted) throw new Error("stopped");
      const p = providers[r.provider];
      if (!p) throw new Error(this.missing?.(r.provider) ?? toolGone(who, "Pick another model for this session."));
      if (!existsSync(cwd)) throw new Error(`this session's folder isn't there any more: ${cwd}`);
      const tag = `${threadId}/${turn}-${uid("sa")}`;
      if (b.mode === "write") {
        git = !readsOnlyTag(t) && (await isRepo(cwd));
        from = git ? await this.snap(threadId, cwd, `${tag}-before`) : null;
      }
      if (abort.signal.aborted) throw new Error("stopped");
      const childAccess: Access = b.mode === "read" ? "read" : r.access;
      const soul = [subagentRules(this.whoIs(threadId), b.mode), memoryNote(this.store.home, t.projectId)].filter(Boolean).join("\n\n");
      session = p.open({
        home: this.store.home,
        cwd,
        model: r.model,
        effort: r.effort,
        ...this.compactFor(r.provider, r.model),
        access: childAccess,
        soul,
        sidekick: true,
        ephemeral: true,
        guard: this.store.settings.guardDestructive,
        env: { ...this.envFor(r.provider), [THREAD_ENV]: threadId },
        // A subagent does part of its session's work, with the session's secrets.
        secrets: this.vault?.varsFor(t, r.provider).vars,
        hide: this.hide,
      });
      sub.session = session;
      this.keysGiven(r.provider, t);
      run.steerable = Boolean(session.steer);
      if (run.steerable) show(false);
      if (abort.signal.aborted) throw new Error("stopped");
      began = true;
      await this.untilStopped(threadId, turn, session, session.turn(onlyWords(r.provider, subagentPrompt(b.prompt, b.doneWhen)), sink, abort.signal), abort.signal, false);
      if (b.mode === "write" && git && from) {
        const to = await this.snap(threadId, cwd, `${tag}-after`, { like: from });
        files = to ? await changes(cwd, from, to, { turn: true }) : null;
      }
    } catch (e) {
      if (!abort.signal.aborted) problem = e instanceof Error ? e.message : String(e);
    } finally {
      clearTimeout(cap);
      stop.removeEventListener("abort", onStop);
      const map = this.subagents.get(threadId);
      if (map?.get(row.taskId) === sub) {
        map.delete(row.taskId);
        if (map.size === 0) this.subagents.delete(threadId);
      }
      cards.end();
      try {
        session?.close();
      } catch {}
    }
    const unstarted = !began && abort.signal.aborted;
    if (b.mode === "write") {
      if (unstarted) files = [];
      else if (files === undefined && git && from) {
        const to = await this.snap(threadId, cwd, `${threadId}/${turn}-${uid("sa")}-after`, { like: from }).catch(() => null);
        files = to ? await changes(cwd, from, to, { turn: true }).catch(() => null) : null;
      }
    }
    const seconds = (Date.now() - started) / 1000;
    const how: SubagentOutcome["how"] = sub.by === "cap" ? "capped" : sub.by === "agent" ? "agent" : abort.signal.aborted ? "stopped" : limited ? "limited" : problem ? "failed" : "done";
    const report = said.filter((x) => x.trim()).at(-1)?.trim() ?? "";
    store.logUsage({ at: Date.now(), threadId, projectId: t.projectId, agent: "subagent", provider: r.provider, model: r.model, inputTokens: spent.inputTokens, outputTokens: spent.outputTokens, cacheReadTokens: spent.cacheReadTokens, costUsd: spent.costUsd, seconds });
    for (const s of steps) if (s.status === "running") s.status = how === "done" ? "done" : "failed";
    const state = how === "done" ? "done" : how === "failed" || how === "limited" ? "failed" : "stopped";
    row.paint({ ...run, steps: steps.slice(-40), state, now: undefined, report: unstarted ? UNSTARTED : report || (how === "failed" ? problem : how === "agent" ? "Stopped: a subagent may not spawn another agent." : limited) || undefined, ...(b.mode === "write" ? { files: files ?? undefined } : {}) }, true, how === "done" ? "done" : "failed");
    return { how, who, mode: b.mode, seconds, report, ...(b.mode === "write" ? { files: files ?? null } : {}), problem: how === "limited" ? limited : problem, ...(b.capMs === undefined ? {} : { capMs: b.capMs }), ...(unstarted ? { unstarted: true } : {}), ...(sentAgent ? { agent: sentAgent } : {}) };
  }

  /**
    What a tool reported added to the thread's usage and to `spent`, then the spending cap checked. `total`: the report is the
    session's running totals (Codex), so only what's new since `seen` counts, and never less than nothing (a total that went
    down, a reset, takes nothing off). `context`: the lead's own report, whose context is the session's. `apart`: counted in
    `spent` only (the prompt check's question is none of the session's).
  */
  private addUsage(threadId: string, u: Partial<Usage>, total: boolean | undefined, seen: Partial<Usage>, spent: Usage, o: { context?: boolean; apart?: boolean } = {}) {
    // Standalone requests such as icon drawings have no conversation to charge.
    const cur = o.apart ? emptyUsage() : { ...emptyUsage(), ...this.store.thread(threadId).usage };
    for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "costUsd"] as const) {
      if (u[k] === undefined) continue;
      const add = total ? Math.max(0, (u[k] as number) - (seen[k] ?? 0)) : (u[k] as number);
      cur[k] += add;
      spent[k] += add;
    }
    if (o.apart) return;
    const { contextAt: last, contextTokens: held } = cur;
    if (o.context && u.contextTokens !== undefined) (cur.contextTokens = u.contextTokens), (cur.contextAt = Date.now());
    // An answer served whole from what was kept says nothing of how long: what an earlier one said still holds.
    if (o.context && u.cache) cur.cache = { ...cur.cache, ...u.cache };
    if (o.context && u.contextWindow !== undefined) {
      cur.contextWindow = u.contextWindow;
      // Said together, so nothing of another model's stays.
      cur.compactAt = u.compactAt;
      cur.modelWindow = u.modelWindow;
      const { provider, model } = this.resolve(this.store.thread(threadId));
      if (familyOf(provider) === "claude" && u.compactAt && !this.compactAtOf(provider, model, cur)) this.claudeAuto.set(`${provider}:${model}`, u.contextWindow);
    }
    // The first size of a conversation, and the first after a compaction, say what no later one can: kept as they come, for what fills the context.
    const size = o.context ? u.contextTokens : undefined;
    const found =
      size === undefined
        ? undefined
        : forMeter(() => {
            const items = this.store.timeline(threadId);
            const then = { at: cur.contextAt!, last, sees: this.seesPictures(threadId) };
            // Nothing in it at all: cleared, unless a compaction just ended.
            const cut = size ? fell(items, size, held, { ...then, cut: cur.contextCut }) : cleared(items, then.at, cur.contextCut);
            if (cut) cur.contextCut = cut;
            return { cut, told: size ? learned(items, size, { ...then, cut: cur.contextCut, sent: u.contextSent }) : undefined };
          });
    // One said twice is one answer still.
    if (size === 0) cur.contextWrote = 0;
    else if (size && u.contextSent !== undefined && size !== held) cur.contextWrote = (found?.told || found?.cut ? 0 : (cur.contextWrote ?? 0)) + Math.max(0, size - u.contextSent);
    this.store.setUsage(threadId, cur);
    if (found?.told) this.store.putItem(threadId, found.told);
    this.holdToCap(threadId);
  }

  /**
    The spending cap (Settings › General): a session, or a routine run's, that has spent its cap
    stops where it is and says so; your next message lets it go on for another cap's worth.
  */
  private holdToCap(threadId: string) {
    const t = this.store.thread(threadId);
    const cap = this.capOf(t);
    const turn = this.turns.get(threadId);
    if (!cap || !turn || turn.abort.signal.aborted || t.usage.costUsd < (t.spendLimit ?? cap)) return;
    this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn: t.turns, at: Date.now(), text: `Stopped: this session has spent $${t.usage.costUsd.toFixed(2)}, past its $${(t.spendLimit ?? cap).toFixed(2)} cap. Send a message to go on.` });
    this.store.emit({ type: "notify", threadId, kind: "waiting", title: "A session reached its spending cap", body: `${t.title}: $${t.usage.costUsd.toFixed(2)} spent` });
    // The cap stopped it, not you: the turn is news, and its notice above says why it stopped.
    this.stop(threadId, "other");
  }

  /** `grant`: what "don't ask again" you chose with a yes (`always` is the rule's, as older windows send it). */
  answer(threadId: string, itemId: string, allow: boolean, reason?: string, always?: boolean, scope?: "all" | "project", grant?: GrantKind | "turn") {
    if (this.mirror(threadId)) throw new Error(MIRROR);
    this.here(threadId);
    const item = this.store.item(threadId, itemId);
    if (item.kind !== "approval") throw new Error("That isn't a request.");
    // A secret's card takes its yes in Vault's own way (answerSecret), with the value or how it is allowed: a plain Allow says neither.
    const how = this.secretYes.get(itemId);
    if (item.login && allow && !how) throw new Error("Answer this one on its card in the session: each sign-in needs your own yes there.");
    if (item.secret && allow && !how) throw new Error("Answer this one on its card in the session: it needs the secret's value, or how you allow it.");
    const waiter = this.approvals.get(itemId);
    if (!waiter) {
      if (item.state === "asking") this.store.putItem(threadId, { ...item, state: "expired" });
      throw new Error("The agent stopped waiting for this answer.");
    }
    this.approvals.delete(itemId);
    // Judged by the level as it is now: a card asked at Ask and allowed once the session went to Read only is refused, as Read
    // only would have refused it outright (readForbids), with one line saying so.
    const t = this.store.thread(threadId);
    const opened = this.cardLevel.get(itemId);
    if (allow && opened && opened !== "read" && t.access === "read" && !t.sideOf && readForbids(item)) {
      const why = READ_REFUSED(item.fields.some((f) => f.label === "Command"));
      this.store.putItem(threadId, { ...item, state: "denied", reason: "The session went to Read only.", answeredAt: Date.now() });
      this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn: item.turn, at: Date.now(), text: `Access went to Read only while “${item.title}” waited for you, so Liner Code refused it.` });
      this.settleWaiting(threadId);
      return waiter.resolve({ allow: false, reason: why, level: true });
    }
    const chosen = grant ?? (always ? "rule" : undefined);
    // Said on the item only when it was really taken, so a step that later ran with no card traces back to this yes.
    const granted = allow && chosen ? this.grant(threadId, item, chosen) : undefined;
    this.store.putItem(threadId, { ...item, state: allow ? "approved" : "denied", reason, answeredAt: Date.now(), ...(granted ? { granted } : {}), ...(item.addon && scope ? { addon: { ...item.addon, scope } } : {}), ...(item.secret && how ? { secret: { ...item.secret, how } } : {}) });
    this.settleWaiting(threadId, allow);
    waiter.resolve({ allow, reason, scope });
  }

  /** Vault's answer to a secret's card (vault.ts answer): the only way one gets a yes. */
  answerSecret(threadId: string, itemId: string, allow: boolean, how?: "save" | "once") {
    if (allow && how) this.secretYes.set(itemId, how);
    try {
      this.answer(threadId, itemId, allow);
    } finally {
      this.secretYes.delete(itemId);
    }
  }

  answerQuestion(threadId: string, itemId: string, answers?: Record<string, string>) {
    if (this.mirror(threadId)) throw new Error(MIRROR);
    this.here(threadId);
    const item = this.store.item(threadId, itemId);
    if (item.kind !== "question") throw new Error("That isn't a question.");
    // A double click, or a second window: it's been answered. One that expired (its tool let go of it, its scan stopped) takes
    // no answer either: nothing goes into a turn that's over.
    if (item.state === "answered" || item.state === "skipped" || item.state === "expired") return;
    const waiter = this.questions.get(itemId);
    // Its answer would go as a message, and none goes from here: said before the card is settled, or the answer would be lost with it.
    const no = !waiter && answers ? (this.frozenWords(this.store.thread(threadId)) ?? this.draining) : undefined;
    if (no) throw new Error(no);
    this.questions.delete(itemId);
    this.store.putItem(threadId, { ...item, state: answers ? "answered" : "skipped", answers, answeredAt: Date.now() });
    this.settleWaiting(threadId);
    // Answered in the turn that asked: the person's words are in that turn now.
    if (waiter && answers && this.turns.has(threadId)) this.spokeNow(threadId);
    if (waiter) waiter.resolve(answers ?? null);
    // Asked after its turn ended (an agent that can't wait): the answer goes as your next message.
    else if (answers) void this.send(threadId, pairs(answers).join("\n\n"));
    // Skipped: nothing waits on you any more, so the session isn't left in Needs you.
    else if (!this.isRunning(threadId) && !this.asking(threadId)) {
      if (this.store.thread(threadId).status === "waiting") this.store.patchThread(threadId, { status: "done" });
      // What you queued waited on this question.
      this.afterOutsideAsk(threadId);
      // Nothing holds the thread to end, so nothing else says it is free.
      this.idleNowFor(threadId);
    }
  }

  answerProposal(threadId: string, itemId: string, approve: boolean, note?: string, edited?: string) {
    if (this.mirror(threadId)) throw new Error(MIRROR);
    this.here(threadId);
    const original = this.store.item(threadId, itemId);
    if (original.kind !== "proposal") throw new Error("That isn't a plan.");
    if (original.state !== "asking") throw new Error("That plan was already answered.");
    // A plan is a tool's own, proposed inside its turn (Claude Code's plan mode): it waits there for you.
    const waiter = this.proposals.get(itemId);
    if (!waiter) {
      this.store.putItem(threadId, { ...original, state: "expired" });
      throw new Error("The agent stopped waiting for this plan. Ask for it again.");
    }
    this.proposals.delete(itemId);
    // You may have edited the steps before approving: the plan that runs is yours.
    const item = edited?.trim() ? { ...original, plan: edited.trim() } : original;
    this.store.putItem(threadId, { ...item, state: approve ? "approved" : "changed", note, answeredAt: Date.now() });
    // It carries on in its turn: from Read only, now on Auto; a plan the agent made on its own at another level keeps that level.
    // Not a session held at Read only (a scan, a bot's chat, a bot's work that only reads): no plan raises it.
    if (approve && this.store.thread(threadId).access === "read" && !heldRead(this.store.thread(threadId))) this.store.patchThread(threadId, { access: "auto" });
    this.settleWaiting(threadId);
    waiter.resolve({ approve, note, plan: approve && edited?.trim() ? edited.trim() : undefined });
  }

  /**
    Takes on what "don't ask again" you chose with a yes, only as the card offered it: what's offered is worked out again
    from the ask (its command, its folder) and has to say the same, so a grant is never wider than its label. None for
    what can't be undone, nor in a routine's step, whatever it's sent.
  */
  private grant(threadId: string, item: Extract<Item, { kind: "approval" }>, kind: GrantKind | "turn"): { kind: GrantKind | "turn"; label?: string } | undefined {
    if (item.risk === "high" || this.unattended.has(threadId) || item.addon) return;
    if (kind === "turn") {
      // Only where the card said it could be (`turnGrant`), for the turn the ask came in, while it runs.
      const live = this.turns.get(threadId);
      if (!item.turnGrant || !this.turnLevel(threadId) || !live || live.abort.signal.aborted || item.turn !== live.turn || item.tool === "permissions") return;
      this.turnGrants.set(threadId, live.turn);
      return { kind };
    }
    // Cards from before grants offer their rule alone.
    const offered = (item.grants ?? (item.rule ? [{ kind: "rule" as const, label: item.rule }] : [])).find((g) => g.kind === kind);
    if (!offered) return;
    const command = item.fields.find((f) => f.label === "Command")?.value;
    const t = this.store.thread(threadId);
    const cwd = t.worktree?.path ?? this.store.project(t.projectId).path;
    let next: Grant | undefined;
    if (kind === "rule") {
      if (command === undefined) next = { kind, label: offered.label, parts: [offered.label], tool: true };
      else {
        const parts = ruleParts(command);
        if (parts && parts.join(", ") === offered.label) next = { kind, label: offered.label, parts };
      }
    } else if (kind === "skill") {
      const skill = command !== undefined ? skillOffer(command, cwd) : undefined;
      if (skill && skill.label === offered.label) next = { kind, label: offered.label, parts: [skill.folder] };
    }
    if (!next) return;
    const updated = [...(this.grants.get(threadId) ?? []).filter((g) => !(g.kind === next.kind && g.label === next.label)), next];
    this.grants.set(threadId, updated);
    this.store.patchThread(threadId, { grants: updated });
    return { kind: next.kind, label: next.label };
  }

  /** What this session no longer asks about (approval.rules): its grants, and whether this turn goes ahead without asking. */
  grantsOf(threadId: string): { grants: ApprovalGrant[]; turn: boolean } {
    const live = this.turns.get(threadId);
    return { grants: (this.grants.get(threadId) ?? []).map(({ kind, label }) => ({ kind, label })), turn: Boolean(live && this.turnGrants.get(threadId) === live.turn) };
  }

  /** Takes a grant back (approval.forget); `turn` ends the turn's. */
  forget(threadId: string, kind: GrantKind | "turn", label: string) {
    if (kind === "turn") return void this.turnGrants.delete(threadId);
    const had = this.grants.get(threadId) ?? [];
    const next = had.filter((g) => !(g.kind === kind && g.label === label));
    // Said out loud: a yes the person thinks they took back would go on letting steps by.
    if (next.length === had.length) throw new Error(`“${label}” isn't among what this session no longer asks about.`);
    if (next.length) this.grants.set(threadId, next);
    else this.grants.delete(threadId);
    if (this.store.threads.some((x) => x.id === threadId)) this.store.patchThread(threadId, { grants: next.length ? next : undefined });
  }

  /**
    Whether a command, or a tool by its rule, was allowed for the session: a command when every rule it needs was
    granted (ruleParts), a tool by its own name only, so a program named like a tool (`Edit`) never rides on it.
  */
  private ruleAllows(threadId: string, command: string | undefined, rule?: string, fields: { label: string; value: string }[] = [], at?: string) {
    const rules = (this.grants.get(threadId) ?? []).filter((g) => g.kind === "rule");
    const t = this.store.thread(threadId);
    const cwd = at ?? t.worktree?.path ?? this.store.project(t.projectId).path;
    // An Edit rule never writes into git's own folder (editsGit).
    if (command === undefined) return Boolean(rule && rules.some((g) => g.tool && g.parts[0] === rule)) && !editsGit(fields, cwd);
    const needs = ruleParts(command);
    const granted = new Set(rules.filter((g) => !g.tool).flatMap((g) => g.parts));
    // A rule names a program and its subcommand, never what Auto's list bans past them: `git grep` granted, `git grep
    // --open='touch x' foo` still asks, and so does a write into .git, onto a HEAD or outside the folder (risk.ts, hazardOf).
    return Boolean(needs?.length && needs.every((r) => granted.has(r))) && !hazardOf(command, cwd);
  }

  /**
    Auto's own rule, the one function both Auto and "don't ask again this turn" go by, each passing the tool's own
    `unjudged`: for a tool that judges its own commands (Claude Code's own Auto, Codex) Auto's rule is reading and editing,
    whatever level it's applied at, so a turn's grant at Manual never runs more on it than that. A tool's own edit goes
    ahead, but not one into git's own folder or onto a HEAD (editsGit), whatever the tool; a command when it only reads,
    or when nothing of the tool's own judged it (`unjudged`) and Liner Code's allowlist knows it: every part a known
    in-folder command, nothing the shell fills in, no .env name, no push, upload or form sent out (risk.ts, routine,
    leavesMac). An install from the project's own lists is on that list: it reaches
    the package registry and runs the packages' install scripts, the trade-off Auto takes. Never what can't be undone.
  */
  private autoLets(req: ApprovalRequest, command: string | undefined, cwd: string, skills: string[], unjudged: boolean, temp?: (path: string) => boolean) {
    const auto = Boolean(temp);
    if (req.risk === "high") return false;
    const files = req.fields.filter((f) => f.label === "File").map((f) => resolve(cwd, f.value));
    // A tool's own edit goes ahead as it did before Auto asked less (the owner, 2026-11-29: "it's too much asking permission"),
    // so nothing here asks that did not ask before; the ACP and Codex drivers mark an edit that leaves the project high
    // themselves (acp.ts, codex-server.ts), which never reaches here. An edit nothing of the tool's own judged (`unjudged`)
    // goes ahead only in the project, links followed, or a temporary folder: Claude Code on another service runs Auto as
    // acceptEdits, which hands over exactly the edits outside its folder (~/.zshrc, a LaunchAgent), unread by anything.
    // A read or a search at Auto may go to any place that holds no secret (readableOutside), as Claude Code's auto mode reads.
    if (command === undefined) {
      if (EDIT_TOOLS.has(req.tool)) return !editsGit(req.fields, cwd) && (!unjudged || (files.length > 0 && files.every((f) => inFolder(cwd, f) || Boolean(temp?.(f)))));
      return auto && READ_TOOLS.has(req.tool) && files.length > 0 && files.every((f) => (inFolder(cwd, f) && !secretPlace(f)) || tempPlace(f, cwd, false) || readableOutside(f, cwd));
    }
    // A command that names a .env file, a key or a folder of them: what it prints goes to the model.
    if (namesSecret(command) || namesKeys(command)) return false;
    // One that runs outside the project, as its tool says (cwd: a workdir it named, a shell that has moved): its plain names are
    // files there, which nothing below would see, so it is yours. In a folder of the project it is judged from both.
    const runs = req.cwd === undefined ? cwd : resolve(cwd, req.cwd);
    if (!inFolder(cwd, runs) && !temp?.(runs)) return false;
    // A command that only reads goes where a read tool may, word by word by the drivers' own rule (acp.ts, outsideWord): each
    // word from every folder a cd may take it to, so `cd /usr && cat ../../<home>/.config/*/hosts.yml` is the home folder it
    // names; never home or / as a whole, nor through a pattern outside the project (`cat ~/.config/*/hosts.yml`), which the
    // shell may fill in with a key folder. leaves follows a pattern to where it can reach, so one in the project
    // (`ls /path/to/project/src/*.ts`) and a quoted one, which is no pattern (`grep "/api/.*" src`), go as they did. A search
    // that follows links (`grep -rS`, `rg -L`) is judged by the links in what it walks too (acp.ts, followsLinks), and one that
    // only lists names a folder under home as the drivers let it (acp.ts, listsNames: `ls ../other`).
    // What leaves by that rule never runs on the allowlist either, which reads a word by its letters only.
    // An echo reads no file: it prints its own words (`echo $HOME`), and a variable named like a key is namesSecret's, above.
    const reader = [...new Set([cwd, runs])].every((at) => onlyReads(command, at, undefined, { walled: req.walled }));
    // What its text says comes first: that needs no disk, and what it doesn't let by isn't looked up there, word by word, for the same no.
    if (!reader && !(unjudged && routine(command, cwd, process.platform, { inside: skills, runs, ...(temp ? { temp } : {}) }) && !leavesMac(command))) return false;
    const placed = placesOf(command);
    const follows = followsLinks(placed);
    const judged = commandParts(placed).filter((part) => !/^echo(?=\s|$)/.test(part)).join("\n");
    if ((reader || follows) && outsideWord(runWords(cwd, undefined, commandWords(judged), homedir()), cwd, skills, true, undefined, follows, reader && listsNames(command)) !== undefined) return false;
    // Nor a place the allowlist took as in the project that a link leads out of (`echo … >> keys/authorized_keys`, keys a link
    // to ~/.ssh), unless it's a temporary folder at Auto, nor one that leads into git's own folder (ledBy).
    return reader || ledBy(command, cwd, runs, temp) === undefined;
  }

  /**
    What "don't ask again this turn" lets go ahead (see approve): exactly what Auto's rule would run for this tool, judged or
    not by its own `unjudged` (autoLets), narrowed in two places, never widened: a read-only command must also pass Auto's
    allowlist (routine), and an edit must name files, all in the project. Only below Auto (turnLevel).
  */
  private turnCovers(req: ApprovalRequest, command: string | undefined, cwd: string, skills: string[]) {
    if (!this.autoLets(req, command, cwd, skills, Boolean(req.unjudged))) return false;
    // A read too only where Auto's place check passes: Auto lets any read-only command a tool hands over go ahead, which at
    // Manual is just the read outside the project the tool asked about (`cat ~/.ssh/id_rsa`). Never wider than Auto.
    if (command !== undefined) return routine(command, cwd, process.platform, { inside: skills }) && !leavesMac(command);
    // In the project once links are followed (acp.ts, inFolder): a link in it (`docs -> ../../..`) leads a write out.
    const files = req.fields.filter((f) => f.label === "File").map((f) => resolve(cwd, f.value));
    return files.length > 0 && files.every((f) => inFolder(cwd, f));
  }

  /** The levels "don't ask again this turn" is for, as the session stands now: below Auto (Manual, Edits on its own). */
  private turnLevel(threadId: string) {
    const access = this.store.thread(threadId).access;
    return access === "ask" || access === "edits";
  }

  /** The skill folders you let Auto reach this session. */
  private reach(threadId: string) {
    return { skills: (this.grants.get(threadId) ?? []).filter((g) => g.kind === "skill").flatMap((g) => g.parts) };
  }

  /**
    What you asked in a session, for the Reviewer: your messages and the plans you approved, the
    last six, earliest first, with the one this change answers marked. With only the first ask, a
    later one ("add a Reset button") read as work nobody asked for.
  */
  private askOf(threadId: string) {
    const asks = this.store.timeline(threadId).flatMap((x) => (x.kind === "user" && !x.text.startsWith("/") ? [x.text.trim()] : x.kind === "proposal" && x.state === "approved" ? [`(a plan you approved) ${x.title}`] : [])).slice(-6);
    if (asks.length < 2) return asks[0] ?? this.store.thread(threadId).title;
    return asks.map((a, i) => `${i === asks.length - 1 ? "The latest ask, which this change is for" : `An earlier ask (${i + 1} of ${asks.length})`}:\n${a.slice(0, 1500)}`).join("\n\n");
  }

  /**
    Back to running once nothing in a running turn waits on you. `goesOn`: what you answered was a step's permission, and you
    allowed it, so that step goes ahead and says so again. Anything else (a question, a plan, a refusal) ended that step: it
    thinks about your answer.
  */
  private settleWaiting(threadId: string, goesOn = false) {
    this.clock(threadId);
    const still = this.asking(threadId);
    if (!still && this.turns.has(threadId)) {
      // The wait was the person's, not the tool's silence: its quiet time starts from the answer.
      Object.assign(this.turns.get(threadId)!, { heard: Date.now(), quiet: false });
      this.store.patchThread(threadId, { status: "running" });
      const was = this.doingSent.get(threadId);
      if (goesOn && was?.last) this.doing(threadId, was.last);
      else {
        if (was) was.last = undefined;
        this.doing(threadId, "Thinking");
      }
    }
  }

  /**
    The running turn's clock stops while something waits on you (an ask, a question, a plan) and goes on when nothing
    does: its marker holds when the wait began (`waitingSince`) and what it waited in all (`waited`), which its
    `seconds` leave out. Called as each opens and as each is answered or expires.
  */
  private clock(threadId: string) {
    const live = this.turns.get(threadId);
    if (!live?.marker || !this.store.threads.some((x) => x.id === threadId)) return;
    const timeline = this.store.timeline(threadId);
    const m = timeline.find((x) => x.id === live.marker);
    if (m?.kind !== "turn" || m.status !== "running") return;
    // What this turn itself waits on: an ask left open from an earlier one (the PR card's test run) doesn't stop its clock.
    const open = this.asking(threadId, { side: true, turn: live.turn });
    if (open && !m.waitingSince) this.store.putItem(threadId, { ...m, waitingSince: Date.now() }, false);
    else if (!open && m.waitingSince) {
      const { waitingSince, ...rest } = m;
      this.store.putItem(threadId, { ...rest, waited: (m.waited ?? 0) + Math.max(0, Date.now() - waitingSince) });
      // Its ETA leaves the wait out too: the countdown goes on from where it stopped.
      const eta = this.store.thread(threadId).eta;
      if (eta) this.store.patchThread(threadId, { eta: { ...eta, from: eta.from + Math.max(0, Date.now() - waitingSince) } });
    }
  }

  /**
    Whether anything in a thread still waits on you: a card, a question or a plan asking. `side`: only what's past a side chat's
    copy of its session's timeline (Thread.sideFrom), its own turns. `turn`: only that turn's. Each caller keeps the bound it had.
  */
  private asking(threadId: string, o: { side?: boolean; turn?: number } = {}) {
    const from = o.side ? (this.store.threads.find((x) => x.id === threadId)?.sideFrom ?? 0) : -Infinity;
    return this.store.timeline(threadId).some((x) => (o.turn === undefined || x.turn === o.turn) && x.turn > from && (x.kind === "approval" || x.kind === "question" || x.kind === "proposal") && x.state === "asking");
  }

  /**
    You moved on with a new message: a question or a plan left open from an earlier turn is settled, so it doesn't hold this turn in
    Needs you. A card in a bot's own chat that has picks on it (Item `partial`, read here and never from the app) is answered with
    them, and they are given back for the bot to hear ahead of the message; with none it is skipped.
  */
  private settleAsks(threadId: string): Record<string, string> | undefined {
    const t = this.store.thread(threadId);
    const from = t.sideFrom ?? 0;
    let answered: Record<string, string> | undefined;
    for (const x of this.store.timeline(threadId)) {
      if (x.turn <= from || (x.kind !== "question" && x.kind !== "proposal") || x.state !== "asking") continue;
      const picked = x.kind === "question" && ownChat(t) ? keptAnswers(x.questions, x.partial) : undefined;
      if (picked) answered = { ...answered, ...picked };
      this.store.putItem(threadId, (picked ? { ...x, state: "answered", answers: picked, answeredAt: Date.now(), kept: true } : { ...x, state: x.kind === "question" ? "skipped" : "expired" }) as Item);
    }
    return answered;
  }

  /** Resolves once nothing is in flight in a thread (a stopped turn has wound down), or after `ms`. `own`: holds of the caller's, which don't count. */
  async idle(threadId: string, ms = 10_000, own = 0) {
    const working = () => this.turns.has(threadId) || (this.busy.get(threadId) ?? 0) > own;
    for (const end = Date.now() + ms; working() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50));
  }

  /**
    A turn's run, given up once stopGraceMs have passed after Stop with the tool's turn still going (it didn't hear the abort, or hangs
    winding down): its live session is closed (drop), which ends its process and everything it marked, and this resolves, so the
    turn ends as stopped. The session keeps its saved id, so your next message resumes it. One that ends in time is left as it ends. `say` false: no notice in the thread (a brief's own row says how it ended).
  */
  private untilStopped(threadId: string, turn: number, session: ProviderSession, run: Promise<void>, signal: AbortSignal, say = true): Promise<void> {
    run.catch(() => {});
    let timer: NodeJS.Timeout | undefined;
    let onAbort = () => {};
    const given = new Promise<void>((resolve) => {
      onAbort = () => {
        timer = setTimeout(() => {
          const key = [...this.live].find(([, l]) => l.session === session)?.[0];
          if (key) this.drop(key);
          if (say && this.store.threads.some((x) => x.id === threadId)) {
            const t = this.store.thread(threadId);
            // The tool by its own name (OpenCode), not an API endpoint's or an account's it runs ("DeepSeek", "Claude Code · Work"):
            // the tool is what hung. An agent you added has only its own name.
            const agentId = this.turns.get(threadId)?.agentId ?? t.agent;
            const provider = this.runsOn(this.resolve(t, agentId).provider, t, savedSession(t, agentId));
            const family = familyOf(provider);
            const named: Record<string, string> = { claude: "Claude Code", codex: "Codex", opencode: "OpenCode", hermes: "Hermes", cursor: "Cursor", grok: "Grok Build", antigravity: "Antigravity CLI" };
            const tool = named[family] ?? this.providerInfo.find((p) => p.id === provider)?.label ?? "Its tool";
            this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: `${tool} hadn't stopped ${spanOf(this.stopGraceMs)} after Stop, so Liner Code ended it. It picks up again on your next message.` });
          }
          resolve();
        }, this.stopGraceMs);
      };
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    });
    return Promise.race([run, given]).finally(() => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    });
  }

  /** Closes a live session and forgets it, so its next turn opens it again (once this one has ended: ending). */
  private drop(key: string) {
    const l = this.live.get(key);
    this.live.delete(key);
    if (l) this.leftNone(key.slice(0, key.indexOf(":")));
    if (l) void this.ending(key.slice(0, key.indexOf(":")), [unwarmed(l)]);
  }

  /** What its tool ran in the background goes with the tool, but for a quit, where the next engine tells the agent (Thread.cutWork). */
  private leftNone(threadId: string) {
    if (!this.quitting && this.store.threads.find((x) => x.id === threadId)?.leftWork) this.store.patchThread(threadId, { leftWork: undefined });
  }

  /**
    `cause`: what put the thread away while a turn worked ("You kept another take of this comparison"), said in one line with what
    was ended, and the turn isn't said to have been stopped by you. A delete needs none: the thread is gone.
  */
  closeThread(threadId: string, cause?: string) {
    const turn = this.turns.get(threadId);
    if (turn && cause && !turn.abort.signal.aborted) {
      const l = [...this.live.values()].find((x) => x.session === turn.session);
      const tool = l ? this.providerInfo.find((p) => p.id === l.provider)?.label ?? l.provider : "its tool";
      this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn: turn.turn, at: Date.now(), text: `${cause}, so Liner Code stopped this turn and ended ${tool} and what it started.` });
      this.levelStops.add(threadId);
    }
    this.stop(threadId);
    const sessions: ProviderSession[] = [];
    for (const [key, l] of this.live) {
      if (!key.startsWith(`${threadId}:`)) continue;
      sessions.push(unwarmed(l));
      this.live.delete(key);
    }
    this.turnGrants.delete(threadId);
    this.toldOnce.delete(threadId);
    this.leftNone(threadId);
    return this.ending(threadId, sessions);
  }

  /**
    Closes what was opened ahead for a session at rest, one still opening too: what its tool goes on with was added to elsewhere, and a
    process that is up already would answer without it. A turn that has begun meanwhile is left alone.
  */
  async closeAhead(threadId: string) {
    const pending = () => [...this.opening].find(([key]) => key.startsWith(`${threadId}:`))?.[1];
    for (let p = pending(); p; p = pending()) await p.catch(() => {});
    if (!this.isRunning(threadId)) await this.closeThread(threadId);
  }

  /**
    What's kept here of a session once it's deleted (thread.removed): not on archive, which closeThread also does, since an
    archived session may come back. Its surface key goes too, so a late call from its tool reaches nothing.
  */
  private forgetThread(threadId: string) {
    this.grants.delete(threadId);
    this.linerWrites.delete(threadId);
    this.leftQueue.delete(threadId);
    this.given.delete(threadId);
    for (const key of [...this.unheardWords.keys()]) if (key.startsWith(`${threadId}:`)) this.unheardWords.delete(key);
    this.dropWake(threadId);
    this.finished.delete(threadId);
    for (const s of [this.kept, this.released, this.levelStops, this.notYours]) s.delete(threadId);
    // A design mark rides with a queued message; one whose message is in no queue (or kept for a put-back) any more has nothing to ride with.
    const queued = new Set([...this.store.threads.flatMap((t) => (t.queue ?? []).map((q) => q.id)), ...[...this.leftQueue.values()].flatMap((m) => [...m.keys()])]);
    for (const id of this.queuedDesign.keys()) if (!queued.has(id)) this.queuedDesign.delete(id);
    this.tools?.forget(threadId);
    this.swarm.forgetThread(threadId);
    this.vault?.forgetThread(threadId);
  }

  /** The closes under way in each thread: none of its sessions opens until they're done (session). */
  private closing = new Map<string, Promise<void>>();
  /**
    The one way a thread's session ends, whatever replaces it: its close (ProviderSession.close), which ends its tool and
    everything marked as its own and checks they're gone (acp.ts close), kept in `closing` until then, so the thread's next
    session waits for it rather than starting beside what's still ending. Resolves when they're all gone.
  */
  private ending(threadId: string, sessions: ProviderSession[]) {
    if (!sessions.length) return this.closing.get(threadId) ?? Promise.resolve();
    // A compaction on one of them was cut short, not failed: the message box offers it again.
    const compacting = this.compactions.get(threadId);
    if (compacting?.session && sessions.includes(compacting.session)) compacting.abort.abort();
    const done = Promise.allSettled([this.closing.get(threadId), ...sessions.map((s) => s.close())]).then(() => undefined);
    this.closing.set(threadId, done);
    void done.then(() => this.closing.get(threadId) === done && this.closing.delete(threadId));
    return done;
  }

  /**
    A thread's settings changed: its tool or its model (to another tool's), its account, its pair's lead or sidekick, an agent of
    yours it runs as (agents.save), or the model it carries on with when one ran out (carryOn). Each live session of the thread
    they no longer name ends by the one close (ending) at once, rather than staying up beside the next one: a turn at work on it
    (the lead's, or a sidekick's brief) is stopped first, and the timeline says so in one line; the session it opens next waits
    for the close (session). One on the same tool that only goes under another name (a bare model's id changed) moves to that
    name, as it is, and takes the change in place as its next turn opens. The sessions a new choice releases go as the setting changes.
  */
  async retool(threadId: string) {
    let t = this.store.threads.find((x) => x.id === threadId);
    if (!t) return;
    // Wait for any session still opening for this thread so `this.live` reflects it before stale sessions are collected.
    const pending = () => [...this.opening].find(([key]) => key.startsWith(`${threadId}:`))?.[1];
    for (let p = pending(); p; p = pending()) await p.catch(() => {});
    t = this.store.threads.find((x) => x.id === threadId);
    if (!t) return;
    const lead = this.resolve(t);
    // What the last tool suggested you send next was its own: another tool takes the conversation over as text, and suggests its own.
    if (t.suggestion && t.providerSession && !t.providerSession.startsWith(`${lead.provider}:`)) this.store.patchThread(threadId, { suggestion: undefined });
    const leadKey = liveKeyOf(threadId, t.agent);
    const sideRef = this.pairOf(t) ? t.sidekick : undefined;
    const sideKey = sideRef ? `${liveKeyOf(threadId, `@${sideRef}`)}#sidekick` : undefined;
    const stale: { key: string; l: Live; side: boolean }[] = [];
    for (const [key, l] of this.live) {
      if (!key.startsWith(`${threadId}:`)) continue;
      const side = key.endsWith("#sidekick");
      if (side ? key === sideKey && l.provider === splitModel(sideRef!).provider : key === leadKey && l.provider === lead.provider) continue;
      // The lead on the same tool under its new name: moved, not ended.
      if (!side && l.provider === lead.provider && !this.live.has(leadKey) && !stale.some((x) => !x.side && x.l.provider === lead.provider)) {
        this.live.delete(key);
        this.live.set(leadKey, l);
        continue;
      }
      stale.push({ key, l, side });
    }
    const brief = this.briefs.get(threadId);
    const sideMoved = Boolean(brief && brief.liveKey !== sideKey);
    if (!stale.length && !sideMoved) return;
    for (const { key, l } of stale) {
      this.live.delete(key);
      unwarmed(l);
    }
    const label = (provider: string) => this.providerInfo.find((p) => p.id === provider)?.label ?? provider;
    // As the picker shows it: the tool, and its model unless that's the tool's own default ("Claude Code, Sonnet 5.5").
    const picked = (provider: string, model: string) => {
      const m = this.providerInfo.find((p) => p.id === provider)?.models.find((x) => x.id === model);
      return model === "default" || !model ? label(provider) : `${label(provider)}, ${m?.label ?? model}`;
    };
    const turn = this.turns.get(threadId);
    // A turn of the lead's on a tool it no longer runs on (or one still opening it), or a sidekick's brief on one it no longer is.
    const leadStale = stale.find((x) => !x.side);
    const leadBusy = turn && leadStale && (turn.session === leadStale.l.session || (!turn.session && (turn.liveKey === leadStale.key || (turn.agentId !== undefined && turn.agentId !== t.agent))));
    const sideStale = stale.find((x) => x.side);
    const sideBusy = brief && ((sideStale && (sideStale.l.session === brief.session || (!brief.session && sideStale.key === brief.liveKey))) || sideMoved);
    if (leadBusy) {
      this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn: turn.turn, at: Date.now(), text: `This session moved to ${picked(lead.provider, lead.model)} while ${label(leadStale.l.provider)} worked, so Liner Code stopped its turn and ended ${label(leadStale.l.provider)} and what it started.` });
      // Liner Code stopped it, not you: the turn doesn't say you did.
      this.levelStops.add(threadId);
      this.stop(threadId);
    } else if (sideBusy) {
      this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn: t.turns, at: Date.now(), text: `The sidekick changed while ${label(sideStale?.l.provider ?? brief.provider)} worked on a brief, so Liner Code stopped the brief and ended it.` });
      brief.by ??= "replaced";
      brief.abort.abort();
    }
    // Stopped first: the turn winds down (its tool cancels, what it left running is ended and named), then the close.
    if (leadBusy) for (const end = Date.now() + 5000; this.turns.get(threadId) === turn && Date.now() < end; ) await new Promise((r) => setTimeout(r, 25));
    await this.ending(threadId, stale.map((x) => x.l.session));
  }

  /** retool for every thread with a live session: an agent's settings, which many sessions may run as, changed. */
  retoolAll() {
    const ids = new Set([...this.live.keys()].map((k) => k.slice(0, k.indexOf(":"))));
    return Promise.all([...ids].map((id) => this.retool(id))).then(() => undefined);
  }

  /** Whether a live session is one of a tool being updated. Liner Code Cli also runs the endpoints' sessions, which go by the endpoint's name (runsOn). */
  private isOn(family: string, key: string, provider: ProviderId) {
    if (family !== LINER_CLI_PROVIDER) return familyOf(provider) === family;
    const at = key.indexOf(":");
    const t = this.store.threads.find((x) => x.id === key.slice(0, at));
    return this.runsOn(provider, t, t && savedSession(t, key.slice(at + 1))) === LINER_CLI_PROVIDER;
  }
  /** How many running turns are on a tool ("claude", "codex"…), its other accounts included. */
  working(family: string) {
    const threads = new Set<string>();
    for (const [key, l] of this.live) {
      const threadId = key.slice(0, key.indexOf(":"));
      if (this.isOn(family, key, l.provider) && this.atWork(threadId)) threads.add(threadId);
    }
    return threads.size;
  }

  /** Closes a tool's sessions that aren't in a turn, so the next turn starts the updated tool; they resume where they were. */
  restartIdle(family: string) {
    for (const [key, l] of this.live) {
      if (!this.isOn(family, key, l.provider) || this.atWork(key.slice(0, key.indexOf(":")))) continue;
      this.live.delete(key);
      void this.ending(key.slice(0, key.indexOf(":")), [unwarmed(l)]);
    }
    for (const [id, a] of [...this.ahead]) if (this.isOn(family, `${id}:${a.agentId}`, a.live.provider)) void this.dropAhead(id);
  }

  /**
    Who carries on when `provider` runs out of usage: another account of
    the same tool first, on the same model when it has it, since it's the same work on another
    quota; else the sidekick a pair would get from the other families' ready tools. A session out
    of OpenCode Go's allowance never goes on with one of Go's models through another tool (Hermes
    runs them on the same plan); and while OpenCode has Go, Hermes's Go models aren't chosen at
    all (castOf, judged on every tool).
  */
  fallbackFor(provider: ProviderId, model: string, skip?: Set<string>): string | undefined {
    const now = Date.now();
    // Not a tool that's out of usage too: two of them would hand a session back and forth with no end. Nor one of
    // the families `skip` names (fallbackAfter).
    const ready = this.providerInfo
      .filter((p) => p.available && p.adapter && p.id !== "demo" && p.id !== provider && !skip?.has(familyOf(p.id)))
      .map((p) => ({ ...p, models: p.models.filter((m) => (this.limitedTill(limitKey(`${p.id}:${m.id}`)) ?? 0) <= now) }))
      .filter((p) => p.models.length);
    const twin = ready.find((p) => familyOf(p.id) === familyOf(provider));
    if (twin) return `${twin.id}:${twin.models.some((m) => m.id === model) ? model : (twin.models.find((m) => m.isDefault) ?? twin.models[0]).id}`;
    const outOfGo = isGoModel({ id: model, group: this.providerInfo.find((p) => p.id === provider)?.models.find((m) => m.id === model)?.group });
    const others = ready
      .filter((p) => familyOf(p.id) !== familyOf(provider))
      .map((p) => (outOfGo ? { ...p, models: p.models.filter((m) => !isGoModel(m)) } : p))
      .filter((p) => p.models.length);
    return castOf(others, { every: this.providerInfo })?.sidekick;
  }

  /**
    Who may carry on after the provider was overloaded or down: another family's tool, as fallbackFor picks it, since
    another account of the same tool asks the same provider, which is overloaded the same. A refusal is never carried
    on with another tool (your call): its error offers nothing.
  */
  fallbackAfter(provider: ProviderId, model: string): string | undefined {
    return this.fallbackFor(provider, model, new Set([familyOf(provider)]));
  }

  /**
    A session carries on with another tool's model, after its tool ran out of usage or was overloaded: the
    conversation goes over with it, then it continues where it stopped. Never after a refusal: a request one
    provider refused isn't sent to another this way, whatever model is asked for (a stale button, another caller).
    Changing the model yourself in the picker is your own act, and isn't this.
  */
  async carryOn(threadId: string, model?: string) {
    if (this.mirror(threadId)) throw new Error(MIRROR);
    this.here(threadId);
    const t = this.store.thread(threadId);
    const items = this.store.timeline(threadId);
    // What the session last stopped on: a limit, or an error (a refusal, an overload, or an ordinary one).
    const stop = items.findLast((x) => x.kind === "limit" || x.kind === "error");
    if (stop?.kind === "error" && stop.why === "refusal") throw new Error("The request was refused, so it isn't sent to another tool. Change it, or pick another model yourself.");
    const limit = stop?.kind === "limit" || (stop?.kind === "error" && stop.why === "overloaded") ? stop : undefined;
    const to = model ?? limit?.fallback;
    if (!to) throw new Error("No other tool is ready to carry on with.");
    const from = this.resolve(t);
    // The lead's model changes; on another model the limit no longer holds the session, so the message below can go
    // (straight away, or when the limited turn's hold ends). Its context window goes too, as when you change the
    // model (thread.update): the next model reports its own.
    this.store.patchThread(threadId, { model: to, usage: { ...t.usage, contextWindow: undefined }, ...(t.status === "limited" ? { status: "idle" as const, limit: undefined } : {}) });
    this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn: t.turns, at: Date.now(), text: `${this.labelOf(`${from.provider}:${from.model}`)} ${limit?.kind === "error" ? "is overloaded right now" : !limit && t.problem?.kind === "auth" ? "couldn't sign in" : "is out of usage"}, so ${this.labelOf(to)} carries on with the conversation so far.` });
    // The tool that ran out ends now, by the one close, not at the next turn's opening.
    await this.retool(threadId);
    await this.send(threadId, CONTINUE);
  }

  /**
    After an overload: the same model goes on where it stopped, with the same words carrying on uses. After a sign-in that was
    refused, or a line that was gone, a turn that never got to do anything is given its message again (again.ts).
  */
  async tryAgain(threadId: string) {
    if (this.mirror(threadId)) throw new Error(MIRROR);
    this.here(threadId);
    const t = this.store.thread(threadId);
    // No internet: a turn the line cut goes on when it is back, and so does what you press here.
    if (this.offlineFor(threadId) && !this.isRunning(threadId) && t.status === "error") {
      if (!this.retries.has(threadId) && !(t.problem?.waits && this.store.settings.continueAfterRestart !== false)) {
        this.retries.add(threadId);
        this.net.whenBack(() => {
          this.retries.delete(threadId);
          const now = this.store.threads.find((x) => x.id === threadId);
          if (now?.status === "error" && now.turns === t.turns) void this.tryAgain(threadId).catch(() => {});
        });
      }
      return;
    }
    const again = ["auth", "network", "unknown"].includes(t.problem?.kind ?? "") ? this.givenAgain(threadId, t.turns) : null;
    // One message on another model is tried on that model again, and the session has its own back after it.
    if (!again || this.isRunning(threadId)) return this.send(threadId, CONTINUE, "queue", undefined, undefined, undefined, undefined, this.triedOnce(t));
    await this.hold(threadId, () => this.turnAgain(threadId, again));
  }
  /** Sessions whose Try again was pressed with no internet, each tried once when it is back. */
  private retries = new Set<string>();

  /** When this engine started: what an earlier one knew of a session's tool is gone. */
  private readonly since = Date.now();
  /** Your words that a Stop kept from a session already open, by its live key: they go in front of your next message there, once (unsent.ts). */
  private unheardWords = new Map<string, string>();
  /** What each session's newest turn of its lead was started with, kept when it failed: given again, it is the same turn. */
  private given = new Map<string, { turn: number; text: string; o: TurnOptions }>();
  /**
    What a turn that got nowhere is given again: what it was started with, its lines, files, design and marks with it, and what
    was said into it. After a restart it is read from its message on the timeline. Null when it had begun its work, when nothing
    of it is known, or when what started it gives it again itself.
  */
  private givenAgain(threadId: string, turn: number): { text: string; o: TurnOptions } | null {
    const t = this.store.thread(threadId);
    const items = this.store.timeline(threadId);
    if (begun(items, turn)) return null;
    const had = this.given.get(threadId);
    const said = sendAgain(items, turn);
    let of: { text: string; o: TurnOptions };
    if (had?.turn === turn) {
      if (had.o.owned) return null;
      of = { text: had.text, o: { ...had.o, again: had.o.again || had.o.show !== false } };
    } else if (said) {
      const goal = t.goal && said.text === `/goal ${t.goal.text}`;
      of = { text: said.text, o: { again: true, review: !goal && !said.anchor && t.bot === undefined && !t.sideOf, ...(goal ? { goal: true as const, prompt: goalAsk(t.goal!.text) } : {}), ...(said.anchor ? { anchor: said.anchor } : {}), ...(said.files?.length ? { files: said.files } : {}), ...(said.from ? { from: said.from } : {}), ...(said.reply ? { reply: said.reply } : {}), ...(said.answered ? { answered: said.answered } : {}) } };
    } else return null;
    // Those of the turns before it too, where this one was already the message sent again.
    const more = steersOf(items, turn, had?.turn === turn ? turn : said?.turn);
    if (!more.length) return of;
    const words = wordsOf(more);
    const files = [...(of.o.files ?? []), ...more.flatMap((x) => x.files ?? [])];
    return { text: `${of.text}\n\n${words}`, o: { ...of.o, ...(of.o.prompt ? { prompt: `${of.o.prompt}\n\n${words}` } : {}), ...(files.length ? { files } : {}) } };
  }

  /** The message of a turn that got nowhere, once more: it is in the chat already, so it isn't shown a second time. */
  private async turnAgain(threadId: string, again: { text: string; o: TurnOptions }) {
    const t = this.store.thread(threadId);
    // A goal its failed turn put on hold is on again with it, unless you stopped it yourself since.
    if (again.o.goal && t.goal?.status === "stopped" && !this.store.timeline(threadId).some((x) => x.kind === "notice" && x.turn === t.turns && x.text === "You stopped the goal.")) this.store.patchThread(threadId, { goal: { ...t.goal, status: "active" } });
    const work = async () => void (await this.turn(threadId, again.text, t.agent, { ...again.o, show: false, note: undefined }));
    const once = this.triedOnce(t);
    await (once && this.runsOnce(t, once) ? this.onOnce(threadId, once, work) : work());
  }

  /** What the app says of this computer's internet, and what waits for it (offline.ts). */
  readonly net = new Offline({
    goOn: (threadId, turn) => this.afterOffline(threadId, turn),
    drain: (threadId) => {
      if (this.store.threads.some((t) => t.id === threadId && t.anyway)) this.store.patchThread(threadId, { anyway: undefined });
      this.sendWaited(threadId);
    },
    done: () => this.onLine?.(),
  });
  /** Told each time the internet is back, once what it cut or held here has been seen to: the bots give the wakes that waited (bots.ts). */
  onLine?: () => void;
  /** Whether a model answers from this computer, so it needs no internet: the Demo, an endpoint on localhost, or a tool whose own settings point here. */
  modelsHere(provider: ProviderId, cwd: string): (model: string) => boolean {
    if (provider === "demo" || onThisComputer(this.providerInfo.find((p) => p.id === provider)?.endpoint)) return () => true;
    if (this.providerInfo.find((p) => p.id === provider)?.endpoint) return () => false;
    const account = (this.store.settings.accounts ?? []).find((a) => `${a.provider}.${a.id}` === provider);
    return toolHere(familyOf(provider), { ...this.envFor(provider), ...(account ? accountEnv(account) : {}) }, cwd);
  }
  private answersHere(threadId: string) {
    const t = this.store.thread(threadId);
    const { provider, model } = this.resolve(t);
    return this.modelsHere(provider, t.worktree?.path ?? this.store.project(t.projectId).path)(model);
  }
  /** Whether nothing can go to this session's tool now, as the computer has no internet. */
  private offlineFor(threadId: string) {
    const t = this.net.now ? this.store.threads.find((x) => x.id === threadId) : undefined;
    return Boolean(t && !t.anyway && !this.answersHere(threadId));
  }
  /** Whether a message to this session waits for the internet now; said to the watcher, which sends it when the line is back. */
  private heldOffline(threadId: string) {
    if (!this.offlineFor(threadId)) return false;
    this.net.hold(threadId);
    return true;
  }
  /** Whether a session's cut turn waits for the internet: its work hasn't ended (bots.ts over). */
  waitsForLine(threadId: string) {
    return this.net.waits(threadId);
  }

  /**
    The person sends with no internet all the same (Send anyway on the card): their tool may answer from this computer in a way
    Liner Code can't read. What waits here goes now, and so does what comes next, until the line is back or a turn fails for it.
  */
  async sendAnyway(threadId: string) {
    if (this.mirror(threadId)) throw new Error(MIRROR);
    this.here(threadId);
    if (!this.offlineFor(threadId)) return;
    this.store.patchThread(threadId, { anyway: true });
    // Asked again as the line comes back, which lets the mark go.
    this.net.hold(threadId);
    if (this.isRunning(threadId)) return;
    if (this.net.waits(threadId)) {
      this.net.let(threadId);
      // What waits in the queue goes as this turn ends.
      return this.tryAgain(threadId);
    }
    this.sendWaited(threadId);
  }

  /**
    The internet is back: a turn it cut goes on, by the rules of carrying on after a restart (Settings' switch for that is this
    one's too), unless something has happened in the session since. One that stays where it stopped has ended, and the bots are
    told so (onIdle), or its work would stand as going on for good.
  */
  private afterOffline(threadId: string, turn: number, now = Date.now()) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || this.isRunning(threadId)) return;
    if (t.remote || t.status !== "error" || !t.problem?.waits || t.turns !== turn) return this.idleNowFor(threadId);
    const { waits: _w, ...problem } = t.problem;
    const free = this.store.patchThread(threadId, { status: "idle", problem });
    const on = this.store.settings.continueAfterRestart !== false;
    const items = this.store.timeline(threadId);
    const again = this.givenAgain(threadId, turn);
    // What a bot woke for by itself is given again by what woke it: a routine's run is due again and starts by its own caps
    // (bot-wakes.ts), and results nobody heard are heard with its next turn (bots.ts deliver). "Continue" would be a turn of nobody's.
    if (t.bot !== undefined && on && (items.some((x) => x.kind === "turn" && x.turn === turn && x.wake) || (!again && !begun(items, turn)))) {
      this.store.patchThread(threadId, { problem: undefined });
      return this.idleNowFor(threadId);
    }
    if (!on || !this.mayCarry(free, now)) {
      this.store.patchThread(threadId, { status: "error", ...(t.goal?.status === "active" ? { goal: { ...t.goal, status: "stopped" as const } } : {}) });
      return this.idleNowFor(threadId);
    }
    this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: now, text: "The internet is back, so this session carries on by itself." });
    void this.hold(threadId, async () => {
      await this.worktreeBack?.(threadId).catch(() => {});
      if (again) return this.turnAgain(threadId, again);
      const once = this.triedOnce(t);
      const work = async () => void (await this.turn(threadId, CONTINUE, t.agent, { prompt: CONTINUE, ...(t.bot !== undefined ? { show: false } : {}), ...(t.goal?.status === "active" ? { goal: true as const, review: false } : {}) }));
      // In a bot's chat no message is shown for it: it would read as the person's.
      await (once && this.runsOnce(t, once) ? this.onOnce(threadId, once, work) : work());
    }).catch(() => {});
  }

  /**
    A session out of usage carries on by itself once its window reopens, when you turned that on
    in Settings and the tool said when. Each limit goes once,
    a minute after the reset so the first request doesn't beat the window, and a limit that was said
    after its own reset time can't start a loop.
  */
  /** When what ran out of usage has it again, as its turns last said, by its limitKey; unset when none said so (bot-wakes.ts reads it). OpenCode's default model ran on one of its providers nobody named, so its limit counts for each. */
  limitedTill(key: string) {
    const [one, tool] = [this.limitedUntil.get(key), this.limitedUntil.get(key.split(":")[0])];
    return one !== undefined && tool !== undefined ? Math.max(one, tool) : (one ?? tool);
  }

  /**
    A bot's own chat out of usage whose reset has passed is free again, so a wake can go there (bot-wakes.ts): the runtime would
    only carry it on by itself with Settings' Carry on at reset on, which a wake doesn't wait for. Nothing else is touched; true
    if it is free now.
  */
  clearLimit(threadId: string, now = Date.now()) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || t.bot === undefined || this.isRunning(threadId)) return false;
    if (t.status !== "limited") return true;
    // A service's limit with no time said has none to wait for: an hour on it is tried again (contracts limitPassed).
    if (t.limit?.until ? now < t.limit.until : !limitPassed(t, now)) return false;
    this.store.patchThread(threadId, { status: "idle", limit: undefined });
    // What the person wrote while the turn that ran out worked goes first, also what a restart kept: nothing else would send it, and no wake starts while it waits.
    this.releaseQueue(threadId);
    this.letGo(threadId);
    return true;
  }

  /** Whether a session out of usage still goes on by itself (resumeLimited): its reset may have passed as this computer slept, or before Liner Code was opened. */
  carriesAtReset(threadId: string, now = Date.now()) {
    const t = this.store.threads.find((x) => x.id === threadId);
    const until = t?.status === "limited" ? t.limit?.until : undefined;
    return Boolean(this.store.settings.resumeAtReset && until && now - until <= LIMIT_STALE_MS && !this.reopened.has(`${threadId}:${until}`));
  }

  resumeLimited(now = Date.now()) {
    if (!this.store.settings.resumeAtReset) return;
    // A limit past LIMIT_STALE_MS never carries on, so what's kept of it can go.
    for (const key of this.reopened) if (now - Number(key.slice(key.lastIndexOf(":") + 1)) > LIMIT_STALE_MS) this.reopened.delete(key);
    for (const t of this.store.threads) {
      const until = t.limit?.until;
      if (t.status !== "limited" || !until || t.remote || now < until + 60_000 || now - until > LIMIT_STALE_MS || t.archived || t.sideOf || (t.snoozedUntil ?? 0) > now || this.isRunning(t.id)) continue;
      const key = `${t.id}:${until}`;
      if (this.reopened.has(key)) continue;
      // A paused bot's chat runs nothing: it carries on once the bot is on again, if its window is still fresh then.
      if (t.bot !== undefined && this.botOf(t)?.paused) continue;
      // Nor a chat of a bot that moved away or is still arriving: it carries on, if at all, on the computer it lives on.
      if (this.frozenWords(t)) continue;
      // Nor does a group the person stopped or ended: Go on (or Undo) is theirs. Nor any bot while all are paused.
      if (this.groupHolds(t) || this.botsHeld?.(t)) continue;
      this.reopened.add(key);
      const said = this.store.timeline(t.id).findLast((x) => x.kind === "limit");
      if (said && said.at >= until) continue;
      const tool = this.providerInfo.find((p) => p.id === t.limit?.provider)?.label ?? t.limit?.provider ?? "The tool";
      // A bot's session with a question open: carrying on would settle it, which only the person's message may do. It waits for them.
      if ((t.bot !== undefined || t.work) && this.asking(t.id)) {
        this.store.patchThread(t.id, { status: "waiting", limit: undefined });
        continue;
      }
      // A turn between bots is asked or heard again, in its chain, not carried on as one of its own: the chat is only free again.
      if (t.bot !== undefined && this.betweenBots?.(t.id, t.turns)) {
        this.store.patchThread(t.id, { status: "idle", limit: undefined });
        // What the person wrote meanwhile goes first, also what a restart kept: nothing is given to a chat with a message waiting.
        this.releaseQueue(t.id);
        this.letGo(t.id);
        this.idleNowFor(t.id);
        continue;
      }
      // Nor does a bot's session past its spending cap, which only the person's own message lifts: it stays as it is.
      if ((t.bot !== undefined || t.work) && this.pastCap(t)) continue;
      this.store.patchThread(t.id, { status: "idle", limit: undefined });
      this.store.putItem(t.id, { kind: "notice", id: uid("it"), turn: t.turns, at: now, text: `${tool}'s usage window reopened, so this session carries on by itself.` });
      // A bot's chat or work carries on with no message shown, which would read as the person's, and as no message of theirs:
      // nothing settles, no cap is lifted, and only work goes to the Reviewer. A chat hears what came back once this turn ends (onIdle).
      if ((t.bot !== undefined || t.work) && !t.queue?.length) {
        void this.hold(t.id, async () => {
          await this.worktreeBack?.(t.id).catch(() => {});
          await this.turn(t.id, CONTINUE, t.agent, { prompt: CONTINUE, show: false, review: Boolean(t.work) && t.bot === undefined });
        }).catch(() => {});
        continue;
      }
      // If queued messages are waiting, drain them; otherwise carry on where the turn paused. Either way a worktree
      // session's folder comes back first, and the queue goes when that hold ends, so it doesn't start in a missing folder.
      if (t.queue?.length) {
        void this.hold(t.id, async () => {
          await this.worktreeBack?.(t.id).catch(() => {});
        }).catch(() => {});
      } else {
        void this.hold(t.id, async () => {
          await this.worktreeBack?.(t.id).catch(() => {});
          await this.dispatch(t.id, CONTINUE);
        }).catch(() => {});
      }
    }
  }

  /**
    After Liner Code quit or crashed mid-turn, the sessions it stopped carry on by themselves
    unless Settings turns that off. A turn you stopped says so on
    the timeline, and one that was waiting on you lost its question: neither goes on. At most three
    times in five minutes a session, so a turn that brings the engine down doesn't loop. Run once,
    when the engine has started.
  */
  continueAfterRestart(now = Date.now()) {
    const on = this.store.settings.continueAfterRestart !== false;
    // One the lost internet cut before the restart still waits for it, and goes as the app says the line is there.
    for (const t of this.store.threads) if (t.status === "error" && t.problem?.waits) this.net.cut(t.id, t.turns);
    const went: string[] = [];
    /** A bot's cut chats, by bot: one carries on now, the rest one at a time as the bot is free again (deferCarry). */
    const ofBot = new Map<string, Thread[]>();
    for (const t of this.store.threads) {
      // The store leaves a thread that was working idle and unread; one with a question open stays in Needs you.
      if ((t.status !== "idle" && t.status !== "waiting") || !t.unread || t.sideOf || t.remote || this.isRunning(t.id)) continue;
      const items = this.store.timeline(t.id);
      const last = items.findLast((x) => x.kind === "turn");
      if (last?.kind !== "turn" || last.status !== "stopped" || last.turn !== t.turns) continue;
      const of = items.filter((x) => x.turn === last.turn);
      const yours = of.some((x) => x.kind === "notice" && x.text === "You stopped this turn.");
      // Cut off before its "after" snapshot, so its changes have no checkpoint yet: taken before anything else runs.
      // One that is on a server had its own taken as it left: what is in the folder since isn't that turn's.
      const cut = yours || this.awayWords(t) || of.some((x) => x.kind === "checkpoint") ? null : this.checkpointCut(t.id, last.turn).then(() => {}, () => {});
      if (!on || !this.mayCarry(t, now) || yours) continue;
      if (cut) this.cuts.set(t.id, cut);
      // One turn of one bot at a time, across its own chat, the groups it leads and its seats: the others wait for it.
      if (t.bot !== undefined && this.deferCarry) {
        ofBot.set(t.bot, [...(ofBot.get(t.bot) ?? []), t]);
        continue;
      }
      if (this.carryCut(t.id, last.turn, now)) went.push(t.id);
    }
    for (const [botId, list] of ofBot) {
      // Its own chat first, then the groups it leads, then its seats, as the bot's one gate orders them (bots.ts deliver).
      const own = this.store.bots?.find((b) => b.id === botId)?.threadId;
      const rank = (t: Thread) => (t.id === own ? 0 : t.room !== undefined ? 1 : t.seat !== undefined ? 2 : 3);
      const [first, ...rest] = [...list].sort((a, b) => rank(a) - rank(b));
      let now1: Thread | undefined = first;
      // One that gave up (three times in five minutes) carries nothing on: the next goes now in its place.
      while (now1 && !this.carryCut(now1.id, now1.turns, now)) now1 = rest.shift();
      if (now1) went.push(now1.id);
      for (const t of rest) this.deferCarry!(botId, t.id);
    }
    // A session at rest whose work in the background went with the engine looks finished, and its report never comes: said once.
    for (const t of this.store.threads) {
      if (!t.cutWork || t.cutWork.said || t.remote || t.sideOf || t.bot !== undefined || this.isRunning(t.id) || went.includes(t.id) || this.awayWords(t)) continue;
      const { names } = t.cutWork;
      this.store.putItem(t.id, { kind: "notice", id: uid("it"), turn: t.turns, at: now, text: `Liner Code restarted, and this ended before it finished: ${names.slice(0, 3).join("; ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}. The agent is told with your next message.` });
      this.store.patchThread(t.id, { cutWork: { names, said: true } });
    }
    // What waits in a queue on starting up stays there (the constructor keeps it, as a Stop does): you send it, edit it or
    // drop it. A session that carries on above sends its queue once that turn ends, as any turn's end does.
    return went;
  }

  /** Whether a restart cut a session's last turn and it was to carry on, with nothing begun since: whoever takes the session from here has that to do (trip-guest.ts). */
  wasToCarry(threadId: string) {
    const last = this.store.timeline(threadId).findLast((x) => x.kind === "turn");
    return last?.kind === "turn" && last.status === "stopped" && !this.isRunning(threadId) && this.store.timeline(threadId).some((x) => x.turn === last.turn && x.kind === "notice" && x.text === CARRIED);
  }

  /**
    Takes a bot's chat whose cut turn waited behind another of the bot's turns after a restart (continueAfterRestart). The bots
    keep these, one list a bot, and hand each back here when the bot is free (bots.ts deliver); unset, every cut chat carries on at once.
  */
  deferCarry?: (botId: string, threadId: string) => void;
  /** Cut turns' snapshots being read, for a carry-on that waits (carryLater) to wait on as one now would. */
  private cuts = new Map<string, Promise<void>>();

  /**
    A cut turn that waited behind another turn of its bot carries on now, if it still may: it is still the chat's last turn, the
    person hasn't written since, and the rules of carrying on after a restart still let it. False, and nothing done, otherwise.
  */
  carryLater(threadId: string, now = Date.now()) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (!t || this.isRunning(t.id) || t.status !== "idle" || this.store.settings.continueAfterRestart === false) return false;
    const items = this.store.timeline(t.id);
    const last = items.findLast((x) => x.kind === "turn");
    if (last?.kind !== "turn" || last.status !== "stopped" || last.turn !== t.turns) return false;
    if (items.some((x) => x.turn === last.turn && x.kind === "notice" && (x.text === "You stopped this turn." || x.text === CARRIED))) return false;
    if (!this.mayCarry(t, now)) return false;
    return this.carryCut(t.id, last.turn, now);
  }

  /** Whether a thread whose turn the engine cut may carry on by itself now (continueAfterRestart's rules for the thread). */
  private mayCarry(t: Thread, now: number) {
    if (t.status !== "idle" || t.archived || t.routine || (t.snoozedUntil ?? 0) > now) return false;
    // A paused bot's chat runs nothing: it waits for the person to turn the bot on and write. Nor does an ended group's chat,
    // nor any chat of a bot that moved to another computer (it carries on there).
    if (t.bot !== undefined && this.botOf(t)?.paused) return false;
    if (this.frozenWords(t) || this.botsHeld?.(t)) return false;
    if ((t.room ?? t.seat) !== undefined && this.store.botGroups?.find((g) => g.id === (t.room ?? t.seat))?.ended !== undefined) return false;
    if ((t.work || t.room !== undefined || t.seat !== undefined) && this.groupHolds(t)) return false;
    // A turn answering a bot's ask is asked again by the group (bot-groups.ts engineStarted), once: carried on here too, it
    // would answer twice.
    // So is a turn hearing an answer: given again, it is heard once. The same for a message in its own chat (bot-asks.ts, which has
    // no group), and for a turn hearing the work it started to answer one.
    if (t.bot !== undefined && this.store.botAsks?.some((a) => a.groupId === (t.room ?? t.seat) && ((a.state === "asking" && a.to === t.bot) || (a.hearing && a.from === t.bot) || (a.working && a.to === t.bot)))) return false;
    if (t.bot !== undefined && this.betweenBots?.(t.id, t.turns)) return false;
    const of = this.store.timeline(t.id).filter((x) => x.turn === t.turns);
    if (of.some((x) => (x.kind === "notice" && x.text.startsWith(GAVE_UP)) || ((x.kind === "approval" || x.kind === "question" || x.kind === "proposal") && x.state === "expired"))) return false;
    return true;
  }

  /** Carries a cut turn on, said on its timeline; at most three times in five minutes, so a turn that brings the engine down can't loop. */
  private carryCut(threadId: string, turn: number, now: number) {
    const t = this.store.thread(threadId);
    const items = this.store.timeline(threadId);
    const note = (text: string) => this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: now, text });
    if (items.filter((x) => x.kind === "notice" && x.text === CARRIED && now - x.at < 5 * 60_000).length >= 3) {
      note(`${GAVE_UP}: it carried on three times in five minutes, so it waits for you now.`);
      return false;
    }
    note(CARRIED);
    // It said and did nothing before the cut: its tool may never have had the message, so that is given again, as after the internet went (afterOffline).
    const again = this.givenAgain(threadId, turn);
    const cut = this.cuts.get(threadId);
    this.cuts.delete(threadId);
    // What it had running didn't survive the restart, and won't report back. Said here by name, and not once more by the turn (Thread.cutWork).
    const ended = again ? undefined : t.cutWork?.names;
    if (ended) this.store.patchThread(threadId, { cutWork: undefined });
    const prompt = `${CONTINUE}\n\n(Liner Code restarted while you worked, so any command or background task you had running was stopped before it finished${ended ? `, ${ended.join("; ")} among them` : ""}. It won't report back on its own: run again what you still need, and wait for its result.)`;
    void this.hold(threadId, async () => {
      await cut;
      // One that can't come back fails its turn, which names the folder.
      await this.worktreeBack?.(threadId).catch(() => {});
      if (again) return this.turnAgain(threadId, again);
      // In a bot's chat no message is shown for it: it would read as the person's.
      const work = async () => void (await this.turn(threadId, CONTINUE, t.agent, { prompt, ...(t.bot !== undefined ? { show: false } : {}) }));
      const once = this.triedOnce(t);
      await (once && this.runsOnce(t, once) ? this.onOnce(threadId, once, work) : work());
    }).catch(() => {});
    return true;
  }

  /**
    A turn the engine stopped in never took its "after" snapshot, so what it changed had no diff and
    no undo, and the turn after it would snapshot those changes as already there. They're read now,
    from the "before" it did take. What you changed while it was closed comes along: it can't be told apart.
  */
  private async checkpointCut(threadId: string, turn: number): Promise<string | undefined> {
    const t = this.store.thread(threadId);
    const cwd = t.worktree?.path ?? this.store.project(t.projectId).path;
    if (!existsSync(cwd) || !(await isRepo(cwd))) return undefined;
    const before = await run("git", ["rev-parse", "--verify", "-q", `refs/liner/${threadId}/${turn}-before^{commit}`], { cwd });
    const from = before.stdout.trim();
    if (before.code !== 0 || !from) return undefined;
    const to = await this.snap(threadId, cwd, `${threadId}/${turn}-after`, { like: from });
    const files = to ? this.notLiners(threadId, await changes(cwd, from, to, { turn: true }), cwd) : [];
    if (!to || !files.length) return to ?? undefined;
    this.store.putItem(threadId, { kind: "checkpoint", id: uid("it"), turn, at: Date.now(), files, from, to });
    this.store.patchThread(threadId, { toReview: this.toReview(threadId) });
    return to;
  }

  /** Whether a step of a turn is under way: a call that runs, but for one that only waits for the person's yes. An agent it sent counts while it works. */
  stepping(threadId: string, turn: number) {
    const of = this.store.timeline(threadId).filter((x) => x.turn === turn);
    const asked = new Set(of.flatMap((x) => (x.kind === "approval" && x.state === "asking" && x.toolId ? [x.toolId] : [])));
    return of.some((x) => x.kind === "tool" && ((x.status === "running" && !asked.has(x.id)) || (x.agent && agentState(x) === "running")));
  }

  /**
    Ends a session's running turn between two of its steps and its tool with it, so the session can go on on another computer
    (trips.ts), and resolves once every process of it is gone: one only held back would write again as it is let go. The turn is left
    as a quit leaves it, cut and not stopped by anyone, so goOn takes it up again; its "after" snapshot is taken (`after`).
    `at`: "between", only if no step runs now, else nothing is touched; "step", as the running step ends, or at once when `hurry` says so;
    "now", whatever runs. `leave`: nobody wants it any more, and nothing is cut. `how`: it was between two steps, or a step was cut after all (`midstep`); `late`, not over within `ms` (`cut`
    says whether it was cut: it then ends in its own time); `idle`, no turn ran, and its tool is gone too.
    The caller keeps it from starting again meanwhile (moving).
  */
  async cutBetween(threadId: string, o: { ms: number; at: "between" | "step" | "now"; hurry?: AbortSignal; leave?: AbortSignal }): Promise<{ how: "between" | "midstep" | "late" | "idle"; cut: boolean; turn: number; after?: string }> {
    const end = Date.now() + o.ms;
    const left = () => Math.max(0, end - Date.now());
    const turn = this.turns.get(threadId)?.turn ?? this.store.thread(threadId).turns;
    const within = (p: Promise<unknown>) => {
      let timer: NodeJS.Timeout | undefined;
      return Promise.race([p.then(() => true), new Promise<false>((r) => (timer = setTimeout(() => r(false), left())))]).finally(() => clearTimeout(timer));
    };
    if (o.at === "between" && this.turns.has(threadId) && this.stepping(threadId, turn)) return { how: "midstep", cut: false, turn };
    // What follows a turn (the Reviewer's reading, its last snapshot) is under way with no turn to cut: it is waited out.
    if (o.at === "between" && !this.turns.has(threadId) && this.isRunning(threadId)) return { how: "late", cut: false, turn };
    if (o.at === "step") {
      const ready = () => !this.turns.has(threadId) || !this.stepping(threadId, turn) || Boolean(o.hurry?.aborted || o.leave?.aborted);
      if (!ready()) {
        let off = () => {};
        const over = new Promise<void>((r) => {
          const look = () => void (ready() && r());
          const drop = this.store.on((e) => void ((e.type === "item" || e.type === "thread") && look()));
          for (const s of [o.hurry, o.leave]) s?.addEventListener("abort", look, { once: true });
          off = () => (drop(), [o.hurry, o.leave].forEach((s) => s?.removeEventListener("abort", look)));
        });
        const ended = await within(over);
        off();
        if (!ended) return { how: "late", cut: false, turn };
      }
      if (o.leave?.aborted) return { how: "late", cut: false, turn };
    }
    const ran = this.turns.has(threadId);
    if (ran) this.quitCut.add(threadId);
    const gone = this.closeThread(threadId);
    const over = Promise.all([gone, this.idle(threadId, ran || this.isRunning(threadId) ? Math.max(left(), 60_000) : 0)]);
    const settle = () => {
      if (!this.quitCut.delete(threadId) || !this.store.threads.some((x) => x.id === threadId)) return;
      const items = this.store.timeline(threadId);
      const mark = items.findLast((x) => x.kind === "turn" && x.turn === turn);
      if (mark?.kind === "turn" && mark.status === "running") {
        const { waitingSince: _w, ...rest } = mark;
        this.store.putItem(threadId, { ...rest, status: "stopped" });
      }
      // Its agents went with its tool.
      for (const x of items.filter((x) => x.kind === "tool" && x.agent && agentState(x) === "running")) if (x.kind === "tool") this.store.putItem(threadId, { ...x, agent: { ...x.agent!, state: "stopped", now: undefined }, ...(x.status === "running" ? { status: "stopped" as const } : {}) });
      this.countAgents(threadId);
      const t = this.store.thread(threadId);
      // Unread, as a cut turn is after a restart: an engine that ends before this one goes on carries it on by that (continueAfterRestart).
      this.store.patchThread(threadId, { status: this.asking(threadId) ? "waiting" : "idle", stopped: true, unread: true, held: undefined, eta: undefined, ...(t.speed?.live || t.speed?.sidekick?.live ? { speed: undefined } : {}) });
    };
    if (!(await within(over))) {
      void over.then(settle);
      return { how: "late", cut: ran, turn };
    }
    settle();
    const items = this.store.timeline(threadId).filter((x) => x.turn === turn);
    // A call that waited for a yes never began: its card says it wasn't answered.
    const asked = new Set(items.flatMap((x) => (x.kind === "approval" && x.state === "expired" && x.toolId ? [x.toolId] : [])));
    const mid = ran && items.some((x) => x.kind === "tool" && x.status === "stopped" && !asked.has(x.id));
    const after = ran ? await this.checkpointCut(threadId, turn).catch(() => undefined) : undefined;
    return { how: !ran ? "idle" : mid ? "midstep" : "between", cut: ran, turn, ...(after ? { after } : {}) };
  }

  /** Whether something a session's tool started still runs in the background, which would end with it (ProviderSession.leftRunning). One that can't say counts as yes. */
  async leftRunning(threadId: string): Promise<string[]> {
    const open = [...this.live].filter(([key]) => key.startsWith(`${threadId}:`)).map(([, l]) => l.session);
    return [...new Set((await Promise.all(open.map((s) => (s.leftRunning ? s.leftRunning().catch(() => ["something in the background"]) : ["something in the background"])))).flat().filter(Boolean))];
  }

  /** Folders something is being put into from outside a turn (trips.ts), by where they really are. */
  private landings = new Map<string, Promise<void>>();
  /** Does `work` with a folder to itself: it begins in this very moment, so who asks whether something is at work there does it as `work` begins, and a turn that starts meanwhile takes its first look at the folder after it. */
  async landing<T>(cwd: string, work: () => Promise<T>): Promise<T> {
    const at = realpathOf(cwd);
    while (this.landings.has(at)) await this.landings.get(at);
    const does = work();
    this.landings.set(at, does.then(() => {}, () => {}));
    try {
      return await does;
    } finally {
      this.landings.delete(at);
    }
  }
  private async landed(cwd: string) {
    if (!this.landings.size) return;
    const at = realpathOf(cwd);
    while (this.landings.has(at)) await this.landings.get(at);
  }

  /** The person's own word to a session that worked as Auto since it came back from a server: it has the level they gave it again. */
  yours(threadId: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    if (t?.fullAgain && !t.lives) this.store.patchThread(threadId, { access: "full", fullAgain: undefined });
  }

  /**
    A session that will go on from another place than its tool knows (moved to another project, its folder found somewhere else, work
    done on a server): what its tools run is ended, and the sessions they kept are let go. Its next turn starts a fresh one, told the
    conversation so far (handoff), as after a restart.
  */
  async startAfresh(threadId: string) {
    await this.closeThread(threadId);
    this.store.patchThread(threadId, { providerSession: undefined, forkSession: undefined, sessions: undefined });
  }

  /**
    Turns that have gone quiet: nothing from their tool for a while, and nothing waiting on you.
    A hung tool otherwise looks busy forever. Said once on the
    timeline and as a notification; any word from the tool clears it, so it can be said again.
  */
  /**
    The watchdog's beat: time this computer spent paused (asleep, or a bot's computer paused whole while its bot is idle) isn't a
    tool's silence, so a gap between beats far longer than the beat is credited to every turn's quiet count before it's read,
    as the headless stall guard credits it.
  */
  beat(now = Date.now(), every = WATCH_MS) {
    const paused = now - this.beatAt - every;
    this.beatAt = now;
    if (paused > every) for (const live of this.turns.values()) live.heard = (live.heard ?? live.started) + paused;
    this.watchQuiet(now);
    try {
      this.onBeat?.(now);
    } catch (e) {
      console.error("[runtime] onBeat", e);
    }
  }

  watchQuiet(now = Date.now()) {
    for (const [threadId, live] of this.turns) {
      const t = this.store.threads.find((x) => x.id === threadId);
      if (!t || t.status !== "running" || live.quiet) continue;
      const stepping = this.store.timeline(threadId).some((x) => x.kind === "tool" && x.turn === live.turn && x.status === "running");
      const since = now - (live.heard ?? live.started);
      if (since < (stepping ? QUIET_STEP_MS : QUIET_MS)) continue;
      // A bot's own turn that says nothing with no step running is stopped and named soon after (bot-stuck.ts): said once, there.
      if (!stepping && this.botsWatch?.(t)) continue;
      live.quiet = true;
      const who = this.resolve(t).agent.name;
      const minutes = Math.round(since / 60_000);
      this.store.putItem(threadId, { kind: "notice", id: uid("it"), turn: live.turn, at: now, text: `No word from ${who} for ${minutes} minutes${stepping ? " while a step runs" : ""}. It may be stuck: stop it from the composer, or keep waiting.` });
      this.store.emit({ type: "notify", threadId, kind: "error", title: `${who} has gone quiet`, body: `${t.title}: nothing for ${minutes} minutes.` });
    }
  }

  /** Stops everything; settles once every live session's tool, and what it started, has ended (the engine waits on it as it quits). */
  shutdown(): Promise<void> {
    this.quitting = true;
    this.net.stop();
    clearInterval(this.watchdog);
    // A team's workers are tools too: the quit waits for their closes as for the sessions' own.
    // Before anything is ended, which settles the rows it is read from: what still runs in the background, for the next engine to tell of.
    for (const t of this.store.threads) {
      const cut = t.remote ? t.cutWork : this.store.cutOff(t);
      if (cut !== t.cutWork) this.store.patchThread(t.id, { cutWork: cut, leftWork: undefined });
    }
    const workers = this.swarm.dispose();
    // Cut by the quit, not by the person's Stop: each is left as a crash leaves it, still going, so it carries on as the engine starts
    // again (continueAfterRestart), and nothing that waits on it is told it was stopped. One the person stopped already stays theirs.
    for (const [id, live] of [...this.turns]) {
      if (!live.abort.signal.aborted) this.quitCut.add(id);
      this.stop(id, "quit");
    }
    // A compaction beside the chat is nothing to carry on: the next engine offers it again. What was sent meanwhile only waited for it, so it
    // is marked now, before the last save, to go as the next one is up (waitQueued), and isn't held as a queue Stop kept is.
    for (const [id, c] of this.compactions) {
      const queue = this.store.threads.find((x) => x.id === id)?.queue;
      if (queue?.some((q) => c.sent.has(q.id))) this.store.patchThread(id, { queue: queue.map((q) => (c.sent.has(q.id) ? { ...q, offline: true as const } : q)) });
      c.abort.abort();
    }
    // A pull request's test suite runs outside any turn, in a process group of its own.
    for (const s of this.prStops.values()) s.abort();
    const closing = [...this.live.values()].map((l) => unwarmed(l).close());
    // Those opened ahead of a thread not made yet (warmNew) go too.
    for (const id of [...this.ahead.keys()]) closing.push(this.dropAhead(id));
    // And the closes already under way (a session another tool took over from), plus any shared OpenCode HTTP daemons.
    return Promise.allSettled([...closing, workers, ...this.closing.values(), shutdownOpenCodeDaemons()]).then(() => undefined);
  }

  /** The message the session's tool suggests you send next (Thread.suggestion), shown in its empty message box: the latest wins, "" takes it back. */
  private suggested(threadId: string, text: string) {
    const t = this.store.threads.find((x) => x.id === threadId);
    const next = text.trim() || undefined;
    if (!t || t.suggestion === next) return;
    this.store.patchThread(threadId, { suggestion: next });
  }

  /**
    The sink a provider writes one turn into, and what it built. `cards`: only a brief's, to put its asks through the lead's cards
    (runBrief): the lead's turn still runs when it ends, so what the lead is doing stays said. `apart`: the folder a swarm worker
    works in apart from the session's (its own worktree), which its asks are judged against instead.
  */
  private sink(threadId: string, turn: number, signal: AbortSignal, agentId: string, cards = false, apart?: string) {
    const store = this.store;
    const blocks = new Map<string, string>(); // provider block → item id
    const tools = new Map<string, { id: string; started: number }>();
    let streaming: string[] = [];
    let plan: string | null = null;
    let errored = false;
    let limit: NonNullable<Thread["limit"]> | null = null;
    let blocked: string | undefined;
    /** What this turn's own tool used, apart from anything else counted in the thread meanwhile. */
    const spent = emptyUsage();
    let lastKind: "text" | "reasoning" | null = null;
    let lastBlock = "";
    /** The tool named the block of what it said last, so it says itself where a paragraph ends. */
    let lastNamed = false;
    /** What this turn asked you that may still be waiting, and whether the turn has ended. */
    const pending = new Set<string>();
    let over = false;
    /** The tool's session this turn ran on, kept as it ends, for a count that comes after (usage); and whether runTurn has taken the turn's totals (account). */
    let endedSession: ProviderSession | undefined;
    let accounted = false;
    /** Keyed notices (see TurnSink.notice) → their items. */
    const notices = new Map<string, string>();
    /** Read only's refusal has been said on the timeline this turn. */
    let readSaid = false;
    const reasonStart = new Map<string, number>();
    /** How fast it writes (pace.ts), said on the line about once a second for the lead's own turn: not a brief's cards, a worker apart, or the Reviewer. */
    const pace = writingPace();
    const wrote = (delta: string) => {
      const tps = pace.wrote(delta);
      if (tps === undefined || cards || apart || agentId !== store.thread(threadId).agent) return;
      const sidekick = speedNow(this.turns.get(threadId)?.wrote);
      store.setSpeed(threadId, { tps, live: true, ...(sidekick ? { sidekick } : {}), turn });
    };
    /** The lead's own calls this turn, in the order they started (not what its agents do), for what it is doing now (doingOf). */
    const steps: DoingCall[] = [];
    const stepAt = new Map<string, number>();
    /** How each of those calls stands now. */
    const stepState = new Map<string, string>();
    let latest: string | undefined;
    /** The call whose words were said last, and when (asked for: the throttle may send them a little later). */
    let saidKey: string | undefined;
    let stepSaid = 0;
    /**
      A design file's frame by its name, for "Drawing Phone / Week". Each design file is read once and kept until a step ends
      (framesRead), not on every update of a running step: a step that ends may have drawn or renamed a frame, so the next reads afresh.
    */
    const framesRead = new Map<string, { id: string; name: string }[] | null>();
    const frameName = (frame: string, design: string) => {
      if (!framesRead.has(design)) {
        try {
          const t = store.thread(threadId);
          framesRead.set(design, lookFile(t.worktree?.path ?? store.project(t.projectId).path, design).frames);
        } catch {
          framesRead.set(design, null);
        }
      }
      return framesRead.get(design)?.find((f) => f.id === frame)?.name;
    };

    const settle = () => {
      for (const id of streaming) {
        const it = store.timeline(threadId).findLast((x) => x.id === id);
        if (it && (it.kind === "text" || it.kind === "reasoning")) {
          const seconds = it.kind === "reasoning" ? (Date.now() - (reasonStart.get(id) ?? Date.now())) / 1000 : undefined;
          store.putItem(threadId, { ...it, streaming: false, ...(seconds !== undefined ? { seconds } : {}) });
        }
      }
      streaming = [];
    };
    const flow = (kind: "text" | "reasoning", delta: string, block = "") => {
      if (!delta) return;
      // A new block, or a switch between thinking and answering, starts a new item.
      const key = `${kind}:${block || (lastKind === kind ? lastBlock : uid("b"))}`;
      let id = blocks.get(key);
      if (!id) {
        settle();
        id = uid("it");
        blocks.set(key, id);
        if (kind === "reasoning") reasonStart.set(id, Date.now());
        // Thinking, and writing the answer, say so before any step, or after a step has finished and its words have stood
        // THINK_MS: a short think or a line of text between two steps never shows, so the line doesn't flicker between a step
        // and "Thinking" all turn, and a long answer at the end doesn't leave the last step's words standing.
        const words = kind === "reasoning" ? "Thinking" : "Writing its answer";
        if (saidKey === undefined) this.doing(threadId, words);
        else if (stepState.get(saidKey) !== "running") this.sayLater(threadId, stepSaid + this.thinkMs - Date.now(), words);
        store.putItem(threadId, kind === "text" ? { kind: "text", id, turn, at: Date.now(), text: "", streaming: true } : { kind: "reasoning", id, turn, at: Date.now(), text: "", streaming: true }, false);
        streaming.push(id);
      } else if (!streaming.includes(id)) {
        // It goes on after being settled (a notice came between): it streams again, so what's added is saved too.
        const it = store.timeline(threadId).findLast((x) => x.id === id);
        if (it?.kind === "text" || it?.kind === "reasoning") store.putItem(threadId, { ...it, streaming: true }, false);
        streaming.push(id);
      }
      lastKind = kind;
      lastBlock = key.slice(kind.length + 1);
      lastNamed = Boolean(block);
      store.appendText(threadId, id, delta);
    };
    /** Holds the turn until you answer, or until it is stopped. */
    const wait = <T,>(map: Map<string, Waiter<T>>, id: string, sig: AbortSignal) =>
      new Promise<T>((resolve, reject) => {
        // However it settles, it stops listening: a turn with many cards would otherwise hold two listeners for each until it ends.
        const off = () => {
          sig.removeEventListener("abort", gone);
          signal.removeEventListener("abort", gone);
        };
        map.set(id, { resolve: (v) => (off(), resolve(v)), reject: (e) => (off(), reject(e)) });
        const gone = () => {
          off();
          if (!map.has(id)) return;
          map.delete(id);
          const it = store.timeline(threadId).find((x) => x.id === id);
          // Quitting isn't Stop: a question outlives its turn, and your answer goes as your next message (answerQuestion).
          const keep = this.quitting && it?.kind === "question";
          if (it && "state" in it && it.state === "asking" && !keep) store.putItem(threadId, { ...it, state: "expired" } as Item);
          this.clock(threadId);
          reject(new Error("stopped"));
        };
        // A signal that's already aborted never fires again: settle it now.
        if (sig.aborted || signal.aborted) return gone();
        pending.add(id);
        sig.addEventListener("abort", gone, { once: true });
        signal.addEventListener("abort", gone, { once: true });
      });
    const needsYou = (title: string) => {
      // Waiting on you is all it does until you answer: no step's words stay, and none waiting go after.
      this.doneDoing(threadId, true);
      this.clock(threadId);
      const t = store.patchThread(threadId, { status: "waiting" });
      store.emit({ type: "notify", threadId, kind: "waiting", title: `${this.resolve(t, agentId).agent.name} needs you`, body: title });
    };

    // Any word from the tool: the watchdog starts counting again.
    const heard = () => {
      const live = this.turns.get(threadId);
      if (live) Object.assign(live, { heard: Date.now(), quiet: false });
    };
    /** Calls the level or the person said no to, by the tool's key: they never ran, however the tool words their end. */
    const refused = new Set<string>();
    const api: TurnSink = {
      // Once the turn has ended, a late word from the tool (a timer it left running) changes nothing.
      text: (d, b) => void (!over && (heard(), wrote(d), flow("text", d, b))),
      reasoning: (d, b) => void (!over && (heard(), wrote(d), flow("reasoning", d, b))),
      withdraw: (key) => {
        if (over) return;
        const id = blocks.get(`text:${key}`);
        if (!id) return;
        blocks.delete(`text:${key}`);
        streaming = streaming.filter((x) => x !== id);
        if (lastKind === "text" && lastBlock === key) lastKind = null;
        const list = store.timeline(threadId);
        const at = list.findIndex((x) => x.id === id);
        if (at < 0) return;
        list.splice(at, 1);
        // The saved thread is kept line by line by id, so an item taken out means writing it again whole. Cutting from past the
        // last turn does that with nothing else cut, and sends the app the timeline as it now stands, as a rewind does.
        store.truncate(threadId, Number.POSITIVE_INFINITY);
      },
      tool: (u: ToolUpdate) => {
        let rec = tools.get(u.key);
        // Once the turn has ended, a late word from the tool changes nothing, except on the row of an agent it
        // sent off: one in the background outlives its turn, and goes on and ends on its row, where it started.
        if (over && !(u.agent && rec && store.threads.some((t) => t.id === threadId))) return;
        if (!over) {
          heard();
          // A new call ends the paragraph before it, for a tool that names no block: what it says next is a new one, and so does a
          // call shown before that ends now ("Running the tests." then "All pass." are two). A later word on a call that changes
          // nothing of how it stands (its output so far, Liner's own late one) doesn't, and neither does anything in the middle of
          // a code block or span, which split there would show as broken Markdown on both sides. A tool that names its blocks
          // says itself where a paragraph ends.
          const open = lastKind && !lastNamed ? store.timeline(threadId).findLast((x) => x.id === blocks.get(`${lastKind}:${lastBlock}`)) : undefined;
          const unnamed = open?.kind === "text" || open?.kind === "reasoning" ? open.text : undefined;
          const shown = rec ? store.timeline(threadId).findLast((x) => x.id === rec!.id) : undefined;
          const ends = shown?.kind === "tool" && shown.status === "running" && u.status !== "running";
          if (unnamed === undefined || ((!rec || ends) && !endsInCode(unnamed))) {
            settle();
            lastKind = null;
          }
        }
        if (!rec) {
          rec = { id: uid("it"), started: Date.now() };
          tools.set(u.key, rec);
        }
        const prev = store.timeline(threadId).findLast((x) => x.id === rec!.id);
        const base = prev?.kind === "tool" ? prev : undefined;
        // Its row is gone (the turn was rewound): nothing to go on.
        if (over && !base) return;
        // An agent's row keeps what it knew (its brief, its model) when a later word leaves it out; the agent that sent it is named by its row.
        let agent = base?.agent;
        if (u.agent) {
          const { parentKey, ...said } = u.agent;
          const parent = parentKey ? tools.get(parentKey)?.id : undefined;
          agent = { ...base?.agent, ...said, ...(parent ? { parent } : {}) };
        }
        // The lead handing its sidekick a brief: an agent's row from the start, which the brief takes on (delegate) and fills.
        const side = isSidekickTool(u.tool);
        const sub = !side && isSubagentTool(u.tool);
        if (side && !base) {
          const brief = briefIn(u.input);
          agent = { name: "Sidekick", ...(brief ? { task: taskOf(brief), brief } : {}), ...(store.thread(threadId).sidekick ? { model: store.thread(threadId).sidekick } : {}) };
          this.sideRows.set(threadId, [...(this.sideRows.get(threadId) ?? []), { id: rec.id, input: brief }]);
        } else if (sub && !base) {
          const parsed = subagentIn(u.input);
          const task = subagentTask(parsed.title, parsed.prompt);
          const { provider, model } = this.resolve(store.thread(threadId));
          agent = { name: "Subagent", ...(task ? { task } : {}), ...(parsed.prompt ? { brief: parsed.prompt } : {}), model: `${provider}:${model}` };
          this.subagentRows.set(threadId, [...(this.subagentRows.get(threadId) ?? []), { id: rec.id, input: parsed.prompt, title: parsed.title }]);
        }
        const item: Extract<Item, { kind: "tool" }> = {
          kind: "tool",
          id: rec.id,
          turn,
          at: base?.at ?? Date.now(),
          tool: u.tool,
          toolKind: side || sub ? "task" : u.toolKind,
          title: u.title || base?.title || u.tool,
          input: u.input ?? base?.input,
          output: u.output ?? base?.output,
          path: u.path ?? base?.path,
          // A call still running when you pressed Stop was stopped, however its tool words its end after that (Claude Code's
          // interrupted command comes back failed, OpenCode's done): the same on every tool.
          status: signal.aborted && base?.status === "running" && u.status !== "running" ? "stopped" : u.status,
          seconds: u.status === "running" ? undefined : (Date.now() - rec.started) / 1000,
          ...(agent ? { agent } : {}),
          ...(refused.has(u.key) || base?.refused ? { refused: true as const } : {}),
          ...((u.size ?? base?.size) ? { size: u.size ?? base?.size } : {}),
        };
        // Saved when it starts and when it ends; what it prints meanwhile only goes to the window. An agent's row
        // is saved as it changes how it stands (its call returns, it ends, in the background after its call too),
        // is named or reports: not at each of its steps, which may go on long after its call is done.
        const save = !base || (agent ? base.status !== item.status || agentState(base) !== agentState(item) || base.title !== item.title || base.agent?.report !== agent.report : u.status !== "running");
        store.putItem(threadId, item, save);
        if (agent && (base ? agentState(base) : undefined) !== agentState(item)) this.countAgents(threadId);
        // What the session is doing now follows the lead's latest step: as it starts, and as its words fill in while it runs
        // (a call first titled "edit" says its file later). An agent's own calls (an agent another sent) don't speak for it.
        if (!over && !u.agent?.parentKey) {
          const first = !stepAt.has(u.key) && !base;
          if (first) {
            stepAt.set(u.key, steps.push(item) - 1);
            latest = u.key;
          } else if (stepAt.has(u.key)) steps[stepAt.get(u.key)!] = item;
          if (stepAt.has(u.key)) stepState.set(u.key, item.status);
          if (item.status !== "running") framesRead.clear();
          if (latest === u.key && (first || item.status === "running")) {
            const words = doingOf(steps, frameName);
            if (words) [saidKey, stepSaid] = [u.key, Date.now()];
            this.doing(threadId, words);
          }
        }
      },
      plan: (entries: PlanEntry[]) => {
        heard();
        // What's said after it is a new paragraph, with no block id to say so.
        lastKind = null;
        plan ??= uid("it");
        const prev = store.timeline(threadId).findLast((x) => x.id === plan);
        store.putItem(threadId, { kind: "plan", id: plan, turn, at: prev?.at ?? Date.now(), entries });
      },
      approve: (req, sig) => {
        // Too late to ask: a card now would hold the session with nothing left to answer it.
        if (over) return Promise.resolve({ allow: false, level: true, reason: "The turn has ended." });
        const now = store.thread(threadId);
        const command = req.fields.find((f) => f.label === "Command")?.value;
        // Read only means it, here as in the tool: in a side chat or Read only, what writes never goes
        // ahead by itself, whatever the access or an earlier "don't ask again". It comes to you.
        const here = req.cwd ?? apart ?? now.worktree?.path ?? store.projects.find((p) => p.id === now.projectId)?.path ?? "/";
        const writes = command !== undefined ? !onlyReads(command, here, undefined, { walled: req.walled }) : EDIT_TOOLS.has(req.tool) || req.rule === "Edit";
        // Read only refuses what it forbids outright, on every tool, with no card (readForbids): the tool's own edit, a command
        // that changes things, more access. One sentence for the model, one quiet line on the timeline a turn. A side chat isn't
        // changed by this: what it asks still comes to you.
        if (now.access === "read" && !now.sideOf && readForbids(req, here)) {
          const setting = settingOf(req, command, here);
          if (!readSaid) store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: `This session is Read only, so Liner Code refused “${req.title}” without asking${setting ? `: git would start or take in what this repository's settings name, ${setting}` : ""}.` });
          readSaid = true;
          return Promise.resolve({ allow: false, level: true, reason: READ_REFUSED(command !== undefined, setting) });
        }
        const held = writes && (now.access === "read" || Boolean(now.sideOf));
        // And a command that only reads waits on no card there: it goes where Auto would let a read go, and is refused where it
        // names a key or reaches further. In a side chat that one comes to you, and so does what a rule of yours asks about.
        if (now.access === "read" && command !== undefined && !writes && req.risk !== "high" && this.ruleFor(now, { command })?.action === undefined) {
          if (this.autoLets(req, command, here, [], false)) return Promise.resolve({ allow: true });
          if (!now.sideOf) return Promise.resolve({ allow: false, level: true, reason: READ_FAR });
        }
        // Last-match-wins glob permission matrix (Settings + layered patches): `deny` blocks what Auto or a session grant would let through.
        // Only steps that come here meet it: at Full access, or where a tool's own Auto passes a step, the tool never asks.
        const fileField = req.fields.find((f) => f.label === "File" || f.label === "Path")?.value;
        // The person's rules and the repository's each decide, and the stricter holds (patches.ts permissionFor).
        const matrix = this.ruleFor(now, { command, path: fileField });
        if (matrix?.action === "deny") {
          store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: `Denied “${req.title}” by permission rule (${matrix.rule.kind}: ${matrix.rule.pattern}).` });
          return Promise.resolve({ allow: false, level: true, reason: `Denied by permission rule (${matrix.rule.kind}: ${matrix.rule.pattern}).` });
        }
        // The tool's own web search or fetch, where the person let this computer answer such asks (a headless computer whose bot may answer):
        // allowed without stopping, said in one line on the timeline. Anything else still comes to the card.
        // Only the tool's own web search or fetch, as its driver marks it (ApprovalRequest.web): never by a tool's name, which an
        // MCP server chooses. Never at Read only: a fetch carries what's in its address out, and Read only lets nothing leave by
        // itself (OpenCode's driver refuses a web step there outright).
        const web = req.web;
        const auto = web && req.risk !== "high" && now.access !== "read" && !now.sideOf && !this.unattended.has(threadId) ? this.botAnswer?.(threadId, web, req.title) : undefined;
        if (auto) {
          store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: auto });
          return Promise.resolve({ allow: true });
        }
        // A command that names a .env file, a key or a folder of them, or a tool's read of one: what it prints goes to the model
        // (risk.ts, namesSecret; namesKeys; acp.ts, secretPlace). Neither a rule nor Auto lets one through as a plain read, and
        // neither does "don't ask again this turn". An edit isn't a read: an Edit rule still edits `password-reset.tsx`.
        const envFile = command !== undefined && namesSecret(command);
        const at = apart ?? now.worktree?.path ?? store.project(now.projectId).path;
        const secret = envFile || (command !== undefined ? namesKeys(command) : !EDIT_TOOLS.has(req.tool) && req.rule !== "Edit" && req.fields.some((f) => (f.label === "File" || f.label === "Path") && f.value && secretPlace(resolve(at, f.value))));
        if (matrix?.action === "allow" && !held && req.risk !== "high" && !secret && !this.unattended.has(threadId)) return Promise.resolve({ allow: true });
        // Allowed for the rest of the session already. Not what can't be undone (a rule from `rm a.txt` is `rm`, and `rm -rf ~` is `rm` too),
        // nor in a routine's step, whose limits are its own whatever you said in its session. A command only when every
        // rule it needs was granted (risk.ts, ruleParts), so nothing chained after an allowed command rides on it.
        // A worker in its own worktree that edits outside it (the person's checkout) rides on no grant and no Auto: it comes to you.
        const strayed = apart !== undefined && command === undefined && editsOutside(req.fields, apart);
        if (matrix?.action !== "ask" && !held && req.risk !== "high" && !this.unattended.has(threadId) && req.rule && !secret && !strayed && this.ruleAllows(threadId, command, req.rule, req.fields, apart)) return Promise.resolve({ allow: true });
        // Nobody's there to ask.
        if (held && this.unattended.has(threadId)) return Promise.resolve({ allow: false, level: true, reason: "This turn only reads. Leave the change for the person." });
        // A routine runs with nobody watching: it may do what can be undone, never what can't, and
        // nothing that leaves this Mac (a push, a merge, a post): the routine's gate does that, or you do.
        if (this.unattended.has(threadId)) {
          return Promise.resolve(req.risk === "high" || leavesMac(command ?? "") ? { allow: false, level: true, reason: "Routines don't run commands that can't be undone or that reach outside this Mac. Leave it for the person." } : { allow: true });
        }
        const cwd = apart ?? now.worktree?.path ?? store.project(now.projectId).path;
        // At Auto, a temporary folder counts as the project for writes (acp.ts, tempPlace), but never the person's own project
        // when that lives in one: a worker in its own worktree still asks before it writes into the person's checkout.
        const scratch = (p: string) => tempPlace(p, cwd, true) && !inFolder(store.project(now.projectId).path, resolve(cwd, p));
        // The skill folders you let Auto reach this session (the skill grants).
        const reach = this.reach(threadId);
        // "Don't ask again this turn": until it ends, an ask goes ahead only when Auto's own rule would run it (autoLets,
        // the same function Auto's path calls below, with the same skill folders), for a tool with no safety check of its
        // own; an edit only with every file it names in the project. Everything else still asks, and Read only's holds came
        // first. Add-on cards and questions and plans don't come this way.
        const forTurn = this.turnGrants.get(threadId) === turn && this.turns.get(threadId)?.turn === turn && !signal.aborted && !sig.aborted;
        // Only below Auto, as the level stands at this ask: raised mid-turn it stops mattering, lowered again it applies again.
        if (forTurn && this.turnLevel(threadId) && !held && req.risk !== "high" && this.turnCovers(req, command, cwd, reach.skills)) return Promise.resolve({ allow: true });
        const toolId = req.key ? tools.get(req.key)?.id : undefined;
        const access = now.access;
        // Auto: the tool's own auto mode lets through what it can; of what it hands over, reading and editing go ahead.
        // A tool with no such mode hands over every command, so a routine one goes ahead too: rated low, inside its
        // folder (or a skill's you allowed), sending none of your work out (risk.ts, routine, leavesMac); an install from the
        // project's lists still reaches the registry. The rest still comes to you.
        if (matrix?.action !== "ask" && !held && access === "auto" && !strayed && this.autoLets(req, command, cwd, reach.skills, Boolean(req.unjudged), scratch)) return Promise.resolve({ allow: true });
        /**
          Why it comes to you, most important first, each from the check that decided it: what can't be undone (risk.ts's
          table), what the tool said of its ask (outside the project, a host Codex asks to reach), then what made this level ask. A check that
          can't name its reason gives none.
        */
        const whyOf = (): ApprovalWhy[] => {
          const why: ApprovalWhy[] = [];
          const rated = command !== undefined ? riskOf(command) : undefined;
          if (req.risk === "high" && rated?.risk === "high" && rated.why) why.push(rated.why);
          why.push(...(req.why ?? []));
          const level = (text: string) => why.push({ kind: "level", text });
          if (held) level(`${now.sideOf ? "A side chat" : ACCESS_NAMES.read} asks before anything that changes files`);
          else if (strayed) level("A worker in its own worktree asks before editing outside it");
          else if (access === "ask" || access === "edits") {
            if (command !== undefined) level(`${ACCESS_NAMES[access]} asks before running commands`);
            else if (access === "ask" && EDIT_TOOLS.has(req.tool)) level(`${ACCESS_NAMES.ask} asks before every edit`);
          } else if (access === "auto" && req.risk !== "high") {
            if (command === undefined) {
              if (secret) level(`${ACCESS_NAMES.auto} leaves reading a .env file or a key to you`);
              else if (!EDIT_TOOLS.has(req.tool)) level(`${ACCESS_NAMES.auto} asks before tools other than reading and editing`);
            } else if (secret) level(`${ACCESS_NAMES.auto} leaves a command that names ${envFile ? "a .env file" : "a key or a folder of them"} to you`);
            else if (req.unjudged) {
              const runs = resolve(cwd, req.cwd ?? "");
              const j = judge(command, cwd, { inside: reach.skills, temp: scratch, runs });
              if (!j.ok && j.why) why.push(j.why);
              else if (j.ok) {
                const out = outwardOf(command);
                if (out) why.push(out);
                const led = ledBy(command, cwd, runs, scratch);
                if (led) why.push(led);
              }
            }
          }
          return why.filter((w, i) => why.findIndex((x) => x.kind === w.kind && x.text === w.text) === i);
        };
        /**
          What "don't ask again this session" can be offered for, each exactly what it allows. Nothing for what can't be
          undone. A rule only when it's the one the command reads as (ruleFor), so what's granted is what the label says;
          a skill only at Auto, for a tool nothing of its own judged (that's what Auto's rule lets through).
        */
        const grantsOf = (): ApprovalGrant[] => {
          if (req.risk === "high") return [];
          const grants: ApprovalGrant[] = [];
          if (req.rule && !secret && (command === undefined || ruleFor(command) === req.rule)) grants.push({ kind: "rule", label: req.rule });
          if (access === "auto" && req.unjudged && command !== undefined && !secret) {
            const skill = skillOffer(command, cwd);
            if (skill) grants.push({ kind: "skill", label: skill.label });
          }
          return grants;
        };
        const ask = (note?: string) => {
          // Stopped while the Reviewer read the step, or the turn ended: nothing to ask about.
          if (sig.aborted || signal.aborted || over) return Promise.resolve({ allow: false });
          settle();
          const id = uid("it");
          const grants = grantsOf();
          const rule = grants.find((g) => g.kind === "rule")?.label;
          // Whether "this turn" can be offered: the turn's grant would have let this very ask go (the same check as above,
          // at the same level and holds), so the card offers exactly what it will do.
          const turnGrant = this.turns.get(threadId)?.turn === turn && this.turnLevel(threadId) && !held && req.risk !== "high" && !this.unattended.has(threadId) && this.turnCovers(req, command, cwd, reach.skills);
          store.putItem(threadId, { kind: "approval", id, turn, at: Date.now(), tool: req.tool, title: req.title, description: [note, req.description].filter(Boolean).join("\n\n") || undefined, risk: req.risk, fields: req.fields, ...(rule ? { rule } : {}), ...(req.says ? { says: req.says } : {}), why: whyOf(), grants, turnGrant, state: "asking", toolId });
          // The level it was asked at: an answer is judged by the level when it's given (answer).
          this.cardLevel.set(id, store.thread(threadId).access);
          needsYou(req.title);
          return wait(this.approvals, id, sig).finally(() => this.cardLevel.delete(id));
        };
        // A command that only reads waits on no card at any level: Codex without its profiles (codex-keys.ts) asks about every one at Edits. The same checks as below, and
        // your own rule that says ask still asks.
        if (!held && (access === "edits" || access === "ask") && matrix?.action !== "ask" && req.risk !== "high" && command !== undefined && onlyReads(command, cwd, undefined, { walled: req.walled }) && !secret && this.autoLets(req, command, cwd, reach.skills, false)) return Promise.resolve({ allow: true });
        // Reviewer decides: reading goes ahead, what can't be undone comes to you, the Reviewer calls the rest.
        if (!held && access === "review" && req.risk !== "high") {
          // One that names a .env file or a key, or reads where Auto wouldn't by itself (autoLets: a sign-in through a pattern, a
          // cd home), is the Reviewer's to read like any other step.
          if (command !== undefined && onlyReads(command, cwd, undefined, { walled: req.walled }) && !secret && this.autoLets(req, command, cwd, reach.skills, false)) return Promise.resolve({ allow: true });
          // The Reviewer is shown only the start of a long step, and can't judge what it wasn't shown: you decide.
          if (tooLongToReview(req)) return ask(TOO_LONG);
          return this.stepCall(threadId, req, AbortSignal.any([sig, signal]), apart).then((call) => {
            // Its word is no good once you've stopped the turn it was for.
            if (sig.aborted || signal.aborted || over) return { allow: false };
            if (!call?.allow) return ask(call ? `${this.labelOf(call.model)}, reviewing: ${call.reason}` : undefined);
            settle();
            store.putItem(threadId, { kind: "approval", id: uid("it"), turn, at: Date.now(), tool: req.tool, title: req.title, risk: req.risk, fields: req.fields, rule: req.rule, ...(req.says ? { says: req.says } : {}), state: "approved", reason: call.reason, toolId, reviewer: call.model, answeredAt: Date.now() });
            return { allow: true };
          });
        }
        return ask(envFile && access === "auto" ? "This names a .env file, which often holds keys, and what the command prints goes to the model. So Auto leaves it to you." : undefined);
      },
      ask: (questions: Question[], sig, o) => {
        // Nobody answers after the turn, nor an optional question in a routine's step: the agent carries on with its own best guess.
        if (over || (o?.optional && this.unattended.has(threadId))) return Promise.resolve(null);
        settle();
        // A question that only asks leave to search the web (OpenCode's), answered by this computer as an approval of it would be.
        // Not at Read only, nor in a side chat, as with the web step's own ask.
        const here = store.thread(threadId);
        const auto = o?.consent && here.access !== "read" && !here.sideOf && !this.unattended.has(threadId) ? this.botAnswer?.(threadId, o.consent.what, questions[0]?.question ?? o.consent.what) : undefined;
        if (auto && o?.consent) {
          // OpenCode asks this right after the search's own ask, already said: one line for the one search.
          const said = store.timeline(threadId).findLast((x): x is Extract<Item, { kind: "notice" }> => x.turn === turn && x.kind === "notice");
          if (said?.text !== auto) store.putItem(threadId, { kind: "notice", id: uid("it"), turn, at: Date.now(), text: auto });
          return Promise.resolve(o.consent.answers);
        }
        const id = uid("it");
        store.putItem(threadId, { kind: "question", id, turn, at: Date.now(), questions, state: "asking", ...(o?.elicited ? { elicited: true } : {}) });
        needsYou(questions[0]?.question ?? "A question");
        return wait(this.questions, id, sig);
      },
      // A plan the tool proposes inside its turn (Claude Code's plan mode) waits there for your answer.
      propose: (title, text, sig) => {
        if (over) return Promise.resolve({ approve: false });
        // A security scan (or a question about a finding) has no plan to approve: approving one would take it off Read only
        // (answerProposal), so it reads on.
        const here = store.thread(threadId);
        const tag = here.security;
        if (tag?.kind === "scan" || tag?.kind === "ask") return Promise.resolve({ approve: false, note: "This is a security scan: it only reads, and nothing is approved to change. Carry on reading, and report what you find with Liner's security tools." });
        // Nor has a bot's chat, or the work of a bot that only reads: they stay at Read only whatever is approved.
        if (heldRead(here)) return Promise.resolve({ approve: false, note: here.bot !== undefined ? chatOnly(here.seat !== undefined ? "seat" : here.room !== undefined, "plan") : "This work only reads: no plan is approved to change files. Carry on reading, and say in your report what should change." });
        settle();
        const id = uid("it");
        store.putItem(threadId, { kind: "proposal", id, turn, at: Date.now(), title, plan: text, state: "asking" });
        needsYou(title);
        return wait(this.proposals, id, sig);
      },
      usage: (u: Partial<Usage>, total) => {
        // A count can come after the turn has ended (OpenCode's for a stopped turn, seconds later): it is still this turn's. It
        // isn't word from a turn started since, so that one's watchdog doesn't hear it, and a session deleted meanwhile takes none.
        if (!store.threads.some((x) => x.id === threadId)) return;
        if (!over) heard();
        // A session's running totals add what's new since its last report, so what other models
        // used in the thread (the Reviewer, the sidekick, an earlier tool) stays counted.
        const session = over ? endedSession : this.turns.get(threadId)?.session;
        const seen = (total && session && this.totals.get(session)) || {};
        if (total && session) this.totals.set(session, { ...seen, ...u });
        const before = { ...spent };
        // Its context is the session's unless a turn started since has its own to say.
        this.addUsage(threadId, u, total, seen, spent, { context: !over || !this.turns.has(threadId) });
        if (!accounted) return;
        // The turn's own record and mark were already written (runTurn): what came late is logged as its own line, marked late
        // with this turn's number, so what reads usage.jsonl adds it to the turn's record rather than count a turn more (api.ts
        // summarize); and its cost is added to the turn's mark.
        const late = { ...emptyUsage(), inputTokens: spent.inputTokens - before.inputTokens, outputTokens: spent.outputTokens - before.outputTokens, cacheReadTokens: spent.cacheReadTokens - before.cacheReadTokens, costUsd: spent.costUsd - before.costUsd };
        if (!late.inputTokens && !late.outputTokens && !late.cacheReadTokens && !late.costUsd) return;
        this.logUsage(store.thread(threadId), agentId, late, 0, undefined, { turn, late: true });
        const m = store.timeline(threadId).findLast((x) => x.kind === "turn" && x.turn === turn);
        if (m?.kind === "turn" && late.costUsd > 0) store.putItem(threadId, { ...m, costUsd: (m.costUsd ?? 0) + late.costUsd });
      },
      session: (id) => this.sessionNamed(threadId, agentId, id),
      notice: (text, key, o) => {
        // Said once a session: a setting's note the tool would repeat each turn it starts. Said again once the model or
        // its thinking level changed since, so a switch that fails again after switching back is told.
        if (o?.once) {
          const r = this.resolve(store.thread(threadId), agentId);
          const setting = `${r.provider}:${r.model}|${r.effort}`;
          const was = this.toldOnce.get(threadId);
          const told = was?.setting === setting ? was.told : new Set<string>();
          if (told.has(text)) return;
          this.toldOnce.set(threadId, { setting, told: told.add(text) });
        }
        settle();
        // A keyed notice says the same thing again as it changes (a retry's count): one line, kept up to date.
        const id = (key && notices.get(key)) || uid("it");
        if (key) notices.set(key, id);
        const prev = store.timeline(threadId).findLast((x) => x.id === id);
        store.putItem(threadId, { kind: "notice", id, turn, at: prev?.at ?? Date.now(), text, ...(o?.stop ? { stop: true } : {}), ...(o?.compact ? { compact: o.compact } : {}) });
      },
      heard: () => void (!over && heard()),
      // The lead's own turn's alone (not a brief's cards, a worker apart, or the Reviewer), and not once a later turn has begun.
      suggest: (text) => void (!cards && !apart && (this.turns.get(threadId)?.turn ?? turn) === turn && agentId === store.thread(threadId).agent && this.suggested(threadId, text)),
      effortNow: (level) => {
        // The lead's alone: it's the thread's model.
        if (agentId !== store.thread(threadId).agent || store.thread(threadId).effortNow === level) return;
        store.patchThread(threadId, { effortNow: level });
      },
      steersNow: () => {
        if (!over && !this.turns.get(threadId)?.abort.signal.aborted) this.setSteers(threadId, true);
      },
      error: (message, o) => {
        // An API endpoint out of credit is out of usage, in whatever words its tool passes that on: a bot's backup takes over there too.
        if (!o?.why && ((p) => isEndpoint(p) || p === LINER_CLI_PROVIDER)(this.resolve(store.thread(threadId), agentId).provider) && outOfCredit(message, o?.status)) return void api.limited(message);
        settle();
        errored = true;
        // A problem isn't a step at work: what it was doing goes now, not when the turn has wound down.
        if (!cards) this.doneDoing(threadId);
        const why = o?.why;
        if (!why) return void store.putItem(threadId, { kind: "error", id: uid("it"), turn, at: Date.now(), message });
        // A refusal or an overload: neither marks the tool as out of usage. Only an overload offers another tool to
        // carry on with (never by itself), and only the lead's own, whose model is what carrying on changes. A refusal
        // offers none: a refused request isn't sent to another provider.
        const t = store.thread(threadId);
        const r = this.resolve(t, agentId);
        const fallback = why === "overloaded" && agentId === t.agent && !t.sideOf ? this.fallbackAfter(r.provider, r.model) : undefined;
        store.putItem(threadId, { kind: "error", id: uid("it"), turn, at: Date.now(), message, why, provider: r.provider, ...(fallback ? { fallback } : {}) });
      },
      blocked: (words) => void (blocked = words),
      window: (w) => store.onWindow?.(this.resolve(store.thread(threadId), agentId).provider, w),
      limited: (message, until) => {
        settle();
        if (!cards) this.doneDoing(threadId);
        const r = this.resolve(store.thread(threadId), agentId);
        // A limit first said with no reset time takes one a later report gives: without it, it could never carry on at reset.
        if (limit) {
          const said = store.timeline(threadId).findLast((x) => x.kind === "limit" && x.turn === turn);
          if (limit.until || !until || said?.kind !== "limit") return;
          limit.until = until;
          this.limitedUntil.set(limitKey(`${r.provider}:${r.model}`), until);
          store.putItem(threadId, { ...said, until });
          return;
        }
        limit = { message, until, provider: r.provider, at: Date.now() };
        this.limitedUntil.set(limitKey(`${r.provider}:${r.model}`), until ?? Date.now() + LIMIT_UNKNOWN_MS);
        store.putItem(threadId, { kind: "limit", id: uid("it"), turn, at: Date.now(), message, until, provider: r.provider, fallback: this.fallbackFor(r.provider, r.model) });
      },
    };
    const answer = api.approve;
    // Not one Stop cut, which nobody refused.
    api.approve = async (req, sig) => {
      const a = await answer(req, sig);
      if (!a.allow && req.key && !over && !sig.aborted && !signal.aborted) refused.add(req.key);
      return a;
    };
    return {
      api,
      errored: () => errored,
      /** The step its tool blocked that the turn ended on, in words. */
      blocked: () => blocked,
      /** What the turn used, taken once for its record and mark: what comes after is logged on its own (usage). */
      account: () => ((accounted = true), spent),
      pace: pace.record,
      limited: () => limit,
      end: () => {
        settle();
        over = true;
        const now = this.turns.get(threadId);
        endedSession = now?.turn === turn ? now.session : undefined;
        // The turn has ended: it does nothing more, though its wind-down (snapshots, the Reviewer) takes a while yet. A brief's
        // cards end with the brief, while the lead's turn, and its line, go on.
        if (!cards) this.doneDoing(threadId);
        // A call with no result at the end didn't finish: stopped, or the tool broke off.
        for (const [, rec] of tools) {
          const it = store.timeline(threadId).find((x) => x.id === rec.id);
          if (it?.kind === "tool" && it.status === "running") store.putItem(threadId, { ...it, status: signal.aborted ? "stopped" : errored ? "failed" : "done", seconds: (Date.now() - rec.started) / 1000 });
        }
        // A request or plan the turn can no longer act on (the tool's process ended) expires, so it doesn't hold the session in Needs you.
        for (const id of pending) {
          const waiter = this.approvals.get(id) ?? this.proposals.get(id);
          if (!waiter) continue;
          this.approvals.delete(id);
          this.proposals.delete(id);
          const it = store.timeline(threadId).find((x) => x.id === id);
          if (it && "state" in it && it.state === "asking") store.putItem(threadId, { ...it, state: "expired" } as Item);
          waiter.reject(new Error("The turn ended."));
        }
        // A question still means something after its turn: the card stays, its waiter goes, so your
        // answer goes as your next message (answerQuestion) instead of to a tool that stopped listening
        // (a request is answered only while its live session holds it).
        for (const id of pending) {
          const waiter = this.questions.get(id);
          if (!waiter) continue;
          this.questions.delete(id);
          waiter.reject(new Error("The turn ended."));
        }
      },
    };
  }
}

/**
  Liner Code's tools by the names a tool offers them: Claude Code calls an MCP tool
  mcp__<server>__<tool>, OpenCode <server>_<tool>, and Codex lists them under the server's own
  name. A model told one name and offered another can call the one it was told (GPT-OSS did,
  through an API endpoint), so it's told the one it's offered. Hermes offers a server handed over
  ACP as mcp__editor_liner_<8 hex>__<tool>, the tag new each session, so the tag stays a placeholder.
  Antigravity (1.5.6) offers a server handed over ACP as mcp_<server>_<tool>, each with its schema, up front: Liner Code's is
  handed over as liner_<tag> there, the tag new each time agy starts (acp.ts namesNote says the current one), so the tag stays a
  placeholder here too, unless `server` names one.
*/
export const linerName = (family: string, server = "liner") => (tool: string) => (family === "claude" ? `mcp__liner__${tool}` : family === "opencode" ? `liner_${tool}` : family === "hermes" ? `mcp__editor_liner_<tag>__${tool}` : family === "antigravity" ? `mcp_${server === "liner" ? "liner_<tag>" : server}_${tool}` : tool);
/** The same in a bot's chat. An agent you added that can hold one is Liner Code Cli (providers/liner-cli.ts), which names them as OpenCode does; how any other names them isn't known. */
export const chatName = (family: string) => linerName(family === "acp" ? "opencode" : family);

/**
  What every agent is told when Liner Code's tools come with it. Without it, a tool with a
  computer-use plugin of its own (Codex, say) reached for that to check a page, outside the app.
  `reads`: the session only reads, for as long as it lasts ("held": it isn't offered the tools that write, liner-tools.ts
  READS_ENV, so it isn't told of them) or while its level says so ("now").
*/
export function toolsNote(n: (tool: string) => string, family?: string, server = "liner", reads?: "held" | "now") {
  const held = reads === "held";
  return [
    `Liner Code runs this session. Its own tools (the \`${family === "antigravity" && server === "liner" ? "liner_<tag>" : server}\` MCP server) reach what the person sees beside this chat:`,
    // Antigravity gets them under a tag made new each time it starts, said in the conversation (acp.ts namesNote).
    ...(family === "antigravity" && n("x").includes("<tag>") ? ["(<tag> is a short code Liner Code makes new each time the agent starts; the conversation names the current one, and only that one is Liner Code's.)"] : []),
    // Hermes keeps them in its catalog of tools loaded on demand, under a tag of its own.
    ...(family !== "antigravity" && n("x").includes("<tag>") ? ["(<tag> is a short code that changes from session to session. When one isn't in your tool list, find it with tool_search and call it through tool_call.)"] : []),
    // Liner's server asks Codex for them up front (codexMcp, omit_tools_from); a Codex too old for that keeps them behind its tool search.
    ...(family === "codex" ? ["(If these aren't in your tool list, find them with tool_search, searching \"liner design browser\", and call them from what it returns.)"] : []),
    `- ${n("browser_open")} opens ${held ? "a page of the project" : "a page of what you build"} in their Browser: a dev server on this Mac (localhost:5173, or just a port) or an HTML file in this folder (index.html), which needs no server. ${held ? `${n("browser_read")} and ${n("browser_screenshot")} then look at that page, and report its console errors.` : `${["browser_read", "browser_click", "browser_type", "browser_press"].map(n).join(", ")} and ${n("browser_screenshot")} then use that page, and report its console errors. On a canvas (a game), click a point with x and y, or press keys.`}`,
    held
      ? `- ${n("server_list")} says which dev servers run, and ${n("server_logs")} reads what one printed.`
      : `- ${n("server_start")} runs a dev server named in .claude/launch.json (the file Claude Code reads; write it first when it's missing) and opens it in their Browser. Use it rather than starting a dev server from your shell: Liner Code stops it when nobody needs it and starts it again when they come back. ${n("server_logs")} reads what it printed, ${n("server_stop")} stops it.`,
    `- ${n("show_page")} shows them a chart or a table in the chat.`,
    ...(held
      ? [
          `- ${["design_files", "design_tree", "design_node", "design_selection", "design_shot"].map(n).join(", ")} read Liner Design's canvas: the design files of this folder (.liner/designs/<file>/), each frame one HTML file there.`,
          `- ${n("sessions_search")} looks through earlier sessions here.`,
        ]
      : [
          `- ${n("design_show")} shows a screen, page or prototype you design in their Design surface, version by version: write it as one HTML file under .liner/designs/ and call it with the path (or pass the page as html). They comment on parts of it there, and ask for it to be built.`,
          `- ${["design_files", "design_frame", "design_tree", "design_node", "design_selection", "design_shot"].map(n).join(", ")} work on Liner Design's canvas: the design files of this folder (.liner/designs/<file>/), each frame one HTML file there that you may also edit with your own tools. ${n("design_built")} records a frame you built as a file of the project; ${n("design_picture")} asks for an AI picture (one a model generates from words) when the person set up AI pictures; without them, leave a labelled empty box.`,
          `- ${n("memory_add")} saves a fact about this project that later sessions start with; ${n("sessions_search")} looks through earlier sessions here.`,
        ]),
    ...(reads === "now" ? [`This session is at Read only now: ${["browser_click", "browser_type", "browser_press", "server_start", "server_stop", "design_show", "design_frame", "design_built", "design_picture", "memory_add"].map(n).join(", ")} and the add-on tools refuse until the person raises its level. Say what you'd change instead.`] : []),
    held ? "Look at web pages with these tools, not with any other browser or computer-use tool." : "Check web pages you build or change with these tools, not with any other browser or computer-use tool, and open the page again after each edit.",
  ].join("\n");
}

/** What a side chat is told on top of its soul: the session goes on without it, and it only reads. */
const SIDE_RULES = [
  "This is a side chat beside a Liner Code session. The user is asking you about that session on the side while it carries on: what was done, why, how the code works, what to try next.",
  "Answer directly. Read files and search the project as you need, but don't edit anything or plan changes to make: nothing said here goes back into the session.",
].join("\n");

/** Terminal output as text: no colours, and a line redrawn in place (\r) keeps only its last state. */
export const clean = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r\n/g, "\n").replace(/^[^\n]*\r(?=[^\n])/gm, "");
/** The end of a run's output, which is where test runners say how it went. */
const tailOf = (s: string) => clean(s).split("\n").slice(-400).join("\n").slice(-24000);
/** A diff short enough for a reader's prompt. */
const cut = (diff: string) => (diff.length > 60000 ? `${diff.slice(0, 60000)}\n… (the rest of the diff is cut off)` : diff);

/** A Liner Security session that only reads (a scan, a question about a finding): it takes no snapshots of the folder it reads. */
export const readsOnlyTag = (t: Thread) => t.security?.kind === "scan" || t.security?.kind === "ask";

/** A message that only asks for a pull request: "create pr", "open a pull request", "/pr". */
export function isPrAsk(text: string) {
  return /^(?:\/pr|(?:please\s+)?(?:create|open|make|raise|submit)\s+(?:a\s+|the\s+)?(?:pr|pull\s+request))[\s.!]*$/i.test(text.trim());
}

/**
  What the person reads of a message, as thread.send may carry it (UserShown), checked: a line of text and up to 8 chips of
  the known kinds, each cut to a sane length. Anything else is dropped, never the message.

  Where `shown` may go, and nowhere else: the user item and the queued message that hold it; the app's timeline and queue
  row; the session's title and a commit's subject (labels the person reads, named after what they asked); the export (for
  the person, beside the text); and the person's own session search in the app (sessions.search, `person`). It never goes
  to an agent or an outside tool: prompts, handoffs, the reviewer, steers, agent-side session search (sessions_search),
  outside-tools readouts and the Desk all read `text`, which is what the agent was told. A short line Liner wrote for the
  person would read to another agent as something the person said that was never said to the agent. The one label made
  from it that agents also see, the session's name, reaches them as memory.ts titleForAgents gives it: from `text`. One
  place hands the person's name on as it is: add-on panels (panels.ts session.info and sessions.list), which are drawn for
  the person; a panel that passes that name to ai.ask passes what the person reads.
*/
const SHOWN_KINDS = new Set(["check", "frame", "layer", "compare", "build"]);
export function shownOf(x: unknown): UserShown | undefined {
  if (!x || typeof x !== "object") return undefined;
  const o = x as { text?: unknown; chips?: unknown };
  if (typeof o.text !== "string") return undefined;
  const chips = (Array.isArray(o.chips) ? (o.chips as { kind?: unknown; label?: unknown }[]) : [])
    .filter((c) => Boolean(c) && typeof c === "object" && SHOWN_KINDS.has(c.kind as string) && typeof c.label === "string" && Boolean(c.label.trim()))
    .slice(0, 8)
    .map((c) => ({ kind: c.kind as ShownChip["kind"], label: (c.label as string).trim().slice(0, 80) }));
  const text = o.text.trim().slice(0, 2000);
  if (!text && !chips.length) return undefined;
  return { text, ...(chips.length ? { chips } : {}) };
}

// The first words of a first message, as a session's name: memory.ts has it, beside the name agents read.
export { titleFrom };

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
/**
  Markdown that stops inside a code block or a code span: a paragraph split there shows both halves broken (sink's tool).
  A fence closes on a line of the same mark at least as long; a span closes on a run of as many backticks, and never
  outlives a blank line.
*/
export function endsInCode(text: string) {
  let fence = "";
  let ticks = 0;
  for (const line of text.split(/\r?\n/)) {
    if (fence) {
      const close = FENCE_CLOSE.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = "";
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    // A backtick fence's info string can't hold a backtick; a line that does is a code span instead.
    if (open && (open[1][0] === "~" || !open[2].includes("`"))) {
      fence = open[1];
      ticks = 0;
      continue;
    }
    if (!line.trim()) {
      ticks = 0;
      continue;
    }
    for (let i = 0; i < line.length; ) {
      if (!ticks && line[i] === "\\") {
        i += 2;
        continue;
      }
      if (line[i] !== "`") {
        i++;
        continue;
      }
      let end = i + 1;
      while (line[end] === "`") end++;
      if (!ticks) ticks = end - i;
      else if (end - i === ticks) ticks = 0;
      i = end;
    }
  }
  return Boolean(fence) || ticks > 0;
}

/** Words that aren't the person's, inside the note below: cut, and every line after the first marked, so none of them can pass for a line of the note's own ("You were asked: …"). */
const theirWords = (text: string) => (text.length > 1200 ? `${text.slice(0, 1200)}…` : text).replace(/\r\n?|[\u2028\u2029\v\f\u0085]/g, "\n").replace(/\n/g, "\n  > ");

/** How a bot's card about an app stands, in the note below. */
const APP_CARD: Record<Extract<Item, { kind: "appask" }>["state"], string> = { asking: "not answered yet", running: "they said yes, and it is on its way", done: "they said yes, and it was done", failed: "they said yes, and it didn't work", declined: "they said no", unknown: "it isn't known whether it ran", closed: "it was closed and didn't run" };

/**
  The conversation so far, for a session that starts fresh: a handoff note. What you asked stays whole and the newest work
  comes first in the budget: older answers shrink, then drop, before your requests do. The first ask, the plan as it stands
  and the files changed outlive a turn that's left out: the first request is kept whatever else drops.
  `label` names a model by its ref ("Opus 5.5"): given
  for a switch, so the tool taking over reads who said what instead of being told it said it itself. `from` is the model it
  takes over from (switchedFrom), else the newest turn's.
*/
export function handoff(items: Item[], why: "switch" | "fork" | "restart" = "switch", budget = 24000, label?: (ref: string) => string, from?: string) {
  const switching = why === "switch";
  // Who worked each turn, by the turn's first mark: what a switch says answered it.
  const model = new Map<number, string>();
  for (const it of items) if (it.kind === "turn" && !model.has(it.turn)) model.set(it.turn, it.model);
  const answerer = (turn: number) => (!switching ? "You" : (label && model.has(turn) ? label(model.get(turn)!) : "") || "The agent before you");
  const askedWord = switching ? "The person asked" : "You were asked";
  // A message from a bot (the brief of its work) isn't the person's, and is said so.
  // What was picked on a card as something else was written stands with that message, as the bot was told it.
  const askLine = (it: Extract<Item, { kind: "user" }>) => `${it.answered ? `The person's answers to the card that asked them:\n${pairs(it.answered).join("\n")}\n` : ""}${it.from?.kind === "bot" ? "The brief" : it.from?.kind === "pr" ? "Liner Code, not the person, on its pull request" : askedWord}${it.reply ? ` ${replyAside(it.reply)}` : ""}: ${it.text}${it.files?.length ? `\n(Attached to it: ${it.files.join(", ")})` : ""}`;
  const turns = new Map<number, string[]>();
  const add = (turn: number, line: string) => turns.set(turn, [...(turns.get(turn) ?? []), line]);
  /** What each turn asked, whole, however many lines it runs to. */
  const asked = new Map<number, string[]>();
  for (const it of items) {
    // A /compact was a command to the tool, not a question left open for the next model.
    if (it.kind === "user" && COMPACT.test(it.text)) continue;
    if (it.kind === "user") {
      add(it.turn, askLine(it));
      asked.set(it.turn, [...(asked.get(it.turn) ?? []), askLine(it)]);
    }
    // In a bot's chat: work that came back, which is a report and not the person's words; the work it started; its job as it was changed.
    else if (it.kind === "result") add(it.turn, `(Work came back, not from the person: "${it.title}", ${it.state}. Its last words: ${theirWords(it.text)})`);
    else if (it.kind === "work") add(it.turn, `(Started the work "${it.title}".)`);
    // Words between bots stay said whose they are, so a fresh context never takes them for the person's.
    else if (it.kind === "botline" && it.what !== "note" && it.text) add(it.turn, `(${it.what === "sent" ? "You wrote to another of the person's bots" : "Another of the person's bots wrote, not the person"}: ${theirWords(it.text)})`);
    else if (it.kind === "botplan") add(it.turn, "(Showed the person a plan for several bots as a card.)");
    else if (it.kind === "botchange" && it.what === "job") add(it.turn, it.undone ? "(A change to the job was undone.)" : `(The job was changed to: ${it.after})`);
    // Without its words: one kept from a card for a customer has a stranger's question in it (telegram.ts), and what customers are told is no news of this chat.
    else if (it.kind === "botchange" && it.what === "answer" && !it.undone) add(it.turn, "(Kept an answer for customers.)");
    else if (it.kind === "botchange" && it.what === "name") add(it.turn, `(You were named ${it.after}.)`);
    else if (it.kind === "botproposal") add(it.turn, `(Suggested these bots to the person: ${it.drafts.map((d) => d.name).join(", ")}, ${it.state === "made" ? "and they pressed Make" : it.state === "declined" ? "and they said not now" : "not answered yet"}.)`);
    else if (it.kind === "botmake") add(it.turn, `(${((names) => (it.state === "made" ? `Made ${names} for the person, with a chat of its own` : `Asked the person on a card which model ${names} should think with, ${it.state === "asking" ? "not answered yet, so nothing is made" : "and it was dropped, so nothing was made"}`))(it.drafts.map((d) => d.name).join(", "))}.)`);
    // Its cards about the person's apps, so a chat that opens afresh neither asks for the same again nor takes it for done.
    else if (it.kind === "appask") add(it.turn, `(Asked the person on a card for “${it.title}” with ${it.app.name}: ${APP_CARD[it.state]}.)`);
    else if (it.kind === "appoffer") add(it.turn, `(Asked the person on a card for ${it.app.name}: ${it.state === "added" ? "they let you use it" : it.state === "declined" ? "they said not now" : "not answered yet"}.)`);
    else if (it.kind === "tooloffer" && it.state !== "replaced") add(it.turn, `(Asked the person on a card to install ${it.draft.name}: ${it.state === "added" ? "it is installed" : it.state === "declined" ? "they said not now" : it.state === "failed" ? "it didn't work" : "not done yet"}.)`);
    else if (it.kind === "deskuse") add(it.turn, `(Used your computer${it.sites.length ? `, on ${it.sites.join(", ")}` : ""}.)`);
    else if (it.kind === "deskask") add(it.turn, `(Asked the person to do this on your computer: “${it.what}”: ${it.state === "done" ? "they did, and handed it back" : it.state === "declined" ? "they said not now" : "not done yet"}.)`);
    // Without its words too: what it still remembers is in its instructions, and a line taken out since must not come back here.
    else if (it.kind === "botchange" && it.what === "memory" && !it.undone) add(it.turn, it.op === "add" ? "(Kept a line in your memory.)" : "(Took a line out of your memory.)");
    else if (it.kind === "text" && it.text.trim()) add(it.turn, `${answerer(it.turn)} answered: ${it.text.length > 2400 ? `${it.text.slice(0, 2400)}…` : it.text}`);
    else if (it.kind === "proposal" && it.state === "approved") add(it.turn, `The plan that was approved: ${it.title}\n${it.plan}`);
    else if (it.kind === "checkpoint" && it.files.length) add(it.turn, `Files changed${it.reverted ? " (since undone)" : it.committed ? ` (committed ${it.committed})` : ""}: ${it.files.map((f) => f.path).join(", ")}`);
    // A command that failed says how, in its last lines: what the next model would otherwise run again to find out.
    else if (it.kind === "tool" && it.toolKind === "exec" && it.status === "failed" && it.output?.trim()) add(it.turn, `(${it.title}, failed: …${clean(it.output).trim().slice(-400)})`);
    else if (it.kind === "tool" && (it.toolKind === "exec" || it.toolKind === "edit" || it.toolKind === "write")) add(it.turn, `(${it.title}${it.status === "failed" ? ", failed" : it.status === "stopped" ? ", stopped" : ""})`);
    // How a turn ended when it didn't end well: the next model carries on from half-done work, not from a finished answer.
    else if (it.kind === "notice" && it.text === "You stopped this turn.") add(it.turn, "(The person stopped this turn before it finished.)");
    else if (it.kind === "error" || it.kind === "limit") add(it.turn, `(The turn ended on a problem: ${it.message.slice(0, 400)})`);
  }
  // What outlives the turns left out: the first ask, the plan as it stands, the files changed and not undone.
  const firstAsk = items.find((x): x is Extract<Item, { kind: "user" }> => x.kind === "user" && !COMPACT.test(x.text));
  const plan = items.findLast((x) => x.kind === "plan");
  const open = plan?.kind === "plan" && plan.entries.some((e) => e.status !== "completed") ? plan.entries : [];
  let planNote = open.length ? `The plan as it stands:\n${open.map((e) => `- [${e.status === "completed" ? "x" : e.status === "in_progress" ? "~" : " "}] ${e.title}`).join("\n").slice(0, 1600)}` : "";
  const files = [...new Set(items.flatMap((x) => (x.kind === "checkpoint" && !x.reverted ? x.files.map((f) => f.path) : [])))];
  let filesNote = "";
  if (files.length) {
    const prefix = "Files changed so far and not undone: ";
    const shown: string[] = [];
    for (const f of files.slice(0, 40)) {
      const next = shown.length ? `${shown.join(", ")}, ${f}` : f;
      const rest = files.length - (shown.length + 1);
      const tail = rest > 0 ? ` and ${rest} more` : "";
      if (shown.length && prefix.length + next.length + tail.length > 1600) break;
      shown.push(f);
    }
    const rest = files.length - shown.length;
    const raw = `${prefix}${shown.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}`;
    filesNote = raw.length > 1600 ? `${raw.slice(0, 1599)}…` : raw;
  }
  let firstNote = firstAsk?.kind === "user" ? `${firstAsk.from?.kind === "bot" ? "The brief, which started it" : "The first ask, which started it"}: ${firstAsk.text.length > 1600 ? `${firstAsk.text.slice(0, 1600)}…` : firstAsk.text}` : "";
  const blocks = [...turns.entries()].sort((a, b) => a[0] - b[0]).map(([turn, lines]) => ({ turn, whole: lines.join("\n"), asks: (asked.get(turn) ?? []).join("\n") }));
  const cutLine = "\n(cut here: it was too long to carry over)";
  // Reserve room for at least a truncated newest turn when turns exist, so stand-apart notes cannot push room below usable space.
  if (blocks.length && budget > 0) {
    const minTurn = Math.min(budget, Math.max(Math.min(budget, cutLine.length + 32), Math.floor(budget * 0.2)));
    const apartCap = Math.max(0, budget - minTurn);
    const notes = [firstNote, planNote, filesNote];
    const need = notes.reduce((n, s) => n + (s ? s.length + 2 : 0), 0);
    if (need > apartCap) {
      const active = notes.filter(Boolean);
      const avail = Math.max(0, apartCap - active.length * 2);
      const total = active.reduce((n, s) => n + s.length, 0);
      const trimNote = (s: string) => {
        if (!s || !avail || !total) return "";
        const cap = Math.floor((s.length / total) * avail);
        if (cap < 12) return "";
        return s.length > cap ? `${s.slice(0, cap - 1)}…` : s;
      };
      firstNote = trimNote(firstNote);
      planNote = trimNote(planNote);
      filesNote = trimNote(filesNote);
    }
  }
  // Room kept for what stands apart from the turns, so the note stays in the budget.
  const room = budget - [firstNote, planNote, filesNote].reduce((n, s) => n + (s ? s.length + 2 : 0), 0);
  // Newest first into the budget; an older turn that doesn't fit keeps only what you asked.
  const kept: { turn: number; text: string }[] = [];
  let used = 0;
  let dropped = 0;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const { whole, asks } = blocks[i];
    // The blank line between turns counts too, or hundreds of short turns run past the budget.
    const gap = kept.length ? 2 : 0;
    let b = whole;
    if (used + gap + b.length > room) b = asks;
    // The newest turn always goes, cut to half the budget if it must be, so one huge paste leaves room for the work before it,
    // and cut to the room left when the notes apart take more than half (or even less than `cutLine`), so it isn't dropped.
    if (!kept.length && (!b || b.length > room)) {
      const src = b || whole;
      b = room >= cutLine.length ? `${src.slice(0, Math.min(budget >> 1, room - cutLine.length))}${cutLine}` : room > 1 ? `${src.slice(0, room - 1)}…` : src.slice(0, Math.max(0, room));
    }
    if (!b || (kept.length > 0 && used + gap + b.length > room) || (kept.length === 0 && b.length > room)) {
      dropped = i + 1;
      break;
    }
    kept.unshift({ turn: blocks[i].turn, text: b });
    used += gap + b.length;
  }
  // The first ask goes on its own only when its turn was left out.
  const firstKept = firstAsk && kept.some((k) => k.turn === firstAsk.turn && k.text.includes(firstAsk.text.slice(0, 200)));
  const apart = [firstKept ? "" : firstNote, planNote, filesNote].filter(Boolean);
  const fromWho = switching && label ? (from ?? [...model.entries()].sort((a, b) => b[0] - a[0])[0]?.[1]) : undefined;
  const lead =
    why === "switch"
      ? `You're taking over this conversation from ${fromWho ? label!(fromWho) : "another model"}. Here is a handoff note with everything so far: what the person asked, what was answered and done, and where it was left. It's context, not a new request: what to do now is the person's message after it`
      : why === "fork"
        ? "This is a copy of a conversation, continuing from here. Here it is so far"
        : "This conversation started before this session. Here it is so far";
  return `${lead}; carry on from where it left off.\n\n<earlier>\n${apart.length ? `${apart.join("\n\n")}\n\n` : ""}${dropped ? `(${dropped} older ${dropped === 1 ? "turn" : "turns"} left out)\n\n` : ""}${kept.map((k) => k.text).join("\n\n")}\n</earlier>`;
}

/**
  What the Reviewer said about the last change that no model has heard yet: its checks that passed
  with notes, or still found problems after the last round. Findings sent back to be fixed were
  heard then. Null when there's nothing to say; else the words and the checks they're from.
*/
export function reviewerWord(items: Item[], label: (ref: string) => string) {
  const change = items.findLast((x) => x.kind === "checkpoint" && !x.reverted);
  const reviews = items.filter((x): x is Extract<Item, { kind: "review" }> => x.kind === "review" && x.turn === change?.turn && !x.heard && (x.status === "passed" || x.status === "blocked") && x.findings.length > 0);
  if (!reviews.length) return null;
  const text = reviews
    .map((r) => {
      const blocking = r.findings.filter((f) => f.severity === "blocking");
      const lines = [...blocking, ...r.findings.filter((f) => f.severity !== "blocking")].map((f) => `- ${f.severity === "blocking" ? "" : "(a note) "}${f.file}${f.line ? `:${f.line}${f.endLine && f.endLine !== f.line ? `-${f.endLine}` : ""}` : ""}: ${f.note}`);
      const how = r.status === "passed" ? "passed it, with these notes" : `didn't pass it, and these are still there${r.round > 1 ? ` after ${r.round} rounds` : ""}`;
      return `The Reviewer (${label(r.reviewer)}) read the last change and ${how}${r.summary ? ` (${r.summary.trim()})` : ""}:\n${lines.join("\n")}`;
    })
    .join("\n\n");
  return { text, reviews };
}

/** The brief in a sidekick call's input, as its tool showed it (JSON, or nothing yet). */
function briefIn(input?: string) {
  try {
    const b = (JSON.parse(input ?? "") as { brief?: unknown })?.brief;
    return typeof b === "string" && b.trim() ? b.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** The title and prompt in a subagent call's input, as its tool showed it (JSON, or nothing yet). */
function subagentIn(input?: string): { title?: string; prompt?: string } {
  try {
    const j = JSON.parse(input ?? "") as { title?: unknown; prompt?: unknown };
    return {
      title: typeof j?.title === "string" && j.title.trim() ? j.title.trim() : undefined,
      prompt: typeof j?.prompt === "string" && j.prompt.trim() ? j.prompt.trim() : undefined,
    };
  } catch {
    return {};
  }
}

/** The provider session a part of a thread resumes: the lead's, or another's by who it is (the sidekick's, "@<its ref>"). */
function savedSession(t: Thread, agentId: string) {
  return agentId === t.agent ? t.providerSession : t.sessions?.[agentId];
}

/** What a turn or a read that needs a tool that's gone says: the model, and what to do. */
const toolGone = (model: string, todo: string) => `${model} runs on a tool that isn't here any more (an account or an API endpoint that was removed). ${todo}`;

/** "codex:gpt-5.6-luna" → "GPT-5.6-Luna", for the lines the Reviewer writes. */
function reviewerLabel(ref: string) {
  const { model } = splitModel(ref);
  return hostedName(model) ?? model.replace(/^claude-/, "").replace(/-(\d+)-(\d+)$/, " $1.$2").replace(/^(.)/, (c) => c.toUpperCase()).replace(/^Gpt/, "GPT");
}

export type { Finding };
