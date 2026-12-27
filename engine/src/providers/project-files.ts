/*
  What a project brings for Codex, OpenCode and Hermes to run by themselves: .codex (its config.toml with servers of its own, its
  hooks, rules and agents), opencode.json and .opencode (servers, plugins, tools, commands) and .hermes/plugins. A cloned repo can carry
  all of them, and each tool runs some as it starts or on the first message, outside any sandbox and before anyone is asked. So
  below Full access, in a folder the person hasn't trusted in Liner Code, each tool is started without them, whatever is found here:
  what's found only decides whether there is something to ask about.

  Codex 0.179.0, seen: a thread opened to write in a folder its config says nothing of makes Codex write that folder down as
  trusted in the person's own config.toml, load the project's and start its servers, at Read only too from then on. A thread told
  the folder is "untrusted" loads none of it, whatever the person's config.toml says, and one told either way writes nothing down.
  Codex reads each folder's trust from the project's folders up to its repository's top, so all of them are told (codexProjects).
  OpenCode 2.6.6, seen: any question about a folder, its list of models even, runs the project's plugins and servers. With
  OPENCODE_DISABLE_PROJECT_CONFIG it reads nothing of the project (OPENCODE_CONFIG_PROJECT_DISABLE is its newer name, read first).
  Both leave out AGENTS.md too, which is words: Liner Code reads it and tells it to the tool itself (projectWordsFor).

  Trust is one thing for the folder, whichever tool asks: claude-trust.ts keeps it, with a print of every tool's files, so one that
  changed since is asked about again. The question names all that was found, Claude Code's too. What such a file starts in its turn
  (a script, a package) may change unasked.
*/
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type { Access } from "../../../contracts/src/index.ts";
import { checkoutOf } from "./acp.ts";
import { heldIn, heldWords, onlyGit, printOf, saidNotNow, sayNotNow, standsNow, TOOL_KEPT, trust, trusted } from "./claude-trust.ts";
import type { OpenOptions, TurnSink } from "./types.ts";

/** The tools whose project files are held here. Claude Code's are claude-trust.ts's. */
export type OwnTool = "codex" | "opencode" | "hermes";
const LABEL: Record<OwnTool, string> = { codex: "Codex", opencode: "OpenCode", hermes: "Hermes" };
const TOOLS = Object.keys(LABEL) as OwnTool[];

/** What the person presses to trust the folder. */
export const TRUST_FOLDER = "Trust this project";

/** A file larger than this is not read. */
const READ_MAX = 1024 * 1024;
/** Most of a project's words Liner Code tells a tool itself (projectWordsFor). */
const WORDS_MAX = 60_000;

const names = (dir: string) => {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
};
const real = (path: string) => {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
};
/** A regular file's text, up to READ_MAX: never a pipe or a device, which would hold the engine or fill it. */
function readText(file: string) {
  try {
    const at = statSync(file);
    return at.isFile() && at.size <= READ_MAX ? readFileSync(file, "utf8") : undefined;
  } catch {
    return undefined;
  }
}

/** `cwd` and the folders above it to the top of its repository; with no repository, `cwd` alone, or all above it with `beyond`. Never the person's home above it, whose files are theirs. */
function foldersOf(cwd: string, beyond = false) {
  const at = resolve(cwd);
  const all: string[] = [];
  for (let dir = at; ; dir = dirname(dir)) {
    if (dir === at || dir !== resolve(homedir())) all.push(dir);
    if (existsSync(join(dir, ".git"))) return all;
    if (dirname(dir) === dir) return beyond ? all : [at];
  }
}

/** What in `folder` each tool would run or load by itself, as paths in it. */
function ownIn(tool: OwnTool, folder: string): string[] {
  // The person's own settings folders, where the project is their home itself.
  const mine = folder === resolve(homedir());
  const inside = (dir: string, skip: string[]) => (mine ? [] : names(join(folder, dir)).filter((n) => !skip.includes(n)).map((n) => join(dir, n)));
  // Codex loads a project's skills whether or not it is trusted: they are words, and what they have it run goes through its sandbox.
  if (tool === "codex") return inside(".codex", TOOL_KEPT[".codex"]);
  if (tool === "hermes") return inside(join(".hermes", "plugins"), TOOL_KEPT[".hermes/plugins"]);
  // Its skills too, which OpenCode leaves out with the rest: words, and missed all the same.
  return [...["opencode.json", "opencode.jsonc", ...(mine ? [] : [join(".claude", "skills"), join(".agents", "skills")])].filter((n) => existsSync(join(folder, n))), ...inside(".opencode", OPENCODE_KEPT)];
}
/** What OpenCode itself keeps in .opencode: the packages it fetches for a project's plugins, whose list is in the print all the same (claude-trust.ts). */
const OPENCODE_KEPT = [...TOOL_KEPT[".opencode"], "package.json", "package-lock.json", "bun.lock", "bun.lockb"];

const reach = (tool: OwnTool, cwd: string) => (tool === "hermes" ? [resolve(cwd)] : foldersOf(cwd, tool === "opencode"));

/** What the project in `cwd` brings for `tool`, as the person reads it: `.codex/config.toml`, `../opencode.json`. Empty when nothing. */
export function ownFiles(tool: OwnTool, cwd: string): string[] {
  const at = resolve(cwd);
  return reach(tool, at).flatMap((folder) => ownIn(tool, folder).map((f) => relative(at, join(folder, f)).split(sep).join("/")));
}

/** Whether a tool is started without the project's own files here: always below Full, until the person trusts the folder. */
export const heldFor = (cwd: string, access: Access) => access !== "full" && !trusted(cwd);

const list = (xs: string[]) => (xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
/** The first few names, and how many more. */
const few = (xs: string[], n = 6) => list(xs.length > n ? [...xs.slice(0, n), `${xs.length - n} more`] : xs);

/** Every tool's own files in the project but Claude Code's, for the question: "" when there are none. */
export const broughtBy = (cwd: string) => few([...new Set(TOOLS.flatMap((t) => ownFiles(t, cwd)))], 10);

/**
  Asks once whether to trust the project, before its first turn starts anything there: only where it brings something for this tool,
  and only in a session the person talks to (a side chat, a sidekick, a team's worker, a scan or a one-off read only says what was
  left out). Every tool's files are named, Claude Code's too, since the answer is for all of them.
*/
export async function askToTrust(tool: OwnTool, o: Pick<OpenOptions, "cwd" | "access" | "side" | "chat" | "sidekick" | "swarm" | "scan" | "ephemeral">, sink: TurnSink, signal: AbortSignal) {
  if (!heldFor(o.cwd, o.access)) return;
  const mine = ownFiles(tool, o.cwd);
  const at = resolve(o.cwd);
  // What its git settings name is asked about whatever the tool: Liner Code's own git leaves it out until then.
  const claude = heldIn(at, false);
  if (!mine.length && !claude?.git.length && !claude?.reach.length) return;
  const label = LABEL[tool];
  const aside = o.side || o.chat || o.sidekick || o.swarm || o.scan || o.ephemeral;
  if (!aside && !saidNotNow(at)) {
    const files = broughtBy(at);
    const more = !claude ? "" : onlyGit(claude) ? heldWords(claude).what : `for Claude Code ${heldWords(claude).what}`;
    // Its git alone, naming nothing to start: what it says is where git would write or sign in.
    const reach = !files && claude !== null && onlyGit(claude) && !claude.git.length;
    const question = `${files ? `This project brings files of its own for agent tools, ${files}${more ? `, and ${more}` : ""}` : reach ? `${heldWords(claude).brings}: ${more}` : `This project brings programs of its own: ${more}`}. ${reach ? "Settings like these can have git write over your files or give your sign-in away." : `${files ? "Files" : "Settings"} like these can run programs without asking.`} Below Full access Liner Code leaves them out until you trust this project. Its AGENTS.md is still read.`;
    const asked = standsNow(at);
    const answers = await sink.ask([{ question, header: "Project files", options: [{ label: TRUST_FOLDER, description: "They run in every session in this folder from now on, in each of these tools, until they change." }, { label: "Not now", description: `${label} works here without them.` }] }], signal, { optional: true }).catch(() => null);
    if (signal.aborted) return;
    if (answers?.[question] === TRUST_FOLDER) {
      // Only what was asked about: files that changed while the question stood are asked about at the next message.
      if (standsNow(at) === asked) return trust(at);
    } else if (answers?.[question]) sayNotNow(at);
  }
  if (!mine.length) return void sink.notice(`Left out below Full access: ${heldWords(claude!).what}. ${heldWords(claude!).full}`, "project-files", { once: true });
  sink.notice(`Left out below Full access: this project's own files for ${label}, ${few(mine)}. Trusting the project in ${label} itself doesn't count here. At Full access they run.`, "project-files", { once: true });
}

/** The folders a project's trust is looked up by, as they're written and as they really are. */
const spellings = (dirs: string[]) => [...new Set(dirs.flatMap((d) => [d, real(d)]))];

/**
  Codex's `projects` setting for a thread in `cwd`. Held: every folder from there to the top of the disk is untrusted, and the
  checkout a worktree belongs to, since Codex goes by the first of them its config names. Not held: the project's own are trusted, so
  Codex has nothing to write down in the person's config.toml, but for one that file itself calls untrusted, which stays so.
*/
export function codexProjects(cwd: string, held: boolean, env: NodeJS.ProcessEnv): Record<string, { trust_level: "trusted" | "untrusted" }> {
  const at = resolve(cwd);
  const checkout = checkoutOf(foldersOf(at).at(-1)!);
  if (held) {
    const all = [at];
    while (dirname(all.at(-1)!) !== all.at(-1)) all.push(dirname(all.at(-1)!));
    return Object.fromEntries(spellings([...all, ...(checkout ? [checkout] : [])]).map((d) => [d, { trust_level: "untrusted" }]));
  }
  const dirs = spellings([...foldersOf(at), ...(checkout ? [checkout] : [])]);
  const said = trusted(at) ? "" : (readText(join(env.CODEX_HOME || join(env.HOME || homedir(), ".codex"), "config.toml")) ?? "");
  const no = dirs.some((d) => said.split(/^\s*(?=\[)/m).some((t) => [`[projects.${JSON.stringify(d)}]`, `[projects.'${d}']`].includes(t.split("\n")[0].trim()) && /^\s*trust_level\s*=\s*["']untrusted["']/m.test(t)));
  return no ? {} : Object.fromEntries(dirs.map((d) => [d, { trust_level: "trusted" }]));
}

/** What the project's own Codex settings say, the nearest to `cwd` last, as Codex reads them for a thread it is told is in a trusted folder (codexProjects). None while they are held, or where the person's own config.toml calls the folder untrusted. */
export function codexConfigs(cwd: string, held: boolean, env: NodeJS.ProcessEnv): string[] {
  if (held || !Object.keys(codexProjects(cwd, held, env)).length) return [];
  // The person's home has their own settings in it, which are read as theirs.
  return foldersOf(cwd).reverse().filter((dir) => dir !== resolve(homedir())).flatMap((dir) => readText(join(dir, ".codex", "config.toml")) ?? []);
}

/** What keeps OpenCode from reading a project's settings, plugins, tools, commands and skills. */
export const OPENCODE_HELD = { OPENCODE_CONFIG_PROJECT_DISABLE: "1", OPENCODE_DISABLE_PROJECT_CONFIG: "1" };
/**
  What keeps an OpenCode that does read a project's files at the ones it started with: it watches them otherwise, and starts a server
  or a plugin a pull brings within a second, with no message sent and nobody asked (2.6.6, seen). Its two names, older and newer.
*/
export const OPENCODE_STILL = { OPENCODE_DISABLE_FILEWATCHER: "1", OPENCODE_FILEWATCHER_DISABLE: "1" };
/** A print of the project's own files as they are now, "" where it has none for `tool`. */
export const ownPrint = (tool: OwnTool, cwd: string) => (ownFiles(tool, cwd).length ? printOf(resolve(cwd)) : "");
/** Hermes loads a project's plugins only where the person switched that on, which stays off here until the folder is trusted. */
export const HERMES_HELD = { HERMES_ENABLE_PROJECT_PLUGINS: "0" };

/**
  What the project's instructions say, for a tool that doesn't read them while its files are held: of each folder from the top of the
  repository to `cwd`, the first of `files` that's there. Only files inside the repository, wherever links lead.
*/
export function projectWordsFor(cwd: string, files: string[]): string | undefined {
  const at = resolve(cwd);
  const folders = foldersOf(at).reverse();
  const top = real(folders[0]);
  let left = WORDS_MAX;
  const out: string[] = [];
  for (const folder of folders) {
    for (const f of files) {
      const file = join(folder, f);
      const text = real(file).startsWith(top + sep) ? readText(file)?.trim() : undefined;
      if (!text) continue;
      const name = relative(at, file).split(sep).join("/");
      const said = text.slice(0, Math.max(0, left));
      left -= said.length;
      out.push(`# ${name}\n\n${said}${said.length < text.length ? `\n\n(Cut here for its length: read ${name} for the rest.)` : ""}`);
      break;
    }
  }
  return out.length ? `This project's own instructions, as its files say them. A folder below can have an ${basename(files.includes("AGENTS.md") ? "AGENTS.md" : files[0])} of its own: read it before you work there.\n\n${out.join("\n\n")}` : undefined;
}
