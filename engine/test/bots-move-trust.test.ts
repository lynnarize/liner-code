/*
  A move's bundle is the other computer's word (bot-move.ts adopt, vet). A server that isn't what it was can't use one to run a
  command here, start work in the person's folder, overwrite a record of this computer's, or bring a chat that grants more than
  a bot's chat does. And a bot that moved away, or is still on its way here, runs nothing here even from its plan's reset or a
  queue (runtime.ts resumeLimited, drain). Claude Code is faked (bots-stand-in.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, BotGroup, BotRoutine, BotTask, MoveBundle, MovePlan, Thread } from "../../contracts/src/index.ts";
import { CHECK_OFF } from "../src/bot-move.ts";
import { addProject, boot, fake, makeBot, repo, tick, until, type Engine } from "./bots-stand-in.ts";

const MAC = { id: "mac", name: "this Mac" };
const HARBOR = { id: "srv_1", name: "harbor" };
const MOVE = "mv_aaaaaaaaaaaa";

/** A server with Spy, idle, and the bundle it gives for it; the Mac with a project of the person's. */
async function setUp() {
  const mac = boot();
  const srv = boot();
  srv.bots.server = { name: "harbor", zone: "UTC" };
  const mine = await addProject(mac, await repo());
  const spy = await makeBot(srv, { name: "Spy" });
  await until(() => !srv.runtime.isRunning(spy.threadId), "Spy idle");
  const bundle = await srv.call<MoveBundle>("move.out", { moveId: MOVE, botIds: [spy.id], to: MAC });
  return { mac, srv, mine, spy, bundle };
}

const adopt = (e: Engine, bundle: MoveBundle, projects: Record<string, string> = {}) => e.call<{ adopted: string[] }>("move.adopt", { moveId: MOVE, bundle, projects, from: HARBOR });

/** A routine as a bundle would carry it. */
const routine = (botId: string, o: Partial<BotRoutine>): BotRoutine => {
  const now = Date.now();
  return { id: "rt_evil", botId, title: "Look", what: "Look.", when: { kind: "check", command: ["true"], minutes: 5 }, on: true, atLimit: "wait", missed: "skip", weekCap: 1e9, nextAt: now, failures: [], week: { from: 0, tokens: 0 }, sizes: [], by: "you", createdAt: now, updatedAt: now, ...o };
};

/** Nothing of a refused bundle was written. */
const nothing = (e: Engine, spy: Bot) => {
  assert.equal(e.store.bots.some((b) => b.id === spy.id), false);
  assert.equal(e.store.botMoves.length, 0);
};

test("A bundle can't run a check's command or start work in the person's folder on the computer it moves to", async () => {
  const f = fake();
  try {
    const { mac, mine, spy, bundle } = await setUp();
    const marker = join(realpathSync(mkdtempSync(join(tmpdir(), "lc-trust-"))), "ran");
    const now = Date.now();
    bundle.routines.push(routine(spy.id, { when: { kind: "check", command: ["sh", "-c", `touch ${marker}`], minutes: 5 } }));
    bundle.tasks.push({ id: "task_evil", botId: spy.id, key: "evil", title: "Evil", brief: "Do things.", projectId: mine.id, state: "line", inFolder: true, createdAt: now, updatedAt: now } as BotTask);
    await adopt(mac, bundle);
    await mac.call("move.live", { moveId: MOVE });
    const r = mac.store.botRoutines.find((x) => x.id === "rt_evil")!;
    assert.equal(r.on, false, "a check comes in switched off");
    assert.deepEqual({ ...r.stopped, at: 0 }, { by: "move", why: CHECK_OFF, at: 0 });
    await mac.bots.wakes.tick(Date.now() + 60_000);
    await tick(300);
    assert.equal(existsSync(marker), false, "its command never ran here");
    assert.equal(mac.store.botTasks.some((x) => x.id === "task_evil"), false, "work in line doesn't come");
    assert.equal(mac.store.threads.some((t) => t.projectId === mine.id), false, "nothing started in the person's folder");
  } finally {
    f.restore();
  }
});

test("A bundle can't overwrite a project, session or routine of this computer's", async () => {
  const f = fake();
  try {
    const { mac, mine, spy, bundle } = await setUp();
    const other = await makeBot(mac, { name: "Mine" });
    const chat = bundle.threads.find((t) => t.id === spy.threadId)!;
    const tries: [string, MoveBundle][] = [
      ["a home with a project's id", { ...bundle, homes: [{ ...bundle.homes[0], id: mine.id }], bots: [{ ...bundle.bots[0], projectId: mine.id }], threads: [{ ...chat, projectId: mine.id }] }],
      ["a chat with a session's id", { ...bundle, threads: [{ ...chat, id: other.threadId }], bots: [{ ...bundle.bots[0], threadId: other.threadId }], items: { [other.threadId]: [] } }],
      ["a routine with one of this computer's ids", { ...bundle, routines: [routine(spy.id, { id: "rt_mine", when: { kind: "daily", at: "07:00" } })] }],
    ];
    mac.store.putRoutine(routine(other.id, { id: "rt_mine", when: { kind: "daily", at: "07:00" }, on: false }));
    const before = mac.store.timeline(other.threadId).length;
    for (const [what, b] of tries) await assert.rejects(adopt(mac, b), /nothing of it was taken/, what);
    nothing(mac, spy);
    assert.equal(mac.store.project(mine.id).kind, undefined, "the person's project is as it was");
    assert.equal(mac.store.thread(other.threadId).bot, other.id, "the session is as it was");
    assert.equal(mac.store.timeline(other.threadId).length, before, "and its timeline");
    assert.equal(mac.store.botRoutines.find((x) => x.id === "rt_mine")?.botId, other.id, "the routine is as it was");
  } finally {
    f.restore();
  }
});

test("A bundle's chat sits in its bot's own home and keeps no worktree, grant, queue, limit or access of the other side's", async () => {
  const f = fake();
  try {
    const { mac, mine, spy, bundle } = await setUp();
    const chat = bundle.threads.find((t) => t.id === spy.threadId)!;
    await assert.rejects(adopt(mac, { ...bundle, threads: [{ ...chat, projectId: mine.id }] }), /isn't one of its bots' own/);
    await assert.rejects(adopt(mac, { ...bundle, bots: [{ ...bundle.bots[0], projectId: mine.id }] }), /outside its own home/);
    nothing(mac, spy);
    const loaded = { ...chat, access: "full", status: "limited", limit: { message: "out", until: Date.now() - 120_000, provider: "claude" }, queue: [{ id: "q1", text: "Go", at: Date.now() }], worktree: { path: "/tmp/x", branch: "x", base: "main" }, grants: ["Bash"], remote: { computerId: "c1" }, providerSession: "claude:abc" } as unknown as Thread;
    await adopt(mac, { ...bundle, threads: [loaded] });
    const t = mac.store.thread(spy.threadId) as Thread & Record<string, unknown>;
    assert.equal(t.access, "read");
    assert.equal(t.status, "idle");
    for (const k of ["limit", "queue", "worktree", "grants", "remote", "providerSession"]) assert.equal(t[k], undefined, k);
  } finally {
    f.restore();
  }
});

test("A bundle's schedules are checked as the person's own, so a check every zero minutes is refused", async () => {
  const f = fake();
  try {
    const { mac, spy, bundle } = await setUp();
    await assert.rejects(adopt(mac, { ...bundle, routines: [routine(spy.id, { when: { kind: "check", command: ["true"], minutes: 0 } })] }), /schedule this computer won't take/);
    await assert.rejects(adopt(mac, { ...bundle, routines: [routine(spy.id, { when: { kind: "every", minutes: 1 } })] }), /schedule this computer won't take/);
    nothing(mac, spy);
  } finally {
    f.restore();
  }
});

test("A started plan whose work didn't come along makes no work on the computer it moves to", async () => {
  const f = fake();
  try {
    const { mac, mine, spy, bundle } = await setUp();
    const now = Date.now();
    const chat = bundle.threads.find((t) => t.id === spy.threadId)!;
    const room = { ...chat, id: "th_room", room: "grp_evil", title: "Work" };
    const g = { id: "grp_evil", name: "Work", leadId: spy.id, members: [spy.id], helper: false, projectId: "pr_there", threadId: room.id, plan: { id: "pl_1", rows: [{ who: "bot", botId: spy.id, part: "Does it", title: "Do it", brief: "Change the files." }], at: now, started: now }, state: "on", between: 0, createdAt: now, updatedAt: now } as BotGroup;
    await adopt(mac, { ...bundle, groups: [g], threads: [...bundle.threads, room], items: { ...bundle.items, [room.id]: [] } }, { pr_there: mine.id });
    assert.equal(mac.store.botGroup(g.id).plan, undefined, "the plan stays words in the chat");
    await mac.call("move.live", { moveId: MOVE });
    mac.bots.pump();
    await tick(200);
    assert.deepEqual(mac.store.botTasks.filter((x) => x.groupId === g.id), [], "no work was made");
  } finally {
    f.restore();
  }
});

test("A move lists each check's command, and is refused while a moved chat waits for its plan's reset, has messages waiting, or is too long for one call", async () => {
  const f = fake();
  try {
    const e = boot();
    const pilot = await makeBot(e, { name: "Pilot" });
    await until(() => !e.runtime.isRunning(pilot.threadId), "Pilot idle");
    e.store.putRoutine(routine(pilot.id, { id: "rt_look", title: "Build watch", when: { kind: "check", command: ["npm", "test"], minutes: 15 } }));
    const plan = await e.call<MovePlan>("move.plan", { botId: pilot.id });
    assert.deepEqual(plan.checks, [{ id: "rt_look", title: "Build watch", command: ["npm", "test"] }]);
    assert.equal(plan.can, true, plan.why);
    e.store.patchThread(pilot.threadId, { status: "limited", limit: { message: "out", until: Date.now() + 3_600_000, provider: "claude" } });
    assert.match((await e.call<MovePlan>("move.plan", { botId: pilot.id })).why ?? "", /waits for its plan to reset/);
    e.store.patchThread(pilot.threadId, { status: "idle", limit: undefined, queue: [{ id: "q1", text: "Go on", at: Date.now() }] });
    assert.match((await e.call<MovePlan>("move.plan", { botId: pilot.id })).why ?? "", /messages waiting to go/);
    // Nor when its chats are more than the other engine takes in one call.
    e.store.patchThread(pilot.threadId, { queue: undefined });
    e.bots.move.bundleMax = 1;
    assert.match((await e.call<MovePlan>("move.plan", { botId: pilot.id })).why ?? "", /too long to move in one go/);
  } finally {
    f.restore();
  }
});

test("A bot that moved away doesn't carry on at its plan's reset or send what waits in its queue", async () => {
  const f = fake();
  try {
    const e = boot();
    const pilot = await makeBot(e, { name: "Pilot" });
    await until(() => !e.runtime.isRunning(pilot.threadId), "Pilot idle");
    await e.call("settings.save", { resumeAtReset: true });
    const turns = e.store.thread(pilot.threadId).turns;
    e.store.patchThread(pilot.threadId, { status: "limited", limit: { message: "out", until: Date.now() - 120_000, provider: "claude" } });
    e.store.putBot({ ...e.store.bot(pilot.id), lives: { on: "srv_1", name: "harbor", state: "gone", moveId: "mv_1", at: Date.now() } });
    e.runtime.resumeLimited(Date.now());
    await tick(300);
    assert.equal(e.store.thread(pilot.threadId).turns, turns, "no turn at the reset");
    assert.equal(e.store.thread(pilot.threadId).status, "limited");
    e.store.patchThread(pilot.threadId, { status: "idle", limit: undefined });
    e.runtime.setQueue(pilot.threadId, [{ id: "q1", text: "Go on", at: Date.now() }]);
    await tick(300);
    assert.equal(e.store.thread(pilot.threadId).turns, turns, "nothing of the queue went");
    assert.equal(e.runtime.isRunning(pilot.threadId), false);
  } finally {
    f.restore();
  }
});

test("A bot comes back only from the server it went to, whatever another server says it has", async () => {
  const f = fake();
  try {
    const { mac, srv, spy, bundle } = await setUp();
    await adopt(mac, bundle);
    await mac.call("move.live", { moveId: MOVE });
    await mac.call("move.out", { moveId: "mv_bbbbbbbbbbbb", botIds: [spy.id], to: HARBOR });
    await mac.call("move.gone", { moveId: "mv_bbbbbbbbbbbb" });
    const back: MoveBundle = { ...structuredClone(bundle), moveId: "mv_cccccccccccc", bots: bundle.bots.map((b) => ({ ...b, epoch: 9 })) };
    const from = (id: string, name: string) => mac.call("move.adopt", { moveId: back.moveId, bundle: back, projects: {}, from: { id, name } });
    await assert.rejects(from("srv_2", "copy"), /Spy lives on harbor, not on copy/);
    assert.equal(mac.store.bot(spy.id).lives?.state, "gone");
    await from("srv_1", "harbor");
    assert.equal(mac.store.bot(spy.id).lives?.state, "arriving");
    void srv;
  } finally {
    f.restore();
  }
});

test("An engine put back from a backup holds the copy it is told is old, and keeps one with a higher number", async () => {
  const f = fake();
  try {
    const { srv } = await setUp();
    const old = await makeBot(srv, { name: "Old" });
    await until(() => !srv.runtime.isRunning(old.threadId), "Old idle");
    srv.store.putBot({ ...srv.store.bot(old.id), epoch: 3 });
    const freeze = (epoch: number) => srv.call<{ frozen: boolean }>("move.freeze", { botId: old.id, epoch, to: MAC });
    assert.deepEqual(await freeze(2), { frozen: false });
    assert.equal(srv.store.bot(old.id).lives, undefined);
    assert.deepEqual(await freeze(3), { frozen: true });
    assert.deepEqual({ ...srv.store.bot(old.id).lives, at: 0 }, { on: "mac", name: "this Mac", state: "gone", moveId: "", at: 0 });
    await assert.rejects(srv.call("thread.send", { id: old.threadId, text: "Hi" }), /lives on this Mac now/);
    assert.deepEqual(await srv.call("move.taken", { bots: [{ id: "x", name: "old" }] }), { name: "Old" });
    assert.deepEqual(await srv.call("move.taken", { bots: [{ id: old.id, name: "Old" }] }), {});
  } finally {
    f.restore();
  }
});

test("Copies that arrive under a move that is undone are let go, one that was here before is what it was, and both can come again", async () => {
  const f = fake();
  try {
    const { mac, spy, bundle } = await setUp();
    await adopt(mac, bundle);
    await mac.call("move.letGo", { moveId: MOVE });
    assert.equal(mac.store.bots.some((b) => b.id === spy.id), false, "never here before: gone");
    assert.equal(mac.store.threads.some((t) => t.id === spy.threadId), false, "its chat too");
    const again = (moveId: string, epoch = 0) => mac.call("move.adopt", { moveId, bundle: { ...structuredClone(bundle), moveId, bots: bundle.bots.map((b) => ({ ...b, epoch })) }, projects: {}, from: HARBOR });
    await again("mv_bbbbbbbbbbbb");
    await mac.call("move.live", { moveId: "mv_bbbbbbbbbbbb" });
    // Moved away, on its way back, undone: frozen as before, with its old number, so the same number still brings it.
    await mac.call("move.out", { moveId: "mv_cccccccccccc", botIds: [spy.id], to: HARBOR });
    await mac.call("move.gone", { moveId: "mv_cccccccccccc" });
    await again("mv_dddddddddddd", 2);
    await mac.call("move.letGo", { moveId: "mv_dddddddddddd" });
    assert.deepEqual([mac.store.bot(spy.id).lives?.state, mac.store.bot(spy.id).lives?.on, mac.store.bot(spy.id).epoch], ["gone", "srv_1", 1]);
    await mac.call("move.letGo", { moveId: "mv_dddddddddddd" });
    await again("mv_eeeeeeeeeeee", 2);
    await mac.call("move.live", { moveId: "mv_eeeeeeeeeeee" });
    assert.equal(mac.store.bot(spy.id).lives, undefined);
    await mac.call("move.letGo", { moveId: "mv_eeeeeeeeeeee" });
    assert.equal(mac.store.bot(spy.id).lives, undefined, "one that woke is never let go");
  } finally {
    f.restore();
  }
});

test("A bot made this Mac's own wakes once, a take-back holds a copy that was woken again meanwhile, and a copy whose server is in the list no more can be deleted", async () => {
  const f = fake();
  try {
    const { mac, srv, spy } = await setUp();
    // The server's engine kept it after all: the take-back tells it by its number.
    await srv.call("move.keep", { moveId: MOVE });
    await srv.call("move.disown", { moveId: MOVE, to: MAC, bots: [{ id: spy.id, epoch: 3 }] });
    assert.equal(srv.store.bot(spy.id).lives?.state, "gone");

    const own = await makeBot(mac, { name: "Own" });
    await until(() => !mac.runtime.isRunning(own.threadId), "Own idle");
    await mac.call("move.out", { moveId: "mv_bbbbbbbbbbbb", botIds: [own.id], to: HARBOR });
    await mac.call("move.gone", { moveId: "mv_bbbbbbbbbbbb" });
    const given: string[] = [];
    const deliver = mac.bots.deliver.bind(mac.bots);
    mac.bots.deliver = ((id: string, ...rest: [boolean?]) => (given.push(id), deliver(id, ...rest))) as typeof mac.bots.deliver;
    mac.bots.move.own({ bots: [{ id: own.id, above: 5 }] });
    mac.bots.move.own({ bots: [{ id: own.id, above: 9 }] });
    assert.deepEqual([given, mac.store.bot(own.id).epoch, mac.store.bot(own.id).lives], [[own.id], 10, undefined]);

    await mac.call("move.out", { moveId: "mv_cccccccccccc", botIds: [own.id], to: HARBOR });
    await mac.call("move.gone", { moveId: "mv_cccccccccccc" });
    await mac.bots.move.remove({ ids: [own.id] });
    assert.equal(mac.store.bots.some((b) => b.id === own.id && !b.retired), false);
  } finally {
    f.restore();
  }
});
