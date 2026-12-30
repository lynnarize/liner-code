/*
  A bot's browser on the person's own computer: the Chrome they have, started with a folder of the bot's own, so it has none of their
  sign-ins and they have none of its. It draws no window while the bot works, and is driven over a pair of pipes. Where a site signs nobody in
  while a program drives the browser, the person gets a plain window of the same Chrome, with nothing driving it, until they hand it back.
*/
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { Cdp } from "./cdp.ts";
import { Chrome, VIEW } from "./chrome.ts";
import { HOST_RULES } from "./where.ts";

/** The browsers that can be driven this way, the first one there is taken: Chrome before what is built on it. */
export function findChrome(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | undefined {
  if (env.LINER_CHROME) return existsSync(env.LINER_CHROME) ? env.LINER_CHROME : undefined;
  if (platform === "darwin") {
    const apps = ["Google Chrome", "Chromium", "Brave Browser", "Microsoft Edge"];
    return ["/Applications", join(env.HOME ?? homedir(), "Applications")].flatMap((d) => apps.map((a) => join(d, `${a}.app/Contents/MacOS/${a}`))).find((p) => existsSync(p));
  }
  if (platform === "win32") return [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].flatMap((d) => (d ? [join(d, "Google/Chrome/Application/chrome.exe"), join(d, "Microsoft/Edge/Application/msedge.exe")] : [])).find((p) => existsSync(p));
  return ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"].flatMap((n) => (env.PATH ?? "").split(delimiter).filter(Boolean).map((d) => join(d, n))).find((p) => existsSync(p));
}

const ends = (k: ChildProcess, ms: number) =>
  new Promise<boolean>((ok) => {
    if (k.exitCode !== null || k.signalCode) return ok(true);
    const t = setTimeout(() => ok(false), ms);
    k.once("close", () => (clearTimeout(t), ok(true)));
  });

export class LocalBrowser {
  readonly kind = "browser" as const;
  private exe: string;
  private dir: string;
  private env: NodeJS.ProcessEnv;
  private kid?: ChildProcess;
  private chrome?: Chrome;
  plain = false;
  ended?: () => void;
  changed?: () => void;

  constructor(o: { exe: string; dir: string; env: NodeJS.ProcessEnv }) {
    this.exe = o.exe;
    this.dir = o.dir;
    this.env = o.env;
  }

  private run(args: string[], driven: boolean) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    // Only what a program needs of this one's environment: keys of the person's may be in the rest.
    const env = Object.fromEntries(["PATH", "HOME", "USER", "LOGNAME", "LANG", "TMPDIR", "TEMP", "TMP", "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "SYSTEMROOT", "LOCALAPPDATA", "APPDATA", "USERPROFILE", "PROGRAMFILES", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY"].flatMap((k) => (this.env[k] ? [[k, this.env[k]]] : [])));
    const more = (this.env.LINER_CHROME_ARGS ?? "").split(" ").filter(Boolean);
    return spawn(this.exe, [`--user-data-dir=${this.dir}`, "--no-first-run", "--no-default-browser-check", "--restore-last-session", "--hide-crash-restore-bubble", "--disable-background-mode", ...more, ...args], { stdio: driven ? ["ignore", "ignore", "ignore", "pipe", "pipe"] : "ignore", env });
  }

  async start() {
    const k = (this.kid = this.run(["--headless=new", "--remote-debugging-pipe", `--host-resolver-rules=${HOST_RULES}`, `--window-size=${VIEW.width},${VIEW.height}`], true));
    const failed = new Promise<never>((_, no) => k.once("error", () => no(new Error("Chrome couldn't be started on this computer."))));
    const c = new Chrome(new Cdp(k.stdio[4] as NodeJS.ReadableStream as import("node:stream").Readable, k.stdio[3] as import("node:stream").Writable), { guarded: true });
    c.cdp.onEnd(() => {
      if (this.chrome !== c) return;
      this.chrome = undefined;
      this.ended?.();
    });
    c.changed = () => this.changed?.();
    await Promise.race([c.start(), failed]);
    this.chrome = c;
    this.plain = false;
  }

  async browser(): Promise<Chrome> {
    if (!this.chrome) throw new Error("The browser is closed.");
    return this.chrome;
  }
  get open() {
    return this.chrome;
  }

  private async shut() {
    const c = this.chrome;
    const k = this.kid;
    this.chrome = undefined;
    if (!k) return;
    if (c) await c.quit();
    // Asked to end, Chrome closes as its own Quit does and keeps its tabs and sign-ins.
    if (!(await ends(k, c ? 4000 : 0))) k.kill("SIGTERM");
    if (!(await ends(k, 5000))) k.kill("SIGKILL");
  }

  async undrive(url?: string) {
    await this.shut();
    this.plain = true;
    const k = (this.kid = this.run(["--new-window", ...(url ? [url] : [])], false));
    // The person closed the window: that is a way to hand it back.
    k.once("error", () => {});
    k.once("close", () => this.kid === k && this.plain && this.ended?.());
  }
  async drive() {
    if (!this.plain) return;
    this.plain = false;
    await this.shut();
    await this.start();
  }

  async picture(): Promise<Buffer> {
    return (await this.browser()).picture();
  }

  async stop() {
    this.ended = undefined;
    this.plain = false;
    await this.shut();
  }
}
