/*
  A bot's desktop on a server: an account of its own there, with a screen and Chrome on it (helper.ts, put there by setup.ts). The engine
  starts its parts through the one right it has, sudo for that one program as that one kind of account, and talks to them over their pipes.
*/
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { Cdp } from "./cdp.ts";
import { Chrome } from "./chrome.ts";
import { Screen } from "./rfb.ts";
import { DESK_PROGRAM, DESK_VERSION } from "./setup-script.ts";

export const SIZE = { width: 1280, height: 800 };
const VERSION_FILE = "/etc/liner-code/desk-version";

/** Whether this computer was set up for desktops, by this version or one that has to be set up again. */
export function deskHere(): "yes" | "old" | "no" {
  try {
    return !existsSync(DESK_PROGRAM) ? "no" : Number(readFileSync(VERSION_FILE, "utf8")) === DESK_VERSION ? "yes" : "old";
  } catch {
    return "no";
  }
}

const words: Record<string, string> = {
  wall: "The fence round this computer isn't up, so it wasn't started. Set up the bots' computers on this server again.",
  screen: "Its screen didn't start.",
  chrome: "Chrome isn't on this server any more. Set up the bots' computers there again.",
};

/** The first line a part of it says. */
const first = (k: ChildProcess, ms: number) =>
  new Promise<Record<string, unknown>>((ok, no) => {
    let s = "";
    let err = "";
    const timer = setTimeout(() => (k.kill(), no(new Error("The computer didn't start in time."))), ms);
    k.stderr?.on("data", (b: Buffer) => err.length < 4000 && (err += b.toString("utf8")));
    const take = (b: Buffer) => {
      s += b.toString("utf8");
      const at = s.indexOf("\n");
      if (at < 0) return;
      clearTimeout(timer);
      k.stdout!.off("data", take);
      try {
        const r = JSON.parse(s.slice(0, at)) as Record<string, unknown>;
        if (typeof r.fail === "string") no(new Error(words[r.fail] ?? "The computer didn't start."));
        else ok(r);
      } catch {
        no(new Error("The computer didn't start."));
      }
    };
    k.stdout!.on("data", take);
    k.on("error", (e) => (clearTimeout(timer), no(e)));
    k.on("close", () => (clearTimeout(timer), no(new Error(/password is required|not allowed|may not run/i.test(err) ? "This server no longer lets Liner Code start computers. Set them up there again." : "The computer didn't start."))));
  });

export class LinuxDesk {
  readonly kind = "desktop" as const;
  private n: number;
  private kids = new Set<ChildProcess>();
  private browsers?: Promise<Chrome>;
  private chromeKid?: ChildProcess;
  private driven?: Chrome;
  private screen!: Screen;
  /** It ended by itself: the server ran out of memory, or someone there stopped it. */
  ended?: () => void;
  /** Chrome's tab changed. */
  changed?: () => void;
  plain = false;

  constructor(n: number) {
    this.n = n;
  }

  private run(args: string[], input: "pipe" | "ignore" = "pipe"): ChildProcess {
    const k = spawn("sudo", ["-n", "-H", "-u", `liner-desk${this.n}`, DESK_PROGRAM, ...args], { stdio: [input, "pipe", "pipe"], env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" } });
    this.kids.add(k);
    k.on("close", () => this.kids.delete(k));
    k.stdin?.on("error", () => {});
    return k;
  }

  static async wipe(n: number) {
    const d = new LinuxDesk(n);
    await first(d.run(["wipe"], "ignore"), 60_000);
  }

  async start() {
    const k = this.run(["screen", `${SIZE.width}x${SIZE.height}`]);
    await first(k, 30_000);
    k.on("close", () => this.ended?.());
    const r = this.line();
    this.screen = new Screen({ from: r.stdout!, to: r.stdin! });
    await this.screen.start();
  }

  /** The screen's own protocol, on a line of its own: one for the bot's hands, one for each window that watches. */
  line(): ChildProcess {
    return this.run(["rfb"]);
  }

  /** Chrome on it, started when it is first asked for. */
  browser(url?: string): Promise<Chrome> {
    return (this.browsers ??= this.openChrome(url).catch((e) => ((this.browsers = undefined), Promise.reject(e))));
  }
  /** Chrome where it is open and driven already, without opening it. */
  get open(): Chrome | undefined {
    return this.driven;
  }
  private async openChrome(url?: string): Promise<Chrome> {
    const k = (this.chromeKid = this.run(["chrome", ...(url ? [url] : [])]));
    const c = new Chrome(new Cdp(k.stdout!, k.stdin!));
    c.cdp.onEnd(() => {
      if (this.driven === c) this.driven = undefined;
      if (this.chromeKid === k) this.browsers = undefined;
      this.changed?.();
    });
    c.changed = () => this.changed?.();
    await c.start();
    this.plain = false;
    this.driven = c;
    return c;
  }

  /** The same Chrome with its tabs, with nothing driving it, for a site that signs nobody in otherwise. */
  async undrive(url?: string) {
    await this.shut();
    this.plain = true;
    this.run(["chrome", "plain", ...(url ? [url] : [])], "ignore");
  }
  async drive() {
    if (!this.plain) return;
    await this.shut();
    this.plain = false;
    await this.browser();
  }
  /** Sudo's own process is root's, which the engine can't stop: the helper closes Chrome from inside. */
  private async shut() {
    this.browsers = undefined;
    this.driven = undefined;
    this.chromeKid = undefined;
    await first(this.run(["unchrome"], "ignore"), 15_000);
  }

  async app(name: "terminal" | "files") {
    await first(this.run(["app", name], "ignore"), 10_000);
  }

  picture = () => this.screen.picture();
  get hands() {
    return this.screen;
  }

  /** Ends everything of it: its programs go as the screen's stdin closes. What it saved stays. */
  async stop() {
    this.ended = undefined;
    await this.driven?.quit();
    for (const k of this.kids) k.stdin?.end();
    await Promise.race([Promise.all([...this.kids].map((k) => new Promise((r) => k.on("close", r)))), new Promise((r) => setTimeout(r, 6000).unref())]);
  }
}
