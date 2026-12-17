/*
  What has to be true before a worktree's work is merged into the person's folder: a bot's Land (bots.ts) and a Teamwork
  writer's (swarm.ts) both ask here, before git is let near the folder. git itself guards changes to files it tracks, and
  guards nothing else: it merges over an ignored file without a word, and taking a failed merge back (`merge --abort`) takes
  back whichever merge is open, also one the person began.
*/
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "./exec.ts";

type Env = NodeJS.ProcessEnv;

/** Git's options for a command that must run no hook and no fsmonitor command the work may have put in its worktree. */
export const NO_HOOKS = ["-c", `core.hooksPath=${process.platform === "win32" ? "NUL" : "/dev/null"}`, "-c", "core.fsmonitor=false"];

/** Why work that would write over a file or folder of the person's git doesn't track can't land. `folder` opens the sentence. */
export const replaceWords = (folder: string, path: string) => `${folder} has its own ${path}, which git doesn't track, and this work would replace it. Move it or rename it, then land. Nothing changed.`;
/** Why work that moved a submodule can't land: the commit it points to may be only in its worktree. */
export const subWords = (path: string) => `It changes ${path}, a separate repository inside your project (a submodule), and that change can't be brought over. It can't land. Nothing changed.`;

/** What git is in the middle of in a folder (a merge, a rebase, a cherry-pick, a revert), or undefined when nothing. */
export async function midway(folder: string, env: Env) {
  const marks = [["MERGE_HEAD", "merge"], ["rebase-merge", "rebase"], ["rebase-apply", "rebase"], ["CHERRY_PICK_HEAD", "cherry-pick"], ["REVERT_HEAD", "revert"]] as const;
  const pathOf = async (mark: string) => (await run("git", ["rev-parse", "--path-format=absolute", "--git-path", mark], { cwd: folder, env })).stdout.trim();
  for (const [mark, what] of marks) {
    const at = await pathOf(mark);
    if (at && existsSync(at)) return what;
  }
  // Several commits picked or reverted at once, stopped, and the one it stopped at committed by hand: its mark is gone, and
  // the rest are still to come.
  try {
    return readFileSync(await pathOf("sequencer/todo"), "utf8").trimStart().startsWith("revert") ? "revert" : "cherry-pick";
  } catch {
    return undefined;
  }
}

/**
  The paths landing would write in the folder, relative to the repository's top: all the work changed and didn't delete, from
  where it and the folder part (`base`) to the worktree as it is now, committed or not. One it only changed counts too: the
  person may have stopped tracking that file since, and kept it. With `merge` (the folder's commit and the work's), from
  `base` to the work's commit, and also where git itself would put a file: in a folder the person has renamed since, say.
*/
export async function arriving(root: string, base: string, env: Env, merge?: { head: string; tip: string }) {
  const git = (args: string[]) => run("git", [...NO_HOOKS, ...args], { cwd: root, env, maxBuffer: 256 * 1024 * 1024 });
  const read = async (args: string[]) => {
    const r = await git(args);
    // Read as nothing to write, a list git couldn't give would let the merge write over anything.
    if (r.code !== 0) throw new Error(`Git couldn't say what this work changes, so it can't land: ${(r.stderr || r.stdout).trim().split("\n").pop()}. Nothing changed.`);
    return r.stdout.split("\0").filter(Boolean);
  };
  const written = ["diff", "--name-only", "--no-renames", "--diff-filter=d", "-z"];
  const paths = await read([...written, base, ...(merge ? [merge.tip] : [])]);
  if (!merge) paths.push(...(await read(["ls-files", "--others", "--exclude-standard", "--full-name", "-z"])));
  else {
    // The merge tried aside, in no folder. A git older than 2.38 can't, and then the work's own paths are what there is.
    const tried = await git(["merge-tree", "--write-tree", "--no-messages", "-z", merge.head, merge.tip]);
    const tree = tried.code === 0 || tried.code === 1 ? /^[0-9a-f]{40,64}(?=\0)/.exec(tried.stdout)?.[0] : undefined;
    if (tree) paths.push(...(await read([...written, merge.head, tree])));
  }
  return [...new Set(paths)];
}

/**
  The first of `paths` (relative to the top of the repository `folder` is in) that git would write over in the person's folder
  though it doesn't track it there: a file of theirs there, ignored or not, a folder of theirs where a file comes, with
  nothing tracked in it or with something of theirs beside what is tracked, or a file of theirs where a folder comes. Read as
  the disk reads names when git says it ignores case (core.ignorecase), as a Mac's disk does.
*/
export async function untrackedIn(folder: string, paths: string[], env: Env) {
  if (!paths.length) return undefined;
  const top = (await run("git", ["rev-parse", "--show-toplevel"], { cwd: folder, env })).stdout.trim();
  if (!top) return undefined;
  const icase = (await run("git", ["config", "--bool", "core.ignorecase"], { cwd: top, env })).stdout.trim() === "true";
  const key = (p: string) => (icase ? p.toLowerCase() : p);
  const files = new Set<string>();
  const dirs = new Set<string>();
  for (const f of (await run("git", ["ls-files", "-z"], { cwd: top, env, maxBuffer: 256 * 1024 * 1024 })).stdout.split("\0").filter(Boolean)) {
    files.add(key(f));
    for (let i = f.indexOf("/"); i > 0; i = f.indexOf("/", i + 1)) dirs.add(key(f.slice(0, i)));
  }
  const at = (p: string) => {
    try {
      return lstatSync(join(top, p));
    } catch {
      return undefined;
    }
  };
  for (const p of paths) {
    const parts = p.split("/");
    for (let i = 1; i < parts.length; i++) {
      const up = parts.slice(0, i).join("/");
      const st = at(up);
      if (st && !st.isDirectory() && !files.has(key(up))) return up;
    }
    const st = at(p);
    if (!st) continue;
    if (st.isDirectory() ? !dirs.has(key(p)) : !files.has(key(p))) return p;
    if (!st.isDirectory()) continue;
    // git takes the whole folder away for the file, and what it ignores in there goes with it.
    const within = await run("git", ["ls-files", "--others", "-z", "--", `:(top,literal${icase ? ",icase" : ""})${p}`], { cwd: top, env, maxBuffer: 256 * 1024 * 1024 });
    const own = within.code === 0 ? within.stdout.split("\0")[0] : p;
    if (own) return own.replace(/\/$/, "");
  }
  return undefined;
}

/** A submodule whose commit the work changed (`to`, or the worktree as it is now): only its worktree may have that commit. */
export async function submoduleMoved(root: string, base: string, env: Env, to?: string) {
  const raw = (await run("git", [...NO_HOOKS, "diff", "--raw", "--no-renames", "-z", base, ...(to ? [to] : [])], { cwd: root, env })).stdout.split("\0");
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [from, into] = raw[i].replace(/^:/, "").split(" ");
    if (from === "160000" || into === "160000") return raw[i + 1];
  }
  return undefined;
}

/** Takes back a landing that didn't go in, and only that: a merge open there of anything but `tip` is the person's. */
export async function takeBack(folder: string, tip: string, env: Env) {
  const open = (await run("git", ["rev-parse", "--verify", "-q", "MERGE_HEAD"], { cwd: folder, env })).stdout.trim();
  if (tip && open === tip) await run("git", [...NO_HOOKS, "merge", "--abort"], { cwd: folder, env, timeout: 120_000 });
}
