/*
  Codex as only a model (OpenOptions.bare), for a stranger's words: a customer's message on Telegram (Runtime.apart). Seen on the
  real 0.179 and 0.180, each request read as a stand-in API got it (telegram-words' runs):

  - Its tools come with the model's own entry in Codex's catalog (apply_patch, the code mode that runs scripts, a clock, messages to
    the user), and no setting takes those away. So Codex is given its own catalog back with those fields empty.
  - It reads the person's AGENTS.md out of its home for every thread, and no setting stops it. On a Mac it runs behind the system's
    wall, which keeps that file from it and lets it start no other program; elsewhere a Codex home that has one isn't used.
  - Words with a skill's name in them ("$name") bring that skill's text in, whatever is switched off: the wall keeps every SKILL.md
    from it too, and Runtime.apart breaks such a name first.
  - Their MCP servers, memory, skills, plugins, hooks and `notify` are off for the thread, and what it says of the folder, the shell
    and the user is left out.
*/
import { closeSync, existsSync, mkdirSync, openSync, readSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { run, which, withCodexPath } from "../exec.ts";
import type { OpenOptions } from "./types.ts";

type Json = Record<string, unknown>;

/** What Codex's own words on being a coding agent are replaced by. Its first words, which a newer model is sent twice, so they stay this short. */
export const BARE_BASE = "You write one answer, from what you are given here alone.";

/** The fields of a model's entry that bring tools, as they stand for a model with none. */
const NO_TOOLS = { apply_patch_tool_type: null, experimental_supported_tools: [], tool_mode: null, supports_search_tool: false, shell_type: "disabled", multi_agent_version: null };

const OFF_FEATURES = ["shell_tool", "unified_exec", "view_image", "sleep_tool", "multi_agent", "goals", "memories", "apps", "plugins", "hooks", "image_generation", "tool_suggest", "code_mode", "code_mode_only", "code_mode_host", "shell_snapshot"];
/** Everything of the person's and of Codex's own that a setting can leave out, for the server and the thread alike. */
export const BARE_CONFIG: Json = {
  ...Object.fromEntries(OFF_FEATURES.map((f) => [`features.${f}`, false])),
  "agents.enabled": false,
  web_search: "disabled",
  "tools.update_plan.enabled": false,
  "tools.experimental_request_user_input.enabled": false,
  "memories.use_memories": false,
  "memories.generate_memories": false,
  "skills.include_instructions": false,
  project_doc_max_bytes: 0,
  include_apps_instructions: false,
  include_collaboration_mode_instructions: false,
  include_environment_context: false,
  include_permissions_instructions: false,
  notify: [],
};

/** Said where the Codex here can't be held to it, so nothing was asked of it. */
export const CODEX_CANT = "This Codex can't be kept from its own tools, so it isn't given a customer's words. Update Codex, or pick another model for this bot.";
export const CODEX_AGENTS_MD = "Codex reads the AGENTS.md in its own folder into everything, and it can't be kept out on this computer, so Codex isn't given a customer's words. Pick another model for this bot.";

const codexHome = (env: NodeJS.ProcessEnv) => env.CODEX_HOME || join(env.HOME || homedir(), ".codex");
const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};
/** Whether a program is a script, which starts another to do its work (Codex from npm: node, then its own binary). */
function isScript(file: string) {
  try {
    const fd = openSync(file, "r");
    try {
      const head = Buffer.alloc(2);
      readSync(fd, head, 0, 2, 0);
      return head.toString("latin1") === "#!";
    } finally {
      closeSync(fd);
    }
  } catch {
    return true;
  }
}
const quoted = (s: string) => `"${s.replace(/[\\"]/g, "\\$&")}"`;

/** Codex's catalog with no tool in it, as a file, by the program and its home. Read again after an hour, as a sign-in or an update changes it. */
const catalogs = new Map<string, { at: number; file: Promise<string> }>();
const CATALOG_MS = 3_600_000;
async function catalogFile(bin: string, env: NodeJS.ProcessEnv, home: string): Promise<string> {
  const key = `${real(bin)}\0${codexHome(env)}\0${home}`;
  const had = catalogs.get(key);
  if (had && Date.now() - had.at < CATALOG_MS) return had.file;
  const file = (async () => {
    const r = await run(bin, ["debug", "models"], { env, timeout: 20_000, maxBuffer: 64_000_000 });
    let models: Json[] = [];
    try {
      models = (JSON.parse(r.stdout) as { models: Json[] }).models;
    } catch {
      // not a catalog: said below
    }
    // One whose entries don't name these fields is another Codex than this was seen on, and would keep its tools.
    if (!Array.isArray(models) || !models.length || !models.every((m) => "experimental_supported_tools" in m && "apply_patch_tool_type" in m)) throw new Error(CODEX_CANT);
    const dir = join(home, "apart");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const at = join(dir, `codex-models-${Buffer.from(key).reduce((h, b) => (h * 31 + b) >>> 0, 7).toString(36)}.json`);
    writeFileSync(at, JSON.stringify({ models: models.map((m) => ({ ...m, ...NO_TOOLS })) }), { mode: 0o600 });
    return at;
  })();
  catalogs.set(key, { at: Date.now(), file });
  file.catch(() => catalogs.delete(key));
  return file;
}

/** The person's own instruction files in Codex's home that say anything. */
const ownWords = (env: NodeJS.ProcessEnv) => ["AGENTS.override.md", "AGENTS.md"].map((f) => join(codexHome(env), f)).filter((f) => (statSync(f, { throwIfNoEntry: false })?.size ?? 0) > 0);

/** What Codex's app server is started with for it: its settings, and on a Mac the command that puts the wall round it. */
export async function codexBare(o: Pick<OpenOptions, "env" | "home" | "cwd">): Promise<{ config: Json; wall: string[] }> {
  const bin = which("codex", o.env);
  if (!bin) throw new Error("Codex isn't installed.");
  const mac = process.platform === "darwin" && existsSync("/usr/bin/sandbox-exec");
  if (!mac && ownWords(o.env).length) throw new Error(CODEX_AGENTS_MD);
  const file = await catalogFile(bin, withCodexPath(bin, o.env), o.home ?? o.cwd);
  // Both ways a path can be spelled, as the wall knows a file by its real one: a link's own name, and what it points to.
  const kept = [...new Set(["AGENTS.override.md", "AGENTS.md"].flatMap((f) => [join(codexHome(o.env), f), join(real(codexHome(o.env)), f), real(join(codexHome(o.env), f))]))];
  const self = [...new Set([bin, real(bin)])];
  const alone = isScript(real(bin)) ? [] : ["(deny process-exec*)", ...self.map((f) => `(allow process-exec* (literal ${quoted(f)}))`)];
  const rules = ["(version 1)", "(allow default)", ...kept.map((f) => `(deny file-read* (literal ${quoted(f)}))`), '(deny file-read* (regex #"/SKILL\\.md$"))', ...alone].join("");
  return { config: { ...BARE_CONFIG, model_catalog_json: file }, wall: mac ? ["/usr/bin/sandbox-exec", "-p", rules] : [] };
}

/** What a bot's chat leaves out of Codex, which would give it more than the bot's own tools: apps signed in to in ChatGPT, plugins, and Codex's own memory. */
export const CHAT_CONFIG: Json = Object.fromEntries(["apps", "plugins", "memories"].map((f) => [`features.${f}`, false]));

/**
  The servers of a bot's chat: Liner Code's own (codexMcp's settings, `mcp_servers.<name>.<key>`), and each of the person's off by name
  (serversOff). As one table: a server's name may have a dot in it, which such a key can't say (Codex takes what follows it for the
  next key), and of a table and keys side by side the later would take the other's place.
*/
export function chatServers(own: Json, config: unknown): Json {
  const servers: Record<string, Json> = { ...(serversOff(config).mcp_servers as Record<string, Json> | undefined) };
  // Its own replaces one of the person's by the same name.
  for (const k of Object.keys(own)) delete servers[k.split(".")[1]];
  for (const [k, v] of Object.entries(own)) {
    const [, name, key] = k.split(".");
    servers[name] = { ...servers[name], [key]: v };
  }
  return { mcp_servers: servers };
}

/** The person's MCP servers, off by name, as Codex says it has them (its config/read): a thread's settings can only be added to theirs. */
export const serversOff = (config: unknown): Json => {
  const servers = (config as { mcp_servers?: unknown } | undefined)?.mcp_servers;
  const names = servers && typeof servers === "object" ? Object.keys(servers) : [];
  return names.length ? { mcp_servers: Object.fromEntries(names.map((n) => [n, { enabled: false }])) } : {};
};
