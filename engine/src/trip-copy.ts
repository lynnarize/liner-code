/*
  The files of a session that goes on on a server (contracts/src/trips.ts), for both engines: the folder as it is as one commit without
  its secrets, that commit packed for the other computer and taken out there, and what was done there put into the person's folder, or
  left beside it. No store, no session and no network here.

  What goes is by name: ignored files, `.liner/`, `.env` and its kin, keys and sign-in files stay (secretPath), and a file git was told to
  overlook goes as it was committed. A password written in an ordinary file goes along with that file, and nothing here can tell. The snapshots under refs/liner/<session>/ may hold a
  .env, so none of them is ever sent: only refs/liner/copy/<session> is, which copyOf makes.

  What comes back goes in whole or not at all. Each file the server changed is compared on the disk itself, not through git's view of
  the folder, which leaves out what it ignores: it must be as it was when the session left, or already as it comes (a crash halfway).
  A server's word is a stranger's: what would run or steer an agent by being in the folder, and a link that leads out of it, goes in only
  as the person says so (steers), and a landing that breaks halfway puts the folder back as it was (putBack).
*/
import { createHash, randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix } from "node:path";
import type { FileChange, Item, TripBeside, TripPack } from "../../contracts/src/index.ts";
import { TRIP_CHAT_MAX, TRIP_OUTPUT_MAX, TRIP_PACK_MAX } from "../../contracts/src/index.ts";
import { capture, changes, Disk, filesOf, foldName, isRepo, kindAt, prefixOf, restore, strangerIn, through, unlike } from "./checkpoints.ts";
import { run } from "./exec.ts";
import { midway, NO_HOOKS, untrackedIn } from "./land.ts";
import { filtersOut, unsureOf } from "./own-git.ts";
import { keyPlace, secretFile } from "./providers/acp.ts";
import { maskText } from "./security-checks.ts";

/** One name on every commit made here: neither computer's own git name is told to the other. */
const AS = { GIT_AUTHOR_NAME: "Liner Code", GIT_AUTHOR_EMAIL: "checkpoints@liner.local", GIT_COMMITTER_NAME: "Liner Code", GIT_COMMITTER_EMAIL: "checkpoints@liner.local" };
const git = (cwd: string, args: string[], o: { env?: NodeJS.ProcessEnv; input?: string; timeout?: number } = {}) =>
  run("git", ["-c", "log.showSignature=false", ...NO_HOOKS, ...args], { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...o.env }, input: o.input ?? "", timeout: o.timeout ?? 120_000, maxBuffer: 256 * 1024 * 1024 });
const said = (r: { stdout: string; stderr: string }) => (r.stderr || r.stdout).trim().split("\n").filter(Boolean).pop()?.replace(/^(?:fatal|error):\s*/, "") ?? "git said nothing";
const must = async (cwd: string, args: string[], o?: Parameters<typeof git>[2]) => {
  const r = await git(cwd, args, o);
  if (r.code !== 0) throw new Error(`git ${args.find((a) => !a.startsWith("-") && !a.includes("=")) ?? ""}: ${said(r)}`);
  return r.stdout;
};

/** A folder of its own for `work`, gone after it. Only this user may enter it: a server's temporary folder is everybody's there, and git writes a bundle that anyone may read. */
async function privately<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "liner-trip-"));
  try {
    return await work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Why a session's files can't go: `id` as the app says it, `what` the file or the words it is about. */
export class CannotGo extends Error {
  readonly id: "git" | "size" | "copy";
  readonly what: string;
  constructor(id: "git" | "size" | "copy", what: string) {
    super(what);
    this.id = id;
    this.what = what;
  }
}

/**
  Names of secrets beside those every level of access goes by (secretFile, keyPlace): a file of one of these is asked about nowhere as an
  agent reads it, and all the same it isn't copied to another computer. Whole names, never a word in one: `tokens.ts` is code.
*/
const STAYS = /^(?:\.envrc|\.dev\.vars.*|\.?secrets?(?:\.[\w-]+)?\.(?:json|ya?ml|toml|ini|properties|xml)|\.secrets?|credentials?(?:[-.][\w-]+)?\.(?:json|ya?ml|ini|xml|csv)|client[-_]?secret.*\.json|.*service[-_]?account(?:[-_.][\w-]+)?\.json|auth\.json|.*\.(?:p8|jks|keystore|kdbx?|ppk|asc|gpg|tfstate|tfvars|agekey|ovpn)|.*\.tfstate\..*|.*\.tfvars\.json|\.htpasswd|_netrc|\.vault[-_]pass.*|\.boto|\.s3cfg|\.dockercfg|kubeconfig|local\.settings\.json|wp-config\.php|\.yarnrc\.local)$/i;
/** A file whose name says it holds a secret: `.env` and its kin but `.env.example`, a key, a sign-in. The path is the repository's, so it is read as one under a folder. */
export const secretPath = (path: string) => secretFile(path) || keyPlace(`/${path}`) || STAYS.test(path.slice(path.lastIndexOf("/") + 1));

/** Folders whose files run by themselves or tell an agent what to do, and files that do by their own name. */
const STEER_DIRS = new Set([".agent", ".agents", ".aider", ".claude", ".claude-plugin", ".clinerules", ".codex", ".continue", ".cursor", ".devcontainer", ".gemini", ".git-hooks", ".githooks", ".grok", ".hermes", ".hooks", ".husky", ".idea", ".junie", ".kiro", ".liner", ".opencode", ".roo", ".trae", ".vscode", ".windsurf", ".zed"]);
const STEER_FILES = /^(?:(?:claude|agents?|gemini|qwen|crush|goose)(?:\.(?:local|override))?\.md|copilot-instructions\.md|.*\.instructions\.md|\.?mcp(?:\.\w+)?\.json|opencode\.jsonc?|\.(?:cursor|windsurf|cline|roo|goose)(?:rules|hints|ignore)|\.aider.*|\.envrc|\.?mise(?:\.[\w-]+)?\.toml|\.tool-versions|\.?lefthook(?:-local)?\.(?:ya?ml|toml|json)|\.pre-commit-config\.ya?ml|\.lintstagedrc.*|\.gitattributes|\.gitmodules|\.gitconfig|\.npmrc|\.yarnrc(?:\.yml)?|\.pnpmfile\.cjs|\.justfile\.local|.*\.code-workspace)$/i;
/** Whether a file steers an agent, or is run without anyone running it, just by being in a project. `hooks`: the folder the repository's own hooks are in, where that is one of the project's. */
export const steers = (path: string, hooks?: string): boolean => {
  // Without letters nobody sees, which some disks leave out of a name, and what Windows drops from its end.
  const at = foldName(path.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "").replace(/[. ]+(?=\/|$)/g, ""));
  return at.split("/").slice(0, -1).some((x) => STEER_DIRS.has(x)) || STEER_FILES.test(at.slice(at.lastIndexOf("/") + 1)) || Boolean(hooks && at.startsWith(`${foldName(hooks)}/`));
};
/** The folder of the project's that git takes its hooks from, where the repository says one. */
async function hooksIn(cwd: string) {
  // Asked of the files themselves: every git run here has hooks switched off by this very setting, which would be the answer.
  const at = (await git(cwd, ["config", "--local", "core.hooksPath"])).stdout.trim() || (await git(cwd, ["config", "--global", "core.hooksPath"])).stdout.trim();
  const path = at.startsWith(`${cwd}/`) ? at.slice(cwd.length + 1) : at;
  return path && !path.startsWith("/") && !path.startsWith("~") ? posix.normalize(path).replace(/\/$/, "") : undefined;
}

export type Copy = { commit: string; tree: string; head: string; branch?: string; left: string[] };
export const copyRef = (threadId: string) => `refs/liner/copy/${threadId}`;
export const tripRef = (tripId: string, name: string) => `refs/liner/trips/${tripId}/${name}`;

const verify = async (cwd: string, rev: string) => {
  const r = await git(cwd, ["rev-parse", "--verify", "-q", rev]);
  return r.code === 0 ? r.stdout.trim() : undefined;
};
/** The commit and branch a folder stands at. */
export async function standsAt(cwd: string): Promise<{ head?: string; branch?: string }> {
  const [head, b] = await Promise.all([verify(cwd, "HEAD^{commit}"), git(cwd, ["symbolic-ref", "-q", "--short", "HEAD"])]);
  return { head, ...(b.code === 0 && b.stdout.trim() ? { branch: b.stdout.trim() } : {}) };
}

/** Why a folder's files can't be copied as they are, before anything is made; undefined when they can. */
export async function refusal(cwd: string): Promise<CannotGo | undefined> {
  if (!existsSync(cwd) || !(await isRepo(cwd))) return new CannotGo("git", "This project isn't a git repository.");
  // Asked side by side: this is gone over as the Mac falls asleep too, where every moment counts.
  const [prefix, head, open, shallow, listing] = await Promise.all([prefixOf(cwd), verify(cwd, "HEAD^{commit}"), midway(cwd, process.env), git(cwd, ["rev-parse", "--is-shallow-repository"]), git(cwd, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"])]);
  // More than the project's own folder would go along.
  if (prefix) return new CannotGo("git", "This project is a folder inside a bigger repository.");
  if (!head) return new CannotGo("git", "This project has no commit yet.");
  if (open) return new CannotGo("git", `A ${open} is open in this folder.`);
  if (existsSync(join(cwd, ".gitmodules"))) return new CannotGo("git", "This project has submodules.");
  if (shallow.stdout.trim() === "true") return new CannotGo("git", "This project's history is cut short here (a shallow clone).");
  const unsure = unsureOf(cwd);
  if (unsure) return new CannotGo("git", `${unsure[0].toUpperCase()}${unsure.slice(1)}.`);
  // A filter's work is done by a program the other computer may not have: what comes out there would be another file. Asked before the
  // folder is read, which fails where the program is missing here.
  const listed = listing.stdout.split("\0").filter(Boolean);
  const [filtered] = await through(cwd, [...new Set(["lfs", ...filtersOut(cwd, "raw")])], listed);
  return filtered ? new CannotGo("git", `${filtered} goes through a filter (git-lfs or another).`) : undefined;
}

/**
  The folder as it is now without its secrets, kept at refs/liner/copy/<session>: a commit on the one the folder stands at. A tracked
  secret goes as that commit has it, which the remote has too; any other is left out, and `left` names them all, the ignored ones at
  hand too. `raw`: a snapshot just taken of this folder, to use rather than take another. `any`: whatever state it is in, as a server
  gives back what was done in its own copy.
*/
export async function copyOf(cwd: string, threadId: string, o: { raw?: string; any?: boolean } = {}): Promise<Copy> {
  const no = o.any ? undefined : await refusal(cwd);
  if (no) throw no;
  const at = await standsAt(cwd);
  // A snapshot from another commit than the folder stands at now is of another moment.
  let raw = o.raw && (await verify(cwd, `${o.raw}^1`)) === at.head ? o.raw : undefined;
  let why = "";
  raw ??= (await capture(cwd, `${threadId}/copy`, { why: (w) => (why = w) })) ?? undefined;
  if (!raw) throw new CannotGo("copy", why || "This folder couldn't be read.");
  const head = await verify(cwd, `${raw}^1`);
  if (!head || head !== (await standsAt(cwd)).head) throw new CannotGo("copy", "This folder moved to another commit as it was read.");
  const files = await filesOf(cwd, raw);
  const sub = o.any ? undefined : [...files].find(([, f]) => f.mode === "160000");
  if (sub) throw new CannotGo("git", `${sub[0]} is a repository of its own inside this project.`);
  const own = await filesOf(cwd, head);
  // Told to be overlooked (skip-worktree, assume-unchanged), which is how a key is kept in a file everybody has: that change is nobody's to send.
  const overlooked = new Set((await must(cwd, ["ls-files", "-v", "-z"])).split("\0").flatMap((l) => (/^(?:[a-z]|S) /.test(l) ? [l.slice(2)] : [])));
  // One that stands as the commit has it is no news to anyone who has that commit.
  const secrets = [...new Set([...files.keys(), ...overlooked])].filter((p) => (secretPath(p) || overlooked.has(p)) && own.get(p)?.sha !== files.get(p)?.sha);
  const tree = await treeWith(cwd, raw, secrets, own);
  // A mark of its own in each: git names a commit by its files and the second it was made in, so one packed to go back unchanged within
  // the second it came in would be the very commit that came, and git leaves out of a bundle what the other side has.
  const commit = (await must(cwd, ["commit-tree", tree, "-p", head, "-m", `Liner Code: a session's files on their way\n\n${randomBytes(8).toString("hex")}`], { env: AS })).trim();
  await must(cwd, ["update-ref", copyRef(threadId), commit]);
  return { commit, tree, head, ...(at.branch ? { branch: at.branch } : {}), left: await leftIn(cwd, secrets) };
}

/** The files of `commit` with `paths` as `own` has them, or without them where it hasn't, as a tree. */
async function treeWith(cwd: string, commit: string, paths: string[], own: Map<string, { mode: string; sha: string }>): Promise<string> {
  if (!paths.length) return (await must(cwd, ["rev-parse", `${commit}^{tree}`])).trim();
  return privately(async (at) => {
    const env = { GIT_INDEX_FILE: join(at, "index") };
    await must(cwd, ["read-tree", commit], { env });
    const lines = paths.map((p) => ((f) => (f ? `${f.mode} ${f.sha}\t${p}` : `0 ${"0".repeat(commit.length)}\t${p}`))(own.get(p)));
    await must(cwd, ["update-index", "-z", "--index-info"], { env, input: `${lines.join("\0")}\0` });
    return (await must(cwd, ["write-tree"], { env })).trim();
  });
}
/** The secret files of a folder by name: those found in its copy, and the ignored ones, a folder git ignores whole not looked into. */
async function leftIn(cwd: string, found: string[]) {
  const r = await git(cwd, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"]);
  const ignored = r.code === 0 ? r.stdout.split("\0").filter((p) => p && !p.endsWith("/") && secretPath(p)) : [];
  return [...new Set([...found, ...ignored])].sort().slice(0, 50);
}

/** Of the commits the other computer says it has, those that are here too. */
export async function shared(cwd: string, have: string[]): Promise<string[]> {
  const list = [...new Set(have)].filter((x) => /^[0-9a-f]{40,64}$/.test(x)).slice(0, 2000);
  if (!list.length) return [];
  const r = await git(cwd, ["cat-file", "--batch-check=%(objectname) %(objecttype)"], { input: `${list.join("\n")}\n` });
  return r.stdout.split("\n").flatMap((l) => (l.endsWith(" commit") ? [l.slice(0, l.indexOf(" "))] : []));
}

/** The newest commits of every branch here and of its remote, for the other computer to leave out what this one has. */
export async function commitsHere(cwd: string): Promise<string[]> {
  const r = await git(cwd, ["rev-list", "--max-count=500", "--branches", "--remotes", "--tags"]);
  return r.code === 0 ? r.stdout.split("\n").filter(Boolean) : [];
}

/** The first secret file in a commit that would go along because the other computer hasn't it, or undefined: a file taken out again since is still in the history. */
export async function secretSent(cwd: string, head: string, have: string[]): Promise<string | undefined> {
  const out = await must(cwd, ["log", "--format=", "--name-only", "--no-renames", "--diff-filter=d", "-m", "--root", "-z", "--stdin", head], { input: have.map((c) => `^${c}\n`).join("") });
  return out.split("\0").map((p) => p.replace(/^\n+/, "")).find((p) => p && secretPath(p));
}

/** The biggest file a copy adds to what the other computer has, for the words that say why it is too much. */
async function biggest(cwd: string, commit: string, have: string[]) {
  const listed = await must(cwd, ["rev-list", "--objects", "--stdin", commit], { input: have.map((c) => `^${c}\n`).join("") });
  const named = new Map(listed.split("\n").flatMap((l) => ((i) => (i > 0 && l.length > i + 1 ? [[l.slice(0, i), l.slice(i + 1)] as const] : []))(l.indexOf(" "))));
  const sizes = await must(cwd, ["cat-file", "--batch-check=%(objectsize) %(objecttype) %(objectname)"], { input: `${[...named.keys()].join("\n")}\n` });
  const top = sizes.split("\n").flatMap((l) => ((m) => (m ? [{ size: Number(m[1]), path: named.get(m[2])! }] : []))(/^(\d+) blob (\w+)$/.exec(l))).sort((a, b) => b.size - a.size)[0];
  return top && `${top.path} (${Math.ceil(top.size / 1_000_000)} MB)`;
}

/** `refs` and all they need that isn't in `have`, as a git bundle. Refused past `max`, naming the biggest new file: none is ever left out to make it fit, as the agent there would work on a lie. */
export async function packTo(cwd: string, refs: string[], have: string[], max = TRIP_PACK_MAX): Promise<Buffer> {
  return privately(async (at) => {
    const file = join(at, "files.bundle");
    await must(cwd, ["bundle", "create", "-q", file, ...refs, "--stdin"], { input: have.map((c) => `^${c}\n`).join(""), timeout: 300_000 });
    const size = lstatSync(file).size;
    if (size > max) throw new CannotGo("size", (await biggest(cwd, refs[0], have).catch(() => undefined)) ?? `${Math.ceil(size / 1_000_000)} MB`);
    return readFileSync(file);
  });
}

/** The files as a call carries them: nothing in `pack` when the other computer has this very commit. */
export const packed = (c: Copy, pack?: Buffer): TripPack => ({ commit: c.commit, tree: c.tree, head: c.head, ...(c.branch ? { branch: c.branch } : {}), ...(pack ? { pack: pack.toString("base64") } : {}) });

/** Takes refs out of a bundle into this repository, each object checked. A ref there already is written over only where `over` says so. */
export async function unpack(repo: string, pack: Buffer, refs: { from: string; to: string; over?: true }[]) {
  await privately(async (at) => {
    const file = join(at, "files.bundle");
    writeFileSync(file, pack, { mode: 0o600 });
    await must(repo, ["-c", "transfer.fsckObjects=true", "-c", "fetch.fsckObjects=true", "fetch", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", file, ...refs.map((r) => `${r.over ? "+" : ""}${r.from}:${r.to}`)], { timeout: 300_000 });
  });
}
/** The refs a bundle holds, by name. */
export async function refsIn(repo: string, pack: Buffer): Promise<Map<string, string>> {
  return privately(async (at) => {
    const file = join(at, "files.bundle");
    writeFileSync(file, pack, { mode: 0o600 });
    return new Map((await must(repo, ["bundle", "list-heads", file])).split("\n").flatMap((l) => ((m) => (m ? [[m[2], m[1]] as const] : []))(/^([0-9a-f]{40,64}) (\S+)$/.exec(l))));
  });
}
/** The commit a ref names here, or undefined. */
export const refAt = (repo: string, ref: string) => verify(repo, `${ref}^{commit}`);
export const treeAt = (repo: string, commit: string) => verify(repo, `${commit}^{tree}`);

/* ---------- Taking it in ---------- */

/** The paths two commits differ in, both ends of a rename apart. */
async function differ(cwd: string, a: string, b: string): Promise<string[]> {
  return (await must(cwd, ["diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", a, b])).split("\0").filter(Boolean);
}

/** The names of a commit that a Mac's disk holds as one with another of them (its case, or an accent written in two ways), in a file's name or a folder's, folded. */
async function twins(disk: Disk, all: Iterable<string>): Promise<Set<string>> {
  const names = new Map<string, string>();
  const twice = new Set<string>();
  const met = new Set<string>();
  for (const p of all) {
    // A folder met before was gone through with all those over it.
    for (let at = p; at && at !== "." && !met.has(at); at = dirname(at)) {
      met.add(at);
      const folded = foldName(at);
      if (names.has(folded)) twice.add(folded);
      else names.set(folded, at);
    }
    await disk.rest();
  }
  return twice;
}
const under = (path: string, folded: ReadonlySet<string>) => {
  if (folded.size) for (let at = path; at && at !== "."; at = dirname(at)) if (folded.has(foldName(at))) return true;
  return false;
};
/** Those of `paths` that `is` says yes to, the engine having its turn meanwhile. */
async function those(disk: Disk, paths: Iterable<string>, is: (path: string) => boolean): Promise<string[]> {
  const out: string[] = [];
  for (const p of paths) {
    if (is(p)) out.push(p);
    await disk.rest();
  }
  return out;
}

/** `why` and `files`: what holds it back. `steers`: those among what comes that steer an agent or run by themselves, whatever else holds it. */
export type Landing = { in: true; files: number } | { in: false; why: TripBeside; files: string[]; steers?: string[] };

/** Two copies side by side: the paths they differ in, what each holds, and those of them that can't be taken in at all, whoever says so. */
async function beside(disk: Disk, base: string, to: string) {
  const cwd = disk.cwd;
  const changed = await differ(cwd, base, to);
  const [was, comes] = [await filesOf(cwd, base), await filesOf(cwd, to)];
  const twice = await twins(disk, comes.keys());
  const never = await those(disk, changed, (p) => secretPath(p) || p.split("/").some((x) => x === ".." || x === "." || foldName(x) === ".git") || [was, comes].some((m) => m.get(p)?.mode === "160000") || (comes.has(p) && under(p, twice)));
  return { changed, was, comes, never };
}
/** Of what a server changed, what can't be taken in at all: a secret's name, a repository inside, two names a Mac's disk holds as one. */
export const never = async (cwd: string, base: string, to: string): Promise<string[]> => (await beside(new Disk(cwd), base, to)).never;

/**
  Whether what the server did may go into the folder by itself, with nothing written: the folder still stands at the commit and branch it
  left with, with nothing half done in it; the server made no commit; every path can be taken in; nothing of it steers an agent, runs by
  itself or leads out of the project; no name is only written another way; and each file is as it was when the session left, or already as
  it comes. `base` is the copy that left, `to` the one that came.
*/
export async function mayLand(cwd: string, o: { base: string; to: string; head: string; branch?: string; thereHead: string }): Promise<Landing> {
  const disk = new Disk(cwd);
  const { changed, was, comes, never } = await beside(disk, o.base, o.to);
  const hooks = await hooksIn(cwd);
  const steer = await those(disk, changed, (p) => steers(p, hooks));
  const no = (why: TripBeside, files: string[] = []): Landing => ({ in: false, why, files: files.slice(0, 200), ...(steer.length && why !== "steers" ? { steers: steer.slice(0, 200) } : {}) });
  const at = await standsAt(cwd);
  if (at.head !== o.head || at.branch !== o.branch || (await midway(cwd, process.env))) return no("moved");
  if (o.thereHead !== o.head) return no("commits");
  if (never.length) return no("path", never);
  // A new name that is only an old one written another way, its own or that of a folder over it, is one file on this disk.
  const twice = await twins(disk, [...was.keys(), ...changed.filter((p) => comes.has(p))]);
  const respelled = await those(disk, changed, (p) => comes.has(p) && !was.has(p) && under(p, twice));
  if (respelled.length) return no("names", respelled);
  const links: string[] = [];
  for (const p of changed) {
    if (comes.get(p)?.mode !== "120000") continue;
    const to = await must(cwd, ["cat-file", "blob", comes.get(p)!.sha]);
    const lands = posix.normalize(posix.join(dirname(p), to));
    if (to.startsWith("/") || to.startsWith("~") || /[\\\0\n]/.test(to) || lands === ".." || lands.startsWith("../") || foldName(lands).split("/").includes(".git")) links.push(p);
  }
  const already = new Set(await unlike(cwd, o.to, changed));
  const own = (await unlike(cwd, o.base, changed)).filter((p) => already.has(p));
  // Whatever git doesn't know of that stands where a new file or folder comes. One there already as it comes is this very work, halfway in.
  const fresh = changed.filter((p) => comes.has(p) && !was.has(p) && already.has(p));
  const inway = own.length ? undefined : await untrackedIn(cwd, fresh, process.env);
  if (own.length) return no("changed", own);
  if (inway) return no("inway", [inway]);
  const known = new Set<string>();
  for (const all of [was, comes]) for (const p of all.keys()) {
    if (all === was || !was.has(p)) known.add(foldName(p));
    await disk.rest();
  }
  for (const p of changed) {
    const found = comes.has(p) && kindAt(disk, p) === "folder" ? await strangerIn(disk, p, known) : undefined;
    if (found) return no("inway", [found]);
    await disk.rest();
  }
  if (links.length) return no("links", links);
  if (steer.length) return no("steers", steer);
  return { in: true, files: changed.length };
}

/** Puts `paths` back as a snapshot of this folder has them, and gives those that couldn't be. */
export async function putBack(cwd: string, snapshot: string, paths: string[]): Promise<string[]> {
  const off = await unlike(cwd, snapshot, paths);
  if (!off.length) return [];
  const had = await filesOf(cwd, snapshot, off);
  const as = off.map((path): FileChange => ({ path, status: had.has(path) ? "modified" : "added", added: 0, removed: 0, rel: true }));
  await restore(cwd, snapshot, as).catch(async () => {
    // One that can't be written mustn't keep the others from their place.
    for (const f of as) await restore(cwd, snapshot, [f]).catch(() => {});
  });
  return unlike(cwd, snapshot, off);
}

/** A landing that broke off. `left`: the files that couldn't be put back as they were, or none: then the folder is as it was. */
export class Halfway extends Error {
  readonly left: string[];
  constructor(why: string, left: string[]) {
    super(left.length ? `${why} These couldn't be put back as they were: ${left.slice(0, 10).join(", ")}${left.length > 10 ? ` and ${left.length - 10} more` : ""}.` : `${why} Your files are as they were.`);
    this.left = left;
  }
}
/** The first line of what went wrong, as a sentence. */
const sentence = (e: unknown) => ((s) => (/[.!?]$/.test(s) ? s : `${s}.`))((e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 300));

/**
  Does `work`, which writes `paths` into the folder, or leaves the folder as it was: `keep` is a snapshot of it from right before. What
  stood where the snapshot has nothing (git ignores it) is nobody's to take away again.
*/
export async function orBack<T>(cwd: string, keep: string, paths: string[], work: () => Promise<T>): Promise<T> {
  const had = await filesOf(cwd, keep, paths);
  const disk = new Disk(cwd);
  const theirs = new Set(await those(disk, paths, (p) => !had.has(p) && ![undefined, "folder"].includes(kindAt(disk, p) as undefined)));
  try {
    return await work();
  } catch (e) {
    const back = paths.filter((p) => !theirs.has(p));
    throw new Halfway(sentence(e), await putBack(cwd, keep, back).catch(() => back));
  }
}

/**
  Puts what the server did into the folder (mayLand said it may, or the person), a snapshot of it as it is kept first at `keep`. Done twice
  it ends the same, so a crash halfway is only gone over again. The folder is then read: every path must be the server's, whatever git
  said, or it is put back as it was and this throws (Halfway). The staging area and what git ignores stay as they were.
*/
export async function landIn(cwd: string, o: { base: string; to: string; keep: string }): Promise<FileChange[]> {
  const changed = await differ(cwd, o.base, o.to);
  if (!changed.length) return [];
  const first = !(await refAt(cwd, o.keep));
  // The first one is of the folder as it was: one from after a crash would hold half of this work.
  if (first) {
    if (!(await capture(cwd, o.keep.replace(/^refs\/liner\//, "")))) throw new Error("Couldn't take a snapshot of the folder first, so nothing was put in.");
    // Read again after the moment that took: what was saved in it is the person's.
    const comes = new Set(await unlike(cwd, o.to, changed));
    const own = (await unlike(cwd, o.base, changed)).filter((p) => comes.has(p));
    if (own.length) {
      await git(cwd, ["update-ref", "-d", o.keep]);
      throw new Error(`${own[0]} changed as this was about to go in.`);
    }
  }
  const kept = (await refAt(cwd, o.keep))!;
  try {
    return await orBack(cwd, kept, changed, async () => {
      // Each file the server changed, put as its copy has it: what it made is written, what it took out goes.
      await restore(cwd, o.to, await changes(cwd, o.to, o.base));
      const off = await unlike(cwd, o.to, changed);
      if (off.length) throw new Error(`${off[0]} didn't come out as it was there.`);
      return changes(cwd, o.base, o.to);
    });
  } catch (e) {
    // Whole again: the next try looks at the folder as it is then.
    if (e instanceof Halfway && !e.left.length) await git(cwd, ["update-ref", "-d", o.keep]);
    throw e;
  }
}

/* ---------- The chat ---------- */

/** What of a session's chat goes to the server, and what a server's word may put in it: what was said and done, and nothing that only this Mac can show or act on. */
export const TRIP_KINDS = ["turn", "user", "text", "reasoning", "tool", "plan", "approval", "question", "proposal", "checkpoint", "review", "error", "limit", "notice"] as const satisfies readonly Item["kind"][];
const KINDS = new Set<string>(TRIP_KINDS);

/** Whether a tool's row is about a file with a secret's name: its path, or a word of what it was given. */
const aboutSecret = (x: Extract<Item, { kind: "tool" }>) => Boolean((x.path && secretPath(x.path)) || (x.input && x.input.split(/[\s"'`=:;,(){}<>|&\\]+/).some((w) => w.length > 2 && w.length < 1000 && secretPath(w))));
/** Every text in it with what looks like a key masked (security-checks.ts). */
function masked<T>(v: T): T {
  if (typeof v === "string") return maskText(v) as T;
  if (Array.isArray(v)) return v.map(masked) as T;
  return v && typeof v === "object" ? (Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "id" || k === "kind" || k === "toolId" ? x : masked(x)])) as T) : v;
}
/** A session's name as it goes: it is made of its first message. */
export const titleOf = (title: string) => maskText(title);
/** Items already made ready to go, by what they were made from: a chat is gone over again each minute, and as the Mac falls asleep. */
const ready = new WeakMap<Item, { of: string; goes?: Item }>();

/** One item as it goes: without what a tool read or wrote of a secret file, every key in it masked, a long output cut, attachments by their names alone, and no snapshot, which the server doesn't have. */
export function tripItem(x: Item): Item | undefined {
  if (!KINDS.has(x.kind)) return undefined;
  const of = JSON.stringify(x);
  const had = ready.get(x);
  if (had?.of === of) return had.goes;
  const goes = masked(plainItem(x));
  ready.set(x, { of, goes });
  return goes;
}
function plainItem(x: Item): Item {
  if (x.kind === "tool" && aboutSecret(x)) {
    const { input: _i, output: _o, ...rest } = x;
    return { ...rest, output: "(what this read or wrote stayed on the Mac)" };
  }
  if (x.kind === "tool" && x.output && x.output.length > TRIP_OUTPUT_MAX) return { ...x, output: `${x.output.slice(0, TRIP_OUTPUT_MAX)}\n… (cut off: the rest stayed on the Mac)` };
  if (x.kind === "user" && (x.files?.length || x.edits)) {
    const { files, edits: _e, ...rest } = x;
    return { ...rest, text: [x.text, ...(files ?? []).map((f) => `(attached on the Mac: ${basename(f)})`)].filter(Boolean).join("\n") };
  }
  if (x.kind === "checkpoint") {
    const { from: _f, to: _t, redo: _r, ...rest } = x;
    return rest;
  }
  if (x.kind === "notice" && x.trip) {
    const { trip: _t, ...rest } = x;
    return rest;
  }
  return x;
}

/** A session's chat as it goes, within `max`: past it the oldest turns stay here, and the first message goes all the same. */
export function tripItems(items: readonly Item[], max = TRIP_CHAT_MAX): Item[] {
  const all = items.flatMap((x) => tripItem(x) ?? []);
  const size = (x: Item) => Buffer.byteLength(JSON.stringify(x)) + 1;
  let total = all.reduce((n, x) => n + size(x), 0);
  if (total <= max) return all;
  const first = all.find((x) => x.kind === "user");
  const turns = [...new Set(all.map((x) => x.turn))].sort((a, b) => a - b);
  const gone = new Set<number>();
  for (const turn of turns.slice(0, -1)) {
    if (total <= max) break;
    gone.add(turn);
    total -= all.filter((x) => x.turn === turn && x !== first).reduce((n, x) => n + size(x), 0);
  }
  return all.filter((x) => x === first || !gone.has(x.turn));
}

/** A print of a chat, so both computers know they hold the same one. */
export const chatDigest = (items: readonly Item[]) => createHash("sha256").update(items.map((x) => JSON.stringify(x)).join("\n")).digest("hex");

/** What of a chat the server hasn't: items new or changed since `was`, and those gone. */
export function chatSince(was: readonly Item[] | undefined, now: Item[]): { items: Item[]; drop?: string[]; whole?: true; digest: string } {
  const digest = chatDigest(now);
  if (!was) return { items: now, whole: true, digest };
  const had = new Map(was.map((x) => [x.id, JSON.stringify(x)]));
  const ids = new Set(now.map((x) => x.id));
  const drop = was.filter((x) => !ids.has(x.id)).map((x) => x.id);
  return { items: now.filter((x) => had.get(x.id) !== JSON.stringify(x)), ...(drop.length ? { drop } : {}), digest };
}
/** The chat after such a change, or undefined when it isn't the one the Mac has. */
export function chatWith(was: readonly Item[], c: { items: Item[]; drop?: string[]; whole?: true; digest: string }): Item[] | undefined {
  const gone = new Set(c.drop ?? []);
  const list = c.whole ? [] : was.filter((x) => !gone.has(x.id));
  const at = new Map(list.map((x, i) => [x.id, i]));
  for (const x of c.items) {
    const i = at.get(x.id);
    if (i === undefined) (at.set(x.id, list.length), list.push(x));
    else list[i] = x;
  }
  return chatDigest(list) === c.digest ? list : undefined;
}
