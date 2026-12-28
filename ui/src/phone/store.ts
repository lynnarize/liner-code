/*
  What the page knows, and the one line it keeps to the door (contracts/src/phone.ts). While the page shows, it reads the list, the chat
  that is open and then the door's stream; hidden, it closes the stream, so a phone in a pocket keeps no computer awake, and coming back
  it asks for what it missed. Where there is no way in it tries again by itself, sooner first and then slower.
  Everything the page shows is in one plain snapshot (View), made anew with each change. No React and no words here: what went wrong is
  said as a kind, and words.ts says it. The page's own parts come in through Env, so plain Node can test it (engine/test/phone-page-store.test.ts).
*/
import type { Language } from "../../../contracts/src/index.ts";
import type { PhoneBot, PhoneChat, PhoneDo, PhoneDone, PhoneEvent, PhoneItem, PhoneState } from "../../../contracts/src/phone.ts";
import { waitsThere, withItem, withNewest, withOlder, without, type Chat } from "./chat.ts";
import { after, again, arrived, drop, going, looked, next, OUT_KEY, put, readOuts, type Came, type Out } from "./outbox.ts";
import { ask, listen, type Fetch, type Said } from "./wire.ts";

type Kept = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type Env = {
  get: Fetch;
  now: () => number;
  /** For this tab alone, and for this browser. Either may be shut (a private window). */
  tab?: Kept;
  browser?: Kept;
  online: () => boolean;
  shown: () => boolean;
  /** An id nobody else makes. */
  id: () => string;
  /** The language of the Mac's app: the page may have to load again in it. */
  language?: (l: Language) => void;
  /** How long to wait before the way is tried again, by how often it failed. The tests make it short. */
  pause?: (failed: number) => number;
};

/** How the way to the computer is. `up`: it answers. `waking`: it hasn't yet, for a short while. `away`: for longer. `offline`: this phone has no internet. `barred`: what stands before the computer lets this phone through no more, until it is shown a new picture. */
export type Way = "up" | "waking" | "away" | "offline" | "barred";
/** What came of a press on a card, while it hasn't settled. `clean`: it never arrived. `lost`: no answer came, and it is looked at again. */
export type Press = { is: "going" } | { is: "no"; why?: string } | { is: "clean" } | { is: "lost" };
export type View = {
  /** `pair`: a code is here for one press. `stranger`: never added. `removed`: it was, and isn't. `shut`: it was added, and this browser keeps nothing it is given. */
  at: "opening" | "pair" | "stranger" | "removed" | "shut" | "in";
  way: Way;
  computer: string;
  bots: readonly PhoneBot[];
  chats: Readonly<Record<string, Chat>>;
  /** Older ones are on their way, by bot; `failed` until the person scrolls there again. */
  older: Readonly<Record<string, "going" | "failed">>;
  out: readonly Out[];
  presses: Readonly<Record<string, Press>>;
  /** Cards that closed under the person's eyes without a press of theirs here. */
  elsewhere: Readonly<Record<string, true>>;
  /** `over`: the door turned the code down, so no other press of it can do anything. `used`: somebody came in with it before. */
  pairing?: { is: "going" } | { is: "no"; why?: string; over?: true; used?: true };
};

/** The way is said to be down only after this long, so a short gap shows nothing. */
export const SHORT_MS = 2_500;
/** A computer that sleeps can take most of a minute to answer. After this it isn't waking. */
export const WAKE_MS = 60_000;
const READ_MS = 55_000;
const DO_MS = 55_000;
/** How long a card waits, after its press was taken, to be told what came of it, before it looks. */
const TOLD_MS = 6_000;
/** How long a message that waited there may be away before the bot has read it. */
const READ_SOON_MS = 2_000;
export const ADDED_KEY = "lc-phone:added";
const DRAFT = "lc-phone:draft:";
/** The question what is typed is about, beside it. */
const DRAFT_CARD = "lc-phone:draft-card:";

export class Phone {
  private env: Env;
  private v: View;
  private hears = new Set<() => void>();
  private code?: string;
  private seq?: number;
  /** The loop that runs now: a later one ends it. */
  private turn = 0;
  private line?: AbortController;
  private downAt?: number;
  private barred = false;
  private downs: ReturnType<typeof setTimeout>[] = [];
  private open?: string;
  private foot = true;
  /** The newest item the door was told was read, by bot, as it was then. */
  private sawLast: Record<string, PhoneItem> = {};
  /** Chats on their way, each with what the door said of it meanwhile. */
  private reads = new Map<string, { heard: Map<string, PhoneItem | null>; again: boolean; done: Promise<void> }>();
  private lateFlush?: ReturnType<typeof setTimeout>;
  private justPaired = false;

  constructor(env: Env, o: { code?: { code: string; name?: string } } = {}) {
    this.env = env;
    this.code = o.code?.code;
    this.v = { at: "opening", way: "up", computer: o.code?.name ?? "", bots: [], chats: {}, older: {}, out: readOuts(this.kept("tab", OUT_KEY)), presses: {}, elsewhere: {} };
  }

  view = (): View => this.v;
  subscribe = (f: () => void) => {
    this.hears.add(f);
    return () => void this.hears.delete(f);
  };
  private set(p: Partial<View>) {
    const out = p.out && p.out !== this.v.out;
    this.v = { ...this.v, ...p };
    if (out) this.keep("tab", OUT_KEY, this.v.out.length ? JSON.stringify(this.v.out) : null);
    for (const f of this.hears) f();
  }

  /* ---------- What is kept ---------- */

  private kept(where: "tab" | "browser", key: string): string | null {
    try {
      return this.env[where]?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
  private keep(where: "tab" | "browser", key: string, value: string | null) {
    try {
      if (value === null) this.env[where]?.removeItem(key);
      else this.env[where]?.setItem(key, value);
    } catch {
      // Storage is shut or full: it lasts as long as the page does.
    }
  }
  /** What is typed and not sent, by bot. */
  draft = (bot: string) => this.kept("tab", DRAFT + bot) ?? "";
  draftCard = (bot: string) => this.kept("tab", DRAFT_CARD + bot) || undefined;
  keepDraft = (bot: string, text: string, card?: string) => (this.keep("tab", DRAFT + bot, text || null), this.keep("tab", DRAFT_CARD + bot, (text && card) || null));

  /* ---------- The way in ---------- */

  /** The page shows: begins, or goes on where it was. */
  show() {
    void this.run();
  }
  /** The page is hidden, or going: the stream closes. What was sent goes on to its answer. */
  hide() {
    this.turn++;
    this.line?.abort();
    this.quiet();
  }
  /** The phone's internet came or went. */
  net() {
    if (!this.env.online()) return this.down();
    if (this.env.shown()) this.show();
  }
  /** Another code came in the address while the page was open. */
  scanned(c: { code: string; name?: string }) {
    this.code = c.code;
    this.set({ at: this.v.at === "in" ? "in" : "opening", pairing: undefined, ...(c.name && this.v.at !== "in" ? { computer: c.name } : {}) });
    this.show();
  }

  private quiet() {
    for (const t of this.downs) clearTimeout(t);
    this.downs = [];
    this.downAt = undefined;
    this.barred = false;
  }
  /** There is no way in as it stands: said after a moment, and again, in other words, once waking can't be the reason. */
  private down(barred = this.barred) {
    this.barred = barred;
    const say = () => {
      const past = this.env.now() - (this.downAt ?? this.env.now());
      const way: Way = !this.env.online() ? "offline" : this.barred ? "barred" : past >= WAKE_MS ? "away" : past >= SHORT_MS ? "waking" : this.v.way === "up" ? "up" : "waking";
      if (way !== this.v.way) this.set({ way });
    };
    if (this.downAt === undefined) {
      this.downAt = this.env.now();
      this.downs = [SHORT_MS, WAKE_MS].map((ms) => setTimeout(say, ms + 5));
    }
    if (this.v.way !== "up" || !this.env.online() || barred) say();
  }
  private up() {
    this.quiet();
    if (this.v.way !== "up") this.set({ way: "up" });
    const chat = this.open === undefined ? undefined : this.v.chats[this.open];
    if (this.open !== undefined && (!chat || chat.stale || this.lost(this.open).size)) void this.readChat(this.open);
    void this.flush();
  }

  private async run() {
    const my = ++this.turn;
    this.line?.abort();
    const line = (this.line = new AbortController());
    const on = () => my === this.turn && this.env.shown();
    let failed = 0;
    // Asked again from the start where the page has no list yet, or was turned away before.
    let fresh = this.v.at !== "in" || this.seq === undefined;
    if (fresh || this.downAt !== undefined) this.down();
    while (on()) {
      if (!this.env.online()) this.down();
      if (fresh) {
        const s = await ask<PhoneState>(this.env.get, "state", { ms: READ_MS, signal: line.signal });
        if (!on()) return;
        if (s.is === "stranger") return this.out();
        if (s.is !== "ok" || !good(s.body)) {
          this.down(s.is === "barred");
          await this.wait(failed++, line.signal);
          continue;
        }
        this.seq = s.body.seq;
        this.take(s.body);
        fresh = false;
        this.up();
      } else this.down();
      const began = this.env.now();
      const end = await listen(this.env.get, `events?since=${this.seq}`, { signal: line.signal, open: () => on() && this.up(), line: (x) => on() && this.hear(x as PhoneEvent) });
      if (!on()) return;
      if (end?.is === "stranger") return this.out();
      // One that ran a while and ended is opened again at once, and one that ended soon a moment later, however long the way was down before it.
      failed = end ? failed + 1 : this.env.now() - began > 5_000 ? 0 : 1;
      this.down(end?.is === "barred");
      await this.wait(failed, line.signal);
    }
  }
  private wait(failed: number, signal: AbortSignal): Promise<void> {
    const ms = this.env.pause?.(failed) ?? [250, 1_000, 2_000, 4_000][failed] ?? 8_000;
    return new Promise((done) => {
      const over = () => (clearTimeout(t), signal.removeEventListener("abort", over), done());
      const t = setTimeout(over, ms);
      signal.addEventListener("abort", over);
      if (signal.aborted) over();
    });
  }

  /** The door doesn't know this phone. Whatever is here of the person's chats goes, as a phone that was taken away keeps none. */
  private out() {
    this.quiet();
    const was = this.kept("browser", ADDED_KEY) !== null || this.v.at === "in";
    const at: View["at"] = this.justPaired ? "shut" : this.code ? "pair" : was ? "removed" : "stranger";
    this.justPaired = false;
    this.seq = undefined;
    for (const b of this.v.bots) this.keepDraft(b.id, "");
    this.sawLast = {};
    this.set({ at, way: "up", bots: [], chats: {}, older: {}, out: [], presses: {}, elsewhere: {} });
  }

  private take(s: PhoneState) {
    this.code = undefined;
    this.justPaired = false;
    this.keep("browser", ADDED_KEY, "1");
    if (s.language) this.env.language?.(s.language);
    this.set({ at: "in", pairing: undefined, computer: s.computer, bots: s.bots });
  }

  /** The person's one press: this phone is added with the code it was opened with. While the computer wakes it is tried again, since only this press is meant. */
  async pair(name: string) {
    const code = this.code;
    if (!code || this.v.pairing?.is === "going") return;
    this.set({ pairing: { is: "going" } });
    const began = this.env.now();
    for (let failed = 0; ; failed++) {
      const r = await ask<{ ok: boolean; message?: string }>(this.env.get, "pair", { body: { code, name }, ms: DO_MS });
      if (this.code !== code) return;
      if (r.is === "ok" && r.body?.ok !== false) {
        this.code = undefined;
        this.justPaired = true;
        this.set({ at: "opening", pairing: undefined });
        return void this.show();
      }
      // The right code is taken however many wrong ones came before it, so one turned down for that isn't right either.
      if (r.is === "ok" || r.is === "stranger" || (r.is === "refused" && r.soon !== "starts")) return (this.quiet(), this.set({ way: "up", pairing: { is: "no", why: r.is === "ok" ? r.body?.message : r.is === "refused" ? r.why : undefined, ...(r.is === "refused" && !r.soon ? { over: true as const, ...(r.code === "used" ? { used: true as const } : {}) } : {}) } }));
      // The picture's own way in is over, as after a phone was removed: no press of it can do anything.
      if (r.is === "barred") return (this.set({ at: "opening", pairing: undefined }), this.show());
      if (this.env.now() - began > WAKE_MS) return (this.quiet(), this.set({ way: this.env.online() ? "away" : "offline", pairing: { is: "no" } }));
      this.down();
      // It may have been taken, with the answer lost: then this phone is known already.
      const s = r.is === "gone" ? await ask<PhoneState>(this.env.get, "state", { ms: READ_MS }) : undefined;
      if (s?.is === "ok") return void this.show();
      await this.wait(failed + 1, new AbortController().signal);
    }
  }

  /* ---------- What the door says ---------- */

  private hear(e: PhoneEvent) {
    if (!e || typeof e !== "object") return;
    if (typeof e.seq === "number") this.seq = e.seq;
    if (e.type === "bots") {
      this.set({ bots: e.bots });
      this.seen();
    } else if (e.type === "item") this.item(e.bot, e.item.id, e.item);
    else if (e.type === "gone") this.item(e.bot, e.id, null);
    else if (e.type === "again") this.again();
    else if (e.type === "out") ((this.turn++, this.line?.abort()), this.out());
  }
  /** Something was missed: the list and the chat that is open are read anew, the others as they are opened. */
  private again() {
    this.set({ chats: Object.fromEntries(Object.entries(this.v.chats).map(([id, c]) => [id, { ...c, stale: true as const }])) });
    if (this.open !== undefined) void this.readChat(this.open);
    void this.list();
  }
  private async list() {
    const s = await ask<PhoneState>(this.env.get, "state", { ms: READ_MS, signal: this.line?.signal });
    if (s.is === "ok" && good(s.body) && this.v.at === "in") this.take(s.body);
  }
  private item(bot: string, id: string, it: PhoneItem | null) {
    this.reads.get(bot)?.heard.set(id, it);
    const chat = this.v.chats[bot];
    if (!chat) return;
    // One that waited and is read now comes back in a moment as another item: it stays until then, so the bubble doesn't blink.
    if (!it && waitsThere(id)) return void setTimeout(() => this.v.chats[bot] && this.change(bot, { ...this.v.chats[bot], items: without(this.v.chats[bot].items, id) }), READ_SOON_MS);
    const items = it ? withItem(chat.items, it, chat.more) : without(chat.items, id);
    if (items !== chat.items) this.change(bot, { ...chat, items });
  }
  /** A chat as it is now, with what follows from it: messages of the person's that are in it, and cards that closed. */
  private change(bot: string, chat: Chat) {
    const was = this.v.chats[bot]?.items ?? [];
    const now = new Map(chat.items.map((x) => [x.id, x]));
    const presses = { ...this.v.presses };
    const elsewhere = { ...this.v.elsewhere };
    for (const x of was) {
      if (!("open" in x) || !x.open) continue;
      const y = now.get(x.id);
      const open = y && "open" in y && y.open;
      if (open && cardKey(y) === cardKey(x)) continue;
      // Answered here, its card says what came of it. Else it says it was answered on another screen, or that nothing waits any more.
      // Words from the box here answer a question as well as a press on it does.
      if (y && !open && !presses[x.id] && !this.v.out.some((o) => o.card === x.id && o.is !== "no")) elsewhere[x.id] = true;
      delete presses[x.id];
    }
    this.set({ chats: { ...this.v.chats, [bot]: chat }, out: arrived(this.v.out, bot, chat.items), presses, elsewhere });
    if (bot === this.open) this.seen();
  }

  private lost = (bot: string) => new Set(this.v.out.filter((o) => o.bot === bot && o.is === "lost").map((o) => o.id));
  /** Reads a chat's newest page. Asked for while one is on its way, it is read once more after: that one may have been made before what the asking is about. */
  private readChat(bot: string): Promise<void> {
    const reads = this.reads.get(bot);
    if (reads) return ((reads.again = true), reads.done);
    const read = { heard: new Map<string, PhoneItem | null>(), again: false, done: Promise.resolve() };
    this.reads.set(bot, read);
    read.done = (async () => {
      const lost = this.lost(bot);
      const r = await ask<PhoneChat>(this.env.get, `chat?bot=${encodeURIComponent(bot)}`, { ms: READ_MS });
      this.reads.delete(bot);
      if (r.is === "stranger") return this.out();
      // No such bot there now: the list is behind.
      if (r.is === "refused" && !r.soon) return void this.list();
      if (r.is !== "ok" || !Array.isArray(r.body?.items) || this.v.at !== "in") return;
      this.change(bot, withNewest(this.v.chats[bot], r.body, read.heard));
      if (lost.size) this.set({ out: looked(this.v.out, bot, lost) });
      // One lost while the page was on its way is looked for too.
      if (read.again || this.lost(bot).size) await this.readChat(bot);
    })();
    return read.done;
  }

  /* ---------- What the person does ---------- */

  /** The chat that is open, or none. It opens at its foot. */
  look(bot: string | undefined) {
    if (bot !== this.open) this.foot = true;
    this.open = bot;
    if (bot === undefined || this.v.at !== "in") return;
    const chat = this.v.chats[bot];
    if (!chat || chat.stale) void this.readChat(bot);
    this.seen();
  }
  /** Whether the newest of the open chat is on the screen. */
  atFoot(on: boolean) {
    this.foot = on;
    if (on) this.seen();
  }
  /** The chat was read as far as its newest item, which is named: what comes while this is on its way stays unread. Nothing while the person reads higher up, or the page is hidden. */
  private seen() {
    const { open } = this;
    if (open === undefined || !this.foot || !this.env.shown() || !this.v.bots.some((b) => b.id === open && b.unread)) return;
    const chat = this.v.chats[open];
    const last = chat?.stale ? undefined : chat?.items.at(-1);
    if (!last || this.sawLast[open] === last) return;
    this.sawLast[open] = last;
    void this.do({ do: "seen", bot: open, last: last.id }).then((r) => void (r.is !== "ok" && this.sawLast[open] === last && delete this.sawLast[open]));
  }
  async readOlder(bot: string) {
    const chat = this.v.chats[bot];
    if (!chat?.more || !chat.items.length || this.v.older[bot] === "going") return;
    const { [bot]: _was, ...rest } = this.v.older;
    this.set({ older: { ...rest, [bot]: "going" } });
    const r = await ask<PhoneChat>(this.env.get, `chat?bot=${encodeURIComponent(bot)}&before=${encodeURIComponent(chat.items[0].id)}`, { ms: READ_MS });
    if (r.is === "stranger") return this.out();
    const ok = r.is === "ok" && Array.isArray(r.body?.items);
    const now = this.v.chats[bot];
    // Read anew meanwhile, it can begin somewhere else.
    if (ok && now && now.items[0]?.id === chat.items[0].id) this.change(bot, withOlder(now, r.body));
    const { [bot]: _went, ...left } = this.v.older;
    this.set({ older: ok ? left : { ...left, [bot]: "failed" } });
  }

  /** `card`: the question that was on the screen as this was written, which it answers. */
  send(bot: string, text: string, card?: string) {
    this.set({ out: put(this.v.out, { id: this.env.id(), bot, text, at: this.env.now(), is: "waits", ...(card ? { card } : {}) }) });
    void this.flush();
  }
  sendAgain(id: string) {
    this.set({ out: again(this.v.out, id) });
    void this.flush();
  }
  takeOut(id: string) {
    this.set({ out: drop(this.v.out, id) });
  }
  /** Sends what waits, a bot's in their order. Nothing is tried while there is no way in: it goes as soon as there is one. */
  private async flush(): Promise<void> {
    for (let o; this.v.at === "in" && this.downAt === undefined && this.env.online() && (o = next(this.v.out)); ) {
      const { id, bot, text, card } = o;
      this.set({ out: going(this.v.out, id) });
      const r = await this.do({ do: "send", bot, id, text, ...(card ? { card } : {}) });
      const came: Came = r.is === "ok" ? (r.body.ok ? { is: "ok" } : { is: "no", why: r.body.message }) : r.is === "refused" && !r.soon ? { is: "no", ...(r.why ? { why: r.why } : {}) } : r.is === "gone" ? { is: "lost" } : { is: "clean" };
      this.set({ out: after(this.v.out, id, came) });
      if (came.is === "lost") void this.readChat(bot);
      if (came.is !== "clean") continue;
      // Told to wait: the next try is a little later, whether or not the way goes down and comes back.
      clearTimeout(this.lateFlush);
      this.lateFlush = setTimeout(() => void this.flush(), this.env.pause?.(2) ?? 5_000);
      return;
    }
  }

  /** A press on a card. It settles as the door says what became of the card; a press nobody answered is looked at, and never made again by itself. */
  async press(item: string, d: PhoneDo) {
    if (this.v.presses[item]?.is === "going") return;
    this.pressed(item, { is: "going" });
    const r = await this.do(d);
    if (!this.v.presses[item]) return;
    if (r.is === "ok" && r.body.ok) return void setTimeout(() => this.v.presses[item]?.is === "going" && void this.readChat(d.bot).then(() => this.v.presses[item]?.is === "going" && this.pressed(item, undefined)), TOLD_MS);
    if (r.is === "ok" && !r.body.ok && r.body.why === "over") {
      this.set({ elsewhere: { ...this.v.elsewhere, [item]: true } });
      this.pressed(item, undefined);
      return void this.readChat(d.bot);
    }
    this.pressed(item, r.is === "ok" ? { is: "no", ...(r.body.ok ? {} : { why: r.body.message }) } : r.is === "refused" && !r.soon ? { is: "no", ...(r.why ? { why: r.why } : {}) } : r.is === "gone" ? { is: "lost" } : { is: "clean" });
    if (r.is === "gone") await this.readChat(d.bot);
  }
  private pressed(item: string, p: Press | undefined) {
    const { [item]: _was, ...rest } = this.v.presses;
    this.set({ presses: p ? { ...rest, [item]: p } : rest });
  }
  private async do(d: PhoneDo): Promise<Said<PhoneDone>> {
    const r = await ask<PhoneDone>(this.env.get, "do", { body: d, ms: DO_MS });
    if (r.is === "stranger") this.out();
    return r;
  }
  /** Stops the turn that was going as the button was drawn: one that began since goes on. */
  stop(bot: string, turn?: number) {
    void this.press(stopKey(bot), { do: "stop", bot, ...(turn === undefined ? {} : { turn }) }).then(() => this.pressed(stopKey(bot), undefined));
  }
}

/** Stop is a press as one on a card is, by a name no card has. */
export const stopKey = (bot: string) => `${bot}/stop`;
/** What a card asks, so a customer's ask that became another one is a new card. */
const cardKey = (i: PhoneItem) => (i.kind === "customer" ? `${i.key} ${i.v}` : i.id);
const good = (s: PhoneState | undefined): s is PhoneState => Boolean(s) && Array.isArray(s!.bots) && typeof s!.seq === "number";
