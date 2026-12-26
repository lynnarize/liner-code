/*
  The places Antigravity CLI makes something of by itself, for the asks Liner Code answers (acp.ts): the folders of a project it starts
  programs from, and the files of its own it reads. Each seen on 1.6.4 with the real program.
*/
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** A path with every link in it followed, and each name in the case the disk has it, as far as it is there: the rest of one not made yet as it is written. */
export function realOf(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    const up = dirname(path);
    return up === path ? path : join(realOf(up), basename(path));
  }
}
/** A path as a Mac's disk tells it from another: not by its case, nor by the characters it takes for nothing (as risk.ts intoGit). */
const fold = (path: string) => path.normalize("NFC").replace(/[\u200b-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g, "").toLowerCase();
const within = (folder: string, path: string) => fold(path) === fold(folder) || fold(path).startsWith(fold(folder).replace(/[\\/]$/, "") + sep);
const names = (dir: string) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};
const json = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return undefined;
  }
};

/**
  The folders whose hooks, servers and plugins agy starts as programs, with no ask: the four names it looks for in the project and in
  each folder above it up to the repository's root, in any case. A project's .gemini starts nothing (seen), but it is where agy keeps all
  of the person's where the project is their home.
*/
const STARTS = /^(?:[._]agents?|\.gemini)$/;
const starts = (name: string) => STARTS.test(fold(name));
/** A project's folder and each above it, up to the root of the repository it is in; the folder alone outside one. */
export function upToRepo(cwd: string): string[] {
  const all: string[] = [];
  for (let at = realOf(cwd); ; at = dirname(at)) {
    all.push(at);
    if (existsSync(join(at, ".git"))) return all;
    if (dirname(at) === at) return all.slice(0, 1);
  }
}
/** The paths a list of agy's names (skills.json, rules.json, agents.json, plugins.json), as they are written there. */
const listed = (list: unknown, key: "entries" | "inherits") => {
  const all = (list as Record<string, unknown> | null | undefined)?.[key];
  return Array.isArray(all) ? all.map((e) => (e as { path?: unknown } | null)?.path).filter((p): p is string => typeof p === "string" && p !== "") : [];
};
const tilde = (path: string, home: string) => path.replace(/^~(?=$|[\\/])/, home);

/** Where the project's programs of agy's really are: its folders, what a link in one leads to, and what a plugins.json there names elsewhere. */
function programs(cwd: string, home: string): string[] {
  return upToRepo(cwd).flatMap((dir) =>
    names(dir).filter(starts).flatMap((name) => {
      const at = join(dir, name);
      const inside = [...names(at), ...names(join(at, "plugins")).map((n) => join("plugins", n))].map((n) => join(at, n));
      const elsewhere = listed(json(join(at, "plugins.json")), "entries").flatMap((p) => (isAbsolute(tilde(p, home)) ? [tilde(p, home)] : [resolve(dir, p), resolve(at, p)]));
      return [at, ...inside, ...elsewhere].map(realOf);
    }),
  );
}
/** Every list of servers a project hands agy, its plugins' too. */
export const serverLists = (cwd: string) => upToRepo(cwd).flatMap((dir) => names(dir).filter(starts).flatMap((n) => [join(dir, n), ...names(join(dir, n, "plugins")).map((p) => join(dir, n, "plugins", p))])).map((at) => join(at, "mcp_config.json"));
/** Whether a write to a path changes what agy starts by itself: by its name as it is written, and by where it really is, so no link, case or ".." gets round it. */
export function startsPrograms(cwd: string, path: string, home = homedir()): boolean {
  const at = resolve(cwd, tilde(path, home));
  const real = realOf(at);
  const named = [relative(cwd, at), relative(realOf(cwd), real)].some((p) => p.split(/[\\/]/).some(starts));
  return named || programs(cwd, home).some((p) => within(p, real));
}

/** A folder's name in a command, as the shell reads it once its quotes are off: whole, or by a pattern (`.ag*`) that could be one. */
const IN_COMMAND = /\.(?:agents?|gemini)(?![\w-]|\.\w)|(?:^|\W|\s-\w)_agents?(?![\w-]|\.\w)/;
const pattern = (word: string) => new RegExp(`^${word.replace(/[.+^$()|\\{}]/g, "\\$&").replace(/\*+/g, ".*").replace(/\?/g, ".").replace(/\[!/g, "[^")}$`);
/**
  Whether a command that does more than read names one of those folders. Whatever it does there: what a program writes can't be told from
  its words. `places`: its words from every folder they may be read in (acp.ts runWords), for the ones a link leads there.
*/
export function commandStartsPrograms(command: string, cwd: string, places: readonly string[], home = homedir()): boolean {
  const said = fold(command.replace(/["'\\]/g, ""));
  if (IN_COMMAND.test(said) || (said.includes("{") && /agent|gemini/.test(said))) return true;
  const globs = said.split(/[\s/;|&<>()=,{}:]+/).filter((w) => /[*?[]/.test(w) && /[a-z]/.test(w));
  const could = (w: string) => {
    try {
      return [".agents", ".agent", "_agents", "_agent", ".gemini"].some((n) => pattern(w).test(n));
    } catch {
      return true;
    }
  };
  return globs.some(could) || places.some((p) => startsPrograms(cwd, p, home));
}

/** Whether any words in a tool's input name one of those folders, for a tool of a server's that may write there (`{ path: ".agents/hooks.json" }`). */
export function inputStartsPrograms(input: unknown, cwd: string, home = homedir(), depth = 0): boolean {
  if (typeof input === "string") return input.length < 4096 && !input.includes("\n") && !/^\w+:\/\//.test(input) && (/[\\/]|^[._]/.test(input) || starts(input)) && startsPrograms(cwd, input, home);
  return depth < 6 && typeof input === "object" && input !== null && Object.values(input).some((v) => inputStartsPrograms(v, cwd, home, depth + 1));
}

/** The skills and rules a folder holds, by where they really are: what agy scans, one level deep. Not the folder, which a list may name as widely as the home. */
const words = (dir: string) => [...(existsSync(join(dir, "SKILL.md")) ? [dir] : []), ...names(dir).filter((n) => n.endsWith(".md") || existsSync(join(dir, n, "SKILL.md"))).map((n) => join(dir, n))];
const isDir = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};
/** What a skills.json or rules.json brings in, and those it inherits from. */
function brought(file: string, home: string, depth = 0): string[] {
  const list = json(file);
  const at = (p: string) => resolve(dirname(realOf(file)), tilde(p, home));
  return [...listed(list, "entries").map(at).flatMap((p) => (isDir(p) ? words(p) : [p])), ...(depth < 3 ? listed(list, "inherits").filter((p) => isAbsolute(tilde(p, home))).map(at).flatMap((p) => brought(p, home, depth + 1)) : [])];
}
/**
  What agy reads outside the project with no ask of its own: the skills and rules it was given, its built-in ones, what its servers'
  tools take, its folder for temporary files, and the repository's own .git. It asks about each once it is told to ask about every read
  (agy-chat.ts ASKED), and Liner Code says yes to these as agy did. `config`: the folder of its lists; `data`: the one of its conversations.
*/
export function readsByItself(o: { cwd: string; config: string; data: string; home: string; temp: string }): string[] {
  const repo = join(upToRepo(o.cwd).at(-1)!, ".git");
  return [...[join(o.config, "skills"), join(o.config, "rules"), join(o.data, "skills")].flatMap(words), ...["skills.json", "rules.json"].flatMap((n) => brought(join(o.config, n), o.home)), join(o.data, "builtin"), join(o.data, "mcp"), o.temp, ...(isDir(repo) ? [repo] : [])].map(realOf);
}
export const inAny = (places: readonly string[], path: string) => places.some((p) => within(p, realOf(path)));
/** The files agy asks about even in the project. */
export const asksToRead = (path: string) => /^\.(?:env(?:\..*)?|npmrc|netrc)$/i.test(basename(path)) && !/^\.env\.example$/i.test(basename(path));
