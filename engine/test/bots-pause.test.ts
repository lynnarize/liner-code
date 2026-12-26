/*
  Pause all bots (bot-pause.ts): one press stops every bot's running turn where it is, not as an error, and holds routines, checks,
  waits and work in line; the person's own sessions and what a bot asked them stay; it is kept on disk, so a restart changes
  nothing; Resume carries on what was cut and gives each routine one run at most for all it missed. Claude Code is faked.
  Run with `node --test engine/test/bots-pause.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Bot, BotsPause } from "../../contracts/src/index.ts";
import { anyBots } from "../../ui/src/app/bots/server-page.ts";
import { createApi } from "../src/api.ts";
import { BotPause, PAUSED_AFTER } from "../src/bot-pause.ts";
import { ServerMode } from "../src/server-mode.ts";
import { addProject, boot, fake, Gates, makeBot, repo, resultsIn, tick, until, within, type Engine } from "./bots-stand-in.ts";
import { addRoutine, HOUR, rig, routineOf, runsOf, WEDNESDAY } from "./bots-wakes-rig.ts";

const pause = (e: Engine) => e.call<BotsPause | null>("bots.pauseAll", { on: true });
const resume = (e: Engine) => e.call<null>("bots.pauseAll", { on: false });
/** A turn that goes on until it is stopped or the test lets it end. */
const held = (gates: Gates) => async (signal: AbortSignal) => {
  await gates.wait(signal);
};
const work = (e: Engine, botId: string, project: string, id = "tidy") => e.bots.call(e.store.bot(botId).threadId, "bot_work", { id, title: `The ${id} work`, brief: "Tidy the folder and say what changed.", project });
const lastTurn = (e: Engine, id: string) => {
  const x = e.store.timeline(id).findLast((i) => i.kind === "turn");
  return x?.kind === "turn" ? x.status : undefined;
};

test("Pause all stops a bot's running chat and work where they are, without an error or an end, and Resume carries both on", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  try {
    e.bots.pause.gapMs = 5;
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await work(e, bot.id, p.id);
    await until(() => f.texts.length === 1, "the work's turn");
    void e.call("thread.send", { id: bot.threadId, text: "How is it going?" });
    await until(() => f.texts.length === 2, "the chat's turn");
    const task = () => e.store.botTasks[0];
    const s = await pause(e);
    assert.deepEqual(s?.stopped, [bot.id]);
    await until(() => !e.runtime.isRunning(bot.threadId) && !e.runtime.isRunning(task().threadId!), "both turns to stop");
    for (const id of [bot.threadId, task().threadId!]) {
      assert.equal(lastTurn(e, id), "stopped");
      assert.notEqual(e.store.thread(id).status, "error");
      assert.ok(!e.store.timeline(id).some((x) => x.kind === "error" || (x.kind === "notice" && x.text === "You stopped this turn.")), "nothing says it failed or that the person stopped this one");
    }
    assert.equal(task().state, "working", "its work hasn't ended");
    assert.equal(task().held, true);
    assert.equal(resultsIn(e, bot.threadId).length, 0);
    await tick(40);
    assert.equal(f.texts.length, 2, "nothing goes while paused");
    assert.ok(!e.store.thread(bot.threadId).unread, "a turn the person's own press ended is no news");
    await resume(e);
    await until(() => f.texts.length === 4, "both go on");
    assert.match(f.texts[2].text + f.texts[3].text, /the person paused all bots while you worked/);
    assert.equal(e.store.timeline(bot.threadId).filter((x) => x.kind === "user").length, 1, "carrying on is no message of the person's");
    for (let i = 0; i < 6; i++) gates.open();
    await until(() => task().state === "done", "the work to end");
    assert.equal(task().held, undefined);
  } finally {
    f.restore();
  }
});

test("The person's own session goes on through Pause all, and so does their message to a paused bot, for that turn", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  try {
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    const mine = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5" });
    void e.call("thread.send", { id: mine.id, text: "Look at a.txt" });
    await until(() => f.texts.length === 1, "my turn");
    await pause(e);
    await tick(30);
    assert.ok(e.runtime.isRunning(mine.id), "the person's session is never touched");
    void e.call("thread.send", { id: bot.threadId, text: "Are you there?" });
    await until(() => f.texts.length === 2, "the bot answers the person");
    // The work it starts in that turn waits: only the person's words woke it.
    await work(e, bot.id, p.id);
    assert.equal(e.store.botTasks[0].state, "line");
    assert.equal(e.store.botTasks[0].after, PAUSED_AFTER);
    gates.open();
    gates.open();
    await until(() => !e.runtime.isRunning(bot.threadId) && !e.runtime.isRunning(mine.id), "both to end");
    assert.equal(lastTurn(e, mine.id), "done");
    assert.equal(lastTurn(e, bot.threadId), "done");
    await tick(30);
    assert.equal(e.store.botTasks[0].state, "line", "its work still waits for Resume");
    gates.open();
    await resume(e);
    await until(() => e.store.botTasks[0].state !== "line", "the work to start");
  } finally {
    gates.open();
    f.restore();
  }
});

test("A turn that waits on the person's answer keeps its question through Pause all", async () => {
  const f = fake(async (_t, sink) => {
    const a = await sink.approve({ tool: "Bash", title: "Push it", risk: "high", fields: [{ label: "Command", value: "git push --force" }] } as never, new AbortController().signal);
    sink.text(a.allow ? "Pushed." : "Left it.");
  });
  const e = boot();
  try {
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await work(e, bot.id, p.id);
    const asking = () => e.store.botTasks[0]?.threadId && e.store.timeline(e.store.botTasks[0].threadId).find((x) => x.kind === "approval" && x.state === "asking");
    await until(() => Boolean(asking()), "it to ask");
    await pause(e);
    await tick(40);
    assert.ok(asking(), "the ask is still the person's to answer");
    assert.ok(e.runtime.isRunning(e.store.botTasks[0].threadId!));
  } finally {
    f.restore();
  }
});

test("Pause all is kept over a restart: nothing of a bot goes until Resume, which then finishes the work once", async () => {
  const gates = new Gates();
  let f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  const p = await addProject(e, await repo());
  const bot = await makeBot(e);
  await work(e, bot.id, p.id);
  await until(() => f.texts.length === 1, "the work's turn");
  await pause(e);
  await until(() => !e.runtime.isRunning(e.store.botTasks[0].threadId!), "it to stop");
  e.store.flush();
  await within(e.runtime.shutdown(), "the engine to stop");
  f.restore();
  f = fake((_t, sink) => sink.text("Done now."));
  const e2 = boot(e.home);
  try {
    assert.ok(e2.bots.pause.on, "still paused");
    e2.runtime.continueAfterRestart();
    e2.bots.start();
    await tick(60);
    assert.equal(f.texts.length, 0, "nothing went by itself");
    assert.equal(e2.store.botTasks[0].state, "working");
    await resume(e2);
    assert.equal(existsSync(join(e.home, "bots-paused.json")), false);
    await until(() => e2.store.botTasks[0].state === "done", "the work to end");
    assert.equal(resultsIn(e2, bot.threadId).length, 1);
  } finally {
    e2.bots.wakes.stop();
    f.restore();
  }
});

test("Routines and checks hold while paused, and Resume gives a routine one run for all the times it missed", async () => {
  const r = await rig((_t, sink) => sink.text("Morning."));
  try {
    r.e.bots.pause.gapMs = 5;
    let checks = 0;
    r.e.bots.wakes.run = async () => (checks++, { code: 0, stdout: "", stderr: "" });
    const every = await addRoutine(r.e, r.bot.id, { when: { kind: "every", minutes: 60 } });
    const skips = await addRoutine(r.e, r.bot.id, { title: "Skips", when: { kind: "every", minutes: 60 }, missed: "skip" });
    await addRoutine(r.e, r.bot.id, { title: "Watch", when: { kind: "check", command: ["true"], minutes: 15 } });
    await pause(r.e);
    for (let h = 1; h <= 5; h++) {
      r.clock.now = WEDNESDAY + h * HOUR + 1000;
      await r.e.bots.wakes.tick(r.clock.now);
    }
    assert.equal(r.f.texts.length, 0);
    assert.equal(checks, 0);
    await assert.rejects(r.e.call("bots.runRoutine", { id: every.id }), /All bots are paused/);
    await resume(r.e);
    await until(() => runsOf(r.e, every.id).at(-1)?.state === "posted", "the one run");
    const runs = runsOf(r.e, every.id);
    assert.equal(runs.length, 1, "five missed times are one run");
    assert.equal(runs[0].joined, 5);
    assert.equal(runsOf(r.e, skips.id)[0].state, "skipped");
    assert.match(runsOf(r.e, skips.id)[0].note ?? "", /while all bots were paused/);
    assert.ok(routineOf(r.e, every.id).nextAt! > r.clock.now, "its rhythm goes on from here");
  } finally {
    r.f.restore();
  }
});

test("A routine's run that Pause all cuts is due again and goes on with Resume, and doesn't count as a failure", async () => {
  const gates = new Gates();
  const r = await rig(async (_t, sink, signal) => (await gates.wait(signal), sink.text("Morning.")));
  try {
    r.e.bots.pause.gapMs = 5;
    const rt = await addRoutine(r.e, r.bot.id);
    await r.e.call("bots.runRoutine", { id: rt.id });
    await until(() => r.f.texts.length === 1, "its turn");
    await pause(r.e);
    await until(() => runsOf(r.e, rt.id)[0].state === "due", "the run to be due again");
    await tick(40);
    assert.equal(r.f.texts.length, 1);
    gates.open();
    gates.open();
    await resume(r.e);
    await until(() => runsOf(r.e, rt.id)[0].state === "posted", "it to post");
    assert.equal(runsOf(r.e, rt.id).length, 1);
    assert.deepEqual(routineOf(r.e, rt.id).failures, []);
    assert.equal(r.f.texts.length, 2, "one turn went on, not two");
  } finally {
    r.f.restore();
  }
});

test("Resume lets the bots go one after another, not all in one moment", async () => {
  const f = fake((_t, sink) => sink.text("Done."));
  const e = boot();
  try {
    e.bots.pause.gapMs = 60_000;
    const p = await addProject(e, await repo());
    const a = await makeBot(e, { name: "Keel" });
    const b = await makeBot(e, { name: "Pilot" });
    await pause(e);
    await work(e, a.id, p.id, "one");
    await work(e, b.id, p.id, "two");
    await resume(e);
    await until(() => e.store.botTasks.find((t) => t.botId === a.id)?.state === "done", "the first bot's work");
    assert.equal(e.store.botTasks.find((t) => t.botId === b.id)?.state, "line", "the second waits its turn");
    assert.ok(e.bots.pause.holds(b.id));
    assert.ok(!e.bots.pause.on);
  } finally {
    f.restore();
  }
});

test("Quitting between Resume and the last bot's turn to go loses nothing: the next start finishes it, and the file goes with the last", async () => {
  const gates = new Gates();
  let f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  const p = await addProject(e, await repo());
  const a = await makeBot(e, { name: "Keel" });
  const b = await makeBot(e, { name: "Pilot" });
  await work(e, a.id, p.id, "one");
  await work(e, b.id, p.id, "two");
  await until(() => f.texts.length === 2, "both at work");
  await pause(e);
  await until(() => e.store.botTasks.every((t) => !e.runtime.isRunning(t.threadId!)), "both to stop");
  await resume(e);
  await until(() => f.texts.length === 3, "the first to go on");
  assert.ok(existsSync(join(e.home, "bots-paused.json")), "what is left is still on disk");
  assert.equal(e.bots.pause.state, undefined, "but the app hears they run");
  e.store.flush();
  await within(e.runtime.shutdown(), "the engine to stop");
  f.restore();
  f = fake((_t, sink) => sink.text("Done now."));
  const e2 = boot(e.home);
  e2.bots.pause.gapMs = 5;
  try {
    e2.runtime.continueAfterRestart();
    e2.bots.start();
    await until(() => e2.store.botTasks.every((t) => t.state === "done" && !t.held), "both to end");
    await until(() => !existsSync(join(e.home, "bots-paused.json")), "the file to go");
    assert.equal(resultsIn(e2, b.threadId).length, 1);
  } finally {
    e2.bots.wakes.stop();
    f.restore();
  }
});

test("A bot whose turn to go again comes as Liner Code quits, or as its server waits to restart, keeps its part for the next start", async () => {
  for (const down of ["quits", "drains"]) {
    const gates = new Gates();
    let f = fake(async (_t, _sink, signal) => void (await held(gates)(signal)));
    const e = boot();
    const p = await addProject(e, await repo());
    const a = await makeBot(e, { name: "Keel" });
    const b = await makeBot(e, { name: "Pilot" });
    await work(e, a.id, p.id, "one");
    await work(e, b.id, p.id, "two");
    await until(() => f.texts.length === 2, "both at work");
    await pause(e);
    await until(() => e.store.botTasks.every((t) => !e.runtime.isRunning(t.threadId!)), "both to stop");
    e.bots.pause.gapMs = 40;
    await resume(e);
    // Its tools take a while to end, and the second bot's turn comes meanwhile.
    if (down === "drains") (e.bots.draining = true), (e.runtime.draining = "Restarting.");
    else void e.runtime.shutdown();
    await tick(120);
    const second = () => e.store.botTasks.find((t) => t.botId === b.id)!;
    assert.deepEqual([second().state, second().held], ["working", true], down);
    e.store.flush();
    await within(e.runtime.shutdown(), "the engine to stop");
    f.restore();
    f = fake((_t, sink) => sink.text("Done now."));
    const e2 = boot(e.home);
    e2.bots.pause.gapMs = 5;
    try {
      e2.runtime.continueAfterRestart();
      e2.bots.start();
      await until(() => e2.store.botTasks.every((t) => t.state === "done" && !t.held), `both end where it ${down}`);
      await until(() => !existsSync(join(e.home, "bots-paused.json")), "the file to go");
    } finally {
      e2.bots.wakes.stop();
      f.restore();
    }
  }
});

test("Paused again before every bot had gone on, the last pause's work is this one's too, also after a quit", async () => {
  const gates = new Gates();
  let f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  const p = await addProject(e, await repo());
  const a = await makeBot(e, { name: "Keel" });
  const b = await makeBot(e, { name: "Pilot" });
  await work(e, a.id, p.id, "one");
  await work(e, b.id, p.id, "two");
  await until(() => f.texts.length === 2, "both at work");
  await pause(e);
  await until(() => e.store.botTasks.every((t) => !e.runtime.isRunning(t.threadId!)), "both to stop");
  await resume(e);
  await pause(e);
  e.store.flush();
  await within(e.runtime.shutdown(), "the engine to stop");
  f.restore();
  f = fake((_t, sink) => sink.text("Done now."));
  const e2 = boot(e.home);
  e2.bots.pause.gapMs = 5;
  try {
    e2.bots.start();
    await tick(40);
    assert.ok(e2.bots.pause.on);
    await resume(e2);
    await until(() => e2.store.botTasks.every((t) => t.state === "done"), "both to end");
  } finally {
    e2.bots.wakes.stop();
    f.restore();
  }
});

test("A bot the person paused on its own stays paused through Resume all, and goes on from where it was once they turn it on", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => (await held(gates)(signal), sink.text("Done.")));
  const e = boot();
  try {
    e.bots.pause.gapMs = 5;
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await work(e, bot.id, p.id);
    void e.call("thread.send", { id: bot.threadId, text: "Hello there" });
    await until(() => f.texts.length === 2, "its chat and its work");
    await pause(e);
    await until(() => !e.runtime.isRunning(bot.threadId) && !e.runtime.isRunning(e.store.botTasks[0].threadId!), "both to stop");
    await e.call("bots.update", { id: bot.id, paused: true });
    await resume(e);
    await tick(80);
    assert.equal(f.texts.length, 2, "nothing of it goes");
    assert.equal(e.store.botTasks[0].held, true);
    await e.call("bots.update", { id: bot.id, paused: false });
    await until(() => f.texts.length === 4, "both to go on");
    for (let i = 0; i < 6; i++) gates.open();
    await until(() => e.store.botTasks[0].state === "done", "the work to end");
  } finally {
    f.restore();
  }
});

test("Agents a bot's work left at work after its turn stop with Pause all, count its bot as stopped, and the work goes on with Resume", async () => {
  let n = 0;
  const f = fake((_t, sink) => {
    if (n++) return sink.text("Done.");
    sink.tool({ key: "a", tool: "Agent", toolKind: "task", title: "Look", status: "done", agent: { name: "Explore", task: "Look", taskId: "t1", background: true, state: "running" } as never } as never);
    sink.text("Waiting for it.");
  });
  const e = boot();
  try {
    e.bots.pause.gapMs = 5;
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await work(e, bot.id, p.id);
    const id = () => e.store.botTasks[0].threadId!;
    await until(() => f.texts.length === 1 && !e.runtime.isRunning(id()) && Boolean(e.store.thread(id()).agentsAtWork), "its agent left at work");
    const s = await pause(e);
    assert.deepEqual(s?.stopped, [bot.id]);
    await until(() => !e.store.thread(id()).agentsAtWork, "the agent to stop");
    assert.equal(e.store.botTasks[0].state, "working");
    await resume(e);
    await until(() => e.store.botTasks[0].state === "done", "the work to go on and end");
    assert.match(f.texts[1].text, /the person paused all bots/);
  } finally {
    f.restore();
  }
});

test("A server that misses Pause all or Resume is named, kept, and told again until it hears", async () => {
  const f = fake();
  const e = boot();
  try {
    const bot = await makeBot(e);
    e.store.putBot({ ...e.store.bot(bot.id), lives: { on: "srv", name: "harbor", state: "gone", moveId: "m", at: 1 } });
    let there = false;
    const heard: boolean[] = [];
    e.bots.pause.tellServer = async (_id, on) => {
      if (!there) throw new Error("not connected");
      heard.push(on);
    };
    assert.deepEqual((await pause(e))?.elsewhere, ["harbor"]);
    await assert.rejects(resume(e), /harbor didn't answer, so bots there are still paused: Liner tells it to resume as soon as it can be reached/);
    assert.ok(!e.bots.pause.on, "the bots here go on");
    assert.ok(new BotPause(e.bots, e.store, e.runtime).state === undefined && existsSync(join(e.home, "bots-paused.json")), "kept over a restart, and not as paused");
    await e.bots.pause.retell();
    there = true;
    await e.bots.pause.retell();
    assert.deepEqual(heard, [false]);
    assert.equal(existsSync(join(e.home, "bots-paused.json")), false);
  } finally {
    f.restore();
  }
});

test("Pause all reaches bots that were made on a server, which this Mac has no record of, and Resume lets every server go that heard it", async () => {
  const f = fake();
  const e = boot();
  try {
    const link: Record<string, string> = { s_1: "connected", s_2: "offline", s_3: "connected" };
    const has: Record<string, unknown[]> = { s_1: [{ id: "b_there", name: "Gull", now: "working", groupIds: [] }], s_2: [], s_3: [] };
    const heard: string[] = [];
    const servers = {
      has: () => true,
      list: () => ({ servers: [["s_1", "harbor"], ["s_2", "attic"], ["s_3", "loft"]].map(([id, name]) => ({ id, name, bots: has[id] })), links: Object.fromEntries(Object.entries(link).map(([id, state]) => [id, { state }])) }),
      rpcVia: async (id: string, method: string, p: { on: boolean }) => {
        if (link[id] !== "connected") throw new Error("can't be reached");
        heard.push(`${id} ${method} ${p.on}`);
        return null;
      },
    };
    const api = createApi(e.store, e.runtime, e.env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots: e.bots, servers } as never);
    const press = (on: boolean) => api.call("bots.pauseAll", { on }) as Promise<BotsPause | null>;
    const paused = await press(true);
    assert.deepEqual(heard.sort(), ["s_1 bots.pauseAll true", "s_3 bots.pauseAll true"], "the one with a bot, and the one that may have one by now");
    assert.equal(paused?.elsewhere, undefined, "one out of reach that never had a bot isn't named");
    // Its bot was deleted there meanwhile, and the empty one went out of reach: both were told to pause, so both hear Resume.
    heard.length = 0;
    has.s_1 = [];
    link.s_3 = "offline";
    await assert.rejects(press(false), /loft didn't answer, so bots there are still paused/);
    assert.deepEqual(heard, ["s_1 bots.pauseAll false"]);
    link.s_3 = "connected";
    await e.bots.pause.retell();
    assert.deepEqual(heard, ["s_1 bots.pauseAll false", "s_3 bots.pauseAll false"]);
    // Out of reach with a bot made there, it is named.
    has.s_2 = [{ id: "b_other", name: "Tern", now: "idle", groupIds: [] }];
    assert.deepEqual((await press(true))?.elsewhere, ["attic"]);
  } finally {
    f.restore();
  }
});

test("A server that hadn't answered Resume yet as Liner Code quit is told it by the next one", async () => {
  const f = fake();
  const e = boot();
  try {
    let hangs = false;
    const heard: boolean[] = [];
    const servers = {
      has: () => true,
      list: () => ({ servers: [{ id: "s_1", name: "harbor", bots: [{ id: "b_there", name: "Gull", now: "idle", groupIds: [] }] }], links: { s_1: { state: "connected" } } }),
      rpcVia: (_id: string, _method: string, p: { on: boolean }) => (hangs ? new Promise(() => {}) : (heard.push(p.on), Promise.resolve(null))),
    };
    const api = createApi(e.store, e.runtime, e.env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots: e.bots, servers } as never);
    await api.call("bots.pauseAll", { on: true });
    hangs = true;
    void Promise.resolve(api.call("bots.pauseAll", { on: false })).catch(() => {});
    await tick(60);
    assert.equal(e.bots.pause.on, false);
    // What the next engine finds on disk.
    const next = new BotPause(e.bots, e.store, e.runtime);
    next.tellServer = async (_id, on) => void heard.push(on);
    assert.equal(next.state, undefined, "nothing here is paused");
    await next.retell();
    assert.deepEqual(heard, [true, false]);
    assert.ok(!existsSync(join(e.home, "bots-paused.json")), "and nothing of the pause is left");
  } finally {
    f.restore();
  }
});

test("A server that hadn't answered Pause all as Liner Code quit is told it once more by the next one, and named only when it doesn't answer that either", async () => {
  for (const answers of [true, false]) {
    const f = fake();
    const e = boot();
    try {
      let hangs = true;
      const heard: string[] = [];
      const servers = {
        has: () => true,
        list: () => ({ servers: [["s_1", "harbor"], ["s_2", "attic"]].map(([id, name]) => ({ id, name, bots: [{ id: `b_${id}`, name: "Gull", now: "idle", groupIds: [] }] })), links: { s_1: { state: "connected" }, s_2: { state: "connected" } } }),
        rpcVia: (id: string, _method: string, p: { on: boolean }) => (hangs && id === "s_1" ? new Promise(() => {}) : (heard.push(`${id} ${p.on}`), Promise.resolve(null))),
      };
      const api = createApi(e.store, e.runtime, e.env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots: e.bots, servers } as never);
      void Promise.resolve(api.call("bots.pauseAll", { on: true })).catch(() => {});
      await tick(60);
      assert.deepEqual(heard, ["s_2 true"]);
      assert.equal(e.bots.pause.state?.elsewhere, undefined, "one still being asked isn't named");
      // What each engine after it finds on disk.
      const next = async (there: boolean) => {
        heard.length = 0;
        const p = new BotPause(e.bots, e.store, e.runtime);
        p.askedMs = 5;
        p.tellServer = async (id, on) => {
          heard.push(`${id} ${on}`);
          if (!there) throw new Error("not connected");
        };
        p.started();
        const named = p.state?.elsewhere;
        await tick(40);
        return { heard: [...heard], named, after: p.state?.elsewhere };
      };
      hangs = false;
      assert.deepEqual(await next(answers), { heard: ["s_1 true"], named: undefined, after: answers ? undefined : ["harbor"] }, "only the one that never answered is told");
      // It answered: no start after this one says anything to it. It didn't: it is owed like any other, and told again every while.
      assert.deepEqual((await next(true)).heard, []);
      if (answers) continue;
      const p = new BotPause(e.bots, e.store, e.runtime);
      p.tellServer = async (id, on) => void heard.push(`${id} ${on}`);
      await p.retell();
      assert.deepEqual([heard, p.state?.elsewhere], [["s_1 true"], undefined]);
    } finally {
      f.restore();
    }
  }
});

test("A server out of reach that never heard Resume still hears it when all bots were paused and resumed once more meanwhile", async () => {
  const f = fake();
  const e = boot();
  try {
    let state = "connected";
    let paused = false;
    const servers = {
      has: () => true,
      list: () => ({ servers: [{ id: "s_1", name: "loft", bots: [] }], links: { s_1: { state } } }),
      rpcVia: async (_id: string, _method: string, p: { on: boolean }) => {
        if (state !== "connected") throw new Error("can't be reached");
        paused = p.on;
      },
    };
    const api = createApi(e.store, e.runtime, e.env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {}, bots: e.bots, servers } as never);
    const press = async (on: boolean) => void (await api.call("bots.pauseAll", { on }));
    await press(true);
    assert.equal(paused, true);
    state = "offline";
    await assert.rejects(press(false), /loft didn't answer/);
    await press(true);
    await assert.rejects(press(false), /loft didn't answer/, "it is still paused there, so it is said again");
    state = "connected";
    await e.bots.pause.retell();
    assert.equal(paused, false);
    assert.ok(!existsSync(join(e.home, "bots-paused.json")));
  } finally {
    f.restore();
  }
});

test("On a server where all bots are paused, a bot at rest is listed as paused", async () => {
  const f = fake();
  const e = boot();
  try {
    await makeBot(e, { name: "Pilot" });
    const s = new ServerMode({ store: e.store, runtime: e.runtime, bots: e.bots, env: e.env, version: "1.0.0", quit: () => {} });
    assert.equal(s.botsNow()[0].now, "idle");
    await pause(e);
    assert.equal(s.botsNow()[0].now, "paused");
    await resume(e);
    assert.equal(s.botsNow()[0].now, "idle");
  } finally {
    f.restore();
  }
});

test("Pause all bots is offered and pressed with every bot on a server", () => {
  const none = { bots: [], servers: [], serverBots: {} };
  assert.equal(anyBots(none), false);
  assert.equal(anyBots({ ...none, bots: [{ retired: 1 }] }), false);
  assert.equal(anyBots({ ...none, bots: [{}] }), true);
  const servers = [{ id: "s_1", bots: [{ id: "b" }] as never }];
  assert.equal(anyBots({ ...none, servers }), true, "as last kept, while the server hasn't answered yet");
  assert.equal(anyBots({ ...none, servers, serverBots: { s_1: [] } }), false, "its newest list says there is none");
  assert.equal(anyBots({ ...none, servers: [{ id: "s_1" }], serverBots: { s_1: [{}] } }), true);
  const src = readFileSync(join(import.meta.dirname, "..", "..", "ui", "src", "app", "bots", "pause-all.ts"), "utf8");
  assert.match(src, /if \(!anyBots\(s\) && !s\.botsPause\) return/, "the shortcut and Search");
  assert.match(src, /const any = useEngine\(anyBots\);/, "the menu's entry");
});

test("A bot made with no job while all are paused doesn't speak by itself after Resume, and waits for Wake it up", async () => {
  const f = fake((_t, sink) => sink.text("What should I look after?"));
  const e = boot();
  try {
    e.bots.pause.gapMs = 5;
    await pause(e);
    const bot = await e.call<Bot>("bots.create", { name: "Keel", face: { shape: "round", tint: "teal" }, agent: "@claude:claude-opus-5-5" });
    await assert.rejects(e.call("bots.hello", { id: bot.id }), /All bots are paused/);
    await resume(e);
    await tick(80);
    assert.equal(f.texts.length, 0, "a hello costs plan usage, so only the person starts it");
    assert.equal(e.store.timeline(bot.threadId).length, 0, "its chat is as new, which offers Wake it up");
    await e.call("bots.hello", { id: bot.id });
    await until(() => f.texts.length === 1, "its hello");
  } finally {
    f.restore();
  }
});

test("Checks whose time passed while paused look one after another after Resume, not all in one moment", async () => {
  const r = await rig();
  try {
    r.e.bots.pause.gapMs = 5;
    let checks = 0;
    r.e.bots.wakes.run = async () => (checks++, { code: 0, stdout: "", stderr: "" });
    for (const title of ["a", "b", "c"]) await addRoutine(r.e, r.bot.id, { title, when: { kind: "check", command: [title], minutes: 15 } });
    await pause(r.e);
    r.clock.now += HOUR;
    await resume(r.e);
    await r.e.bots.wakes.tick(r.clock.now);
    assert.equal(checks, 1);
    await r.e.bots.wakes.tick(r.clock.now + 30_000);
    assert.equal(checks, 2);
    await r.e.bots.wakes.tick(r.clock.now + 60_000);
    assert.equal(checks, 3);
  } finally {
    r.f.restore();
  }
});

test("What you wrote during a run that Pause all cut waits while all are paused, and goes with Resume before the run is given again, also after a restart", async () => {
  for (const restarts of [false, true]) {
    let n = 0;
    const r = await rig(async (text, sink, signal) => {
      if (!/your routine “/.test(text) || n++) return sink.text("Fine.");
      await new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));
    });
    let e = r.e;
    try {
      const rt = await addRoutine(e, r.bot.id);
      e.store.putRoutine({ ...routineOf(e, rt.id), nextAt: r.clock.now - 1000 });
      await e.bots.wakes.tick(r.clock.now);
      await until(() => n === 1, "the run's turn");
      await e.call("thread.send", { id: r.bot.threadId, text: "And me?" });
      await pause(e);
      await until(() => !e.runtime.isRunning(r.bot.threadId), "the run to stop");
      await tick(60);
      assert.equal(e.store.thread(r.bot.threadId).queue?.length, 1, "it waits with everything else");
      if (restarts) {
        e.store.flush();
        e = boot(e.home);
        e.bots.wakes.now = () => r.clock.now;
        e.runtime.continueAfterRestart();
        e.bots.start();
        await tick(60);
        assert.equal(e.store.thread(r.bot.threadId).queue?.length, 1, "and still does after a restart");
      }
      e.bots.pause.gapMs = 5;
      await resume(e);
      await until(() => runsOf(e, rt.id).at(-1)!.state === "posted", "the run given again");
      assert.deepEqual(r.f.texts.map((x) => (/And me/.test(x.text) ? "you" : "run")), ["run", "you", "run"]);
      assert.ok(!existsSync(join(e.home, "bots-paused.json")), "nothing of the pause is left");
    } finally {
      e.bots.wakes.stop();
      r.f.restore();
    }
  }
});

for (const what of ["a message of yours", "a routine's run"] as const)
  test(`Your own Stop just before Pause all still holds after Resume: a turn for ${what} stays stopped, and what you wrote meanwhile stays in its box`, async () => {
    let n = 0;
    const r = await rig(async (_text, sink, signal) => {
      if (n++) return sink.text("Fine.");
      sink.text("On it.");
      // A tool that takes a moment to wind down, so all bots are paused before the stopped turn has ended.
      await new Promise<void>((done) => signal.addEventListener("abort", () => setTimeout(done, 150), { once: true }));
    });
    const { e, bot } = r;
    try {
      if (what === "a routine's run") {
        const rt = await addRoutine(e, bot.id);
        e.store.putRoutine({ ...routineOf(e, rt.id), nextAt: r.clock.now - 1000 });
        await e.bots.wakes.tick(r.clock.now);
      } else await e.call("thread.send", { id: bot.threadId, text: "Do the big thing" });
      await until(() => n === 1, "the turn");
      await e.call("thread.send", { id: bot.threadId, text: "And me?" });
      await e.call("thread.stop", { id: bot.threadId });
      await pause(e);
      await until(() => !e.runtime.isRunning(bot.threadId), "the turn to stop");
      await tick(30);
      e.bots.pause.gapMs = 5;
      await resume(e);
      await tick(80);
      assert.equal(n, 1, "nothing went on by itself");
      assert.deepEqual(e.store.thread(bot.threadId).queue?.map((q) => q.text), ["And me?"]);
    } finally {
      e.bots.wakes.stop();
      r.f.restore();
    }
  });

test("After Resume, work in line for a bot paused on its own no longer says that it waits for all bots to be resumed", async () => {
  const f = fake();
  const e = boot();
  try {
    e.bots.pause.gapMs = 5;
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await e.call("bots.update", { id: bot.id, paused: true });
    await work(e, bot.id, p.id);
    await pause(e);
    assert.equal(e.store.botTasks[0].after, PAUSED_AFTER);
    await resume(e);
    await tick(60);
    assert.deepEqual([e.store.botTasks[0].state, e.store.botTasks[0].after], ["line", undefined]);
  } finally {
    f.restore();
  }
});

test("A routine's run that Pause all cut after it had begun goes on with Resume, also where Liner Code went before that turn's end was seen to", async () => {
  const f = fake(async (text, sink, signal) => {
    sink.session("sess-1");
    if (/was cut before it ended/.test(text)) return sink.text("The rest.");
    sink.tool({ key: "k1", tool: "Read", toolKind: "read", title: "Read a.txt", status: "done" });
    // Its tool takes no notice of the stop.
    await new Promise<void>((done) => signal.addEventListener("abort", () => setTimeout(done, 2000), { once: true }));
  });
  let next: Engine | undefined;
  try {
    const e = boot();
    const bot = await makeBot(e);
    const r = await addRoutine(e, bot.id, { what: "Count the tomatoes." });
    e.store.putRoutine({ ...routineOf(e, r.id), nextAt: Date.now() - 1000 });
    await e.bots.wakes.tick();
    await until(() => e.store.timeline(bot.threadId).some((x) => x.kind === "tool"), "it began");
    void pause(e);
    e.store.flush();
    next = boot(e.home);
    next.bots.pause.gapMs = 5;
    next.runtime.continueAfterRestart();
    next.bots.start();
    assert.deepEqual([runsOf(next, r.id)[0].state, runsOf(next, r.id)[0].note], ["due", "Held while all bots are paused."]);
    await tick(40);
    assert.equal(f.texts.length, 1, "nothing goes while paused");
    await resume(next);
    await until(() => runsOf(next!, r.id)[0].state === "posted", "it goes on");
    assert.equal(f.texts.length, 2);
    assert.match(f.texts[1].text, /was cut before it ended/);
  } finally {
    next?.bots.wakes.stop();
    f.restore();
  }
});

test("What you wrote to a bot while all are paused is answered with Resume, once, where Liner Code restarted before the answer, and what waited behind it goes after it", async () => {
  const gates = new Gates();
  let f = fake(async (_t, _sink, signal) => void (await held(gates)(signal)));
  const e = boot();
  const bot = await makeBot(e);
  await pause(e);
  void e.call("thread.send", { id: bot.threadId, text: "Is the shop open today?" });
  await until(() => f.texts.length === 1, "their message goes to the bot all the same");
  await e.call("thread.send", { id: bot.threadId, text: "And tomorrow?" });
  await within(e.runtime.shutdown(), "the engine to stop");
  e.store.flush();
  f.restore();
  f = fake((_t, sink) => sink.text("Yes."));
  const e2 = boot(e.home);
  try {
    e2.runtime.continueAfterRestart();
    e2.bots.start();
    await tick(60);
    assert.deepEqual([e2.bots.pause.on, f.texts.length], [true, 0], "nothing of a bot goes by itself while all are paused");
    await resume(e2);
    await until(() => f.texts.length === 2 && !e2.runtime.isRunning(bot.threadId), "both are answered");
    assert.match(f.texts[0].text, /Is the shop open today\?/);
    assert.doesNotMatch(f.texts[0].text, /Continue where you left off/);
    assert.match(f.texts[1].text, /And tomorrow\?/);
    assert.equal(e2.store.thread(bot.threadId).queue?.length ?? 0, 0);
    assert.equal(existsSync(join(e.home, "bots-paused.json")), false);
  } finally {
    e2.bots.wakes.stop();
    f.restore();
  }
});

test("A message that Pause all stopped before the bot's tool had it is given again with Resume, and once more where a second pause came before its answer", async () => {
  const f = fake((_t, sink) => sink.text("Yes."));
  const e = boot();
  try {
    const bot = await makeBot(e);
    await e.call("thread.send", { id: bot.threadId, text: "Hello" });
    await until(() => f.texts.length === 1 && !e.runtime.isRunning(bot.threadId), "a first answer, so its session is there and goes on");
    // Its tool takes a while to open, as a real one does.
    const opening = new Gates();
    e.runtime.internetAddress = async () => (await opening.wait(), undefined);
    void e.call("thread.send", { id: bot.threadId, text: "Is the shop open today?" });
    for (const round of [1, 2]) {
      await until(() => e.store.thread(bot.threadId).turns === round + 1, `turn ${round}`);
      await pause(e);
      opening.open();
      await until(() => !e.runtime.isRunning(bot.threadId), "it to stop");
      assert.equal(f.texts.length, 1, "its tool never had the message");
      if (round === 2) e.runtime.internetAddress = async () => undefined;
      await resume(e);
    }
    await until(() => f.texts.length === 2 && !e.runtime.isRunning(bot.threadId), "its answer");
    assert.equal(f.texts[1].text.split("Is the shop open today?").length, 2, "said once, not also as a message Stop kept from it");
    assert.doesNotMatch(f.texts[1].text, /Continue where you left off|<earlier>/);
    assert.equal(e.store.timeline(bot.threadId).filter((x) => x.kind === "user").length, 2, "shown once");
  } finally {
    f.restore();
  }
});

test("A bot's first message that Pause all stopped, and Liner Code restarted, is given to its tool once, not also as the conversation so far", async () => {
  const f = fake((_t, sink) => sink.text("Yes."));
  const e = boot();
  const bot = await makeBot(e);
  const opening = new Gates();
  e.runtime.internetAddress = async () => (await opening.wait(), undefined);
  void e.call("thread.send", { id: bot.threadId, text: "Is the shop open today?" });
  await until(() => e.store.thread(bot.threadId).turns === 1, "its turn");
  await pause(e);
  opening.open();
  await until(() => !e.runtime.isRunning(bot.threadId), "it to stop");
  await within(e.runtime.shutdown(), "the engine to stop");
  e.store.flush();
  const e2 = boot(e.home);
  try {
    e2.runtime.continueAfterRestart();
    e2.bots.start();
    await resume(e2);
    await until(() => f.texts.length === 1 && !e2.runtime.isRunning(bot.threadId), "its answer");
    assert.equal(f.texts[0].text.split("Is the shop open today?").length, 2);
    assert.doesNotMatch(f.texts[0].text, /Continue where you left off|started before this session/);
  } finally {
    e2.bots.wakes.stop();
    f.restore();
  }
});

test("What came back from work is told with Resume where Pause all came before the bot's tool had it, and only once", async () => {
  const f = fake((_t, sink) => sink.text("Done."));
  const e = boot();
  try {
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    await e.call("thread.send", { id: bot.threadId, text: "Hello" });
    await until(() => f.texts.length === 1 && !e.runtime.isRunning(bot.threadId), "its session is there");
    const opening = new Gates();
    e.runtime.internetAddress = async () => (e.store.botTasks.some((x) => x.state === "done") ? await opening.wait() : undefined, undefined);
    await work(e, bot.id, p.id);
    await until(() => resultsIn(e, bot.threadId).length === 1 && e.runtime.isRunning(bot.threadId), "the bot is about to hear of it");
    await pause(e);
    opening.open();
    await until(() => !e.runtime.isRunning(bot.threadId), "it to stop");
    const told = () => f.texts.filter((x) => /a piece of work you started has come back/.test(x.text)).length;
    assert.equal(told(), 0, "its tool never had it");
    e.runtime.internetAddress = async () => undefined;
    await resume(e);
    await until(() => told() === 1 && !e.runtime.isRunning(bot.threadId), "it hears of it now");
    await tick(60);
    assert.deepEqual([told(), f.texts.filter((x) => /Continue where you left off/.test(x.text)).length], [1, 0]);
  } finally {
    f.restore();
  }
});
