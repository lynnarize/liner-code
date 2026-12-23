/*
  What a move takes, and when it can't go (bot-move.ts plan): a bot goes with each live group it is in and every bot of those
  groups, and the move is refused, in words, while anything of them turns, works, asks or is due, while one of them moved away,
  for a project with no remote, and past the most bots a group has. Claude Code is faked (bots-stand-in.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bot, BotGroup, MoveBundle, MovePlan } from "../../contracts/src/index.ts";
import { GROUP_BOTS_MAX } from "../../contracts/src/index.ts";
import { uid } from "../src/store.ts";
import { addProject, bootWithGroups as boot, fake, Gates, git, makeBot, repo, until, type Engine } from "./bots-stand-in.ts";

/** A project with a bare origin it was cloned from. */
async function cloned(e: Engine) {
  const src = await repo();
  const bare = join(realpathSync(mkdtempSync(join(tmpdir(), "lc-plan-origin-"))), "tide.git");
  await git(src, "clone", "-q", "--bare", src, bare);
  const dir = join(realpathSync(mkdtempSync(join(tmpdir(), "lc-plan-mac-"))), "tide");
  await git(src, "clone", "-q", bare, dir);
  return addProject(e, dir);
}

/** A group of these bots in the project, put as the store keeps one (no first message: these tests only plan). */
function group(e: Engine, bots: Bot[], projectId: string, o: Partial<BotGroup> = {}) {
  const now = Date.now();
  return e.store.putBotGroup({ id: uid("grp"), name: "Fix it", leadId: bots[0].id, members: bots.map((b) => b.id), helper: false, projectId, threadId: uid("th"), state: "on", between: 0, createdAt: now, updatedAt: now, ...o });
}

const plan = (e: Engine, botId: string) => e.call<MovePlan>("move.plan", { botId });

test("A bot's move takes each live group it is in, those groups' bots and their groups, its waits that end and the sessions that stay", async () => {
  const f = fake();
  try {
    const e = boot();
    const p = await cloned(e);
    const [a, b, c, d] = [await makeBot(e, { name: "Pilot" }), await makeBot(e, { name: "Keel" }), await makeBot(e, { name: "Gull" }), await makeBot(e, { name: "Tern" })];
    const g1 = group(e, [a, b], p.id);
    const g2 = group(e, [b, c], p.id);
    group(e, [d, a], p.id, { ended: Date.now() });
    await e.bots.call(a.threadId, "bot_wait", { for: "the build", request: "Look at it." });
    const out = await plan(e, a.id);
    assert.ok(out.can, out.why);
    assert.deepEqual(out.botIds, [a.id, b.id, c.id], "Gull goes too: it shares a group with Keel; Tern's group with Pilot has ended");
    assert.deepEqual(out.groupIds.sort(), [g1.id, g2.id].sort());
    assert.equal(out.projects.length, 1);
    assert.equal(out.projects[0].problem, undefined);
    assert.deepEqual(out.waits.map((w) => w.title), ["the build"]);
  } finally {
    f.restore();
  }
});

test("A move is refused while a bot of it is speaking", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => {
    await gates.wait(signal);
    sink.text("OK.");
  });
  try {
    const e = boot();
    const a = await makeBot(e, { name: "Pilot" });
    await e.call("thread.send", { id: a.threadId, text: "Hello" });
    await until(() => e.runtime.isRunning(a.threadId), "its turn runs");
    const out = await plan(e, a.id);
    assert.equal(out.can, false);
    assert.match(out.why!, /Pilot is speaking now/);
    await assert.rejects(e.call("move.out", { moveId: "mv_1", botIds: [a.id], to: { id: "s", name: "harbor" } }), /Pilot is speaking now/);
    assert.equal(e.store.bot(a.id).lives, undefined, "nothing froze");
    gates.open();
  } finally {
    f.restore();
  }
});

test("A move is refused while work of its bots waits in line or works, while a group of it is stopped, and while a bot asks another", async () => {
  const f = fake();
  try {
    const e = boot();
    const p = await cloned(e);
    const a = await makeBot(e, { name: "Pilot" });
    const b = await makeBot(e, { name: "Keel" });
    const g = group(e, [a, b], p.id);
    const task = e.store.putTask({ id: uid("task"), botId: b.id, key: "fix", title: "Fix the login", brief: "Fix it now please.", projectId: p.id, state: "line", createdAt: Date.now() });
    assert.match((await plan(e, a.id)).why!, /“Fix the login” is waiting in line/);
    e.store.putTask({ ...task, state: "working" });
    assert.match((await plan(e, a.id)).why!, /“Fix the login” is working/);
    e.store.putTask({ ...task, state: "done", endedAt: Date.now() });
    e.store.putBotGroup({ ...g, state: "held", heldBy: "you" });
    assert.match((await plan(e, a.id)).why!, /“Fix it” is stopped/);
    e.store.putBotGroup({ ...g, state: "on" });
    e.store.putBotAsk({ id: uid("ask"), groupId: g.id, from: a.id, to: b.id, text: "Which test fails?", hop: 1, state: "waiting", tries: 0, createdAt: Date.now() });
    assert.match((await plan(e, a.id)).why!, /asking another/);
  } finally {
    f.restore();
  }
});

test("A move is refused while a bot of it wakes or a routine of it is due now", async () => {
  const f = fake();
  try {
    const e = boot();
    const a = await makeBot(e, { name: "Pilot" });
    const run = e.store.putRun({ id: uid("wr"), botId: a.id, dueAt: Date.now(), state: "due" });
    assert.match((await plan(e, a.id)).why!, /Pilot is waking now/);
    e.store.putRun({ ...run, state: "posted", endedAt: Date.now() });
    const r = await e.call<{ id: string }>("bots.addRoutine", { botId: a.id, title: "Morning note", what: "Write a note.", when: { kind: "every", minutes: 60 } });
    e.store.putRoutine({ ...e.store.botRoutines.find((x) => x.id === r.id)!, nextAt: Date.now() - 1000 });
    assert.match((await plan(e, a.id)).why!, /“Morning note” is due now/);
  } finally {
    f.restore();
  }
});

test("A move is refused while a bot of it lives elsewhere, and for a project with no remote the server could clone", async () => {
  const f = fake();
  try {
    const e = boot();
    const local = await addProject(e, await repo());
    const p = await cloned(e);
    const a = await makeBot(e, { name: "Pilot" });
    const b = await makeBot(e, { name: "Keel" });
    const g = group(e, [a, b], p.id);
    e.store.putBot({ ...e.store.bot(b.id), lives: { on: "s", name: "harbor", state: "gone", moveId: "mv_0", at: Date.now() } });
    assert.match((await plan(e, a.id)).why!, /Keel lives on harbor now/);
    e.store.putBot({ ...e.store.bot(b.id), lives: undefined });
    e.store.putBotGroup({ ...g, projectId: local.id });
    const out = await plan(e, a.id);
    assert.equal(out.can, false);
    assert.equal(out.why, `“${local.name}” has no remote the server can clone. Push it first.`);
    assert.equal(out.projects[0].problem, out.why);
  } finally {
    f.restore();
  }
});

test("A move is refused past the most bots a group has, counted across the groups that go together", async () => {
  const f = fake();
  try {
    const e = boot();
    const p = await cloned(e);
    const bots: Bot[] = [];
    for (let i = 0; i < GROUP_BOTS_MAX + 1; i++) bots.push(await makeBot(e, { name: `Bot ${i}` }));
    group(e, bots.slice(0, GROUP_BOTS_MAX), p.id);
    group(e, bots.slice(GROUP_BOTS_MAX - 1), p.id);
    const out = await plan(e, bots[0].id);
    assert.equal(out.can, false);
    assert.match(out.why!, new RegExp(`more than ${GROUP_BOTS_MAX} bots`));
  } finally {
    f.restore();
  }
});

test("A move's out is refused when what goes together changed since its plan, and freezes nothing", async () => {
  const f = fake();
  try {
    const e = boot();
    const p = await cloned(e);
    const a = await makeBot(e, { name: "Pilot" });
    const b = await makeBot(e, { name: "Keel" });
    group(e, [a, b], p.id);
    await assert.rejects(e.call<MoveBundle>("move.out", { moveId: "mv_1", botIds: [a.id], to: { id: "s", name: "harbor" } }), /changed since the move was planned/);
    assert.ok(!e.store.bots.some((x) => x.lives));
  } finally {
    f.restore();
  }
});
