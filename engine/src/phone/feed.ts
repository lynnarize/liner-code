/*
  What the phones hear as it happens: the chats of the bots that live here as items.ts makes them, and the row of each bot in the list.
  Everything that changes in the engine only marks a bot as changed. A few times a second at most its newest items are made again and held
  against what was sent last, so an answer that streams, a card answered on the Mac and a wake that turned out to be quiet all go by one way.

  Each piece of news has a number, one row of them for all phones. The latest are kept, each item's newest alone, so a phone that was away
  for a minute gets just what it missed, and one that was away for longer is told to read again. The numbers begin above any that a run of
  the engine before this one gave, so a number from then is never taken for one of now.
*/
import { createHash } from "node:crypto";
import type { Bot, EngineEvent, Item, Language, PhoneBot, PhoneChat, PhoneEvent, PhoneItem, QueuedMessage } from "../../../contracts/src/index.ts";
import { sayIn } from "../say.ts";
import type { Store } from "../store.ts";
import { asks, chatPage, ending, lastSaid, lookAt, phoneItem, type About } from "./items.ts";

/** How long changes gather before they go, and how long a long answer that is still being written waits for its next piece. */
export const GATHER_MS = 250;
const LONG = 8000;
const LONG_MS = 1000;
/** How many of a chat's newest items are looked at for a change that nothing named. */
const TAIL = 160;
/** The most that is kept for a phone that comes back. */
const KEPT = 600;
const KEPT_BYTES = 2 * 1024 * 1024;

export type FeedOptions = {
  store: Store;
  about: (b: Bot) => About;
  /** What each bot living here does now (server-mode.ts botsNow). */
  standing: () => { id: string; now: "idle" | "working" | "waking" | "needs" | "paused" }[];
  /** The person's bots that live elsewhere. */
  others: () => { id: string; name: string; face: Bot["face"] }[];
  language: () => Language | undefined;
  /** Looks through a chat for what a phone sent (sent.ts), before its items are made. */
  claim?: (b: Bot, items: readonly Item[], queue: readonly QueuedMessage[]) => void;
  /** The number to begin above. */
  from: number;
  gatherMs?: number;
};

type News = PhoneEvent extends infer E ? (E extends PhoneEvent ? Omit<E, "seq"> : never) : never;
const mark = (x: unknown) => createHash("sha1").update(JSON.stringify(x)).digest("base64");

/** Whether a phone may see a bot here at all: the person's own list, and none that is on its way or gone. */
export const livesHere = (b: Bot) => !b.retired && !b.hidden && !b.lives;

export class Feed {
  /** The number of the newest piece of news. */
  seq: number;
  /** All news after this number is still kept. */
  private floor: number;
  private log: { e: PhoneEvent; line: string; of: string }[] = [];
  private bytes = 0;
  private heard = new Set<(line: string) => void>();
  /** What was last said of each item, by bot. */
  private said = new Map<string, Map<string, string>>();
  /** Bots that changed since the last look, each with the items that were named. */
  private changed = new Map<string, Set<string>>();
  private rowsChanged = false;
  private rows = new Map<string, Pick<PhoneBot, "last" | "at"> & { open?: boolean }>();
  private rowsSaid = "";
  /** When a long text that is being written last went. */
  private wrote = new Map<string, number>();
  /** Words of the chat as they were made last: masking them again at every look would be most of the work. */
  private made = new WeakMap<Item, { text: string; language: string | undefined; sent: string; p: PhoneItem | undefined }>();
  private timer?: NodeJS.Timeout;
  private off?: () => void;
  private o: FeedOptions;

  constructor(o: FeedOptions) {
    this.o = o;
    this.seq = this.floor = o.from;
  }

  /* ---------------------------------------------------------------- on and off */

  start() {
    if (this.off) return;
    // What happened while nobody could hear isn't in the log: whoever has a number from before reads again.
    this.floor = ++this.seq;
    this.log = [];
    this.bytes = 0;
    this.said.clear();
    this.rows.clear();
    for (const b of this.living()) this.diff(b, new Set(), true);
    this.rowsSaid = JSON.stringify(this.bots());
    this.lang = this.o.language();
    this.off = this.o.store.on((e) => this.hears(e));
  }
  stop() {
    this.off?.();
    this.off = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.changed.clear();
    this.heard.clear();
  }

  private living() {
    return this.o.store.bots.filter(livesHere);
  }
  private chatOf(threadId: string) {
    return this.o.store.bots.find((b) => b.threadId === threadId);
  }

  /* ---------------------------------------------------------------- what the engine says */

  private hears(e: EngineEvent) {
    switch (e.type) {
      case "item":
        return this.touch(this.chatOf(e.threadId)?.id, e.item.id);
      case "delta":
        return this.touch(this.chatOf(e.threadId)?.id, e.itemId);
      case "timeline": {
        const b = this.chatOf(e.threadId);
        if (!b) return;
        this.said.delete(b.id);
        this.touch(b.id);
        // Whatever a phone holds of it may be another chat by now.
        this.flush();
        if (livesHere(b)) this.tell({ type: "again" });
        return;
      }
      case "thread":
        return this.touch(e.thread.work?.planIn ?? e.thread.work?.botId ?? this.chatOf(e.thread.id)?.id);
      case "bot":
        return this.touch(e.bot.id);
      case "bot.task":
        return this.touch(e.task.planIn ?? e.task.botId);
      case "bot.plan":
        return this.touch(e.plan.botId);
      case "bot.wait":
        return this.touch(e.wait.botId);
      case "bot.removed":
      case "bot.talk":
      case "bots.pause":
        return this.list();
      case "settings":
        return this.language();
      default:
    }
  }
  private lang?: string;
  /** The language changed: every line the door writes itself is another one. */
  private language() {
    const now = this.o.language();
    if (now === this.lang) return;
    this.anew();
  }
  /** Everything has to be read again. */
  anew() {
    this.lang = this.o.language();
    if (!this.off) return;
    this.said.clear();
    this.rows.clear();
    for (const b of this.living()) this.diff(b, new Set(), true);
    this.tell({ type: "again" });
  }
  /** Only the list changed: who lives elsewhere, or a pause of all. */
  list() {
    this.rowsChanged = true;
    this.soon();
  }
  private touch(botId: string | undefined, item?: string) {
    if (!botId) return;
    const had = this.changed.get(botId) ?? new Set<string>();
    if (item) had.add(item);
    this.changed.set(botId, had);
    this.soon();
  }
  private soon(ms = this.o.gatherMs ?? GATHER_MS) {
    this.timer ??= setTimeout(() => this.flush(), ms);
    this.timer.unref?.();
  }

  /** What changed goes now. Asked for before a phone reads the state or a chat too, so no news it hears after is older than what it read. */
  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.off) return;
    const changed = [...this.changed];
    this.changed.clear();
    let later = false;
    for (const [id, items] of changed) {
      const b = this.o.store.bots.find((x) => x.id === id);
      if (!b || !livesHere(b)) {
        this.said.delete(id);
        this.rows.delete(id);
        continue;
      }
      const left = this.diff(b, items);
      if (left.size) (this.changed.set(id, left), (later = true));
    }
    if (changed.length || this.rowsChanged) {
      this.rowsChanged = false;
      const bots = this.bots();
      const line = JSON.stringify(bots);
      if (line !== this.rowsSaid) {
        this.rowsSaid = line;
        this.tell({ type: "bots", bots });
      }
    }
    if (later) this.soon(LONG_MS);
  }

  /** Makes a bot's newest items again and says what is another one now. `quietly`: only what a phone reads next is noted. Gives back the items that wait a little longer. */
  private diff(b: Bot, named: Set<string>, quietly = false): Set<string> {
    const { store } = this.o;
    const left = new Set<string>();
    const items = store.timeline(b.threadId);
    const queue = store.threads.find((t) => t.id === b.threadId)?.queue ?? [];
    this.o.claim?.(b, items, queue);
    const about = this.o.about(b);
    const look = lookAt(items);
    // One that nobody read yet has nothing to be told apart from: what a phone reads of it next is all of it.
    const fresh = !this.said.has(b.id);
    const said = this.said.get(b.id) ?? new Map<string, string>();
    this.said.set(b.id, said);
    const from = Math.max(0, items.length - TAIL);
    const older = [...named].flatMap((id) => ((i) => (i >= 0 && i < from ? [i] : []))(items.findLastIndex((x) => x.id === id))).sort((x, y) => x - y);
    const tell = (id: string, p: PhoneItem | undefined, writing = false) => {
      if (!p) {
        if (said.delete(id) && !quietly && !fresh) this.tell({ type: "gone", bot: b.id, id });
        return;
      }
      const is = mark(p);
      if (said.get(id) === is) return;
      const now = Date.now();
      // A long answer is sent whole each time, so its pieces come further apart.
      if (writing && p.kind === "bot" && p.text.length > LONG && now - (this.wrote.get(id) ?? 0) < LONG_MS && !quietly) return void left.add(id);
      if (writing) this.wrote.set(id, now);
      else this.wrote.delete(id);
      said.set(id, is);
      if (!quietly && !fresh) this.tell({ type: "item", bot: b.id, item: p });
    };
    for (const i of [...older, ...items.slice(from).map((_x, n) => from + n)]) {
      const it = items[i];
      tell(it.id, this.make(it, about, look), it.kind === "text" && it.streaming);
    }
    const after = ending({ items, queue, work: this.asking(b) }, about);
    for (const p of after) tell(p.id, p);
    const there = new Set(after.map((p) => p.id));
    for (const id of [...said.keys()]) if (/^[qw]_/.test(id) && !there.has(id) && !items.some((x) => x.id === id)) tell(id, undefined);
    // Those far back are only known by a number here: past so many, the oldest are let go.
    for (const id of [...said.keys()].slice(0, Math.max(0, said.size - 3000))) said.delete(id);
    // The row: what still asks, however far back, else the last thing said.
    const page = [...items.slice(-60).flatMap((it) => this.make(it, about, look) ?? []), ...after];
    const far = items.findLast(asks);
    const open = far && !page.some((p) => p.id === far.id) ? this.make(far, about, look) : undefined;
    const row = lastSaid(open && !page.some((p) => "open" in p && p.open) ? [...page, open] : page, about.language);
    this.rows.set(b.id, { ...(row.last ? { last: row.last } : {}), ...(row.at ? { at: row.at } : {}), ...(row.open ? { open: true } : {}) });
    return left;
  }
  /** An item as the phone has it, made once for words that stay as they are. */
  private make(it: Item, about: About, look: ReturnType<typeof lookAt>): PhoneItem | undefined {
    if ((it.kind !== "text" && it.kind !== "user") || (it.kind === "text" && it.streaming) || look.quiet.has(it.turn)) return phoneItem(it, about, look);
    const sent = (about.sent?.(it.id) ?? []).join();
    const had = this.made.get(it);
    if (had && had.text === it.text && had.language === about.language && had.sent === sent) return look.echoes.has(it.id) ? undefined : had.p;
    const p = phoneItem(it, about, look);
    if (!look.echoes.has(it.id)) this.made.set(it, { text: it.text, language: about.language, sent, p });
    return p;
  }
  /** Work of a bot's that asks the person something in its own session, which no phone opens. */
  private asking(b: Bot) {
    const { store } = this.o;
    return store.botTasks.flatMap((task) => {
      if (task.state !== "working" || task.held || !(task.helper ? task.planIn === b.id : task.botId === b.id && !task.groupId)) return [];
      const thread = store.threads.find((t) => t.id === task.threadId);
      return thread?.status === "waiting" && thread.held !== "review" ? [{ task, thread }] : [];
    });
  }

  /* ---------------------------------------------------------------- what a phone reads */

  /** The list, as it stands. */
  bots(): PhoneBot[] {
    const t = sayIn(this.o.language(), "engine/src/phone/items.ts");
    const now = new Map(this.o.standing().map((x) => [x.id, x.now]));
    const here = this.living().map((b): PhoneBot => {
      const { open, ...row } = this.rows.get(b.id) ?? {};
      const is = now.get(b.id) ?? "idle";
      const stands: PhoneBot["now"] = is === "paused" ? "paused" : open || is === "needs" ? "needs" : is === "waking" ? "working" : is;
      const chat = this.o.store.threads.find((x) => x.id === b.threadId);
      return { id: b.id, name: b.name, face: { ...b.face }, ...(b.main ? { main: true as const } : {}), now: stands, ...(chat?.status === "running" ? { turn: chat.turns } : {}), ...row, ...(stands === "needs" && !open ? { last: t`It waits for you on your Mac` } : {}), ...(chat?.unread ? { unread: true as const } : {}) };
    });
    const has = new Set(here.map((b) => b.id));
    // One on its way is in neither place yet: it stays in the list, and can't be written to for that moment.
    const moving = this.o.store.bots.filter((b) => !b.retired && !b.hidden && b.lives && b.lives.state !== "gone");
    const away = new Map([...moving, ...this.o.others()].filter((b) => !has.has(b.id)).map((b) => [b.id, { id: b.id, name: b.name, face: { shape: b.face.shape, tint: b.face.tint }, now: "away" as const }]));
    return [...here, ...away.values()];
  }

  /** A page of a bot's chat, or undefined for one that isn't here. */
  chat(botId: string, before?: string): PhoneChat | undefined {
    this.flush();
    const b = this.living().find((x) => x.id === botId);
    if (!b) return undefined;
    if (!this.said.has(b.id)) this.diff(b, new Set(), true);
    const bot = this.bots().find((x) => x.id === botId)!;
    const about = this.o.about(b);
    const items = this.o.store.timeline(b.threadId);
    const page = chatPage(items, about, { before });
    if (before !== undefined && items.some((x) => x.id === before)) return { bot, ...page };
    const queue = this.o.store.threads.find((t) => t.id === b.threadId)?.queue;
    return { bot, items: [...page.items, ...ending({ items, queue, work: this.asking(b) }, about)], more: page.more };
  }

  /* ---------------------------------------------------------------- the news */

  private tell(news: News) {
    const e = { seq: ++this.seq, ...news } as PhoneEvent;
    const line = `${JSON.stringify(e)}\n`;
    // Whatever was said of the same thing before is over with this.
    const of = e.type === "item" ? `${e.bot} ${e.item.id}` : e.type === "gone" ? `${e.bot} ${e.id}` : e.type;
    this.log = this.log.filter((x) => (x.of === of ? ((this.bytes -= x.line.length), false) : true));
    this.log.push({ e, line, of });
    this.bytes += line.length;
    while (this.log.length > KEPT || (this.bytes > KEPT_BYTES && this.log.length > 1)) {
      const x = this.log.shift()!;
      this.bytes -= x.line.length;
      this.floor = x.e.seq;
    }
    for (const fn of [...this.heard]) fn(line);
  }
  /** What a phone that has heard all up to `since` missed, as lines; one that heard too little, or another run's, reads again. */
  missed(since: number): string[] {
    this.flush();
    if (!Number.isSafeInteger(since) || since < this.floor || since > this.seq) return [`${JSON.stringify({ seq: this.seq, type: "again" } satisfies PhoneEvent)}\n`];
    return this.log.filter((x) => x.e.seq > since).map((x) => x.line);
  }
  listen(fn: (line: string) => void) {
    this.heard.add(fn);
    return () => void this.heard.delete(fn);
  }
}
