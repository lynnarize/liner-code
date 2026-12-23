/*
  The worktrees Liner Code makes for sessions: their submodules checked out, put back when a
  session comes back to one that's gone, and let go only when nothing in them would be lost.
*/
import { NO_HOOKS } from "./land.ts";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { lookChanged } from "./checkpoints.ts";
import { run } from "./exec.ts";
import { unsureOf, type Whose } from "./own-git.ts";

/**
  The folder worktrees go in, from the "Where worktrees live" setting: a leading ~ is the home folder, as the field's own
  placeholder shows it. Empty, or a path that isn't absolute (which git and mkdir would each read against a different folder),
  is Liner's own.
*/
export function worktreeRootOf(settings: { worktreeRoot?: string }, linerHome: string, home = homedir()): string {
  const set = settings.worktreeRoot?.trim().replace(/^~(?=\/|$)/, home);
  return set && isAbsolute(set) ? set : join(linerHome, "worktrees");
}

/**
  Resolves where a new worktree directory should be created: either under Liner's external
  `defaultRoot` ("sibling") or inside `<repoRoot>/.worktrees/<tid>` ("inside", automatically
  appending `.worktrees/` to the repository's info/exclude so the repo stays clean).
*/
export function resolveWorktreePath(repoRoot: string, tid: string, defaultRoot: string, place?: "sibling" | "inside"): string {
  if (place === "inside") {
    const dir = join(repoRoot, ".worktrees");
    mkdirSync(dir, { recursive: true });
    try {
      // Found through git: in a linked worktree (a worktree session's own checkout) .git is a file, and the exclude that holds
      // for it is the shared one in the common dir; a repository made from an empty template has no info/exclude yet. When git
      // can't say, the checkout's own .git/info/exclude, if it has one.
      let exclude: string | undefined;
      try {
        exclude = resolve(repoRoot, execFileSync("git", ["rev-parse", "--git-path", "info/exclude"], { cwd: repoRoot, encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] }).trim());
        mkdirSync(dirname(exclude), { recursive: true });
      } catch {
        exclude = join(repoRoot, ".git", "info", "exclude");
        if (!existsSync(exclude)) exclude = undefined;
      }
      const cur = exclude && existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
      if (exclude && !cur.split(/\r?\n/).some((l) => l.trim() === ".worktrees" || l.trim() === ".worktrees/")) {
        appendFileSync(exclude, `${cur === "" || cur.endsWith("\n") ? "" : "\n"}.worktrees/\n`);
      }
    } catch {
      // Non-standard .git file or read-only info/exclude: worktree still works.
    }
    return join(dir, tid);
  }
  mkdirSync(defaultRoot, { recursive: true });
  return join(defaultRoot, tid);
}

/** Deterministic per-worktree port offset (1..499) passed as LINER_WORKTREE_PORT_OFFSET so parallel previews don't collide. */
export function portOffsetFor(tid: string): number {
  const hash = createHash("sha256").update(tid).digest();
  return 1 + (hash.readUInt16BE(0) % 499);
}

/** Returns the real path of `<root>/.liner/worktree-setup.sh` if it exists as a regular file inside `root`. */
export function worktreeHookPath(root: string): string | null {
  const candidate = join(root, ".liner", "worktree-setup.sh");
  if (!existsSync(candidate)) return null;
  try {
    const st = lstatSync(candidate);
    if (!st.isFile() || st.isSymbolicLink()) return null;
    const realRoot = realpathSync(root);
    const realFile = realpathSync(candidate);
    const rel = relative(realRoot, realFile);
    if (!rel || rel.startsWith("..") || resolve(realRoot, rel) !== realFile) return null;
    return realFile;
  } catch {
    return null;
  }
}

// Nothing here can wait on a password prompt nobody sees.
const git = (cwd: string, args: string[], timeout = 120000, whose?: Whose) => run("git", args, { cwd, timeout, input: "", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, git: whose });
const lastLine = (r: { stdout: string; stderr: string }) => (r.stderr || r.stdout).trim().split("\n").pop()?.replace(/^(?:fatal|error):\s*/, "");

/**
  A new worktree's submodules, which `git worktree add` leaves empty: the project's tools or source
  may be in them. Returns what went wrong, or null.
*/
export async function submodules(root: string, whose?: "full"): Promise<string | null> {
  if (!existsSync(join(root, ".gitmodules"))) return null;
  const r = await git(root, ["submodule", "update", "--init"], 10 * 60_000, whose);
  return r.code === 0 ? null : lastLine(r) || "git submodule update failed";
}

/**
  Why a worktree has to stay for what's in it: changes not committed, untracked files included.
  null when there are none.
*/
export async function localChanges(root: string): Promise<string | null> {
  const r = await git(root, ["status", "--porcelain=v1", "-z", "--ignore-submodules=none", "--untracked-files=all"]);
  if (r.code !== 0) return `git couldn't read what's in it (${lastLine(r) || `exit ${r.code}`})`;
  const rec = r.stdout.split("\0").filter(Boolean);
  let count = 0;
  const changed: string[] = [];
  for (let i = 0; i < rec.length; i++) {
    count++;
    if (/M/.test(rec[i].slice(0, 2))) changed.push(rec[i].slice(3));
    // A rename's or copy's old path is a record of its own.
    if (/^[RC]|^.[RC]/.test(rec[i])) i++;
  }
  // Kept all the same when it is only the look of it: nothing is taken away on a guess.
  const note = await lookChanged(root, changed);
  return count ? `it has changes that aren't committed (${count} ${count === 1 ? "file" : "files"})${note ? `, though ${note.replace(/\.$/, "")}` : ""}` : null;
}

/** A folder as the disk has it, links followed, so two ways of writing it compare equal; as written once it's gone. */
const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};

/**
  Why a worktree has to stay for another worktree inside it: a Teamwork writer's, put in a session's own worktree when
  worktrees live inside. `.worktrees/` is in the shared exclude, so the session's status doesn't see it, and `git worktree
  remove` would delete it along with the session's, its uncommitted work included. One with nothing to lose (or locked, which
  git would otherwise not check) goes with it, and its own removal later only prunes it. null when none holds anything.
*/
async function heldInside(repo: string, root: string): Promise<string | null> {
  const r = await git(repo, ["worktree", "list", "--porcelain"]);
  if (r.code !== 0) return null;
  const top = real(root);
  for (const block of r.stdout.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path || !existsSync(path)) continue;
    const rel = relative(top, real(path));
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) continue;
    if (lines.some((l) => l === "locked" || l.startsWith("locked "))) return `it holds another worktree (${path}), which is locked`;
    const changes = await localChanges(path);
    if (changes) return `it holds another worktree (${path}), and that one ${changes.replace(/^it /, "")}`;
  }
  return null;
}

/**
  Why git itself won't remove a worktree, in git's own words: it's locked (`git worktree lock`), or it holds submodules
  that are set up in it (`git submodule status` marks one that isn't with "-"). null when git would let it go.
*/
async function gitRefuses(repo: string, root: string): Promise<string | null> {
  const r = await git(repo, ["worktree", "list", "--porcelain"]);
  if (r.code === 0) {
    const top = real(root);
    for (const block of r.stdout.split(/\r?\n\r?\n/)) {
      const lines = block.split(/\r?\n/);
      const path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
      if (!path || real(path) !== top) continue;
      const lock = lines.find((l) => l === "locked" || l.startsWith("locked "));
      if (lock) return lock === "locked" ? "cannot remove a locked working tree" : `cannot remove a locked working tree, lock reason: ${lock.slice(7)}`;
    }
  }
  const s = await git(root, ["submodule", "status"]);
  if (s.code === 0 && s.stdout.split(/\r?\n/).some((l) => l.trim() && !l.startsWith("-"))) return "working trees containing submodules cannot be moved or removed";
  return null;
}

/**
  Why git itself won't let a worktree go, whatever is in it: another worktree inside with work in it, locked, or holding
  submodules. null when it would. Maintenance asks this apart, since its rules say for themselves which changes keep one.
*/
export async function gitWontRemove(repo: string, root: string): Promise<string | null> {
  if (!existsSync(root)) return null;
  return (await heldInside(repo, root)) ?? (await gitRefuses(repo, root));
}

/**
  Why a worktree would stay were it removed now (work not committed, another worktree inside it, or git refusing it:
  locked, or holding submodules), else null: every check removeWorktree makes before it removes anything, with nothing
  touched, so a clean-up can say first what it would take.
*/
export async function wouldKeep(repo: string, root: string): Promise<string | null> {
  if (!existsSync(root)) return null;
  return (await localChanges(root)) ?? (await heldInside(repo, root)) ?? (await gitRefuses(repo, root));
}

/**
  Removes a worktree once nothing in it would be lost, and never with --force: one with changes
  stays, and so does one git itself refuses, locked or holding submodules (wouldKeep, so a dry run
  counts the same). Its branch stays either way.
  Returns why it stayed, or null once it's gone. `repo` is the project's own checkout.
*/
export async function removeWorktree(repo: string, root: string): Promise<string | null> {
  if (!existsSync(root)) {
    await git(repo, ["worktree", "prune"]);
    return null;
  }
  const kept = await wouldKeep(repo, root);
  if (kept) return kept;
  // git's own check passes untracked files over when status.showUntrackedFiles is "no", and would delete them.
  const r = await git(repo, ["-c", "status.showUntrackedFiles=normal", "worktree", "remove", "--", root]);
  return r.code === 0 ? null : lastLine(r) || "git wouldn't remove it";
}

/**
  Puts a session's worktree back where it was, on its branch; when the branch is gone too, a new one
  of that name from where the project's checkout is. Throws when git can't.
*/
export async function recreateWorktree(repo: string, root: string, branch: string, whose?: "full") {
  const unsure = unsureOf(repo, whose);
  if (unsure) throw new Error(`Couldn't put the worktree back at ${root}: ${unsure}.`);
  // A worktree deleted by hand is still registered until it's pruned, and git won't add one there.
  await git(repo, ["worktree", "prune"]);
  const has = (await git(repo, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`])).code === 0;
  const r = await git(repo, [...NO_HOOKS, ...(has ? ["worktree", "add", "--", root, branch] : ["worktree", "add", "-b", branch, "--", root, "HEAD"])], 10 * 60_000, whose);
  if (r.code !== 0) throw new Error(`Couldn't put the worktree back at ${root} on ${branch}: ${lastLine(r) || `exit ${r.code}`}`);
}
