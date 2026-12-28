/*
  What the folder menu lists (FolderMenu.tsx): which of the projects are folders of this computer, which were worked in last, which were
  never used, what a repository on GitHub is here, and what a search finds. One folder is one row, whatever tools worked in it. No React
  and no alias imports, so plain Node can test it (engine/test/folder-list.test.ts).
*/
import type { FoundRepo, GitHubRepo, Project, Thread } from "../../../contracts/src/index.ts";
import { NO_PROJECT_SAID, projectSaid } from "./no-project.ts";

/**
  A path to compare by: no slash at its end, and in one case where the engine's disk makes no difference (a Mac's and a PC's). On Linux, a
  server's window, "App" and "app" are two folders; so are they where the system isn't known, as two rows are no harm and one for two is.
  The engine has gone by the real path already.
*/
export const pathKey = (path: string, platform: string | undefined) => {
  const bare = path.replace(/(?<=.)[\\/]+$/, "");
  return platform === "darwin" || platform === "win32" ? bare.toLowerCase() : bare;
};

/** The folder for work with no project: one row of its own at the top, never one of the folders. */
export const isNoProject = (p: Pick<Project, "name">) => projectSaid(p.name) === NO_PROJECT_SAID;
/** A folder that stands for another computer's sessions (computers.ts): it is listed as that computer, not among this one's folders. */
export const isComputers = (p: Pick<Project, "id">) => p.id.startsWith("pc_");

/** A session someone wrote in: one only brought in from another tool and not carried on, and Security's own scans, make no folder one you worked in. */
const worked = (t: Pick<Thread, "imported" | "security">) => !t.imported && !t.security;

/** When you last worked in each project, by its id: its newest session's last activity, archived ones too. */
export function usedAt(ts: readonly Pick<Thread, "projectId" | "updatedAt" | "imported" | "security">[]): Map<string, number> {
  const at = new Map<string, number>();
  for (const t of ts) if (worked(t)) at.set(t.projectId, Math.max(at.get(t.projectId) ?? 0, t.updatedAt));
  return at;
}

/** A folder of this computer: its project, when you last worked in it (never: none), and any other project here by the same path. */
export type Folder = { project: Project; used?: number; ids: string[] };

/**
  This computer's folders, each once: no design on its own, no bot's hidden home, nothing that stands for another computer, none of the
  app's own (under `home`), none that is there only for a session opened from Imported, and none that is gone from the disk. The Demo's
  sample only while the Demo is on.
*/
export function foldersHere(projects: readonly Project[], used: ReadonlyMap<string, number>, o: { home: string; demo: boolean; platform?: string }): Folder[] {
  const key = (path: string) => pathKey(path, o.platform);
  const own = o.home && `${key(o.home)}/`;
  const by = new Map<string, Folder>();
  for (const p of projects) {
    if (p.kind || p.demoFor || p.missing || p.imported || isNoProject(p) || isComputers(p)) continue;
    if (p.agent === "demo" ? !o.demo : own && key(p.path).replaceAll("\\", "/").startsWith(own.replaceAll("\\", "/"))) continue;
    const at = used.get(p.id);
    const had = by.get(key(p.path));
    if (!had) by.set(key(p.path), { project: p, used: at, ids: [p.id] });
    // The one worked in last speaks for the folder.
    else by.set(key(p.path), { project: (at ?? 0) > (had.used ?? 0) ? p : had.project, used: Math.max(at ?? 0, had.used ?? 0) || undefined, ids: [...had.ids, p.id] });
  }
  return [...by.values()];
}

const lastFirst = (a: Folder, b: Folder) => (b.used ?? 0) - (a.used ?? 0) || a.project.name.localeCompare(b.project.name);
/** How many folders Recents holds, under No project. */
export const RECENTS = 4;
/** Recents: the last few you worked in. One you took off is back once a session there is newer than that. */
export const recentsOf = (folders: readonly Folder[]): Folder[] => folders.filter((f) => f.used !== undefined && f.used > (f.project.offRecents ?? 0)).sort(lastFirst).slice(0, RECENTS);

/** A folder not worked in here yet: a project that was added, or a repository found on the disk that is no project. */
export type Unused = { path: string; name: string; project?: Project };
/** This computer's whole list: what you worked in, the last first, then what you haven't used here, by name. */
export function listHere(folders: readonly Folder[], found: readonly FoundRepo[], known: readonly Project[], platform?: string): { worked: Folder[]; unused: Unused[] } {
  // Any project's path counts as known, also one that is not listed (the app's own folders, a sample), so none comes back as a find. One
  // an import made is no project of yours yet: picked from here, it becomes one.
  const mine = known.filter((p) => !p.imported);
  const taken = new Set(mine.map((p) => pathKey(p.path, platform)));
  const ids = new Set(mine.map((p) => p.id));
  const seen = new Set<string>();
  const unused: Unused[] = folders.filter((f) => f.used === undefined).map((f) => ({ path: f.project.path, name: f.project.name, project: f.project }));
  for (const r of found) {
    const key = pathKey(r.path, platform);
    if (taken.has(key) || seen.has(key) || (r.projectId && ids.has(r.projectId))) continue;
    seen.add(key);
    unused.push({ path: r.path, name: r.name });
  }
  return { worked: folders.filter((f) => f.used !== undefined).sort(lastFirst), unused: unused.sort((a, b) => a.name.localeCompare(b.name)) };
}

/** A repository on GitHub that is on this computer: the project it is, or the clone's path when it is no project yet. */
export function cloneOf(r: Pick<GitHubRepo, "projectId" | "path">, folders: readonly Folder[], platform?: string): { project?: Project; path?: string } | undefined {
  const f = folders.find((x) => (r.projectId !== undefined && x.ids.includes(r.projectId)) || (r.path !== undefined && pathKey(x.project.path, platform) === pathKey(r.path, platform)));
  return f ? { project: f.project } : r.path ? { path: r.path } : undefined;
}

/**
  Which tools worked in each folder, by its path's key: those of the sessions here, then those of what waits in Imported from that folder.
  Each once, in the order given to `order`, the rest after them as they come.
*/
export function toolsAt(here: readonly { path: string; tool: string }[], waiting: readonly { path?: string; source: string }[], order: readonly string[], platform?: string): Map<string, string[]> {
  const by = new Map<string, Set<string>>();
  const add = (path: string, tool: string) => {
    const key = pathKey(path, platform);
    by.set(key, (by.get(key) ?? new Set()).add(tool));
  };
  for (const x of here) add(x.path, x.tool);
  for (const x of waiting) if (x.path) add(x.path, x.source);
  const place = (t: string) => (order.includes(t) ? order.indexOf(t) : order.length);
  return new Map([...by].map(([key, tools]) => [key, [...tools].sort((a, b) => place(a) - place(b))]));
}

/** What is typed, matched in a name first and then in the path or the like: 0, 1, or none. */
const fits = (q: string, name: string, also?: string) => (name.toLowerCase().includes(q) ? 0 : also?.toLowerCase().includes(q) ? 1 : undefined);
/** The rows that match, those by their name before those by their path, each part in the order given. */
export function matching<T>(rows: readonly T[], typed: string, name: (x: T) => string, also?: (x: T) => string | undefined): T[] {
  const q = typed.trim().toLowerCase();
  if (!q) return [...rows];
  const hit = rows.map((x) => ({ x, fit: fits(q, name(x), also?.(x)) })).filter((h) => h.fit !== undefined);
  return [...hit.filter((h) => h.fit === 0), ...hit.filter((h) => h.fit === 1)].map((h) => h.x);
}

/** Which folder New session starts in when none was picked: the one worked in last, else the newest added, else none (No project). */
export function firstFolder(folders: readonly Folder[]): Project | undefined {
  const last = folders.filter((f) => f.used !== undefined).sort(lastFirst)[0];
  return (last ?? [...folders].sort((a, b) => b.project.createdAt - a.project.createdAt)[0])?.project;
}
