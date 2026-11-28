/*
  A message lost to a very early Stop on OpenCode's V2 server (T3 Code #43359): Stop before the prompt is sent, or before
  OpenCode delivers it from the session's inbox to the agent (a Stop cancels what's queued), leaves the timeline showing
  words OpenCode never had. The driver keeps them and puts them in front of the next message, once. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OpenCodeDaemon, OpenCodeServerSession } from "../src/providers/opencode-server.ts";
import { baseOpts, mockOpenCode, recorder, settled, tick, until } from "./opencode-t3-mock.ts";

async function setup(slowStart = 0) {
  const mock = await mockOpenCode();
  const daemon = await OpenCodeDaemon.connect(mock.url, mock.password);
  const s = new OpenCodeServerSession(baseOpts(mkdtempSync(join(tmpdir(), "lc-oc-unsent-"))), async () => (slowStart && (await tick(slowStart)), daemon));
  s.reconcileMs = 0;
  const done = async () => {
    s.close();
    daemon.shutdown();
    await mock.close();
  };
  return { mock, s, done };
}
const EARLIER = /Stop came before it reached you[\s\S]*<earlier>\nFix the tide chart\n<\/earlier>\n\nand the tests too$/;

test("opencode-server: a message Stop cut off while it waited in OpenCode's inbox goes in front of the next message, once", async () => {
  const { mock, s, done } = await setup();
  try {
    // The first prompt is queued and not yet delivered when Stop comes; Stop takes it off the inbox.
    mock.hooks.prompt = (sid, _body, res) => {
      if (mock.prompts().length > 1) return false;
      const id = "msg_first";
      mock.state.inbox[sid] = [{ id }];
      mock.json(res, 200, { data: { id } });
      mock.emit("session.inbox.enqueued", { sessionID: sid, inboxID: id, item: { id } });
      return true;
    };
    const stop = new AbortController();
    const first = s.turn("Fix the tide chart", recorder().sink, stop.signal, [], { own: "Fix the tide chart" });
    await until(() => mock.prompts().length === 1, "the prompt was sent");
    await tick(30);
    stop.abort();
    assert.equal(await settled(first), "ok");
    await until(() => mock.requests.some((r) => r.method === "DELETE" && r.path.endsWith("/inbox/msg_first")), "Stop cancelled the queued prompt");
    assert.equal(await settled(s.turn("and the tests too", recorder().sink, new AbortController().signal, [], { own: "and the tests too" })), "ok");
    assert.equal(await settled(s.turn("thanks", recorder().sink, new AbortController().signal, [], { own: "thanks" })), "ok");
    const [, second, third] = mock.prompts();
    assert.match(second, EARLIER);
    assert.equal(third, "thanks", "carried once");
  } finally {
    await done();
  }
});

test("opencode-server: a message OpenCode delivered before the Stop isn't sent again", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.hooks.prompt = (sid, _body, res) => {
      if (mock.prompts().length > 1) return false;
      mock.json(res, 200, { data: { id: "msg_first" } });
      mock.emit("session.inbox.enqueued", { sessionID: sid, inboxID: "msg_first", item: { id: "msg_first" } });
      mock.emit("session.inbox.delivered", { sessionID: sid, inboxID: "msg_first" });
      mock.emit("session.execution.started", { sessionID: sid });
      return true;
    };
    const stop = new AbortController();
    const first = s.turn("Fix the tide chart", recorder().sink, stop.signal, [], { own: "Fix the tide chart" });
    await until(() => mock.prompts().length === 1, "the prompt was sent");
    await tick(30);
    stop.abort();
    assert.equal(await settled(first), "ok");
    assert.equal(await settled(s.turn("and the tests too", recorder().sink, new AbortController().signal, [], { own: "and the tests too" })), "ok");
    assert.deepEqual(mock.prompts(), ["Fix the tide chart", "and the tests too"]);
  } finally {
    await done();
  }
});

test("opencode-server: a message stopped before it was sent at all goes with the next message", async () => {
  // The server is slow to come up, and Stop comes meanwhile.
  const { mock, s, done } = await setup(150);
  try {
    const stop = new AbortController();
    const first = s.turn("Fix the tide chart", recorder().sink, stop.signal, [], { own: "Fix the tide chart" });
    await tick(20);
    stop.abort();
    assert.equal(await settled(first), "ok");
    assert.deepEqual(mock.prompts(), [], "nothing was sent");
    assert.equal(await settled(s.turn("and the tests too", recorder().sink, new AbortController().signal, [], { own: "and the tests too" })), "ok");
    assert.equal(mock.prompts().length, 1);
    assert.match(mock.prompts()[0], EARLIER);
  } finally {
    await done();
  }
});

test("opencode-server: a message whose prompt reply comes after its cancelling is still known as never delivered", async () => {
  const { mock, s, done } = await setup();
  try {
    mock.hooks.prompt = (sid, _body, res) => {
      if (mock.prompts().length > 1) return false;
      // Its inbox item is cancelled before the reply that names it arrives.
      mock.emit("session.inbox.enqueued", { sessionID: sid, inboxID: "msg_first", item: { id: "msg_first" } });
      mock.emit("session.inbox.cancelled", { sessionID: sid, inboxID: "msg_first" });
      setTimeout(() => mock.json(res, 200, { data: { id: "msg_first" } }), 60);
      return true;
    };
    const stop = new AbortController();
    const first = s.turn("Fix the tide chart", recorder().sink, stop.signal, [], { own: "Fix the tide chart" });
    await until(() => mock.prompts().length === 1, "the prompt was sent");
    stop.abort();
    assert.equal(await settled(first), "ok");
    assert.equal(await settled(s.turn("and the tests too", recorder().sink, new AbortController().signal, [], { own: "and the tests too" })), "ok");
    assert.match(mock.prompts()[1], EARLIER);
  } finally {
    await done();
  }
});

/** Stops a first turn before it is sent (the server slow to come up), then sends the rest in order. */
async function stoppedThen(first: string, firstSaid: { own?: string }, rest: [string, { own?: string; retold?: boolean }][]) {
  const { mock, s, done } = await setup(150);
  try {
    const stop = new AbortController();
    const turn = s.turn(first, recorder().sink, stop.signal, [], firstSaid);
    await tick(20);
    stop.abort();
    assert.equal(await settled(turn), "ok");
    for (const [text, said] of rest) assert.equal(await settled(s.turn(text, recorder().sink, new AbortController().signal, [], said)), "ok");
    return mock.prompts();
  } finally {
    await done();
  }
}

test("opencode-server: a message the runtime put a handoff note in front of carries only the person's own words", async () => {
  const [second] = await stoppedThen("You're taking over this conversation…\n\n<earlier>\nthe summary\n</earlier>\n\nFix the tide chart", { own: "Fix the tide chart" }, [["and the tests too", { own: "and the tests too" }]]);
  assert.match(second, EARLIER);
  assert.doesNotMatch(second, /taking over|the summary/);
});

test("opencode-server: a turn the runtime wrote itself, such as a Reviewer's fix round, is never carried", async () => {
  assert.deepEqual(await stoppedThen("The Reviewer found these to fix: …", {}, [["and the tests too", { own: "and the tests too" }]]), ["and the tests too"]);
});

test("opencode-server: a turn that carries the conversation so far doesn't carry the lost message as well", async () => {
  const prompts = await stoppedThen("Fix the tide chart", { own: "Fix the tide chart" }, [["This conversation started before this session…\n\nand the tests too", { own: "and the tests too", retold: true }]]);
  assert.deepEqual(prompts, ["This conversation started before this session…\n\nand the tests too"]);
});

test("opencode-server: a lost message waits for your next message, not a turn Liner Code wrote", async () => {
  const [reviewer, third] = await stoppedThen("Fix the tide chart", { own: "Fix the tide chart" }, [["The Reviewer found these to fix: …", {}], ["and the tests too", { own: "and the tests too" }]]);
  assert.equal(reviewer, "The Reviewer found these to fix: …");
  assert.match(third, EARLIER);
});
