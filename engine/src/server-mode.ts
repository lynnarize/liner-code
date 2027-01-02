/*
  The engine as a server's (LINER_SERVER=1, contracts/src/servers.ts): the whole engine, run as the person's own user by a
  systemd user service on a Linux machine they reach over SSH, so their bots carry on with the Mac closed. What differs from the
  Mac's engine is here and in main.ts:
  - its token is a 0600 file in its home (~/.liner-server/token), never in its arguments or environment, which the Mac reads
    once over ssh;
  - it listens on a Unix socket in a 0700 folder of its home besides 127.0.0.1, and the Mac's tunnel reaches only that socket;
  - SIGTERM, and an update's restart once idle, start nothing new and wait for the turns going (SERVER_DRAIN_MS at most);
  - it says what it is (server.facts) and what its bots are doing (server.bots), for Where bots live and the Mac's Bots list;
  - it can be given an API key of its own for Claude Code or Codex (server.setKey), typed for it by the person, kept in a 0600 file
    beside its token, as those tools keep their own sign-ins on a computer with no keychain;
  - the Mac may let its bots use the person's API endpoints and OpenCode Go (server.setModels), whose keys no agent here holds
    (server-models.ts);
  - a bot that moves here brings the token of its own Telegram bot, and the person's Composio key where it uses their apps
    (move-along.ts), each kept in a 0600 file here as one pasted here would be. No other key of the Mac's comes here.
*/
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { arch, freemem, hostname, release, totalmem, type, uptime } from "node:os";
import { join } from "node:path";
import type { Bot, ProviderInfo, ServerBot, ServerBotNow, ServerFacts, ServerTool } from "../../contracts/src/index.ts";
import { capAsks, membersOf, SERVER_DRAIN_MS, SERVER_KEY_MAX, SERVER_KEYS, tripsSwitch } from "../../contracts/src/index.ts";
import { engineZone } from "./bot-wakes.ts";
import type { Bots } from "./bots.ts";
import { which } from "./exec.ts";
import { signInFiles } from "./sign-ins.ts";
import type { ServerApis } from "./server-models.ts";
import type { Store } from "./store.ts";

/** What an agent on a server hears when it asks for the Browser or a picture of a page: the person's window can't show that computer's pages yet (ui/src/app/place.ts). */
export const NO_BROWSER = "The Browser isn't open in Liner Code: pages on this server can't be shown there yet. Go on without it.";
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

/** Free memory as Linux counts what can be had (MemAvailable, page cache included); undefined where the system doesn't say it. */
function memAvailable() {
  try {
    const m = /^MemAvailable:\s+(\d+)\s*kB/m.exec(readFileSync("/proc/meminfo", "utf8"));
    if (m) return Number(m[1]) * 1024;
  } catch {
    // not Linux
  }
  return undefined;
}

const GiB = 1024 ** 3;
/**
  How many bots can be at work at once in this memory: what is free, with a GiB for each at work now given back, a GiB kept for the
  system and the engine, and a GiB for each. The same rule a computer that runs sessions limits itself by (headless/facts.ts).
*/
export const roomFor = (free: number, busy: number) => Math.max(0, Math.floor((free + busy * GiB - GiB) / GiB));

/** Its name is its own: a folder with a keys.json reads as a headless home, closed whole to the agents (providers/acp.ts headlessHome), and the bots' worktrees are in this one. */
export const SERVER_KEYS_FILE = "server-keys.json";
/** The keys file: what the person gave this server, by the names the engine keeps keys under. Anything else in it is no key. */
export function readServerKeys(home: string): Record<string, string> {
  try {
    const j = JSON.parse(readFileSync(join(home, SERVER_KEYS_FILE), "utf8")) as Record<string, unknown>;
    return Object.fromEntries(Object.values(SERVER_KEYS).flatMap((k) => (typeof j[k] === "string" && j[k] ? [[k, j[k] as string]] : [])));
  } catch {
    return {};
  }
}

type ServerRuntime = { isRunning(threadId: string): boolean; providerInfo: ProviderInfo[]; draining?: string; keys?: Map<string, string> };

export class ServerMode {
  private store: Store;
  private runtime: ServerRuntime;
  private bots: Bots;
  private env: NodeJS.ProcessEnv;
  private version: string;
  private quit: () => void;
  /** The endpoints and Go the Mac lets the bots here use (server-models.ts); unset in a test of the rest. */
  readonly apis: ServerApis | undefined;
  readonly name = hostname();
  readonly zone = engineZone();
  /** Waiting for the turns going to end, to quit (a SIGTERM or an update's restart). */
  restarting = false;
  private going?: Promise<void>;
  /** How long it waits for turns going before it quits anyway: tests stand in for it. */
  drainMs = SERVER_DRAIN_MS;
  /** Its tools' programs and sign-in files as they stood when last looked at (changed). */
  private seen: string;

  constructor(o: { store: Store; runtime: ServerRuntime; bots: Bots; env: NodeJS.ProcessEnv; version: string; quit: () => void; apis?: ServerApis }) {
    this.store = o.store;
    this.runtime = o.runtime;
    this.bots = o.bots;
    this.env = o.env;
    this.version = o.version;
    this.quit = o.quit;
    this.apis = o.apis;
    for (const [k, v] of Object.entries(readServerKeys(o.store.home))) this.runtime.keys?.set(k, v);
    // Before the engine's first look at its tools (api.ts detect), so whatever comes after it counts as changed.
    this.seen = this.stands();
  }

  /** Where each tool keeps its sign-in here. */
  private signIns() {
    return signInFiles(this.env);
  }
  /** Each tool's program and sign-in file by when it was last written: an install that finishes, and signing in again, both tell. */
  private stands() {
    const at = (file: string | null) => {
      try {
        return file ? statSync(file).mtimeMs : 0;
      } catch {
        return 0;
      }
    };
    const files = this.signIns();
    return (["claude", "codex"] as const).map((id) => ((program) => [program ?? "", at(program), at(files[id])].join(" "))(which(id, this.env))).join("\n");
  }
  /**
    Whether a tool was installed, updated or signed in here since this was last asked: the person does that in a Terminal of their
    own, and nothing else tells the engine. Told by the files alone, so an unchanged computer never starts a tool to find out.
  */
  changed() {
    const now = this.stands();
    const was = this.seen;
    this.seen = now;
    return now !== was;
  }

  /**
    server.setKey: an API key for one tool here, typed for this server by the person, or null to take it away. api.ts then has
    Claude Code bill to its key, as setup does when one is added on the Mac, and to its own sign-in again without one.
  */
  setKey(p: { tool?: unknown; key?: unknown }) {
    const tool = p?.tool === "claude" || p?.tool === "codex" ? p.tool : undefined;
    const key = typeof p?.key === "string" ? p.key.trim() : null;
    if (!tool) throw new Error("A key here is for Claude Code or Codex.");
    if (key !== null && (!/^[\x21-\x7e]+$/.test(key) || key.length > SERVER_KEY_MAX)) throw new Error("That doesn't look like an API key: it is one word, with no spaces.");
    const name = SERVER_KEYS[tool];
    const all = readServerKeys(this.store.home);
    if (key) all[name] = key;
    else delete all[name];
    // Only the person's from its first byte, and whole or not at all.
    const file = join(this.store.home, SERVER_KEYS_FILE);
    const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    try {
      writeFileSync(tmp, `${JSON.stringify(all)}\n`, { mode: 0o600, flag: "wx" });
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
    if (key) this.runtime.keys?.set(name, key);
    else this.runtime.keys?.delete(name);
    return null;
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
  /** Of those, the ones that really run: a turn that waits for the person's answer does nothing until it comes (instabox/boxes.ts lets its computer sleep). */
  running() {
    return this.store.threads.filter((t) => t.status !== "waiting" && this.runtime.isRunning(t.id)).length;
  }
  /** Whether any turn runs now. */
  turning() {
    return this.busy() > 0;
  }

  /**
    When a routine here is next due, for a computer that sleeps until something wakes it (instabox/boxes.ts). A check isn't counted: it
    only looks, as often as every few minutes, and would keep such a computer awake for good. A plan's reset counts once its time is known.
  */
  nextWake(): number | undefined {
    if (this.bots.pause.on) return undefined;
    const awake = new Set(this.live().filter((b) => !b.paused).map((b) => b.id));
    const times = this.store.botRoutines.flatMap((r) => (!r.on || r.stopped || !awake.has(r.botId) || r.when.kind === "check" || (r.when.kind === "reset" && !r.armed && !r.waiting) ? [] : [r.waiting?.until ?? r.nextAt ?? Infinity]));
    const next = Math.min(...times);
    return Number.isFinite(next) ? next : undefined;
  }

  /** server.facts: what this server is, and how it stands, for its card in Where bots live. */
  facts(): ServerFacts {
    const files = this.signIns();
    // Whether a tool is signed in here is told by its sign-in file being there, never by reading it. Off Linux (a stand-in on a
    // Mac), a sign-in may be in the keychain instead, so a missing file says nothing.
    const has = (file: string) => (existsSync(file) ? true : process.platform === "linux" ? false : undefined);
    const tool = (id: "claude" | "codex", label: string, file: string): ServerTool => {
      const info = this.runtime.providerInfo.find((p) => p.id === id);
      const installed = Boolean(info?.available);
      const signedIn = installed ? has(file) : undefined;
      return { id, label, installed, ...(signedIn !== undefined ? { signedIn } : {}), ...(info?.version ? { version: info.version } : {}), ...(this.runtime.keys?.has(SERVER_KEYS[id]) ? { key: true as const } : {}) };
    };
    const free = memAvailable();
    return {
      host: this.name,
      os: osName(),
      arch: arch(),
      uptime: Math.round(uptime()),
      memTotal: totalmem(),
      kit: true,
      memFree: free ?? freemem(),
      ...(free !== undefined ? { room: roomFor(free, this.busy()) } : {}),
      takesKeys: true,
      ...(this.apis ? { models: this.apis.tools() } : {}),
      ...(tripsSwitch(this.env) ? { trips: true as const } : {}),
      version: this.version,
      zone: this.zone,
      tools: [tool("claude", "Claude Code", files.claude), tool("codex", "Codex", files.codex)],
      bots: this.live().length,
      busy: this.busy(),
      running: this.running(),
      ...(this.restarting ? { restarting: true } : {}),
      ...(this.nextWake() !== undefined ? { nextWake: this.nextWake() } : {}),
    };
  }

  /** server.bots: each bot living here and what it is doing now, for its row in the Mac's Bots list. It asks when its row there would say so (ui bots/words.ts botWaits), and when work of its waits for the person in its own session, which its chat shows too: nothing else on the Mac tells of that session. */
  botsNow(): ServerBot[] {
    // Stopped at the message limit, or at its week's part of the plan: it goes on only when the person says so, paused or not.
    const stopped = (b: Bot) => this.store.botTalks.some((t) => t.botId === b.id && t.heldBy === "count") || capAsks(b, this.store.botRoutines, Date.now());
    return this.live().map((b) => {
      const chats = [b.threadId, ...this.bots.groups.chatsOf(b.id)].map((id) => this.store.threads.find((t) => t.id === id)).filter((t) => t !== undefined);
      const now: ServerBotNow = b.paused
        ? stopped(b) ? "needs" : "paused"
        : chats.some((t) => t.status === "waiting") || b.skillAsk || b.toolAsk || b.makeAsk || b.teamAsk || b.telegramAsk || b.customersWait || b.appAsk || b.deskAsk || this.store.botTasks.some((x) => x.botId === b.id && !x.helper && x.state === "line" && x.ask) || this.store.threads.some((t) => t.work?.botId === b.id && !t.archived && t.status === "waiting") || this.store.botPlans.some((p) => p.botId === b.id && p.state === "asking") || stopped(b)
          ? "needs"
          : this.store.wakeRuns.some((r) => r.botId === b.id && r.state === "running")
            ? "waking"
            : this.speaking(b.id) || this.store.botTasks.some((x) => x.botId === b.id && x.state === "working" && (this.bots.groupsOn || !x.groupId))
              ? "working"
              // All paused at once (bots.pauseAll), a bot at rest is paused as well as one paused on its own.
              : this.bots.pause.on
                ? "paused"
                : "idle";
      return { id: b.id, name: b.name, face: b.face, now, groupIds: this.store.botGroups.filter((g) => this.bots.groupsOn && !g.ended && membersOf(g).includes(b.id)).map((g) => g.id), epoch: b.epoch ?? 0, threadId: b.threadId, at: Math.max(0, ...chats.map((t) => t.updatedAt)), ...(chats[0]?.unread ? { unread: true as const } : {}) };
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
    // Customers' messages wait at Telegram for the engine that starts next; a send on its way ends in its own time.
    void this.bots.telegram.stop();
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
