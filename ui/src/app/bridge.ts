/*
  The native side. In the Electron shell (desktop/), calls go through window.linerShell, which
  its preload puts on the page; in the older Swift shell (mac/), through a WebKit message handler,
  coming back through window.__linerReply. In a plain browser (dev, or before a shell) each call
  falls back to what the web can do, or does nothing.
  A server's page (place.ts) runs in a frame of this Mac's window, which lends it the shell's own door for such a page (index.html):
  the shell does there only what is on a short list of its own (desktop window-state.ts PAGE_CALLS), whatever this file asks. What
  the shell would do on this Mac for the server (pick a folder for it, reveal or open a path it named, run a command in Terminal,
  keep a key in the keychain) is refused here first, and says so.
*/
import { toast } from "@liner/components/toast/toast";
import { getState } from "./engine";
import { goesOutside } from "./goes-outside.ts";
import type { WordAct, WordsAsk } from "./words-menu.ts";
import { keyRefusal, macOnlyWords, noPagesWords, onThisComputer, PLACE } from "./place.ts";
type Handler = { postMessage(m: unknown): void };
export type WindowState = { maximized: boolean; fullScreen: boolean; focused: boolean };
/** How the sign-in page inside the window stands (desktop signin-page.ts): whose page is on screen (`host`), or that nobody can be named for it (`nameless`), and how it ended (`left`). `escape`: the person pressed Escape in it. Never its address. */
export type SignInState = { id: number; host: string; nameless: boolean; loading: boolean; over: boolean; left?: "back" | "closed" | "google" | "failed"; escape?: true };
type Shell = {
  platform: string;
  clear?: boolean;
  call(method: string, params?: Record<string, unknown>): Promise<unknown>;
  onCommand(fn: (name: string) => void): (() => void) | void;
  onWindowState?(fn: (state: WindowState) => void): () => void;
  onSignIn?(fn: (state: SignInState) => void): () => void;
  onWords?(fn: (ask: WordsAsk) => void): () => void;
};
declare global {
  interface Window {
    linerShell?: Shell;
    webkit?: { messageHandlers?: { liner?: Handler } };
    __linerReply?: (id: number, ok: boolean, value: unknown) => void;
  }
}

const shell = () => window.linerShell;
const webkit = () => window.webkit?.messageHandlers?.liner;
export const isNative = () => Boolean(shell() || webkit());

const placeName = () => {
  const s = getState();
  return s.servers.find((x) => x.id === PLACE)?.name ?? s.server?.name ?? "your server";
};
/** Why a key can't be kept from this page, in a server's (none on this Mac): said before any key leaves the page. */
export const keyRefused = () => (PLACE ? keyRefusal(placeName()) : undefined);
/** In a server's page: says the press opens on this Mac, not on the server, and answers true, so the call does nothing. */
const onServer = () => {
  if (!PLACE) return false;
  toast(macOnlyWords(placeName()));
  return true;
};

/**
  Installs the GitHub CLI and signs it in, in a terminal: Homebrew on a Mac, winget on Windows,
  where the new gh isn't on that console's PATH yet, so it's run from where winget puts it.
*/
export const ghInstall = () => (shell()?.platform === "win32" ? 'winget install --id GitHub.cli -e && "%ProgramFiles%\\GitHub CLI\\gh.exe" auth login' : "brew install gh && gh auth login");

let seq = 1;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
window.__linerReply = (id, ok, value) => {
  const w = waiting.get(id);
  if (!w) return;
  waiting.delete(id);
  if (ok) w.resolve(value);
  else w.reject(new Error(String(value)));
};

function call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  const s = shell();
  if (s) return s.call(method, params) as Promise<T>;
  const h = webkit();
  if (!h) return Promise.reject(new Error("not native"));
  const id = seq++;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    h.postMessage({ id, method, params });
  });
}

export const bridge = {
  /** A folder picked in the system's open panel. */
  async pickFolder(): Promise<string | null> {
    // A folder of this Mac means nothing to a server's engine.
    if (onServer()) return null;
    if (isNative()) return call<string | null>("pickFolder");
    const p = window.prompt("The folder's full path");
    return p?.trim() || null;
  },
  /** `own`: news this window alone heard, a server's page in it, and not what every window of the app hears (the shell listens to one of them for that). */
  notify(title: string, body: string, threadId?: string, own?: boolean) {
    if (isNative()) return void call("notify", { title, body, threadId, own }).catch(() => {});
    if ("Notification" in window && Notification.permission === "granted" && document.hidden) new Notification(title, { body });
  },
  /** Another window of the app can be opened: the desktop app alone, from a page of this Mac's, which a new window is too. */
  opensWindows: () => Boolean(shell()) && !PLACE,
  /** A bot's chat in a window of its own; that window comes forward when it is open already. */
  botWindow: (bot: string, thread: string) => call<void>("botWindow", { bot, thread }),
  /** From a bot's own window: the app's window comes forward and does this (desktop window-state.ts forMain lists what it may be). */
  inMain(command: string) {
    if (isNative()) void call("inMain", { command }).catch(() => {});
  },
  /** Closes this window, when it is a bot's own (BotWindow.tsx). */
  closeWindow() {
    if (isNative()) void call("closeWindow").catch(() => {});
  },
  /** The language of the words, for the shell's own: its menus, its dialogs and what the menu bar item says (desktop/src/lang.ts). */
  language(language: string) {
    if (isNative()) void call("language", { language }).catch(() => {});
  },
  badge(count: number) {
    if (isNative()) void call("badge", { count }).catch(() => {});
  },
  /** The menu bar item: the sessions that work and the ones that need you; `running` also tells ⌘Q whether to ask first, and `keepAwake` whether the shell holds this computer awake meanwhile. */
  status(s: { show: boolean; keepAwake: boolean; working: { id: string; title: string }[]; needs: { id: string; title: string; waiting: boolean }[]; running: number; asking: string[] }) {
    if (isNative()) void call("status", s).catch(() => {});
  },
  /** From the panel under the menu bar item (tray/TrayPanel.tsx), which alone the shell answers: how tall it is, put it away, the app's window, quit. */
  tray: {
    height: (px: number) => isNative() && void call("trayHeight", { px }).catch(() => {}),
    hide: () => isNative() && void call("trayHide").catch(() => {}),
    open: () => isNative() && void call("trayOpen").catch(() => {}),
    quit: () => isNative() && void call("trayQuit").catch(() => {}),
  },
  reveal(path: string) {
    // A path a server named is the server's: on this Mac it is another file, or none.
    if (onServer()) return;
    if (isNative()) void call("reveal", { path }).catch(() => {});
  },
  /** Opens the folder in an editor, a terminal or Finder. */
  openIn(path: string, app: "finder" | "terminal" | "editor") {
    if (onServer()) return;
    if (isNative()) void call("openIn", { path, app }).catch(() => {});
  },
  /** Whether a file of a session can be opened in your editor: the Electron shell only (the Swift one and a browser can't). */
  opensFiles: () => Boolean(shell()),
  /**
    A file in your editor, its path relative to a session's folder, or to a project's when there's no
    session. The shell reads the folder from the engine and opens the file only when it sits inside it.
  */
  openFile(at: { threadId: string } | { projectId: string }, path: string): Promise<void> {
    // The shell reads the folder from this Mac's engine, which has no such session: refused in words.
    if (PLACE) return Promise.reject(new Error(macOnlyWords(placeName())));
    return call<void>("openFile", { ...at, path });
  },
  /** Runs a sign-in command in Terminal, where the tool can ask for what it needs. */
  runInTerminal(command: string) {
    // A sign-in or an install run here would be this Mac's, never the server's.
    if (onServer()) return;
    if (isNative()) return void call("runInTerminal", { command }).catch(() => {});
    void navigator.clipboard?.writeText(command);
  },
  /** The app icon can be picked: the Mac app in Electron, whose Dock wears it. */
  dressesDock: () => shell()?.platform === "darwin",
  /** The Dock icon's finish (app-icon.ts), after setting it to `icon` when one is given. */
  appIcon(icon?: string): Promise<unknown> {
    return call("appIcon", icon ? { icon } : {});
  },
  /** The menu bar's shortcuts, by command ("" takes one away), so they match yours. */
  setMenuKeys(keys: Record<string, string>) {
    if (isNative()) void call("setMenuKeys", { keys }).catch(() => {});
  },
  /**
    Which face the window shows: File › New reads "New Design" in Liner Design, "New Scan" in Liner Security, "New Session" in Liner Code (the same ⌘N).
    `design`: a design shows in Liner Design, so File › Close Design takes ⌘W and Close Window ⇧⌘W.
  */
  setMenuFace(face: "code" | "design" | "security", design = false) {
    if (isNative()) void call("setMenuFace", { face, design }).catch(() => {});
  },
  /** A part of the window, as a PNG in base64 (the rect in page pixels), drawn `size` big when given. */
  snapshot(rect: { x: number; y: number; width: number; height: number }, size?: { width: number; height: number }): Promise<string> {
    return call<string>("snapshot", size ? { ...rect, outWidth: size.width, outHeight: size.height } : rect);
  },
  /** A local page drawn in a window nobody sees, as a PNG in base64: the Browser's, when it's out of sight. `look`: with what all of it showed right before and right after. */
  shotUrl(url: string, width: number, height: number, look = false): Promise<{ png: string; looks?: [unknown, unknown] }> {
    return call<{ png: string; looks?: [unknown, unknown] }>("shotUrl", { url, width, height, look });
  },
  /** A page or a design of the Library as a still picture, a JPEG in base64 at the screen's own pixels. `short`: something it names on the internet didn't come. */
  still(url: string, width: number, height: number, kind: "page" | "design"): Promise<{ jpg: string; short: boolean }> {
    return call<{ jpg: string; short: boolean }>("still", { url, width, height, kind });
  },
  /** A page of this Mac drawn out of sight as tall as it is (a design, for its agent), with the errors it logged. */
  shotPage(url: string, width: number, height: number): Promise<{ png: string; errors: string[]; height: number }> {
    return call<{ png: string; errors: string[]; height: number }>("shotPage", { url, width, height });
  },
  openExternal(url: string) {
    // The person's press on an address the server named: out by the window's own way (desktop outward.ts), and never to a page of this Mac's.
    if (PLACE) return void (onThisComputer(url) ? toast(noPagesWords(placeName())) : /^(https?|mailto):/i.test(url) && window.open(url, "_blank", "noopener"));
    if (isNative()) return void call("openExternal", { url }).catch(() => {});
    window.open(url, "_blank", "noopener");
  },
  /**
    A sign-in page of the web shown inside this window, over the place the app's page leaves for it (bots/apps/SignInFrame.tsx). The shell
    holds it apart from everything of the app's; from here it is only opened, placed and closed. In the Electron shell alone, and never for
    a server's page, whose sign-ins aren't this computer's.
  */
  signIn: {
    can: () => Boolean(shell()?.onSignIn) && !PLACE,
    open: (id: number, url: string, at: { x: number; y: number; width: number; height: number }) => call<void>("signInOpen", { id, url, at }),
    place: (at: { x: number; y: number; width: number; height: number } | null) => void call("signInPlace", { at }).catch(() => {}),
    back: () => void call("signInBack").catch(() => {}),
    /** The keyboard into the page, or out of it; `out`: only that way. */
    focus: (out = false) => void call("signInFocus", { out }).catch(() => {}),
    close: () => void call("signInClose").catch(() => {}),
    on: (fn: (state: SignInState) => void) => shell()?.onSignIn?.(fn) ?? (() => {}),
  },
  /**
    The menu of a right-click on words or a field (WordsMenu.tsx): in the Electron shell the app's own page draws it, and the shell does
    what was picked, once for each right-click it told of. A server's page keeps the system's menu, as a page in the Browser does.
  */
  words: {
    on: (fn: (ask: WordsAsk) => void) => (PLACE ? undefined : shell()?.onWords?.(fn)) ?? (() => {}),
    pick: (id: number, act: WordAct, at = 0) => void call("words", { id, act, at }).catch(() => {}),
  },
  /** This window comes to the front: something that was finished in the browser goes on here. */
  comeForward() {
    if (shell() && !PLACE) void call("comeForward").catch(() => {});
  },
  /** The page can quit the app: in the Electron shell alone; a browser's tab is closed by its own means. */
  canQuit: () => Boolean(shell()),
  /** Quits the app as ⌘Q does, which asks first while work is going. */
  quit() {
    if (shell()) void call("quit").catch(() => {});
  },
  /** Quits and opens Liner Code again (Start without add-ons). False where the shell can't, and nothing happens. */
  async relaunch() {
    if (!isNative()) return false;
    return call("relaunch", {}).then(
      () => true,
      () => false,
    );
  },
  /** Keeps a key in the keychain; the engine gets it in memory only. */
  async keychainSet(account: string, key: string | null) {
    // The keychain is this Mac's, and its engine takes the key from it: never while the page talks to a server.
    const no = keyRefused();
    if (no) throw new Error(no);
    if (isNative()) await call("keychainSet", { account, key });
  },
  /**
    The window's material: solid, or the whole window see-through to the desktop, crisp (clear)
    or blurred (frost). `ground`: the page's ground as a CSS colour, which the
    shell's boot screen paints at the next launch.
  */
  setMaterial(material: "solid" | "clear" | "frost", ground?: string) {
    if (isNative()) void call("setMaterial", { material, ground }).catch(() => {});
  },
  setAppearance(theme: "light" | "dark" | "system") {
    if (isNative()) void call("setAppearance", { theme }).catch(() => {});
  },
  /** The microphone's own page in the system's settings, to allow it after a no (voice/Setup.tsx). */
  micSettings() {
    if (!this.canMicSettings()) return false;
    void call("micSettings").catch(() => {});
    return true;
  },
  /** Not from a server's page: what one may ask of this computer is a list of one (desktop window-state.ts PAGE_CALLS), and stays it. */
  canMicSettings: () => isNative() && !PLACE,
  haptic() {
    if (isNative()) void call("haptic").catch(() => {});
  },
  /** Quits and opens the downloaded update in this app's place. */
  installUpdate(): Promise<void> {
    return call<void>("installUpdate");
  },
};

// Electron's preload hands menu commands over; they go out as the same events the Swift shell sent.
// Keep one active subscription across hot module reloads so commands never fire twice.
const prevOff = (window as { __linerCmdOff?: (() => void) | void }).__linerCmdOff;
prevOff?.();
// The menu's commands are the window's: a server's page in it hears none.
if (!PLACE) (window as { __linerCmdOff?: (() => void) | void }).__linerCmdOff = window.linerShell?.onCommand((name) => window.dispatchEvent(new CustomEvent("liner:command", { detail: name })));

/** Subscribes to native window maximize/fullscreen/focus transitions when running inside Electron. */
export function onWindowState(fn: (state: WindowState) => void) {
  return window.linerShell?.onWindowState?.(fn) ?? (() => {});
}

/** Menu-bar commands from the shell, like ⌘N or ⌘K, arrive as liner:command events. */
export function onCommand(fn: (name: string) => void) {
  const h = (e: Event) => fn((e as CustomEvent<string>).detail);
  window.addEventListener("liner:command", h);
  return () => window.removeEventListener("liner:command", h);
}

/**
  The window moves by its top bar. WebKit has no drag regions, so a press on an empty part of
  an element marked data-drag asks the shell to drag the window; a double press zooms it.
  Electron has drag regions: app.css marks the same elements, and macOS does the rest.
*/
export function enableWindowDrag() {
  if (!webkit()) return;
  const onDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement | null;
    if (!t?.hasAttribute("data-drag")) return;
    if (e.detail === 2) void call("zoomWindow").catch(() => {});
    else void call("dragWindow").catch(() => {});
  };
  window.addEventListener("mousedown", onDown);
}

/**
  Fields here talk to agents, so the system's writing suggestions stay out of them: every text
  field gets writingsuggestions="false" the moment it takes focus (the shell turns Writing Tools off).
*/
export function quietFields() {
  window.addEventListener(
    "focusin",
    (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT") && !t.hasAttribute("writingsuggestions")) t.setAttribute("writingsuggestions", "false");
    },
    true,
  );
}

/** The keys that move the focus: after one of them a focus ring is wanted (ringsForKeys). */
const MOVES = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

/**
  The focus ring is for moving about with the keyboard, and the browser alone doesn't keep to that: once any key goes down,
  a bare Shift or ⌘ too (a screenshot's shortcut), it rings whatever was clicked last, and whatever a script focuses next.
  So a source clicked in the model picker's card got a blue ring a moment later, seemingly by itself. The page says which
  input came last, `data-pointer` on its root after a press and gone at the next key that moves the focus (MOVES), and
  app.css draws no ring on a row or button while it's there.
*/
export function ringsForKeys() {
  const root = document.documentElement;
  window.addEventListener("pointerdown", () => root.setAttribute("data-pointer", ""), true);
  window.addEventListener("keydown", (e) => MOVES.has(e.key) && root.removeAttribute("data-pointer"), true);
}

/** Whether the keyboard moved the focus last, not a press. */
export const byKeys = () => !document.documentElement.hasAttribute("data-pointer");

/**
  In the app, a right-click on the page's chrome opens nothing: no browser menu over buttons,
  cards or the routine canvas. Text you selected and fields you type in keep Copy and Paste,
  and anything with a menu of its own (a session row) has already handled the click. A field you type in has its menu wherever it
  stands: a row being renamed would open its own over the name, which closes and saves half-typed as the keyboard leaves it.
  (Not the Terminal's hidden field, which its own code puts under the pointer.)
*/
export function quietMenus() {
  document.addEventListener("contextmenu", (e) => (e.target as Element | null)?.closest?.("input, textarea, [contenteditable=''], [contenteditable='true']") && !(e.target as Element).closest(".xterm") && e.stopPropagation(), true);
  if (!isNative()) return;
  document.addEventListener("contextmenu", (e) => {
    if (e.defaultPrevented) return;
    const t = e.target as HTMLElement | null;
    const editable = t?.closest("input, textarea, [contenteditable=''], [contenteditable='true']");
    const selected = (window.getSelection()?.toString() ?? "").trim().length > 0;
    if (!editable && !selected) e.preventDefault();
  });
}

/*
  A link of the app's own that opens outside (a chat's, a pull request's) goes by the bridge. The shell lets a page open the person's
  browser only on their press in that page (desktop/src/outward.ts), and a link with no referrer doesn't say which page asked.
*/
if (typeof document !== "undefined")
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[target=_blank]") as HTMLAnchorElement | null;
    if (!a || e.defaultPrevented || !isNative() || !goesOutside(a.href)) return;
    e.preventDefault();
    bridge.openExternal(a.href);
  });
