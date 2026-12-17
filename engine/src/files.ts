/*
  The project's files, for @ mentions and the Files panel. In a folder git keeps (checkpoints.isRepo) it is what git sees
  (tracked plus new, minus ignored); elsewhere a shallow walk that skips the usual heavy folders.
*/
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import type { FileChange, TreeEntry } from "../../contracts/src/index.ts";
import { outside, run } from "./exec.ts";
import { numstat } from "./checkpoints.ts";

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

export async function findFiles(root: string, query = "", limit = 40) {
  const files = await listFiles(root);
  const picked = query ? files.map((f) => [f, score(query, f)] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length).map(([f]) => f) : files;
  return picked.slice(0, limit).map((path) => {
    let size = 0;
    try {
      size = statSync(join(root, path)).size;
    } catch {
      // gone since git listed it
    }
    return { path, size };
  });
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

export async function gitStatus(root: string) {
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
  return { branch, ahead, behind, changes };
}
