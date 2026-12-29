/*
  Past sessions of the other tools on this Mac (Claude Code, OpenCode, Codex, T3 Code, Hermes), found and read, to carry on here. What
  was asked, said and done goes on the timeline (reasoning and tool output stay out), and the session keeps the tool's own id, so its
  next turn resumes that conversation where it left off. One reader a tool is in imports/; what is brought in and waits is kept by
  imported.ts.
*/
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ImportableSession, ImportedSession, ImportSource, ImportTool, RecentSession } from "../../contracts/src/index.ts";
import { claudePast, claudeTold } from "./imports/claude.ts";
import { codexPast, codexTold } from "./imports/codex.ts";
import { hermesPast, hermesTold } from "./imports/hermes.ts";
import { opencodePast, opencodeTold } from "./imports/opencode.ts";
import { homeOf, plainId, real, telling, titleOf, type Ask, type Past, type Read, type Transcript } from "./imports/shared.ts";
import { t3Past, t3Told } from "./imports/t3.ts";
import { folderAt, inside, type Folder } from "./main-folder.ts";
import { uid } from "./store.ts";

/** How many of a tool's latest sessions are looked through for the short lists (sessions.recent). */
const LATEST = 60;

const READERS: Record<ImportTool, (ask: Ask) => Promise<Read>> = { claude: claudePast, opencode: opencodePast, codex: codexPast, hermes: hermesPast };
const TOOLS = Object.keys(READERS) as ImportTool[];
const keyOf = (x: { tool: string; id: string }) => `${x.tool}:${x.id}`;
const byNewest = (a: { at: number }, b: { at: number }) => b.at - a.at;

/** The sessions any supported tool has for this folder, newest first, leaving out ones already here ("<tool>:<id>"). */
export async function importable(cwd: string, env: NodeJS.ProcessEnv, have: Set<string>): Promise<ImportableSession[]> {
  const folders = new Set([await real(cwd)]);
  const found = await Promise.all(TOOLS.map((t) => READERS[t]({ env, folders, latest: LATEST })));
  return found.flatMap((r) => r ?? []).filter((x) => !have.has(keyOf(x))).map(({ tool, id, title, at }) => ({ tool, id, title: titleOf(title), at })).sort(byNewest);
}

/**
  The newest sessions in the tools' stores for your projects, newest first, each with its project: `n` in all, or with `each`, `n` from
  each tool, so a tool used all day doesn't crowd the others out. Ones already here are left out, and so are the tools in `not`: what
  they have waits in Imported. For Carry on, which asks again each time the window comes back.
*/
export async function recentSessions(projects: { id: string; path: string }[], env: NodeJS.ProcessEnv, have: Set<string>, n: number, each = false, not: ReadonlySet<ImportSource> = new Set()): Promise<RecentSession[]> {
  const byPath = new Map<string, string>();
  for (const p of projects) {
    const here = await real(p.path);
    if (!byPath.has(here)) byPath.set(here, p.id);
  }
  if (!byPath.size) return [];
  const folders = new Set(byPath.keys());
  // What T3 Code ran waits in Imported once its sessions are brought in: it isn't offered as the tool's own then.
  const t3 = not.has("t3") ? await t3Past(env) : undefined;
  const found = (await Promise.all(TOOLS.filter((t) => !not.has(t)).map((t) => READERS[t]({ env, folders, latest: LATEST })))).flatMap((r) => r ?? []);
  const now = Date.now();
  const out = found.filter((x) => byPath.has(x.cwd) && !have.has(keyOf(x)) && !t3?.ran.has(keyOf(x))).map(({ tool, id, title, at, cwd }): RecentSession => ({ tool, id, title: titleOf(title), at: Math.min(at, now), projectId: byPath.get(cwd)! })).sort(byNewest);
  if (!each) return out.slice(0, n);
  const taken = new Map<string, number>();
  return out.filter((x) => {
    const k = (taken.get(x.tool) ?? 0) + 1;
    taken.set(x.tool, k);
    return k <= n;
  });
}

/* ---------- All a source has (imported.ts) ---------- */

/** A session that can be brought in: its row, and the worktree it worked in when that isn't its folder itself. */
export type Found = Omit<ImportedSession, "threadId"> & { tree?: { path: string; root: string } };

/** The temporary folders: what was done there was a try, and its folder goes. Its own object, so a test, whose folders are all there, can say otherwise. */
export const temporary = {
  has: (path: string) => /^(\/private)?\/(tmp|var)(\/|$)/.test(path) || inside(path, tmpdir()),
};

/**
  Everything the sources have to bring in, by source: null for one whose store can't be read now. `own`: Liner Code's own folders, as
  nothing in them is a session of yours elsewhere; `have`: what is in Liner Code already. A session T3 Code ran is T3 Code's, whether
  or not that source is asked for, and never the tool's a second time: while its database can't be read, by what it `ran` as last heard
  (`onRan`). `made`: whether Liner Code made a folder that is somewhere else.
*/
export async function allPast(sources: readonly ImportSource[], env: NodeJS.ProcessEnv, own: string[], have: (key: string) => boolean, o: { made?: (path: string) => boolean; ran?: ReadonlySet<string>; onRan?: (ran: Set<string>) => void } = {}): Promise<Map<ImportSource, Found[] | null>> {
  const out = new Map<ImportSource, Found[] | null>();
  const [home, ...mine] = await Promise.all([homeOf(env), ...own].map(real));
  const folders = new Map<string, Promise<Folder | undefined | "none">>();
  /** Where a session worked: "none" for the home folder, the disk itself or no folder at all (no project); undefined for a folder that is left out. */
  const place = (cwd: string) => {
    const known = folders.get(cwd);
    if (known) return known;
    const look = async (): Promise<Folder | undefined | "none"> => {
      if (!cwd || cwd === home || join(cwd, "..") === cwd) return "none";
      const f = temporary.has(cwd) ? undefined : await folderAt(cwd);
      if (!f || [cwd, f.path].some((p) => temporary.has(p) || mine.some((m) => inside(p, m)) || o.made?.(p))) return undefined;
      return f.path === home ? "none" : f;
    };
    const p = look();
    folders.set(cwd, p);
    return p;
  };
  const t3 = await t3Past(env);
  if (t3 !== null) o.onRan?.(t3?.ran ?? new Set());
  const ran = t3 === null ? (o.ran ?? new Set<string>()) : t3?.ran;
  await Promise.all(
    sources.map(async (source) => {
      const read: Read = source === "t3" ? (t3 === null ? null : (t3?.sessions ?? [])) : await READERS[source]({ env });
      if (!read) return void out.set(source, null);
      const rows = new Map<string, Found>();
      for (const x of read as (Past & { by?: string })[]) {
        const key = `${source}:${x.id}`;
        if (rows.has(key) || have(keyOf(x)) || !plainId(x.id)) continue;
        // T3 Code runs its own small asks on Codex too (naming a session): where its database is there to say which are sessions, the rest are none.
        if (source !== "t3" && ran && (ran.has(keyOf(x)) || x.by === "T3 Code")) continue;
        const f = await place(x.cwd);
        if (!f) continue;
        rows.set(key, { key, source, tool: x.tool, id: x.id, title: titleOf(x.title) || "A session brought in", at: x.at, ...(f === "none" ? {} : { path: f.path, ...(f.tree ? { tree: { path: x.cwd, root: f.tree } } : {}) }) });
      }
      out.set(source, [...rows.values()].sort(byNewest));
    }),
  );
  return out;
}

/** What was read from a tool goes under ids of its own, so what the person wrote here is told apart from it whatever else was lost. */
const READ_ID = () => uid("im");
export const wasRead = (id: string) => id.startsWith("im_");

/** Reads a session whole, off the engine's loop, line by line or row by row, its newest part when it is very long (ITEMS_MAX). `t3`: T3 Code's own copy is read where the tool no longer has it. */
export async function streamTranscript(tool: ImportTool, id: string, cwd: string, env: NodeJS.ProcessEnv, t3 = false): Promise<Transcript> {
  // A plain session id only: it names a file, and an empty one would match any.
  if (plainId(id)) {
    const t = telling(tool, READ_ID);
    const at = cwd ? await real(cwd) : "";
    const told = tool === "claude" ? await claudeTold(env, id, at, t) : tool === "codex" ? await codexTold(env, id, t) : tool === "opencode" ? await opencodeTold(env, id, at, t) : await hermesTold(env, id, at, t);
    if (told) return t.result();
    if (t3) {
      const kept = telling(tool, READ_ID);
      if (await t3Told(env, tool, id, kept)) return kept.result();
    }
  }
  throw new Error("That session isn't there any more.");
}

/** Liner Code's own folders on this Mac, whichever home this engine has: what was done in them was done from here. */
export const linerFolders = (home: string, env: NodeJS.ProcessEnv) => [home, join(homeOf(env), ".liner-code"), join(homeOf(env), ".liner-server"), join(homeOf(env), "Liner Designs"), ...(env.LINER_DESIGNS_HOME ? [env.LINER_DESIGNS_HOME] : [])];
