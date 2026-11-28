/*
  What the runtime tells a driver of a turn's text (TurnText): the person's own words apart from what Liner Code wrote
  around them, and whether the conversation so far goes with them. A driver keeps only those words when a very early
  Stop leaves the tool without them (unsent.ts), so a handoff note or a Reviewer's round is never carried as the person's.
  Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProviderInfo } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import type { Provider, ProviderSession, TurnSink, TurnText } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";

const info: ProviderInfo = { id: "codex", label: "Codex", available: true, adapter: true, login: "", models: [{ id: "gpt-6", label: "gpt-6", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true } };

/** A Codex whose turns say what they were sent, and how. */
function fake() {
  const turns: { text: string; said?: TurnText }[] = [];
  const p: Provider = { id: "codex", detect: async () => info, open: () => ({ close: () => {}, turn: async (text: string, sink: TurnSink, _signal: AbortSignal, _files?: string[], said?: TurnText) => void (turns.push({ text, said }), sink.session("cx-1"), sink.text("ok", "a")) }) as unknown as ProviderSession };
  const saved = providers.codex;
  providers.codex = p;
  return { turns, restore: () => void (providers.codex = saved) };
}
function session(turns = 0) {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-own-")));
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-own-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@codex:gpt-6", status: "idle", access: "ask", turns, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [info];
  return { store, runtime };
}

test("a message of yours reaches the driver with your own words apart, and no conversation so far", async () => {
  const f = fake();
  try {
    const { runtime } = session();
    await runtime.send("t", "Fix the tide chart");
    assert.equal(f.turns.length, 1);
    assert.deepEqual(f.turns[0].said, { own: "Fix the tide chart" });
  } finally {
    f.restore();
  }
});

test("a message sent with the conversation so far in front tells the driver so, and which words are yours", async () => {
  const f = fake();
  try {
    // A conversation from before this session (no session of the tool's saved): the next turn carries it.
    const { store, runtime } = session(1);
    store.putItem("t", { kind: "user", id: "u1", turn: 1, at: Date.now(), text: "Draw the tides" });
    store.putItem("t", { kind: "text", id: "x1", turn: 1, at: Date.now(), text: "Drawn.", streaming: false });
    await runtime.send("t", "and the tests too");
    const last = f.turns.at(-1)!;
    assert.match(last.text, /<earlier>/, "the runtime put the conversation in front");
    assert.deepEqual(last.said, { own: "and the tests too", retold: true });
  } finally {
    f.restore();
  }
});
