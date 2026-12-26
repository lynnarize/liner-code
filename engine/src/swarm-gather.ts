/*
  A team's work coming together in the session's folder (swarm.ts calls this once everyone is done). The app does it, never an agent, and
  what comes in stays uncommitted: the person's HEAD, branch, index and stash are not written.

  Everything here goes by four commits, none on a branch of the person's. `base`: the folder as an agent's worktree began. `tip`: that
  worktree as it is now. `S`: the folder as it is now, its unsaved edits and new files with it. `R`: S with every tip's changes in it.
  Only what differs between S and R is written, and only where the disk still holds what S holds.

  - Merging happens in an empty repository of the app's own (Bench), whose settings are nobody's: a merge driver, filter, hook or file
    watcher that the project names, or that an agent put in its .gitattributes, has nothing here to start it.
  - Pictures of folders are taken with every filter left out (own-git.ts "raw"), so a file is taken, compared and written byte for byte.
  - Writing is all or nothing. What stands there is copied first, then a journal is flushed to disk, then each file is moved aside, looked
    at once more, and the new one put where nothing stands. A crash at any point is taken back by the journal on the next start.
  - Where something can't be known for sure it refuses (Ask) and the person decides. Nothing is ever taken for theirs to lose.
*/
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, closeSync, constants, copyFileSync, existsSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { writeAtomic } from "./atomic.ts";
import { Disk, foldName, RAW, strangerIn } from "./checkpoints.ts";
import { run } from "./exec.ts";
import { midway, NO_HOOKS, signerOf } from "./land.ts";
import { MADE_AGAIN } from "./maintenance.ts";
import { filtersOut, headCommit, unsureOf } from "./own-git.ts";

/** It can't be done without the person: why, in plain words for them. Nothing in their folder was changed. */
export class Ask extends Error {}
/** The folder changed while this was being made ready: looked at again from the start. */
export class Moved extends Error {}
/** Git said no where nothing better is known: said with whose work it was, where that is known (partOf). */
class GitNo extends Ask {
  readonly line: string;
  constructor(line: string) {
    super(`Git couldn't look at the team's work: ${line}. ${SAFE}`);
    this.line = line;
  }
}

const SAFE = "Nothing in your folder was changed.";
const envOf = () => ({ ...process.env, GIT_TERMINAL_PROMPT: "0" });
const SIGNED = { GIT_AUTHOR_NAME: "Liner Code", GIT_AUTHOR_EMAIL: "checkpoints@liner.local", GIT_COMMITTER_NAME: "Liner Code", GIT_COMMITTER_EMAIL: "checkpoints@liner.local" };
const ROOM = 256 * 1024 * 1024;
/** The app's own git here: no hook, no signature, and no filter but git-lfs, whoever trusts the folder and at Full access too. */
const git = (cwd: string, args: string[], env: NodeJS.ProcessEnv = {}, input = "") => run("git", [...NO_HOOKS, ...args], { cwd, env: { ...envOf(), ...env }, input, timeout: 300_000, maxBuffer: ROOM, git: "raw" });
const lastLine = (r: { stdout: string; stderr: string; code: number }) => (r.stderr || r.stdout).trim().split("\n").filter((l) => !/^hint:/.test(l)).pop()?.replace(/^(?:fatal|error):\s*/, "") || `git stopped (${r.code})`;
async function must(cwd: string, args: string[], env?: NodeJS.ProcessEnv, input?: string) {
  const r = await git(cwd, args, env, input);
  if (r.code !== 0) throw new GitNo(lastLine(r));
  return r.stdout;
}
let n = 0;
const scratchIndex = () => join(tmpdir(), `liner-gather-${process.pid}-${n++}-${randomBytes(4).toString("hex")}`);
/** Does `work` with an index of its own, which goes after: the person's is only ever read. */
async function withIndex<T>(work: (env: { GIT_INDEX_FILE: string }) => Promise<T>): Promise<T> {
  const index = scratchIndex();
  try {
    return await work({ GIT_INDEX_FILE: index });
  } finally {
    for (const f of [index, `${index}.lock`]) rmSync(f, { force: true });
  }
}

/** Names in a sentence: "a.ts", "a.ts and b.ts", "a.ts, b.ts and 3 more". */
export function named(list: string[], max = 3) {
  const all = [...new Set(list)];
  if (all.length > max) return `${all.slice(0, max - 1).join(", ")} and ${all.length - max + 1} more`;
  return all.length < 2 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

/* ---------- Looking ---------- */

export type Place = { top: string; head: string; branch: string };
/** Where the session's folder stands. `full`: the session has Full access, where the repository's own settings count. Throws where nothing may be written there now: something of the person's half done, no branch, or settings that aren't known to start nothing. */
export async function placeOf(folder: string, full = false): Promise<Place> {
  const top = (await git(folder, ["rev-parse", "--show-toplevel"])).stdout.trim();
  if (!top) throw new Ask(`This session's folder isn't there, or isn't a git repository now. ${SAFE}`);
  const unsure = unsureOf(top, full ? "full" : undefined);
  if (unsure) throw new Ask(`Liner Code can't write here safely: ${unsure}. ${SAFE}`);
  const open = await midway(folder, envOf());
  if (open) throw new Ask(`Your folder is in the middle of a ${open}. Finish it or cancel it, then press Try again. ${SAFE}`);
  const at = await standsAt(top);
  if (!at.branch) throw new Ask(`Your folder isn't on a branch now. Switch it to one, then press Try again. ${SAFE}`);
  if (!at.head) throw new Ask(`Your folder has no commit yet, so there is nothing to compare with. ${SAFE}`);
  return { top, head: at.head, branch: at.branch };
}
async function standsAt(top: string) {
  const [head, branch] = await Promise.all([git(top, ["rev-parse", "--verify", "-q", "HEAD^{commit}"]), git(top, ["symbolic-ref", "-q", "HEAD"])]);
  return { head: head.stdout.trim(), branch: branch.stdout.trim() };
}

/**
  A folder as it stands, as a commit on no branch: its unsaved edits and new files, not what git ignores, nor Liner Code's own .liner/, which
  is never a change of anyone's (checkpoints.ts). `root` is a worktree's top. Where a filter is named for any file, every file is read
  again from the disk, over `seed` (what it is compared with): an index would answer with the filter's form for a file it knows, which
  then looked like a change to the person's own bytes. A sparse checkout's left-out files stay as the index has them.
*/
export async function picture(root: string, seed = "HEAD"): Promise<string> {
  return withIndex(async (env) => {
    const own = (await must(root, ["rev-parse", "--path-format=absolute", "--git-path", "index"])).trim();
    const tags = existsSync(own) ? (await must(root, ["ls-files", "-v", "-z"])).split("\0").filter(Boolean) : [];
    if (filtersOut(root, "raw").length || !existsSync(own) || tags.some((t) => /^[a-z] /.test(t))) {
      await must(root, [...KEEP, "read-tree", seed], env);
      const out = new Set(tags.filter((t) => /^s /i.test(t)).map((t) => t.slice(2)));
      if (out.size) {
        const has = (await must(root, ["ls-files", "-z"], env)).split("\0").filter((p) => out.has(p));
        if (has.length) await must(root, [...KEEP, "update-index", "--skip-worktree", "-z", "--stdin"], env, `${has.join("\0")}\0`);
      }
    } else {
      // Dated a second before its source, so an edit of the same size in the second the index was written is still read.
      const time = Math.floor(statSync(own).mtimeMs / 1000) - 1;
      copyFileSync(own, env.GIT_INDEX_FILE);
      utimesSync(env.GIT_INDEX_FILE, Math.max(1, time), Math.max(1, time));
    }
    await addAll(root, KEEP, [":(exclude,glob)**/.liner/**"], env);
    const tree = (await must(root, [...KEEP, "write-tree"], env)).trim();
    return commitOf(root, tree, "HEAD");
  });
}
/** Folders inside that are repositories of their own and that this one doesn't track (someone's `git init` or clone): no part of it, and one with no commit yet stops `git add`. */
async function reposIn(root: string, env?: NodeJS.ProcessEnv) {
  return (await must(root, ["ls-files", "--others", "--exclude-standard", "-z"], env)).split("\0").filter((p) => p.endsWith("/") && existsSync(join(root, p, ".git"))).map((p) => p.slice(0, -1));
}
/** `git add -A` of all but those and `not`. What lies outside a sparse checkout's folders counts too: without being told, git passes it over or stops. */
async function addAll(root: string, set: string[], not: string[], env?: NodeJS.ProcessEnv) {
  const args = ["--", ".", ...not, ...(await reposIn(root, env)).map((p) => `:(exclude,literal)${p}`)];
  let r = await git(root, [...set, "add", "-A", "--sparse", ...args], env);
  // A git from before 2.34 doesn't know the word, and adds them anyway.
  if (r.code !== 0 && /unknown option.*sparse/i.test(r.stderr)) r = await git(root, [...set, "add", "-A", ...args], env);
  if (r.code !== 0) throw new GitNo(lastLine(r));
}
/** The throwaway index never splits, so writing it can't expire the shared one the person's own still reads. */
const KEEP = ["-c", "core.splitIndex=false", "-c", "splitIndex.sharedIndexExpire=never"];
async function commitOf(cwd: string, tree: string, parent?: string, env: NodeJS.ProcessEnv = {}) {
  return (await must(cwd, ["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", "Liner Code: a team's work"], { ...env, ...SIGNED })).trim();
}
export const sameTree = async (cwd: string, a: string, b: string) => {
  const [x, y] = (await must(cwd, ["rev-parse", `${a}^{tree}`, `${b}^{tree}`])).trim().split("\n");
  return x === y;
};

type Entry = { mode: string; sha: string };
type Change = { path: string; was?: Entry; now?: Entry };
const NONE = "000000";
/** What differs between two commits or trees, file by file, a rename as the two paths it is. */
export async function differ(cwd: string, a: string, b: string, env?: NodeJS.ProcessEnv): Promise<Change[]> {
  const rec = (await must(cwd, ["diff-tree", "-r", "-z", "--raw", "--no-renames", "--no-abbrev", `${a}^{tree}`, `${b}^{tree}`], env)).split("\0");
  const out: Change[] = [];
  for (let i = 0; i + 1 < rec.length; i += 2) {
    const [m1, m2, s1, s2] = rec[i].replace(/^:/, "").split(" ");
    out.push({ path: rec[i + 1], ...(m1 !== NONE ? { was: { mode: m1, sha: s1 } } : {}), ...(m2 !== NONE ? { now: { mode: m2, sha: s2 } } : {}) });
  }
  return out;
}
/** How many files differ between two commits. */
export const changedBetween = async (cwd: string, a: string, b: string) => (await differ(cwd, a, b)).length;
async function pathsIn(cwd: string, commit: string, env?: NodeJS.ProcessEnv) {
  return (await must(cwd, ["ls-tree", "-r", "-z", "--name-only", "--full-tree", commit], env)).split("\0").filter(Boolean);
}
/** `commit` with these paths as given (none: taken out), as another commit. */
async function withEntries(cwd: string, commit: string, set: { path: string; entry?: Entry }[], env: NodeJS.ProcessEnv = {}) {
  if (!set.length) return commit;
  return withIndex(async (index) => {
    const all = { ...env, ...index };
    await must(cwd, ["read-tree", commit], all);
    const zero = "0".repeat(commit.length);
    // What goes first, or a file coming where a folder was would find it still there.
    const lines = [...set.filter((x) => !x.entry), ...set.filter((x) => x.entry)].map((x) => (x.entry ? `${x.entry.mode} ${x.entry.sha}\t${x.path}\0` : `0 ${zero}\t${x.path}\0`));
    await must(cwd, ["update-index", "-z", "--index-info"], all, lines.join(""));
    return commitOf(cwd, (await must(cwd, ["write-tree"], all)).trim(), undefined, env);
  });
}

/** Whether a name leads into a .git folder as some disk reads it: any case, the letters HFS+ passes over, NTFS's short name. */
const gitName = (part: string) => /^(?:\.git|git~1)[. ]*$/.test(foldName(part.replace(/[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g, "")));
const badPath = (path: string) => path.startsWith("/") || path.split("/").some((x) => !x || x === "." || x === ".." || gitName(x)) || (process.platform === "win32" && /[\\:]/.test(path));
/** Whether a link at `path` leads out of the project or into its .git. */
const leadsOut = (path: string, to: string) => {
  const at = posix.normalize(posix.join(posix.dirname(path), to));
  return /^[/~]/.test(to) || /[\\\0]/.test(to) || at === ".." || at.startsWith("../") || at.split("/").some(gitName);
};

/* ---------- An agent's work ---------- */

export type Work = { name: string; /** What the person reads for it, where that isn't its name: "the lead". */ called?: string; branch: string; wt: string; /** The commit its branch began at. */ start: string; /** The folder as the worktree began, byte for byte; the same as `start` where no filter is named. */ base?: string };
export type Part = { name: string; called?: string; base: string; tip: string };
/** Something of an agent's work that doesn't come in, in words, and where it stays. */
export type Stay = { what: string; many?: true; where: "branch" | "worktree" };
const who = (w: { name: string; called?: string }) => w.called ?? `@${w.name}`;
/** The same where it opens a sentence. */
const opens = (w: { name: string; called?: string }) => who(w).replace(/^[a-z]/, (c) => c.toUpperCase());

/** One agent's work as a part, or none when its worktree holds nothing new. `stays`: what of it doesn't come in. `seen`: the worktree as it was looked at. Nothing is written in its worktree. */
export async function partOf(w: Work): Promise<{ part?: Part; stays: Stay[]; seen: string }> {
  try {
    return await lookAt(w);
  } catch (e) {
    throw e instanceof GitNo ? new Ask(`${opens(w)}'s work couldn't be read from its worktree (${w.wt}): ${e.line}. ${SAFE}`) : e;
  }
}
/** What tests, checkers and tools leave behind by themselves, beside what a build makes again (MADE_AGAIN): nothing anyone would miss. Not the like of .env or data. */
const LEFT_BEHIND = /^(?:\.(?:pytest_cache|mypy_cache|ruff_cache|pytype|tox|nox|hypothesis|ipynb_checkpoints|eslintcache|stylelintcache|prettiercache|nyc_output|coverage|coverage\..+|vite|vite-temp|svelte-kit|angular|astro|expo|docusaurus|sass-cache|rpt2_cache|rts2_cache.*|parcel-cache|webpack|swc|nx|phpunit\.cache|phpunit\.result\.cache|php-cs-fixer\.cache|bundle|dart_tool|kotlin|build|terraform)|htmlcov|test-results|playwright-report|bower_components|jspm_packages|site-packages|[^/]+\.egg-info|Thumbs\.db|.+\.(?:log|tsbuildinfo|py[co]|class|o|obj|swp|swo|profraw|gcda|gcno))$/;
/** What git ignores in a worktree, but for those: on no branch, so it would go with the worktree. */
export async function ignoredIn(wt: string): Promise<string[]> {
  const ask = async (args: string[]) => (await must(wt, ["ls-files", "--others", "--ignored", "--exclude-standard", ...args])).split("\0").filter((p) => p && !LINERS.test(p) && !p.split("/").some((x) => MADE_AGAIN.test(x) || LEFT_BEHIND.test(x)));
  const out: string[] = [];
  // A folder is named whole, whatever is in it: looked into, as it may hold nothing but such leftovers.
  for (const p of await ask(["--directory", "--no-empty-directory", "-z"])) if (!p.endsWith("/") || (await ask(["-z", "--", `:(literal)${p}`])).length) out.push(p);
  return out;
}
/** What was written in a worktree since `seen`, by path. */
export const wroteSince = async (w: Work, seen: string) => (await differ(w.wt, seen, await picture(w.wt, w.base ?? w.start))).map((c) => c.path).filter((p) => !LINERS.test(p));
/** Liner Code's own folder: in no picture until the agent's branch has it, and never part of what comes in. */
const LINERS = /(?:^|\/)\.liner\//;

async function lookAt(w: Work): Promise<{ part?: Part; stays: Stay[]; seen: string }> {
  if (!existsSync(w.wt)) throw new Ask(`${who(w)}'s worktree is no longer on disk (${w.wt}). ${SAFE}`);
  // Its branch is the way back, and what is on another one or on none would be on no way at all.
  const on = (await git(w.wt, ["symbolic-ref", "-q", "HEAD"])).stdout.trim().replace(/^refs\/heads\//, "");
  if (on !== w.branch) throw new Ask(`${opens(w)}'s worktree is on ${on || "no branch"}, not on its own, ${w.branch}. Bring that work onto ${w.branch} in ${w.wt}, then press Try again. ${SAFE}`);
  // Taken as files, a merge it left open would come in with git's marks in it.
  if ((await must(w.wt, ["ls-files", "-u", "-z"])).length) throw new Ask(`${opens(w)} left a merge half done in its worktree (${w.wt}). Have it finish that, then press Try again. ${SAFE}`);
  const head = (await must(w.wt, ["rev-parse", "--verify", "-q", "HEAD^{commit}"])).trim();
  let base = w.base ?? w.start;
  if ((await git(w.wt, ["merge-base", "--is-ancestor", w.start, head])).code !== 0) {
    // It took its branch back behind where it began (a reset, an amend): measured from there, the commits it stepped over would read as taken out.
    base = (await git(w.wt, ["merge-base", w.start, head])).stdout.trim();
    if (!base) throw new Ask(`${opens(w)}'s branch and your folder share no history. ${SAFE}`);
  }
  const seen = await picture(w.wt, base);
  let tip = seen;
  const changed = await differ(w.wt, base, tip);
  const stays: Stay[] = [];
  // A repository it made or cloned in there is no change to this one, added to git or not: it stays where it is, whole.
  const own = (p: string) => lstatSync(join(w.wt, p, ".git"), { throwIfNoEntry: false })?.isDirectory() === true;
  const repos = [...new Set([...(await reposIn(w.wt)), ...changed.filter((c) => !c.was && c.now?.mode === "160000" && own(c.path)).map((c) => c.path)])];
  if (repos.length) stays.push({ what: `${named(repos.map((p) => `${p}/`))}, ${repos.length === 1 ? "a git repository of its own," : "git repositories of their own,"}`, ...(repos.length > 1 ? { many: true as const } : {}), where: "worktree" });
  const sub = changed.find((c) => !repos.includes(c.path) && (c.was?.mode === "160000" || c.now?.mode === "160000"));
  if (sub) throw new Ask(`${opens(w)} changed ${sub.path}, a separate repository inside your project (a submodule), and that can't be brought over. ${SAFE}`);
  const bad = changed.find((c) => badPath(c.path));
  if (bad) throw new Ask(`${opens(w)} made ${bad.path}, a name that can't be written safely. ${SAFE}`);
  // A link it made that leads out of the project (its node_modules put beside yours, say) would be a door for whatever writes there next.
  const doors: { path: string; entry?: Entry }[] = [];
  const out: { path: string; entry?: Entry }[] = changed.filter((c) => repos.includes(c.path) || LINERS.test(c.path)).map((c) => ({ path: c.path, entry: c.was }));
  for (const c of changed) if (c.now?.mode === "120000" && !LINERS.test(c.path) && leadsOut(c.path, await must(w.wt, ["cat-file", "blob", c.now.sha]))) doors.push({ path: c.path, entry: c.was });
  if (doors.length) stays.push({ what: `${named(doors.map((d) => d.path))}, ${doors.length === 1 ? "a link" : "links"} out of the project,`, ...(doors.length > 1 ? { many: true as const } : {}), where: "branch" });
  if (doors.length || out.length) tip = await withEntries(w.wt, tip, [...doors, ...out]);
  // Liner Code's own folder is in no picture, as in no turn's changes: said, so it isn't lost unseen.
  const inLiner = (await git(w.wt, ["status", "--porcelain", "-z", "--untracked-files=all", "--", ":(glob)**/.liner/**"])).stdout || (await git(w.wt, ["diff", "--name-only", w.start, head, "--", ":(glob)**/.liner/**"])).stdout;
  if (inLiner.trim()) stays.push({ what: "what it wrote in .liner/", where: "branch" });
  const ignored = await ignoredIn(w.wt);
  if (ignored.length) stays.push({ what: `${named(ignored)}, which git ignores,`, ...(ignored.length > 1 ? { many: true as const } : {}), where: "worktree" });
  return { ...(changed.length > doors.length + out.length ? { part: { name: w.name, ...(w.called ? { called: w.called } : {}), base, tip } } : {}), stays, seen };
}

/** Puts all that is in an agent's worktree on its branch, as it is on disk: the way back, once the worktree goes. No hook and no filter of the project's runs, since both can be files the agent wrote. */
export async function keepOnBranch(w: Pick<Work, "name" | "wt">, role: string) {
  if (!(await must(w.wt, ["status", "--porcelain", "-z", "--untracked-files=all"])).length) return;
  await addAll(w.wt, [], []);
  const r = await git(w.wt, ["commit", "--no-verify", "-m", `Swarm @${w.name}: ${role}`], await signerOf(w.wt, envOf()));
  // What only looked changed leaves nothing to commit.
  if (r.code !== 0 && (await must(w.wt, ["diff", "--cached", "--name-only"])).trim()) throw new Ask(`@${w.name}'s work couldn't be kept on its branch: ${lastLine(r)}. ${SAFE}`);
}
/** Puts a joining worktree away with its branch: all of it was made of what the agents' own branches hold. Forced, as it may stand in the middle of the joining. */
export async function dropWorktree(top: string, wt: string | undefined, branch: string | undefined) {
  if (wt) await git(top, ["worktree", "remove", "--force", "--", wt]);
  await git(top, ["worktree", "prune"]);
  if (branch && !(wt && existsSync(wt))) await git(top, ["update-ref", "-d", `refs/heads/${branch}`]);
}
/** Whether the project names a filter: git's own look at a worktree would then run it, and it can be a script the agent changed. */
export const hasFilters = (folder: string) => filtersOut(folder, "raw").length > 0;

/* ---------- Merging, in nobody's folder ---------- */

/** An empty repository that shares the project's objects and none of its settings. */
export type Bench = { dir: string; env: NodeJS.ProcessEnv; old?: boolean };
export async function benchFor(top: string, dir: string, old = false): Promise<Bench> {
  const [objects, format, head] = [(await must(top, ["rev-parse", "--path-format=absolute", "--git-path", "objects"])).trim(), (await git(top, ["rev-parse", "--show-object-format"])).stdout.trim() || "sha1", (await must(top, ["rev-parse", "HEAD"])).trim()];
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const none = process.platform === "win32" ? "NUL" : "/dev/null";
  const alone = { GIT_CONFIG_GLOBAL: none, GIT_CONFIG_NOSYSTEM: "1" };
  await must(dir, ["init", "-q", "--bare", "--template=", ...(format === "sha1" ? [] : [`--object-format=${format}`]), "."], alone);
  // The person's last commit says how files merge (binary, union): never an agent's own edit of that, and a driver it names isn't set up here.
  return { dir, env: { ...alone, ...SIGNED, GIT_DIR: dir, GIT_OBJECT_DIRECTORY: objects, GIT_ATTR_SOURCE: head }, old };
}

/** A path two sides changed that git couldn't join: what each side has. */
type Raw = { path: string; ours?: Entry; theirs?: Entry };
/** What the marks in a joined file call a side. The @ keeps a name like "head" from being read as something of git's own. */
const label = (name: string) => `@${name}`;
/** `labels`: both sides' (label). */
async function merge3(b: Bench, base: string, ours: string, theirs: string, labels: [string, string]): Promise<{ tip: string; raw: Raw[] }> {
  if (!b.old) {
    // Made as a small history of their own, so git finds `base` as where they parted whatever the real histories are.
    const from = await commitOf(b.dir, `${base}^{tree}`, undefined, b.env);
    const [o, t] = [await commitOf(b.dir, `${ours}^{tree}`, from, b.env), await commitOf(b.dir, `${theirs}^{tree}`, from, b.env)];
    await must(b.dir, ["update-ref", `refs/heads/${labels[0]}`, o], b.env);
    await must(b.dir, ["update-ref", `refs/heads/${labels[1]}`, t], b.env);
    const r = await git(b.dir, ["-c", "merge.directoryRenames=true", "-c", "merge.conflictStyle=diff3", "merge-tree", "--write-tree", "--no-messages", "-z", ...labels], b.env);
    const [tree, ...rec] = r.stdout.split("\0");
    if ((r.code === 0 || r.code === 1) && /^[0-9a-f]{40,64}$/.test(tree)) {
      const raw = new Map<string, Raw>();
      for (const line of rec) {
        const m = /^(\d+) ([0-9a-f]+) ([123])\t([\s\S]+)$/.exec(line);
        if (!m) continue;
        const at = raw.get(m[4]) ?? { path: m[4] };
        if (m[3] !== "1") at[m[3] === "2" ? "ours" : "theirs"] = { mode: m[1], sha: m[2] };
        raw.set(m[4], at);
      }
      if (r.code === 1 && !raw.size) throw new Ask(`Git couldn't join the work and didn't say where. ${SAFE}`);
      return { tip: await commitOf(b.dir, tree, undefined, b.env), raw: [...raw.values()] };
    }
    // A git from before 2.38 has no such command. Any other failure is one to stop at.
    if (!/^usage: |unknown (?:option|switch)/im.test(r.stderr)) throw new Ask(`Git couldn't join the work: ${lastLine(r)}. ${SAFE}`);
    b.old = true;
  }
  return fileByFile(b, base, ours, theirs, labels);
}

/** The same with an older git: each path by itself, with no eye for renames, so a file one side renamed and the other changed is a clash rather than a guess. */
async function fileByFile(b: Bench, base: string, ours: string, theirs: string, labels: [string, string]): Promise<{ tip: string; raw: Raw[] }> {
  const mine = new Map((await differ(b.dir, base, ours, b.env)).map((c) => [c.path, c]));
  const raw: Raw[] = [];
  const set: { path: string; entry?: Entry }[] = [];
  const file = (e?: Entry) => Boolean(e?.mode.startsWith("100"));
  const theirsOf = await differ(b.dir, base, theirs, b.env);
  // What the other side takes out, and this one left as it was, is in nobody's way.
  const goes = new Set(theirsOf.filter((c) => !c.now && !mine.has(c.path)).map((c) => c.path));
  const has = new Set((await pathsIn(b.dir, ours, b.env)).filter((p) => !goes.has(p)));
  const folders = new Set([...has].flatMap((p) => p.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"))));
  for (const c of theirsOf) {
    const m = mine.get(c.path);
    // A file where the other side has a folder, or the other way round.
    const crossed = c.now && (folders.has(c.path) || c.path.split("/").slice(0, -1).some((_, i, all) => has.has(all.slice(0, i + 1).join("/"))));
    if (crossed) raw.push({ path: c.path, theirs: c.now });
    else if (!m) set.push({ path: c.path, entry: c.now });
    else if (m.now?.sha === c.now?.sha && m.now?.mode === c.now?.mode) continue;
    else if (!file(m.now) || !file(c.now) || (c.was && !file(c.was))) raw.push({ path: c.path, ours: m.now, theirs: c.now });
    else {
      // Taken out by git itself: read here as text, a file that isn't UTF-8 would come back changed.
      const out = async (sha?: string) => {
        if (sha) return join(b.dir, (await must(b.dir, ["unpack-file", sha], b.env)).trim());
        const empty = join(b.dir, `.empty-${n++}`);
        writeFileSync(empty, "");
        return empty;
      };
      const [o, a, t] = [await out(m.now!.sha), await out(c.was?.sha), await out(c.now!.sha)];
      const r = await git(b.dir, ["merge-file", "--diff3", "-L", labels[0], "-L", "before", "-L", labels[1], o, a, t], b.env);
      const mode = m.now!.mode !== (c.was?.mode ?? m.now!.mode) ? m.now!.mode : c.now!.mode;
      if (r.code >= 0 && r.code < 128) set.push({ path: c.path, entry: { mode, sha: (await must(b.dir, ["hash-object", "-w", "--no-filters", o], b.env)).trim() } });
      if (r.code !== 0) raw.push({ path: c.path, ours: m.now, theirs: c.now });
      for (const f of [o, a, t]) rmSync(f, { force: true });
    }
  }
  return { tip: await withEntries(b.dir, ours, set, b.env), raw };
}

/**
  Something two agents changed in the same place, as it stands in the joining worktree. With `sides` there are no marks in the file, since
  there is no joining a picture, or a file one of them deleted: each one's version lies beside it, and it is settled once those are gone.
*/
export type Clash = { path: string; labels: [string, string]; sides?: string[]; /** The file had lines like git's marks before. */ marksOfItsOwn?: true; /** It had a line of seven = signs before. */ barsOfItsOwn?: true };
const MARK = /^(?:<{7}|\|{7}|>{7})(?: |\r?$)/m;
const BAR = /^={7}\r?$/m;

/** Joins every part onto `onto` in turn. */
export async function joinAll(b: Bench, onto: string, parts: Part[]): Promise<{ tip: string; clashes: Clash[] }> {
  let tip = onto;
  const clashes = new Map<string, Clash>();
  const text = (sha: string) => must(b.dir, ["cat-file", "blob", sha], b.env);
  for (const [i, p] of parts.entries()) {
    const labels: [string, string] = [label(i === 1 ? parts[0].name : p.name === "the-others" ? "so-far" : "the-others"), label(p.name)];
    const merged = await merge3(b, p.base, tip, p.tip, labels);
    tip = merged.tip;
    if (!merged.raw.length) continue;
    const set: { path: string; entry?: Entry }[] = [];
    const now = new Map((await must(b.dir, ["ls-tree", "-r", "-z", "--full-tree", tip], b.env)).split("\0").flatMap((l) => ((m) => (m ? [[m[3], { mode: m[1], sha: m[2] }] as [string, Entry]] : []))(/^(\d+) \w+ ([0-9a-f]+)\t([\s\S]+)$/.exec(l))));
    for (const c of merged.raw) {
      const odd = [c.ours, c.theirs].some((e) => e && !e.mode.startsWith("100"));
      if (odd) throw new Ask(`${labels[1]} and another agent changed ${c.path} in ways that can't be joined (a link or a repository inside). ${SAFE}`);
      const at = now.get(c.path);
      const marked = at && c.ours && c.theirs && (await text(at.sha)).split("\n").some((l) => l.trimEnd() === `>>>>>>> ${labels[1]}`);
      const before = marked ? [await text(c.ours!.sha), await text(c.theirs!.sha)] : [];
      const had = clashes.get(c.path);
      if (marked && !had?.sides) {
        clashes.set(c.path, { path: c.path, labels, ...(before.some((t) => MARK.test(t)) ? { marksOfItsOwn: true } : {}), ...(before.some((t) => BAR.test(t)) ? { barsOfItsOwn: true } : {}) });
        continue;
      }
      const sides = [...(had?.sides ?? [])];
      for (const [e, who] of [[c.ours, labels[0]], [c.theirs, labels[1]]] as const) {
        if (!e) continue;
        const plain = `${c.path}.from-${who.slice(1)}`;
        let name = plain;
        for (let k = 2; now.has(name); k++) name = `${plain}-${k}`;
        now.set(name, e);
        sides.push(name);
        set.push({ path: name, entry: e });
      }
      if (at) set.push({ path: c.path });
      clashes.set(c.path, { path: c.path, labels, sides });
    }
    tip = await withEntries(b.dir, tip, set, b.env);
  }
  return { tip, clashes: [...clashes.values()] };
}

/** The parts on top of the folder as it is, or where that can't be: throws Ask where the person's own changes are in the way, gives the clashes where only agents are. */
export async function onFolder(b: Bench, top: string, folder: string, parts: Part[]): Promise<{ tip: string; clashes: Clash[] }> {
  // Each by itself first: a clash there is with what the person has, which no agent may settle.
  for (const p of parts) {
    const alone = await merge3(b, p.base, folder, p.tip, ["@your.folder", label(p.name)]);
    if (!alone.raw.length) {
      if (parts.length === 1) return { tip: alone.tip, clashes: [] };
      continue;
    }
    const disk = new Disk(top);
    // A file on one side where the other has a folder: git calls the file by another name then, which nobody gave it.
    const crossed = alone.raw.map((c) => {
      const plain = c.path.replace(/~(?:@your\.folder|@[a-z0-9_-]+)(?:_\d+)?$/, "");
      return plain !== c.path || thingAt(join(top, plain)) === "other" ? plain : over(plain).find((up) => typeof thingAt(join(top, up)) === "object");
    }).find(Boolean);
    if (crossed) throw new Ask(`${crossed} is a file for one of you and a folder for the other, in your folder and in ${who(p)}'s work. Rename one of the two, then press Try again. ${SAFE}`);
    // Gone from what git knows of the folder, and still on the disk: theirs, kept out of git.
    const kept = alone.raw.find((c) => !c.ours && disk.spelled(c.path) !== undefined);
    if (kept) throw new Ask(ownWords(kept.path));
    const gone = alone.raw.filter((c) => !c.ours).map((c) => c.path);
    if (gone.length === alone.raw.length) throw new Ask(`${opens(p)} changed ${named(gone)}, which your folder no longer has. Put ${gone.length === 1 ? "it" : "them"} back, then press Try again, or ask for that work to be redone. ${SAFE}`);
    const same = named(alone.raw.map((c) => c.path));
    // Saved in a commit it clashes all the same, so committing it is no way out.
    throw new Ask(`You and ${who(p)} changed the same place in ${same}. Stash or undo your change to ${same}, then press Try again. ${SAFE}`);
  }
  return joinAll(b, folder, parts);
}
const ownWords = (path: string) => `Your folder has its own ${path}, which git doesn't track, and this work would replace it. Move it or rename it, then press Try again. ${SAFE}`;

/* ---------- What two agents changed in the same place ---------- */

/** A worktree on a branch of its own that begins at `from`, with nothing of the project's run as it is made. */
export async function addWorktree(top: string, wt: string, branch: string, from: string) {
  await git(top, ["worktree", "prune"]);
  const r = await git(top, ["worktree", "add", "-q", "-b", branch, "--", wt, from]);
  if (r.code !== 0) throw new Ask(`Couldn't make a worktree: ${lastLine(r)}. ${SAFE}`);
}
/** Puts the joined work, its clashes in it, into a worktree that stands at the folder's own picture. */
export async function layOut(wt: string, folder: string, joined: string) {
  await must(wt, ["read-tree", "-m", "-u", folder, joined]);
}
/** The files still not settled in the joining worktree. `joined`: the work as it was laid out there, so a mark that moved to another file with its text is found too. */
export async function unsettled(wt: string, clashes: Clash[], joined?: string): Promise<string[]> {
  const out = new Set((await must(wt, ["ls-files", "-u", "-z"])).split("\0").filter(Boolean).map((l) => l.slice(l.indexOf("\t") + 1)));
  for (const c of clashes) {
    if (c.sides) {
      if (c.sides.some((s) => existsSync(join(wt, s)))) out.add(c.path);
      continue;
    }
    let text = "";
    try {
      text = readFileSync(join(wt, c.path), "utf8");
    } catch {
      // Settled by taking it out.
    }
    const left = c.marksOfItsOwn ? text.split("\n").some((l) => [`<<<<<<< ${c.labels[0]}`, `>>>>>>> ${c.labels[1]}`].includes(l.trimEnd())) : MARK.test(text);
    if (left || (!c.barsOfItsOwn && BAR.test(text))) out.add(c.path);
  }
  const marks = new Set(clashes.filter((c) => !c.sides).flatMap((c) => [`<<<<<<< ${c.labels[0]}`, `>>>>>>> ${c.labels[1]}`]));
  if (joined && marks.size)
    for (const c of await differ(wt, joined, await picture(wt))) {
      if (!c.now?.mode.startsWith("100") || out.has(c.path)) continue;
      if ((await must(wt, ["cat-file", "blob", c.now.sha])).split("\n").some((l) => marks.has(l.trimEnd()))) out.add(c.path);
    }
  return [...out];
}

/* ---------- Writing into the folder ---------- */

type Thing = { kind: "file" | "link"; mode: number; /** A file's sha256, a link's target. */ is: string };
type Step = { path: string; was?: Thing; now?: Thing; /** Its number, for its files in the journal's folder and in the room. */ n: number };
/** Written before the first file is touched. `writing`: taken back on the next start. `written`: all of it is in, and only the bookkeeping is left. */
export type Journal<T = unknown> = { v: 1; id: string; threadId: string; top: string; /** The commit the folder stood at: moved since, what is on the disk is the person's own doing. */ head?: string; room: string; state: "writing" | "written"; at: number; steps: Step[]; made: string[]; gone: { path: string; mode: number }[]; note: T; stuck?: string[] };

export const journalsIn = (home: string) => join(home, "gather");

/** Read in pieces, so a file of any size can be asked about. */
function digest(file: string) {
  const hash = createHash("sha256");
  const buf = Buffer.allocUnsafe(1024 * 1024);
  const fd = openSync(file, "r");
  try {
    for (let got = readSync(fd, buf, 0, buf.length, null); got > 0; got = readSync(fd, buf, 0, buf.length, null)) hash.update(buf.subarray(0, got));
  } finally {
    closeSync(fd);
  }
  return hash.digest("hex");
}
/** What is at a place, or undefined for nothing; "other" for a folder or anything that is no file and no link. */
function thingAt(file: string): Thing | "other" | undefined {
  let st: ReturnType<typeof lstatSync>;
  try {
    st = lstatSync(file);
  } catch (e) {
    if (["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "")) return undefined;
    throw e;
  }
  if (st.isSymbolicLink()) return { kind: "link", mode: 0, is: readlinkSync(file) };
  return st.isFile() ? { kind: "file", mode: st.mode & 0o7777, is: digest(file) } : "other";
}
const alike = (a: Thing | "other" | undefined, b: Thing | undefined) => a === b || (typeof a === "object" && b !== undefined && a.kind === b.kind && a.is === b.is && a.mode === b.mode);
/** The same, but under a name the disk has only in another spelling there is nothing: on a Mac's disk `A.txt` finds `a.txt`. */
const thingNamed = (top: string, path: string) => {
  const at = join(top, path);
  const is = thingAt(at);
  if (is === undefined) return is;
  try {
    const name = path.slice(path.lastIndexOf("/") + 1).normalize("NFC");
    return readdirSync(dirname(at)).some((x) => x.normalize("NFC") === name) ? is : undefined;
  } catch {
    return is;
  }
};
const flush = (file: string) => {
  try {
    const fd = openSync(file, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    // a folder some systems won't flush: as safe as the system makes it
  }
};
/** A copy that shares the disk's own blocks where it can. */
const copy = (from: string, to: string) => copyFileSync(from, to, constants.COPYFILE_FICLONE);
/** Puts a file where nothing stands, and fails where something does. */
function place(from: string, to: string) {
  try {
    linkSync(from, to);
    unlinkSync(from);
  } catch (e) {
    // A disk without hard links: the look and the move are then two steps, one after the other.
    if (!["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EMLINK"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
    if (thingAt(to) !== undefined) throw new Moved(to);
    renameSync(from, to);
  }
}
const deepFirst = (a: string, b: string) => b.split("/").length - a.split("/").length;

/** Every file of `path` over it, from the top down. */
const over = (path: string) => path.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"));

/**
  Puts the folder from S to R: all of it, or none. `still` is asked last, before the first file is touched, and throws or answers false
  where it should not go on. `ready` is done once everything has been looked at and nothing written yet. `onStep` is told of every step on
  the way (a test ends the process there). The folder of the journal it leaves (`written`), for the caller to do the bookkeeping by and
  then remove; undefined when there was nothing to write.
*/
export async function bringIn<T>(o: { home: string; threadId: string; place: Place; from: string; to: string; note: T; ready?: () => Promise<void>; still: () => boolean; onStep?: (what: string) => void }): Promise<{ files: number; dir: string } | undefined> {
  const { top } = o.place;
  const changes = await differ(top, o.from, o.to);
  if (!changes.length) return undefined;
  const id = `${Date.now().toString(36)}-${randomBytes(5).toString("hex")}`;
  const dir = join(journalsIn(o.home), id);
  let journaled = false;
  try {
    mkdirSync(join(dir, "old"), { recursive: true, mode: 0o700 });
    // Copies of the person's files lie in here, which others on this computer may not be let read.
    chmodSync(journalsIn(o.home), 0o700);
    const steps = await lookedAt(top, o.from, o.to, changes, dir);
    await o.ready?.();
    const [at, dev] = [await standsAt(top), (p: string) => statSync(p).dev];
    if (at.head !== o.place.head || at.branch !== o.place.branch || (await midway(top, envOf()))) throw new Moved("the branch");
    const own = (await must(top, ["rev-parse", "--path-format=absolute", "--git-dir"])).trim();
    // Where files wait and are moved aside: on the same disk, so a move is one step, and out of the sight of whatever watches the folder.
    const room = join(dev(own) === dev(top) ? own : top, `${dev(own) === dev(top) ? "" : "."}liner-gather-${id}`);
    const under = new Set(steps.filter((s) => s.now).flatMap((s) => over(s.path)));
    // Folders that empty as their last file goes, but for those something new comes into.
    const gone = [...new Set(steps.filter((s) => s.was && !s.now).flatMap((s) => over(s.path)))].filter((p) => !under.has(p)).map((path) => ({ path, mode: statSync(join(top, path)).mode & 0o7777 }));
    const made = [...under].filter((p) => thingAt(join(top, p)) !== "other");
    const j: Journal<T> = { v: 1, id, threadId: o.threadId, top, head: o.place.head, room, state: "writing", at: Date.now(), steps, made, gone, note: o.note };
    if (!o.still()) throw new Moved("called off");
    // The copies first, and on the disk for good, or a journal could name one a power cut took.
    for (const s of steps) if (s.was?.kind === "file") flush(join(dir, "old", String(s.n)));
    flush(join(dir, "old"));
    writeAtomic(join(dir, "journal.json"), JSON.stringify(j), { sync: true });
    flush(journalsIn(o.home));
    journaled = true;
    o.onStep?.("journal");
    try {
      await write(j, dir, o.onStep);
    } catch (e) {
      const stuck = takeBack(j, dir);
      if (stuck.length) {
        const kept = keepCopies(o.home, dir, j, stuck);
        throw new Ask(stuckWords(j, stuck, kept));
      }
      rmSync(dir, { recursive: true, force: true });
      if (e instanceof Moved || e instanceof Ask) throw e;
      throw new Ask(`The work couldn't be written: ${e instanceof Error ? e.message : String(e)}. Your folder is as it was.`);
    }
    return { files: steps.length, dir };
  } catch (e) {
    if (!journaled) rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}
const stuckWords = (j: Pick<Journal, "steps">, stuck: string[], kept: string) => {
  const [one, copies] = [stuck.length === 1, j.steps.filter((s) => s.was && stuck.includes(s.path)).length];
  return `Bringing the work in broke off, and ${named(stuck)} changed meanwhile, so ${one ? "it was" : "they were"} left as ${one ? "it is" : "they are"}.${copies ? ` The earlier ${copies === 1 ? "copy is" : "copies are"} in ${join(kept, "files")}.` : ""}`;
};

/** Why the disk holds something else than git said: a file git was told not to look at, which only the person can settle, or a change made just now. */
async function unlikeWords(top: string, path: string) {
  const [tag] = await must(top, ["--literal-pathspecs", "ls-files", "-v", "-z", "--", path]);
  return tag === "S" ? new Ask(`You have your own version of ${path}, and git is told not to look at it (skip-worktree), so the team's change to it can't be put beside yours. Undo your change, or let git see it (git update-index --no-skip-worktree ${path}), then press Try again. ${SAFE}`) : new Moved(path);
}
/** Reads every file that would change, copies it, and makes the new ones ready beside. Throws where the disk doesn't hold what S does, or a name can't be written as itself. */
async function lookedAt(top: string, from: string, to: string, changes: Change[], dir: string): Promise<Step[]> {
  const bad = changes.find((c) => badPath(c.path) || c.was?.mode === "160000" || c.now?.mode === "160000");
  if (bad) throw new Ask(`${bad.path} can't be written safely. ${SAFE}`);
  const disk = new Disk(top);
  const known = new Set((await pathsIn(top, from)).map(foldName));
  const goes = new Set(changes.filter((c) => !c.now).map((c) => foldName(c.path)));
  // On a disk that takes A.txt and a.txt for one file, two such names coming would be one over the other. .git is always there to ask with.
  if (existsSync(join(top, ".GIT"))) {
    const seen = new Map<string, string>();
    const comes = new Set(changes.filter((c) => c.now).map((c) => foldName(c.path)));
    for (const p of await pathsIn(top, to)) {
      const twin = seen.get(foldName(p));
      if (twin && comes.has(foldName(p))) throw new Ask(`${twin} and ${p} are one file on this disk. ${SAFE}`);
      seen.set(foldName(p), p);
    }
  }
  const modes = (await git(top, ["config", "--bool", "core.fileMode"])).stdout.trim() !== "false";
  const steps: Step[] = [];
  const read: { path: string; sha: string }[] = [];
  for (const [i, c] of changes.entries()) {
    await disk.rest();
    const link = disk.linkOver(c.path);
    if (link && !goes.has(foldName(link))) throw new Ask(`${link} in your folder is a link, and nothing is written through one. ${SAFE}`);
    const up = over(c.path).find((p) => ![undefined, "other"].includes(thingAt(join(top, p)) as undefined) && !goes.has(foldName(p)));
    if (up) throw new Ask(ownWords(up));
    const at = join(top, c.path);
    const is = link ? undefined : thingNamed(top, c.path);
    const step: Step = { path: c.path, n: i };
    if (c.was) {
      const link = c.was.mode === "120000";
      if (typeof is !== "object" || (is.kind === "link") !== link || (modes && !link && Boolean(is.mode & 0o100) !== (c.was.mode === "100755"))) throw is === undefined && !link ? new Ask(`Your folder doesn't have ${c.path}, which this work changes: git keeps it out of this folder (a sparse checkout). Take it in${dirname(c.path) === "." ? "" : ` (git sparse-checkout add ${dirname(c.path)})`}, then press Try again. ${SAFE}`) : await unlikeWords(top, c.path);
      if (link) {
        if (is.is !== (await must(top, ["cat-file", "blob", c.was.sha]))) throw new Moved(c.path);
      } else {
        copy(at, join(dir, "old", String(i)));
        if (digest(join(dir, "old", String(i))) !== is.is) throw new Moved(c.path);
        read.push({ path: c.path, sha: c.was.sha });
      }
      step.was = is;
    } else if (is === "other") {
      // A file comes where a folder is: only one whose every file goes, or something of theirs would go with it.
      const theirs = lstatSync(at).isDirectory() ? await strangerIn(disk, c.path, goes) : c.path;
      if (theirs) throw new Ask(ownWords(theirs));
    } else if (is !== undefined || (disk.spelled(c.path) !== undefined && !link && !goes.has(foldName(c.path)))) throw new Ask(known.has(foldName(c.path)) ? `${c.path} is in your folder under another spelling. ${SAFE}` : ownWords(c.path));
    steps.push(step);
  }
  // Each as git takes it in, line endings and all, or byte for byte.
  if (read.some((x) => /[\n\r]/.test(x.path))) throw new Ask(`A file whose name has a line break in it can't be brought in. ${SAFE}`);
  for (const how of [[], ["--no-filters"]]) {
    if (!read.length) break;
    const shas = (await must(top, ["hash-object", ...how, "--stdin-paths"], {}, `${read.map((x) => x.path).join("\n")}\n`)).trim().split("\n");
    const not = read.filter((x, i) => shas[i] !== x.sha);
    read.splice(0, read.length, ...not);
  }
  if (read.length) throw await unlikeWords(top, read[0].path);
  // git writes the new ones, with the line endings this folder has, into a folder of the app's own.
  const comes = steps.filter((_, i) => changes[i].now);
  if (comes.length) {
    const out = join(dir, "new");
    mkdirSync(out);
    await withIndex(async (env) => {
      await must(top, ["read-tree", to], env);
      await must(top, ["checkout-index", "-q", `--prefix=${out}/`, "-z", "--stdin"], env, `${comes.map((s) => s.path).join("\0")}\0`);
    });
    for (const s of comes) {
      await disk.rest();
      const file = join(out, s.path);
      const is = thingAt(file);
      const want = changes[s.n].now!.mode;
      if (typeof is !== "object" || (is.kind === "link") !== (want === "120000")) throw new Ask(`Git couldn't write ${s.path}. ${SAFE}`);
      if (is.kind === "file" && s.was?.kind === "file") {
        // Its own permissions stay; only whether it can be run is the work's to change.
        const mode = !modes || (changes[s.n].was!.mode === want) ? s.was.mode : want === "100755" ? s.was.mode | ((s.was.mode & 0o444) >> 2) : s.was.mode & ~0o111;
        if (mode !== is.mode) (chmodSync(file, mode | 0o400), (is.mode = mode));
      }
      s.now = is;
    }
  }
  return steps;
}

/** Between two files the engine has its turn, once a stretch of writing is over. */
const STRETCH = 200;
async function write(j: Journal, dir: string, onStep?: (what: string) => void) {
  const { top, room } = j;
  mkdirSync(room, { mode: 0o700 });
  const aside = (s: Step) => join(room, `${s.n}.was`);
  let since = Date.now();
  const rest = async () => {
    if (Date.now() - since < STRETCH) return;
    await new Promise((ok) => setImmediate(ok));
    since = Date.now();
  };
  const next = (s: Step) => join(room, `${s.n}.new`);
  // The new files made whole and flushed on this disk first, so the folder is only ever touched by moves.
  for (const s of j.steps) {
    if (s.now?.kind !== "file") continue;
    copy(join(dir, "new", s.path), next(s));
    chmodSync(next(s), s.now.mode);
    flush(next(s));
    await rest();
  }
  onStep?.("room");
  const clear = (s: Step) => {
    if (!s.was) return;
    const at = join(top, s.path);
    // Moved away whole, then looked at: a save that came in after the look is in what was moved, and stops it.
    renameSync(at, aside(s));
    onStep?.(`aside ${s.path}`);
    if (!alike(thingAt(aside(s)), s.was)) throw new Moved(s.path);
  };
  const put = (s: Step) => {
    const at = join(top, s.path);
    // Looked at again here, as a folder can become a link meanwhile, and what is under one is somewhere else.
    if (new Disk(top).linkOver(s.path)) throw new Moved(s.path);
    if (s.now!.kind === "link") symlinkSync(s.now!.is, at);
    else place(next(s), at);
    onStep?.(`put ${s.path}`);
  };
  for (const s of j.steps) if (!s.now) (clear(s), await rest());
  for (const g of [...j.gone].sort((a, b) => deepFirst(a.path, b.path))) {
    try {
      rmdirSync(join(top, g.path));
      onStep?.(`folder ${g.path} goes`);
    } catch {
      // Something else is in it, so it stays.
    }
  }
  for (const s of j.steps) {
    if (!s.now) continue;
    mkdirSync(dirname(join(top, s.path)), { recursive: true });
    onStep?.(`folder for ${s.path}`);
    clear(s);
    put(s);
    await rest();
  }
  for (const s of j.steps) {
    // A folder may stand where a file went.
    const is = thingNamed(top, s.path);
    if (!alike(is === "other" ? undefined : is, s.now)) throw new Moved(s.path);
    // An editor that had the old file open may have written into it after it was moved.
    if (s.was && !alike(thingAt(aside(s)), s.was)) throw new Moved(s.path);
    await rest();
  }
  for (const d of new Set(j.steps.map((s) => dirname(join(top, s.path))))) flush(d);
  onStep?.("checked");
  writeAtomic(join(dir, "journal.json"), JSON.stringify({ ...j, state: "written" } satisfies Journal), { sync: true });
  onStep?.("written");
  rmSync(room, { recursive: true, force: true });
}

/** Puts the folder back as it was before a journal's first step, whatever step it got to. Only what the journal itself put there is taken away: a file that is neither the old one nor the new is somebody's, and stays (they come back as `stuck`). No git, and nothing waited for. */
function takeBack(j: Journal, dir: string): string[] {
  const { top, room } = j;
  const stuck: string[] = [];
  // The folders that were made, which an old file may have to stand in the place of. One with something in it stays.
  const unmake = () => {
    for (const p of [...j.made].sort(deepFirst)) {
      try {
        rmdirSync(join(top, p));
      } catch {
        // Not made yet, or something is in it.
      }
    }
  };
  // The other way round: what came goes first, then what went comes back.
  const came = j.steps.filter((x) => x.now).reverse();
  for (const s of [...came, ...j.steps.filter((x) => !x.now).reverse()]) {
    if (!s.now) unmake();
    const at = join(top, s.path);
    try {
      const is = thingNamed(top, s.path);
      const aside = join(room, `${s.n}.was`);
      const moved = thingAt(aside);
      if (moved === undefined && alike(is, s.was)) continue;
      // A folder that stands where a file comes: this file was never put.
      if (is === "other" && !s.was) continue;
      if (is !== undefined && !(s.now && alike(is, s.now))) {
        stuck.push(s.path);
        continue;
      }
      if (is !== undefined) unlinkSync(at);
      if (!s.was) continue;
      for (const g of j.gone.filter((g) => s.path.startsWith(`${g.path}/`)).sort((a, b) => deepFirst(b.path, a.path))) if (!existsSync(join(top, g.path))) mkdirSync(join(top, g.path), { mode: g.mode });
      if (moved !== undefined) {
        // What was moved is the person's file itself, with whatever was saved into it since.
        if (moved !== "other" && moved.kind === "link") symlinkSync(moved.is, at);
        else place(aside, at);
      } else if (s.was.kind === "link") symlinkSync(s.was.is, at);
      else {
        mkdirSync(room, { recursive: true, mode: 0o700 });
        const tmp = join(room, `${s.n}.back`);
        copy(join(dir, "old", String(s.n)), tmp);
        chmodSync(tmp, s.was.mode);
        flush(tmp);
        place(tmp, at);
      }
    } catch {
      stuck.push(s.path);
    }
  }
  unmake();
  for (const g of [...j.gone].sort((a, b) => deepFirst(b.path, a.path))) {
    try {
      if (!existsSync(join(top, g.path))) mkdirSync(join(top, g.path), { mode: g.mode });
    } catch {
      // A file stands there now.
    }
  }
  if (!stuck.length) rmSync(room, { recursive: true, force: true });
  return stuck.sort();
}
/** Puts a file that was only moved aside back where it was, if nothing stands there now. */
function asideBack(j: Journal, s: Step) {
  const [aside, at] = [join(j.room, `${s.n}.was`), join(j.top, s.path)];
  try {
    const is = thingAt(aside);
    if (typeof is !== "object" || thingAt(at) !== undefined || new Disk(j.top).linkOver(s.path)) return;
    mkdirSync(dirname(at), { recursive: true });
    if (is.kind === "link") (symlinkSync(is.is, at), unlinkSync(aside));
    else place(aside, at);
  } catch {
    // A file stands where its folder was: the copy is kept.
  }
}
/** Keeps the copies of files that couldn't be put back, with what was moved aside, where no later start touches them. */
function keepCopies(home: string, dir: string, j: Journal, stuck: string[]) {
  const kept = join(journalsIn(home), `kept-${j.id}`);
  let all = true;
  for (const s of j.steps) {
    const aside = join(j.room, `${s.n}.was`);
    if (!stuck.includes(s.path) || thingAt(aside) === undefined) continue;
    try {
      copyFileSync(aside, join(dir, "old", String(s.n)));
    } catch {
      // What was moved aside may be newer than the copy, so it stays where it is.
      all = false;
    }
  }
  // Under their own names, so whoever looks finds them.
  for (const s of j.steps) {
    const from = join(dir, "old", String(s.n));
    if (!stuck.includes(s.path) || !existsSync(from)) continue;
    mkdirSync(dirname(join(dir, "files", s.path)), { recursive: true });
    renameSync(from, join(dir, "files", s.path));
  }
  for (const n of ["old", "new"]) rmSync(join(dir, n), { recursive: true, force: true });
  writeFileSync(join(dir, "journal.json"), JSON.stringify({ ...j, stuck }));
  renameSync(dir, kept);
  if (all) rmSync(j.room, { recursive: true, force: true });
  return kept;
}

/** What a start found of a landing the last run didn't finish. `in`: all of it was written, and only the bookkeeping is owed. `back`: it was taken back. */
export type Found<T = unknown> = { how: "in" | "back"; journal: Journal<T>; dir: string; /** For files that couldn't be put back, in words. */ words?: string };
/** On starting, before anything reads a folder: every landing that broke off is taken back, or known to be in. One whose folder isn't there now (a disk not plugged in) waits for a start that has it. */
export function recover<T>(home: string): Found<T>[] {
  let names: string[] = [];
  try {
    names = readdirSync(journalsIn(home));
  } catch {
    return [];
  }
  const out: Found<T>[] = [];
  for (const name of names) {
    const dir = join(journalsIn(home), name);
    if (name.startsWith("kept-")) continue;
    let journal: Journal<T>;
    try {
      journal = JSON.parse(readFileSync(join(dir, "journal.json"), "utf8")) as Journal<T>;
    } catch {
      // Its journal is written whole before the first file is touched, so without one nothing was.
      if (!existsSync(join(dir, "journal.json"))) rmSync(dir, { recursive: true, force: true });
      continue;
    }
    if (!existsSync(journal.top)) continue;
    if (journal.state === "written") {
      rmSync(journal.room, { recursive: true, force: true });
      out.push({ how: "in", journal, dir });
      continue;
    }
    // At another commit since, the folder is as the person made it: put back, a file from before would undo that. Only one that was moved
    // aside to be replaced, with nothing in its place yet, comes back. One the work took out stays out: they may have committed that.
    if (journal.head && headCommit(journal.top) !== journal.head) {
      for (const s of journal.steps) if (s.now) asideBack(journal, s);
      const all = journal.steps.map((s) => s.path);
      const kept = keepCopies(home, dir, journal, all);
      out.push({ how: "back", journal, dir, words: `Liner Code closed while the team's work was going into your folder, and the folder isn't at the commit it was at then. So the files were left as they are, and some of these may have the team's work in them and others not: ${named(all)}. Copies from before are in ${join(kept, "files")}.` });
      continue;
    }
    const stuck = takeBack(journal, dir);
    if (stuck.length) out.push({ how: "back", journal, dir, words: stuckWords(journal, stuck, keepCopies(home, dir, journal, stuck)) });
    else {
      rmSync(dir, { recursive: true, force: true });
      out.push({ how: "back", journal, dir });
    }
  }
  return out;
}
/** Whether a landing into this folder that broke off still waits to be taken back. */
export function waitsIn(home: string, top: string): boolean {
  try {
    return readdirSync(journalsIn(home)).some((name) => {
      if (name.startsWith("kept-")) return false;
      try {
        const j = JSON.parse(readFileSync(join(journalsIn(home), name, "journal.json"), "utf8")) as Journal;
        return j.top === top && j.state === "writing";
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}
/**
  The folder as it was and as the team's work left it, as the two snapshots a change of the session's is made of (checkpoints.ts), kept
  under refs/liner/<name>. They differ in what the landing wrote and in nothing else: what the person saves meanwhile is in neither.
*/
export async function asChange(top: string, name: string, from: string, to: string): Promise<{ from: string; to: string }> {
  const every = filtersOut(top, "raw");
  const keep = async (commit: string, tail: string) => {
    const made = (await must(top, ["commit-tree", `${commit}^{tree}`, "-p", "HEAD", "-F", "-"], SIGNED, `Liner Code checkpoint ${name}-${tail}\n${every.length ? `\n${RAW}${JSON.stringify({ filters: every, touched: [] })}\n` : ""}`)).trim();
    await must(top, ["update-ref", `refs/liner/${name}-${tail}`, made]);
    return made;
  };
  return { from: await keep(from, "before"), to: await keep(to, "after") };
}
/** Keeps a commit from git's own clean-up under refs/liner/<name>, or lets it go. */
export const hold = (top: string, name: string, commit?: string) => git(top, ["update-ref", ...(commit ? [`refs/liner/${name}`, commit] : ["-d", `refs/liner/${name}`])]);
export const doneWith = (dir: string) => rmSync(dir, { recursive: true, force: true });
