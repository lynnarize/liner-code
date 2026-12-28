/*
  Liner Code's own tools that failed to start in Codex once: the next message opens Codex again, as the notice says, and has them;
  one that would end what the session left running waits; a bot's chat, which can do nothing without them, says so instead of
  answering. A stand-in app server whose `liner` server fails in its first process. Run with
  `node --test engine/test/codex-tools-again.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import type { AgentTools } from "../src/agent-tools.ts";
import { CodexServerSession } from "../src/providers/codex-server.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { noLeaks } from "./leaks.ts";

noLeaks();

/** A session "t" on that Codex. `left`: what Codex says still runs in the background. `slow`: its first process's server takes this long and comes up, rather than fail. `agent`: its first turn sends an agent off that is still at work after it. */
async function setup(thread: Partial<Thread> = {}, left: unknown[] = [], slow = 0, agent = false) {
  const dir = mkdtempSync(join(tmpdir(), "lc-cx-again-"));
  const file = join(dir, "codex");
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  writeFileSync(join(dir, "count"), "0");
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("fs");
const count = ${JSON.stringify(join(dir, "count"))};
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
let buf = "", n = 0, turns = 0;
const say = (threadId, status) => send({ method: "mcpServer/startupStatus/updated", params: { threadId, name: "liner", status } });
const tools = (threadId) => (${slow} && n === 1 ? (say(threadId, "starting"), setTimeout(() => say(threadId, "ready"), ${slow})) : say(threadId, n === 1 ? "failed" : "ready"));
process.stdin.on("end", () => process.exit(0));
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ pid: process.pid, method: m.method, params: m.params }) + "\\n");
    switch (m.method) {
      // Counted as a thread is opened: a process started for anything else isn't one.
      case "thread/start": n ||= Number(fs.readFileSync(count, "utf8")) + 1; fs.writeFileSync(count, String(n)); send({ id: m.id, result: { thread: { id: "t-1" } } }); tools("t-1"); break;
      case "thread/resume": n ||= Number(fs.readFileSync(count, "utf8")) + 1; fs.writeFileSync(count, String(n)); send({ id: m.id, result: { thread: { id: m.params.threadId } } }); tools(m.params.threadId); break;
      case "thread/backgroundTerminals/list": send({ id: m.id, result: { data: ${JSON.stringify(left)} } }); break;
      case "turn/start": {
        const id = "turn-" + process.pid + "-" + ++turns;
        const at = { threadId: m.params.threadId, turnId: id };
        send({ id: m.id, result: { turn: { id } } });
        if (${agent} && turns === 1 && n === 1) {
          send({ method: "item/completed", params: { ...at, item: { type: "collabAgentToolCall", id: "spawn", tool: "spawnAgent", senderThreadId: at.threadId, receiverThreadIds: ["kid"], prompt: "check the tests", status: "completed", agentsStates: {} } } });
          send({ method: "turn/started", params: { threadId: "kid", turn: { id: "kid-1" } } });
        }
        setTimeout(() => {
          send({ method: "item/completed", params: { ...at, item: { type: "agentMessage", id: "m" + id, text: "ok" } } });
          send({ method: "turn/completed", params: { threadId: m.params.threadId, turn: { id, status: "completed" } } });
        }, 20);
        break;
      }
      default: if (m.id !== undefined) send({ id: m.id, result: {} });
    }
  }
});
`, { mode: 0o755 });
  const env = { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: dir, CODEX_HOME: dir, LINER_BIN_CODEX: file };
  const saved = providers.codex;
  providers.codex = { id: "codex", detect: saved.detect, open: (o) => new CodexServerSession(o) };
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-cx-again-home-")));
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-cx-again-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@codex:gpt-6", status: "idle", access: "read", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...thread });
  // Liner Code's own tools, as the engine hands them to a session; the rest of it isn't asked.
  const tools = new Proxy({ serverFor: () => ({ command: "node", args: ["mcp.ts"], env: {} }) } as Record<string | symbol, unknown>, { get: (t, k) => (k in t ? t[k] : () => undefined) }) as unknown as AgentTools;
  const runtime = new Runtime(store, env, tools);
  runtime.providerInfo = [{ id: "codex", label: "Codex", available: true, adapter: true, login: "", models: [{ id: "gpt-6", label: "GPT-6", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true } } as ProviderInfo];
  const said = (kind: "notice" | "error") => store.timeline("t").flatMap((x) => (x.kind === "notice" && kind === "notice" ? [x.text] : x.kind === "error" && kind === "error" ? [x.message] : []));
  /** What each Codex was asked of threads and turns, one line a process. */
  const asked = () => {
    const by = new Map<number, string[]>();
    for (const l of readFileSync(log, "utf8").split("\n").filter(Boolean)) {
      const m = JSON.parse(l) as { pid: number; method?: string };
      if (/^(?:thread\/(?:start|resume)|turn\/start)$/.test(m.method ?? "")) by.set(m.pid, [...(by.get(m.pid) ?? []), m.method!]);
    }
    return [...by.values()].map((x) => x.join(" "));
  };
  /** What each turn was given. */
  const given = () => readFileSync(log, "utf8").split("\n").filter(Boolean).flatMap((l) => {
    const m = JSON.parse(l) as { method?: string; params?: { input?: { text?: string }[] } };
    return m.method === "turn/start" ? [m.params!.input![0].text ?? ""] : [];
  });
  /** Whether its Codex says it may be closed for idleness. */
  const settled = () => [...(runtime as unknown as { live: Map<string, { session: CodexServerSession }> }).live.values()][0].session.settled();
  return { store, runtime, said, asked, given, settled, end: async () => ((providers.codex = saved), await runtime.shutdown()) };
}

test("A session on Codex whose Liner Code tools failed to start has them again with the next message, on the same conversation, and is told once", async () => {
  const x = await setup();
  try {
    for (const text of ["one", "two", "three"]) await x.runtime.send("t", text);
    assert.deepEqual(x.asked(), ["thread/start turn/start", "thread/resume turn/start turn/start"], "opened again once, resuming");
    assert.equal(x.said("notice").filter((n) => /own tools didn't start in time/.test(n)).length, 1);
    assert.deepEqual(x.said("error"), []);
  } finally {
    await x.end();
  }
});

test("A message stopped while Liner Code's tools were still starting in Codex goes with the next one, after the conversation where Codex took it over, and nothing is said of the tools", async () => {
  // Taken over from another tool, in a session and in a bot's chat; and Codex's own conversation, which it goes on with.
  for (const [saved, bot] of [["claude:s-1", undefined], ["claude:s-1", "b1"], ["codex:t-9", undefined]] as const) {
    const x = await setup({ turns: 1, providerSession: saved, ...(bot ? { bot } : {}) }, [], 600);
    try {
      x.store.putItem("t", { kind: "user", id: "u1", turn: 1, at: Date.now(), text: "The harbour is called Foreshore" });
      x.store.putItem("t", { kind: "text", id: "a1", turn: 1, at: Date.now(), text: "Noted.", streaming: false });
      const first = x.runtime.send("t", "Draw its tide table");
      for (const end = Date.now() + 5000; !x.asked().length && Date.now() < end; ) await new Promise((r) => setTimeout(r, 10));
      await new Promise((r) => setTimeout(r, 100));
      x.runtime.stop("t");
      await first;
      assert.deepEqual(x.given(), [], "it was given nothing");
      assert.ok(!x.said("notice").some((n) => /own tools didn't start/.test(n)), x.said("notice").join(" | "));
      assert.equal(x.store.thread("t").providerSession, saved, "a thread it was given nothing in isn't one to pick up again");
      if (saved === "codex:t-9") assert.equal(await x.settled(), false, "closed for idleness now, it would forget them");
      await x.runtime.send("t", "in blue");
      assert.match(x.given()[0], saved === "codex:t-9" ? /^(?![\s\S]*Foreshore)[\s\S]*Draw its tide table[\s\S]*in blue$/ : /The harbour is called Foreshore[\s\S]*Draw its tide table[\s\S]*in blue$/);
      await x.runtime.send("t", "thanks");
      assert.equal(x.given()[1], "thanks", "once");
      assert.equal(await x.settled(), true);
    } finally {
      await x.end();
    }
  }
});

test("Codex isn't opened again for its tools while something it left in the background would end with it", async () => {
  const x = await setup({}, [{ id: "b1" }]);
  try {
    for (const text of ["one", "two"]) await x.runtime.send("t", text);
    assert.deepEqual(x.asked(), ["thread/start turn/start turn/start"]);
  } finally {
    await x.end();
  }
});

test("Nor while an agent it sent off is still at work after the turn", async () => {
  const x = await setup({}, [], 0, true);
  try {
    for (const text of ["one", "two"]) await x.runtime.send("t", text);
    assert.deepEqual(x.asked(), ["thread/start turn/start turn/start"], "its process, and the agent with it, went on");
  } finally {
    await x.end();
  }
});

test("A bot's chat on Codex whose tools didn't start says so and asks nothing of the model, and answers the next message", async () => {
  // Its first message, and one in a conversation Codex already has. A thread no turn began in is nothing Codex could pick up again, so a new one is begun.
  for (const [saved, first, then] of [[undefined, "thread/start", "thread/start turn/start"], ["codex:t-9", "thread/resume", "thread/resume turn/start"]] as const) {
    const x = await setup({ bot: "b1", ...(saved ? { providerSession: saved } : {}) });
    try {
      await x.runtime.send("t", "one");
      assert.deepEqual(x.asked(), [first], "nothing was sent");
      assert.deepEqual(x.said("error"), ["The bot's own tools didn't start in Codex, so nothing was sent. Send your message again."]);
      assert.deepEqual([x.store.thread("t").status, x.store.thread("t").providerSession], ["error", saved]);
      await x.runtime.send("t", "one");
      assert.deepEqual(x.asked(), [first, then]);
      assert.deepEqual([x.store.thread("t").status, x.store.thread("t").providerSession], ["done", saved ?? "codex:t-1"]);
      assert.deepEqual(x.said("notice"), []);
      assert.ok(x.store.timeline("t").some((i) => i.kind === "text" && i.text === "ok"));
    } finally {
      await x.end();
    }
  }
});
