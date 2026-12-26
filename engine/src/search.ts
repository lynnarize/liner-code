/*
  The person's own search over everything (⌘K, ui/src/app/Search.tsx): words said in every open session and in your bots' chats, and
  files of your projects by name. It never goes to an agent: theirs is memory.ts searchSessions, inside one project.

  A long history is many logs on disk, and reading them all on each key held the engine for seconds. So what was said is kept in
  memory once read, each session's by its log's size and time: a key reads again only the logs that changed. The first search after
  a start reads the newest sessions first, a slice at a time so nothing else waits on it, and answers after ANSWER_MS with what it
  has and `more`: the app asks again until it has all. Unused for IDLE_MS, all of it is let go.
*/
import { readFile, stat } from "node:fs/promises";
import { setImmediate as breathe, setTimeout as pause } from "node:timers/promises";
import type { FileHit, MessageHit, Project, Thread } from "../../contracts/src/index.ts";
import { botsShown, GROUPS_ON, isOwnProject } from "../../contracts/src/index.ts";
import { listFiles } from "./files.ts";
import type { Store } from "./store.ts";

/** How long a search is waited on before it answers with what it has. */
const ANSWER_MS = 350;
/** The engine's other work gets its turn this often while logs are read and looked through. */
const SLICE_MS = 10;
/** The most kept, in characters (some 80,000 messages); the oldest sessions past it are read from their logs again for each search. */
const KEEP_CHARS = 40_000_000;
/** One message, at most: a pasted log of megabytes is found by its start. */
const MESSAGE_CHARS = 20_000;
const IDLE_MS = 10 * 60_000;
/** A folder's files as listed are good for this long; past it the old list answers while a new one is made, and past FILES_OLD_MS a new one is waited on. */
const FILES_MS = 15_000;
const FILES_OLD_MS = 5 * 60_000;
/** Folders listed at once, and the most looked in: the projects you used last. */
const FOLDERS_AT_ONCE = 4;
const FOLDERS = 60;

type Said = { id: string; at: number; who: MessageHit["who"]; text: string; low: string };
type Kept = { stamp: string; said: Said[]; chars: number };

/** What was typed as the words each hit must hold, all of them, in any order. */
export const wordsOf = (q: string) => [...new Set(q.toLowerCase().split(/\s+/).filter(Boolean))];

/** A message's line in the results: its words around the first one found, on one line, without the marks of markdown. */
export function snippetOf(text: string, words: string[]): string {
  const plain = text.replace(/\*\*|`+|^#+\s+/gm, "").replace(/\s+/g, " ").trim();
  const low = plain.toLowerCase();
  const found = words.map((w) => low.indexOf(w)).filter((i) => i >= 0);
  const first = found.length ? Math.min(...found) : 0;
  // It starts a little before the word, at the start of a word, so the word is in the part a row has room for.
  let from = first > 40 ? low.indexOf(" ", first - 32) + 1 : 0;
  if (from > first || from < 0) from = first;
  const cut = plain.slice(from, from + 160).trim();
  return `${from ? "…" : ""}${cut}${from + 160 < plain.length ? "…" : ""}`;
}

/** How well a path answers: its name starts with the first word, its name holds them all, its path does; 0 when a word is in neither. */
export function pathScore(path: string, words: string[]): number {
  const low = path.toLowerCase();
  if (!words.length || !words.every((w) => low.includes(w))) return 0;
  const name = low.slice(low.lastIndexOf("/") + 1);
  return name.startsWith(words[0]) ? 3 : words.every((w) => name.includes(w)) ? 2 : 1;
}

export class Search {
  private store: Store;
  private kept = new Map<string, Kept>();
  private chars = 0;
  /** The sessions past the most kept. */
  private over = new Set<string>();
  /** The reading of logs that goes on behind the answers, and whether another is wanted once it ends. */
  private reading: Promise<void> | null = null;
  private lists = new Map<string, { at: number; files: string[] }>();
  private listing = new Map<string, Promise<void>>();
  private idle: NodeJS.Timeout | null = null;
  private answerMs: number;
  private keepChars: number;
  private list: (root: string) => Promise<string[]>;

  constructor(store: Store, o: { answerMs?: number; keepChars?: number; list?: (root: string) => Promise<string[]> } = {}) {
    this.store = store;
    this.answerMs = o.answerMs ?? ANSWER_MS;
    this.keepChars = o.keepChars ?? KEEP_CHARS;
    this.list = o.list ?? ((root) => listFiles(root));
  }

  /** Every session whose words you can open from the results: not archived, not a side chat, and a bot's own chat only while bots are shown. */
  private open(): Thread[] {
    const bots = botsShown(this.store.settings);
    return this.store.threads.filter((t) => !t.archived && !t.sideOf && (GROUPS_ON || (!t.room && !t.seat)) && (bots || t.bot === undefined)).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** search.messages: one hit a session, its best: the words as typed before the same words apart, then the newest. */
  async messages(query: string, limit = 10): Promise<{ hits: MessageHit[]; more?: true }> {
    const q = query.trim().toLowerCase();
    const words = wordsOf(q);
    if (q.length < 2) return { hits: [] };
    this.stay();
    const all = await this.within((this.reading ??= this.read().finally(() => (this.reading = null))));
    const phrase = words.length > 1 ? q.replace(/\s+/g, " ") : "";
    const hits: { hit: Said; t: Thread; whole: boolean }[] = [];
    let slice = performance.now();
    for (const t of this.open()) {
      let best: { hit: Said; whole: boolean } | undefined;
      // Newest first, so the first that holds the words is the one, unless a later look finds them together.
      const said = this.kept.get(t.id)?.said ?? (this.over.has(t.id) ? await this.saidBy(t) : []);
      for (let i = said.length - 1; i >= 0; i--) {
        const m = said[i];
        if (!words.every((w) => m.low.includes(w))) continue;
        const whole = !phrase || m.low.includes(phrase);
        if (!best || (whole && !best.whole)) best = { hit: m, whole };
        if (whole) break;
      }
      if (best) hits.push({ ...best, t });
      if (performance.now() - slice > SLICE_MS) (await breathe(), (slice = performance.now()));
    }
    hits.sort((a, b) => Number(b.whole) - Number(a.whole) || b.hit.at - a.hit.at);
    return { hits: hits.slice(0, limit).map(({ hit, t }) => ({ threadId: t.id, itemId: hit.id, title: t.title, at: hit.at, who: hit.who, snippet: snippetOf(hit.text, words), ...(t.bot === undefined ? {} : { botId: t.bot }) })), ...(all ? {} : { more: true as const }) };
  }

  /** search.files: files of your own projects by name and path, the best first, then those of the project you used last. */
  async files(query: string, limit = 8): Promise<{ hits: FileHit[]; more?: true }> {
    const words = wordsOf(query);
    if (query.trim().length < 2) return { hits: [] };
    this.stay();
    const used = new Map<string, number>();
    for (const t of this.store.threads) if (t.updatedAt > (used.get(t.projectId) ?? 0)) used.set(t.projectId, t.updatedAt);
    const last = (p: Project) => used.get(p.id) ?? p.createdAt;
    const demo = this.store.settings.showDemo === true;
    const projects = this.store.projects.filter((p) => isOwnProject(p) && (demo || p.agent !== "demo")).sort((a, b) => last(b) - last(a)).slice(0, FOLDERS);
    const all = await this.within(this.look(projects));
    const hits: { path: string; p: Project; score: number; rank: number }[] = [];
    let slice = performance.now();
    for (const [rank, p] of projects.entries()) {
      for (const path of this.lists.get(p.path)?.files ?? []) {
        const score = pathScore(path, words);
        if (score) hits.push({ path, p, score, rank });
      }
      if (performance.now() - slice > SLICE_MS) (await breathe(), (slice = performance.now()));
    }
    hits.sort((a, b) => b.score - a.score || a.rank - b.rank || a.path.length - b.path.length || a.path.localeCompare(b.path));
    return { hits: hits.slice(0, limit).map(({ path, p }) => ({ projectId: p.id, path })), ...(all ? {} : { more: true as const }) };
  }

  /** Whether the work ended in time for this answer; it goes on behind it either way. */
  private async within(work: Promise<void>): Promise<boolean> {
    const stop = new AbortController();
    const done = await Promise.race([work.then(() => true, () => true), pause(this.answerMs, false, { signal: stop.signal }).catch(() => false)]);
    stop.abort();
    return done;
  }

  /** Reads what changed: each open session whose log isn't the one kept, the newest first. */
  private async read() {
    const open = this.open();
    const ids = new Set(open.map((t) => t.id));
    for (const id of [...this.kept.keys()]) if (!ids.has(id)) this.drop(id);
    // Whether a log changed is asked of all of them at once: one after another it was most of a search's time.
    const stats = await Promise.all(open.map((t) => stat(this.store.logFile(t.id)).catch(() => null)));
    for (const [i, t] of open.entries()) {
      const st = stats[i];
      if (!st) {
        this.drop(t.id);
        continue;
      }
      const stamp = `${st.size}:${st.mtimeMs}`;
      if (this.kept.get(t.id)?.stamp === stamp) continue;
      this.drop(t.id);
      if (this.chars > this.keepChars) {
        this.over.add(t.id);
        continue;
      }
      const said = await this.saidBy(t);
      const chars = said.reduce((n, m) => n + m.text.length, 0);
      this.kept.set(t.id, { stamp, said, chars });
      this.over.delete(t.id);
      this.chars += chars;
    }
  }
  private async saidBy(t: Thread) {
    const data = await readFile(this.store.logFile(t.id)).catch(() => null);
    return data ? saidIn(data, t.bot !== undefined) : [];
  }
  private drop(id: string) {
    this.chars -= this.kept.get(id)?.chars ?? 0;
    this.kept.delete(id);
  }

  /** Lists the folders whose list is missing or old, a few at a time. An old list still answers: only one never read is waited on. */
  private async look(projects: Project[]) {
    const now = Date.now();
    const line = projects.filter((p) => now - (this.lists.get(p.path)?.at ?? 0) > FILES_MS).map((p) => p.path);
    const next = async () => {
      for (let root = line.shift(); root !== undefined; root = line.shift()) await this.listOne(root);
    };
    const work = Promise.all(Array.from({ length: FOLDERS_AT_ONCE }, next)).then(() => {});
    if (projects.some((p) => now - (this.lists.get(p.path)?.at ?? 0) > FILES_OLD_MS)) await work;
  }
  private listOne(root: string) {
    const going = this.listing.get(root);
    if (going) return going;
    const work = this.list(root)
      .catch(() => [] as string[])
      .then((files) => void this.lists.set(root, { at: Date.now(), files }))
      .finally(() => this.listing.delete(root));
    this.listing.set(root, work);
    return work;
  }

  private stay() {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close(), IDLE_MS);
    this.idle.unref?.();
  }
  /** Lets go of all it kept. */
  close() {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    this.kept.clear();
    this.over.clear();
    this.lists.clear();
    this.chars = 0;
  }
}

const TAGS = ['"kind":"user"', '"kind":"text"', '"kind":"turn"'].map((t) => Buffer.from(t));
/**
  What a log says that a person reads: your messages as you read them (`shown`) and the agents' answers, each item's last line. In a
  bot's chat only what the chat shows: Liner Code's own words that wake the bot, and a brief from another bot, are in no bubble there, nor is
  what it said on a wake that found nothing worth telling (ui bots/wake-words.ts hideQuiet).
*/
async function saidIn(data: Buffer, chat: boolean): Promise<Said[]> {
  const byId = new Map<string, Said & { turn: unknown }>();
  const quiet = new Set<unknown>();
  let slice = performance.now();
  for (let start = 0, n = 0; start < data.length; n++) {
    const end = data.indexOf(10, start);
    const line = data.subarray(start, end < 0 ? data.length : end);
    start += line.length + 1;
    if (n % 64 === 0 && performance.now() - slice > SLICE_MS) (await breathe(), (slice = performance.now()));
    if (!TAGS.some((t) => line.includes(t))) continue;
    try {
      const it = JSON.parse(line.toString()) as { kind?: unknown; id?: unknown; at?: unknown; text?: unknown; turn?: unknown; wake?: { quiet?: unknown }; from?: unknown; shown?: { text?: unknown; chips?: { label?: unknown }[] } };
      if (chat && it.kind === "turn" && it.wake?.quiet) quiet.add(it.turn);
      if ((it.kind !== "user" && it.kind !== "text") || typeof it.id !== "string" || typeof it.text !== "string") continue;
      if (chat && it.kind === "user" && it.from) continue;
      const read = it.kind === "user" && it.shown && typeof it.shown.text === "string" ? [it.shown.text, ...(it.shown.chips ?? []).map((c) => c.label)].filter((x) => typeof x === "string").join(" ") : undefined;
      const text = (read ?? it.text).slice(0, MESSAGE_CHARS);
      if (text.trim()) byId.set(it.id, { id: it.id, turn: it.turn, at: typeof it.at === "number" ? it.at : 0, who: it.kind === "text" ? "agent" : "you", text, low: text.toLowerCase() });
      else byId.delete(it.id);
    } catch {
      // A torn last line from a crash: skip it.
    }
  }
  return [...byId.values()].filter((m) => m.who === "you" || !quiet.has(m.turn)).map(({ turn: _, ...m }) => m);
}
