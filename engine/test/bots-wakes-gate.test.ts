/*
  A bot's wake through its one gate (bot-wakes.ts with bots.ts deliver and runtime.ts): one ordinary turn in its own chat, marked
  with its run; quiet, failed and posted endings; three identical failures stop a routine; the size stop; a wake waits behind
  the person's turn and behind the bot's turn in a group, goes after what came back to its own chat and before group work; work a
  wake starts; the wake tools outside a wake; a restart in the middle of a run. Claude Code is faked. Run with
  `node --test engine/test/bots-wakes-gate.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Item, Thread, WakeRun } from "../../contracts/src/index.ts";
import { WAKE_FAILS_MAX, WAKE_WORK_MAX } from "../../contracts/src/index.ts";
import { addProject, bootWithGroups as boot, fake, Gates, makeGroup, repo, tick, until } from "./bots-stand-in.ts";
import { addRoutine, dueNow, ended, HOUR, MIN, rig, ROUTINE, routineOf, runsOf, wakesSent, type Rig, said } from "./bots-wakes-rig.ts";

const marks = (r: Rig) => r.e.store.timeline(r.bot.threadId).filter((x): x is Extract<Item, { kind: "turn" }> => x.kind === "turn");

test("A routine's run is one turn in the bot's own chat, marked with its run, and a post notifies once with the bot's name and the routine's title", async () => {
  const r = await rig(async (text, sink) => sink.text(ROUTINE.test(text) ? "The nightly build failed at 2:16." : "OK."));
  try {
    const rt = await addRoutine(r.e, r.bot.id, { title: "Nightly build", what: "Look at the nightly build and tell me if it failed." });
    await dueNow(r, rt.id);
    await ended(r.e, rt.id);
    const run = runsOf(r.e, rt.id).at(-1)!;
    assert.equal(run.state, "posted");
    assert.equal(run.threadId, r.bot.threadId);
    const mark = marks(r).find((m) => m.turn === run.turn)!;
    assert.deepEqual(mark.wake, { runId: run.id, routineId: rt.id }, "its turn's mark names its run");
    assert.ok(!r.e.store.timeline(r.bot.threadId).some((x) => x.kind === "user" && x.turn === run.turn), "no message shows for it");
    const sent = wakesSent(r.f);
    assert.equal(sent.length, 1);
    assert.match(sent[0], /Look at the nightly build/);
    assert.match(sent[0], /From Liner Code, not the person/);
    const told = r.notes.filter((n) => n.threadId === r.bot.threadId);
    assert.deepEqual(told.map((n) => [n.title, n.body]), [["Keel", "Nightly build"]], "told once");
    assert.equal(routineOf(r.e, rt.id).nextAt! > r.clock.now, true, "its next time is ahead");
  } finally {
    r.f.restore();
  }
});

test("A run that calls wake_quiet, or writes and calls nothing, is quiet: its turn is marked quiet and nobody is told", async () => {
  let r!: Rig;
  let n = 0;
  r = await rig(async (text, sink) => {
    if (!ROUTINE.test(text)) return sink.text("OK.");
    if (n++ === 0) {
      await r.e.bots.call(r.bot.threadId, "wake_quiet", {});
      return sink.text("Nothing new.");
    }
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    await dueNow(r, rt.id);
    await ended(r.e, rt.id);
    const first = runsOf(r.e, rt.id).at(-1)!;
    assert.equal(first.state, "quiet");
    assert.equal(marks(r).find((m) => m.turn === first.turn)!.wake?.quiet, true, "the app hides it");
    r.clock.now += 2 * HOUR;
    await dueNow(r, rt.id);
    await until(() => runsOf(r.e, rt.id).length === 2, "a second run");
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id).at(-1)!.state, "quiet", "a turn that said and did nothing is quiet too");
    assert.equal(r.notes.length, 0, "nobody is told of a quiet run");
  } finally {
    r.f.restore();
  }
});

test("Three runs failing the same way stop the routine, say so in the chat and tell the person once; turning it on starts it afresh", async () => {
  let r!: Rig;
  r = await rig(async (text, sink) => {
    if (!ROUTINE.test(text)) return sink.text("OK.");
    await r.e.bots.call(r.bot.threadId, "wake_failed", { reason: "The repository has no remote" });
    sink.text("I couldn't.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id, { title: "Pull requests" });
    for (let i = 0; i < WAKE_FAILS_MAX; i++) {
      r.clock.now += 2 * HOUR;
      await dueNow(r, rt.id);
      await until(() => runsOf(r.e, rt.id).length === i + 1, `run ${i + 1}`);
      await ended(r.e, rt.id);
      assert.equal(runsOf(r.e, rt.id).at(-1)!.state, "failed");
      assert.equal(runsOf(r.e, rt.id).at(-1)!.note, "The repository has no remote");
      if (i < WAKE_FAILS_MAX - 1) assert.equal(r.notes.length, 0, "a failure alone tells nobody");
    }
    const stopped = routineOf(r.e, rt.id);
    assert.equal(stopped.stopped?.by, "failures");
    assert.equal(stopped.on, false);
    assert.equal(stopped.stopped?.why, "The repository has no remote");
    assert.ok(r.e.store.timeline(r.bot.threadId).some((x) => x.kind === "notice" && x.text.includes("“Pull requests” stopped after 3 runs failed the same way")));
    assert.equal(r.notes.length, 1, "told once, as it stopped");
    // Each run after the first was told why the last ones failed.
    assert.match(wakesSent(r.f)[2], /Its last runs failed: “The repository has no remote”, “The repository has no remote”/);
    await r.e.call("bots.updateRoutine", { id: rt.id, on: true });
    const again = routineOf(r.e, rt.id);
    assert.equal(again.on, true);
    assert.equal(again.stopped, undefined);
    assert.deepEqual(again.failures, []);
  } finally {
    r.f.restore();
  }
});

test("A run that ends well clears its routine's failures, and two different failures don't stop it", async () => {
  let r!: Rig;
  const said = ["No network", "No remote", ""];
  let n = 0;
  r = await rig(async (text, sink) => {
    if (!ROUTINE.test(text)) return sink.text("OK.");
    const reason = said[n++];
    if (reason) await r.e.bots.call(r.bot.threadId, "wake_failed", { reason });
    sink.text(reason ? "I couldn't." : "All fine today.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    for (let i = 0; i < 3; i++) {
      r.clock.now += 2 * HOUR;
      await dueNow(r, rt.id);
      await until(() => runsOf(r.e, rt.id).length === i + 1, `run ${i + 1}`);
      await ended(r.e, rt.id);
    }
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => x.state), ["failed", "failed", "posted"]);
    assert.deepEqual(routineOf(r.e, rt.id).failures, []);
    assert.equal(routineOf(r.e, rt.id).on, true);
  } finally {
    r.f.restore();
  }
});

test("A run past three times its routine's usual size is stopped as its usage comes in, and the routine stops by size", async () => {
  const r = await rig(async (text, sink, signal) => {
    if (!ROUTINE.test(text)) return sink.text("OK.");
    sink.text("Reading everything…");
    sink.usage({ inputTokens: 400_000, outputTokens: 1000 });
    await new Promise<void>((done) => (signal.aborted ? done() : signal.addEventListener("abort", () => done(), { once: true })));
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), sizes: [20_000, 30_000, 25_000] });
    await dueNow(r, rt.id);
    await ended(r.e, rt.id);
    const run = runsOf(r.e, rt.id).at(-1)!;
    assert.equal(run.state, "stopped");
    assert.match(run.note ?? "", /3 times its usual size/);
    assert.ok((run.tokens ?? 0) >= 400_000, "its tokens are counted");
    const after = routineOf(r.e, rt.id);
    assert.equal(after.stopped?.by, "size");
    assert.equal(after.on, false);
    assert.ok(after.week.tokens >= 400_000, "and against its week");
    assert.ok((r.e.store.bot(r.bot.id).wakeWeek?.tokens ?? 0) >= 400_000, "and the bot's");
  } finally {
    r.f.restore();
  }
});

test("A routine with fewer than three runs has no size stop, and the floor holds under small runs", async () => {
  const r = await rig(async (text, sink) => {
    if (!ROUTINE.test(text)) return sink.text("OK.");
    sink.usage({ inputTokens: 90_000, outputTokens: 1000 });
    sink.text("Done.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), sizes: [1000, 1000, 1000] });
    await dueNow(r, rt.id);
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id).at(-1)!.state, "posted", "91 thousand is under the 100 thousand floor");
    assert.equal(routineOf(r.e, rt.id).stopped, undefined);
    assert.deepEqual(routineOf(r.e, rt.id).sizes, [1000, 1000, 1000, 91_000]);
  } finally {
    r.f.restore();
  }
});

test("A wake waits behind the person's turn in the bot's chat, and goes once it ends", async () => {
  const gates = new Gates();
  const r = await rig(async (text, sink, signal) => {
    if (ROUTINE.test(text)) return sink.text("Morning.");
    await gates.wait(signal);
    sink.text("OK.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.call("thread.send", { id: r.bot.threadId, text: "How are the tests?" });
    await until(() => r.e.runtime.isRunning(r.bot.threadId), "the person's turn runs");
    await dueNow(r, rt.id);
    await tick(60);
    assert.equal(runsOf(r.e, rt.id).at(-1)!.state, "due", "it waits for the person's turn");
    assert.equal(wakesSent(r.f).length, 0);
    gates.open();
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id).at(-1)!.state, "posted");
    const order = r.f.texts.map((x) => (ROUTINE.test(x.text) ? "wake" : "person"));
    assert.deepEqual(order.slice(-2), ["person", "wake"]);
  } finally {
    r.f.restore();
  }
});

test("A wake waits while the bot speaks in a group chat it leads, and goes after it", async () => {
  const gates = new Gates();
  const r = await rig(async (text, sink, signal) => {
    if (ROUTINE.test(text)) return sink.text("Morning.");
    if (!text.includes("Fix the login form")) return sink.text("OK.");
    await gates.wait(signal);
    sink.text("Plan soon.");
  }, true);
  try {
    const dir = await repo();
    const p = await addProject(r.e, dir);
    const g = await makeGroup(r.e, r.bot, p.id);
    await until(() => r.e.runtime.isRunning(g.threadId), "the lead speaks in the group");
    const rt = await addRoutine(r.e, r.bot.id);
    await dueNow(r, rt.id);
    await tick(60);
    assert.equal(runsOf(r.e, rt.id).at(-1)!.state, "due", "one turn of a bot at a time");
    gates.open();
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id).at(-1)!.state, "posted");
  } finally {
    r.f.restore();
  }
});

test("What came back to the bot's own chat is heard before a wake, and a wake goes before group work", async () => {
  const order: string[] = [];
  const r = await rig(async (text, sink) => {
    order.push(ROUTINE.test(text) ? "wake" : /group's work has come back/.test(text) ? "group" : /work you started has come back/.test(text) ? "own" : "other");
    sink.text("OK.");
  }, true);
  try {
    const dir = await repo();
    const p = await addProject(r.e, dir);
    const g = await makeGroup(r.e, r.bot, p.id);
    await until(() => r.e.store.thread(g.threadId).turns === 1 && !r.e.runtime.isRunning(g.threadId), "the lead answered");
    order.length = 0;
    const rt = await addRoutine(r.e, r.bot.id);
    // While the bot is paused, all three wait: its own result, a due run and its group's result.
    await r.e.call("bots.update", { id: r.bot.id, paused: true });
    const at = Date.now();
    r.e.store.putItem(r.bot.threadId, { kind: "result", id: "res_own", turn: r.e.store.thread(r.bot.threadId).turns, at, taskId: "task_own", title: "Read the tests", state: "done", text: "All pass." });
    r.e.store.putItem(g.threadId, { kind: "result", id: "res_group", turn: r.e.store.thread(g.threadId).turns, at, taskId: "task_group", title: "Fix the login", state: "done", text: "Fixed." });
    r.e.store.putRun({ id: "wr_due", botId: r.bot.id, routineId: rt.id, dueAt: r.clock.now, state: "due" });
    await r.e.call("bots.update", { id: r.bot.id, paused: false });
    await until(() => order.length >= 3 && !r.e.runtime.isRunning(g.threadId) && !r.e.runtime.isRunning(r.bot.threadId), "all three were given");
    assert.deepEqual(order.slice(0, 3), ["own", "wake", "group"]);
  } finally {
    r.f.restore();
  }
});

test("wake_quiet and wake_failed outside a wake change nothing and say so; a routine offer puts a card; none is offered in a group chat", async () => {
  const r = await rig(undefined, true);
  try {
    const quiet = await r.e.bots.call(r.bot.threadId, "wake_quiet", {});
    assert.equal(quiet.isError, true);
    assert.match(said(quiet), /only for a turn you woke for by itself/);
    const failed = await r.e.bots.call(r.bot.threadId, "wake_failed", { reason: "x" });
    assert.equal(failed.isError, true);
    const offer = await r.e.bots.call(r.bot.threadId, "bot_routine", { title: "Morning note", what: "Write me a morning note.", when: { kind: "daily", at: "7:00", days: [1, 2, 3, 4, 5] } });
    assert.equal(offer.isError, undefined);
    assert.equal(said(offer), "Shown to the person as a card; it runs only if they press Add. End your turn now.");
    const card = r.e.store.timeline(r.bot.threadId).find((x) => x.kind === "routineoffer");
    assert.ok(card?.kind === "routineoffer");
    assert.deepEqual(card.draft, { title: "Morning note", what: "Write me a morning note.", when: { kind: "daily", at: "07:00", days: [1, 2, 3, 4, 5] }, atLimit: "wait", missed: "once" });
    assert.equal(card.state, "asking");
    assert.equal(r.e.store.botRoutines.length, 0, "nothing runs before Add");
    const bad = await r.e.bots.call(r.bot.threadId, "bot_routine", { title: "Often", what: "Check often.", when: { kind: "every", minutes: 5 } });
    assert.equal(bad.isError, true);
    const dir = await repo();
    const p = await addProject(r.e, dir);
    const g = await makeGroup(r.e, r.bot, p.id);
    await until(() => !r.e.runtime.isRunning(g.threadId) && r.e.store.thread(g.threadId).turns === 1, "the lead answered");
    for (const tool of ["bot_routine", "bot_wait", "wake_quiet"]) assert.equal((await r.e.bots.call(g.threadId, tool, {})).isError, true, tool);
  } finally {
    r.f.restore();
  }
});

test("A wake's turn starts at most eight pieces of work, and never again a piece the person stopped within a day", async () => {
  let r!: Rig;
  const answers: string[] = [];
  let projectName = "";
  r = await rig(async (text, sink) => {
    if (!ROUTINE.test(text)) return sink.text("Done.");
    for (let i = 0; i <= WAKE_WORK_MAX; i++) {
      const res = await r.e.bots.call(r.bot.threadId, "bot_work", { id: `fix-${i}`, project: projectName, title: `Fix ${i}`, brief: "Fix the thing named in the title." });
      answers.push(`${res.isError ? "error" : "ok"}: ${said(res)}`);
    }
    const again = await r.e.bots.call(r.bot.threadId, "bot_work", { id: "stopped-one", project: projectName, title: "Again", brief: "Fix the thing named in the title." });
    answers.push(`${again.isError ? "error" : "ok"}: ${said(again)}`);
    sink.text("Started.");
  });
  try {
    const dir = await repo();
    projectName = (await addProject(r.e, dir)).name;
    // The person stopped a piece of the bot's own work an hour ago.
    r.e.store.putTask({ id: "task_stopped", botId: r.bot.id, key: "stopped-one", title: "Stopped one", brief: "x", projectId: r.e.store.projects.find((x) => x.name === projectName)!.id, state: "stopped", createdAt: Date.now() - HOUR, endedAt: r.clock.now - HOUR });
    const rt = await addRoutine(r.e, r.bot.id);
    await dueNow(r, rt.id);
    await until(() => answers.length === WAKE_WORK_MAX + 2, "the wake asked for its work");
    assert.equal(answers.filter((a) => a.startsWith("ok")).length, WAKE_WORK_MAX);
    assert.match(answers[WAKE_WORK_MAX], /^error: .*at most 8 pieces of work/);
    assert.match(answers[WAKE_WORK_MAX + 1], /^error: The person stopped that work/);
    await ended(r.e, rt.id);
  } finally {
    r.f.restore();
  }
});

test("A run cut by a restart is marked from the turn that carries its chat on, and never runs twice", async () => {
  const gates = new Gates();
  const f = fake(async (text, sink, signal) => {
    if (ROUTINE.test(text)) {
      sink.text("Looking…");
      await gates.wait(signal);
      return;
    }
    if (/Continue where you left off/.test(text)) return sink.text("The build is green.");
    sink.text("OK.");
  });
  try {
    const e = boot();
    const bot = await e.call<{ id: string; threadId: string }>("bots.create", { name: "Keel", face: { shape: "round", tint: "teal" }, agent: "@claude:claude-opus-5-5", job: "Look after the tests." });
    const rt = await addRoutine(e, bot.id);
    e.store.putRoutine({ ...routineOf(e, rt.id), nextAt: Date.now() - 1000 });
    await e.bots.wakes.tick();
    await until(() => runsOf(e, rt.id).at(-1)?.state === "running", "the run's turn runs");
    // As the engine stopped: the turn was cut off.
    const chat = e.store.thread(bot.threadId);
    const mark = e.store.timeline(bot.threadId).findLast((x) => x.kind === "turn")!;
    e.store.putItem(bot.threadId, { ...mark, status: "stopped" } as Item);
    e.store.patchThread(bot.threadId, { status: "idle", unread: true, turns: chat.turns });
    e.store.flush();
    const again = boot(e.home);
    again.runtime.continueAfterRestart();
    again.bots.start();
    gates.open();
    await until(() => runsOf(again, rt.id).at(-1)?.state === "posted", "marked from the carry-on");
    assert.equal(runsOf(again, rt.id).length, 1, "one run");
    assert.equal(f.texts.filter((x) => ROUTINE.test(x.text)).length, 1, "its prompt went once");
    again.bots.wakes.stop();
  } finally {
    f.restore();
  }
});

test("A run cut by a restart is marked from the turn Liner carried on, never from the person's turn after it: their tokens aren't its and nobody is told", async () => {
  const gates = new Gates();
  const f = fake(async (text, sink, signal) => {
    if (ROUTINE.test(text)) {
      sink.usage({ inputTokens: 1000, outputTokens: 100 });
      await gates.wait(signal);
      return;
    }
    // The carry-on finds nothing worth telling: it writes nothing.
    if (/Continue where you left off/.test(text)) return void (await gates.wait(signal));
    sink.usage({ inputTokens: 500_000, outputTokens: 1000 });
    sink.text("Here is the long answer you asked for.");
  });
  try {
    const e = boot();
    const bot = await e.call<{ id: string; threadId: string }>("bots.create", { name: "Keel", face: { shape: "round", tint: "teal" }, agent: "@claude:claude-opus-5-5", job: "Look after the tests." });
    const rt = await addRoutine(e, bot.id);
    e.store.putRoutine({ ...routineOf(e, rt.id), nextAt: Date.now() - 1000 });
    await e.bots.wakes.tick();
    await until(() => runsOf(e, rt.id).at(-1)?.state === "running", "the run's turn runs");
    const chat = e.store.thread(bot.threadId);
    const mark = e.store.timeline(bot.threadId).findLast((x) => x.kind === "turn")!;
    e.store.putItem(bot.threadId, { ...mark, status: "stopped" } as Item);
    e.store.patchThread(bot.threadId, { status: "idle", unread: true, turns: chat.turns });
    e.store.flush();
    const again = boot(e.home);
    const notes: string[] = [];
    again.store.on((x) => void (x.type === "notify" && notes.push(x.body)));
    const gate2 = new Gates();
    f.work = async (text, sink, signal) => {
      if (/Continue where you left off/.test(text)) return void (await gate2.wait(signal));
      sink.usage({ inputTokens: 500_000, outputTokens: 1000 });
      sink.text("Here is the long answer you asked for.");
    };
    again.runtime.continueAfterRestart();
    again.bots.start();
    await until(() => f.texts.some((x) => /Continue where you left off/.test(x.text)), "Liner carries the cut turn on");
    // The person writes while it carries on: their message goes after it.
    await again.call("thread.send", { id: bot.threadId, text: "Write me the long answer" });
    gate2.open();
    await until(() => again.store.timeline(bot.threadId).some((x) => x.kind === "text" && x.text.startsWith("Here is the long answer")) && !again.runtime.isRunning(bot.threadId), "the person's turn ended");
    await again.bots.wakes.tick();
    await tick(60);
    const run = runsOf(again, rt.id).at(-1)!;
    assert.equal(run.state, "quiet", "marked from the carry-on, which said nothing");
    assert.ok((run.tokens ?? 0) < 100_000, `the person's tokens aren't the run's (${run.tokens})`);
    assert.ok(routineOf(again, rt.id).week.tokens < 100_000, "nor its routine's week");
    assert.ok(!notes.includes("Morning note"), "nobody is told of the person's own turn as the routine's post");
    again.bots.wakes.stop();
  } finally {
    f.restore();
  }
});

test("A run cut by a restart whose next turn the person's message started is stopped as cut, and none of that turn goes on its routine", async () => {
  const r = await rig(async (_t, sink) => {
    sink.usage({ inputTokens: 500_000, outputTokens: 1000 });
    sink.text("Here is the long answer you asked for.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    const chat: Thread = r.e.store.thread(r.bot.threadId);
    const run: WakeRun = r.e.store.putRun({ id: "wr_cut", botId: r.bot.id, routineId: rt.id, dueAt: r.clock.now, at: r.clock.now, state: "running", threadId: chat.id, turn: chat.turns });
    // As the engine starts with the chat about to carry on (start), but the person's message goes first.
    (r.e.bots.wakes as unknown as { adopt(chat: Thread, run: WakeRun): void }).adopt(chat, run);
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Write me the long answer" });
    await until(() => r.e.store.wakeRuns.find((x) => x.id === "wr_cut")!.state !== "running", "the run was marked");
    assert.deepEqual([run.id, r.e.store.wakeRuns.find((x) => x.id === "wr_cut")!.state, r.e.store.wakeRuns.find((x) => x.id === "wr_cut")!.note], ["wr_cut", "stopped", "Cut by a restart."]);
    assert.equal(routineOf(r.e, rt.id).week.tokens, 0);
    assert.ok(!r.notes.some((n) => n.body === "Morning note"));
  } finally {
    r.f.restore();
  }
});

test("A run cut by a restart whose chat doesn't carry on is stopped and named, and a due run goes through the gate after start", async () => {
  const f = fake(async (text, sink) => sink.text(ROUTINE.test(text) ? "Morning." : "OK."));
  try {
    const e = boot();
    const bot = await e.call<{ id: string; threadId: string }>("bots.create", { name: "Keel", face: { shape: "round", tint: "teal" }, agent: "@claude:claude-opus-5-5", job: "Look after the tests." });
    const a = await addRoutine(e, bot.id, { title: "A" });
    const b = await addRoutine(e, bot.id, { title: "B" });
    e.store.putRun({ id: "wr_cut", botId: bot.id, routineId: a.id, dueAt: Date.now() - MIN, at: Date.now() - MIN, state: "running", threadId: bot.threadId, turn: 9 });
    e.store.putRun({ id: "wr_due", botId: bot.id, routineId: b.id, dueAt: Date.now() - MIN, state: "due" });
    e.store.flush();
    const again = boot(e.home);
    again.runtime.continueAfterRestart();
    again.bots.start();
    assert.equal(again.store.wakeRuns.find((x) => x.id === "wr_cut")!.state, "stopped");
    assert.equal(again.store.wakeRuns.find((x) => x.id === "wr_cut")!.note, "Cut by a restart.");
    await until(() => again.store.wakeRuns.find((x) => x.id === "wr_due")!.state === "posted", "the due run went");
    again.bots.wakes.stop();
  } finally {
    f.restore();
  }
});

test("A routine's next time is saved to disk before its run's turn begins", async () => {
  let r!: Rig;
  let saved: number | undefined;
  r = await rig(async (text, sink) => {
    if (ROUTINE.test(text)) saved = (JSON.parse(readFileSync(join(r.e.home, "state.json"), "utf8")).botRoutines as { nextAt?: number }[])[0].nextAt;
    sink.text("Morning.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    await dueNow(r, rt.id);
    await ended(r.e, rt.id);
    assert.ok(saved !== undefined && saved > r.clock.now, "the next time was on disk as the run's turn began");
  } finally {
    r.f.restore();
  }
});
