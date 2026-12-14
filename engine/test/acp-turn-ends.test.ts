/*
  How an ACP turn ends and what it says: an error's reason behind a bare "Internal error", a turn cut at the agent's cap on
  requests, a command agy says completed that exited with an error, connections at an address an agent can't take, and a
  session whose loading ends the agent's process. Against small fake agents (acp-fake-agent.ts).
  Run with `node --test engine/test/acp-turn-ends.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { errorWords } from "../src/providers/acp.ts";
import { ResumeFailed } from "../src/providers/types.ts";
import { fakeAgent, live, recorder, tick } from "./acp-fake-agent.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

test("An ACP error says the reason the agent put in its data, as a string or as details, unless the message says it already", () => {
  assert.equal(errorWords({ message: "Internal error", data: { details: "the model's quota is used up" } }), "Internal error: the model's quota is used up");
  assert.equal(errorWords({ message: "Internal error", data: "rate limited" }), "Internal error: rate limited");
  assert.equal(errorWords({ message: "Couldn't start.", data: "no model" }), "Couldn't start. no model");
  assert.equal(errorWords({ message: "Internal error: rate limited", data: "rate limited" }), "Internal error: rate limited");
  assert.equal(errorWords({ message: "Internal error", data: { other: 1 } }), "Internal error");
});

test("A turn the agent refuses with an error in its data fails with that reason, and a sign-in error keeps its hint", async () => {
  const failing = fakeAgent({ onRequest: `if (m.method === "session/prompt") { send({ id: m.id, error: { code: -32603, message: "Internal error", data: { details: "the model's quota is used up" } } }); continue; }` });
  const s = failing.open();
  await assert.rejects(s.turn("go", recorder().sink, live()), /^Error: Internal error: the model's quota is used up$/);
  s.close();
  const signedOut = fakeAgent({ onRequest: `if (m.method === "session/prompt") { send({ id: m.id, error: { code: -32000, message: "Authentication required", data: "the token expired" } }); continue; }` });
  const t = signedOut.open({}, { login: "fake login" });
  await assert.rejects(t.turn("go", recorder().sink, live()), /Authentication required: the token expired Sign in with `fake login`, then try again\./);
  t.close();
});

test("A turn the agent ended at its cap on model requests says so, as one out of room does", async () => {
  const agent = fakeAgent({ onRequest: `if (m.method === "session/prompt") { send({ id: m.id, result: { stopReason: "max_turn_requests" } }); continue; }` });
  const s = agent.open();
  const r = recorder();
  await s.turn("go", r.sink, live());
  s.close();
  assert.ok(r.notices.includes("The agent ran out of steps in this turn."), r.notices.join(" | "));
});

test("A command agy says completed that exited with an error shows as failed, its code read from its own record of the run", async () => {
  const agent = fakeAgent({
    prompt: `up({ sessionUpdate: "tool_call", toolCallId: "t1", title: "npm test", kind: "execute", status: "in_progress", rawInput: { command: "npm test" } });
    up({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed", rawOutput: { exitCode: 1, combinedOutput: "1 failing" } });
    up({ sessionUpdate: "tool_call", toolCallId: "t2", title: "npm run lint", kind: "execute", status: "in_progress", rawInput: { command: "npm run lint" } });
    up({ sessionUpdate: "tool_call_update", toolCallId: "t2", status: "completed", rawOutput: { exit_code: 0 } });
    await wait(30);`,
  });
  const s = agent.open({}, {}, "antigravity");
  const r = recorder();
  await s.turn("go", r.sink, live());
  s.close();
  assert.equal(r.tools.filter((u) => u.key === "t1").at(-1)?.status, "failed");
  assert.equal(r.tools.filter((u) => u.key === "t2").at(-1)?.status, "done");
});

test("Connections at an address are named as kept from any ACP agent that takes only commands, not only from those that run tools unasked", async () => {
  const agent = fakeAgent({});
  const s = agent.open({ connections: [{ name: "docs", http: { url: "https://example.com/mcp", headers: {} } }, { name: "notes", stdio: { command: "notes-mcp", args: [], env: {} } }] });
  const r = recorder();
  await s.turn("go", r.sink, live());
  s.close();
  assert.ok(r.notices.some((n) => /Your connection docs can't reach/.test(n)), r.notices.join(" | "));
  assert.ok(!r.notices.some((n) => /notes/.test(n)), "one that runs as a command reached it");
  const given = agent.read().find((m) => m.method === "session/new")?.params?.mcpServers as { name: string }[];
  assert.deepEqual(given.map((c) => c.name), ["notes"]);
});

test("A session whose loading ends the agent's process starts once more without loading, so the runtime resends the conversation, and doesn't load it again", async () => {
  const agent = fakeAgent({ onRequest: `if (m.method === "session/load") process.exit(3);` });
  const s = agent.open({ resume: "s-old" });
  await assert.rejects(s.turn("go", recorder().sink, live()), (e) => e instanceof ResumeFailed);
  await s.turn("the conversation so far", recorder().sink, live());
  await s.turn("and more", recorder().sink, live());
  s.close();
  const asked = agent.read().filter((m) => m.method).map((m) => m.method);
  assert.equal(asked.filter((m) => m === "initialize").length, 2, "started twice: the load's, and once more");
  assert.equal(asked.filter((m) => m === "session/load").length, 1);
  assert.equal(asked.filter((m) => m === "session/new").length, 1);
  assert.equal(asked.filter((m) => m === "session/prompt").length, 2);
});

/** A turn whose step Liner Code refused by the level, with a reason that quotes a slash command, then a turn after it. */
async function afterRefusal(id: string) {
  const agent = fakeAgent({
    prompt: `if (turn === 1) await ask("session/request_permission", { toolCall: { toolCallId: "p1", title: "npm publish", kind: "execute", status: "pending", rawInput: { command: "npm publish" } }, options: [{ optionId: "yes", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }] });`,
  });
  const s = agent.open({}, {}, id);
  const r = recorder();
  r.sink.approve = async () => ({ allow: false, level: true, reason: "it would /review the release first" });
  await s.turn("publish it", r.sink, live());
  await s.turn("then /review it", recorder().sink, live());
  s.close();
  const prompts = agent.read().filter((m) => m.method === "session/prompt");
  return JSON.stringify(prompts[1]?.params?.prompt);
}

test("What Liner Code writes in front of a message to Antigravity can't run its slash commands, and the person's own message is left as written", async () => {
  const agy = await afterRefusal("antigravity");
  assert.ok(agy.includes("it would /⁠review the release first"), agy);
  assert.ok(agy.includes("then /review it"), "the person's own words go as written");
  const other = await afterRefusal("acp.fake");
  assert.ok(other.includes("it would /review the release first"), "other agents get the note as written");
});

test("A session closed while its agent is still loading the last one starts no other process", async () => {
  const agent = fakeAgent({ onRequest: `if (m.method === "session/load") { note("loading"); continue; }` });
  const s = agent.open({ resume: "s-old" });
  const turn = s.turn("go", recorder().sink, live()).catch(() => {});
  for (let i = 0; i < 300 && !agent.read().some((m) => (m as { note?: string }).note === "loading"); i++) await tick(10);
  await s.close();
  await turn;
  await tick(300);
  assert.equal(agent.read().filter((m) => m.method === "initialize").length, 1, "no second start after the close");
});
