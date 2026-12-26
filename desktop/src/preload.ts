/*
  The page's side of the shell. Before any of the page's scripts run, window.__LINER__ says
  where the engine is and the token it wants, and the traffic lights' place goes on the root
  as CSS variables. window.linerShell.call(method, params) reaches main.ts over one IPC
  channel and resolves with its answer; menu-bar commands come back through onCommand. window.linerShell.page is what a server's
  page in the window's frame gets of it, over a channel of its own.
*/
import { contextBridge, ipcRenderer } from "electron";

type Lights = { x: number; y: number };
type WindowState = { maximized: boolean; fullScreen: boolean; focused: boolean };
type SignIn = { id: number; host: string; nameless: boolean; loading: boolean; over: boolean; left?: string; escape?: true };
type WordsAsk = import("./words-menu").WordsAsk;
type Boot = { base: string; token: string; machine: string; user: string; first: boolean; language: string; platform: string; lights: Lights; clear: boolean };

const boot = ipcRenderer.sendSync("liner:boot") as Boot;

contextBridge.exposeInMainWorld("__LINER__", { base: boot.base, token: boot.token, machine: boot.machine, user: boot.user, language: boot.language, first: boot.first });
const callBy = (channel: "liner" | "liner:page") => async (method: string, params?: Record<string, unknown>) => {
  const r = (await ipcRenderer.invoke(channel, method, params ?? {})) as { ok: boolean; value: unknown };
  if (!r.ok) throw new Error(String(r.value));
  return r.value;
};

contextBridge.exposeInMainWorld("linerShell", {
  platform: boot.platform,
  /** The window can be see-through, the desktop behind the app (the Mac addon is there). */
  clear: boot.clear,
  call: callBy("liner"),
  /** What the window lends the page of a server in its frame (ui/index.html): the same facts, and a door the shell opens only for what is on its list (window-state.ts PAGE_CALLS). */
  page: { platform: boot.platform, clear: boot.clear, call: callBy("liner:page") },
  onCommand(fn: (name: string) => void) {
    const handler = (_e: Electron.IpcRendererEvent, name: string) => fn(name);
    ipcRenderer.on("liner:command", handler);
    return () => {
      ipcRenderer.removeListener("liner:command", handler);
    };
  },
  /** How the sign-in page inside the window stands (signin-page.ts): the host it is at, never an address. */
  onSignIn(fn: (s: SignIn) => void) {
    const handler = (_e: Electron.IpcRendererEvent, s: SignIn) => fn(s);
    ipcRenderer.on("liner:signin", handler);
    return () => {
      ipcRenderer.removeListener("liner:signin", handler);
    };
  },
  /** A right-click on words or a field (words-menu.ts): what to offer, for a menu the page draws while something listens here. */
  onWords(fn: (ask: WordsAsk) => void) {
    const handler = (_e: Electron.IpcRendererEvent, ask: WordsAsk) => fn(ask);
    const draws = (on: boolean) => void ipcRenderer.invoke("liner", "wordsDrawn", { on });
    ipcRenderer.on("liner:words", handler);
    draws(true);
    return () => {
      ipcRenderer.removeListener("liner:words", handler);
      draws(false);
    };
  },
  onWindowState(fn: (state: WindowState) => void) {
    const handler = (_e: Electron.IpcRendererEvent, state: WindowState) => fn(state);
    ipcRenderer.on("liner:windowState", handler);
    return () => {
      ipcRenderer.removeListener("liner:windowState", handler);
    };
  },
});

const setLights = (l: Lights) => {
  const h = document.documentElement;
  if (!h) return void document.addEventListener("DOMContentLoaded", () => setLights(l), { once: true });
  h.style.setProperty("--lc-lights-y", `${l.y}px`);
  h.style.setProperty("--lc-lights-x", `${l.x}px`);
};
setLights(boot.lights);
// Full screen hides the traffic lights, so the page's top row moves back to the edge.
ipcRenderer.on("liner:lights", (_e, l: Lights) => setLights(l));
