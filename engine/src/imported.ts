/*
  Imported: the sessions brought in from the other tools on this Mac, waiting in one list until they are carried on. A row is light: its
  transcript is read and its session made here only once it is opened (`imported` on it), and with the first message sent in it it is a
  session like any other, in its folder (store.ts carried). The sources brought in stay in step: what is new in their stores turns up as
  the app asks for the list, once a minute at most, never on a timer.

  Kept in <home>/imports.json, on its own beside state.json, for the person alone to read (it has the names of their sessions): the
  sources that stand, the rows, and the tools' sessions that were in Liner Code once ("taken"), so one you deleted here doesn't come back
  as another tool's. It is saved only after state.json is (save), so it never says a session is here, or was, that state.json doesn't have:
  whenever the engine dies, a session is in one of the two. A start puts right what lies between them (settle).
*/
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { ImportedSession, ImportSource, Item, Project, Thread } from "../../contracts/src/index.ts";
import { familyOf, IMPORT_NAMES, IMPORT_SOURCES, type ProviderId } from "../../contracts/src/index.ts";
import { writeAtomic } from "./atomic.ts";
import { allPast, streamTranscript, wasRead, type Found } from "./imports.ts";
import { plainId, type Transcript } from "./imports/shared.ts";
import { uid, type Store } from "./store.ts";

/** A row as it is kept: what the app sees, and the worktree it worked in. */
type Row = Found & { threadId?: string };
type Saved = { v: 1; sources: ImportSource[]; rows: Row[]; taken: string[]; /** What T3 Code ran, as its store last said it. */ ran?: string[]; rev: number };

/** How long a reading of the stores stands before the app's next ask reads them again. */
export const STEP_MS = 60_000;
/** How many of the sessions that were here once are remembered, the newest. */
const TAKEN_MAX = 20_000;
/** Which source has a session that two of them name: T3 Code first, as what it ran is its own. */
const FIRST: readonly ImportSource[] = ["t3", ...IMPORT_SOURCES.filter((s) => s !== "t3")];

export type ImportedHost = {
  store: Store;
  env: NodeJS.ProcessEnv;
  /** Liner Code's own folders, and whether it made a folder that is somewhere else: nothing in them is another tool's. */
  own: () => { roots: string[]; made: (path: string) => boolean };
  /** The project for a folder, made without being shown (Project.imported) when there is none, or the one that is the worktree itself; with no folder, No project. */
  project: (path: string | undefined, tree?: Row["tree"]) => Promise<Project>;
  /** Your projects by where they are on the disk, each as its own path is spelled. */
  folders: () => Map<string, string>;
  /** The branch a worktree is on. */
  branch: (path: string) => Promise<string | undefined>;
  /** A new session as thread.create would make it, saved nowhere. */
  draft: (o: { projectId: string; agent: string; title: string }, id: string, now: number) => Thread;
  /** The model as the tool that carries the session on lists it, else its own default. */
  model: (tool: ImportedSession["tool"], model: string) => string;
  /** The same tool session being brought in another way right now (Carry on), if it is. */
  coming?: (ref: string) => Promise<Thread> | undefined;
  /** Closes the tool process opened ahead for a session, if there is one. */
  cold: (threadId: string) => Promise<unknown>;
  /** Lets a session go if `still` says so once nothing is waited for any more: a message sent meanwhile keeps it. */
  drop: (threadId: string, still: () => boolean) => Promise<unknown>;
  dropProject: (id: string) => Promise<unknown>;
  now?: () => number;
};

/** "<tool>:<id>" of what a session goes on with, whichever account or API endpoint of the tool it runs on. */
export const plainRef = (ref: string) => {
  const at = ref.indexOf(":");
  return at < 0 ? ref : `${familyOf(ref.slice(0, at) as ProviderId)}:${ref.slice(at + 1)}`;
};
export const refsOf = (t: Pick<Thread, "providerSession" | "sessions" | "imported">) => [t.providerSession, t.imported?.ref, ...Object.values(t.sessions ?? {})].filter((r): r is string => Boolean(r)).map(plainRef);
const refOf = (r: { tool: string; id: string }) => `${r.tool}:${r.id}`;
const isSource = (s: unknown): s is ImportSource => (IMPORT_SOURCES as readonly unknown[]).includes(s);

const TOOLS: readonly unknown[] = ["claude", "opencode", "codex", "hermes"];
/** A row as it was saved, if it is one: the file is only a file, and a part of another shape would fail far from here, or be taken for a path or an id. */
function rowOf(v: unknown): Row | undefined {
  const r = v as Row | null;
  const word = (x: unknown): x is string => typeof x === "string" && x !== "";
  const path = (x: unknown): x is string => word(x) && isAbsolute(x);
  if (!r || typeof r !== "object" || !isSource(r.source) || !TOOLS.includes(r.tool) || !plainId(r.id) || r.key !== `${r.source}:${r.id}` || !word(r.title) || !Number.isFinite(r.at)) return undefined;
  const tree = r.tree && typeof r.tree === "object" && path(r.tree.path) && path(r.tree.root) ? { path: r.tree.path, root: r.tree.root } : undefined;
  if ((r.path !== undefined && !path(r.path)) || (r.tree !== undefined && !tree)) return undefined;
  return { key: r.key, source: r.source, tool: r.tool, id: r.id, title: r.title, at: r.at, ...(r.path ? { path: r.path } : {}), ...(tree ? { tree } : {}), ...(plainId(r.threadId) ? { threadId: r.threadId } : {}) };
}

export class Imported {
  private readonly host: ImportedHost;
  private readonly file: string;
  private sources_: ImportSource[] = [];
  /** The rows by the tool session each is of ("<tool>:<id>"): one tool session is one row, whichever sources name it. */
  private rows = new Map<string, Row>();
  private taken = new Set<string>();
  private ran = new Set<string>();
  private rev = 0;
  /** What each session here goes on with, to know what it leaves behind when it is deleted or starts afresh. */
  private refs = new Map<string, string[]>();
  /** The sessions here that were opened and not carried on, to know the moment one is. */
  private waiting = new Set<string>();
  /** Sessions this list itself lets go of: what they were read from may be brought in again. */
  private letting = new Set<string>();
  private opening = new Map<string, Promise<Thread>>();
  /** What the stores had when last read, by source, and the reading going on. */
  private found = new Map<ImportSource, { at: number; rows: Found[] | null }>();
  private looking = new Map<ImportSource, Promise<void>>();
  /** Bring, clear and the step with the stores go one after another: each reads the list and writes it. */
  private last: Promise<unknown> = Promise.resolve();
  private stepped = 0;
  /** A save that waits for state.json to be written again. */
  private retry?: NodeJS.Timeout;

  constructor(host: ImportedHost) {
    this.host = host;
    this.file = join(host.store.home, "imports.json");
    let lost = true;
    try {
      // One from before it was the person's alone.
      if (existsSync(this.file)) chmodSync(this.file, 0o600);
    } catch {
      // a disk without modes
    }
    try {
      const s = JSON.parse(readFileSync(this.file, "utf8")) as Partial<Saved>;
      const words = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : []);
      this.sources_ = IMPORT_SOURCES.filter((x) => Array.isArray(s.sources) && s.sources.includes(x));
      for (const r of (Array.isArray(s.rows) ? s.rows : []).map(rowOf)) if (r && this.sources_.includes(r.source)) this.rows.set(refOf(r), r);
      this.taken = new Set(words(s.taken));
      this.ran = new Set(words(s.ran));
      this.rev = typeof s.rev === "number" ? s.rev : 0;
      lost = false;
    } catch {
      // None yet, or one that doesn't read: what was opened from it is still in state.json, and says which sources stood.
    }
    for (const t of host.store.threads) {
      this.refs.set(t.id, refsOf(t));
      if (t.imported) this.waiting.add(t.id);
    }
    host.store.on((e) => {
      if (e.type === "thread") this.heard(e.thread);
      else if (e.type === "thread.removed") this.gone(e.id);
    });
    this.settle(lost);
  }

  /**
    The rows and the sessions opened from them, put right with each other as the engine starts. This file and state.json are saved at
    different moments, so a crash can leave a session marked as opened that was carried on, or one that no row has. `lost`: this file
    didn't read, or isn't there, so the sessions are what says what stood.
  */
  private settle(lost: boolean) {
    const { store } = this.host;
    const strays: string[] = [];
    let changed = false;
    // A row's session went without this file hearing of it, or was carried on: then the row goes.
    for (const [ref, r] of this.rows) {
      if (!r.threadId) continue;
      const t = store.threads.find((x) => x.id === r.threadId);
      if (t?.imported) continue;
      if (t) (this.rows.delete(ref), this.take(ref));
      else {
        this.rows.set(ref, { ...r, threadId: undefined });
        // What was read for it was written before it was saved: with no session it is nobody's. Words of the person's stay on disk.
        if (!store.peek(r.threadId, ["user"]).some((x) => !wasRead(x.id))) store.removeThread(r.threadId);
      }
      changed = true;
    }
    for (const t of store.threads.filter((x) => x.imported)) {
      const [ref] = [t.imported!.ref, ...refsOf(t)].filter((r): r is string => Boolean(r));
      const row = ref ? this.rows.get(ref) : undefined;
      if (row?.threadId === t.id && !this.wroteIn(t.id)) continue;
      changed = true;
      // Written in here before, and the crash took that from state.json alone: it is a session of the person's.
      if (!ref || this.taken.has(ref) || this.wroteIn(t.id)) this.theirs(t);
      // A second one on the same tool session, or one whose source was being let go of when the engine stopped.
      else if (row?.threadId || (!row && !lost && !this.sources_.includes(t.imported!.source))) strays.push(t.id);
      else if (row) this.rows.set(ref, { ...row, threadId: t.id });
      else {
        const [tool, id] = [ref.slice(0, ref.indexOf(":")) as Row["tool"], ref.slice(ref.indexOf(":") + 1)];
        const { source } = t.imported!;
        const p = store.projects.find((x) => x.id === t.projectId);
        this.rows.set(ref, { key: `${source}:${id}`, source, tool, id, title: t.title, at: t.updatedAt, ...(p && !p.path.startsWith(store.home) ? { path: p.path } : {}), threadId: t.id });
        if (!this.sources_.includes(source)) this.sources_ = IMPORT_SOURCES.filter((s) => s === source || this.sources_.includes(s));
      }
    }
    if (changed) this.save();
    if (strays.length) void this.inTurn(() => this.letGo(strays));
  }

  /** Whether anything in a session, or in a side chat of its, was written here and not read from its tool: whatever its marks say, it is the person's. */
  private wroteIn(threadId: string) {
    const { store } = this.host;
    const t = store.threads.find((x) => x.id === threadId);
    if (store.peek(threadId, ["user"]).some((x) => !wasRead(x.id)) || (t && store.peek(threadId, ["turn"]).some((x) => x.turn > t.turns))) return true;
    // A side chat begins with a copy of the session's timeline, up to the turn it was made at.
    return store.threads.some((s) => s.sideOf === threadId && store.peek(s.id, ["user"]).some((x) => x.turn > (s.sideFrom ?? 0)));
  }
  /** One that was written in is a session of the person's, with the turns its timeline has. */
  private theirs(t: Thread) {
    const { store } = this.host;
    const turns = Math.max(t.turns, ...store.peek(t.id, ["user", "turn"]).map((x) => x.turn));
    store.patchThread(t.id, { imported: undefined, turns });
  }

  /** The sources that stand: Carry on leaves them out, as what they have waits here. */
  get sources(): ReadonlySet<ImportSource> {
    return new Set(this.sources_);
  }
  /** The session a tool's session is here, or is becoming: whoever would make another one asks first. */
  at(ref: string): Promise<Thread> | undefined {
    const t = this.sessionOf(ref);
    return t ? Promise.resolve(t) : this.opening.get(ref);
  }
  /** One carried on before one only opened. */
  private sessionOf(ref: string) {
    const all = this.host.store.threads.filter((t) => !t.sideOf && refsOf(t).includes(ref));
    return all.find((t) => !t.imported) ?? all[0];
  }

  /** A session of any kind changed: one read from here that was carried on leaves the list, and what one no longer goes on with is remembered. */
  private heard(t: Thread) {
    const now = refsOf(t);
    const was = this.refs.get(t.id);
    this.refs.set(t.id, now);
    let changed = false;
    if (was?.some((r) => !now.includes(r)) && (!this.letting.has(t.id) || !t.imported)) for (const r of was) if (!now.includes(r)) changed = this.take(r) || changed;
    // A side chat is the session's: a message in it carries that one on (store.ts), and alone it is nothing yet.
    if (t.imported) this.waiting.add(t.id);
    if (t.imported || t.sideOf) return void (changed && this.saveLater());
    // From this moment it is the person's: what it was read from is remembered, whether or not a row still stood for it.
    if (this.waiting.delete(t.id)) for (const r of [...now, ...(was ?? [])]) changed = this.take(r) || changed;
    let left = false;
    for (const ref of new Set([...now, ...(was ?? [])])) {
      if (!this.rows.delete(ref)) continue;
      this.take(ref);
      left = true;
    }
    if (left) this.changed();
    else if (changed) this.saveLater();
    // The folder it worked in is one of yours from the first message on. Said after this event, which the app reads first.
    const p = this.host.store.projects.find((x) => x.id === t.projectId && x.imported);
    if (p)
      queueMicrotask(() => {
        const now = this.host.store.projects.find((x) => x.id === p.id);
        if (!now?.imported) return;
        const { imported: _i, ...rest } = now;
        this.host.store.putProject(rest);
      });
  }
  private gone(threadId: string) {
    const refs = this.refs.get(threadId) ?? [];
    this.refs.delete(threadId);
    this.waiting.delete(threadId);
    if (this.letting.has(threadId)) return;
    // Deleted here by you: it isn't offered again, whichever way it came.
    let left = false;
    for (const r of refs) {
      this.take(r);
      if (this.rows.get(r)?.threadId === threadId) left = this.rows.delete(r) || left;
    }
    if (left) {
      this.changed(true);
      void this.inTurn(() => this.tidy());
    } else if (refs.length) this.saveLater();
  }
  private take(ref: string) {
    if (this.taken.has(ref)) return false;
    this.taken.add(ref);
    for (const old of this.taken) {
      if (this.taken.size <= TAKEN_MAX) break;
      this.taken.delete(old);
    }
    return true;
  }

  /** After state.json, always: a session said here to be carried on, opened or deleted is so there first. Where that can't be saved, this waits for it too. */
  private save() {
    if (this.retry) clearTimeout(this.retry);
    this.retry = undefined;
    try {
      this.host.store.flushDue();
    } catch {
      this.retry = setTimeout(() => this.save(), 2000).unref();
      return;
    }
    const s: Saved = { v: 1, sources: this.sources_, rows: [...this.rows.values()], taken: [...this.taken], ...(this.ran.size ? { ran: [...this.ran] } : {}), rev: this.rev };
    try {
      writeAtomic(this.file, JSON.stringify(s), { mkdir: true, mode: 0o600 });
    } catch (e) {
      console.error("[imports] not saved:", e instanceof Error ? e.message : e);
    }
  }
  private later = () => this.save();
  /**
    With the next save of state.json, when no words of the person's hang on it: a session let go of its tool's conversation, or was
    deleted. Whatever changed it may still be changing others, and saves them all at once.
  */
  private saveLater() {
    queueMicrotask(() => this.host.store.onceSaved(this.later));
  }
  private changed(later = false) {
    this.rev++;
    if (later) this.saveLater();
    else this.save();
    this.host.store.emit({ type: "imports", sources: [...this.sources_], count: this.rows.size, rev: this.rev });
  }

  /** What is in Liner Code now but for what only waits in this list. */
  private here() {
    const s = new Set<string>();
    for (const t of this.host.store.threads) if (!t.imported) for (const r of refsOf(t)) s.add(r);
    return s;
  }
  private now() {
    return (this.host.now ?? Date.now)();
  }

  /** The stores of these sources, read again unless they were within `age`. Two asks at once share one reading. */
  private async look(sources: readonly ImportSource[], age: number) {
    const due = sources.filter((s) => !this.looking.has(s) && this.now() - (this.found.get(s)?.at ?? -Infinity) >= age);
    if (due.length) {
      const { env, own } = this.host;
      const { roots, made } = own();
      const read = allPast(due, env, roots, () => false, { made, ran: this.ran, onRan: (ran) => void (this.ran = ran) }).then(
        (all) => {
          for (const s of due) this.found.set(s, { at: this.now(), rows: all.get(s) ?? null });
        },
        (e) => console.error("[imports] the stores weren't read:", e instanceof Error ? e.message : e),
      ).finally(() => {
        for (const s of due) this.looking.delete(s);
      });
      for (const s of due) this.looking.set(s, read);
    }
    await Promise.all(sources.map((s) => this.looking.get(s)));
  }
  /** What a source has that isn't in Liner Code, or null when it couldn't be read. */
  private offered(source: ImportSource): Found[] | null {
    const rows = this.found.get(source)?.rows;
    if (!rows) return null;
    const here = this.here();
    return rows.filter((r) => !here.has(refOf(r)) && !this.taken.has(refOf(r)));
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const does = this.last.then(work, work);
    this.last = does.catch(() => {});
    return does;
  }

  async count(fresh = false) {
    await this.look(IMPORT_SOURCES, fresh ? 0 : STEP_MS);
    return IMPORT_SOURCES.flatMap((source) => {
      const count = (this.offered(source) ?? [...this.rows.values()].filter((r) => r.source === source)).length;
      return count ? [{ source, count }] : [];
    });
  }

  /** The rows put in step with what the stores had when last read. Whether anything changed. */
  private match() {
    const next = new Map<string, Row>();
    const now = this.now();
    for (const source of FIRST.filter((s) => this.sources_.includes(s))) {
      const had = [...this.rows.values()].filter((r) => r.source === source);
      // A store that can't be read now keeps its rows; so does one that is open here, whatever became of it there.
      for (const r of [...(this.offered(source) ?? had), ...had.filter((x) => x.threadId)]) {
        const ref = refOf(r);
        if (next.has(ref)) continue;
        const was = this.rows.get(ref);
        // A time that hasn't come (a clock that stood ahead) is now, as it was first seen, and doesn't move with every look.
        const at = r.at <= now ? r.at : was && was.at <= now ? was.at : now;
        next.set(ref, { ...r, at, title: this.host.store.wordsKept(r.title), ...(was?.threadId ? { threadId: was.threadId } : {}) });
      }
    }
    const print = (rows: Map<string, Row>) => JSON.stringify([...rows.values()].sort((a, b) => (a.key < b.key ? -1 : 1)).map((r) => [r.key, r.title, r.at, r.path, r.tree?.path, r.threadId]));
    if (print(next) === print(this.rows)) return false;
    this.rows = next;
    return true;
  }
  /** The sessions opened from rows that are no more. */
  private left(before: Row[]) {
    return before.flatMap((r) => (r.threadId && !this.rows.has(refOf(r)) ? [r.threadId] : []));
  }

  bring(asked: unknown) {
    const sources = IMPORT_SOURCES.filter((s) => Array.isArray(asked) && asked.includes(s));
    return this.inTurn(async () => {
      await this.look(sources, 0);
      const same = sources.join() === this.sources_.join();
      const before = [...this.rows.values()];
      this.sources_ = sources;
      const moved = this.match();
      this.stepped = this.now();
      if (moved || !same) this.changed();
      await this.letGo(this.left(before));
      await this.freshen();
      return { count: this.rows.size };
    });
  }
  clear() {
    return this.inTurn(async () => {
      const before = [...this.rows.values()];
      const stood = this.sources_.length > 0;
      this.sources_ = [];
      this.rows.clear();
      if (stood || before.length) this.changed();
      await this.letGo(this.left(before));
      return { count: before.length };
    });
  }
  /** The sessions opened from rows that left the list go with them: nobody carried them on, and they may be brought in again. One a message goes to meanwhile stays. */
  private async letGo(threadIds: string[]) {
    const { store } = this.host;
    const opened = (id: string) => {
      const t = store.threads.find((x) => x.id === id);
      if (!t?.imported) return false;
      // Whatever its marks say, words of the person's are never deleted by this list.
      if (!this.wroteIn(id)) return true;
      this.theirs(t);
      return false;
    };
    for (const id of threadIds) {
      if (!opened(id)) continue;
      this.letting.add(id);
      try {
        await this.host.drop(id, () => opened(id));
      } catch (e) {
        console.error("[imports] an opened session stayed:", e instanceof Error ? e.message : e);
      } finally {
        this.letting.delete(id);
      }
    }
    await this.tidy();
  }
  /** Folders kept only for sessions opened from here, with none left in them. Not while one is being opened, which may have just been given its folder: it looks here itself as it ends. */
  private async tidy() {
    const { store } = this.host;
    if (this.opening.size) return;
    for (const p of store.projects.filter((x) => x.imported && !store.threads.some((t) => t.projectId === x.id))) await this.host.dropProject(p.id).catch((e) => console.error("[imports] a folder stayed:", e instanceof Error ? e.message : e));
  }

  /** The rows, newest first. Asking brings them in step behind the answer, which never waits for it. */
  list() {
    if (this.sources_.length && this.now() - this.stepped >= STEP_MS) {
      this.stepped = this.now();
      void this.inTurn(async () => {
        const before = [...this.rows.values()];
        await this.look(this.sources_, STEP_MS / 2);
        if (this.match()) this.changed();
        await this.letGo(this.left(before));
        await this.freshen();
      }).catch((e) => console.error("[imports] not in step:", e instanceof Error ? e.message : e));
    }
    const named = new Map(this.host.store.threads.filter((t) => t.imported).map((t) => [t.id, t.title]));
    // A folder that is a project is named as the project's own path is; a worktree that is one itself is that one.
    const folders = this.rows.size ? this.host.folders() : new Map<string, string>();
    const sessions = [...this.rows.values()].map(({ tree, ...r }): ImportedSession => {
      const path = (tree && (folders.get(tree.path) ?? folders.get(tree.root))) ?? (r.path && (folders.get(r.path) ?? r.path));
      return { ...r, ...(path ? { path } : {}), ...(r.threadId && named.has(r.threadId) ? { title: named.get(r.threadId)! } : {}) };
    }).sort((a, b) => b.at - a.at);
    return { sources: [...this.sources_], sessions };
  }

  async open(key: unknown): Promise<Thread> {
    const row = typeof key === "string" ? [...this.rows.values()].find((r) => r.key === key) : undefined;
    if (!row) {
      // Carried on in another window a moment ago: the session it became is what was meant.
      const at = typeof key === "string" ? key.indexOf(":") : -1;
      const id = at > 0 ? (key as string).slice(at + 1) : "";
      const t = id ? this.host.store.threads.find((x) => !x.sideOf && refsOf(x).some((r) => r.slice(r.indexOf(":") + 1) === id)) : undefined;
      if (t) return t;
      throw new Error("That session isn't there any more.");
    }
    const ref = refOf(row);
    // One tool session is one session here, whichever way it came in.
    const have = this.sessionOf(ref) ?? this.host.store.threads.find((t) => t.id === row.threadId);
    if (have) return this.renewed(have, row);
    const going = this.opening.get(ref) ?? this.host.coming?.(ref);
    if (going) return going;
    const made = this.make(row).finally(() => {
      this.opening.delete(ref);
      // Whatever it left (it was taken off the list while it was read) goes now.
      void this.inTurn(() => this.tidy());
    });
    this.opening.set(ref, made);
    return made;
  }

  private read(row: Row) {
    return streamTranscript(row.tool, row.id, row.tree?.path ?? row.path ?? "", this.host.env, row.source === "t3");
  }
  /** What goes on the timeline of one read whole, with a line where it isn't all of it. */
  private items(row: Row, s: Transcript): Item[] {
    const from = IMPORT_NAMES[row.source];
    const say = (at: number, turn: number, text: string): Item => ({ kind: "notice", id: uid("it"), turn, at, text });
    return [
      ...(s.earlier ? [say(s.items[0]?.at ?? row.at, 0, `This session is long, so its first ${s.earlier === 1 ? "turn isn't" : `${s.earlier} turns aren't`} shown here. ${from} still has ${s.earlier === 1 ? "it" : "them"}.`)] : []),
      ...s.items,
      ...(s.cut ? [say(s.items.at(-1)?.at ?? row.at, s.turns, `This session is very large, so only its first part was read, and what came after it isn't shown here. ${from} still has all of it.`)] : []),
    ];
  }
  /** One that was opened and not carried on, read again where its tool has gone on with it since, so a follow-up doesn't answer what isn't shown. */
  private async renewed(t: Thread, row: Row): Promise<Thread> {
    const { store } = this.host;
    if (!t.imported || row.at <= t.updatedAt) return t;
    const s = await this.read(row).catch(() => undefined);
    // A tool opened ahead for it as the person began to write knows only what there was then.
    if (s && store.threads.find((x) => x.id === t.id)?.imported) await this.host.cold(t.id);
    const now = store.threads.find((x) => x.id === t.id);
    // A message went to it while it was read: from there on its own timeline is what counts.
    if (!s || !now?.imported) return now ?? t;
    const items = this.items(row, s);
    store.fillTimeline(t.id, items);
    store.emit({ type: "timeline", threadId: t.id, items: store.timeline(t.id) });
    return store.putThread({ ...now, turns: s.turns, updatedAt: row.at });
  }
  private async freshen() {
    for (const r of [...this.rows.values()]) {
      const t = r.threadId ? this.host.store.threads.find((x) => x.id === r.threadId) : undefined;
      if (t) await this.renewed(t, r);
    }
  }
  private async make(row: Row): Promise<Thread> {
    const { store } = this.host;
    const ref = refOf(row);
    const s = await this.read(row);
    const project = await this.host.project(row.path, row.tree);
    // A project that is the worktree itself is worked in as any folder is.
    const tree = row.tree && this.host.folders().get(row.tree.path) !== project.path ? row.tree : undefined;
    const branch = tree ? ((await this.host.branch(tree.path)) ?? "HEAD") : undefined;
    // Nothing is waited for from here on, so no other way in can make a second one of it.
    const have = this.sessionOf(ref);
    if (have) return have;
    // Taken off the list while it was read: nothing is made for it.
    if (!this.rows.has(ref)) throw new Error("That session was taken off the list.");
    const id = uid("th");
    store.fillTimeline(id, this.items(row, s));
    const drafted = this.host.draft({ projectId: project.id, agent: `@${row.tool}:${this.host.model(row.tool, s.model)}`, title: this.rows.get(ref)!.title }, id, s.started || row.at);
    // With no project it goes on in a folder of Liner Code's. Claude Code finds a session only from the folder it was had in, and
    // OpenCode would go on in that one, out of sight of this session's level: those two start afresh, told the conversation so far.
    const resumes = row.path !== undefined || (row.tool !== "opencode" && row.tool !== "claude");
    const t = store.putThread({
      ...drafted,
      status: "done",
      turns: s.turns,
      updatedAt: row.at,
      imported: { source: row.source, at: this.now(), ref },
      ...(resumes ? { providerSession: ref } : {}),
      // Its own worktree is where it goes on working; it is the person's, never put back or cleaned up from here.
      ...(tree ? { worktree: { path: tree.path, branch: branch!, root: tree.root, made: false } } : {}),
    });
    this.rows.set(ref, { ...this.rows.get(ref)!, threadId: id });
    this.changed();
    return t;
  }
}
