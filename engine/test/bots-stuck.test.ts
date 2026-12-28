/*
  A bot's stuck turn (bot-stuck.ts): stopped only when nothing came from its tool for longer than what it is doing explains, named in
  the bot's chat with what it was at, and gone on with by Try again in the same session. Silence is never enough by itself: a
  command has half an hour, and longer after a long time printing, and a turn that waits on the person or on the Browser waits.
  What such a stop leaves goes on: the bot's line, the person's waiting message, and whoever waits for an answer, each once.
  Claude Code is faked. Run with `node --test engine/test/bots-stuck.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { STUCK_COMMAND_MS, STUCK_DEEP_MS, STUCK_MS, STUCK_STEP_MS } from "../../contracts/src/index.ts";
import { quietLimit } from "../src/bot-stuck.ts";
import type { TurnSink } from "../src/providers/types.ts";
import { addProject, boot, fake, Gates, makeBot, repo, resultsIn, tick, until, type Engine, type Work } from "./bots-stand-in.ts";
import { again, ANSWERED, asks, rig, write, WROTE } from "./bots-team-rig.ts";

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

/** A turn that says nothing until it is stopped. */
const hang = (signal: AbortSignal) => new Promise<void>((done) => (signal.aborted ? done() : signal.addEventListener("abort", () => done(), { once: true })));
/** Cove's piece and then Keel's in a project with no commits, where work goes in the folder itself, one writer at a time; `turn` is a work session's. */
async function inOneFolder(turn: (x: { text: string; sink: TurnSink; signal: AbortSignal }) => Promise<void> | void) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-stuck-bare-")));
  writeFileSync(join(dir, "a.txt"), "one\n");
  const r = await rig(({ who, text, sink, signal }) => (who ? sink.text("OK.") : turn({ text, sink, signal })), { dir });
  await r.e.bots.call(r.cove.threadId, "bot_plan", { project: r.p.name, rows: [{ bot: "Cove", title: "One", brief: "Make the change one now." }, { bot: "Keel", title: "Two", brief: "Make the change two now." }] });
  await r.e.call("bots.plan.start", { id: r.e.store.botPlans[0].id, inFolder: true });
  const of = (title: string) => () => r.e.store.botTasks.find((x) => x.title === title)!;
  const goes = (t: { threadId?: string }) => t.threadId !== undefined && r.e.runtime.isRunning(t.threadId) && r.e.store.timeline(t.threadId).some((x) => x.kind === "turn");
  return { ...r, one: of("One"), two: of("Two"), goes };
}

test("Try again on a stuck piece waits while another bot works in the same folder with no copies, and goes on once that has ended", async () => {
  let stuck = true;
  const gate = new Gates();
  const r = await inOneFolder(async ({ text, sink, signal }) => {
    if (/change two/.test(text)) await gate.wait(signal);
    else if (stuck) return hang(signal);
    sink.text("Done.");
  });
  const { e, f, cove, one, two, goes } = r;
  try {
    await until(() => goes(one()), "the first piece works");
    assert.equal(two().after, `After “One” in ${r.p.name}`);
    e.bots.stuck.look(Date.now() + 8 * MIN);
    await until(() => one().state === "stopped" && goes(two()), "it is stopped, and the second works there");
    const row = stuckRows(e, cove.threadId)[0];
    stuck = false;
    await assert.rejects(e.call("bots.tryAgain", { botId: cove.id, item: row.id }), new RegExp(`After “Two” in ${r.p.name}\\. Try again when that is done\\.`));
    await tick(40);
    assert.deepEqual([one().state, e.runtime.isRunning(one().threadId!)], ["stopped", false], "nothing of it started");
    gate.open();
    await until(() => two().state === "done", "the second ends");
    await e.call("bots.tryAgain", { botId: cove.id, item: row.id });
    await until(() => one().state === "done", "and the first goes on");
  } finally {
    f.restore();
  }
});

test("Work out of plan in a folder with no commits lets others work there once its plan has reset, and stays for the person to carry on", async () => {
  const till = Date.now() + 60 * MIN;
  const r = await inOneFolder(({ text, sink }) => (/change one/.test(text) ? sink.limited("You've hit your limit", till) : sink.text("Done.")));
  const { e, f, one, two } = r;
  try {
    await until(() => Boolean(one().threadId) && e.store.threads.find((t) => t.id === one().threadId)?.status === "limited", "the first ran out of plan");
    e.bots.freeLimits(Date.now());
    await tick(40);
    assert.deepEqual([two().state, two().after], ["line", `After “One” in ${r.p.name}`], "its plan is still out");
    // Its reset passed while Settings carries nothing on by itself.
    e.store.patchThread(one().threadId!, { limit: { message: "Out", until: Date.now() - 6 * MIN, provider: "claude" } });
    e.bots.freeLimits(Date.now());
    await until(() => two().state === "done", "the second goes on");
    assert.deepEqual([one().state, e.store.thread(one().threadId!).status], ["working", "limited"]);
  } finally {
    f.restore();
  }
});

test("Work out of plan that Liner carries on by itself keeps its folder after a reset that passed as Liner Code was closed, so two never write there at once", async () => {
  let out = true;
  const gate = new Gates();
  const r = await inOneFolder(async ({ text, sink, signal }) => {
    if (out && /change one/.test(text)) return sink.limited("You've hit your limit", Date.now() + 60 * MIN);
    if (!/change two/.test(text)) await gate.wait(signal);
    sink.text("Done.");
  });
  const { f, one } = r;
  let e = r.e;
  try {
    e.store.setSettings({ resumeAtReset: true });
    await until(() => Boolean(one().threadId) && e.store.threads.find((t) => t.id === one().threadId)?.status === "limited", "the first ran out of plan");
    await tick(60);
    const id = one().threadId!;
    out = false;
    e.store.patchThread(id, { limit: { message: "Out", until: Date.now() - 10 * MIN, provider: "claude" } });
    e.store.putItem(id, { ...e.store.timeline(id).find((x) => x.kind === "limit")!, at: Date.now() - 60 * MIN });
    e = again(r);
    e.runtime.continueAfterRestart();
    e.bots.start();
    await tick(60);
    const two = () => e.store.botTasks.find((x) => x.title === "Two")!;
    assert.deepEqual([two().state, two().after], ["line", `After “One” in ${r.p.name}`], "the first goes on there in a moment");
    e.runtime.resumeLimited();
    await until(() => e.runtime.isRunning(id), "it goes on");
    await tick(60);
    assert.equal(two().state, "line");
    gate.open();
    await until(() => two().state === "done", "the second after it");
  } finally {
    e.bots.wakes.stop();
    f.restore();
  }
});

test("Work out of plan that Liner carries on at a reset still to come keeps its folder, though its bot works on its backup meanwhile", async () => {
  const r = await inOneFolder(({ text, sink }) => (/change one/.test(text) ? sink.limited("You've hit your limit", Date.now() + 60 * MIN) : sink.text("Done.")));
  const { e, f, cove, one, two } = r;
  try {
    e.store.setSettings({ resumeAtReset: true });
    await until(() => Boolean(one().threadId) && e.store.threads.find((t) => t.id === one().threadId)?.status === "limited", "the first ran out of plan");
    e.store.putBot({ ...e.store.bot(cove.id), onBackup: { model: "@codex:gpt-6", since: Date.now(), why: "limit" } });
    e.bots.pump();
    await tick(60);
    assert.deepEqual([two().state, two().after], ["line", `After “One” in ${r.p.name}`]);
    e.store.setSettings({ resumeAtReset: false });
    e.bots.pump();
    await until(() => two().state === "done", "with nobody but the person to carry it on, it keeps nobody out");
  } finally {
    f.restore();
  }
});

/** An agent sent to the background, as its row says it. */
const agent = (state: "running" | "stopped" | "failed" = "running") => ({ key: "a", tool: "Task", toolKind: "task", title: "Look around", status: "done", agent: { name: "Explore", state, background: true } }) as never;
/** One bot with two pieces of work, the first at work and the second in line behind it. */
async function twoPieces(w: Work) {
  const f = fake(w);
  const e = boot();
  const p = await addProject(e, await repo());
  const bot = await makeBot(e, { name: "Pilot" });
  for (const x of ["A", "B"]) await e.bots.call(bot.threadId, "bot_work", { id: x.toLowerCase(), title: `Do ${x}`, brief: `Do the thing ${x} now.`, project: p.id });
  await until(() => f.texts.some((x) => /thing A/.test(x.text)), "the first piece's turn");
  await tick(20);
  const [first, second] = ["a", "b"].map((key) => () => e.store.botTasks.find((x) => x.key === key)!);
  return { f, e, bot, first, second, id: first().threadId! };
}

for (const [by, stop] of [
  ["the person's Stop", (e: Engine, id: string) => e.call("thread.stop", { id })],
  ["a stuck turn's stop", (e: Engine) => e.bots.stuck.look(Date.now() + 8 * MIN)],
  ["Stop on its card", (e: Engine) => e.call("bots.stopTask", { taskId: e.store.botTasks.find((x) => x.key === "a")!.id })],
] as const)
  test(`Work ended by ${by} is over, and the next piece starts, with a message of the person's still waiting in its session`, async () => {
    const { f, e, bot, first, second, id } = await twoPieces(async (text, sink, signal) => (/thing A/.test(text) ? hang(signal) : sink.text("Fine.")));
    try {
      await e.call("thread.send", { id, text: "Also look at b.txt" });
      await stop(e, id);
      await until(() => second().state === "done", "the second piece to be done");
      assert.equal(first().state, "stopped");
      assert.deepEqual(e.store.thread(id).queue?.map((q) => q.text), ["Also look at b.txt"], "the message stays in its box, for the person to send");
      assert.deepEqual(resultsIn(e, bot.threadId).map((x) => (x.kind === "result" ? x.state : "")), ["stopped", "done"]);
    } finally {
      f.restore();
    }
  });

test("Work that was stopped ends though an agent it sent still runs, that agent ends with it, and a message kept there isn't sent by that", async () => {
  const { f, e, first, second, id } = await twoPieces(async (text, sink, signal) => {
    if (!/thing A/.test(text)) return sink.text("Fine.");
    sink.tool(agent());
    await hang(signal);
  });
  try {
    await e.call("thread.send", { id, text: "Also look at b.txt" });
    await e.call("thread.stop", { id });
    await until(() => second().state === "done", "the second piece to be done");
    assert.equal(first().state, "stopped");
    await until(() => !e.store.thread(id).agentsAtWork, "its agent to end");
    const row = e.store.timeline(id).find((x) => x.kind === "tool" && x.agent);
    assert.equal(row?.kind === "tool" && row.agent?.state, "stopped");
    assert.equal(e.store.thread(id).queue?.length, 1);
  } finally {
    f.restore();
  }
});

test("Work whose last agent ended without a turn of its own ends too, and the next piece starts", async () => {
  let says = (_state: "failed") => {};
  const { f, e, first, second, id } = await twoPieces((text, sink) => {
    if (/thing A/.test(text)) {
      says = (state) => sink.tool(agent(state));
      sink.tool(agent());
    }
    sink.text("Sent an agent to look.");
  });
  try {
    e.runtime.agentsOverMs = 50;
    await until(() => !e.runtime.isRunning(id), "the turn to end");
    await tick(30);
    assert.deepEqual([first().state, second().state], ["working", "line"], "the work waits for its agent");
    // Its tool's process went, so it only marks the row and begins no turn to say so.
    says("failed");
    await until(() => second().state === "done", "the second piece to be done");
    assert.equal(first().state, "done");
  } finally {
    f.restore();
  }
});

test("An agent left at work that says nothing for half an hour is stopped, named in the chat, and the next piece starts", async () => {
  let says = () => {};
  const { f, e, bot, first, second, id } = await twoPieces((text, sink) => {
    if (/thing A/.test(text)) (says = () => sink.tool(agent()))();
    sink.text("Sent an agent to look.");
  });
  try {
    await until(() => !e.runtime.isRunning(id), "the turn to end");
    let at = Date.now();
    const wait = (minutes: number) => {
      for (let i = 0; i < minutes * 2 && first().state === "working"; i++) e.bots.stuck.look((at += 30_000));
    };
    wait(25);
    says();
    wait(25);
    assert.equal(first().state, "working", "a word from it starts the half hour afresh");
    wait(6);
    assert.equal(first().state, "stopped");
    const rows = stuckRows(e, bot.threadId);
    assert.deepEqual(rows.map((x) => [x.taskId, x.threadId, x.doing]), [[first().id, id, "Look around"]]);
    const res = resultsIn(e, bot.threadId)[0];
    assert.ok(res.kind === "result" && res.stuck && /^Liner stopped it: nothing came from .* for 30 minutes while it was at this step: Look around\./.test(res.text), res.kind === "result" ? res.text : "");
    await until(() => second().state === "done" && !e.store.thread(id).agentsAtWork, "the second piece done, and the agent ended");
  } finally {
    f.restore();
  }
});

test("An agent left at work isn't stopped for time this computer slept", async () => {
  const { f, e, bot, first, id } = await twoPieces((text, sink) => {
    if (/thing A/.test(text)) sink.tool(agent());
    sink.text("Sent an agent to look.");
  });
  try {
    await until(() => !e.runtime.isRunning(id), "the turn to end");
    const at = Date.now();
    e.bots.stuck.look(at);
    e.bots.stuck.look(at + 9 * 60 * MIN);
    e.bots.stuck.look(at + 9 * 60 * MIN + 30_000);
    await tick(30);
    assert.equal(first().state, "working");
    assert.equal(stuckRows(e, bot.threadId).length, 0);
  } finally {
    f.restore();
  }
});

test("A message you wrote while a bot's turn hung goes once Liner has stopped that turn, and your own Stop still keeps it", async () => {
  for (const mine of [false, true]) {
    let n = 0;
    const f = fake((_text, sink, signal) => (n++ ? sink.text("Fine.") : hang(signal)));
    const e = boot();
    try {
      const bot = await makeBot(e, { name: "Pilot" });
      void e.call("thread.send", { id: bot.threadId, text: "First question" });
      await until(() => n === 1, "the first turn");
      await e.call("thread.send", { id: bot.threadId, text: "Second question" });
      if (mine) await e.call("thread.stop", { id: bot.threadId });
      // Looked at while your own Stop still winds down, it is no stuck turn's either.
      if (mine) e.runtime.stop(bot.threadId, "other", { queue: "goes" });
      else e.bots.stuck.look(Date.now() + 8 * MIN);
      if (!mine) await until(() => f.texts.some((x) => /Second question/.test(x.text)), "the second question to go");
      else await until(() => !e.runtime.isRunning(bot.threadId), "the turn to end");
      await tick(40);
      assert.equal(e.store.thread(bot.threadId).queue?.length ?? 0, mine ? 1 : 0);
    } finally {
      f.restore();
    }
  }
});

/** Has Liner look at a bot's chat as if each turn there had hung, three times over. */
async function hungThrice(e: Engine, chat: string) {
  await until(() => e.runtime.isRunning(chat), "the turn that hears");
  for (let i = 0; i < 3; i++) {
    await tick(40);
    e.bots.stuck.look(Date.now() + 8 * MIN);
    await tick(80);
  }
}

test("A turn that hears another bot's answer and hangs is stopped once, and the answer isn't given again by itself", async () => {
  const r = await rig(async ({ who, text, sink, signal, call }) => {
    if (ANSWERED.test(text)) return hang(signal);
    if (who === "Cove") await call("bot_message", { to: "Keel", message: "Are the tests green?" });
    sink.text("OK.");
  });
  try {
    await write(r.e, r.cove, "Ask Keel");
    await hungThrice(r.e, r.cove.threadId);
    assert.equal(stuckRows(r.e, r.cove.threadId).length, 1);
    assert.equal(r.f.texts.filter((x) => ANSWERED.test(x.text)).length, 1);
    assert.equal(asks(r.e)[0].heard, true);
    assert.equal(r.events.filter((x) => x.type === "notify" && x.kind === "error").length, 1, "told once");
  } finally {
    r.f.restore();
  }
});

test("A turn that hears a plan's results and hangs is stopped once, and they aren't given again by itself", async () => {
  const r = await rig(({ who, text, sink, signal }) => (who === "Cove" && /come back/.test(text) ? hang(signal) : sink.text("Done.")));
  try {
    await r.e.bots.call(r.cove.threadId, "bot_plan", { project: r.p.name, rows: [{ bot: "Keel", title: "Fix it", brief: "Fix the thing that is broken." }] });
    await r.e.call("bots.plan.start", { id: r.e.store.botPlans[0].id });
    await hungThrice(r.e, r.cove.threadId);
    assert.equal(stuckRows(r.e, r.cove.threadId).length, 1);
    assert.equal(r.f.texts.filter((x) => /come back/.test(x.text)).length, 1);
    assert.ok(resultsIn(r.e, r.cove.threadId).every((x) => x.kind === "result" && x.heard));
  } finally {
    r.f.restore();
  }
});

for (const [when, stuck] of [
  ["as it hears an answer", (who: string, text: string) => who === "Keel" && ANSWERED.test(text)],
  ["as it hears the work it started to answer", (who: string, text: string) => who === "Keel" && /come back/.test(text)],
  ["as it answers", (who: string, text: string) => who === "Keel" && WROTE.test(text)],
] as const)
  test(`A bot that hangs ${when} drops the message it owed, once, and the bot that wrote hears why`, async () => {
    let hung = 0;
    const r = await rig(async ({ who, text, sink, signal, call, e }) => {
      if (stuck(who, text)) return (hung++, hang(signal));
      if (who === "Cove" && text.startsWith("Ask")) await call("bot_message", { to: "Keel", message: "Is it green?" });
      if (who === "Keel" && WROTE.test(text)) {
        if (/hears an/.test(when)) await call("bot_message", { to: "Gull", message: "Is it green?" });
        else await call("bot_work", { id: "look", title: "Look", brief: "Look whether it is green.", project: e.store.projects.find((x) => !x.kind)!.id });
      }
      sink.text("Yes.");
    });
    try {
      await write(r.e, r.cove, "Ask Keel");
      await until(() => hung === 1, "Keel to hang");
      await hungThrice(r.e, r.keel.threadId);
      await until(() => Boolean(asks(r.e)[0].heard) && !r.e.runtime.isRunning(r.cove.threadId), "Cove to hear");
      assert.deepEqual([asks(r.e)[0].state, asks(r.e)[0].why], ["dropped", "Keel made no progress and was stopped"]);
      assert.equal(stuckRows(r.e, r.keel.threadId).length, 1);
      assert.equal(hung, 1, "it isn't given again");
    } finally {
      r.f.restore();
    }
  });

test("An answer whose turn was stopped as stuck just before the engine went is heard after the restart too, not given again", async () => {
  const r = await rig(async ({ who, text, sink, signal, call }) => {
    if (ANSWERED.test(text)) return hang(signal);
    if (who === "Cove") await call("bot_message", { to: "Keel", message: "Are the tests green?" });
    sink.text("OK.");
  });
  let e: Engine | undefined;
  try {
    r.e.store.setSettings({ continueAfterRestart: false });
    await write(r.e, r.cove, "Ask Keel");
    await until(() => asks(r.e)[0]?.hearing === true, "Cove to hear");
    // Its row is there, and the engine goes before the turn has wound down.
    const chat = r.e.store.thread(r.cove.threadId);
    r.e.store.putItem(chat.id, { kind: "botstuck", id: "it_stuck", turn: chat.turns, at: Date.now(), threadId: chat.id, tool: "Claude Code", quietMs: 8 * MIN });
    e = again(r);
    const n = r.f.texts.length;
    e.runtime.continueAfterRestart();
    e.bots.start();
    await tick(120);
    assert.deepEqual([asks(e)[0].heard, asks(e)[0].hearing], [true, undefined]);
    assert.equal(r.f.texts.length, n, "no turn starts for it");
  } finally {
    e?.bots.wakes.stop();
    r.f.restore();
  }
});
