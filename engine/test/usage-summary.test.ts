/*
  The Usage page and the pop-ups under the message box add up a month's records while every session's stream waits, so the sums
  may not take longer than a moment however much was done. Run with `node --test engine/test/usage-summary.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UsageRecord, UsageSummary } from "../../contracts/src/index.ts";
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
  const took = await quickest(() => api.call("usage.summary", { days: 30 }));
  assert.ok(took < 400, `a summary took ${Math.round(took)} ms`);
  const speed = speedInsight(store, "t1");
  assert.deepEqual(speed.models.map((x) => [x.model, x.turns]).sort(), [["claude-haiku-5-5", N * 0.1], ["claude-opus-5-5", N * 0.9]]);
  const insight = await quickest(() => speedInsight(store, "t1"));
  assert.ok(insight < 400, `the speed's figures took ${Math.round(insight)} ms`);
});
