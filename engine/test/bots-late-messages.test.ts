/*
  What OpenCode says late (providers/opencode-server.ts): its events come up to 650 ms after its answers (2.6.6, seen), so a message
  sent into a turn as that ends starts a run of its own, and a run that was stopped says it is over when your next turn is already
  open. Neither may cost you an answer. The server is a stand-in that is late the same way (opencode-v2-mock.ts). Run with
  `node --test engine/test/bots-late-messages.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { OpenCodeDaemon, OpenCodeServerSession } from "../src/providers/opencode-server.ts";
import type { OpenOptions, WakeTurn } from "../src/providers/types.ts";
import { boot, fake, makeBot, until as untilDone } from "./bots-stand-in.ts";
import { baseOpts, mockOpenCode, recorder, settled, tick, until, type Json } from "./opencode-v2-mock.ts";

/** A session on the stand-in, and the wakes it hands the runtime. */
async function open(extra: Partial<OpenOptions> = {}) {
  const mock = await mockOpenCode();
  const daemon = await OpenCodeDaemon.connect(mock.url, mock.password);
  const wakes: WakeTurn[] = [];
  const s = new OpenCodeServerSession(baseOpts(mkdtempSync(join(tmpdir(), "lc-late-")), { wake: (w) => void wakes.push(w), ...extra }), async () => daemon);
  s.reconcileMs = 0;
  s.settleMs = 0;
  let sid = "";
  // Each prompt runs, and is answered with its own words, a moment after its reply.
  mock.hooks.prompt = (id, body, res) => {
    sid = id;
    const msg = `msg_${String(body.text)}`;
    mock.json(res, 200, { data: { id: msg } });
    setTimeout(() => mock.answer(id, msg, `answer to ${String(body.text)}`), 90);
    return true;
  };
  const turn = async (text: string, signal = new AbortController().signal) => {
    const seen = recorder();
    return [await settled(s.turn(text, seen.sink, signal, [], { own: text })), ...seen.texts];
  };
  const stops = () => mock.requests.filter((r) => r.path.endsWith("/interrupt")).length;
  const done = async () => {
    s.close();
    daemon.shutdown();
    await mock.close();
  };
  return { mock, daemon, s, wakes, turn, stops, sid: () => sid, done };
}
const CHAT = { chat: true, access: "read" } as const;

test("A message sent into a bot's turn on OpenCode just as that ended is answered in a turn of its own, whichever of its reply and its run is heard first", async () => {
  for (const first of ["reply", "run"] as const) {
    const x = await open(CHAT);
    try {
      assert.deepEqual(await x.turn("one"), ["ok", "answer to one"]);
      const run = () => {
        x.mock.emit("session.inbox.enqueued", { sessionID: x.sid(), inboxID: "msg_late" });
        x.mock.emit("session.execution.started", { sessionID: x.sid() });
        x.mock.emit("session.inbox.delivered", { sessionID: x.sid(), inboxID: "msg_late" });
      };
      x.mock.hooks.steer = (_sid, _body, res) => {
        const reply = () => x.mock.json(res, 200, { data: { id: "msg_late" } });
        if (first === "reply") reply(), setTimeout(run, 40);
        else run(), setTimeout(reply, 40);
        return true;
      };
      assert.equal(await x.s.steer("late"), true);
      await until(() => x.wakes.length === 1, `${first} first: the runtime is handed the turn`);
      assert.equal(x.wakes[0].answers, true);
      assert.equal(x.wakes[0].why, undefined);
      const seen = recorder();
      const ran = x.wakes[0].run(seen.sink, new AbortController().signal);
      x.mock.emit("session.text.delta", { sessionID: x.sid(), assistantMessageID: "a9", delta: "answer to late" });
      x.mock.emit("session.execution.succeeded", { sessionID: x.sid() });
      assert.equal(await settled(ran), "ok");
      assert.deepEqual(seen.texts, ["answer to late"]);
      assert.equal(x.stops(), 0, "nothing stopped it");
      // One it truly begins by itself, with every message of yours answered, is still stopped: a bot's chat has nothing to go on about.
      x.mock.emit("session.execution.started", { sessionID: x.sid() });
      await until(() => x.stops() === 1, "stopped");
      assert.equal(x.wakes.length, 1);
    } finally {
      await x.done();
    }
  }
});

test("A message the turn did read counts for no later turn, so one OpenCode begins by itself after it says why it runs", async () => {
  const x = await open({ access: "auto" });
  try {
    x.mock.hooks.prompt = (sid, _body, res) => {
      x.mock.json(res, 200, { data: { id: "msg_1" } });
      x.mock.emit("session.execution.started", { sessionID: sid });
      return true;
    };
    const going = x.turn("one");
    await until(() => x.mock.prompts().length === 1, "the turn");
    x.mock.hooks.steer = (_sid, _body, res) => (x.mock.json(res, 200, { data: { id: "msg_2" } }), true);
    assert.equal(await x.s.steer("and this"), true);
    const sid = x.mock.requests.find((r) => r.path.endsWith("/prompt"))!.path.split("/")[3];
    x.mock.emit("session.inbox.delivered", { sessionID: sid, inboxID: "msg_2" });
    x.mock.emit("session.tool.input.started", { sessionID: sid, id: "c1", name: "shell" });
    x.mock.emit("session.tool.success", { sessionID: sid, id: "c1", content: [{ type: "text", text: "Command moved to the background (shell ID: sh_1)." }] });
    x.mock.emit("session.execution.succeeded", { sessionID: sid });
    assert.deepEqual(await going, ["ok"]);
    x.mock.emit("session.execution.started", { sessionID: sid });
    await until(() => x.wakes.length === 1, "told");
    assert.deepEqual([x.wakes[0].answers, x.wakes[0].why], [undefined, "a command it left in the background ended"]);
  } finally {
    await x.done();
  }
});

test("Your message is answered when OpenCode had just begun a turn by itself, though that turn says it is over only once yours is open", async () => {
  const x = await open({ access: "auto" });
  try {
    await x.turn("one");
    x.mock.emit("session.execution.started", { sessionID: x.sid() });
    await until(() => x.wakes.length === 1, "it began one");
    assert.deepEqual(await x.turn("two"), ["ok", "answer to two"]);
    assert.equal(x.stops(), 1);
    assert.equal(x.wakes.length, 1, "and the answer isn't taken for a turn of its own");
    assert.deepEqual(await x.turn("three"), ["ok", "answer to three"], "nor does the next one lose its end");
  } finally {
    await x.done();
  }
});

test("A message sent right after Stop is answered, also when the turn you stopped hadn't been heard to start yet", async () => {
  for (const heard of [true, false]) {
    const x = await open({ access: "auto" });
    try {
      await x.turn("one");
      const answer = x.mock.hooks.prompt!;
      // A run the server has begun; its word of that comes with the word of its end where it wasn't heard before the Stop.
      x.mock.hooks.prompt = (sid, _body, res) => (x.mock.json(res, 200, { data: { id: "msg_long" } }), heard && x.mock.emit("session.execution.started", { sessionID: sid }), true);
      x.mock.hooks.interrupt = heard
        ? undefined
        : (sid: string, _body: Json, res: ServerResponse) => {
            x.mock.json(res, 200, { interrupted: true });
            setTimeout(() => (x.mock.emit("session.execution.started", { sessionID: sid }), x.mock.emit("session.execution.interrupted", { sessionID: sid })), 40);
            return true;
          };
      const stop = new AbortController();
      const long = x.turn("long", stop.signal);
      await until(() => x.mock.prompts().includes("long"), "it was sent");
      await tick(20);
      stop.abort();
      assert.deepEqual(await long, ["ok"]);
      x.mock.hooks.prompt = answer;
      assert.deepEqual(await x.turn("next"), ["ok", "answer to next"], heard ? "a run that was heard to start" : "one that wasn't");
    } finally {
      await x.done();
    }
  }
});

test("A stop that found nothing running holds back no turn's end, nor does one whose word was lost with the event stream", async () => {
  const x = await open({ access: "auto" });
  try {
    await x.turn("one");
    await x.daemon.stopRun(x.sid());
    assert.deepEqual(await x.turn("two"), ["ok", "answer to two"]);
    x.mock.hooks.interrupt = (_sid, _body, res) => (x.mock.json(res, 200, { interrupted: true }), true);
    await x.daemon.stopRun(x.sid());
    assert.equal(x.s.stoppedRuns, 1);
    await x.s.reconcile(true);
    assert.deepEqual(await x.turn("three"), ["ok", "answer to three"]);
  } finally {
    await x.done();
  }
});

test("A turn a bot's tool begins to answer the person's late message carries their words and says nothing of why it runs", async () => {
  const f = fake();
  try {
    const e = boot();
    const bot = await makeBot(e);
    await e.call("thread.send", { id: bot.threadId, text: "hello" });
    await untilDone(() => f.texts.length > 0 && !e.runtime.isRunning(bot.threadId), "a first turn");
    const wake = f.opened.at(-1)!.wake!;
    const spoke: boolean[] = [];
    const run = (more: Partial<WakeTurn>) => {
      let ran = false;
      wake({ ...more, pending: () => !ran, cancel: () => {}, run: async (sink) => ((ran = true), spoke.push(e.runtime.personSpoke(bot.threadId)), sink.text("Yes.")) });
      return untilDone(() => ran && !e.runtime.isRunning(bot.threadId), "the turn");
    };
    const notes = () => e.store.timeline(bot.threadId).filter((x) => x.kind === "notice").length;
    const before = notes();
    await run({ answers: true });
    assert.equal(notes(), before, "no line: their message stands right above it");
    await run({});
    assert.equal(notes(), before + 1, "a turn it began by itself says so");
    assert.deepEqual(spoke, [true, false], "what the person asked in it is theirs to ask: to remember something, say");
  } finally {
    f.restore();
  }
});
