/*
  A project's own Claude settings that run things by themselves: the hooks in its .claude/settings.json and
  .claude/settings.local.json, the plugins those turn on, and the servers in its .mcp.json. Claude Code started by the SDK
  treats every folder as trusted: it runs a project's hooks, and starts every server its .mcp.json names, without asking
  anyone. A cloned repo could carry all of them. So below Full access, in a folder the person
  hasn't trusted in Liner Code, they're held back (holdSettings), and the person is asked once whether to trust the folder.

  Held back, and nothing else: CLAUDE.md, the project's permission rules, skills, agents and commands load as they always do.
  Claude Code has no switch for one settings file's hooks, only for all hooks at once (disableAllHooks) or for the whole
  project settings file with CLAUDE.md and the rules in it (settingSources), so where the project defines hooks, all hooks
  are off: the person's own and their plugins' too, until they trust the folder. Its .mcp.json servers are each refused by
  name (disabledMcpjsonServers), which leaves the person's own servers be, and the plugins it turns on are turned off for the
  session (enabledPlugins set false in flag settings, which outrank both files). CLAUDE_CODE_IGNORE_PERSISTED_TRUST would hold
  neither: a session without a person (the SDK's) runs hooks whatever the folder's trust, and the variable drops other things instead:
  the project's allow rules and extra folders among them.

  The folders the person trusted are kept in ~/.liner-code/claude-trust.json (LINER_HOME moves it), readable only by them.
*/
import { chmodSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { writeAtomic } from "../atomic.ts";

/**
  What a folder's own Claude settings would run by themselves: the hook events its settings name, its .mcp.json servers, the
  plugins its settings turn on (their hooks and servers), and its settings files that don't read as JSON, which might hold
  hooks Claude Code reads where this can't.
*/
export type ProjectHolds = { hooks: string[]; servers: string[]; plugins: string[]; unreadable: string[] };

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
  return { hooks, servers, plugins, unreadable: off ? [] : files.filter((f) => !f.settings).map((f) => f.name.split(/[\\/]/).join("/")) };
}

/** Whether there's anything in `h` to hold back. */
export const holdsAny = (h: ProjectHolds) => h.hooks.length > 0 || h.servers.length > 0 || h.plugins.length > 0 || h.unreadable.length > 0;

/** Whether the person trusted `cwd`'s own Claude settings in Liner Code. */
export function trusted(cwd: string) {
  const folders = readJson(fileOf(home()))?.folders;
  return Array.isArray(folders) && folders.includes(keyOf(cwd));
}

/** Keeps `cwd` as a folder whose own Claude settings the person trusts. */
export function trust(cwd: string) {
  const file = fileOf(home());
  const was = readJson(file)?.folders;
  const folders = [...new Set([...(Array.isArray(was) ? was.filter((x): x is string => typeof x === "string") : []), keyOf(cwd)])];
  writeAtomic(file, JSON.stringify({ folders }, null, 2), { mkdir: true });
  try {
    // Which folders you trust is yours alone to read.
    chmodSync(file, 0o600);
  } catch {}
}

/**
  The flag settings that hold `h` back in a Claude Code session: all hooks off, its .mcp.json servers refused by name, and the
  plugins it turns on turned off (flag settings outrank the project's and the local file's, so false wins there).
*/
export function holdSettings(h: ProjectHolds): { disableAllHooks?: true; disabledMcpjsonServers?: string[]; enabledPlugins?: Record<string, false> } {
  return {
    ...(h.hooks.length || h.unreadable.length ? { disableAllHooks: true as const } : {}),
    ...(h.servers.length ? { disabledMcpjsonServers: h.servers } : {}),
    ...(h.plugins.length ? { enabledPlugins: Object.fromEntries(h.plugins.map((p) => [p, false as const])) } : {}),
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
  ].filter(Boolean);
  const what = list(parts);
  const own = h.hooks.length || h.unreadable.length ? " Your own hooks are off here too meanwhile: Claude Code can only turn hooks off all together." : "";
  return { what, own };
}
