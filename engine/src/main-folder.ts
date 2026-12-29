/*
  Which folder a path is, whatever tool names it: links followed and in the disk's own case, and a git worktree is the folder it came
  from. Read from the files git keeps, without running it, so a list of hundreds of folders costs a few small reads each.
*/
import { realpath } from "node:fs";
import { lstat, readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";

const native = promisify(realpath.native);

/** A folder as it is on this computer: `path`, the one it is known by, and `tree`, the top of the worktree it is in when it is in one. */
export type Folder = { path: string; tree?: string };

const isDir = (p: string) => stat(p).then((s) => s.isDirectory(), () => false);
const small = async (file: string) => ((await stat(file)).size > 64 * 1024 ? "" : (await readFile(file, "utf8")).trim());

/**
  The repository's own folder for a worktree whose top is `top`, by its .git file; undefined for a submodule, and wherever the repository
  itself doesn't say the same. Anyone who makes a folder writes its .git file, and passing for another folder is passing for a project you
  trust: so only the repository's own list of its worktrees counts (<its .git>/worktrees/<name>, by where it really is on the disk), which
  names this very folder. What the folder says of itself is only where to look.
*/
async function cameFrom(top: string): Promise<string | undefined> {
  const at = /^gitdir: ([^\r\n]+)$/.exec(await small(join(top, ".git")))?.[1];
  if (!at) return undefined;
  const own = await native(resolve(top, at));
  const list = dirname(own);
  const common = dirname(list);
  if (basename(list) !== "worktrees" || basename(common) !== ".git" || !(await isDir(common))) return undefined;
  if ((await native(resolve(own, await small(join(own, "commondir"))))) !== common) return undefined;
  const back = resolve(own, await small(join(own, "gitdir")));
  if (basename(back) !== ".git" || (await native(dirname(back))) !== top) return undefined;
  // The repository's list isn't in the folder it names: one there was written by whoever wrote the folder.
  const main = dirname(common);
  return inside(common, top) || !(await checkedOut(main, common)) ? undefined : main;
}
/**
  Whether the folder a repository's .git is in is a checkout of it. A repository made with its git folder somewhere else (git init
  --separate-git-dir) has its files where that folder doesn't say: the one it is in holds nothing else, or its settings name another.
*/
async function checkedOut(main: string, common: string) {
  const at = /^\s*worktree\s*=\s*"?([^"\r\n]+?)"?\s*$/im.exec(await small(join(common, "config")).catch(() => ""))?.[1];
  if (at && (await native(resolve(common, at)).catch(() => "")) !== main) return false;
  return (await readdir(main)).some((n) => n !== ".git" && n !== ".DS_Store");
}

/** The folder at `path`; undefined when there is none there any more. */
export async function folderAt(path: string): Promise<Folder | undefined> {
  let here: string;
  try {
    here = await native(path);
    if (!(await isDir(here))) return undefined;
  } catch {
    return undefined;
  }
  for (let top = here; ; top = dirname(top)) {
    const git = await lstat(join(top, ".git")).catch(() => null);
    if (git?.isFile()) {
      const main = await cameFrom(top).catch(() => undefined);
      if (!main) return { path: here };
      // A project inside a bigger repository is that folder of it, where the repository's own checkout has it.
      const sub = relative(top, here);
      return { path: sub && (await isDir(join(main, sub))) ? join(main, sub) : main, tree: top };
    }
    if (git || dirname(top) === top) return { path: here };
  }
}

/** Whether `path` is `root` or in it. */
export const inside = (path: string, root: string) => {
  const rel = relative(root, path);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !/^\.\.[\\/]/.test(rel));
};
