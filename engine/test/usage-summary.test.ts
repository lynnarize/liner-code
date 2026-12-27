/*
  The Usage page and the pop-ups under the message box add up a month's records while every session's stream waits, so the sums
  may not take longer than a moment however much was done. Run with `node --test engine/test/usage-summary.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Thread, UsageRecord, UsageSummary } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { createApi, speedInsight } from "../src/api.ts";
import { Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";

const N = 30_000;
/** A home whose usage.jsonl holds N turns over the last few days, all but every tenth on one model. */
function busy() {
  const home = mkdtempSync(join(tmpdir(), "lc-usage-"));
  const now = Date.now();
  const lines: string[] = [];
  for (let i = 0; i < N; i++) {
    const r: UsageRecord = { at: now - (N - i) * 10_000, threadId: `t${i % 40}`, projectId: "p", agent: "@claude:claude-opus-5-5", provider: "claude", model: i % 10 ? "claude-opus-5-5" : "claude-haiku-5-5", inputTokens: 10, outputTokens: 5, cacheReadTokens: 1, costUsd: 0.5, seconds: 4, turn: i };
    lines.push(JSON.stringify(r));
  }
  writeFileSync(join(home, "usage.jsonl"), `${lines.join("\n")}\n`);
  return home;
}
/** The quickest of three: another program at work on this computer may slow one. */
async function quickest(run: () => unknown) {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const at = performance.now();
    await run();
    best = Math.min(best, performance.now() - at);
  }
  return best;
}

test("A month of thirty thousand turns is added up without holding the engine, by agent and by model", async () => {
  const store = new Store(busy());
  const env = { PATH: "/usr/bin:/bin", HOME: mkdtempSync(join(tmpdir(), "lc-usage-person-")) };
  const api = createApi(store, new Runtime(store, env), env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  // The file is read once, which isn't what is timed.
  const sum = (await api.call("usage.summary", { days: 30 })) as UsageSummary;
  assert.equal(sum.totals.turns, N);
  assert.equal(sum.totals.tokens, N * 16);
  assert.deepEqual(sum.byAgent.map((x) => [x.agent, x.turns, x.tokens]), [["@claude:claude-opus-5-5", N, N * 16]]);
  assert.deepEqual(sum.byModel.map((x) => [x.model, x.costUsd]), [["claude-opus-5-5", N * 0.45], ["claude-haiku-5-5", N * 0.05]]);
  assert.equal(sum.byModel.reduce((n, x) => n + x.turns, 0), N);
  assert.equal(sum.days.reduce((n, d) => n + d.models.reduce((k, m) => k + m.tokens, 0), 0), N * 16);
  const took = await quickest(() => api.call("usage.summary", { days: 30 }));
  assert.ok(took < 400, `a summary took ${Math.round(took)} ms`);
  const speed = speedInsight(store, "t1");
  assert.deepEqual(speed.models.map((x) => [x.model, x.turns]).sort(), [["claude-haiku-5-5", N * 0.1], ["claude-opus-5-5", N * 0.9]]);
  const insight = await quickest(() => speedInsight(store, "t1"));
  assert.ok(insight < 400, `the speed's figures took ${Math.round(insight)} ms`);
});

/** The summary of these records, with these sessions still here. */
async function summed(records: Partial<UsageRecord>[], threads: Partial<Thread>[] = [], days = 7) {
  const home = mkdtempSync(join(tmpdir(), "lc-usage-"));
  writeFileSync(join(home, "usage.jsonl"), `${records.map((r) => JSON.stringify({ at: Date.now(), threadId: "t", projectId: "p", agent: "@claude:opus", provider: "claude", model: "opus", inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0, seconds: 1, ...r })).join("\n")}\n`);
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: home, git: false, createdAt: 1 });
  for (const t of threads) store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@claude:opus", status: "idle", access: "read", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...t } as Thread);
  const env = { PATH: "/usr/bin:/bin", HOME: mkdtempSync(join(tmpdir(), "lc-usage-person-")) };
  const api = createApi(store, new Runtime(store, env), env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  return (await api.call("usage.summary", { days })) as UsageSummary;
}

test("Each day says what every model used on it, and those add up to the day, the days to the totals and the models to them too, a late count among its own turn's", async () => {
  const now = Date.now();
  const before = now - 2 * 86_400_000;
  const sum = await summed([
    { at: before, turn: 1, inputTokens: 100, costUsd: 1 },
    { at: before, turn: 1, late: true, outputTokens: 40, costUsd: 0.5 },
    { at: before, provider: "codex", model: "astra", agent: "@codex:astra", turn: 2, inputTokens: 30, costUsd: 0.25 },
    { at: now, turn: 3, inputTokens: 10, cacheReadTokens: 90, costUsd: 2 },
    // A compaction beside the chat: counted, and nobody's turn.
    { at: now, late: true, inputTokens: 7, costUsd: 0.05 },
  ]);
  assert.equal(sum.days.length, 7);
  assert.deepEqual(sum.days.at(-3)!.models, [{ provider: "claude", model: "opus", costUsd: 1.5, tokens: 140 }, { provider: "codex", model: "astra", costUsd: 0.25, tokens: 30 }]);
  assert.deepEqual(sum.days.at(-1)!.models.map((m) => [m.model, m.tokens]), [["opus", 107]]);
  assert.deepEqual(sum.days.at(-2)!.models, []);
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} and ${b}`);
  for (const d of sum.days) {
    near(d.models.reduce((n, m) => n + m.costUsd, 0), d.costUsd, d.day);
    near(d.models.reduce((n, m) => n + m.tokens, 0), d.tokens, d.day);
  }
  for (const list of [sum.days, sum.byModel, sum.byAgent]) {
    near(list.reduce((n, x) => n + x.costUsd, 0), sum.totals.costUsd, "cost");
    near(list.reduce((n, x) => n + x.tokens, 0), sum.totals.tokens, "tokens");
    near(list.reduce((n, x) => n + x.turns, 0), sum.totals.turns, "turns");
  }
  assert.equal(sum.totals.turns, 3);
});

test("Each model says whose turns it had: the model's own, a bot's by its chat, an app's, a part Liner Code gave it, and a whole team as one", async () => {
  const sum = await summed(
    [
      { turn: 1 }, { turn: 2 }, { turn: 3 },
      { threadId: "chat", turn: 1 }, { threadId: "chat", turn: 2 },
      { threadId: "", agent: "addon:notes" },
      { agent: "sidekick" },
      ...Array.from({ length: 40 }, (_, i) => ({ agent: `swarm:Agent ${i}` })),
      { provider: "codex" as const, model: "astra", agent: "herald" },
      // More of a turn that is not in these days is no turn, so nobody is named for it.
      { provider: "codex" as const, model: "astra", agent: "@codex:astra", turn: 9, late: true as const, outputTokens: 5 },
    ],
    [{ id: "t" }, { id: "chat", bot: "b1" }],
  );
  const by = (model: string) => sum.byModel.find((m) => m.model === model)!;
  assert.deepEqual(by("opus").by, [{ agent: "swarm", turns: 40 }, { agent: "@claude:opus", turns: 3 }, { agent: "@claude:opus", bot: "b1", turns: 2 }, { agent: "addon:notes", turns: 1 }, { agent: "sidekick", turns: 1 }]);
  assert.deepEqual(by("astra").by, [{ agent: "herald", turns: 1 }]);
  for (const m of sum.byModel) assert.equal(m.by.reduce((n, u) => n + u.turns, 0), m.turns, `${m.model}'s users don't make its turns`);
});

test("A bot has the turns of its work as those of its chat, and none of a helper's, which is no bot's though it is led by one", async () => {
  const sum = await summed(
    [{ threadId: "chat" }, { threadId: "work" }, { threadId: "work", agent: "sidekick" }, { threadId: "helper" }, { threadId: "t" }],
    [{ id: "t" }, { id: "chat", bot: "b1" }, { id: "work", work: { botId: "b1", taskId: "k1" } }, { id: "helper", work: { botId: "b1", taskId: "k2", helper: true } }],
  );
  assert.deepEqual(sum.byModel[0].by, [{ agent: "@claude:opus", bot: "b1", turns: 2 }, { agent: "@claude:opus", turns: 2 }, { agent: "sidekick", bot: "b1", turns: 1 }]);
});

test("What a turn costs is told from the turns that said a cost alone, with their own tokens, so a plan's turns don't halve it", async () => {
  const sum = await summed([
    { turn: 1, costUsd: 3, inputTokens: 100 },
    { turn: 1, late: true, costUsd: 1, outputTokens: 20 },
    { turn: 2, costUsd: 2, inputTokens: 80 },
    { provider: "codex", model: "astra", agent: "@codex:astra", turn: 3, inputTokens: 76_800_000 },
    // A compaction beside the chat cost something, and is no turn.
    { late: true, costUsd: 5, inputTokens: 50 },
  ]);
  assert.deepEqual(sum.totals.paid, { turns: 2, costUsd: 6, tokens: 200 });
  assert.equal(sum.totals.costUsd, 11);
  assert.deepEqual((await summed([{ turn: 1, inputTokens: 5 }])).totals.paid, { turns: 0, costUsd: 0, tokens: 0 });
});

test("A record from after now, written while the clock stood ahead, is today's, and no day comes after today", async () => {
  const now = Date.now();
  const sum = await summed([{ at: now, turn: 1, costUsd: 1, inputTokens: 5 }, { at: now + 3 * 86_400_000, turn: 2, costUsd: 2, inputTokens: 9 }]);
  assert.equal(sum.days.length, 7);
  const today = new Date(now);
  assert.equal(sum.days.at(-1)!.day, `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`);
  assert.deepEqual([sum.days.at(-1)!.costUsd, sum.days.at(-1)!.turns, sum.days.at(-2)!.turns], [3, 2, 0]);
  assert.equal(sum.totals.costUsd, 3);
});

test("The dearest turn is one somebody took, by cost, or by tokens where nothing said a cost, and has a name only while its session is here", async () => {
  const paid = await summed([{ turn: 1, costUsd: 2, inputTokens: 5 }, { turn: 2, costUsd: 1, inputTokens: 900 }, { late: true, costUsd: 9, inputTokens: 50 }], [{ id: "t", title: "Move the billing screens" }]);
  assert.deepEqual(paid.totals.priciest, { costUsd: 2, tokens: 5, agent: "@claude:opus", title: "Move the billing screens" });
  const plan = await summed([{ turn: 1, inputTokens: 5 }, { turn: 2, inputTokens: 900 }, { turn: 3, inputTokens: 30 }]);
  assert.deepEqual(plan.totals.priciest, { costUsd: 0, tokens: 900, agent: "@claude:opus" });
  assert.equal((await summed([{ late: true, inputTokens: 5 }])).totals.priciest, undefined);
});
