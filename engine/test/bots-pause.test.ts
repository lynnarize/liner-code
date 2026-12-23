/*
  Pause all bots (bot-pause.ts): one press stops every bot's running turn where it is, not as an error, and holds routines, checks,
  waits and work in line; the person's own sessions and what a bot asked them stay; it is kept on disk, so a restart changes
  nothing; Resume carries on what was cut and gives each routine one run at most for all it missed. Claude Code is faked.
  Run with `node --test engine/test/bots-pause.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Bot, BotsPause } from "../../contracts/src/index.ts";
import { BotPause, PAUSED_AFTER } from "../src/bot-pause.ts";
import { addProject, boot, fake, Gates, makeBot, repo, resultsIn, tick, until, within, type Engine } from "./bots-stand-in.ts";
import { addRoutine, HOUR, rig, routineOf, runsOf, WEDNESDAY } from "./bots-wakes-rig.ts";

const pause = (e: Engine) => e.call<BotsPause | null>("bots.pauseAll", { on: true });
const resume = (e: Engine) => e.call<null>("bots.pauseAll", { on: false });
/** A turn that goes on until it is stopped or the test lets it end. */
const held = (gates: Gates) => async (signal: AbortSignal) => {
  await gates.wait(signal);
};
const work = (e: Engine, botId: string, project: string, id = "tidy") => e.bots.call(e.store.bot(botId).threadId, "bot_work", { id, title: `The ${id} work`, brief: "Tidy the folder and say what changed.", project });
const lastTurn = (e: Engine, id: string) => {
  const x = e.store.timeline(id).findLast((i) => i.kind === "turn");
  return x?.kind === "turn" ? x.status : undefined;
};

test("Pause all stops a bot's running chat and work where they are, without an error or an end, and Resume carries both on", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  try {
    e.bots.pause.gapMs = 5;
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await work(e, bot.id, p.id);
    await until(() => f.texts.length === 1, "the work's turn");
    void e.call("thread.send", { id: bot.threadId, text: "How is it going?" });
    await until(() => f.texts.length === 2, "the chat's turn");
    const task = () => e.store.botTasks[0];
    const s = await pause(e);
    assert.deepEqual(s?.stopped, [bot.id]);
    await until(() => !e.runtime.isRunning(bot.threadId) && !e.runtime.isRunning(task().threadId!), "both turns to stop");
    for (const id of [bot.threadId, task().threadId!]) {
      assert.equal(lastTurn(e, id), "stopped");
      assert.notEqual(e.store.thread(id).status, "error");
      assert.ok(!e.store.timeline(id).some((x) => x.kind === "error" || (x.kind === "notice" && x.text === "You stopped this turn.")), "nothing says it failed or that the person stopped this one");
    }
    assert.equal(task().state, "working", "its work hasn't ended");
    assert.equal(task().held, true);
    assert.equal(resultsIn(e, bot.threadId).length, 0);
    await tick(40);
    assert.equal(f.texts.length, 2, "nothing goes while paused");
    assert.ok(!e.store.thread(bot.threadId).unread, "a turn the person's own press ended is no news");
    await resume(e);
    await until(() => f.texts.length === 4, "both go on");
    assert.match(f.texts[2].text + f.texts[3].text, /the person paused all bots while you worked/);
    assert.equal(e.store.timeline(bot.threadId).filter((x) => x.kind === "user").length, 1, "carrying on is no message of the person's");
    for (let i = 0; i < 6; i++) gates.open();
    await until(() => task().state === "done", "the work to end");
    assert.equal(task().held, undefined);
  } finally {
    f.restore();
  }
});

test("The person's own session goes on through Pause all, and so does their message to a paused bot, for that turn", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  try {
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    const mine = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5" });
    void e.call("thread.send", { id: mine.id, text: "Look at a.txt" });
    await until(() => f.texts.length === 1, "my turn");
    await pause(e);
    await tick(30);
    assert.ok(e.runtime.isRunning(mine.id), "the person's session is never touched");
    void e.call("thread.send", { id: bot.threadId, text: "Are you there?" });
    await until(() => f.texts.length === 2, "the bot answers the person");
    // The work it starts in that turn waits: only the person's words woke it.
    await work(e, bot.id, p.id);
    assert.equal(e.store.botTasks[0].state, "line");
    assert.equal(e.store.botTasks[0].after, PAUSED_AFTER);
    gates.open();
    gates.open();
    await until(() => !e.runtime.isRunning(bot.threadId) && !e.runtime.isRunning(mine.id), "both to end");
    assert.equal(lastTurn(e, mine.id), "done");
    assert.equal(lastTurn(e, bot.threadId), "done");
    await tick(30);
    assert.equal(e.store.botTasks[0].state, "line", "its work still waits for Resume");
    gates.open();
    await resume(e);
    await until(() => e.store.botTasks[0].state !== "line", "the work to start");
  } finally {
    gates.open();
    f.restore();
  }
});

test("A turn that waits on the person's answer keeps its question through Pause all", async () => {
  const f = fake(async (_t, sink) => {
    const a = await sink.approve({ tool: "Bash", title: "Push it", risk: "high", fields: [{ label: "Command", value: "git push --force" }] } as never, new AbortController().signal);
    sink.text(a.allow ? "Pushed." : "Left it.");
  });
  const e = boot();
  try {
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await work(e, bot.id, p.id);
    const asking = () => e.store.botTasks[0]?.threadId && e.store.timeline(e.store.botTasks[0].threadId).find((x) => x.kind === "approval" && x.state === "asking");
    await until(() => Boolean(asking()), "it to ask");
    await pause(e);
    await tick(40);
    assert.ok(asking(), "the ask is still the person's to answer");
    assert.ok(e.runtime.isRunning(e.store.botTasks[0].threadId!));
  } finally {
    f.restore();
  }
});

test("Pause all is kept over a restart: nothing of a bot goes until Resume, which then finishes the work once", async () => {
  const gates = new Gates();
  let f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  const p = await addProject(e, await repo());
  const bot = await makeBot(e);
  await work(e, bot.id, p.id);
  await until(() => f.texts.length === 1, "the work's turn");
  await pause(e);
  await until(() => !e.runtime.isRunning(e.store.botTasks[0].threadId!), "it to stop");
  e.store.flush();
  await within(e.runtime.shutdown(), "the engine to stop");
  f.restore();
  f = fake((_t, sink) => sink.text("Done now."));
  const e2 = boot(e.home);
  try {
    assert.ok(e2.bots.pause.on, "still paused");
    e2.runtime.continueAfterRestart();
    e2.bots.start();
    await tick(60);
    assert.equal(f.texts.length, 0, "nothing went by itself");
    assert.equal(e2.store.botTasks[0].state, "working");
    await resume(e2);
    assert.equal(existsSync(join(e.home, "bots-paused.json")), false);
    await until(() => e2.store.botTasks[0].state === "done", "the work to end");
    assert.equal(resultsIn(e2, bot.threadId).length, 1);
  } finally {
    e2.bots.wakes.stop();
    f.restore();
  }
});

test("Routines and checks hold while paused, and Resume gives a routine one run for all the times it missed", async () => {
  const r = await rig((_t, sink) => sink.text("Morning."));
  try {
    r.e.bots.pause.gapMs = 5;
    let checks = 0;
    r.e.bots.wakes.run = async () => (checks++, { code: 0, stdout: "", stderr: "" });
    const every = await addRoutine(r.e, r.bot.id, { when: { kind: "every", minutes: 60 } });
    const skips = await addRoutine(r.e, r.bot.id, { title: "Skips", when: { kind: "every", minutes: 60 }, missed: "skip" });
    await addRoutine(r.e, r.bot.id, { title: "Watch", when: { kind: "check", command: ["true"], minutes: 15 } });
    await pause(r.e);
    for (let h = 1; h <= 5; h++) {
      r.clock.now = WEDNESDAY + h * HOUR + 1000;
      await r.e.bots.wakes.tick(r.clock.now);
    }
    assert.equal(r.f.texts.length, 0);
    assert.equal(checks, 0);
    await assert.rejects(r.e.call("bots.runRoutine", { id: every.id }), /All bots are paused/);
    await resume(r.e);
    await until(() => runsOf(r.e, every.id).at(-1)?.state === "posted", "the one run");
    const runs = runsOf(r.e, every.id);
    assert.equal(runs.length, 1, "five missed times are one run");
    assert.equal(runs[0].joined, 5);
    assert.equal(runsOf(r.e, skips.id)[0].state, "skipped");
    assert.match(runsOf(r.e, skips.id)[0].note ?? "", /while all bots were paused/);
    assert.ok(routineOf(r.e, every.id).nextAt! > r.clock.now, "its rhythm goes on from here");
  } finally {
    r.f.restore();
  }
});

test("A routine's run that Pause all cuts is due again and goes on with Resume, and doesn't count as a failure", async () => {
  const gates = new Gates();
  const r = await rig(async (_t, sink, signal) => (await gates.wait(signal), sink.text("Morning.")));
  try {
    r.e.bots.pause.gapMs = 5;
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.call("bots.runRoutine", { id: rt.id });
    await until(() => r.f.texts.length === 1, "its turn");
    await pause(r.e);
    await until(() => runsOf(r.e, rt.id)[0].state === "due", "the run to be due again");
    await tick(40);
    assert.equal(r.f.texts.length, 1);
    gates.open();
    gates.open();
    await resume(r.e);
    await until(() => runsOf(r.e, rt.id)[0].state === "posted", "it to post");
    assert.equal(runsOf(r.e, rt.id).length, 1);
    assert.deepEqual(routineOf(r.e, rt.id).failures, []);
    assert.equal(r.f.texts.length, 2, "one turn went on, not two");
  } finally {
    r.f.restore();
  }
});

test("Resume lets the bots go one after another, not all in one moment", async () => {
  const f = fake((_t, sink) => sink.text("Done."));
  const e = boot();
  try {
    e.bots.pause.gapMs = 60_000;
    const p = await addProject(e, await repo());
    const a = await makeBot(e, { name: "Keel" });
    const b = await makeBot(e, { name: "Pilot" });
    await pause(e);
    await work(e, a.id, p.id, "one");
    await work(e, b.id, p.id, "two");
    await resume(e);
    await until(() => e.store.botTasks.find((t) => t.botId === a.id)?.state === "done", "the first bot's work");
    assert.equal(e.store.botTasks.find((t) => t.botId === b.id)?.state, "line", "the second waits its turn");
    assert.ok(e.bots.pause.holds(b.id));
    assert.ok(!e.bots.pause.on);
  } finally {
    f.restore();
  }
});

test("Quitting between Resume and the last bot's turn to go loses nothing: the next start finishes it, and the file goes with the last", async () => {
  const gates = new Gates();
  let f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  const p = await addProject(e, await repo());
  const a = await makeBot(e, { name: "Keel" });
  const b = await makeBot(e, { name: "Pilot" });
  await work(e, a.id, p.id, "one");
  await work(e, b.id, p.id, "two");
  await until(() => f.texts.length === 2, "both at work");
  await pause(e);
  await until(() => e.store.botTasks.every((t) => !e.runtime.isRunning(t.threadId!)), "both to stop");
  await resume(e);
  await until(() => f.texts.length === 3, "the first to go on");
  assert.ok(existsSync(join(e.home, "bots-paused.json")), "what is left is still on disk");
  assert.equal(e.bots.pause.state, undefined, "but the app hears they run");
  e.store.flush();
  await within(e.runtime.shutdown(), "the engine to stop");
  f.restore();
  f = fake((_t, sink) => sink.text("Done now."));
  const e2 = boot(e.home);
  e2.bots.pause.gapMs = 5;
  try {
    e2.runtime.continueAfterRestart();
    e2.bots.start();
    await until(() => e2.store.botTasks.every((t) => t.state === "done" && !t.held), "both to end");
    await until(() => !existsSync(join(e.home, "bots-paused.json")), "the file to go");
    assert.equal(resultsIn(e2, b.threadId).length, 1);
  } finally {
    e2.bots.wakes.stop();
    f.restore();
  }
});

test("Paused again before every bot had gone on, the last pause's work is this one's too, also after a quit", async () => {
  const gates = new Gates();
  let f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  const p = await addProject(e, await repo());
  const a = await makeBot(e, { name: "Keel" });
  const b = await makeBot(e, { name: "Pilot" });
  await work(e, a.id, p.id, "one");
  await work(e, b.id, p.id, "two");
  await until(() => f.texts.length === 2, "both at work");
  await pause(e);
  await until(() => e.store.botTasks.every((t) => !e.runtime.isRunning(t.threadId!)), "both to stop");
  await resume(e);
  await pause(e);
  e.store.flush();
  await within(e.runtime.shutdown(), "the engine to stop");
  f.restore();
  f = fake((_t, sink) => sink.text("Done now."));
  const e2 = boot(e.home);
  e2.bots.pause.gapMs = 5;
  try {
    e2.bots.start();
    await tick(40);
    assert.ok(e2.bots.pause.on);
    await resume(e2);
    await until(() => e2.store.botTasks.every((t) => t.state === "done"), "both to end");
  } finally {
    e2.bots.wakes.stop();
    f.restore();
  }
});

test("A bot the person paused on its own stays paused through Resume all, and goes on from where it was once they turn it on", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  try {
    e.bots.pause.gapMs = 5;
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await work(e, bot.id, p.id);
    void e.call("thread.send", { id: bot.threadId, text: "Hello there" });
    await until(() => f.texts.length === 2, "its chat and its work");
    await pause(e);
    await until(() => !e.runtime.isRunning(bot.threadId) && !e.runtime.isRunning(e.store.botTasks[0].threadId!), "both to stop");
    await e.call("bots.update", { id: bot.id, paused: true });
    await resume(e);
    await tick(80);
    assert.equal(f.texts.length, 2, "nothing of it goes");
    assert.equal(e.store.botTasks[0].held, true);
    await e.call("bots.update", { id: bot.id, paused: false });
    await until(() => f.texts.length === 4, "both to go on");
    for (let i = 0; i < 6; i++) gates.open();
    await until(() => e.store.botTasks[0].state === "done", "the work to end");
  } finally {
    f.restore();
  }
});

test("Agents a bot's work left at work after its turn stop with Pause all, count its bot as stopped, and the work goes on with Resume", async () => {
  let n = 0;
  const f = fake((_t, sink) => {
    if (n++) return sink.text("Done.");
    sink.tool({ key: "a", tool: "Agent", toolKind: "task", title: "Look", status: "done", agent: { name: "Explore", task: "Look", taskId: "t1", background: true, state: "running" } as never } as never);
    sink.text("Waiting for it.");
  });
  const e = boot();
  try {
    e.bots.pause.gapMs = 5;
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await work(e, bot.id, p.id);
    const id = () => e.store.botTasks[0].threadId!;
    await until(() => f.texts.length === 1 && !e.runtime.isRunning(id()) && Boolean(e.store.thread(id()).agentsAtWork), "its agent left at work");
    const s = await pause(e);
    assert.deepEqual(s?.stopped, [bot.id]);
    await until(() => !e.store.thread(id()).agentsAtWork, "the agent to stop");
    assert.equal(e.store.botTasks[0].state, "working");
    await resume(e);
    await until(() => e.store.botTasks[0].state === "done", "the work to go on and end");
    assert.match(f.texts[1].text, /the person paused all bots/);
  } finally {
    f.restore();
  }
});

test("A server that misses Pause all or Resume is named, kept, and told again until it hears", async () => {
  const f = fake();
  const e = boot();
  try {
    const bot = await makeBot(e);
    e.store.putBot({ ...e.store.bot(bot.id), lives: { on: "srv", name: "harbor", state: "gone", moveId: "m", at: 1 } });
    let there = false;
    const heard: boolean[] = [];
    e.bots.pause.tellServer = async (_id, on) => {
      if (!there) throw new Error("not connected");
      heard.push(on);
    };
    assert.deepEqual((await pause(e))?.elsewhere, ["harbor"]);
    await assert.rejects(resume(e), /harbor didn't answer, so bots there are still paused: Liner tells it to resume as soon as it can be reached/);
    assert.ok(!e.bots.pause.on, "the bots here go on");
    assert.ok(new BotPause(e.bots, e.store, e.runtime).state === undefined && existsSync(join(e.home, "bots-paused.json")), "kept over a restart, and not as paused");
    await e.bots.pause.retell();
    there = true;
    await e.bots.pause.retell();
    assert.deepEqual(heard, [false]);
    assert.equal(existsSync(join(e.home, "bots-paused.json")), false);
  } finally {
    f.restore();
  }
});

test("A bot made with no job while all are paused doesn't speak by itself after Resume, and waits for Wake it up", async () => {
  const f = fake((_t, sink) => sink.text("What should I look after?"));
  const e = boot();
  try {
    e.bots.pause.gapMs = 5;
    await pause(e);
    const bot = await e.call<Bot>("bots.create", { name: "Keel", face: { shape: "round", tint: "teal" }, agent: "@claude:claude-opus-5-5" });
    await assert.rejects(e.call("bots.hello", { id: bot.id }), /All bots are paused/);
    await resume(e);
    await tick(80);
    assert.equal(f.texts.length, 0, "a hello costs plan usage, so only the person starts it");
    assert.equal(e.store.timeline(bot.threadId).length, 0, "its chat is as new, which offers Wake it up");
    await e.call("bots.hello", { id: bot.id });
    await until(() => f.texts.length === 1, "its hello");
  } finally {
    f.restore();
  }
});

test("Checks whose time passed while paused look one after another after Resume, not all in one moment", async () => {
  const r = await rig();
  try {
    r.e.bots.pause.gapMs = 5;
    let checks = 0;
    r.e.bots.wakes.run = async () => (checks++, { code: 0, stdout: "", stderr: "" });
    for (const title of ["a", "b", "c"]) await addRoutine(r.e, r.bot.id, { title, when: { kind: "check", command: [title], minutes: 15 } });
    await pause(r.e);
    r.clock.now += HOUR;
    await resume(r.e);
    await r.e.bots.wakes.tick(r.clock.now);
    assert.equal(checks, 1);
    await r.e.bots.wakes.tick(r.clock.now + 30_000);
    assert.equal(checks, 2);
    await r.e.bots.wakes.tick(r.clock.now + 60_000);
    assert.equal(checks, 3);
  } finally {
    r.f.restore();
  }
});
