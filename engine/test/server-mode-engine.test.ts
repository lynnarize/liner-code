/*
  The engine as a server's (LINER_SERVER=1, server-mode.ts, step 5): started as its service starts it, it keeps its token in a
  0600 file, answers on its socket, says what it is, outlives its stdin, and goes down on SIGTERM only once the turns going have
  ended. The first test starts a real engine process; the others run a server mode in this one, with Claude Code faked.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer, request } from "node:http";
import { mkdtempSync, readFileSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ServerBot, ServerFacts, Snapshot } from "../../contracts/src/index.ts";
import { AgentTools } from "../src/agent-tools.ts";
import { DRAINING, NO_BROWSER, ServerMode } from "../src/server-mode.ts";
import { Store } from "../src/store.ts";
import { VERSION } from "../src/version.ts";
import { boot, fake, Gates, makeBot, tick, until } from "./bots-stand-in.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function rpc(socket: string, token: string | undefined, method: string, params: unknown = {}) {
  return new Promise<{ status: number; json?: { ok: boolean; result?: unknown; error?: string } }>((done, fail) => {
    const req = request({ socketPath: socket, path: "/rpc", method: "POST", headers: { host: "127.0.0.1", "content-type": "application/json", ...(token ? { "x-liner-token": token } : {}) } }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => done({ status: res.statusCode ?? 0, json: res.statusCode === 200 ? JSON.parse(body) : undefined }));
    });
    req.on("error", fail);
    req.end(JSON.stringify({ method, params }));
  });
}

test("A server's engine keeps its token in a 0600 file, answers on its socket, outlives its stdin and quits on SIGTERM when nothing runs", { timeout: 90_000 }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-srv-")));
  const child = spawn(process.execPath, [join(root, "engine/src/main.ts")], { cwd: root, env: { PATH: "/usr/bin:/bin", HOME: home, LINER_SERVER: "1", TZ: "Asia/Jakarta", LINER_TOKEN: "not-this-one" }, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  let err = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (err += c));
  const exited = new Promise<number | null>((done) => child.once("exit", (code) => done(code)));
  try {
    await until(() => out.includes("LINER_READY") || child.exitCode !== null, `the engine said it is ready (stderr: ${err.slice(-400)})`, 3000);
    const ready = JSON.parse(/LINER_READY (.+)/.exec(out)![1]) as { port: number; home: string };
    const lhome = join(home, ".liner-server");
    assert.equal(ready.home, lhome, "its home is ~/.liner-server");
    const tokenFile = join(lhome, "token");
    assert.equal(statSync(tokenFile).mode & 0o777, 0o600);
    const token = readFileSync(tokenFile, "utf8").trim();
    assert.ok(token.length >= 32 && token !== "not-this-one", "its own token, never one from the environment");
    const socket = join(lhome, "run", "engine.sock");
    assert.equal(statSync(join(lhome, "run")).mode & 0o777, 0o700);
    assert.equal(statSync(socket).mode & 0o777, 0o600);
    assert.equal((await rpc(socket, undefined, "server.facts")).status, 401);
    assert.equal((await rpc(socket, "not-this-one", "server.facts")).status, 401);
    const facts = (await rpc(socket, token, "server.facts")).json!;
    assert.ok(facts.ok, facts.error);
    const f = facts.result as ServerFacts;
    assert.equal(f.zone, "Asia/Jakarta", "its zone is its TZ, the Mac's when installed");
    assert.equal(f.version, VERSION);
    assert.equal(f.bots, 0);
    assert.deepEqual(f.tools.map((x) => x.id), ["claude", "codex"]);
    const snap = (await rpc(socket, token, "state.get")).json!.result as Snapshot;
    assert.equal(snap.server?.zone, "Asia/Jakarta");
    assert.equal(snap.server?.name, f.host);
    assert.deepEqual((await rpc(socket, token, "server.bots")).json!.result as ServerBot[], []);
    assert.match((await rpc(socket, token, "servers.list")).json!.error!, /Servers aren't available here/);
    // The service gives it no stdin to hold: closing it changes nothing.
    child.stdin.end();
    await tick(800);
    assert.equal(child.exitCode, null, "still running after its stdin closed");
    assert.equal((await rpc(socket, token, "server.facts")).status, 200);
    child.kill("SIGTERM");
    assert.equal(await Promise.race([exited, new Promise((r) => setTimeout(() => r("still running"), 15_000))]), 0, "it quits on SIGTERM with nothing running");
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
  }
});

test("Going down, a server's engine starts no new turn or wake, waits for a bot's turn going, then quits", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => {
    await gates.wait(signal);
    sink.text("OK.");
  });
  try {
    const e = boot();
    const pilot = await makeBot(e, { name: "Pilot" });
    const keel = await makeBot(e, { name: "Keel" });
    let quit = 0;
    const s = new ServerMode({ store: e.store, runtime: e.runtime, bots: e.bots, env: e.env, version: "1.0.0", quit: () => quit++ });
    await e.call("thread.send", { id: pilot.threadId, text: "Hello" });
    await until(() => e.runtime.isRunning(pilot.threadId), "Pilot's turn runs");
    assert.equal(s.facts().busy, 1);
    assert.deepEqual(s.botsNow().map((b) => [b.name, b.now]), [["Pilot", "working"], ["Keel", "idle"]]);
    const down = s.drain();
    assert.equal(s.facts().restarting, true);
    await tick(1200);
    assert.equal(quit, 0, "it waits while Pilot's turn runs");
    await assert.rejects(e.call("thread.send", { id: keel.threadId, text: "Hi" }), new RegExp(DRAINING.replace(/\./g, "\\.")));
    assert.equal(e.bots.deliver(keel.id, true), false, "no bot is given a turn meanwhile");
    gates.open();
    await down;
    assert.equal(quit, 1, "it quits once the turn has ended");
    assert.equal(s.drain(), down, "asked again, it waits once");
  } finally {
    f.restore();
  }
});

test("Going down gives up waiting after its longest wait, and restart when idle answers how many bots are working", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => {
    await gates.wait(signal);
    sink.text("OK.");
  });
  try {
    const e = boot();
    const pilot = await makeBot(e, { name: "Pilot" });
    let quit = 0;
    const s = new ServerMode({ store: e.store, runtime: e.runtime, bots: e.bots, env: e.env, version: "1.0.0", quit: () => quit++ });
    s.drainMs = 300;
    await e.call("thread.send", { id: pilot.threadId, text: "Hello" });
    await until(() => e.runtime.isRunning(pilot.threadId), "Pilot's turn runs");
    assert.deepEqual(s.restartWhenIdle(), { busy: 1 });
    await until(() => quit === 1, "it quit after its longest wait");
    gates.open();
  } finally {
    f.restore();
  }
});

test("An agent on a server that asks for the Browser hears at once that there is none, no window is asked, and its page is read as text", async () => {
  const web = createServer((_q, r) => r.setHeader("content-type", "text/html").end("<title>Shop</title><h1>Open today</h1>"));
  await new Promise<void>((r) => web.listen(0, "localhost", r));
  try {
    const store = new Store(realpathSync(mkdtempSync(join(tmpdir(), "lc-nobrowser-"))));
    const asked: string[] = [];
    store.on((e) => void (e.type === "agent.browser" && asked.push(e.op)));
    const tools = new AgentTools(store, {});
    tools.noBrowser = NO_BROWSER;
    const say = async (tool: string, args: Record<string, unknown>) => (await tools.call("th_1", tool, args)).content.map((c) => ("text" in c ? c.text : "")).join("");
    const port = (web.address() as { port: number }).port;
    assert.match(await say("browser_open", { url: `localhost:${port}` }), /Open today/);
    assert.match(await say("browser_read", {}), /pages on this server can't be shown there yet\. Go on without it/);
    assert.deepEqual(asked, [], "nothing is asked of the person's window");
  } finally {
    web.close();
  }
  assert.match(readFileSync(join(root, "engine/src/main.ts"), "utf8"), /if \(serverMode\) \{\n[^\n]*\n  tools\.noBrowser = NO_BROWSER;/);
});
