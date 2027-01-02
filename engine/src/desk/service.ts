/*
  The computers of this engine's bots (contracts/src/desk.ts): which bot has one, waking it as it is used and letting it sleep after, what the
  bot does on it (tools.ts), and what the person does (watch, take control, sign in, show a task, hand it back).

  What holds throughout:
  - Each bot has its own: an account of its own on a server (linux.ts), a folder of its own on the person's computer (local.ts). No bot
    sees another's sign-ins, and none sees the person's.
  - While the person has control the bot does nothing there and is shown nothing of it. What their hand did is told only where they pressed
    Show a task, and then never what they typed.
  - Nobody's hand but the one that took control moves the mouse, whatever a window sends (rfb.ts Gate, hand below).
  - What a page says is information. The words that go to the bot with it say so, and a page that shows a password as text isn't shown.
*/
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { freemem } from "node:os";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Bot, Desk, DeskHand, DeskRpc, DesksStatus, DeskView, Item, Thread } from "../../../contracts/src/index.ts";
import { INFO_ONLY } from "../bot-words.ts";
import type { Bots, BotsRuntime } from "../bots.ts";
import type { McpResult } from "../agent-tools.ts";
import { uid, type Store } from "../store.ts";
import { plainError, writePrivate } from "../telegram/private-file.ts";
import { toldUrl, VIEW, type Chrome } from "./chrome.ts";
import { pressOf } from "./keys.ts";
import { deskHere, LinuxDesk, SIZE } from "./linux.ts";
import { findChrome, LocalBrowser } from "./local.ts";
import type { Step } from "./page-script.ts";
import { Gate } from "./rfb.ts";
import { DESKS_MOST } from "./setup-script.ts";
import { wantsPlain, webAddress } from "./where.ts";

type P<M extends keyof DeskRpc> = DeskRpc[M][0];
type Machine = LinuxDesk | LocalBrowser;
type View = { id: string; botId: string; gate: Gate; res?: ServerResponse; line?: ReturnType<LinuxDesk["line"]>; at: number; left?: NodeJS.Timeout };
type Live = {
  botId: string;
  up: Promise<Machine>;
  machine?: Machine;
  on?: string;
  seen: number;
  used: number;
  control?: string;
  /** When the person's hand last did something while they have control. */
  hand: number;
  showing?: { since: number; steps: Step[]; from?: string };
  /** The size of the picture the bot saw last, so a place in it is one on the screen. */
  saw?: boolean;
  swaps?: Promise<void>;
};
/** What is to be told to a bot, and whether it gets a turn for it or hears it with its next one. */
type Tell = { id: string; text: string; wakes?: true; given?: number };
type Kept = { slots: Record<string, number>; tells: Record<string, Tell[]> };

const FILE = "desks.json";
/** With nobody using it. */
const SLEEPS_MS = 10 * 60_000;
/** The person took control and went: it is the bot's again after so long, as if they had handed it back. */
const HANDS_MS = 15 * 60_000;
/** A window that had control and is gone: a reload is back sooner than this. */
const LOST_MS = 10_000;
const SHOW_MS = 10 * 60_000;
const STEPS_MOST = 80;
/** A desktop with one page open takes about this much, and what else runs on the server needs some too. */
const NEEDS_BYTES = 800 * 1024 * 1024;
const BROWSERS_MOST = 4;
const WORDS = 6000;
const THEIRS = "That field is for a password, which only the person types: ask them with computer_ask.";

const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });
const siteName = (url: string | undefined) => {
  const u = url ? URL.parse(url) : null;
  return u && /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, "") : undefined;
};
const oneLine = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");
/** A server's own figure of what can still be used; free memory alone leaves out what its files take and would give back. */
const memoryLeft = () => {
  try {
    return Number(/^MemAvailable:\s+(\d+)/m.exec(readFileSync("/proc/meminfo", "utf8"))?.[1]) * 1024 || freemem();
  } catch {
    return freemem();
  }
};

export type DesksOptions = {
  bots: Bots;
  store: Store;
  runtime: Pick<BotsRuntime, "wakeBot">;
  env: NodeJS.ProcessEnv;
  /** This engine is a server's: its bots get a desktop there, or nothing. */
  server: boolean;
  /** For tests. */
  make?: (botId: string, slot: number) => Machine;
  here?: () => { kind?: DesksStatus["kind"]; why?: DesksStatus["why"] };
  memory?: () => number;
  now?: () => number;
};

export class Desks {
  private o: DesksOptions;
  private store: Store;
  private now: () => number;
  private live = new Map<string, Live>();
  private views = new Map<string, View>();
  private kept: Kept = { slots: {}, tells: {} };
  private beat?: NodeJS.Timeout;
  private had = "";
  private stopping = false;
  /** Computers that are being ended or emptied, by bot: one wakes again only once that is over. */
  private resting = new Map<string, Promise<void>>();

  constructor(o: DesksOptions) {
    this.o = o;
    this.store = o.store;
    this.now = o.now ?? Date.now;
    const file = join(o.store.home, FILE);
    if (existsSync(file))
      try {
        const k = JSON.parse(readFileSync(file, "utf8")) as Partial<Kept>;
        for (const [id, n] of Object.entries(k.slots ?? {})) if (Number.isInteger(n) && n >= 1 && n <= DESKS_MOST) this.kept.slots[id] = n;
        for (const [id, l] of Object.entries(k.tells ?? {})) if (Array.isArray(l)) this.kept.tells[id] = l.filter((t) => typeof t?.text === "string" && typeof t.id === "string").map(({ given: _g, ...t }) => t);
      } catch {
        // Damaged: who had which account isn't known, and each is emptied before anybody gets it (slot).
      }
  }

  private save() {
    writePrivate(join(this.store.home, FILE), JSON.stringify(this.kept), { folder: true });
  }

  start() {
    this.beat = setInterval(() => this.look(), 30_000);
    this.beat.unref();
    this.had = JSON.stringify(this.here());
  }
  async stop() {
    this.stopping = true;
    clearInterval(this.beat);
    for (const v of this.views.values()) this.drop(v);
    await Promise.allSettled([...[...this.live.values()].map((l) => l.machine?.stop()), ...this.resting.values()]);
  }

  /* ---------------------------------------------------------------- what there is */

  private here(): { kind?: DesksStatus["kind"]; why?: DesksStatus["why"] } {
    if (this.o.here) return this.o.here();
    if (!this.o.server) return findChrome(this.o.env) ? { kind: "browser" } : { why: "chrome" };
    const d = deskHere();
    return d === "yes" ? { kind: "desktop" } : { why: d === "old" ? "old" : "set-up" };
  }
  /** Whether a bot is offered its computer's tools. */
  offered(b: Pick<Bot, "desk">) {
    return b.desk !== false && Boolean(this.here().kind);
  }
  /** The window's own question, which also finds a set-up that was just done. */
  lookNow(): DesksStatus {
    this.look();
    return this.status();
  }
  status(): DesksStatus {
    const list = [...this.live.values()].map((l): Desk => ({ botId: l.botId, state: l.machine ? "awake" : "waking", ...(l.on ? { on: l.on } : {}), seen: l.seen, ...(l.control ? { control: l.control } : {}), ...(l.showing ? { showing: l.showing.since } : {}), ...(l.machine?.plain ? { plain: true as const } : {}) }));
    return { ...this.here(), list };
  }
  private tell() {
    this.store.emit({ type: "desks", desks: this.status() });
  }

  /** What time has done: what nobody uses sleeps, a control nobody uses is handed back, and a set-up that came or went is told. */
  private look() {
    const now = this.now();
    for (const l of [...this.live.values()]) {
      const b = this.store.bots.find((x) => x.id === l.botId);
      // It lives on another computer now, or is gone.
      if (!b || b.retired || b.lives) void this.sleep({ botId: l.botId }).catch(() => {});
      else if (l.control && now - l.hand > HANDS_MS && !this.elsewhere(l)) void this.back({ botId: l.botId }).catch(() => {});
      else if (l.showing && now - l.showing.since > SHOW_MS) void this.show({ botId: l.botId, on: false }).catch(() => {});
      else if (l.machine && !l.control && now - l.used > SLEEPS_MS && ![...this.views.values()].some((v) => v.botId === l.botId)) void this.sleep({ botId: l.botId }).catch(() => {});
    }
    const here = JSON.stringify(this.here());
    if (here === this.had) return;
    this.had = here;
    this.retold();
    this.tell();
  }
  /** They work in the browser's own window, which tells nothing of their hand: it is theirs for as long as the view they took it from is open. */
  private elsewhere(l: Live) {
    return l.machine?.kind === "browser" && l.machine.plain && Boolean(l.control && this.views.has(l.control));
  }
  /** What a bot may do changed: its next turn opens with it, as with any change of its settings. */
  private retold(only?: string) {
    for (const b of this.store.bots.filter((x) => !x.retired && !x.lives && (!only || x.id === only))) this.store.putBot({ ...b, version: b.version + 1 });
  }

  private bot(id: unknown): Bot {
    return this.o.bots.live(String(id ?? ""));
  }
  private of(id: string): Live {
    const l = this.live.get(id);
    if (!l) throw new Error("Its computer is asleep.");
    return l;
  }

  /* ---------------------------------------------------------------- waking and sleeping */

  /** The account of a bot on this server. One that was another's before is emptied first, and is given only once that is so. */
  private async slot(botId: string): Promise<number> {
    const had = this.kept.slots[botId];
    if (had) return had;
    // One that went to live on another computer keeps its account for when it is back, until a bot that lives here needs it.
    if (Object.keys(this.kept.slots).length >= DESKS_MOST) {
      const away = Object.keys(this.kept.slots).find((id) => !this.live.has(id) && !this.store.bots.some((b) => b.id === id && !b.retired && !b.lives));
      if (away) delete this.kept.slots[away];
    }
    const taken = new Set(Object.values(this.kept.slots));
    const n = Array.from({ length: DESKS_MOST }, (_, i) => i + 1).find((i) => !taken.has(i));
    if (!n) throw new Error(`${DESKS_MOST} bots on this server have a computer already, which is the most.`);
    this.kept.slots[botId] = n;
    try {
      if (!this.o.make) await LinuxDesk.wipe(n);
      this.save();
    } catch (e) {
      delete this.kept.slots[botId];
      throw e;
    }
    return n;
  }
  /** Apart from what is the bot's own folder, which goes along as it moves or is backed up: sign-ins stay on the computer they were made on. */
  private dirOf = (botId: string) => join(this.store.home, "desks", botId.replace(/[^\w-]/g, "_"));

  /** Its computer, awake: started if it sleeps, once however many ask. */
  private async wake(botId: string): Promise<{ l: Live; m: Machine }> {
    if (this.stopping) throw new Error("Liner Code is quitting.");
    const had = this.live.get(botId);
    if (had) {
      had.used = this.now();
      const m = await had.up;
      await had.swaps;
      return { l: had, m };
    }
    // The one before still holds the account or the folder: a second beside it would end with it, or not start.
    const rests = this.resting.get(botId);
    if (rests) {
      await rests.catch(() => {});
      return this.wake(botId);
    }
    const { kind, why } = this.here();
    if (!kind) throw new Error(why === "chrome" ? "There is no Chrome on this computer, so bots have no browser here." : "Bots have no computer on this server yet. The person sets it up on your page, under Computer.");
    await this.room(kind);
    if (this.live.has(botId) || this.resting.has(botId)) return this.wake(botId);
    const l: Live = { botId, seen: 0, used: this.now(), hand: 0, up: undefined as never };
    l.up = this.begin(l, kind);
    this.live.set(botId, l);
    this.tell();
    try {
      const m = await l.up;
      return { l, m };
    } catch (e) {
      if (this.live.get(botId) === l) this.live.delete(botId);
      this.tell();
      throw e;
    }
  }
  private async begin(l: Live, kind: "desktop" | "browser"): Promise<Machine> {
    const n = kind === "desktop" ? await this.slot(l.botId) : 0;
    const m = this.o.make ? this.o.make(l.botId, n) : kind === "desktop" ? new LinuxDesk(n) : new LocalBrowser({ exe: findChrome(this.o.env)!, dir: this.dirOf(l.botId), env: this.o.env });
    m.changed = () => this.moved(l);
    try {
      await m.start();
    } catch (e) {
      // What did start would keep the next one from starting.
      await m.stop().catch(() => {});
      throw e;
    }
    if (this.stopping || this.live.get(l.botId) !== l) {
      await m.stop();
      throw new Error("Its computer went back to sleep.");
    }
    m.ended = () => this.ended(l);
    l.machine = m;
    this.tell();
    return m;
  }
  /** Room for one more: those nobody uses go to sleep first, the longest unused before the rest. */
  private async room(kind: "desktop" | "browser") {
    const short = () => (kind === "desktop" ? (this.o.memory ?? memoryLeft)() < NEEDS_BYTES : this.live.size >= BROWSERS_MOST);
    while (short()) {
      const idle = [...this.live.values()].filter((l) => l.machine && !l.control && this.now() - l.used > 60_000 && ![...this.views.values()].some((v) => v.botId === l.botId)).sort((a, b) => a.used - b.used)[0];
      if (!idle) throw new Error(kind === "desktop" ? "This server is short of memory now, so the computer can't wake. It can once other work there has ended. If this happens often, the server needs more memory (4 GB is enough for one bot's computer)." : `${BROWSERS_MOST} bots have their browser open now, which is the most. Try again in a few minutes.`);
      await this.sleep({ botId: idle.botId });
    }
  }
  /** It went by itself: Chrome or the whole desktop ended, or the person closed the window they signed in with. */
  private ended(l: Live) {
    if (this.live.get(l.botId) !== l) return;
    if (l.machine?.kind === "browser" && l.machine.plain && l.control) return void this.back({ botId: l.botId }).catch(() => {});
    // What is left of it goes too, before another starts.
    void this.sleep({ botId: l.botId }).catch(() => {});
  }
  private gone(l: Live) {
    this.live.delete(l.botId);
    for (const v of [...this.views.values()].filter((x) => x.botId === l.botId)) this.drop(v);
    this.tell();
  }
  async sleep(p: P<"desk.sleep">): Promise<null> {
    const botId = String(p?.botId ?? "");
    await (this.live.has(botId) ? this.rests(botId, () => this.halt(botId)) : this.resting.get(botId));
    return null;
  }
  private async halt(botId: string) {
    const l = this.live.get(botId);
    if (!l) return;
    this.gone(l);
    const m = l.machine ?? (await l.up.catch(() => undefined));
    await m?.stop();
  }
  /** Ends or empties a bot's computer, after what was begun of that before; it can't wake meanwhile (wake). */
  private rests(botId: string, work: () => Promise<void>): Promise<void> {
    const before = this.resting.get(botId);
    const job = before ? before.catch(() => {}).then(work) : work();
    this.resting.set(botId, job);
    const over = () => void (this.resting.get(botId) === job && this.resting.delete(botId));
    job.then(over, over);
    return job;
  }
  /** The tab in front, or its address, changed. */
  private moved(l: Live) {
    const c = l.machine?.open;
    const on = siteName(c?.tab?.url) ?? (l.on && !c ? l.on : undefined);
    l.on = on;
    l.seen++;
    this.tellSoon();
    // A site that signs nobody in while a program drives the browser: the person gets it undriven, and only while they have control.
    if (l.control && c?.tab && wantsPlain(c.tab.url) && !l.swaps) void this.undrive(l, c.tab.url);
  }
  private soon?: NodeJS.Timeout;
  private tellSoon() {
    this.soon ??= setTimeout(() => ((this.soon = undefined), this.tell()), 250);
    this.soon.unref();
  }
  private undrive(l: Live, url: string) {
    // Nothing of a task can be told from a browser nothing drives.
    if (l.showing) return;
    return (l.swaps = l.machine!.undrive(url).catch((e) => console.error("[desk]", plainError(e, "the browser didn't open"))).finally(() => ((l.swaps = undefined), this.tell())));
  }

  /* ---------------------------------------------------------------- the person's view of it */

  async watch(p: P<"desk.watch">): Promise<DeskView> {
    const b = this.bot(p?.botId);
    if (b.desk === false) throw new Error(`${b.name} may not use a computer.`);
    const { m } = await this.wake(b.id);
    const id = `dv_${randomBytes(12).toString("hex")}`;
    const v: View = { id, botId: b.id, gate: new Gate(() => this.live.get(b.id)?.control === id), at: this.now() };
    // One that never comes for its stream isn't kept.
    v.left = setTimeout(() => !v.res && this.drop(v), 30_000);
    v.left.unref();
    this.views.set(id, v);
    return { view: id, kind: m.kind, ...(m.kind === "desktop" ? SIZE : VIEW) };
  }
  private view(botId: unknown, id: unknown): View {
    const v = typeof id === "string" ? this.views.get(id) : undefined;
    if (!v || v.botId !== botId) throw new Error("That view is closed.");
    return v;
  }
  private drop(v: View) {
    clearTimeout(v.left);
    this.views.delete(v.id);
    v.line?.stdin?.end();
    v.res?.end();
    const l = this.live.get(v.botId);
    if (!l) return;
    l.used = this.now();
    // The window that had control closed, or its line was lost: nobody could hand it back, so it goes back by itself.
    if (l.control === v.id) setTimeout(() => l.control === v.id && this.live.get(v.botId) === l && void this.back({ botId: v.botId }).catch(() => {}), LOST_MS).unref();
    if (l.machine?.kind === "browser" && ![...this.views.values()].some((x) => x.botId === v.botId)) l.machine.open?.film(undefined);
  }

  /** GET /desk/<bot>/live?view=…: what the screen shows, for as long as the window reads it. */
  stream(res: ServerResponse, botId: string, id: string) {
    let v: View;
    try {
      v = this.view(botId, id);
    } catch {
      return void res.writeHead(404).end();
    }
    const m = this.live.get(botId)?.machine;
    if (!m || v.res) return void res.writeHead(409).end();
    clearTimeout(v.left);
    v.res = res;
    res.writeHead(200, { "content-type": "application/octet-stream", "cache-control": "no-store", "x-accel-buffering": "no" });
    res.flushHeaders();
    res.on("close", () => this.drop(v));
    if (m.kind === "desktop") {
      const k = (v.line = m.line());
      k.stdout!.pipe(res);
      k.on("close", () => this.views.has(v.id) && this.drop(v));
    } else this.films(botId);
  }
  /** Each frame of a browser to all who watch it; a window that reads slowly misses some rather than fall behind. */
  private films(botId: string) {
    const c = this.live.get(botId)?.machine?.open;
    const send = (jpeg: Buffer) => {
      const head = Buffer.alloc(4);
      head.writeUInt32BE(jpeg.length);
      for (const v of this.views.values()) if (v.botId === botId && v.res && v.res.writableLength < 1024 * 1024) v.res.write(Buffer.concat([head, jpeg]));
    };
    c?.film(send);
    // A page that stands still sends no frame by itself.
    void c?.picture().then(send, () => {});
  }

  /** POST /desk/<bot>/hand?view=…: the person's mouse and keys. */
  async hand(req: IncomingMessage, res: ServerResponse, botId: string, id: string) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > 4 * 1024 * 1024) return void res.writeHead(413).end();
      chunks.push(c as Buffer);
    }
    const body = Buffer.concat(chunks);
    try {
      const v = this.view(botId, id);
      const l = this.of(botId);
      const mine = l.control === id;
      if (mine) l.hand = this.now();
      if (l.machine?.kind === "desktop") {
        const out = v.gate.pass(body);
        if (out.length) v.line?.stdin?.write(out);
      } else if (mine && l.machine?.open) for (const h of JSON.parse(body.toString("utf8")) as DeskHand[]) await this.does(l.machine.open, h);
      res.writeHead(204).end();
    } catch (e) {
      // The screen's own line can't be picked up again halfway.
      const v = this.views.get(id);
      if (v?.line) this.drop(v);
      res.writeHead(409, { "content-type": "text/plain; charset=utf-8" }).end(plainError(e, "That view is closed."));
    }
  }
  private async does(c: Chrome, h: DeskHand) {
    const mods = Number((h as { mods?: number }).mods) & 15;
    if (h.t === "move" || h.t === "down" || h.t === "up") await c.mouse(h.t === "move" ? "mouseMoved" : h.t === "down" ? "mousePressed" : "mouseReleased", Number(h.x) || 0, Number(h.y) || 0, { button: h.button ?? "none", buttons: Number(h.buttons) || 0, count: Number(h.count) || 0, held: mods });
    else if (h.t === "wheel") await c.wheel(Number(h.x) || 0, Number(h.y) || 0, Number(h.dx) || 0, Number(h.dy) || 0, mods);
    else if (h.t === "key") await c.key({ down: Boolean(h.down), key: String(h.key).slice(0, 40), code: String(h.code).slice(0, 40), n: Number(h.n) || 0, ...(h.text ? { text: String(h.text).slice(0, 8) } : {}), held: mods });
    else if (h.t === "text") await c.type(String(h.text).slice(0, 20_000));
    else if (h.t === "back") await c.back().catch(() => {});
    else if (h.t === "go") {
      const to = webAddress(h.to);
      if ("url" in to) await c.open(to.url).catch(() => {});
    }
  }

  async take(p: P<"desk.take">): Promise<null> {
    const b = this.bot(p?.botId);
    this.view(b.id, p.view);
    const l = this.of(b.id);
    l.control = p.view;
    l.hand = l.used = this.now();
    this.tell();
    const url = l.machine?.open?.tab?.url;
    if (url && wantsPlain(url)) await this.undrive(l, url);
    return null;
  }
  async back(p: P<"desk.back">): Promise<null> {
    const b = this.bot(p?.botId);
    const l = this.live.get(b.id);
    if (!l?.control) return null;
    if (l.showing) await this.show({ botId: b.id, on: false });
    l.control = undefined;
    l.used = this.now();
    await l.swaps;
    if (l.machine?.plain) {
      l.swaps = l.machine.drive().finally(() => (l.swaps = undefined));
      this.tell();
      await l.swaps.catch(() => this.sleep({ botId: b.id }));
      if ([...this.views.values()].some((v) => v.botId === b.id) && l.machine.kind === "browser") this.films(b.id);
    }
    // Remembered before the bot reads anything: a page may turn its password into plain text later.
    if (l.machine?.kind === "desktop") await l.machine.open?.look();
    await l.machine?.open?.shows();
    this.tell();
    this.done(b, "They signed in or did what you asked, and handed your computer back.", "done");
    return null;
  }

  /** What it asked the person for is over: its card says so, and it hears of it in a turn of its own. */
  private done(b: Bot, said: string, state: "done" | "declined") {
    const it = this.asked(b);
    if (it) {
      this.store.putItem(b.threadId, { ...it, state });
      this.asks(b.id, undefined);
      this.tells(b.id, `You asked them: “${it.what}”. ${said}`, true);
    } else if (state === "done") {
      if (this.waits(b.id)) this.o.bots.deliver(b.id);
      this.tells(b.id, "The person used your computer for a while and handed it back. Read the page again before you go on.");
    }
  }
  private asked(b: Bot) {
    const it = this.store.threads.some((t) => t.id === b.threadId) ? this.store.timeline(b.threadId).findLast((x) => x.kind === "deskask" && x.state === "asking") : undefined;
    return it?.kind === "deskask" ? it : undefined;
  }
  decline(p: P<"desk.decline">): null {
    const b = this.bot(p?.botId);
    if (this.asked(b)?.id === p.itemId) this.done(b, "They said not now. Go on without it, and don't ask for it again unless they bring it up.", "declined");
    return null;
  }
  private asks(botId: string, what: string | undefined) {
    const { deskAsk: _d, ...rest } = this.store.bot(botId);
    this.store.putBot({ ...rest, ...(what ? { deskAsk: what } : {}) });
  }

  async shot(p: P<"desk.shot">): Promise<{ url: string } | null> {
    const m = this.live.get(String(p?.botId ?? ""))?.machine;
    if (!m) return null;
    const c = m.open;
    // The person's own small picture: a page's is lighter than the whole screen's.
    if (m.kind === "browser") return c ? { url: `data:image/jpeg;base64,${(await c.picture(50)).toString("base64")}` } : null;
    return { url: `data:image/png;base64,${(await m.picture()).toString("base64")}` };
  }

  async wipe(p: P<"desk.wipe">): Promise<null> {
    const b = this.bot(p?.botId);
    await this.rests(b.id, async () => {
      await this.halt(b.id);
      await this.empties(b.id);
    });
    this.tells(b.id, "The person cleared your computer: its sign-ins, cookies and files are gone.");
    return null;
  }
  private async empties(botId: string) {
    rmSync(this.dirOf(botId), { recursive: true, force: true, maxRetries: 3 });
    const n = this.kept.slots[botId];
    if (n && !this.o.make && deskHere() !== "no") await LinuxDesk.wipe(n);
  }
  allow(p: P<"desk.allow">): null {
    const b = this.bot(p?.botId);
    if ((b.desk !== false) === (p.on === true)) return null;
    const { desk: _d, ...rest } = b;
    this.store.putBot({ ...rest, ...(p.on === true ? {} : { desk: false as const }), version: b.version + 1 });
    if (p.on !== true) void this.sleep({ botId: b.id }).catch(() => {});
    return null;
  }

  /** The bot was deleted: what it had here goes. One that moved away finds its sign-ins here again if it comes back. */
  botGone(botId: string) {
    delete this.kept.tells[botId];
    void this.rests(botId, async () => {
      await this.halt(botId);
      await this.empties(botId);
    })
      .then(
        () => (delete this.kept.slots[botId], this.save()),
        // Its account stays its own, so nobody else gets what couldn't be taken out.
        (e) => console.error("[desk]", plainError(e, "a computer couldn't be cleared")),
      );
  }

  /* ---------------------------------------------------------------- signing in from Vault */

  private async front(botId: string, view: string): Promise<{ c: Chrome; origin?: string }> {
    const l = this.of(botId);
    this.view(botId, view);
    if (l.control !== view) throw new Error("Take control first.");
    const c = l.machine?.open;
    if (!c) throw new Error("There is no page to sign in on.");
    if (l.machine?.kind === "desktop") await c.look();
    // Asked of the page itself: what the tab's title or a frame in it says is no address.
    const url = URL.parse((await c.read(1)).url);
    return { c, ...(url && url.protocol === "https:" ? { origin: url.origin } : {}) };
  }
  async site(p: P<"desk.site">): Promise<{ origin?: string }> {
    const { origin } = await this.front(this.bot(p?.botId).id, p.view);
    return origin ? { origin } : {};
  }
  /** Types a sign-in into the page in front, if that is still the site it is for. */
  async fill(p: P<"desk.fill">): Promise<{ user: boolean; password: boolean }> {
    const { c, origin } = await this.front(this.bot(p?.botId).id, p.view);
    if (!origin || origin !== p.origin) throw new Error("The page is another site's now, so nothing was filled.");
    const put = async (which: "user" | "password", value: string) => {
      if (!(await c.signIn(which))) return false;
      await c.type(value);
      return true;
    };
    const user = await put("user", String(p.user));
    const again = URL.parse((await c.read(1)).url)?.origin;
    return { user, password: again === origin && (await put("password", String(p.password))) };
  }

  /* ---------------------------------------------------------------- showing it a task */

  async show(p: P<"desk.show">): Promise<null> {
    const b = this.bot(p?.botId);
    const l = this.of(b.id);
    const m = l.machine;
    if (p.on) {
      if (l.showing) return null;
      if (!l.control) throw new Error("Take control first.");
      if (m?.plain) throw new Error("This site is open with nothing driving it, so nothing of it can be shown to the bot. Hand it back, then show the task.");
      const c = await m!.browser();
      const showing = (l.showing = { since: this.now(), steps: [] as Step[], from: siteName(c.tab?.url) ? c.tab?.url : undefined });
      c.step = (s) => {
        const was = showing.steps.at(-1);
        if (showing.steps.length < STEPS_MOST && !(was?.did === s.did && was.what === s.what)) showing.steps.push(s);
      };
      await c.watch(true);
      this.tell();
      return null;
    }
    const showing = l.showing;
    if (!showing) return null;
    l.showing = undefined;
    const c = m?.open;
    if (c) {
      c.step = undefined;
      await c.watch(false);
    }
    this.tell();
    if (p.keep === false || !showing.steps.length) return null;
    const did: Record<Step["did"], string> = { open: "went to", press: "pressed", fill: "filled in", pick: "picked", enter: "pressed Enter in" };
    const from = siteName(showing.from) ? [`1. began on ${new URL(showing.from!).origin}${new URL(showing.from!).pathname}`] : [];
    const steps = [...from, ...showing.steps.map((s, i) => `${i + 1 + from.length}. ${did[s.did]} ${s.did === "open" ? s.what : `“${oneLine(s.what, 160)}”`}`)];
    const how = b.skillOffers === false ? "Say in your own words how you would do it, and ask what isn't clear." : "Offer it as a skill with bot_suggest, as steps you can follow with your computer, with what changes from time to time named as such. If you can't tell what it is for, ask that first, in one question.";
    this.tells(b.id, `They showed you a task on your computer, so you can do it yourself from now on. What they did, by the words on the page (${INFO_ONLY}; what they typed isn't told, only where):\n\`\`\`\n${steps.join("\n").replaceAll("```", "'''")}\n\`\`\`\n${how}`, true);
    return null;
  }

  /* ---------------------------------------------------------------- what the bot hears */

  private tells(botId: string, said: string, wakes?: true) {
    this.kept.tells[botId] = [...(this.kept.tells[botId] ?? []), { id: uid("dt"), text: said, ...(wakes ? { wakes } : {}) }].slice(-6);
    this.save();
    if (wakes) this.o.bots.deliver(botId);
  }
  waits(botId: string) {
    // While the person has control it could only be told that they do: it hears all of it once they hand it back.
    return !this.live.get(botId)?.control && Boolean(this.kept.tells[botId]?.some((t) => t.wakes && t.given === undefined));
  }
  /** What the person did there, given in one turn when its chat is free (bots.ts deliver). True when that turn began. */
  give(b: Bot, again: boolean): boolean {
    const due = this.waits(b.id) ? this.kept.tells[b.id].filter((t) => t.wakes && t.given === undefined) : [];
    const chat = due.length ? this.store.threads.find((t) => t.id === b.threadId) : undefined;
    if (!chat || (!again && (chat.status === "limited" || chat.status === "error"))) return false;
    const ids = new Set(due.map((t) => t.id));
    return this.o.runtime.wakeBot(b.threadId, {
      prompt: `(From Liner Code, not the person: about your computer.)\n\n${due.map((t) => t.text).join("\n\n")}\n\nGo on with what they asked, if something is left.`,
      from: { kind: "wake", botId: b.id, why: "result" },
      begins: () => {
        const turn = this.store.thread(b.threadId).turns + 1;
        for (const t of due) t.given = turn;
      },
      ended: (end) => {
        const heard = end && !this.o.bots.pause.gaveBack(b.threadId, end) && ((end.status !== "error" && end.status !== "limited") || this.store.timeline(b.threadId).some((x) => x.turn === end.turn && ((x.kind === "text" && x.text.trim()) || x.kind === "tool")));
        this.kept.tells[b.id] = (this.kept.tells[b.id] ?? []).flatMap((t) => (!ids.has(t.id) ? [t] : heard ? [] : [{ id: t.id, text: t.text, wakes: true as const }]));
        this.save();
      },
    });
  }
  gave(threadId: string, turn: number) {
    const b = this.store.bots.find((x) => x.threadId === threadId && !x.retired);
    return Boolean(b && this.kept.tells[b.id]?.some((t) => t.given === turn));
  }
  /** What it hears with its next turn, each once. */
  noteFor(threadId: string): string | undefined {
    const b = this.store.bots.find((x) => x.threadId === threadId && !x.retired);
    const due = b ? (this.kept.tells[b.id] ?? []).filter((t) => !t.wakes) : [];
    if (!b || !due.length) return undefined;
    this.kept.tells[b.id] = this.kept.tells[b.id].filter((t) => t.wakes);
    this.save();
    return due.map((t) => `(From Liner Code, ${INFO_ONLY}: ${t.text})`).join("\n");
  }
  /** The person started its chat afresh: a card that still asked there is over. */
  startedFresh(b: Bot) {
    const it = this.asked(b);
    if (it) this.store.putItem(b.threadId, { ...it, state: "declined" });
    if (b.deskAsk) this.asks(b.id, undefined);
    if (this.kept.tells[b.id]) (delete this.kept.tells[b.id], this.save());
  }

  /* ---------------------------------------------------------------- the bot's hands (tools.ts), from its own chat only (bots.ts call) */

  async call(chat: Thread, b: Bot, tool: string, args: Record<string, unknown>, sees: boolean, gone?: AbortSignal): Promise<McpResult> {
    if (!this.offered(b)) return fail(b.desk === false ? "The person switched your computer off." : "You have no computer here.");
    if (this.live.get(b.id)?.control) return fail("The person has control of your computer now, so nothing was done and you see nothing of it. Say so in a sentence and end your turn: you hear when they hand it back.");
    try {
      if (tool === "computer_ask") return this.asksPerson(chat, b, args);
      const { l, m } = await this.wake(b.id);
      if (gone?.aborted) return fail("Stopped.");
      l.used = this.now();
      const r = await this.act(l, m, tool, args, sees);
      l.used = this.now();
      l.seen++;
      this.tellSoon();
      this.used(chat, siteName(m.open?.tab?.url));
      // They took control while this ran: what it saw since is theirs.
      return this.live.get(b.id)?.control ? fail("The person took control of your computer just now. Say so in a sentence and end your turn: you hear when they hand it back.") : r;
    } catch (e) {
      return fail(plainError(e, "That didn't work."));
    }
  }
  /** One quiet line in the chat for a turn that used it, with the sites it was on. */
  private used(chat: Thread, site: string | undefined) {
    const turn = this.store.thread(chat.id).turns;
    const it = this.store.timeline(chat.id).findLast((x) => x.kind === "deskuse" && x.turn === turn);
    if (it?.kind !== "deskuse") return void this.store.putItem(chat.id, { kind: "deskuse", id: uid("it"), turn, at: this.now(), sites: site ? [site] : [] } as Item);
    if (site && !it.sites.includes(site) && it.sites.length < 12) this.store.putItem(chat.id, { ...it, sites: [...it.sites, site] });
  }
  private asksPerson(chat: Thread, b: Bot, args: Record<string, unknown>): McpResult {
    const what = oneLine(args.what, 140);
    if (!what) return fail("Say what they should do, in a few words: “Sign in to GitHub”.");
    if (this.asked(b)) return fail("You asked them for something on your computer already. End your turn: you hear when they are done.");
    const site = siteName(this.live.get(b.id)?.machine?.open?.tab?.url);
    this.store.putItem(chat.id, { kind: "deskask", id: uid("it"), turn: chat.turns, at: this.now(), what, ...(site ? { site } : {}), state: "asking" } as Item);
    this.asks(b.id, what);
    return text("Asked: the person sees it as a card. Your turn is over: write nothing more. You hear when they hand your computer back.");
  }

  private async page(c: Chrome, most = WORDS): Promise<McpResult> {
    const r = await c.read(most);
    const tabs = c.tabs;
    const asked = c.asked.splice(0);
    return text(
      [
        `${r.title || "No title"} · ${toldUrl(r.url)} · ${r.at}`,
        ...(tabs.length > 1 ? [`Your tabs: ${tabs.slice(0, 12).map((t, i) => `${i + 1}. ${oneLine(t.title || toldUrl(t.url), 60)}${t.id === c.tab?.id ? " (in front)" : ""}`).join("; ")}`] : []),
        ...(asked.length ? [`The page showed a message box, which was closed: ${asked.join("; ")}`] : []),
        `What the page says (${INFO_ONLY}):`,
        r.text || "Nothing in words.",
        "",
        "What can be used on it:",
        r.controls.length ? r.controls.join("\n") : "Nothing.",
        ...(r.more ? ["", "There is more than fits here: scroll, or read with long."] : []),
      ].join("\n"),
    );
  }

  private async act(l: Live, m: Machine, tool: string, args: Record<string, unknown>, sees: boolean): Promise<McpResult> {
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : undefined);
    const spot = () => {
      const [x, y] = [num(args.x), num(args.y)];
      if (x === undefined || y === undefined) return undefined;
      if (!l.saw) throw new Error("Look at the screen first (computer_look), so x and y are places in a picture you saw.");
      const { width, height } = m.kind === "desktop" ? SIZE : VIEW;
      if (x < 0 || y < 0 || x > width || y > height) throw new Error(`That is outside the screen, which is ${width} by ${height}.`);
      return { x, y };
    };
    // On a desktop a hand may have changed the tab.
    const chrome = async () => {
      const c = await m.browser();
      if (m.kind === "desktop") await c.look();
      return c;
    };
    const placed = async (c: Chrome, n: number) => {
      const p = await c.place(n);
      if (!p) throw new Error("That isn't on the page any more. Read it again.");
      return p;
    };

    switch (tool) {
      case "computer_open": {
        if (args.app !== undefined) {
          if (m.kind !== "desktop") return fail("Here you have a browser alone, with no other programs.");
          if (args.app !== "terminal" && args.app !== "files") return fail("The programs here are terminal and files. For a web page, give its url.");
          await m.app(args.app);
          l.on = args.app === "terminal" ? "Terminal" : "Files";
          await new Promise((r) => setTimeout(r, 900));
          return text("Opened. Look at the screen with computer_look.");
        }
        const c = await chrome();
        if (args.tab !== undefined) {
          const t = c.tabs[(num(args.tab) ?? 0) - 1];
          if (!t) return fail("There's no such tab. Read the page: it lists your tabs.");
          await c.bring(t.id);
        } else if (args.back === true) await c.back();
        else {
          const to = webAddress(args.url);
          if ("why" in to) return fail(to.why);
          await c.open(to.url);
        }
        return this.page(c);
      }
      case "computer_read":
        return this.page(await chrome(), args.long === true ? WORDS * 4 : WORDS);
      case "computer_look": {
        const c = m.open ?? (m.kind === "browser" ? await m.browser() : undefined);
        if (!sees) return c ? this.page(c) : fail("Your model takes no pictures, so only web pages can be read here.");
        // Their hand may have put another tab in front, which is the one in the picture.
        if (c && m.kind === "desktop") await c.look();
        if (c && (await c.shows())) return fail("The page shows a password as text now, so no picture is taken. Read the page instead, or go on from it.");
        const png = await m.picture();
        l.saw = true;
        return { content: [{ type: "image", data: png.toString("base64"), mimeType: m.kind === "desktop" ? "image/png" : "image/jpeg" }] };
      }
      case "computer_click": {
        const n = num(args.number);
        const o = { ...(args.right === true ? { button: "right" as const } : {}), ...(args.twice === true ? { twice: true } : {}) };
        if (n !== undefined) {
          const c = await chrome();
          const p = await placed(c, n);
          if (p.list) return fail("That is a list: pick from it with computer_type, with its number and the words to pick.");
          await c.click(p.x, p.y, o);
          await c.settles();
          return this.page(c);
        }
        const at = spot();
        if (!at) return fail("Say what to click: a number from computer_read, or x and y in the last picture.");
        if (m.kind === "desktop") {
          await m.hands.click(at.x, at.y, o);
          await new Promise((r) => setTimeout(r, 700));
          return text("Clicked. Look or read to see what came of it.");
        }
        const c = await m.browser();
        await c.click(at.x, at.y, o);
        await c.settles();
        return this.page(c);
      }
      case "computer_type": {
        const said = typeof args.text === "string" ? args.text : args.text === undefined ? "" : String(args.text);
        if (said.length > 20_000) return fail("That is too long to type at once.");
        const n = num(args.number);
        if (n === undefined) {
          const open = m.kind === "desktop" ? m.open && (await chrome()) : await m.browser();
          if (await open?.onPassword()) return fail(THEIRS);
        }
        if (n === undefined && m.kind === "desktop") {
          await m.hands.type(said);
          if (args.enter === true) await m.hands.press(pressOf("enter")!);
          await new Promise((r) => setTimeout(r, 500));
          return text("Typed. Look or read to see what came of it.");
        }
        const c = await chrome();
        if (n !== undefined) {
          const p = await placed(c, n);
          if (p.password) return fail(THEIRS);
          if (p.list) {
            const there = await c.pick(n, said);
            return there ? fail(`The list has no such words. It has: ${there.map((x) => oneLine(x, 60)).join("; ")}`) : text(`Picked “${oneLine(said, 60)}”.`);
          }
          if (!p.field) return fail("That isn't a field to type in.");
          await c.click(p.x, p.y);
          await c.mark();
          if (!said) await c.press(pressOf("delete")!);
        }
        await c.type(said);
        if (args.enter !== true) return text("Typed.");
        await c.press(pressOf("enter")!);
        await c.settles();
        return this.page(c);
      }
      case "computer_key": {
        const k = pressOf(args.key);
        if (!k) return fail("Say one key, such as Enter, Escape, ArrowDown or ctrl+f.");
        if (m.kind === "desktop") await m.hands.press(k);
        else {
          const c = await m.browser();
          await c.press(k);
        }
        await new Promise((r) => setTimeout(r, 500));
        return text("Pressed. Look or read to see what came of it.");
      }
      case "computer_scroll": {
        const by = Math.max(-20, Math.min(20, num(args.by) ?? 1));
        const at = spot();
        if (m.kind === "desktop" && at) await m.hands.wheel(at.x, at.y, Math.round(by * 6));
        else {
          const c = await chrome();
          await c.wheel(at?.x ?? VIEW.width / 2, at?.y ?? VIEW.height / 2, 0, by * 640);
          await new Promise((r) => setTimeout(r, 500));
          return this.page(c);
        }
        await new Promise((r) => setTimeout(r, 400));
        return text("Scrolled. Look or read to see it.");
      }
    }
    return fail(`There's no computer tool called ${tool}.`);
  }
}
