/*
  The person's presses on a bot's routines (api.ts bots.addRoutine and the rest, answered by bot-wakes.ts): New routine checked
  as given, its switch and words changed, Remove, Run now through the gate with its caps, Add and No on the bot's offer card (the
  bot hears which with its next turn, and no turn starts only to tell it), and "While you were away". Claude Code is faked.
  Run with `node --test engine/test/bots-wakes-rpc.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AwayView, BotRoutine, EngineEvent, Snapshot, WakeRun } from "../../contracts/src/index.ts";
import { WAKE_ROUTINE_WEEK, weekFrom } from "../../contracts/src/index.ts";
import { addProject, Gates, repo, tick, until } from "./bots-stand-in.ts";
import { addRoutine, dueNow, ended, HOUR, MIN, rig, ROUTINE, routineOf, runsOf, wakesSent } from "./bots-wakes-rig.ts";

test("New routine is checked as given: words, when, and only one of the person's own projects", async () => {
  const r = await rig();
  try {
    const dir = await repo();
    const p = await addProject(r.e, dir);
    const rt = await addRoutine(r.e, r.bot.id, { title: "  Morning   note ", when: { kind: "daily", at: "7:00", days: [5, 1, 1] }, projectId: p.id });
    assert.equal(rt.title, "Morning note");
    assert.deepEqual(rt.when, { kind: "daily", at: "07:00", days: [1, 5] });
    assert.equal(rt.projectId, p.id);
    assert.equal(rt.by, "you");
    assert.equal(rt.on, true);
    assert.equal(rt.weekCap, WAKE_ROUTINE_WEEK);
    assert.equal(rt.atLimit, "wait");
    assert.equal(rt.missed, "once");
    assert.ok(rt.nextAt! > r.clock.now);
    const home = r.e.store.bot(r.bot.id).projectId;
    await assert.rejects(addRoutine(r.e, r.bot.id, { projectId: home }), /isn't one of your projects/, "not the bot's own hidden home");
    await assert.rejects(addRoutine(r.e, r.bot.id, { title: "" }));
    await assert.rejects(addRoutine(r.e, r.bot.id, { when: { kind: "every", minutes: 59 } }));
    await assert.rejects(addRoutine(r.e, r.bot.id, { weekCap: 10 }));
    await assert.rejects(r.e.call("bots.addRoutine", { botId: "bot_nobody", title: "x", what: "y", when: { kind: "every", minutes: 60 } }), /no such bot/);
    // A check is first looked at on the next tick, to note what it prints.
    const c = await addRoutine(r.e, r.bot.id, { when: { kind: "check", command: ["true"], minutes: 30 } });
    assert.equal(c.nextAt, r.clock.now);
  } finally {
    r.f.restore();
  }
});

test("Changing a routine's time saves its next one, turning it off clears it, and Remove takes it out and says so", async () => {
  const r = await rig();
  try {
    const events: EngineEvent[] = [];
    r.e.store.on((x) => void events.push(x));
    const rt = await addRoutine(r.e, r.bot.id);
    const moved = await r.e.call<BotRoutine>("bots.updateRoutine", { id: rt.id, when: { kind: "daily", at: "23:30" } });
    assert.equal(moved.nextAt, new Date(2026, 11, 16, 23, 30).getTime());
    const off = await r.e.call<BotRoutine>("bots.updateRoutine", { id: rt.id, on: false });
    assert.equal(off.nextAt, undefined);
    await dueNow(r, rt.id);
    assert.equal(runsOf(r.e, rt.id).length, 0, "off runs nothing");
    await r.e.call("bots.removeRoutine", { id: rt.id });
    assert.ok(!r.e.store.botRoutines.some((x) => x.id === rt.id));
    assert.ok(events.some((x) => x.type === "bot.routine.removed" && x.id === rt.id));
    assert.ok(events.some((x) => x.type === "bot.routine"));
  } finally {
    r.f.restore();
  }
});

test("Turning a routine off skips its run already due, and a due run whose routine is off by the time its turn would begin never runs", async () => {
  const gates = new Gates();
  const r = await rig(async (text, sink, signal) => {
    if (ROUTINE.test(text)) return sink.text("Morning.");
    await gates.wait(signal);
    sink.text("OK.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id, { title: "Turned off" });
    const quietly = await addRoutine(r.e, r.bot.id, { title: "Off meanwhile" });
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Hi" });
    await until(() => r.e.runtime.isRunning(r.bot.threadId), "the person's turn runs");
    await dueNow(r, rt.id);
    await dueNow(r, quietly.id);
    assert.deepEqual([...runsOf(r.e, rt.id), ...runsOf(r.e, quietly.id)].map((x) => x.state), ["due", "due"]);
    await r.e.call("bots.updateRoutine", { id: rt.id, on: false });
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => [x.state, x.note]), [["skipped", "Its routine was turned off."]]);
    // Off by a way that doesn't touch its runs: the gate looks again as the turn would begin.
    r.e.store.putRoutine({ ...routineOf(r.e, quietly.id), on: false });
    gates.open();
    await until(() => !r.e.runtime.isRunning(r.bot.threadId) && runsOf(r.e, quietly.id)[0].state !== "due", "the gate looked at it");
    await tick(60);
    assert.deepEqual(runsOf(r.e, quietly.id).map((x) => [x.state, x.note]), [["skipped", "Its routine was turned off."]]);
    assert.equal(wakesSent(r.f).length, 0, "neither ran");
  } finally {
    r.f.restore();
  }
});

test("Run now goes through the gate, behind the person's turn, and its caps still hold", async () => {
  const gates = new Gates();
  const r = await rig(async (text, sink, signal) => {
    if (ROUTINE.test(text)) return sink.text("Morning.");
    await gates.wait(signal);
    sink.text("OK.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Hi" });
    await until(() => r.e.runtime.isRunning(r.bot.threadId), "the person's turn runs");
    const run = await r.e.call<WakeRun>("bots.runRoutine", { id: rt.id });
    assert.equal(run.state, "due");
    await assert.rejects(r.e.call("bots.runRoutine", { id: rt.id }), /waiting or going already/);
    gates.open();
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id)[0].state, "posted");
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), week: { from: weekFrom(r.clock.now), tokens: WAKE_ROUTINE_WEEK } });
    const capped = await r.e.call<WakeRun>("bots.runRoutine", { id: rt.id });
    assert.equal(capped.state, "skipped");
    assert.equal(routineOf(r.e, rt.id).stopped?.by, "cap");
  } finally {
    r.f.restore();
  }
});

test("Run now runs a routine that is off, which stays off, and says when a full plan holds that run back", async () => {
  const r = await rig(async (_t, sink) => sink.text("Morning."));
  try {
    // As a role or an import brings one: off until the person turns it on.
    const rt = await r.e.call<BotRoutine>("bots.addRoutine", { botId: r.bot.id, title: "Morning note", what: "Write me a note.", when: { kind: "daily", at: "07:00" }, on: false });
    assert.notEqual((await r.e.call<WakeRun>("bots.runRoutine", { id: rt.id })).state, "skipped");
    await ended(r.e, rt.id);
    assert.deepEqual([runsOf(r.e, rt.id).map((x) => x.state), wakesSent(r.f).length], [["posted"], 1]);
    assert.deepEqual([routineOf(r.e, rt.id).on, routineOf(r.e, rt.id).nextAt], [false, undefined]);
    // Nothing looks at a routine that is off, so its run never waits for a reset: it says why it didn't go.
    r.e.bots.wakes.readPlan = async () => ({ provider: "claude", label: "Claude Code", at: r.clock.now, windows: [{ label: "5-hour window", usedPercent: 95, resetsAt: r.clock.now + HOUR }] });
    r.clock.now += 10 * MIN;
    const held = await r.e.call<WakeRun>("bots.runRoutine", { id: rt.id });
    assert.deepEqual([held.state, held.note], ["skipped", "Skipped: Claude Code's 5-hour window was at 95%."]);
    // One Liner paused for its failures may be tried by hand too, and stays paused.
    r.e.bots.wakes.readPlan = async () => undefined;
    r.clock.now += 10 * MIN;
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), stopped: { by: "failures", why: "No remote", at: r.clock.now } });
    await r.e.call("bots.runRoutine", { id: rt.id });
    await ended(r.e, rt.id);
    assert.deepEqual([runsOf(r.e, rt.id).at(-1)!.state, routineOf(r.e, rt.id).stopped?.by], ["posted", "failures"]);
  } finally {
    r.f.restore();
  }
});

test("Run now that fails three times on a routine that is off says why each time, and nothing says the routine stopped", async () => {
  const r = await rig(async (_t, sink) => sink.error("The tool broke."));
  try {
    const rt = await r.e.call<BotRoutine>("bots.addRoutine", { botId: r.bot.id, title: "Morning note", what: "Write me a note.", when: { kind: "daily", at: "07:00" }, on: false });
    for (let i = 0; i < 3; i++) (await r.e.call("bots.runRoutine", { id: rt.id }), await ended(r.e, rt.id));
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => [x.state, x.note]), Array(3).fill(["failed", "Its turn failed: The tool broke."]));
    assert.deepEqual([routineOf(r.e, rt.id).on, routineOf(r.e, rt.id).stopped, r.notes], [false, undefined, []]);
  } finally {
    r.f.restore();
  }
});

test("A once routine whose time has passed isn't turned on again without a new time", async () => {
  const r = await rig(async (_t, sink) => sink.text("Done."));
  try {
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "once", at: r.clock.now + MIN } });
    await r.e.bots.wakes.tick((r.clock.now += 2 * MIN));
    await ended(r.e, rt.id);
    assert.equal(routineOf(r.e, rt.id).on, false);
    await assert.rejects(r.e.call("bots.updateRoutine", { id: rt.id, on: true }), /Its time has passed\. Pick a new one first/);
    assert.equal(routineOf(r.e, rt.id).on, false);
    // Its words can still be changed, with the time it has.
    assert.equal((await r.e.call<BotRoutine>("bots.updateRoutine", { id: rt.id, title: "Another name", when: routineOf(r.e, rt.id).when })).title, "Another name");
    const at = r.clock.now + HOUR;
    const on = await r.e.call<BotRoutine>("bots.updateRoutine", { id: rt.id, on: true, when: { kind: "once", at } });
    assert.deepEqual([on.on, on.nextAt], [true, at]);
  } finally {
    r.f.restore();
  }
});

test("Add on a bot's offer makes the routine as the card showed it, No declines it, and the bot hears each once with its next turn", async () => {
  const r = await rig(async (_t, sink) => sink.text("OK."));
  try {
    await r.e.bots.call(r.bot.threadId, "bot_routine", { title: "Morning note", what: "Write me a morning note.", when: { kind: "daily", at: "07:00", days: [1, 2, 3, 4, 5] }, at_limit: "skip" });
    await r.e.bots.call(r.bot.threadId, "bot_routine", { title: "Hourly", what: "Look at the queue.", when: { kind: "every", minutes: 60 } });
    const [yes, no] = r.e.store.timeline(r.bot.threadId).filter((x) => x.kind === "routineoffer");
    const made = await r.e.call<BotRoutine>("bots.answerRoutine", { threadId: r.bot.threadId, item: yes.id, yes: true });
    assert.equal(made.by, "bot");
    assert.equal(made.title, "Morning note");
    assert.equal(made.atLimit, "skip");
    // Its time is the person's: the engine's own zone goes on it when the app sends none (step 5).
    assert.deepEqual(made.when, { kind: "daily", at: "07:00", days: [1, 2, 3, 4, 5], zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    assert.equal(await r.e.call("bots.answerRoutine", { threadId: r.bot.threadId, item: no.id, yes: false }), null);
    const items = r.e.store.timeline(r.bot.threadId);
    const y = items.find((x) => x.id === yes.id);
    const n = items.find((x) => x.id === no.id);
    assert.ok(y?.kind === "routineoffer" && y.state === "added" && y.routineId === made.id);
    assert.ok(n?.kind === "routineoffer" && n.state === "declined");
    await assert.rejects(r.e.call("bots.answerRoutine", { threadId: r.bot.threadId, item: yes.id, yes: true }), /answered already/);
    await tick(40);
    assert.equal(r.f.texts.length, 0, "no turn starts only to tell it");
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Thanks" });
    await until(() => r.f.texts.length === 1 && !r.e.runtime.isRunning(r.bot.threadId), "its next turn");
    assert.match(r.f.texts[0].text, /pressed Add on your routine “Morning note”, so it runs weekdays at 07:00/);
    assert.match(r.f.texts[0].text, /pressed No on your routine “Hourly”/);
    await r.e.call("thread.send", { id: r.bot.threadId, text: "And?" });
    await until(() => r.f.texts.length === 2 && !r.e.runtime.isRunning(r.bot.threadId), "the turn after");
    assert.doesNotMatch(r.f.texts[1].text, /pressed/, "heard once");
  } finally {
    r.f.restore();
  }
});

test("While you were away gathers each bot's wakes as bars, then posts, failures, skipped runs, results, open questions and stopped routines, oldest first, with the wakes' tokens", async () => {
  let n = 0;
  const r = await rig(async (_t, sink) => {
    sink.usage({ inputTokens: 1000, outputTokens: 200, cacheReadTokens: 5000 });
    sink.text(n++ === 0 ? "Gull saw the nightly build fail at 2:16." : "Nothing new.");
  });
  try {
    const since = r.clock.now;
    const rt = await addRoutine(r.e, r.bot.id, { title: "Nightly build" });
    r.clock.now += MIN;
    await dueNow(r, rt.id);
    await ended(r.e, rt.id);
    r.e.store.putItem(r.bot.threadId, { kind: "result", id: "res_x", turn: r.e.store.thread(r.bot.threadId).turns, at: r.clock.now + 4 * MIN, taskId: "task_x", title: "Fix the login", state: "done", text: "Fixed." });
    r.e.store.putRun({ id: "wr_skip", botId: r.bot.id, routineId: rt.id, dueAt: r.clock.now + 2 * MIN, state: "skipped", note: "Skipped: Claude Code's 5-hour window was at 93%.", endedAt: r.clock.now + 2 * MIN });
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), stopped: { by: "failures", why: "The repository has no remote", at: r.clock.now + 3 * MIN } });
    r.clock.now += 10 * MIN;
    const away = await r.e.call<AwayView>("bots.away", { since });
    assert.equal(away.from, since);
    assert.equal(away.to, r.clock.now);
    assert.equal(away.lanes.length, 1);
    assert.equal(away.lanes[0].botId, r.bot.id);
    assert.deepEqual(away.lanes[0].runs.map((x) => x.state), ["posted"]);
    const kinds = away.rows.map((x) => x.kind);
    assert.ok(kinds.includes("posted") && kinds.includes("skipped") && kinds.includes("result") && kinds.includes("paused"), kinds.join());
    const posted = away.rows.find((x) => x.kind === "posted")!;
    assert.equal(posted.text, "Nightly build: Gull saw the nightly build fail at 2:16.");
    assert.equal(posted.threadId, r.bot.threadId);
    assert.ok(posted.itemId, "it opens where it happened");
    assert.deepEqual([...away.rows].sort((a, b) => a.at - b.at), away.rows, "oldest first");
    assert.equal(away.tokens, 1000 + 200 + 500, "cached reads at a tenth");
    assert.equal(wakesSent(r.f).length, 1);
    const later = await r.e.call<AwayView>("bots.away", { since: r.clock.now + HOUR * 5 });
    assert.equal(later.rows.length, 0);
  } finally {
    r.f.restore();
  }
});

test("The app's snapshot carries the bots' routines, waits and runs", async () => {
  const r = await rig();
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.bots.call(r.bot.threadId, "bot_wait", { for: "the build", request: "Look at it." });
    const snap = await r.e.call<Snapshot>("state.get", {});
    assert.deepEqual(snap.botRoutines?.map((x) => x.id), [rt.id]);
    assert.equal(snap.botWaits?.length, 1);
    assert.ok(Array.isArray(snap.wakeRuns));
  } finally {
    r.f.restore();
  }
});
