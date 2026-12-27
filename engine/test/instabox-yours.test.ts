/*
  A computer the person has at Instabox already, made on its own page (engine/src/instabox/boxes.ts readOthers and takeIn): it is listed, which
  wakes nothing, and taken in by their press alone, with nothing made and nothing of its own changed. Against the stand-ins of
  instabox-fake.ts; nothing here reaches the real service. Run with `node --test engine/test/instabox-yours.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { otherOf } from "../src/instabox/boxes.ts";
import { errorOf } from "../src/instabox/client.ts";
import { instaboxRig, KEY, OTHER_KEY, SAME_KEY, secondMac, type Machine } from "./instabox-fake.ts";
import { until } from "./servers-fake.ts";

type Rig = Awaited<ReturnType<typeof instaboxRig>>;
const box = (r: Rig) => r.state().boxes[0];
const names = (r: Rig) => r.state().others.map((o) => o.name);
/** Changes asked of Instabox since `from`, a certificate and a lease too: everything but a read. */
const changes = (r: Rig, from = 0) => r.api.calls.slice(from).filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path.replace(/m_[a-z]+/, "…")}`);
const over = (r: Rig) => until(() => ((x) => (x?.done || x?.problem ? x : undefined))(r.state().run), 60_000, "the run to end");
/** Taken in by a press, to its end. */
const used = async (r: Rig, m: Machine) => (await r.boxes.takeIn({ id: m.id }), over(r));

test("A computer made on Instabox's own page is listed without being woken, and with a full plan it is added by a press: woken, set up, nothing made and nothing of its own changed", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig({ tier: "free" });
  t.after(r.cleanup);
  // As its page made it: a size and an idle time that aren't ours, paused by the person themselves.
  const m = r.api.there({ name: "brave-otter-4821", state: "suspended", vcpus: 6, memMiB: 12_288, autoSuspendAfterSeconds: 600, metadata: { mine: "yes" } });
  writeFileSync(join(r.f.remoteHome, "notes.txt"), "mine");
  const s = await r.boxes.asked({ fresh: true });
  assert.deepEqual(s.others, [{ id: m.id, name: "brave-otter-4821", spec: { vcpus: 6, memMiB: 12_288 }, stands: "asleep", staysOn: false }]);
  assert.deepEqual([s.account!.max, s.account!.have, s.boxes.length], [1, 1, 0]);
  // Looked at again and again, it stays asleep and nothing of it is touched.
  r.boxes.start();
  await wait(600);
  await r.boxes.asked({ fresh: true });
  assert.deepEqual(changes(r), []);
  assert.equal(m.state, "suspended");

  const first = await r.boxes.takeIn({ id: m.id });
  assert.equal(first.there, true);
  assert.equal(first.boxId, m.id);
  const run = await over(r);
  assert.equal(run.done, true, run.problem?.message);
  assert.deepEqual(run.steps.map((x) => x.state), ["done", "done", "done", "done"]);
  assert.equal(run.steps[0].fact, "6 cores · 12 GB");
  const b = box(r);
  assert.deepEqual([b.name, b.spec, b.size, b.idle, b.yours, b.setUp, b.stands], ["brave-otter-4821", { vcpus: 6, memMiB: 12_288 }, undefined, 600, true, true, "awake"]);
  assert.deepEqual(r.state().others, []);
  // It is where sessions run and where bots live, as any other.
  assert.equal(r.servers.list().servers[0].id, b.serverId);
  assert.equal(r.computers.list()[0].id, b.computerId);
  // Woken by the press, once; not made, not resized, its idle time not set, nothing of it deleted.
  assert.equal(r.api.of("POST", /\/resume$/).length, 1);
  assert.deepEqual([...new Set(changes(r))].filter((c) => !/connections|activity-leases|resume/.test(c)), []);
  assert.deepEqual([m.vcpus, m.memMiB, m.autoSuspendAfterSeconds, m.metadata], [6, 12_288, 600, { mine: "yes" }]);
  assert.equal(readFileSync(join(r.f.remoteHome, "notes.txt"), "utf8"), "mine");
  // The next start of the engine still has it, with its own size.
  r.again();
  assert.deepEqual([box(r).spec, box(r).size, box(r).idle, box(r).yours, box(r).setUp], [{ vcpus: 6, memMiB: 12_288 }, undefined, 600, true, true]);
});

test("Every page of the account's computers is read, newest first, without the ones nothing here can use", { timeout: 60_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  r.api.me.page = 2;
  for (const name of ["one", "two", "three", "four", "five"]) r.api.there({ name });
  r.api.there({ name: "a-mac", more: { template: { id: "macos", version: "1", digest: "" } } });
  r.api.there({ name: "leased", more: { lease: { id: 1 } } });
  r.api.there({ name: "a-pc", more: { template: { id: "windows", version: "1", digest: "" } } });
  r.api.there({ name: "a-job", more: { ciJob: { repo: "ana/app" } } });
  r.api.there({ name: "going", state: "deleting" });
  r.api.there({ name: "someone-elses", org: "org_2" });
  // One of another workspace of theirs that the same key happens to list, and one whose answer is no answer.
  r.api.there({ name: "other-space", more: { orgId: "org_9" } });
  r.api.there({ name: "odd", more: { spec: { vcpus: "4", memMiB: 8192 } } });
  await r.boxes.asked({ fresh: true });
  assert.deepEqual(names(r), ["five", "four", "three", "two", "one"]);
  assert.equal(r.api.of("GET", /^\/v1\/machines\?/).length, 6);
  // One page that doesn't come changes nothing that was known.
  r.api.answer((c) => /cursor=2/.test(c.path), { status: 500, body: {} });
  await r.boxes.asked({ fresh: true });
  assert.deepEqual(names(r), ["five", "four", "three", "two", "one"]);
  // A list that goes on for ever is read up to a bound.
  const from = r.api.calls.length;
  for (let i = 0; i < 10; i++) r.api.answer((c) => /^\/v1\/machines\?/.test(c.path), { body: { machines: [], nextCursor: `c${i}` } });
  await r.boxes.asked({ fresh: true });
  assert.equal(r.api.calls.slice(from).filter((c) => /^\/v1\/machines\?/.test(c.path)).length, 10);
  // Another account sees its own, and none is shown with none connected.
  await r.boxes.key({ key: OTHER_KEY });
  assert.deepEqual(names(r), ["someone-elses"]);
  await r.boxes.key({ key: null });
  assert.deepEqual(names(r), []);
  await r.boxes.key({ key: KEY });
  assert.equal(names(r).length, 5);
});

test("One of the account's list is taken apart part by part, and what isn't as it should be is no computer", () => {
  const good = { id: `m_${"a".repeat(26)}`, orgId: "org_1", name: "mine", state: "running", spec: { vcpus: 4, memMiB: 8192 }, template: { id: "omarchy" }, metadata: {} };
  assert.equal(otherOf(good, "org_1")?.name, "mine");
  for (const bad of [null, [], "x", { ...good, id: "m_../../x" }, { ...good, state: "asleep" }, { ...good, spec: null }, { ...good, spec: { vcpus: -1, memMiB: 8192 } }, { ...good, state: "deleted" }, { ...good, queue: { pool: "mac" } }]) assert.equal(otherOf(bad, "org_1"), undefined, JSON.stringify(bad));
  assert.equal(otherOf(good, "org_2"), undefined);
  // A name with anything in it that no name there has is never shown: its id is.
  assert.equal(otherOf({ ...good, name: "a\u202eb; rm" }, "org_1")?.name, good.id);
});

test("One that can't be used is refused with why in plain words, before anything changes here or there", { timeout: 60_000 }, async (t) => {
  const r = await instaboxRig({ tier: "free" });
  t.after(r.cleanup);
  const inAnHour = new Date(Date.now() + 3_600_000).toISOString();
  const rests = r.api.there({ name: "tired", state: "suspended", cooldownUntil: inAnHour });
  const locked = r.api.there({ name: "locked", state: "suspended", cooldownUntil: inAnHour, cooldownReason: "abuse_cpu" });
  const broken = r.api.there({ name: "broken", state: "error" });
  const job = r.api.there({ name: "job", more: { ciJob: {} } });
  const mac = r.api.there({ name: "mac", more: { template: { id: "macos" } } });
  const far = r.api.there({ name: "far", more: { orgId: "org_9" } });
  const s = await r.boxes.asked({ fresh: true });
  // Said in the list too, with until when.
  const by = (n: string) => s.others.find((o) => o.name === n)!;
  assert.deepEqual([by("tired").why, by("tired").until], ["It ran as long as the free plan lets it, so it rests for a while.", Date.parse(inAnHour)]);
  assert.match(by("locked").why!, /locked this computer after a check of its own/);
  assert.match(by("broken").why!, /something is wrong with it/);
  await assert.rejects(r.boxes.takeIn({ id: rests.id }), /rests for a while/);
  await assert.rejects(r.boxes.takeIn({ id: locked.id }), /has locked this computer/);
  await assert.rejects(r.boxes.takeIn({ id: broken.id }), /something is wrong/);
  await assert.rejects(r.boxes.takeIn({ id: job.id }), /runs a job for GitHub/);
  await assert.rejects(r.boxes.takeIn({ id: mac.id }), /doesn't run Linux/);
  await assert.rejects(r.boxes.takeIn({ id: far.id }), /^Error: far is in another Instabox workspace\. Connect with a key of that one to use it\.$/);
  await assert.rejects(r.boxes.takeIn({ id: "m_../me" }), /isn't in your Instabox account any more/);
  // Deleted there a moment ago: it goes from the list as well.
  r.api.machines.delete(broken.id);
  await assert.rejects(r.boxes.takeIn({ id: broken.id }), /isn't in your Instabox account any more/);
  assert.ok(!names(r).includes("broken"));
  assert.deepEqual(r.state().boxes, []);
  assert.equal(r.state().run, undefined);
  assert.deepEqual(changes(r), []);
  await r.boxes.key({ key: null });
  await assert.rejects(r.boxes.takeIn({ id: rests.id }), /Connect Instabox first/);
});

test("With a key that may only read, one that is awake or asleep says so by the key, and is gone on with once a better key is there", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const awake = r.api.there({ name: "awake" });
  const asleep = r.api.there({ name: "asleep", state: "suspended" });
  r.api.me.readOnly = true;
  await r.boxes.asked({ fresh: true });
  assert.deepEqual(names(r), ["asleep", "awake"]);
  for (const m of [awake, asleep]) {
    const run = await used(r, m);
    assert.equal(run.problem?.kind, "account");
    assert.match(run.problem!.message, /^This key isn't allowed to do that\./);
    assert.equal(run.problem!.boxId, m.id);
  }
  r.api.me.readOnly = false;
  const run = await used(r, asleep);
  assert.equal(run.done, true, run.problem?.message);
  assert.equal(r.api.machines.size, 2);
});

test("A key that isn't good any more stops it at once with the way to connect again, and nothing is taken into the list", { timeout: 60_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const m = r.api.there({ name: "mine", state: "suspended" });
  await r.boxes.asked({ fresh: true });
  r.api.answer((c) => c.path === `/v1/machines/${m.id}`, { status: 401, body: { error: { code: "invalid_key" } } });
  const run = await r.boxes.takeIn({ id: m.id });
  assert.deepEqual([run.name, run.there, run.boxId, run.problem?.kind], ["mine", true, undefined, "account"]);
  assert.match(run.problem!.message, /^Instabox doesn't take this key\./);
  assert.equal(r.state().run?.id, run.id);
  assert.deepEqual([r.state().boxes, names(r), changes(r)], [[], ["mine"], []]);
  // No answer at all is only said: there is nothing to connect.
  r.api.away = true;
  await assert.rejects(r.boxes.takeIn({ id: m.id }), /can't be reached now/);
  r.api.away = false;
});

test("One whose set-up stops stays in the list to go on with, and forgotten it is among those that can be added again", { timeout: 150_000 }, async (t) => {
  const r = await instaboxRig({ tier: "free" });
  t.after(r.cleanup);
  const m = r.api.there({ name: "mine" });
  // Two presses are one run, and meanwhile no other one starts.
  const [a, b] = await Promise.all([r.boxes.takeIn({ id: m.id }), r.boxes.takeIn({ id: m.id })]);
  assert.equal(a.id, b.id);
  const second = r.api.there({ name: "second" });
  await assert.rejects(r.boxes.takeIn({ id: second.id }), /Another one is being made now/);
  await until(() => r.state().run?.steps[1].state === "working", 20_000, "the install");
  r.boxes.stopRun();
  assert.equal(r.state().run?.problem?.boxId, m.id);
  assert.deepEqual([box(r).name, box(r).setUp], ["mine", undefined]);
  // Taken off again: nothing was deleted there, and it can be added at once, without another look.
  await wait(300);
  await r.boxes.forget({ id: m.id });
  assert.deepEqual(r.state().boxes, []);
  assert.equal(r.state().others[0].id, m.id);
  assert.equal(r.api.of("DELETE", /^\/v1\/machines\/m_[a-z]+$/).length, 0);
  r.api.machines.delete(second.id);
  const again = await used(r, m);
  assert.equal(again.done, true, again.problem?.message);
  // Set up, forgotten and added once more: what of Liner Code is there already is used.
  await r.boxes.forget({ id: m.id });
  assert.deepEqual([r.servers.list().servers.length, r.computers.list().length, r.state().others.length], [0, 0, 1]);
  const third = await used(r, m);
  assert.equal(third.done, true, third.problem?.message);
  assert.equal(r.api.machines.size, 1);
  // Deleted, it is on neither list.
  await r.boxes.delete({ id: m.id, name: "mine" });
  assert.equal(r.api.machines.size, 0);
  assert.deepEqual([r.state().boxes, r.state().others], [[], []]);
});

test("One a run of ours asked for isn't offered as the person's own while its answer is still looked for", { timeout: 60_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  for (let i = 0; i < 3; i++) r.api.answer((c) => c.method === "POST" && c.path === "/v1/machines", { drop: "after" });
  assert.equal((await r.made()).problem?.kind, "busy");
  await r.boxes.asked({ fresh: true });
  assert.equal(r.api.machines.size, 1);
  assert.deepEqual(r.state().others, []);
  await r.boxes.tick();
  assert.equal(box(r).late, true);
  assert.equal(box(r).yours, undefined);
  assert.deepEqual(r.state().others, []);
});

test("Where the computer lacks something only the person can give it, the set-up says what, with the line to run there", { timeout: 60_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  // Another Linux, whose systemd stops what a person leaves running.
  writeFileSync(join(r.f.remoteBin, "systemctl"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  writeFileSync(join(r.f.remoteBin, "loginctl"), '#!/bin/sh\ncase "$1" in show-user) echo Linger=no;; *) exit 1;; esac\n', { mode: 0o755 });
  const m = r.api.there({ name: "own-image", more: { template: { id: "omarchy", version: "1", digest: "" }, guestUser: "alice" } });
  const run = await used(r, m);
  assert.match(run.problem!.message, /^systemd on own-image would stop Liner Code when you log out there\. Run this once on own-image/);
  assert.match(run.problem!.command!, /^sudo loginctl enable-linger \S+$/);
  assert.equal(run.problem!.boxId, m.id);
});

test("A list saved before every size could be kept is read as it was, one with a size of its own is kept, and one with none is left out", async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const id = (c: string) => `m_${c.repeat(26)}`;
  const one = { name: "x", staysOn: false, createdAt: 1, state: "suspended" };
  const file = join(r.home, "instabox", "boxes.json");
  await r.boxes.asked({ fresh: true });
  assert.ok(existsSync(file));
  writeFileSync(file, JSON.stringify({ v: 1, boxes: [{ ...one, id: id("a"), size: "large" }, { ...one, id: id("b"), spec: { vcpus: 16, memMiB: 32_768 } }, { ...one, id: id("c"), size: "huge" }, { ...one, id: id("d"), size: "small", spec: { vcpus: 16, memMiB: 32_768 } }], others: [{ id: id("e"), name: "e", spec: { vcpus: 1, memMiB: 1024 }, state: "running" }, { id: id("f"), name: "f", state: "running" }], making: [] }));
  r.again();
  assert.deepEqual(r.state().boxes.map((b) => [b.id[2], b.size, b.spec.vcpus, b.spec.memMiB]), [["a", "large", 8, 16_384], ["b", undefined, 16, 32_768], ["d", undefined, 16, 32_768]]);
  assert.deepEqual(r.state().others.map((o) => o.name), ["e"]);
});

test("A workspace shared with others says so, as its list has their computers too", async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  assert.equal((await r.boxes.asked({ fresh: true })).account!.shared, undefined);
  r.api.me.kind = "workspace";
  assert.equal((await r.boxes.asked({ fresh: true })).account!.shared, true);
});

/** What the Liner on the machine says of itself: its pairing, and whether its daemon runs. */
const there = (r: Rig) => {
  const L = join(r.f.remoteHome, ".liner-headless");
  const read = (f: string) => (existsSync(join(L, f)) ? (JSON.parse(readFileSync(join(L, f), "utf8")) as Record<string, unknown>) : undefined);
  const p = read("pairing.json");
  return { L, id: p?.computerId, away: p?.unpaired !== undefined, pid: read("headless.json")?.pid as number | undefined };
};
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const installing = (r: Rig) => until(() => r.state().run?.steps[1].state === "working", 20_000, "the install");
/** The lines stay as long as they do in the app: with the second the other tests give them, one goes before the computer there has called in. */
const usedLong = (r: Rig) => void ((r.boxes as unknown as { waits: { useMs: number } }).waits.useMs = 60_000);

test("An answer that was asked for with the account before isn't taken in under the new one, whichever it is, and a computer with a bot on it is never forgotten by it", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig({ livesOn: () => 1 });
  t.after(r.cleanup);
  const m = r.api.there({ name: "mine" });
  const second = r.api.there({ name: "second" });
  r.api.there({ name: "theirs", org: "org_2" });
  const org = () => (r.boxes as unknown as { data: { org?: string } }).data.org;
  await r.boxes.asked({ fresh: true });
  assert.equal((await used(r, m)).done, true);
  /** The other account is connected while one question is on its way, and then the first one again. */
  const switched = async (match: RegExp, ask: () => Promise<unknown>) => {
    r.api.answer((c) => c.method === "GET" && match.test(c.path), { late: 500 });
    const p = ask().then(() => undefined, (e: Error) => e.message);
    await wait(150);
    await r.boxes.key({ key: OTHER_KEY });
    const said = await p;
    assert.equal(org(), "org_2", String(match));
    assert.deepEqual(names(r), ["theirs"], String(match));
    assert.notEqual(box(r).stands, "gone", String(match));
    await assert.rejects(r.boxes.forget({ id: m.id, bots: {} }), /belongs to another Instabox account/);
    assert.equal(r.state().boxes.length, 1);
    await r.boxes.key({ key: KEY });
    return said;
  };
  await switched(/^\/v1\/machines\?limit/, () => r.boxes.asked({ fresh: true }));
  await switched(/^\/v1\/usage/, () => r.boxes.asked({ fresh: true }));
  await switched(new RegExp(`/v1/machines/${m.id}$`), () => r.boxes.asked({ fresh: true }));
  // Use it, pressed just before: said, and nothing of the first account's is put in the list under the second.
  assert.match((await switched(new RegExp(`/v1/machines/${second.id}$`), () => r.boxes.takeIn({ id: second.id })))!, /account changed meanwhile/);
  // Disconnected and another connected, with the question of before still open.
  await switched(/^\/v1\/machines\?limit/, async () => {
    const p = r.boxes.asked({ fresh: true });
    await wait(50);
    await r.boxes.key({ key: null });
    return p;
  });
  // One a run of ours asked for is looked for with the account it is in, and only its answer finds it.
  for (let i = 0; i < 3; i++) r.api.answer((c) => c.method === "POST" && c.path === "/v1/machines", { drop: "after" });
  assert.equal((await r.made({ name: "lost", size: "medium", staysOn: false })).problem?.kind, "busy");
  await switched(/metadata=/, () => r.boxes.tick());
  await r.boxes.tick();
  assert.deepEqual(r.state().boxes.map((b) => [b.name, b.late]), [["mine", undefined], ["lost", true]]);
  // A key that is tried while the person disconnects isn't connected after all.
  r.api.answer((c) => c.path === "/v1/me", { late: 400 });
  const tried = r.boxes.key({ key: OTHER_KEY });
  await wait(100);
  await r.boxes.key({ key: null });
  await assert.rejects(tried, /account changed meanwhile/);
  assert.equal(r.state().account, undefined);
});

test("A computer that runs another Mac's sessions is left as it is until the person takes it over, and then the first Mac says so rather than fight for it, and can take it back with its sessions", { timeout: 240_000 }, async (t) => {
  const r = await instaboxRig({ waits: { useMs: 60_000 } });
  t.after(r.cleanup);
  const two = secondMac(r);
  t.after(two.stop);
  const m = r.api.there({ name: "mine" });
  await r.boxes.asked({ fresh: true });
  assert.equal((await used(r, m)).done, true);
  r.boxes.start();
  const first = box(r).computerId!;
  await until(() => r.environments.heardFrom(first), 15_000, "the first Mac to hear it");
  const pid = there(r).pid;
  await two.boxes.asked({ fresh: true });
  await two.boxes.takeIn({ id: m.id });
  const ended = () => until(() => ((x) => (x?.done || x?.problem ? x : undefined))(two.state().run), 60_000, "the second Mac's run");
  const no = await ended();
  assert.deepEqual([no.problem?.kind, no.problem?.message, no.problem?.boxId], ["taken", "Another computer uses it for sessions.", m.id]);
  // Nothing there changed, and the first one's line still carries.
  assert.deepEqual([there(r).id, there(r).away, there(r).pid], [first, false, pid]);
  assert.deepEqual([two.servers.list().servers.length, two.computers.list().length], [0, 0]);
  await until(() => m.leases.size === 0, 5000, "it to be let go of");
  await wait(1500);
  assert.ok(r.environments.heardFrom(first));

  // One press takes it over.
  await two.boxes.finish({ id: m.id, take: true });
  const yes = await ended();
  assert.equal(yes.done, true, yes.problem?.message);
  two.boxes.start();
  const theirs = two.state().boxes[0].computerId!;
  assert.equal(there(r).id, theirs);
  await until(() => two.environments.heardFrom(theirs), 15_000, "the second Mac to hear it");
  // The first one uses it again: its line isn't put in the other one's place, and it says why its sessions don't run.
  await r.boxes.sleep({ id: m.id });
  await r.boxes.wake({ id: m.id });
  await until(() => box(r).apart === "taken", 30_000, "the first Mac to find that out");
  assert.equal(box(r).setUp, true, "bots there are as they were");
  await two.boxes.wake({ id: m.id });
  await until(() => two.environments.heardFrom(theirs), 30_000, "the second Mac still to be heard");
  assert.deepEqual([there(r).id, there(r).away], [theirs, false]);
  // What waits for it there wakes nothing: nobody there would hear it.
  r.api.idle(m);
  await until(() => box(r).stands === "asleep", 5000, "it to sleep");
  const from = r.api.calls.length;
  r.boxes.waitsFor(first);
  await wait(500);
  assert.deepEqual(changes(r, from), []);

  // Taken back, it is the computer it was here, with its sessions.
  assert.equal((await (r.boxes.finish({ id: m.id }), over(r))).problem?.kind, "taken");
  await r.boxes.finish({ id: m.id, take: true });
  const back = await over(r);
  assert.equal(back.done, true, back.problem?.message);
  assert.deepEqual([box(r).computerId, box(r).apart, there(r).id], [first, undefined, first]);
  await until(() => r.environments.heardFrom(first), 15_000, "it to be heard again");
  assert.equal(r.computers.list().length, 1);
});

test("One that doesn't know this Mac any more says so once it is used, and finishing it links it again as the same computer", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig({ waits: { useMs: 60_000, upMs: 2500 } });
  t.after(r.cleanup);
  const m = r.api.there({ name: "mine" });
  await r.boxes.asked({ fresh: true });
  assert.equal((await used(r, m)).done, true);
  r.computers.update(box(r).computerId!, { name: "My own name", access: "edits" });
  r.boxes.start();
  const was = box(r).computerId!;
  await until(() => r.environments.heardFrom(was), 15_000, "it to be heard");
  // Turned away, as two Macs did to each other: the Liner there keeps running and calls nobody.
  const L = there(r).L;
  const pairing = JSON.parse(readFileSync(join(L, "pairing.json"), "utf8")) as object;
  await r.boxes.sleep({ id: m.id });
  process.kill(there(r).pid!, "SIGKILL");
  writeFileSync(join(L, "pairing.json"), `${JSON.stringify({ ...pairing, unpaired: "Turned away." }, null, 2)}\n`);
  await r.boxes.wake({ id: m.id });
  await until(() => box(r).apart === "lost", 30_000, "it to say so");
  await r.boxes.finish({ id: m.id });
  const run = await over(r);
  assert.equal(run.done, true, run.problem?.message);
  assert.deepEqual([box(r).computerId, box(r).apart, there(r).id, there(r).away], [was, undefined, was, false]);
  await until(() => r.environments.heardFrom(was), 15_000, "it to be heard again");
  assert.deepEqual(r.computers.list().map((c) => [c.id, c.name, c.access]), [[was, "My own name", "edits"]]);
});

test("Forget takes the person's keys and the Liner that runs their sessions off a computer that is awake, and one that sleeps is left asleep, with the keys that stay on it named", { timeout: 180_000 }, async (t) => {
  const r = await instaboxRig({ waits: { useMs: 60_000 } });
  t.after(r.cleanup);
  r.store.setSettings({ endpoints: [{ id: "ep1", label: "My endpoint", protocol: "chat", baseUrl: "http://127.0.0.1:9/v1", models: ["m"] }] } as never);
  r.keys.set("endpoint.ep1", "sk-SECRET-ENDPOINT");
  const m = r.api.there({ name: "mine" });
  await r.boxes.asked({ fresh: true });
  const has = () => ["keys.json", "pairing.json", "runners/opencode-home/data/opencode/auth.json"].filter((f) => existsSync(join(there(r).L, f)));
  const add = async () => {
    const run = await used(r, m);
    assert.equal(run.done, true, run.problem?.message);
    await until(() => has().includes("keys.json"), 20_000, "the key to be there");
    // As OpenCode keeps the Go key.
    mkdirSync(join(there(r).L, "runners/opencode-home/data/opencode"), { recursive: true });
    writeFileSync(join(there(r).L, "runners/opencode-home/data/opencode/auth.json"), "{}");
  };
  await add();
  r.boxes.start();
  const pid = there(r).pid!;
  assert.ok(alive(pid) && readFileSync(join(there(r).L, "keys.json"), "utf8").includes("SECRET"));
  await r.boxes.forget({ id: m.id });
  assert.deepEqual(has(), []);
  await until(() => !alive(pid), 5000, "its Liner to stop");
  assert.equal(r.state().others[0].keys, undefined);

  // Asleep: nothing wakes it by itself, and what stays on it is said by name for as long as it does.
  await add();
  const second = there(r).pid!;
  await r.boxes.sleep({ id: m.id });
  const from = r.api.calls.length;
  await r.boxes.forget({ id: m.id });
  assert.equal(m.state, "suspended");
  assert.deepEqual(changes(r, from), []);
  assert.deepEqual(r.state().others[0].keys, ["My endpoint"]);
  assert.ok(has().includes("keys.json"));
  r.again();
  assert.deepEqual(r.state().others[0].keys, ["My endpoint"], "also after the engine started again");
  // Its pairing is this Mac's own from before, not another computer's: it is added again with no question, and the old keys go.
  await add();
  assert.equal(r.state().others.length, 0);
  assert.ok(!alive(second));
  // The press that may wake it takes them off.
  await r.boxes.sleep({ id: m.id });
  const third = there(r).pid!;
  await r.boxes.forget({ id: m.id, wake: true });
  assert.deepEqual([has(), r.state().others[0].keys], [[], undefined]);
  await until(() => !alive(third), 5000, "its Liner to stop");
  // One that can't be woken stays in the list.
  await add();
  await r.boxes.sleep({ id: m.id });
  m.cooldownUntil = new Date(Date.now() + 3_600_000).toISOString();
  await assert.rejects(r.boxes.forget({ id: m.id, wake: true }), /rests for a while/);
  assert.equal(r.state().boxes.length, 1);
});

test("A GPU, that it is private and when it deletes itself are read and kept, and one with a GPU is none of the sizes offered here", { timeout: 60_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const ends = new Date(Date.now() + 86_400_000).toISOString();
  const m = r.api.there({ name: "gpu", vcpus: 8, memMiB: 16_384, more: { spec: { vcpus: 8, memMiB: 16_384, gpus: 2, gpuType: "l4" }, deleteAt: ends, private: true } });
  await r.boxes.asked({ fresh: true });
  const spec = { vcpus: 8, memMiB: 16_384, gpus: 2, gpuType: "l4" };
  assert.deepEqual(r.state().others[0], { id: m.id, name: "gpu", spec, stands: "awake", staysOn: false, private: true, endsAt: Date.parse(ends) });
  await r.boxes.takeIn({ id: m.id });
  assert.deepEqual([box(r).spec, box(r).size, box(r).endsAt], [spec, undefined, Date.parse(ends)]);
  await installing(r);
  r.boxes.stopRun();
  await wait(300);
  await assert.rejects(r.boxes.size({ id: m.id, size: "small" }), /goes with its GPU/);
  assert.equal(r.api.of("PATCH", /./).length, 0);
  // The type alone says that there is one.
  assert.deepEqual(otherOf({ id: m.id, name: "x", state: "running", spec: { vcpus: 4, memMiB: 8192, gpuType: "h100" } })?.spec, { vcpus: 4, memMiB: 8192, gpus: 1, gpuType: "h100" });
});

test("A run that a bad key stopped is put away once a good one is connected, and one that has a computer is kept to go on with", { timeout: 60_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const m = r.api.there({ name: "mine" });
  await r.boxes.asked({ fresh: true });
  r.api.answer((c) => c.path === `/v1/machines/${m.id}`, { status: 401, body: { error: { code: "invalid_key" } } });
  assert.equal((await r.boxes.takeIn({ id: m.id })).problem?.kind, "account");
  await r.boxes.key({ key: KEY });
  assert.equal(r.state().run, undefined);
  await r.boxes.takeIn({ id: m.id });
  await installing(r);
  r.boxes.stopRun();
  await r.boxes.key({ key: KEY });
  assert.equal(r.state().run?.problem?.boxId, m.id);
});

test("A set-up that the account was taken from says that the account is the thing to put right, and one whose computer was deleted meanwhile says that", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const m = r.api.there({ name: "mine" });
  await r.boxes.asked({ fresh: true });
  await r.boxes.takeIn({ id: m.id });
  await installing(r);
  await r.boxes.key({ key: null });
  assert.deepEqual((await over(r)).problem, { kind: "account", message: "Connect Instabox again to use it.", boxId: m.id });
  await r.boxes.key({ key: KEY });
  await r.boxes.finish({ id: m.id });
  await installing(r);
  await r.boxes.key({ key: OTHER_KEY });
  assert.deepEqual((await over(r)).problem, { kind: "account", message: "mine belongs to another Instabox account. Connect that one again first.", boxId: m.id });
  // A second key of the same account, saved as a question of the set-up is on its way: there is nothing to connect, only to go on.
  await r.boxes.key({ key: KEY });
  await r.boxes.sleep({ id: m.id });
  r.api.answer((c) => /\/resume$/.test(c.path), { late: 500 });
  await r.boxes.finish({ id: m.id });
  await until(() => r.api.calls.at(-1)?.path.endsWith("/resume"), 5000, "it to be woken");
  await r.boxes.key({ key: SAME_KEY });
  assert.deepEqual((await over(r)).problem, { kind: "busy", message: "The Instabox account changed meanwhile. Try again.", boxId: m.id });
  await r.boxes.finish({ id: m.id });
  await installing(r);
  r.api.set(m, "deleted");
  r.api.machines.delete(m.id);
  assert.deepEqual((await over(r)).problem, { kind: "gone", message: "mine isn't in your Instabox account any more.", boxId: m.id });
  assert.equal(box(r).stands, "gone");
});

test("Forgotten, one that is being deleted or belongs to another workspace isn't among those that can be added", { timeout: 60_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const m = r.api.there({ name: "mine" });
  const half = async () => (await r.boxes.takeIn({ id: m.id }), await installing(r), r.boxes.stopRun(), await wait(400));
  await r.boxes.asked({ fresh: true });
  await half();
  await r.boxes.key({ key: OTHER_KEY });
  // Forgotten before it was looked at with the new account: by its workspace alone.
  await r.boxes.forget({ id: m.id });
  assert.deepEqual(names(r), []);
  await r.boxes.key({ key: KEY });
  assert.deepEqual(names(r), ["mine"]);
  await half();
  r.api.set(m, "deleting");
  await r.boxes.asked({ fresh: true });
  await r.boxes.forget({ id: m.id });
  assert.deepEqual([r.state().boxes, names(r)], [[], []]);
});

test("Renamed at Instabox, also while it is set up, its server and its computer here are called so too, unless the person gave it a name of their own", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const m = r.api.there({ name: "one" });
  const called = () => [box(r).name, r.servers.list().servers[0].name, r.computers.list()[0].name];
  await r.boxes.asked({ fresh: true });
  await r.boxes.takeIn({ id: m.id });
  await installing(r);
  m.name = "two";
  const run = await over(r);
  assert.deepEqual([run.done, run.name], [true, "two"]);
  await r.boxes.asked({ fresh: true });
  assert.deepEqual(called(), ["two", "two", "two"]);
  m.name = "three";
  const from = r.api.calls.length;
  await r.boxes.asked({ fresh: true });
  assert.deepEqual(called(), ["three", "three", "three"]);
  r.computers.update(r.computers.list()[0].id, { name: "Mine alone" });
  m.name = "four";
  await r.boxes.asked({ fresh: true });
  assert.deepEqual(called(), ["four", "four", "Mine alone"]);
  assert.deepEqual(changes(r, from), []);
});

test("It stays on and back to It sleeps gives the person's own idle time back", { timeout: 90_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const m = r.api.there({ name: "mine", autoSuspendAfterSeconds: 600 });
  await r.boxes.asked({ fresh: true });
  assert.equal((await used(r, m)).done, true);
  assert.equal((await r.boxes.staysOn({ id: m.id, on: true })).staysOn, true);
  assert.equal(m.autoSuspendAfterSeconds, null);
  r.again();
  const b = await r.boxes.staysOn({ id: m.id, on: false });
  assert.deepEqual([b.staysOn, b.idle, m.autoSuspendAfterSeconds], [false, 600, 600]);
});

test("Instabox's own maintenance is said as that, not as a lock", { timeout: 60_000 }, async (t) => {
  const HELD = "Instabox paused this computer for maintenance of its own. Try again later.";
  assert.equal(errorOf(409, { error: { code: "machine_cooldown", reason: "admin_hold" } }).message, HELD);
  assert.match(errorOf(409, { error: { code: "machine_cooldown", reason: "abuse_cpu" } }).message, /has locked this computer/);
  const r = await instaboxRig();
  t.after(r.cleanup);
  // It says no time: only that it is held.
  const m = r.api.there({ name: "mine", state: "suspended", cooldownReason: "admin_hold" });
  await r.boxes.asked({ fresh: true });
  assert.equal(r.state().others[0].why, HELD);
  await assert.rejects(r.boxes.takeIn({ id: m.id }), /maintenance of its own/);
  delete m.cooldownReason;
  await r.boxes.takeIn({ id: m.id });
  await installing(r);
  r.boxes.stopRun();
  await wait(300);
  Object.assign(m, { cooldownReason: "admin_hold" });
  r.api.set(m, "suspended");
  await r.boxes.asked({ fresh: true });
  assert.equal(box(r).why, HELD);
});

test("What keeps a computer awake while it is set up is let go of also when it was forgotten meanwhile", { timeout: 60_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  const m = r.api.there({ name: "mine" });
  await r.boxes.asked({ fresh: true });
  r.api.answer((c) => c.method === "PUT" && /activity-leases/.test(c.path), { late: 600 });
  await r.boxes.takeIn({ id: m.id });
  await until(() => r.api.of("PUT", /activity-leases/).length, 10_000, "the lease to be asked for");
  r.boxes.stopRun();
  await wait(50);
  await r.boxes.forget({ id: m.id });
  await until(() => m.leases.size > 0 || r.api.of("DELETE", /activity-leases/).length > 1, 5000, "the lease to come");
  await until(() => m.leases.size === 0, 5000, "it to be let go of");
  await wait(300);
  assert.equal(m.leases.size, 0);
});

test("A copy of a computer, made at Instabox with all that was on it, is a computer of its own here, and the first one stays as it was", { timeout: 120_000 }, async (t) => {
  const r = await instaboxRig();
  t.after(r.cleanup);
  usedLong(r);
  // The rig's machines have one home: what the second finds there is what a fork has.
  const one = r.api.there({ name: "one" });
  await r.boxes.asked({ fresh: true });
  assert.equal((await used(r, one)).done, true);
  const first = { ...box(r) };
  const two = r.api.there({ name: "two" });
  await r.boxes.asked({ fresh: true });
  const run = await used(r, two);
  assert.equal(run.done, true, run.problem?.message);
  const [a, b] = r.state().boxes;
  assert.deepEqual([a.serverId, a.computerId], [first.serverId, first.computerId]);
  assert.ok(b.serverId !== a.serverId && b.computerId !== a.computerId);
  assert.deepEqual(r.servers.list().servers.map((s) => [s.name, s.target]), [["one", `instabox:${one.id}`], ["two", `instabox:${two.id}`]]);
});
