/*
  Group chats held, ended and changed underneath (engine/src/bot-groups.ts with bots.ts and runtime.ts): work its group held
  before its brief, a queue Stop kept, a usage window that reopens on held work, the lead's model and limit changed, a project
  being removed, a first message that fails, and results heard after Undo. Claude Code is faked (bots-stand-in.ts). Run with
  `node --test engine/test/bots-groups-holds.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BotGroup } from "../../contracts/src/index.ts";
import type { BotsApi } from "../src/bots.ts";
import { GROUP_BETWEEN_MAX } from "../../contracts/src/index.ts";
import { GO_ON } from "../src/bot-groups.ts";
import { addProject, bootWithGroups as boot, both, fake, Gates, helperOnly, makeBot, makeGroup, planIn, repo, resultsIn, tick, until, type Engine } from "./bots-stand-in.ts";

const idle = (e: Engine, id: string) => !e.runtime.isRunning(id);
const tasksOf = (e: Engine, g: BotGroup) => e.store.botTasks.filter((t) => t.groupId === g.id);
const inChat = (cwd: string) => cwd.includes("/bots/");
const COME_BACK = /group's work ha(s|ve) come back/;

async function rig() {
  const e = boot();
  const dir = await repo();
  const p = await addProject(e, dir);
  const bot = await makeBot(e);
  const g = await makeGroup(e, bot, p.id);
  await until(() => e.store.thread(g.threadId).turns === 1 && idle(e, g.threadId), "the lead answered the person's first message");
  return { e, dir, p, bot, g };
}

test("Work whose group held between its start and its brief is held with it, and Go on briefs it, so it never blocks the lead's line", async () => {
  const f = fake(async (_t, sink) => sink.text("Done."));
  try {
    const { e, g } = await rig();
    e.store.putBotGroup({ ...e.store.botGroup(g.id), between: GROUP_BETWEEN_MAX - 1 });
    await planIn(e, g, both);
    await e.call("botGroups.start", { id: g.id });
    // The first brief is the twentieth message: the group holds before the second is sent.
    await until(() => e.store.botGroup(g.id).state === "held", "it held on the count");
    await until(() => tasksOf(e, g).some((t) => t.state === "done"), "the briefed one ended");
    await tick(80);
    const waiting = tasksOf(e, g).find((t) => t.state === "working")!;
    assert.equal(waiting.held, true, "held with its group, not left working with no brief");
    await e.call("botGroups.goOn", { id: g.id });
    await until(() => tasksOf(e, g).every((t) => t.state === "done"), "Go on briefed it and it ended");
  } finally {
    f.restore();
  }
});

test("Setting the lead to Only reads leaves its group's helper at its own level, in its own copy", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    const { e, bot, g } = await rig();
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    await until(() => Boolean(tasksOf(e, g)[0]?.threadId) && e.runtime.isRunning(tasksOf(e, g)[0].threadId!), "the helper works");
    await e.call("bots.update", { id: bot.id, limit: "reads" });
    const t = e.store.thread(tasksOf(e, g)[0].threadId!);
    assert.equal(t.access, "auto");
    assert.equal(t.work?.reads, undefined);
    gates.open();
  } finally {
    f.restore();
  }
});

test("Go on sends a queue its Stop kept in the helper's session, so the work carries on and ends rather than waiting for good", async () => {
  const gates = new Gates();
  const f = fake(async (t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    if (t.includes(GO_ON) || t.includes("also the footer")) return sink.text("Carried on.");
    await gates.wait(signal);
    if (!signal.aborted) sink.text("Done.");
  });
  try {
    const { e, g } = await rig();
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    const task = () => tasksOf(e, g)[0];
    await until(() => Boolean(task().threadId) && e.runtime.isRunning(task().threadId!), "the helper works");
    // The person writes to the helper while it works: it waits in the queue.
    await e.call("thread.send", { id: task().threadId!, text: "Fix also the footer" });
    await until(() => (e.store.thread(task().threadId!).queue?.length ?? 0) === 1, "queued");
    await e.call("botGroups.stop", { id: g.id });
    await until(() => idle(e, task().threadId!), "its turn stopped");
    await tick(50);
    assert.equal(e.store.thread(task().threadId!).queue?.length, 1, "Stop kept the queue");
    await e.call("botGroups.goOn", { id: g.id });
    await until(() => task().state === "done", "it carried on and ended");
    assert.equal(e.store.thread(task().threadId!).queue?.length ?? 0, 0);
  } finally {
    f.restore();
  }
});

test("A usage window that reopens doesn't carry on held work of a stopped group, nor work of an ended one", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal, cwd) => {
    if (inChat(cwd)) return sink.text("OK.");
    await gates.wait(signal);
    if (!signal.aborted) sink.text("Done.");
  });
  try {
    const { e, g } = await rig();
    e.store.setSettings({ resumeAtReset: true });
    await planIn(e, g, helperOnly);
    await e.call("botGroups.start", { id: g.id });
    const tid = () => tasksOf(e, g)[0].threadId!;
    await until(() => Boolean(tasksOf(e, g)[0]?.threadId) && e.runtime.isRunning(tid()), "the helper works");
    await e.call("botGroups.stop", { id: g.id });
    await until(() => idle(e, tid()), "it stopped");
    const turns = f.texts.length;
    e.store.patchThread(tid(), { status: "limited", limit: { message: "Out of usage", until: Date.now() - 120_000, provider: "claude" } });
    e.runtime.resumeLimited();
    await tick(120);
    assert.equal(e.store.thread(tid()).status, "limited", "held work stays as it is");
    assert.equal(f.texts.length, turns);
    await e.call("botGroups.end", { id: g.id });
    e.store.patchThread(tid(), { status: "limited", limit: { message: "Out of usage", until: Date.now() - 130_000, provider: "claude" } });
    e.runtime.resumeLimited();
    await tick(120);
    assert.equal(e.store.thread(tid()).status, "limited", "an ended group's work stays as it is");
    assert.equal(f.texts.length, turns);
  } finally {
    f.restore();
  }
});

test("Changing the lead's model or effort moves its group chats with its own chat", async () => {
  const f = fake();
  try {
    const { e, bot, g } = await rig();
    await e.call("bots.update", { id: bot.id, effort: "high" });
    assert.equal(e.store.thread(bot.threadId).effort, "high");
    assert.equal(e.store.thread(g.threadId).effort, "high");
  } finally {
    f.restore();
  }
});

test("A helper's work in line doesn't start in a project being removed, and starts if the project stays", async () => {
  const f = fake();
  try {
    const { e, p, g } = await rig();
    await planIn(e, g, helperOnly);
    e.bots.projectGoing(p.id);
    await e.call("botGroups.start", { id: g.id });
    await tick(80);
    assert.equal(tasksOf(e, g)[0].state, "line");
    assert.equal(tasksOf(e, g)[0].threadId, undefined, "no copy made");
    e.bots.projectKept(p.id);
    await until(() => tasksOf(e, g)[0].state === "done", "it started once the project stayed");
  } finally {
    f.restore();
  }
});

test("A group whose first message fails to go leaves no group or chat behind, and trying again makes one group", async () => {
  const f = fake();
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    const api = (e.bots as unknown as { api: BotsApi }).api;
    const was = api.call;
    api.call = (method, params) => (method === "thread.send" ? Promise.reject(new Error("It didn't go.")) : was(method, params));
    await assert.rejects(makeGroup(e, bot, p.id), /didn't go/);
    assert.equal(e.store.botGroups.length, 0);
    assert.equal(e.store.threads.filter((t) => t.room).length, 0);
    api.call = was;
    await makeGroup(e, bot, p.id);
    assert.equal(e.store.botGroups.length, 1);
    assert.equal(e.store.threads.filter((t) => t.room).length, 1);
  } finally {
    f.restore();
  }
});

test("Undo of an ended group gives the lead what came back and wasn't heard", async () => {
  const f = fake();
  try {
    const { e, g } = await rig();
    await e.call("botGroups.end", { id: g.id });
    const chat = e.store.thread(g.threadId);
    e.store.putItem(g.threadId, { kind: "result", id: "res_x", turn: chat.turns, at: Date.now(), taskId: "task_x", title: "Fix the login", state: "done", text: "Fixed it.", helper: true });
    await tick(50);
    assert.ok(!f.texts.some((x) => COME_BACK.test(x.text)));
    await e.call("botGroups.undoEnd", { id: g.id });
    await until(() => f.texts.some((x) => COME_BACK.test(x.text)), "heard after Undo");
    assert.ok(resultsIn(e, g.threadId).every((r) => r.kind === "result" && r.heard));
  } finally {
    f.restore();
  }
});
