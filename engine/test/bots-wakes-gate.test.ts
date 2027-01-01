/*
  A bot's wake through its one gate (bot-wakes.ts with bots.ts deliver and runtime.ts): one ordinary turn in its own chat, marked
  with its run; quiet, failed and posted endings; three identical failures stop a routine; the size stop; a wake waits behind
  the person's turn and behind the bot's turn in a group, goes after what came back to its own chat and before group work; work a
  wake starts; the wake tools outside a wake; a restart in the middle of a run; a few bots at a time; a model's service that is down
  for a while; a long chat opened afresh. Claude Code is faked. Run with
  `node --test engine/test/bots-wakes-gate.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Item, Thread, WakeRun } from "../../contracts/src/index.ts";
import { WAKE_FAILS_MAX, WAKE_WORK_MAX, WAKES_AT_ONCE, weekFrom } from "../../contracts/src/index.ts";
import { addProject, bootWithGroups as boot, fake, Gates, makeBot, makeGroup, repo, tick, until } from "./bots-stand-in.ts";
import { addRoutine, DAY, dueNow, ended, HOUR, MIN, rig, ROUTINE, routineOf, runsOf, wakesSent, type Rig, said } from "./bots-wakes-rig.ts";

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

test("A routine that asks another bot each day is answered every day: a calm run's messages don't add up over the days, while a talk still going keeps its count", async () => {
  let r!: Rig;
  let hold: Promise<void> | undefined;
  r = await rig(async (text, sink) => {
    if (ROUTINE.test(text)) await r.e.bots.call(r.bot.threadId, "bot_message", { to: "Gull", message: `Anything new on day ${runsOf(r.e, r.e.store.botRoutines[0].id).length}?` });
    else if (/wrote to you/.test(text)) await hold;
    sink.text("OK.");
  });
  /** The person reads the chat each day, and writes nothing in it. */
  const nextDay = async (id: string) => {
    r.e.store.patchThread(r.bot.threadId, { unread: false });
    r.clock.now += DAY;
    await dueNow(r, id);
  };
  const quiet = () => r.e.store.bots.every((b) => !r.e.runtime.isRunning(b.threadId));
  try {
    await makeBot(r.e, { name: "Gull", job: "Read pull requests." });
    const rt = await addRoutine(r.e, r.bot.id);
    for (let day = 1; day <= 12; day++) {
      await nextDay(rt.id);
      await until(() => r.e.store.botAsks.length === day && r.e.store.botAsks.every((a) => a.heard) && quiet(), `day ${day} is asked, answered and heard`);
    }
    assert.ok(r.e.store.botAsks.every((a) => a.state === "answered"));
    assert.deepEqual([r.e.bots.asks.talkOf(r.bot.id).between, r.e.bots.asks.talkOf(r.bot.id).heldBy], [2, undefined], "each day's own two");
    // Gull is still at the answer as the next run begins: that talk isn't over, so its count goes on.
    let open!: () => void;
    hold = new Promise((ok) => (open = ok));
    for (const day of [13, 14]) {
      await nextDay(rt.id);
      await until(() => r.e.store.botAsks.length === day && !r.e.runtime.isRunning(r.bot.threadId), `day ${day} is asked`);
    }
    assert.equal(r.e.bots.asks.talkOf(r.bot.id).between, 1, "Gull's turn that is going");
    open();
    await until(() => r.e.store.botAsks.every((a) => a.heard) && quiet(), "all is heard");
    assert.equal(r.e.bots.asks.talkOf(r.bot.id).between, 4, "both days' messages");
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
    // As the engine stopped: the turn was cut off, with what it had said so far.
    await until(() => e.store.timeline(bot.threadId).some((x) => x.kind === "text" && x.text === "Looking…"), "it said something");
    e.store.keepStreaming();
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

test("A run carried on after a restart is that turn's from then on: its words are what you read of it, and out of plan there it goes again as the run and isn't carried on beside it", async () => {
  for (const limited of [false, true]) {
    const gates = new Gates();
    const f = fake(async (text, sink, signal) => {
      if (ROUTINE.test(text)) return sink.text("Looking…"), void (await gates.wait(signal));
      if (!/Continue where you left off/.test(text)) return sink.text("OK.");
      if (limited) return sink.limited("You've hit your limit", Date.now() + HOUR);
      sink.text("The build is green.");
    });
    try {
      const e = boot();
      const bot = await e.call<{ id: string; threadId: string }>("bots.create", { name: "Keel", face: { shape: "round", tint: "teal" }, agent: "@claude:claude-opus-5-5", job: "Look after the tests." });
      const rt = await addRoutine(e, bot.id);
      e.store.putRoutine({ ...routineOf(e, rt.id), nextAt: Date.now() - 1000 });
      await e.bots.wakes.tick();
      await until(() => e.store.timeline(bot.threadId).some((x) => x.kind === "text" && x.text === "Looking…"), "it said something");
      e.store.keepStreaming();
      e.store.flush();
      const again = boot(e.home);
      again.runtime.continueAfterRestart();
      again.bots.start();
      await until(() => runsOf(again, rt.id).at(-1)?.state === (limited ? "waiting" : "posted"), "marked from the carry-on");
      const run = runsOf(again, rt.id).at(-1)!;
      assert.equal(run.turn, 2);
      if (limited) assert.equal(again.bots.comesAgain(bot.threadId, 2), true, "nothing else carries that turn on");
      else assert.match(JSON.stringify(await again.call("bots.away", { since: Date.now() - HOUR })), /The build is green/);
      again.bots.wakes.stop();
    } finally {
      f.restore();
    }
  }
});

test("A run cut by a restart is marked from the turn Liner carried on, never from the person's turn after it: their tokens aren't its and nobody is told", async () => {
  const gates = new Gates();
  const f = fake(async (text, sink, signal) => {
    if (ROUTINE.test(text)) {
      sink.usage({ inputTokens: 1000, outputTokens: 100 });
      sink.text("Looking…");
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
    await until(() => runsOf(e, rt.id).at(-1)?.state === "running" && e.store.timeline(bot.threadId).some((x) => x.kind === "text" && x.text === "Looking…"), "the run's turn runs, and said something");
    e.store.keepStreaming();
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

test("A quiet run leaves a chat the person had read as read, and one with a post they haven't opened as it was", async () => {
  let r!: Rig;
  let quiet = false;
  r = await rig(async (text, sink) => {
    if (ROUTINE.test(text) && quiet) await r.e.bots.call(r.bot.threadId, "wake_quiet", {});
    sink.text(quiet ? "Nothing new." : "The build failed.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    const chat = () => r.e.store.thread(r.bot.threadId);
    const go = async () => (await dueNow(r, rt.id), await ended(r.e, rt.id), (r.clock.now += 2 * HOUR), runsOf(r.e, rt.id).at(-1)!.state);
    quiet = true;
    assert.deepEqual([await go(), Boolean(chat().unread)], ["quiet", false], "nothing shows, so no mark says there is something");
    quiet = false;
    assert.deepEqual([await go(), Boolean(chat().unread)], ["posted", true]);
    quiet = true;
    assert.deepEqual([await go(), Boolean(chat().unread)], ["quiet", true], "the post is still to be opened");
    // Looked at while a quiet run went, it is read.
    r.f.work = async (text, sink) => {
      if (!ROUTINE.test(text)) return;
      r.e.store.patchThread(r.bot.threadId, { unread: false });
      await r.e.bots.call(r.bot.threadId, "wake_quiet", {});
      sink.text("Nothing new.");
    };
    assert.deepEqual([await go(), Boolean(chat().unread)], ["quiet", false]);
    // Work it started shows in the chat, whatever it said of the turn.
    r.e.store.patchThread(r.bot.threadId, { unread: false });
    r.f.work = async (text, sink) => {
      if (!ROUTINE.test(text)) return;
      r.e.store.putItem(r.bot.threadId, { kind: "botwait", id: "wait_x", turn: chat().turns, at: Date.now(), waitId: "w_x" });
      await r.e.bots.call(r.bot.threadId, "wake_quiet", {});
      sink.text("I set a wait.");
    };
    assert.deepEqual([await go(), Boolean(chat().unread)], ["quiet", true]);
  } finally {
    r.f.restore();
  }
});

test("A routine stopped for the size of a run and turned on again is judged by its next runs, so one as big ends well", async () => {
  const r = await rig((text, sink) => {
    if (ROUTINE.test(text)) sink.usage({ inputTokens: 400_000, outputTokens: 1000 });
    sink.text("Done.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id, { weekCap: 3_000_000 });
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), sizes: [20_000, 30_000, 25_000] });
    await dueNow(r, rt.id);
    await ended(r.e, rt.id);
    assert.equal(routineOf(r.e, rt.id).stopped?.by, "size");
    await r.e.call("bots.updateRoutine", { id: rt.id, on: true });
    for (let i = 0; i < 2; i++) {
      r.clock.now += 2 * HOUR;
      await dueNow(r, rt.id);
      await ended(r.e, rt.id);
      assert.deepEqual([runsOf(r.e, rt.id).at(-1)!.state, routineOf(r.e, rt.id).on], ["posted", true]);
    }
    assert.deepEqual(routineOf(r.e, rt.id).sizes, [401_000, 401_000]);
  } finally {
    r.f.restore();
  }
});

test("Routines due together take their turns a few bots at a time, and each of them runs without another look at the schedule", async () => {
  let going = 0;
  let most = 0;
  const r = await rig(async (_t, sink) => {
    most = Math.max(most, ++going);
    await tick(20);
    going--;
    sink.text("Morning.");
  });
  try {
    const bots = [r.bot];
    for (const name of ["Cove", "Gull", "Pilot", "Quill", "Fern", "Moss", "Reef", "Dune", "Lark"]) bots.push(await makeBot(r.e, { name }));
    const all: { id: string }[] = [];
    for (const b of bots) all.push(await addRoutine(r.e, b.id, { when: { kind: "daily", at: "10:30" } }));
    r.clock.now += 31 * MIN;
    await r.e.bots.wakes.tick(r.clock.now);
    await until(() => all.every((x) => runsOf(r.e, x.id).at(-1)?.state === "posted"), "all ten posted");
    assert.equal(most, WAKES_AT_ONCE);
  } finally {
    r.f.restore();
  }
});

/** Twelve bots whose routines come due together, `light` of them on a tool that takes little memory: the most of each that ran at once, once all have posted. */
async function twelve(light: number, freeGb: number) {
  const going = { light: 0, other: 0 };
  const most = { light: 0, other: 0 };
  const r = await rig(async (text, sink) => {
    const kind = text.includes("Light note") ? "light" : "other";
    most[kind] = Math.max(most[kind], ++going[kind]);
    await tick(150);
    going[kind]--;
    sink.text("Morning.");
  });
  try {
    const bots = [r.bot];
    for (const name of ["Cove", "Gull", "Pilot", "Quill", "Fern", "Moss", "Reef", "Dune", "Lark", "Wren", "Tarn"]) bots.push(await makeBot(r.e, { name }));
    const lights = new Set(bots.slice(0, light).map((b) => b.threadId));
    r.e.runtime.lightOf = (id) => (lights.has(id) ? "liner-cli" : undefined);
    r.e.runtime.memoryNow = async () => ({ free: freeGb * 1024 ** 3, total: 16 * 1024 ** 3 });
    const all: { id: string }[] = [];
    for (const b of bots) all.push(await addRoutine(r.e, b.id, { title: lights.has(b.threadId) ? "Light note" : "Note", when: { kind: "daily", at: "10:30" } }));
    r.clock.now += 31 * MIN;
    await r.e.bots.wakes.tick(r.clock.now);
    await until(() => all.every((x) => runsOf(r.e, x.id).at(-1)?.state === "posted"), "all twelve posted");
    return most;
  } finally {
    r.f.restore();
  }
}

test("Bots on Liner Code Cli run their routines all at once where the memory holds them, and a few at a time where it is short", async () => {
  assert.deepEqual(await twelve(12, 10), { light: 12, other: 0 });
  assert.deepEqual(await twelve(12, 1), { light: WAKES_AT_ONCE, other: 0 });
});

test("Bots on other tools keep to a few at a time however much memory is free, and those on Liner Code Cli take none of their places", async () => {
  assert.deepEqual(await twelve(6, 10), { light: 6, other: WAKES_AT_ONCE });
});

test("A bot told to go on this week, or running on its backup, takes another bot's message from a routine as it runs its own", async () => {
  const r = await rig();
  try {
    const bot = () => r.e.store.bot(r.bot.id);
    let read: string[] = [];
    let used = 5;
    r.e.bots.wakes.readPlan = async (provider) => (read.push(provider), { provider: provider as "claude", label: provider, at: r.clock.now, windows: [{ label: "Weekly", usedPercent: provider === "claude" ? used : 5, resetsAt: r.clock.now + 72 * HOUR }] });
    // Asked again once the plan was read, as the gate asks (deliver).
    const takes = async () => (r.e.bots.wakes.mayTake(bot()), await tick(20), r.e.bots.wakes.mayTake(bot()));
    r.e.store.putBot({ ...bot(), wakeWeek: { from: weekFrom(r.clock.now), tokens: 3_000_000 } });
    assert.equal(await takes(), false, "its week is used up");
    await r.e.call("bots.capAnswer", { id: r.bot.id, goOn: true });
    assert.equal(await takes(), true);
    // Its own plan is full until next week, and its backup's has room.
    used = 96;
    r.clock.now += 5 * MIN;
    assert.equal(await takes(), false);
    r.e.store.putBot({ ...bot(), onBackup: { model: "@codex:gpt-6", since: r.clock.now, why: "plan" } });
    read = [];
    assert.equal(await takes(), true);
    assert.deepEqual(read, ["codex"], "only the plan it runs on counts");
    // A run there that ended at a limit with no time waits by that plan's own word, not by the one it left.
    (r.e.runtime as unknown as { limitedUntil: Map<string, number> }).limitedUntil.set("claude", r.clock.now + 120 * HOUR);
    const rt = await addRoutine(r.e, r.bot.id);
    const run: WakeRun = { id: "wr_x", botId: r.bot.id, routineId: rt.id, dueAt: r.clock.now, at: r.clock.now, state: "running", threadId: r.bot.threadId, turn: 1 };
    (r.e.bots.wakes as unknown as { settle(run: WakeRun, end: { turn: number; status: string }, o: { tokens: number }): void }).settle(run, { turn: 1, status: "limited" }, { tokens: 0 });
    assert.ok(routineOf(r.e, rt.id).waiting!.until <= r.clock.now + HOUR, "not five days");
  } finally {
    r.f.restore();
  }
});

test("A model's service that is down for hours doesn't turn an hourly routine off: each run goes again after 5, 15 and 30 minutes, and it posts once the service is back", async () => {
  let down = true;
  const r = await rig((_t, sink) => (down ? sink.error("API Error: 529 Overloaded.") : sink.text("Fine.")));
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    r.clock.now = routineOf(r.e, rt.id).nextAt! + 1000;
    const from = r.clock.now;
    const pass = async (to: number) => {
      for (; r.clock.now < to; r.clock.now += MIN) (await r.e.bots.wakes.tick(r.clock.now), await tick(3));
      await until(() => !r.e.runtime.isRunning(r.bot.threadId), "its turn ended");
    };
    await pass(from + 2 * MIN);
    const first = runsOf(r.e, rt.id)[0];
    assert.deepEqual([first.state, first.note, first.goAt], ["waiting", "Its model's service was busy, so it tries again in 5 minutes.", from + 5 * MIN]);
    await pass(from + 55 * MIN);
    assert.deepEqual([wakesSent(r.f).length, runsOf(r.e, rt.id).map((x) => x.state)], [4, ["failed"]], "at once, and after 5, 15 and 30 minutes");
    assert.ok(wakesSent(r.f).every((x) => !/Pick up where you left off/.test(x)), "it had done nothing to pick up");
    await pass(from + 5 * HOUR);
    assert.equal(routineOf(r.e, rt.id).on, true, "five hours on it still runs");
    assert.equal(r.notes.length, 0);
    down = false;
    await pass(from + 7 * HOUR);
    assert.equal(runsOf(r.e, rt.id).at(-1)!.state, "posted");
  } finally {
    r.f.restore();
  }
});

test("Tries that a model's busy service cut short don't count as a routine's usual size, so its next usual run isn't stopped as too big", async () => {
  let down = false;
  const r = await rig((_t, sink) => {
    sink.usage({ inputTokens: down ? 300 : 250_000, outputTokens: 0 });
    if (down) sink.error("API Error: 529 Overloaded.");
    else sink.text("Fine.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "every", minutes: 1440 }, weekCap: 50_000_000 });
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), sizes: [250_000, 250_000, 250_000] });
    down = true;
    await dueNow(r, rt.id);
    for (let i = 0; i < 60; i++) (await until(() => !r.e.runtime.isRunning(r.bot.threadId), "its try ended"), await r.e.bots.wakes.tick((r.clock.now += MIN)), await tick(3));
    assert.deepEqual([runsOf(r.e, rt.id).at(-1)!.state, wakesSent(r.f).length], ["failed", 4]);
    down = false;
    await dueNow(r, rt.id);
    await ended(r.e, rt.id);
    assert.deepEqual([runsOf(r.e, rt.id).at(-1)!.state, routineOf(r.e, rt.id).on, routineOf(r.e, rt.id).stopped], ["posted", true, undefined]);
  } finally {
    r.f.restore();
  }
});

test("A service out of reach for more than a day stops a routine as three equal failures do, and says so once", async () => {
  const r = await rig((_t, sink) => sink.error("connect ECONNREFUSED 127.0.0.1:11434"));
  try {
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "every", minutes: 720 } });
    for (let i = 0; i < 400 && routineOf(r.e, rt.id).on; i++) (await r.e.bots.wakes.tick((r.clock.now += 10 * MIN)), await tick(3));
    assert.equal(routineOf(r.e, rt.id).stopped?.by, "failures");
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => x.state), ["failed", "failed", "failed"]);
    assert.deepEqual(r.notes.map((x) => x.title), ["Keel's routine stopped"]);
  } finally {
    r.f.restore();
  }
});

test("A once routine that met a busy service goes again and posts, one that failed is told, and a routine that reached its own week's tokens says so once", async () => {
  let down = true;
  const r = await rig((_t, sink) => {
    sink.usage({ inputTokens: 60_000, outputTokens: 1 });
    if (down) sink.error("API Error: 529 Overloaded.");
    else sink.text("Fine.");
  });
  try {
    const once = (title: string) => addRoutine(r.e, r.bot.id, { title, when: { kind: "once", at: r.clock.now + MIN } });
    const a = await once("Ship note");
    await r.e.bots.wakes.tick((r.clock.now += 2 * MIN));
    await until(() => runsOf(r.e, a.id)[0].state === "waiting" && !r.e.runtime.isRunning(r.bot.threadId), "it waits for the service");
    down = false;
    await r.e.bots.wakes.tick((r.clock.now += 6 * MIN));
    await ended(r.e, a.id);
    assert.deepEqual([runsOf(r.e, a.id).map((x) => x.state), routineOf(r.e, a.id).on], [["posted"], false]);
    r.notes.length = 0;
    r.f.work = (_t, sink) => sink.error("The tool broke.");
    const b = await once("Clean up");
    await r.e.bots.wakes.tick((r.clock.now += 2 * MIN));
    await ended(r.e, b.id);
    assert.deepEqual(r.notes.map((x) => [x.kind, x.title, x.body]), [["error", "Keel couldn't do it", "Clean up: Its turn failed: The tool broke."]]);
    r.notes.length = 0;
    const often = await addRoutine(r.e, r.bot.id, { title: "Often", weekCap: 50_000 });
    r.e.store.putRoutine({ ...routineOf(r.e, often.id), week: { from: weekFrom(r.clock.now), tokens: 50_000 } });
    for (let i = 0; i < 3; i++) (await dueNow(r, often.id), (r.clock.now += HOUR));
    assert.deepEqual(r.notes.map((x) => [x.title, x.body]), [["Keel's routine waits until Monday", "Often: It used its 50 thousand tokens for this week, so it starts again Monday."]]);
  } finally {
    r.f.restore();
  }
});

test("A wake in a long chat an hour after its last turn opens it afresh with the conversation so far; one at once, in a short chat, after a turn that was cut, or in a talk the person went on with within four hours goes on in it", async () => {
  // `wrote`: how long ago the person wrote there. Its last turn may be later, as a routine's is.
  for (const [context, hourLater, cut, wrote, fresh] of [[80_000, true, false, 5 * HOUR, true], [80_000, false, false, 5 * HOUR, false], [5_000, true, false, 5 * HOUR, false], [80_000, true, true, 5 * HOUR, false], [80_000, true, false, 3 * HOUR, false], [80_000, true, false, HOUR, false]] as const) {
    const r = await rig((_t, sink) => {
      sink.session("s-1");
      sink.usage({ inputTokens: context, outputTokens: 10, contextTokens: context });
      sink.text("Noted.");
    });
    try {
      const chat = r.bot.threadId;
      await r.e.call("thread.send", { id: chat, text: "The shop opens at nine, and Rina has the key." });
      await until(() => r.e.store.thread(chat).status === "done" && !r.e.runtime.isRunning(chat), "the chat's turn ended");
      for (const x of r.e.store.timeline(chat)) {
        if (x.kind === "turn") r.e.store.putItem(chat, { ...x, ...(hourLater ? { at: x.at - HOUR } : {}), ...(cut ? { status: "stopped" as const } : {}) });
        if (x.kind === "user") r.e.store.putItem(chat, { ...x, at: x.at - wrote });
      }
      // Its process ended with its rest, as it does after some idle minutes.
      const live = r.e.runtime as unknown as { live: Map<string, unknown>; drop(key: string): void };
      for (const key of [...live.live.keys()]) live.drop(key);
      const rt = await addRoutine(r.e, r.bot.id);
      await dueNow(r, rt.id);
      await ended(r.e, rt.id);
      const what = `${context} tokens, ${hourLater ? "an hour later" : "at once"}${cut ? ", cut" : ""}, the person wrote ${wrote / HOUR} hours ago`;
      assert.equal(r.f.opened.at(-1)!.resume === undefined, fresh, what);
      assert.equal(/Rina has the key/.test(wakesSent(r.f)[0]), fresh, `${what}: the conversation goes with it only where the tool doesn't have it`);
    } finally {
      r.f.restore();
    }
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

test("A wake in a long, cold chat keeps the talk when the person answered a card there within four hours, and not when they let it be or a wake wrote since", async () => {
  for (const [state, hours, fresh] of [["answered", 1, false], ["answered", 5, true], ["skipped", 1, true], ["wake", 1, true]] as const) {
    const r = await rig((_t, sink) => {
      sink.session("s-1");
      sink.usage({ inputTokens: 80_000, outputTokens: 10, contextTokens: 80_000 });
      sink.text("Noted.");
    });
    try {
      const chat = r.bot.threadId;
      await r.e.call("thread.send", { id: chat, text: "The shop opens at nine." });
      await until(() => r.e.store.thread(chat).status === "done" && !r.e.runtime.isRunning(chat), "the chat's turn ended");
      for (const x of r.e.store.timeline(chat)) if (x.kind === "turn" || x.kind === "user") r.e.store.putItem(chat, { ...x, at: x.at - 6 * HOUR });
      const at = Date.now() - hours * HOUR;
      r.e.store.putItem(chat, state === "wake" ? { kind: "user", id: "it-1", turn: 1, at, text: "Its work came back.", from: { kind: "wake", botId: r.bot.id, why: "result" } } : { kind: "question", id: "it-1", turn: 1, at: at - 2 * HOUR, questions: [], state, answeredAt: at });
      const live = r.e.runtime as unknown as { live: Map<string, unknown>; drop(key: string): void };
      for (const key of [...live.live.keys()]) live.drop(key);
      const rt = await addRoutine(r.e, r.bot.id);
      await dueNow(r, rt.id);
      await ended(r.e, rt.id);
      assert.equal(r.f.opened.at(-1)!.resume === undefined, fresh, `${state} ${hours} hours ago`);
    } finally {
      r.f.restore();
    }
  }
});

test("A wake in a long, cold chat leaves its session open while agents of the bot's still work in it", async () => {
  const r = await rig((_t, sink) => {
    sink.session("s-1");
    sink.usage({ inputTokens: 80_000, outputTokens: 10, contextTokens: 80_000 });
    sink.text("Noted.");
  });
  try {
    const chat = r.bot.threadId;
    await r.e.call("thread.send", { id: chat, text: "Send an agent through the archive." });
    await until(() => r.e.store.thread(chat).status === "done" && !r.e.runtime.isRunning(chat), "the chat's turn ended");
    for (const x of r.e.store.timeline(chat)) if (x.kind === "turn" || x.kind === "user") r.e.store.putItem(chat, { ...x, at: x.at - 5 * HOUR });
    const rt = await addRoutine(r.e, r.bot.id);
    r.e.store.patchThread(chat, { agentsAtWork: 1 });
    const opened = r.f.opened.length;
    await dueNow(r, rt.id);
    await ended(r.e, rt.id);
    assert.equal(r.f.opened.length, opened, "the wake went in the session they work in");
  } finally {
    r.f.restore();
  }
});

test("A routine's run that Liner cuts lets the message you wrote meanwhile go, and the next due run goes after it", async () => {
  const r = await rig(async (text, sink, signal) => {
    if (!/Read everything/.test(text)) return sink.text("Fine.");
    await until(() => Boolean(r.e.store.thread(r.bot.threadId).queue?.length), "the person wrote meanwhile");
    sink.usage({ inputTokens: 400_000, outputTokens: 1000 });
    await new Promise<void>((done) => (signal.aborted ? done() : signal.addEventListener("abort", () => done(), { once: true })));
  });
  try {
    const big = await addRoutine(r.e, r.bot.id, { title: "Big", what: "Read everything there is." });
    const small = await addRoutine(r.e, r.bot.id, { title: "Small", what: "Write a short note." });
    r.e.store.putRoutine({ ...routineOf(r.e, big.id), sizes: [20_000, 30_000, 25_000] });
    await dueNow(r, big.id);
    await until(() => r.e.runtime.isRunning(r.bot.threadId), "the big run");
    await r.e.call("thread.send", { id: r.bot.threadId, text: "And me?" });
    await dueNow(r, small.id);
    await ended(r.e, small.id);
    assert.equal(runsOf(r.e, big.id).at(-1)!.state, "stopped");
    assert.equal(runsOf(r.e, small.id).at(-1)!.state, "posted");
    const sent = r.f.texts.map((x) => (/And me/.test(x.text) ? "you" : /Read everything/.test(x.text) ? "big" : /short note/.test(x.text) ? "small" : "other"));
    assert.deepEqual(sent, ["big", "you", "small"], "yours goes before the bot's own next run");
  } finally {
    r.f.restore();
  }
});
