/*
  Liner Code Cli's subagents (engine/src/providers/liner-cli.ts heardAgent) as rows with their steps and a Stop of their own, against a
  fake agent that says of them what the real one does. Run with `node --test engine/test/liner-cli-agents.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { heardAgent, saidChat } from "../src/providers/liner-cli.ts";
import { acpProvider } from "../src/providers/acp.ts";
import { sentTeam } from "../../ui/src/app/team-list.ts";
import { foldOf, joinChat } from "../../ui/src/app/agent-chat.ts";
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

/** A Liner Code Cli that shows an agent's whole chat, in two stretches. */
const CHATS = `if (m.method === "initialize") { send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, _meta: { "liner-code": { agentChat: 1 } } } } }); continue; }
  if (m.method === "_liner-code/agent_chat") {
    send({ id: m.id, result: m.params.from ? { parts: [{ result: "a", text: "2 failed", failed: true }, { text: "It fails." }], next: 90, more: false, working: true, writing: "So I" } : { parts: [{ user: "Test the login" }, { call: "a", title: "Run npm test", kind: "execute", command: "npm test" }], next: 40, more: true } });
    continue;
  }`;

test("An agent of Liner Code Cli goes by its job, and its whole chat is there to open, asked for only then", async () => {
  const f = fakeAgent({ onRequest: CHATS, prompt: `${ROW} start(1, "In the folder /x, test the login"); row(1, "", { title: "Login tests", now: "Run npm test" }); await wait(300);` });
  const s = f.open();
  const r = recorder();
  await s.turn("Go", r.sink, live());
  const agent = r.tools.findLast((u) => u.key === "agent-1#0")!.agent!;
  assert.deepEqual([agent.name, agent.task, r.tools.at(-1)!.title], ["Login tests", undefined, "Login tests"]);
  const [row] = sentTeam([{ id: "x", name: agent.name, task: "", state: "running", at: 0, stops: true }], false).rows;
  assert.deepEqual([row.job, row.who], ["Login tests", ""], "a job that is its name isn't said twice");
  assert.deepEqual([agent.brief, agent.chat], [ "In the folder /x, test the login", "acp.fake"]);
  assert.ok(!f.read().some((m) => m.method === "_liner-code/agent_chat"), "nobody has opened it");
  const first = await s.agentChat!(agent.taskId!, 0);
  assert.deepEqual(first, { parts: [{ kind: "asked", text: "Test the login" }, { kind: "call", id: "a", title: "Run npm test", toolKind: "exec", command: "npm test" }], next: 40, more: true });
  const then = await s.agentChat!(agent.taskId!, first!.next);
  assert.deepEqual([then!.working, then!.writing, then!.more], [true, "So I", false]);
  assert.equal(await s.agentChat!(agent.taskId!.replace("s-1", "s-2"), 0), undefined, "one of another session isn't this one's to show");
  await s.close();
  assert.deepEqual(f.read().filter((m) => m.method === "_liner-code/agent_chat").map((m) => m.params), [{ sessionId: "s-1", agent: 1, from: 0 }, { sessionId: "s-1", agent: 1, from: 40 }]);
  // What came back stands with its call, though it came later.
  const rows = joinChat(joinChat([], first!.parts), then!.parts);
  assert.deepEqual(rows.map((x) => x.kind), ["asked", "call", "said"]);
  const call = rows[1] as Extract<(typeof rows)[number], { kind: "call" }>;
  assert.deepEqual([call.output, call.failed, foldOf(call)], ["2 failed", true, { command: undefined, change: undefined, output: "2 failed" }]);
});

test("The chat of an agent whose session is over is read by a process that opens no session, and ends with the answer", async () => {
  const f = fakeAgent({ onRequest: CHATS });
  const p = acpProvider("acp.fake", { label: "Fake", cmd: [f.file], login: "" });
  const said = await p.agentChat!({ ...process.env }, "/", "s-9#4", 0);
  assert.equal(said!.parts.length, 2);
  assert.deepEqual(f.read().filter((m) => m.method).map((m) => m.method), ["initialize", "_liner-code/agent_chat"]);
  assert.deepEqual(f.read().at(-1)!.params, { sessionId: "s-9", agent: 4, from: 0 });
  const old = fakeAgent({});
  assert.equal(await acpProvider("acp.fake", { label: "Fake", cmd: [old.file], login: "" }).agentChat!({ ...process.env }, "/", "s-9#4", 0), undefined, "one that doesn't know the question shows none");
});

test("A part of an agent's chat that isn't known is left out, and the rest stays", () => {
  const kind = () => "other" as const;
  assert.equal(saidChat({}, kind), undefined);
  assert.equal(saidChat(null, kind), undefined);
  assert.deepEqual(saidChat({ parts: [null, { later: 1 }, { note: "n" }, { result: "x", text: "t", cut: true }], next: 3 }, kind), { parts: [{ kind: "note", text: "n" }, { kind: "result", id: "x", text: "t", cut: true }], next: 3, more: false });
  // A change says itself what came of it, unless it didn't go through.
  const edit = { kind: "call" as const, id: "a", title: "Edit a", toolKind: "edit" as const, change: "-x\n+y" };
  assert.deepEqual([foldOf({ ...edit, output: "ok" })!.output, foldOf({ ...edit, output: "no such text", failed: true })!.output, foldOf({ kind: "call", id: "b", title: "Read b", toolKind: "read" })], [undefined, "no such text", undefined]);
});
