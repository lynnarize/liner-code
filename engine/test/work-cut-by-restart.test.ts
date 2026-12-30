/*
  What a session had running in the background as the engine went (an agent it sent, a server, a long build): its word never comes, so the
  person is told once as the engine starts again, and the agent with the next message. Fake tools stand in.
  Run with `node --test engine/test/work-cut-by-restart.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { claude } from "../src/providers/claude.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";
import { opts, recorder, result, standIn, tick, until } from "./claude-sdk-stand-in.ts";

const info = { id: "claude", label: "claude", available: true, adapter: true, login: "", models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }], supports: { approvals: true, resume: true } } as unknown as ProviderInfo;
/** Claude Code, faked: what each turn was sent, and the options of the last session opened. */
function fake(work: (text: string, sink: TurnSink, signal: AbortSignal) => Promise<void> | void) {
  const f = { sent: [] as string[], o: undefined as OpenOptions | undefined };
  const saved = providers.claude;
  providers.claude = { id: "claude", detect: async () => info, open: (o) => ((f.o = o), { turn: async (text, sink, signal) => (f.sent.push(text), await work(text, sink, signal)), close: () => {} }) } as Provider;
  return { ...f, get sent() { return f.sent; }, get o() { return f.o; }, restore: () => (providers.claude = saved) };
}
/** An engine on a home: a second one on the same home is the first one started again. */
function engine(home: string) {
  const store = new Store(home);
  if (!store.projects.some((p) => p.id === "p")) {
    store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-cut-dir-")), git: false, createdAt: Date.now() });
    store.putThread({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "idle", access: "edits", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() } as Thread);
  }
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = [info];
  return { store, runtime };
}
const home = () => mkdtempSync(join(tmpdir(), "lc-cut-"));
const notices = (s: Store) => s.timeline("t").flatMap((x) => (x.kind === "notice" && x.text.includes("restarted") ? [x.text] : []));
const sendsAgent = (_: string, sink: TurnSink) => sink.tool({ key: "a", tool: "Agent", toolKind: "task", title: "Agent", status: "done", agent: { name: "Explore", task: "Map the routes", state: "running", background: true } });

for (const how of ["a quit", "a crash"] as const)
  test(`After ${how}, work that ran in the background is named to you once, and to the agent in front of your next message`, async () => {
    const at = home();
    const f = fake((text, sink) => (f.sent.length === 1 ? sendsAgent(text, sink) : undefined));
    try {
      const one = engine(at);
      await one.runtime.send("t", "Start");
      f.o!.onLeftWork!(["npm run dev"]);
      assert.deepEqual([one.store.thread("t").agentsAtWork, one.store.thread("t").leftWork], [1, ["npm run dev"]]);
      if (how === "a quit") await one.runtime.shutdown();
      one.store.flush();
      const said = ["Liner Code restarted, and this ended before it finished: Map the routes; npm run dev. The agent is told with your next message."];
      for (let i = 0; i < 2; i++) {
        const again = engine(at);
        again.runtime.continueAfterRestart();
        assert.deepEqual(notices(again.store), said, "said once, however often it starts");
        assert.equal(f.sent.length, 1, "nothing is sent by itself");
        again.store.flush();
      }
      const two = engine(at);
      two.runtime.continueAfterRestart();
      await two.runtime.send("t", "Go on");
      assert.match(f.sent[1], /ended what you had running in the background: Map the routes; npm run dev\. It won't report back[\s\S]*Go on$/);
      await two.runtime.send("t", "And then");
      assert.doesNotMatch(f.sent[2], /running in the background/);
    } finally {
      f.restore();
    }
  });

test("A turn cut by a restart carries on knowing what ended with it by name, and isn't told twice", async () => {
  const at = home();
  const f = fake((_text, _sink, signal) => (f.sent.length === 1 ? new Promise<void>((_, no) => signal.addEventListener("abort", () => no(new Error("stopped")))) : undefined));
  try {
    const one = engine(at);
    void one.runtime.send("t", "Start").catch(() => {});
    await until(() => f.sent.length === 1, "the turn began");
    one.store.putItem("t", { kind: "text", id: "x", turn: 1, at: Date.now(), text: "On it", streaming: false });
    f.o!.onLeftWork!(["npm run build"]);
    await one.runtime.shutdown();
    one.store.flush();
    const two = engine(at);
    assert.deepEqual(two.runtime.continueAfterRestart(), ["t"]);
    await until(() => f.sent.length === 2, "it carried on");
    assert.match(f.sent[1], /stopped before it finished, npm run build among them/);
    assert.doesNotMatch(f.sent[1], /since your last turn/);
    assert.equal(two.store.thread("t").cutWork, undefined);
    assert.ok(!notices(two.store).some((x) => x.includes("npm run build")));
  } finally {
    f.restore();
  }
});

test("A tool that Liner Code closes itself, for another model say, leaves nothing to tell of", async () => {
  const f = fake(() => {});
  try {
    const { store, runtime } = engine(home());
    await runtime.send("t", "Start");
    f.o!.onLeftWork!(["npm run dev"]);
    await runtime.closeThread("t");
    assert.equal(store.thread("t").leftWork, undefined);
    f.o!.onLeftWork!(["npm run dev"]);
    assert.equal(store.thread("t").leftWork, undefined, "nor does a word that comes late");
  } finally {
    f.restore();
  }
});

test("Claude Code's commands in the background are named as they start and end, and its agents, which have rows, aren't", async () => {
  const { made, restore } = standIn();
  const told: string[][] = [];
  try {
    const s = claude.open(opts({ onLeftWork: (names) => void told.push(names) }));
    const over = s.turn("go", recorder().sink, new AbortController().signal);
    await until(() => Boolean(made[0]?.sent.length), "the message went");
    const sys = (subtype: string, extra: Record<string, unknown>) => made[0].emit({ type: "system", subtype, uuid: `u-${subtype}-${told.length}`, session_id: "s", ...extra });
    sys("task_started", { task_id: "b", description: "npm run dev", task_type: "local_bash", is_backgrounded: true });
    sys("task_started", { task_id: "f", description: "npm test", task_type: "local_bash", is_backgrounded: false });
    sys("task_started", { task_id: "a", description: "Map the routes", task_type: "local_agent", is_backgrounded: true });
    await tick(20);
    assert.deepEqual(told.at(-1), ["npm run dev"]);
    sys("task_updated", { task_id: "f", patch: { is_backgrounded: true } });
    await tick(20);
    assert.deepEqual(told.at(-1), ["npm run dev", "npm test"]);
    sys("task_notification", { task_id: "b", status: "completed", summary: "", output_file: "" });
    await tick(20);
    assert.deepEqual(told.at(-1), ["npm test"]);
    made[0].emit(result({ user_message_uuids: [made[0].sent[0].uuid] }));
    await over;
    await s.close();
  } finally {
    restore();
  }
});
