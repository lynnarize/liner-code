/*
  Bots that go by themselves to a computer at Instabox (engine/src/always-on.ts, instabox/boxes.ts home and rouse): only on a paid plan, one
  that sleeps woken as something that uses it does and never one the person let sleep, and the person's word that they know kept until it is
  up. The stand-in Instabox and machine (instabox-fake.ts) with this Mac's real engine and moves (bots-stand-in.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Instabox } from "../src/instabox/boxes.ts";
import { AlwaysOnKeeper, type AlwaysOnWaits } from "../src/always-on.ts";
import type { ServersOptions } from "../src/servers.ts";
import { aWhile, makeBot, QUICK, SIGNED_IN, until } from "./always-on-rig.ts";
import { boot, fake } from "./bots-stand-in.ts";
import { instaboxRig } from "./instabox-fake.ts";
import { Owner } from "./servers-fake.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** The rig of Instabox's tests, its Servers moving the bots of a real engine here. */
async function rig(tier: string, waits: Partial<AlwaysOnWaits> = {}, box: Parameters<typeof instaboxRig>[0] = {}) {
  const r = await instaboxRig({ tier, ...box, waits: { finishMs: [500, 1500, 3000, 6000], ...box.waits } });
  writeFileSync(join(r.f.liner, "tools.json"), JSON.stringify(SIGNED_IN));
  const fk = fake();
  const e = boot(r.f.macLiner);
  const bot = (id: string) => e.store.bots.find((b) => b.id === id);
  const o = (r.servers as unknown as { o: ServersOptions }).o;
  o.move = e.bots.move;
  o.ownEpoch = (id) => ((b) => (b && !b.retired && !b.lives ? (b.epoch ?? 0) : undefined))(bot(id));
  o.epochOf = (id) => bot(id)?.epoch;
  o.livesAt = (id) => ((l) => (l?.state === "gone" ? l.on : undefined))(bot(id)?.lives);
  r.store.on((x) => void (["servers", "instabox", "server.move"].includes(x.type) && e.store.emit(x)));
  const keeper = new AlwaysOnKeeper({ store: e.store, servers: r.servers, bots: e.bots, boxes: () => r.boxes, log: () => {}, waits: { ...QUICK, ...waits } });
  r.boxes.start();
  keeper.start();
  const machine = () => [...r.api.machines.values()][0];
  return {
    ...r, e, keeper, machine,
    boxes: r.boxes,
    here: () => e.store.bots.filter((b) => !b.lives).map((b) => b.name),
    of: (name: string) => ((id) => keeper.state().bots.find((b) => b.id === id))(e.store.bots.find((b) => b.name === name)?.id),
    told: () => r.servers.list().servers[0]?.told,
    /** One made there and set up, as the pop-up asks for it. */
    make: async (p: Partial<Parameters<Instabox["make"]>[0]> = {}) => {
      const run = await r.made({ name: "cloud", size: "medium", staysOn: false, told: true, ...p });
      assert.ok(run.done, run.problem?.message);
      return r.state().boxes[0];
    },
    /** It pauses by itself, and this Mac has seen it. */
    sleeps: async () => {
      r.api.idle(machine());
      await until(() => r.state().boxes[0].stands === "asleep" && !r.servers.connected(r.state().boxes[0].serverId!), 10_000, "it to be seen asleep");
    },
    asked: (what: string) => r.api.of("POST", new RegExp(`/${what}$`)).length,
    end: () => (keeper.stop(), r.cleanup(), fk.restore()),
  };
}

test("On Instabox's free plan bots stay here, and they go by themselves as soon as the plan reads paid", async (t) => {
  const r = await rig("free");
  t.after(r.end);
  await makeBot(r.e, { name: "Ada" });
  await makeBot(r.e, { name: "Bo" });
  const box = await r.make();
  await aWhile();
  const s = r.keeper.state();
  assert.deepEqual([r.here(), s.lacks, s.home], [["Ada", "Bo"], "plan", { serverId: box.serverId, name: "cloud", staysOn: false, box: box.id }]);
  assert.ok(s.bots.every((b) => b.is === "here"));
  assert.equal(r.servers.moves().length, 0);
  assert.ok(r.told(), "that they know is kept for the day it is");
  // A press doesn't take them there either, nor change the plan.
  await r.keeper.on({});
  await aWhile();
  assert.equal(r.servers.moves().length, 0);
  r.api.me.tier = "pro";
  await r.boxes.asked({ fresh: true });
  await until(() => !r.here().length, 20_000, "both to go");
  assert.equal(r.api.of("PATCH", /machines/).length, 0, "and nothing switched it to stay on");
});

test("A paid computer that sleeps is woken for a bot as something that uses it wakes it, and not before that bot can go", async (t) => {
  const r = await rig("pro", { quietMs: 2500 });
  t.after(r.end);
  await r.make();
  await r.sleeps();
  r.api.woken.length = 0;
  await makeBot(r.e, { name: "Ada" });
  await until(() => r.of("Ada")?.why === "Ada goes as soon as your chat with it pauses.", 5000, "the pause to be waited for");
  await aWhile();
  assert.deepEqual([r.machine().state, r.api.woken], ["suspended", []], "nobody woke it for a bot that isn't ready");
  await until(() => r.of("Ada")?.is === "on", 25_000, `it to go (${JSON.stringify(r.of("Ada"))})`);
  assert.deepEqual(r.api.woken, ["wake"]);
  assert.equal(r.asked("resume"), 0, "never as the person's own press");
});

test("One the person let sleep isn't woken for a bot, which says so; their press on Keep on wakes it", async (t) => {
  const r = await rig("pro");
  t.after(r.end);
  const box = await r.make();
  await r.boxes.sleep({ id: box.id });
  const { id: botId } = await makeBot(r.e, { name: "Ada" });
  await until(() => r.of("Ada")?.wait === "away", 5000, "it to wait");
  await aWhile();
  assert.equal(r.of("Ada")?.why, "You let cloud sleep, so it waits until you wake it.");
  assert.deepEqual([r.machine().state, r.asked("wake"), r.asked("resume")], ["suspended", 0, 0]);
  assert.deepEqual((await r.keeper.plan({ botId })).go.map((b) => b.name), ["Ada"], "the pop-up doesn't call that a reason");
  assert.equal(r.machine().state, "suspended", "nor wakes it");
  await r.keeper.on({ botId });
  await until(() => r.of("Ada")?.is === "on", 25_000, "it to go");
  assert.equal(r.asked("resume"), 1);
});

test("A computer that can't be woken is tried a few times, later and later, and not each time it says how it stands", async (t) => {
  const r = await rig("pro", { againMs: [600, 60_000] });
  t.after(r.end);
  await r.make();
  await r.sleeps();
  for (let i = 0; i < 6; i++) r.api.answer((c) => /\/wake$/.test(c.path), { status: 503, body: { error: { code: "host_unavailable", message: "no room", requestId: "r", retryable: false, operationId: null } } });
  await makeBot(r.e, { name: "Ada" });
  await until(() => r.asked("wake") >= 2, 15_000, "a second try");
  const tries = r.asked("wake");
  await aWhile();
  await aWhile();
  assert.deepEqual([r.asked("wake"), r.of("Ada")?.is, r.of("Ada")?.wait], [tries, "waits", "away"]);
  assert.equal(r.servers.moves().length, 0);
});

test("A move that lost its line to a computer at Instabox goes on by itself, with nobody there to press Try again", async (t) => {
  const r = await rig("pro");
  t.after(r.end);
  const box = await r.make();
  const cut = { until: 0 };
  r.store.on((x) => {
    if (x.type !== "server.move" || x.move.step !== "adopt" || cut.until) return;
    // Longer than its line is kept for anything else.
    cut.until = Date.now() + 2500;
    const again = setInterval(() => (Date.now() < cut.until ? r.servers.unlink(box.serverId!) : clearInterval(again)), 20);
    r.servers.unlink(box.serverId!);
  });
  await makeBot(r.e, { name: "Ada" });
  await until(() => r.servers.moves().some((m) => m.step === "stuck"), 20_000, "the lost line");
  assert.equal(r.e.store.bots[0].lives?.state, "leaving", "awake nowhere");
  await until(() => r.of("Ada")?.is === "on", 25_000, "it to go on");
  assert.equal(r.servers.moves().length, 1);
});

/** The computer falls asleep as a bot is handed over to it, held here and not yet there: `how` says in what way. */
function sleepsAt(r: Awaited<ReturnType<typeof rig>>, how: (m: ReturnType<typeof r.machine>) => void) {
  const real = r.servers.rpcVia.bind(r.servers);
  let once = true;
  r.servers.rpcVia = async (id, method, params, ms) => {
    if (method === "move.adopt" && once) {
      once = false;
      how(r.machine());
      await until(() => !r.servers.connected(id), 5000, "its line to end");
    }
    return real(id, method, params, ms);
  };
}
/** A bot moved there by the person's press, as far as it gets. */
async function pressed(r: Awaited<ReturnType<typeof rig>>, how: Parameters<typeof sleepsAt>[1]) {
  const box = await r.make({ told: undefined });
  const { id: botId } = await makeBot(r.e, { name: "Ada" });
  await until(() => !r.e.runtime.isRunning(r.e.store.bot(botId).threadId), 5000, "its hello to be over");
  sleepsAt(r, how);
  await r.servers.move({ botId, serverId: box.serverId!, dir: "to" });
  await until(() => r.servers.moves()[0].step === "stuck", 20_000, "the lost line");
  assert.equal(r.e.store.bot(botId).lives?.state, "leaving", "awake nowhere");
  return { box, botId, step: () => r.servers.moves()[0].step };
}

test("A computer that fell asleep with a bot half way to it is woken to finish that, on the free plan and though the person let it sleep, by whoever's press the bot went", async (t) => {
  for (const [tier, auto] of [["free", true], ["pro", false]] as const) {
    const r = await rig(tier);
    t.after(r.end);
    const m = await pressed(r, (x) => (r.api.idle(x), (x.auto = auto)));
    await until(() => m.step() === "done", 25_000, `the move to end (${tier})`);
    assert.equal(r.of("Ada")?.is, "on");
    assert.equal(r.asked("resume"), 1);
    assert.equal(r.servers.moves().length, 1);
  }
});

test("One that can't be woken for a half-done move is tried a few times, later and later; its silence decides nothing, and after this Mac slept for hours it is tried again", async (t) => {
  let hours = 0;
  const r = await rig("pro", {}, { now: () => Date.now() + hours * 3_600_000, waits: { finishMs: [600, 1800] } });
  t.after(r.end);
  for (let i = 0; i < 3; i++) r.api.answer((c) => /\/resume$/.test(c.path), { status: 503, body: { error: { code: "host_unavailable", message: "no room", requestId: "r", retryable: false, operationId: null } } });
  const m = await pressed(r, (x) => r.api.idle(x));
  const tries = () => r.api.of("POST", /\/resume$/).map((c) => c.at);
  await until(() => tries().length === 3, 15_000, "three tries");
  const [a, b, c] = tries();
  assert.ok(b - a >= 400 && c - b >= 1500, `later each time: ${b - a} and ${c - b} ms`);
  await new Promise((f) => setTimeout(f, 2500));
  assert.deepEqual([tries().length, m.step(), r.e.store.bot(m.botId).lives?.state], [3, "stuck", "leaving"]);
  hours = 5;
  await until(() => m.step() === "done", 25_000, "it to be finished after the night");
  assert.equal(tries().length, 4);
});

test("While Instabox makes a computer rest, waiting for it is no try: the one there is goes once it may be woken", async (t) => {
  const r = await rig("free", {}, { waits: { finishMs: [] } });
  t.after(r.end);
  let until_ = 0;
  const m = await pressed(r, (x) => {
    until_ = Date.now() + 4000;
    x.cooldownUntil = new Date(until_).toISOString();
    r.api.idle(x);
  });
  await until(() => m.step() === "done", 25_000, "it to be finished");
  assert.ok(Date.now() >= until_);
});

test("Liner Code started again with a move half done and its computer asleep wakes it and finishes that move", async (t) => {
  const r = await rig("free", {}, { waits: { finishMs: [] } });
  t.after(r.end);
  // The one try there is comes to nothing.
  r.api.answer((c) => /\/resume$/.test(c.path), { status: 503, body: { error: { code: "host_unavailable", message: "no room", requestId: "r", retryable: false, operationId: null } } });
  const m = await pressed(r, (x) => r.api.idle(x));
  await aWhile();
  assert.equal(m.step(), "stuck");
  // As it stood on the disk when the engine went down: at its step, not yet known to be stuck.
  const saved = (r.servers as unknown as { saved: { moves: Record<string, unknown>[] } }).saved.moves[0];
  Object.assign(saved, { step: "adopt" });
  for (const k of ["at", "unanswered", "error"]) delete saved[k];
  (r.boxes as unknown as { waits: { finishMs: number[] } }).waits.finishMs = [0];
  r.servers.start();
  await until(() => m.step() === "done", 25_000, "it to be finished");
  assert.equal(r.asked("resume"), 2);
});

test("A sleeping computer that said no to a bot isn't woken to say so again, and is once what kept the bot was changed", async (t) => {
  const r = await rig("pro", { hourMs: 500 });
  t.after(r.end);
  await r.make();
  // A bot of the same name was made there.
  const there = new Owner(join(r.f.liner, "owner.json"), "cloud");
  there.write({ ...there.read(), bots: { b_other: { id: "b_other", name: "Ada" } } });
  const bot = await makeBot(r.e, { name: "Ada" });
  await until(() => r.of("Ada")?.why === "You have a bot called Ada on cloud already.", 15_000, `it to be refused (${JSON.stringify(r.of("Ada"))})`);
  await r.sleeps();
  r.api.woken.length = 0;
  await aWhile();
  await aWhile();
  assert.deepEqual([r.api.woken, r.of("Ada")?.is], [[], "waits"]);
  await r.e.call("bots.update", { id: bot.id, name: "Ida" });
  await until(() => r.of("Ida")?.is === "on", 25_000, "it to go").catch((e: Error) => assert.fail(`${e.message} ${JSON.stringify([r.of("Ida"), r.api.woken, r.logs.slice(-6), r.state().boxes[0].stands])}`));
});

test("That the person was told is kept only once the computer is up, also where a run stopped halfway and is gone on with", async (t) => {
  const r = await rig("pro");
  t.after(r.end);
  r.api.answer((c) => /\/connections$/.test(c.path), { status: 403, body: { error: { code: "missing_scope", message: "no", requestId: "r", retryable: false, operationId: null } } });
  const run = await r.made({ name: "cloud", size: "medium", staysOn: false, told: true });
  assert.ok(run.problem);
  await makeBot(r.e, { name: "Ada" });
  await aWhile();
  assert.deepEqual([r.told(), r.here()], [undefined, ["Ada"]]);
  await r.boxes.finish({ id: r.state().boxes[0].id });
  await until(() => r.told(), 60_000, "it to be up");
  assert.ok(r.state().run?.done || r.state().boxes[0].setUp);
  await until(() => r.of("Ada")?.is === "on", 25_000, "it to go");
});

test("A computer set up without that word takes no bot until the person presses", async (t) => {
  const r = await rig("pro");
  t.after(r.end);
  await r.make({ told: undefined });
  await makeBot(r.e, { name: "Ada" });
  await aWhile();
  assert.deepEqual([r.told(), r.keeper.state().lacks, r.here()], [undefined, "told", ["Ada"]]);
});

test("What the person writes, or a bot they switch off, wakes the computer it sleeps on, as their own press does", async (t) => {
  const r = await rig("pro");
  t.after(r.end);
  await r.make();
  const bot = await makeBot(r.e, { name: "Ada" });
  await until(() => r.of("Ada")?.is === "on", 25_000, "it to go");
  await r.sleeps();
  r.keeper.hold({ botId: bot.id, text: "Are you there?" });
  await until(() => !r.keeper.state().held.length, 20_000, "it to be sent");
  assert.equal(r.asked("resume"), 1);
  await r.sleeps();
  await r.keeper.off({ botId: bot.id });
  await until(() => r.of("Ada")?.is === "here", 25_000, `it to be back (${JSON.stringify(r.of("Ada"))})`);
  assert.equal(r.asked("resume"), 2);
});
