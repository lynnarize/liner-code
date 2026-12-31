/*
  Computers at Instabox (engine/src/instabox), against the stand-in API and machine of instabox-fake.ts: making one once, the key that goes
  nowhere else, and above all that nothing Liner Code does by itself wakes a computer or keeps one awake. Nothing here reaches the real
  service. Run with `node --test engine/test/instabox.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { errorOf } from "../src/instabox/client.ts";
import { secretPlace } from "../src/providers/acp.ts";
import { ServerMode } from "../src/server-mode.ts";
import { cleanFacts } from "../src/servers.ts";
import { fakeInstabox, instaboxRig, KEY, OTHER_KEY, type Machine } from "./instabox-fake.ts";
import { until } from "./servers-fake.ts";

type Rig = Awaited<ReturnType<typeof instaboxRig>>;
const only = (r: Rig): Machine => [...r.api.machines.values()][0];
const box = (r: Rig) => r.state().boxes[0];
/** Calls that count as use of a machine there, since `from`. */
const uses = (r: Rig, from = 0) => r.api.calls.slice(from).filter((c) => /\/(connections|activity-leases|wake|resume|start|exec|desktop)/.test(c.path) && !(c.method === "DELETE")).map((c) => `${c.method} ${c.path}`);
/** Every file under a folder, as one text. */
const everything = (dir: string): string => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).map((e) => (e.isDirectory() ? everything(join(dir, e.name)) : e.isFile() ? readFileSync(join(dir, e.name), "latin1") : "")).join("\n") : "");
/** The window's way to a server (server.ts /remote), as main.ts joins it. */
async function door(r: Rig, t: { after(f: () => void): void }) {
  const s = createServer((req, res) => {
    const m = /^\/remote\/([\w-]+)\/([^?]*)/.exec(req.url ?? "");
    // The Browser of a Liner Code open beside the tests asks every port on this Mac for a page (surfaces.ts servesPage).
    if (!m) return void res.writeHead(404).end();
    if (!r.boxes.remote(req, res, m[1], m[2])) r.servers.proxy(req, res, m[1], m[2]);
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  t.after(() => (s.closeAllConnections(), s.close()));
  const port = (s.address() as { port: number }).port;
  const id = box(r).serverId!;
  return {
    rpc: (method: string, params: unknown = {}) =>
      new Promise<{ ok: boolean; result?: unknown; error?: string }>((ok, no) => {
        const q = request({ host: "127.0.0.1", port, path: `/remote/${id}/rpc`, method: "POST", headers: { "content-type": "application/json" } }, (res) => {
          let b = "";
          res.on("data", (c) => (b += c)).on("end", () => ok(JSON.parse(b)));
        });
        q.on("error", no);
        q.end(JSON.stringify({ method, params }));
      }),
    /** `opened`: as the page says it the first time (ui/src/app/engine.ts connect). */
    events: (opened = true) => {
      const got = { text: "", ended: false, status: 0 };
      const q = request({ host: "127.0.0.1", port, path: `/remote/${id}/events${opened ? "?opened=1" : ""}` }, (res) => {
        got.status = res.statusCode!;
        res.on("data", (c) => (got.text += c)).on("close", () => (got.ended = true));
      });
      q.on("error", () => (got.ended = true));
      q.end();
      return Object.assign(got, { stop: () => q.destroy() });
    },
  };
}

/**
  From here on a computer that is used keeps its line for longer than its own tries to call in are apart (a minute at most), as it does
  in the app. With the second the other tests give it, one that had been away for a while called in only after its line was gone again.
*/
const usedAsInTheApp = (r: Rig) => void ((r.boxes as unknown as { waits: { useMs: number } }).waits.useMs = 5 * 60_000);

/** Set up, its line let go of, and paused by itself. */
async function asleep(r: Rig) {
  const run = await r.made();
  assert.equal(run.problem, undefined, run.problem?.message);
  r.boxes.start();
  await until(() => !r.servers.connected(box(r).serverId!), 10_000, "the line to be let go of");
  r.api.idle(only(r));
  await until(() => box(r).stands === "asleep", 5000, "it to read as asleep");
}

test("A computer is made, set up as a server for bots and an environment for sessions, and reached with a certificate and a config of our own alone", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const run = await r.made({ name: "My Cloud", size: "medium", staysOn: false });
  assert.equal(run.problem, undefined, run.problem?.message);
  assert.deepEqual(run.steps.map((s) => [s.key, s.state]), [["make", "done"], ["install", "done"], ["link", "done"], ["tools", "done"]]);
  assert.equal(run.steps[3].fact, "Claude Code, Codex");
  const b = box(r);
  assert.equal(b.name, "my-cloud");
  assert.equal(b.setUp, true);
  assert.equal(b.stands, "awake");
  assert.equal(r.servers.list().servers[0].name, "my-cloud");
  assert.equal(r.computers.list()[0].name, "my-cloud");
  // What was asked for is what a plan bills.
  const made = r.api.of("POST", /^\/v1\/machines$/);
  assert.equal(made.length, 1);
  assert.deepEqual({ ...JSON.parse(made[0].body), metadata: 0 }, { name: "my-cloud", templateId: "agent-browser", vcpus: 4, memMiB: 8192, autoSuspendAfterSeconds: 1800, metadata: 0, orgId: "org_1" });
  // Every ssh goes by our own config, and nothing in it or beside it is the person's.
  for (const c of r.sshCalls()) assert.deepEqual([c.args[0], c.args[2], c.args[3]], ["-F", "--", b.id]);
  const conf = readFileSync(r.sshCalls()[0].args[1], "utf8");
  for (const l of ["StrictHostKeyChecking yes", "IdentityAgent none", "IdentitiesOnly yes", "ProxyCommand none", "GlobalKnownHostsFile /dev/null"]) assert.ok(conf.includes(`\n${l}\n`), l);
  assert.ok(!conf.split("\n").some((l) => !l.startsWith("#") && l.includes("/.ssh")));
  const dir = join(r.home, "instabox", "ssh");
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  for (const f of readdirSync(dir)) assert.equal(statSync(join(dir, f)).mode & 0o777, 0o600, f);
  assert.match(readFileSync(join(dir, `${b.id}.hosts`), "utf8"), /^@cert-authority \[ssh\.instabox\.test\]:2222 ssh-ed25519 \S+\n$/);
  assert.deepEqual(readdirSync(join(r.f.macHome, ".ssh")), []);
  // The app was told, in the shape its screens read.
  assert.ok(r.events.some((e) => e.type === "instabox" && e.state.run?.done && e.state.boxes[0]?.setUp));
});

test("A press whose answer is lost makes no second computer: every try, the next press and the next start of the engine carry on with the same one", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const isMake = (c: { method: string; path: string }) => c.method === "POST" && c.path === "/v1/machines";
  // Made there, and the answer never comes, three times over: it isn't known, and that is said.
  for (let i = 0; i < 3; i++) r.api.answer(isMake, { drop: "after" });
  const lost = await r.made();
  assert.equal(lost.problem?.kind, "busy");
  assert.match(lost.problem!.message, /never made twice/);
  assert.equal(r.api.machines.size, 1);
  // The engine starts again and finds it by its mark; nothing is asked for.
  r.again();
  await r.boxes.tick();
  assert.equal(box(r).name, "cloud");
  assert.equal(box(r).setUp, undefined);
  assert.equal(new Set(r.api.calls.filter(isMake).map((c) => c.headers["idempotency-key"])).size, 1);
  // And it is gone on with rather than made again.
  await r.boxes.finish({ id: box(r).id });
  const done = await until(() => ((x) => (x?.done || x?.problem ? x : undefined))(r.state().run), 60_000, "the rest of it");
  assert.equal(done.done, true, done.problem?.message);
  assert.equal(r.api.machines.size, 1);
  assert.equal(r.state().boxes.length, 1);
});

test("Asked for again before it is known whether it was made, the same press finds the first one, and another name is not paid for until the person knows of it", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const isMake = (c: { method: string; path: string }) => c.method === "POST" && c.path === "/v1/machines";
  for (let i = 0; i < 3; i++) r.api.answer(isMake, { drop: "after" });
  assert.equal((await r.made()).problem?.kind, "busy");
  const other = await r.made({ name: "second", size: "medium", staysOn: false });
  assert.match(other.problem!.message, /cloud, the computer from before, was made after all/);
  assert.equal(other.problem!.boxId, box(r).id);
  assert.equal(r.api.machines.size, 1);
  // Never arrived at all: the same press sends the same key, and one is made.
  await r.boxes.delete({ id: box(r).id, name: "cloud" });
  for (let i = 0; i < 3; i++) r.api.answer(isMake, { drop: "before" });
  assert.equal((await r.made()).problem?.kind, "busy");
  assert.equal(r.api.machines.size, 0);
  const again = await r.made();
  assert.equal(again.done, true, again.problem?.message);
  assert.equal(r.api.machines.size, 1);
  const keys = r.api.calls.filter(isMake).slice(-4).map((c) => c.headers["idempotency-key"]);
  assert.equal(new Set(keys).size, 1);
});

test("Two presses at once make one, a name that is taken and a plan that is full are said before anything is asked for, and so is a package that isn't here", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const [a, b] = await Promise.all([r.boxes.make({ name: "cloud", size: "medium", staysOn: false }), r.boxes.make({ name: "cloud", size: "medium", staysOn: false })]);
  assert.equal(a.id, b.id);
  await until(() => r.state().run?.done, 60_000, "the run");
  assert.equal(r.api.machines.size, 1);
  const asked = () => r.api.of("POST", /^\/v1\/machines$/).length;
  assert.match((await r.made()).problem!.message, /already\. Pick another name/);
  r.api.me.max = 1;
  assert.equal((await r.made({ name: "two", size: "medium", staysOn: false })).problem?.kind, "limit");
  r.api.me.cardRequired = true;
  assert.equal((await r.made({ name: "two", size: "medium", staysOn: false })).problem?.kind, "card");
  assert.equal(asked(), 1);
  await assert.rejects(r.boxes.make({ name: "no/slash", size: "medium", staysOn: false }), /small letters/);
  const none = await instaboxRig({ packs: false });
  t.after(none.cleanup);
  assert.equal((await none.made()).problem?.kind, "package");
  assert.equal(none.api.machines.size, 0);
});

test("On Windows, where a computer for bots can't be reached yet, none is made or taken in, so the person pays for none", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig({ platform: "win32" });
  t.after(r.cleanup);
  await assert.rejects(r.boxes.make({ name: "cloud", size: "medium", staysOn: false }), /none can be added from this PC/);
  const m = r.api.there({ name: "theirs" });
  await assert.rejects(r.boxes.takeIn({ id: m.id }), /none can be added from this PC/);
  assert.equal(r.api.of("POST", /./).length, 0, "nothing was asked of Instabox");
  assert.equal(r.state().run, undefined);
});

test("A run that is stopped or fails deletes nothing: the computer stays in the list, and can be gone on with", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await r.boxes.make({ name: "cloud", size: "medium", staysOn: false });
  await until(() => r.state().run?.steps[1].state === "working", 20_000, "the install");
  r.boxes.stopRun();
  assert.deepEqual(r.state().run?.problem, { kind: "other", message: "Stopped.", boxId: only(r).id });
  await wait(500);
  assert.equal(r.api.of("DELETE", /^\/v1\/machines\/m_[a-z]+$/).length, 0);
  assert.equal(box(r).setUp, undefined);
  await r.boxes.finish({ id: box(r).id });
  const done = await until(() => ((x) => (x?.done || x?.problem ? x : undefined))(r.state().run), 60_000, "the rest");
  assert.equal(done.done, true, done.problem?.message);
  assert.equal(box(r).setUp, true);
  r.boxes.putAway();
  assert.equal(r.state().run, undefined);
});

test("Nothing Liner Code does by itself wakes a sleeping computer: no look, no poll, no reconnect, no page that is open", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await asleep(r);
  const d = await door(r, t);
  const server = box(r).serverId!;
  const from = r.api.calls.length;
  const ssh = r.sshCalls().length;
  // All that asks in the app without a press: the lists, the facts, a page of it with its reads, and a Mac that woke.
  const page = d.events();
  r.servers.hurry();
  for (let i = 0; i < 8; i++) {
    await r.servers.facts({ id: server });
    await r.servers.bots({ id: server });
    r.servers.linkStates();
    r.environments.linkStates();
    await r.boxes.asked({ fresh: true });
    await d.rpc("computers.list");
    await d.rpc("thread.warm", { id: "th_bot" });
    await r.boxes.tick();
    await wait(150);
  }
  await assert.rejects(r.servers.rpcVia(server, "server.facts"));
  // A setting for its sessions waits too.
  r.computers.update(box(r).computerId!, { keepKeys: false });
  await wait(300);
  assert.deepEqual(r.api.woken, []);
  assert.deepEqual(uses(r, from), []);
  assert.equal(r.sshCalls().length, ssh);
  assert.equal(only(r).state, "suspended");
  assert.equal(box(r).stands, "asleep");
  // What is known is shown: the bot's chat as it was, and the line's state as no fault.
  await until(() => page.text.includes('"hello"'), 5000, "the page's first word");
  assert.equal(page.ended, false);
  assert.deepEqual((await d.rpc("thread.load", { id: "th_bot" })).result, { items: [{ kind: "text", id: "i1", text: "Said before it slept." }], seq: 1 });
  assert.equal(r.servers.linkStates()[server].resting, true);
  assert.equal(r.environments.linkStates()[box(r).computerId!].resting, true);
  // The engine started again changes none of it.
  r.again().start();
  await wait(700);
  assert.deepEqual(uses(r, from), []);
  page.stop();
});

test("One that pauses under an open line is not reached for again: the line that ended, a Mac that woke and a move there all ask first", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig({ waits: { useMs: 60_000 } });
  t.after(r.cleanup);
  await r.made();
  r.boxes.start();
  const server = box(r).serverId!;
  await until(() => r.servers.connected(server) && r.environments.heardFrom(box(r).computerId!), 10_000, "the lines");
  const from = r.api.calls.length;
  r.api.idle(only(r));
  await until(() => !r.servers.connected(server), 5000, "the line to end");
  const ssh = r.sshCalls().length;
  for (let i = 0; i < 6; i++) {
    r.servers.link(server);
    r.servers.hurry();
    await r.environments.link(box(r).computerId!);
    await wait(200);
  }
  assert.deepEqual(r.api.woken, []);
  assert.deepEqual(uses(r, from), []);
  assert.equal(r.sshCalls().length, ssh);
  assert.equal(only(r).state, "suspended");
  assert.equal(box(r).stands, "asleep");
});

test("One that is awake with nothing to do is let go of, so it can pause: its lines end, and after that only its state is asked", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await r.made();
  const d = await door(r, t);
  r.boxes.start();
  const server = box(r).serverId!;
  // A page left open holds nothing: it goes on with what was last known.
  const page = d.events();
  await until(() => page.text.includes("hello"), 5000, "the page");
  await until(() => !r.servers.connected(server) && !r.environments.heardFrom(box(r).computerId!), 10_000, "the lines to end");
  await wait(300);
  const from = r.api.calls.length;
  const ssh = r.sshCalls().length;
  // As the app's page connects again by itself.
  const still = d.events(false);
  await wait(1500);
  assert.equal(only(r).state, "running");
  assert.deepEqual([...new Set(r.api.calls.slice(from).map((c) => c.method))], ["GET"]);
  assert.equal(r.sshCalls().length, ssh);
  assert.equal(r.servers.linkStates()[server].resting, true);
  assert.ok(still.text.includes("hello") && !still.ended);
  still.stop();
});

test("While a bot works there it holds a lease, and lets go of it as the work ends", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await r.made();
  const m = only(r);
  assert.equal(m.leases.size, 0, "setting up let its own go");
  writeFileSync(join(r.f.liner, "busy"), "1");
  r.boxes.start();
  await until(() => m.leases.has("liner-code") && box(r).working, 10_000, "the lease");
  await wait(2500);
  assert.ok(r.servers.connected(box(r).serverId!), "the line stays while it works");
  rmSync(join(r.f.liner, "busy"));
  await until(() => m.leases.size === 0, 10_000, "the lease let go");
  await until(() => !r.servers.connected(box(r).serverId!), 10_000, "the line let go");
});

test("A session that only reads as running here, with nothing heard from its computer, holds no lease and no line", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await r.made();
  // Liner headless is gone there and can't start again: the last thing it said was that a session runs.
  writeFileSync(join(r.f.remoteHome, ".liner-headless", "app", "node_modules", ".bin", "liner"), "#!/bin/sh\nexit 1\n");
  process.kill((JSON.parse(readFileSync(join(r.f.remoteHome, ".liner-headless", "headless.json"), "utf8")) as { pid: number }).pid, "SIGKILL");
  r.environments.unlink(box(r).computerId!);
  r.setWorking(true);
  const from = r.api.calls.length;
  r.boxes.start();
  await until(() => !r.servers.connected(box(r).serverId!), 20_000, "the line let go");
  await wait(1200);
  assert.equal(r.api.calls.slice(from).filter((c) => c.method === "PUT").length, 0);
  assert.ok(!r.servers.connected(box(r).serverId!));
});

test("What the person writes wakes it and gets there: a bot's page, and a session of theirs", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await asleep(r);
  const d = await door(r, t);
  const page = d.events();
  await until(() => page.text.includes("hello"), 5000, "the page");
  assert.deepEqual(await d.rpc("thread.send", { id: "th_bot", text: "Good morning" }), { ok: true, result: { sent: "Good morning" } });
  assert.equal(only(r).state, "running");
  assert.equal(r.api.of("POST", /\/resume$/).length, 1);
  // The page that showed what was known starts again, on the real one.
  await until(() => page.ended, 5000, "the page to be let go");
  await until(() => !r.servers.connected(box(r).serverId!), 20_000, "it to rest again");
  r.api.idle(only(r));
  await until(() => box(r).stands === "asleep", 5000, "asleep again");
  const c = r.computers.list()[0];
  usedAsInTheApp(r);
  const started = await r.computers.startFor({ computerId: c.id, message: "Add a week view", title: "Week view", folder: "foreshore" });
  assert.ok(started);
  await until(() => !r.computers.pending(c.id), 75_000, "the session's words to be fetched there");
  assert.equal(only(r).state, "running");
});

test("A routine that is due wakes a computer once, not one the person let sleep, and not while all bots are paused", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  writeFileSync(join(r.f.liner, "next"), String(Date.now() + 3_600_000));
  await asleep(r);
  const server = () => r.servers.list().servers[0];
  assert.ok(server().facts?.nextWake, "the time was kept from what it last said");
  const due = (at: number) => {
    // As the engine there would have said it before it slept.
    const file = join(r.home, "servers.json");
    writeFileSync(join(r.f.liner, "next"), String(at));
    (r.servers as unknown as { saved: { servers: { facts: { nextWake: number } }[] } }).saved.servers[0].facts.nextWake = at;
    return file;
  };
  r.setPaused(true);
  due(Date.now());
  await wait(800);
  assert.deepEqual(r.api.woken, []);
  r.setPaused(false);
  await until(() => r.api.woken.length === 1, 10_000, "the wake");
  assert.deepEqual(r.api.woken, ["wake"]);
  await until(() => r.servers.connected(server().id), 20_000, "its line");
  // It rests again, the same time still named: one wake for each time that is due.
  await until(() => !r.servers.connected(server().id), 20_000, "it to be let go");
  r.api.idle(only(r));
  await wait(1200);
  assert.equal(r.api.woken.length, 1);
  // Put to sleep by the person: the next one waits for them, and says so.
  await r.boxes.sleep({ id: box(r).id });
  assert.equal(only(r).state, "suspended");
  due(Date.now() + 200);
  await until(() => box(r).why, 5000, "why");
  assert.match(box(r).why!, /A routine was due while you had it asleep/);
  await wait(500);
  assert.equal(r.api.woken.length, 1);
  assert.equal(only(r).state, "suspended");
  // Running a moment before it takes a connection: waited for.
  only(r).slow = 4;
  assert.equal((await r.boxes.wake({ id: box(r).id })).stands, "awake");
  assert.equal(only(r).slow, 0);
  assert.equal(box(r).why, undefined);
});

test("On the free plan its rest is said with its end, a message waits for it, and one size and no staying on are offered", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig({ tier: "free" });
  t.after(r.cleanup);
  await asleep(r);
  const a = r.state().account!;
  assert.deepEqual([a.tier, a.staysOn, a.sizes, a.max, a.have, a.month], ["free", false, ["medium"], 1, 0, undefined]);
  const m = only(r);
  m.auto = false;
  m.cooldownUntil = new Date(Date.now() + 1800).toISOString();
  await until(() => box(r).until, 5000, "the rest");
  assert.match(box(r).why!, /as long as the free plan lets it/);
  await assert.rejects(r.boxes.wake({ id: m.id }), /it rests for a while/);
  const c = r.computers.list()[0];
  usedAsInTheApp(r);
  await r.computers.startFor({ computerId: c.id, message: "Go on", title: "Go on", folder: "x" });
  await wait(300);
  assert.equal(m.state, "suspended");
  await until(() => m.state === "running", 15_000, "it to wake once it has rested");
  await until(() => !r.computers.pending(c.id), 75_000, "the words to get there");
  await assert.rejects(r.boxes.staysOn({ id: m.id, on: true }), /doesn't let a computer stay on/);
  await assert.rejects(r.boxes.size({ id: m.id, size: "large" }), /doesn't have that size/);
});

test("The key goes in one header of calls to Instabox and nowhere else: not to ssh, the computer, a file, a log, an error or an event", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await asleep(r);
  await r.boxes.wake({ id: box(r).id });
  // A server that says back what it was sent.
  r.api.answer((c) => c.method === "PATCH", (c) => ({ status: 400, body: { error: { code: "bad_request", message: `no: ${String(c.headers["x-api-key"])}` } } }));
  const said = await r.boxes.staysOn({ id: box(r).id, on: true }).then(() => "", (e: Error) => e.message);
  assert.match(said, /^Instabox refused that: no: …$/);
  const { ssh } = await r.boxes.terminal({ id: box(r).id });
  const secret = /SECRET|ibk_/;
  for (const c of r.api.calls) {
    assert.ok(!secret.test(c.path) && !secret.test(c.body), c.path);
    for (const [k, v] of Object.entries(c.headers)) if (k !== "x-api-key") assert.ok(!secret.test(String(v)), k);
    assert.equal(c.headers["x-api-key"], KEY);
  }
  for (const c of r.sshCalls()) assert.ok(!secret.test(JSON.stringify(c)));
  for (const [what, text] of Object.entries({ home: everything(r.home), there: everything(join(r.f.remoteHome)), events: JSON.stringify(r.events), logs: r.logs.join("\n"), state: JSON.stringify(r.state()), said, ssh })) assert.ok(!secret.test(text), what);
});

test("An answer that isn't what it should be changes nothing: a host that is an option, new lines, another's certificate, a redirect, a body without end", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await r.made();
  const b = box(r);
  const conf = join(r.home, "instabox", "ssh", `${b.id}.conf`);
  const before = readFileSync(conf, "utf8");
  const good = JSON.parse(JSON.stringify((await fetch(`${r.api.url}/v1/machines/${b.id}/connections`, { method: "POST", headers: { "x-api-key": KEY, "idempotency-key": "t" }, body: JSON.stringify({ publicKey: readFileSync(join(r.home, "instabox", "ssh", "liner_ed25519.pub"), "utf8").trim(), ttlSeconds: 60 }) }).then((x) => x.json())))) as Record<string, unknown>;
  const isCert = (c: { path: string }) => c.path.endsWith("/connections");
  const ssh = r.sshCalls().length;
  const ca = good.hostTrust as Record<string, unknown>;
  const bad: Record<string, unknown>[] = [
    { host: "-oProxyCommand=touch /tmp/pwned" },
    { host: "a.b\nProxyCommand touch /tmp/pwned" },
    { host: "a b" },
    { port: "22\nProxyCommand x" },
    { port: 0 },
    { username: "-lroot" },
    { username: "x\nProxyCommand x" },
    { certificate: "ssh-ed25519-cert-v01@openssh.com AAAA\nProxyCommand x" },
    { certificate: String(good.certificate).replace(/ (\S{120})/, (m) => m.slice(0, 80) + "A".repeat(41)) },
    { certificate: 7 },
    { hostTrust: { ...ca, publicKey: "ssh-ed25519 AAAA\n* ssh-rsa BBBB" } },
    { hostTrust: { ...ca, type: "any" } },
    { hostTrust: null },
  ];
  for (const x of bad) {
    r.api.answer(isCert, { status: 201, body: { ...good, ...x } });
    await assert.rejects(r.boxes.terminal({ id: b.id }), /isn't one Liner Code can use/, JSON.stringify(x));
  }
  // A redirect takes the key nowhere, and a body that doesn't end is let go of.
  const elsewhere = await fakeInstabox();
  t.after(elsewhere.close);
  const isMe = (c: { path: string }) => c.path === "/v1/me";
  r.api.answer(isMe, { status: 307, headers: { location: `${elsewhere.url}/v1/me` } });
  r.api.answer(isMe, { raw: "x".repeat(6 * 1024 * 1024) });
  r.api.answer(isMe, { raw: "<html>" });
  r.api.answer(isMe, { body: { login: 7 } });
  for (let i = 0; i < 4; i++) assert.ok((await r.boxes.asked({ fresh: true })).account?.error);
  assert.equal(elsewhere.calls.length, 0);
  // A machine that says it is another one, or in no state there is.
  r.api.answer((c) => c.method === "GET" && c.path.endsWith(b.id), { body: { id: "m_zzzzzzzzzzzzzzzzzzzzzzzzzz", state: "suspended" } });
  r.api.answer((c) => c.method === "GET" && c.path.endsWith(b.id), { body: { id: b.id, state: "$(id)", name: "x" } });
  await r.boxes.asked({ fresh: true });
  await r.boxes.asked({ fresh: true });
  assert.deepEqual([box(r).id, box(r).name, box(r).stands], [b.id, "cloud", "awake"]);
  assert.equal(readFileSync(conf, "utf8"), before);
  assert.equal(r.sshCalls().length, ssh);
  assert.ok(!existsSync("/tmp/pwned"));
  // And a desktop's address that isn't Instabox's own is never handed to the person's browser.
  r.api.answer((c) => c.path.endsWith("/stream"), { body: { url: "https://instabox.sh.evil.example/desktop" } });
  assert.equal((await r.boxes.screen({ id: b.id })).url, `https://dashboard.instabox.sh/desktop/${b.id}`);
  assert.match((await r.boxes.screen({ id: b.id })).url, /^https:\/\/dashboard\.instabox\.sh\/desktop\/m_\w+#token=abc$/);
});

test("Size, staying on, a way in for the person's Terminal, and letting it sleep do as they say, and a size isn't changed under something that works", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await r.made();
  const id = box(r).id;
  writeFileSync(join(r.f.liner, "busy"), "1");
  await assert.rejects(r.boxes.size({ id, size: "small" }), /Something works on cloud now/);
  assert.equal(r.api.of("PATCH", /./).length, 0);
  rmSync(join(r.f.liner, "busy"));
  assert.equal((await r.boxes.size({ id, size: "small" })).size, "small");
  assert.deepEqual(JSON.parse(r.api.of("PATCH", /./)[0].body), { vcpus: 2, memMiB: 4096, apply: "restart" });
  assert.equal((await r.boxes.staysOn({ id, on: true })).staysOn, true);
  assert.equal(only(r).autoSuspendAfterSeconds, null);
  assert.equal((await r.boxes.staysOn({ id, on: false })).staysOn, false);
  const { ssh } = await r.boxes.terminal({ id });
  // The home folder has a space in its name: quoted for the person's shell, with nothing of the account in it.
  assert.match(ssh, /^ssh -t -F '\/[^']* [^']*-terminal\.conf' -- m_[a-z2-7]{26}$/);
  // Its own line may ask for one of an hour beside it, as it comes back from the restart.
  assert.equal(r.api.of("POST", /connections$/).filter((c) => JSON.parse(c.body).ttlSeconds === 900).length, 1);
  assert.equal((await r.boxes.sleep({ id })).stands, "asleep");
  assert.equal(r.api.of("POST", /\/suspend$/).length, 1);
});

test("A computer isn't deleted or forgotten while a bot lives there, is deleted by its name once, and an answer that never came is looked at, not asked again", { timeout: 120_000 }, async (t) => {
  let bots = 1;
  const r = await instaboxRig({ livesOn: () => bots });
  t.after(r.cleanup);
  await r.made();
  const { id, serverId, computerId } = box(r);
  const asked = () => r.api.of("DELETE", /^\/v1\/machines\/m_[a-z]+$/);
  await assert.rejects(r.boxes.delete({ id, name: "cloud" }), /A bot lives on cloud/);
  await assert.rejects(r.boxes.forget({ id }), /A bot lives on cloud/);
  bots = 0;
  await assert.rejects(r.boxes.delete({ id, name: "clod" }), /isn't its name/);
  assert.equal(asked().length, 0);
  // Lost on its way there: still there, so it is said, and nothing more is sent.
  r.api.answer((c) => c.method === "DELETE" && !c.path.includes("leases"), { drop: "before" });
  await assert.rejects(r.boxes.delete({ id, name: "cloud" }), /still there/);
  assert.equal(asked().length, 1);
  assert.ok(box(r));
  // Done there, its answer lost: seen to be gone, and off the lists.
  r.api.answer((c) => c.method === "DELETE" && !c.path.includes("leases"), { drop: "after" });
  await r.boxes.delete({ id, name: "cloud" });
  assert.equal(asked().length, 2);
  assert.equal(asked()[1].headers["x-confirm-delete"], id);
  assert.equal(r.api.machines.size, 0);
  assert.deepEqual(r.state().boxes, []);
  assert.ok(!r.servers.has(serverId!));
  assert.ok(!r.computers.list().some((c) => c.id === computerId));
  assert.ok(!existsSync(join(r.home, "instabox", "ssh", `${id}.conf`)));
});

test("Forgotten, it goes on at Instabox; one deleted there reads as gone here", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await r.made();
  await r.boxes.forget({ id: box(r).id });
  assert.deepEqual([r.state().boxes.length, r.api.machines.size, r.servers.list().servers.length, r.computers.list().length], [0, 1, 0, 0]);
  await r.made({ name: "two", size: "medium", staysOn: false });
  r.api.machines.delete(box(r).id);
  await r.boxes.asked({ fresh: true });
  assert.equal(box(r).stands, "gone");
  await r.boxes.forget({ id: box(r).id });
  assert.equal(r.state().boxes.length, 0);
});

// The engine takes a while before it listens, with the socket of the one before still there (`slow`), or with none (`gap`), and a line asks how
// its server is once a minute, as in the app: nothing here may hang on being asked at the right moment.
for (const [how, file] of [["at once", ""], ["after a while, the old socket still there", "slow"], ["after a while, with no socket yet", "gap"]]) {
  test(`A computer that started afresh without Liner Code running gets it started again as it is used, and what the person wrote gets there: it listens ${how}`, { timeout: 120_000 }, async (t) => {
    const r = await instaboxRig({ waits: { upMs: 2500 }, pingMs: 60_000 });
    t.after(r.cleanup);
    await asleep(r);
    r.f.killEngine();
    process.kill((JSON.parse(readFileSync(join(r.f.remoteHome, ".liner-headless", "headless.json"), "utf8")) as { pid: number }).pid, "SIGKILL");
    if (file) writeFileSync(join(r.f.liner, file), "1500");
    const d = await door(r, t);
    // Answered once the engine there has it: that is the wait, however long the start takes.
    assert.deepEqual(await d.rpc("thread.send", { id: "th_bot", text: "Good morning" }), { ok: true, result: { sent: "Good morning" } });
    assert.ok(r.f.calls().length);
    await until(() => r.environments.heardFrom(box(r).computerId!), 60_000, "the headless there");
  });
}

test("A key is tried before it is kept, a bad one changes nothing, and disconnecting takes it away and leaves the computers", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig({ key: false });
  t.after(r.cleanup);
  assert.equal(r.state().account, undefined);
  await assert.rejects(r.boxes.key({ key: "sk-something" }), /isn't an Instabox key/);
  assert.equal(r.api.calls.length, 0);
  await assert.rejects(r.boxes.key({ key: "ibk_wrong_wrong_wrong" }), /doesn't take this key/);
  assert.equal(r.keys.size, 0);
  const s = await r.boxes.key({ key: ` ${KEY}\n` });
  assert.deepEqual([s.account?.by, s.account?.name, s.account?.tier, s.account?.sizes, s.account?.month], ["key", "Ana", "pro", ["small", "medium", "large"], 1.84]);
  // Asked twice at once, the later word stands though the first one's answer comes after it.
  r.api.answer((c) => c.path === "/v1/me", { late: 300 });
  const slow = r.boxes.asked({ fresh: true });
  await wait(100);
  r.api.answer((c) => c.path === "/v1/me", { status: 401, body: { error: { code: "revoked_key", message: "x" } } });
  await r.boxes.asked({ fresh: true });
  await slow;
  assert.match(r.state().account!.error!, /doesn't take this key/);
  await r.boxes.asked({ fresh: true });
  assert.equal(r.state().account!.error, undefined);
  await r.made();
  const off = await r.boxes.key({ key: null });
  assert.equal(off.account, undefined);
  assert.equal(off.boxes.length, 1);
  assert.equal(r.keys.size, 0);
  assert.equal(r.api.machines.size, 1);
  await assert.rejects(r.boxes.wake({ id: off.boxes[0].id }), /Connect Instabox again/);
});

test("Each thing that can go wrong is one plain sentence of its own kind", () => {
  const kind = (status: number, code: string, more: object = {}) => errorOf(status, { error: { code, message: "m", ...more } }).kind;
  assert.deepEqual(
    [kind(401, "invalid_key"), kind(403, "missing_scope"), kind(403, "card_required"), kind(402, "payment_method_required"), kind(429, "quota_exceeded"), kind(429, "rate_limited"), kind(402, "credit_exhausted"), kind(402, "spend_limit_reached"), kind(503, "no_capacity"), kind(500, "internal"), kind(400, "bad_request")],
    ["account", "account", "card", "card", "limit", "limit", "limit", "limit", "busy", "busy", "other"],
  );
  const now = 1_000_000;
  const rest = errorOf(409, { error: { code: "machine_cooldown", retryAfterSeconds: 60 } }, { now });
  assert.equal(rest.until, now + 60_000);
  for (const x of [null, "x", [], { error: 7 }, { error: { message: "a\nb\u0000c" } }]) assert.doesNotMatch(errorOf(400, x).message, /[\n\u0000]/);
});

test("Agents are kept out of the folder of Instabox's keys, as out of the servers'", () => {
  for (const f of ["ssh/liner_ed25519", "last/s_1.json", "boxes.json"]) assert.equal(secretPlace(`/Users/me/.liner-code/instabox/${f}`), true, f);
  assert.equal(secretPlace("/Users/me/code/instabox/README.md"), false);
});

test("A server says when a routine there is next due: not a check's, not a paused bot's, not one that is off, and none while all are paused", () => {
  const at = Date.now();
  const routine = (o: object) => ({ id: "r", botId: "b1", on: true, when: { kind: "daily" }, ...o });
  const says = (botRoutines: object[], on = false) => {
    const store = { home: "/nonexistent", bots: [{ id: "b1" }, { id: "b2", paused: true }, { id: "b3", retired: true }], botRoutines, threads: [] };
    return new ServerMode({ store: store as never, runtime: { isRunning: () => false, providerInfo: [] }, bots: { pause: { on } } as never, env: { HOME: "/nonexistent", PATH: "" }, version: "1", quit: () => {} }).nextWake();
  };
  assert.equal(says([]), undefined);
  assert.equal(says([routine({ nextAt: at + 9000 }), routine({ nextAt: at + 5000 })]), at + 5000);
  assert.equal(says([routine({ nextAt: at + 9000, waiting: { until: at + 99_000 } })]), at + 99_000);
  assert.equal(says([routine({ nextAt: at, when: { kind: "check" } }), routine({ nextAt: at, on: false }), routine({ nextAt: at, stopped: { by: "cap" } }), routine({ nextAt: at, botId: "b2" }), routine({ nextAt: at, botId: "b3" }), routine({ nextAt: at, when: { kind: "reset" } })]), undefined);
  assert.equal(says([routine({ nextAt: at })], true), undefined);
  // And the Mac keeps only a time.
  for (const x of ["9", -1, NaN, null]) assert.equal(cleanFacts({ nextWake: x })!.nextWake, undefined);
  assert.equal(cleanFacts({ nextWake: at })!.nextWake, at);
});

/* ---------------------------------------------------------------- what a second reviewer found */

const isMake = (c: { method: string; path: string }) => c.method === "POST" && c.path === "/v1/machines";

test("A turn that waits for the person's answer holds nothing: its computer sleeps, the question is still there to read, and the answer wakes it and gets there", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await r.made();
  const m = only(r);
  writeFileSync(join(r.f.liner, "busy"), "1");
  r.boxes.start();
  await until(() => m.leases.size, 10_000, "a lease while it runs");
  // It asks: still a turn that isn't done, and nothing runs.
  writeFileSync(join(r.f.liner, "waiting"), "");
  await until(() => !m.leases.size && !r.servers.connected(box(r).serverId!), 15_000, "the lease and the line let go");
  assert.equal(box(r).working, undefined);
  assert.equal(r.servers.list().servers[0].facts?.busy, 1, "a restart still counts it");
  r.api.idle(m);
  await until(() => box(r).stands === "asleep", 5000, "asleep");
  const d = await door(r, t);
  // The session that asks is a project's, not the bot's own chat: kept all the same.
  assert.equal((await d.rpc("thread.load", { id: "th_work" })).ok, true);
  assert.deepEqual(await d.rpc("question.answer", { id: "th_work", itemId: "q", answers: { a: "yes" } }), { ok: true, result: { answered: { a: "yes" } } });
  assert.equal(m.state, "running");
});

test("A server says how many of its turns really run, beside how many aren't done", () => {
  const threads = [{ id: "a", status: "running" }, { id: "b", status: "waiting" }, { id: "c", status: "idle" }];
  const store = { home: "/nonexistent", bots: [], botRoutines: [], threads };
  const s = new ServerMode({ store: store as never, runtime: { isRunning: (id: string) => id !== "c", providerInfo: [] }, bots: { pause: { on: false } } as never, env: { HOME: "/nonexistent", PATH: "" }, version: "1", quit: () => {} });
  assert.deepEqual([s.busy(), s.running(), s.facts().busy, s.facts().running], [2, 1, 2, 1]);
  assert.equal(cleanFacts({ busy: 2 })!.running, undefined);
});

test("A page left open through a night brings no line back, however often this Mac wakes for a moment", { timeout: 120_000 }, async (t) => {
  let off = 0;
  const r = await instaboxRig({ now: () => Date.now() + off, waits: { useMs: 5 * 60_000, lingerMs: 2 * 60_000 } });
  t.after(r.cleanup);
  await r.made();
  r.boxes.start();
  const server = box(r).serverId!;
  const d = await door(r, t);
  let on = true;
  t.after(() => void (on = false));
  let first = true;
  void (async () => {
    while (on) {
      const p = d.events(first);
      first = false;
      while (on && !p.ended) await wait(50);
      p.stop();
      await wait(100);
    }
  })();
  await until(() => r.servers.connected(server), 10_000, "the line");
  await wait(300);
  const ssh = r.sshCalls().length;
  const from = r.api.calls.length;
  for (let i = 0; i < 4; i++) {
    off += 20 * 60_000;
    await wait(1200);
    assert.ok(!r.servers.connected(server), `wake ${i + 1}`);
  }
  assert.equal(r.sshCalls().length, ssh);
  assert.deepEqual(uses(r, from), []);
  // Opened by the person, an awake one is reached.
  d.events(true);
  await until(() => r.servers.connected(server), 10_000, "the line, for the person");
});

test("A look that waits long for its answer isn't taken for a Mac that slept, and cuts no line in use", { timeout: 90_000 }, async (t) => {
  let off = 0;
  const r = await instaboxRig({ now: () => Date.now() + off, waits: { useMs: 600_000 } });
  t.after(r.cleanup);
  await r.made();
  r.boxes.start();
  await until(() => r.servers.connected(box(r).serverId!), 10_000, "the line");
  await wait(400);
  let cut = 0;
  const unlink = r.servers.unlink.bind(r.servers);
  (r.servers as { unlink: (id: string) => void }).unlink = (id) => (cut++, unlink(id));
  const from = r.api.calls.length;
  r.api.answer((c) => c.method === "GET" && /\/v1\/machines\/m_/.test(c.path), { late: 500 });
  await until(() => r.api.calls.slice(from).some((c) => /\/v1\/machines\/m_/.test(c.path)), 5000, "a look");
  // As time goes by for a Mac that is awake: a little at a time, not all of it at once.
  for (let i = 0; i < 14; i++) (off += 5000), await wait(25);
  await wait(1500);
  assert.equal(cut, 0);
});

test("A Mac that falls asleep in the middle of a look is known to have slept once that look is over", { timeout: 90_000 }, async (t) => {
  let off = 0;
  const r = await instaboxRig({ now: () => Date.now() + off, waits: { useMs: 2 * 3_600_000 } });
  t.after(r.cleanup);
  await r.made();
  r.boxes.start();
  await until(() => r.servers.connected(box(r).serverId!), 10_000, "the line");
  await wait(400);
  let cut = 0;
  const unlink = r.servers.unlink.bind(r.servers);
  (r.servers as { unlink: (id: string) => void }).unlink = (id) => (cut++, unlink(id));
  // Time enough for the next look to ask Instabox, whose answer is slow.
  const from = r.api.calls.length;
  r.api.answer((c) => c.method === "GET" && /\/v1\/machines\/m_/.test(c.path), { late: 500 });
  await until(() => r.api.calls.slice(from).some((c) => /\/v1\/machines\/m_/.test(c.path)), 5000, "a look");
  off += 20 * 60_000;
  await until(() => cut > 0, 5000, "the line from before the sleep to be let go");
});

test("An error of Instabox's own while it makes one says nothing of whether it was made: it is found, not made again and not lost", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  // Made, and answered with the 500 its description has; its key isn't remembered either, so a second try finds the name taken.
  r.api.answer(isMake, (c) => {
    const b = JSON.parse(c.body);
    const id = `m_${"z".repeat(26)}`;
    const m: Machine = { id, name: b.name, state: "running", vcpus: b.vcpus, memMiB: b.memMiB, autoSuspendAfterSeconds: null, metadata: b.metadata, cooldownUntil: null, leases: new Set(), createdAt: "" };
    r.api.machines.set(id, m);
    r.api.set(m, "running");
    return { status: 500, body: { error: { code: "internal", message: "x", requestId: "r", retryable: true, operationId: null } } };
  });
  const run = await r.made({ name: "cloud", size: "medium", staysOn: false });
  assert.equal(run.done, true, run.problem?.message);
  assert.deepEqual([r.api.machines.size, r.state().boxes.length, box(r).id, box(r).late], [1, 1, `m_${"z".repeat(26)}`, undefined]);
  // No room there says that none was made: the next press asks for a new one.
  r.api.answer(isMake, { status: 503, body: { error: { code: "no_capacity", message: "x", retryable: true } } });
  const none = await r.made({ name: "two", size: "medium", staysOn: false });
  assert.deepEqual([none.problem?.kind, none.problem?.maybe], ["busy", undefined]);
  assert.equal((await r.made({ name: "two", size: "medium", staysOn: false })).done, true);
  const keys = r.api.calls.filter(isMake).map((c) => c.headers["idempotency-key"]);
  assert.notEqual(keys.at(-1), keys.at(-2));
});

test("Stopped before Instabox answered, the run says one may still be made, and the one that turns up says so until it is seen", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  r.api.answer(isMake, { late: 700 });
  await r.boxes.make({ name: "cloud", size: "medium", staysOn: true });
  await until(() => r.api.calls.some(isMake), 5000, "the request");
  r.boxes.stopRun();
  assert.equal(r.state().run?.problem?.maybe, true);
  assert.match(r.state().run!.problem!.message, /may still be made/);
  r.boxes.putAway();
  await until(() => r.state().boxes.length, 5000, "it to turn up");
  assert.deepEqual([box(r).late, box(r).staysOn, box(r).setUp], [true, true, undefined]);
  // Also after the engine started again.
  r.again();
  assert.equal(box(r).late, true);
  r.boxes.seen({ id: box(r).id });
  assert.equal(box(r).late, undefined);
});

test("An older request's answer doesn't lose the newer one's: each that was asked for is found by its own mark", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig({ waits: { againMs: 300, lookMs: 100 } });
  t.after(r.cleanup);
  r.api.answer(isMake, { late: 2000 });
  await r.boxes.make({ name: "first", size: "medium", staysOn: false });
  await until(() => r.api.calls.some(isMake), 5000, "the first request");
  r.boxes.stopRun();
  for (let i = 0; i < 3; i++) r.api.answer(isMake, { drop: "after" });
  const made = r.made({ name: "second", size: "medium", staysOn: false });
  await until(() => r.api.calls.filter(isMake).length === 2, 5000, "the second request");
  // Nothing can be looked for meanwhile, so the first one is known by its answer alone.
  for (let i = 0; i < 12; i++) r.api.answer((c) => c.path.includes("metadata="), { status: 503, body: { error: { code: "internal", message: "x" } } });
  const second = await made;
  assert.deepEqual([second.problem?.kind, second.problem?.maybe], ["busy", true]);
  await until(() => r.state().boxes.some((b) => b.name === "first"), 5000, "the first one");
  assert.equal(r.state().boxes.length, 1);
  await until(async () => (await r.boxes.tick(), await wait(100), r.state().boxes.length === 2), 10_000, "the second one");
  assert.deepEqual(r.state().boxes.map((b) => [b.name, b.late]).sort(), [["first", true], ["second", true]]);
  assert.equal(r.api.machines.size, 2);
});

test("A computer deleted at Instabox with a bot on it: the person says what becomes of the bot, its copy here wakes, and the rest goes", { timeout: 90_000 }, async (t) => {
  let bots = 1;
  const r = await instaboxRig({ livesOn: () => bots });
  t.after(r.cleanup);
  await r.made();
  const { id, serverId } = box(r);
  const mac = r.mac;
  mac.write({ bots: { b1: { id: "b1", name: "Keel", epoch: 3, lives: { on: serverId!, name: "cloud", state: "gone", moveId: "mv" } } }, adopted: {} });
  const o = (r.servers as unknown as { o: Record<string, unknown> }).o;
  o.heldFor = () => (bots ? [{ id: "b1", name: "Keel" }] : []);
  o.epochOf = (b: string) => mac.bot(b)?.epoch;
  await assert.rejects(r.boxes.forget({ id }), /A bot lives on cloud/, "one that is there is refused as before");
  r.api.machines.delete(id);
  await r.boxes.asked({ fresh: true });
  assert.equal(box(r).stands, "gone");
  await assert.rejects(r.boxes.delete({ id, name: "cloud" }), /isn't in your Instabox account any more\. Forget it here/);
  await assert.rejects(r.boxes.forget({ id }), /Say first what becomes of Keel/);
  assert.equal(r.state().boxes.length, 1);
  await r.boxes.forget({ id, bots: { b1: "here" } });
  bots = 0;
  assert.equal(mac.bot("b1").lives, undefined);
  assert.ok(mac.bot("b1").epoch! > 4, "above any copy there");
  assert.deepEqual([r.state().boxes.length, r.servers.has(serverId!)], [0, false]);
  assert.ok(!existsSync(join(r.home, "instabox", "last", `${serverId}.json`)));
});

test("A computer with no bot on it any more, one of which this Mac has a backup, is forgotten once the person says what becomes of that one, and only by one press at a time", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await r.made();
  const { id, serverId } = box(r);
  const went: string[] = [];
  let left = [{ id: "b7", name: "Quill" }];
  r.servers.copies = { met: () => {}, list: () => [], backUp: async () => [], made: (s) => (s === serverId ? left : []), has: () => true, sure: async () => {}, wake: async (b) => (await new Promise((x) => setTimeout(x, 50)), went.push(b), (left = []), true), drop: () => {}, madeOn: () => serverId, forgot: () => {} };
  await assert.rejects(r.boxes.forget({ id }), /cloud doesn't have a bot any more that this Mac has a backup of|1 bot lives on cloud\. It can't be reached/);
  await assert.rejects(r.boxes.forget({ id, bots: {} }), /Say first what becomes of Quill/);
  assert.deepEqual([r.state().boxes.length, r.servers.has(serverId!)], [1, true]);
  const one = r.boxes.forget({ id, bots: { b7: "here" } });
  await assert.rejects(r.boxes.forget({ id, bots: { b7: "delete" } }), /cloud is being forgotten already|busy with something else/);
  await one;
  assert.deepEqual([went, r.state().boxes.length, r.servers.has(serverId!)], [["b7"], 0, false]);
});

test("A size isn't changed under a turn that froze as its computer went to sleep, or a session there that waits; and a key that may not is no fault of the plan", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await r.made();
  const id = box(r).id;
  writeFileSync(join(r.f.liner, "busy"), "1");
  await r.boxes.sleep({ id });
  await assert.rejects(r.boxes.size({ id, size: "large" }), /wasn't done when it went to sleep, and it would end\. Wake it/);
  assert.equal(r.api.of("PATCH", /./).length, 0);
  rmSync(join(r.f.liner, "busy"));
  await r.boxes.wake({ id });
  await until(() => r.servers.connected(box(r).serverId!), 10_000, "the line");
  r.setUnfinished(true);
  await assert.rejects(r.boxes.size({ id, size: "large" }), /Something works on cloud now/);
  r.setUnfinished(false);
  r.api.me.resizes = false;
  await assert.rejects(r.boxes.size({ id, size: "large" }), /^Error: Instabox didn't let this key change the size\. Change it on its page\.$/);
  assert.equal(box(r).size, "medium");
});

test("What waits for a computer that couldn't be woken is tried again after a pause, not at each look, and not before Instabox says", { timeout: 90_000 }, async (t) => {
  let off = 0;
  const r = await instaboxRig({ now: () => Date.now() + off });
  t.after(r.cleanup);
  await asleep(r);
  const isResume = (c: { path: string }) => /\/resume$/.test(c.path);
  const no = { status: 503, body: { error: { code: "no_capacity", message: "", retryable: true, retryAfterSeconds: 200 } } };
  for (let i = 0; i < 50; i++) r.api.answer(isResume, no);
  const tries = () => r.api.calls.filter(isResume).length;
  await r.computers.startFor({ computerId: r.computers.list()[0].id, message: "x", title: "x", folder: "f" });
  await until(() => tries() === 1, 5000, "the first try");
  await wait(1500);
  assert.equal(tries(), 1);
  // A minute on it is still too early: Instabox said 200 seconds. Under a Mac's sleep, so that no line is cut.
  for (let i = 0; i < 3; i++) (off += 40_000), await wait(300);
  assert.equal(tries(), 1);
  off += 50_000;
  await wait(200);
  off += 50_000;
  await until(() => tries() === 2, 5000, "the second try");
  await wait(500);
  assert.equal(tries(), 2);
  // Pressed by the person, it goes at once.
  await assert.rejects(r.boxes.wake({ id: box(r).id }), /busy now/);
  assert.equal(tries(), 3);
});

test("Changes that take their time there are waited for, and one that fails there is said and leaves what is true in the list", { timeout: 150_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  r.api.pace.ms = 600;
  r.api.pace.fails = { code: "no_capacity", message: "no room", retryAfterSeconds: 60 };
  const none = await r.made();
  assert.deepEqual([none.problem?.kind, none.problem?.boxId, r.state().boxes.length], ["busy", undefined, 0]);
  const run = await r.made();
  assert.equal(run.done, true, run.problem?.message);
  const id = box(r).id;
  const slept = r.boxes.sleep({ id });
  await until(() => box(r).stands === "sleeping", 2000, "it to say so");
  assert.equal((await slept).stands, "asleep");
  r.api.pace.fails = { code: "internal", message: "x" };
  await assert.rejects(r.boxes.wake({ id }), /busy now/);
  assert.equal(box(r).stands, "asleep");
  const woke = r.boxes.wake({ id });
  await until(() => box(r).stands === "waking", 2000, "it to say so");
  assert.equal((await woke).stands, "awake");
  assert.equal((await r.boxes.size({ id, size: "small" })).size, "small");
  assert.equal(await r.boxes.delete({ id, name: "cloud" }), null);
  assert.equal(r.api.machines.size, 0);
});

test("A bot made there a moment before its computer paused still stops a delete", { timeout: 90_000 }, async (t) => {
  // As in the app, where a line asks once a minute.
  const r = await instaboxRig({ pingMs: 60_000 });
  t.after(r.cleanup);
  await r.made();
  const d = await door(r, t);
  const { id, serverId } = box(r);
  assert.equal((await d.rpc("bots.create", { name: "Quill" })).ok, true);
  await until(() => r.servers.list().servers[0].bots?.length === 1, 5000, "it to be known at once");
  await assert.rejects(r.boxes.delete({ id, name: "cloud" }), /A bot lives on cloud/);
  // Where the list couldn't be read again before it paused, that one may have been made is remembered.
  r.servers.list().servers.length = 0;
  (r.servers as unknown as { saved: { servers: { bots: unknown[] }[] } }).saved.servers[0].bots = [];
  const bots = r.servers.bots.bind(r.servers);
  (r.servers as { bots: unknown }).bots = async () => Promise.reject(new Error("gone"));
  await d.rpc("bots.pickModel", { threadId: "th_bot", item: "it_1", pick: { agent: "@claude:claude-opus-5-5" } });
  await wait(200);
  r.api.idle(only(r));
  await r.boxes.asked({ fresh: true });
  await assert.rejects(r.boxes.delete({ id, name: "cloud" }), /may have been made on cloud/);
  await assert.rejects(r.boxes.forget({ id }), /may have been made on cloud/);
  (r.servers as { bots: unknown }).bots = bots;
  // The pick on a bot's card is a press of the person's, so it wakes the computer as a message does.
  assert.equal((await d.rpc("bots.pickModel", { threadId: "th_bot", item: "it_1", pick: { agent: "@claude:claude-opus-5-5" } })).ok, true);
  await until(() => r.servers.connected(serverId!), 10_000, "the line");
  await assert.rejects(r.boxes.delete({ id, name: "cloud" }), /A bot lives on cloud/);
});

test("Out of credits is said of a plan that pays, free hours of one that doesn't", () => {
  const body = { error: { code: "credit_exhausted", message: "x" } };
  assert.match(errorOf(402, body, { paid: true }).message, /out of credits/);
  assert.match(errorOf(402, body).message, /free hours/);
  assert.equal(errorOf(500, { error: { code: "internal", message: "x" } }).unclear, true);
  for (const code of ["no_capacity", "host_unavailable", "queue_expired"]) assert.equal(errorOf(503, { error: { code, message: "x" } }).unclear, false, code);
  assert.doesNotMatch(errorOf(400, { error: { code: "bad_request", message: "a\u202eb\u200bc" } }).message, /[\u202e\u200b]/);
});

/* ---------------------------------------------------------------- what the last review found */

test("After an outage longer than its line is kept, a computer that still works is heard from again, one that went to sleep meanwhile is left asleep, and one that is done holds nothing", { timeout: 150_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  await r.made();
  const m = only(r);
  const { computerId, serverId } = box(r);
  r.setWorking(true);
  r.boxes.start();
  await until(() => m.leases.size && r.environments.heardFrom(computerId!), 15_000, "it to be heard at work");
  /** No internet: no answer of Instabox's, and the lines broken, for longer than a line is kept after work. */
  const outage = async (meanwhile: () => void) => {
    r.api.away = true;
    for (const [x, id] of [[r.environments, computerId], [r.servers, serverId]] as const) (x as unknown as { links: Map<string, { child?: { kill(s: string): void } }> }).links.get(id!)?.child?.kill("SIGKILL");
    await wait(2500);
    assert.ok(!r.environments.heardFrom(computerId!));
    meanwhile();
    m.leases.clear();
    r.api.away = false;
  };
  await outage(() => {});
  await until(() => m.leases.size && r.environments.heardFrom(computerId!) && r.servers.connected(serverId!), 15_000, "it to be heard again, and held");
  // The work ended while nothing was heard: heard from once, then let go of for good.
  await outage(() => r.setWorking(false));
  await until(() => r.servers.connected(serverId!), 15_000, "one more word of it");
  await until(() => !r.servers.connected(serverId!), 15_000, "it to be let go of");
  const ssh = r.sshCalls().length;
  await wait(2000);
  assert.equal(r.sshCalls().length, ssh);
  assert.equal(m.leases.size, 0);
  // It paused by itself while it was out of reach. A bot's turn this time: the server's line is back at once, the headless's own tries are far apart by now.
  writeFileSync(join(r.f.liner, "busy"), "1");
  await r.boxes.wake({ id: m.id });
  await until(() => m.leases.size, 15_000, "at work again");
  const from = r.api.calls.length;
  await outage(() => r.api.idle(m));
  await until(() => box(r).stands === "asleep", 10_000, "it to read as asleep");
  await wait(1500);
  assert.deepEqual(r.api.woken, []);
  assert.deepEqual(uses(r, from).filter((c) => !c.startsWith("PUT")), []);
  assert.equal(m.state, "suspended");
});

test("After an outage a computer that runs and takes no line is tried for as long as after work, and then left to sleep", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig({ waits: { upMs: 300 } });
  t.after(r.cleanup);
  await r.made();
  const { computerId } = box(r);
  r.setWorking(true);
  r.boxes.start();
  await until(() => only(r).leases.size && r.environments.heardFrom(computerId!), 15_000, "it at work");
  writeFileSync(join(r.f.bin, "ssh"), "#!/bin/sh\nexit 255\n", { mode: 0o755 });
  for (const [x, id] of [[r.environments, computerId], [r.servers, box(r).serverId]] as const) (x as unknown as { links: Map<string, { child?: { kill(s: string): void } }> }).links.get(id!)?.child?.kill("SIGKILL");
  await wait(6000);
  const from = r.api.calls.length;
  await wait(2500);
  assert.deepEqual(uses(r, from), [], "nothing uses it any more");
});

test("Another account's key says nothing of whether a computer was deleted: it reads as that account's, its bots get no second copy here, and it is back with its own key", { timeout: 120_000 }, async (t) => {
  let bots = 1;
  const r = await instaboxRig({ livesOn: () => bots });
  t.after(r.cleanup);
  await r.made();
  const { id } = box(r);
  const m = only(r);
  await r.boxes.key({ key: OTHER_KEY });
  await r.boxes.asked({ fresh: true });
  assert.equal(box(r).stands, "elsewhere");
  assert.equal(box(r).why, "It belongs to another Instabox account. Connect that one again to use it.");
  for (const press of [() => r.boxes.forget({ id }), () => r.boxes.forget({ id, bots: { b1: "here" } }), () => r.boxes.delete({ id, name: "cloud" }), () => r.boxes.wake({ id }), () => r.boxes.sleep({ id }), () => r.boxes.size({ id, size: "small" }), () => r.boxes.staysOn({ id, on: true }), () => r.boxes.terminal({ id })]) await assert.rejects(press(), /cloud belongs to another Instabox account\. Connect that one again first/);
  assert.equal(r.state().boxes.length, 1);
  // The engine started again knows it still, and one made meanwhile is the other account's.
  r.again();
  assert.equal(box(r).stands, "elsewhere");
  await r.boxes.key({ key: KEY });
  await r.boxes.asked({ fresh: true });
  assert.equal(box(r).stands, "awake");
  // Deleted there, by its own account's word: read so by that key, and not settled by the other's.
  r.api.machines.delete(id);
  await r.boxes.asked({ fresh: true });
  assert.equal(box(r).stands, "gone");
  await r.boxes.key({ key: OTHER_KEY });
  await assert.rejects(r.boxes.forget({ id, bots: { b1: "here" } }), /belongs to another Instabox account/);
  // With nobody living there it can be taken off the list from any account.
  bots = 0;
  assert.equal(await r.boxes.forget({ id }), null);
  assert.equal(r.state().boxes.length, 0);
  assert.ok(m);
});
