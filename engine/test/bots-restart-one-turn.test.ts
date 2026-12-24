/*
  After a restart, one turn of one bot at a time (step 3 review #10): a bot whose own chat, a group chat it leads and its seat were
  all cut mid-turn carries on one of them now, and the rest one after another as it is free again, each with the words and rules
  a carry-on has. A turn that hadn't said or done anything is given what it was given again. Claude Code is faked (bots-stand-in.ts). Run with `node --test engine/test/bots-restart-one-turn.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bot, Item } from "../../contracts/src/index.ts";
import { leftCut, leftUnheard, sendAgain, steersOf } from "../src/again.ts";
import { providers } from "../src/runtime.ts";
import { addRoutine, routineOf, runsOf } from "./bots-wakes-rig.ts";
import { addProject, boot as asApp, bootWithGroups as boot, fake, Gates, makeBot, makeGroup, repo, resultsIn, tick, until, type Engine } from "./bots-stand-in.ts";

const CARRY = /Continue where you left off/;
const CARRIED = "Liner Code stopped while this turn ran, so it carries on where it left off.";

/** Puts a cut turn at the end of a thread, as the store leaves one the engine stopped in. */
function cut(e: Engine, threadId: string) {
  const t = e.store.thread(threadId);
  const turn = t.turns + 1;
  e.store.putItem(threadId, { kind: "turn", id: `it_cut_${threadId}`, turn, at: Date.now(), agent: t.agent, model: "claude:claude-opus-5-5", status: "stopped" });
  // It had begun its work: a turn that had not is given what it was given again (below), and never carries on.
  e.store.putItem(threadId, { kind: "text", id: `it_said_${threadId}`, turn, at: Date.now(), text: "Looking…", streaming: false } as Item);
  e.store.patchThread(threadId, { turns: turn, status: "idle", unread: true });
}

test("A bot cut off in its own chat and in a group chat it leads carries on one of them after a restart, then the other, never both at once", async () => {
  const gates = new Gates();
  let at = 0;
  let most = 0;
  const carried: string[] = [];
  const f = fake(async (text, sink, signal, _cwd, o) => {
    if (!CARRY.test(text)) return sink.text("OK.");
    at++;
    most = Math.max(most, at);
    carried.push(String(o.env.LINER_THREAD ?? Object.entries(o.env).find(([k]) => /THREAD/.test(k))?.[1] ?? ""));
    try {
      await gates.wait(signal);
      sink.text("Carried on.");
    } finally {
      at--;
    }
  });
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const bot = await makeBot(e);
    const g = await makeGroup(e, bot, p.id);
    await until(() => e.store.thread(g.threadId).turns === 1 && !e.runtime.isRunning(g.threadId), "the lead answered the person's first message");
    cut(e, bot.threadId);
    cut(e, g.threadId);
    e.store.flush();
    const again = boot(e.home);
    const went = again.runtime.continueAfterRestart();
    again.bots.start();
    await tick(60);
    const running = [bot.threadId, g.threadId].filter((id) => again.runtime.isRunning(id));
    assert.equal(running.length, 1, "only one of the bot's chats carries on now");
    assert.deepEqual(running, [bot.threadId], "its own chat first");
    assert.deepEqual(went, [bot.threadId]);
    assert.ok(!again.store.timeline(g.threadId).some((x) => x.kind === "notice" && x.text === CARRIED), "the group chat isn't said to carry on yet");
    gates.open();
    await until(() => again.runtime.isRunning(g.threadId), "the group chat carries on once its own chat is free");
    assert.ok(!again.runtime.isRunning(bot.threadId));
    assert.ok(again.store.timeline(g.threadId).some((x) => x.kind === "notice" && x.text === CARRIED), "said as any carry-on is");
    assert.ok(!again.store.timeline(g.threadId).some((x) => x.kind === "user" && x.turn > 1 && CARRY.test(x.text)), "no message shown for it, as in a bot's chat");
    gates.open();
    await until(() => !again.runtime.isRunning(g.threadId) && carried.length === 2, "the group chat's carry-on ended");
    await tick(60);
    assert.equal(most, 1, "never two turns of the bot at once");
    assert.equal(carried.length, 2, "each cut turn carried on once");
  } finally {
    f.restore();
  }
});

test("A bot cut off in its own chat and in its seat in another bot's group carries the seat on only after its own chat's turn", async () => {
  const gates = new Gates();
  let at = 0;
  let most = 0;
  const f = fake(async (text, sink, signal) => {
    if (!CARRY.test(text)) return sink.text("OK.");
    at++;
    most = Math.max(most, at);
    try {
      await gates.wait(signal);
      sink.text("Carried on.");
    } finally {
      at--;
    }
  });
  try {
    const e = boot();
    const dir = await repo();
    const p = await addProject(e, dir);
    const lead = await makeBot(e, { name: "Gull" });
    const keel = await makeBot(e, { name: "Keel" });
    const g = await makeGroup(e, lead, p.id, "Fix the login form", { others: [keel] });
    await until(() => e.store.thread(g.threadId).turns === 1 && !e.runtime.isRunning(g.threadId), "the lead answered");
    await e.call("botGroups.say", { id: g.id, to: "Keel", text: "Hello Keel" });
    const seatOf = () => e.store.threads.find((t) => t.seat === g.id && t.bot === keel.id);
    await until(() => Boolean(seatOf()) && !e.runtime.isRunning(seatOf()!.id) && seatOf()!.turns >= 1, "Keel has a seat");
    const seat = seatOf()!;
    cut(e, keel.threadId);
    cut(e, seat.id);
    e.store.flush();
    const again = boot(e.home);
    again.runtime.continueAfterRestart();
    again.bots.start();
    await tick(60);
    assert.ok(again.runtime.isRunning(keel.threadId), "its own chat carries on");
    assert.ok(!again.runtime.isRunning(seat.id), "its seat waits");
    gates.open();
    await until(() => again.runtime.isRunning(seat.id), "the seat carries on after");
    gates.open();
    await until(() => !again.runtime.isRunning(seat.id), "the seat's carry-on ended");
    assert.equal(most, 1);
  } finally {
    f.restore();
  }
});

/** The engine as it dies in the moment a bot's own turn begins, before its tool had the prompt, once `dies` is set. `start`: how it is started. */
function dying(start: (home?: string) => Engine = boot) {
  const box = { dies: false };
  const f = fake(async (text, sink, signal, _cwd, o) => {
    // A conversation it goes on with, so nothing of the chat is told to it afresh.
    sink.session("sess-1");
    if (box.dies && /a bot in Liner Code\. This chat/.test(o.soul)) return void (await new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true })));
    sink.text(/Check every link/.test(text) ? "Found 7 broken links." : "Hello there.");
  });
  /** What the engine that starts after it sends, in order. */
  const after = async (e: Engine) => {
    e.store.flush();
    box.dies = false;
    const n = f.texts.length;
    const next = start(e.home);
    next.runtime.continueAfterRestart();
    next.bots.start();
    return { next, sent: () => f.texts.slice(n).map((x) => x.text) };
  };
  return { box, f, after, start };
}

test("A result the bot was about to hear as Liner Code died is given again after the restart, once, and what the person wrote meanwhile goes too", async () => {
  for (const wrote of [false, true]) {
    const { box, f, after } = dying();
    let next: Engine | undefined;
    try {
      const e = boot();
      const p = await addProject(e, await repo());
      const bot = await makeBot(e);
      await e.call("thread.send", { id: bot.threadId, text: "Hi" });
      await until(() => e.store.thread(bot.threadId).turns === 1 && !e.runtime.isRunning(bot.threadId), "the first turn");
      box.dies = true;
      await e.bots.call(bot.threadId, "bot_work", { id: "links", title: "Check links", brief: "Check every link there is.", project: p.id });
      await until(() => e.store.timeline(bot.threadId).some((x) => x.kind === "result" && x.heard === true) && f.texts.some((x) => /come back/.test(x.text)), "the bot to hear it");
      if (wrote) await e.call("thread.send", { id: bot.threadId, text: "And me?" });
      const r = await after(e);
      next = r.next;
      await until(() => r.sent().length >= (wrote ? 2 : 1) && !r.next.runtime.isRunning(bot.threadId), "it to be heard");
      await tick(80);
      assert.deepEqual(r.sent().map((x) => (/7 broken links/.test(x) ? "result" : /And me/.test(x) ? "you" : "other")), wrote ? ["you", "result"] : ["result"]);
      // Heard now, it isn't given again by one more restart.
      const last = await after(next);
      next.bots.wakes.stop();
      next = last.next;
      await tick(80);
      assert.deepEqual(last.sent(), []);
    } finally {
      next?.bots.wakes.stop();
      f.restore();
    }
  }
});

test("A result the bot heard in a turn that said nothing, or that the person stopped, isn't given again by a restart", async () => {
  for (const stops of [false, true]) {
    const { box, f, after } = dying();
    let next: Engine | undefined;
    try {
      const e = boot();
      const p = await addProject(e, await repo());
      const bot = await makeBot(e);
      const work = f.work;
      if (stops) box.dies = true;
      else f.work = (text, sink, signal, cwd, o) => (/come back/.test(text) ? undefined : work(text, sink, signal, cwd, o));
      await e.bots.call(bot.threadId, "bot_work", { id: "links", title: "Check links", brief: "Check every link there is.", project: p.id });
      await until(() => f.texts.some((x) => /come back/.test(x.text)), "the bot to hear it");
      if (stops) await e.call("thread.stop", { id: bot.threadId });
      await until(() => !e.runtime.isRunning(bot.threadId), "that turn to end");
      const r = await after(e);
      next = r.next;
      await tick(80);
      assert.deepEqual(r.sent(), []);
    } finally {
      next?.bots.wakes.stop();
      f.restore();
    }
  }
});

test("A result whose turn brings the engine down each time isn't given without end", async () => {
  const { box, f, after } = dying();
  let e = boot();
  try {
    const p = await addProject(e, await repo());
    const bot = await makeBot(e);
    box.dies = true;
    await e.bots.call(bot.threadId, "bot_work", { id: "links", title: "Check links", brief: "Check every link there is.", project: p.id });
    await until(() => f.texts.some((x) => /come back/.test(x.text)), "the bot to hear it");
    let given = 0;
    for (let i = 0; i < 9; i++) {
      const r = await after(e);
      box.dies = true;
      e = r.next;
      await tick(60);
      given += r.sent().length;
    }
    assert.ok(given <= 6, `it stopped trying (${given})`);
    assert.equal(e.runtime.isRunning(bot.threadId), false);
  } finally {
    e.bots.wakes.stop();
    f.restore();
  }
});

test("A message whose turn hadn't begun as Liner Code died is given again, not only told to go on, in a bot's chat and in your own session", async () => {
  for (const own of [false, true]) {
    let n = 0;
    const f = fake(async (_text, sink, signal) => {
      sink.session("sess-1");
      if (++n === 2) return new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));
      sink.text("Hello there.");
    });
    let next: Engine | undefined;
    try {
      const e = boot();
      const id = own ? (await e.call<{ id: string }>("thread.create", { projectId: (await addProject(e, await repo())).id, agent: "@claude:claude-opus-5-5" })).id : (await makeBot(e)).threadId;
      await e.call("thread.send", { id, text: "Hi" });
      await until(() => e.store.thread(id).turns === 1 && !e.runtime.isRunning(id), "the first turn");
      void e.call("thread.send", { id, text: "Water the tomatoes" });
      await until(() => n === 2, "the second turn");
      e.store.flush();
      const had = f.texts.length;
      next = boot(e.home);
      next.runtime.continueAfterRestart();
      next.bots.start();
      await until(() => f.texts.length > had, "it to go on");
      await tick(60);
      assert.equal(f.texts.length, had + 1);
      assert.match(f.texts[had].text, /Water the tomatoes/);
      assert.equal(next.store.timeline(id).filter((x) => x.kind === "user" && x.text === "Water the tomatoes").length, 1, "shown once");
    } finally {
      next?.bots.wakes.stop();
      f.restore();
    }
  }
});

test("A routine's or a wait's run cut before its turn said anything goes again with its own words, once, and is marked from that turn", async () => {
  for (const [kind, how] of [["routine", "crash"], ["routine", "quit"], ["wait", "crash"], ["wait", "quit"]] as const) {
    const { box, f, after } = dying();
    let next: Engine | undefined;
    const what = `${kind}, ${how}`;
    try {
      const e = boot();
      const bot = await makeBot(e);
      await e.call("thread.send", { id: bot.threadId, text: "Hi" });
      await until(() => e.store.thread(bot.threadId).turns === 1 && !e.runtime.isRunning(bot.threadId), "the first turn");
      box.dies = true;
      let words = /Count the tomatoes/;
      if (kind === "routine") {
        const rt = await addRoutine(e, bot.id, { what: "Count the tomatoes." });
        e.store.putRoutine({ ...routineOf(e, rt.id), nextAt: Date.now() - 1000 });
        await e.bots.wakes.tick();
      } else {
        await e.bots.call(bot.threadId, "bot_wait", { for: "the build ends", request: "Read the build's log." });
        await e.call("bots.endWait", { id: e.store.botWaits[0].id });
        words = /Read the build's log/;
      }
      await until(() => f.texts.some((x) => words.test(x.text)), `${what}: its turn began`);
      if (how === "quit") {
        e.bots.wakes.stop();
        await e.runtime.shutdown();
      }
      const r = await after(e);
      next = r.next;
      await until(() => next!.store.wakeRuns.at(-1)?.state === "posted" && !next!.runtime.isRunning(bot.threadId), `${what}: the run ended`);
      await tick(60);
      assert.equal(r.sent().length, 1, `${what}: one turn`);
      assert.match(r.sent()[0], words, `${what}: with what it was woken for`);
      assert.doesNotMatch(r.sent()[0], /was cut before it ended/, `${what}: from the start, as it had done nothing`);
      assert.equal(next.store.wakeRuns.length, 1, `${what}: one run`);
      const mark = next.store.timeline(bot.threadId).findLast((x) => x.kind === "turn");
      assert.equal(mark?.kind === "turn" && mark.wake?.runId, next.store.wakeRuns[0].id, `${what}: its turn is that run's`);
      // Ended now, it isn't given again by one more restart.
      const last = await after(next);
      next.bots.wakes.stop();
      next = last.next;
      await tick(60);
      assert.deepEqual(last.sent(), [], what);
    } finally {
      next?.bots.wakes.stop();
      f.restore();
    }
  }
});

test("A routine's run cut before it said anything stays where it stopped when Settings says cut work does, and waits for a bot that is paused", async () => {
  for (const off of ["setting", "paused"] as const) {
    const { box, f, after } = dying();
    let next: Engine | undefined;
    try {
      const e = boot();
      const bot = await makeBot(e);
      box.dies = true;
      const rt = await addRoutine(e, bot.id, { what: "Count the tomatoes." });
      e.store.putRoutine({ ...routineOf(e, rt.id), nextAt: Date.now() - 1000 });
      await e.bots.wakes.tick();
      await until(() => f.texts.some((x) => /Count the tomatoes/.test(x.text)), "its turn began");
      if (off === "setting") e.store.setSettings({ continueAfterRestart: false });
      else e.store.putBot({ ...e.store.bot(bot.id), paused: true });
      const r = await after(e);
      next = r.next;
      await tick(60);
      assert.deepEqual(r.sent(), [], off);
      const run = runsOf(next, rt.id).at(-1)!;
      if (off === "setting") assert.deepEqual([run.state, run.note], ["stopped", "Cut by a restart."]);
      else {
        assert.equal(run.state, "due");
        await next.call("bots.update", { id: bot.id, paused: false });
        await until(() => runsOf(next!, rt.id).at(-1)?.state === "posted", "it goes as the bot is on again");
        assert.equal(r.sent().length, 1);
        assert.match(r.sent()[0], /Count the tomatoes/);
      }
    } finally {
      next?.bots.wakes.stop();
      f.restore();
    }
  }
});

test("A routine whose run brings the engine down each time before it says anything isn't given without end", async () => {
  const { box, f, after } = dying();
  let e = boot();
  try {
    const bot = await makeBot(e);
    box.dies = true;
    const rt = await addRoutine(e, bot.id, { what: "Count the tomatoes." });
    e.store.putRoutine({ ...routineOf(e, rt.id), nextAt: Date.now() - 1000 });
    await e.bots.wakes.tick();
    await until(() => f.texts.some((x) => /Count the tomatoes/.test(x.text)), "its turn began");
    let given = 0;
    for (let i = 0; i < 9; i++) {
      const r = await after(e);
      box.dies = true;
      e.bots.wakes.stop();
      e = r.next;
      await tick(60);
      given += r.sent().length;
    }
    assert.ok(given >= 2 && given <= 6, `it stopped trying (${given})`);
    assert.equal(e.runtime.isRunning(bot.threadId), false);
    assert.equal(runsOf(e, rt.id).at(-1)?.state, "stopped");
  } finally {
    e.bots.wakes.stop();
    f.restore();
  }
});

test("A new bot's hello cut before it said anything is said after the restart, and one the person stopped isn't", async () => {
  for (const stops of [false, true]) {
    const { box, f, after } = dying();
    let next: Engine | undefined;
    try {
      const e = boot();
      box.dies = true;
      const bot = await e.call<Bot>("bots.create", { name: "Quill", face: { shape: "dome", tint: "pink" }, agent: "@claude:claude-opus-5-5", hello: true });
      await until(() => f.texts.length === 1, "the hello's turn began");
      const hello = f.texts[0].text;
      if (stops) {
        await e.call("thread.stop", { id: bot.threadId });
        await until(() => !e.runtime.isRunning(bot.threadId), "that turn to end");
      }
      const r = await after(e);
      next = r.next;
      await tick(80);
      assert.deepEqual(r.sent(), stops ? [] : [hello]);
      if (stops) continue;
      await until(() => !next!.runtime.isRunning(bot.threadId), "the hello ended");
      const last = await after(next);
      next.bots.wakes.stop();
      next = last.next;
      await tick(60);
      assert.deepEqual(last.sent(), [], "said once");
    } finally {
      next?.bots.wakes.stop();
      f.restore();
    }
  }
});

/** A bot that spoke once, and what begins each kind of turn of its own: that turn hangs as the engine goes. `words`: what its prompt says. */
async function woken(kind: "routine" | "result" | "card" | "look" | "ask", d: ReturnType<typeof dying>) {
  // Its tool takes words into a running turn.
  const { open } = providers.claude;
  providers.claude = { ...providers.claude, open: (o) => ({ ...open(o), steer: async () => true }) };
  const e = d.start();
  const bot = await makeBot(e);
  await e.call("thread.send", { id: bot.threadId, text: "Hi" });
  await until(() => e.store.thread(bot.threadId).turns === 1 && !e.runtime.isRunning(bot.threadId), "the first turn");
  const words = { routine: /Count the tomatoes/, result: /come back/, card: /and it was done/, look: /asked you to look again/, ask: /How many doors/ }[kind];
  const work = async () => e.bots.call(bot.threadId, "bot_work", { id: "links", title: "Check links", brief: "Check every link there is.", project: (await addProject(e, await repo())).id });
  if (kind === "look") {
    await work();
    await until(() => resultsIn(e, bot.threadId).length === 1 && e.store.thread(bot.threadId).turns === 2 && !e.runtime.isRunning(bot.threadId), "the work to be heard");
  }
  d.box.dies = true;
  if (kind === "routine") {
    const rt = await addRoutine(e, bot.id, { what: "Count the tomatoes." });
    e.store.putRoutine({ ...routineOf(e, rt.id), nextAt: Date.now() - 1000 });
    await e.bots.wakes.tick();
  } else if (kind === "result") await work();
  else if (kind === "card") {
    e.bots.apps["keep"](bot.id, { id: "app_1", app: { slug: "gmail", name: "Gmail" }, tool: "GMAIL_SEND_EMAIL", input: {}, state: "done", at: 1, tell: "The person said yes to “Send email” with Gmail, and it was done.", wakes: true });
    e.bots.deliver(bot.id);
  } else if (kind === "look") await e.call("bots.lookAgain", { botId: bot.id, item: resultsIn(e, bot.threadId)[0].id });
  else await e.bots.call((await makeBot(e, { name: "Gull" })).threadId, "bot_message", { to: bot.name, message: "How many doors are there?" });
  await until(() => d.f.texts.some((x) => words.test(x.text)), `${kind}: its turn began`);
  return { e, bot, words };
}
const CUCUMBERS = /And the cucumbers/;

test("What the person said into a turn the bot woke for itself is answered after a restart that cut it before it said anything, with what it was for, twice in a row and once", async () => {
  for (const kind of ["routine", "result", "card", "look", "ask"] as const) {
    const d = dying(asApp);
    let next: Engine | undefined;
    try {
      const { e, bot, words } = await woken(kind, d);
      await e.call("thread.send", { id: bot.threadId, text: "And the cucumbers", mode: "steer" });
      await until(() => e.store.timeline(bot.threadId).some((x) => x.kind === "user" && x.steer), `${kind}: said into it`);
      for (const last of [false, true]) {
        const r = await d.after(next ?? e);
        if (!last) d.box.dies = true;
        next?.bots.wakes.stop();
        next = r.next;
        await until(() => r.sent().some((x) => CUCUMBERS.test(x)) && (!last || (r.sent().some((x) => words.test(x)) && !next!.runtime.isRunning(bot.threadId))), `${kind}: it goes again`);
        await tick(60);
        const mine = r.sent().filter((x) => words.test(x) || CUCUMBERS.test(x)).map((x) => [words.test(x), CUCUMBERS.test(x)]);
        // Words another bot reads aren't mixed with an answer to the person: theirs have a turn of their own, first.
        assert.deepEqual(kind === "ask" && last ? mine.slice(0, 2) : mine, kind !== "ask" ? [[true, true]] : last ? [[false, true], [true, false]] : [[false, true]], kind);
      }
      assert.equal(next!.store.timeline(bot.threadId).filter((x) => x.kind === "user" && CUCUMBERS.test(x.text)).length, 1, "shown once");
      const last = await d.after(next!);
      next!.bots.wakes.stop();
      next = last.next;
      await tick(60);
      assert.deepEqual(last.sent(), [], `${kind}: and not told again`);
    } finally {
      next?.bots.wakes.stop();
      d.f.restore();
    }
  }
});

test("What the person said into a routine's run cut like that is answered also where the run isn't given again, and nothing of it is where Settings says cut work stays", async () => {
  for (const off of [false, true]) {
    const d = dying(asApp);
    let next: Engine | undefined;
    try {
      const { e, bot } = await woken("routine", d);
      await e.call("thread.send", { id: bot.threadId, text: "And the cucumbers", mode: "steer" });
      await until(() => e.store.timeline(bot.threadId).some((x) => x.kind === "user" && x.steer), "said into it");
      if (off) e.store.setSettings({ continueAfterRestart: false });
      else e.store.putRoutine({ ...e.store.botRoutines[0], on: false });
      const r = await d.after(e);
      next = r.next;
      await tick(100);
      assert.deepEqual(r.sent().map((x) => [/Count the tomatoes/.test(x), CUCUMBERS.test(x)]), off ? [] : [[false, true]]);
    } finally {
      next?.bots.wakes.stop();
      d.f.restore();
    }
  }
});

test("A message the person sent while a run or a card's outcome was being told goes after a restart that cut that turn at its start, and what was told goes behind it", async () => {
  for (const kind of ["routine", "card"] as const) {
    const d = dying(asApp);
    let next: Engine | undefined;
    try {
      const { e, bot, words } = await woken(kind, d);
      await e.call("thread.send", { id: bot.threadId, text: "And the cucumbers" });
      const r = await d.after(e);
      next = r.next;
      await until(() => r.sent().length === 2 && !next!.runtime.isRunning(bot.threadId), `${kind}: both went`);
      assert.deepEqual(r.sent().map((x) => [words.test(x), CUCUMBERS.test(x)]), [[false, true], [true, false]], kind);
      assert.equal(next.store.thread(bot.threadId).queue?.length ?? 0, 0);
    } finally {
      next?.bots.wakes.stop();
      d.f.restore();
    }
  }
});

test("A message whose turn Liner Code stopped in at its start twice in a row is given again each time, with what was said into it and what the bot was told beside it", async () => {
  const d = dying(asApp);
  let next: Engine | undefined;
  try {
    const { open } = providers.claude;
    providers.claude = { ...providers.claude, open: (o) => ({ ...open(o), steer: async () => true }) };
    const e = d.start();
    const bot = await makeBot(e);
    await e.call("thread.send", { id: bot.threadId, text: "Hi" });
    await until(() => e.store.thread(bot.threadId).turns === 1 && !e.runtime.isRunning(bot.threadId), "the first turn");
    e.bots.apps["keep"](bot.id, { id: "app_1", app: { slug: "gmail", name: "Gmail" }, tool: "GMAIL_SEND_EMAIL", input: {}, state: "declined", at: 1, tell: "The person said no to “Send email” with Gmail." });
    d.box.dies = true;
    void e.call("thread.send", { id: bot.threadId, text: "Water the plants" });
    await until(() => d.f.texts.some((x) => /Water the plants/.test(x.text)), "its turn began");
    await e.call("thread.send", { id: bot.threadId, text: "And the cucumbers", mode: "steer" });
    await until(() => e.store.timeline(bot.threadId).some((x) => x.kind === "user" && x.steer), "said into it");
    for (const last of [false, true]) {
      const r = await d.after(next ?? e);
      if (!last) d.box.dies = true;
      next?.bots.wakes.stop();
      next = r.next;
      await until(() => r.sent().length === 1 && (!last || !next!.runtime.isRunning(bot.threadId)), "it goes again");
      for (const words of [/Water the plants/, CUCUMBERS, /The person said no to/]) assert.equal(r.sent()[0].split(words).length, 2, `${last ? "the second" : "the first"} time: ${words}`);
    }
    // Answered now, nothing of it goes with the next one.
    await next!.call("thread.send", { id: bot.threadId, text: "Thanks" });
    await until(() => !next!.runtime.isRunning(bot.threadId), "the next turn");
    assert.doesNotMatch(d.f.texts.at(-1)!.text, /Water|cucumbers|said no to/);
  } finally {
    next?.bots.wakes.stop();
    d.f.restore();
  }
});

test("Another bot's answer whose hearing brings the engine down each time isn't given without end", async () => {
  const d = dying(asApp);
  let e: Engine | undefined;
  try {
    const w = await woken("ask", d);
    e = w.e;
    let given = 0;
    for (let i = 0; i < 12; i++) {
      const r = await d.after(e);
      d.box.dies = true;
      e.bots.wakes.stop();
      e = r.next;
      await tick(40);
      given = r.sent().length;
    }
    assert.equal(given, 0, "it stopped trying");
    assert.deepEqual(e.store.botAsks.map((a) => [a.state, a.heard]), [["dropped", true]]);
  } finally {
    e?.bots.wakes.stop();
    d.f.restore();
  }
});

test("A routine's run cut after it had sent something in an app or asked the person isn't given whole again, though its tool never said the step", async () => {
  for (const kind of ["appuse", "question"] as const) {
    const d = dying(asApp);
    let next: Engine | undefined;
    try {
      const { e, bot } = await woken("routine", d);
      const at = { id: "it_did", turn: 2, at: Date.now() };
      e.store.putItem(bot.threadId, kind === "appuse" ? { ...at, kind, app: { slug: "gmail", name: "Gmail" }, title: "Sent a mail", level: "sends", ok: true } : { ...at, kind, questions: [{ question: "Which ones?", options: [] }], state: "answered" });
      const r = await d.after(e);
      next = r.next;
      await until(() => r.sent().length > 0 && !next!.runtime.isRunning(bot.threadId), "it goes on");
      await tick(60);
      assert.deepEqual(r.sent().map((x) => [CARRY.test(x), /Count the tomatoes/.test(x)]), [[true, false]], kind);
    } finally {
      next?.bots.wakes.stop();
      d.f.restore();
    }
  }
});

test("Which words a turn is told besides its own is read from the chat: those of cut turns that no message began, up to the last turn that was heard", () => {
  let id = 0;
  const mark = (turn: number, o: object = {}) => ({ kind: "turn", id: `t${++id}`, turn, at: 1, agent: "a", model: "claude:m", status: "stopped", ...o }) as Item;
  const said = (turn: number, text: string, steer = true) => ({ kind: "user", id: `u${++id}`, turn, at: 1, text, ...(steer ? { steer } : {}) }) as Item;
  const words = (items: Item[], turn: number, again = false) => leftUnheard(items, turn, -1, again).map((x) => x.text);
  // A run cut twice, with words said into both.
  const run = [mark(1), said(1, "one"), mark(2), said(2, "two")];
  assert.deepEqual(words(run, 3), ["one", "two"]);
  // One that ended, or that the person stopped, was heard; a message that was cut is sent again itself.
  assert.deepEqual(words([mark(1, { status: "done", seconds: 1 }), said(1, "one"), mark(2), said(2, "two")], 3), ["two"]);
  assert.deepEqual(words([mark(1, { seconds: 3 }), said(1, "one"), { kind: "notice", id: "s", turn: 1, at: 1, text: "You stopped this turn." }], 2), []);
  // One that Liner Code stopped (Pause all, a run past its edges) before a word was said was not.
  assert.deepEqual(words([mark(1, { seconds: 3 }), said(1, "one")], 2), ["one"]);
  assert.deepEqual(words([mark(1), said(1, "a message", false), said(1, "one")], 2), []);
  // The person's message after such a run failed as well: sent again, it takes the run's words along, and its own only once.
  const after = [...run, mark(3, { status: "error", seconds: 1 }), said(3, "a message", false), said(3, "three")];
  assert.deepEqual([sendAgain(after, 3)?.text, steersOf(after, 3).map((x) => x.text), words(after, 4, true)], ["a message", ["three"], ["one", "two"]]);
  // Sent again and cut again: still that message, and all that was said into either.
  const twice = [...after, mark(4), said(4, "four")];
  assert.deepEqual([sendAgain(twice, 4)?.text, steersOf(twice, 4, 3).map((x) => x.text), words(twice, 5, true)], ["a message", ["three", "four"], ["one", "two"]]);
  // A message that was answered without a word is never sent again for a later turn that failed.
  assert.equal(sendAgain([mark(1, { status: "done", seconds: 1 }), said(1, "a message", false), mark(2, { status: "error", seconds: 1 })], 2), null);
  // Pause all stopped it before it was answered, and the engine went as it was given again: still that message. The person's own Stop had ended it.
  const paused = [said(1, "a message", false), mark(1, { seconds: 1 }), mark(2)];
  assert.equal(sendAgain(paused, 2)?.text, "a message");
  const theirStop: Item = { kind: "notice", id: "n", turn: 1, at: 1, text: "You stopped this turn." };
  assert.equal(sendAgain([...paused, theirStop], 2), null);
  // What nothing carried on goes with the person's next message, where an engine that is gone cut it: this one would know what its tool had.
  const next = (items: Item[], since: number) => leftCut([...items, said(3, "the next", false)], 3, since).map((x) => x.text);
  const both = [said(1, "a message", false), mark(1, { seconds: 1 }), said(2, "another", false), mark(2)];
  assert.deepEqual([next(both, 2), next(both, 1), next([...both, theirStop], 2)], [["a message", "another"], [], ["another"]]);
  // Sent again, the message takes along what was cut before its own turn, and not itself.
  assert.deepEqual(leftCut(both, 3, 2, -1, true).map((x) => x.text), ["a message"]);
  // One that was cut a second time as it was sent again is still found, past that turn; a routine's run between them was another matter.
  assert.deepEqual([next(paused, 2), next([paused[0], paused[1], mark(2, { wake: { runId: "r" } })], 2)], [["a message"], []]);
});
