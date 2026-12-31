/*
  Liner Code Cli's subagents (engine/src/providers/liner-cli.ts heardAgent) as rows with their steps and a Stop of their own, against a
  fake agent that says of them what the real one does. Run with `node --test engine/test/liner-cli-agents.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { heardAgent } from "../src/providers/liner-cli.ts";
import { fakeAgent, recorder } from "./acp-fake-agent.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

/** For a fake's own lines: `row(n, words, agent, more)` sends what is new of agent n. */
const ROW = `const row = (n, words, agent, more = {}) => up({ sessionUpdate: more.title ? "tool_call" : "tool_call_update", toolCallId: "agent-" + n, status: "in_progress", content: [{ type: "content", content: { type: "text", text: words } }], ...more, _meta: { "liner-code": { agent: { id: n, state: "working", ...agent } } } });
const start = (n, task) => row(n, "Delegating 1 tasks\\n1. " + task + " (scout)", {}, { title: "delegate_task: scout", kind: "other" });`;
const live = () => new AbortController().signal;

test("An agent of Liner Code Cli shows each step it said, in order, though most updates came too fast to be shown", async () => {
  const f = fakeAgent({
    prompt: `${ROW}
    start(1, "Find the parser");
    row(1, "Delegating 1 tasks\\n1. Find the parser · Read src/a.ts (scout)", { now: "Read src/a.ts", tools: 1, steps: [{ n: 1, title: "Read src/a.ts", kind: "read", status: "running", path: "src/a.ts", at: 5 }] });
    row(1, "Delegating 1 tasks\\n1. Find the parser · Run npm test (scout)", { now: "Run npm test", tools: 2, tokens: 900, steps: [{ n: 1, title: "Read src/a.ts", kind: "read", status: "done", path: "src/a.ts", at: 5 }, { n: 2, title: "Run npm test", kind: "execute", status: "running", at: 6 }] });
    await wait(400);
    row(1, "Delegation results:\\n✓ Task 1: completed (1.0s, role=scout)\\nIt is in a.ts.", { state: "done", report: "It is in a.ts.", steps: [{ n: 2, title: "Run npm test", kind: "execute", status: "done", at: 6 }] }, { status: "completed" });`,
  });
  const s = f.open();
  const r = recorder();
  await s.turn("Go", r.sink, live());
  await s.close();
  const rows = r.tools.filter((u) => u.key === "agent-1#0");
  assert.equal(rows.length, r.tools.length, "the call itself isn't a row beside its agent's");
  const working = rows.findLast((u) => u.status === "running")!.agent!;
  assert.deepEqual([working.now, working.state ?? "its row's", working.tools, working.tokens, working.brief], ["Run npm test", "its row's", 2, 900, "Find the parser"], "what it does now isn't taken for its task");
  assert.deepEqual(working.steps, [
    { title: "Read src/a.ts", toolKind: "read", status: "done", path: "src/a.ts", at: 5 },
    { title: "Run npm test", toolKind: "exec", status: "running", at: 6 },
  ]);
  const end = rows.at(-1)!;
  assert.deepEqual([end.status, end.title, end.agent!.state, end.agent!.report, end.agent!.now], ["done", "Scout: Find the parser", "done", "It is in a.ts.", undefined]);
  assert.ok("now" in end.agent!, "a row keeps what an update leaves out, and it does nothing now");
  assert.deepEqual(end.agent!.steps!.map((x) => x.status), ["done", "done"]);
});

test("Stop on one agent's row stops that agent alone: the others and the turn go on, and its row says it was stopped", async () => {
  const f = fakeAgent({
    onRequest: `if (m.method === "_liner-code/stop_agent") { const was = m.params.agent === 1 && !globalThis.stopped; if (was) globalThis.stopped = true; send({ id: m.id, result: { stopped: was } }); continue; }`,
    prompt: `${ROW}
    start(1, "Loop"); start(2, "Finish");
    row(1, "", { steps: [{ n: 1, title: "Run sleep 100", kind: "execute", status: "running" }] });
    while (!globalThis.stopped) await wait(10);
    row(1, "Delegation results:\\n✓ Task 1: interrupted (1.0s, role=scout)\\nThe user stopped it.", { state: "stopped", report: "The user stopped it." }, { status: "failed" });
    await wait(50);
    row(2, "Delegation results:\\n✓ Task 1: completed (1.0s, role=scout)\\nDone.", { state: "done", report: "Done." }, { status: "completed" });`,
  });
  const s = f.open();
  const r = recorder();
  const ends = s.turn("Go", r.sink, live());
  const row = (n: number) => r.tools.findLast((u) => u.key === `agent-${n}#0`);
  while (!row(2)) await new Promise((go) => setTimeout(go, 10));
  const id = row(1)!.agent!.taskId!;
  assert.notEqual(id, row(2)!.agent!.taskId);
  assert.equal(await s.stopAgent!(id.replace("s-1", "s-2")), false, "one of another session in the same thread has the same number");
  assert.equal(await s.stopAgent!(id), true);
  assert.equal(await s.stopAgent!(id), false, "it had stopped");
  await ends;
  await s.close();
  assert.deepEqual(f.read().filter((m) => m.method === "_liner-code/stop_agent").map((m) => m.params), [{ sessionId: "s-1", agent: 1 }, { sessionId: "s-1", agent: 1 }]);
  assert.deepEqual([row(1)!.status, row(1)!.agent!.state, row(1)!.agent!.steps![0].status], ["done", "stopped", "failed"]);
  assert.deepEqual([row(2)!.status, row(2)!.agent!.state], ["done", "done"]);
});

test("A turn that Liner Code Cli ends by itself leaves none of its agents at work, though it never said how each ended", async () => {
  const f = fakeAgent({
    prompt: `${ROW} start(1, "Loop"); row(1, "", { now: "Run sleep 100", steps: [{ n: 1, title: "Run sleep 100", kind: "execute", status: "running" }] }); send({ id: m.id, result: { stopReason: "cancelled" } }); return;`,
  });
  const s = f.open();
  const r = recorder();
  await s.turn("Go", r.sink, live());
  await s.close();
  const { status, agent } = r.tools.at(-1)!;
  assert.deepEqual([status, agent!.state, agent!.now, agent!.steps!.map((x) => x.status)], ["done", "stopped", undefined, ["failed"]]);
});

test("An agent that failed says why on its row, and one from an older Liner Code Cli shows as before, with no Stop that would do nothing", async () => {
  const f = fakeAgent({
    prompt: `${ROW}
    start(1, "Loop");
    row(1, "Delegation results:\\n✓ Task 1: failed (1.0s, role=scout)\\nError: No credit left.", { state: "failed", report: "No credit left." }, { status: "failed" });
    up({ sessionUpdate: "tool_call", toolCallId: "agent-2", title: "delegate_task: scout", kind: "other", status: "completed", content: [{ type: "content", content: { type: "text", text: "Delegation results:\\n✓ Task 1: completed (1.0s, role=scout)\\nTools: read\\nDone." } }] });`,
  });
  const s = f.open();
  const r = recorder();
  await s.turn("Go", r.sink, live());
  await s.close();
  const [failed, old] = [1, 2].map((n) => r.tools.findLast((u) => u.key === `agent-${n}#0`)!);
  assert.deepEqual([failed.status, failed.output, failed.agent!.report], ["failed", "No credit left.", "No credit left."]);
  assert.deepEqual([old.status, old.agent!.taskId, old.agent!.report, old.agent!.steps!.length], ["done", undefined, "Done.", 1]);
});

test("Only the last 40 steps of an agent are kept, and what isn't a step or an agent is left out", () => {
  const kind = () => "other" as const;
  const say = (agent: unknown) => ({ "liner-code": { agent } });
  let a = heardAgent(undefined, say({ id: 3, state: "working", steps: Array.from({ length: 60 }, (_, i) => ({ n: 60 - i, title: `Read ${60 - i}`, status: "done" })) }), kind);
  assert.deepEqual([a!.steps.size, [...a!.steps.keys()][0], [...a!.steps.keys()].at(-1)], [40, 21, 60]);
  a = heardAgent(a, say({ id: 3, state: "working", tools: 61, steps: [null, { n: 0, title: "x" }, { n: 61 }, { n: 62, title: "Run a\nb", status: "running" }] }), kind);
  assert.deepEqual([a!.steps.size, a!.steps.get(62)!.title, a!.tools], [40, "Run a b", 61]);
  assert.equal(heardAgent(a, { terminal_output: {} }, kind), a);
  for (const meta of [undefined, null, {}, say(undefined), say({ id: "3" }), say({ id: -1 })]) assert.equal(heardAgent(undefined, meta, kind), undefined);
});
