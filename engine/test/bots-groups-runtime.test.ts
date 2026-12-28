/*
  Group chats at work (engine/src/bot-groups.ts with bots.ts and runtime.ts): what the lead, its work and the helper are
  told, which tools each chat is offered, results coming back to the group's chat once (also after a restart), the helper's
  one session across plans, and the lead hearing one chat at a time. Claude Code is faked (bots-stand-in.ts). Run with
  `node --test engine/test/bots-groups-runtime.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { BotGroup, Snapshot } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { AgentTools } from "../src/agent-tools.ts";
import { GROUP_TOOL_NAMES, GROUP_TOOLS } from "../src/bot-tools.ts";
import { MAIN_TOOL_NAMES } from "../src/bot-main-tools.ts";
import { OWN_CHAT_TOOL_NAMES } from "../src/bot-wake-tools.ts";
import { BOT_ENV, TOOLS, toolsFor } from "../src/liner-tools.ts";
import { Outside } from "../src/outside-tools.ts";
import { Store } from "../src/store.ts";
import { addProject, bootWithGroups as boot, fake, Gates, helperOnly, makeBot, makeGroup, planIn, repo, resultsIn, tick, until, type Engine } from "./bots-stand-in.ts";

const idle = (e: Engine, id: string) => !e.runtime.isRunning(id);
const tasksOf = (e: Engine, g: BotGroup) => e.store.botTasks.filter((t) => t.groupId === g.id);
const inChat = (cwd: string) => cwd.includes("/bots/");
const said = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? "").join("\n");
const COME_BACK = /group's work ha(s|ve) come back/;

async function rig(o: { job?: string } = {}) {
  const e = boot();
  const dir = await repo();
  const p = await addProject(e, dir);
  const bot = await makeBot(e, { job: o.job ?? "Look after the tests." });
  const g = await makeGroup(e, bot, p.id);
  await until(() => e.store.thread(g.threadId).turns === 1 && idle(e, g.threadId), "the lead answered the person's first message");
  return { e, dir, p, bot, g };
}

test("A group chat is offered only group_plan, group_status, group_ask and bot_ask; a bot's own chat never gets the group's tools; no other session gets either", () => {
  assert.deepEqual(toolsFor({ [BOT_ENV]: "room" }).map((t) => t.name).sort(), [...GROUP_TOOL_NAMES].sort());
  for (const n of ["bot_work", "bot_job", "bot_remember", "bot_forget"]) assert.ok(!GROUP_TOOL_NAMES.includes(n), n);
  // The main bot's three are offered in its own chat alone (bots-tools.test.ts).
  assert.deepEqual(toolsFor({ [BOT_ENV]: "1" }).map((t) => t.name).sort(), OWN_CHAT_TOOL_NAMES.filter((n) => !MAIN_TOOL_NAMES.includes(n)).sort());
  assert.deepEqual(toolsFor({}).filter((t) => GROUP_TOOL_NAMES.includes(t.name) || OWN_CHAT_TOOL_NAMES.includes(t.name)), []);
  for (const t of GROUP_TOOLS) {
    assert.ok(TOOLS.some((x) => x.name === t.name), t.name);
    assert.ok(Buffer.byteLength(JSON.stringify(t)) < 1000, `${t.name} is ${Buffer.byteLength(JSON.stringify(t))} B`);
  }
});

test("A group chat's server is told it is a group's by the thread, and its tool calls are held to the group's tools", async () => {
  const f = fake();
  try {
    const { e, bot, g, p } = await rig();
    const tools = new AgentTools(e.store, {});
    tools.url = "http://127.0.0.1:1";
    tools.bots = e.bots;
    assert.equal(tools.serverFor(g.threadId, { bot: true })!.env[BOT_ENV], "room");
    assert.equal(tools.serverFor(bot.threadId, { bot: true })!.env[BOT_ENV], "1");
    const work = await tools.call(g.threadId, "bot_work", { id: "x", project: p.name, title: "X", brief: "Do the thing please." });
    assert.equal(work.isError, true);
    assert.match(said(work), /isn't used in a group chat/);
    const page = await tools.call(g.threadId, "show_page", { html: "<p>x</p>", title: "x" });
    assert.equal(page.isError, true);
    const own = await tools.call(bot.threadId, "group_plan", helperOnly);
    assert.equal(own.isError, true, "the group's tools are never in the bot's own chat");
    assert.match(said(await tools.call(g.threadId, "group_status", {})), /There's no plan yet/);
    assert.equal(e.store.botTasks.length, 0);
  } finally {
    f.restore();
  }
});

test("The group chat is told the group's soul with the lead's job; the lead's work is told the job and the group; the helper is told neither the job nor the memory", async () => {
  const f = fake(async (_t, sink) => sink.text("Done."));
  try {
    const { e, bot, g } = await rig({ job: "Keep the login page fast." });
    await e.call("bots.update", { id: bot.id, job: "Keep the login page fast." });
    const { addBotLine } = await import("../src/bot-memory.ts");
    addBotLine(e.store.home, bot.id, { text: "The tests run with npm test.", by: "you" }, "you");
    await planIn(e, g, { lead: { part: "Reads the page", title: "Read the page", brief: "Read the login page and say what is slow." }, helper: { part: "Fixes it", title: "Fix the login", brief: "Fix the login form so it works." } });
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g).every((t) => t.state === "done"), "both ended");
    const chat = f.opened.find((o) => inChat(o.cwd) && o.soul.includes("You lead the group chat"));
    assert.ok(chat, "the group chat opened with the group's soul");
    assert.match(chat.soul, /Keep the login page fast\./);
    assert.equal(chat.room, true, "its tool is told it is a group chat, so a refusal points to group_plan");
    assert.match(chat.soul, /nothing starts until the person presses Start|Nothing starts until the person presses Start/);
    const lead = tasksOf(e, g).find((t) => !t.helper)!;
    const helper = tasksOf(e, g).find((t) => t.helper)!;
    const leadSoul = f.opened.find((o) => o.cwd === e.store.thread(lead.threadId!).worktree?.path)!.soul;
    assert.match(leadSoul, /Keep the login page fast\./);
    assert.match(leadSoul, /for the group chat "Fix the login form"/);
    assert.match(leadSoul, /The tests run with npm test\./);
    const ht = e.store.thread(helper.threadId!);
    const helperSoul = f.opened.find((o) => o.cwd === ht.worktree?.path)!.soul;
    assert.match(helperSoul, /You are the helper in the group chat "Fix the login form"/);
    assert.doesNotMatch(helperSoul, /Keep the login page fast/);
    assert.doesNotMatch(helperSoul, /The tests run with npm test/);
    assert.doesNotMatch(helperSoul, /a bot in Liner Code/);
    assert.deepEqual(ht.work, { botId: bot.id, taskId: helper.id, helper: true, groupId: g.id });
    assert.equal(ht.botVersion, undefined, "no bot version");
    assert.equal(ht.access, "auto");
    assert.equal(e.runtime.resolve(ht).agent.name === bot.name, false, "its name is the model's, not the bot's");
  } finally {
    f.restore();
  }
});

test("A group's result comes back to the group's chat, never the lead's own, marked as the helper's, and the lead hears it once", async () => {
  const f = fake(async (_t, sink, _s, cwd) => {
    if (inChat(cwd)) return sink.text("Good, that is fixed.");
    writeFileSync(join(cwd, "a.txt"), "fixed\n");
    sink.text("Fixed the login form.");
  });
  try {
    const { e, bot, g } = await rig();
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    await until(() => resultsIn(e, g.threadId).length === 1 && f.texts.some((x) => COME_BACK.test(x.text)) && idle(e, g.threadId), "the lead heard it");
    await tick(80);
    const r = resultsIn(e, g.threadId)[0];
    assert.ok(r.kind === "result" && r.helper === true && r.heard === true && r.state === "done");
    assert.ok(r.kind === "result" && r.files?.count === 1);
    assert.equal(resultsIn(e, bot.threadId).length, 0, "nothing in the lead's own chat");
    assert.equal(f.texts.filter((x) => COME_BACK.test(x.text)).length, 1);
    assert.equal(e.store.botGroup(g.id).between, 2, "the brief and the result");
  } finally {
    f.restore();
  }
});

test("A group's work that ended while the engine was stopping comes back to the group's chat once as it starts again, however often start runs", async () => {
  const f = fake((_t, sink) => sink.text("Report."));
  try {
    const { e, g } = await rig();
    const idleWas = e.runtime.onIdle;
    e.runtime.onIdle = () => {};
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    await until(() => e.store.threads.find((t) => t.id === tasksOf(e, g)[0]?.threadId)?.turns === 1 && idle(e, tasksOf(e, g)[0].threadId!), "it ran");
    e.runtime.onIdle = idleWas;
    assert.equal(tasksOf(e, g)[0].state, "working");
    e.store.flush();
    const again = boot(e.home);
    again.bots.start();
    again.bots.start();
    await until(() => resultsIn(again, g.threadId).length === 1 && f.texts.some((x) => COME_BACK.test(x.text)) && idle(again, g.threadId), "heard");
    again.bots.start();
    await tick(120);
    assert.equal(resultsIn(again, g.threadId).length, 1);
    assert.equal(f.texts.filter((x) => COME_BACK.test(x.text)).length, 1, "given once");
    assert.equal(again.store.botTasks.find((t) => t.groupId === g.id)!.state, "done");
  } finally {
    f.restore();
  }
});

test("Work held by the group's Stop stays held as the engine starts again, and an ended group stays ended", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    await gates.wait(signal);
    if (!signal.aborted) sink.text("Done.");
  });
  try {
    const { e, g, bot, p } = await rig();
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    await until(() => Boolean(tasksOf(e, g)[0]?.threadId) && e.runtime.isRunning(tasksOf(e, g)[0].threadId!), "it works");
    await e.call("botGroups.stop", { id: g.id });
    await until(() => idle(e, tasksOf(e, g)[0].threadId!), "it stopped");
    const other = await makeGroup(e, bot, p.id, "Tidy the readme please");
    await until(() => idle(e, other.threadId), "its first turn ended");
    await e.call("botGroups.end", { id: other.id });
    e.store.flush();
    const again = boot(e.home);
    again.bots.start();
    await tick(150);
    const task = again.store.botTasks.find((t) => t.groupId === g.id)!;
    assert.equal(task.state, "working");
    assert.equal(task.held, true);
    assert.equal(again.store.botGroup(g.id).state, "held");
    assert.ok(again.store.botGroup(other.id).ended);
    assert.equal(resultsIn(again, g.threadId).length, 0);
  } finally {
    f.restore();
  }
});

test("A later plan's helper work goes into the same helper session, as a new message from the lead, and comes back on its own", async () => {
  let n = 0;
  const f = fake(async (_t, sink, _s, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    n++;
    writeFileSync(join(cwd, n === 1 ? "a.txt" : "b.txt"), `change ${n}\n`);
    sink.text(`Made change ${n}.`);
  });
  try {
    const { e, g } = await rig();
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g)[0]?.state === "done" && idle(e, g.threadId), "the first ended");
    const first = tasksOf(e, g)[0];
    const session = first.threadId!;
    assert.equal(e.store.botGroup(g.id).helperThreadId, session);
    await until(() => idle(e, g.threadId), "the lead is free");
    // The person lands the first round before asking for more.
    assert.equal((await e.call<{ files: number }>("bots.land", { taskId: first.id })).files, 1);
    await planIn(e, g, { helper: { part: "Adds a test", title: "Add a test", brief: "Add a test for the login form." } });
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g).length === 2 && tasksOf(e, g).every((t) => t.state === "done"), "the second ended");
    const second = tasksOf(e, g).find((t) => t.id !== first.id)!;
    assert.equal(second.threadId, session, "the same session");
    assert.equal(e.store.threads.filter((t) => t.work?.helper && t.work.groupId === g.id).length, 1, "one helper session");
    assert.equal(e.store.thread(session).work?.taskId, second.id);
    const briefs = e.store.timeline(session).filter((x) => x.kind === "user" && x.from?.kind === "bot");
    assert.deepEqual(briefs.map((x) => x.kind === "user" && x.from?.kind === "bot" && x.from.taskId), [first.id, second.id]);
    await until(() => resultsIn(e, g.threadId).length === 2, "both results");
    const r2 = resultsIn(e, g.threadId).find((x) => x.kind === "result" && x.taskId === second.id)!;
    assert.ok(r2.kind === "result" && r2.text === "Made change 2." && r2.files?.count === 1, "only the second work's words and files");
    // The lead is told the first round is landed, and that the second's copy holds it: only the new change waits for Land.
    await until(() => f.texts.filter((x) => COME_BACK.test(x.text)).length === 2, "the second result was given");
    const told = f.texts.filter((x) => COME_BACK.test(x.text))[1].text;
    assert.match(told, /“Fix the login” \(the helper's\): landed in the person's folder\./);
    assert.match(told, /Its copy also holds the helper's earlier work, which the person has landed already: only the new changes wait for Land\./);
    assert.match(said(await e.bots.call(g.threadId, "group_status", {})), /Its copy also holds earlier work of the helper's that is landed already/);
    // Landing the helper's work lands what its copy has that isn't in the folder yet, and marks every piece of it landed.
    await until(() => idle(e, g.threadId), "the lead is quiet");
    const landed = await e.call<{ files: number }>("bots.land", { taskId: second.id });
    assert.equal(landed.files, 1);
    assert.ok(tasksOf(e, g).every((t) => t.landed?.files === 1));
  } finally {
    f.restore();
  }
});

test("What came back to a group waits while the lead speaks in its own chat, and is heard once that turn ends", async () => {
  const gates = new Gates();
  const f = fake(async (t, sink, signal, cwd) => {
    if (inChat(cwd) && t.includes("hold this turn")) {
      await gates.wait(signal);
      return sink.text("Done talking.");
    }
    if (inChat(cwd)) return sink.text("OK.");
    sink.text("Fixed it.");
  });
  try {
    const { e, bot, g } = await rig();
    await e.call("thread.send", { id: bot.threadId, text: "Please hold this turn" });
    await until(() => e.runtime.isRunning(bot.threadId), "the lead speaks in its own chat");
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    await until(() => resultsIn(e, g.threadId).length === 1, "the result came back");
    await tick(120);
    assert.ok(idle(e, g.threadId), "no wake in the group meanwhile");
    assert.equal(f.texts.filter((x) => COME_BACK.test(x.text)).length, 0);
    gates.open();
    await until(() => f.texts.some((x) => COME_BACK.test(x.text)), "heard after the own chat's turn ended");
    // The person's own message to the group never waits on the lead's other chat.
    await until(() => idle(e, g.threadId) && idle(e, bot.threadId), "all quiet");
    await e.call("thread.send", { id: bot.threadId, text: "Again, hold this turn" });
    await until(() => e.runtime.isRunning(bot.threadId), "the lead speaks in its own chat again");
    await e.call("thread.send", { id: g.threadId, text: "And here?" });
    await until(() => f.texts.some((x) => x.text.includes("And here?")), "the person's message went at once");
    gates.open();
  } finally {
    f.restore();
  }
});

test("A paused lead's group starts nothing and hears nothing until the lead is on again", async () => {
  const f = fake(async (_t, sink) => sink.text("Done."));
  try {
    const { e, bot, g } = await rig();
    await planIn(e, g, helperOnly);
    await e.call("bots.update", { id: bot.id, paused: true });
    await assert.rejects(e.call("botGroups.start", { id: g.id }), /paused/);
    await e.call("bots.update", { id: bot.id, paused: false });
    await e.call("botGroups.start", { id: g.id });
    await until(() => tasksOf(e, g)[0]?.state === "working", "started");
    await e.call("bots.update", { id: bot.id, paused: true });
    await until(() => tasksOf(e, g)[0].state === "done" && resultsIn(e, g.threadId).length === 1, "its work ended");
    await tick(100);
    assert.equal(f.texts.filter((x) => COME_BACK.test(x.text)).length, 0, "not heard while paused");
    await e.call("bots.update", { id: bot.id, paused: false });
    await until(() => f.texts.some((x) => COME_BACK.test(x.text)), "heard once on again");
  } finally {
    f.restore();
  }
});

test("A state.json from before group chats loads with none, and its bots and tasks as they were", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-groups-old-"));
  writeFileSync(join(home, "state.json"), JSON.stringify({ projects: [], threads: [], agents: [], settings: { onboarded: true, pairVersion: 1, accessVersion: 2, settleVersion: 2 }, groups: [], bots: [], botTasks: [] }));
  const s = new Store(home);
  assert.deepEqual(s.botGroups, []);
  const f = fake();
  try {
    const e = boot(home);
    const snap = await e.call<Snapshot>("state.get", {});
    assert.deepEqual(snap.botGroups, []);
    e.bots.start();
    assert.deepEqual(e.store.botGroups, []);
  } finally {
    f.restore();
  }
});

test("A group chat is in no list of sessions an outside app sees, and in no search of a project's sessions", async () => {
  const f = fake();
  try {
    const { e, p, g } = await rig();
    const o = new Outside(e.store, { call: async () => null });
    o.url = "http://127.0.0.1:1";
    const sessions = (await o.call("liner_sessions", {})).content.map((c) => (c as { text: string }).text).join("\n");
    assert.doesNotMatch(sessions, new RegExp(g.threadId));
    assert.doesNotMatch(sessions, /Fix the login form/);
    const found = await e.call<{ id: string }[]>("sessions.search", { projectId: p.id, query: "login" });
    assert.ok(!found.some((x) => x.id === g.threadId));
  } finally {
    f.restore();
  }
});

test("As the engine starts, a group chat no group names (a crash as one was made) is taken away", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await makeBot(e);
    e.store.putThread({ id: "th_room", projectId: bot.projectId, title: "Lost", agent: bot.agent, status: "idle", access: "read", bot: bot.id, room: "grp_gone", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
    e.bots.start();
    assert.ok(!e.store.threads.some((t) => t.id === "th_room"));
  } finally {
    f.restore();
  }
});
