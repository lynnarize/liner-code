/*
  Watches and routines that pause themselves (bot-wakes.ts, bot-watch.ts): Test now says what a check saw and wakes nothing; a check
  can't write in the project it looks at; a watch for one thing looks less and less often and ends at its first report; a routine
  whose posts nobody opens, or that fails the same way, pauses itself and says why; one for the plan's new week waits for the reset
  its tool names; and at the week's cap the person says whether it goes on. Run with `node --test engine/test/bots-watch.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CheckTest, UsageRecord } from "../../contracts/src/index.ts";
import { sharesOf } from "../src/bot-plan-share.ts";
import { sandboxed } from "../src/dsh-hosts.ts";
import { watchWait } from "../src/bot-watch.ts";
import { addProject, Gates, repo, tick, until } from "./bots-stand-in.ts";
import { addRoutine, DAY, dueNow, ended, HOUR, MIN, rig, routineOf, runsOf } from "./bots-wakes-rig.ts";

test("Test now runs the check once and says what it saw and whether it would wake the bot, and notes nothing", async () => {
  const r = await rig();
  try {
    let out = '{"wakeAgent": false, "state": "OPEN"}';
    let code = 0;
    r.e.bots.wakes.run = async () => ({ code, stdout: out, stderr: code ? "gh: not logged in" : "" });
    const look = () => r.e.call<CheckTest>("bots.testCheck", { botId: r.bot.id, command: ["gh", "pr", "view", "42"] });
    assert.deepEqual({ ...(await look()), seconds: 0 }, { ok: true, said: out, wakes: false, seconds: 0 });
    out = "merged";
    assert.equal((await look()).wakes, true);
    code = 1;
    assert.deepEqual({ ...(await look()), seconds: 0 }, { ok: false, said: "gh: not logged in", wakes: false, seconds: 0 });
    assert.equal(r.e.store.wakeRuns.length, 0);
    assert.equal(r.f.texts.length, 0);
    await assert.rejects(r.e.call("bots.testCheck", { botId: r.bot.id, command: [] }), /a program and its arguments/);
  } finally {
    r.f.restore();
  }
});

test("A check reads the project it looks at and can't change a file there", { skip: !sandboxed() && "only a Mac holds it" }, async () => {
  const r = await rig();
  try {
    const dir = await repo();
    const p = await addProject(r.e, dir);
    const look = (line: string) => r.e.call<CheckTest>("bots.testCheck", { botId: r.bot.id, projectId: p.id, command: ["/bin/sh", "-c", line] });
    assert.equal((await look("cat a.txt")).said, "one");
    const wrote = await look("echo changed > made.txt");
    assert.equal(wrote.ok, false);
    assert.match(wrote.said, /A check can read the project and not change it: use git ls-remote in place of git fetch\./);
    assert.equal(existsSync(join(dir, "made.txt")), false);
    // With no project it runs in the bot's own empty folder, where it may keep what it needs; never in the rest of Liner's.
    const alone = (line: string) => r.e.call<CheckTest>("bots.testCheck", { botId: r.bot.id, command: ["/bin/sh", "-c", line] });
    assert.equal((await alone("echo seen > last.txt && cat last.txt")).said, "seen");
    assert.equal((await alone(`echo x > "${r.e.home}/state.json"`)).ok, false);
  } finally {
    r.f.restore();
  }
});

test("A watch for one thing looks after 15, 30, 60, 120 and then every 240 minutes, wakes the bot at its first report, and is over", async () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => watchWait(15, n)), [15, 30, 60, 120, 240, 240]);
  const r = await rig((_t, sink) => sink.text("It merged."));
  try {
    let out = '{"wakeAgent": false}';
    r.e.bots.wakes.run = async () => ({ code: 0, stdout: out, stderr: "" });
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "check", command: ["gh"], minutes: 15, once: true } });
    await dueNow(r, rt.id);
    assert.equal(routineOf(r.e, rt.id).nextAt, r.clock.now + 15 * MIN);
    await dueNow(r, rt.id);
    assert.equal(routineOf(r.e, rt.id).nextAt, r.clock.now + 30 * MIN);
    out = '{"state": "MERGED"}';
    await dueNow(r, rt.id);
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id).at(-1)?.state, "posted");
    assert.equal(routineOf(r.e, rt.id).on, false, "it reported, so it is over");
  } finally {
    r.f.restore();
  }
});

test("A watch that sees what it waits for at its very first look reports it, and one that never does stops after thirty days", async () => {
  const r = await rig((_t, sink) => sink.text("Merged already."));
  try {
    let out = '{"state": "MERGED"}';
    r.e.bots.wakes.run = async () => ({ code: 0, stdout: out, stderr: "" });
    const a = await addRoutine(r.e, r.bot.id, { when: { kind: "check", command: ["gh"], minutes: 15, once: true } });
    await dueNow(r, a.id);
    await ended(r.e, a.id);
    assert.equal(runsOf(r.e, a.id)[0].state, "posted");
    out = "";
    const b = await addRoutine(r.e, r.bot.id, { when: { kind: "check", command: ["gh", "x"], minutes: 15, once: true } });
    r.clock.now += 31 * DAY;
    await dueNow(r, b.id);
    assert.equal(routineOf(r.e, b.id).on, false);
    assert.match(runsOf(r.e, b.id)[0].note ?? "", /Nothing came in 30 days/);
  } finally {
    r.f.restore();
  }
});

test("A routine whose last five posts nobody opened pauses itself and says why, unless the person turned that off", async () => {
  const r = await rig((_t, sink) => sink.text("News."));
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    const go = async () => {
      r.clock.now += HOUR;
      await dueNow(r, rt.id);
      await ended(r.e, rt.id);
    };
    await go();
    await go();
    r.e.store.patchThread(r.bot.threadId, { unread: undefined });
    for (let i = 0; i < 5; i++) await go();
    assert.equal(routineOf(r.e, rt.id).stopped, undefined, "opened once, the count began again; and the fifth may still be opened");
    const before = r.f.texts.length;
    await go();
    assert.equal(routineOf(r.e, rt.id).stopped?.by, "unread", "decided as it would run next");
    assert.equal(r.f.texts.length, before, "and that run costs nothing");
    assert.equal(routineOf(r.e, rt.id).on, false);
    const runs = runsOf(r.e, rt.id).length;
    r.clock.now += 2 * HOUR;
    await r.e.bots.wakes.tick(r.clock.now);
    assert.equal(runsOf(r.e, rt.id).length, runs);
    await r.e.call("bots.selfPause", { id: r.bot.id, unread: false });
    await r.e.call("bots.updateRoutine", { id: rt.id, on: true });
    assert.equal(routineOf(r.e, rt.id).unread, undefined, "turned on, it starts afresh");
    for (let i = 0; i < 6; i++) await go();
    assert.equal(routineOf(r.e, rt.id).stopped, undefined);
  } finally {
    r.f.restore();
  }
});

test("Only a routine's own posts count: ones the person opened never pause it, whatever another routine posts between", async () => {
  const r = await rig((_t, sink) => sink.text("News."));
  try {
    const main = await addRoutine(r.e, r.bot.id, { title: "Morning note" });
    const other = await addRoutine(r.e, r.bot.id, { title: "Other" });
    for (let i = 1; i <= 7; i++) {
      r.clock.now += HOUR;
      await dueNow(r, main.id);
      await ended(r.e, main.id);
      r.e.store.patchThread(r.bot.threadId, { unread: undefined }); // the person opens the chat and reads it
      r.clock.now += MIN;
      await dueNow(r, other.id);
      await ended(r.e, other.id);
    }
    assert.equal(routineOf(r.e, main.id).stopped, undefined);
    assert.equal(runsOf(r.e, main.id).filter((x) => x.state === "posted").length, 7);
  } finally {
    r.f.restore();
  }
});

test("A wake or a check that comes while there is no internet waits, and goes once it is back", async () => {
  const r = await rig((_t, sink) => sink.text("Morning."));
  try {
    r.e.bots.start();
    r.e.runtime.net.tell(false);
    const rt = await addRoutine(r.e, r.bot.id);
    await dueNow(r, rt.id);
    await tick(20);
    assert.equal(runsOf(r.e, rt.id)[0].state, "due");
    assert.deepEqual(routineOf(r.e, rt.id).failures, []);
    // A check that fails for the line isn't counted either.
    r.e.bots.wakes.run = async () => ({ code: 1, stdout: "", stderr: "could not resolve host" });
    const check = await addRoutine(r.e, r.bot.id, { title: "Watch", when: { kind: "check", command: ["gh"], minutes: 15 } });
    await dueNow(r, check.id);
    assert.equal(routineOf(r.e, check.id).backoff, undefined);
    assert.equal(runsOf(r.e, check.id).length, 0);
    // By the line's return itself, with no beat in between: a line gone for less than a beat would leave the run waiting.
    (r.e.runtime.net as unknown as { back(): void }).back();
    await until(() => runsOf(r.e, rt.id)[0].state === "posted", "it to go once the line is back");
  } finally {
    r.e.bots.wakes.stop();
    r.f.restore();
  }
});

// A cut run is due again rather than running on: given like any wake it keeps its own words, its mark, its size and its caps,
// where a turn told only to continue was nobody's.
test("A run the lost internet cuts isn't a failure: it is due again, and its next turn says how it went", async () => {
  const gates = new Gates();
  let n = 0;
  const r = await rig(async (_t, sink, signal) => {
    if (n++) return sink.text("Morning.");
    await gates.wait(signal);
    sink.error("getaddrinfo ENOTFOUND api.anthropic.com");
  });
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.call("bots.runRoutine", { id: rt.id });
    await until(() => r.f.texts.length === 1, "its turn");
    r.e.runtime.net.tell(false);
    gates.open();
    await until(() => !r.e.runtime.isRunning(r.bot.threadId), "the cut turn");
    assert.equal(runsOf(r.e, rt.id)[0].state, "due", "it hasn't ended");
    assert.equal(runsOf(r.e, rt.id)[0].endedAt, undefined);
    r.e.bots.start();
    (r.e.runtime.net as unknown as { back(): void }).back();
    await until(() => runsOf(r.e, rt.id)[0].state === "posted", "its next turn");
    assert.equal(r.f.texts.length, 2, "a turn ran beside it");
    assert.doesNotMatch(r.f.texts[1].text, /^Continue where you left off/);
    assert.equal(runsOf(r.e, rt.id).length, 1);
    assert.deepEqual(routineOf(r.e, rt.id).failures, []);
  } finally {
    r.f.restore();
  }
});

test("A routine that fails the same way three times pauses itself, unless the person turned that off", async () => {
  const r = await rig((_t, sink) => sink.error("no remote"));
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    const go = async () => {
      r.clock.now += HOUR;
      await dueNow(r, rt.id);
      await ended(r.e, rt.id);
    };
    await r.e.call("bots.selfPause", { id: r.bot.id, failures: false });
    for (let i = 0; i < 4; i++) await go();
    assert.equal(routineOf(r.e, rt.id).stopped, undefined);
    await r.e.call("bots.selfPause", { id: r.bot.id, failures: true });
    await go();
    assert.equal(routineOf(r.e, rt.id).stopped?.by, "failures");
  } finally {
    r.f.restore();
  }
});

test("A routine for the plan's new week waits for the reset its tool names, and runs once it has come", async () => {
  const r = await rig((_t, sink) => sink.text("Big job done."));
  try {
    let resetsAt = r.clock.now + 5 * HOUR;
    r.e.bots.wakes.readPlan = async () => ({ provider: "claude", label: "Claude Code", at: 1, windows: [{ label: "5-hour", kind: "session", usedPercent: 10, resetsAt: r.clock.now + HOUR }, { label: "Weekly", kind: "weekly", usedPercent: 10, resetsAt }] });
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "reset" } });
    r.clock.now += 2 * MIN;
    await r.e.bots.wakes.tick(r.clock.now);
    assert.equal(runsOf(r.e, rt.id).length, 0, "it only learned when");
    assert.ok(routineOf(r.e, rt.id).nextAt! >= resetsAt);
    r.clock.now = resetsAt + 2 * MIN;
    resetsAt += 7 * DAY;
    await r.e.bots.wakes.tick(r.clock.now);
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id).length, 1);
    assert.ok(routineOf(r.e, rt.id).nextAt! >= resetsAt, "and waits for the next");
  } finally {
    r.f.restore();
  }
});

test("At the bot's weekly cap its routines wait, and go on this week only on the person's word", async () => {
  const r = await rig();
  try {
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.call("bots.update", { id: r.bot.id, wakeCap: 10_000 });
    const { weekFrom } = await import("../../contracts/src/index.ts");
    r.e.store.putBot({ ...r.e.store.bot(r.bot.id), wakeWeek: { from: weekFrom(r.clock.now), tokens: 10_000 } });
    await dueNow(r, rt.id);
    assert.equal(routineOf(r.e, rt.id).stopped?.by, "cap");
    await r.e.call("bots.capAnswer", { id: r.bot.id, goOn: false });
    assert.equal(routineOf(r.e, rt.id).stopped?.by, "cap");
    await r.e.call("bots.capAnswer", { id: r.bot.id, goOn: true });
    assert.equal(routineOf(r.e, rt.id).stopped, undefined);
    r.clock.now += HOUR;
    await dueNow(r, rt.id);
    await until(() => runsOf(r.e, rt.id).at(-1)?.state === "posted", "it to go on");
    await tick(5);
  } finally {
    r.f.restore();
  }
});

test("A plan's use is shared out by the tokens Liner counted, and what no bot used is yours", () => {
  const rec = (threadId: string, inputTokens: number) => ({ threadId, inputTokens, outputTokens: 0, cacheReadTokens: 0 }) as UsageRecord;
  const s = sharesOf({ label: "Weekly", usedPercent: 60 }, [rec("a", 300), rec("b", 100), rec("me", 600)], (id) => ({ a: "pilot", b: "keel" })[id], "Claude plan");
  assert.deepEqual(s.bots, [{ botId: "pilot", percent: 18 }, { botId: "keel", percent: 6 }]);
  assert.equal(s.you, 36);
  assert.deepEqual(sharesOf({ label: "Weekly", usedPercent: 20 }, [], () => undefined, "Claude plan").you, 20);
});
