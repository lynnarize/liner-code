/*
  Claude Code suggests the message you might send next, after each turn's result: Liner Code asks for it, keeps reading past the
  result for it without holding the turn open, and hands it to the thread as one said with no turn open.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { claude } from "../src/providers/claude.ts";
import { opts, recorder, result, standIn, tick, until } from "./claude-sdk-stand-in.ts";

const suggestion = (text: string) => ({ type: "prompt_suggestion", suggestion: text, uuid: "p1", session_id: "s" });

test("Claude Code is asked for a suggested next message, and the one it sends after the result reaches the thread while the turn still ends at the result", async () => {
  const { made, restore } = standIn();
  try {
    const said: string[] = [];
    const s = claude.open(opts({ onSuggest: (t) => void said.push(t) }));
    const { sink } = recorder();
    let over = false;
    const turn = s.turn("fix the test", sink, new AbortController().signal).then(() => void (over = true));
    await until(() => made[0]?.sent.length === 1, "your message went");
    assert.equal(made[0].options.promptSuggestions, true);
    assert.equal((made[0].options.env as Record<string, string>).CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION, undefined, "Liner Code sets none of Claude Code's own switches");
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    made[0].emit(suggestion("  Run the whole suite  "));
    await turn;
    assert.equal(over, true);
    await until(() => said.length === 1, "the suggestion came through");
    assert.deepEqual(said, ["Run the whole suite"]);
    s.close();
  } finally {
    restore();
  }
});

test("Claude Code's own off switch for suggestions is passed through as you set it", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts({ env: { PATH: "", CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: "false" } }));
    const { sink } = recorder();
    const turn = s.turn("hi", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    assert.equal((made[0].options.env as Record<string, string>).CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION, "false");
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await turn;
    s.close();
  } finally {
    restore();
  }
});

test("A suggestion that arrives while a later turn already runs is dropped, as it answered the turn before", async () => {
  const { made, restore } = standIn();
  try {
    const said: string[] = [];
    const s = claude.open(opts({ onSuggest: (t) => void said.push(t) }));
    const first = s.turn("one", recorder().sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your first message went");
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await first;
    const second = s.turn("two", recorder().sink, new AbortController().signal);
    await until(() => made[0].sent.length === 2, "your second message went");
    made[0].emit(suggestion("Say three"));
    await tick(20);
    assert.deepEqual(said, []);
    made[0].emit(result({ user_message_uuids: [made[0].sent[1].uuid] }));
    await second;
    s.close();
  } finally {
    restore();
  }
});

test("A side chat, a sidekick or a one-off read asks Claude Code for no suggestion", async () => {
  const { made, restore } = standIn();
  try {
    for (const [n, extra] of [{ side: true }, { sidekick: true }, { ephemeral: true }].entries()) {
      const s = claude.open(opts(extra));
      const turn = s.turn("hi", recorder().sink, new AbortController().signal);
      await until(() => made[n]?.sent.length === 1, "the message went");
      assert.equal(made[n].options.promptSuggestions, undefined, JSON.stringify(extra));
      made[n].emit(result({ user_message_uuids: [made[n].sent[0].uuid] }));
      await turn;
      s.close();
    }
  } finally {
    restore();
  }
});

test("A suggestion read right behind the result, before the ended turn has let go of its sink, still reaches the thread", async () => {
  const { made, restore } = standIn();
  try {
    const said: string[] = [];
    const s = claude.open(opts({ onSuggest: (t) => void said.push(t) }));
    const turn = s.turn("fix the test", recorder().sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    // Both at once, as one read of Claude Code's output can bring them: the turn's own clean-up hasn't run between them.
    const read = (s as unknown as { onMessage(m: unknown): void }).onMessage.bind(s);
    read(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    read(suggestion("Run the whole suite"));
    await turn;
    assert.deepEqual(said, ["Run the whole suite"]);
    s.close();
  } finally {
    restore();
  }
});

test("A suggestion message with no text leaves the session as it was, and the next message goes to the same Claude Code", async () => {
  const { made, restore } = standIn();
  try {
    const said: string[] = [];
    const s = claude.open(opts({ onSuggest: (t) => void said.push(t) }));
    const first = s.turn("one", recorder().sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your first message went");
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    made[0].emit({ type: "prompt_suggestion", uuid: "p2", session_id: "s" });
    await first;
    await tick(20);
    const second = s.turn("two", recorder().sink, new AbortController().signal);
    await until(() => made[0].sent.length === 2, "your second message went to the same process");
    made[0].emit(result({ user_message_uuids: [made[0].sent[1].uuid] }));
    await second;
    assert.equal(made.length, 1);
    assert.deepEqual(said, []);
    s.close();
  } finally {
    restore();
  }
});
