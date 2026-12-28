/*
  The way in through the person's own Tailscale, as the door on their server turns it on (engine/src/phone/door.ts with tunnel.ts), with a
  stand-in for Tailscale: it is never the real one, and nothing goes out. What serves something of theirs already is left as it is, and
  what is missing is said with the line that mends it.
  Run with `node --test engine/test/phone-tailscale.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fake, fakeTailscale, hit, HOST, phoneRig, tick, until } from "./phone-rig.ts";

fake();
const withTs = async (o: Parameters<typeof fakeTailscale>[0] = {}) => {
  const ts = fakeTailscale(o);
  return { ts, r: await phoneRig({ options: { tunnel: ts.deps } }) };
};

type Serving = { Web?: Record<string, { Handlers: Record<string, { Proxy?: string; Path?: string }> }>; TCP?: Record<number, { TCPForward?: string }>; AllowFunnel?: Record<string, boolean> };
const AT = "main.tail1234.ts.net:443";
/** What Tailscale serves on :443 by now, by path. */
const served = (ts: ReturnType<typeof fakeTailscale>) => Object.fromEntries(Object.entries((ts.set.serving as Serving | undefined)?.Web?.[AT]?.Handlers ?? {}).map(([path, h]) => [path, h.Proxy ?? h.Path]));
const changes = (ts: ReturnType<typeof fakeTailscale>) => ts.ran.filter((x) => /--bg|off$/.test(x));
/** The engine dies here and now: nothing of its stop runs, and its listener goes with it. */
const dies = async (d: unknown) => {
  const x = d as { shut: () => Promise<void>; stopped: boolean; timer?: NodeJS.Timeout; again?: NodeJS.Timeout };
  await x.shut();
  x.stopped = true;
  clearTimeout(x.timer);
  clearTimeout(x.again);
};

test("Funnel leads to the door's own port, comes back after a restart, and goes with the last phone", async () => {
  const { ts, r } = await withTs();
  assert.deepEqual(await r.door.tailscale({ on: true }), { url: "https://main.tail1234.ts.net" });
  assert.deepEqual(served(ts), { "/": `http://127.0.0.1:${r.port}` });
  const ran = changes(ts).length;
  await r.door.tailscale({ on: true });
  assert.equal(changes(ts).length, ran, "asked again it is up already");
  await r.door.open({ hosts: ["main.tail1234.ts.net", HOST] });
  await r.pair();
  const { port } = r;
  await r.stop();
  assert.deepEqual(served(ts), {}, "nothing leads to an engine that isn't there");
  const door = r.make();
  await door.start();
  await until(() => served(ts)["/"] === `http://127.0.0.1:${port}`, "Funnel to come back");
  await tick(20);
  await door.remove({ id: door.state().phones[0].id });
  assert.deepEqual(served(ts), {});
  assert.equal(door.state().open, false);
  await door.stop();
});

test("A Funnel or a service of the person's own on that address is left alone", async () => {
  for (const serving of [{ Web: { [AT]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3000" } } } } }, { TCP: { 443: { TCPForward: "127.0.0.1:5432" } } }, { Web: { [AT]: { Handlers: { "/": { Path: "/srv/www" } } } } }, { Web: { [AT]: { Handlers: { "/blog": { Proxy: "http://127.0.0.1:3000" } } } } }] satisfies Serving[]) {
    const { ts, r } = await withTs({ serving });
    assert.deepEqual(await r.door.tailscale({ on: true }), { no: "taken" });
    await r.door.close();
    await r.stop();
    assert.deepEqual(changes(ts), [], "nothing was started or ended");
    assert.deepEqual(ts.set.serving, serving);
  }
});

test("What the person serves beside the door stays as the last phone goes", async () => {
  const { ts, r } = await withTs();
  await r.door.tailscale({ on: true });
  await r.door.open({ hosts: [HOST] });
  await r.pair();
  (ts.set.serving as Serving).Web![AT].Handlers["/blog"] = { Proxy: "http://127.0.0.1:3000" };
  // And over a restart, which puts ours back beside it.
  await r.stop();
  assert.deepEqual(served(ts), { "/blog": "http://127.0.0.1:3000" });
  (ts.set.serving as Serving).Web![AT].Handlers["/"] = { Proxy: `http://127.0.0.1:${(r.door as unknown as { data: { port: number } }).data.port}` };
  const door = r.make();
  await door.start();
  await until(() => changes(ts).filter((x) => x.includes("--bg")).length === 2, "ours to come back");
  await tick(20);
  await door.close();
  assert.deepEqual(served(ts), { "/blog": "http://127.0.0.1:3000" });
  assert.equal(changes(ts).some((x) => x === "funnel --https=443 off"), false, "that would end theirs too");
  await door.stop();
});

test("An engine that died while a phone was being added leaves nothing open to all: the next one takes it down", async () => {
  const { ts, r } = await withTs();
  await r.door.open({ hosts: [] });
  await r.door.tailscale({ on: true });
  await r.door.open({ hosts: ["main.tail1234.ts.net"] });
  r.door.code();
  await dies(r.door);
  assert.ok(served(ts)["/"]);
  const door = r.make();
  await door.start();
  assert.deepEqual(served(ts), {});
  assert.deepEqual(door.state(), { open: false, phones: [] });
  assert.doesNotMatch(readFileSync(join(r.e.home, "phone", "door.json"), "utf8"), /funnel|tail1234/);
  const ran = ts.ran.length;
  await door.stop();
  // Where nobody ever asked for Tailscale it isn't even looked at.
  const again = r.make();
  await again.start();
  await again.stop();
  assert.equal(ts.ran.length, ran);
});

test("An engine that died just as Tailscale did what it was asked finds that as it starts again", async () => {
  const ts = fakeTailscale();
  const { run } = ts.deps;
  // Funnel is up, and its answer never comes.
  ts.deps.run = async (c, a, ms) => (a[1] === "--bg" ? (await run(c, a, ms), new Promise(() => {})) : run(c, a, ms));
  const r = await phoneRig({ options: { tunnel: ts.deps } });
  void r.door.tailscale({ on: true });
  await until(() => Boolean(served(ts)["/"]), "Funnel to be up");
  await dies(r.door);
  ts.deps.run = run;
  const door = r.make();
  await door.start();
  assert.deepEqual(served(ts), {});
  await door.stop();
});

test("Where Tailscale isn't ready as the engine starts, it is put up or taken down once it is", async () => {
  const waits = { gatherMs: 15, againMs: 30 };
  for (const left of [true, false]) {
    const ts = fakeTailscale();
    const r = await phoneRig({ options: { tunnel: ts.deps, waits } });
    await r.door.tailscale({ on: true });
    await r.door.open({ hosts: [HOST] });
    await r.pair();
    const { port } = r;
    await dies(r.door);
    ts.set.running = false;
    const door = r.make();
    await door.start();
    await tick(50);
    assert.equal(door.state().open, true);
    if (!left) await door.close();
    assert.equal(changes(ts).length, 1, "nothing could be done yet");
    // It signs in, and serves again what it was told before.
    ts.set.running = true;
    assert.ok(served(ts)["/"]);
    if (left) await until(() => changes(ts).filter((x) => x.includes(`--bg ${port}`)).length === 2, "it to be put up again");
    else await until(() => !served(ts)["/"], "it to be taken down");
    await door.stop();
    assert.deepEqual(served(ts), {});
  }
});

test("An off that didn't work is tried again, by the next engine too, and never on what isn't ours", async () => {
  const ts = fakeTailscale();
  const r = await phoneRig({ options: { tunnel: ts.deps, waits: { gatherMs: 15, againMs: 25 } } });
  await r.door.tailscale({ on: true });
  await r.door.open({ hosts: [HOST] });
  await r.pair();
  ts.set.offFails = true;
  await r.door.close();
  assert.ok(served(ts)["/"], "Tailscale said no");
  await until(() => changes(ts).filter((x) => x.endsWith("off")).length >= 3, "a few tries");
  await r.stop();
  ts.set.offFails = false;
  const door = r.make();
  await door.start();
  assert.deepEqual(served(ts), {});
  await door.stop();
  // By now it is somebody else's: the mark says ours may be there, and it isn't.
  ts.set.offFails = true;
  const other = r.make();
  await other.tailscale({ on: true });
  await other.close();
  await dies(other);
  ts.set.offFails = false;
  ts.set.serving = { Web: { [AT]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3000" } } } } } satisfies Serving;
  const ran = changes(ts).length;
  const last = r.make();
  await last.start();
  assert.equal(changes(ts).length, ran);
  assert.deepEqual(served(ts), { "/": "http://127.0.0.1:3000" });
  await last.stop();
});

test("A Funnel of its own that an engine which died left behind on another port is put right", async () => {
  const { r } = await withTs();
  await r.pair();
  const old = r.port;
  await r.stop();
  const ts = fakeTailscale({ serving: { Web: { [AT]: { Handlers: { "/": { Proxy: `http://127.0.0.1:${old}` } } } }, AllowFunnel: { [AT]: true } } });
  // That port is somebody else's by now.
  const { createServer } = await import("node:http");
  const other = createServer((_q, s) => void s.end());
  await new Promise<void>((ok) => other.listen(old, "127.0.0.1", ok));
  const door = r.make({ tunnel: ts.deps });
  await door.start();
  assert.notEqual(door.state().port, old);
  assert.equal((await door.tailscale({ on: true })).no, undefined);
  assert.deepEqual(served(ts), { "/": `http://127.0.0.1:${door.state().port}` });
  await door.stop();
  other.close();
});

test("Each thing that is missing there is said in one word, and nothing of what Tailscale wrote", async () => {
  const cases: [Parameters<typeof fakeTailscale>[0], string][] = [
    [{ missing: true }, "missing"],
    [{ running: false }, "out"],
    [{ self: { CapMap: {}, ID: "abc" } }, "tailnet"],
    [{ funnel: { code: 1, stderr: "sending serve config: Access denied: serve config denied\n\nUse 'sudo tailscale funnel --bg 1' or 'tailscale up --operator=$USER' to not require root." } }, "operator"],
    [{ funnel: { code: 1, stderr: "the engine is on fire" } }, "failed"],
  ];
  for (const [o, no] of cases) {
    const { r } = await withTs(o);
    assert.deepEqual(await r.door.tailscale({ on: true }), { no });
    await r.door.close();
    await r.stop();
  }
});

test("Switched off by the Mac it goes, and the phones that are there stay added", async () => {
  const { ts, r } = await withTs();
  await r.door.tailscale({ on: true });
  await r.door.open({ hosts: [HOST] });
  await r.pair();
  assert.deepEqual(await r.door.tailscale({ on: false }), {});
  assert.deepEqual(served(ts), {});
  assert.equal(r.door.state().phones.length, 1);
  await r.stop();
});

test("A phone is added without a wait, though Tailscale takes its time over what it was asked before", async () => {
  const ts = fakeTailscale();
  const { run } = ts.deps;
  ts.deps.run = async (c, a, ms) => (a[0] === "status" ? (await tick(1500), run(c, a, ms)) : run(c, a, ms));
  const r = await phoneRig({ options: { tunnel: ts.deps } });
  void r.door.tailscale({ on: true });
  await tick(50);
  const began = Date.now();
  await r.door.open({ hosts: [HOST] });
  await r.pair();
  assert.ok(Date.now() - began < 700, `${Date.now() - began} ms`);
  await r.stop();
});

test("A phone taken away is out at once, though Tailscale takes its time over what it was asked before", async () => {
  const ts = fakeTailscale();
  const { run } = ts.deps;
  ts.deps.run = async (c, a, ms) => (a[1] === "--bg" ? (await tick(2500), run(c, a, ms)) : run(c, a, ms));
  const r = await phoneRig({ options: { tunnel: ts.deps } });
  const cookie = await r.pair();
  const other = await r.pair("iPad");
  const h = await r.hear(cookie, 0);
  void r.door.tailscale({ on: true });
  await tick(50);
  const began = Date.now();
  const gone = r.door.remove({ id: r.door.state().phones[0].id });
  assert.equal((await r.hit("GET", "/p/state", { cookie })).status, 401);
  assert.ok(Date.now() - began < 1000, `${Date.now() - began} ms`);
  await until(() => h.ended(), "what it hears to end");
  assert.deepEqual((await gone).phones.map((p) => p.name), ["iPad"]);
  const { port } = r;
  const shut = r.door.close();
  await until(() => !r.door.state().open, "the door to shut");
  assert.ok(Date.now() - began < 1500, "which waits for nothing of Tailscale's");
  await assert.rejects(hit(port, "GET", "/p/state", { cookie: other }), /ECONNREFUSED/);
  assert.deepEqual((await shut).phones, []);
  await until(() => !r.door.state().open && !served(ts)["/"], "the rest to be done in its turn", 1000);
  await r.stop();
});
