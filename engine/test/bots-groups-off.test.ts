/*
  Group chats switched off (contracts GROUPS_ON, engine/src/groups-off.ts), each test on a home where groups were on and something
  of one was going: every press answers that they're off, no bot has a group tool, nothing of a group starts by itself after the
  update and nothing reads as working, a bot's own work isn't held up by what a group left, and what a group did can still be
  landed. Nothing saved is lost: switched on again, the same groups go on. Claude Code is faked (bots-stand-in.ts). Run with
  `node --test engine/test/bots-groups-off.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { BotGroup, EngineEvent, MoveBundle, MovePlan, Snapshot } from "../../contracts/src/index.ts";
import { AgentTools } from "../src/agent-tools.ts";
import { GROUP_TOOL_NAMES } from "../src/bot-tools.ts";
import { OFF_ENDED } from "../src/groups-off.ts";
import { BOT_ENV, toolsFor } from "../src/liner-tools.ts";
import { ServerMode } from "../src/server-mode.ts";
import { addProject, boot, bootWithGroups, fake, Gates, git, makeBot, makeGroup, planIn, repo, resultsIn, sessionsOf, tick, until, type Engine } from "./bots-stand-in.ts";

const OFF = /Group chats are switched off/;
const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-off-${name}-`)));
const idle = (e: Engine, id: string) => !e.runtime.isRunning(id);
const tasksOf = (e: Engine, g: BotGroup) => e.store.botTasks.filter((t) => t.groupId === g.id);
/** Chats run in a bot's home; work runs in a copy of the repository. */
const inChat = (cwd: string) => cwd.includes("/bots/");

/** Three bots, two of them in a group (Pilot leads) in a project, its first turn over. */
async function rig() {
  const e = bootWithGroups();
  const dir = await repo();
  const p = await addProject(e, dir);
  const [a, b, c] = [await makeBot(e, { name: "Pilot" }), await makeBot(e, { name: "Keel" }), await makeBot(e, { name: "Gull" })];
  const g = await makeGroup(e, a, p.id, "Fix the login form", { others: [b], helper: false });
  await until(() => e.store.thread(g.threadId).turns === 1 && idle(e, g.threadId), "the lead answered the person's first message");
  return { e, dir, p, a, b, c, g };
}

/** The home as it is on disk this moment, copied, so the engine that was on it can't write there any more: the app quit here, whatever ran. */
function quit(e: Engine) {
  e.store.flush();
  const home = temp("home");
  cpSync(e.home, home, { recursive: true });
  return home;
}
/** An engine started on a home as main.ts starts it. */
function start(home: string, groupsOn: boolean) {
  const e = boot(home, groupsOn);
  const told: Extract<EngineEvent, { type: "notify" }>[] = [];
  e.store.on((x) => void (x.type === "notify" && told.push(x)));
  const went = e.runtime.continueAfterRestart();
  e.bots.start();
  return { e, went, told };
}
const both = (what = "Fix the login") => [
  { bot: "Pilot", part: "Writes the test", title: "Write the test", brief: "Write a test for the login form." },
  { bot: "Keel", part: "Makes the change", title: what, brief: "Fix the login form so it works." },
];

test("With group chats off every press on them answers so in plain words, and changes nothing that is saved", async () => {
  const f = fake();
  try {
    const { e, p, a, b, g } = await rig();
    await planIn(e, g, both());
    const { e: off } = start(quit(e), false);
    const before = structuredClone(off.store.botGroups);
    const presses: [string, Record<string, unknown>][] = [
      ["create", { leadId: a.id, others: [b.id], projectId: p.id, text: "Another one" }],
      ["update", { id: g.id, name: "New" }],
      ["row", { id: g.id, row: b.id, out: true }],
      ["bringIn", { id: g.id, botId: "helper" }],
      ["takeOut", { id: g.id, botId: b.id }],
      ["again", { id: g.id, taskId: "x" }],
      ["toHelper", { id: g.id, taskId: "x" }],
      ["say", { id: g.id, to: "Keel", text: "Hi" }],
      ["facts", { id: g.id }],
      ["start", { id: g.id }],
      ["stop", { id: g.id }],
      ["goOn", { id: g.id }],
      ["end", { id: g.id }],
      ["undoEnd", { id: g.id }],
    ];
    for (const [name, params] of presses) await assert.rejects(async () => off.call(`botGroups.${name}`, params), OFF, name);
    // Its chat takes no message and carries on for nobody, but can be read.
    for (const [method, params] of [["thread.send", { id: g.threadId, text: "Go on" }], ["thread.carryOn", { id: g.threadId, model: "claude:claude-opus-5-5" }], ["thread.tryAgain", { id: g.threadId }], ["thread.queue", { id: g.threadId, queue: [] }]] as const) await assert.rejects(async () => off.call(method, params), OFF, method);
    assert.ok((await off.call<unknown[]>("thread.items", { id: g.threadId })).length > 0);
    await assert.rejects(off.runtime.send(g.threadId, "Go on"), OFF, "whoever asks the runtime");
    assert.equal(off.runtime.wakeBot(g.threadId, { prompt: "x", from: { kind: "wake", botId: a.id, why: "result" } }), false);
    await tick(60);
    assert.deepEqual(off.store.botGroups, before);
    assert.equal(off.store.botTasks.length, 0);
    assert.equal(off.store.thread(g.threadId).turns, 1);
    assert.deepEqual((await off.call<Snapshot>("state.get", {})).botGroups, before, "what is saved is still sent");
  } finally {
    f.restore();
  }
});

test("With group chats off no bot has a group tool: not in its own chat, a group's chat or a seat", async () => {
  const f = fake();
  try {
    const { e, a, b, g } = await rig();
    await e.call("botGroups.say", { id: g.id, to: "Keel", text: "Hello" });
    const seat = () => e.store.threads.find((t) => t.seat === g.id && t.bot === b.id)!;
    await until(() => Boolean(seat()) && seat().turns === 1 && idle(e, seat().id), "Keel answered from its seat");
    const { e: off } = start(quit(e), false);
    const tools = new AgentTools(off.store, {});
    tools.url = "http://127.0.0.1:1";
    tools.bots = off.bots;
    for (const id of [g.threadId, seat().id]) {
      const offered = toolsFor(tools.serverFor(id, { bot: true })!.env);
      assert.deepEqual(offered, [], "nothing at all is offered there");
      for (const tool of [...GROUP_TOOL_NAMES, "bot_work"]) {
        const r = await tools.call(id, tool, { rows: [], to: "Pilot", question: "Which one?", options: ["a", "b"] });
        assert.equal(r.isError, true, tool);
        assert.match((r.content[0] as { text: string }).text, OFF, tool);
      }
    }
    const own = tools.serverFor(a.threadId, { bot: true })!.env;
    assert.equal(own[BOT_ENV], "1");
    assert.ok(!toolsFor(own).some((t) => t.name.startsWith("group_")));
    assert.ok(toolsFor(own).some((t) => t.name === "bot_work"), "its own are as they were");
    for (const tool of ["group_plan", "group_status", "group_ask"]) assert.match(((await off.bots.call(a.threadId, tool, {})).content[0] as { text: string }).text, OFF, tool);
  } finally {
    f.restore();
  }
});

test("Work of a group going at the update ends as stopped instead of reading as working for ever, starts nothing, holds up nothing, and can be written to and landed", async () => {
  const gates = new Gates();
  let hold = true;
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    writeFileSync(join(cwd, "a.txt"), "two\n");
    if (hold) await gates.wait(signal);
    sink.text("Changed a.txt.");
  });
  try {
    const { e, dir, p, a, b, g } = await rig();
    await planIn(e, g, both());
    // Keel has work of its own going too, which its part of the plan waits behind.
    await e.bots.call(b.threadId, "bot_work", { id: "own", project: p.name, title: "Its own job", brief: "Do its own job now." });
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g).some((t) => t.botId === a.id && t.threadId && !idle(e, t.threadId)) && f.texts.filter((x) => !inChat(x.cwd)).length === 2, "both work");
    const [mine, waits] = [tasksOf(e, g).find((t) => t.botId === a.id)!, tasksOf(e, g).find((t) => t.botId === b.id)!];
    assert.equal(waits.state, "line");
    const home = quit(e);
    hold = false;
    const before = f.texts.length;
    const { e: off, went, told } = start(home, false);
    const ownSession = off.store.botTasks.find((t) => t.key === "own")!.threadId!;
    assert.deepEqual(went, [ownSession], "a bot's own work carries on, the group's doesn't");
    await until(() => off.store.botTasks.find((t) => t.key === "own")!.state === "done" && idle(off, b.threadId), "its own work ended");
    await tick(150);
    assert.ok(f.texts.slice(before).every((x) => x.cwd !== off.store.thread(mine.threadId!).worktree!.path), "no turn ran in the group's session");
    const now = off.store.botTasks.find((t) => t.id === mine.id)!;
    assert.equal(now.state, "stopped");
    assert.equal(off.store.thread(mine.threadId!).status, "idle");
    assert.equal(off.store.thread(mine.threadId!).stopped, true, "its row says Stopped");
    assert.ok(!off.store.threads.some((t) => t.status === "running"));
    assert.equal(off.store.botTasks.find((t) => t.id === waits.id)!.state, "line", "what never began is kept as it was");
    assert.equal(sessionsOf(off, waits.id).length, 0);
    assert.equal(off.store.thread(g.threadId).turns, 1, "its result woke nobody");
    assert.deepEqual(told.filter((n) => /the work is done/.test(n.title)), []);
    // The lead's own work goes on in its own line, and it isn't told of group work that can't go on.
    await off.bots.call(b.threadId, "bot_work", { id: "next", project: p.name, title: "The next job", brief: "Do the next job now." });
    await until(() => off.store.botTasks.find((t) => t.key === "next")!.state === "done", "nothing of the group holds up its own work");
    assert.doesNotMatch(((await off.bots.call(b.threadId, "bot_status", {})).content[0] as { text: string }).text, /waits in line/);
    // The session is the person's now: they go on with it there, and land it.
    await off.call("thread.send", { id: mine.threadId, text: "Finish it" });
    await until(() => idle(off, mine.threadId!) && off.store.thread(mine.threadId!).status === "done", "it answered the person");
    assert.equal((await off.call<{ can: boolean; why?: string }>("bots.landing", { taskId: mine.id })).can, true);
    await off.call("bots.land", { taskId: mine.id });
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "two\n");
    assert.match(await git(dir, "log", "--oneline"), /Write the test/);
  } finally {
    f.restore();
  }
});

test("Work a group had briefed nobody for yet, or that was out of plan, ends as stopped too, and doesn't go on at the plan's reset", async () => {
  const f = fake(async (_t, sink) => sink.text("OK."));
  try {
    const { e, a, b, g } = await rig();
    await planIn(e, g, both());
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g).every((t) => t.state === "done") && idle(e, g.threadId), "both parts ended");
    await tick(60);
    const [one, two] = [tasksOf(e, g).find((t) => t.botId === a.id)!, tasksOf(e, g).find((t) => t.botId === b.id)!];
    // As if one was out of plan, and the other was cut between its session and its brief.
    const reset = Date.now() - 5 * 60_000;
    e.store.putTask({ ...one, state: "working", endedAt: undefined });
    e.store.putTask({ ...two, state: "working", endedAt: undefined });
    e.store.patchThread(one.threadId!, { status: "limited", limit: { provider: "claude", until: reset } as never });
    for (const x of e.store.timeline(two.threadId!).filter((x) => x.kind === "user")) if (x.kind === "user") e.store.putItem(two.threadId!, { ...x, from: { kind: "bot", botId: b.id, taskId: "another" } });
    const { e: off } = start(quit(e), false);
    off.store.settings.resumeAtReset = true;
    const before = f.texts.length;
    off.runtime.resumeLimited();
    await tick(120);
    assert.deepEqual(tasksOf(off, g).map((t) => t.state).sort(), ["done", "stopped"]);
    assert.equal(off.store.thread(one.threadId!).status, "limited", "it says so, for the person to carry on");
    assert.equal(f.texts.length, before, "no turn began");
    // Once the person has written there it is theirs, and carries on at a reset as any session does.
    off.store.putItem(one.threadId!, { kind: "user", id: "it_mine", turn: off.store.thread(one.threadId!).turns, at: reset - 1000, text: "Go on with it" });
    off.runtime.resumeLimited();
    await until(() => f.texts.length === before + 1, "it carries on");
  } finally {
    f.restore();
  }
});

test("A group chat and an ask cut mid-turn at the update stop cleanly with groups off, and with them on again the ask is asked once more", async () => {
  const gates = new Gates();
  let hold = true;
  const asked: string[] = [];
  const f = fake(async (text, sink, signal) => {
    if (/asks you in the group chat/.test(text)) {
      asked.push(text);
      if (hold) await gates.wait(signal);
      return sink.text("The login tests are slow.");
    }
    if (hold && /Hold on/.test(text)) await gates.wait(signal);
    sink.text("OK.");
  });
  try {
    const { e, a, b, g } = await rig();
    await e.bots.call(g.threadId, "group_ask", { to: "Keel", question: "Which tests are slow?" });
    await until(() => e.store.botAsks[0]?.state === "asking" && asked.length === 1, "Keel is answering");
    await e.call("thread.send", { id: g.threadId, text: "Hold on" });
    await until(() => !idle(e, g.threadId) && f.texts.some((x) => x.text.includes("Hold on")), "the lead is speaking");
    const seat = e.store.threads.find((t) => t.seat === g.id)!;
    const home = quit(e);
    hold = false;
    const before = f.texts.length;
    const { e: off, went } = start(home, false);
    await tick(150);
    assert.deepEqual(went, []);
    assert.equal(f.texts.length, before, "no turn began");
    for (const id of [g.threadId, seat.id]) {
      assert.equal(off.store.thread(id).status, "idle");
      const last = off.store.timeline(id).findLast((x) => x.kind === "turn");
      assert.ok(last?.kind === "turn" && last.status === "stopped", "its turn is over");
    }
    // The bots talk in their own chats as ever, with nothing of the group holding them up or following after.
    for (const x of [a, b]) {
      await off.call("thread.send", { id: x.threadId, text: "Hello" });
      await until(() => off.store.thread(x.threadId).turns === 1 && idle(off, x.threadId), "it answered");
    }
    await tick(60);
    assert.equal(f.texts.length, before + 2);
    // A second start with them off clears nothing away either.
    const { e: twice } = start(quit(off), false);
    assert.ok([g.threadId, seat.id].every((id) => twice.store.threads.some((t) => t.id === id)), "the chat and the seat are kept");
    assert.deepEqual(twice.store.botGroups, e.store.botGroups);
    assert.equal(asked.length, 1);
    const { e: on } = start(quit(twice), true);
    await until(() => on.store.botAsks[0].state === "answered" && Boolean(on.store.botAsks[0].heard) && idle(on, g.threadId), "asked once more, answered and heard");
    assert.equal(asked.length, 2);
    await on.call("botGroups.update", { id: g.id, name: "Back again" });
    assert.equal(on.store.botGroup(g.id).name, "Back again");
  } finally {
    f.restore();
  }
});

test("With them on again a group goes on where it was: its plan, its results heard once, and its cut work can be tried again", async () => {
  const gates = new Gates();
  let hold = true;
  const f = fake(async (_t, sink, signal, cwd) => {
    if (!inChat(cwd) && hold) await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, g } = await rig();
    await planIn(e, g, both());
    await e.call("botGroups.start", { id: g.id });
    await until(() => f.texts.filter((x) => !inChat(x.cwd)).length === 2, "both work");
    const home = quit(e);
    hold = false;
    const { e: off } = start(home, false);
    await tick(100);
    assert.deepEqual(tasksOf(off, g).map((t) => t.state), ["stopped", "stopped"]);
    assert.ok(resultsIn(off, g.threadId).every((r) => r.kind === "result" && !r.heard), "kept for the lead to hear");
    const { e: on } = start(quit(off), true);
    await until(() => resultsIn(on, g.threadId).every((r) => r.kind === "result" && r.heard) && idle(on, g.threadId), "the lead heard them");
    assert.equal(resultsIn(on, g.threadId).length, 2);
    await on.call("botGroups.again", { id: g.id, taskId: tasksOf(on, g)[0].id });
    await until(() => tasksOf(on, g).length === 3 && tasksOf(on, g)[2].state === "done", "tried again");
  } finally {
    f.restore();
  }
});

test("A group the person had stopped stays stopped with groups off and its bot's own work goes on; with them on again Go on carries it on", async () => {
  const gates = new Gates();
  let hold = true;
  const f = fake(async (_t, sink, signal, cwd) => {
    if (!inChat(cwd) && hold) await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, p, a, g } = await rig();
    await planIn(e, g, both());
    await e.call("botGroups.start", { id: g.id });
    await until(() => f.texts.filter((x) => !inChat(x.cwd)).length === 2, "both work");
    await e.call("botGroups.stop", { id: g.id });
    await until(() => tasksOf(e, g).every((t) => t.held && idle(e, t.threadId!)), "held");
    const home = quit(e);
    hold = false;
    const { e: off } = start(home, false);
    await off.bots.call(a.threadId, "bot_work", { id: "own", project: p.name, title: "Its own job", brief: "Do its own job now." });
    await until(() => off.store.botTasks.find((t) => t.key === "own")!.state === "done" && idle(off, a.threadId), "its own work isn't held up");
    assert.deepEqual(tasksOf(off, g).map((t) => [t.state, t.held]), [["working", true], ["working", true]], "kept as Stop left it");
    const { e: on } = start(quit(off), true);
    await on.call("botGroups.goOn", { id: g.id });
    await until(() => tasksOf(on, g).every((t) => t.state === "done"), "carried on to the end");
  } finally {
    f.restore();
  }
});

test("With groups off a bot moves to a server alone, not held back by a group's work, and its group is there for it when it is back", async () => {
  const f = fake();
  try {
    const { e, a, b, g } = await rig();
    await planIn(e, g, both());
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g).every((t) => t.state === "done") && idle(e, g.threadId) && resultsIn(e, g.threadId).every((r) => r.kind === "result" && r.heard), "both parts ended and were heard");
    // Work of the group that never began, and a chat of it out of plan: neither can end while groups are off.
    e.store.putTask({ ...tasksOf(e, g)[0], id: "task_line", key: "g-old-x", threadId: undefined, state: "line", endedAt: undefined });
    e.store.patchThread(g.threadId, { status: "limited", limit: { provider: "claude", until: Date.now() + 3_600_000 } as never });
    const { e: mac } = start(quit(e), false);
    const srv = boot(temp("srv"), false);
    srv.bots.server = { name: "harbor", zone: "UTC" };
    const saved = structuredClone({ groups: mac.store.botGroups, tasks: tasksOf(mac, g) });
    const go = async (from: Engine, to: Engine, moveId: string) => {
      const plan = await from.call<MovePlan>("move.plan", { botId: a.id });
      assert.ok(plan.can, plan.why);
      assert.deepEqual([plan.botIds, plan.groupIds, plan.groups], [[a.id], [], []]);
      const bundle = await from.call<MoveBundle>("move.out", { moveId, botIds: plan.botIds, to: { id: "x", name: "there" } });
      assert.deepEqual([bundle.groups, bundle.tasks.filter((t) => t.groupId), bundle.threads.map((t) => t.id)], [[], [], [a.threadId]]);
      await to.call("move.adopt", { moveId, bundle, projects: {}, from: { id: "x", name: "here" } });
      await from.call("move.gone", { moveId });
      await to.call("move.live", { moveId });
    };
    await go(mac, srv, "mv_1");
    assert.deepEqual(new ServerMode({ store: srv.store, runtime: srv.runtime, bots: srv.bots, env: srv.env, version: "0", quit: () => {} }).botsNow().map((x) => [x.name, x.now, x.groupIds]), [["Pilot", "idle", []]]);
    assert.deepEqual({ groups: mac.store.botGroups, tasks: tasksOf(mac, g) }, saved, "nothing of the group changed as it left");
    const left = quit(mac);
    await go(srv, mac, "mv_2");
    assert.deepEqual({ groups: mac.store.botGroups, tasks: tasksOf(mac, g) }, saved, "nor as it came back");
    assert.ok(mac.store.threads.some((t) => t.id === g.threadId));
    // Switched on while the bot was away: the group stayed here, so it isn't taken for one that ended on the server.
    const on = bootWithGroups(left);
    const bundle = await srv.call<MoveBundle>("move.out", { moveId: "mv_2", botIds: [a.id], to: { id: "x", name: "there" } });
    await on.call("move.adopt", { moveId: "mv_2", bundle: { ...bundle, moveId: "mv_2" }, projects: {}, from: { id: "x", name: "harbor" } });
    assert.equal(on.store.botGroup(g.id).ended, undefined);
    assert.equal(on.store.bot(b.id).lives, undefined);
  } finally {
    f.restore();
  }
});

test("With groups off a deleted bot still leaves its group, whose chat goes to the bot that is left", async () => {
  const f = fake();
  try {
    const { e, a, b, g } = await rig();
    const { e: off } = start(quit(e), false);
    await off.call("bots.remove", { id: a.id });
    await tick(60);
    const now = off.store.botGroup(g.id);
    assert.deepEqual([now.leadId, now.members, now.ended], [b.id, [b.id], undefined]);
    const chat = off.store.thread(g.threadId);
    assert.equal(chat.projectId, b.projectId);
    assert.ok(off.store.timeline(g.threadId).some((x) => x.kind === "user" && x.text === "Fix the login form"), "with what was said in it");
    assert.equal(chat.turns, 1, "and nobody was woken");
  } finally {
    f.restore();
  }
});

test("What a group's cut work says of its end is that groups were switched off, when its session can't say how it ended", async () => {
  const f = fake();
  try {
    const { e, a, p, g } = await rig();
    const t = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5", title: "Fix it" });
    e.store.putTask({ id: "task_x", botId: a.id, key: "g-plan-x", title: "Fix it", brief: "Fix it now.", projectId: p.id, state: "working", threadId: t.id, groupId: g.id, createdAt: 1 });
    e.store.patchThread(t.id, { work: { botId: a.id, taskId: "task_x", groupId: g.id } });
    const { e: off } = start(quit(e), false);
    await tick(60);
    const r = resultsIn(off, g.threadId)[0];
    assert.deepEqual(r?.kind === "result" && [r.state, r.text], ["stopped", OFF_ENDED]);
    assert.equal(off.store.thread(t.id).turns, 0, "it was sent no brief");
  } finally {
    f.restore();
  }
});
