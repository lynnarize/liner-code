/*
  A stand-in for `ssh` and the server it reaches, for the tests of your servers (servers.ts). Not a test file itself.

  `fakeServerSsh()` writes a small `ssh` program into a temp folder for the engine's PATH, as ssh-env-fake.ts does for
  environments. It writes down every call it gets, then: with `fail` set it says what a real ssh says for that and exits 255;
  with `-L <socket here>:<socket there>` it is the tunnel, a forward from a Unix socket on this side to the server engine's
  socket, refused as ssh refuses it when a file is already at the path here, and the file left behind when it ends, as a
  dropped tunnel leaves it; otherwise it runs the remote command with `sh -c` here, in a temp home that stands for the
  server's, with a PATH of its own: a `node`, an `npm` that installs a package without the network (the repo's node_modules
  linked in), and a `systemctl` and `loginctl` that say there is no systemd unless a test turns a pretend one on.

  `standInPackage()` is a server package whose engine is `runStandIn()` below: a small server engine on the socket, with its
  token in a 0600 file kept across restarts, server.facts, server.bots, server.restartWhenIdle and the move.* halves of an
  `Owner`, its bots kept in a file so a test reads both engines after every step. A bot that came from a real engine (always-on-*.test.ts)
  goes back with all its bundle brought, and with what was sent to its chat there meanwhile. `fail.json` in its home drops the answer of
  one call, before or after it is done, as a tunnel that drops does. The real engine in server mode is reached the same way
  (servers-real.test.ts).
*/
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { hostname } from "node:os";
import { shortTmpdir } from "./temp.ts";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Bot, BotCopy, BotCopyMore, MoveBundle, MovePlan, MoveProject, ServerBot, ServerFacts } from "../../contracts/src/index.ts";

export type FakeCfg = {
  /** What a real ssh would fail with, for every call while set. */
  fail?: "host-key" | "key" | "unreachable";
  /** A tunnel that dies on its own after this long. */
  tunnelDiesMs?: number;
  /** A pretend systemd for the user: systemctl --user answers, and `enable --now` starts what the unit says. */
  systemd?: boolean;
  /** What loginctl says of lingering. */
  linger?: "yes" | "no";
  /** The server's PATH; the fake's own bin (node, npm, systemctl) first unless a test says. */
  path?: string;
  home: string;
};

export type FakeServer = {
  root: string;
  /** The folder the fake `ssh` is in, to go first on the engine's PATH. */
  bin: string;
  dir: string;
  /** The server's home, its bin, and Liner's folder there. */
  remoteHome: string;
  remoteBin: string;
  liner: string;
  /** This Mac's home (with ~/.ssh) and this Mac engine's home. */
  macHome: string;
  macLiner: string;
  env: NodeJS.ProcessEnv;
  set: (c: Partial<FakeCfg>) => void;
  calls: () => string[][];
  tunnels: () => { local: string; far: string; pid: number }[];
  npmCalls: () => string[][];
  systemctlCalls: () => string[][];
  /** The server engine stopped (by its pid file), as a server that went away. */
  killEngine: () => void;
  /** Everything stopped and the folders gone. */
  cleanup: () => void;
};

const REPO = join(import.meta.dirname, "..", "..");

export function fakeServerSsh(): FakeServer {
  // Under /tmp where there is one: a socket's path has to stay short, and macOS's own temp folder is long.
  const root = realpathSync(mkdtempSync(join(shortTmpdir(), "lc-srv-")));
  const bin = join(root, "bin");
  const dir = join(root, "fake");
  const remoteHome = join(root, "server-home");
  const remoteBin = join(root, "server-bin");
  const macHome = join(root, "mac-home");
  const macLiner = join(root, "mac-liner");
  for (const d of [bin, dir, remoteHome, remoteBin, join(macHome, ".ssh"), macLiner]) mkdirSync(d, { recursive: true });
  chmodSync(remoteHome, 0o700);
  const node = process.execPath;
  writeFileSync(
    join(bin, "ssh"),
    `#!${node}
const fs = require("fs"), net = require("net"), path = require("path"), { spawn } = require("child_process");
const dir = process.env.FAKE_SSH_DIR;
const cfg = JSON.parse(fs.readFileSync(path.join(dir, "cfg.json"), "utf8"));
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, "calls.jsonl"), JSON.stringify(args) + "\\n");
const dd = args.indexOf("--");
const opts = dd < 0 ? args : args.slice(0, dd);
const remote = dd < 0 ? [] : args.slice(dd + 2);
const fail = (text) => { process.stderr.write(text + "\\n"); process.exit(255); };
if (cfg.fail === "host-key") fail("No ED25519 host key is known for harbor and you have requested strict checking.\\nHost key verification failed.");
if (cfg.fail === "key") fail("me@harbor: Permission denied (publickey).");
if (cfg.fail === "unreachable") fail("ssh: connect to host harbor port 22: Connection refused");
const l = opts.indexOf("-L");
if (l >= 0) {
  const spec = opts[l + 1];
  const i = spec.indexOf(":");
  const local = spec.slice(0, i), far = spec.slice(i + 1);
  if (!path.isAbsolute(local) || !path.isAbsolute(far)) fail("Bad local forwarding specification '" + spec + "'");
  if (fs.existsSync(local)) fail("unix_listener: cannot bind to path " + local + ": Address already in use\\nCould not request local forwarding.");
  const server = net.createServer((c) => {
    const up = net.connect(far);
    c.pipe(up); up.pipe(c);
    up.on("error", () => c.destroy()); c.on("error", () => up.destroy());
    up.on("close", () => c.destroy()); c.on("close", () => up.destroy());
  });
  server.on("error", () => fail("Could not request local forwarding."));
  server.listen(local, () => {
    fs.chmodSync(local, 0o600);
    fs.appendFileSync(path.join(dir, "tunnels.jsonl"), JSON.stringify({ local, far, pid: process.pid }) + "\\n");
  });
  if (cfg.tunnelDiesMs) setTimeout(() => fail("Connection to harbor closed by remote host."), cfg.tunnelDiesMs);
  // The socket file stays when the tunnel ends: the next tunnel finds it there.
  process.on("SIGTERM", () => process.exit(0));
  return;
}
// The stand-in server shares this disk, so it may clone a project whose origin is a folder here (LINER_ALLOW_LOCAL_ORIGIN).
const child = spawn("sh", ["-c", remote.join(" ")], { stdio: "inherit", env: { HOME: cfg.home, PATH: cfg.path, USER: process.env.USER || "me", FAKE_SSH_DIR: dir, LINER_ALLOW_LOCAL_ORIGIN: "1" } });
child.on("close", (code) => process.exit(code == null ? 1 : code));
`,
    { mode: 0o755 },
  );
  // The server's npm: installs a package's dependencies by linking this repo's node_modules in, so nothing is fetched.
  writeFileSync(
    join(remoteBin, "npm"),
    `#!${node}
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
fs.appendFileSync(path.join(process.env.HOME, "npm-calls.jsonl"), JSON.stringify(args) + "\\n");
if (args[0] === "prefix") { console.log(path.join(process.env.HOME, ".npm-global")); process.exit(0); }
if (args[0] !== "install") process.exit(1);
const nm = path.join(process.cwd(), "node_modules");
if (!fs.existsSync(nm)) fs.symlinkSync(${JSON.stringify(join(REPO, "node_modules"))}, nm);
`,
    { mode: 0o755 },
  );
  // A pretend systemd for the person: off unless a test turns it on; then `enable --now` starts what the unit's lines say.
  writeFileSync(
    join(remoteBin, "systemctl"),
    `#!${node}
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const dir = process.env.FAKE_SSH_DIR;
const cfg = JSON.parse(fs.readFileSync(path.join(dir, "cfg.json"), "utf8"));
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, "systemctl.jsonl"), JSON.stringify(args) + "\\n");
if (!cfg.systemd || args[0] !== "--user") process.exit(1);
// As the real one: a unit that runs already is left as it is, whatever was installed since.
const alive = () => { try { process.kill(Number(fs.readFileSync(path.join(process.env.HOME, ".liner-server", "run", "engine.pid"), "utf8")), 0); return true; } catch { return false; } };
if (args[1] === "enable" && args.includes("--now") && !alive()) {
  const h = process.env.HOME;
  const unit = fs.readFileSync(path.join(h, ".config", "systemd", "user", "liner-server.service"), "utf8");
  const words = (s) => [...s.matchAll(/"([^"]*)"|(\\S+)/g)].map((m) => m[1] ?? m[2]);
  const exec = words(unit.match(/^ExecStart=(.*)$/m)[1]);
  const env = {};
  for (const m of unit.matchAll(/^Environment=(.*)$/gm)) { const [kv] = words(m[1]); const i = kv.indexOf("="); env[kv.slice(0, i)] = kv.slice(i + 1).replace(/%h/g, h); }
  const log = fs.openSync(path.join(h, ".liner-server", "engine.log"), "a");
  const c = spawn(exec[0], exec.slice(1), { env: { HOME: h, ...env }, cwd: h, detached: true, stdio: ["ignore", log, log] });
  fs.writeFileSync(path.join(h, ".liner-server", "run", "engine.pid"), String(c.pid));
  c.unref();
}
process.exit(0);
`,
    { mode: 0o755 },
  );
  writeFileSync(
    join(remoteBin, "loginctl"),
    `#!${node}
const fs = require("fs"), path = require("path");
const cfg = JSON.parse(fs.readFileSync(path.join(process.env.FAKE_SSH_DIR, "cfg.json"), "utf8"));
const args = process.argv.slice(2);
if (!cfg.systemd) process.exit(1);
if (args[0] === "show-user") { console.log("Linger=" + (cfg.linger || "no")); process.exit(0); }
process.exit(1);
`,
    { mode: 0o755 },
  );
  symlinkSync(node, join(remoteBin, "node"));
  const cfg: FakeCfg = { home: remoteHome, path: `${remoteBin}:/usr/bin:/bin` };
  const write = () => writeFileSync(join(dir, "cfg.json"), JSON.stringify(cfg));
  write();
  writeFileSync(join(dir, "calls.jsonl"), "");
  const lines = (f: string) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const liner = join(remoteHome, ".liner-server");
  const killEngine = () => {
    try {
      process.kill(Number(readFileSync(join(liner, "run", "engine.pid"), "utf8").trim()), "SIGKILL");
    } catch {
      // not running
    }
  };
  return {
    root,
    bin,
    dir,
    remoteHome,
    remoteBin,
    liner,
    macHome,
    macLiner,
    env: { HOME: macHome, PATH: `${bin}:/usr/bin:/bin`, FAKE_SSH_DIR: dir },
    set: (c) => (Object.assign(cfg, c), write()),
    calls: () => lines(join(dir, "calls.jsonl")),
    tunnels: () => lines(join(dir, "tunnels.jsonl")),
    npmCalls: () => lines(join(remoteHome, "npm-calls.jsonl")),
    systemctlCalls: () => lines(join(dir, "systemctl.jsonl")),
    killEngine,
    cleanup: () => {
      killEngine();
      for (const t of lines(join(dir, "tunnels.jsonl")) as { pid: number }[]) {
        try {
          process.kill(t.pid, "SIGKILL");
        } catch {
          // gone
        }
      }
      try {
        // What was only just killed, and the tools it ran, may still write a file as its folder goes.
        rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
      } catch {
        // no fault of what was tested: it goes with the process's own folder (temp.ts)
      }
    },
  };
}

/** A server package whose engine is the stand-in below: package.json and engine/src/main.ts, as one top folder in a .tgz. */
export function standInPackage(root: string, version: string) {
  const d = join(root, `stand-in-${version}-${randomBytes(3).toString("hex")}`);
  mkdirSync(join(d, "server", "engine", "src"), { recursive: true });
  writeFileSync(join(d, "server", "package.json"), JSON.stringify({ name: "@liner-code/server", version, type: "module" }));
  writeFileSync(join(d, "server", "engine", "src", "main.ts"), `import { runStandIn } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "servers-fake.ts")).href)};\nawait runStandIn(import.meta.dirname);\n`);
  const file = join(d, "p.tgz");
  execFileSync("tar", ["-czf", file, "-C", d, "server"], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
  return { file, version, sha256: createHash("sha256").update(readFileSync(file)).digest("hex") };
}

/* ---------------------------------------------------------------- an engine's bots, for moves */

type OwnedBot = { id: string; name: string; agent?: string; group?: string; epoch?: number; lives?: { on: string; name: string; state: "leaving" | "arriving" | "gone"; moveId: string } };
/** What a real engine's bundle brought of one bot, given back as it leaves. */
type Brought = Pick<MoveBundle, "homes" | "threads" | "items" | "memory" | "routines"> & { bot: Bot };
type OwnerState = { bots: Record<string, OwnedBot>; adopted: Record<string, string[]>; fail?: Record<string, number>; sneak?: OwnedBot; brought?: Record<string, Brought>; /** Why no bot leaves here now, as something that passes. */ busy?: string; /** An engine from before backups: it knows nothing of move.copy. */ old?: boolean };

/**
  One engine's bots and its half of moves, kept in a file: the same calls as move.*, each idempotent by moveId as BotMove's
  are. `awake()` is the bots this engine runs now (no `lives`, so not one still arriving); a test checks
  that no bot is live on both after every step. Each bot carries its ownership number (Bot.epoch) as BotMove's do.
*/
export class Owner {
  readonly file: string;
  readonly name: string;
  constructor(file: string, name: string, bots: OwnedBot[] = []) {
    this.file = file;
    this.name = name;
    if (!existsSync(file) || bots.length) this.write({ bots: Object.fromEntries(bots.map((b) => [b.id, b])), adopted: {} });
  }
  read(): OwnerState {
    try {
      return JSON.parse(readFileSync(this.file, "utf8")) as OwnerState;
    } catch {
      return { bots: {}, adopted: {} };
    }
  }
  /** Whole at once: a test reads it while the stand-in, a process of its own, writes it, and half a file would read as a server with no bots. */
  write(s: OwnerState) {
    const half = `${this.file}.${process.pid}`;
    writeFileSync(half, JSON.stringify(s));
    renameSync(half, this.file);
  }
  /** The next call of `method` here throws, as a refusal in so many words. */
  failNext(method: string) {
    const s = this.read();
    s.fail = { ...(s.fail ?? {}), [method]: 1 };
    this.write(s);
  }
  private failing(method: string) {
    const s = this.read();
    if (!s.fail?.[method]) return;
    delete s.fail[method];
    this.write(s);
    throw new Error(`${this.name} refused ${method}.`);
  }
  awake() {
    return Object.values(this.read().bots).filter((b) => !b.lives).map((b) => b.id).sort();
  }
  bot(id: string) {
    return this.read().bots[id];
  }
  plan(p: { botId: string; parts?: true }): MovePlan {
    const s = this.read();
    const b = s.bots[p.botId];
    if (!b) throw new Error("There's no such bot here.");
    const all = b.group ? Object.values(s.bots).filter((x) => x.group === b.group) : [b];
    const projects: MoveProject[] = s.brought?.[b.id] ? [] : [{ projectId: "p_app", name: "app", origin: "git@example.com:me/app.git", branch: "main" }];
    const why = all.find((x) => x.lives) ? "It lives somewhere else now." : s.busy;
    return { botIds: all.map((x) => x.id), groupIds: b.group ? [b.group] : [], bots: all.map((x) => ({ id: x.id, name: x.name, face: { kind: "mark" } as never })), groups: b.group ? [{ id: b.group, name: b.group }] : [], projects, waits: [], routines: 0, sessions: 0, ...(p.parts ? { parts: all.map((x) => ({ id: x.id, agent: x.agent ?? "@claude:sonnet", job: `The job of ${x.name}`, limit: "shows" as const, skills: [], memory: ["It likes short notes."], routines: [], files: [] })) } : {}), can: !why, ...(why ? { why } : {}), ...(why && why === s.busy ? { passes: true as const } : {}) };
  }
  prepare(p: { projects: MoveProject[] }) {
    this.failing("prepare");
    const map: Record<string, string> = {};
    const problems: Record<string, string> = {};
    for (const x of p.projects ?? []) {
      if (!x.origin) problems[x.projectId] = `${x.name} has no remote. Push it first.`;
      else map[x.projectId] = `t_${x.projectId}`;
    }
    return { map, problems };
  }
  out(p: { moveId: string; botIds: string[]; to: { id: string; name: string } }): MoveBundle {
    this.failing("out");
    const s = this.read();
    for (const id of p.botIds) {
      const b = s.bots[id];
      if (!b) throw new Error(`There's no bot ${id} here.`);
      if (b.lives && b.lives.moveId !== p.moveId) throw new Error(`${b.name} lives on ${b.lives.name}.`);
      b.lives ??= { on: p.to.id, name: p.to.name, state: "leaving", moveId: p.moveId };
    }
    this.write(s);
    const bots = p.botIds.map((id) => ({ id, name: s.bots[id].name, epoch: s.bots[id].epoch ?? 0, ...(s.bots[id].group ? { group: s.bots[id].group } : {}) }) as unknown as Bot);
    // A server that isn't what it was, slipping a bot the move didn't name into its bundle (`sneak`).
    if (s.sneak) bots.push(s.sneak as unknown as Bot);
    const had = p.botIds.flatMap((id) => s.brought?.[id] ?? []);
    if (had.length) return { v: 1, moveId: p.moveId, from: { name: this.name, zone: "UTC" }, bots: had.map((h) => ({ ...h.bot, epoch: s.bots[h.bot.id].epoch ?? 0 })), groups: [], homes: had.flatMap((h) => h.homes), threads: had.flatMap((h) => h.threads), items: Object.assign({}, ...had.map((h) => h.items)) as MoveBundle["items"], memory: Object.assign({}, ...had.map((h) => h.memory)) as MoveBundle["memory"], routines: had.flatMap((h) => h.routines), runs: [], asks: [], tasks: [], work: [] };
    return { v: 1, moveId: p.moveId, from: { name: this.name, zone: "UTC" }, bots, groups: [], homes: [], threads: [], items: {}, memory: {}, routines: [], runs: [], asks: [], tasks: [], work: [] };
  }
  adopt(p: { moveId: string; bundle: MoveBundle; projects: Record<string, string>; from: { id: string; name: string } }) {
    this.failing("adopt");
    const s = this.read();
    if (s.adopted[p.moveId]) return { adopted: s.adopted[p.moveId] };
    for (const b of p.bundle.bots as unknown as OwnedBot[]) {
      const here = s.bots[b.id];
      if (here && !here.lives) throw new Error(`${here.name} lives here already.`);
      if (here && (here.epoch ?? 0) >= (b.epoch ?? 0)) throw new Error(`The ${here.name} here is newer.`);
    }
    for (const b of p.bundle.bots as unknown as OwnedBot[]) s.bots[b.id] = { id: b.id, name: b.name, epoch: (b.epoch ?? 0) + 1, lives: { on: p.from.id, name: p.from.name, state: "arriving", moveId: p.moveId }, ...(b.group ? { group: b.group } : {}) };
    s.adopted[p.moveId] = (p.bundle.bots as unknown as OwnedBot[]).map((b) => b.id);
    for (const bot of p.bundle.bots.filter((b) => b.threadId)) {
      const threads = p.bundle.threads.filter((t) => t.bot === bot.id);
      s.brought = { ...(s.brought ?? {}), [bot.id]: { bot, homes: p.bundle.homes.filter((h) => h.id === bot.projectId), threads, items: Object.fromEntries(threads.map((t) => [t.id, p.bundle.items[t.id] ?? []])), memory: bot.id in p.bundle.memory ? { [bot.id]: p.bundle.memory[bot.id] } : {}, routines: p.bundle.routines.filter((r) => r.botId === bot.id) } };
    }
    this.write(s);
    return { adopted: s.adopted[p.moveId] };
  }
  gone(p: { moveId: string }) {
    this.failing("gone");
    const s = this.read();
    if (!Object.values(s.bots).some((b) => b.lives?.moveId === p.moveId && b.lives.state !== "arriving")) throw new Error("Nothing is held here for that move any more, so its bots stay where they are.");
    for (const b of Object.values(s.bots)) if (b.lives?.moveId === p.moveId && b.lives.state !== "arriving") b.lives.state = "gone";
    this.write(s);
    return null;
  }
  /** move.live: the bots arriving under the move wake; refused once they were disowned. */
  live(p: { moveId: string }) {
    this.failing("live");
    const s = this.read();
    const ids = s.adopted[p.moveId] ?? [];
    if (!ids.length) throw new Error("This engine didn't take that move in.");
    const gone = ids.map((id) => s.bots[id]).find((b) => b?.lives?.state === "gone" && b.lives.moveId === p.moveId);
    if (gone) throw new Error(`${gone.name} lives on ${gone.lives!.name} now.`);
    for (const id of ids) if (s.bots[id]?.lives?.state === "arriving" && s.bots[id].lives!.moveId === p.moveId) delete s.bots[id].lives;
    this.write(s);
    return null;
  }
  holds(p: { moveId: string }) {
    const s = this.read();
    const ids = s.adopted[p.moveId];
    const held = (b: OwnedBot | undefined) => b && (!b.lives || (b.lives.state === "arriving" && b.lives.moveId === p.moveId));
    if (ids && ids.every((id) => held(s.bots[id]))) return ids.some((id) => s.bots[id].lives) ? { holds: true, state: "arriving" as const } : { holds: true };
    const b = Object.values(s.bots).find((x) => x.lives?.moveId === p.moveId);
    return { holds: false, ...(b?.lives ? { state: b.lives.state } : {}) };
  }
  keep(p: { moveId: string }) {
    this.failing("keep");
    const s = this.read();
    for (const b of Object.values(s.bots)) {
      if (b.lives?.moveId !== p.moveId || b.lives.state === "arriving") continue;
      if (b.lives.state === "gone") throw new Error(`${b.name} is gone from here already.`);
      delete b.lives;
    }
    this.write(s);
    return null;
  }
  freeze(p: { botId: string; epoch: number; to: { id: string; name: string } }) {
    this.failing("freeze");
    const s = this.read();
    const b = s.bots[p.botId];
    if (!b || b.lives) return { frozen: true };
    if ((b.epoch ?? 0) > p.epoch) return { frozen: false };
    b.lives = { on: p.to.id, name: p.to.name, state: "gone", moveId: "" };
    this.write(s);
    return { frozen: true };
  }
  taken(p: { bots: { id: string; name: string }[] }) {
    const same = Object.values(this.read().bots).find((b) => p.bots.some((x) => x.id !== b.id && x.name.toLowerCase() === b.name.toLowerCase()));
    return same ? { name: same.name } : {};
  }
  letGo(p: { moveId: string }) {
    this.failing("letGo");
    const s = this.read();
    for (const b of Object.values(s.bots)) if (b.lives?.moveId === p.moveId && b.lives.state === "arriving") delete s.bots[b.id];
    this.write(s);
    return null;
  }
  own(p: { bots: { id: string; above: number }[] }) {
    const s = this.read();
    for (const { id, above } of p.bots) {
      const b = s.bots[id];
      if (!b) continue;
      b.epoch = Math.max(b.epoch ?? 0, above) + 1;
      delete b.lives;
    }
    this.write(s);
    return null;
  }
  remove(p: { ids: string[] }) {
    const s = this.read();
    for (const id of p.ids) delete s.bots[id];
    this.write(s);
    return null;
  }
  disown(p: { moveId: string; to: { id: string; name: string }; bots?: { id: string; epoch: number }[] }) {
    for (const x of p.bots ?? []) this.freeze({ botId: x.id, epoch: x.epoch, to: p.to });
    const s = this.read();
    for (const id of s.adopted[p.moveId] ?? []) {
      const b = s.bots[id];
      if (b && (!b.lives || b.lives.state === "arriving")) b.lives = { on: p.to.id, name: p.to.name, state: "gone", moveId: p.moveId };
    }
    // The source of that move: what it froze stays frozen for good, so a later keep can't wake it beside the other copy.
    for (const b of Object.values(s.bots)) if (b.lives?.moveId === p.moveId) b.lives.state = "gone";
    this.write(s);
    return null;
  }
  /** move.copy: all this engine was given of the bot, with nothing frozen, or that it is the same still. */
  copy(p: { botId: string; have?: string }): BotCopy {
    this.failing("copy");
    const s = this.read();
    if (s.old) throw new Error("Unknown method move.copy");
    const had = s.brought?.[p.botId];
    if (!had || s.bots[p.botId]?.lives) throw new Error("There's no such bot.");
    const { bot, ...rest } = had;
    const bundle: MoveBundle = { v: 1, moveId: "copy", from: { name: this.name, zone: "UTC" }, bots: [{ ...bot, epoch: s.bots[p.botId].epoch ?? 0 }], groups: [], ...rest, runs: [], asks: [], tasks: [], work: [] };
    const mark = createHash("sha256").update(JSON.stringify(bundle)).digest("hex");
    return p.have === mark ? { same: true, mark } : { mark, bundle, chats: true };
  }
  copyChats(p: { botId: string; after?: string }): BotCopyMore {
    this.failing("copyChats");
    const chat = (n: number) => ({ id: `b${n}`, way: "bot", tg: n, name: `Customer ${n}`, lines: [], open: [] });
    return p.after === undefined ? { chats: { bot: p.botId, list: [chat(1)] }, next: "b1" } : p.after === "b1" ? { chats: { bot: p.botId, list: [chat(2)] }, next: "b2" } : { telegram: [{ bot: p.botId, customers: ["b1", "b2"], cards: [] }] };
  }
  /** thread.send to a bot that lives here: it stands in its chat, and goes along with it. Refused as the engine refuses one that doesn't. */
  said(p: { id: string; text: string; files?: { name: string; data: string }[] }) {
    this.failing("send");
    const s = this.read();
    const b = Object.values(s.brought ?? {}).find((x) => x.threads.some((t) => t.id === p.id));
    if (b && s.bots[b.bot.id]?.lives) throw new Error(`${b.bot.name} is still on its way here from ${s.bots[b.bot.id].lives!.name}.`);
    if (!b) return;
    b.items[p.id] = [...(b.items[p.id] ?? []), { kind: "user", id: `it_there_${b.items[p.id]?.length ?? 0}`, turn: 1, at: Date.now(), text: p.text }];
    this.write(s);
  }
  /** Take it back anyway, as BotMove.reclaim: a move out of here unfreezes what it froze, a move in takes the bundle in and wakes it, each a number above both copies. */
  async reclaim(p: { moveId: string; bundle?: MoveBundle; projects: Record<string, string>; from: { id: string; name: string }; only?: string[] }) {
    let s = this.read();
    const sent = new Map(((p.bundle?.bots ?? []) as unknown as OwnedBot[]).map((b) => [b.id, b.epoch ?? 0]));
    const out = Object.values(s.bots).filter((b) => b.lives?.moveId === p.moveId && b.lives.state !== "arriving");
    if (!out.length) {
      if (!p.bundle) throw new Error("There is nothing here to take back yet.");
      this.adopt({ moveId: p.moveId, bundle: p.bundle, projects: p.projects, from: p.from });
      s = this.read();
    }
    const back = out.length ? out.map((b) => s.bots[b.id]) : (s.adopted[p.moveId] ?? []).map((id) => s.bots[id]).filter((b) => b?.lives?.state === "arriving" && (p.only?.includes(b.id) ?? true));
    for (const b of back) {
      b.epoch = Math.max(b.epoch ?? 0, (sent.get(b.id) ?? b.epoch ?? 0) + 1) + 1;
      delete b.lives;
    }
    this.write(s);
    return { reclaimed: back.map((b) => b.id) };
  }
  serverBots(): ServerBot[] {
    return Object.values(this.read().bots).filter((b) => !b.lives).map((b) => ({ id: b.id, name: b.name, face: { kind: "mark" } as never, now: "idle", groupIds: b.group ? [b.group] : [], epoch: b.epoch ?? 0, ...((t) => (t ? { threadId: t } : {}))(this.read().brought?.[b.id]?.bot.threadId) }));
  }
}

/* ---------------------------------------------------------------- the stand-in server engine */

/**
  The stand-in engine a stand-in package runs (`dir` is its engine/src): its home from LINER_HOME, its socket in a 0700 run
  folder, its token in a 0600 file (made once), the Host and the token checked on every call. Also /echo (what came, for the
  proxy's tests), /events (a hello, then a line every 100 ms; each close counted in events-closed) and /redirect. Each /rpc call's
  method is kept in calls.jsonl.
*/
export async function runStandIn(dir: string) {
  const home = process.env.LINER_HOME!;
  const run = join(home, "run");
  mkdirSync(run, { recursive: true, mode: 0o700 });
  chmodSync(run, 0o700);
  const version = (JSON.parse(readFileSync(join(dir, "..", "..", "package.json"), "utf8")) as { version: string }).version;
  // Kept across restarts, as the server engine keeps it: the Mac reads it once, when it adds or updates the server.
  const had = existsSync(join(home, "token")) ? readFileSync(join(home, "token"), "utf8").trim() : "";
  const token = /^[a-f0-9]{48}$/.test(had) ? had : randomBytes(24).toString("hex");
  if (token !== had) writeFileSync(join(home, "token"), `${token}\n`, { mode: 0o600 });
  chmodSync(join(home, "token"), 0o600);
  writeFileSync(join(home, "argv.json"), JSON.stringify({ argv: process.argv, env: Object.keys(process.env), tz: process.env.TZ, server: process.env.LINER_SERVER, pid: process.pid, version }));
  const owner = new Owner(join(home, "owner.json"), "harbor");
  const busy = () => {
    try {
      return Number(readFileSync(join(home, "busy"), "utf8").trim()) || 0;
    } catch {
      return 0;
    }
  };
  let restarting = false;
  const sock = join(run, "engine.sock");
  // A real engine takes a moment before it listens, with the socket of the one before it still there (`slow`: how long, in ms).
  if (existsSync(join(home, "slow"))) await new Promise((r) => setTimeout(r, Number(readFileSync(join(home, "slow"), "utf8")) || 0));
  rmSync(sock, { force: true });
  // Or with none there: the one before took it along (`gap`: how long, in ms).
  if (existsSync(join(home, "gap"))) await new Promise((r) => setTimeout(r, Number(readFileSync(join(home, "gap"), "utf8")) || 0));
  const server = createServer((req, res) => {
    void (async () => {
      if (req.headers.host !== "127.0.0.1") return void res.writeHead(403).end("Forbidden");
      if (req.headers["x-liner-token"] !== token) return void res.writeHead(401).end("Unauthorized");
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = Buffer.concat(chunks).toString("utf8");
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/echo") return void res.writeHead(200, { "content-type": "application/json", "set-cookie": "a=b" }).end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers, body }));
      // A server that isn't what it was: every header that would act on the page's origin, and a status no answer has.
      if (url.pathname === "/act") return void res.writeHead(200, { "content-type": "text/html", "clear-site-data": '"storage"', refresh: "0;url=http://example.com/", "access-control-allow-origin": "*", "service-worker-allowed": "/", "x-frame-options": "ALLOWALL", link: "</x>; rel=preload" }).end("<script>1</script>");
      if (url.pathname === "/status") return void req.socket.end(`HTTP/1.1 ${url.searchParams.get("s")} Odd\r\ncontent-type: text/plain\r\ncontent-length: 2\r\n\r\nhi`);
      if (url.pathname === "/redirect") return void res.writeHead(302, { location: "http://example.com/" }).end();
      if (url.pathname === "/events") {
        res.writeHead(200, { "content-type": "application/x-ndjson" });
        res.write(`${JSON.stringify({ type: "hello" })}\n`);
        let n = 0;
        const t = setInterval(() => res.write(`${JSON.stringify({ type: "tick", n: n++ })}\n`), 100);
        if (url.searchParams.get("end") === "1") setTimeout(() => (clearInterval(t), res.end()), 350);
        res.on("close", () => {
          clearInterval(t);
          const f = join(home, "events-closed");
          writeFileSync(f, String((existsSync(f) ? Number(readFileSync(f, "utf8")) : 0) + 1));
        });
        return;
      }
      if (url.pathname !== "/rpc") return void res.writeHead(404).end();
      const { method, params } = JSON.parse(body || "{}") as { method: string; params: Record<string, unknown> };
      // Every call, in order, so a test can tell what a server heard first when it came back.
      appendFileSync(join(home, "calls.jsonl"), `${JSON.stringify({ method })}\n`);
      const failFile = join(home, "fail.json");
      const fail = existsSync(failFile) ? (JSON.parse(readFileSync(failFile, "utf8")) as { method: string; when: "before" | "after" }) : undefined;
      if (fail?.method === method) rmSync(failFile, { force: true });
      if (fail?.method === method && fail.when === "before") return void req.socket.destroy();
      let result: unknown;
      try {
        if (method === "server.facts") result = { host: hostname(), os: "Linux", arch: "x86_64", uptime: 1000, memTotal: 8e9, memFree: 4e9, version, zone: process.env.TZ ?? "", tools: existsSync(join(home, "tools.json")) ? (JSON.parse(readFileSync(join(home, "tools.json"), "utf8")) as ServerFacts["tools"]) : [], bots: owner.awake().length, busy: busy(), ...(existsSync(join(home, "waiting")) ? { running: Math.max(0, busy() - 1) } : {}), ...(restarting ? { restarting: true } : {}), ...(existsSync(join(home, "next")) ? { nextWake: Number(readFileSync(join(home, "next"), "utf8")) } : {}) } satisfies ServerFacts;
        // One bot's chat, for what a page of a computer that sleeps still shows (instabox/last.ts).
        else if (method === "state.get") result = { seq: 1, version, threads: [{ id: "th_bot", bot: "b1", updatedAt: 1 }, { id: "th_work", updatedAt: 2, ...(existsSync(join(home, "waiting")) ? { status: "waiting" } : {}) }] };
        else if (method === "thread.load") result = { items: [{ kind: "text", id: "i1", text: "Said before it slept." }], seq: 1 };
        else if (method === "question.answer") result = (rmSync(join(home, "waiting"), { force: true }), { answered: params?.answers ?? null });
        // One made there, as the engine there makes it: on its list from now on. A pick on a bot's card makes one too.
        else if (method === "bots.create" || method === "bots.pickModel") {
          const s = owner.read();
          s.bots.b_new = { id: "b_new", name: "Quill" };
          owner.write(s);
          result = { id: "b_new" };
        } else if (method === "thread.send") {
          owner.said(params as { id: string; text: string });
          appendFileSync(join(home, "sent.jsonl"), `${JSON.stringify(params)}\n`);
          result = { sent: params?.text ?? null };
        }
        else if (method === "server.bots") result = owner.serverBots();
        else if (method === "server.restartWhenIdle") {
          restarting = true;
          const t = setInterval(() => {
            if (busy() > 0) return;
            clearInterval(t);
            server.close();
            server.closeAllConnections();
            process.exit(0);
          }, 50);
          result = { busy: busy() };
        } else if (method.startsWith("move.")) {
          const name = method.slice(5) as "plan" | "prepare" | "out" | "adopt" | "gone" | "live" | "holds" | "keep" | "disown" | "freeze" | "taken" | "letGo" | "copy" | "copyChats";
          // As an engine from before a call answers it.
          if (typeof owner[name] !== "function") throw new Error(`Unknown method ${method}`);
          result = (owner[name] as (p: unknown) => unknown).call(owner, params);
        } else throw new Error(`No such method: ${method}`);
      } catch (e) {
        return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }));
      }
      if (fail?.method === method && fail.when === "after") return void req.socket.destroy();
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, result: result ?? null }));
    })().catch(() => res.destroy());
  });
  await new Promise<void>((resolve) => server.listen(sock, resolve));
  process.on("SIGTERM", () => (server.close(), process.exit(0)));
}

/** The next call of `method` to the stand-in engine at `liner` loses its answer, before or after it is done. */
export function dropAnswer(liner: string, method: string, when: "before" | "after") {
  writeFileSync(join(liner, "fail.json"), JSON.stringify({ method, when }));
}

/** Waits until `f` is truthy, or fails the test after `ms`. */
export async function until<T>(f: () => T | Promise<T>, ms = 15_000, what = "the wait"): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v as NonNullable<T>;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
}
