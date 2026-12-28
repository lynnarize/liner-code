/*
  The drivers and what the runtime does with them: a turn Claude Code begins by itself when
  background work finishes shows as a turn of its own (and doesn't end yours early), Stop reaches
  that work, a steer goes in now after the subagents move to the background, a session that can't
  be resumed starts again with the conversation so far, a steer the tool couldn't take goes next,
  attachments go to the model, results that failed say why, and sessions carry on by themselves
  after a restart or when a limit resets. Run with `npm test -w engine`.
*/
import { testHome } from "./claude-sdk-stand-in.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { dirname, join } from "node:path";
import type { SDKResultMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Item, PlanEntry, ProviderInfo, Thread, Usage } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { applyTaskTool, claude, resultError, sdk, signedOut, waits, withFiles, type TaskList } from "../src/providers/claude.ts";
import { pdfPages } from "../src/providers/attachments.ts";
import { ResumeFailed, type OpenOptions, type Provider, type ProviderSession, type ToolUpdate, type TurnSink, type WakeTurn } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";

const info = (id: ProviderInfo["id"], models: string[]): ProviderInfo => ({ id, label: id === "claude" ? "Claude Code" : id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } });
const ready = [info("claude", ["claude-opus-5-5"])];
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 300 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}

function session(extra: Partial<Thread> = {}, home = mkdtempSync(join(tmpdir(), "lc-drivers-"))) {
  const dir = mkdtempSync(join(tmpdir(), "lc-drivers-dir-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...extra });
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = ready;
  return { store, runtime, home };
}

type Fake = Partial<ProviderSession> & { turn: ProviderSession["turn"] };
/** Stands in for Claude Code: each open gets a session from `make`, which sees the options. */
function fakeClaude(make: (o: OpenOptions) => Fake) {
  const opened: OpenOptions[] = [];
  const p: Provider = {
    id: "claude",
    detect: async () => info("claude", []),
    open: (o) => {
      opened.push(o);
      return { close() {}, ...make(o) } as ProviderSession;
    },
  };
  const saved = providers.claude;
  providers.claude = p;
  return { opened, restore: () => (providers.claude = saved) };
}

const turnsOf = (items: Item[]) => items.filter((x): x is Extract<Item, { kind: "turn" }> => x.kind === "turn");

test("wake: a turn the tool begins by itself shows as a turn of its own, with a line saying why", async () => {
  const { opened, restore } = fakeClaude(() => ({ turn: async (_t, sink) => sink.text("Started the build in the background.") }));
  try {
    const { store, runtime } = session();
    await runtime.send("t", "build it");
    let ran = false;
    opened[0].wake!({
      why: "a background task finished",
      pending: () => !ran,
      cancel: () => {},
      run: async (sink) => {
        ran = true;
        sink.text("The build passed.");
      },
    });
    await until(() => !runtime.isRunning("t") && turnsOf(store.timeline("t")).length === 2, "the wake runs as turn 2");
    const items = store.timeline("t");
    assert.equal(turnsOf(items)[1].status, "done");
    assert.ok(items.some((x) => x.kind === "notice" && x.turn === 2 && /carries on by itself: a background task finished/.test(x.text)));
    assert.ok(items.some((x) => x.kind === "text" && x.turn === 2 && x.text === "The build passed."));
    assert.ok(!items.some((x) => x.kind === "user" && x.turn === 2), "no message of yours in it");
  } finally {
    restore();
  }
});

test("wake: one that comes while a turn runs waits for it, then goes before what you queued", async () => {
  let release = () => {};
  const texts: string[] = [];
  const { opened, restore } = fakeClaude(() => ({
    turn: async (text, _sink, signal) => {
      texts.push(text);
      if (texts.length === 1) await new Promise<void>((r) => ((release = r), signal.addEventListener("abort", () => r())));
    },
  }));
  try {
    const { store, runtime } = session();
    const first = runtime.send("t", "first");
    await until(() => texts.length === 1, "the first turn starts");
    await runtime.send("t", "later");
    let woke = 0;
    let pending = true;
    opened[0].wake!({ pending: () => pending, cancel: () => {}, run: async (sink) => ((pending = false), woke++, sink.text("about the task")) });
    await tick(30);
    assert.equal(woke, 0, "not beside the running turn");
    release();
    await first;
    await until(() => texts.length === 2 && !runtime.isRunning("t"), "the queue goes after the wake");
    assert.equal(woke, 1);
    const turns = turnsOf(store.timeline("t"));
    assert.equal(turns.length, 3);
    assert.ok(store.timeline("t").some((x) => x.kind === "text" && x.turn === 2 && x.text === "about the task"), "turn 2 is the wake");
    assert.ok(store.timeline("t").some((x) => x.kind === "user" && x.turn === 3 && x.text === "later"), "turn 3 is what you queued");
  } finally {
    restore();
  }
});

test("wake: after Stop, one that comes before the stopped work ends is stopped too, and your queue waits", async () => {
  let wake: OpenOptions["wake"];
  const { restore } = fakeClaude((o) => {
    wake = o.wake;
    return { turn: (_t, _s, signal) => new Promise<void>((r) => signal.addEventListener("abort", () => setTimeout(r, 20))) };
  });
  try {
    const { store, runtime } = session();
    const first = runtime.send("t", "first");
    await until(() => runtime.isRunning("t") && Boolean(wake), "the turn runs");
    await runtime.send("t", "later");
    runtime.stop("t");
    let cancelled = 0;
    let ran = 0;
    wake!({ pending: () => true, cancel: () => cancelled++, run: async () => void ran++ });
    await first;
    await tick(30);
    assert.equal(cancelled, 1);
    assert.equal(ran, 0);
    assert.equal(turnsOf(store.timeline("t")).length, 1);
    assert.equal(store.thread("t").queue?.length, 1, "what you queued is still yours");
  } finally {
    restore();
  }
});

test("resume: a session the tool can't find any more starts again with the conversation so far", async () => {
  const texts: string[] = [];
  const { restore } = fakeClaude((o) => {
    let lost = Boolean(o.resume);
    return {
      turn: async (text, sink) => {
        texts.push(text);
        if (lost) {
          lost = false;
          throw new ResumeFailed("gone");
        }
        sink.text("On it.");
      },
    };
  });
  try {
    const { store, runtime } = session({ providerSession: "claude:old", turns: 1 });
    store.putItem("t", { kind: "user", id: "u1", turn: 1, at: 1, text: "make a todo app" });
    store.putItem("t", { kind: "text", id: "a1", turn: 1, at: 2, text: "Made it.", streaming: false });
    await runtime.send("t", "add a delete button");
    assert.equal(texts.length, 2);
    assert.match(texts[1], /This conversation started before this session[\s\S]*make a todo app[\s\S]*add a delete button/);
    assert.ok(store.timeline("t").some((x) => x.kind === "notice" && /couldn't pick up its own session/.test(x.text)));
    assert.equal(turnsOf(store.timeline("t")).at(-1)?.status, "done");
  } finally {
    restore();
  }
});

test("steer: one the tool couldn't take goes next from the queue; one it took shows as a steer", async () => {
  let release = () => {};
  const texts: string[] = [];
  let take = false;
  const { restore } = fakeClaude(() => ({
    turn: async (text) => {
      texts.push(text);
      if (texts.length === 1) await new Promise<void>((r) => (release = r));
    },
    steer: async () => take,
  }));
  try {
    const { store, runtime } = session();
    const first = runtime.send("t", "first");
    await until(() => texts.length === 1, "the turn starts");
    await runtime.send("t", "lost steer", "steer");
    assert.deepEqual(store.thread("t").queue?.map((q) => q.text), ["lost steer"]);
    take = true;
    await runtime.send("t", "taken steer", "steer");
    assert.ok(store.timeline("t").some((x) => x.kind === "user" && x.steer && x.text === "taken steer"));
    release();
    await first;
    await until(() => texts.length === 2 && !runtime.isRunning("t"), "the failed steer goes next");
    assert.equal(texts[1], "lost steer");
  } finally {
    restore();
  }
});

test("attachments: the tool gets the saved files, the prompt names them, and your message shows them as files", async () => {
  const seen: { text: string; files?: string[] }[] = [];
  const { restore } = fakeClaude(() => ({ turn: async (text, _s, _sig, files) => void seen.push({ text, files }) }));
  try {
    const { store, runtime } = session();
    await runtime.send("t", "what's in this?", "queue", undefined, ["/tmp/a/shot.png"]);
    assert.deepEqual(seen[0].files, ["/tmp/a/shot.png"]);
    assert.match(seen[0].text, /what's in this\?\n\nI attached: \/tmp\/a\/shot\.png/);
    const you = store.timeline("t").find((x) => x.kind === "user");
    assert.ok(you?.kind === "user" && you.text === "what's in this?" && you.files?.[0] === "/tmp/a/shot.png");
  } finally {
    restore();
  }
});

test("prompt cache: a Claude turn says when its cache likely runs out, an hour on a plan and five minutes on a key", async () => {
  const { restore } = fakeClaude(() => ({ turn: async (_t, sink) => sink.text("ok") }));
  try {
    const { store, runtime } = session();
    await runtime.send("t", "hi");
    const hour = (store.thread("t").cacheUntil ?? 0) - Date.now();
    assert.ok(hour > 55 * 60_000 && hour <= 60 * 60_000, "an hour on a plan");
    store.setSettings({ claudeBilling: "key" });
    runtime.keys.set("anthropic", "sk-test");
    await runtime.send("t", "again");
    const five = (store.thread("t").cacheUntil ?? 0) - Date.now();
    assert.ok(five > 4 * 60_000 && five <= 5 * 60_000, "five minutes on a key");
  } finally {
    restore();
  }
});

test("notices: a keyed notice is one line kept up to date", async () => {
  const { restore } = fakeClaude(() => ({
    turn: async (_t, sink) => {
      sink.notice("Claude is overloaded, retrying (1 of 10)", "r");
      sink.notice("Claude is overloaded, retrying (2 of 10)", "r");
      sink.text("done");
    },
  }));
  try {
    const { store, runtime } = session();
    await runtime.send("t", "hi");
    const notes = store.timeline("t").filter((x) => x.kind === "notice");
    assert.deepEqual(notes.map((x) => x.kind === "notice" && x.text), ["Claude is overloaded, retrying (2 of 10)"]);
  } finally {
    restore();
  }
});

test("after a restart: a turn cut off mid-way carries on by itself, at most three times in five minutes", async () => {
  const texts: string[] = [];
  const { restore } = fakeClaude(() => ({ turn: async (text, sink) => void (texts.push(text), sink.text("carrying on")) }));
  try {
    const home = mkdtempSync(join(tmpdir(), "lc-drivers-"));
    const before = session({ status: "running", turns: 1, providerSession: "claude:s1" }, home);
    before.store.putItem("t", { kind: "user", id: "u1", turn: 1, at: 1, text: "build it" });
    before.store.putItem("t", { kind: "turn", id: "m1", turn: 1, at: 1, agent: "forge", model: "claude:claude-opus-5-5", status: "running" });
    // It had begun: one cut before it said or did anything is given its message again (bots-restart-one-turn.test.ts).
    before.store.putItem("t", { kind: "text", id: "w1", turn: 1, at: 2, text: "I look at the build first.", streaming: false });
    before.store.flush();
    before.runtime.shutdown();
    // The engine starts again: the store reads the turn as stopped, and nobody stopped it.
    const store = new Store(home);
    const runtime = new Runtime(store, process.env);
    runtime.providerInfo = ready;
    assert.deepEqual(runtime.continueAfterRestart(), ["t"]);
    await until(() => texts.length === 1 && !runtime.isRunning("t"), "it carries on");
    assert.match(texts[0], /^Continue where you left off\./);
    assert.ok(store.timeline("t").some((x) => x.kind === "notice" && /carries on where it left off/.test(x.text)));
    assert.equal(turnsOf(store.timeline("t")).at(-1)?.status, "done");

    // A turn you stopped yourself stays stopped.
    store.putItem("t", { kind: "turn", id: "m3", turn: 3, at: Date.now(), agent: "forge", model: "claude:claude-opus-5-5", status: "stopped" });
    store.putItem("t", { kind: "notice", id: "n3", turn: 3, at: Date.now(), text: "You stopped this turn." });
    store.patchThread("t", { turns: 3, status: "idle", unread: true });
    assert.deepEqual(runtime.continueAfterRestart(), []);

    // Three times in five minutes already: it waits for you.
    for (const i of [1, 2]) store.putItem("t", { kind: "notice", id: `c${i}`, turn: 2, at: Date.now(), text: "Liner Code stopped while this turn ran, so it carries on where it left off." });
    store.putItem("t", { kind: "turn", id: "m4", turn: 4, at: Date.now(), agent: "forge", model: "claude:claude-opus-5-5", status: "stopped" });
    store.patchThread("t", { turns: 4, status: "idle", unread: true });
    assert.deepEqual(runtime.continueAfterRestart(), []);
    assert.ok(store.timeline("t").some((x) => x.kind === "notice" && x.turn === 4 && /three times in five minutes/.test(x.text)));

    // Turned off in Settings: nothing carries on.
    store.setSettings({ continueAfterRestart: false });
    assert.deepEqual(runtime.continueAfterRestart(), []);
  } finally {
    restore();
  }
});

test("limits: with the setting on, a limited session carries on once its window has reopened", async () => {
  const texts: string[] = [];
  const { restore } = fakeClaude(() => ({ turn: async (text) => void texts.push(text) }));
  try {
    const now = Date.now();
    const until0 = now - 2 * 60_000;
    const { store, runtime } = session({ status: "limited", turns: 1, limit: { message: "used up", until: until0, provider: "claude" } });
    store.putItem("t", { kind: "limit", id: "l1", turn: 1, at: until0 - 60 * 60_000, message: "used up", until: until0, provider: "claude" });
    runtime.resumeLimited(now);
    await tick(20);
    assert.equal(texts.length, 0, "off unless you turn it on");
    store.setSettings({ resumeAtReset: true });
    runtime.resumeLimited(now);
    await until(() => texts.length === 1 && !runtime.isRunning("t"), "it carries on");
    assert.equal(texts[0], "Continue where you left off.");
    assert.ok(store.timeline("t").some((x) => x.kind === "notice" && /usage window reopened/.test(x.text)));
    runtime.resumeLimited(now);
    await tick(20);
    assert.equal(texts.length, 1, "once per limit");
  } finally {
    restore();
  }
});

// ————— Claude Code's driver, against a stand-in for the SDK's query —————

type Stand = { sent: SDKUserMessage[]; emit: (m: unknown) => void; calls: { interrupts: number; stopped: string[]; backgrounded: string[] }; options: Record<string, unknown> };
/** Replaces the SDK's query(): each query is a stand-in Claude Code the test speaks for. `init` says how opening it goes. */
function standIn(init: (n: number) => Promise<unknown> = async () => ({})) {
  const made: Stand[] = [];
  const saved = sdk.query;
  sdk.query = (({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options: Record<string, unknown> }) => {
    const out: unknown[] = [];
    let wake: (() => void) | null = null;
    let ended = false;
    const s: Stand = { sent: [], emit: (m) => (out.push(m), wake?.()), calls: { interrupts: 0, stopped: [], backgrounded: [] }, options };
    made.push(s);
    const opening = init(made.length);
    opening.catch(() => {});
    void (async () => {
      for await (const m of prompt) s.sent.push(m);
    })();
    return {
      async *[Symbol.asyncIterator]() {
        while (!ended) {
          if (out.length) yield out.shift();
          else await new Promise<void>((r) => (wake = r));
        }
      },
      initializationResult: () => opening,
      interrupt: async () => void s.calls.interrupts++,
      stopTask: async (id: string) => void s.calls.stopped.push(id),
      backgroundTasks: async (id: string) => (s.calls.backgrounded.push(id), true),
      setModel: async () => {},
      setPermissionMode: async () => {},
      return: async () => ((ended = true), wake?.(), { done: true, value: undefined }),
    };
  }) as unknown as typeof sdk.query;
  return { made, restore: () => (sdk.query = saved) };
}

/** A sink that writes down what it's told. */
function recorder() {
  const r = { text: "", notices: [] as { text: string; key?: string }[], plans: [] as PlanEntry[][], errors: [] as string[], limits: [] as { message: string; until?: number }[], heard: 0, sessions: [] as string[] };
  const sink: TurnSink = {
    text: (d) => void (r.text += d),
    reasoning: () => {},
    tool: () => {},
    plan: (e) => void r.plans.push(e),
    approve: async () => ({ allow: true }),
    ask: async () => null,
    propose: async () => ({ approve: true }),
    usage: () => {},
    session: (id) => void r.sessions.push(id),
    notice: (text, key) => void r.notices.push({ text, key }),
    error: (m) => void r.errors.push(m),
    limited: (message, until) => void r.limits.push({ message, until }),
    heard: () => void r.heard++,
  };
  return { r, sink };
}

const opts = (extra: Partial<OpenOptions> = {}): OpenOptions => ({ home: testHome, cwd: "/tmp", model: "claude-opus-5-5", effort: "medium", access: "edits", soul: "", guard: true, env: { PATH: "" }, ...extra });
const text = (uuid: string, t: string) => [
  { type: "stream_event", parent_tool_use_id: null, uuid, session_id: "s", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } },
  { type: "stream_event", parent_tool_use_id: null, uuid, session_id: "s", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } } },
];
const result = (extra: Record<string, unknown> = {}) => ({ type: "result", subtype: "success", is_error: false, result: "", num_turns: 1, duration_ms: 1, duration_api_ms: 1, stop_reason: null, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {}, permission_denials: [], uuid: "r", session_id: "s", ...extra });

test("claude: a result from a turn Claude Code began itself doesn't end yours; your own result does", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts());
    const { r, sink } = recorder();
    let over = false;
    const turn = s.turn("hello", sink, new AbortController().signal).then(() => (over = true));
    await until(() => made[0]?.sent.length === 1, "your message went");
    const mine = made[0].sent[0].uuid!;
    made[0].emit(result({ origin: { kind: "task-notification" }, num_turns: 2 }));
    await tick(20);
    assert.equal(over, false, "the background work's result isn't yours");
    for (const m of text("a1", "Hi!")) made[0].emit(m);
    made[0].emit(result({ user_message_uuids: [mine] }));
    await turn;
    assert.equal(r.text, "Hi!");
    s.close();
  } finally {
    restore();
  }
});

test("claude: background work that finishes after the turn becomes a turn of its own", async () => {
  const { made, restore } = standIn();
  try {
    const wakes: WakeTurn[] = [];
    const s = claude.open(opts({ wake: (w) => void wakes.push(w) }));
    const { sink } = recorder();
    const turn = s.turn("run the tests in the background", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    made[0].emit({ type: "system", subtype: "task_started", task_id: "b1", tool_use_id: "tu1", description: "npm test", task_type: "local_bash", is_backgrounded: true, uuid: "x", session_id: "s" });
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await turn;
    // Later, with no turn running: the task finishes, and Claude Code answers about it.
    made[0].emit({ type: "system", subtype: "task_notification", task_id: "b1", status: "completed", output_file: "", summary: "npm test passed", uuid: "y", session_id: "s" });
    await tick(20);
    assert.equal(wakes.length, 0, "a notification alone isn't a turn yet");
    for (const m of text("w1", "All 12 tests pass.")) made[0].emit(m);
    await until(() => wakes.length === 1, "its first words offer a turn");
    assert.equal(wakes[0].why, "a background task finished");
    const { r, sink: sink2 } = recorder();
    const woke = wakes[0].run(sink2, new AbortController().signal);
    made[0].emit(result({ origin: { kind: "task-notification" } }));
    await woke;
    assert.equal(r.text, "All 12 tests pass.");
    assert.ok(r.notices.some((n) => n.text === "npm test passed"));
    assert.equal(wakes[0].pending(), false);
    s.close();
  } finally {
    restore();
  }
});

test("claude: Stop reaches background work, and Claude Code waking to report it stays unseen", async () => {
  const { made, restore } = standIn();
  try {
    const wakes: WakeTurn[] = [];
    const s = claude.open(opts({ wake: (w) => void wakes.push(w) }));
    const { sink } = recorder();
    const stop = new AbortController();
    const turn = s.turn("start the dev server", sink, stop.signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    made[0].emit({ type: "system", subtype: "task_started", task_id: "dev", tool_use_id: "tu1", description: "npm run dev", task_type: "local_bash", is_backgrounded: true, uuid: "x", session_id: "s" });
    await tick(10);
    stop.abort();
    await tick(10);
    assert.ok(made[0].calls.interrupts >= 1);
    assert.deepEqual(made[0].calls.stopped, ["dev"]);
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid], terminal_reason: "aborted_tools" }));
    await turn;
    made[0].emit({ type: "system", subtype: "task_notification", task_id: "dev", status: "stopped", output_file: "", summary: "stopped", uuid: "y", session_id: "s" });
    for (const m of text("w1", "The dev server stopped.")) made[0].emit(m);
    await tick(20);
    assert.equal(wakes.length, 0, "no turn about the work you stopped");
    s.close();
  } finally {
    restore();
  }
});

test("claude: a steer while a subagent runs goes as next and moves the subagent to the background, so its work goes on and Claude reads the steer", async () => {
  const { made, restore } = standIn();
  const was = { ...waits };
  Object.assign(waits, { steer: 40, steerEvery: 10, steerFor: 200 });
  try {
    const s = claude.open(opts());
    const { sink } = recorder();
    const turn = s.turn("review the repo", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    made[0].emit({ type: "assistant", parent_tool_use_id: null, uuid: "a", session_id: "s", message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "agent-call", name: "Agent", input: { subagent_type: "Explore", description: "Explore", prompt: "Look around." } }] } });
    made[0].emit({ type: "system", subtype: "task_started", task_id: "a1", tool_use_id: "agent-call", description: "Explore", task_type: "local_agent", uuid: "x", session_id: "s" });
    await tick(10);
    assert.equal(await s.steer!("only the src folder"), true);
    await until(() => made[0].sent.length === 2, "the steer went");
    const steer = made[0].sent[1];
    assert.equal(steer.priority, "next", "now would stop the subagent");
    await until(() => made[0].calls.backgrounded.length === 1, "the subagent moved to the background");
    assert.deepEqual(made[0].calls.backgrounded, ["agent-call"]);
    // Claude reads the steer in the same turn: its result answers both.
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid, steer.uuid] }));
    await turn;
    s.close();
  } finally {
    Object.assign(waits, was);
    restore();
  }
});

test("claude: an agent's row says who it is, what it was asked, its own steps and model, and what it sent back; Stop stops it alone", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts());
    const { sink } = recorder();
    const tools: ToolUpdate[] = [];
    const turn = s.turn("find the parser", { ...sink, tool: (u) => void tools.push(u) }, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    const q = made[0];
    q.emit({ type: "assistant", parent_tool_use_id: null, uuid: "a", session_id: "s", message: { id: "m1", model: "claude-sonnet-5-5", content: [{ type: "tool_use", id: "call-1", name: "Agent", input: { subagent_type: "Explore", description: "Find the parser", prompt: "Find where tide heights are parsed." } }] } });
    q.emit({ type: "system", subtype: "task_started", task_id: "t1", tool_use_id: "call-1", description: "Find the parser", task_type: "local_agent", uuid: "x", session_id: "s" });
    // Its own messages: a step, then the step's result.
    q.emit({ type: "assistant", parent_tool_use_id: "call-1", uuid: "c1", session_id: "s", message: { id: "k1", model: "claude-haiku-5-5", content: [{ type: "thinking", thinking: "The parser is likely\n in noaa.ts.", signature: "" }, { type: "tool_use", id: "r1", name: "Read", input: { file_path: "/tmp/src/noaa.ts" } }] } });
    q.emit({ type: "user", parent_tool_use_id: "call-1", session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "r1", content: "export function parse() {}" }] } });
    q.emit({ type: "system", subtype: "task_progress", task_id: "t1", tool_use_id: "call-1", description: "Find the parser", usage: { total_tokens: 1800, tool_uses: 1, duration_ms: 900 }, summary: "Reading the NOAA parser", uuid: "p", session_id: "s" });
    await until(() => tools.some((u) => u.agent?.now === "Reading the NOAA parser"), "its progress");
    // Its steps never become rows of their own: everything is its call's row.
    assert.deepEqual([...new Set(tools.map((u) => u.key))], ["call-1"]);
    const live = tools.at(-1)!.agent!;
    assert.equal(live.name, "Explore");
    assert.equal(live.task, "Find the parser");
    assert.equal(live.brief, "Find where tide heights are parsed.");
    assert.equal(live.taskId, "t1");
    assert.equal(live.model, "claude:claude-haiku-5-5");
    // Its thinking is a thought between its steps, not a tool; its call's result still lands on its call.
    assert.deepEqual(live.steps?.map(({ at, ...x }) => (assert.equal(typeof at, "number", "each step says when it began"), x)), [{ title: "The parser is likely in noaa.ts.", toolKind: "think", status: "done" }, { title: "Read src/noaa.ts", toolKind: "read", status: "done", path: "src/noaa.ts" }]);
    assert.equal(live.tools, 1);
    assert.equal(live.tokens, 1800);
    assert.equal(tools.at(-1)!.status, "running");
    // Stop reaches it alone.
    assert.equal(await s.stopAgent!("t1"), true);
    assert.deepEqual(q.calls.stopped, ["t1"]);
    assert.equal(await s.stopAgent!("nobody"), false);
    q.emit({ type: "user", parent_tool_use_id: null, session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "call-1", content: "Heights are parsed in noaa.ts.\nagentId: x1 (use SendMessage to continue)" }] }, tool_use_result: { status: "completed", agentId: "x1", prompt: "", content: [{ type: "text", text: "Heights are parsed in noaa.ts." }], totalToolUseCount: 3, totalDurationMs: 4000, totalTokens: 2400, resolvedModel: "claude-haiku-5-5", usage: {} } });
    q.emit(result({ user_message_uuids: [q.sent[0].uuid] }));
    await turn;
    const end = tools.at(-1)!;
    assert.equal(end.status, "done");
    assert.equal(end.agent?.report, "Heights are parsed in noaa.ts.");
    assert.equal(end.agent?.tools, 3);
    assert.equal(end.agent?.tokens, 2400);
    s.close();
  } finally {
    restore();
  }
});

test("claude: an agent's agent gets a row of its own, named under the one that sent it", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts());
    const { sink } = recorder();
    const tools: ToolUpdate[] = [];
    const turn = s.turn("go", { ...sink, tool: (u) => void tools.push(u) }, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    const q = made[0];
    q.emit({ type: "assistant", parent_tool_use_id: null, uuid: "a", session_id: "s", message: { id: "m1", model: "claude-sonnet-5-5", content: [{ type: "tool_use", id: "outer", name: "Agent", input: { description: "Write fixtures", prompt: "Write them." } }] } });
    q.emit({ type: "assistant", parent_tool_use_id: "outer", uuid: "c1", session_id: "s", message: { id: "k1", model: "claude-sonnet-5-5", content: [{ type: "tool_use", id: "inner", name: "Agent", input: { subagent_type: "Explore", description: "Fetch a week", prompt: "Fetch it." } }] } });
    q.emit({ type: "user", parent_tool_use_id: "outer", session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "inner", content: "Fetched." }] } });
    q.emit({ type: "user", parent_tool_use_id: null, session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "outer", content: "Written." }] } });
    q.emit(result({ user_message_uuids: [q.sent[0].uuid] }));
    await turn;
    const inner = tools.filter((u) => u.key === "inner");
    assert.equal(inner[0].agent?.parentKey, "outer");
    assert.equal(inner[0].agent?.name, "Explore");
    assert.equal(inner.at(-1)?.status, "done");
    assert.equal(inner.at(-1)?.agent?.report, "Fetched.");
    // The outer one counts it as a step of its own.
    assert.equal(tools.filter((u) => u.key === "outer").at(-1)?.agent?.steps?.[0]?.title, "Explore: Fetch a week");
    s.close();
  } finally {
    restore();
  }
});

test("claude: a session it can't resume says so before your message goes, and the next turn starts a new one", async () => {
  const { made, restore } = standIn(async (n) => {
    if (n === 1) throw new Error("Claude Code returned an error result: No conversation found with session ID: old");
    return {};
  });
  try {
    const s = claude.open(opts({ resume: "old" }));
    const { sink } = recorder();
    await assert.rejects(s.turn("hi", sink, new AbortController().signal), (e) => e instanceof ResumeFailed);
    assert.equal(made[0].sent.length, 0, "nothing was sent to the lost session");
    const turn = s.turn("hi again", sink, new AbortController().signal);
    await until(() => made[1]?.sent.length === 1, "a new session takes it");
    assert.equal(made[1].options.resume, undefined);
    made[1].emit(result({ user_message_uuids: [made[1].sent[0].uuid] }));
    await turn;
    s.close();
  } finally {
    restore();
  }
});

test("claude: task tools, retries, compaction and a blocked answer's limit reach the sink", async () => {
  const { made, restore } = standIn();
  try {
    const s = claude.open(opts());
    const { r, sink } = recorder();
    const turn = s.turn("plan it", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    const q = made[0];
    q.emit({ type: "system", subtype: "api_retry", attempt: 1, max_retries: 10, retry_delay_ms: 1, error_status: 529, error: "overloaded", uuid: "x", session_id: "s" });
    q.emit({ type: "system", subtype: "api_retry", attempt: 2, max_retries: 10, retry_delay_ms: 1, error_status: 529, error: "overloaded", uuid: "x", session_id: "s" });
    q.emit({ type: "assistant", parent_tool_use_id: null, uuid: "a", session_id: "s", message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "c1", name: "TaskCreate", input: { subject: "Write tests", description: "" } }] } });
    q.emit({ type: "user", parent_tool_use_id: null, session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: "Task #1 created successfully: Write tests" }] }, tool_use_result: { task: { id: "1", subject: "Write tests" } } });
    q.emit({ type: "assistant", parent_tool_use_id: null, uuid: "b", session_id: "s", message: { id: "m2", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "c2", name: "TaskUpdate", input: { taskId: "1", status: "in_progress" } }] } });
    q.emit({ type: "user", parent_tool_use_id: null, session_id: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "c2", content: "Updated task #1 status" }] }, tool_use_result: { success: true, taskId: "1", updatedFields: ["status"] } });
    q.emit({ type: "system", subtype: "status", status: "compacting", uuid: "x", session_id: "s" });
    q.emit({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: 150000, post_tokens: 12000 }, uuid: "x", session_id: "s" });
    q.emit({ type: "assistant", parent_tool_use_id: null, uuid: "c", session_id: "s", error: "rate_limit", api_error_params: { rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: 1900000000 } }, message: { id: "m3", model: "<synthetic>", content: [{ type: "text", text: "limit" }] } });
    q.emit(result({ user_message_uuids: [q.sent[0].uuid], is_error: true, result: "You've hit your limit" }));
    await turn;
    const retries = r.notices.filter((n) => /overloaded/.test(n.text));
    assert.equal(retries.length, 2);
    assert.equal(retries[0].key, retries[1].key, "one line, counting up");
    assert.match(retries[1].text, /Claude is overloaded, retrying \(2 of 10\)/);
    assert.deepEqual(r.plans.at(-1), [{ title: "Write tests", status: "in_progress" }]);
    const compact = r.notices.filter((n) => /ompact/.test(n.text));
    assert.equal(compact[0].key, compact[1].key);
    assert.match(compact[1].text, /from 150k to 12k tokens/);
    assert.deepEqual(r.limits, [{ message: "Your Claude plan's 5-hour limit is used up.", until: 1900000000 * 1000 }]);
    assert.ok(r.heard > 0);
    s.close();
  } finally {
    restore();
  }
});

test("claude: a result that failed always says why", () => {
  const base = result() as unknown as SDKResultMessage;
  assert.equal(resultError(base), undefined);
  assert.match(resultError({ ...base, terminal_reason: "prompt_too_long" } as SDKResultMessage)!, /context window/);
  assert.match(resultError({ ...base, api_error_status: 529, is_error: true } as SDKResultMessage)!, /overloaded/);
  assert.equal(resultError({ ...base, terminal_reason: "aborted_streaming", is_error: true } as SDKResultMessage), undefined);
  assert.equal(resultError({ ...base, subtype: "error_during_execution", errors: ["[ede_diagnostic] x", "The tool broke."] } as unknown as SDKResultMessage), "The tool broke.");
  assert.match(resultError({ ...base, is_error: true, terminal_reason: "api_error", result: "API Error: 500 boom" } as SDKResultMessage)!, /API Error: 500 boom/);
  assert.match(signedOut("/Users/x/.claude-work"), /claude auth login with CLAUDE_CONFIG_DIR=\/Users\/x\/\.claude-work/);
  assert.doesNotMatch(signedOut(), /CLAUDE_CONFIG_DIR/);
});

test("claude: the task list follows its tools across turns", () => {
  let list: TaskList = new Map();
  list = applyTaskTool(list, "TaskCreate", { subject: "A" }, { task: { id: "1", subject: "A" } })!;
  list = applyTaskTool(list, "TaskCreate", { subject: "B" }, "Task #2 created successfully: B")!;
  list = applyTaskTool(list, "TaskUpdate", { taskId: "1", status: "completed" }, { success: true, taskId: "1" })!;
  assert.deepEqual([...list.values()], [{ title: "A", status: "completed" }, { title: "B", status: "pending" }]);
  assert.equal(applyTaskTool(list, "TaskUpdate", { taskId: "1", status: "completed" }, { success: true }), undefined, "no change");
  list = applyTaskTool(list, "TaskUpdate", { taskId: "2", status: "deleted" }, { success: true })!;
  assert.deepEqual([...list.keys()], ["1"]);
  list = applyTaskTool(list, "TaskList", {}, { tasks: [{ id: "7", subject: "C", status: "in_progress", blockedBy: [] }] })!;
  assert.deepEqual([...list.values()], [{ title: "C", status: "in_progress" }]);
});

test("claude: images and PDFs go as content blocks within what a conversation holds; others by their path", () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-attach-"));
  const png = join(dir, "shot.png");
  writeFileSync(png, Buffer.from("89504e470d0a1a0a", "hex"));
  const pdf = join(dir, "spec.pdf");
  writeFileSync(pdf, "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");
  const txt = join(dir, "notes.txt");
  writeFileSync(txt, "hello");
  assert.equal(pdfPages(readFileSync(pdf)), 1);
  const budget = { bytes: 0, pages: 0 };
  const out = withFiles("look", [png, pdf, txt], budget);
  assert.ok(Array.isArray(out));
  assert.deepEqual(out.map((b) => b.type), ["image", "document", "text"]);
  assert.equal(budget.pages, 1);
  // A conversation that holds all it can: the files go by path, the text alone.
  assert.equal(withFiles("look", [png], { bytes: 28 * 1024 * 1024, pages: 0 }), "look");
});

// ————— Codex's app server and an ACP agent, as small scripts that speak their protocols —————

/** Writes an executable stand-in for an agent: `on` answers each JSON-RPC message, and every message is logged. */
function script(name: string, on: string) {
  const dir = mkdtempSync(join(tmpdir(), "lc-agent-"));
  const file = join(dir, name);
  writeFileSync(
    file,
    `#!/usr/bin/env node
const fs = require("fs");
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const mode = process.env.FAKE_MODE || "";
let n = 0, buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    fs.appendFileSync(process.env.FAKE_LOG, line + "\\n");
    n++;
    ${on}
  }
});
`,
    { mode: 0o755 },
  );
  const log = join(dir, "log.jsonl");
  writeFileSync(log, "");
  const read = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { id?: number; method?: string; params?: Record<string, unknown> });
  return { file, log, read };
}

const CODEX = `
switch (m.method) {
  case "initialize": send({ id: m.id, result: {} }); break;
  case "thread/resume":
    if (mode === "archived" && !fs.readFileSync(process.env.FAKE_LOG, "utf8").includes("thread/unarchive")) send({ id: m.id, error: { code: -1, message: "session " + m.params.threadId + " is archived; run codex unarchive" } });
    else if (mode === "lost") send({ id: m.id, error: { code: -1, message: "no rollout found for thread" } });
    else send({ id: m.id, result: { thread: { id: m.params.threadId } } });
    break;
  case "thread/start": send({ id: m.id, result: { thread: { id: "new-thread" } } }); break;
  case "turn/start":
    if (mode !== "late") send({ id: m.id, result: { turn: { id: "turn-1" } } });
    if (mode === "child") {
      // A subagent's thread streams on the same connection, ends its own turn and reports its own totals;
      // Codex compacts mid-turn; then the parent says its piece and ends.
      const u = (threadId, input) => send({ method: "thread/tokenUsage/updated", params: { threadId, tokenUsage: { total: { inputTokens: input, cachedInputTokens: 0, outputTokens: 10 }, last: { inputTokens: 50, totalTokens: input }, modelContextWindow: 400000 } } });
      setTimeout(() => u("new-thread", 100000), 5);
      setTimeout(() => send({ method: "item/agentMessage/delta", params: { threadId: "child", itemId: "c1", delta: "child words " } }), 10);
      setTimeout(() => u("child", 5000), 15);
      setTimeout(() => send({ method: "turn/completed", params: { threadId: "child", turn: { id: "child-turn", status: "completed" } } }), 20);
      setTimeout(() => send({ method: "thread/compacted", params: { threadId: "new-thread", turnId: "turn-1" } }), 25);
      setTimeout(() => u("new-thread", 101000), 30);
      setTimeout(() => send({ method: "item/agentMessage/delta", params: { threadId: "new-thread", itemId: "p1", delta: "parent words" } }), 35);
      setTimeout(() => send({ method: "turn/completed", params: { threadId: "new-thread", turn: { id: "turn-1", status: "completed" } } }), 40);
    } else if (mode === "late") {
      // The first turn is stopped; its interrupted end only comes once the next turn has begun.
      const first = fs.readFileSync(process.env.FAKE_LOG, "utf8").split("turn/start").length === 2;
      send({ id: m.id, result: { turn: { id: first ? "late-1" : "late-2" } } });
      if (!first) {
        setTimeout(() => send({ method: "turn/completed", params: { threadId: "new-thread", turn: { id: "late-1", status: "interrupted" } } }), 5);
        setTimeout(() => send({ method: "item/agentMessage/delta", params: { threadId: "new-thread", itemId: "p2", delta: "second answer" } }), 30);
        setTimeout(() => send({ method: "turn/completed", params: { threadId: "new-thread", turn: { id: "late-2", status: "completed" } } }), 40);
      }
      break;
    }
    if (mode !== "hold" && mode !== "child") setTimeout(() => send({ method: "turn/completed", params: { turn: { status: "completed" } } }), 10);
    break;
  case "turn/steer": send({ id: m.id, error: { code: -1, message: "no active turn to steer" } }); break;
  default: if (m.id !== undefined) send({ id: m.id, result: {} });
}`;

test("codex: an archived thread is unarchived and resumed; a lost one starts a new thread and says so", async () => {
  const { CodexServerSession } = await import("../src/providers/codex-server.ts");
  const fake = script("codex", CODEX);
  // An empty CODEX_HOME keeps the person's own Codex config (its model_reasoning_summary) out of what this test sees.
  const home = mkdtempSync(join(tmpdir(), "lc-codex-home-"));
  const env = (mode: string) => ({ ...process.env, CODEX_HOME: home, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log, FAKE_MODE: mode });
  const { sink } = recorder();

  const archived = new CodexServerSession(opts({ resume: "t-1", env: env("archived") }));
  await archived.turn("hi", sink, new AbortController().signal);
  archived.close();
  const sent = fake.read();
  assert.ok(sent.some((m) => m.method === "thread/unarchive" && m.params?.threadId === "t-1"));
  assert.ok(sent.filter((m) => m.method === "thread/resume").every((m) => m.params?.excludeTurns === true));
  assert.ok(!sent.some((m) => m.method === "thread/start"), "the archived thread itself goes on");

  writeFileSync(fake.log, "");
  const png = join(mkdtempSync(join(tmpdir(), "lc-img-")), "shot.png");
  writeFileSync(png, Buffer.from("89504e470d0a1a0a", "hex"));
  const lost = new CodexServerSession(opts({ resume: "t-2", model: "gpt-6-luna", env: env("lost") }));
  await assert.rejects(lost.turn("hi", sink, new AbortController().signal), (e) => e instanceof ResumeFailed);
  await lost.turn("hi again", sink, new AbortController().signal, [png]);
  lost.close();
  const start = fake.read().find((m) => m.method === "turn/start");
  assert.equal(start?.params?.threadId, "new-thread");
  assert.equal(start?.params?.summary, "auto");
  const input = start?.params?.input as { type: string; url?: string }[];
  assert.equal(input[1].type, "image");
  assert.match(input[1].url ?? "", /^data:image\/png;base64,/);
});

test("codex: a steer Codex turns down says so, so the runtime can send it next", async () => {
  const { CodexServerSession } = await import("../src/providers/codex-server.ts");
  const fake = script("codex", CODEX);
  const s = new CodexServerSession(opts({ env: { ...process.env, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log, FAKE_MODE: "hold" } }));
  const { sink } = recorder();
  const stop = new AbortController();
  const turn = s.turn("work", sink, stop.signal);
  await until(() => fake.read().some((m) => m.method === "turn/start"), "the turn starts");
  await tick(20);
  assert.equal(await s.steer("and this"), false);
  stop.abort();
  await turn;
  s.close();
});

test("codex: a subagent's thread and a mid-turn compaction don't end the turn or write into it; each thread's totals count once", async () => {
  const { CodexServerSession } = await import("../src/providers/codex-server.ts");
  const fake = script("codex", CODEX);
  const s = new CodexServerSession(opts({ env: { ...process.env, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log, FAKE_MODE: "child" } }));
  const { r, sink } = recorder();
  const used: Partial<Usage>[] = [];
  sink.usage = (u) => void used.push(u);
  await s.turn("work", sink, new AbortController().signal);
  s.close();
  assert.equal(r.text, "parent words", "the turn lasts to its own end, and only its own words are in it");
  // Parent 100k (nothing to count from yet: its last request), the child's 5k on its own, then the parent's 1k more.
  assert.deepEqual(used.map((u) => u.inputTokens), [50, 50, 1000]);
  assert.deepEqual(used.map((u) => u.contextTokens), [100000, undefined, 101000], "a subagent's context isn't this conversation's");
});

test("codex: a stopped turn's late end doesn't end the turn after it", async () => {
  const { CodexServerSession } = await import("../src/providers/codex-server.ts");
  const fake = script("codex", CODEX);
  const s = new CodexServerSession(opts({ env: { ...process.env, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log, FAKE_MODE: "late" } }));
  const stop = new AbortController();
  const first = s.turn("one", recorder().sink, stop.signal);
  await until(() => fake.read().some((m) => m.method === "turn/start"), "the first turn starts");
  await tick(20);
  stop.abort();
  await first;
  const { r, sink } = recorder();
  await s.turn("two", sink, new AbortController().signal);
  s.close();
  assert.equal(r.text, "second answer");
});

test("codex: a request with no process to answer it fails at once; the process before ending late leaves the next one alone", async () => {
  const { CodexServer } = await import("../src/providers/codex-server.ts");
  const fake = script("codex", CODEX);
  const srv = new CodexServer({ ...process.env, LINER_BIN_CODEX: fake.file, FAKE_LOG: fake.log }, "/tmp");
  await srv.ready();
  srv.close();
  await assert.rejects(srv.request("thread/start", {}), /isn't running/);
  // Started again at once, while the first is still ending: its end fails nothing of the new one's.
  await srv.ready();
  await tick(100);
  assert.ok(await srv.request("thread/start", {}));
  srv.close();
});

const ACP = `
if (m.id === 900 && !m.method) send({ id: global.prompt, result: { stopReason: "cancelled" } });
switch (m.method) {
  case "initialize": send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: { image: true } } } }); break;
  case "session/load":
    if (mode === "loads" || mode === "hang1") send({ id: m.id, result: { models: { currentModelId: "old-model", availableModels: [] } } });
    else send({ id: m.id, error: { code: -32002, message: "session not found" } });
    break;
  case "session/new": send({ id: m.id, result: { sessionId: "s-new" } }); break;
  case "session/prompt":
    if (mode === "ask") {
      global.prompt = m.id;
      send({ jsonrpc: "2.0", id: 900, method: "session/request_permission", params: { sessionId: m.params.sessionId, toolCall: { toolCallId: "c1", kind: "execute", title: "Run make", rawInput: { command: "make" } }, options: [{ optionId: "yes", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }] } });
      break;
    }
    if (mode === "tree" && !global.kid) {
      global.kid = require("child_process").spawn("sleep", ["60"], { stdio: "ignore" });
      fs.writeFileSync(process.env.FAKE_LOG + ".pid", String(global.kid.pid));
    }
    // hang1: only the first prompt, in the first process, hangs.
    if (mode === "hang" || (mode === "hang1" && fs.readFileSync(process.env.FAKE_LOG, "utf8").split("session/prompt").length === 2)) break;
    send({ id: m.id, result: { stopReason: "end_turn" } });
    break;
  default: if (m.id !== undefined) send({ id: m.id, result: {} });
}`;

test("acp: a session it can't load is said, not swapped in silence; images go when the agent takes them", async () => {
  const { acpProvider } = await import("../src/providers/acp.ts");
  const fake = script("agent", ACP);
  const p = acpProvider("acp.fake" as ProviderInfo["id"], { label: "Fake", cmd: [fake.file], login: "" });
  const s = p.open(opts({ resume: "s-old", env: { ...process.env, FAKE_LOG: fake.log } }));
  const { sink } = recorder();
  await assert.rejects(s.turn("hi", sink, new AbortController().signal), (e) => e instanceof ResumeFailed);
  const png = join(mkdtempSync(join(tmpdir(), "lc-img-")), "shot.png");
  writeFileSync(png, Buffer.from("89504e470d0a1a0a", "hex"));
  await s.turn("look at this", sink, new AbortController().signal, [png]);
  s.close();
  const prompt = fake.read().find((m) => m.method === "session/prompt");
  const blocks = prompt?.params?.prompt as { type: string; mimeType?: string }[];
  assert.deepEqual(blocks.map((b) => b.type), ["text", "image"]);
  assert.equal(blocks[1].mimeType, "image/png");
});

test("acp: Stop ends the turn when the agent doesn't finish cancelling, and its process is stopped", async () => {
  const { acpProvider, setCancelMs } = await import("../src/providers/acp.ts");
  const fake = script("agent", ACP);
  setCancelMs(100);
  try {
    const p = acpProvider("acp.fake" as ProviderInfo["id"], { label: "Fake", cmd: [fake.file], login: "" });
    const s = p.open(opts({ env: { ...process.env, FAKE_LOG: fake.log, FAKE_MODE: "hang" } }));
    const { sink } = recorder();
    const stop = new AbortController();
    const turn = s.turn("work", sink, stop.signal);
    await until(() => fake.read().some((m) => m.method === "session/prompt"), "the prompt went");
    const at = Date.now();
    stop.abort();
    await turn;
    assert.ok(Date.now() - at < 2000, "it didn't wait for the agent");
    assert.ok(fake.read().some((m) => m.method === "session/cancel"));
    s.close();
  } finally {
    setCancelMs(15_000);
  }
});

test("acp: a session loaded to change its model gets that model", async () => {
  const { acpProvider } = await import("../src/providers/acp.ts");
  const fake = script("agent", ACP);
  const p = acpProvider("acp.fake" as ProviderInfo["id"], { label: "Fake", cmd: [fake.file], login: "" });
  const s = p.open(opts({ resume: "s-old", model: "new-model", env: { ...process.env, FAKE_LOG: fake.log, FAKE_MODE: "loads" } }));
  await s.turn("hi", recorder().sink, new AbortController().signal);
  s.close();
  const sent = fake.read();
  assert.ok(!sent.some((m) => m.method === "session/new"), "the session itself goes on");
  assert.deepEqual(sent.find((m) => m.method === "session/set_model")?.params, { sessionId: "s-old", modelId: "new-model" });
});

test("acp: the process Stop gave up on ending late doesn't fail the next turn's start", async () => {
  const { acpProvider, setCancelMs } = await import("../src/providers/acp.ts");
  const fake = script("agent", ACP);
  setCancelMs(50);
  try {
    const p = acpProvider("acp.fake" as ProviderInfo["id"], { label: "Fake", cmd: [fake.file], login: "" });
    const s = p.open(opts({ env: { ...process.env, FAKE_LOG: fake.log, FAKE_MODE: "hang1" } }));
    const stop = new AbortController();
    const first = s.turn("work", recorder().sink, stop.signal);
    await until(() => fake.read().some((m) => m.method === "session/prompt"), "the prompt went");
    stop.abort();
    await first;
    // At once, as a queued message would: a new process starts while the old one is still going.
    const { r, sink } = recorder();
    await s.turn("next", sink, new AbortController().signal);
    s.close();
    assert.deepEqual(r.errors, []);
    assert.equal(fake.read().filter((m) => m.method === "session/prompt").length, 2);
  } finally {
    setCancelMs(15_000);
  }
});

test("claude: the context window is the main model's, not a subagent's; a resumed query's first turn keeps its cost when it counted from nothing", async () => {
  const { made, restore } = standIn();
  const mu = (input: number, output: number, cost: number, window: number) => ({ inputTokens: input, outputTokens: output, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, webSearchRequests: 0, costUSD: cost, contextWindow: window, maxOutputTokens: 1 });
  try {
    const s = claude.open(opts({ resume: "old" }));
    const used: Partial<Usage>[] = [];
    const { sink } = recorder();
    sink.usage = (u) => void used.push(u);
    const turn = s.turn("hi", sink, new AbortController().signal);
    await until(() => made[0]?.sent.length === 1, "your message went");
    const q = made[0];
    q.emit({ type: "assistant", parent_tool_use_id: null, uuid: "a", session_id: "s", message: { id: "m1", model: "claude-sonnet-5-5", content: [{ type: "text", text: "hi" }] } });
    // Sonnet answers on a 200k window; an Opus subagent with 1M ran too. This process counted from nothing.
    q.emit(result({ user_message_uuids: [q.sent[0].uuid], usage: { input_tokens: 500, output_tokens: 40 }, total_cost_usd: 9.99, modelUsage: { "claude-sonnet-5-5": mu(500, 40, 0.02, 200000), "claude-opus-5-5": mu(3000, 100, 0.1, 1000000) } }));
    await turn;
    // A resumed query that carried totals over from before: no match, so no cost is guessed.
    const t2 = s.turn("again", sink, new AbortController().signal);
    await until(() => q.sent.length === 2, "the second message went");
    q.emit(result({ user_message_uuids: [q.sent[1].uuid], usage: { input_tokens: 10, output_tokens: 1 }, total_cost_usd: 10.04, modelUsage: { "claude-sonnet-5-5": mu(510, 41, 0.03, 200000), "claude-opus-5-5": mu(3000, 100, 0.1, 1000000) } }));
    await t2;
    s.close();
    assert.equal(used.at(-2)?.contextWindow, 200000);
    assert.equal(used.at(-2)?.costUsd?.toFixed(2), "0.12", "the models' own costs, not a total carried over");
    assert.equal(used.at(-1)?.costUsd?.toFixed(2), "0.05", "after that, what the total grew by");
  } finally {
    restore();
  }
});

test("codex exec: a thread it can't resume is a failed resume, the next turn starts a new one; cached input counts once; images go with -i", async () => {
  const { codex } = await import("../src/providers/codex.ts");
  const dir = mkdtempSync(join(tmpdir(), "lc-codex-exec-"));
  const log = join(dir, "args.jsonl");
  writeFileSync(
    join(dir, "codex"),
    `#!/usr/bin/env node
const fs = require("fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n");
if (args.includes("resume")) { process.stderr.write("Error: thread/resume failed: no rollout found for thread t-old\\n"); process.exit(1); }
const out = (e) => process.stdout.write(JSON.stringify(e) + "\\n");
out({ type: "thread.started", thread_id: "t-new" });
out({ type: "item.completed", item: { id: "i1", type: "agent_message", text: "Done." } });
out({ type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 5 } });
`,
    { mode: 0o755 },
  );
  const png = join(dir, "shot.png");
  writeFileSync(png, Buffer.from("89504e470d0a1a0a", "hex"));
  const s = codex.open(opts({ resume: "t-old", env: { PATH: `${dir}:${dirname(process.execPath)}:/usr/bin:/bin` } }));
  const { r, sink } = recorder();
  const used: Partial<Usage>[] = [];
  sink.usage = (u) => void used.push(u);
  await assert.rejects(s.turn("hi", sink, new AbortController().signal), (e) => e instanceof ResumeFailed);
  await s.turn("hi again", sink, new AbortController().signal, [png]);
  s.close();
  const calls = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
  assert.ok(!calls[1].includes("resume"), "a new thread, not the lost one again");
  assert.deepEqual(calls[1].slice(calls[1].indexOf("-i"), calls[1].indexOf("-i") + 2), ["-i", png]);
  assert.equal(r.text, "Done.");
  assert.deepEqual(used.at(-1), { inputTokens: 60, cacheReadTokens: 40, outputTokens: 5 });
});

test("codex exec: it can't stop to ask, so Ask first and Reviewer decides only read, and it says so once", async () => {
  const { codex } = await import("../src/providers/codex.ts");
  const dir = mkdtempSync(join(tmpdir(), "lc-codex-access-"));
  const log = join(dir, "args.jsonl");
  writeFileSync(
    join(dir, "codex"),
    `#!/usr/bin/env node
const fs = require("fs");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n");
const out = (e) => process.stdout.write(JSON.stringify(e) + "\\n");
out({ type: "thread.started", thread_id: "t-new" });
out({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
`,
    { mode: 0o755 },
  );
  const sandbox = async (access: OpenOptions["access"]) => {
    writeFileSync(log, "");
    const s = codex.open(opts({ access, env: { PATH: `${dir}:${dirname(process.execPath)}:/usr/bin:/bin` } }));
    const notices: string[] = [];
    const { sink } = recorder();
    sink.notice = (t) => void notices.push(t);
    await s.turn("one", sink, new AbortController().signal);
    await s.turn("two", sink, new AbortController().signal);
    s.close();
    const args = JSON.parse(readFileSync(log, "utf8").trim().split("\n")[0]) as string[];
    return { sandbox: args.find((a) => a.startsWith("sandbox_mode=")), notices };
  };
  for (const access of ["ask", "review"] as const) {
    const out = await sandbox(access);
    assert.equal(out.sandbox, `sandbox_mode="read-only"`, access);
    assert.equal(out.notices.length, 1, "said once");
    assert.match(out.notices[0], /can't stop to ask/);
  }
  assert.deepEqual(await sandbox("read"), { sandbox: `sandbox_mode="read-only"`, notices: [] });
  assert.deepEqual(await sandbox("edits"), { sandbox: `sandbox_mode="workspace-write"`, notices: [] });
  assert.deepEqual(await sandbox("auto"), { sandbox: `sandbox_mode="workspace-write"`, notices: [] });
  assert.deepEqual(await sandbox("full"), { sandbox: `sandbox_mode="danger-full-access"`, notices: [] });
});

test("acp: Stop while it asks answers cancelled; a loaded session isn't sent its instructions again; closing stops what the agent started", async () => {
  const { acpProvider } = await import("../src/providers/acp.ts");
  const fake = script("agent", ACP);
  const p = acpProvider("acp.fake" as ProviderInfo["id"], { label: "Fake", cmd: [fake.file], login: "" });

  const asking = p.open(opts({ access: "ask", env: { ...process.env, FAKE_LOG: fake.log, FAKE_MODE: "ask" } }));
  const { sink } = recorder();
  const stop = new AbortController();
  sink.approve = (_req, signal) => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("stopped"))));
  const turn = asking.turn("make it", sink, stop.signal);
  await until(() => fake.read().some((m) => m.method === "session/prompt"), "it asked");
  await tick(30);
  stop.abort();
  await turn;
  asking.close();
  const answer = fake.read().find((m) => m.id === 900 && !m.method) as { result?: { outcome?: { outcome?: string } } } | undefined;
  assert.equal(answer?.result?.outcome?.outcome, "cancelled");

  writeFileSync(fake.log, "");
  const loaded = p.open(opts({ resume: "s-old", soul: "YOUR INSTRUCTIONS", env: { ...process.env, FAKE_LOG: fake.log, FAKE_MODE: "loads" } }));
  await loaded.turn("hi", recorder().sink, new AbortController().signal);
  loaded.close();
  const prompt = fake.read().find((m) => m.method === "session/prompt")?.params?.prompt as { text?: string }[];
  assert.equal(prompt[0].text, "hi");

  const tree = p.open(opts({ env: { ...process.env, FAKE_LOG: fake.log, FAKE_MODE: "tree" } }));
  await tree.turn("go", recorder().sink, new AbortController().signal);
  const kid = Number(readFileSync(`${fake.log}.pid`, "utf8"));
  tree.close();
  await until(() => {
    try {
      process.kill(kid, 0);
      return false;
    } catch {
      return true;
    }
  }, "the agent's own process is gone too");
});
