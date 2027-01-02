/*
  What every provider adapter implements. An adapter turns one agent runtime's stream into the
  same few calls on a TurnSink, so the timeline, approvals and checkpoints work the same way for
  Claude Code, Codex, Hermes and OpenCode. A provider that can't do something (approvals in
  Codex exec, say) simply never calls that part of the sink.
*/
import type { Access, AgentChat, AgentRun, ApprovalWhy, CallSize, CommandInfo, CompactNote, ContextUse, Effort, ErrorWhy, LimitWindow, ModelHolds, ModelInfo, SkillInfo, PlanEntry, ProviderInfo, Question, Risk, ToolKind, ToolLimits, Usage } from "../../../contracts/src/index.ts";
import { homedir } from "node:os";
import type { Connection } from "../addons.ts";
import type { Catalogued } from "./endpoint-levels.ts";

/**
  What a tool wrote to stderr, fit for the timeline, which is shown and saved: home folders become ~,
  and keys, tokens and sign-in links come out. A value `env` holds
  under a secret's name goes too, whatever it looks like.
*/
export function scrub(text: string, env: NodeJS.ProcessEnv = process.env) {
  let out = text.replaceAll("\0", "");
  for (const home of new Set([env.HOME, env.USERPROFILE, homedir()])) if (home && home.length > 1) out = out.split(home).join("~");
  for (const [name, value] of Object.entries(env)) if (value && value.length >= 8 && /(KEY|TOKEN|SECRET|PASSWORD)$/i.test(name)) out = out.split(value).join("[redacted]");
  return out
    .replace(/https?:\/\/[^\s]*\/pair#[^\s]*/gi, "[pairing-url]")
    .replace(/https?:\/\/accounts\.google\.com[^\s]*/gi, "[sign-in-url]")
    .replace(/\bBearer\s+[A-Za-z0-9._\-+=/]+/gi, "Bearer [redacted]")
    .replace(/\bAuthorization:\s*Basic\s+\S+/gi, "Authorization: Basic [redacted]")
    .replace(/\bx-api-key:\s*\S+/gi, "x-api-key: [redacted]")
    .replace(/\b(?:sk-[A-Za-z0-9][A-Za-z0-9_-]{7,}|ghp_[A-Za-z0-9]+|xox[a-zA-Z]-[A-Za-z0-9-]+)\b/g, "[redacted]");
}

/** Text no person typed, as a prompt: one that starts with "/" would run a command of its tool's or the person's, so a zero-width space ahead of it keeps it just words. */
export const asWords = (text: string) => (/^\s*\//.test(text) ? `\u200b${text}` : text);

/** Folders at the top of a disk: a word naming one is a path, never an agent's command. */
const ROOT_FOLDERS = new Set(["tmp", "etc", "usr", "var", "opt", "bin", "sbin", "lib", "dev", "home", "root", "srv", "mnt", "proc", "sys", "private", "Users", "Applications", "Library", "System", "Volumes"]);
/** A shell command whose next word is a path ("ls /tmp", "cd /build"), so that word is one too. */
const PATH_BEFORE = /(?:^|[\s`$(])(?:sudo\s+)?(?:ls|cd|pushd|cat|less|head|tail|rm|rmdir|mkdir|cp|mv|ln|touch|chmod|chown|stat|du|df|find|tree|file|open|grep|rg)(?:\s+-[\w-]+)*\s+$/;
/** What a search is for, as its step's title says it. The very word its title has when nothing names the search ("Search files") goes in quotes, since the window says that one in the language of the app, and never what an agent looked for. */
export const lookedFor = (query: string, nothing: string) => (!query ? nothing : query === nothing ? `“${query}”` : query);
/**
  Text Liner Code writes for Antigravity, made safe to send: agy runs a command it knows found anywhere in a prompt, not only at
  its start, so a "/review" quoted in an earlier answer would run. A word joiner after the slash keeps it a word to the model.
  Only a word that starts with one slash: a path (/src/app.ts, two slashes) is left as it is, and so is a one-part path that is
  plainly one (/tmp, or what a shell command names: "ls /build"), which a command copied from the note must still reach.
  `paths` false: words a bot, a model or a customer wrote, where a shell command in front makes no path of a command ("ls /plan" ran
  it, on the real one). No folder at the top of a disk is a command of agy's.
*/
export const inertSlashes = (text: string, paths = true) =>
  text.replace(/(?<=^|\s)\/([^\s/]+)(?=\s|$)/g, (word, name: string, at: number) => (ROOT_FOLDERS.has(name.replace(/[.,;:!?)`'"]+$/, "")) || (paths && PATH_BEFORE.test(text.slice(Math.max(0, at - 60), at))) ? word : `/\u2060${name}`));

export type ToolUpdate = {
  /** The provider's id for the call, so later updates find it. */
  key: string;
  tool: string;
  toolKind: ToolKind;
  title: string;
  input?: string;
  output?: string;
  /** stopped: ended by Stop, or with its turn, before it finished. */
  status: "running" | "done" | "failed" | "stopped";
  path?: string;
  /** How long what the model wrote and got back really are, where `input` and `output` hold less of them (contracts CallSize). */
  size?: CallSize;
  /**
    The agent a "task" call sent off, as it stands now (the whole of it each time). `parentKey`: the
    call of the agent that sent it, when an agent did; the runtime makes it that row's id. One in the
    background (its call done, `state` "running") goes on after its turn: its updates go to the sink
    of the turn that sent it, which takes them on that row after the turn has ended, until it ends.
  */
  agent?: Omit<AgentRun, "parent"> & { parentKey?: string };
};

export type ApprovalRequest = {
  /** The tool call it's for: the key its tool updates carry. */
  key?: string;
  tool: string;
  title: string;
  description?: string;
  risk: Risk;
  fields: { label: string; value: string }[];
  /** What "Don't ask again for … this session" would allow, like "pnpm test" or "Edit". */
  rule?: string;
  /**
    Nothing of the tool's own has judged this step: it has no auto mode (OpenCode and the other ACP tools), or its Auto
    can't run here (noAuto). In Auto, Liner Code then lets a routine command through itself (risk.ts, routine). Left out
    where the tool's Auto did run: what that hands over, it meant for you.
  */
  unjudged?: boolean;
  /** The agent's own words for what the command does (OpenCode's and Claude Code's `description`, Codex's reason), as saysOf makes them. */
  says?: string;
  /**
    Why it comes to you, as far as the tool's side knows: a place outside the project, a host, an edit that names no file.
    The runtime puts what can't be undone first and what made the level ask after (runtime.ts, approve).
  */
  why?: ApprovalWhy[];
  /**
    The agent tool's own built-in web search or web fetch, as its driver knows it (never a tool from an MCP server, whatever
    its name): the only asks a headless computer whose bot may answer lets through by itself (Runtime.botAnswer).
  */
  web?: "web search" | "web fetch";
  /** A step of the tool's own that changes things though it is no edit and no command, as its driver knows it: Read only refuses it with no card (runtime.ts readForbids). */
  changes?: true;
  /** Its command runs behind the system's wall (wall.ts), which refuses every write whatever git starts. */
  walled?: true;
  /** The folder the step runs in, where it isn't the session's: an agent's shell keeps the folder an earlier step went to. */
  cwd?: string;
};

/** The agent's words for a step as the card shows them: one line, trimmed, at most 140 characters. None when it said nothing. */
export function saysOf(text: unknown) {
  if (typeof text !== "string") return undefined;
  const line = text.replace(/\s+/g, " ").trim();
  if (!line) return undefined;
  return line.length > 140 ? `${line.slice(0, 139).trimEnd()}…` : line;
}

export type TurnSink = {
  /** Streamed answer text. A new `block` starts a new paragraph item. */
  text(delta: string, block?: string): void;
  /**
    Takes back the text streamed under `block` (a draft cut off by a retry, which the full answer replaces): its item leaves the
    timeline and the saved thread. Nothing, for a block it never streamed.
  */
  withdraw?(key: string): void;
  reasoning(delta: string, block?: string): void;
  tool(update: ToolUpdate): void;
  plan(entries: PlanEntry[]): void;
  /**
    Asks you; resolves with your answer. Rejects if the turn is stopped first. `level`: a no that no person said, but the session's
    access level (Read only refuses an edit, or a command that changes things, outright), a permission rule, a routine's limits, or
    a turn that is over; `reason` is then the sentence for the model, said as it is and never as the person's words.
  */
  approve(req: ApprovalRequest, signal: AbortSignal): Promise<{ allow: boolean; reason?: string; level?: boolean }>;
  /** Asks you to pick between options; resolves with an answer per question, or null if you skipped. */
  /** `optional`: fine to go unanswered, so nobody being there (a routine) answers it with null rather than waiting. */
  /** `elicited`: an MCP server asks it (an elicitation), not the agent, so an app outside Liner Code can't answer a choice of it. */
  /**
    `consent`: the question only asks leave for something its tool does (OpenCode's "Allow OpenCode to search the web?"), and
    `answers` is the answer that gives it, by question: what Liner answers when the person let it answer such an ask
    (Runtime.botAnswer). Shown as any question otherwise.
  */
  ask(questions: Question[], signal: AbortSignal, o?: { optional?: boolean; elicited?: boolean; consent?: { what: "web search" | "web fetch"; answers: Record<string, string> } }): Promise<Record<string, string> | null>;
  /** Shows a plan to approve; resolves with your decision, and the plan as you edited it when you did. */
  propose(title: string, plan: string, signal: AbortSignal): Promise<{ approve: boolean; note?: string; plan?: string }>;
  /** Token use. `total` means the numbers are the session's running totals, not this turn's. */
  usage(u: Partial<Usage>, total?: boolean): void;
  /** The provider's own session id, kept for resume. */
  session(id: string): void;
  /**
    A line on the timeline. A later notice with the same `key` replaces it (a retry's count, a compaction that finished).
    `once`: it describes a setting (a thinking level the model hasn't), so it's said once a session, not every turn.
  */
  notice(text: string, key?: string, o?: { stop?: boolean; once?: boolean; /** The notice tells a compaction (contracts CompactNote). */ compact?: CompactNote }): void;
  /** The thinking level the tool really runs the model at, when it isn't the one set; undefined when it is (Thread.effortNow). */
  effortNow?(level: string | undefined): void;
  /** The tool takes a message mid-turn (ProviderSession.steer), said as its turn starts by one that only knows once it is up. */
  steersNow?(): void;
  /** `why`: the provider refused the request, or is overloaded or down (ErrorWhy), so another tool may get round it. `status`: what its API answered with, where the tool says. */
  error(message: string, o?: { why?: ErrorWhy; status?: number }): void;
  /** The turn ends on a step the tool itself blocked, with nobody asked, and nothing it did after got past it: said in words, and the session asks for the person (Thread.blocked). */
  blocked?(words: string): void;
  /** The tool's plan ran out of usage; `until` is when its window reopens, if it said. */
  limited(message: string, until?: number): void;
  /** One of the plan's windows, as the tool reported it mid-turn (Claude Code's rate limit events). */
  window?(w: LimitWindow): void;
  /** The tool is at work where nothing shows (a subagent's step, a retry): the watchdog starts counting again. */
  heard?(): void;
  /** Its request failed and it asks again by itself, for as long as it takes: for work that is only worth doing in time (Runtime.compact, `before`). */
  retries?(): void;
  /**
    A message the tool suggests you send next (Thread.suggestion), shown in the empty message box once the turn ends. The
    latest wins; an empty text takes it back.
  */
  suggest?(text: string): void;
};

/**
  A turn the tool started by itself, with no message from you: work it left running in the
  background finished, and it answers about it.
  The runtime runs it as a turn of its own on the timeline.
*/
export type WakeTurn = {
  /** What woke it, in a few words ("a background task finished"). */
  why?: string;
  /**
    It answers a message of yours, sent into its last turn just as that ended: the turn carries your words (Runtime.personSpoke), and
    nothing says why it runs.
  */
  answers?: boolean;
  /** False once a turn of yours took its messages in, so there's nothing left to run. */
  pending(): boolean;
  /** Writes the tool's own turn into `sink`; resolves when it ends. Stopping `signal` stops it. */
  run(sink: TurnSink, signal: AbortSignal): Promise<void>;
  /** Stops it without showing it: you pressed Stop before it began. */
  cancel(): void;
};

/**
  The session the tool was to resume is gone (Claude Code can't find its transcript, Codex its
  thread, an ACP agent its session). The tool has opened a new one that knows nothing, and the
  runtime sends the turn again with the conversation so far.
*/
export class ResumeFailed extends Error {}
/** The tool's own process ended under a turn: how it ended and the last of what it wrote to stderr, for Thread.problem. */
export class RunnerExited extends Error {
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly stderr: string;
  constructor(message: string, o: { exitCode?: number | null; signal?: string | null; stderr?: string } = {}) {
    super(message);
    this.exitCode = o.exitCode ?? null;
    this.signal = o.signal ?? null;
    this.stderr = o.stderr ?? "";
  }
}

/** The variable an API endpoint's key is in, for the tool that runs its models (endpoint.ts): its settings name this, never the key. */
export const KEY_VAR = "LINER_ENDPOINT_KEY";

export type OpenOptions = {
  /** The tool as the picker knows it, when it isn't the tool itself ("opencode.api-deepseek": an endpoint through OpenCode): its agents' models are named under it. */
  provider?: string;
  /** The engine's data folder, as it was given (Store.home): where a driver keeps files of its own for the session. Claude Code's needs it (wall.ts) and never makes one up. */
  home?: string;
  cwd: string;
  model: string;
  effort: Effort;
  /**
    The tool's own faster way of running `model`, by the id its listing gave it (contracts' FastInfo): you turned Fast on in this
    session. Unset is off, and only the lead's session of a thread is ever given one: a driver whose tool keeps a way it was once
    given, or has one set in its own settings, takes it off then (codex-server.ts).
  */
  fast?: string;
  /** Where its tool is to compact a long conversation by itself, in tokens (Settings.compactAt), for a tool that can be told (contracts CompactTool). Unset: the tool's own, and the person's own settings for it. */
  compactAt?: number;
  /** How much its model holds, where that is known before it opens (contracts ModelHolds). */
  holds?: ModelHolds;
  access: Access;
  soul: string;
  /** `resume` was last told other words than `soul`, or nobody knows which: a tool that keeps a conversation's first instructions (Codex) has to be told. */
  retold?: true;
  /** Such a tool has `soul` now: as its conversation began, or told since. */
  onTold?: () => void;
  /** The provider session to continue, when this thread already has one. */
  resume?: string;
  /** Continue from `resume` in a new session of its own, leaving the original as it was. */
  fork?: boolean;
  /** Turn on the destructive-command guard even in Full access. */
  guard: boolean;
  /** A one-off read (a review, a commit message): the tool keeps no transcript of it. */
  ephemeral?: boolean;
  /**
    Just a model, for an app (access.ai): no tools of any kind, none of your settings, hooks or
    servers, and `soul` as its whole system prompt. Only a tool that can promise that takes it
    (Claude Code); the runtime asks no other (plainWay).
  */
  plain?: boolean;
  /**
    Sealed (Liner Security's Specialist scan): Liner Code's own tools (`mcp`) stay, and nothing of the person's loads: no
    skills, plugins, hooks, settings files, CLAUDE.md, MCP servers of their own, subagents or add-on connections. Claude Code
    honours it (claude.ts); the Demo has nothing to load. Other tools can't promise it, so a Specialist scan is never offered
    on them (contracts security.ts, sealable) and they ignore the flag.
  */
  sealed?: boolean;
  /**
    A Liner Security scan (or a side chat of one): it reads the project and nothing else, so the tool's own tools that reach
    out (web fetch and search) or spawn (agents, workflows, schedules, worktrees) are taken off where the tool lets them be.
  */
  scan?: boolean;
  /** A side chat beside a session: read only, and it answers rather than plans. */
  side?: boolean;
  /**
    A bot's own chat (Thread.bot): it only talks, at Read only, with Liner Code's bot tools. No edits, plan mode, shell, agents of
    its own, schedules or worktrees, and it asks through bot_ask rather than its tool's own question (Claude Code, Codex).
  */
  chat?: boolean;
  /**
    With `chat` and `ephemeral`: only a model, for a stranger's words (Runtime.apart), on a tool that can't be `plain`. None of Liner
    Code's tools, and nothing of the person's reaches it: no MCP servers, plugins, skills, memory or instructions of theirs, nor who
    the person is. Codex tells it nothing of the computer either; OpenCode still names the folder it runs in and its temporary one,
    the platform and the date, so the folder is an empty one named for nobody. A driver that can't hold to that refuses it (Codex, OpenCode).
  */
  bare?: boolean;
  /** With `chat`: a group chat the bot leads (Thread.room), whose work starts from a plan the person starts, not from bot_work. */
  room?: boolean;
  /** With `chat`: a bot's seat in a group it doesn't lead (Thread.seat), which only answers in words. */
  seat?: boolean;
  /** A session of a bot's work (Thread.work, a group's helper's too): an ordinary session, with none of the tool's own schedules, wakes, memory or reminders, as Liner Code keeps those for a bot. */
  botWork?: boolean;
  /** With `botWork`: the bot it is for, while Liner Code still has it: a tool that keeps a folder for a bot's work keeps it with the bot (agy-chat.ts). */
  botId?: string;
  /** Told of each step the tool asks leave for, before it is answered: only the look at an Antigravity CLI program sets it (agy-check.ts). */
  onAsk?: (step: { name?: string }) => void;
  /**
    Waits until this command may run beside the others' builds, after it was allowed, and gives what says that it has ended. Set for a team's
    worker whose tool asks about every command (contracts swarm-room.ts, takesTurns). An abort ends the wait.
  */
  turnFor?: (command: string, signal: AbortSignal) => Promise<() => void>;
  /** Off where the person wants no second look (Settings.cliSecondLook): Liner Code Cli then ends without going over what a fast model changed. */
  secondLook?: false;
  /** A pair's sidekick: it works the lead's briefs, and sends no agents of its own. */
  sidekick?: boolean;
  /** Liner-native Swarm / Teamwork session or worker: suppresses the provider's own subagent tools so all delegation flows through Liner's Teamwork tree. */
  swarm?: boolean;
  /** `cwd` is a design on its own (a project of kind "design", design.new's folder): the Demo draws there as in its sample project. */
  designOnItsOwn?: boolean;
  /** Folders that exist outside `cwd` the tool may read as its own: where your attachments are saved. */
  dirs?: string[];
  /** Claude Code subagents this agent brings (Explorer, Test runner, Opus for hard parts). */
  subagents?: Record<string, { description: string; prompt: string; tools?: string[]; model?: string }>;
  /** Auto can't run here (Claude Code pointed at another maker's API, whose safety check runs only with Anthropic): it runs as Edits on its own, with Liner Code letting routine commands through. */
  noAuto?: boolean;
  /**
    The service takes only words, pictures and the tool's own calls: a PDF in the conversation is refused, and so is every message after it,
    and it has no web search. Claude Code then reads no PDF and isn't offered its web search.
  */
  bareApi?: boolean;
  /** PATH and friends, from the shell that launched the app. */
  env: NodeJS.ProcessEnv;
  /**
    The person's secrets this session may have (vault.ts varsFor), by variable: for the environment of the commands its tool runs,
    never for a command line, a prompt or a log. Kept apart from `env`, so a driver that shares one process between sessions gives
    each its own. A driver that ignores it hands none on.
  */
  secrets?: Record<string, string>;
  /**
    Known values out of a text (vault-hide.ts). The store cleans whatever it is handed; a driver that cuts a text short asks this
    first, as a value cut in two is one the store can't know.
  */
  hide?: (text: string) => string;
  /** Liner Code's own tools for this session (its Browser, the Simulator, pages), as an MCP server on stdio. */
  /** `key`: the session's key itself, for a caller inside the engine (the Demo). The tool's MCP server reads it from the file `env` names; it is never put in an environment or on a command line. */
  mcp?: { command: string; args: string[]; env: Record<string, string>; key?: string };
  /**
    The name `mcp` is handed over under where it isn't `liner` (Antigravity: liner_<tag>, the tag made for the session and kept for
    its life, so a resumed conversation's tool names still hold): a server of the person's own can't take its place by that name.
  */
  mcpName?: string;
  /** The connections you added (add-ons), beside `liner`, their keys filled in: never written to disk or a command line. */
  connections?: Connection[];
  /** Settings for the tool itself, the way Codex takes them with -c ("model_provider"): an API endpoint's, for one. */
  config?: Record<string, unknown>;
  /** The tool started a turn by itself; the runtime puts it on the timeline. */
  wake?: (w: WakeTurn) => void;
  /** Hermes ACP's last cumulative session counters, seeded on loadSession so the first resumed turn counts only its delta. */
  hermesCounted?: { input: number; output: number; reads: number };
  /** Saves updated Hermes cumulative session counters on the thread record. */
  onHermesCounted?: (c: { input: number; output: number; reads: number }) => void;
  /** The session's context as the tool says it with no turn open (an ACP agent's usage_update after its prompt answered): the thread's meter only, no turn's state. */
  onUsage?: (u: Pick<Usage, "contextTokens" | "contextWindow" | "compactAt" | "modelWindow">) => void;
  /**
    A suggested next message said with no turn open (it arrives after the turn's answer): as TurnSink.suggest. Dropped while a
    later turn runs, since it answered the turn before.
  */
  onSuggest?: (text: string) => void;
  /** What runs in the background besides agents, by name, each time that changes (Thread.leftWork). */
  onLeftWork?: (names: string[]) => void;
  /** A line for the timeline said with no turn open (Claude Code held back a message from another session): it opens none. */
  onNotice?: (text: string) => void;
};

/** What the runtime says of a turn's text beyond the text itself (ProviderSession.turn). */
export type TurnText = {
  /** The person's own words in it, when it sends a message of theirs: only these are kept when a Stop leaves the tool without them (unsent.ts). */
  own?: string;
};

/** One live connection to an agent for one thread. Turns run one at a time. */
export interface ProviderSession {
  /**
    Runs one turn; resolves when the agent stops. `files` are your attachments, saved on disk and
    named in the text: images and PDFs also go to the model as they are where the tool takes them.
  */
  turn(text: string, sink: TurnSink, signal: AbortSignal, files?: string[], said?: TurnText): Promise<void>;
  /** A message for the running turn, read at the agent's next step. False (or a promise of it) if it couldn't take it. */
  steer?(text: string, files?: string[]): boolean | Promise<boolean>;
  /**
    Stops one agent it sent off (`taskId`: its AgentRun's), in the background or not, the turn and the
    other agents going on without it, and the model that sent it told. False if it couldn't.
  */
  stopAgent?(taskId: string): boolean | Promise<boolean>;
  /** The whole conversation of one agent it sent off, from `from` on (thread.agentChat). Undefined for one that isn't this session's, or when it can't say. */
  agentChat?(taskId: string, from: number): Promise<AgentChat | undefined>;
  /** A word for one agent it sent off, read at that agent's next step. False if it couldn't take it. */
  steerAgent?(taskId: string, text: string): boolean | Promise<boolean>;
  /** Settings changed between turns. Return false to be reopened instead. */
  update?(o: Pick<OpenOptions, "model" | "effort" | "access" | "fast" | "compactAt" | "holds">): Promise<boolean>;
  /** Where it is to compact by itself changed (OpenOptions.compactAt), a turn perhaps under way: taken at once by a tool that can. The next turn's update() says it again either way, for one without this. */
  compactsAt?(at: number | undefined): Promise<boolean>;
  /** Whether another place to compact, which its last turn was told, still waits: to take it, the session would end what it left running in the background. */
  compactWaits?(): boolean;
  /** You switched Fast off: the tool is told now, not at the next turn, so nothing it does before that is at it. The turn's own update() stands either way. */
  fastOff?(): Promise<void>;
  /** Something update() took and couldn't apply yet: the runtime calls it again next turn, rather than counting it as done. */
  owes?(): boolean;
  /**
    The access level changed, a turn perhaps under way: every answer it gives from now on is at the new level, and the tool's
    own mode follows, waited on. False (or why, in words) where the turn under way can't be held to the new level (the tool runs
    it with what it was given as it started): the runtime then stops that turn, and the next starts at the new level. A session without this
    is held to a lower level by being stopped, and takes a higher one from its next turn.
  */
  setAccess?(access: Access): Promise<boolean | string>;
  /**
    Whether what it was started with no longer holds though none of its settings changed: the runtime closes it before the next turn, which
    opens it again, resuming. "endpoint": its API endpoint's key or address is another one now (or gone); else the project's own files changed.
  */
  outdated?(): boolean | "endpoint";
  /**
    The connections changed: take them in now, even mid-turn, where the tool can. A session without
    this (or that answers false) is reopened for its next turn, resuming where it was.
  */
  connect?(connections: Connection[]): Promise<boolean>;
  /** The person's secrets it may have now (OpenOptions.secrets, all of them): true where its next command has them, with nothing started again. */
  secrets?(vars: Record<string, string>): Promise<boolean>;
  /** What fills the context now, by the tool's own count; null when it can't say. */
  context?(): Promise<ContextUse | null>;
  /**
    Starts now what the first turn would start first, before there's a message (Runtime.warm, and beside a turn's snapshot): only
    what leaves nothing behind when no message follows, so no conversation opened in the tool's own history, no tokens, no sign-in.
    A tool without it isn't opened ahead. One that fails here leaves the session as it was: turn() does the same work again and
    says what's wrong in its own words.
  */
  warm?(): Promise<void>;
  /**
    Whether closing it now, between turns, would end nothing of its own and lose nothing: no turn of it under way, nothing it
    started still running that would die with its process (a command or an agent in the background, a schedule, a wake), and a
    conversation of its own it resumes where it was. Asked by the runtime before it closes a session that sat idle (Runtime,
    idleCheck). Unset, or
    false where it can't tell: never closed for idleness.
  */
  settled?(): boolean | Promise<boolean>;
  /**
    Whether something it started runs in the background now, which its close would end: asked before a session goes on on another
    computer (Runtime.cutBetween), where that couldn't follow. Unset counts as yes.
  */
  leftRunning?(): Promise<string[]>;
  /** Whether this session handles `/compact` natively rather than treating it as a plain chat message; a promise where it must ask its tool first (acp.ts). */
  canCompact?(signal?: AbortSignal): boolean | Promise<boolean>;
  /** Ends the tool's process and what it started, whatever is in flight; a promise where ending all of it takes a moment (acp.ts). */
  close(): void | Promise<void>;
}

export interface Provider {
  id: ProviderInfo["id"];
  detect(env: NodeJS.ProcessEnv): Promise<ProviderInfo>;
  /** The tool's slash commands and skills in this folder. */
  commands?(env: NodeJS.ProcessEnv, cwd: string): Promise<{ commands: CommandInfo[]; skills: SkillInfo[] }>;
  /** The same as a session's agentChat, where no session of it is open any more: read by a process of the tool that is started for it, in `dir`, and ends. */
  agentChat?(env: NodeJS.ProcessEnv, dir: string, taskId: string, from: number): Promise<AgentChat | undefined>;
  /** Why the tool's own Auto is off in this folder (Claude Code's settings turning auto mode off), for the permission picker; undefined when nothing says so. */
  autoOff?(env: NodeJS.ProcessEnv, cwd: string): Promise<string | undefined>;
  /** The signed-in plan's usage windows, when the tool can say. `readGoKey`: the person agreed to Liner Code reading the tool's saved OpenCode Go key (Settings.readGoKey). */
  limits?(env: NodeJS.ProcessEnv, scratch: string, o?: { readGoKey?: boolean }): Promise<Omit<ToolLimits, "provider" | "label" | "at"> | null>;
  /** Asks the tool which models it runs, in a scratch folder. Slower than detect; the engine caches it. `signal`: give up, and end what was started for it. */
  models?(env: NodeJS.ProcessEnv, scratch: string, signal?: AbortSignal): Promise<ModelInfo[]>;
  /** What the tool's catalogue says of the effort levels at these services (endpoint-levels.ts serviceOf), asked in a scratch folder with no key; null when it can't say. `wanted`: the models it is asked for, which a newer catalogue is waited for a moment. Only OpenCode has one. */
  catalogue?(env: NodeJS.ProcessEnv, scratch: string, services: string[], wanted?: Promise<readonly string[]>, signal?: AbortSignal): Promise<Catalogued[] | null>;
  /**
    How long, in milliseconds, the tool waits on one call to Liner Code's tools before it gives up on it, when that's less
    than LINER_WAIT_SEC and Liner Code can't raise it (Hermes reads its limits from your own config). A sidekick's brief is
    cut to fit it. Unset or null: it waits as long as Liner Code asks.
  */
  toolWait?(env: NodeJS.ProcessEnv): number | null;
  /** Whether its sign-in may have changed since it was last looked at (detect), so what Fast costs on it may have too: asked before a turn that would run in Fast, which looks again first. */
  signInMoved?(env: NodeJS.ProcessEnv): boolean;
  /**
    Whether a session of this tool opens ahead of a message (ProviderSession.warm does the work), asked before anything is opened:
    a tool that can't isn't opened, or closed, for nothing (Runtime.warm). Unset: it can't.
  */
  warms?(env: NodeJS.ProcessEnv): boolean;
  open(o: OpenOptions): ProviderSession;
  /** What really runs such a session, by its id, where that isn't this tool's own (endpoint.ts): an API endpoint's id is one of OpenCode's, and its models run on Liner Code Cli where that is installed. Unset: the tool itself. */
  under?(o: Pick<OpenOptions, "resume" | "scan" | "connections">): ProviderInfo["id"];
  /** What an API endpoint's models run through in this tool's place, where that is another copy of it with folders of its own (server-models.ts). */
  endpoints?: Provider;
}

/**
  How long a tool is told to wait on one call to Liner Code's tools, in seconds: a card waits for you, and a sidekick's
  brief runs up to 10 minutes. Left to themselves Codex gives up after 5 minutes, OpenCode after one, and a low
  MCP_TOOL_TIMEOUT of yours would cut Claude Code short.
*/
export const LINER_WAIT_SEC = 1800;
