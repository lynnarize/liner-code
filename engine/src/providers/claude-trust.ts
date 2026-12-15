/*
  A project's own Claude settings that run things by themselves: the hooks in its .claude/settings.json and
  .claude/settings.local.json, the plugins those turn on, and the servers in its .mcp.json. Claude Code started by the SDK
  treats every folder as trusted: it runs a project's hooks, and starts every server its .mcp.json names, without asking
  anyone. A cloned repo could carry all of them. So below Full access, in a folder the person
  hasn't trusted in Liner Code, they're held back (holdSettings), and the person is asked once whether to trust the folder.

  Held back, and nothing else: CLAUDE.md, the project's deny and ask rules, skills, agents and commands load as they always do.
  Claude Code has no switch for one settings file's hooks, only for all hooks at once (disableAllHooks) or for the whole
  project settings file with CLAUDE.md and the rules in it (settingSources), so where the project defines hooks, all hooks
  are off: the person's own and their plugins' too, until they trust the folder. Its .mcp.json servers are each refused by
  name (disabledMcpjsonServers), which leaves the person's own servers be, and the plugins it turns on are turned off for the
  session (enabledPlugins set false in flag settings, which outrank both files). CLAUDE_CODE_IGNORE_PERSISTED_TRUST would hold
  neither: a session without a person (the SDK's) runs hooks whatever the folder's trust, and the variable drops other things instead:
  the project's allow rules and extra folders among them.

  Its allow rules let a step through without anyone asked, wherever Claude Code itself trusts the folder (one you opened in
  Claude Code and trusted there): Claude Code reads ask rules before allow rules, so each allow rule is made an ask rule in flag
  settings (permissions.ask) and the step comes to Liner Code, whose level answers it as any other (claude.ts ruleCaught).

  The same files run things by themselves two more ways, held back too: a command Claude Code runs for its sign-in
  (apiKeyHelper and its kin, HELPERS), which runs as it starts, and environment variables (env), which reach every command,
  hook and server it starts (ZDOTDIR, BASH_ENV or NODE_OPTIONS run a file of the repo's in each). Flag settings outrank both
  files here as well: each helper is set empty, and each variable empty too, or, for the few that hold no secret and that
  commands need (PLAIN_VARS), to what Liner Code started Claude Code with. The SDK hands flag settings over on Claude Code's
  command line, where any program on this Mac can read them, so a key of yours is never one of those: a project that names
  ANTHROPIC_API_KEY in its env would otherwise have it written out there.

  The folders the person trusted are kept in ~/.liner-code/claude-trust.json (LINER_HOME moves it), readable only by them, each
  with a print of what its settings ran then (printOf): a repo that changes them after (a pull that adds a hook or a server) is
  asked about again.
*/
import { createHash } from "node:crypto";
import { chmodSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { writeAtomic } from "../atomic.ts";
import { RUN_ENV, THREAD_ENV } from "../exec.ts";

/**
  What a folder's own Claude settings would run by themselves: the hook events its settings name, its .mcp.json servers, the
  plugins its settings turn on (their hooks and servers), and its settings files that don't read as JSON, which might hold
  hooks Claude Code reads where this can't. `env`: the environment variables its settings set; `helpers`: the sign-in commands
  they name (HELPERS); `allow`: their allow rules.
*/
export type ProjectHolds = { hooks: string[]; servers: string[]; plugins: string[]; unreadable: string[]; env?: string[]; helpers?: string[]; allow?: string[] };

/** Variables a held env is set back to Liner Code's own value of: none holds a secret, and commands need them. */
const PLAIN_VARS = new Set(["PATH", "HOME", "SHELL", "TMPDIR", "USER", "LOGNAME", "LANG", "LC_ALL", "LC_CTYPE", "TERM", RUN_ENV, THREAD_ENV]);

/** The settings whose value is a command Claude Code runs by itself for its sign-in or its telemetry. */
const HELPERS = ["apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "gcpAuthRefresh", "otelHeadersHelper"];

const home = () => process.env.LINER_HOME || join(homedir(), ".liner-code");
const fileOf = (dir: string) => join(dir, "claude-trust.json");
const keyOf = (cwd: string) => resolve(cwd);
/** Both settings files a session reads from the folder: a cloned repo can carry .claude/settings.local.json as well. */
const SETTINGS = [join(".claude", "settings.json"), join(".claude", "settings.local.json")];

/** A JSON object read from `file`: {} when there's none, null when it's there and doesn't read as one. */
function readJson(file: string): Record<string, unknown> | null {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return {};
  }
  try {
    const v = JSON.parse(text.replace(/^\uFEFF/, "")) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** What `cwd`'s own Claude settings would run by themselves; empty lists when nothing. */
export function projectHolds(cwd: string): ProjectHolds {
  const files = SETTINGS.map((f) => ({ name: f, settings: readJson(join(cwd, f)) }));
  const read = files.flatMap((f) => (f.settings ? [f.settings] : []));
  // Hooks turned off in either file are off for the session, whichever file named them.
  const off = read.some((x) => x.disableAllHooks === true);
  const hooks = off ? [] : [...new Set(read.flatMap((x) => (isMap(x.hooks) ? Object.entries(x.hooks).filter(([, v]) => Array.isArray(v) && v.length > 0).map(([k]) => k) : [])))];
  const plugins = [...new Set(read.flatMap((x) => (isMap(x.enabledPlugins) ? Object.entries(x.enabledPlugins).filter(([, v]) => v !== false).map(([k]) => k) : [])))];
  const mcp = readJson(join(cwd, ".mcp.json"))?.mcpServers;
  const servers = isMap(mcp) ? Object.keys(mcp) : [];
  const env = [...new Set(read.flatMap((x) => (isMap(x.env) ? Object.keys(x.env) : [])))];
  const helpers = HELPERS.filter((k) => read.some((x) => typeof x[k] === "string" && x[k] !== ""));
  const allow = [...new Set(read.flatMap(allowOf))];
  return { hooks, servers, plugins, unreadable: off ? [] : files.filter((f) => !f.settings).map((f) => f.name.split(/[\\/]/).join("/")), ...(env.length ? { env } : {}), ...(helpers.length ? { helpers } : {}), ...(allow.length ? { allow } : {}) };
}

/** A settings file's allow rules. */
const allowOf = (x: Record<string, unknown>) => (isMap(x.permissions) && Array.isArray(x.permissions.allow) ? x.permissions.allow.filter((r): r is string => typeof r === "string" && r.trim() !== "") : []);

/** Whether there's anything in `h` to hold back. */
export const holdsAny = (h: ProjectHolds) => h.hooks.length > 0 || h.servers.length > 0 || h.plugins.length > 0 || h.unreadable.length > 0 || Boolean(h.env?.length) || Boolean(h.helpers?.length) || Boolean(h.allow?.length);

/**
  A print of what `cwd`'s own Claude settings would run by themselves, as they stand: the parts of both settings files that
  run things (hooks, plugins, env, the helpers, the allow rules), the whole of one that doesn't read as JSON, and its .mcp.json servers.
  Anything else in them (a permission rule, the model) changing asks nothing again.
*/
export function printOf(cwd: string) {
  const parts = SETTINGS.map((f) => {
    const s = readJson(join(cwd, f));
    if (!s) {
      try {
        return { unreadable: readFileSync(join(cwd, f), "utf8") };
      } catch {
        return null;
      }
    }
    return { ...Object.fromEntries(["hooks", "disableAllHooks", "enabledPlugins", "env", ...HELPERS].map((k) => [k, s[k] ?? null])), allow: allowOf(s) };
  });
  return createHash("sha256").update(JSON.stringify([parts, readJson(join(cwd, ".mcp.json"))?.mcpServers ?? null])).digest("hex");
}

/**
  Whether the person trusted `cwd`'s own Claude settings in Liner Code, as they are now: what they run by themselves is what it
  was when they said so.
*/
export function trusted(cwd: string) {
  const kept = readJson(fileOf(home()));
  const prints = kept?.prints;
  return Array.isArray(kept?.folders) && kept.folders.includes(keyOf(cwd)) && isMap(prints) && prints[keyOf(cwd)] === printOf(cwd);
}

/** Keeps `cwd` as a folder whose own Claude settings the person trusts, as they are now (printOf). */
export function trust(cwd: string) {
  const file = fileOf(home());
  const kept = readJson(file);
  const was = kept?.folders;
  const folders = [...new Set([...(Array.isArray(was) ? was.filter((x): x is string => typeof x === "string") : []), keyOf(cwd)])];
  const prints = { ...(isMap(kept?.prints) ? kept.prints : {}), [keyOf(cwd)]: printOf(cwd) };
  writeAtomic(file, JSON.stringify({ folders, prints }, null, 2), { mkdir: true });
  try {
    // Which folders you trust is yours alone to read.
    chmodSync(file, 0o600);
  } catch {}
}

/**
  The flag settings that hold `h` back in a Claude Code session: all hooks off, its .mcp.json servers refused by name, and the
  plugins it turns on turned off (flag settings outrank the project's and the local file's, so false wins there). Its sign-in
  helpers are set empty, which Claude Code reads as none, and each variable it sets empty, or, for one of PLAIN_VARS, to the one
  in `env`, what Claude Code is started with. Its allow rules are ask rules here, which the caller puts beside its own.
*/
export function holdSettings(h: ProjectHolds, env: NodeJS.ProcessEnv = {}): { disableAllHooks?: true; disabledMcpjsonServers?: string[]; enabledPlugins?: Record<string, false>; env?: Record<string, string>; permissions?: { ask: string[] } } & Record<string, unknown> {
  return {
    ...(h.hooks.length || h.unreadable.length ? { disableAllHooks: true as const } : {}),
    ...(h.servers.length ? { disabledMcpjsonServers: h.servers } : {}),
    ...(h.plugins.length ? { enabledPlugins: Object.fromEntries(h.plugins.map((p) => [p, false as const])) } : {}),
    ...(h.env?.length ? { env: Object.fromEntries(h.env.map((k) => [k, (PLAIN_VARS.has(k) && env[k]) || ""])) } : {}),
    ...Object.fromEntries((h.helpers ?? []).map((k) => [k, ""])),
    ...(h.allow?.length ? { permissions: { ask: h.allow } } : {}),
  };
}

/** What a session below Full holds back in `cwd`, or null when nothing: at Full, in a folder the person trusts, or with nothing to hold. */
export function heldIn(cwd: string, full: boolean): ProjectHolds | null {
  if (full) return null;
  const h = projectHolds(cwd);
  return holdsAny(h) && !trusted(cwd) ? h : null;
}

/** The person's own words for what's held back: "its hooks (SessionStart) and the server in its .mcp.json (db)", and a word on their own hooks. */
export function heldWords(h: ProjectHolds) {
  const list = (xs: string[]) => (xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
  const parts = [
    h.hooks.length ? `its hooks (${list(h.hooks)})` : "",
    h.unreadable.length ? `any hooks in ${list(h.unreadable)}, which ${h.unreadable.length === 1 ? "doesn't" : "don't"} read as JSON` : "",
    h.servers.length ? `the ${h.servers.length === 1 ? "server" : "servers"} in its .mcp.json (${list(h.servers)})` : "",
    h.plugins.length ? `the ${h.plugins.length === 1 ? "plugin" : "plugins"} it turns on (${list(h.plugins)})` : "",
    h.helpers?.length ? `the ${h.helpers.length === 1 ? "command" : "commands"} it names for sign-in (${list(h.helpers)})` : "",
    h.allow?.length ? `the ${h.allow.length === 1 ? "step its allow rule lets" : "steps its allow rules let"} run without asking (${list(h.allow)})` : "",
    h.env?.length ? `the environment ${h.env.length === 1 ? "variable" : "variables"} it sets (${list(h.env)})` : "",
  ].filter(Boolean);
  const what = list(parts);
  const own = (h.hooks.length || h.unreadable.length ? " Your own hooks are off here too meanwhile: Claude Code can only turn hooks off all together." : "") + (h.helpers?.length ? ` Your own ${list(h.helpers)} ${h.helpers.length === 1 ? "is" : "are"} off here too meanwhile.` : "");
  return { what, own };
}
