/*
  A sign-in page of somebody else's (Composio's, or the page of an app a bot may use) inside the app's window, in the pop-up that
  connects apps (ui bots/apps/SignInFrame.tsx), so the person needn't leave for their browser. It is a page of the web like any other,
  shown by the shell in a view of its own over the place the pop-up left for it, and closed by default (signin-rules.ts says what it
  may load and where it may go):

  - It is not the app's page and knows nothing of it: a session of its own that is kept in memory alone, no preload, no Node, a
    sandbox, its own process. It never reaches the engine: the address its sign-in ends at is taken from it and asked by the shell.
  - It opens no window. A page it opens is another of the same kind over it, in the same place, and goes back to it.
  - No download, no permission, no dialog, no certificate of the person's, no way to fill the screen.
  - What is typed in it goes to that site alone. Of its keys the shell knows Escape and no other: each goes by as Chromium hands it on, is
    held against that one name, and nothing of it is kept or told. It hears no word of its console, takes no picture of it, and
    tells the app's page only whose page is on screen, whether it is loading, and how it ended: never an address, which can hold a code.
  - It goes with the pop-up, with the window and with the app's page, and what it kept goes with it.
*/
import { app, type BrowserWindow, type Session, session, type WebContents, WebContentsView } from "electron";
import { comesBack, hostOf, mayLoad, mayShow, needsBrowser, ownerOf, placeIn, plainAgent, type Rect } from "./signin-rules.ts";

/** How it ended: its sign-in came back (`back`), it closed itself, it got to Google, or it can't be shown here. */
export type Left = "back" | "closed" | "google" | "failed";
/**
  What the app's page hears of it, by its own number for it (`id`). `host`: whose page is on screen. `nameless`: one is, and nobody can be
  named for it. `over`: a page it opened stands over it, so there is one to go back to. `escape`: the person pressed Escape in it.
*/
export type SignInState = { id: number; host: string; nameless: boolean; loading: boolean; over: boolean; left?: Left; escape?: true };

type Page = { view: WebContentsView; wc: WebContents; loading: boolean; /** It may be on screen: the first one not before it has something to show, as the app's own place for it says that it is coming. */ drawn: boolean };
type Shown = { id: number; w: BrowserWindow; ses: Session; pages: Page[]; at: Rect | undefined; off: () => void };

/** Pages over one another, the first counted: a sign-in opens one, and that one another at most. */
const PAGES_MOST = 3;
/** The corner of the place the pop-up leaves for it (bots/apps/apps.css). */
const CORNER = 12;
/** How long the engine has to take the code the sign-in came back with. */
const BACK_MS = 45_000;
/** How long a page has to go before what it kept is cleared all the same. */
const GONE_MS = 2000;

/**
  Electron writes the whole address of each page that failed to load into the program's own log, and one of a sign-in's can hold a code
  or the word it is known by. The site it was at is said, and no more of it.
*/
function quietAddresses() {
  const warn = process.emitWarning;
  process.emitWarning = ((what: string | Error, ...rest: []) => warn.call(process, typeof what === "string" ? what.replace(/^(Failed to load URL: )(\S+)/, (_, words: string, url: string) => words + (hostOf(url) || "a page")) : what, ...rest)) as typeof process.emitWarning;
}

export class SignInPage {
  private o: { engine: () => string; standIn: string; tell: (w: BrowserWindow, s: SignInState) => void };
  private now?: Shown;
  /** The window one is about to show in, while what the one before kept is still being cleared, and which asking that was. */
  private opening?: BrowserWindow;
  private turn = 0;
  /** The name of its session, another once one couldn't be cleared: nothing of an earlier sign-in is ever there for a later one. */
  private part = 0;
  private cleared: Promise<void> = Promise.resolve();
  private guarded = new WeakSet<Session>();

  constructor(o: { /** The engine's own address, where a sign-in comes back to. */ engine: () => string; standIn: string; tell: (w: BrowserWindow, s: SignInState) => void }) {
    this.o = o;
    quietAddresses();
    // Left alone, the first certificate of the person's keychain would answer a site that asks who they are.
    app.on("select-client-certificate", (e, wc, _url, _list, done) => {
      if (!this.now?.pages.some((p) => p.wc === wc)) return;
      e.preventDefault();
      done();
    });
  }

  /** Shows this address in this window, in place of any that is shown. `id`: the asker's own number for it, which each word about it carries. */
  async open(w: BrowserWindow, id: number, url: string, at: Rect): Promise<void> {
    if (!mayShow(url, this.o.standIn)) throw new Error("Only a page of the web over https can be shown here.");
    this.end("closed");
    const turn = ++this.turn;
    this.opening = w;
    await this.cleared;
    // Closed, or opened again, while the one before was still being cleared away.
    if (turn !== this.turn || w.isDestroyed()) return;
    this.opening = undefined;
    const wc = w.webContents;
    // The pop-up goes with the app's page, and this with the pop-up, also where the page had no moment to say so.
    const gone = () => this.turn === turn && this.end();
    const left = (e: { isMainFrame: boolean; isSameDocument: boolean }) => e.isMainFrame && !e.isSameDocument && gone();
    w.once("closed", gone);
    wc.on("render-process-gone", gone);
    wc.on("did-start-navigation", left);
    const off = () => {
      w.off("closed", gone);
      if (w.isDestroyed()) return;
      wc.off("render-process-gone", gone);
      wc.off("did-start-navigation", left);
    };
    this.now = { id, w, ses: this.session(), pages: [], at: undefined, off };
    this.place(w, at);
    if (needsBrowser(url)) return this.end("google");
    // How it fails is told by its events; the promise's own words have the address in them.
    void this.add(this.now, new WebContentsView({ webPreferences: this.prefs(this.now.ses) })).wc.loadURL(url).catch(() => {});
  }

  /** The place the pop-up has for it now, in the app's page's own pixels; none while it has no room. */
  place(w: BrowserWindow, at: Rect | null) {
    const s = this.now;
    if (!s || s.w !== w || w.isDestroyed()) return;
    const [width, height] = w.getContentSize();
    s.at = at ? placeIn(at, w.webContents.getZoomFactor() || 1, { width, height }) : undefined;
    this.lay(s);
  }
  /** Of the pages over one another only the last is on screen, as it is the one that is named: one under it could show through while that one is still empty. */
  private lay(s: Shown) {
    for (const p of s.pages) {
      if (s.at) p.view.setBounds(s.at);
      p.view.setVisible(Boolean(s.at) && p.drawn && p === s.pages.at(-1));
    }
  }

  /** Back from a page it opened to the one under it. */
  back(w: BrowserWindow) {
    const s = this.now;
    if (s?.w === w && s.pages.length > 1) this.drop(s, s.pages.at(-1)!);
  }
  /** The keyboard goes into the page, or out of it to the pop-up round it (`out`: only that way): a key pressed in there is never the app's to see. */
  focus(w: BrowserWindow, out = false) {
    if (out) return w.webContents.focus();
    const s = this.now;
    const top = s?.w === w ? s.pages.at(-1) : undefined;
    if (!top) return;
    if (top.wc.isFocused()) w.webContents.focus();
    else top.wc.focus();
  }
  /** The pop-up closed. */
  close(w: BrowserWindow) {
    if (this.now?.w === w) this.end();
    // One that is still waiting to be shown isn't, any more.
    if (this.opening === w) (this.turn++, (this.opening = undefined));
  }

  /* Closing it. */

  /** All of it goes, and what it kept: its cookies, its storage, its caches. `left`: why, for the pop-up that is still there. */
  private end(left?: Left) {
    const s = this.now;
    if (!s) return;
    this.now = undefined;
    s.off();
    const had = s.pages.some((p) => !p.wc.isDestroyed() && p.wc.isFocused());
    const gone = s.pages.map((p) => this.shut(s, p));
    // The keyboard was in what goes: it is the app's page's again, where the pop-up has put it on what it was opened from.
    if (had && !s.w.isDestroyed()) s.w.webContents.focus();
    if (left) this.tell(s, left);
    this.cleared = Promise.race([Promise.all(gone), new Promise((ok) => setTimeout(ok, GONE_MS))]).then(async () => {
      s.ses.closeAllConnections().catch(() => {});
      const all = await Promise.allSettled([s.ses.clearStorageData(), s.ses.clearCache(), s.ses.clearAuthCache(), s.ses.clearHostResolverCache(), s.ses.clearCodeCaches({})]);
      if (all.some((r) => r.status === "rejected")) this.part++;
    });
  }
  /** One page out of the window and closed, whatever it would ask before it goes. Ends once it has. */
  private shut(s: Shown, p: Page): Promise<void> {
    if (!s.w.isDestroyed()) s.w.contentView.removeChildView(p.view);
    if (p.wc.isDestroyed()) return Promise.resolve();
    return new Promise((ok) => {
      p.wc.once("destroyed", () => ok());
      // Not in the middle of its own event (a step it was about to take): Electron stands still when a page is closed there.
      setImmediate(() => !p.wc.isDestroyed() && p.wc.close({ waitForBeforeUnload: false }));
    });
  }
  private drop(s: Shown, p: Page) {
    s.pages = s.pages.filter((x) => x !== p);
    void this.shut(s, p);
    this.lay(s);
    s.pages.at(-1)?.wc.focus();
    this.tell(s);
  }

  private tell(s: Shown, left?: Left) {
    if (!s.w.isDestroyed()) this.o.tell(s.w, this.how(s, left));
  }
  private how(s: Shown, left?: Left): SignInState {
    const top = left ? undefined : s.pages.at(-1);
    const host = top ? this.owner(top) : "";
    return { id: s.id, host, nameless: Boolean(top?.drawn) && !host, loading: top?.loading ?? false, over: s.pages.length > 1, ...(left ? { left } : {}) };
  }
  /** Whose document a page shows now. Asked of the frame each time and never kept: a page can be sent on by another one that has hold of it, also while a third stands over it. */
  private owner(p: Page): string {
    try {
      const { url, origin } = p.wc.mainFrame;
      return ownerOf(url, origin);
    } catch {
      // Gone in this very moment.
      return "";
    }
  }
  /* What holds each page. */

  private prefs = (ses: Session): Electron.WebPreferences => ({ session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false, webviewTag: false, webSecurity: true, allowRunningInsecureContent: false, navigateOnDragDrop: false, disableDialogs: true, spellcheck: false, devTools: false, autoplayPolicy: "document-user-activation-required" });

  /** Its own session: a name without "persist:" is one in memory, which no other page of the app is in. */
  private session(): Session {
    const ses = session.fromPartition(`liner-sign-in-${this.part}`, { cache: false });
    if (this.guarded.has(ses)) return ses;
    this.guarded.add(ses);
    ses.setUserAgent(plainAgent(ses.getUserAgent()));
    ses.setSpellCheckerEnabled(false);
    ses.setPermissionRequestHandler((_wc, _what, done) => done(false));
    ses.setPermissionCheckHandler(() => false);
    ses.setDevicePermissionHandler(() => false);
    ses.on("will-download", (e) => e.preventDefault());
    // The one place everything it asks for goes by, a frame's, a worker's and each step of a redirect too.
    ses.webRequest.onBeforeRequest((d, done) => done({ cancel: d.resourceType === "mainFrame" ? !this.goes(d.url, true) : !mayLoad(d.url, this.o.standIn) }));
    return ses;
  }

  /** Whether a page may go to this address itself. A sign-in that comes back ends here, and one that got to Google goes on elsewhere. `must`: a redirect, which can't go on where it is stopped. */
  private goes(url: string, must: boolean): boolean {
    if (comesBack(url, this.o.engine())) return this.cameBack(url), false;
    if (needsBrowser(url)) return this.end("google"), false;
    if (mayShow(url, this.o.standIn)) return true;
    if (must) this.end("failed");
    return false;
  }
  /** The sign-in came back: the shell asks the engine for that address in the page's place, once, as the person's browser would have. */
  private cameBack(url: string) {
    const s = this.now;
    if (!s) return;
    this.end("back");
    // Whether it is the sign-in the person began is the engine's to know, by its own word in the address (account.ts back): one a page made
    // up is turned down, ends nothing there, and is told here as a page that can't go on. Why isn't said: the error's words have the address in them.
    const no = () => this.o.tell(s.w, { id: s.id, host: "", nameless: false, loading: false, over: false, left: "failed" });
    void fetch(url, { redirect: "error", signal: AbortSignal.timeout(BACK_MS) }).then((r) => (void r.body?.cancel(), r.ok || no()), no);
  }

  private add(s: Shown, view: WebContentsView): Page {
    const wc = view.webContents;
    const p: Page = { view, wc, loading: true, drawn: s.pages.length > 0 };
    s.pages.push(p);
    // A page with no colour of its own is white, as in any browser.
    view.setBackgroundColor("#ffffff");
    view.setBorderRadius(CORNER);
    s.w.contentView.addChildView(view);
    this.lay(s);
    const on = () => this.now === s && s.pages.includes(p);
    // A call between two pages (WebRTC) goes by no request, so what is asked above doesn't see it. This leaves it no datagrams, by which
    // it would find this computer's network; a line it may still open carries only its own greeting, which the engine takes for no request.
    // (The header that shuts it in an add-on's panel ends the whole page as soon as it tries one, which a site may do as it loads.)
    wc.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
    // It is gone by itself: a page that was opened goes back to the one under it.
    wc.once("destroyed", () => {
      if (!on()) return;
      if (s.pages.length > 1) return this.drop(s, p);
      this.end("closed");
    });
    wc.on("render-process-gone", () => on() && this.end("failed"));
    wc.on("did-fail-load", (_e, code, _words, _url, main) => {
      // −3 is a load that something else took the place of, one stopped here included.
      if (main && code !== -3 && on()) this.end("failed");
    });
    const go = (e: { url: string; preventDefault(): void }, must: boolean) => {
      if (!on() || !this.goes(e.url, must)) e.preventDefault();
    };
    wc.on("will-navigate", (e) => go(e, false));
    wc.on("will-redirect", (e) => e.isMainFrame && go(e, true));
    wc.on("will-attach-webview", (e) => e.preventDefault());
    // Escape, and nothing else that is pressed: every other key is let by unread but for its not being that one. The page has it as it has any key, and
    // the pop-up round it takes the keyboard back, so the next one is the pop-up's own and closes it. Told once the page has been given it.
    wc.on("before-input-event", (_e, k) => {
      if (k.key === "Escape" && k.type === "keyDown" && !k.isComposing && on()) setImmediate(() => on() && !s.w.isDestroyed() && this.o.tell(s.w, { ...this.how(s), escape: true }));
    });
    // A page can ask for the window it is in to be moved, and that would be the app's.
    wc.on("content-bounds-updated", (e) => e.preventDefault());
    // Another document is in it: whose, the frame says (owner). What it is on its way to is nobody's yet.
    wc.on("did-navigate", () => on() && this.tell(s));
    const loads = (loading: boolean) => () => {
      if (!on()) return;
      p.loading = loading;
      this.tell(s);
    };
    wc.on("did-start-loading", loads(true));
    wc.on("did-stop-loading", loads(false));
    wc.on("dom-ready", () => {
      if (!on() || p.drawn) return;
      p.drawn = true;
      this.lay(s);
      this.tell(s);
      // The person pressed to get here, so the keyboard goes to the page, but only from the pop-up in front of them.
      if (s.w.isFocused()) wc.focus();
    });
    wc.setWindowOpenHandler(({ url }) => {
      if (!on()) return { action: "deny" };
      if (needsBrowser(url)) return this.end("google"), { action: "deny" };
      // Many sign-ins open an empty page first and send it on; what it may be sent to is asked as for any other (goes).
      if (s.pages.length >= PAGES_MOST || !(url === "" || url === "about:blank" || mayShow(url, this.o.standIn))) return { action: "deny" };
      return {
        action: "allow",
        overrideBrowserWindowOptions: { webPreferences: this.prefs(s.ses) },
        // In place of a window: a page over this one, held as this one is.
        createWindow: (made) => {
          // Said again with the page Electron made: taken over without, it lets the page put up the system's dialogs.
          const page = this.add(s, new WebContentsView({ webPreferences: this.prefs(s.ses), ...("webContents" in made && made.webContents ? { webContents: made.webContents as WebContents } : {}) }));
          this.tell(s);
          return page.wc;
        },
      };
    });
    return p;
  }
}
