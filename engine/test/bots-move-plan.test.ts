/*
  What a move takes, and when it can't go (bot-move.ts plan): a bot goes with each live group it is in and every bot of those
  groups, and the move is refused, in words, while anything of them turns, works, asks or is due, while one of them moved away,
  for a project with no remote, and past the most bots a group has. Claude Code is faked (bots-stand-in.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import fsp from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Bot, BotGroup, Item, MoveBundle, MovePlan, Thread } from "../../contracts/src/index.ts";
import { GROUP_BOTS_MAX } from "../../contracts/src/index.ts";
import { callsAddon } from "../src/addon-use.ts";
import { settleAlong } from "../src/move-along.ts";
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

test("A bot that thinks with a second account of yours doesn't move to a server, which has no such account, and the plan says which one", async () => {
  const f = fake();
  try {
    const e = boot();
    e.store.setSettings({ accounts: [{ id: "work", provider: "claude", label: "Work" }] });
    const keel = await makeBot(e, { name: "Keel" });
    e.store.putBot({ ...e.store.bot(keel.id), agent: "@claude.work:claude-opus-5-5" });
    const there = await e.call<MovePlan>("move.plan", { botId: keel.id, server: true });
    assert.equal(there.can, false);
    assert.equal(there.why, "Keel thinks with your Work account, which is only on this Mac. Give it a model of Claude Code or Codex without an account's name first, then move it.");
    assert.equal((await plan(e, keel.id)).can, true, "asked with no server in it, it can go");
  } finally {
    f.restore();
  }
});

test("A move's plan names what stays on the computer a bot leaves: its Telegram, its apps and the add-ons its work gets", async () => {
  const f = fake();
  try {
    const e = boot();
    const tide = await makeBot(e, { name: "Tide" });
    assert.equal((await plan(e, tide.id)).stays, undefined, "nothing to say of a bot that has none");
    e.store.putBot({ ...e.store.bot(tide.id), telegram: { way: "bot", username: "tide_bot", name: "Tide", needs: [], answers: true, mode: "show", phone: false, always: { refunds: true, complaints: true, discounts: true }, more: [], since: 1 } as unknown as Bot["telegram"], connectionsOff: ["sentry"], appsHad: [{ slug: "notion", name: "Notion" }] });
    const addon = (id: string, name: string, o: object = {}) => ({ id, name, kind: "connection", enabled: true, by: { at: 1 }, ...o });
    (e.runtime as unknown as { addons: unknown }).addons = { off: false, list: () => [addon("linear", "Linear"), addon("sentry", "Sentry"), addon("old", "Old", { enabled: false }), addon("page", "Page", { kind: "panel" })] };
    assert.deepEqual((await plan(e, tide.id)).stays, { telegram: ["Tide"], connections: ["Linear"] }, "not one switched off for it, nor an app that is only a name here");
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

test("What keeps a bot from moving says whether it ends by itself, so that a move nobody pressed is tried again for that and never for what the person has to do", async () => {
  const f = fake();
  try {
    const e = boot();
    const p = await cloned(e);
    const local = await addProject(e, await repo());
    const [a, b] = [await makeBot(e, { name: "Pilot" }), await makeBot(e, { name: "Keel" })];
    const g = group(e, [a, b], p.id);
    const now = Date.now();
    const says = async (why: RegExp, passes: true | undefined) => {
      const out = await plan(e, a.id);
      assert.match(out.why ?? "it can go", why);
      assert.equal(out.passes, passes, out.why);
    };
    const chat = e.store.thread(a.threadId);
    e.store.patchThread(chat.id, { queue: [{ id: "q1", text: "Later", at: now }] as never });
    await says(/messages waiting to go/, true);
    e.store.patchThread(chat.id, { queue: undefined, status: "limited" });
    await says(/waits for its/, true);
    e.store.patchThread(chat.id, { status: "idle" });
    const task = e.store.putTask({ id: uid("task"), botId: b.id, key: "fix", title: "Fix the login", brief: "Fix it now please.", projectId: p.id, state: "working", createdAt: now });
    await says(/is working/, true);
    e.store.putTask({ ...task, state: "done", endedAt: now });
    const run = e.store.putRun({ id: uid("wr"), botId: a.id, dueAt: now, state: "running" });
    await says(/waking now/, true);
    e.store.putRun({ ...run, state: "posted", endedAt: now });
    const ask = e.store.putBotAsk({ id: uid("ask"), from: a.id, to: b.id, text: "Which test fails?", hop: 1, state: "waiting", tries: 0, createdAt: now });
    await says(/still talking/, true);
    e.store.putBotAsk({ ...ask, state: "answered" });
    await says(/hasn't read/, true);
    e.store.putBotAsk({ ...ask, state: "answered", heard: true });
    e.store.putBot({ ...e.store.bot(b.id), lives: { on: "s", name: "harbor", state: "leaving", moveId: "mv_0", at: now } });
    await says(/Keel is moving to harbor now/, true);
    // From here on it is the person's.
    e.store.putBot({ ...e.store.bot(b.id), lives: { on: "s", name: "harbor", state: "gone", moveId: "mv_0", at: now } });
    await says(/Keel lives on harbor now/, undefined);
    e.store.putBot({ ...e.store.bot(b.id), lives: undefined });
    e.store.putBotGroup({ ...g, state: "held", heldBy: "you" });
    await says(/is stopped/, undefined);
    e.store.putBotGroup({ ...g, projectId: local.id });
    await says(/has no remote/, undefined);
    e.store.putBotGroup(g);
    const held = e.bots.asks.held.bind(e.bots.asks);
    e.bots.asks.held = () => true;
    await says(/Press Go on there first/, undefined);
    e.bots.asks.held = held;
    await e.call("bots.pauseAll", { on: true });
    await says(/All bots are paused/, undefined);
  } finally {
    f.restore();
  }
});

test("A plan as the app gets it says why something stays, in one sentence, and never what the engines ask each other", async () => {
  const bots = [{ id: "bot_1", name: "Tide", face: { shape: "circle", tint: "teal" } }] as unknown as MovePlan["bots"];
  const base: MovePlan = { botIds: ["bot_1"], groupIds: [], bots, groups: [], projects: [], waits: [], routines: 0, sessions: 0, can: true };
  const o = { from: "this Mac", to: "harbor", lost: () => false };
  const yes = { takes: () => ({ telegram: ["bot_1", "bot_9"], apps: "new" as const }) };
  const tele = { telegram: [{ bot: "bot_1", name: "Tide", tg: 7 }] };
  const apps = { apps: { names: ["Gmail"], salt: "s", print: "p" } };
  // Add-ons go nowhere, and nothing is asked for them.
  const addons = await settleAlong({ ...base, stays: { connections: ["Linear", "Sentry"], used: ["Linear"] } }, { takes: () => assert.fail("asked for nothing") }, o);
  assert.deepEqual([addons.plan.stays, addons.plan.staysWhy, addons.along], [{ connections: ["Linear", "Sentry"], used: ["Linear"] }, "Tide used Linear in the last 30 days, which is an add-on of this Mac alone. Switch it off in the bot's settings to go without.", undefined]);
  // One that is only on, as every add-on is, is named and is no reason.
  const idle = await settleAlong({ ...base, stays: { connections: ["Linear"] } }, {}, o);
  assert.deepEqual([idle.plan.stays, idle.plan.staysWhy], [{ connections: ["Linear"] }, undefined]);
  const all = await settleAlong({ ...base, gives: ["Fireworks"], stays: { telegram: ["Tide"], apps: ["Gmail"] }, along: { ...tele, ...apps } }, yes, o);
  assert.deepEqual(all, { plan: { ...base, gives: ["Fireworks", "Composio"] }, along: { telegram: ["bot_1"], apps: "new" } });
  // What the source can't give is said by it, and only that stays.
  const some = await settleAlong({ ...base, stays: { telegram: ["Tide"], apps: ["Gmail"] }, along: { ...tele, apart: "Gmail opens through your sign-in.\u202e" } }, yes, o);
  assert.deepEqual([some.plan.stays, some.plan.staysWhy, some.along], [{ apps: ["Gmail"] }, "Gmail opens through your sign-in.", { telegram: ["bot_1"] }]);
  // One that can't go now asks the other computer nothing.
  const shut = await settleAlong({ ...base, can: false, why: "Tide is speaking now.", passes: true, stays: { telegram: ["Tide"] }, along: tele }, { takes: () => assert.fail("asked for nothing") }, o);
  assert.deepEqual(shut, { plan: { ...base, can: false, why: "Tide is speaking now.", passes: true, stays: { telegram: ["Tide"] } } });
});

test("Of the add-ons that are on for a bot, a plan says which it or its work really called in the last 30 days, and reads each session once", async () => {
  const f = fake();
  const read = fsp.readFile;
  try {
    const e = boot();
    const [tide, gull] = [await makeBot(e, { name: "Tide" }), await makeBot(e, { name: "Gull" })];
    const addon = (id: string, name: string) => ({ id, name, kind: "connection", enabled: true, by: { at: 1 } });
    (e.runtime as unknown as { addons: unknown }).addons = { off: false, list: () => [addon("linear", "Linear"), addon("sentry-io", "Sentry"), addon("notes", "Notes")] };
    const now = Date.now();
    const day = 24 * 3_600_000;
    const session = (o: Partial<Thread>, calls: { tool: string; at?: number; refused?: true; title?: string }[] = []) => {
      const id = uid("th");
      e.store.putThread({ ...e.store.thread(tide.threadId), id, bot: undefined, title: "Work", updatedAt: now, ...o } as Thread);
      for (const c of calls) e.store.putItem(id, { kind: "tool", id: uid("it"), turn: 1, at: c.at ?? now, tool: c.tool, toolKind: "other", title: c.title ?? c.tool, status: "done", ...(c.refused ? { refused: true } : {}) } as Item);
      return id;
    };
    const work = { botId: tide.id, taskId: "task_1" };
    const stays = async () => (await plan(e, tide.id)).stays;
    const all = ["Linear", "Sentry", "Notes"];
    assert.deepEqual(await stays(), { connections: all }, "on, and never called");
    // Long ago, said no to, in another bot's work, in words only, or a tool of another name: none of them is a use.
    session({ work }, [{ tool: "mcp__linear__list", at: now - 31 * day }, { tool: "mcp__linear__list", refused: true }, { tool: "Bash", title: "grep mcp__linear__list" }, { tool: "mcp__linearity__list" }]);
    session({ work: { botId: gull.id, taskId: "task_2" } }, [{ tool: "mcp__linear__list" }]);
    session({}, [{ tool: "mcp__linear__list" }]);
    assert.deepEqual(await stays(), { connections: all });
    const long = session({ work }, [{ tool: "sentry_io.find", at: now - 2 * day }]);
    assert.deepEqual((await stays())!.used, ["Sentry"]);
    // A side chat of its work, which follows its switches.
    session({ sideOf: long }, [{ tool: "linear_list" }]);
    assert.deepEqual((await stays())!.used, ["Linear", "Sentry"]);
    // Nothing is read again while nothing was written.
    let reads = 0;
    fsp.readFile = ((...x: Parameters<typeof read>) => (String(x[0]).includes("/threads/") && reads++, read(...x))) as typeof read;
    syncBuiltinESMExports();
    await stays();
    assert.equal(reads, 0);
    e.store.putItem(long, { kind: "text", id: uid("it"), turn: 1, at: now, text: "Done.", streaming: false } as Item);
    assert.deepEqual((await stays())!.used, ["Linear", "Sentry"]);
    assert.equal(reads, 1, "the one that was written to");
    // Switched off for it, it is no loss to it.
    e.store.putBot({ ...e.store.bot(tide.id), connectionsOff: ["linear", "sentry-io"] });
    assert.deepEqual(await stays(), { connections: ["Notes"] });
    assert.deepEqual((await plan(e, gull.id)).stays, { connections: all, used: ["Linear"] });
  } finally {
    fsp.readFile = read;
    syncBuiltinESMExports();
    f.restore();
  }
});

test("A call of an add-on's tool is known by whatever name the agent tool gives it", () => {
  const call = (o: object) => ({ kind: "tool", id: "it", turn: 1, at: 1, tool: "other", toolKind: "other", title: "", status: "done", ...o }) as Item;
  const step = { title: "my-notes · find", toolKind: "other", status: "done" };
  for (const x of [{ tool: "mcp__my-notes__find" }, { tool: "my-notes.find" }, { tool: "my-notes_find" }, { tool: "my_notes_find" }, { title: "mcp__editor_my_notes_0a1b2c3d__find: the tide table" }, { title: "Run mcp_my-notes_find" }, { title: "mcp(my-notes/find)" }, { title: "call_mcp_tool", input: '{ "ServerName": "my-notes", "ToolName": "find" }' }, { title: "tool_call", input: '{"calls":[{"name":"mcp__editor_my_notes_0a1b2c3d__find"}]}' }, { tool: "Task", toolKind: "task", agent: { name: "Explore", steps: [step] } }]) assert.ok(callsAddon(call(x), "my-notes"), JSON.stringify(x));
  for (const x of [{ tool: "Bash", toolKind: "exec", title: "my-notes_find" }, { tool: "read", toolKind: "read", title: "my-notes.md", path: "my-notes.md" }, { tool: "mcp__liner__design_show" }, { tool: "mcp__my-notes-two__find" }, { title: "call_mcp_tool", input: '{ "ServerName": "other", "about": "my-notes" }' }, { tool: "mcp__my-notes__find", refused: true }]) assert.ok(!callsAddon(call(x), "my-notes"), JSON.stringify(x));
  assert.ok(!callsAddon({ kind: "text", id: "it", turn: 1, at: 1, text: "mcp__my-notes__find", streaming: false } as Item, "my-notes"));
});
