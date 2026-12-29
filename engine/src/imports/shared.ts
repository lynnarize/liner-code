/*
  What the readers of the other tools' stores share (one file a tool in this folder): a file's lines read off the engine's thread, plain
  or compressed, up to a limit; which words are the person's own; and how a session is named. Everything read here is somebody else's
  file: an id or a path out of it is only compared or handed on as a parameter, never made into a path or into SQL, and nothing is
  ever written there.
*/
import { constants } from "node:fs";
import { open, readdir, stat } from "node:fs/promises";
import { realpath } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import { createZstdDecompress } from "node:zlib";
import type { ImportTool, Item, ToolKind } from "../../../contracts/src/index.ts";
import { plainLine } from "../../../contracts/src/index.ts";

export type Json = Record<string, unknown>;

/** A session found in a tool's own store. */
export type Past = {
  tool: ImportTool;
  /** The tool's own id of it. */
  id: string;
  title: string;
  /** Its last activity, as the tool's own record says it. */
  at: number;
  /** The folder it worked in, as the disk has it; "" when it names none. */
  cwd: string;
};
/** What a reader is asked: only sessions of these folders (real paths), and how many of the newest files it looks through. */
export type Ask = { env: NodeJS.ProcessEnv; folders?: Set<string>; latest?: number };
/** A reader's answer: null when its store is there and can't be read now (locked, another shape), which is not the same as empty. */
export type Read = Past[] | null;
/** A session read whole: what goes on its timeline here. `earlier`: turns at its start that were left out, as it is very long; `cut`: its end wasn't read, as it holds more than READ_MAX. */
export type Transcript = { items: Item[]; turns: number; model: string; title: string; started: number; earlier: number; cut: boolean };

export const homeOf = (env: NodeJS.ProcessEnv) => env.HOME || homedir();
/** An id fit to be looked for and handed to a tool: letters, digits, dashes and underscores, never starting as an option does. */
export const plainId = (id: unknown): id is string => typeof id === "string" && /^\w[\w-]{0,127}$/.test(id);

/** A folder as the disk has it, links followed and each name in its own case (~/code/app is ~/Code/App there); as given when it isn't there. */
const native = promisify(realpath.native);
export const real = (p: string) => native(p).catch(() => p);
/** The same for many sessions, each folder looked up once. */
export function reals() {
  const seen = new Map<string, Promise<string>>();
  return (p: string) => (p ? (seen.get(p) ?? seen.set(p, real(p)).get(p)!) : Promise.resolve(""));
}

export const parse = (line: string): Json | null => {
  try {
    const v = JSON.parse(line) as unknown;
    return v && typeof v === "object" ? (v as Json) : null;
  } catch {
    return null;
  }
};

/** Words the person wrote, not a tool's own wrappers (<command-name>, <environment_context>, caveats, Codex's AGENTS.md, interrupt markers, a scheduled run's order). */
export const yours = (text: string) => Boolean(text.trim()) && !/^\s*(<[a-z_-]+>|<scheduled-task\b|Caveat:|# AGENTS\.md instructions for |\[Request interrupted by user)/i.test(text);
/** Liner Code's own one-off reads (a review, a commit message, a Desk answer), from before they stopped leaving transcripts. */
export const linerOwn = (text: string) =>
  /^(You review a change another agent|You check another agent's work|You decide, for a person,|What was asked in the session:|Write the (commit message for these changes|pull request for this branch)|Someone is deciding on a coding session's work)/.test(text.trim());
/** One line of at most 70 characters, for a row: the first with anything in it, cleaned of what can't be seen (plainLine), whichever tool it comes from. */
export const titleOf = (text: string) => {
  for (const l of text.slice(0, 20_000).split("\n")) {
    const line = plainLine(l, 71);
    if (line) return [...line].length > 70 ? `${[...line].slice(0, 69).join("").trimEnd()}…` : line;
  }
  return "";
};

/** Plain text out of a message's content, however a tool wraps it: words, a list of parts, or an object with either. */
export function textIn(v: unknown): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map((p) => (typeof p === "string" ? p : typeof (p as Json | null)?.text === "string" ? String((p as Json).text) : "")).filter(Boolean).join("\n");
  if (v && typeof v === "object") {
    const o = v as Json;
    if (typeof o.text === "string") return o.text;
    if (typeof o.content === "string" || Array.isArray(o.content)) return textIn(o.content);
  }
  return "";
}

/** A time a tool wrote, in milliseconds: an ISO string, seconds or milliseconds; 0 when it is none. */
export const timeOf = (v: unknown): number => {
  const n = typeof v === "string" ? Date.parse(v) : typeof v === "number" ? (v < 1e11 ? v * 1000 : v) : 0;
  return Number.isFinite(n) ? n : 0;
};

/* ---------- Files ---------- */

export type Dated = { f: string; at: number; size: number };
/** No more than this many files of one tool are looked through, the newest first. */
export const LATEST_MAX = 5000;

/** `fn` over `xs`, a few at a time, so a tree of thousands doesn't open thousands of files at once. */
export async function each<T, R>(xs: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => {
    while (i < xs.length) {
      const at = i++;
      out[at] = await fn(xs[at]);
    }
  }));
  return out;
}

/** The newest plain files among these, by their time. One gone since the folder was read, a folder or a pipe named like a session, is one less. */
export async function newest(files: string[], latest = LATEST_MAX): Promise<Dated[]> {
  const dated = await each(files, 64, async (f): Promise<Dated | null> => {
    try {
      const st = await stat(f);
      return st.isFile() ? { f, at: st.mtimeMs, size: st.size } : null;
    } catch {
      return null;
    }
  });
  return dated.filter((d): d is Dated => d !== null).sort((a, b) => b.at - a.at).slice(0, latest);
}

/** The files under `root` whose name matches, from a walk that stays inside it: a link is never followed, and a folder that can't be read is passed over. */
export async function under(root: string, match: (name: string) => boolean): Promise<string[]> {
  const files: string[] = [];
  let dirs = [root];
  while (dirs.length) {
    const next: string[] = [];
    await each(dirs, 32, async (dir) => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const d of entries) {
        if (d.isDirectory()) next.push(join(dir, d.name));
        else if (d.isFile() && match(d.name)) files.push(join(dir, d.name));
      }
    });
    dirs = next;
  }
  return files;
}

/** A line longer than this is let go of: nothing a person or an agent said is, only a picture or a tool's output. */
const LINE_MAX = 32 * 1024 * 1024;
/**
  A file's lines, plain or compressed (.zst), as they are read: whoever has enough stops, and the rest is never read. `cap`: at most
  so many bytes, as they are once unpacked, so a small file that unpacks to a huge one ends too. A file cut short or damaged gives
  the lines before the damage. Nothing for what is no plain file (a pipe would never answer).
*/
export async function* linesOf(file: string, cap = Infinity, took?: (bytes: number) => boolean): AsyncGenerator<string> {
  let fh;
  try {
    // Never waits on a pipe swapped in since the folder was read; one is turned away below, unread.
    fh = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  } catch {
    return;
  }
  const streams: { destroy(): unknown }[] = [];
  try {
    if (!(await fh.stat()).isFile()) return;
    // Read piece by piece through its own handle, which alone closes it.
    const pieces = (async function* () {
      for (;;) {
        const { bytesRead, buffer } = await fh.read(Buffer.allocUnsafe(64 * 1024), 0, 64 * 1024, null);
        if (!bytesRead) return;
        yield buffer.subarray(0, bytesRead);
      }
    })();
    let from: AsyncIterable<Buffer> = pieces;
    if (file.endsWith(".zst")) {
      const raw = Readable.from(pieces);
      const un = createZstdDecompress();
      streams.push(raw, un);
      // A read that fails ends the unpacker with it, whose own error ends the loop below.
      raw.on("error", (e) => un.destroy(e));
      from = raw.pipe(un);
    }
    let parts: Buffer[] = [];
    let held = 0;
    let seen = 0;
    try {
      for await (const chunk of from) {
        seen += chunk.length;
        // Whoever reads it whole counts what it unpacks to, and says when that is enough.
        if (took && !took(chunk.length)) return;
        let start = 0;
        for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, start)) {
          const piece = chunk.subarray(start, end);
          start = end + 1;
          if (held + piece.length <= LINE_MAX) yield (parts.length ? Buffer.concat([...parts, piece]) : piece).toString("utf8");
          parts = [];
          held = 0;
        }
        const rest = chunk.subarray(start);
        held += rest.length;
        if (held <= LINE_MAX) parts.push(rest);
        else parts = [];
        if (seen >= cap) return;
      }
    } catch {
      // damaged from here on
    }
    if (parts.length && held <= LINE_MAX) yield Buffer.concat(parts).toString("utf8");
  } finally {
    for (const s of streams) s.destroy();
    await fh.close().catch(() => {});
  }
}

/** A file's last lines, from the first whole one in its last `bytes`. */
export async function tailOf(file: string, size: number, bytes = 64 * 1024): Promise<string[]> {
  let fh;
  try {
    fh = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  } catch {
    return [];
  }
  try {
    if (!(await fh.stat()).isFile()) return [];
    const from = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - from);
    const { bytesRead } = await fh.read(buf, 0, buf.length, from);
    const lines = buf.subarray(0, bytesRead).toString("utf8").split("\n");
    return from ? lines.slice(1) : lines;
  } catch {
    return [];
  } finally {
    await fh.close().catch(() => {});
  }
}

/**
  What a session file's ends said, kept by its path while its time and size stay the same: the lists are asked for again each time the
  window comes back, and only a file that changed is read again. Cleared when it grows past HEADS_MAX.
*/
const heads = new Map<string, { at: number; size: number; v: unknown }>();
const HEADS_MAX = 20_000;
export async function cachedHead<T>(d: Dated, read: () => Promise<T>): Promise<T> {
  const had = heads.get(d.f);
  if (had && had.at === d.at && had.size === d.size) return had.v as T;
  const v = await read();
  if (heads.size >= HEADS_MAX) heads.clear();
  heads.set(d.f, { at: d.at, size: d.size, v });
  return v;
}

/* ---------- A session read whole ---------- */

/** The most of a session's timeline that is brought in, the newest: a session of months has tens of thousands of steps, and the tool that carries it on has them all. */
export const ITEMS_MAX = 4000;

/** The most of one transcript that is read, in bytes as they are once unpacked: a small file can unpack to one that would never end. An object, so a test needn't write as much. */
export const readMax = { bytes: 512 * 1024 * 1024 };

/** The timeline a reader fills as it goes through a transcript: what was asked, said and done, in turns. */
export function telling(tool: ImportTool, uid: (p: string) => string) {
  let items: Item[] = [];
  let turn = 0;
  let model = "";
  let title = "";
  let started = 0;
  let inTurn = false;
  let read = 0;
  let over = false;
  const agent = (at: number) => {
    if (inTurn || !turn) return;
    inTurn = true;
    items.push({ kind: "turn", id: uid("it"), turn, at, agent: `@${tool}:${model || "default"}`, model: model || "default", status: "done" });
  };
  /** Down to the newest ITEMS_MAX, from the start of a turn: held at no more than twice that while reading. */
  const cut = (most: number) => {
    if (items.length <= most) return;
    let from = items.length - ITEMS_MAX;
    while (from < items.length && items[from].kind !== "user") from++;
    // One turn longer than all of that keeps its own newest steps.
    items = items.slice(from < items.length ? from : items.length - ITEMS_MAX);
  };
  return {
    /** When what is told next happened, else when the session began. */
    when: (v: unknown) => {
      const at = timeOf(v);
      if (at && !started) started = at;
      return at || started || Date.now();
    },
    named: (t: string, again = false) => void ((again || !title) && titleOf(t) && (title = titleOf(t))),
    /** So many more bytes of it read: false once it is too much, and the reader stops there. */
    took: (bytes: number) => {
      read += bytes;
      over ||= read > readMax.bytes;
      return !over;
    },
    on: (m: string) => void (m.trim() && (model = m.trim())),
    you: (text: string, at: number) => {
      cut(ITEMS_MAX * 2);
      turn++;
      inTurn = false;
      if (!title) title = titleOf(text);
      items.push({ kind: "user", id: uid("it"), turn, at, text });
    },
    says: (text: string, at: number) => {
      if (!text.trim()) return;
      agent(at);
      items.push({ kind: "text", id: uid("it"), turn, at, text, streaming: false });
    },
    did: (name: string, kind: ToolKind, what: string, at: number) => {
      if (!turn) return;
      agent(at);
      items.push({ kind: "tool", id: uid("it"), turn, at, tool: name, toolKind: kind, title: what, status: "done" });
      if (items.length > ITEMS_MAX * 2) cut(ITEMS_MAX * 2);
    },
    result: (): Transcript => {
      cut(ITEMS_MAX);
      const first = items[0]?.turn ?? 0;
      return { items, turns: turn, model, title, started, earlier: Math.max(0, first - 1), cut: over };
    },
  };
}
export type Telling = ReturnType<typeof telling>;

/** A command as a step's title: its first line, cut. */
export const ran = (command: string) => `Run ${command.split("\n")[0].slice(0, 120)}`;
