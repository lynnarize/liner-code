/*
  Claude Code, through the Claude Agent SDK. One query() stays open per thread with a streaming
  prompt, so follow-ups land in the same session and resume works after a restart. Approvals
  come through canUseTool; partial messages give the text and thinking as they are written.

  Access maps onto Claude Code's permission modes:
  - read:  plan (looks, changes nothing; ends with a plan to approve)
  - ask:   default (asks before edits and commands)
  - edits: acceptEdits (edits on its own, asks before commands)
  - auto:  auto (Claude Code's classifier approves routine steps and asks about the rest)
  - full:  acceptEdits, and every other call is allowed, except destructive commands while the
           guard is on and what your own Claude settings said to ask about, which still come back to you.
  AskUserQuestion and ExitPlanMode are caught in canUseTool and shown as cards: a plan from plan
  mode waits in its turn for your answer.

  A side chat doesn't run in plan mode, which makes every turn end in a plan or a question, even
  "hello": it runs in the default mode with the editing tools taken away, and answers directly.
*/
import type { HookInput, HookJSONOutput, Settings, ElicitationRequest, ModelInfo as SdkModel, ElicitationResult, McpServerConfig, Options, PermissionMode, Query, SDKControlGetContextUsageResponse, SDKMessage, SDKPermissionRuleEntry, SDKResultMessage, SDKUserMessage, SessionStore, SpawnedProcess, SpawnOptions } from "@anthropic-ai/claude-agent-sdk";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { stripVTControlCharacters } from "node:util";
import type { Access, ContextPart, ContextSource, ContextUse, ErrorWhy, LimitWindow, ModelInfo, PlanEntry, ProviderInfo, Question, ToolKind } from "../../../contracts/src/index.ts";
import { attachedName, base64Size, imagePart, imageType, isPdf, pdfPages, readUpTo } from "./attachments.ts";
import { below, endAll, holders, markedPids, markFile, marking, outside, processes, run, RUN_ENV, sdkPath, spawn, tailLines, versionOf, which, type Mark, type Proc, stillGit } from "../exec.ts";
import { outOfCredit } from "../problems.ts";
import { VERSION } from "../version.ts";
import { linerTitle } from "../agent-tools.ts";
import { writes } from "../liner-tools.ts";
import { commandRisk, isDestructive, ruleFor, shellWords } from "../risk.ts";
import { onlyReads } from "../reads.ts";
import { inFolder, keyPlace, leaves, secretFile } from "./acp.ts";
import { reachesKeys } from "./key-reach.ts";
import { makeWall, NO_WALL, OTHER_SHELL, ownSandbox, usesShell, wallKind, type Wall } from "../wall.ts";
import { subagentName } from "../review.ts";
import { installOf, notInstalled } from "./install.ts";
import { effortOf, skillsIn, ULTRACODE, ULTRATHINK } from "./models.ts";
import { compareVersions, versionOf as nameVersion } from "../../../contracts/src/lineup.ts";
import { LINER_WAIT_SEC, ResumeFailed, saysOf, scrub, type OpenOptions, type Provider, type ProviderSession, type ToolUpdate, type TurnSink, type TurnText } from "./types.ts";
import { besides, moreUnsent, withUnsent } from "./unsent.ts";
import type { Connection } from "../addons.ts";
import { closerOf, heldIn, heldWords, leftOut, onlyGit, projectWords, saidNotNow, sayNotNow, standsNow, trust, type ProjectHolds } from "./claude-trust.ts";
import { watchTrust } from "./trust-watch.ts";
import { broughtBy, TRUST_FOLDER } from "./project-files.ts";
import { lately, listed, Seen, type Started } from "./strays.ts";
import { chatOnly } from "../bot-words.ts";

/** The SDK itself, read as it is first asked for something: reading it is a good part of the engine's start, which the window waits for. */
type Sdk = typeof import("@anthropic-ai/claude-agent-sdk");
let read: Sdk | undefined;
const theSdk = () => (read ??= createRequire(import.meta.url)("@anthropic-ai/claude-agent-sdk") as Sdk);

/** The SDK's query() and transcript reader, held here so tests can stand in a Claude Code of their own. */
export const sdk: Pick<Sdk, "query" | "getSessionMessages"> = { query: (o) => theSdk().query(o), getSessionMessages: (id, o) => theSdk().getSessionMessages(id, o) };

/**
  How long, in milliseconds: a resumed Claude Code has to say it's up, the connections have to be
  handed over before a turn goes without them, a stopped turn has to say it ended, and Claude Code
  has to list your ask rules while a step waits on them. A steer waits `steer` after a command or
  agent began before moving it to the background (Claude Code takes about three seconds to register
  it as a task it can move), and asks again every `steerEvery` for `steerFor` while it can't yet. `land`: how long a turn kept open for an
  agent's ask alone waits, once that is answered, for the step it was about (counted).
*/
export const waits = { open: 90_000, link: 30_000, stop: 4_000, land: 3_000, rules: 3_000, settle: 10_000, steer: 3_000, hooks: 1_500, steerEvery: 1_000, steerFor: 15_000 };

/** The calls Claude Code can move to the background (its Ctrl+B): a command and a subagent. */
const MOVABLE = new Set(["Bash", "PowerShell", "Agent", "Task"]);

/**
  Only until Claude Code answers: the engine asks it for its real list as it starts. No effort levels: those are Claude Code's
  to say per model, and a guess here would show levels a model may not take.
*/
const FALLBACK: ModelInfo[] = [
  { id: "claude-opus-5-5", label: "Opus 5.5", description: "Best for everyday, complex tasks", isDefault: true },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", description: "Efficient for routine tasks" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5", description: "Fastest for quick answers" },
];

/**
  The price Claude Code puts at the end of a model's description ("$4/$20 per Mtok", "$0.10/$0.50 per Mtok ($0.50/$2.50 for
  prompts over 100k)"): input and output per million tokens, and what it says in brackets as a note. Null when the part isn't one.
*/
function priceOf(part: string): ModelInfo["price"] | null {
  const m = /^(\S+)\/(\S+) per Mtok(?:\s*\((.+)\))?$/.exec(part.trim());
  return m ? { input: m[1], output: m[2], ...(m[3] ? { note: m[3] } : {}) } : null;
}

/**
  A Claude Code model as the picker names it. Claude Code's displayName is the family alone ("Opus") and the version sits at the
  front of its description ("Opus 5.5 · Best for everyday, complex tasks · $4/$20 per Mtok"), where every other tool's rows say
  it in the name. So that first part is the name when it is the display name with a version added, and it leaves the
  description so the row doesn't say it twice; else the version comes from the id ("claude-opus-5-5" is 5.5, a date at the end
  isn't one); else the name stays as the tool gives it. A name that already has a version is left alone. The price at the
  description's end goes to `price` (priceOf), so the description is what the model is for. Pure, and running it twice changes
  nothing (a price taken off before is kept), so a list saved before it (models.json, tools.json) is named the same way when it is read.
*/
export function claudeModelName(m: { id: string; label: string; description: string; price?: ModelInfo["price"] }): { label: string; description: string; price?: ModelInfo["price"] } {
  const named = versionedName(m);
  const parts = named.description.split(" · ");
  const price = parts.length ? priceOf(parts[parts.length - 1]) : null;
  if (price) return { label: named.label, description: parts.slice(0, -1).join(" · "), price };
  return m.price ? { ...named, price: m.price } : named;
}

function versionedName(m: { id: string; label: string; description: string }): { label: string; description: string } {
  const label = m.label.trim();
  const parts = m.description.split(" · ");
  if (nameVersion(label)) return parts.length > 1 && parts[0] === label ? { label, description: parts.slice(1).join(" · ") } : { label, description: m.description };
  if (label && parts[0].startsWith(`${label} `) && /^\S*\d/.test(parts[0].slice(label.length + 1))) return { label: parts[0], description: parts.slice(1).join(" · ") };
  const words = m.id.replace(/\[[^\]]*\]$/, "").split("-");
  if (words[0] !== "claude") return { label: m.label, description: m.description };
  // A release date at the end ("-20251101") says when, not which version.
  if (words.length > 2 && /^\d{8}$/.test(words[words.length - 1])) words.pop();
  const nums: string[] = [];
  while (words.length > 2 && /^\d{1,2}$/.test(words[words.length - 1])) nums.unshift(words.pop()!);
  if (!nums.length || !label) return { label: m.label, description: m.description };
  const version = nums.join(".");
  // The version goes after the family's word, so "Opus (1M context)" reads "Opus 5.5 (1M context)".
  const first = label.split(" ");
  const named = first[0].toLowerCase() === words.slice(1).join("-").toLowerCase() ? [first[0], version, ...first.slice(1)].join(" ") : `${label} ${version}`;
  return { label: named, description: m.description };
}

/**
  Older Claude models Claude Code still runs when asked for by id, though its own list names only the current ones: the
  picker offers them under "Older versions". Ids as Anthropic names them; one Claude Code lists itself is never added twice.
*/
const OLDER: { id: string; label: string }[] = [
  { id: "claude-fable-5-1", label: "Fable 5.1" },
  { id: "claude-fable-5", label: "Fable 5" },
  { id: "claude-opus-5-5", label: "Opus 5.5" },
  { id: "claude-opus-5", label: "Opus 5" },
  { id: "claude-opus-4-8", label: "Opus 4.8" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
  { id: "claude-sonnet-5", label: "Sonnet 5" },
  { id: "claude-sonnet-4-6", label: "Sonnet 4.6" },
  { id: "claude-haiku-4-5", label: "Haiku 4.5" },
];

/** What an older model Liner Code adds says of itself: Claude Code said nothing about it. */
const OLDER_WORDS = "An older version";

/**
  Claude Code's list with the older models after it, marked legacy so they sit with the older versions. One Claude Code
  described itself (listModels asks it about them) keeps what it said; one it didn't has no effort levels and no price, since
  only Claude Code can say those per model (another model's would be a guess: levels differ). An older model added by a list
  saved before this (with its family's levels copied onto it) is added again as it is now. A model Claude Code lists by id alone
  ("Fable 5.2") was marked legacy too, though nothing newer of its family exists: that mark goes, so it reads as current.
*/
export function claudeWithOlder<T extends ModelInfo>(list: T[]): T[] {
  if (!list.length) return list;
  const ours = (m: ModelInfo) => m.description === OLDER_WORDS && OLDER.some((o) => o.id === m.id);
  const named = list.filter((m) => !ours(m)).map((m) => ({ ...m, ...claudeModelName(m) }));
  const have = new Set(named.map((m) => m.id));
  const added = OLDER.filter((o) => !have.has(o.id)).map((o) => ({ id: o.id, label: o.label, description: OLDER_WORDS, legacy: true }) as T);
  const all = [...named, ...added];
  const newer = (m: ModelInfo) => {
    const v = nameVersion(m.label);
    return Boolean(v && all.some((x) => { const w = nameVersion(x.label); return w && w.family === v.family && compareVersions(w.version, v.version) > 0; }));
  };
  return all.map((m) => (m.legacy && !OLDER.some((o) => o.id === m.id) && !newer(m) ? { ...m, legacy: undefined } : m));
}

/** A list of Claude Code's models as the picker shows it: each named (claudeModelName), the older ones added (claudeWithOlder). */
export const claudeModelsNamed = <T extends ModelInfo>(list: T[]): T[] => claudeWithOlder(list);

/**
  A tool's model list as saved in models.json, named as it would be named now: one Claude Code gave before claudeModelName
  says "Opus" (and its price in the description) until Claude Code is asked again (half a day, or its next update), so Claude
  Code's own and its other accounts' ("claude.work") are named again as they are read. Any other tool's list is as it was saved.
*/
export const savedModelsNamed = (tool: string, list: ModelInfo[]): ModelInfo[] => (tool === "claude" || tool.startsWith("claude.") ? claudeModelsNamed(list) : list);

const LEVELS = new Set(["low", "medium", "high", "xhigh", "max"]);
/** What the SDK takes for one of our effort names: ultracode is extra high plus workflows; ultrathink is a word in the prompt. */
const sdkEffort = (e: string) => (e === "ultracode" ? "xhigh" : LEVELS.has(e) ? (e as "low") : undefined);

/** Liner Code's own server and the connections you added, as Claude Code takes MCP servers. */
export function claudeMcp(o: Pick<OpenOptions, "mcp" | "chat" | "secrets">, connections: Connection[] = []): Record<string, McpServerConfig> {
  const out: Record<string, McpServerConfig> = {};
  // Claude Code gives every server it starts its own whole environment, the person's secrets for the session's commands with it. Those
  // Liner Code hands over have them set empty instead (seen on 2.1.354). A server of the person's own, from their settings or the
  // project's .mcp.json, still gets them: it is Claude Code's to start (SECURITY_MODEL.md).
  const without = Object.fromEntries(Object.keys(o.secrets ?? {}).map((n) => [n, ""]));
  // Its own wait, in ms: Claude Code waits on a call for good unless MCP_TOOL_TIMEOUT says otherwise, and a low one in your
  // shell would cut a sidekick's brief short. Progress notifications don't extend it.
  // In a bot's chat its few tools are in the first prompt, never behind Claude Code's tool search: they are all it works with, and
  // a model that has to look for bot_work first may say it can't start work (seen on the real tool, 2.1.351).
  if (o.mcp) out.liner = { type: "stdio", command: o.mcp.command, args: o.mcp.args, env: { ...without, ...o.mcp.env }, timeout: LINER_WAIT_SEC * 1000, ...(o.chat ? { alwaysLoad: true } : {}) };
  // `liner` is ours, and its tools go without a card: a connection of that name is any other server.
  for (const c of connections) out[c.name === "liner" ? "liner-addon" : c.name] = c.http ? { type: "http", url: c.http.url, headers: c.http.headers } : { type: "stdio", command: c.stdio!.command, args: c.stdio!.args, env: { ...without, ...c.stdio!.env } };
  return out;
}

/**
  Is this Liner Code's own server? Ours is handed over at run time, so it's "dynamic"; an older CLI
  says nothing. Any other source is a config file, a plugin or an agent's own, whatever it's called,
  and the SDK says to treat one it doesn't know as configured ("key trust decisions on source").
*/
const handedOver = (source?: string) => !source || source === "dynamic";

const limitName = (t?: string) => (t === "five_hour" ? "5-hour limit" : t === "seven_day" ? "weekly limit" : t === "seven_day_opus" ? "weekly Opus limit" : t === "seven_day_sonnet" ? "weekly Sonnet limit" : t === "overage" ? "extra usage" : "usage limit");

type RateInfo = { status?: string; rateLimitType?: unknown; resetsAt?: unknown; utilization?: unknown; overageStatus?: string; isUsingOverage?: boolean; overageInUse?: boolean };
/** The plan's windows by Claude Code's names for them. */
const WINDOWS: Record<string, string> = { five_hour: "5-hour window", seven_day: "Weekly", seven_day_opus: "Weekly, Opus", seven_day_sonnet: "Weekly, Sonnet", seven_day_oauth_apps: "Weekly, apps" };
const windowKind = (k: string) => (k === "five_hour" ? { kind: "session" as const, minutes: 300 } : { kind: "weekly" as const, minutes: 10080 });
/** A window a turn's rate limit event reports (its utilization from 0 to 1), for the composer's limit bars. */
function windowOf(info: RateInfo | undefined): LimitWindow | null {
  const k = info?.rateLimitType;
  if (typeof info?.utilization !== "number" || typeof k !== "string" || !WINDOWS[k] || k === "seven_day_oauth_apps") return null;
  const at = typeof info.resetsAt === "number" && info.resetsAt > 0 ? (info.resetsAt < 1e12 ? info.resetsAt * 1000 : info.resetsAt) : undefined;
  return { label: WINDOWS[k], usedPercent: Math.max(0, Math.min(100, info.utilization * 100)), resetsAt: at, ...windowKind(k) };
}
/**
  A rejected rate limit that ends the work: its words and when the window reopens. With extra usage
  on, a rejected window carries on through it, so that isn't the end.
*/
function blocked(info: RateInfo | undefined): { message: string; until?: number } | null {
  if (info?.status !== "rejected") return null;
  // A 429 that names no window and no reset is the servers holding requests back for a moment, "not your usage limit" in Claude
  // Code's own words (2.1.354), so no plan ran out (heldBack).
  if (typeof info.rateLimitType !== "string" && !(typeof info.resetsAt === "number" && info.resetsAt > 0)) return null;
  if (info.overageStatus === "allowed" || info.overageStatus === "allowed_warning" || info.isUsingOverage === true || info.overageInUse === true) return null;
  const at = typeof info.resetsAt === "number" && info.resetsAt > 0 ? (info.resetsAt < 1e12 ? info.resetsAt * 1000 : info.resetsAt) : undefined;
  return { message: `Your Claude plan's ${limitName(typeof info.rateLimitType === "string" ? info.rateLimitType : undefined)} is used up.`, until: at };
}

const CONTEXT_FULL = "Claude stopped: the conversation no longer fits the model's context window. Run /compact, or start a new session.";

/** What a result's terminal reason says went wrong; nothing for one that ended as it should. */
export function terminalError(reason: string | undefined, hint?: string): string | undefined {
  switch (reason) {
    case "api_error":
      return hint ?? "Claude gave up after repeated API errors.";
    case "malformed_tool_use_exhausted":
      return "Claude gave up after repeated malformed tool calls.";
    case "budget_exhausted":
      return "Claude stopped: the turn's token budget ran out.";
    case "structured_output_retry_exhausted":
      return "Claude couldn't produce the structured answer it was asked for.";
    case "tool_deferred_unavailable":
      return "Claude couldn't carry on a tool call it had put off: the tool isn't there any more.";
    case "turn_setup_failed":
      return "Claude couldn't start the turn.";
    // A blocking limit is a full context too; only a rate limit's own words make it one.
    case "blocking_limit":
      return hint ?? CONTEXT_FULL;
    case "rapid_refill_breaker":
      return "Claude stopped: the context filled up again too quickly after compacting.";
    case "prompt_too_long":
      return CONTEXT_FULL;
    case "image_error":
      return "Claude stopped: an image in the conversation couldn't be read.";
    case "model_error":
      return "Claude stopped: the model returned an error.";
    default:
      return undefined;
  }
}

/** Whether a turn failed on a 429 that Claude Code says isn't the plan's limit: the servers hold requests back for a moment. */
const heldBack = (m: SDKResultMessage) => m.subtype === "success" && m.api_error_status === 429 && /not your usage limit/i.test(m.result);

/**
  The words a result ends its turn with when it failed, or nothing when it went well.
  Claude Code can report an API failure as a
  "success" with is_error, an HTTP status or a terminal reason, so a failure never ends as a blank done.
*/
export function resultError(m: SDKResultMessage, hint?: string): string | undefined {
  // Stopped mid-step (by you, or by a steer that cut in): not a failure.
  if (m.terminal_reason === "aborted_streaming" || m.terminal_reason === "aborted_tools") return undefined;
  // Claude Code's own diagnostics aren't for you.
  const listed = m.subtype === "success" ? undefined : m.errors.find((e) => typeof e === "string" && !e.startsWith("[ede_diagnostic]"));
  const status = m.subtype === "success" ? m.api_error_status : undefined;
  const apiError = m.subtype === "success" && m.terminal_reason === "api_error" && m.result.trim().startsWith("API Error:") ? m.result.trim().slice(0, 500) : undefined;
  // Its own words end on a flag of its terminal ("Run --model…"), so the model is named and the rest said as the app does it.
  const model = status === 404 && m.subtype === "success" ? /selected model \(([^)]+)\)/.exec(m.result)?.[1] : undefined;
  const structured = model ? `Claude Code can't use the model ${model}: it may not exist, or your account may not have it. Pick another model for this session.` : heldBack(m) ? "Claude's servers are holding requests back for a moment. It isn't your plan's limit: send your message again in a little while." : status === 529 ? "Claude's API is overloaded (529). Try again shortly." : status === 429 ? "Claude's API rate limit was reached. Try again later." : terminalError(m.terminal_reason, hint ?? apiError);
  if (m.subtype !== "success") return listed ?? structured ?? (m.errors.join("\n") || "Claude Code stopped with an error.");
  if ((!m.is_error && !structured) || (!structured && uncheckedIn(m))) return undefined;
  return structured ?? hint ?? (m.result || "Claude Code stopped with an error.");
}

/**
  What Claude Code says of steps its Auto couldn't check, which didn't run. It marks such a turn failed though its model went on and
  answered, so the answer showed a second time as the turn's error (2.1.357, seen): the turn ended, and this is a word beside it.
*/
export function uncheckedIn(m: SDKResultMessage): string | undefined {
  if (m.subtype !== "success" || m.terminal_reason !== "completed" || m.api_error_status) return undefined;
  const { errors } = m as { errors?: unknown };
  const said = Array.isArray(errors) ? errors.find((e): e is string => typeof e === "string" && e.includes("[auto_mode_unchecked]")) : undefined;
  return said?.replace("[auto_mode_unchecked]", "").trim();
}

/**
  Whether a turn that ended failed because the provider refused the request under its usage policy, or because it is
  overloaded or down, from fields Claude Code gives: the result's stop_reason "refusal" (the API's own), the
  model_refusal_no_fallback notice before it, an assistant error "overloaded", or an HTTP 529 (overloaded) or 503 (down)
  on the result. A 503 that is a gateway's rate limit (gatewayCooldown) is a limit, not this.
*/
export function whyOf(m: SDKResultMessage, told: { refused?: string; overloaded?: boolean } = {}): ErrorWhy | undefined {
  if (m.terminal_reason === "aborted_streaming" || m.terminal_reason === "aborted_tools") return undefined;
  if (m.stop_reason === "refusal" || told.refused !== undefined) return "refusal";
  const status = m.subtype === "success" ? m.api_error_status : undefined;
  const failed = m.subtype !== "success" || m.is_error || (status ?? 0) >= 400;
  if (!failed) return undefined;
  if (status === 529 || told.overloaded || heldBack(m)) return "overloaded";
  if (status === 503 && gatewayCooldown(m) === undefined) return "overloaded";
  return undefined;
}

/** When a gateway's 503 around a rate limit says it lifts, if this result is one. */
function gatewayCooldown(m: SDKResultMessage): number | undefined {
  if (m.subtype !== "success" || !m.is_error || m.terminal_reason !== "api_error" || m.api_error_status !== 503) return undefined;
  const c = /^API Error: 503 \[[^\]\r\n]+\] \[429\]: \{"type":"error","error":\{"type":"rate_limit_error",[^\r\n]*\} \(reset after (?:(\d+)h ?)?(?:(\d+)m ?)?(?:(\d+)s)?\)/.exec(m.result);
  const seconds = c ? Number(c[1] ?? 0) * 3600 + Number(c[2] ?? 0) * 60 + Number(c[3] ?? 0) : 0;
  return seconds > 0 ? Date.now() + seconds * 1000 : undefined;
}

/** Said when Claude Code's sign-in stopped working, naming an account's own config folder. */
export function signedOut(configDir?: string) {
  const dir = configDir?.trim();
  const tilde = dir && dir.startsWith(homedir()) ? `~${dir.slice(homedir().length)}` : dir;
  return `Claude Code couldn't sign in. Sign in to Claude Code again: run claude auth login${tilde ? ` with CLAUDE_CONFIG_DIR=${tilde}` : ""} in a terminal, then send your message again.`;
}

/** An API retry, in words ("Claude is overloaded, retrying (2 of 10)"). */
function retryText(error: string, attempt: number, max: number) {
  const why: Record<string, string> = { overloaded: "Claude is overloaded", rate_limit: "Claude hit a rate limit", server_error: "Claude's API had an error", authentication_failed: "Claude Code couldn't sign in", billing_error: "Claude's billing had a problem", unknown: "Claude's API didn't answer" };
  return `${why[error] ?? `Claude's API said ${error.replace(/_/g, " ")}`}, retrying (${attempt} of ${max})`;
}

const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** Claude Code's task list (the TaskCreate, TaskUpdate and TaskList tools), by task id. */
export type TaskList = Map<string, PlanEntry>;
const field = (v: unknown, key: string): unknown => (typeof v === "object" && v !== null ? (v as Record<string, unknown>)[key] : undefined);
const word = (v: unknown, key: string) => {
  const f = field(v, key);
  return typeof f === "string" && f.trim() ? f.trim() : undefined;
};
const taskStatus = (v: unknown): PlanEntry["status"] | undefined => (v === "pending" || v === "in_progress" || v === "completed" ? v : undefined);

/**
  The task list after one of its tools ran, or undefined when it didn't change. Claude 5's tools
  edit one list per session, across turns, as TodoWrite rewrote it whole.
  `result` is the tool's structured result, or its words from a subagent.
*/
export function applyTaskTool(tasks: TaskList, tool: string, input: unknown, result: unknown): TaskList | undefined {
  if (tool === "TaskList") {
    const listed = field(result, "tasks");
    if (!Array.isArray(listed)) return undefined;
    const next: TaskList = new Map();
    for (const t of listed) {
      const id = word(t, "id");
      const title = word(t, "subject");
      const status = taskStatus(field(t, "status"));
      const owner = word(t, "owner");
      if (id && title && status) next.set(id, { title, status, ...(owner ? { owner } : {}) });
    }
    return next.size || tasks.size ? next : undefined;
  }
  if (tool === "TaskCreate") {
    // A subagent's result is only words: "Task #3 created successfully: <subject>".
    const said = typeof result === "string" ? /^Task #(\S+) created successfully: (.+)$/s.exec(result) : null;
    const id = word(field(result, "task"), "id") ?? said?.[1];
    const title = word(field(result, "task"), "subject") ?? said?.[2]?.trim() ?? word(input, "subject");
    return id && title ? new Map(tasks).set(id, { title, status: "pending" }) : undefined;
  }
  if (tool !== "TaskUpdate" || field(result, "success") === false || (typeof result === "string" && !result.startsWith("Updated task #"))) return undefined;
  const id = word(input, "taskId") ?? word(result, "taskId");
  const task = id ? tasks.get(id) : undefined;
  if (!id || !task) return undefined;
  if (field(input, "status") === "deleted") {
    const next = new Map(tasks);
    next.delete(id);
    return next;
  }
  const title = word(input, "subject") ?? task.title;
  const status = taskStatus(field(input, "status")) ?? task.status;
  // Who took it on: an agent's name, the way Claude Code's teams hand tasks out.
  const owner = word(input, "owner") ?? task.owner;
  return title === task.title && status === task.status && owner === task.owner ? undefined : new Map(tasks).set(id, { title, status, ...(owner ? { owner } : {}) });
}

/** Claude Code's folder for this session's account: its own CLAUDE_CONFIG_DIR, or the usual one. */
function configDir(env: NodeJS.ProcessEnv, cwd: string) {
  const config = env.CLAUDE_CONFIG_DIR?.trim();
  return config ? resolve(cwd, config) : join(homedir(), ".claude");
}

/**
  Where the SDK reads a session's transcript from. By itself it goes by the engine's own
  CLAUDE_CONFIG_DIR, which isn't an extra account's, and would find nothing: handed this it still
  makes the conversation out of the lines, and only where they come from is ours. Changing
  process.env for it would reach every session running.
*/
function transcripts(env: NodeJS.ProcessEnv, cwd: string): SessionStore {
  return {
    append: async () => {},
    load: async ({ projectKey, sessionId }) => {
      const text = await readFile(join(configDir(env, cwd), "projects", projectKey, `${sessionId}.jsonl`), "utf8").catch(() => "");
      return text.split("\n").flatMap((line) => {
        try {
          return line.trim() ? [JSON.parse(line)] : [];
        } catch {
          // One half written: the rest still say.
          return [];
        }
      });
    },
  };
}

/**
  The task list Claude Code keeps on disk for a session, or undefined when there's none to read.
  It outlives a restart, which ours doesn't.
*/
export function storedTasks(env: NodeJS.ProcessEnv, cwd: string, session: string): TaskList | undefined {
  const dir = join(configDir(env, cwd), "tasks", (env.CLAUDE_CODE_TASK_LIST_ID?.trim() || session).replace(/[^a-zA-Z0-9_-]/g, "-"));
  try {
    const out: TaskList = new Map();
    for (const name of readdirSync(dir).filter((n) => /^\d+\.json$/.test(n)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
      try {
        const t: unknown = JSON.parse(readFileSync(join(dir, name), "utf8"));
        const id = word(t, "id");
        const title = word(t, "subject");
        const status = taskStatus(field(t, "status"));
        const owner = word(t, "owner");
        if (id && title && status && !field(field(t, "metadata"), "_internal")) out.set(id, { title, status, ...(owner ? { owner } : {}) });
      } catch {
        // One half written: the rest still say.
      }
    }
    return out;
  } catch {
    return undefined;
  }
}

/** Claude reads at most this much of images and documents in a conversation. */
const MAX_BYTES = 28 * 1024 * 1024;
const MAX_PAGES = 100;
type Content = Exclude<Extract<SDKUserMessage["message"], { role: "user" }>["content"], string>;

/**
  Your message with its images and PDFs as content blocks, so Claude sees them as they are.
  They count against what a
  conversation may hold: a file past it, an image over 5 MB, or a PDF whose pages can't be counted
  goes by its path alone, which the text names either way. An image goes by what its bytes are: the
  API refuses one that isn't what it's labelled, on this turn and on every turn after. `noPdf`: what is said
  after the text of the PDFs, all left out, where the service takes none (OpenOptions.bareApi).
*/
export function withFiles(text: string, files: string[], budget: { bytes: number; pages: number }, noPdf?: (pdfs: string[]) => string): string | Content {
  const blocks: Content = [];
  const pdfs = noPdf ? files.filter(isPdf) : [];
  if (pdfs.length) text = `${text}\n\n${noPdf!(pdfs)}`;
  for (const path of files) {
    const type = imageType(path);
    if (type) {
      const image = imagePart(path, 5 * 1024 * 1024);
      if (!image || budget.bytes + base64Size(image.bytes.length) > MAX_BYTES) continue;
      budget.bytes += base64Size(image.bytes.length);
      blocks.push({ type: "image", source: { type: "base64", media_type: image.mimeType as "image/png", data: image.bytes.toString("base64") } });
    } else if (isPdf(path) && !noPdf) {
      const bytes = readUpTo(path, 20 * 1024 * 1024);
      const pages = bytes ? pdfPages(bytes) : null;
      if (!bytes || !pages || budget.pages + pages > MAX_PAGES || budget.bytes + base64Size(bytes.length) > MAX_BYTES) continue;
      budget.bytes += base64Size(bytes.length);
      budget.pages += pages;
      blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: bytes.toString("base64") } });
    }
  }
  return blocks.length ? [...blocks, { type: "text", text }] : text;
}

/** What a transcript's messages already hold of images and PDFs, as the budget above counts them. */
function heldFiles(messages: { message: unknown }[]) {
  const held = { bytes: 0, pages: 0 };
  for (const { message } of messages) {
    const content = field(message, "content");
    for (const b of Array.isArray(content) ? (content as unknown[]) : []) {
      const data = field(field(b, "source"), "data");
      const type = field(b, "type");
      if (typeof data !== "string" || (type !== "image" && type !== "document")) continue;
      held.bytes += data.length + 128;
      if (type === "document") held.pages += pdfPages(Buffer.from(data, "base64")) ?? 0;
    }
  }
  return held;
}

/** Whether a transcript's messages hold a PDF, attached or read by a step: a service that takes none refuses every message sent after one. */
const holdsPdf = (messages: { message: unknown }[]) => messages.some(({ message }) => /"type":"document"/.test(JSON.stringify(message ?? null)));

/**
  An MCP server's form as questions, with how to read each answer back. The card offers choices and
  no box to type in, so a form with a required field of any other kind can't be shown: null.
*/
function formOf(schema: unknown, server: string): { key: string; question: Question; value: (label: string) => unknown }[] | null {
  const properties = field(schema, "properties");
  const list = field(schema, "required");
  const required = Array.isArray(list) ? (list as unknown[]) : [];
  const out: { key: string; question: Question; value: (label: string) => unknown }[] = [];
  for (const [key, p] of Object.entries(typeof properties === "object" && properties !== null ? properties : {})) {
    const said = field(p, "enum");
    const titled = field(p, "oneOf");
    const pairs: [string, unknown][] | null =
      field(p, "type") === "boolean"
        ? [["Yes", true], ["No", false]]
        : Array.isArray(said)
          ? said.map((v) => [String(v), v])
          : Array.isArray(titled)
            ? titled.map((v) => [word(v, "title") ?? String(field(v, "const")), field(v, "const")])
            : null;
    if (!pairs) {
      if (required.includes(key)) return null;
      continue;
    }
    const byLabel = new Map(pairs);
    out.push({ key, question: { question: word(p, "title") ?? word(p, "description") ?? key, header: server, options: pairs.map(([label]) => ({ label })) }, value: (label) => byLabel.get(label) });
  }
  return out;
}

/**
  Opens Claude Code in `cwd` with no prompt to ask it something (its models, its limits, its commands), then closes it; null when
  it isn't installed. Through `sdk`, as a session is, so a test can stand in for it; its wait is cleared when it's answered.
*/
async function probe<T>(env: NodeJS.ProcessEnv, cwd: string, ask: (q: Query) => Promise<T>, sources: ("user" | "project" | "local")[] = ["user"], late = "Claude Code didn't answer in time.", settings?: Options["settings"]): Promise<T | null> {
  const path = which("claude", env);
  if (!path) return null;
  const abort = new AbortController();
  const idle = async function* (): AsyncGenerator<SDKUserMessage> {
    await new Promise((r) => abort.signal.addEventListener("abort", r));
  };
  const q = sdk.query({ prompt: idle(), options: { cwd, pathToClaudeCodeExecutable: sdkPath(path), env: { ...env, CLAUDE_AGENT_SDK_CLIENT_APP: `liner-code/${VERSION}` }, settingSources: sources, abortController: abort, ...(settings ? { settings } : {}) } });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([ask(q), new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error(late)), 30000)))]);
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

/** Models Claude Code still lists fast mode for (2.1.358) though Anthropic took it away: every message in it is refused (its own docs, fast mode, Opus 4.8). */
const FAST_GONE = new Set(["claude-opus-4-8"]);

/** One row of Claude Code's supportedModels() as the picker shows it: its levels as Claude Code says them for that model, then Liner Code's extras. */
function claudeRow(m: SdkModel, id: string): ModelInfo {
  const levels = m.supportsEffort === false ? [] : (m.supportedEffortLevels ?? []);
  const efforts = levels.map((e) => effortOf(e));
  if (levels.includes("xhigh")) efforts.push(ULTRACODE);
  if (m.supportsAdaptiveThinking !== false) efforts.push(ULTRATHINK);
  // No defaultEffort: Claude Code doesn't say one per model, and a session given no level runs at Claude Code's own (sdkEffort).
  // Its fast mode is never in a plan: it is billed to your usage credits from its first token, or at a dearer price a token with an API key.
  return { id, ...claudeModelName({ id, label: m.displayName, description: m.description }), efforts, ...(m.supportsFastMode === true && !FAST_GONE.has(id) ? { fast: { id: "fastMode", cost: "extra" as const } } : {}) };
}

/**
  Why Claude Code answered at standard speed though Fast is on, from the state its result carries, in words for the person: it falls
  back by itself and bills that answer at the standard price. Nothing when it ran fast, or when it is a Claude Code that doesn't say.
*/
export function fastRefused(state: string | undefined, reason: string | undefined): string | undefined {
  if (state === undefined || state === "on") return undefined;
  if (state === "cooldown") return "Fast is resting after its own rate limit, so Claude Code answers at standard speed until it opens again.";
  const why = {
    free: "Fast isn't part of a free Claude plan",
    extra_usage_disabled: "Fast needs usage credits, which are off in your Claude account",
    preference: "Your Claude account doesn't have Fast turned on",
    not_first_party: "Fast works only with Anthropic's own service",
    disabled_by_env: "Fast is turned off on this computer (CLAUDE_CODE_DISABLE_FAST_MODE)",
    model_not_allowed: "Your organization doesn't allow this model in Fast",
    network_error: "Claude Code couldn't check whether your account has Fast",
  }[reason ?? ""];
  return `${why ?? "Claude Code didn't run this in Fast"}, so this answer came at standard speed and price.`;
}

/** The fields of Claude Code's answer about an older model that are kept between looks, and nothing else of it. */
const OLDER_FIELDS = ["value", "resolvedModel", "displayName", "description", "supportsEffort", "supportedEffortLevels", "supportsAdaptiveThinking", "supportsFastMode"] as const;

/**
  What Claude Code last said about the older models, by account (its CLAUDE_CONFIG_DIR) in `scratch`/claude-older.json, with the
  Claude Code version that said it. Only the older models' rows, and only OLDER_FIELDS of each, are kept; `fields` is how many of those
  were asked for, so an answer kept before one was added is asked for again.
*/
type OlderSaid = Record<string, { version: string; rows: SdkModel[]; fields?: number }>;
const olderFile = (scratch: string) => join(scratch, "claude-older.json");
function olderSaid(scratch: string): OlderSaid {
  try {
    const v = JSON.parse(readFileSync(olderFile(scratch), "utf8")) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as OlderSaid) : {};
  } catch {
    return {};
  }
}

/**
  Claude Code's own model list: its current models by alias, then older ones it still runs. Those older ones are asked about in a
  second look (the modelPicker setting, which adds them to its picker for that look alone and opens no turn), so each carries the
  levels and price Claude Code says for it. That second look starts a second Claude Code, so it runs only when its answer isn't
  kept yet for this account and this Claude Code version (claude --version, asked beside the main look): an update may change
  what it says, nothing else does. It starts once the main look has ended, never beside it: two Claude Codes starting at once on
  one config folder both write its files. A look that failed, or that described none of them (signed out, say), isn't kept, so
  it is tried again next time rather than leaving them without levels till the next update. One it doesn't describe is added
  with none (claudeWithOlder). The main list is used whatever the second look did. The person's own settings are untouched.
*/
async function listModels(env: NodeJS.ProcessEnv, scratch: string): Promise<ModelInfo[]> {
  mkdirSync(scratch, { recursive: true });
  const path = which("claude", env);
  const account = env.CLAUDE_CONFIG_DIR ?? "";
  const asked = path ? versionOf(path, env).catch(() => undefined) : Promise.resolve(undefined);
  const olderLook = async (current: SdkModel[]): Promise<SdkModel[] | null> => {
    const version = await asked;
    const kept = olderSaid(scratch)[account];
    if (version && kept?.version === version && kept.fields === OLDER_FIELDS.length && Array.isArray(kept.rows) && kept.rows.length) return kept.rows;
    const rows = await probe(env, scratch, (q) => q.supportedModels(), ["user"], undefined, { modelPicker: { options: OLDER.map((o) => ({ model: o.id })) } }).catch(() => null);
    if (!rows) return rows;
    const older = rows.filter((m) => OLDER.some((o) => o.id === (m.resolvedModel ?? m.value))).map((m) => Object.fromEntries(OLDER_FIELDS.filter((k) => m[k] !== undefined).map((k) => [k, m[k]])) as SdkModel);
    // One that says no more than the main look did (the models an older Claude Code still has as its current ones) described none.
    const now = new Set(current.map((m) => m.resolvedModel ?? m.value));
    if (version && older.some((m) => !now.has(m.resolvedModel ?? m.value)))
      try {
        writeFileSync(olderFile(scratch), JSON.stringify({ ...olderSaid(scratch), [account]: { version, rows: older, fields: OLDER_FIELDS.length } }));
      } catch {
        // Not kept: it is asked again next time.
      }
    return older;
  };
  const list = await probe(env, scratch, (q) => q.supportedModels());
  const older = list ? await olderLook(list).catch(() => null) : null;
  if (!list) return [];
  {
    const chosen = list.find((m) => m.value === "default")?.resolvedModel;
    const current = new Set(list.filter((m) => !m.value.startsWith("claude-") && m.value !== "default").map((m) => m.resolvedModel ?? m.value));
    const out = new Map<string, ModelInfo>();
    for (const m of list) {
      if (m.value === "default") continue;
      const id = m.resolvedModel ?? m.value;
      if (out.has(id)) continue;
      out.set(id, { ...claudeRow(m, id), legacy: !current.has(id) || undefined, isDefault: id === chosen || undefined });
    }
    for (const m of older ?? []) {
      const id = m.resolvedModel ?? m.value;
      if (!out.has(id) && OLDER.some((o) => o.id === id)) out.set(id, { ...claudeRow(m, id), legacy: true });
    }
    return claudeWithOlder([...out.values()]);
  }
}

/**
  Claude 5's task list. Claude Code uses these in place of TodoWrite unless CLAUDE_CODE_ENABLE_TODO_TOOLS
  turns TodoWrite back on (Claude Code 2.1.314 reads it so), so both map onto the plan.
*/
const TASK_TOOLS = new Set(["TaskCreate", "TaskUpdate", "TaskList", "TaskGet"]);
/** Tools that only look, plan or report: one that goes through after a step was blocked is no way past it. */
const NOT_PAST = new Set([...TASK_TOOLS, "TodoWrite", "ToolSearch", "Read", "Grep", "Glob", "LS"]);

const MODE: Record<Access, PermissionMode> ={ read: "plan", ask: "default", edits: "acceptEdits", auto: "auto", review: "acceptEdits", full: "acceptEdits" };
/**
  The permission mode for an access level. Auto needs Claude Code's safety check, which runs only with Anthropic's own models:
  through another maker's API (noAuto) every call would be refused, so Auto runs as Edits on its own there (acceptEdits,
  with Liner Code's own answers: a routine command goes ahead, the rest ask; risk.ts, routine). The session keeps its
  level; another model gets Auto again.
*/
export const modeOf = (access: Access, noAuto?: boolean): PermissionMode => (access === "auto" && noAuto ? "acceptEdits" : MODE[access]);
/**
  A session that only reads and has no plan for you to approve: a bot's work, a scan, a one-off read, a pair's sidekick, a team's
  worker. It runs in Claude Code's ordinary mode, where a change comes to Liner Code and is refused, rather than in plan mode, whose
  own words tell the model to write a plan file and end with a plan nobody is there to approve.
*/
const planless = (o: Pick<OpenOptions, "botWork" | "scan" | "ephemeral" | "sidekick" | "swarm">) => Boolean(o.botWork || o.scan || o.ephemeral || o.sidekick || o.swarm);
/**
  Claude Code's own tools Read only leaves to its own rules: they read, ask, keep its lists, or send an agent whose steps are held as
  the rest. Any other, one a later Claude Code brings too, comes to Liner Code (holdStep). WebFetch and WebSearch ask as they always did.
*/
const READ_TOOLS = new Set(["Read", "NotebookRead", "Grep", "Glob", "LS", "ToolSearch", "AskUserQuestion", "EnterPlanMode", "ExitPlanMode", "CronList", "TodoWrite", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet", "TaskOutput", "TaskStop", "BashOutput", "KillShell", "ListAgents", "Skill", "WebFetch", "WebSearch", "ReportFindings", "ListMcpResourcesTool", "ReadMcpResourceTool", "StructuredOutput"]);
/** Claude Code's tools that list and read what an MCP server offers to read: it asks nobody before them. */
const MCP_READS = ["ListMcpResourcesTool", "ReadMcpResourceTool", "ReadMcpResourceDirTool"];
/**
  What Claude Code is opened with in such a session (planless) at Read only: its reading tools, and its shell for `git diff` and
  `git show`, each command of which is judged (holdStep). What isn't here isn't offered to the model, so nothing of its own that edits,
  makes a worktree, schedules or sends agents is there to hold: the hold is the second line. A session of yours can be raised in the
  middle of a turn (a plan you approve), and Claude Code takes its tools only as it starts, so that one keeps them all, held.
*/
export const OFFERED_TO_READ = ["Read", "Glob", "Grep", "LS", "NotebookRead", "Bash", "ToolSearch", "AskUserQuestion", "TodoWrite", "TaskOutput", "TaskStop", "Skill", "WebFetch", "WebSearch", "ListMcpResourcesTool", "ReadMcpResourceTool"];
/** PowerShell's verbs that only show what they are given, by whole name: Format-Volume and Get-Credential share a verb with some, and aren't among them. */
const SHOW_PS = /^\s*(?:Get-(?:Content|ChildItem|Item|ItemProperty|Location|Date|Process|Command|Help|FileHash|Member)|Select-(?:String|Object)|Sort-Object|Measure-Object|Group-Object|Compare-Object|Test-Path|Resolve-Path|Join-Path|Split-Path|Format-(?:Table|List|Wide|Hex)|ls|dir|cat|type|gc|gci|pwd|echo)(?=\s|$)/i;
/**
  Whether Read only leaves a step to Claude Code's own rules: one of READ_TOOLS, an agent that gets no worktree of its own, one of
  Liner's tools that doesn't write (liner-tools.ts), and a command known to only read (reads.ts, onlyReads; a PowerShell line by its
  commands). Everything else, another server's tools too, comes to Liner Code. `walled`: its commands run behind the wall. `plan`: this is the file it writes its plan to. `cwd`: the folder its shell is in. `apart`:
  an agent of this kind gets a worktree by its own file, or isn't known here (agentApart). `own`: a message goes to an agent this session
  sent, whose steps are held as its own are, and not to another session.
*/
export function readStep(name: string, input: Record<string, unknown>, o: { plan?: (path: string) => boolean; apart?: (kind: string) => boolean; own?: (to: unknown) => boolean; cwd?: string; walled?: boolean } = {}) {
  if (name === "Write" || name === "Edit" || name === "MultiEdit") return typeof input.file_path === "string" && Boolean(o.plan?.(input.file_path));
  if (name === "Agent" || name === "Task") return input.isolation === undefined && !o.apart?.(typeof input.subagent_type === "string" ? input.subagent_type : "general-purpose");
  if (name === "SendMessage") return Boolean(o.own?.(input.to));
  if (name.startsWith("mcp__liner__")) return !writes(name.slice("mcp__liner__".length)) && !(name === "mcp__liner__design_node" && input.html !== undefined);
  if (name === "Bash") return typeof input.command === "string" && onlyReads(input.command, o.cwd, undefined, { walled: o.walled });
  if (name === "PowerShell") return typeof input.command === "string" && !/[>&`@$({]|::/.test(input.command) && input.command.split(/[;|\r\n]+/).every((x) => SHOW_PS.test(x));
  return READ_TOOLS.has(name);
}
/** Claude Code's own kinds of agent, none of which gets a worktree unless the call asks for one. */
const OWN_AGENTS = new Set(["general-purpose", "Explore", "Plan", "claude", "claude-code-guide", "fork", "statusline-setup"]);
/**
  Whether an agent of this kind gets a worktree of its own whatever the call says: its file can name one (`isolation: worktree`,
  2.1.354 makes it in the project). Read from every file of that name there is, yours and those of the folder and the ones above it;
  a kind with no file here that isn't Claude Code's own or Liner's (a plugin's, say) counts as one that does.
*/
export function agentApart(kind: string, o: Pick<OpenOptions, "cwd" | "env" | "subagents">) {
  const own = o.subagents?.[kind];
  if (own) return field(own, "isolation") !== undefined;
  const folders = [join(o.env.CLAUDE_CONFIG_DIR?.trim() || join(o.env.HOME || homedir(), ".claude"), "agents")];
  for (let at = resolve(o.cwd); ; at = dirname(at)) {
    folders.push(join(at, ".claude", "agents"));
    if (dirname(at) === at) break;
  }
  let found = false;
  for (const folder of folders) {
    let files: string[] = [];
    try {
      files = (readdirSync(folder, { recursive: true }) as string[]).filter((f) => f.endsWith(".md"));
    } catch {
      continue;
    }
    for (const f of files) {
      let head: string;
      try {
        head = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(join(folder, f), "utf8"))?.[1] ?? "";
      } catch {
        return true;
      }
      if (basename(f, ".md") !== kind && !head.includes(kind)) continue;
      // Its word anywhere there, or a letter written as a code, which could spell it.
      if (/isolation|\\[xuU]/i.test(head)) return true;
      found = true;
    }
  }
  return !found && !OWN_AGENTS.has(kind);
}
/** Whether a path is the file Claude Code writes its plan to: a .md right in the plans folder of its settings folder, or in the one your own settings name (plansDirectory), wherever links lead. Never one a project's settings name. */
export function planFile(path: string, env: NodeJS.ProcessEnv, cwd: string) {
  const home = env.CLAUDE_CONFIG_DIR?.trim() || join(env.HOME || homedir(), ".claude");
  let named: unknown;
  try {
    named = field(JSON.parse(readFileSync(join(home, "settings.json"), "utf8")), "plansDirectory");
  } catch {
    // No settings of yours, or none that read: its usual folder alone.
  }
  const real = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return undefined;
    }
  };
  const at = resolve(cwd, path);
  const folder = real(dirname(at)) ?? dirname(at);
  if (!at.endsWith(".md") || (real(at) ?? join(folder, basename(at))) !== join(folder, basename(at))) return false;
  return [join(home, "plans"), ...(typeof named === "string" && named.trim() ? [resolve(cwd, named.trim())] : [])].some((d) => (real(d) ?? d) === folder);
}
/** What Claude Code says when its Auto can't run here: in a notice, or as each refused call's result. */
const NO_AUTO = /Auto mode (?:can't|cannot|is unavailable|isn't available)/i;

/** The session goes to another service than Anthropic's: someone's own ANTHROPIC_BASE_URL. */
const elsewhere = (env: NodeJS.ProcessEnv) => {
  const base = env.ANTHROPIC_BASE_URL?.trim();
  return Boolean(base) && !/^https:\/\/([^/]+\.)?anthropic\.com(\/|$)/i.test(base!);
};
/** Said to the model for a PDF where its service takes none (OpenOptions.bareApi). */
const NO_PDF = "The service this model runs on takes no PDF. Turn it into text with a command and read that, or say you can't read it.";
/** Said when Claude Code's Auto can't run because the session goes to another service than Anthropic's. */
const OTHER_SERVICE = "Auto can't run in this session: the safety check it relies on only runs with Anthropic's own models, and this one goes through another service. So Liner Code stands in for it: it edits files and runs routine commands by itself, and asks about the rest.";

/** Whose Claude settings turn its auto mode off (disableAutoMode): an organization's, yours, the project's, or a source unnamed. */
export type AutoOffBy = "managed" | "user" | "project" | "settings";
const autoOffIn = (s: unknown) => field(s, "disableAutoMode") === "disable" || field(field(s, "permissions"), "disableAutoMode") === "disable";
const readJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {};
  }
};
/**
  Whose settings turn Claude Code's auto mode off in `cwd`, the broadest when several do; undefined when none does. Read from
  the files, with the SDK's own merge (managed, user, project and local, as Claude Code reads them), and no Claude Code started.
  Settings can't say what Claude Code decides as it starts, so
  Auto can still be refused where this says nothing.
*/
export async function autoOffBy(env: NodeJS.ProcessEnv, cwd: string): Promise<AutoOffBy | undefined> {
  const home = env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  // The SDK reads your settings from this process's own Claude home, so another one the session runs with is read here.
  const custom = (env.CLAUDE_CONFIG_DIR || "") !== (process.env.CLAUDE_CONFIG_DIR || "");
  // Claude Code's copy of the settings an organization serves.
  const remote = readJson(join(home, "remote-settings.json"));
  const user = custom ? readJson(join(home, "settings.json")) : {};
  const by = new Set<AutoOffBy>();
  if (autoOffIn(remote)) by.add("managed");
  if (autoOffIn(user)) by.add("user");
  try {
    const resolved = await theSdk().resolveSettings({ cwd, settingSources: custom ? ["project", "local"] : ["user", "project", "local"], serverManagedSettings: remote as Settings });
    for (const { source, settings } of resolved.sources) if (autoOffIn(settings)) by.add(source === "managed" ? "managed" : source === "user" ? "user" : source === "project" || source === "local" ? "project" : "settings");
    if (!by.size && autoOffIn(resolved.effective)) by.add("settings");
  } catch {}
  return (["managed", "user", "project", "settings"] as const).find((x) => by.has(x));
}
const AUTO_OFF_BY: Record<AutoOffBy, string> = {
  managed: "your organization's Claude settings turn auto mode off",
  user: "your Claude settings turn auto mode off (disableAutoMode)",
  project: "this project's Claude settings turn auto mode off (disableAutoMode in .claude/settings.json)",
  settings: "Claude's settings turn auto mode off (disableAutoMode)",
};
/** Why Auto is off, for the permission picker's Auto row (Provider.autoOff). */
export const autoOffNote = (by: AutoOffBy) => (by === "managed" ? `Unavailable: ${AUTO_OFF_BY.managed}, so a session at Auto asks before Claude Code acts.` : `Off here: ${AUTO_OFF_BY[by]}.`);
/** A side chat reads and answers: editing, and plan mode's way in and out, stay with the session. */
const SIDE_DENIED = ["Edit", "MultiEdit", "Write", "NotebookEdit", "EnterPlanMode", "ExitPlanMode"];
/**
  A bot's chat only talks (OpenOptions.chat): no edits, plan mode, shell, agents, skills, schedules or worktrees of Claude Code's own
  (its own skills come through bot_skill), no search of the disk and no web, and it asks the person through bot_ask, whose card waits for days, rather than AskUserQuestion,
  which holds its turn, nor what the person's own MCP servers offer to read. Read stays, for the files the person attaches only (holdStep, canUseTool).
*/
export const CHAT_DENIED = [...SIDE_DENIED, "Bash", "Task", "Agent", "Workflow", "CronCreate", "CronDelete", "CronList", "ScheduleWakeup", "EnterWorktree", "ExitWorktree", "RemoteTrigger", "AskUserQuestion", "Glob", "Grep", "LS", "NotebookRead", "WebFetch", "WebSearch", "Skill", "ListAgents", "SendMessage", "TaskStop", ...MCP_READS];
/**
  Every session of a bot's (its chat, a group chat, a seat, its work and a helper's) has none of Claude Code's own schedules,
  wakes, memory or reminders: Liner Code keeps a bot's memory and wakes it itself, and the tool's own would run behind its back.
  The tools are denied, the schedule and loop skills are off, and the switches below go in the process's environment and in
  the settings Liner Code passes, which come before the person's own. ReportFindings, its review's report, is off too: a bot
  called it in a turn it woke for by itself, where nobody had asked for a review. Its own worktrees too: one is made inside the
  project's folder and the work goes on there, so its changes would be in no copy Land knows.
*/
export const BOT_DENIED = ["CronCreate", "CronDelete", "CronList", "ScheduleWakeup", "RemoteTrigger", "ReportFindings", "EnterWorktree", "ExitWorktree"];
export const BOT_SKILLS_OFF = ["schedule", "loop"];
/** Claude Code's variable for the size of context it is to keep to, which stands over its setting of the same name. */
const WINDOW_VAR = "CLAUDE_CODE_AUTO_COMPACT_WINDOW";
export const BOT_ENV_OFF = { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_SILENT_TURN_REMINDER: "0", CLAUDE_CODE_TODO_REMINDER_MODE: "off" };
/**
  What a sidekick and a team's worker don't get of Claude Code's own. Agents and workflows: the lead waits on it, and nobody would see
  theirs (Claude Code 2.1.322 offers Workflow beside Agent). With no agents of its own, a message could only go to another Claude session
  on this computer (2.1.358, seen). A plan waits for a yes nobody gives in a brief, and its model stays in plan mode. And a turn a schedule
  or a wakeup begins isn't run for it (runtime.ts, wake), though the tool says it will be.
*/
const HELPER_DENIED = ["Task", "Agent", "Workflow", "SendMessage", "ListAgents", "EnterPlanMode", "ExitPlanMode", "CronCreate", "CronDelete", "CronList", "ScheduleWakeup", "RemoteTrigger"];
/** The same for a team's coordinator, an ordinary session but for its agents, which are the team's. */
const LEAD_DENIED = ["Task", "Agent", "Workflow", "SendMessage", "ListAgents"];
/**
  Claude Code's own worktrees, off in every session by a rule of its flag settings, which takes the tool from its agents too (2.1.358, seen).
  One is made inside the project's folder and the session moves there, so all it changes from then on is one line of the turn's changes
  (".claude/worktrees/one"), with nothing to look at or take back, and at Manual it asked nobody first. Liner Code starts a session in a
  worktree of its own. The way out stays for a conversation that is resumed, which may stand in one from before.
*/
const worktreesOff = (resumed: boolean) => ["EnterWorktree", ...(resumed ? [] : ["ExitWorktree"])];
/** Claude Code's tools that run a command in a shell, by its `command`. A Monitor's is held to the same rules as Bash's (2.1.358, seen). */
const SHELLS = new Set(["Bash", "PowerShell", "Monitor"]);
/** Those of them the wall's shell runs (wall.ts): a Monitor's command goes through it as Bash's does (2.1.358, seen). */
const WALLED = new Set(["Bash", "Monitor"]);
/** The tool Claude Code's rules name a command by: Bash's hold for a Monitor's too. */
const ruledAs = (name: string) => (name === "Monitor" ? "Bash" : name);
/** Said to the model for a step Read only refuses with no turn open to say it in (runtime.ts says it in one). */
const READ_ONLY = "This session is Read only, so Liner Code refused this step without asking anyone. Don't try to change files or run commands that change anything; read, and say what you would change instead.";
/** Said for a Monitor at Read only, whatever its command: it works on after the turn, and what it prints begins turns of their own. */
const NO_MONITOR = "This session is Read only, and Monitor isn't there at that level. Run a command that only reads with Bash instead.";
/** Why a message to another session is asked about below Full, on its card. */
const OTHER_SESSION = "This goes to another Claude session on this computer, which acts on it at its own level.";
/**
  What Claude Code says of a message from another session that it didn't hand to its model: held back, or let go of undelivered (its system
  message peer_message_hold, which the SDK's types leave out; 2.1.358, seen, with no turn running too).
*/
type PeerHold = { subtype: "peer_message_hold"; hold_id?: string; state?: string; cause?: string; outcome?: string; from_name?: string };
/** That in words for the person, `name` who sent it; undefined for what needs none. `full`: the session has Full access, which is why Liner Code has it held (peersWait). */
export function peerHeld(m: PeerHold, full: boolean, name = m.from_name?.trim()): string | undefined {
  const by = name ? `, ${name},` : "";
  if (m.state === "dropped" && m.outcome === "expired") return `The message that another Claude session on this computer${by} sent this session was never delivered, and has expired.`;
  // With no cause it only waits for room among those that came before it, and is delivered then.
  if (m.state !== "held" || m.cause === undefined) return undefined;
  const why = full
    ? "this session has Full access"
    : m.cause === "mode-mismatch"
      ? "that session runs without asking, and this one asks"
      : m.cause === "no-mode-asserted"
        ? "that session didn't say whether it asks before it acts"
        : m.cause === "explicit-setting" || m.cause === "invalid-setting"
          ? "Claude Code's setting crossSessionInbound holds such messages back"
          : undefined;
  return `Another Claude session on this computer${by} sent this session a message. It wasn't delivered${why ? `: ${why}` : ""}.`;
}
/** What a Liner Security scan doesn't get of Claude Code's own (OpenOptions.scan): what reaches past the project, or spawns. */
export const SCAN_DENIED = ["WebFetch", "WebSearch", "Agent", "Task", "Workflow", "CronCreate", "CronDelete", "CronList", "ScheduleWakeup", "EnterWorktree", "ExitWorktree", "RemoteTrigger"];
/** Just a model, for an app (plain): every built-in that reaches this Mac, denied by rule as well as left out. */
const PLAIN_DENIED = ["Read", "Glob", "Grep", "LS", "Bash", "Edit", "MultiEdit", "Write", "NotebookEdit", "WebFetch", "WebSearch", "Task"];
/**
  Liner Code's own ask rules, so Claude Code hands a delete to Liner Code rather than running it: its acceptEdits (Edits, the
  Reviewer, Full, and Auto through another maker's API) runs rm and rmdir in the project with no ask at all (2.1.3xx: `rm
  notes-copy.txt` went ahead at Auto, seen). Handed over, Liner Code's level decides: Auto's routine leaves a delete to you,
  Edits asks before commands, Full lets it go. Passed as the session's flag settings, so they're told apart from yours
  (ruleCaught): yours want a person whatever the level, these don't. mv can't be caught only where it writes over a file.
*/
export const LINER_ASKS = ["Bash(rm:*)", "Bash(rmdir:*)"];
/** Is this step asked about by Liner Code's own rules (LINER_ASKS) alone, as Claude Code says it matched one? */
const linerAsk = (name: string, command: unknown) => typeof command === "string" && askRuleNames(LINER_ASKS, ruledAs(name), command);

/** A command near enough as a shell reads it: no quotes or escapes, one space between words. */
const plainCommand = (s: string) => s.replace(/["'\\]/g, "").replace(/\s+/g, " ").trim();

/**
  Does one of your ask rules name this command, anywhere in it? For what Claude Code leaves
  unmatched: a compound command where more than one part asks says only "subcommandResults", and it
  doesn't look inside `bash -c`. Looser than its own matching on purpose (a rule's words in an
  argument count too): a card too many beats a step you asked about going ahead.
*/
export function askRuleNames(rules: string[], tool: string, command: string) {
  const text = plainCommand(command);
  return rules.some((rule) => {
    if (rule === tool) return true;
    if (!rule.startsWith(`${tool}(`) || !rule.endsWith(")")) return false;
    // `npm test:*` and `npm test *` are the words alone, with or without more after; any other * is anything at all.
    const words = plainCommand(rule.slice(tool.length + 1, -1)).replace(/(?::| )\*$/, "").split("*").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    return new RegExp(`(?:^|[\\s;&|(\`/])${words}(?=$|[\\s;&|)\`])`).test(text);
  });
}

/** What kind of thing a Claude Code tool does, for its icon and risk. */
function kindOf(name: string): ToolKind {
  if (SHELLS.has(name) || name === "BashOutput" || name === "KillShell") return "exec";
  if (name === "Read" || name === "NotebookRead") return "read";
  if (name === "Edit" || name === "MultiEdit" || name === "NotebookEdit") return "edit";
  if (name === "Write") return "write";
  if (name === "Glob" || name === "Grep" || name === "LS") return "search";
  if (name === "WebFetch") return "fetch";
  if (name === "WebSearch") return "web";
  if (name === "Task" || name === "Agent") return "task";
  if (name === "TodoWrite" || TASK_TOOLS.has(name)) return "think";
  return "other";
}

/** A plan's name: its first heading or first line. */
function planTitle(plan: string) {
  const line = plan.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "The plan";
  return line.length > 70 ? `${line.slice(0, 68)}…` : line;
}

/** A tool's calls and results in the context, by what they brought in. */
const TOOL_SOURCES: [RegExp, string, ContextSource["group"]][] = [
  [/^(?:Read|NotebookRead|LS)$/, "Files read", "files"],
  [/^(?:Edit|MultiEdit|Write|NotebookEdit)$/, "Edits", "files"],
  [/^(?:Grep|Glob)$/, "Searches", "files"],
  [/^(?:Bash|PowerShell|Monitor|BashOutput|KillShell|KillBash)$/, "Commands", "runs"],
  [/^WebFetch$/, "Web pages", "web"],
  [/^WebSearch$/, "Web searches", "web"],
  [/^mcp__liner__(?:browser|server)_/, "Browser", "web"],
  [/^(?:Task|Agent)$/, "Subagents", "tools"],
  [/^TodoWrite$/, "Plan", "tools"],
  [/^ToolSearch$/, "Tool search", "tools"],
];
const GROUPS: ContextSource["group"][] = ["prompt", "setup", "project", "you", "answers", "talk", "files", "runs", "web", "tools"];

/**
  What fills a Claude Code session's context, source by source: its own prompt and tools, the
  project's memory files, skills and agents, then the conversation: what you and it said, and what
  each kind of step brought in. In the order the bar draws them; zeros left out.
*/
export function contextSources(u: SDKControlGetContextUsageResponse): ContextSource[] {
  const out: ContextSource[] = [];
  const add = (s: ContextSource) => void (s.tokens > 0 && out.push(s));
  const cat = (id: string) => u.categories.find((c) => c.id === id && c.kind === "used")?.tokens ?? 0;
  const home = (p: string) => p.replace(/^\/Users\/[^/]+/, "~");
  const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

  add({ name: "System prompt", tokens: cat("system_prompt"), group: "prompt" });
  add({ name: "Built-in tools", tokens: cat("system_tools"), group: "setup", detail: u.systemTools?.length ? `${u.systemTools.length} tools Claude Code always has` : undefined });
  // MCP tools in the window, server by server: all of them, or only those loaded when the rest wait outside it.
  const waiting = u.categories.some((c) => c.id === "mcp_tools_deferred" && c.tokens > 0);
  const servers = new Map<string, { tokens: number; n: number }>();
  for (const t of u.mcpTools ?? []) {
    if (waiting && !t.isLoaded) continue;
    const s = servers.get(t.serverName) ?? { tokens: 0, n: 0 };
    servers.set(t.serverName, { tokens: s.tokens + t.tokens, n: s.n + 1 });
  }
  if (servers.size && cat("mcp_tools") > 0) for (const [name, s] of servers) add({ name: `${name} tools`, tokens: s.tokens, group: "setup", detail: `${s.n} tools from the ${name} MCP server` });
  else add({ name: "MCP tools", tokens: cat("mcp_tools"), group: "setup" });
  add({ name: "MCP instructions", tokens: cat("mcp_instructions"), group: "setup", detail: u.mcpInstructions?.length ? u.mcpInstructions.map((m) => m.serverName).join(", ") : undefined });

  // The project's: memory files by name (with where they're from when two share one), skills, agents.
  const names = (u.memoryFiles ?? []).map((m) => m.path.split("/").pop() ?? m.path);
  for (const [i, m] of (u.memoryFiles ?? []).entries()) add({ name: names.filter((n) => n === names[i]).length > 1 ? `${names[i]} · ${m.type}` : names[i], tokens: m.tokens, group: "project", detail: `${m.type}: ${home(m.path)}` });
  add({ name: "Skills", tokens: cat("skills"), group: "project", detail: u.skills ? `${u.skills.includedSkills} skills, by name and description` : undefined });
  add({ name: "Agents", tokens: cat("custom_agents"), group: "project", detail: u.agents?.length ? u.agents.map((a) => a.agentType).join(", ") : undefined });

  // The conversation: what was said, and what each kind of step brought in. Its breakdown is an
  // estimate whose attachments count again what's listed above (the skills, MCP instructions), so
  // the parts fit inside the Messages total, and what's left is the context Claude Code adds.
  const b = u.messageBreakdown;
  const talk = cat("messages");
  if (!b) add({ name: "Conversation", tokens: talk, group: "talk" });
  else {
    const steps = new Map<string, ContextSource & { calls: number; results: number }>();
    for (const t of b.toolCallsByType) {
      // A tool of an MCP server goes with the rest of that server's.
      const server = /^mcp__(.+?)__/.exec(t.name)?.[1];
      const [, name, group] = TOOL_SOURCES.find(([re]) => re.test(t.name)) ?? [null, server ? `${server} tools` : t.name, "tools" as const];
      const s = steps.get(name) ?? { name, group, tokens: 0, calls: 0, results: 0 };
      steps.set(name, { ...s, tokens: s.tokens + t.callTokens + t.resultTokens, calls: s.calls + t.callTokens, results: s.results + t.resultTokens });
    }
    const said = b.userMessageTokens + b.assistantMessageTokens + [...steps.values()].reduce((n, s) => n + s.tokens, 0);
    const fit = said > talk && said > 0 ? talk / said : 1;
    add({ name: "Your messages", tokens: Math.round(b.userMessageTokens * fit), group: "you" });
    add({ name: "Answers", tokens: Math.round(b.assistantMessageTokens * fit), group: "answers" });
    for (const s of steps.values()) add({ name: s.name, tokens: Math.round(s.tokens * fit), group: s.group, detail: `${k(s.results)} in results, ${k(s.calls)} in calls` });
    const kinds = [...b.attachmentsByType].sort((x, y) => y.tokens - x.tokens).slice(0, 4).map((a) => a.name.replace(/_/g, " "));
    add({ name: "Added context", tokens: Math.max(0, talk - Math.round(said * fit)), group: "project", detail: `What Claude Code adds to the conversation${kinds.length ? `: ${kinds.join(", ")}` : ""}` });
  }
  return out.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || b.tokens - a.tokens);
}

/** What one request sent: its prompt, the cached part included. */
const promptTokens = (u: { input_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }) => (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
/** How long an answer says its provider keeps what was sent, in ms: by which of the two most of it was put away for. Undefined for one served whole from what was kept already, which puts nothing away. */
const keptFor = (u: { cache_creation?: { ephemeral_1h_input_tokens?: number; ephemeral_5m_input_tokens?: number } | null }) => {
  const [hour, short] = [u.cache_creation?.ephemeral_1h_input_tokens ?? 0, u.cache_creation?.ephemeral_5m_input_tokens ?? 0];
  return hour || short ? (hour > short ? 60 : 5) * 60_000 : undefined;
};
type Pass = { input_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null; output_tokens?: number | null };
/**
  The usage of a response's last main-model pass. After an advisor call one response holds several passes, and its totals
  add them up, so they can say more than the window holds.
  Without the breakdown, the totals are the one pass.
*/
const lastPass = (u: Pass & { iterations?: unknown }): Pass => (Array.isArray(u.iterations) ? (u.iterations as (Pass & { type?: string })[]).findLast((x) => x?.type === "message") : undefined) ?? u;

/**
  Claude 5.1 and later write what they say just before a tool call (a reply to a steer, a progress line) as thinking: a second
  thinking block in a row, the first often empty. That one is shown as text.
*/
export function writesUpdatesAsThinking(model: string) {
  const match = /claude-[a-z]+-(\d+)(?:-(\d{1,2}))?(?!\d)/u.exec(model);
  if (match === null) return false;
  const major = Number(match[1]);
  return major > 5 || (major === 5 && Number(match[2] ?? 0) >= 1);
}

const short = (s: unknown, n = 80) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** A tool call, in words. */
function titleOf(name: string, input: Record<string, unknown>, cwd: string): { title: string; path?: string } {
  // Inside the project it reads as git does ("src/a.ts", on Windows too); anywhere else, as given.
  const rel = (p: unknown) => {
    if (typeof p !== "string") return "";
    if (!isAbsolute(p)) return p;
    const r = relative(cwd, p);
    return r && !outside(r) ? r.split(sep).join("/") : p;
  };
  // A title says one outside it from home (~/.zshrc), as the app says such a path; the File field keeps it whole, for Auto to judge.
  const home = homedir();
  const said = (p: unknown) => {
    const r = rel(p);
    return isAbsolute(r) && (r === home || r.startsWith(home + sep)) ? `~${r.slice(home.length).split(sep).join("/")}` : r;
  };
  switch (name) {
    case "Bash":
    case "PowerShell":
    case "Monitor":
      return { title: short(input.description || input.command || name) };
    case "Read":
      return { title: `Read ${said(input.file_path)}`, path: rel(input.file_path) };
    case "Edit":
    case "MultiEdit":
      return { title: `Edit ${said(input.file_path)}`, path: rel(input.file_path) };
    case "Write":
      return { title: `Write ${said(input.file_path)}`, path: rel(input.file_path) };
    case "Glob":
      return { title: `Find ${short(input.pattern, 50)}` };
    case "Grep":
      return { title: `Search for ${short(input.pattern, 50)}` };
    case "WebFetch":
      return { title: `Fetch ${short(input.url, 60)}` };
    case "WebSearch":
      return { title: `Search the web for ${short(input.query, 50)}` };
    case "Task":
    case "Agent":
      return { title: `${subagentName(String(input.subagent_type ?? "general-purpose"))}: ${short(input.description || "a task", 60)}` };
    case "SendMessage":
      return { title: `Message ${short(input.to, 40)}${input.summary ? `: ${short(input.summary, 60)}` : ""}` };
    case "TodoWrite":
      return { title: "Update the plan" };
    case "TaskCreate":
      return { title: `Add to the plan: ${short(input.subject, 60)}` };
    case "TaskUpdate":
      return { title: input.status === "completed" ? `Finish step ${short(input.taskId, 10)}` : input.status === "in_progress" ? `Start step ${short(input.taskId, 10)}` : `Update step ${short(input.taskId, 10)}` };
    case "TaskList":
    case "TaskGet":
      return { title: "Read the plan" };
    default:
      if (name.startsWith("mcp__liner__")) return { title: linerTitle(name.slice(12), input) };
      return { title: name.startsWith("mcp__") ? name.split("__").slice(1).join(" · ") : name };
  }
}

/**
  Claude Code's tools whose work lives in its process and shows as no task: a wakeup it set (ScheduleWakeup reports none),
  a schedule (CronCreate), a monitor. Once a session has called one, Liner
  Code can't tell when it's over, so the session is never closed for idleness (settled).
*/
const OUTLIVES = /^(?:ScheduleWakeup|CronCreate|Monitor)$/;
/**
  Claude Code's process (`pid`, the engine's own child, so never another process given the pid since) and everything below it,
  with whatever carries its marker though it left the tree. Its pid alone when no listing answers: endAll then asks it by itself.
*/
async function treeOf(pid: number | undefined, mark: Mark): Promise<Proc[]> {
  const [all, carried] = await Promise.all([processes(), markedPids(mark).catch(() => new Set<number>())]);
  const self = pid ? all.find((p) => p.pid === pid && p.ppid === process.pid) : undefined;
  const ids = new Set(self ? [self, ...below(all, self.pid)].map((p) => p.pid) : []);
  const tree = all.filter((p) => ids.has(p.pid) || carried.has(p.pid));
  return tree.length || !pid || all.length ? tree : [{ pid, ppid: process.pid, command: "claude" }];
}

/** A Claude Code process the SDK started: its marker, its pid as it spawned, and the end of what it said on stderr. */
type Own = { mark: Mark; pid?: number; said?: string; gone?: boolean; wall?: Wall };

/**
  Claude Code started for the SDK (its spawnClaudeCodeProcess) as the SDK's own spawn starts it, and holding its marker file
  besides, at the descriptor after its stdio (exec.ts marking), as every other agent's process does: its environment's marker
  alone is no help once the engine has died hard, since the next engine can't know its value, and the sweep finds a dead engine's
  processes by the files in its folder (exec.ts sweepMarks). Claude Code 2.1.332 outlives an engine killed hard until the command
  it runs ends, which for a dev server is never. Not on Windows, which has no marker files: the SDK's own spawn there.
*/
function spawnMarked(s: SpawnOptions, own: Own): SpawnedProcess {
  const { stdio, done } = marking(["pipe", "pipe", "pipe"], [own.mark]);
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(s.command, s.args, { cwd: s.cwd, env: s.env, signal: s.signal, stdio: stdio as ["pipe", "pipe", "pipe"], windowsHide: true });
  } finally {
    done();
  }
  own.pid = child.pid;
  // Read, or a Claude Code that says a lot there would stall on a full pipe; its end is said with a failure, as the SDK's own spawn does.
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (d: string) => void (own.said = tailLines((own.said ?? "") + d, 4000)));
  child.once("exit", () => {
    // Its pid may be given out again: what is below it from now on isn't what it started.
    own.gone = true;
    void letGo(own.mark.file);
  });
  return child as unknown as SpawnedProcess;
}

/** A process's marker file, removed once nothing holds it (what it started may take a moment to go); one still held after is the next engine's to sweep. */
async function letGo(file: string | undefined) {
  if (!file) return;
  for (let i = 0; i < 5; i++) {
    const held = await holders(file);
    if (held && !held.size) return rmSync(file, { force: true });
    await new Promise((r) => setTimeout(r, 1000).unref());
  }
}

/** How long a close waits for Claude Code's process to be gone: the SDK's grace before its kill, and a little more. */
const CLOSE_WAIT_MS = 5000;
/** How long a close looks at Claude Code's tree before it goes: a slow look never holds the close. */
const CLOSE_LOOK_MS = 1500;

/**
  How Claude Code's processes are looked at, here so a test can stand in for a program whose environment can't be read:
  `marked`, by its marker (exec.ts markedPids); `list`, the listing with starts (strays.ts); `every`, how often its tree is
  looked at while a command or a task of its runs.
*/
export const claudeLooks = { marked: markedPids, list: listed, every: 2000 };

type TaskEnd = Extract<SDKMessage, { type: "system"; subtype: "task_notification" }>;
type Run = { title: string; path?: string; agent: NonNullable<ToolUpdate["agent"]>; calls: string[]; status: "running" | "done" | "failed"; sink: TurnSink; text?: string; end?: TaskEnd };

/**
  What an agent sent back, without Claude Code's own wrapping around it: the structured result's
  text, or else the text the model reads. Claude Code 2.1.319 starts both with its own tags
  (<tools-used-before-summary>), frames the model's copy as a "[Subagent hand-back]" whose every
  line it indents by two, and ends it with the agent's id and a <usage> block.
*/
export function agentReport(content: unknown, out = "") {
  const structured = Array.isArray(content);
  // The model's copy ends with lines meant for the model alone: the agent's id, how to go on with it, its usage.
  let t = structured ? content.map((c) => word(c, "text") ?? "").join("\n") : out.replace(/\n*<usage>[\s\S]*?<\/usage>\s*$/, "").replace(/\n+agentId:[\s\S]*$/, "");
  // Its own tags around the report: kebab-case, as all of Claude Code's are, so an agent's own markup stays.
  for (let m; (m = /^\s*<([a-z]+(?:-[a-z]+)+)>[\s\S]*?<\/\1>/.exec(t)); ) t = t.slice(m[0].length);
  const frame = /\[Subagent hand-back\][\s\S]*?The report follows:[ \t]*\n?/.exec(t);
  if (frame) t = t.slice(frame.index + frame[0].length).split("\n").map((l) => (l.startsWith("  ") ? l.slice(2) : l)).join("\n");
  return t.trim();
}

/** A queue the SDK reads the prompt from: each push is one message you sent, by an id Claude Code's results echo. */
class Inbox implements AsyncIterable<SDKUserMessage> {
  private queue: SDKUserMessage[] = [];
  private wake: (() => void) | null = null;
  private done = false;
  push(content: string | Content, priority?: "now" | "next") {
    const uuid = randomUUID();
    this.queue.push({ type: "user", message: { role: "user", content }, parent_tool_use_id: null, uuid, ...(priority ? { priority } : {}) });
    this.wake?.();
    return uuid;
  }
  end() {
    this.done = true;
    this.wake?.();
  }
  async *[Symbol.asyncIterator]() {
    while (!this.done) {
      if (this.queue.length) {
        yield this.queue.shift()!;
        continue;
      }
      await new Promise<void>((r) => (this.wake = r));
      this.wake = null;
    }
  }
}


/** A word of the main thread's, not of an agent it sent: with none of your turns running, one shows a turn of Claude Code's own has begun. */
const rootWord = (m: SDKMessage) => (m.type === "assistant" || m.type === "stream_event" || m.type === "user") && !m.parent_tool_use_id;

class ClaudeSession implements ProviderSession {
  private q: Query | null = null;
  private inbox = new Inbox();
  private sink: TurnSink | null = null;
  private signal: AbortSignal | null = null;
  private finish: (() => void) | null = null;
  private fail: ((e: Error) => void) | null = null;
  private blocks = new Map<number, { kind: "text" | "thinking" | "tool"; key: string }>();
  /**
    Thinking in a row (writesUpdatesAsThinking): the message whose last block was thinking, and a second such block held back,
    its words kept, until the block after it says what it was: words before a tool call show as text, the rest as thinking.
    Only that block waits; the thinking before it streams as it comes.
  */
  private thought: string | null = null;
  private held: { key: string; text: string } | null = null;
  /** The model the streaming message comes from, as its start says. */
  private streamModel: string | undefined;
  private tools = new Map<string, { name: string; input: Record<string, unknown> }>();
  /**
    The agents this session sent off (its Agent and Task calls) that haven't ended, by call: their
    rows' title and what they say of the agent, kept up as it works. `steps` are its own calls, by
    their ids (`calls`). `sink` is the turn that sent it: its row is that turn's, and one in the
    background still ends there, whichever turn runs when it does. `text`: what it last said, its
    report once it ends; `end`: its task's end, when that came before its call returned.
  */
  private runs = new Map<string, Run>();
  /** Main-thread messages whose text came as a stream; one that didn't (Claude Code's non-streaming fallback) is shown whole from its assistant message. */
  private streamed = new Set<string>();
  private streamId: string | null = null;
  /** Whether this turn showed any answer text, so a result whose words never came another way still shows them. */
  private said = false;
  /** What the main thread wrote since its last step's result (planSaid). */
  private wrote = "";
  private access: Access;
  /** Auto runs as Edits on its own here: an API endpoint's said so when it opened, or Claude Code said its check can't run. */
  private noAuto: boolean;
  /** Claude Code refused a call because its Auto can't run here (autoGone): reopened at Auto, it would refuse calls again. */
  private gone = false;
  /** The permission mode the process was started in, which its init can answer with another. */
  private asked: PermissionMode | undefined;
  /** Its init answered Auto with another mode, and that was dealt with (autoRefused): once a session. */
  private refused = false;
  private o: OpenOptions;
  private path: string | null;
  private limited = false;
  /**
    The context the last request of the main thread used: its prompt (cache included) and what it
    wrote. The result's usage adds up every request of the turn, so it can't say how full the
    context is: the last message's usage does.
  */
  private ctx: { id: string; input: number; output: number } | null = null;
  /** This turn's messages (what you sent, and any steer) that no result has answered yet. */
  private sent = new Set<string>();
  /**
    The query's running totals at its last result, so each turn reports only its own use. Null when
    it resumed or forked a session: its first totals carry that transcript's earlier turns too.
  */
  private seen: { input: number; output: number; cache: number; cost: number } | null = null;
  /** The model the main thread's answers come from: its context window is the conversation's, not a subagent's. */
  private mainModel: string | null = null;
  /** The context Claude Code works to on a model, as its own /context says, and the model it was last asked for (sizeUp). */
  private window: { model: string; max: number; at?: number } | null = null;
  private sized: string | null = null;
  /**
    Work Claude Code runs as a task (a subagent, a command), by task id, from its task_started until
    its task_notification: what it is, the tool call that started it, and whether it runs in the background.
  */
  private tasks = new Map<string, { description: string; toolUseId?: string; type?: string; background?: boolean }>();
  private ended = new Map<string, { description: string; toolUseId?: string; type?: string; background?: boolean }>();
  /** The main thread's calls of this turn still waiting for their result, by call: their tool and when they began. `moved`: a steer moved it to the background. */
  private open = new Map<string, { name: string; at: number; moved?: boolean }>();
  /**
    The step of this turn Claude Code itself blocked last, with nobody asked (auto mode, or a rule), and the calls that were open then.
    It stands until a step called after it goes through: the turn found another way. One that stands as the turn ends is why it ended.
  */
  private stuck: { words: string; open: Set<string> } | null = null;
  /** The calls Liner Code was asked about: a no to one of these is the person's or the access level's, and was said there. */
  private decided = new Set<string>();
  /** Calls a steer is moving to the background now, so a second steer doesn't ask twice. */
  private moving = new Set<string>();
  /** Calls a steer moved to the background after Stop was pressed, whose task Claude Code hasn't said it started yet: stopped once it does. */
  private stopOnStart = new Set<string>();
  /** Queries left behind (one whose resume failed): what they still say goes nowhere. */
  private retired = new WeakSet<Query>();
  /** Each process's pid, as the SDK says it spawned it, and its own marker (RUN_ENV in its environment), which all it starts inherits: what a cut ends. */
  private marks = new WeakMap<Query, Own>();
  /** Every Claude Code process this session started since its last close, a reopen's and a retired one's too: what a close ends what they left of. */
  private owns: Own[] = [];
  /** What was seen below those processes while a command or a task ran (strays.ts), and its look every few seconds. */
  private strays = new Seen();
  private watch: NodeJS.Timeout | undefined;
  /** Whether a command or a task ran at the last look: the look after one ends is the last. */
  private ran = false;
  /** A process Stop gave up on, being ended (cut): the next process waits for it to be gone. */
  private cutting: Promise<void> | null = null;
  /** The agents this session sent, by the id Claude Code gave each as it started, and by name: SendMessage goes on with one by either, ended too. A process that was started again knows none from before. */
  private crew = new Set<string>();
  /** The messages from other sessions said to be held back or let go of, by hold and state: each is said once. */
  private heldSaid = new Set<string>();
  /** Tasks Stop ended: their notifications are expected, and wake nothing. */
  private hushed = new Set<string>();
  /** Notifications of those since the last turn of yours: what Claude Code would wake to tell about. */
  private hushedNotes = 0;
  /**
    What came while no turn ran: a background task's word, or the start of a turn Claude Code began
    by itself about it. Held for that turn once the runtime runs it, or for your next turn.
  */
  private idle: SDKMessage[] = [];
  /** A turn Claude Code began by itself, offered to the runtime and not run yet; or one for an agent's ask alone, until its main thread begins one (`began`). */
  private waking: { pending: boolean; began: boolean } | null = null;
  /** The running turn is one Claude Code began by itself: no message of ours ends it. */
  private woke = false;
  /** A stopped turn we let go of before Claude Code said it ended: what's left of it is dropped. */
  private draining = false;
  /** Claude Code echoes our messages' ids on its results; once seen, a result that echoes none and came from elsewhere isn't ours. */
  private echoes = false;
  /** The images and PDFs this conversation holds so far, against what Claude reads in one. */
  private budget = { bytes: 0, pages: 0 };
  /** The task list (TaskCreate and friends), kept across turns. */
  private taskList: TaskList = new Map();
  /** A running command's output, read from the file Claude Code writes it to, by its tool call. */
  private tails = new Map<string, { timer?: NodeJS.Timeout; file?: string; offset: number; text: string; tries: number; decoder: StringDecoder }>();
  /** The notice an API retry or a compaction updates in place while it lasts. */
  private retryKey: string | null = null;
  private compactKey: string | null = null;
  /** The turn is a /compact of the person's, so a compaction in it is the one they asked for. */
  private compactAsked = false;
  /** Claude Code is compacting the conversation mid-turn (its status "compacting", till its next status other than "requesting"). */
  private compacting = false;
  /**
    Steers sent as "next" (while compacting) that no result has answered. One Claude Code didn't read before the turn's end it runs
    as a turn of its own after it, with no queued turn counted in the result: that turn is yours, your follow-up its prompt.
  */
  private queued = new Set<string>();
  /** This turn's steers that no result has answered, by id: a Stop takes back those Claude Code hasn't read (drive). */
  private steers = new Map<string, string>();
  /** What you sent that Claude Code never got, as Stop came first: it goes in front of your next message, once (unsent.ts). */
  private unsent: string | undefined;
  /** Why the sign-in failed, said when the turn ends. */
  private authFailure: string | undefined;
  /** What this turn was told before its result of a refusal (model_refusal_no_fallback's words) or an overload (an assistant error): read when it ends (whyOf). */
  private failedHow: { refused?: string; overloaded?: boolean } = {};
  /** The connections being handed to Claude Code, waited on before a turn's message goes so their tools are there for it. */
  private linking: Promise<string[]> | null = null;
  /** The session a transcript was opened on, until what it holds of images and PDFs is counted. */
  private uncounted: string | undefined;
  /** Whether Claude Code's own record of the task list has been read, once per session. */
  private tasksRead = false;
  /** The message a compaction ended on: what's still reported about it is from before. */
  private stale: string | null = null;
  /** Folders your attachments were saved in, outside the project, where reading them would ask. */
  private attached = new Set<string>();
  /** Asks made while a turn Claude Code began waits to run: each gets that turn's sink, or null if it never does. */
  private holds = new Set<(sink: TurnSink | null) => void>();
  /** Asks of Claude Code's not answered yet, a step's or a server's form (counted). */
  private asks = 0;
  /** The turn has nothing of Claude Code's main thread left to wait for: it ends once those asks are answered (over). */
  private ends = false;
  /** Steps of agents just answered in such a turn, by call: it ends once their results are here (counted). */
  private landing = new Map<string, () => void>();
  /** An effort update() couldn't apply: the next turn calls it again. */
  private owed = false;
  /** What the next turn says about that: nothing runs when update() does, so there's no turn to say it on then. */
  private owedNote: string | null = null;
  /** It was asked for something that lives in its process with no task to show for it (OUTLIVES): from then on it's never closed for idleness. */
  private lasting = false;
  /** What of the project's own Claude settings its process was started without (claude-trust.ts), null when nothing. */
  private holding: ProjectHolds | null = null;
  /** Its process was started without the project's own files at all (claude-trust.ts, leftOut): below Full, in any folder you haven't trusted. */
  private without = false;
  /** The processes whose hooks are switched off, each with whether Claude Code took it (hooksOff). */
  private unhooked = new WeakMap<Query, Promise<boolean>>();
  /** A process that ends for its level going down (update): its hooks stay off, whatever its files say. */
  private leaving: Query | null = null;
  /** The watch on the files the folder's trust covers, from the first process that loaded them to this session's close. */
  private unwatch: (() => void) | undefined;
  /** The wall round its shell, for the process it runs now (wall.ts), and whether that process has your own sandbox switched off for it. */
  private wall?: Wall;
  private boxed = false;
  /** The folder its shell stood in as each step came (holdStep), so what is judged after it is judged from there. */
  private stoodIn = new Map<string, string>();
  /** The held project's own ask rules, told in the flag settings (claude-trust.ts): a person answers those, as any ask rule of a settings file. */
  private heldAsks: string[] = [];
  /** The turn whose result ended it, while its sink is let go of: what comes after its result (a suggestion) is said with no turn open. */
  private answered: TurnSink | null = null;
  /** Whether this session asked to trust the project's own Claude settings: once a session. */
  private trustAsked = false;

  constructor(o: OpenOptions) {
    this.o = o;
    this.access = o.access;
    this.noAuto = Boolean(o.noAuto);
    this.path = which("claude", o.env);
    this.uncounted = o.resume;
    for (const dir of o.dirs ?? []) this.attached.add(dir);
  }

  /** Its process was started with its reading tools alone (OFFERED_TO_READ). */
  private readers = false;
  /** On its way to Read only, in the middle of a turn (setAccess). */
  private lowering = false;
  /** The steps holdStep took from Claude Code whose ask hasn't come yet (ruleCaught). */
  private heldSteps = new Set<string>();
  /** Whether it only looks now: at Read only, on its way there, and in a side chat at any level. */
  private onlyLooks() {
    return this.access === "read" || this.lowering || Boolean(this.o.side);
  }
  /** Whether a skill's own text may run no command as it loads, for a level: at Read only and in a side chat. */
  private skillsStill(access: Access) {
    return access === "read" || Boolean(this.o.side);
  }

  /** The permission mode Claude Code runs in for a level, in this kind of session. */
  private mode(access: Access): PermissionMode {
    return this.o.side || this.o.chat || (access === "read" && planless(this.o)) ? "default" : modeOf(access, this.noAuto);
  }

  /** Whether its commands run behind the system's wall now, which holdStep puts up before each. */
  private walled() {
    return Boolean(this.wall) && wallKind() !== "none" && this.onlyLooks();
  }

  /** Whether a step of this session is one Read only leaves to Claude Code's own rules (readStep). */
  private readsAt(name: string, input: Record<string, unknown>, cwd = this.o.cwd) {
    return readStep(name, input, { cwd, walled: this.walled(), ...(this.o.side || planless(this.o) ? {} : { plan: (path) => planFile(path, this.o.env, this.o.cwd) }), apart: (kind) => agentApart(kind, this.o), own: (to) => this.isCrew(to) });
  }

  /**
    At Full, a message from another Claude session waits and isn't acted on. Claude Code delivers one between two sessions that both ask
    or both don't, and holds the rest back by itself; but Liner Code's Full runs in a mode it takes for one that asks, so a message from a
    session at Manual, or one in a terminal, was acted on there with nobody asked (2.1.358, seen). At every other level its own rule and
    your setting stand. Told to the running process and not as it starts, since what is given there can't be taken back (null leaves it as
    it was, 2.1.358), and this goes with the level. Where you refuse such messages outright, that is stricter and stays; a project's
    refusal holds over this by itself. Its agents' words to each other aren't such messages.
  */
  private async peersWait(q: Query, wait: boolean) {
    if (wait && field(readJson(join(configDir(this.o.env, this.o.cwd), "settings.json")), "crossSessionInbound") === "refuse") return;
    await q.applyFlagSettings({ crossSessionInbound: wait ? "hold" : null });
  }

  /** Whether a message goes to an agent of this session's. Any other name may be another session's, which picks its own. */
  private isCrew(to: unknown) {
    return typeof to === "string" && this.crew.has(to);
  }

  /**
    At Read only, and in a side chat at any level, a step that readStep doesn't know to only read is made to ask, which brings it to
    Liner Code (canUseTool): it refuses the step, or asks you. Claude Code runs this for each tool call, its agents' too, before it
    looks at allow rules, its sandbox's own yes or its safety check, so none of those answers first (each tried on 2.1.354). It
    isn't run for what a skill's own text runs as it loads, which is switched off apart (skillsStill), nor for hooks and servers of
    your own, which are yours. What readStep lets by is still judged by Claude Code's own rules.
  */
  private async holdStep(input: HookInput): Promise<HookJSONOutput> {
    if (input.hook_event_name !== "PreToolUse") return {};
    // The folder its shell stands in now, which a cd of an earlier step may have moved.
    const cwd = input.cwd || this.o.cwd;
    this.stoodIn.set(input.tool_use_id, cwd);
    if (this.stoodIn.size > 200) this.stoodIn.delete(this.stoodIn.keys().next().value!);
    // Refused before it is read: once a PDF is in the conversation, a service that takes none refuses every message after it too.
    if (this.o.bareApi && input.tool_name === "Read" && /\.pdf$/i.test(String((input.tool_input as { file_path?: unknown } | undefined)?.file_path ?? "")))
      return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: NO_PDF } };
    if (!this.onlyLooks()) {
      // Another Claude session on this computer takes the message as a request and works on it at its own level, with nobody asked at either
      // end: a session at Manual had one at Full run a command (2.1.358, seen). "main" is an agent's own way to answer who sent it.
      const to = (input.tool_input as { to?: unknown } | undefined)?.to;
      if (input.tool_name === "SendMessage" && this.access !== "full" && !this.isCrew(to) && !(to === "main" && input.agent_id !== undefined)) {
        this.heldSteps.add(input.tool_use_id);
        return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: OTHER_SESSION } };
      }
      if (!this.keyAtAuto(input.tool_name, (input.tool_input ?? {}) as Record<string, unknown>, cwd)) return {};
      this.heldSteps.add(input.tool_use_id);
      return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "Auto in Liner Code leaves reading a key to the person." } };
    }
    // No command runs there without the wall, one that reads as only reading neither.
    if (WALLED.has(input.tool_name) && wallKind() !== "none") {
      const up = this.wall?.still(true);
      const other = up && (this.pastWall || ![this.wall!.shell, undefined].includes(await usesShell(this.q)));
      if (!up || other) return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: other ? OTHER_SHELL : NO_WALL } };
    }
    const step = (input.tool_input && typeof input.tool_input === "object" ? input.tool_input : {}) as Record<string, unknown>;
    // A bot's chat reads only what the person attached, and refuses any other read here: a rule of the person's own that lets Claude Code read
    // answers before canUseTool is asked, and what their servers offer to read needs no yes at all.
    const reads = input.tool_name === "Read" ? !this.isAttached(step.file_path) && !this.ownAnswer(step.file_path) : MCP_READS.includes(input.tool_name);
    if (this.o.chat && reads) return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: chatOnly(this.o.seat ? "seat" : this.o.room, "step") } };
    if (this.readsAt(input.tool_name, step, cwd)) return {};
    this.heldSteps.add(input.tool_use_id);
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "This session is Read only in Liner Code." } };
  }

  /**
    A step at Auto that reaches a key outside the project, which Auto leaves to you on every tool (runtime.ts autoLets). Claude Code's own
    auto mode asked nobody: its Read goes anywhere, and its safety check isn't shown it (2.1.357: ~/.ssh/id_ed25519 went to the model). A
    key of the project's own (its .env, a test's .pem) is its work and reads as before, as on Codex.
  */
  private keyAtAuto(name: string, input: Record<string, unknown>, cwd: string) {
    if (this.access !== "auto") return false;
    const far = (path: string) => {
      const full = resolve(cwd, path.replace(/^~(?=$|[\\/])/, homedir()));
      let real = full;
      try {
        real = realpathSync(full);
      } catch {
        // Not there, or not to be seen: judged by its name.
      }
      return [full, real].some((x) => keyPlace(x) || secretFile(x)) && !inFolder(this.o.cwd, full);
    };
    // A word of a command that is one name is judged by where it is, as the shell fills in home and the folder it stands in; one that holds
    // more (a script handed to a shell, a substitution) by its letters, where they name a place and not only a file.
    const names = (word: string) => {
      const w = word.replace(/["']/g, "").replace(/^-[\w-]+=/, "").replace(/^(?:~|\$HOME|\$\{HOME\})(?=$|\/)/, homedir()).replace(/^\$(?:PWD|\{PWD\})(?=$|\/)/, cwd);
      const one = /^[\w./@+*?\\-]*$/.test(w) || (/^[\w./@+ -]*$/.test(w) && existsSync(resolve(cwd, w)));
      return (!one && /[/~$\\]/.test(w) && keyPlace(w)) || (one && (keyPlace(w) || (!/[*?\\]/.test(w) && secretFile(w))) && leaves(w, cwd, [this.o.cwd]));
    };
    if (SHELLS.has(name)) return typeof input.command === "string" && (shellWords(input.command).some(names) || reachesKeys(input.command, cwd, this.o.cwd));
    if (!["Read", "NotebookRead", "Grep", "Glob", "LS"].includes(name)) return false;
    // A search of home, or of a folder it is in, prints lines of the keys there.
    if (name === "Grep" && typeof input.path === "string" && inFolder(resolve(cwd, input.path.replace(/^~(?=$|[\\/])/, homedir())), homedir()) && !inFolder(this.o.cwd, homedir())) return true;
    return [input.file_path, input.notebook_path, input.path, name === "Glob" ? input.pattern : undefined].some((x) => typeof x === "string" && x !== "" && far(x));
  }

  /** A command ran at Read only and didn't come through the wall's script, whatever Claude Code said of its shell: no other runs there. */
  private pastWall = false;
  private async ranStep(input: HookInput): Promise<HookJSONOutput> {
    if ((input.hook_event_name !== "PostToolUse" && input.hook_event_name !== "PostToolUseFailure") || input.tool_name !== "Bash" || !this.walled()) return {};
    const { wall } = this;
    // One sent to the background is done with before its shell has begun.
    for (let i = 0; i < 20 && !wall!.ran(); i++) await new Promise((r) => setTimeout(r, 50));
    if (wall === this.wall && !wall!.ran()) this.pastWall = true;
    return {};
  }

  private start() {
    // Closed (a stop and a close while a turn waited on the start): a process now would be nobody's.
    if (this.closed) throw new Error("This Claude Code session was closed.");
    const o = this.o;
    // Claude Code can't start in a folder that's gone, and the SDK takes that for a missing program ("does not match this system's libc").
    if (!existsSync(o.cwd)) throw new Error(`This session's folder isn't there any more: ${o.cwd}`);
    // Just a model, for an app: no built-in tools, no settings (and so no hooks, plugins or servers of yours), none of Liner's, its own short prompt.
    // Read denied too: with no tools at all, Claude Code still reads a file or lists a folder an @path in the prompt names.
    // Sealed (a Specialist scan): Liner's own server alone, and none of your settings files (so no hooks, plugins or CLAUDE.md),
    // skills, MCP servers or subagents; the Skill tool refused too.
    // What a side chat, a sidekick or a scan may not use, said once for both lists below.
    const botLike = Boolean(o.chat || o.botWork);
    const denied = [...new Set([...(o.chat ? CHAT_DENIED : o.side ? SIDE_DENIED : o.sidekick ? HELPER_DENIED : o.swarm ? LEAD_DENIED : []), ...(o.scan ? SCAN_DENIED : []), ...(botLike ? BOT_DENIED : []), ...(o.bareApi ? ["WebSearch"] : [])])];
    const sealed: Partial<Options> = o.sealed && !o.plain ? { settingSources: [], skills: [], plugins: [], strictMcpConfig: true, agents: undefined, disallowedTools: [...new Set([...denied, "Skill"])] } : {};
    const plain: Partial<Options> = o.plain ? { tools: [], settingSources: [], settings: { permissions: { deny: PLAIN_DENIED } }, mcpServers: undefined, agents: undefined, permissionMode: "default", disallowedTools: ["mcp__*"], systemPrompt: o.soul, thinking: { type: "disabled" } } : {};
    // Below Full, the project's own hooks and .mcp.json servers wait for you to trust the folder (claude-trust.ts). Sealed and
    // plain sessions read no settings files at all.
    const holds = o.sealed || o.plain ? null : heldIn(o.cwd, this.access === "full", o.dirs);
    this.holding = holds;
    // Whatever was found, none of a folder's own files are read below Full until you trust it.
    this.without = !o.sealed && !o.plain && leftOut(o.cwd, this.access === "full", o.dirs);
    const value = randomUUID();
    // Its file too, named for the same value (exec.ts sweepMarks), which a dead engine's next one finds it by.
    const own: Own = { mark: { name: RUN_ENV, value, file: process.platform === "win32" ? undefined : markFile("run", value) } };
    // A marker of this process's own, which all it starts inherits: one that never answers Stop is ended with all of it (cut).
    const wall = o.plain ? undefined : makeWall(o.env, o.cwd, o.home ?? "");
    own.wall = this.wall = wall;
    this.pastWall = false;
    // One that can't stand refuses each command as it comes (holdStep).
    wall?.still(this.onlyLooks());
    // Your own sandbox can't stand inside the wall, nor the wall in it: at Read only it is off, and what it keeps from being read the wall keeps (wall.ts).
    this.boxed = Boolean(wall) && wallKind() !== "none" && ownSandbox(o.env, this.without ? undefined : o.cwd).on;
    // git is told what not to run by the wall's shell, and only while it stands, so your own commits keep their hooks and signature at
    // every other level. With no such shell (Windows) it is told once, here: all of it only where the level never rises.
    const env = { ...o.env, ...o.secrets, CLAUDE_AGENT_SDK_CLIENT_APP: `liner-code/${VERSION}`, [RUN_ENV]: own.mark.value, ...(botLike ? BOT_ENV_OFF : {}),
      // Only a model: Claude Code otherwise asks it twice more with the same words, to name a session nobody opens (2.1.357, seen).
      ...(o.plain ? { CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1" } : {}), ...(wall ? { CLAUDE_CODE_SHELL: wall.shell } : this.access === "read" ? stillGit(o.env, !planless(o), o.cwd) : {}) };
    // Left out: none of the project's settings are read, and what they say closer goes in here (claude-trust.ts).
    const closer = this.without ? closerOf(o.cwd) : { deny: [], ask: [], autoOff: false };
    this.heldAsks = closer.ask;
    // Its shell in the flag settings too, which stand over the variables your own settings set.
    const vars = this.ownVars();
    const bots: Settings = botLike ? { skillOverrides: Object.fromEntries(BOT_SKILLS_OFF.map((s) => [s, "off" as const])) } : {};
    this.readers = this.access === "read" && planless(o);
    const options: Options = {
      cwd: o.cwd,
      additionalDirectories: o.dirs?.length ? o.dirs : undefined,
      model: o.model || undefined,
      effort: sdkEffort(o.effort),
      // Ultracode: standing multi-agent workflows on top of extra high effort. Liner Code's own ask rules (LINER_ASKS), and what
      // the project's settings say closer while they're held back (claude-trust.ts). And Read only's plan mode never gives a
      // command to Claude Code's own safety check, which let `echo x > a.txt` go ahead there with no ask (2.1.354, seen): these
      // settings come before the person's and the project's, so neither turns it back on. Nor does a skill's own text run commands
      // as it loads there (!`…` in it): those pass every rule and hook of Claude Code's by (2.1.354, seen).
      // Fast only as this session has it on: Claude Code run by an app takes it from here alone, never from the person's own settings (2.1.358, seen).
      settings: { ...(o.effort === "ultracode" ? { ultracode: true } : {}), ...(o.fast ? { fastMode: true } : {}), ...(closer.autoOff ? { disableAutoMode: "disable" as const } : {}), ...bots, ...(Object.keys(vars).length ? { env: vars } : {}), ...(this.boxed && this.onlyLooks() ? { sandbox: { enabled: false } } : {}), useAutoModeDuringPlan: false, disableSkillShellExecution: this.skillsStill(this.access), permissions: { ask: [...LINER_ASKS, ...closer.ask], deny: [...worktreesOff(Boolean(o.resume)), ...closer.deny] } },
      thinking: { type: "adaptive", display: "summarized" },
      permissionMode: this.mode(this.access),
      tools: this.readers ? OFFERED_TO_READ : undefined,
      // Read only's own hold, whatever Claude Code would let by there (holdStep). Not for just a model, which has no tools.
      hooks: o.plain ? undefined : { PreToolUse: [{ hooks: [(input) => this.holdStep(input)] }], ...(wall && wallKind() !== "none" ? { PostToolUse: [{ matcher: "Bash", hooks: [(input) => this.ranStep(input)] }], PostToolUseFailure: [{ matcher: "Bash", hooks: [(input) => this.ranStep(input)] }] } : {}) },
      disallowedTools: denied.length ? denied : undefined,
      includePartialMessages: true,
      agents: o.subagents && Object.keys(o.subagents).length ? o.subagents : undefined,
      resume: o.resume,
      forkSession: o.fork || undefined,
      // A one-off read leaves no transcript to turn up in Bring in.
      persistSession: o.ephemeral ? false : undefined,
      settingSources: this.without ? ["user"] : ["user", "project", "local"],
      // Told anew each time it starts: Claude Code keeps what a conversation was told at its first message and passes over other words later
      // (2.1.357, seen), so a sidekick, a secret's name or the app's language that came after that never reached its model.
      systemPrompt: { type: "preset", preset: "claude_code", append: [o.soul, this.without ? projectWords(o.cwd) : ""].filter(Boolean).join("\n\n") || undefined, snapshot: false },
      // A message you might send next, after each turn, for the empty message box: Claude Code's own switches still turn it off
      // (CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION, promptSuggestionEnabled in its settings). Not where no message box waits for it.
      promptSuggestions: o.plain || o.side || o.chat || o.sidekick || o.swarm || o.scan || o.ephemeral || o.sealed ? undefined : true,
      env,
      permissionPrompts: "host",
      pathToClaudeCodeExecutable: sdkPath(this.path) ?? undefined,
      mcpServers: o.mcp ? claudeMcp(o) : undefined,
      // A bot's chat has Liner Code's own server and no other: the person's were started for it and named to its model, which may call none.
      ...(o.chat ? { strictMcpConfig: true } : {}),
      canUseTool: async (name, input, ask) => {
        const { signal, toolUseID, decisionReason, suppressAlwaysAllowRule, mcpServer } = ask;
        // An agent in the background, as Claude Code sends each unless told not to (2.1.358), works on after the turn that sent it, and
        // its steps are asked about as ever: what needs nobody is answered with no turn open, and what needs you gets one (wakeSink).
        // Both were refused with "The turn has ended.", at Full too. A step of the main thread waits for its own turn. What you stopped
        // gets no answer but that.
        const far = ask.agentID !== undefined;
        let sink = this.sink ?? (far ? null : await this.wakeSink(signal));
        if (!sink && (!far || this.draining || this.closed || this.hushed.has(ask.agentID!))) return { behavior: "deny", message: "The turn has ended." };
        // Just a model has no tools; should one turn up all the same, it's never used.
        if (o.plain) return { behavior: "deny", message: "You have no tools here: answer from what you were given." };
        // Your own ask rule wants a person's answer, whatever would answer for you here (the SDK says so of
        // hosts that approve by themselves).
        const forced = await this.ruleCaught(name, input, ask);
        // Liner Code's own tools are allowed here without a card. Most only reach this session's Browser, the Simulator, its timeline, or read Liner Design's canvas. Those that write (design_frame, design_node with html, design_built) only write inside .liner/designs/ of this folder, on a canvas the person is watching, with a copy kept each turn to go back to; the engine refuses them in a session that only reads (Read only, a side chat: plan mode and Codex's read-only sandbox are how those run), whatever the tool. design_picture, which spends money, asks on its own card.
        if (name.startsWith("mcp__liner__") && !forced && handedOver(mcpServer?.source)) return { behavior: "allow", updatedInput: input };
        // A bot's chat only talks: the files the person attached are all it reads, whatever its level would let by.
        if (o.chat) {
          if (name === "Read" && !forced && this.isAttached(input.file_path)) return { behavior: "allow", updatedInput: input };
          return { behavior: "deny", message: chatOnly(o.seat ? "seat" : o.room, "step") };
        }
        // The agent asks you to choose: shown as a question card, answered in its input.
        if (name === "AskUserQuestion" && Array.isArray(input.questions)) {
          sink ??= await this.wakeSink(signal, true);
          if (!sink) return { behavior: "deny", message: "The turn has ended." };
          const questions = (input.questions as { question: string; header?: string; options?: { label: string; description?: string }[]; multiSelect?: boolean }[]).map((q) => ({
            question: q.question,
            header: q.header,
            multiSelect: q.multiSelect,
            options: (q.options ?? []).map((o, i) => ({ label: o.label, description: o.description, suggested: i === 0 && /recommend/i.test(o.label + (o.description ?? "")) })),
          }));
          const answers = await sink.ask(questions, signal).catch(() => null);
          if (!answers) return { behavior: "deny", message: "The user skipped these questions. Carry on with your best judgement and say what you assumed." };
          return { behavior: "allow", updatedInput: { ...input, answers } };
        }
        // A plan, at the end of plan mode: shown to approve.
        if (name === "ExitPlanMode") {
          sink ??= await this.wakeSink(signal, true);
          if (!sink) return { behavior: "deny", message: "The turn has ended." };
          const plan = String(input.plan ?? "").trim() ? String(input.plan) : await this.planSaid();
          const title = planTitle(plan);
          const answer = await sink.propose(title, plan, signal).catch((): { approve: boolean; note?: string; plan?: string } => ({ approve: false }));
          if (!answer.approve) return { behavior: "deny", message: answer.note ? `Change the plan: ${answer.note}` : "The user didn't approve the plan. Ask what to change." };
          // A plan from Read only goes on at Auto, as its thread does (Runtime.answerProposal). One Claude Code planned on its own
          // (EnterPlanMode) at another level goes back to that level, never raised or lowered by the plan.
          if (this.access === "read") this.access = this.o.access = "auto";
          this.wall?.still(this.onlyLooks());
          void this.q?.setPermissionMode(this.mode(this.access)).catch(() => {});
          // The plan as you left it: you may have edited its steps before approving.
          return { behavior: "allow", updatedInput: { ...input, plan: answer.plan ?? input.plan } };
        }
        // A skill is words to follow: at Read only its own commands don't run as it loads (skillsStill) and each step it leads to
        // comes here by itself, so reading one asks nobody.
        if (name === "Skill" && !forced && (this.access === "read" || this.o.side)) return { behavior: "allow", updatedInput: input };
        // What you attached is yours to read, though it's saved outside the project.
        if (name === "Read" && !forced && this.isAttached(input.file_path)) return { behavior: "allow", updatedInput: input };
        const command = typeof input.command === "string" ? input.command : "";
        const stood = this.stoodIn.get(toolUseID) ?? o.cwd;
        // Full access acts, except where the guard says the step can't be undone. Never in a side chat, which only reads at any level.
        if (this.access === "full" && !this.lowering && !this.o.side && !forced && !(this.o.guard && isDestructive(command))) return { behavior: "allow", updatedInput: input };
        if (name === "Monitor" && this.access === "read" && !this.o.side) return { behavior: "deny", message: NO_MONITOR };
        // Refused by the level alone, so no turn is opened to say so.
        if (!sink && this.access === "read" && !this.o.side && !name.startsWith("mcp__") && !this.readsAt(name, input, stood)) return { behavior: "deny", message: READ_ONLY };
        sink ??= await this.wakeSink(signal, true);
        if (!sink) return { behavior: "deny", message: "The turn has ended." };
        // A monitor of a web address has no command: it isn't one to rate or to name a rule by.
        const kind = name === "Monitor" && !command ? "other" : kindOf(name);
        const { title, path } = titleOf(name, input, o.cwd);
        const fields: { label: string; value: string }[] = [];
        if (command) fields.push({ label: "Command", value: command });
        if (path) fields.push({ label: "File", value: path });
        // A search names its folder as a file field too, so Auto can tell where it reads (runtime.ts, autoLets).
        else if ((name === "Grep" || name === "Glob" || name === "LS") && typeof input.path === "string" && input.path) fields.push({ label: "File", value: input.path });
        if (typeof input.url === "string") fields.push({ label: "URL", value: input.url });
        if (name === "SendMessage") fields.push({ label: "To", value: String(input.to ?? "") }, { label: "Message", value: String(input.message ?? "") });
        if (!fields.length) fields.push({ label: "Input", value: short(JSON.stringify(input), 240) });
        fields.push({ label: "Runs in", value: o.cwd });
        // Why Claude Code asks, which can carry its terminal's colours.
        const reason = stripVTControlCharacters(decisionReason ?? "").trim();
        const answer = await sink.approve(
          {
            key: toolUseID,
            tool: name,
            // A command's own description reads as the ask ("Write the note and commit it"); the command is in its field.
            title: kind === "exec" ? (typeof input.description === "string" && input.description.trim() ? short(input.description.charAt(0).toUpperCase() + input.description.slice(1), 70) : `Run ${short(command, 60)}`) : title,
            description: [typeof input.description === "string" && kind !== "exec" ? input.description : "", reason].filter(Boolean).join("\n\n") || undefined,
            // High, so no Reviewer, Auto or routine answers for you; no rule, so no "don't ask again" does.
            risk: forced ? "high" : kind === "exec" ? commandRisk(command) : kind === "edit" || kind === "write" ? "low" : "medium",
            fields,
            rule: forced || suppressAlwaysAllowRule ? undefined : kind === "exec" ? ruleFor(command) : kind === "edit" || kind === "write" ? "Edit" : name,
            // Its Auto can't run here, so nothing has read this step: Liner Code lets a routine command through at Auto (risk.ts, routine).
            unjudged: Boolean(this.noAuto),
            // Bash's own `description`: what the model says the command does.
            ...(kind === "exec" && saysOf(input.description) ? { says: saysOf(input.description) } : {}),
            // Claude Code's own web tools, by their exact names: an MCP server's tools are mcp__server__tool.
            // At Read only a step of its own that isn't known to only read is refused, not offered on a card (runtime.ts readForbids).
            ...(!name.startsWith("mcp__") && !this.readsAt(name, input, stood) ? { changes: true as const } : {}),
            ...(kind === "exec" && WALLED.has(name) && this.walled() ? { walled: true as const } : {}),
            ...(stood !== o.cwd ? { cwd: stood } : {}),
            ...(name === "WebSearch" ? { web: "web search" as const } : name === "WebFetch" ? { web: "web fetch" as const } : {}),
          },
          signal,
        );
        // Refused by the level with no card (Read only): its own sentence, as it is. (answer.level)
        // In a side chat the yes to a command that may write is yours, given on its card: that one runs outside the wall, once.
        const past = answer.allow && kind === "exec" && WALLED.has(name) && this.onlyLooks() && wallKind() !== "none" && !onlyReads(command, stood, undefined, { walled: true }) ? this.wall?.yes(command) : undefined;
        return answer.allow ? { behavior: "allow", updatedInput: past === undefined ? input : { ...input, command: past } } : { behavior: "deny", message: answer.level && answer.reason ? answer.reason : answer.reason ? `The user said no, and asks instead: ${answer.reason}` : "The user said no to this step." };
      },
      onElicitation: (request, { signal }) => this.elicit(request, signal),
      // Its pid, for a cut: the SDK says it as it spawns (claude-agent-sdk 0.3.310, not in its types). Without it the marker alone finds it.
      ...({ onProcessSpawned: (pid: number) => void (own.pid = pid) } as unknown as Partial<Options>),
      // Started holding its marker file, which the SDK's own spawn can't hand it (spawnMarked).
      ...(own.mark.file ? { spawnClaudeCodeProcess: (s: SpawnOptions) => spawnMarked(s, own) } : {}),
      ...sealed,
      ...plain,
    };
    const { canUseTool: decide, onElicitation: form } = options;
    options.canUseTool = (name, input, ask) => {
      this.decided.add(ask.toolUseID);
      return this.counted(ask.toolUseID, () => decide!(name, input, ask));
    };
    options.onElicitation = (request, how) => this.counted(undefined, () => form!(request, how));
    this.seen = o.resume ? null : { input: 0, output: 0, cache: 0, cost: 0 };
    this.asked = options.permissionMode;
    this.q = sdk.query({ prompt: this.inbox, options });
    this.marks.set(this.q, own);
    this.owns.push(own);
    if (this.access === "full" && !o.plain) void this.peersWait(this.q, true).catch(() => {});
    if (!this.watch && process.platform !== "win32") {
      this.watch = setInterval(() => void this.look(), claudeLooks.every);
      this.watch.unref();
    }
    void this.pump(this.q);
    if (!this.without && !o.sealed && !o.plain) this.unwatch ??= watchTrust(o.cwd, o.dirs ?? [], () => this.trustMoved());
    // The connections go over stdin rather than on the command line with `liner`, where any program
    // on this Mac could read their keys: the SDK writes `mcpServers` as --mcp-config,
    // so they're handed over with setMcpServers once query() returns.
    if (o.connections?.length && !o.plain && !o.sealed) {
      this.linking = this.link(this.q);
      // A resume that fails first never reaches the turn that waits on this.
      this.linking.catch(() => {});
    }
  }

  /**
    Did your own ask rule catch this step? Claude Code says so with `matchedAskRule` when the tool
    made its own ask, and otherwise with a decision reason of type "rule", which the SDK passes on
    but leaves out of its types. Any other type can come with no rule of yours at all (a command it
    can't call safe, a path outside the project), and Full access would then ask about each of
    them, so none counts by itself: a command is read against your rules instead. When Claude Code
    can't list them, a compound command comes to you, the one answer that can hide a rule, and so
    does a step a rule caught though the rule was told as Liner Code's: with the same words as one
    of yours (Bash(rm:*)), Claude Code may name either, and with no list it can't be told apart.
  */
  private async ruleCaught(name: string, input: Record<string, unknown>, ask: { matchedAskRule?: { source?: string }; toolUseID?: string }) {
    const said = (ask as { decisionReasonType?: string }).decisionReasonType;
    // Liner Code's own hold at Read only is a hook too (holdStep), and no rule of yours: yours are read against the command below.
    const type = said === "hook" && ask.toolUseID !== undefined && this.heldSteps.delete(ask.toolUseID) ? undefined : said;
    const byRule = ask.matchedAskRule !== undefined || type === "rule";
    // Liner Code's own (LINER_ASKS, in the flag settings) only hand the step over: then yours are read as for any other command, and
    // the level answers the rest.
    const ours = linerAsk(name, input.command) && (ask.matchedAskRule === undefined || ask.matchedAskRule.source === "flagSettings");
    // A hook of yours that says ask is a rule of yours too.
    if (type === "hook" || (!ours && byRule)) return true;
    if (typeof input.command !== "string") return false;
    const rules = await this.askRules();
    return rules ? rules.includes(name) || askRuleNames(rules, ruledAs(name), input.command) : byRule || type === "subcommandResults";
  }

  /** Your ask rules as Claude Code holds them now, from every settings file but the flag settings, Liner Code's own (LINER_ASKS), and a held project's (heldAsks); null when it can't say (one too old to, or that doesn't answer). */
  private async askRules(): Promise<string[] | null> {
    const q = this.q as unknown as { listPermissionRules?: () => Promise<{ state: { rules: SDKPermissionRuleEntry[] } }> } | null;
    let timer: NodeJS.Timeout | undefined;
    try {
      const listed = await Promise.race([q?.listPermissionRules?.(), new Promise<undefined>((r) => (timer = setTimeout(() => r(undefined), waits.rules)))]);
      return listed ? listed.state.rules.flatMap((r) => (r.behavior === "ask" && !r.notInEffect && r.source !== "flagSettings" ? [r.rule] : [])).concat(this.heldAsks) : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
    A turn Claude Code began by itself can ask for a tool while the runtime is still setting that
    turn up, which takes a git snapshot: the ask waits for it, and shows on it.
    The SDK hands an ask over ahead of the messages
    before it, so the words that begin the turn get a moment to arrive. No sink comes when nothing is about to run, unless
    `offer`: an agent in the background asks with no turn of yours open, and a turn is opened for the ask alone.
  */
  private async wakeSink(signal: AbortSignal, offer = false): Promise<TurnSink | null> {
    if (!this.waking) await new Promise((r) => setTimeout(r, 50));
    if (this.sink || signal.aborted || (!this.waking && (!offer || this.draining || this.closed))) return this.sink;
    return new Promise((done) => {
      const give = (sink: TurnSink | null) => {
        this.holds.delete(give);
        signal.removeEventListener("abort", drop);
        done(sink);
      };
      const drop = () => give(null);
      this.holds.add(give);
      signal.addEventListener("abort", drop, { once: true });
      if (!this.waking && !this.offerTurn("an agent in the background needs your answer", true)) drop();
    });
  }

  /**
    One ask of Claude Code's, counted from when it comes to its answer: a turn doesn't end over an open one (over), or your card would go
    and an agent it left in the background would hear a no nobody gave. In a turn that only waits for such asks, the step answered is
    waited for too, a moment (waits.land), so what it writes is among that turn's changes.
  */
  private async counted<T>(id: string | undefined, ask: () => Promise<T>): Promise<T> {
    this.asks++;
    let left = false;
    const leave = () => {
      if (left) return;
      left = true;
      if (id) this.landing.delete(id);
      if (--this.asks) return;
      if (this.ends) this.finish?.();
      // Offered a turn that nothing waits for any more.
      if (this.waking && !this.waking.began) {
        this.waking.pending = false;
        this.waking = null;
      }
    };
    try {
      return await ask();
    } finally {
      if (this.ends && id && !this.signal?.aborted) {
        this.landing.set(id, leave);
        setTimeout(leave, waits.land).unref();
      } else leave();
    }
  }

  /** Claude Code is done with the turn: it ends, once nothing it asked waits on you any more. */
  private over() {
    this.ends = true;
    if (!this.asks || this.signal?.aborted) this.finish?.();
  }

  /** What Claude wrote right before it asked to leave plan mode with no plan file: it is told to give its plan in its answer then (2.1.358). The words may still be on their way. */
  private async planSaid() {
    await new Promise((r) => setTimeout(r, 50));
    return this.wrote.trim();
  }
  private release(sink: TurnSink | null) {
    for (const give of [...this.holds]) give(sink);
  }

  /**
    An MCP server asks you something in the middle of a tool: choices come as a question card, a
    plain yes as an approval card that only you can answer.
    Anything else (a link to open, a box to fill in) is declined, as no
    handler would. Never null: the SDK reads that as answered elsewhere and leaves the server waiting.
  */
  private async elicit(request: ElicitationRequest, signal: AbortSignal): Promise<ElicitationResult> {
    const form = request.mode === "url" || this.o.plain ? null : formOf(request.requestedSchema, request.displayName ?? request.serverName);
    const sink = form ? (this.sink ?? (await this.wakeSink(signal))) : null;
    if (!form || !sink) return { action: "decline" };
    let content: Record<string, unknown> | null = null;
    if (form.length) {
      const answers = await sink.ask(form.map((f) => f.question), signal, { optional: true, elicited: true }).catch(() => null);
      if (answers) content = Object.fromEntries(form.map((f) => [f.key, f.value(answers[f.question.question] ?? "")]));
    } else {
      const answer = await sink.approve({ tool: `mcp__${request.serverName}`, title: request.message, description: request.description, risk: "high", fields: [{ label: "Asked by", value: request.displayName ?? request.serverName }] }, signal).catch(() => ({ allow: false }));
      if (answer.allow) content = {};
    }
    return signal.aborted ? { action: "cancel" } : content ? { action: "accept", content: content as NonNullable<ElicitationResult["content"]> } : { action: "decline" };
  }

  /** Whether a path is one Claude Code itself wrote for this session: a tool's answer too long for the conversation, which it saves and tells its model to read. */
  private ownAnswer(path: unknown) {
    if (typeof path !== "string" || !isAbsolute(path) || !this.o.resume) return false;
    const [project, session, folder, ...file] = relative(join(configDir(this.o.env, this.o.cwd), "projects"), path).split(sep);
    return Boolean(project) && project !== ".." && session === this.o.resume && folder === "tool-results" && file.length > 0;
  }

  private isAttached(path: unknown) {
    if (typeof path !== "string" || !isAbsolute(path)) return false;
    return [...this.attached].some((dir) => {
      const r = relative(dir, path);
      return Boolean(r) && !outside(r);
    });
  }

  /** How a handover went: what didn't connect, or null when it's still going after a while, or you stopped. */
  private async handed(linking: Promise<string[]>, signal?: AbortSignal): Promise<string[] | null> {
    let timer: NodeJS.Timeout | undefined;
    let off = () => {};
    const waited = new Promise<null>((r) => {
      timer = setTimeout(() => r(null), waits.link);
      const stop = () => r(null);
      signal?.addEventListener("abort", stop, { once: true });
      off = () => signal?.removeEventListener("abort", stop);
    });
    try {
      return await Promise.race([linking, waited]);
    } finally {
      clearTimeout(timer);
      off();
    }
  }
  private stillLinking() {
    return `Still connecting ${(this.o.connections ?? []).map((c) => c.name).join(", ")}: their tools may not be there yet.`;
  }

  /** Hands Claude Code `liner` and the connections; what didn't connect, by name and why. */
  private async link(q: Query) {
    const r = await q.setMcpServers(claudeMcp(this.o, this.o.connections));
    return Object.entries(r.errors).map(([name, why]) => `${name}: ${why}`);
  }

  /**
    The connections changed: Claude Code takes them in place, mid-turn too, and their tools are
    there from its next step. One too old to (no setMcpServers) is reopened for the next turn.
  */
  /** A text about to be cut short, without the person's secrets: half of one is one nothing after this would know. */
  private shown = (s: string) => this.o.hide?.(s) ?? s;

  /**
    A secret allowed mid-turn: Claude Code takes variables into its running process with its settings (over stdin, in memory, seen on
    2.1.354), and its next command has them. Its settings' own variables go again with them, as this replaces that one key. A name
    taken away can't be taken back out of a running process, so that opens a new one.
  */
  async secrets(vars: Record<string, string>) {
    if (Object.keys(this.o.secrets ?? {}).some((n) => !(n in vars))) return false;
    this.o.secrets = vars;
    return this.giveVars();
  }

  /** The variables of Liner Code's own in its flag settings, which stand over those of the person's settings and environment. */
  private ownVars(): Record<string, string> {
    return { ...(this.o.chat || this.o.botWork ? BOT_ENV_OFF : {}), ...(this.wall ? { CLAUDE_CODE_SHELL: this.wall.shell } : {}), ...(this.o.compactAt ? { [WINDOW_VAR]: String(this.o.compactAt) } : {}) };
  }
  /** Hands its running process its variables again, all of them: what is given replaces what was there. False when it didn't take them in time. */
  private giveVars(more: Record<string, string> = {}) {
    if (!this.q) return Promise.resolve(true);
    const late = new Promise<boolean>((done) => setTimeout(() => done(false), 5000).unref());
    return Promise.race([this.q.applyFlagSettings({ env: { ...this.ownVars(), ...this.o.secrets, ...more } }).then(() => true, () => false), late]);
  }

  /**
    Where it compacts by itself, changed as it runs, mid-turn too. Only the variable moves a running Claude Code: its setting
    (autoCompactWindow) is read once, as it starts, and the variable stands over it (2.1.358, seen), so that alone is given. Back
    on Auto it can't be taken away again, only emptied, which reads as none; the person's own goes in its place where they have one.
  */
  async compactsAt(at: number | undefined) {
    const was = this.o.compactAt;
    if (at === was) return true;
    this.o.compactAt = at;
    if (!this.q) return true;
    if (!(await this.giveVars(at ? {} : { [WINDOW_VAR]: this.theirWindow() }))) {
      // Not taken, or not said in time: asked again as the next turn begins (update), unless another was picked meanwhile.
      if (this.o.compactAt === at) this.o.compactAt = was;
      return false;
    }
    // How big a context it works to is another now. Its own size, in a process that started with a pick, it finds as it next asks
    // the model, and says all of the model's window till then (2.1.358, seen): asked for with that answer, not now.
    this.sized = this.window = null;
    if (at && this.mainModel) void this.sizeUp(this.mainModel);
    return true;
  }
  /** The person's own word for the variable: their settings files' (the project's too, where those are read), else their environment's. */
  private theirWindow() {
    const files = [...(this.without || this.o.sealed || this.o.plain ? [] : [join(this.o.cwd, ".claude", "settings.local.json"), join(this.o.cwd, ".claude", "settings.json")]), ...(this.o.sealed || this.o.plain ? [] : [join(configDir(this.o.env, this.o.cwd), "settings.json")])];
    const said = files.map((f) => field(field(readJson(f), "env"), WINDOW_VAR)).find((v) => typeof v === "string" || typeof v === "number");
    return String(said ?? this.o.env[WINDOW_VAR] ?? "");
  }

  async connect(connections: Connection[]) {
    this.o.connections = connections;
    const q = this.q;
    if (!q) return true;
    // A turn that starts meanwhile waits for it too.
    const linking = this.link(q);
    this.linking = linking;
    try {
      // Not for good: Claude Code can stall on this. It may yet land, so the session stays.
      const errors = await this.handed(linking);
      if (!errors) this.sink?.notice(this.stillLinking());
      else if (errors.length) this.sink?.notice(`Didn't connect ${errors.join("; ")}`);
      return true;
    } catch {
      return false;
    } finally {
      if (this.linking === linking) this.linking = null;
    }
  }

  private async pump(q: Query) {
    try {
      for await (const m of q) if (!this.retired.has(q)) this.onMessage(m);
      if (!this.retired.has(q)) this.fail?.(new Error("Claude Code stopped."));
    } catch (e) {
      // What it said on stderr, which the SDK adds to its words only for a process it started itself (spawnMarked), with keys and
      // your home taken out: it goes into the timeline's error and the failures file, which the runtime doesn't scrub.
      const said = this.marks.get(q)?.said?.trim();
      const err = e instanceof Error && said && /^Claude Code process (?:exited|terminated)/.test(e.message) && !e.message.includes(". stderr: ") ? Object.assign(e, { message: `${e.message}. stderr: ${scrub(this.shown(said).slice(-1000), this.o.env)}` }) : e;
      if (!this.retired.has(q)) this.fail?.(err instanceof Error ? err : new Error(String(err)));
    } finally {
      if (this.q === q) this.lost();
      // One left behind ends after the next process has started: the tails are that one's now.
      if (!this.retired.has(q)) for (const id of [...this.tails.keys()]) this.untail(id);
    }
  }

  /**
    Ends a process that never answered Stop's interrupt, and everything it started: its tree, read before anything is ended
    (what it started is the system's once it goes), and all that carries its marker besides (exec.ts markedPids, where `ps`
    reads environments), SIGTERM and then SIGKILL, which a frozen process takes too (exec.ts endAll). The SDK's own close
    reaches the process alone, and a frozen one only at its SIGKILL seven seconds on. What was sent to it, the stopped message
    among it, goes with it, and what it says now is nobody's (retired). The session stays: its next turn resumes the
    conversation (o.resume) in a new process, once this one is gone (cutting), so a message sent meanwhile goes to that one.
  */
  private cut(q: Query) {
    const own = this.marks.get(q);
    const inbox = this.inbox;
    const stale = this.outdated();
    this.retired.add(q);
    this.q = null;
    this.inbox = new Inbox();
    this.tasks.clear();
    this.hushed.clear();
    this.hushedNotes = 0;
    this.idle = [];
    this.draining = false;
    this.endRuns("stopped");
    this.release(null);
    for (const id of [...this.tails.keys()]) this.untail(id);
    const gone = (own ? treeOf(own.pid, own.mark) : Promise.resolve([])).then((tree) => {
      // Let go only now: a process that does read its input ends at its end, and what it started would leave its tree first.
      // One that would run hooks nobody trusts as it ends isn't let go at all: it doesn't answer, so it is only ended.
      if (stale) return endAll(tree).then(() => (inbox.end(), void Promise.resolve(q.return?.(undefined)).catch(() => {})));
      inbox.end();
      void Promise.resolve(q.return?.(undefined)).catch(() => {});
      return endAll(tree);
    });
    const cutting: Promise<void> = gone.then(
      () => void (this.cutting === cutting && (this.cutting = null)),
      () => void (this.cutting === cutting && (this.cutting = null)),
    );
    this.cutting = cutting;
  }

  /** The process is gone. So is what it ran, and the SDK's reader stays on its inbox, where it would take your next message to nobody. */
  private lost(leaving = false) {
    this.q = null;
    if (!leaving) this.inbox.end();
    this.inbox = new Inbox();
    this.tasks.clear();
    this.open.clear();
    this.stopOnStart.clear();
    this.endRuns("failed");
    this.hushed.clear();
    this.hushedNotes = 0;
    this.release(null);
  }

  /** Work Claude Code runs as a task, kept whether or not a turn runs, so Stop and a steer can reach it. */
  private track(m: SDKMessage) {
    if (m.type !== "system") return;
    this.follow(m);
    // Commands and watchers alone: an agent has a row of its own, which says how it stands.
    if (/^(?:task_|background_tasks_)/.test(m.subtype)) this.o.onLeftWork?.([...this.tasks].flatMap(([id, t]) => (t.background && t.type !== "local_agent" && !this.hushed.has(id) ? [t.description || "a command"] : [])));
  }
  private follow(m: Extract<SDKMessage, { type: "system" }>) {
    if (m.subtype === "task_started") {
      this.tasks.set(m.task_id, { description: m.description, toolUseId: m.tool_use_id, type: m.task_type, background: m.is_backgrounded });
      if (m.task_type === "local_agent") {
        this.crew.add(m.task_id);
        // The name its call gave it, which Claude Code finds before another session of that name.
        const name = m.tool_use_id ? this.tools.get(m.tool_use_id)?.input.name : undefined;
        if (typeof name === "string" && name) this.crew.add(name);
      }
      if (m.tool_use_id && this.stopOnStart.delete(m.tool_use_id)) {
        this.hushed.add(m.task_id);
        void this.q?.stopTask(m.task_id).catch(() => {});
      }
    } else if (m.subtype === "task_updated" && m.patch.is_backgrounded !== undefined) {
      const t = this.tasks.get(m.task_id);
      if (t) t.background = m.patch.is_backgrounded;
    } else if (m.subtype === "task_notification") {
      if (this.hushed.has(m.task_id)) this.hushedNotes++;
      const t = this.tasks.get(m.task_id);
      this.tasks.delete(m.task_id);
      // Kept a while after, so its notice can name it.
      if (t) this.ended.set(m.task_id, t);
      if (this.ended.size > 50) this.ended.delete(this.ended.keys().next().value!);
      if (t?.toolUseId) this.untail(t.toolUseId);
    } else if (m.subtype === "background_tasks_changed") {
      // The background roster; tasks it leaves out may still owe a notification, so they're kept.
      for (const x of m.tasks) this.tasks.set(x.task_id, { ...this.tasks.get(x.task_id), description: x.description, type: x.task_type, background: true });
    }
  }

  /**
    A message with no turn running. Claude Code starts a turn of its own when work it left in the
    background finishes; that turn's messages are held, and offered to the runtime as a turn once
    one shows it began: its asking its model after a task ended, its first words, a step, or its result.
    A background task's word alone waits for whichever turn comes next.
  */
  private whileIdle(m: SDKMessage) {
    // Its commands come from Liner Code's own ask (claude.commands), not a session's list.
    if (m.type === "system" && m.subtype === "commands_changed") return;
    // The rest of a turn we let go of after Stop: nothing more of it shows, up to its result.
    if (this.draining) {
      if (m.type === "result") this.draining = false;
      return;
    }
    // An init alone doesn't count: opening a session to resume it may send one before any turn.
    const root = rootWord(m);
    // A background task ended, Claude Code began (init) and asks its model: a turn, though its model may take half a minute over its
    // first word. Waited for, that word came after the work was counted as over, and what the agent found reached no one (2.1.357, seen).
    const asks = m.type === "system" && m.subtype === "status" && m.status === "requesting" && this.idle.some((x) => x.type === "system" && x.subtype === "task_notification") && this.idle.some((x) => x.type === "system" && x.subtype === "init");
    const start = root || asks || (m.type === "result" && m.num_turns > 0);
    const kept = start || m.type === "result" || m.type === "rate_limit_event" || (m.type === "system" && ["init", "task_notification", "api_retry", "status", "compact_boundary", "informational", "model_refusal_fallback", "model_refusal_no_fallback", "local_command_output", "permission_denied"].includes(m.subtype));
    if (!kept) return;
    this.idle.push(m);
    if (start && this.waking) this.waking.began = true;
    if (!start || this.waking) return;
    const notes = this.idle.flatMap((x) => (x.type === "system" && x.subtype === "task_notification" ? [x] : []));
    // Claude Code answering about work you stopped (its notifications came in or after the stopped turn)
    // isn't wanted: that turn stops too, unseen. Not by an
    // interrupt while work you didn't stop still runs: with no turn running, that ends every agent in the
    // background too (claude 2.1.319). The turn is let run and dropped instead.
    if (notes.every((x) => this.hushed.has(x.task_id)) && (notes.length || this.hushedNotes > 0)) {
      if ([...this.tasks.keys()].every((id) => this.hushed.has(id))) void this.q?.interrupt().catch(() => {});
      this.idle = [];
      this.hushedNotes = 0;
      this.draining = m.type !== "result";
      return;
    }
    const how = notes.every((x) => x.status === "stopped") ? "stopped" : "finished";
    this.offerTurn(notes.length ? `${notes.length === 1 ? "a background task" : `${notes.length} background tasks`} ${how}` : undefined);
  }

  /** Offers the runtime a turn of Claude Code's own, or one `forAsk` alone; false with nobody to show it to (a reviewer's one-off read): what came stays for the next turn. */
  private offerTurn(why: string | undefined, forAsk = false) {
    const offer = this.o.wake;
    if (!offer) return false;
    const w = { pending: true, began: !forAsk };
    this.waking = w;
    offer({
      why,
      pending: () => w.pending,
      run: (sink, signal) => {
        if (!w.pending) return Promise.resolve();
        return this.drive(sink, signal, true, () => {}, !w.began);
      },
      cancel: () => {
        if (!w.pending) return;
        w.pending = false;
        this.waking = null;
        // Only an ask waited: there is no turn to interrupt, which would end every agent in the background with it.
        if (!w.began) return this.release(null);
        const ended = this.idle.some((x) => x.type === "result");
        this.idle = [];
        this.draining = !ended;
        if (!ended) void this.q?.interrupt().catch(() => {});
        this.release(null);
      },
    });
    return true;
  }

  private onMessage(m: SDKMessage) {
    this.track(m);
    // Its session is idle more often than not, and no turn is opened to say it.
    if (m.type === "system" && (m.subtype as string) === "peer_message_hold") {
      const hold = m as unknown as PeerHold;
      const key = `${hold.hold_id}:${hold.state}`;
      const text = this.heldSaid.has(key) ? undefined : peerHeld(hold, this.access === "full", hold.from_name ? short(this.shown(hold.from_name), 40) : undefined);
      if (!text) return;
      this.heldSaid.add(key);
      if (this.sink) this.sink.notice(text);
      else this.o.onNotice?.(text);
      return;
    }
    // An agent's own word goes on its row whether or not a turn runs.
    if (this.forAgent(m)) return;
    const sink = this.sink;
    // /clear (or a plan's clear-context, a fresh session) discards the conversation, whatever its trigger says: the context
    // is empty until the next request says how big it is, and what it held no longer counts against the images and PDFs a
    // conversation may hold. Its result reports no usage, so the meter would keep the size from before.
    if (m.type === "conversation_reset") {
      this.ctx = null;
      this.budget = { bytes: 0, pages: 0 };
      sink?.usage({ contextTokens: 0 });
      return;
    }
    // A suggested next message comes after the turn's result, so the turn has ended by then: it goes to the thread as one said with
    // no turn open. One that comes while a turn runs answered the turn before it (or one still taking a steer in), and is dropped.
    if (m.type === "prompt_suggestion") {
      // One without its text is no suggestion: read as one, it would end the session's reading of everything after it.
      const text = typeof m.suggestion === "string" ? m.suggestion.trim() : "";
      if ((!sink || sink === this.answered) && text) this.o.onSuggest?.(text);
      return;
    }
    if (!sink) return this.whileIdle(m);
    // Kept open for an ask alone, the turn is now one Claude Code began by itself in it: that one's result ends it.
    if (this.ends && rootWord(m)) {
      this.ends = false;
      this.woke = true;
    }
    if (m.type === "system" && m.subtype === "init") {
      sink.session(m.session_id);
      // A query started again (Claude Code stopped between turns) goes on from this session, not the one it opened with.
      this.o.resume = m.session_id;
      this.o.fork = false;
      // Asked for its Auto, it says at init when it runs in another mode: its settings turned auto mode off, or it decided
      // so itself.
      if (this.asked === "auto" && m.permissionMode !== "auto") void this.autoRefused(sink);
      return;
    }
    // What a local slash command (/usage, /context) prints: no model writes it, so it never streams.
    if (m.type === "system" && m.subtype === "local_command_output") {
      this.said = true;
      sink.text(m.content, m.uuid);
      return;
    }
    // How much of a plan window is used, and whether it ran out: Claude Code says so with a rejected rate limit, and when it resets.
    if (m.type === "rate_limit_event") {
      const w = windowOf(m.rate_limit_info);
      if (w) sink.window?.(w);
      const out = blocked(m.rate_limit_info);
      if (out) {
        this.limited = true;
        sink.limited(out.message, out.until);
      }
      return;
    }
    if (m.type === "system" && m.subtype === "commands_changed") return;
    if (m.type === "system") return this.onSystem(m, sink);
    if (m.type === "stream_event") {
      const ev = m.event;
      if (ev.type === "message_start") {
        this.retryKey = null;
        this.blocks.clear();
        this.unhold(sink, false);
        this.thought = null;
        this.streamId = ev.message.id;
        this.streamModel = ev.message.model;
        const u = ev.message.usage && lastPass(ev.message.usage);
        if (u) {
          this.ctx = { id: ev.message.id, input: promptTokens(u), output: u.output_tokens ?? 0 };
          const ms = keptFor(ev.message.usage);
          if (this.ctx.input > 0) sink.usage({ contextTokens: this.ctx.input + this.ctx.output, contextSent: this.ctx.input, cache: { at: Date.now(), ...(ms ? { ms } : {}) } });
        }
      } else if (ev.type === "message_delta" && this.ctx && this.ctx.id !== this.stale) {
        // Each delta carries the message's running count; fields it leaves out keep their start values.
        const u = lastPass(ev.usage);
        if (u.input_tokens != null || u.cache_read_input_tokens != null || u.cache_creation_input_tokens != null) {
          const input = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
          if (input > 0) this.ctx.input = input;
        }
        this.ctx.output = u.output_tokens ?? this.ctx.output;
      }
      if (ev.type === "content_block_start") {
        const b = ev.content_block;
        const key = `${m.uuid}:${ev.index}`;
        if (b.type === "thinking") this.thinks(this.streamId ?? m.uuid, this.streamModel, key, sink);
        else {
          this.unhold(sink, b.type === "tool_use");
          this.thought = null;
        }
        // Claude Code can start a call while its message still streams: it counts as running from here.
        if (b.type === "tool_use" && !this.open.has(b.id)) this.open.set(b.id, { name: b.name, at: Date.now() });
        if (b.type === "text") this.blocks.set(ev.index, { kind: "text", key });
        else if (b.type === "thinking") this.blocks.set(ev.index, { kind: "thinking", key });
        // A plan is written into the call's input, which can take a while: the timeline says it's being written meanwhile.
        else if (b.type === "tool_use" && b.name === "ExitPlanMode") sink.tool({ key: b.id, tool: b.name, toolKind: kindOf(b.name), title: "Write the plan", status: "running" });
      } else if (ev.type === "content_block_delta") {
        const blk = this.blocks.get(ev.index);
        if (!blk) return;
        if ((ev.delta.type === "text_delta" || ev.delta.type === "thinking_delta") && this.streamId) this.streamed.add(this.streamId);
        if (ev.delta.type === "text_delta") {
          this.said = true;
          this.wrote += ev.delta.text;
          sink.text(ev.delta.text, blk.key);
        } else if (ev.delta.type === "thinking_delta") {
          // Held: nothing shows of it yet, but the tool is at work.
          if (this.held?.key === blk.key) {
            this.held.text += ev.delta.thinking;
            sink.heard?.();
          } else sink.reasoning(ev.delta.thinking, blk.key);
        }
      } else if (ev.type === "message_stop") this.unhold(sink, false);
      return;
    }
    if (m.type === "assistant") {
      this.retryKey = null;
      // A blocked answer repeats the rate limit's details, its reset time among them, which a rate_limit_event
      // only says once.
      if (m.error === "rate_limit") {
        const out = blocked(field(field(m, "api_error_params"), "rate_limit_info") as RateInfo | undefined);
        if (out) {
          this.limited = true;
          sink.limited(out.message, out.until);
        }
      }
      if (m.error === "authentication_failed") this.authFailure = signedOut(this.o.env.CLAUDE_CONFIG_DIR);
      // Only an overload the turn ended on counts: one the turn went on past (a later answer that isn't an error) doesn't.
      if (m.error === "overloaded") this.failedHow.overloaded = true;
      else if (!m.error && m.message.model !== "<synthetic>") this.failedHow.overloaded = undefined;
      if (m.message.model && m.message.model !== "<synthetic>") {
        this.mainModel = m.message.model;
        void this.sizeUp(m.message.model);
      }
      // Claude Code's non-streaming fallback sends the answer whole, with no deltas.
      if (m.message.model !== "<synthetic>" && !this.streamed.has(m.message.id))
        m.message.content.forEach((b, i) => {
          // Each block comes in a message of its own, the same message id on each: thinking in a row is told across them.
          if (b.type === "thinking") {
            const key = `${m.uuid}:t${i}`;
            if (this.thinks(m.message.id, m.message.model, key, sink)) this.held!.text = b.thinking ?? "";
            else if (b.thinking) sink.reasoning(b.thinking, key);
            return;
          }
          this.unhold(sink, b.type === "tool_use");
          this.thought = null;
          if (b.type === "text" && b.text) {
            this.said = true;
            this.wrote += b.text;
            sink.text(b.text, `${m.uuid}:${i}`);
          }
        });
      // Without a stream (or a stream that started with no counts), the message's own usage says it. Claude Code's
      // "<synthetic>" notices report none.
      const u = m.message.usage && lastPass(m.message.usage);
      if (u && m.message.model !== "<synthetic>" && m.message.id !== this.stale && (this.ctx?.id !== m.message.id || this.ctx.input <= 0) && promptTokens(u) > 0)
        this.ctx = { id: m.message.id, input: promptTokens(u), output: Math.max(u.output_tokens ?? 0, this.ctx?.id === m.message.id ? this.ctx.output : 0) };
      for (const b of m.message.content) {
        if (b.type !== "tool_use") continue;
        const input = (b.input ?? {}) as Record<string, unknown>;
        this.tools.set(b.id, { name: b.name, input });
        if (!this.open.has(b.id)) this.open.set(b.id, { name: b.name, at: Date.now() });
        // A command that sends something off and returns at once would be gone from the tree by the next look.
        if (b.name === "Bash" || b.name === "PowerShell") void this.look();
        if (OUTLIVES.test(b.name)) this.lasting = true;
        if (b.name === "TodoWrite" && Array.isArray(input.todos)) {
          sink.plan(
            (input.todos as { content?: string; status?: string }[]).map((t) => ({
              title: String(t.content ?? ""),
              status: t.status === "completed" ? "completed" : t.status === "in_progress" ? "in_progress" : "pending",
            })),
          );
        }
        const { title, path } = titleOf(b.name, input, this.o.cwd);
        sink.tool({ key: b.id, tool: b.name, toolKind: kindOf(b.name), title, path, input: JSON.stringify(input, null, 2), status: "running", agent: this.sentOff(sink, b.id, b.name, input, title, path) });
      }
      return;
    }
    if (m.type === "user") {
      const content = m.message.content;
      if (!Array.isArray(content)) return;
      const results = content.filter((b) => typeof b === "object" && b.type === "tool_result");
      this.wrote = "";
      for (const b of results) {
        if (typeof b !== "object" || b.type !== "tool_result") continue;
        this.open.delete(b.tool_use_id);
        const call = this.tools.get(b.tool_use_id);
        if (!call) continue;
        if (!b.is_error && this.stuck && !this.stuck.open.has(b.tool_use_id) && !NOT_PAST.has(call.name)) this.stuck = null;
        // Its output is all here now: the file it was read from as it ran is done with.
        this.untail(b.tool_use_id);
        const out = typeof b.content === "string" ? b.content : Array.isArray(b.content) ? b.content.map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join("\n") : "";
        if (b.is_error && NO_AUTO.test(out)) this.autoGone(sink, out);
        const { title, path } = titleOf(call.name, call.input, this.o.cwd);
        // An agent's call says what the agent sent back, or that it went on in the background.
        if (!this.returned(b.tool_use_id, results.length === 1 ? m.tool_use_result : undefined, out, Boolean(b.is_error)))
          sink.tool({ key: b.tool_use_id, tool: call.name, toolKind: kindOf(call.name), title, path, output: this.shown(out).slice(0, 20000), status: b.is_error ? "failed" : "done", ...(out.length > 20000 ? { size: { out: out.length } } : {}) });
        // The task list changed: the plan shows it as it is now. A lone result carries its structured form.
        if (TASK_TOOLS.has(call.name) && !b.is_error) {
          const said = (results.length === 1 ? m.tool_use_result : undefined) ?? out;
          // The first since this session opened: a list from before a restart is on disk, unless this result is the list.
          const stored = this.tasksRead || (call.name === "TaskList" && Array.isArray(field(said, "tasks"))) ? undefined : storedTasks(this.o.env, this.o.cwd, m.session_id ?? this.o.resume ?? "");
          this.tasksRead = true;
          const next = applyTaskTool(stored ?? this.taskList, call.name, call.input, said) ?? (stored?.size ? stored : undefined);
          if (next) {
            this.taskList = next;
            sink.plan([...next.values()]);
          }
        }
        // Its input has served (title, task list); the entry stays so a late task_notification still knows the row.
        call.input = {};
      }
      return;
    }
    if (m.type === "result") {
      // Thinking still held when the turn ends came before no tool call.
      this.unhold(sink, false);
      const models = Object.values(m.modelUsage ?? {});
      // The main thread's model says how big the conversation's window is; a subagent on a bigger one doesn't
      // (Synara: claudeTokenUsage.ts takes the largest of all, which a subagent can be).
      const main = this.mainModel ? m.modelUsage?.[this.mainModel] : undefined;
      // What fills up is the size Claude Code itself works to (its /context), which can be well under the model's own.
      const sized = this.window && this.window.model === this.mainModel ? this.window : null;
      const window = sized?.max || main?.contextWindow || models.reduce((w, u) => Math.max(w, u.contextWindow ?? 0), 0);
      // The query's totals (subagents included) less what its last result said is this turn's. A resumed
      // query's first totals also hold the transcript's earlier turns, and a /clear starts them over: then
      // the main thread's own use this turn is what there is to go on, without a cost.
      const now = {
        input: models.reduce((s, u) => s + u.inputTokens + u.cacheCreationInputTokens, 0),
        output: models.reduce((s, u) => s + u.outputTokens, 0),
        cache: models.reduce((s, u) => s + u.cacheReadInputTokens, 0),
        cost: m.total_cost_usd ?? 0,
      };
      const base = this.seen;
      this.seen = now;
      const grew = base && now.input >= base.input && now.output >= base.output && now.cache >= base.cache && now.cost >= base.cost;
      // The first result of a resumed query: when the main model's totals are exactly this turn's own use, the
      // process counted from nothing (Synara: claudeResultUsage.ts, "a new/resumed process starts at zero"), and
      // the models' own costs are this turn's. A total Claude Code carried over from before would not match.
      const fresh =
        !base &&
        main !== undefined &&
        main.outputTokens === m.usage.output_tokens &&
        main.inputTokens + main.cacheCreationInputTokens === m.usage.input_tokens + (m.usage.cache_creation_input_tokens ?? 0) &&
        main.cacheReadInputTokens === (m.usage.cache_read_input_tokens ?? 0);
      sink.usage({
        ...(grew
          ? { inputTokens: now.input - base.input, outputTokens: now.output - base.output, cacheReadTokens: now.cache - base.cache, costUsd: now.cost - base.cost }
          : fresh
          ? { inputTokens: now.input, outputTokens: now.output, cacheReadTokens: now.cache, costUsd: models.reduce((c, u) => c + (u.costUSD ?? 0), 0) }
          : { inputTokens: m.usage.input_tokens + (m.usage.cache_creation_input_tokens ?? 0), outputTokens: m.usage.output_tokens, cacheReadTokens: m.usage.cache_read_input_tokens ?? 0 }),
        contextTokens: this.ctx ? this.ctx.input + this.ctx.output : undefined,
        contextWindow: window || undefined,
        // Where it compacts by itself, and all its model holds where that is more.
        ...(window && sized?.at ? { compactAt: sized.at } : {}),
        ...(window && main?.contextWindow && main.contextWindow > window ? { modelWindow: main.contextWindow } : {}),
      });
      // Which messages this result answers. One that answers none of this turn's is a late one (from a turn that
      // was stopped and let go of before Claude Code said it had ended), or the end of a turn Claude Code began by
      // itself about background work, which echoes none and says where it came from.
      // Neither ends your turn. In a turn Claude Code began itself, any result does.
      const echoed = m.user_message_uuids ?? (m.user_message_uuid ? [m.user_message_uuid] : []);
      const ours = echoed.some((id) => this.sent.has(id));
      if (ours) this.echoes = true;
      const other = echoed.length ? !ours : !this.sent.size || m.origin?.kind === "task-notification" || (this.echoes && m.origin !== undefined && m.origin.kind !== "human");
      if (other && !this.woke) return;
      for (const id of echoed) this.sent.delete(id);
      for (const id of echoed) this.queued.delete(id);
      for (const id of echoed) this.steers.delete(id);
      // A result that doesn't list all it answered can't tell whether a queued steer was read: it isn't waited on. An older Claude
      // Code names only the message the turn began with, not one folded into it, and waiting on that one would hold the turn for good.
      if (!m.user_message_uuids) this.queued.clear();
      // A failure after the sign-in stopped working says what to do about it.
      // Claude Code calls a 403 a failed sign-in too, and signing in can't grant that.
      // Some services answer an empty balance with a 401 (OpenCode's Zen does), and signing in doesn't fill that either: their own
      // words stay, which the engine reads as a limit (problems.ts outOfCredit), so a bot goes on with its backup.
      const denied = m.subtype === "success" && (m.api_error_status === 403 || (m.api_error_status === 401 && outOfCredit(m.result, 401)));
      const failed = this.signal?.aborted ? undefined : resultError(m, denied ? m.result : undefined);
      const said = failed && this.authFailure && !denied ? this.authFailure : failed;
      // Said here where the check only failed for now: a session whose Auto can't run was told so as the step was refused (autoGone).
      const unchecked = this.signal?.aborted || this.noAuto ? undefined : uncheckedIn(m);
      if (unchecked) sink.notice(unchecked);
      // Nothing of yours began it: who did is said, as Claude Code names it only now.
      const peer = this.woke && m.origin?.kind === "peer" && !m.origin.senderTaskId ? m.origin : undefined;
      if (peer) sink.notice(`Another Claude session on this computer${peer.name ? `, ${short(peer.name, 40)},` : ""} sent this session a message, and it was answered here${peer.body ? `: “${short(this.shown(peer.body), 160)}”` : "."}`);
      // A refusal or an overload can end a turn another tool could carry on: it says which, so the error offers that.
      const why = this.signal?.aborted ? undefined : whyOf(m, this.failedHow);
      const how = this.failedHow;
      this.failedHow = {};
      // Fast was on and this answer didn't run so: said once a session for each reason, as nothing else shows it.
      const slow = this.o.fast && !this.signal?.aborted && !failed ? fastRefused(m.fast_mode_state, m.fast_mode_disabled_reason) : undefined;
      if (slow) sink.notice(slow, undefined, { once: true });
      // A limit was already said, with its reset time; the result's own words would repeat it.
      if (said && !this.limited) {
        const cooldown = gatewayCooldown(m);
        if (cooldown) sink.limited("Claude's API rate limit was reached. Try again later.", cooldown);
        else if (/usage limit|rate limit|limit reached|hit your limit/i.test(said)) sink.limited(said);
        else {
          const status = (m.subtype === "success" && m.api_error_status) || undefined;
          sink.error(why === "refusal" && how.refused ? how.refused : said, why || status ? { ...(why ? { why } : {}), ...(status ? { status } : {}) } : undefined);
        }
      } else if (!said && !this.limited && why === "refusal") {
        // A refusal can end as a plain success: it's still a refusal, said once as the error, not as an answer. Words the
        // turn already streamed stay where they are, so the error doesn't say them again.
        const result = this.said || m.subtype !== "success" ? "" : m.result.trim();
        this.said = true;
        sink.error(how.refused || result || "Claude declined this request.", { why });
      }
      // An answer no message carried: the result's own words.
      if (!said && !this.said && m.subtype === "success" && m.result.trim()) {
        this.said = true;
        sink.text(m.result, m.uuid);
      }
      this.limited = false;
      this.authFailure = undefined;
      // A steer runs as a turn of its own after this one (sent after the last step, one that cut in now and
      // cut this short, or one sent as "next" while compacting that the turn ended before reading), with its own result: the
      // turn waits for that, so it reads as yours rather than one Claude Code began by itself.
      const cut = m.terminal_reason === "aborted_streaming" || m.terminal_reason === "aborted_tools";
      if (this.sent.size && ((m.queued_turn_count ?? 0) > 0 || cut || [...this.queued].some((id) => this.sent.has(id))) && !this.signal?.aborted) return;
      if (this.stuck && !failed && !this.signal?.aborted) sink.blocked?.(this.stuck.words);
      this.answered = sink;
      this.over();
    }
  }

  /** Claude Code's system messages in a turn: tasks, retries, compaction, notices. */
  private onSystem(m: Extract<SDKMessage, { type: "system" }>, sink: TurnSink) {
    switch (m.subtype) {
      case "task_started":
        // A command's output only comes with its result: read it as it's written instead.
        if (m.task_type === "local_bash" && m.is_backgrounded !== true && m.tool_use_id && this.tools.has(m.tool_use_id)) this.tail(m.task_id, m.tool_use_id, m.session_id);
        sink.heard?.();
        return;
      case "task_progress":
        sink.heard?.();
        return;
      case "task_notification": {
        sink.heard?.();
        // An agent's own row says how it went (forAgent), in the turn that sent it: no line here as well.
        const call = m.tool_use_id ? this.tools.get(m.tool_use_id) : undefined;
        if (call?.name === "Agent" || call?.name === "Task") return;
        // A command's own row says how it went; work left in the background has no row any more.
        const t = this.tasks.get(m.task_id) ?? this.ended.get(m.task_id);
        const row = m.tool_use_id && this.tools.has(m.tool_use_id) && !t?.background;
        if (row || m.ambient || m.skip_transcript) return;
        const how = m.status === "completed" ? "finished" : m.status === "failed" ? "failed" : "was stopped";
        sink.notice(m.summary?.trim() || `A background task ${how}${t?.description ? `: ${t.description}` : ""}.`);
        return;
      }
      case "api_retry":
        // One line per run of retries, counting up; any word from the model ends the run.
        this.retryKey ??= randomUUID();
        sink.notice(retryText(m.error, m.attempt, m.max_retries), this.retryKey);
        sink.heard?.();
        sink.retries?.();
        return;
      case "status":
        // Read as Claude Code reads it for a message sent now: "requesting" says nothing of a compaction, any other status ends one.
        if (m.status !== "requesting") this.compacting = m.status === "compacting";
        if (m.status === "compacting") {
          this.compactKey ??= randomUUID();
          sink.notice("Compacting the conversation…", this.compactKey, { compact: { state: "working", by: this.compactAsked ? "person" : "auto" } });
          sink.heard?.();
        } else if (m.compact_result === "failed" && this.compactKey) {
          // One a Stop ended is "aborted" in its words.
          const why = this.signal?.aborted ? "it was stopped" : m.compact_error;
          sink.notice(`Compacting didn't work${why ? `: ${why}` : "."}`, this.compactKey, { compact: { state: "failed", by: this.compactAsked ? "person" : "auto", ...(why ? { why } : {}) } });
          this.compactKey = null;
        }
        return;
      case "compact_boundary": {
        const { pre_tokens: pre, post_tokens: post, trigger } = m.compact_metadata;
        // A summary it had ready beforehand goes in with no status first, so this may be the first said of it.
        sink.notice(`Compacted the conversation${pre && post ? `, from ${k(pre)} to ${k(post)} tokens` : pre ? ` (${k(pre)} tokens before)` : ""}.`, this.compactKey ?? randomUUID(), { compact: { state: "done", by: trigger === "manual" ? "person" : "auto", ...(pre ? { before: pre } : {}), ...(post ? { after: post } : {}) } });
        this.compactKey = null;
        // The request before it says nothing of the size now, and what's still reported of it is from before.
        this.stale = this.ctx?.id ?? this.streamId ?? "";
        this.ctx = post && post > 0 ? { id: this.stale, input: post, output: 0 } : null;
        if (post && post > 0) sink.usage({ contextTokens: post });
        // What it compacted away no longer counts against the images and PDFs a conversation may hold.
        if (!m.compact_metadata.preserved_segment && !m.compact_metadata.preserved_messages) this.budget = { bytes: 0, pages: 0 };
        return;
      }
      // Said on the message stream alone, once a turn, while it goes on by itself at standard speed ("Fast mode disabled · Out of usage credits").
      case "notification":
        if (this.o.fast && /fast mode/i.test(m.text) && /credits/i.test(m.text)) sink.notice("Your Claude usage credits ran out, so Claude Code answers at standard speed and price until you add more.", undefined, { once: true });
        return;
      case "informational":
        if (NO_AUTO.test(m.content) && this.autoGone(sink, m.content)) return;
        // On Auto it may move the point itself for a conversation that starts out large ("Raised this conversation's auto-compact window from 400k to 581.6k tokens"): asked again.
        if ((m as { tag?: unknown }).tag === "auto_compact_window" && this.mainModel) {
          this.sized = null;
          void this.sizeUp(this.mainModel);
        }
        if (m.level !== "info") sink.notice(m.content);
        return;
      case "permission_denied": {
        // An agent's is told to whoever sent it, which goes on from there.
        if (m.agent_id || this.decided.has(m.tool_use_id)) return;
        const call = this.tools.get(m.tool_use_id);
        const title = call ? titleOf(call.name, call.input, this.o.cwd).title : m.tool_name;
        // Without a reason the message can quote the whole of what was blocked.
        const why = (m.decision_reason?.trim() || m.message || "").replace(/\s+/g, " ").trim();
        this.stuck = { words: `Claude Code blocked “${short(this.shown(title), 80)}”${why ? `: ${short(this.shown(why), 300)}` : ""}`, open: new Set(this.open.keys()) };
        return;
      }
      // Claude Code retried on a fallback model of its own: the turn goes on, and only says so.
      case "model_refusal_fallback":
        sink.notice(m.content);
        return;
      // No retry ran: the turn ends refused, and its error says these words (whyOf).
      case "model_refusal_no_fallback":
        this.failedHow.refused = m.content?.trim() || "Claude declined this request.";
        return;
    }
  }

  /**
    Reads a running command's output from the file Claude Code writes it to, a few times a second:
    the SDK holds a command's output until its result. The file's
    place is Claude Code's own and may move; then the row just waits for the result.
  */
  private tail(taskId: string, toolUseId: string, sessionId: string) {
    const uid = process.getuid?.();
    if (uid === undefined || this.tails.has(toolUseId)) return;
    const root = join(this.o.env.CLAUDE_CODE_TMPDIR?.trim() || "/tmp", `claude-${uid}`);
    const t: { timer?: NodeJS.Timeout; file?: string; offset: number; text: string; tries: number; decoder: StringDecoder } = { offset: 0, text: "", tries: 0, decoder: new StringDecoder("utf8") };
    this.tails.set(toolUseId, t);
    const tick = () => {
      const call = this.tools.get(toolUseId);
      const sink = this.sink;
      if (!call || !sink || this.tails.get(toolUseId) !== t) return this.untail(toolUseId);
      try {
        if (!t.file) {
          for (const project of readdirSync(root)) {
            const file = join(root, project, sessionId, "tasks", `${taskId}.output`);
            if (existsSync(file)) t.file = file;
          }
          // Never written: give up after ten seconds.
          if (!t.file && ++t.tries >= 40) return this.untail(toolUseId);
        }
        const size = t.file ? statSync(t.file).size : 0;
        // Written over: read it again from the top.
        if (size < t.offset) {
          t.offset = 0;
          t.decoder = new StringDecoder("utf8");
        }
        if (t.file && size > t.offset) {
          // Only the tail shows: a fast writer is skipped ahead of.
          const from = Math.max(t.offset, size - 256 * 1024);
          const skipped = from > t.offset;
          if (skipped) t.decoder = new StringDecoder("utf8");
          const buf = Buffer.alloc(size - from);
          const fd = openSync(t.file, "r");
          try {
            readSync(fd, buf, 0, buf.length, from);
          } finally {
            closeSync(fd);
          }
          t.offset = size;
          // Decoded as a stream, so a character cut between two reads stays whole.
          t.text = this.shown(t.text + (skipped ? "\n" : "") + t.decoder.write(buf)).slice(-20000);
          const { title, path } = titleOf(call.name, call.input, this.o.cwd);
          sink.tool({ key: toolUseId, tool: call.name, toolKind: kindOf(call.name), title, path, output: t.text, status: "running" });
          sink.heard?.();
        }
      } catch {
        // Gone, or not there yet: try again next time.
      }
      t.timer = setTimeout(tick, 250);
    };
    t.timer = setTimeout(tick, 250);
  }
  private untail(toolUseId: string) {
    clearTimeout(this.tails.get(toolUseId)?.timer);
    this.tails.delete(toolUseId);
  }

  /** Your message as Claude Code reads it: its images and PDFs as they are, and ultrathink, which every turn carries. */
  private message(text: string, files: string[] = []) {
    const noPdf = (pdfs: string[]) =>
      this.o.chat
        ? `(From Liner Code: the service you run on takes no PDF, so you can't read ${pdfs.map(attachedName).join(", ")}. Say so, and ask for its words instead.)`
        : `(From Liner Code: the service you run on takes no PDF, so what these hold isn't in this message: ${pdfs.join(", ")}. Turn one into text with a command and read that, or say you can't read it.)`;
    return withFiles(this.o.effort === "ultrathink" ? `${text}\n\nultrathink` : text, files, this.budget, this.o.bareApi ? noPdf : undefined);
  }
  /** Says once a message that a PDF you attached didn't go with it, where the service takes none. */
  private saysNoPdf(files: string[], sink: TurnSink) {
    const pdfs = this.o.bareApi ? files.filter(isPdf).map(attachedName).join(", ") : "";
    if (pdfs) sink.notice(this.o.chat ? `This model's service takes no PDF, so your bot can't read ${pdfs}. Paste its text instead.` : `This model's service takes no PDF, so the agent was only told where to find ${pdfs}.`);
  }

  /**
    Claude Code's process started ahead of your message (warm): its settings, hooks and MCP servers load while you write. Nothing
    reaches the model until a message goes, as with the commands list (commands, below), which starts it the same way. A resume's
    check, when it's one, is under way in `opened`, and the turn takes up how it ended: a session it can't find any more fails that
    turn with ResumeFailed, as resume() would there. A plain or one-off read is never opened ahead.
  */
  private opened: Promise<void> | null = null;
  private unwarm = new AbortController();
  /** close() has run: nothing starts again on this session, which is out of the runtime's hands, so no process of it would ever be ended. */
  private closed = false;
  async warm() {
    if (this.closed || this.q || this.opened || this.cutting || this.o.plain || this.o.ephemeral) return;
    if (!this.o.resume) return this.start();
    const opened = this.resume(this.unwarm.signal);
    opened.catch(() => {});
    this.opened = opened;
  }

  /**
    Below Full, a project whose own Claude settings run things by themselves (its hooks, its .mcp.json servers) that you haven't
    trusted in Liner Code: asked once a session, before the process the turn needs starts, whether to trust them (a side chat,
    a sidekick, a team member or a scan only says they're held back). Trusted, the
    folder is kept as one you trust and they run as at Full; a process already started without them (warm) is started again,
    which loses nothing as no message reached it yet. Not now (or nobody there to answer, a routine): they stay held back and
    the timeline says what, and later sessions in the folder say so without asking again until Liner Code starts again.
  */
  private askTrust(sink: TurnSink, signal: AbortSignal): Promise<void> | undefined {
    if (this.trustAsked || this.o.sealed || this.o.plain) return;
    this.trustAsked = true;
    const holds = heldIn(this.o.cwd, this.access === "full", this.o.dirs);
    // Nothing to ask: the turn goes on in the same tick, as it always did.
    if (!holds) return;
    return this.askTrustNow(holds, sink, signal);
  }

  private async askTrustNow(holds: ProjectHolds, sink: TurnSink, signal: AbortSignal) {
    const { what, own, brings, full } = heldWords(holds);
    const { cwd } = this.o;
    // A side chat, a sidekick, a team member, a scan or a one-off read isn't where you decide about the project: they only say so.
    const aside = this.o.side || this.o.chat || this.o.sidekick || this.o.swarm || this.o.scan || this.o.ephemeral;
    if (!aside && !saidNotNow(cwd)) {
      // A yes is for every agent tool, so what the others would run here is named too.
      const others = broughtBy(cwd);
      const question = `${onlyGit(holds) ? brings : "This project has Claude files of its own, which may run things or let them by"}: ${what}.${others ? ` It brings files for other agent tools as well, which can run programs too: ${others}.` : ""} Below Full access Liner Code leaves them out until you trust this project.${own}`;
      const asked = standsNow(cwd);
      const answers = await sink.ask([{ question, header: "Project files", options: [{ label: TRUST_FOLDER, description: "They run, and let steps by without asking, in every session in this folder from now on, whichever agent tool it is on, until they change." }, { label: "Not now", description: "Claude Code works here without them." }] }], signal, { optional: true }).catch(() => null);
      if (signal.aborted) {
        this.trustAsked = false;
        return;
      }
      if (answers?.[question] === TRUST_FOLDER) {
        // Only what was asked about: files that changed while the question stood are asked about at the next message.
        if (standsNow(cwd) === asked) {
          for (const dir of [cwd, ...(this.o.dirs ?? [])]) if (heldIn(dir, false)) trust(dir);
          if (this.without) this.unwarmFor();
          return;
        }
        this.trustAsked = false;
      } else if (answers?.[question]) sayNotNow(cwd);
    }
    // A process started ahead of your message before the folder's settings changed (a pull after you trusted them) runs what
    // they say now, unheld: it starts again holding them, as nothing reached it yet.
    if (!this.without || JSON.stringify(this.holding) !== JSON.stringify(holds)) this.unwarmFor();
    sink.notice(`Left out below Full access: ${onlyGit(holds) ? "" : "this project's own Claude files, "}${what}.${own} ${full}`, "claude-trust");
  }

  /** The process started ahead of your message, let go of so the turn starts one with the project's settings as now decided. */
  private unwarmFor() {
    const q = this.q;
    if (!q) return;
    const inbox = this.inbox;
    const stale = this.outdated();
    this.retired.add(q);
    this.lost(true);
    void Promise.resolve(this.leave(q, inbox, stale)).catch(() => {});
  }

  /**
    Switches off every hook of a process's settings files, in place: the project's, and with them your own, as Claude Code has no
    switch for one file's alone. Liner Code's own (holdStep) still runs (2.1.354, seen). False when Claude Code didn't take it in time.
  */
  private hooksOff(q: Query): Promise<boolean> {
    let off = this.unhooked.get(q);
    if (!off) {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<false>((r) => (timer = setTimeout(() => r(false), waits.hooks)));
      off = Promise.race([Promise.resolve().then(() => q.applyFlagSettings({ disableAllHooks: true })).then(() => true, () => false), late]).finally(() => clearTimeout(timer));
      this.unhooked.set(q, off);
      void off.then((ok) => !ok && this.unhooked.get(q) === off && this.unhooked.delete(q));
    }
    return off;
  }

  /**
    A file the folder's trust covers changed while its process runs (trust-watch.ts). The files aren't what you trusted any more: its
    hooks are off from now, before Claude Code takes the new ones up, until your next message, which asks (outdated). They are again
    (a checkout back): its hooks run as before.
  */
  private trustMoved() {
    const q = this.q;
    if (!q || this.closed || this.leaving === q) return;
    if (this.outdated()) return void this.hooksOff(q);
    if (!this.unhooked.has(q)) return;
    this.unhooked.delete(q);
    void Promise.resolve().then(() => q.applyFlagSettings({ disableAllHooks: null })).catch(() => {});
  }

  /**
    Lets a process go: its input ends and it exits, running its SessionEnd hooks. One that loaded files of the project the folder isn't
    trusted for (`stale`) has its hooks switched off first, and is killed where it doesn't take that, so none of them runs.
  */
  private leave(q: Query | null, inbox: Inbox, stale: boolean): Promise<unknown> | undefined {
    const end = () => {
      inbox.end();
      return q?.return?.(undefined);
    };
    if (!q || (!stale && !this.unhooked.has(q))) return end();
    return this.hooksOff(q).then((ok) => {
      const pid = ok ? undefined : this.marks.get(q)?.pid;
      try {
        if (pid) process.kill(pid, "SIGKILL");
      } catch {
        // Gone already.
      }
      return end();
    });
  }

  async turn(text: string, sink: TurnSink, signal: AbortSignal, files: string[] = [], said: TurnText = {}) {
    // Your own words in it, but for a command, which nothing goes in front of and which is no word to keep.
    const own = said.own !== undefined && !/^\s*\//.test(text) ? said.own : undefined;
    this.unsent = besides(this.unsent, own);
    this.compactAsked = /^\s*\/compact\b/.test(text);
    let went = false;
    try {
      await this.send(sink, signal, files, () => {
        went = true;
        const carried = own !== undefined ? this.unsent : undefined;
        if (own !== undefined) this.unsent = undefined;
        return withUnsent(carried, text);
      });
    } catch (e) {
      // It gets the conversation so far, which has the message it never got: that isn't carried as well.
      if (e instanceof ResumeFailed) this.unsent = undefined;
      throw e;
    } finally {
      if (!went && signal.aborted && own !== undefined) this.unsent = moreUnsent(this.unsent, own);
      this.compactAsked = false;
    }
  }

  /** The turn itself (turn). `words`: what is sent, asked as it goes; not at all when Stop comes first. */
  private async send(sink: TurnSink, signal: AbortSignal, files: string[], words: () => string) {
    const opened = this.opened;
    this.opened = null;
    if (opened) {
      try {
        // Stopped while it's checked: nothing more is asked of it, as when resume() below hears the stop.
        await Promise.race([opened, new Promise<void>((r) => (signal.aborted ? r() : signal.addEventListener("abort", () => r(), { once: true })))]);
      } catch (e) {
        if (e instanceof ResumeFailed) throw e;
        // Any other end (its time limit, counted from the warm and not from your message): not this turn's failure by itself.
        // It goes on with the process if that's there, else resumes or starts it below and says what's wrong in its own words.
      }
      if (signal.aborted) {
        // How it ends is then the next turn's to take up: a session it can't find fails that one with ResumeFailed, not silently.
        if (!this.closed) this.opened ??= opened;
        return;
      }
    }
    if (this.closed) throw new Error("This Claude Code session was closed.");
    // A process Stop gave up on (cut) is gone before the next one starts, whether it resumes or not.
    if (this.cutting) await this.cutting;
    if (this.closed) throw new Error("This Claude Code session was closed.");
    const asking = this.askTrust(sink, signal);
    if (asking) await asking;
    if (signal.aborted) return;
    if (this.closed) throw new Error("This Claude Code session was closed.");
    if (!this.q && this.o.resume) await this.resume(signal);
    if (!this.q) this.start();
    // The connections' tools are there for this message; a server slow to start doesn't hold it past a while.
    const linking = this.linking;
    this.linking = null;
    if (linking) {
      const errors = await this.handed(linking.catch((e: Error) => [`connections: ${e.message}`]), signal);
      if (!errors && !signal.aborted) sink.notice(this.stillLinking());
      else if (errors?.length) sink.notice(`Didn't connect ${errors.join("; ")}`);
    }
    for (const f of files) this.attached.add(dirname(f));
    this.saysNoPdf(files, sink);
    // A session opened on a transcript: what it holds counts against what Claude reads.
    if (this.uncounted && files.some((f) => imageType(f) || isPdf(f))) {
      const id = this.uncounted;
      this.uncounted = undefined;
      const held = await sdk.getSessionMessages(id, { dir: this.o.cwd, sessionStore: transcripts(this.o.env, this.o.cwd) }).then(heldFiles, () => null);
      if (held) this.budget = { bytes: Math.max(this.budget.bytes, held.bytes), pages: Math.max(this.budget.pages, held.pages) };
    }
    return this.drive(sink, signal, false, () => {
      this.sent = new Set([this.inbox.push(this.message(words(), files))]);
    });
  }

  /**
    Opens Claude Code on the session it was to resume, before your message goes. One it can't find
    (its transcript is gone) ends the process at once, and every later message would fail the same
    way: this opens a new session instead and says so, so the runtime sends the conversation so far.
  */
  private async resume(signal: AbortSignal) {
    // Not beside a process Stop gave up on, still being ended (cut).
    if (this.cutting) await this.cutting;
    // One that holds a PDF from before would have every message refused by a service that takes none: it starts anew, with the conversation so far.
    if (this.o.bareApi && this.o.resume && (await sdk.getSessionMessages(this.o.resume, { dir: this.o.cwd, sessionStore: transcripts(this.o.env, this.o.cwd) }).then(holdsPdf, () => false))) {
      this.o.resume = undefined;
      this.o.fork = false;
      this.uncounted = undefined;
      throw new ResumeFailed("Its session holds a PDF, which this service refuses.");
    }
    this.start();
    const q = this.q!;
    // Stopped already, it doesn't wait for the start or its time limit either.
    const stopped = new Promise<void>((r) => (signal.aborted ? r() : signal.addEventListener("abort", () => r(), { once: true })));
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((r) => (timer = setTimeout(() => r("late"), waits.open)));
    try {
      if ((await Promise.race([q.initializationResult(), stopped, late])) === "late") throw new Error("Claude Code didn't start in time. Send your message again; if this keeps happening, check that claude runs in a terminal.");
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (!/no conversation found/i.test(message)) throw e;
      const lost = this.o.resume;
      this.retired.add(q);
      if (this.q === q) this.lost();
      this.idle = [];
      this.o.resume = undefined;
      this.o.fork = false;
      this.uncounted = undefined;
      throw new ResumeFailed(`Claude Code couldn't find its session ${lost ?? ""} any more.`);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
    Runs one turn into `sink`: yours (`begin` sends your message), or one Claude Code began by
    itself (`woke`), whose messages so far were held. Anything held from while no turn ran comes
    first: it happened before this turn. `forAsk`: it is there for an agent's ask alone (wakeSink), and ends with it.
  */
  private async drive(sink: TurnSink, signal: AbortSignal, woke: boolean, begin: () => void, forAsk = false) {
    this.sink = sink;
    this.signal = signal;
    this.woke = woke;
    this.draining = false;
    this.said = false;
    this.wrote = "";
    this.ends = forAsk;
    if (this.owedNote) sink.notice(this.owedNote, "effort");
    this.owedNote = null;
    // Not carried over from a turn that was stopped before its result: they'd hide this one's failure.
    this.limited = false;
    this.authFailure = undefined;
    this.failedHow = {};
    this.compacting = false;
    // Only this turn's messages are waited on; a steer an earlier turn never answered isn't.
    this.sent = new Set();
    this.queued = new Set();
    const steers = (this.steers = new Map<string, string>());
    this.answered = null;
    // An earlier turn's calls ended with it.
    this.open.clear();
    this.stuck = null;
    this.decided.clear();
    // Your turn takes in what Claude Code had to say about work you stopped.
    if (!woke) this.hushedNotes = 0;
    // A turn Claude Code began has nothing to send a new process.
    if (!this.q && !woke) this.start();
    const done = new Promise<void>((resolve, reject) => {
      this.finish = resolve;
      this.fail = reject;
    });
    let late: NodeJS.Timeout | undefined;
    const stop = () => {
      // Claude Code's main thread is at nothing: no result would come of an interrupt, only what its agents do is there to stop.
      if (this.ends) return void (this.stopTasks(), this.finish?.());
      // With the SDK's own say of what to take back, which its types leave out (0.3.310).
      const q = this.q as (Query & { interrupt(o?: { cancelQueued: boolean }): Promise<{ cancelled?: string[] } | undefined> }) | null;
      let heard = false;
      // A steer Claude Code hasn't read is taken back with it: left there, Claude Code would start on it by itself once this turn is over.
      // Asked a moment later, so that one sent as Stop was pressed is there to take back.
      void (steers.size ? new Promise((r) => setImmediate(r)).then(() => q?.interrupt({ cancelQueued: true })) : q?.interrupt())?.then((r) => {
        heard = true;
        for (const id of r?.cancelled ?? []) if (steers.has(id)) this.unsent = moreUnsent(this.unsent, steers.get(id)!);
      }, () => {});
      // Stop reaches work it left running in the background too.
      this.stopTasks();
      // An interrupt ends with a result message; if it never comes, let go after a moment, and drop what's left of it.
      late = setTimeout(() => {
        // Claude Code never answered the interrupt at all: its process hangs (frozen, stuck), and would take your next message
        // to nobody, and run the stopped one once it woke. It's ended (cut), and the next turn resumes the session in a new one.
        // Said as the runtime says it of a tool it gives up on (Runtime.untilStopped).
        if (q && !heard && this.q === q) {
          this.cut(q);
          const span = Math.max(1, Math.round(waits.stop / 1000));
          sink.notice(`Claude Code hadn't stopped ${span} second${span === 1 ? "" : "s"} after Stop, so Liner Code ended it. It picks up again on your next message.`);
        } else this.draining = true;
        this.finish?.();
      }, waits.stop);
    };
    signal.addEventListener("abort", stop, { once: true });
    // Stopped before it began: nothing of yours went, so nothing is waited for; a turn Claude Code began is interrupted.
    if (signal.aborted) {
      stop();
      if (!woke) this.finish?.();
    }
    // A turn Claude Code began by itself, offered and not run yet, is this turn's now.
    if (this.waking) this.waking.pending = false;
    this.waking = null;
    const held = this.idle;
    this.idle = [];
    try {
      for (const m of held) this.onMessage(m);
      this.release(sink);
      // Stopped before it began: nothing more is asked of Claude Code.
      if (!signal.aborted) begin();
      // The process that began this turn died before it ran: what it said is all there is.
      if (woke && !this.q) this.finish?.();
      // Its ask was taken back before the turn ran.
      if (this.ends && !this.asks) this.finish?.();
      await done;
    } finally {
      // Not left to end the next turn, should that start within the moment.
      clearTimeout(late);
      signal.removeEventListener("abort", stop);
      for (const id of [...this.tails.keys()]) this.untail(id);
      // An agent whose call never returned in its turn (stopped, or the turn broke off): one Claude Code still
      // runs goes on in the background, on its row, until it ends; any other is over with the turn.
      for (const [key, run] of [...this.runs]) {
        if (run.sink !== sink || run.status !== "running") continue;
        if (run.agent.taskId && this.tasks.has(run.agent.taskId)) {
          run.status = "done";
          this.agentSays(key, { background: true, state: "running" });
        } else this.runs.delete(key);
      }
      // What a call's input was kept for (its title and task list as its result comes) is over with its turn: a stopped Write's
      // whole content isn't held for the session's life. Its name stays, for a late task_notification: the newest 500 calls'
      // names, and any an agent or a task still goes by.
      const named = new Set([...this.runs.keys(), ...[...this.tasks.values(), ...this.ended.values()].flatMap((t) => (t.toolUseId ? [t.toolUseId] : []))]);
      for (const [id, call] of this.tools) if (!named.has(id)) call.input = {};
      if (this.tools.size > 500) for (const id of [...this.tools.keys()].slice(0, this.tools.size - 500)) if (!named.has(id)) this.tools.delete(id);
      // A compaction the turn's end cut short (a Stop) says no more of itself: its line is this turn's to end, not the next one's.
      if (this.compactKey) sink.notice(`Compacting didn't work${signal.aborted ? ": it was stopped" : "."}`, this.compactKey, { compact: { state: "failed", by: this.compactAsked ? "person" : "auto", ...(signal.aborted ? { why: "it was stopped" } : {}) } });
      this.compactKey = null;
      this.streamed.clear();
      this.streamId = null;
      this.held = this.thought = null;
      this.sink = null;
      this.signal = null;
      this.woke = this.ends = false;
      this.finish = this.fail = null;
    }
  }

  /**
    Stops one agent, by its run's id, in the background or not; the rest goes on, and the model that
    sent it reads that it was stopped (one in the background, in a turn Claude Code begins to say so).
    Claude Code's own stop for one task does it, and
    nothing else may: an interrupt with no turn running ends every agent in the background with it.
  */
  stopAgent(taskId: string) {
    const q = this.q;
    if (!q || !this.tasks.has(taskId)) return false;
    void q.stopTask(taskId).catch(() => {});
    return true;
  }

  /** An Agent or Task call: the agent it sends off, as its row starts in `sink`'s turn. Nothing for any other call. */
  private sentOff(sink: TurnSink, key: string, name: string, input: Record<string, unknown>, title: string, path?: string, parentKey?: string) {
    if (name !== "Agent" && name !== "Task") return undefined;
    const agent: NonNullable<ToolUpdate["agent"]> = {
      name: subagentName(String(input.subagent_type ?? "general-purpose")),
      ...(typeof input.description === "string" && input.description.trim() ? { task: short(input.description, 80) } : {}),
      ...(typeof input.prompt === "string" && input.prompt.trim() ? { brief: input.prompt.trim().slice(0, 4000) } : {}),
      ...(input.run_in_background === true ? { background: true } : {}),
      ...(parentKey ? { parentKey } : {}),
      steps: [],
    };
    this.runs.set(key, { title, path, agent, calls: [], status: "running", sink });
    return { ...agent };
  }

  /** What's new about an agent, on its row in the turn that sent it, its call as it stands (one in the background has returned already). */
  private agentSays(key: string, said: Partial<NonNullable<ToolUpdate["agent"]>>, output?: string) {
    const run = this.runs.get(key);
    const call = this.tools.get(key);
    if (!run || !call) return;
    Object.assign(run.agent, said);
    run.sink.tool({ key, tool: call.name, toolKind: "task", title: run.title, path: run.path, status: run.status, ...(output !== undefined ? { output } : {}), agent: { ...run.agent } });
  }

  /**
    An agent's own word, whether or not a turn runs: its messages (parent_tool_use_id) and its task's
    start, progress and end, each on the row its call made. Claude Code 2.1.319 sends an agent to the
    background unless told not to, and its work goes on after the turn that sent it: it shows on that
    turn's row as it comes, and ends there.
    True when there's nothing more to do with it: a
    task's end still goes on, as it may wake a turn.
  */
  private forAgent(m: SDKMessage): boolean {
    if ((m.type === "stream_event" || m.type === "assistant" || m.type === "user") && m.parent_tool_use_id) {
      const run = this.runs.get(m.parent_tool_use_id);
      // Only this turn's agents keep its watchdog quiet: one left from an earlier turn isn't this turn at work.
      if (!run || run.sink === this.sink) this.sink?.heard?.();
      if (run && m.type !== "stream_event") this.agentSaid(m, m.parent_tool_use_id, run);
      if (this.landing.size && m.type === "user" && Array.isArray(m.message.content)) for (const b of m.message.content) if (typeof b === "object" && b.type === "tool_result") this.landing.get(b.tool_use_id)?.();
      return true;
    }
    if (m.type !== "system") return false;
    // A task's update names only the task.
    const key = word(m, "tool_use_id") ?? (m.subtype === "task_updated" ? this.tasks.get(m.task_id)?.toolUseId : undefined);
    const run = key ? this.runs.get(key) : undefined;
    if (!key || !run) return false;
    if (run.sink === this.sink) this.sink?.heard?.();
    if (m.subtype === "task_started") {
      // An id now, which is what stopping it alone stops; started in the background, its call returns at once.
      this.agentSays(key, { taskId: m.task_id, ...(m.is_backgrounded ? { background: true } : {}) });
      return true;
    }
    if (m.subtype === "task_updated" && m.patch.is_backgrounded === true) {
      // Moved to the background (a steer does that): its call returns, and it goes on.
      this.agentSays(key, { background: true });
      return true;
    }
    if (m.subtype === "task_progress") {
      // Its own counts, and its one-line word on what it's doing when it gives one.
      this.agentSays(key, { tokens: m.usage.total_tokens, tools: m.usage.tool_uses, ...(m.summary?.trim() ? { now: m.summary.trim() } : {}) });
      return true;
    }
    if (m.subtype !== "task_notification") return false;
    // Its call has returned (it works in the background): this is its end. One its call waits on ends with
    // the call's result, which comes after; stopped, it ended without failing its call.
    if (run.status !== "running") this.agentEnded(key, m);
    else {
      run.end = m;
      if (m.status === "stopped") this.agentSays(key, { state: "stopped" });
    }
    return false;
  }

  /**
    An agent in the background ended: how (its task's notification), what it sent back (its own last
    words, the notification's summary otherwise: a stopped one's summary is only what it was sent to
    do), and its totals. Nothing more comes about it: its row ends where it started, and it's let go.
  */
  private agentEnded(key: string, m: TaskEnd) {
    const run = this.runs.get(key);
    if (!run) return;
    const summary = agentReport(undefined, m.summary ?? "");
    const said = m.status === "completed" ? agentReport(undefined, run.text ?? "") || summary : m.status === "failed" && summary !== run.agent.task ? summary : "";
    const how = m.status === "completed" ? "done" : m.status === "failed" ? "failed" : "stopped";
    this.agentSays(key, {
      state: how,
      now: undefined,
      ...(said ? { report: this.shown(said).slice(0, 8000) } : {}),
      ...(m.usage ? { tokens: m.usage.total_tokens, tools: m.usage.tool_uses } : {}),
      steps: (run.agent.steps ?? []).map((s) => (s.status === "running" ? { ...s, status: how === "failed" ? "failed" : "done" } : s)),
    });
    this.runs.delete(key);
  }

  /**
    A subagent's own message (parent_tool_use_id): its model, the calls it makes as steps of its
    row, an agent it sends off in turn (a row of its own, under this one), its steps' results, and
    what it says, which once it ends is its report.
  */
  private agentSaid(m: SDKMessage, key: string, run: Run) {
    if (m.type === "assistant") {
      const said: Partial<NonNullable<ToolUpdate["agent"]>> = {};
      if (m.message.model && m.message.model !== "<synthetic>") said.model = `${this.o.provider ?? "claude"}:${m.message.model}`;
      const text = m.message.content.flatMap((b) => (b.type === "text" && b.text.trim() ? [b.text.trim()] : [])).join("\n\n");
      if (text) run.text = text;
      const steps = [...(run.agent.steps ?? [])];
      for (const b of m.message.content) {
        // Its thinking, where the model shows it: a thought between its steps (AgentStep "think"), not a tool. Its place in
        // `calls` keeps the steps and their call ids side by side.
        if (b.type === "thinking" && typeof b.thinking === "string" && b.thinking.trim()) {
          steps.push({ title: short(b.thinking.replace(/\s+/g, " ").trim(), 300), toolKind: "think", status: "done", at: Date.now() });
          run.calls.push("");
          continue;
        }
        if (b.type !== "tool_use") continue;
        const input = (b.input ?? {}) as Record<string, unknown>;
        const { title, path } = titleOf(b.name, input, this.o.cwd);
        steps.push({ title, toolKind: kindOf(b.name), status: "running", ...(path ? { path } : {}), at: Date.now() });
        run.calls.push(b.id);
        said.now = title;
        said.tools = Math.max(run.agent.tools ?? 0, run.calls.filter(Boolean).length);
        if (OUTLIVES.test(b.name)) this.lasting = true;
        if (b.name === "Agent" || b.name === "Task") {
          this.tools.set(b.id, { name: b.name, input });
          run.sink.tool({ key: b.id, tool: b.name, toolKind: "task", title, path, input: JSON.stringify(input, null, 2), status: "running", agent: this.sentOff(run.sink, b.id, b.name, input, title, path, key) });
        }
      }
      // The last 40, and the ids they go by with them.
      if (steps.length > 40) run.calls.splice(0, steps.length - 40);
      said.steps = steps.slice(-40);
      this.agentSays(key, said);
      return;
    }
    if (m.type !== "user" || !Array.isArray(m.message.content)) return;
    let changed = false;
    const steps = [...(run.agent.steps ?? [])];
    for (const b of m.message.content) {
      if (typeof b !== "object" || b.type !== "tool_result") continue;
      const i = run.calls.indexOf(b.tool_use_id);
      if (i >= 0 && steps[i]) {
        steps[i] = { ...steps[i], status: b.is_error ? "failed" : "done" };
        changed = true;
      }
      // An agent this one sent off has its answer.
      const out = typeof b.content === "string" ? b.content : Array.isArray(b.content) ? b.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") : "";
      this.returned(b.tool_use_id, undefined, out, Boolean(b.is_error));
    }
    if (changed) this.agentSays(key, { steps });
  }

  /**
    An agent's call returned, on its row: what it sent back, from the structured result where there
    is one, and its totals. Sent to the background, it only launched: it works on, a running agent
    whose call is done, and its end comes later (agentEnded). False when it wasn't an agent's call.
  */
  private returned(key: string, result: unknown, out: string, failed: boolean) {
    const run = this.runs.get(key);
    if (!run || !this.tools.has(key)) return false;
    run.status = failed ? "failed" : "done";
    const a = run.agent;
    const model = word(result, "resolvedModel");
    if (model) a.model = `${this.o.provider ?? "claude"}:${model}`;
    const status = word(result, "status");
    // A steer can move one its call waited on to the background, and then its call returns as well.
    const live = Boolean(a.taskId && this.tasks.has(a.taskId));
    if (!failed && (status === "async_launched" || status === "remote_launched" || (a.background && live))) {
      a.background = true;
      a.state = "running";
      this.agentSays(key, {}, this.shown(out).slice(0, 20000));
      // Its end came first (a quick one): it's over already.
      if (run.end) this.agentEnded(key, run.end);
      return true;
    }
    // Stopped, its call's error is Claude Code's word that it was ("[Request interrupted by user for tool use]"), not a report.
    const report = failed && a.state === "stopped" ? "" : agentReport(field(result, "content"), out);
    if (report) a.report = this.shown(report).slice(0, 8000);
    const tools = field(result, "totalToolUseCount");
    const tokens = field(result, "totalTokens");
    if (typeof tools === "number") a.tools = tools;
    if (typeof tokens === "number") a.tokens = tokens;
    // Its steps are over, whichever way they went.
    a.steps = (a.steps ?? []).map((s) => (s.status === "running" ? { ...s, status: failed ? "failed" : "done" } : s));
    a.now = undefined;
    if (a.state !== "stopped") delete a.state;
    this.agentSays(key, {}, this.shown(out).slice(0, 20000));
    this.runs.delete(key);
    return true;
  }

  /** The process is gone, or closed: what its agents were still doing ends with it, on their rows. */
  private endRuns(how: "failed" | "stopped") {
    for (const [key, run] of [...this.runs]) {
      if (run.status === "running") run.status = how === "failed" ? "failed" : "done";
      const steps = (run.agent.steps ?? []).map((s) => (s.status === "running" ? { ...s, status: "failed" as const } : s));
      if ((run.agent.state ?? "running") === "running") this.agentSays(key, { state: how, now: undefined, steps });
    }
    this.runs.clear();
  }

  /** Stops every task Claude Code still runs, in the background or not; their notifications then wake nothing. */
  private stopTasks() {
    const q = this.q;
    if (!q) return;
    for (const id of this.tasks.keys()) {
      this.hushed.add(id);
      void q.stopTask(id).catch(() => {});
    }
  }

  /**
    A steer goes in now, not after the step that's running.
    While a command or subagent runs in the foreground (a build, the tests), and nothing else does, it goes as "next", which
    Claude Code reads once the step's calls have returned, rather than "now", which would stop them. So that this doesn't wait
    for a long command, each of those calls is moved to the background (moveForSteer): its call returns at once, the work goes
    on and reports back when it ends, and Claude reads the steer meanwhile. Only the calls running as the steer goes are moved:
    one Claude starts after reading it (the tests it was asked to run) runs as it asked.
    Otherwise priority "now" cuts the model's current step short and Claude reads your message at once: its words, and a call
    that can't be moved (an MCP tool, a web fetch, a sidekick that may take half an hour), which "next" would wait behind. Running
    subagents are moved to the background first, waiting up to five seconds, so their work goes on and reports back instead of
    being lost. A turn that ended meanwhile takes no steer: the message goes as the next one instead.
    While Claude Code compacts the conversation mid-turn the steer goes as "next" as well: "now" would cut the compaction short, losing
    it and ending the turn with the context still full, where "next" waits for the compaction to end and joins the same turn.
    One sent as "next" that the turn ends before reading runs as a turn of its own after it, which the turn waits for (queued).
  */
  steer(text: string, files: string[] = []): boolean | Promise<boolean> {
    const q = this.q;
    const sink = this.sink;
    if (!q || !sink) return false;
    const signal = this.signal;
    const calls = [...this.open.keys()];
    const movable = calls.length > 0 && calls.every((id) => MOVABLE.has(this.open.get(id)!.name));
    const send = (priority: "now" | "next") => {
      // Not once Stop is pressed either, while it waited for a subagent to move: the turn winds down on the same process, which would start on it.
      if (this.q !== q || this.sink !== sink || signal?.aborted) return false;
      for (const f of files) this.attached.add(dirname(f));
      this.saysNoPdf(files, sink);
      const id = this.inbox.push(this.message(text, files), priority);
      this.sent.add(id);
      this.ends = false;
      this.steers.set(id, text);
      // Your words answer what was blocked before them.
      this.stuck = null;
      if (priority === "next") this.queued.add(id);
      return true;
    };
    if (this.compacting) return send("next");
    if (movable) {
      const sent = send("next");
      for (const id of calls) this.moveForSteer(id);
      return sent;
    }
    const agents = [...this.tasks.values()].filter((t) => !t.background && t.toolUseId && t.type !== "local_bash").map((t) => t.toolUseId!);
    if (!agents.length) return send("now");
    const moved = Promise.allSettled(agents.map((id) => q.backgroundTasks(id)));
    let timer: NodeJS.Timeout | undefined;
    return Promise.race([moved, new Promise((r) => (timer = setTimeout(r, 5000)))]).then(() => (clearTimeout(timer), send("now")));
  }

  /** Whether a call of the main thread still runs in the foreground: not begun in the background, nor moved there since. */
  private foreground(id: string) {
    const call = this.open.get(id);
    if (!call || call.moved || this.tools.get(id)?.input.run_in_background === true) return false;
    return ![...this.tasks.values()].some((t) => t.toolUseId === id && t.background);
  }

  /**
    Moves a command or subagent of the main thread that a steer waits on to the background, once it has run `waits.steer`
    (Claude Code can't move one it hasn't registered as a task yet, about three seconds after its call). Claude Code answers
    false while it hasn't: it's asked again every `waits.steerEvery`, for `waits.steerFor`. It stops asking once the call
    returned, the turn ended or was stopped: Stop stops the work, it never moves it, and one a move reached just as Stop was
    pressed is stopped as soon as it's moved. Background tasks switched off for the session (CLAUDE_CODE_DISABLE_BACKGROUND_TASKS)
    make it throw: the steer then waits for the call to return.
  */
  private moveForSteer(id: string) {
    const q = this.q;
    const sink = this.sink;
    const signal = this.signal;
    const call = this.open.get(id);
    if (!q || !sink || !call || this.moving.has(id) || !this.foreground(id)) return;
    const pause = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
    const wanted = () => this.q === q && this.sink === sink && !signal?.aborted && this.foreground(id);
    this.moving.add(id);
    void (async () => {
      await pause(call.at + waits.steer - Date.now());
      for (const end = Date.now() + waits.steerFor; wanted(); await pause(waits.steerEvery)) {
        const moved = await q.backgroundTasks(id).catch(() => undefined);
        if (moved === undefined) return;
        if (moved) {
          call.moved = true;
          if (signal?.aborted && this.q === q) this.stopMoved(id);
          return;
        }
        if (Date.now() >= end) return;
      }
    })().finally(() => this.moving.delete(id));
  }

  /** A call moved to the background after Stop was pressed: its task is stopped, now or once Claude Code says it started. */
  private stopMoved(id: string) {
    const task = [...this.tasks].find(([, t]) => t.toolUseId === id)?.[0];
    if (!task) return void this.stopOnStart.add(id);
    this.hushed.add(task);
    void this.q?.stopTask(task).catch(() => {});
  }

  owes() {
    return this.owed;
  }

  /**
    A thinking block begins in message `msg`. The second in a row, on a model that writes its updates as thinking, is held
    (writesUpdatesAsThinking): true then. An empty one still counts, as the first comes empty when thinking isn't shown.
  */
  private thinks(msg: string, model: string | undefined, key: string, sink: TurnSink) {
    this.unhold(sink, false);
    const second = this.thought === msg && writesUpdatesAsThinking(model || this.mainModel || this.o.model || "");
    this.thought = msg;
    if (second) this.held = { key, text: "" };
    return second;
  }

  /** The block after a held one began (`tool`: a tool call), or its message ended: it shows, as text only before a tool call and only when it says something. */
  private unhold(sink: TurnSink, tool: boolean) {
    const h = this.held;
    this.held = null;
    if (!h?.text) return;
    if (tool && h.text.trim()) {
      this.said = true;
      sink.text(h.text, h.key);
    } else sink.reasoning(h.text, h.key);
  }

  /**
    Claude Code said its Auto can't run in this session (`said`: its safety check doesn't run here, often because the
    session goes elsewhere, someone's own ANTHROPIC_BASE_URL say), so it refuses every call. The session goes on as Edits on
    its own, said once, and another service is named only when the session goes through one. A run of missing safety
    verdicts, or of calls the check keeps giving no result for, is the check failing for now, not for the session: Claude
    Code stops the turn and says starting again "may" stop the same way (its auto_mode_stop_no_verdict and
    auto_mode_stop_no_result_for_calls), so Auto stays. False when it isn't at Auto, already went, or only failed for now.
  */
  private autoGone(sink: TurnSink, said: string) {
    if (this.access !== "auto" || this.noAuto || /no safety verdict|keeps giving no result/i.test(said)) return false;
    this.noAuto = true;
    this.gone = true;
    void this.q?.setPermissionMode(modeOf("auto", true)).catch(() => {});
    const text = elsewhere(this.o.env) || /\bgo(?:es)? through\b/i.test(said) ? OTHER_SERVICE : "Auto can't run in this session: Claude Code's safety check doesn't run for it. So Liner Code stands in for it: it edits files and runs routine commands by itself, and asks about the rest.";
    sink.notice(`${text} Send again what was refused.`);
    return true;
  }

  /**
    Claude Code started in another mode than the Auto it was asked for, and says why once a session: the settings that turn
    auto mode off when the files say so (autoOffBy), rather than another service when it's Claude's own settings. Your own or
    the project's settings, or no reason given: the session goes on as Edits on its own, as where Auto's check can't run
    (autoGone). An organization's: it stays in the mode Claude Code started in, which asks, and nothing of Liner Code's own
    Auto (its routine commands) stands in, since that would go round the organization's policy.
  */
  private async autoRefused(sink: TurnSink) {
    if (this.access !== "auto" || this.noAuto || this.refused) return;
    this.refused = true;
    const by = await autoOffBy(this.o.env, this.o.cwd).catch(() => undefined);
    if (this.access !== "auto" || this.noAuto) return;
    if (by === "managed") return sink.notice(`Auto can't run in this session: ${AUTO_OFF_BY.managed}, so Claude Code asks before it acts. Liner Code doesn't stand in for it: at Auto, edits and read-only commands still go ahead, and the rest come to you.`, undefined, { once: true });
    this.noAuto = true;
    void this.q?.setPermissionMode(modeOf("auto", true)).catch(() => {});
    const text = by
      ? `Auto can't run in this session: ${AUTO_OFF_BY[by]}. So Liner Code stands in for it: it edits files and runs routine commands by itself, and asks about the rest. Turn the setting off to get Claude Code's own Auto back.`
      : elsewhere(this.o.env)
      ? OTHER_SERVICE
      : "Auto can't run in this session: Claude Code started without its auto mode and didn't say why (some models have none). So Liner Code stands in for it: it edits files and runs routine commands by itself, and asks about the rest.";
    sink.notice(text, undefined, { once: true });
  }

  /** Mid-turn: Claude Code takes a new permission mode in place, its turn under way too (setPermissionMode); its refusal stops the turn. */
  async setAccess(access: Access) {
    if (access === this.access) return true;
    // A higher level never stops a turn: one started with its reading tools alone goes on reading, and starts again at the next (update).
    if (this.readers || (this.boxed && this.access === "read")) return true;
    // Held from this moment, not from when Claude Code has taken the new mode: a step it asks for meanwhile is judged at Read only.
    this.lowering = access === "read";
    if (this.lowering) this.wall?.still(true);
    try {
      return await this.update({ model: this.o.model, effort: this.o.effort, access, fast: this.o.fast }).catch(() => false);
    } finally {
      // One that couldn't be changed in place is stopped or opened again by the runtime: until then it stays held.
      if (this.access === access) this.lowering = false;
      this.wall?.still(this.onlyLooks());
    }
  }

  /** The project's own files run in its process, and changed since you trusted them (a pull, say): it opens again without them, and asks. */
  outdated() {
    return Boolean(this.q) && !this.without && !this.o.sealed && !this.o.plain && leftOut(this.o.cwd, this.access === "full", this.o.dirs);
  }

  /** Fast switched off and Claude Code not having answered yet: an update waits for it, so a Fast switched on again right after isn't taken off under it. */
  private slowing: Promise<void> | undefined;
  /** Fast was switched off: Claude Code is told at once, so a turn it begins by itself (a background task ended) isn't billed for it. One that won't take it is dealt with by the next turn's update. False and not null, which only takes back what was told to the running process: a session started in Fast went on asking for it, and being billed for it (2.1.358, seen). */
  fastOff() {
    if (!this.o.fast) return Promise.resolve();
    const q = this.q;
    return (this.slowing = Promise.resolve(q?.applyFlagSettings({ fastMode: false })).then(() => void (this.q === q && (this.o.fast = undefined))));
  }

  async update(o: Pick<OpenOptions, "model" | "effort" | "access" | "fast" | "compactAt">) {
    await this.slowing?.catch(() => {});
    // A resume begun ahead of your message (warm) still opening: changed in place only once it's up, and not waited on for long;
    // one that isn't up in time, or failed, is reopened by the runtime with the new settings instead.
    const opened = this.opened;
    if (opened) {
      let timer: NodeJS.Timeout | undefined;
      const up = await Promise.race([opened.then(() => true, () => false), new Promise<boolean>((r) => (timer = setTimeout(() => r(false), waits.settle)))]);
      clearTimeout(timer);
      if (!up) return false;
    }
    const q = this.q;
    this.owed = false;
    if (!q) {
      Object.assign(this.o, o);
      this.access = o.access;
      return true;
    }
    // One that runs the project's own files goes to a level where the folder isn't trusted for them only by starting again without
    // them, even if that ends what it runs in the background (claude-trust.ts). Its hooks are off from now: SessionEnd is one of them.
    if (o.access !== this.access && !this.o.sealed && !this.o.plain && !this.without && leftOut(this.o.cwd, o.access === "full", this.o.dirs)) {
      this.leaving = q;
      await this.hooksOff(q);
      return false;
    }
    // Started with its reading tools alone, it has nothing to work with at a higher level: it starts again, resuming.
    if (this.readers && o.access !== "read") return false;
    // Nor is your own sandbox switched off or on again in a running process.
    if (this.boxed && !this.o.side && (o.access === "read") !== (this.access === "read")) return false;
    // The project's own hooks and .mcp.json servers (claude-trust.ts) load as the process starts. One that holds them back
    // starts again with them at Full between turns, unless that would end what runs in the background: then they wait for its
    // next start, as a higher level never stops a turn.
    if (o.access !== this.access && !this.o.sealed && !this.o.plain) {
      const out = leftOut(this.o.cwd, o.access === "full", this.o.dirs);
      // Nothing there to miss: it goes on as it is.
      if (!out && this.holding && !this.sink && !(await this.lingers())) return false;
    }
    try {
      if (o.effort !== this.o.effort) {
        // Both keys, or a new level on its own turns ultracode off.
        const level = sdkEffort(o.effort);
        const set = level ? await q.applyFlagSettings({ effortLevel: level, ultracode: o.effort === "ultracode" ? true : null }).then(() => true, () => false) : false;
        // It can't be changed in place (and a level can't be cleared in place): reopen with resume for that, unless
        // that would end what runs in the background, a dev server say.
        const stays = !set && (await this.lingers());
        if (!set && !stays) return false;
        if (!set) {
          // Left as it was, so the next turn tries again, and you aren't shown a level it isn't on.
          o = { ...o, effort: this.o.effort };
          this.owed = true;
          this.owedNote = "Claude Code kept its effort for now: changing it would end what runs in the background.";
        }
      }
      // Off before the model moves, on after it: Claude Code never runs a turn, or checks a model, at a speed you didn't ask for there.
      // One that doesn't take it throws, and the session opens again with what you asked for (below).
      if (this.o.fast && !o.fast) await q.applyFlagSettings({ fastMode: false });
      if (o.model !== this.o.model) await q.setModel(o.model || undefined);
      if (o.fast && !this.o.fast) await q.applyFlagSettings({ fastMode: true });
      if ("compactAt" in o && !(await this.compactsAt(o.compactAt))) return false;
      // Held closer before the level goes down, and let go only once it is up.
      if (this.skillsStill(o.access) && !this.skillsStill(this.access)) await q.applyFlagSettings({ disableSkillShellExecution: true });
      // Messages from other sessions wait before the level is Full, and until it is no more.
      if (o.access === "full" && this.access !== "full") await this.peersWait(q, true);
      if (o.access !== this.access) await q.setPermissionMode(this.mode(o.access));
      if (this.access === "full" && o.access !== "full") await this.peersWait(q, false);
      if (this.skillsStill(this.access) && !this.skillsStill(o.access)) void Promise.resolve().then(() => q.applyFlagSettings({ disableSkillShellExecution: false })).catch(() => {});
    } catch {
      // Claude Code refused (auto mode isn't there for this account or model, say). Reopened with it, the turn in hand goes on.
      return false;
    }
    Object.assign(this.o, o);
    this.access = o.access;
    this.wall?.still(this.onlyLooks());
    return true;
  }

  /** Asks Claude Code how big a context it works to, once for each model it answers with: the composer's ring and the Context panel then say the same. */
  private async sizeUp(model: string) {
    if (this.sized === model) return;
    this.sized = model;
    const u = await Promise.resolve(this.q?.getContextUsage?.({ detail: "summary" })).catch(() => undefined);
    if (u && u.maxTokens > 0) this.window = { model, max: u.maxTokens, ...(u.isAutoCompactEnabled && u.autoCompactThreshold ? { at: u.autoCompactThreshold } : {}) };
  }

  /** Claude Code's own /context, from the last answer's usage and its estimates (no token-count calls), source by source. */
  async context(): Promise<ContextUse | null> {
    if (!this.q) return null;
    const u = await this.q.getContextUsage({ detail: "summary" });
    const parts = u.categories.filter((c) => c.tokens > 0).map((c): ContextPart => ({ name: c.name, tokens: c.tokens, kind: c.kind ?? (c.isDeferred ? "deferred" : "used") }));
    const deferred = parts.filter((p) => p.kind === "deferred").reduce((n, p) => n + p.tokens, 0);
    return { used: u.totalTokens, max: u.maxTokens, parts, sources: contextSources(u), compactAt: u.autoCompactThreshold, autoCompact: u.isAutoCompactEnabled, deferred: deferred || undefined };
  }

  /**
    Nothing would end or be lost with its process now (ProviderSession.settled): no turn of yours or of its own under way or
    offered, no task (a command or an agent in the background, a monitor), no agent still at work, nothing it set to wake it
    later, and a conversation it resumes (`o.resume`, set as its first turn began). Nothing it holds for the next turn either:
    your words that a Stop kept from it (unsent), and what came while no turn ran (a background task's word, which the next turn shows) beyond its own start's init:
    letting it go would lose "a background task failed". Not while a
    turn we let go of still runs in it (draining: after a Stop, or a turn about stopped work, until its result). And not when
    Claude Code refused a call because its Auto can't run here (autoGone): reopened at Auto, it would have a call refused
    again before it found out. A plan approved from Read only puts the thread at Auto too, and Auto answered with another
    mode at the start (autoRefused) comes the same way from a reopen's init, its notice said once a thread, so neither keeps
    the process.
  */
  settled(): boolean | Promise<boolean> {
    if (!this.quiet()) return false;
    // Nor while something it sent off from its tree (`nohup … &`, setsid) still runs, which its close would end: kept, as its
    // tasks are. Only a process it really started can have left anything.
    if (!this.owns.some((o) => o.pid !== undefined)) return true;
    return this.detached().then((left) => !left.length && this.quiet(), () => false);
  }

  /** settled() as far as can be told without looking at processes. */
  private quiet() {
    if (this.closed || !this.o.resume || this.o.fork || this.sink || this.waking || this.opened || this.linking || this.lasting || this.draining || this.cutting) return false;
    if (this.gone || this.unsent !== undefined || this.access !== this.o.access) return false;
    // An agent whose row would say it stopped as the process goes (endRuns) is one still at work.
    if (this.tasks.size || [...this.runs.values()].some((r) => r.status === "running" || (r.agent.state ?? "running") === "running")) return false;
    return this.idle.every((m) => m.type === "system" && m.subtype === "init");
  }

  /** Its processes still running as the engine's own children (a pid of one that exited may have been given out again). */
  private roots(all: Started[], owns = this.owns) {
    return owns.flatMap((o) => (o.pid && !o.gone && all.some((p) => p.pid === o.pid && p.ppid === process.pid) ? [o.pid] : []));
  }

  /**
    Remembers what is below its processes now, each with its start (strays.ts): while a command or a task of its runs, and once
    more as the last ends.
  */
  private async look() {
    const busy = this.open.size > 0 || this.tasks.size > 0;
    const was = this.ran;
    this.ran = busy;
    if ((!busy && !was) || !this.owns.some((o) => o.pid && !o.gone)) return;
    const all = await (busy ? lately(claudeLooks.list, claudeLooks.every / 2) : claudeLooks.list()).catch(() => [] as Started[]);
    for (const pid of this.roots(all)) this.strays.see(all, pid);
  }

  /**
    What its processes started that has left their tree and still runs: carrying the marker of one of them, or seen below one
    while a command ran and still the same process. Its close ends those, so an idle close and a reopen wait. A listing that
    doesn't answer leaves Claude Code's own children among them: kept rather than ended, never the reverse.
  */
  async detached(): Promise<number[]> {
    const owns = this.owns.filter((o) => o.pid !== undefined);
    if (!owns.length || process.platform === "win32") return [];
    const [all, ...carried] = await Promise.all([claudeLooks.list().catch(() => [] as Started[]), ...owns.map((o) => claudeLooks.marked(o.mark).catch(() => new Set<number>()))]);
    // Claude Code itself carries its marker too, and so does what still runs below it, a background task's command among them.
    const tree = new Set(owns.map((o) => o.pid!));
    for (const pid of this.roots(all)) for (const p of below(all, pid)) tree.add(p.pid);
    const left = new Set<number>();
    for (const pids of carried) for (const pid of pids) if (!tree.has(pid)) left.add(pid);
    for (const p of this.strays.left(all)) if (!tree.has(p.pid)) left.add(p.pid);
    return [...left];
  }

  /** What runs of it in the background, for a session that is to go on on another computer (ProviderSession.leftRunning). */
  async leftRunning() {
    const named = [...this.tasks.values()].map((t) => t.description || "an agent");
    return named.length || !(await this.lingers()) ? named : ["something in the background"];
  }

  /** Whether its close would end something still running: a task of its, or what left its tree (detached). */
  private async lingers() {
    return this.tasks.size > 0 || (await this.detached().catch(() => [])).length > 0;
  }

  /**
    After Claude Code's process has gone: whatever still carries the marker of any process this session started since the last
    close, and whatever was seen below one and still runs as the same process (a command sent off with nohup or setsid, which
    the SDK's close leaves running), children first, and checked gone (exec.ts endAll). `now`: its tree as the close began.
  */
  private sweep(owns: Own[], seen: Seen, now: Promise<Started[]>, gone: Promise<void>): Promise<void> {
    const carrying = async (mark: Mark) => {
      const pids = await claudeLooks.marked(mark);
      return pids.size ? (await claudeLooks.list()).filter((p) => pids.has(p.pid)) : [];
    };
    // Each listed again just before it's ended: the same start, or it's another process.
    const strays = async () => seen.left(await claudeLooks.list());
    return now
      .then((all) => {
        for (const pid of this.roots(all, owns)) seen.see(all, pid);
      })
      // Not before Claude Code has gone: its SessionEnd hooks carry its marker too.
      .then(() => gone)
      .then(() =>
        Promise.all([
          ...owns.map((own) =>
            carrying(own.mark)
              .then((left) => endAll(left, () => carrying(own.mark)))
              .then(() => undefined, () => undefined)
              // The marker goes with the process that held it, once nothing holds it.
              .finally(() => (own.wall?.close(), void letGo(own.mark.file))),
          ),
          ...(seen.size ? [strays().then((left) => endAll(left, strays)).then(() => undefined, () => undefined)] : []),
        ]),
      )
      .then(() => undefined);
  }

  /**
    Ends Claude Code's process; settles once it has exited, so whoever waits (Runtime.ending) opens the next one on this
    conversation only then, not beside the old process still running its SessionEnd hooks. The SDK's own return() waits for
    the process (Query.performCleanup awaits the transport's waitForExit, bounded: stdin's end, a grace of about 2 s, then a kill).
    Bounded here too (CLOSE_WAIT_MS): one that doesn't settle in time is let go, rather than holding the next turn for good.
  */
  canCompact() {
    return true;
  }

  close(): Promise<void> {
    // A resume's check begun ahead of a message ends here rather than at its own time limit.
    this.closed = true;
    this.opened = null;
    this.unwarm.abort();
    this.unwatch?.();
    this.unwatch = undefined;
    const q = this.q;
    const stale = this.outdated();
    const all = this.owns.splice(0);
    // One that never started has nobody using its wall.
    for (const o of all) if (o.pid === undefined) o.wall?.close();
    const owns = all.filter((o) => o.pid !== undefined);
    clearInterval(this.watch);
    this.watch = undefined;
    this.ran = false;
    const seen = this.strays.take();
    // Its tree, read before the process is told to go: once it has gone, what it started is pid 1's.
    let timer: NodeJS.Timeout | undefined;
    const now = owns.length && process.platform !== "win32" ? Promise.race([claudeLooks.list().catch(() => [] as Started[]), new Promise<Started[]>((r) => (timer = setTimeout(() => r([]), CLOSE_LOOK_MS)))]).finally(() => clearTimeout(timer)) : null;
    const ended = this.leave(q, this.inbox, stale);
    this.q = null;
    // A turn Claude Code began by itself and nobody ran goes with the process.
    if (this.waking) this.waking.pending = false;
    this.waking = null;
    this.idle = [];
    this.tasks.clear();
    // What its agents were still doing goes with the process.
    this.endRuns("stopped");
    this.release(null);
    for (const id of [...this.tails.keys()]) this.untail(id);
    // A process Stop gave up on is waited for too, till it's gone (cut, bounded by endAll).
    const cutting = this.cutting ?? Promise.resolve();
    let cap: NodeJS.Timeout | undefined;
    const gone = !ended ? cutting : Promise.all([cutting, Promise.race([Promise.resolve(ended).then(() => {}, () => {}), new Promise<void>((r) => (cap = setTimeout(r, CLOSE_WAIT_MS)))])]).then(() => {}).finally(() => clearTimeout(cap));
    // What it sent off from its tree goes too, the quit's close among them (main.ts drops the marker folder after it): left
    // running, nothing would end it, and the next engine's sweep couldn't find it.
    return now ? this.sweep(owns, seen, now, gone) : gone;
  }
}

export const claude: Provider = {
  id: "claude",
  async detect(env): Promise<ProviderInfo> {
    const path = which("claude", env);
    const base = { id: "claude" as const, label: "Claude Code", adapter: true, login: "claude auth login", models: FALLBACK, modelsFrom: "builtin" as const, supports: { approvals: true, resume: true, effort: true, plan: true, compact: true } };
    if (!path) {
      const install = installOf({ npm: "@anthropic-ai/claude-code", script: "curl -fsSL https://claude.ai/install.sh | bash", dir: ".local/bin", then: "claude auth login" }, env);
      return { ...base, available: false, detail: notInstalled("Claude Code", install), install };
    }
    const [version, status] = await Promise.all([versionOf(path, env), run(path, ["auth", "status"], { env, timeout: 15000 })]);
    // Claude Code's own answer; Liner Code never sees the sign-in itself. An older claude has no `auth status`.
    let signedIn: boolean | undefined;
    try {
      signedIn = Boolean((JSON.parse(status.stdout) as { loggedIn?: boolean }).loggedIn) || Boolean(env.ANTHROPIC_API_KEY);
    } catch {}
    return { ...base, available: true, version, signedIn, detail: signedIn === false ? "Not signed in: run claude auth login, or add an Anthropic key" : "Uses your Claude Code sign-in" };
  },
  models: listModels,
  async commands(env, cwd) {
    const out = leftOut(cwd, false);
    // A project you haven't trusted has none of its skills in a session below Full, so none are offered.
    const skills = skillsIn([join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "skills"), ...(out ? [] : [join(cwd, ".claude", "skills")])]);
    const names = new Set(skills.map((x) => x.name));
    // Listing commands is no session, and nobody chose a level for it: a project you haven't trusted runs none of its own hooks or servers for it.
    const list = await probe(env, cwd, (q) => q.supportedCommands(), out ? ["user"] : ["user", "project", "local"], "Claude Code didn't list its commands in time.");
    if (!list) return { commands: [], skills };
    const commands = list.filter((c) => !names.has(c.name)).map((c) => ({ name: c.name, description: c.description, hint: c.argumentHint || undefined, source: "tool" as const }));
    // Plugin skills show as commands named "plugin:skill"; they're skills too.
    for (const c of list) if (c.name.includes(":") && !names.has(c.name) && /skill/i.test(c.description)) skills.push({ name: c.name, description: c.description });
    return { commands, skills };
  },
  // Unreadable settings say nothing: a refused Auto still says why in the session (autoRefused).
  autoOff: async (env, cwd) => {
    const by = await autoOffBy(env, cwd).catch(() => undefined);
    return by && autoOffNote(by);
  },
  async limits(env, scratch) {
    type Win = { utilization: number | null; resets_at: string | null } | null | undefined;
    mkdirSync(scratch, { recursive: true });
    const u = await probe(env, scratch, (q) => (q as unknown as { usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET?: (o: { skipBehaviors: boolean }) => Promise<{ subscription_type: string | null; rate_limits_available: boolean; rate_limits: Record<string, Win> | null }> }).usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET?.({ skipBehaviors: true }) ?? Promise.resolve(null));
    if (!u) return null;
    if (!u.rate_limits_available) return { plan: u.subscription_type ?? undefined, windows: [], detail: "No plan limits: this sign-in bills by the token." };
    // On a plan, Claude Code may not have fetched them yet: each turn's rate limit events fill them in.
    if (!u.rate_limits) return { plan: u.subscription_type ?? undefined, windows: [], detail: "Claude Code didn't say yet. They show after a turn on it." };
    // The call also returns keys that aren't windows (spend, breakdowns, codenamed experiments): only the
    // five-hour and weekly windows with a number are a plan's limits.
    const windows = Object.entries(u.rate_limits).flatMap(([k, w]) =>
      w && typeof w.utilization === "number" && /^(five_hour|seven_day)/.test(k)
        ? [{ label: WINDOWS[k] ?? k.replace(/_/g, " "), usedPercent: w.utilization, resetsAt: w.resets_at ? Date.parse(w.resets_at) : undefined, ...windowKind(k) }]
        : [],
    );
    return { plan: u.subscription_type ?? undefined, windows };
  },
  // A plain or one-off read is never warmed (ClaudeSession.warm), and the runtime warms neither.
  warms: () => true,
  open: (o) => new ClaudeSession(o),
};
