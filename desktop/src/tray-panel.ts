/*
  The panel under the menu bar item: a small window with the app's own page in it (ui/src/app/tray/TrayPanel.tsx), which lists what
  needs you with its answers, and what works. It is made as the pointer comes to the item or at the first click, kept for a while so
  it opens at once the next time, and let go after that. It is none of the app's windows: the menu, the Dock, a link and ⌘W never
  speak to it, and of the shell it may ask only what is in TRAY_CALLS (main.ts). It goes as soon as something else is pressed.
  Where it can't be shown in time (the engine is starting, its page didn't load), the item's own menu opens instead (tray.ts).
*/
import { BrowserWindow, screen, type Rectangle } from "electron";
import { TRAY_PANEL, trayFrame } from "./window-state.ts";

type Hooks = {
  /** The page it shows, or nothing while there is no engine to ask for it. */
  url: () => string | undefined;
  preload: string;
  color: () => string;
  inspect: boolean;
};

/** How long its page has to say it is there, before the item's menu opens in its place. */
const READY_MS = 2500;
/** How long it is kept once it is put away. */
const KEEP_MS = 10 * 60_000;
/** A press on the item takes the keyboard from the panel, which goes, and is then a click: that click closed it and doesn't open it again. */
const SAME_PRESS_MS = 300;
/** The moment its page has to take its new height after it was out of sight, when a page draws nothing. */
const SETTLE_MS = 50;

export class TrayPanel {
  private w: BrowserWindow | null = null;
  private loaded = "";
  /** What its page last said it is, whole; 0 until it said so. */
  private tall = 0;
  private at: Rectangle | null = null;
  private hidAt = -Infinity;
  private said: (() => void)[] = [];
  private keep: NodeJS.Timeout | undefined;
  private readonly hooks: Hooks;

  constructor(hooks: Hooks) {
    this.hooks = hooks;
  }

  /** Whether a call to the shell came from its page: the top frame of it, and no other. */
  owns(sender: unknown, frame: unknown) {
    const w = this.w;
    return Boolean(w && !w.isDestroyed() && w.webContents === sender && frame != null && frame === w.webContents.mainFrame);
  }

  /** Has it ready for a click. False when there is no page to show yet. */
  warm(): boolean {
    const url = this.hooks.url();
    if (!url) return false;
    const w = this.w && !this.w.isDestroyed() ? this.w : this.make();
    this.release();
    // The engine came back at another address.
    if (this.loaded !== url) {
      this.loaded = url;
      this.tall = 0;
      void w.loadURL(url).catch(() => this.destroy());
    }
    return true;
  }

  /** A click on the item, which stands at `at`: opens it there, or puts it away. False when it couldn't be shown, so the menu opens. */
  async toggle(at: Rectangle): Promise<boolean> {
    if (this.w?.isVisible()) return this.hide(), true;
    if (Date.now() - this.hidAt < SAME_PRESS_MS) return true;
    if (!this.warm()) return false;
    if (!this.tall) await new Promise<void>((done) => (this.said.push(done), setTimeout(done, READY_MS)));
    const w = this.w;
    if (!w || w.isDestroyed() || !this.tall) return this.destroy(), false;
    // A second click while the first still waited for the page.
    if (w.isVisible()) return true;
    this.at = at;
    this.place();
    clearTimeout(this.keep);
    w.setOpacity(0);
    w.show();
    w.focus();
    setTimeout(() => !w.isDestroyed() && w.setOpacity(1), SETTLE_MS);
    return true;
  }

  /** Its page says how tall it is. */
  height(px: number) {
    if (!(px > 0)) return;
    this.tall = px;
    for (const done of this.said.splice(0)) done();
    if (this.w?.isVisible()) this.place();
  }

  hide() {
    if (!this.w || this.w.isDestroyed() || !this.w.isVisible()) return;
    this.hidAt = Date.now();
    this.w.hide();
    this.release();
  }

  destroy() {
    clearTimeout(this.keep);
    const w = this.w;
    this.w = null;
    this.loaded = "";
    this.tall = 0;
    if (w && !w.isDestroyed()) w.destroy();
  }

  /** Lets it go once it has been out of sight for a while: a page kept for good would hold its memory for nothing. */
  private release() {
    clearTimeout(this.keep);
    this.keep = setTimeout(() => !this.w?.isVisible() && this.destroy(), KEEP_MS);
  }

  private place() {
    if (!this.at || !this.w) return;
    this.w.setBounds(trayFrame(this.at, this.tall, screen.getDisplayMatching(this.at).workArea));
  }

  private make() {
    const mac = process.platform === "darwin";
    const w = new BrowserWindow({
      width: TRAY_PANEL.width,
      height: TRAY_PANEL.min,
      show: false,
      title: "Liner Code",
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: this.hooks.color(),
      // A panel takes the keyboard without bringing the app forward, so the app's window stays where it is behind yours.
      ...(mac ? { type: "panel" as const } : {}),
      webPreferences: { preload: this.hooks.preload, contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: this.hooks.inspect },
    });
    // Over a full-screen app too. Said without turning the app into one with no Dock icon and back, which would blink it.
    if (mac) w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    w.on("blur", () => this.hide());
    w.on("closed", () => this.w === w && this.destroy());
    const wc = w.webContents;
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-frame-navigate", (e) => e.preventDefault());
    wc.on("will-attach-webview", (e) => e.preventDefault());
    wc.on("render-process-gone", () => this.w === w && this.destroy());
    return (this.w = w);
  }
}
