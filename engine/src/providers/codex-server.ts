/*
  Codex through `codex app-server`: one long-lived process per session speaking JSON-RPC over
  stdio. Unlike `codex exec`, it can stop and ask: commands and edits come back as approval
  cards, Codex's own questions as question cards, and a message written mid-turn steers the
  running turn. Access maps onto Codex's sandbox and approval policy:
  - read:  read-only sandbox, never asks (a session that only reads)
  - ask:   read-only sandbox, asks to do anything more (every edit and write comes to you)
  - edits: read-only sandbox, edits in the project go ahead, asks to do anything more in a command
  - auto:  workspace-write sandbox, Codex decides when to ask
  - review: read-only sandbox, edits in the project go ahead; what a command asks to do more goes to the Reviewer, then to you
  - full:  full access; with the guard on what can't be undone asks, and Codex still asks when it judges a step risky
  Below Full, on a Mac, each sandbox is a permission profile of Liner Code's that also closes the places that hold keys to reading
  (codex-keys.ts): Codex runs a read it judges safe without asking, and its own sandbox read the whole disk.
  A Codex without them (Windows, Linux, an older one) runs edits and review in a workspace-write sandbox and asks about every command:
  asked only for more there, a command would read those places unasked at these two levels too (policyOf).
*/
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { Access, ErrorWhy, LimitWindow, ModelHolds, PlanEntry, Question, Usage } from "../../../contracts/src/index.ts";
import { ACCESS_NAMES, compactsAuto, compactsFrom, rank } from "../../../contracts/src/index.ts";
import { below, closesOnExit, endAll, jsonLines, killTree, lstartUtc, markedPids, markFile, marking, noEscapes, RUN_ENV, run, spawn, tailLines, THREAD_ENV, threadMark, which, withCodexPath, type Mark, type Proc } from "../exec.ts";
import { VERSION } from "../version.ts";
import { onlyReads } from "../reads.ts";
import { argvLine, commandRisk, ruleFor, writesDown } from "../risk.ts";
import { linerTitle } from "../agent-tools.ts";
import { checkoutOf, gitInside, inFolder, readableOutside, tempPlace } from "./acp.ts";
import { BARE_BASE, BARE_CONFIG, CHAT_CONFIG, chatServers, codexBare, serversOff } from "./codex-bare.ts";
import { ACCESS_NOTE, ASKS_BY_NAME, codexProfile, codexProfiles, keepsKeys } from "./codex-keys.ts";
import { dataUrl } from "./attachments.ts";
import { askToTrust, codexConfigs, codexProjects, heldFor, ownFiles, projectWordsFor } from "./project-files.ts";
import { LINER_WAIT_SEC, ResumeFailed, saysOf, scrub, type OpenOptions, type ProviderSession, type ToolUpdate, type TurnSink, type TurnText, type WakeTurn } from "./types.ts";
import type { Connection } from "../addons.ts";
import { besides, moreUnsent, withUnsent, within } from "./unsent.ts";

type Json = Record<string, unknown>;
type Msg = { id?: number | string; method?: string; params?: Json; result?: Json; error?: { code?: number; message: string } };

const POLICY: Record<Access, { sandbox: string; approval: string }> = {
  read: { sandbox: "read-only", approval: "never" },
  ask: { sandbox: "read-only", approval: "on-request" },
  edits: { sandbox: "workspace-write", approval: "untrusted" },
  auto: { sandbox: "workspace-write", approval: "on-request" },
  review: { sandbox: "workspace-write", approval: "untrusted" },
  full: { sandbox: "danger-full-access", approval: "on-request" },
};
/**
  A level's sandbox and policy. At Full with the guard on Codex asks about each command and edit it doesn't know to be safe, and only
  what can't be undone comes to you (freeAtFull): left to judge, it asked about `rm -f` alone, and a force push, sudo, a publish and
  `git reset --hard` ran with nobody asked (0.180.0, seen).
  `keys`: under Liner Code's profiles, Edits and Reviewer decides ask as Ask first does. Codex refuses to let a command ask for more
  access by name under `untrusted`, so one that was allowed there never had the network, and an install or a dev server failed after a yes.
*/
const policyOf = (access: Access, guard: boolean, keys = false) => (access === "full" && guard ? { ...POLICY.full, approval: "untrusted" } : keys && (access === "edits" || access === "review") ? POLICY.ask : POLICY[access]);
/** `rm` with -f as a command of its own, which Codex asks about at Full by itself; not another tool's rm (`docker rm -f`) nor a later command's -f. */
const FORCED_RM = /(?:^|[\n;&|({]|\b(?:then|do|else|sudo|xargs|command)\s)\s*(?:\S*\/)?rm\s(?:[^\n;&|]*\s)?-(?:\w*f|-f)/;
const sandboxPolicy = (s: string, cwd: string) => (s === "read-only" ? { type: "readOnly", networkAccess: false } : s === "workspace-write" ? { type: "workspaceWrite", writableRoots: [cwd], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false } : { type: "dangerFullAccess" });
/**
  A failed command's output with how it ended, since Codex's output can leave out what the shell
  said ("command not found" for a tool that isn't installed), and the row then failed with no reason.
*/
export function withExit(out: string | undefined, code: unknown) {
  if (typeof code !== "number" || code === 0) return out;
  const why = code === 127 ? ": a command in it isn't installed here" : code === 126 ? ": a command in it can't run" : code > 128 ? `: stopped by signal ${code - 128}` : "";
  return `${out?.trimEnd() ? `${out.trimEnd()}\n` : ""}[exit ${code}${why}]`;
}

/** All Codex says of a command its sandbox ended before it had said anything (0.180.0): what the command itself printed reaches only its model. */
const DENIED = "Command denied by sandbox";
/** What a command says that was refused by the sandbox, and one that found no network. */
const REFUSED_HERE = /operation not permitted|\bEPERM\b|denied by sandbox/i;
const NO_NETWORK = /could not resolve host|could not connect to server|couldn't connect|\bENOTFOUND\b|\bEAI_AGAIN\b|network is unreachable|nodename nor servname|name resolution|failed to lookup address|listen EPERM/i;
/**
  A failed command's output with what Codex's sandbox may have had to do with it, for its row: a bare "Operation not permitted" reads as
  the Mac's word on the person's own files. What a command printed is all there is to go by, and it can print such words itself, so this
  says what may be and what the level is known to hold (`keys`: under Liner Code's profiles), and keeps the output whole. `yes`: it was
  allowed, with what it was given by name; one just allowed may have run outside the sandbox, and nothing is said of it.
*/
export function heldBack(out: string | undefined, o: { access: Access; keys: boolean; yes?: { given?: { net: boolean } } }) {
  if (!out || o.access === "full" || (o.yes && !o.yes.given) || !(o.keys || out.trim() === DENIED)) return out;
  const closed = o.keys ? ", and your keys and sign-ins stay closed" : "";
  const holds = o.yes ? `a command gets only what its card named${closed}.` : `at ${ACCESS_NAMES[o.access]} a command that wasn't allowed more ${o.access !== "auto" && (o.keys || o.access === "read" || o.access === "ask") ? "only reads" : "writes only in the project and temporary folders"}, without the network${closed}.`;
  const said = o.keys && NO_NETWORK.test(out) && !o.yes?.given?.net ? `This ran without the network, which may be why${o.access === "read" ? "" : ": Codex has to ask for it"}.` : REFUSED_HERE.test(out) ? `Codex's sandbox may have refused part of this: ${holds}` : "";
  return said ? `${out.trimEnd()}\n[${said}]` : out;
}

/**
  A command's or a change's row status from Codex's item. One that was declined (you said no on its card, or the level refused
  it) never ran: it reads as not done, as a step stopped before it finished does, not as failed, and your no on its card says
  why. Liner Code's rows have no word of their own for it.
*/
export function itemStatus(it: { status?: unknown; exitCode?: unknown }, done: boolean): "running" | "done" | "failed" | "stopped" {
  if (!done) return "running";
  if (it.status === "declined") return "stopped";
  return it.status === "failed" || (typeof it.exitCode === "number" && it.exitCode !== 0) ? "failed" : "done";
}

const short = (s: unknown, n = 80) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** Where an update moves its file, from a change's kind (item/started) or an applyPatchApproval's file change: both carry move_path. */
const movedTo = (kind: unknown): string[] => {
  const to = kind && typeof kind === "object" ? (kind as { move_path?: unknown }).move_path : undefined;
  return typeof to === "string" && to ? [to] : [];
};

/** A Codex step's row titles, said one way by `codex exec` (codex.ts), the app server and an agent's own steps (stepOf). */
export const editTitle = (paths: string[]) => `Edit ${paths.slice(0, 3).join(", ")}${paths.length > 3 ? ` and ${paths.length - 3} more` : ""}`;
export const mcpTitle = (server: unknown, tool: unknown, args: unknown) => (server === "liner" ? linerTitle(String(tool), args) : `${server} · ${tool}`);
export const webTitle = (query: unknown) => `Search the web for ${short(query, 50)}`;
/** The thinking level as Codex takes it: Claude Code's extras (ultracode, ultrathink) mean nothing to it. */
export const codexEffort = (effort: string | undefined) => (effort && !/^ultra(code|think)$/.test(effort) ? effort : null);
/** The model as Codex takes it: none for "default", which is the one its config sets. */
export const codexModel = (model: string | undefined) => (model && model !== "default" ? model : null);

/** An agent's name from what Codex says of its thread: its role ("explorer" is "Explorer"), else its nickname. */
const agentNameOf = (role: unknown, nickname: unknown) => (typeof role === "string" && role.trim() ? role.trim().replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()) : typeof nickname === "string" && nickname.trim() ? nickname.trim() : "Subagent");
/**
  One agent row of Codex's (a spawnAgent call) that hasn't ended: its thread's own steps by item id,
  what it last said, and the turn that sent it (`sink`), where its row is: one still at work when that
  turn ends goes on in the background, on that row, until it ends.
*/
type CodexAgent = { key: string; title: string; status: "running" | "done" | "failed"; agent: NonNullable<ToolUpdate["agent"]>; calls: string[]; said: string; sink: TurnSink };

/** One word as a shell reads it: pieces each quoted its own way, joined, or a plain word with no quotes. Undefined for anything else. */
const oneWord = (text: string) => {
  if (/^[\w@%+=:,./-]+$/.test(text)) return text;
  const pieces = text.match(/'[^']*'|"(?:[^"\\]|\\[\s\S])*"|\\['"!]/g);
  return pieces?.join("") === text ? pieces.map((x) => (x[0] === "'" ? x.slice(1, -1) : x[0] === "\\" ? x[1] : x.slice(1, -1).replace(/\\(["$`\\])/g, "$1"))).join("") : undefined;
};
/**
  Codex wraps commands in a login shell: `/bin/zsh -lc "npm test"` reads as `npm test`. One with both kinds of quotes, or a `!`, comes in
  pieces, each quoted its own way (`"it's done"'! ok'`), and one of a single word with no quotes (`/bin/zsh -lc make`): read as the shell
  reads them, or its card shows the wrapping and the rules judge that.
*/
export const unwrap = (cmd: string) => {
  const m = /^(?:\S*\/)?(?:ba|z)?sh\s+-l?c\s+([\s\S]+)$/.exec(cmd.trim());
  return (m && oneWord(m[1])) ?? cmd;
};
/** What Codex asks to type into a terminal it has open outside its sandbox (`kind` writeStdin, 0.180.0): it writes it as a command, `write_stdin --session-id 5 'ls'`. A control key reads as `^C`. */
export const typedIn = (command: string) => {
  const m = /^write_stdin --session-id \S+ ([\s\S]+)$/.exec(command);
  return ((m && oneWord(m[1])) ?? command).replace(/[\x00-\x09\x0b-\x1f]/g, (c) => `^${String.fromCharCode(c.charCodeAt(0) + 64)}`).trimEnd();
};

type Entry = { access?: string; path?: { type?: string; path?: string; pattern?: string } };
/** Whether everything set in a part of an ask is one of the names known here. Null asks for nothing. */
const onlyHas = (part: unknown, names: string[]) => part === undefined || part === null || (typeof part === "object" && !Array.isArray(part) && Object.entries(part).every(([k, v]) => v === null || v === undefined || names.includes(k)));
const listOf = <T>(x: unknown, each: (v: unknown) => v is T) => x === undefined || x === null || (Array.isArray(x) && x.every(each));
const isText = (x: unknown): x is string => typeof x === "string";
/** A place in an ask as this knows it: what it may do there, and a path, a pattern or one of Codex's own names for a place. */
const isEntry = (x: unknown): x is Entry => {
  const e = x as Entry | null;
  return Boolean(e) && onlyHas(e, ["access", "path"]) && ["read", "write", "deny"].includes(String(e!.access)) && Boolean(e!.path) && onlyHas(e!.path, ["type", "path", "pattern", "value"]);
};
/** What an ask for more access names, for one command or for the rest of a turn: the network, the places, and its card's fields. */
function accessAsked(asked: unknown) {
  type Want = { network?: { enabled?: boolean | null } | null; fileSystem?: { read?: string[] | null; write?: string[] | null; entries?: Entry[] | null } | null };
  const want = (asked && typeof asked === "object" ? asked : {}) as Want;
  const files = want.fileSystem;
  // Allow grants what was asked, so nothing asked for goes unseen: with a part that isn't known here, at any depth, all of it is shown.
  const known = onlyHas(asked, ["network", "fileSystem"]) && onlyHas(want.network, ["enabled"]) && ["boolean", "undefined"].includes(typeof (want.network?.enabled ?? undefined)) && onlyHas(files, ["read", "write", "entries"]) && listOf(files?.read, isText) && listOf(files?.write, isText) && listOf(files?.entries, isEntry);
  const entries = known ? (files?.entries ?? []) : [];
  // Codex is moving from the read and write lists to `entries`, which also carry globs and special paths.
  const named = (e: Entry) => e.path?.path ?? e.path?.pattern ?? JSON.stringify(e.path);
  // Codex sends a path in both while it moves over: each shows once.
  const paths = (access: string, old?: string[] | null) => [...new Set([...(known ? (old ?? []) : []), ...entries.filter((e) => e.access === access).map(named)])];
  const write = paths("write", files?.write);
  const read = paths("read", files?.read);
  const net = Boolean(want.network?.enabled);
  const listed = [...(net ? [{ label: "Network", value: "Access the network" }] : []), ...write.map((x) => ({ label: "Write access to", value: x })), ...read.map((x) => ({ label: "Read access to", value: x })), ...paths("deny").map((x) => ({ label: "No access to", value: x }))];
  const odd = !known || !listed.length;
  return { net, write, read, odd, fields: odd ? [...listed, { label: "Asked for", value: JSON.stringify(asked ?? {}) }] : listed };
}

/**
  Codex's models that reason, from its catalog (codex.ts fills it as it detects Codex): a turn on one
  asks for reasoning summaries, which the catalog may default to none. Empty until then,
  when every turn asks.
*/
export const reasoning = new Set<string>();
/**
  Codex's models with a fast service tier, by the tier's id, from its catalog (codex.ts fills it as it detects Codex). Codex keeps a
  thread at the tier it was last given, also after a restart, and one set in config.toml is on from the start (0.180.0, seen). So a
  Codex that lists any is told of the tier wherever Liner starts, resumes or goes on with one: with the switch off, in a bot or a
  sidekick, nothing of theirs runs faster, a compaction neither. A Codex that lists none has no switch and is left as it is.
*/
export const fastTiers = new Map<string, string>();
/** What a run of `codex exec` is told where the person's config.toml sets a tier and no switch turned Fast on: standard speed (0.159.3 and 0.180.0, seen). */
export const standardSpeed = (env: NodeJS.ProcessEnv): string[] => (fastTiers.size && codexConfigKey(env, "service_tier") ? ["-c", 'service_tier="default"'] : []);
/** Whether a thread's tier, as Codex answers it, is one: "default" is standard speed, said out loud. */
const tierOn = (tier: unknown) => typeof tier === "string" && tier !== "" && tier !== "default";

/** Codex holds a thread for one writer, across every client on this CODEX_HOME. */
const IN_USE = /already has an active writer/i;
const IN_USE_TEXT = "This conversation is open in another Codex client, such as the Codex CLI or an IDE extension. Codex lets one client write to it at a time. Quit that client, then send your message again.";

/** How long a closed app server gets to end by itself. */
const KILL_AFTER_MS = 2000;
/** How long a close looks for what the app server started before ending it: a slow look never holds the close. */
const CLOSE_LOOK_MS = 1500;

/** A process as one `ps` lists it, with when it started (ms, to the second), which tells it from another given its pid since. */
type Started = Proc & { start?: number };

/** This user's processes with their parents and starts, in one `ps` (read in UTC, as exec.ts startedAt reads one). Windows: none. */
async function listed(): Promise<Started[]> {
  if (process.platform === "win32") return [];
  const uid = process.getuid?.();
  const r = await run("ps", ["-A", "-ww", "-o", "pid=", "-o", "ppid=", "-o", "uid=", "-o", "lstart=", "-o", "command="], { env: { ...process.env, LC_ALL: "C", TZ: "UTC" }, timeout: 5000, maxBuffer: 64 * 1024 * 1024 }).catch(() => null);
  if (!r || r.code !== 0) return [];
  return r.stdout.split("\n").flatMap((l): Started[] => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\w{3} \w{3} +\d+ \d\d:\d\d:\d\d \d{4})\s(.*)$/.exec(l);
    return m && (uid === undefined || Number(m[3]) === uid) ? [{ pid: Number(m[1]), ppid: Number(m[2]), start: lstartUtc(m[4]), command: m[5].trim() }] : [];
  });
}

/**
  How the app server's processes are looked at, here so a test can stand in for a program whose environment can't be read:
  `marked`, by its marker (exec.ts markedPids); `list`, the listing with starts; `every`, how often its tree is looked at while
  Codex runs a command.
*/
export const codexLooks = { marked: markedPids, list: listed, every: 2000 };
/** When to look for a stopped command on Codex's list of what's running: at once, then twice more. */
const LISTED_AFTER_MS = [0, 300, 1000];

/** A request Liner Code has no answer for: JSON-RPC's "method not found". */
class Unknown extends Error {}

/** A message sent with turn/start, the turn Codex said took it (once it said), and a way to hear when it's known whether Codex recorded it. */
type Sent = { text: string; turnId: string | null; known: Promise<void>; know: () => void };

/** What you sent, as Codex takes it: the text, and your images as data URLs. */
function input(text: string, files: string[] = []) {
  const images = files.flatMap((f) => {
    const url = dataUrl(f);
    return url ? [{ type: "image", url }] : [];
  });
  // A lone surrogate (half an emoji, from a cut) makes Codex drop the whole line and never answer.
  return [{ type: "text", text: text.toWellFormed(), text_elements: [] }, ...images];
}

/** The HTTP status Codex gives with a failure, inside the code that names it. */
const codexStatus = (e: { codexErrorInfo?: unknown }) => {
  const detail = e.codexErrorInfo && typeof e.codexErrorInfo === "object" ? (Object.values(e.codexErrorInfo)[0] as { httpStatusCode?: unknown } | undefined) : undefined;
  return typeof detail?.httpStatusCode === "number" ? detail.httpStatusCode : undefined;
};
/**
  A Codex failure is the plan's usage limit when Codex says so, by code or in words, or when it was turned away for too many
  requests while one of the plan's windows (as Codex last pushed them) stands used up and not yet reopened. A plain rate limit
  is not: an API key's tokens-a-minute 429 passes in seconds, and taking it for a used-up plan held Codex out of the fallback
  picks for an hour. That one is an error.
*/
export const isLimit = (e: { codexErrorInfo?: unknown; message?: string }, windows: LimitWindow[] = [], now = Date.now()) => {
  if (e.codexErrorInfo === "usageLimitExceeded" || /usage limit|hit your limit/i.test(e.message ?? "")) return true;
  const turnedAway = codexStatus(e) === 429 || /rate.?limit|\b429\b|too many requests/i.test(e.message ?? "");
  return turnedAway && windows.some((w) => w.usedPercent >= 100 && !(w.resetsAt && w.resetsAt <= now));
};

/** Codex's effort levels from least to most, to tell an effort raised from one lowered. */
const EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

/** A hook's output entries of one kind (hook/completed), as plain text: hooks print colour codes, which would show as `[33m`. */
const hookSaid = (entries: unknown, kind: string) =>
  (Array.isArray(entries) ? (entries as { kind?: unknown; text?: unknown }[]) : [])
    .filter((x) => x?.kind === kind && typeof x.text === "string")
    .map((x) => noEscapes(String(x.text)).replace(/\r/g, "").trim())
    .filter(Boolean)
    .join("\n");

/**
  A top-level key of the person's ~/.codex/config.toml, as a string: only what comes before the first table, since a profile's or an
  agent's table has keys of the same name (`[profiles.cheap]` with its own `model`), and in either kind of TOML quotes.
*/
export function codexConfigKey(env: NodeJS.ProcessEnv, key: string) {
  try {
    const top = readFileSync(join(env.CODEX_HOME || join(homedir(), ".codex"), "config.toml"), "utf8").split(/^\s*\[/m)[0];
    return new RegExp(`^\\s*${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "m").exec(top)?.slice(1).find((x) => x !== undefined);
  } catch {
    return undefined;
  }
}

/**
  What Codex is told of where to compact (OpenOptions.compactAt), as config overrides. It never goes past nine tenths of the window it
  keeps to, so for a later place it keeps to all the model holds. The window is said with every pick: a smaller one in the person's
  config.toml would else compact before it (0.180, seen). Nothing is told on Auto: what they set there stands.
*/
export function codexCompact(o: Pick<OpenOptions, "compactAt" | "holds">): Record<string, unknown> {
  if (!o.compactAt) return {};
  if (!o.holds) return { model_auto_compact_token_limit: o.compactAt };
  const at = compactsFrom("codex", o.compactAt, o.holds.most);
  return { model_context_window: at > compactsAuto("codex", o.holds)! ? o.holds.most : o.holds.works, model_auto_compact_token_limit: at };
}

/** What the person's config.toml, and the project's own where Codex reads them, say of compacting: a limit and a window of their own, the nearest to the folder standing, and whether any says anything of compacting beside the turn, when theirs stands. */
export type CodexOwn = { limit?: number; window?: number; beside: boolean };
export function codexOwn(env: NodeJS.ProcessEnv, cwd: string, held: boolean): CodexOwn {
  let mine = "";
  try {
    mine = readFileSync(join(env.CODEX_HOME || join(homedir(), ".codex"), "config.toml"), "utf8");
  } catch {
    // None of the person's: Codex's own stand.
  }
  const all = [mine, ...codexConfigs(cwd, held, env)];
  // Only what comes before the first table: a profile's or an agent's has keys of the same name.
  const last = (key: string) => all.map((t) => Number(new RegExp(`^\\s*${key}\\s*=\\s*([\\d_]+)`, "m").exec(t.split(/^\s*\[/m)[0])?.[1].replaceAll("_", "")) || undefined).findLast((n) => n !== undefined);
  return { limit: last("model_auto_compact_token_limit"), window: last("model_context_window"), beside: all.some((t) => /^[^#\n]*\basync_compaction\b/m.test(t)) };
}
/** The first Codex whose compaction beside the turn takes the share it starts at; an older one fails to load a thread that says it. */
const BESIDE_FROM = [0, 164];
/** Where it starts writing the summary, as a share of where it would stop the turn to do it: late, as one that is never used costs its tokens all the same, and with room for the steps meanwhile. */
const BESIDE_AT = 0.945;
/**
  Codex writes the summary of a long conversation beside the turn, and swaps it in between two steps, where it would else stop the
  turn at its limit until it is written. Off in 0.180, which calls it under development and warns of it in every thread (so the
  warning is silenced), and seen to keep every step, ask, steer and Stop that came while it wrote. By itself it would start at
  65 % of the window, and write some that are never used: here it starts just short of the limit, whatever that is. It runs with OpenAI's own
  service alone; with another one Codex stops the turn as before. `given`: what it is told of where to compact (codexCompact). `own`:
  what the settings it reads say of it (codexOwn).
*/
export function codexBeside(holds: ModelHolds | undefined, given: Record<string, unknown>, version: string | undefined, own: CodexOwn): Record<string, unknown> {
  const [major, minor] = (/^(\d+)\.(\d+)\./.exec(version ?? "") ?? []).slice(1).map(Number);
  if (major === undefined || (major === BESIDE_FROM[0] && minor < BESIDE_FROM[1]) || own.beside) return {};
  const limit = (given.model_auto_compact_token_limit as number | undefined) ?? own.limit;
  const window = (given.model_context_window as number | undefined) ?? (own.window && Math.min(own.window, holds?.most ?? own.window)) ?? holds?.works;
  // A limit of the person's on a model whose size isn't known: a share of what, nobody can say.
  if (limit && !window) return {};
  const share = Math.floor((limit ? Math.min(CODEX_LIMIT, limit / window!) : CODEX_LIMIT) * BESIDE_AT * 100);
  return share < 1 ? {} : { "features.async_compaction": { enabled: true, model_async_compact_threshold_percent: share }, suppress_unstable_features_warning: true };
}
/** The share of its window Codex stops at to compact when told nothing (contracts compactsAuto). */
const CODEX_LIMIT = 0.9;

type LimitSpan = { usedPercent: number; windowDurationMins?: number | null; resetsAt?: number | null };
export type CodexLimits = { limitId?: string | null; limitName?: string | null; primary?: LimitSpan | null; secondary?: LimitSpan | null; planType?: string | null };
/**
  One of Codex's rate-limit snapshots as the Usage windows Liner Code shows, said one way by account/rateLimits/read (codex.ts) and the
  live session's account/rateLimits/updated, so a pushed window takes the place of the one read (store.onWindow goes by label). The main
  allowance ("codex") goes unnamed: a pushed update may leave its name out.
*/
export function codexWindows(sn: CodexLimits): LimitWindow[] {
  const kindOf = (mins: number | null | undefined) => (!mins ? {} : { minutes: mins, ...(mins <= 300 ? { kind: "session" as const } : mins >= 40000 ? { kind: "monthly" as const } : mins >= 10000 ? { kind: "weekly" as const } : {}) });
  const span = (mins: number | null | undefined, fallback: string) => (!mins ? fallback : mins <= 300 ? `${Math.round(mins / 60)}-hour window` : mins >= 40000 ? "Monthly" : mins >= 10000 ? "Weekly" : `${Math.round(mins / 1440)}-day window`);
  const name = sn.limitName && sn.limitId !== "codex" ? `${sn.limitName}, ` : "";
  const window = (w: LimitSpan | null | undefined, fallback: string) => (w ? [{ label: `${name}${span(w.windowDurationMins, fallback)}`, usedPercent: w.usedPercent, resetsAt: w.resetsAt ? w.resetsAt * 1000 : undefined, ...kindOf(w.windowDurationMins) }] : []);
  return [...window(sn.primary, "Short window"), ...window(sn.secondary, "Long window")];
}

/** Codex's error codes for a request its policy refused, and for no capacity to run it (Codex 0.169's CodexErrorInfo). */
const REFUSED = new Set(["cyberPolicy", "bioPolicy", "misalignmentPolicyViolation"]);
const OVERLOADED = new Set(["serverOverloaded", "flexUnavailable", "policyCapacityUnavailable"]);
/** Codex's own words for the same refusals, for `codex exec`, which gives no code (its binary's messages). */
const REFUSED_WORDS = /^(This request has been flagged for possible cybersecurity risk|This content was flagged for possible biological risk|This request was blocked due to a misalignment policy violation)\b/;
/**
  Whether a Codex failure is a refusal under its policy or an overloaded or down service, so another tool could carry
  on. By code first; a code with an HTTP status in it
  (a stream that failed, retries that ran out) counts as down on a 503 or 529. Words only where no code came.
*/
export function codexWhy(e: { codexErrorInfo?: unknown; message?: string }): ErrorWhy | undefined {
  const info = e.codexErrorInfo;
  const code = typeof info === "string" ? info : info && typeof info === "object" ? Object.keys(info)[0] : undefined;
  if (code && REFUSED.has(code)) return "refusal";
  if (code && OVERLOADED.has(code)) return "overloaded";
  const status = codexStatus(e);
  if (status === 503 || status === 529) return "overloaded";
  if (code) return undefined;
  return REFUSED_WORDS.test((e.message ?? "").trim()) ? "refusal" : undefined;
}

/** A short-lived app-server for one question (limits, skills), closed after. */
export async function codexAsk<T>(env: NodeJS.ProcessEnv, cwd: string, method: string, params: Json, timeout = 20000): Promise<T> {
  // Asked before any message: a folder's own files wait for its trust here too (project-files.ts).
  const c = new CodexServer(env, cwd, { projects: codexProjects(cwd, heldFor(cwd, "read"), env) });
  let timer: NodeJS.Timeout | undefined;
  try {
    // Its start counts against the time too: an app server that never answers would hold the ask (and the
    // engine's one ask for limits at a time) and its process for good.
    return (await Promise.race([c.ready().then(() => c.request(method, params)), new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("Codex didn't answer in time.")), timeout)))])) as T;
  } finally {
    clearTimeout(timer);
    c.close();
  }
}

/** How long a turn waits for Liner Code's own tools to start, which Codex gives them too. */
const TOOLS_WAIT_MS = 30_000;
/** The same for the driver, and how long Codex may take to say they're starting. Shorter in the tests. */
export const toolsWait = { start: TOOLS_WAIT_MS, word: 300 };
/**
  Liner Code's own server and the connections you added, as Codex's config takes MCP servers. They
  go with the thread (thread/start, thread/resume) over stdin, never on the app server's command line.
*/
export function codexMcp(o: Pick<OpenOptions, "mcp">, connections: Connection[] = []): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  // Its tools approved by themselves, and under a policy of never (Read only) Codex otherwise refuses every MCP call ("MCP tool
  // call requires approval, but approval policy is never"), the sidekick's too. Most only reach this session's surfaces; Liner
  // Design's that write only write inside .liner/designs/ of this folder, on a canvas the person watches, with a copy kept each
  // turn, and the engine refuses them in a session that only reads. design_picture asks on its own card (claude.ts canUseTool).
  // In the model's first tool list, not behind Codex's tool_search: Codex 0.159 and later defer every MCP tool for an OpenAI
  // model unless the server omits them from the "deferred" surface (an older Codex ignores the key and keeps deferring).
  if (o.mcp) Object.assign(out, { "mcp_servers.liner.command": o.mcp.command, "mcp_servers.liner.args": o.mcp.args, "mcp_servers.liner.env": o.mcp.env, "mcp_servers.liner.tool_timeout_sec": LINER_WAIT_SEC, "mcp_servers.liner.startup_timeout_sec": TOOLS_WAIT_MS / 1000, "mcp_servers.liner.default_tools_approval_mode": "approve", "mcp_servers.liner.omit_tools_from": ["deferred"] });
  // `liner` is ours, and its tools go without a card: a connection of that name is any other server (as claudeMcp has it).
  for (const c of connections) {
    const at = `mcp_servers.${c.name === "liner" ? "liner-addon" : c.name}`;
    if (c.http) Object.assign(out, { [`${at}.url`]: c.http.url }, Object.keys(c.http.headers).length ? { [`${at}.http_headers`]: c.http.headers } : {});
    else if (c.stdio) Object.assign(out, { [`${at}.command`]: c.stdio.command, [`${at}.args`]: c.stdio.args, [`${at}.env`]: c.stdio.env });
  }
  return out;
}

/**
  Codex's shell snapshot off for a session with the person's secrets: with it on (the default from 0.179) Codex writes its whole
  environment to ~/.codex/shell_snapshots/<id>.sh, readable by every account, and leaves it there when it is killed. It goes after
  any config of the person's or an endpoint's, so none turns it back on.
*/
export const codexNoSnapshot = (secrets?: Record<string, string>): Record<string, unknown> => (secrets && Object.keys(secrets).length ? { "features.shell_snapshot": false } : {});

/**
  What Codex is told of the project's instructions while its files are held (project-files.ts): the names Codex itself reads in each
  folder, the person's own fallbacks among them (config.toml's project_doc_fallback_filenames).
*/
export function codexWords(cwd: string, env: NodeJS.ProcessEnv) {
  let own: string[] = [];
  try {
    const top = readFileSync(join(env.CODEX_HOME || join(env.HOME || homedir(), ".codex"), "config.toml"), "utf8").split(/^\s*\[(?!["'])/m)[0];
    own = [...(/^\s*project_doc_fallback_filenames\s*=\s*\[([^\]]*)\]/m.exec(top)?.[1] ?? "").matchAll(/["']([^"'/\\]+)["']/g)].map((m) => m[1]);
  } catch {
    // No config.toml, or one that can't be read: Codex's own names alone.
  }
  return projectWordsFor(cwd, ["AGENTS.override.md", "AGENTS.md", ...own]);
}

/** The most letters of one step's output Codex gives its model, whose middle it leaves out past some 10,000 tokens (0.180): the row's own limit is its end alone. */
const MODEL_READS = 40_000;
/** The process and its JSON-RPC plumbing. */
/** A value as `codex -c` takes it, in TOML: a string, number, true or list is written as JSON is, a table inline. */
const tomlKey = (k: string) => (/^[\w-]+$/.test(k) ? k : JSON.stringify(k));
export const toml = (v: unknown): string =>
  v && typeof v === "object" && !Array.isArray(v)
    ? `{ ${Object.entries(v)
        .filter(([, x]) => x !== undefined)
        .map(([k, x]) => `${tomlKey(k)} = ${toml(x)}`)
        .join(", ")} }`
    : JSON.stringify(v);

/**
  Why Codex didn't start, in plain words, from what it printed (`stderr`), the error starting it gave (`spawned`) and its exit code.
  An update that didn't finish is the usual cause: npm's launcher left without its platform's package, a launcher whose Node has
  gone, an older Codex put back without the app server. Codex's own words are kept where they say what to do. A Node stack trace
  is read for its error line: its last lines (what was said before) are only where it was thrown and Node's version.
*/
export function codexUnstarted(o: { stderr: string; spawned?: { code?: string; message: string }; code: number | null; env: NodeJS.ProcessEnv }): string {
  const err = o.stderr.trim();
  const again = "If Codex was just updated, the update may not have finished: install it again, then send your message again.";
  let said: string;
  // Node quotes the source line that threw above its error, and npm's launcher builds its message in a template there: that line
  // would name `${platformPackage}`. What was said is in the error line Node prints after it.
  const source = (l: string) => /\bthrow\s+new\s+\w*Error\s*\(|\$\{/.test(l);
  const told = err.split("\n").filter((l) => !source(l)).join("\n");
  const named = /Missing optional dependency (\S+?)\.?(?:\s+Reinstall Codex: ([^\n]+))?$/m.exec(told);
  const quoted = named ? null : /Missing optional dependency .*?Reinstall Codex: ([^`'"\n]+)/.exec(err);
  const missing = named ? { part: named[1], how: named[2] } : /Missing optional dependency/.test(err) ? { part: "", how: quoted?.[1] } : null;
  const runner = /^(?:\/usr\/bin\/)?env: '?([^':\s]+)'?: No such file or directory/m.exec(err);
  const thrown = /^\s+at /m.test(err) || /^Node\.js v\d/m.test(err) ? /^(?:[A-Za-z]*Error|Error \[\w+\]): .+$/m.exec(told)?.[0] : undefined;
  if (o.spawned?.code === "ENOENT") said = `Codex couldn't start: its program isn't where it was. ${again}`;
  else if (o.spawned?.code === "EACCES") said = `Codex couldn't start: its program isn't allowed to run. ${again}`;
  else if (o.spawned) said = `Codex couldn't start: ${o.spawned.message}`;
  else if (missing) said = `Codex can't start: its install is missing ${missing.part ? `${missing.part}, ` : ""}a part it needs, as happens when an update doesn't finish. Install it again${missing.how ? `: ${missing.how.trim().replace(/\.$/, "")}` : ""}.`;
  else if (runner) said = `Codex couldn't start: it runs on ${runner[1]}, which isn't on the PATH Liner Code starts it with. ${again}`;
  else if (/unrecognized subcommand '?app-server|unexpected argument '?app-server|no such (?:sub)?command:? '?app-server/i.test(err)) said = "This Codex has no app server, which Liner Code runs it through: an update may have put an older Codex in its place. Update Codex, then send your message again.";
  else if (thrown) said = `Codex couldn't start: ${thrown}${/Cannot find (?:module|package)/.test(thrown) ? `. ${again}` : ""}`;
  else if (err) said = `Codex couldn't start: ${err.split("\n").slice(-3).join("\n")}`;
  else said = `Codex stopped as it started (exit code ${o.code ?? "none"}) without saying why. ${again}`;
  return scrub(said, o.env);
}

export class CodexServer {
  child: ChildProcessWithoutNullStreams | null = null;
  private seq = 1;
  /** Each request with the process it went to: one that ends fails only its own. */
  private pending = new Map<number | string, { resolve: (v: Json) => void; reject: (e: Error) => void; child: ChildProcessWithoutNullStreams }>();
  private booting: Promise<void> | null = null;
  private stderr = "";
  /**
    The running process's own marker (RUN_ENV, with its file), which everything it starts inherits and keeps once it has left the
    tree (a command sent off with `nohup … &` or setsid, a dev server say), so its close ends that too, as an ACP agent's close
    and OpenCode's server's do. New for each process, so one started after a close is never taken for the one before.
  */
  private mark: Mark | undefined;
  /** Every process's marker since the last close, one whose process ended by itself included: the close ends what carries each. */
  private marks: Mark[] = [];
  /**
    Every process seen below the app server while it ran a command, by pid, with its start. Codex hands its commands neither the
    marker file nor, for Apple's own programs, an environment `ps -E` can read (codex 0.177.4: a setsid'd /bin/sleep carries the
    marker unseen), so one that leaves the tree is known by having been seen in it, and by its start, never by its pid alone.
  */
  private seen = new Map<number, number>();
  private watch: NodeJS.Timeout | undefined;
  onNotify: (method: string, params: Json) => void = () => {};
  onExit: (message: string) => void = () => {};
  onRequest: (method: string, params: Json) => Promise<Json> = async () => {
    throw new Error("Not handled");
  };
  private env: NodeJS.ProcessEnv;
  private cwd: string;
  /** Settings the server itself starts with (an API endpoint's model provider): a thread can't change the server's provider. */
  private config: Record<string, unknown>;
  /** What stands before the program on its command line: the system's wall round it (codex-bare.ts). */
  private wall: string[] = [];
  /** Its version, from what it called itself as it started ("liner-code/0.180.0 (Mac OS …)"). */
  version: string | undefined;
  constructor(env: NodeJS.ProcessEnv, cwd: string, config: Record<string, unknown> = {}) {
    this.env = env;
    this.cwd = cwd;
    this.config = config;
  }
  /** Settings and a wall known only once something was asked first; before it starts. */
  hold(o: { config: Record<string, unknown>; wall: string[] }) {
    this.config = { ...this.config, ...o.config };
    this.wall = o.wall;
  }

  ready() {
    if (this.booting) return this.booting;
    const bin = which("codex", this.env);
    if (!bin) return Promise.reject(new Error("Codex isn't installed."));
    const args = ["app-server", ...Object.entries(this.config).flatMap(([k, v]) => ["-c", `${k}=${toml(v)}`])];
    // Its session's marker, for the Browser to know a dev server Codex starts as the session's (surfaces.ts), and its own, which
    // its close ends what carries. Its file is named for the same value, as Claude Code's is, so a dead engine's sweep finds by
    // its environment too what let the file go (exec.ts sweepMarks).
    const thread = this.env[THREAD_ENV];
    const value = randomUUID();
    const mark: Mark = { name: RUN_ENV, value, file: process.platform === "win32" ? undefined : markFile("run", value) };
    this.mark = mark;
    this.marks.push(mark);
    const { stdio, done } = marking(["pipe", "pipe", "pipe"], [mark, ...(thread ? [threadMark(thread)] : [])]);
    let child: ChildProcessWithoutNullStreams;
    try {
      const [first, ...rest] = [...this.wall, bin, ...args];
      child = spawn(first, rest, { cwd: this.cwd, env: withCodexPath(bin, { ...this.env, [RUN_ENV]: value }), stdio: stdio as ["pipe", "pipe", "pipe"] }) as ChildProcessWithoutNullStreams;
    } finally {
      done();
    }
    this.child = child;
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d: string) => (this.stderr = tailLines(this.stderr + d, 4000)));
    // A process closed while it was still talking: what it says now is nobody's, and an answer to it would reach the next one.
    // A throw while handling a line is said in the log, not left as an unhandled rejection.
    jsonLines(child.stdout, (v) => void (this.child === child && this.onMessage(v as Msg).catch((e) => console.error("Codex's app server sent a line that couldn't be handled:", e))));
    const said = () => scrub(this.stderr.trim().split("\n").slice(-3).join("\n"), this.env);
    const fail = (err: Error) => {
      for (const [id, p] of this.pending)
        if (p.child === child) {
          this.pending.delete(id);
          p.reject(err);
        }
    };
    // It didn't start (a project folder that's gone): without a listener this throws, and "close" never comes.
    let unstarted = "";
    let spawned: NodeJS.ErrnoException | undefined;
    child.on("error", (e: NodeJS.ErrnoException) => {
      spawned ??= e;
      unstarted ||= existsSync(this.cwd) ? e.message : `${this.cwd} isn't there any more.`;
    });
    // Up once it has answered initialize: till then, an end is a start that failed, said for what it most likely is (codexUnstarted).
    let up = false;
    // While it starts, "close" says why it ended: a write to a process that never started or already went fails first, with less.
    child.stdin.on("error", (e) => {
      if (up) return fail(new Error(said() || `Codex's app server stopped reading: ${e.message}`));
      // One that stopped reading and stays up never closes: its start fails a moment on.
      setTimeout(() => this.child === child && fail(new Error(codexUnstarted({ stderr: this.stderr, spawned, code: child.exitCode, env: this.env }))), 1000).unref();
    });
    closesOnExit(child);
    child.on("close", (code) => {
      // Ended by itself while it started (not closed, by Stop or an update of the session), with its folder still there.
      const failed = !up && this.child === child && !(unstarted && !existsSync(this.cwd));
      const err = new Error(failed ? codexUnstarted({ stderr: this.stderr, spawned, code, env: this.env }) : said() || unstarted || `Codex's app server exited with ${code}.`);
      fail(err);
      // A process closed earlier (Stop, an update) ending now leaves the one that replaced it alone.
      if (this.child !== child) return;
      this.onExit(err.message);
      this.child = null;
      this.booting = null;
    });
    this.booting = (async () => {
      const said = await this.request("initialize", { clientInfo: { name: "liner-code", title: "Liner Code", version: VERSION }, capabilities: { experimentalApi: true, requestAttestation: false } });
      this.version = /\/(\d+\.\d+\.\S+)/.exec(String(said?.userAgent ?? ""))?.[1];
      up = true;
      this.notify("initialized", {});
    })().catch((e) => {
      // Refused with the process up: the next ask starts again rather than standing on this for good.
      if (this.child === child) this.close();
      throw e;
    });
    return this.booting;
  }

  private write(m: Json) {
    this.child?.stdin.write(`${JSON.stringify(m)}\n`);
  }
  /** `timeout`: a request that isn't answered in this many ms fails, and is forgotten, so a late answer finds nothing waiting. */
  request(method: string, params: Json, timeout?: number): Promise<Json> {
    const id = this.seq++;
    const child = this.child;
    // No process to ask, or one that's going: an answer would never come (Synara: codexAppServerManager.ts,
    // "a child that stopped draining stdin must never hold" the session).
    if (!child || !child.stdin.writable) return Promise.reject(new Error("Codex's app server isn't running."));
    return new Promise((resolve, reject) => {
      let late: NodeJS.Timeout | undefined;
      const done = <T>(f: (v: T) => void) => (v: T) => (clearTimeout(late), f(v));
      this.pending.set(id, { resolve: done(resolve), reject: done(reject), child });
      if (timeout) {
        late = setTimeout(() => this.pending.delete(id) && reject(new Error(`Codex didn't answer ${method} in time.`)), timeout);
        late.unref();
      }
      this.write({ id, method, params });
    });
  }
  notify(method: string, params: Json) {
    this.write({ method, params });
  }

  private async onMessage(m: Msg) {
    if (m.id !== undefined && !m.method) {
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message));
      else p.resolve((m.result ?? {}) as Json);
      return;
    }
    if (!m.method) return;
    if (m.id === undefined) return this.onNotify(m.method, m.params ?? {});
    try {
      this.write({ id: m.id, result: await this.onRequest(m.method, m.params ?? {}) });
    } catch (e) {
      this.write({ id: m.id, error: { code: e instanceof Unknown ? -32601 : -32603, message: e instanceof Error ? e.message : String(e) } });
    }
  }

  /**
    What this process started that has left its tree and still runs: marked as its own, but no longer below it (a command sent off
    with `nohup … &`, setsid or a double fork, a dev server say). Its close would end those, so an idle close and a reopen wait.
    A listing that doesn't answer leaves the app server's own children among them too: kept rather than ended, never the reverse.
  */
  async detached(): Promise<number[]> {
    const c = this.child;
    const mark = this.mark;
    if (!c?.pid || !mark) return [];
    const [all, pids] = await Promise.all([codexLooks.list().catch(() => [] as Started[]), codexLooks.marked(mark).catch(() => new Set<number>())]);
    const tree = new Set([c.pid, ...below(all, c.pid).map((p) => p.pid)]);
    // And what was seen in its tree and has left it: by its pid and its start together, so a pid given out since is never taken for it.
    const left = this.left(all).filter((p) => !tree.has(p.pid));
    return [...new Set([...[...pids].filter((pid) => !tree.has(pid)), ...left.map((p) => p.pid)])];
  }

  /** Looks at its tree now and every few seconds while `on` (a command of its runs), and once more as that ends. */
  watching(on: boolean) {
    if (on && !this.watch) {
      void this.look();
      this.watch = setInterval(() => void this.look(), codexLooks.every);
      this.watch.unref();
    } else if (!on && this.watch) {
      clearInterval(this.watch);
      this.watch = undefined;
      void this.look();
    }
  }

  /** Remembers what is below the app server now, with each one's start. */
  private async look() {
    const pid = this.child?.pid;
    if (!pid) return;
    const all = await codexLooks.list().catch(() => [] as Started[]);
    // below() keeps the listing's own rows, starts and all.
    for (const p of below(all, pid) as Started[])
      if (p.start !== undefined) {
        this.seen.delete(p.pid);
        this.seen.set(p.pid, p.start);
      }
    // The oldest go first: a session that runs many commands keeps a bounded list.
    for (const pid of this.seen.keys()) {
      if (this.seen.size <= 2000) break;
      this.seen.delete(pid);
    }
  }

  /** Of the processes seen in its tree, those that still run as the same process: the same pid with the same start, in `all`. */
  private left(all: Started[], seen = this.seen) {
    return all.filter((p) => p.start !== undefined && seen.get(p.pid) === p.start);
  }

  /**
    Ends the app server and everything marked as its own, as an ACP agent's close does (acp.ts close): its tree, read first (once
    it goes, what it started is pid 1's), then whatever still carries the marker of any process it ran since the last close, a
    command sent to the background with nohup or setsid among them, children first, and checked gone (exec.ts endAll). Settles once
    all of it has gone, so whoever waits (Runtime.ending) opens the next one on this thread only then: one that resumes the thread
    beside the old process still holding it is refused as in use (IN_USE). Bounded: an app server that hasn't gone a second after
    its SIGKILL is let go, rather than holding the next turn for good.
  */
  close(): Promise<void> {
    const c = this.child;
    this.child = null;
    // Asked again after this, it starts a process of its own rather than standing on this one's start.
    this.booting = null;
    const marks = this.marks.splice(0);
    this.mark = undefined;
    clearInterval(this.watch);
    this.watch = undefined;
    const seen = new Map(this.seen);
    this.seen.clear();
    const up = Boolean(c && c.exitCode === null && c.signalCode === null);
    let timer: NodeJS.Timeout | undefined;
    const tree = up && c!.pid && process.platform !== "win32" ? Promise.race([codexLooks.list().then((all) => below(all, c!.pid!), () => [] as Proc[]), new Promise<Proc[]>((r) => (timer = setTimeout(() => r([]), CLOSE_LOOK_MS)))]).finally(() => clearTimeout(timer)) : Promise.resolve([] as Proc[]);
    // What carries a marker, by its environment where that can be read, listed for endAll.
    const carrying = async (mark: Mark) => {
      const pids = await codexLooks.marked(mark);
      return pids.size ? (await codexLooks.list()).filter((p) => pids.has(p.pid)) : [];
    };
    // What was seen in its tree and left it, each listed again just before it's ended: the same start, or it's another process.
    const strays = async () => this.left(await codexLooks.list(), seen);
    const ended = tree.then((left) => {
      if (!c || !up) return endAll(left).then(() => undefined, () => undefined);
      const gone = new Promise<void>((resolve) => {
        const cap = setTimeout(resolve, KILL_AFTER_MS + 1000);
        cap.unref();
        c.once("exit", () => (clearTimeout(cap), resolve()));
      });
      // On Windows, with the commands it started (they leave its job by themselves).
      if (process.platform === "win32") killTree(c);
      else {
        c.kill();
        // One that ignores it would stay for good, unseen.
        setTimeout(() => c.exitCode === null && c.signalCode === null && c.kill("SIGKILL"), KILL_AFTER_MS).unref();
      }
      // What was below it, though it left its group: ended with it, and asked again harmlessly if it went with it.
      return Promise.all([gone, endAll(left).then(() => undefined, () => undefined)]).then(() => undefined);
    });
    return Promise.all([
      ended,
      ...marks.map((mark) =>
        tree
          .then(() => carrying(mark))
          .then((left) => endAll(left, () => carrying(mark)))
          .then(() => undefined, () => undefined)
          // The marker goes with the process that held it, once nothing holds it.
          .finally(() => mark.file && rmSync(mark.file, { force: true })),
      ),
      ...(seen.size ? [tree.then(strays).then((left) => endAll(left, strays)).then(() => undefined, () => undefined)] : []),
    ]).then(() => undefined);
  }
}

export class CodexServerSession implements ProviderSession {
  private server: CodexServer;
  private thread: string | undefined;
  private opened = false;
  private turnId: string | null = null;
  private sink: TurnSink | null = null;
  private signal: AbortSignal | null = null;
  /** Ends the turn under way; with an error, as failed by it (a turn's end that couldn't be handled). */
  private done: ((e?: Error) => void) | null = null;
  private streamed = new Set<string>();
  /** A running command's output so far, by item; it reaches the row a few times a second. */
  private outputs = new Map<string, { text: string; title: string; input: string; timer?: NodeJS.Timeout }>();
  private changes = new Map<string, string[]>();
  /**
    Codex's running totals at its last report, by thread (a subagent's thread reports its own), to count
    each step from; none yet in this process.
  */
  private counted = new Map<string, { input: number; cached: number; output: number }>();
  /**
    Turns you stopped: their late turn/completed ends nothing. The newest 100: one whose
    end never comes isn't kept for the session's life.
  */
  private stale = new Set<string>();
  /** Turns of this connection Codex has said started (turn/started), the newest 50: one not among them can't be interrupted yet (interrupt). */
  private begun = new Set<string>();
  /** Interrupts waiting for their turn to start, by turn. */
  private queued = new Map<string, () => void>();
  private staleAdd(turnId: string) {
    this.stale.add(turnId);
    if (this.stale.size > 100) this.stale.delete(this.stale.values().next().value!);
  }
  /** This turn's failure, said once when the turn ends (Codex sends it as an error, then again with the turn). */
  private failure: { message?: string; codexErrorInfo?: unknown } | null = null;
  /** The thread it was to resume and couldn't: said once, on a turn that goes on, so the runtime sends the conversation so far. */
  private lost: string | undefined;
  /** The thread opening, while it does. */
  private opening: Promise<void> | null = null;
  /** The turn's start is still waiting on Codex: if Codex exits now, that request fails with the same words, which are said once, by the throw. */
  private starting = false;
  /** While a turn/start is unanswered, the turns that ended: only its answer tells this turn's end from an earlier one's. */
  private early: Map<string, Json> | null = null;
  /** A /compact is the turn: Codex may run it as a turn of its own, which it says with turn/started. */
  private compacting = false;
  /** A retry's line on the timeline, while Codex retries. */
  private retry: string | null = null;
  /** This turn's answers that have streamed and not yet completed, by item. */
  private drafts = new Set<string>();
  /**
    Answers a stream error cut off (an `error` with willRetry): Codex starts the answer again as a new item and never completes
    these, so each is taken back once a replacement completes, rather than left half-written above the whole answer.
  */
  private cutOff = new Set<string>();
  /** What a hook that stopped this turn's run said (hook/completed), for the turn's error. */
  private hookStop: string | null = null;
  /** The thinking level the thread was opened with: Codex keeps a loaded thread at it and ignores a higher one a turn asks for. */
  private loadedEffort: string | null = null;
  /** Where the thread was told to compact as it was opened (OpenOptions.compactAt). */
  private loadedCompact: number | undefined;
  /** How much the context held at its last request, and at the start of each compaction under way, by item: what it was before it. */
  private held: number | undefined;
  /** A limit of the person's or the project's own in the settings Codex reads, as the thread was opened. */
  private ownLimit: number | undefined;
  private compactFrom = new Map<string, number | undefined>();
  /** The main allowance's windows as Codex last pushed them (account/rateLimits/updated): a usage limit says from them when it reopens. */
  private windows: LimitWindow[] = [];
  /** Subagents' turns running, by thread (each thread on this connection is this session's: it has its own process). */
  private others = new Map<string, string>();
  /** Commands running, by item, with the process Codex says stops each: none for one that went through a card (see processOf). */
  private running = new Map<string, { threadId: string; turnId: string; processId: string | null }>();
  /** You pressed Stop: what starts now is stopped too, and what ends now wakes nothing. Until your next turn. */
  private stopping = false;
  /** The subagents this thread started: the prompt each was given, and its last words. */
  private kids = new Map<string, { prompt: string; said: string; unasked?: string[] }>();
  /** Their rows, by each agent's thread, until each ends: who it is, its steps and counts, kept up whether or not a turn of yours runs. */
  private agents = new Map<string, CodexAgent>();
  /** What Codex said of an agent's thread as it started, its name, when that came before its row. */
  private agentNames = new Map<string, string>();
  /** The agents Codex's newer models sent (activity), by thread: each one's path, kept once it has ended, as it may be given more. */
  private paths = new Map<string, string>();
  /** Agents you stopped alone, until they end: an interrupted turn of theirs is their end, where the model that sent one may only have redirected it. */
  private halted = new Set<string>();
  /** What's waiting to wake the parent, if anything is; a subagent finishing meanwhile joins it. */
  private waking: { pending: boolean; details: string[] } | null = null;
  /**
    The message the last turn sent, until Codex records it (a userMessage item) or its turn ends: Codex can answer turn/start
    before it records the message, so a Stop that comes first can leave it never having it.
  */
  private sent: Sent | null = null;
  /** What you sent that Codex never recorded, put in front of your next message (unsent.ts). */
  private unsent: string | undefined;
  /** The person's checkout this session's worktree belongs to (checkoutOf), once looked for; null when it's none. */
  private checkout: string | null | undefined;
  /**
    Whether Codex took Liner Code's permission profiles (codex-keys.ts) as the thread opened: false for a Codex that doesn't know
    them or a profile its managed settings refuse, whose turns go under the old sandbox; unknown until the thread opens.
  */
  private profiled: boolean | undefined;
  /** Codex refused the profiles (its managed settings allow only their own), which you're told once: its commands can read keys. */
  private refusedKeys: "unsaid" | "said" | undefined;
  /** Commands that were allowed and haven't ended, by item, with what they were given by name: undefined for one just allowed, which may run outside the sandbox (heldBack). */
  private passed = new Map<string, { net: boolean } | undefined>();
  /** Why Liner Code itself refused steps this turn, each told to Codex's model once (insteadOf). */
  private refusals = new Set<string>();
  /** Calls of the person's own servers under way, by item, and whether an ask was tied to each. */
  private calls = new Map<string, { name: string; args: string; asked?: true }>();
  /** Whether the open thread was started without the project's own Codex files (project-files.ts), and whether there were any. */
  private own = { held: false, some: false };
  private o: OpenOptions;

  constructor(o: OpenOptions) {
    this.o = o;
    this.thread = o.resume;
    // The process itself never reads the project's own files: each thread says for itself whether it does (open).
    this.server = new CodexServer({ ...o.env, ...o.secrets }, o.cwd, { projects: codexProjects(o.cwd, true, o.env), ...o.config, ...codexNoSnapshot(o.secrets) });
    this.server.onNotify = (method, params) => {
      try {
        this.onNotify(method, params);
      } catch (e) {
        // A turn's end that couldn't be handled (a sink that threw, a bug for an odd item) still ends it, as failed, with the
        // reason, rather than leaving it running until Stop. Another turn's end ends nothing here, as onNotify has it.
        const id = (params.turn as Json | undefined)?.id;
        const ours = !params.threadId || !this.thread || params.threadId === this.thread;
        if (method === "turn/completed" && ours && this.done && (!id || !this.turnId || id === this.turnId)) this.done(e instanceof Error ? e : new Error(String(e)));
        else throw e;
      }
    };
    this.server.onRequest = (method, params) => this.onRequest(method, params);
    this.server.onExit = (message) => {
      this.opened = false;
      // Its agents went with it.
      this.endAgents("failed");
      // Said here for a turn under way; one still opening fails with the same words itself, which would say them twice.
      // A sink that throws saying it doesn't keep the turn from ending, nor throws out of the process's close.
      try {
        if (this.sink && this.done && !this.starting) this.sink.error(message);
      } catch (e) {
        console.error("Codex's app server ended, and that couldn't be said:", e);
      }
      this.done?.();
    };
  }

  /** A text about to be cut short, without the person's secrets: half of one is one nothing after this would know. */
  private shown = (s: string) => this.o.hide?.(s) ?? s;

  /**
    A new thread, not said to the runtime until its tools are there and a turn is about to begin in it: a bot's with none goes no
    further (toolsReady), a Stop may come while they start, and a thread named with nothing in it would be taken for one that knows
    the conversation, which Codex can't even resume.
  */
  private unsaid = false;
  /** How Liner Code's own tool server stands for this thread, as Codex says it: starting, ready, failed or cancelled. */
  private tools?: string;
  private toolsSaid = () => {};
  /**
    Liner Code's own tools are there before the turn starts. Codex 0.179 gives a thread's servers about a second and then asks its model
    without the ones still starting, so on a busy computer the first turn had none of them (a bot's chat could do nothing at all).
    Waited for while Codex says they're starting, TOOLS_WAIT_MS at most, and said where they didn't come. A Codex that says nothing
    of its servers waits for them itself, so there is nothing to wait for here.
  */
  private async toolsReady(sink: TurnSink, aborted: Promise<null>) {
    if (!this.o.mcp) return;
    // Codex says a server is starting as the thread opens: the word may come just after its answer.
    if (this.tools === undefined) await Promise.race([new Promise<void>((r) => (this.toolsSaid = r)), new Promise((r) => setTimeout(r, toolsWait.word).unref()), aborted]);
    if (this.tools === "starting") await Promise.race([new Promise<void>((r) => (this.toolsSaid = r)), new Promise((r) => setTimeout(r, toolsWait.start).unref()), aborted]);
    // Stopped as it waited: how long they would have taken isn't known, and nothing goes on without them.
    if ((this.tools !== "starting" && this.tools !== "failed") || this.signal?.aborted) return;
    // A bot with none of its tools could start no work, ask nothing and keep nothing, and would say it did: the turn says so instead.
    if (this.o.chat) throw new Error("The bot's own tools didn't start in Codex, so nothing was sent. Send your message again.");
    // Opened again for the next message (owes): Codex doesn't start a failed server again by itself.
    sink.notice("Liner Code's own tools didn't start in time, so Codex works without them in this turn. Send your message again if it needed one.", "liner-tools");
  }

  private async open() {
    if (this.o.bare && !this.opened) this.server.hold(await codexBare(this.o));
    await this.server.ready();
    if (this.opened) return;
    // Liner Code's own tools and your connections, as config overrides the way `codex -c` takes them.
    let mcp = codexMcp(this.o, this.o.connections);
    // Only a model, or a bot's chat, which only talks: none of the person's MCP servers either, by the names Codex itself has for them.
    // A read-only tool of theirs would run with no card. A Codex that won't say them opens nothing.
    const said = this.o.bare || this.o.chat ? await this.server.request("config/read", { includeLayers: false, cwd: this.o.cwd }, 10_000).catch((e: Error) => {
      throw this.o.bare ? e : new Error(`Codex didn't say which MCP servers of yours it has, so this chat can't be kept from them, and nothing was sent. Update Codex if it stays so. (${e.message})`);
    }) : undefined;
    const servers = said?.config;
    const bare = this.o.bare ? { ...BARE_CONFIG, ...serversOff(servers) } : this.o.chat ? CHAT_CONFIG : {};
    if (this.o.chat && !this.o.bare) mcp = chatServers(mcp, servers);
    // An API endpoint's model provider, when this Codex runs one.
    // A sidekick sends no agents of its own. Both keys are booleans codex-cli 0.167.0 takes (its config load
    // rejects any other type for either): agents.enabled is the one OpenAI documents, features.multi_agent the feature flag.
    // A bot's chat only talks (OpenOptions.chat): no agents of its own either, and no shell nor a picture opened from the disk, as on Claude Code, and no sleep, which would hold its one turn for hours.
    // Nor in a Teamwork session, whose agents are Liner Code's (OpenOptions.swarm). And where nobody is there to answer in it (a brief, a
    // scan, a one-off read), or a bot asks with bot_ask, no question of Codex's own: 0.180.0's is a message that waits for one back.
    const alone = { ...(this.o.sidekick || this.o.scan || this.o.chat || this.o.swarm ? { "agents.enabled": false, "features.multi_agent": false } : {}), ...(this.o.sidekick || this.o.scan || this.o.chat || this.o.ephemeral ? { "tools.experimental_request_user_input.enabled": false } : {}), ...(this.o.chat ? { "features.shell_tool": false, "features.unified_exec": false, "features.view_image": false, "features.sleep_tool": false } : {}) };
    // A Liner Security scan reads the project and nothing else: no web search either (OpenOptions.scan; Codex's own setting). Nor
    // does a bot's chat, which only talks.
    const inside = this.o.scan || this.o.chat ? { web_search: "disabled" } : {};
    // Codex's own goals off: Codex starts a goal's next turn by itself once a turn ends, where no turn of Liner Code's shows it, asks
    // in it or stops it. Liner Code's /goal runs its own turns. An endpoint's config may still set it.
    // The thinking level goes with the thread too, not only with each turn: Codex runs a loaded thread at the level it was opened
    // with and ignores a higher one turn/start asks for, so a thread opened without one ran at config.toml's. The one you picked wins.
    const effort = codexEffort(this.o.effort);
    // A project's own Codex files (its servers, hooks and rules) wait below Full for the person to trust the folder, and Codex never
    // writes a folder down as trusted in their config.toml by itself: it's told either way (project-files.ts).
    const held = heldFor(this.o.cwd, this.o.access);
    const project = held ? codexWords(this.o.cwd, this.o.env) : undefined;
    // Where it compacts a long conversation by itself, and that it does it beside the turn. A thread keeps both as it was opened with them.
    const compacts = this.o.bare || this.o.ephemeral ? {} : codexCompact(this.o);
    const theirs = codexOwn(this.o.env, this.o.cwd, held);
    const beside = this.o.bare || this.o.ephemeral ? {} : codexBeside(this.o.holds, compacts, this.server.version, theirs);
    this.loadedCompact = this.o.compactAt;
    this.ownLimit = theirs.limit;
    const config = { ...mcp, "features.goals": false, ...alone, ...inside, ...compacts, ...beside, ...this.o.config, ...bare, ...(effort ? { model_reasoning_effort: effort } : {}), ...codexNoSnapshot(this.o.secrets), projects: codexProjects(this.o.cwd, held, this.o.env) };
    // The profiles that close the places holding keys go with the thread at every level, Full too, so a level lowered later has them;
    // the thread opens under its level's, and at Full under Codex's own full-access profile, so Codex says either way whether it took them.
    const profile = keepsKeys() ? (codexProfile(this.o.access) ?? ":danger-full-access") : null;
    // Liner Code answers every ask itself, at the level you chose: a reviewer set in your Codex config, or kept from a resumed thread,
    // would answer them before Liner Code sees them, and leaving the reviewer out on resume keeps the thread's own.
    const told = [this.o.soul, project].filter(Boolean).join("\n\n");
    // A session that may be allowed more is let ask for it by name, one command at a time, and told how (codex-keys.ts, ASKS_BY_NAME): not
    // one that only reads for good, which is never asked about.
    const asks = !(this.o.bare || this.o.chat || this.o.scan || this.o.side || this.o.ephemeral);
    // Not one begun at Full, which has no sandbox: lowered later, it goes by what Codex itself says of its sandbox then.
    const words = (keys: boolean) => [told, keys && profile && asks && this.o.access !== "full" ? ACCESS_NOTE : ""].filter(Boolean).join("\n\n");
    const settings = (keys: boolean, p = policyOf(this.o.access, this.o.guard, keys && Boolean(profile))) => ({ cwd: this.o.cwd, approvalPolicy: p.approval, approvalsReviewer: "user", ...(keys && profile ? { permissions: profile } : { sandbox: p.sandbox }), model: codexModel(this.o.model), ...(this.o.bare ? { baseInstructions: BARE_BASE } : {}), developerInstructions: words(keys) || null, config: keys && profile ? { ...codexProfiles({ cwd: this.o.cwd, env: this.o.env }), default_permissions: profile, ...(asks ? { [ASKS_BY_NAME]: true } : {}), ...config } : config });
    // The profiles go with a default, the one the thread opens under: Codex takes profiles with none, then ends every turn of the
    // thread with "failed to load workspace requirements" after its retries, whichever profile the turn names.
    // A profile Codex refuses (a managed setting that allows only its own) opens the thread under the old sandbox instead.
    const refused = (e: Error) => Boolean(profile) && /permission|profile/i.test(e.message);
    let keys = Boolean(profile);
    // The tier goes with the thread as it starts or resumes: Codex kept the last one, or takes config.toml's, for whatever comes first (a /compact).
    const tier = this.o.fast ? { serviceTier: this.o.fast } : fastTiers.size ? { serviceTier: null } : {};
    const send = (method: string, params: Json) => this.server.request(method, { ...params, ...settings(keys) }).catch((e: Error) => {
      if (!keys || !refused(e)) throw e;
      keys = false;
      this.refusedKeys ??= "unsaid";
      return this.server.request(method, { ...params, ...settings(false) });
    });
    this.tools = undefined;
    let r: Json | null = null;
    if (this.thread) {
      // Only the thread's settings: its turns are already on the timeline.
      const threadId = this.thread;
      const resume = () => send("thread/resume", { threadId, excludeTurns: true, ...tier });
      r = await resume().catch((e: Error) => {
        // Not lost, in use: a new thread would go on without what the other client is writing.
        if (IN_USE.test(e.message)) throw new Error(IN_USE_TEXT);
        // An archived thread resumes once it's unarchived.
        return /\bsession \S+ is archived\b|\bcodex unarchive\b/i.test(e.message) ? this.server.request("thread/unarchive", { threadId }).then(resume).catch(() => null) : null;
      });
      // Answered now, whatever an earlier try said.
      this.lost = r ? undefined : threadId;
    }
    if (!r) r = await send("thread/start", { ephemeral: this.o.ephemeral || null, ...tier });
    // Taken only when Codex says the thread runs under it: a Codex that doesn't know profiles leaves the field out and ignores the ask.
    if (profile) this.profiled = keys && (r.activePermissionProfile as Json | null | undefined)?.id === profile;
    const resumed = Boolean(this.thread) && !this.lost;
    this.thread = String((r.thread as Json).id);
    this.unsaid = !resumed;
    // Codex keeps what a thread was told at its first message and passes over other instructions as it resumes (0.180.0, seen): a
    // sidekick, a secret's name or the app's language that came since goes into the thread as Liner Code's own word.
    // One it wouldn't take is tried again as the thread next opens.
    if (resumed && this.o.retold && this.o.soul) {
      const text = `From Liner Code: what you were told at the start has changed. This replaces it.\n\n${words(keys)}`;
      await this.server.request("thread/inject_items", { threadId: this.thread, items: [{ type: "message", role: "developer", content: [{ type: "input_text", text }] }] }).then(() => void (this.o.retold = undefined), () => {});
    }
    if (!resumed || !this.o.retold) this.o.onTold?.();
    if (!this.unsaid) this.sink?.session(this.thread);
    this.loadedEffort = effort;
    // At one all the same: the one just asked for, or a Codex that didn't take the word above.
    this.tier = tierOn(r.serviceTier) ? "said" : undefined;
    this.own = { held, some: ownFiles("codex", this.o.cwd).length > 0 };
    this.opened = true;
  }

  /**
    The app server started and its handshake done ahead of your message (warm): `initialize` only. The thread (thread/start or
    thread/resume) waits for the turn, so no message leaves no empty thread in Codex's history. The turn's open() waits on the same
    start, or begins again if this one failed (CodexServer.ready).
  */
  async warm() {
    await this.server.ready();
  }

  async turn(text: string, sink: TurnSink, signal: AbortSignal, files: string[] = [], said: TurnText = {}) {
    this.sink = sink;
    this.signal = signal;
    this.streamed.clear();
    this.drafts.clear();
    this.cutOff.clear();
    this.compactFrom.clear();
    this.hookStop = null;
    this.failure = null;
    this.stopping = false;
    const stop = () => {
      this.stopping = true;
      // The turn ends once Codex answers the interrupt, which it does once the turn has stopped. One that never answers (its
      // process frozen or stuck) is given up by the runtime after its grace (Runtime.untilStopped): its app server is closed,
      // which fails the interrupt and ends the turn, and the next turn resumes the thread in a new one. Ending at once kept
      // the stuck process as the live session, and the next message went to it and hung.
      const end = this.done;
      const asked = Boolean(this.thread && this.turnId);
      if (this.thread && this.turnId) {
        this.staleAdd(this.turnId);
        void this.interrupt(this.thread, this.turnId).then(() => end?.(), () => end?.());
      }
      // Stop reaches everything this turn set going: the subagents' turns and the commands running, its own
      // and theirs, which turn/interrupt leaves.
      for (const [threadId, turnId] of this.others) void this.server.request("turn/interrupt", { threadId, turnId }).catch(() => {});
      for (const [item, c] of this.running) if (c.turnId === this.turnId || this.others.get(c.threadId) === c.turnId) void this.endCommand(item);
      if (!asked) this.done?.();
    };
    // Stop ends the turn while Codex is still starting or hasn't answered its start, which may never come (as acp.ts does).
    const aborted = new Promise<null>((r) => (signal.aborted ? r(null) : signal.addEventListener("abort", () => r(null), { once: true })));
    // Your own words, as the runtime says them (not what Liner Code wrote around them, a wake-up's or a /compact): only they
    // are kept when Codex never got them.
    const own = said.own !== undefined && said.own.trim() !== "/compact" && text.trim() !== "/compact" ? said.own : undefined;
    let sent: Sent | null = null;
    try {
      // The last turn was stopped before it was known whether Codex recorded its message: the end of that turn says, which
      // may come just after its Stop. One still unknown is taken as got, as a slow start (its MCP servers starting) may yet take it.
      if (this.sent) await within(this.sent.known, 1500, aborted);
      if (this.sent) this.settle(this.sent, false);
      this.unsent = besides(this.unsent, own);
      if (!signal.aborted) await Promise.race([askToTrust("codex", this.o, sink, signal), aborted]);
      if (!signal.aborted) await Promise.race([this.ownMoved(), aborted]);
      if (!signal.aborted) await Promise.race([this.slowed(text.trim() === "/compact"), aborted]);
      // One opening at a time: a turn sent after a Stop mid-open stands on it rather than starting a second thread.
      if (!signal.aborted) await Promise.race([(this.opening ??= this.open().finally(() => (this.opening = null))), aborted]);
      // Stopped while Codex was starting: nothing was asked of it yet, so your message goes with the next one.
      if (signal.aborted) {
        if (own !== undefined) this.unsent = moreUnsent(this.unsent, own);
        return;
      }
      if (!this.thread) throw new Error("Codex didn't start a thread.");
      if (!this.unsaid) sink.session(this.thread);
      // A thread Codex can't resume isn't swapped for a new one in silence: the runtime sends the new one the
      // conversation so far. Said here rather than as it opens, so a Stop while it started doesn't lose it.
      if (this.lost) {
        const lost = this.lost;
        this.lost = undefined;
        // The conversation so far has the message Codex never got, so it isn't carried as well.
        this.unsent = undefined;
        throw new ResumeFailed(`Codex couldn't resume its thread ${lost}.`);
      }
      await this.toolsReady(sink, aborted);
      if (signal.aborted) {
        if (own !== undefined) this.unsent = moreUnsent(this.unsent, own);
        return;
      }
      if (this.unsaid) sink.session(this.thread);
      this.unsaid = false;
      // Below Full, the level's profile, which closes the places that hold keys; Full, or a Codex that didn't take the profiles, the old sandbox.
      const profile = this.profiled ? codexProfile(this.o.access) : null;
      const p = policyOf(this.o.access, this.o.guard, Boolean(profile));
      // A Codex too old to know profiles says nothing of them, and is said in the docs; one whose settings refused them is said here.
      if (!profile && this.refusedKeys === "unsaid" && this.o.access !== "full") {
        this.refusedKeys = "said";
        sink.notice("Your Codex settings don't allow Liner Code's sandbox that closes the places holding keys, so a command Codex runs by itself can read your keys and sign-ins without asking.");
      }
      const effort = codexEffort(this.o.effort);
      const finished = new Promise<void>((resolve, reject) => {
        this.done = (e) => (e ? reject(e) : resolve());
      });
      // Ended as failed before it's waited on (while its start is still unanswered): not an unhandled rejection meanwhile.
      finished.catch(() => {});
      this.starting = true;
      try {
        // `/compact` is the Codex CLI's own command, not words for the model: app-server compacts on request.
        if (text.trim() === "/compact") {
          this.compacting = true;
          if (!(await Promise.race([this.server.request("thread/compact/start", { threadId: this.thread }), aborted]))) return;
        } else {
          const model = codexModel(this.o.model);
          const tier = this.tierOf();
          this.early = new Map();
          // A message of yours Codex never got goes in front of this one, and is kept again if this one doesn't reach it either.
          const carried = own !== undefined ? this.unsent : undefined;
          if (own !== undefined) {
            this.unsent = undefined;
            let know = () => {};
            const known = new Promise<void>((r) => (know = r));
            sent = this.sent = { text: moreUnsent(carried, own), turnId: null, known, know };
          }
          const start = this.server.request("turn/start", {
            threadId: this.thread,
            input: input(withUnsent(carried, text), files),
            // The catalog can default summaries to none, so a model that reasons is asked for them on every turn; but turn/start
            // overrides your config, so it's yours or auto: some providers (Amazon Bedrock) refuse detailed.
            ...(!model || !reasoning.size || reasoning.has(model) ? { summary: String(this.o.config?.model_reasoning_summary ?? codexConfigKey(this.o.env, "model_reasoning_summary") ?? "auto") } : {}),
            cwd: this.o.cwd,
            approvalPolicy: p.approval,
            approvalsReviewer: "user",
            ...(profile ? { permissions: profile } : { sandboxPolicy: sandboxPolicy(p.sandbox, this.o.cwd) }),
            model,
            effort,
            ...tier,
          });
          // Codex keeps the tier from here on, whatever becomes of the turn; one it never took is taken off again by the next turn.
          if (tier.serviceTier) this.tier = "asked";
          else if (tier.serviceTier === null) void start.then(() => void (this.tier = undefined), () => {});
          const r = await Promise.race([start, aborted]);
          // Stopped before Codex answered: a turn it starts after all is stopped as soon as it says which, and what it sends is dropped.
          if (!r) {
            this.stopping = true;
            const threadId = this.thread;
            const mine = sent;
            void start.then((x) => {
              const turnId = String((x.turn as Json | undefined)?.id ?? "");
              // Whether it recorded your message is for that turn's items and end to say (heard).
              if (mine && this.sent === mine) mine.turnId = turnId;
              this.staleAdd(turnId);
              return this.interrupt(threadId!, turnId);
            }, () => void (mine && this.settle(mine, true))).catch(() => {});
            return;
          }
          this.turnId = String((r.turn as Json | undefined)?.id ?? "");
          // Codex may fold this message into a turn of yours still running, answering with that turn's id: a stopped one's
          // events are this turn's now, not a stopped turn's to drop.
          this.stale.delete(this.turnId);
          if (sent && this.sent === sent) sent.turnId = this.turnId;
          const ended = this.early.get(this.turnId);
          this.early = null;
          if (ended) this.onNotify("turn/completed", ended);
        }
      } finally {
        this.starting = false;
        this.early = null;
      }
      signal.addEventListener("abort", stop, { once: true });
      // Stopped while the turn was starting: the signal won't say so again.
      if (signal.aborted) stop();
      await finished;
    } finally {
      signal.removeEventListener("abort", stop);
      // A turn that ended without a Stop had your message, or failed where you saw it: only a stopped one is left to its end to say.
      if (sent && !signal.aborted) this.settle(sent, false);
      // Agents still at work go on past this turn, which didn't wait for them: in the background, on their rows, until they end.
      for (const [kid, a] of this.agents)
        if (a.sink === sink && a.status === "running") {
          a.status = "done";
          a.agent.background = true;
          a.agent.state = "running";
          this.agentSays(kid);
        }
      // Stop is answered before the turn's own end comes, which is then no turn's (stale).
      this.cutCompact(sink);
      this.turnId = null;
      this.sink = null;
      this.signal = null;
      this.done = null;
      this.compacting = false;
      this.retry = null;
      // A command cut off mid-run never completes here: its pending output isn't left to mark the row running again.
      for (const out of this.outputs.values()) clearTimeout(out.timer);
      this.outputs.clear();
      this.passed.clear();
      this.refusals.clear();
      this.calls.clear();
    }
  }

  /**
    Codex takes a thread's MCP servers as it starts or resumes. Its config/mcpServer/reload rebuilds
    from config.toml, which Liner Code never writes, and keeps what a thread started with as it was;
    and a thread/resume with new settings is ignored while the thread is loaded. So a thread under
    way gets new connections by being reopened for its next turn, resuming where it was. One not
    started yet just takes them; one still opening has already sent the old ones, so it's reopened too.
  */
  async connect(connections: Connection[]) {
    if (this.opened || this.opening) return false;
    this.o.connections = connections;
    return true;
  }

  /**
    Why a step was refused. Codex's answer to an ask has no room for words: its model hears only "rejected by user". So they go into the
    turn once the no has gone (steer). What the person wrote with their no goes as a word from them, and one that couldn't is said rather
    than lost. A no that no person said (`level`: a permission rule, a routine's limits, Read only) goes as Liner Code's, once a turn for
    the same reason, so a step tried again and again doesn't fill the turn; one whose turn has ended has nobody to tell, and says nothing.
  */
  private insteadOf(a: { allow: boolean; reason?: string; level?: boolean }, sink: TurnSink, p: Json) {
    const words = a.allow ? "" : (a.reason?.trim() ?? "");
    if (!words || (a.level && this.refusals.has(words))) return;
    if (a.level) this.refusals.add(words);
    // An agent's step: its newer models take no word from outside (0.180.0), so the one that sent it hears whose it was.
    const kid = typeof p.threadId === "string" && this.thread && p.threadId !== this.thread ? p.threadId : undefined;
    const step = kid ? `a step of your agent ${this.paths.get(kid) ?? this.agents.get(kid)?.agent.name ?? kid}` : "that step";
    const text = a.level ? `Liner Code refused ${step}, not the user, whatever Codex says of it: ${words}${/[.!?]$/.test(words) ? "" : "."} Any other step refused for this reason this turn is refused by Liner Code too.` : `The user said no to ${step}, and asks instead: ${words}`;
    setTimeout(async () => {
      // Into this turn only: one that began since has nothing to do with it.
      if (this.sink === sink && !(a.level && this.stopping) && (await this.steer(text))) return;
      if (a.level) this.refusals.delete(words);
      else sink.notice(`Codex ended its turn before it heard what you asked instead: “${short(words, 200)}”. Send it again.`);
    }, 0);
  }

  /** True once Codex took it; false when it couldn't (the turn ended first, say), and the runtime sends it next. */
  steer(text: string, files: string[] = []) {
    if (!this.thread || !this.turnId) return false;
    return this.server.request("turn/steer", { threadId: this.thread, input: input(text, files), expectedTurnId: this.turnId }).then(
      () => true,
      () => false,
    );
  }

  /**
    Stops one agent, the rest going on (the whole lineage is interrupted only on Stop). Codex's
    wait_agent returns only for an agent that finished or was shut down: an interrupt alone left the
    parent waiting out its timeout (a minute) and never told. Archiving the agent's thread shuts it
    down as close_agent does: the parent's wait returns at once, saying "shutdown", and Codex tells it
    so (codex-cli 0.167.0). A Codex that can't archive one gets the interrupt.
    On its newer models the parent waits on all the same (0.180.0), and a word to it ends the wait.
  */
  stopAgent(taskId: string) {
    const turnId = this.others.get(taskId);
    const a = this.agents.get(taskId);
    if (!turnId && (a?.agent.state ?? a?.status) !== "running") return false;
    const interrupt = () => (turnId ? this.server.request("turn/interrupt", { threadId: taskId, turnId }) : undefined);
    this.halted.add(taskId);
    const told = () => (this.paths.has(taskId) ? this.steer(`From Liner Code: the user stopped your agent ${this.paths.get(taskId)}. Don't wait for it.`) : undefined);
    void this.server.request("thread/archive", { threadId: taskId }).catch(interrupt).catch(() => {}).then(told);
    return true;
  }

  /** A word for one agent, steering its own thread's turn as a steer does yours. */
  steerAgent(taskId: string, text: string) {
    const turnId = this.others.get(taskId);
    if (!turnId) return false;
    return this.server.request("turn/steer", { threadId: taskId, input: input(text), expectedTurnId: turnId }).then(
      () => true,
      () => false,
    );
  }

  /** The service tier the thread may be at now: one Codex said it opened at ("said"), or one a turn of ours asked for ("asked"), which Codex keeps for all that comes after it. */
  private tier: "said" | "asked" | undefined;
  /**
    A turn's service tier: the model's fast one while you have Fast on; else, on a thread that may be at one, null, which Codex takes
    as standard speed for this turn and all after it, a compaction it begins by itself too. Otherwise nothing is said: a Codex that
    lists no tiers has no switch, so what config.toml sets for it stands.
  */
  private tierOf(): { serviceTier?: string | null } {
    if (this.o.fast) return { serviceTier: this.o.fast };
    return this.tier === "asked" || (this.tier && fastTiers.size) ? { serviceTier: null } : {};
  }

  /** Fast was switched off: Codex is told at once, so what it begins by itself before your next message (work it left running has ended) isn't at it either. */
  async fastOff() {
    this.o.fast = undefined;
    await this.slowed();
  }

  /**
    Takes the tier off a thread that is loaded and may be at one, with no turn: only turn/start does it otherwise, and a /compact sent
    after the switch went off ran at it, billed (0.180.0, seen). A resume is no way to, as Codex ignores its settings while the thread
    is loaded. A Codex that won't take the word is started again for a compaction (`must`), which resumes at standard speed; where that would end
    what runs in the background, nothing is compacted, and it says so. A turn says it with its own start all the same (tierOf).
  */
  private async slowed(must = false) {
    if (this.opening) await this.opening.catch(() => {});
    if (this.o.fast || !this.opened || !this.thread || !("serviceTier" in this.tierOf())) return;
    const took = await this.server.request("thread/settings/update", { threadId: this.thread, serviceTier: null }, 5_000).then(() => true, () => false);
    // Turned on again meanwhile: the next turn asks for it.
    if (took) return void (this.tier = undefined);
    if (!must) return;
    if (this.busy() || (await this.lingers())) throw new Error("Codex still has Fast on in this conversation and couldn't turn it off, and starting it again would end what runs in the background. Nothing was compacted. Try again once that has ended.");
    await this.close();
  }

  async update(o: Pick<OpenOptions, "model" | "effort" | "access" | "fast" | "compactAt" | "holds">) {
    // Codex doesn't start a server that failed again while its thread is loaded: opened again, Liner Code's own tools get another try.
    // Not while an agent, a command or something it left in the background would end with its process: asked at every message (owes).
    if (this.o.mcp && this.tools === "failed" && !this.turnId && !this.busy() && !(await this.lingers?.())) return false;
    // Model, effort and access go with each turn, so they change in place; but Codex ignores a turn's effort above the one its
    // loaded thread was opened with, and a thread/resume with new settings while it's loaded. A higher effort is reopened instead:
    // a new app server resumes the thread with it (open). A lower one is taken from the turn.
    // Not while an agent or a command of its still works: closing the app server would end it. The turn carries the effort as
    // before, and the raise is owed (owes), so the next update reopens once nothing runs; loadedEffort still holds the old level.
    // Nor while something it left in the background runs (lingers), as Claude Code keeps its effort while a task of its runs.
    // Where it compacts is the thread's too, so another place reopens it the same way.
    const raised = this.opened && (this.raises(codexEffort(o.effort)) || ("compactAt" in o && o.compactAt !== this.loadedCompact));
    Object.assign(this.o, o);
    this.owed = raised && (this.busy() || (await this.lingers()));
    return !raised || this.owed;
  }

  /** A compaction Codex began and never finished ends with the turn, stopped or failed: it says no more of it than how the turn went. Its line is that turn's, never the next one's. */
  private cutCompact(sink: TurnSink, failed?: string) {
    const why = failed ?? (this.stopping ? "it was stopped" : undefined);
    for (const id of this.compactFrom.keys()) sink.notice(`Compacting didn't work${why ? `: ${why}` : "."}`, this.compacting ? "codex-compact" : `codex-compact-${id}`, { compact: { state: "failed", by: this.compacting ? "person" : "auto", ...(why ? { why } : {}) } });
    this.compactFrom.clear();
  }

  /** Another place to compact that waits, as opening the thread again for it would end what runs in the background (update). */
  compactWaits() {
    return this.opened && this.loadedCompact !== this.o.compactAt;
  }

  /** The size of its context as Codex says it, and where it compacts by itself: as it was told, else at nine tenths of its model's window, of which it says 95 %. */
  private sized(window: number | undefined): Pick<Usage, "contextWindow" | "compactAt" | "modelWindow"> {
    if (!window) return { contextWindow: undefined };
    const at = this.loadedCompact;
    const { holds } = this.o;
    if (at) {
      const most = holds?.most ?? Math.max(at, window);
      return { contextWindow: Math.min(at, most), compactAt: compactsFrom("codex", at, most), ...(most > at ? { modelWindow: most } : {}) };
    }
    const own = this.ownLimit;
    const works = Math.round(window / 0.95);
    const auto = compactsAuto("codex", { works, most: works })!;
    return { contextWindow: window, compactAt: own ? Math.min(own, auto) : auto, ...(holds && holds.most > works ? { modelWindow: holds.most } : {}) };
  }

  /**
    Whether something an earlier turn left running would end with the app server: a command on Codex's own list of what runs in
    the background (a dev server it started), or one that left its tree (exec.ts Mark: `nohup … &`, setsid), which its close now
    ends. A list that doesn't come, or a Codex without one, says nothing here: an effort you raised isn't held for good on it.
  */
  private async lingers() {
    if (!this.thread || !this.server.child) return false;
    for (const threadId of [this.thread, ...this.kids.keys()]) {
      const page = (await this.server.request("thread/backgroundTerminals/list", { threadId }, Math.min(this.listWait, 3000)).catch(() => null)) as { data?: unknown[] } | null;
      if (Array.isArray(page?.data) && page.data.length) return true;
    }
    return (await this.server.detached()).length > 0;
  }

  /** What runs of it in the background, for a session that is to go on on another computer (ProviderSession.leftRunning): an agent, a command, a wake to come, and what lingers. */
  async leftRunning() {
    return this.busy() || (await this.lingers()) ? ["something in the background"] : [];
  }

  /**
    The project's own files are to be held now and the open thread runs them (it was opened at Full, or they changed since the person
    trusted them), or the other way round: Codex reads them as a thread loads, so its process ends and the thread resumes in a new
    one. To run them can wait until nothing of the session's works; to hold them can't.
  */
  private async ownMoved() {
    if (this.opening) await this.opening.catch(() => {});
    if (!this.opened) return;
    const held = heldFor(this.o.cwd, this.o.access);
    if (held === this.own.held) return;
    const some = ownFiles("codex", this.o.cwd).length > 0;
    if (held ? !this.own.some && !some : !some || this.busy() || (await this.lingers())) return;
    await this.close();
  }

  /** A higher effort update() took and couldn't reopen for yet, or Liner Code's own tools that didn't start in it: the runtime asks again next turn. */
  private owed = false;
  owes() {
    return this.owed || Boolean(this.o.mcp && this.tools === "failed");
  }

  /** Whether something of this session's works between turns that closing its app server would end: an agent, a command, a wake. */
  private busy() {
    return Boolean(this.running.size || this.others.size || this.waking?.pending || [...this.agents.values()].some((a) => (a.agent.state ?? a.status) === "running"));
  }

  /** Whether an effort is above the one the thread was opened with: with none, above the one config.toml or an endpoint sets, if it says. */
  private raises(effort: string | null) {
    const at = EFFORTS.indexOf(effort ?? "");
    if (at < 0) return false;
    const base = this.loadedEffort ?? String(this.o.config?.model_reasoning_effort ?? codexConfigKey(this.o.env, "model_reasoning_effort") ?? "");
    return at > EFFORTS.indexOf(base);
  }

  /**
    Mid-turn: the sandbox and approval policy went with the turn as it started (turn/start), so a turn under way can't be held
    to a lower level, and is stopped; a higher one is taken, Liner Code's own answers going by it from now on.
  */
  async setAccess(access: Access) {
    const lower = rank(access) < rank(this.o.access);
    this.o.access = access;
    // What the project's own files started (its servers) ends now, not at the next turn: they run outside the sandbox.
    if (lower && this.opened && !this.own.held && this.own.some && heldFor(this.o.cwd, access)) return "Codex started this project's own files at the level before";
    // With no turn and nothing at work it has nothing to hold: the next turn starts in the new level's sandbox.
    return lower && (this.turnId || this.starting || this.busy()) ? "Codex runs this turn in the sandbox it started with" : true;
  }

  /**
    Nothing would end or be lost with its app server now (ProviderSession.settled): no turn under way, opening or offered, no
    command or agent of its or its agents' still running, none of your words that a Stop kept from it (unsent), a thread it resumes, and Codex's own list of what runs in the background
    (a dev server an earlier turn left) empty for that thread and its agents'. The list is asked
    as well as the tracked commands and agents, since a command can outlive what was tracked.
    A list that doesn't come, or doesn't say, is "can't tell".
  */
  /** How long settled() waits for Codex's list of what runs in the background, here so a test can shorten it. */
  listWait = 10_000;
  async settled() {
    if (!this.thread || this.lost || this.unsent !== undefined || this.sink || this.opening || this.starting || this.waking?.pending) return false;
    if (this.running.size || this.others.size || [...this.agents.values()].some((a) => (a.agent.state ?? a.status) === "running")) return false;
    // No process: nothing of it runs, and its thread resumes in the next one.
    if (!this.server.child) return true;
    for (const threadId of [this.thread, ...this.kids.keys()]) {
      const page = (await this.server.request("thread/backgroundTerminals/list", { threadId }, this.listWait).catch(() => null)) as { data?: unknown[] } | null;
      if (!Array.isArray(page?.data) || page.data.length) return false;
    }
    // Nor one that left its tree (`nohup … &`, setsid), which its close would end: kept, as Claude Code's are, and an
    // agent's whose marked work is still running (acp.ts settled).
    if ((await this.server.detached()).length) return false;
    return !this.sink && !this.running.size && !this.others.size;
  }

  close() {
    // What a subagent left for a wake goes with it: run later, it would open a server nothing closes.
    if (this.waking) this.waking.pending = false;
    // Its agents go with its process.
    this.endAgents("stopped");
    const gone = this.server.close();
    this.opened = false;
    // Its process is gone without a word: a turn under way ends here.
    this.done?.();
    return gone;
  }

  /**
    Interrupts a turn, once Codex has started it. Codex answers turn/start before the turn starts (turn/started), and an
    interrupt between the two is refused ("no active turn to interrupt") while the turn then runs to its end, and the next
    message is folded into it (codex-cli 0.172.0, seen with a Stop a few ms after sending). So a refused one is asked again
    as the turn starts, for up to ten seconds.
  */
  private interrupt(threadId: string, turnId: string): Promise<unknown> {
    const ask = () => this.server.request("turn/interrupt", { threadId, turnId });
    return ask().catch((e: Error) => {
      if (!/no active turn/i.test(e.message)) throw e;
      if (this.begun.has(turnId)) return ask();
      return new Promise((ok, no) => {
        const timer = setTimeout(() => (this.queued.delete(turnId), no(e)), 10_000);
        timer.unref?.();
        this.queued.set(turnId, () => {
          clearTimeout(timer);
          this.queued.delete(turnId);
          ask().then(ok, no);
        });
      });
    });
  }

  /** Stops a command Codex runs, as turn/interrupt doesn't (an older Codex doesn't know this, and the interrupt is all it gets). */
  private async endCommand(item: string) {
    const c = this.running.get(item);
    if (!c) return;
    this.running.delete(item);
    this.server.watching(this.running.size > 0);
    const processId = c.processId ?? (await this.processOf(c.threadId, item).catch(() => null));
    if (processId) await this.server.request("thread/backgroundTerminals/terminate", { threadId: c.threadId, processId }).catch(() => {});
  }

  /**
    The process of a command that went through a card: its item/started has none, as it hasn't
    started, and nothing says it later, so it goes by that id alone.
    Codex's list of what's running goes by item, so a dev server an
    earlier turn left running stays. A command approved a moment before Stop can take a moment to
    be on the list.
  */
  private async processOf(threadId: string, item: string) {
    for (const wait of LISTED_AFTER_MS) {
      await new Promise((r) => setTimeout(r, wait));
      let cursor: string | null | undefined;
      do {
        const page = (await this.server.request("thread/backgroundTerminals/list", { threadId, ...(cursor ? { cursor } : {}) })) as { data?: { itemId?: string; processId?: string }[]; nextCursor?: string | null };
        const found = page.data?.find((t) => t.itemId === item);
        if (found?.processId) return found.processId;
        cursor = page.nextCursor;
      } while (cursor);
    }
    return null;
  }

  /** What's at work on this connection, which goes on whether or not a turn of yours runs (and whichever thread it's on). */
  private track(method: string, p: Json) {
    const threadId = typeof p.threadId === "string" ? p.threadId : undefined;
    if (method === "mcpServer/startupStatus/updated" && p.name === "liner" && (!threadId || !this.thread || threadId === this.thread)) {
      this.tools = String(p.status);
      this.toolsSaid();
    }
    const item = p.item as Json | undefined;
    const own = !threadId || threadId === this.thread;
    // An agent's thread starting: what it's called (its role, or the nickname Codex gave it). Codex 0.167.0 sends
    // none for an agent's thread: its row is named from thread/read instead (see collab).
    if (method === "thread/started") {
      const t = p.thread as Json | undefined;
      if (t?.parentThreadId && typeof t.id === "string") {
        if (this.agents.has(t.id)) this.named(t.id, t.agentRole, t.agentNickname);
        else this.agentNames.set(t.id, agentNameOf(t.agentRole, t.agentNickname));
      }
    }
    if (method === "turn/started") {
      const turnId = String((p.turn as Json | undefined)?.id ?? "");
      this.begun.add(turnId);
      if (this.begun.size > 50) this.begun.delete(this.begun.values().next().value!);
      this.queued.get(turnId)?.();
      if (own) {
        // The /compact under way: Stop can reach it now, and its end says it's over.
        if (this.compacting) this.turnId ||= turnId;
      } else if (threadId) {
        this.others.set(threadId, turnId);
        if (this.stopping) void this.server.request("turn/interrupt", { threadId, turnId }).catch(() => {});
      }
    } else if (method === "item/started" && item?.type === "commandExecution") {
      this.running.set(String(item.id), { threadId: threadId ?? this.thread ?? "", turnId: String(p.turnId ?? ""), processId: typeof item.processId === "string" ? item.processId : null });
      // What a command sends off (setsid) is told as its own only by having been seen below the app server (CodexServer.seen).
      this.server.watching(true);
      if (this.stopping) void this.endCommand(String(item.id));
    } else if (method === "item/completed" && item?.type === "commandExecution") {
      this.running.delete(String(item.id));
      this.server.watching(this.running.size > 0);
    }
    if (item?.type === "mcpToolCall") {
      if (method === "item/started") this.calls.set(String(item.id), { name: `${item.server}.${item.tool}`, args: JSON.stringify(item.arguments ?? {}) });
      else if (method === "item/completed") this.calls.delete(String(item.id));
    }
    // An approval for a subagent's edit comes through this session, so its files are needed here too.
    // Kept only until the item ends: its approval comes before that, never after.
    if (method === "item/started" && item?.type === "fileChange") this.changes.set(String(item.id), this.pathsOf(item));
    else if (method === "item/completed" && item?.type === "fileChange") this.changes.delete(String(item.id));
    if (method === "item/completed" && item?.type === "collabAgentToolCall" && item.tool === "spawnAgent" && own)
      for (const kid of (item.receiverThreadIds as string[] | undefined) ?? []) if (!this.kids.has(kid)) this.kids.set(kid, { prompt: short(item.prompt, 200), said: "" });
    // One of the newer models' agents, whose task Codex says only by its name (activity).
    if (method === "item/completed" && item?.type === "subAgentActivity" && item.kind === "started" && own && !this.kids.has(String(item.agentThreadId))) this.kids.set(String(item.agentThreadId), { prompt: String(item.agentPath ?? "").split("/").at(-1)!.replace(/[-_]+/g, " "), said: "" });
    if (!threadId || own) return;
    const kid = this.kids.get(threadId);
    if (method === "item/completed" && kid && item?.type === "agentMessage" && item.text) kid.said = String(item.text);
    if (method === "turn/completed") {
      const turn = p.turn as { id?: string; status?: string } | undefined;
      if (this.others.get(threadId) === turn?.id) this.others.delete(threadId);
      if (kid && (turn?.status === "completed" || turn?.status === "failed")) this.kidEnded(kid, turn.status);
      // Its words have been told, or it was stopped: nothing more is kept of it. Interrupted by the model that sent it
      // (send_input with interrupt), it goes on in a turn that follows, whose end may still wake the parent.
      if (kid && (turn?.status !== "interrupted" || this.cut(threadId))) this.kids.delete(threadId);
    }
  }

  /**
    Codex tells a running parent what its subagent found by itself, and never wakes one that has
    finished, so the result would go unread: the parent gets it as a turn of its own
    (only direct children wake an idle root turn). Not after Stop.
  */
  private kidEnded(kid: { prompt: string; said: string; unasked?: string[] }, status: string) {
    const offer = this.o.wake;
    if (!offer || this.sink || this.stopping) return;
    const unasked = kid.unasked?.length ? `\n\nIt also wanted to do this, and the user was never asked, as your turn had ended (it was told they refused, which they didn't):\n${kid.unasked.map((x) => `- ${x}`).join("\n")}\nIf it's still needed, do it yourself now, which asks them.` : "";
    const detail = `Subagent ${status}: ${kid.prompt || "a subagent"}${kid.said ? `\n\nResult:\n${kid.said}` : ""}${unasked}`;
    if (this.waking?.pending) return void this.waking.details.push(detail);
    const w = { pending: true, details: [detail] };
    this.waking = w;
    const wake: WakeTurn = {
      why: "a subagent finished",
      pending: () => w.pending,
      run: (sink, signal) => {
        if (!w.pending) return Promise.resolve();
        w.pending = false;
        return this.turn(w.details.join("\n\n"), sink, signal);
      },
      cancel: () => void (w.pending = false),
    };
    offer(wake);
  }

  /**
    Whether Codex recorded the message the last turn sent: its userMessage item says it did, and its turn ending interrupted
    without one says it never will. Heard before a stopped turn's events are
    dropped (stale), since a Stop is when it matters.
  */
  private heard(method: string, p: Json) {
    const sent = this.sent;
    if (!sent || (typeof p.threadId === "string" && this.thread && p.threadId !== this.thread)) return;
    const item = p.item as Json | undefined;
    if ((method === "item/started" || method === "item/completed") && item?.type === "userMessage") {
      const turnId = typeof p.turnId === "string" ? p.turnId : null;
      // Before Codex said which turn took it, a stopped turn's late item isn't this message's.
      if (sent.turnId === null ? !turnId || !this.stale.has(turnId) : !turnId || turnId === sent.turnId) this.settle(sent, false);
    } else if (method === "turn/completed") {
      const turn = p.turn as { id?: string; status?: string; items?: Json[] } | undefined;
      const id = turn?.id ?? null;
      if (sent.turnId === null ? !id || this.stale.has(id) : id !== sent.turnId) return;
      this.settle(sent, turn?.status === "interrupted" && !(turn.items ?? []).some((i) => i?.type === "userMessage"));
    }
  }

  /** It's known whether Codex got a message: one it never got goes in front of your next message. */
  private settle(sent: Sent, dropped: boolean) {
    if (this.sent !== sent) return;
    this.sent = null;
    if (dropped) this.unsent = moreUnsent(this.unsent, sent.text);
    sent.know();
  }

  private onNotify(method: string, p: Json) {
    this.heard(method, p);
    this.track(method, p);
    // A turn you stopped: its late items and deltas aren't the next turn's, and its end is forgotten even between turns.
    // Its tokens still count.
    if (method === "turn/completed" && this.stale.delete(String((p.turn as Json | undefined)?.id))) return;
    if (typeof p.turnId === "string" && this.stale.has(p.turnId) && method !== "thread/tokenUsage/updated") return;
    // Another thread on this connection (a subagent Codex started) is at work: it counts its tokens,
    // but its words, steps and turn ends aren't this turn's.
    const other = typeof p.threadId === "string" && Boolean(this.thread) && p.threadId !== this.thread;
    // What an agent does in its own thread goes on its row, whether or not a turn of yours runs.
    if (other) this.agentWork(method, p);
    const sink = this.sink;
    if (!sink) return;
    const item = p.item as Json | undefined;
    // Only this turn's agents keep its watchdog quiet: one left from an earlier turn isn't this turn at work.
    if (other && method !== "thread/tokenUsage/updated") return void ((this.agents.get(String(p.threadId))?.sink ?? sink) === sink && sink.heard?.());
    // Codex is back after retrying: its line stops saying it's trying, on its next activity.
    if (this.retry && (method === "item/started" || method === "item/agentMessage/delta" || method === "item/reasoning/summaryTextDelta" || method === "item/reasoning/textDelta" || method === "turn/completed")) {
      const failed = method === "turn/completed" && (p.turn as Json | undefined)?.status !== "completed";
      if (!failed) sink.notice("Codex hit a problem and got past it.", this.retry);
      this.retry = null;
    }
    switch (method) {
      case "item/agentMessage/delta":
        this.streamed.add(String(p.itemId));
        this.drafts.add(String(p.itemId));
        sink.text(String(p.delta ?? ""), String(p.itemId));
        return;
      case "item/commandExecution/outputDelta": {
        const out = this.outputs.get(String(p.itemId));
        if (!out) return;
        // Cut back only at twice what the row shows, not copied again on every small delta (as acp.ts's terminal does).
        out.text += String(p.delta ?? "");
        if (out.text.length > 40000) out.text = this.shown(out.text).slice(-20000);
        out.timer ??= setTimeout(() => {
          out.timer = undefined;
          if (this.outputs.get(String(p.itemId)) === out && this.sink === sink) sink.tool({ key: String(p.itemId), tool: "shell", toolKind: "exec", title: out.title, input: out.input, output: this.shown(out.text).slice(-20000), status: "running" });
        }, 250);
        return;
      }
      case "item/reasoning/summaryTextDelta":
      case "item/reasoning/textDelta":
        this.streamed.add(String(p.itemId));
        sink.reasoning(String(p.delta ?? ""), String(p.itemId));
        return;
      case "item/started":
      case "item/completed":
        if (item) this.onItem(item, method === "item/completed");
        return;
      case "turn/plan/updated": {
        const steps = (p.plan as { step: string; status: string }[] | undefined) ?? [];
        sink.plan(steps.map((s): PlanEntry => ({ title: s.step, status: s.status === "completed" ? "completed" : s.status === "inProgress" ? "in_progress" : "pending" })));
        return;
      }
      case "account/rateLimits/updated": {
        // The live session's own word on the plan's windows, so none is started after the turn to read them (codex.limits); sparse:
        // only the main allowance (another model's may come with no name to tell it by), and a window whose span it gives, since
        // the read labels by span.
        const sn = (p.rateLimits ?? {}) as CodexLimits;
        if (sn.limitId && sn.limitId !== "codex") return;
        const spanned = (w: CodexLimits["primary"]) => (w && typeof w.windowDurationMins === "number" && typeof w.usedPercent === "number" ? w : null);
        for (const w of codexWindows({ ...sn, primary: spanned(sn.primary), secondary: spanned(sn.secondary) })) {
          this.windows = [...this.windows.filter((x) => x.label !== w.label), w];
          sink.window?.(w);
        }
        return;
      }
      case "thread/tokenUsage/updated": {
        const u = p.tokenUsage as { total?: Json; last?: Json; modelContextWindow?: number | null } | undefined;
        const t = (u?.total ?? {}) as { inputTokens?: number; cachedInputTokens?: number; outputTokens?: number };
        // The last request's whole count is how full the context is.
        const last = (u?.last ?? {}) as { inputTokens?: number; cachedInputTokens?: number; outputTokens?: number; totalTokens?: number };
        // The totals are the thread's, from before this process too when it resumed one: a step is what they grew
        // by since the last report. With none to count from yet, or totals that went back, it's the newest
        // response's own use.
        const now = { input: t.inputTokens ?? 0, cached: t.cachedInputTokens ?? 0, output: t.outputTokens ?? 0 };
        const key = String(p.threadId ?? this.thread ?? "");
        const base = this.counted.get(key);
        this.counted.set(key, now);
        const step =
          base && now.input >= base.input && now.cached >= base.cached && now.output >= base.output
            ? { input: now.input - base.input, cached: now.cached - base.cached, output: now.output - base.output }
            : { input: last.inputTokens ?? 0, cached: last.cachedInputTokens ?? 0, output: last.outputTokens ?? 0 };
        // A subagent's context is its own, not how full this conversation is.
        const holds = last.totalTokens ?? last.inputTokens;
        const context = other ? {} : { contextTokens: holds, ...(last.inputTokens !== undefined ? { contextSent: last.inputTokens } : {}), ...this.sized(u?.modelContextWindow ?? undefined) };
        if (!other) this.held = holds ?? this.held;
        sink.usage({ inputTokens: step.input - step.cached, cacheReadTokens: step.cached, outputTokens: step.output, ...context });
        return;
      }
      case "error": {
        const e = (p.error ?? {}) as { message?: string; codexErrorInfo?: unknown };
        if (p.willRetry) {
          // The answers streaming now were cut off with the stream: Codex writes the answer again as a new item.
          for (const id of this.drafts) this.cutOff.add(id);
          this.drafts.clear();
          // One line for a run of retries, counting up (as claude.ts does).
          this.retry ??= `retry-${this.turnId ?? ""}`;
          return sink.notice(`${e.message ?? "Codex hit a problem"}; it's trying again.`, this.retry);
        }
        // turn/completed brings the same error again: it's said there, once.
        this.failure = e;
        // A /compact with no turn of its own: nothing more will come.
        if (this.compacting && !this.turnId) {
          this.failure = null;
          sink.error(e.message ?? "Codex couldn't compact the conversation.");
          this.done?.();
        }
        return;
      }
      // A hook of your Codex config ran (codex-cli 0.17x): what it warns of is a line on the timeline, and why it stopped the run
      // is the turn's error, as it ends. Codex shows neither by itself to a client.
      case "hook/completed": {
        const run = (p.run ?? {}) as { entries?: unknown; eventName?: unknown; source?: unknown; status?: unknown };
        if (typeof p.turnId !== "string" || (this.turnId && p.turnId !== this.turnId)) return;
        const hook = `Codex's ${typeof run.eventName === "string" && run.eventName ? `${run.eventName} hook` : "hook"}${typeof run.source === "string" && run.source && run.source !== "unknown" ? ` (${run.source})` : ""}`;
        const warning = hookSaid(run.entries, "warning");
        if (warning) sink.notice(`${hook} warns: ${warning}`);
        const stop = run.status === "stopped" ? hookSaid(run.entries, "stop") : "";
        if (stop) this.hookStop = `${hook} stopped the run: ${stop}`;
        return;
      }
      case "turn/completed": {
        const turn = p.turn as { id?: string; status?: string; error?: { message?: string; codexErrorInfo?: unknown } | null } | undefined;
        // A turn you stopped ending late, or one that isn't this one: the turn running now goes on.
        if (turn?.id && (this.stale.delete(turn.id) || (this.turnId && turn.id !== this.turnId))) return;
        // Which turn this is shows once Codex answers the start: kept until then.
        if (turn?.id && this.early) return void this.early.set(turn.id, p);
        const failed = turn?.status === "interrupted" ? null : ((turn?.status === "failed" ? turn.error : null) ?? this.failure);
        this.failure = null;
        this.cutCompact(sink, failed?.message ? short(failed.message, 160) : undefined);
        // A hook stopped the run, not you (your Stop ends the turn as stopped): its reason is why the turn ended, said with
        // Codex's own error when there's one.
        const hookStop = this.stopping ? null : this.hookStop;
        this.hookStop = null;
        if (hookStop && !(failed && isLimit(failed, this.windows))) {
          sink.error(failed?.message ? `${hookStop}\n\n${failed.message}` : hookStop);
          this.done?.();
          return;
        }
        if (failed) {
          if (isLimit(failed, this.windows)) {
            // It reopens once every full window has.
            const full = this.windows.filter((w) => w.usedPercent >= 100);
            const until = full.length && full.every((w) => w.resetsAt) ? Math.max(...full.map((w) => w.resetsAt!)) : undefined;
            sink.limited(failed.message ?? "Codex hit its usage limit.", until);
          }
          else {
            const [why, status] = [codexWhy(failed), codexStatus(failed)];
            sink.error(failed.message ?? "Codex stopped with an error.", why || status ? { ...(why ? { why } : {}), ...(status ? { status } : {}) } : undefined);
          }
        } else if (turn?.status === "failed") sink.error("Codex stopped with an error.");
        this.done?.();
        return;
      }
      // A compaction asked for with /compact: done whether or not it ran as a turn of its own. One Codex
      // makes by itself mid-turn ends nothing, and its contextCompaction item says so (Synara:
      // codexAppServerManager.ts settles on it only when no turn is active).
      case "thread/compacted":
        if (!this.compacting || this.turnId) return;
        sink.notice("Codex compacted the conversation.", "codex-compact", { compact: { state: "done", by: "person" } });
        this.done?.();
        return;
    }
  }

  private onItem(it: Json, done: boolean) {
    const sink = this.sink!;
    const id = String(it.id);
    switch (it.type) {
      case "agentMessage":
        if (done && !this.streamed.has(id) && it.text) sink.text(String(it.text), id);
        if (done) {
          this.drafts.delete(id);
          // One that was cut off completed after all: it's no draft. A replacement that came whole takes back the ones cut off.
          if (this.cutOff.delete(id)) return;
          if (String(it.text ?? "").trim() && this.cutOff.size) {
            for (const key of this.cutOff) sink.withdraw?.(key);
            this.cutOff.clear();
          }
        }
        return;
      case "reasoning": {
        const summary = ((it.summary as string[] | undefined) ?? []).join("\n");
        if (done && !this.streamed.has(id) && summary) sink.reasoning(summary, id);
        return;
      }
      case "commandExecution": {
        const status = itemStatus(it, done);
        const failed = status === "failed";
        const input = unwrap(String(it.command ?? ""));
        const title = `Run ${short(input, 60)}`;
        // Its output streams in while it runs (outputDelta); the finished item brings all of it.
        if (done) clearTimeout(this.outputs.get(id)?.timer), this.outputs.delete(id);
        else if (!this.outputs.has(id)) this.outputs.set(id, { text: "", title, input });
        // All of a long command's output is kept to the row's own limit, its end, as while it ran (outputDelta).
        const whole = (it.aggregatedOutput as string | null) ?? undefined;
        const out = whole && this.shown(whole).slice(-20000);
        const yes = this.passed.has(id) ? { given: this.passed.get(id) } : undefined;
        if (done) this.passed.delete(id);
        sink.tool({ key: id, tool: "shell", toolKind: "exec", title, input, output: done && failed ? withExit(heldBack(out, { access: this.o.access, keys: Boolean(this.profiled), yes }), it.exitCode) : out, status, ...(done && whole && whole.length > 20000 ? { size: { out: Math.min(whole.length, MODEL_READS) } } : {}) });
        return;
      }
      case "fileChange": {
        const paths = this.pathsOf(it);
        // The patch itself isn't in the row, and the model wrote it.
        const patch = ((it.changes as { diff?: unknown }[] | undefined) ?? []).reduce((n, c) => n + (typeof c.diff === "string" ? c.diff.length : 0), 0);
        sink.tool({ key: id, tool: "apply_patch", toolKind: "edit", title: editTitle(paths), path: paths[0], status: itemStatus(it, done), ...(patch ? { size: { in: patch } } : {}) });
        return;
      }
      case "mcpToolCall": {
        const result = it.result as { content?: { type?: string; text?: string }[] } | null | undefined;
        const said = (result?.content ?? []).map((c) => (c.type === "text" ? c.text : c.type === "image" ? "(an image)" : "")).filter(Boolean).join("\n");
        const pictures = (result?.content ?? []).filter((c) => c.type === "image").length;
        const error = (it.error as { message?: string } | null | undefined)?.message;
        // One that was refused never ran, as a command that was declined didn't (itemStatus): Codex calls both failed, in these words (0.180.0).
        const never = /requires approval, but approval policy is never/.test(error ?? "");
        const refused = never || /^user rejected MCP tool call/.test(error ?? "");
        const output = never ? `This session is ${ACCESS_NAMES.read}, where Codex runs a tool of your own servers only if its server says it only reads.` : refused ? undefined : (error ?? (said || undefined));
        sink.tool({ key: id, tool: `${it.server}.${it.tool}`, toolKind: "other", title: mcpTitle(it.server, it.tool, it.arguments), output: output && this.shown(output).slice(0, 20000), status: !done ? "running" : refused ? "stopped" : it.status === "failed" ? "failed" : "done", ...(done ? { size: { in: JSON.stringify(it.arguments ?? {}).length, ...(output && output.length > 20000 ? { out: Math.min(output.length, MODEL_READS) } : {}), ...(pictures ? { pictures } : {}) } } : {}) });
        return;
      }
      case "webSearch":
        sink.tool({ key: id, tool: "web_search", toolKind: "web", title: webTitle(it.query), status: done ? "done" : "running" });
        return;
      case "collabAgentToolCall":
        this.collab(it, sink);
        return;
      case "subAgentActivity":
        this.activity(it, sink);
        return;
      // A plan written the way Codex's plan mode has it comes out of the message and only here: it reads as what the model said.
      case "plan":
        if (done && it.text) sink.text(String(it.text).trim(), id);
        return;
      // The one asked for with /compact runs as a turn with this item in it (0.172): it was asked, not made to make room. Both
      // ways it ends share a key, so a compaction that says it twice has one line.
      // It says so as it starts too (0.179), and nothing until it is done: the same line tells it is under way, as Claude Code's
      // driver has it, so a long one isn't taken for a tool that stopped answering (bot-stuck.ts).
      case "contextCompaction": {
        const key = this.compacting ? "codex-compact" : `codex-compact-${id}`;
        const by = this.compacting ? ("person" as const) : ("auto" as const);
        if (done) {
          // Its size after is in the count that comes just before this, where one comes.
          const before = this.compactFrom.get(id);
          this.compactFrom.delete(id);
          const after = before !== undefined && this.held !== undefined && this.held < before ? this.held : undefined;
          sink.notice(this.compacting ? "Codex compacted the conversation." : "Codex compacted the conversation to make room.", key, { compact: { state: "done", by, ...(before ? { before } : {}), ...(after ? { after } : {}) } });
        } else {
          this.compactFrom.set(id, this.held);
          sink.notice("Compacting the conversation…", key, { compact: { state: "working", by } });
          sink.heard?.();
        }
        return;
      }
      case "imageGeneration": {
        const failed = it.status === "failed" || Boolean(it.failure);
        sink.tool({ key: id, tool: "image_generation", toolKind: "other", title: "Make an image", input: (it.revisedPrompt as string | null | undefined) ?? undefined, output: (it.savedPath as string | null | undefined) ?? undefined, status: !done ? "running" : failed ? "failed" : "done" });
        return;
      }
    }
  }

  /**
    An agent call of Codex's (collabAgentToolCall). spawnAgent sends one off: a row for each new
    thread, in `sink`'s turn, under the agent that sent it when one did. The others (wait, sendInput,
    closeAgent…) say how those agents stand, which goes on their rows.
  */
  private collab(it: Json, sink: TurnSink) {
    const kids = ((it.receiverThreadIds as string[] | undefined) ?? []).filter((k) => typeof k === "string");
    if (it.tool === "spawnAgent") {
      const prompt = typeof it.prompt === "string" ? it.prompt.trim() : "";
      const parentKey = this.agents.get(String(it.senderThreadId))?.key;
      for (const kid of kids) {
        if (this.agents.has(kid)) continue;
        const name = this.agentNames.get(kid) ?? "Subagent";
        this.agentNames.delete(kid);
        const task = prompt ? short(prompt, 80) : undefined;
        this.agents.set(kid, {
          key: kids.length > 1 ? `${String(it.id)}:${kid}` : String(it.id),
          title: `${name}: ${task ?? "a task"}`,
          status: "running",
          agent: { name, task, brief: prompt ? prompt.slice(0, 4000) : undefined, model: typeof it.model === "string" && it.model ? `${this.o.provider ?? "codex"}:${it.model}` : undefined, taskId: kid, steerable: true, steps: [], ...(parentKey ? { parentKey } : {}) },
          calls: [],
          said: "",
          sink,
        });
        this.agentSays(kid);
        if (name === "Subagent") this.askName(kid);
      }
    }
    // Where Codex says how they stand (a wait that returned, a close), what they said comes with it.
    const states = (it.agentsStates ?? {}) as Record<string, { status?: string; message?: string | null } | undefined>;
    for (const [kid, st] of Object.entries(states)) {
      const a = this.agents.get(kid);
      if (!a || !st) continue;
      if (st.message) a.said = st.message;
      const ended = st.status === "completed" ? "done" : st.status === "errored" || st.status === "notFound" ? "failed" : st.status === "shutdown" || (st.status === "interrupted" && this.cut(kid)) ? "stopped" : null;
      if (ended) this.agentEnded(kid, ended);
    }
  }

  /**
    What Codex says of an agent on its newer models, which send agents with other tools (multi_agent v2, 0.180.0): no spawnAgent call comes,
    only this, with the agent's thread and its path ("/root/helper"). Without a row of its own what such an agent did, and what it was
    refused, stood nowhere. On the older ones it says which model runs the agent, once Codex has made it.
  */
  private activity(it: Json, sink: TurnSink) {
    const kid = String(it.agentThreadId);
    const model = typeof it.model === "string" && it.model ? `${this.o.provider ?? "codex"}:${it.model}` : undefined;
    const a = this.agents.get(kid);
    if (a) {
      // The model that sent it stopped it: it waits for more, and nothing of it runs.
      if (it.kind === "interrupted") return this.agentEnded(kid, "stopped");
      if (!model || a.agent.model === model) return;
      a.agent.model = model;
      return this.agentSays(kid);
    }
    if (it.kind !== "started" || this.paths.has(kid)) return;
    this.paths.set(kid, String(it.agentPath ?? ""));
    this.pathRow(kid, String(it.id), sink, model);
  }

  /** The row of an agent known by its path: as it is sent off, or as it is given more to do once it had ended (agentWork). Not one you can write to: Codex takes no word for it but its sender's. */
  private pathRow(kid: string, key: string, sink: TurnSink, model?: string) {
    const parts = (this.paths.get(kid) ?? "").split("/").filter(Boolean);
    const task = parts.at(-1)?.replace(/[-_]+/g, " ") || undefined;
    const parentKey = [...this.agents].find(([k]) => this.paths.get(k) === `/${parts.slice(0, -1).join("/")}`)?.[1].key;
    const name = this.agentNames.get(kid) ?? "Subagent";
    this.agentNames.delete(kid);
    this.agents.set(kid, { key, title: `${name}: ${task ?? "a task"}`, status: "running", agent: { name, task, model, taskId: kid, steps: [], ...(parentKey ? { parentKey } : {}) }, calls: [], said: "", sink });
    this.agentSays(kid);
    if (name === "Subagent") this.askName(kid);
  }

  /** Its name: Codex 0.167.0 tells only the model that sent it (the spawn's output), and says it of the agent's thread, its nickname or role, when asked. */
  private askName(kid: string) {
    void this.server.request("thread/read", { threadId: kid, includeTurns: false }).then(
      (r) => {
        const t = r.thread as Json | undefined;
        if (t?.id === kid) this.named(kid, t.agentRole, t.agentNickname);
      },
      () => {},
    );
  }

  /** An agent's name, as Codex says it of its thread: its row is named so. */
  private named(kid: string, role: unknown, nickname: unknown) {
    const a = this.agents.get(kid);
    const name = agentNameOf(role, nickname);
    if (!a || name === "Subagent" || a.agent.name === name) return;
    a.agent.name = name;
    a.title = `${name}: ${a.agent.task ?? "a task"}`;
    this.agentSays(kid);
  }

  /** An agent's own thread at work, on its row, whether or not a turn runs: its steps, its words, its tokens, its turn's end. */
  private agentWork(method: string, p: Json) {
    const kid = String(p.threadId);
    // One that had ended and was given more to do: another row, in the turn that asked.
    if (method === "turn/started" && this.sink && this.paths.has(kid) && !this.agents.has(kid)) this.pathRow(kid, `agent-${String((p.turn as Json | undefined)?.id ?? kid)}`, this.sink);
    const a = this.agents.get(kid);
    if (!a) return;
    if (method === "item/started" || method === "item/completed") {
      const it = p.item as Json | undefined;
      if (!it) return;
      const done = method === "item/completed";
      // An agent it sends off in turn: a row of its own, under this one, in the same turn.
      if (it.type === "collabAgentToolCall") return this.collab(it, a.sink);
      if (it.type === "subAgentActivity") return this.activity(it, a.sink);
      if (it.type === "agentMessage") {
        if (done && it.text) {
          a.said = String(it.text);
          a.agent.now = short(String(it.text).split("\n").find((l) => l.trim()) ?? "", 120);
          this.agentSays(kid);
        }
        return;
      }
      // Its reasoning, once it's written: a thought between its steps (AgentStep "think"), not a tool.
      const thought = it.type === "reasoning" && done ? short(((it.summary as unknown[] | undefined) ?? []).filter((x): x is string => typeof x === "string").join(" ").replace(/\s+/g, " ").trim(), 300) : "";
      const step = thought ? { title: thought, toolKind: "think" as const, status: "done" as const } : this.stepOf(it, done);
      if (!step) return;
      const id = String(it.id);
      const steps = [...(a.agent.steps ?? [])];
      const i = a.calls.indexOf(id);
      if (i >= 0) steps[i] = { ...steps[i], status: step.status };
      else {
        steps.push({ ...step, at: Date.now() });
        a.calls.push(id);
        if (!thought) a.agent.tools = (a.agent.tools ?? 0) + 1;
        if (steps.length > 40) {
          steps.splice(0, steps.length - 40);
          a.calls.splice(0, a.calls.length - 40);
        }
      }
      a.agent.steps = steps;
      if (!done) a.agent.now = step.title;
      this.agentSays(kid);
    } else if (method === "thread/tokenUsage/updated") {
      const t = ((p.tokenUsage as Json | undefined)?.total ?? {}) as { totalTokens?: number; inputTokens?: number; outputTokens?: number };
      const tokens = t.totalTokens ?? (t.inputTokens ?? 0) + (t.outputTokens ?? 0);
      if (tokens > 0) {
        a.agent.tokens = tokens;
        this.agentSays(kid);
      }
    } else if (method === "turn/completed") {
      const status = (p.turn as { status?: string } | undefined)?.status;
      // Interrupted by the model that sent it (send_input with interrupt), it goes on with what it was sent, in a turn that follows.
      if (status === "interrupted" && !this.cut(kid)) return;
      this.agentEnded(kid, status === "failed" ? "failed" : status === "interrupted" ? "stopped" : "done");
    }
  }

  /** Whether an agent's interrupted turn was Stop's: yours alone (stopAgent), or the whole turn's. */
  private cut(kid: string) {
    return this.stopping || this.halted.has(kid);
  }

  /**
    An agent's work ended: what it last said is its report. Stopped, its call didn't fail; one in the
    background had its call done already, so it's the agent that ends. Nothing more comes about it:
    its row ends where it started, and it's let go.
  */
  private agentEnded(kid: string, how: "done" | "failed" | "stopped") {
    const a = this.agents.get(kid);
    if (!a || (a.agent.state ?? a.status) !== "running") return;
    if (a.agent.state === "running") a.agent.state = how;
    else {
      a.status = how === "failed" ? "failed" : "done";
      if (how === "stopped") a.agent.state = "stopped";
    }
    if (a.said.trim()) a.agent.report = this.shown(a.said.trim()).slice(0, 8000);
    a.agent.now = undefined;
    a.agent.steps = (a.agent.steps ?? []).map((x) => (x.status === "running" ? { ...x, status: how === "failed" ? "failed" : "done" } : x));
    this.agentSays(kid);
    this.agents.delete(kid);
    this.halted.delete(kid);
  }

  /** Its process is gone, or closed: its agents' rows end with it. */
  private endAgents(how: "failed" | "stopped") {
    for (const [kid, a] of [...this.agents]) {
      a.said = "";
      this.agentEnded(kid, how);
    }
    this.agents.clear();
    this.agentNames.clear();
    this.paths.clear();
    this.halted.clear();
  }

  /** An agent's row as it stands now, in the turn that sent it. */
  private agentSays(kid: string) {
    const a = this.agents.get(kid);
    if (!a) return;
    a.sink.tool({ key: a.key, tool: "spawn_agent", toolKind: "task", title: a.title, input: a.agent.brief, status: a.status, agent: { ...a.agent } });
  }

  /** An agent's own call as one of its steps, said the way its row would say it. */
  private stepOf(it: Json, done: boolean): { title: string; toolKind: "exec" | "edit" | "other" | "web"; status: "running" | "done" | "failed"; path?: string } | null {
    const failed = done && (it.status === "failed" || it.status === "declined" || (typeof it.exitCode === "number" && it.exitCode !== 0));
    const status = !done ? "running" : failed ? "failed" : "done";
    switch (it.type) {
      case "commandExecution":
        return { title: `Run ${short(unwrap(String(it.command ?? "")), 60)}`, toolKind: "exec", status };
      case "fileChange": {
        const paths = this.pathsOf(it);
        return { title: editTitle(paths), toolKind: "edit", status, ...(paths[0] ? { path: paths[0] } : {}) };
      }
      case "mcpToolCall":
        return { title: mcpTitle(it.server, it.tool, it.arguments), toolKind: "other", status };
      case "webSearch":
        return { title: webTitle(it.query), toolKind: "web", status };
      default:
        return null;
    }
  }

  /** A file change's paths, from the project's folder. A moved file's new place is one of them: the move writes there, so the
   *  project, git's-folder and Auto checks have to see it (PatchChangeKind's move_path). */
  private pathsOf(it: Json) {
    const changes = (it.changes as { path: string; kind?: unknown }[] | undefined) ?? [];
    return changes.flatMap((c) => [c.path, ...movedTo(c.kind)]).map((x) => x.replace(`${this.o.cwd}/`, ""));
  }

  /**
    Whether Auto writes a path by itself as in the project: in a temporary folder (tempPlace), but never in the person's own
    checkout when this session works in a worktree of it and the checkout lives in one (acp.ts and runtime.ts, scratch).
  */
  private scratch(path: string) {
    if (this.checkout === undefined) this.checkout = checkoutOf(this.o.cwd) ?? null;
    return tempPlace(path, this.o.cwd, true) && !(this.checkout && inFolder(this.checkout, resolve(this.o.cwd, path))) && !this.holdsProject(path);
  }

  /**
    Whether a folder Codex asks to write holds the project, and so git's own folder and Codex's settings there: a grant of the
    temporary folder the project is in, or of the project itself, writes its hooks as surely as one of .git does (gitInside).
  */
  private holdsProject(path: string) {
    if (this.checkout === undefined) this.checkout = checkoutOf(this.o.cwd) ?? null;
    const full = resolve(this.o.cwd, path);
    return inFolder(full, this.o.cwd) || Boolean(this.checkout && inFolder(full, this.checkout));
  }

  /** Whether a path is in the project's .codex or .agents folder, Codex's own settings and skills there, by where it really is. */
  private codexOwn(x: string) {
    return [".codex", ".agents"].some((d) => inFolder(join(this.o.cwd, d), resolve(this.o.cwd, x)));
  }

  /**
    An ask Codex makes at Full only because the guard is on (policyOf): an edit, or a command that can be undone. It goes ahead with no
    card. What Codex would have asked about by itself (`rm -f`, more access, a host to reach) still comes to you.
  */
  private freeAtFull(method: string, p: Json) {
    if (this.o.access !== "full" || !this.o.guard) return false;
    if (method === "item/fileChange/requestApproval" || method === "applyPatchApproval") return !p.grantRoot;
    if (method !== "item/commandExecution/requestApproval" && method !== "execCommandApproval") return false;
    const command = unwrap(Array.isArray(p.command) ? argvLine(p.command) : String(p.command ?? ""));
    if (!command || p.networkApprovalContext || p.additionalPermissions) return false;
    // Words about what can't be undone, looked for or written into a file, do nothing: Codex asked about neither by itself.
    if (onlyReads(command, String(p.cwd ?? this.o.cwd)) || writesDown(command)) return true;
    return commandRisk(command) !== "high" && !FORCED_RM.test(command);
  }

  /**
    An agent that works on after its turn asked, with nobody there to answer. Codex tells it "rejected by user", which nobody said, and
    takes no word from outside for an agent of its newer models (0.180.0), so the one that sent it hears of it with what it did (kidEnded).
  */
  private nobodyAsked(method: string, p: Json) {
    const kid = this.kids.get(String(p.threadId));
    if (!kid || this.stopping || !/requestApproval$|elicitation/.test(method)) return;
    const paths = this.changes.get(String(p.itemId)) ?? [];
    (kid.unasked ??= []).push(short(p.command ? `run ${unwrap(String(p.command))}` : paths.length ? `edit ${paths.join(", ")}` : (p.message ?? "have more access"), 300));
  }

  /**
    Whether more access asked for by name is only what an allowed command has at Edits and at Reviewer decides, where one could always
    write in the project and the temporary folders once it was allowed: so it's rated as the command itself, and the Reviewer reads a build
    or a test as it did. Those very folders by their own names and nothing else, with no network: a folder in them may be a link by the
    time the command runs. Codex keeps git's folder and its own settings closed in a project it lets a command write (0.180.0, seen), and a
    temporary folder that holds the project isn't one.
  */
  private usual(more: ReturnType<typeof accessAsked>) {
    if (this.o.access !== "edits" && this.o.access !== "review") return false;
    const real = (x: string) => {
      try {
        return realpathSync.native(x);
      } catch {
        return x;
      }
    };
    const project = [this.o.cwd, real(this.o.cwd)];
    const temps = ["/tmp", this.o.env.TMPDIR || tmpdir()].flatMap((x) => [x, real(x)]).map((x) => x.replace(/(?<=.)\/$/, "")).filter((x) => !this.holdsProject(x));
    return !more.odd && !more.net && !more.read.length && more.write.length > 0 && more.write.every((x) => [...project, ...temps].includes(x.replace(/(?<=.)\/$/, "")));
  }

  /** A line Codex wants to type into a terminal the person let it open outside its sandbox: shown as what is typed, and never passed along by a rule or as a read, since what is at the other end isn't known. */
  private async askToType(typed: string, p: Json, sink: TurnSink, signal: AbortSignal): Promise<Json> {
    // On no row: the terminal's own would read as refused, and only this line is.
    const a = await sink.approve({ tool: "shell", title: `Type ${short(typed, 60) || "Enter"} in the open terminal`, risk: commandRisk(typed), fields: [{ label: "Types", value: typed || "Enter" }], why: [{ kind: "outside", text: "that terminal runs outside Codex's sandbox" }] }, signal);
    this.insteadOf(a, sink, p);
    return { decision: a.allow ? "accept" : "decline" };
  }

  /** Codex asks: a command, an edit, or a question. Each becomes a card and waits for you. */
  private async onRequest(method: string, p: Json): Promise<Json> {
    // A turn you stopped has nothing to ask, here or in the turn after it.
    const stopped = typeof p.turnId === "string" && this.stale.has(p.turnId);
    // Before a turn is looked for: an agent in the background works on after its turn, and at Full it did so without asking.
    if (!stopped && this.freeAtFull(method, p)) return { decision: method === "execCommandApproval" || method === "applyPatchApproval" ? "approved" : "accept" };
    const sink = stopped ? null : this.sink;
    const signal = this.signal;
    // No turn to ask in (a subagent still at work after the turn ended): refused, in the shape each method takes.
    if (!sink || !signal) {
      if (!stopped) this.nobodyAsked(method, p);
      if (method === "item/permissions/requestApproval") return { permissions: {}, scope: "turn" };
      if (method === "execCommandApproval" || method === "applyPatchApproval") return { decision: "abort" };
      if (method === "item/tool/requestUserInput") return { answers: {} };
      if (method === "mcpServer/elicitation/request") return { action: "decline", content: null, _meta: null };
      return method.includes("requestApproval") ? { decision: "decline" } : {};
    }
    if (method === "item/commandExecution/requestApproval" || method === "execCommandApproval") {
      const command = unwrap(Array.isArray(p.command) ? argvLine(p.command) : String(p.command ?? ""));
      // Typed into a terminal it was let open outside its sandbox: Codex asks about each line of it, as a command of its own (0.180.0).
      if (p.kind === "writeStdin") return this.askToType(typedIn(command), p, sink, signal);
      // Each ask stands for itself, one for the same command again too: Codex asks for a step inside its sandbox and for one outside it in
      // the same words, and that the sandbox refused the first is only in what it printed, which a program can print itself (0.180.0). So
      // an earlier yes answers nothing here: it would run a script outside the sandbox twice, or one that was changed since.
      // What it asks beyond the command: a host to reach (with no command at all, for a managed network's
      // ask), or more access for this command. Allow grants it, so it's shown, it's yours to read, and no
      // rule or read-only command passes it along; but for what an allowed command always had at Edits and Reviewer decides (usual).
      const net = p.networkApprovalContext as { host?: string; protocol?: string } | null | undefined;
      const more = p.additionalPermissions ? accessAsked(p.additionalPermissions) : undefined;
      const item = p.itemId ? String(p.itemId) : undefined;
      // Where it runs goes with the ask: a command that only reads in the project may start a program of its own in a folder Codex made
      // itself (git takes what to run from the folder it stands in), or read a file outside.
      const cwd = String(p.cwd ?? this.o.cwd);
      const fields = command ? [{ label: "Command", value: command }] : [];
      if (net) fields.push({ label: "Reach", value: `${net.host ?? "the network"}${net.protocol ? ` (${net.protocol})` : ""}` });
      if (more) fields.push(...more.fields);
      if (p.cwd) fields.push({ label: "Runs in", value: cwd });
      if (p.reason) fields.push({ label: "Why", value: String(p.reason) });
      const extra = Boolean(net || more);
      // Where Codex asks only for more than its sandbox gives (every level below Full, but for Edits and Reviewer decides without the
      // profiles), it asks about a command that only reads for one reason, to run it outside, where it has nothing more to read. Liner Code passes a read by its words and by what git's settings say at that moment, and a command left running in the
      // sandbox can change those before git starts (0.180.0, seen: a script it wrote then ran outside). So it's yours, by its form alone.
      const leaves = !extra && (this.o.access === "ask" || this.o.access === "auto" || (this.profiled && this.o.access !== "full")) && onlyReads(command);
      const usual = Boolean(more && !net && this.usual(more)) && !onlyReads(command);
      const title = command ? `Run ${short(command, 60)}` : net ? `Let Codex reach ${net.host ?? "the network"}` : "Run a command";
      // Why, from what it asks beyond the command: a host to reach, more access than its sandbox gives.
      const outside = more?.write.find((x) => !inFolder(this.o.cwd, x) && !tempPlace(x, this.o.cwd, true));
      const why = [
        ...(net ? [{ kind: "network" as const, text: `it reaches ${net.host ?? "the network"}` }] : more?.net ? [{ kind: "network" as const, text: "it reaches the network" }] : []),
        ...(more?.write.some((x) => gitInside(this.o.cwd, x)) ? [{ kind: "changes" as const, text: "it writes into git's own folder, whose hooks and settings run code" }] : []),
        ...(more && !usual && (outside || more.odd || !more.net) ? [{ kind: "outside" as const, text: "it asks for more access than its sandbox gives" }] : []),
        ...(leaves ? [{ kind: "outside" as const, text: "it asks to run outside Codex's sandbox" }] : []),
      ];
      const says = command ? saysOf(p.reason) : undefined;
      const a = await sink.approve({ key: item, tool: "shell", title, description: (p.reason as string | undefined) ?? undefined, risk: (extra && !usual) || leaves ? "high" : commandRisk(command), fields, rule: extra && !usual ? undefined : ruleFor(command), ...(cwd !== this.o.cwd ? { cwd } : {}), ...(says ? { says } : {}), ...(why.length ? { why } : {}) }, signal);
      this.insteadOf(a, sink, p);
      if (a.allow && item) this.passed.set(item, more ? { net: more.net } : undefined);
      return method === "execCommandApproval" ? { decision: a.allow ? "approved" : "denied" } : { decision: a.allow ? "accept" : "decline" };
    }
    if (method === "item/fileChange/requestApproval" || method === "applyPatchApproval") {
      const paths = this.changes.get(String(p.itemId)) ?? Object.entries((p.fileChanges as Json | undefined) ?? {}).flatMap(([x, c]) => [x, ...movedTo(c)]);
      // An edit outside the project, a folder granted outside it, an edit into git's own folder (or onto a HEAD), or an edit
      // that names no file is yours each time: high, so Auto and the Reviewer leave it to you, and no rule (as acp.ts does).
      // At Auto a temporary folder is as good as the project (acp.ts, tempPlace): its real path, and never git's own folder there.
      const auto = this.o.access === "auto";
      const stray = [...paths, ...(p.grantRoot ? [String(p.grantRoot)] : [])].find((x) => !inFolder(this.o.cwd, x) && !(auto && this.scratch(x)));
      // A grantRoot is write access to all of it for the rest of the session: git's own folder there is as an edit into it.
      const gitDir = [...paths, ...(p.grantRoot ? [String(p.grantRoot)] : [])].find((x) => gitInside(this.o.cwd, x) || (x === p.grantRoot && this.holdsProject(x)));
      const loose = Boolean(stray || gitDir) || !paths.length;
      // At Edits and at Reviewer decides an edit of files it names in the project goes ahead, as Claude Code's acceptEdits and the
      // ACP drivers have it (acp.ts, `free`): Codex asks about every edit there, as its sandbox only reads (or asks about everything). More access
      // (a grantRoot) is still yours, and so is an edit of Codex's own settings in the project, which its sandbox keeps from it.
      if ((this.o.access === "edits" || this.o.access === "review") && !loose && !p.grantRoot && !paths.some((x) => this.codexOwn(x))) return method === "applyPatchApproval" ? { decision: "approved" } : { decision: "accept" };
      const why = stray ? `${stray} is outside the project.` : gitDir ? "This writes into git's own folder, whose hooks and settings run code." : !paths.length ? "Codex didn't say which files this changes." : undefined;
      const description = [why, p.reason as string | undefined].filter(Boolean).join("\n\n") || undefined;
      const because = stray ? [{ kind: "outside" as const, text: `it changes ${stray}, outside the project` }] : gitDir ? [{ kind: "changes" as const, text: "it writes into git's own folder, whose hooks and settings run code" }] : !paths.length ? [{ kind: "changes" as const, text: "Codex didn't say which files it changes" }] : [];
      const a = await sink.approve({ key: p.itemId ? String(p.itemId) : undefined, tool: "apply_patch", title: `Edit ${paths.slice(0, 3).join(", ") || "files"}`, description, risk: loose ? "high" : "medium", fields: paths.map((x) => ({ label: "File", value: x })).concat(p.grantRoot ? [{ label: "Write access to", value: String(p.grantRoot) }] : []), rule: loose ? undefined : "Edit", ...(because.length ? { why: because } : {}) }, signal);
      this.insteadOf(a, sink, p);
      return method === "applyPatchApproval" ? { decision: a.allow ? "approved" : "denied" } : { decision: a.allow ? "accept" : "decline" };
    }
    if (method === "item/tool/requestUserInput") {
      // A bot asks the person with bot_ask, whose card waits for days: a question of Codex's own would hold its one turn.
      if (this.o.chat) return { answers: {} };
      const qs = (p.questions as { id: string; header: string; question: string; options: { label: string; description: string }[] | null }[] | undefined) ?? [];
      const questions: Question[] = qs.map((q) => ({ question: q.question, header: q.header, options: (q.options ?? []).map((o) => ({ label: o.label, description: o.description })) }));
      // Optional: a routine has nobody to answer, and a question left waiting would hold it for good.
      const answers = await sink.ask(questions, signal, { optional: true });
      return { answers: Object.fromEntries(qs.map((q) => [q.id, { answers: answers?.[q.question] ? [answers[q.question]] : [] }])) };
    }
    if (method === "item/permissions/requestApproval") {
      // More access for the rest of the turn: granted as asked, or nothing.
      const { net, write, read, odd, fields } = accessAsked(p.permissions);
      // Writing outside the project is a step out of its sandbox: yours, not the Reviewer's. A glob or a special path can't be told to be inside.
      // Git's own folder in the project is too (its hooks and settings run code outside the sandbox), and Codex's own settings there:
      // Codex's sandbox keeps both read-only on purpose, so writing them is a step out of it, and so is writing a folder that holds them (gitInside, codexOwn, holdsProject).
      const guarded = (x: string) => gitInside(this.o.cwd, x) || this.codexOwn(x) || this.holdsProject(x);
      const wide = odd || write.some((x) => /[*?{[]/.test(x) || !inFolder(this.o.cwd, x) || guarded(x));
      // At Auto, more access that only writes in a temporary folder and reads places that hold no secret is granted without a
      // card (acp.ts, tempPlace and readableOutside): never the network, a pattern, or a shape not known here.
      const plain = (x: string) => !/[*?{[]/.test(x);
      if (this.o.access === "auto" && !odd && !net && write.every((x) => plain(x) && !guarded(x) && (inFolder(this.o.cwd, x) || this.scratch(x))) && read.every((x) => plain(x) && (inFolder(this.o.cwd, x) || tempPlace(x, this.o.cwd, false) || readableOutside(x, this.o.cwd))))
        return { permissions: p.permissions ?? {}, scope: "turn" };
      const inGit = write.some((x) => gitInside(this.o.cwd, x));
      const why = [{ kind: "outside" as const, text: "it asks for more access than its sandbox gives" }, ...(inGit ? [{ kind: "changes" as const, text: "it writes into git's own folder, whose hooks and settings run code" }] : [])];
      const a = await sink.approve({ key: p.itemId ? String(p.itemId) : undefined, tool: "permissions", title: "Grant Codex more access", description: (p.reason as string | undefined) ?? undefined, risk: wide ? "high" : "medium", fields, why }, signal);
      this.insteadOf(a, sink, p);
      return a.allow ? { permissions: p.permissions ?? {}, scope: "turn" } : { permissions: {}, scope: "turn" };
    }
    if (method === "mcpServer/elicitation/request") {
      const meta = (p._meta ?? {}) as { codex_approval_kind?: string; tool_name?: string; tool_params?: unknown; tool_params_display?: { display_name?: string; name: string; value: unknown }[] };
      // Liner Code's own tools only reach this session's Browser, the Simulator and its timeline.
      if (this.o.mcp && p.serverName === "liner") return { action: "accept", content: {}, _meta: null };
      // Another server's tool call asks like any other step; anything else it wants filled in, Liner Code can't show yet.
      if (meta.codex_approval_kind !== "mcp_tool_call") return { action: "decline", content: null, _meta: null };
      const fields = (meta.tool_params_display ?? []).slice(0, 4).map((x) => ({ label: x.display_name || x.name, value: short(typeof x.value === "string" ? x.value : JSON.stringify(x.value), 200) }));
      // Codex doesn't say which call it asks for (0.180.0): the one of that tool that waits, with those arguments, so its row says it was refused.
      const same = (c: { args: string }) => meta.tool_params === undefined || c.args === JSON.stringify(meta.tool_params ?? {});
      const key = [...this.calls].find(([, c]) => !c.asked && c.name === `${p.serverName}.${meta.tool_name}` && same(c))?.[0];
      if (key) this.calls.get(key)!.asked = true;
      const a = await sink.approve({ ...(key ? { key } : {}), tool: String(p.serverName), title: String(p.message ?? "Use a tool"), risk: "medium", fields, rule: `${p.serverName}` }, signal);
      this.insteadOf(a, sink, p);
      return { action: a.allow ? "accept" : "decline", content: a.allow ? {} : null, _meta: null };
    }
    throw new Unknown(`Liner Code doesn't answer ${method} yet.`);
  }

  canCompact() {
    return true;
  }
}
