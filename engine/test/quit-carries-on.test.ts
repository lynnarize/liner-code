/*
  Quitting Liner Code is not the person's Stop. The engine ends every tool as it quits, and a turn cut that way was written down as
  "You stopped this turn.": the session never went on, a bot's work ended stopped, the rows of its plan that waited stayed in line
  for good, and a bot asked something heard that the person had stopped the other. Now such a turn is left as a crash leaves it,
  still going, and nobody is told it ended. A turn the person stopped before the quit stays stopped.
  Run with `node --test engine/test/quit-carries-on.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { emptyUsage } from "../../contracts/src/index.ts";
import type { Provider } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";
import { Gates, tick, until } from "./bots-stand-in.ts";
import { again, asks, idle, rig, write, type Turn } from "./bots-team-rig.ts";

const MARK = "You stopped this turn.";

/** A turn that waits until it is stopped, as a tool in a long command does, then ends as its tool lets go. */
const waits = (signal: AbortSignal) => new Promise<void>((r) => (signal.aborted ? r() : signal.addEventListener("abort", () => setTimeout(r, 5), { once: true })));

test("A session that works as Liner Code quits carries on when it starts again, twice in a row too, and one the person stopped first doesn't", async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-quit-"));
  const dir = mkdtempSync(join(tmpdir(), "lc-quit-p-"));
  const saved = providers.claude;
  const sent: string[] = [];
  let long = true;
  providers.claude = { ...saved, open: () => ({ close() {}, turn: async (text: string, sink: { text: (s: string) => void }, signal: AbortSignal) => (sent.push(text), long ? await waits(signal) : sink.text("Done.")) }) } as unknown as Provider;
  const start = () => {
    const store = new Store(home);
    const runtime = new Runtime(store, { PATH: "/usr/bin:/bin" });
    runtime.providerInfo = [{ id: "claude", label: "Claude Code", available: true, signedIn: true, models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }] } as never];
    return { store, runtime };
  };
  try {
    let { store, runtime } = start();
    store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: 1 });
    for (const id of ["goes", "stopped"]) store.putThread({ id, projectId: "p", title: id, agent: "@claude:claude-opus-5-5", status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
    void runtime.send("goes", "a long one");
    void runtime.send("stopped", "another");
    await until(() => sent.length === 2, "both work");
    runtime.stop("stopped");
    await until(() => !runtime.isRunning("stopped"), "the stop");
    for (const round of [1, 2]) {
      const n = sent.length;
      await runtime.shutdown();
      await tick(30);
      store.flush();
      assert.ok(!store.timeline("goes").some((x) => x.kind === "notice" && x.text === MARK), `quit ${round} is not a Stop`);
      ({ store, runtime } = start());
      assert.deepEqual(runtime.continueAfterRestart(), ["goes"], `start ${round}`);
      await until(() => sent.length === n + 1, "it goes on");
    }
    assert.ok(store.timeline("stopped").some((x) => x.kind === "notice" && x.text === MARK), "yours stays yours");
    long = false;
    await runtime.shutdown();
    await tick(30);
  } finally {
    providers.claude = saved;
  }
});

/** The engine quits as main.ts quits it: every tool let go, what is known saved, and what winds down after that heard too. */
async function quit(r: { e: { runtime: Runtime; store: Store } }) {
  await r.e.runtime.shutdown();
  // A turn's end is written after its last snapshot of the project, which takes git a moment.
  await until(() => r.e.store.threads.every((t) => !r.e.runtime.isRunning(t.id)), "every turn wound down");
  await tick(400);
  r.e.store.flush();
}

test("A plan half done as Liner Code quits goes on: its work isn't ended, the row that waits gets its turn, a plain helper too, and the lead hears it once", async () => {
  let long = true;
  const work: Turn = async ({ who, sink, signal }) => (who ? sink.text("OK.") : long ? waits(signal) : sink.text("Done."));
  const r = await rig(work);
  const { f, cove, keel, p } = r;
  try {
    await r.e.bots.call(cove.threadId, "bot_plan", { project: p.name, rows: [{ bot: "Keel", title: "Change", brief: "Make the change to the tables." }, { bot: "Gull", title: "Check", brief: "Read the change and say what is wrong.", after: "Keel" }, { bot: "helper", title: "Tidy", brief: "Tidy the readme's first section." }] });
    await r.e.call("bots.plan.start", { id: r.e.store.botPlans[0].id });
    await until(() => r.e.store.botTasks.filter((t) => t.threadId && r.e.runtime.isRunning(t.threadId)).length === 2, "the change and the helper work");
    await quit(r);
    assert.deepEqual(r.e.store.botTasks.map((t) => t.state).sort(), ["line", "working", "working"], "nothing of it ended");
    long = false;
    const e2 = again(r);
    e2.runtime.continueAfterRestart();
    e2.bots.start();
    await until(() => e2.store.botTasks.every((t) => t.state === "done"), "all of it is done");
    await until(() => idle(e2, cove.threadId) && f.texts.some((x) => /of the plan the person started have come back/.test(x.text)), "the lead hears it");
    assert.equal(f.texts.filter((x) => /of the plan the person started ha(s|ve) come back/.test(x.text)).length, 1, "once");
    assert.equal(e2.store.botTasks.find((t) => t.botId === keel.id)?.state, "done");
  } finally {
    f.restore();
  }
});

test("A bot that is answering another as Liner Code quits is asked again when it starts, and the one that asked is told of no stop", async () => {
  let long = true;
  const r = await rig(async ({ who, text, sink, signal, call }) => {
    if (who === "Cove" && text.startsWith("Ask")) return void (await call("bot_message", { to: "Keel", message: "Which tests are slow?" }), sink.text("Asked."));
    if (who === "Keel" && long) return waits(signal);
    sink.text("The login tests.");
  });
  try {
    await write(r.e, r.cove, "Ask Keel");
    await until(() => asks(r.e)[0]?.state === "asking" && idle(r.e, r.cove.threadId), "Keel answers");
    await quit(r);
    assert.equal(asks(r.e)[0].state, "asking", "not dropped");
    long = false;
    const e2 = again(r);
    e2.runtime.continueAfterRestart();
    e2.bots.start();
    await until(() => Boolean(asks(e2)[0].heard) && idle(e2, r.cove.threadId), "answered and heard");
    assert.equal(asks(e2)[0].state, "answered");
    assert.ok(!r.f.texts.some((x) => /the person stopped/.test(x.text)));
  } finally {
    r.f.restore();
  }
});

test("With all bots paused a quit changes nothing: what Pause held is still held, and Resume carries it on", async () => {
  const gates = new Gates();
  const r = await rig(async ({ who, sink, signal }) => {
    if (!who) await gates.wait(signal);
    sink.text("Done.");
  });
  try {
    await r.e.bots.call(r.cove.threadId, "bot_work", { id: "one", project: r.p.name, title: "One", brief: "Do the first thing on the list." });
    await until(() => Boolean(r.e.store.botTasks[0]?.threadId) && r.e.runtime.isRunning(r.e.store.botTasks[0].threadId!), "it works");
    await r.e.call("bots.pauseAll", { on: true });
    await until(() => !r.e.runtime.isRunning(r.e.store.botTasks[0].threadId!), "paused");
    await quit(r);
    const e2 = again(r);
    e2.runtime.continueAfterRestart();
    e2.bots.start();
    await tick(60);
    assert.deepEqual([e2.store.botTasks[0].state, e2.store.botTasks[0].held], ["working", true]);
    gates.open();
    await e2.call("bots.pauseAll", { on: false });
    await until(() => e2.store.botTasks[0].state === "done", "it goes on with Resume");
  } finally {
    r.f.restore();
  }
});

test("A routine's run that two quits in a row cut is marked by the turn that finished it, not as stopped by the second", async () => {
  let long = true;
  const r = await rig(async ({ sink, signal }) => (long ? waits(signal) : sink.text("Nothing broke last night.")));
  let e = r.e;
  try {
    const routine = await e.call<{ id: string }>("bots.addRoutine", { botId: r.keel.id, title: "Morning note", what: "Say what broke.", when: { kind: "every", minutes: 60 } });
    void e.call("bots.runRoutine", { id: routine.id });
    await until(() => r.f.texts.length === 1, "it woke");
    for (const last of [false, true]) {
      await quit({ e });
      if (last) long = false;
      e = again({ ...r, e });
      e.runtime.continueAfterRestart();
      e.bots.start();
      if (!last) await until(() => r.f.texts.length === 2, "it goes on");
    }
    // Cut before it said anything, it is due again in between, and goes whole: the same run, three times, never "Continue".
    await until(() => !["due", "running"].includes(e.store.wakeRuns.at(-1)!.state) && !e.runtime.isRunning(r.keel.threadId), "the run ended");
    assert.deepEqual([e.store.wakeRuns.at(-1)?.state, e.store.wakeRuns.at(-1)?.note], ["posted", undefined]);
    assert.equal(e.store.wakeRuns.length, 1);
    assert.deepEqual(r.f.texts.map((x) => /Say what broke/.test(x.text)), [true, true, true]);
  } finally {
    r.e.bots.wakes.stop();
    e.bots.wakes.stop();
    r.f.restore();
  }
});

/** An engine on `home` with one session "s" in a folder of its own, whose tool answers by `turn`. */
function one(home: string, turn: (text: string, sink: { text: (s: string) => void }, signal: AbortSignal) => Promise<void> | void, settings: object = {}) {
  providers.claude = { ...providers.claude, open: () => ({ close() {}, turn: async (text: string, sink: { text: (s: string) => void; session: (id: string) => void }, signal: AbortSignal) => (sink.session("sid"), await turn(text, sink, signal)) }) } as unknown as Provider;
  const store = new Store(home);
  store.setSettings(settings);
  const runtime = new Runtime(store, { PATH: "/usr/bin:/bin" });
  runtime.providerInfo = [{ id: "claude", label: "Claude Code", available: true, signedIn: true, models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }] } as never];
  if (!store.threads.length) {
    store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-quit-p-")), git: false, createdAt: 1 });
    store.putThread({ id: "s", projectId: "p", title: "s", agent: "@claude:claude-opus-5-5", status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
  }
  return { store, runtime };
}

test("A message that waits as Liner Code quits in the last moment of a turn starts no tool then, and goes by itself once Liner Code is open again", async () => {
  const saved = providers.claude;
  const home = mkdtempSync(join(tmpdir(), "lc-quit-"));
  const sent: string[] = [];
  const gates = new Gates();
  const turn = async (text: string, sink: { text: (s: string) => void }, signal: AbortSignal) => {
    sent.push(text);
    if (sent.length === 1) await gates.wait(signal);
    sink.text("Done.");
  };
  try {
    const { store, runtime } = one(home, turn);
    void runtime.send("s", "the first");
    await until(() => sent.length === 1, "it works");
    void runtime.send("s", "the second");
    await until(() => store.thread("s").queue?.length === 1, "the second waits");
    // The turn has ended and its session is still held: its change is read, or its goal looked at.
    let quitNow!: Promise<void>;
    (runtime as unknown as { afterGoal: () => Promise<boolean> }).afterGoal = async () => ((quitNow = runtime.shutdown()), await tick(20), false);
    gates.open();
    await until(() => quitNow !== undefined && !runtime.isRunning("s"), "the turn's end");
    await quitNow;
    await tick(40);
    assert.deepEqual(sent, ["the first"]);
    assert.deepEqual(store.thread("s").queue?.map((q) => q.text), ["the second"]);
    store.flush();
    const next = one(home, turn);
    next.runtime.continueAfterRestart();
    // The window says there is internet as the engine comes up.
    (next.runtime.net as unknown as { wait: { settle: number } }).wait.settle = 5;
    next.runtime.net.tell(true);
    await until(() => sent.length === 2, "it goes");
    assert.equal(sent[1], "the second");
    await next.runtime.shutdown();
  } finally {
    providers.claude = saved;
  }
});

test("A message that a quit cut before it was answered goes in front of your next one where Settings says cut work stays, and only then", async () => {
  const saved = providers.claude;
  const home = mkdtempSync(join(tmpdir(), "lc-quit-"));
  const sent: string[] = [];
  let long = false;
  const turn = async (text: string, sink: { text: (s: string) => void }, signal: AbortSignal) => {
    sent.push(text);
    if (long) return void (await waits(signal));
    sink.text("Done.");
  };
  try {
    const first = one(home, turn, { continueAfterRestart: false });
    await first.runtime.send("s", "hello");
    long = true;
    void first.runtime.send("s", "rename the shop");
    await until(() => sent.length === 2, "it works on it");
    await first.runtime.shutdown();
    await tick(30);
    first.store.flush();
    long = false;
    const { runtime } = one(home, turn, { continueAfterRestart: false });
    assert.deepEqual(runtime.continueAfterRestart(), []);
    await runtime.send("s", "and add opening hours");
    await runtime.send("s", "thanks");
    assert.match(sent[2], /<earlier>\nrename the shop\n<\/earlier>\n\nand add opening hours$/);
    assert.equal(sent[3], "thanks", "once");
    await runtime.shutdown();
  } finally {
    providers.claude = saved;
  }
});
