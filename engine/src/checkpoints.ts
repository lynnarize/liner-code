/*
  A snapshot of the working tree before and after every turn, so each turn's changes can be
  shown as a diff and taken back. Snapshots go through a throwaway index, so your staging area
  is never touched, and are kept under refs/liner/ so git's cleanup doesn't drop them.
  Ignored files (node_modules, build output) are left out, as git leaves them out.

  A file that goes through a filter (a repository's own or the person's, but for git-lfs) is kept as it stands on disk, byte for byte,
  and the snapshot says so in its message (RAW): what such a filter takes out as git takes the file in would be gone from what undo gives
  back. It is given back the same way, and one compared with it is taken as it was, so a file doesn't look changed because a filter ran
  for one of the two. Line endings are still git's to turn (core.autocrlf, a text or eol attribute), as SECURITY_MODEL.md says.
*/
import { copyFileSync, existsSync, lstatSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { FileChange, FileDiff } from "../../contracts/src/index.ts";
import { run } from "./exec.ts";
import { askedAhead, filtersOut, filterWords, unsureOf, type Whose } from "./own-git.ts";

let n = 0;
// log.showSignature would print a signed commit's check among what's read back as paths and hashes.
const git = (cwd: string, args: string[], env?: NodeJS.ProcessEnv, input?: string, whose?: Whose) => run("git", ["-c", "log.showSignature=false", ...args], { cwd, env: { ...process.env, ...env }, input, timeout: 120000, git: whose });

/**
  Paths handed to git as names, never as patterns: a file called `*.txt` or `:x` is that file and
  no other.
*/
export const literal = (paths: string[]) => paths.map((p) => `:(literal)${p}`);

/**
  How a patch is asked for when a model reads it, `git apply` takes it or an export keeps it: the
  same whatever your git config says (colors, an external diff tool, textconv filters, other
  prefixes).
*/
export const PATCH = ["--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/"];

/**
  The throwaway index never splits, so writing it can't expire the shared index your own still
  reads. Nor does it ask a file monitor, which knows only your own index, or run a hook, as no git of Liner Code's does (own-git.ts).
*/
const SCRATCH = ["-c", "core.splitIndex=false", "-c", "splitIndex.sharedIndexExpire=never"];

/**
  A failure that's gone a moment later: another git holding a lock, or a file that went between git
  listing it and reading it (a build writing as the snapshot runs).
*/
const transient = (stderr: string) => /unable to create [^\n]*\.lock['"]?: file exists/i.test(stderr) || /(?:unable to stat|lstat\(|error: open\()[^\n]+: no such file or directory/i.test(stderr);

/** A snapshot's git command, tried twice more when it failed for a moment's reason. */
async function steady(cwd: string, args: string[], env?: NodeJS.ProcessEnv, whose?: Whose) {
  for (let i = 0; ; i++) {
    const r = await git(cwd, args, env, undefined, whose);
    if (r.code === 0 || i === 2 || !transient(r.stderr)) return r;
    await new Promise((ok) => setTimeout(ok, 75));
  }
}

/**
  A folder git keeps: inside a work tree, and not one its repository ignores (a project in a home
  folder that is a repository ignoring everything gets no snapshots there, so it isn't a Git project).
*/
export async function isRepo(cwd: string) {
  const r = await git(cwd, ["rev-parse", "--is-inside-work-tree"]);
  if (r.code !== 0 || r.stdout.trim() !== "true") return false;
  return (await git(cwd, ["check-ignore", "-q", "."])).code !== 0;
}

/**
  Where a project's folder sits in its repository: "" at the top, "web/" for a folder inside one
  (a project in a monorepo, or in a home folder that is a repository itself). Paths here are the
  project's own, as the rest of Liner Code reads them.
*/
export async function prefixOf(cwd: string) {
  const r = await git(cwd, ["rev-parse", "--show-prefix"]);
  return r.code === 0 ? r.stdout.trim() : "";
}

/**
  A path from the repository's top (a checkpoint saved before paths were the project's own) made the
  project's own. rel: it already is, so a folder inside named like the project's (mysite/mysite/) stays.
*/
export const local = (path: string, prefix: string, rel?: boolean) => (!rel && prefix && path.startsWith(prefix) ? path.slice(prefix.length) : path);

export async function branchOf(cwd: string) {
  const r = await git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
  return r.code === 0 ? r.stdout.trim() : undefined;
}

/**
  Starts the throwaway index from a copy of the repo's own, so `git add -A` reads only the files
  whose size or time changed since git last looked. Started from HEAD alone it reads every file,
  twice a turn: seconds on a large repo. A copy that marks files to be passed over
  (assume-unchanged, skip-worktree, a sparse checkout) would hide their changes, so then it
  starts from HEAD after all.
*/
async function seed(cwd: string, index: string, env: NodeJS.ProcessEnv, head: boolean, whose?: Whose) {
  try {
    const own = resolve(cwd, (await git(cwd, ["rev-parse", "--git-path", "index"])).stdout.trim());
    // Git trusts a file's size and time only when it's older than the index that recorded them. A
    // copy made now would vouch for a same-size edit made in the second the real index was written,
    // so the copy is dated a second before its source.
    const time = Math.floor(statSync(own).mtimeMs / 1000) - 1;
    if (time > 0) {
      copyFileSync(own, index);
      utimesSync(index, time, time);
      const tags = await git(cwd, [...SCRATCH, "ls-files", "-v"], env, undefined, whose);
      if (tags.code === 0 && !/^(?:[a-z]|S) /m.test(tags.stdout)) return;
    }
  } catch {
    // no index yet
  }
  rmSync(index, { force: true });
  if (head) await git(cwd, [...SCRATCH, "read-tree", "HEAD"], env, undefined, whose);
}

/**
  `git add -A` into the throwaway index. A folder in the project that's a repository of its own with
  no commit yet stops it ("does not have a commit checked out"), so then it's added again without
  those folders. The session's designs (.liner/) are never
  a turn's changes. They're left out with a glob: once .liner/ is ignored too (designs.ts), git
  refuses a plain exclude that names it ("paths are ignored"), and a glob it takes either way.
*/
async function stage(cwd: string, env: NodeJS.ProcessEnv, whose?: Whose) {
  const add = (skip: string[]) => steady(cwd, [...SCRATCH, "add", "-A", "--", ".", ":(exclude,glob)**/.liner/**", ...skip], env, whose);
  if ((await add([])).code === 0) return true;
  const others = await git(cwd, ["ls-files", "--others", "--exclude-standard", "-z", "--", "."], env);
  if (others.code !== 0) return false;
  // Git lists a repository inside as its folder, with a slash; a few dozen at most are worth looking at.
  const folders = others.stdout.split("\0").filter((p) => p.endsWith("/"));
  if (!folders.length || folders.length > 64) return false;
  const skip: string[] = [];
  for (const folder of folders) {
    const sub = join(cwd, folder);
    if (!existsSync(join(sub, ".git"))) continue;
    const head = await git(sub, ["rev-parse", "--verify", "-q", "HEAD"], { GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_INDEX_FILE: undefined });
    if (head.code !== 0) skip.push(`:(exclude,literal)${folder}`);
  }
  return skip.length > 0 && (await add(skip)).code === 0;
}

/** A snapshot's words when files went into it as they stand on disk, past the filters there are, after which those are named, and which files that go through one differed from the last commit then. */
const RAW = "Taken without the repository's filters: ";
type Plain = { filters: string[]; touched: string[] };
/** How a snapshot was taken past the filters; undefined for one taken through them, one from before there was this mark, a commit of yours, and in a repository that has none. */
export async function takenPlain(cwd: string, commit: string): Promise<Plain | undefined> {
  const r = await git(cwd, ["cat-file", "commit", `${commit}^{commit}`]);
  const said = r.code === 0 ? /\n\nLiner Code checkpoint [^\n]*\n\n([^\n]*)/.exec(r.stdout)?.[1] : undefined;
  if (!said?.startsWith(RAW)) return undefined;
  const v = JSON.parse(said.slice(RAW.length)) as Plain | string[];
  return Array.isArray(v) ? { filters: v, touched: [] } : v;
}

/** Which of `paths` (or of every file git tracks here, as the index at hand has it) go through one of `filters`, by the project's own paths. */
export async function through(cwd: string, filters: string[], paths?: string[], env?: NodeJS.ProcessEnv): Promise<Set<string>> {
  if (!filters.length) return new Set();
  const names = paths ?? (await git(cwd, ["ls-files", "-z"], env)).stdout.split("\0").filter(Boolean);
  if (!names.length) return new Set();
  const r = await git(cwd, ["check-attr", "-z", "--stdin", "filter"], env, `${names.join("\0")}\0`);
  // -z: a path, "filter", and its value, each a record.
  const rec = r.stdout.split("\0");
  const out = new Set<string>();
  for (let i = 0; i + 2 < rec.length; i += 3) if (filters.includes(rec[i + 2])) out.add(rec[i]);
  return out;
}

/**
  Said beside changes measured without the repository's filters: a file that goes through one can show as changed though only the
  filter's work is missing, and nothing here can tell those apart without running it. Undefined when none of `paths` is such a file.
*/
export async function lookChanged(cwd: string, paths: string[]): Promise<string | undefined> {
  const out = filtersOut(cwd);
  const [first, ...more] = out.length && paths.length ? await through(cwd, out, paths) : [];
  if (!first) return undefined;
  return `${first}${more.length ? ` and ${more.length} more` : ""} may show as changed without being: ${more.length ? "they go" : "it goes"} through ${filterWords(out)}.`;
}

/** Makes the index at hand forget when it last saw `files`, so they are read again, and kept as they stand on disk. Writing an index may read a file through its filter too, so this is told to leave them out as well. */
async function readAgain(cwd: string, env: NodeJS.ProcessEnv, files: Set<string>) {
  if (!files.size) return;
  const prefix = await prefixOf(cwd);
  const all = await git(cwd, ["ls-files", "-s", "-z", "--full-name"], env, undefined, "raw");
  const again = all.stdout.split("\0").filter((x) => files.has(x.slice(x.indexOf("\t") + 1 + prefix.length)));
  await git(cwd, [...SCRATCH, "update-index", "-z", "--index-info"], env, `${again.join("\0")}\0`, "raw");
}

/** The most the files that go through filters may hold in all for a snapshot to keep them as they stand: past it they are what such a filter keeps out of git (git-annex, a store of its own). */
const PLAIN_MAX = 256 * 1024 * 1024;
const sizeOf = (cwd: string, files: Set<string>) => [...files].reduce((n, f) => n + (lstatSync(join(cwd, f), { throwIfNoEntry: false })?.size ?? 0), 0);

/**
  Captures the working tree as a commit under refs/liner/<name>. Returns the commit, or null. A file that goes through a filter is
  kept as it stands on disk, whoever's the filter and whether you trust the folder or not, but for git-lfs: one that strips a
  notebook's outputs as git takes it in would strip them from what undo gives back. `like`: the snapshot, or commit, this one is to be
  compared with, whose way it takes: against one with the filters' work in it, a commit, they run here too where they may, and where
  they may not a file whose time and size git knows is taken as unchanged. `whose`: "pressed" for one that goes into a folder of the
  person's by their own press, "full" at Full access. `why` hears the reason where there is no snapshot for one that isn't git's.
*/
export async function capture(cwd: string, name: string, o: { like?: string; whose?: "pressed" | "full"; why?: (words: string) => void } = {}): Promise<string | null> {
  await askedAhead(cwd);
  const unsure = unsureOf(cwd, o.whose);
  if (unsure) {
    o.why?.(unsure);
    return null;
  }
  const index = join(tmpdir(), `liner-index-${process.pid}-${n++}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    const every = o.whose === "pressed" ? [] : filtersOut(cwd, "raw");
    const like = o.like && every.length ? await takenPlain(cwd, o.like) : undefined;
    let plain = every.length > 0 && (!o.like || like !== undefined);
    const files = plain ? await through(cwd, every) : new Set<string>();
    if (plain && !o.like && files.size && sizeOf(cwd, files) > PLAIN_MAX) {
      const held = filtersOut(cwd, o.whose);
      if (held.length) {
        o.why?.(`the files that go through ${filterWords(held)}, are too large to keep as they stand`);
        return null;
      }
      plain = false;
    }
    const out = plain ? every : filtersOut(cwd, o.whose);
    const whose: Whose | undefined = out.length ? "raw" : o.whose;
    const head = await git(cwd, ["rev-parse", "--verify", "-q", "HEAD"]);
    // Which of them differ from the last commit, as git sees them: how what a pull brought is told from what the turn wrote (authoredPaths).
    const touched = files.size && head.code === 0 ? (await git(cwd, ["diff", "--name-only", "--relative", "-z", "HEAD"], undefined, undefined, o.whose)).stdout.split("\0").filter((p) => files.has(p)) : [];
    await seed(cwd, index, env, head.code === 0, whose);
    if (plain) await readAgain(cwd, env, files);
    if (!(await stage(cwd, env, whose))) return null;
    const tree = (await steady(cwd, [...SCRATCH, "write-tree"], env, whose)).stdout.trim();
    if (!tree) return null;
    // HEAD is the parent, so a turn that moved HEAD can be told from one that didn't (authoredPaths).
    const args = ["commit-tree", tree, "-F", "-"];
    if (head.code === 0) args.splice(2, 0, "-p", head.stdout.trim());
    const words = `Liner Code checkpoint ${name}\n${plain ? `\n${RAW}${JSON.stringify({ filters: out, touched } satisfies Plain)}\n` : ""}`;
    const commit = (await git(cwd, args, { GIT_AUTHOR_NAME: "Liner Code", GIT_AUTHOR_EMAIL: "checkpoints@liner.local", GIT_COMMITTER_NAME: "Liner Code", GIT_COMMITTER_EMAIL: "checkpoints@liner.local" }, words)).stdout.trim();
    if (!commit) return null;
    if ((await steady(cwd, ["update-ref", `refs/liner/${name}`, commit])).code !== 0) return null;
    return commit;
  } finally {
    rmSync(index, { force: true });
    rmSync(`${index}.lock`, { force: true });
  }
}

/**
  `git diff --numstat -z`, path by path. A rename's counts come with an empty path, then its old and
  new paths as records of their own.
  Without -z, git quotes a name like café.txt as "caf\303\251.txt", which matches no file.
*/
export function numstat(out: string) {
  const counts = new Map<string, [number, number]>();
  const rec = out.split("\0");
  for (let i = 0; i < rec.length; i++) {
    const m = /^(\d+|-)\t(\d+|-)\t/.exec(rec[i]);
    if (!m) continue;
    let path = rec[i].slice(m[0].length);
    if (!path) {
      path = rec[i + 2] ?? "";
      i += 2;
    }
    if (path) counts.set(path, [m[1] === "-" ? 0 : Number(m[1]), m[2] === "-" ? 0 : Number(m[2])]);
  }
  return counts;
}

/**
  What changed between two snapshots, file by file, with line counts, by paths in the project's
  folder. With `turn`, only what the turn itself wrote: a pull, merge or checkout during it brings
  files it didn't (see authoredPaths).
*/
export async function changes(cwd: string, from: string, to: string, o: { turn?: boolean } = {}): Promise<FileChange[]> {
  const args = ["diff", "--relative", "--no-ext-diff", "--no-textconv", "-M", "-z"];
  const [num, names, authored] = await Promise.all([git(cwd, [...args, "--numstat", from, to]), git(cwd, [...args, "--name-status", from, to]), o.turn ? authoredPaths(cwd, from, to) : null]);
  const counts = numstat(num.stdout);
  const out: FileChange[] = [];
  // -z: a status, then its path, or for a rename or copy the old path and the new one.
  const rec = names.stdout.split("\0");
  for (let i = 0; i < rec.length; i++) {
    const code = rec[i][0];
    if (!code || !/^[ACDMRTUX]/.test(rec[i])) continue;
    const two = code === "R" || code === "C";
    const was = two ? rec[i + 1] : undefined;
    const path = rec[i + (two ? 2 : 1)];
    i += two ? 2 : 1;
    if (!path) continue;
    const [added, removed] = counts.get(path) ?? [0, 0];
    const status = code === "A" || code === "C" ? "added" : code === "D" ? "deleted" : code === "R" ? "renamed" : "modified";
    out.push({ path, status, added, removed, rel: true, ...(code === "R" ? { from: was } : {}) });
  }
  // A file neither of whose paths the turn wrote came in with HEAD.
  return authored ? out.filter((f) => authored.has(f.path) || (f.from !== undefined && authored.has(f.from))) : out;
}

/**
  The paths that differ between two snapshots, by paths in the project's folder as `changes` gives
  them, both ends of a rename apart; null when git can't say. Names only, from commits already
  there: nothing in the folder is read (a pair's taken back, sidekick.ts tookBackOf).
*/
export async function changedPaths(cwd: string, from: string, to: string): Promise<Set<string> | null> {
  const r = await git(cwd, ["diff", "--relative", "--no-ext-diff", "--no-renames", "--name-only", "-z", from, to]);
  return r.code === 0 ? new Set(r.stdout.split("\0").filter(Boolean)) : null;
}

/**
  The paths a turn wrote itself when HEAD moved under it (a pull, merge, checkout or rebase), by the
  project's own paths; null when HEAD stayed put, so every change is the turn's. Each snapshot's
  parent is the HEAD it was taken on. What differed from HEAD at either end is the turn's (or
  yours); of the commits that came or went, those made during the turn count, and of a merge only
  its conflict fixes.
*/
export async function authoredPaths(cwd: string, from: string, to: string): Promise<Set<string> | null> {
  const heads = await git(cwd, ["log", "--no-walk=unsorted", "--format=%P %ct", `${from}^{commit}`, `${to}^{commit}`]);
  if (heads.code !== 0) return null;
  const [fromLine = "", toLine = ""] = heads.stdout.trimEnd().split("\n");
  const [start = "", at = ""] = fromLine.split(" ");
  const [end = ""] = toLine.split(" ");
  if (!start || !end || start === end) return null;
  const list = async (args: string[]) => {
    const r = await git(cwd, [...args, "--name-only", "-z", "--no-renames", "--no-ext-diff", "--no-relative"]);
    if (r.code !== 0) throw new Error(r.stderr);
    return r.stdout.split("\0");
  };
  try {
    const lists = await Promise.all([
      list(["diff", start, `${from}^{commit}`]),
      list(["diff", end, `${to}^{commit}`]),
      // Remerge diffs keep a merge's conflict fixes and leave out what merged cleanly.
      list(["log", "--format=", "--diff-merges=remerge", `${end}..${start}`]),
      list(["log", "--format=", "--diff-merges=remerge", `--since=@${at}`, `${start}..${end}`]),
    ]);
    const prefix = await prefixOf(cwd);
    const [before, after, ...rest] = lists.map((l) => l.flatMap((p) => (!p ? [] : !prefix ? [p] : p.startsWith(prefix) ? [p.slice(prefix.length)] : [])));
    // A file kept as it stands differs from the commit by its filter's work alone: only one that git too saw changed then is the turn's, or yours.
    const real = async (paths: string[], snapshot: string) => {
      const plain = paths.length ? await takenPlain(cwd, snapshot) : undefined;
      if (!plain) return paths;
      const files = await through(cwd, plain.filters, paths);
      return paths.filter((p) => !files.has(p) || plain.touched.includes(p));
    };
    return new Set([...(await real(before, from)), ...(await real(after, to)), ...rest.flat()]);
  } catch {
    // An older git without remerge diffs: every change counts, as before.
    return null;
  }
}

const MAX = 400_000;
/** What one diff card holds in all: 60 files of 400,000 characters a side would be tens of MB in one reply. */
const ALL = 4_000_000;
/** `text` cut to `n` characters, never through the middle of an emoji. */
const clip = (text: string, n: number) => {
  const end = n > 0 && /[\ud800-\udbff]/.test(text[n - 1]) ? n - 1 : n;
  return `${text.slice(0, end)}\n… (cut off: the file is larger than the diff view shows)`;
};
async function show(cwd: string, rev: string, path: string, left: { chars: number }) {
  // rev:./path reads from this folder; rev:path would read from the repository's top.
  const r = await git(cwd, ["show", `${rev}:./${path}`]);
  if (r.code !== 0) return undefined;
  const room = Math.min(MAX, left.chars);
  const text = r.stdout.length > room ? clip(r.stdout, room) : r.stdout;
  left.chars = Math.max(0, left.chars - Math.min(r.stdout.length, room));
  return text;
}

/** Each changed file's text before and after, for the diff card, up to what the card holds in all. */
export async function diffFiles(cwd: string, from: string, to: string, files: FileChange[]): Promise<FileDiff[]> {
  const prefix = await prefixOf(cwd);
  const left = { chars: ALL };
  const out: FileDiff[] = [];
  for (const f of files.slice(0, 60)) {
    out.push({
      path: f.path,
      from: f.from,
      status: f.status,
      before: f.status === "added" ? undefined : await show(cwd, from, local(f.from ?? f.path, prefix, f.rel), left),
      after: f.status === "deleted" ? undefined : await show(cwd, to, local(f.path, prefix, f.rel), left),
    });
  }
  return out;
}

/**
  Why files a snapshot holds can't be put back now, or undefined when they can: it was taken through the repository's filters, which
  don't run here any more (its settings changed since you trusted the folder, say), so what came back would be git's form of the file
  and not the file.
*/
async function notWithout(cwd: string, from: string, paths: string[], whose?: Whose): Promise<string | undefined> {
  const out = filtersOut(cwd, whose);
  if (!out.length || (await takenPlain(cwd, from))) return undefined;
  const [first, ...more] = await through(cwd, out, paths);
  return first && `${first}${more.length ? ` and ${more.length} more` : ""} would come back through ${filterWords(out)}. Nothing was put back.`;
}

/**
  Puts the files a turn changed back the way they were before it. Binary files come back intact.
  Throws when it can't, so a turn is never marked undone that wasn't.
*/
export async function restore(cwd: string, from: string, files: FileChange[], whose?: "full") {
  if (!existsSync(cwd)) throw new Error(`${cwd} isn't there any more, so nothing could be put back.`);
  if ((await git(cwd, ["cat-file", "-e", `${from}^{commit}`])).code !== 0) throw new Error("The snapshot from before that turn is gone from the repository, so its files can't be put back.");
  const index = join(tmpdir(), `liner-index-${process.pid}-${n++}`);
  try {
    const prefix = await prefixOf(cwd);
    const back = new Set<string>();
    const drop: string[] = [];
    for (const f of files) {
      if (f.status === "added" || f.status === "renamed") drop.push(local(f.path, prefix, f.rel));
      if (f.status !== "added") back.add(local(f.from ?? f.path, prefix, f.rel));
    }
    // Checked out first, so a failure leaves the turn's new files where they are. Through a
    // throwaway index, so your staging area is never touched.
    if (back.size) {
      const why = await notWithout(cwd, from, [...back], whose);
      if (why) throw new Error(why);
      const r = await git(cwd, ["checkout", from, "--", ...literal([...back])], { GIT_INDEX_FILE: index }, undefined, (await takenPlain(cwd, from)) ? "raw" : whose);
      if (r.code !== 0) throw new Error(`git couldn't put the files back: ${(r.stderr || r.stdout).trim().split("\n").pop() || `exit ${r.code}`}`);
    }
    // A path that's both (a rename onto a name another file left) was just put back, so it stays. A folder here is a repository
    // the turn cloned or made inside the project (git lists one as a single entry): it stays where it is with its own history,
    // and the turn's other new files still go.
    for (const p of drop) if (!back.has(p) && !lstatSync(join(cwd, p), { throwIfNoEntry: false })?.isDirectory()) rmSync(join(cwd, p), { force: true });
  } finally {
    rmSync(index, { force: true });
  }
}

/** A turn to take back: the snapshots around it and the files it changed. */
export type Undo = { from: string; to?: string; files: FileChange[] };

/**
  Of the files these turns changed (newest turn first), the ones that are different now from how
  the newest turn that touched each left it: you edited them since, or a later turn did.
*/
export async function edited(cwd: string, now: string, turns: Undo[], seen = new Set<string>()): Promise<string[]> {
  const prefix = await prefixOf(cwd);
  const out = new Set<string>();
  for (const t of turns) {
    const paths = [...new Set(t.files.flatMap((f) => [f.path, ...(f.from ? [f.from] : [])].map((p) => local(p, prefix, f.rel))))].filter((p) => !seen.has(p));
    for (const p of paths) seen.add(p);
    if (!t.to || !paths.length) continue;
    const r = await git(cwd, ["diff", "--name-only", "-z", "--no-renames", "--relative", "--no-ext-diff", t.to, now, "--", ...literal(paths)]);
    if (r.code !== 0) throw new Error(`git couldn't compare the files with that turn: ${r.stderr.trim().split("\n").pop()}`);
    for (const p of r.stdout.split("\0")) if (p) out.add(p);
  }
  return [...out];
}

/**
  Takes turns back, newest first. The folder as it is now is kept first as a snapshot (returned),
  so the undo can be undone too. Unless `force`, nothing is put back when a file the turns touched
  changed after them, since that change would be lost.
*/
export async function undo(cwd: string, name: string, turns: Undo[], force = false, whose?: "full"): Promise<string> {
  if (!existsSync(cwd)) throw new Error(`${cwd} isn't there any more, so nothing could be put back.`);
  const prefix = await prefixOf(cwd);
  for (const t of turns) {
    const why = await notWithout(cwd, t.from, t.files.flatMap((f) => (f.status === "added" ? [] : [local(f.from ?? f.path, prefix, f.rel)])), whose);
    if (why) throw new Error(why);
  }
  let none = "";
  const now = await capture(cwd, name, { whose, why: (w) => (none = w) });
  if (!now) throw new Error(`Couldn't take a snapshot of the files as they are now, so nothing was put back${none ? `: ${none}` : ""}.`);
  if (!force) {
    // Each turn is compared with a snapshot taken its own way: past the filters, or through them, as those before this rule were.
    const mine = Boolean(await takenPlain(cwd, now));
    const plain = await Promise.all(turns.map(async (t) => (t.to ? Boolean(await takenPlain(cwd, t.to)) : mine)));
    const unlike = turns[plain.indexOf(!mine)]?.to;
    const other = unlike ? await capture(cwd, `${name}-other`, { like: unlike, whose }) : null;
    // Newest first, and a file only once, so the newest turn that touched it says how it was left.
    const changed: string[] = [];
    const seen = new Set<string>();
    for (const [i, t] of turns.entries()) {
      const at = plain[i] !== mine && other ? other : now;
      for (const p of await edited(cwd, at, [t], seen)) changed.push(p);
    }
    if (changed.length) {
      const shown = changed.length > 6 ? `${changed.slice(0, 6).join(", ")} and ${changed.length - 6} more` : changed.join(", ");
      throw new Error(`Changed after that turn: ${shown}. Putting the turn back would overwrite ${changed.length === 1 ? "that change" : "those changes"}, so nothing was put back.`);
    }
  }
  try {
    for (const t of turns) await restore(cwd, t.from, t.files, whose);
  } catch (e) {
    throw new Error(`${e instanceof Error ? e.message : String(e)} The files as they were are kept in refs/liner/${name}.`);
  }
  return now;
}

/**
  Holds snapshots another thread took, under this thread's own name: a fork's copied checkpoints then
  outlive the session they came from, whose refs go when it's deleted.
*/
export async function keep(cwd: string, name: string, commits: string[]) {
  const refs = [...new Set(commits)].map((c, n) => [`refs/liner/${name}/kept-${n}`, c] as const);
  if (!refs.length) return;
  // All in one git, as forget drops them: a long session's fork made hundreds of these one process at a time. A batch that
  // fails fails whole, so then they go one at a time, as before.
  const all = await git(cwd, ["update-ref", "--stdin"], undefined, refs.map(([ref, c]) => `update ${ref} ${c}\n`).join(""));
  if (all.code === 0) return;
  for (const [ref, c] of refs) await git(cwd, ["update-ref", ref, c]);
}

/**
  Drops a thread's snapshots once the thread is gone: all in one git, which a long session's hundreds of refs needed one each
  for. A batch that fails fails whole, so then they go one at a time, as before.
*/
export async function forget(cwd: string, prefix: string) {
  const r = await git(cwd, ["for-each-ref", "--format=%(refname)", `refs/liner/${prefix}`]);
  const refs = r.stdout.split("\n").filter(Boolean);
  if (!refs.length) return;
  const all = await git(cwd, ["update-ref", "--stdin"], undefined, refs.map((ref) => `delete ${ref}\n`).join(""));
  if (all.code === 0) return;
  for (const ref of refs) await git(cwd, ["update-ref", "-d", ref]);
}
