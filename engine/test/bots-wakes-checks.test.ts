/*
  A routine's check (bot-wakes.ts check): a command Liner runs with no shell, in the routine's project, that wakes the bot only
  when it prints something new. Nothing new costs no turn; the first check only notes what it prints; the same words never wake
  it twice; a check that fails waits longer each time; a routine's checks wake it at most so often a day. Claude Code is faked.
  Run with `node --test engine/test/bots-wakes-checks.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WAKE_CHECKS_A_DAY } from "../../contracts/src/index.ts";
import { saysNothing } from "../src/bot-wakes.ts";
import { addProject, repo, tick, until, within } from "./bots-stand-in.ts";
import { addRoutine, ended, MIN, rig, routineOf, runsOf, wakesSent, type Rig } from "./bots-wakes-rig.ts";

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
