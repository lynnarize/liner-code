/*
  Compact before the cache expires (Settings.compactAhead, engine/src/compact-ahead.ts): off by default, and when on a long session that went
  quiet is compacted beside its chat a little before its cache runs out, once, never late, and never one where anything works or waits.
  The clock and its one timer are the test's. Run with `node --test engine/test/compact-ahead.test.ts`.
*/
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import { COLD_TOKENS, emptyUsage, type Item, type ProviderInfo, type Thread } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { AGAIN_MS, aheadFits, AT_ONCE, CompactAhead, leadOf, ROOM_MS, type AheadRuntime } from "../src/compact-ahead.ts";
import type { Provider, ProviderSession, TurnSink } from "../src/providers/types.ts";
import { providers, Runtime } from "../src/runtime.ts";
import { Store } from "../src/store.ts";

const REF = "claude:opus";
const HOUR = 3_600_000;
const LEAD_MS = leadOf(HOUR);
const settle = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise((ok) => setImmediate(ok));
};
const cold = (id: string, until: number, more: Partial<Thread> = {}): Thread => ({ id, projectId: "p", title: id, agent: "@claude:opus", status: "done", access: "edits", turns: 1, usage: { ...emptyUsage(), contextTokens: COLD_TOKENS + 1, contextWindow: 1_000_000, cache: { at: until - HOUR, ms: HOUR } }, providerSession: "claude:s", cacheUntil: until, createdAt: 1, updatedAt: 1, ...more }) as Thread;
const said = (over: Partial<Item> = {}): Item[] =>
  [
    { kind: "user", id: "u", turn: 1, at: 1, text: "explain the tides" },
    { kind: "turn", id: "m", turn: 1, at: 1, agent: "@claude:opus", model: REF, status: "done", seconds: 3, ...over },
    { kind: "text", id: "a", turn: 1, at: 2, text: "The moon.", streaming: false },
  ] as Item[];

/** The planner over a store, with the test's clock: `to` moves it, and fires the timer as often as it comes due on the way. */
function rig(o: { on?: boolean; free?: (id: string) => boolean; work?: (id: string) => Promise<void> } = {}) {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-ahead-")));
  if (o.on !== false) store.setSettings({ compactAhead: true });
  let now = 1_000_000;
  const timers = new Set<{ at: number; fn: () => void }>();
  const went: { id: string; at: number; before: number }[] = [];
  const runtime: AheadRuntime = {
    freeToCompact: async (id) => o.free?.(id) ?? true,
    compact: async (id, { before }) => {
      went.push({ id, at: now, before });
      await o.work?.(id);
    },
  };
  const later = (fn: () => void, ms: number) => {
    const t = { at: now + ms, fn };
    timers.add(t);
    return () => void timers.delete(t);
  };
  const ahead = new CompactAhead(store, runtime, { now: () => now, later });
  return {
    store, ahead, went, timers,
    now: () => now,
    to: async (at: number) => {
      for (;;) {
        await settle();
        const next = [...timers].sort((a, b) => a.at - b.at)[0];
        if (!next || next.at > at) break;
        timers.delete(next);
        now = Math.max(now, next.at);
        next.fn();
      }
      now = at;
      await settle();
    },
    /** The computer slept: the clock goes on and no timer fires until it wakes. */
    sleep: (ms: number) => void (now += ms),
  };
}

test("With the setting on a long quiet session is compacted a little before its cache runs out, once, and never with it off, as it is by default", async () => {
  const r = rig({ on: false });
  const until = r.now() + 3_600_000;
  r.store.putThread(cold("t", until));
  r.ahead.start();
  await r.to(until + 1);
  assert.deepEqual([r.went, r.timers.size], [[], 0], "it ran with nobody having turned it on");

  const s = rig();
  s.ahead.start();
  const end = s.now() + 3_600_000;
  s.store.putThread(cold("t", end));
  assert.equal(s.timers.size, 1, "more than one timer is kept");
  await s.to(end - LEAD_MS - 1);
  assert.deepEqual(s.went, []);
  await s.to(end - LEAD_MS);
  assert.deepEqual(s.went, [{ id: "t", at: end - LEAD_MS, before: end }]);
  // Stopped or failed, its cache is still said to hold: the same quiet spell has no second one, whatever changes in it.
  s.store.patchThread("t", { title: "renamed" });
  await s.to(end + 1);
  assert.equal(s.went.length, 1);
  // A real turn since makes a new cache, and with it a new spell.
  s.store.patchThread("t", { cacheUntil: end + 3_600_000 });
  await s.to(end + 3_600_000 - LEAD_MS);
  assert.equal(s.went.length, 2);
  s.ahead.stop();
  assert.equal(s.timers.size, 0, "a timer is left once it stopped");
});

test("One it missed is not run late: not after a sleep, nor with too little of the cache left for the request to get there", async () => {
  const r = rig();
  r.ahead.start();
  const until = r.now() + 3_600_000;
  r.store.putThread(cold("t", until));
  await r.to(until - LEAD_MS - 60_000);
  r.sleep(LEAD_MS + 60_000 - ROOM_MS + 1);
  await r.to(until - ROOM_MS + 2);
  await r.to(until + 100_000);
  assert.deepEqual([r.went, r.timers.size], [[], 0]);
  // One that woke in time still goes.
  const end = r.now() + 3_600_000;
  r.store.putThread(cold("u", end));
  await r.to(r.now() + 1000);
  r.sleep(end - LEAD_MS + 60_000 - r.now());
  await r.to(end - ROOM_MS);
  assert.deepEqual(r.went.map((x) => [x.id, x.at <= end - ROOM_MS]), [["u", true]]);
  // The app opened with a cache that is gone, or nearly: nothing is planned.
  const s = rig();
  s.store.putThread(cold("t", s.now() + ROOM_MS - 1));
  s.ahead.start();
  assert.equal(s.timers.size, 0);
});

test("Sessions due together go three side by side, the ones whose cache goes first first, so one that hangs costs no other its cache", async () => {
  const ends = new Map<string, () => void>();
  const r = rig({ work: (id) => new Promise<void>((ok) => void ends.set(id, ok)) });
  r.ahead.start();
  const until = r.now() + 3_600_000;
  for (const [id, more] of [["e", 4000], ["c", 2000], ["a", 0], ["d", 3000], ["b", 1000]] as const) r.store.putThread(cold(id, until + more));
  await r.to(until - LEAD_MS + 5000);
  assert.deepEqual(r.went.map((x) => x.id), ["a", "b", "c"], `${AT_ONCE} at once, no more and no fewer`);
  // The first hangs for good. As the others end, those that wait go in their place.
  ends.get("b")!();
  await r.to(r.now() + 1);
  assert.deepEqual(r.went.map((x) => x.id), ["a", "b", "c", "d"]);
  ends.get("c")!();
  await r.to(r.now() + 1);
  assert.deepEqual(r.went.map((x) => x.id), ["a", "b", "c", "d", "e"]);
  // One that got no place in time is left to the person.
  r.store.putThread(cold("f", until + 5000));
  await r.to(until + 5000);
  assert.equal(r.went.length, 5);
});

test("How long the cache holds is what the answers said: five minutes begin two before their end, and where none said it nothing is done", async () => {
  assert.deepEqual([leadOf(HOUR), leadOf(300_000)], [300_000, 120_000]);
  const r = rig();
  r.ahead.start();
  const short = r.now() + 300_000;
  r.store.putThread(cold("short", short, { usage: { ...cold("x", 0).usage, cache: { at: short - 300_000, ms: 300_000 } } }));
  // An hour from its last turn was only a guess: with a key in the environment its cache was gone after five minutes.
  const guessed = cold("guessed", r.now() + HOUR);
  delete guessed.usage.cache;
  r.store.putThread(guessed);
  r.store.putThread(cold("served", r.now() + HOUR, { usage: { ...cold("x", 0).usage, cache: { at: r.now() } } }));
  await r.to(short - 120_001);
  assert.equal(r.went.length, 0);
  await r.to(r.now() + HOUR);
  assert.deepEqual(r.went.map((x) => [x.id, x.at]), [["short", short - 120_000]]);
  assert.equal(aheadFits(guessed, said(), REF), false);
});

test("Turned off, what is planned is not done, and one that runs is left to end", async () => {
  let end = () => {};
  const r = rig({ work: () => new Promise<void>((ok) => void (end = ok)) });
  r.ahead.start();
  const until = r.now() + 3_600_000;
  r.store.putThread(cold("a", until));
  r.store.putThread(cold("b", until + 1000));
  await r.to(until - LEAD_MS);
  assert.equal(r.went.length, 1);
  r.store.setSettings({ compactAhead: false });
  end();
  await r.to(until);
  assert.deepEqual([r.went.map((x) => x.id), r.timers.size], [["a"], 0]);
  // Off long before anything is due, no timer is kept for it; on again, it is planned again.
  r.store.putThread(cold("c", r.now() + 3_600_000));
  assert.equal(r.timers.size, 0);
  r.store.setSettings({ compactAhead: true });
  assert.equal(r.timers.size, 1);
  r.store.setSettings({ compactAhead: false });
  assert.equal(r.timers.size, 0, "a timer is kept with it off");
});

test("A session that isn't free as its time comes is looked at a few times more, as what held it may end without a word, and never past the time", async () => {
  let looks = 0;
  let free = false;
  const r = rig({ free: () => (looks++, free) });
  r.ahead.start();
  const until = r.now() + 3_600_000;
  r.store.putThread(cold("t", until));
  await r.to(until - LEAD_MS);
  assert.deepEqual([r.went, looks], [[], 1]);
  free = true;
  await r.to(until - LEAD_MS + AGAIN_MS);
  assert.deepEqual([r.went.length, looks], [1, 2]);
  // Held to the end, it is given up while there is still too little left, after a handful of looks.
  free = false;
  looks = 0;
  const end = r.now() + 3_600_000;
  r.store.putThread(cold("u", end));
  await r.to(end);
  assert.deepEqual([r.went.length, r.timers.size], [1, 0]);
  assert.ok(looks > 1 && looks <= (LEAD_MS - ROOM_MS) / AGAIN_MS + 1, `it was looked at ${looks} times`);
  // One that holds back doesn't hold up another.
  const s = rig({ free: (id) => id === "b" });
  s.ahead.start();
  const both = s.now() + 3_600_000;
  s.store.putThread(cold("a", both));
  s.store.putThread(cold("b", both + 1000));
  await s.to(both - LEAD_MS + 1000);
  assert.deepEqual(s.went.map((x) => x.id), ["b"]);
});

test("Only the person's own long session at rest, on the model its cache is of, is one to compact ahead", () => {
  const now = 10_000;
  const fits = (more: Partial<Thread> = {}, items = said()) => aheadFits(cold("t", now + 1000, more), items, REF, now);
  assert.equal(fits(), true);
  const not: [string, Partial<Thread>][] = [
    ["is short", { usage: { ...emptyUsage(), contextTokens: COLD_TOKENS } }],
    ["has no cache", { cacheUntil: undefined }], ["has a cache nobody said the length of", { usage: { ...emptyUsage(), contextTokens: COLD_TOKENS + 1 } }],
    ["runs", { status: "running" }], ["waits for the person", { status: "waiting" }], ["is out of usage", { status: "limited" }], ["failed", { status: "error" }],
    ["is archived", { archived: true }], ["is settled", { done: true }], ["is snoozed", { snoozedUntil: now + 1 }], ["is snoozed until something happens", { wake: { kind: "checks", pr: 1 } }],
    ["has a message waiting", { queue: [{ id: "q", text: "x", at: 1 }] }], ["has agents at work", { agentsAtWork: 1 }], ["has a team that goes on", { teamGoes: true }],
    ["works toward a goal", { goal: { text: "g", status: "active", turns: 1, max: 3 } }],
    ["is a side chat", { sideOf: "x" }], ["is a scan", { security: { kind: "scan", scan: "s" } as never }], ["is a bot's chat", { bot: "b" }], ["is a bot's work", { work: { botId: "b", taskId: "k" } }], ["is a routine's", { routine: { id: "r", run: "r" } }],
    ["has a fork still to branch", { forkSession: "claude:x" }], ["was moved to another tool", { providerSession: "codex:x" }],
  ];
  for (const [why, more] of not) assert.equal(fits(more), false, `one that ${why} is compacted`);
  // Its last turn on another model: the cache is that one's.
  assert.equal(fits({}, said({ model: "claude:haiku" } as Partial<Item>)), false);
  assert.equal(fits({}, said({ status: "stopped" } as Partial<Item>)), false);
});

test("A summary is never summed up again: after a /compact, or the tool making room as its last act, a session waits for a real turn", () => {
  const now = 10_000;
  const fits = (items: Item[]) => aheadFits(cold("t", now + 1000), items, REF, now);
  const note = (turn: number, compact: object) => ({ kind: "notice", id: "n", turn, at: 3, text: "", compact }) as Item;
  const done = { state: "done", by: "auto" };
  assert.equal(fits([...said(), note(1, done)]), false);
  assert.equal(fits([...said(), note(1, { state: "failed", by: "auto" })]), true, "one that didn't work counts as one");
  // Room made in the middle of a turn that went on to answer is no compaction to wait after.
  const [u, m, a] = said();
  assert.equal(fits([u, m, note(1, done), a]), true);
  // The person's /compact: its turn, even one that said something.
  const again = said().map((x) => ({ ...x, id: `${x.id}2`, turn: 2, ...(x.kind === "user" ? { text: "/compact" } : {}) }) as Item);
  assert.equal(fits([...said(), ...again]), false);
  assert.equal(fits([...said(), ...again, ...said().map((x) => ({ ...x, id: `${x.id}3`, turn: 3 }) as Item)]), true);
});

/* The runtime's part, with a stand-in tool. */
const info = (id: ProviderInfo["id"]): ProviderInfo => ({ id, label: "Claude Code", available: true, adapter: true, login: "", models: [{ id: "opus", label: "Opus", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true, compact: true } });
async function engine(settled: () => boolean | Promise<boolean> = () => true) {
  const heard: string[] = [];
  const answers: { cache?: { at: number; ms?: number } } = { cache: { at: Date.now(), ms: HOUR } };
  const saved = providers.claude;
  providers.claude = {
    id: "claude",
    detect: async () => info("claude"),
    open: () => ({ close: () => {}, settled, turn: async (text: string, sink: TurnSink) => {
      heard.push(text);
      sink.session("s");
      if (text === "/compact") sink.notice("Compacted", "k", { compact: { state: "done", by: "person", before: 277_000, after: 21_000 } });
      else sink.text("The moon.");
      sink.usage({ contextTokens: text === "/compact" ? 21_000 : 277_000, ...(text === "/compact" || !answers.cache ? {} : { cache: answers.cache }) });
    } }) as unknown as ProviderSession,
  } as Provider;
  const home = mkdtempSync(join(tmpdir(), "lc-ahead-home-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-ahead-dir-")), git: false, createdAt: 1 });
  store.putThread(cold("t", 0, { turns: 0, status: "idle", providerSession: undefined, cacheUntil: undefined, usage: emptyUsage() }));
  const env = { PATH: "/usr/bin:/bin", HOME: home };
  const runtime = new Runtime(store, env);
  runtime.providerInfo = [info("claude")];
  await runtime.send("t", "explain the tides");
  return { store, runtime, heard, env, said: answers, done: async () => (await runtime.shutdown(), void (providers.claude = saved)) };
}

test("It goes the way the press does: nobody is told, one line says what it came to, and the next message starts from the summary", async () => {
  const e = await engine();
  const told: string[] = [];
  try {
    e.store.on((x) => void (x.type === "notify" && told.push(x.title)));
    const until = e.store.thread("t").cacheUntil!;
    assert.equal(await e.runtime.freeToCompact("t"), true);
    await e.runtime.compact("t", { before: until });
    const line = e.store.timeline("t").at(-1)!;
    assert.deepEqual(line.kind === "notice" && line.compact, { state: "done", by: "auto", before: 277_000, after: 21_000 });
    assert.deepEqual([e.store.thread("t").status, e.store.thread("t").cacheUntil, told], ["done", undefined, []]);
    assert.equal(await e.runtime.freeToCompact("t"), false, "a summary would be summed up again");
  } finally {
    await e.done();
  }
});

test("When the cache runs out is counted from its last answer's beginning, by what the answers said, and only guessed where none did", async () => {
  const e = await engine();
  try {
    const kept = e.store.thread("t").usage.cache!;
    assert.equal(e.store.thread("t").cacheUntil, kept.at + HOUR);
    // An answer served whole from the cache moves it on by the length known before.
    const at = Date.now() + 5000;
    e.said.cache = { at };
    await e.runtime.send("t", "more");
    assert.deepEqual([e.store.thread("t").usage.cache, e.store.thread("t").cacheUntil], [{ at, ms: HOUR }, at + HOUR]);
    e.said.cache = { at, ms: 300_000 };
    await e.runtime.send("t", "more");
    assert.equal(e.store.thread("t").cacheUntil, at + 300_000, "a key's five minutes are taken for an hour");
    assert.equal(await e.runtime.freeToCompact("t"), true);
    // One that says nothing at all: the offer goes by the hour, and nothing is done by itself.
    e.store.patchThread("t", { usage: { ...e.store.thread("t").usage, cache: undefined } });
    e.said.cache = undefined;
    await e.runtime.send("t", "more");
    assert.ok(Math.abs(e.store.thread("t").cacheUntil! - Date.now() - HOUR) < 5000);
    assert.equal(await e.runtime.freeToCompact("t"), false);
  } finally {
    await e.done();
  }
});

test("Its tool opened too late and the cache is gone: nothing is asked of it and nothing is said", async () => {
  const e = await engine();
  try {
    const n = e.store.timeline("t").length;
    const until = Date.now() - 1;
    e.store.patchThread("t", { cacheUntil: until });
    await e.runtime.compact("t", { before: until });
    assert.deepEqual([e.heard.includes("/compact"), e.store.timeline("t").length, e.store.thread("t").cacheUntil, e.store.thread("t").compacting], [false, n, until, undefined]);
    // The person's own press reads it all again, as they asked.
    await e.runtime.compact("t");
    assert.ok(e.heard.includes("/compact"));
  } finally {
    await e.done();
  }
});

test("What only the runtime knows holds it back: work its tool left running, a turn, a queue Stop kept, a limit and a cap", async () => {
  let quiet = false;
  const e = await engine(() => quiet);
  try {
    assert.equal(await e.runtime.freeToCompact("t"), false, "a command in the background was cut");
    quiet = true;
    assert.equal(await e.runtime.freeToCompact("t"), true);
    e.runtime.keepQueued("t", "later");
    assert.equal(await e.runtime.freeToCompact("t"), false);
    e.runtime.releaseQueue("t");
    await e.runtime.idle("t");
    assert.equal(await e.runtime.freeToCompact("t"), true);
    e.store.setSettings({ capUsd: 1 });
    e.store.patchThread("t", { usage: { ...e.store.thread("t").usage, costUsd: 2 } });
    assert.equal(await e.runtime.freeToCompact("t"), false, "it spent past the person's own limit");
    e.store.setSettings({ capUsd: 0 });
    const turn = e.runtime.send("t", "more");
    assert.equal(await e.runtime.freeToCompact("t"), false);
    await turn;
    assert.equal(await e.runtime.freeToCompact("t"), true);
  } finally {
    await e.done();
  }
});

test("The setting is off until the person says yes, takes only a yes or a no, and Restore defaults turns it off again", async () => {
  const e = await engine();
  try {
    const api = createApi(e.store, e.runtime, e.env, { routines: { routines: [], recent: [], put: () => undefined, remove: () => undefined }, terms: {}, logs: {}, proxies: {} } as never);
    const call = (m: string, p: unknown) => api.call(m as never, p as never) as Promise<unknown>;
    assert.equal(e.store.settings.compactAhead, undefined);
    await assert.rejects(call("settings.save", { compactAhead: "yes" }), /on or off/);
    await call("settings.save", { compactAhead: true });
    assert.equal(e.store.settings.compactAhead, true);
    await call("settings.restore", { keys: ["compactAhead"] });
    assert.equal(e.store.settings.compactAhead, undefined);
  } finally {
    await e.done();
  }
});
