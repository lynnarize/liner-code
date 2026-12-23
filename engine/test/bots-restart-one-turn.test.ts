/*
  After a restart, one turn of one bot at a time (step 3 review #10): a bot whose own chat, a group chat it leads and its seat were
  all cut mid-turn carries on one of them now, and the rest one after another as it is free again, each with the words and rules
  a carry-on has. Claude Code is faked (bots-stand-in.ts). Run with `node --test engine/test/bots-restart-one-turn.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { addProject, bootWithGroups as boot, fake, Gates, makeBot, makeGroup, repo, tick, until, type Engine } from "./bots-stand-in.ts";

const CARRY = /Continue where you left off/;
const CARRIED = "Liner Code stopped while this turn ran, so it carries on where it left off.";

/** Puts a cut turn at the end of a thread, as the store leaves one the engine stopped in. */
function cut(e: Engine, threadId: string) {
  const t = e.store.thread(threadId);
  const turn = t.turns + 1;
  e.store.putItem(threadId, { kind: "turn", id: `it_cut_${threadId}`, turn, at: Date.now(), agent: t.agent, model: "claude:claude-opus-5-5", status: "stopped" });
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
