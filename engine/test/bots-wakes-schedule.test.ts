/*
  When a bot's routine is due (bot-wakes.ts): the next time of each kind of schedule, a `once` that turns itself off, runs missed
  while Liner Code wasn't running joined into one or skipped, times while the bot was paused that just didn't happen, the weekly
  caps, the last tenth of a plan window kept for the person, waiting out a limit on proof and giving up, and a turn cut by a limit
  that picks up where it left off, or gives up after three waits. A limit with no time for its end, a computer that slept, a quit while
  the plan was read and a disk that can't be written lose no run and hold none for good. Claude Code is faked and the clock is the test's. Run with
  `node --test engine/test/bots-wakes-schedule.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync } from "node:fs";
import type { ToolLimits, WakeRun, WakeWhen } from "../../contracts/src/index.ts";
import { WAKE_LIMIT_TRIES, weekFrom } from "../../contracts/src/index.ts";
import { checkWhen, dueBetween, nextAt } from "../src/bot-wakes.ts";
import { boot, Gates, makeBot, tick, until } from "./bots-stand-in.ts";
import { addRoutine, DAY, dueNow, ended, HOUR, MIN, rig, ROUTINE, routineOf, runsOf, wakesSent, WEDNESDAY } from "./bots-wakes-rig.ts";

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m, 0).getTime();
const plan = (percent: number, resetsAt?: number): ToolLimits => ({ provider: "claude", label: "Claude Code", at: Date.now(), windows: [{ label: "5-hour window", usedPercent: percent, ...(resetsAt ? { resetsAt } : {}) }] });

test("Each kind of schedule finds its next time: a daily time on its days, a rhythm stepping on, a once only while still ahead, a check after its minutes", () => {
  // Friday 18 December, 18:00: weekdays at 07:00 is next on Monday the 21st.
  assert.equal(nextAt({ kind: "daily", at: "07:00", days: [1, 2, 3, 4, 5] }, at(18, 18)), at(21, 7));
  assert.equal(nextAt({ kind: "daily", at: "07:00" }, at(18, 6)), at(18, 7));
  assert.equal(nextAt({ kind: "daily", at: "07:00" }, at(18, 7)), at(19, 7), "a time that is now is the next day's");
  assert.equal(nextAt({ kind: "every", minutes: 120 }, at(18, 10)), at(18, 12));
  assert.equal(nextAt({ kind: "every", minutes: 120 }, at(18, 15, 30), at(18, 10)), at(18, 16), "a rhythm keeps its own steps");
  assert.equal(nextAt({ kind: "once", at: at(18, 9) }, at(18, 10)), undefined);
  assert.equal(nextAt({ kind: "check", command: ["true"], minutes: 15 }, at(18, 10)), at(18, 10, 15));
  assert.equal(nextAt({ kind: "check", command: ["true"], minutes: 15 }, at(18, 10), undefined, 60), at(18, 11), "a failed check waits its backoff");
  assert.deepEqual(dueBetween({ kind: "daily", at: "07:00" }, at(14, 7), at(17, 10)), { count: 4, latest: at(17, 7) });
  assert.deepEqual(dueBetween({ kind: "every", minutes: 60 }, at(17, 7), at(17, 10, 30)), { count: 4, latest: at(17, 10) });
});

test("A schedule is checked as the person gave it: a time of day, days 0 to 6, a rhythm of 60 to 1,440 minutes, a check of 5 to 240 with a command, a once still to come", () => {
  const now = WEDNESDAY;
  assert.deepEqual(checkWhen({ kind: "daily", at: "7:05" }, now), { kind: "daily", at: "07:05" });
  for (const bad of [{ kind: "daily", at: "25:00" }, { kind: "daily", at: "07:00", days: [7] }, { kind: "daily", at: "07:00", days: [] }, { kind: "every", minutes: 30 }, { kind: "every", minutes: 2000 }, { kind: "check", command: ["gh"], minutes: 3 }, { kind: "check", command: [], minutes: 15 }, { kind: "check", command: "gh pr list", minutes: 15 }, { kind: "once", at: now - 1 }, { kind: "hourly" }])
    assert.throws(() => checkWhen(bad, now), JSON.stringify(bad));
  assert.deepEqual(checkWhen({ kind: "check", command: ["gh", "pr", "list"] }, now), { kind: "check", command: ["gh", "pr", "list"], minutes: 15 });
});

test("A once routine runs once and turns itself off", async () => {
  const r = await rig(async (_t, sink) => sink.text("Done."));
  try {
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "once", at: r.clock.now + HOUR } });
    assert.equal(routineOf(r.e, rt.id).nextAt, r.clock.now + HOUR);
    r.clock.now += HOUR + MIN;
    await r.e.bots.wakes.tick(r.clock.now);
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id).length, 1);
    assert.equal(routineOf(r.e, rt.id).on, false);
    assert.equal(routineOf(r.e, rt.id).nextAt, undefined);
    r.clock.now += DAY;
    await r.e.bots.wakes.tick(r.clock.now);
    assert.equal(runsOf(r.e, rt.id).length, 1, "never again");
  } finally {
    r.f.restore();
  }
});

test("Runs missed while Liner Code wasn't running are one run that stands for all of them, when the last is under twelve hours late", async () => {
  const r = await rig(async (_t, sink) => sink.text("Morning."));
  try {
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "daily", at: "07:00" } });
    // The Mac was off from Saturday: Sunday to Wednesday 07:00 were missed; it is Wednesday 10:00 now.
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), nextAt: at(13, 7) });
    r.e.bots.wakes.start(r.clock.now);
    await ended(r.e, rt.id);
    const runs = runsOf(r.e, rt.id);
    assert.equal(runs.length, 1);
    assert.equal(runs[0].joined, 4);
    assert.equal(runs[0].state, "posted");
    assert.match(wakesSent(r.f)[0], /4 of its times came .*, so this one run stands for all of them/);
    assert.equal(routineOf(r.e, rt.id).nextAt, at(17, 7));
  } finally {
    r.e.bots.wakes.stop();
    r.f.restore();
  }
});

test("Runs missed too long ago, or by a routine that skips them, are one skipped row and no turn", async () => {
  const r = await rig();
  try {
    const late = await addRoutine(r.e, r.bot.id, { title: "Late", when: { kind: "daily", at: "07:00", days: [1] } });
    const skips = await addRoutine(r.e, r.bot.id, { title: "Skips", when: { kind: "every", minutes: 60 }, missed: "skip" });
    // Monday 07:00 was missed, more than twelve hours ago; the hourly one missed three hours.
    r.e.store.putRoutine({ ...routineOf(r.e, late.id), nextAt: at(14, 7) });
    r.e.store.putRoutine({ ...routineOf(r.e, skips.id), nextAt: r.clock.now - 3 * HOUR + MIN });
    r.e.bots.wakes.start(r.clock.now);
    await tick(60);
    assert.deepEqual(runsOf(r.e, late.id).map((x) => [x.state, x.note]), [["skipped", "Missed 1 run while Liner Code wasn't running."]]);
    assert.deepEqual(runsOf(r.e, skips.id).map((x) => [x.state, x.note]), [["skipped", "Missed 3 runs while Liner Code wasn't running."]]);
    assert.equal(wakesSent(r.f).length, 0);
  } finally {
    r.e.bots.wakes.stop();
    r.f.restore();
  }
});

test("Times that came while the bot was paused just didn't happen: no run, nothing missed, the next time ahead", async () => {
  const r = await rig();
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.call("bots.update", { id: r.bot.id, paused: true });
    await dueNow(r, rt.id);
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), nextAt: r.clock.now - 5 * HOUR });
    r.e.bots.wakes.start(r.clock.now);
    await tick(40);
    assert.equal(runsOf(r.e, rt.id).length, 0);
    assert.ok(routineOf(r.e, rt.id).nextAt! > r.clock.now);
  } finally {
    r.e.bots.wakes.stop();
    r.f.restore();
  }
});

test("A routine at its weekly cap stops until Monday with a skipped row and no turn, and the new week starts it again", async () => {
  const r = await rig(async (_t, sink) => sink.text("Morning."));
  try {
    const rt = await addRoutine(r.e, r.bot.id, { weekCap: 50_000 });
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), week: { from: weekFrom(r.clock.now), tokens: 50_000 } });
    await dueNow(r, rt.id);
    const stopped = routineOf(r.e, rt.id);
    assert.equal(stopped.stopped?.by, "cap");
    assert.match(stopped.stopped!.why, /starts again Monday/);
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => x.state), ["skipped"]);
    assert.equal(wakesSent(r.f).length, 0);
    // Times this week meanwhile run nothing.
    r.clock.now += 2 * HOUR;
    await dueNow(r, rt.id);
    assert.equal(runsOf(r.e, rt.id).length, 1);
    // Monday.
    r.clock.now = weekFrom(r.clock.now) + 7 * DAY + 8 * HOUR;
    await dueNow(r, rt.id);
    assert.equal(routineOf(r.e, rt.id).stopped, undefined);
    await until(() => runsOf(r.e, rt.id).length === 2, "it runs again");
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id).at(-1)!.state, "posted");
  } finally {
    r.f.restore();
  }
});

test("A bot whose wakes reached its own weekly cap runs no routine, and the bot still answers the person", async () => {
  const r = await rig(async (_t, sink) => sink.text("Morning."));
  try {
    await r.e.call("bots.update", { id: r.bot.id, wakeCap: 200_000 });
    assert.equal(r.e.store.bot(r.bot.id).wakeCap, 200_000);
    r.e.store.putBot({ ...r.e.store.bot(r.bot.id), wakeWeek: { from: weekFrom(r.clock.now), tokens: 200_000 } });
    const rt = await addRoutine(r.e, r.bot.id);
    await dueNow(r, rt.id);
    assert.equal(routineOf(r.e, rt.id).stopped?.by, "cap");
    assert.match(runsOf(r.e, rt.id)[0].note ?? "", /Keel's wakes used their 200 thousand tokens/);
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Still there?" });
    await until(() => r.e.store.thread(r.bot.threadId).status === "done", "it answered");
    // Raising its cap starts the routine again.
    await r.e.call("bots.update", { id: r.bot.id, wakeCap: 400_000 });
    assert.equal(routineOf(r.e, rt.id).stopped, undefined);
    await assert.rejects(r.e.call("bots.update", { id: r.bot.id, wakeCap: 12.5 }));
  } finally {
    r.f.restore();
  }
});

test("A routine doesn't start while a window of its tool's plan is at 90% or more: it waits for the reset, or skips naming the window", async () => {
  const r = await rig();
  try {
    const reset = r.clock.now + 2 * HOUR;
    r.e.bots.wakes.readPlan = async () => plan(93, reset);
    const waits = await addRoutine(r.e, r.bot.id, { title: "Waits" });
    const skips = await addRoutine(r.e, r.bot.id, { title: "Skips", atLimit: "skip" });
    await dueNow(r, waits.id);
    await dueNow(r, skips.id);
    const w = runsOf(r.e, waits.id)[0];
    assert.equal(w.state, "waiting");
    const until1 = routineOf(r.e, waits.id).waiting!.until;
    assert.ok(until1 >= reset + 30_000 && until1 < reset + 60_000, "30 seconds after the reset, spread by up to 30 more");
    assert.equal(routineOf(r.e, waits.id).waiting!.tries, 1);
    assert.deepEqual(runsOf(r.e, skips.id).map((x) => [x.state, x.note]), [["skipped", "Skipped: Claude Code's 5-hour window was at 93%."]]);
    assert.equal(wakesSent(r.f).length, 0);
  } finally {
    r.f.restore();
  }
});

test("A plan that reports no windows (an API key) has no 90% line", async () => {
  const r = await rig(async (_t, sink) => sink.text("Morning."));
  try {
    r.e.bots.wakes.readPlan = async () => ({ provider: "claude", label: "Claude Code", at: Date.now(), windows: [] });
    const rt = await addRoutine(r.e, r.bot.id);
    await dueNow(r, rt.id);
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id)[0].state, "posted");
  } finally {
    r.f.restore();
  }
});

test("A run waiting out a limit goes only on proof, a fresh reading under the line, and gives up after three waits", async () => {
  const r = await rig(async (_t, sink) => sink.text("Morning."));
  try {
    let percent = 95;
    let reads = 0;
    r.e.bots.wakes.readPlan = async () => (reads++, plan(percent, r.clock.now + HOUR));
    const goes = await addRoutine(r.e, r.bot.id, { title: "Goes" });
    await dueNow(r, goes.id);
    assert.equal(runsOf(r.e, goes.id)[0].state, "waiting");
    // Its time comes, and the plan is still full: it waits again.
    r.clock.now = routineOf(r.e, goes.id).waiting!.until + 1000;
    await r.e.bots.wakes.tick(r.clock.now);
    assert.equal(routineOf(r.e, goes.id).waiting!.tries, 2);
    // Read again past the reading's four minutes: under the line now.
    percent = 40;
    r.clock.now = routineOf(r.e, goes.id).waiting!.until + 1000;
    await r.e.bots.wakes.tick(r.clock.now);
    await ended(r.e, goes.id);
    assert.equal(runsOf(r.e, goes.id).length, 1, "the waiting run is the one that ran");
    assert.equal(runsOf(r.e, goes.id)[0].state, "posted");
    assert.equal(routineOf(r.e, goes.id).waiting, undefined);
    // Another that never sees the plan come down, once the last reading's four minutes are over.
    percent = 99;
    r.clock.now += 5 * MIN;
    const gives = await addRoutine(r.e, r.bot.id, { title: "Gives up" });
    await dueNow(r, gives.id);
    for (let i = 0; i < WAKE_LIMIT_TRIES; i++) {
      r.clock.now = routineOf(r.e, gives.id).waiting!.until + 1000;
      await r.e.bots.wakes.tick(r.clock.now);
    }
    assert.deepEqual(runsOf(r.e, gives.id).map((x) => [x.state, x.note]), [["skipped", "Gave up waiting for the plan."]]);
    assert.equal(routineOf(r.e, gives.id).waiting, undefined);
    assert.ok(reads >= 5);
  } finally {
    r.f.restore();
  }
});

test("Plan readings are paced: one reading is good for four minutes, and a failed read waits five minutes, then ten", async () => {
  const r = await rig();
  try {
    let reads = 0;
    let fail = false;
    r.e.bots.wakes.readPlan = async () => {
      reads++;
      if (fail) throw new Error("429");
      return plan(10);
    };
    const bot = r.e.store.bot(r.bot.id);
    await r.e.bots.wakes.full(bot);
    await r.e.bots.wakes.full(bot);
    assert.equal(reads, 1, "one reading for four minutes");
    r.clock.now += 5 * MIN;
    fail = true;
    await r.e.bots.wakes.full(bot);
    assert.equal(reads, 2);
    r.clock.now += 4 * MIN;
    await r.e.bots.wakes.full(bot);
    assert.equal(reads, 2, "a failed read waits five minutes");
    r.clock.now += 2 * MIN;
    await r.e.bots.wakes.full(bot);
    assert.equal(reads, 3);
    r.clock.now += 6 * MIN;
    await r.e.bots.wakes.full(bot);
    assert.equal(reads, 3, "then ten");
  } finally {
    r.f.restore();
  }
});

test("A run that comes due while the plan is read afresh for another waits for that reading, once, and doesn't ask the gate without end", async () => {
  const r = await rig((_t, sink) => sink.text("Morning."));
  try {
    let used = 95;
    let slow = false;
    r.e.bots.wakes.readPlan = async () => {
      if (slow) await tick(100);
      return { provider: "claude", label: "Claude Code", at: r.clock.now, windows: [{ label: "5-hour window", usedPercent: used }] };
    };
    const cove = await makeBot(r.e, { name: "Cove" });
    const [waits, due] = [await addRoutine(r.e, r.bot.id), await addRoutine(r.e, cove.id)];
    await dueNow(r, waits.id);
    const until_ = routineOf(r.e, waits.id).waiting!.until;
    // Read again two minutes before the wait is over, which is good for a run that comes due and too old for one that waits.
    r.clock.now = until_ - 2 * MIN;
    await r.e.bots.wakes.full(r.e.store.bot(r.bot.id));
    [used, slow] = [5, true];
    let asked = 0;
    const deliver = r.e.bots.deliver.bind(r.e.bots);
    // Without end, nothing else would ever run, this test's own end neither: past any number it could need, it throws.
    r.e.bots.deliver = (id, again) => {
      if (++asked > 500) throw new Error("The gate is asked without end.");
      return deliver(id, again);
    };
    const look = r.e.bots.wakes.tick((r.clock.now = until_ + 1000));
    r.e.store.putRun({ id: "wr_due", botId: cove.id, routineId: due.id, dueAt: r.clock.now, state: "due" });
    r.e.bots.deliver(cove.id);
    await look;
    for (const x of [waits, due]) await ended(r.e, x.id);
    assert.deepEqual([waits, due].map((x) => runsOf(r.e, x.id).map((y) => y.state)), [["posted"], ["posted"]]);
  } finally {
    r.f.restore();
  }
});

test("A wake turn that runs out of plan waits for the reset, and its turn then picks up where it left off", async () => {
  let n = 0;
  const r = await rig(async (text, sink) => {
    if (!/your routine/.test(text)) return sink.text("OK.");
    if (n++ === 0) {
      sink.text("Halfway…");
      sink.limited("You've hit your limit", Date.now() + HOUR);
      return;
    }
    sink.text("Done now.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    await dueNow(r, rt.id);
    await until(() => runsOf(r.e, rt.id)[0]?.state === "waiting" && !r.e.runtime.isRunning(r.bot.threadId), "it waits for the reset");
    assert.equal(r.e.store.thread(r.bot.threadId).status, "limited");
    assert.equal(r.notes.length, 0, "a wake's limit tells nobody");
    // Past the reset (the runtime's own: the tool said an hour).
    r.clock.now = Date.now() + 2 * HOUR;
    r.e.store.patchThread(r.bot.threadId, { limit: { ...r.e.store.thread(r.bot.threadId).limit!, until: Date.now() - 1000 } });
    (r.e.runtime as unknown as { limitedUntil: Map<string, number> }).limitedUntil.set("claude", Date.now() - 1000);
    r.e.store.putRoutine({ ...routineOf(r.e, rt.id), waiting: { ...routineOf(r.e, rt.id).waiting!, until: r.clock.now - 1 } });
    await r.e.bots.wakes.tick(r.clock.now);
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id).length, 1);
    assert.equal(runsOf(r.e, rt.id)[0].state, "posted");
    assert.match(wakesSent(r.f)[1], /Pick up where you left off and redo nothing/);
  } finally {
    r.f.restore();
  }
});

test("A once routine whose run waits out the plan's line stays on, runs once when the plan comes down, and only then turns itself off", async () => {
  const r = await rig(async (_t, sink) => sink.text("Morning."));
  try {
    let percent = 95;
    r.e.bots.wakes.readPlan = async () => plan(percent, r.clock.now + HOUR);
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "once", at: r.clock.now + 10 * MIN } });
    r.clock.now += 11 * MIN;
    await r.e.bots.wakes.tick(r.clock.now);
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => x.state), ["waiting"]);
    assert.equal(routineOf(r.e, rt.id).on, true, "on while its run waits, so the schedule still looks at it");
    assert.equal(routineOf(r.e, rt.id).nextAt, undefined);
    await r.e.bots.wakes.tick(r.clock.now + MIN);
    assert.equal(runsOf(r.e, rt.id).length, 1, "never a second run");
    percent = 10;
    r.clock.now = routineOf(r.e, rt.id).waiting!.until + 1000;
    await r.e.bots.wakes.tick(r.clock.now);
    await ended(r.e, rt.id);
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => x.state), ["posted"]);
    assert.equal(routineOf(r.e, rt.id).on, false, "off once its run has ended");
    r.clock.now += DAY;
    await r.e.bots.wakes.tick(r.clock.now);
    await tick(30);
    assert.equal(runsOf(r.e, rt.id).length, 1);
    assert.equal(wakesSent(r.f).length, 1);
  } finally {
    r.f.restore();
  }
});

test("A once routine that skips at the plan's line, or gives up waiting for it, turns itself off then", async () => {
  const r = await rig();
  try {
    r.e.bots.wakes.readPlan = async () => plan(99, r.clock.now + HOUR);
    const skips = await addRoutine(r.e, r.bot.id, { title: "Skips", atLimit: "skip", when: { kind: "once", at: r.clock.now + 10 * MIN } });
    const gives = await addRoutine(r.e, r.bot.id, { title: "Gives up", when: { kind: "once", at: r.clock.now + 10 * MIN } });
    r.clock.now += 11 * MIN;
    await r.e.bots.wakes.tick(r.clock.now);
    assert.deepEqual(runsOf(r.e, skips.id).map((x) => x.state), ["skipped"]);
    assert.equal(routineOf(r.e, skips.id).on, false);
    assert.equal(routineOf(r.e, gives.id).on, true);
    for (let i = 0; i < WAKE_LIMIT_TRIES; i++) {
      r.clock.now = routineOf(r.e, gives.id).waiting!.until + 1000;
      await r.e.bots.wakes.tick(r.clock.now);
    }
    assert.deepEqual(runsOf(r.e, gives.id).map((x) => [x.state, x.note]), [["skipped", "Gave up waiting for the plan."]]);
    assert.equal(routineOf(r.e, gives.id).on, false);
    assert.equal(wakesSent(r.f).length, 0);
  } finally {
    r.f.restore();
  }
});

test("Times a routine comes due while its run waits for the bot join that run, so one turn stands for them all", async () => {
  const gates = new Gates();
  const r = await rig(async (text, sink, signal) => {
    if (ROUTINE.test(text)) return sink.text("Morning.");
    await gates.wait(signal);
    sink.text("OK.");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "every", minutes: 60 } });
    await r.e.call("thread.send", { id: r.bot.threadId, text: "A long job" });
    await until(() => r.e.runtime.isRunning(r.bot.threadId), "the person's turn runs");
    for (let i = 0; i < 5; i++) {
      r.clock.now += HOUR + 1000;
      await r.e.bots.wakes.tick(r.clock.now);
    }
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => [x.state, x.joined]), [["due", 5]], "one run, standing for five times");
    gates.open();
    await ended(r.e, rt.id);
    await tick(60);
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => x.state), ["posted"]);
    assert.equal(wakesSent(r.f).length, 1, "one turn");
    assert.match(wakesSent(r.f)[0], /5 of its times came .*, so this one run stands for all of them/);
  } finally {
    r.f.restore();
  }
});

test("A due run meets the plan's line again as its turn would begin: it waits for the reset, or skips, by its routine's choice", async () => {
  const gates = new Gates();
  const r = await rig(async (text, sink, signal) => {
    if (ROUTINE.test(text)) return sink.text("Morning.");
    await gates.wait(signal);
    sink.text("OK.");
  });
  try {
    let percent = 10;
    let reads = 0;
    r.e.bots.wakes.readPlan = async () => (reads++, plan(percent, r.clock.now + HOUR));
    const waits = await addRoutine(r.e, r.bot.id, { title: "Waits" });
    const skips = await addRoutine(r.e, r.bot.id, { title: "Skips", atLimit: "skip" });
    await r.e.call("thread.send", { id: r.bot.threadId, text: "A long job" });
    await until(() => r.e.runtime.isRunning(r.bot.threadId), "the person's turn runs");
    await dueNow(r, waits.id);
    await dueNow(r, skips.id);
    assert.deepEqual([...runsOf(r.e, waits.id), ...runsOf(r.e, skips.id)].map((x) => x.state), ["due", "due"]);
    assert.equal(reads, 1, "one reading for both, as reads are paced");
    // The person's turn goes on past the reading's four minutes, and the plan fills meanwhile.
    percent = 95;
    r.clock.now += 5 * MIN;
    gates.open();
    await until(() => runsOf(r.e, waits.id)[0].state === "waiting" && runsOf(r.e, skips.id)[0].state === "skipped" && !r.e.runtime.isRunning(r.bot.threadId), "both met the line");
    await tick(60);
    assert.equal(reads, 2, "read once more, as the pacing allows, not once a run");
    assert.equal(runsOf(r.e, skips.id)[0].note, "Skipped: Claude Code's 5-hour window was at 95%.");
    assert.ok(routineOf(r.e, waits.id).waiting, "it waits for the reset");
    assert.equal(wakesSent(r.f).length, 0);
  } finally {
    r.f.restore();
  }
});

test("A due run meets its caps and its routine's stop again as its turn would begin, a cap stop included", async () => {
  const gates = new Gates();
  const r = await rig(async (text, sink, signal) => {
    if (ROUTINE.test(text)) return sink.text("Morning.");
    await gates.wait(signal);
    sink.text("OK.");
  });
  try {
    const capped = await addRoutine(r.e, r.bot.id, { title: "Bot's cap" });
    const stopped = await addRoutine(r.e, r.bot.id, { title: "Stopped by its cap" });
    await r.e.call("thread.send", { id: r.bot.threadId, text: "A long job" });
    await until(() => r.e.runtime.isRunning(r.bot.threadId), "the person's turn runs");
    await dueNow(r, capped.id);
    await dueNow(r, stopped.id);
    // Meanwhile the bot's wakes reach its cap, and the other routine was stopped by its own.
    r.e.store.putBot({ ...r.e.store.bot(r.bot.id), wakeWeek: { from: weekFrom(r.clock.now), tokens: 3_000_000 } });
    r.e.store.putRoutine({ ...routineOf(r.e, stopped.id), stopped: { by: "cap", why: "It used its 1 million tokens for this week, so it starts again Monday.", at: r.clock.now } });
    gates.open();
    await until(() => !r.e.runtime.isRunning(r.bot.threadId) && runsOf(r.e, capped.id)[0].state !== "due" && runsOf(r.e, stopped.id)[0].state !== "due", "both were looked at");
    await tick(60);
    assert.deepEqual(runsOf(r.e, capped.id).map((x) => x.state), ["skipped"]);
    assert.match(runsOf(r.e, capped.id)[0].note!, /Keel's wakes used their 3 million tokens/);
    assert.deepEqual(runsOf(r.e, stopped.id).map((x) => [x.state, x.note]), [["skipped", "It used its 1 million tokens for this week, so it starts again Monday."]]);
    assert.equal(wakesSent(r.f).length, 0);
  } finally {
    r.f.restore();
  }
});

/** What a wake turn that met a limit with no time for its end leaves behind: its run waits, its chat is limited, and nothing runs. */
const outWithNoTime = (r: Awaited<ReturnType<typeof rig>>, id: string) => until(() => runsOf(r.e, id).at(-1)?.state === "waiting" && !r.e.runtime.isRunning(r.bot.threadId), "it ran out");

test("A limit that came with no time for its end holds a bot's routine for an hour, not for good, on a plan as on a key", async () => {
  for (const windows of [[], [{ label: "5-hour window", usedPercent: 5 }]]) {
    let out = true;
    const r = await rig((_t, sink) => (out ? sink.limited("You've hit your limit") : sink.text("Morning.")));
    try {
      // The runtime notes when a limit was said by the real clock.
      const from = (r.clock.now = Date.now());
      r.e.bots.wakes.readPlan = async () => ({ provider: "claude", label: "Claude Code", at: r.clock.now, windows });
      const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "every", minutes: 1440 } });
      await dueNow(r, rt.id);
      await outWithNoTime(r, rt.id);
      out = false;
      for (; r.clock.now < from + 55 * MIN; r.clock.now += 5 * MIN) await r.e.bots.wakes.tick(r.clock.now);
      assert.deepEqual([wakesSent(r.f).length, runsOf(r.e, rt.id)[0].state], [1, "waiting"], "not before the hour");
      for (; r.clock.now < from + 2 * HOUR; r.clock.now += 5 * MIN) (await r.e.bots.wakes.tick(r.clock.now), await tick(5));
      await ended(r.e, rt.id);
      assert.deepEqual(runsOf(r.e, rt.id).map((x) => x.state), ["posted"], "the run that waited is the one that ran");
      assert.notEqual(r.e.store.thread(r.bot.threadId).status, "limited");
    } finally {
      r.f.restore();
    }
  }
});

test("After such a limit a plan that still reads full holds the routine back past the hour, and a wait too, which goes once the window starts again", async () => {
  let out = true;
  const r = await rig((_t, sink) => (out ? sink.limited("You've hit your limit") : sink.text("Morning.")));
  try {
    const from = (r.clock.now = Date.now());
    const resetsAt = from + 2 * DAY;
    r.e.bots.wakes.readPlan = async () => ({ provider: "claude", label: "Claude Code", at: r.clock.now, windows: [{ label: "Weekly", kind: "weekly", usedPercent: r.clock.now < resetsAt ? 100 : 1, resetsAt }] });
    await r.e.bots.call(r.bot.threadId, "bot_wait", { for: "the build ends", request: "Say how it went." });
    const wait = r.e.store.botWaits[0];
    // The person's own turn met the limit, then the build ended.
    await r.e.call("thread.send", { id: r.bot.threadId, text: "Hello" });
    await until(() => r.e.store.thread(r.bot.threadId).status === "limited" && !r.e.runtime.isRunning(r.bot.threadId), "the chat is out of plan");
    out = false;
    r.e.bots.wakes.woke(wait.id, "exit 1");
    const run = () => r.e.store.wakeRuns.find((x) => x.waitId === wait.id)!;
    for (; r.clock.now < from + 30 * HOUR; r.clock.now += 10 * MIN) await r.e.bots.wakes.tick(r.clock.now);
    assert.deepEqual([run().state, wakesSent(r.f).length], ["waiting", 0], "a full plan isn't tried every hour");
    r.clock.now = resetsAt + MIN;
    await r.e.bots.wakes.tick(r.clock.now);
    await until(() => run().state === "posted", "it was told after the reset");
    assert.equal(wakesSent(r.f).length, 1);
  } finally {
    r.f.restore();
  }
});

/** A week's window that starts again at `resetsAt`, with room in it. */
const week = (resetsAt: number): ToolLimits => ({ provider: "claude", label: "Claude Code", at: 1, windows: [{ label: "Weekly", kind: "weekly", usedPercent: 10, resetsAt }] });
/** A routine as the New routine pop-up saves it, its time included, whatever was changed. */
const saveAsIs = (e: Awaited<ReturnType<typeof rig>>["e"], id: string, title: string) => {
  const r = routineOf(e, id);
  return e.call("bots.updateRoutine", { id, title, what: r.what, when: { ...r.when }, atLimit: r.atLimit, missed: r.missed, weekCap: r.weekCap, projectId: r.projectId ?? null });
};

test("Saving a routine with the time it has moves none of its runs: the plan's new week stays days away, and a rhythm keeps its hour", async () => {
  const r = await rig((_t, sink) => sink.text("Done."));
  try {
    const resetsAt = r.clock.now + 5 * DAY;
    r.e.bots.wakes.readPlan = async () => week(resetsAt);
    const big = await addRoutine(r.e, r.bot.id, { title: "Big job", when: { kind: "reset" } });
    const often = await addRoutine(r.e, r.bot.id, { title: "Often", when: { kind: "every", minutes: 720 } });
    r.clock.now += 2 * MIN;
    await r.e.bots.wakes.tick(r.clock.now);
    const was = [routineOf(r.e, big.id).nextAt, routineOf(r.e, often.id).nextAt];
    assert.ok(was[0]! >= resetsAt);
    r.clock.now += 11 * HOUR;
    await saveAsIs(r.e, big.id, "The big job");
    await saveAsIs(r.e, often.id, "Twice a day");
    assert.deepEqual([routineOf(r.e, big.id).title, routineOf(r.e, often.id).title], ["The big job", "Twice a day"]);
    assert.deepEqual([routineOf(r.e, big.id).nextAt, routineOf(r.e, often.id).nextAt], was);
    for (let i = 0; i < 3; i++) await r.e.bots.wakes.tick((r.clock.now += MIN));
    assert.equal(runsOf(r.e, big.id).length, 0, "nothing ran for a title");
    // Another time is another time: the reset it had been told of is no longer its own.
    await r.e.call("bots.updateRoutine", { id: big.id, when: { kind: "every", minutes: 60 } });
    assert.deepEqual([routineOf(r.e, big.id).nextAt, routineOf(r.e, big.id).armed], [r.clock.now + HOUR, undefined]);
  } finally {
    r.f.restore();
  }
});

test("A plan's new week that came while the bot was paused just didn't happen, and one the computer was off for runs late, or not where the routine skips what it missed", async () => {
  const r = await rig((_t, sink) => sink.text("Done."));
  try {
    let resetsAt = r.clock.now + DAY;
    r.e.bots.wakes.readPlan = async () => week(resetsAt);
    const look = async () => (await r.e.bots.wakes.tick(r.clock.now), await tick(20));
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "reset" } });
    r.clock.now += 2 * MIN;
    await look();
    await r.e.call("bots.update", { id: r.bot.id, paused: true });
    r.clock.now = resetsAt + MIN + 1;
    resetsAt += 7 * DAY;
    await look();
    r.clock.now += 4 * DAY;
    await look();
    await r.e.call("bots.update", { id: r.bot.id, paused: false });
    for (let i = 0; i < 3; i++) await ((r.clock.now += MIN), look());
    assert.equal(runsOf(r.e, rt.id).length, 0, "turned on four days later, it waits for the next week");
    assert.ok(routineOf(r.e, rt.id).nextAt! >= resetsAt);
    // Off over the next one.
    const skips = await addRoutine(r.e, r.bot.id, { title: "Skips", when: { kind: "reset" }, missed: "skip" });
    r.clock.now += 2 * MIN;
    await look();
    r.clock.now = resetsAt + 2 * DAY;
    resetsAt += 7 * DAY;
    await look();
    await ended(r.e, rt.id);
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => x.state), ["posted"], "a new week is still new two days on");
    assert.deepEqual(runsOf(r.e, skips.id).map((x) => [x.state, x.note]), [["skipped", "Missed 1 run while this computer was off or asleep."]]);
  } finally {
    r.f.restore();
  }
});

test("Liner Code quit while a due routine's plan was being read loses no run: a once, a watch and a daily routine each go once when it opens", async () => {
  const r = await rig((_t, sink) => sink.text("Done."));
  try {
    r.e.bots.wakes.readPlan = () => new Promise(() => {});
    r.e.bots.wakes.run = async () => ({ code: 0, stdout: "PR 7 merged", stderr: "" });
    const at = r.clock.now + 5 * MIN;
    const once = await addRoutine(r.e, r.bot.id, { title: "Once", when: { kind: "once", at } });
    const daily = await addRoutine(r.e, r.bot.id, { title: "Daily", when: { kind: "daily", at: "10:05" } });
    const merged = await addRoutine(r.e, r.bot.id, { title: "Merged", when: { kind: "check", command: ["gh"], minutes: 15, once: true } });
    r.clock.now = at + 1000;
    void r.e.bots.wakes.tick(r.clock.now);
    await tick(50);
    r.e.bots.wakes.stop();
    // Opened again on what is on disk, as after a crash: nothing is saved as it goes.
    const again = boot(r.e.home);
    again.bots.wakes.now = () => r.clock.now;
    again.bots.wakes.run = async () => ({ code: 0, stdout: "", stderr: "" });
    r.clock.now += MIN;
    again.bots.start();
    for (let i = 0; i < 4; i++) (await again.bots.wakes.tick((r.clock.now += 30_000)), await tick(40));
    for (const x of [once, daily, merged]) await ended(again, x.id);
    assert.deepEqual([once, daily, merged].map((x) => runsOf(again, x.id).map((y) => y.state)), [["posted"], ["posted"], ["posted"]]);
    assert.deepEqual([once, daily, merged].map((x) => routineOf(again, x.id).on), [false, true, false]);
    assert.equal(wakesSent(r.f).filter((x) => x.includes("PR 7 merged")).length, 1, "the watch tells what it saw");
    again.bots.wakes.stop();
  } finally {
    r.f.restore();
  }
});

test("A time that passed while the computer slept is skipped or run once as its routine says, as if it had been off", async () => {
  const r = await rig((_t, sink) => sink.text("Morning."));
  try {
    const add = (title: string, when: WakeWhen, missed: "skip" | "once" = "once") => addRoutine(r.e, r.bot.id, { title, when, missed });
    const skips = await add("Skips", { kind: "daily", at: "11:00" }, "skip");
    const old = await add("Thursdays", { kind: "daily", at: "07:00", days: [4] });
    const late = await add("Evenings", { kind: "daily", at: "19:00", days: [6] });
    const justNow = await add("Just now", { kind: "daily", at: "21:58", days: [6] }, "skip");
    await r.e.bots.wakes.tick(r.clock.now);
    // The lid shut on Wednesday morning, and opened on Saturday at 22:00.
    r.clock.now = at(19, 22);
    await r.e.bots.wakes.tick(r.clock.now);
    for (const x of [late, justNow]) await ended(r.e, x.id);
    assert.deepEqual(runsOf(r.e, skips.id).map((x) => [x.state, x.note]), [["skipped", "Missed 4 runs while this computer was asleep."]]);
    assert.deepEqual(runsOf(r.e, old.id).map((x) => [x.state, x.note]), [["skipped", "Missed 1 run while this computer was asleep."]], "63 hours late");
    assert.deepEqual(runsOf(r.e, late.id).map((x) => x.state), ["posted"], "three hours late runs once");
    assert.deepEqual(runsOf(r.e, justNow.id).map((x) => x.state), ["posted"], "due as the lid opens isn't late");
    assert.equal(wakesSent(r.f).length, 2);
  } finally {
    r.f.restore();
  }
});

test("A run that was due as Liner Code quit is as late as any other when it opens days later, and one two hours late still runs", async () => {
  const r = await rig((_t, sink) => sink.text("Morning."));
  try {
    const add = (title: string, missed: "skip" | "once") => addRoutine(r.e, r.bot.id, { title, when: { kind: "daily", at: "10:05" }, missed });
    const [skips, old, late, asked] = [await add("Skips", "skip"), await add("Old", "once"), await add("Late", "once"), await add("Asked", "skip")];
    const due = (id: string, dueAt: number, more: Partial<WakeRun> = {}) => r.e.store.putRun({ id: `wr_${id}`, botId: r.bot.id, routineId: id, dueAt, state: "due", ...more });
    const now = at(16, 9);
    due(skips.id, now - 2 * HOUR);
    due(old.id, now - 3 * DAY);
    due(late.id, now - 2 * HOUR);
    due(asked.id, now - 2 * HOUR, { asked: true });
    r.clock.now = now;
    r.e.bots.start();
    await r.e.bots.wakes.tick(now);
    for (const x of [late, asked]) await ended(r.e, x.id);
    assert.deepEqual([skips, old].map((x) => runsOf(r.e, x.id).map((y) => [y.state, y.note])), [[["skipped", "Missed while Liner Code wasn't running."]], [["skipped", "Missed while Liner Code wasn't running."]]]);
    assert.deepEqual([late, asked].map((x) => runsOf(r.e, x.id).map((y) => y.state)), [["posted"], ["posted"]], "Run now isn't a time that was missed");
  } finally {
    r.e.bots.wakes.stop();
    r.f.restore();
  }
});

test("A run that meets its plan's limit each time it goes gives up after three waits, and one whose routine was turned off as it ran waits for nothing", async () => {
  const r = await rig((_t, sink) => sink.limited("You've hit your limit"));
  try {
    r.clock.now = Date.now();
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "once", at: r.clock.now + MIN } });
    r.clock.now += 2 * MIN;
    await r.e.bots.wakes.tick(r.clock.now);
    for (let i = 0; i < 40 && routineOf(r.e, rt.id).on; i++) {
      await until(() => !r.e.runtime.isRunning(r.bot.threadId), "its turn ended");
      // Each limit is over an hour after it was said (by the real clock), so the test moves when it was.
      const chat = r.e.store.thread(r.bot.threadId);
      if (chat.limit) r.e.store.patchThread(chat.id, { limit: { ...chat.limit, at: r.clock.now - 2 * HOUR } });
      (r.e.runtime as unknown as { limitedUntil: Map<string, number> }).limitedUntil.clear();
      await r.e.bots.wakes.tick((r.clock.now += 31 * MIN));
      await tick(20);
    }
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => [x.state, x.note]), [["skipped", "Gave up waiting for the plan."]]);
    assert.equal(wakesSent(r.f).length, 1 + WAKE_LIMIT_TRIES, "it went, and after each of three resets");
    // Turned off in the middle of a run that then hits the limit.
    r.e.store.patchThread(r.bot.threadId, { status: "done", limit: undefined });
    const gates = new Gates();
    r.f.work = async (_t, sink, signal) => (await gates.wait(signal), sink.limited("You've hit your limit"));
    const off = await addRoutine(r.e, r.bot.id, { title: "Off meanwhile" });
    await dueNow(r, off.id);
    await until(() => runsOf(r.e, off.id)[0]?.state === "running", "its turn runs");
    await r.e.call("bots.updateRoutine", { id: off.id, on: false });
    gates.open();
    await ended(r.e, off.id);
    assert.deepEqual(runsOf(r.e, off.id).map((x) => [x.state, x.note]), [["skipped", "Skipped: its plan ran out during the run."]]);
    assert.equal(routineOf(r.e, off.id).waiting, undefined);
  } finally {
    r.f.restore();
  }
});

test("What you wrote to a bot as it ran out of plan goes once the limit has passed, before its routine's run, so neither waits for good", async () => {
  for (const until_ of [undefined, 30 * MIN]) {
    const gates = new Gates();
    let out = true;
    const r = await rig(async (_t, sink, signal) => {
      if (!out) return sink.text("Morning.");
      await gates.wait(signal);
      sink.limited("You've hit your limit", until_ && Date.now() + until_);
    });
    try {
      r.clock.now = Date.now();
      const chat = r.bot.threadId;
      const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "every", minutes: 120 } });
      await r.e.call("thread.send", { id: chat, text: "Look at the orders" });
      await until(() => r.e.runtime.isRunning(chat), "its turn runs");
      await r.e.call("thread.send", { id: chat, text: "And the stock" });
      gates.open();
      await until(() => r.e.store.thread(chat).status === "limited" && !r.e.runtime.isRunning(chat), "the chat is out of plan");
      out = false;
      assert.equal(r.e.store.thread(chat).queue?.length, 1, "what you wrote waits in line");
      for (let i = 0; i < 16; i++) (await r.e.bots.wakes.tick((r.clock.now += 10 * MIN)), await tick(5));
      await ended(r.e, rt.id);
      assert.deepEqual([runsOf(r.e, rt.id).map((x) => x.state), r.e.store.thread(chat).queue?.length], [["posted"], 0]);
      assert.deepEqual(r.f.texts.map((x) => (/And the stock/.test(x.text) ? "you" : ROUTINE.test(x.text) ? "routine" : "first")), ["first", "you", "routine"]);
    } finally {
      r.f.restore();
    }
  }
});

test("A run that waits for its bot, or for its model's busy service, as the lid is shut or Liner Code quits is as late as any other when it opens", async () => {
  for (const how of ["slept", "quit"] as const) {
    let down = true;
    const r = await rig(async (text, sink, signal) => {
      if (/A long job/.test(text) && !ROUTINE.test(text)) return new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));
      if (down && ROUTINE.test(text)) return sink.error("API Error: 529 Overloaded.");
      sink.text("Morning.");
    });
    try {
      const add = (title: string, missed: "skip" | "once") => addRoutine(r.e, r.bot.id, { title, when: { kind: "daily", at: "10:30", days: [3] }, missed });
      const [skips, once] = [await add("Skips", "skip"), await add("Once", "once")];
      await r.e.bots.wakes.tick(r.clock.now);
      r.clock.now += 31 * MIN;
      await r.e.bots.wakes.tick(r.clock.now);
      await until(() => [skips, once].every((x) => runsOf(r.e, x.id)[0]?.state === "waiting") && !r.e.runtime.isRunning(r.bot.threadId), "both wait for the service");
      // One more is due, and waits for its bot.
      await r.e.call("thread.send", { id: r.bot.threadId, text: "A long job" });
      const behind = await addRoutine(r.e, r.bot.id, { title: "Behind", when: { kind: "once", at: r.clock.now + 1000 }, missed: "skip" });
      await r.e.bots.wakes.tick((r.clock.now += 2000));
      assert.equal(runsOf(r.e, behind.id)[0].state, "due");
      down = false;
      let e = r.e;
      if (how === "quit") {
        r.e.bots.wakes.stop();
        r.e.store.setSettings({ continueAfterRestart: false });
        r.e.store.flush();
        e = boot(r.e.home);
        e.bots.wakes.now = () => r.clock.now;
      }
      // Two hours, which is late for the ones that skip what they missed and not for the one that doesn't.
      r.clock.now += 2 * HOUR;
      if (how === "quit") e.bots.start();
      await e.bots.wakes.tick(r.clock.now);
      if (how === "slept") await e.call("thread.stop", { id: r.bot.threadId });
      await e.bots.wakes.tick((r.clock.now += MIN));
      await ended(e, once.id);
      const why = how === "quit" ? "Missed while Liner Code wasn't running." : "Missed while this computer was asleep.";
      assert.deepEqual([skips, behind].map((x) => runsOf(e, x.id).map((y) => [y.state, y.note])), [[["skipped", why]], [["skipped", why]]], how);
      assert.deepEqual([skips, behind].map((x) => [routineOf(e, x.id).waiting, routineOf(e, x.id).on]), [[undefined, true], [undefined, false]], how);
      assert.deepEqual(runsOf(e, once.id).map((x) => x.state), ["posted"], how);
      e.bots.wakes.stop();
    } finally {
      r.f.restore();
    }
  }
});

test("Routines due while Liner Code can't save stay due, the person is told of it once, and each runs once it can save", async () => {
  const r = await rig((_t, sink) => sink.text("Done."));
  try {
    const once = await addRoutine(r.e, r.bot.id, { title: "Once", when: { kind: "once", at: r.clock.now + MIN } });
    const daily = await addRoutine(r.e, r.bot.id, { title: "Daily", when: { kind: "daily", at: "10:01" } });
    r.e.store.flush();
    r.clock.now += 2 * MIN;
    chmodSync(r.e.home, 0o500);
    for (let i = 0; i < 3; i++) await r.e.bots.wakes.tick((r.clock.now += 30_000));
    assert.deepEqual([once, daily].map((x) => [runsOf(r.e, x.id).length, routineOf(r.e, x.id).nextAt! <= r.clock.now]), [[0, true], [0, true]], "still due");
    assert.deepEqual(r.notes.map((x) => x.kind), ["error"], "told once, however many wait (store.ts saveAgain)");
    chmodSync(r.e.home, 0o700);
    await r.e.bots.wakes.tick((r.clock.now += 30_000));
    for (const x of [once, daily]) await ended(r.e, x.id);
    assert.deepEqual([once, daily].map((x) => runsOf(r.e, x.id).map((y) => y.state)), [["posted"], ["posted"]]);
  } finally {
    chmodSync(r.e.home, 0o700);
    r.f.restore();
  }
});

/** nextAt run in a child process whose clocks are London's, from `from` through `n` daily times at `at`, as local times. */
function londonDays(at: string, from: [number, number, number, number, number], n: number): string[] {
  const src = new URL("../src/bot-wakes.ts", import.meta.url).href;
  const code = `import { nextAt } from ${JSON.stringify(src)};
let t = new Date(${from.join(", ")}).getTime();
const out = [];
for (let i = 0; i < ${n}; i++) { t = nextAt({ kind: "daily", at: ${JSON.stringify(at)} }, t); const d = new Date(t); out.push(d.getDate() + " " + d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0")); }
console.log(JSON.stringify(out));`;
  return JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, TZ: "Europe/London" }, encoding: "utf8" }));
}

test("A daily time keeps its hour across the clocks going forward and back", () => {
  // Britain's clocks go forward at 01:00 on Sunday 28 March 2027: 01:30 doesn't happen that night, and is 01:30 again after.
  assert.deepEqual(londonDays("01:30", [2027, 2, 27, 12, 0], 3), ["28 2:30", "29 1:30", "30 1:30"]);
  assert.deepEqual(londonDays("07:00", [2027, 2, 27, 12, 0], 3), ["28 7:00", "29 7:00", "30 7:00"]);
  // They go back at 02:00 on Sunday 31 October 2027: 01:30 happens twice that night, and the routine runs once.
  assert.deepEqual(londonDays("01:30", [2027, 9, 30, 12, 0], 3), ["31 1:30", "1 1:30", "2 1:30"]);
  assert.deepEqual(londonDays("07:00", [2027, 9, 30, 12, 0], 3), ["31 7:00", "1 7:00", "2 7:00"]);
});
