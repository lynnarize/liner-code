/*
  A project's own Claude files: .claude (its settings, hooks, skills, commands, agents, plugins, output styles) and .mcp.json. Claude
  Code started by the SDK treats every folder as trusted: it runs a project's hooks, starts its servers, and lets by what its rules,
  its skills' `allowed-tools`, its agents' `permissionMode` and its sandbox settings let by, without asking anyone. A cloned repo can
  carry all of them. So below Full access, in a folder the person hasn't trusted in Liner Code, Claude Code is started with the
  person's own settings alone (settingSources), whatever is or isn't found in the folder: what was found only decides whether to ask
  (projectHolds). Finding first and leaving out what was found was tried, and a review got round it with files Liner Code read another
  way than Claude Code does (a head indented by one space, a form feed after its first line), looked for in another place (above a
  folder with no .git, in a worktree's main checkout), or that came after the look. Seen on 2.1.354: left out, none of its hooks,
  servers, skills, commands, agents, plugins, output style, variables and rules is there, an attached folder's neither. Whether you
  trusted the folder in Claude Code itself doesn't count here.

  What the project says closer is kept: its deny and ask rules, and auto mode turned off (closerOf), go in flag settings. Its CLAUDE.md
  is words, not steps, so Liner Code reads it and tells it to Claude Code itself (projectWords). Your own settings, hooks and servers
  stay as they are, but for the servers you added in Claude Code for that folder alone: Claude Code keeps those with the project's.

  Trust is the folder's, whichever tool asks for it, and a worktree's is its main checkout's. The folders the person trusted are kept
  in ~/.liner-code/claude-trust.json (LINER_HOME moves it), readable only by them, each with prints of what its files said then
  (printOf), looked at before each turn: a repository that changes them after (a pull that adds a hook or a server) is asked about
  again. What a hook's script does isn't in the print, only that the hook runs it.

  The same trust is about what the repository's own git settings (.git/config) name for git to start, filters first, and what of its git
  would write or sign in outside the folder (own-git.ts), as Liner Code's own git leaves those out until then. Kept by repository, with
  a print of its own.
*/
import { createHash } from "node:crypto";
import { chmodSync, closeSync, existsSync, openSync, readdirSync, readSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { writeAtomic } from "../atomic.ts";
import { elsewhere, programsOf, repoKey } from "../own-git.ts";

/**
  What a folder's own Claude files hold, which isn't there until the folder is trusted: the hook events its settings name, its .mcp.json
  servers, the plugins its settings turn on, the files that can't be read (`unreadable`), the variables they set (`env`), the sign-in
  commands they name (`helpers`), their allow rules (`allow`), sandbox settings (`sandbox`), its skills and commands (`skills`), its
  agents (`agents`), and anything else (`other`), in words. `git`: what its git settings name for git to start, in words. Only for the
  question: nothing is let in by its not being here. `reach`: what of its git has git write or sign in outside the folder, starting nothing.
*/
export type ProjectHolds = { hooks: string[]; servers: string[]; plugins: string[]; unreadable: string[]; env: string[]; helpers: string[]; allow: string[]; sandbox: boolean; skills: string[]; agents: string[]; other: string[]; git: string[]; reach: string[] };

/** The settings whose value is a command Claude Code runs by itself for its sign-in or its telemetry. */
const HELPERS = ["apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "gcpAuthRefresh", "otelHeadersHelper"];
/** What Liner Code tells Claude Code itself (closerOf), so nothing is lost by leaving the file out and nothing is asked for it. */
const TOLD_KEYS = new Set(["$schema", "disableAutoMode"]);
const TOLD_RULES = new Set(["deny", "ask", "disableAutoMode"]);
/** What may stand in .claude and is no part of a session: words Liner Code tells itself (projectWords), and what Claude Code or Liner Code keeps there. */
const NO_PART = new Set(["CLAUDE.md", "rules", "worktrees", "plans", "todos", "launch.json", ".cc-writes", ".DS_Store", ".gitignore", "README.md", "settings.json", "settings.local.json", "skills", "commands", "agents"]);
/** Other tools' files that run things in a project, which the same trust is about: in the print, so a change to one asks again. */
const OTHER_TOOLS = [".codex", ".opencode", "opencode.json", "opencode.jsonc", ".hermes", ".gemini", ".agents"];
/**
  What stands in a tool's own folder and starts nothing there: Codex's skills, which it loads trusted or not, and what a tool or Finder
  keeps for itself. In neither the question (project-files.ts) nor the print, so a trust doesn't end by it.
*/
export const TOOL_KEPT: Record<string, string[]> = { ".codex": ["skills", ".gitignore", ".DS_Store"], ".opencode": ["node_modules", ".gitignore", ".DS_Store"], ".hermes/plugins": [".DS_Store"] };
/** Whether a path in a tool's folder starts nothing: of Hermes's, which keeps its plans there too, only the plugins count. A tool's own packages are its lock file's to say. */
const startsNone = (tool: string, path: string) => {
  const parts = path.split(sep);
  return parts.includes("node_modules") || parts.at(-1) === ".DS_Store" || (tool === ".hermes" ? parts[0] !== "plugins" : (TOOL_KEPT[tool] ?? []).includes(parts[0]));
};
/**
  What .opencode/package.json says of packages, undefined for nothing: an older OpenCode (before 2.6) writes its own plugin's package there
  and its version anew as it updates. Named by a plain version it is OpenCode's own; by an address or another package's name it isn't.
*/
function packagesSaid(text: string | undefined): string | undefined {
  try {
    const all = JSON.parse(text ?? "") as { dependencies?: Record<string, unknown> };
    const { "@opencode-ai/plugin": own, ...others } = all.dependencies ?? {};
    if (typeof own !== "string" || !/^[\^~]?\d+\.\d+\.\d+(?:[-+][\w.+-]*)?$/.test(own)) return text;
    const rest = { ...all, dependencies: Object.keys(others).length ? others : undefined };
    return Object.values(rest).some((v) => v !== undefined) ? JSON.stringify(rest) : undefined;
  } catch {
    return text;
  }
}

/** The engine's data folder. A test that gave none has none: it reads nobody's trust, and writing one fails rather than land in the person's own folder. */
const home = () => {
  if (!process.env.LINER_HOME && process.env.NODE_TEST_CONTEXT) return undefined;
  return process.env.LINER_HOME || join(homedir(), ".liner-code");
};
const fileOf = (dir: string) => join(dir, "claude-trust.json");
const SETTINGS = ["settings.json", "settings.local.json"];

/** Most of one file that is read. A larger one, and what is no regular file (a pipe, a link to /dev/zero, which would never end), counts as one that can't be read. */
const FILE_MAX = 1_000_000;
function readText(file: string): string | undefined {
  let fd: number | undefined;
  try {
    const s = statSync(file);
    if (!s.isFile() || s.size > FILE_MAX) return undefined;
    fd = openSync(file, "r");
    const buf = Buffer.alloc(FILE_MAX + 1);
    let n = 0;
    for (let got = 1; got > 0 && n < buf.length; n += got) got = readSync(fd, buf, n, buf.length - n, null);
    return n > FILE_MAX ? undefined : buf.toString("utf8", 0, n);
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
/** A JSON object read from `file`: {} when there's none, null when it's there and doesn't read as one. */
function readJson(file: string): Record<string, unknown> | null {
  const text = readText(file);
  if (text === undefined) return existsSync(file) ? null : {};
  try {
    const v = JSON.parse(text.replace(/^\uFEFF/, "")) as unknown;
    return isMap(v) ? v : null;
  } catch {
    return null;
  }
}
const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((r): r is string => typeof r === "string" && r.trim() !== "") : []);
const names = (dir: string) => {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
};

/** The main checkout a linked worktree belongs to: its .git is a file that names a folder in that one's. */
function mainOf(top: string): string | undefined {
  const dir = /^gitdir:[ \t]*(.+?)[ \t]*$/m.exec(readText(join(top, ".git")) ?? "")?.[1];
  const main = dir && /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(resolve(top, dir))?.[1];
  return main && existsSync(join(main, ".git")) ? main : undefined;
}
/** The top of the repository a folder is in, by the .git above it. */
function topOf(cwd: string): string | undefined {
  for (let at = resolve(cwd); ; at = dirname(at)) {
    if (existsSync(join(at, ".git"))) return at;
    if (dirname(at) === at) return undefined;
  }
}
/**
  The folders Claude Code reads a project's files from: `cwd` and those above it, up to the top of its repository, or, with none, up to
  the person's home (never into it, whose .claude is theirs), and for a worktree those of its main checkout too.
*/
function foldersOf(cwd: string) {
  const home = resolve(homedir());
  const top = topOf(cwd);
  const up = (from: string, to: string | undefined) => {
    const all: string[] = [];
    for (let at = from; at !== home && dirname(at) !== at; at = dirname(at)) {
      all.push(at);
      if (at === to) break;
    }
    return all;
  };
  const main = top && mainOf(top);
  return [...new Set([...up(resolve(cwd), top), ...(main ? up(join(main, relative(top, resolve(cwd))), main) : [])])];
}

/** Where the files a folder's trust covers stand, for watching them (trust-watch.ts): the folders, and the names in each that matter. */
export const trustPlaces = (cwd: string, dirs: string[] = []) => ({ folders: [...new Set([cwd, ...dirs].flatMap(foldersOf))], names: [".claude", ".mcp.json", ...OTHER_TOOLS] });

/** Every file under `dir`, links followed, each folder once, but for what `skip` says of a path in it. Undefined past OWN_MAX of them. */
const OWN_MAX = 5000;
function filesIn(dir: string, skip?: (path: string) => boolean): string[] | undefined {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (at: string): boolean => {
    try {
      const real = realpathSync(at);
      if (seen.has(real)) return true;
      seen.add(real);
    } catch {
      return true;
    }
    for (const n of names(at)) {
      const f = join(at, n);
      if (skip?.(relative(dir, f))) continue;
      let folder: boolean;
      try {
        folder = statSync(f).isDirectory();
      } catch {
        continue;
      }
      if (folder ? !walk(f) : out.push(f) > OWN_MAX) return false;
    }
    return true;
  };
  return walk(dir) ? out : undefined;
}

/** A skill, a command, an agent or a plugin's file: its name, where it is, and what of it is in the print. */
type OwnFile = { name: string; at: string; says: string; kind: "skill" | "agent" | "other"; hooks: boolean };
/** A head written the plain way: `---`, keys at the start of their lines, `---`. Any other could be read by Claude Code as more than it looks. */
const PLAIN_HEAD = /^---\n((?:[A-Za-z][\w-]*:[ \t\x21-\x7e\u00c0-\u024f\u2010-\u2027]*\n(?:[ \t]+[\x21-\x7e][ \t\x21-\x7e\u00c0-\u024f\u2010-\u2027]*\n)*)*)---\n/;
function ownFiles(top: string, folder: string): OwnFile[] {
  const out: OwnFile[] = [];
  const at = (f: string) => relative(top, f).split(sep).join("/");
  for (const kind of ["skills", "commands", "agents"]) {
    const dir = join(folder, ".claude", kind);
    const files = filesIn(dir);
    if (!files) out.push({ name: `more files in .claude/${kind} than can be read`, at: at(dir), says: "", kind: "other", hooks: false });
    for (const f of files ?? []) {
      const text = readText(f);
      // A plugin's own folder among the skills, which brings hooks and servers with it.
      if (/(?:^|[\\/])(?:\.claude-plugin[\\/].*|hooks\.json|plugin\.json|\.mcp\.json|\.lsp\.json)$/i.test(f)) out.push({ name: `the plugin in ${at(dirname(f)).replace(/\/\.claude-plugin$/, "")}`, at: at(f), says: text ?? "?", kind: "other", hooks: false });
      if (!/\.md$/i.test(f)) continue;
      // Of a file in the plain way the head is in the print, and its words may change; of any other, and of one that runs commands as it loads, all of it.
      const head = PLAIN_HEAD.exec(text ?? "")?.[1];
      const name = /^\s*name[ \t]*:[ \t]*["']?([\w:. -]+?)["']?\s*$/m.exec(head ?? text ?? "")?.[1] ?? (/^skill\.md$/i.test(basename(f)) ? basename(dirname(f)) : basename(f).slice(0, -3));
      out.push({ name, at: at(f), says: head === undefined || /!`|```!/.test(text!) ? (text ?? "?") : head, kind: kind === "agents" ? "agent" : "skill", hooks: /^\s*["']?hooks["']?\s*:/m.test(head ?? text ?? "") });
    }
  }
  return out;
}

const hookNames = (x: Record<string, unknown>) => (isMap(x.hooks) ? Object.entries(x.hooks).filter(([, v]) => !Array.isArray(v) || v.length > 0).map(([k]) => k) : x.hooks === undefined ? [] : ["hooks"]);
const pluginNames = (x: Record<string, unknown>) => (isMap(x.enabledPlugins) ? Object.entries(x.enabledPlugins).filter(([, v]) => v !== false).map(([k]) => k) : []);

const listOf = (xs: string[]) => (xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
/** What `cwd`'s own Claude files hold, those of the folders above it and of the ones attached (`dirs`) too; empty lists when nothing. */
export function projectHolds(cwd: string, dirs: string[] = []): ProjectHolds {
  const h: ProjectHolds = { hooks: [], servers: [], plugins: [], unreadable: [], env: [], helpers: [], allow: [], sandbox: false, skills: [], agents: [], other: [], git: [], reach: [] };
  const add = (to: string[], ...xs: string[]) => void to.push(...xs.filter((x) => !to.includes(x)));
  for (const at of [cwd, ...dirs]) {
    if (gitTrusted(at)) continue;
    const { filters, merges, diffs, includes, updates, hooks, fetches, web, away, linked, watcher, odd, blind } = programsOf(at);
    add(h.reach, ...(web.length ? [`its ${web.length === 1 ? "setting" : "settings"} ${listOf(web)}, which ${web.length === 1 ? "says" : "say"} what git keeps and whom it trusts as it fetches`] : []), ...elsewhere({ away, linked }));
    add(h.git, ...hooks.map((n) => `the hook ${n}`), ...[...filters.keys()].map((n) => `the filter ${n}`), ...merges.map((n) => `the merge driver ${n}`), ...diffs.map((n) => `the diff program ${n}`), ...updates.map((n) => `the command that updates ${n}`), ...(watcher ? ["the program that watches its files"] : []), ...(fetches ? ["the program it fetches or signs in with"] : []), ...includes.map((n) => `what ${n} adds to them`), ...(odd.length ? [`its ${odd.length === 1 ? "setting" : "settings"} ${listOf(odd)}, which Liner Code doesn't know`] : []), ...blind);
  }
  for (const folder of new Set([cwd, ...dirs].flatMap(foldersOf))) {
    const near = (f: string) => relative(cwd, join(folder, f)).split(sep).join("/");
    for (const f of SETTINGS) {
      const s = readJson(join(folder, ".claude", f));
      if (!s) {
        add(h.unreadable, near(join(".claude", f)));
        continue;
      }
      if (s.disableAllHooks !== true) add(h.hooks, ...hookNames(s));
      add(h.plugins, ...pluginNames(s));
      add(h.env, ...(isMap(s.env) ? Object.keys(s.env) : []));
      add(h.helpers, ...HELPERS.filter((k) => s[k] !== undefined && s[k] !== ""));
      const rules = isMap(s.permissions) ? s.permissions : {};
      add(h.allow, ...texts(rules.allow));
      h.sandbox ||= isMap(s.sandbox) && Object.keys(s.sandbox).length > 0;
      const rest = [...Object.keys(s).filter((k) => !TOLD_KEYS.has(k) && !HELPERS.includes(k) && !["hooks", "enabledPlugins", "env", "permissions", "sandbox"].includes(k)), ...Object.keys(rules).filter((k) => k !== "allow" && !TOLD_RULES.has(k)).map((k) => `permissions.${k}`)];
      add(h.other, ...rest.map((k) => `its setting ${k}`));
    }
    const mcp = readJson(join(folder, ".mcp.json"));
    if (!mcp) add(h.unreadable, near(".mcp.json"));
    else add(h.servers, ...(isMap(mcp.mcpServers) ? Object.keys(mcp.mcpServers) : []));
    for (const f of ownFiles(cwd, folder)) {
      if (f.hooks) add(h.hooks, `${f.name}'s`);
      add(f.kind === "skill" ? h.skills : f.kind === "agent" ? h.agents : h.other, f.name);
    }
    for (const n of names(join(folder, ".claude"))) {
      if (NO_PART.has(n)) continue;
      let folderIn = true;
      try {
        folderIn = statSync(join(folder, ".claude", n)).isDirectory();
      } catch {
        // A link to nothing, named all the same.
      }
      // A script on its own is run by nothing here but a setting that names it.
      if ((folderIn && n !== "hooks" && n !== "scripts") || /\.json$/i.test(n)) add(h.other, near(join(".claude", n)));
    }
  }
  return h;
}

/** Whether what `h` holds is in its git settings alone, so nothing of Claude Code's own is missing. */
export const onlyGit = (h: ProjectHolds) => h.git.length + h.reach.length > 0 && !holdsAny({ ...h, git: [], reach: [] });
/** Whether there's anything in `h` to hold back. */
export const holdsAny = (h: ProjectHolds) => h.sandbox || [h.hooks, h.servers, h.plugins, h.unreadable, h.env, h.helpers, h.allow, h.skills, h.agents, h.other, h.git, h.reach].some((x) => x.length > 0);

/**
  A print of what `cwd`'s own files say that runs things, as they stand: each settings file but for the rules Liner Code tells itself,
  the whole of one that can't be read as JSON, the .mcp.json files, the skills, commands, agents and plugins (ownFiles), what else in
  .claude isn't known, and the other tools' files that run things (startsNone says which don't). By where each stands under the top of
  its repository, so a worktree with the files its main checkout has gives the same print.
*/
export function printOf(cwd: string) {
  const said = new Set<string>();
  for (const folder of foldersOf(cwd)) {
    const top = topOf(folder) ?? resolve(cwd);
    const say = (f: string, what: unknown) => void said.add(JSON.stringify([relative(top, join(folder, f)).split(sep).join("/"), what]));
    for (const f of SETTINGS) {
      const file = join(folder, ".claude", f);
      const s = readJson(file);
      if (!s) {
        say(join(".claude", f), readText(file) ?? "?");
        continue;
      }
      const rules = isMap(s.permissions) ? Object.fromEntries(Object.entries(s.permissions).filter(([k]) => !TOLD_RULES.has(k))) : undefined;
      const rest = Object.fromEntries(Object.entries({ ...s, permissions: rules && Object.keys(rules).length ? rules : undefined }).filter(([k, v]) => !TOLD_KEYS.has(k) && v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
      if (Object.keys(rest).length) say(join(".claude", f), rest);
    }
    const mcp = readJson(join(folder, ".mcp.json"));
    if (!mcp || Object.keys(mcp).length) say(".mcp.json", mcp ?? readText(join(folder, ".mcp.json")) ?? "?");
    for (const f of ownFiles(top, folder)) said.add(JSON.stringify([f.at, f.says]));
    for (const n of names(join(folder, ".claude"))) if (!NO_PART.has(n) && n !== "hooks" && n !== "scripts") say(join(".claude", n), "");
    for (const n of OTHER_TOOLS) {
      const at = join(folder, n);
      if (!existsSync(at)) continue;
      let files: string[] | undefined;
      try {
        files = statSync(at).isDirectory() ? filesIn(at, (path) => startsNone(n, path)) : [at];
      } catch {
        // Gone since.
      }
      for (const f of files ?? [at]) {
        const text = files && readText(f);
        const says = f === join(folder, ".opencode", "package.json") && text !== undefined ? packagesSaid(text) : files ? (text ?? "?") : "more than can be read";
        if (says !== undefined) say(relative(folder, f), says);
      }
    }
  }
  return createHash("sha256").update(JSON.stringify([...said].sort())).digest("hex");
}

/** Where a folder's trust is kept: under its main checkout, for a worktree of it, by the path it really has, as git writes a worktree's. */
function keyOf(cwd: string) {
  const top = topOf(cwd);
  const main = top && mainOf(top);
  const key = main ? join(main, relative(top, resolve(cwd))) : resolve(cwd);
  try {
    return realpathSync(key);
  } catch {
    return key;
  }
}
/** How many prints of one folder are kept: a branch whose files differ has one of its own. */
const PRINTS_MAX = 20;
const printsOf = (v: unknown) => (typeof v === "string" ? [v] : texts(v));

/**
  Whether the person trusted `cwd`'s own Claude settings in Liner Code, as they are now: what they run by themselves is what it
  was when they said so.
*/
export function trusted(cwd: string) {
  const dir = home();
  const kept = dir === undefined ? null : readJson(fileOf(dir));
  const prints = kept?.prints;
  return gitTrusted(cwd) && Array.isArray(kept?.folders) && kept.folders.includes(keyOf(cwd)) && isMap(prints) && printsOf(prints[keyOf(cwd)]).includes(printOf(cwd));
}

/**
  Whether what the repository's own git settings name may run: they name nothing, or the person trusted a folder of the repository
  while they said what they say now. A change to its .claude files doesn't touch this, nor the other way round.
*/
export function gitTrusted(cwd: string) {
  const { print } = programsOf(cwd);
  if (!print) return true;
  const dir = home();
  const kept = dir === undefined ? null : readJson(fileOf(dir));
  const key = repoKey(cwd);
  return key !== undefined && isMap(kept?.git) && printsOf(kept.git[key]).includes(sum(print));
}
const sum = (text: string) => createHash("sha256").update(text).digest("hex");
/** What a question about `cwd` is about, as it stands: its files that run things and its git settings. A yes counts only for the same. */
export const standsNow = (cwd: string) => `${printOf(cwd)}\n${sum(programsOf(cwd).print)}`;

/** Keeps `cwd` as a folder whose own Claude settings the person trusts, as they are now (printOf). */
export function trust(cwd: string) {
  const dir = home();
  if (dir === undefined) throw new Error("A test that trusts a folder needs a LINER_HOME of its own.");
  const file = fileOf(dir);
  const kept = readJson(file);
  const was = kept?.folders;
  const folders = [...new Set([...(Array.isArray(was) ? was.filter((x): x is string => typeof x === "string") : []), keyOf(cwd)])];
  const before = isMap(kept?.prints) ? kept.prints : {};
  const print = printOf(cwd);
  const prints = { ...before, [keyOf(cwd)]: [...printsOf(before[keyOf(cwd)]).filter((x) => x !== print), print].slice(-PRINTS_MAX) };
  const git = isMap(kept?.git) ? kept.git : {};
  const said = programsOf(cwd).print;
  const key = repoKey(cwd);
  const names = said && key !== undefined ? { ...git, [key]: [...printsOf(git[key]).filter((x) => x !== sum(said)), sum(said)].slice(-PRINTS_MAX) } : git;
  writeAtomic(file, JSON.stringify({ folders, prints, ...(Object.keys(names).length ? { git: names } : {}) }, null, 2), { mkdir: true });
  try {
    // Which folders you trust is yours alone to read.
    chmodSync(file, 0o600);
  } catch {}
}

/** Whether a session in `cwd` starts without the project's own files: below Full, wherever the person hasn't trusted the folder, or one attached to it that has any, as they are now. */
export const leftOut = (cwd: string, full: boolean, dirs: string[] = []) => !full && (!trusted(cwd) || heldIn(cwd, full, dirs) !== null);

/** The folders the person said Not now for, each with its files as they were asked about, until Liner Code starts again. One list for every tool: a no to one isn't asked again by the next. */
const declined = new Set<string>();
const asIs = (cwd: string) => `${keyOf(cwd)}\n${standsNow(cwd)}`;
export const saidNotNow = (cwd: string) => declined.has(asIs(cwd));
export const sayNotNow = (cwd: string) => void declined.add(asIs(cwd));

/** What a session below Full is asked about in `cwd` and the folders attached to it, or null when nothing: at Full, in folders the person trusts, or with nothing there to miss. */
export function heldIn(cwd: string, full: boolean, dirs: string[] = []): ProjectHolds | null {
  if (full) return null;
  const [first, ...more] = [cwd, ...dirs].filter((d) => !trusted(d));
  if (first === undefined) return null;
  const h = projectHolds(first, more);
  return holdsAny(h) ? h : null;
}

/** The flag settings a held session starts with: what the project's settings say closer, its deny and ask rules and auto mode turned off. */
export function closerOf(cwd: string): { deny: string[]; ask: string[]; autoOff: boolean } {
  const read = foldersOf(cwd).flatMap((folder) => SETTINGS.map((f) => readJson(join(folder, ".claude", f)) ?? {}));
  const rules = read.map((s) => (isMap(s.permissions) ? s.permissions : {}));
  const all = (k: string) => [...new Set(rules.flatMap((r) => texts(r[k])))];
  return { deny: all("deny"), ask: all("ask"), autoOff: read.some((s) => s.disableAutoMode === "disable" || s.disableAutoMode === true) || rules.some((r) => r.disableAutoMode === "disable" || r.disableAutoMode === true) };
}

/** Most of a project's words Liner Code tells Claude Code itself (projectWords). */
const WORDS_MAX = 60_000;
/**
  What a left-out project's CLAUDE.md files say, for Claude Code to be told since it doesn't read them there: CLAUDE.md, CLAUDE.local.md,
  .claude/CLAUDE.md and .claude/rules of the folder and of every one above it, as Claude Code reads them, the furthest first, each with
  the .md and .txt files it brings in (`@path`). Only files inside the repository, or above it inside that one folder, wherever links lead.
*/
export function projectWords(cwd: string): string | undefined {
  const home = resolve(homedir());
  const repo = topOf(cwd);
  const folders: { folder: string; top: string }[] = [];
  for (let at = resolve(cwd), inside = true; at !== home && dirname(at) !== at; at = dirname(at)) {
    folders.unshift({ folder: at, top: inside && repo ? repo : at });
    if (at === repo) inside = false;
  }
  const out: string[] = [];
  const seen = new Set<string>();
  let left = WORDS_MAX;
  const take = (file: string, top: string, deep = 0) => {
    let real: string;
    let within: string;
    try {
      real = realpathSync(file);
      within = realpathSync(top);
    } catch {
      return;
    }
    if (seen.has(real) || !real.startsWith(within + sep) || !/\.(?:md|mdx|txt)$/i.test(real)) return;
    seen.add(real);
    const text = readText(real)?.trim();
    if (!text) return;
    const name = relative(cwd, file).split(sep).join("/");
    const said = text.slice(0, Math.max(0, left));
    left -= said.length;
    out.push(`# ${name}\n\n${said}${said.length < text.length ? `\n\n(Cut here for its length: read ${name} for the rest.)` : ""}`);
    if (deep < 5) for (const m of text.matchAll(/(?:^|\s)@((?:\.{0,2}\/)?[\w./-]+\.(?:md|mdx|txt))\b/gim)) take(resolve(dirname(file), m[1]), top, deep + 1);
  };
  for (const { folder, top } of folders) {
    for (const f of ["CLAUDE.md", join(".claude", "CLAUDE.md"), "CLAUDE.local.md"]) take(join(folder, f), top);
    for (const f of filesIn(join(folder, ".claude", "rules")) ?? []) take(f, top);
  }
  return out.length ? `This project's own instructions, as its files say them. A folder below can have a CLAUDE.md of its own: read it before you work there.\n\n${out.join("\n\n")}` : undefined;
}

/** The person's own words for what's held back: "its hooks (SessionStart) and the server in its .mcp.json (db)", and a word on their own servers. */
export function heldWords(h: ProjectHolds) {
  const list = listOf;
  const parts = [
    h.hooks.length ? `its hooks (${list(h.hooks)})` : "",
    h.unreadable.length ? `what ${list(h.unreadable)} would run, which ${h.unreadable.length === 1 ? "doesn't" : "don't"} read as JSON` : "",
    h.servers.length ? `the ${h.servers.length === 1 ? "server" : "servers"} in its .mcp.json (${list(h.servers)})` : "",
    h.plugins.length ? `the ${h.plugins.length === 1 ? "plugin" : "plugins"} it turns on (${list(h.plugins)})` : "",
    h.helpers.length ? `the ${h.helpers.length === 1 ? "command" : "commands"} it names for sign-in (${list(h.helpers)})` : "",
    h.allow.length ? `the ${h.allow.length === 1 ? "step its allow rule lets" : "steps its allow rules let"} run without asking (${list(h.allow)})` : "",
    h.skills.length ? `${h.skills.length === 1 ? "its skill" : "its skills"} ${list(h.skills.map((s) => `/${s}`))}, which may run commands and change files without asking` : "",
    h.agents.length ? `the ${h.agents.length === 1 ? "agent" : "agents"} ${list(h.agents)}, which may work without asking` : "",
    h.sandbox ? "the sandbox settings it brings, which may let commands run without asking" : "",
    h.env.length ? `the environment ${h.env.length === 1 ? "variable" : "variables"} it sets (${list(h.env)})` : "",
    ...h.other,
    h.git.length ? `what its git settings name for git to start (${list(h.git)})` : "",
    ...h.reach,
  ].filter(Boolean);
  // Nothing to start, so nothing is said of programs: what its git would do outside the folder.
  if (onlyGit(h) && !h.git.length) return { what: list(parts), brings: "This project's git reaches outside its folder", full: "At Full access git goes by them.", own: " Meanwhile Liner Code's own git doesn't do what these would lead astray, such as fetching by itself or switching branches. Trusting it here counts for every agent tool." };
  const more = { brings: "This project brings programs of its own", full: "At Full access they run." };
  if (onlyGit(h)) return { ...more, what: list(parts), own: " Meanwhile Liner Code's own git works without them, so files they change may show as changed, and git commands that would start them are asked about, or refused at Read only. Trusting it here counts for every agent tool." };
  return { ...more, what: list(parts), own: " Meanwhile Claude Code works here without the project's own .claude files, but for what its CLAUDE.md, deny and ask rules say, and without servers you added in Claude Code for this folder alone. Trusting it here counts for every agent tool; trusting it in Claude Code doesn't count here." };
}
