/*
  Claude Code's auto memory, taken back with the turns that wrote it. Its notes live outside the project, under Claude's own
  folder, and every later session reads them, so after Edit from here a note the removed turns wrote would bring back what
  the conversation no longer holds. Claude writes them with its ordinary Write and Edit calls, and its transcript keeps what
  each call found and left (toolUseResult: originalFile, content, oldString/newString), so each note can be put back as it
  was before those turns, or deleted where they made it. A note changed since (another session, you) is left as it is.
  Only paths inside a memory folder are ever touched. A Bash command that wrote a note leaves no such record and stays.
*/
import { existsSync, lstatSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Item } from "../../contracts/src/index.ts";

type Json = Record<string, unknown>;
const field = (o: unknown, k: string): unknown => (o && typeof o === "object" ? (o as Json)[k] : undefined);
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** One note to put back: what the newest removed write left (anything else there now means it changed since), and what it held before the oldest (null: those turns made it). */
export type MemoryUndo = { path: string; expected: string; restore: string | null };

/** What one Write, Edit or MultiEdit result found in a file and left there; undefined where the result doesn't say. */
function writeOf(result: unknown): { path: string; before: string | null; after: string } | undefined {
  const path = str(field(result, "filePath"));
  if (!path) return undefined;
  // null: the call made the file. Older MultiEdit results name it originalFileContents.
  const original = field(result, "originalFile") !== undefined ? field(result, "originalFile") : field(result, "originalFileContents");
  const before = original === null ? null : str(original);
  const content = str(field(result, "content"));
  if (content !== undefined && before !== undefined) return { path, before, after: content };
  if (typeof before !== "string") return undefined;
  const swap = (text: string, edit: unknown) => {
    const from = str(field(edit, "oldString") ?? field(edit, "old_string"));
    const to = str(field(edit, "newString") ?? field(edit, "new_string"));
    if (from === undefined || to === undefined) return undefined;
    return field(edit, "replaceAll") === true || field(edit, "replace_all") === true ? text.split(from).join(to) : text.replace(from, () => to);
  };
  const edits = field(result, "edits");
  if (Array.isArray(edits)) {
    let after: string | undefined = before;
    for (const e of edits) after = after === undefined ? undefined : swap(after, e);
    return after === undefined ? undefined : { path, before, after };
  }
  const after = swap(before, result);
  return after === undefined ? undefined : { path, before, after };
}

/** Claude Code stamps a note's frontmatter `modified:` line as it writes, after what the transcript records: that line alone isn't a change. */
const unstamped = (text: string) => {
  if (!text.startsWith("---\n")) return text;
  const end = text.indexOf("\n---", 3);
  return end < 0 ? text : text.slice(0, end).replace(/^[ \t]*modified:[^\n]*$/gm, "") + text.slice(end);
};

/** Whether a note on disk is still as the removed turns left it. */
export const unchangedSince = (now: string | undefined, u: MemoryUndo) => now !== undefined && unstamped(now) === unstamped(u.expected);

/** When a removed turn ran, in milliseconds: from its first item to its end. */
export type TurnWindow = { from: number; to: number };
/** How long after a turn's recorded end a line of its transcript may still be stamped: Claude stamps each line before Liner hears the turn end. */
const END_SLACK = 2000;

/**
  When each turn from `from` on ran, by the thread's items: from its first item to the latest end its turn rows or calls
  record. `after`: nothing before it counts (a fork's copied turns ran in its parent, and keep their times).
*/
export function turnWindows(items: Item[], from: number, after = 0): TurnWindow[] {
  const turns = new Map<number, TurnWindow>();
  for (const x of items) {
    if (x.turn < from) continue;
    const end = x.kind === "turn" ? x.at + (x.seconds ?? 0) * 1000 + (x.waited ?? 0) : x.kind === "tool" ? x.at + (x.seconds ?? 0) * 1000 : x.at;
    const w = turns.get(x.turn);
    turns.set(x.turn, w ? { from: Math.min(w.from, x.at), to: Math.max(w.to, end) } : { from: x.at, to: end });
  }
  return [...turns.values()].flatMap((w) => (w.to + END_SLACK < after ? [] : [{ from: Math.max(w.from, after), to: w.to + END_SLACK }]));
}

/**
  The memory writes in a Claude transcript that the removed turns made, as one undo per note: those stamped inside one of
  their windows (or, given a time, from it on). Main conversation only: a subagent's lines (isSidechain) aren't the turns'
  own record. Never a line Claude copied from another session (forkedFrom: a fork's history is its parent's), nor one
  written from Claude's own command line (entrypoint "cli": you resumed the same session in a terminal, and its turns are
  yours, not Liner's, which come through the Agent SDK). A note another session wrote between two of those writes (one
  doesn't pick up where the last left it) is put back only to that other write.
*/
export function memoryUndos(lines: string[], when: number | TurnWindow[], isMemory: (path: string) => boolean): MemoryUndo[] {
  const ran = (at: number) => (typeof when === "number" ? at >= when : when.some((w) => at >= w.from && at <= w.to));
  const writes: NonNullable<ReturnType<typeof writeOf>>[] = [];
  for (const line of lines) {
    if (!line.includes("toolUseResult")) continue;
    let e: unknown;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (field(e, "isSidechain") === true || field(e, "forkedFrom") !== undefined) continue;
    const entry = str(field(e, "entrypoint"));
    if (entry !== undefined && !entry.startsWith("sdk")) continue;
    const at = Date.parse(str(field(e, "timestamp")) ?? "");
    if (!ran(at)) continue;
    const w = writeOf(field(e, "toolUseResult"));
    if (w && isMemory(w.path)) writes.push(w);
  }
  const undos = new Map<string, MemoryUndo>();
  const broken = new Set<string>();
  for (const w of writes.reverse()) {
    if (broken.has(w.path)) continue;
    const newer = undos.get(w.path);
    if (newer && (newer.restore === null || unstamped(newer.restore) !== unstamped(w.after))) {
      broken.add(w.path);
      continue;
    }
    undos.set(w.path, { path: w.path, expected: newer?.expected ?? w.after, restore: w.before });
  }
  return [...undos.values()];
}

/** A folder Claude's settings name for its memory (autoMemoryDirectory), as Claude reads it: ~/ from your home, else absolute. */
function settingDir(file: string): string | undefined {
  let dir: unknown;
  try {
    dir = field(JSON.parse(readFileSync(file, "utf8")), "autoMemoryDirectory");
  } catch {
    return undefined;
  }
  if (typeof dir !== "string" || !dir.trim()) return undefined;
  const p = dir.startsWith("~/") || dir.startsWith("~\\") ? join(homedir(), dir.slice(2)) : dir;
  return isAbsolute(p) ? resolve(p) : undefined;
}

const inside = (root: string, p: string) => {
  const r = relative(root, p);
  return Boolean(r) && !r.startsWith("..") && !isAbsolute(r);
};

/**
  Whether `path` is one of Claude Code's memory notes for this account: under <config>/projects/<a project>/memory/ (or the
  same under CLAUDE_CODE_REMOTE_MEMORY_DIR), <config>/memory/, or a memory folder your own settings or the project's local
  settings name. A folder named in the checked-in .claude/settings.json is not one: Claude itself ignores it there. A named
  folder that would hold your home, Claude's folder or the project whole is no memory folder either.
*/
export function memoryFolders(env: NodeJS.ProcessEnv, cwd: string): (path: string) => boolean {
  const config = env.CLAUDE_CONFIG_DIR?.trim() ? resolve(cwd, env.CLAUDE_CONFIG_DIR.trim()) : join(homedir(), ".claude");
  const bases = [config, ...(env.CLAUDE_CODE_REMOTE_MEMORY_DIR?.trim() ? [resolve(env.CLAUDE_CODE_REMOTE_MEMORY_DIR.trim())] : [])];
  const wide = [homedir(), config, resolve(cwd)];
  const named = [settingDir(join(config, "settings.json")), settingDir(join(cwd, ".claude", "settings.local.json"))].filter((d): d is string => Boolean(d) && d!.length > 3 && !wide.some((w) => w === d || inside(d!, w)));
  const roots = [join(config, "memory"), ...named];
  return (path) => {
    const p = resolve(path);
    if (roots.some((r) => inside(r, p))) return true;
    return bases.some((b) => {
      const parts = relative(join(b, "projects"), p).split(sep);
      return parts.length > 2 && parts[0] !== ".." && parts[0] !== "" && !isAbsolute(parts[0]) && parts[1] === "memory";
    });
  };
}

/** A Claude session's transcript under this account's folder, whichever project folder Claude filed it in. */
function transcriptOf(env: NodeJS.ProcessEnv, cwd: string, session: string): string | undefined {
  if (!/^[\w-]+$/.test(session)) return undefined;
  const projects = join(env.CLAUDE_CONFIG_DIR?.trim() ? resolve(cwd, env.CLAUDE_CONFIG_DIR.trim()) : join(homedir(), ".claude"), "projects");
  const usual = join(projects, resolve(cwd).replace(/[^a-zA-Z0-9]/g, "-"), `${session}.jsonl`);
  if (existsSync(usual)) return usual;
  try {
    for (const d of readdirSync(projects, { withFileTypes: true })) if (d.isDirectory() && existsSync(join(projects, d.name, `${session}.jsonl`))) return join(projects, d.name, `${session}.jsonl`);
  } catch {}
  return undefined;
}

/**
  Takes back the memory notes Claude sessions wrote in the removed turns (`when`, as memoryUndos): each session's account environment, its id, and the
  folder it ran in. `keep`: paths left alone whatever their transcript says (the project's own files, when you keep them).
  Never throws: a note it can't put back stays, and the rewind goes on. How many notes it put back or deleted.
*/
export function undoMemory(sessions: { env: NodeJS.ProcessEnv; id: string }[], cwd: string, when: number | TurnWindow[], keep: (path: string) => boolean = () => false): number {
  let done = 0;
  for (const s of sessions) {
    try {
      const file = transcriptOf(s.env, cwd, s.id);
      if (!file) continue;
      const isMemory = memoryFolders(s.env, cwd);
      for (const u of memoryUndos(readFileSync(file, "utf8").split("\n"), when, (p) => isMemory(p) && !keep(resolve(p)))) {
        try {
          // A link isn't written through: the note Claude wrote is a plain file.
          if (existsSync(u.path) && !lstatSync(u.path).isFile()) continue;
          const now = existsSync(u.path) ? readFileSync(u.path, "utf8") : undefined;
          if (!unchangedSince(now, u)) continue;
          if (u.restore === null) unlinkSync(u.path);
          else writeFileSync(u.path, u.restore);
          done++;
        } catch {}
      }
    } catch {}
  }
  return done;
}
