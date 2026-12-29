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
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { FileChange, FileDiff } from "../../contracts/src/index.ts";
import { run } from "./exec.ts";
import { askedAhead, filtersOut, filterWords, unsureOf, type Whose } from "./own-git.ts";

let n = 0;
// log.showSignature would print a signed commit's check among what's read back as paths and hashes.
const git = (cwd: string, args: string[], env?: NodeJS.ProcessEnv, input?: string, whose?: Whose, maxBuffer?: number) => run("git", ["-c", "log.showSignature=false", ...args], { cwd, env: { ...process.env, ...env }, input, timeout: 120000, git: whose, ...(maxBuffer ? { maxBuffer } : {}) });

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
export const RAW = "Taken without the repository's filters: ";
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

/** What stands at a path, or nothing: also where a folder on its way is a file now (ENOTDIR), which throwIfNoEntry doesn't cover. */
function statOf(path: string) {
  try {
    return lstatSync(path, { throwIfNoEntry: false });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOTDIR") return undefined;
    throw e;
  }
}

/** The most the files that go through filters may hold in all for a snapshot to keep them as they stand: past it they are what such a filter keeps out of git (git-annex, a store of its own). */
const PLAIN_MAX = 256 * 1024 * 1024;
const sizeOf = (cwd: string, files: Set<string>) => [...files].reduce((n, f) => n + (statOf(join(cwd, f))?.size ?? 0), 0);

/** The most new content one turn's snapshot may add to the repository: a large file that changes every turn would be kept whole each time, and the disk fills unseen. */
export const SNAP_MOST = 256 * 1024 * 1024;
/**
  Why a snapshot of the folder would add more than `most` to the repository, or undefined where it wouldn't. What git has already, from
  the snapshot before say, adds nothing, and is told only once the sizes alone are over: that reads the files. What git-lfs takes in is
  not counted, as only its pointer goes into git.
*/
async function tooMuch(cwd: string, env: NodeJS.ProcessEnv, most: number, whose?: Whose): Promise<string | undefined> {
  const r = await git(cwd, [...SCRATCH, "ls-files", "-m", "-o", "--exclude-standard", "-z", "--", ".", ":(exclude,glob)**/.liner/**"], env, undefined, whose, 256 * 1024 * 1024);
  if (r.code !== 0) return undefined;
  const sizes = new Map<string, number>();
  let all = 0;
  for (const p of new Set(r.stdout.split("\0"))) {
    const st = p ? statOf(join(cwd, p)) : undefined;
    if (!st?.isFile()) continue;
    sizes.set(p, st.size);
    all += st.size;
  }
  if (all <= most) return undefined;
  for (const p of await through(cwd, ["lfs"], [...sizes.keys()], env)) sizes.delete(p);
  // A name git would read as two lines can't be asked about, so it counts as new.
  const asked = [...sizes.keys()].filter((p) => !/[\n\r]/.test(p));
  const prefix = await prefixOf(cwd);
  const top = (await git(cwd, ["rev-parse", "--show-toplevel"])).stdout.trim() || cwd;
  const shas = asked.length ? (await git(top, ["hash-object", "--stdin-paths"], env, `${asked.map((p) => prefix + p).join("\n")}\n`, whose)).stdout.trim().split("\n") : [];
  if (shas.length === asked.length && asked.length) {
    const has = (await git(cwd, ["cat-file", "--batch-check"], env, `${shas.join("\n")}\n`)).stdout.trim().split("\n");
    const seen = new Set<string>();
    asked.forEach((p, i) => {
      if (!has[i]?.endsWith(" missing") || seen.has(shas[i])) sizes.delete(p);
      seen.add(shas[i]);
    });
  }
  const adds = [...sizes.values()].reduce((a, b) => a + b, 0);
  if (adds <= most) return undefined;
  const [first] = [...sizes].sort((a, b) => b[1] - a[1])[0];
  // No sizes in it: the same words are said once a session, and those would differ every turn.
  return `what changed is too large to keep, ${first} most of all. List it in .gitignore if git doesn't need it`;
}

/**
  Captures the working tree as a commit under refs/liner/<name>. Returns the commit, or null. A file that goes through a filter is
  kept as it stands on disk, whoever's the filter and whether you trust the folder or not, but for git-lfs: one that strips a
  notebook's outputs as git takes it in would strip them from what undo gives back. `like`: the snapshot, or commit, this one is to be
  compared with, whose way it takes: against one with the filters' work in it, a commit, they run here too where they may, and where
  they may not a file whose time and size git knows is taken as unchanged. `whose`: "pressed" for one that goes into a folder of the
  person's by their own press, "full" at Full access. `hold`: files it keeps though git passes over them. `most`: how much it may add to the repository, but for a
  session's first, which the rest are measured from. `why` hears the reason where there is no snapshot for one that isn't git's.
*/
export async function capture(cwd: string, name: string, o: { like?: string; whose?: "pressed" | "full"; hold?: string[]; most?: number; why?: (words: string) => void } = {}): Promise<string | null> {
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
    if (o.most !== undefined && (o.like || (await git(cwd, ["for-each-ref", "--count=1", `refs/liner/${name.split("/")[0]}/`])).stdout.trim())) {
      const much = await tooMuch(cwd, env, o.most, whose);
      if (much) {
        o.why?.(much);
        return null;
      }
    }
    if (!(await stage(cwd, env, whose))) return null;
    if (o.hold?.length && (await steady(cwd, [...SCRATCH, "add", "-f", "--", ...literal(o.hold)], env, whose)).code !== 0) return null;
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

/** A path as a disk that has one name for many spellings takes it (a Mac's does): its case, and an accent written in one way or in two, make no other file. By way of capitals, as letters with two small forms (ſ, s) are one there too. */
export const foldName = (path: string) => path.normalize("NFC").toUpperCase().toLowerCase().normalize("NFC");
const lastOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** How long work on a turn's files goes on, in milliseconds, before the rest of the engine has its turn: another session's words, a Stop, the window. */
const STRETCH = 10;
/**
  A folder as work on thousands of its files needs it, asked no more than once for what holds for all of them: which folders are links,
  and the names each one has. A folder read again for each file in it stood the whole engine still for most of a minute. `rest` ends a
  stretch, and what was known then is only known still where nobody else wrote meanwhile: links are looked at again, and a folder whose own
  time moved on is read again.
*/
export class Disk {
  readonly cwd: string;
  private since = performance.now();
  private links = new Map<string, string | null>();
  private lists = new Map<string, { names: Set<string>; folded?: Map<string, string[]>; time?: bigint }>();
  /** The folders whose list is right in this stretch. */
  private sure = new Set<string>();
  constructor(cwd: string) {
    this.cwd = cwd;
  }
  /** Something to wait for once a stretch is over, or undefined while it isn't. */
  rest(): Promise<void> | undefined {
    if (performance.now() - this.since < STRETCH) return undefined;
    for (const folder of this.sure) this.lists.get(folder)!.time = this.timeOf(folder);
    this.sure.clear();
    this.links.clear();
    return new Promise((ok) =>
      setImmediate(() => {
        this.since = performance.now();
        ok();
      }),
    );
  }
  private timeOf(folder: string) {
    try {
      return statSync(join(this.cwd, folder), { bigint: true }).mtimeNs;
    } catch {
      return undefined;
    }
  }
  /** The first link among the folders over a path. What is under it is somewhere else's: nothing is written, renamed or removed there. */
  linkOver(path: string): string | undefined {
    const folder = folderOf(path);
    if (!folder) return undefined;
    let link = this.links.get(folder);
    if (link === undefined) this.links.set(folder, (link = this.linkOver(folder) ?? (statOf(join(this.cwd, folder))?.isSymbolicLink() ? folder : null)));
    return link ?? undefined;
  }
  private listOf(folder: string) {
    let list = this.lists.get(folder);
    if (list && this.sure.has(folder)) return list;
    if (!list || list.time === undefined || list.time !== this.timeOf(folder)) {
      let names: string[] = [];
      try {
        names = readdirSync(join(this.cwd, folder));
      } catch {
        // not a folder, or gone: no name is there
      }
      this.lists.set(folder, (list = { names: new Set(names) }));
    }
    this.sure.add(folder);
    return list;
  }
  /** A path's last name as the disk has it, or undefined when nothing of that name is there, in any spelling. */
  spelled(path: string): string | undefined {
    const [name, list] = [lastOf(path), this.listOf(folderOf(path))];
    if (list.names.has(name)) return name;
    if (!list.folded) {
      list.folded = new Map();
      for (const x of list.names) list.folded.set(foldName(x), [...(list.folded.get(foldName(x)) ?? []), x]);
    }
    const alike = list.folded.get(foldName(name)) ?? [];
    return alike.find((x) => x.normalize("NFC") === name.normalize("NFC")) ?? alike[0];
  }
  /** Told that a name was given another spelling here. */
  respelled(path: string, now: string) {
    const [name, list] = [lastOf(path), this.listOf(folderOf(path))];
    list.names.delete(name);
    list.names.add(now);
    list.folded?.set(foldName(now), [...(list.folded.get(foldName(now)) ?? []).filter((x) => x !== name), now]);
  }
}

/** Something in a folder that isn't one of `known` (folded): what would be thrown away with it as a file takes its place. */
export async function strangerIn(disk: Disk, folder: string, known: ReadonlySet<string>): Promise<string | undefined> {
  for (const e of readdirSync(join(disk.cwd, folder), { withFileTypes: true })) {
    const at = `${folder}/${e.name}`;
    const found = e.isDirectory() ? await strangerIn(disk, at, known) : known.has(foldName(at)) ? undefined : at;
    if (found) return found;
    await disk.rest();
  }
  return undefined;
}

/**
  Why putting `back` in place and taking `drop` away would touch what isn't these files, or undefined: a folder over one is a link now,
  or a file comes where a folder holds something else, which git would throw away whole, or where a folder comes with files of its own. A
  link or a folder these files are about themselves (a turn that put one in the other's place) is no such thing.
*/
export async function inTheWay(cwd: string, back: Iterable<string>, drop: Iterable<string>): Promise<string | undefined> {
  const disk = new Disk(cwd);
  const [comes, goes] = [new Set(back), [...drop]];
  const own = new Set<string>();
  for (const list of [comes, goes]) for (const path of list) {
    own.add(foldName(path));
    await disk.rest();
  }
  for (const list of [comes, goes]) for (const path of list) {
    const link = disk.linkOver(path);
    if (link && !own.has(foldName(link))) return `${link} is a link here`;
    await disk.rest();
  }
  const fine = new Set<string>();
  for (const path of comes) {
    for (let at = folderOf(path); at && !fine.has(at); at = folderOf(at)) {
      if (comes.has(at)) return `${path} is in the way of ${at}`;
      fine.add(at);
    }
    const st = disk.linkOver(path) ? undefined : statOf(join(cwd, path));
    // A repository of its own that comes back as the one entry it is stays a folder.
    const stranger = st?.isDirectory() && !existsSync(join(cwd, path, ".git")) ? await strangerIn(disk, path, own) : undefined;
    if (stranger) return `${stranger} is in the way of ${path}`;
    await disk.rest();
  }
  return undefined;
}

/** What taking turns back does to a folder: the files that come back, by the snapshot each comes from, and those that go, which that snapshot hasn't. */
type Plan = { from: string; back: Set<string>; drop: string[] }[];
/**
  The plan for `turns`, given and gone through newest first. Each file is in it once, as the oldest of them that touched it found it: nothing
  is ever left as it was between two turns, and all of it can be looked at before the first file is written.
*/
function planOf(turns: Undo[], prefix: string): Plan {
  const settled = new Set<string>();
  const plan: Plan = [];
  for (const t of [...turns].reverse()) {
    const step = { from: t.from, back: new Set<string>(), drop: [] as string[] };
    const its: string[] = [];
    for (const f of t.files) {
      const [is, was] = [local(f.path, prefix, f.rel), local(f.from ?? f.path, prefix, f.rel)];
      if ((f.status === "added" || f.status === "renamed") && !settled.has(is)) step.drop.push(is);
      if (f.status !== "added" && !settled.has(was)) step.back.add(was);
      its.push(is, was);
    }
    for (const path of its) settled.add(path);
    plan.push(step);
  }
  return plan.reverse();
}

/** Of `paths`, those the rules at hand have git pass over. */
async function ignored(cwd: string, paths: string[], how: string[] = [], env?: NodeJS.ProcessEnv): Promise<string[]> {
  // The "./" is for a name git would read as a pattern (`:x`): this command takes no literal ones.
  const r = await git(cwd, ["check-ignore", ...how, "-z", "--stdin"], env, `${paths.map((p) => `./${p}`).join("\0")}\0`, "raw");
  // 1: none of them is.
  if (r.code > 1) throw new Error(r.stderr.trim().split("\n").pop() || `git check-ignore: exit ${r.code}`);
  return r.stdout.split("\0").filter(Boolean).map((p) => p.slice(2));
}

/**
  Of `paths`, those that git passed over at `from`, by the .gitignore files there were then and by your own rules. A file like .env is in
  no snapshot, so one that shows as new in a turn may only have been let in by it: the turn took its line out of .gitignore, or added it
  to git by force. No snapshot says whether it stood here before, so an undo leaves it where it is.
*/
async function passedOver(cwd: string, prefix: string, from: string, paths: string[]): Promise<Set<string>> {
  // A snapshot that is gone is said where the plan is looked at (mayPutBack).
  if (!paths.length || (await git(cwd, ["cat-file", "-e", `${from}^{commit}`])).code !== 0) return new Set();
  const top = (await git(cwd, ["rev-parse", "--show-toplevel"])).stdout.trim() || cwd;
  // The rules as they were, alone in a folder of their own, which git is told is the project: those that stand in the project are the turn's.
  const rules = mkdtempSync(join(tmpdir(), "liner-rules-"));
  const env = { GIT_WORK_TREE: rules, GIT_INDEX_FILE: join(rules, ".git-index") };
  try {
    const had = [...(await filesOf(top, from)).keys()].filter((p) => p === ".gitignore" || p.endsWith("/.gitignore"));
    if (had.length) {
      const r = await git(cwd, ["checkout", from, "--", ":(top,glob)**/.gitignore"], env, undefined, "raw");
      if (r.code !== 0) throw new Error(r.stderr);
    }
    // One no snapshot holds (it is passed over itself, or stands above the project) is as good as it was. One the turn made is not.
    const its = new Set(paths);
    const seen = new Set<string>();
    for (const p of paths) for (let at = folderOf(prefix + p); !seen.has(at); at = folderOf(at)) {
      seen.add(at);
      const file = at ? `${at}/.gitignore` : ".gitignore";
      const to = join(rules, file);
      if (existsSync(to) || (file.startsWith(prefix) && its.has(file.slice(prefix.length))) || !statOf(join(top, file))?.isFile()) continue;
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(join(top, file), to);
    }
    return new Set((await ignored(cwd, paths.map((p) => prefix + p), ["--no-index"], env)).map((p) => p.slice(prefix.length)));
  } catch (e) {
    throw new Error(`git couldn't say which files it passed over before that turn, so nothing was put back: ${(e instanceof Error ? e.message : String(e)).trim().split("\n").pop()}`);
  } finally {
    rmSync(rules, { recursive: true, force: true });
  }
}

/** Of the files a plan writes over, those that git passes over now and that aren't as it would write them: no snapshot of the folder would hold what is in them. */
async function unheld(cwd: string, prefix: string, plan: Plan): Promise<string[]> {
  const out: string[] = [];
  const disk = new Disk(cwd);
  for (const s of plan) {
    const there: string[] = [];
    for (const p of s.back) {
      if (["file", "exec", "link"].includes(kindAt(disk, p) ?? "")) there.push(p);
      await disk.rest();
    }
    if (!there.length) continue;
    const over = await ignored(cwd, there);
    if (!over.length) continue;
    const top = (await git(cwd, ["rev-parse", "--show-toplevel"])).stdout.trim() || cwd;
    for (const p of await unlike(top, s.from, over.map((x) => prefix + x))) out.push(p.slice(prefix.length));
  }
  return out;
}

/** Throws where a plan can't be carried out whole, before anything is written. */
async function mayPutBack(cwd: string, plan: Plan, whose?: "full") {
  for (const from of new Set(plan.map((s) => s.from))) if ((await git(cwd, ["cat-file", "-e", `${from}^{commit}`])).code !== 0) throw new Error("The snapshot from before that turn is gone from the repository, so its files can't be put back.");
  const stops = await inTheWay(cwd, plan.flatMap((s) => [...s.back]), plan.flatMap((s) => s.drop));
  if (stops) throw new Error(`${stops}. Nothing was put back.`);
  for (const s of plan) {
    const why = s.back.size ? await notWithout(cwd, s.from, [...s.back], whose) : undefined;
    if (why) throw new Error(why);
  }
}

/** Carries out a plan (mayPutBack said it may). */
async function putBack(cwd: string, plan: Plan, whose?: "full") {
  // Checked out first, so a failure leaves the turn's new files where they are. Through a
  // throwaway index, so your staging area is never touched, and one for each snapshot, as two may hold a file and a folder of one name.
  for (const s of plan) {
    if (!s.back.size) continue;
    const index = join(tmpdir(), `liner-index-${process.pid}-${n++}`);
    try {
      // The names are the snapshot's own: on a Mac git would write their accents the other way first, and not find them.
      const r = await git(cwd, ["-c", "core.precomposeunicode=false", "checkout", s.from, "--", ...literal([...s.back])], { GIT_INDEX_FILE: index }, undefined, (await takenPlain(cwd, s.from)) ? "raw" : whose);
      if (r.code !== 0) throw new Error(`git couldn't put the files back: ${(r.stderr || r.stdout).trim().split("\n").pop() || `exit ${r.code}`}`);
    } finally {
      rmSync(index, { force: true });
    }
  }
  // A path that's both (a rename onto a name another file left) was just put back, so it stays. A folder here is a repository
  // the turn cloned or made inside the project (git lists one as a single entry): it stays where it is with its own history,
  // and the turn's other new files still go.
  // Nor is there anything to take away under what is a file again: rmSync would say so as a fault, though all of it is back.
  // One of another spelling than a file just put back is that very file on a disk that has one name for both, and one the disk has under
  // another case than this is somebody else's. A link that just came back stands over what was in the folder it took the place of.
  const disk = new Disk(cwd);
  const back = new Set<string>();
  const twins = new Map<string, string>();
  for (const s of plan) for (const p of s.back) {
    back.add(p);
    twins.set(foldName(p), p);
    await disk.rest();
  }
  /** What went, by its folded name, and the folders those were in as they were called. */
  const went = new Map<string, string[]>();
  const left = new Set<string>();
  for (const s of plan) for (const p of s.drop) {
    await disk.rest();
    const folded = foldName(p);
    if (twins.has(folded)) went.set(folded, [...(went.get(folded) ?? []), p]);
    for (let at = folderOf(p); at && !left.has(at); at = folderOf(at)) left.add(at);
    const st = back.has(p) || disk.linkOver(p) ? undefined : statOf(join(cwd, p));
    if (!st || st.isDirectory()) continue;
    const twin = twins.has(folded) ? statOf(join(cwd, twins.get(folded)!)) : undefined;
    if (twin && twin.ino === st.ino && twin.dev === st.dev) continue;
    if (disk.spelled(p)?.normalize("NFC") !== lastOf(p).normalize("NFC")) continue;
    rmSync(join(cwd, p), { force: true });
  }
  for (const p of back) {
    await disk.rest();
    if (went.size && went.get(foldName(p))?.some((d) => d !== p)) respell(disk, p, left);
  }
}

/** Gives a file just put back, and the folders over it that were only named in another case, the names it was put back under: the disk keeps an old spelling of a folder that is there. */
function respell(disk: Disk, path: string, left: ReadonlySet<string>) {
  for (let end = path.indexOf("/"); ; end = path.indexOf("/", end + 1)) {
    const at = end < 0 ? path : path.slice(0, end);
    const [is, want] = [disk.spelled(at), lastOf(at)];
    const old = is && `${at.slice(0, at.length - want.length)}${is}`;
    // A folder the rest of the project still calls by the old name keeps it.
    if (old && is !== want && (end < 0 || left.has(old))) {
      try {
        renameSync(join(disk.cwd, old), join(disk.cwd, at));
        disk.respelled(old, want);
      } catch {
        // only a spelling: the file is there under either
      }
    }
    if (end < 0) return;
  }
}

/**
  Puts the files a turn changed back the way they were before it. Binary files come back intact.
  Throws when it can't, so a turn is never marked undone that wasn't. Nothing but these files is touched: a name is taken for a file
  only as the disk takes it, so one that differs in its case alone isn't removed as the "other" one, and what stands under a link or in
  the place of a file stops it before anything is written (inTheWay).
*/
export async function restore(cwd: string, from: string, files: FileChange[], whose?: "full") {
  if (!existsSync(cwd)) throw new Error(`${cwd} isn't there any more, so nothing could be put back.`);
  const plan = planOf([{ from, files }], await prefixOf(cwd));
  await mayPutBack(cwd, plan, whose);
  await putBack(cwd, plan, whose);
}

/* ---------- What stands in a folder, against a commit ---------- */

/** Each file of a commit, by its path from the repository's top: its mode and blob. */
export async function filesOf(cwd: string, commit: string, paths?: string[]) {
  const out = new Map<string, { mode: string; sha: string }>();
  // Named one by one past the length a command line holds.
  const ask = paths && paths.length <= 500 ? ["--", ...paths] : [];
  const r = await git(cwd, ["--literal-pathspecs", "ls-tree", "-r", "-z", "--full-tree", commit, ...ask], undefined, undefined, undefined, 256 * 1024 * 1024);
  if (r.code !== 0) throw new Error(`git ls-tree: ${r.stderr.trim().split("\n").pop()}`);
  const disk = new Disk(cwd);
  for (const line of r.stdout.split("\0")) {
    const m = /^(\d+) \w+ ([0-9a-f]+)\t([\s\S]+)$/.exec(line);
    if (m) out.set(m[3], { mode: m[1], sha: m[2] });
    await disk.rest();
  }
  return out;
}

/** What stands at a path on the disk, as git would name it: a file, a link, a folder, or nothing (also under what is a file). Under a folder that is a link it is somewhere else's, which git would put a folder in place of. */
export function kindAt(disk: Disk, path: string): "file" | "exec" | "link" | "folder" | "other" | undefined {
  try {
    if (disk.linkOver(path)) return "other";
    const st = lstatSync(join(disk.cwd, path));
    return st.isSymbolicLink() ? "link" : st.isDirectory() ? "folder" : st.isFile() ? (st.mode & 0o100 ? "exec" : "file") : "other";
  } catch {
    return undefined;
  }
}

/**
  Of `paths`, those that don't stand on the disk as `commit` has them; `cwd` is the repository's top. A path the commit lacks must have
  nothing there; a folder there counts as nothing, since the files in it are paths of their own, and so does a file the commit has under
  another spelling of that name, which on a Mac's disk is the same one. What git ignores is read like any other file. Nothing is written.
*/
export async function unlike(cwd: string, commit: string, paths: string[]): Promise<string[]> {
  if (!paths.length) return [];
  const want = await filesOf(cwd, commit, paths);
  // Whether a file may be run counts only where git goes by it here.
  const modes = (await git(cwd, ["config", "--bool", "core.fileMode"])).stdout.trim() !== "false";
  const disk = new Disk(cwd);
  const out = new Set<string>();
  const read: string[] = [];
  let names: Set<string> | undefined;
  for (const p of paths) {
    await disk.rest();
    const w = want.get(p);
    const is = kindAt(disk, p);
    if (!w) {
      if (is === undefined || is === "folder") continue;
      if (!names) {
        names = new Set();
        for (const x of (await filesOf(cwd, commit)).keys()) {
          names.add(foldName(x));
          await disk.rest();
        }
      }
      // Under a link that the commit has too, it is what that link points at: nothing of this folder's.
      const link = is === "other" ? disk.linkOver(p) : undefined;
      if (!names.has(foldName(p)) && !(link && names.has(foldName(link)))) out.add(p);
      continue;
    }
    if (is === undefined || is === "folder" || is === "other" || (is === "link") !== (w.mode === "120000")) out.add(p);
    else if (is === "link") {
      const to = readlinkSync(join(cwd, p));
      const blob = `blob ${Buffer.byteLength(to)}\0${to}`;
      if (createHash(w.sha.length === 64 ? "sha256" : "sha1").update(blob).digest("hex") !== w.sha) out.add(p);
    } else if (modes && (is === "exec") !== (w.mode === "100755")) out.add(p);
    // A name git would read as two lines can't be asked about: taken as changed, which keeps it.
    else if (/[\n\r]/.test(p)) out.add(p);
    else read.push(p);
  }
  if (read.length) {
    // Read as `git add` would, line endings and all; and, where that isn't it, byte for byte: git leaves a file it has with its own line
    // endings alone, which it can't tell from a name alone.
    const other = async (paths: string[], how: string[]) => {
      if (!paths.length) return [];
      const r = await git(cwd, ["hash-object", ...how, "--stdin-paths"], undefined, `${paths.join("\n")}\n`);
      const shas = r.stdout.trim().split("\n");
      if (r.code !== 0 || shas.length !== paths.length) throw new Error("git couldn't read every file.");
      return paths.filter((p, i) => shas[i] !== want.get(p)!.sha);
    };
    for (const p of await other(await other(read, []), ["--no-filters"])) out.add(p);
  }
  return paths.filter((p) => out.has(p));
}

const some = (paths: string[]) => (paths.length > 6 ? `${paths.slice(0, 6).join(", ")} and ${paths.length - 6} more` : paths.join(", "));
/** How the files of a plan stand after it broke off, in words, or undefined when all of it was done all the same. `now`: the snapshot from right before. */
async function brokenOff(cwd: string, plan: Plan, prefix: string, now: string): Promise<string | undefined> {
  const top = (await git(cwd, ["rev-parse", "--show-toplevel"])).stdout.trim() || cwd;
  const all = [...new Set(plan.flatMap((s) => [...s.back, ...s.drop]))].sort();
  const not = new Set<string>();
  for (const s of plan) for (const p of await unlike(top, s.from, [...new Set([...s.back, ...s.drop])].map((x) => prefix + x))) not.add(p.slice(prefix.length));
  if (!not.size) return undefined;
  // Neither as the turn found it nor as it stood: git takes a file away before it writes it again.
  const broken = new Set((await unlike(top, now, [...not].map((x) => prefix + x))).map((x) => x.slice(prefix.length)));
  const [is, isnt] = [all.filter((p) => !not.has(p)), all.filter((p) => not.has(p) && !broken.has(p))];
  const said = !is.length ? "Nothing was put back." : isnt.length ? `Put back: ${some(is)}. Not put back: ${some(isnt)}.` : `Put back: ${some(is)}.`;
  return broken.size ? `${said} Left broken: ${some([...broken].sort())}.` : said;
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
  changed after them, since that change would be lost. Every turn is looked at before the first file is written, so one that can't be
  put back leaves the newer ones as they are, and where writing breaks off all the same it says which files are back and which aren't.
  A file that git passed over before those turns stays (passedOver), unless `all` says that each of them came with the turns.
*/
export async function undo(cwd: string, name: string, turns: Undo[], force = false, whose?: "full", all = false): Promise<string> {
  if (!existsSync(cwd)) throw new Error(`${cwd} isn't there any more, so nothing could be put back.`);
  const prefix = await prefixOf(cwd);
  const plan = planOf(turns, prefix);
  for (const s of plan) {
    const why = await notWithout(cwd, s.from, [...s.back], whose);
    if (why) throw new Error(why);
  }
  if (!all) {
    for (const s of plan) {
      const stays = await passedOver(cwd, prefix, s.from, s.drop);
      if (stays.size) s.drop = s.drop.filter((p) => !stays.has(p));
    }
  }
  let none = "";
  const hold = await unheld(cwd, prefix, plan);
  const now = await capture(cwd, name, { whose, hold, why: (w) => (none = w) });
  if (!now) throw new Error(`Couldn't take a snapshot of the files as they are now, so nothing was put back${none ? `: ${none}` : ""}.`);
  if (!force) {
    // Each turn is compared with a snapshot taken its own way: past the filters, or through them, as those before this rule were.
    const mine = Boolean(await takenPlain(cwd, now));
    const plain = await Promise.all(turns.map(async (t) => (t.to ? Boolean(await takenPlain(cwd, t.to)) : mine)));
    const unlike = turns[plain.indexOf(!mine)]?.to;
    const other = unlike ? await capture(cwd, `${name}-other`, { like: unlike, whose, hold }) : null;
    // Newest first, and a file only once, so the newest turn that touched it says how it was left.
    const changed: string[] = [];
    const seen = new Set<string>();
    for (const [i, t] of turns.entries()) {
      const at = plain[i] !== mine && other ? other : now;
      for (const p of await edited(cwd, at, [t], seen)) changed.push(p);
    }
    if (changed.length) {
      throw new Error(`Changed after that turn: ${some(changed)}. Putting the turn back would overwrite ${changed.length === 1 ? "that change" : "those changes"}, so nothing was put back.`);
    }
  }
  const off = (e: unknown, how?: string) => {
    const why = ((s) => (/[.!?]$/.test(s) ? s : `${s}.`))(e instanceof Error ? e.message : String(e));
    return new Error(`${how ? `${why} ${how}` : why} The files as they were are kept in refs/liner/${name}.`);
  };
  await mayPutBack(cwd, plan, whose).catch((e: unknown) => {
    throw off(e);
  });
  try {
    await putBack(cwd, plan, whose);
  } catch (e) {
    const how = await brokenOff(cwd, plan, prefix, now).catch(() => "Some files may be back and others not.");
    // All of it is as it should be, whatever was said on the way.
    if (how) throw off(e, how);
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
