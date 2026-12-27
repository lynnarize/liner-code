/*
  The 2026-11-29 pre-release audit, the engine's front door and its home: /rpc takes only a JSON call, so no web page can
  send one blind; a panel check's call or report is read only for a check that is open; one engine at a time holds a home;
  the no-project folder an older copy saved as Scratch is named No project as the store loads; npm run attach runs from a
  folder with a space in its name and says what went wrong. Run with `node --test engine/test/audit-1129-server-desktop.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { request, createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { NO_PROJECT } from "../../contracts/src/index.ts";
import { startServer } from "../src/server.ts";
import { Store, holdHome, holderAlive } from "../src/store.ts";

const temp = (name: string) => mkdtempSync(join(tmpdir(), `lc-1129-${name}-`));

/** A raw request, so any header (Origin, a plain-text type) can be set. */
function hit(port: number, o: { method?: string; path: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, agent: false, method: o.method ?? "POST", path: o.path, headers: { host: `127.0.0.1:${port}`, ...o.headers } }, (res) => {
      let text = "";
      res.on("data", (d) => (text += d));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on("error", reject);
    if (o.body !== undefined) req.write(o.body);
    req.end();
  });
}

test("server: a call to /rpc that a web page could send without asking first is refused, even with the token", async () => {
  const calls: string[] = [];
  const server = await startServer({ store: new Store(temp("home")), api: { call: async (m) => (calls.push(m), "ran"), ready: Promise.resolve() }, snapshot: async () => ({}) as never, token: "t", port: 0 });
  try {
    // What a blind no-cors fetch from another site sends through the dev proxy, which adds the token.
    const blind = await hit(server.port, { path: "/rpc", headers: { "x-liner-token": "t", "content-type": "text/plain;charset=UTF-8", origin: "https://evil.example" }, body: JSON.stringify({ method: "acp.add", params: {} }) });
    assert.equal(blind.status, 415);
    const none = await hit(server.port, { path: "/rpc", headers: { "x-liner-token": "t" }, body: JSON.stringify({ method: "settings.save", params: {} }) });
    assert.equal(none.status, 415, "no type at all is a form a page can send too");
    assert.deepEqual(calls, []);
    // The app's own call goes through as before.
    const own = await hit(server.port, { path: "/rpc", headers: { "x-liner-token": "t", "content-type": "Application/JSON; charset=utf-8" }, body: JSON.stringify({ method: "state.get", params: {} }) });
    assert.equal(own.status, 200);
    assert.deepEqual(JSON.parse(own.text), { ok: true, result: "ran" });
    assert.deepEqual(calls, ["state.get"]);
  } finally {
    server.close();
  }
});

test("dev: the Vite proxy never adds the token to a call from another site", async () => {
  const { default: config, devCaller } = await import("../../ui/vite.config.ts");
  // The dev server's own guard, run as Vite runs it: ahead of the proxy.
  const plugin = (config as { plugins: { name?: string; configureServer?: (s: unknown) => void }[] }).plugins.flat().find((p) => p?.name === "own-callers");
  let guard: ((req: unknown, res: unknown, next: () => void) => void) | undefined;
  plugin?.configureServer?.({ middlewares: { use: (fn: typeof guard) => (guard = fn) } });
  assert.ok(guard, "the dev server guards /rpc");
  const through = (url: string, origin?: string, port = 5179) => {
    let passed = false;
    const res = { statusCode: 200, end() {} };
    guard!({ url, headers: origin ? { origin } : {}, socket: { localPort: port } }, res, () => (passed = true));
    return passed ? "proxied" : res.statusCode;
  };
  assert.equal(through("/rpc", "https://evil.example"), 403);
  assert.equal(through("/events", "https://evil.example"), 403);
  assert.equal(through("/rpc", "http://localhost:5179"), "proxied");
  assert.equal(through("/events"), "proxied");
  // A plugin's frame is an opaque origin and asks for its own program with its own token.
  assert.equal(through("/dsh/abc/client.js", "null"), "proxied");
  assert.equal(devCaller(undefined, 5179), true, "the app's own GET carries no Origin");
  assert.equal(devCaller("http://localhost:5179", 5179), true);
  assert.equal(devCaller("http://127.0.0.1:5179", 5179), true);
  assert.equal(devCaller("https://evil.example", 5179), false);
  assert.equal(devCaller("null", 5179), false);
  assert.equal(devCaller("http://localhost:5180", 5179), false, "another page on this machine is another site");
});

test("dev: the app's own page is let through on whatever port the dev server was started on", async () => {
  const { default: config } = await import("../../ui/vite.config.ts");
  const plugin = (config as { plugins: { name?: string; configureServer?: (s: unknown) => void }[] }).plugins.flat().find((p) => p?.name === "own-callers");
  let guard: ((req: unknown, res: unknown, next: () => void) => void) | undefined;
  plugin?.configureServer?.({ middlewares: { use: (fn: typeof guard) => (guard = fn) } });
  const through = (origin: string, port: number) => {
    let passed = false;
    const res = { statusCode: 200, end() {} };
    guard!({ url: "/rpc", headers: { origin }, socket: { localPort: port } }, res, () => (passed = true));
    return passed ? "proxied" : res.statusCode;
  };
  // The isolated runs in .claude/launch.json start Vite with --port 5549 --strictPort, and the page then posts from there.
  assert.equal(through("http://localhost:5549", 5549), "proxied");
  assert.equal(through("http://127.0.0.1:5549", 5549), "proxied");
  assert.equal(through("http://localhost:5179", 5549), 403, "a page on the default port is another site when the server is on 5549");
  assert.equal(through("https://evil.example", 5549), 403);
});

test("server: a post to an add-on check that isn't open is turned away before its body is read", async () => {
  const seen = { call: 0, report: 0 };
  let open = false;
  const check = { open: () => open, page: () => null, call: async () => (seen.call++, { ok: true }), report: () => void seen.report++, settle: async () => {} };
  const server = await startServer({ store: new Store(temp("home")), api: { call: async () => null, ready: Promise.resolve() }, snapshot: async () => ({}) as never, token: "t", port: 0, check });
  const path = (p: string) => `/addon-check/${"a".repeat(36)}/${p}`;
  try {
    for (const p of ["report", "call"]) assert.equal((await hit(server.port, { path: path(p), headers: { "content-type": "text/plain" }, body: "not json" })).status, 404, p);
    assert.deepEqual(seen, { call: 0, report: 0 });
    // An open check still takes its report and its calls, small as they are, and nothing near 64 MB.
    open = true;
    assert.equal((await hit(server.port, { path: path("report"), body: JSON.stringify({ errors: [], blocked: [] }) })).status, 204);
    assert.equal((await hit(server.port, { path: path("call"), body: JSON.stringify({ tool: "x" }) })).status, 200);
    assert.deepEqual(seen, { call: 1, report: 1 });
    const big = await hit(server.port, { path: path("report"), body: JSON.stringify({ errors: [], pad: "x".repeat(3 * 1024 * 1024) }) }).catch(() => ({ status: 0, text: "" }));
    assert.notEqual(big.status, 204, "a 3 MB report is too large");
    assert.equal(seen.report, 1);
  } finally {
    server.close();
  }
});

test("store: a second engine on a home another live engine holds refuses to start, and a stale hold is taken over", () => {
  const home = temp("hold");
  const release = holdHome(home);
  assert.ok(existsSync(join(home, "engine.lock")));
  assert.throws(() => holdHome(home), (e: Error) => e.message.includes(String(process.pid)) && e.message.includes("LINER_HOME"));
  release();
  assert.equal(existsSync(join(home, "engine.lock")), false, "the hold goes as the engine quits");
  // A hold left by an engine that crashed (its pid is gone) is taken over.
  const gone = spawnSync(process.execPath, ["-e", ""]).pid;
  writeFileSync(join(home, "engine.lock"), JSON.stringify({ pid: gone, at: 1 }));
  const again = holdHome(home);
  assert.equal(JSON.parse(readFileSync(join(home, "engine.lock"), "utf8")).pid, process.pid);
  again();
  // A lock that can't be read is no engine's.
  writeFileSync(join(home, "engine.lock"), "half a write");
  holdHome(home)();
});

test("store: an engine still quitting is waited for, and its home taken once it has gone", { timeout: 30_000 }, async () => {
  const home = temp("hold-wait");
  // Each in a process of its own, as two engines are: a wait here would hold up the test's own reaping of the first.
  const store = JSON.stringify(join(import.meta.dirname, "../src/store.ts"));
  const run = (code: string) => spawn(process.execPath, ["--input-type=module", "-e", `const m = await import(${store}); const home = ${JSON.stringify(home)}; ${code}`], { stdio: ["ignore", "pipe", "pipe"] });
  const said = (c: ReturnType<typeof run>) => new Promise<string>((resolve) => {
    let out = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (out += d));
    c.once("close", () => resolve(out));
  });
  // Another engine holds the home, and goes a moment later without letting go (as one killed would).
  const other = run(`m.holdHome(home); console.log("held"); setTimeout(() => process.exit(0), 1500);`);
  const otherSaid = said(other);
  await new Promise<void>((resolve) => other.stdout.on("data", (d) => String(d).includes("held") && resolve()));
  assert.throws(() => holdHome(home), /is using/, "without a wait, it's refused at once");
  const next = await said(run(`const t = Date.now(); m.holdHome(home, 15000); console.log("took it after", Date.now() - t, "ms", JSON.parse((await import("node:fs")).readFileSync(home + "/engine.lock", "utf8")).pid === process.pid);`));
  await otherSaid;
  const m = /took it after (\d+) ms (true|false)/.exec(next);
  assert.ok(m, next);
  assert.ok(Number(m[1]) >= 500, "it waited for the other to go");
  assert.equal(m[2], "true");
});

test("engine: a second engine started on a home another engine holds exits without saying it's ready", { timeout: 60_000 }, async () => {
  const home = temp("two-engines");
  const main = join(import.meta.dirname, "../src/main.ts");
  const env = { ...process.env, LINER_HOME: home, LINER_TOKEN: "t" };
  // Its stdin stays open: an engine whose stdin ends quits, as it does when the shell goes.
  const first = spawn(process.execPath, [main, "--port", "0"], { env, stdio: ["pipe", "pipe", "pipe"] });
  try {
    await new Promise<void>((resolve, reject) => {
      let out = "";
      first.stdout.on("data", (d) => ((out += d), out.includes("LINER_READY") && resolve()));
      first.once("exit", (c) => reject(new Error(`the first engine exited (${c})`)));
      setTimeout(() => reject(new Error("the first engine never got ready")), 45_000).unref();
    });
    const second = spawnSync(process.execPath, [main, "--port", "0"], { env, encoding: "utf8", timeout: 30_000 });
    assert.notEqual(second.status, 0);
    assert.doesNotMatch(second.stdout, /LINER_READY/);
    assert.match(second.stderr, /LINER_HOME/);
  } finally {
    if (first.exitCode === null) {
      first.kill("SIGTERM");
      await new Promise((r) => first.once("exit", r));
    }
    // What it started may still hold its pipes.
    for (const p of [first.stdin, first.stdout, first.stderr]) p.destroy();
  }
  assert.equal(existsSync(join(home, "engine.lock")), false, "the first engine let go of the home as it quit");
});

test("store: a no-project folder saved as Scratch by 0.3.3 is listed as No project as soon as the store loads", () => {
  const home = temp("scratch");
  const scratch = join(home, "Scratch");
  mkdirSync(scratch, { recursive: true });
  const other = { id: "p2", name: "Scratch", path: "/work/Scratch", git: true, createdAt: 2 };
  writeFileSync(join(home, "state.json"), JSON.stringify({ version: 1, projects: [{ id: "p", name: "Scratch", path: scratch, git: false, createdAt: 1 }, other], threads: [] }));
  const store = new Store(home);
  assert.equal(store.projects.find((p) => p.id === "p")?.name, NO_PROJECT);
  assert.equal(store.projects.find((p) => p.id === "p2")?.name, "Scratch", "a project of yours that happens to be named Scratch stays as it is");
  store.flush();
  assert.equal(new Store(home).projects.find((p) => p.id === "p")?.name, NO_PROJECT);
});

test("attach: npm run attach runs from a folder with a space in its name and says when it can't connect", () => {
  // This checkout's own path has a space in it ("X Apps/Liner Code"); port 1 refuses.
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "../src/attach.ts")], { env: { ...process.env, LINER_PORT: "1", LINER_TOKEN: "t" }, encoding: "utf8", timeout: 20_000, input: "" });
  assert.match(`${r.stdout}${r.stderr}`, /\[attach\]/);
  assert.notEqual(r.status, 0);
});

test("attach: a call the engine refuses is said, and the CLI carries on", { timeout: 30_000 }, async () => {
  const stub = createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d));
    req.on("end", () => {
      const { method } = JSON.parse(b || "{}") as { method?: string };
      res.writeHead(200, { "content-type": "application/json" });
      if (method === "state.get") return res.end(JSON.stringify({ ok: true, result: { threads: [], projects: [] } }));
      res.end(JSON.stringify({ ok: false, error: "no such session" }));
    });
  });
  await new Promise<void>((r) => stub.listen(0, "127.0.0.1", r));
  const port = (stub.address() as { port: number }).port;
  const child = spawn(process.execPath, [join(import.meta.dirname, "../src/attach.ts")], { env: { ...process.env, LINER_PORT: String(port), LINER_TOKEN: "t" }, stdio: ["pipe", "pipe", "pipe"] });
  let said = "";
  child.stdout.on("data", (d) => (said += d));
  child.stderr.on("data", (d) => (said += d));
  try {
    await new Promise((r) => setTimeout(r, 1500));
    child.stdin.write("/use bad\n");
    child.stdin.write("hi\n");
    await new Promise((r) => setTimeout(r, 1500));
    assert.match(said, /no such session/);
    assert.equal(child.exitCode, null, "the CLI is still running");
  } finally {
    child.kill();
    stub.close();
  }
});

test("store: a hold that names this engine's own pid but another start is taken over, where start times can't be read (Windows) as well", () => {
  const home = temp("hold-own-pid");
  const lock = join(home, "engine.lock");
  // An engine killed a moment ago left its hold, freshly touched, and the system gave its pid to this one.
  writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now() - 60_000 }));
  const held = { pid: process.pid, at: Date.now() - 60_000, touched: Date.now() };
  assert.equal(holderAlive(held, { startedAt: () => undefined }), false, "no other live process can have this pid");
  // This engine's own hold is still its own.
  assert.equal(holderAlive({ pid: process.pid, at: Math.round(performance.timeOrigin), touched: Date.now() }, { startedAt: () => undefined }), true);
  const mine = holdHome(home);
  assert.equal(JSON.parse(readFileSync(lock, "utf8")).at, Math.round(performance.timeOrigin));
  mine();
});

test("store: where a hold's engine start can be read, a live process with its pid but a later start is no engine of its, Windows included", () => {
  const at = Date.now() - 120_000;
  const other = process.ppid;
  assert.equal(holderAlive({ pid: other, at, touched: Date.now() }, { startedAt: () => at + 400 }), true, "the engine that wrote it, still running");
  assert.equal(holderAlive({ pid: other, at, touched: Date.now() }, { startedAt: () => at + 60_000 }), false, "a process that got its pid since");
  // Where nothing can say, a hold touched in the last minute and a half is still taken for live.
  assert.equal(holderAlive({ pid: other, at, touched: Date.now() }, { startedAt: () => undefined }), true);
  assert.equal(holderAlive({ pid: other, at, touched: Date.now() - 120_000 }, { startedAt: () => undefined }), false);
});
