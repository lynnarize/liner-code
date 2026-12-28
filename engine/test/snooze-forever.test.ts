/*
  Snooze with no end (SNOOZE_FOREVER, "Until I bring it back" in every Snooze until menu): no time wakes it, a turn starting in
  it does, as for any snooze, and its row says "Snoozed" with no time (ui/src/app/snooze.ts). Run with
  `node --test engine/test/snooze-forever.test.ts`.
*/
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import type { ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage, SNOOZE_FOREVER } from "../../contracts/src/index.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { Provider, ProviderSession, TurnSink } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";
import { bucketOf } from "../../ui/src/app/session-state.ts";
import { snoozedForever, snoozedNow, snoozeTimes, snoozeWhere, snoozeWords } from "../../ui/src/app/snooze.ts";

const t = (more: Partial<Thread> = {}): Thread => ({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "idle", access: "ask", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });

test("Every Snooze until menu ends with one that has no end, stored as SNOOZE_FOREVER", () => {
  const times = snoozeTimes(new Date(2026, 11, 9, 14, 30));
  assert.deepEqual(times.map((x) => x.label), ["In an hour", "Tomorrow morning", "Monday", "Until I bring it back"]);
  const last = times.at(-1)!;
  assert.equal(last.at, SNOOZE_FOREVER);
  assert.equal(last.forever, true);
  // The timed ones are times, in order.
  assert.ok(times[0].at < times[1].at && times[1].at < times[2].at && times[2].at < SNOOZE_FOREVER);
});

test("A session snoozed with no end stays snoozed whatever the time", () => {
  const s = t({ snoozedUntil: SNOOZE_FOREVER });
  assert.equal(bucketOf(s, Date.now()), "snoozed");
  assert.equal(bucketOf(s, Date.UTC(2999, 0, 1)), "snoozed");
  assert.equal(snoozedNow(s, Date.UTC(2999, 0, 1)), true);
  assert.equal(snoozedForever(s.snoozedUntil), true);
  // A timed snooze ends at its time.
  const timed = t({ snoozedUntil: 1000 });
  assert.equal(bucketOf(timed, 2000), "open");
  assert.equal(snoozedForever(timed.snoozedUntil), false);
});

test("Its row says Snoozed without a time, and its toast that it's back when you bring it back", () => {
  assert.equal(snoozeWords(SNOOZE_FOREVER, () => "never called"), "Snoozed");
  assert.equal(snoozeWords(Date.UTC(2026, 11, 10, 9), () => "09:00"), "Until 09:00");
  assert.equal(snoozeWhere(SNOOZE_FOREVER), "to Snoozed, until you bring it back");
  assert.match(snoozeWhere(Date.UTC(2026, 11, 10, 9)), /^to Snoozed, until \w{3} \d\d:\d\d$/);
});

test("A session snoozed with no end wakes when a turn starts in it", async () => {
  const fake: Provider = {
    id: "claude",
    detect: async () => ({}) as ProviderInfo,
    open: () => ({ close: () => {}, turn: async (_text: string, sink: TurnSink) => void sink.text("done", "b1") }) as unknown as ProviderSession,
  };
  const saved = providers.claude;
  providers.claude = fake;
  try {
    const store = new Store(mkdtempSync(join(tmpdir(), "lc-snooze-")));
    store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-snooze-dir-")), git: false, createdAt: 1 });
    store.putThread(t({ snoozedUntil: SNOOZE_FOREVER }));
    const runtime = new Runtime(store, process.env);
    runtime.providerInfo = [{ id: "claude", label: "claude", available: true, adapter: true, login: "", models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true } }];
    await runtime.send("t", "go on");
    assert.equal(store.thread("t").snoozedUntil, undefined);
  } finally {
    providers.claude = saved;
  }
});
