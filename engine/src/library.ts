/*
  The Library: what agents made that you can open, across your projects (contracts/src/library.ts). One entry per thing, never
  per version: a page a chat showed (the same title in one session is one page, its newest wins), an .html file, a design, a
  document or a picture a turn added, and an app of a folder's .claude/launch.json once it has run.

  The list is kept in <home>/library.json, never with a page's HTML (that is read from the timeline when asked), and is filled
  two ways. Live: the store's events mark a session, the designs or a folder's servers as changed, and a few hundred
  milliseconds after things settle each is worked out again; {type: "library"} goes out only when the list really changed.
  And once, the first count: older sessions are read a few at a time with a pause between (Store.peek, so no timeline stays in
  memory), each kept as done so a restart goes on where it left off. What the first count finds is not new.

  A path here comes from a checkpoint, which an agent controls: it is checked as it is taken (no absolute path, no ..) and
  again as it is read or opened (files.ts insideReal: links followed first, the real file inside the folder).
*/
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, openSync, closeSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { LaunchServer, Project, Thread, UserShown } from "../../contracts/src/index.ts";
import type { CodeDesignInfo, DesignFileInfo } from "../../contracts/src/design.ts";
import type { DesignScope } from "./design-start.ts";
import type { LibraryContent, LibraryItem, LibraryKind, LibraryPicture } from "../../contracts/src/library.ts";
import { staysOpen } from "./exec.ts";
import { insideReal } from "./files.ts";
import { readLaunch } from "./launch.ts";
import { writeAtomic, type Store } from "./store.ts";

/** The index's shape on disk; another number is an older file, started afresh. */
const VERSION = 1;
/** How many things the index keeps, the newest. */
export const LIBRARY_MAX = 2000;
/** A page read from a file, at most. */
const PAGE_MAX = 2 * 1024 * 1024;
/** A document's words, the start of them. */
const TEXT_MAX = 200 * 1024;
/** A picture, at most, in MB. */
const PICTURE_MB = 10;
/** An app's picture, or a page's, at most. */
const SHOT_MAX = 4 * 1024 * 1024;
/** What you ask to change, at most: what the chat shows of a message (runtime.ts shownOf) keeps this much. */
export const CHANGE_MAX = 2000;
/** A turn that added more files of one kind than this was adding material, not making a result. */
const MATERIAL = 6;
/** How long a folder's launch.json is taken as read. */
const LOOK_MS = 10_000;
/** The slow look: every this often, this many listed files are looked for again on disk, so the whole list is looked at about once a minute. */
const SLOW_MS = 3000;
const SLOW_EACH = 100;
/** While turns run without end, the first count still reads a few sessions this often, so it always finishes. */
const BUSY_MAX = 30_000;
/** How long the designs, read whole, are taken as read when nothing said they changed. */
const DESIGNS_MS = 60_000;

const DOCUMENTS = new Set(["pdf", "docx", "doc", "odt", "rtf", "pptx", "ppt", "key", "xlsx", "xls", "csv", "numbers", "pages", "md", "txt"]);
const PICTURES = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"]);
const PAGES = new Set(["html", "htm"]);
/** What a document's preview reads as words. */
const WORDS = new Set(["md", "txt", "csv"]);
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml" };
/** Folders whose files are never a thing: hidden ones (any name starting with a dot) and these. */
const NOT_IN = new Set(["node_modules", "dist", "build", "out", "coverage", "vendor", "test", "tests", "__tests__", "fixtures", "__fixtures__", "__snapshots__", "__mocks__"]);
/** Files every code project has, by name without its extension, in any case. */
const ALWAYS = new Set(["readme", "changelog", "changes", "history", "claude", "agents", "gemini", "license", "licence", "copying", "notice", "authors", "contributors", "contributing", "security", "skill", "todo", "code_of_conduct", "codeowners", "maintainers", "support", "funding", "citation", "cmakelists", "robots", "humans", "llms", "ads", "runtime", "version", "constraints"]);
const PIP = /^(?:dev-)?requirements(?:[-_.][\w-]+)?$/;

/** Whether a file starts as a zip does (PK), as a Keynote file does. */
function zipped(file: string) {
  try {
    const fd = openSync(file, "r");
    try {
      const b = Buffer.alloc(2);
      return readSync(fd, b, 0, 2, 0) === 2 && b.toString("latin1") === "PK";
    } finally {
      closeSync(fd);
    }
  } catch {
    return false;
  }
}

const hash = (...parts: string[]) => createHash("sha1").update(parts.join("\0")).digest("hex").slice(0, 20);
const extOf = (path: string) => /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? "";

/** What kind of thing a path an agent added is, or null when it isn't one (a code file, a file every project has, one in a folder of tools or tests). */
export function kindOfPath(path: string): LibraryKind | null {
  const parts = path.split("/");
  const name = parts.pop() ?? "";
  if (parts.some((p) => p.startsWith(".") || NOT_IN.has(p.toLowerCase()))) return null;
  const ext = extOf(name);
  const stem = (ext ? name.slice(0, -ext.length - 1) : name).toLowerCase();
  if (!stem || ALWAYS.has(stem) || PIP.test(stem)) return null;
  return PAGES.has(ext) ? "page" : DOCUMENTS.has(ext) ? "document" : PICTURES.has(ext) ? "picture" : null;
}

/** A checkpoint's path as one inside a folder, or null for one that could leave it (absolute, .., a drive, a NUL). */
export function plainPath(path: unknown): string | null {
  if (typeof path !== "string" || !path || path.length > 1000 || path.includes("\0")) return null;
  const p = path.replace(/\\/g, "/");
  if (isAbsolute(p) || /^[a-z]:/i.test(p) || p.startsWith("/")) return null;
  const parts = p.split("/").filter((x) => x && x !== ".");
  if (!parts.length || parts.includes("..")) return null;
  return parts.join("/");
}

/** One thing as the index keeps it: LibraryItem's facts without what is worked out as it's listed (fresh, an app's state). */
type Kept = {
  id: string;
  kind: LibraryKind;
  name: string;
  projectId: string;
  at: number;
  /** When you last opened it. */
  seen?: number;
  /** The session that made it, and its title when last known (kept once the session is gone, unset then). */
  thread?: string;
  title?: string;
  /** The bot whose work that session was: kept when the session is gone, so the Library still says who made it. */
  bot?: string;
  path?: string;
  ext?: string;
  /** The folder the path is from: the session's own (a worktree's) when it was made. */
  cwd?: string;
  /** The path was written before checkpoints kept paths the folder's own (FileChange.rel): it may still start with the repository's way down. */
  loose?: true;
  shown?: true;
  /** A shown page's newest item, to read its HTML by. */
  item?: string;
  design?: { file: string } | { threadId: string; id: string };
  app?: { root: string; name: string; threadId?: string };
  shot?: number;
  /** When other sessions last changed it, by session: it lists as the latest of these and its own `at`. */
  also?: Record<string, number>;
};
/** `saved`: when the index was written, so a start reads again what changed after it (a quit inside the settling wait). */
type Saved = { v: number; since: number; saved?: number; done: string[]; items: Kept[] };
/** How much earlier than its last save a session's change is still read again on the next start. */
const SLACK_MS = 5000;

/** The bot whose work a session is, never a helper's (its work carries the lead's id, but no bot of yours did it). */
const botOf = (t: Thread): { bot?: string } => (t.work && !t.work.helper ? { bot: t.work.botId } : {});
/** When a thing was last made or changed, by its own session or another. */
const when = (k: Kept) => (k.also ? Math.max(k.at, ...Object.values(k.also)) : k.at);

/** A server as the Library asks the launcher about it. */
export type LibraryRun = { name: string; status: LaunchServer["status"]; port: number; threadId?: string; failed?: string; own?: true };

export type LibraryHost = {
  store: Store;
  /** A session's folder: its worktree's, else its project's. */
  cwdOf: (threadId: string) => string;
  /** Liner Design's files and the designs Code sessions showed (design-start.ts allDesigns). */
  designs?: (only?: DesignScope) => { project: Project; files: DesignFileInfo[]; code?: CodeDesignInfo[] }[];
  /** The folders' servers (launch.ts Launcher). */
  launcher?: { ran(root: string): LibraryRun[]; press(threadId: string, name: string, o: { allow?: string }): Promise<LaunchServer>; stop(threadId: string, name?: string): Promise<unknown> };
  /** Where a folder's files are served on this computer (proxy.ts files), for taking a page's picture. */
  serve?: (root: string) => Promise<string>;
  /** A message to a session, through thread.send, so queueing, a worktree put back and the mirror rules hold. */
  send: (threadId: string, text: string, shown: UserShown, files?: { name: string; data: string }[]) => Promise<unknown>;
  /** A plain new session in a project, through thread.create. */
  create: (projectId: string, title: string) => Promise<Thread>;
  /** Opens a file in this computer's own app for it; a test's stands in. */
  open?: (abs: string) => Promise<void>;
  /** Nothing of this computer's works a turn now: the first count reads on. */
  quiet?: () => boolean;
  now?: () => number;
  /** How long things settle before the list is worked out again. */
  settleMs?: number;
  /** The pause between each few sessions of the first count; and before it starts. */
  pauseMs?: number;
  startMs?: number;
  /** How often the slow look runs. */
  slowMs?: number;
};

/** The computer's own opener, its arguments as a list and no shell: open on a Mac, explorer on Windows, xdg-open elsewhere. */
export function openOnComputer(abs: string): Promise<void> {
  // explorer.exe reads a comma as a break between arguments, whatever the quoting: one file could become several.
  if (process.platform === "win32" && abs.includes(",")) return Promise.reject(new Error("Liner Code can't open a file with a comma in its name on Windows. Open it from its folder."));
  const [cmd, args] = process.platform === "darwin" ? ["open", [abs]] : process.platform === "win32" ? ["explorer.exe", [abs]] : ["xdg-open", [abs]];
  return new Promise((ok, no) => {
    const child = spawn(cmd as string, args as string[], { detached: true, stdio: "ignore", windowsHide: true });
    child.once("error", (e) => no(new Error(`It didn't open: ${e.message}`)));
    child.once("spawn", () => (child.unref(), staysOpen(child.pid), ok()));
  });
}

export class Library {
  private host: LibraryHost;
  private file: string;
  private shots: string;
  private since: number;
  private done: Set<string>;
  private items = new Map<string, Kept>();
  /** The sessions as last seen, to tell a move, a rename or an archiving from the many other changes a session has. */
  private known = new Map<string, string>();
  private dirty = new Set<string>();
  private roots = new Set<string>();
  private designsAt = 0;
  private queue: string[] = [];
  private timer: NodeJS.Timeout | null = null;
  private counter: NodeJS.Timeout | null = null;
  private last = "";
  /** Where each listed file was last found (null: not there), looked again for as its session changes and on the slow look. */
  private present = new Map<string, string | null>();
  /** Each folder's real path, read once in a pass (list, the slow look). */
  private reals = new Map<string, string | null>();
  private slow: NodeJS.Timeout | null = null;
  private slowAt = 0;
  /** When the first count last read, to read on now and then however busy this computer is. */
  private readAt: number;
  /** What of the designs to look at again: all of them, or these projects' and sessions'. */
  private designScope: { all: boolean; projects: Set<string>; threads: Set<string> } = { all: true, projects: new Set(), threads: new Set() };
  /** The engine's own ports, which an app's picture is never taken of (main.ts). */
  enginePorts: () => number[] = () => [];
  private launches = new Map<string, { at: number; names: Set<string> }>();
  private off: () => void;
  private closed = false;

  constructor(host: LibraryHost) {
    this.host = host;
    const { store } = host;
    this.file = join(store.home, "library.json");
    this.shots = join(store.home, "library-shots");
    const saved = this.load();
    this.since = saved?.since ?? this.now();
    this.readAt = this.now();
    const ids = new Set(store.threads.map((t) => t.id));
    this.done = new Set((saved?.done ?? []).filter((id) => ids.has(id)));
    // An index from before things kept their bot learns it from their sessions, while those are there.
    const bots = new Map(store.threads.map((t) => [t.id, botOf(t).bot]));
    for (const k of saved?.items ?? []) this.items.set(k.id, k.thread && bots.get(k.thread) ? { ...k, bot: bots.get(k.thread) } : k);
    for (const t of store.threads) this.known.set(t.id, this.metaOf(t));
    this.queue = store.threads.filter((t) => !this.done.has(t.id)).map((t) => t.id);
    // A session counted already that changed after the index was last written (the engine quit or crashed before its change
    // settled) is read again soon, as a live change is: not part of the first count, and new by its own time.
    if (saved?.saved !== undefined) for (const t of store.threads) if (this.done.has(t.id) && t.updatedAt >= saved.saved - SLACK_MS) this.dirty.add(t.id);
    if (this.dirty.size) this.later();
    if (!saved) this.save();
    this.off = store.on((e) => {
      if (this.closed) return;
      if (e.type === "item") {
        if (e.item.kind === "page" || e.item.kind === "checkpoint") this.mark(e.threadId);
        else if (e.item.kind === "design") this.designScope.threads.add(e.threadId), this.later();
      } else if (e.type === "timeline") this.mark(e.threadId);
      else if (e.type === "thread") {
        const meta = this.metaOf(e.thread);
        const was = this.known.get(e.thread.id);
        if (was === meta) return;
        this.known.set(e.thread.id, meta);
        // A new session is followed live from its start: nothing of it is left for the first count.
        if (was === undefined) this.done.add(e.thread.id);
        this.mark(e.thread.id);
      } else if (e.type === "thread.removed") this.dropThread(e.id);
      else if (e.type === "project.removed") this.dropProject(e.id);
      else if (e.type === "project") (this.designScope.all = true), this.later();
      else if (e.type === "design.changed") this.designScope.threads.add(e.threadId), this.later();
      // An agent drawing sends this many times a minute: only the projects of that one folder are looked at again.
      else if (e.type === "canvas.changed") {
        const cwd = resolve(e.cwd);
        for (const p of store.projects) if (resolve(p.path) === cwd) this.designScope.projects.add(p.id);
        if (this.designScope.projects.size) this.later();
      }
      else if (e.type === "launch") this.roots.add(e.root), this.later();
    });
    this.counter = setTimeout(() => this.count(), host.startMs ?? 3000);
    this.counter.unref?.();
    this.slow = setInterval(() => this.look(), host.slowMs ?? SLOW_MS);
    this.slow.unref?.();
  }

  /** Stops following the store; a change still settling is worked out and kept first, so a quit doesn't lose it. */
  close() {
    if (this.closed) return;
    if (this.timer || this.dirty.size || this.roots.size) this.settle();
    this.closed = true;
    this.off();
    if (this.timer) clearTimeout(this.timer);
    if (this.counter) clearTimeout(this.counter);
    if (this.slow) clearInterval(this.slow);
  }

  private now() {
    return this.host.now?.() ?? Date.now();
  }
  private metaOf(t: Thread) {
    return JSON.stringify([t.projectId, t.worktree?.path ?? "", t.title, Boolean(t.archived)]);
  }
  private mark(threadId: string) {
    this.dirty.add(threadId);
    this.later();
  }
  private later() {
    if (this.timer || this.closed) return;
    this.timer = setTimeout(() => this.settle(), this.host.settleMs ?? 300);
    this.timer.unref?.();
  }

  /** A design was made, renamed, moved or removed by a call that sends no event of its own (api.ts design.new and the rest). */
  designsMoved() {
    this.designScope.all = true;
    this.later();
  }

  private get designsDue() {
    const d = this.designScope;
    return d.all || d.projects.size > 0 || d.threads.size > 0;
  }

  /** Works out again what changed, and says so when the list did. Called by the timer; a test calls it at once. */
  settle() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const read = this.dirty.size > 0;
    for (const id of [...this.dirty]) this.derive(id), this.done.add(id);
    if (read) this.queue = this.queue.filter((id) => !this.dirty.has(id));
    this.dirty.clear();
    if (this.designsDue) this.scanDesigns();
    for (const root of [...this.roots]) this.scanApps(root);
    this.roots.clear();
    // Kept whenever a session was read, changed or not, so the next start reads again only what came after.
    if (!this.changed() && read) this.save();
  }

  /**
    The first count, a few sessions at a time; a test calls it to the end at once with `all`. While a turn of this computer's
    runs, a tick reads, writes and says nothing, and only waits again; after BUSY_MAX of that it reads a few anyway, so the
    count ends for someone who always has a turn going.
  */
  count(all = false) {
    if (this.counter) clearTimeout(this.counter);
    this.counter = null;
    if (this.closed) return;
    const pause = this.host.pauseMs ?? 250;
    const busy = !all && Boolean(this.host.quiet) && !this.host.quiet!();
    if (busy && this.now() - this.readAt < BUSY_MAX) {
      this.counter = setTimeout(() => this.count(), pause * 4);
      this.counter.unref?.();
      return;
    }
    this.readAt = this.now();
    if (this.designsDue) this.scanDesigns();
    do {
      for (const id of this.queue.splice(0, 3)) {
        if (!this.done.has(id)) this.derive(id);
        this.done.add(id);
      }
    } while (all && this.queue.length);
    this.save();
    if (this.queue.length) {
      this.counter = setTimeout(() => this.count(), pause);
      this.counter.unref?.();
    }
    this.changed();
  }

  /** Whether the first count still reads older sessions. */
  get counting() {
    return this.queue.length > 0;
  }

  /** A session's pages and files, worked out again whole from its timeline. */
  private derive(threadId: string) {
    const { store } = this.host;
    const t = store.threads.find((x) => x.id === threadId);
    if (!t) return;
    const mine = new Map<string, Kept>();
    const touched: { cwd: string; path: string; at: number }[] = [];
    // Side chats, Liner Security's sessions, a bot's own chat (it only talks) and a project of another computer's make nothing here.
    if (!t.sideOf && !t.security && !t.imported && t.bot === undefined && store.projects.some((p) => p.id === t.projectId)) {
      const items = store.peek(threadId, ["page", "checkpoint"]).sort((a, b) => a.at - b.at || a.turn - b.turn);
      const from = { thread: t.id, title: t.title, projectId: t.projectId, ...botOf(t) };
      for (const it of items)
        if (it.kind === "page") {
          const id = hash("page", t.id, it.title);
          mine.set(id, { id, kind: "page", name: it.title || "Page", at: it.at, shown: true, item: it.id, ...from });
        }
      // A mirror of another computer's session: its files are on that computer.
      let cwd: string | undefined;
      try {
        cwd = t.remote ? undefined : this.host.cwdOf(t.id);
      } catch {
        cwd = undefined;
      }
      if (cwd)
        for (const it of items) {
          if (it.kind !== "checkpoint" || it.reverted) continue;
          const added = new Map<LibraryKind, { path: string; loose: boolean }[]>();
          for (const f of it.files) {
            const path = plainPath(f.path);
            if (!path) continue;
            const loose = !f.rel;
            if (f.status === "added") {
              const kind = kindOfPath(path);
              if (kind) added.set(kind, [...(added.get(kind) ?? []), { path, loose }]);
            } else if (f.status === "modified") {
              const id = hash("file", cwd, path);
              const k = mine.get(id);
              if (k) k.at = it.at;
              touched.push({ cwd, path, at: it.at });
            } else if (f.status === "deleted") mine.delete(hash("file", cwd, path));
            else if (f.status === "renamed") {
              const was = plainPath(f.from);
              const k = was ? mine.get(hash("file", cwd, was)) : undefined;
              if (!k || !was) continue;
              mine.delete(k.id);
              const kind = kindOfPath(path);
              if (kind) {
                const id = hash("file", cwd, path);
                mine.set(id, { ...k, id, kind, name: basename(path), path, ext: extOf(path), at: it.at });
              }
            }
          }
          for (const [kind, files] of added) {
            if (files.length > MATERIAL) continue;
            for (const { path, loose } of files) {
              const id = hash("file", cwd, path);
              mine.set(id, { id, kind, name: basename(path), at: it.at, path, ext: extOf(path), cwd, ...(loose ? { loose: true as const } : {}), ...from });
            }
          }
        }
    }
    // What this session had and no longer makes goes; what it makes keeps when you last opened it, and its picture.
    for (const k of [...this.items.values()]) if (k.thread === threadId && (k.kind === "page" || k.kind === "document" || k.kind === "picture") && !mine.has(k.id)) this.drop(k.id);
    for (const k of mine.values()) {
      const had = this.items.get(k.id);
      // The same file made in another session too (one folder, one path): the newer one stands.
      if (had && had.thread !== threadId && had.at > k.at) continue;
      // Other sessions' changes to it are theirs (also): this session's own time, raised or lowered here, never covers them.
      this.items.set(k.id, { ...k, ...(had?.seen ? { seen: had.seen } : {}), ...(had?.also ? { also: had.also } : {}) });
    }
    // A later turn of this session that changed a file another session made makes that one newer, kept apart as this
    // session's: worked out again whole each time, so a rewind or an undo here takes it back.
    for (const k of this.items.values())
      if (k.also?.[threadId] !== undefined) {
        delete k.also[threadId];
        if (!Object.keys(k.also).length) delete k.also;
      }
    for (const x of touched) {
      const k = this.items.get(hash("file", x.cwd, x.path));
      if (k && k.thread !== threadId && when(k) < x.at) k.also = { ...k.also, [threadId]: Math.max(k.also?.[threadId] ?? 0, x.at) };
    }
    // This session's files are looked for on disk again as the list is next worked out; the rest wait for the slow look.
    for (const k of this.items.values()) if (k.thread === threadId) this.present.delete(k.id);
    this.bound();
  }

  private dropThread(id: string) {
    this.known.delete(id);
    this.done.delete(id);
    this.queue = this.queue.filter((x) => x !== id);
    for (const k of [...this.items.values()]) {
      if (k.thread !== id && !(k.design && "threadId" in k.design && k.design.threadId === id)) continue;
      // Its shown pages and designs were in its timeline; the files it made are still in the folder.
      if (k.shown || k.design) this.drop(k.id);
      else delete k.thread;
    }
    this.later();
  }
  private dropProject(id: string) {
    for (const k of [...this.items.values()]) if (k.projectId === id) this.drop(k.id);
    for (const [tid] of this.known) if (!this.host.store.threads.some((t) => t.id === tid)) this.known.delete(tid), this.done.delete(tid);
    this.later();
  }
  private drop(id: string) {
    const k = this.items.get(id);
    if (!k) return;
    this.items.delete(id);
    this.present.delete(id);
    if (k.shot) rmSync(this.shotFile(id), { force: true });
    if (k.kind === "page" || k.kind === "design") for (const f of this.pictures()) if (f.startsWith(`${id}-`)) rmSync(join(this.shots, f), { force: true });
  }
  private bound() {
    if (this.items.size <= LIBRARY_MAX) return;
    const old = [...this.items.values()].sort((a, b) => when(a) - when(b)).slice(0, this.items.size - LIBRARY_MAX);
    for (const k of old) this.drop(k.id);
  }

  /** The designs, all of them or only the projects and sessions something said changed. */
  private scanDesigns() {
    const scope = this.designScope;
    this.designScope = { all: false, projects: new Set(), threads: new Set() };
    if (scope.all) this.designsAt = this.now();
    if (!this.host.designs) return;
    let all: ReturnType<NonNullable<LibraryHost["designs"]>>;
    try {
      all = this.host.designs(scope.all ? undefined : scope);
    } catch {
      return;
    }
    // What this look answers for: a project's own design files only when its project was looked at, a session's designs when
    // it or its project was.
    const filesOf = (projectId: string) => scope.all || scope.projects.has(projectId);
    const codeOf = (threadId: string, projectId: string) => scope.all || scope.threads.has(threadId) || scope.projects.has(projectId);
    const threads = new Map(this.host.store.threads.map((t) => [t.id, t]));
    const drawing = new Map<string, Thread>();
    for (const t of threads.values()) if (t.design?.file && !t.sideOf) drawing.set(`${t.projectId}\0${t.design.file}`, t);
    const found = new Map<string, Kept>();
    for (const { project, files, code } of all) {
      if (filesOf(project.id))
        for (const f of files) {
          // An empty canvas you opened is nothing made yet: it comes once something is drawn, or pictures are put in it.
          if (f.empty && !f.pictures) continue;
          const id = hash("design", project.id, f.id);
          // The session that draws it, when one does.
          const t = drawing.get(`${project.id}\0${f.id}`);
          found.set(id, { id, kind: "design", name: f.title || f.id, projectId: project.id, at: f.updated, design: { file: f.id }, ...(t ? { thread: t.id, title: t.title, ...botOf(t) } : {}) });
        }
      for (const c of code ?? []) {
        if (!codeOf(c.threadId, project.id)) continue;
        const id = hash("design", c.threadId, c.design);
        const t = threads.get(c.threadId);
        found.set(id, { id, kind: "design", name: c.title, projectId: project.id, at: c.updated, design: { threadId: c.threadId, id: c.design }, ...(t ? { thread: t.id, title: t.title, ...botOf(t) } : {}) });
      }
    }
    for (const k of [...this.items.values()]) {
      if (k.kind !== "design" || !k.design || found.has(k.id)) continue;
      const looked = "file" in k.design ? filesOf(k.projectId) : codeOf(k.design.threadId, k.projectId);
      if (looked) this.drop(k.id);
    }
    for (const k of found.values()) {
      const had = this.items.get(k.id);
      this.items.set(k.id, { ...k, ...(had?.seen ? { seen: had.seen } : {}) });
    }
    this.bound();
  }

  /** A folder's servers: one that starts for the first time becomes an app. */
  private scanApps(root: string) {
    const runs = this.host.launcher?.ran(root) ?? [];
    for (const r of runs) {
      if (r.status === "stopped") continue;
      const id = hash("app", root, r.name);
      const had = this.items.get(id);
      const t = r.threadId ? this.host.store.threads.find((x) => x.id === r.threadId) : undefined;
      const projectId = this.host.store.projects.find((p) => p.path === root)?.id ?? t?.projectId ?? had?.projectId;
      if (!projectId) continue;
      this.items.set(id, { ...had, id, kind: "app", name: r.name, projectId, at: had?.at ?? this.now(), app: { root, name: r.name, ...(r.threadId ? { threadId: r.threadId } : had?.app?.threadId ? { threadId: had.app.threadId } : {}) }, ...(t ? { thread: t.id, title: t.title, bot: undefined, ...botOf(t) } : had?.thread ? { thread: had.thread, title: had.title } : {}) });
    }
    this.launches.delete(root);
  }

  /** Says {type: "library"} when the list is not what it was, and keeps it. */
  private changed() {
    const sum = JSON.stringify([this.counting, this.list().items]);
    if (sum === this.last) return false;
    const first = this.last === "";
    this.last = sum;
    this.save();
    if (!first || this.items.size) this.host.store.emit({ type: "library" });
    return true;
  }

  /** A folder's real path, read once in a pass; null when it isn't there. */
  private realOf(root: string) {
    let real = this.reals.get(root);
    if (real === undefined) {
      try {
        real = realpathSync(root);
      } catch {
        real = null;
      }
      this.reals.set(root, real);
    }
    return real;
  }

  /** Where a file of the Library is now, the real path inside its folder, or null: the session's folder first, then its project's. */
  private where(k: Kept, projects?: Map<string, Project>): { abs: string; root: string } | null {
    if (!k.path) return null;
    const project = projects ? projects.get(k.projectId) : this.host.store.projects.find((p) => p.id === k.projectId);
    for (const root of new Set([k.cwd, project?.path])) {
      const real = root ? this.realOf(root) : null;
      const abs = real ? this.locate(real, k) : null;
      if (abs) return { abs, root: real! };
    }
    return null;
  }
  private locate(real: string, k: Kept): string | null {
    const parts = k.path!.split("/");
    const down = real.split(sep).filter(Boolean);
    for (let i = 0; i < (k.loose ? parts.length : 1); i++) {
      // A path from before paths were the folder's own may still start with the repository's way down to the folder: only that
      // is cut, never any other start, so a file of the same name nearer the top is never taken for it.
      if (i && (i > down.length || parts.slice(0, i).join("/") !== down.slice(-i).join("/"))) continue;
      const rel = parts.slice(i).join("/");
      try {
        const file = insideReal(real, rel, { gone: "gone", out: "out", cap: Infinity, big: "" });
        // A .key that isn't a Keynote file (a zip) is most likely a key for TLS or SSH: never a thing.
        if (extOf(rel) === "key" && !zipped(file.real)) return null;
        if (i) k.path = rel;
        return join(real, rel);
      } catch {
        // not there, or not inside: the next way down, then the next folder
      }
    }
    return null;
  }

  /**
    The slow look: the next few listed files looked for again on disk, so one removed or put back with no session of it changing
    shows within about a minute, without a pass over every file on each change. A test calls it with how many to look at.
  */
  look(n = SLOW_EACH) {
    if (this.closed) return;
    this.reals.clear();
    const projects = new Map(this.host.store.projects.map((p) => [p.id, p]));
    const files = [...this.items.values()].filter((k) => k.path);
    if (!files.length) return;
    let moved = false;
    for (let j = 0; j < Math.min(n, files.length); j++) {
      const k = files[(this.slowAt + j) % files.length];
      const abs = this.where(k, projects)?.abs ?? null;
      if (this.present.get(k.id) !== abs) moved = true;
      this.present.set(k.id, abs);
    }
    this.slowAt = (this.slowAt + n) % files.length;
    if (moved) this.changed();
  }

  /** Whether a launch.json entry is still there, read again at most every LOOK_MS. */
  private named(root: string, name: string) {
    const now = this.now();
    let seen = this.launches.get(root);
    if (!seen || now - seen.at >= LOOK_MS) {
      seen = { at: now, names: new Set(readLaunch(root).entries.map((e) => e.name)) };
      this.launches.set(root, seen);
    }
    return seen.names.has(name);
  }

  /** library.list: newest first, with what is known so far. Files are looked for on disk only when new to it or their session changed (and on the slow look). */
  list(): { items: LibraryItem[]; counting?: true } {
    if (!this.designsDue && this.host.designs && this.now() - this.designsAt > DESIGNS_MS) (this.designScope.all = true), this.later();
    const { store } = this.host;
    const threads = new Map(store.threads.map((t) => [t.id, t]));
    const projects = new Map(store.projects.map((p) => [p.id, p]));
    this.reals.clear();
    const engine = this.enginePorts();
    const out: LibraryItem[] = [];
    // Two sessions' files that are one file now (both their worktrees gone, so both found in the project's folder): the newest.
    const byFile = new Map<string, LibraryItem>();
    for (const k of this.items.values()) {
      if (!projects.has(k.projectId)) continue;
      const t = k.thread ? threads.get(k.thread) : undefined;
      const item: LibraryItem = { id: k.id, kind: k.kind, name: k.name, projectId: k.projectId, at: when(k) };
      if (item.at > this.since && item.at > (k.seen ?? 0)) item.fresh = true;
      if (t) item.from = { threadId: t.id, title: t.title, ...(t.archived ? { archived: true as const } : {}) };
      if (k.bot) item.botId = k.bot;
      if (k.shown) item.shown = true;
      if (k.design) item.design = k.design;
      if (k.path) {
        let abs = this.present.get(k.id);
        if (abs === undefined) this.present.set(k.id, (abs = this.where(k, projects)?.abs ?? null));
        if (!abs) continue;
        item.path = k.path;
        item.ext = k.ext;
        const same = byFile.get(abs);
        if (same && same.at >= item.at) continue;
        byFile.set(abs, item);
        if (same) out.splice(out.indexOf(same), 1);
      }
      if (k.app) {
        const run = this.host.launcher?.ran(k.app.root).find((r) => r.name === k.app!.name);
        const state = run?.status ?? "stopped";
        // One its launch.json no longer names is listed only while it runs.
        if (state === "stopped" && !this.named(k.app.root, k.app.name)) continue;
        const own = state === "running" && run?.own && !engine.includes(run.port);
        item.app = { state, port: run?.port ?? 0, ...(state === "running" && run ? { url: `http://localhost:${run.port}` } : {}), ...(run?.failed ? { ended: run.failed } : {}), ...(own ? { own: true as const } : {}) };
        if (k.shot) item.shot = k.shot;
      }
      out.push(item);
    }
    out.sort((a, b) => b.at - a.at);
    return { items: out, ...(this.counting ? { counting: true as const } : {}) };
  }

  private kept(id: unknown): Kept {
    const k = typeof id === "string" ? this.items.get(id) : undefined;
    if (!k || !this.host.store.projects.some((p) => p.id === k.projectId)) throw new Error("That isn't in the Library any more.");
    return k;
  }

  /** library.read: what it holds, for its preview. */
  read(id: string): LibraryContent {
    const k = this.kept(id);
    if (k.kind === "app") {
      if (!k.shot || !existsSync(this.shotFile(k.id))) return { kind: "none" };
      return { kind: "data", mime: "image/png", data: readFileSync(this.shotFile(k.id)).toString("base64") };
    }
    if (k.shown) {
      const pages = k.thread ? this.host.store.peek(k.thread, ["page"]) : [];
      const page = pages.find((x) => x.id === k.item) ?? pages.filter((x) => x.kind === "page" && x.title === k.name).sort((a, b) => b.at - a.at)[0];
      if (page?.kind !== "page") throw new Error("That page isn't in its session any more.");
      return { kind: "html", html: page.html };
    }
    if (!k.path) return { kind: "none" };
    const ext = k.ext ?? "";
    const caps = k.kind === "page" ? PAGE_MAX : k.kind === "picture" ? PICTURE_MB * 1024 * 1024 : WORDS.has(ext) ? Infinity : 0;
    if (!caps) return { kind: "none" };
    const real = this.real(k, caps);
    if (k.kind === "picture") return { kind: "data", mime: MIME[ext] ?? "application/octet-stream", data: readFileSync(real.real).toString("base64") };
    if (k.kind === "page") return { kind: "html", html: readFileSync(real.real, "utf8") };
    const fd = openSync(real.real, "r");
    try {
      const buf = Buffer.alloc(Math.min(real.size, TEXT_MAX));
      const n = readSync(fd, buf, 0, buf.length, 0);
      // Cut on a whole character: a cut through one would read as a broken letter.
      let text = buf.subarray(0, n).toString("utf8");
      if (real.size > TEXT_MAX) text = text.replace(/�$/, "");
      return { kind: "text", text, ...(real.size > TEXT_MAX ? { cut: true as const } : {}) };
    } finally {
      closeSync(fd);
    }
  }

  /** The real file of a thing, checked inside its folder as the engine reads every file the app shows (files.ts insideReal). */
  private real(k: Kept, cap: number) {
    this.reals.clear();
    const at = this.where(k);
    this.present.set(k.id, at?.abs ?? null);
    if (!at) throw new Error("That file isn't there any more.");
    return insideReal(at.root, k.path!, { gone: "That file isn't there any more.", out: "That file is outside its project's folder.", cap: cap / (1024 * 1024), big: k.kind === "page" ? "That page is over 2 MB, too big to show." : `That file is over ${PICTURE_MB} MB, too big to show.` });
  }

  /** library.seen: opened, so no longer new until it changes again. */
  seen(id: string) {
    const k = this.kept(id);
    k.seen = Math.max(this.now(), when(k));
    this.changed();
    return null;
  }

  /** library.open: a file of it in this computer's own app for it. Only the kinds and extensions the Library lists, never anything that runs. */
  async open(id: string) {
    const k = this.kept(id);
    if (k.kind === "design") throw new Error("A design opens in Liner Design, not in another app.");
    if (k.kind === "app") throw new Error("An app opens in the Browser, while it runs.");
    if (!k.path) throw new Error("This page was shown in a chat and has no file to open.");
    const real = this.real(k, Infinity);
    const ext = extOf(real.real);
    const ok = k.kind === "page" ? PAGES.has(ext) : k.kind === "picture" ? PICTURES.has(ext) : DOCUMENTS.has(ext);
    if (!ok || ext !== k.ext) throw new Error("Liner Code opens only documents, pictures and pages from here.");
    if (process.platform !== "win32" && real.mode & 0o111) throw new Error("That file is marked as a program, so Liner Code doesn't open it.");
    if (ext === "key" && !zipped(real.real)) throw new Error("That .key file isn't a Keynote file, so Liner Code doesn't open it.");
    // Looked at once more just before it opens: a link put in its place, or another file moved there, since the checks isn't opened.
    const now = lstatSync(real.real, { throwIfNoEntry: false });
    let still = "";
    try {
      still = realpathSync(real.real);
    } catch {
      // gone: refused below
    }
    if (!now || now.isSymbolicLink() || !now.isFile() || now.ino !== real.ino || now.dev !== real.dev || still !== real.real) throw new Error("That file changed as it was being opened, so it wasn't opened.");
    await (this.host.open ?? openOnComputer)(real.real);
    if (when(k) > (k.seen ?? 0)) (k.seen = Math.max(this.now(), when(k))), this.changed();
    return null;
  }

  /** The session an app runs from: the one that ran it, else any open session of its project in the same folder. */
  private runner(k: Kept): string {
    const { store } = this.host;
    const fits = (t: Thread | undefined) => {
      if (!t || t.archived || t.sideOf || t.security || t.remote) return false;
      try {
        return this.host.cwdOf(t.id) === k.app!.root;
      } catch {
        return false;
      }
    };
    const own = k.app?.threadId ? store.threads.find((t) => t.id === k.app!.threadId) : undefined;
    if (fits(own)) return own!.id;
    const other = store.threads.filter((t) => t.projectId === k.projectId).sort((a, b) => b.updatedAt - a.updatedAt).find(fits);
    if (other) return other.id;
    throw new Error(`There's no open session in this app's folder to run it from. Start one in ${store.projects.find((p) => p.id === k.projectId)?.name ?? "its project"}, then try again.`);
  }

  /** library.start: runs an app as the Browser's Run does, an entry nobody said yes to coming back with `ask`. */
  async start(id: string, allow?: string) {
    const k = this.kept(id);
    if (!k.app || !this.host.launcher) throw new Error("Only an app runs.");
    const s = await this.host.launcher.press(this.runner(k), k.app.name, { allow: typeof allow === "string" ? allow : undefined });
    this.roots.add(k.app.root);
    this.later();
    return s;
  }
  async stop(id: string) {
    const k = this.kept(id);
    if (!k.app || !this.host.launcher) throw new Error("Only an app runs.");
    await this.host.launcher.stop(this.runner(k), k.app.name);
    return null;
  }

  private shotFile(id: string) {
    return join(this.shots, `${id}.png`);
  }
  /** library.shot: keeps an app's picture, a PNG. */
  shot(id: string, png: string) {
    const k = this.kept(id);
    if (k.kind !== "app") throw new Error("Only an app keeps a picture.");
    if (typeof png !== "string" || png.length > Math.ceil((SHOT_MAX * 4) / 3) + 4) throw new Error("That picture is over 4 MB.");
    const data = Buffer.from(png, "base64");
    if (data.length > SHOT_MAX) throw new Error("That picture is over 4 MB.");
    if (data.length < 8 || !data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) throw new Error("That picture isn't a PNG.");
    mkdirSync(this.shots, { recursive: true });
    writeFileSync(this.shotFile(k.id), data);
    k.shot = this.now();
    this.changed();
    return null;
  }

  /** The pictures kept, by file name. */
  private pictures(): string[] {
    try {
      return readdirSync(this.shots);
    } catch {
      return [];
    }
  }
  /** A page's picture, or a design's frame's, by a hash of the frame's id: an id is a file's word, never a path here. */
  private pictureFile(k: Kept, part: unknown) {
    if ((k.kind !== "page" || k.shown) && k.kind !== "design") throw new Error("Only a page in a file or a design keeps a still picture.");
    return join(this.shots, `${k.id}-${hash(typeof part === "string" ? part : "").slice(0, 8)}.jpg`);
  }
  /**
    library.picture: the still picture kept of a page or a design's frame. Its file's time is when it was taken, so it is stale
    once the thing changed after it, on disk too, or the session that made it did anything since: a page's scripts and styles
    are files of their own, and a change to one of those is no change of the page's.
  */
  async picture(id: string, part?: string): Promise<LibraryPicture> {
    const k = this.kept(id);
    const file = this.pictureFile(k, part);
    const at = this.now();
    let changed = Math.max(when(k), (k.thread && this.host.store.threads.find((t) => t.id === k.thread)?.updatedAt) || 0);
    let url: string | undefined;
    if (k.kind === "page") {
      const real = this.real(k, Infinity);
      changed = Math.max(changed, statSync(real.real).mtimeMs);
      const here = this.where(k);
      // The folder by its own spelling, not its real path: the engine closes a folder's server by that name when its project goes.
      const root = here && [k.cwd, this.host.store.projects.find((p) => p.id === k.projectId)?.path].find((r) => r && this.realOf(r) === here.root);
      if (here && root && this.host.serve) url = `${await this.host.serve(root)}/${relative(here.root, here.abs).split(sep).map(encodeURIComponent).join("/")}`;
    }
    let taken = -1;
    let data: string | undefined;
    try {
      taken = statSync(file).mtimeMs;
      data = readFileSync(file).toString("base64");
    } catch {
      // none yet
    }
    return { at, ...(data ? { data } : {}), ...(!data || taken < changed ? { stale: true as const } : {}), ...(url ? { url } : {}) };
  }
  /** library.pictured: keeps one, dated when it was asked for. The list is as it was, so nothing is said. */
  pictured(id: string, jpg: string, at: number, part?: string) {
    const file = this.pictureFile(this.kept(id), part);
    if (typeof jpg !== "string" || jpg.length > Math.ceil((SHOT_MAX * 4) / 3) + 4) throw new Error("That picture is over 4 MB.");
    const data = Buffer.from(jpg, "base64");
    if (data.length > SHOT_MAX) throw new Error("That picture is over 4 MB.");
    if (data.length < 3 || !data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) throw new Error("That picture isn't a JPEG.");
    mkdirSync(this.shots, { recursive: true });
    writeFileSync(file, data);
    const s = Math.min(typeof at === "number" && at > 0 ? at : this.now(), this.now()) / 1000;
    utimesSync(file, s, s);
    return null;
  }

  /**
    library.change: what you want changed goes to the session that made it, the agent told first which thing it is. You read
    only your own words. A session that's gone or archived: a new one in the project, named after the thing.
  */
  async change(id: string, text: string) {
    const k = this.kept(id);
    const said = typeof text === "string" ? text.trim() : "";
    if (!said) throw new Error("Say what to change.");
    if (said.length > CHANGE_MAX) throw new Error(`That's over ${CHANGE_MAX} characters. Say it shorter.`);
    const { store } = this.host;
    const maker = k.thread ? store.threads.find((t) => t.id === k.thread && !t.archived) : undefined;
    const files: { name: string; data: string }[] = [];
    let what: string;
    if (k.shown) {
      what = maker ? `the page you showed in this chat titled “${k.name}”` : `a page an earlier session showed in its chat, titled “${k.name}” (attached as it was)`;
      if (!maker) {
        const page = this.read(k.id);
        if (page.kind === "html") files.push({ name: `${k.name.replace(/[^\w .-]+/g, "").trim().slice(0, 60) || "page"}.html`, data: Buffer.from(page.html).toString("base64") });
      }
    } else if (k.kind === "app") what = `the app “${k.name}” (the "${k.name}" entry of .claude/launch.json in ${k.app?.root ?? "this folder"})`;
    else if (k.kind === "design") what = `the design “${k.name}”${k.design && "file" in k.design ? ` (the design file .liner/designs/${k.design.file})` : ""}`;
    else what = `the ${k.kind === "page" ? "page" : k.kind} “${k.name}” at ${k.path}`;
    const again = k.shown ? ` When it's done, show it again under the same title, “${k.name}”.` : "";
    const message = `This is about ${what}. Change that one, not another copy of it:\n\n${said}${again ? `\n\n${again.trim()}` : ""}`;
    const threadId = maker ? maker.id : (await this.host.create(k.projectId, k.name)).id;
    await this.host.send(threadId, message, { text: said }, files.length ? files : undefined);
    return { threadId };
  }

  private load(): Saved | null {
    try {
      const v = JSON.parse(readFileSync(this.file, "utf8")) as Partial<Saved> | null;
      if (!v || v.v !== VERSION || typeof v.since !== "number" || !Array.isArray(v.items)) return null;
      const items = v.items.filter((k): k is Kept => Boolean(k) && typeof k.id === "string" && /^[a-f0-9]{20}$/.test(k.id) && typeof k.kind === "string" && typeof k.projectId === "string" && typeof k.at === "number" && typeof k.name === "string" && (k.path === undefined || plainPath(k.path) === k.path));
      // Other sessions' times, only as numbers: anything else in a file edited by hand goes.
      for (const k of items) if (k.also !== undefined && (!k.also || typeof k.also !== "object" || Object.values(k.also).some((x) => typeof x !== "number"))) delete k.also;
      return { v: VERSION, since: v.since, ...(typeof v.saved === "number" ? { saved: v.saved } : {}), done: Array.isArray(v.done) ? v.done.filter((x): x is string => typeof x === "string") : [], items };
    } catch {
      // None yet, cut short or garbled: counted again from the start.
      return null;
    }
  }
  private save() {
    try {
      writeAtomic(this.file, JSON.stringify({ v: VERSION, since: this.since, saved: this.now(), done: [...this.done], items: [...this.items.values()] } satisfies Saved));
    } catch {
      // A full disk: the list is kept in memory, and counted again next time.
    }
  }
}
