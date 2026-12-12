/*
  How an ACP session starts and what it hears between turns: a start the agent never answers gives up, /compact
  on a process just started waits for the agent's command list, usage said after a turn has ended reaches the thread's
  meter and nothing else, Antigravity's update_steps fills the Plan card, and agy 1.5.0 is refused.
  Against small fake agents (acp-fake-agent.ts) and, for the runtime's part, a stand-in tool.
  Run with `node --test engine/test/acp-session-start.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProviderInfo, Thread, Usage } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { ANTIGRAVITY, setCommandsWaitMs, setHandshakeMs, toolGate } from "../src/providers/acp.ts";
import { RunnerExited, type OpenOptions, type Provider, type ProviderSession, type TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { fakeAgent, live, recorder, tick } from "./acp-fake-agent.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

/* A start the agent never answers. */

test("An ACP agent that is up but never answers its start makes the turn fail, naming the tool, and its process is ended", async () => {
  setHandshakeMs(1000);
  try {
    const agent = fakeAgent({ silent: true });
    const s = agent.open();
    const at = Date.now();
    await assert.rejects(s.turn("hello", recorder().sink, live()), (e: Error) => /^\S*agent didn't answer initialize in a second, so Liner Code stopped it/.test(e.message));
    assert.ok(Date.now() - at < 5000, "it waited far past its limit");
    await s.close();
  } finally {
    setHandshakeMs(90_000);
  }
});

test("A session/new the agent never answers ends the start too", async () => {
  setHandshakeMs(1500);
  try {
    // Answers initialize, then nothing.
    const agent = fakeAgent({});
    const file = agent.file;
    const { writeFileSync, readFileSync } = await import("node:fs");
    writeFileSync(file, readFileSync(file, "utf8").replace(`else if (m.method === "session/new")`, `else if (m.method === "session/new" && false)`).replace(`else if (m.id !== undefined && m.method) send`, `else if (m.id !== undefined && m.method && m.method !== "session/new") send`));
    const s = agent.open();
    await assert.rejects(s.turn("hello", recorder().sink, live()), /didn't answer session\/new/);
    await s.close();
  } finally {
    setHandshakeMs(90_000);
  }
});

test("A prompt is never given up on by the start's time limit", async () => {
  setHandshakeMs(1500);
  try {
    const agent = fakeAgent({ prompt: `await wait(2500); up({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "done" } })` });
    const s = agent.open();
    await s.turn("take your time", recorder().sink, live());
    await s.close();
    assert.ok(agent.read().some((m) => m.method === "session/prompt"));
  } finally {
    setHandshakeMs(90_000);
  }
});

/* /compact on a process just started. */

test("A fresh ACP process's /compact waits for the command list the agent sends after its session opens, and reaches the agent", async () => {
  // Its own folder and tool id, so no other session's commands answer for it.
  const agent = fakeAgent({ onNew: `await wait(50); up({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "compact", description: "Compact" }] })` });
  const s = agent.open({}, {}, "acp.fake-compact-wait");
  try {
    assert.equal(await s.canCompact!(), true, "taken for an agent without its own /compact");
    await s.turn("/compact", recorder().sink, live());
  } finally {
    await s.close();
  }
  const prompt = agent.read().find((m) => m.method === "session/prompt");
  assert.deepEqual((prompt?.params?.prompt as { text: string }[])[0].text, "/compact");
});

test("A process started again in the same folder knows its tool's /compact from the last one at once", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "lc-acp-cwd-"));
  const agent = fakeAgent({ onNew: `up({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "/compact" }] })` });
  const one = agent.open({ cwd }, {}, "acp.fake-compact-heard");
  await one.turn("hi", recorder().sink, live());
  await one.close();
  const two = agent.open({ cwd }, {}, "acp.fake-compact-heard");
  try {
    assert.equal(two.canCompact!(), true, "it waited, or didn't know, where the last process had said");
  } finally {
    await two.close();
  }
});

test("An agent that lists no /compact, or no commands at all, is answered no once its list comes or the wait ends", async () => {
  setCommandsWaitMs(150);
  try {
    const lists = fakeAgent({ onNew: `up({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "review" }] })` });
    const a = lists.open({}, {}, "acp.fake-compact-none");
    const quiet = fakeAgent({});
    const b = quiet.open({}, {}, "acp.fake-compact-quiet");
    try {
      assert.equal(await a.canCompact!(), false);
      assert.equal(a.canCompact!(), false, "asked again, with its list in hand, it needn't wait");
      const at = Date.now();
      assert.equal(await b.canCompact!(), false);
      assert.ok(Date.now() - at < 2000);
    } finally {
      await a.close();
      await b.close();
    }
  } finally {
    setCommandsWaitMs(2000);
  }
});

/* Usage said after a turn has ended. */

test("An ACP agent's usage said just after its prompt answered goes out of turn as the session's context, with no turn's sink", async () => {
  const agent = fakeAgent({ after: `await wait(30); up({ sessionUpdate: "usage_update", used: 13101, size: 1048576, cost: { amount: 0.5, currency: "USD" } })` });
  const late: Partial<Usage>[] = [];
  const s = agent.open({ onUsage: (u) => void late.push(u) });
  const r = recorder();
  try {
    await s.turn("hi", r.sink, live());
    for (let i = 0; i < 100 && !late.length; i++) await tick();
  } finally {
    await s.close();
  }
  assert.deepEqual(late, [{ contextTokens: 13101, contextWindow: 1048576 }]);
  assert.deepEqual(r.usages, [], "the ended turn's sink heard it");
});

const info = (id: ProviderInfo["id"]): ProviderInfo => ({ id, label: "Hermes", available: true, adapter: true, login: "", models: [{ id: "m", label: "m", description: "" }], supports: { approvals: true, resume: true, effort: false, plan: true } });

/** Hermes's place in the runtime taken by a stand-in that keeps its OpenOptions and answers canCompact as told. */
function standIn(canCompact?: () => boolean | Promise<boolean>) {
  const texts: string[] = [];
  const opened: OpenOptions[] = [];
  const p: Provider = {
    id: "hermes",
    detect: async () => info("hermes"),
    open: (o) => {
      opened.push(o);
      return {
        close: () => {},
        ...(canCompact ? { canCompact } : {}),
        turn: async (text: string, sink: TurnSink) => {
          texts.push(text);
          sink.session("hermes-session");
          sink.text("an answer");
        },
      } as unknown as ProviderSession;
    },
  };
  const saved = providers.hermes;
  providers.hermes = p;
  return { texts, opened, restore: () => (providers.hermes = saved) };
}

function runtimeWith() {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-acp-home-")));
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-acp-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@hermes:m", status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() } as Thread);
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [info("hermes")];
  return { store, runtime };
}

test("Context the tool says after its turn has ended reaches the thread's meter, and the thread stays as its turn left it", async () => {
  const tool = standIn();
  const { store, runtime } = runtimeWith();
  try {
    await runtime.send("t", "explain the tide tables");
    const ended = store.thread("t").status;
    assert.notEqual(ended, "working");
    const onUsage = tool.opened.at(-1)?.onUsage;
    assert.ok(onUsage, "the session was given no way to say it");
    onUsage({ contextTokens: 26101, contextWindow: 1048576 });
    const t = store.thread("t");
    assert.equal(t.usage.contextTokens, 26101);
    assert.equal(t.usage.contextWindow, 1048576);
    assert.equal(t.status, ended, "a late count marked the thread working");
    assert.equal(t.turns, 1);
    assert.equal(t.usage.costUsd, 0);
  } finally {
    tool.restore();
    await runtime.shutdown();
  }
});

test("A tool that must ask before it says whether it has /compact is waited for, and its no compacts in Liner Code", async () => {
  const tool = standIn(async () => (await tick(20), false));
  const { store, runtime } = runtimeWith();
  try {
    await runtime.send("t", "explain the tide tables");
    await runtime.send("t", "/compact");
    assert.deepEqual(tool.texts, ["explain the tide tables"], "/compact went to a tool that has none");
    const said = store.timeline("t").filter((x) => x.kind === "notice").map((x) => (x.kind === "notice" ? x.text : ""));
    assert.match(said.at(-1) ?? "", /^Compacted in Liner Code/);
  } finally {
    tool.restore();
    await runtime.shutdown();
  }
});

/* Antigravity's update_steps. */

test("Antigravity's update_steps calls fill the Plan card as they change, and draw no rows", async () => {
  const steps1 = [{ title: "Read the tide tables", status: "in_progress" }, { title: "Fix the chart", status: "pending" }];
  const steps2 = [{ title: "Read the tide tables", status: "done" }, { title: "Fix the chart", status: "in_progress" }];
  const agent = fakeAgent({
    prompt: `
      up({ sessionUpdate: "tool_call", toolCallId: "u1", title: "Run update_steps", kind: "other", status: "in_progress", rawInput: { steps: ${JSON.stringify(steps1)} } });
      up({ sessionUpdate: "tool_call_update", toolCallId: "u1", status: "completed", rawOutput: { ok: true } });
      up({ sessionUpdate: "tool_call", toolCallId: "u2", title: "Run update_steps", kind: "other", status: "in_progress", rawInput: { steps: ${JSON.stringify(steps2)} } });
      up({ sessionUpdate: "tool_call_update", toolCallId: "u2", status: "completed" });
      up({ sessionUpdate: "tool_call", toolCallId: "r1", title: "Read chart.ts", kind: "read", status: "completed" });`,
  });
  const s = agent.open({}, {}, "antigravity");
  const r = recorder();
  try {
    await s.turn("fix it", r.sink, live());
  } finally {
    await s.close();
  }
  assert.deepEqual(r.plans, [
    [{ title: "Read the tide tables", status: "in_progress" }, { title: "Fix the chart", status: "pending" }],
    [{ title: "Read the tide tables", status: "completed" }, { title: "Fix the chart", status: "in_progress" }],
  ]);
  assert.deepEqual([...new Set(r.tools.map((t) => t.key))], ["r1"], "update_steps drew rows");
});

test("Another tool's call named update_steps is a row as before", async () => {
  const agent = fakeAgent({ prompt: `up({ sessionUpdate: "tool_call", toolCallId: "u1", title: "Run update_steps", kind: "other", status: "completed", rawInput: { steps: [] } })` });
  const s = agent.open();
  const r = recorder();
  try {
    await s.turn("go", r.sink, live());
  } finally {
    await s.close();
  }
  assert.deepEqual(r.plans, []);
  assert.equal(r.tools[0]?.key, "u1");
});

/* agy 1.5.0. */

test("Antigravity CLI 1.5.0 is refused, as it serves only allowlisted editors over ACP, and 1.5.1 and later are taken", () => {
  assert.equal(ANTIGRAVITY.min, "1.5.1");
  assert.match(toolGate("1.5.0\n", 0, ANTIGRAVITY.min!, "Antigravity CLI", "agy").why!, /Antigravity CLI 1\.5\.0 .* needs 1\.5\.1 or later\. Update it/);
  assert.equal(toolGate("1.5.1\n", 0, ANTIGRAVITY.min!, "Antigravity CLI", "agy").why, undefined);
  assert.equal(toolGate("1.5.18\n", 0, ANTIGRAVITY.min!, "Antigravity CLI", "agy").why, undefined);
});

/* After review: Stop reaches /compact's wait, every step of the start has a limit, update_steps by its update. */

test("Stop cuts short /compact's wait on a process that hangs as it starts", async () => {
  setHandshakeMs(8000);
  try {
    const agent = fakeAgent({ silent: true });
    const s = agent.open({}, {}, "acp.fake-compact-stop");
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 200);
    const at = Date.now();
    const said = await s.canCompact!(stop.signal);
    assert.ok(Date.now() - at < 2000, `it waited ${Date.now() - at} ms past Stop`);
    // Stopped, the turn won't run: not a no, which would have Liner Code compact the session itself.
    assert.equal(said, true);
    await s.close();
  } finally {
    setHandshakeMs(90_000);
  }
});

test("A start whose switch of model the agent never answers fails in its time, as the handshake's own steps do", async () => {
  setHandshakeMs(1500);
  try {
    const option = { id: "model", category: "model", type: "select", currentValue: "a", options: [{ value: "a", name: "A" }, { value: "b", name: "B" }] };
    const agent = fakeAgent({ opened: { configOptions: [option] }, onRequest: `if (m.method === "session/set_config_option" || m.method === "session/set_model") continue;` });
    const s = agent.open({ model: "b" });
    const got = await Promise.race([s.turn("hi", recorder().sink, live()).then(() => "done", (e: Error) => e.message), tick(6000).then(() => "held")]);
    await s.close();
    assert.match(got, /didn't answer session\/set_(config_option|model) in 2 seconds/);
  } finally {
    setHandshakeMs(90_000);
  }
});

test("Antigravity's update_steps is known by an update too, and its steps' other words go to the nearest Plan status", async () => {
  const steps = [{ title: "a", status: "completed" }, { title: "b", status: "running" }, { title: "c", status: "failed" }, { title: "d", status: "In-Progress" }, { title: "e" }];
  const agent = fakeAgent({
    prompt: `
      up({ sessionUpdate: "tool_call", toolCallId: "u1", kind: "other", status: "pending" });
      up({ sessionUpdate: "tool_call_update", toolCallId: "u1", title: "Run update_steps", status: "in_progress", rawInput: { steps: ${JSON.stringify(steps)} } });
      up({ sessionUpdate: "tool_call_update", toolCallId: "u1", status: "completed" });`,
  });
  const s = agent.open({}, {}, "antigravity");
  const r = recorder();
  try {
    await s.turn("go", r.sink, live());
  } finally {
    await s.close();
  }
  assert.deepEqual(r.plans, [[{ title: "a", status: "completed" }, { title: "b", status: "in_progress" }, { title: "c", status: "pending" }, { title: "d", status: "in_progress" }, { title: "e", status: "pending" }]]);
  assert.ok(!r.tools.some((t) => t.key === "u1" && t.status === "done"), "its end drew a row");
});

/* An agent that dies mid-turn. */

test("An ACP agent that dies in a turn fails it with its exit code and the end of its stderr, its last words still the message", async () => {
  const agent = fakeAgent({ prompt: `process.stderr.write("loading\\nError: database is locked\\n"); process.exit(3)` });
  const s = agent.open();
  await assert.rejects(s.turn("hello", recorder().sink, live()), (e: unknown) => e instanceof RunnerExited && e.exitCode === 3 && /database is locked/.test(e.stderr) && /database is locked/.test(e.message));
  await s.close();
});
