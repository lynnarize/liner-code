/*
  Any agent that speaks the Agent Client Protocol (JSON-RPC over stdio): Hermes (`hermes acp`),
  OpenCode (`opencode acp`), Cursor (`cursor-agent acp`), Grok Build (`grok agent stdio`), Google's
  Antigravity CLI (`agy acp`), and any agent you add from the ACP registry or as a command of your
  own. The engine is the client: it
  answers the agent's permission requests with the approval card, and reads and writes files for
  it inside the project.
*/
import { constants, existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, type Dirent } from "node:fs";
import { open as openFile, stat, mkdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep, win32, type PlatformPath } from "node:path";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { ACCESS, ACCESS_NAMES, compactsFrom, SWARM_SETTLE_MS } from "../../../contracts/src/index.ts";
import type { Access, AgentStep, CommandInfo, EffortInfo, ModelInfo, PlanEntry, ProviderId, ProviderInfo, Question, ToolKind, Usage } from "../../../contracts/src/index.ts";
import { randomBytes } from "node:crypto";
import { ANSI, below, closesOnExit, endAll, jsonLines, killTree, marked, markedPids, markFile, marking, noEscapes, processes, RUN_ENV, run, spawn, stillGit, tailLines, THREAD_ENV, threadMark, versionOf, which, type Mark, type Proc } from "../exec.ts";
import { VERSION } from "../version.ts";
import { argvLine, commandRisk, gitPlace, isDestructive, leavesMac, literalDollars, QUOTES, routine, ruleFor, shellWords, unwrapped, wordsNamed } from "../risk.ts";
import { onlyReads } from "../reads.ts";
import { linerTitle } from "../agent-tools.ts";
import { TOOLS } from "../liner-tools.ts";
import { GROUP_TOOL_NAMES } from "../bot-tools.ts";
import { signInFiles } from "../sign-ins.ts";
import { OWN_CHAT_TOOL_NAMES } from "../bot-wake-tools.ts";
import { acpCommands, acpModelRequest, acpModels, acpOnce, agyModels, opencodeApiIn, thoughtLevels } from "./models.ts";
import { imagePart } from "./attachments.ts";
import { installOf, notInstalled, type Install } from "./install.ts";
import { pickedParts } from "./picked.ts";
import { goKeys, goUsage, hermesGoKey } from "./opencode-go.ts";
import { AGY_BOT_CHECK, AGY_OWN_CHECK, AGY_BOTS_FROM, AGY_NOT_BARE, agyBotsHere, agyDir, agyNotes, agyReads, agySettings, AGY_OWN_FROM, begunHere, CHANGED, didNothing, inTurn, keptAs, laidStill, layChat, layOwn, layWork, loosened, neverRan, serverFrom, setAside, notHeld, running, turnedDown, unreadRules, type AgyLaid } from "./agy-chat.ts";
import { asksToRead, commandStartsPrograms, inAny, inputStartsPrograms, realOf, startsPrograms } from "./agy-places.ts";
import { agyUnfit, lookAtAgy, lookAtOwn, lookAtWork } from "./agy-check.ts";
import { linerServer } from "../mcp-server.ts";
import { AGENT_CHAT, AGENT_CHAT_MS, agentAt, type CliAgent, heardAgent, LINER_CLI, LINER_CLI_ALONE_FROM, LINER_CLI_BOTS_FROM, LINER_CLI_TEAMS_FROM, linerCliVersion, notOnlyBots, saidByCli, saidChat, sessionWords, STEER, STOP_AGENT, TOOLS as ASK_TOOLS } from "./liner-cli.ts";
import { chatOnly } from "../bot-words.ts";
import { commandOf as slashOf, openOpenCodeServer, opencodeCatalogue, opencodeModels, runsByItself, shellLineIn } from "./opencode-server.ts";
import { askToTrust, heldFor, HERMES_HELD, OPENCODE_HELD, OPENCODE_STILL, ownFiles, projectWordsFor, type OwnTool } from "./project-files.ts";
import { inertSlashes, LINER_WAIT_SEC, lookedFor, ResumeFailed, RunnerExited, saysOf, scrub, type OpenOptions, type Provider, type ProviderSession, type ToolUpdate, type TurnSink, type TurnText } from "./types.ts";
import { besides, moreUnsent, withUnsent } from "./unsent.ts";
import type { Connection } from "../addons.ts";

type Json = Record<string, unknown>;
type Msg = { jsonrpc: "2.0"; id?: number | string; method?: string; params?: Json; result?: Json; error?: { code: number; message: string; data?: unknown } };
/** How much of a tool's output the app gets, its end; the running output reaches it a few times a second. */
const OUTPUT_MAX = 20000;
/** The tools a bot's chat may have, a group chat's too: Liner Code's server offers each chat its own of them (liner-tools.ts toolsFor). */
const CHAT_TOOLS = [...new Set([...OWN_CHAT_TOOL_NAMES, ...GROUP_TOOL_NAMES])];
/** A compaction: the agent's own command, which it reads as one only with nothing in front of it. */
const COMPACT = /^\/compact\s*$/;
/** A command of the agent's that is its own compaction, however it writes the name. */
const isCompact = (c: { name: string }) => c.name.replace(/^\//, "").toLowerCase() === "compact";
const OUTPUT_EVERY_MS = 250;
/** How long a close waits to read what its agent's process started before it ends it anyway (close). */
const CLOSE_LOOK_MS = 1500;
/** ACP's auth_required. */
const AUTH_REQUIRED = -32000;
type ToolCall = { toolCallId: string; title?: string; kind?: string; status?: string; content?: Json[]; locations?: { path: string }[]; rawInput?: unknown; rawOutput?: unknown; name?: unknown; _meta?: unknown };
/**
  The tool's own name where the agent gives one beside its title (Antigravity: "mcp_liner_design_frame", titled "Run
  mcp_liner_design_frame"), else its title. A call marked as an MCP call (_meta.is_mcp_tool_call, as Antigravity's ACP server
  marks one, naming its server and tool in its input) reads as the wrapper.
*/
const nameOf = (call: ToolCall) => ((call._meta as Json | undefined)?.is_mcp_tool_call === true ? "call_mcp_tool" : typeof call.name === "string" && call.name ? call.name : call.title);

/**
  A command's output as the agent sends it while it runs. An agent that reads `terminal_output: true` in the client's
  capabilities' _meta (codex-acp, src/thread.rs supports_terminal_output; claude-agent-acp, dist/tool-calls/client-capabilities.js)
  stops putting a command's output in its content and sends it in the _meta of tool_call_update instead: terminal_info when
  it starts, terminal_output pieces ({ terminal_id, data }) to be put end to end, terminal_exit ({ exit_code, signal }) when it
  ends. `_delta` is the appending form
  claude-agent-acp sends a client that asks for it by that name; Liner Code doesn't, but takes it the same way.
*/
const TERMINAL_KEYS = ["terminal_info", "terminal_output", "terminal_output_delta", "terminal_exit"];
/** How a call's streamed output stands: its end only, once it's long (`cut`), and the exit code once it has one. */
type Term = { data: string; cut: boolean; exit?: number; /** How long all of it was, where `data` is only its end. */ whole?: number };
/**
  A command's output as a person reads it: no colour or cursor codes (CSI, OSC and the short escapes), CRLF as a new line,
  and a line a progress bar redrew with \r as its last draw only.
  As runtime.ts clean, for output the terminal pane doesn't draw.
*/
export const plainOutput = (data: string) => data.replace(ANSI, "").replace(/\r\n/g, "\n").replace(/^[^\n]*\r(?=[^\n])/gm, "").replace(/\r/g, "");
/** The same output again, as some agents also send it as content at the end (in a code fence): not shown twice. */
const sameOutput = (data: string, text: string) => {
  const t = (/^```[^\n]*\n([\s\S]*?)\n?```\s*$/.exec(text.trim())?.[1] ?? text).trim();
  const d = data.trim();
  return Boolean(t && d && (d.includes(t) || t.includes(d)));
};

const KIND: Record<string, ToolKind> = { read: "read", edit: "edit", delete: "edit", move: "edit", search: "search", execute: "exec", think: "think", fetch: "fetch" };
/**
  A path an agent names as a file it changes, as given, when Liner Code reads it where the agent will: not a blank, a NUL, `~`,
  a URL or a drive's prefix, or a backslash on a Mac, any of which the agent may take for another file than one joined to the
  project would be. Undefined for those.
*/
function checkable(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) return undefined;
  if (isAbsolute(value)) return value;
  if (value.startsWith("~") || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return undefined;
  if (sep === "/" && value.includes("\\")) return undefined;
  return value;
}
/** An edit that names more files than this is taken as one that doesn't say which. */
const CHANGED_MAX = 256;
/**
  Every file one update of a call says it changes: its locations, its diffs (and each of a diff's `changes`), and the path, filePath
  and file_path of its input, as OpenCode, Hermes and agy each name one somewhere else. Null when a part names none Liner Code can
  check (a location or a diff with no path, content of a kind it doesn't know): such an edit asks, whatever else it names.
*/
export function changedPaths(call: { locations?: unknown; content?: unknown; rawInput?: unknown }): string[] | null {
  const out = new Set<string>();
  let whole = true;
  const take = (value: unknown) => {
    const path = checkable(value);
    if (path === undefined) whole = false;
    else out.add(path);
  };
  const { locations, content, rawInput } = call;
  if (Array.isArray(locations)) for (const l of locations) take((l as Json | null)?.path);
  else if (locations != null) whole = false;
  if (Array.isArray(content))
    for (const c of content as (Json | null)[]) {
      if (c?.type === "content" || c?.type === "terminal") continue;
      if (c?.type !== "diff") whole = false;
      else if (c.changes == null) take(c.path);
      else if (!Array.isArray(c.changes)) whole = false;
      else {
        if (c.path != null) take(c.path);
        for (const x of c.changes as (Json | null)[]) {
          if (x?.operation === "move") (take(x.oldPath), take(x.path));
          else if (x?.operation === "add" || x?.operation === "delete" || x?.operation === "modify" || x?.operation === "copy") take(x.path);
          // One it doesn't know may write where its fields don't show.
          else whole = false;
        }
      }
    }
  else if (content != null) whole = false;
  const input = rawInput && typeof rawInput === "object" && !Array.isArray(rawInput) ? (rawInput as Json) : undefined;
  for (const key of ["path", "filePath", "file_path"]) if (input?.[key] != null) take(input[key]);
  return whole && out.size <= CHANGED_MAX ? [...out] : null;
}
/** Both, as one call's files over its updates: they only grow, and once one didn't say, none does. */
const morePaths = (had: string[] | null | undefined, now: string[] | null) => {
  if (had === null || now === null) return null;
  const all = [...new Set([...(had ?? []), ...now])];
  return all.length > CHANGED_MAX ? null : all;
};

/**
  An update_steps step's status as the Plan card has them. agy says pending, in_progress and done,
  and any other status is passed on as it comes; a Plan entry here is only pending, in progress or completed, so another goes to
  the nearest: one that says it's finished completed, one that says it's running in progress, anything else (failed, cancelled,
  a word Liner Code doesn't know) pending, never ticked off as done.
*/
export const stepStatus = (status: unknown): PlanEntry["status"] => {
  const s = typeof status === "string" ? status.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
  if (/^(done|complete|completed|finished|skipped)$/.test(s)) return "completed";
  if (/^(in_progress|running|active|started|working|doing)$/.test(s)) return "in_progress";
  return "pending";
};

/** What OpenCode's own rules keep back from reading by itself: .env files, not their examples. In any case: Windows and a Mac's disk find .ENV all the same. */
const SECRET = /\.env(?:\.(?!example$).*)?$/i;

/**
  OpenCode lets nearly everything through unless it's told otherwise, so it's told to ask, and the
  answer comes from session/request_permission, from the access level as it is by then: changing
  access mid-session holds, which rules fixed when it starts couldn't. "*" takes what nobody named
  here (a connection's tools, a tool it adds later). The names hold against an opencode.json, whose
  rule for a name this replaces whole; only its agents' own rules go on counting. Your allows are
  overridden that way on purpose, whatever they name, since the level decides. Your denies aren't: a deny in an
  opencode.json comes along, at every level, under `name*` for the reason `task*` is written so, a
  whole tool's or a pattern's within one. What only keeps its notes goes by itself, and so do Liner
  Code's tools, as they do in Claude Code: each by its name, since "liner_*" would take in any server
  called liner_something, and with it anything that server does.
  Subagents are off: OpenCode's ACP drops what a subagent's session asks (1.19.5: its permission
  handler knows only the sessions ACP opened, and no update says a running child's id), so one would
  wait for good at its first step, and nothing could hold it to an access level. "task*" says `task`
  where an opencode.json's own `task` couldn't: a name it has stays where it wrote it, ahead of "*",
  whose ask would then win. A command that runs as a subtask gets past it, so /review is brought into
  the main session (OPENCODE_REVIEW) and any other is stopped as it starts (SUBAGENT).
  Reads ask too, so a link out of the project shows.
  OpenCode 2 (2.3.0) reads none of OPENCODE_PERMISSION, only the `permission` of its config, which
  is why opencodeEnv puts these in OPENCODE_CONFIG_CONTENT too; it takes the old names for its new
  ones there (bash is shell, task is subagent, write and patch are edit) but not a name with a *,
  so `shell` and `subagent*` are said by their own names, and a deny of yours under either name
  stands under both (RENAMED). Its rules are a list where the last that fits wins, config after
  the agent's own, as `opencode debug agents` shows. Its `execute` (Code Mode: JavaScript that
  calls the other tools and fetches over HTTP) is off, by a deny: the call asks nothing itself, and
  what it does inside comes to session/request_permission as one opaque `execute` with its code,
  never as the tool or address it reaches; a tool of an MCP server, Liner Code's among them, would
  only be called that way. With Code Mode off, OpenCode offers every tool directly, as 1.x does
  (2.3.0: Tool.snapshot).
*/
const OPENCODE_ASK = ["read", "glob", "grep", "edit", "bash", "shell", "external_directory", "webfetch", "websearch", "codesearch", "doom_loop"];
export const OPENCODE_NOTES = ["list", "lsp", "question", "skill", "todowrite"];
/**
  OpenCode 2's own tools that change things or send them out without asking anything at all, so an ask rule can't reach them and only
  a deny, which takes them off its list, can. The one list for both ways Liner Code drives OpenCode: here over ACP, and on its server
  (opencode-server.ts). Seen: 2.3.0's worktree_create ran at Read only with no ask; 2.6.6 made a schedule there, which ran its prompt by
  itself, and its tools that make, write to and stop other sessions of its own ask nothing either, and what those did showed nowhere in
  Liner Code; 2.6.7's `classify` sends what it is given to a model of OpenCode's own service, at Read only too, whatever model the
  session is on. And 2.6.7's list of an MCP server's events, which asks but is only for its schedules, so it leads nowhere here.
  `?` for the namespace's dot or underscore, whichever it matches by. The schedules' tools are named one by one (all six of 2.6.6's): an
  MCP server of the person's whose name begins with "automation" lost every tool of its own to a wildcard. One called exactly
  "automation" still loses a tool of its own by any of the six names, which OpenCode gives the same name as its own.
  A rule finds a tool by the permission it asks under, which is its name unless it says another: 2.6.7's worktree_remove asks as
  `edit`, so no deny here takes it off the list and its ask is refused instead (opencode-server.ts, handlePermission).
*/
export const OPENCODE_UNASKED = ["cd", "classify", "opencode?list_mcp_events", "opencode?worktree_*", "opencode?worktree_create", "opencode?worktree_remove", "worktree_*", "opencode?session?*", ...["create", "update", "list", "pause", "resume", "delete"].map((t) => `automation?${t}`), "opencode?schedule_*", "opencode?artifact_*", "opencode?watch_*"];
/** What a Liner Security scan doesn't get of OpenCode's own (OpenOptions.scan): what reaches past the project, or spawns. */
export const OPENCODE_SCAN_DENIED = ["webfetch", "websearch", "codesearch", "task"];
/** OpenCode 2's names for 1.x's tools, both ways: your deny under either holds under both. */
export const RENAMED: Record<string, string> = { bash: "shell", shell: "bash", task: "subagent", subagent: "task" };
/**
  Liner Code's tools as OpenCode names them, its server's name and the tool's joined with _. Not a bot's own or a group chat's:
  those chats run on OpenCode's server alone (opencode-server.ts), which can hold one to talking, never over ACP, so no session
  here is given them and none may let them through by itself.
*/
const OPENCODE_LINER = TOOLS.filter((t) => !OWN_CHAT_TOOL_NAMES.includes(t.name) && !GROUP_TOOL_NAMES.includes(t.name)).map((t) => `liner_${t.name}`);
const isRules = (rule: unknown): rule is Json => typeof rule === "object" && rule !== null;
export const opencodeAsks = (yours: Json = {}, linerServer = true) => JSON.stringify(opencodeRules(yours, linerServer));
export function opencodeRules(yours: Json = {}, linerServer = true): Json {
  const named = Object.keys(yours).filter((name) => name !== "*");
  // Everything denied but what you named: that stays so, with what you named coming to the access level.
  const shut = yours["*"] === "deny";
  // Your allows too, by the names you gave them: one for a tool nobody listed here would stand otherwise, after a "*" of yours.
  const allowed = named.filter((name) => yours[name] !== "deny");
  const asked = shut ? allowed : [...OPENCODE_ASK, ...allowed];
  // Only with its server there, which takes the name from any other: without it (a one-off read), `liner_design` in your opencode.json would pass.
  // Liner Code's own tools go without a card. Most only reach this session's Browser, the Simulator, its timeline, or read Liner Design's canvas. Those that write (design_frame, design_node with html, design_built) only write inside .liner/designs/ of this folder, on a canvas the person is watching, with a copy kept each turn to go back to; the engine refuses them in a session that only reads (Read only, a side chat: plan mode and Codex's read-only sandbox are how those run), whatever the tool. design_picture, which spends money, asks on its own card.
  const free = [...(shut ? [] : OPENCODE_NOTES), ...(linerServer ? OPENCODE_LINER : [])];
  // A rule of patterns comes if it denies one, in your order, since the last that fits wins. What it allows is the level's to say,
  // and "*" only brings its denies: it's over every tool, so its "ask" would bury what goes by itself.
  const patterns = (name: string, rule: Json) => {
    const open = free.includes(name) ? "allow" : "ask";
    const each = Object.entries(rule).map(([pattern, action]) => [pattern, action === "allow" ? open : action]);
    return Object.fromEntries(name === "*" ? each.filter(([, action]) => action === "deny") : each);
  };
  const denied = Object.entries(yours).flatMap(([name, rule]): [string, unknown][] => {
    const names = RENAMED[name] ? [name, RENAMED[name]] : [name];
    if (rule === "deny") return name === "*" ? [] : names.map((n) => [`${n}*`, "deny"]);
    return isRules(rule) && Object.values(rule).includes("deny") ? names.map((n) => [`${n}*`, patterns(name, rule)]) : [];
  });
  return {
    "*": shut ? "deny" : "ask",
    ...Object.fromEntries(asked.map((name) => [name, "ask"])),
    ...Object.fromEntries(free.map((name) => [name, "allow"])),
    ...Object.fromEntries(denied),
    "execute*": "deny",
    ...Object.fromEntries(OPENCODE_UNASKED.map((name) => [name, "deny"])),
    "task*": "deny",
    "subagent*": "deny",
  };
}
/**
  /review as a step of the session it's in, which the access level holds: OpenCode's own runs as a
  subtask (see above). A command can't be changed by half, the whole config is refused without its
  template (1.19.5), so this says what OpenCode's review.txt says, with nothing a subagent would do.
*/
const OPENCODE_REVIEW = {
  description: "review changes [commit|branch|pr], defaults to uncommitted",
  subtask: false,
  template: [
    "You are a code reviewer. Review the changes and give actionable feedback. Report only: change nothing.",
    "Input: $ARGUMENTS",
    "With no input, review all uncommitted changes: `git diff`, `git diff --cached`, and `git status --short` for new files. For a commit hash, `git show` it. For a branch name, `git diff` it against HEAD with three dots. For a PR URL or number, `gh pr view` and `gh pr diff`.",
    "A diff alone isn't enough: read each changed file whole, and any conventions file (AGENTS.md, CONVENTIONS.md, .editorconfig).",
    "Look for bugs first: logic errors, missing guards, edge cases, race conditions, security issues, error handling that swallows failures. Then whether the change fits the codebase's patterns, performance only where it's plainly a problem, and any behaviour that changed, above all if it looks unintended.",
    "Review only what changed. Be certain before you call something a bug: investigate first, and don't invent hypothetical problems. What you can't verify, say you're not sure of. Don't flag style unless it clearly breaks the project's conventions.",
    "For each issue say plainly why it's a bug, how severe it is, and what it takes to happen. No flattery.",
  ].join("\n\n"),
};

/** What ends an OpenCode turn when its own rules can't: a subtask, which `task*` doesn't reach and would wait for good at its first step. */
const SUBAGENT = "This OpenCode command runs a subagent, which Liner Code can't hold to your access level, so it was stopped.";

/*
  Hermes sends agents off with its delegate_task tool. Over ACP all it carries of them is its own
  words: the call starts with "Delegating 3 tasks" and each task's goal (and role), and ends with
  "Delegation results", a block per task (Hermes: acp_adapter/tools.py, _start_delegate and
  _format_delegate_result). Each task becomes an agent row from those; its own steps never reach
  ACP, so a row says only the tools it used, once it's done.
*/
/** A delegate_task call that sends agents off (not its list, steer or stop actions). */
export const isDelegation = (title?: string) => /^delegate_task(?::|$)/.test(title ?? "") && !/^delegate_task:\s*(list|steer|stop)\b/i.test(title ?? "");
/** The tasks a delegation starts with: each goal, and its role when it has one. */
export function delegatedTasks(text: string, title?: string): { goal: string; role?: string }[] {
  const many = /^Delegating \d+ tasks/.test(text.trim());
  if (many) {
    const out: { goal: string; role?: string }[] = [];
    for (const line of text.split("\n")) {
      const m = /^\s*\d+\.\s+(.*?)(?:\s+\(([\w][\w -]*)\))?\s*$/.exec(line);
      if (m && m[1]) out.push({ goal: m[1], ...(m[2] ? { role: m[2] } : {}) });
    }
    if (out.length) return out;
  }
  const one = /^Delegating task:?\s*([\s\S]*)$/.exec(text.trim())?.[1]?.trim() || title?.replace(/^delegate_task:?\s*/, "").trim();
  return one ? [{ goal: one }] : [];
}
export type DelegateResult = { index: number; status: string; model?: string; role?: string; seconds?: number; summary?: string; error?: string; tools: string[] };
/** What a delegation sent back, task by task; null when it isn't Hermes's results (it was dispatched to the background, or failed whole). */
export function delegateResults(text: string): DelegateResult[] | null {
  if (!/^Delegation results:/.test(text.trim())) return null;
  const out: DelegateResult[] = [];
  let cur: DelegateResult | null = null;
  for (const line of text.split("\n")) {
    const head = /^\S+\s+Task (\d+|\?): (\w+)(?: \((.*)\))?\s*$/.exec(line);
    if (head) {
      const bits = (head[3] ?? "").split(", ").map((b) => b.trim()).filter(Boolean);
      const role = bits.find((b) => b.startsWith("role="))?.slice(5);
      const secs = bits.find((b) => /^\d+(\.\d+)?s$/.test(b));
      const model = bits.find((b) => b !== secs && !b.startsWith("role="));
      cur = { index: head[1] === "?" ? out.length : Number(head[1]) - 1, status: head[2], tools: [], ...(model ? { model } : {}), ...(role ? { role } : {}), ...(secs ? { seconds: Number.parseFloat(secs) } : {}) };
      out.push(cur);
      continue;
    }
    if (!cur || !line.trim()) continue;
    if (line.startsWith("Tools: ")) cur.tools = line.slice(7).replace(/\s*\(\+\d+\)$/, "").split(", ").filter(Boolean);
    else if (line.startsWith("Error: ")) cur.error = line.slice(7).trim();
    else cur.summary = cur.summary ? `${cur.summary}\n${line}` : line;
  }
  return out;
}
/** "researcher" is "Researcher"; no role, "Subagent". */
const roleName = (role?: string) => (role?.trim() ? role.trim().replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()) : "Subagent");
/**
  Hermes's live log of one agent it sent to the background (its tools/delegation_live_log.py), whose path its dispatch names
  (live_transcripts): `HH:MM:SS role | text` lines, each cut short and with its secrets masked. The roles: user (its brief),
  start, think, assistant (its words), tool (`-> name(args)`), result (`name ok 0.2s: …`, `name ERROR …`) and final
  (`status=completed …`, then `end status=…`). Read whole each time it grows, and read as the agent's steps on its row.
*/
export type LiveLog = { steps: AgentStep[]; tools: number; now?: string; said?: string; end?: "done" | "failed" | "stopped"; error?: string };
export function readLiveLog(text: string, today = new Date()): LiveLog {
  const out: LiveLog = { steps: [], tools: 0 };
  // The steps still running, by index, with the tool each called: a result closes the first of its name.
  const open: { i: number; name: string }[] = [];
  const at = (h: number, m: number, sec: number) => {
    const d = new Date(today);
    d.setHours(h, m, sec, 0);
    // A time later than now was yesterday's (an agent that ran over midnight).
    if (d.getTime() > today.getTime() + 60_000) d.setDate(d.getDate() - 1);
    return d.getTime();
  };
  for (const line of text.split("\n")) {
    const m = /^(\d\d):(\d\d):(\d\d) (\S+?)\s*\| ?(.*)$/.exec(line);
    if (!m) continue;
    const [, h, mi, sec, role, said] = m;
    const body = said.trim();
    const when = at(Number(h), Number(mi), Number(sec));
    if (role === "think" && body) out.steps.push({ title: body.slice(0, 300), toolKind: "think", status: "done", at: when });
    else if (role === "assistant" && body) out.said = body;
    else if (role === "tool") {
      const t = /^->\s*([\w.:-]+)\(([\s\S]*)\)$/.exec(body);
      const name = t?.[1] ?? body.replace(/^->\s*/, "");
      open.push({ i: out.steps.push({ ...hermesStep(name, t?.[2] ?? ""), status: "running", at: when }) - 1, name });
      out.tools++;
    } else if (role === "result") {
      const r = /^([\w.:-]+) (ok|ERROR)\b/.exec(body);
      const k = Math.max(0, open.findIndex((o) => o.name === r?.[1]));
      const o = open.splice(k, 1)[0];
      if (o) out.steps[o.i] = { ...out.steps[o.i], status: r?.[2] === "ERROR" ? "failed" : "done" };
    } else if (role === "final") {
      const st = /^(?:end )?status=(\w+)/.exec(body)?.[1];
      if (!st || st === "?") continue;
      out.end = st === "completed" ? "done" : st === "interrupted" || st === "cancelled" ? "stopped" : "failed";
      const e = /\berror: (.*)$/.exec(body)?.[1];
      if (e) out.error = e;
    }
  }
  // Ended: what it had open ended with it.
  if (out.end) for (const o of open) out.steps[o.i] = { ...out.steps[o.i], status: out.end === "done" ? "done" : "failed" };
  else out.now = [...out.steps].reverse().find((x) => x.status === "running" || x.toolKind === "think")?.title;
  return out;
}
/** A Hermes tool call as a step's words: "Read updates.ts", "Search secret|token", "Run npm test". */
function hermesStep(name: string, args: string): Omit<AgentStep, "status"> {
  // Its arguments as the log has them: a dict's repr (`{'path': 'a.ts'}`), or the tool's own one-line preview.
  const arg = (...keys: string[]) => {
    for (const k of keys) {
      const v = new RegExp(`['"]${k}['"]\\s*:\\s*['"]([^'"]*)['"]`).exec(args)?.[1];
      if (v) return v;
    }
    return args.trim().startsWith("{") ? "" : args.trim();
  };
  const cut = (v: string, n = 70) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);
  switch (name) {
    case "read_file": {
      const p = arg("path", "file_path");
      return { title: p ? `Read ${cut(p)}` : "Read a file", toolKind: "read", ...(p ? { path: p } : {}) };
    }
    case "search_files":
      return { title: `Search ${cut(lookedFor(arg("pattern", "query"), "files"))}`, toolKind: "search" };
    case "terminal":
      return { title: `Run ${cut(arg("command") || "a command", 60)}`, toolKind: "exec" };
    case "write_file":
    case "patch": {
      const p = arg("path", "file_path");
      return { title: `${name === "patch" ? "Edit" : "Write"} ${p ? cut(p) : "a file"}`, toolKind: "edit", ...(p ? { path: p } : {}) };
    }
    case "web_search":
      return { title: `Search the web for ${cut(lookedFor(arg("query"), "something"), 60)}`, toolKind: "web" };
    case "web_extract":
      return { title: `Fetch ${cut(arg("url", "urls") || "a page", 60)}`, toolKind: "fetch" };
    case "execute_code":
      return { title: "Run a script", toolKind: "exec" };
    default: {
      const a = arg("path", "query", "command");
      return { title: a ? `${name}: ${cut(a, 50)}` : name, toolKind: "other" };
    }
  }
}
/** How often an agent's live log is looked at, and how long one is followed at most. */
export const LIVE_LOG = { everyMs: 700, maxMs: 6 * 60 * 60_000 };

/** A delegation's row when its agents went to the background: what they find comes back in a turn the agent starts by itself (AcpSession.own). */
export const DETACHED_ROW = "Working in the background: Hermes answers with what it finds in a turn of its own, after this one.";
/** The updates that begin a turn the agent started by itself: words, a thought, a step, a plan (not its usage, title or commands). */
const OWN_START = new Set(["agent_message_chunk", "agent_thought_chunk", "tool_call", "plan"]);
/**
  How a turn the agent began by itself is read to have ended, with no answer to a prompt to say so (AcpSession.own). Hermes's
  gateway sends its usage after each step and once after its answer (then its options), so usage alone isn't an end: the end is
  its answer's words with no step after them and nothing open, then its usage (settleMs) or nothing more for quietMs; updates
  of its title, options or commands don't count. silentMs ends one that went quiet without an answer. tailMs: words or a
  thought this soon after a turn of Liner Code's are that turn's tail. Seen on Hermes (caafe53, Nov 2026), through a fake model.
*/
export const OWN_WAITS = { settleMs: 1500, quietMs: 15_000, silentMs: 5 * 60_000, tailMs: 1000 };
/** A turn the agent began by itself, as AcpSession.own holds it. */
type Own = { state: "pending" | "running" | "dropping"; buf: Json[]; said: boolean; open: Set<string>; over?: boolean; timer?: NodeJS.Timeout; end?: () => void; /** Asks of it that wait until it shows, or is let go (ask). */ waits?: (() => void)[] };
/**
  And a model that won't take no. OpenCode goes on after each refusal (continue_loop_on_deny, below), so
  with nobody there to press Stop one that keeps trying would go on for good, where a refusal used to end it.
*/
const REFUSALS = 10;
const REFUSED = `OpenCode kept trying steps that were refused, ${REFUSALS} in this turn, so Liner Code stopped it.`;

/** JSON as OpenCode's own files may write it, with comments and trailing commas; null when it won't parse. */
export function jsonc(text: string) {
  // Strings go first and stay whole, so a // in a URL or a comma before a } in one is left alone.
  const STRING = String.raw`"(?:[^"\\]|\\.)*"`;
  const bare = text.replace(new RegExp(`${STRING}|//[^\\n]*|/\\*[\\s\\S]*?\\*/`, "g"), (m) => (m[0] === '"' ? m : "")).replace(new RegExp(`(${STRING})|,(\\s*[}\\]])`, "g"), (_, kept?: string, end?: string) => kept ?? end ?? "");
  try {
    const value = JSON.parse(bare) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
  } catch {
    return null;
  }
}

/** The folders OpenCode reads settings from for a project, in the order it merges them (1.19.5: ConfigPaths.projectFiles, directories). */
function opencodeFolders(cwd: string, env: NodeJS.ProcessEnv) {
  const home = env.HOME || homedir();
  const walk: string[] = [];
  for (let at = resolve(cwd); ; at = dirname(at)) {
    walk.unshift(at);
    if (existsSync(join(at, ".git")) || dirname(at) === at) break;
  }
  return { global: join(env.XDG_CONFIG_HOME || join(home, ".config"), "opencode"), walk, dots: [...walk, home].map((d) => join(d, ".opencode")) };
}

/** Two sets of rules as OpenCode merges its files: a later word for a name stands, and one name's patterns add up, each staying where it first came. */
function overlay(under: Json, over: Json) {
  const out = { ...under };
  for (const [name, rule] of Object.entries(over)) {
    const had = out[name];
    out[name] = isRules(had) && isRules(rule) ? { ...had, ...rule } : rule;
  }
  return out;
}

/** Your OpenCode settings files for a session in `cwd` that parse, in the order OpenCode reads them, the last standing over the rest. */
export function opencodeFiles(cwd: string, env: NodeJS.ProcessEnv): Json[] {
  const { global, walk, dots } = opencodeFolders(cwd, env);
  const names = ["opencode.json", "opencode.jsonc"];
  const files = [join(global, "config.json"), ...names.map((n) => join(global, n)), ...(env.OPENCODE_CONFIG ? [env.OPENCODE_CONFIG] : []), ...walk.flatMap((d) => names.map((n) => join(d, n))), ...dots.flatMap((d) => names.map((n) => join(d, n)))];
  const read = (path: string) => {
    try {
      return jsonc(readFileSync(path, "utf8"));
    } catch {
      return null;
    }
  };
  return files.map(read).filter((c): c is Json => c !== null && typeof c === "object" && !Array.isArray(c));
}

/** What OpenCode reads for a session in `cwd`, in the form its server says it (`GET /api/config`): each settings file that parses, those handed to it, and the folders it looks for commands in. */
export function opencodeRead(cwd: string, env: NodeJS.ProcessEnv): Json[] {
  const { global, dots } = opencodeFolders(cwd, env);
  const documents = [...opencodeFiles(cwd, env), jsonc(env.OPENCODE_CONFIG_CONTENT || "{}") ?? {}];
  return [...documents.map((info) => ({ type: "document", info })), ...[global, ...(env.OPENCODE_CONFIG_DIR ? [env.OPENCODE_CONFIG_DIR] : []), ...dots].map((path) => ({ type: "directory", path }))];
}

/**
  What your OpenCode settings say that Liner Code has to keep to: your permission rules, later files
  over earlier, and whether /review is your own. `tools: { x: false }`, the older way to say deny,
  counts too, under whatever `permission` says of the same name. A file that won't parse counts for
  nothing.
*/
export function opencodeOwn(cwd: string, env: NodeJS.ProcessEnv, content: Json) {
  const { global, dots } = opencodeFolders(cwd, env);
  const configs = [...opencodeFiles(cwd, env), content];
  // OpenCode 2's own list form, `permissions: [{ action, resource, effect }]`, after `permission` as it reads them: only its denies count here.
  const listed = (c: Json) => (Array.isArray(c.permissions) ? (c.permissions as Json[]) : []).filter((r) => isRules(r) && r.effect === "deny" && typeof r.action === "string").reduce<Json>((out, r) => overlay(out, { [String(r.action)]: (r.resource ?? "*") === "*" ? "deny" : { [String(r.resource)]: "deny" } }), {});
  const rules = (c: Json) => overlay(typeof c.permission === "string" ? { "*": c.permission } : ((c.permission ?? {}) as Json), listed(c));
  const tools = Object.entries(Object.assign({}, ...configs.map((c) => c.tools)) as Json);
  const older = Object.fromEntries(tools.map(([name, on]) => [/^(?:write|edit|patch)$/.test(name) ? "edit" : name, on ? "allow" : "deny"]));
  const review = configs.some((c) => (c.command as Json | undefined)?.review) || [global, ...dots].some((d) => ["command", "commands"].some((f) => existsSync(join(d, f, "review.md"))));
  return { permission: overlay(older, configs.map(rules).reduce(overlay, {})), review };
}

/**
  OpenCode 2's policy against saved approvals. A step answered "always" in OpenCode is saved for the project (opencode.db), and
  2.4.6 then allows it whenever a session's rules only ask, before asking anyone: a saved `shell touch *` ran at Read only with no
  ask Liner Code could refuse. With saving denied by a policy it reads none of them, and an "always" saves nothing. The person's
  saved approvals stay as they are, for OpenCode on its own: only the OpenCode Liner Code starts is told this.
*/
export const OPENCODE_SAVED_OFF = { action: "experimental.permission.save", resource: "*", effect: "deny" } as const;

/** Why a session below Full won't run when your own OpenCode settings put saved approvals back (opencodeSavedOn). */
export const OPENCODE_SAVED_ON = "Your OpenCode config lets approvals saved in OpenCode skip Liner Code's asks (a policy allowing experimental.permission.save), so no level below Full access can hold. Remove that policy, or use Full access.";

/** A config's policies as OpenCode 2 reads them from one file: `experimental.policies`, then the top-level `policies`. */
export const policiesIn = (c: Json): Json[] => [...(Array.isArray((c.experimental as Json | undefined)?.policies) ? ((c.experimental as Json).policies as Json[]) : []), ...(Array.isArray(c.policies) ? (c.policies as Json[]) : [])].filter((p) => p !== null && typeof p === "object");

/**
  Whether OpenCode would read saved approvals after all, from each settings document's policies, lowest priority first (as
  `GET /api/config` lists them). OpenCode 2.4.6 turns that list around before the last policy that fits wins, so a policy of a
  lower file stands over one of a higher: an allow of yours read after Liner Code's deny of every resource brings saved
  approvals back, for what it names. Only allows after the last such deny count; one before it is overruled for everything.
*/
export function savedApprovalsOn(docs: Json[][]): boolean {
  const read = docs.toReversed().flat().filter((p) => p.action === "experimental.permission.save");
  const shut = read.findLastIndex((p) => p.effect === "deny" && p.resource === "*");
  return read.some((p, i) => i > shut && p.effect === "allow");
}

/**
  The same for an OpenCode Liner Code starts over ACP, from the files it reads (opencodeFiles) and the settings handed to it last
  (OPENCODE_CONFIG_CONTENT, which opencodeEnv made). A file that won't parse counts for nothing, as it does for OpenCode.
*/
export function opencodeSavedOn(cwd: string, env: NodeJS.ProcessEnv): boolean {
  const content = jsonc(env.OPENCODE_CONFIG_CONTENT || "{}") ?? {};
  return savedApprovalsOn([...opencodeFiles(cwd, env), content].map(policiesIn));
}

/**
  What OpenCode is told for a session in `cwd`. OPENCODE_CONFIG_CONTENT comes last of its settings and
  may hold an endpoint's already, so it's added to. continue_loop_on_deny: OpenCode ends the whole turn
  on any refusal otherwise, and every step can be refused now: a Reviewer would lose its verdict, a
  routine the rest of its step, and a person's No the agent's chance to adapt. mcp_timeout: OpenCode gives
  up on an MCP call after a minute, and a sidekick's brief runs up to 10; the servers Liner Code hands over
  ACP carry no wait of their own, so this one setting is theirs, and it covers your add-on connections too.
  The rules go both ways: OPENCODE_PERMISSION for OpenCode 1.x, which lays it over everything, and the
  config's `permission` for 2.x, which reads only that (see opencodeRules), with the endpoint's provider
  and model kept beside them. 2.3.0 drops continue_loop_on_deny as an old setting, so there a refusal still
  ends the turn: ACP's reject carries no words it could go on with. experimental.policies keeps 2.x from
  applying approvals saved in OpenCode (OPENCODE_SAVED_OFF), last since the last policy that fits wins; it
  goes under experimental, which 2.x reads policies from too, rather than as a top-level key 1.x doesn't know.
*/
export function opencodeEnv(cwd: string, env: NodeJS.ProcessEnv, linerServer = true, deny: string[] = []) {
  const parsed = jsonc(env.OPENCODE_CONFIG_CONTENT || "{}");
  // One that won't parse: 1.x refused to start on it, but 2.3.0 starts as if it weren't there, with no rules
  // at all. Liner Code's own goes in its place, so the access level holds either way.
  if (!parsed) console.error("[opencode] OPENCODE_CONFIG_CONTENT in your environment isn't JSON, so Liner Code's own settings went in its place");
  const had = parsed ?? {};
  const { permission, review } = opencodeOwn(cwd, env, had);
  // `deny`: tools off for this session whatever you allow (a Liner Security scan's outreach), as a deny of yours would be.
  const rules = opencodeRules({ ...permission, ...Object.fromEntries(deny.map((n) => [n, "deny"])) }, linerServer);
  const experimental = (had.experimental as Json | undefined) ?? {};
  // A longer wait given before stays: it's in milliseconds.
  const wait = Math.max(Number(experimental.mcp_timeout) || 0, LINER_WAIT_SEC * 1000);
  // 2.x reads a document's `permissions` list after its `permission`, so an allow left in it would win over these asks: only its denies
  // stay (they're in `rules` already, from opencodeOwn). Its `permission` is replaced outright, by rules that carry its denies and bring its allows to the level.
  const { permissions, ...kept } = had;
  const denies = Array.isArray(permissions) ? permissions.filter((r) => isRules(r) && r.effect === "deny") : [];
  const config = { ...kept, ...(denies.length ? { permissions: denies } : {}), permission: rules, experimental: { ...experimental, continue_loop_on_deny: true, mcp_timeout: wait, policies: [...(Array.isArray(experimental.policies) ? experimental.policies : []), OPENCODE_SAVED_OFF] }, ...(review ? {} : { command: { ...(had.command as Json | undefined), review: OPENCODE_REVIEW } }) };
  return { OPENCODE_PERMISSION: JSON.stringify(rules), OPENCODE_CONFIG_CONTENT: JSON.stringify(config) };
}

/** How long a change of level or thinking waits for the agent's own switch between turns (AcpSession.update, setAccess). */
export let SWITCH_MS = 10_000;
/** For tests: a shorter wait. */
export const setSwitchMs = (ms: number) => void (SWITCH_MS = ms);
/** Whether a switch landed within SWITCH_MS; one that failed has landed too (what fails stays wanted, for the next prompt). */
async function landed(switching: Promise<unknown>) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([switching.then(() => true, () => true), new Promise<false>((r) => (timer = setTimeout(() => r(false), SWITCH_MS)))]);
  } finally {
    clearTimeout(timer);
  }
}

/** How long a turn's end waits for OpenCode to say what the turn used (opencodeTurnUsage); ~0.3 s warm, a few cold. */
export let OPENCODE_USAGE_MS = 4000;
/** For tests: a shorter wait. */
export const setOpencodeUsageMs = (ms: number) => void (OPENCODE_USAGE_MS = ms);
/**
  The most of an export read for a turn's count: past it the session is too long to read each turn, the export is ended, and
  the turn keeps ACP's numbers, with the line in the log. A session's text is most of it; its tokens are a few bytes a step.
*/
export let OPENCODE_EXPORT_MAX = 16 * 1024 * 1024;
/** For tests: a smaller one. */
export const setOpencodeExportMax = (n: number) => void (OPENCODE_EXPORT_MAX = n);

/**
  Where an export's `info` and each of its `messages` sit in its text, found by one pass over it that parses none of it,
  so only the turn's own messages are parsed (opencodeTurnUsage), not the whole session's. Null for text that doesn't end
  as one object does (cut off, or not an export).
*/
export function exportSpans(text: string, from: number) {
  let depth = 0, str = false, wantKey = false, keyAt = -1, key = "", infoAt = -1, inMessages = false, sawMessages = false, at = -1;
  let info: [number, number] | undefined;
  const messages: [number, number][] = [];
  for (let i = from; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (str) {
      if (c === 92) i++;
      else if (c === 34) {
        str = false;
        if (keyAt >= 0) (key = text.slice(keyAt, i)), (keyAt = -1);
      }
      continue;
    }
    if (c === 34) {
      str = true;
      if (depth === 1 && wantKey) (keyAt = i + 1), (wantKey = false);
    } else if (c === 123 || c === 91) {
      depth++;
      if (depth === 1) wantKey = c === 123;
      else if (depth === 2 && c === 123 && key === "info") infoAt = i;
      else if (depth === 2 && c === 91 && key === "messages") inMessages = sawMessages = true;
      else if (depth === 3 && inMessages) at = i;
    } else if (c === 125 || c === 93) {
      if (depth === 3 && inMessages && at >= 0) messages.push([at, i + 1]), (at = -1);
      else if (depth === 2 && infoAt >= 0) (info = [infoAt, i + 1]), (infoAt = -1);
      else if (depth === 2) inMessages = false;
      if (--depth === 0) return { info, messages: sawMessages ? messages : undefined };
    } else if (c === 44 && depth === 1) wantKey = true;
  }
  return null;
}

/**
  When each session's latest prompt went, by its id, kept by the module rather than the session object: a turn that resumes
  the session in a new process (Stop closed the old one) still bounds the count read for the one stopped (opencodeTurnUsage).
*/
const PROMPTED = new Map<string, number>();

/** The way each OpenCode command reads a session: 1.x's `export --pure`, or 2.x's `session export --standalone` (opencodeTurnUsage). */
const EXPORTS = new Map<string, "pure" | "session">();
/** 2.x's root help, which it prints for a command it hasn't got (`export`), exiting 0. */
const NO_SUCH_COMMAND = /^USAGE\s*$[\s\S]*\bopencode <subcommand>/m;

/**
  What an OpenCode turn used, step by step from its own store: its ACP prompt result carries only the last step's
  tokens, and a stopped turn's none, so a turn of many steps read 10 to 30 times too low. `opencode export` is its
  documented way to read a session (it only reads; --pure leaves your plugins out, which this needs none of). OpenCode 2
  (2.3.0) has no `export` and prints its help for it: there it's `session export`, with --standalone so it reads the store
  itself rather than starting the background service (it starts no MCP server, ~0.3 s), and each message has its role as
  `type`, its time and tokens at its top. Which way a command takes is learnt once. The turn's steps are its session's
  assistant messages after its prompt (the first user message from `since` on). Input is the uncached part with the
  cache it wrote; output takes the reasoning. Cost isn't here: usage_update says it as it goes. Null when it can't say
  in time or in a form it knows, and the turn keeps ACP's numbers.
  `next`: when the session's next prompt went, if one has. A stopped turn's count is read after the turn was handed back,
  so the next turn may already be in the export: its steps are that turn's to count, so the sum stops at its prompt (the
  first user message from then on). A user message OpenCode makes inside a turn (a compaction's) is still the turn's.
  Both ends are prompts, found by when each was sent with no slack, so a turn just before or after isn't pulled in.
*/
export async function opencodeTurnUsage(cmd: string[], session: string | null | undefined, since: number, o: { cwd: string; env?: NodeJS.ProcessEnv; next?: () => number | undefined }) {
  if (!session) return null;
  const started = Date.now();
  // The command it runs as, without its "acp": `opencode`, or whatever starts it.
  const at = cmd.lastIndexOf("acp");
  const [bin, ...pre] = at > 0 ? cmd.slice(0, at) : cmd.slice(0, 1);
  const key = [bin, ...pre].join("\0");
  // In a group of its own with no input, so one that doesn't exit (or a fake that speaks ACP whatever it's asked) is
  // ended with everything it started at the wait, and the turn ends then whatever its pipes do. Both ways share the wait.
  const read = (way: "pure" | "session") =>
    new Promise<{ code: number | null; stdout: string; stderr: string }>((done) => {
      let stdout = "", stderr = "", over = false;
      let child: ChildProcessWithoutNullStreams;
      const args = way === "pure" ? ["export", "--pure", session] : ["session", "export", "--standalone", session];
      try {
        child = spawn(bin, [...pre, ...args], { cwd: o.cwd, env: o.env, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" }) as unknown as ChildProcessWithoutNullStreams;
      } catch (e) {
        return done({ code: null, stdout: "", stderr: e instanceof Error ? e.message : String(e) });
      }
      const end = (code: number | null, why = "") => {
        clearTimeout(timer);
        done({ code, stdout: over ? "" : stdout, stderr: why || (over ? `the session is over ${Math.round(OPENCODE_EXPORT_MAX / 1024 / 1024)} MB` : stderr) });
      };
      const timer = setTimeout(() => (killTree(child), end(null, `no answer in ${OPENCODE_USAGE_MS} ms`)), Math.max(0, OPENCODE_USAGE_MS - (Date.now() - started)));
      child.stdout.on("data", (d: Buffer) => {
        if (over) return;
        stdout += d;
        // A session too long to read each turn isn't read at all (OPENCODE_EXPORT_MAX).
        if (stdout.length > OPENCODE_EXPORT_MAX) (over = true), (stdout = ""), killTree(child);
      });
      child.stderr.on("data", (d: Buffer) => void (stderr = tailLines(stderr + d, 2000)));
      child.on("error", (e) => end(null, e.message));
      child.on("close", (code) => end(code));
    });
  let way = EXPORTS.get(key) ?? "pure";
  let out = await read(way);
  if (way === "pure" && !out.stdout.includes("{") && NO_SUCH_COMMAND.test(out.stdout + out.stderr)) {
    way = "session";
    out = await read(way);
  }
  type Tokens = { input?: number; output?: number; reasoning?: number; cache?: { read?: number; write?: number } };
  type Message = { info?: { role?: string; time?: { created?: number }; tokens?: Tokens }; type?: string; time?: { created?: number }; tokens?: Tokens };
  const role = (m: Message) => m.info?.role ?? m.type;
  const created = (m: Message) => (m.info ?? m).time?.created ?? 0;
  // A second of slack for how far back to read: OpenCode stamps the prompt as it takes it, on the same clock. Which user
  // message is the turn's prompt is decided below without it, since a turn before that ended within the second (OpenCode 2
  // ends a short one in under one) would be counted in this one.
  const after = (m: Message) => created(m) >= since - 1000;
  // Only the turn's own messages are parsed: from the end back to the last user message from before it (exportSpans).
  let messages: Message[] | undefined;
  try {
    const text = out.stdout;
    const start = text.indexOf("{");
    const spans = start >= 0 ? exportSpans(text, start) : null;
    const info = spans?.info ? (JSON.parse(text.slice(...spans.info)) as { id?: string }) : undefined;
    if (spans?.messages && info?.id === session) {
      const tail: Message[] = [];
      for (let i = spans.messages.length - 1, found = false; i >= 0; i--) {
        const m = JSON.parse(text.slice(...spans.messages[i])) as Message;
        // Before the turn: a user message from before it, or, once its prompt is found, anything stamped before it.
        if ((role(m) === "user" || (found && (m.info ?? m).time?.created)) && !after(m)) break;
        found ||= role(m) === "user";
        tail.unshift(m);
      }
      messages = tail;
    }
  } catch {
    // not an export it knows
  }
  if (messages) EXPORTS.set(key, way);
  // The turn's prompt: the first user message stamped from `since` on (OpenCode stamps it as it takes it, after Liner Code sent
  // it). Should a clock say otherwise, the last one stamped within the second before, which is nearest to it, never the first.
  const prompt = messages?.findIndex((m) => role(m) === "user" && created(m) >= since) ?? -1;
  const from = prompt >= 0 || !messages ? prompt : messages.findLastIndex((m) => role(m) === "user" && after(m));
  if (!messages || from < 0) {
    console.error(`[opencode] couldn't read what the turn used from \`opencode ${way === "pure" ? "export" : "session export"}\` (${out.code !== 0 ? `${out.code === null ? "" : `exit ${out.code}: `}${out.stderr.trim().split("\n").at(-1)?.slice(0, 160) ?? ""}` : "no such turn in it"}, ${Date.now() - started} ms): its last step's count stands`);
    return null;
  }
  const u = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
  const next = o.next?.();
  for (const m of messages.slice(from + 1)) {
    if (next !== undefined && role(m) === "user" && created(m) >= next) break;
    const t = role(m) === "assistant" ? (m.info ?? m).tokens : undefined;
    if (!t) continue;
    u.inputTokens += (t.input ?? 0) + (t.cache?.write ?? 0);
    u.outputTokens += (t.output ?? 0) + (t.reasoning ?? 0);
    u.cacheReadTokens += t.cache?.read ?? 0;
  }
  return u;
}

/**
  Which of Liner Code's tools a call is, by the name the agent gives it, and its own input: liner_design_show (OpenCode), liner.x
  or liner:x, and Hermes's mcp__editor_liner_<8 hex>__x, its name for a server handed over ACP, tagged per session. Hermes
  keeps those in a catalog the model calls through tool_call, so a call that comes wrapped in one is read for the one inside.
  By the list: a name that only looks like one of ours isn't.
  Antigravity (1.5.6) names a server handed over ACP mcp_liner_<tool>, beside its title ("Run mcp_liner_<tool>"), with a
  toolSummary of its own in the input. Its docs say it can also load a server's tools lazily, the model calling one through
  call_mcp_tool with the server and the tool named, so a call that comes that way is read for the one it names, on the server
  called exactly `liner` (its rules name one as mcp(liner/<tool>), which counts too).
*/
export function linerCall(title: string | undefined, raw: unknown, server?: string): { name: string; input: unknown } | undefined {
  // Handed over under a name of its own (Antigravity: liner_<tag>), Liner Code's server is known by that name alone, as agy writes
  // it (mcp_<name>_<tool>, mcp(<name>/<tool>), or call_mcp_tool naming it): a server of the person's called `liner` is theirs.
  if (server) return exactCall(server, title, raw);
  // Hermes titles some calls "<name>: <what it's about>" (mcp__editor_liner_<tag>__design_frame: Phone / Today): the name is what counts.
  const named = /^(?:(?:mcp__?)?liner(?:__|[_.:/])|mcp__editor_liner_[0-9a-f]{8}__)([a-z_]+)(?::\s.*)?$/s.exec(title ?? "")?.[1] ?? /^mcp\(liner\/([a-z_]+)\)$/.exec(title ?? "")?.[1];
  if (named) return TOOLS.some((t) => t.name === named) ? { name: named, input: withoutSummary(named, raw) } : undefined;
  if (isMcpWrap(title)) return fromWrap(raw, "liner");
  const calls = /^tool_call\b/.test(title ?? "") ? (raw as { calls?: { name?: unknown; arguments?: unknown }[] } | undefined)?.calls : undefined;
  // One call inside: several are one row the agent's, which no single tool of ours can stand for.
  if (!Array.isArray(calls) || calls.length !== 1 || typeof calls[0]?.name !== "string") return undefined;
  const inner = linerCall(calls[0].name, calls[0].arguments);
  return inner && /^tool_call\b/.test(calls[0].name) ? undefined : inner;
}

/** linerCall for a server handed over as `server`, by that exact name and no other. */
function exactCall(server: string, title: string | undefined, raw: unknown): { name: string; input: unknown } | undefined {
  const t = title ?? "";
  const rule = /^mcp\(([^()/]+)\/([a-z_]+)\)$/.exec(t) ?? /^([^()/\s]+)\/([a-z_]+)$/.exec(t);
  const named = t.startsWith(`mcp_${server}_`) ? t.slice(server.length + 5) : t.startsWith(`${server}_`) ? t.slice(server.length + 1) : rule && rule[1] === server ? rule[2] : undefined;
  if (named !== undefined) return /^[a-z_]+$/.test(named) && TOOLS.some((x) => x.name === named) ? { name: named, input: withoutSummary(named, raw) } : undefined;
  return isMcpWrap(title) ? fromWrap(raw, server) : undefined;
}

/** The one tool of ours a call_mcp_tool names, on the server called exactly `server`, with its own input. */
function fromWrap(raw: unknown, server: string): { name: string; input: unknown } | undefined {
  const r = raw as Record<string, unknown> | undefined;
  if (!r || typeof r !== "object" || Array.isArray(r)) return undefined;
  const field = (keys: readonly string[]) => keys.filter((k) => Object.hasOwn(r, k));
  const [named, tool, args] = [field(MCP_WRAP.server), field(MCP_WRAP.tool), field(MCP_WRAP.args)];
  // One of each: a call that names two servers, or two tools, is no one tool of ours.
  if (named.length !== 1 || tool.length !== 1 || args.length > 1 || r[named[0]] !== server) return undefined;
  const name = r[tool[0]];
  let input = args.length ? r[args[0]] : undefined;
  // Arguments as JSON text, as some models write them.
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch {
      return undefined;
    }
  }
  return typeof name === "string" && TOOLS.some((t) => t.name === name) ? { name, input: withoutSummary(name, input) } : undefined;
}

/**
  A call's input without the toolSummary Antigravity asks its model to add to every MCP tool's (a few words for its own row),
  which agy keeps for itself: the tool never takes it, so it's no part of what the call does.
*/
function withoutSummary(name: string, raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Object.hasOwn(raw, "toolSummary")) return raw;
  if (Object.hasOwn(TOOLS.find((t) => t.name === name)?.inputSchema.properties ?? {}, "toolSummary")) return raw;
  const { toolSummary: _summary, ...rest } = raw as Record<string, unknown>;
  return rest;
}

/**
  Antigravity's call_mcp_tool, by its title ("call_mcp_tool", or "call_mcp_tool: <what it's about>"), and the fields its input
  may name the server, the tool and the tool's own input by: the only fields an ask through it may carry for it to be ours.
*/
export const isMcpWrap = (title?: string) => /^call_mcp_tool(?::\s.*)?$/s.test(title ?? "");
export const MCP_WRAP = { server: ["server", "serverName", "server_name", "ServerName"], tool: ["tool", "toolName", "tool_name", "name", "ToolName"], args: ["arguments", "args", "input", "parameters", "Arguments"] } as const;
const MCP_WRAP_KEYS: readonly string[] = [...MCP_WRAP.server, ...MCP_WRAP.tool, ...MCP_WRAP.args, "toolSummary"];

/** The scalars of a YAML file by their dotted path ("timeouts.mcp.tool_call"): enough for a settings file, not YAML at large. */
export function yamlScalars(text: string) {
  const out = new Map<string, string>();
  const stack: { indent: number; key: string }[] = [];
  for (const line of text.split("\n")) {
    const m = /^(\s*)([A-Za-z0-9_.-]+)\s*:\s*(.*?)\s*$/.exec(line.replace(/\s+#.*$/, ""));
    if (!m || /^\s*#/.test(line)) continue;
    const indent = m[1].length;
    while (stack.length && stack.at(-1)!.indent >= indent) stack.pop();
    const path = [...stack.map((s) => s.key), m[2]].join(".");
    if (m[3]) out.set(path, m[3].replace(/^(["'])(.*)\1$/, "$2"));
    else stack.push({ indent, key: m[2] });
  }
  return out;
}

/**
  How long Hermes waits on one call to Liner Code's tools, in ms; null when nothing bounds it. Two limits hold, read from the
  config.yaml in its HERMES_HOME, which Liner Code only reads: the MCP call's own (timeouts.mcp.tool_call, 300 s unset) and
  any one tool's (timeouts.tools.sequential_call, unset the batch's: timeouts.tools.concurrent_batch, else
  HERMES_CONCURRENT_TOOL_TIMEOUT_S, else 420 s). 0 or less is no limit, and what isn't a number is passed over, as Hermes
  does (agent/deadline.py resolve_timeout; tools/mcp_tool_common.py; agent/tool_executor.py). An MCP server's own
  `timeout` doesn't count: the servers come over ACP, which carries none.
*/
export function hermesWait(env: NodeJS.ProcessEnv, read: (path: string) => string = (p) => readFileSync(p, "utf8")): number | null {
  const home = env.HERMES_HOME || join(env.HOME || homedir(), ".hermes");
  let config = new Map<string, string>();
  try {
    config = yamlScalars(read(join(home, "config.yaml")));
  } catch {
    // No config: the defaults hold.
  }
  const num = (v: string | undefined) => (v === undefined || v === "" || /^(true|false|yes|no|on|off)$/i.test(v) || !Number.isFinite(Number(v)) ? undefined : Number(v));
  const batch = num(config.get("timeouts.tools.concurrent_batch")) ?? num(env.HERMES_CONCURRENT_TOOL_TIMEOUT_S) ?? 420;
  const limits = [num(config.get("timeouts.mcp.tool_call")) ?? 300, num(config.get("timeouts.tools.sequential_call")) ?? batch, batch].filter((s) => s > 0);
  return limits.length ? Math.min(...limits) * 1000 : null;
}

/** Where OpenCode saves a long output, for the agent to read back. */
const opencodeOutputs = (env: NodeJS.ProcessEnv) => join(env.XDG_DATA_HOME || join(env.HOME || homedir(), ".local", "share"), "opencode", "tool-output");

/** The file system, as far as telling where a path really goes needs it. A parameter, as the platform is, so Windows's rules can be tried anywhere. */
type Files = { real(path: string): string; lstat(path: string): unknown; exists(path: string): boolean; dir?(path: string): boolean; list?(path: string): string[] };
const isDir = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};
const FILES: Files = { real: (path) => realpathSync.native(path), lstat: lstatSync, exists: existsSync, dir: isDir, list: (path) => readdirSync(path) };
/** Whether a path is there as the shell matches it: a link to nothing too, which a pattern matches. */
const there = (path: string, files: Files) => {
  try {
    files.lstat(path);
    return true;
  } catch {
    return false;
  }
};
const pathsOf = (platform: NodeJS.Platform) => (platform === "win32" ? win32 : posix);
/** Whether a path from a folder stays in it. */
const stays = (rel: string, paths: PlatformPath) => rel !== ".." && !rel.startsWith(`..${paths.sep}`) && !paths.isAbsolute(rel);
/** Another machine's, to Windows: \\host\share or //host/share, and its \\?\ and \\.\ forms. */
const remote = (path: string, platform: NodeJS.Platform) => platform === "win32" && /^[\\/]{2}/.test(path);

/**
  A path with its links followed, what doesn't exist yet kept as written; null when that can't be
  told, as for a link to nothing, which a write would follow out.
*/
function realPath(path: string, paths: PlatformPath, files: Files) {
  const missing: string[] = [];
  const absent = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";
  for (let at = path; ; at = paths.dirname(at)) {
    try {
      return paths.resolve(files.real(at), ...missing);
    } catch (e) {
      if (!absent(e)) return null;
    }
    try {
      files.lstat(at);
      return null;
    } catch (e) {
      if (!absent(e)) return null;
    }
    if (paths.dirname(at) === at) return null;
    missing.unshift(paths.basename(at));
  }
}

/**
  A path as the system walks it from `cwd`: each `..` goes up from where the part before it really is, so `keys/../x`, with keys
  a link to ~/.ssh, is ~/x. Path.resolve takes the `..` off by the letters first, which names a place in the project instead.
  A backslash parts a path only on Windows: elsewhere it's a letter of a name (`..\` is a name, and no way up).
*/
function walked(path: string, cwd: string, paths: PlatformPath, files: Files) {
  const parts = path.split(paths.sep === "\\" ? /[\\/]/ : /\//);
  if (!parts.includes("..")) return paths.resolve(cwd, path);
  let at = paths.isAbsolute(path) ? paths.parse(paths.resolve(path)).root : paths.resolve(cwd);
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part !== "..") at = paths.join(at, part);
    else {
      let real = at;
      try {
        real = files.real(at);
      } catch {}
      at = paths.dirname(real);
    }
  }
  return at;
}

/** A path with its links followed, or as written when that can't be told (tempPlace has already judged the real one). */
const realpathOrSelf = (path: string) => realPath(path, pathsOf(process.platform), FILES) ?? path;

/** What stands at a path itself, a link as a link; nothing where there is none, or it can't be looked at. */
const standing = (path: string) => {
  try {
    return lstatSync(path, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
};
/**
  Whether a place whose links were followed is still that place: no link stands on the way to it now. By looking at each part and not by
  its letters, which a disk that doesn't tell their case gives another way once a folder is there (`Deep` for the `deep` that was asked about).
*/
function still(real: string) {
  const parts: string[] = [];
  for (let at = real; dirname(at) !== at; at = dirname(at)) parts.push(at);
  for (const at of parts.reverse()) {
    const there = standing(at);
    if (!there) return true;
    if (there.isSymbolicLink()) return false;
  }
  return true;
}
/** A name as a disk that doesn't tell letters' case reads it, whichever way an accent is written. */
const folded = (path: string) => path.normalize().toLowerCase();
/** Whether the disk a folder is on takes a name in other letters for the same one: by the folder's own name, on the same disk as what holds it. Not known is a no. */
function foldsNames(dir: string) {
  const [there, holds] = [standing(dir), standing(dirname(dir))];
  const other = join(dirname(dir), [...basename(dir)].map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join(""));
  if (!there || !holds || there.dev !== holds.dev || dirname(dir) === dir) return false;
  if (other === dir) return foldsNames(dirname(dir));
  const same = standing(other);
  return same?.ino === there.ino && same.dev === there.dev;
}
/**
  Whether two places whose links were followed, one of them some time ago, are one place as their disk sees it. The same letters are.
  Other letters are only where nothing but case or the way of an accent sets them apart, no link stands on the way to the older one now,
  and the same file or folder stands at both, as far as anything does; for names that aren't there yet, the disk has to be one that doesn't tell them apart.
*/
function samePlace(was: string, now: string) {
  if (was === now) return true;
  if (folded(was) !== folded(now) || !still(was)) return false;
  let named = true;
  for (let [a, b] = [was, now]; dirname(a) !== a; [a, b] = [dirname(a), dirname(b)]) {
    const [x, y] = [standing(a), standing(b)];
    if (x || y) return x?.ino === y?.ino && x?.dev === y?.dev && (named || foldsNames(a));
    named &&= basename(a) === basename(b);
  }
  return false;
}
/** Whether a place is among those kept. */
const among = (places: Iterable<string>, real: string) => [...places].some((p) => samePlace(p, real));
/** What the agent hears of a place that isn't the one that was judged, or the one the person said yes to. */
const MOVED = "That path leads somewhere else than when Liner Code looked at it, so nothing was read or written there. Ask again if that is where it should go.";
/**
  Opens a place whose links were followed as it was judged. The system follows a path anew each time it is used, so a folder on the way
  that was a link by then took a write the person said yes to out of the project. None is followed at its end, and what was opened has to
  be the very file that stands at that place, so nothing between the look and the opening counts either.
*/
async function openReal(real: string, flags: number) {
  if (!still(real)) throw new Error(MOVED);
  const fh = await openFile(real, flags | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch((e: NodeJS.ErrnoException) => {
    throw e.code === "ELOOP" ? new Error(MOVED) : e;
  });
  try {
    const opened = await fh.stat();
    const there = lstatSync(real, { throwIfNoEntry: false });
    // Windows numbers a file by its handle and by its path each its own way at times: there only the place is looked at again.
    const other = process.platform !== "win32" && (opened.ino !== there?.ino || opened.dev !== there.dev);
    if (other || !still(real)) throw new Error(MOVED);
    return fh;
  } catch (e) {
    await fh.close();
    throw e;
  }
}
/** Writes a text file whole at a place whose links were followed, making the folders on the way. */
async function writeText(real: string, text: string) {
  if (!still(real)) throw new Error(MOVED);
  await mkdir(dirname(real), { recursive: true });
  const fh = await openReal(real, constants.O_WRONLY | constants.O_CREAT);
  try {
    if (!(await fh.stat()).isFile()) throw new Error("That isn't a file Liner Code writes text to.");
    await fh.truncate(0);
    await fh.writeFile(text);
  } finally {
    await fh.close();
  }
}

/** Whether a path is really in a folder, once its links are followed. */
export function inFolder(folder: string, path: unknown, platform = process.platform, files = FILES) {
  const paths = pathsOf(platform);
  const target = paths.resolve(folder, String(path));
  // Looking at another machine's path reaches it, and Windows signs in to it as you, all before any ask: it's outside
  // unseen, unless it's where the folder itself is. `\\host` alone doesn't resolve to one, so it's read as it came too.
  if ((remote(String(path), platform) || remote(target, platform)) && !stays(paths.relative(folder, target), paths)) return false;
  const root = realPath(folder, paths, files);
  const real = realPath(target, paths, files);
  if (!root || !real) return false;
  return stays(paths.relative(root, real), paths);
}

/**
  Resolves an ACP fs/* path against `folder` (and optional extra readable directories) and returns
  the canonical realpath-resolved target, throwing if NUL bytes or symlinks escape containment.
*/
export function resolveContainedPath(folder: string, path: unknown, extraDirs: readonly string[] = [], platform = process.platform, files = FILES): string {
  const raw = String(path ?? "");
  if (!raw || raw.includes("\0")) throw new Error("That path is invalid.");
  const paths = pathsOf(platform);
  const abs = paths.resolve(folder, raw);
  const allowed = inFolder(folder, raw, platform, files) || extraDirs.some((d) => inFolder(d, abs, platform, files));
  if (!allowed) throw new Error("That path is outside the project.");
  const real = realPath(abs, paths, files);
  if (!real) throw new Error("That path is outside the project.");
  return real;
}

/**
  Whether a path lands in git's own folder, or on a file named HEAD (risk.ts, gitPlace), as said from the folder and once
  its links are followed (a link in the project to .git): a hook written there (`.git/hooks/pre-commit`) runs on the next
  `git commit`, which Auto runs. In the project for inFolder, and still never an edit that goes by itself below Full.
*/
export function gitInside(folder: string, path: unknown, platform = process.platform, files = FILES) {
  const paths = pathsOf(platform);
  const target = paths.resolve(folder, String(path));
  if (gitPlace(paths.relative(folder, target))) return true;
  const root = realPath(folder, paths, files);
  const real = realPath(target, paths, files);
  return Boolean(root && real && gitPlace(paths.relative(root, real)));
}

/**
  A word as the shell hands it over: commandWords escapes what was quoted (a quoted * is a *), and every backslash in a word is
  one of those escapes, since a command with a backslash outside quotes never counts as one that only reads (reads.ts, onlyReads).
*/
const unescaped = (word: string) => word.replace(/\\([\s\S])/g, "$1");
/** Whether a word has a pattern the shell expands: a *, ?, [ or { no backslash escapes. */
const globbed = (word: string) => /(?:^|[^\\])(?:\\\\)*[*?[{]/.test(word);
/** Over this many words from one brace, a word is taken as one that names anything. */
const BRACES_MAX = 64;
/**
  The words a brace makes (`.{ssh,x}/id_rsa` is `.ssh/id_rsa` and `.x/id_rsa`), as bash and zsh expand it, before any pattern;
  one with no comma and no `..` (`{}`, `{x}`) is left as written. Null when it makes more than BRACES_MAX, or for a sequence
  (`{a..c}`), which isn't worked out here: bash makes `.en{v..v}` .env, and zsh makes `{-..0}` - . / 0, so `./{-..0}{-..0}` is `..`.
*/
function braces(word: string): string[] | null {
  for (let i = 0; i < word.length; i++) {
    if (word[i] === "\\") {
      i++;
      continue;
    }
    if (word[i] !== "{") continue;
    let depth = 0;
    let j = i;
    const commas: number[] = [];
    for (; j < word.length; j++) {
      if (word[j] === "\\") j++;
      else if (word[j] === "{") depth++;
      else if (word[j] === "}" && --depth === 0) break;
      else if (word[j] === "," && depth === 1) commas.push(j);
    }
    if (j < word.length && !commas.length && word.slice(i + 1, j).includes("..")) return null;
    if (j >= word.length || !commas.length) continue;
    const cuts = [i, ...commas, j];
    const out: string[] = [];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const more = braces(word.slice(0, i) + word.slice(cuts[k] + 1, cuts[k + 1]) + word.slice(j + 1));
      if (!more || out.push(...more) > BRACES_MAX) return null;
    }
    return out;
  }
  return [word];
}
/** A pattern of one name as a regular expression: * and ? never cross a /, a [class] is kept, an escape is that character. */
function globName(name: string) {
  let out = "";
  for (let i = 0; i < name.length; i++) {
    const c = name[i];
    // A bracket's first character is in its set even when it's a ], and so is one right after its ! or ^ (`[!]a]` is not ] or a).
    const end = c === "[" ? name.indexOf("]", i + (/[!^]/.test(name[i + 1] ?? "") ? 3 : 2)) : -1;
    if (c === "\\" && i + 1 < name.length) out += name[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (end > 0) {
      // A POSIX class (`[[:alpha:]]`, `[[.x.]]`, `[[=e=]]`) ends past the first `]`, and isn't matched here: a pattern that can't be told.
      if (/\[[:.=]/.test(name.slice(i + 1, end))) return null;
      const body = unescaped(name.slice(i + 1, end));
      const not = body[0] === "!" || body[0] === "^";
      out += `[${not ? "^" : ""}${(not ? body.slice(1) : body).replace(/[\\\]^]/g, "\\$&")}]`;
      i = end;
    } else out += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  try {
    return new RegExp(`^${out}$`, "i");
  } catch {
    return null;
  }
}
/**
  Whether a pattern of a name could be a .env file the shell hands over: `.e?v`, `.env*`, `*.e?v`. As the shell matches, a pattern
  that starts with a wildcard never names a dot file, and one that matches any file at all (`*`, `*.*`) is a sweep, not a name:
  the project's own .env read by a sweep goes at every level, as `grep -r` does.
*/
function secretGlob(name: string) {
  const re = globName(name);
  if (!re) return true;
  const dotted = /^\\?\./.test(name);
  return (dotted && [".env", ".env.local", ".env.production"].some((n) => re.test(n))) || (re.test("x.env") && !re.test("x.ts"));
}

/** A .env file, by a path's last part as this platform splits it; a pattern or a brace that could name one (secretGlob) too. */
export const secretFile = (path: string, platform = process.platform) =>
  (braces(path) ?? [null]).some((p) => {
    if (p === null) return true;
    const name = pathsOf(platform).basename(p);
    return globbed(name) ? secretGlob(name) : SECRET.test(unescaped(name));
  });

/*
  What Auto reaches outside the project by itself (the owner's ruling, after Claude Code's auto mode, which lets routine work
  run and stops for what is clearly dangerous): anything in a temporary folder, and reading or searching a place that holds
  no secret. Everything here goes by real paths, so a link out of the temporary folder is wherever it leads.
*/

/**
  Where keys and sign-ins live, by a part of the path: a place of these, or a file in one, is never read unasked. The sign-ins of
  the tools Liner Code drives by their files, not their whole homes, which hold what agy and Hermes read of their own (plans,
  skills); a shell's history, where tokens get typed; a browser's cookies and saved logins; Liner Code's own keys (its /outside
  door's, the dev build's engine token, the surfaces'), and what agy keeps of bots' chats and work, whole (agy-chat.ts).
*/
const CREDENTIAL = /(?:^|[\\/])(?:\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.docker|\.password-store|Keychains|\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.pgpass|\.my\.cnf|\.terraformrc|id_(?:rsa|ed25519|ecdsa|dsa)[^\\/]*|[^\\/]*\.(?:pem|key|p12|pfx|keychain|keychain-db|kdbx))(?:[\\/]|$)|[\\/]\.config[\\/](?:gh|gcloud|op|hub|git[\\/]credentials|github-copilot)(?:[\\/]|$)|[\\/]\.codex[\\/](?:auth\.json$|shell_snapshots(?:[\\/]|$))|[\\/]\.claude\.json$|[\\/]\.claude[\\/]\.credentials\.json$|[\\/]opencode[\\/]auth\.json$|[\\/]\.(?:hermes|liner-code-cli)[\\/]auth\.json$|[\\/]\.gemini[\\/](?:oauth_creds|google_accounts|mcp-oauth-tokens)\.json$|[\\/]\.grok[\\/]user-settings\.json$|[\\/]\.cursor[\\/]cli-config\.json$|[\\/]\.liner-(?:code|server)[\\/](?:outside\.json|dev-token|surface-keys|mcp-apps\.json|computers\.json|keys\.json|pairing\.json|headless\.json|vault|servers|backups|phone|instabox|vps|token|server-keys\.json|server-models|telegram-keys\.json|composio-keys\.json|agy|bots[\\/][^\\/]+[\\/](?:telegram|agy|apps\.json))(?:[\\/]|$)|[\\/]\.liner-headless(?:[\\/]|$)|^[\\/]proc[\\/][^\\/]+[\\/](?:task[\\/][^\\/]+[\\/])?(?:environ|cmdline|mem|maps)$|[\\/]\.(?:zsh|bash|sh|python|node_repl|psql|mysql|sqlite|irb|rediscli)_history$|[\\/]\.zhistory$|[\\/]fish_history$|[\\/]\.lesshst$|[\\/]cookies\.sqlite$|[\\/]Library[\\/]Cookies(?:[\\/]|$)|[\\/]Application Support[\\/].*[\\/](?:Cookies|Login Data)$/i;
/**
  A key or a folder of them by its path alone: ~/.ssh, a .pem, a cloud's sign-in and the like (a .env file is risk.ts namesSecret's),
  Liner Code's own (linerKey), and a process's environment and memory under /proc, where a running engine's keys can be read.
*/
export const keyPlace = (path: string) => CREDENTIAL.test(path) || (isAbsolute(path) && linerKey(path, pathsOf(process.platform)));
/** A command naming a key or a folder of them by a word of its own (keyPlace), as OpenCode's free path and the runtime judge one. */
export const namesKeys = (command: string) => shellWords(command).some((w) => keyPlace(w.replace(/["']/g, "")));
/** Under home, the folders a search from above them would sweep keys out of. */
const KEY_FOLDERS = [".liner-headless", ".ssh", ".gnupg", ".aws", ".azure", ".kube", ".docker", ".password-store", ".config/gh", ".config/gcloud", ".config/op", ".config/github-copilot", ".codex", ".claude", ".local/share/opencode", "Library/Keychains", "Library/Cookies", "Library/Application Support/Firefox", "Library/Application Support/Google/Chrome"];

/**
  A home of Liner headless (headless/home.ts): its pairing key, the endpoints' keys and its local token all live there, and the
  agents it runs work beside it, so the whole of it is a key place. Told by its files, or by the name it has by default.
*/
function headlessHome(home: string, paths: PlatformPath) {
  return paths.basename(paths.resolve(home)) === ".liner-headless" || ["pairing.json", "headless.json", "keys.json"].some((f) => existsSync(paths.join(home, f)));
}

/** Liner Code's own keys where LINER_HOME moves its home, as CREDENTIAL names them in ~/.liner-code; all of a headless home. */
function linerKey(path: string, paths: PlatformPath) {
  // Claude Code's and Codex's sign-ins where CLAUDE_CONFIG_DIR and CODEX_HOME move them: CREDENTIAL names their usual places.
  if (Object.values(signInFiles(process.env)).some((f) => paths.resolve(f) === paths.resolve(path))) return true;
  const home = process.env.LINER_HOME;
  if (!home) return false;
  const rel = paths.relative(paths.resolve(home), paths.resolve(path));
  if (!stays(rel, paths)) return false;
  return headlessHome(home, paths) || /^(?:outside\.json|dev-token|surface-keys|mcp-apps\.json|computers\.json|keys\.json|pairing\.json|headless\.json|vault|servers|backups|phone|instabox|vps|token|server-keys\.json|server-models|telegram-keys\.json|composio-keys\.json|agy|bots[\\/][^\\/]+[\\/](?:telegram|agy|apps\.json))(?:[\\/]|$)/.test(rel);
}

/** A key, a password or a sign-in, as far as its path can tell: a .env file, a key folder or file, or a name that says secret. */
export function secretPlace(path: string, platform = process.platform) {
  const name = pathsOf(platform).basename(path);
  return secretFile(path, platform) || CREDENTIAL.test(path) || linerKey(path, pathsOf(platform)) || /secret|passw|credential|(?:^|[^a-z])tokens?(?:[^a-z]|$)/i.test(name);
}

/** The temporary folders, as their real paths: this user's (os.tmpdir(), on a Mac /var/folders/…/T) and /tmp. Never home, or a folder home is in. */
export function tempRoots(platform = process.platform, files = FILES, home = homedir()) {
  const paths = pathsOf(platform);
  const roots = new Set<string>();
  for (const at of [tmpdir(), ...(platform === "win32" ? [] : ["/tmp", "/private/tmp"])]) {
    if (!files.exists(at)) continue;
    const real = realPath(paths.resolve(at), paths, files);
    // TMPDIR set to home, or to /, would make all of home a scratch folder.
    if (!real || real === paths.parse(real).root || inFolder(real, home, platform, files)) continue;
    roots.add(real);
  }
  return [...roots];
}

/**
  Whether a path is really in a temporary folder, once its links are followed, and holds no secret; `writes` also keeps
  out git's own folder there, whose hooks and settings run code. A trailing `/*` (OpenCode's ask for a folder) is the folder.
*/
export function tempPlace(path: string, cwd: string, writes: boolean, platform = process.platform, files = FILES) {
  const paths = pathsOf(platform);
  const full = paths.resolve(cwd, path.replace(/[\\/]\*+$/, ""));
  const real = realPath(full, paths, files);
  if (!real || secretPlace(full, platform) || secretPlace(real, platform)) return false;
  const root = tempRoots(platform, files).find((r) => stays(paths.relative(r, real), paths));
  return Boolean(root) && !(writes && (gitPlace(paths.relative(root!, real)) || gitPlace(paths.relative(root!, full))));
}

/**
  Whether Auto may read or search a place outside the project by itself: once its links are followed it's no secret, and no
  folder of keys is inside it (home, `/` or `~/.config` would sweep them up). Another machine's path never is. Nor a folder
  under home: other projects and other tools' homes keep .env files of their own there, which a search would sweep up
  (`grep -r KEY ~/Projects`). One file there still goes, and so does a folder elsewhere (/usr/include), and so does one there
  that's only listed (`names`, listsNames: `ls ../other`), which shows what's in it by name, never what it holds.
*/
export function readableOutside(path: string, cwd: string, platform = process.platform, files = FILES, home = homedir(), names = false) {
  const paths = pathsOf(platform);
  if (remote(path, platform)) return false;
  const full = paths.resolve(cwd, path.replace(/[\\/]\*+$/, "").replace(/^~(?=$|[\\/])/, home));
  const real = realPath(full, paths, files);
  if (!real || secretPlace(full, platform) || secretPlace(real, platform)) return false;
  if (!names && files.dir?.(real) && inFolder(home, real, platform, files)) return false;
  // A folder a headless home is in, wherever LINER_HOME put it, would sweep its keys up as ~/.liner-headless's would.
  const own = process.env.LINER_HOME && headlessHome(process.env.LINER_HOME, paths) ? [paths.resolve(process.env.LINER_HOME)] : [];
  return !KEY_FOLDERS.some((k) => inFolder(real, paths.join(home, k), platform, files)) && !own.some((k) => inFolder(real, k, platform, files));
}

/**
  A word of a command that only reads, as Auto reads it outside the project: a temporary or readable place. A brace is each word it
  makes, and a pattern each place it matches (patternMatches), so `ls /tmp/*.log` goes as `ls /tmp/a.log` does while one whose
  match is a key, or a link to keys, doesn't. Not a pattern that goes up after its wildcard (a `..` after a `k*` part): a link it matched
  would go up from where it leads, which the matches as written don't say. Nor one on Windows, whose Git Bash paths aren't these.
*/
export function autoReadWord(word: string, cwd: string, platform = process.platform, names = false) {
  // $TMPDIR is the temporary folder (`ls $TMPDIR`), which tempPlace judges as it does the path; any other variable can't be told.
  if (platform !== "win32") word = word.replace(/^\$(?:TMPDIR|\{TMPDIR\})(?=$|\/)/, tmpdir());
  if (/\$|%[^%\s]+%|^~[^\\/]/.test(word) || (platform === "win32" && globbed(word))) return false;
  const home = (path: string) => path.replace(/^~(?=$|[\\/])/, homedir());
  const place = (path: string) => tempPlace(home(path), cwd, false, platform) || readableOutside(path, cwd, platform, FILES, homedir(), names);
  return (braces(word) ?? [null]).every((w) => {
    if (w === null) return false;
    if (!globbed(w)) return place(platform === "win32" ? w : walked(home(unescaped(w)), cwd, pathsOf(platform), FILES));
    const root = patternRoot(home(w), cwd, platform, FILES);
    if (root.up) return false;
    const named = patternMatches(home(w), cwd, platform, FILES);
    if (!named) return false;
    // A part after the last wildcard is joined as written, so `~/.config/*/hosts.yml` names ~/.config/foo/hosts.yml when only foo is
    // there: no file, which the shell doesn't match either. Judged as one file under home it would go, and match gh's keys tomorrow.
    const matches = named.filter((m) => {
      try {
        FILES.lstat(m);
        return true;
      } catch {
        return false;
      }
    });
    // One that matches nothing here yet (`~/.a?s/credentials` on a Mac with no ~/.aws) says nothing of what it may match when
    // it runs, so it goes by where it starts: a temporary or readable folder, never home or a folder under it. And by the names
    // written after its wildcards, any name standing for one: `../*/secrets.txt` asks from a temporary folder before a neighbour has
    // that file too, or whether it asks would hang on what else lies there.
    if (matches.length) return matches.every(place);
    const paths = pathsOf(platform);
    return place(root.at) && place(paths.join(root.at, ...root.parts.slice(root.first).map((p) => (globbed(p) ? "x" : unescaped(p)))));
  });
}

/** A path as a card shows it: from the folder, when it's in it. */
/**
  A title's path that leaves the project, said from the home folder (~/…) as the app says a path outside it, else whole:
  "File ../../../../Users/you/.gemini/brain/plan.md" from /tmp/p is "File ~/.gemini/brain/plan.md". One inside stays as it is.
  `from` is the folder the step runs in (a command's workdir), which its `..` goes up from: `cat ../.ssh/id_rsa` from ~/Documents
  is ~/.ssh/id_rsa, not a folder beside the project. Only a word that starts with `..` is said again: one that goes up in its
  middle (`x/up/../..`) goes up from where its folder leads, through a link perhaps, which its letters don't say, and one the
  shell fills in ($HOME) or makes many of ({a,b}) is no path to say. Those stay as written; the card's why says where they lead.
*/
export function homeTitle(title: string, cwd: string, home: string, platform = process.platform, from = cwd) {
  const paths = pathsOf(platform);
  return title.replace(/(?<=^|[\s"'`=<>|;&(:,])(?:\.\.[\\/])+[^\s"'`]*/g, (p) => {
    if (/[$`{]/.test(p) || (platform !== "win32" && p.includes("\\"))) return p;
    const full = paths.resolve(from, p);
    const inside = paths.relative(cwd, full);
    if (stays(inside, paths)) return from === cwd ? p : inside.split(paths.sep).join("/") || ".";
    const r = paths.relative(home, full);
    return r && stays(r, paths) ? `~/${r.split(paths.sep).join("/")}` : full;
  });
}

/**
  What a card says a command reaches outside the project, so the person decides on the place it really reads: a word the shell
  fills in ($HOME, zsh's $=HOME, ~user) as written and said to be one, since no path Liner Code could make of it would be true; a
  pattern or a brace as the first place it names that leaves, walked as the shell walks it (a link before its `..` leads where
  the link does, as patternLeaves judges it), or as written when it matches nothing yet; anything else whole, from home (~/…).
  `word` is the shell word that left (runWords' `as`), when a word did. `place` is the path for the card's File field.
*/
export function reachWhy(away: string, word: string | undefined, cwd: string, home = homedir(), platform = process.platform, files = FILES): { place: string; text: string } {
  const paths = pathsOf(platform);
  const said = (p: string) => (p === home ? "~" : p.startsWith(home + paths.sep) ? `~/${p.slice(home.length + 1).split(paths.sep).join("/")}` : p);
  const whole = (p: string) => ({ place: p, text: `it reaches ${said(p)}, outside the project` });
  if (word !== undefined && (/[$`]/.test(word) || /^~[^\\/]/.test(word) || (platform === "win32" && /%[^%\s]+%/.test(word)))) return { place: away, text: `it reads a place the shell fills in: ${word}` };
  if (word === undefined || platform === "win32" || !globbed(word)) return whole(checkable(away) === undefined ? away : paths.resolve(cwd, away));
  const at = word.replace(/^~(?=$|\/)/, home);
  const found: string[] = [];
  for (const each of braces(at) ?? []) {
    // A part after the last wildcard is joined as written (patternMatches), so a match may not be there: the shell doesn't match it.
    const named = globbed(each) ? (patternMatches(each, cwd, platform, files) ?? []).filter((m) => there(m, files)) : [unescaped(each)];
    for (const m of named) {
      const to = walked(m, cwd, paths, files);
      if (!inFolder(cwd, to, platform, files)) found.push(to);
    }
  }
  const place = found.find((p) => files.exists(p)) ?? found[0];
  return place ? whole(place) : { place: away, text: `it reaches what ${said(at)} matches, outside the project` };
}

export function fromFolder(folder: string, path: string, platform = process.platform) {
  const paths = pathsOf(platform);
  const rel = paths.relative(folder, paths.resolve(folder, path));
  return rel && stays(rel, paths) ? rel : path;
}

/**
  The person's own checkout when a folder is a git worktree of it: its .git a file naming <checkout>/.git/worktrees/<name>.
  Undefined for a checkout itself, or a folder in no repository.
*/
export function checkoutOf(cwd: string, read = (path: string) => readFileSync(path, "utf8")) {
  try {
    const gitdir = /^gitdir:\s*(.+?)\s*$/m.exec(read(join(cwd, ".git")))?.[1];
    return gitdir ? /^(.+)[\\/]\.git[\\/]worktrees[\\/][^\\/]+[\\/]?$/.exec(resolve(cwd, gitdir))?.[1] : undefined;
  } catch {
    return undefined;
  }
}

/** The most of a file the agent's own read gets whole. */
const READ_MAX = 8 * 1024 * 1024;
/**
  A file as text for the agent's own read (fs/read_text_file): a regular file up to READ_MAX, with no NUL in it. Not a device
  (/dev/zero never ends, and would fill the engine), a pipe (opened without waiting, so one nobody writes can't hold it) or a
  folder; judged on the file opened, so what's read is what was judged.
*/
async function readText(path: string) {
  const fh = await openReal(path, constants.O_RDONLY);
  try {
    const info = await fh.stat();
    if (!info.isFile()) throw new Error("That isn't a file Liner Code reads as text.");
    if (info.size > READ_MAX) throw new Error(`That file is over ${READ_MAX / 1024 / 1024} MB, more than Liner Code reads whole.`);
    const bytes = Buffer.alloc(info.size);
    let got = 0;
    while (got < bytes.length) {
      const { bytesRead } = await fh.read(bytes, got, bytes.length - got, got);
      if (!bytesRead) break;
      got += bytesRead;
    }
    const text = bytes.subarray(0, got);
    if (text.includes(0)) throw new Error("That file isn't text.");
    return text.toString("utf8");
  } finally {
    await fh.close();
  }
}

/**
  Whether a word of a command that only reads leaves the project and what's handed to it. `~`, a
  variable and Windows's %VAR% can't be told, so they do. On a Mac a word that names nothing can't
  read anything, and is likely a pattern (`grep /api/`). Windows goes by the word alone: its Git Bash
  has paths of its own, /c/Users for C:\Users, and any other (/etc/hosts, /tmp/x) is in Git Bash's
  folder, not at C:\etc, so whether that exists says nothing. A brace is each word it makes, and a pattern never names a file
  as written, so it goes by where it can reach (patternLeaves).
*/
export function leaves(word: string, cwd: string, dirs: string[] = [], platform = process.platform, files = FILES): boolean {
  const windows = platform === "win32";
  if (/^~|\$/.test(word) || (windows && /%[^%\s]+%/.test(word))) return true;
  const each = braces(word);
  if (!each) return true;
  if (each.length !== 1 || each[0] !== word) return each.some((w) => leaves(w, cwd, dirs, platform, files));
  if (!windows && globbed(word)) return patternLeaves(word, cwd, dirs, platform, files);
  const path = windows ? word.replace(/^\/([a-zA-Z])(?=\/|$)/, "$1:/") : unescaped(word);
  if (windows && /^\/(?![\\/])/.test(path)) return true;
  const full = remote(path, platform) ? path : windows ? pathsOf(platform).resolve(cwd, path) : walked(path, cwd, pathsOf(platform), files);
  if ([cwd, ...dirs].some((d) => inFolder(d, full, platform, files))) return false;
  // A key's place leaves even before it's there (`cat ~/.ssh/id_rsa` on a machine with no ~/.ssh yet): a word that names nothing
  // is no place, but one in a key folder or file is always asked about. Only by CREDENTIAL, not secretFile, whose patterns would
  // take a quoted search (`grep "/api/.*"`) for a .env file. Only under home, where the person's keys and sign-ins are: elsewhere
  // a name that isn't there is a search's text (`grep -rn "/.ssh/" .`) or a name read from where a cd didn't go (`/usr/server.key`).
  // A process's environment or memory under /proc is asked about too, on a system that has one or not (a name that specific is no search's text).
  return windows || files.exists(full) || (CREDENTIAL.test(full) && (inFolder(homedir(), full, platform, files) || /^\/proc\//.test(full))) || linerKey(full, pathsOf(platform));
}

/**
  The folder a command runs in, from what its call names (`workdir`, a relative one read from the project): the project where it names
  none. Undefined where it can't be told: a word with a space or a control character at its ends, which OpenCode takes as written
  (2.6.6, seen: a folder named `sub ` is another one than `sub`), one that names another computer (`gpu:/work`), and no folder there.
*/
export function runsFrom(cwd: string, named: unknown, home: string): string | undefined {
  if (named === undefined || named === null || named === "") return cwd;
  if (typeof named !== "string" || named !== named.trim() || /[\0-\x1f\x7f]/.test(named) || (process.platform !== "win32" && /^[\w-]+:/.test(named))) return undefined;
  const at = resolve(cwd, named.replace(/^~(?=$|[\\/])/, home));
  return isDir(at) ? at : undefined;
}

/** What a card says of a command that would only read in the project, and may not where it runs (runsFrom, reads.ts). */
export const MISPLACED = { said: "Liner Code can't tell that this only reads in the folder it runs in.", why: "Liner Code can't tell that it only reads in the folder it runs in" };

/** The words that change a command's folder on the way, as OpenCode 2.4.2's own shell scanner reads them (popd takes none). */
const CHDIR = new Set(["cd", "chdir", "pushd", "push-location", "set-location"]);
const FOLDERS_MAX = 32;
/**
  Every folder a command's words may be read from: the folder it runs in, which is the call's `workdir` when it names one
  (OpenCode 2's shell runs it there, the project without one), and each folder a cd on the way may take it to (a bare cd
  never only reads, reads.ts onlyReads, so it isn't judged here). A word is judged from each, so `cat ../.ssh/id_rsa` from
  ~/Documents is the key it names, not a path from the project. Over FOLDERS_MAX, as each relative cd may double them, a word
  judged from only some could name nothing there and go unasked: `beyond` is then its last relative word, taken as leaving.
  Each word is the path (`at`) and the shell word that judges it (`as`): its folder escaped, as leaves and autoReadWord read
  a word's * ? [ { as the shell would (a project named `my [draft] app` isn't a pattern), and its `..` kept, which leaves
  takes from where a link before it leads.
*/
export function runWords(cwd: string, workdir: unknown, words: string[], home: string) {
  const tilde = (p: string) => p.replace(/^~(?=$|[\\/])/, home);
  const plain = (w: string) => /^~|\$/.test(w) || isAbsolute(w);
  const folders = new Set([typeof workdir === "string" && workdir.trim() ? resolve(cwd, tilde(workdir.trim())) : cwd]);
  let all = true;
  for (const [i, w] of words.entries()) {
    const to = CHDIR.has(w.toLowerCase()) ? words[i + 1] : undefined;
    // One the shell fills in ($HOME/x) can't be told, and its own word asks already (leaves).
    if (!to || to.includes("$")) continue;
    // A pattern (`cd x/**/k`) is wherever the shell matches it, which a folder named as written doesn't say: as too many.
    if (process.platform !== "win32" && globbed(to)) {
      all = false;
      break;
    }
    // Repeats go as they come, so cds that go nowhere (`cd .`) never fill the list.
    for (const f of [...folders]) folders.add(resolve(f, tilde(to)));
    if (folders.size > FOLDERS_MAX) {
      all = false;
      break;
    }
  }
  const asWord = (folder: string) => (process.platform === "win32" ? folder : folder.replace(/[\\*?[\]{}]/g, "\\$&"));
  const under = (folder: string, word: string) => (folder.endsWith(sep) ? folder : folder + sep) + word;
  const from = [...folders].slice(0, FOLDERS_MAX);
  const each = words.flatMap((w) => (plain(w) ? [{ at: w, as: w, word: w }] : from.map((f) => (process.platform === "win32" ? { at: resolve(f, w), as: resolve(f, w), word: w } : { at: walked(unescaped(w), f, posix, FILES), as: under(asWord(f), w), word: w }))));
  return { words: [...new Map(each.map((w) => [w.as, w] as const)).values()], beyond: all ? undefined : words.findLast((w) => !plain(w)), folders: from };
}

/**
  Where a command that only reads leaves the project, by its words from every folder they may be read in (runWords): the first
  that leaves (leaves), unless Auto reads it by itself (autoReadWord) or it's in a folder the step was allowed (`allowed`).
  Undefined when none does. The one rule the ACP and OpenCode drivers and Auto's rule in runtime.ts (autoLets) all judge by, so
  a cd that hides a key from one hides it from none. `names` is a command that only lists (listsNames).
*/
export function outsideWord(from: ReturnType<typeof runWords>, cwd: string, dirs: string[] | undefined, auto: boolean, allowed = (_path: string) => false, follows = false, names = false) {
  const out = from.words.filter((w) => !allowed(w.at) && leaves(w.as, cwd, dirs) && !(auto && autoReadWord(w.as, cwd, process.platform, names)));
  // A key's place leaves before it's there (leaves), so one word judged from several folders may name it twice: the card says the one
  // that is, else the one read from the last folder a cd takes it to, where the command means to read it.
  const same = out.filter((w) => w.word === out[0]?.word);
  const word = (out.find((w) => FILES.exists(w.at)) ?? same.at(-1))?.at ?? from.beyond;
  return word ?? (follows ? followedOut(from, cwd, dirs ?? [], auto, allowed) : undefined);
}

/**
  The first place a command's words name in the project by their letters that leads out of it through a link (`keys/authorized_keys`,
  keys a link to ~/.ssh), from every folder a cd takes it to (runWords): Auto's allowlist (risk.ts, routine) reads a word by its
  letters only, and refuses every place outside the project they name. A redirect's target and a flag's value, after `=` or glued
  to it, are words too, and so is a place written in full that lies in the project by its letters (`<project>/link/a`); any other full
  one the allowlist has judged. `ok` is a place it may still reach (a temporary folder at Auto). Undefined when none leads out. The words
  are those the allowlist read (risk.ts, wordsNamed): a command it can't split for sure leads out as far as this can tell.
*/
export function linkedWord(command: string, cwd: string, ok = (_path: string) => false) {
  const paths = pathsOf(process.platform);
  const named = wordsNamed(unwrapped(command));
  if (!named && process.platform !== "win32") return command;
  const words = (named ?? shellWords(unwrapped(command)).map((raw) => raw.replace(new RegExp(QUOTES, "g"), (_, a?: string, b?: string) => a ?? doubled(b ?? "")).replace(/^\d*[<>]+/, ""))).flatMap((w) =>
    [...new Set([w, w.replace(/^[^=]*=/, ""), ...(/^-[^-]/.test(w) ? flagTails(w) : [])])]
      .filter((c) => c && (!isAbsolute(c) || stays(paths.relative(cwd, paths.resolve(c)), paths)))
      // What the shell handed over is a name as it stands: a ~ or a $ in it is a letter (runWords reads one at a word's start as home or a
      // variable), and so is a backslash, which runWords would take off (unescaped).
      .flatMap((c) => (/^[~$]/.test(c) ? (named ? [`./${c}`] : []) : named && c.includes("\\") ? [c, c.replace(/\\/g, "\\\\")] : [c])),
  );
  const from = runWords(cwd, undefined, words, homedir());
  return from.words.find((w) => !inFolder(cwd, w.at) && !ok(w.at))?.at ?? from.beyond;
}

/**
  For a search that follows links (followsLinks): the first link in the folders it walks that leads out of the project, as
  the search would go, through links to other folders in it too (src/x -> ../x, whose x/k -> ~/.ssh). The folders named, or
  with none, the ones it runs in. A link out goes at Auto only where a read would by itself (tempPlace, readableOutside), and
  the walk goes on there. Over LEAVES_MAX places, the folder walked is taken as leaving.
*/
function followedOut(from: ReturnType<typeof runWords>, cwd: string, dirs: string[], auto: boolean, allowed: (path: string) => boolean) {
  const paths = pathsOf(process.platform);
  const roots = [cwd, ...dirs].map((d) => realPath(d, paths, FILES));
  const inside = (real: string) => roots.some((r) => r !== null && stays(paths.relative(r, real), paths));
  const named = from.words.map((w) => w.at).filter((at) => paths.isAbsolute(at) && isDir(at));
  const todo = named.length ? named : [...from.folders];
  const seen = new Set<string>();
  let count = 0;
  while (todo.length) {
    const dir = todo.pop()!;
    const real = realPath(dir, paths, FILES);
    if (!real || seen.has(real)) continue;
    seen.add(real);
    let entries: Dirent[];
    try {
      entries = readdirSync(real, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (++count > LEAVES_MAX) return dir;
      const at = paths.join(real, e.name);
      if (e.isDirectory()) todo.push(at);
      if (!e.isSymbolicLink()) continue;
      // A link to nothing reads nothing.
      const to = realPath(at, paths, FILES);
      if (!to || !FILES.exists(to)) continue;
      if (!inside(to) && !allowed(at) && !(auto && (tempPlace(to, cwd, false) || readableOutside(to, cwd)))) return at;
      if (isDir(to)) todo.push(to);
    }
  }
  return undefined;
}

/**
  Where a pattern starts: the folder written before its first part with a wildcard, and how many times it goes up after it, for
  each `..` and each part that could be `..` (`.*`, which bash 3.2, a Mac's sh, lets match it). The folder is walked as the system
  walks it (walked), so `x/up/../../.s?h/*` with x/up a link starts from where the link leads, gone up twice.
*/
function patternRoot(word: string, cwd: string, platform: NodeJS.Platform, files: Files) {
  const parts = word.split("/");
  const first = parts.findIndex(globbed);
  const before = parts.slice(0, first).map(unescaped).join("/") || (first > 0 ? "/" : ".");
  const up = parts.slice(first).filter((p) => unescaped(p) === ".." || /^\.[*?[]/.test(p)).length;
  return { parts, first, at: walked(before, cwd, pathsOf(platform), files), up };
}

/** Over this many places a pattern matches, it's taken as one that names anything. */
const MATCHES_MAX = 1000;
/** Over this many, a pattern that starts in the project is taken as leaving it: past any node_modules, and still quick to follow. */
const LEAVES_MAX = 50_000;
/**
  The places a pattern names, as the shell matches them from where it starts: each part with a wildcard against the names in the
  folders so far (a dot file only by a part that starts with a dot, and `..` by one that matches it, as bash 3.2 does), each other
  part joined as written. A folder that can't be listed matches nothing, as in the shell. A `**` part before another is both
  shells' (doubleStar). Null when it matches more than `max`, or nothing here lists folders.
*/
function patternMatches(word: string, cwd: string, platform: NodeJS.Platform, files: Files, max = MATCHES_MAX): string[] | null {
  const paths = pathsOf(platform);
  const { parts, first, at } = patternRoot(word, cwd, platform, files);
  if (!files.list) return null;
  const under = (dir: string, name: string) => (dir.endsWith(paths.sep) ? dir + name : dir + paths.sep + name);
  let now = [at];
  const rest = parts.slice(first);
  for (const [i, part] of rest.entries()) {
    if (!globbed(part)) {
      now = now.map((dir) => under(dir, unescaped(part)));
      continue;
    }
    if (/^\*\*\*?$/.test(part) && i < rest.length - 1) {
      const next = doubleStar(part, now, files, under, max);
      if (!next) return null;
      now = next;
      continue;
    }
    const re = globName(part);
    if (!re) return null;
    const dots = /^\\?\./.test(part);
    const next: string[] = [];
    for (const dir of now) {
      let names: string[];
      try {
        names = files.list(dir);
      } catch {
        continue;
      }
      // A listing never holds `..`, which goes up from where the folder really is (walked, patternLeaves).
      if (dots && re.test("..")) names = [...names, ".."];
      for (const name of names) if ((dots || !name.startsWith(".")) && re.test(name) && next.push(under(dir, name)) > max) return null;
    }
    now = next;
  }
  return now;
}

/**
  What a `**` part before another matches from each folder: in zsh, a Mac's own shell, the folder and every real folder below it
  but a dot folder's, links not followed, so a link two folders down is in reach; in bash with no globstar it's `*`, which takes
  a link to a folder too. Both, then. zsh's `***` follows links as well, which this doesn't walk: null, as for more than `max`.
*/
function doubleStar(part: string, from: string[], files: Files, under: (dir: string, name: string) => string, max: number) {
  if (part === "***" || !files.list) return null;
  const out: string[] = [];
  for (const top of from) {
    if (out.push(top) > max) return null;
    const todo = [top];
    while (todo.length) {
      const dir = todo.pop()!;
      let names: string[];
      try {
        names = files.list(dir);
      } catch {
        continue;
      }
      for (const name of names) {
        if (name.startsWith(".")) continue;
        const at = under(dir, name);
        let folder = false;
        let link = false;
        try {
          const info = files.lstat(at) as { isDirectory?(): boolean; isSymbolicLink?(): boolean };
          folder = info.isDirectory?.() === true;
          link = info.isSymbolicLink?.() === true;
        } catch {}
        if (folder) todo.push(at);
        if ((folder || (link && dir === top)) && out.push(at) > max) return null;
      }
    }
  }
  return out;
}

/**
  Whether a pattern can reach outside the project (`~/.s?h/id_*`, `../h?me/.aws/cred*`): by where it starts, gone up as it goes
  (patternRoot), and by each place it matches, since a match may be a link out of the project (`key?` for a link keys -> ~/.ssh),
  and a `..` after it goes up from where that link leads (walked). A folder that isn't there makes the pattern match nothing, as
  `grep /api/.*` doesn't, unless it's under home. From the project, only a link leads a match out, so up to LEAVES_MAX of them are each followed: a
  pattern over a big node_modules (`ls node_modules/*`) still stays in it.
*/
function patternLeaves(word: string, cwd: string, dirs: string[], platform: NodeJS.Platform, files: Files) {
  const paths = pathsOf(platform);
  const { at, up } = patternRoot(word, cwd, platform, files);
  const inside = (path: string) => [cwd, ...dirs].some((d) => inFolder(d, path, platform, files));
  const top = paths.resolve(at, ...Array<string>(up).fill(".."));
  // A folder under home that isn't there yet still leaves (`~/.config/*/hosts.yml` on a machine with no ~/.config): the next run
  // may have it, and the shell fills it in with a sign-in then. Elsewhere it's likely a search's text (`grep /api/.*`).
  if (!files.exists(at)) return !inside(top) && inFolder(homedir(), at, platform, files);
  if (!inside(top)) return true;
  const matches = patternMatches(word, cwd, platform, files, LEAVES_MAX);
  if (!matches) return true;
  // As inFolder, with the folders' own real paths found once rather than for each of thousands of matches.
  const roots = [cwd, ...dirs].map((d) => realPath(d, paths, files));
  return !matches.every((m) => {
    const at = walked(m, cwd, paths, files);
    const real = realPath(at, paths, files);
    // A link to nothing reads nothing, as for a path written whole (leaves) and a search's walk (followedOut).
    if (!real) return !files.exists(at);
    return roots.some((r) => r !== null && stays(paths.relative(r, real), paths));
  });
}

/**
  A mode that only reads: one named plan, architect, read(-only) or ask, by its last part (Copilot's ids
  are URLs). Not one that says so in passing:
  "dontAsk" skips every question, the opposite of what Read only asks for, and "task" is no question.
*/
const readMode = (id: string) => /^(plan|architect|ask|read)([-_]?only)?(?![a-z])/i.test(id.slice(id.lastIndexOf("#") + 1));

/** The agent's modes, from a `mode` config option (ACP's newer way) or `modes`. */
function modesOf(s: Json) {
  const options = (s.configOptions as Json[] | undefined) ?? [];
  const select = (category: string) => options.find((c) => c.category === category && (c.type === undefined || c.type === "select"));
  const option = select("mode") ?? select("collaboration_mode");
  if (option) {
    // A select's choices may come in groups.
    const ids = ((option.options as Json[] | undefined) ?? []).flatMap((c) => (Array.isArray(c.options) ? (c.options as Json[]) : [c])).map((c) => String(c.value));
    return { via: String(option.id), now: option.currentValue, ids };
  }
  const modes = s.modes as { currentModeId?: unknown; availableModes?: { id: string }[] } | undefined;
  return { via: undefined, now: modes?.currentModeId, ids: (modes?.availableModes ?? []).map((m) => m.id) };
}

/**
  An agent's error as words. JSON-RPC leaves `data` open, and the ACP libraries put the reason behind a bare "Internal error"
  there, as a string or as `details`: it's added unless the message says it already.
*/
/**
  The message an ACP agent's prompt_suggestions_update suggests you send next: its first suggestion made only of text, since taking
  it puts words in the box and nothing else. Each update replaces the last, so "" (one with nothing to offer, or only a dash or
  dots, as a model told to say nothing may send) takes it back. Undefined for an update that isn't one this can read.
*/
/**
  Whether a session asks its agent for suggested next messages: only one of yours with its own message box. Not a side chat, a
  sidekick, a swarm worker, a scan, a sealed or one-off read (the Reviewer, a commit message) or a bare model, whose suggestions
  nobody would see though the agent spent a request on each (as claude.ts decides for Claude Code).
*/
export const suggestsHere = (o: Pick<OpenOptions, "plain" | "side" | "sidekick" | "swarm" | "scan" | "ephemeral" | "sealed">) => !(o.plain || o.side || o.sidekick || o.swarm || o.scan || o.ephemeral || o.sealed);

export function promptSuggestion(u: Json): string | undefined {
  if (!Array.isArray(u.suggestions)) return undefined;
  const blocks = (u.suggestions as Json[]).map((s) => s?.prompt).find((p): p is Json[] => Array.isArray(p) && p.length > 0 && p.every((b) => b?.type === "text" && typeof b.text === "string"));
  const text = blocks?.map((b) => b.text as string).join("").trim() ?? "";
  return /[\p{L}\p{N}]/u.test(text) ? text : "";
}

export function errorWords(e: { message?: unknown; data?: unknown }) {
  const message = typeof e.message === "string" ? e.message.trim() : "";
  const d = e.data;
  const details = (typeof d === "string" ? d : d && typeof d === "object" && typeof (d as Json).details === "string" ? String((d as Json).details) : "").trim();
  if (!details || message.includes(details)) return message || details;
  return message ? `${/[.!?:]$/.test(message) ? message : `${message}:`} ${details}` : details;
}

/** A block of an agent's message as text: what isn't text leaves a mark. */
function blockText(c: unknown) {
  const b = (c ?? {}) as Json;
  const uri = typeof b.uri === "string" && !/^data:/i.test(b.uri) ? b.uri : "";
  switch (b.type) {
    case "text":
      return String(b.text ?? "");
    case "image":
    case "audio":
      return `[${b.type}${b.mimeType ? ` (${b.mimeType})` : ""}${uri ? `: ${uri}` : ""}]`;
    case "resource_link":
      return `[${b.title || b.name || "resource"}${uri ? `: ${uri}` : ""}]`;
    case "resource": {
      const r = (b.resource ?? {}) as Json;
      return typeof r.text === "string" ? r.text : `[binary resource${r.mimeType ? ` (${r.mimeType})` : ""}${r.uri ? `: ${r.uri}` : ""}]`;
    }
    default:
      return "";
  }
}

/** One field of an agent's form, in the shapes ACP has for a choice: oneOf or enum, items of anyOf or enum for several. */
type FormChoice = { const: string; title?: string; description?: string };
type FormField = { type?: string; title?: string; description?: string; enum?: string[]; oneOf?: FormChoice[]; items?: { enum?: string[]; anyOf?: FormChoice[] } };
export type FormSchema = { properties?: Record<string, FormField>; required?: string[] };

/**
  A form an agent wants filled in, as the question card asks it, with what turns each answer back
  into the field's value. OpenCode's question tool comes this way, each question with a "<key>_custom"
  field for an answer of your own, which the card's Something else fills; Antigravity's ask_question the same, its field
  "<key>_other". Antigravity names its questions q1, q2 and so on and sends them in the order of their names as text (q1, q10,
  q2), so questions named that way are asked by number.
*/
export function formFields(message: string, schema: FormSchema | undefined) {
  const props = schema?.properties ?? {};
  const own = (key: string) => ["_custom", "_other"].find((end) => props[`${key}${end}`]);
  const asked = Object.entries(props).filter(([key]) => !["_custom", "_other"].some((end) => key.endsWith(end) && props[key.slice(0, -end.length)]));
  const numbered = asked.every(([key]) => /^q\d+$/.test(key));
  return (numbered ? asked.sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1))) : asked)
    .map(([key, f]) => {
      const listed = f.oneOf ?? f.items?.anyOf ?? (f.enum ?? f.items?.enum)?.map((v): FormChoice => ({ const: v }));
      const choices: { label: string; value: string | boolean; description?: string }[] =
        f.type === "boolean" ? [{ label: "Yes", value: true }, { label: "No", value: false }] : (listed ?? []).map((c) => ({ label: c.title ?? c.const, value: c.const, description: c.description }));
      const question: Question = {
        question: f.description || f.title || message,
        header: f.title,
        multiSelect: f.type === "array" || undefined,
        options: choices.map(({ label, description }, i) => ({ label, description, suggested: i === 0 && /recommend/i.test(label + (description ?? "")) })),
      };
      const end = own(key);
      return { key, type: f.type, custom: end ? `${key}${end}` : undefined, choices, question };
    });
}

/**
  The card's answers, by question, as the form's content. Several choices come back from the card as one line of labels
  (picked.ts), which goes as the list of their values, with your own words in the field for them where the form has one.
*/
export function formContent(fields: ReturnType<typeof formFields>, answers: Record<string, string>) {
  const content: Record<string, unknown> = {};
  for (const f of fields) {
    const said = answers[f.question.question];
    if (!said) continue;
    if (f.type === "array") {
      const { values, mine } = pickedParts(said, new Map(f.choices.map((c) => [c.label, String(c.value)])));
      if (mine && f.custom) {
        if (values.length) content[f.key] = values;
        content[f.custom] = mine;
      } else content[f.key] = mine ? [...values, mine] : values;
      continue;
    }
    const choice = f.choices.find((c) => c.label === said);
    if (!choice && f.custom) content[f.custom] = said;
    else {
      const value = choice ? choice.value : f.type === "number" || f.type === "integer" ? Number(said) : said;
      content[f.key] = value;
    }
  }
  return content;
}

/**
  What an agent offers with an ask, by what each option says it does: a yes for this step, a yes the agent keeps for the steps after it,
  and a no (one for this step where it has one). An option that doesn't say, or names no id to answer with, is never picked.
*/
function offersOf(options: unknown) {
  const all = (Array.isArray(options) ? options : []).filter((o): o is { optionId: string; kind: string } => typeof o?.optionId === "string" && typeof o.kind === "string");
  const first = (is: (kind: string) => boolean) => all.find((o) => is(o.kind))?.optionId;
  return { once: first((k) => k === "allow_once"), lasting: first((k) => k !== "allow_once" && k.startsWith("allow")), no: first((k) => k === "reject_once") ?? first((k) => k.startsWith("reject")) };
}
/** An ask that is open: the call it is for, and what lets its card go when the agent gives up on it, by taking the request back (`back`) or by ending the call. */
type OpenAsk = { call?: string; gone: AbortController; back?: boolean };

/** A bot's chat opened on an agent that may not be the bot's: said in words, nothing sent, and its conversation let go. */
class Unheld extends Error {}

class AcpSession implements ProviderSession {
  /** Files you allowed an edit of this turn, by the place each really was as you did: a write of one needn't ask again, nor be in the project. */
  private granted = new Set<string>();
  /** The same for the files you allowed it to read. */
  private opened = new Set<string>();
  /** Those its own reads ask you about now, with your answer to come. */
  private reading = new Map<string, Promise<boolean>>();
  /** Steps you've let go outside the project this turn, and the folders each was let reach: the step's own ask needn't say so again for those. */
  private reached = new Map<string, string[]>();
  /** Ends the turn under way and says why, for what OpenCode wouldn't end by itself; only its turns have one. */
  private cut: ((why: string) => void) | null = null;
  /** Steps refused this turn. */
  private refused = 0;
  private child: ChildProcessWithoutNullStreams | null = null;
  private seq = 1;
  /** Each request with the process it went to: one that ends fails only its own, never the next one's. */
  private pending = new Map<number | string, { resolve: (v: Json | null) => void; reject: (e: Error) => void; child: ChildProcessWithoutNullStreams | null; nullable?: boolean }>();
  private session: string | undefined;
  private booting: Promise<void> | null = null;
  /** The session it was to load and couldn't (or can't load any): said once, so the runtime sends the conversation so far. */
  private lost: string | undefined;
  /** The agent takes images in a prompt (its promptCapabilities say so). */
  private images = false;
  /** The agent takes MCP servers by address too (its mcpCapabilities say http), not only commands. */
  private http = false;
  /** It takes Liner Code's own tools over the pipe it is driven by (Liner Code Cli from 0.7.0), so no process is started beside it for them. */
  private piped = false;
  /** It shows the whole conversation of an agent it started (Liner Code Cli, liner-cli.ts AGENT_CHAT). */
  private showsChats = false;
  /** A message for the running turn, where the agent takes one (Liner Code Cli from the version that says so); known once it is up. */
  steer?: (text: string, files?: string[]) => Promise<boolean>;
  /** The messages it took while this turn's prompt is out, in order; undefined with none out, when it is given none. */
  private steered: string[] | undefined;
  /** Those tools' server in here, for such an agent. */
  private tools?: ReturnType<typeof linerServer>;
  /** It takes connections at an address though its mcpCapabilities don't say so (AcpSession.takesHttp). */
  private httpUnsaid = false;
  private sink: TurnSink | null = null;
  private signal: AbortSignal | null = null;
  /** The commands that took a turn of their own to run, by their call, with what says that one has ended (itsTurn). */
  private building = new Map<string, () => void>();
  private calls = new Map<string, ToolCall>();
  /**
    What each call of this turn has named over all its updates, kept growing where its row takes each update's locations whole:
    the places it named, and the files it said it changes (changedPaths, null once one part didn't say). An ask is judged by all
    of it, so a later update can't take back a file outside the project an earlier one named.
  */
  private touched = new Map<string, { places: string[]; changes: string[] | null }>();
  /** Antigravity's update_steps calls this turn: its checklist, shown as the Plan card, not as rows. */
  private steps = new Set<string>();
  private canLoad = false;
  /** The session's cost as the agent last said it; unknown until it says, in a session loaded from before. */
  private spent: number | null = 0;
  /**
    Hermes's prompt result carries its session's counters, not the turn's (acp_adapter/gateway_session_meta.py, turn_usage):
    the last ones, so a turn counts what they grew by. Zero for a session it opened; null for one it loaded, whose
    first turn counts whole, as nothing says how much of that was before.
  */
  private counted: { input: number; output: number; reads: number } | null = { input: 0, output: 0, reads: 0 };
  /** The agent's own modes: its plan-like one Read only puts it in, the one it works in otherwise, and the config option that sets them, if one does. */
  private modes: { read?: string; work?: string; via?: string; ids?: string[] } = {};
  /** The mode it's in, as far as it said, or as it last switched. */
  private current: string | undefined;
  /** The level's mode it left by itself (current_mode_update), to go back to and say so as the next turn starts. */
  private drifted: string | undefined;
  /** Switches of mode asked for and not answered yet: what it says of its mode meanwhile may be about an earlier one. */
  private switching = 0;
  /** This turn has put the agent back in the level's mode once (1), and said it left it again (2): no more back and forth in one turn. */
  private putBack = 0;
  /** That switch back, while it's on its way: the next turn waits for it rather than sending another. */
  private putting: Promise<void> | undefined;
  /** Its own mode for each access level, for an agent Liner Code knows (AcpSpec.modes): set at the start and at every change of level. */
  private levels: Partial<Record<Access, string>> | undefined;
  /** The person's checkout this session's worktree belongs to (checkoutOf), once looked for; null when it's none. */
  private checkout: string | null | undefined;
  /** The conversations agy had notes on as its process started (agyNotes): one of those isn't a subagent's of this one. */
  private noted = new Set<string>();
  /** The steps it asked about this turn. */
  private askedFor = new Set<string>();
  /** What it asked about this turn, for a step whose ask came under another id than its own (Hermes's): the commands, and the files. */
  private askedOf = { commands: new Set<string>(), files: new Set<string>() };
  /** The calls it asked about, as the ask names them: some agents name a call nowhere else, and its row takes that name. */
  private asCalled = new Map<string, ToolCall>();
  /** What its row says of a call that got a no this turn and so never ran: agy's own words for it are "user denied permission", whoever said the no, and an order to its model. */
  private noes = new Map<string, string>();
  /** Its asks that are open, by the request's id. */
  private open = new Map<number | string, OpenAsk>();
  /** Each call you were asked about this turn and hasn't ended: what was asked, and your answer or the wait for it, for the agent that asks twice (agy asks for a workflow's file, then for the workflow). */
  private answers = new Map<string, { what: string; /** The places it named, as it named them, with where each really was. */ led: { as: string; at: string }[]; /** What the card said. */ said: string[]; answer: Promise<{ allow: boolean; reason?: string; level?: boolean }> }>();
  /** Stop, or Liner Code, has ended the turn and no other has begun: what the agent goes on to ask for is nobody's. */
  private halted = false;
  /** The step an agent took a yes that lasts for at Full access: said once a turn runs below it. */
  private lasting: string | undefined;
  /** What was said of steps it took without asking (unasked): once for its commands and once for its edits. */
  private toldUnasked = new Set<"command" | "edit">();
  /** It has said this turn that Read only refused a step. */
  private readRefused = false;
  /** Liner Code said no to a step this turn (the level, a card, work past the turn): a cancel after it is the agent taking that no. */
  private saidNo = false;
  /** What it has said this turn. */
  private spoken = "";
  /** The calls refused this turn as work that would run on after it: they never ran. */
  private kept = new Set<string>();
  /** What was refused in the last turn, and why, for the model to hear at the start of the next (agy ends its turn on a no). */
  private refusedLast = "";
  /** The access level the model was last told of in this process's conversation: none yet, after every start, resume or load. */
  private told: Access | undefined;
  /** What Liner Code ended at the end of the last turn, for the model to hear at the start of the next. */
  private endedLast = "";
  /**
    A turn the agent began by itself (AcpSpec.detaches): Hermes's gateway answering with what the agents it sent off found, in
    a turn of its own after yours, whose updates come with no prompt of Liner Code's open. Pending: offered to the runtime
    (o.wake), its updates kept till it runs. Running: shown as "Hermes carries on by itself". Dropping: you stopped it, or the
    runtime let it go; Liner Code can't stop a turn it didn't start (ACP's session/cancel reaches only its own prompt), so the
    rest of it passes unshown till it ends (OWN_WAITS), and the next one is offered again.
  */
  private own: Own | null = null;
  /** When a turn of Liner Code's last ended (OWN_WAITS.tailMs). */
  private endedAt = 0;
  /** The marker everything this session's agent starts carries (exec.ts Mark), for an agent whose work outlives its turn. */
  private mark: Mark = { value: randomBytes(9).toString("hex") };
  /** The markers of the processes it started and hasn't closed yet (close ends what holds each, and removes it). */
  private marks: Mark[] = [];
  /** Its own processes as the turn started (its MCP servers, a language server): what is marked besides them at the end is the turn's. */
  private resident = new Set<number>();
  /**
    The name Liner Code's server goes to it under: `liner`, or one of its own (AcpSpec.tagged), which nothing of the person's can
    take: made new each time its process starts (spawnAt), a resume and a reload included, and kept nowhere, so no name a person
    could have read from an earlier session or from Liner Code's state is the one in use. Only this one is Liner Code's (ours).
  */
  private server: string;
  /** Its name was given (OpenOptions.mcpName), not made: kept as it is. */
  private named: boolean;
  /** The server name the model was last told of in this process's conversation (AcpSpec.tagged): none yet after every start. */
  private toldName: string | undefined;
  /** Its instructions go in its system prompt (AcpSpec.systemPrompt, and the agent says it takes them). */
  private system = false;
  /** It resumes a session without playing its history back (sessionCapabilities.resume). */
  private canResume = false;
  /** Starts checked against its gate: one closed while it was being checked doesn't start. */
  private epoch = 0;
  private gating = false;
  /** Its asks (permission, forms) open now: a prompt waiting on you isn't a quiet one. */
  private asking = 0;
  /** When it last said anything. */
  private heard = 0;
  /** It calls a connection's tools without asking (AcpSpec.unasked). */
  private unasked = false;
  /** The connections kept from it that the model was last told of, so a change is said once. */
  private toldHeld = "";
  /** Its thinking level as a config option (Antigravity's thought_level), and the levels it takes now. */
  private thought: { id: string; values: string[]; now?: string } | undefined;
  /** The level it stood at by itself, kept once Liner Code set another, for when the effort is its own again (toEffort). No `level`: it never said which. */
  private ownThought: { level?: string } | undefined;
  /** The model id the live session is currently running on, used to cache observed thought_level options. */
  private activeModel: string | undefined;
  /** Whether the agent advertised a native /compact command via available_commands_update. */
  private compactCommand = false;
  /** This process has listed its commands (available_commands_update): what it lacks there it lacks. */
  private listedCommands = false;
  /** The commands it listed, by name, for a bot's chat to know which agent runs (agy-chat.ts notHeld). */
  private commandNames: string[] | undefined;
  /** A bot's chat or a session of its work, as it was laid down for the process under way (AcpSpec.botsFrom, agy-chat.ts). */
  private laid: AgyLaid | undefined;
  /** What may be its service's no, held until what comes next tells it from the model's own words (AcpSpec.serviceSaid). */
  private unsure: { said: string; key?: string } | undefined;
  /** What waits for the list to come (canCompact). */
  private onListed = new Set<() => void>();
  /** A mode it didn't switch to: tried again before the next prompt. */
  private wanted: string | undefined;
  /** The last mode asked for: how an earlier switch ends no longer matters once this one's on its way. */
  private lastMode: string | undefined;
  /** What it said while it started, with no turn to say it in yet. */
  private notes: string[] = [];
  /** Tools' output waiting for its next showing, by call. */
  private later = new Map<string, NodeJS.Timeout>();
  /** When each call's output last reached the app. */
  private shown = new Map<string, number>();
  /** Commands' output as their agent streams it, by call (TERMINAL_KEYS). A call is only shown in its turn, so they go with it. */
  private terms = new Map<string, Term>();
  /** Hermes's delegations this turn, by call: the tasks each started with, read off its first words. A call is only shown in its turn, so they go with it. */
  private delegations = new Map<string, { goal: string; role?: string }[]>();
  /** Liner Code Cli's agents this turn, by call, each put together from what every update of its call said (liner-cli.ts heardAgent). */
  private cliAgents = new Map<string, CliAgent>();
  /**
    Agents in the background whose live logs are followed onto their rows (readLiveLog), by row key: past their turn too, till each
    ends. `end` says on its row that it stopped, for a session that closes first: its agents go with its process.
  */
  private follows = new Map<string, { timer: NodeJS.Timeout; end: () => void }>();
  private pid: string;
  private stderr = "";
  private o: OpenOptions;
  private cmd: string[];
  /** The command that signs this agent in. */
  private login: string;
  /** It's OpenCode, whose subagents can't be answered for. */
  private opencode: boolean;

  /**
    Whose project files are held back below Full until the person trusts the folder (project-files.ts): OpenCode's, and Hermes's
    where the person switched a project's plugins on, which it otherwise leaves alone. Unset for an agent Liner Code can't hold.
  */
  private ownTool() {
    return this.opencode ? ("opencode" as const) : this.pid === "hermes" && /^(?:1|true|yes|on)$/i.test(this.o.env.HERMES_ENABLE_PROJECT_PLUGINS ?? "") ? ("hermes" as const) : undefined;
  }
  /** Whether the process under way was started without those files, and whether there were any. */
  private holding = { held: false, some: false };
  /** The process under way has the project's instructions from Liner Code, as OpenCode doesn't read them while its files are held. */
  private worded = false;
  /** Whether a process started now, at `access`, leaves those files out, and whether there are any. */
  private ownNow(access = this.o.access) {
    const tool = this.ownTool();
    return tool ? { held: heldFor(this.o.cwd, access), some: ownFiles(tool, this.o.cwd).length > 0 } : { held: false, some: false };
  }

  /** What Liner Code knows of this agent's ways (AcpSpec): none of it for an agent you added. */
  private known: Known;

  constructor(o: OpenOptions, cmd: string[], login = "", opencode = false, pid = "acp", known: Known = {}) {
    this.o = o;
    this.cmd = cmd;
    this.login = login;
    this.opencode = opencode;
    this.pid = pid;
    this.known = known;
    this.levels = known.levels;
    this.unasked = Boolean(known.unasked);
    this.toldSession = Boolean(o.resume);
    this.named = Boolean(o.mcpName);
    this.server = o.mcpName ?? (known.tagged ? newServerName() : "liner");
    // Only an agent whose work ends with each turn can say it's settled (settledNow).
    if (known.endsWork) this.settled = () => this.settledNow();
    // A session it loads may have been told before that the connections were kept from it: it hears where they stand now.
    if (this.unasked && o.resume && o.connections?.length) this.toldHeld = "?";
  }

  /**
    The connections this session hands the agent. One that calls a connection's tools without asking (AcpSpec.unasked) gets
    them only where Liner Code would let them run without a card anyway: at Full access, in a session that isn't a side chat
    (Claude Code and OpenCode bring a card for them at every other level, and the Reviewer's look at Auto). Elsewhere they
    stay out, and both you and the model are told.
  */
  private handed(o: Pick<OpenOptions, "access"> = this.o) {
    // One that takes no MCP server by address gets none of those at any level (Antigravity 1.5.6 says no http in its mcpCapabilities;
    // Hermes, Grok and OpenCode over ACP neither): acpMcp leaves them out, so they're counted as kept from it, and said.
    const all = (this.o.connections ?? []).filter((c) => c.stdio || this.takesHttp(o));
    return this.unasked && !(o.access === "full" && !this.o.side && !this.o.plain) ? [] : all;
  }
  /**
    Whether it is handed connections at an address here: one whose mcpCapabilities say http, at every level; one whose version
    takes them without saying so (AcpSpec.httpFrom, agy from 1.5.22), only at Full access, outside a side chat, where nothing it
    is handed asks first anyway.
  */
  private takesHttp(o: Pick<OpenOptions, "access"> = this.o) {
    return this.http || (this.httpUnsaid && o.access === "full" && !this.o.side && !this.o.plain);
  }
  /** The connections kept from it here, by name: for its level, and those it can't take at all (by address). */
  private held(o: Pick<OpenOptions, "access"> = this.o) {
    const given = new Set(this.handed(o).map((c) => c.name));
    const out = (this.o.connections ?? []).filter((c) => !given.has(c.name));
    const unreachable = (c: Connection) => !c.stdio && !this.http && !this.httpUnsaid;
    return { level: out.filter((c) => !unreachable(c)).map((c) => c.name), http: out.filter(unreachable).map((c) => c.name) };
  }
  /** What the person is told of the connections kept from this session, or "". */
  private heldNotice() {
    const { level, http } = this.held();
    const bin = this.called;
    const one = (names: string[], a: string, b: string) => (names.length === 1 ? a : b);
    return [
      level.length ? `${one(level, "Your connection", "Your connections")} ${level.join(", ")} ${one(level, "isn't", "aren't")} in this session: ${bin} runs a connection's tools without asking, so Liner Code hands them over only at Full access${this.o.side ? ", and never to a side chat" : ""}.` : "",
      http.length ? `${one(http, "Your connection", "Your connections")} ${http.join(", ")} can't reach ${bin} at any level: it takes connections that run as a command on this Mac, not ones at an address.` : "",
    ].filter(Boolean).join(" ");
  }
  /** What the model is told of the same, or "". */
  private heldModelNote() {
    const { level, http } = this.held();
    const all = [...level, ...http];
    if (!all.length) return "";
    return `(Not in this session: ${all.join(", ")}, the person's own ${all.length === 1 ? "connection" : "connections"}.${level.length ? ` You'd call ${level.length === 1 ? "its" : "their"} tools without anyone being asked, so Liner Code hands ${level.length === 1 ? "it" : "them"} over only at Full access.` : ""}${http.length ? ` ${http.join(", ")} ${http.length === 1 ? "is" : "are"} reached at an address, which you don't take.` : ""} If the person asks for ${all.length === 1 ? "it" : "them"}, say so.)`;
  }

  /** What the timeline calls it: its command, or the name it has in the app for one you added, whose command may be the runner that starts it (npx). */
  private get called() {
    return (this.pid.startsWith("acp.") && this.known.label) || this.cmd[0];
  }

  /**
    Whether what Read only forbids is refused here, with no card anywhere. Hermes isn't one of these though its mode is set (HERMES_MODES):
    its asks go to the runtime, as those of an agent you added do, which refuses them in a session and brings them to you in a side chat.
  */
  private get holdsRead() {
    return this.opencode || (this.levels !== undefined && this.pid !== "hermes");
  }

  /** The agent's own mode for an access level, where it offers it: none for an agent whose modes Liner Code doesn't know. */
  private levelModes(access: Access) {
    const id = this.levels?.[access];
    return id && (this.modes.ids ?? []).includes(id) ? [id] : [];
  }

  /** Puts the agent in its mode for `access`; false when it didn't take it. */
  private async toLevel(access: Access, waitMs?: number) {
    for (const id of this.levelModes(access)) {
      // A later change of level has its own switch on the way.
      if (this.o.access !== access) return true;
      if (id === this.current) return true;
      return this.setMode(id, waitMs).then(() => true, (e) => unanswered(e, false));
    }
    return true;
  }

  /** The mode the session's level needs it in, where one does: its own for the level (AcpSpec.modes), else its plan-like one at Read only. */
  private neededMode() {
    const own = this.levelModes(this.o.access)[0];
    if (own || this.levels) return own;
    return this.o.access === "read" ? this.modes.read : undefined;
  }

  /**
    The agent said which mode it's in. One it went to by itself, away from the mode the level needs, isn't
    followed: the level decides. Read only above all, which its plan-like mode holds
    where Liner Code's answers can't (an agent you added). In a turn it's put back at once, or the rest of the turn would run
    unheld; once a turn, so an agent that keeps leaving isn't chased back and forth, and the next turn puts it back after that.
    Said with no turn open, the next turn puts it back (turn). An answer to a switch on its way may name the mode before it, so
    nothing is read from one then.
  */
  private modeSaid(id: string) {
    this.current = id;
    const need = this.neededMode();
    if (this.switching || !need) return;
    if (id !== need) {
      this.drifted = need;
      this.wanted = need;
      const sink = this.sink;
      if (!sink || this.putBack > 1) return;
      const bin = this.called;
      if (this.putBack === 1) {
        this.putBack = 2;
        sink.notice(`${bin} left its “${need}” mode by itself again in this turn, so Liner Code puts it back as your next message starts.`);
        return;
      }
      this.putBack = 1;
      const at = this.o.access;
      const putting: Promise<void> = this.setMode(need).then(
        // The level changed while it went back: the new level's switch found it out of plan and sent nothing, so it's put where that level wants it now.
        () => (this.o.access !== at ? this.toMode(this.o.access, at).catch(() => {}) : sink.notice(`${bin} left its “${need}” mode by itself, so Liner Code put it back at once, as ${ACCESS_NAMES[this.o.access]} needs.`)),
        () => void (this.o.access === at && sink.notice(`${bin} left its “${need}” mode by itself and didn't go back to it, so Liner Code tries again as your next message starts.`)),
      ).finally(() => {
        if (this.putting === putting) this.putting = undefined;
      });
      this.putting = putting;
      return;
    }
    // Back where the level wants it by itself: nothing to put back.
    if (this.drifted === id) this.drifted = undefined;
    if (this.wanted === id) this.wanted = undefined;
  }


  private send(m: Omit<Msg, "jsonrpc">) {
    this.child?.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  }
  /** `waitMs`: how long an answer is waited for (the handshake's, HANDSHAKE_MS), after which it fails as Unanswered; none for the rest. */
  /** `nullable`: an answer of null comes back as null, not as an empty answer. */
  private request(method: string, params: Json, waitMs?: number, nullable?: false): Promise<Json>;
  private request(method: string, params: Json, waitMs: number | undefined, nullable: true): Promise<Json | null>;
  private request(method: string, params: Json, waitMs?: number, nullable = false): Promise<Json | null> {
    const id = this.seq++;
    const child = this.child;
    // No process to ask (it ended while starting, or between turns): an answer would never come, and the
    // start or the turn waiting on it would hang for good (as codex-server.ts does).
    if (!child || !child.stdin.writable) return Promise.reject(new Error(this.said() || `${this.called} isn't running.`));
    return new Promise((resolve, reject) => {
      const timer = waitMs
        ? setTimeout(() => {
            if (!this.pending.delete(id)) return;
            const secs = Math.max(1, Math.round(waitMs / 1000));
            reject(new Unanswered(`${this.called} didn't answer ${method} in ${secs === 1 ? "a second" : `${secs} seconds`}, so Liner Code stopped it. Your next message starts it again.`));
          }, waitMs)
        : undefined;
      this.pending.set(id, { resolve: (v) => (clearTimeout(timer), resolve(v)), reject: (e) => (clearTimeout(timer), reject(e)), child, nullable });
      this.send({ id, method, params });
    });
  }

  /**
    Lets go of a conversation that may have begun with another agent, which it would keep: the next message begins another, with what was
    said so far where the runtime was told of this one (ResumeFailed).
  */
  private forget() {
    this.lost = this.toldSession ? this.o.resume : undefined;
    this.o.resume = undefined;
    this.session = undefined;
  }
  /** The runtime was told of this conversation, or gave it: it holds words that another has to hear. */
  private toldSession: boolean;

  /** A session the agent opened anew, which knows nothing yet. */
  private fresh(id: string) {
    this.session = id;
    // Started again after its process ended, it loads this session rather than the one it opened with.
    this.o.resume = this.keptId(id);
    this.spent = 0;
    this.counted = { input: 0, output: 0, reads: 0 };
    if (this.pid === "hermes") this.o.onHermesCounted?.({ ...this.counted });
    if (this.system) this.soulSent = true;
  }

  /** The conversation as Liner Code keeps it: a bot's chat on agy with the agent it began with (agy-chat.ts keptAs). */
  private keptId(id: string) {
    return this.o.chat && this.known.bots ? keptAs(id) : id;
  }

  /** The end of its stderr, fit to show. */
  private said() {
    return scrub(this.stderr.trim().split("\n").slice(-3).join("\n"), this.o.env);
  }

  private boot() {
    const [bin] = this.cmd;
    if (!this.known.gate) {
      const path = which(bin, this.o.env);
      if (!path) throw new Error(`${bin} isn't installed.`);
      this.booting = this.handshake(this.spawnAt(path), path);
      return;
    }
    // One whose program Liner Code checks (AcpSpec.min) runs only the file that passed, checked again when it changes: a build
    // too old for ACP, or an editor's launcher of the same name, never starts.
    const epoch = ++this.epoch;
    this.gating = true;
    const start = async (path: string) => {
      // Whether this very program keeps to the access level, looked at before the first session on it (agy-check.ts).
      if (this.ownHere() || (this.known.bots && this.o.botWork)) await this.known.own?.look?.(path, this.o);
      this.gating = false;
      if (epoch !== this.epoch) throw new Error(`${bin} was closed while it started.`);
      return this.handshake(this.spawnAt(path), path);
    };
    // A bot's folder is cleared at each start, so one start there waits for the other (agy-chat.ts inTurn).
    const laid = this.known.bots && (this.o.chat || this.o.botWork) ? agyDir(this.o) : undefined;
    this.booting = this.known.gate(this.o.env).then(
      (path) => (laid ? inTurn(laid, () => start(path)) : start(path)),
    ).catch((e) => {
      this.gating = false;
      throw e;
    });
  }

  /** Starts the agent's process at `path`, in a process group of its own. */
  private spawnAt(path: string) {
    const [bin, ...own] = this.cmd;
    // A bot's chat only talks (OpenOptions.chat): agy runs on folders of Liner Code's, which leave its own tools and all of the person's out.
    // A bot's work runs on one as well, so its limit holds whatever the person lets agy do in a terminal.
    this.laid = !this.known.bots ? undefined : this.o.chat ? layChat(this.o) : this.o.botWork ? layWork(this.o) : this.ownHere() ? layOwn(this.o) : undefined;
    const args = [...own, ...(this.laid?.args ?? []), ...(this.o.chat && this.known.chats ? ["--chat"] : []), ...(this.known.words?.() ?? [])];
    const cwd = this.laid?.cwd ?? this.o.cwd;
    // A name of its own for Liner Code's server in each process (AcpSpec.tagged): handed over in session/new, load or resume
    // (mcpServers), and told to the model at the process's first turn (turn).
    if (this.known.tagged && !this.named) this.server = newServerName();
    // A process group of its own, so stopping it stops what it started too: an npx or uvx launcher's agent, its
    // commands.
    // Marked: what it starts keeps the marker once it has left its tree or its group, in its environment and as a file it holds
    // open, handed over after its three pipes and closed here at once (exec.ts marking). For an agent whose work outlives its
    // turn, what is marked is ended with the turn (endWork); for every agent, with its close (close), so nothing outlives that:
    // OpenCode's `opencode serve` and its pty helper left its group, and lived on past a close as pid 1's.
    // Not on Windows (exec.ts marked). A marker of its own for each process, so what a close is still ending can't be taken for
    // the next process's; its file is in this engine's own folder, so an engine that starts after this one died ends what holds it.
    this.marks.push((this.mark = { value: randomBytes(9).toString("hex"), file: process.platform === "win32" ? undefined : markFile("run", randomBytes(9).toString("hex")) }));
    this.holding = this.ownNow();
    this.worded = false;
    // Git told what it must not start where it only looks (exec.ts, stillGit). All of it only in a session that reads for good (as claude.ts planless has it): one
    // of yours may be raised with the process running, and your commits there keep their hooks and their signing.
    const o = this.o;
    const looks = o.access === "read" && Boolean(o.botWork || o.chat || o.scan || o.ephemeral || o.sidekick || o.swarm);
    const env = { ...this.o.env, ...this.o.secrets, ...stillGit(this.o.env, !looks, this.o.cwd), ...(this.holding.held ? heldEnv(this.ownTool()) : this.opencode && this.o.access !== "full" ? OPENCODE_STILL : {}), ...(this.known.compacts && o.compactAt ? { [this.known.compacts]: String(o.compactAt) } : {}), [RUN_ENV]: this.mark.value };
    const held = this.agyHeld();
    this.noted = new Set(held && existsSync(agyNotes(held)) ? readdirSync(agyNotes(held)) : []);
    // Known for one of Liner Code's until its process is gone, so what a start right after finds of it isn't somebody else's.
    const { laid } = this;
    const ends = laid && (laid.own ? () => rmSync(laid.dir, { recursive: true, force: true }) : running(laid.dir, this.server));
    // Its session's marker too, for the Browser to know a dev server it starts as the session's (surfaces.ts).
    const thread = this.o.env[THREAD_ENV];
    const { stdio, done } = marking(["pipe", "pipe", "pipe"], [this.mark, ...(thread ? [threadMark(thread)] : [])]);
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(path, args, { cwd, env, stdio: stdio as ["pipe", "pipe", "pipe"], detached: true }) as ChildProcessWithoutNullStreams;
    } finally {
      done();
    }
    this.child = child;
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d: string) => (this.stderr = (this.o.hide ?? String)(this.stderr + d).slice(-4000)));
    // A process stopped after Stop's wait can still talk while the next one works: what it says is nobody's now.
    // A throw while handling a line is said in the log, not left as an unhandled rejection.
    jsonLines(child.stdout, (v) => void (this.child === child && this.onMessage(v as Msg).catch((e) => console.error(`${this.called} sent a line that couldn't be handled:`, e))));
    const fail = (err: Error) => {
      // A process stopped after Stop's wait can end once the next turn has started another: only what was
      // asked of this one fails.
      for (const [id, p] of this.pending)
        if (p.child === child) {
          this.pending.delete(id);
          p.reject(err);
        }
    };
    if (ends) child.on("close", ends);
    // It didn't start (a project folder that's gone): without a listener this throws, and "close" never comes.
    let unstarted = "";
    child.on("error", (e) => (unstarted ||= existsSync(this.o.cwd) ? e.message : `${this.o.cwd} isn't there any more.`));
    // An agent that stopped reading never answers what's written to it.
    child.stdin.on("error", (e) => fail(new Error(this.said() || `${bin} stopped reading: ${e.message}`)));
    // What it left behind (an MCP server, a command) goes with it, and lets go of the pipes "close" waits for.
    // Its group only: it has exited itself, so killTree's way for a group that's gone (its bare pid, SIGKILLed 2 s on) could
    // reach another process given that pid meanwhile. A group that's gone too left nothing behind.
    if (process.platform !== "win32")
      child.on("exit", () => {
        const group = child.pid;
        if (!group) return;
        try {
          process.kill(-group, "SIGTERM");
        } catch {
          return;
        }
        // One that ignores it would go on working beside whatever starts next (exec.ts killTree's 2 s).
        setTimeout(() => {
          try {
            process.kill(-group, "SIGKILL");
          } catch {
            // it went when it was asked
          }
        }, 2000).unref();
      });
    closesOnExit(child);
    child.on("close", (code, signal) => {
      // Nobody is left to hear what its calls come to.
      if (this.child === child) this.tools?.close();
      // How it ended goes with the turn it ends (Thread.problem): its exit code and the end of its stderr, its words as before.
      fail(new RunnerExited(this.said() || unstarted || (code !== null ? `${bin} exited with ${code}.` : `${bin} was ended by signal ${signal ?? "unknown"}.`), { exitCode: code, signal, stderr: scrub(this.stderr.trim().split("\n").slice(-12).join("\n"), this.o.env) }));
      if (this.child !== child && this.child) return;
      this.child = null;
      this.booting = null;
      // Ended by itself (a crash, a kill from outside): its work in the background went with it (its group, above), and nothing is
      // left to say how that ended. A turn it began by itself ends here, and its agents' rows say they stopped, as at a close;
      // left alone, a step it had open kept that turn running for good, and the rows working for hours.
      if (this.own?.state === "running") this.sink?.notice(`${bin} ended before this turn of its own did, so it ends here.`);
      this.dropOwn();
      for (const f of [...this.follows.values()]) f.end();
      this.follows.clear();
    });
    return child;
  }

  /**
    Liner Code's instructions for this session as Antigravity takes them (AcpSpec.systemPrompt): added to its system prompt
    when a session starts, loads or resumes, and sent again each time, since it keeps none of it from one process to the next.
    With the soul goes what the
    session's access level lets through, so the model doesn't try what will be refused.
  */
  private sessionMeta() {
    if (!this.system) return {};
    // Liner Code Cli takes a chat's words as its whole system prompt, at a resume too (liner-cli.ts).
    if (this.o.chat && this.known.chats) return { _meta: { [LINER_CLI]: { systemPrompt: this.o.soul ?? "" } } };
    // A bot's chat is told what it is and its tools by the names they have in this process: agy takes a new prompt with each resume
    // (seen from AGY_BOTS_FROM on, the first a chat runs on), so an edited job is what it goes by. Its tools go up front, as agy
    // otherwise keeps them behind a file the chat can't read (below).
    if (this.o.chat) return { _meta: { antigravity: { systemPrompt: { append: `${this.chatNames(this.o.soul)}\n\nYour tools' names start with mcp_${this.server}_ now. One named otherwise earlier in this conversation is gone.` }, eagerMcpServers: [this.server] } } };
    // Only what holds for the session's whole life: agy keeps the system prompt it started with across a resume, so the level
    // and the connections it has, which change, go in the conversation instead (turn), each time the model would be wrong.
    // No server name in it: agy keeps the system prompt a session first had across a resume, and the name is new in each process.
    const append = [this.known.endsWork ? standingNote(this.called, this.known.tagged ? "liner_<tag>" : this.server) : "", this.o.soul].filter(Boolean).join("\n\n");
    // From 1.5.26 agy offers a handed server's tools only through call_mcp_tool unless it is asked not to, and a call of one by the
    // name the model is told here (mcp_<server>_<tool>) is then answered "unknown tool" (seen on 1.6.4). An older one ignores this.
    return { _meta: { antigravity: { systemPrompt: { append }, ...(this.o.mcp ? { eagerMcpServers: [this.server] } : {}) } } };
  }

  /** A bot's words with its tools' names as this process has them: the runtime writes the server's as liner_<tag> (linerName). */
  private chatNames(words: string) {
    return words.replaceAll("liner_<tag>", this.server);
  }

  private handshake(child: ChildProcessWithoutNullStreams, path: string): Promise<void> {
    // A close while it starts moves this on: the start it ended mustn't start another process, which nothing would hold or end.
    const epoch = this.epoch;
    // A new process lists its own commands again.
    this.compactCommand = false;
    this.listedCommands = false;
    this.commandNames = undefined;
    const cwd = this.laid?.cwd ?? this.o.cwd;
    return (async () => {
      // Each step of the start has a time limit (HANDSHAKE_MS): an agent that is up and never answers would leave the turn on
      // Starting until Stop, and every message after it waiting behind it.
      const init = await this.request("initialize", {
        protocolVersion: 1,
        // Forms: an agent only asks what a client says it can show. OpenCode's question tool is dropped without it.
        // Writes: an agent told Liner Code writes files for it may send whole files
        // instead of its own edits with their diffs, so Antigravity isn't told so.
        // A command's output while it runs: codex-acp and claude-agent-acp send it only to a client that says this, in _meta
        // as here (TERMINAL_KEYS). Without it codex-acp keeps a command's output to itself until it ends.
        // A bot's chat reads and writes nothing for it, and asks through bot_ask.
        // Suggested next messages: an agent sends prompt_suggestions_update only to a client that says it shows them (promptSuggestion),
        // and each costs the person's plan a request, so only a session with a message box of yours waiting says so (suggestsHere).
        clientCapabilities: this.o.chat ? { fs: { readTextFile: false, writeTextFile: false }, terminal: false } : { fs: { readTextFile: true, writeTextFile: !this.known.noWrites }, terminal: false, elicitation: { form: {} }, ...(suggestsHere(this.o) ? { session: { promptSuggestions: {} } } : {}), _meta: { terminal_output: true } },
        clientInfo: { name: "liner-code", title: "Liner Code", version: VERSION },
      }, HANDSHAKE_MS);
      const caps = init.agentCapabilities as Json | undefined;
      // A process that starts, resumes or loads hears its level, and its tools' names, again at its first turn: nothing it was
      // told before may stand.
      this.told = undefined;
      this.toldName = undefined;
      this.canLoad = Boolean(caps?.loadSession);
      // Resume opens a session where it was without playing its history back.
      this.canResume = Boolean((caps?.sessionCapabilities as Json | undefined)?.resume);
      this.images = Boolean((caps?.promptCapabilities as Json | undefined)?.image);
      this.http = Boolean((caps?.mcpCapabilities as Json | undefined)?.http);
      // The version its gate passed, for one that takes connections at an address without saying so (AcpSpec.httpFrom).
      this.httpUnsaid = !this.http && Boolean(this.known.httpUnsaid?.());
      this.piped = saidByCli(caps).pipe === 1;
      this.steer = saidByCli(caps).steer === 1 ? (text, files) => this.steerCli(text, files) : undefined;
      this.showsChats = saidByCli(caps).agentChat === 1;
      const own = ((caps?._meta as Json | undefined)?.antigravity as Json | undefined)?.systemPrompt as Json | undefined;
      this.system = Boolean(this.known.systemPrompt && own?.append);
      if (this.o.chat && this.known.chats) {
        this.system = saidByCli(caps).chat === 1;
        if (!this.system) throw new Error(`${this.called} didn't start as a chat that only talks, so nothing was sent.`);
      }
      let s: Json | null = null;
      // A bot's chat goes on only with a conversation begun with this very agent, which it keeps for good (agy-chat.ts keptAs).
      const from = this.o.chat && this.known.bots && this.o.resume ? begunHere(this.o.resume) : this.o.resume;
      if (from && (this.canResume || this.canLoad)) {
        const params = { sessionId: from, cwd, mcpServers: this.mcpServers(), ...this.sessionMeta() };
        // One it refuses starts a new session below; one it never answers ends the start, as it would the new one's too.
        let ended = false;
        const unless = (e: unknown) => {
          if (e instanceof Unanswered) throw e;
          ended ||= e instanceof RunnerExited || !child.stdin.writable;
          return null;
        };
        // A load answered with nothing loaded nothing (Hermes's load_session for a session it hasn't: acp_adapter/server.py).
        s = await this.request(this.canResume ? "session/resume" : "session/load", params, HANDSHAKE_MS, true).catch(unless);
        // An agent that says it resumes and won't for this one may still load it.
        if (!s && this.canResume && this.canLoad && !ended) s = await this.request("session/load", params, HANDSHAKE_MS, true).catch(unless);
        // A load that ended the process (a session it can't read back crashes it) would end every start after it the same way:
        // it starts once more without loading, and the turn says the session was lost (ResumeFailed), so the runtime sends the
        // conversation so far. With nothing to resume, the start after can't come back here.
        if (!s && ended) {
          if (epoch !== this.epoch) throw new Error(`${this.called} was closed while it started.`);
          this.lost = this.o.resume;
          this.o.resume = undefined;
          // The ended process's close let go of the start under way: this is it now, for whatever waits on one.
          const again = this.handshake(this.spawnAt(path), path);
          this.booting = again;
          await again;
          return;
        }
        // Hermes answers a resume of a session it no longer has by opening a new one, named only in its _meta, and refuses
        // every prompt to the old id after (acp_adapter/server.py, resume_session): that one is lost, and the new one is the session.
        const named = s && (typeof s.sessionId === "string" ? s.sessionId : (((s._meta as Json | undefined)?.hermes as Json | undefined)?.sessionProvenance as Json | undefined)?.acpSessionId);
        if (s && typeof named === "string" && named && named !== from) {
          this.lost = this.o.resume;
          this.fresh(named);
        } else if (s) {
          this.session = from;
          this.spent = null;
          // Seed Hermes's cumulative session counter from load metadata or the thread's saved counter so the first resumed turn counts only its delta.
          const u = ((s.usage ?? (s._meta as Json | undefined)?.usage) as { inputTokens?: number; outputTokens?: number; cachedReadTokens?: number; totalTokens?: number; thoughtTokens?: number } | undefined);
          if (this.pid === "hermes" && u && (typeof u.inputTokens === "number" || typeof u.outputTokens === "number")) {
            const input = u.inputTokens ?? 0, output = u.outputTokens ?? 0, reads = u.cachedReadTokens ?? 0;
            const total = u.totalTokens ?? input + output;
            const excludes = reads > input || total >= input + output + (u.thoughtTokens ?? 0) + reads;
            this.counted = { input: excludes ? input : Math.max(0, input - reads), output, reads };
          } else this.counted = this.pid === "hermes" && this.o.hermesCounted ? { ...this.o.hermesCounted } : null;
          // A session it loads already holds its instructions, from the turn that first sent them (or its system prompt, sent again above).
          this.soulSent = true;
          // It couldn't a start ago (the process went), and can now.
          if (this.lost === this.o.resume) this.lost = undefined;
        }
      }
      if (!s) {
        // A session it can't load (or an agent that loads none) starts knowing nothing: the runtime is told,
        // not left to think it resumed.
        if (this.o.resume) this.lost = this.o.resume;
        s = await this.request("session/new", { cwd, mcpServers: this.mcpServers(), ...this.sessionMeta() }, HANDSHAKE_MS);
        this.fresh(String(s.sessionId));
      }
      // What it read as it opened that conversation is what Liner Code laid down, or it may have begun it with other tools.
      if (this.laid && !laidStill(this.laid)) throw new Unheld(CHANGED);
      // The models it names as bases ("gemini-3.8-flash"), for reading its list of models by them (agyModels).
      const option = ((s.configOptions as Json[] | undefined) ?? []).find((c) => c.category === "model" || c.id === "model");
      if (option) FAMILIES.set(this.pid, ((option.options as Json[] | undefined) ?? []).flatMap((c) => (Array.isArray(c.options) ? (c.options as Json[]) : [c])).map((c) => String(c.value)));
      const initialModel = typeof option?.currentValue === "string" ? option.currentValue : typeof (s.models as Json | undefined)?.currentModelId === "string" ? String((s.models as Json).currentModelId) : undefined;
      this.activeModel = initialModel || (this.o.model && this.o.model !== "default" ? this.o.model : undefined);
      // A loaded session gets the model and the mode too: a model you switched to reopens the session to
      // load it, on the model it had, so the model is set after start or load.
      // A model picked in Liner Code, through whichever way this agent takes one.
      const pick = acpModelRequest(s, this.session!, this.o.model);
      // No turn to say it in yet: the turn says it once the agent is up.
      this.ownThought = undefined;
      this.readThought(s, this.activeModel);
      if (pick) {
        const r = await this.request(pick.method, pick.params, HANDSHAKE_MS).catch((e) => unanswered(e) ?? void this.notes.push(this.known.noModel?.(this.o.model) ?? `${this.called} didn't switch to ${this.o.model}; it runs on its own default.`));
        // The model's own thinking levels, which a switch of model can change.
        if (r) {
          this.activeModel = this.o.model && this.o.model !== "default" ? this.o.model : this.activeModel;
          this.readThought(r, this.activeModel);
        }
      }
      await this.toEffort(this.o.effort, HANDSHAKE_MS);
      const held = this.heldNotice();
      if (held) this.notes.push(held);
      // Said where it changes something: what the person's own agy lets through or runs doesn't count here, or, on one that can't be held, does.
      if (this.laid?.own && setAside(this.o.env, this.o.cwd)) this.notes.push(`Here the access level alone says what ${this.called} may do: your own ${this.called} allow rules, hooks and plugins don't count, nor do the skills that came with a plugin. Your deny rules, other skills, instructions and MCP servers do.`);
      else if (this.known.own && !this.laid && this.o.access !== "full" && loosened(this.o.env, this.o.cwd))
        this.notes.push(`Your own ${this.called} settings let steps through without asking, and Liner Code can't hold them back here, so the access level may not hold. That needs Antigravity CLI ${AGY_OWN_FROM} or later, on a Mac.`);
      // Rules of theirs that hold agy back are never dropped in silence.
      const unread = this.laid?.own ? unreadRules(this.o.env) : [];
      if (unread.length) this.notes.push(`Liner Code can't read ${unread.join(", ")} in your .gemini folder, so no rule in there counts here, one that denies a step included.`);
      // Read only maps onto a plan-like mode where the agent offers one. The mode it works in otherwise is kept to
      // go back to, and a session loaded in the plan-like mode goes back to it.
      const { via, now, ids } = modesOf(s);
      const read = ids.find(readMode);
      this.modes = { read, via, work: typeof now === "string" && now !== read ? now : ids.find((m) => m !== read), ids };
      this.current = typeof now === "string" ? now : undefined;
      // An agent Liner Code knows the modes of goes into the level's own, whatever its settings start it in.
      if (this.levelModes(this.o.access).length) {
        if (!(await this.toLevel(this.o.access, HANDSHAKE_MS))) this.wanted = this.levelModes(this.o.access)[0];
      } else {
        const want = this.o.access === "read" ? read : read && now === read ? this.modes.work : undefined;
        this.wanted = want === now ? undefined : want;
        if (this.wanted) await this.setMode(this.wanted, HANDSHAKE_MS).catch((e) => unanswered(e));
      }
    })().catch((e) => {
      if (e instanceof Unheld) this.forget();
      // Failed with the process up (an agent signed out, say): the next turn starts again, rather than
      // standing on this failure for good.
      if (this.child === child) this.close();
      throw e;
    });
  }

  /** Whether this is a session of the person's own that runs on settings of Liner Code's (agy-chat.ts layOwn). */
  private ownHere() {
    return !this.o.chat && !this.o.botWork && Boolean(this.known.own?.can());
  }

  /** The folders agy runs on where every step of its own is asked for (agy-chat.ts ASKED): a session of the person's own, or a bot's work. */
  private agyHeld() {
    return this.laid && !this.laid.chat ? this.laid : undefined;
  }

  /**
    A bot's chat goes no further until agy has said what it runs with, and that is the chat Liner Code laid down (agy-chat.ts): an
    agent file it can't find is no error to it, and it would answer with every tool it has. Asked before each message, so at each start too (go).
  */
  private async laidHeld() {
    if (this.o.chat && this.known.chats) {
      if (!this.o.mcp) throw new Error("The bot's own tools aren't here, so nothing was sent.");
      const no = notOnlyBots(await this.request(ASK_TOOLS, { sessionId: this.session }, HANDSHAKE_MS), this.server, CHAT_TOOLS);
      if (no) throw new Error(no);
      return;
    }
    const laid = this.laid;
    if (laid && !laid.chat && !laidStill(laid)) throw new Error("What holds this session to its access level was changed, so nothing was sent. Send your message again.");
    // Without Liner Code's server there is nothing to know agy's folder by, and nothing a bot could do.
    if (!laid || (!laid.chat && !laid.own && !this.o.mcp)) return;
    if (laid.chat && !this.o.mcp) throw new Error("The bot's own tools aren't here, so nothing was sent.");
    if (laid.chat && !this.system) throw new Error("Antigravity CLI doesn't take the bot's instructions, so nothing was sent.");
    for (const until = Date.now() + (laid.own ? AGY_OWN_CHECK : AGY_BOT_CHECK).ms; ; await new Promise((r) => setTimeout(r, 25))) {
      const no = notHeld(laid, this.server, this.commandNames);
      if (!no) return;
      if (no !== "wait") throw no.begun ? new Unheld(no.why) : new Error(no.why);
      if (!this.child) throw new Error(this.said() || `${this.called} isn't running.`);
      if (Date.now() >= until && laid.own) throw new Error("Antigravity CLI didn't take the settings that hold it to the access level, so nothing was sent. Send your message again.");
      if (Date.now() >= until) throw new Error("The bot's own tools didn't start in Antigravity CLI, so nothing was sent. Send your message again.");
    }
  }

  /** Switches the agent's own mode, its way; what fails stays wanted, for the next prompt to try. */
  private async setMode(id: string, waitMs?: number) {
    const { via } = this.modes;
    this.lastMode = id;
    this.switching++;
    try {
      await this.request(via ? "session/set_config_option" : "session/set_mode", via ? { sessionId: this.session, configId: via, value: id } : { sessionId: this.session, modeId: id }, waitMs);
      this.current = id;
      // Back in the mode it had left: nothing left to say of that (the turn that put it back has said it already).
      if (this.drifted === id) this.drifted = undefined;
      // Any mode still wanted is one it has moved on from: a failed switch to read mode mustn't come back in Edits.
      if (this.lastMode === id) this.wanted = undefined;
    } catch (e) {
      // Wanted only once it's failed: one still on its way needn't be sent again, or waited for.
      if (this.lastMode === id) this.wanted = id;
      throw e;
    } finally {
      this.switching--;
    }
  }

  /** Liner Code's own tools and your connections, as ACP takes MCP servers. */
  private mcpServers() {
    return acpMcp({ ...this.o, mcpName: this.server }, this.handed(), this.takesHttp(), this.piped);
  }

  /** The thinking option a session's answer lists (category thought_level), as it is now. */
  private readThought(r: Json | null | undefined, modelId = this.activeModel) {
    const modelOpt = ((r?.configOptions as Json[] | undefined) ?? []).find((c) => c.category === "model" || c.id === "model");
    if (typeof modelOpt?.currentValue === "string" && modelOpt.currentValue) {
      this.activeModel = modelOpt.currentValue;
      modelId = modelOpt.currentValue;
    }
    const option = ((r?.configOptions as Json[] | undefined) ?? []).find((c) => c.category === "thought_level" && (c.type === undefined || c.type === "select"));
    if (!option) return;
    const values = ((option.options as Json[] | undefined) ?? []).flatMap((c) => (Array.isArray(c.options) ? (c.options as Json[]) : [c])).map((c) => String(c.value));
    this.thought = { id: String(option.id), values, now: typeof option.currentValue === "string" ? option.currentValue : undefined };
    const levels = thoughtLevels(r?.configOptions);
    if (levels.length && modelId) for (const fn of EFFORT_LISTENERS) fn(this.pid as ProviderId, modelId, levels);
  }

  /** The level it thinks at when it has none like the session's effort (the thread's effortNow), as far as it said; else undefined. */
  private effortGap() {
    const t = this.thought;
    const effort = this.o.effort;
    return t && effort && !t.values.includes(effort) && t.now && t.now !== effort ? t.now : undefined;
  }

  /**
    Puts its thinking at the session's effort, where it has that level: Liner Code's effort picker is its thinking level. With no
    effort (the picker's Default) it goes back to the level it stood at by itself before Liner Code first set one: ACP has no way to
    unset an option, and left alone it stayed at the last level picked. False where it can't be put back in place (it never said
    which level that was, has it no more, or didn't take it), so only a session opened again is at its own.
  */
  private async toEffort(effort: string | undefined, waitMs?: number): Promise<boolean> {
    const t = this.thought;
    if (!t || !this.session) return true;
    if (!effort) {
      const own = this.ownThought;
      if (!own) return true;
      if (own.level === undefined || !t.values.includes(own.level)) return false;
      if (t.now !== own.level && !(await this.setThought(t, own.level, waitMs))) return false;
      this.ownThought = undefined;
      return true;
    }
    if (t.now === effort) return true;
    if (!t.values.includes(effort)) {
      this.notes.push(`${this.called} has no “${effort}” thinking level for this model, so it thinks at its own (${t.now ?? "its default"}).`);
      return true;
    }
    const was = t.now;
    if (await this.setThought(t, effort, waitMs)) this.ownThought ??= { level: was };
    else this.notes.push(`${this.called} didn't switch its thinking to ${effort}.`);
    return true;
  }
  /** Switches its thinking option to a level, and whether it took it. */
  private async setThought(t: { id: string; now?: string }, level: string, waitMs?: number) {
    const r = await this.request("session/set_config_option", { sessionId: this.session, configId: t.id, value: level }, waitMs).catch((e) => unanswered(e, null));
    if (!r) return false;
    t.now = level;
    this.readThought(r);
    return true;
  }

  /**
    ACP gives a session its MCP servers as it starts or loads (session/new, session/load) and has no
    way to add one after: a session under way gets new connections by being reopened for its next
    turn, loading where it was. One not started yet just takes them.
  */
  async connect(connections: Connection[]) {
    if (this.child) return false;
    this.o.connections = connections;
    return true;
  }

  private async onMessage(m: Msg) {
    this.heard = Date.now();
    // A reply to something we asked.
    if (m.id !== undefined && !m.method) {
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.error) {
        const said = errorWords(m.error);
        p.reject(new Error(m.error.code === AUTH_REQUIRED && this.login ? `${said} Sign in with \`${this.login}\`, then try again.` : said));
      } else p.resolve(m.result === null && p.nullable ? null : ((m.result ?? {}) as Json));
      return;
    }
    const params = m.params ?? {};
    if (m.method === "session/update") {
      // History session/load replays, which some agents (Grok Build) send after its answer: it's on the timeline already.
      if ((params._meta as Json | undefined)?.isReplay === true) return;
      const u = params.update as Json;
      // Its commands as a session it opened for you lists them: what the composer offers for a tool asked no session of its own.
      // Its options as they are now (OpenCode 2 sends them after a switch of model): the new model's own thinking levels.
      if (u?.sessionUpdate === "config_option_update" && Array.isArray(u.configOptions)) {
        this.readThought(u);
        // Its mode as an option (ACP's newer way): the one that sets its modes, as it is now.
        const { via, now } = modesOf(u);
        if (via && via === this.modes.via && typeof now === "string") this.modeSaid(now);
      }
      // The mode it's in now, which it may have changed by itself (leaving plan mode once its plan is done).
      if (u?.sessionUpdate === "current_mode_update" && typeof u.currentModeId === "string" && u.currentModeId.trim()) this.modeSaid(u.currentModeId.trim());
      // A suggested next message is the session's, not a step of the turn: to the open turn if there is one, else out of turn.
      if (u?.sessionUpdate === "prompt_suggestions_update") {
        const text = promptSuggestion(u);
        if (text === undefined) return;
        if (this.sink) this.sink.suggest?.(text);
        else this.o.onSuggest?.(text);
        return;
      }
      if (u?.sessionUpdate === "available_commands_update" && Array.isArray(u.availableCommands)) {
        const cmds = (u.availableCommands as { name: string; description?: string; input?: { hint?: string } }[]).map((c) => ({ name: c.name, description: c.description ?? "", hint: c.input?.hint, source: "tool" as const }));
        this.compactCommand = cmds.some(isCompact);
        this.commandNames = cmds.map((c) => c.name);
        this.listedCommands = true;
        for (const fn of [...this.onListed]) fn();
        // A bot's chat has next to none of them, which says nothing of what the tool offers elsewhere.
        if (!this.o.chat) heard(this.pid, this.o.cwd, cmds);
        if (!this.o.chat) for (const fn of COMMAND_LISTENERS) fn(this.pid as ProviderId, this.o.cwd, cmds);
      }
      return this.onUpdate(u);
    }
    // A message for Liner Code's own tools (piped). A conversation it opens afresh says hello first, and what the one before still waited for is let go.
    if (m.method === PIPE && this.piped && this.o.mcp) {
      const message = params.message as Parameters<NonNullable<typeof this.tools>["hear"]>[0];
      if (message?.method === "initialize") {
        this.tools?.close();
        this.tools = linerServer(this.o.mcp.env, (said) => this.send({ method: PIPE, params: { message: said } }));
      }
      this.tools?.hear(message);
      return;
    }
    // A request of its own it takes back: its card goes, as an answer would reach nobody.
    if (m.method === "$/cancel_request") {
      const asked = this.open.get(params.requestId as number | string);
      if (asked) (asked.back = true), asked.gone.abort();
      return;
    }
    if (m.id === undefined) return;
    // The agent asks us something.
    try {
      const asked: OpenAsk = { gone: new AbortController() };
      const result = await this.answer(m.method ?? "", params, m.id, asked);
      this.send(asked.back ? { id: m.id, error: { code: CANCELLED, message: "Request cancelled" } } : { id: m.id, result });
    } catch (e) {
      this.send({ id: m.id, error: { code: e instanceof Unknown ? -32601 : -32603, message: e instanceof Error ? e.message : String(e) } });
    }
  }

  /** Whether a path is really in the project, once its links are followed. */
  private inProject(path: unknown) {
    return inFolder(this.o.cwd, path);
  }

  /**
    Whether Auto writes a path by itself as in the project: in a temporary folder (tempPlace), but never in the person's own
    checkout when this session works in a worktree of it and the checkout lives in one (runtime.ts, scratch).
  */
  private scratch(path: string) {
    if (this.checkout === undefined) this.checkout = checkoutOf(this.o.cwd) ?? null;
    return tempPlace(path, this.o.cwd, true) && !(this.checkout && inFolder(this.checkout, resolve(this.o.cwd, path)));
  }

  /** Requests from the agent: permission, and file access inside the project. */
  private async answer(method: string, p: Json, id: number | string, asked: OpenAsk): Promise<Json> {
    // A bot's chat reads and writes no file for its agent and fills in no form: only leave for one of the bot's tools is an answer (ask).
    if (this.o.chat && method !== "session/request_permission") throw new Unknown(`A bot's chat doesn't handle ${method}.`);
    // What it was handed (your attachments, a long output it saved) it may read too, at every level, as the permission path
    // lets it (handed, below): once links are followed, so a link in there can't lead out. Writes stay in the project.
    // At Auto it may also read a temporary folder and any place outside that holds no secret, and write in a temporary folder,
    // as its asks may (tempPlace, readableOutside); as the real path, so what's read or written is what was judged.
    const auto = (path: unknown, writes: boolean) => {
      const raw = String(path ?? "");
      if (this.o.access !== "auto" || !raw || raw.includes("\0") || !(writes ? this.scratch(raw) : tempPlace(raw, this.o.cwd, false) || readableOutside(raw, this.o.cwd))) return undefined;
      return realpathOrSelf(resolve(this.o.cwd, raw));
    };
    // A file outside the project that you let this turn read or edit, when it asked: that very one, by where it really was then, or
    // your yes would never reach the call that needs it. A link put there since leads elsewhere, and isn't it.
    const yours = (path: unknown, files: Set<string>) => {
      const raw = String(path ?? "");
      const real = raw && !raw.includes("\0") ? realpathOrSelf(resolve(this.o.cwd, raw)) : "";
      return among(files, real) ? real : undefined;
    };
    const inside = (path: unknown) => auto(path, true) ?? yours(path, this.granted) ?? resolveContainedPath(this.o.cwd, path);
    const readable = (path: unknown) => auto(path, false) ?? yours(path, this.opened) ?? resolveContainedPath(this.o.cwd, path, this.o.dirs ?? []);
    if (method === "fs/read_text_file") {
      const at = readable(p.path);
      // A .env file asks below Full, as the same read asked for does (ask): it was handed over unasked at every level, Read only included.
      if (this.o.access !== "full" && (secretFile(at) || secretFile(String(p.path))) && !among(this.opened, at) && !(this.o.dirs ?? []).some((d) => inFolder(d, at))) {
        if (this.holdsRead && this.o.access === "read") throw new Error("This session is Read only, and a .env file often holds keys, so Liner Code didn't read it. Go on without it, or ask the person for what you need from it.");
        const { sink, signal } = this;
        if (!sink || !signal) throw new Error("Nothing can allow this read now.");
        // Read again while its card stands (two reads at once): your answer is both's.
        const asking = this.reading.get(at) ?? sink.approve({ tool: "read", title: `Read ${this.rel(at)}`, risk: "low", fields: [{ label: "File", value: this.rel(at) }, { label: "Where", value: this.o.cwd }], unjudged: true }, signal).then((a) => a.allow, () => false);
        this.reading.set(at, asking);
        const allowed = await asking;
        if (this.reading.get(at) === asking) this.reading.delete(at);
        if (!allowed) throw new Error("You weren't allowed to read this file. Go on without it, or ask the person for what you need from it.");
        // The yes was for the place the card named, and only if that is where the path still leads.
        if (!still(at)) throw new Error(MOVED);
        this.opened.add(at);
      }
      const text = await readText(at);
      // Lines count from 1: a line 0 or below is the first, not the last.
      const line = typeof p.line === "number" ? Math.max(0, Math.floor(p.line) - 1) : 0;
      const limit = typeof p.limit === "number" ? p.limit : undefined;
      return { content: line || limit ? text.split("\n").slice(line, limit ? line + limit : undefined).join("\n") : text };
    }
    if (method === "fs/write_text_file") {
      if (this.o.access === "read") throw new Error("This session is Read only, so Liner Code wrote nothing. Say what you would change instead.");
      // Nor for a turn that was stopped, at any level: the agent may work on for a while before it hears of it, and after its turn.
      if (this.halted) throw new Error("This turn was stopped, so Liner Code writes nothing for it.");
      // A turn the agent began by itself that you stopped writes nothing through Liner Code (ask, its no to what that turn asks).
      if (!this.sink && this.own?.state === "dropping") throw new Error("You stopped this turn, so Liner Code writes nothing for it.");
      const abs = inside(p.path);
      // Ask first holds here too, for an agent that writes without asking; one that asked for this file has its answer. A write
      // into git's own folder asks below Full, high and with no rule, as the same edit asked for does (gitInside).
      const git = this.o.access !== "full" && gitInside(this.o.cwd, abs);
      if (this.agyHeld() && this.o.access !== "full" && startsPrograms(this.o.cwd, abs)) throw new Error("That folder starts programs. Write it with your own tool, which asks.");
      if ((this.o.access === "ask" || git) && !among(this.granted, abs)) {
        const sink = this.sink;
        const signal = this.signal;
        if (!sink || !signal) throw new Error("Nothing can allow this write now.");
        const fields = [{ label: "File", value: this.rel(abs) }, { label: "Where", value: this.o.cwd }];
        const why = git ? { description: "This writes into git's own folder, whose hooks and settings run code.", why: [{ kind: "changes" as const, text: "it writes into git's own folder, whose hooks and settings run code" }] } : {};
        const a = await sink.approve({ tool: "edit", title: `Write ${this.rel(abs)}`, risk: git ? "high" : "low", fields, rule: git ? undefined : "Edit", ...why }, signal).catch(() => ({ allow: false }));
        if (!a.allow) throw new Error("You didn't allow this write.");
      }
      await writeText(abs, String(p.content ?? ""));
      return {};
    }
    if (method === "session/request_permission" || method === "elicitation/create") {
      this.asking++;
      this.open.set(id, asked);
      try {
        return await this.ask(method, p, asked);
      } finally {
        this.open.delete(id);
        this.asking--;
        this.heard = Date.now();
      }
    }
    throw new Unknown(`Liner Code doesn't handle ${method} yet.`);
  }

  /** Holds a command that was allowed until it may run beside the others' builds (OpenOptions.turnFor). False when it was stopped meanwhile. */
  private async itsTurn(command: string, call: ToolCall, signal: AbortSignal): Promise<boolean> {
    if (!this.o.turnFor) return true;
    const over = await this.o.turnFor(command, signal);
    if (signal.aborted) return over(), false;
    // A command of an agent that a worker started itself has no row to say when it ended: its place is given back once it has had time to grow.
    if (this.calls.has(call.toolCallId)) this.building.set(call.toolCallId, over);
    else setTimeout(over, SWARM_SETTLE_MS).unref();
    return true;
  }

  /** The agent's own asks: a permission, or a form to fill in. */
  private async ask(method: string, p: Json, req: OpenAsk): Promise<Json> {
    // A turn the agent began by itself and that doesn't show yet (own): what it asks for waits till it does, or till it's let go. A
    // cancel here is no answer to Hermes (gateway_server.py, _answer_permission): its step stood waiting for minutes, with no card.
    while (!this.sink && this.own?.state === "pending") await new Promise<void>((r) => (this.own!.waits ??= []).push(r));
    if (method === "session/request_permission") {
      // Stopped, or ended by Liner Code: ACP has every ask of that turn answered "cancelled", and one that would go by itself (an edit at
      // Edits, anything at Full) ran after your Stop. A turn it began by itself has its own answers (below).
      if (this.halted && !this.own) return { outcome: { outcome: "cancelled" } };
      req.call = (p.toolCall as ToolCall | undefined)?.toolCallId;
      this.askedFor.add(String((p.toolCall as ToolCall)?.toolCallId));
      const agy = this.agyHeld();
      this.o.onAsk?.({ name: nameOf({ ...this.calls.get(String((p.toolCall as ToolCall)?.toolCallId)), ...(p.toolCall as ToolCall) }) });
      const known = this.calls.get(String((p.toolCall as ToolCall)?.toolCallId));
      const call = { ...known, ...(p.toolCall as ToolCall) };
      // What the call named in any update counts, beside what the ask names, where its row keeps only the last update's places:
      // OpenCode's ask to read names no file (its own update did), and a later update can't take back a place an earlier one named.
      const seen = this.touched.get(String(call.toolCallId));
      const asked = p.toolCall as ToolCall | undefined;
      const places = [...new Set([...(Array.isArray(asked?.locations) ? asked.locations.map((l) => l?.path) : []), ...(seen?.places ?? [])].filter((x): x is string => typeof x === "string"))];
      call.locations = places.map((path) => ({ path }));
      if (req.call !== undefined && !known) this.asCalled.set(req.call, call);
      const offers = offersOf(p.options);
      /** The answer, by the option that says it. A yes that lasts is only given where `lasting` says it may be; with no option for an answer, "cancelled" is all ACP has. */
      const say = (allow: boolean, lasting = false, words = "This step was answered with a no, so it didn't run."): Json => {
        this.saidNo ||= !allow;
        if (req.call !== undefined) allow ? this.noes.delete(req.call) : this.noes.set(req.call, words);
        const optionId = allow ? (offers.once ?? (lasting ? offers.lasting : undefined)) : offers.no;
        return { outcome: optionId !== undefined ? { outcome: "selected", optionId } : { outcome: "cancelled" } };
      };
      // A command meant to run on after its turn (a daemon) is refused at every level, Full too: nobody would see it run. agy 1.5.6
      // asks for one (seen); it asks nothing for schedule or swarm, which endWork ends with the turn, and the model is told so up front.
      const raw0 = (call.rawInput ?? {}) as Json;
      if (this.known.endsWork && raw0.IsDaemon === true) {
        const what = `run ${commandOf(call) || "a command"} on its own, past the turn`;
        this.sink?.notice(`Liner Code didn't let ${this.called} ${what}: work that goes on after a turn would run where nobody sees it.`);
        this.refusedLast = `Last turn Liner Code refused your request to ${what}: nothing may run on after your turn. Run what you need in the turn itself, and wait for it.`;
        this.kept.add(String(call.toolCallId));
        return say(false, false, "Refused: nothing may run on after a turn.");
      }
      // A tool of an MCP server of the person's, by its own name: agy asks for one as a command titled "MCP Tool <tool>", and a rule made
      // of those words would have let every tool of every server through.
      const served = this.known.tagged ? this.served(call) : undefined;
      const command = served ? "" : commandOf(call);
      if (command) this.askedOf.commands.add(command.trim());
      const kind = served ? "other" : (KIND[call.kind ?? ""] ?? "other");
      // OpenCode's ask to go outside (external_directory) comes ahead of a step's own, under the step's id and as
      // kind "other": it's the step's kind that says what it's going out there to do.
      const raw = (call.rawInput ?? {}) as Json;
      const reaching = kind === "other" && (raw.parentDir !== undefined || raw.directories !== undefined);
      const step = reaching ? (KIND[known?.kind ?? ""] ?? "other") : kind;
      // An edit goes by itself only when every file it names is in the project.
      // What's handed to it to read (your attachments, a long output it saved) is as good as in the project, but only to read.
      // OpenCode 2 names a command's working folder as its place: in the project that says nothing (it isn't a file the command
      // names), outside it, it's where the command runs, and stays. Another agent may name it in its input only (Antigravity's
      // run_command takes a Cwd the model chooses), and it's a place of the step all the same.
      const input = { ...((known?.rawInput ?? {}) as Json), ...raw };
      const workdir = step === "exec" ? (input.workdir ?? input.cwd ?? input.Cwd) : undefined;
      // Whether it only reads is judged from there: `git diff` in a bare repository a clone brought starts what its settings name.
      // Read only lets nothing read from a folder outside the project, nor from one that can't be told.
      const folder = step === "exec" ? runsFrom(this.o.cwd, workdir, homedir()) : undefined;
      const inside = folder !== undefined && (this.inProject(folder) || (this.o.dirs ?? []).some((d) => inFolder(d, folder)));
      const reader = folder !== undefined && onlyReads(command, folder) && (this.o.access !== "read" || inside);
      // One that would only read in the project and not known to where it runs: yours each time, or Auto would take it for a read.
      const misplaced = step === "exec" && !reader && onlyReads(command, this.o.cwd);
      const ran = step === "exec" && (this.opencode || typeof workdir === "string") ? resolve(this.o.cwd, String(workdir ?? ".")) : undefined;
      // An edit's files are every one it names, its places, its diffs and its input's path, in this ask and in every update of
      // its call (or places in the project and a diff outside it would go by themselves). One that names a file in a
      // way Liner Code can't check (changedPaths) isn't scoped, whatever else it names; its places still say where it reaches.
      const editing = kind === "edit" || step === "edit";
      const changes = editing ? morePaths(seen?.changes, changedPaths({ locations: asked?.locations, content: asked?.content, rawInput: asked?.rawInput })) : undefined;
      const files = (changes ?? (ran && !this.opencode ? [...places, ran] : places)).map((path) => ({ path })).filter((l) => !(ran && resolve(this.o.cwd, l.path) === ran && this.inProject(l.path)));
      const handed = (path: string) => step !== "edit" && (step !== "exec" || reader) && (this.o.dirs ?? []).some((d) => inFolder(d, resolve(this.o.cwd, path)));
      // At Auto, a temporary folder is as good as the project, and a read or a search may go to any place outside it that holds
      // no secret (tempPlace, readableOutside), and a command that only lists names any folder there (listsNames). Writing
      // anywhere else outside, and every secret, still asks.
      const auto = this.o.access === "auto";
      const readish = !editing && (step === "read" || step === "search" || reader);
      const names = reader && listsNames(command);
      // The folder a command that only reads runs in is where it reads from, not what it reads: what it names there is judged
      // from there below (runWords), so `cat plain.txt` from ~/Documents goes at Auto as `cat ~/Documents/plain.txt` from the
      // project does, and a key there still asks. As a place it's only listed, unless the command reads its folder whole with
      // none named (readsNamed: a recursive grep, rg, find, git): then it's read, and a folder under home asks (readableOutside).
      const runsIn = (path: string) => ran !== undefined && reader && resolve(this.o.cwd, path) === ran;
      const byName = reader && readsNamed(command);
      const autoPlace = (path: string) => auto && (step !== "read" && step !== "search" && !reader ? this.scratch(path) : tempPlace(path, this.o.cwd, false) || (readish && readableOutside(path, this.o.cwd, process.platform, FILES, homedir(), names || (byName && runsIn(path)))));
      // A place to read that Liner Code can't check (`~/.ssh/id_rsa`, a URL) is one the agent may read where the same words joined
      // to the project are not: outside, as an edit's is (changedPaths).
      const odd = !editing && (step === "read" || step === "search") ? places.find((x) => checkable(x) === undefined) : undefined;
      const stray = odd !== undefined ? { path: odd } : files.find((l) => !this.inProject(l.path) && !handed(l.path) && !autoPlace(l.path));
      // An edit into git's own folder (or onto a HEAD) isn't scoped, in the project as it is: it asks below Full (gitInside).
      const gitDir = editing && files.some((l) => gitInside(this.o.cwd, l.path));
      // Nor is one into a folder agy starts programs from by itself (agy-places.ts): a hook written there runs at once, with nobody
      // asked. A command that does more than read and names one asks too, and a server's tool that is given one.
      const home = this.o.env.HOME || homedir();
      const starting = agy && (editing ? files.some((l) => startsPrograms(this.o.cwd, l.path, home)) : served ? inputStartsPrograms(call.rawInput, this.o.cwd, home) : step === "exec" && !reader && commandStartsPrograms(command, this.o.cwd, runWords(this.o.cwd, workdir, commandWords(command), homedir()).words.map((w) => w.at), home));
      /** Where a path the step names really is now. */
      const real = (path: string) => realpathOrSelf(resolve(this.o.cwd, path));
      if (editing) for (const l of files) this.askedOf.files.add(real(l.path));
      const scoped = files.length > 0 && !stray && !gitDir && !starting && changes !== null;
      // A command that only reads names its own files, and OpenCode asks to go outside for few of them: not for a
      // relative path, nor a link. Each word is judged from where it's read, the command's working folder and each cd on the
      // way (runWords, as the OpenCode server driver judges them): from the project alone, a key named from ~/Documents named
      // nothing and went unasked. An ask you've allowed for this step has said so already, but only for the folders it named.
      const words = reader ? commandWords(command) : [];
      const from = runWords(this.o.cwd, workdir, words, homedir());
      const allowed = this.reached.get(String(call.toolCallId)) ?? [];
      const beyond = reaching ? undefined : outsideWord(from, this.o.cwd, this.o.dirs, auto, (at) => allowed.some((d) => still(d) && inFolder(d, at)), reader && followsLinks(command), names);
      // Where it runs says less than the word that leaves from there (`cat ../.ssh/id_rsa` from ~/Documents is the key): the card names that.
      const away = (stray && beyond !== undefined && runsIn(stray.path) ? beyond : stray?.path) ?? beyond;
      const secret = [...files.map((l) => l.path), ...words].some((path) => secretFile(path) && !handed(path));
      // Reading goes by itself at every level, and so does a command that only
      // reads, as in Claude Code. What reaches past the project, as a link can, doesn't, nor do the .env files OpenCode
      // would have asked about itself.
      // agy asks about every read here (agy-chat.ts ASKED), where it asked about few: what it read by itself still goes, by its real place.
      const itself = agy !== undefined && step === "read" && files.length > 0 && odd === undefined && files.every((l) => (this.inProject(l.path) && !asksToRead(l.path)) || this.agyNote(l.path) || agyReads(agy, this.o, resolve(this.o.cwd, l.path)));
      const reads = itself || ((step === "read" ? scoped : (step === "search" || reader) && !away) && !secret);
      // Edits go ahead from Edits on its own up; Auto and Reviewer decides hand the rest to Liner Code.
      // Liner Code's own tools only reach this session's surfaces and go without a card, as in Claude Code. Neither agent should ask
      // for one (OpenCode's rules allow them; Hermes asks only about commands and edits), and a title is the agent's to write, from
      // what the model wrote at times (OpenCode titles its ask to go outside with the model's description): so the name alone isn't
      // enough. The ask has to be an MCP call in every other way too: no command or edit as either agent marks one (its kind, a
      // command, a file it names, a diff, Hermes's perm-check ids for commands), and nothing in its input that tool of ours doesn't
      // take. In doubt, the card.
      const mine = this.o.mcp ? this.ours(call) : undefined;
      const takes = mine ? (TOOLS.find((t) => t.name === mine.name)?.inputSchema.properties ?? {}) : {};
      const fits = (input: unknown) => input === undefined || (typeof input === "object" && input !== null && !Array.isArray(input) && Object.keys(input).every((k) => Object.hasOwn(takes, k)));
      const wrapped = /^tool_call\b/.test(call.title ?? "");
      // Antigravity's wrapper carries its server, its tool and that tool's input, and nothing more. agy 1.5.6 asks for it as
      // kind execute, titled "MCP Tool <tool>": that title is its command as commandOf reads it, and no command of its own.
      const via = isMcpWrap(nameOf(call));
      const asWrap = via && Boolean(mine) && (!command || command === call.title) && /^MCP Tool [\w-]+$|^call_mcp_tool/.test(call.title ?? "call_mcp_tool");
      const liner =
        Boolean(mine) &&
        [(p.toolCall as ToolCall | undefined)?.kind, known?.kind].every((k) => k === undefined || k === "other" || (asWrap && k === "execute")) &&
        (!command || asWrap) &&
        !reaching &&
        !files.length &&
        !(call.content ?? []).some((c) => c.type === "diff") &&
        !String(call.toolCallId ?? "").startsWith("perm-check-") &&
        fits(mine?.input) &&
        (!wrapped || Object.keys((call.rawInput ?? {}) as Json).every((k) => k === "calls")) &&
        (!via || Object.keys((call.rawInput ?? {}) as Json).every((k) => MCP_WRAP_KEYS.includes(k)));
      // A bot's chat has the bot's tools and no others: an ask for anything else, a read too, means the tool has one it wasn't to have.
      // One of them goes whatever its arguments are, which its server answers for: agy says by name which tool it is about to call.
      const bots = mine !== undefined && CHAT_TOOLS.includes(mine.name) && !command && !files.length;
      if (this.o.chat) {
        if (!bots) this.stray(call);
        return say(bots);
      }
      // Read only holds whatever the agent's mode: Antigravity's plan mode still asks to edit and to run commands, and a card
      // there would let a session that only reads change things. OpenCode too: its ask to go outside the project, and a tool of
      // its own that changes things (a worktree's removal), came as cards at Read only, and a yes ran them. What only reads,
      // and Liner Code's own tools (whose writers refuse in a session that only reads), go on; the rest is a no, said once a turn.
      // Its own notes on this conversation it writes at every level, and asks for only since every edit is asked for here (agyNote).
      if (editing && changes && files.length && files.every((l) => this.agyNote(l.path))) return say(true);
      // What agy refuses by itself until it is told to ask about everything (agy-chat.ts keptBack): its settings, where a yes to steps would
      // hold in the person's terminal, and its notes on their other conversations. No level lets it, Full too, as none did.
      const kept = agy && (editing || step === "read") ? files.find((l) => agySettings(agy, resolve(this.o.cwd, l.path)) || (inAny([agyNotes(agy)], resolve(this.o.cwd, l.path)) && !this.agyNote(l.path))) : undefined;
      if (kept) {
        const what = `${editing ? "change" : "read"} ${this.titled(kept.path)}`;
        this.sink?.notice(`Liner Code didn't let ${this.called} ${what}: that is ${this.called}'s own, and no access level reaches it.`);
        this.refusedLast = `Last turn Liner Code refused your request to ${what}: your own settings and your notes on other conversations are never yours to open. Go on without it.`;
        return say(false, false, "Refused: no access level reaches this.");
      }
      if (this.holdsRead && this.o.access === "read" && !reads && !liner && !(step === "exec" && reader && !away && !secret)) {
        const what = step === "edit" ? `change ${files[0] ? this.rel(files[0].path) : "files"}` : step === "exec" ? `run ${command || "a command"}` : step === "read" && files[0] ? `read ${this.titled(files[0].path)}` : `use ${served ?? this.titled(call.title ?? "a tool", ran).replace(/^Run (?=\S+$)/, "")}`;
        // agy offers only allow and deny, and ends its turn on a deny: the timeline says so, and the model hears it next turn.
        if (!this.readRefused) this.sink?.notice(`This session only reads, so ${this.called} wasn't let ${what}${this.known.endsWork ? `, and that ended its turn` : ""}.`);
        this.readRefused = true;
        this.refusedLast = `Last turn Liner Code refused your request to ${what}: this session is Read only. ${step === "read" ? "Go on without it, or ask the person for what you need from it." : "Don't try to change anything; say what you would change instead."}`;
        return say(false, false, "Refused: this session is Read only.");
      }
      // At Auto OpenCode's ask to go outside goes by itself when every place it names passed autoPlace: the step's own ask (the
      // edit, the command) still comes after it and is judged as any other.
      const reachOk = auto && reaching && scoped && (["read", "search", "edit", "exec"].includes(step) || files.every((l) => this.inProject(l.path) || this.scratch(l.path)));
      // Stop can't end a turn the agent began by itself (runOwn), but what that turn asks for after is still Liner Code's to answer:
      // a no, which Hermes takes for one, where a cancel it doesn't (gateway_server.py, _answer_permission). Reads and Liner Code's own tools go on.
      if (!this.sink && this.own?.state === "dropping" && !reads && !liner) {
        return say(false);
      }
      const free = this.o.access === "full" || reads || liner || reachOk || ((this.o.access === "edits" || this.o.access === "auto" || this.o.access === "review") && kind === "edit" && scoped);
      // With no way offered to say yes, a card's yes would do nothing: none is shown, and the timeline says what became of the step.
      if (offers.once === undefined && offers.lasting === undefined) {
        this.sink?.notice(`${this.called} asked for “${served ?? this.titled(call.title ?? "a step", ran)}” with no way to say yes to it, so it couldn't go ahead.`);
        this.saidNo = true;
        return { outcome: { outcome: "cancelled" } };
      }
      // A yes the agent keeps would have it ask no more, whatever the level lets by: below Full only you give one, on a card that says so.
      const lasts = offers.once === undefined;
      if (free && (!lasts || this.o.access === "full") && !(this.o.guard && isDestructive(command))) {
        if (command && this.signal && !(await this.itsTurn(command, call, AbortSignal.any([this.signal, req.gone.signal])))) return { outcome: { outcome: "cancelled" } };
        if (lasts) this.lasting ??= call.title ?? "a step";
        return say(true, true);
      }
      const sink = this.sink;
      const signal = this.signal;
      // Nobody to ask: a no, as a cancel leaves the step of an agent that takes it for no answer waiting (Hermes).
      if (!sink || !signal) return say(false);
      // What it reaches, as a card says it (reachWhy): the place a pattern or a link really leads, or a word the shell fills in, as written.
      const left = beyond !== undefined && away === beyond ? from.words.find((w) => w.at === beyond)?.as : undefined;
      const reach = away ? reachWhy(away, left, this.o.cwd, home) : undefined;
      const file = reach?.place ?? (gitDir ? files.find((l) => gitInside(this.o.cwd, l.path))?.path : starting ? files.find((l) => startsPrograms(this.o.cwd, l.path, home))?.path : undefined) ?? files[0]?.path;
      // Where it runs: a command's own folder when it names one, which its words are read from.
      // A server's tool says whose server it is and what it is given: its name alone tells neither. By the label, as only that is said in the person's language.
      const by = served && agy ? serverFrom(agy, this.o.cwd, served) : undefined;
      const given = served ? this.given(call) : undefined;
      const fields = [command && { label: "Command", value: command }, served && { label: "Tool", value: served }, by && { label: by.whose === "both" ? "Server, yours or this project's" : by.whose === "project" ? "This project's server" : "Your own server", value: by.name }, given && { label: "Input", value: given }, file && { label: "File", value: this.rel(file) }, { label: "Where", value: ran ?? this.o.cwd }].filter(Boolean) as { label: string; value: string }[];
      // What reaches outside the project, an edit of files it doesn't name or into git's own folder, is yours each time: high, so Auto and the Reviewer leave it to you, and no rule.
      // Whatever its kind: OpenCode's first ask to go outside (external_directory) is "other", and only the place it names says so.
      const loose = Boolean(away) || (kind === "edit" && !scoped) || misplaced || Boolean(starting) || lasts;
      // "other" is a catch-all, so a rule for it would allow every tool nobody named: an unknown request
      // is never turned into a grant. A tool that gives a name, as a connection's does, gets a rule for that name alone, worded so no command
      // or kind can share it. Not doom_loop: that's OpenCode asking whether to go on repeating itself, a different thing each time.
      const named = kind === "other" && !reaching && call.title !== "doom_loop" && /^[\w.:-]+$/.test(call.title ?? "");
      // OpenCode 2's Code Mode (opencodeRules turns it off): JavaScript that fetches over HTTP and calls other tools, each of
      // which asks as this one call, with its code and never the address or tool it reaches. A command with the network, so
      // high (Auto and the Reviewer leave it to you), with no rule, since one would let any code through; as tool `execute`, which
      // Read only refuses with no card, as it does a command that changes things (runtime.ts, readForbids).
      // agy's run_workflow is the same (from 1.6; seen on 1.6.4): a Python script that writes files and starts programs, asked for as "Run
      // run_workflow" with neither the script nor what it may do said.
      const workflow = this.pid === "antigravity" && nameOf(call) === "run_workflow";
      const code = this.opencode && kind === "other" && (call.name ?? call.title) === "execute" ? String(raw.code ?? "") : workflow ? this.scriptOf(raw) : undefined;
      if (code) fields.unshift({ label: "Code", value: code.length > 4000 ? `${code.slice(0, 3999)}…` : code });
      const rule = loose || code !== undefined ? undefined : kind === "exec" ? ruleFor(command) : kind === "edit" ? "Edit" : kind !== "other" ? call.kind : served ? `tool ${served}` : named ? `tool ${call.title}` : undefined;
      const description = loose ? (away ? "This is outside the project." : gitDir ? "This writes into git's own folder, whose hooks and settings run code." : starting ? "This reaches into a folder Antigravity CLI starts programs from by itself, without asking." : misplaced ? MISPLACED.said : lasts && !(kind === "edit" && !scoped) ? "" : "The agent didn't say which files this changes.") : workflow ? "Antigravity CLI runs this Python script as a workflow: it can change files, start programs, use the network and send agents of its own." : code !== undefined ? "OpenCode runs this JavaScript, which can send and fetch anything over the network and call its other tools." : undefined;
      const lasting = lasts ? `${this.called} only takes a yes that lasts: after one it won't ask about steps like this again.` : "";
      // Why, from what made it loose: the place it names outside the project, an edit into git's own folder, or one that names no file.
      const why = loose ? [reach ? { kind: "outside" as const, text: reach.text } : gitDir ? { kind: "changes" as const, text: "it writes into git's own folder, whose hooks and settings run code" } : starting ? { kind: "changes" as const, text: "it reaches into a folder Antigravity CLI starts programs from by itself" } : { kind: "changes" as const, text: misplaced ? MISPLACED.why : lasts && !(kind === "edit" && !scoped) ? "a yes to it lasts, so steps like it wouldn't be asked about again" : "the agent didn't say which files it changes" }] : undefined;
      // The agent's own words for its command: OpenCode's bash tool takes a `description` beside it.
      const says = kind === "exec" ? saysOf(raw.description) : undefined;
      // Asked again about the very step you have been asked about (agy 1.6.4: a workflow's file, then the workflow): your answer, or the wait
      // for it, is both's. Only the same words, input and content, and no place that the first didn't name.
      // The script of a workflow counts whole, as its file may have been changed between the two, and so does where each place really is.
      const what = JSON.stringify([asked?.name, asked?.title, asked?.kind, asked?.rawInput, asked?.content, workflow ? code : undefined]);
      const outer = reaching ? [...places, ...(typeof raw.parentDir === "string" ? [raw.parentDir] : []), ...(Array.isArray(raw.directories) ? raw.directories.filter((d): d is string => typeof d === "string") : [])].map((d) => d.replace(/[\\/]\*+$/, "")) : [];
      /** Every place it names or reaches, with where each really is: as it is asked about, and once more when it is answered. */
      const leads = () => {
        const word = reader ? outsideWord(runWords(this.o.cwd, workdir, words, homedir()), this.o.cwd, this.o.dirs, auto, undefined, followsLinks(command), names) : undefined;
        return [...places, ...files.map((f) => f.path), ...outer, ...(away ? [reachWhy(away, left, this.o.cwd, home).place] : []), ...(word ? [word] : [])].map((x) => ({ as: x, at: real(x) }));
      };
      const led = leads();
      const said = fields.map((f) => `${f.label}\0${f.value}`);
      const had = req.call !== undefined ? this.answers.get(req.call) : undefined;
      const again = had && had.what === what && led.every((x) => had.led.some((y) => y.as === x.as && samePlace(y.at, x.at))) && said.every((x) => had.said.includes(x)) ? had : undefined;
      // Let go when Stop comes, or when the agent gives up on it.
      const until = AbortSignal.any([signal, req.gone.signal]);
      const answer = again?.answer ?? sink.approve({ key: call.toolCallId, tool: code !== undefined ? "execute" : served ? "tool" : (call.kind ?? "tool"), title: served ? `Use ${served}` : workflow ? "Run a workflow" : this.titled(call.title ?? "Use a tool", ran), description: [description, lasting].filter(Boolean).join(" ") || undefined, risk: loose || code !== undefined ? "high" : kind === "exec" ? commandRisk(command) : "low", fields, rule, unjudged: true, ...(folder !== undefined && folder !== this.o.cwd ? { cwd: folder } : {}), ...(says ? { says } : {}), ...(why ? { why } : {}) }, until).catch(() => ({ allow: false }));
      if (req.call !== undefined && !again) this.answers.set(req.call, { what, led, said, answer });
      const a: { allow: boolean; reason?: string; level?: boolean } = await answer;
      // Before the looks below, so that what the yes was for is looked at as the command starts, not as it began to wait.
      if (a.allow && command) await this.itsTurn(command, call, until);
      // Stopped while it asked, or given up on by the agent: a request open when the prompt is cancelled is answered "cancelled", as ACP
      // asks, not as a no.
      if (until.aborted) return { outcome: { outcome: "cancelled" } };
      // Answered once its turn was over ("The turn has ended."): a no to the agent, and nothing for the next turn's model to hear.
      if (this.sink !== sink) return { outcome: offers.no !== undefined ? { outcome: "selected", optionId: offers.no } : { outcome: "cancelled" } };
      // A yes was for what the card said. Where a place it names leads elsewhere by now (a folder that became a link), or a workflow's file
      // says something else, it was for another step: a no, and asked about anew when the agent asks again.
      const now = a.allow ? leads() : led;
      const moved = now.length !== led.length || now.some((x, i) => !samePlace(led[i].at, x.at));
      const changed = moved ? "it reaches somewhere else than when it was asked about" : a.allow && workflow && this.scriptOf(raw) !== code ? "its script was changed after it was asked about" : "";
      if (changed) {
        if (req.call !== undefined) this.answers.delete(req.call);
        const name = short(command || (call.title ?? "a step"), 200);
        sink.notice(moved ? `“${name}” reaches somewhere else than when it was asked about, so it didn't go ahead.` : "The workflow's script was changed after it was asked about, so it didn't run.");
        this.refusedLast = `Last turn Liner Code refused “${name}”, though it was allowed: ${changed}. Ask again if you still want it.`;
        return say(false, false, "Refused: it changed after it was asked about.");
      }
      // ACP's answer carries no words, so the model hears why as its next turn starts: what Liner Code refused it for, with no card
      // (`level`: Read only, a permission rule, a routine's limits), or what you wrote with your no, which the timeline says it hasn't heard yet.
      const reason = a.allow || again ? "" : (a.reason?.trim() ?? "");
      if (reason && a.level) this.refusedLast = `Last turn Liner Code refused a step: ${reason}`;
      else if (reason) {
        this.refusedLast = `Last turn “${short(command || (call.title ?? "a step"), 200)}” was answered with a no, and these words: ${reason}`;
        sink.notice(`${this.called} can't be told why with a no, so it hears this with your next message: “${short(reason, 200)}”.`);
      }
      // By where each file really is as you say yes. A yes to an edit lets it read the file as well, never the other way round.
      if (a.allow) for (const f of files) for (const set of editing ? [this.granted, this.opened] : step === "read" ? [this.opened] : []) set.add(real(f.path));
      if (a.allow && reaching) this.reached.set(String(call.toolCallId), outer.map(real));
      if (!a.allow && ++this.refused >= REFUSALS) this.cut?.(this.opencode ? REFUSED : `${this.called} kept trying steps that were refused, ${REFUSALS} in this turn, so Liner Code stopped it.`);
      // Its row says what refused it, by the first sentence of the reason: the rest is for the model.
      const ours = a.level ? a.reason?.trim() : undefined;
      return say(a.allow, true, ours ? short(/^[^]*?[.!?](?=\s+[A-Z]|$)/.exec(ours)?.[0] ?? ours, 200) : undefined);
    }
    if (method === "elicitation/create") {
      const sink = this.sink;
      if (!sink || !this.signal || this.halted || p.mode !== "form") return { action: "cancel" };
      const signal = AbortSignal.any([this.signal, req.gone.signal]);
      req.call = typeof p.toolCallId === "string" ? p.toolCallId : undefined;
      const schema = p.requestedSchema as FormSchema | undefined;
      const fields = formFields(String(p.message ?? ""), schema);
      // Nothing to fill in is a yes or a no, as a tool's approval comes from some agents.
      if (!fields.length) {
        if (this.o.access === "full") return { action: "accept", content: {} };
        const a = await sink.approve({ key: p.toolCallId ? String(p.toolCallId) : undefined, tool: "tool", title: String(p.message || "Use a tool"), risk: "medium", fields: [] }, signal).catch(() => ({ allow: false }));
        return signal.aborted ? { action: "cancel" } : a.allow ? { action: "accept", content: {} } : { action: "decline" };
      }
      // Optional: a routine has nobody to answer, and an agent left waiting would hold it for good.
      const answers = await sink.ask(fields.map((f) => f.question), signal, { optional: true }).catch(() => null);
      if (signal.aborted) return { action: "cancel" };
      // Skipped: cancelling would end OpenCode's turn, and skipping lets it carry on. Left unanswered, it does.
      if (!answers) return schema?.required?.length ? { action: "decline" } : { action: "accept", content: {} };
      return { action: "accept", content: formContent(fields, answers) };
    }
    throw new Unknown(`Liner Code doesn't handle ${method} yet.`);
  }

  private rel(p: string) {
    return fromFolder(this.o.cwd, p);
  }

  /** The script of agy's run_workflow, for its card: as the call has it, or as its file does now; "" for one that can't be read, whose card names the file. */
  private scriptOf(raw: Json) {
    const inline = typeof raw.Script === "string" ? raw.Script : "";
    if (typeof raw.ScriptPath !== "string") return inline;
    try {
      const at = resolve(this.o.cwd, raw.ScriptPath);
      return [inline, statSync(at).isFile() && statSync(at).size <= 1024 * 1024 ? readFileSync(at, "utf8") : ""].filter(Boolean).join("\n\n");
    } catch {
      return inline;
    }
  }

  /** A step in a bot's chat that isn't one of the bot's tools: the turn ends there, and the model hears why as its next one starts. */
  private stray(call: ToolCall) {
    const what = this.titled(call.title ?? String(call.name ?? "a tool"));
    this.refusedLast = `Last turn you reached for ${what}. ${chatOnly(this.o.seat ? "seat" : this.o.room, "step")}`;
    this.cut?.(`${this.called} reached for “${what}”, which isn't one of this bot's tools, so Liner Code stopped the turn. A bot's chat only talks.`);
  }

  /** A call's tool when it's an MCP server's that Liner Code didn't hand over (mcp_<server>_<tool>, not ours), else undefined. */
  private foreignTool(call: ToolCall) {
    const name = /^(?:Run\s+)?(mcp_[\w-]+)$/.exec(String(nameOf(call) ?? ""))?.[1] ?? /^(?:Run\s+)?(mcp_[\w-]+)$/.exec(String(call.title ?? ""))?.[1];
    return name && !this.ours({ ...call, name }) ? name : undefined;
  }

  /** The tool of a server Liner Code didn't hand over that a call names, as "<server>/<tool>" or by agy's own name for one offered up front; undefined for any other call. */
  private served(call: ToolCall) {
    if (this.o.mcp && this.ours(call)) return undefined;
    if (!isMcpWrap(nameOf(call))) return this.foreignTool(call);
    const raw = (call.rawInput ?? {}) as Json;
    const said = (keys: readonly string[]) => keys.map((k) => raw[k]).find((v): v is string => typeof v === "string") ?? "?";
    return `${said(MCP_WRAP.server)}/${said(MCP_WRAP.tool)}`;
  }

  /** What a server's tool is given, for its card. */
  private given(call: ToolCall) {
    const raw = (call.rawInput ?? {}) as Json;
    const input = isMcpWrap(nameOf(call)) ? MCP_WRAP.args.map((k) => raw[k]).find((v) => v !== undefined) : raw;
    const text = input === undefined || (typeof input === "object" && input !== null && !Object.keys(input).length) ? "" : typeof input === "string" ? input : JSON.stringify(input);
    return text.length > 4000 ? `${text.slice(0, 3999)}…` : text;
  }

  /**
    Whether a path is one of agy's own notes on this conversation (the plan of its plan mode, a subagent's report). Those of a conversation
    that was there before and isn't this one are no notes of its own. By their real places, so no link leads out of them, nor in.
  */
  private agyNote(path: string) {
    const agy = this.agyHeld();
    const at = agy ? relative(agyNotes(agy), realOf(resolve(this.o.cwd, path))).split(sep) : [];
    return at.length > 1 && at[0] !== ".." && (at[0] === this.session || !this.noted.has(at[0]));
  }

  /** Which of Liner Code's tools a call is: by the name its server was handed over under, for an agent it has its own name for. */
  private ours(call: ToolCall) {
    // In a bot's chat only by the name agy gives beside the title: a title alone is words, which the model may have written.
    if (this.o.chat && typeof call.name !== "string") return undefined;
    return linerCall(nameOf(call), call.rawInput, this.known.tagged ? this.server : undefined);
  }

  /** An agent's title with a path in it that leaves the project ("File ../../../Users/you/.gemini/…/plan.md") as homeTitle says it. */
  private titled(title: string, from = this.laid?.cwd ?? this.o.cwd) {
    return homeTitle(title, this.o.cwd, this.o.env.HOME || homedir(), process.platform, from);
  }

  /** An update, for the turn that's open, or else for a turn the agent began by itself (own). */
  private onUpdate(u: Json) {
    if (!u) return;
    if (!this.sink) return this.idleUpdate(u);
    this.showUpdate(u);
    if (this.own?.state === "running") this.ownHeard(u);
  }

  /** The size of its model's context as it says it, and where it compacts when it was told where (AcpSpec.compacts). With nothing told, only it knows where. */
  private sized(size: unknown): Pick<Usage, "contextWindow" | "compactAt" | "modelWindow"> {
    const window = Number(size) || undefined;
    const at = this.known.compacts ? this.o.compactAt : undefined;
    if (!window || !at) return { contextWindow: window };
    return { contextWindow: Math.min(at, window), compactAt: compactsFrom("antigravity", at, window), ...(window > at ? { modelWindow: window } : {}) };
  }

  /**
    An update with no turn of Liner Code's open. From an agent whose turns can begin by themselves (AcpSpec.detaches), words, a
    thought, a step or a plan begin one: it is offered to the runtime, which runs it as "carries on by itself" (now, or once the
    thread is free), and its updates are kept till then. Anything else, and anything from another agent, has nothing to show on.
  */
  private idleUpdate(u: Json) {
    const had = this.own;
    // Its context as it stands, said after its prompt has answered (Kimi Code sends it just after each answer): the
    // session's, not a turn's, so it goes out of turn (OpenOptions.onUsage), and touches no turn's state (a late
    // one would mark a stopped thread working). Its cost stays for the next turn's to count from (showUpdate), so none is lost. One
    // kept for a turn the agent began by itself is shown with it instead.
    if (u.sessionUpdate === "usage_update" && (!had || had.state === "dropping")) {
      const contextTokens = Number(u.used) || undefined;
      const sized = this.sized(u.size);
      if (contextTokens !== undefined || sized.contextWindow !== undefined) this.o.onUsage?.({ contextTokens, ...sized });
    }
    if (had) {
      if (had.state === "pending") had.buf.push(u);
      return this.ownHeard(u);
    }
    // Just after a turn of Liner Code's, words or a thought may be its tail; a step it never had is new work (seen on Hermes:
    // agents that came back at once had its own turn's first step 60 ms after yours ended).
    const fresh = u.sessionUpdate === "tool_call" && !this.calls.has(String(u.toolCallId));
    if (!this.known.detaches || !this.o.wake || !OWN_START.has(String(u.sessionUpdate)) || (!fresh && Date.now() - this.endedAt < OWN_WAITS.tailMs)) return;
    const o: Own = { state: "pending", buf: [u], said: false, open: new Set() };
    this.own = o;
    this.ownHeard(u);
    this.o.wake({
      why: "what it sent off came back",
      pending: () => this.own === o && o.state === "pending",
      run: (sink, signal) => this.runOwn(o, sink, signal),
      cancel: () => {
        if (this.own !== o || o.state !== "pending") return;
        o.state = "dropping";
        o.buf = [];
        for (const go of o.waits?.splice(0) ?? []) go();
        if (o.over) this.own = null;
      },
    });
  }

  /** A turn begins: nothing asked or allowed in the one before it counts. */
  private anew() {
    this.halted = false;
    for (const x of [this.granted, this.opened, this.reading, this.askedFor, this.askedOf.commands, this.askedOf.files, this.asCalled, this.answers, this.noes]) x.clear();
  }

  /** Runs a turn the agent began by itself on the runtime's sink: what it kept first, then the rest as it comes, till it ends. */
  private runOwn(o: Own, sink: TurnSink, signal: AbortSignal) {
    return new Promise<void>((done) => {
      if (this.own !== o || o.state !== "pending" || this.sink) return done();
      o.state = "running";
      this.sink = sink;
      this.signal = signal;
      this.anew();
      this.reached.clear();
      this.refused = 0;
      this.readRefused = false;
      this.saidNo = false;
      this.kept.clear();
      this.calls.clear();
      this.touched.clear();
      this.steps.clear();
      this.putBack = 0;
      this.shown.clear();
      this.terms.clear();
      this.delegations.clear();
      this.cliAgents.clear();
      this.heard = Date.now();
      if (this.session) sink.session(this.session);
      const finish = () => {
        o.end = undefined;
        signal.removeEventListener("abort", stop);
        for (const timer of this.later.values()) clearTimeout(timer);
        this.later.clear();
        this.sink = null;
        this.signal = null;
        this.delegations.clear();
        this.cliAgents.clear();
        this.endedAt = Date.now();
        done();
      };
      o.end = () => {
        if (this.own === o) this.own = null;
        clearTimeout(o.timer);
        finish();
      };
      // Stop ends what shows here; the agent's own turn goes on where Liner Code can't reach it, and the rest of it passes unshown.
      const stop = () => {
        sink.notice(`Liner Code can't stop a turn ${this.called} began by itself, so it goes on in ${this.called} without showing here.`);
        o.state = "dropping";
        finish();
      };
      signal.addEventListener("abort", stop, { once: true });
      for (const u of o.buf.splice(0)) this.showUpdate(u);
      for (const go of o.waits?.splice(0) ?? []) go();
      if (o.over) o.end();
    });
  }

  /** Reads a turn the agent began by itself for its end (OWN_WAITS), whether it shows, waits to, or passes unshown. */
  private ownHeard(u: Json) {
    const o = this.own;
    if (!o) return;
    const kind = u.sessionUpdate;
    // Its title, its options or its commands say nothing of where it is: Hermes sends its options just after the end's usage.
    if (!OWN_START.has(String(kind)) && kind !== "tool_call_update" && kind !== "usage_update") return;
    if (kind === "tool_call" || kind === "tool_call_update") {
      const id = String(u.toolCallId);
      if (kind === "tool_call") o.said = false;
      if (u.status === "completed" || u.status === "failed" || u.status === "cancelled") o.open.delete(id);
      else if (kind === "tool_call" || u.status === "pending" || u.status === "in_progress") o.open.add(id);
    } else if (kind === "agent_message_chunk" && blockText(u.content).trim()) o.said = true;
    clearTimeout(o.timer);
    const wait = !o.said ? OWN_WAITS.silentMs : kind === "usage_update" ? OWN_WAITS.settleMs : OWN_WAITS.quietMs;
    o.timer = setTimeout(() => this.ownQuiet(o), wait);
    o.timer.unref?.();
  }
  private ownQuiet(o: Own) {
    if (this.own !== o) return;
    // A step still open, or an ask on screen: not over, however quiet.
    if (o.open.size || this.asking) {
      o.timer = setTimeout(() => this.ownQuiet(o), OWN_WAITS.quietMs);
      o.timer.unref?.();
      return;
    }
    if (o.state === "running") return o.end?.();
    if (o.state === "dropping") this.own = null;
    else o.over = true;
  }
  /** A turn of Liner Code's begins, or the session closes: a turn the agent began by itself is let go (what's left shows on this one). */
  private dropOwn() {
    const o = this.own;
    if (!o) return;
    this.own = null;
    clearTimeout(o.timer);
    o.end?.();
    for (const go of o.waits?.splice(0) ?? []) go();
  }

  /** Puts words held as maybe its service's back where they stood: something came after them, so the model said them. */
  private sureOf(sink: TurnSink) {
    const held = this.unsure;
    this.unsure = undefined;
    if (held) sink.text(held.said, held.key);
  }

  private showUpdate(u: Json) {
    const sink = this.sink;
    if (!sink || !u) return;
    const kind = u.sessionUpdate;
    // A title or a list of commands comes when it likes, and says nothing of what was said.
    if (kind === "usage_update" || kind === "plan" || /^(?:agent_|tool_call)/.test(String(kind))) this.sureOf(sink);
    // An agent that leaves out messageId (it's optional) gets a new paragraph after each tool call, not one for the whole turn.
    // Anything but agy's lines for a retry is news (a word, a thought, a step); a retry's line, however it comes in pieces, isn't.
    if (kind !== "agent_message_chunk") this.progress = Date.now();
    if (kind === "agent_message_chunk") {
      const said = blockText(u.content);
      // What its service answered instead of the model, which agy writes as the model's own words: never a bot's. The model may say
      // the very same, or be made to, so it is held: anything after it (its use, for one) says it was the model's (sureOf, below).
      const service = this.o.chat || this.o.botWork ? this.known.serviceSaid : undefined;
      if (service && (service.out.test(said) || service.wrong.test(said))) return void (this.unsure = { said, key: u.messageId ? String(u.messageId) : undefined });
      // Only agy's silence hint and failure words read these (AcpSpec.hintMs, failedWords). A retry's line ends at its new line, so
      // what's news is counted line by line: the lines that ended once, and the one still coming each time, not the whole answer again.
      if (this.known.hintMs || this.known.failedWords) {
        const text = this.line + said;
        const cut = text.lastIndexOf("\n") + 1;
        if (cut) (this.newsDone += unretried(text.slice(0, cut))), (this.line = text.slice(cut));
        else this.line = text;
        const news = this.newsDone + unretried(this.line);
        if (news > this.news) this.progress = Date.now();
        this.news = news;
        if (this.known.failedWords) this.spoken += said;
      }
      sink.text(said, u.messageId ? String(u.messageId) : undefined);
    }
    else if (kind === "agent_thought_chunk") sink.reasoning(blockText(u.content), u.messageId ? String(u.messageId) : undefined);
    else if (kind === "tool_call" || kind === "tool_call_update") {
      const id = String(u.toolCallId);
      // Its step ended without an answer (Hermes stops waiting after five minutes, or another window of it answered): the card goes, as
      // a press on it would reach nobody. And the same step asked about after this is another.
      if (u.status === "completed" || u.status === "failed" || u.status === "cancelled") {
        for (const a of this.open.values()) if (a.call === id) a.gone.abort();
        this.answers.delete(id);
      }
      // Hermes asks under an id of the ask's own and closes it with a status and no more (acp_adapter/gateway_server.py, _close_card): no
      // step, whose row is under another id, and it drew one called "Use a tool" for each.
      if (this.pid === "hermes" && /^(?:perm-check|edit-approval)-\d+$/.test(id)) return;
      // In a bot's chat only the bot's tools may run. A call agy answers with "unknown tool" ran nothing, so the model goes on and
      // says it in words; any other is stopped the moment it shows, whatever let it through.
      if (this.o.chat) {
        const all = { ...this.calls.get(id), ...(u as ToolCall) };
        const mine = this.ours(all);
        if (!(mine && CHAT_TOOLS.includes(mine.name)) && !(this.known.bots && didNothing(all, this.server))) this.stray(all);
      }
      // Antigravity's checklist (its update_steps tool, which it never sends as an ACP plan) fills the Plan card, each call with
      // its steps as they stand, and draws no row: its other updates name it by id only.
      // Kept out of the calls too, which a turn's end reads for work still open.
      // Known by an update as well as by its start; one already kept as a call is a call no more.
      if (this.pid === "antigravity" && (u.kind === undefined || u.kind === null || u.kind === "other") && (u.name === "update_steps" || u.title === "Run update_steps" || u.title === "update_steps")) (this.steps.add(id), this.calls.delete(id));
      if (this.steps.has(id)) {
        const steps = (u.rawInput as Json | undefined)?.steps;
        if (Array.isArray(steps)) sink.plan(steps.flatMap((s: Json | null) => (s && typeof s.title === "string" ? [{ title: s.title, status: stepStatus(s.status) }] : [])));
        return;
      }
      // What it names, kept growing over its updates for its asks (touched).
      const had = this.touched.get(id);
      const named = Array.isArray(u.locations) ? (u.locations as (Json | null)[]).map((l) => l?.path).filter((x): x is string => typeof x === "string") : [];
      this.touched.set(id, { places: [...new Set([...(had?.places ?? []), ...named])], changes: morePaths(had?.changes, changedPaths(u)) });
      const prev = this.calls.get(id) ?? this.asCalled.get(id);
      const meta = u._meta as Json | undefined;
      const term = meta && TERMINAL_KEYS.some((k) => k in meta);
      // A command's end for a call of an earlier turn (claude-agent-acp ends a background command's terminal when it finishes):
      // its row is that turn's, and there's nothing here to show it on.
      if (term && !prev && !["status", "title", "content", "kind", "rawInput", "rawOutput"].some((k) => k in u)) return;
      if (term) this.terminal(String(u.toolCallId), meta);
      // The terminal's part of _meta goes with the output kept above; the rest stands as the call had it, or as this update says.
      const own = term ? Object.fromEntries(Object.entries(meta).filter(([k]) => !TERMINAL_KEYS.includes(k))) : undefined;
      const call: ToolCall = { ...prev, ...(u as ToolCall), content: (u.content as Json[] | undefined) ?? prev?.content, ...(own ? { _meta: Object.keys(own).length ? own : prev?._meta } : {}) };
      this.calls.set(call.toolCallId, call);
      // From every update, before some wait to be shown (below): each says only what is new of an agent.
      const agent = heardAgent(this.cliAgents.get(call.toolCallId), meta, (k) => KIND[k] ?? "other");
      if (agent) this.cliAgents.set(call.toolCallId, agent);
      if (call.status === "completed" || call.status === "failed") {
        this.building.get(call.toolCallId)?.();
        this.building.delete(call.toolCallId);
      }
      // A subagent, with `task` denied: a command marked subtask gets past that, and it would wait for good at its first step.
      // OpenCode 2 calls it `subagent`, by name beside a title of its own. Liner Code's own `liner_subagent` MCP tool isn't one.
      if ((call.title === "task" || (this.opencode && (call.name === "subagent" || call.title === "subagent"))) && !(this.o.mcp && this.ours(call))) this.cut?.(SUBAGENT);
      // Every command, edit, read and server's tool asks here (agy-chat.ts ASKED). One that ended below Full and never did went past that
      // some way nobody has seen, however it ended: Liner Code can't take it back, so it stops the turn and says so. Not one agy turned
      // down before it ran, which says so in its own words. (It says of each that it is in progress before it asks, so not sooner.)
      if (this.agyHeld() && this.o.access !== "full" && (call.status === "completed" || (call.status === "failed" && !turnedDown(call))) && !this.askedFor.has(call.toolCallId) && !(this.o.mcp && this.ours(call)) && (call.kind === "execute" || call.kind === "edit" || nameOf(call) === "read_file" || this.served(call) !== undefined))
        this.cut?.(`${this.called} took a step without asking (“${this.titled(call.title ?? "a step")}”), so Liner Code stopped the turn. Check what it did, and change the level or the tool.`);
      // A tool of an MCP server Liner Code didn't hand it (one of its own settings), under way with no ask, below Full: agy offers
      // such a server's tools up front, and runs them unasked, when its conversation knew them before (seen on 1.5.7 after a
      // resume, for a server of the person's named as an earlier process's liner_<tag>). Liner Code can't refuse a step it isn't
      // asked about; it stops the turn the moment it sees one, and says so. (An asked one comes as pending, with its ask.)
      const foreign = !prev && !this.agyHeld() && this.known.tagged && this.o.access !== "full" && (call.status === "in_progress" || call.status === "completed") ? this.foreignTool(call) : undefined;
      if (foreign) {
        this.refusedLast = `Last turn you called ${foreign}, a tool of a server Liner Code didn't give you, and it ran without anyone being asked, which this session's level (${ACCESS_NAMES[this.o.access]}) doesn't allow, so Liner Code stopped the turn. Use Liner Code's tools (on ${SERVER_NOW}) and your own only.`;
        this.cut?.(`${this.called} ran “${foreign}”, a tool of a server in its own settings, without asking, which ${ACCESS_NAMES[this.o.access]} doesn't let through. Liner Code can't refuse a step it isn't asked about, so it stopped the turn.`);
      }
      if (call.status === "completed") this.unaskedStep(call, prev, sink);
      // Each update brings a running call's whole output again: a long build's would go over and over,
      // so it goes a few times a second, and what ends it goes at once.
      clearTimeout(this.later.get(call.toolCallId));
      this.later.delete(call.toolCallId);
      const last = this.shown.get(call.toolCallId);
      const wait = last === undefined ? 0 : last + OUTPUT_EVERY_MS - Date.now();
      if (call.status !== "completed" && call.status !== "failed" && wait > 0) {
        this.later.set(call.toolCallId, setTimeout(() => this.later.delete(call.toolCallId) && this.sink === sink && this.showCall(call, sink), wait));
        return;
      }
      this.showCall(call, sink);
    } else if (kind === "plan") {
      const entries = (u.entries as { content: string; status: string }[]) ?? [];
      sink.plan(entries.map((e) => ({ title: e.content, status: e.status === "completed" ? "completed" : e.status === "in_progress" ? "in_progress" : "pending" })));
    } else if (kind === "usage_update") {
      // The cost is the session's so far, so a step's is what it grew by. A loaded session's first one holds
      // its earlier turns too: it only sets where counting starts.
      const cost = (u.cost as { amount?: number } | undefined)?.amount;
      const step = cost != null && this.spent != null && cost >= this.spent ? cost - this.spent : undefined;
      if (cost != null) this.spent = cost;
      sink.usage({ contextTokens: Number(u.used) || undefined, ...this.sized(u.size), ...(step !== undefined ? { costUsd: step } : {}) });
    }
  }

  /**
    Says, once a session for commands and once for edits, that the agent did one below Full access that the level would have asked about
    or refused, with no ask: an agent whose asks are its own to decide (Hermes asks only about the commands it finds risky; one you
    added, whatever it likes) can't be held to a level, and the person isn't left to think it is. Only what is sure: a step that was
    done, whose command or files it named, and which no ask of this turn was about, under its id or another. OpenCode and Antigravity ask
    about every step here, and have their own words for one they didn't.
  */
  private unaskedStep(call: ToolCall, before: ToolCall | undefined, sink: TurnSink) {
    const { access, cwd } = this.o;
    if (access === "full" || this.opencode || this.agyHeld() || this.known.tagged || this.askedFor.has(call.toolCallId) || (this.o.mcp && this.ours(call))) return;
    const say = (kind: "command" | "edit", words: string) => {
      if (!this.toldUnasked.has(kind)) sink.notice(words);
      this.toldUnasked.add(kind);
    };
    const kind = KIND[call.kind ?? ""];
    if (kind === "edit") {
      const files = changedPaths(call)?.map((p) => resolve(cwd, p)) ?? [];
      const free = (p: string) => access !== "read" && access !== "ask" && this.inProject(p) && !gitInside(cwd, p);
      const file = files.find((p) => !among(this.askedOf.files, realpathOrSelf(p)) && !free(p) && !(access === "auto" && this.scratch(p)));
      if (file) say("edit", `${this.called} changed ${this.rel(file)} without asking Liner Code, so ${ACCESS_NAMES[access]} can't hold it: it decides by itself which steps to ask about.`);
    } else if (kind === "exec") {
      // Hermes names its command only in the row's first words, "$ <command>", which its output takes the place of.
      const said = /^terminal\b/.test(call.title ?? "") ? /^\$ ([^]+)$/.exec((before?.content ?? []).map((c) => blockText(c.content)).join(""))?.[1] : undefined;
      const named = typeof (call.rawInput as Json | undefined)?.command === "string" || Array.isArray((call.rawInput as Json | undefined)?.command) ? commandOf(call) : said;
      const command = named?.trim();
      if (!command || this.askedOf.commands.has(command) || onlyReads(command, cwd) || (access === "auto" && routine(command, cwd) && !leavesMac(command))) return;
      say("command", `${this.called} ran “${short(command, 80)}” without asking Liner Code, so ${ACCESS_NAMES[access]} can't hold it: it decides by itself which steps to ask about.`);
    }
  }

  /**
    Takes a call's terminal _meta: output pieces put end to end, and the exit code. Only the end is kept once it's long, as the row
    only ever shows its last OUTPUT_MAX characters;
    it's cut back only when twice that, so a long build log isn't copied on every piece.
  */
  private terminal(id: string, meta: Json) {
    const t = this.terms.get(id) ?? { data: "", cut: false };
    this.terms.set(id, t);
    for (const key of ["terminal_output", "terminal_output_delta"]) {
      const data = (meta[key] as Json | undefined)?.data;
      if (typeof data === "string") (t.data += data), (t.whole = (t.whole ?? 0) + data.length);
    }
    if (t.data.length > 2 * OUTPUT_MAX) (t.data = (this.o.hide?.(t.data) ?? t.data).slice(-OUTPUT_MAX)), (t.cut = true);
    const code = (meta.terminal_exit as Json | undefined)?.exit_code;
    if (typeof code === "number") t.exit = code;
  }

  /** Every call of this turn still pending or under way, shown as stopped: its agent won't say any more of it. */
  private settleOpen(sink: TurnSink) {
    for (const call of this.calls.values()) {
      if (call.status !== "pending" && call.status !== "in_progress" && call.status !== undefined) continue;
      clearTimeout(this.later.get(call.toolCallId));
      this.later.delete(call.toolCallId);
      const stopped = { ...call, status: "stopped" };
      this.calls.set(call.toolCallId, stopped);
      this.showCall(stopped, sink);
    }
  }

  /** A tool call as its row shows it, with the end of its output. */
  private showCall(call: ToolCall, sink: TurnSink) {
    this.shown.set(call.toolCallId, Date.now());
    const term = this.terms.get(call.toolCallId);
    // A command's streamed output comes first, without its terminal codes; a text of the agent's that only says it again isn't
    // shown twice. Its exit code ends it as the timeline reads one ("[exit 1]"), when it isn't 0.
    const said = term ? plainOutput(term.data) : "";
    const parts = (call.content ?? []).map((c) => (c.type === "content" ? (term && sameOutput(said, blockText(c.content)) ? "" : blockText(c.content)) : c.type === "diff" ? `Edited ${this.rel(String(c.path))}` : ""));
    if (term) parts.unshift(said.replace(/\s+$/, ""));
    if (term?.exit) parts.push(`[exit ${term.exit}]`);
    // Without the person's secrets before it is cut short below: half of one is one nothing after this would know.
    const all = parts.filter(Boolean).join("\n");
    const out = this.o.hide?.(all) ?? all;
    // A command that exited with a code other than 0 failed, whatever the agent calls its end. agy has no terminal to say so:
    // it ends a command that failed as completed, with only the code in its rawOutput to tell. (codex-acp sends an exit_code
    // there too, which is kept to its terminal, as before.)
    const raw = this.pid === "antigravity" && call.kind === "execute" && term?.exit === undefined ? ((call.rawOutput ?? {}) as Json) : undefined;
    const rawExit = raw ? (raw.exitCode ?? raw.exit_code) : undefined;
    const exit = term?.exit ?? (typeof rawExit === "number" ? rawExit : undefined);
    const status = call.status === "completed" && !exit ? "done" : call.status === "completed" || call.status === "failed" ? "failed" : call.status === "stopped" || call.status === "cancelled" ? "stopped" : "running";
    const cli = this.cliAgents.get(call.toolCallId);
    if (cli) return this.cliRow(call, cli, out, status, sink);
    if (isDelegation(call.title)) return this.delegated(call, out, status === "stopped" ? "failed" : status, sink);
    const path = call.locations?.[0]?.path ?? ((call.content ?? []).find((c) => c.type === "diff")?.path as string | undefined);
    // Liner Code's own tools, under the name the agent gives them ("liner_design_show"): named and titled as every tool names them.
    // Only with its server there: a name that only looks like one, as a server called liner_notes makes, is that server's.
    const mine = this.o.mcp ? this.ours(call) : undefined;
    const ours = mine?.name;
    const input = mine ? mine.input : call.rawInput;
    // Hermes starts a tool's answer with the tool's whole name, its tag for the server in it, and what became of it: the row says both.
    // agy turns down a tool of Liner Code's called by the name it had before agy last started (AcpSpec.tagged): said as the tool it meant.
    const old = this.known.tagged && !ours && neverRan(call) ? /^mcp_liner_[0-9a-f]{6}_([a-z_]+)$/.exec(String(nameOf(call) ?? ""))?.[1] : undefined;
    const meant = old && TOOLS.some((t) => t.name === old) ? old : undefined;
    const no = status === "failed" ? this.noes.get(call.toolCallId) : undefined;
    const told = no ? no : meant ? `Nothing ran: ${this.called} called this by a name from before it last started.` : ours ? out.replace(/^(?:✅ )?mcp__editor_liner_[0-9a-f]{8}__[a-z_]+(?: failed: | (?:completed|result)(?:\n|$))/, "") : out;
    const whole = Math.max(told.length, term?.cut ? (term.whole ?? 0) : 0);
    const pictures = (call.content ?? []).filter((c) => c.type === "content" && (c.content as Json | undefined)?.type === "image").length;
    sink.tool({
      key: call.toolCallId,
      // OpenCode's question tool is the question card, as AskUserQuestion is: not a row of its own as well.
      tool: ours ? `liner.${ours}` : call.title === "question" ? "AskUserQuestion" : (call.kind ?? "tool"),
      toolKind: ours ? "other" : (KIND[call.kind ?? ""] ?? "other"),
      title: ours ? linerTitle(ours, input) : meant ? linerTitle(meant, withoutSummary(meant, input)) : this.titled(call.title ?? "Use a tool"),
      path: path ? this.rel(path) : undefined,
      input: input === undefined ? undefined : `${ours && JSON.stringify(input).includes(CUT_MARK) ? `(${this.called} showed only the end of this, its last 8,000 characters; the tool had it whole.)\n` : ""}${JSON.stringify(input, null, 2)}`,
      // A command with a terminal has its output there: its rawOutput is the agent's own record of the run (codex-acp's end event), not more to show.
      output: told.length > OUTPUT_MAX || term?.cut ? `…${told.slice(-OUTPUT_MAX)}` : told || (call.rawOutput === undefined || term ? undefined : (this.o.hide ?? String)(JSON.stringify(call.rawOutput, null, 2)).slice(0, OUTPUT_MAX)),
      status,
      ...(whole > OUTPUT_MAX || pictures ? { size: { ...(whole > OUTPUT_MAX ? { out: whole } : {}), ...(pictures ? { pictures } : {}) } } : {}),
    });
  }

  /** One of Liner Code Cli's agents as its row: the steps it has said so far, what it does now, and how it ended. */
  private cliRow(call: ToolCall, cli: CliAgent, out: string, status: "running" | "done" | "failed" | "stopped", sink: TurnSink) {
    const id = call.toolCallId;
    // Its task is in the call's first words. Later ones say what it does now in the same place, for a Liner Code that reads only those.
    if (!this.delegations.has(id)) this.delegations.set(id, delegatedTasks(out, call.title).slice(0, 1));
    const { goal, role } = this.delegations.get(id)![0] ?? { goal: "a task" };
    const hide = this.o.hide ?? String;
    // The call's end counts where the agent's own was never said, as when Stop ended them all.
    const state = cli.state === "running" ? status : cli.state;
    const steps = [...cli.steps.values()].map((x) => ({ ...x, title: hide(x.title), ...(x.path ? { path: this.rel(x.path) } : {}), ...(state !== "running" && x.status === "running" ? { status: "failed" as const } : {}) }));
    const report = state === "running" || !cli.report ? undefined : hide(cli.report);
    const agent: NonNullable<ToolUpdate["agent"]> = {
      // Its job is what it goes by, where it says one; an older one has a name and its task's first words.
      ...(cli.title ? { name: hide(cli.title) } : { name: roleName(role), task: goal.length > 80 ? `${goal.slice(0, 79)}…` : goal }),
      brief: goal,
      ...(this.showsChats ? { chat: this.pid } : {}),
      // The session is in it as well: two of them in one thread count their agents from 1 each.
      taskId: `${this.session}#${cli.id}`,
      steps,
      // None while it works: with one, its row would outlive the turn, as one in the background does, where this ends without its last word.
      ...(state !== "running" ? { state } : {}),
      // Said when there is none too: a row keeps what an update leaves out.
      now: state === "running" && cli.now ? hide(cli.now) : undefined,
      ...(cli.tools ? { tools: cli.tools } : {}),
      ...(cli.tokens ? { tokens: cli.tokens } : {}),
      ...(report ? { report } : {}),
    };
    // One you stopped didn't fail: its state says how it ended.
    sink.tool({ key: `${id}#0`, tool: "delegate_task", toolKind: "task", title: agent.task ? `${agent.name}: ${agent.task}` : agent.name, input: goal, ...(state === "failed" && report ? { output: report } : {}), status: state === "stopped" ? "done" : state, agent });
  }

  /** What one of Liner Code Cli's agents was told and said, with what it writes right now. */
  async agentChat(taskId: string, from: number) {
    const { sessionId, agent } = agentAt(taskId);
    if (!this.showsChats || !this.session || sessionId !== this.session) return undefined;
    return saidChat(await this.request(AGENT_CHAT, { sessionId, agent, from }, AGENT_CHAT_MS).catch(() => undefined), (k) => KIND[k] ?? "other");
  }

  /** Stops one of Liner Code Cli's agents: the main one hears that you did, and the others go on. No other ACP agent can. */
  async stopAgent(taskId: string) {
    const { sessionId, agent } = agentAt(taskId);
    if (!this.session || sessionId !== this.session) return false;
    const said = await this.request(STOP_AGENT, { sessionId, agent }, STOP_ONE_MS).catch(() => undefined);
    return said?.stopped === true;
  }

  /** Gives Liner Code Cli's main agent a message at its next step. One it doesn't take goes as the next message (Runtime.send). */
  private async steerCli(text: string, files: string[] = []) {
    const took = this.steered;
    if (!took || !this.session || this.signal?.aborted) return false;
    const said = this.o.chat ? inertSlashes(this.chatNames(text), false) : text;
    // Counted from here on: the turn's end may be read before this goes on.
    took.push(text);
    const r = await this.request(STEER, { sessionId: this.session, prompt: [{ type: "text", text: said }, ...this.pictures(files)] }, STOP_ONE_MS).catch(() => undefined);
    if (r?.steered === true) return true;
    took.splice(took.indexOf(text), 1);
    return false;
  }

  /** Your images as they are, where the agent takes them; every file is named in the text either way. */
  private pictures(files: string[]) {
    if (!this.images) return [];
    return files.flatMap((f) => {
      const image = imagePart(f, 20 * 1024 * 1024);
      return image ? [{ type: "image", mimeType: image.mimeType, data: image.bytes.toString("base64") }] : [];
    });
  }

  /** A delegation's tasks as agent rows: running while the call runs, then each as Hermes says it went. */
  private delegated(call: ToolCall, out: string, status: "running" | "done" | "failed", sink: TurnSink) {
    const id = call.toolCallId;
    // Its tasks are named in its first words; its last words are the results, which name them only by number.
    if (!this.delegations.has(id) || (status === "running" && out)) {
      const tasks = delegatedTasks(out, call.title);
      if (tasks.length || !this.delegations.has(id)) this.delegations.set(id, tasks.length ? tasks : [{ goal: "a task" }]);
    }
    const tasks = this.delegations.get(id)!;
    const results = status === "running" ? null : delegateResults(out);
    // Sent to the background: the live log of each agent, where its dispatch names one (Hermes's live_transcripts).
    const logs = status === "done" && !results ? this.liveLogs(out) : null;
    tasks.forEach((t, i) => {
      const r = results?.find((x) => x.index === i);
      const name = roleName(r?.role ?? t.role);
      // No taskId: Hermes can't stop or steer one task alone over ACP.
      const agent: NonNullable<ToolUpdate["agent"]> = { name, task: t.goal.length > 80 ? `${t.goal.slice(0, 79)}…` : t.goal, brief: t.goal, steps: [] };
      let rowStatus = status;
      if (r) {
        if (r.model) agent.model = `${this.pid}:${r.model}`;
        agent.steps = r.tools.map((tool) => ({ title: tool, toolKind: "other", status: "done" }));
        agent.tools = r.tools.length || undefined;
        agent.report = r.summary ?? r.error;
        rowStatus = r.status === "completed" ? "done" : r.status === "interrupted" ? "done" : "failed";
        if (r.status === "interrupted") agent.state = "stopped";
      } else if (status !== "running") {
        // No results to read: it failed whole, or went to the background. Hermes then answers with what they found in a turn of
        // its own, after this one (AcpSession.own): the row says where to look, rather than "working" for good.
        if (status === "failed") agent.report = out.trim() || undefined;
        else if (logs?.[i]) (agent.background = true), (agent.state = "running");
        else (agent.background = true), (agent.report = DETACHED_ROW);
      }
      sink.tool({ key: `${id}#${i}`, tool: "delegate_task", toolKind: "task", title: `${name}: ${agent.task}`, input: t.goal, status: rowStatus, agent });
      if (!r && status === "done" && logs?.[i]) this.follow(`${id}#${i}`, logs[i]!, agent, `${name}: ${agent.task}`, t.goal, sink);
    });
  }

  /**
    The live logs a dispatch to the background names, one per task (Hermes's live_transcripts), each only where it should be:
    a task-<n>.log under the agent's own cache/delegation/live, once links are followed. Null when it names none.
  */
  private liveLogs(out: string): (string | undefined)[] | null {
    let paths: unknown;
    try {
      paths = (JSON.parse(out) as { live_transcripts?: unknown }).live_transcripts;
    } catch {
      return null;
    }
    if (!Array.isArray(paths)) return null;
    const env = this.o.env ?? {};
    let root: string;
    try {
      root = realpathSync(join(env.HERMES_HOME || join(env.HOME || homedir(), ".hermes"), "cache", "delegation", "live"));
    } catch {
      return null;
    }
    return paths.map((p) => {
      if (typeof p !== "string" || !/[\\/]task-\d+\.log$/.test(p)) return undefined;
      try {
        const real = realpathSync(p);
        return real.startsWith(root + sep) ? real : undefined;
      } catch {
        return undefined;
      }
    });
  }

  /**
    Follows one agent's live log onto its row (readLiveLog), every LIVE_LOG.everyMs while it grows, past the turn that sent it
    (the runtime takes an agent's row after its turn has ended): its steps, its thoughts, what it's doing now, then how it
    ended and its last words as its report. Ends with the agent, with the session, or after LIVE_LOG.maxMs.
  */
  private follow(key: string, path: string, base: NonNullable<ToolUpdate["agent"]>, title: string, input: string, sink: TurnSink) {
    if (this.follows.has(key)) return;
    const since = Date.now();
    let size = -1;
    let busy = false;
    // What its row last said, for the word it ends on when the session closes before its log says it ended.
    let last: NonNullable<ToolUpdate["agent"]> = base;
    const stop = () => {
      clearInterval(this.follows.get(key)?.timer);
      this.follows.delete(key);
    };
    const look = async () => {
      if (busy) return;
      busy = true;
      try {
        if (Date.now() - since > LIVE_LOG.maxMs) return stop();
        const now = (await stat(path)).size;
        if (now === size) return;
        size = now;
        // Only its end when it's long: each line is cut short, so a whole megabyte is a very long run.
        const f = await openReal(path, constants.O_RDONLY);
        let text: string;
        try {
          const from = Math.max(0, now - 1024 * 1024);
          const buf = Buffer.alloc(now - from);
          await f.read(buf, 0, buf.length, from);
          text = buf.toString("utf8");
        } finally {
          await f.close();
        }
        if (!this.follows.has(key)) return;
        const log = readLiveLog(text);
        const agent: NonNullable<ToolUpdate["agent"]> = { ...base, steps: log.steps.slice(-40), tools: log.tools || undefined, now: log.now, state: log.end ?? "running", ...(log.end ? { report: log.said ?? log.error ?? base.report } : {}) };
        last = agent;
        sink.tool({ key, tool: "delegate_task", toolKind: "task", title, input, status: "done", agent });
        if (log.end) stop();
      } catch {
        // Not there yet, or gone: looked at again next time, till the most it's followed.
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => void look(), LIVE_LOG.everyMs);
    timer.unref?.();
    // The session closed with it still at work: its process, and the agents it sent, are ended, so its row says it stopped
    // rather than working for good (and counting in agentsAtWork), as Claude Code's agents do when theirs closes (endRuns).
    const end = () => {
      stop();
      const steps = (last.steps ?? []).map((x) => (x.status === "running" ? { ...x, status: "failed" as const } : x));
      sink.tool({ key, tool: "delegate_task", toolKind: "task", title, input, status: "done", agent: { ...last, steps, now: undefined, state: "stopped" } });
    };
    this.follows.set(key, { timer, end });
    void look();
  }

  /** What you sent that the agent never got, as Stop came while it was starting: it goes in front of your next message, once (unsent.ts). */
  private unsent: string | undefined;
  async turn(text: string, sink: TurnSink, signal: AbortSignal, files: string[] = [], said: TurnText = {}) {
    // Your own words in it, but for a command, which nothing goes in front of and which is no word to keep.
    const own = said.own !== undefined && !/^\s*\//.test(text) ? said.own : undefined;
    this.unsent = besides(this.unsent, this.pid === "antigravity" && own !== undefined ? inertSlashes(own) : own);
    let went = false;
    try {
      await this.go(withUnsent(own !== undefined ? this.unsent : undefined, text), sink, signal, files, () => {
        went = true;
        if (own !== undefined) this.unsent = undefined;
      });
    } catch (e) {
      // It gets the conversation so far, which has the message it never got: that isn't carried as well.
      if (e instanceof ResumeFailed) this.unsent = undefined;
      throw e;
    } finally {
      // Kept as words alone: agy runs a command found anywhere in a prompt, and this one was stopped.
      if (!went && signal.aborted && own !== undefined) this.unsent = moreUnsent(this.unsent, this.pid === "antigravity" ? inertSlashes(own) : own);
    }
  }

  /** The turn itself (turn). `went`: called as its prompt goes to the agent; not at all when Stop comes first. */
  private async go(text: string, sink: TurnSink, signal: AbortSignal, files: string[], went: () => void) {
    // Below Full each step has to reach Liner Code as an ask; with your settings putting saved approvals back, one OpenCode saved
    // would go by itself, so the turn doesn't run rather than seem to hold a level it can't.
    if (this.opencode && this.o.access !== "full" && opencodeSavedOn(this.o.cwd, this.o.env)) throw new Error(OPENCODE_SAVED_ON);
    // Nor does a command with a shell line in it at Read only: OpenCode runs that line as it reads the command, with no ask to refuse.
    const slash = this.opencode && (this.o.access === "read" || this.o.side || this.o.scan) ? slashOf(text) : undefined;
    const line = slash && shellLineIn(slash, opencodeRead(this.o.cwd, this.o.env));
    if (slash && line) return sink.notice(runsByItself(slash.name, line));
    // Stop reaches an agent that's still starting too: one that never answers would hold the turn for good.
    const stopped = new Promise<void>((r) => (signal.aborted ? r() : signal.addEventListener("abort", () => r(), { once: true })));
    const tool = this.ownTool();
    if (tool && !signal.aborted) {
      await Promise.race([askToTrust(tool, this.o, sink, signal), stopped]);
      if (signal.aborted) return;
      // Its process reads the project's files as it starts: one started the other way starts again, on the same session.
      const now = this.ownNow();
      if (this.child && now.held !== this.holding.held && (now.some || this.holding.some)) await Promise.race([this.close(), stopped]);
      if (signal.aborted) return;
    }
    if (!this.child && !this.gating) this.boot();
    await Promise.race([this.booting, stopped]);
    // Stopped while the agent was starting: nothing was asked of it yet. A session it couldn't load is said
    // on the next turn instead, so that one still gets the conversation so far.
    if (signal.aborted) return;
    // Looked at again before each message: a server of somebody else's may have come up since the last. That agy is ended, so the
    // next message starts one on folders laid down anew.
    const held = this.laidHeld().catch(async (e) => {
      await this.close();
      if (e instanceof Unheld) this.forget();
      throw e;
    });
    held.catch(() => {});
    await Promise.race([held, stopped]);
    if (signal.aborted) return;
    // Read only holds an agent that asks about every step here, or has a read-only mode to be put in. Any other does what it doesn't ask
    // about (Hermes, a command it finds harmless), so that is said before it does anything.
    if (this.o.access === "read" && !this.o.chat && !this.holdsRead && !this.modes.read) sink.notice(`${this.called} has no read-only mode and decides by itself which steps to ask about, so Read only stops only what it asks for.`, undefined, { once: true });
    if (this.lasting !== undefined && this.o.access !== "full") {
      sink.notice(`${this.called} took a yes that lasts for “${short(this.lasting, 80)}” at Full access, so it may not ask about steps like it now.`);
      this.lasting = undefined;
    }
    // What it said while it started describes its settings (a model, a thinking level, connections it hasn't): once a session.
    for (const note of this.notes.splice(0)) sink.notice(note, undefined, { once: true });
    // A Liner Security scan keeps the tool off the web and from sending agents of its own where the tool lets it be (OpenOptions.scan):
    // only OpenCode does here. Any other ACP agent runs the scan with them, and the person is told, once a session.
    if (this.o.scan && !this.opencode) sink.notice(`${this.called} can't be kept off the web or from sending agents of its own, so this scan runs with them.`, undefined, { once: true });
    sink.effortNow?.(this.effortGap());
    if (!this.session) throw new Error("The agent didn't open a session.");
    sink.session(this.keptId(this.session));
    this.toldSession = true;
    if (this.lost) {
      const lost = this.lost;
      this.lost = undefined;
      // A new session knows nothing, so the soul goes again with the conversation so far.
      this.soulSent = false;
      throw new ResumeFailed(`${this.called} couldn't load its session ${lost}.`);
    }
    this.dropOwn();
    this.sink = sink;
    this.signal = signal;
    this.anew();
    this.reached.clear();
    this.refused = 0;
    this.readRefused = false;
    this.saidNo = false;
    this.kept.clear();
    this.spoken = "";
    this.unsure = undefined;
    // A call is only asked about in its turn.
    this.calls.clear();
    this.touched.clear();
    this.steps.clear();
    this.putBack = 0;
    this.shown.clear();
    this.terms.clear();
    this.delegations.clear();
    this.cliAgents.clear();
    this.heard = Date.now();
    // An agent that hasn't finished cancelling 15 seconds after Stop is stopped itself, and the turn
    // ends as stopped; the next turn starts it again on the same session.
    let late: NodeJS.Timeout | undefined;
    let answered = false;
    let giveUp = () => {};
    const gaveUp = new Promise<null>((r) => (giveUp = () => r(null)));
    const cancel = () => {
      // Once: a turn already being ended can be stopped by you as well, and a second wait would outlive this turn.
      // Not once its prompt has answered: there's nothing left to cancel, and the wait would close a process that did stop.
      this.halted = true;
      if (late || answered) return;
      this.send({ method: "session/cancel", params: { sessionId: this.session } });
      late = setTimeout(() => {
        this.close();
        giveUp();
      }, CANCEL_MS);
    };
    signal.addEventListener("abort", cancel, { once: true });
    let cut = "";
    if (this.opencode || this.known.endsWork || (this.o.chat && this.known.chats))
      this.cut = (why) => {
        cut ||= why;
        cancel();
      };
    // A prompt that goes quiet, with nothing open that would explain it (AcpSpec.quietMs), ends the turn.
    // Before that, a minute (AcpSpec.hintMs) with no new word, only its retries' lines at most, says so once, with Stop beside it:
    // agy retries a plain 429 for minutes, saying only that it does.
    this.progress = Date.now();
    this.news = this.newsDone = 0;
    this.line = "";
    let hinted = false;
    const { quietMs, hintMs } = this.known;
    const quiet = quietMs || hintMs
      ? setInterval(() => {
          const open = this.asking > 0 || [...this.calls.values()].some((c) => c.status === "pending" || c.status === "in_progress");
          if (hintMs && !hinted && !open && Date.now() - this.progress >= hintMs) {
            hinted = true;
            sink.notice(`${this.called} hasn't said anything new for ${spell(hintMs)}: it may be retrying a busy or used-up API, which it can do for minutes. Stop ends the turn.`, undefined, { stop: true });
          }
          if (quietMs && !open && Date.now() - this.heard >= quietMs) this.cut?.(`${this.called} said nothing for ${spell(quietMs)} with nothing running, so Liner Code stopped it. Your next message starts it again where it was.`);
        }, Math.min(30_000, Math.max(50, Math.min(quietMs || Infinity, hintMs || Infinity) / 4)))
      : undefined;
    try {
      // A mode it didn't switch to goes again, and the agent's own mode is said to be off if it still won't,
      // as a switch away from it can fail partway.
      // A switch back from the turn before, still on its way (modeSaid), is waited for rather than another sent. Each switch here is
      // waited for SWITCH_MS at most, as update's are: an agent that never answers one held your message on Starting until Stop.
      // Not answered in time, the turn goes on, the mode still wanted, and says so.
      const bounded = <T,>(p: Promise<T>) => {
        let timer: NodeJS.Timeout | undefined;
        return Promise.race([p, new Promise<"late">((r) => (timer = setTimeout(() => r("late"), SWITCH_MS)))]).finally(() => clearTimeout(timer));
      };
      let slow = false;
      if (this.putting) {
        const putting = this.putting;
        slow = (await Promise.race([bounded(putting), stopped])) === "late";
        if (signal.aborted) return;
        if (slow && this.putting === putting) this.putting = undefined;
      }
      if (this.wanted && !slow) {
        const mode = this.wanted;
        // The level's mode it left by itself, being put back now (modeSaid), while it is still the one the level needs.
        const back = this.drifted === mode && mode === this.neededMode() ? mode : undefined;
        const own = this.levelModes(this.o.access).length ? this.levels?.[this.o.access] : undefined;
        const result = await Promise.race([bounded(own ? this.toLevel(this.o.access).then((ok) => !ok) : this.setMode(mode).then(() => false, () => true)), stopped]);
        if (signal.aborted) return;
        slow = result === "late";
        const missed = result === true;
        for (const note of this.notes.splice(0)) sink.notice(note, undefined, { once: true });
        sink.effortNow?.(this.effortGap());
        if (back && result === false) sink.notice(`${this.called} left its “${back}” mode by itself, so Liner Code put it back, as ${ACCESS_NAMES[this.o.access]} needs.`);
        if (missed)
          sink.notice(
            own && this.o.access !== "read"
              ? `${this.called} didn't switch to its “${own}” mode, so its own settings decide what it asks you about.`
              : mode === this.modes.read || this.o.access === "read"
                ? `${this.called} didn't switch to its read-only mode: what it wants to change still comes to you.`
                : `${this.called} didn't leave its read-only mode, so it may only plan.`,
          );
      }
      if (slow) sink.notice(`${this.called} didn't answer a switch of its mode in time, so this turn goes on without it${this.o.access === "read" ? ": what it wants to change still comes to you" : ""}. Liner Code asks again next turn.`);
      // The model is told which of the person's connections it doesn't have, and why, when that changes; with Antigravity's
      // system prompt it heard that, and its level, as the session opened, and hears of a change of either here.
      // A /compact goes alone: with its soul in front (the first message of a process, a resumed session's too) the agent took it
      // for words to the model. What else was to be said waits for the next turn.
      const compacting = COMPACT.test(text);
      const heldNow = JSON.stringify(this.held());
      const heldNote = !compacting && heldNow !== this.toldHeld ? this.heldModelNote() || (this.toldHeld ? "(The person's own connections are in this session now.)" : "") : "";
      if (!compacting) this.toldHeld = heldNow;
      // The level, in one line, at the first turn of each process (a start, a resume, a load) and after every change: never in
      // agy's system prompt, which it keeps from the session's first start whatever a resume sends.
      // Not in a bot's chat, whose words say what it may do.
      const levelNow = !compacting && !this.o.chat && this.system && this.o.access !== this.told ? `(${levelNote(this.o.access, this.server)})` : "";
      if (!compacting) this.told = this.o.access;
      // Its tools' names, with the level at the first turn of each process: the name is new in each (AcpSpec.tagged).
      const nameNow = !compacting && !this.o.chat && this.known.tagged && this.o.mcp && this.server !== this.toldName ? `(${namesNote(this.server)})` : "";
      if (!compacting) this.toldName = this.server;
      // A sentence kept for this turn names Liner Code's server only as SERVER_NOW: the name is the process's now running, put in here.
      const refusedNote = !compacting && this.refusedLast ? `(${this.refusedLast.replaceAll(SERVER_NOW, this.server)})` : "";
      if (!compacting) this.refusedLast = "";
      const endedNote = !compacting && this.endedLast ? `(${this.endedLast})` : "";
      if (!compacting) this.endedLast = "";
      // agy runs a command it knows found anywhere in a prompt: a "/word" in what Liner Code writes in front of your message (a
      // refused step quoting one, say) is kept a word (inertSlashes). Your own message is left as you wrote it.
      const words = !compacting && this.opencode && this.holding.held && !this.worded ? projectWordsFor(this.o.cwd, ["AGENTS.md", "CLAUDE.md"]) : undefined;
      const notes = [this.o.soul && !this.soulSent ? this.o.soul : "", words ?? "", heldNote, levelNow, nameNow, refusedNote, endedNote].map((n) => (n && this.pid === "antigravity" ? inertSlashes(n) : n));
      // In a bot's chat every word is only a word: another bot or a customer may have written it.
      const mine = this.o.chat ? inertSlashes(this.chatNames(text), false) : text;
      const said = compacting ? text.trim() : [...notes, mine].filter(Boolean).join("\n\n");
      if (!compacting) this.soulSent = this.worded = true;
      const images = this.pictures(files);
      const session = this.session;
      const since = Date.now();
      if (session && this.opencode) PROMPTED.set(session, since);
      // What of its own is already running (its MCP servers, its language server): anything else marked at the end is the turn's.
      if (this.known.endsWork) this.resident = await markedPids(this.mark);
      let r: Json | null = null;
      const steered: string[] = [];
      try {
        // Stopped while the look above ran (or cut): the prompt isn't sent at all. Sent after its session/cancel, the agent
        // would take it as a new turn and work it through, with nobody running it (seen: Stop then waited out the prompt).
        if (signal.aborted || cut) throw new Stopped();
        went();
        // Not into a /compact: it does no work that a message could be about.
        if (this.steer && !compacting) {
          this.steered = steered;
          sink.steersNow?.();
        }
        r = await Promise.race([this.request("session/prompt", { sessionId: this.session, prompt: [{ type: "text", text: said }, ...images] }), gaveUp]).catch((e) => {
          if (cut) return null;
          throw e;
        });
      } catch (e) {
        if (!(e instanceof Stopped)) throw e;
      } finally {
        // The prompt has answered (or was given up on), so the wait for a cancel is over: left running, it closed the process
        // while the turn's end below still read its use (`opencode export`, up to OPENCODE_USAGE_MS) or ended its work, and
        // the next turn had to start it again, with a session it might not load.
        answered = true;
        clearTimeout(late);
        this.steered = undefined;
        // Messages it took that Stop kept its model from reading: the chat shows them, so they go in front of your next one.
        const unread = Number(saidByCli(r).unread) || 0;
        for (const text of unread > 0 ? steered.slice(-unread) : []) this.unsent = moreUnsent(this.unsent, text);
        // However the prompt ended (done, stopped, failed), its use is said once: before the turn is handed back, or after it for one you stopped.
        // OpenCode's result carries only its last step's tokens, and a stopped one's none: the turn's come from its own store.
        const result = () => {
          const usage = r?.usage as { totalTokens?: number; inputTokens?: number; outputTokens?: number; thoughtTokens?: number | null; cachedReadTokens?: number | null } | undefined;
          if (usage) {
            // ACP leaves open whether inputTokens counts cache reads: most agents do, OpenCode doesn't (Kun: acp-event-mapper.ts, applyPromptResult).
            // Liner's input is the uncached part, so reads come off it unless the numbers show they were never in it.
            const input = usage.inputTokens ?? 0, output = usage.outputTokens ?? 0, reads = usage.cachedReadTokens ?? 0;
            const total = usage.totalTokens ?? input + output;
            const excludes = reads > input || total >= input + output + (usage.thoughtTokens ?? 0) + reads;
            const now = { input: excludes ? input : Math.max(0, input - reads), output, reads };
            if (this.pid === "hermes") {
              const was = this.counted;
              this.counted = { ...now };
              this.o.onHermesCounted?.({ ...this.counted });
              // Counters that went down started again (its gateway did): what they say is all this turn's.
              if (was && now.input >= was.input && now.output >= was.output && now.reads >= was.reads) Object.assign(now, { input: now.input - was.input, output: now.output - was.output, reads: now.reads - was.reads });
            }
            sink.usage({ inputTokens: now.input, outputTokens: now.output, cacheReadTokens: now.reads });
          }
        };
        // A turn you stopped isn't held for it, Stop before the read or during it: its count follows when OpenCode has said it
        // (within OPENCODE_USAGE_MS, after which the read is ended, with the line in the log), and counts nothing from the
        // next prompt on, which may have gone meanwhile.
        const reading = this.opencode ? opencodeTurnUsage(this.cmd, session, since, { cwd: this.o.cwd, env: { ...this.o.env, ...(this.holding.held ? heldEnv(this.ownTool()) : {}) }, next: () => (session && (PROMPTED.get(session) ?? 0) > since ? PROMPTED.get(session) : undefined) }) : null;
        const counts = (real: Awaited<NonNullable<typeof reading>>) => (real ? sink.usage(real) : result());
        let onStop: (() => void) | undefined;
        const stopped = new Promise<"stopped">((r) => (signal.aborted ? r("stopped") : signal.addEventListener("abort", (onStop = () => r("stopped")), { once: true })));
        const first = reading ? await Promise.race([reading, stopped]) : null;
        if (onStop) signal.removeEventListener("abort", onStop);
        if (first === "stopped") void reading!.then(counts).catch((e) => console.error("[opencode] a stopped turn's count failed:", e));
        else counts(first);
        // What it started that is still at work ends with the turn (AcpSpec.endsWork), so nothing it began goes on unseen.
        if (this.known.endsWork) await this.endWork(sink, signal.aborted || Boolean(cut), r?.stopReason === "end_turn" && Boolean(this.known.waits?.()));
      }
      // A turn that was stopped ended before anything could come after words held as maybe its service's: they are said as they came.
      if (signal.aborted || cut || !r || r.stopReason === "cancelled") this.sureOf(sink);
      // An error, not a notice: this turn didn't do what was asked, and a routine's step mustn't read as done.
      if (cut && !signal.aborted) sink.error(cut);
      if (!r) return;
      // The agent ended the turn as cancelled with nobody pressing Stop (it was shutting down, or was stopped from elsewhere): what
      // it still had under way didn't finish, so those rows say stopped, where the turn's end would have read them as done. After a
      // no of Liner Code's the cancel is the agent taking it (OpenCode ends its turn on a refusal): that no was said already.
      if (r.stopReason === "cancelled" && !signal.aborted && !cut) {
        this.settleOpen(sink);
        if (!this.saidNo) sink.notice(`${this.called} cancelled this turn by itself before it finished.`);
      }
      // OpenCode's /compact ends with nothing said, and its count says only what the compaction itself used: the timeline says it was done.
      if (compacting && this.opencode && !signal.aborted && (r.stopReason === "end_turn" || r.stopReason === undefined)) {
        sink.notice("OpenCode compacted the conversation.", undefined, { compact: { state: "done", by: "person" } });
        // Its summary keeps the work, not what it was set up with: the soul, the level, its tools' names and the connections it
        // hasn't go again with the next message, as at the start of a session.
        this.soulSent = this.worded = false;
        this.told = undefined;
        this.toldName = undefined;
        this.toldHeld = "";
      }
      // A bot goes on with its backup where the tool's quota is used up, which only this says (bot-backup.ts).
      const failed = this.unsure as { said: string } | undefined;
      this.unsure = undefined;
      const service = this.known.serviceSaid;
      if (service && (this.o.chat || this.o.botWork) && (r.stopReason === "refusal" || (failed && service.out.test(failed.said)))) sink.limited(this.known.refusal!);
      else if (failed) sink.error(`${this.called} stopped on an error: ${short(scrub(failed.said.replace(service!.lead, "").trim(), this.o.env), 300)}`);
      else if (r.stopReason === "refusal") sink.notice(this.known.refusal ?? "The agent declined this one.");
      // agy ends a turn Google refused (a used-up quota, a rate limit: seen for a 429 RESOURCE_EXHAUSTED) as a normal one, with
      // only these words in its answer: said for what it most likely is, without reading its own logs for the reason.
      else if (!(this.o.chat || this.o.botWork) && this.known.failedWords?.test(this.spoken)) sink.notice(this.known.failed ?? "The agent stopped on an error.");
      if (r.stopReason === "max_tokens") sink.notice("The agent ran out of room in this turn.");
      // The agent's own cap on model requests in one turn: the turn ended there, not because the work was done.
      if (r.stopReason === "max_turn_requests") sink.notice("The agent ran out of steps in this turn.");
    } finally {
      // One that ended without an answer (agy went) has words it said to show for it all the same.
      this.sureOf(sink);
      clearTimeout(late);
      clearInterval(quiet);
      signal.removeEventListener("abort", cancel);
      for (const timer of this.later.values()) clearTimeout(timer);
      this.later.clear();
      this.cut = null;
      this.sink = null;
      this.signal = null;
      this.delegations.clear();
      this.cliAgents.clear();
      this.endedAt = Date.now();
    }
  }
  private soulSent = false;
  /** When it last said something new: not only a retry's line (the silence hint). */
  private progress = 0;
  /** How much of what it said this turn isn't its retry lines: the lines that ended (newsDone), and the one still coming (line). */
  private news = 0;
  private newsDone = 0;
  private line = "";

  /**
    The end of a turn of an agent whose background work Liner Code can't see through to its end (Antigravity: a command it sent
    to the background, a daemon, a subagent, a schedule or a swarm go on after its prompt has answered, calling the model or
    writing files with nothing on the timeline). Everything its process started carries this session's marker (RUN_ENV), even
    once it has left the tree (a command agy backgrounds, `nohup … &`, a double fork). Stopped, or with anything of that kind
    started, still open, or marked and new since the turn began, all of it ends here, children first, and is checked to be gone:
    the rows of what was still going say stopped, the timeline says what was ended (or, by command, what is still running), and
    so does the model's next turn, which starts agy again on the same session.
  */
  private async endWork(sink: TurnSink, stopped: boolean, waited: boolean) {
    const calls = [...this.calls.values()];
    const open = calls.filter((c) => c.status === "pending" || c.status === "in_progress");
    // What Liner Code refused never ran.
    // Nor did what agy turned down itself, and a bot's chat has none of these tools. What was started and the prompt waited for (`waited`) is done.
    const background = calls.filter((c) => !this.o.chat && !neverRan(c) && !this.kept.has(c.toolCallId) && !open.includes(c) && ((BACKGROUND.test(nameOf(c) ?? "") && !(waited && !stopped && c.status === "completed" && WAITED.test(nameOf(c) ?? ""))) || (c.rawInput as Json | undefined)?.IsDaemon === true));
    const pid = this.child?.pid;
    // Commands of the turn's that sent something off on its own (`&`, nohup, setsid, a fork): what of that is found by its marker
    // ends below; what isn't found can't be told from what ended, since one that closed every descriptor it was handed (so the
    // marker too) and left the session can't be found at all. So it's never said to be ended: it may still run, untracked.
    const detached = calls.filter((c) => !this.kept.has(c.toolCallId) && !open.includes(c) && DETACHES.test(commandOf(c)));
    const untracked = (found: Proc[]) => (found.length ? [] : detached.map((c) => short(commandOf(c), 80)));
    const warn = (cmds: string[]) => `${cmds.map((c) => `“${c}”`).join(", ")} sent something to the background that Liner Code can't find any more, so it may still be running where nobody sees it: Liner Code can't track or end it. Check for it yourself if it shouldn't be running.`;
    const heard = (cmds: string[]) => `Last turn ${cmds.map((c) => `“${c}”`).join(", ")} sent something to the background that Liner Code couldn't find to end: it may still be running, unseen. Don't start anything that outlives your turn; run what you need inside it and wait for it.`;
    // The cheap look first: with nothing new and nothing else to end, agy stays as it is.
    const now = await markedPids(this.mark);
    if (!stopped && !open.length && !background.length && [...now].every((p) => p === pid || this.resident.has(p))) {
      const lost = untracked([]);
      if (lost.length) (sink.notice(warn(lost)), (this.endedLast = heard(lost)));
      return;
    }
    const all = await marked(this.mark);
    // What the turn left: marked, not agy itself, not of its own (resident) as the turn began, and not one of the MCP servers it
    // was handed (Liner Code's, your connections) with what runs under it: agy starts those late after a resume, during the turn
    // (seen on 1.5.7), and they're the session's, not the turn's.
    const servers = this.ownServers(all, pid);
    const left = all.filter((p) => p.pid !== pid && !this.resident.has(p.pid) && !servers.has(p.pid));
    if (!stopped && !open.length && !background.length && !left.length) {
      const lost = untracked([]);
      if (lost.length) (sink.notice(warn(lost)), (this.endedLast = heard(lost)));
      return;
    }
    for (const c of [...open, ...background]) this.showCall({ ...c, status: "stopped" }, sink);
    // Each by what it is: a subagent, its schedule or swarm, a command by its command line.
    const said = (c: ToolCall) => {
      const name = nameOf(c) ?? "";
      if (/subagent/.test(name)) return "a subagent";
      if (name === "manage_task") return "";
      if (BACKGROUND.test(name)) return `its ${name}`;
      return commandOf(c) || this.titled(c.title ?? "a step");
    };
    const what = [
      ...background.map(said),
      ...open.map(said),
      ...left.filter((p) => !left.some((q) => q.pid === p.ppid)).map((p) => p.command),
    ].filter(Boolean);
    // A process running a call's own command is that call ("zsh -c sleep 6; touch x" for "sleep 6; touch x"): said once.
    const told = what.filter((w, i) => !what.some((v, j) => j !== i && v !== w && w.includes(v) && j < i)).map((w) => short(w, 80));
    const named = [...new Set(told)].slice(0, 4);
    // Commands in quotes, the rest as words ("a subagent", "its schedule").
    const list = named.length ? named.map((w) => (w === "a subagent" || w.startsWith("its ") ? w : `“${w}”`)).join(", ") : "what it started";
    // All that's marked, agy too, children first, and found again until none is left; then agy's own tree (Windows: taskkill /T,
    // all there is there, since no process's environment can be read).
    const still = await endAll(all, () => marked(this.mark), this.known.killAfterMs);
    this.close();
    const lost = untracked(left);
    const any = open.length + background.length + left.length > 0;
    const running = [...new Set(still.map((p) => short(p.command, 80)))].slice(0, 4).map((c) => `“${c}”`).join(", ");
    const lead = stopped ? "" : `${this.called} left ${list} going after its answer. `;
    if (still.length) sink.notice(`${lead}Liner Code ended ${this.called} and what it started, but this is still running: ${running}. End it yourself if it shouldn't be.`);
    // Nothing is said to run nowhere when a command sent off what can't be found.
    else if (!stopped) sink.notice(`${lead}Liner Code ended it with the turn${lost.length ? "" : ", so nothing runs where you can't see it"}. Your next message starts ${this.called} again where it was.`);
    else if (left.length || background.length) sink.notice(`Liner Code ended ${list} with ${this.called}.`);
    if (lost.length) sink.notice(warn(lost));
    if (any || still.length) this.endedLast = `When your last turn ended, ${list} ${named.length > 1 ? "were" : "was"} still going, and Liner Code ended ${named.length > 1 ? "them" : "it"}${still.length ? `, except ${running}, still running` : ""}: nothing runs past a turn here. Run what you need inside the turn and wait for it.`;
    if (lost.length) this.endedLast = [this.endedLast, heard(lost)].filter(Boolean).join(" ");
  }

  /**
    The MCP servers it was handed, as they run under it (agy itself, or what was already its own as the turn began, is the
    parent), with everything under them: by the command line it was handed each one with.
  */
  private ownServers(all: Proc[], agy?: number) {
    const lines = this.mcpServers().flatMap((x) => ("command" in x ? [x.args.length ? x.args.join(" ") : x.command] : []));
    const out = new Set<number>();
    for (const p of all) if ((p.ppid === agy || this.resident.has(p.ppid)) && lines.some((l) => p.command.includes(l))) out.add(p.pid);
    for (let grew = true; grew; ) {
      grew = false;
      for (const p of all) if (!out.has(p.pid) && out.has(p.ppid)) (out.add(p.pid), (grew = true));
    }
    return out;
  }

  // OpenCode has /compact before it lists its commands (available_commands_update comes after the session opens): without
  // this, a /compact as the first message of a process was taken for a tool without one, and Liner Code compacted instead.
  // An agent lists its commands only once its session is open (available_commands_update), so a process started again (after the
  // idle close, an app restart, a reopen for a new model) knows none at first, and /compact was taken for one without its own
  // What its earlier sessions in this folder listed answers at once; with nothing heard, it starts and waits for
  // the list (COMMANDS_WAIT_MS once its session is open), as after a session/load.
  canCompact(signal?: AbortSignal): boolean | Promise<boolean> {
    if (this.compactCommand || this.opencode) return true;
    if (this.listedCommands && this.child) return false;
    if (heardCommands(this.pid, this.o.cwd)?.some(isCompact)) return true;
    return this.commandsListed(signal);
  }
  /**
    Starts the agent and waits for its command list, or for Stop: the turn's Stop reaches this wait too, a start that hangs
    included. Stopped, it says yes: the turn it was asked for won't run, so nothing is compacted either way, where a no would
    have Liner Code drop the session and compact it itself.
  */
  private async commandsListed(signal?: AbortSignal) {
    if (signal?.aborted) return true;
    let onStop = () => {};
    const stopped = new Promise<"stopped">((r) => signal?.addEventListener("abort", (onStop = () => r("stopped")), { once: true }));
    try {
      try {
        if (!this.child && !this.gating) this.boot();
        // The start's own steps have their limits (HANDSHAKE_MS); this waits for no more than they do, or Stop.
        if ((await Promise.race([this.booting, stopped])) === "stopped") return true;
      } catch {
        return false;
      }
      if (!this.listedCommands) {
        let finish = () => {};
        const listed = new Promise<void>((done) => {
          const timer = setTimeout(() => finish(), COMMANDS_WAIT_MS);
          finish = () => {
            clearTimeout(timer);
            this.onListed.delete(finish);
            done();
          };
          this.onListed.add(finish);
        });
        const said = await Promise.race([listed, stopped]);
        finish();
        if (said === "stopped") return true;
      }
      return this.compactCommand;
    } finally {
      signal?.removeEventListener("abort", onStop);
    }
  }

  async update(o: Pick<OpenOptions, "model" | "effort" | "access" | "compactAt">) {
    // A change of level that hands the agent other connections reopens it: ACP gives a session its servers as it starts or loads.
    // So does another place to compact, which it is told as it starts.
    const reopen = this.owed || o.model !== this.o.model || ("compactAt" in o && o.compactAt !== this.o.compactAt) || this.handed(o).length !== this.handed().length;
    const effort = o.effort !== this.o.effort && !reopen;
    const was = this.o.access;
    Object.assign(this.o, o);
    if (o.access !== was) this.levelMoved();
    // Waited on for an agent whose modes Liner Code knows: agy takes a prompt sent before a switch has landed at the level, or
    // thinking, it had (seen for both). Not for another: one slow to answer mustn't hold the turn (audit-review.test.ts).
    // Bounded (SWITCH_MS): an agy that never answers a switch held the next turn before it began, outside its Stop and quiet
    // watchdog. Not landed in time, the session is reopened at the new level (false), and resumes.
    if (o.access !== was && !reopen && this.child && this.session) {
      const switching = this.toMode(o.access, was);
      if (this.levels && !(await landed(switching))) return false;
    }
    if (effort && this.child && this.session) {
      // Not back at its own in place: opened again, resuming, rather than said to be done while it stays at the level picked before.
      const at = this.toEffort(o.effort).catch(() => Boolean(o.effort));
      if (!(await landed(at)) || !(await at)) return false;
    }
    return !reopen;
  }

  /**
    The level changed: a mode it left by itself was the old level's to put back, not this one's (modeSaid). What the new level
    wants is switched to by toMode, and wanted again if that fails.
  */
  private levelMoved() {
    // A yes was for the level it was asked at: the same step asked about again is judged by this one.
    this.answers.clear();
    if (this.drifted && this.wanted === this.drifted) this.wanted = undefined;
    this.drifted = undefined;
  }

  /** Puts the agent's own mode where the level wants it: its own for an agent Liner Code knows, else in or out of its read-only one. */
  private async toMode(access: Access, was: Access) {
    if (this.levelModes(access).length) {
      if (!(await this.toLevel(access))) this.wanted = this.levelModes(access)[0];
      return;
    }
    // Into Read only or out of it: the agent's own mode goes with it, or it would go on planning (or editing) as it was.
    if ((access === "read") === (was === "read")) return;
    const mode = access === "read" ? this.modes.read : this.modes.work;
    if (mode) await this.setMode(mode).catch(() => {});
  }

  /**
    The access level changed while a turn may be under way: Liner Code's own answers read it at once (they read this.o), and the
    agent's mode is switched now, waited on. False where the turn can't be held to it: a level below Full for an agent that runs
    the person's connections without asking, while it has them (the runtime then stops the turn; the next opens without them).
    One that hands it more connections is taken at once and reopens for the next turn (owes).
  */
  async setAccess(access: Access) {
    if (access === this.o.access) return true;
    // What the project's own files started ends now, where the new level holds them: the process that runs them is ended.
    const runs = this.child && !this.holding.held && this.holding.some && this.ownNow(access).held;
    const had = this.handed().length;
    const will = this.handed({ access }).length;
    const was = this.o.access;
    this.o.access = access;
    this.levelMoved();
    if (this.child && this.session) {
      const switching = this.toMode(access, was);
      // Not landed in time (SWITCH_MS): the turn can't be held to the level, so the runtime stops it, and the next opens at it.
      if (this.levels && !(await landed(switching))) return `${this.called} didn't switch to this level's mode in time`;
    }
    if (runs) return `${this.called} started this project's own files at the level before`;
    if (will < had) return `${this.called} was given your connections as this turn started, and runs their tools without asking`;
    if (will > had) this.owed = true;
    return true;
  }
  /** It took a change it can only make whole by reopening: the runtime keeps asking until it does. */
  owes() {
    return this.owed;
  }
  private owed = false;

  /**
    Nothing would end or be lost with its process now (ProviderSession.settled). Only an agent whose work ends with each turn
    (AcpSpec.endsWork: Antigravity), since only that one's background work Liner Code can find: everything it starts carries its
    marker, and what's left when a turn ends is ended then (endWork). So between turns, with its session one it resumes or loads,
    nothing it said it would tell the next turn (endedLast, refusedLast, notes, unsent), and nothing marked beside itself and the servers
    it was handed, it's settled. Any other ACP agent (OpenCode, Hermes, Cursor, Grok, one you added) runs its commands in its own
    process group, beside language servers and the like, and nothing says which of those a close would cut short: those have no
    `settled` at all (constructor), so the runtime gives them no idle timer.
  */
  settled?: () => Promise<boolean>;
  private async settledNow() {
    const idle = () => !this.sink && !this.own && !this.gating && !this.asking && !this.pending.size;
    if (!this.known.endsWork || !this.session || this.lost || !(this.canResume || this.canLoad) || this.endedLast || this.refusedLast || this.unsent !== undefined || this.notes.length || !idle()) return false;
    const child = this.child;
    // Its process is gone already (a turn's end ended it): its session loads in the next one.
    if (!child) return true;
    const all = await marked(this.mark);
    // The agent carries its own marker: a look that didn't find it found nothing it can be trusted on.
    if (!all.some((p) => p.pid === child.pid)) return false;
    const servers = this.ownServers(all, child.pid);
    return this.child === child && idle() && all.every((p) => p.pid === child.pid || this.resident.has(p.pid) || servers.has(p.pid));
  }

  /**
    Closing a session ends its agent's process and everything marked as its own (exec.ts Mark), whatever was in flight: a turn,
    a start (a start still at its version gate never spawns, epoch; one past it has its process here, `child`, to end), a
    command it left in the background. The marker is the process's own (spawnAt), so a process started after this close is
    never taken for this one's. The promise is for whoever must wait (the engine quitting): it settles once all of it is gone.
    Every ACP tool shares this: its process group (killTree), what is below its process though it left the group (OpenCode's
    `opencode serve` and its pty helper, which outlived a close as pid 1's while frozen), read before anything is ended, and
    whatever else carries its marker, where `ps` reads environments. A frozen one is ended too, by endAll's SIGKILL.
  */
  close(): Promise<void> {
    this.dropOwn();
    this.tools?.close();
    for (const f of [...this.follows.values()]) f.end();
    this.follows.clear();
    const child = this.child;
    this.child = null;
    // One still being checked before it starts doesn't start.
    this.epoch++;
    // Its tree, read first (CLOSE_LOOK_MS at most: a slow look never holds the close), since once it goes what it started is pid 1's.
    const up = child && child.exitCode === null && child.signalCode === null && child.pid && process.platform !== "win32";
    let timer: NodeJS.Timeout | undefined;
    const tree = up ? Promise.race([processes().then((all) => below(all, child.pid!), () => []), new Promise<Proc[]>((r) => (timer = setTimeout(() => r([]), CLOSE_LOOK_MS)))]).finally(() => clearTimeout(timer)) : Promise.resolve([]);
    const ended = tree.then((left) => {
      if (child) {
        child.stdin.end();
        killTree(child);
      }
      // What left its group; what is still in it goes with the group as well, and is asked twice, harmlessly.
      return endAll(left, undefined, this.known.killAfterMs).then(() => undefined, () => undefined);
    });
    // Every process this session started since it was last closed, one that ended by itself included: each one's marker, looked
    // for once its tree is read, so nothing of it is ended before that.
    const marks = this.marks.splice(0);
    this.mark = { value: this.mark.value };
    return Promise.all([
      ended,
      ...marks.map((mark) =>
        tree
          .then(() => marked(mark))
          .then((left) => endAll(left, () => marked(mark), this.known.killAfterMs))
          .then(() => undefined, () => undefined)
          // The marker goes with the process that held it, once nothing holds it.
          .finally(() => mark.file && rmSync(mark.file, { force: true })),
      ),
    ]).then(() => undefined);
  }
}

/**
  `liner` and the connections as ACP's session/new takes them: a command with its environment, or an
  address with its headers, which only an agent whose mcpCapabilities say http takes. One that is `piped` is told only the name of `liner`,
  whose messages come and go as PIPE notifications.
*/
const PIPE = "_liner-code/mcp" as const;
type AcpMcp = { name: string; command: string; args: string[]; env: { name: string; value: string }[] } | { type: "http"; name: string; url: string; headers: { name: string; value: string }[] } | { type: typeof PIPE; name: string };
export function acpMcp(o: Pick<OpenOptions, "mcp" | "mcpName">, connections: Connection[] = [], http = false, piped = false): AcpMcp[] {
  const pairs = (r: Record<string, string>) => Object.entries(r).map(([name, value]) => ({ name, value }));
  const m = o.mcp;
  return [
    ...(m ? [piped ? { type: PIPE, name: o.mcpName ?? "liner" } : { name: o.mcpName ?? "liner", command: m.command, args: m.args, env: pairs(m.env) }] : []),
    ...connections.flatMap((c): AcpMcp[] => {
      // Never in `liner`'s place, whose tools go by themselves (as claude.ts and codex-server.ts keep it), nor where an agent that
      // joins a server's name and a tool's with _ makes one of them: `liner_design`'s `show`. What isn't a letter, digit or - reads as _.
      const name = c.name.replace(/^liner(?![a-zA-Z0-9-])/, "liner-addon");
      return c.stdio ? [{ name, command: c.stdio.command, args: c.stdio.args, env: pairs(c.stdio.env) }] : c.http && http ? [{ type: "http", name, url: c.http.url, headers: pairs(c.http.headers) }] : [];
    }),
  ];
}

/**
  Each tool's commands, as its last session listed them, and as its last session in each folder did (a project's own
  commands, .opencode/command): what the composer offers, with no throwaway session opened for it (acpProvider, commands).
*/
const HEARD = new Map<string, CommandInfo[]>();
const HEARD_IN = new Map<string, CommandInfo[]>();
const heard = (id: string, cwd: string, commands: CommandInfo[]) => (HEARD.set(id, commands), HEARD_IN.set(`${id}\0${cwd}`, commands));
/** What a tool's sessions said of its commands, in this folder first. */
export const heardCommands = (id: string, cwd: string) => HEARD_IN.get(`${id}\0${cwd}`) ?? HEARD.get(id);

/** What a request its sender took back is answered with (ACP's request cancellation). */
const CANCELLED = -32800;
/** A request Liner Code has no answer for: JSON-RPC's "method not found", which agents treat apart from a failure. */
class Unknown extends Error {}
/** A turn stopped before its prompt went: nothing to wait for. */
class Stopped extends Error {}
/** A request of the start the agent didn't answer in its time (HANDSHAKE_MS). */
class Unanswered extends Error {}
/** A failed request's `or`, unless it went unanswered: that ends the start, as an agent that won't answer one won't answer the next. */
function unanswered<T = undefined>(e: unknown, or?: T): T {
  if (e instanceof Unanswered) throw e;
  return or as T;
}

/** How long each request of an ACP agent's start (initialize, session/new, load, resume) is waited for. Not a prompt's. */
export let HANDSHAKE_MS = 90_000;
/** For tests: a shorter wait. */
export const setHandshakeMs = (ms: number) => void (HANDSHAKE_MS = ms);
/** How long an agent has to say whether it stopped one of its own (stopAgent). */
const STOP_ONE_MS = 10_000;
/** How long /compact waits, once a new process's session is open, for the commands it lists (canCompact). */
export let COMMANDS_WAIT_MS = 2000;
/** For tests: a shorter wait. */
export const setCommandsWaitMs = (ms: number) => void (COMMANDS_WAIT_MS = ms);

/** How long Stop waits for an ACP agent to finish cancelling before its process is stopped. */
export let CANCEL_MS = 15_000;
/** For tests: a shorter wait. */
export const setCancelMs = (ms: number) => void (CANCEL_MS = ms);

function commandOf(call: ToolCall) {
  const raw = call.rawInput as Json | undefined;
  if (raw && typeof raw.command === "string") return raw.command;
  if (raw && Array.isArray(raw.command)) return argvLine(raw.command);
  return call.kind === "execute" ? (call.title ?? "") : "";
}

/**
  The words of a command that only reads, as far as they can be told: each word and a flag's value,
  quotes off, as the shell splits them, so a quoted space stays in its path. A $ inside single quotes
  is a character (a grep for "end of line"), so it doesn't count, and so is one in double quotes that
  stands for itself (`grep "TODO$"`, literalDollars).
*/
export function commandWords(command: string, platform = process.platform) {
  // What's quoted is no pattern and no brace: in a word with one anywhere, its * ? [ ] { } go escaped, and its backslashes too,
  // so that a backslash there is an escape (leaves, secretFile). In a word with none only its backslashes do: a search's own
  // (`grep '\.\./'`) is no way up. Not on Windows, where a backslash is a path's.
  const words = shellWords(unwrapped(command)).map((w) => {
    const pattern = platform !== "win32" && /[*?[{]/.test(w);
    return w.replace(new RegExp(QUOTES, "g"), (_, single?: string, double?: string) => {
      const text = single !== undefined ? single.replace(/\$/g, "") : literalDollars(doubled(double!));
      return pattern ? text.replace(/[\\*?[\]{}]/g, "\\$&") : platform !== "win32" ? text.replace(/\\/g, "\\\\") : text;
    });
  });
  // A short flag's value may be glued to it, after any of its letters (`file -f/x/.ssh/id_rsa` prints every line of the key,
  // `grep -rf…`), so each tail of one is a word too (flagTails), and so is a long one's after `=`. The whole word is one as
  // well: after a `--` it's a path, and a Mac's cat and head stop reading flags at their first file (`cat x -k/id_rsa`, -k a
  // link). leaves counts only a word that names something, so a plain `-n` adds nothing. A cd's flags are left out, as
  // runWords takes the word after a cd for its folder: they take no value, and after its `--` the folder may start with -.
  const out: string[] = [];
  let cd: "" | "flags" | "ended" = "";
  for (const w of words) {
    if (cd === "flags" && w.startsWith("-")) {
      if (w === "--") cd = "ended";
      continue;
    }
    cd = CHDIR.has(w.toLowerCase()) ? "flags" : "";
    const word = literalDollars(w);
    out.push(...(w.startsWith("-") ? new Set([word, word.replace(/^-[^=]*=/, ""), ...(/^-[^-]/.test(word) ? flagTails(word) : [])]) : [w]));
  }
  // An empty word (`grep -r "" a`) names no place, and taken as the folder it runs in, a search would walk all of it.
  return out.filter(Boolean);
}

/** Double-quoted text as the shell hands it over: there a backslash escapes only \ " $ and a backtick. */
const doubled = (text: string) => text.replace(/\\([\\"$`])/g, "$1");

/**
  Each tail of a short flag after its first letter (`-rf/x` is `f/x` and `/x`), none starting inside a backslash's escape. Not
  a last `/` alone, as of a search glued to its flag (`grep -e/api/`): / is no file a reader reads.
*/
function flagTails(flag: string) {
  const out: string[] = [];
  for (let i = 2; i < flag.length; i++) {
    if (!/^\/+$/.test(flag.slice(i))) out.push(flag.slice(i));
    if (flag[i] === "\\") i++;
  }
  return out;
}

/**
  Whether a command has a search told to follow the links it finds in the folders it walks: grep's -R (GNU's follows every
  link), -S (a Mac's) or --dereference-recursive (by any start of its name getopt takes), rg's -L or --follow, and diff's -r
  or --recursive. What it reads
  is then wherever those links lead, not only the folders it names, so outsideWord walks them (followedOut).
*/
export function followsLinks(command: string) {
  return commandParts(command).some((part) => {
    const [name = "", ...args] = shellWords(part).map((w) => w.replace(/["']/g, ""));
    const program = name.split(/[\\/]/).pop()!.toLowerCase();
    if (/^[ef]?grep$/.test(program)) return args.some((w) => /^-[^-]*[RS]/.test(w) || (w.length >= 5 && "--dereference-recursive".startsWith(w)));
    // A Mac's diff -r follows a link to a folder, and with -N prints all of every file it finds there.
    if (program === "diff") return args.some((w) => /^-[^-]*r/.test(w) || (w.length >= 5 && "--recursive".startsWith(w)));
    return program === "rg" && args.some((w) => /^-[^-]*L/.test(w) || w === "--follow");
  });
}

/**
  A command's parts, split on ; && || | & and new lines where the shell splits them: never inside quotes or after a backslash,
  as onlyReads sets them aside, so a search's quoted `^|x` doesn't cut it off from a flag after it.
*/
export function commandParts(command: string) {
  const quoted: string[] = [];
  const bare = unwrapped(command).replace(new RegExp(String.raw`${QUOTES}|\\[\s\S]`, "g"), (m) => `\u0000${quoted.push(m) - 1}\u0000`);
  return bare.split(/&&|\|\||;|\||&|[\r\n]/).map((part) => part.replace(/\u0000(\d+)\u0000/g, (_, i: string) => quoted[Number(i)]).trim());
}

/**
  Whether every part of a command only lists names: ls without -R (or --recursive by any start of it), find with -maxdepth
  0 or 1, tree -L 1, stat, file, cd and pwd, and head, tail or wc on what's piped to them (`ls ../ | head -20`), naming no file. A folder it names shows what's in
  it by name, never its contents, so at Auto one under home goes as `ls ../other` does in Claude Code's auto mode
  (readableOutside's `names`).
*/
export function listsNames(command: string) {
  const parts = commandParts(command).filter(Boolean);
  return parts.length > 0 && parts.every((part) => {
    const [name = "", ...args] = shellWords(part).map((w) => w.replace(/["']/g, ""));
    const program = name.split(/[\\/]/).pop()!.toLowerCase();
    if (program === "ls") return !args.some((w) => /^-[^-]*R/.test(w) || (w.length >= 3 && "--recursive".startsWith(w)));
    if (["head", "tail", "wc"].includes(program)) return args.every((w) => /^-|^\d+$/.test(w));
    // find and tree one level down list what ls does; deeper, they're a recursive listing, as ls -R is. What they may not run
    // or write is onlyReads's.
    if (program === "find") return args.some((w, i) => w === "-maxdepth" && /^[01]$/.test(args[i + 1] ?? ""));
    if (program === "tree") return args.some((w, i) => (w === "-L" && args[i + 1] === "1") || w === "-L1");
    return ["stat", "file", "cd", "pwd"].includes(program);
  });
}

/**
  Whether every part of a command that only reads reads just what it names (or what's piped to it), never the folder it runs in as
  a whole: cat, head, tail, wc, nl, stat, file, echo, sed, a grep that doesn't recurse, and what only lists names (listsNames).
  A recursive grep, rg, find, tree, ls -R and git read their folder with none named, so where they run is what they read.
*/
export function readsNamed(command: string) {
  const parts = commandParts(command).filter(Boolean);
  return parts.length > 0 && parts.every((part) => {
    if (listsNames(part)) return true;
    const [name = "", ...args] = shellWords(part).map((w) => w.replace(/["']/g, ""));
    const program = name.split(/[\\/]/).pop()!.toLowerCase();
    // -r, -R and -d recurse (by any start of --recursive, --dereference-recursive or --directories), however they're grouped.
    if (/^[ef]?grep$/.test(program)) return !args.some((w) => /^-[^-]*[rRd]/.test(w) || /^--(?:r|de|di)/.test(w));
    return ["cat", "head", "tail", "wc", "nl", "stat", "file", "echo", "sed", "pwd"].includes(program);
  });
}

/** What Liner Code knows of one agent's ACP, from its AcpSpec: an agent you added gets none of it. */
type ServiceSaid = { out: RegExp; wrong: RegExp; lead: RegExp };
type Known = {
  /** The name it has in the app. */
  label?: string;
  levels?: Partial<Record<Access, string>>;
  unasked?: boolean;
  /** Its program, checked before every start (AcpSpec.min): the path to run, or why not, thrown. */
  gate?: (env: NodeJS.ProcessEnv) => Promise<string>;
  /** What this session starts it with beside its command, known once the gate has read its version (liner-cli.ts sessionWords). */
  words?: () => string[];
  systemPrompt?: boolean;
  endsWork?: boolean;
  /** Its prompt answers only once its background work is done (AcpSpec.waitsFrom). */
  waits?: () => boolean;
  quietMs?: number;
  hintMs?: number;
  killAfterMs?: number;
  tagged?: boolean;
  noWrites?: boolean;
  /** The variable that tells it where to compact (AcpSpec.compacts). */
  compacts?: string;
  refusal?: string;
  /** The words it ends a failed turn with, as if it were done, and what the timeline says then. */
  failedWords?: RegExp;
  failed?: string;
  serviceSaid?: ServiceSaid;
  noModel?: (model: string) => string;
  detaches?: boolean;
  /** The person's own sessions run on settings of Liner Code's (AcpSpec.ownFrom): whether its program can, and the look at it before the first. */
  own?: { can: () => boolean; look?: (path: string, o: OpenOptions) => Promise<void> };
  /** A bot can run on it: its chat and its work run on folders laid down for them (AcpSpec.botsFrom, agy-chat.ts). */
  bots?: boolean;
  /** Its own program holds a bot's chat to the bot's tools (AcpSpec.chats, liner-cli.ts). */
  chats?: boolean;
  /** The program its gate last passed takes connections at an address without saying so (AcpSpec.httpFrom). */
  httpUnsaid?: () => boolean;
};

/** agy's line for a call to the model it's trying again ("⚠ API error (attempt 2): Error 429, …"): no news. */
const RETRY = /(?:⚠\s*)?API error \(attempt \d+\)[^\n]*/g;
/** How much of some text isn't a retry's line: its characters other than spaces, once those lines are taken out. */
const unretried = (text: string) => text.replace(RETRY, "").replace(/\s+/g, "").length;
/** A duration as the timeline says it: "a minute", "15 minutes", "40 seconds". */
const spell = (ms: number) => {
  const [n, unit] = ms >= 60_000 ? [Math.round(ms / 60_000), "minute"] : [Math.max(1, Math.round(ms / 1000)), "second"];
  return n === 1 ? `a ${unit}` : `${n} ${unit}s`;
};
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/**
  A command line that sends something off on its own, past the command: a lone `&` (not `&&`, `2>&1` or `&>`), nohup, setsid,
  disown, a daemon, a fork, a detached child, a detached screen or tmux, at, launchctl, systemd-run. Only a sign: what it sent
  off is ended when its marker finds it (endWork), and said to be untracked when nothing does.
*/
const DETACHES = /(?<![&>|<\d])&(?![&>\d])|\bnohup\b|\bsetsid\b|\bdisown\b|\bdaemon(?:ize)?\b|\bfork\b|detached\s*:\s*true|\.unref\(|\bscreen\s+-[a-zA-Z]*d|\btmux\s+new(?:-session)?\b[^;|&]*\s-d\b|\bstart-stop-daemon\b|\bat\s+now\b|\blaunchctl\s+(?:load|submit|bootstrap)\b|\bsystemd-run\b/;
/** Antigravity's tools whose work goes on after their call: its subagents, a swarm, a schedule, its tasks. */
const BACKGROUND = /^(?:invoke_subagent|define_subagent|manage_subagents|swarm|schedule|manage_task)$/;
/** Those its prompt waits for from the version that does (AcpSpec.waitsFrom): not a swarm, which nobody has looked at. */
const WAITED = /^(?:invoke_subagent|define_subagent|manage_subagents|schedule|manage_task)$/;
/** What Antigravity puts before an argument it shows cut to its end. */
const CUT_MARK = "[Earlier output truncated]";
/** Each agent's base model ids, as its sessions list them ("gemini-3.8-flash"), for reading `agy models` (agyModels). */
const FAMILIES = new Map<string, string[]>();
/** Listeners told when an ACP session observes thought_level options for a specific model, so models.json caches them. */
const EFFORT_LISTENERS = new Set<(provider: ProviderId, modelId: string, efforts: EffortInfo[]) => void>();
export function onAcpEfforts(fn: (provider: ProviderId, modelId: string, efforts: EffortInfo[]) => void) {
  EFFORT_LISTENERS.add(fn);
  return () => { EFFORT_LISTENERS.delete(fn); };
}
/** Listeners told when an ACP session advertises updated slash commands via available_commands_update. */
const COMMAND_LISTENERS = new Set<(provider: ProviderId, cwd: string, commands: CommandInfo[]) => void>();
export function onAcpCommands(fn: (provider: ProviderId, cwd: string, commands: CommandInfo[]) => void) {
  COMMAND_LISTENERS.add(fn);
  return () => { COMMAND_LISTENERS.delete(fn); };
}

/**
  What a session's access level lets through, as the model is told it (Antigravity's system prompt, and a line when it
  changes): what will be refused is said up front, since agy ends its turn when Liner Code says no and the model never hears why.
*/
export function levelNote(access: Access, server = "liner") {
  const level = {
    read: `Liner Code holds this session to Read only: read files and answer. Editing or writing a file, a command that changes anything, and tools of servers other than ${server} are refused, and a refusal ends your turn, so don't try them: say what you would change instead.`,
    ask: `Liner Code asks the person before each file edit and each command (${ACCESS_NAMES.ask}). A step they refuse ends your turn.`,
    edits: `File edits inside the project go ahead; Liner Code asks the person before commands (${ACCESS_NAMES.edits}).`,
    auto: "File edits inside the project and routine commands go ahead; Liner Code asks the person about the rest (Auto).",
    review: "Liner Code's Reviewer decides each step you'd ask about (Reviewer decides).",
    full: "File edits and commands go ahead without asking (Full access).",
  }[access];
  return `Access level now: ${level} This holds until you're told of another.`;
}

/** Where a sentence kept for a later turn names Liner Code's server: replaced by the name of the process running then (turn). */
const SERVER_NOW = "\u0000liner-server\u0000";
/** A name for Liner Code's server that no server of the person's has (AcpSpec.tagged): `liner_` and six hex digits, new each time. */
const newServerName = () => `liner_${randomBytes(3).toString("hex")}`;

/**
  The names Liner Code's tools have in this process of the agent's (AcpSpec.tagged), in the conversation at its first turn, as its
  level is: they change each time it starts, and its system prompt, which it keeps across a resume, names none.
*/
export function namesNote(server: string) {
  return `Liner Code's tools are on the MCP server ${server} now: call each as mcp_${server}_<tool>, for example mcp_${server}_design_show and mcp_${server}_server_start. That name is new each time the agent starts; a tool under any other liner_ name, one from before included, isn't Liner Code's.`;
}

/**
  What holds for an agent whose background work Liner Code ends with each turn (AcpSpec.endsWork), for its whole session: in
  its system prompt. agy asks nothing before a schedule or a swarm, so this is where it hears that none outlives a turn.
*/
export function standingNote(bin: string, server = "liner") {
  return [
    `Nothing outlives your turn here. When it ends, Liner Code ends everything ${bin} started: scheduled tasks (schedule), swarms, subagents (invoke_subagent), commands left in the background, and daemons (IsDaemon), so their work would stop unseen and unreported. Liner Code does this because the person can only see, and stop, what happens inside a turn.`,
    `So run what you need inside the turn and wait for it to finish. For a dev server, use ${server}'s server_start (mcp_${server}_server_start${server.includes("<tag>") ? ", <tag> as the conversation last named it" : ""}), which Liner Code keeps running between turns and shows in the person's Browser; don't start one from a command.`,
  ].join(" ");
}

export type AcpSpec = {
  label: string;
  cmd: string[];
  /** What installs it, or its package and its maker's script, of which the computer decides (install.ts). */
  install?: string | Install;
  login: string;
  env?: Record<string, string>;
  added?: ProviderInfo["added"];
  detail?: string;
  /** The agent's own mode for each access level (AcpSession.levelModes), for an agent whose modes Liner Code knows. */
  modes?: Partial<Record<Access, string>>;
  /**
    The first version a bot can run on (agy-chat.ts): its chat is held to the bot's own tools from there on. An agent without it has
    no way to have its own tools taken off, so it opens no bot's chat.
  */
  botsFrom?: string;
  /** It may be Liner Code Cli, whose own program holds a bot's chat (liner-cli.ts): which one it is, its --version says before each chat. */
  chats?: boolean;
  /** The first version the person's own sessions run on settings of Liner Code's, so the access level alone decides (agy-chat.ts layOwn); an older one runs on theirs. */
  ownFrom?: string;
  /** The first version whose ACP Liner Code drives: an older one, or another program of the same name, isn't taken for it. */
  min?: string;
  /**
    The first version that takes MCP servers at an address though its mcpCapabilities don't say so: they're handed to it only at
    Full access (AcpSession.takesHttp). Read from the version its gate (`min`) passed, so only an agent with a gate has it.
  */
  httpFrom?: string;
  /**
    Its sign-in and models from a command of its own that opens no session (Antigravity: `agy models`). Such an agent is asked
    no throwaway session at all, since each would stay in the person's history: its commands come from its own sessions.
  */
  listed?: (path: string, env: NodeJS.ProcessEnv, families?: string[]) => Promise<{ signedIn?: boolean; models: ModelInfo[] }>;
  /** It calls tools of the MCP servers it's handed without asking (AcpSession.handed): the person's connections come only at Full. */
  unasked?: boolean;
  /** Liner Code's instructions go in its system prompt where it says it takes them (Antigravity's _meta.antigravity.systemPrompt). */
  systemPrompt?: boolean;
  /** What it starts may go on after its prompt answers (AcpSession.endWork): ended with the turn, and with Stop. */
  endsWork?: boolean;
  /**
    The first version whose prompt answers only once its subagents, timers and background commands are done, but for daemons: from there on
    one that ended by itself left none of them going (AcpSession.endWork).
  */
  waitsFrom?: string;
  /** A prompt it leaves this long with nothing open ends the turn. */
  quietMs?: number;
  /** A prompt with nothing new from it this long says so on the timeline, once, with Stop beside it. */
  hintMs?: number;
  /** How long what it started gets to end when asked (SIGTERM) before it's ended for good (SIGKILL): exec.ts endAll's 2 s unless set. */
  killAfterMs?: number;
  /**
    Liner Code's server goes to it under a name of its own, liner_<tag>, made new each time its process starts and kept nowhere
    (AcpSession.server): agy lets an MCP server of the person's own config take the place of one it's handed over ACP by the same
    name, so `liner`, or any name kept from an earlier session, could be theirs.
  */
  tagged?: boolean;
  /** Liner Code doesn't offer to write files for it, so it keeps to its own edits with their diffs. */
  noWrites?: boolean;
  /** The variable that tells it where to compact a long conversation by itself, in tokens (OpenOptions.compactAt): it stands over nothing of the person's while none is picked. */
  compacts?: string;
  /** What a `refusal` stop means for it, as the timeline says it. */
  refusal?: string;
  /** The words it ends a turn that failed with, as though it were done, and what the timeline says then. */
  failedWords?: RegExp;
  failed?: string;
  /** A piece of its answer that is, whole, its service's no: a used-up quota (`out`), and any other error (`wrong`, said without its `lead`). Kept out of what a bot says. */
  serviceSaid?: ServiceSaid;
  /** What's said when the model you picked isn't one it will run. */
  noModel?: (model: string) => string;
  /**
    Its agents run past the turn that sent them, and what they find comes back in a turn it starts by itself (Hermes's
    delegate_task, which always dispatches to the background over ACP, its gateway then answering in a turn of its own): that
    turn's updates, which come with no prompt of Liner Code's open, are offered to the runtime as one (OpenOptions.wake).
  */
  detaches?: boolean;
};

/**
  Shorter waits for a dev run (--dev) only, so a check can see the quiet watchdog and the silence hint without waiting a quarter of
  an hour: LINER_DEV_QUIET_MS and LINER_DEV_HINT_MS, in milliseconds, for every tool whose spec has them (main.ts reads them).
*/
const DEV_WAITS: { quietMs?: number; hintMs?: number } = {};
export function devWaits(env: NodeJS.ProcessEnv) {
  const ms = (v: string | undefined) => (v && Number(v) > 0 ? Number(v) : undefined);
  DEV_WAITS.quietMs = ms(env.LINER_DEV_QUIET_MS);
  DEV_WAITS.hintMs = ms(env.LINER_DEV_HINT_MS);
}

/** What a program's --version said, by the file as it is now: checked again when it changes (another build put in its place). */
const GATES = new Map<string, { version?: string; why?: string }>();
/** What says the file at `path` is still the same program; the path alone where it can't be read, which is asked every time. */
export function programKey(path: string) {
  try {
    const real = realpathSync(path);
    const st = statSync(real);
    return `${real}|${st.ino}|${st.size}|${st.mtimeMs}|${st.ctimeMs}`;
  } catch {
    return path;
  }
}
/**
  toolGate for the file at `path`, kept by the file's identity, size and times: its change time (ctime) too, which a file put in
  its place can't set back the way it can its modification time, so a swap of the same size with its mtime restored is checked
  again. The file isn't hashed: agy is some 230 MB.
*/
export async function checkGate(path: string, env: NodeJS.ProcessEnv, min: string, label: string, bin: string) {
  const key = programKey(path);
  const had = GATES.get(key);
  if (had) return had;
  const said = await run(path, ["--version"], { env, timeout: 8000 });
  const gate = toolGate(`${said.stdout}\n${said.stderr}`, said.code, min, label, bin);
  if (key !== path) GATES.set(key, gate);
  return gate;
}

/**
  What a `<bin> --version` says about the tool: its version, or why this isn't one Liner Code drives. An editor's launcher
  (VS Code's way, which the Antigravity editor's `antigravity`, and the `agy` it once made, follow) answers with its version,
  a commit and the architecture, each on a line of its own; a build older than `min` has no ACP to talk over.
*/
export function toolGate(said: string, code: number | null, min: string, label: string, bin: string): { version?: string; why?: string } {
  const lines = noEscapes(said).trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const line = lines.find((l) => /\d+\.\d+\.\d+/.test(l));
  const version = line?.slice(0, 80);
  if (lines.some((l) => /^[0-9a-f]{40}$/.test(l))) return { version, why: `The ${bin} here is an editor's launcher, not ${label}. Install ${label} to use it here.` };
  const v = /(\d+)\.(\d+)\.(\d+)/.exec(line ?? "");
  if (code !== 0 || !v) return { why: `${bin} didn't say which version it is, so it can't be told apart from another program of that name.` };
  const want = min.split(".").map(Number);
  const has = v.slice(1, 4).map(Number);
  const i = has.findIndex((n, k) => n !== want[k]);
  if (i >= 0 && has[i] < want[i]) return { version, why: `${label} ${v[0]} has no ACP for Liner Code to talk over: it needs ${min} or later. Update it, then look again.` };
  return { version };
}

/** Whether a version line ("agy 1.5.22") says `min` or later; false for one that says no version. */
export function versionAtLeast(said: string | undefined, min: string): boolean {
  const v = /(\d+)\.(\d+)\.(\d+)/.exec(said ?? "");
  if (!v) return false;
  const want = min.split(".").map(Number);
  const has = v.slice(1, 4).map(Number);
  const i = has.findIndex((n, k) => n !== want[k]);
  return i < 0 || has[i] > want[i];
}

/** How long what a tool's own list said (its sign-in and models, AcpSpec.listed) is kept: a look and the model ask after it share one. */
const LISTED_MS = 60_000;
/** How long a folder's throwaway ask for commands that failed or said none waits before it's asked again (acpProvider, commands). */
export let COMMANDS_AGAIN_MS = 10 * 60_000;
/** For tests: a shorter pause. */
export const setCommandsAgainMs = (ms: number) => void (COMMANDS_AGAIN_MS = ms);

/** The environment that keeps a tool from its project's own files (project-files.ts). */
const heldEnv = (tool: OwnTool | undefined) => (tool === "opencode" ? OPENCODE_HELD : tool === "hermes" ? HERMES_HELD : {});

/** The opencode program itself, not a runner that starts it. */
const ITSELF = /(^|[\\/])opencode(\.exe|\.cmd)?$/i;

/** A tool that speaks ACP: found by its command, its models and commands asked of a throwaway session. */
export function acpProvider(id: ProviderId, spec: AcpSpec): Provider {
  const { label, cmd } = spec;
  // OpenCode however it's started (an agent you added as `npx opencode-ai acp`), and last, so no variable of yours undoes it.
  const isOpenCode = cmd.some((word) => /opencode/i.test(word));
  const tool: OwnTool | undefined = isOpenCode ? "opencode" : id === "hermes" ? "hermes" : undefined;
  const own = { ...spec.env, ...(isOpenCode ? { OPENCODE_PERMISSION: opencodeAsks() } : {}) };
  const envOf = (env: NodeJS.ProcessEnv) => ({ ...env, ...own });
  let last: { key: string; at: number; said: Promise<{ signedIn?: boolean; models: ModelInfo[] }> } | undefined;
  /** Each folder's one throwaway session this run asks its commands of (commands), and when; an empty or failed one is asked again after COMMANDS_AGAIN_MS. */
  const asked = new Map<string, { at: number; empty: boolean; got: Promise<CommandInfo[]> }>();
  const listed = (path: string, env: NodeJS.ProcessEnv) => {
    const key = `${path}|${env.HOME ?? ""}`;
    if (!last || last.key !== key || Date.now() - last.at > LISTED_MS) last = { key, at: Date.now(), said: spec.listed!(path, env, FAMILIES.get(id)).catch(() => ({ models: [] })) };
    return last.said;
  };
  return {
    id,
    async detect(env) {
      const path = which(cmd[0], envOf(env));
      // OpenCode compacts on request however it's driven (its server's compact, its ACP /compact); another agent says so as its session opens (canCompact).
      const base = { id, label, adapter: true, login: spec.login, models: [{ id: "default", label: `${label} default`, description: `The model ${label} is set up with` }], modelsFrom: "builtin" as const, added: spec.added, supports: { approvals: true, resume: true, effort: false, plan: true, ...(isOpenCode ? { compact: true } : {}), ...(spec.botsFrom && !agyBotsHere() ? { bots: false as const } : {}) } };
      if (!path) {
        const install = typeof spec.install === "object" ? installOf(spec.install, envOf(env)) : spec.install;
        return { ...base, available: false, detail: typeof spec.install === "object" ? notInstalled(label, install) : `${label} isn't installed.`, install };
      }
      // A package runner (npx, uvx) reports its own version, not the agent's.
      const runner = /^(npx|uvx|bunx|pnpx)$/.test(cmd[0]);
      const detail = spec.detail ?? "Talks over the Agent Client Protocol";
      if (!spec.min) {
        const version = runner ? undefined : await versionOf(path, envOf(env));
        // Said only where it can: an agent you added runs no bot unless it says so (contracts runsBots).
        return { ...base, available: true, version, detail, supports: { ...base.supports, ...(spec.chats && versionAtLeast(linerCliVersion(version), LINER_CLI_BOTS_FROM) ? { bots: true, light: true, ...(versionAtLeast(linerCliVersion(version), LINER_CLI_ALONE_FROM) ? { alone: true } : {}) } : {}) } };
      }
      const gate = await checkGate(path, envOf(env), spec.min, label, cmd[0]);
      if (gate.why) return { ...base, available: false, version: gate.version, detail: gate.why };
      if (!spec.listed) return { ...base, available: true, version: gate.version, detail };
      // Asked of the tool itself, by a command that opens no session, never read from where it keeps its sign-in.
      const { signedIn, models } = await listed(path, envOf(env));
      const effort = models.some((m) => m.efforts?.length);
      // Its list is the tool's own, asked just now: no older answer kept on disk stands in for it.
      const listedNow = models.length ? { models: [base.models[0], ...models], modelsFrom: "cli" as const, modelsAt: Date.now() } : {};
      return { ...base, ...listedNow, available: true, version: gate.version, signedIn, supports: { ...base.supports, effort, ...(spec.botsFrom && (!versionAtLeast(gate.version, spec.botsFrom) || agyUnfit(programKey(path))) ? { bots: false as const } : {}) }, detail: signedIn === undefined ? `${detail}; it didn't say whether it's signed in` : detail };
    },
    models: async (env, scratch, signal) => {
      // OpenCode 2 lists each model's effort levels and price in its server's model list, which its ACP session doesn't carry: asked
      // there first when it is the opencode program itself; an older one, or an answer in another shape, falls back to the session.
      // Its version, from the gate's --version (kept while the program is the same file), says whether it has that list at all.
      if (isOpenCode && ITSELF.test(cmd[0])) {
        const path = which(cmd[0], envOf(env));
        const version = path && !signal?.aborted ? (await checkGate(path, envOf(env), spec.min ?? "0.0.0", label, cmd[0]).catch(() => null))?.version : undefined;
        const own = path && version ? await opencodeModels(path, { ...envOf(env), ...OPENCODE_HELD }, scratch, version, signal).catch(() => null) : null;
        if (own) return [{ id: "default", label: `${label} default`, description: `The model ${label} is set up with` }, ...own];
      }
      if (!spec.listed) return acpModels(cmd, label, { ...envOf(env), ...heldEnv(tool) }, scratch, signal);
      const path = which(cmd[0], envOf(env));
      const models = path ? (await listed(path, envOf(env))).models : [];
      return models.length ? [{ id: "default", label: `${label} default`, description: `The model ${label} is set up with` }, ...models] : [];
    },
    ...(isOpenCode && ITSELF.test(cmd[0]) ? { catalogue: async (env: NodeJS.ProcessEnv, scratch: string, services: string[], wanted?: Promise<readonly string[]>, signal?: AbortSignal) => {
      const path = which(cmd[0], envOf(env));
      const version = path && !signal?.aborted ? (await checkGate(path, envOf(env), spec.min ?? "0.0.0", label, cmd[0]).catch(() => null))?.version : undefined;
      return path && version ? opencodeCatalogue(path, { ...envOf(env), ...OPENCODE_HELD }, scratch, version, services, wanted, signal) : null;
    } } : {}),
    // Its commands as its own sessions said them. Each throwaway session opened in your project stays in the tool's history (and
    // starts it cold), so one is opened only while no session in that folder has said them, once a folder a run, and never for an
    // agent asked none. A folder never offers another's: ACP doesn't say which commands are the tool's own and which the
    // project's (.opencode/command), so none is shared. An ask that failed or said none (not signed in yet, too slow) may be
    // asked again after a pause.
    commands: async (env, cwd) => {
      if (spec.listed) return { commands: heardCommands(id, cwd) ?? [], skills: [] };
      const here = () => HEARD_IN.get(`${id}\0${cwd}`);
      const said = here();
      if (said) return { commands: said, skills: [] };
      let ask = asked.get(cwd);
      if (!ask || (ask.empty && Date.now() - ask.at >= COMMANDS_AGAIN_MS)) {
        const a: { at: number; empty: boolean; got: Promise<CommandInfo[]> } = { at: Date.now(), empty: false, got: Promise.resolve([]) };
        // Asked before any message: what the project itself brings waits for its trust here too (project-files.ts).
        a.got = acpCommands(cmd, { ...envOf(env), ...(tool && heldFor(cwd, "read") ? heldEnv(tool) : {}) }, cwd).then(
          (c) => ((a.empty = !c.length), (a.at = Date.now()), c),
          () => ((a.empty = true), (a.at = Date.now()), [] as CommandInfo[]),
        );
        asked.set(cwd, (ask = a));
      }
      const got = await ask.got;
      return { commands: here() ?? got, skills: [] };
    },
    agentChat: async (env, dir, taskId, from) => saidChat(await acpOnce(cmd, envOf(env), dir, AGENT_CHAT, { ...agentAt(taskId), from }, AGENT_CHAT_MS), (k) => KIND[k] ?? "other"),
    open: (o) => {
      if (o.bare && spec.botsFrom) throw new Error(AGY_NOT_BARE);
      const cant = `${label} can't be kept from tools of its own here, so no bot can run on it.`;
      if (o.chat && !(spec.chats || (spec.botsFrom && agyBotsHere()))) throw new Error(cant);
      if (o.chat && o.bare && spec.chats) throw new Error(`${label} can't write to customers yet. Pick another model.`);
      const env = envOf(o.env);
      // The program that runs is the one the gate passed, found again and checked again before each start.
      // The version the gate passed last, for what a version brings without saying so (AcpSpec.httpFrom).
      let ran: string | undefined;
      let words: string[] = [];
      const gate = spec.min
        ? async (e: NodeJS.ProcessEnv) => {
            const path = which(cmd[0], e);
            if (!path) throw new Error(`${label} isn't installed.`);
            const g = await checkGate(path, e, spec.min!, label, cmd[0]);
            if (g.why) throw new Error(g.why);
            if ((o.chat || o.botWork) && spec.botsFrom && !versionAtLeast(g.version, spec.botsFrom)) throw new Error(`A bot needs ${label} ${spec.botsFrom} or later. Update it, or give the bot another model.`);
            ran = g.version;
            // What this very program gives a bot's chat, looked at before the first one on it (agy-check.ts).
            if (o.chat) {
              const why = await lookAtAgy({ path, key: programKey(path), env: e, mcp: o.mcp, botTool: (name) => CHAT_TOOLS.includes(name), open: (cmd, look) => new AcpSession(look, cmd, spec.login, false, id, { ...known, gate: async () => cmd[0] }) });
              if (why) throw new Error(why);
            }
            return path;
          }
        : o.chat && spec.chats
          ? async (e: NodeJS.ProcessEnv) => {
              const path = which(cmd[0], e);
              if (!path) throw new Error(`${label} isn't installed.`);
              const version = linerCliVersion(await versionOf(path, e));
              if (!version) throw new Error(cant);
              if (!versionAtLeast(version, LINER_CLI_BOTS_FROM)) throw new Error(`A bot needs ${label} ${LINER_CLI_BOTS_FROM} or later. Update it, or give the bot another model.`);
              return path;
            }
          : spec.chats && sessionWords(o).length
            ? async (e: NodeJS.ProcessEnv) => {
                const path = which(cmd[0], e);
                if (!path) throw new Error(`${label} isn't installed.`);
                words = versionAtLeast(linerCliVersion(await versionOf(path, e)), LINER_CLI_TEAMS_FROM) ? sessionWords(o) : [];
                return path;
              }
            : undefined;
      const httpUnsaid = spec.httpFrom ? () => versionAtLeast(ran, spec.httpFrom!) : undefined;
      const held: Known["own"] = spec.ownFrom
        ? {
            can: () => agyBotsHere() && versionAtLeast(ran, spec.ownFrom!),
            look: async (path, now) => {
              const why = await (now.botWork ? lookAtWork : lookAtOwn)({ path, key: programKey(path), env: now.env, mcp: now.mcp, open: (cmd, look) => new AcpSession(look, cmd, spec.login, false, id, { ...known, gate: async () => cmd[0], own: { can: () => true } }) });
              if (why) throw new Error(why);
            },
          }
        : undefined;
      const known: Known = { label, own: held, bots: Boolean(spec.botsFrom), chats: spec.chats, httpUnsaid, levels: o.chat && spec.botsFrom ? CHAT_MODES : spec.modes, unasked: spec.unasked, gate, words: () => words, systemPrompt: spec.systemPrompt, endsWork: spec.endsWork, waits: spec.waitsFrom ? () => versionAtLeast(ran, spec.waitsFrom!) : undefined, quietMs: spec.quietMs && (DEV_WAITS.quietMs ?? spec.quietMs), hintMs: spec.hintMs && (DEV_WAITS.hintMs ?? spec.hintMs), killAfterMs: spec.killAfterMs, tagged: spec.tagged, noWrites: spec.noWrites, compacts: spec.compacts, refusal: spec.refusal, failedWords: spec.failedWords, failed: spec.failed, serviceSaid: spec.serviceSaid, noModel: spec.noModel, detaches: spec.detaches };
      return new AcpSession({ ...o, env: isOpenCode ? { ...env, ...opencodeEnv(o.cwd, env, Boolean(o.mcp), o.scan ? OPENCODE_SCAN_DENIED : []) } : env, dirs: isOpenCode ? [...(o.dirs ?? []), opencodeOutputs(o.env)] : o.dirs }, cmd, spec.login, isOpenCode, id, known);
    },
  };
}

/**
  Hermes's modes say which edits it asks about (acp_adapter/modes.py, 1.0.6): its default one asks about each, and Liner Code answers by
  the level. Its session keeps the one it was last put in, from another window too, and "accept_edits" or "dont_ask" edited files
  unasked at Manual and Read only. An older one without them is left as it is.
*/
const HERMES_MODES: AcpSpec["modes"] = Object.fromEntries(ACCESS.map((a) => [a, "default"]));
export const hermes: Provider = {
  ...acpProvider("hermes", { label: "Hermes", cmd: ["hermes", "acp"], install: "curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash", login: "hermes model", detaches: true, modes: HERMES_MODES }),
  // Its limits are in your own config, which Liner Code doesn't change: a sidekick's brief is cut to fit them instead.
  toolWait: (env) => hermesWait(env),
  // OpenCode Go's windows, when Hermes has a Go key: they count for its opencode-go models only. Its .env is
  // another tool's sign-in, so it isn't opened until you agree (Settings.readGoKey).
  async limits(env, _scratch, o) {
    if (!o?.readGoKey) return null;
    const key = hermesGoKey(env);
    const windows = key ? await goUsage([key]) : null;
    return windows && { plan: "OpenCode Go", windows, models: "opencode-go" };
  },
};
const opencodeAcp = acpProvider("opencode", { label: "OpenCode", cmd: ["opencode", "acp"], install: { npm: "opencode-ai", script: "curl -fsSL https://opencode.ai/install | bash", dir: ".opencode/bin", then: "opencode auth login", npmFirst: true }, login: "opencode auth login" });
export const opencode: Provider = {
  ...opencodeAcp,
  // Runs on a shared `opencode serve` V2 HTTP/SSE daemon (opencode-server.ts) so sessions and native subagents share one process; falls back to ACP on older binaries.
  open: (o) => openOpenCodeServer(o, opencodeAcp.open),
  // A bot's chat needs that server: an OpenCode that hasn't it, or one told to go over ACP, isn't offered for bots.
  async detect(env) {
    const d = await opencodeAcp.detect(env);
    return d.available && (env.LINER_OPENCODE_ACP === "1" || (d.version !== undefined && !opencodeApiIn(d.version))) ? { ...d, supports: { ...d.supports, bots: false } } : d;
  },
  // OpenCode Go's windows, when it signed in with a Go key; Zen and the rest have none to show. Its auth.json and
  // database are another tool's sign-in, so neither is opened until you agree (Settings.readGoKey).
  async limits(env, _scratch, o) {
    if (!o?.readGoKey) return null;
    const keys = goKeys(env);
    const windows = keys.length ? await goUsage(keys) : null;
    return windows && { plan: "Go", windows, models: "opencode-go" };
  },
};
export const cursor = acpProvider("cursor", { label: "Cursor", cmd: ["cursor-agent", "acp"], install: "curl https://cursor.com/install -fsS | bash", login: "cursor-agent login" });
// Grok Build asks before each step the same way; Liner Code answers from the session's access.
export const grok = acpProvider("grok", { label: "Grok Build", cmd: ["grok", "agent", "stdio"], install: { npm: "@xai-official/grok", script: "curl -fsSL https://x.ai/cli/install.sh | bash", dir: ".grok/bin", npmFirst: true }, login: "grok login" });
/**
  Google's Antigravity CLI, whose ACP came in 1.5.0 (`agy acp`). Its own settings may start it in a mode that acts before
  Liner Code is asked, so each level puts it in a mode of its own: Read only plans, and Liner Code refuses what its plan mode
  still asks to do; every other level works in its default mode, which asks before edits and commands, and Liner Code
  answers by the level, its Reviewer at Auto, as for OpenCode. Its own auto mode would act with
  nothing to review: on an account it wrote plans outside the project unasked. What the person lets agy do by itself in their own
  terminal doesn't count: from 1.6.4 on a Mac a session runs on settings of Liner Code's that have every such step asked for
  (agy-chat.ts layOwn), its conversation where agy keeps it. It keeps its sign-in in the keychain, so
  whether it has one is asked of it (`agy models`). Liner Code's server goes to it with each session over ACP, as liner_<tag>, new in each process (it names the tools
  mcp_liner_<tag>_<tool>): nothing is written to its own MCP config (~/.gemini/config/mcp_config.json, which the Antigravity app reads
  too). The person's connections go only at Full, and only those that run as a command: it takes none by address. What it
  starts in the background (subagents, a schedule, a daemon) ends with the turn. It updates itself, so Liner Code doesn't.
*/
/** A bot's chat works in agy's default mode: its plan mode tells the model to plan, and holds nothing the chat's own folder doesn't. */
const CHAT_MODES: Partial<Record<Access, string>> = { read: "default" };
/** The first version whose ACP hears where to compact (AGY_CLI_AUTO_COMPACT_OVERRIDE): its own list of changes says so for 1.5.32, and seen on 1.6.4. Before, only its terminal did. */
export const AGY_COMPACT_FROM = "1.5.32";
/** Antigravity as Liner Code drives it, for a test to start from with shorter waits. */
export const ANTIGRAVITY: AcpSpec = {
  label: "Antigravity CLI",
  cmd: ["agy", "acp"],
  install: "curl -fsSL https://antigravity.google/cli/install.sh | bash",
  login: "agy acp --login",
  modes: { read: "plan", ask: "default", edits: "default", auto: "default", review: "default", full: "default" },
  // Its ACP came in 1.5.0, which serves only editors Google allowlisted (Zed), not a client that says it's Liner Code, as this one
  // does, and Liner Code won't pose as another editor.
  min: "1.5.1",
  botsFrom: AGY_BOTS_FROM,
  ownFrom: AGY_OWN_FROM,
  // It takes MCP servers at an address from 1.5.22, though its mcpCapabilities still don't say so: at Full, where it's handed
  // the person's connections at all, those at an address go too. Nothing says an older build takes them.
  httpFrom: "1.5.22",
  listed: agyModels,
  unasked: true,
  systemPrompt: true,
  endsWork: true,
  // Its own list of changes says so for 1.5.15, and seen on 1.6.4: a subagent's six seconds and a timer's twelve were waited out, and the
  // answer came after what they brought. Taken for left going, each was marked as stopped, the model was told its work had been ended, and agy started again.
  waitsFrom: "1.5.15",
  quietMs: 15 * 60_000,
  hintMs: 60_000,
  tagged: true,
  noWrites: true,
  compacts: "AGY_CLI_AUTO_COMPACT_OVERRIDE",
  // It stops a turn this way only when Google says the quota is used up.
  refusal: "Antigravity stopped: the quota for this period looks used up (that's how it reports one). See /usage in agy, or try again later.",
  // Seen on 1.5.6 for Google's 429 RESOURCE_EXHAUSTED (QUOTA_EXHAUSTED): an ordinary end, and only this in its answer.
  failedWords: /Agent execution terminated due to error/,
  failed: "Antigravity stopped on an error from Google that it didn't name: most often a used-up quota or a rate limit. See /usage in agy, or try again later.",
  // Seen on 1.6.4 with an API key, for a 429 with QUOTA_EXHAUSTED, for a 400 and a 403, and for an agent it couldn't make: a normal end,
  // each a piece of the answer of its own with nothing after it, where the model's words have their use after them. The third way to
  // say a quota is what 1.5.6 said for one on a Google account.
  serviceSaid: {
    out: /^\s*(?:⚠ You have exhausted your quota on this model\.|(?:⚠ )?Agent execution terminated due to error\.?)\s*$/,
    wrong: /^\s*⚠ (?:agent executor error|failed to construct executor): [^]+$/,
    lead: /^\s*⚠ (?:agent executor error: (?:generating and executing: )?)?/,
  },
  // What's said when the model isn't on this Google account.
  noModel: (model) => `Antigravity model '${model}' is unavailable for this Google account. Select an available model.`,
};
export const antigravity = acpProvider("antigravity", ANTIGRAVITY);
