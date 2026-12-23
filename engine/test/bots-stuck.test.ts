/*
  A bot's stuck turn (bot-stuck.ts): stopped only when nothing came from its tool for longer than what it is doing explains, named in
  the bot's chat with what it was at, and gone on with by Try again in the same session. Silence is never enough by itself: a
  command has half an hour, and longer after a long time printing, and a turn that waits on the person or on the Browser waits.
  Claude Code is faked. Run with `node --test engine/test/bots-stuck.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { STUCK_COMMAND_MS, STUCK_DEEP_MS, STUCK_MS, STUCK_STEP_MS } from "../../contracts/src/index.ts";
import { quietLimit } from "../src/bot-stuck.ts";
import { addProject, boot, fake, Gates, makeBot, repo, resultsIn, tick, until, type Engine, type Work } from "./bots-stand-in.ts";

const MIN = 60_000;
const stuckRows = (e: Engine, chat: string) => e.store.timeline(chat).flatMap((x) => (x.kind === "botstuck" ? [x] : []));

/** An engine with one bot at work in a project, its turn doing what `w` says. */
async function atWork(w: Work) {
  const f = fake(w);
  const e = boot();
  const p = await addProject(e, await repo());
  const bot = await makeBot(e, { name: "Pilot" });
  await e.bots.call(bot.threadId, "bot_work", { id: "tests", title: "Fix the tests", brief: "Run the tests and fix what fails.", project: p.id });
  await until(() => f.texts.length === 1, "the work's turn");
  await tick(20);
  const task = () => e.store.botTasks[0];
  return { f, e, bot, task };
}

test("How long a turn may be silent grows with what it is doing, and a command that had been printing for long gets as long again", () => {
  const now = 1_000_000_000;
  assert.equal(quietLimit(undefined, now), STUCK_MS);
  assert.equal(quietLimit(undefined, now, "high"), STUCK_DEEP_MS);
  assert.equal(quietLimit({ toolKind: "edit", at: now }, now), STUCK_STEP_MS);
  assert.equal(quietLimit({ toolKind: "exec", at: now }, now), STUCK_COMMAND_MS);
  assert.equal(quietLimit({ toolKind: "exec", at: now - 90 * MIN }, now), 90 * MIN, "a build that printed for an hour and a half");
});

test("A turn that says nothing with no step running is stopped and named after seven minutes, its work ends with those words, and the line moves on", async () => {
  const gates = new Gates();
  const { f, e, bot, task } = await atWork(async (_t, _s, signal) => gates.wait(signal));
  try {
    const at = Date.now();
    e.bots.stuck.look(at + 4 * MIN);
    assert.ok(e.runtime.isRunning(task().threadId!), "four minutes is thinking");
    e.bots.stuck.look(at + 6 * MIN);
    assert.ok(e.runtime.isRunning(task().threadId!), "Claude Code and Codex ask a silent API again by themselves at five, and that answer gets its time");
    e.bots.stuck.look(at + 8 * MIN);
    await until(() => task().state === "stopped", "it to be stopped");
    const row = stuckRows(e, bot.threadId)[0];
    assert.equal(row.taskId, task().id);
    assert.equal(row.threadId, task().threadId);
    assert.equal(e.store.bot(bot.id).stuck?.item, row.id);
    const res = resultsIn(e, bot.threadId)[0];
    assert.ok(res.kind === "result" && res.stuck && /^Liner stopped it: nothing came from .* for 8 minutes\. What it did before that is still in its session\.$/.test(res.text), res.kind === "result" ? res.text : "");
    assert.notEqual(e.store.thread(task().threadId!).status, "error");
  } finally {
    f.restore();
  }
});

test("A command that runs is left alone while it prints, and named with its line once it has said nothing for half an hour", async () => {
  const gates = new Gates();
  const { f, e, bot, task } = await atWork(async (_t, sink, signal) => {
    sink.tool({ key: "c", tool: "Bash", toolKind: "exec", title: "Run npm test -- --watch", input: JSON.stringify({ command: "npm test -- --watch" }), status: "running" });
    await gates.wait(signal);
  });
  try {
    const at = Date.now();
    e.bots.stuck.look(at + 20 * MIN);
    assert.ok(e.runtime.isRunning(task().threadId!), "a build may be quiet for twenty minutes");
    e.bots.stuck.look(at + 31 * MIN);
    await until(() => task().state === "stopped", "it to be stopped");
    assert.equal(stuckRows(e, bot.threadId)[0].command, "npm test -- --watch");
  } finally {
    f.restore();
  }
});

test("Try again goes on in the same session as the bot's work, told why it was stopped, and how it ends then comes back as its own row", async () => {
  let n = 0;
  const { f, e, bot, task } = await atWork(async (text, sink, signal) => {
    if (/Tidy|Run the tests and fix/.test(text) && !n++) return new Promise((r) => signal.addEventListener("abort", () => r(), { once: true }));
    sink.text("Fixed.");
  });
  try {
    e.bots.stuck.look(Date.now() + 8 * MIN);
    await until(() => task().state === "stopped" && !e.runtime.isRunning(bot.threadId), "it to be stopped, and heard");
    const session = task().threadId;
    const row = stuckRows(e, bot.threadId)[0];
    await e.call("bots.tryAgain", { botId: bot.id, item: row.id });
    assert.equal(e.store.bot(bot.id).stuck, undefined, "nothing waits on the person any more");
    await until(() => task().state === "done", "the work to end done");
    assert.equal(task().threadId, session);
    assert.ok(f.texts.some((x) => /your last turn was stopped after 8 minutes in which nothing came from you/.test(x.text)));
    assert.deepEqual(resultsIn(e, bot.threadId).map((x) => (x.kind === "result" ? x.state : "")), ["stopped", "done"]);
    await assert.rejects(e.call("bots.tryAgain", { botId: bot.id, item: "nope" }), /nothing to try again/);
  } finally {
    f.restore();
  }
});

test("A turn that waits on the person is never stuck, however long they take, and neither is the person's own session", async () => {
  const gates = new Gates();
  const { f, e, task } = await atWork(async (text, sink, signal) => {
    if (/mine/.test(text)) return gates.wait(signal);
    await sink.approve({ tool: "Bash", title: "Push it", risk: "high", fields: [{ label: "Command", value: "git push --force" }] } as never, signal);
  });
  try {
    await until(() => e.store.thread(task().threadId!).status === "waiting", "it to ask");
    const mine = await e.call<{ id: string }>("thread.create", { projectId: e.store.projects.find((p) => !p.kind)!.id, agent: "@claude:claude-opus-5-5" });
    void e.call("thread.send", { id: mine.id, text: "mine: look" });
    await until(() => e.runtime.isRunning(mine.id), "my own turn");
    e.bots.stuck.look(Date.now() + 5 * 60 * MIN);
    await tick(30);
    assert.ok(e.runtime.isRunning(task().threadId!));
    assert.ok(e.runtime.isRunning(mine.id));
  } finally {
    f.restore();
  }
});

test("Time this computer slept is no silence: the runtime's beat takes it off before stuck turns are looked at, and they are looked at nowhere else", async () => {
  const gates = new Gates();
  const { f, e, task } = await atWork(async (_t, _s, signal) => gates.wait(signal));
  try {
    e.bots.start();
    const at = Date.now();
    e.runtime.beat(at);
    // Eight hours later in one step, as after a sleep: nothing was due to beat in between.
    e.runtime.beat(at + 8 * 60 * MIN);
    await tick(30);
    assert.ok(e.runtime.isRunning(task().threadId!), "a healthy turn goes on after the computer wakes");
    // Awake, beat after beat, its silence counts.
    for (let i = 1; i <= 18; i++) e.runtime.beat(at + 8 * 60 * MIN + i * 30_000);
    await until(() => task().state === "stopped", "it to be stopped");
  } finally {
    e.bots.wakes.stop();
    f.restore();
  }
});

test("An answer after a long wait starts the quiet time afresh: the step just allowed isn't stopped for the person's own delay", async () => {
  const real = Date.now;
  let off = 0;
  const gates = new Gates();
  const { f, e, bot, task } = await atWork(async (_t, sink, signal) => {
    sink.tool({ key: "c", tool: "shell", toolKind: "exec", title: "Run it", input: "git push --force", status: "running" });
    await sink.approve({ key: "c", tool: "Bash", title: "Run it", risk: "high", fields: [{ label: "Command", value: "git push --force" }] } as never, signal);
    await gates.wait(signal);
  });
  try {
    const id = task().threadId!;
    await until(() => e.store.thread(id).status === "waiting", "it to ask");
    Date.now = () => real() + off;
    off = 40 * MIN;
    const it = e.store.timeline(id).find((x) => x.kind === "approval")!;
    e.runtime.answer(id, it.id, true);
    await tick(20);
    off += 1000;
    e.bots.stuck.look(Date.now());
    await tick(30);
    assert.ok(e.runtime.isRunning(id));
    assert.equal(stuckRows(e, bot.threadId).length, 0);
  } finally {
    Date.now = real;
    gates.open();
    f.restore();
  }
});

test("A compaction may say nothing for as long as a command, and one that ended counts as thinking again", async () => {
  const gates = new Gates();
  let end = () => {};
  const { f, e, bot, task } = await atWork(async (_t, sink, signal) => {
    sink.notice("Compacting the conversation…", "k");
    end = () => sink.notice("Compacted the conversation.", "k");
    await gates.wait(signal);
  });
  try {
    e.bots.stuck.look(Date.now() + 20 * MIN);
    assert.equal(stuckRows(e, bot.threadId).length, 0);
    end();
    e.bots.stuck.look(Date.now() + 8 * MIN);
    await until(() => task().state === "stopped", "it to be stopped");
  } finally {
    f.restore();
  }
});

test("A bot on Codex has a command's time for a compaction too, by the words its driver says as one starts and ends", async () => {
  // The words are codex-server.ts's own, which audit-codex-acp.test.ts holds.
  const gates = new Gates();
  let end = () => {};
  const { f, e, bot, task } = await atWork(async (_t, sink, signal) => {
    sink.tool({ key: "c", tool: "shell", toolKind: "exec", title: "Run ls", input: "ls", status: "done" });
    sink.notice("Compacting the conversation…", "codex-compact-c1");
    end = () => sink.notice("Codex compacted the conversation to make room.", "codex-compact-c1");
    await gates.wait(signal);
  });
  try {
    e.bots.stuck.look(Date.now() + 20 * MIN);
    assert.equal(stuckRows(e, bot.threadId).length, 0);
    end();
    e.bots.stuck.look(Date.now() + 8 * MIN);
    await until(() => task().state === "stopped", "it to be stopped");
    assert.equal(stuckRows(e, bot.threadId)[0].command, undefined, "it was thinking, not running a command");
  } finally {
    f.restore();
  }
});

test("Try again is refused while the bot is paused on its own", async () => {
  const gates = new Gates();
  const { f, e, bot, task } = await atWork(async (_t, _s, signal) => gates.wait(signal));
  try {
    e.bots.stuck.look(Date.now() + 8 * MIN);
    // The bot then hears how it went, in a turn of its own.
    gates.open();
    gates.open();
    await until(() => task().state === "stopped" && !e.runtime.isRunning(bot.threadId), "it to be stopped");
    await e.call("bots.update", { id: bot.id, paused: true });
    await assert.rejects(e.call("bots.tryAgain", { botId: bot.id, item: stuckRows(e, bot.threadId)[0].id }), /Pilot is paused\. Turn it on first/);
    assert.equal(e.runtime.goOn(task().threadId!, "x"), false, "and nothing else goes on for it");
  } finally {
    f.restore();
  }
});

test("Work out of plan holds up what waits behind it only until its plan opens again, and stays for the person to carry on", async () => {
  const till = Date.now() + 60 * MIN;
  let out = true;
  const { f, e, bot, task } = await atWork(async (_t, sink) => (out ? sink.limited("You've hit your limit", till) : sink.text("Done.")));
  try {
    await until(() => e.store.thread(task().threadId!).status === "limited", "it ran out of plan");
    await e.bots.call(bot.threadId, "bot_work", { id: "docs", title: "Write the docs", brief: "Write them.", project: task().projectId });
    const next = () => e.store.botTasks.find((x) => x.title === "Write the docs")!;
    e.bots.freeLimits(Date.now());
    assert.deepEqual([next().state, next().after], ["line", "After “Fix the tests”"], "its plan is still out");
    out = false;
    e.store.patchThread(task().threadId!, { limit: { message: "Out", until: Date.now() - 6 * MIN, provider: "claude" } });
    e.bots.freeLimits(Date.now());
    await until(() => next().state === "done", "what waited went on");
    assert.deepEqual([task().state, e.store.thread(task().threadId!).status], ["working", "limited"]);
  } finally {
    f.restore();
  }
});
