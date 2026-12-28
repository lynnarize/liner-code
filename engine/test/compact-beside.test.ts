/*
  Compact now on the message box's line, once the cache expired, runs beside the chat (the owner, 2026-12-27: "compact re-read should be in
  background", "i mean only if cache expired or get auto compacted"): no message, no turn, nothing told but one line at its end, and the box
  stays yours to write in. The tool is a stand-in whose compaction the test ends. Run with `node --test engine/test/compact-beside.test.ts`.
*/
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import type { EngineEvent, Item, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { createApi, foldLate } from "../src/api.ts";
import { worksHere } from "../src/awake.ts";
import { compactEar, compactWords } from "../src/compaction.ts";
import { Outside } from "../src/outside-tools.ts";
import type { Provider, ProviderSession, TurnSink } from "../src/providers/types.ts";
import { ResumeFailed } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";

const tick = (ms = 5) => new Promise((ok) => setTimeout(ok, ms));
const until = async (what: () => unknown, words: string) => {
  for (let i = 0; i < 400; i++) if (await what()) return;
  else await tick();
  assert.fail(`it never happened: ${words}`);
};
const info = (id: ProviderInfo["id"]): ProviderInfo => ({ id, label: id === "codex" ? "Codex CLI" : "Claude Code", available: true, adapter: true, login: "", models: [{ id: id === "codex" ? "gpt-6" : "opus", label: "M", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true, compact: true } });

type Run = { sink: TurnSink; signal: AbortSignal; end: () => void; fail: (e: Error) => void };
/** A tool whose /compact waits for the test (`runs`), and which answers anything else at once. */
function rig(o: { id?: "claude" | "codex"; canCompact?: boolean; thread?: Partial<Thread>; home?: string; hang?: boolean; /** How long, in ms, it holds everything up as it is asked whether it can compact. */ slow?: number } = {}) {
  const id = o.id ?? "claude";
  const heard: string[] = [];
  const runs: Run[] = [];
  let closed = 0;
  const saved = providers[id];
  const other = providers.codex;
  const tool = (as: "claude" | "codex"): Provider => ({
    id: as,
    detect: async () => info(as),
    open: () =>
      ({
        close: () => void closed++,
        ...(o.canCompact === undefined ? {} : { canCompact: () => { for (const to = Date.now() + (o.slow ?? 0); Date.now() < to; ); return o.canCompact!; } }),
        turn: async (text: string, sink: TurnSink, signal: AbortSignal) => {
          heard.push(text);
          sink.session(`${as}-session`);
          if (text !== "/compact") return void sink.text(`answer to ${text.split("\n").at(-1)}`);
          await new Promise<void>((ok, no) => {
            runs.push({ sink, signal, end: ok, fail: no });
            if (!o.hang) signal.addEventListener("abort", () => ok(), { once: true });
          });
        },
      }) as unknown as ProviderSession,
  });
  providers[id] = tool(id);
  if (id !== "codex") providers.codex = tool("codex");
  const home = o.home ?? mkdtempSync(join(tmpdir(), "lc-beside-"));
  const store = new Store(home);
  const cold = Date.now() - 1000;
  if (!o.home) {
    store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-beside-dir-")), git: false, createdAt: Date.now() });
    store.putThread({ id: "t", projectId: "p", title: "Tides", agent: id === "claude" ? "@claude:opus" : "@codex:gpt-6", status: "done", access: "edits", turns: 1, usage: { ...emptyUsage(), contextTokens: 277_000, contextWindow: 1_000_000 }, providerSession: `${id}:${id}-session`, cacheUntil: cold, createdAt: Date.now() - 9999, updatedAt: 1, ...o.thread } as Thread);
    store.putItem("t", { kind: "user", id: "u1", turn: 1, at: 1, text: "explain the tide tables" });
    store.putItem("t", { kind: "turn", id: "m1", turn: 1, at: 1, agent: "@claude:opus", model: `${id}:opus`, status: "done", seconds: 3 });
    store.putItem("t", { kind: "text", id: "a1", turn: 1, at: 2, text: "They come from the moon.", streaming: false });
  }
  // No tool of this computer's is looked for, and no home of the person's is read.
  const env = { PATH: "/usr/bin:/bin", HOME: home } as NodeJS.ProcessEnv;
  const runtime = new Runtime(store, env);
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [], put: () => undefined, remove: () => undefined }, terms: {}, logs: {}, proxies: {} } as never);
  runtime.providerInfo = [info("claude"), info("codex")];
  const events: EngineEvent[] = [];
  store.on((e) => void events.push(e));
  const call = (m: string, p: unknown) => api.call(m as never, p as never) as Promise<unknown>;
  return {
    store, runtime, call, heard, runs, events, cold,
    t: () => store.thread("t"),
    items: () => store.timeline("t"),
    line: () => store.timeline("t").filter((x): x is Extract<Item, { kind: "notice" }> => x.kind === "notice"),
    told: () => events.filter((e) => e.type === "notify"),
    closed: () => closed,
    api,
    /** The press, up to the tool having it. */
    press: async () => {
      const n = runs.length;
      await call("thread.compact", { id: "t" });
      await until(() => runs.length > n, "the tool was asked to compact");
      return runs[n];
    },
    over: () => until(() => !runtime.isRunning("t"), "everything in the session ended"),
    done: async () => {
      await runtime.shutdown();
      providers[id] = saved;
      providers.codex = other;
    },
  };
}
const DONE = { compact: { state: "done", by: "person", before: 277_400, after: 21_200 } } as const;

test("Compact now beside the chat puts no message, no turn and no notification: the session reads as at rest, and one line at the end says what it came to", async () => {
  const r = rig();
  try {
    const was = structuredClone(r.t());
    const before = r.items().length;
    const run = await r.press();
    assert.ok(r.t().compacting!.at > 0, "nothing says that it goes");
    assert.deepEqual([r.t().status, r.t().unread, r.t().turns, r.t().eta, r.t().updatedAt], [was.status, was.unread, was.turns, undefined, was.updatedAt], "the session looks at work, or moved in the list");
    assert.equal(r.items().length, before, "something of it is in the chat while it goes");
    run.sink.notice("Compacting the conversation…", "k", { compact: { state: "working", by: "person" } });
    run.sink.text("the summary");
    run.sink.usage({ inputTokens: 277_400, outputTokens: 4_000, costUsd: 1.5, contextTokens: 21_200 });
    run.sink.notice("Compacted the conversation, from 277k to 21k tokens.", "k", DONE);
    run.end();
    await r.over();
    const added = r.items().slice(before);
    assert.equal(added.length, 1, JSON.stringify(added));
    assert.deepEqual(r.line()[0].compact, { state: "done", by: "person", before: 277_400, after: 21_200 });
    assert.equal(r.line()[0].text, "Compacted the conversation, from 277k to 21k tokens.");
    assert.deepEqual([r.t().status, r.t().unread, r.t().turns, r.t().speed, r.t().compacting], ["done", was.unread, 1, undefined, undefined]);
    // The offer is over with it, and the context is what is left.
    assert.deepEqual([r.t().cacheUntil, r.t().usage.contextTokens], [undefined, 21_200]);
    assert.deepEqual(r.told(), [], "the person was notified of it");
    // What it used counts, in the session and in the records, and it is no turn there either.
    assert.equal(r.t().usage.costUsd, 1.5);
    const [rec, ...more] = readFileSync(join(r.store.home, "usage.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual([more.length, rec.inputTokens, rec.late, rec.turn, rec.worked], [0, 277_400, true, undefined, undefined]);
    assert.equal(foldLate([rec]).length, 1);
  } finally {
    await r.done();
  }
});

for (const [how, ends] of [
  ["done", (x: Run) => (x.sink.notice("Compacted", "k", DONE), x.end())],
  ["failed", (x: Run) => (x.sink.error("The service is down"), x.end())],
  ["broken", (x: Run) => x.fail(new Error("the process ended"))],
] as const)
  test(`A message written while it compacts waits, is never read into it, and goes by itself once that has ${how}`, async () => {
    const r = rig();
    try {
      const run = await r.press();
      await r.call("thread.send", { id: "t", text: "and the moon?", mode: "steer" });
      await until(() => r.t().queue?.length === 1, "the message waits");
      assert.deepEqual([r.heard, r.t().queue![0].unsteered], [["/compact"], undefined]);
      ends(run);
      await until(() => r.items().some((x) => x.kind === "text" && x.text === "answer to and the moon?"), "the message was answered");
      await r.over();
      assert.equal(r.t().queue?.length, 0);
      assert.equal(r.items().filter((x) => x.kind === "user" && x.text === "and the moon?").length, 1);
      // The line about it stands before the message that waited for it.
      const at = r.items().findIndex((x) => x.kind === "notice" && Boolean(x.compact));
      assert.ok(at >= 0 && at < r.items().findIndex((x) => x.kind === "user" && x.text === "and the moon?"));
    } finally {
      await r.done();
    }
  });

test("Stop on it ends the compaction alone: nothing is said, it is offered again, and what waited goes", async () => {
  const r = rig();
  try {
    const run = await r.press();
    await r.call("thread.send", { id: "t", text: "go on" });
    await until(() => r.t().queue?.length === 1, "the message waits");
    await r.call("thread.stop", { id: "t" });
    assert.ok(run.signal.aborted);
    await until(() => r.items().some((x) => x.kind === "text" && x.text === "answer to go on"), "the message was answered");
    await r.over();
    assert.deepEqual(r.line().filter((x) => x.compact || /stopped/i.test(x.text)), []);
    assert.equal(r.t().stopped, undefined);
  } finally {
    await r.done();
  }
  const s = rig();
  try {
    await s.press();
    await s.call("thread.stop", { id: "t" });
    await s.over();
    assert.deepEqual([s.t().compacting, s.t().cacheUntil, s.line(), s.t().status], [undefined, s.cold, [], "done"]);
  } finally {
    await s.done();
  }
});

test("One that failed says so in a line with the tool's reason, tells nobody, and is offered again", async () => {
  const r = rig();
  try {
    const run = await r.press();
    run.sink.notice("Compacting didn't work: no room", "k", { compact: { state: "failed", by: "person", why: "no room" } });
    run.end();
    await r.over();
    assert.deepEqual(r.line().map((x) => [x.text, x.compact]), [["Couldn't compact the conversation: no room", { state: "failed", by: "person", why: "no room" }]]);
    assert.deepEqual([r.t().status, r.t().problem, r.t().cacheUntil, r.told()], ["done", undefined, r.cold, []]);
    // It didn't break anything: pressed again it goes.
    const again = await r.press();
    again.sink.notice("Compacted", "k", DONE);
    again.end();
    await r.over();
    assert.equal(r.line().at(-1)!.compact!.state, "done");
  } finally {
    await r.done();
  }
});

test("Pressed twice it is one compaction, and in a session at work it is refused", async () => {
  const r = rig();
  try {
    const run = await r.press();
    await r.call("thread.compact", { id: "t" });
    await r.call("thread.compact", { id: "t" });
    run.sink.notice("Compacted", "k", DONE);
    run.end();
    await r.over();
    assert.deepEqual([r.heard, r.line().length], [["/compact"], 1]);
    // A /compact that was written is a turn, as it always was.
    void r.runtime.send("t", "/compact");
    await until(() => r.runs.length === 2, "the written /compact runs");
    assert.equal(r.t().status, "running");
    await assert.rejects(r.call("thread.compact", { id: "t" }), /at work/);
    r.runs[1].end();
    await r.over();
  } finally {
    await r.done();
  }
});

test("A tool with no compact of its own starts afresh behind the scenes: the next message tells it the conversation", async () => {
  const r = rig({ id: "codex", canCompact: false });
  try {
    await r.call("thread.compact", { id: "t" });
    await r.over();
    assert.deepEqual(r.heard, []);
    assert.deepEqual([r.line()[0].compact, r.t().providerSession, r.t().usage.contextTokens, r.t().cacheUntil], [{ state: "done", by: "person" }, undefined, undefined, undefined]);
    assert.match(r.line()[0].text, /your next message starts a fresh Codex CLI session/);
    await r.runtime.send("t", "carry on");
    assert.match(r.heard.at(-1)!, /explain the tide tables[\s\S]*carry on$/);
  } finally {
    await r.done();
  }
});

test("A session its tool no longer has counts as compacted: there is nothing left to read again", async () => {
  const r = rig();
  try {
    const run = await r.press();
    run.fail(new ResumeFailed("no such session"));
    await r.over();
    assert.deepEqual([r.line()[0].compact, r.t().providerSession], [{ state: "done", by: "person" }, undefined]);
  } finally {
    await r.done();
  }
});

test("Messages Stop kept for you stay kept after it, and one you write meanwhile goes ahead of them", async () => {
  const kept = [{ id: "q1", text: "kept", at: 1 }];
  const r = rig({ thread: { queue: kept } });
  try {
    const run = await r.press();
    run.sink.notice("Compacted", "k", DONE);
    run.end();
    await r.over();
    assert.deepEqual([r.heard, r.t().queue?.map((q) => q.text)], [["/compact"], ["kept"]]);
    r.store.patchThread("t", { cacheUntil: 1 });
    const again = await r.press();
    await r.call("thread.send", { id: "t", text: "mine" });
    await until(() => r.t().queue?.length === 2, "the message waits");
    again.end();
    await until(() => r.heard.length === 4, "both went");
    await r.over();
    assert.deepEqual(r.heard.slice(2), ["mine", "kept"]);
  } finally {
    await r.done();
  }
});

test("A message that would have gone past a limit or answered an open card goes as it ends, as it would have at once", async () => {
  for (const status of ["limited", "waiting"] as const) {
    const r = rig({ thread: { status } });
    try {
      if (status === "waiting") r.store.putItem("t", { kind: "question", id: "q", turn: 1, at: 3, questions: [{ question: "Which one?", header: "", options: [], multiSelect: false }], state: "asking" } as Item);
      const run = await r.press();
      assert.equal(r.t().status, status, "the card or the limit is said to be over");
      await r.call("thread.send", { id: "t", text: "the second" });
      await until(() => r.t().queue?.length === 1, "the message waits");
      run.end();
      await until(() => r.heard.length === 2, `the message went with the session ${status}`);
      await r.over();
      assert.match(r.heard[1], /the second/);
    } finally {
      await r.done();
    }
  }
});

test("A bot's message and one from Liner MCP wait for it too, and an app that waits on the session waits it out", async () => {
  const r = rig();
  try {
    const run = await r.press();
    await r.runtime.sendAs("t", "from a bot", { kind: "bot", botId: "b", name: "Keel" } as never);
    assert.deepEqual([r.heard.length, r.t().queue?.length], [1, 1]);
    const tools = new Outside(r.store, r.api as never);
    const said = async (tool: string, args: unknown) => JSON.stringify(await tools.call(tool, args as never));
    assert.match(await said("liner_send", { session: "t", message: "from an app" }), /being compacted/);
    await until(() => r.t().queue?.length === 2, "the app's message waits");
    assert.doesNotMatch(await said("liner_wait", { session: "t", seconds: 1 }), /answer to/);
    run.sink.notice("Compacted", "k", DONE);
    run.end();
    await until(() => r.heard.length === 3, "both went");
    await r.over();
  } finally {
    await r.done();
  }
});

test("What is unsafe in a turn is as unsafe while it compacts: going back and an update of its tool leave the session alone, in words that name it", async () => {
  const r = rig();
  try {
    const run = await r.press();
    await assert.rejects(r.call("thread.rewind", { threadId: "t", itemId: "u1", files: false }), /being compacted/);
    assert.equal(r.runtime.working("claude"), 1, "an update doesn't count it as at work");
    r.runtime.restartIdle("claude");
    await r.runtime.relink();
    assert.deepEqual([r.closed(), run.signal.aborted], [0, false]);
    // Another tool picked meanwhile ends it as it ends a turn, with nothing said to have failed.
    await r.call("thread.update", { id: "t", model: "codex:gpt-6" });
    await until(() => run.signal.aborted, "it was let go");
    await r.over();
    assert.deepEqual([r.line(), r.closed()], [[], 1]);
  } finally {
    await r.done();
  }
});

test("Deleting the session ends it first, and nothing of it is written after", async () => {
  const r = rig();
  try {
    const run = await r.press();
    await r.call("thread.remove", { id: "t" });
    assert.ok(run.signal.aborted);
    assert.equal(r.store.threads.length, 0);
  } finally {
    await r.done();
  }
});

test("A quit in the middle leaves nothing to carry on or to have failed: the next start offers it again", async () => {
  const r = rig({ hang: true });
  try {
    await r.press();
    // As a crash leaves it: what is on the disk says that it goes.
    r.store.flush();
    assert.match(readFileSync(join(r.store.home, "state.json"), "utf8"), /"compacting"/);
    const next = new Store(r.store.home);
    const t = next.thread("t");
    assert.deepEqual([t.compacting, t.status, t.unread, t.stopped, t.cacheUntil], [undefined, "done", undefined, undefined, r.cold]);
    assert.deepEqual(new Runtime(next, {}).continueAfterRestart(), []);
  } finally {
    const quit = r.done();
    r.runs[0]?.end();
    await quit;
  }
  await r.over();
  assert.deepEqual([r.line(), r.t().compacting, r.t().status], [[], undefined, "done"]);
});

test("What was sent while it compacted goes by itself after a quit or a crash, and what Stop kept before it stays kept", async () => {
  const kept = { id: "q0", text: "kept", at: 1 };
  for (const how of ["quit", "crash"] as const) {
    const r = rig({ hang: true, thread: { queue: [kept] } });
    let home = "";
    try {
      await r.press();
      await r.call("thread.send", { id: "t", text: "and the moon?" });
      await until(() => r.t().queue?.length === 2, "the message waits");
      if (how === "quit") void r.runtime.shutdown();
      // The engine's last save comes right after its shutdown is asked for (main.ts), before the compaction has wound down.
      r.store.flush();
      // Said on the message itself, so it doesn't hang on how far the compaction's own end got before the engine is gone.
      if (how === "quit") assert.deepEqual(JSON.parse(readFileSync(join(r.store.home, "state.json"), "utf8")).threads[0].queue.map((q: { offline?: true }) => q.offline), [undefined, true]);
      home = mkdtempSync(join(tmpdir(), "lc-beside-next-"));
      cpSync(r.store.home, home, { recursive: true });
    } finally {
      const quit = r.done();
      r.runs[0]?.end();
      await quit;
    }
    const n = rig({ home });
    try {
      assert.deepEqual(n.t().queue!.map((q) => [q.text, q.offline]), [["kept", undefined], ["and the moon?", true]], how);
      // The app says that there is a line, as it does on coming up; the moment it is given to settle is not waited out here.
      (n.runtime.net as unknown as { wait: { settle: number } }).wait.settle = 5;
      n.runtime.net.tell(true);
      await until(() => n.heard.some((x) => x.endsWith("and the moon?")), `the message went after a ${how}`);
      await n.over();
      assert.equal(n.t().queue!.some((q) => q.offline), false);
    } finally {
      await n.done();
    }
  }
});

test("A bot's message goes as it ends in a session that was stopped once with nothing in its queue", async () => {
  const r = rig();
  try {
    // A turn that is stopped marks the session, whether anything waits in it or not.
    void r.runtime.send("t", "/compact");
    await until(() => r.runs.length === 1, "a turn runs");
    r.runtime.stop("t");
    await r.over();
    const run = await r.press();
    await r.runtime.sendAs("t", "from a bot", { kind: "bot", botId: "b", name: "Keel" } as never);
    run.sink.notice("Compacted", "k", DONE);
    run.end();
    await until(() => r.heard.some((x) => /from a bot/.test(x)), "the bot's message went");
    await r.over();
  } finally {
    await r.done();
  }
});

test("Stop on the line ends the compaction it stands for and never a turn that began meanwhile", async () => {
  const r = rig();
  try {
    const run = await r.press();
    await r.call("thread.compact", { id: "t", stop: true });
    assert.ok(run.signal.aborted);
    await r.over();
    assert.deepEqual([r.line(), r.t().cacheUntil], [[], r.cold]);
    void r.runtime.send("t", "/compact");
    await until(() => r.runs.length === 2, "a turn runs");
    await r.call("thread.compact", { id: "t", stop: true });
    await tick(20);
    assert.deepEqual([r.runs[1].signal.aborted, r.t().status], [false, "running"]);
    r.runs[1].end();
    await r.over();
  } finally {
    await r.done();
  }
});

test("One nobody pressed is ended with the cache where no answer has come, or as soon as its tool asks again, and nothing is said of it", async () => {
  const quiet = (r: ReturnType<typeof rig>) => assert.deepEqual([r.line(), r.t().cacheUntil, r.t().compacting, r.told()], [[], r.cold, undefined, []]);
  const ahead = async (r: ReturnType<typeof rig>, ms: number) => {
    const over = r.runtime.compact("t", { before: Date.now() + ms });
    await until(() => r.runs.length === 1, "the tool was asked");
    return over;
  };
  let r = rig();
  try {
    await ahead(r, 60);
    assert.ok(r.runs[0].signal.aborted, "it reads on past the cache's end");
    quiet(r);
  } finally {
    await r.done();
  }
  r = rig();
  try {
    const over = r.runtime.compact("t", { before: Date.now() + 60_000 });
    await until(() => r.runs.length === 1, "the tool was asked");
    r.runs[0].sink.retries!();
    assert.ok(r.runs[0].signal.aborted, "it asks again for as long as it takes");
    await over;
    quiet(r);
  } finally {
    await r.done();
  }
  // Its tool took past the cache's end to say that it can: nothing is asked of it any more.
  r = rig({ canCompact: true, slow: 600 });
  try {
    await r.runtime.compact("t", { before: Date.now() + 500 });
    assert.deepEqual(r.heard, []);
    quiet(r);
  } finally {
    await r.done();
  }
  // Its answer is on its way: it was read from the cache, and the rest is only writing. And the person's own press is theirs to wait for.
  r = rig();
  try {
    const over = r.runtime.compact("t", { before: Date.now() + 40 });
    await until(() => r.runs.length === 1, "the tool was asked");
    r.runs[0].sink.text("<summary>");
    await tick(80);
    assert.equal(r.runs[0].signal.aborted, false);
    r.runs[0].sink.notice("Compacted", "k", DONE);
    r.runs[0].end();
    await over;
    assert.equal(r.line()[0].compact!.state, "done");
    r.store.patchThread("t", { cacheUntil: 1 });
    const mine = await r.press();
    mine.sink.retries!();
    assert.equal(mine.signal.aborted, false);
    mine.end();
    await r.over();
  } finally {
    await r.done();
  }
});

test("A paused bot's chat compacts nothing", async () => {
  const r = rig();
  try {
    r.store.putThread({ ...r.t(), id: "chat", bot: "b", access: "read" });
    r.store.putItem("chat", { kind: "user", id: "c1", turn: 1, at: 1, text: "hello" });
    r.store.putBot({ id: "b", name: "Keel", face: { shape: "round", tint: "teal" }, job: "", version: 1, agent: "@claude:opus", limit: "reads", projectId: "p", threadId: "chat", paused: { at: 1 }, createdAt: 1, updatedAt: 1 } as never);
    await assert.rejects(r.call("thread.compact", { id: "chat" }), /Keel is paused/);
    assert.equal(r.store.thread("chat").compacting, undefined);
  } finally {
    await r.done();
  }
});

test("Another session in the folder is not held up by one that only compacts, as it is by one that works there", async () => {
  const r = rig();
  try {
    r.store.putThread({ ...r.t(), id: "other", title: "Other" });
    const pull = async () => String(await r.call("git.sync", { projectId: "p", threadId: "other" }).then(() => "", (e: Error) => e.message));
    const run = await r.press();
    assert.doesNotMatch(await pull(), /is working in this folder/);
    run.end();
    await r.over();
    void r.runtime.send("t", "/compact");
    await until(() => r.runs.length === 2, "a turn runs");
    assert.match(await pull(), /"Tides" is working in this folder now/);
    r.runs[1].end();
    await r.over();
  } finally {
    await r.done();
  }
});

test("The computer stays awake for one, as for a turn", () => {
  const t = (o: object) => ({ status: "done", ...o }) as Parameters<typeof worksHere>[0][number];
  assert.deepEqual([worksHere([t({ compacting: { at: 1 } })]), worksHere([t({ compacting: { at: 1 }, remote: {} })]), worksHere([t({})])], [true, false, false]);
});

test("A tool that broke off says why in one line, not in a page of it", async () => {
  const r = rig();
  try {
    const run = await r.press();
    run.fail(new Error(`The process ended (code 1).\n    at stack one\n    at stack two`));
    await r.over();
    assert.equal(r.line()[0].compact!.why, "The process ended (code 1).");
    const again = await r.press();
    again.fail(new Error("x".repeat(5000)));
    await r.over();
    assert.equal(r.line().at(-1)!.compact!.why!.length, 300);
  } finally {
    await r.done();
  }
});

test("One that never ends is given up, with why, and the messages behind it go", async () => {
  const r = rig();
  try {
    r.runtime.compactMs = 40;
    await r.press();
    await r.call("thread.send", { id: "t", text: "still there?" });
    await until(() => r.heard.length === 2, "the message went");
    await r.over();
    assert.match(r.line()[0].compact!.why!, /^it took longer than /);
    assert.equal(r.line()[0].compact!.state, "failed");
  } finally {
    await r.done();
  }
});

test("With nothing said yet there is nothing to compact, and the Demo has none", async () => {
  const r = rig();
  try {
    r.store.putThread({ ...r.t(), id: "new", turns: 0, providerSession: undefined });
    await assert.rejects(r.call("thread.compact", { id: "new" }), /nothing to compact yet/);
    r.store.putThread({ ...r.t(), id: "demo", agent: "@demo:demo" });
    r.store.putItem("demo", { kind: "user", id: "d1", turn: 1, at: 1, text: "hello" });
    await assert.rejects(r.call("thread.compact", { id: "demo" }), /nothing to compact yet/);
    assert.deepEqual(["new", "demo"].map((id) => [r.store.thread(id).compacting, r.runtime.isRunning(id)]), [[undefined, false], [undefined, false]]);
  } finally {
    await r.done();
  }
});

test("A tool that always says when it compacted, and didn't, failed with what it wrote; another is taken at its end", () => {
  const host = { usage: () => {}, session: () => {}, window: () => {}, limited: () => {} };
  const claude = compactEar(host, true);
  claude.sink.text("Not enough messages to compact.\nTry later");
  assert.deepEqual(claude.end(), { state: "failed", by: "person", why: "Not enough messages to compact." });
  const hermes = compactEar(host, false);
  hermes.sink.text("Compressed 40 messages into 10.");
  assert.deepEqual(hermes.end(), { state: "done", by: "person" });
  // One that went on by itself to say it was done, then met something else, is done.
  const both = compactEar(host, true);
  both.sink.notice("", undefined, DONE);
  both.sink.error("late");
  assert.equal(both.end().state, "done");
  assert.equal(compactWords({ state: "done", by: "person" }), "Compacted the conversation.");
  assert.equal(compactWords({ state: "done", by: "person", before: 23_000 }), "Compacted the conversation (23k tokens before).");
});

test("A tool that makes room by itself in a turn has one line for it, which keeps what the tool said of it", async () => {
  const r = rig();
  try {
    const saved = providers.claude;
    providers.claude = { ...saved, open: () => ({ close: () => {}, turn: async (_: string, sink: TurnSink) => {
      sink.notice("Compacting the conversation…", "k", { compact: { state: "working", by: "auto" } });
      sink.notice("Compacted the conversation, from 401k to 38k tokens.", "k", { compact: { state: "done", by: "auto", before: 401_000, after: 38_000 } });
      sink.notice("Something else");
      sink.text("done");
    } }) as unknown as ProviderSession };
    await r.runtime.send("t", "go");
    assert.deepEqual(r.line().map((x) => x.compact), [{ state: "done", by: "auto", before: 401_000, after: 38_000 }, undefined]);
    assert.equal(r.t().status, "done");
  } finally {
    await r.done();
  }
});
