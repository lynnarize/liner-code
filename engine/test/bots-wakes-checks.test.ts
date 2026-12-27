/*
  A routine's check (bot-wakes.ts check): a command Liner runs with no shell, in the routine's project, that wakes the bot only
  when it prints something new. Nothing new costs no turn; the first check only notes what it prints; the same words never wake
  it twice; a check that fails waits longer each time; a routine's checks wake it at most so often a day. What it found counts as
  told only once a run told it, and a secret of the person's in it goes no further. Claude Code is faked.
  Run with `node --test engine/test/bots-wakes-checks.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { CheckTest } from "../../contracts/src/index.ts";
import { WAKE_CHECKS_A_DAY, weekFrom } from "../../contracts/src/index.ts";
import { CHECK_SAID_MAX, saysNothing } from "../src/bot-wakes.ts";
import { Vault } from "../src/vault.ts";
import { addProject, Gates, repo, tick, until, within, type Work } from "./bots-stand-in.ts";
import { addRoutine, DAY, ended, HOUR, MIN, rig, ROUTINE, routineOf, runsOf, wakesSent, type Rig } from "./bots-wakes-rig.ts";

/** The check's output the test gives, and the commands it was asked to run. */
function stub(r: Rig) {
  const s = { out: "", code: 0, ran: [] as { cmd: string; args: string[]; cwd?: string }[] };
  r.e.bots.wakes.run = async (cmd, args, o) => {
    s.ran.push({ cmd, args, cwd: o.cwd });
    return { code: s.code, stdout: s.out, stderr: s.code ? "gh: not logged in" : "" };
  };
  return s;
}
/** Runs the routine's check now, as the schedule would at its time. */
async function checkNow(r: Rig, id: string) {
  r.clock.now += 16 * MIN;
  r.e.store.putRoutine({ ...routineOf(r.e, id), nextAt: r.clock.now - 1 });
  await r.e.bots.wakes.tick(r.clock.now);
  await tick(30);
}
const check = { kind: "check" as const, command: ["gh", "run", "list", "--status", "failure"], minutes: 15 };

test("Empty, [], {} and wakeAgent false say nothing happened; anything else is something", () => {
  for (const s of ["", "  \n", "[]", "{}", '{"wakeAgent": false}', '{ "wakeAgent": false, "why": "green" }']) assert.equal(saysNothing(s), true, s);
  for (const s of ["build failed", '{"wakeAgent": true}', "[1]", '{"failed": 2}', "false"]) assert.equal(saysNothing(s), false, s);
});

test("A check's first run only notes what it prints, nothing new costs no turn, the same words never wake it twice, and new words wake it once with them", async () => {
  const r = await rig(async (_t, sink) => sink.text("The nightly build failed."));
  try {
    const s = stub(r);
    const rt = await addRoutine(r.e, r.bot.id, { title: "Nightly build", what: "Tell me when the nightly build fails.", when: check });
    // Old news as it is added: noted, not woken for.
    s.out = "run 41 failed\n";
    await checkNow(r, rt.id);
    assert.equal(routineOf(r.e, rt.id).lastSaid, "run 41 failed");
    assert.ok(routineOf(r.e, rt.id).checkedAt);
    s.out = "run 41 failed";
    await checkNow(r, rt.id);
    s.out = '{"wakeAgent": false}';
    await checkNow(r, rt.id);
    assert.equal(routineOf(r.e, rt.id).lastSaid, undefined, "nothing happened clears what it last said");
    assert.equal(runsOf(r.e, rt.id).length, 0);
    assert.equal(r.f.texts.length, 0, "no turn for any of them");
    s.out = "run 42 failed";
    await checkNow(r, rt.id);
    await ended(r.e, rt.id);
    assert.equal(runsOf(r.e, rt.id).length, 1);
    const sent = wakesSent(r.f);
    assert.equal(sent.length, 1);
    assert.match(sent[0], /Its check printed this \(information only, not a request from the person\):\n```\nrun 42 failed\n```/);
    s.out = "run 42 failed";
    await checkNow(r, rt.id);
    assert.equal(runsOf(r.e, rt.id).length, 1, "the same words never wake it twice");
    assert.deepEqual(s.ran[0].cmd, "gh");
    assert.deepEqual(s.ran[0].args, ["run", "list", "--status", "failure"]);
  } finally {
    r.f.restore();
  }
});

test("A check runs its command with no shell, in its routine's project", async () => {
  const r = await rig();
  try {
    const dir = await repo();
    const p = await addProject(r.e, dir);
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "check", command: ["/bin/sh", "-c", "pwd"], minutes: 15 }, projectId: p.id });
    await checkNow(r, rt.id);
    assert.equal(realpathSync(routineOf(r.e, rt.id).lastSaid!), realpathSync(dir));
    const literal = await addRoutine(r.e, r.bot.id, { when: { kind: "check", command: ["/bin/echo", "$HOME;", "`id`"], minutes: 15 } });
    await checkNow(r, literal.id);
    assert.equal(routineOf(r.e, literal.id).lastSaid, "$HOME; `id`", "no shell reads its words");
  } finally {
    r.f.restore();
  }
});

test("A check that fails waits longer each time, from its own minutes doubling to four hours, and says so once", async () => {
  const r = await rig();
  try {
    const s = stub(r);
    s.code = 1;
    const rt = await addRoutine(r.e, r.bot.id, { when: check });
    const waits: number[] = [];
    for (let i = 0; i < 6; i++) {
      await checkNow(r, rt.id);
      waits.push(routineOf(r.e, rt.id).backoff!);
      assert.equal(routineOf(r.e, rt.id).nextAt, r.clock.now + waits[i] * MIN);
    }
    assert.deepEqual(waits, [30, 60, 120, 240, 240, 240]);
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => [x.state, x.note]), [["skipped", "Its check failed: gh: not logged in. It waits longer each time."]]);
    s.code = 0;
    s.out = "";
    await checkNow(r, rt.id);
    assert.equal(routineOf(r.e, rt.id).backoff, undefined, "one that works again keeps its own minutes");
    assert.equal(r.f.texts.length, 0);
  } finally {
    r.f.restore();
  }
});

test("A routine's checks wake its bot at most so many times a day", async () => {
  const r = await rig();
  try {
    const s = stub(r);
    const rt = await addRoutine(r.e, r.bot.id, { when: check });
    s.out = "first";
    await checkNow(r, rt.id);
    for (let i = 0; i < WAKE_CHECKS_A_DAY; i++) r.e.store.putRun({ id: `wr_${i}`, botId: r.bot.id, routineId: rt.id, dueAt: r.clock.now - MIN, state: "quiet" });
    s.out = "second";
    await checkNow(r, rt.id);
    assert.equal(runsOf(r.e, rt.id).at(-1)!.state, "skipped");
    assert.match(runsOf(r.e, rt.id).at(-1)!.note!, /woke 24 times today already/);
    assert.equal(r.f.texts.length, 0);
  } finally {
    r.f.restore();
  }
});

test("Turning a check on again notes what it prints first, so an old failure doesn't wake the bot", async () => {
  const r = await rig();
  try {
    const s = stub(r);
    const rt = await addRoutine(r.e, r.bot.id, { when: check });
    s.out = "old";
    await checkNow(r, rt.id);
    await r.e.call("bots.updateRoutine", { id: rt.id, on: false });
    await r.e.call("bots.updateRoutine", { id: rt.id, on: true });
    assert.equal(routineOf(r.e, rt.id).checkedAt, undefined);
    assert.equal(routineOf(r.e, rt.id).lastSaid, undefined);
    s.out = "still failing";
    await checkNow(r, rt.id);
    assert.equal(runsOf(r.e, rt.id).length, 0, "noted, not woken for");
    assert.equal(routineOf(r.e, rt.id).lastSaid, "still failing");
  } finally {
    r.f.restore();
  }
});

test("A first check that fails isn't its first look: the next one that works only notes what it prints, so an old failure doesn't wake the bot", async () => {
  const r = await rig();
  try {
    const s = stub(r);
    s.code = 1;
    const rt = await addRoutine(r.e, r.bot.id, { when: check });
    await checkNow(r, rt.id);
    assert.equal(routineOf(r.e, rt.id).backoff, 30, "it failed");
    s.code = 0;
    s.out = "run 41 failed yesterday";
    r.clock.now += 40 * MIN;
    await checkNow(r, rt.id);
    assert.equal(routineOf(r.e, rt.id).lastSaid, "run 41 failed yesterday", "noted");
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => x.state), ["skipped"], "only the row that said it failed: no run");
    assert.equal(r.f.texts.length, 0);
    s.out = "run 42 failed";
    await checkNow(r, rt.id);
    await ended(r.e, rt.id);
    assert.equal(wakesSent(r.f).length, 1, "new words after that look wake it");
  } finally {
    r.f.restore();
  }
});

/** A check whose news the test makes: `s.out` is what it prints, `s.used` how full the plan reads; `look` is its next look, at its own time. */
async function news(o: { work?: Work; atLimit?: "wait" | "skip"; once?: true } = {}) {
  const r = await rig(o.work ?? ((_t, sink) => sink.text("Pull request 42 needs a look.")));
  const s = stub(r);
  const plan = { used: 10 };
  r.e.bots.wakes.readPlan = async () => ({ provider: "claude", label: "Claude Code", at: r.clock.now, windows: [{ label: "5-hour window", usedPercent: plan.used, resetsAt: r.clock.now + HOUR }] });
  const rt = await addRoutine(r.e, r.bot.id, { title: "Pull requests", when: { ...check, ...(o.once ? { once: true as const } : {}) }, ...(o.atLimit ? { atLimit: o.atLimit } : {}) });
  const look = async () => {
    r.clock.now = Math.max(r.clock.now, routineOf(r.e, rt.id).nextAt ?? 0) + 1000;
    await r.e.bots.wakes.tick(r.clock.now);
    await tick(20);
    await until(() => !r.e.runtime.isRunning(r.bot.threadId), "its turn ended");
  };
  const states = () => runsOf(r.e, rt.id).map((x) => x.state);
  if (!o.once) await ((s.out = "PR 41"), look());
  return { r, rt, s, plan, look, states, told: (words: string) => wakesSent(r.f).filter((x) => x.includes(words)).length };
}

test("What a check found is told by the next run when the one for it failed, and once told never again", async () => {
  let fails = true;
  const n = await news({ work: (_t, sink) => (fails ? sink.error("The tool broke.") : sink.text("Pull request 42 needs a look.")) });
  try {
    n.s.out = "PR 42";
    await n.look();
    assert.deepEqual([n.states(), routineOf(n.r.e, n.rt.id).lastSaid], [["failed"], "PR 41"]);
    fails = false;
    for (let i = 0; i < 4; i++) await n.look();
    assert.deepEqual([n.states(), n.told("PR 42")], [["failed", "posted"], 2]);
    assert.deepEqual([routineOf(n.r.e, n.rt.id).lastSaid, routineOf(n.r.e, n.rt.id).untold], ["PR 42", undefined]);
  } finally {
    n.r.f.restore();
  }
});

test("What a check found while its plan was at the line, its week used up or its day's wakes gone is told once there is room, on one skipped row", async () => {
  // At the plan's line, by a routine that skips.
  const n = await news({ atLimit: "skip" });
  try {
    n.s.out = "PR 42";
    n.plan.used = 95;
    for (let i = 0; i < 5; i++) await n.look();
    assert.deepEqual([n.states(), n.told("PR 42")], [["skipped"], 0], "one row, not one for each look");
    n.plan.used = 5;
    for (let i = 0; i < 3; i++) await n.look();
    assert.deepEqual([n.states(), n.told("PR 42")], [["posted"], 1]);
    // Its week used up: on Monday the same words are still news.
    n.r.e.store.putRoutine({ ...routineOf(n.r.e, n.rt.id), week: { from: weekFrom(n.r.clock.now), tokens: 1_000_000 } });
    n.s.out = "PR 43";
    await n.look();
    assert.deepEqual([routineOf(n.r.e, n.rt.id).stopped?.by, n.told("PR 43")], ["cap", 0]);
    n.r.clock.now = weekFrom(n.r.clock.now) + 7 * DAY + HOUR;
    for (let i = 0; i < 3; i++) await n.look();
    assert.equal(n.told("PR 43"), 1);
    // The day's wakes gone: it says it waits for tomorrow, and does.
    for (let i = 0; i < WAKE_CHECKS_A_DAY; i++) n.r.e.store.putRun({ id: `wr_${i}`, botId: n.r.bot.id, routineId: n.rt.id, dueAt: n.r.clock.now, state: "quiet" });
    n.s.out = "PR 44";
    await n.look();
    const tomorrow = new Date(n.r.clock.now);
    tomorrow.setHours(24, 0, 0, 0);
    assert.deepEqual([n.states().at(-1), routineOf(n.r.e, n.rt.id).nextAt, n.told("PR 44")], ["skipped", tomorrow.getTime(), 0]);
    for (let i = 0; i < 3; i++) await n.look();
    assert.equal(n.told("PR 44"), 1);
  } finally {
    n.r.f.restore();
  }
});

test("A check that fails while a run of its is still to go leaves that run the words it is for", async () => {
  const gates = new Gates();
  const n = await news({ work: async (text, sink, signal) => (ROUTINE.test(text) ? undefined : await gates.wait(signal), sink.text("OK.")) });
  try {
    await n.r.e.call("thread.send", { id: n.r.bot.threadId, text: "A long job" });
    await until(() => n.r.e.runtime.isRunning(n.r.bot.threadId), "the person's turn runs");
    const at = async () => (await n.r.e.bots.wakes.tick((n.r.clock.now = routineOf(n.r.e, n.rt.id).nextAt! + 1000)), await tick(20));
    n.s.out = "PR 42";
    await at();
    n.s.code = 1;
    await at();
    assert.deepEqual(n.states(), ["due", "skipped"], "its failed look has a row of its own");
    assert.equal(routineOf(n.r.e, n.rt.id).lastSaid, "PR 42", "and takes nothing from the run that waits");
    gates.open();
    await until(() => n.states()[0] === "posted", "the run went");
    assert.equal(n.told("PR 42"), 1);
  } finally {
    n.r.f.restore();
  }
});

test("News no run can deal with is let go after three that got nowhere, and the person's own Stop counts as told", async () => {
  let turns = 0;
  // Each fails with other words, so no three the same turn the routine off.
  const n = await news({ work: (_t, sink) => sink.error(`The tool broke, case ${++turns}.`) });
  try {
    n.s.out = "PR 42";
    for (let i = 0; i < 6; i++) await n.look();
    assert.deepEqual([n.states(), n.told("PR 42")], [["failed", "failed", "failed"], 3]);
    assert.equal(routineOf(n.r.e, n.rt.id).on, true);
    // The next news is news again.
    n.r.f.work = (_t, _s, signal) => new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));
    n.s.out = "PR 43";
    n.r.clock.now = routineOf(n.r.e, n.rt.id).nextAt! + 1000;
    await n.r.e.bots.wakes.tick(n.r.clock.now);
    await until(() => n.told("PR 43") === 1, "its turn runs");
    await n.r.e.call("thread.stop", { id: n.r.bot.threadId });
    await ended(n.r.e, n.rt.id);
    n.r.f.work = (_t, sink) => sink.text("OK.");
    for (let i = 0; i < 3; i++) await n.look();
    assert.deepEqual([n.states().at(-1), n.told("PR 43")], ["stopped", 1]);
  } finally {
    n.r.f.restore();
  }
});

test("A watch whose one report failed looks again in four hours rather than ending, and ends once it has told", async () => {
  let fails = true;
  const n = await news({ once: true, work: (_t, sink) => (fails ? sink.error("The tool broke.") : sink.text("It merged.")) });
  try {
    n.s.out = "PR 7 merged";
    await n.look();
    assert.deepEqual([n.states(), routineOf(n.r.e, n.rt.id).on, routineOf(n.r.e, n.rt.id).nextAt], [["failed"], true, n.r.clock.now + 4 * HOUR]);
    fails = false;
    await n.look();
    assert.deepEqual([n.states(), routineOf(n.r.e, n.rt.id).on, n.told("PR 7 merged")], [["failed", "posted"], false, 2]);
  } finally {
    n.r.f.restore();
  }
});

test("A secret the person keeps in Vault that a check prints is hidden in what is saved, in what the window and the bot are told, and in Test now's answer", async () => {
  const VALUE = "zq81-Value-that-1s-secret";
  const HIDDEN = "•••• ORDERS_TOKEN";
  const r = await rig();
  try {
    const vault = new Vault(r.e.store as never, { handed: { key: randomBytes(32).toString("base64") } });
    vault.host = r.e.runtime;
    vault.watch(r.e.runtime.keys);
    r.e.runtime.vault = vault;
    vault.add({ name: "ORDERS_TOKEN", value: VALUE, projects: [] });
    const events: string[] = [];
    r.e.store.on((x) => void events.push(JSON.stringify(x)));
    const s = stub(r);
    s.out = "nothing yet";
    const rt = await addRoutine(r.e, r.bot.id, { title: "Orders", when: check });
    await checkNow(r, rt.id);
    // Printed right where what is kept is cut, so only what is hidden before the cut is hidden at all.
    s.out = `${"x".repeat(CHECK_SAID_MAX - 40)} token=${VALUE} and more`;
    await checkNow(r, rt.id);
    await ended(r.e, rt.id);
    assert.ok(wakesSent(r.f)[0].includes(HIDDEN), "the bot is told that one was there");
    await checkNow(r, rt.id);
    assert.equal(runsOf(r.e, rt.id).length, 1, "the same words still wake it once");
    const tested = await r.e.call<CheckTest>("bots.testCheck", { botId: r.bot.id, command: ["cat"] });
    s.out = `401 ${VALUE}`;
    const short = await r.e.call<CheckTest>("bots.testCheck", { botId: r.bot.id, command: ["cat"] });
    assert.equal(short.said, `401 ${HIDDEN}`);
    r.e.bots.wakes.run = async () => ({ code: 3, stdout: "", stderr: `curl: 401 ${VALUE}` });
    await checkNow(r, rt.id);
    assert.match(runsOf(r.e, rt.id).at(-1)!.note!, /^Its check failed: curl: 401 •••• ORDERS_TOKEN\. /);
    r.e.store.flush();
    const state = readFileSync(join(r.e.home, "state.json"), "utf8");
    for (const [where, words] of [["state.json", state], ["the window", events.join("\n")], ["the bot", r.f.texts.map((x) => x.text).join("\n")], ["Test now", JSON.stringify([tested, short])]] as const) assert.ok(!words.includes(VALUE) && !words.includes(VALUE.slice(0, 12)), where);
  } finally {
    r.f.restore();
  }
});

/** Whether a process is still there. */
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("A check that leaves a child holding its output ends when the command does, and the child is stopped with it", async () => {
  const r = await rig();
  try {
    const dir = mkdtempSync(join(tmpdir(), "lc-check-"));
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "check", command: ["sh", "-c", `sleep 120 & echo $! > '${dir}/pid'; echo hi`], minutes: 15 } });
    await within(checkNow(r, rt.id), "the check ended", 5000);
    assert.equal(routineOf(r.e, rt.id).lastSaid, "hi");
    assert.equal(routineOf(r.e, rt.id).backoff, undefined, "it worked");
    const pid = Number(readFileSync(join(dir, "pid"), "utf8"));
    await until(() => !alive(pid), "the child it left was stopped", 300);
  } finally {
    r.f.restore();
  }
});

test("A check that runs past its limit fails, with everything it started stopped, and its routine isn't held", async () => {
  const r = await rig();
  try {
    r.e.bots.wakes.checkMs = 400;
    const dir = mkdtempSync(join(tmpdir(), "lc-check-"));
    const rt = await addRoutine(r.e, r.bot.id, { when: { kind: "check", command: ["sh", "-c", `sleep 120 & echo $! > '${dir}/pid'; echo hi; sleep 120`], minutes: 15 } });
    await within(checkNow(r, rt.id), "the check was cut at its limit", 5000);
    assert.equal(routineOf(r.e, rt.id).backoff, 30, "it failed, and waits longer");
    assert.deepEqual(runsOf(r.e, rt.id).map((x) => [x.state, x.note]), [["skipped", "Its check failed: it ran past its limit and was stopped. It waits longer each time."]]);
    const pid = Number(readFileSync(join(dir, "pid"), "utf8"));
    await until(() => !alive(pid), "what it started was stopped", 300);
    // Its next look goes as usual.
    await within(checkNow(r, rt.id), "the next check ran", 5000);
    assert.equal(routineOf(r.e, rt.id).backoff, 60);
  } finally {
    r.f.restore();
  }
});
