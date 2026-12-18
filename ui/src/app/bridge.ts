/*
  The native side. In the Electron shell (desktop/), calls go through window.linerShell, which
  its preload puts on the page; in the older Swift shell (mac/), through a WebKit message handler,
  coming back through window.__linerReply. In a plain browser (dev, or before a shell) each call
  falls back to what the web can do, or does nothing.
  A window that looks at a server's engine (place.ts) still runs in this Mac's shell: what the shell would do on this Mac for the
  server (pick a folder for it, reveal or open a path it named, run a command in Terminal, keep a key in the keychain) does
  nothing there, and says so.
*/
import { toast } from "@liner/components/toast/toast";
import { getState } from "./engine";
import { keyRefusal, macOnlyWords, readPlace } from "./place.ts";
type Handler = { postMessage(m: unknown): void };
export type WindowState = { maximized: boolean; fullScreen: boolean; focused: boolean };
type Shell = {
  platform: string;
  clear?: boolean;
  call(method: string, params?: Record<string, unknown>): Promise<unknown>;
  onCommand(fn: (name: string) => void): (() => void) | void;
  onWindowState?(fn: (state: WindowState) => void): () => void;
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

/** The server this window looks at, read once as it opens (a change of place reloads the window); "" on this Mac. */
const PLACE = readPlace(typeof sessionStorage === "undefined" ? undefined : sessionStorage);
const placeName = () => {
  const s = getState();
  return s.servers.find((x) => x.id === PLACE)?.name ?? s.server?.name ?? "your server";
};
/** Why a key can't be kept from this window, on a server's (none on this Mac): said before any key leaves the page. */
export const keyRefused = () => (PLACE ? keyRefusal(placeName()) : undefined);
/** On a server's window: says the press opens on this Mac, not on the server, and answers true, so the call does nothing. */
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
  notify(title: string, body: string, threadId?: string) {
    if (isNative()) return void call("notify", { title, body, threadId }).catch(() => {});
    if ("Notification" in window && Notification.permission === "granted" && document.hidden) new Notification(title, { body });
  },
  badge(count: number) {
    if (isNative()) void call("badge", { count }).catch(() => {});
  },
  /** The menu bar item: the sessions that work and the ones that need you; `running` also tells ⌘Q whether to ask first. */
  status(s: { show: boolean; working: { id: string; title: string }[]; needs: { id: string; title: string; waiting: boolean }[]; running: number; asking: string[] }) {
    if (isNative()) void call("status", s).catch(() => {});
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
  /** A local page drawn in a window nobody sees, as a PNG in base64: the Browser's, when it's out of sight. */
  shotUrl(url: string, width: number, height: number): Promise<string> {
    return call<string>("shotUrl", { url, width, height });
  },
  /** A page of this Mac drawn out of sight as tall as it is (a design, for its agent), with the errors it logged. */
  shotPage(url: string, width: number, height: number): Promise<{ png: string; errors: string[]; height: number }> {
    return call<{ png: string; errors: string[]; height: number }>("shotPage", { url, width, height });
  },
  openExternal(url: string) {
    if (isNative()) return void call("openExternal", { url }).catch(() => {});
    window.open(url, "_blank", "noopener");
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
    or blurred (frost). `ground`: see-through, the page's ground as a CSS colour, which the
    shell's boot screen paints at the next launch.
  */
  setMaterial(material: "solid" | "clear" | "frost", ground?: string) {
    if (isNative()) void call("setMaterial", { material, ground }).catch(() => {});
  },
  setAppearance(theme: "light" | "dark" | "system") {
    if (isNative()) void call("setAppearance", { theme }).catch(() => {});
  },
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
(window as { __linerCmdOff?: (() => void) | void }).__linerCmdOff = window.linerShell?.onCommand((name) => window.dispatchEvent(new CustomEvent("liner:command", { detail: name })));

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

/**
  In the app, a right-click on the page's chrome opens nothing: no browser menu over buttons,
  cards or the routine canvas. Text you selected and fields you type in keep Copy and Paste,
  and anything with a menu of its own (a session row) has already handled the click.
*/
export function quietMenus() {
  if (!isNative()) return;
  document.addEventListener("contextmenu", (e) => {
    if (e.defaultPrevented) return;
    const t = e.target as HTMLElement | null;
    const editable = t?.closest("input, textarea, [contenteditable=''], [contenteditable='true']");
    const selected = (window.getSelection()?.toString() ?? "").trim().length > 0;
    if (!editable && !selected) e.preventDefault();
  });
}
