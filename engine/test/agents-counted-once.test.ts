/*
  How many agents work, said the same wherever it is said: in the session's list and its rail (team-list.ts worksIn), on the
  line in the chat that says who was sent (sentStand), and in the sidebar's row, which reads the engine's count
  (Thread.agentsAtWork). The lead is the session itself and never one of them, and one that waits for its turn does not work
  yet. They read "2 of 3 done" with one at work, "2 agents" and "4 agents, 2 working" of the same moment on 2026-12-26.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { emptyUsage, type Item } from "../../contracts/src/index.ts";
import { listed, sentSaid, sentStand, teamOf, teamSays, worksIn } from "../../ui/src/app/team-list.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { OpenOptions, Provider } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";

const until = async (ok: () => boolean) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(ok(), "it never came to that");
};

test("With one worker at work and one waiting its turn, the list, the chat and the sidebar's count all say one agent works, and none counts the lead", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-counted-once-"));
  const store = new Store(join(dir, "home"));
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Team", agent: "claude", status: "idle", access: "auto", turns: 1, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const saved = providers.claude;
  providers.claude = {
    ...saved,
    open: (o: OpenOptions) => ({
      async turn(_prompt, sink) {
        if (o.sidekick) await held;
        sink.text("looked");
      },
      close: async () => {},
    }),
  } as Provider;
  const runtime = new Runtime(store, { PATH: "/nonexistent", HOME: dir } as NodeJS.ProcessEnv);
  runtime.providerInfo = [{ id: "claude", label: "Claude Code", available: true, signedIn: true, models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }] } as never];
  const state = (name: string) => runtime.swarm.snapshot("t")?.members.find((m) => m.name === name)?.state;
  try {
    runtime.swarm.enable("t", { enabled: true, mode: "teamwork", maxActive: 1, hibernateSec: 60 });
    for (const name of ["one", "two"]) {
      const added = await runtime.swarm.handleTool("t", undefined, "swarm_manage", { action: "add", name, mode: "read", workspace: "inherit", model: "claude:claude-opus-5-5", brief: `Look at ${name}.` });
      assert.ok(!added.isError, added.text);
    }
    await until(() => state("one") === "working" && state("two") === "queued");
    const snap = runtime.swarm.snapshot("t")!;
    const items = store.timeline("t") as Item[];
    const rows = items.filter((x): x is Extract<Item, { kind: "tool" }> => x.kind === "tool" && x.toolKind === "task");
    assert.equal(rows.length, 3, "the lead has no row of its own, so this proves nothing");
    const team = teamOf(snap, items);
    assert.equal(worksIn(team), 1, "the list and the rail");
    assert.equal(teamSays(team).words, "0 of 2 done");
    assert.equal(listed(team).rows.filter((r) => r.key !== "coordinator").length, 1);
    assert.deepEqual(sentStand(rows), { sent: 2, working: 1, waits: 1, back: 0, done: 0 }, "the line in the chat");
    assert.deepEqual(sentSaid(rows, () => false, true), { head: "started 2 agents", bad: [], rest: ["1 waits"] }, "the words on the turn's line");
    assert.equal(store.thread("t").agentsAtWork, 1, "the sidebar's count (runtime.ts countAgents)");
  } finally {
    release();
    await runtime.shutdown();
    providers.claude = saved;
  }
});
