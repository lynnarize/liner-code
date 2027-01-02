/*
  One Chrome that a bot drives (cdp.ts), wherever it runs: on a server's desktop or on the person's own computer. It follows the tab in
  front, reads it (page-script.ts), and presses and types with the browser's own events, as a hand would. Nothing here hides that a program
  drives it: a site that turns such a browser away is the person's to open.
*/
import { Cdp } from "./cdp.ts";
import type { Press } from "./keys.ts";
import { PAGE_SCRIPT, PAGE_WORLD, type PageRead, type Place, type Step } from "./page-script.ts";
import { cameFromHere, OWN, ownNetwork } from "./where.ts";

export type Tab = { id: string; title: string; url: string };
type Page = Tab & { session: string; world?: number; frame?: string; loading?: boolean; /** All of `attached` stands on it. */ ready?: true; /** What it has now came from the person's own network, and is nobody's to read. */ own?: true };
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** A page as large as this fits a bot's picture and the person's view alike. */
export const VIEW = { width: 1280, height: 800 };

export class Chrome {
  readonly cdp: Cdp;
  private pages = new Map<string, Page>();
  private front?: string;
  private watching = false;
  private cast?: { take: (jpeg: Buffer) => void; on?: string };
  private guarded: boolean;
  /** The tab in front changed, or its address or title did. */
  changed?: () => void;
  /** What the person did while they show a task. */
  step?: (s: Step) => void;
  /** A page opened its own message box, which stops it until it is answered: its words, for the bot. */
  asked: string[] = [];

  /** `guarded`: nothing but this keeps it off the person's own network (where.ts). */
  constructor(cdp: Cdp, o: { guarded?: boolean } = {}) {
    this.cdp = cdp;
    this.guarded = Boolean(o.guarded);
    cdp.on((m, p, s) => this.heard(m, p, s));
  }

  async start() {
    await this.cdp.send("Target.setDiscoverTargets", { discover: true });
    await this.cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: "page" }] });
    if (this.guarded) await this.cdp.send("Browser.setDownloadBehavior", { behavior: "deny" });
    for (let i = 0; i < 50 && !this.pages.size; i++) await pause(100);
    if (!this.pages.size) await this.cdp.send("Target.createTarget", { url: "about:blank" });
    for (let i = 0; i < 50 && !this.pages.size; i++) await pause(100);
    if (!this.pages.size) throw new Error("The browser opened no page.");
    // The first page doesn't wait for us as later ones do, and what guards it has to stand before it goes anywhere.
    for (let i = 0; i < 100 && ![...this.pages.values()].every((p) => p.ready); i++) await pause(50);
    if (![...this.pages.values()].every((p) => p.ready)) throw new Error("The browser opened no page.");
  }

  private heard(method: string, p: Record<string, any>, session?: string) {
    if (method === "Target.attachedToTarget") return void this.attached(p.sessionId, p.targetInfo).catch(() => {});
    if (method === "Target.targetDestroyed" || method === "Target.detachedFromTarget") {
      const id = p.targetId ?? [...this.pages.values()].find((x) => x.session === p.sessionId)?.id;
      if (!this.pages.delete(id)) return;
      if (this.front === id) this.front = [...this.pages.keys()].at(-1);
      this.recast();
      return this.changed?.();
    }
    if (method === "Target.targetInfoChanged") {
      const page = this.pages.get(p.targetInfo.targetId);
      if (!page) return;
      const moved = page.url !== p.targetInfo.url;
      Object.assign(page, { title: String(p.targetInfo.title ?? ""), url: String(p.targetInfo.url ?? "") });
      if (moved && this.watching && page.id === this.front && /^https?:/.test(page.url)) this.step?.({ did: "open", what: plainUrl(page.url) });
      return this.changed?.();
    }
    const page = session ? [...this.pages.values()].find((x) => x.session === session) : undefined;
    if (!page) return;
    if (method === "Runtime.executionContextCreated" && p.context.name === PAGE_WORLD && p.context.auxData?.frameId === page.frame) {
      page.world = p.context.id;
      if (this.watching) setTimeout(() => void this.cdp.send("Runtime.evaluate", { expression: "globalThis.liner?.watch(true)", contextId: p.context.id }, session).catch(() => {}), 50);
    }
    else if (method === "Runtime.executionContextsCleared") page.world = undefined;
    else if (method === "Page.frameStartedLoading" && p.frameId === page.frame) page.loading = true;
    else if (method === "Page.frameStoppedLoading" && p.frameId === page.frame) page.loading = false;
    else if (method === "Page.javascriptDialogOpening") {
      // Answered by itself: a page behind one can't be read, and "leave this page?" would hold it there. A question is a no.
      this.asked.push(`${p.type}: “${String(p.message ?? "").slice(0, 300)}”`);
      if (this.asked.length > 5) this.asked.shift();
      void this.cdp.send("Page.handleJavaScriptDialog", { accept: p.type === "alert" || p.type === "beforeunload" }, session).catch(() => {});
    } else if (method === "Runtime.bindingCalled" && p.name === "linerStep" && this.watching && page.id === this.front) {
      try {
        const s = JSON.parse(String(p.payload)) as Step;
        if (["press", "fill", "pick", "enter"].includes(s.did) && typeof s.what === "string") this.step?.({ did: s.did, what: s.what.slice(0, 160) });
      } catch {
        // not one of ours
      }
    } else if (method === "Network.responseReceived" && p.type === "Document") {
      if (cameFromHere(p.response)) {
        page.own = true;
        void this.cdp.send("Page.navigate", { url: "about:blank" }, session).catch(() => {});
      } else if (p.frameId === page.frame) page.own = undefined;
    } else if (method === "Page.screencastFrame") {
      void this.cdp.send("Page.screencastFrameAck", { sessionId: p.sessionId }, session).catch(() => {});
      if (page.id === this.front && !page.own) this.cast?.take(Buffer.from(String(p.data), "base64"));
    }
  }

  private async attached(session: string, info: { targetId: string; title?: string; url?: string; type?: string }) {
    if (info.type !== "page") return void this.cdp.send("Runtime.runIfWaitingForDebugger", {}, session);
    const page: Page = { id: info.targetId, title: info.title ?? "", url: info.url ?? "", session };
    const s = (m: string, p?: Record<string, unknown>) => this.cdp.send(m, p, session);
    this.pages.set(page.id, page);
    // A new tab is in front, as it is for anyone.
    this.front = page.id;
    page.frame = (await s("Page.getFrameTree")).frameTree?.frame?.id;
    // All of it stands before the page's own first line runs: it waits for the last one here.
    const work = [
      s("Page.enable"),
      s("Runtime.enable"),
      s("Runtime.addBinding", { name: "linerStep", executionContextName: PAGE_WORLD }),
      s("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_SCRIPT, worldName: PAGE_WORLD, runImmediately: true }),
      ...(this.guarded ? [s("Network.enable"), s("Emulation.setDeviceMetricsOverride", { ...VIEW, deviceScaleFactor: 1, mobile: false })] : []),
    ];
    await Promise.allSettled(work);
    page.ready = true;
    await s("Runtime.runIfWaitingForDebugger");
    this.recast();
    this.changed?.();
  }

  private get page(): Page {
    const p = this.front ? this.pages.get(this.front) : undefined;
    if (!p) throw new Error("No page is open.");
    if (p.own && p.url !== "about:blank") throw new Error(OWN);
    return p;
  }
  get tab(): Tab | undefined {
    const p = this.front ? this.pages.get(this.front) : undefined;
    return p && { id: p.id, title: p.title, url: p.url };
  }
  get tabs(): Tab[] {
    return [...this.pages.values()].map(({ id, title, url }) => ({ id, title, url }));
  }
  /** The tab whose window the person or the bot has in front on a desktop, where a hand may have changed it. */
  async look() {
    for (const p of this.pages.values()) {
      const r = await this.cdp.send("Runtime.evaluate", { expression: "document.visibilityState === 'visible' && document.hasFocus()", returnByValue: true }, p.session, 2000).catch(() => undefined);
      if (r?.result?.value === true) {
        this.front = p.id;
        break;
      }
    }
  }

  /** A function of ours in the page (page-script.ts), run in the world the page can't reach. */
  private async ours<T>(call: string, ...args: unknown[]): Promise<T> {
    const page = this.page;
    for (let i = 0; !page.world && i < 40; i++) await pause(50);
    if (!page.world) {
      const w = await this.cdp.send("Page.createIsolatedWorld", { frameId: page.frame, worldName: PAGE_WORLD }, page.session);
      page.world = w.executionContextId;
      await this.cdp.send("Runtime.evaluate", { expression: PAGE_SCRIPT, contextId: page.world }, page.session);
    }
    const r = await this.cdp.send("Runtime.evaluate", { expression: `liner.${call}(${args.map((a) => JSON.stringify(a)).join(",")})`, contextId: page.world, returnByValue: true }, page.session);
    if (r.exceptionDetails) throw new Error("The page changed meanwhile. Read it again.");
    return r.result?.value as T;
  }

  /** Until the page has stopped loading and stood still a moment, or long enough. */
  async settles(ms = 8000) {
    const until = Date.now() + ms;
    await pause(250);
    // A tab that was just opened has no address yet.
    while ((this.page.loading || !this.page.url) && Date.now() < until) await pause(100);
    await pause(200);
    // An empty page took its place, which would say nothing of why.
    if (this.page.own) throw new Error(OWN);
  }

  async open(url: string) {
    const r = await this.cdp.send("Page.navigate", { url }, this.page.session, 30_000);
    if (r.errorText && !/ERR_ABORTED/.test(r.errorText)) throw new Error(`The page didn't open: ${String(r.errorText).replace("net::", "")}.`);
    await this.settles(15_000);
  }
  async back() {
    const h = await this.cdp.send("Page.getNavigationHistory", {}, this.page.session);
    const to = h.entries?.[h.currentIndex - 1];
    if (!to) throw new Error("There is no page before this one.");
    await this.cdp.send("Page.navigateToHistoryEntry", { entryId: to.id }, this.page.session);
    await this.settles();
  }
  async bring(id: string) {
    if (!this.pages.has(id)) throw new Error("That tab is closed.");
    this.front = id;
    await this.cdp.send("Target.activateTarget", { targetId: id });
    this.recast();
    this.changed?.();
  }
  async close(id: string) {
    if (this.pages.size < 2) throw new Error("It is the only tab.");
    await this.cdp.send("Target.closeTarget", { targetId: id });
  }

  async read(most: number): Promise<PageRead> {
    return this.ours<PageRead>("read", most);
  }
  /** Whether the page shows a password as text now. One that can't say counts as one that does. */
  async shows(): Promise<boolean> {
    return this.ours<boolean>("shows").catch(() => true);
  }
  /** Whether the keyboard is in a password field. */
  async onPassword(): Promise<boolean> {
    return this.ours<boolean>("onPassword", !this.guarded).catch(() => false);
  }
  async place(n: number): Promise<Place | null> {
    return this.ours<Place | null>("place", n);
  }
  async pick(n: number, want: string): Promise<string[] | null> {
    return this.ours<string[] | null>("pick", n, want);
  }
  async mark() {
    await this.ours("mark");
  }
  async signIn(which: "user" | "password"): Promise<boolean> {
    return this.ours<boolean>("signIn", which);
  }

  async mouse(type: "mouseMoved" | "mousePressed" | "mouseReleased", x: number, y: number, o: { button?: "left" | "middle" | "right" | "none"; buttons?: number; count?: number; held?: number } = {}) {
    await this.cdp.send("Input.dispatchMouseEvent", { type, x, y, button: o.button ?? "none", buttons: o.buttons ?? 0, clickCount: o.count ?? 0, modifiers: o.held ?? 0 }, this.page.session);
  }
  async click(x: number, y: number, o: { button?: "left" | "right"; twice?: boolean } = {}) {
    const button = o.button ?? "left";
    const buttons = button === "left" ? 1 : 2;
    await this.mouse("mouseMoved", x, y);
    for (const count of o.twice ? [1, 2] : [1]) {
      await this.mouse("mousePressed", x, y, { button, buttons, count });
      await this.mouse("mouseReleased", x, y, { button, count });
    }
  }
  async wheel(x: number, y: number, dx: number, dy: number, held = 0) {
    await this.cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: dx, deltaY: dy, modifiers: held }, this.page.session);
  }
  async type(text: string) {
    // Line by line, as a line break is a press of Enter to a page.
    for (const [i, part] of text.split(/\r?\n/).entries()) {
      if (i) await this.keyEvent("Enter", "Enter", 13, "\r");
      if (part) await this.cdp.send("Input.insertText", { text: part }, this.page.session);
    }
  }
  private async keyEvent(key: string, code: string, n: number, text?: string, held = 0) {
    await this.key({ down: true, key, code, n, text, held });
    await this.key({ down: false, key, code, n, held });
  }
  async key(k: { down: boolean; key: string; code: string; n: number; text?: string; held?: number }) {
    await this.cdp.send("Input.dispatchKeyEvent", { type: k.down ? (k.text ? "keyDown" : "rawKeyDown") : "keyUp", key: k.key, code: k.code, windowsVirtualKeyCode: k.n, nativeVirtualKeyCode: k.n, modifiers: k.held ?? 0, ...(k.down && k.text ? { text: k.text, unmodifiedText: k.text } : {}), ...(k.down ? editing(k.key, k.held ?? 0) : {}) }, this.page.session);
  }
  async press(p: Press) {
    let held = 0;
    for (const h of p.held) await this.key({ down: true, key: h.key, code: h.code, n: h.n, held: (held |= h.bit) });
    await this.keyEvent(p.key.key, p.key.code, p.key.n, p.key.text, held);
    for (const h of p.held.toReversed()) await this.key({ down: false, key: h.key, code: h.code, n: h.n, held: (held &= ~h.bit) });
  }

  /** The tab in front as a JPEG. */
  async picture(quality = 70): Promise<Buffer> {
    const r = await this.cdp.send("Page.captureScreenshot", { format: "jpeg", quality, optimizeForSpeed: true }, this.page.session);
    return Buffer.from(String(r.data), "base64");
  }

  /** The tab in front as it changes, for someone who watches; undefined stops it. */
  film(take: ((jpeg: Buffer) => void) | undefined) {
    const was = this.cast?.on;
    if (was && this.pages.has(was)) void this.cdp.send("Page.stopScreencast", {}, this.pages.get(was)!.session).catch(() => {});
    this.cast = take && { take };
    this.recast();
  }
  private recast() {
    if (!this.cast || this.cast.on === this.front) return;
    const was = this.cast.on ? this.pages.get(this.cast.on) : undefined;
    if (was) void this.cdp.send("Page.stopScreencast", {}, was.session).catch(() => {});
    this.cast.on = this.front;
    const now = this.front ? this.pages.get(this.front) : undefined;
    if (now) void this.cdp.send("Page.startScreencast", { format: "jpeg", quality: 65, maxWidth: VIEW.width, maxHeight: VIEW.height, everyNthFrame: 1 }, now.session).catch(() => {});
  }

  /** What the person does is told from now on (step), in every tab. */
  async watch(on: boolean) {
    this.watching = on;
    for (const p of this.pages.values()) if (p.world) await this.cdp.send("Runtime.evaluate", { expression: `liner.watch(${on})`, contextId: p.world }, p.session).catch(() => {});
  }

  async quit() {
    await this.cdp.send("Browser.close", {}, undefined, 4000).catch(() => {});
  }
}

/** What a key does in a field on a Mac, which Chrome leaves to the system there and a key sent this way never reaches. */
const editing = (key: string, held: number) => {
  if (!(held & 2) && !(held & 4)) return {};
  const c = { a: "selectAll", c: "copy", v: "paste", x: "cut", z: "undo" }[key.toLowerCase()];
  return c ? { commands: [c] } : {};
};
/** An address as the bot is told it: what in it is a key, a code or a password by its name, or by how long it is with nothing to read in it, stays out. */
export const toldUrl = (url: string) => {
  const u = URL.parse(url);
  if (!u) return url.slice(0, 300);
  for (const [k, v] of [...u.searchParams]) if (v && (/pass|pwd|token|secret|code|auth|key|session|sid|sig|otp|pin|ticket|assertion/i.test(k) || /^[\w+/=.~-]{40,}$/.test(v))) u.searchParams.set(k, "hidden");
  // Some sign-ins come back with theirs behind the #.
  if (/(?:token|code|secret|key)=/i.test(u.hash)) u.hash = "";
  return u.href.slice(0, 1000);
};
/** An address without what comes after the page's own name in it, which may be a key or a person's. */
export const plainUrl = (url: string) => {
  const u = URL.parse(url);
  return u && !ownNetwork(u) ? `${u.origin}${u.pathname}`.slice(0, 200) : "a page";
};
