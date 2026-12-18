/*
  The engine as a server's (LINER_SERVER=1, contracts/src/servers.ts): the whole engine, run as the person's own user by a
  systemd user service on a Linux machine they reach over SSH, so their bots carry on with the Mac closed. What differs from the
  Mac's engine is here and in main.ts:
  - its token is a 0600 file in its home (~/.liner-server/token), never in its arguments or environment, which the Mac reads
    once over ssh;
  - it listens on a Unix socket in a 0700 folder of its home besides 127.0.0.1, and the Mac's tunnel reaches only that socket;
  - SIGTERM, and an update's restart once idle, start nothing new and wait for the turns going (SERVER_DRAIN_MS at most);
  - it says what it is (server.facts) and what its bots are doing (server.bots), for Where bots live and the Mac's Bots list.
*/
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { arch, freemem, homedir, hostname, release, totalmem, type, uptime } from "node:os";
import { join } from "node:path";
import type { ProviderInfo, ServerBot, ServerBotNow, ServerFacts, ServerTool } from "../../contracts/src/index.ts";
import { membersOf, SERVER_DRAIN_MS } from "../../contracts/src/index.ts";
import { engineZone } from "./bot-wakes.ts";
import type { Bots } from "./bots.ts";
import type { Store } from "./store.ts";

/** What a server says to a message while it goes down or restarts. */
export const DRAINING = "This server is restarting. Send it again in a minute.";

/**
  The server engine's token: read from <home>/token, made there (random, 0600) the first time. Its mode is put right each start,
  as only the person may read it: anything that has it drives their agents.
*/
export function serverToken(home: string) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = join(home, "token");
  let token = "";
  try {
    token = readFileSync(file, "utf8").trim();
  } catch {
    // none yet
  }
  if (token.length < 32) {
    token = randomBytes(32).toString("hex");
    writeFileSync(file, `${token}\n`, { mode: 0o600 });
  }
  chmodSync(file, 0o600);
  return token;
}

/**
  The socket the Mac's tunnel reaches, in <home>/run: the folder made only the person's (0700) whatever it was, and a socket left
  by an engine that died removed first, as listening on its path would fail.
*/
export function serverSocket(home: string) {
  const dir = join(home, "run");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const sock = join(dir, "engine.sock");
  if (existsSync(sock)) rmSync(sock, { force: true });
  return sock;
}

/** Waits until `busy` says nothing runs, looking every `everyMs`, for `maxMs` at most. Whether it ended idle. */
export async function untilIdle(busy: () => boolean, maxMs: number, everyMs = 1000) {
  const end = Date.now() + maxMs;
  while (busy()) {
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, Math.min(everyMs, Math.max(0, end - Date.now()))));
  }
  return true;
}

/** The Linux distribution's own name (/etc/os-release), else the system's type and release. */
function osName() {
  try {
    const m = /^PRETTY_NAME="?([^"\n]+)"?/m.exec(readFileSync("/etc/os-release", "utf8"));
    if (m) return m[1];
  } catch {
    // not Linux, or none
  }
  return `${type()} ${release()}`;
}

/** Free memory as Linux counts what can be had (MemAvailable, page cache included), else the system's free. */
function memAvailable() {
  try {
    const m = /^MemAvailable:\s+(\d+)\s*kB/m.exec(readFileSync("/proc/meminfo", "utf8"));
    if (m) return Number(m[1]) * 1024;
  } catch {
    // not Linux
  }
  return freemem();
}

type ServerRuntime = { isRunning(threadId: string): boolean; providerInfo: ProviderInfo[]; draining?: string };

export class ServerMode {
  private store: Store;
  private runtime: ServerRuntime;
  private bots: Bots;
  private env: NodeJS.ProcessEnv;
  private version: string;
  private quit: () => void;
  readonly name = hostname();
  readonly zone = engineZone();
  /** Waiting for the turns going to end, to quit (a SIGTERM or an update's restart). */
  restarting = false;
  private going?: Promise<void>;
  /** How long it waits for turns going before it quits anyway: tests stand in for it. */
  drainMs = SERVER_DRAIN_MS;

  constructor(o: { store: Store; runtime: ServerRuntime; bots: Bots; env: NodeJS.ProcessEnv; version: string; quit: () => void }) {
    this.store = o.store;
    this.runtime = o.runtime;
    this.bots = o.bots;
    this.env = o.env;
    this.version = o.version;
    this.quit = o.quit;
  }

  /** Whether a bot speaks in any of its chats now. */
  private speaking(botId: string) {
    const b = this.store.bots.find((x) => x.id === botId);
    if (!b) return false;
    return [b.threadId, ...this.bots.groups.chatsOf(b.id)].some((id) => this.runtime.isRunning(id));
  }
  /** Bots living here: one still arriving (Bot.lives) isn't, until its move's last step. */
  private live() {
    return this.store.bots.filter((b) => !b.retired && !b.lives);
  }
  /** How many turns run now, a bot's or its work's: every one a restart waits for (drain), so Update's count is the wait's. */
  busy() {
    return this.store.threads.filter((t) => this.runtime.isRunning(t.id)).length;
  }
  /** Whether any turn runs now. */
  turning() {
    return this.busy() > 0;
  }

  /** server.facts: what this server is, and how it stands, for its card in Where bots live. */
  facts(): ServerFacts {
    const home = this.env.HOME || homedir();
    // Whether a tool is signed in here is told by its sign-in file being there, never by reading it. Off Linux (a stand-in on a
    // Mac), a sign-in may be in the keychain instead, so a missing file says nothing.
    const has = (file: string) => (existsSync(file) ? true : process.platform === "linux" ? false : undefined);
    const tool = (id: "claude" | "codex", label: string, file: string): ServerTool => {
      const info = this.runtime.providerInfo.find((p) => p.id === id);
      const installed = Boolean(info?.available);
      const signedIn = installed ? has(file) : undefined;
      return { id, label, installed, ...(signedIn !== undefined ? { signedIn } : {}), ...(info?.version ? { version: info.version } : {}) };
    };
    return {
      host: this.name,
      os: osName(),
      arch: arch(),
      uptime: Math.round(uptime()),
      memTotal: totalmem(),
      memFree: memAvailable(),
      version: this.version,
      zone: this.zone,
      tools: [tool("claude", "Claude Code", join(this.env.CLAUDE_CONFIG_DIR || join(home, ".claude"), ".credentials.json")), tool("codex", "Codex", join(this.env.CODEX_HOME || join(home, ".codex"), "auth.json"))],
      bots: this.live().length,
      busy: this.busy(),
      ...(this.restarting ? { restarting: true } : {}),
    };
  }

  /** server.bots: each bot living here and what it is doing now, for its row in the Mac's Bots list. */
  botsNow(): ServerBot[] {
    return this.live().map((b) => {
      const chats = [b.threadId, ...this.bots.groups.chatsOf(b.id)].map((id) => this.store.threads.find((t) => t.id === id)).filter((t) => t !== undefined);
      const now: ServerBotNow = b.paused
        ? "paused"
        : chats.some((t) => t.status === "waiting")
          ? "needs"
          : this.store.wakeRuns.some((r) => r.botId === b.id && r.state === "running")
            ? "waking"
            : this.speaking(b.id) || this.store.botTasks.some((x) => x.botId === b.id && x.state === "working")
              ? "working"
              : "idle";
      return { id: b.id, name: b.name, face: b.face, now, groupIds: this.store.botGroups.filter((g) => !g.ended && membersOf(g).includes(b.id)).map((g) => g.id), epoch: b.epoch ?? 0 };
    });
  }

  /**
    Goes down once the turns going have ended: nothing new starts meanwhile (no wake, no bot's turn, no message), for drainMs at
    most, then quit. A SIGTERM (systemd's stop or restart) and server.restartWhenIdle both come here; asked twice, it waits once.
  */
  drain() {
    if (this.going) return this.going;
    this.restarting = true;
    this.bots.draining = true;
    this.bots.wakes.stop();
    this.runtime.draining = DRAINING;
    this.going = untilIdle(() => this.turning(), this.drainMs).then(() => this.quit());
    return this.going;
  }

  /** server.restartWhenIdle: quits as soon as no turn runs, for systemd to start the engine just installed. How many turns run now. */
  restartWhenIdle() {
    void this.drain();
    return { busy: this.busy() };
  }
}
