/*
  One engine owns a bot (step 5): a bot that moved to another computer stays here frozen (Bot.lives), and nothing of it starts
  or changes here. Each gate in its own test: what comes back, routines, Run now, waits, messages into its chat and its group's,
  the person's presses, and a restart. Claude Code is faked (bots-stand-in.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bot, BotLives, BotWait } from "../../contracts/src/index.ts";
import { addProject, bootWithGroups as boot, fake, makeBot, makeGroup, repo, tick, until, type Engine } from "./bots-stand-in.ts";
import { addRoutine, rig, routineOf, runsOf, said } from "./bots-wakes-rig.ts";

const LIVES = /lives on harbor now|is moving to harbor now/;

/** Freezes a bot as a move's out step does. */
const freeze = (e: Engine, id: string, state: BotLives["state"] = "gone") => e.store.putBot({ ...e.store.bot(id), lives: { on: "srv_1", name: "harbor", state, moveId: "mv_1", at: Date.now() } });

test("A frozen bot is given nothing that came back to its chat, and its routine doesn't run here when its time passes", async () => {
  const r = await rig();
  try {
    const routine = await addRoutine(r.e, r.bot.id, { when: { kind: "every", minutes: 60 } });
    freeze(r.e, r.bot.id);
    const turns = r.e.store.thread(r.bot.threadId).turns;
    r.e.store.putItem(r.bot.threadId, { kind: "result", id: "res_x", turn: turns, at: Date.now(), taskId: "task_x", title: "Fix it", state: "done", text: "Done." });
    assert.equal(r.e.bots.deliver(r.bot.id, true), false, "what came back waits for the computer it lives on");
    r.clock.now += 3 * 3_600_000;
    await r.e.bots.wakes.tick(r.clock.now);
    await tick(60);
    assert.equal(runsOf(r.e, routine.id).length, 0, "no run was made for it");
    assert.equal(r.e.store.thread(r.bot.threadId).turns, turns, "no turn ran");
    await assert.rejects(r.e.call("bots.runRoutine", { id: routine.id }), LIVES);
    await assert.rejects(r.e.call("bots.updateRoutine", { id: routine.id, on: false }), LIVES);
    await assert.rejects(r.e.call("bots.removeRoutine", { id: routine.id }), LIVES);
    assert.equal(routineOf(r.e, routine.id).on, true, "its routine is as it left it");
  } finally {
    r.f.restore();
  }
});

test("A frozen bot's wait wakes nothing, and End it now and Drop are refused with where it lives", async () => {
  const r = await rig();
  try {
    await r.e.bots.call(r.bot.threadId, "bot_wait", { for: "the build", request: "Look at the build." });
    const w = r.e.store.botWaits[0] as BotWait;
    const key = (await import("node:fs")).readFileSync(`${r.e.bots.wakes.dir}/${w.id}.key`, "utf8").split(": ")[1].trim();
    assert.equal(r.e.bots.wakes.knows(w.id, key), 200, "its key is good while it lives here");
    freeze(r.e, r.bot.id, "leaving");
    assert.equal(r.e.bots.wakes.knows(w.id, key), 404);
    assert.equal(r.e.bots.wakes.woke(w.id, "done"), 404);
    await assert.rejects(r.e.call("bots.endWait", { id: w.id, words: "done" }), LIVES);
    await assert.rejects(r.e.call("bots.dropWait", { id: w.id }), LIVES);
    assert.equal(r.e.store.wakeRuns.length, 0);
  } finally {
    r.f.restore();
  }
});

test("A message the person sends into a frozen bot's chat, or into a group chat one of its bots moved with, is refused with where it lives", async () => {
  const f = fake();
  try {
    const e = boot();
    const p = await addProject(e, await repo());
    const pilot = await makeBot(e, { name: "Pilot" });
    const keel = await makeBot(e, { name: "Keel" });
    const g = await makeGroup(e, pilot, p.id, "Fix the login form", { others: [keel], helper: false });
    await until(() => !e.runtime.isRunning(g.threadId) && e.store.thread(g.threadId).turns === 1, "the lead answered");
    freeze(e, keel.id);
    await assert.rejects(e.call("thread.send", { id: keel.threadId, text: "Hello" }), /Keel lives on harbor now/);
    await assert.rejects(e.call("thread.send", { id: g.threadId, text: "Go on" }), /Keel lives on harbor now/);
    await assert.rejects(e.call("botGroups.say", { id: g.id, to: "Pilot", text: "Hi" }), /Keel lives on harbor now/);
    await assert.rejects(e.call("botGroups.start", { id: g.id }), /Keel lives on harbor now/);
    await assert.rejects(e.call("botGroups.update", { id: g.id, name: "New" }), /Keel lives on harbor now/);
    await assert.rejects(e.call("botGroups.create", { leadId: keel.id, projectId: p.id, text: "Another" }), /Keel lives on harbor now/);
    // Pilot's own chat isn't the group's: it still talks.
    await e.call("thread.send", { id: pilot.threadId, text: "Hello" });
    await until(() => !e.runtime.isRunning(pilot.threadId) && e.store.thread(pilot.threadId).turns >= 1, "Pilot answered in its own chat");
  } finally {
    f.restore();
  }
});

test("Every press that changes a frozen bot is refused with where it lives, and reading it still works", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await makeBot(e, { name: "Pilot" });
    await until(() => !e.runtime.isRunning(bot.threadId), "its first turn ended");
    freeze(e, bot.id);
    for (const [method, params] of [
      ["bots.update", { id: bot.id, name: "Other" }],
      ["bots.update", { id: bot.id, paused: true }],
      ["bots.undoJob", { id: bot.id }],
      ["bots.forget", { id: bot.id, line: "x" }],
      ["bots.undoMemory", { id: bot.id, change: "x" }],
      ["bots.remove", { id: bot.id }],
      ["bots.addRoutine", { botId: bot.id, title: "T", what: "Do it.", when: { kind: "every", minutes: 60 } }],
    ] as const)
      await assert.rejects(e.call(method, params), /Pilot lives on harbor now/, method);
    assert.deepEqual(await e.call("bots.memory", { id: bot.id }), { lines: [], changes: [] });
    assert.equal(e.store.bot(bot.id).name, "Pilot");
    assert.ok(e.store.bot(bot.id).lives, "still frozen");
  } finally {
    f.restore();
  }
});

test("After a restart a frozen bot's cut turn doesn't carry on, and it isn't greeted or given anything", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await makeBot(e, { name: "Pilot" });
    await e.call("thread.send", { id: bot.threadId, text: "Hello" });
    await until(() => !e.runtime.isRunning(bot.threadId) && e.store.thread(bot.threadId).turns === 1, "its first turn ended");
    const t = e.store.thread(bot.threadId);
    e.store.putItem(bot.threadId, { kind: "turn", id: "it_cut", turn: 2, at: Date.now(), agent: t.agent, model: "claude:claude-opus-5-5", status: "stopped" });
    e.store.patchThread(bot.threadId, { turns: 2, status: "idle", unread: true });
    freeze(e, bot.id);
    e.store.flush();
    const again = boot(e.home);
    assert.deepEqual(again.runtime.continueAfterRestart(), [], "nothing carries on");
    again.bots.start();
    await tick(80);
    assert.equal(again.runtime.isRunning(bot.threadId), false);
    assert.equal(again.store.thread(bot.threadId).turns, 2);
    assert.equal((again.store.bot(bot.id) as Bot).lives?.name, "harbor");
  } finally {
    f.restore();
  }
});

test("A frozen bot's tools refuse from its chat, should a turn of it ever run", async () => {
  const r = await rig();
  try {
    freeze(r.e, r.bot.id);
    const out = await r.e.bots.call(r.bot.threadId, "bot_status", {});
    assert.equal(out.isError, true);
    assert.match(said(out), LIVES);
  } finally {
    r.f.restore();
  }
});
