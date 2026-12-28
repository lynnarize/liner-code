/*
  The message a tool suggests you send next: an ACP agent is told Liner Code shows them and its prompt_suggestions_update is read,
  in a turn or after it; the runtime keeps the latest on the thread and drops it as a turn starts; the empty message box shows it
  and Tab or → takes it. Against small fake agents (acp-fake-agent.ts) and, for the runtime's part, a stand-in tool.
  Run with `node --test engine/test/prompt-suggestions.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { promptSuggestion, suggestsHere } from "../src/providers/acp.ts";
import type { OpenOptions, Provider, ProviderSession, TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { suggestionShown, takesSuggestion } from "../../ui/src/app/composer-rules.ts";
import { fakeAgent, live, recorder, tick } from "./acp-fake-agent.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const text = (t: string) => ({ type: "text", text: t });

test("An ACP agent's suggestion is its first one made only of text, trimmed, and one with nothing to offer takes the last back", () => {
  const u = (...prompts: unknown[][]) => ({ sessionUpdate: "prompt_suggestions_update", suggestions: prompts.map((prompt) => ({ prompt })) });
  assert.equal(promptSuggestion(u([{ type: "resource_link", uri: "file:///a.ts", name: "a.ts" }], [text("  add tests for "), text("subtract\n")])), "add tests for subtract");
  assert.equal(promptSuggestion(u()), "");
  assert.equal(promptSuggestion(u([text(" … ")])), "", "a model told to say nothing sent dots");
  assert.equal(promptSuggestion(u([])), "");
  assert.equal(promptSuggestion({ sessionUpdate: "prompt_suggestions_update", suggestions: null }), undefined, "a malformed update changes nothing");
});

test("Liner Code tells an ACP agent it shows suggested messages, and hears one said in a turn on the turn and one said after it out of turn", async () => {
  const suggest = (t: string) => `up({ sessionUpdate: "prompt_suggestions_update", suggestions: [{ prompt: [{ type: "text", text: ${JSON.stringify(t)} }] }] })`;
  const agent = fakeAgent({ prompt: `${suggest("run the tests")}; await wait(20)`, after: `await wait(30); ${suggest("commit it")}` });
  const late: string[] = [];
  const s = agent.open({ onSuggest: (t) => void late.push(t) });
  const r = recorder();
  const inTurn: string[] = [];
  const sink = { ...r.sink, suggest: (t: string) => void inTurn.push(t) } as TurnSink;
  try {
    await s.turn("hi", sink, live());
    for (let i = 0; i < 100 && !late.length; i++) await tick();
  } finally {
    await s.close();
  }
  const init = agent.read().find((m) => m.method === "initialize");
  assert.deepEqual((init?.params?.clientCapabilities as { session?: unknown }).session, { promptSuggestions: {} });
  assert.deepEqual(inTurn, ["run the tests"]);
  assert.deepEqual(late, ["commit it"]);
});

test("Only a session of yours with its own message box asks an ACP agent for suggestions, which each cost a request of your plan", async () => {
  assert.equal(suggestsHere({}), true);
  for (const k of ["plain", "side", "sidekick", "swarm", "scan", "ephemeral", "sealed"] as const) assert.equal(suggestsHere({ [k]: true }), false, `a ${k} session asked for them`);
  const agent = fakeAgent({});
  const s = agent.open({ side: true });
  try {
    await s.turn("hi", recorder().sink, live());
  } finally {
    await s.close();
  }
  const init = agent.read().find((m) => m.method === "initialize");
  assert.equal((init?.params?.clientCapabilities as { session?: unknown }).session, undefined, "a side chat's agent was told Liner Code shows suggestions");
});

const info = (id: ProviderInfo["id"]): ProviderInfo => ({ id, label: "Hermes", available: true, adapter: true, login: "", models: [{ id: "m", label: "m", description: "" }], supports: { approvals: true, resume: true, effort: false, plan: true } });

/** Hermes's place in the runtime taken by a stand-in that keeps its OpenOptions and suggests `said` in each turn. */
function standIn(said?: string) {
  const opened: OpenOptions[] = [];
  const p: Provider = {
    id: "hermes",
    detect: async () => info("hermes"),
    open: (o) => {
      opened.push(o);
      return {
        close: () => {},
        turn: async (_text: string, sink: TurnSink) => {
          sink.session("hermes-session");
          sink.text("an answer");
          if (said) sink.suggest?.(said);
        },
      } as unknown as ProviderSession;
    },
  };
  const saved = providers.hermes;
  providers.hermes = p;
  return { opened, restore: () => (providers.hermes = saved) };
}

function runtimeWith() {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-suggest-home-")));
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-suggest-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@hermes:m", status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() } as Thread);
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [info("hermes")];
  return { store, runtime };
}

test("A suggestion said in a turn stays on the thread once it ends, and the next turn starts without it", async () => {
  const tool = standIn("run the tests");
  const { store, runtime } = runtimeWith();
  try {
    await runtime.send("t", "add a subtract function");
    assert.equal(store.thread("t").suggestion, "run the tests");
    const seen: (string | undefined)[] = [];
    const off = store.on((e) => void (e.type === "thread" && e.thread.id === "t" && e.thread.status === "running" && seen.push(e.thread.suggestion)));
    tool.opened.length = 0;
    await runtime.send("t", "now the docs");
    off();
    assert.ok(seen.length > 0, "the turn never ran");
    assert.equal(seen[0], undefined, "the next turn began with the last turn's suggestion still up");
  } finally {
    tool.restore();
    await runtime.shutdown();
  }
});

test("A suggestion said after the turn has ended reaches the thread, an empty one takes it back, and one said once a later turn runs is dropped", async () => {
  const tool = standIn();
  const { store, runtime } = runtimeWith();
  try {
    await runtime.send("t", "add a subtract function");
    const onSuggest = tool.opened.at(-1)?.onSuggest;
    assert.ok(onSuggest, "the session was given no way to say it");
    onSuggest("  commit it ");
    assert.equal(store.thread("t").suggestion, "commit it");
    const status = store.thread("t").status;
    onSuggest("");
    assert.equal(store.thread("t").suggestion, undefined);
    assert.equal(store.thread("t").status, status, "a late suggestion changed how the thread stands");
    store.patchThread("t", { status: "running" });
    (runtime as unknown as { turns: Map<string, unknown> }).turns.set("t", { turn: 2 });
    onSuggest("too late");
    (runtime as unknown as { turns: Map<string, unknown> }).turns.delete("t");
    assert.equal(store.thread("t").suggestion, undefined);
  } finally {
    tool.restore();
    await runtime.shutdown();
  }
});

test("Going back to before a message takes the suggestion with the turns that came off", async () => {
  const tool = standIn();
  const { store, runtime } = runtimeWith();
  const api = createApi(store, runtime, { PATH: "/usr/bin:/bin" }, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  try {
    store.putItem("t", { kind: "user", id: "u1", turn: 1, at: 1, text: "one" });
    store.putItem("t", { kind: "user", id: "u2", turn: 2, at: 2, text: "two" });
    store.patchThread("t", { turns: 2, suggestion: "commit it" });
    await api.call("thread.rewind", { threadId: "t", itemId: "u2" });
    assert.equal(store.thread("t").suggestion, undefined);
  } finally {
    tool.restore();
    await runtime.shutdown();
  }
});

test("Another tool taking the session over drops the last tool's suggestion, and another model on the same tool keeps it", async () => {
  const tool = standIn();
  const { store, runtime } = runtimeWith();
  runtime.providerInfo = [info("hermes"), { ...info("claude"), label: "Claude Code" }];
  try {
    store.patchThread("t", { providerSession: "hermes:s-1", suggestion: "commit it" });
    await runtime.retool("t");
    assert.equal(store.thread("t").suggestion, "commit it", "the same tool lost it");
    store.patchThread("t", { agent: "@claude:m" });
    await runtime.retool("t");
    assert.equal(store.thread("t").suggestion, undefined);
  } finally {
    tool.restore();
    await runtime.shutdown();
  }
});

test("The empty message box shows the suggestion only in a session's own box with nothing typed, no turn running, no ask and no edit", () => {
  const box = { suggestion: " run the tests ", text: "", running: false, ask: false, editing: false, aside: false };
  assert.equal(suggestionShown(box), "run the tests");
  assert.equal(suggestionShown({ ...box, text: "r" }), undefined, "typing anything replaces it");
  assert.equal(suggestionShown({ ...box, running: true }), undefined);
  assert.equal(suggestionShown({ ...box, ask: true }), undefined);
  assert.equal(suggestionShown({ ...box, editing: true }), undefined);
  assert.equal(suggestionShown({ ...box, aside: true }), undefined);
  assert.equal(suggestionShown({ ...box, suggestion: "  " }), undefined);
});

test("Tab or → with no modifier takes the suggestion the box shows, and does nothing when it shows none", () => {
  const k = (key: string, mods: Partial<Record<"altKey" | "ctrlKey" | "metaKey" | "shiftKey", boolean>> = {}) => ({ key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...mods });
  assert.equal(takesSuggestion(k("Tab"), "run the tests"), true);
  assert.equal(takesSuggestion(k("ArrowRight"), "run the tests"), true);
  assert.equal(takesSuggestion(k("Tab", { shiftKey: true }), "run the tests"), false, "⇧Tab still moves the focus back");
  assert.equal(takesSuggestion(k("ArrowRight", { metaKey: true }), "run the tests"), false);
  assert.equal(takesSuggestion(k("Enter"), "run the tests"), false);
  assert.equal(takesSuggestion(k("Tab"), undefined), false);
});
