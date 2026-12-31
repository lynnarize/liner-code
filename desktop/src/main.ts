/*
  Liner Code's desktop shell, on Electron. It does what the Swift shell in mac/ did: one window
  the app draws in (the engine serves it on 127.0.0.1), the engine as a child process, the
  see-through window, the menu bar with your keys, notifications and the Dock badge,
  keys kept encrypted, Terminal and Finder. The page asks for these over one IPC channel
  ("liner") with the same methods it sent the Swift shell; preload.ts is its side of it.
*/
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerMonitor, powerSaveBlocker, screen, session, shell, systemPreferences, type MenuItemConstructorOptions, type NativeImage, type Rectangle, type WebFrameMain } from "electron";
import { exec, execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, release } from "node:os";
import { basename, delimiter, join, normalize } from "node:path";
import { repoName } from "../../contracts/src/index.ts";
import { sealedFrame } from "../../contracts/src/panel.ts";
import { type Pressed, Presses, presses } from "./outward.ts";
import { lookAt } from "./page-look.ts";
import { mayAsk, micSettings } from "./permissions.ts";
import { dockIcon, isAppIcon, type AppIcon } from "./app-icon";
import { claimsScheme, extractLaunchTarget, launchQuestion, parseDeepLink, type LaunchTarget } from "./deeplink";
import { heldOnYou, openAsk, quitQuestion, QuitWhenDone, type Live } from "./finish";
import { afterCrash, BOT_WINDOW, botFrame, BotWindows, closeOf, fitsIn, forMain, hideEvery, isId, leavesItsPlace, MenuFaces, PAGE_CALLS, saysItself, senderOf, TRAY_CALLS } from "./window-state";
import { copyItem, editMenu, textActions } from "./edit-menu";
import { fileIn, folderOf, openAsText, openIn as openInWith, type Opener } from "./editor";
import { Engine, keptEnvironment, keptOf, loginEnvironment, logFile, previousLogFile, whoami, type Paths } from "./engine";
import { KEEP_COMPILED, useCompiledCode } from "./code-cache";
import { keepAliveAfterLastGpuFallback } from "./gpu";
import { Keys } from "./keys";
import { mac, type Rect } from "./mac";
import { headerOf, mayLoad, stillHeaders, turnedAway, type StillKind } from "./still.ts";
import { holdSleep, tripsOn } from "./sleep";
import { bootGround, groundOf, materialOf, seeThrough, type Material } from "./material";
import { oldScripts, writeScript } from "./temp";
import { SignInPage } from "./signin-page";
import { standInOf } from "./signin-rules.ts";
import { cmdScript, shellScript } from "./terminal-script";
import { speak } from "./lang";
import { StatusItem, type TrayStatus } from "./tray";
import { TrayPanel } from "./tray-panel";
import { WordsMenu } from "./words-menu";
import { bundlePath, install as installUpdate } from "./update";

app.setName("Liner Code");
// A test home (LINER_HOME) keeps the shell's own data apart too, and runs beside your app.
app.setPath("userData", process.env.LINER_HOME ? join(process.env.LINER_HOME, "shell") : join(app.getPath("appData"), "Liner Code"));

const isMac = process.platform === "darwin";
const isWin = process.platform === "win32";
// Windows shows notifications, and groups the taskbar button, by this id; a Start menu shortcut
// has to carry the same one for a notification to show at all (startMenu puts it there).
if (isWin) app.setAppUserModelId("app.liner.code");

/**
  The Start menu shortcut, with the app's id, pointed at wherever this copy now is (a moved folder
  moves it). The setup (scripts/windows/liner-code.nsi) puts in this same one, by name and folder,
  but stock NSIS can't give it the id, so the app writes it again at every launch; a copy from the
  zip has no setup, so this is its only shortcut.
*/
function startMenu() {
  if (!isWin || !app.isPackaged) return;
  const lnk = join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "Liner Code.lnk");
  try {
    shell.writeShortcutLink(lnk, existsSync(lnk) ? "replace" : "create", { target: process.execPath, appUserModelId: "app.liner.code", description: "Liner Code" });
  } catch {
    // no shortcut: everything but notifications still works
  }
}
// The Web Inspector and the page's reload are for building Liner Code, not for using it.
const inspect = process.env.LINER_INSPECT === "1";
// While developing: the Vite server, and an engine you run yourself (npm run dev).
const devUrl = process.env.LINER_UI_URL;

// A second copy hands over to the first (second-instance shows its window) and starts nothing of its own:
// quit() isn't at once, and on Windows, where nothing else stops a second launch, it could still open
// a window and a second engine.
const firstCopy = app.requestSingleInstanceLock();
if (!firstCopy) app.quit();
keepAliveAfterLastGpuFallback(app);
useCompiledCode(app);
/**
  Started now, before Electron is ready, since neither needs it: your login shell's environment (its
  rc files can take a second or two) and your name and the computer's. The window doesn't wait on either, nor does the engine from the
  second launch on: it starts on what they were at the last one (prefs.login) and is told what they are now.
*/
const envAtLaunch = firstCopy ? loginEnvironment(() => prefs.login?.env) : undefined;
const whoAtLaunch = firstCopy ? whoami() : undefined;

let win: BrowserWindow | null = null;
/** All open Liner Code windows, keyed by BrowserWindow id so secondary windows and pop-outs work beside the primary window. */
const windows = new Map<number, BrowserWindow>();
/** Those of them that show one bot's chat (New window in the Bots list): each closes on its own, and `win` is never one of them. */
const botWindows = new BotWindows<BrowserWindow>();
/** Deep-link or folder target received before the window finished loading. */
let pendingTarget: LaunchTarget | null = null;
let quitting = false;
/** A downloaded update is being put in; quitting doesn't start it again. */
let updating = false;
let loaded = false;
/** Your shell's environment, read once at launch; a report looks for the tools on its PATH. */
let shellEnv: NodeJS.ProcessEnv | undefined;
const engine = new Engine();
const keys = new Keys(app.getPath("userData"));
// Vault's key goes to the engine with the others, on its stdin (engine.ts), and never to the page.
engine.vaultKey = () => keys.vault(vaultThere());
engine.keepVaultKey = () => keys.keepVault();
engine.stuckKeys = () => keys.stuck;
/** Whether Vault holds anything (engine/src/vault-box.ts). A place that can't be looked in may, so its key is asked for. */
function vaultThere() {
  try {
    return statSync(join(process.env.LINER_HOME || join(homedir(), ".liner-code"), "vault", "vault.json"), { throwIfNoEntry: false }) !== undefined;
  } catch {
    return true;
  }
}
/** What the page reads as window.__LINER__ before its scripts run. */
const boot = { base: "", token: "", machine: "This Mac", user: "", /** The language chosen, for a page whose own storage doesn't have it (ui/index.html): the engine came back at another address. */ language: "en" as string, /** The app has never run here before: the window opens on the first-time setup's cover (bootPage, ui/index.html). */ first: false };

// ---------- What the shell remembers: the window's place, the material and the engine's port ----------

/**
  `port` is asked for again at the next launch: the page's address includes it, and what the
  page keeps (folds, choices) is kept per address, so a new port each launch would forget it all.
*/
type Prefs = { /** The language of the app's words, as the page last said it, so the menus have it from the start. */ language?: string; material?: string; /** Settings' Mode, when it isn't the system's. */ appearance?: "light" | "dark"; /** What the page was last painted on, and whether the window was dark then: for the next launch's boot screen (material.ts bootGround). */ ground?: string; groundDark?: boolean; bounds?: Rectangle; maximized?: boolean; /** Where a bot's own window was last left. */ botBounds?: Rectangle; port?: number; /** From before it was Settings' switch alone (carryKeepAwake). */ keepAwake?: boolean; /** The app icon's finish, picked in Settings › Appearance (app-icon.ts). */ icon?: AppIcon; /** What your shell gave at the last launch (engine.ts keptOf) and your name then, for the engine to start on. */ login?: { env: Record<string, string>; user: string; machine: string } };
const prefsFile = () => join(app.getPath("userData"), "shell.json");
let prefs: Prefs = {};
let saveTimer: NodeJS.Timeout | undefined;
/** Whether it has run before: it has a shell.json from its first launch on, and one that came from the older shell has only the engine's data. */
const ranBefore = () => existsSync(prefsFile()) || existsSync(join(process.env.LINER_HOME || join(homedir(), ".liner-code"), "state.json"));
const loadPrefs = () => {
  // Asked before anything here writes one. True until the app's page has loaded once (createWindow).
  boot.first = !ranBefore();
  try {
    prefs = JSON.parse(readFileSync(prefsFile(), "utf8")) as Prefs;
  } catch {
    prefs = {};
  }
  speak((boot.language = prefs.language === "id" ? "id" : "en"));
};
const savePrefs = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    // Whole or not at all: a crash mid-write would forget the port, and with it all the page keeps per address.
    try {
      writeFileSync(`${prefsFile()}.tmp`, JSON.stringify(prefs, null, 2));
      renameSync(`${prefsFile()}.tmp`, prefsFile());
    } catch (e) {
      console.error("[shell] couldn't save the window's place:", e);
    }
  }, 300);
};

/** The saved frame, if it still fits on a screen you have. */
function visibleBounds(b?: Rectangle) {
  if (!b) return undefined;
  const d = screen.getDisplayMatching(b).workArea;
  return b.width >= 880 && b.height >= 580 && fitsIn(b, d) ? b : undefined;
}

// ---------- The window ----------

// Where the traffic lights go: centred on the page's 46px top row, which starts at the window's 8px
// gap, so their centre is 31px from the top (y is their top edge; they're 14px high), the one line the
// window's four buttons and the page's title share, with the list beside the rail shown or hidden. (The
// older Swift shell, mac/, still puts them at 28.)
const LIGHTS = { x: 20, y: 24 };
// The app's mark, Bend, where the page's own boot screen keeps it (App.tsx, Boot), under the name, so it doesn't jump when that loads.
// It comes in here, once, with a short fade and rise, and its far arm breathes softly until the page takes over, which only goes on
// breathing. Over the desktop (a see-through window) it's on a tint of the window's colour, as the page will be, not on nothing.
// The very first launch ever shows the first-time setup's cover instead, alone: the setup's opening brings the mark in on it. One that
// takes long (a slow shell, a slow disk) says it is starting, after a moment, so a usual one shows nothing but the cover.
const COVER = "radial-gradient(130% 150% at 100% 0%, #cfe3ff 0%, #81b4ff 20%, #2b82ff 42%, #0067ff 58%, #0050d8 78%, #002f9c 100%)";
const coverPage = () => `<html><head><style>
body{margin:0;height:100vh;background:${COVER}}
p{position:fixed;inset:calc(50% + 24px) 0 auto;margin:0;text-align:center;font:500 13px/20px system-ui;color:#fff;opacity:0;animation:say 400ms ease 2500ms forwards}
@media (prefers-reduced-motion:reduce){p{animation-duration:1ms}}
@keyframes say{to{opacity:.9}}
</style></head><body role="status" aria-label="Liner Code is opening"><p>${starting()}</p></body></html>`;
const starting = () => "Starting…";
const bootPage = (ground: string) => `<html><head><style>
body{margin:0;height:100vh;background:${ground}}
svg{position:fixed;top:calc(50% + 24px);left:50%;width:30px;height:30px;translate:-50% 0;overflow:visible;animation:rise 420ms cubic-bezier(.2,0,0,1) backwards}
.far{animation:breathe 1.8s ease-in-out 420ms infinite alternate}
@media (prefers-reduced-motion:reduce){svg,.far{animation:none}}
@keyframes rise{from{opacity:0;transform:translateY(8px)}}
@keyframes breathe{to{fill-opacity:.45}}
</style></head><body role="status" aria-label="Starting the engine"><svg viewBox="0 0 128 128" aria-hidden="true"><path class="far" d="M52 18H88L124 54V110L75 61L70 56Z" fill="#81b4ff"/><path d="M4 66L52 18H88L103 33L26 110H4Z" fill="#0067ff"/><path d="M52 18H88L70 36Z" fill="#4391ff"/></svg></body></html>`;

let material: Material = "solid";

/** The system's window colour, which shows around the page's paper while the material is Solid. */
function windowColor() {
  if (isMac) {
    const c = systemPreferences.getColor("window-background");
    if (/^#[0-9a-f]{6}/i.test(c)) return c.slice(0, 7);
  }
  return nativeTheme.shouldUseDarkColors ? "#1e1e1e" : "#ececec";
}

/**
  What sits behind the transparent page: solid, or the desktop itself, crisp (clear) or blurred
  (frost). With the addon the window stays opaque for solid; for clear and frost it lets the window
  go transparent, the page tinting itself, with nothing behind it or a blur behind it all. Clear
  and frost need the addon: Electron alone left the window black behind the page, so there
  they're solid, and the page doesn't offer Desktop (boot's `clear`). Each window has its own.
*/
function applyMaterial(w: BrowserWindow) {
  if (w.isDestroyed() || !isMac) return;
  // Full screen puts the window in a space of its own, with nothing of the desktop behind it (a
  // clear window shows the space's black there), so see-through is solid until it leaves.
  if (mac) return mac.backdrop(w.getNativeWindowHandle(), seeThrough(material) && w.isFullScreen() ? "solid" : material);
  w.setBackgroundColor(windowColor());
}
/** A material picked in Settings goes on every window, not only the one it was picked in. */
const applyMaterialEverywhere = () => {
  for (const w of windows.values()) applyMaterial(w);
};

/**
  --lc-lights-y is the traffic lights' centre from the top, --lc-lights-x where they end (0 in full
  screen, where they're hidden: macOS moves them into a title bar of its own, so they aren't read there).
*/
let lastLights = { x: LIGHTS.x + 54, y: LIGHTS.y + 7 };
function lights(w: BrowserWindow | null) {
  if (!isMac) return { x: 0, y: LIGHTS.y + 7 };
  if (w && !w.isDestroyed() && w.isFullScreen()) return { x: 0, y: lastLights.y };
  const real = w && !w.isDestroyed() && mac?.lights(w.getNativeWindowHandle());
  if (real) lastLights = real;
  return lastLights;
}
/** Each window's own lights, to its own page: sent to the focused window alone, a New Window that loaded while another had focus never heard its own. */
const syncLights = (w: BrowserWindow) => !w.isDestroyed() && w.webContents.send("liner:lights", lights(w));

// Electron says yes to every permission a page asks for unless told otherwise: permissions.ts has what the app's own page gets,
// and every other page, the Browser surface's dev servers included, gets no.
let appOrigin = "";
function guardPermissions() {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done, details) => {
    if (!mayAsk(permission, details.requestingUrl, appOrigin, "mediaTypes" in details ? details.mediaTypes : undefined)) return done(false);
    // macOS asks the person once, in its own words, and remembers: without a yes there the page would hear silence.
    if (permission === "media" && isMac) return void systemPreferences.askForMediaAccess("microphone").then(done, () => done(false));
    done(true);
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin, details) => mayAsk(permission, details.requestingUrl ?? origin, appOrigin, [details.mediaType]));
}

/** A page of this Mac's, or of a computer's brought here under a name of its own (engine/src/env-reach.ts): every name under localhost is this Mac. */
const isLocal = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === "data:" || u.protocol === "about:" || u.hostname === "127.0.0.1" || u.hostname === "localhost" || /^[a-z0-9-]+\.localhost$/.test(u.hostname);
  } catch {
    return false;
  }
};
/** A srcdoc frame, or a panel's, sending itself anywhere but where it is. */
const sealed = (e: { url: string; frame?: { url: string } | null }) => sealedFrame(e.frame?.url, e.url, appOrigin);
/** The app's own page: the engine's origin, or the dev server's (LINER_UI_URL). */
const ours = (url: string) => {
  try {
    return !!appOrigin && new URL(url).origin === appOrigin;
  } catch {
    return false;
  }
};

/** A window of the app: the first, another of the same (`secondary`), or one that shows a bot's chat alone (`bot`). All get the same page, the same preload and the same guards. */
function createWindow(secondary = false, bot?: { bot: string; thread: string }) {
  const kept = bot ? prefs.botBounds : undefined;
  const bounds = bot ? botFrame(kept, botWindows.all.filter((x) => !x.isDestroyed()).map((x) => x.getNormalBounds()), (kept ? screen.getDisplayMatching(kept) : screen.getPrimaryDisplay()).workArea) : !secondary ? visibleBounds(prefs.bounds) : undefined;
  const w = new BrowserWindow({
    ...(bounds ?? (bot ? { width: BOT_WINDOW.width, height: BOT_WINDOW.height } : { width: 1360, height: 860 })),
    minWidth: bot ? BOT_WINDOW.minWidth : 880,
    minHeight: bot ? BOT_WINDOW.minHeight : 580,
    show: false,
    title: "Liner Code",
    // With the addon the page is transparent (the window behind it stays opaque, in the system's
    // window colour): Vibrancy here only serves that, and the addon hides Electron's full-window view.
    backgroundColor: mac ? "#00000000" : windowColor(),
    // Elsewhere the system's own frame and title bar (the page leaves no room for window buttons
    // over its top right), its menu bar shown while Alt is held; the keys work either way.
    ...(isMac ? { titleBarStyle: "hidden" as const, trafficLightPosition: LIGHTS, vibrancy: mac ? ("sidebar" as const) : undefined } : { autoHideMenuBar: true }),
    webPreferences: { preload: join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: inspect, ...KEEP_COMPILED },
  });
  windows.set(w.id, w);
  if (bot) botWindows.add({ ...bot, w });
  else if (!win || !secondary) win = w;
  const emitWindowState = () => {
    if (w.isDestroyed()) return;
    wc.send("liner:windowState", { maximized: w.isMaximized(), fullScreen: w.isFullScreen(), focused: w.isFocused() });
  };
  // The menu's commands and a link go to a window of the app, never to a bot's: that one has no lists and no pages.
  w.on("focus", () => (bot || (win = w), emitWindowState(), menuFaces.focus(w.id) && buildMenu()));
  w.on("blur", emitWindowState);
  w.on("maximize", emitWindowState);
  w.on("unmaximize", emitWindowState);
  applyMaterial(w);

  const wc = w.webContents;
  // Showing the window makes it opaque again, so the material goes back on each time it's shown
  // (on launch, from the Dock, from a second launch); without this, Desktop never showed through.
  w.on("show", () => applyMaterial(w));
  w.once("ready-to-show", () => {
    // Maximized only now: maximize() shows a hidden window, which would show it before its first paint.
    // It was made at its normal frame, so leaving maximized goes back there.
    if (!secondary && !bot && prefs.maximized) w.maximize();
    w.show();
    app.focus({ steal: true });
  });
  wc.on("did-finish-load", () => {
    // The app's page has been here, so whatever loads next isn't the first launch: the page again, another window, or the page of an
    // engine that came back at another address, where nothing the page kept is found.
    if (ours(wc.getURL())) boot.first = false;
    syncLights(w);
    emitWindowState();
    if (pendingTarget && !bot) {
      const target = pendingTarget;
      pendingTarget = null;
      dispatchLaunchTarget(target);
    }
  });
  // The material again on the way in and out of full screen: a see-through window is solid while
  // it's full screen (applyMaterial).
  w.on("enter-full-screen", () => (syncLights(w), applyMaterial(w), emitWindowState()));
  // Electron puts the lights back only after the window has left full screen.
  w.on("leave-full-screen", () => (setTimeout(() => syncLights(w), 300), applyMaterial(w), emitWindowState()));
  const keepFrame = () => {
    if (w.isFullScreen()) return;
    if (bot) prefs.botBounds = w.getNormalBounds();
    if (bot) return savePrefs();
    if (secondary) return;
    prefs.maximized = w.isMaximized();
    if (!prefs.maximized) prefs.bounds = w.getNormalBounds();
    savePrefs();
  };
  w.on("resize", keepFrame);
  w.on("move", keepFrame);

  // Closing the last window open on Mac keeps the app (and its sessions) running; any other window closes (window-state.ts closeOf).
  // A bot's window just closes, and doesn't count: the app's own window is what keeps it here.
  w.on("close", (e) => {
    if (bot) return;
    const then = closeOf({ open: botWindows.mains(windows.values()).length, quitting, mac: isMac });
    if (then === "close") return;
    // Elsewhere closing the window quits, so it asks first while sessions work, as quitting does:
    // asked after the window has gone, Cancel would leave the app running with no window.
    if (then === "ask") {
      if (holdQuit()) e.preventDefault();
      return;
    }
    e.preventDefault();
    if (w.isFullScreen()) {
      w.once("leave-full-screen", () => w.hide());
      w.setFullScreen(false);
    } else w.hide();
  });
  w.on("closed", () => {
    windows.delete(w.id);
    menuFaces.forget(w.id);
    if (bot) return botWindows.forget(w);
    const left = botWindows.mains(windows.values());
    if (win === w) win = left[0] ?? null;
    // Elsewhere closing the last window of the app quits it, and a bot's window left open would keep it running with no way back in.
    if (!isMac && !left.length) for (const b of botWindows.all) if (!b.isDestroyed()) b.close();
    // The panel under the menu bar item, out of sight, would keep it running as well.
    if (!isMac && !left.length) trayPanel.destroy();
  });

  // Links out of the app open in your browser; the app itself stays on the engine's origin. A link
  // that asks for a new window (target="_blank", like the PR card's View pull request) does too.
  // From a page the window shows (the Browser's, a live frame's, a server's, which is on the app's own origin) only on the person's own press in it (outward.ts).
  const pressed = new Presses();
  const originOf = (url: string) => URL.parse(url)?.origin;
  /** The pages the window shows: the frames right under the app's page. */
  const pages = () => wc.mainFrame.frames.flatMap((f) => (/^https?:/.test(f.url) ? [{ frame: f.frameTreeNodeId, origin: originOf(f.url)! }] : []));
  /** The page, among those, that a frame is or is in; undefined for the app's own. */
  const pageOf = (f: WebFrameMain | null | undefined) => {
    while (f?.parent && f.parent.frameTreeNodeId !== wc.mainFrame.frameTreeNodeId) f = f.parent;
    return f?.parent ? { frame: f.frameTreeNodeId, origin: originOf(f.url) ?? "" } : undefined;
  };
  const inApp = (): Pressed => ({ frame: wc.mainFrame.frameTreeNodeId, origin: originOf(wc.mainFrame.url) ?? "", app: true });
  /** What is under a point of the window, as the app's own page says: one of the pages it shows, or itself. Of two pages at one address, the one the press gave the keyboard. */
  const pressedIn = async (m: { globalX?: number; globalY?: number }): Promise<Pressed | null> => {
    // By its place on the screen: x and y count from the corner of the page that was pressed, not the window's.
    if (m.globalX === undefined || m.globalY === undefined) return null;
    const at = w.getContentBounds();
    const [x, y, z] = [m.globalX - at.x, m.globalY - at.y, wc.getZoomFactor() || 1];
    const src = String(await wc.mainFrame.executeJavaScript(`(() => { const e = document.elementFromPoint(${x / z}, ${y / z}); return e && e.tagName === "IFRAME" ? e.src || "about:blank" : ""; })()`));
    if (!src) return inApp();
    const there = pages().filter((p) => p.origin === originOf(src));
    if (there.length <= 1) return there[0] ?? null;
    return there.find((p) => p.frame === pageOf(wc.focusedFrame)?.frame) ?? null;
  };
  wc.on("before-mouse-event", (_e, m) => m.type === "mouseDown" && pressed.note(pressedIn(m), Date.now()));
  wc.on("before-input-event", (_e, k) => presses(k) && pressed.note(Promise.resolve(pageOf(wc.focusedFrame) ?? inApp()), Date.now()));
  const goOut = (url: string, from: { frame?: number; origin?: string }) => void pressed.mayOpen({ ...from, shown: pages() }, Date.now()).then((ok) => void (ok && shell.openExternal(url)));
  wc.setWindowOpenHandler(({ url, referrer }) => {
    if (/^(https?|mailto):/i.test(url)) goOut(url, { origin: originOf(referrer.url) });
    return { action: "deny" };
  });
  // The window itself never leaves the app's origin (a localhost link dropped on it would get the
  // token and the bridge); the frames it shows pages in stay on this machine. loadURL isn't asked.
  wc.on("will-frame-navigate", (e) => {
    // A sealed frame (an add-on's panel, an agent's page, a design's version) never leaves its
    // document: not in place, and not out to your browser, where what it read would leave with it.
    // Its links come to the window as a message instead (Page.tsx).
    if (!e.isMainFrame && sealed(e)) return e.preventDefault();
    // A server's page stays that server's (window-state.ts): not another page of this Mac's, and out to your browser only by a link of its own.
    if (!e.isMainFrame && leavesItsPlace(e.frame?.url ?? "", e.url, ours)) {
      e.preventDefault();
      // A mail link in it opens your mail app as one anywhere else does: on your own press in that page.
      if (/^mailto:/i.test(e.url)) goOut(e.url, { frame: e.frame?.frameTreeNodeId ?? -1 });
      return;
    }
    if (e.isMainFrame ? ours(e.url) : isLocal(e.url)) return;
    // A page's own embeds (a dev app's Stripe or YouTube frame, a design's map) load where they
    // are; only the app's page and the frames it shows pages in stay here, their links opening outside.
    const parent = e.frame?.parent;
    if (!e.isMainFrame && parent && parent.frameTreeNodeId !== wc.mainFrame.frameTreeNodeId) return;
    e.preventDefault();
    if (/^(https?|mailto):/i.test(e.url)) goOut(e.url, { frame: e.frame?.frameTreeNodeId ?? -1 });
  });
  wc.on("will-attach-webview", (e) => e.preventDefault());

  // A page that dies (out of memory, a crash) leaves a blank window while the engine works on, and
  // there's no reload to reach for: it's loaded again, three times a minute at most.
  let gone: number[] = [];
  // The question after the third time is up: a page that goes again meanwhile doesn't put another over it.
  let askingAfterCrash = false;
  wc.on("render-process-gone", (_e, d) => {
    console.error("[shell] the page went:", d.reason, d.exitCode);
    if (quitting || d.reason === "clean-exit" || d.reason === "launch-failed") return;
    const step = afterCrash(gone, Date.now(), askingAfterCrash);
    gone = step.gone;
    if (step.then === "nothing") return;
    if (step.then === "ask") {
      askingAfterCrash = true;
      void dialog
        .showMessageBox(w, {
          type: "error",
          message: "Liner Code's window stopped responding",
          detail: "The window crashed repeatedly within the last minute. Active engine sessions are still running.",
          buttons: ["Reload Window", "Show Engine Log", "Quit"],
          defaultId: 0,
          cancelId: 2,
        })
        .then(({ response }) => {
          if (response === 0) {
            gone = [];
            if (!w.isDestroyed()) wc.reload();
          } else if (response === 1) {
            shell.showItemInFolder(logFile);
          } else if (response === 2) {
            quitting = true;
            syncKeepAwake();
            app.quit();
          }
        })
        .finally(() => (askingAfterCrash = false));
      return;
    }
    setTimeout(() => {
      if (!w.isDestroyed()) wc.reload();
    }, 500);
  });

  // The page is an app, not a web page: a right-click keeps text actions (spelling, Copy, Paste,
  // Look Up) and nothing of a browser's. The app's own page draws them as its other menus are (words-menu.ts); what is below is for a
  // page inside it (the Browser's), and for the app's before it can draw. On the page's chrome the page itself shows no menu.
  wc.on("did-start-navigation", (e) => e.isMainFrame && !e.isSameDocument && words.draws(wc, false));
  wc.on("context-menu", (_e, p) => {
    if (words.clicked(wc, p)) return;
    const items: MenuItemConstructorOptions[] = [];
    const text = p.selectionText.trim();
    if (p.isEditable && p.misspelledWord) {
      for (const s of p.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) });
      if (items.length) items.push({ type: "separator" });
    }
    if (p.isEditable) items.push(...textActions(p.editFlags));
    else if (text) items.push(copyItem());
    if (isMac && text) items.push({ type: "separator" }, { label: `Look Up “${text.length > 24 ? `${text.slice(0, 24)}…` : text}”`, click: () => wc.showDefinitionForSelection() });
    if (inspect) items.push({ type: "separator" }, { label: "Inspect Element", click: () => wc.inspectElement(p.x, p.y) });
    if (items.length && !w.isDestroyed()) Menu.buildFromTemplate(items).popup({ window: w });
  });
  return w;
}

function openNewWindow() {
  const url = devUrl || (appOrigin ? `${appOrigin}/` : "");
  if (!url) return show();
  const w = createWindow(true);
  void w.loadURL(url);
}

/** The page a window loads: the app's, and for a bot's window with the bot in its address, so a page loaded again is that chat again. */
function pageOf(w: BrowserWindow) {
  const url = new URL(devUrl || `${appOrigin}/`);
  const b = botWindows.shown(w);
  if (b) url.searchParams.set("bot", b.bot);
  return url.href;
}
/** Brings a bot's window forward. Coming back to the app by it calls off a quit that waits, as any other way does (show). */
const front = (w: BrowserWindow) => {
  if (waiting) show();
  if (w.isMinimized()) w.restore();
  w.show();
  w.focus();
};
/** A bot's chat in a window of its own (New window in the Bots list); open already, that window comes forward. */
function openBotWindow(bot: string, thread: string) {
  if (!isId(bot) || !isId(thread) || !appOrigin) throw new Error("There's no such chat to open.");
  const there = botWindows.get(bot);
  if (there) return front(there);
  const w = createWindow(true, { bot, thread });
  void w.loadURL(pageOf(w));
}

function dispatchLaunchTarget(target: LaunchTarget) {
  show();
  if (!win || !loaded && !devUrl) {
    pendingTarget = target;
    return;
  }
  // Said as a link, not as open:, so the page stays where it is when it has no such session.
  if (target.kind === "thread") return send(`link:${target.id}`);
  const ask = launchQuestion(target);
  if (!ask) return send(`open-path:${target.path}`);
  void dialog.showMessageBox(win, { type: "question", message: ask.message, detail: ask.detail, buttons: ["Add Project", "Cancel"], defaultId: 1, cancelId: 1 }).then(({ response }) => {
    if (response === 0) send(`open-path:${target.path}`);
  });
}

/** How many of argv's first arguments are the app itself: under `electron <path>` (npm run app:dev) its folder is one. */
const ownArgs = () => (process.defaultApp ? 2 : 1);

function show() {
  // Coming back to the app (the Dock, a second launch, the menu bar item, a notice) calls off a quit that waits.
  stopWaiting();
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Menu-bar commands reach the page as liner:command events. */
function send(command: string) {
  show();
  win?.webContents.send("liner:command", command);
}

/**
  The engine's RPC, for the menu bar item's menu and a quit that waits, with the same token the
  page uses (under npm run app:dev, the dev engine's port and token). Held to `ms`: an engine that's
  stuck but still holds its connection open would otherwise keep the caller waiting for ever.
*/
async function engineRpc(method: string, params: Record<string, unknown>, ms = 5000) {
  // npm run dev's engine defaults to 7317 (scripts/dev.ts) unless overridden by LINER_PORT.
  const port = devUrl ? Number(process.env.LINER_PORT) || 7317 : engine.port;
  const token = devUrl ? boot.token : engine.token;
  const r = await fetch(`http://127.0.0.1:${port}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": token }, body: JSON.stringify({ method, params }), signal: AbortSignal.timeout(ms) });
  // From here the engine has answered: what goes wrong now is its word, not its silence (`answered`, for a quit that waits).
  const body = (await r.json().catch((e) => {
    if (e instanceof SyntaxError) return { ok: false, error: `The engine answered ${r.status}, not in JSON.` };
    throw e;
  })) as { ok: boolean; result?: unknown; error?: string };
  if (!body.ok) throw Object.assign(new Error(body.error ?? "The engine said no."), { answered: true });
  return body.result;
}

/**
  What background checks wait on (Settings › Maintenance): the Mac locked, or on battery. Said to the engine as it changes,
  and again each time the engine is up, since one that restarted has forgotten. Before the first lock nothing is known of
  one, so it counts as unlocked.
*/
const power = { locked: false, battery: false };
const tellPower = () => void engineRpc("maintenance.power", { ...power }).catch(() => {});
function watchPower() {
  power.battery = powerMonitor.isOnBatteryPower();
  const set = (part: Partial<typeof power>) => (Object.assign(power, part), tellPower());
  powerMonitor.on("lock-screen", () => set({ locked: true }));
  powerMonitor.on("unlock-screen", () => set({ locked: false }));
  powerMonitor.on("on-battery", () => set({ battery: true }));
  powerMonitor.on("on-ac", () => set({ battery: false }));
  // An engine up before Electron was ready heard nothing of the battery yet.
  if (power.battery) tellPower();
  // Sessions that go on on a server as the Mac sleeps (sleep.ts): only where they do, so the lid is as ever for everyone else.
  if (!tripsOn()) return;
  const { awake } = holdSleep({ mac, monitor: powerMonitor, tell: (method, ms) => engineRpc(method, {}, ms) });
  powerMonitor.on("unlock-screen", awake);
  app.on("browser-window-focus", awake);
}

let blockerId: number | null = null;
/** Prevents app suspension (display may still sleep/lock) while agent turns are active and keep-awake is enabled: Settings' switch, as the page last said it. */
function syncKeepAwake() {
  const want = statusItem.keepsAwake() && statusItem.running() > 0 && !quitting;
  if (want && blockerId === null) {
    blockerId = powerSaveBlocker.start("prevent-app-suspension");
  } else if (!want && blockerId !== null) {
    if (powerSaveBlocker.isStarted(blockerId)) powerSaveBlocker.stop(blockerId);
    blockerId = null;
  }
}

const trayPanel = new TrayPanel({
  url: () => {
    if (!devUrl && !appOrigin) return undefined;
    const url = new URL(devUrl || `${appOrigin}/`);
    url.searchParams.set("tray", "1");
    return url.href;
  },
  preload: join(__dirname, "preload.cjs"),
  color: windowColor,
  inspect,
});

const statusItem = new StatusItem({
  // On Linux an item says neither where it stands nor, on many desktops, that it was clicked: it has its menu alone.
  ...(isMac || isWin ? { panel: (at: Rectangle) => trayPanel.toggle(at), near: () => void trayPanel.warm() } : {}),
  open: (id) => (id ? send(`open:${id}`) : show()),
  quit: () => app.quit(),
  quitNow: () => {
    quitting = true;
    syncKeepAwake();
    app.quit();
  },
  rpc: engineRpc,
});

/** The menu bar item had a switch of its own for it, kept here, until it became Settings' one: off there is off in Settings, carried over once. */
function carryKeepAwake() {
  if (prefs.keepAwake === undefined) return;
  const done = () => (delete prefs.keepAwake, savePrefs());
  if (prefs.keepAwake) return done();
  // An engine that doesn't answer is told at the next launch.
  void engineRpc("settings.save", { keepAwake: false }).then(done, () => {});
}

async function fail(message: string) {
  const r = dialog.showMessageBoxSync({ type: "error", message: "Liner Code can't start", detail: message, buttons: ["Quit", "Show the log"], defaultId: 0 });
  if (r === 1) await shell.openPath(logFile);
  quitting = true;
  syncKeepAwake();
  app.quit();
}

// ---------- The bridge ----------

const str = (v: unknown) => (typeof v === "string" ? v : "");
// The page joins paths with / (C:\proj/src/a.ts on Windows), which Explorer doesn't always take.
const local = (p: string) => (isWin && p ? normalize(p) : p);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const rectOf = (p: Record<string, unknown>): Rect => ({ x: num(p.x), y: num(p.y), width: num(p.width), height: num(p.height) });

ipcMain.on("liner:boot", (e) => {
  // clear: the window can turn see-through (the Mac addon is there), so the page offers Desktop.
  // The panel under the menu bar item is always solid, and has no window buttons.
  if (trayPanel.owns(e.sender, e.sender.mainFrame)) return void (e.returnValue = { ...boot, first: false, platform: process.platform, lights: { x: 0, y: 0 }, clear: false });
  e.returnValue = { ...boot, platform: process.platform, lights: lights(BrowserWindow.fromWebContents(e.sender) ?? win), clear: Boolean(mac) };
});

/** What the panel under the menu bar item asks (TRAY_CALLS). What it opens is in the app's window, which comes forward as the panel goes. */
function handleTray(method: string, p: Record<string, unknown>) {
  if (method === "trayHeight") return trayPanel.height(num(p.px));
  const command = method === "inMain" ? forMain(str(p.command)) : undefined;
  if (method === "inMain" && !command) return;
  trayPanel.hide();
  if (method === "trayHide") return;
  // As for a pick in the item's menu; after the answer, as the page waits for it.
  if (method === "trayQuit") return void setImmediate(() => app.quit());
  app.focus({ steal: true });
  if (command) send(command);
  else show();
}

ipcMain.handle("liner", async (e, method: unknown, params: unknown) => {
  if (trayPanel.owns(e.sender, e.senderFrame)) {
    if (!ours(e.senderFrame?.url ?? "") || !TRAY_CALLS.has(str(method))) return { ok: false, value: "The menu bar's panel can't do that." };
    handleTray(str(method), (params ?? {}) as Record<string, unknown>);
    return { ok: true, value: null };
  }
  // Only the app's own page, in any of its windows (window-state.ts senderOf): never a page in the Browser surface's frame.
  const w = senderOf(windows.values(), e.sender, e.senderFrame);
  if (!w || !ours(e.senderFrame?.url ?? "")) return { ok: false, value: "Not the app's page." };
  try {
    return { ok: true, value: (await handle(str(method), (params ?? {}) as Record<string, unknown>, w)) ?? null };
  } catch (err) {
    return { ok: false, value: (err as Error).message };
  }
});

// A server's page in the window's frame, by the door the window lends it: the same window's own page passes it on, and only what is on the list.
ipcMain.handle("liner:page", async (e, method: unknown, params: unknown) => {
  const w = senderOf(windows.values(), e.sender, e.senderFrame);
  if (!w || !ours(e.senderFrame?.url ?? "")) return { ok: false, value: "Not the app's page." };
  if (!PAGE_CALLS.has(str(method))) return { ok: false, value: "A server's page can't do that on this computer." };
  try {
    return { ok: true, value: (await handle(str(method), (params ?? {}) as Record<string, unknown>, w)) ?? null };
  } catch (err) {
    return { ok: false, value: (err as Error).message };
  }
});

/**
  A local page drawn in a window nobody sees, then captured: no Node, no new windows, nowhere but
  this Mac; gone once captured. `before` sees the window before it loads, `after` captures it once
  it has; one deadline is over all of it.
*/
async function offscreen<T>(url: string, width: number, height: number, after: (w: BrowserWindow) => Promise<T>, before?: (w: BrowserWindow) => void, partition?: string) {
  const w = new BrowserWindow({ show: false, width, height, useContentSize: true, paintWhenInitiallyHidden: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, disableDialogs: true, ...(partition ? { partition } : {}) } });
  before?.(w);
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  // The page stays on this Mac, and a sealed frame in it (an add-on being checked, with real files) stays put.
  w.webContents.on("will-frame-navigate", (e) => {
    if (e.isMainFrame ? !isLocal(e.url) : sealed(e)) e.preventDefault();
  });
  try {
    // One deadline over all of it: a page that loops after it loads never answers, and the window would stay.
    return await Promise.race([
      (async () => {
        await Promise.race([w.loadURL(url), new Promise((_, no) => setTimeout(() => no(new Error("The page took too long to load.")), 15000))]);
        return after(w);
      })(),
      stuck(w),
    ]);
  } finally {
    w.destroy();
  }
}

/** What an agent's screenshot shows when its session isn't on screen. `looked`: with all the page showed right before and right after (page-look.ts). */
const shoot = (url: string, width: number, height: number, looked: boolean) =>
  offscreen(url, width, height, async (w) => {
    // Its first frames, fonts and images.
    await new Promise((r) => setTimeout(r, 800));
    const dbg = w.webContents.debugger;
    if (looked) dbg.attach("1.3");
    const look = () => lookAt((method, params) => dbg.sendCommand(method, params));
    const before = looked ? await look() : undefined;
    const img = await w.webContents.capturePage();
    if (img.isEmpty()) throw new Error("The page didn't draw.");
    // At the page's own pixels, as the picture of a Browser on screen is (Browser.tsx): a point on it is the point browser_click takes.
    const shot = img.getSize().width > width ? img.resize({ width, quality: "good" }) : img;
    return { png: shot.toPNG().toString("base64"), ...(looked ? { looks: [before, await look()] } : {}) };
  });

/** Rejects after 25 s (under the engine's 30), crashing a renderer stuck in a loop on the way. */
const stuck = (w: BrowserWindow) =>
  new Promise<never>((_, no) =>
    setTimeout(() => {
      if (!w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.forcefullyCrashRenderer();
      no(new Error("The page stopped answering."));
    }, 25000),
  );

/**
  A design drawn out of sight, for its agent to look at: the page at its width, as tall as it is
  (up to 2400 px), with the errors it logged while it loaded.
*/
function look(url: string, width: number, height: number) {
  const errors: string[] = [];
  return offscreen(
    url,
    width,
    height,
    async (w) => {
      await new Promise((r) => setTimeout(r, 600));
      const tall = Number(await w.webContents.executeJavaScript("Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0))").catch(() => 0)) || height;
      if (tall > height) {
        w.setContentSize(width, Math.min(2400, tall));
        await new Promise((r) => setTimeout(r, 400));
      }
      const img = await w.webContents.capturePage();
      if (img.isEmpty()) throw new Error("The page didn't draw.");
      // At the design's own pixels: a Retina capture is twice as wide, and costs the model four times as much to look at.
      const shot = img.getSize().width > width ? img.resize({ width, quality: "good" }) : img;
      return { png: shot.toPNG().toString("base64"), errors, height: tall };
    },
    (w) =>
      w.webContents.on("console-message", (e) => {
        if (e.level === "error" && errors.length < 20) errors.push(`${e.message}${e.lineNumber ? ` (line ${e.lineNumber})` : ""}`);
      }),
  );
}

/**
  The still picture of a page for the Library, taken once and shown in the page's place: a three.js scene that ran in every
  preview kept the graphics busy for as long as the Library was open. One at a time, for the same reason. The page loads in a
  session of its own, kept in memory, where nothing but what still.ts allows goes out and nothing may be asked of the person.
  `short`: a library it names didn't come (no internet), so the picture isn't one to keep.
*/
let stills: Promise<unknown> = Promise.resolve();
function still(url: string, width: number, height: number, kind: StillKind): Promise<{ jpg: string; short: boolean }> {
  const take = () => {
    const own = session.fromPartition("liner-still");
    const open = new Set<number>();
    let short = false;
    let status = 0;
    own.setPermissionRequestHandler((_wc, _permission, done) => done(false));
    own.setPermissionCheckHandler(() => false);
    own.webRequest.onBeforeRequest((d, done) => {
      const cancel = !mayLoad(kind, url, d.url, d.method);
      // A redirect to a place it may not reach comes here again, under the same id.
      if (cancel) open.delete(d.id);
      else open.add(d.id);
      done({ cancel });
    });
    own.webRequest.onHeadersReceived((d, done) => {
      if (d.resourceType === "mainFrame") status = d.statusCode;
      const frame = d.resourceType === "mainFrame" ? "main" : d.resourceType === "subFrame" ? "sub" : undefined;
      const type = headerOf(d.responseHeaders, "content-type");
      if (turnedAway({ type, disposition: headerOf(d.responseHeaders, "content-disposition"), frame })) return done({ cancel: true });
      done({ responseHeaders: { ...d.responseHeaders, ...stillHeaders(kind, url, { type, frame }) } });
    });
    // A page that sends itself to a file, or makes one, would have the system ask where to save it.
    own.removeAllListeners("will-download").on("will-download", (e) => e.preventDefault());
    own.webRequest.onCompleted((d) => void open.delete(d.id));
    own.webRequest.onErrorOccurred((d) => {
      // One refused above isn't in the set.
      if (open.delete(d.id) && d.error !== "net::ERR_ABORTED") short = true;
    });
    return offscreen(
      url,
      width,
      height,
      async (w) => {
        if (status >= 400) throw new Error("That page isn't there any more.");
        // Its first frames and fonts, then what its scripts still ask for (a model, a texture), for so long.
        await new Promise((r) => setTimeout(r, 1200));
        for (let i = 0; i < 20 && open.size; i++) await new Promise((r) => setTimeout(r, 250));
        await new Promise((r) => setTimeout(r, 300));
        const img = await w.webContents.capturePage();
        if (img.isEmpty()) throw new Error("The page didn't draw.");
        return { jpg: img.toJPEG(86).toString("base64"), short };
      },
      (w) => w.webContents.setAudioMuted(true),
      "liner-still",
    );
  };
  const mine = stills.then(take, take);
  stills = mine.catch(() => {});
  return mine;
}

/** A sign-in page of the web inside the window, in the pop-up that connects a bot's apps (signin-page.ts). The app's page is told how it stands, and never its address. */
const signIn = new SignInPage({ engine: () => `http://127.0.0.1:${devUrl ? Number(process.env.LINER_PORT) || 7317 : engine.port}`, standIn: standInOf(process.env, app.isPackaged), tell: (w, s) => !w.isDestroyed() && w.webContents.send("liner:signin", s) });

/** The menu of a right-click on words or a field, drawn by the page and done here. */
const words = new WordsMenu<Electron.WebContents>({ isMac, inspect, copyText: (t) => clipboard.writeText(t) });

/** A call from the page in `from`: what is the window's own (its dialog, its zoom, its snapshot) is done to that window. */
async function handle(method: string, p: Record<string, unknown>, from: BrowserWindow): Promise<unknown> {
  switch (method) {
    case "pickFolder": {
      const r = await dialog.showOpenDialog(from, { properties: ["openDirectory", "createDirectory"], buttonLabel: "Add project", message: "Pick a folder for Liner Code to work in." });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    }
    case "notify":
      // Every window's page hears the same news, so one alone is listened to, or each notice comes once for every window open. A server's
      // page tells its own (`own`) only where it is open, a bot's window or one behind another too: that is heard from any of them.
      if (p.own === true ? toldJustNow(str(p.title), str(p.body)) : from !== win) return;
      // While the app waits to quit, the page's notice and the shell's own "needs you" would say the same thing twice.
      if (waiting && str(p.threadId)) {
        if (waiting.toldLately(str(p.threadId), Date.now())) return;
        waiting.heard(str(p.threadId), Date.now());
      }
      return notify(str(p.title), str(p.body), str(p.threadId) || undefined);
    // A bot's chat in a window of its own.
    case "botWindow":
      return openBotWindow(str(p.bot), str(p.thread));
    // From that window: what it has no page for is done in the app's own, which comes forward (window-state.ts forMain says what).
    case "inMain": {
      const command = forMain(str(p.command));
      if (command) send(command);
      return;
    }
    // Its bot was deleted: the window goes with it. No other window closes by its page's word.
    case "closeWindow":
      if (botWindows.shown(from)) from.close();
      return;
    case "badge": {
      const n = num(p.count);
      if (isMac) app.dock?.setBadge(n > 0 ? String(n) : "");
      // Windows has no count on a taskbar button: a dot over its icon, and the count in its tooltip.
      // The count is the app's, and each window has a button of its own, so each gets it.
      else if (isWin) for (const w of windows.values()) if (!w.isDestroyed()) w.setOverlayIcon(n > 0 ? redDot() : null, n > 0 ? `${n} need${n === 1 ? "s" : ""} you` : "");
      else app.setBadgeCount(n);
      return;
    }
    case "status":
      // The page saw something change: a quit that waits looks again now rather than at its next turn.
      if (waiting) setTimeout(() => void checkWaiting(), 300);
      statusItem.set(p as unknown as TrayStatus);
      syncKeepAwake();
      return;
    case "reveal":
      if (str(p.path)) shell.showItemInFolder(local(str(p.path)));
      return;
    case "openIn":
      return openIn(local(str(p.path)), str(p.app));
    case "openFile":
      return openFile({ threadId: str(p.threadId) || undefined, projectId: str(p.projectId) || undefined }, str(p.path));
    case "runInTerminal":
      return runInTerminal(str(p.command));
    case "micSettings": {
      const to = micSettings(process.platform);
      if (to) await shell.openExternal(to);
      return null;
    }
    case "openExternal":
      if (/^(https?|mailto):/i.test(str(p.url))) await shell.openExternal(str(p.url));
      return;
    case "signInOpen":
      return signIn.open(from, num(p.id), str(p.url), rectOf((p.at ?? {}) as Record<string, unknown>));
    case "signInPlace":
      return signIn.place(from, p.at ? rectOf(p.at as Record<string, unknown>) : null);
    case "signInBack":
      return signIn.back(from);
    case "signInFocus":
      return signIn.focus(from, p.out === true);
    case "signInClose":
      return signIn.close(from);
    case "wordsDrawn":
      return words.draws(from.webContents, p.on === true);
    case "words":
      return words.pick(from.webContents, num(p.id), str(p.act), num(p.at));
    case "comeForward":
      // A sign-in that went on in the browser is done, and this window waited for it.
      front(from);
      app.focus({ steal: true });
      return;
    case "keychainSet": {
      const account = str(p.account);
      const value = str(p.key) || null;
      keys.set(account, value);
      // So an engine that comes back after a crash has the keys as they are now, not as at launch.
      engine.setKey(account.replace(/^key:/, ""), value);
      return;
    }
    case "quit":
      // Your menu's Quit Liner: the same quit as ⌘Q, so it asks first while sessions or bots work. After the answer, as the page waits for it.
      setImmediate(() => app.quit());
      return;
    case "relaunch":
      // Start without add-ons: the engine left its mark for the next start, and this is that start.
      quitting = true;
      syncKeepAwake();
      // An update waiting goes in now, and its swap opens the app: relaunching as well would start
      // this copy just as it's replaced.
      // One that doesn't check out is dropped instead, and the engine that starts next says so.
      updating = installUpdate(engine.home, true) === "started";
      if (!updating) app.relaunch();
      setImmediate(() => app.quit());
      return;
    case "setMaterial": {
      material = materialOf(p.material);
      prefs.material = material;
      prefs.ground = groundOf(p.ground);
      prefs.groundDark = prefs.ground ? nativeTheme.shouldUseDarkColors : undefined;
      savePrefs();
      return applyMaterialEverywhere();
    }
    case "setAppearance": {
      const t = str(p.theme);
      prefs.appearance = t === "dark" || t === "light" ? t : undefined;
      nativeTheme.themeSource = prefs.appearance ?? "system";
      savePrefs();
      return;
    }
    // The Dock icon's finish: what it is now, or a new one.
    case "appIcon": {
      if (isAppIcon(p.icon)) {
        prefs.icon = p.icon;
        savePrefs();
        setDockIcon();
      }
      return isAppIcon(prefs.icon) ? prefs.icon : "white";
    }
    // The language of the words (ui/src/app/language.ts): the menus are drawn again in it, and the next launch starts in it.
    case "language": {
      const to = p.language === "id" ? "id" : "en";
      if (prefs.language === to || (to === "en" && !prefs.language)) return;
      prefs.language = to;
      savePrefs();
      speak((boot.language = to));
      statusItem.again();
      return buildMenu();
    }
    case "haptic":
      return mac?.haptic();
    case "installUpdate": {
      // Restart into the update the engine downloaded and checked.
      const put = installUpdate(engine.home, true);
      if (put === "refused") {
        // It was dropped (signed.ts waiting): the engine takes back its "ready" and says why on the update's notice, once. An
        // engine that doesn't answer reads refused.json at its next launch, and this says it meanwhile.
        await engineRpc("updates.refused", {}).catch(() => {
          throw new Error("The downloaded update didn't check out, so it was removed. Download it again from Settings › About.");
        });
        return;
      }
      if (put !== "started") throw new Error(app.isPackaged ? "There's no downloaded update to put in." : "This copy runs from source: pull and build it instead.");
      updating = true;
      quitting = true;
      syncKeepAwake();
      setImmediate(() => app.quit());
      return;
    }
    case "dragWindow":
      // The page marks its top bars as drag regions here; WebKit asked on every press instead.
      return;
    case "zoomWindow":
      return from.isMaximized() ? from.unmaximize() : from.maximize();
    case "setMenuKeys":
      // Your shortcuts, on the menu items that run the same commands.
      menuKeys = Object.fromEntries(Object.entries((p.keys ?? {}) as Record<string, unknown>).map(([k, v]) => [k, str(v)]));
      return buildMenu();
    case "setMenuFace": {
      // ⌘N is New Design while the window shows Liner Design, New Scan in Liner Security, New Session in Liner Code: the item's name follows.
      const next = p.face === "design" || p.face === "security" ? p.face : "code";
      // And ⌘W closes the design that shows there (a tab, as a browser's ⌘W does), leaving Close Window ⇧⌘W; anywhere else ⌘W is Close Window.
      const design = next === "design" && p.design === true;
      // Kept for the window that said it: the one menu follows the window in front, so another window's face never sets its ⌘W.
      if (menuFaces.set(from.id, { face: next, design }, from.isFocused())) buildMenu();
      return;
    }
    case "snapshot": {
      // A part of the page (the Browser's frame, for an agent), as a PNG.
      const r = rectOf(p);
      const img = await from.webContents.capturePage({ x: Math.round(r.x), y: Math.round(r.y), width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)) });
      if (img.isEmpty()) throw new Error("The window didn't give a snapshot.");
      // At the size asked (a page drawn zoomed out, at its own pixels, so a point on it is a point to click).
      const ow = Math.round(num(p.outWidth));
      const oh = Math.round(num(p.outHeight));
      if (ow > 0 && oh > 0) return img.resize({ width: Math.min(2400, ow), height: Math.min(2400, oh), quality: "best" }).toPNG().toString("base64");
      return img.toPNG().toString("base64");
    }
    case "shotUrl": {
      // The Browser's page while it's out of sight: only pages on this Mac.
      const url = str(p.url);
      if (!/^http:/i.test(url) || !isLocal(url)) throw new Error("Only pages on this Mac.");
      return shoot(url, Math.min(2400, Math.max(320, num(p.width) || 1280)), Math.min(2400, Math.max(240, num(p.height) || 800)), p.look === true);
    }
    case "still": {
      // A page or a design of the Library, as a still picture: only what this Mac's engine serves.
      const url = str(p.url);
      if (!/^http:/i.test(url) || !isLocal(url)) throw new Error("Only pages on this Mac.");
      return still(url, Math.min(2400, Math.max(200, Math.round(num(p.width)) || 1280)), Math.min(2400, Math.max(200, Math.round(num(p.height)) || 800)), p.kind === "design" ? "design" : "page");
    }
    case "shotPage": {
      // A design, for its agent: only pages on this Mac.
      const url = str(p.url);
      if (!/^http:/i.test(url) || !isLocal(url)) throw new Error("Only pages on this Mac.");
      return look(url, Math.min(2400, Math.max(320, num(p.width) || 1280)), Math.min(2400, Math.max(240, num(p.height) || 800)));
    }
    default:
      throw new Error(`Unknown method ${method}`);
  }
}

/** The taskbar button's badge on Windows: a 16 px red dot (premultiplied BGRA), drawn once. */
let dot: NativeImage | undefined;
function redDot() {
  if (dot) return dot;
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const a = Math.max(0, Math.min(1, 7.5 - Math.hypot(x + 0.5 - 8, y + 0.5 - 8)));
      buf.set([Math.round(0x3b * a), Math.round(0x30 * a), Math.round(0xff * a), Math.round(255 * a)], (y * size + x) * 4);
    }
  return (dot = nativeImage.createFromBitmap(buf, { width: size, height: size }));
}

// Kept until clicked or closed, or a collected notification loses its click.
const notes = new Set<Notification>();

/** Whether a server's page said these words a moment ago: two windows that show the same one both tell its news. */
const pageTold = new Map<string, number>();
function toldJustNow(title: string, body: string) {
  const [words, now] = [JSON.stringify([title, body]), Date.now()];
  for (const [k, at] of pageTold) if (now - at > 3000) pageTold.delete(k);
  const again = pageTold.has(words);
  if (!again) pageTold.set(words, now);
  return again;
}

function notify(title: string, body: string, thread?: string) {
  // Only while you're in another app, or in a bot's own window with news of something else: in Liner Code the lists already say it.
  const at = BrowserWindow.getFocusedWindow();
  if (saysItself(at ? { bot: botWindows.shown(at) } : undefined, thread) || !Notification.isSupported()) return;
  const n = new Notification({ title, body });
  notes.add(n);
  n.on("click", () => {
    notes.delete(n);
    app.focus({ steal: true });
    // A chat that has its own window opens there, not once more in the app's.
    const own = botWindows.withChat(thread);
    if (own) front(own);
    else if (thread) send(`open:${thread}`);
    else show();
  });
  n.on("close", () => notes.delete(n));
  n.on("failed", (_e, error) => {
    notes.delete(n);
    console.error("[shell] notification failed:", error);
  });
  n.show();
}

const EDITORS = ["com.microsoft.VSCode", "com.todesktop.230313mzl4w4u92", "dev.zed.Zed", "com.apple.dt.Xcode"];
const opens = (args: string[]) => new Promise<boolean>((resolve) => execFile("open", args, (err) => resolve(!err)));

/** How the shell opens things for the page (editor.ts decides; this is the system it decides with). */
const opener: Opener = {
  isMac,
  isWin,
  editors: EDITORS,
  cliEditors: ["code", "cursor", "zed"],
  isFile: (p) => {
    try {
      return statSync(p).isFile();
    } catch {
      return false;
    }
  },
  real: (p) => realpathSync.native(p),
  opens,
  started: (cmd, args, hide, cwd) => started(cmd, args, hide, cwd),
  openPath: (p) => shell.openPath(p),
  showInFolder: (p) => shell.showItemInFolder(p),
};

/** Opens the folder in an editor (the first you have), Terminal, or Finder; a file is never opened as itself (editor.ts). */
const openIn = (path: string, where: string) => openInWith(opener, path, where, process.env.ComSpec || "cmd.exe");

/**
  A file of a session, or of a project when there's no session, in your editor (Changes' and a
  Security finding's "Open in your editor"). The folder is the engine's word for it, and the file must
  sit inside it (editor.ts). With no editor of the list it opens as text (TextEdit) on a Mac and is
  shown in its folder elsewhere: opening it as itself would run a script or a program an agent wrote.
*/
async function openFile(at: { threadId?: string; projectId?: string }, path: string) {
  const s = (await engineRpc("state.get", {})) as Parameters<typeof folderOf>[0];
  const folder = folderOf(s, at);
  const r = folder ? fileIn(local(folder), local(path), realpathSync.native) : ({ why: "outside" } as const);
  if ("why" in r) throw new Error(r.why === "gone" ? `${basename(path)} isn't there any more: it was deleted or moved since.` : at.threadId ? "Only a file in this session's folder opens from here." : "Only a file in this project's folder opens from here.");
  return openAsText(opener, r.file);
}

/** Starts a program that carries on by itself; false when it couldn't. */
const started = (cmd: string, args: string[], hide = false, cwd?: string) =>
  new Promise<boolean>((resolve) => {
    const c = spawn(cmd, args, { cwd, detached: true, stdio: "ignore", windowsHide: hide });
    c.on("error", () => resolve(false));
    c.on("spawn", () => (c.unref(), resolve(true)));
  });

/**
  Sign-in commands run in Terminal, where the tool can ask for what it needs. A .command file
  opens there without asking for Automation access. It can't remove itself before Terminal has read
  it, so the ones a day old go at the next launch (oldScripts). They are written in the app's own
  folder, not the temporary one an agent may write in (temp.ts).
*/
const runDir = () => join(app.getPath("userData"), "run");
async function runInTerminal(command: string) {
  if (!command) return;
  if (isWin) {
    const file = writeScript(runDir(), `liner-${randomBytes(4).toString("hex")}.cmd`, cmdScript(command));
    const err = await shell.openPath(file);
    if (err) throw new Error(err);
    return;
  }
  const file = writeScript(runDir(), `liner-${randomBytes(4).toString("hex")}.command`, shellScript(command));
  const err = await shell.openPath(file);
  if (err) throw new Error(err);
}

// ---------- The menu bar ----------

let menuKeys: Record<string, string> = {};
/**
  What each window shows (setMenuFace), and so the window in front's: File's first item is named for its face, and while a
  design shows there File › Close Design takes ⌘W, and Close Window ⇧⌘W (window-state.ts MenuFaces).
*/
const menuFaces = new MenuFaces();
const KEY_NAMES: Record<string, string> = {
  comma: ",", backslash: "\\", slash: "/", period: ".", space: "Space", plus: "Plus", "+": "Plus",
  enter: "Enter", return: "Enter", esc: "Escape", escape: "Escape", tab: "Tab", backspace: "Backspace", delete: "Delete",
  up: "Up", down: "Down", left: "Left", right: "Right", arrowup: "Up", arrowdown: "Down", arrowleft: "Left", arrowright: "Right",
};

/** "mod+shift+u" the way Electron writes it ("CommandOrControl+Shift+U"); "" (or a key it has no name for) is none. */
function accelerator(spec: string): string | undefined {
  const parts = spec.toLowerCase().replace(/\s+/g, "").split("+");
  if (spec.endsWith("++")) parts.splice(parts.length - 2, 2, "plus");
  const mods = new Set<string>();
  let key = "";
  for (const part of parts) {
    if (part === "mod") mods.add("CommandOrControl");
    else if (part === "cmd" || part === "meta") mods.add("Command");
    else if (part === "ctrl" || part === "control") mods.add("Control");
    else if (part === "alt" || part === "option" || part === "opt") mods.add("Alt");
    else if (part === "shift") mods.add("Shift");
    else if (part) key = KEY_NAMES[part] ?? (part.length === 1 ? part.toUpperCase() : /^f([1-9]|1\d|2[0-4])$/.test(part) ? part.toUpperCase() : "");
  }
  return key ? [...mods, key].join("+") : undefined;
}

function buildMenu() {
  const { face: menuFace, design: menuDesign } = menuFaces.shown;
  const item = (label: string, command: string, keys: string): MenuItemConstructorOptions => ({
    label,
    accelerator: accelerator(command in menuKeys ? menuKeys[command] : keys),
    click: () => send(command),
  });
  const settings = item("Settings…", "settings", "mod+,");
  // Electron names what its roles do in English alone, so each is named here as it names it.
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [{ label: "Liner Code", submenu: [{ role: "about", label: "About Liner Code" }, { label: "Check for Updates…", click: () => send("updates") }, { type: "separator" }, settings, { type: "separator" }, { role: "hide", label: "Hide Liner Code" }, { role: "hideOthers", label: "Hide Others" }, { role: "unhide", label: "Show All" }, { type: "separator" }, { role: "quit", label: "Quit Liner Code" }] } satisfies MenuItemConstructorOptions]
      : []),
    { label: "File", submenu: [item(menuFace === "design" ? "New Design" : menuFace === "security" ? "New Scan" : "New Session", "new", "mod+n"), { label: "New Window", accelerator: "CommandOrControl+Shift+N", click: () => openNewWindow() }, item("Add a Project…", "open-project", "mod+o"), { type: "separator" }, ...(menuDesign ? [item("Close Design", "close-design", "mod+w")] : []), ...(isMac ? [] : [settings, { type: "separator" } as const]), { role: isMac ? "close" : "quit", label: isMac ? "Close Window" : isWin ? "Exit" : "Quit", ...(isMac && menuDesign ? { accelerator: "CommandOrControl+Shift+W" } : {}) }] },
    editMenu(isMac),
    {
      label: "View",
      submenu: [
        item("Command Menu", "commands", "mod+k"),
        item("Toggle Sidebar", "sidebar", "mod+\\"),
        item("Usage and Cost", "usage", "mod+shift+u"),
        item("Library", "library", "mod+shift+o"),
        { type: "separator" },
        item("Next Session That Needs You", "next-needs", "mod+alt+down"),
        item("Move to Next Area", "focus.next", "f6"),
        item("Move to Previous Area", "focus.prev", "shift+f6"),
        { type: "separator" },
        { role: "togglefullscreen", label: "Toggle Full Screen" },
        ...(inspect ? [{ type: "separator" } as const, { role: "reload", label: "Reload" } as const, { role: "toggleDevTools", label: "Toggle Developer Tools" } as const] : []),
      ],
    },
    { role: "windowMenu", label: "Window", submenu: [{ role: "minimize", label: "Minimize" }, { role: "zoom", label: "Zoom" }, ...(isMac ? [{ type: "separator" } as const, { role: "front", label: "Bring All to Front" } as const] : [{ role: "close", label: "Close" } as const])] },
    {
      role: "help",
      label: "Help",
      submenu: [
        ...(!isMac ? [{ label: "Check for Updates…", click: () => send("updates") }, { role: "about", label: "About Liner Code" } as MenuItemConstructorOptions, { type: "separator" as const }] : []),
        { label: "Report a Problem…", click: () => void reportProblem().catch((e: unknown) => dialog.showErrorBox("Liner Code couldn't make the report", e instanceof Error ? e.message : String(e))) },
        { label: "Liner Code on GitHub", enabled: Boolean(releasesRepo()), click: () => void shell.openExternal(`https://github.com/${releasesRepo()}`) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- Report a problem ----------

/** "owner/name": where the app's releases come from (the build writes it into the app's package.json). */
function releasesRepo(): string | undefined {
  try {
    const root = app.isPackaged ? app.getAppPath() : join(__dirname, "../..");
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { liner?: { releases?: string }; repository?: string | { url?: string } };
    return repoName(pkg.liner?.releases) ?? repoName(pkg.repository);
  } catch {
    return undefined;
  }
}

/** The agent tools Liner Code drives, and gh, by the name each has on PATH. */
const REPORT_TOOLS = ["claude", "codex", "opencode", "hermes", "cursor-agent", "grok", "agy", "gh"];

/** Each tool's version as it says it, for the report: "codex: codex-cli 0.165.0 (~/.local/bin/codex)". */
async function toolVersions(env: NodeJS.ProcessEnv) {
  const dirs = (env.PATH ?? "").split(delimiter).filter(Boolean);
  // On Windows a tool is a .exe, or an npm .cmd shim, which Node only starts through a shell.
  const names = (bin: string) => (isWin ? [".exe", ".cmd", ".bat"].map((x) => bin + x) : [bin]);
  return Promise.all(
    REPORT_TOOLS.map(async (bin) => {
      const path = dirs.flatMap((d) => names(bin).map((n) => join(d, n))).find((p) => existsSync(p));
      if (!path) return `${bin}: not on PATH`;
      const said = await new Promise<string>((done) => {
        const answer = (_e: Error | null, out: string, err: string) => done(`${out || err || ""}`.trim().split("\n")[0]);
        if (isWin && /\.(cmd|bat)$/i.test(path)) exec(`"${path}" --version`, { env, timeout: 10_000, encoding: "utf8", windowsHide: true }, answer);
        else execFile(path, ["--version"], { env, timeout: 10_000, encoding: "utf8", windowsHide: true }, answer);
      });
      return `${bin}: ${said || "no answer"} (${path.replace(homedir(), "~")})`;
    }),
  );
}

/** The engine's logs and the versions, zipped into Downloads and shown in Finder; then a new issue on GitHub. Nothing is sent by itself. */
async function reportProblem() {
  const { response } = await dialog.showMessageBox({
    type: "info",
    message: "Report a problem",
    detail: "Liner Code puts its engine log (this launch's and the one before) and the versions in a zip in your Downloads folder, shows it, and opens a new issue on GitHub. Nothing is sent until you attach it. The log can hold folder names and parts of what the agents did, so look at it first.",
    buttons: ["Make the Report", "Cancel"],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return;
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  // A new folder of the app's own, never one by a guessable name in the temporary folder, where an agent could have
  // made it first (or a link in it) to be handed the log.
  const parent = mkdtempSync(join(app.getPath("userData"), "report-"));
  const dir = join(parent, `Liner Code report ${stamp}`);
  mkdirSync(dir);
  const versions = [`Liner Code ${app.getVersion()}`, `Electron ${process.versions.electron}`, `${isMac ? "macOS" : process.platform} ${process.getSystemVersion()} (${process.arch})`];
  const tools = await toolVersions(shellEnv ?? (await loginEnvironment()));
  writeFileSync(join(dir, "versions.txt"), `${[...versions, "", ...tools].join("\n")}\n`);
  if (existsSync(logFile)) copyFileSync(logFile, join(dir, "engine.log"));
  if (existsSync(previousLogFile)) copyFileSync(previousLogFile, join(dir, "engine.previous.log"));
  let archive = join(app.getPath("downloads"), `${basename(dir)}.zip`);
  // Windows 10+ has bsdtar, macOS has ditto, and Linux uses zip with a tar.gz fallback.
  const runCmd = (cmd: string, args: string[], cwd?: string) => new Promise<void>((done, fail) => execFile(cmd, args, { cwd, windowsHide: true }, (e) => (e ? fail(e) : done())));
  try {
    if (isWin) {
      await runCmd(join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), ["-a", "-c", "-f", archive, "-C", parent, basename(dir)]);
    } else if (isMac) {
      await runCmd("ditto", ["-c", "-k", "--keepParent", dir, archive]);
    } else {
      try {
        await runCmd("zip", ["-r", archive, basename(dir)], parent);
      } catch {
        archive = join(app.getPath("downloads"), `${basename(dir)}.tar.gz`);
        await runCmd("tar", ["-czf", archive, "-C", parent, basename(dir)]);
      }
    }
  } finally {
    // The logs' unzipped copy goes, zipped or not: it holds folder names and what the agents did.
    rmSync(parent, { recursive: true, force: true });
  }
  shell.showItemInFolder(archive);
  const repo = releasesRepo();
  if (repo) void shell.openExternal(`https://github.com/${repo}/issues/new?template=bug.yml&version=${encodeURIComponent(app.getVersion())}${isMac ? `&macos=${encodeURIComponent(process.getSystemVersion())}` : ""}`);
}

// ---------- Launch ----------

/** Where the engine's code and the built app live: inside the app, where the engine is engine/build.ts's bundle, or in the repo while developing, where it runs from source. */
function resources(): Paths | null {
  const root = app.isPackaged ? app.getAppPath() : join(__dirname, "../..");
  const paths = { engine: join(root, app.isPackaged ? "engine/src/main.js" : "engine/src/main.ts"), ui: join(root, app.isPackaged ? "ui" : "ui/dist") };
  return existsSync(paths.engine) ? paths : null;
}

// Only the installed copy takes liner-code links from the system: a dev run or a test copy would leave them pointing at
// itself after it quit (deeplink.ts claimsScheme).
if (claimsScheme({ packaged: app.isPackaged, home: process.env.LINER_HOME })) app.setAsDefaultProtocolClient("liner-code");
app.on("open-url", (e, url) => {
  e.preventDefault();
  const target = parseDeepLink(url);
  if (target) dispatchLaunchTarget(target);
  else show();
});
app.on("second-instance", (_e, argv, workingDirectory) => {
  const target = extractLaunchTarget(argv, workingDirectory, undefined, ownArgs());
  if (target) dispatchLaunchTarget(target);
  else show();
});
app.on("activate", show);
/**
  ⌘Q while sessions work asks first, in a native alert, since quitting stops their turns.
  The page says how many work, with
  the menu bar item's status. An update going in, a launch that failed, or your yes has decided.
*/
let asking = false;
/**
  Whether the app can wait out of sight for the work to end: on the Mac and on Windows, where the
  menu bar item (the tray) stays to say so and to bring the window back. Linux is left as it was:
  many desktops there show no tray at all, and the app would be running with nothing to see.
*/
const canWait = isMac || isWin;
/**
  Whether a quit (or, off the Mac, closing the window) waits for an answer: sessions work, or wait on you with a request still
  open, whose turns quitting would stop as surely. Those are read from their timelines first (lookThenAsk), and a quit with
  none goes ahead.
*/
function holdQuit() {
  const n = statusItem.running();
  if (n > 0) {
    if (!asking) void askToQuit(n);
    return true;
  }
  if (!statusItem.asking().length) return false;
  if (!asking) void lookThenAsk();
  return true;
}
/** The sessions waiting on you, asked of the engine: any with a live request asks first; none, and the quit goes on. */
async function lookThenAsk() {
  asking = true;
  let held = 0;
  try {
    // A timeline that doesn't come in time counts (heldOnYou): asking once too often beats ending a turn unasked.
    held = await heldOnYou(statusItem.asking(), (id) => engineRpc("thread.items", { id }, 1500));
  } finally {
    asking = false;
  }
  if (held > 0) return askToQuit(statusItem.running(), held);
  quitting = true;
  syncKeepAwake();
  app.quit();
}
async function askToQuit(working: number, held = 0) {
  asking = true;
  const n = working + held;
  const one = n === 1;
  const opts = {
    type: "warning" as const,
    message: quitQuestion(working, held),
    detail: canWait
      ? `Liner Code can go out of sight and quit by itself once ${one ? "it's" : "they're"} done, or quit now and stop ${one ? "its turn" : "their turns"} where ${one ? "it is" : "they are"}.`
      : "Quitting stops their turns where they are. Their timelines and the changes so far are kept.",
    buttons: canWait ? [one ? "Quit When It Finishes" : "Quit When They Finish", "Quit", "Cancel"] : ["Quit", "Cancel"],
    defaultId: 0,
    cancelId: canWait ? 2 : 1,
  };
  try {
    // A sheet on the window when it's on screen; on its own when the window is shut.
    const { response } = await (win?.isVisible() && !win.isMinimized() ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts));
    if (canWait && response === 0) return waitThenQuit();
    if (response !== (canWait ? 1 : 0)) return;
    quitting = true;
    syncKeepAwake();
    app.quit();
  } finally {
    asking = false;
  }
}

// ---------- Quit when they finish ----------

/** Set while the app waits, out of sight, for its sessions to finish before it quits (finish.ts decides). */
let waiting: QuitWhenDone | null = null;
/** The windows it put out of sight, shown again if the quit is called off. */
let hidForWaiting: BrowserWindow[] = [];
let waitTimer: NodeJS.Timeout | undefined;
let checking = false;
/** How often the engine is asked: the page is hidden too, and a hidden page's timers can lag by a minute, so the shell asks itself. */
const WAIT_EVERY_MS = 3000;

/** Every window out of sight and, on the Mac, the Dock icon too; the menu bar item stays, and the engine is asked until nothing works. */
function waitThenQuit() {
  if (waiting) return;
  waiting = new QuitWhenDone();
  // Shown at once, on the page's last word, until the engine's first answer.
  statusItem.hold({ working: [], waiting: [] });
  hidForWaiting = hideEvery(windows.values(), () => !!waiting);
  if (isMac) app.dock?.hide();
  waitTimer = setInterval(() => void checkWaiting(), WAIT_EVERY_MS);
  void checkWaiting();
}

/** Calls off a quit that waits: the Dock icon and the menu bar item go back to how they were. */
function stopWaiting() {
  if (!waiting) return;
  waiting = null;
  clearInterval(waitTimer);
  statusItem.hold(null);
  // Every window it hid comes back, the one you came back to last (show), so a New Window isn't left out of reach.
  for (const w of hidForWaiting) if (!w.isDestroyed() && w !== win) w.showInactive();
  hidForWaiting = [];
  if (isMac) void app.dock?.show().then(setDockIcon);
}

/** One look at the engine's sessions: quits through the normal path (the engine saves, a staged update goes in) once none works. */
async function checkWaiting() {
  const w = waiting;
  if (!w || checking) return;
  checking = true;
  // Whether the engine answered this look: anything going wrong after that is no silence of its.
  let heard = false;
  try {
    const s = (await engineRpc("state.get", {})) as { threads?: Live[]; settings?: { notify?: boolean } };
    heard = true;
    const threads = s.threads ?? [];
    // A session already waiting on you when you quit holds the app only if its request is still open (a live turn).
    // One whose timeline doesn't come (a busy engine, a timeout) is held as if it waits on you, and looked at again next time.
    for (const id of w.toCheck(threads)) w.mark(id, await engineRpc("thread.items", { id }).then(openAsk, () => undefined));
    if (waiting !== w) return;
    const r = w.read(threads, Date.now());
    statusItem.hold(r.left);
    // It can't finish by itself: say so once, as the page would, since nothing else will make it go.
    if (s.settings?.notify) for (const t of r.tell) notify("Waiting on you", `“${t.title}” needs you before Liner Code can quit.`, t.id);
    if (!r.quit) return;
    clearInterval(waitTimer);
    quitting = true;
    syncKeepAwake();
    app.quit();
  } catch (e) {
    // The engine is restarting or busy: the next look tries again. An answer that says no is the engine there, so work may
    // still run: never silence. Unanswered look after look for a minute awake, it can't be waited on safely any more
    // (finish.ts, SILENT_MS), and the app quits.
    console.error("[shell] couldn't ask the engine what still works:", e);
    if (waiting !== w) return;
    if (heard || (e as { answered?: boolean }).answered) w.answered();
    else if (w.unanswered(Date.now())) {
      clearInterval(waitTimer);
      quitting = true;
      syncKeepAwake();
      app.quit();
    }
  } finally {
    checking = false;
  }
}

/** On Windows: the engine has saved and stopped, so quitting can go on. */
let engineGone = false;
app.on("before-quit", (e) => {
  // While it waits to quit, a quit from elsewhere (logging out, shutting down) goes ahead: you already said yes, and there's no window to ask on.
  if (!quitting && !waiting && holdQuit()) {
    e.preventDefault();
    return;
  }
  quitting = true;
  syncKeepAwake();
  // Windows takes the engine down with the app, mid-save: the app waits for it to finish first.
  if (isWin && !engineGone) {
    e.preventDefault();
    void engine.stop().then(() => {
      engineGone = true;
      app.quit();
    });
    return;
  }
  void engine.stop();
  // A downloaded update goes in as the app quits, so the next launch is the new one.
  // One that doesn't check out is dropped instead, for the engine to say so when the app next opens.
  if (!updating) updating = installUpdate(engine.home, false) === "started";
});
app.on("window-all-closed", () => {
  if (!isMac) app.quit();
});
/** The Dock icon: the finish picked in Settings › Appearance, or the app's own, light or dark as the system is (app-icon.ts). */
let dockDressed = false;
function setDockIcon() {
  if (!isMac) return;
  const finish = dockIcon({ picked: prefs.icon, dark: systemPreferences.getUserDefault("AppleInterfaceStyle", "string") === "Dark", packaged: app.isPackaged, darwin: Number(release().split(".")[0]) });
  // An empty picture gives the Dock back the bundle's own icon; one never dressed is left alone.
  if (!finish) return void (dockDressed && (app.dock?.setIcon(nativeImage.createEmpty()), (dockDressed = false)));
  const file = app.isPackaged ? join(app.getAppPath(), "icons", `${finish}.png`) : join(__dirname, "../..", "docs/brand/bend", `bend-${finish}.png`);
  if (existsSync(file)) (app.dock?.setIcon(nativeImage.createFromPath(file)), (dockDressed = true));
}

nativeTheme.on("updated", () => {
  if (!mac) for (const w of windows.values()) if (!w.isDestroyed()) w.setBackgroundColor(windowColor());
  setDockIcon();
});

/*
  The engine starts before Electron is ready, on your shell's environment and your name as they were at the last launch. What they are
  now (both asked above, at launch) goes to it as soon as it is known, and the very first launch waits for it. Reading its own code, about a tenth of a second, then runs beside Electron's start and the window's
  instead of after them. The keys need Electron (safeStorage), so they're read first thing once it's ready and go to the
  engine with the token over its stdin, as before; it waits for that line before it starts anything. A dev run
  (LINER_UI_URL) starts no engine of its own.
*/
let keysFor: (keys: Record<string, string>) => void = () => {};
const keysAtLaunch = new Promise<Record<string, string>>((r) => (keysFor = r));
const enginePaths = firstCopy && !devUrl ? resources() : null;
if (firstCopy) loadPrefs();
if (enginePaths && envAtLaunch && whoAtLaunch) {
  engine.onReady = (port) => {
    tellPower();
    carryKeepAwake();
    // A restarted engine keeps its port and token, and the page reconnects by itself; one that
    // couldn't have its port back (something took it) is somewhere else, where the page must go too.
    const origin = `http://127.0.0.1:${port}`;
    if (loaded && origin === appOrigin) return;
    loaded = true;
    if (prefs.port !== port) {
      prefs.port = port;
      savePrefs();
    }
    boot.token = engine.token;
    appOrigin = origin;
    // Every window, a New Window too: one left on the old address would be talking to nothing.
    for (const w of windows.values()) if (!w.isDestroyed()) void w.loadURL(pageOf(w));
  };
  // Asked before Electron is ready (the engine can't be started at all), it says so once it can.
  engine.onFail = (m) => void app.whenReady().then(() => fail(m));
  engine.port = prefs.port ?? 0;
  // A packaged app says which version it is and where it sits, so the engine can tell whether it can update in place.
  const bundle = bundlePath();
  // A packaged app with no .app to swap (Windows) still says it isn't a copy run from source.
  const self = bundle ? { LINER_APP_VERSION: app.getVersion(), LINER_APP_BUNDLE: bundle } : app.isPackaged ? { LINER_APP_VERSION: app.getVersion(), LINER_APP_PACKAGED: "1" } : {};
  const now = Promise.all([envAtLaunch, whoAtLaunch]).then(([env, who]) => {
    shellEnv = env;
    const login = { env: keptOf(env), ...who };
    // Windows has no shell to wait for, and its environment is there at once.
    if (!isWin && JSON.stringify(login) !== JSON.stringify(prefs.login)) {
      prefs.login = login;
      savePrefs();
    }
    return { ...env, ...self, LINER_USER_NAME: who.user, LINER_MACHINE: who.machine };
  });
  const { login } = prefs;
  const before = isWin ? undefined : keptEnvironment(login?.env);
  if (login && before) {
    boot.user = login.user;
    boot.machine = login.machine;
    engine.start(enginePaths, { ...before, ...self, LINER_USER_NAME: login.user, LINER_MACHINE: login.machine }, keysAtLaunch, now);
  } else void now.then((env) => engine.start(enginePaths, env, keysAtLaunch));
}

void app.whenReady().then(async () => {
  if (!firstCopy) return;
  // The engine, started already, waits for its keys: they're read before anything else here.
  if (enginePaths) void keys.all().catch(() => ({})).then(keysFor);
  // A shell.json from before Glass and Vibrancy went may still name one of them: those are solid now.
  material = materialOf(prefs.material);
  // Before any window is made, so it opens on the side the app was left on and not the system's.
  nativeTheme.themeSource = prefs.appearance === "dark" || prefs.appearance === "light" ? prefs.appearance : "system";
  setDockIcon();
  // It follows the system, not the page: a theme picked in the app doesn't move the system's, so its own notice does.
  if (isMac) systemPreferences.subscribeNotification("AppleInterfaceThemeChangedNotification", setDockIcon);
  guardPermissions();
  watchPower();
  buildMenu();
  startMenu();
  createWindow();
  const initialTarget = extractLaunchTarget(process.argv, process.cwd(), undefined, ownArgs());
  if (initialTarget) pendingTarget = initialTarget;
  setTimeout(() => oldScripts(runDir()), 5000);
  mac?.quietWritingBadge();
  // The page reads your name (liner:boot) as it loads: the dev server's page at once, the engine's
  // once the engine is up, which has it from the last launch or waits on it.
  const whoP = (whoAtLaunch ?? whoami()).then((who) => ((boot.user = who.user), (boot.machine = who.machine), who));

  if (devUrl) {
    boot.token = process.env.LINER_TOKEN || "liner-dev";
    appOrigin = new URL(devUrl).origin;
    tellPower();
    await whoP;
    void win?.loadURL(devUrl);
    return;
  }
  // On the ground the page last painted (over the desktop, its tint and blur), so the page takes over without a jump.
  void win?.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(boot.first ? coverPage() : bootPage(bootGround({ ...prefs, ground: groundOf(prefs.ground) }, { dark: nativeTheme.shouldUseDarkColors, through: Boolean(mac) && seeThrough(material), color: windowColor() })))}`);
  if (!enginePaths) return fail("Liner Code can't find its engine. Reinstall the app.");
});
