/*
  The engine, as a child process on Electron's own Node (ELECTRON_RUN_AS_NODE), so the app needs
  no Node installed. It runs engine/src/main.ts (inside the app, its bundle main.js), which prints `LINER_READY {"port":…}` once it
  listens. Its stdin stays open; when the app quits, the pipe closes and the engine stops with
  it. If it crashes, it comes back on the same port and token, so the page reconnects by itself.
*/
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, mkdirSync, renameSync, type WriteStream } from "node:fs";
import { homedir, hostname, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { HOME_HELD } from "../../contracts/src/index.ts";

export type Paths = { engine: string; ui: string };

// A test home (LINER_HOME) keeps its log apart, so a test copy doesn't write over your app's.
export const logDir = process.env.LINER_HOME ? join(process.env.LINER_HOME, "logs") : process.platform === "darwin" ? join(homedir(), "Library/Logs/Liner Code") : join(homedir(), ".liner-code", "logs");
export const logFile = join(logDir, "engine.log");
/** The launch before this one's log, kept so a report made after a crash and a relaunch still has the crash. */
export const previousLogFile = join(logDir, "engine.previous.log");

/** What the engine says of a folder another one holds (engine/src/store.ts), in the shell's language, as it is all the app shows then. Any other last words stay as they came. */
function heldWords(said: string) {
  const m = /^Another Liner Code engine \(pid (\S+)\) is using (.+)\. Quit it, or set LINER_HOME to run a second one on a folder of its own\.$/.exec(said);
  return m ? `Another Liner Code engine (pid ${m[1]}) is using ${m[2]}. Quit it, or set LINER_HOME to run a second one on a folder of its own.` : said;
}

export class Engine {
  port = 0;
  readonly token = randomBytes(24).toString("hex");
  /** The engine's data folder (LINER_HOME or ~/.liner-code), where a downloaded update waits. */
  home = "";
  onReady?: (port: number) => void;
  onFail?: (message: string) => void;
  private child?: ChildProcess;
  private restarts: number[] = [];
  private stopping = false;
  private retry?: NodeJS.Timeout;
  private log?: WriteStream;
  private keys: Record<string, string> = {};
  private keysRead: Promise<void> = Promise.resolve();
  private env: NodeJS.ProcessEnv = {};
  /** The environment the person's shell gives at this launch, while the engine runs on the last launch's (start). */
  private soon?: Promise<NodeJS.ProcessEnv>;
  /** The names of the keys that are kept and didn't open (keys.ts stuck), read once the keys are: the engine says so of what they are for. */
  private stuck: string[] = [];
  stuckKeys?: () => string[];
  /** Vault's key, that nothing was ever sealed by one here, or why there is none (keys.ts): asked for once the keys are read, when Electron is ready. */
  private vault: { key?: string; why?: string; fresh?: true } = { why: "Vault's key wasn't read." };
  vaultKey?: () => { key?: string; why?: string; fresh?: true };
  /** The key after all: the engine is about to save the first thing in Vault, and saves nothing before it is kept. */
  keepVaultKey?: () => { key?: string; why?: string };

  /**
    `keys` may still be on their way: the shell starts the engine before Electron is ready, and the keys need Electron
    (safeStorage). The engine reads its code meanwhile and waits for its first stdin line, the token and the keys,
    which goes as soon as they are read. A key saved before then (setKey) is kept over what was read.
    `soon`: `env` is what the person's shell said at the last launch, and this is what it says now, which goes on the next line. The
    engine shows the window its sessions meanwhile, and looks for no tool and starts no session before it.
  */
  start(paths: Paths, env: NodeJS.ProcessEnv, keys: Record<string, string> | Promise<Record<string, string>>, soon?: Promise<NodeJS.ProcessEnv>) {
    this.env = env;
    this.soon = soon?.then((now) => (this.env = now), () => this.env).finally(() => (this.soon = undefined));
    mkdirSync(logDir, { recursive: true });
    try {
      renameSync(logFile, previousLogFile);
    } catch {
      // the first launch
    }
    this.log = createWriteStream(logFile, { flags: "w" });
    // A full disk costs the log, not a crash dialog from the shell.
    this.log.on("error", (e) => console.error("[shell] the engine's log:", e.message));
    if (envNotices.length) {
      for (const line of envNotices) this.log.write(`${line}\n`);
      envNotices.length = 0;
    }
    // Keys that can't be read start the engine without them, as a file sealed by another build's key does.
    this.keysRead = Promise.resolve(keys).then((k) => void (this.keys = { ...k, ...this.keys }), () => {}).then(() => {
      this.stuck = (this.stuckKeys?.() ?? []).filter((name) => !this.keys[name]);
      if (this.vaultKey) this.vault = this.vaultKey();
    });
    this.launch(paths);
  }

  /** A key saved or removed since launch, so an engine that comes back after a crash has it as it is now. */
  setKey(provider: string, value: string | null) {
    this.stuck = this.stuck.filter((name) => name !== provider);
    if (value) this.keys[provider] = value;
    else delete this.keys[provider];
  }

  private launch(paths: Paths) {
    const { env, soon } = this;
    const child = spawn(process.execPath, [paths.engine, "--port", String(this.port), "--ui", paths.ui], {
      cwd: dirname(paths.engine),
      // The token and keys go over stdin, not the environment: anything running as you can read a
      // process's starting environment with `ps eww`, the agents the engine starts included.
      env: { ...env, ELECTRON_RUN_AS_NODE: "1", LINER_PATH: env.PATH, LINER_SECRETS: "stdin" },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child = child;
    // An engine that fell over as it started: its exit below brings it back. Unheard, this EPIPE would stop the shell with an error box.
    child.stdin.on("error", (e) => console.error("[shell] the engine's stdin:", e.message));
    void this.keysRead
      .then(() => child.stdin.writable && child.stdin.write(`${JSON.stringify({ token: this.token, keys: this.keys, ...(this.stuck.length ? { stuck: this.stuck } : {}), vault: this.vault, ...(soon ? { shellSoon: true } : {}) })}\n`))
      .then(() => soon)
      .then((now) => now && child.stdin.writable && child.stdin.write(`${JSON.stringify({ shell: Object.fromEntries([...SHELL_NAMES, "LINER_USER_NAME", "LINER_MACHINE"].map((n) => [n, now[n] ?? null])) })}\n`));
    let buffer = "";
    child.stdout.on("data", (data: Buffer) => {
      this.log?.write(data);
      buffer += data.toString("utf8");
      for (let nl = buffer.indexOf("\n"); nl >= 0; nl = buffer.indexOf("\n")) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (line === "LINER_VAULT_KEEP") {
          const said = this.keepVaultKey?.() ?? { why: "Vault's key can't be kept here." };
          // An engine that comes back after a crash finds the file, and needs the key it is sealed with.
          if (said.key) this.vault = said;
          if (child.stdin.writable) child.stdin.write(`${JSON.stringify({ vault: said })}\n`);
          continue;
        }
        if (!line.startsWith("LINER_READY ")) continue;
        try {
          const { port, home } = JSON.parse(line.slice("LINER_READY ".length)) as { port: number; home?: string };
          this.port = port;
          if (home) this.home = home;
          this.onReady?.(port);
        } catch {
          // not the line we wait for
        }
      }
    });
    // Its last words, for an engine that stops on purpose and says why (another engine holds its folder).
    let said = "";
    child.stderr.on("data", (data: Buffer) => {
      this.log?.write(data);
      said = (said + data.toString("utf8")).slice(-2000);
    });
    child.on("error", (e) => this.onFail?.(`The engine didn't start: ${e.message}`));
    child.on("exit", (code, signal) => {
      if (this.stopping || this.child !== child) return;
      // Another engine (npm run dev, say) holds the folder: starting this one again would only be refused again.
      if (code === HOME_HELD) return void this.onFail?.(heldWords(said.trim().split("\n").at(-1)?.replace(/^\[engine\]\s*/, "") ?? "") || "Another Liner Code engine is using Liner Code's folder.");
      // Back on the same port and token; more than five falls in a minute means something is wrong.
      const now = Date.now();
      this.restarts = [...this.restarts.filter((t) => now - t < 60_000), now];
      if (this.restarts.length > 5) {
        this.onFail?.(`The engine keeps stopping (exit ${code ?? signal}). Its log is in ${logFile.replace(homedir(), "~")}.`);
        return;
      }
      // A quit inside the wait doesn't bring one back.
      this.retry = setTimeout(() => {
        if (!this.stopping) this.launch(paths);
      }, 800);
    });
  }

  /**
    Stops the engine: its stdin closes, and it saves and exits. On Windows there's no SIGTERM to
    send (kill() ends it at once, before it has saved) and quitting the app takes it down with it,
    so this waits for it to go by itself, three seconds at most; the app waits on that.
  */
  stop(): Promise<void> {
    this.stopping = true;
    clearTimeout(this.retry);
    const child = this.child;
    child?.stdin?.end();
    if (process.platform !== "win32" || !child || child.exitCode !== null || child.signalCode !== null) {
      child?.kill("SIGTERM");
      // An engine that's stuck (hung, or stopped) can't run its own SIGTERM or stdin handlers, and the app
      // is gone by then: a detached reaper ends it after ten seconds if it is still that engine.
      const pid = child && child.exitCode === null && child.signalCode === null ? child.pid : undefined;
      if (pid) {
        try {
          spawn("/bin/sh", ["-c", `sleep 10; ps -p ${pid} -o command= | grep -q 'engine/src/main' && kill -9 ${pid}`], { detached: true, stdio: "ignore" }).unref();
        } catch {
          // No shell to reap with: the engine is left to end by itself, as before.
        }
      }
      return Promise.resolve();
    }
    return new Promise((done) => {
      const timer = setTimeout(() => {
        child.kill();
        done();
      }, 3000);
      child.once("exit", () => {
        clearTimeout(timer);
        done();
      });
    });
  }
}

const run = (cmd: string, args: string[], timeout = 5000) =>
  new Promise<string>((resolve) => execFile(cmd, args, { timeout, encoding: "utf8" }, (err, out) => resolve(err ? "" : out.trim())));

/**
  What an app opened from the Dock doesn't get from your shell rc files: PATH, and the CA, SSH-agent
  and locale variables a corporate proxy, 1Password's agent or a UTF-8 tool needs.
*/
const SHELL_NAMES = ["PATH", "LANG", "LC_ALL", "LC_CTYPE", "SSH_AUTH_SOCK", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS", "HOMEBREW_PREFIX", "JAVA_HOME", "__MISE_DIFF"];

/**
  The SHELL_NAMES a shell prints between marks (an interactive one may greet you first), the empty
  ones left out. It runs in a session of its own with nothing on stdin, so it never reaches for a
  terminal or waits on a question; whatever it hasn't said in `timeout` ms is left.
*/
const envNotices: string[] = [];

const shellEnv = (sh: string, flags: string[], timeout: number) =>
  new Promise<Record<string, string>>((resolve) => {
    const child = spawn(sh, [...flags, `printf "__LINER_ENV__"; printf "%s\\0" ${SHELL_NAMES.map((n) => `"${n}=$${n}"`).join(" ")}; printf "__LINER_ENV__"`], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const vars: Record<string, string> = {};
      for (const entry of /__LINER_ENV__(.*?)__LINER_ENV__/s.exec(out)?.[1]?.split("\0") ?? []) {
        const eq = entry.indexOf("=");
        const value = eq > 0 ? entry.slice(eq + 1).trim() : "";
        if (value) vars[entry.slice(0, eq)] = value;
      }
      resolve(vars);
    };
    const timer = setTimeout(() => {
      const msg = `[shell] loginEnvironment: ${sh} ${flags.join(" ")} timed out after ${timeout}ms; falling back`;
      console.warn(msg);
      envNotices.push(msg);
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL");
      } catch {
        // already gone
      }
      done();
    }, timeout);
    child.stdout.on("data", (d: Buffer) => {
      out += d.toString("utf8");
      // Said: something it left running may hold stdout open, so this doesn't wait for the close.
      if (out.split("__LINER_ENV__").length > 2) done();
    });
    child.on("error", done);
    child.on("close", done);
  });

/**
  What to keep of `env` (loginEnvironment) for the next launch, which starts on it while the shell is still reading its rc files: the
  shell's own values, never one that the app was opened with, as launchd's SSH_AUTH_SOCK is another after each restart of the Mac. And
  never __MISE_DIFF, which holds every value mise set, tokens too: that one stays in memory.
*/
export const keptOf = (env: NodeJS.ProcessEnv, opened: NodeJS.ProcessEnv = process.env): Record<string, string> =>
  Object.fromEntries(SHELL_NAMES.flatMap((n) => (env[n] && (n === "PATH" || (n !== "__MISE_DIFF" && env[n] !== opened[n])) ? [[n, env[n]]] : [])));

/** The environment of the last launch, from what was kept of it; nothing where none was, or not in a form this app wrote. */
export function keptEnvironment(kept: unknown, opened: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv | undefined {
  const said = kept && typeof kept === "object" ? Object.entries(kept).filter((e): e is [string, string] => SHELL_NAMES.includes(e[0]) && typeof e[1] === "string" && e[1] !== "") : [];
  return said.some(([n]) => n === "PATH") ? { ...opened, ...Object.fromEntries(said) } : undefined;
}

/**
  The user's shell's PATH, CA, SSH-agent and locale variables, which an app opened from the Dock
  doesn't get, plus where tools often land. A folder that isn't there yet is kept too: a tool's installer makes it while the
  app runs, and the engine has this PATH for as long as it runs, so without it the tool would be found only after a quit.
*/
export async function loginEnvironment(kept: () => unknown = () => undefined): Promise<NodeJS.ProcessEnv> {
  const env = { ...process.env };
  if (process.platform === "win32") return windowsEnvironment(env);
  const sh = process.env.SHELL || "/bin/zsh";
  // Interactive as well as login: nvm, Volta, pnpm, mise and asdf go on PATH in .zshrc, which a
  // login shell alone doesn't read. A shell whose .zshrc stalls still gets its login PATH.
  const first = await shellEnv(sh, ["-i", "-l", "-c"], 8000);
  const shell = first.PATH ? first : await shellEnv(sh, ["-l", "-c"], 5000);
  // A shell that said nothing at all this time (its rc files stalled) said it at an earlier launch.
  const before = shell.PATH ? undefined : keptEnvironment(kept());
  if (before) return before;
  // The shell starts from this environment, so a value it doesn't change comes back the same; one it
  // sets (1Password's SSH_AUTH_SOCK over launchd's) wins.
  for (const n of SHELL_NAMES) if (n !== "PATH" && shell[n]) env[n] = shell[n];
  // Terminal sets LANG itself, not the rc files: without one, tools would run in the C locale.
  if (!env.LANG && !env.LC_ALL && !env.LC_CTYPE) env.LC_CTYPE = "en_US.UTF-8";
  const path = shell.PATH || process.env.PATH || "/usr/bin:/bin";
  const parts = path.split(":");
  const home = homedir();
  const extra = ["/opt/homebrew/bin", "/usr/local/bin", ".local/bin", ".bun/bin", ".volta/bin", ".opencode/bin", ".grok/bin", "Library/pnpm", ".local/share/mise/shims", ".asdf/shims"]
    .map((p) => (p.startsWith("/") ? p : join(home, p)))
    .filter((p) => !parts.includes(p));
  env.PATH = [...parts, ...extra].join(":");
  return env;
}

/**
  On Windows an app from the Start menu has your PATH already; it comes as "Path", which a copy of
  the environment keeps (and LINER_PATH reads as PATH), so it's put under one spelling, PATH, with
  the folders agent tools install to that aren't on it yet.
*/
function windowsEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  let path = "";
  for (const k of Object.keys(env))
    if (k.toUpperCase() === "PATH") {
      path ||= env[k] ?? "";
      delete env[k];
    }
  const parts = path.split(";").filter(Boolean);
  const has = new Set(parts.map((p) => p.replace(/[\\/]+$/, "").toLowerCase()));
  const { APPDATA: roaming, LOCALAPPDATA: local, USERPROFILE: home = homedir() } = env;
  const extra = [roaming && join(roaming, "npm"), local && join(local, "Volta", "bin"), local && join(local, "pnpm"), join(home, ".local", "bin"), join(home, ".bun", "bin"), join(home, "scoop", "shims"), local && join(local, "Microsoft", "WinGet", "Links")].filter((p): p is string => Boolean(p) && !has.has(p!.toLowerCase()));
  env.PATH = [...parts, ...extra].join(";");
  return env;
}

/** Your full name and this computer's, for the sidebar and Setup. */
export async function whoami(): Promise<{ user: string; machine: string }> {
  const mac = process.platform === "darwin";
  const [user, machine] = await Promise.all([mac ? run("id", ["-F"]) : Promise.resolve(""), mac ? run("scutil", ["--get", "ComputerName"]) : Promise.resolve("")]);
  return { user: user || userInfo().username, machine: machine || hostname().replace(/\.local$/, "") || "This computer" };
}
