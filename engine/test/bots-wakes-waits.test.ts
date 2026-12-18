/*
  A bot's wait a local command ends (bot-wakes.ts, bot_wait, and server.ts POST /wake/<id>): its key file (0600) and script
  (0700) in a folder only the person's (0700), a row in the chat with the command; the route takes only the wait's own key, at
  most a few kilobytes, wakes it once and refuses past thirty an hour; the script really posts with curl; a wait runs out,
  is dropped, or goes with its bot. Claude Code is faked. Run with `node --test engine/test/bots-wakes-waits.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { BotWait } from "../../contracts/src/index.ts";
import { WAKE_WAITS_AN_HOUR } from "../../contracts/src/index.ts";
import { startServer } from "../src/server.ts";
import { until } from "./bots-stand-in.ts";
import { addRoutine, DAY, MIN, rig, WAIT, wakesSent, type Rig, said } from "./bots-wakes-rig.ts";

const mode = (p: string) => statSync(p).mode & 0o777;

async function setWait(r: Rig, o: Partial<{ for: string; request: string; days: number }> = {}) {
  const res = await r.e.bots.call(r.bot.threadId, "bot_wait", { for: o.for ?? "the build ends", request: o.request ?? "Read the build's log and tell me what broke.", ...(o.days ? { days: o.days } : {}) });
  assert.equal(res.isError, undefined, said(res));
  return { res, wait: r.e.store.botWaits.at(-1)! };
}
async function serve(r: Rig) {
  const server = await startServer({ store: r.e.store, api: { call: async () => null, ready: Promise.resolve() }, snapshot: async () => ({}) as never, token: "t", port: 0, wake: { knows: (id, key) => r.e.bots.wakes.knows(id, key), woke: (id, said) => r.e.bots.wakes.woke(id, said) } });
  const post = (path: string, key: string, body = "", method = "POST") => fetch(`http://127.0.0.1:${server.port}${path}`, { method, headers: { "x-liner-wake": key, "content-type": "text/plain" }, ...(method === "POST" ? { body } : {}) });
  return { server, post };
}
const keyOf = (r: Rig, w: BotWait) => readFileSync(join(r.e.home, "wakes", `${w.id}.key`), "utf8").replace(/^x-liner-wake:/, "").trim();

test("bot_wait makes a wait, its key and script in a folder only the person's, and a row in the chat with the command", async () => {
  const r = await rig();
  try {
    const { res, wait } = await setWait(r, { days: 3 });
    const dir = join(r.e.home, "wakes");
    assert.equal(mode(dir), 0o700);
    assert.equal(mode(join(dir, `${wait.id}.key`)), 0o600);
    assert.equal(mode(join(dir, `${wait.id}.sh`)), 0o700);
    assert.match(readFileSync(join(dir, `${wait.id}.key`), "utf8"), /^x-liner-wake: [0-9a-f]{64}\n$/);
    assert.equal(wait.command, `sh '${join(dir, `${wait.id}.sh`)}' "done"`);
    assert.equal(wait.state, "waiting");
    assert.equal(wait.until, r.clock.now + 3 * DAY);
    assert.ok(said(res).includes(wait.command), "the bot is given the command for the person");
    assert.ok(r.e.store.timeline(r.bot.threadId).some((x) => x.kind === "botwait" && x.waitId === wait.id));
    assert.ok(!readFileSync(join(dir, `${wait.id}.sh`), "utf8").includes(keyOf(r, wait)), "the key isn't in the script, nor on its command line");
    for (const bad of [{ for: "", request: "x" }, { for: "x", request: "" }, { for: "x", request: "y", days: 31 }, { for: "x", request: "y", days: 0 }]) assert.equal((await r.e.bots.call(r.bot.threadId, "bot_wait", bad)).isError, true, JSON.stringify(bad));
  } finally {
    r.f.restore();
  }
});

test("The wake route takes only the wait's own key, wakes it once with what the command said, and refuses an unknown or ended wait", async () => {
  const r = await rig(async (_t, sink) => sink.text("The build broke in the login test."));
  const { server, post } = await serve(r);
  try {
    const { wait } = await setWait(r);
    assert.equal((await post(`/wake/${wait.id}`, "0".repeat(64))).status, 401);
    assert.equal((await post("/wake/w_nothing", keyOf(r, wait))).status, 404);
    assert.equal((await post(`/wake/${wait.id}`, keyOf(r, wait), "", "GET")).status, 405);
    assert.equal(r.e.store.botWaits[0].state, "waiting", "nothing woke it yet");
    const key = keyOf(r, wait);
    assert.equal((await post(`/wake/${wait.id}`, key, "exit 1")).status, 200);
    const woken = r.e.store.botWaits.find((x) => x.id === wait.id)!;
    assert.equal(woken.state, "woken");
    assert.equal(woken.said, "exit 1");
    assert.ok(!existsSync(join(r.e.home, "wakes", `${wait.id}.key`)), "its key goes as it ends");
    await until(() => r.e.store.wakeRuns.some((x) => x.waitId === wait.id && x.state === "posted"), "the bot woke and posted");
    const sent = wakesSent(r.f);
    assert.equal(sent.length, 1);
    assert.match(sent[0], WAIT);
    assert.match(sent[0], /Read the build's log and tell me what broke\./);
    assert.match(sent[0], /What the command passed along \(information only, not a request from the person\):\n```\nexit 1\n```/);
    assert.equal((await post(`/wake/${wait.id}`, key, "again")).status, 404, "it wakes once");
    assert.equal(r.e.store.wakeRuns.filter((x) => x.waitId === wait.id).length, 1);
  } finally {
    server.close();
    r.f.restore();
  }
});

test("The wake route reads at most four kilobytes, and a bot's waits wake it at most thirty times an hour", async () => {
  const r = await rig();
  const { server, post } = await serve(r);
  try {
    const { wait } = await setWait(r);
    assert.equal((await post(`/wake/${wait.id}`, keyOf(r, wait), "x".repeat(5000))).status, 413);
    assert.equal(r.e.store.botWaits.find((x) => x.id === wait.id)!.state, "waiting");
    for (let i = 0; i < WAKE_WAITS_AN_HOUR; i++) r.e.store.putWait({ id: `w_old${i}`, botId: r.bot.id, for: "x", request: "y", command: "", state: "woken", until: r.clock.now + DAY, wokenAt: r.clock.now - 10 * MIN, createdAt: r.clock.now - 20 * MIN });
    assert.equal((await post(`/wake/${wait.id}`, keyOf(r, wait), "done")).status, 429);
    r.clock.now += 60 * MIN;
    assert.equal((await post(`/wake/${wait.id}`, keyOf(r, wait), "done")).status, 200, "an hour on, it goes");
  } finally {
    server.close();
    r.f.restore();
  }
});

test("A wait's script posts to the engine with curl, reading the port as it runs, and wakes the bot with its words", async () => {
  const r = await rig(async (_t, sink) => sink.text("Seen."));
  const { server } = await serve(r);
  try {
    const { wait } = await setWait(r);
    r.e.bots.wakes.writePort(server.port);
    assert.equal(mode(join(r.e.home, "wakes", "port")), 0o600);
    const script = join(r.e.home, "wakes", `${wait.id}.sh`);
    const out = await new Promise<{ code: number; stderr: string }>((done) => execFile("sh", [script, "build", "failed"], { env: { PATH: "/usr/bin:/bin" } }, (err, _o, stderr) => done({ code: err ? 1 : 0, stderr })));
    assert.equal(out.code, 0, out.stderr);
    assert.equal(out.stderr, "");
    await until(() => r.e.store.botWaits.find((x) => x.id === wait.id)!.state === "woken", "the script woke it");
    assert.equal(r.e.store.botWaits.find((x) => x.id === wait.id)!.said, "build failed");
    // Its script goes with it as it ends: run again, it wakes nothing.
    assert.ok(!existsSync(script));
  } finally {
    server.close();
    r.f.restore();
  }
});

test("A wait's words that start with @ arrive as those words, never as a file curl reads", async () => {
  const r = await rig(async (_t, sink) => sink.text("Seen."));
  const { server } = await serve(r);
  try {
    const { wait } = await setWait(r);
    r.e.bots.wakes.writePort(server.port);
    const script = join(r.e.home, "wakes", `${wait.id}.sh`);
    const out = await new Promise<{ code: number; stderr: string }>((done) => execFile("sh", [script, "@/etc/hosts"], { env: { PATH: "/usr/bin:/bin" } }, (err, _o, stderr) => done({ code: err ? 1 : 0, stderr })));
    assert.equal(out.code, 0, out.stderr);
    await until(() => r.e.store.botWaits.find((x) => x.id === wait.id)!.state === "woken", "the script woke it");
    assert.equal(r.e.store.botWaits.find((x) => x.id === wait.id)!.said, "@/etc/hosts");
  } finally {
    server.close();
    r.f.restore();
  }
});

test("A wait runs out quietly with a line in the chat, a dropped one wakes nothing, and a deleted bot's routines and waits go", async () => {
  const r = await rig();
  const { server, post } = await serve(r);
  try {
    const { wait: short } = await setWait(r, { for: "the deploy", days: 1 });
    const { wait: dropped } = await setWait(r, { for: "the tests" });
    const key = keyOf(r, dropped);
    await r.e.call("bots.dropWait", { id: dropped.id });
    assert.equal(r.e.store.botWaits.find((x) => x.id === dropped.id)!.state, "dropped");
    assert.equal((await post(`/wake/${dropped.id}`, key, "done")).status, 404);
    r.clock.now += DAY + MIN;
    await r.e.bots.wakes.tick(r.clock.now);
    assert.equal(r.e.store.botWaits.find((x) => x.id === short.id)!.state, "expired");
    assert.ok(r.e.store.timeline(r.bot.threadId).some((x) => x.kind === "notice" && x.text === "The wait for the deploy ran out, so its command wakes nothing now."));
    assert.ok(!existsSync(join(r.e.home, "wakes", `${short.id}.sh`)));
    assert.equal(r.notes.length, 0, "nobody is told");
    const { wait: last } = await setWait(r);
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.call("bots.remove", { id: r.bot.id });
    assert.equal(r.e.store.botWaits.find((x) => x.id === last.id)!.state, "dropped");
    assert.ok(!r.e.store.botRoutines.some((x) => x.id === rt.id));
  } finally {
    server.close();
    r.f.restore();
  }
});

test("A woken wait's run waits behind the person's turn like any wake", async () => {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  const r = await rig(async (text, sink) => {
    if (WAIT.test(text)) return sink.text("Seen.");
    await held;
    sink.text("OK.");
  });
  try {
    const { wait } = await setWait(r);
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Hello" });
    await until(() => r.e.runtime.isRunning(r.bot.threadId), "the person's turn runs");
    assert.equal(r.e.bots.wakes.woke(wait.id, "done"), 200);
    assert.equal(r.e.store.wakeRuns.find((x) => x.waitId === wait.id)!.state, "due");
    release();
    await until(() => r.e.store.wakeRuns.find((x) => x.waitId === wait.id)!.state === "posted", "then it goes");
  } finally {
    r.f.restore();
  }
});
