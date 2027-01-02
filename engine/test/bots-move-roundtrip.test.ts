/*
  A move between two engines in one test process (bot-move.ts): the Mac's and a server's, two stores with homes of their own,
  driven step by step as the Mac's servers.ts drives them (plan, prepare, out, adopt, gone, live), over and back again. A bot is
  never live on both at any step, a repeated step does nothing twice, memory and its Undo go along, and a daily time keeps the
  clock it was made on. The newer owner always wins: a bot arrives frozen and wakes at live, a bot taken back without the server
  runs nothing there, and a bundle with an ownership number no higher than the copy here is refused. Claude Code is faked
  (bots-stand-in.ts).
*/
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import fs, { mkdtempSync, realpathSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, BotFile, BotMemory, BotRoutine, MoveBundle, MovePlan } from "../../contracts/src/index.ts";
import { AgentTools } from "../src/agent-tools.ts";
import { botDir } from "../src/bot-memory.ts";
import { engineZone } from "../src/bot-wakes.ts";
import { BOT_ENV } from "../src/liner-tools.ts";
import { addProject, bootWithGroups as boot, fake, git, makeBot, makeGroup, repo, tick, until, type Engine } from "./bots-stand-in.ts";

const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-move-${name}-`)));

/** A repository pushed to a bare origin, and the Mac's clone of it, a project there. */
async function origin() {
  const src = await repo();
  const bare = join(temp("origin"), "tide.git");
  await git(src, "clone", "-q", "--bare", src, bare);
  const mine = join(temp("mac"), "tide");
  await git(temp("x"), "clone", "-q", bare, mine);
  return { bare, mine };
}

/** Whether a bot lives on an engine: there, not deleted, not frozen. */
const liveOn = (e: Engine, id: string) => Boolean(e.store.bots.find((b) => b.id === id && !b.retired && !b.lives));
/** No bot of `ids` is live on both engines. */
const once = (a: Engine, b: Engine, ids: string[], when: string) => {
  for (const id of ids) assert.ok(!(liveOn(a, id) && liveOn(b, id)), `${id} is live on both ${when}`);
};

/** The Mac with Pilot and Keel in a group in “tide”, Pilot's routine every weekday at 07:00 there, a line it remembered, and the server. */
async function setUp() {
  const { bare, mine } = await origin();
  const mac = boot();
  const srv = boot();
  srv.bots.server = { name: "harbor", zone: "UTC" };
  // The origin is a folder on this disk, as only a test's stand-in server may clone from.
  (srv.env as NodeJS.ProcessEnv).LINER_ALLOW_LOCAL_ORIGIN = "1";
  srv.bots.move.projectsDir = join(temp("srv"), "Liner Projects");
  const p = await addProject(mac, mine);
  const pilot = await makeBot(mac, { name: "Pilot" });
  const keel = await makeBot(mac, { name: "Keel" });
  const g = await makeGroup(mac, pilot, p.id, "Fix the login form", { others: [keel], helper: false });
  await until(() => !mac.runtime.isRunning(g.threadId) && mac.store.thread(g.threadId).turns === 1, "the lead answered the person's first message");
  await mac.call("thread.send", { id: pilot.threadId, text: "Remember that the tests run with npm test." });
  await until(() => !mac.runtime.isRunning(pilot.threadId) && mac.store.thread(pilot.threadId).turns === 1, "Pilot answered");
  // As the bot's own tool keeps a line, with a change the person can take back.
  await mac.bots.call(pilot.threadId, "bot_remember", { fact: "The tests run with npm test." });
  const routine = await mac.call<BotRoutine>("bots.addRoutine", { botId: pilot.id, title: "Morning note", what: "Write a note.", when: { kind: "daily", at: "07:00", days: [1, 2, 3, 4, 5] }, projectId: p.id });
  // A conversation Claude Code could resume on the Mac, which the server must never try to.
  mac.store.patchThread(pilot.threadId, { providerSession: "claude:abc" });
  return { bare, mine, mac, srv, p, pilot, keel, g, routine };
}

/** One move, step by step, as the Mac's servers.ts drives it: from `a` to `b`, to the end or to the step `stop` names (its answer lost after it). */
async function move(a: Engine, b: Engine, botId: string, moveId: string, names: { a: { id: string; name: string }; b: { id: string; name: string } }, check?: (step: string) => void, stop?: "adopt" | "gone") {
  const plan = await a.call<MovePlan>("move.plan", { botId });
  assert.ok(plan.can, plan.why);
  check?.("after the plan");
  const prepared = await b.call<{ map: Record<string, string>; problems: Record<string, string> }>("move.prepare", { projects: plan.projects });
  assert.deepEqual(prepared.problems, {});
  check?.("after prepare");
  const bundle = await a.call<MoveBundle>("move.out", { moveId, botIds: plan.botIds, to: names.b });
  check?.("after out");
  const adopted = await b.call<{ adopted: string[] }>("move.adopt", { moveId, bundle, projects: prepared.map, from: names.a });
  check?.("after adopt");
  if (stop === "adopt") return { plan, prepared, bundle, adopted };
  await a.call("move.gone", { moveId });
  check?.("after gone");
  if (stop === "gone") return { plan, prepared, bundle, adopted };
  await b.call("move.live", { moveId });
  check?.("after live");
  return { plan, prepared, bundle, adopted };
}

const MAC = { id: "mac", name: "this Mac" };
const HARBOR = { id: "srv_1", name: "harbor" };

test("Bots move to a server and back with their group, chats, memory and routines, never live on both, and a repeated step does nothing twice", async () => {
  const f = fake();
  try {
    const s = await setUp();
    const { mac, srv, pilot, keel, g } = s;
    const ids = [pilot.id, keel.id];
    const check = (step: string) => once(mac, srv, ids, step);
    const there = await move(mac, srv, pilot.id, "mv_there", { a: MAC, b: HARBOR }, check);
    assert.deepEqual(there.plan.botIds.sort(), [...ids].sort(), "Keel goes with Pilot: they share a group");
    assert.deepEqual(there.plan.groupIds, [g.id]);
    assert.equal(there.plan.projects[0].origin, s.bare);
    for (const id of ids) {
      assert.ok(liveOn(srv, id), "it lives on the server");
      assert.deepEqual(mac.store.bot(id).lives, { on: "srv_1", name: "harbor", state: "gone", moveId: "mv_there", at: mac.store.bot(id).lives!.at });
    }
    // Its chats as timelines, its group in the server's clone of the project, its routine there.
    const chat = srv.store.thread(pilot.threadId);
    assert.equal(chat.providerSession, undefined, "nothing of the Mac's tool is resumed there");
    const chatThere = srv.store.timeline(pilot.threadId);
    assert.deepEqual(chatThere.slice(0, -1).map((x) => x.id), mac.store.timeline(pilot.threadId).map((x) => x.id));
    assert.deepEqual(((x) => x.kind === "botline" && [x.what, x.text])(chatThere.at(-1)!), ["note", "Pilot lives on harbor now."], "one line in its own chat says so");
    assert.ok(srv.store.threads.some((t) => t.id === g.threadId));
    const project = srv.store.project(srv.store.botGroup(g.id).projectId);
    assert.ok(project.path.startsWith(srv.bots.move.projectsDir), "cloned into Liner Projects");
    assert.equal((await git(project.path, "remote", "get-url", "origin")).trim(), s.bare);
    const r = srv.store.botRoutines.find((x) => x.id === s.routine.id)!;
    assert.deepEqual(r.when, { kind: "daily", at: "07:00", days: [1, 2, 3, 4, 5], zone: engineZone() }, "the Mac's zone goes on it");
    assert.equal(r.projectId, project.id);
    assert.equal(srv.store.bot(pilot.id).version, mac.store.bot(pilot.id).version + 1, "its next turn there opens fresh");
    assert.equal(srv.store.bot(pilot.id).epoch, 1, "one number on at the adopt");
    assert.ok(srv.store.bot(pilot.id).projectId && srv.store.project(srv.store.bot(pilot.id).projectId).path.startsWith(srv.home), "its hidden home is in the server's own folder");
    // Its first turn there opens fresh, with the conversation so far, and resumes nothing of the Mac's.
    const before = f.opened.length;
    await srv.call("thread.send", { id: pilot.threadId, text: "Are you there?" });
    await until(() => !srv.runtime.isRunning(pilot.threadId) && srv.store.thread(pilot.threadId).turns === 2, "it answered on the server");
    const opened = f.opened.slice(before);
    assert.ok(opened.length >= 1 && opened.every((o) => !o.resume), "no conversation of the Mac's tool is resumed");
    assert.match(f.texts.at(-1)!.text, /Remember that the tests run with npm test/, "it is told the conversation so far");
    // Memory and its Undo.
    const memory = await srv.call<{ lines: BotMemory[]; changes: { id: string }[] }>("bots.memory", { id: pilot.id });
    assert.deepEqual(memory.lines.map((l) => l.text), ["The tests run with npm test."]);
    const undone = await srv.call<{ lines: BotMemory[] }>("bots.undoMemory", { id: pilot.id, change: memory.changes[0].id });
    assert.deepEqual(undone.lines, [], "Undo still works there");

    // The same steps again: nothing twice.
    const again = await mac.call<MoveBundle>("move.out", { moveId: "mv_there", botIds: there.plan.botIds, to: HARBOR });
    assert.deepEqual(again.bots.map((b) => b.id), there.bundle.bots.map((b) => b.id));
    const twice = await srv.call<{ adopted: string[] }>("move.adopt", { moveId: "mv_there", bundle: there.bundle, projects: there.prepared.map, from: MAC });
    assert.deepEqual(twice.adopted.sort(), [...ids].sort());
    assert.equal(srv.store.bots.length, 2);
    assert.equal(srv.store.botGroups.length, 1);
    assert.deepEqual(await srv.call("move.holds", { moveId: "mv_there" }), { holds: true });
    await srv.call("move.live", { moveId: "mv_there" });
    assert.ok(liveOn(srv, pilot.id), "live again does nothing");
    assert.deepEqual(await mac.call("move.holds", { moveId: "mv_there" }), { holds: false, state: "gone" });
    // A bundle of bots live here already is refused under another move.
    await assert.rejects(srv.call("move.adopt", { moveId: "mv_other", bundle: { ...there.bundle, moveId: "mv_other" }, projects: there.prepared.map, from: MAC }), /lives here already/);
    check("after the repeats");

    // And back: the Mac finds its own folder by the remote, and its frozen records are replaced.
    const back = await move(srv, mac, pilot.id, "mv_back", { a: HARBOR, b: MAC }, check);
    assert.equal(back.prepared.map[project.id], s.p.id, "its own folder of the repository, not a new clone");
    for (const id of ids) {
      assert.ok(liveOn(mac, id), "it lives on the Mac again");
      assert.equal(srv.store.bot(id).lives?.state, "gone");
      assert.equal(srv.store.bot(id).lives?.name, "this Mac");
      assert.equal(mac.store.bot(id).epoch, 2, "one more number on at the adopt back");
    }
    assert.equal(mac.store.botGroup(g.id).projectId, s.p.id);
    assert.deepEqual((await mac.call<{ lines: BotMemory[] }>("bots.memory", { id: pilot.id })).lines, [], "what was undone there stays undone");
    assert.equal(mac.store.botRoutines.find((x) => x.id === s.routine.id)?.projectId, s.p.id);
    assert.deepEqual(await mac.call("move.holds", { moveId: "mv_back" }), { holds: true });
    assert.deepEqual(await mac.call("move.holds", { moveId: "mv_there" }), { holds: false }, "the Mac holds them under the move back, not the first");
  } finally {
    f.restore();
  }
});

test("A bot that answered customers on Telegram from this Mac goes on with that connection when it comes back, whatever the bundle says, and its token is never let go", async () => {
  const f = fake();
  try {
    const mac = boot();
    const srv = boot();
    srv.bots.server = { name: "harbor", zone: "UTC" };
    const tide = await makeBot(mac, { name: "Tide" });
    const mine = { way: "bot", username: "tide_bot", name: "Tide", needs: [], owner: "Ada", answers: true, mode: "self", phone: true, always: { refunds: true, complaints: true, discounts: true }, more: ["wholesale"], since: 1 };
    mac.store.putBot({ ...mac.store.bot(tide.id), telegram: mine as unknown as Bot["telegram"] });
    const dropped: string[] = [];
    (mac.bots.telegram as unknown as { tokens: { drop(id: string): void } }).tokens.drop = (id) => void dropped.push(id);
    mac.bots.telegram.start();
    const out = await move(mac, srv, tide.id, "mv_tg1", { a: MAC, b: HARBOR });
    assert.equal(out.plan.stays?.telegram?.[0], "Tide");
    assert.deepEqual([srv.store.bot(tide.id).telegram, srv.store.bot(tide.id).telegramAsk], [undefined, true], "there it offers to connect");
    // Not now, there; and a bundle that brings a connection of its own.
    await srv.call("telegram.later", { botId: tide.id });
    const plan = await srv.call<MovePlan>("move.plan", { botId: tide.id });
    const bundle = await srv.call<MoveBundle>("move.out", { moveId: "mv_tg2", botIds: plan.botIds, to: MAC });
    bundle.bots[0] = { ...bundle.bots[0], telegramAsk: true, telegram: { ...mine, username: "other_bot", owner: "Mallory" } as unknown as Bot["telegram"] };
    await mac.call("move.adopt", { moveId: "mv_tg2", bundle, projects: {}, from: HARBOR });
    await srv.call("move.gone", { moveId: "mv_tg2" });
    await mac.call("move.live", { moveId: "mv_tg2" });
    await tick(20);
    const back = mac.store.bot(tide.id);
    assert.equal(back.lives, undefined);
    // Who the owner is stands in its own file, which this test has none of.
    assert.deepEqual([back.telegram?.username, back.telegram?.mode, back.telegram?.more, back.telegram?.owner], ["tide_bot", "self", ["wholesale"], undefined], "as it left, by this Mac's own record");
    assert.equal(back.telegramAsk, undefined, "nothing to connect again");
    assert.deepEqual(dropped, [], "its token stayed all the while");
    // One that never answered customers here takes no connection from another computer.
    const gull = await makeBot(srv, { name: "Gull" });
    const other = await srv.call<MoveBundle>("move.out", { moveId: "mv_tg3", botIds: [gull.id], to: MAC });
    other.bots[0] = { ...other.bots[0], telegram: mine as unknown as Bot["telegram"] };
    await mac.call("move.adopt", { moveId: "mv_tg3", bundle: other, projects: {}, from: HARBOR });
    assert.equal(mac.store.bot(gull.id).telegram, undefined);
  } finally {
    f.restore();
  }
});

test("A frozen bot's routine never runs on the engine it left, however much time passes", async () => {
  const f = fake();
  try {
    const s = await setUp();
    await move(s.mac, s.srv, s.pilot.id, "mv_1", { a: MAC, b: HARBOR });
    const clock = { now: Date.now() + 3 * 24 * 3_600_000 };
    s.mac.bots.wakes.now = () => clock.now;
    s.mac.store.putRoutine({ ...s.mac.store.botRoutines.find((x) => x.id === s.routine.id)!, nextAt: clock.now - 60_000 });
    await s.mac.bots.wakes.tick(clock.now);
    s.mac.bots.wakes.start(clock.now);
    s.mac.bots.wakes.stop();
    await tick(60);
    assert.equal(s.mac.store.wakeRuns.filter((x) => x.routineId === s.routine.id).length, 0, "no run, missed or due, on the Mac");
  } finally {
    f.restore();
  }
});

test("Keep it here unfreezes bots whose move never reached the other side, and is refused once they are gone", async () => {
  const f = fake();
  try {
    const s = await setUp();
    const plan = await s.mac.call<MovePlan>("move.plan", { botId: s.pilot.id });
    await s.mac.call("move.out", { moveId: "mv_lost", botIds: plan.botIds, to: HARBOR });
    assert.ok(!liveOn(s.mac, s.pilot.id));
    assert.deepEqual(await s.srv.call("move.holds", { moveId: "mv_lost" }), { holds: false }, "the server never got it");
    assert.deepEqual(await s.mac.call("move.holds", { moveId: "mv_lost" }), { holds: false, state: "leaving" });
    await s.mac.call("move.keep", { moveId: "mv_lost" });
    assert.ok(liveOn(s.mac, s.pilot.id) && liveOn(s.mac, s.keel.id), "both live on the Mac again");
    // A step of that move still on its way must not be told that all is well: the server would wake them too.
    await assert.rejects(s.mac.call("move.gone", { moveId: "mv_lost" }), /Nothing is held here for that move any more/);
    await s.mac.call("thread.send", { id: s.pilot.threadId, text: "Still there?" });
    await until(() => !s.mac.runtime.isRunning(s.pilot.threadId) && s.mac.store.thread(s.pilot.threadId).turns === 2, "it answers again");

    await move(s.mac, s.srv, s.pilot.id, "mv_2", { a: MAC, b: HARBOR });
    await assert.rejects(s.mac.call("move.keep", { moveId: "mv_2" }), /lives on harbor now/);
  } finally {
    f.restore();
  }
});

test("Disown freezes the bots a move took in, after the person took them back without this engine", async () => {
  const f = fake();
  try {
    const s = await setUp();
    await move(s.mac, s.srv, s.pilot.id, "mv_1", { a: MAC, b: HARBOR });
    await s.srv.call("move.disown", { moveId: "mv_1", to: MAC });
    for (const id of [s.pilot.id, s.keel.id]) assert.deepEqual({ ...s.srv.store.bot(id).lives, at: 0 }, { on: "mac", name: "this Mac", state: "gone", moveId: "mv_1", at: 0 });
    assert.deepEqual(await s.srv.call("move.holds", { moveId: "mv_1" }), { holds: false, state: "gone" });
    await assert.rejects(s.srv.call("thread.send", { id: s.pilot.threadId, text: "Hi" }), /lives on this Mac now/);
  } finally {
    f.restore();
  }
});

test("A bundle is taken whole or not at all: a project the target doesn't have, or an id that would name a file elsewhere, is refused with nothing written", async () => {
  const f = fake();
  try {
    const s = await setUp();
    const plan = await s.mac.call<MovePlan>("move.plan", { botId: s.pilot.id });
    const bundle = await s.mac.call<MoveBundle>("move.out", { moveId: "mv_1", botIds: plan.botIds, to: HARBOR });
    await assert.rejects(s.srv.call("move.adopt", { moveId: "mv_1", bundle, projects: {}, from: MAC }), /isn't ready on harbor/);
    const bad = { ...bundle, threads: [{ ...bundle.threads[0], id: "../../evil" }] };
    await assert.rejects(s.srv.call("move.adopt", { moveId: "mv_1", bundle: bad, projects: {}, from: MAC }), /won't take/);
    assert.equal(s.srv.store.bots.length, 0);
    assert.equal(s.srv.store.threads.length, 0);
    assert.equal(s.srv.store.botMoves.length, 0);
    void (bundle.bots as Bot[]);
  } finally {
    f.restore();
  }
});

/** Every turn a server's chats have had. */
const turnsOn = (e: Engine) => e.store.threads.reduce((n, t) => n + (t.turns ?? 0), 0);

test("An adopted bot doesn't wake before live, and wakes after", async () => {
  const f = fake();
  try {
    const s = await setUp();
    const { mac, srv, pilot, keel } = s;
    const ids = [pilot.id, keel.id];
    await move(mac, srv, pilot.id, "mv_1", { a: MAC, b: HARBOR }, (step) => once(mac, srv, ids, step), "gone");
    assert.deepEqual({ ...srv.store.bot(pilot.id).lives, at: 0 }, { on: "mac", name: "this Mac", state: "arriving", moveId: "mv_1", at: 0 });
    assert.deepEqual(await srv.call("move.holds", { moveId: "mv_1" }), { holds: true, state: "arriving" });
    await assert.rejects(srv.call("thread.send", { id: pilot.threadId, text: "Hi" }), /still on its way here from this Mac/);
    // Its routine's time comes while it arrives, and the engine starts again: nothing runs.
    const r = srv.store.botRoutines.find((x) => x.id === s.routine.id)!;
    srv.store.putRoutine({ ...r, nextAt: Date.now() - 60_000 });
    const turns = turnsOn(srv);
    await srv.bots.wakes.tick();
    srv.bots.wakes.start();
    srv.bots.wakes.stop();
    srv.runtime.continueAfterRestart();
    await tick(60);
    assert.equal(srv.store.wakeRuns.filter((x) => x.routineId === s.routine.id).length, 0, "no run while it arrives");
    assert.equal(turnsOn(srv), turns, "no turn while it arrives");

    await srv.call("move.live", { moveId: "mv_1" });
    assert.ok(liveOn(srv, pilot.id) && liveOn(srv, keel.id), "they live on the server now");
    assert.deepEqual(await srv.call("move.holds", { moveId: "mv_1" }), { holds: true });
    await until(() => srv.store.wakeRuns.some((x) => x.routineId === s.routine.id), "the time that passed on the way catches up");
    await until(() => turnsOn(srv) > turns && !srv.runtime.isRunning(pilot.threadId), "its routine's turn ran on the server");
  } finally {
    f.restore();
  }
});

test("The server comes back after the bot was taken back, with a routine due, and no turn runs on the server", async () => {
  const f = fake();
  try {
    const s = await setUp();
    const { mac, srv, pilot, keel } = s;
    const ids = [pilot.id, keel.id];
    // The adopt's answer never came back (the move stuck at adopt), and the server went quiet.
    const m = await move(mac, srv, pilot.id, "mv_1", { a: MAC, b: HARBOR }, (step) => once(mac, srv, ids, step), "adopt");
    // Take it back anyway, on the Mac (servers.takeBack), while the server can't be reached.
    assert.deepEqual((await mac.bots.move.reclaim({ moveId: "mv_1", bundle: m.bundle, projects: m.prepared.map, from: HARBOR })).reclaimed.sort(), [...ids].sort());
    once(mac, srv, ids, "after the take back");
    for (const id of ids) {
      assert.ok(liveOn(mac, id), "it lives on the Mac again");
      assert.equal(mac.store.bot(id).epoch, 2, "above both copies");
      assert.equal(srv.store.bot(id).epoch, 1);
    }
    // Time passes on the server past the routine's time; it ticks and starts again before the disown arrives.
    const r = srv.store.botRoutines.find((x) => x.id === s.routine.id)!;
    const clock = { now: r.nextAt! + 60_000 };
    srv.bots.wakes.now = () => clock.now;
    srv.bots.move.now = () => clock.now;
    const turns = turnsOn(srv);
    const runs = () => srv.store.wakeRuns.filter((x) => x.routineId === s.routine.id).length;
    await srv.bots.wakes.tick(clock.now);
    srv.bots.wakes.start(clock.now);
    srv.bots.wakes.stop();
    await tick(60);
    assert.equal(runs(), 0, "nothing ran on the server before the disown");
    // The server answers again: the first thing it hears is disown, and its copy freezes for good.
    await srv.call("move.disown", { moveId: "mv_1", to: MAC });
    for (const id of ids) assert.deepEqual({ ...srv.store.bot(id).lives, at: 0 }, { on: "mac", name: "this Mac", state: "gone", moveId: "mv_1", at: 0 });
    assert.deepEqual(await srv.call("move.holds", { moveId: "mv_1" }), { holds: false, state: "gone" });
    clock.now += 24 * 3_600_000;
    await srv.bots.wakes.tick(clock.now);
    srv.bots.wakes.start(clock.now);
    srv.bots.wakes.stop();
    await tick(60);
    await assert.rejects(srv.call("move.live", { moveId: "mv_1" }), /lives on this Mac now/, "a late live wakes nothing");
    await assert.rejects(srv.call("thread.send", { id: pilot.threadId, text: "Hi" }), /lives on this Mac now/);
    assert.equal(runs(), 0, "nothing ran on the server after it");
    assert.equal(turnsOn(srv), turns, "no turn ran on the server");
    once(mac, srv, ids, "at the end");
  } finally {
    f.restore();
  }
});

test("A bundle with a lower epoch than the Mac's copy is refused", async () => {
  const f = fake();
  try {
    const s = await setUp();
    const { mac, srv, pilot, keel } = s;
    const ids = [pilot.id, keel.id];
    // The move went through on the server, but the answer to live never came: the person took it back anyway.
    const m = await move(mac, srv, pilot.id, "mv_1", { a: MAC, b: HARBOR });
    await mac.bots.move.reclaim({ moveId: "mv_1", bundle: m.bundle, projects: m.prepared.map, from: HARBOR });
    for (const id of ids) assert.equal(mac.store.bot(id).epoch, 2);
    // The Mac starts moving it again, so its copy is frozen; the server, which never heard the disown, gives its own copy.
    const plan = await mac.call<MovePlan>("move.plan", { botId: pilot.id });
    await mac.call("move.out", { moveId: "mv_2", botIds: plan.botIds, to: HARBOR });
    const stale = await srv.call<MoveBundle>("move.out", { moveId: "mv_stale", botIds: ids, to: MAC });
    assert.deepEqual(stale.bots.map((b) => b.epoch), [1, 1]);
    const prepared = await mac.call<{ map: Record<string, string> }>("move.prepare", { projects: stale.work });
    await assert.rejects(mac.call("move.adopt", { moveId: "mv_stale", bundle: stale, projects: prepared.map, from: HARBOR }), /The Pilot here is newer than the one harbor has/);
    for (const id of ids) {
      assert.equal(mac.store.bot(id).lives?.moveId, "mv_2", "nothing of the stale bundle was written");
      assert.equal(mac.store.bot(id).epoch, 2);
    }
    assert.ok(!mac.store.botMoves.some((x) => x.id === "mv_stale"));
  } finally {
    f.restore();
  }
});

test("A bot whose group has ended moves to the server without that group's work, which the server would refuse the move for", async () => {
  const f = fake();
  try {
    const s = await setUp();
    const { mac, srv, pilot, g } = s;
    const at = Date.now();
    mac.store.putTask({ id: "task_old", botId: pilot.id, key: "g-old-lead", title: "Read the form", brief: "Read the login form.", projectId: s.p.id, state: "done", groupId: g.id, createdAt: at, endedAt: at });
    mac.store.putTask({ id: "task_own", botId: pilot.id, key: "own", title: "Its own job", brief: "Do its own job.", projectId: s.p.id, state: "done", createdAt: at, endedAt: at });
    await mac.call("botGroups.end", { id: g.id });
    const there = await move(mac, srv, pilot.id, "mv_ended", { a: MAC, b: HARBOR });
    assert.deepEqual(there.plan.botIds, [pilot.id], "it goes alone, as its group ended");
    assert.ok(liveOn(srv, pilot.id));
    assert.deepEqual(srv.store.botTasks.map((t) => t.id), ["task_own"], "its own work goes along as history");
    assert.ok(mac.store.botTasks.some((t) => t.id === "task_old"), "the group's stays with the group");
  } finally {
    f.restore();
  }
});

test("The projects ticked for a bot go with it and come back: found by their remote there, never cloned for it, and kept for the way back when they aren't", async () => {
  const f = fake();
  try {
    const mac = boot();
    const srv = boot();
    (srv.env as NodeJS.ProcessEnv).LINER_ALLOW_LOCAL_ORIGIN = "1";
    srv.bots.move.projectsDir = join(temp("srv"), "Liner Projects");
    const [a, b] = [await origin(), await origin()];
    const both = await addProject(mac, a.mine);
    const macOnly = await addProject(mac, b.mine);
    const noRemote = await addProject(mac, await repo());
    const unticked = await addProject(mac, await repo());
    const theirs = join(temp("srvclone"), "tide");
    await git(temp("y"), "clone", "-q", a.bare, theirs);
    const there = await addProject(srv, theirs);
    const bot = await makeBot(mac, { name: "Pilot" });
    await mac.call("bots.update", { id: bot.id, folders: [both.id, macOnly.id, noRemote.id] });
    const M = { id: "mac", name: "This Mac" };
    const S = { id: "srv", name: "harbor" };
    // A project with no remote that is only ticked doesn't stop the move, as one the bot's routine works in does.
    await move(mac, srv, bot.id, "mv_f1", { a: M, b: S });
    assert.deepEqual(srv.store.bot(bot.id).folders, [there.id, macOnly.id, noRemote.id]);
    assert.deepEqual(srv.bots.projects(srv.store.bot(bot.id)).map((p) => p.id), [there.id]);
    assert.equal(srv.store.projects.filter((p) => !p.kind).length, 1, "nothing is cloned only for the list");
    // The person's tick on the server keeps what the server doesn't know; an id that names another project of the Mac's is not let in.
    await srv.call("bots.update", { id: bot.id, folders: [there.id, macOnly.id, noRemote.id] });
    srv.store.putBot({ ...srv.store.bot(bot.id), folders: [...srv.store.bot(bot.id).folders!, unticked.id] });
    await move(srv, mac, bot.id, "mv_f2", { a: S, b: M });
    assert.deepEqual(mac.store.bot(bot.id).folders, [both.id, macOnly.id, noRemote.id]);
    assert.deepEqual(mac.bots.projects(mac.store.bot(bot.id)).map((p) => p.id).sort(), [both.id, macOnly.id, noRemote.id].sort());
    // A list lost on the way isn't every project.
    await move(mac, srv, bot.id, "mv_f3", { a: M, b: S });
    const { folders: _f, ...open } = srv.store.bot(bot.id);
    srv.store.putBot(open);
    await move(srv, mac, bot.id, "mv_f4", { a: S, b: M });
    assert.deepEqual(mac.store.bot(bot.id).folders, [both.id, macOnly.id, noRemote.id]);
  } finally {
    f.restore();
  }
});

test("A move whose files can't be written is refused in words, and the bot and all its files stay where they were", async () => {
  const f = fake();
  try {
    const mac = boot();
    const srv = boot();
    srv.bots.server = { name: "harbor", zone: "UTC" };
    const b = await makeBot(mac, { name: "Pilot" });
    const add = (e: Engine, name: string, words: string) => e.call("bots.addFile", { id: b.id, name, data: Buffer.from(words).toString("base64") });
    for (const n of ["a-notes.txt", "price list.csv"]) await add(mac, n, `first ${n}`.repeat(n.startsWith("price") ? 100_000 : 1));
    await mac.bots.call(b.threadId, "bot_remember", { fact: "Ships on Fridays." });
    await move(mac, srv, b.id, "mv_there", { a: MAC, b: HARBOR });
    const names = async (e: Engine) => (await e.call<BotFile[]>("bots.files", { id: b.id })).map((x) => x.name);
    assert.deepEqual(await names(srv), ["a-notes.txt", "price list.csv"]);
    await add(srv, "z-last.txt", "written on the server");

    // On the way back the Mac's disk has room for small files only.
    const dir = botDir(mac.home, b.id);
    const write = fs.writeFileSync;
    const full = mock.method(fs, "writeFileSync", (...a: Parameters<typeof fs.writeFileSync>) => {
      if ((a[1] as { length: number }).length > 1_000_000) throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
      return write(...a);
    });
    syncBuiltinESMExports();
    try {
      await assert.rejects(move(srv, mac, b.id, "mv_back", { a: HARBOR, b: MAC }), /There isn't enough room on .+ for the files of Pilot, so it stays on harbor\./);
    } finally {
      full.mock.restore();
      syncBuiltinESMExports();
    }
    assert.equal(mac.store.bot(b.id).lives?.state, "gone", "it didn't come back");
    assert.deepEqual(fs.readdirSync(join(dir, "files")).sort(), ["a-notes.txt", "price list.csv"], "what the Mac's copy had is as it was");
    assert.equal(fs.statSync(join(dir, "files", "price list.csv")).size, 2_000_000);
    assert.deepEqual(await names(srv), ["a-notes.txt", "price list.csv", "z-last.txt"]);
    await srv.call("move.keep", { moveId: "mv_back" });
    assert.ok(liveOn(srv, b.id), "and it goes on there");

    // With room again it comes, with all of them.
    await move(srv, mac, b.id, "mv_again", { a: HARBOR, b: MAC });
    assert.deepEqual(await names(mac), ["a-notes.txt", "price list.csv", "z-last.txt"]);
    assert.ok(!fs.readdirSync(dir).some((n) => /\.(?:new|old)$/.test(n)));
  } finally {
    f.restore();
  }
});

test("Of a bundle's files a name no bot could have is left out and the rest come, and a disk with no room is said as that", async () => {
  const f = fake();
  try {
    const mac = boot();
    const srv = boot();
    srv.bots.server = { name: "harbor", zone: "UTC" };
    const b = await makeBot(mac, { name: "Pilot" });
    await mac.call("bots.addFile", { id: b.id, name: "good.txt", data: Buffer.from("good").toString("base64") });
    await mac.bots.call(b.threadId, "bot_remember", { fact: "Ships on Fridays." });
    const plan = await mac.call<MovePlan>("move.plan", { botId: b.id });
    const bundle = await mac.call<MoveBundle>("move.out", { moveId: "mv1", botIds: plan.botIds, to: HARBOR });
    (bundle.kit![b.id] as { files: { name: string; data: string }[] }).files.unshift({ name: "../../state.json", data: "eA==" });
    const adopt = () => srv.call("move.adopt", { moveId: "mv1", bundle, projects: {}, from: MAC });
    const { unpack } = srv.bots.kit;
    srv.bots.kit.unpack = () => {
      throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    };
    await assert.rejects(adopt(), /^Error: There isn't enough room on harbor for the files of Pilot, so it stays on this Mac\.$/);
    assert.deepEqual([srv.store.bots, srv.store.projects.filter((p) => p.kind === "bot")], [[], []], "nothing of it is there");
    srv.bots.kit.unpack = unpack;
    // Its files fit and its memory doesn't: the files go again, as nobody would know they are there.
    const write = fs.writeFileSync;
    const full = mock.method(fs, "writeFileSync", (...a: Parameters<typeof fs.writeFileSync>) => {
      if (String(a[1]).startsWith('{"lines"')) throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
      return write(...a);
    });
    syncBuiltinESMExports();
    try {
      await assert.rejects(adopt(), /There isn't enough room on harbor/);
    } finally {
      full.mock.restore();
      syncBuiltinESMExports();
    }
    assert.ok(!fs.existsSync(botDir(srv.home, b.id)));
    await adopt();
    assert.deepEqual((await srv.call<BotFile[]>("bots.files", { id: b.id })).map((x) => x.name), ["good.txt"]);
  } finally {
    f.restore();
  }
});

test("A bot the person keeps on this Mac stays that way through a move there and back, and no bundle says it or takes it away", async () => {
  const f = fake();
  try {
    const mac = boot();
    const srv = boot();
    srv.bots.server = { name: "harbor", zone: "UTC" };
    const [tide, gull] = [await makeBot(mac, { name: "Tide" }), await makeBot(mac, { name: "Gull" })];
    mac.store.putBot({ ...mac.store.bot(tide.id), staysHere: true });
    const there = await move(mac, srv, tide.id, "mv_stay1", { a: MAC, b: HARBOR });
    assert.equal("staysHere" in there.bundle.bots[0], false);
    assert.equal(srv.store.bot(tide.id).staysHere, undefined);
    await move(srv, mac, tide.id, "mv_stay2", { a: HARBOR, b: MAC });
    assert.equal(mac.store.bot(tide.id).staysHere, true);
    // Taken off while it lived there, it is off when it comes back; and one that never had it gets it from nobody.
    await move(mac, srv, gull.id, "mv_stay3", { a: MAC, b: HARBOR });
    srv.store.putBot({ ...srv.store.bot(gull.id), staysHere: true });
    const plan = await srv.call<MovePlan>("move.plan", { botId: gull.id });
    const bundle = await srv.call<MoveBundle>("move.out", { moveId: "mv_stay4", botIds: plan.botIds, to: MAC });
    bundle.bots[0] = { ...bundle.bots[0], staysHere: true };
    await mac.call("move.adopt", { moveId: "mv_stay4", bundle, projects: {}, from: HARBOR });
    await srv.call("move.gone", { moveId: "mv_stay4" });
    await mac.call("move.live", { moveId: "mv_stay4" });
    assert.equal(mac.store.bot(gull.id).staysHere, undefined);
    // Its chat says where it is, once for each move, however often the last step is asked.
    await mac.call("move.live", { moveId: "mv_stay4" });
    // By the name the Mac has for that computer, where it says one: a server knows only what it calls itself.
    const bundle5 = await mac.call<MoveBundle>("move.out", { moveId: "mv_stay5", botIds: [tide.id], to: HARBOR });
    await srv.call("move.adopt", { moveId: "mv_stay5", bundle: bundle5, projects: {}, from: MAC });
    await mac.call("move.gone", { moveId: "mv_stay5" });
    await srv.call("move.live", { moveId: "mv_stay5", name: "my\u202e box" });
    assert.equal(((x) => x.kind === "botline" && x.text)(srv.store.timeline(tide.threadId).at(-1)!), "Tide lives on my box now.");
    assert.deepEqual(mac.store.timeline(gull.threadId).flatMap((x) => (x.kind === "botline" && x.what === "note" ? [x.text] : [])), ["Gull lives on harbor now.", "Gull is back on this Mac."]);
  } finally {
    f.restore();
  }
});

test("A Telegram support bot that comes from a computer that didn't say so yet is known as one where it arrives", async () => {
  const f = fake();
  try {
    const mac = boot();
    const srv = boot();
    srv.bots.server = { name: "harbor", zone: "UTC" };
    const rina = await mac.call<Bot>("bots.create", { name: "Rina", face: { shape: "round", tint: "teal" }, agent: "@claude:claude-opus-5-5", job: "Sell cups.", role: "telegram-support", hello: false });
    const { forCustomers: _f, telegramAsk: _t, ...old } = mac.store.bot(rina.id);
    mac.store.putBot(old);
    const there = await move(mac, srv, rina.id, "mv_cust1", { a: MAC, b: HARBOR });
    assert.equal("forCustomers" in there.bundle.bots[0], false);
    assert.equal(srv.store.bot(rina.id).forCustomers, true);
  } finally {
    f.restore();
  }
});

test("Your main bot moves to a server and back as any bot does, and is your main bot there: black and white, with its own tools, and still without a name until you say one", async () => {
  const f = fake();
  try {
    const mac = boot();
    const srv = boot();
    srv.bots.server = { name: "harbor", zone: "UTC" };
    const main = await mac.call<Bot>("bots.create", { main: true, face: { shape: "round", tint: "red" }, agent: "@claude:claude-opus-5-5" });
    await until(() => !mac.runtime.isRunning(main.threadId) && mac.store.thread(main.threadId).turns === 1, "its hello");
    const gull = await makeBot(mac, { name: "Gull" });
    const there = await move(mac, srv, main.id, "mv_main1", { a: MAC, b: HARBOR }, (step) => once(mac, srv, [main.id], step));
    assert.deepEqual(there.plan.botIds, [main.id], "the others stay where they are");
    const b = srv.store.bot(main.id);
    assert.deepEqual([b.main, b.unnamed, b.face.tint, b.lives], [true, true, "ink", undefined]);
    const tools = new AgentTools(srv.store, {});
    tools.url = "http://127.0.0.1:1";
    assert.equal(tools.serverFor(main.threadId)!.env[BOT_ENV], "main");
    // It is the one you have, wherever it lives: this Mac makes no second one meanwhile.
    await assert.rejects(async () => mac.call("bots.create", { main: true, face: b.face, agent: gull.agent }), /is your main bot already/);
    await move(srv, mac, main.id, "mv_main2", { a: HARBOR, b: MAC }, (step) => once(mac, srv, [main.id], step));
    assert.deepEqual([mac.store.bot(main.id).main, mac.store.bot(main.id).lives], [true, undefined]);
  } finally {
    f.restore();
  }
});
