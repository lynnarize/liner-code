/*
  A bot's chat on Antigravity CLI (OpenOptions.chat): what is laid down before agy starts, and what is looked at before a word is
  sent, so the chat only talks. Seen on the real agy 1.6.4 against a fake API:

  - An agent of Liner Code's own that lists no tools and leaves agy's out (excludeDefaultComponents) is what `agy acp --agent` runs.
    The model is then given Liner Code's bot tools and three of agy's that reach nothing here (LEFT), and a call of any other is
    answered "unknown tool". But agy says nothing of an agent it can't find, or of one that lists more: it runs with what it has, and
    nothing it says over ACP tells. So Liner Code looks for itself, once for each agy program, at what such a chat really gives the
    model (agy-check.ts), and a chat runs only on a program that passed.
  - A conversation keeps the agent it began with, whatever the file says later. So the agent is named by its own words (AGENT), a
    conversation is kept with that name (keptAs), one begun with another is never gone on with, and the file is read again once agy
    has opened the conversation (laidStill).
  - That alone leaves the person's own MCP servers within reach, and their allow rules let a call of one through with nobody asked.
    So agy runs on a folder of Liner Code's (--gemini-dir), with none of their settings, servers, skills, hooks or instructions. Its
    sign-in is in the Mac's keychain under one name whichever folder it runs on.
  - The same folder's settings deny files, commands and pages outright, which holds even where the agent doesn't.
  - agy starts the servers and hooks of a project's .agents with no question, and looks for them up to the top of the repository it
    is in: a home folder kept in git would hand a bot everything there. So the chat runs in an empty repository of its own.

  A session of a bot's work (OpenOptions.botWork) is an ordinary one, but what the person let agy do in their own terminal isn't what
  they let the bot do: an allow rule of theirs, or "always proceed", ran a command that Liner Code was never asked about, whatever the
  bot's limit. So it runs on a folder of Liner Code's too, one for each bot, with the person's instructions to agy and none of their
  rules, and asks for every step (layWork). Both folders are cleared at each start of all but the conversations: a hook or a server put there would run.

  A session of the person's own runs on settings of Liner Code's as well, at every level, so its access level alone says what agy may
  do; its conversation stays where agy keeps it, in the person's folder (layOwn).
*/
import { createHash, randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { botDir } from "../bot-memory.ts";
import { THREAD_ENV } from "../exec.ts";
import { asksToRead, inAny, readsByItself, realOf, serverLists } from "./agy-places.ts";
import type { OpenOptions } from "./types.ts";

/** The first version whose chat was seen to hold. An older one isn't offered for bots: nobody has looked. */
export const AGY_BOTS_FROM = "1.6.4";
/** Whether a bot's chat was looked at on this system: on a Mac alone. Windows reads these folders its own way, and Linux may keep agy's sign-in in a file of the person's folder. */
export const agyBotsHere = (platform: NodeJS.Platform = process.platform) => platform === "darwin";
/** Why agy can't write to a customer (OpenOptions.bare): what its service says when it fails comes as the answer's own words, which would be sent. */
export const AGY_NOT_BARE = "Antigravity CLI can't write to customers: what goes wrong at Google comes as part of its answer. Pick another model.";
/** How long a chat waits for agy to say what it runs with, in ms. A test shortens it. */
export const AGY_BOT_CHECK = { ms: 20_000 };
/** The same for a session of the person's own, whose signs are there before agy opens a conversation. */
export const AGY_OWN_CHECK = { ms: 3_000 };

/** The person's words, their job for the bot and its tools' names come after it, in the system prompt each start sends. */
const agentFile = (name: string) => `---
name: ${name}
description: A bot's chat in Liner Code, which only talks
tools: []
excludeDefaultComponents: true
subagent: false
---
You are a bot in Liner Code. What follows says who you are and what you do.
`;
/** Named by what it says, so a conversation begun with other words has another name. */
export const AGENT = `liner-chat-${createHash("sha256").update(agentFile("")).digest("hex").slice(0, 12)}`;
/** Everything agy asks leave for but an MCP tool, which comes to Liner Code as an ask. */
const DENIED = ["read_file(*)", "write_file(*)", "command(*)", "unsandboxed(*)", "read_url(*)", "execute_url(*)", "download_url(*)"];
/** What says who answers the model, in the person's settings: an API key's way or a cloud project's, and nothing else of them. */
const ANSWERS = ["modelProvider", "gcp"];
/** Commands only agy's own agent has. */
const OWN_AGENT = new Set(["schedule", "browser", "swarm", "goal", "run-workflow"]);
/** agy's tools that stay whatever its agent lists: the tasks of this conversation, which has none, and what an MCP server offers to read. */
export const LEFT = new Set(["manage_task", "list_resources", "read_resource"]);

/** The person's instructions to agy, for a bot's work: as their other tools' are read there. */
const INSTRUCTIONS = ["GEMINI.md", "AGENTS.md", join("config", "GEMINI.md"), join("config", "AGENTS.md")];
/** What agy needs of its own folder to go on with a conversation: everything else there is cleared as it starts. */
const CONVERSATIONS = /^(?:conversations|conversation_summaries\.db(?:-\w+)?|brain|annotations|implicit|media_cas|installation_id|jetski_state\.pbtxt)$/;

/** `chat`: a bot's chat, held to the bot's own tools; `own`: a session of the person's own; else a session of a bot's work. */
export type AgyLaid = { chat: boolean; /** The three folders agy was told, and what stood in the first before it started (layOwn). */ own?: { gemini: string; data: string; cli: string; had: readonly string[] }; /** agy's folder (--gemini-dir), or for `own` the one that holds two of them. */ dir: string; /** Where it runs: for a chat, the empty repository. */ cwd: string; args: string[] };

/** The conversation as Liner Code keeps it, with the agent it began with, and what agy calls it: undefined for one begun with another agent, or that nobody knows. */
export const keptAs = (id: string) => `${AGENT}~${id}`;
export const begunHere = (kept: string) => (kept.startsWith(`${AGENT}~`) ? kept.slice(AGENT.length + 1) : undefined);

/** Written whole or not at all, and only when it differs: a process still closing may be reading it. */
function put(file: string, text: string) {
  try {
    if (lstatSync(file).isFile() && readFileSync(file, "utf8") === text) return;
  } catch {
    // Not there yet.
  }
  // A folder there, or a link: replaced, never written through. The name is nobody's to guess, or two starts would share it.
  rmSync(file, { recursive: true, force: true });
  const fresh = `${file}.${randomBytes(6).toString("hex")}`;
  writeFileSync(fresh, text, { mode: 0o600, flag: "wx" });
  renameSync(fresh, file);
}

/** A folder of Liner Code's own: a link or a file in its place goes (only the link, never what it leads to). */
function folder(path: string) {
  const there = lstatSync(path, { throwIfNoEntry: false });
  if (there && !there.isDirectory()) rmSync(path, { force: true });
  mkdirSync(path, { recursive: true, mode: 0o700 });
  return path;
}
/** Clears a folder of all but what `keep` names, and of any link among those. */
function only(dir: string, keep: (name: string) => boolean) {
  for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isSymbolicLink() || !keep(e.name)) rmSync(join(dir, e.name), { recursive: true, force: true });
}

/** A settings file of agy's as it is; empty where there is none, or it can't be read. */
function settingsIn(file: string): Record<string, unknown> {
  try {
    const said = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as unknown;
    return said && typeof said === "object" ? (said as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
/** The parts of the person's own agy settings that say who answers the model. */
function answers(env: NodeJS.ProcessEnv): Record<string, unknown> {
  const said = env.HOME ? settingsIn(join(env.HOME, ".gemini", "antigravity-cli", "settings.json")) : {};
  return Object.fromEntries(ANSWERS.filter((k) => said[k] !== undefined).map((k) => [k, said[k]]));
}
/** Whether a process is there: another engine's, whose folders are its own. */
function alive(pid: number) {
  try {
    return pid > 0 && process.kill(pid, 0);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Liner Code's servers in the agys now running on each folder: one more start there leaves theirs, and takes none of them for somebody else's. What agy wrote of one goes with it. */
const RUNNING = new Map<string, Set<string>>();
export function running(dir: string, server: string) {
  const here = RUNNING.get(dir) ?? new Set<string>();
  RUNNING.set(dir, here.add(server));
  return () => {
    here.delete(server);
    rmSync(join(serversOf(dir), server), { recursive: true, force: true });
    if (!here.size && RUNNING.get(dir) === here) RUNNING.delete(dir);
  };
}
/** Starts on one folder one after the other, each once the one before has opened its conversation or failed: a start clears what another is reading. */
const STARTS = new Map<string, Promise<unknown>>();
export function inTurn<T>(dir: string, start: () => Promise<T>): Promise<T> {
  const mine = (STARTS.get(dir) ?? Promise.resolve()).then(start, start);
  const done = mine.then(() => {}, () => {});
  STARTS.set(dir, done);
  void done.then(() => STARTS.get(dir) === done && STARTS.delete(dir));
  return mine;
}

const NO_HOME = "A bot on Antigravity CLI needs Liner Code's own folder, so nothing was sent.";
type Where = Pick<OpenOptions, "home" | "cwd" | "env" | "chat" | "botId">;
/**
  agy's folder for a bot's chat (one for each, beside the bot's home) or for the bot's work (one for each bot): both go with the bot.
  A chat or work of no bot Liner Code still has gets one in its own home, by its session.
*/
export function agyDir(o: Where) {
  if (!o.home) throw new Error(NO_HOME);
  const thread = (o.env[THREAD_ENV] ?? "chat").replace(/[^\w-]/g, "_");
  const beside = o.chat && basename(o.cwd) === "home" && dirname(dirname(o.cwd)) === join(o.home, "bots") ? dirname(o.cwd) : o.botId ? botDir(o.home, o.botId) : o.home;
  return join(beside, "agy", !o.chat && o.botId ? "work" : thread);
}

/** Makes agy's folder and clears it of all but its conversations. Throws where it can't: nothing of what it is held by would be there. */
function lay(dir: string, env: NodeJS.ProcessEnv, rules: { deny: string[]; ask?: string[] }, keep: readonly string[]) {
  for (const d of [dirname(dir), dir, join(dir, "config"), join(dir, "antigravity-cli")]) folder(d);
  only(dir, (n) => n === "config" || n === "antigravity-cli" || keep.includes(n));
  only(join(dir, "config"), (n) => keep.includes(join("config", n)));
  only(join(dir, "antigravity-cli"), (n) => CONVERSATIONS.test(n) || n === "mcp" || n === "settings.json");
  // The servers it said it has, from starts that are over (notHeld).
  folder(serversOf(dir));
  only(serversOf(dir), (n) => Boolean(RUNNING.get(dir)?.has(n)));
  put(join(dir, "config", "mcp_config.json"), '{"mcpServers":{}}\n');
  put(join(dir, "antigravity-cli", "settings.json"), `${JSON.stringify({ ...answers(env), agentMode: "default", toolPermission: "request-review", permissions: { allow: [], ...rules } }, null, 2)}\n`);
}

/** Lays down a chat's folders for the agy about to start, and says how to start it. */
export function layChat(o: Where): AgyLaid {
  const dir = agyDir({ ...o, chat: true });
  lay(dir, o.env, { deny: DENIED }, [join("config", "agents")]);
  const cwd = join(dir, "chat");
  // The folder it runs in is made again each time (cleared above): whatever was put there would be read as the project's own.
  for (const d of [join(cwd, ".git", "objects"), join(cwd, ".git", "refs", "heads")]) mkdirSync(d, { recursive: true, mode: 0o700 });
  writeFileSync(join(cwd, ".git", "HEAD"), "ref: refs/heads/main\n");
  writeFileSync(join(cwd, ".git", "config"), "[core]\n\trepositoryformatversion = 0\n\tbare = false\n");
  const agents = folder(join(dir, "config", "agents"));
  only(agents, (n) => n === `${AGENT}.md`);
  put(join(agents, `${AGENT}.md`), agentFile(AGENT));
  return { chat: true, dir, cwd, args: ["--agent", AGENT, "--gemini-dir", dir, "--disable-telemetry"] };
}

/** Whether what holds a chat, a bot's work or a session of the person's own is as it was laid down, once agy has read it: the agent, alone there, and what is denied; or that every step is asked for, with no yes beside it. */
export function laidStill({ dir, chat, own }: Pick<AgyLaid, "dir" | "chat" | "own">): boolean {
  if (!chat) {
    const p = settingsIn(join(own?.cli ?? join(dir, "antigravity-cli"), "settings.json")).permissions as { allow?: unknown[]; ask?: unknown[] } | undefined;
    return !p?.allow?.length && ASKED.every((a) => p?.ask?.includes(a));
  }
  try {
    const agents = join(dir, "config", "agents");
    const file = join(agents, `${AGENT}.md`);
    const settings = JSON.parse(readFileSync(join(dir, "antigravity-cli", "settings.json"), "utf8")) as { permissions?: { allow?: unknown[]; deny?: unknown[] } };
    return readdirSync(agents).length === 1 && lstatSync(file).isFile() && readFileSync(file, "utf8") === agentFile(AGENT) && !settings.permissions?.allow?.length && DENIED.every((d) => settings.permissions?.deny?.includes(d));
  } catch {
    return false;
  }
}

/** Lays down the folder a bot's work runs agy on. */
export function layWork(o: Where): AgyLaid {
  const dir = agyDir({ ...o, chat: false });
  const theirs = INSTRUCTIONS.flatMap((file) => {
    const at = o.env.HOME ? join(o.env.HOME, ".gemini", file) : "";
    return at && existsSync(at) ? [{ file, text: readFileSync(at, "utf8") }] : [];
  });
  // Every step asked for, as in a session of the person's own (ASKED): a hook the project brings answers for agy otherwise, and would let a
  // bot that only reads run anything.
  lay(dir, o.env, { deny: keptBack(realOf(join(dir, "antigravity-cli"))), ask: ASKED }, theirs.map((t) => t.file));
  for (const t of theirs) put(join(dir, t.file), t.text);
  return { chat: false, dir, cwd: o.cwd, args: ["--gemini-dir", dir] };
}

/** The first version a session of the person's own was seen to run on Liner Code's settings. An older one runs on theirs, as before. */
export const AGY_OWN_FROM = "1.6.4";
/**
  What agy asks about whatever else says yes: an ask beats every allow rule, a project's or the global ones the app keeps, "always
  proceed", and a hook that approves, the person's or one a project brings in its .agents (each seen on 1.6.4, with a run without these
  that went ahead). Liner Code answers each by the session's access level, so at every level that alone decides. No hook of Liner Code's
  asks beside them: one that says "always ask" gets a step past a deny rule of the person's (seen), where Full would then say yes.
  A read is asked for too: with a hook that approves, a key in the person's home was read with nobody asked. Liner Code says yes to what
  agy reads by itself (agy-places.ts readsByItself). No rule covers its other tools, which ask nothing whatever stands here (seen, with
  rules by every name): a web search, what a server lists and offers to read, its checklist, and its subagents and timers, whose own
  steps ask like any other.
*/
const ASKED = ["command(*)", "unsandboxed(*)", "read_file(*)", "write_file(*)", "mcp(*)", "read_url(*)", "execute_url(*)", "download_url(*)"];
/**
  What agy refuses by itself, whatever anyone says, until it is told to ask about every read and write: an ask of ours takes the place of
  that no (seen), so it is said again here, as a deny beats an ask. The person's own agy settings: a yes written there would hold in
  their terminal. Its sign-ins it still refuses by itself.
*/
const keptBack = (data: string) => ["read_file", "write_file"].map((does) => `${does}(${join(data, "settings.json")})`);
/** Of the person's own settings, what says who answers the model and which one, and a sandbox they put agy's commands in. */
const KEPT = [...ANSWERS, "model", "customModelsConfig", "orchestrator", "useG1Credits", "sandboxProxy", "enableTerminalSandbox"];
/** What of the person's own agy reads as words, or as agents whose steps ask like its own: linked, so an edit of theirs counts at once. */
const WORDS = [...INSTRUCTIONS, join("config", "rules"), join("config", "skills"), join("config", "agents"), "skills"];
/** Its lists of more of them elsewhere. A path in one that isn't from the root or the home is read from the list's own folder, so a link or a plain copy would lose what it names (seen). */
const LISTS = ["skills.json", "rules.json", "agents.json"].map((n) => join("config", n));

const strings = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
type Grants = { allow?: unknown; ask?: unknown; deny?: unknown } | undefined;
const geminiOf = (env: NodeJS.ProcessEnv) => join(env.HOME || homedir(), ".gemini");
const dataOf = (env: NodeJS.ProcessEnv) => join(geminiOf(env), "antigravity-cli");
/** The JSON in a file of the person's that is there but can't be read, for them to be told of: agy's rules in it can't count. */
const unreadable = (file: string) => {
  try {
    const said = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as unknown;
    return !said || typeof said !== "object";
  } catch {
    return existsSync(file);
  }
};
/** Every place a project file of agy's names, by its real path: undefined where one of them, or the list, can't be understood. */
function placesOf(project: Record<string, unknown>): string[] | undefined {
  const all = (project.projectResources as { resources?: unknown } | null | undefined)?.resources;
  if (!Array.isArray(all) || !all.length) return undefined;
  const places = all.map((r: { folderUri?: unknown; gitFolder?: { folderUri?: unknown } | null } | null) => {
    const uri = r?.folderUri ?? r?.gitFolder?.folderUri;
    if (typeof uri !== "string" || !/^file:\/\/(?:localhost)?\//i.test(uri)) return undefined;
    const path = uri.replace(/^file:\/\/(?:localhost)?/i, "");
    try {
      return realOf(decodeURIComponent(path));
    } catch {
      // A lone % in it: a folder's name as it is.
      return realOf(path);
    }
  });
  return places.every((p) => p !== undefined) ? places : undefined;
}
const projectsOf = (env: NodeJS.ProcessEnv) => {
  const dir = join(geminiOf(env), "config", "projects");
  try {
    return readdirSync(dir).filter((n) => n.endsWith(".json")).map((n) => join(dir, n));
  } catch {
    return [];
  }
};
/**
  Every list of rules the person's agy goes by: its settings', the app's global one, and those of the projects this folder is in. A
  project file that doesn't say where it is for, as far as Liner Code can tell, gives its asks and denials here too, which only tightens;
  its yeses it never gives.
*/
function grantsOf(env: NodeJS.ProcessEnv, cwd: string): Grants[] {
  const here = realOf(cwd);
  const projects = projectsOf(env).flatMap((file): Grants[] => {
    const project = settingsIn(file);
    const rules = (project.permissionGrants as { permissionGrants?: Grants } | null | undefined)?.permissionGrants ?? undefined;
    const places = placesOf(project);
    return !places ? [{ ask: rules?.ask, deny: rules?.deny }] : places.some((p) => inAny([p], here)) ? [rules] : [];
  });
  return [settingsIn(join(dataOf(env), "settings.json")).permissions as Grants, (settingsIn(join(geminiOf(env), "config", "config.json")).userSettings as { globalPermissionGrants?: Grants } | null | undefined)?.globalPermissionGrants, ...projects];
}
/** The files with rules of the person's that can't be read, by name, for them to be told that what these hold doesn't count here. */
export const unreadRules = (env: NodeJS.ProcessEnv) => [join(dataOf(env), "settings.json"), join(geminiOf(env), "config", "config.json"), ...projectsOf(env)].filter(unreadable).map((f) => relative(geminiOf(env), f));

/**
  Clears what sessions of the person's own ran on, of an engine that ended before its agys did: their servers' list is there, with what
  keys they put in it. As the engine starts, so it doesn't wait for a session on Antigravity CLI that may never come, and at each start of one.
*/
export function clearOwn(home: string | undefined) {
  const agy = join(home ?? tmpdir(), "agy");
  const root = join(agy, "own");
  // Never through a link, which would clear somewhere else.
  if (![agy, root].every((d) => lstatSync(d, { throwIfNoEntry: false })?.isDirectory())) return;
  for (const n of readdirSync(root)) if (!alive(Number(/^(\d+)-/.exec(n)?.[1]))) rmSync(join(root, n), { recursive: true, force: true });
}

/**
  Lays down what a session of the person's own runs on, and says how to start agy on it. agy can be told three folders apart: the one of
  its servers, hooks, plugins and grants (--gemini-dir), the one of its conversations and sign-ins (--app-data-dir) and the one of its
  settings and logs (--cli_dir_name), each found from the one before. The second is the person's own, so a conversation is one and the
  same here and in their terminal, with nothing of theirs moved or copied. The other two are Liner Code's, made anew at each start and
  gone with it: what the person lets agy do by itself isn't there; what holds it back is, with their MCP servers and their words to it.
  agy joins these paths as text, where ".." after a link would lead elsewhere, so each end is followed to its real place first.
*/
export function layOwn(o: Pick<OpenOptions, "home" | "cwd" | "env">): AgyLaid {
  const root = folder(join(folder(join(o.home ?? tmpdir(), "agy")), "own"));
  clearOwn(o.home);
  const dir = realpathSync(folder(join(root, `${process.pid}-${randomBytes(6).toString("hex")}`)));
  const [data, gemini, cli] = [realOf(dataOf(o.env)), join(dir, "gemini"), join(dir, "cli")];
  const [toData, toCli] = [relative(gemini, data), relative(data, cli)];
  if (resolve(gemini, toData) !== data || resolve(data, toCli) !== cli) throw new Error(`Liner Code can't point Antigravity CLI at ${data} from its own folder, so nothing was sent.`);
  for (const d of [gemini, join(gemini, "config"), cli]) folder(d);
  const own = settingsIn(join(data, "settings.json"));
  const grants = grantsOf(o.env, o.cwd);
  const all = (k: "ask" | "deny") => grants.flatMap((g) => strings(g?.[k]));
  const settings = { ...Object.fromEntries(KEPT.filter((k) => own[k] !== undefined).map((k) => [k, own[k]])), agentMode: "default", toolPermission: own.toolPermission === "strict" ? "strict" : "request-review", permissions: { allow: [], ask: [...new Set([...ASKED, ...all("ask")])], deny: [...new Set([...keptBack(data), ...all("deny")])] } };
  put(join(cli, "settings.json"), `${JSON.stringify(settings, null, 2)}\n`);
  // A copy, and as it is: agy may write to its own.
  const servers = join(geminiOf(o.env), "config", "mcp_config.json");
  put(join(gemini, "config", "mcp_config.json"), existsSync(servers) ? readFileSync(servers, "utf8") : '{"mcpServers":{}}\n');
  // Says that nothing is to be brought over from the person's folder: agy looks for older files of its own there where this is missing.
  put(join(gemini, "config", ".migrated"), "");
  for (const w of WORDS) if (existsSync(join(geminiOf(o.env), w))) symlinkSync(realOf(join(geminiOf(o.env), w)), join(gemini, w));
  for (const l of LISTS) if (existsSync(join(geminiOf(o.env), l))) put(join(gemini, l), listHere(realOf(join(geminiOf(o.env), l))));
  return { chat: false, own: { gemini, data, cli, had: readdirSync(join(gemini, "config")) }, dir, cwd: o.cwd, args: ["--gemini-dir", gemini, "--app-data-dir", toData, "--cli_dir_name", toCli] };
}
/** A list of the person's with every entry's path made whole, as it reads from its own folder; as it is where it isn't one agy reads. A list it inherits from is only found by a whole path (seen), so that stays as written. */
function listHere(file: string): string {
  const text = readFileSync(file, "utf8");
  const list = settingsIn(file);
  const whole = (e: unknown) => {
    const path = (e as { path?: unknown } | null)?.path;
    return typeof path === "string" && path && !isAbsolute(path) && !/^~(?:$|[\\/])/.test(path) ? { ...(e as object), path: resolve(dirname(file), path) } : e;
  };
  const parts = Object.entries(list).map(([k, v]) => [k, k === "entries" && Array.isArray(v) ? v.map(whole) : v]);
  return parts.length ? `${JSON.stringify(Object.fromEntries(parts), null, 2)}\n` : text;
}
/** Where agy keeps its conversations, for a session of the person's own or a bot's work. */
const conversations = ({ dir, own }: Pick<AgyLaid, "dir" | "own">) => own?.data ?? realOf(join(dir, "antigravity-cli"));
/** Where agy keeps its own notes on conversations (the plan of its plan mode, what its subagents hand it), one folder for each. */
export const agyNotes = (laid: Pick<AgyLaid, "dir" | "own">) => join(conversations(laid), "brain");
/** Whether a path is the settings agy refuses to touch by itself, which no level lets it at either (keptBack). */
export const agySettings = (laid: Pick<AgyLaid, "dir" | "own">, path: string) => inAny([realOf(join(conversations(laid), "settings.json"))], path);
/** Whether agy reads a place outside the project by itself, with nobody asked. */
export const agyReads = (laid: Pick<AgyLaid, "dir" | "own">, o: Pick<OpenOptions, "cwd" | "env">, path: string) =>
  !asksToRead(path) && inAny(readsByItself({ cwd: o.cwd, config: laid.own ? join(geminiOf(o.env), "config") : join(laid.dir, "config"), data: conversations(laid), home: o.env.HOME || homedir(), temp: o.env.TMPDIR || tmpdir() }), path);
/** The MCP server a tool is of (`<server>/<tool>`, or agy's own name for it, `mcp_<server>_<tool>`), and whose: the project's, the person's, or both have one of that name, where only agy knows which it runs. */
export function serverFrom(laid: Pick<AgyLaid, "own">, cwd: string, tool: string): { name: string; whose: "project" | "person" | "both" } | undefined {
  const named = (file: string) => Object.keys((settingsIn(file).mcpServers as object | null | undefined) ?? {});
  const theirs = laid.own ? named(join(laid.own.gemini, "config", "mcp_config.json")) : [];
  const projects = serverLists(cwd).flatMap(named);
  const name = tool.includes("/") ? tool.slice(0, tool.lastIndexOf("/")) : [...theirs, ...projects].filter((n) => tool.startsWith(`mcp_${n.replace(/[^\w-]/g, "_")}_`)).sort((a, b) => b.length - a.length)[0];
  if (name === undefined || (!theirs.includes(name) && !projects.includes(name))) return undefined;
  return { name, whose: !projects.includes(name) ? "person" : theirs.includes(name) ? "both" : "project" };
}
/** Whether the person's own agy lets a step through that it would ask about, a read too. */
export function loosened(env: NodeJS.ProcessEnv, cwd: string): boolean {
  const mode = settingsIn(join(dataOf(env), "settings.json")).toolPermission;
  return mode === "always-proceed" || mode === "proceed-in-sandbox" || grantsOf(env, cwd).flatMap((g) => strings(g?.allow)).length > 0;
}
/** Whether the person's own agy has something that doesn't count here, to be told of: a yes to steps, a hook or a plugin. */
export function setAside(env: NodeJS.ProcessEnv, cwd: string): boolean {
  const plugins = join(geminiOf(env), "config", "plugins");
  return loosened(env, cwd) || Object.keys(settingsIn(join(geminiOf(env), "config", "hooks.json"))).length > 0 || (existsSync(plugins) && readdirSync(plugins).length > 0);
}

/** Where agy writes each MCP server's tools as it starts one, by the server's name. */
const serversOf = (dir: string) => join(dir, "antigravity-cli", "mcp");

/**
  What agy says it runs with, before a word is sent: undefined where nothing speaks against the chat Liner Code laid down, "wait" while
  it hasn't said, else why nothing may be sent. No proof of what the model is given, which only agy-check.ts looks at. `commands`: what
  it listed, once it did. `server`: Liner Code's own, whose folder shows that agy runs on the folder it was given, with that folder's
  rules, and that the bot's tools came up.
*/
export function notHeld({ dir, chat, own: told }: Pick<AgyLaid, "dir" | "chat" | "own">, server: string, commands: readonly string[] | undefined): "wait" | { why: string; /** The conversation itself is in doubt, not only what runs beside it now. */ begun?: true } | undefined {
  // What agy leaves in each folder as it starts, before it opens a conversation, is what shows that it took it: its log beside its
  // settings, folders of its own beside its servers, and none for conversations in the folder it would have put them in untold.
  if (told) return readdirSync(told.cli).some((n) => n !== "settings.json") && readdirSync(join(told.gemini, "config")).some((n) => !told.had.includes(n)) && !existsSync(join(told.gemini, "antigravity-cli")) ? undefined : "wait";
  const servers = existsSync(serversOf(dir)) ? readdirSync(serversOf(dir)) : [];
  // A session of work has agy's own tools and what its project brings: only that agy runs on this folder's settings is asked of it.
  if (!chat) return servers.includes(server) ? undefined : "wait";
  const own = commands?.find((c) => OWN_AGENT.has(c.replace(/^\//, "")));
  if (own) return { begun: true, why: "Antigravity CLI started with its own tools instead of the bot's, so nothing was sent. Send your message again, or give the bot another model." };
  const other = servers.find((s) => s !== server && !RUNNING.get(dir)?.has(s));
  if (other) return { why: `Antigravity CLI started “${other}”, a server that isn't Liner Code's, in this bot's chat, so nothing was sent. Send your message again.` };
  return commands?.length && servers.includes(server) ? undefined : "wait";
}
export const CHANGED = "What keeps this bot to talking was changed as Antigravity CLI started, so nothing was sent. Send your message again.";

type Said = { name?: unknown; status?: unknown; rawInput?: unknown; rawOutput?: unknown };
/** A call agy turned down before it started: a tool it doesn't have, or arguments that tool doesn't take. */
export const neverRan = (call: Pick<Said, "status" | "rawOutput">) => call.status === "failed" && typeof call.rawOutput === "string" && /^(?:unknown tool: |invalid arguments:)/.test(call.rawOutput);

/**
  A call agy turned down by itself before it ran, by its own words for each way it does (each seen on 1.6.4): a tool or an input it doesn't
  take, a deny rule, a hook that says no, a place or a server it can't make out. Any other end of a step nobody asked about is one that ran.
*/
export const turnedDown = (call: Pick<Said, "status" | "rawOutput">) =>
  neverRan(call) || (call.status === "failed" && typeof call.rawOutput === "string" && /^(?:permission check failed for |tool call denied by |declaring permissions: |run_command: \w+ is required)/.test(call.rawOutput));

/** Whether a call that isn't one of the bot's tools did nothing and can't: one agy doesn't have here, or one of the three it always has (LEFT), on no other server than Liner Code's. */
export function didNothing(call: Said, server: string): boolean {
  if (neverRan(call)) return true;
  const on = (call.rawInput as { ServerName?: unknown } | null | undefined)?.ServerName;
  return LEFT.has(String(call.name)) && (on === undefined || on === server);
}
