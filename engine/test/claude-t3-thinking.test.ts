/*
  Claude 5.1 and later write a short line before a tool call (a reply to a steer, a progress note) as a second thinking block
  in a row; Liner Code shows it as text, as T3 Code does (T3 #41085, claudeWritesUpdatesAsThinking). Run with
  `node --test engine/test/claude-t3-thinking.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { claude, writesUpdatesAsThinking } from "../src/providers/claude.ts";
import { ev, opts, recorder, result, standIn, until, zero, type Said } from "./claude-t3-stand.ts";

/** One streamed message: thinking blocks with these words (an empty one has no deltas, as with thinking not shown), then `last`. */
async function stream(model: string, thoughts: string[], last: "tool" | "text" | "end") {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts({ model }));
    const { r, sink } = recorder();
    const turn = s.turn("Check the file", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "the message went");
    const q = made[0];
    q.emit(ev("u0", { type: "message_start", message: { id: "msg1", model, usage: zero } }));
    thoughts.forEach((t, i) => {
      q.emit(ev(`u${i}`, { type: "content_block_start", index: i, content_block: { type: "thinking", thinking: "", signature: "" } }));
      if (t) q.emit(ev(`u${i}`, { type: "content_block_delta", index: i, delta: { type: "thinking_delta", thinking: t } }));
      q.emit(ev(`u${i}`, { type: "content_block_stop", index: i }));
    });
    const i = thoughts.length;
    if (last === "tool") q.emit(ev("ut", { type: "content_block_start", index: i, content_block: { type: "tool_use", id: "tool-1", name: "Bash", input: {} } }));
    if (last === "text") {
      q.emit(ev("ux", { type: "content_block_start", index: i, content_block: { type: "text", text: "" } }));
      q.emit(ev("ux", { type: "content_block_delta", index: i, delta: { type: "text_delta", text: "All done." } }));
    }
    q.emit(ev("us", { type: "message_stop" }));
    q.emit(result({ user_message_uuids: [q.sent[0].uuid] }));
    await turn;
    s.close();
    return r.said.map(({ kind, text }) => ({ kind, text }));
  } finally {
    restore();
  }
}
const said = (kind: Said["kind"], text: string) => ({ kind, text });

test("On Claude 5.1 and later, a second thinking block right before a tool call shows as text, and the first stays thinking", async () => {
  assert.deepEqual(await stream("claude-opus-5-5", ["Planning the check", "Checking the tests now"], "tool"), [said("reasoning", "Planning the check"), said("text", "Checking the tests now")]);
});

test("An empty first thinking block, as when thinking isn't shown, still makes the update after it text", async () => {
  assert.deepEqual(await stream("claude-opus-5-5", ["", "Checking the tests now"], "tool"), [said("text", "Checking the tests now")], "no thinking item for that block");
});

test("Before Claude 5.1, both thinking blocks stay thinking", async () => {
  assert.deepEqual(await stream("claude-opus-5", ["", "Checking the tests now"], "tool"), [said("reasoning", "Checking the tests now")]);
});

test("A blank second thinking block is never made text", async () => {
  assert.deepEqual(await stream("claude-opus-5-5", ["Planning the check", " \n "], "tool"), [said("reasoning", "Planning the check"), said("reasoning", " \n ")]);
});

test("A second thinking block followed by text, or by the end of the message, stays thinking", async () => {
  assert.deepEqual(await stream("claude-opus-5-5", ["Planning", "Still weighing it"], "text"), [said("reasoning", "Planning"), said("reasoning", "Still weighing it"), said("text", "All done.")]);
  assert.deepEqual(await stream("claude-opus-5-5", ["Planning", "Still weighing it"], "end"), [said("reasoning", "Planning"), said("reasoning", "Still weighing it")]);
});

test("Without a stream, each block's snapshot is read the same way: the update before a tool call is text", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts());
    const { r, sink } = recorder();
    const turn = s.turn("Check the file", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "the message went");
    const snap = (uuid: string, content: unknown[]) => made[0].emit({ type: "assistant", uuid, session_id: "s", parent_tool_use_id: null, message: { id: "reply-message", model: "claude-opus-5-5", content } });
    snap("t0", [{ type: "thinking", thinking: "", signature: "sig" }]);
    snap("t1", [{ type: "thinking", thinking: "Found it: the memory file is the cause.", signature: "sig" }]);
    snap("t2", [{ type: "tool_use", id: "tool-1", name: "Bash", input: { command: "ls" } }]);
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await turn;
    s.close();
    assert.deepEqual(r.said.map(({ kind, text }) => ({ kind, text })), [said("text", "Found it: the memory file is the cause.")]);
  } finally {
    restore();
  }
});

test("Which models write their updates as thinking: 5.1 and later, by T3 Code's rule", () => {
  assert.equal(writesUpdatesAsThinking("claude-opus-5-5"), true);
  assert.equal(writesUpdatesAsThinking("claude-fable-5-1"), true);
  assert.equal(writesUpdatesAsThinking("claude-sonnet-6"), true);
  assert.equal(writesUpdatesAsThinking("claude-opus-5"), false);
  assert.equal(writesUpdatesAsThinking("claude-opus-5-20251101"), false, "a date isn't a minor version");
  assert.equal(writesUpdatesAsThinking("opus"), false);
});
