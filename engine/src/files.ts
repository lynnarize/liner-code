/*
  The project's files, for @ mentions and the Files panel. In a folder git keeps (checkpoints.isRepo) it is what git sees
  (tracked plus new, minus ignored); elsewhere a shallow walk that skips the usual heavy folders.
*/
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import type { FileChange, TreeEntry } from "../../contracts/src/index.ts";
import { outside, run } from "./exec.ts";
import { lookChanged, numstat } from "./checkpoints.ts";
import { askedAhead, unsureOf } from "./own-git.ts";

/**
  A file inside a folder (`root`, its real path), found the guarded way: links followed first and the real file checked
  inside, never a folder, at most `cap` MB. Each refusal in its caller's own words. `from`: the folder as named, when the path
  is read from there (the attachments'). The real path and its size, for a caller that reads only part of it (the Library).
*/
export function insideReal(root: string, path: string, say: { gone: string; out: string; cap: number; big: string }, from = root) {
  const abs = resolve(from, path);
  if (!existsSync(abs)) throw new Error(say.gone);
  const real = realpathSync(abs);
  const rel = relative(root, real);
  if (!rel || outside(rel) || resolve(root, rel) !== real) throw new Error(say.out);
  const st = statSync(real);
  if (!st.isFile()) throw new Error("That isn't a file.");
  if (st.size > say.cap * 1024 * 1024) throw new Error(say.big);
  return { real, size: st.size, mode: st.mode, ino: st.ino, dev: st.dev };
}

/** A file inside a folder read whole as base64 for the app to show (files.raw, attachment.read), as insideReal finds it, its type by its name. */
export function readInside(root: string, path: string, say: { gone: string; out: string; cap: number; big: string; ico?: boolean }, from = root) {
  const { real, size } = insideReal(root, path, say, from);
  const ext = /\.([a-z0-9]+)$/i.exec(real)?.[1]?.toLowerCase() ?? "";
  const types: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", ...(say.ico ? { ico: "image/x-icon" } : {}), bmp: "image/bmp", pdf: "application/pdf" };
  return { data: readFileSync(real).toString("base64"), mime: types[ext] ?? "application/octet-stream", size };
}

const SKIP = new Set([".git", "node_modules", ".next", "dist", "build", ".venv", "venv", "__pycache__", ".cache", "target", ".DS_Store", ".turbo", "coverage"]);

export async function listFiles(root: string, limit = 20000): Promise<string[]> {
  // -z: without it git quotes a name like café.txt as "caf\303\251.txt", which matches no file.
  // The project's own files come first, then the new ones: asked for together git lists the new ones first, and a folder of
  // thousands of them (video frames, an export) took every place up to the limit, so Files showed none of the project.
  // A folder its repository ignores (a project in a home folder that is a repository ignoring everything) lists nothing
  // through git, so it gets the walk, by the same rule as checkpoints.isRepo: check-ignore exits 0 only for an ignored one.
  const [own, fresh, ignored] = await Promise.all([run("git", ["ls-files", "-c", "-z"], { cwd: root, timeout: 15000 }), run("git", ["ls-files", "-o", "--exclude-standard", "-z"], { cwd: root, timeout: 15000 }), run("git", ["check-ignore", "-q", "."], { cwd: root, timeout: 15000 })]);
  // A conflicted file is listed once per stage, and an untracked nested repo as "dir/".
  if (own.code === 0 && ignored.code !== 0) return [...new Set([...own.stdout.split("\0"), ...(fresh.code === 0 ? fresh.stdout.split("\0") : [])])].filter((p) => p && !p.endsWith("/")).slice(0, limit);
  // Read with the kind of each entry, a folder at a time, so the engine isn't held while it walks, no entry needs a stat,
  // and a link is left alone: a stat followed one to a folder outside (a link to ~) and filled the list with files fs.read refuses.
  const out: string[] = [];
  const walk = async (dir: string, depth: number) => {
    if (out.length >= limit || depth > 8) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const d of entries) {
      if (SKIP.has(d.name)) continue;
      const abs = join(dir, d.name);
      if (d.isDirectory()) await walk(abs, depth + 1);
      else if (d.isFile()) out.push(relative(root, abs).split(sep).join("/"));
      if (out.length >= limit) return;
    }
  };
  await walk(root, 0);
  return out;
}

/** Subsequence match on the path, better for hits in the file name. */
function score(query: string, path: string) {
  const q = query.toLowerCase();
  const p = path.toLowerCase();
  const name = p.slice(p.lastIndexOf("/") + 1);
  if (name.startsWith(q)) return 3;
  if (name.includes(q)) return 2;
  let i = 0;
  for (const c of p) if (c === q[i]) i++;
  return i === q.length ? 1 : 0;
}

/** Every folder that holds one of the files, itself and the ones above it, each with a "/" at its end. */
const foldersOf = (files: readonly string[]) => {
  const out = new Set<string>();
  for (const f of files) for (let i = f.lastIndexOf("/"); i > 0 && !out.has(f.slice(0, i + 1)); i = f.lastIndexOf("/", i - 1)) out.add(f.slice(0, i + 1));
  return [...out];
};

/** `folders`: the folders that hold them are found too, by the same match on their own name. With nothing typed yet a few of the top ones come first, then the files. */
export async function findFiles(root: string, query = "", limit = 40, folders = false): Promise<{ path: string; size: number; dir?: true }[]> {
  const files = await listFiles(root);
  const picked = (query ? files.map((f) => [f, score(query, f)] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length).map(([f]) => f) : files).slice(0, limit).map((path) => {
    let size = 0;
    try {
      size = statSync(join(root, path)).size;
    } catch {
      // gone since git listed it
    }
    return { path, size };
  });
  if (!folders) return picked;
  const at = (d: string) => score(query, d.slice(0, -1));
  const dir = (path: string) => ({ path, size: 0, dir: true as const });
  const dirs = foldersOf(files);
  if (!query) return [...dirs.filter((d) => d.indexOf("/") === d.length - 1).sort().slice(0, 3).map(dir), ...picked].slice(0, limit);
  // At most half the list, so folders never hide the files in them; a folder goes before a file that fits as well.
  const top = dirs.filter((d) => at(d) > 0).sort((a, b) => at(b) - at(a) || a.length - b.length).slice(0, Math.ceil(limit / 2)).map(dir);
  const rank = (x: { path: string; dir?: true }) => ("dir" in x ? at(x.path) + 0.5 : score(query, x.path));
  return [...top, ...picked].sort((a, b) => rank(b) - rank(a)).slice(0, limit);
}

/** The folder as a tree. The Files surface draws only the folders that are open (ui/src/app/treeRows.ts), so it can take as many files as @ mentions do. */
export async function tree(root: string, limit = 20000): Promise<TreeEntry[]> {
  const files = await listFiles(root, limit);
  const top: TreeEntry[] = [];
  const dirs = new Map<string, TreeEntry>();
  const dirOf = (path: string): TreeEntry[] => {
    if (!path) return top;
    let d = dirs.get(path);
    if (!d) {
      const i = path.lastIndexOf("/");
      d = { path, dir: true, children: [] };
      dirs.set(path, d);
      dirOf(i < 0 ? "" : path.slice(0, i)).push(d);
    }
    return d.children!;
  };
  for (const f of files) {
    const i = f.lastIndexOf("/");
    dirOf(i < 0 ? "" : f.slice(0, i)).push({ path: f, dir: false });
  }
  const sort = (list: TreeEntry[]) => {
    list.sort((a, b) => Number(b.dir) - Number(a.dir) || a.path.localeCompare(b.path));
    for (const e of list) if (e.children) sort(e.children);
  };
  sort(top);
  return top;
}

/**
  A status that opens no file, for a repository Liner Code can't be sure of (own-git.ts unsureOf): git compares a file through whatever
  filters its attributes name. What is staged is git's to say from its own store; beyond that a file counts as changed when its time or
  size isn't what git last saw, by the times and sizes git keeps (`ls-files --debug`), and nothing here counts lines.
*/
async function closedStatus(root: string, why: string) {
  const git = (...args: string[]) => run("git", args, { cwd: root, maxBuffer: 256 * 1024 * 1024 });
  const [head, seen, staged, fresh, sides] = await Promise.all([git("rev-parse", "--abbrev-ref", "HEAD"), git("ls-files", "--debug", "-z"), git("diff-index", "--cached", "--name-status", "--relative", "--no-renames", "-z", "HEAD"), git("ls-files", "-o", "--exclude-standard", "-z"), git("rev-list", "--left-right", "--count", "HEAD...@{upstream}")]);
  if (seen.code !== 0) return { ahead: 0, behind: 0, changes: [] as FileChange[] };
  const changes = new Map<string, FileChange["status"]>();
  const rec = staged.stdout.split("\0");
  for (let i = 0; i + 1 < rec.length; i += 2) changes.set(rec[i + 1], rec[i][0] === "A" ? "added" : rec[i][0] === "D" ? "deleted" : "modified");
  // -z: a path, then what git keeps of it in lines, before the next path.
  const kept = /(?:^|\n)([^\0]*)\0 {2}ctime: \d+:\d+\n {2}mtime: (\d+):\d+\n {2}dev: \d+\tino: \d+\n {2}uid: \d+\tgid: \d+\n {2}size: (\d+)\tflags: \w+/g;
  for (const [, path, mtime, size] of seen.stdout.matchAll(kept)) {
    const s = lstatSync(join(root, path), { throwIfNoEntry: false });
    if (!s) changes.set(path, "deleted");
    else if (!s.isDirectory() && (Math.floor(s.mtimeMs / 1000) !== Number(mtime) || s.size % 2 ** 32 !== Number(size)) && changes.get(path) !== "added") changes.set(path, "modified");
  }
  for (const p of fresh.stdout.split("\0")) if (p) changes.set(p, "added");
  const [ahead, behind] = sides.code === 0 ? sides.stdout.trim().split(/\s+/).map(Number) : [0, 0];
  const list = [...changes].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, status]) => ({ path, status, added: 0, removed: 0 }));
  return { ...(head.code === 0 ? { branch: head.stdout.trim() } : {}), ahead, behind, changes: list, ...(list.length ? { note: `These are the files whose time or size changed, with no lines counted: ${why}.` } : {}) };
}

/** `note`: why files listed as changed may not be, where the repository's own filters are left out (checkpoints.ts lookChanged). */
export async function gitStatus(root: string): Promise<{ branch?: string; ahead: number; behind: number; changes: FileChange[]; note?: string }> {
  await askedAhead(root);
  const unsure = unsureOf(root);
  if (unsure) return closedStatus(root, unsure);
  const [st, num] = await Promise.all([run("git", ["status", "--porcelain=v1", "-b", "-z"], { cwd: root }), run("git", ["diff", "--numstat", "-z", "--no-ext-diff", "--no-textconv", "HEAD"], { cwd: root })]);
  if (st.code !== 0) return { ahead: 0, behind: 0, changes: [] as FileChange[] };
  const rec = st.stdout.split("\0");
  const head = rec[0]?.startsWith("## ") ? rec.shift()!.slice(3) : "";
  const branch = head.split("...")[0].replace(/^No commits yet on /, "");
  const ahead = Number(/ahead (\d+)/.exec(head)?.[1] ?? 0);
  const behind = Number(/behind (\d+)/.exec(head)?.[1] ?? 0);
  const counts = numstat(num.stdout);
  const changes: FileChange[] = [];
  for (let i = 0; i < rec.length; i++) {
    if (!rec[i]) continue;
    const code = rec[i].slice(0, 2);
    const path = rec[i].slice(3);
    // -z: a rename's old path comes after it, as a record of its own.
    if (/[RC]/.test(code)) i++;
    const [added, removed] = counts.get(path) ?? [0, 0];
    const status = code.includes("?") || code.includes("A") ? "added" : code.includes("D") ? "deleted" : code.includes("R") ? "renamed" : "modified";
    changes.push({ path, status, added, removed });
  }
  const note = changes.length ? await lookChanged(root, changes.filter((c) => c.status === "modified").map((c) => c.path)) : undefined;
  return { branch, ahead, behind, changes, ...(note ? { note } : {}) };
}
