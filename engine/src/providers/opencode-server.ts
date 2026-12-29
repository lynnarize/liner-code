/*
  OpenCode through a shared `opencode serve` HTTP + SSE daemon (V2 `/api/*`), for
  OpenCode 2. One daemon is pooled per binary + provider config so every session and every native
  subagent share a single process (~a few MB per worker instead of spawning a separate CLI process),
  with zero cold-start on subagents.

  Unlike `opencode acp`, where child sessions' permission requests are dropped, the daemon's
  `/api/event` SSE stream delivers `permission.asked`, `form.created`, tool calls, text and usage
  for both the parent session and every descendant subagent (`parentID`), so Liner Code enforces
  its access levels, `.env` and outside-project guards, and `guardDestructive` on every worker
  while letting OpenCode run native in-process subagents freely.

  Older OpenCode binaries that lack the V2 `/api/info` + `/api/session` HTTP API fall back to
  `opencode acp` cleanly on first open.
*/
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, parse, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { Access, AgentStep, ApprovalWhy, CallSize, ModelInfo, Question, ToolKind, Usage } from "../../../contracts/src/index.ts";
import { ACCESS_NAMES, compactChoices, isEndpoint, opencodeAt, opencodeFree } from "../../../contracts/src/index.ts";
import { linerTitle } from "../agent-tools.ts";
import { below, endAll, killTree, marked, markedPids, markFile, marking, processes, RUN_ENV, spawn, stillGit, tailLines, THREAD_ENV, which, type Mark, type Proc } from "../exec.ts";
import { GROUP_TOOL_NAMES } from "../bot-tools.ts";
import { OWN_CHAT_TOOL_NAMES } from "../bot-wake-tools.ts";
import { chatOnly } from "../bot-words.ts";
import { PAIR_ENV, SECURITY_ENV, SUBAGENT_ENV, SWARM_ENV, TOOLS } from "../liner-tools.ts";
import { USAGE_STATUS } from "../problems.ts";
import { STUCK_MS } from "../../../contracts/src/index.ts";
import { commandRisk, isDestructive, namesSecret, ruleFor } from "../risk.ts";
import { onlyReads } from "../reads.ts";
import { CANCEL_MS, namesKeys, checkoutOf, commandWords, followsLinks, fromFolder, gitInside, heardCommands, inFolder, jsonc, linerCall, listsNames, OPENCODE_NOTES, OPENCODE_SAVED_OFF, OPENCODE_SAVED_ON, OPENCODE_SCAN_DENIED, OPENCODE_UNASKED, opencodeFiles, opencodeOwn, opencodeRead, opencodeSavedOn, policiesIn, savedApprovalsOn, outsideWord, plainOutput, readableOutside, readsNamed, reachWhy, MISPLACED, RENAMED, runsFrom, runWords, secretFile, tempPlace } from "./acp.ts";
import { OPENCODE_LIST, opencodeApiIn, opencodeModelList } from "./models.ts";
import { cataloguedIn, plainModel, type Catalogued } from "./endpoint-levels.ts";
import { KEY_VAR, LINER_WAIT_SEC, lookedFor, ResumeFailed, RunnerExited, scrub, type ApprovalRequest, type OpenOptions, type ProviderSession, type ToolUpdate, type TurnSink, type TurnText } from "./types.ts";
import { besides, moreUnsent, withUnsent, within } from "./unsent.ts";
import { imageType } from "./attachments.ts";
import { picked } from "./picked.ts";
import { askToTrust, heldFor, OPENCODE_HELD, OPENCODE_STILL, ownFiles, ownPrint, projectWordsFor } from "./project-files.ts";

type Json = Record<string, unknown>;
type PermRule = { action: string; resource: string; effect: "allow" | "deny" | "ask" };
type ModelRef = { providerID: string; id: string; variant?: string };
type OpenCodeAgent = {
  id: string;
  key: string;
  title: string;
  status: "running" | "done" | "failed" | "stopped";
  createdAt: number;
  idleMisses: number;
  agent: NonNullable<ToolUpdate["agent"]>;
  steps: AgentStep[];
  stepAt: Map<string, number>;
  callNames: Map<string, string>;
  said: string;
  sink: TurnSink;
  /** When its row was last sent. */
  paintedAt?: number;
};

/** How long `opencode serve` has to print its listening address and answer `/api/info`. */
const START_MS = 25_000;
/** How long a shutdown waits to read what is below the server before it ends what it can find: a slow `ps` never holds a quit. */
const CLOSE_LOOK_MS = 1500;
/** How long an idle daemon with zero registered sessions stays alive before shutting down. */
let daemonIdleMs = 60_000;
export const setDaemonIdleMs = (ms: number) => void (daemonIdleMs = ms);
/**
  How long a folder's model list is waited for, in ms. A folder OpenCode hasn't loaded yet answers with an empty list, then
  (the first folder of a cold server) with a startup snapshot that names every model under "opencode" alone, and says
  `model.updated` for the folder once its real list is in: 2.4.2 took 0.9 seconds cold and 0.1 for a second folder. `said` is
  the wait for that word; an OpenCode that never says it is read every `every` until two reads agree, for `agree` at most.
  A test shortens them.
*/
export const OPENCODE_MODELS = { said: 5000, agree: 5000, every: 250 };
/** Maximum characters kept per tool output or subagent report. */
const OUTPUT_MAX = 20_000;
const REPORT_MAX = 6_000;

/**
  OpenCode's own plugins its server is started without (`plugins`, where a name after a `-` takes one off; the person's own stay, as
  OpenCode reads every settings file's list one after another). Its browser is a window of OpenCode's desktop app, which a session of
  Liner Code's is never open in: 2.6.7 offered the model 44 tools for it that could only answer "No browser is attached to this
  session", and a skill telling it to use them, so models gave up on the Browser in Liner Code. Off as a plugin rather than by a deny:
  a person's own MCP server or skill called "browser" keeps all it has, tools of the very same names included, which OpenCode's hid.
*/
const OPENCODE_PLUGINS_OFF = ["-opencode.browser"];
/**
  OpenCode's flags as its server gets them: the person's own, with machines off. That experiment lets a path name another computer
  (`gpu:~/notes.txt`), and every check here takes such a path for a file in the project, which goes by itself (2.6.7, whose code says
  so: no other computer was there to see it with). In the environment, which wins over the settings and changes this one flag alone,
  where of `experimental` OpenCode reads only the last file's.
*/
const flagsOf = (env: NodeJS.ProcessEnv) => [env.OPENCODE_FLAGS, "-machines"].filter(Boolean).join(",");

/**
  The two agents Liner Code adds to OpenCode's own, in the settings it hands the server (daemonConfigContent). A bot's chat runs
  as the first: with every tool denied by the agent too, and never as the person's default agent, whose "plan" tells the model it
  is in plan mode. A bot's work runs as the second only where that default is "plan": nobody is there to switch it.
*/
const BOT_AGENT = "liner-bot";
const WORK_AGENT = "liner-work";
/** What a stranger's words are answered by (OpenOptions.bare): no tool, and words of its own in place of OpenCode's on being a coding agent. */
const BARE_AGENT = "liner-apart";
/** What OpenCode lists a bot's chat as among the person's sessions: with a name given, it doesn't ask the model for one. */
const BOT_TITLE = "A bot's chat in Liner Code";
type Refused = { type?: string; message?: string; status?: number; retryAfterMs?: number; response?: { body?: string } };
/** OpenCode's names for a plan, a balance or a free allowance that has run out (2.6.6): Go's windows, a workspace's budget, free models, a ChatGPT sign-in's, and any provider's quota or unpaid balance (a 402). */
const OUT_OF_USAGE = /^provider\.(?:quota|go-limit|go-active|free-limit|budget-limit|model-budget-limit|chatgpt-limit|chatgpt-workspace-limit)$/;
/**
  What a provider's refusal says of your usage. `out`: it has run out, which another plan or key gets round; Zen says so of an
  empty balance with a 401, which OpenCode takes for a sign-in. `busy`: the model's own maker can't answer now, though it comes as
  a 429 too ("Upstream request failed"), so nothing of yours ran out. Undefined: any other error. Words count only with a status a
  provider refuses usage with: the body of a request it couldn't read may quote yours, which can speak of insufficient funds.
*/
export function refusal(e: Refused | undefined): "out" | "busy" | undefined {
  const said = `${e?.message ?? ""}\n${e?.response?.body ?? ""}`;
  if (OUT_OF_USAGE.test(e?.type ?? "") || (USAGE_STATUS.includes(e?.status ?? 0) && /\bCreditsError\b|\binsufficient[_ ](?:balance|credits?|funds|quota)\b/i.test(said))) return "out";
  if (e?.status !== 429) return undefined;
  return /\bupstream\b|\boverloaded\b|\bat capacity\b/i.test(said) ? "busy" : "out";
}
/** The longest wait of OpenCode's before its next try that a turn sits out. */
const RETRY_WAIT_MAX = 10 * 60_000;
/** A bot's turn sits out less: past STUCK_MS with nothing said it is stopped as stuck, where out of usage goes on with the bot's backup. */
export const BOT_RETRY_WAIT_MAX = STUCK_MS - 60_000;
/** The events that end what the root session runs. */
const EXECUTION_OVER = new Set(["session.execution.succeeded", "session.execution.failed", "session.execution.interrupted"]);
/**
  What keeps ~/.claude/CLAUDE.md out of a bot's chat, which OpenCode reads where the person has no AGENTS.md of OpenCode's own
  (2.6.6, seen): a bot's chat gets the person's file for the tool it runs on, never another tool's. It is read as a server starts,
  for every session on it, so bots' chats go on a server of their own (poolKeyFor) and every other session keeps that file.
  The second is Liner Code's own word for that server (daemonConfigContent), as the person may have set the first themselves.
*/
const CHAT_ENV = { OPENCODE_DISABLE_CLAUDE_CODE_PROMPT: "1", LINER_OPENCODE_CHAT: "1" };
/** The same for a model that is only a model (OpenOptions.bare), on a server of its own again: nothing of ~/.claude, its skills too. */
const BARE_ENV = { OPENCODE_DISABLE_CLAUDE_CODE: "1", OPENCODE_DISABLE_CLAUDE_CODE_PROMPT: "1", LINER_OPENCODE_CHAT: "bare" };
/**
  Policies that keep the MCP servers of the person's own settings off the server for bots' chats, which can use none of them: OpenCode
  started them all again for each bot's folder. Liner Code's own come in as it runs, by names of its own (mcpServerName). Written in
  the older of the two forms 2.6.6 reads, `mcp:` under integration.use, for the OpenCode 2 before it.
*/
const CHAT_POLICIES = [{ action: "integration.use", resource: "mcp:*", effect: "deny" }, { action: "integration.use", resource: "mcp:liner_*", effect: "allow" }];
/** And what keeps the rest of the person's from a model that is only a model, wherever it is named: MCP servers, skills and plugins. */
const BARE_POLICIES = [{ action: "mcp.use", resource: "*", effect: "deny" }, { action: "skill.use", resource: "*", effect: "deny" }, { action: "plugin.use", resource: "*", effect: "deny" }];
/** How long a bot's chat waits for its tools to come up, in ms: without them it could do nothing it says. A test shortens it. */
export const OPENCODE_BOT_TOOLS = { ms: 20_000 };

const ACTION_KIND: Record<string, ToolKind> = {
  read: "read",
  glob: "search",
  grep: "search",
  list: "search",
  edit: "edit",
  write: "edit",
  patch: "edit",
  multiedit: "edit",
  delete: "edit",
  bash: "exec",
  shell: "exec",
  webfetch: "fetch",
  websearch: "web",
  codesearch: "search",
  task: "task",
  subagent: "task",
};

/** The tools a bot's chat may have, a group chat's too: Liner Code's server offers each chat its own of them (liner-tools.ts toolsFor). */
const CHAT_TOOLS = [...new Set([...OWN_CHAT_TOOL_NAMES, ...GROUP_TOOL_NAMES])];

const COMPACT = /^\/compact\s*$/;
/** "/name args" as a command and its arguments. */
export function commandOf(text: string): { name: string; text: string } | undefined {
  const m = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  return m ? { name: m[1], text: m[2] ?? "" } : undefined;
}
/** A line of a command's template that OpenCode runs in a shell as it reads the command. */
const SHELL_LINE = /!`([^`]+)`/;
/**
  A command's template as OpenCode fills it in before it runs the shell lines in it (2.6.6, seen): its arguments by number, the
  highest number taking all that are left, or all of them for $ARGUMENTS, or put after it where it names none. So a shell line in
  the words after a command's name runs as one in the command does.
*/
function filledIn(template: string, args: string): string {
  const words = (args.match(/\[Image\s+\d+\]|"[^"]*"|'[^']*'|[^\s"']+/gi) ?? []).map((w) => w.replace(/^["']|["']$/g, ""));
  const last = Math.max(0, ...[...template.matchAll(/\$([1-9]\d*)/g)].map((m) => Number(m[1])));
  const filled = template.replace(/\$(?:ARGUMENTS|([1-9]\d*))/g, (_, n?: string) => (n === undefined ? args : Number(n) === last ? words.slice(last - 1).join(" ") : (words[Number(n) - 1] ?? "")));
  return !last && !template.includes("$ARGUMENTS") && args.trim() ? `${filled}\n\n${args}` : filled;
}
/**
  The first shell line OpenCode would run as it reads `command`, from what it read its settings from (its own entries, or those of
  the disk): a command of the person's or the project's, in a settings file or a file of its own. Undefined for one with none, and
  for a command found in neither: OpenCode's own, a plugin's or a server's, which it doesn't read this way (seen for its own).
*/
export function shellLineIn(command: { name: string; text: string }, entries: Json[]): string | undefined {
  const templates = entries.flatMap((e) => {
    const info = (e.info ?? {}) as Json;
    if (e.type === "document") return [info.command, info.commands].flatMap((c) => ((c as Json | undefined)?.[command.name] as Json | undefined)?.template ?? []);
    if (e.type !== "directory" || typeof e.path !== "string") return [];
    return ["command", "commands"].flatMap((f) => {
      try {
        return [readFileSync(join(e.path as string, f, `${command.name}.md`), "utf8")];
      } catch {
        return [];
      }
    });
  });
  for (const t of templates) {
    const line = typeof t === "string" ? (SHELL_LINE.exec(t) ?? SHELL_LINE.exec(filledIn(t, command.text))) : null;
    if (line) return line[1];
  }
  return undefined;
}
/** Why such a command isn't sent. */
export const runsByItself = (name: string, line: string) => `/${name} runs a command by itself as OpenCode reads it (${short(line)}), and this session is Read only, so nothing was sent.`;
/** A count of tokens as the timeline says it: 23k. */
const kTokens = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
/** What one step of OpenCode's put in the model's context, from its `tokens` (input leaves out the cache it read and wrote). */
function contextOf(tok: unknown): number {
  const t = (tok ?? {}) as { input?: number; output?: number; reasoning?: number; cache?: { read?: number; write?: number } };
  return (Number(t.input) || 0) + (Number(t.output) || 0) + (Number(t.reasoning) || 0) + (Number(t.cache?.read) || 0) + (Number(t.cache?.write) || 0);
}
const opencodeOutputs = (env: NodeJS.ProcessEnv) => join(env.XDG_DATA_HOME || join(env.HOME || homedir(), ".local", "share"), "opencode", "tool-output");

/** Thrown when the installed `opencode` binary does not speak the V2 `/api/*` HTTP server API. */
export class NoV2Server extends Error {
  /** It started and answered without that API: too old, where any other failure to start says nothing of its age. */
  readonly old: boolean;
  constructor(message: string, old = false) {
    super(message);
    this.old = old;
    this.name = "NoV2Server";
  }
}

/** Splits an OpenCode model id ("provider/model") + optional effort into a V2 `Model.Ref`. */
export function parseModelRef(model?: string, effort?: string): ModelRef | undefined {
  const m = (model ?? "").trim();
  if (!m || m === "default") return undefined;
  const slash = m.indexOf("/");
  if (slash <= 0 || slash === m.length - 1) return undefined;
  const variant = effort && effort !== "default" ? effort.trim() : undefined;
  return { providerID: m.slice(0, slash), id: m.slice(slash + 1), ...(variant ? { variant } : {}) };
}

/**
  The data of each event in a server-sent event stream read a piece at a time. Only the new piece is looked at for the blank
  line that ends an event, and the pieces are put together only once one has ended: one very large event (a tool's whole
  output) costs its length once, where scanning the whole of it again for every piece held the engine up for seconds.
*/
export function sseEvents(): (piece: string) => string[] {
  let parts: string[] = [];
  // A CR that ends a piece may be the first half of a CRLF.
  let cr = false;
  return (piece) => {
    let text = cr ? `\r${piece}` : piece;
    cr = text.endsWith("\r");
    if (cr) text = text.slice(0, -1);
    text = text.replace(/\r\n?/g, "\n");
    if (!text) return [];
    const ended = text.includes("\n\n") || (text.startsWith("\n") && (parts.at(-1) ?? "").endsWith("\n"));
    parts.push(text);
    if (!ended) return [];
    const blocks = parts.join("").split("\n\n");
    const rest = blocks.pop() ?? "";
    parts = rest ? [rest] : [];
    return blocks.flatMap((block) => {
      const payload = block
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, ""))
        .join("\n");
      return payload ? [payload] : [];
    });
  };
}

/**
  Each model's context window in OpenCode's model list, by "provider/model". A model with an input limit of its own takes no more
  than that in, whatever its whole window (272k of a 400k one, say), so that's what the context meter counts against.
*/
export function contextWindows(list: unknown): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of Array.isArray(list) ? (list as { id?: unknown; providerID?: unknown; limit?: { context?: unknown; input?: unknown } }[]) : []) {
    const input = Number(m?.limit?.input);
    const size = input > 0 ? input : Number(m?.limit?.context);
    if (typeof m?.id === "string" && typeof m.providerID === "string" && size > 0) out.set(`${m.providerID}/${m.id}`, size);
  }
  return out;
}

/** Strips a redundant leading `cd "<cwd>" && ` prefix so narrow step rows show the actual command. */
export function stripLeadingCd(command: string, cwd: string): string {
  const m = command.trimStart().match(/^cd\s+(?:"([^"]+)"|'([^']+)'|((?:\\.|[^\s;&])+))\s*(?:&&|;)\s*([\s\S]+)$/);
  if (!m) return command;
  const rawDir = m[1] ?? m[2] ?? (m[3] ?? "").replace(/\\ /g, " ");
  const norm = (p: string) => p.replace(/\/+$/, "");
  return norm(rawDir) === norm(cwd) ? m[4].trimStart() : command;
}

/**
  Builds an OpenCode V2 `Permission.Ruleset` (last matching rule wins) for one session:
  - Everything defaults to `ask` so Liner Code's permission handler enforces the live access level.
  - Other sessions' Liner MCP servers (`liner_*`) are denied; only this session's `serverName` is allowed.
  - Add-ons (`addons.others`) another session in the folder put on the shared server, which this one hasn't (switched off,
    Lean, sealed), are denied: OpenCode keeps a folder's MCP servers for every session in it.
  - Code Mode (`execute*`) and what never asks (acp.ts `OPENCODE_UNASKED`) are always denied.
  - Native in-process `subagent*` / `task*` are allowed on normal sessions (child permissions route
    back through the shared SSE stream), under a deny of yours, and denied on sidekicks, side chats, and sealed scans. On an API
    endpoint's session they ask, which Liner Code answers by itself: whether the subagent stays on that endpoint (staysOn).
  - An API endpoint's session has none of OpenCode's tools that make pictures and videos, which are never the endpoint's.
  - A bot's chat (`chat`) gets the bot's own tools and nothing else at all.
  - `yours`: the permission rules of your own OpenCode settings (acp.ts opencodeOwn). Their denies come along after
    the leading ask, as the ACP driver's opencodeRules carries them: a session's rules are the last OpenCode reads, so
    that ask would bury a deny of yours otherwise (2.3.2 ran `bash: deny` at Full). Your allows don't: the level decides.
*/
export function opencodeSessionRules(o: Pick<OpenOptions, "sidekick" | "side" | "scan" | "sealed" | "swarm" | "chat" | "provider">, serverName?: string, yours: Json = {}, addons: { others: string[]; mine: string[] } = { others: [], mine: [] }): PermRule[] {
  // A bot's chat only talks (OpenOptions.chat): everything denied, which takes each tool out of what the model is given (2.6.6: one
  // called all the same answers "No tool named"), but the bot's tools of Liner Code's own server, by name. No rule of yours opens more.
  if (o.chat) return [{ action: "*", resource: "*", effect: "deny" }, ...(serverName ? CHAT_TOOLS.map((t): PermRule => ({ action: `${serverName}_${t}`, resource: "*", effect: "allow" })) : [])];
  // Everything denied but what you named, as you said it, with what you named coming to the access level.
  const shut = yours["*"] === "deny";
  const endpoint = isEndpoint(o.provider ?? "");
  const subagents = (effect: PermRule["effect"]): PermRule[] => ["task*", "subagent*"].map((action) => ({ action, resource: "*", effect }));
  const mayHave = !(o.sidekick || o.side || o.scan || o.sealed || o.swarm) && (!shut || ["task", "subagent"].some((n) => n in yours && yours[n] !== "deny"));
  const rules: PermRule[] = [
    { action: "*", resource: "*", effect: "ask" },
    ...(shut ? [{ action: "*", resource: "*", effect: "deny" } as PermRule, ...Object.keys(yours).filter((n) => n !== "*" && yours[n] !== "deny").map((action): PermRule => ({ action, resource: "*", effect: "ask" }))] : OPENCODE_NOTES.map((action): PermRule => ({ action, resource: "*", effect: "allow" }))),
    // Isolate per-session Liner MCP servers on a shared daemon: deny every other session's `liner_*`, then allow ours.
    { action: "liner_*", resource: "*", effect: "deny" },
    ...(serverName ? TOOLS.map((t): PermRule => ({ action: `${serverName}_${t.name}`, resource: "*", effect: "allow" })) : []),
    ...addonRules(addons.others, addons.mine, shut),
    ...(mayHave ? subagents(endpoint ? "ask" : "allow") : []),
    ...yourDenies(yours, [...(shut ? [] : OPENCODE_NOTES), ...(mayHave && !endpoint ? ["task", "subagent"] : [])]),
    { action: "execute*", resource: "*", effect: "deny" },
    ...[...OPENCODE_UNASKED, ...(endpoint ? ["generate_image", "generate_video"] : [])].map((action): PermRule => ({ action, resource: "*", effect: "deny" })),
  ];
  if (o.scan) for (const action of OPENCODE_SCAN_DENIED) rules.push({ action, resource: "*", effect: "deny" });
  if (!mayHave) rules.push(...subagents("deny"));
  return rules;
}

/** The service an API endpoint's session is on, from the settings handed over for it (endpoint.ts endpointOptions): its provider's name in OpenCode, the person's name for it, and the session's model. */
export function serviceOf(o: Pick<OpenOptions, "provider" | "env">): { id: string; label: string; model: string } | undefined {
  if (!isEndpoint(o.provider ?? "")) return undefined;
  const given = jsonc(o.env.OPENCODE_CONFIG_CONTENT || "{}") ?? {};
  const ref = parseModelRef(typeof given.model === "string" ? given.model : "");
  return ref && { id: ref.providerID, label: String(((given.provider as Json | undefined)?.[ref.providerID] as Json | undefined)?.name ?? ref.providerID), model: ref.id };
}
/** The agents of the person's OpenCode settings that name a model, by the name OpenCode gives each: those of a settings file, and a file of its own in an agents folder. The last word on each stands. */
function agentModels(entries: Json[]): Map<string, string> {
  const found = new Map<string, string>();
  const off = new Set<string>();
  const take = (name: string, model: unknown, disabled: unknown) => {
    if (disabled === true) off.add(name);
    const m = model && typeof model === "object" ? [(model as Json).providerID, (model as Json).model].join("/") : model;
    if (typeof m === "string" && m.includes("/")) found.set(name, m);
  };
  for (const e of entries) {
    const info = (e.info ?? {}) as Json;
    if (e.type === "document") for (const list of [info.agent, info.mode, info.agents]) for (const [name, a] of Object.entries((list && typeof list === "object" ? list : {}) as Record<string, Json | null>)) if (a) take(name, a.model, a.disable ?? a.disabled);
    if (e.type !== "directory" || typeof e.path !== "string") continue;
    for (const folder of ["agent", "agents", "mode", "modes"])
      try {
        for (const file of readdirSync(join(e.path, folder), { recursive: true, encoding: "utf8" })) {
          const head = file.endsWith(".md") ? /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(join(e.path, folder, file), "utf8"))?.[1] : undefined;
          const said = (key: string) => new RegExp(`^${key}:[ \\t]*["']?([^"'\\s#][^"'\\s]*)`, "m").exec(head ?? "")?.[1];
          if (head) take(file.slice(0, -3).replaceAll("\\", "/"), said("model"), (said("disable") ?? said("disabled")) === "true");
        }
      } catch {
        // No such folder, or one that can't be read: OpenCode has nothing from it either.
      }
  }
  // One switched off stays so: named again in the settings handed over, it would be back.
  for (const name of off) found.delete(name);
  return found;
}
/**
  What keeps a session on an API endpoint there, whatever the person's own OpenCode settings say: the environment its server starts
  with, and `moved`, the agents of theirs that are set to run on another provider's model and run on the session's here (the settings
  handed over are the last OpenCode reads of an agent). Endpoint.ts makes the endpoint's provider the only one, but of two lists of
  providers a lower file's stands over a higher one's, so one of theirs that names openai beside the endpoint kept openai (2.6.7,
  seen): what it allows is denied once more, as the sign-in it needs (`integration.use`, which OpenCode asks of every provider, with
  the account after a #). Nor does this server fetch OpenCode's catalogue of models: the endpoint's are all in the settings.
  `held`: the project's own settings aren't read there (project-files.ts), so nothing of them counts.
*/
export function stayOn(o: Pick<OpenOptions, "provider" | "env" | "cwd">, held: boolean): { env: NodeJS.ProcessEnv; moved: Map<string, string> } {
  const at = serviceOf(o);
  if (!at) return { env: o.env, moved: new Map() };
  const given = jsonc(o.env.OPENCODE_CONFIG_CONTENT || "{}") ?? {};
  const theirs = opencodeRead(held ? parse(resolve(o.cwd)).root : o.cwd, { ...o.env, OPENCODE_CONFIG_CONTENT: undefined });
  const named = theirs.flatMap((e) => (e.type === "document" ? [(e.info ?? {}) as Json] : [])).flatMap((c) => [...(Array.isArray(c.enabled_providers) ? c.enabled_providers : []), ...policiesIn(c).filter((p) => p.action === "provider.use" && p.effect === "allow").map((p) => p.resource)]);
  const others = [...new Set(named)].filter((n): n is string => typeof n === "string" && n !== at.id);
  const moved = new Map([...agentModels(theirs)].filter(([, model]) => !model.startsWith(`${at.id}/`)));
  const policies = others.length ? [...others.flatMap((n) => [n, `${n}#*`]).map((resource) => ({ action: "integration.use", resource, effect: "deny" })), { action: "integration.use", resource: at.id, effect: "allow" }] : [];
  const agent = { ...((given.agent ?? {}) as Json), ...Object.fromEntries([...moved.keys()].map((name) => [name, { model: `${at.id}/${at.model}` }])) };
  return { env: { ...o.env, OPENCODE_DISABLE_MODELS_FETCH: "1", OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...given, agent, ...(policies.length ? { policies } : {}) }) }, moved };
}

/** Said where the OpenCode here can't run a bot's chat. */
const NO_BOT_CHAT = "This OpenCode can't run a bot's chat: that takes OpenCode 2 or later. Update OpenCode, or pick another model for the bot.";
/** A bot's tools by the names its server gives them here: its words name them `liner_<tool>`, and a model calls what it is told. */
const chatNames = (words: string, serverName: string | undefined) => (serverName ? words.replace(/\bliner_([a-z_]+)/g, (word, tool: string) => (CHAT_TOOLS.includes(tool) ? `${serverName}_${tool}` : word)) : words);

/** A session on OpenCode's default model: none named, or "default". */
const isDefault = (model?: string) => !(model ?? "").trim() || (model ?? "").trim() === "default";
/** The name an add-on connection goes by on the shared server: `liner` is Liner Code's own. */
const addonName = (name: string) => (name === "liner" ? "liner-addon" : name);
/** How OpenCode 2 names an MCP server's tools, `<server>_<tool>` with what isn't a letter, a digit, `_` or `-` made `_` (seen in 2.4.2). */
const toolsOf = (server: string) => [...new Set([server.replace(/[^a-zA-Z0-9_-]/g, "_"), server])].map((n) => `${n}_`);
/**
  Denies for the tools of other sessions' add-ons, and this session's own add-on brought back to the level after a deny whose
  name begins its name (`foo` denied beside your `foo_bar`), longest last, since the last rule that fits wins. Under your
  deny-all your own stays as shut as the rest.
*/
function addonRules(others: string[], mine: string[], shut: boolean): PermRule[] {
  const deny = [...new Set(others.flatMap(toolsOf))];
  const keep = shut ? [] : [...new Set(mine.flatMap(toolsOf))].filter((k) => !deny.includes(k) && deny.some((p) => k.startsWith(p)));
  const each = [...deny.map((p) => ({ p, effect: "deny" as const })), ...keep.map((p) => ({ p, effect: "ask" as const }))];
  return each.sort((a, b) => a.p.length - b.p.length).map(({ p, effect }): PermRule => ({ action: `${p}*`, resource: "*", effect }));
}

/** OpenCode 2's own names for a name your rules may use (acp.ts RENAMED), and edit for write and patch, which 2.x asks as edit. Read when called: acp.ts imports this file. */
const namesOf = (name: string) => [name, ...(RENAMED[name] ? [RENAMED[name]] : /^(?:write|patch|multiedit)$/.test(name) ? ["edit"] : [])];
/**
  Your rules' denies as rules of a session's list, in your order since the last that fits wins: a name denied whole, under
  OpenCode 2's name for it too, and a name's patterns when one of them denies, its allows brought to the level (an ask, or
  an allow for what goes by itself anyway), as opencodeRules writes them for ACP. "*"'s patterns bring only their denies:
  its asks would bury what goes by itself.
*/
function yourDenies(yours: Json, free: string[]): PermRule[] {
  const out: PermRule[] = [];
  for (const [name, rule] of Object.entries(yours)) {
    const names = namesOf(name);
    if (rule === "deny") {
      if (name !== "*") for (const action of names) out.push({ action, resource: "*", effect: "deny" });
      continue;
    }
    if (!rule || typeof rule !== "object" || !Object.values(rule).includes("deny")) continue;
    const open: PermRule["effect"] = free.includes(name) ? "allow" : "ask";
    const each = Object.entries(rule as Json).map(([resource, effect]): [string, PermRule["effect"]] => [resource, effect === "deny" ? "deny" : effect === "allow" ? open : "ask"]);
    for (const action of names) for (const [resource, effect] of name === "*" ? each.filter(([, e]) => e === "deny") : each) out.push({ action, resource, effect });
  }
  return out;
}

/** The environment of a server that compacts where the person picked: what it keeps free of the window goes in the settings handed over, which are the last it reads. It compacts by itself then, whatever their own say. */
export function keepsFree(env: NodeJS.ProcessEnv, free: number | undefined): NodeJS.ProcessEnv {
  if (free === undefined) return env;
  const given = jsonc(env.OPENCODE_CONFIG_CONTENT || "{}") ?? {};
  return { ...env, OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...given, compaction: { ...((given.compaction ?? {}) as Json), auto: true, buffer: free } }) };
}

/** Your OpenCode settings' permission rules for a session in `cwd` (acp.ts opencodeOwn): your files, and the endpoint's config. */
function yourRules(cwd: string, env: NodeJS.ProcessEnv): Json {
  try {
    return opencodeOwn(cwd, env, jsonc(env.OPENCODE_CONFIG_CONTENT || "{}") ?? {}).permission;
  } catch {
    return {};
  }
}

/**
  A subagent's rules: its lead session's, then only the denies OpenCode gave its session of its own (a nested subagent's deny, say).
  OpenCode 2.4.6 copies the lead's rules onto a subagent's session as it makes it, and reads a session's rules after the agent's own
  (`agent.<name>.permission` in your opencode.json), so the lead's leading ask is what decides there. They are written again all the
  same: a subagent made before the lead's rules changed keeps the old copy, and an OpenCode that makes a subagent's session with
  rules of its own (the lead's denies and its own allows, without the leading ask, as 1.x's task did) would let a step run unasked
  at Read only.
*/
export function subagentRules(lead: PermRule[], own: PermRule[]): PermRule[] {
  const same = (a: PermRule, b: PermRule) => a.action === b.action && a.resource === b.resource && a.effect === b.effect;
  return [...lead, ...own.filter((r) => r.effect === "deny" && !lead.some((l) => same(l, r)))];
}

/** Two rule lists alike, rule by rule. */
const sameRules = (a: PermRule[] | undefined, b: PermRule[]) => a?.length === b.length && a.every((r, i) => r.action === b[i].action && r.resource === b[i].resource && r.effect === b[i].effect);

/** A server's password under either of OpenCode's names: neither may reach a command an agent runs. */
const PASSWORDS = ["OPENCODE_PASSWORD", "OPENCODE_SERVER_PASSWORD"];
/** What is one session's own in an environment, not the shared server's: its thread (for a dev server it starts) and a worker's ports. */
const SESSION_VARS = [THREAD_ENV, "LINER_WORKTREE_PORT_OFFSET"];

/**
  Builds daemon-level `OPENCODE_CONFIG_CONTENT`, keeping any endpoint's provider config and making every permission ask by
  default. It is only the fallback for a session with no rules of its own: a session's rules (`opencodeSessionRules`) are the
  last OpenCode reads and decide, so what is one session's (`liner_*` isolation, `task*`/`subagent*` gating) belongs there,
  never in this config, which every session on the shared server reads. Approvals saved in OpenCode are kept out here
  (OPENCODE_SAVED_OFF), as no session's rules can: OpenCode 2.4.6 reads them after every session's rules, for a step those only
  ask about. Its policy goes last of the endpoint's, since the last policy that fits wins.
*/
export function daemonConfigContent(env: NodeJS.ProcessEnv): string {
  let base: Json = {};
  if (env.OPENCODE_CONFIG_CONTENT) {
    try {
      const parsed = JSON.parse(env.OPENCODE_CONFIG_CONTENT);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) base = parsed as Json;
    } catch {
      // Malformed env config falls back to base defaults.
    }
  }
  const permission: Json = {
    "*": "ask",
    ...Object.fromEntries(OPENCODE_NOTES.map((n) => [n, "allow"])),
    "execute*": "deny",
    ...Object.fromEntries(OPENCODE_UNASKED.map((n) => [n, "deny"])),
  };
  const agent = {
    ...(base.agent && typeof base.agent === "object" && !Array.isArray(base.agent) ? (base.agent as Json) : {}),
    [BOT_AGENT]: { mode: "primary", hidden: true, description: "A bot's chat in Liner Code, which only talks", permission: { "*": "deny" } },
    [WORK_AGENT]: { mode: "primary", hidden: true, description: "A piece of a bot's work in Liner Code" },
    [BARE_AGENT]: { mode: "primary", hidden: true, description: "One reply for Liner Code, by a model with no tools", prompt: "You write one answer, from what you are given here alone.", permission: { "*": "deny" } },
  };
  const chats = env.LINER_OPENCODE_CHAT === "1" ? CHAT_POLICIES : env.LINER_OPENCODE_CHAT === "bare" ? BARE_POLICIES : [];
  return JSON.stringify({ ...base, agent, permission, plugins: [...(Array.isArray(base.plugins) ? base.plugins : []), ...OPENCODE_PLUGINS_OFF], policies: [...(Array.isArray(base.policies) ? base.policies : []), ...chats, OPENCODE_SAVED_OFF] });
}

/**
  What a server for models that are only models starts with (OpenOptions.bare). OpenCode 2.6.6 has no switch for the person's own
  AGENTS.md or the files their settings name as instructions, and both are read from its settings folder: this server's is an empty
  one of Liner Code's, and of the person's settings it is handed only which providers there are and how they are reached. Their
  sign-ins are in OpenCode's data folder, which stays where it is.
*/
export function bareEnv(env: NodeJS.ProcessEnv, home: string): NodeJS.ProcessEnv {
  const global = join(env.XDG_CONFIG_HOME || join(env.HOME || homedir(), ".config"), "opencode");
  const folder = join(home, "apart", "opencode");
  mkdirSync(join(folder, "opencode"), { recursive: true, mode: 0o700 });
  // Whatever turned up there would be read as the person's own words.
  for (const f of ["AGENTS.md", "config.json", "opencode.json", "opencode.jsonc"]) rmSync(join(folder, "opencode", f), { force: true });
  const handed = env.OPENCODE_CONFIG_CONTENT ? jsonc(env.OPENCODE_CONFIG_CONTENT) : null;
  const all = [...opencodeFiles(folder, env), ...(handed ? [handed] : [])];
  const of = (k: string) => Object.assign({}, ...all.map((c) => (c[k] && typeof c[k] === "object" && !Array.isArray(c[k]) ? c[k] : {}))) as Json;
  const provider = of("provider");
  const providers = of("providers");
  const last = Object.fromEntries(["model", "enabled_providers", "disabled_providers"].flatMap((k) => all.filter((c) => c[k] !== undefined).slice(-1).map((c) => [k, c[k]])));
  const content = JSON.stringify({ ...last, ...(Object.keys(provider).length ? { provider } : {}), ...(Object.keys(providers).length ? { providers } : {}) })
    // A key kept in a file is named from the folder the settings were in.
    .replace(/\{file:(?![/~])(?:\.\/)?/g, () => `{file:${JSON.stringify(`${global}/`).slice(1, -1)}`);
  const { OPENCODE_CONFIG: _file, OPENCODE_CONFIG_DIR: _dir, ...rest } = env;
  return { ...rest, XDG_CONFIG_HOME: folder, OPENCODE_CONFIG_CONTENT: content };
}

/**
  The name a session's Liner MCP server goes by on the shared server: from its thread and what it is there (a lead, a sidekick,
  a coordinator, a scan), so a session has the same name after the engine restarts and resumes with its tools reachable,
  and two sessions never share one; the rules keep
  one from another's either way (opencodeSessionRules). It was its surface key's file, made anew each run (agent-tools.ts),
  and every resume after a restart started over. A team's workers share their thread, so a worker's still comes from its key's
  file, and its saved rules are written again on resume instead (ensureReady).
*/
export function mcpServerName(o: Pick<OpenOptions, "env" | "mcp" | "sidekick" | "side" | "scan">): string {
  const m = o.mcp?.env ?? {};
  const thread = o.env[THREAD_ENV];
  const team = /^(?:worker|orchestrator)$/.test(m[SWARM_ENV] ?? "");
  const who = thread && !team ? `thread:${thread}` : m.LINER_SURFACE_KEY_FILE ? `key:${m.LINER_SURFACE_KEY_FILE}` : "";
  if (!who) return `liner_${randomBytes(4).toString("hex")}`;
  const what = [m[SWARM_ENV], m[PAIR_ENV], m[SUBAGENT_ENV], m[SECURITY_ENV], o.sidekick && "sidekick", o.side && "side", o.scan && "scan"].map((x) => x || "").join("|");
  return `liner_${createHash("sha256").update(`${who}|${what}`).digest("hex").slice(0, 8)}`;
}

/** The highest of some risks: a compound command is as risky as its riskiest part. */
const highest = (risks: ReturnType<typeof commandRisk>[]) => (risks.includes("high") ? "high" : risks.includes("medium") ? "medium" : "low");

/** Stable pool key so sessions with the same OpenCode binary and provider/auth config share one daemon; `print`, of the project's own files, where it runs them. */
function poolKeyFor(bin: string, env: NodeJS.ProcessEnv, print = ""): string {
  const h = createHash("sha256");
  h.update(bin);
  h.update(`\0${print}`);
  for (const k of ["HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "OPENCODE_CONFIG_CONTENT", "OPENCODE_AUTH_CONTENT", "OPENCODE_API_KEY", KEY_VAR, "OPENCODE_DB", ...Object.keys(OPENCODE_HELD), ...Object.keys(BARE_ENV)]) {
    h.update("\0");
    h.update(k);
    h.update("=");
    h.update(env[k] ?? "");
  }
  return h.digest("hex").slice(0, 24);
}

/** Extracts display text from OpenCode V2 `Tool.Content[]` blocks. */
function toolContentText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((c) => {
      if (!c || typeof c !== "object") return "";
      const o = c as Json;
      if (o.type === "text" && typeof o.text === "string") return o.text;
      // A picture comes back as its own bytes in letters, which is nothing to read in a row.
      if (typeof o.uri === "string") return /^data:/i.test(o.uri) ? `[${/^data:image\//i.test(o.uri) ? "image" : "file"}${typeof o.mime === "string" ? ` (${o.mime})` : ""}]` : `[file: ${o.uri}]`;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

/** What came back from a step beyond what its row holds: its whole length where that is cut, and its pictures. */
function sizeOf(text: string, content: unknown): CallSize | undefined {
  const pictures = Array.isArray(content) ? content.filter((c) => /^image\//.test(String((c as Json | null)?.mime ?? ""))).length : 0;
  return text.length > OUTPUT_MAX || pictures ? { ...(text.length > OUTPUT_MAX ? { out: text.length } : {}), ...(pictures ? { pictures } : {}) } : undefined;
}

function short(s: unknown, max = 80) {
  const line = String(s ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** The folders an ask to go outside the project names, each without the `/*` OpenCode puts after it. */
const extDirsOf = (data: Json) => (Array.isArray(data.resources) ? data.resources.map(String) : []).filter((r) => r && r !== "*").map((r) => r.replace(/[\\/]\*+$/, "") || "/");
/**
  The card of a step that goes outside the project, shown on its first ask, the one to reach the folder: the step's own, always as
  high as a reach is, with no rule offered. `told`: the step's own card says where it goes, and that is in the folder asked for;
  otherwise it says the folder's reach too (a program given a path, a command that goes to two places).
*/
function reachingCard(reach: ApprovalRequest, step: ApprovalRequest, told: boolean): ApprovalRequest {
  const file = step.fields.some((f) => f.label === "File") ? [] : reach.fields.filter((f) => f.label === "File");
  const at = step.fields.findIndex((f) => f.label === "Where");
  const why = [...(told ? [] : (reach.why ?? [])), ...(step.why ?? [])];
  return { ...step, risk: "high", rule: undefined, fields: file.length && at >= 0 ? [...step.fields.slice(0, at), ...file, ...step.fields.slice(at)] : step.fields, why };
}
/** Whether a card tells the person nothing that `shown`, which they said yes to, didn't: the same step, with every field and reason on both. */
const saysNoMore = (card: ApprovalRequest, shown: ApprovalRequest) =>
  card.title === shown.title && card.tool === shown.tool && card.cwd === shown.cwd && card.fields.every((f) => shown.fields.some((x) => x.label === f.label && x.value === f.value)) && (card.why ?? []).every((w) => (shown.why ?? []).some((x) => x.kind === w.kind && x.text === w.text));

/** One shared `opencode serve` process and its persistent `/api/event` SSE dispatcher. */
export class OpenCodeDaemon {
  readonly url: string;
  private auth: string;
  private child: ChildProcessWithoutNullStreams | null;
  private sessions = new Map<string, OpenCodeServerSession>();
  /** Child session id -> immediate parent session id (traced up to a registered root session). */
  private parents = new Map<string, string>();
  /** Unknown sessionIDs currently being probed via GET /api/session/:id to recover child lineage. */
  private probing = new Map<string, Promise<void>>();
  /** Recently stopped/closed session IDs (and their known descendants) whose late inbox wake-ups must be interrupted immediately. */
  private stopping = new Map<string, NodeJS.Timeout>();
  private sseAbort: AbortController | null = null;
  private sseGeneration = 0;
  private sseReady: Promise<void>;
  private markSseReady: (() => void) | null = null;
  private idleTimer: NodeJS.Timeout | undefined;
  /** Sessions being set up on it (hold): not yet registered, and the idle timer must not end the server under them. */
  private setting = 0;
  private closed = false;
  private onDead?: () => void;
  /** The marker the server and all it starts carry (exec.ts Mark), so a shutdown, or the next engine after a crash, ends them. */
  private mark: Mark | undefined;
  private reaping: Promise<void> | undefined;
  /** Its marker's value, which each session's environment carries too (sessionEnv): one replaces what the commands get. */
  readonly runValue: string | undefined;
  /** A check of whether it still answers (doubt), while one runs: the pool hands it out only once that's settled. */
  private doubting: Promise<void> | undefined;
  /** How many open sessions hold each Liner MCP server name, so a close removes a server only when its last session goes. */
  private mcpHolds = new Map<string, number>();
  /**
    How many open sessions hold each add-on connection, by folder and name: OpenCode keeps an MCP server for every session in its
    `location[directory]`, so the last of them to close takes it off, and the others in the folder deny its tools (addonRules).
  */
  private addonHolds = new Map<string, number>();
  /** An add-on's removal in flight, by folder and name: putting it back waits for it, or it could land after and take it away again. */
  private dropping = new Map<string, Promise<unknown>>();
  /** The folders whose model list the server has said is loaded (`model.updated`), as it names them. */
  private modelsSaid = new Set<string>();
  /** The last command list this server gave for each folder that wasn't empty (OpenCodeServerSession.commandNames). */
  readonly commandsIn = new Map<string, Set<string>>();
  /** Who waits to hear that of a folder (models). */
  private modelsWaits = new Map<string, Set<() => void>>();
  /** Whether it's OpenCode's own server (not an API endpoint's), so a change to its models is a change to the tool's list. */
  own = false;

  /** The last of what the server wrote (stdout and stderr), for why it ended (RunnerExited). */
  private tail: () => string;

  private constructor(url: string, password: string, child: ChildProcessWithoutNullStreams | null, onDead?: () => void, mark?: Mark, tail: () => string = () => "") {
    this.url = url.replace(/\/+$/, "");
    this.tail = tail;
    this.auth = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
    this.child = child;
    this.onDead = onDead;
    this.mark = mark;
    this.runValue = mark?.value;
    this.sseReady = new Promise<void>((resolve) => {
      this.markSseReady = resolve;
    });
    if (child) {
      child.once("exit", (code, signal) => {
        if (this.closed) return;
        this.closed = true;
        this.markSseReady?.();
        this.markSseReady = null;
        this.sseAbort?.abort();
        // How it ended goes with the turns it ends: a turn that failed this way says so (Thread.problem), not only "exited".
        const how = new RunnerExited(`OpenCode's server exited unexpectedly (${code !== null ? `exit code ${code}` : `signal ${signal ?? "unknown"}`}).`, { exitCode: code, signal, stderr: this.tail().trim().split("\n").slice(-12).join("\n") });
        for (const s of this.sessions.values()) s.onDaemonLost(how);
        this.sessions.clear();
        this.parents.clear();
        // What it started (a dev server, its pty helper) is pid 1's now: ended by its marker, as a shutdown would.
        void this.reap(child, []);
        this.onDead?.();
      });
    }
    this.startSse();
  }

  /** Waits until the daemon's `/api/event` SSE stream is connected so early turn events are never missed. */
  async waitSse(timeoutMs = 5000): Promise<void> {
    if (!this.markSseReady) return;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.sseReady, new Promise<void>((r) => (timer = setTimeout(r, timeoutMs)))]);
    clearTimeout(timer);
  }

  /** Connects to an already-running OpenCode V2 HTTP server (used by tests and external servers). */
  static async connect(url: string, password: string): Promise<OpenCodeDaemon> {
    const clean = url.replace(/\/+$/, "");
    const auth = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
    const r = await fetch(`${clean}/api/info`, { headers: { authorization: auth, accept: "application/json" }, signal: AbortSignal.timeout(5000), redirect: "error" }).catch((e) => {
      throw new NoV2Server(`OpenCode server didn't answer /api/info: ${e instanceof Error ? e.message : String(e)}`);
    });
    const info = r.ok ? await r.json().catch(() => null) : null;
    if (!info || typeof info !== "object" || !("version" in info)) throw new NoV2Server(`OpenCode server at ${clean} doesn't speak the V2 HTTP API (status ${r.status}).`);
    return new OpenCodeDaemon(clean, password, null);
  }

  /** The start under way, which the next one waits for: every server opens the one database, and makes or updates it as it starts. Two at once on a new one ended the second (2.6.6: "Failed to execute statement", seen as a bot's chat opened beside the model list's server). */
  private static starting: Promise<unknown> = Promise.resolve();
  /** Spawns a headless `opencode serve --port 0 --hostname 127.0.0.1` daemon and verifies its V2 `/api/info`, once any other start is over. */
  static spawn(bin: string, env: NodeJS.ProcessEnv, onDead?: () => void, signal?: AbortSignal): Promise<OpenCodeDaemon> {
    const before = this.starting;
    // One called off as it waits doesn't wait on.
    const stopped = new Promise<void>((ok) => (signal?.aborted ? ok() : signal?.addEventListener("abort", () => ok(), { once: true })));
    const going = Promise.race([before, stopped]).then(() => this.start(bin, env, onDead, signal));
    this.starting = Promise.allSettled([before, going]);
    return going;
  }
  private static async start(bin: string, env: NodeJS.ProcessEnv, onDead?: () => void, signal?: AbortSignal): Promise<OpenCodeDaemon> {
    if (signal?.aborted) throw new Error("Stopped before opencode serve started.");
    const password = randomBytes(24).toString("hex");
    // Marked as an ACP agent's process is (acp.ts spawnAt): in its environment, and as a file in this engine's folder it and
    // everything it starts hold open, so what outlives a kill, or an engine that died hard, is still found and ended.
    const mark: Mark = { value: randomBytes(12).toString("hex"), file: process.platform === "win32" ? undefined : markFile("run", randomBytes(9).toString("hex")) };
    // Not a session's own variables: the server is every session's, and each gets its own through its environment (sessionEnv).
    const shared = Object.fromEntries(Object.entries(env).filter(([k]) => !PASSWORDS.includes(k) && !SESSION_VARS.includes(k)));
    const childEnv: NodeJS.ProcessEnv = {
      ...shared,
      // The server looks at a project's git state by itself, at any level: no program its settings name to watch files, no index written.
      ...stillGit(shared, true),
      // OPENCODE_PASSWORD, which 2.x reads first, in its stdio mode, which takes it out of its own environment before it starts
      // anything, so no command an agent runs inherits it (2.3.2: cli serve; its own `opencode acp` starts its server so). With
      // OPENCODE_SERVER_PASSWORD and the plain mode, every command had it, and one used it to reach the server's /api/session.
      // Still readable in the server's own environment by what runs as you (ps -E), as with ACP: 2.3.2 reads it from there alone.
      OPENCODE_PASSWORD: password,
      OPENCODE_FLAGS: flagsOf(env),
      OPENCODE_CONFIG_CONTENT: daemonConfigContent(env),
      [RUN_ENV]: mark.value,
    };
    // A process group of its own, so ending it ends the commands its sessions ran too: without one, killTree could signal the
    // server alone, and every dev server or pty helper it had started lived on after the quit.
    const { stdio, done } = marking(["pipe", "pipe", "pipe"], [mark]);
    let child: ChildProcessWithoutNullStreams;
    try {
      // --stdio also ends the server once its stdin closes: with an engine that died hard, as well as on a shutdown.
      child = spawn(bin, ["serve", "--stdio", "--port", "0", "--hostname", "127.0.0.1"], { env: childEnv, stdio: stdio as ["pipe", "pipe", "pipe"], detached: true }) as ChildProcessWithoutNullStreams;
    } finally {
      done();
    }
    let out = "";
    /** The end of what it printed, keys and your home taken out (scrub), for an error that says why it didn't start. */
    const said = () => scrub(tailLines(out.trim(), 2000).split("\n").slice(-3).join("\n"), { ...env, ...childEnv });
    let url = "";
    try {
      url = await new Promise<string>((resolveUrl, rejectUrl) => {
        const timer = setTimeout(() => rejectUrl(new NoV2Server(`opencode serve didn't start in ${Math.round(START_MS / 1000)}s: ${said()}`)), START_MS);
        const onData = (chunk: Buffer) => {
          out += chunk.toString("utf8");
          out = tailLines(out, 16_000);
          const m = /https?:\/\/127\.0\.0\.1:\d+/.exec(out);
          if (m) {
            clearTimeout(timer);
            resolveUrl(m[0]);
          }
        };
        child.stdout.on("data", onData);
        child.stderr.on("data", onData);
        child.once("error", (err) => (clearTimeout(timer), rejectUrl(new NoV2Server(`Couldn't start opencode serve: ${err.message}`))));
        child.once("exit", (code) => (clearTimeout(timer), rejectUrl(new NoV2Server(`opencode serve exited (${code ?? "signal"}): ${said()}`))));
        // Stopped while it starts (a look that was called off): ended below with all it started, not left to its 25 seconds.
        signal?.addEventListener("abort", () => (clearTimeout(timer), rejectUrl(new Error("Stopped while opencode serve started."))), { once: true });
      });
      const auth = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
      const r = await fetch(`${url}/api/info`, { headers: { authorization: auth, accept: "application/json" }, signal: AbortSignal.timeout(5000), redirect: "error" });
      const bodyText = await r.text().catch(() => "");
      const info = (() => { try { return r.ok ? JSON.parse(bodyText) : null; } catch { return null; } })();
      if (!info || typeof info !== "object" || !("version" in info)) throw new NoV2Server(`opencode serve doesn't expose V2 /api/info (status ${r.status}, body: ${bodyText.slice(0, 120)}).`, true);
      // What it printed goes into errors a session keeps (Thread.problem), so keys and your home are taken out first, as acp.ts does.
      return new OpenCodeDaemon(url, password, child, onDead, mark, () => scrub(out, { ...env, ...childEnv }));
    } catch (e) {
      killTree(child);
      void endMarked(mark);
      throw e;
    }
  }

  get alive() {
    return !this.closed;
  }

  /**
    Whether it still answers, asked when a Stop went unanswered: one that doesn't (frozen, or wedged) is ended with all it
    started, as the ACP driver ends an agent that hasn't stopped 15 seconds after Stop, so the next message starts a new one
    rather than waiting on it for good, and every session on it with it. Its sessions are in OpenCode's database, and resume.
  */
  doubt(ms = 3000): Promise<void> {
    if (this.closed) return Promise.resolve();
    this.doubting ??= fetch(`${this.url}/api/info`, { headers: { authorization: this.auth, accept: "application/json" }, signal: AbortSignal.timeout(ms), redirect: "error" })
      .then((r) => r.ok, () => false)
      .then((ok) => (ok || this.closed ? undefined : this.shutdown()))
      .finally(() => (this.doubting = undefined));
    return this.doubting;
  }

  /** Settles once no check of it is running (doubt). */
  settled(): Promise<void> {
    return this.doubting ?? Promise.resolve();
  }

  /** A session holds a Liner MCP server name. */
  holdMcp(name: string) {
    this.mcpHolds.set(name, (this.mcpHolds.get(name) ?? 0) + 1);
  }

  /** Whether `name` is a Liner MCP server a session here holds. */
  holdsMcp(name: string) {
    return this.mcpHolds.has(name);
  }

  /** A session lets its name go; true when no other session holds it, and the server can go. */
  releaseMcp(name: string) {
    const left = (this.mcpHolds.get(name) ?? 1) - 1;
    if (left > 0) this.mcpHolds.set(name, left);
    else this.mcpHolds.delete(name);
    return left <= 0;
  }

  /** A session holds an add-on in a folder; true when none held it there before, so the folder's other sessions are told (addonsChanged). */
  holdAddon(cwd: string, name: string) {
    const key = `${cwd}\0${name}`;
    const had = this.addonHolds.get(key) ?? 0;
    this.addonHolds.set(key, had + 1);
    return had === 0;
  }

  /** A session lets an add-on go; once no session in the folder holds it, it's taken off the server. */
  releaseAddon(cwd: string, name: string) {
    const key = `${cwd}\0${name}`;
    const left = (this.addonHolds.get(key) ?? 1) - 1;
    if (left > 0) return void this.addonHolds.set(key, left);
    this.addonHolds.delete(key);
    const gone: Promise<unknown> = this.request("DELETE", `/api/experimental/mcp/${encodeURIComponent(name)}?location[directory]=${encodeURIComponent(cwd)}`, undefined, AbortSignal.timeout(5000))
      .catch(() => {})
      .finally(() => this.dropping.get(key) === gone && this.dropping.delete(key));
    this.dropping.set(key, gone);
  }

  /** Settles once an add-on's removal in a folder has landed, if one is on its way. */
  dropped(cwd: string, name: string): Promise<unknown> {
    return this.dropping.get(`${cwd}\0${name}`) ?? Promise.resolve();
  }

  /** The add-ons open sessions hold in a folder. */
  addonsIn(cwd: string): string[] {
    return [...this.addonHolds.keys()].filter((k) => k.startsWith(`${cwd}\0`)).map((k) => k.slice(cwd.length + 1));
  }

  /** An add-on came onto the server in a folder: the folder's other sessions write their rules again, to deny its tools if they haven't it. */
  addonsChanged(cwd: string, from: OpenCodeServerSession) {
    for (const s of new Set(this.sessions.values())) if (s !== from) void s.reRule(cwd);
  }

  register(sessionID: string, session: OpenCodeServerSession) {
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    this.moved.delete(sessionID);
    this.clearStopping(sessionID);
    this.sessions.set(sessionID, session);
  }

  recordParent(childID: string, parentID: string) {
    if (childID && parentID && childID !== parentID) this.parents.set(childID, parentID);
  }

  /** Marks a session tree as stopping so late `<subagent state="cancelled">` wake-ups are interrupted instead of running orphaned. */
  markStopping(sessionID: string, children: Iterable<string> = []) {
    const mark = (id: string) => {
      if (!id) return;
      clearTimeout(this.stopping.get(id));
      const t = setTimeout(() => void this.stopping.delete(id), 30_000);
      t.unref?.();
      this.stopping.set(id, t);
    };
    mark(sessionID);
    for (const c of children) mark(c);
  }

  clearStopping(sessionID: string) {
    const t = this.stopping.get(sessionID);
    if (t) clearTimeout(t);
    this.stopping.delete(sessionID);
  }

  /** Returns true if `sessionID` or any ancestor in `parents` was recently stopped/closed by Liner Code. */
  isStopping(sessionID: string): boolean {
    let cur: string | undefined = sessionID;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      if (this.stopping.has(cur)) return true;
      seen.add(cur);
      cur = this.parents.get(cur);
    }
    return false;
  }

  unregister(sessionID: string) {
    this.sessions.delete(sessionID);
    for (const [kid] of this.parents) {
      if (this.rootOf(kid) === undefined && !this.isStopping(kid)) this.parents.delete(kid);
    }
    this.armIdle();
  }

  /** A session is being set up on it: the server stays until that session registers or its setup fails (release). */
  hold() {
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    this.setting++;
  }

  release() {
    this.setting = Math.max(0, this.setting - 1);
    this.armIdle();
  }

  /** With no session on it and none being set up, the server ends after daemonIdleMs, and not before what a session that moved to another left running here has ended (movedOff). */
  private armIdle() {
    if (this.sessions.size === 0 && this.setting === 0 && !this.closed && this.child && daemonIdleMs > 0) {
      clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => void this.idle(), daemonIdleMs);
      this.idleTimer.unref?.();
    }
  }
  private async idle() {
    this.idleTimer = undefined;
    for (const [sid, thread] of this.moved) if (!(await this.runsOf(sid, thread))) this.moved.delete(sid);
    // A session came meanwhile, or left again and started the wait anew.
    if (this.closed || this.sessions.size || this.setting || this.idleTimer) return;
    if (this.moved.size) this.armIdle();
    else void this.shutdown();
  }

  /**
    Sessions that go on on another server, with their thread: what one left running here goes on till it ends, and keeps this server up.
    That end would wake the session here, where nobody hears it any more: it is stopped (dispatchRaw), and what the command said is in the
    conversation for its next turn.
  */
  private moved = new Map<string, string | undefined>();
  movedOff(sessionID: string, thread: string | undefined) {
    this.moved.set(sessionID, thread);
    this.unregister(sessionID);
  }
  /** That session is closed, and what it left here ends with this server, as it would have with its own. */
  forget(sessionID: string) {
    if (this.moved.delete(sessionID)) this.armIdle();
  }
  /** The session that moved off, of which `sessionID` is one or a subagent. */
  private movedRoot(sessionID: string): string | undefined {
    const seen = new Set<string>();
    for (let cur: string | undefined = sessionID; cur && !seen.has(cur); cur = this.parents.get(cur)) {
      if (this.moved.has(cur)) return cur;
      seen.add(cur);
    }
    return undefined;
  }

  /**
    Whether something of a session's runs on this server now: a command or a subagent OpenCode keeps in the background for it, or what a
    command of its sent off by itself (nohup), which ends with the server too: known by carrying the server's marker and the session's
    thread. One that doesn't answer counts as yes; an OpenCode that has no such list is judged by the processes alone.
  */
  async runsOf(sessionID: string, thread: string | undefined): Promise<boolean> {
    if (!this.alive) return false;
    const r = await this.request<{ data?: Json[] }>("GET", `/api/experimental/job?sessionID=${encodeURIComponent(sessionID)}&status=running&descendants=true`, undefined, AbortSignal.timeout(4000)).catch(() => null);
    if (!r || (Array.isArray(r.data?.data) && r.data.data.length > 0)) return true;
    if (!this.runValue || !thread) return false;
    const [here, its] = await Promise.all([markedPids({ name: RUN_ENV, value: this.runValue }), markedPids({ name: THREAD_ENV, value: thread })]).catch(() => [new Set<number>(), new Set<number>()]);
    return [...here].some((pid) => its.has(pid));
  }

  /** Traces `sessionID` (or any nested `parentID` chain) to its owning root `OpenCodeServerSession`. */
  rootOf(sessionID: string): { session: OpenCodeServerSession; isChild: boolean; parentID?: string } | undefined {
    const direct = this.sessions.get(sessionID);
    if (direct) return { session: direct, isChild: false };
    let cur = sessionID;
    const seen = new Set<string>();
    while (this.parents.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      const parent = this.parents.get(cur)!;
      const root = this.sessions.get(parent);
      if (root) return { session: root, isChild: true, parentID: this.parents.get(sessionID) };
      cur = parent;
    }
    return undefined;
  }

  async request<T = unknown>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<{ status: number; data?: T; text: string }> {
    if (this.closed) throw new Error("OpenCode server closed.");
    const r = await fetch(`${this.url}${path}`, {
      method,
      headers: {
        authorization: this.auth,
        accept: "application/json",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal,
      redirect: "error",
    });
    const text = r.status === 204 ? "" : await r.text().catch(() => "");
    let data: T | undefined;
    if (text && (text.startsWith("{") || text.startsWith("["))) {
      try {
        data = JSON.parse(text) as T;
      } catch {}
    }
    return { status: r.status, data, text };
  }

  private startSse() {
    const loop = async () => {
      let backoff = 250;
      while (!this.closed) {
        const ac = new AbortController();
        this.sseAbort = ac;
        try {
          const r = await fetch(`${this.url}/api/event`, { headers: { authorization: this.auth, accept: "text/event-stream" }, signal: ac.signal, redirect: "error" });
          if (!r.ok || !r.body) throw new Error(`SSE status ${r.status}`);
          backoff = 250;
          this.sseGeneration++;
          this.markSseReady?.();
          this.markSseReady = null;
          // After an SSE drop and reconnect, reconcile every live session so missed permissions or completions never hang a turn.
          if (this.sseGeneration > 1) {
            for (const s of this.sessions.values()) void s.reconcile(true);
          }
          const reader = r.body.getReader();
          const dec = new TextDecoder();
          const events = sseEvents();
          while (!this.closed) {
            const { value, done } = await reader.read();
            if (done) break;
            for (const payload of events(dec.decode(value, { stream: true }))) this.dispatchRaw(payload);
          }
        } catch {
          if (this.closed) break;
        }
        if (this.closed) break;
        await new Promise((ok) => setTimeout(ok, backoff));
        backoff = Math.min(2000, backoff * 2);
      }
    };
    void loop();
  }

  /**
    The models OpenCode lists in `dir`, as `parse` reads its answer (each with its effort levels and price: models.ts
    opencodeModelList), read once the folder's list is loaded (OPENCODE_MODELS); null when it lists none, can't say, or `signal`
    stopped the ask.
  */
  async models(dir: string, signal?: AbortSignal): Promise<ModelInfo[] | null>;
  async models<T>(dir: string, signal: AbortSignal | undefined, parse: (text: string) => T[] | null): Promise<T[] | null>;
  async models(dir: string, signal?: AbortSignal, parse: (text: string) => unknown[] | null = opencodeModelList): Promise<unknown[] | null> {
    await this.waitSse();
    const names = new Set([dir]);
    try {
      // OpenCode names a folder by its real path.
      names.add(realpathSync(dir));
    } catch {
      // Not there: asked as given.
    }
    const said = () => [...names].some((n) => this.modelsSaid.has(n));
    const read = async () => {
      const r = await this.request("GET", `/api/model?location[directory]=${encodeURIComponent(dir)}`, undefined, signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000)).catch(() => null);
      return r?.status === 200 ? parse(r.text) : null;
    };
    // Each pause lets go of `signal` as it ends: the agree loop pauses up to twenty times, and every listener left on the
    // look's signal stayed there until it was done with, past Node's warning at eleven.
    const pause = (ms: number) => new Promise<void>((ok) => {
      const stop = () => (clearTimeout(t), ok());
      const t = setTimeout(() => (signal?.removeEventListener("abort", stop), ok()), ms);
      signal?.addEventListener("abort", stop, { once: true });
    });
    if (!said()) {
      let heard = () => {};
      const word = new Promise<void>((ok) => (heard = ok));
      for (const n of names) this.modelsWaits.set(n, (this.modelsWaits.get(n) ?? new Set()).add(heard));
      try {
        // The first ask is what has OpenCode load the folder; what it answers is the empty list or the snapshot.
        await read();
        await Promise.race([word, pause(OPENCODE_MODELS.said)]);
      } finally {
        for (const n of names) {
          const waits = this.modelsWaits.get(n);
          waits?.delete(heard);
          if (waits && !waits.size) this.modelsWaits.delete(n);
        }
      }
    }
    let list = await read();
    if (said() || signal?.aborted || this.closed) return signal?.aborted ? null : list;
    const print = (l: unknown[] | null) => (l ? JSON.stringify(l) : "");
    let last = print(list);
    for (const end = Date.now() + OPENCODE_MODELS.agree; Date.now() < end; ) {
      await pause(OPENCODE_MODELS.every);
      if (signal?.aborted || this.closed) return null;
      const next = await read();
      if (next && print(next) === last) {
        for (const n of names) this.modelsSaid.add(n);
        return next;
      }
      list = next ?? list;
      last = print(next);
    }
    return list;
  }

  /**
    OpenCode said a folder's models are loaded, or have changed. Whoever waits for that folder hears it; a change nobody was
    waiting for, on OpenCode's own server, is passed on so the tool's list is asked again (onOpenCodeModels).
  */
  private modelsLoaded(dir: string) {
    this.modelsSaid.add(dir);
    const waits = this.modelsWaits.get(dir);
    this.modelsWaits.delete(dir);
    for (const heard of waits ?? []) heard();
    if (!waits?.size && this.own) modelsChanged();
  }

  private dispatchRaw(raw: string) {
    let ev: { type?: string; data?: Json; location?: { directory?: unknown } };
    try {
      ev = JSON.parse(raw) as typeof ev;
    } catch {
      return;
    }
    if (ev?.type === "model.updated") return this.modelsLoaded(typeof ev.location?.directory === "string" ? ev.location.directory : "");
    const type = ev?.type;
    const data = ev?.data;
    if (!type || !data || typeof data !== "object") return;
    // Record child session lineage immediately on session.created so every subsequent child event routes to its root.
    if (type === "session.created" && typeof data.sessionID === "string" && typeof data.parentID === "string") {
      this.parents.set(data.sessionID, data.parentID);
      if (this.isStopping(data.sessionID)) {
        this.markStopping(data.sessionID);
        void this.request("POST", `/api/session/${encodeURIComponent(data.sessionID)}/interrupt`).catch(() => {});
        return;
      }
      const found = this.rootOf(data.sessionID);
      if (found) found.session.onChildCreated(data.sessionID, data.parentID, data);
      return;
    }
    const sid = typeof data.sessionID === "string" ? data.sessionID : typeof (data.form as Json | undefined)?.sessionID === "string" ? String((data.form as Json).sessionID) : undefined;
    if (!sid) return;
    // Whether a turn's message reached the agent is its session's to hear even after a Stop, when it matters most (sent).
    if ((type === "session.inbox.delivered" || type === "session.inbox.cancelled") && typeof data.inboxID === "string") this.sessions.get(sid)?.inboxSaid(data.inboxID, type === "session.inbox.delivered");
    // The end of a run that was stopped is no end of the turn open now, whichever comes first (stopRun).
    if (EXECUTION_OVER.has(type) && this.sessions.get(sid)?.stoppedRunOver()) return;
    if (this.isStopping(sid)) {
      this.suppressStopped(sid, type, data);
      return;
    }
    const gone = this.moved.size ? this.movedRoot(sid) : undefined;
    if (gone !== undefined) {
      // A subagent it left works on; an ask of its has nobody here to answer it.
      if (sid === gone || type === "permission.asked") this.suppressStopped(sid, type, data);
      return;
    }
    const found = this.rootOf(sid);
    if (found) {
      found.session.onEvent(type, data, found.isChild ? sid : undefined);
      return;
    }
    // Recover child lineage if an event (like permission.asked) arrived before session.created or after SSE reconnect.
    if (this.sessions.size > 0 && (type === "permission.asked" || type === "form.created" || type.startsWith("session.execution.") || type.startsWith("session.tool.") || type === "session.status" || type === "session.idle")) {
      void this.probeAndReplay(sid, type, data);
    }
  }

  /**
    Interrupts what a session runs. The answer says whether a run was under way (2.6.6: `interrupted`), and that run's own word of
    its end comes after it on the event stream, up to 650 ms later (seen), when a turn may be open that it says nothing of: it ended
    your next message with no answer. The session is told to wait for that word (OpenCodeServerSession.stoppedRunOver).
  */
  async stopRun(sid: string, signal?: AbortSignal) {
    const s = this.sessions.get(sid);
    const [heard, due] = [s?.runsOver ?? 0, s?.stoppedRuns ?? 0];
    const r = await this.request<{ interrupted?: unknown; data?: { interrupted?: unknown } }>("POST", `/api/session/${encodeURIComponent(sid)}/interrupt`, undefined, signal);
    // Heard already, where more runs said they were over meanwhile than were still to say so.
    if (s && s.runsOver - heard <= due && (r.data?.interrupted ?? r.data?.data?.interrupted) === true) s.stoppedRuns++;
    return r;
  }

  /** Stops any late inbox wake-up or stray permission on a session Liner Code already stopped or closed. */
  private suppressStopped(sid: string, type: string, data: Json) {
    if (type === "permission.asked") {
      const reqId = String(data.id ?? "");
      if (reqId) void this.request("POST", `/api/session/${encodeURIComponent(sid)}/permission/${encodeURIComponent(reqId)}/reply`, { decision: "reject", message: "The session was stopped." }).catch(() => {});
      void this.stopRun(sid).catch(() => {});
      return;
    }
    if (type === "session.execution.started" || type === "session.inbox.enqueued" || (type === "session.status" && (data.status as Json | undefined)?.type === "busy")) {
      void this.stopRun(sid).catch(() => {});
    }
  }

  private async probeAndReplay(sid: string, type: string, data: Json) {
    let p = this.probing.get(sid);
    if (!p) {
      p = this.request<{ data?: Json }>("GET", `/api/session/${encodeURIComponent(sid)}`, undefined, AbortSignal.timeout(5000))
        .then((r) => {
          const info = r.data?.data;
          if (info && typeof info.parentID === "string") {
            this.parents.set(sid, info.parentID);
            if (this.isStopping(sid)) {
              this.markStopping(sid);
              return;
            }
            const found = this.rootOf(sid);
            if (found) found.session.onChildCreated(sid, info.parentID, info);
          }
        })
        .catch(() => {})
        .finally(() => void this.probing.delete(sid));
      this.probing.set(sid, p);
    }
    await p;
    if (this.isStopping(sid)) {
      this.suppressStopped(sid, type, data);
      return;
    }
    const found = this.rootOf(sid);
    if (found) found.session.onEvent(type, data, found.isChild ? sid : undefined);
  }

  /**
    Ends the server and everything it started. The promise settles once all of it has gone, for an engine that quits right
    after: a server that ignores SIGTERM would otherwise outlive the engine, whose own SIGKILL timer never fires.
  */
  shutdown(): Promise<void> {
    if (this.closed) return this.reaping ?? Promise.resolve();
    this.closed = true;
    clearTimeout(this.idleTimer);
    for (const t of this.stopping.values()) clearTimeout(t);
    this.stopping.clear();
    this.sseAbort?.abort();
    for (const s of this.sessions.values()) s.onDaemonLost();
    this.sessions.clear();
    this.parents.clear();
    const child = this.child;
    this.onDead?.();
    if (!child) return Promise.resolve();
    // Its tree, read first (CLOSE_LOOK_MS at most), since once it goes what it started is pid 1's.
    const up = child.exitCode === null && child.signalCode === null && child.pid && process.platform !== "win32";
    let timer: NodeJS.Timeout | undefined;
    const tree = up ? Promise.race([processes().then((all) => below(all, child.pid!), () => [] as Proc[]), new Promise<Proc[]>((r) => (timer = setTimeout(() => r([]), CLOSE_LOOK_MS)))]).finally(() => clearTimeout(timer)) : Promise.resolve([] as Proc[]);
    return this.reap(child, tree);
  }

  /** Ends `child`'s group, what was below it (`tree`), and whatever else carries its marker; once, however often it's asked. */
  private reap(child: ChildProcessWithoutNullStreams, tree: Proc[] | Promise<Proc[]>): Promise<void> {
    const mark = this.mark;
    this.mark = undefined;
    const ended = Promise.resolve(tree).then((left) => {
      child.stdin.end();
      killTree(child);
      return endAll([...left, ...(child.pid && child.exitCode === null && child.signalCode === null ? [{ pid: child.pid, ppid: process.pid, command: "opencode serve" }] : [])]).then(() => undefined, () => undefined);
    });
    const reaping = Promise.all([ended, ended.then(() => (mark ? endMarked(mark) : undefined))]).then(() => undefined);
    this.reaping = reaping;
    REAPING.add(reaping);
    void reaping.finally(() => REAPING.delete(reaping));
    return reaping;
  }
}

/** Ends every process that still carries `mark`, then lets its file go once nothing holds it. */
function endMarked(mark: Mark): Promise<void> {
  return marked(mark)
    .then((left) => endAll(left, () => marked(mark)))
    .then(() => undefined, () => undefined)
    .finally(() => mark.file && rmSync(mark.file, { force: true }));
}

/** Servers still being ended, which the engine's quit waits for (shutdownOpenCodeDaemons). */
const REAPING = new Set<Promise<void>>();

/** Shared daemon pool keyed by `(binaryPath, envFingerprint)` so sessions and subagents share one process. */
const DAEMONS = new Map<string, Promise<OpenCodeDaemon>>();

/** Who is told that OpenCode's own model list may have changed (onOpenCodeModels), and the pause that gathers a burst of changes into one telling. */
const MODEL_LISTENERS = new Set<() => void>();
let modelsTimer: NodeJS.Timeout | undefined;
/**
  Tells `fn` when OpenCode's own server says its models changed (a sign-in, a provider or plugin added, a folder loaded), so
  the tool's list is asked again while the app runs rather than at the next launch, 250 ms after the
  last of a burst.
*/
export function onOpenCodeModels(fn: () => void) {
  MODEL_LISTENERS.add(fn);
  return () => { MODEL_LISTENERS.delete(fn); };
}
function modelsChanged() {
  clearTimeout(modelsTimer);
  modelsTimer = setTimeout(() => {
    for (const fn of MODEL_LISTENERS) fn();
  }, 250);
  modelsTimer.unref?.();
}

/**
  OpenCode's own list with each model's levels and price, asked of its server for the empty folder `scratch`; null when it
  can't say, so the caller asks an ACP session instead and no level or price is made up. The shared server answers when one
  is up (a session is on it); otherwise one is started for the ask and ended after it, with all it started. It was `opencode
  api --standalone GET /api/model`, which asks a server the moment it starts: OpenCode 2.4.2 answers that with an empty list,
  since it loads a folder's models after its first ask, so no model ever had a level (OpenCodeDaemon.models waits for them).
  Only OpenCode 2 has this server API, so `version` (its --version line) must say 2 or later, and an unknown one isn't asked.
  Bounded by OPENCODE_LIST.ms and `signal`, so a listing that hangs never holds up the tool list or Check my tools.
*/
export async function opencodeModels(path: string, env: NodeJS.ProcessEnv, scratch: string, version: string | undefined, signal?: AbortSignal, timeout = OPENCODE_LIST.ms): Promise<ModelInfo[] | null> {
  if (!opencodeApiIn(version) || signal?.aborted) return null;
  mkdirSync(scratch, { recursive: true });
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  const stopped = () => stop.abort();
  signal?.addEventListener("abort", stopped, { once: true });
  let mine: OpenCodeDaemon | undefined;
  try {
    const shared = await DAEMONS.get(poolKeyFor(path, env))?.catch(() => undefined);
    if (shared?.alive) {
      shared.own = true;
      const list = await shared.models(scratch, stop.signal);
      // One that went idle and closed under the ask says nothing: a server of the ask's own is tried.
      if (list || stop.signal.aborted) return list;
    }
    mine = await OpenCodeDaemon.spawn(path, env, undefined, stop.signal);
    return await mine.models(scratch, stop.signal);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stopped);
    // Not waited for: the list is shown now, and a quit waits for the ending (shutdownOpenCodeDaemons).
    void mine?.shutdown();
  }
}

/** How long a newer catalogue is waited for, and how often it is looked for meanwhile, in ms (opencodeCatalogue). */
const CATALOGUE = { newer: 3000, every: 250 };
/**
  What OpenCode's catalogue says of `services`' models (endpoint-levels.ts), asked as opencodeModels asks, of a server started for it.
  OpenCode lists a service only once it has a key for it, so each is given the word "none" for one: listing sends
  a service nothing of the person's (2.6.7, watched through a proxy: it asks for its own catalogue, as it does by itself, and for
  OpenRouter reads the list OpenRouter shows anyone), and no key of theirs is near it.
  Its first answer is the catalogue it has, the one inside the program where it never fetched another, and the newest comes a second
  later (2.6.7: GLM 5.4 was in that alone). So while a model of `wanted` isn't in it, it is read again, for CATALOGUE.newer at most.
*/
export async function opencodeCatalogue(path: string, env: NodeJS.ProcessEnv, scratch: string, version: string | undefined, services: string[], wanted?: Promise<readonly string[]>, signal?: AbortSignal, timeout = 12_000): Promise<Catalogued[] | null> {
  if (!opencodeApiIn(version) || signal?.aborted || !services.length) return null;
  mkdirSync(scratch, { recursive: true });
  const stop = AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])]);
  const { [KEY_VAR]: _key, ...rest } = env;
  const config = { provider: Object.fromEntries(services.map((s) => [s, { options: { apiKey: "none" } }])), enabled_providers: services };
  let mine: OpenCodeDaemon | undefined;
  try {
    mine = await OpenCodeDaemon.spawn(path, { ...rest, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) }, undefined, stop);
    let list = await mine.models(scratch, stop, cataloguedIn);
    const ids = ((await wanted?.catch(() => [])) ?? []).map(plainModel);
    const lacks = () => ids.some((id) => !list?.some((m) => m.id === id));
    for (const end = Date.now() + CATALOGUE.newer; lacks() && Date.now() < end && !stop.aborted; ) {
      await new Promise((ok) => setTimeout(ok, CATALOGUE.every));
      list = (await mine.models(scratch, stop, cataloguedIn)) ?? list;
    }
    return list;
  } catch {
    return null;
  } finally {
    void mine?.shutdown();
  }
}

/** Acquires (or spawns) the shared `OpenCodeDaemon` for `bin` and `env`; `own` says a session of OpenCode itself asks, not an API endpoint's. */
export function sharedOpenCodeDaemon(bin: string, env: NodeJS.ProcessEnv, own = false, print = ""): Promise<OpenCodeDaemon> {
  const key = poolKeyFor(bin, env, print);
  const existing = DAEMONS.get(key);
  if (existing) {
    // One being checked after an unanswered Stop (doubt) is handed out once it has answered, or a new one once it's ended.
    return existing.then(async (d) => {
      await d.settled();
      if (d.alive) return (d.own ||= own), d;
      if (DAEMONS.get(key) === existing) DAEMONS.delete(key);
      return sharedOpenCodeDaemon(bin, env, own, print);
    });
  }
  const starting = OpenCodeDaemon.spawn(bin, env, () => {
    if (DAEMONS.get(key) === starting) DAEMONS.delete(key);
  }).then((d) => ((d.own = own), d), (e) => {
    if (DAEMONS.get(key) === starting) DAEMONS.delete(key);
    throw e;
  });
  DAEMONS.set(key, starting);
  return starting;
}

/** Shuts down every pooled `opencode serve` daemon (called on engine shutdown). */
export async function shutdownOpenCodeDaemons() {
  const all = [...DAEMONS.values()];
  DAEMONS.clear();
  // A server that went idle a moment ago may still be ending: the quit waits for that one too.
  await Promise.all([...all.map((p) => p.then((d) => d.shutdown(), () => undefined)), ...REAPING]);
}

/**
  One OpenCode session hosted on a shared `OpenCodeDaemon`. Implements `ProviderSession` with
  native in-process subagent streaming, per-child `stopAgent`/`steerAgent`, live token/cost usage,
  and full Liner Code permission enforcement across parent and child sessions alike.
*/
export class OpenCodeServerSession implements ProviderSession {
  private o: OpenOptions;
  private access: Access;
  private model: string;
  private effort: string;
  private daemon: OpenCodeDaemon | null = null;
  private getDaemon: (held: boolean, print: string, free?: number) => Promise<OpenCodeDaemon>;
  /** Whether the server it's on reads nothing of the project's own files (project-files.ts), whether there were any as it went there, and a print of the ones it runs. */
  private own: { held: boolean; some: boolean; print: string; /** What it keeps free of the window, and the place to compact that is for, where the person picked one (wants). */ free?: number; at?: number } = { held: false, some: false, print: "" };
  private fallbackOpen?: (o: OpenOptions) => ProviderSession;
  private fallback: ProviderSession | null = null;
  private sessionID: string | undefined;
  private serverName: string | undefined;
  private toldServer = false;
  private registeredMcps = new Set<string>();
  /** The add-ons this session holds on its server (OpenCodeDaemon.holdAddon), let go as it closes. */
  private heldAddons = new Set<string>();
  private sink: TurnSink | null = null;
  private signal: AbortSignal | null = null;
  private done: (() => void) | null = null;
  private fail: ((e: Error) => void) | null = null;
  private closed = false;
  private readRefused = false;
  /** Tool call metadata accumulated from `session.tool.input.started` + `called` + `progress`, by call id. */
  private calls = new Map<string, { name: string; input?: Json; output: string; started: number; /** Of what came back, what the row doesn't hold (CallSize). */ size?: CallSize }>();
  /** Active/completed native child subagents spawned by this session (or nested children), by child sessionID. */
  private agents = new Map<string, OpenCodeAgent>();
  /** Pending permission/form replies in flight so a turn waits until they settle. */
  private pendingAsks = 0;
  /** Whether the root session is currently executing a step; false while waiting on background subagents. */
  private parentBusy = false;
  /** Short settle timer after root + children go idle so a `<subagent>` inbox wake lands in the same turn. */
  private settleTimer: NodeJS.Timeout | undefined;
  /** Periodic reconciliation timer while a turn is open so missed SSE events never hang a turn. */
  private reconcileTimer: NodeJS.Timeout | undefined;
  private reconciling = false;
  private rootIdleMisses = 0;
  private lastEventAt = 0;
  /** Permission and form request IDs already handled (deduplicates SSE + reconciliation polls). */
  private seenPerms = new Set<string>();
  /** Subagents whose session OpenCode wouldn't take this session's rules for (ruleChild): held by being refused and stopped. */
  private unheld = new Set<string>();
  private seenForms = new Set<string>();
  /** Whether a command ran on this session since its model was last set: one that names a model leaves the session on it (turn). */
  private commanded = false;
  /** The cards the person said yes to for a step's reach outside the project, by the session and call that asked, until its own ask comes. */
  private shownFor = new Map<string, ApprovalRequest>();
  /** Each tool call's input as `session.tool.called` gave it, by call id (root and children): a shell ask names only its parts. */
  private inputs = new Map<string, Json>();
  /** A Stop's interrupt the server hasn't answered: on close, the server is asked whether it still answers at all (doubt). */
  private unanswered = false;
  /** The model the root session's step runs on, as its `session.step.started` names it ("provider/model"). */
  private stepModel: string | undefined;
  /** Each model's context window as the server lists it (contextWindows), by "provider/model": asked once a session. */
  private windows: Promise<Map<string, number>> | null = null;
  /** The notice a compaction under way updates when it ends. */
  private compactKey: string | null = null;
  /** Who asked for that compaction, as its start says; its failing doesn't. */
  private compactBy: "person" | "auto" = "auto";
  /** What its context held at its last step, and how much the model of that step holds. */
  private held: number | undefined;
  private size: { model: string; window: number } | undefined;
  /** What its server's settings say of compacting, asked once of each server it is on (compaction). */
  private rule: Promise<{ off: boolean; buffer?: number | string }> | null = null;
  /** Whether the root session started anything this turn (an execution, an inbox item): a command that starts nothing sends no event that ends its turn. */
  private begun = false;
  /** How many runs of the root session have said they are over, and how many that were stopped have yet to (OpenCodeDaemon.stopRun). */
  runsOver = 0;
  stoppedRuns = 0;
  /**
    The message the last turn sent, until OpenCode delivers it to the agent (`session.inbox.delivered`) or drops it
    (`session.inbox.cancelled`, as a Stop takes what's queued): a Stop that comes first can leave the agent never having it.
    Its inbox id once the prompt's reply says it.
  */
  private sent: { text: string; id?: string; known: Promise<void>; know: () => void } | null = null;
  /** What became of inbox items heard of before their prompt's reply named them, by id (the newest 50). */
  private fates = new Map<string, boolean>();
  /** What you sent that OpenCode never delivered, put in front of your next message (unsent.ts). */
  private unsent: string | undefined;
  /**
    Messages you sent while a turn ran (steer), by inbox id, until OpenCode delivers them: a Stop drains the inbox
    (interruptTree), and one it takes off goes in front of your next message like any other you sent that never arrived.
  */
  private steered = new Map<string, string>();
  /** Steers whose reply hasn't come yet, and the inbox items heard delivered meanwhile, which may be theirs. */
  private steering = 0;
  private landed = new Set<string>();
  /** Inbox items heard cancelled before a steer's reply named them (the newest 50). */
  private cancelled = new Set<string>();
  /** The person's checkout this session's worktree belongs to (checkoutOf), once looked for; null when it's none. */
  private checkout: string | null | undefined;
  /** A turn OpenCode began by itself that nobody runs yet (ownStart): its events so far, each with the subagent it is of. */
  private woke: { events: [type: string, data: Json, child: string | undefined][] } | null = null;
  /** Whether a command of its went to the background, whose end wakes it. */
  private left = false;
  /** Settle window in ms after subagents finish (shortened in tests). */
  settleMs = 1500;
  /** Interval in ms between active-turn reconciliation checks (shortened in tests). */
  reconcileMs = 8_000;

  constructor(o: OpenOptions, getDaemon: (held: boolean, print: string, free?: number) => Promise<OpenCodeDaemon>, fallbackOpen?: (o: OpenOptions) => ProviderSession) {
    this.o = o;
    this.access = o.access;
    this.model = o.model;
    this.effort = o.effort;
    this.getDaemon = getDaemon;
    this.fallbackOpen = fallbackOpen;
  }

  // No settled(): closing the last session on the shared `opencode serve` stops it a minute later (daemonIdleMs), and with it
  // whatever OpenCode started and left running (a dev server). It can't tell that apart, as its ACP driver can't, so the
  // runtime never closes it for idleness (Runtime.idleCheck).

  private async ensureReady(): Promise<OpenCodeDaemon | null> {
    if (this.fallback) return null;
    // OpenCode reads a project's own files as its server first looks at the folder, so a session goes on a server that leaves them
    // out until the person trusts the project, and moves when that changes. To run them can wait for its agents; to hold them can't.
    // One that runs them keeps to those it started with (OPENCODE_STILL), so changed ones that may run are another server's.
    const held = heldFor(this.o.cwd, this.access);
    const own = { held, some: ownFiles("opencode", this.o.cwd).length > 0, print: held ? "" : ownPrint("opencode", this.o.cwd), ...this.wants() };
    const files = own.held && !this.own.held ? this.own.some || own.some : !own.held && (own.print !== this.own.print || (this.own.held && own.some)) && !this.hasRunningChildren();
    // Another place to compact is another server's too, and can wait for all it left running: it is asked for again at each turn.
    this.waits = false;
    if (!files && own.free !== this.own.free && this.daemon?.alive && this.sessionID) this.waits = this.hasRunningChildren() || (await this.daemon.runsOf(this.sessionID, this.o.env[THREAD_ENV]));
    const moves = files || (own.free !== this.own.free && !this.waits);
    // Another model's pick may keep as much free: the same server, and another place.
    if (own.free === this.own.free) this.own.at = own.at;
    if (this.daemon?.alive && this.sessionID && !moves) return this.daemon;
    // Its server ended under it (hung after a Stop, or crashed), or it moves to another: the conversation is in OpenCode's database,
    // so that server resumes it, with this session's tools and environment handed to that one again.
    if (this.daemon && this.sessionID) this.leave(this.daemon, this.daemon.alive);
    let d: OpenCodeDaemon;
    try {
      d = await this.getDaemon(own.held, own.print, own.free);
    } catch (e) {
      // An ACP session can't be held to a chat that only talks, so a bot's never falls back to one.
      if (e instanceof NoV2Server && this.o.chat) throw new Error(e.old ? `${NO_BOT_CHAT} (${e.message})` : `OpenCode's server didn't start, which a bot's chat runs on: ${e.message}`);
      if (e instanceof NoV2Server && this.fallbackOpen && !this.closed) {
        this.fallback = this.fallbackOpen(this.o);
        return null;
      }
      throw e;
    }
    this.daemon = d;
    this.own = own;
    this.rule = null;
    // Held until this session is on it: closing the last session a minute before arms its idle timer, which could end it
    // while this one's Liner tools connect, and the first message failed with "OpenCode server closed."
    d.hold();
    this.settingUp = true;
    try {
      if (!this.closed) await this.setUp(d);
      return d;
    } finally {
      this.settingUp = false;
      // Closed as it was set up, its turn stopped meanwhile: close() left it to this. One left on the server counts as at work there,
      // so the server would never end.
      if (this.closed) {
        if (this.o.bare && this.sessionID) void d.request("DELETE", `/api/session/${encodeURIComponent(this.sessionID)}`, undefined, AbortSignal.timeout(5000)).catch(() => {});
        this.leave(d);
      }
      d.release();
    }
  }

  /** The servers it moved off, by the id it had there: what it left running there ends once it is closed. */
  private behind = new Map<OpenCodeDaemon, string>();
  /** Another place to compact waits for what it left running on its server (ensureReady). */
  private waits = false;
  compactWaits() {
    return this.fallback ? false : this.waits;
  }

  /** Takes this session off its server, for the next turn to put it on one again, resuming. `moves`: it goes to another, and what it left running stays. */
  private leave(d: OpenCodeDaemon, moves = false) {
    if (this.serverName && d.releaseMcp(this.serverName) && d.alive) void d.request("DELETE", `/api/experimental/mcp/${encodeURIComponent(this.serverName)}?location[directory]=${encodeURIComponent(this.o.cwd)}`, undefined, AbortSignal.timeout(5000)).catch(() => {});
    if (moves && this.sessionID) {
      d.movedOff(this.sessionID, this.o.env[THREAD_ENV]);
      this.behind.set(d, this.sessionID);
    } else if (d.alive && this.sessionID) d.unregister(this.sessionID);
    this.o = { ...this.o, resume: this.sessionID, fork: undefined };
    this.sessionID = undefined;
    this.serverName = undefined;
    this.registeredMcps.clear();
    for (const name of this.heldAddons) d.releaseAddon(this.o.cwd, name);
    this.heldAddons.clear();
    this.toldServer = false;
    // What the server it leaves had yet to say is never heard on the next.
    this.stoppedRuns = 0;
  }

  /** A run of this session is over: whether it was one that was stopped, whose end isn't the open turn's. */
  stoppedRunOver(): boolean {
    this.runsOver++;
    if (!this.stoppedRuns) return false;
    this.stoppedRuns--;
    return true;
  }

  /** Puts this session on its server: its Liner tools and add-ons, the session itself (new, resumed or forked), its environment. */
  private async setUp(d: OpenCodeDaemon): Promise<OpenCodeDaemon> {
    await d.waitSse();

    // OpenCode v2 scopes runtime MCP servers by `location[directory]`; without it, servers register on the daemon's cwd instead of the project folder.
    const locQuery = `location[directory]=${encodeURIComponent(this.o.cwd)}`;

    // Register per-session Liner MCP server under a tag scoped to this thread/worker + tool kit so sessions on the shared daemon never cross-talk and resumed sessions match their saved permissions.
    if (this.o.mcp && !this.serverName) {
      const name = mcpServerName(this.o);
      let up = false;
      const r = await d
        .request(
          "PUT",
          `/api/experimental/mcp/${encodeURIComponent(name)}?${locQuery}`,
          {
            config: {
              type: "local",
              command: [this.o.mcp.command, ...this.o.mcp.args],
              environment: this.o.mcp.env,
              timeout: { execution: LINER_WAIT_SEC * 1000 },
            },
          },
          AbortSignal.timeout(10_000),
        )
        .catch(() => null);
      if (r && r.status >= 200 && r.status < 300) {
        this.serverName = name;
        this.registeredMcps.add(name);
        d.holdMcp(name);
        // `PUT /api/experimental/mcp/:name` connects asynchronously ("pending" -> "connected"); wait briefly so tools are live before the first prompt.
        const tries = this.o.chat ? Math.ceil(OPENCODE_BOT_TOOLS.ms / 150) : 20;
        for (let i = 0; i < tries && !this.closed; i++) {
          const st = await d.request<{ data?: { name?: string; status?: { status?: string } }[] }>("GET", `/api/mcp?${locQuery}`, undefined, AbortSignal.timeout(3_000)).catch(() => null);
          if (!st || st.status !== 200 || !Array.isArray(st.data?.data)) break;
          const entry = st.data.data.find((x) => x.name === name);
          up = entry?.status?.status === "connected";
          if (!entry || up || entry.status?.status === "failed") break;
          await new Promise((res) => setTimeout(res, 150));
        }
      }
      // A bot with none of its tools could start no work, ask nothing and keep nothing, and would say it did: the turn says so instead.
      if (this.o.chat && !up) {
        if (this.serverName && d.releaseMcp(this.serverName)) void d.request("DELETE", `/api/experimental/mcp/${encodeURIComponent(this.serverName)}?${locQuery}`, undefined, AbortSignal.timeout(5000)).catch(() => {});
        this.serverName = undefined;
        throw new Error("The bot's own tools didn't start in OpenCode, so nothing was sent. Send your message again.");
      }
    }

    // Register user add-on connections (unless sealed or security scan).
    let came = false;
    if (!this.o.sealed && !this.o.scan) {
      for (const c of this.o.connections ?? []) {
        const name = addonName(c.name);
        if (this.registeredMcps.has(name)) continue;
        const config = c.http
          ? { type: "remote", url: c.http.url, ...(c.http.headers ? { headers: c.http.headers } : {}) }
          : { type: "local", command: [c.stdio!.command, ...c.stdio!.args], ...(c.stdio!.env ? { environment: c.stdio!.env } : {}) };
        await d.dropped(this.o.cwd, name);
        const r = await d.request("PUT", `/api/experimental/mcp/${encodeURIComponent(name)}?${locQuery}`, { config }, AbortSignal.timeout(10_000)).catch(() => null);
        if (r && r.status >= 200 && r.status < 300) {
          this.registeredMcps.add(name);
          this.heldAddons.add(name);
          if (d.holdAddon(this.o.cwd, name)) came = true;
        }
      }
    }
    // The folder's other sessions on this server would have this one's add-ons too, at their own level: they deny them now.
    if (came) d.addonsChanged(this.o.cwd, this);

    const rules = this.rules();
    const modelRef = parseModelRef(this.model, this.effort);
    const agent = await this.agentFor(d, locQuery);

    if (this.o.resume && this.o.fork) {
      const r = await d.request<{ data?: { id?: string } }>("POST", `/api/session/${encodeURIComponent(this.o.resume)}/fork`, {});
      if (r.status < 200 || r.status >= 300 || !r.data?.data?.id) {
        this.o = { ...this.o, resume: undefined, fork: undefined };
        throw new ResumeFailed(`OpenCode couldn't fork session ${this.o.resume} (${r.status}).`);
      }
      this.sessionID = r.data.data.id;
      // A fork keeps the rules it was forked with: this session's go in their place, as on a resume. One that didn't take them would
      // run on the other session's (a side chat with the lead's subagents, say), so it goes, and this starts over with the conversation.
      const w = await d.request("PATCH", `/api/session/${encodeURIComponent(this.sessionID)}`, { permissions: rules }, AbortSignal.timeout(10_000)).catch(() => null);
      if (!w || w.status < 200 || w.status >= 300) {
        void d.request("DELETE", `/api/session/${encodeURIComponent(this.sessionID)}`, undefined, AbortSignal.timeout(5000)).catch(() => {});
        this.sessionID = undefined;
        this.o = { ...this.o, resume: undefined, fork: undefined };
        throw new ResumeFailed("OpenCode wouldn't take this session's own rules on the fork.");
      }
    } else if (this.o.resume) {
      const r = await d.request<{ data?: { id?: string; permissions?: PermRule[] } }>("GET", `/api/session/${encodeURIComponent(this.o.resume)}`);
      // 400: an id that is no OpenCode session's at all (another tool's, say), which every turn after would have been refused for too.
      if (r.status === 404 || r.status === 400) {
        const old = this.o.resume;
        this.o = { ...this.o, resume: undefined, fork: undefined };
        throw new ResumeFailed(`OpenCode session ${old} is no longer on this server.`);
      }
      if (r.status < 200 || r.status >= 300 || !r.data?.data?.id) throw new Error(`OpenCode couldn't load session ${this.o.resume} (${r.status}).`);
      // Its saved rules are brought to this session's own (its Liner server's name, its level's subagents, your denies) rather than
      // the conversation started over: a server name from before a restart, or rules an older Liner Code wrote, would hold it back.
      // Only a server that
      // won't take them starts over, with the conversation so far.
      if (!sameRules(r.data.data.permissions, rules)) {
        const w = await d.request("PATCH", `/api/session/${encodeURIComponent(r.data.data.id)}`, { permissions: rules }, AbortSignal.timeout(10_000)).catch(() => null);
        if (!w || w.status < 200 || w.status >= 300) {
          this.o = { ...this.o, resume: undefined, fork: undefined };
          throw new ResumeFailed("OpenCode session permissions changed for Liner tools.");
        }
      }
      this.sessionID = r.data.data.id;
      // On the default, the model OpenCode uses by default: the conversation stays on the one it was on otherwise.
      const ref = await this.modelRefOf(d);
      if (ref) await d.request("POST", `/api/session/${encodeURIComponent(this.sessionID)}/model`, { model: ref }).catch(() => {});
    } else {
      const r = await d.request<{ data?: { id?: string } }>("POST", "/api/session", {
        location: { directory: this.o.cwd },
        ...(modelRef ? { model: modelRef } : {}),
        ...(agent ? { agent } : {}),
        ...(this.o.chat ? { title: BOT_TITLE } : {}),
        permissions: rules,
      });
      if (r.status < 200 || r.status >= 300 || !r.data?.data?.id) throw new Error(`OpenCode couldn't create session (${r.status}): ${r.text.slice(0, 200)}`);
      this.sessionID = r.data.data.id;
    }

    // This session's own environment for the commands it runs, before anything runs (sessionEnv).
    await this.giveEnv(d, this.sessionID);
    d.register(this.sessionID, this);

    // Attach soul + per-session Liner MCP tool naming note as a durable instruction entry.
    // A bot's chat is told its tools by those very names (chatNames).
    const serverNote = this.serverName && !this.o.chat
      ? `Liner Code's tools are on the MCP server ${this.serverName} now: call each as ${this.serverName}_<tool> (for example ${(this.o.swarm ? ["swarm_manage", "swarm_post", "swarm_read"] : ["browser_open", "browser_read"]).map((t) => `${this.serverName}_${t}`).join(", ")}).`
      : "";
    // Its instructions are words, which a server that leaves out the project's files doesn't read: told here, by the names OpenCode reads.
    const words = this.own.held ? projectWordsFor(this.o.cwd, ["AGENTS.md", "CLAUDE.md"]) : undefined;
    const instructions = [this.o.chat ? chatNames(this.o.soul.trim(), this.serverName) : this.o.soul?.trim(), words, serverNote].filter(Boolean).join("\n\n");
    if (instructions) {
      const told = await d.request("PUT", `/api/experimental/session/${encodeURIComponent(this.sessionID)}/instructions/entries/liner`, { value: instructions }).catch(() => null);
      // A bot that wasn't told who it is and what it may do isn't one: its turn doesn't go.
      if (this.o.chat && !(told && told.status >= 200 && told.status < 300)) {
        this.leave(d);
        throw new Error("OpenCode didn't take the bot's instructions, so nothing was sent. Send your message again.");
      }
    }

    return d;
  }

  /**
    The agent of OpenCode's a new session runs as, where the person's default isn't the one: a bot's chat always has its own, and a
    bot's work one that isn't in plan mode (OpenCode lists the default first). Any other session has the person's.
  */
  private async agentFor(d: OpenCodeDaemon, locQuery: string): Promise<string | undefined> {
    if (this.o.chat) return this.o.bare ? BARE_AGENT : BOT_AGENT;
    if (!this.o.botWork) return undefined;
    const r = await d.request<{ data?: { id?: unknown; mode?: unknown; hidden?: unknown }[] }>("GET", `/api/agent?${locQuery}`, undefined, AbortSignal.timeout(5000)).catch(() => null);
    const list = r?.status === 200 && Array.isArray(r.data?.data) ? r.data.data : [];
    return list.find((a) => a?.mode !== "subagent" && a?.hidden !== true)?.id === "plan" ? WORK_AGENT : undefined;
  }

  /**
    Whether the server would read approvals saved in OpenCode for this folder after all (acp.ts savedApprovalsOn), from the
    settings it says it read (`GET /api/config`, lowest priority first), your organization's included. A server that won't say
    is judged from your files and the settings Liner Code handed it, as the ACP driver judges them.
  */
  private async savedOn(d: OpenCodeDaemon): Promise<boolean> {
    const entries = await this.settingsOf(d);
    if (!entries) return opencodeSavedOn(this.o.cwd, { ...this.o.env, OPENCODE_CONFIG_CONTENT: daemonConfigContent(this.o.env) });
    return savedApprovalsOn(entries.flatMap((e) => (e && typeof e === "object" && (e as Json).type === "document" ? [policiesIn(((e as Json).info ?? {}) as Json)] : [])));
  }

  /** What the server read its settings from for this folder, lowest priority first (`GET /api/config`): documents with what they say, and folders by their path. Undefined from one that won't say. */
  private async settingsOf(d: OpenCodeDaemon): Promise<unknown[] | undefined> {
    const r = await d.request<unknown>("GET", `/api/config?location[directory]=${encodeURIComponent(this.o.cwd)}`, undefined, AbortSignal.timeout(5000)).catch(() => null);
    const body = r?.status === 200 ? r.data : undefined;
    return Array.isArray(body) ? body : Array.isArray((body as Json | undefined)?.data) ? ((body as Json).data as unknown[]) : undefined;
  }

  /** The first shell line OpenCode would run by itself as it reads a command (shellLineIn), by the settings it says it read, else by the files here. */
  private async shellLineOf(d: OpenCodeDaemon, command: { name: string; text: string }): Promise<string | undefined> {
    const entries = (await this.settingsOf(d)) ?? opencodeRead(this.o.cwd, { ...this.o.env, OPENCODE_CONFIG_CONTENT: daemonConfigContent(this.o.env) });
    return shellLineIn(command, entries.filter((e): e is Json => e !== null && typeof e === "object"));
  }

  /** This session going on its server (ensureReady), kept past a Stop: the next turn waits for it. */
  private readying: Promise<OpenCodeDaemon | null> | null = null;
  /** Whether it is being put there now (setUp). */
  private settingUp = false;

  async turn(text: string, sink: TurnSink, signal: AbortSignal, attached?: string[], said: TurnText = {}): Promise<void> {
    if (this.closed) throw new Error("This OpenCode session was closed.");
    if (!this.fallback && !signal.aborted) await Promise.race([askToTrust("opencode", { ...this.o, access: this.access }, sink, signal), new Promise<void>((r) => signal.addEventListener("abort", () => r(), { once: true }))]);
    const stopped = new Promise<void>((r) => (signal.aborted ? r() : signal.addEventListener("abort", () => r(), { once: true })));
    if (this.fallback && !this.readying) return this.fallback.turn(text, sink, signal, attached, said);
    // One a Stop left on its way is waited for rather than begun again beside it. That it couldn't be resumed is this turn's to
    // hear; anything else that went wrong with it is tried again.
    const left = this.readying;
    // Stopped while it waited on a card, or before anything: nothing starts for it.
    const ready = signal.aborted ? null : left ? left.then(() => this.ensureReady(), (e: unknown) => (e instanceof ResumeFailed ? Promise.reject(e) : this.ensureReady())) : this.ensureReady();
    if (ready) {
      this.readying = ready;
      ready.catch(() => {});
      await Promise.race([ready.catch(() => {}), stopped]);
    }
    // Stopped while OpenCode was starting: nothing was asked of it yet, so your message goes with the next one. A "/word" may be one of its commands, which is no word to keep.
    if (!ready || signal.aborted) {
      if (said.own !== undefined && !COMPACT.test(text) && !COMPACT.test(said.own) && (this.o.chat || !commandOf(text))) this.unsent = moreUnsent(besides(this.unsent, said.own), said.own);
      return;
    }
    this.readying = null;
    // A resume that starts over sends the conversation so far, which has the message OpenCode never got: it isn't carried as well.
    const d = await ready.catch((e: unknown) => {
      if (e instanceof ResumeFailed) this.unsent = undefined;
      throw e;
    });
    if (this.closed) throw new Error("This OpenCode session was closed.");
    if (!d) {
      // An OpenCode with no server of this kind goes on over ACP, with what a Stop kept from it as it started.
      const had = besides(said.own !== undefined ? this.unsent : undefined, said.own);
      if (said.own !== undefined) this.unsent = undefined;
      return this.fallback!.turn(withUnsent(had, text), sink, signal, attached, had ? { ...said, own: moreUnsent(had, said.own!) } : said);
    }
    // Below Full each step has to reach Liner Code as an ask; with your settings putting saved approvals back, one OpenCode saved
    // would go by itself, so the turn doesn't run rather than seem to hold a level it can't.
    if (this.access !== "full" && (await this.savedOn(d))) throw new Error(OPENCODE_SAVED_ON);
    const sid = this.sessionID!;
    // "/name args" naming one of the folder's commands runs it (POST /api/session/:id/command) rather than going to the model
    // as words, as OpenCode's own app does. Only a bare one: one
    // with files goes as a message. A "/word" OpenCode doesn't know goes as a message too.
    // In a bot's chat a "/word" is only words: a command of the person's may run a shell line as it is read, with no tool called.
    const asked = !attached?.length && !COMPACT.test(text) && !this.o.chat ? commandOf(text) : undefined;
    const command = asked && !signal.aborted && (await this.commandNames(d, asked.name, stopped)).has(asked.name) ? asked : undefined;
    // Where nothing may run, a command OpenCode would run a shell line of as it reads it isn't sent: it runs it with no ask Liner Code could refuse.
    const line = command && !signal.aborted && (this.access === "read" || this.o.side || this.o.scan) ? await this.shellLineOf(d, command) : undefined;
    if (line !== undefined && !signal.aborted) return sink.notice(runsByItself(command!.name, line));
    // Words for the model, not a /compact or a command.
    const plain = !command && !COMPACT.test(text);
    // Your own words in them, as the runtime says them (not what Liner Code wrote around them): only they are kept when
    // OpenCode never got them.
    const own = plain && said.own !== undefined && !COMPACT.test(said.own) ? said.own : undefined;
    // The last turn was stopped before it was known whether OpenCode delivered its message: its inbox says, which may come
    // just after the Stop. One still unknown is taken as delivered, as it may yet be.
    if (this.sent) await within(this.sent.known, 1500, stopped);
    if (this.sent) this.settle(this.sent, false);
    // It began a turn by itself that nobody ran yet (ownStart): what it said shows with yours, and it ends there. What woke it is
    // in the conversation already, so the agent reads it with your message.
    const woke = this.woke;
    this.woke = null;
    if (woke && !woke.events.some(([type, , child]) => !child && EXECUTION_OVER.has(type))) await this.interruptTree(d, sid).catch(() => {});
    // Stopped before it began: nothing of a turn is set up, since the cleanup below runs only for a turn that starts. Nothing
    // was sent either, so your message goes with the next one.
    if (signal.aborted) {
      if (own !== undefined) this.unsent = moreUnsent(besides(this.unsent, own), own);
      return;
    }
    // A command of the person's that names a model leaves the session on it (2.6.7). On an API endpoint, whose session has no other
    // provider's, every message after it failed then, and its compaction too, so the endpoint's model is put back first.
    if (this.commanded && serviceOf(this.o)) {
      const ref = await this.modelRefOf(d);
      if (ref) await d.request("POST", `/api/session/${encodeURIComponent(sid)}/model`, { model: ref }, AbortSignal.timeout(5000)).catch(() => null);
    }
    this.commanded = Boolean(command);
    // Named only as something goes to it: one named and then stopped, closed or failed before that would be picked up again as if it knew the conversation.
    sink.session(sid);
    const over = this.begin(d, sid, sink, signal);
    for (const [type, data, child] of woke?.events ?? []) if (/^session\.(?:text|reasoning|tool|usage)\./.test(type)) this.onEvent(type, data, child);
    const files = this.handed(attached);

    // A message of yours OpenCode never got goes in front of this one, and is kept again if this one doesn't reach it either.
    const carried = own !== undefined ? besides(this.unsent, own) : undefined;
    const words = withUnsent(carried, this.o.chat ? chatNames(text, this.serverName) : text);
    // The swarm's tool names go with words for the model, never as a command's arguments: a command leaves them for the next message.
    const promptText =
      this.o.swarm && this.serverName && !this.toldServer && plain
        ? `(Liner Swarm MCP tools on this session are ${this.serverName}_swarm_manage, ${this.serverName}_swarm_post, and ${this.serverName}_swarm_read — call them by these exact names.)\n\n${words}`
        : words;
    if (this.o.swarm && this.serverName && plain) this.toldServer = true;
    let sent: OpenCodeServerSession["sent"] = null;
    if (own !== undefined) {
      this.unsent = undefined;
      let know = () => {};
      const known = new Promise<void>((r) => (know = r));
      sent = this.sent = { text: moreUnsent(carried, own), known, know };
    }

    try {
      await new Promise<void>((resolveTurn, rejectTurn) => {
        this.done = resolveTurn;
        this.fail = rejectTurn;
        // The prompt isn't cut off by Stop: its reply names the inbox item, whose delivery or cancelling says whether the agent got it.
        const send = COMPACT.test(text)
          ? d.request("POST", `/api/session/${encodeURIComponent(sid)}/compact`, {}, signal)
          : command
            ? this.runCommand(d, sid, command, signal)
            : this.prompt(d, sid, promptText, files, signal);
        send.then(
          (r) => {
            if (r.status < 200 || r.status >= 300) {
              // Not taken: after a Stop it goes with your next message, else the turn fails, saying why.
              if (sent) this.settle(sent, signal.aborted);
              if (signal.aborted) return;
              const msg = ((r.data as Json | undefined)?.message ?? (r.data as Json | undefined)?.error ?? r.text) || `OpenCode answered ${r.status}`;
              this.failTurn(new Error(String(msg).slice(0, 300)));
              return;
            }
            if (!sent) return;
            const id = (r.data as { data?: { id?: unknown } } | undefined)?.data?.id;
            // One with no id to follow is taken as delivered.
            if (typeof id !== "string") return this.settle(sent, false);
            sent.id = id;
            const fate = this.fates.get(id);
            if (fate !== undefined) this.settle(sent, !fate);
          },
          (e) => {
            if (sent) this.settle(sent, signal.aborted);
            if (!signal.aborted) this.failTurn(e instanceof Error ? e : new Error(String(e)));
          },
        );
      });
    } finally {
      // A turn that ended without a Stop had your message, or failed where you saw it: only a stopped one is left to its inbox to say.
      if (sent && !signal.aborted) this.settle(sent, false);
      over();
    }
  }

  /** Opens a turn on this session: where its events go from now, a Stop that ends it, and a look now and then for an event that got lost. What it returns closes it. */
  private begin(d: OpenCodeDaemon, sid: string, sink: TurnSink, signal: AbortSignal): () => void {
    d.clearStopping(sid);
    this.sink = sink;
    this.signal = signal;
    this.readRefused = false;
    this.parentBusy = true;
    this.begun = false;
    this.rootIdleMisses = 0;
    this.lastEventAt = Date.now();
    clearTimeout(this.settleTimer);
    this.settleTimer = undefined;
    clearInterval(this.reconcileTimer);
    this.reconcileTimer = undefined;
    this.calls.clear();
    this.shownFor.clear();
    // A subagent an earlier turn ran has ended (a turn can't end while one runs, and Stop stops them): kept, it made every
    // later turn wait out the settle window for a `<subagent>` wake it can't send, and a Stop mark it again. Its row stays drawn.
    for (const [id, a] of this.agents) if (a.status !== "running") this.agents.delete(id);

    // Stop ends the turn once the server has answered its interrupt, which ends the execution and its commands (one that ignores
    // signals too), as the ACP driver waits for its cancel. A server that never answers is hung (frozen, wedged): it's asked
    // whether it answers at all, and ended if not (doubt), so the next message gets a new one that resumes the conversation,
    // where it used to wait on it for good, and every OpenCode session with it. The runtime gives up on the turn at 15 seconds
    // (Runtime.untilStopped) and closes this, which asks too (close); this waits a little longer, for a caller that doesn't.
    const onAbort = () => {
      this.unanswered = true;
      this.interruptTree(d, sid, CANCEL_MS + 500).then(
        () => {
          this.unanswered = false;
          this.finishTurn();
        },
        async () => {
          await d.doubt(Math.min(3000, Math.max(100, CANCEL_MS)));
          if (!d.alive && this.done) this.sink?.notice(`OpenCode hadn't stopped ${Math.round(CANCEL_MS / 1000)} seconds after Stop, so Liner Code ended it. It picks up again on your next message.`);
          this.finishTurn();
        },
      );
    };
    signal.addEventListener("abort", onAbort, { once: true });

    if (this.reconcileMs > 0) {
      this.reconcileTimer = setInterval(() => void this.reconcile(false), this.reconcileMs);
      this.reconcileTimer.unref?.();
    }
    return () => {
      signal.removeEventListener("abort", onAbort);
      clearTimeout(this.settleTimer);
      this.settleTimer = undefined;
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = undefined;
      this.parentBusy = false;
      // A compaction the turn's end cut short (a Stop) may never say so: its line is this turn's to end, not the next one's.
      if (this.compactKey) sink.notice(`OpenCode couldn't compact the conversation${signal.aborted ? ": it was stopped" : "."}`, this.compactKey, { compact: { state: "failed", by: this.compactBy, ...(signal.aborted ? { why: "it was stopped" } : {}) } });
      this.compactKey = null;
      this.sink = null;
      this.signal = null;
      this.done = null;
      this.fail = null;
    };
  }

  /**
    OpenCode began a turn by itself with none of Liner Code's open: a command it left in the background ended, say, and it goes on about
    that (2.6.6: one wrote a file after its turn had ended, and nothing showed it). The runtime runs it as a turn of its own, on
    the timeline and at the session's level; until then its events wait here, its asks too. With nobody to run it, it is stopped, and
    in a bot's chat too, unless it answers a message of yours: one sent into a turn just as that ended starts a run of its own, and
    stopped there it stood in the chat as sent and was never answered.
  */
  private ownStart(d: OpenCodeDaemon, sid: string, data: Json) {
    const stop = () => void this.interruptTree(d, sid).catch(() => {});
    const answers = this.steering > 0 || this.steered.size > 0;
    if (!this.o.wake || (this.o.chat && !answers)) return stop();
    const w: NonNullable<OpenCodeServerSession["woke"]> = { events: [["session.execution.started", data, undefined]] };
    this.woke = w;
    this.o.wake({
      ...(answers ? { answers } : this.left ? { why: "a command it left in the background ended" } : {}),
      pending: () => this.woke === w,
      run: async (sink, signal) => {
        if (this.woke !== w || this.sink || signal.aborted) return;
        this.woke = null;
        const over = this.begin(d, sid, sink, signal);
        try {
          await new Promise<void>((done, fail) => {
            this.done = done;
            this.fail = fail;
            for (const [type, x, child] of w.events) this.onEvent(type, x, child);
          });
        } finally {
          over();
        }
      },
      cancel: () => {
        if (this.woke !== w) return;
        this.woke = null;
        stop();
      },
    });
  }

  /**
    The commands OpenCode has for this folder (GET /api/command): its own, the project's and its plugins'. Asked on each
    "/word", since a folder's change. A server new to the folder fills its list in steps (2.4.2, seen: none at first, then
    its own, then the project's 100 to 230 ms later), so the first time, or while the "/" menu has a command it lacks, it's
    asked again every 100 ms until it has the name or stays the same three times, about a second and a half at most,
    unless Stop comes. An empty one after that is the last list this server gave the folder.
  */
  private async commandNames(d: OpenCodeDaemon, name: string, stopped: Promise<void>): Promise<Set<string>> {
    const cwd = this.o.cwd;
    let gone = false;
    void stopped.then(() => (gone = true));
    const ask = async () => {
      const r = await d.request<{ data?: { name?: unknown }[] }>("GET", `/api/command?location[directory]=${encodeURIComponent(cwd)}`, undefined, AbortSignal.timeout(3000)).catch(() => null);
      const list = r?.status === 200 && Array.isArray(r.data?.data) ? r.data.data : [];
      return new Set(list.flatMap((c) => (typeof c?.name === "string" ? [c.name] : [])));
    };
    const menu = () => Boolean(heardCommands("opencode", cwd)?.some((c) => c.name === name));
    let names = await ask();
    for (let i = 0, same = 0; i < 15 && same < 3 && !gone && !names.has(name) && (!d.commandsIn.has(cwd) || menu()); i++) {
      await within(stopped, 100, stopped);
      if (gone) break;
      const next = await ask();
      same = next.size && next.size === names.size && [...next].every((n) => names.has(n)) ? same + 1 : 0;
      names = next;
    }
    if (names.size) d.commandsIn.set(cwd, names);
    return names.size ? names : (d.commandsIn.get(cwd) ?? names);
  }

  /**
    Runs one of OpenCode's commands (POST /api/session/:id/command, `{ name, text }` with its arguments as text). One that never
    calls the model starts no execution, so no event would end its turn: once its reply is in, a turn that started nothing,
    with the session not running, nothing in its inbox and nothing added to its history, ends.
    Stopped before it was sent, it isn't: Stop's interrupt ends the turn.
  */
  private async runCommand(d: OpenCodeDaemon, sid: string, command: { name: string; text: string }, signal: AbortSignal): Promise<{ status: number; data?: unknown; text: string }> {
    const at = `/api/session/${encodeURIComponent(sid)}`;
    // Where its history stood before, so what the command added can be told from what was there (null: none; undefined: unknown).
    const newest = await d.request<{ data?: { id?: unknown }[] }>("GET", `${at}/message?order=desc&limit=1`, undefined, AbortSignal.timeout(5000)).catch(() => null);
    const before = newest?.status === 200 && Array.isArray(newest.data?.data) ? (typeof newest.data.data[0]?.id === "string" ? newest.data.data[0].id : null) : undefined;
    if (signal.aborted) return { status: 204, text: "" };
    const done = this.done;
    const r = await d.request("POST", `${at}/command`, { name: command.name, text: command.text });
    if (r.status < 200 || r.status >= 300 || signal.aborted || before === undefined || this.begun || this.done !== done) return r;
    const limit = AbortSignal.timeout(5000);
    const [active, inbox, history] = await Promise.all([
      d.request<{ data?: Record<string, unknown> }>("GET", "/api/session/active", undefined, limit).catch(() => null),
      d.request<{ data?: unknown[] }>("GET", `${at}/inbox`, undefined, limit).catch(() => null),
      d.request<{ data?: { id?: unknown; type?: unknown }[] }>("GET", `${at}/message?order=desc&limit=20`, undefined, limit).catch(() => null),
    ]);
    if (this.begun || this.done !== done || signal.aborted) return r;
    // What it couldn't tell is left to the turn's events, and to reconcile.
    const running = active?.status === 200 && active.data?.data && typeof active.data.data === "object" ? sid in active.data.data : undefined;
    const queued = inbox?.status === 200 && Array.isArray(inbox.data?.data) ? inbox.data.data.length > 0 : undefined;
    const list = history?.status === 200 && Array.isArray(history.data?.data) ? history.data.data : undefined;
    if (running !== false || queued !== false || !list) return r;
    // An execution that already ended left history behind, and its events may still trail the reply.
    const added: { type?: unknown }[] = [];
    for (const m of list) {
      if (m?.id === before) break;
      added.push(m);
    }
    if (added.some((m) => m?.type === "user" || m?.type === "assistant" || m?.type === "idle")) return r;
    this.parentBusy = false;
    this.finishTurn();
    return r;
  }

  /**
    An item of this session's inbox was delivered to the agent or cancelled, heard whatever the turn (OpenCodeDaemon.dispatchRaw):
    a Stop's turn has ended by the time it cancels what's queued (interruptTree).
  */
  inboxSaid(id: string, delivered: boolean) {
    const steer = this.steered.get(id);
    if (steer !== undefined) {
      this.steered.delete(id);
      if (!delivered) this.unsent = moreUnsent(this.unsent, steer);
      return;
    }
    if (delivered && this.steering) this.landed.add(id);
    if (!delivered) {
      this.cancelled.add(id);
      if (this.cancelled.size > 50) this.cancelled.delete(this.cancelled.values().next().value!);
    }
    const sent = this.sent;
    if (sent?.id === id) this.settle(sent, !delivered);
    else if (sent && !sent.id) {
      this.fates.set(id, delivered);
      if (this.fates.size > 50) this.fates.delete(this.fates.keys().next().value!);
    }
  }

  /** Whether the message the last turn sent reached the agent: one it never got goes in front of your next message. */
  private settle(sent: NonNullable<OpenCodeServerSession["sent"]>, dropped: boolean) {
    if (this.sent !== sent) return;
    this.sent = null;
    this.fates.clear();
    if (dropped) this.unsent = moreUnsent(this.unsent, sent.text);
    sent.know();
  }

  /**
    OpenCode 2's server compacts on request (POST /api/session/:id/compact), so /compact is its own; the ACP session an older
    OpenCode falls back to says for itself.
  */
  canCompact(): boolean {
    return this.fallback ? Boolean(this.fallback.canCompact?.()) : true;
  }

  /** The context window OpenCode lists for `model` ("provider/model"), asked of its model list once a session. */
  private async windowOf(d: OpenCodeDaemon, model: string | undefined): Promise<number | undefined> {
    if (!model) return undefined;
    this.windows ??= d
      .request("GET", `/api/model?location[directory]=${encodeURIComponent(this.o.cwd)}`, undefined, AbortSignal.timeout(5000))
      .then((r) => {
        const out = contextWindows(r.status === 200 ? ((r.data as { data?: unknown } | undefined)?.data ?? []) : []);
        // A list that hasn't loaded yet (OpenCode answers an empty one for its first moments) is asked again next time.
        if (!out.size) this.windows = null;
        return out;
      })
      .catch(() => ((this.windows = null), new Map<string, number>()));
    return (await this.windows).get(model);
  }

  /** How big a context `model` works in here, and where OpenCode compacts it: as it was told for this session (`own.free`), else by its settings. */
  private async sized(d: OpenCodeDaemon, model: string | undefined): Promise<Pick<Usage, "contextWindow" | "compactAt" | "modelWindow"> | undefined> {
    const window = await this.windowOf(d, model);
    if (!window || !model) return undefined;
    this.size = { model, window };
    const { free, at } = this.own;
    if (free !== undefined && at !== undefined) return { contextWindow: Math.min(at, window), compactAt: opencodeAt(window, free), ...(window > at ? { modelWindow: window } : {}) };
    const rule = await this.compaction(d);
    return { contextWindow: window, ...(rule.off ? {} : { compactAt: opencodeAt(window, rule.buffer) }) };
  }
  /** Whether the settings of its server switch compacting off, and what they keep free of the window: the last word on each stands. */
  private compaction(d: OpenCodeDaemon) {
    return (this.rule ??= this.settingsOf(d).then((entries) => {
      const said = (entries ?? []).map((e) => ((e as { info?: { compaction?: { auto?: unknown; buffer?: unknown } } } | null)?.info ?? {}).compaction).filter((c) => c !== undefined && c !== null);
      const buffer = said.map((c) => c!.buffer).findLast((b) => typeof b === "number" || typeof b === "string") as number | string | undefined;
      return { off: said.map((c) => c!.auto).findLast((a) => typeof a === "boolean") === false, ...(buffer !== undefined ? { buffer } : {}) };
    }));
  }
  /**
    What its server is to keep free of the window so it compacts where the person picked (OpenOptions.compactAt). OpenCode takes that in
    its settings alone, for all it runs, so a session with a pick goes on a server that has it: one shared by all that keep as much
    free. Undefined on Auto, and while how much the model holds isn't known, which its first step says.
  */
  private wants(): { free?: number; at?: number } {
    const window = this.o.holds?.works ?? (this.size && (isDefault(this.model) || this.size.model === this.model) ? this.size.window : undefined);
    const at = this.o.compactAt;
    // One picked for a model that held more would have it compact at every step (contracts compactChoices).
    return at && window && compactChoices("opencode", { works: window, most: window }).includes(at) ? { free: opencodeFree(at, window), at } : {};
  }

  /** Your attachments as OpenCode takes them. In a bot's chat only the pictures: a text file's words are in the message already (attachments.ts attachedText). */
  private handed(attached: string[] | undefined) {
    return (attached ?? []).filter((p) => !this.o.chat || imageType(p)).map((p) => ({ uri: pathToFileURL(resolve(this.o.cwd, p)).href }));
  }

  /**
    Sends a message. OpenCode refuses the whole of it, before it takes any, over the first picture it can't read (a download that broke
    off, a file only named .png) or make small enough, and names that one by its address (2.6.7, seen): it goes again without that one, the
    agent and you are told, and every other stays. Not again once Stop is pressed.
  */
  private async prompt(d: OpenCodeDaemon, sid: string, text: string, files: { uri: string }[], signal: AbortSignal | null | undefined, more: Json = {}) {
    let words = text;
    for (let left = files; ; ) {
      const r = await d.request("POST", `/api/session/${encodeURIComponent(sid)}/prompt`, { text: words, ...(left.length ? { files: left } : {}), ...more });
      const said = r.status === 400 ? (r.data as Json | undefined)?.message : undefined;
      const bad = typeof said === "string" && said.startsWith("Image ") ? left.find((f) => said.split(/\s/).includes(f.uri)) : undefined;
      if (!bad || signal?.aborted) return r;
      left = left.filter((f) => f !== bad);
      const path = fileURLToPath(bad.uri);
      words = `${words}\n\n(The picture at ${path} was attached too, but OpenCode couldn't read it, so it isn't in this message.)`.trim();
      this.sink?.notice(`OpenCode couldn't read ${basename(path)}, so your message went without it.`);
    }
  }

  async steer(text: string, attached?: string[]): Promise<boolean> {
    if (this.fallback) return Boolean(await this.fallback.steer?.(text, attached));
    if (!this.daemon?.alive || !this.sessionID || !text.trim()) return false;
    const files = this.handed(attached);
    this.steering++;
    const r = await this.prompt(this.daemon, this.sessionID, text.trim(), files, this.signal, { delivery: "steer" }).catch(() => null);
    const ok = Boolean(r && r.status >= 200 && r.status < 300);
    // Its inbox id, to know whether OpenCode got it before a Stop (inboxSaid); a reply that comes after its cancelling still counts.
    const id = ok ? (r!.data as { data?: { id?: unknown } } | undefined)?.data?.id : undefined;
    if (typeof id === "string") {
      if (this.cancelled.delete(id)) this.unsent = moreUnsent(this.unsent, text.trim());
      else if (!this.landed.has(id)) {
        this.steered.set(id, text.trim());
        if (this.steered.size > 50) this.steered.delete(this.steered.keys().next().value!);
      }
    }
    if (--this.steering === 0) this.landed.clear();
    return ok;
  }

  async update(u: Pick<OpenOptions, "model" | "effort" | "access" | "compactAt" | "holds">): Promise<boolean> {
    // One a Stop left on its way takes the change once it is there, or it would be made as it was asked for before.
    await this.readying?.catch(() => {});
    if (this.fallback) return Boolean(await this.fallback.update?.(u));
    // Another place to compact is another server's: it goes there as its turn begins (ensureReady).
    if ("compactAt" in u) this.o = { ...this.o, compactAt: u.compactAt, holds: u.holds };
    const moved = (u.access === "read") !== (this.access === "read");
    this.access = u.access;
    // Its commands' environment goes by the level (sessionEnv); one that couldn't be changed opens again.
    if (moved && this.daemon?.alive && this.sessionID) {
      const d = this.daemon;
      if ((await Promise.all([this.sessionID, ...this.agents.keys()].map((id) => this.giveEnv(d, id))))[0] !== true) return false;
    }
    const modelChanged = u.model !== this.model || u.effort !== this.effort;
    this.model = u.model;
    this.effort = u.effort;
    if (modelChanged && this.daemon?.alive && this.sessionID) {
      const ref = await this.modelRefOf(this.daemon);
      if (ref) {
        const r = await this.daemon.request("POST", `/api/session/${encodeURIComponent(this.sessionID)}/model`, { model: ref }).catch(() => null);
        return Boolean(r && r.status >= 200 && r.status < 300);
      }
      // Back on the default with no default to read, it would stay on the model it had: it opens again instead.
      if (isDefault(this.model)) return false;
    }
    return true;
  }

  /**
    The model this session goes on: the one named, else (the default) the one OpenCode uses for a session with no model of its
    own (GET /api/model/default, 2.4.2), since a session once on a named model stays on it until told another.
  */
  private async modelRefOf(d: OpenCodeDaemon): Promise<ModelRef | undefined> {
    if (!isDefault(this.model)) return parseModelRef(this.model, this.effort);
    type Info = { id?: string; modelID?: string; providerID?: string };
    let info: Info | null | undefined;
    // A folder OpenCode is still loading answers null for its first moments (2.4.2: about 150 ms), so null is asked again a few times.
    for (let i = 0; i < 6; i++) {
      if (i) await new Promise((ok) => setTimeout(ok, 200));
      const r = await d.request<{ data?: Info | null }>("GET", `/api/model/default?location[directory]=${encodeURIComponent(this.o.cwd)}`, undefined, AbortSignal.timeout(5000)).catch(() => null);
      if (!r || r.status !== 200) break;
      info = r.data?.data;
      if (info) break;
    }
    const id = info?.id || info?.modelID;
    if (!info?.providerID || !id) return undefined;
    const variant = this.effort && this.effort !== "default" ? this.effort.trim() : undefined;
    return { providerID: info.providerID, id, ...(variant ? { variant } : {}) };
  }

  /** This session's rules, with the add-ons other sessions in its folder hold on the server and it hasn't denied. */
  private rules(): PermRule[] {
    const mine = this.o.sealed || this.o.scan ? [] : (this.o.connections ?? []).map((c) => addonName(c.name));
    const others = this.daemon ? this.daemon.addonsIn(this.o.cwd).filter((n) => !mine.includes(n)) : [];
    return opencodeSessionRules(this.o, this.serverName, yourRules(this.o.cwd, this.o.env), { others, mine });
  }

  /** Another session put an add-on on the server in `cwd`: this one's rules are written again if it's in that folder. */
  async reRule(cwd: string): Promise<void> {
    const d = this.daemon;
    if (this.closed || cwd !== this.o.cwd || !d?.alive || !this.sessionID) return;
    await d.request("PATCH", `/api/session/${encodeURIComponent(this.sessionID)}`, { permissions: this.rules() }, AbortSignal.timeout(10_000)).catch(() => null);
  }

  async stopAgent(taskId: string): Promise<boolean> {
    if (this.fallback) return Boolean(await this.fallback.stopAgent?.(taskId));
    const a = this.agents.get(taskId);
    if (!a || a.status !== "running" || !this.daemon?.alive) return false;
    const r = await this.daemon.request("POST", `/api/session/${encodeURIComponent(taskId)}/interrupt`).catch(() => null);
    if (r && r.status >= 200 && r.status < 300) {
      this.endAgent(a, "stopped");
      return true;
    }
    return false;
  }

  async steerAgent(taskId: string, text: string): Promise<boolean> {
    if (this.fallback) return Boolean(await this.fallback.steerAgent?.(taskId, text));
    const a = this.agents.get(taskId);
    if (!a || a.status !== "running" || !this.daemon?.alive || !text.trim()) return false;
    const r = await this.daemon.request("POST", `/api/session/${encodeURIComponent(taskId)}/prompt`, { text: text.trim(), delivery: "steer" }).catch(() => null);
    return Boolean(r && r.status >= 200 && r.status < 300);
  }

  close(): void | Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const [d, id] of this.behind) d.forget(id);
    this.behind.clear();
    if (this.fallback) {
      this.fallback.close();
      return;
    }
    const d = this.daemon;
    const sid = this.sessionID;
    clearTimeout(this.settleTimer);
    this.settleTimer = undefined;
    clearInterval(this.reconcileTimer);
    this.reconcileTimer = undefined;
    // Still being set up: what it has on the server goes as that ends (ensureReady), once. Waited for, a while at most: the next
    // session of this thread brings a tool server of the same name, which this one leaving would take away with its own.
    if (this.settingUp) return within((this.readying ?? Promise.resolve()).catch(() => {}), 10_000, new Promise(() => {}));
    if (d?.alive && sid) {
      // An interrupt it doesn't answer, or a Stop it never answered, says it may be hung: it's asked, and ended if so (doubt).
      const wait = Math.min(3000, Math.max(100, CANCEL_MS));
      if (this.sink || this.woke || this.hasRunningChildren()) this.interruptTree(d, sid, CANCEL_MS).catch(() => d.doubt(wait));
      // Its server goes when no other open session holds the same name (the same session opened again, say).
      if (this.serverName && d.releaseMcp(this.serverName)) void d.request("DELETE", `/api/experimental/mcp/${encodeURIComponent(this.serverName)}?location[directory]=${encodeURIComponent(this.o.cwd)}`, undefined, AbortSignal.timeout(5000)).catch(() => {});
      d.unregister(sid);
      // A stranger's words aren't left among the person's own OpenCode sessions (OpenOptions.bare).
      if (this.o.bare) void d.request("DELETE", `/api/session/${encodeURIComponent(sid)}`, undefined, AbortSignal.timeout(5000)).catch(() => {});
      if (this.unanswered) void d.doubt(wait);
    }
    // Its add-ons go with the last session in the folder that holds them, so none stays for a session that has them switched off.
    if (d?.alive) for (const name of this.heldAddons) d.releaseAddon(this.o.cwd, name);
    this.heldAddons.clear();
    this.finishTurn();
  }

  /**
    What this session's commands get as their environment. The server is every session's, and 2.3.2 gives each session its own
    (PUT /api/session/:id/environment, which replaces the server's for that session's commands, seen): so a command carries its
    own session's thread (a dev server it starts shows in that session's Browser), not the first session's, and never a server
    password or an API endpoint's key, which only the server itself calls the service with. Whole, since it replaces; the server's marker too, so what a command leaves running still ends with the server.
    A subagent's session doesn't inherit it, so each is given it as it starts (onChildCreated).
  */
  private sessionEnv(d: OpenCodeDaemon): Record<string, string> {
    const vars: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.o.env)) if (typeof v === "string" && !PASSWORDS.includes(k) && k !== KEY_VAR) vars[k] = v;
    // The person's secrets go to this session's commands alone, never into the server's own environment, which every session's share.
    Object.assign(vars, this.o.secrets);
    // Git told what it must not start where it only looks (exec.ts, stillGit), all of it at Read only alone: hooks and signing are
    // off there, and a commit of yours at another level has them. Given again as the level changes (update).
    Object.assign(vars, stillGit(this.o.env, this.access !== "read", this.o.cwd));
    if (d.runValue) vars[RUN_ENV] = d.runValue;
    return vars;
  }

  /**
    Holds a subagent's session to this session's rules (subagentRules), keeping the denies its session has of its own; tried twice.
    Its asks meanwhile go through handlePermission at this session's level, as the lead's do. Rules that never landed leave it under
    OpenCode's own for it, which may run a step unasked: it fails closed, every ask of it refused and the subagent stopped.
  */
  private async ruleChild(d: OpenCodeDaemon, childID: string, data: Json): Promise<void> {
    const at = `/api/session/${encodeURIComponent(childID)}`;
    const said = Array.isArray(data.permissions) ? data.permissions : undefined;
    const own = said ?? (await d.request<{ data?: { permissions?: unknown } }>("GET", at, undefined, AbortSignal.timeout(5000)).then((r) => r.data?.data?.permissions, () => undefined));
    const rules = subagentRules(this.rules(), Array.isArray(own) ? (own as PermRule[]).filter((r) => r && typeof r.action === "string" && typeof r.resource === "string") : []);
    const write = () => d.request("PATCH", at, { permissions: rules }, AbortSignal.timeout(10_000)).then((r) => r.status >= 200 && r.status < 300, () => false);
    if ((await write()) || (await write())) return;
    this.unheld.add(childID);
    this.sink?.notice("OpenCode wouldn't hold a subagent to this session's access level, so Liner Code stopped it.");
    await d.request("POST", `${at}/interrupt`).catch(() => null);
  }

  private giveEnv(d: OpenCodeDaemon, sessionID: string): Promise<boolean> {
    return d.request("PUT", `/api/session/${encodeURIComponent(sessionID)}/environment`, { variables: this.sessionEnv(d) }, AbortSignal.timeout(5000)).then(
      (r) => r.status >= 200 && r.status < 300,
      () => false,
    );
  }

  /** A text about to be cut short, without the person's secrets: half of one is one nothing after this would know. */
  private shown = (s: string) => this.o.hide?.(s) ?? s;

  /** The person's secrets as they are now: the session's environment is replaced whole, so one taken away goes too. Its subagents' as well. */
  async secrets(vars: Record<string, string>) {
    this.o.secrets = vars;
    const d = this.daemon;
    if (!d?.alive || !this.sessionID) return true;
    const given = await this.giveEnv(d, this.sessionID);
    for (const id of this.agents.keys()) void this.giveEnv(d, id);
    return given;
  }

  /**
    Interrupts the root session and every running child, drains queued inbox items, and tombstones
    the session tree on the daemon so cancelling children cannot auto-wake the parent with
    `<subagent state="cancelled">` and spawn orphaned subagents after Liner Code stopped listening.
  */
  private interruptTree(d: OpenCodeDaemon, sid: string, ms = CANCEL_MS): Promise<unknown> {
    const kids = [...this.agents.keys()];
    d.markStopping(sid, kids);
    // The root's answer is what a Stop waits for; with a limit, since a hung server answers nothing.
    const asked = d.stopRun(sid, AbortSignal.timeout(ms));
    for (const a of this.agents.values()) {
      if (a.status === "running") {
        a.status = "stopped";
        a.agent.state = "stopped";
        a.agent.now = undefined;
        void d.request("POST", `/api/session/${encodeURIComponent(a.id)}/interrupt`, undefined, AbortSignal.timeout(ms)).catch(() => {});
      }
    }
    void d
      .request<{ data?: { id?: string }[] }>("GET", `/api/session/${encodeURIComponent(sid)}/inbox`, undefined, AbortSignal.timeout(3000))
      .then((r) => {
        for (const item of Array.isArray(r.data?.data) ? r.data.data : []) {
          if (item?.id) void d.request("DELETE", `/api/session/${encodeURIComponent(sid)}/inbox/${encodeURIComponent(item.id)}`).catch(() => {});
        }
      })
      .catch(() => {});
    return asked;
  }

  /**
    Reconciles local turn state with OpenCode's HTTP endpoints (pending permissions, pending forms,
    active sessions, and running background jobs). Called on SSE reconnect and periodically during
    an open turn so a dropped or out-of-order SSE event can never leave a turn stuck forever.
  */
  async reconcile(afterReconnect = false): Promise<void> {
    // The end of a stopped run may have been said while the stream was down: waited for still, it would take the next turn's.
    if (afterReconnect) this.stoppedRuns = 0;
    if (this.reconciling || !this.sink || !this.daemon?.alive || !this.sessionID) return;
    this.reconciling = true;
    const d = this.daemon;
    const sid = this.sessionID;
    const dirQuery = `location[directory]=${encodeURIComponent(this.o.cwd)}`;
    const owns = async (targetID: string): Promise<string | undefined | null> => {
      if (targetID === sid) return undefined;
      let found = d.rootOf(targetID);
      if (!found) {
        const r = await d.request<{ data?: Json }>("GET", `/api/session/${encodeURIComponent(targetID)}`, undefined, AbortSignal.timeout(3000)).catch(() => null);
        const info = r?.data?.data;
        if (info && typeof info.parentID === "string") {
          d.recordParent(targetID, info.parentID);
          found = d.rootOf(targetID);
          if (found?.session === this) this.onChildCreated(targetID, info.parentID, info);
        }
      }
      return found?.session === this ? (found.isChild ? targetID : undefined) : null;
    };

    try {
      // 1. Recover any pending permission requests missed across an SSE drop or startup race.
      const perms = await d.request<{ data?: Json[] }>("GET", `/api/permission/request?${dirQuery}`, undefined, AbortSignal.timeout(4000)).catch(() => null);
      const permList = Array.isArray(perms?.data?.data) ? perms.data.data : [];
      for (const req of permList) {
        const reqId = String(req?.id ?? "");
        const target = String(req?.sessionID ?? "");
        if (!reqId || !target || this.seenPerms.has(reqId)) continue;
        const childID = await owns(target);
        if (childID === null) continue;
        void this.handlePermission(req, childID);
      }

      // 2. Recover any pending form prompts missed across an SSE drop.
      const forms = await d.request<{ data?: Json[] }>("GET", `/api/form?${dirQuery}`, undefined, AbortSignal.timeout(4000)).catch(() => null);
      const formList = Array.isArray(forms?.data?.data) ? forms.data.data : [];
      for (const form of formList) {
        const formId = String(form?.id ?? "");
        const target = String(form?.sessionID ?? "");
        if (!formId || !target || this.seenForms.has(formId)) continue;
        const childID = await owns(target);
        if (childID === null) continue;
        void this.handleForm({ form }, childID);
      }

      // 3. Reconcile active sessions and running background subagent jobs.
      const [activeRes, jobsRes] = await Promise.all([
        d.request<{ data?: Record<string, { type?: string }> }>("GET", "/api/session/active", undefined, AbortSignal.timeout(4000)).catch(() => null),
        d.request<{ data?: Json[] }>("GET", `/api/experimental/job?sessionID=${encodeURIComponent(sid)}&status=running&descendants=true`, undefined, AbortSignal.timeout(4000)).catch(() => null),
      ]);

      const runningJobKids = new Set<string>();
      const jobs = Array.isArray(jobsRes?.data?.data) ? jobsRes.data.data : [];
      for (const job of jobs) {
        const sub = (job?.subagent ?? job?.data ?? job) as Json | undefined;
        const childID = typeof sub?.childSessionID === "string" ? sub.childSessionID : typeof job?.targetID === "string" && String(job.targetID).startsWith("ses_") ? String(job.targetID) : undefined;
        const parentID = typeof sub?.parentSessionID === "string" ? sub.parentSessionID : typeof job?.sessionID === "string" ? String(job.sessionID) : sid;
        if (childID && childID !== sid) {
          runningJobKids.add(childID);
          if (!this.agents.has(childID)) {
            d.recordParent(childID, parentID);
            this.onChildCreated(childID, parentID, {
              agent: typeof sub?.agent === "string" ? sub.agent : "subagent",
              title: typeof job?.title === "string" ? job.title : typeof sub?.description === "string" ? sub.description : "a task",
            });
          }
        }
      }

      if (activeRes && activeRes.status === 200 && activeRes.data?.data && typeof activeRes.data.data === "object") {
        const active = activeRes.data.data;
        const now = Date.now();
        for (const a of this.agents.values()) {
          if (a.status !== "running") continue;
          if (a.id in active || runningJobKids.has(a.id)) {
            a.idleMisses = 0;
          } else if (now - a.createdAt > Math.min(3000, Math.max(50, this.reconcileMs))) {
            a.idleMisses++;
            if (afterReconnect || a.idleMisses >= 2) this.endAgent(a, "done");
          }
        }
        if (this.parentBusy && !this.hasRunningChildren() && this.pendingAsks === 0 && runningJobKids.size === 0) {
          if (sid in active) {
            this.rootIdleMisses = 0;
          } else if (afterReconnect || now - this.lastEventAt >= Math.max(200, this.reconcileMs)) {
            const inboxRes = await d.request<{ data?: unknown[] }>("GET", `/api/session/${encodeURIComponent(sid)}/inbox`, undefined, AbortSignal.timeout(3000)).catch(() => null);
            const inboxLen = Array.isArray(inboxRes?.data?.data) ? inboxRes.data.data.length : 0;
            if (inboxLen > 0) {
              this.rootIdleMisses = 0;
            } else {
              this.rootIdleMisses++;
              if (afterReconnect || this.rootIdleMisses >= 2) {
                this.parentBusy = false;
                this.maybeFinish();
              }
            }
          }
        } else if (!this.parentBusy && !this.hasRunningChildren() && this.pendingAsks === 0 && runningJobKids.size === 0 && !(sid in active) && !this.settleTimer) {
          this.maybeFinish();
        }
      }
    } finally {
      this.reconciling = false;
    }
  }

  onDaemonLost(how?: RunnerExited) {
    this.woke = null;
    // Ended after a Stop it never answered (doubt): the turn ends as stopped, not as a failure.
    if (this.signal?.aborted) this.finishTurn();
    else this.failTurn(how ?? new Error("OpenCode server exited unexpectedly."));
  }

  /** Called by `OpenCodeDaemon` when a child subagent session is created under this session (or under one of its children). */
  onChildCreated(childID: string, parentID: string, data: Json) {
    const sink = this.sink;
    if (!sink) {
      if (this.daemon?.alive) void this.daemon.request("POST", `/api/session/${encodeURIComponent(childID)}/interrupt`).catch(() => {});
      return;
    }
    if (this.agents.has(childID)) return;
    const parentAgent = this.agents.get(parentID);
    const agentName = typeof data.agent === "string" && data.agent ? data.agent.charAt(0).toUpperCase() + data.agent.slice(1) : "Subagent";
    const task = short(data.title || "a task", 80);
    const modelObj = data.model as { providerID?: string; id?: string } | undefined;
    const model = modelObj?.providerID && modelObj?.id ? `${this.o.provider ?? "opencode"}:${modelObj.providerID}/${modelObj.id}` : undefined;
    const a: OpenCodeAgent = {
      id: childID,
      key: `opencode:${childID}`,
      title: `${agentName}: ${task}`,
      status: "running",
      createdAt: Date.now(),
      idleMisses: 0,
      agent: {
        name: agentName,
        task,
        ...(model ? { model } : {}),
        taskId: childID,
        steerable: true,
        steps: [],
        tools: 0,
        tokens: 0,
        state: "running",
        now: "Starting",
        ...(parentAgent ? { parentKey: parentAgent.key } : {}),
      },
      steps: [],
      stepAt: new Map(),
      callNames: new Map(),
      said: "",
      sink,
    };
    this.agents.set(childID, a);
    if (this.daemon?.alive) void this.giveEnv(this.daemon, childID);
    if (this.daemon?.alive) void this.ruleChild(this.daemon, childID, data).catch(() => {});
    clearTimeout(this.settleTimer);
    this.settleTimer = undefined;
    this.paintAgent(a);
  }

  /** Handles one SSE V2 event for either the root session (`childID === undefined`) or a descendant subagent (`childID`). */
  onEvent(type: string, data: Json, childID?: string) {
    // Kept whatever the turn: a shell ask comes after its call, and names only the command's parts (handlePermission).
    if (type === "session.tool.called" && typeof data.id === "string" && data.input && typeof data.input === "object") {
      this.inputs.set(data.id, data.input as Json);
      if (this.inputs.size > 300) this.inputs.delete(this.inputs.keys().next().value!);
    }
    if (!this.sink && this.woke) return void this.woke.events.push([type, data, childID]);
    if (!this.sink && !childID && type === "session.execution.started" && !this.closed && this.daemon?.alive && this.sessionID) return this.ownStart(this.daemon, this.sessionID, data);
    if (type === "permission.asked") {
      void this.handlePermission(data, childID);
      return;
    }
    if (type === "form.created") {
      void this.handleForm(data, childID);
      return;
    }

    const sink = this.sink;
    if (!sink) return;
    this.lastEventAt = Date.now();
    this.rootIdleMisses = 0;
    sink.heard?.();

    if (childID) {
      this.onChildEvent(childID, type, data);
      return;
    }

    // Root session events
    switch (type) {
      case "session.execution.started":
      case "session.inbox.enqueued": {
        this.parentBusy = true;
        this.begun = true;
        clearTimeout(this.settleTimer);
        this.settleTimer = undefined;
        break;
      }
      case "session.status": {
        const st = data.status as { type?: string; attempt?: number; message?: string } | undefined;
        if (st?.type === "busy" || st?.type === "retry") {
          this.parentBusy = true;
          clearTimeout(this.settleTimer);
          this.settleTimer = undefined;
          if (st.type === "retry" && (st.attempt ?? 0) >= 2 && st.message) sink.notice(`OpenCode is retrying (attempt ${st.attempt}): ${short(st.message, 120)}`);
        } else if (st?.type === "idle") {
          this.parentBusy = false;
          this.maybeFinish();
        }
        break;
      }
      // 2.6.6 says its retries here. A provider that names a time hours off has run out, whatever it calls it: OpenCode would sit
      // silent in the turn, trying again every 15 minutes (seen), so the turn ends as out of usage, and the provider's time is kept.
      case "session.retry.scheduled": {
        const err = data.error as Refused | undefined;
        const at = new Date(data.at as string | number).getTime();
        const d = this.daemon;
        const sid = this.sessionID;
        const wait = at - Date.now();
        const minutes = Math.round(wait / 60_000);
        if (d && sid && wait > (this.o.chat || this.o.botWork ? BOT_RETRY_WAIT_MAX : RETRY_WAIT_MAX) && refusal(err) === "out") {
          sink.limited(err?.message || "The provider has no usage left.", err?.retryAfterMs ? Date.now() + err.retryAfterMs : at);
          void this.interruptTree(d, sid).catch(() => {}).finally(() => this.finishTurn());
        }
        // A wait of minutes is said at the first try too: nothing else comes from OpenCode meanwhile.
        else if (wait > 60_000) sink.notice(`OpenCode waits ${minutes} minute${minutes === 1 ? "" : "s"} before it tries again${err?.message ? `: ${short(err.message, 120)}` : ""}`, "opencode-retry");
        else if (Number(data.attempt) >= 2 && err?.message) sink.notice(`OpenCode is retrying (attempt ${Number(data.attempt)}): ${short(err.message, 120)}`, "opencode-retry");
        break;
      }
      case "session.text.delta": {
        if (typeof data.delta === "string" && data.delta) sink.text(data.delta, typeof data.assistantMessageID === "string" ? data.assistantMessageID : undefined);
        break;
      }
      case "session.reasoning.delta": {
        if (typeof data.delta === "string" && data.delta) sink.reasoning(data.delta, typeof data.assistantMessageID === "string" ? data.assistantMessageID : undefined);
        break;
      }
      case "session.tool.input.started": {
        const id = String(data.id ?? "");
        const name = String(data.name ?? data.tool ?? "tool");
        if (!id) break;
        this.calls.set(id, { name, output: "", started: Date.now() });
        this.emitTool(id, "running");
        break;
      }
      case "session.tool.called": {
        const id = String(data.id ?? "");
        if (!id) break;
        const name = typeof data.name === "string" ? data.name : typeof data.tool === "string" ? data.tool : undefined;
        const rec = this.calls.get(id) ?? { name: name ?? "tool", output: "", started: Date.now() };
        if (name && rec.name === "tool") rec.name = name;
        if (data.input && typeof data.input === "object") rec.input = data.input as Json;
        this.calls.set(id, rec);
        this.emitTool(id, "running");
        break;
      }
      case "session.tool.progress": {
        const id = String(data.id ?? "");
        const rec = this.calls.get(id);
        if (!rec) break;
        const meta = data.metadata as Json | undefined;
        // Link OpenCode's native `subagent` tool call description/prompt to its spawned child row.
        if (typeof meta?.sessionID === "string") this.linkChildFromCall(meta.sessionID, rec);
        const out = typeof meta?.output === "string" ? this.shown(plainOutput(meta.output)) : "";
        if (out) rec.output = out.length > OUTPUT_MAX ? `…${out.slice(-OUTPUT_MAX)}` : out;
        this.emitTool(id, "running");
        break;
      }
      case "session.tool.success": {
        const id = String(data.id ?? "");
        const name = typeof data.name === "string" ? data.name : typeof data.tool === "string" ? data.tool : undefined;
        const rec = this.calls.get(id) ?? { name: name ?? "tool", output: "", started: Date.now() };
        if (name && rec.name === "tool") rec.name = name;
        const txt = this.shown(plainOutput(toolContentText(data.content)));
        if (/^(?:bash|shell)$/i.test(rec.name) && /^Command moved to the background\b/i.test(txt)) this.left = true;
        if (txt) rec.output = txt.length > OUTPUT_MAX ? `…${txt.slice(-OUTPUT_MAX)}` : txt;
        rec.size = sizeOf(txt, data.content);
        // When OpenCode's native background subagent call returns "(sessionID: ses_...)", link its metadata to the child row instead of emitting a duplicate row.
        const sidMatch = /sessionID:\s*(ses_[a-zA-Z0-9_-]+)/.exec(txt);
        if (sidMatch) this.linkChildFromCall(sidMatch[1], rec);
        this.calls.set(id, rec);
        this.emitTool(id, "done");
        break;
      }
      case "session.tool.failed": {
        const id = String(data.id ?? "");
        const name = typeof data.name === "string" ? data.name : typeof data.tool === "string" ? data.tool : undefined;
        const rec = this.calls.get(id) ?? { name: name ?? "tool", output: "", started: Date.now() };
        if (name && rec.name === "tool") rec.name = name;
        const err = (data.error as Json | undefined)?.message;
        const txt = this.shown(plainOutput(toolContentText(data.content) || String(err ?? "")));
        if (txt) rec.output = txt.length > OUTPUT_MAX ? `…${txt.slice(-OUTPUT_MAX)}` : txt;
        rec.size = sizeOf(txt, data.content);
        this.calls.set(id, rec);
        this.emitTool(id, "failed");
        break;
      }
      case "session.usage.updated": {
        const tok = data.tokens as { input?: number; output?: number; cache?: { read?: number } } | undefined;
        sink.usage(
          {
            inputTokens: Number(tok?.input ?? 0),
            outputTokens: Number(tok?.output ?? 0),
            cacheReadTokens: Number(tok?.cache?.read ?? 0),
            costUsd: Number(data.cost ?? 0),
          },
          true,
        );
        break;
      }
      // The session's usage above is its running totals; a step's own count is what its context holds now, which the message box
      // shows as "N% of context" with Compact beside it, against the window OpenCode lists for the step's model.
      case "session.step.started": {
        const m = data.model as { id?: unknown; providerID?: unknown } | undefined;
        if (typeof m?.id === "string" && typeof m.providerID === "string") this.stepModel = `${m.providerID}/${m.id}`;
        break;
      }
      case "session.step.ended": {
        const used = contextOf(data.tokens);
        if (!used) break;
        const tok = data.tokens as { input?: number; cache?: { read?: number; write?: number } };
        sink.usage({ contextTokens: used, contextSent: (Number(tok.input) || 0) + (Number(tok.cache?.read) || 0) + (Number(tok.cache?.write) || 0) });
        this.held = used;
        const d = this.daemon;
        const model = this.stepModel ?? (isDefault(this.model) ? undefined : this.model);
        if (d) void this.sized(d, model).then((sized) => sized && sink.usage(sized));
        break;
      }
      case "session.compaction.started": {
        this.compactKey ??= `compact-${randomBytes(6).toString("hex")}`;
        this.compactBy = data.reason === "manual" ? "person" : "auto";
        sink.notice("Compacting the conversation…", this.compactKey, { compact: { state: "working", by: this.compactBy } });
        break;
      }
      // Its own compaction, asked for with /compact or made to make room: said when it ends, with what it summed up.
      case "session.compaction.ended": {
        const before = contextOf(data.tokens);
        const why = data.reason === "manual" ? "" : " to make room";
        // One it wrote beside the work read less than there was by its end: what the last step held was the size before it.
        const size = this.held || before;
        sink.notice(`OpenCode compacted the conversation${why}${size ? ` (${kTokens(size)} tokens before)` : ""}.`, this.compactKey ?? undefined, { compact: { state: "done", by: data.reason === "manual" ? "person" : "auto", ...(size ? { before: size } : {}) } });
        this.compactKey = null;
        // No step ends in a compaction, so the meter would keep the size from before it beside Compact: none is shown until the
        // next step says what the context holds now (claude.ts the same).
        sink.usage({ contextTokens: 0 });
        break;
      }
      case "session.compaction.failed": {
        const msg = (data.error as { message?: unknown } | undefined)?.message;
        const why = typeof msg === "string" && msg ? short(msg, 160) : undefined;
        if (this.compactKey) sink.notice(`OpenCode couldn't compact the conversation${why ? `: ${why}` : "."}`, this.compactKey, { compact: { state: "failed", by: this.compactBy, ...(why ? { why } : {}) } });
        this.compactKey = null;
        break;
      }
      case "session.execution.succeeded":
      case "session.idle": {
        this.parentBusy = false;
        this.maybeFinish();
        break;
      }
      case "session.execution.interrupted": {
        this.parentBusy = false;
        this.finishTurn();
        break;
      }
      case "session.execution.failed": {
        this.parentBusy = false;
        const err = data.error as Refused | undefined;
        const msg = err?.message || "OpenCode stopped with an error.";
        const how = refusal(err);
        // A model with nothing more to say after its steps ended its turn, as on the other tools: a bot that woke and had nothing to tell
        // does so each time. OpenCode asks it twice more for words and calls the silence a failure (2.6.6, seen). With no step at all it is one.
        if (/^Response remained empty/i.test(msg) && this.calls.size) return this.finishTurn();
        if (how === "out") sink.limited(msg, err?.retryAfterMs ? Date.now() + err.retryAfterMs : undefined);
        else sink.error(msg, { ...(how === "busy" ? { why: "overloaded" } : {}), ...(err?.status ? { status: err.status } : {}) });
        this.finishTurn();
        break;
      }
    }
  }

  private onChildEvent(childID: string, type: string, data: Json) {
    const a = this.agents.get(childID);
    if (!a) return;
    a.idleMisses = 0;
    switch (type) {
      case "session.status": {
        const st = data.status as { type?: string; attempt?: number } | undefined;
        if (st?.type === "retry") {
          a.agent.now = st.attempt && st.attempt > 1 ? `Retrying (attempt ${st.attempt})…` : "Retrying…";
          this.paintAgent(a);
        } else if (st?.type === "idle") {
          this.endAgent(a, "done");
        }
        break;
      }
      case "session.renamed": {
        if (typeof data.title === "string" && data.title.trim() && a.agent.task === "a task") {
          a.agent.task = short(data.title, 80);
          a.title = `${a.agent.name}: ${a.agent.task}`;
          this.paintAgent(a);
        }
        break;
      }
      case "session.text.delta": {
        if (typeof data.delta === "string") {
          a.said += data.delta;
          if (a.said.length > REPORT_MAX * 2) a.said = this.shown(a.said).slice(-REPORT_MAX);
          // Its row is sent as that begins, not for every word, which it doesn't show; then now and then, so that it is heard to be at work.
          const now = "Writing its report";
          if (a.agent.now !== now || Date.now() - (a.paintedAt ?? 0) > 10_000) {
            a.agent.now = now;
            this.paintAgent(a);
          }
        }
        break;
      }
      case "session.tool.input.started":
      case "session.tool.called":
      case "session.tool.success":
      case "session.tool.failed": {
        const id = String(data.id ?? "");
        if (!id) break;
        if (type === "session.tool.input.started") a.callNames.set(id, String(data.name ?? "tool"));
        const name = a.callNames.get(id) ?? "tool";
        const input = data.input && typeof data.input === "object" ? (data.input as Json) : undefined;
        const title = input ? this.toolTitle(name, input) : name;
        const kind = ACTION_KIND[name.toLowerCase()] ?? "other";
        const status: AgentStep["status"] = type === "session.tool.success" ? "done" : type === "session.tool.failed" ? "failed" : "running";
        const idx = a.stepAt.get(id);
        if (idx === undefined) {
          a.stepAt.set(id, a.steps.length);
          a.steps.push({ title, toolKind: kind, status });
          a.agent.tools = (a.agent.tools ?? 0) + 1;
        } else {
          a.steps[idx] = { ...a.steps[idx], ...(input ? { title } : {}), status };
        }
        if (status === "running") a.agent.now = a.steps[a.stepAt.get(id)!].title;
        a.agent.steps = a.steps.slice(-40);
        this.paintAgent(a);
        break;
      }
      case "session.usage.updated": {
        const tok = data.tokens as { input?: number; output?: number; cache?: { read?: number } } | undefined;
        a.agent.tokens = Number(tok?.input ?? 0) + Number(tok?.output ?? 0);
        this.paintAgent(a);
        break;
      }
      case "session.execution.succeeded":
      case "session.idle": {
        this.endAgent(a, "done");
        break;
      }
      case "session.execution.interrupted": {
        this.endAgent(a, "stopped");
        break;
      }
      case "session.execution.failed": {
        const msg = (data.error as Json | undefined)?.message;
        if (typeof msg === "string" && msg && !a.said) a.said = msg;
        this.endAgent(a, "failed");
        break;
      }
    }
  }

  private hasRunningChildren() {
    for (const a of this.agents.values()) if (a.status === "running") return true;
    return false;
  }

  /** Ends the turn once the root session, all spawned background subagents, and pending asks have settled. */
  private maybeFinish() {
    if (!this.done || this.parentBusy || this.hasRunningChildren() || this.pendingAsks > 0) return;
    // Wait briefly so OpenCode's `<subagent>` inbox delivery can wake the parent inside the same turn.
    clearTimeout(this.settleTimer);
    if (this.agents.size === 0 || this.settleMs <= 0) {
      this.finishTurn();
      return;
    }
    this.settleTimer = setTimeout(() => {
      this.settleTimer = undefined;
      void this.confirmAndFinish();
    }, this.settleMs);
  }

  /** Confirms with the daemon before ending a subagent turn so a queued `<subagent>` inbox wake is never cut off. */
  private async confirmAndFinish() {
    if (!this.done || this.parentBusy || this.hasRunningChildren() || this.pendingAsks > 0) return;
    const d = this.daemon;
    const sid = this.sessionID;
    if (d?.alive && sid) {
      const [activeRes, inboxRes, jobsRes] = await Promise.all([
        d.request<{ data?: Record<string, unknown> }>("GET", "/api/session/active", undefined, AbortSignal.timeout(3000)).catch(() => null),
        d.request<{ data?: unknown[] }>("GET", `/api/session/${encodeURIComponent(sid)}/inbox`, undefined, AbortSignal.timeout(3000)).catch(() => null),
        d.request<{ data?: Json[] }>("GET", `/api/experimental/job?sessionID=${encodeURIComponent(sid)}&status=running&descendants=true`, undefined, AbortSignal.timeout(3000)).catch(() => null),
      ]);
      const active = activeRes?.status === 200 && activeRes.data?.data && typeof activeRes.data.data === "object" ? activeRes.data.data : null;
      const inbox = inboxRes?.status === 200 && Array.isArray(inboxRes.data?.data) ? inboxRes.data.data : [];
      const jobs = jobsRes?.status === 200 && Array.isArray(jobsRes.data?.data) ? jobsRes.data.data : [];
      if ((active && sid in active) || inbox.length > 0 || jobs.length > 0) {
        if (active && sid in active) this.parentBusy = true;
        if (jobs.length > 0) void this.reconcile(false);
        clearTimeout(this.settleTimer);
        this.settleTimer = setTimeout(() => {
          this.settleTimer = undefined;
          void this.confirmAndFinish();
        }, Math.max(150, Math.min(2000, this.settleMs)));
        return;
      }
    }
    if (!this.parentBusy && !this.hasRunningChildren() && this.pendingAsks === 0) this.finishTurn();
  }

  private endAgent(a: OpenCodeAgent, state: "done" | "failed" | "stopped") {
    if (a.status !== "running") return;
    a.status = state;
    for (const s of a.steps) if (s.status === "running") s.status = state === "done" ? "done" : "failed";
    a.agent.steps = a.steps.slice(-40);
    a.agent.state = state;
    a.agent.now = undefined;
    const report = a.said.trim();
    if (report) a.agent.report = report.length > REPORT_MAX ? `…${this.shown(report).slice(-REPORT_MAX)}` : report;
    this.paintAgent(a);
    this.maybeFinish();
  }

  private paintAgent(a: OpenCodeAgent) {
    a.paintedAt = Date.now();
    a.sink.tool({
      key: a.key,
      tool: "subagent",
      toolKind: "task",
      title: a.title,
      status: a.status,
      agent: { ...a.agent },
    });
  }

  private toolTitle(name: string, input?: Json): string {
    const mine = this.serverName ? linerCall(name, input, this.serverName) : undefined;
    if (mine) return linerTitle(mine.name, mine.input);
    const low = name.toLowerCase();
    if ((low === "bash" || low === "shell") && typeof input?.command === "string") return `Run ${short(stripLeadingCd(input.command, this.o.cwd), 60)}`;
    const file = input?.filePath ?? input?.file_path ?? input?.path;
    if (typeof file === "string" && file) {
      const rel = fromFolder(this.o.cwd, file);
      if (low === "read") return `Read ${rel}`;
      if (low === "edit" || low === "write" || low === "patch") return `Edit ${rel}`;
    }
    if ((low === "grep" || low === "glob") && typeof input?.pattern === "string") return `Search ${short(lookedFor(input.pattern, "files"), 50)}`;
    if ((low === "task" || low === "subagent") && typeof input?.description === "string") return `Subagent: ${short(input.description, 60)}`;
    return name;
  }

  private linkChildFromCall(sessionID: string, rec: { input?: Json }) {
    const kid = this.agents.get(sessionID);
    if (!kid || !rec.input) return;
    const desc = typeof rec.input.description === "string" ? short(rec.input.description, 80) : undefined;
    const brief = typeof rec.input.prompt === "string" ? rec.input.prompt.slice(0, 4000) : undefined;
    if (desc) {
      kid.agent.task = desc;
      kid.title = `${kid.agent.name}: ${desc}`;
    }
    if (brief) kid.agent.brief = brief;
    this.paintAgent(kid);
  }

  private emitTool(id: string, status: "running" | "done" | "failed") {
    const sink = this.sink;
    const rec = this.calls.get(id);
    if (!sink || !rec) return;
    const mine = this.serverName ? linerCall(rec.name, rec.input, this.serverName) : undefined;
    // OpenCode's native `task`/`subagent` calls (including background launcher variants like `subagent_create` or `opencode?subagent`)
    // spawn child sessions tracked by their own AgentRun rows; skip emitting a duplicate bare Subagent row before the real child rows.
    const low = rec.name.toLowerCase();
    const isNativeSub =
      !mine &&
      (low === "subagent" ||
        low === "task" ||
        low.startsWith("subagent_") ||
        low.startsWith("task_") ||
        /(?:^|[:/?])(?:subagent|task)(?:_[a-z0-9]+)?$/.test(low) ||
        /the subagent is working in the background\s*\(sessionid:/i.test(rec.output));
    if (isNativeSub) return;
    const kind: ToolKind = mine ? "other" : (ACTION_KIND[low] ?? "other");
    const file = rec.input?.filePath ?? rec.input?.file_path ?? rec.input?.path;
    sink.tool({
      key: id,
      tool: mine ? `liner.${mine.name}` : rec.name,
      toolKind: kind,
      title: this.toolTitle(rec.name, rec.input),
      path: typeof file === "string" ? fromFolder(this.o.cwd, file) : undefined,
      input: rec.input === undefined ? undefined : JSON.stringify(rec.input, null, 2),
      output: rec.output || undefined,
      status,
      ...(rec.size ? { size: rec.size } : {}),
    });
  }

  /**
    Why a subagent can't run in a session on the endpoint `at`, for the model: it named another provider's model, or the agent is set
    to run on one where the settings handed over couldn't move it (a plugin's). Undefined for one that runs, and the person hears
    once of an agent of theirs that runs on the session's model instead of its own (stayOn).
  */
  private async staysOn(d: OpenCodeDaemon, at: NonNullable<ReturnType<typeof serviceOf>>, input: Json | undefined, asked: string): Promise<string | undefined> {
    const agent = typeof input?.agent === "string" && input.agent ? input.agent : asked;
    const named = typeof input?.model === "string" ? input.model.trim() : "";
    const once = (text: string) => this.sink?.notice(text, `opencode-agent-${named || agent}`, { once: true });
    if (named) {
      if (named.startsWith(`${at.id}/`)) return undefined;
      once(`A subagent was to run on ${named}, which this session on ${at.label} doesn't use.`);
      return `This session stays on ${at.label}, so no subagent runs on ${named} here. Call it again without a model, and tell the user.`;
    }
    const was = stayOn(this.o, this.own.held).moved.get(agent);
    if (was) return void once(`${agent} is set to run on ${was} in your OpenCode settings. This session stays on ${at.label}, so it runs on ${at.model} here.`);
    const r = await d.request<{ data?: { id?: unknown; model?: { providerID?: string; id?: string } }[] }>("GET", `/api/agent?location[directory]=${encodeURIComponent(this.o.cwd)}`, undefined, AbortSignal.timeout(5000)).catch(() => null);
    const own = r?.status === 200 && Array.isArray(r.data?.data) ? r.data.data.find((a) => a?.id === agent)?.model : undefined;
    if (!own?.providerID || own.providerID === at.id) return undefined;
    once(`${agent} is set to run on ${own.providerID}/${own.id}, which this session on ${at.label} doesn't use.`);
    return `The agent ${agent} is set to run on ${own.providerID}/${own.id}, which this session on ${at.label} doesn't use. Call it again with model "${at.id}/${at.model}" to run it here.`;
  }

  /**
    One `permission.asked` event judged: what it reaches and does, whether it only reads what this session may, and the card that
    says it, made only where one is shown. It asks and answers nothing (handlePermission does).
  */
  private judge(data: Json, childID?: string) {
    const action = String(data.action ?? "");
    const low = action.toLowerCase();
    const resources = Array.isArray(data.resources) ? data.resources.map(String) : [];
    const meta = (data.metadata && typeof data.metadata === "object" ? data.metadata : {}) as Json;
    const kind: ToolKind = ACTION_KIND[low] ?? "other";
    // A command is judged whole, as the ACP driver and Claude Code judge it: 2.3.2 asks once for a command, its `resources` its
    // parts (`ls; rm -f x` is "ls" and "rm -f x"), and "once" lets every part run, so judging the first part alone let a delete
    // through at Read only (seen). The whole command comes from the call's own event, which comes before the ask (`source` names
    // the call); every part is judged too, and with that event missed, the parts are the command, one to a line.
    const shell = low === "bash" || low === "shell";
    const callID = typeof (data.source as Json | undefined)?.id === "string" ? String((data.source as Json).id) : "";
    const input = this.inputs.get(callID);
    const whole = shell ? String(input?.command ?? meta.command ?? "").trim() : "";
    const parts = shell ? resources.map((r) => r.trim()).filter((r) => r && r !== "*") : [];
    const command = whole || parts.join("\n");
    const judged = shell ? [...new Set([command, ...parts])].filter(Boolean) : [];
    const dirs = [...(this.o.dirs ?? []), opencodeOutputs(this.o.env)];
    // Whether it only reads is judged from the folder it runs in, which only its call's own event names: `git diff` in a bare
    // repository a clone brought starts what its settings name. With that event missed the folder isn't known, and it isn't a read;
    // nor is one at Read only from a folder outside the project (through a link in it OpenCode 2.6.6 asks nothing of its own, seen).
    const folder = input ? runsFrom(this.o.cwd, input.workdir, this.o.env.HOME || homedir()) : undefined;
    const inside = folder !== undefined && (inFolder(this.o.cwd, folder) || dirs.some((dir) => inFolder(dir, folder)));
    const readsThere = (c: string) => folder !== undefined && (this.access !== "read" || inside) && onlyReads(c, folder);
    const reader = kind === "exec" && judged.length > 0 && judged.every(readsThere);
    // One that would only read in the project and isn't known to where it runs: yours each time, or Auto would take it for a read.
    const misplaced = kind === "exec" && !reader && judged.length > 0 && judged.every((c) => onlyReads(c, this.o.cwd));
    const metaPath = typeof meta.path === "string" ? meta.path : typeof meta.filePath === "string" ? meta.filePath : undefined;
    // A search's resource is what it looks for, not a place: OpenCode 2.4.2's grep and glob ask with the pattern (`/api/v1`,
    // `// TODO`) and the folder they search as `metadata.path`, whose reach outside the project came as its own
    // external_directory ask first. So the folder is what's judged, the project when it names none.
    // A web search's resource is its query and a fetch's its address: neither is a place in the folder.
    const web = low === "websearch" || low === "webfetch";
    const paths = kind === "exec" || web ? [] : low === "grep" || low === "glob" ? (metaPath ? [metaPath] : []) : [...resources.filter((r) => r && r !== "*"), ...(resources.length === 0 && metaPath ? [metaPath] : [])];
    const handed = (p: string) => kind !== "edit" && (kind !== "exec" || reader) && dirs.some((dir) => inFolder(dir, resolve(this.o.cwd, p)));
    // At Auto, a temporary folder is as good as the project, and a read or a search may go to any place outside it that holds no
    // secret (acp.ts, tempPlace and readableOutside), and a command that only lists names any folder there (listsNames), as the
    // ACP driver lets them. Writing anywhere else outside, and every secret, still asks.
    const auto = this.access === "auto";
    // The ask to go outside comes ahead of its step's own, and only that call's name says what the step is.
    // A subagent's calls are named in its own list (onChildEvent), the lead's in `calls`.
    const callName = (childID ? this.agents.get(childID)?.callNames.get(callID) : undefined) ?? this.calls.get(callID)?.name ?? "";
    const step: ToolKind = low === "external_directory" ? (ACTION_KIND[callName.toLowerCase()] ?? "other") : kind;
    const stepCommand = low === "external_directory" && step === "exec" ? String(this.inputs.get(callID)?.command ?? "").trim() : "";
    const readish = step === "read" || step === "search" || (kind === "exec" ? reader : Boolean(stepCommand) && readsThere(stepCommand));
    const names = kind === "exec" ? reader && judged.every(listsNames) : Boolean(stepCommand) && readsThere(stepCommand) && listsNames(stepCommand);
    // The call's working folder is where a command runs, not what it reads: when it reads only what it names (readsNamed), the
    // folder is only listed, and its words are judged from there below, as the ACP driver judges them. One that reads its folder
    // whole with none named (a recursive grep, rg, find, git) reads it, and a folder under home asks.
    const ran = input?.workdir ? folder : undefined;
    const byName = (kind === "exec" ? reader && judged.every(readsNamed) : Boolean(stepCommand) && readsThere(stepCommand) && readsNamed(stepCommand));
    const runsIn = (p: string) => ran !== undefined && resolve(this.o.cwd, p.replace(/[\\/]\*+$/, "")) === ran;
    const autoPlace = (p: string) => auto && (readish ? tempPlace(p, this.o.cwd, false) || readableOutside(p, this.o.cwd, process.platform, undefined, undefined, names || (byName && runsIn(p))) : this.scratch(p));
    const stray = paths.find((p) => !inFolder(this.o.cwd, p) && !handed(p) && !autoPlace(p));
    const gitDir = kind === "edit" && paths.some((p) => gitInside(this.o.cwd, p));
    const scoped = paths.length > 0 && !stray && !gitDir;
    const bare = reader ? judged.flatMap((c) => commandWords(c)) : [];
    // Each word as a path from every folder it may be read in (runFolders): judged from the project alone, a key named from a
    // workdir or after a cd named nothing there and went unasked. `~` and a variable stay as written, for leaves to judge. Each is
    // the path (`at`) and the shell word that judges it (`as`, its folder escaped, asWord).
    const from = runWords(this.o.cwd, input?.workdir, bare, this.o.env.HOME || homedir());
    const words = from.words;
    // With too many folders to judge from, a relative word could be read anywhere, so it's taken as leaving.
    const beyond = outsideWord(from, this.o.cwd, dirs, auto, undefined, reader && judged.some(followsLinks), names);
    const extDir = low === "external_directory" ? (resources[0] || String(meta.parentDir ?? "")) : "";
    // Every folder it asks to reach: at Auto each must pass, for a step whose own ask comes after it (a read, a search, an edit,
    // a command), or each be a temporary folder whatever the step.
    const extDirs = low === "external_directory" ? [...new Set([...resources.filter((r) => r && r !== "*"), ...(meta.parentDir !== undefined ? [String(meta.parentDir)] : [])])] : [];
    const extAuto = auto && extDirs.length > 0 && (["read", "search", "edit", "exec"].includes(step) ? extDirs.every((p) => autoPlace(p)) : extDirs.every((p) => this.scratch(p)));
    const extHanded = (Boolean(extDir) && handed(extDir)) || extAuto;
    // Through a link in the project the command runs outside it, and no ask of OpenCode's said so.
    const slipped = reader && ran !== undefined && !inside && fromFolder(this.o.cwd, ran) !== ran && !autoPlace(ran) ? ran : undefined;
    const away = stray ?? beyond ?? (extDir && !extHanded ? extDir : undefined) ?? slipped;
    // A command that names a .env file, a key or a folder of them (risk.ts namesSecret, acp.ts namesKeys) is never a free read
    // either, as the runtime judges one for every other tool: what it prints goes to the model. Judged on the command's own
    // ask; the reach outside that comes ahead of it goes as before, so the card names the command and the key it reads.
    const named = (c: string) => Boolean(c) && (namesSecret(c) || namesKeys(c));
    const secret = paths.some((p) => secretFile(p) && !handed(p)) || words.some((w) => secretFile(w.as) && !handed(w.at)) || (kind === "exec" && judged.some(named));
    const reads = (kind === "read" ? scoped : low === "external_directory" ? extHanded : (kind === "search" || reader) && !away) && !secret;
    // OpenCode's list of what the MCP servers hold besides tools, asked of Liner Code's alone: they hold nothing there, so it shows nothing.
    const ownLiner = Boolean(this.serverName && action.startsWith(`${this.serverName}_`)) || (action === "opencode_list_mcp_resources" && resources.length > 0 && resources.every((r) => this.daemon?.holdsMcp(r)));
    const card = (): ApprovalRequest => {
      const childLabel = childID ? this.agents.get(childID)?.agent.name ?? "Subagent" : undefined;
      // The place it reaches as the ACP driver's cards say it (reachWhy): where a pattern through a link really leads, not its letters from the project.
      const left = beyond !== undefined && away === beyond ? words.find((w) => w.at === beyond)?.as : undefined;
      const file = (away ? reachWhy(away, left, this.o.cwd, this.o.env.HOME || homedir()).place : undefined) ?? (gitDir ? paths.find((p) => gitInside(this.o.cwd, p)) : undefined) ?? paths[0];
      const asked = web ? resources.find((r) => r && r !== "*") : undefined;
      const fields = [command && { label: "Command", value: command }, asked && { label: low === "websearch" ? "Query" : "Address", value: asked }, file && { label: "File", value: fromFolder(this.o.cwd, file) }, { label: "Where", value: this.o.cwd }].filter(Boolean) as { label: string; value: string }[];
      const loose = Boolean(away) || (kind === "edit" && !scoped) || misplaced;
      const rule = loose || low === "execute" ? undefined : kind === "exec" ? ruleFor(command) : kind === "edit" ? "Edit" : kind !== "other" ? low : /^[\w.:-]+$/.test(action) ? `tool ${action}` : undefined;
      const risk = loose || low === "execute" || secret || gitDir ? "high" : kind === "exec" ? highest(judged.map((c) => commandRisk(c))) : kind === "edit" ? "medium" : "low";
      const baseTitle = kind === "exec" ? `Run ${short(stripLeadingCd(command, this.o.cwd), 70)}` : kind === "edit" && file ? `Edit ${fromFolder(this.o.cwd, file)}` : this.askTitle(low, action, extDir || file, resources, data.message);
      const title = childLabel ? `${childLabel}: ${baseTitle}` : baseTitle;
      // Why it comes as high, as the ACP driver's card and the runtime say it: what made it loose (the place it reaches, git's own
      // folder, an edit naming no file), then a key or a .env file it names. A high card with no reason showed only the danger tone.
      const reach = away ? reachWhy(away, left, this.o.cwd, this.o.env.HOME || homedir()) : undefined;
      const why: ApprovalWhy[] = [];
      if (loose) why.push(reach ? { kind: "outside", text: reach.text } : gitDir ? { kind: "changes", text: "it writes into git's own folder, whose hooks and settings run code" } : { kind: "changes", text: misplaced ? MISPLACED.why : "the agent didn't say which files it changes" });
      if (secret) why.push({ kind: "level", text: kind === "exec" ? `${ACCESS_NAMES[this.access]} leaves a command that names ${judged.some((c) => namesSecret(c)) ? "a .env file" : "a key or a folder of them"} to you` : `${ACCESS_NAMES[this.access]} leaves reading a .env file or a key to you` });
      // OpenCode's own web tools ask as exactly `websearch` and `webfetch`; an MCP server's tools ask as `server_tool`, so no
      // server's tool is taken for them, whatever it's called.
      const builtin = action === "websearch" ? "web search" : action === "webfetch" ? "web fetch" : undefined;
      return { tool: kind === "edit" ? "edit" : low === "execute" ? "execute" : action, title, risk, fields, rule, unjudged: true, ...(folder !== undefined && folder !== this.o.cwd ? { cwd: folder } : {}), ...(why.length ? { why } : {}), ...(builtin ? { web: builtin } : {}) };
    };
    return { low, resources, kind, command, judged, paths, away, extDir, reads, ownLiner, scoped, card };
  }

  /**
    The step an ask to go outside the project (`external_directory`) comes ahead of, judged as its own ask will be: a read, a search,
    an edit of one file or a command, from what its call says. Undefined for any other step, and one whose call wasn't heard of.
  */
  private stepOf(data: Json, childID?: string) {
    const id = String((data.source as Json | undefined)?.id ?? "");
    const name = ((childID ? this.agents.get(childID)?.callNames.get(id) : undefined) ?? this.calls.get(id)?.name ?? "").toLowerCase();
    const input = this.inputs.get(id);
    const named = input?.path ?? input?.filePath ?? input?.file_path;
    const path = typeof named === "string" && named ? named : undefined;
    const as = (action: string, resource: unknown, metadata?: Json) => (typeof resource === "string" && resource ? this.judge({ ...data, action, resources: [resource], metadata }, childID) : undefined);
    if (name === "shell" || name === "bash") return as(name, input?.command);
    if (name === "grep" || name === "glob") return path && as(name, input?.pattern, { path });
    if (name === "read") return path && as(name, resolve(this.o.cwd, path));
    if (name === "edit" || name === "write") return path && as("edit", resolve(this.o.cwd, path));
    return undefined;
  }

  /**
    Evaluates one `permission.asked` event from either the root session or any descendant subagent
    against Liner Code's access level, project containment, `.env` guard, `.git/` hook guard, and
    `guardDestructive`, then replies on the asking session's exact `sessionID`.
  */
  private async handlePermission(data: Json, childID?: string) {
    const d = this.daemon;
    const reqId = String(data.id ?? "");
    const targetSession = String(data.sessionID ?? this.sessionID ?? "");
    if (!d?.alive || !reqId || !targetSession || this.seenPerms.has(reqId)) return;
    this.seenPerms.add(reqId);
    if (this.seenPerms.size > 500) this.seenPerms.delete(this.seenPerms.values().next().value!);
    const reply = (decision: "once" | "reject", message?: string) =>
      d.request("POST", `/api/session/${encodeURIComponent(targetSession)}/permission/${encodeURIComponent(reqId)}/reply`, { decision, ...(message ? { message } : {}) }).catch(() => {});
    // A subagent its rules never reached (ruleChild) gets nothing through: fail closed.
    if (childID && this.unheld.has(childID)) {
      await reply("reject", "Liner Code couldn't hold this subagent to the session's access level, so it may do nothing more.");
      return;
    }

    const action = String(data.action ?? "");
    // A bot's chat has no tool that asks: should one turn up all the same, it gets nothing through, whatever the level would let by.
    if (this.o.chat) {
      await reply("reject", chatOnly(this.o.seat ? "seat" : this.o.room, "step"));
      return;
    }
    // OpenCode's own worktree tools ask as an edit of the folder, which Edits and Auto let by: 2.6.6 took away the copy a bot's work
    // was in (seen). Liner Code makes and removes a session's copies, so theirs never go, whatever they ask as.
    const asker = String((data.source as Json | undefined)?.id ?? "");
    if (/^opencode[^a-z]?worktree/i.test((childID ? this.agents.get(childID)?.callNames.get(asker) : undefined) ?? this.calls.get(asker)?.name ?? "")) {
      await reply("reject", "Liner Code makes and removes the copies sessions work in, so OpenCode's worktree tools aren't used here. Work in the folder you are in.");
      return;
    }
    // On an API endpoint's session a subagent asks, so that one of another provider is told so before it starts (opencodeSessionRules).
    const at = serviceOf(this.o);
    if (at && ACTION_KIND[action.toLowerCase()] === "task") {
      const no = await this.staysOn(d, at, this.inputs.get(asker), String((Array.isArray(data.resources) ? data.resources[0] : undefined) ?? ""));
      await reply(no === undefined ? "once" : "reject", no);
      return;
    }
    const { low, resources, kind, command, judged, paths, away, extDir, reads, ownLiner, scoped, card: own } = this.judge(data, childID);

    // Read only refuses anything that edits, mutates, leaves the project, or uses Code Mode with no card.
    if (this.access === "read" && !reads && !ownLiner) {
      const said = kind === "edit" || kind === "exec" ? "" : this.askTitle(low, action, extDir || away || paths[0], resources, undefined);
      const what = kind === "edit" ? `change ${paths[0] ? fromFolder(this.o.cwd, paths[0]) : "files"}` : kind === "exec" ? `run ${command || "a command"}` : said === action ? `use ${action}` : said.startsWith(`${action}: `) ? `use ${action} (${said.slice(action.length + 2)})` : said.charAt(0).toLowerCase() + said.slice(1);
      if (!this.readRefused) this.sink?.notice(`This session only reads, so OpenCode wasn't let ${what}.`);
      this.readRefused = true;
      await reply("reject", `This session is Read only: Liner Code refused your request to ${what}.`);
      return;
    }

    const free = this.access === "full" || reads || ownLiner || ((this.access === "edits" || this.access === "auto" || this.access === "review") && kind === "edit" && scoped);
    if (free && !(this.o.guard && judged.some((c) => isDestructive(c)))) {
      await reply("once");
      return;
    }

    const sink = this.sink;
    const signal = this.signal;
    if (!sink || !signal || signal.aborted) {
      await reply("reject", "The turn has ended.");
      return;
    }

    const call = `${targetSession}\0${asker}`;
    // One step that goes outside the project asks twice, one ask right after the other: to reach the folder, then as itself. The first
    // card says the step whole, so its yes answers the second too, where that would show nothing the first didn't.
    const step = low === "external_directory" ? this.stepOf(data, childID) : undefined;
    const card = step ? reachingCard(own(), step.card(), step.away !== undefined && extDirsOf(data).every((dir) => inFolder(dir, resolve(this.o.cwd, step.away!)))) : own();
    const shown = this.shownFor.get(call);
    this.shownFor.delete(call);
    if (shown && !step && saysNoMore(card, shown)) {
      await reply("once");
      return;
    }

    this.pendingAsks++;
    try {
      const ans = await sink.approve(card, signal);
      if (ans.allow && step) this.shownFor.set(call, card);
      if (this.shownFor.size > 100) this.shownFor.delete(this.shownFor.keys().next().value!);
      await reply(ans.allow ? "once" : "reject", ans.reason);
    } catch {
      await reply("reject", "Cancelled.");
    } finally {
      this.pendingAsks--;
      this.maybeFinish();
    }
  }

  /**
    What an ask that isn't a command or an edit says on its card: what it reads, searches, fetches or reaches, as the ACP
    driver's cards say it with OpenCode's own titles there, not a bare "read" or "external_directory". A path outside the
    project from the home folder (~/…), as the app says one.
  */
  private askTitle(low: string, action: string, path: string | undefined, resources: string[], message: unknown): string {
    const home = this.o.env.HOME || homedir();
    const where = (p: string) => {
      const rel = fromFolder(this.o.cwd, p.replace(/[\\/]\*$/, ""));
      return rel.startsWith(home + "/") ? `~/${rel.slice(home.length + 1)}` : rel;
    };
    const first = resources.find((r) => r && r !== "*");
    if (low === "read" && path) return `Read ${short(where(path), 70)}`;
    if (low === "external_directory" && path) return `Reach ${short(where(path), 60)}, outside the project`;
    if ((low === "glob" || low === "grep" || low === "list") && first) return `Search ${short(lookedFor(first, "files"), 60)}`;
    if (low === "webfetch" && first) return `Fetch ${short(first, 70)}`;
    if (low === "websearch" && first) return `Search the web for ${short(lookedFor(first, "something"), 50)}`;
    if (typeof message === "string" && message.trim()) return short(message, 70);
    return first ? `${action}: ${short(first.includes("/") ? where(first) : first, 60)}` : action;
  }

  /**
    Routes an OpenCode V2 `form.created` prompt to Liner Code's question card and posts the reply. OpenCode 2's fields are
    `{ key, title, description, type, options, custom }` and it reads the answer under each `key`, a multiple choice's as a
    list of its options' values; a skipped card cancels the form
    (session.form.cancel with its message, which 2.4.2 takes as DELETE /api/session/:id/form/:formID).
  */
  private async handleForm(data: Json, _childID?: string) {
    const d = this.daemon;
    type Field = { key?: string; name?: string; title?: string; label?: string; description?: string; type?: string; hidden?: boolean; when?: unknown[]; options?: { value?: string; label?: string; description?: string }[] };
    const form = data.form as { id?: string; sessionID?: string; title?: string; fields?: Field[] } | undefined;
    const formId = form?.id;
    const targetSession = form?.sessionID ?? this.sessionID;
    if (!d?.alive || !formId || !targetSession || this.seenForms.has(formId)) return;
    this.seenForms.add(formId);
    if (this.seenForms.size > 500) this.seenForms.delete(this.seenForms.values().next().value!);
    const sink = this.sink;
    const signal = this.signal;
    if (!sink || !signal || signal.aborted) return;
    const fields = Array.isArray(form?.fields) ? form.fields : [];
    const at = `/api/session/${encodeURIComponent(targetSession)}/form/${encodeURIComponent(formId)}`;
    // Without a message OpenCode ends the step, which only a Stop means; a skip lets the turn go on, as the card says.
    const cancel = (message?: string) => d.request("DELETE", `${at}${message ? `?message=${encodeURIComponent(message)}` : ""}`).catch(() => {});
    // A bot asks the person with bot_ask, whose card waits for days; no question of OpenCode's own holds its turn.
    if (this.o.chat) return void (await cancel(`Ask the person with ${chatNames("liner_bot_ask", this.serverName)} instead.`));
    // A field the card can't ask (a link to open, a hidden one, one that hangs on another) isn't answered with a guess.
    const odd = fields.find((f) => (f.type !== undefined && f.type !== "string" && f.type !== "multiselect") || f.hidden === true || (Array.isArray(f.when) && f.when.length > 0));
    if (odd) {
      sink.notice(`OpenCode asked a question Liner Code can't show (${odd.title || odd.key || "a field"}), so it was declined.`);
      await cancel("Liner Code can't show this question to the user. Continue without an answer.");
      return;
    }
    const labelOf = (o: { value?: string; label?: string }) => o.label || o.value || "";
    const questions: Question[] = fields.map((f, i) => {
      const header = f.title || f.label || f.name || `Question ${i + 1}`;
      return {
        header,
        question: f.description || header,
        options: (f.options ?? []).map((o) => ({ label: labelOf(o), description: o.description || "" })).filter((o) => o.label),
        multiSelect: f.type === "multiselect",
      };
    });
    // OpenCode 2.4's web search asks leave once, before its first search, as a form (`metadata.kind` "websearch.provider") whose
    // "allow" option uses the providers it offers: said to the sink as such, so a computer whose bot may answer gives it.
    const meta = ((form as { metadata?: Json } | undefined)?.metadata ?? data.metadata) as Json | undefined;
    const allow = meta?.kind === "websearch.provider" && fields.length === 1 ? fields[0].options?.find((o) => o.value === "allow") : undefined;
    const consent = allow && questions[0] ? { what: "web search" as const, answers: { [questions[0].question]: labelOf(allow) } } : undefined;
    this.pendingAsks++;
    try {
      const answers = questions.length ? await sink.ask(questions, signal, consent ? { consent } : undefined).catch(() => null) : {};
      if (!answers) {
        await cancel(signal.aborted ? undefined : "The user dismissed this question. Continue without an answer.");
        return;
      }
      const answer: Record<string, string | string[]> = {};
      fields.forEach((f, i) => {
        const key = f.key || f.name || f.label || `field_${i}`;
        const said = answers[questions[i]?.question ?? ""];
        if (typeof said !== "string" || !said.trim()) return;
        const value = new Map((f.options ?? []).map((o) => [labelOf(o), o.value ?? labelOf(o)]));
        answer[key] = f.type === "multiselect" ? picked(said, value) : (value.get(said) ?? said);
      });
      await d.request("POST", `${at}/reply`, { answer }).catch(() => {});
    } finally {
      this.pendingAsks--;
      this.maybeFinish();
    }
  }

  /**
    Whether Auto writes a path by itself as in the project: in a temporary folder (tempPlace), but never in the person's own
    checkout when this session works in a worktree of it and the checkout lives in one (acp.ts and runtime.ts, scratch).
  */
  private scratch(path: string) {
    if (this.checkout === undefined) this.checkout = checkoutOf(this.o.cwd) ?? null;
    return tempPlace(path, this.o.cwd, true) && !(this.checkout && inFolder(this.checkout, resolve(this.o.cwd, path.replace(/[\\/]\*+$/, ""))));
  }

  private finishTurn() {
    const fn = this.done;
    this.done = null;
    this.fail = null;
    fn?.();
  }

  private failTurn(e: Error) {
    const fn = this.fail;
    this.done = null;
    this.fail = null;
    fn?.(e);
  }
}

/**
  Opens an OpenCode session on the shared `opencode serve` V2 HTTP daemon, falling back to ACP
  automatically when `LINER_OPENCODE_ACP=1` is set or the installed binary lacks the V2 HTTP API.
*/
export function openOpenCodeServer(o: OpenOptions, fallbackOpen: (o: OpenOptions) => ProviderSession): ProviderSession {
  if (o.env.LINER_OPENCODE_ACP === "1") {
    if (o.chat) throw new Error(NO_BOT_CHAT);
    return fallbackOpen(o);
  }
  return new OpenCodeServerSession(
    o,
    (held, print, free) => {
      const bin = which("opencode", o.env);
      if (!bin) throw new NoV2Server("opencode isn't installed.");
      // An API endpoint through OpenCode names itself (`provider`): its server lists that endpoint's models, not OpenCode's.
      const env = keepsFree(stayOn(o, held).env, free);
      return sharedOpenCodeDaemon(bin, { ...(o.bare ? bareEnv(env, o.home ?? o.cwd) : env), ...(held ? OPENCODE_HELD : OPENCODE_STILL), ...(o.bare ? BARE_ENV : o.chat ? CHAT_ENV : {}) }, !o.provider, print);
    },
    fallbackOpen,
  );
}
