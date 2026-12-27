/*
  Claude Code's context meter: after an advisor call it reads the last main-model pass, not the
  passes added up, and /clear empties it. Run with `node --test engine/test/claude-context-meter.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ProviderInfo } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { claude } from "../src/providers/claude.ts";
import type { Provider, ProviderSession, TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { ev, opts, recorder, result, standIn, until, zero } from "./claude-sdk-stand-in.ts";

// A usage event with two main-model passes around an advisor pass, 1,089,209 added up.
const ADVISOR = {
  input_tokens: 4,
  cache_read_input_tokens: 1087272,
  cache_creation_input_tokens: 1222,
  output_tokens: 711,
  iterations: [
    { type: "message", input_tokens: 2, cache_read_input_tokens: 543529, cache_creation_input_tokens: 214, output_tokens: 268 },
    { type: "advisor_message", input_tokens: 545497, output_tokens: 3144 },
    { type: "message", input_tokens: 2, cache_read_input_tokens: 543743, cache_creation_input_tokens: 1008, output_tokens: 443 },
  ],
};
const contexts = (used: { contextTokens?: number }[]) => used.flatMap((u) => (u.contextTokens === undefined ? [] : [u.contextTokens]));

test("After an advisor call, the streamed context reads the last main-model pass, not every pass added up", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts());
    const { r, sink } = recorder();
    const turn = s.turn("Continue.", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "the message went");
    made[0].emit(ev("u1", { type: "message_start", message: { id: "msg_advisor", model: "claude-opus-5-5", usage: zero } }));
    made[0].emit(ev("u2", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: ADVISOR }));
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await turn;
    s.close();
    assert.deepEqual(contexts(r.used), [545196], "2 + 543,743 + 1,008 + 443, the last main-model pass, not 1,089,209");
  } finally {
    restore();
  }
});

test("An answer says how long its provider keeps what was sent, by how the tool is signed in, and one served whole from that says nothing of it", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts());
    const { r, sink } = recorder();
    let asksAgain = 0;
    const turn = s.turn("Continue.", { ...sink, retries: () => void asksAgain++ }, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "the message went");
    const from = Date.now();
    const answer = (id: string, hour: number, short: number) => made[0].emit(ev(`u${id}`, { type: "message_start", message: { id, model: "claude-opus-5-5", usage: { ...zero, input_tokens: 10, cache_creation: { ephemeral_1h_input_tokens: hour, ephemeral_5m_input_tokens: short } } } }));
    answer("plan", 2000, 0);
    answer("key", 0, 2000);
    answer("served", 0, 0);
    // The conversation is by far the most of it.
    answer("both", 90_000, 300);
    made[0].emit({ type: "system", subtype: "api_retry", attempt: 1, max_retries: 10, retry_delay_ms: 500, error_status: 529, error: "overloaded", uuid: "x", session_id: "s" });
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await turn;
    s.close();
    const said = r.used.flatMap((u) => (u.cache ? [u.cache] : []));
    assert.deepEqual(said.map((c) => c.ms), [3_600_000, 300_000, undefined, 3_600_000]);
    assert.ok(said.every((c) => c.at >= from && c.at <= Date.now()), "it isn't counted from when the answer began");
    assert.equal(asksAgain, 1, "that it asks again by itself is not told");
  } finally {
    restore();
  }
});

test("A snapshot whose last pass is an advisor's reads the main-model pass before it for the context", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts());
    const { r, sink } = recorder();
    const turn = s.turn("Continue.", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "the message went");
    // No stream, and totals of zero: only the breakdown says how big the context is.
    made[0].emit({ type: "assistant", uuid: "a1", session_id: "s", parent_tool_use_id: null, message: { id: "msg_snapshot_only", model: "claude-opus-5-5", content: [{ type: "text", text: "Done." }], usage: { ...zero, iterations: [...ADVISOR.iterations, { type: "advisor_message", input_tokens: 547000, output_tokens: 25 }] } } });
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await turn;
    s.close();
    assert.deepEqual(contexts(r.used), [545196]);
  } finally {
    restore();
  }
});

test("After /clear the context reads empty, and the next request's size is its own", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts());
    const before = recorder();
    const t1 = s.turn("Read the big file.", before.sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "the first message went");
    made[0].emit(ev("u1", { type: "message_start", message: { id: "m1", model: "claude-opus-5-5", usage: { ...zero, input_tokens: 166000, output_tokens: 100 } } }));
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await t1;
    assert.deepEqual(contexts(before.r.used), [166100, 166100]);

    // Claude CLI 2.1.304 answers /clear with these frames and makes no API request.
    const cleared = recorder();
    const t2 = s.turn("/clear", cleared.sink, new AbortController().signal);
    await until(() => made[0].sent.length === 2, "the /clear went");
    made[0].emit({ type: "conversation_reset", trigger: "clear", new_conversation_id: "c2", uuid: "x1", session_id: "s" });
    made[0].emit({ type: "system", subtype: "init", permissionMode: "acceptEdits", uuid: "x2", session_id: "s" });
    made[0].emit(result({ num_turns: 0, usage: zero, user_message_uuids: [made[0].sent[1].uuid] }));
    await t2;
    assert.deepEqual(contexts(cleared.r.used), [0], "the meter is told it's empty, and nothing says the old size again");

    const after = recorder();
    const t3 = s.turn("Go on.", after.sink, new AbortController().signal);
    await until(() => made[0].sent.length === 3, "the next message went");
    made[0].emit(ev("u3", { type: "message_start", message: { id: "m3", model: "claude-opus-5-5", usage: zero } }));
    made[0].emit(ev("u4", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { input_tokens: 2, cache_read_input_tokens: 42000, cache_creation_input_tokens: 800, output_tokens: 74 } }));
    made[0].emit(result({ user_message_uuids: [made[0].sent[2].uuid] }));
    await t3;
    s.close();
    assert.deepEqual(contexts(after.r.used), [42876]);
  } finally {
    restore();
  }
});

test("The runtime keeps a context of zero that a tool reports, rather than the size from before", async () => {
  const info: ProviderInfo = { id: "claude", label: "Claude Code", available: true, adapter: true, login: "", models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true } };
  let n = 0;
  const p: Provider = { id: "claude", detect: async () => info, open: () => ({ close() {}, turn: async (_t: string, sink: TurnSink) => sink.usage(n++ === 0 ? { contextTokens: 166100, contextWindow: 1_000_000 } : { contextTokens: 0 }) }) as unknown as ProviderSession };
  const saved = providers.claude;
  providers.claude = p;
  try {
    const store = new Store(mkdtempSync(join(tmpdir(), "lc-ctx-")));
    store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-ctx-dir-")), git: false, createdAt: Date.now() });
    store.putThread({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
    const runtime = new Runtime(store, process.env);
    runtime.providerInfo = [info];
    await runtime.send("t", "read it");
    await until(() => !runtime.isRunning("t") && store.thread("t").usage.contextTokens === 166100, "the first turn's size");
    await runtime.send("t", "/clear");
    await until(() => !runtime.isRunning("t") && store.thread("t").turns === 2, "the clear's turn ends");
    assert.equal(store.thread("t").usage.contextTokens, 0);
    assert.equal(store.thread("t").usage.contextWindow, 1_000_000, "the window stays");
  } finally {
    providers.claude = saved;
  }
});
