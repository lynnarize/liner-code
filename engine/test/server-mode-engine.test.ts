/*
  The engine as a server's (LINER_SERVER=1, server-mode.ts, step 5): started as its service starts it, it keeps its token in a
  0600 file, answers on its socket, says what it is, outlives its stdin, and goes down on SIGTERM only once the turns going have
  ended. The first test starts a real engine process; the others run a server mode in this one, with Claude Code faked.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer, request } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { shortTmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ServerBot, ServerFacts, Snapshot } from "../../contracts/src/index.ts";
import { AgentTools } from "../src/agent-tools.ts";
import { DRAINING, NO_BROWSER, ServerMode } from "../src/server-mode.ts";
import { Runtime } from "../src/runtime.ts";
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
  const home = realpathSync(mkdtempSync(join(shortTmpdir(), "lc-srv-")));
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

test("A tool installed or signed in on a server after its engine started is found as the server is next asked how it is, with nothing else pressed", { timeout: 90_000 }, async () => {
  const home = realpathSync(mkdtempSync(join(shortTmpdir(), "lc-late-")));
  const bin = join(home, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(home, ".claude"));
  mkdirSync(join(home, ".codex"));
  const stub = (name: string, lines: string) => writeFileSync(join(bin, name), `#!/bin/sh\ncase "$1" in\n${lines}\n*) exit 1;;\nesac\n`, { mode: 0o755 });
  // Claude Code is there and signed out; Codex isn't there yet.
  stub("claude", `--version) echo "2.9.0 (Claude Code)";;\nauth) if [ -f "$HOME/.claude/.credentials.json" ]; then echo '{"loggedIn":true}'; else echo '{"loggedIn":false}'; fi;;`);
  const child = spawn(process.execPath, [join(root, "engine/src/main.ts")], { cwd: root, env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, LINER_SERVER: "1", TZ: "UTC" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (err += c));
  try {
    await until(() => out.includes("LINER_READY") || child.exitCode !== null, `the engine said it is ready (stderr: ${err.slice(-400)})`, 3000);
    const token = readFileSync(join(home, ".liner-server", "token"), "utf8").trim();
    const ask = async <T>(method: string) => (await rpc(join(home, ".liner-server", "run", "engine.sock"), token, method)).json!.result as T;
    const claude = async () => (await ask<Snapshot>("state.get")).providers.find((p) => p.id === "claude");
    const codex = async () => (await ask<ServerFacts>("server.facts")).tools.find((x) => x.id === "codex");
    // The engine's first look at its tools.
    for (let i = 0; i < 100 && (await claude())?.signedIn !== false; i++) await tick(100);
    assert.equal((await claude())?.signedIn, false);
    assert.equal((await codex())?.installed, false);
    // What Sign in leaves there, and what Install does.
    writeFileSync(join(home, ".claude", ".credentials.json"), "{}");
    await ask("server.facts");
    assert.equal((await claude())?.signedIn, true, "the engine itself knows it is signed in, so its bots wake");
    stub("codex", `--version) echo "codex-cli 0.150.0";;\nlogin) echo "Logged in using ChatGPT";;`);
    writeFileSync(join(home, ".codex", "auth.json"), "{}");
    let found = await codex();
    for (let i = 0; i < 20 && !found?.installed; i++) (await tick(500), (found = await codex()));
    assert.equal(found?.installed, true, "its card says it is installed");
  } finally {
    child.kill("SIGKILL");
  }
});

test("A sign-in on a server that ends while its engine is looking at the tools is found all the same", { timeout: 90_000 }, async () => {
  const home = realpathSync(mkdtempSync(join(shortTmpdir(), "lc-look-")));
  const bin = join(home, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(home, ".claude"));
  // It reads its sign-in at once and takes a while to say it, as on a small server; `looks` counts how often it was asked.
  const stub = (v: number) => writeFileSync(join(bin, "claude"), `#!/bin/sh\ncase "$1" in\n--version) echo "2.9.${v} (Claude Code)";;\nauth) if [ -f "$HOME/.claude/.credentials.json" ]; then s=true; else s=false; fi; echo x >> "$HOME/looks"; sleep 3; echo "{\\"loggedIn\\":$s}";;\n*) exit 1;;\nesac\n`, { mode: 0o755 });
  stub(0);
  const looks = () => (existsSync(join(home, "looks")) ? readFileSync(join(home, "looks"), "utf8").length : 0);
  const child = spawn(process.execPath, [join(root, "engine/src/main.ts")], { cwd: root, env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, LINER_SERVER: "1", TZ: "UTC" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", () => {});
  try {
    await until(() => out.includes("LINER_READY") || child.exitCode !== null, "the engine said it is ready", 3000);
    const token = readFileSync(join(home, ".liner-server", "token"), "utf8").trim();
    const ask = async <T>(method: string) => (await rpc(join(home, ".liner-server", "run", "engine.sock"), token, method)).json!.result as T;
    const signedIn = async () => (await ask<Snapshot>("state.get")).providers.find((p) => p.id === "claude")?.signedIn;
    for (let i = 0; i < 200 && (await signedIn()) !== false; i++) await tick(100);
    assert.equal(await signedIn(), false);
    // Its program was updated, so the card's next question starts a look; the person's sign-in ends in the middle of that one.
    const before = looks();
    stub(1);
    const asked = ask("server.facts");
    await until(() => looks() > before, "the look under way");
    writeFileSync(join(home, ".claude", ".credentials.json"), "{}");
    await ask("server.facts");
    await asked;
    for (let i = 0; i < 20 && !(await signedIn()); i++) (await tick(500), await ask("server.facts"));
    assert.equal(await signedIn(), true, "the engine knows it is signed in, so its bots wake");
  } finally {
    child.kill("SIGKILL");
  }
});

test("A server looks at its tools again only when a program or a sign-in there changed", () => {
  const f = fake();
  try {
    const e = boot();
    const home = realpathSync(mkdtempSync(join(shortTmpdir(), "lc-stands-")));
    const bin = join(home, "bin");
    mkdirSync(bin);
    mkdirSync(join(home, ".claude"));
    const s = new ServerMode({ store: e.store, runtime: e.runtime, bots: e.bots, env: { PATH: bin, HOME: home }, version: "1.0.0", quit: () => {} });
    const once = (what: string) => (assert.equal(s.changed(), true, what), assert.equal(s.changed(), false, `${what}, told once`));
    assert.equal(s.changed(), false, "nothing changed since it started");
    writeFileSync(join(bin, "claude"), "#!/bin/sh\n", { mode: 0o755 });
    once("a tool was installed");
    const signIn = join(home, ".claude", ".credentials.json");
    writeFileSync(signIn, "{}");
    once("it was signed in");
    utimesSync(signIn, new Date(), new Date(Date.now() + 5000));
    once("it was signed in again");
    utimesSync(join(bin, "claude"), new Date(), new Date(Date.now() + 5000));
    once("its install went on after its program was there");
  } finally {
    f.restore();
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

test("A message queued behind a bot's turn is still there after the server restarts, and the next engine sends it by itself", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => {
    await gates.wait(signal);
    sink.text("OK.");
  });
  let next: Runtime | undefined;
  try {
    const e = boot();
    const pilot = await makeBot(e, { name: "Pilot" });
    let quit = 0;
    const s = new ServerMode({ store: e.store, runtime: e.runtime, bots: e.bots, env: e.env, version: "1.0.0", quit: () => quit++ });
    await e.call("thread.send", { id: pilot.threadId, text: "Hello" });
    await until(() => e.runtime.isRunning(pilot.threadId), "Pilot's turn runs");
    await e.call("thread.send", { id: pilot.threadId, text: "And send the invoice too" });
    await until(() => e.store.thread(pilot.threadId).queue?.length === 1, "the second message waits in the queue");
    s.restartWhenIdle();
    gates.open();
    await until(() => quit === 1, "it quit once the turn had ended");
    e.store.flush();
    const store = new Store(e.home);
    assert.deepEqual(store.thread(pilot.threadId).queue?.map((q) => q.text), ["And send the invoice too"], "nothing of the queue was lost");
    assert.equal(f.texts.length, 1, "and nothing new started on the way down");
    // The engine the update started, told there is a line as main.ts tells a server's.
    next = new Runtime(store, e.env);
    next.providerInfo = e.runtime.providerInfo;
    next.net.tell(true);
    gates.open();
    await until(() => f.texts.length === 2, "the next engine sends it");
    assert.match(f.texts[1].text, /And send the invoice too/);
    await until(() => !store.thread(pilot.threadId).queue?.length, "the queue is empty again");
  } finally {
    await next?.shutdown().catch(() => {});
    f.restore();
  }
  assert.match(readFileSync(join(root, "engine/src/main.ts"), "utf8"), /bots\.start\(\);\n(?:  \/\/[^\n]*\n)+  if \(serving\) runtime\.net\.tell\(true\);/);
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
    const store = new Store(realpathSync(mkdtempSync(join(shortTmpdir(), "lc-nobrowser-"))));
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
