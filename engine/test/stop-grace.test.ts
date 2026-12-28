/*
  Stop's give-up, as a real-tool run before 0.2.9 found it (each tool's processes frozen with SIGSTOP during a model stream, then
  Stop): Claude Code that never answers the interrupt is ended at its own wait, with all below it, and the next message resumes
  in a new process; Codex's turn ends only once Codex answers the interrupt, so one that never does is closed by the runtime's
  grace and resumed; an ACP agent's close ends what left its process group; the notice names the tool, not an endpoint; a
  finished Codex command keeps the tail of its output only. Then Stop around the turn's edges: a steer it overtakes, a tool that
  froze before the turn could begin, a snapshot still being taken, and a message the tool never heard. Stand-ins and small Node
  scripts play the tools. Run with `node --test test/stop-grace.test.ts`.
*/
import { testHome } from "./claude-sdk-stand-in.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ProviderInfo } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { RUN_ENV, run } from "../src/exec.ts";
import { acpProvider } from "../src/providers/acp.ts";
import { claude, sdk, waits } from "../src/providers/claude.ts";
import { CodexServerSession } from "../src/providers/codex-server.ts";
import { ResumeFailed, type OpenOptions, type Provider, type ProviderSession, type TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string, ms = 5000) {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await tick(20);
  assert.ok(ok(), what);
}
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const opts = (extra: Partial<OpenOptions> = {}) => ({ home: testHome, cwd: tmpdir(), model: "default", effort: "medium", access: "edits", soul: "", guard: true, env: { PATH: process.env.PATH ?? "" }, ...extra }) as OpenOptions;
function recorder() {
  const r = { text: "", notices: [] as string[], errors: [] as string[], sessions: [] as string[], tools: [] as { key: string; status?: string; output?: string }[] };
  const sink = {
    text: (d: string) => void (r.text += d), reasoning: () => {}, tool: (u: { key: string; status?: string; output?: string }) => void r.tools.push(u), plan: () => {},
    approve: async () => ({ allow: true }), ask: async () => null, propose: async () => ({ approve: true }),
    usage: () => {}, session: (id: string) => void r.sessions.push(id), notice: (m: string) => void r.notices.push(m), error: (m: string) => void r.errors.push(m), limited: () => {},
  } as unknown as TurnSink;
  return { r, sink };
}
/** A Node script at `name` that reads JSON lines and runs `on` for each (`m`), logging each to FAKE_LOG. */
function script(name: string, on: string) {
  const dir = mkdtempSync(join(tmpdir(), "lc-grace-"));
  const file = join(dir, name);
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ pid: process.pid, ...m }) + "\\n");
    ${on}
  }
});
`, { mode: 0o755 });
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  const read = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { pid: number; method?: string; id?: number; params?: Record<string, unknown> });
  return { file, log, dir, read };
}

// ————— 1. Claude Code that never answers the interrupt —————

type Stand = { sent: SDKUserMessage[]; options: Record<string, unknown>; returned: boolean; pids: number[] };
/**
  The SDK's query() replaced: each query is a stand-in Claude Code with a real process (and a process of its own below it, in a
  group of its own), said to the session as the SDK says it spawned one. `answers`: whether its interrupt is answered.
*/
function standIn(answers: (n: number) => boolean) {
  const made: Stand[] = [];
  const saved = sdk.query;
  sdk.query = (({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options: Record<string, unknown> }) => {
    const n = made.length;
    const out: unknown[] = [];
    let wake: (() => void) | null = null;
    let ended = false;
    const emit = (m: unknown) => (out.push(m), wake?.());
    const s: Stand = { sent: [], options, returned: false, pids: [] };
    made.push(s);
    // Its process, with one below it that left its group: both carry its environment, as Claude Code's would.
    const kid = `const c = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: true }); console.log(c.pid); setInterval(() => {}, 1000)`;
    const proc = spawn(process.execPath, ["-e", kid], { env: options.env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "ignore"] });
    s.pids.push(proc.pid!);
    proc.stdout.setEncoding("utf8");
    proc.stdout.once("data", (d: string) => s.pids.push(Number(d.trim())));
    (options.onProcessSpawned as ((pid: number) => void) | undefined)?.(proc.pid!);
    void (async () => {
      for await (const m of prompt) {
        s.sent.push(m);
        emit({ type: "system", subtype: "init", session_id: "sess-1", uuid: `i${n}` });
        // The first hangs mid-answer; the next answers.
        if (n > 0) {
          emit({ type: "stream_event", parent_tool_use_id: null, uuid: "a", session_id: "sess-1", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
          emit({ type: "stream_event", parent_tool_use_id: null, uuid: "a", session_id: "sess-1", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Back." } } });
          emit({ type: "result", subtype: "success", is_error: false, result: "", num_turns: 1, duration_ms: 1, duration_api_ms: 1, stop_reason: null, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {}, permission_denials: [], uuid: "r", session_id: "sess-1", user_message_uuids: [m.uuid] });
        }
      }
    })();
    return {
      async *[Symbol.asyncIterator]() {
        while (!ended) {
          if (out.length) yield out.shift();
          else await new Promise<void>((r) => (wake = r));
        }
      },
      initializationResult: async () => ({}),
      interrupt: () => (answers(n) ? Promise.resolve() : new Promise<void>(() => {})),
      stopTask: async () => {},
      setPermissionMode: async () => {},
      setModel: async () => {},
      return: async () => {
        s.returned = true;
        ended = true;
        wake?.();
        // The SDK's own close ends a process that reads its input; this one never would.
        return { done: true, value: undefined };
      },
    };
  }) as unknown as typeof sdk.query;
  return {
    made,
    restore: () => {
      sdk.query = saved;
      for (const s of made) for (const pid of s.pids) if (alive(pid)) process.kill(pid, "SIGKILL");
    },
  };
}

test("claude: Stop that Claude Code never answers ends its process and what is below it, says so, and the next message resumes in a new one", async () => {
  const stand = standIn((n) => n > 0);
  const was = waits.stop;
  waits.stop = 150;
  try {
    const s = claude.open(opts());
    const { r, sink } = recorder();
    const ac = new AbortController();
    const first = s.turn("the stopped one", sink, ac.signal);
    await until(() => stand.made[0]?.sent.length === 1 && stand.made[0].pids.length === 2 && r.sessions.length === 1, "the message went, and its process runs");
    const [pid, kid] = stand.made[0].pids;
    // Frozen: it hears nothing, a SIGTERM included, until it's continued.
    process.kill(pid, "SIGSTOP");
    process.kill(kid, "SIGSTOP");
    const at = Date.now();
    ac.abort();
    await first;
    assert.ok(Date.now() - at < 1500, `the turn ended ${Date.now() - at} ms after Stop`);
    assert.deepEqual(r.notices, ["Claude Code hadn't stopped 1 second after Stop, so Liner Code ended it. It picks up again on your next message."]);
    // A message sent meanwhile waits for the old process to be gone, then goes to a new one, which resumes the session.
    const next = recorder();
    await s.turn("again", next.sink, new AbortController().signal);
    assert.equal(alive(pid), false, "the frozen process is gone");
    assert.equal(alive(kid), false, "and what it started, though it left its group");
    assert.equal(stand.made[0].returned, true, "the SDK's query is let go");
    assert.equal(stand.made.length, 2, "a new process");
    assert.equal(stand.made[1].options.resume, "sess-1", "on the same session");
    assert.notEqual((stand.made[1].options.env as Record<string, string>)[RUN_ENV], (stand.made[0].options.env as Record<string, string>)[RUN_ENV], "each process with its own marker");
    assert.deepEqual(stand.made[0].sent.length, 1, "nothing more went to the old one");
    assert.equal(stand.made[1].sent.length, 1, "and the stopped message never goes again");
    assert.match(JSON.stringify(stand.made[1].sent[0].message.content), /again/);
    assert.equal(next.r.text, "Back.");
    await s.close();
  } finally {
    waits.stop = was;
    stand.restore();
  }
});

test("claude: Stop that Claude Code answers but doesn't end in time keeps its process, as before", async () => {
  const stand = standIn(() => true);
  const was = waits.stop;
  waits.stop = 100;
  try {
    const s = claude.open(opts());
    const { r, sink } = recorder();
    const ac = new AbortController();
    const first = s.turn("go", sink, ac.signal);
    await until(() => stand.made[0]?.sent.length === 1 && r.sessions.length === 1, "the message went");
    ac.abort();
    await first;
    assert.deepEqual(r.notices, [], "nothing to say");
    assert.equal(stand.made[0].returned, false, "its process is kept");
    await s.close();
  } finally {
    waits.stop = was;
    stand.restore();
  }
});

// ————— 2. Codex: the turn ends once Codex answers the interrupt —————

/** A Codex app server: the first thread's turn runs until it's interrupted; FAKE_FREEZE: it freezes (SIGSTOP) as it's asked. A thread resumed answers at once. */
const CODEX = `
switch (m.method) {
  case "initialize": send({ id: m.id, result: {} }); break;
  case "thread/start": send({ id: m.id, result: { thread: { id: "t-1" } } }); break;
  case "thread/resume": global.resumed = true; send({ id: m.id, result: { thread: { id: m.params.threadId } } }); break;
  case "turn/start":
    send({ id: m.id, result: { turn: { id: "turn-" + process.pid } } });
    if (global.resumed) setTimeout(() => { send({ method: "item/agentMessage/delta", params: { threadId: "t-1", turnId: "turn-" + process.pid, itemId: "a", delta: "Back." } }); send({ method: "turn/completed", params: { threadId: "t-1", turn: { id: "turn-" + process.pid, status: "completed" } } }); }, 20);
    break;
  case "turn/interrupt":
    if (process.env.FAKE_FREEZE) process.kill(process.pid, "SIGSTOP");
    send({ id: m.id, result: {} });
    send({ method: "turn/completed", params: { threadId: "t-1", turn: { id: m.params.turnId, status: "interrupted" } } });
    break;
  default: if (m.id !== undefined) send({ id: m.id, result: {} });
}`;

test("codex: Stop ends the turn as soon as Codex answers the interrupt", async () => {
  const fake = script("codex", CODEX);
  const s = new CodexServerSession(opts({ env: { ...process.env, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log } }));
  const { sink } = recorder();
  const ac = new AbortController();
  const turn = s.turn("go", sink, ac.signal);
  await until(() => fake.read().some((m) => m.method === "turn/start"), "the turn started");
  await tick(50);
  const at = Date.now();
  ac.abort();
  await turn;
  assert.ok(Date.now() - at < 1000, `ended ${Date.now() - at} ms after Stop`);
  assert.ok(fake.read().some((m) => m.method === "turn/interrupt"));
  await s.close();
});

test("codex: a frozen app server keeps the turn until the runtime's grace closes it; the notice names Codex, and the next message resumes the thread in a new one", async () => {
  const fake = script("codex", CODEX);
  const saved = providers.codex;
  const codexHere: Provider = { id: "codex", detect: saved.detect, open: (o) => new CodexServerSession({ ...o, env: { ...o.env, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log, FAKE_FREEZE: "1" } }) };
  providers.codex = codexHere;
  const home = mkdtempSync(join(tmpdir(), "lc-grace-home-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-grace-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@codex:gpt-6-luna", status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  const runtime = new Runtime(store, process.env);
  // Its detected name is "Codex CLI"; the notice says the tool's own.
  runtime.providerInfo = [{ id: "codex", label: "Codex CLI", available: true, adapter: true, login: "", models: [{ id: "gpt-6-luna", label: "gpt-6-luna", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true } } as ProviderInfo];
  runtime.doingMs = 0;
  runtime.stopGraceMs = 300;
  try {
    const first = runtime.send("t", "go");
    await until(() => fake.read().some((m) => m.method === "turn/start"), "the turn started");
    const pid = fake.read().find((m) => m.method === "turn/start")!.pid;
    await tick(50);
    runtime.stop("t");
    await first;
    await until(() => store.thread("t").status !== "running", "the turn ended");
    const notices = store.timeline("t").flatMap((x) => (x.kind === "notice" ? [x.text] : []));
    assert.ok(notices.includes("Codex hadn't stopped 1 second after Stop, so Liner Code ended it. It picks up again on your next message."), notices.join(" | "));
    await until(() => !alive(pid), "the frozen app server is gone");
    await runtime.send("t", "again");
    await until(() => store.thread("t").status === "done", "the next message ran");
    const resumed = fake.read().find((m) => m.method === "thread/resume");
    assert.ok(resumed && resumed.pid !== pid, "in a new process");
    assert.equal(resumed?.params?.threadId, "t-1", "on the same thread");
    assert.ok(store.timeline("t").some((x) => x.kind === "text" && /Back\./.test(x.text)), "which answered");
  } finally {
    providers.codex = saved;
    await runtime.shutdown();
  }
});

test("codex: a finished command keeps only the end of a long output, as while it ran", async () => {
  const long = "x".repeat(30000) + "y".repeat(20000);
  const fake = script("codex", `
switch (m.method) {
  case "initialize": send({ id: m.id, result: {} }); break;
  case "thread/start": send({ id: m.id, result: { thread: { id: "t-1" } } }); break;
  case "turn/start": {
    send({ id: m.id, result: { turn: { id: "turn-1" } } });
    const at = { threadId: "t-1", turnId: "turn-1" };
    send({ method: "item/completed", params: { ...at, item: { id: "c1", type: "commandExecution", command: "make", status: "completed", exitCode: 0, aggregatedOutput: ${JSON.stringify(long)} } } });
    send({ method: "turn/completed", params: { threadId: "t-1", turn: { id: "turn-1", status: "completed" } } });
    break;
  }
  default: if (m.id !== undefined) send({ id: m.id, result: {} });
}`);
  const s = new CodexServerSession(opts({ env: { ...process.env, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log } }));
  const { r, sink } = recorder();
  await s.turn("go", sink, new AbortController().signal);
  await s.close();
  const row = r.tools.filter((u) => u.key === "c1").at(-1);
  assert.equal(row?.status, "done");
  assert.equal(row?.output, long.slice(-20000));
});

// ————— 3. An ACP agent's close ends what left its group —————

test("acp: a close ends the agent's process and what it started in a group of its own, frozen ones too", async () => {
  const fake = script("agent", `
switch (m.method) {
  case "initialize": send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } }); break;
  case "session/new": send({ id: m.id, result: { sessionId: "s1" } }); break;
  case "session/prompt": {
    // As opencode acp starts opencode serve: a process of its own group.
    const c = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: true });
    fs.writeFileSync(process.env.FAKE_PIDS, JSON.stringify([process.pid, c.pid]));
    send({ id: m.id, result: { stopReason: "end_turn" } });
    break;
  }
  default: if (m.id !== undefined) send({ id: m.id, result: {} });
}`);
  const pids = join(fake.dir, "pids.json");
  const s = acpProvider("acp.fake", { label: "Fake", cmd: [fake.file], login: "" }).open(opts({ env: { ...process.env, FAKE_LOG: fake.log, FAKE_PIDS: pids } }));
  let both: number[] = [];
  try {
    await s.turn("go", recorder().sink, new AbortController().signal);
    both = JSON.parse(readFileSync(pids, "utf8")) as number[];
    for (const pid of both) process.kill(pid, "SIGSTOP");
    await s.close();
    await until(() => both.every((pid) => !alive(pid)), "the agent and what it started are gone");
  } finally {
    for (const pid of both) if (alive(pid)) process.kill(pid, "SIGKILL");
  }
});

// ————— 4. The notice names the tool —————

test("Stop's notice names the tool an API endpoint runs on, not the endpoint", async () => {
  const id = "opencode.fake-chat" as ProviderInfo["id"];
  let started = false;
  const hang: Provider = { id, detect: async () => ({}) as ProviderInfo, open: () => ({ close: () => {}, turn: () => ((started = true), new Promise<void>(() => {})) }) };
  const saved = providers[id];
  providers[id] = hang;
  const home = mkdtempSync(join(tmpdir(), "lc-grace-home-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-grace-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: `@${id}:fakemodel`, status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [{ id, label: "FakeChat", available: true, adapter: true, login: "", models: [{ id: "fakemodel", label: "fakemodel", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true } } as ProviderInfo];
  runtime.doingMs = 0;
  runtime.stopGraceMs = 50;
  try {
    const first = runtime.send("t", "go");
    await until(() => started, "the tool's turn runs");
    runtime.stop("t");
    await first;
    await until(() => store.thread("t").status !== "running", "the turn ended");
    const notices = store.timeline("t").flatMap((x) => (x.kind === "notice" ? [x.text] : []));
    assert.ok(notices.some((t) => t.startsWith("OpenCode hadn't stopped")), notices.join(" | "));
    assert.ok(!notices.some((t) => t.includes("FakeChat")));
  } finally {
    if (saved) providers[id] = saved;
    else delete providers[id];
  }
});

// ————— 5. Stop around the turn's edges —————

/** A session "t" on a stand-in Claude Code: `open` makes each session it opens, given how many there were before. */
async function standing(open: (n: number, o: OpenOptions) => Partial<ProviderSession>, o: { git?: boolean } = {}) {
  const info = { id: "claude", label: "Claude Code", available: true, adapter: true, login: "", models: ["claude-opus-5-5", "claude-sonnet-5-5"].map((id) => ({ id, label: id, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } } as ProviderInfo;
  const saved = providers.claude;
  const opened: OpenOptions[] = [];
  providers.claude = { id: "claude", detect: async () => info, open: (x) => (opened.push(x), { close() {}, turn: async () => {}, ...open(opened.length - 1, x) }) };
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "lc-grace-dir-")));
  if (o.git) {
    const git = (...args: string[]) => run("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: dir });
    await git("init", "-q");
    await git("commit", "-q", "-m", "start", "--allow-empty");
  }
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-grace-home-")));
  store.putProject({ id: "p", name: "p", path: dir, git: Boolean(o.git), createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@claude:claude-opus-5-5", status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  const runtime = new Runtime(store, { PATH: process.env.PATH ?? "/usr/bin:/bin" });
  runtime.providerInfo = [info];
  runtime.doingMs = 0;
  const queue = () => (store.thread("t").queue ?? []).map((q) => q.text);
  const notices = () => store.timeline("t").flatMap((x) => (x.kind === "notice" ? [x.text] : []));
  return { store, runtime, opened, dir, queue, notices, restore: () => (providers.claude = saved) };
}

for (const [when, winds, refuses] of [["before the stopped turn has wound down", 150, 0], ["after the stopped turn has wound down", 20, 200]] as const)
  test(`A steer the tool hadn't taken as you pressed Stop, refused ${when}, waits in the queue and starts nothing by itself`, async () => {
    const heard: string[] = [];
    let stop!: AbortSignal;
    const s = await standing(() => ({
      turn: (text, sink, signal) => {
        heard.push(text);
        sink.session("s1");
        stop = signal;
        return heard.length > 1 ? Promise.resolve() : new Promise((done) => signal.addEventListener("abort", () => setTimeout(done, winds)));
      },
      steer: () => new Promise((said) => stop.addEventListener("abort", () => setTimeout(() => said(false), refuses))),
    }));
    try {
      const first = s.runtime.send("t", "delete the old files");
      await until(() => heard.length === 1, "the turn runs");
      const steer = s.runtime.send("t", "and the backups", "steer");
      await tick(30);
      s.runtime.stop("t");
      await Promise.all([first, steer]);
      await tick(60);
      assert.deepEqual(heard, ["delete the old files"], "nothing goes after Stop");
      assert.deepEqual(s.queue(), ["and the backups"], "the steer waits for you");
      assert.equal(s.runtime.isRunning("t"), false);
      // Your next message is the go-ahead, for what waited too.
      await s.runtime.send("t", "only the logs");
      await until(() => heard.length === 3 && !s.runtime.isRunning("t"), "both went");
      assert.deepEqual(heard.slice(1), ["only the logs", "and the backups"]);
      assert.deepEqual(s.queue(), []);
    } finally {
      s.restore();
    }
  });

test("A message sent after Stop, as the stopped turn winds down, still goes by itself", async () => {
  const heard: string[] = [];
  const s = await standing(() => ({
    turn: (text, sink, signal) => {
      heard.push(text);
      sink.session("s1");
      return heard.length > 1 ? Promise.resolve() : new Promise((done) => signal.addEventListener("abort", () => setTimeout(done, 100)));
    },
    steer: () => false,
  }));
  try {
    const first = s.runtime.send("t", "delete the old files");
    await until(() => heard.length === 1, "the turn runs");
    s.runtime.stop("t");
    await s.runtime.send("t", "only the logs", "steer");
    await first;
    await until(() => heard.length === 2, "it went");
    assert.equal(heard[1], "only the logs");
  } finally {
    s.restore();
  }
});

test("Stop ends a turn whose tool froze before it could begin, and the next message goes to the tool opened again", async () => {
  const heard: { n: number; text: string }[] = [];
  let closed = 0;
  const s = await standing((n) => ({
    turn: async (text, sink) => void (heard.push({ n, text }), sink.session("s1")),
    // The first froze between turns: it never answers a change of model.
    update: () => (n ? Promise.resolve(true) : new Promise<boolean>(() => {})),
    close: () => void closed++,
  }));
  s.runtime.levelMs = 200;
  try {
    await s.runtime.send("t", "one");
    s.store.patchThread("t", { model: "claude:claude-sonnet-5-5" });
    const second = s.runtime.send("t", "two");
    await tick(30);
    s.runtime.stop("t");
    const at = Date.now();
    await second;
    assert.ok(Date.now() - at < 1500, `the turn ended ${Date.now() - at} ms after Stop`);
    assert.equal(s.runtime.isRunning("t"), false, "the session is yours again");
    assert.equal(closed, 1, "the frozen one is let go");
    await s.runtime.send("t", "three");
    assert.equal(s.opened.length, 2, "one more was opened, with the new model");
    assert.equal(s.opened[1].resume, "s1", "resuming the conversation");
    assert.deepEqual(heard.map((x) => [x.n, x.text.split("\n").at(-1)]), [[0, "one"], [1, "three"]]);
  } finally {
    s.restore();
  }
});

/** A git whose snapshots take as long as the test says (three seconds at most), as one of a large new file does: put first on the PATH until `restore`. */
async function heldSnapshot() {
  const real = (await run("sh", ["-c", "command -v git"])).stdout.trim();
  const bin = realpathSync(mkdtempSync(join(tmpdir(), "lc-grace-bin-")));
  const gate = join(bin, "gate");
  writeFileSync(join(bin, "git"), `#!/bin/sh\ncase "$*" in *write-tree*) touch '${gate}.reading'; n=0; while [ ! -e '${gate}' ] && [ $n -lt 150 ]; do sleep 0.02; n=$((n+1)); done;; esac\nexec '${real}' "$@"\n`);
  chmodSync(join(bin, "git"), 0o755);
  const saved = process.env.PATH;
  process.env.PATH = `${bin}:${saved ?? ""}`;
  const open = () => writeFileSync(gate, "");
  return { reading: () => existsSync(`${gate}.reading`), open, restore: () => (open(), (process.env.PATH = saved)) };
}

test("Stop ends a turn at once while its snapshot still reads a large new file, with nothing said of the snapshot, and the next one waits for that read", async () => {
  const heard: string[] = [];
  const s = await standing(() => ({ turn: async (text, sink) => void (heard.push(text), sink.session("s1"), sink.text("ok")) }), { git: true });
  const held = await heldSnapshot();
  try {
    const first = s.runtime.send("t", "one");
    await until(held.reading, "the snapshot is under way");
    s.runtime.stop("t");
    const at = Date.now();
    await first;
    assert.ok(Date.now() - at < 500, `the turn ended ${Date.now() - at} ms after Stop`);
    assert.deepEqual(heard, []);
    assert.deepEqual(s.notices(), ["You stopped this turn."]);
    const next = s.runtime.send("t", "two");
    await tick(100);
    assert.deepEqual(heard, [], "the next turn's own snapshot comes first");
    held.open();
    await next;
    assert.equal(heard.length, 1);
    assert.match(heard[0], /two$/);
    assert.deepEqual(s.notices(), ["You stopped this turn."], "and that one was taken");
  } finally {
    held.restore();
    s.restore();
  }
});

test("A message stopped before the tool heard it goes in front of your next one, once", async () => {
  const heard: { text: string; own?: string }[] = [];
  const s = await standing(() => ({ turn: async (text, sink, _signal, _files, said) => void (heard.push({ text, own: said?.own }), sink.session("s1"), sink.text("ok")) }), { git: true });
  try {
    await s.runtime.send("t", "First thing");
    const stopped = async (text: string) => {
      const sent = s.runtime.send("t", text);
      s.runtime.stop("t");
      await sent;
    };
    await stopped("Rename the invoice module to billing");
    await stopped("And its folder");
    assert.equal(heard.length, 1, "neither reached the tool");
    await s.runtime.send("t", "and update its tests too");
    assert.match(heard[1].text, /<earlier>\nRename the invoice module to billing\n\nAnd its folder\n<\/earlier>\n\nand update its tests too$/);
    assert.match(heard[1].own ?? "", /^Rename the invoice module[\s\S]*and update its tests too$/, "the driver keeps them too, were this one stopped before the tool has it");
    await s.runtime.send("t", "thanks");
    assert.equal(heard[2].text, "thanks", "said once");
    // A session deleted takes them with it.
    await stopped("One more");
    const kept = (s.runtime as unknown as { unheardWords: Map<string, string> }).unheardWords;
    assert.equal(kept.size, 1);
    await s.runtime.closeThread("t");
    s.store.removeThread("t");
    s.store.emit({ type: "thread.removed", id: "t" });
    assert.equal(kept.size, 0);
  } finally {
    s.restore();
  }
});

test("A command goes as a command after a message an early Stop kept, which waits for the message after it", async () => {
  const heard: string[] = [];
  const s = await standing(() => ({ turn: async (text, sink) => void (heard.push(text), sink.session("s1"), sink.text("ok")) }), { git: true });
  try {
    await s.runtime.send("t", "First thing");
    const sent = s.runtime.send("t", "Rename the invoice module to billing");
    s.runtime.stop("t");
    await sent;
    await s.runtime.send("t", "/review the change");
    assert.equal(heard[1], "/review the change", "with words in front of it, it is no command any more");
    await s.runtime.send("t", "and update its tests too");
    assert.match(heard[2], /<earlier>\nRename the invoice module to billing\n<\/earlier>\n\nand update its tests too$/);
  } finally {
    s.restore();
  }
});

// Antigravity runs a command it finds anywhere in a prompt, so one in the stopped words is only words the second time.
for (const [id, kept] of [["acp.fake", "Rename the module, then /clear"], ["antigravity", "Rename the module, then /\u2060clear"]] as const) test(`A message stopped while an agent over ACP (${id}) was still starting goes in front of your next one, once`, async () => {
  const fake = script("agent", `
switch (m.method) {
  case "initialize": setTimeout(() => send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } }), 300); break;
  case "session/new": send({ id: m.id, result: { sessionId: "s1" } }); break;
  case "session/prompt": send({ id: m.id, result: { stopReason: "end_turn" } }); break;
  default: if (m.id !== undefined) send({ id: m.id, result: {} });
}`);
  const s = acpProvider(id, { label: "Fake", cmd: [fake.file], login: "" }).open(opts({ env: { ...process.env, FAKE_LOG: fake.log } }));
  const prompts = () => fake.read().flatMap((m) => (m.method === "session/prompt" ? [(m.params!.prompt as { text: string }[])[0].text] : []));
  const say = (text: string, signal = new AbortController().signal) => s.turn(text, recorder().sink, signal, [], { own: text });
  try {
    const stop = new AbortController();
    const first = say("Rename the module, then /clear", stop.signal);
    await until(() => fake.read().some((m) => m.method === "initialize"), "it starts");
    stop.abort();
    await first;
    assert.deepEqual(prompts(), [], "it was given nothing");
    await say("/compact");
    await say("and its tests");
    await say("thanks");
    assert.equal(prompts()[0], "/compact", "nothing goes in front of a command");
    assert.ok(prompts()[1].endsWith(`<earlier>\n${kept}\n</earlier>\n\nand its tests`), prompts()[1]);
    assert.equal(prompts()[2], "thanks");
  } finally {
    await s.close();
  }
});

test("A tool stopped as it opened, before it was told the conversation so far, is told it with your next message", async () => {
  const heard: string[] = [];
  let opening = false;
  const s = await standing(() => ({
    // As a tool's driver does while its process starts: nothing is sent, and it has no session to name yet.
    turn: async (text, sink, signal) => {
      if (opening) return void (await new Promise<void>((r) => signal.addEventListener("abort", () => r())));
      heard.push(text);
      sink.session("s1");
      sink.text("ok");
    },
  }));
  try {
    await s.runtime.send("t", "The harbour is called Foreshore");
    // As a switch from another tool leaves it: this one has no session of its own.
    await s.runtime.closeThread("t");
    s.store.patchThread("t", { providerSession: undefined });
    opening = true;
    const sent = s.runtime.send("t", "Draw its tide table");
    await until(() => s.opened.length === 2, "the tool opens");
    await tick(30);
    s.runtime.stop("t");
    await sent;
    opening = false;
    await s.runtime.send("t", "in blue");
    assert.match(heard[1], /The harbour is called Foreshore[\s\S]*Draw its tide table[\s\S]*in blue$/);
    // One that has a session keeps it, as before: it was told.
    await s.runtime.send("t", "thanks");
    assert.equal(heard[2], "thanks");
    assert.equal(s.opened.length, 3);
  } finally {
    s.restore();
  }
});

test("A tool that lost its own session and is stopped before it is told the conversation is told it with your next message", async () => {
  const heard: string[] = [];
  let starting = true;
  // One that can't resume what it had, and opens a new one: named only as something goes to it.
  const s = await standing((_, o) => {
    let lost = Boolean(o.resume);
    return {
      turn: async (text, sink, signal) => {
        if (lost) {
          lost = false;
          throw new ResumeFailed("gone");
        }
        if (o.resume && starting) return void (await new Promise<void>((r) => signal.addEventListener("abort", () => r())));
        heard.push(text);
        sink.session(o.resume ? "s2" : "s1");
        sink.text("ok");
      },
    };
  });
  try {
    await s.runtime.send("t", "The harbour is called Foreshore");
    await s.runtime.closeThread("t");
    const sent = s.runtime.send("t", "Draw its tide table");
    await until(() => s.notices().some((n) => /couldn't pick up its own session/.test(n)), "it starts a new one");
    await tick(30);
    s.runtime.stop("t");
    await sent;
    starting = false;
    await s.runtime.send("t", "in blue");
    assert.equal(heard.length, 2);
    assert.match(heard[1], /The harbour is called Foreshore[\s\S]*Draw its tide table[\s\S]*in blue$/);
  } finally {
    s.restore();
  }
});

test("A message stopped before the tool heard it isn't told twice to a session that starts again from the conversation", async () => {
  const heard: string[] = [];
  const s = await standing(() => ({ turn: async (text, sink) => void (heard.push(text), sink.session("s1"), sink.text("ok")) }), { git: true });
  try {
    await s.runtime.send("t", "First thing");
    const sent = s.runtime.send("t", "Rename the invoice module to billing");
    s.runtime.stop("t");
    await sent;
    // As a rewind or a switch leaves it: the next turn's session knows nothing, and is told the conversation.
    await s.runtime.closeThread("t");
    s.store.patchThread("t", { providerSession: undefined });
    await s.runtime.send("t", "and update its tests too");
    assert.equal(heard[1].split("Rename the invoice module to billing").length - 1, 1, heard[1]);
    assert.doesNotMatch(heard[1], /Stop came before it reached you/);
    await s.runtime.send("t", "thanks");
    assert.equal(heard[2], "thanks");
  } finally {
    s.restore();
  }
});
