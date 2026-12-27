/*
  How the Browser (Browser.tsx) asks the page in its frame for what an agent wants of it: a read, a click, a key. The page's own
  script (the probe, engine/src/proxy.ts) hears a message and answers with one, and a message sent to a frame that has no page in
  it yet is lost without a word. An agent's first browser_read often opens the Browser itself: it asked before there was a frame,
  waited out eight seconds over a page that stood there after one, and was told that a file's dev server was down.

  So nothing is asked before the page has spoken (`ready`). One that is on its way is waited for; an empty Browser, or a server
  that isn't up, says so at once. A page that loaded without a word is loaded again, once, at an address asked for afresh, since an
  engine that started again serves from other ports; one that had spoken and went on to another site is left where it is, as the
  person may be signing in there. A read is asked again of the page that took the first one's place.

  A click, words, a key or a login are asked once and never again (LOOKS says what may be). The page says when it takes one up
  (`took`), and leaves alone one that was asked too long ago, so whether it was done is known: an agent told "it didn't answer" would do
  it a second time. Where it isn't known the agent hears that. What a page says of itself is only its word: a script of its own can send
  these messages too, so nothing here waits or asks again without an end on its account.

  What is said here only an agent reads, in English whatever the window speaks. No DOM here, so node can test it
  (engine/test/browser-page.test.ts).
*/

/** What stands for a frame here: the element itself, a new one each time a page is opened. */
export type Frame = object;

/** What the Browser shows, as it was last drawn. */
export type Stand = {
  /** Counted up each time a page is opened in it. */
  turn: number;
  /** Its servers and the folder's pages have been looked for: until then it may yet open a page by itself. */
  looked: boolean;
  /** The address, as its bar has it; null with no page open. */
  at: string | null;
  /** A page of the session's folder: it has no server. */
  file: boolean;
  /** Why the engine couldn't open the address. */
  failed: string | null;
  /** The page's launch.json server, while it isn't up: then there is a note in the page's place. */
  down: { name: string; starting: boolean } | null;
  frame: Frame | null;
};

export type Heard = { ok: boolean; value?: unknown; error?: string };
type Ask = { again: (() => void) | null; left: number; took: boolean; /** What an agent is told when it isn't known whether it was done. */ doubt: string; done: (r: Heard) => void; no: (why: string) => void };

/** What only looks at the page, and so may be asked of it a second time. Anything else is done once. */
const LOOKS: ReadonlySet<string> = new Set(["read", "shown", "form"]);
/** How often a look is asked again of a page that took the first one's place: one that keeps loading again never answers. */
export const AGAIN_MAX = 5;

/** How long a page may be loaded without a word before it is taken to have none of our script in it. */
export const SILENT_MS = 1000;
/** How long a page that speaks is waited for to finish loading, when that wasn't what was asked: one that never does costs this once. */
export const WHOLE_MS = 3000;
/** Its first drawing, after a load that was waited for. */
export const SETTLE_MS = 400;
/** How long a page has to take up a click, words or a key; it leaves a later one alone (proxy.ts). */
export const TAKE_MS = 8000;

export const NO_PAGE = "No page is open in the Browser. Open one with browser_open: localhost:<port>/<path>, or an HTML file in this session's folder.";
const again = "Wait a moment, then browser_read.";
/** Why there is nothing to ask, when waiting wouldn't change it. */
export function nothing(s: Stand): string | null {
  if (s.at === null) return NO_PAGE;
  if (s.down) return s.down.starting ? null : `${s.at} isn't up: its dev server ${s.down.name} has stopped. server_start with the name ${s.down.name} runs it and opens the page; server_logs says why it stopped.`;
  return s.failed ? `The Browser couldn't open ${s.at}: ${s.failed}` : null;
}
/** A page that was waited for and still isn't there. */
export const late = (s: Stand) =>
  s.at === null ? NO_PAGE : s.down ? `${s.at} isn't up yet: its dev server ${s.down.name} is still starting. ${again} server_logs has what it prints.` : s.file ? `${s.at} is still loading. ${again}` : `${s.at} is still loading: its dev server hasn't sent the page yet, and may be building it. ${again}`;
export const busy = (s: Stand) => `${s.at ?? "The page"} is open, but its own scripts keep it too busy to answer (a long loop, or a scene that is heavy to draw).`;
export const away = (s: Stand) => `The Browser went on from ${s.at ?? "the page"} to a page Liner Code can't read or work, on another site. browser_open brings the app's page back.`;
export const silent = (s: Stand) => `${s.at ?? "The page"} loaded, but without the script Liner Code reads a page by, a second time too: it may send you on to another site, or be in an encoding that isn't read here. browser_screenshot may still show it; your shell can fetch it.`;
/** The Browser was put away: its page went with it. */
export const CLOSED = "The Browser was closed, and its page with it. browser_open opens the page again.";
const loops = (s: Stand) => `${s.at ?? "The page"} keeps loading again before it can answer. If its own code does that, that is what to fix; else wait a moment, then browser_read.`;
const UNKNOWN = "It isn't known whether it was done before that: look with browser_read before you do it again.";
const NOT_DONE = "Nothing was done on it, and nothing will be: once browser_read answers, do it again.";
const DONE = "It was done, so don't do it again.";
/** Why the page can't be told of after something was done in it: it was done all the same. */
export const doneAnyway = (op: string, why: string) => `${op === "click" ? "Clicked" : op === "type" ? "Typed" : "Pressed"}, so don't do it again. ${why}`;

type Wait = {
  /** When to give up, as Date.now() has it. */
  by: number;
  /** Only a page opened after this turn, in another frame than this one. */
  past?: { turn: number; frame: Frame | null };
  /** How long to wait for it to finish loading once it speaks. */
  whole?: number;
  /** For a picture: a page that says nothing can still be looked at. */
  sight?: boolean;
};

export class PageTalk {
  private stand: () => Stand;
  private post: (message: Record<string, unknown>, to: string) => void;
  /** Loads the page again at an address asked for afresh: always when `anyway`, else only when the address is another one now. False when it left it. */
  private reload: (anyway: boolean) => Promise<boolean>;
  /** The page that spoke last: its frame, its name for itself (new with each load) and when it began to. */
  private spoke: { frame: Frame; doc?: string; at: number } | null = null;
  /** The last page that finished loading, and its name if it had spoken. */
  private ended: { frame: Frame; doc?: string; at: number } | null = null;
  /** Frames a page has spoken from. */
  private known = new WeakSet<Frame>();
  private waits = new Set<() => void>();
  private asks = new Map<string, Ask>();
  private shut = false;

  constructor(stand: () => Stand, post: (message: Record<string, unknown>, to: string) => void, reload: (anyway: boolean) => Promise<boolean>) {
    this.stand = stand;
    this.post = post;
    this.reload = reload;
  }

  /** Whether the page in this frame has our script in it. */
  speaks(frame: Frame | null) {
    return frame !== null && this.spoke?.frame === frame;
  }

  /** The page in the frame said something. */
  heard(frame: Frame, doc?: string) {
    if (this.spoke?.frame === frame && (doc === undefined || this.spoke.doc === doc)) return;
    // The load was told of before the page's first words: they are that page's.
    if (this.ended?.frame === frame && this.ended.doc === undefined && !this.spoke) this.ended.doc = doc;
    this.spoke = { frame, doc, at: Date.now() };
    this.known.add(frame);
    // Another page stands there now, and the one before took what it was asked with it.
    for (const a of [...this.asks.values()]) {
      if (a.took) a.done({ ok: true });
      else if (!a.again) a.no(`Another page loaded in the Browser just then.${a.doubt}`);
      else if (a.left-- > 0) a.again();
      else a.no(loops(this.stand()));
    }
    this.stir();
  }

  /** The Browser is on screen, or kept out of sight: `false` once it was put away, when whoever waits hears so at once. */
  open(on: boolean) {
    this.shut = !on;
    if (on) return;
    for (const a of [...this.asks.values()]) a.no(a.again ? CLOSED : a.took ? `${CLOSED} ${DONE}` : `${CLOSED}${a.doubt}`);
    this.stir();
  }

  /** The frame's page finished loading. One that hadn't spoken by then may have nothing to say it with: the Browser says hello to it after this. */
  loaded(frame: Frame) {
    const before = this.ended?.frame === frame ? this.ended.doc : undefined;
    if (this.spoke && (this.spoke.frame !== frame || this.spoke.doc === before)) this.spoke = null;
    this.ended = { frame, doc: this.spoke?.doc, at: Date.now() };
    this.stir();
  }

  took(reqId: string) {
    const a = this.asks.get(reqId);
    if (a) a.took = true;
  }

  answered(reqId: string, r: Heard) {
    this.asks.get(reqId)?.done(r);
  }

  /** Something the Browser shows changed: whoever waits looks again. */
  stir() {
    for (const f of [...this.waits]) f();
  }
  /** Until something changes, or that long. */
  private next(ms: number) {
    return new Promise<void>((resolve) => {
      const go = () => (clearTimeout(t), this.waits.delete(go), resolve());
      const t = setTimeout(go, Math.max(0, ms));
      this.waits.add(go);
    });
  }

  /** Waits for a page that hears us, and says in plain words why there is none. At once when one stands there already. */
  async ready({ by, past, whole = WHOLE_MS, sight }: Wait): Promise<void> {
    let waited = false;
    let tried = false;
    for (;;) {
      if (this.shut) throw new Error(CLOSED);
      const s = this.stand();
      const now = Date.now();
      // Until the page just opened is drawn, what the Browser shows is still the one before. And a dev server's page kept from last
      // time gives way to another when its server is gone, which only the look at the servers tells.
      const drawn = past ? s.turn > past.turn : s.looked || s.file;
      const frame = drawn && s.frame !== past?.frame ? s.frame : null;
      const whenLoaded = frame && this.ended?.frame === frame ? this.ended.at : null;
      let ms = by - now;
      if (frame && this.spoke?.frame === frame) {
        const left = whenLoaded === null ? this.spoke.at + whole - now : 0;
        if (left <= 0 || ms <= 0) {
          if (waited) await new Promise((r) => setTimeout(r, SETTLE_MS));
          return;
        }
        ms = Math.min(ms, left);
      } else if (frame && whenLoaded !== null) {
        const left = whenLoaded + SILENT_MS - now;
        if (left <= 0) {
          if (!tried) {
            tried = true;
            past = { turn: s.turn, frame };
            if (await this.reload(!this.known.has(frame))) continue;
            if (sight) return;
            throw new Error(away(s));
          }
          if (sight) return;
          throw new Error(silent(s));
        }
        ms = Math.min(ms, left);
      } else if (drawn && !frame) {
        const no = nothing(s);
        if (no) throw new Error(no);
      }
      if (by - now <= 0) throw new Error(late(s));
      await this.next(ms);
      waited = true;
    }
  }

  /**
    Does something in the page and then tells of it as it stands: `shown` with the page's answer, for the pointer to follow, then `read`.
    Done by then: a page that can't be read after it (it led to another site, say) mustn't have the agent do it a second time.
  */
  async does<T>(op: string, extra: Record<string, unknown>, by: number, shown: (answer: unknown) => Promise<void>, read: () => Promise<T>): Promise<T> {
    await shown(await this.ask(op, extra, by));
    return read().catch((e: unknown) => {
      throw new Error(doneAnyway(op, e instanceof Error ? e.message : String(e)));
    });
  }

  /**
    Asks the page. What only looks (LOOKS) is asked again of the page that takes this one's place, and waited for until `by`; anything
    else once, and it is done, or known not to have been, or said not to be known.
  */
  ask(op: string, extra: Record<string, unknown>, by: number, to = "*"): Promise<unknown> {
    const once = !LOOKS.has(op);
    return new Promise<unknown>((resolve, reject) => {
      if (this.shut) return reject(new Error(CLOSED));
      const reqId = Math.random().toString(36).slice(2);
      const until = Math.min(by, Date.now() + TAKE_MS);
      const send = () => this.post({ ...extra, __linerCmd: "agent", op, reqId, ...(once ? { until } : {}) }, to);
      const over = () => (clearTimeout(timer), this.asks.delete(reqId));
      const ask: Ask = {
        again: once ? null : send,
        left: AGAIN_MAX,
        took: false,
        // Of a login the engine knows whether the page fetched it, and says so itself (vault-login.ts).
        doubt: op === "fill" ? "" : ` ${UNKNOWN}`,
        done: (r) => (over(), r.ok ? resolve(r.value) : reject(new Error(r.error))),
        no: (why) => (over(), reject(new Error(why))),
      };
      const quiet = () => {
        const s = this.stand();
        const why = this.speaks(s.frame) ? busy(s) : this.ended?.frame === s.frame ? away(s) : late(s);
        if (!once) return ask.no(this.speaks(s.frame) ? `${why} ${again} If it stays so, that is what to fix.` : why);
        if (!ask.took) return ask.no(`${why} ${NOT_DONE}`);
        if (Date.now() < by) return void (timer = setTimeout(quiet, by - Date.now()));
        ask.no(`${why} ${DONE}`);
      };
      // A second more than the page has to take it up in: its word that it did may still be on its way.
      let timer = setTimeout(quiet, once ? until + 1000 - Date.now() : Math.max(0, by - Date.now()));
      this.asks.set(reqId, ask);
      send();
    });
  }
}
