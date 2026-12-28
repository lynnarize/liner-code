/*
  The real engine in server mode (LINER_SERVER=1), installed and started by the six steps through the stand-in ssh
  (servers-fake.ts) from the package packed on the fly from this repo, reached through the tunnel, and a bot moved to it and
  back with both engines' own move halves (bot-move.ts), the Mac's through its api as the app calls it. Then a session that goes on
  there while the Mac's engine, a process of its own too, is stopped as a sleeping Mac stops it (trips.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { shortTmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, EngineEvent, Item, MoveBundle, MovePlan, MoveProject, MoveState, ServerFacts, ServerRun, Snapshot, Thread } from "../../contracts/src/index.ts";
import { fileSha256, Servers, stageServer, tarFolder, type MoveSide } from "../src/servers.ts";
import { VERSION } from "../src/version.ts";
import { boot, fake, face, git, repo } from "./bots-stand-in.ts";
import { fakeServerSsh, until } from "./servers-fake.ts";

/** The Mac engine's own half of moves, through its api as the app's calls go. */
const macSide = (call: <T>(method: string, params: unknown) => Promise<T>): MoveSide => ({
  plan: (p) => call<MovePlan>("move.plan", p),
  prepare: (p: { projects: MoveProject[] }) => call("move.prepare", p),
  out: (p) => call<MoveBundle>("move.out", p),
  adopt: (p) => call<{ adopted: string[] }>("move.adopt", p),
  gone: (p) => call("move.gone", p),
  live: (p) => call("move.live", p),
  holds: (p) => call("move.holds", p),
  keep: (p) => call("move.keep", p),
  disown: (p) => call("move.disown", p),
  letGo: (p) => call("move.letGo", p),
});

/** The package packed now from this repo, never one an earlier release left in dist (servers.ts serverPackage would take that first). */
async function packed() {
  const tmp = realpathSync(mkdtempSync(join(shortTmpdir(), "lc-srv-pack-")));
  const file = join(tmp, "server.tgz");
  await tarFolder(stageServer(join(tmp, "server")), file);
  return { file, version: VERSION, sha256: fileSha256(file) };
}

test("The real engine in server mode is installed, started and reached through the tunnel, its events stream through the proxy, and a bot moves there and back", { timeout: 240_000 }, async (t) => {
  const f = fakeServerSsh();
  // Claude Code faked on this Mac only: the bot is made here; the server's engine finds its own tools, as a real one does.
  const fk = fake();
  t.after(() => fk.restore());
  const e = boot(realpathSync(mkdtempSync(join(shortTmpdir(), "lc-srv-mac-"))));
  const events: EngineEvent[] = [];
  const s = new Servers({ home: e.home, env: f.env, move: { ...macSide(e.call), reclaim: (p) => e.bots.move.reclaim(p), freeze: (p) => e.bots.move.freeze(p), own: (p) => e.bots.move.own(p), remove: (p) => e.bots.move.remove(p) }, emit: (x) => events.push(x), zone: "UTC", package: packed, retryMs: { first: 200, max: 1000 }, waits: { upMs: 60_000, pollMs: 500 } });
  t.after(() => (s.stop(), f.cleanup()));
  // Installed with the repo's node_modules linked in.
  const { runId } = s.add({ target: "harbor" });
  const run = await until(() => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(s.run({ runId })), 180_000, "the run");
  assert.ok(run.serverId, run.problem?.message);
  const id = run.serverId;
  const facts = await s.facts({ id });
  assert.equal(facts.stale, false);
  assert.equal(facts.facts?.zone, "UTC");
  // No TCP listener of the server's own is reached: only the socket, through the tunnel.
  assert.ok(readFileSync(join(f.liner, "token"), "utf8").trim().length >= 32);

  // Its events through the proxy, as the window reads them.
  const { createServer } = await import("node:http");
  const door = createServer((req, res) => {
    const m = /^\/remote\/([^/]+)\/([^?]*)/.exec(req.url ?? "");
    if (m) s.proxy(req, res, m[1], m[2]);
    else res.writeHead(404).end();
  });
  await new Promise<void>((r) => door.listen(0, "127.0.0.1", r));
  t.after(() => door.close());
  const port = (door.address() as { port: number }).port;
  const hello = await new Promise<string>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path: `/remote/${id}/events` }, (res) => {
      res.once("data", (c: Buffer) => (resolve(c.toString("utf8").split("\n")[0]), req.destroy()));
    });
    req.on("error", reject);
    req.end();
  });
  assert.equal((JSON.parse(hello) as { type: string }).type, "hello");

  // A bot with a project whose origin the server can clone (a bare repository on this computer).
  const dir = await repo();
  const bare = join(realpathSync(mkdtempSync(join(shortTmpdir(), "lc-srv-origin-"))), "app.git");
  execFileSync("git", ["clone", "-q", "--bare", dir, bare]);
  await git(dir, "remote", "add", "origin", bare);
  await e.call("project.add", { path: dir });
  const bot = await e.call<Bot>("bots.create", { name: "Keel", face, agent: "@claude:claude-opus-5-5", job: "Look after the tests." });
  // A new server has no Claude Code, so the bot stays; installed and signed in there (a stand-in), it can go at once, with nothing else pressed.
  assert.equal((await s.planMove({ botId: bot.id, serverId: id, dir: "to" })).why, "Claude Code isn't on harbor yet. Install it in Where bots live first, then move Keel.");
  mkdirSync(join(f.remoteHome, ".local", "bin"), { recursive: true });
  mkdirSync(join(f.remoteHome, ".claude"));
  writeFileSync(join(f.remoteHome, ".claude", ".credentials.json"), "{}");
  writeFileSync(join(f.remoteHome, ".local", "bin", "claude"), '#!/bin/sh\ncase "$1" in\n--version) echo "2.9.0 (Claude Code)";;\nauth) echo \'{"loggedIn":true}\';;\n*) exit 1;;\nesac\n', { mode: 0o755 });
  const plan = await s.planMove({ botId: bot.id, serverId: id, dir: "to" });
  assert.ok(plan.can, plan.why);
  assert.equal(plan.signIn, undefined);
  const m = await s.move({ botId: bot.id, serverId: id, dir: "to" });
  const done = await until(() => s.moves().find((x: MoveState) => x.id === m.id && (x.step === "done" || x.step === "failed" || x.step === "stuck")), 60_000, "the move");
  assert.equal(done.step, "done", done.error);
  assert.ok((await s.bots({ id })).some((b) => b.id === bot.id), "the bot lives on the server");
  assert.equal(e.store.bots.find((b) => b.id === bot.id)?.lives?.state, "gone");
  const back = await s.move({ botId: bot.id, serverId: id, dir: "from" });
  const home = await until(() => s.moves().find((x: MoveState) => x.id === back.id && (x.step === "done" || x.step === "failed" || x.step === "stuck")), 60_000, "the move back");
  assert.equal(home.step, "done", home.error);
  assert.ok(!(await s.bots({ id })).some((b) => b.id === bot.id));
});

/** Codex as a small script speaking its app server, by where it stands: on the Mac its first turn writes a file and then thinks until it is ended; on the server a turn works for a moment and writes another; any later turn on the Mac only says so. */
const codexScript = (side: "mac" | "server", dir: string) => `#!${process.execPath}
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("codex-cli 0.200.0"); process.exit(0); }
if (args[0] === "login") { console.log("Logged in using an API key"); process.exit(0); }
if (args[0] === "debug") { console.log(JSON.stringify({ models: [{ slug: "gpt-test", display_name: "Test", visibility: "list", priority: 1 }] })); process.exit(0); }
if (args[1] === "--help") process.exit(0);
const log = (x) => fs.appendFileSync(${JSON.stringify(join(dir, "codex.jsonl"))}, JSON.stringify({ side: ${JSON.stringify(side)}, at: Date.now(), ...x }) + "\\n");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const id = "th-" + process.pid;
let n = 0, buf = "";
const step = (turn, command, work) => {
  const item = { type: "commandExecution", id: "c" + turn, command, cwd: process.cwd(), status: "inProgress" };
  send({ method: "item/started", params: { threadId: id, turnId: turn, item } });
  work();
  send({ method: "item/completed", params: { threadId: id, turnId: turn, item: { ...item, status: "completed", exitCode: 0, aggregatedOutput: "ok" } } });
};
const say = (turn, text) => send({ method: "item/completed", params: { threadId: id, turnId: turn, item: { type: "agentMessage", id: "m" + turn, text } } });
const over = (turn) => { log({ over: turn }); send({ method: "turn/completed", params: { threadId: id, turn: { id: turn, status: "completed", items: [] } } }); };
process.stdin.on("end", () => process.exit(0));
process.stdin.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\\n")) >= 0; ) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.method === "thread/start" || m.method === "thread/resume") send({ id: m.id, result: { thread: { id } } });
    else if (m.method === "thread/backgroundTerminals/list") send({ id: m.id, result: { data: [] } });
    else if (m.method === "turn/interrupt") { send({ method: "turn/completed", params: { threadId: id, turn: { id: m.params.turnId, status: "interrupted", items: [] } } }); send({ id: m.id, result: {} }); }
    else if (m.method === "turn/start") {
      const turn = "turn-" + process.pid + "-" + ++n, text = m.params.input.map((x) => x.text || "").join("\\n"), cwd = process.cwd();
      log({ began: turn, cwd, text });
      send({ id: m.id, result: { turn: { id: turn } } });
      if (${JSON.stringify(side)} === "server") setTimeout(() => { step(turn, "make there.txt", () => fs.writeFileSync(path.join(cwd, "there.txt"), "made on the server\\n")); say(turn, "Made there.txt."); over(turn); }, 1500);
      else if (!fs.existsSync(path.join(cwd, "here.txt"))) step(turn, "make here.txt", () => fs.writeFileSync(path.join(cwd, "here.txt"), "made on the Mac\\n"));
      else { say(turn, "Back on the Mac."); over(turn); }
    } else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`;

test("Two real engines: a session on this Mac goes on on the server while the Mac's engine is stopped whole, and is back with its work once it wakes", { timeout: 300_000 }, async (t) => {
  const f = fakeServerSsh();
  const pack = await packed();
  const bin = join(f.root, "mac-bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "codex"), codexScript("mac", f.root), { mode: 0o755 });
  mkdirSync(join(f.remoteHome, ".local", "bin"), { recursive: true });
  writeFileSync(join(f.remoteHome, ".local", "bin", "codex"), codexScript("server", f.root), { mode: 0o755 });
  mkdirSync(join(f.remoteHome, ".codex"));
  writeFileSync(join(f.remoteHome, ".codex", "auth.json"), "{}");
  const said = () => (existsSync(join(f.root, "codex.jsonl")) ? readFileSync(join(f.root, "codex.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { side: string; at: number; began?: string; over?: string; cwd: string; text: string }) : []);

  // This Mac's own engine, in a process of its own, with the switch on as LINER_TRIPS turns it on.
  const token = "t".repeat(32);
  const engine = spawn(process.execPath, [join(import.meta.dirname, "..", "src", "main.ts"), "--port", "0"], { env: { ...f.env, PATH: `${bin}:${f.env.PATH}`, LINER_HOME: f.macLiner, LINER_TOKEN: token, LINER_TRIPS: "1", LINER_SERVER_PACK: pack.file, TMPDIR: f.root }, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  let err = "";
  engine.stdout.on("data", (d: Buffer) => void (out += d));
  engine.stderr.on("data", (d: Buffer) => void (err += d));
  t.after(async () => {
    engine.kill("SIGCONT");
    engine.kill("SIGKILL");
    f.cleanup();
  });
  const port = await until(() => /LINER_READY \{"port":(\d+)/.exec(out)?.[1], 60_000, "the engine");
  const call = async <T>(method: string, params: unknown = {}): Promise<T> => {
    const r = await fetch(`http://127.0.0.1:${port}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-liner-token": token }, body: JSON.stringify({ method, params }) });
    const j = (await r.json()) as { ok: boolean; result: T; error?: string };
    if (!j.ok) throw new Error(`${method}: ${j.error}`);
    return j.result;
  };
  // As with the screen locked: no look for updates leaves this test.
  await call("maintenance.power", { locked: true });

  const { runId } = await call<{ runId: string }>("servers.add", { target: "harbor" });
  const added = await until(async () => ((r: ServerRun) => (r.serverId || r.problem ? r : undefined))(await call<ServerRun>("servers.run", { runId })), 180_000, "the server to be added");
  assert.ok(added.serverId, added.problem?.message);
  const serverId = added.serverId;
  // Its engine looks for its tools once it is up, and a session goes on only where its own is: asked for as the window asks, not left to the next minute's look.
  await until(async () => (await call<{ facts?: ServerFacts }>("servers.facts", { id: serverId })).facts?.tools.some((x) => x.id === "codex" && x.installed), 60_000, "the server to find Codex");

  const dir = await repo();
  const bare = join(realpathSync(mkdtempSync(join(shortTmpdir(), "lc-srv-trip-origin-"))), "app.git");
  execFileSync("git", ["clone", "-q", "--bare", dir, bare]);
  await git(dir, "remote", "add", "origin", bare);
  const project = await call<{ id: string }>("project.add", { path: dir });
  await call("trips.answer", { projectId: project.id, serverId, yes: true });
  const th = await call<Thread>("thread.create", { projectId: project.id, agent: "@codex:gpt-test", access: "full" });
  await call("thread.send", { id: th.id, text: "Make both files" });
  const thread = async () => (await call<Snapshot>("state.get")).threads.find((x) => x.id === th.id)!;
  await until(() => existsSync(join(dir, "here.txt")), 60_000, "the work here");

  // Its ready copy is made by itself, once a step has ended.
  await until(() => existsSync(join(f.liner, "trips", th.id, "copy.json")), 90_000, `the ready copy (${err})`);
  await new Promise((r) => setTimeout(r, 300));
  const slept = performance.now();
  const { went } = await call<{ went: number }>("trips.sleep");
  const held = performance.now() - slept;
  assert.equal(went, 1, `it went (${JSON.stringify((await call<Snapshot>("state.get")).trips)} ${err.slice(-2000)})`);
  assert.ok(held < 8000, `the sleep was held ${Math.round(held)} ms`);
  assert.equal((await thread()).lives?.name, "harbor");
  assert.equal(said().filter((x) => x.began && x.side === "mac").length, 1);

  // While it is there the server can't be forgotten, also not anyway, nor its project removed: nothing would know the way back.
  await assert.rejects(call("servers.forget", { id: serverId }), /A session of yours is on harbor/);
  await assert.rejects(call("servers.forget", { id: serverId, anyway: true }), /A session of yours is on harbor/);
  await assert.rejects(call("project.remove", { id: project.id }));

  // The lid is shut: nothing of this Mac's runs, its tunnel neither.
  const { pid } = f.tunnels().at(-1)!;
  engine.kill("SIGSTOP");
  process.kill(pid, "SIGSTOP");
  // The server's own wait of a minute, and then its work.
  await until(() => said().some((x) => x.side === "server" && x.over), 120_000, "the work on the server");
  const there = said().find((x) => x.side === "server" && x.began)!;
  assert.ok(existsSync(join(there.cwd, "there.txt")) && existsSync(join(there.cwd, "here.txt")));
  assert.match(there.text, /as their Mac went to sleep/);
  assert.ok(!existsSync(join(dir, "there.txt")));
  process.kill(pid, "SIGCONT");
  engine.kill("SIGCONT");
  await call("trips.wake");
  await until(async () => !(await thread()).lives, 60_000, "it to be back");
  assert.equal(readFileSync(join(dir, "there.txt"), "utf8"), "made on the server\n");
  assert.equal(readFileSync(join(dir, "here.txt"), "utf8"), "made on the Mac\n");
  const items = await call<Item[]>("thread.items", { id: th.id });
  assert.ok(items.some((x) => x.kind === "text" && x.text === "Made there.txt."));
  assert.deepEqual(items.flatMap((x) => (x.kind === "notice" && x.trip ? [x.trip.what] : [])), ["went", "back"]);
  assert.ok(items.some((x) => x.kind === "notice" && x.trip?.what === "went" && x.trip.asAuto));
  assert.equal((await thread()).status, "done");
  // One turn there, none beside it here.
  assert.equal(said().filter((x) => x.began && x.side === "server").length, 1);
  assert.equal(said().filter((x) => x.began && x.side === "mac").length, 1);
  await until(async () => !(await call<Snapshot>("state.get")).trips?.some((x) => x.owes), 30_000, "the server to be told");
  // And it goes on here as any session.
  await call("thread.send", { id: th.id, text: "Thanks" });
  await until(async () => (await call<Item[]>("thread.items", { id: th.id })).some((x) => x.kind === "text" && x.text === "Back on the Mac."), 60_000, "the next turn");
  assert.match(said().at(-2)!.text, /Made there\.txt\./, "told what was done there");
  console.log(`# the sleep was held ${Math.round(held)} ms`);
});
