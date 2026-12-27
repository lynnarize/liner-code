/*
  Codex's app server, on what a turn runs at and how it ends: the thinking level goes with the thread (Codex ignores a higher one
  a turn asks for), a plain rate limit isn't a used-up plan, a hook's warning and stop reason show, an answer a stream retry cut
  off is taken back once the whole one comes, and a step you declined doesn't read as failed. Codex is a small Node script
  speaking its app server. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";

import { CodexServerSession, isLimit, itemStatus } from "../src/providers/codex-server.ts";
import type { OpenOptions, ToolUpdate, TurnSink } from "../src/providers/types.ts";
import { noLeaks } from "./leaks.ts";

// Every test ends with no process of its own still running (leaks.ts).
noLeaks();

/** A sink that keeps what the turn said. */
function sink() {
  const got = { text: [] as [string, string | undefined][], withdrawn: [] as string[], notices: [] as string[], errors: [] as string[], limited: [] as string[], tools: [] as ToolUpdate[] };
  const s = {
    text: (d: string, k?: string) => got.text.push([d, k]),
    reasoning: () => {},
    tool: (u: ToolUpdate) => got.tools.push(u),
    plan: () => {},
    approve: async () => ({ allow: true }),
    ask: async () => null,
    propose: async () => ({ approve: true }),
    usage: () => {},
    session: () => {},
    notice: (t: string) => got.notices.push(t),
    error: (m: string) => got.errors.push(m),
    limited: (m: string) => got.limited.push(m),
    withdraw: (k: string) => got.withdrawn.push(k),
  } as unknown as TurnSink;
  return { s, got };
}

/**
  A Codex app server. `turn` is JavaScript run once turn/start is answered with turn "t1", with `note(method, params)` to send a
  notification; the turn then completes unless `turn` ends it itself. `on` runs first on each message, and `continue` ends it there.
*/
function codex(o: { turn?: string; on?: string; effort?: string; resume?: string; config?: Record<string, unknown> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "lc-codex-ends-"));
  const file = join(dir, "codex");
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const note = (method, params) => send({ method, params: { threadId: "root", ...params } });
let ended = false;
const end = (status, extra) => { ended = true; note("turn/completed", { turn: { id: "t1", status, items: [], ...(extra || {}) } }); };
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(process.env.FAKE_LOG, line + "\\n");
    ${o.on ?? ""}
    if (m.method === "initialize") send({ id: m.id, result: {} });
    else if (m.method === "thread/start" || m.method === "thread/resume") send({ id: m.id, result: { thread: { id: "root" } } });
    else if (m.method === "turn/start") {
      send({ id: m.id, result: { turn: { id: "t1" } } });
      ended = false;
      note("turn/started", { turn: { id: "t1" } });
      ${o.turn ?? ""}
      if (!ended) end("completed");
    }
    else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`, { mode: 0o755 });
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  const read = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  // Its own CODEX_HOME, so the person's config.toml isn't read.
  const env = { ...process.env, LINER_BIN_CODEX: file, FAKE_LOG: log, CODEX_HOME: mkdtempSync(join(tmpdir(), "lc-codex-ends-home-")) };
  const open = (effort = o.effort ?? "medium", resume = o.resume) => new CodexServerSession({ cwd: mkdtempSync(join(tmpdir(), "lc-codex-ends-cwd-")), model: "default", effort, access: "edits", soul: "", guard: true, env, resume, config: o.config } as OpenOptions);
  return { open, read };
}

test("Codex opens its thread at the thinking level you picked, and a higher level reopens it so the resumed thread runs at that level", async () => {
  // A Codex whose managed settings refuse Liner Code's permission profiles: the thread opens again under the old sandbox, still at the level.
  const { open, read } = codex({ on: `if ((m.method === "thread/start" || m.method === "thread/resume") && m.params.permissions) { send({ id: m.id, error: { code: -32600, message: "permission profile not allowed by requirements" } }); continue; }` });
  const s = open("medium");
  const { s: one } = sink();
  await s.turn("Fix the tide chart", one, new AbortController().signal);
  const starts = read().filter((m) => m.method === "thread/start");
  assert.ok(starts.length >= 1);
  for (const m of starts) assert.equal(m.params.config.model_reasoning_effort, "medium", "every thread/start carries the level, the profile's fallback too");
  assert.equal(read().find((m) => m.method === "turn/start").params.effort, "medium");
  assert.equal(await s.update({ model: "default", effort: "low", access: "edits" }), true, "a lower level is taken from the turn");
  assert.equal(await s.update({ model: "default", effort: "xhigh", access: "edits" }), false, "a higher level than the thread opened with is reopened");
  s.close();
  // The runtime reopens it: the new app server resumes the thread at the new level.
  const again = open("xhigh", "root");
  await again.turn("and the tests too", sink().s, new AbortController().signal);
  again.close();
  const resumes = read().filter((m) => m.method === "thread/resume");
  assert.ok(resumes.length >= 1, "the thread was resumed");
  for (const m of resumes) assert.equal(m.params.config.model_reasoning_effort, "xhigh");
});

test("Codex opened without a level of its own reopens for a level above the one its config sets, and not for one below", async () => {
  const { open } = codex({ config: { model_reasoning_effort: "high" } });
  // No level picked: the engine passes none.
  const s = open("");
  await s.turn("Fix the tide chart", sink().s, new AbortController().signal);
  assert.equal(await s.update({ model: "default", effort: "medium", access: "edits" }), true);
  assert.equal(await s.update({ model: "default", effort: "xhigh", access: "edits" }), false);
  s.close();
});

test("A plain rate limit is not a used-up plan: only Codex's usage limit, or a 429 while a plan window stands at 100%, is", () => {
  assert.equal(isLimit({ codexErrorInfo: "usageLimitExceeded" }), true);
  assert.equal(isLimit({ message: "You've hit your usage limit. Try again at 4pm." }), true);
  assert.equal(isLimit({ message: "Rate limit reached for gpt-6 in organization org-x on tokens per min (TPM): Limit 30000. Please try again in 2s." }), false);
  assert.equal(isLimit({ codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: 429 } }, message: "exceeded retry limit, last status: 429 Too Many Requests" }), false);
  const full = [{ label: "5-hour window", usedPercent: 100, resetsAt: Date.now() + 3_600_000 }];
  assert.equal(isLimit({ message: "exceeded retry limit, last status: 429 Too Many Requests" }, full), true);
  assert.equal(isLimit({ message: "exceeded retry limit, last status: 429 Too Many Requests" }, [{ ...full[0], resetsAt: Date.now() - 1000 }]), false, "a window that has reopened doesn't count");
  assert.equal(isLimit({ message: "Network error" }, full), false, "a failure that isn't a refusal for too many requests isn't a limit");
});

test("A Codex turn that fails on a plain rate limit says it as an error, not as the plan's limit", async () => {
  const { open } = codex({ turn: `end("failed", { error: { message: "Rate limit reached for gpt-6 on tokens per min (TPM). Please try again in 2s.", codexErrorInfo: { responseTooManyFailedAttempts: { httpStatusCode: 429 } } } });` });
  const s = open();
  const { s: sk, got } = sink();
  await s.turn("Fix the tide chart", sk, new AbortController().signal);
  s.close();
  assert.deepEqual(got.limited, []);
  assert.equal(got.errors.length, 1);
  assert.match(got.errors[0], /Rate limit reached/);
});

test("A Codex turn turned away while a pushed plan window stands used up is the plan's limit", async () => {
  const until = Math.floor(Date.now() / 1000) + 3600;
  const { open } = codex({ turn: `note("account/rateLimits/updated", { rateLimits: { limitId: "codex", primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: ${until} } } }); end("failed", { error: { message: "exceeded retry limit, last status: 429 Too Many Requests" } });` });
  const s = open();
  const { s: sk, got } = sink();
  await s.turn("Fix the tide chart", sk, new AbortController().signal);
  s.close();
  assert.deepEqual(got.errors, []);
  assert.equal(got.limited.length, 1);
});

test("A Codex hook's warning shows as a line without its terminal codes, and a hook that stopped the run says why as the turn's error", async () => {
  const { open } = codex({
    turn: `note("hook/completed", { turnId: "t1", run: { id: "h1", eventName: "PostToolUse", source: "project", status: "completed", entries: [{ kind: "warning", text: "\\u001b[33mlint is slow\\u001b[0m\\r\\n" }, { kind: "context", text: "not for you" }] } });
      note("hook/completed", { turnId: "t1", run: { id: "h2", eventName: "Stop", source: "user", status: "stopped", entries: [{ kind: "stop", text: "\\u001b[1mtests must pass first\\u001b[0m" }] } });`,
  });
  const s = open();
  const { s: sk, got } = sink();
  await s.turn("Fix the tide chart", sk, new AbortController().signal);
  s.close();
  assert.deepEqual(got.notices, ["Codex's PostToolUse hook (project) warns: lint is slow"]);
  assert.deepEqual(got.errors, ["Codex's Stop hook (user) stopped the run: tests must pass first"]);
});

test("A stop entry from a hook whose run didn't stop the turn isn't an error", async () => {
  const { open } = codex({ turn: `note("hook/completed", { turnId: "t1", run: { id: "h1", eventName: "Stop", status: "completed", entries: [{ kind: "stop", text: "nothing stopped" }] } });` });
  const s = open();
  const { s: sk, got } = sink();
  await s.turn("Fix the tide chart", sk, new AbortController().signal);
  s.close();
  assert.deepEqual(got.errors, []);
});

test("An answer a Codex stream retry cut off is taken back once the replacement answer completes", async () => {
  const { open } = codex({
    turn: `note("item/agentMessage/delta", { turnId: "t1", itemId: "a1", delta: "The tide chart is bro" });
      note("error", { turnId: "t1", willRetry: true, error: { message: "stream disconnected before completion" } });
      note("item/started", { turnId: "t1", item: { type: "agentMessage", id: "a2", text: "" } });
      note("item/agentMessage/delta", { turnId: "t1", itemId: "a2", delta: "The tide chart is broken by the timezone." });
      note("item/completed", { turnId: "t1", item: { type: "agentMessage", id: "a2", text: "The tide chart is broken by the timezone." } });`,
  });
  const s = open();
  const { s: sk, got } = sink();
  await s.turn("Fix the tide chart", sk, new AbortController().signal);
  s.close();
  assert.deepEqual(got.withdrawn, ["a1"]);
  assert.ok(got.text.some(([, k]) => k === "a2"), "the whole answer stays");
});

test("An answer that completed before a stream retry is never taken back", async () => {
  const { open } = codex({
    turn: `note("item/agentMessage/delta", { turnId: "t1", itemId: "a1", delta: "Looking at the chart." });
      note("item/completed", { turnId: "t1", item: { type: "agentMessage", id: "a1", text: "Looking at the chart." } });
      note("error", { turnId: "t1", willRetry: true, error: { message: "stream disconnected before completion" } });
      note("item/completed", { turnId: "t1", item: { type: "agentMessage", id: "a2", text: "Fixed." } });`,
  });
  const s = open();
  const { s: sk, got } = sink();
  await s.turn("Fix the tide chart", sk, new AbortController().signal);
  s.close();
  assert.deepEqual(got.withdrawn, []);
});

test("A Codex command or change you declined reads as not done, not as failed", async () => {
  assert.equal(itemStatus({ status: "declined" }, true), "stopped");
  assert.equal(itemStatus({ status: "failed" }, true), "failed");
  assert.equal(itemStatus({ status: "completed", exitCode: 2 }, true), "failed");
  assert.equal(itemStatus({ status: "completed", exitCode: 0 }, true), "done");
  assert.equal(itemStatus({ status: "declined" }, false), "running");
  const { open } = codex({
    turn: `note("item/started", { turnId: "t1", item: { type: "commandExecution", id: "c1", command: "rm -rf build", status: "inProgress" } });
      note("item/completed", { turnId: "t1", item: { type: "commandExecution", id: "c1", command: "rm -rf build", status: "declined", exitCode: null, aggregatedOutput: null } });
      note("item/completed", { turnId: "t1", item: { type: "fileChange", id: "f1", status: "declined", changes: [{ path: "src/tide.ts", kind: { type: "update" } }] } });`,
  });
  const s = open();
  const { s: sk, got } = sink();
  await s.turn("Fix the tide chart", sk, new AbortController().signal);
  s.close();
  const last = (key: string) => got.tools.filter((t) => t.key === key).at(-1)!;
  assert.equal(last("c1").status, "stopped");
  assert.doesNotMatch(last("c1").output ?? "", /\[exit/);
  assert.equal(last("f1").status, "stopped");
});

test("A higher thinking level waits to reopen Codex while a subagent of its still works, and reopens once it has ended", async () => {
  // The turn sends an agent off and ends without waiting for it; the agent's own turn ends a little later.
  const { open } = codex({
    turn: `note("item/completed", { turnId: "t1", item: { type: "collabAgentToolCall", id: "spawn1", tool: "spawnAgent", senderThreadId: "root", receiverThreadIds: ["kid"], prompt: "Check the tide tables", agentsStates: {} } });
      setTimeout(() => send({ method: "turn/completed", params: { threadId: "kid", turn: { id: "k1", status: "completed", items: [] } } }), 400);`,
  });
  const s = open("medium");
  const { s: sk, got } = sink();
  await s.turn("Fix the tide chart", sk, new AbortController().signal);
  assert.equal(await s.update({ model: "default", effort: "xhigh", access: "edits" }), true, "kept: closing it would end the agent");
  assert.equal(s.owes(), true, "the raise is owed to the next turn");
  for (let i = 0; i < 200 && !got.tools.some((t) => t.key === "spawn1" && t.agent && (t.agent.state ?? t.status) !== "running"); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(await s.update({ model: "default", effort: "xhigh", access: "edits" }), false, "reopened once nothing runs");
  assert.equal(s.owes(), false);
  s.close();
});
