/*
  Five edges of the agent drivers, each failing before its fix: a follow-up sent while Claude Code compacts mid-turn, an ACP turn the
  agent cancelled by itself, an ACP agent's process ending with work in the background, an OpenCode subagent's own permission
  rules, and a Codex that can't start after an update. The agents are fakes: small Node scripts, the SDK's stand-in, a local server.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";

import { claude } from "../src/providers/claude.ts";
import { acpProvider, OWN_WAITS, LIVE_LOG, opencodeEnv, savedApprovalsOn } from "../src/providers/acp.ts";
import { codexUnstarted, CodexServerSession } from "../src/providers/codex-server.ts";
import { codex } from "../src/providers/codex.ts";
import { daemonConfigContent, OpenCodeDaemon, OpenCodeServerSession, subagentRules } from "../src/providers/opencode-server.ts";
import type { ApprovalRequest, OpenOptions, ToolUpdate, TurnSink, WakeTurn } from "../src/providers/types.ts";
import type { ProviderInfo } from "../../contracts/src/index.ts";
import { standIn, recorder as claudeRecorder, opts as claudeOpts, until, tick } from "./claude-sdk-stand-in.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const opts = (extra: Partial<OpenOptions> = {}) => ({ cwd: mkdtempSync(join(tmpdir(), "lc-edges-cwd-")), model: "default", effort: "medium", access: "edits", soul: "", guard: true, env: { ...process.env }, ...extra }) as OpenOptions;
const live = () => new AbortController().signal;

function recorder() {
  const r = { text: "", errors: [] as string[], notices: [] as string[], tools: [] as ToolUpdate[], cards: [] as ApprovalRequest[] };
  const sink = {
    text: (d: string) => void (r.text += d), reasoning: () => {}, tool: (u: ToolUpdate) => void r.tools.push(u), plan: () => {},
    approve: async (q: ApprovalRequest) => (r.cards.push(q), { allow: true }), ask: async () => null, propose: async () => ({ approve: true }),
    usage: () => {}, session: () => {}, notice: (text: string) => void r.notices.push(text), error: (m: string) => void r.errors.push(m), limited: () => {},
  } as unknown as TurnSink;
  return { r, sink };
}

/** A Node script that speaks ACP on its standard streams: `on` runs for each message, `m`, before the plain answers (`continue` ends it). */
function acpScript(on: string) {
  const dir = mkdtempSync(join(tmpdir(), "lc-edges-acp-"));
  const file = join(dir, "agent");
  writeFileSync(file, `#!/usr/bin/env node
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
const up = (u) => send({ method: "session/update", params: { sessionId: "s-1", update: u } });
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    ${on}
    if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
    else if (m.method === "session/new") send({ id: m.id, result: { sessionId: "s-1" } });
    else if (m.method === "session/prompt") send({ id: m.id, result: { stopReason: "end_turn" } });
    else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  }
});
`, { mode: 0o755 });
  return file;
}

const waitFor = async (ok: () => boolean, what: string, ms = 4000) => {
  for (const end = Date.now() + ms; !ok(); ) {
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};

test("claude: a follow-up sent while Claude Code compacts mid-turn goes as next, so it joins the same turn instead of cutting the compaction short", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(claudeOpts());
    const { sink } = claudeRecorder();
    const turn = s.turn("refactor the parser", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    const q = made[0];
    // Claude Code compacts on its own, between two steps of the turn.
    q.emit({ type: "system", subtype: "status", status: "compacting", uuid: "c1", session_id: "s" });
    await tick(10);
    assert.equal(await s.steer!("and keep the old names"), true);
    await until(() => q.sent.length === 2, "the steer went");
    assert.equal(q.sent[1].priority, "next", "now would abort the compaction and end the turn with the context still full");
    // A request in the middle of it says nothing of its end.
    q.emit({ type: "system", subtype: "status", status: "requesting", uuid: "c2", session_id: "s" });
    assert.equal(await s.steer!("and the tests"), true);
    await until(() => q.sent.length === 3, "the second steer went");
    assert.equal(q.sent[2].priority, "next");
    // Compacted: a steer cuts in at once again.
    q.emit({ type: "system", subtype: "status", status: null, compact_result: "success", uuid: "c3", session_id: "s" });
    q.emit({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: 190000, post_tokens: 20000 }, uuid: "c4", session_id: "s" });
    await tick(10);
    assert.equal(await s.steer!("one more thing"), true);
    await until(() => q.sent.length === 4, "the third steer went");
    assert.equal(q.sent[3].priority, "now");
    q.emit({ type: "result", subtype: "success", is_error: false, result: "", num_turns: 1, duration_ms: 1, duration_api_ms: 1, stop_reason: null, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {}, permission_denials: [], uuid: "r", session_id: "s", user_message_uuids: q.sent.map((m) => m.uuid) });
    await turn;
    s.close();
  } finally {
    restore();
  }
});

test("claude: a follow-up sent as next while compacting that Claude Code runs as a turn after the compaction's answer is your turn's, not one it began by itself", async () => {
  const { made, restore } = standIn();
  try {
    const woke: WakeTurn[] = [];
    const s = claude.open(claudeOpts({ wake: (w) => void woke.push(w) }));
    const { r, sink } = claudeRecorder();
    let ended = false;
    const turn = s.turn("refactor the parser", sink, new AbortController().signal).then(() => void (ended = true));
    await until(() => made[0]?.sent.length === 1, "your message went");
    const q = made[0];
    q.emit({ type: "system", subtype: "status", status: "compacting", uuid: "c1", session_id: "s" });
    await tick(10);
    assert.equal(await s.steer!("and keep the old names"), true);
    await until(() => q.sent.length === 2, "the steer went");
    q.emit({ type: "system", subtype: "status", status: null, compact_result: "success", uuid: "c2", session_id: "s" });
    // The model answers right after the compaction with no other step: Claude Code ends the turn, your follow-up still unread.
    q.emit({ type: "assistant", parent_tool_use_id: null, uuid: "a1", session_id: "s", message: { id: "m1", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: "Parser refactored." }] } });
    q.emit({ type: "result", subtype: "success", is_error: false, result: "Parser refactored.", num_turns: 1, duration_ms: 1, duration_api_ms: 1, stop_reason: null, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {}, permission_denials: [], uuid: "r1", session_id: "s", user_message_uuids: [q.sent[0].uuid], queued_turn_count: 0 });
    await tick(20);
    assert.equal(ended, false, "the follow-up is yet to be answered");
    // Then it runs the follow-up as a turn of its own: your message is its prompt.
    q.emit({ type: "assistant", parent_tool_use_id: null, uuid: "a2", session_id: "s", message: { id: "m2", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: "Old names kept." }] } });
    q.emit({ type: "result", subtype: "success", is_error: false, result: "Old names kept.", num_turns: 1, duration_ms: 1, duration_api_ms: 1, stop_reason: null, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {}, permission_denials: [], uuid: "r2", session_id: "s", user_message_uuids: [q.sent[1].uuid], queued_turn_count: 0 });
    await turn;
    assert.equal(woke.length, 0, "no turn offered as one Claude began by itself");
    assert.match(r.said.map((x) => x.text).join("|"), /Old names kept\./, "its answer is in your turn, after your follow-up");
    s.close();
  } finally {
    restore();
  }
});

test("claude: a follow-up sent as next while compacting never holds the turn open when Claude Code's result names only the message it began with", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(claudeOpts());
    const { sink } = claudeRecorder();
    let ended = false;
    const turn = s.turn("refactor the parser", sink, new AbortController().signal).then(() => void (ended = true));
    await until(() => made[0]?.sent.length === 1, "your message went");
    const q = made[0];
    q.emit({ type: "system", subtype: "status", status: "compacting", uuid: "c1", session_id: "s" });
    await tick(10);
    assert.equal(await s.steer!("and keep the old names"), true);
    await until(() => q.sent.length === 2, "the steer went");
    q.emit({ type: "system", subtype: "status", status: null, compact_result: "success", uuid: "c2", session_id: "s" });
    // An older Claude Code folds the follow-up into the turn and names only the turn's first message in its result.
    q.emit({ type: "result", subtype: "success", is_error: false, result: "Parser refactored, old names kept.", num_turns: 1, duration_ms: 1, duration_api_ms: 1, stop_reason: null, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {}, permission_denials: [], uuid: "r1", session_id: "s", user_message_uuid: q.sent[0].uuid, queued_turn_count: 0 });
    await until(() => ended, "the turn ended with its result");
    await turn;
    s.close();
  } finally {
    restore();
  }
});

test("acp: a turn the agent cancelled by itself ends the calls it still had under way as stopped, and says so, rather than reading them as done", async () => {
  const file = acpScript(`if (m.method === "session/prompt") {
    up({ sessionUpdate: "tool_call", toolCallId: "t1", title: "npm test", kind: "execute", status: "in_progress" });
    up({ sessionUpdate: "tool_call", toolCallId: "t2", title: "Read a.ts", kind: "read", status: "pending" });
    up({ sessionUpdate: "tool_call", toolCallId: "t3", title: "Read b.ts", kind: "read", status: "completed" });
    setTimeout(() => send({ id: m.id, result: { stopReason: "cancelled" } }), 30);
    continue;
  }`);
  const s = acpProvider("acp.fake" as ProviderInfo["id"], { label: "Fake", cmd: [file], login: "" }).open(opts());
  const { r, sink } = recorder();
  await s.turn("run the tests", sink, live());
  const last = (k: string) => r.tools.filter((u) => u.key === k).at(-1)!;
  assert.equal(last("t1").status, "stopped", "the command it had running didn't finish");
  assert.equal(last("t2").status, "stopped");
  assert.equal(last("t3").status, "done", "what had finished stays so");
  assert.ok(r.notices.some((n) => /cancelled this turn by itself/.test(n)), JSON.stringify(r.notices));
  await s.close();
});

test("acp: a turn that ends as cancelled after Liner Code said no to a step doesn't read as one the agent cancelled by itself", async () => {
  const file = acpScript(`if (m.method === "session/prompt") {
    globalThis.prompt = m.id;
    up({ sessionUpdate: "tool_call", toolCallId: "t1", title: "touch x", kind: "execute", status: "pending", rawInput: { command: "touch x" } });
    send({ id: 900, method: "session/request_permission", params: { sessionId: "s-1", toolCall: { toolCallId: "t1", title: "touch x", kind: "execute", rawInput: { command: "touch x" } }, options: [{ optionId: "ok", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }] } });
    continue;
  }
  if (m.id === 900 && m.result) { send({ id: globalThis.prompt, result: { stopReason: "cancelled" } }); continue; }`);
  const s = acpProvider("acp.fake" as ProviderInfo["id"], { label: "Fake", cmd: [file], login: "" }).open(opts());
  const { r, sink } = recorder();
  const answers: boolean[] = [];
  const no = { ...sink, approve: async () => (answers.push(false), { allow: false }) } as TurnSink;
  await s.turn("make x", no, live());
  assert.deepEqual(answers, [false], "the step was asked about and refused");
  assert.ok(!r.notices.some((n) => /cancelled this turn by itself/.test(n)), JSON.stringify(r.notices));
  assert.equal(r.tools.filter((u) => u.key === "t1").at(-1)?.status, "stopped", "the refused step still didn't run");
  await s.close();
});

test("acp: Stop still leaves the calls to the runtime, which says they were stopped: no notice that the agent cancelled by itself", async () => {
  const file = acpScript(`if (m.method === "session/prompt") {
    up({ sessionUpdate: "tool_call", toolCallId: "t1", title: "npm test", kind: "execute", status: "in_progress" });
    globalThis.waiting = m.id;
    continue;
  }
  if (m.method === "session/cancel") { send({ id: globalThis.waiting, result: { stopReason: "cancelled" } }); continue; }`);
  const s = acpProvider("acp.fake" as ProviderInfo["id"], { label: "Fake", cmd: [file], login: "" }).open(opts());
  const { r, sink } = recorder();
  const stop = new AbortController();
  const turn = s.turn("run the tests", sink, stop.signal);
  await waitFor(() => r.tools.length > 0, "the call began");
  stop.abort();
  await turn;
  assert.ok(!r.notices.some((n) => /by itself/.test(n)), JSON.stringify(r.notices));
  await s.close();
});

/** Hermes over ACP: a delegation whose agents went to the background, each with a live log under its own folder. */
function hermesWithLog(extra = "") {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "lc-edges-hermes-")));
  const dir = join(home, "cache", "delegation", "live", "deleg_1");
  mkdirSync(dir, { recursive: true });
  const log = join(dir, "task-0.log");
  writeFileSync(log, "10:02:14 tool     | -> read_file({'path': 'SECURITY.md'})\n");
  const dispatch = JSON.stringify({ status: "dispatched", mode: "background", count: 1, delegation_id: "deleg_1", live_transcripts: [log] });
  const file = acpScript(`${extra}
  if (m.method === "session/prompt") {
    const d = (u) => up({ toolCallId: "d1", title: "delegate_task: 1 task", kind: "execute", ...u });
    d({ sessionUpdate: "tool_call", status: "in_progress", content: [{ type: "content", content: { type: "text", text: "Delegating 1 task\\n\\n1. Review stored secrets" } }] });
    d({ sessionUpdate: "tool_call_update", status: "completed", content: [{ type: "content", content: { type: "text", text: ${JSON.stringify(dispatch)} } }] });
    send({ id: m.id, result: { stopReason: "end_turn" } });
    continue;
  }`);
  return { home, file };
}

test("acp: a Hermes agent at work in the background when Hermes's process ends by itself says on its row that it stopped, not that it works for hours", async () => {
  const was = { ...LIVE_LOG };
  Object.assign(LIVE_LOG, { everyMs: 30 });
  try {
    // It ends itself a little after its prompt has answered, as a crash would.
    const { home, file } = hermesWithLog(`if (m.method === "session/prompt") setTimeout(() => process.exit(3), 250);`);
    const s = acpProvider("hermes" as ProviderInfo["id"], { label: "Hermes", cmd: [file], login: "", detaches: true }).open(opts({ env: { ...process.env, HERMES_HOME: home } }));
    const { r, sink } = recorder();
    await s.turn("send an agent", sink, live());
    const row = () => r.tools.filter((u) => u.key === "d1#0").at(-1)!;
    await waitFor(() => row().agent?.steps?.length === 1, "its live log");
    assert.equal(row().agent?.state, "running");
    await waitFor(() => row().agent?.state !== "running", "its row settles once its process has gone");
    assert.equal(row().agent?.state, "stopped");
    assert.deepEqual(row().agent?.steps?.map((x) => x.status), ["failed"], "the step it had open ended with it");
    await s.close();
  } finally {
    Object.assign(LIVE_LOG, was);
  }
});

test("acp: a turn Hermes began by itself, with a step still open, ends when its process ends instead of running for good", async () => {
  const was = { ...OWN_WAITS };
  Object.assign(OWN_WAITS, { settleMs: 60, quietMs: 200, silentMs: 3000, tailMs: 20 });
  try {
    // After its turn it starts one of its own, a step under way, and then its process ends.
    const file = acpScript(`if (m.method === "session/prompt") {
      send({ id: m.id, result: { stopReason: "end_turn" } });
      setTimeout(() => up({ sessionUpdate: "tool_call", toolCallId: "own1", title: "read_file", kind: "read", status: "in_progress" }), 100);
      setTimeout(() => process.exit(3), 400);
      continue;
    }`);
    const wakes: WakeTurn[] = [];
    const s = acpProvider("hermes" as ProviderInfo["id"], { label: "Hermes", cmd: [file], login: "", detaches: true }).open(opts({ wake: (w) => void wakes.push(w) }));
    await s.turn("go", recorder().sink, live());
    await waitFor(() => wakes.length === 1, "its own turn is offered");
    const own = recorder();
    const ran = wakes[0].run(own.sink, live());
    const how = await Promise.race([ran.then(() => "ended"), new Promise((r) => setTimeout(() => r("still running"), 2500))]);
    assert.equal(how, "ended", "an open step kept it running though nothing could end that step any more");
    assert.ok(own.r.notices.some((n) => /ended before this turn of its own did/.test(n)), JSON.stringify(own.r.notices));
    assert.equal(wakes[0].pending(), false);
    await s.close();
  } finally {
    Object.assign(OWN_WAITS, was);
  }
});

test("opencode: a subagent's rules are its lead's, then only the denies its own session had, so OpenCode's allows for it go", () => {
  const lead = [
    { action: "*", resource: "*", effect: "ask" as const },
    { action: "liner_*", resource: "*", effect: "deny" as const },
    { action: "subagent*", resource: "*", effect: "allow" as const },
  ];
  const own = [
    { action: "liner_*", resource: "*", effect: "deny" as const },
    { action: "shell", resource: "*", effect: "allow" as const },
    { action: "*", resource: "*", effect: "allow" as const },
    { action: "subagent", resource: "*", effect: "deny" as const },
  ];
  const rules = subagentRules(lead, own);
  assert.deepEqual(rules, [...lead, { action: "subagent", resource: "*", effect: "deny" }]);
  // Written again over its own, nothing changes.
  assert.deepEqual(subagentRules(lead, rules), rules);
});

/** A small OpenCode 2 server: SSE, sessions kept with their permissions, a prompt that starts a subagent with rules of its own. */
async function openCodeServer() {
  const requests: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  const clients = new Set<ServerResponse>();
  const sessions: Record<string, Record<string, unknown>> = {};
  /** Sessions whose rules it won't take: a PATCH of one answers 500. */
  const refuses = new Set<string>();
  /** What `GET /api/config` lists: the settings documents it read, lowest priority first. */
  const said = { config: [] as unknown[] };
  let n = 1;
  const emit = (type: string, data: Record<string, unknown>) => {
    for (const res of clients) res.write(`data: ${JSON.stringify({ id: `e${n++}`, type, data })}\n\n`);
  };
  const json = (res: ServerResponse, v: unknown) => (res.writeHead(200, { "content-type": "application/json" }), res.end(JSON.stringify(v)));
  const read = (req: IncomingMessage) => new Promise<Record<string, unknown> | undefined>((ok) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => ok(raw ? JSON.parse(raw) : undefined));
  });
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Basic ${Buffer.from("opencode:pw").toString("base64")}`) return void (res.writeHead(401), res.end());
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (req.method === "GET" && path === "/api/event") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ type: "server.connected", data: {} })}\n\n`);
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    const body = await read(req);
    requests.push({ method: req.method ?? "GET", path, ...(body ? { body } : {}) });
    if (path === "/api/info") return json(res, { version: "2.4.2" });
    if (req.method === "GET" && path === "/api/config") return json(res, said.config);
    if (path === "/api/session/active") return json(res, { data: {} });
    if (path === "/api/permission/request" || path === "/api/form" || path === "/api/experimental/job" || path === "/api/mcp") return json(res, { data: [] });
    if (req.method === "POST" && path === "/api/session") {
      const id = `ses_${n++}`;
      sessions[id] = { id, permissions: body?.permissions ?? [] };
      return json(res, { data: sessions[id] });
    }
    const one = /^\/api\/session\/([^/]+)$/.exec(path);
    if (one && req.method === "GET") {
      const s = sessions[decodeURIComponent(one[1])];
      return s ? json(res, { data: s }) : void (res.writeHead(404), res.end());
    }
    if (one && req.method === "PATCH") {
      if (refuses.has(decodeURIComponent(one[1]))) return void (res.writeHead(500), res.end());
      const s = sessions[decodeURIComponent(one[1])];
      if (s && body?.permissions) s.permissions = body.permissions;
      return void (res.writeHead(204), res.end());
    }
    const prompt = /^\/api\/session\/([^/]+)\/prompt$/.exec(path);
    if (prompt) {
      const sid = decodeURIComponent(prompt[1]);
      json(res, { data: { id: `msg_${n++}` } });
      // OpenCode makes a subagent's session with the lead's denies, a deny of its own, and the allows your config's
      // experimental.primary_tools names.
      const lead = (sessions[sid].permissions as { effect: string }[]).filter((r) => r.effect === "deny");
      sessions.kid_1 = { id: "kid_1", parentID: sid, permissions: [...lead, { action: "shell", resource: "*", effect: "allow" }, { action: "edit", resource: "*", effect: "allow" }, { action: "subagent", resource: "*", effect: "deny" }] };
      setTimeout(() => emit("session.created", { sessionID: "kid_1", parentID: sid, title: "Look", agent: "general" }), 10);
      return;
    }
    if (/\/inbox$/.test(path)) return json(res, { data: [] });
    res.writeHead(204);
    res.end();
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    requests,
    sessions,
    refuses,
    said,
    emit,
    close: () => {
      for (const r of clients) r.destroy();
      server.closeAllConnections();
      return new Promise<void>((ok) => server.close(() => ok()));
    },
  };
}

test("opencode: a subagent's session is held to its lead's rules, so at Read only a step OpenCode allowed it by itself still asks", async () => {
  const m = await openCodeServer();
  const d = await OpenCodeDaemon.connect(m.url, "pw");
  try {
    const s = new OpenCodeServerSession(opts({ access: "read" }), async () => d);
    s.settleMs = 0;
    const turn = s.turn("look around", recorder().sink, live());
    await waitFor(() => m.requests.some((r) => r.method === "PATCH" && r.path === "/api/session/kid_1"), "the subagent's rules were written");
    const lead = Object.keys(m.sessions).find((k) => k !== "kid_1")!;
    const kid = m.sessions.kid_1.permissions as { action: string; resource: string; effect: string }[];
    // The last rule that fits wins, as OpenCode reads them.
    const decide = (action: string) => [...kid].reverse().find((r) => r.action === "*" || r.action === action || (r.action.endsWith("*") && action.startsWith(r.action.slice(0, -1))))?.effect;
    assert.equal(decide("shell"), "ask", "its own allow would have run a command unasked at Read only");
    assert.equal(decide("edit"), "ask");
    assert.equal(decide("subagent"), "deny", "the deny its own session had stays");
    assert.deepEqual(kid.slice(0, (m.sessions[lead].permissions as unknown[]).length), m.sessions[lead].permissions, "the lead's rules come first, whole");
    m.emit("session.execution.succeeded", { sessionID: "kid_1" });
    m.emit("session.execution.succeeded", { sessionID: lead });
    await turn;
    s.close();
  } finally {
    d.shutdown();
    await m.close();
  }
});

test("opencode: a subagent whose session won't take the lead's rules, tried twice, is stopped and refused every ask, even at Full", async () => {
  const m = await openCodeServer();
  m.refuses.add("kid_1");
  const d = await OpenCodeDaemon.connect(m.url, "pw");
  try {
    const s = new OpenCodeServerSession(opts({ access: "full" }), async () => d);
    s.settleMs = 0;
    const { r, sink } = recorder();
    const turn = s.turn("look around", sink, live());
    await waitFor(() => m.requests.some((q) => q.method === "POST" && q.path === "/api/session/kid_1/interrupt"), "the subagent was stopped");
    assert.equal(m.requests.filter((q) => q.method === "PATCH" && q.path === "/api/session/kid_1").length, 2, "tried once more before giving up");
    assert.ok(r.notices.some((x) => /wouldn't hold a subagent/.test(x)), JSON.stringify(r.notices));
    // An ask it makes after that is refused, though Full would let the lead's through.
    m.emit("permission.asked", { id: "per_1", sessionID: "kid_1", action: "shell", resources: ["ls"], metadata: {} });
    await waitFor(() => m.requests.some((q) => q.path === "/api/session/kid_1/permission/per_1/reply"), "its ask was answered");
    assert.equal(m.requests.find((q) => q.path === "/api/session/kid_1/permission/per_1/reply")?.body?.decision, "reject");
    const lead = Object.keys(m.sessions).find((k) => k !== "kid_1")!;
    m.emit("session.execution.succeeded", { sessionID: "kid_1" });
    m.emit("session.execution.succeeded", { sessionID: lead });
    await turn;
    s.close();
  } finally {
    d.shutdown();
    await m.close();
  }
});

/**
  A fake `codex` launcher whose platform package is gone, as npm leaves it after an update that didn't finish: Node throws at once.
  Its throw sits on one line with the package in a template, as npm's launcher has it, so Node quotes that source line above the error.
*/
function brokenCodex() {
  const dir = mkdtempSync(join(tmpdir(), "lc-edges-codex-"));
  const file = join(dir, "codex");
  writeFileSync(file, `#!/usr/bin/env node
process.stdin.resume();
const platformPackage = "@openai/codex-darwin-arm64";
throw new Error(\`Missing optional dependency \${platformPackage}. Reinstall Codex: npm install -g @openai/codex@latest\`);
`, { mode: 0o755 });
  return file;
}

test("codex: an app server that can't start after an update says why in plain words, not the last lines of Node's stack trace", async () => {
  const s = new CodexServerSession(opts({ env: { ...process.env, LINER_BIN_CODEX: brokenCodex() } }));
  const failed = await s.turn("hi", recorder().sink, live()).then(() => "", (e: Error) => e.message);
  assert.match(failed, /missing @openai\/codex-darwin-arm64/);
  assert.match(failed, /npm install -g @openai\/codex@latest/);
  assert.doesNotMatch(failed, /Node\.js v|\bat |\$\{|throw new/, failed);
  s.close();
});

test("codex: codex exec that can't start after an update says why in plain words too", async () => {
  const s = codex.open(opts({ env: { ...process.env, LINER_BIN_CODEX: brokenCodex() } }));
  const failed = await s.turn("hi", recorder().sink, live()).then(() => "", (e: Error) => e.message);
  assert.match(failed, /missing @openai\/codex-darwin-arm64/);
  assert.doesNotMatch(failed, /Node\.js v|\$\{|throw new/, failed);
  s.close();
});

test("codex: each way Codex fails to start reads as what most likely happened", () => {
  const env = { HOME: "/Users/someone" };
  const say = (stderr: string, code: number | null = 1, spawned?: { code?: string; message: string }) => codexUnstarted({ stderr, code, env, spawned });
  assert.match(say("env: node: No such file or directory", 127), /runs on node, which isn't on the PATH/);
  assert.match(say("error: unrecognized subcommand 'app-server'\n\nUsage: codex [OPTIONS]"), /has no app server/);
  const stack = "node:internal/modules/cjs/loader:1228\n  throw err;\n  ^\n\nError: Cannot find module '/Users/someone/.npm/lib/codex.js'\n    at Module._resolveFilename (node:internal/modules/cjs/loader:1225:15)\n\nNode.js v24.1.0";
  assert.equal(say(stack), "Codex couldn't start: Error: Cannot find module '~/.npm/lib/codex.js'. If Codex was just updated, the update may not have finished: install it again, then send your message again.");
  assert.match(say("", null, { code: "ENOENT", message: "spawn codex ENOENT" }), /isn't where it was/);
  assert.match(say("", 1), /exit code 1\) without saying why/);
  assert.equal(say("Error: config.toml: unknown field `x`"), "Codex couldn't start: Error: config.toml: unknown field `x`");
});

test("codex: a launcher's quoted source line is not read as what it said: the error line Node prints is, and a part it can't name goes unnamed", () => {
  const env = { HOME: "/Users/someone" };
  const say = (stderr: string) => codexUnstarted({ stderr, code: 1, env });
  const source = "    throw new Error(`Missing optional dependency ${platformPackage}. Reinstall Codex: npm install -g @openai/codex@latest`);";
  const printed = `/Users/someone/.npm/lib/node_modules/@openai/codex/bin/codex.js:100\n${source}\n    ^\n\nError: Missing optional dependency @openai/codex-darwin-arm64. Reinstall Codex: npm install -g @openai/codex@latest\n    at file:///Users/someone/.npm/lib/node_modules/@openai/codex/bin/codex.js:100:11\n\nNode.js v24.1.0`;
  assert.equal(say(printed), "Codex can't start: its install is missing @openai/codex-darwin-arm64, a part it needs, as happens when an update doesn't finish. Install it again: npm install -g @openai/codex@latest.");
  assert.equal(say(`codex.js:100\n${source}\n    ^`), "Codex can't start: its install is missing a part it needs, as happens when an update doesn't finish. Install it again: npm install -g @openai/codex@latest.");
});

/** OpenCode 2's policy that keeps saved approvals out: a step you once answered "always" to in OpenCode is asked again. */
const SAVED_OFF = { action: "experimental.permission.save", resource: "*", effect: "deny" };

test("opencode: the server Liner Code starts doesn't apply approvals saved in OpenCode, so a saved always can't turn the level's ask into an allow", () => {
  const plain = JSON.parse(daemonConfigContent({}));
  assert.deepEqual(plain.policies?.at(-1), SAVED_OFF, "OpenCode 2.4.6 applies a project's saved allows to any step its rules ask about, unless a policy denies saving");
  // An endpoint's own settings stay, and its policies come first: the last policy that fits wins.
  const endpoint = { provider: { x: { npm: "@ai-sdk/openai-compatible" } }, experimental: { mcp_timeout: 5 }, policies: [{ action: "provider.use", resource: "x", effect: "allow" }] };
  const kept = JSON.parse(daemonConfigContent({ OPENCODE_CONFIG_CONTENT: JSON.stringify(endpoint) }));
  assert.deepEqual(kept.provider, endpoint.provider);
  assert.deepEqual(kept.experimental, endpoint.experimental);
  assert.deepEqual(kept.policies, [...endpoint.policies, SAVED_OFF]);
  assert.equal(kept.permission["*"], "ask");
});

test("opencode: an OpenCode session over ACP doesn't apply approvals saved in OpenCode either, and keeps its review command and an endpoint's settings", () => {
  const cwd = mkdtempSync(join(tmpdir(), "lc-edges-oc-"));
  const home = mkdtempSync(join(tmpdir(), "lc-edges-home-"));
  const env = { HOME: home, XDG_CONFIG_HOME: join(home, ".config"), OPENCODE_CONFIG_CONTENT: JSON.stringify({ experimental: { mcp_timeout: 5, policies: [{ action: "provider.use", resource: "x", effect: "allow" }] } }) };
  const config = JSON.parse(opencodeEnv(cwd, env).OPENCODE_CONFIG_CONTENT);
  assert.deepEqual(config.experimental.policies, [{ action: "provider.use", resource: "x", effect: "allow" }, SAVED_OFF]);
  assert.equal(config.experimental.continue_loop_on_deny, true);
  assert.ok(config.experimental.mcp_timeout >= 5);
  assert.equal(config.command?.review?.subtask, false, "review stays in the session");
});

// In the level names the person sees (ACCESS_NAMES): it stops every level below Full access, Auto and Manual too.
const SAVED_ON = /Your OpenCode config lets approvals saved in OpenCode skip Liner Code's asks \(a policy allowing experimental\.permission\.save\), so no level below Full access can hold\. Remove that policy, or use Full access\./;
const saveAllow = { action: "experimental.permission.save", resource: "*", effect: "allow" };

test("opencode: saved approvals are back on only when an allow of yours is read after Liner Code's deny of them all, as OpenCode turns its documents around", () => {
  // Documents lowest priority first; Liner Code's settings are the highest.
  assert.equal(savedApprovalsOn([[], [SAVED_OFF]]), false);
  assert.equal(savedApprovalsOn([[saveAllow], [SAVED_OFF]]), true, "your global file's allow stands over the deny handed over last");
  assert.equal(savedApprovalsOn([[{ ...saveAllow, resource: "shell:*" }], [SAVED_OFF]]), true, "for what it names");
  assert.equal(savedApprovalsOn([[saveAllow, SAVED_OFF]]), false, "within one document the last policy wins: an endpoint's allow before Liner Code's deny is overruled");
  assert.equal(savedApprovalsOn([[SAVED_OFF, saveAllow]]), true);
  assert.equal(savedApprovalsOn([[{ action: "experimental.tool.auto", resource: "*", effect: "allow" }], [SAVED_OFF]]), false, "an allow of auto never turns an ask into an allow");
  assert.equal(savedApprovalsOn([[saveAllow]]), true);
});

test("opencode: below Full a turn won't run when your OpenCode config puts saved approvals back, and says so; at Full it runs", async () => {
  const m = await openCodeServer();
  m.said.config = [
    { type: "directory", path: "/cfg/opencode" },
    { type: "document", path: "/cfg/opencode/opencode.json", info: { policies: [saveAllow] } },
    { type: "document", info: { permissions: [{ action: "*", resource: "*", effect: "ask" }], policies: [SAVED_OFF] } },
  ];
  const d = await OpenCodeDaemon.connect(m.url, "pw");
  try {
    for (const access of ["read", "edits"] as const) {
      const s = new OpenCodeServerSession(opts({ access }), async () => d);
      s.settleMs = 0;
      const failed = await s.turn("look around", recorder().sink, live()).then(() => "", (e: Error) => e.message);
      assert.match(failed, SAVED_ON, access);
      s.close();
    }
    assert.ok(!m.requests.some((r) => /\/prompt$/.test(r.path)), "nothing was sent to the model");
    const full = new OpenCodeServerSession(opts({ access: "full" }), async () => d);
    full.settleMs = 0;
    const turn = full.turn("look around", recorder().sink, live());
    await waitFor(() => m.requests.some((r) => /\/prompt$/.test(r.path)), "Full sends the message");
    const lead = decodeURIComponent(/^\/api\/session\/([^/]+)\/prompt$/.exec(m.requests.find((r) => /\/prompt$/.test(r.path))!.path)![1]);
    m.emit("session.execution.succeeded", { sessionID: "kid_1" });
    m.emit("session.execution.succeeded", { sessionID: lead });
    await turn;
    full.close();
  } finally {
    d.shutdown();
    await m.close();
  }
});

test("opencode over ACP: below Full a turn won't run when your OpenCode config puts saved approvals back, and says so; at Full it runs", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-edges-home-"));
  const cfg = join(home, "cfg", "opencode");
  mkdirSync(cfg, { recursive: true });
  writeFileSync(join(cfg, "opencode.json"), JSON.stringify({ experimental: { policies: [saveAllow] } }));
  const file = acpScript("");
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, "cfg") };
  delete env.OPENCODE_CONFIG_CONTENT;
  delete env.OPENCODE_CONFIG;
  const p = acpProvider("acp.fake" as ProviderInfo["id"], { label: "OpenCode", cmd: [file, "opencode"], login: "" });
  for (const access of ["read", "edits"] as const) {
    const s = p.open(opts({ access, env }));
    const failed = await s.turn("look around", recorder().sink, live()).then(() => "", (e: Error) => e.message);
    assert.match(failed, SAVED_ON, access);
    await s.close();
  }
  const full = p.open(opts({ access: "full", env }));
  await full.turn("look around", recorder().sink, live());
  await full.close();
});
