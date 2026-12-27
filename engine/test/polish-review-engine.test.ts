/*
  The review round of the 2026-12-04 polish pass, the engine's side: who stopped a turn decides whether it is news, going
  back and a restart say Stopped only for a turn that was, Steer goes with Stop at once, a steer that couldn't go in stops
  saying so once its turn has ended, a clean-up's count keeps what git itself would refuse, and Ping an app sends no more
  of a first message than it did. Run with `node --test engine/test/polish-review-engine.test.ts`.
*/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import type { Item, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { createApi } from "../src/api.ts";
import { Webhook } from "../src/mcp-webhook.ts";
import { titleFrom } from "../src/memory.ts";
import { Outside } from "../src/outside-tools.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { Provider, ProviderSession, TurnSink } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";
import { removeWorktree, wouldKeep } from "../src/worktrees.ts";

const ready: ProviderInfo[] = [{ id: "claude", label: "claude", available: true, adapter: true, login: "", models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true } }];
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 300 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}
/** Claude's driver swapped for `work`, each turn; `steer`: what it does with a message mid-turn, none for a tool that can't take one. */
function fake(work: (text: string, sink: TurnSink, signal: AbortSignal) => Promise<void>, steer?: (text: string) => Promise<boolean>) {
  const p: Provider = { id: "claude", detect: async () => ready[0], open: () => ({ turn: (text: string, sink: TurnSink, signal: AbortSignal) => work(text, sink, signal), close() {}, ...(steer ? { steer } : {}) }) as unknown as ProviderSession };
  const saved = providers.claude;
  providers.claude = p;
  return () => (providers.claude = saved);
}
/** A turn that runs until it is stopped. */
const untilStopped = async (_text: string, _sink: TurnSink, signal: AbortSignal) => {
  while (!signal.aborted) await tick(5);
};
/** A store, a runtime and the API over them, with one session "t" in a plain folder. */
function engine() {
  const home = mkdtempSync(join(tmpdir(), "lc-review-e-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-review-e-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  // A bare PATH, so finding the agent tools doesn't start any.
  const env = { PATH: "/usr/bin:/bin" };
  const runtime = new Runtime(store, env);
  runtime.providerInfo = ready;
  const api = createApi(store, runtime, env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  const call = <T>(method: string, params: unknown) => api.call(method, params) as Promise<T>;
  return { home, store, runtime, call };
}
const notices = (store: Store, turn?: number) => store.timeline("t").flatMap((x) => (x.kind === "notice" && (turn === undefined || x.turn === turn) ? [x.text] : []));

/* ---------- 1. Who stopped it ---------- */

test("A turn the spending cap stops is news with a fresh mark, says Stopped, and doesn't say you stopped it", async () => {
  const restore = fake(async (_text, sink, signal) => {
    sink.usage({ inputTokens: 10, outputTokens: 10, cacheReadTokens: 0, costUsd: 2 });
    while (!signal.aborted) await tick(5);
  });
  const { store, runtime } = engine();
  store.setSettings({ capUsd: 1 });
  try {
    await runtime.send("t", "go");
    const t = store.thread("t");
    assert.equal(t.stopped, true, "the row doesn't say Stopped");
    assert.equal(t.unread, true, "a turn the cap stopped is left without its fresh mark, though nobody saw it stop");
    assert.ok(notices(store).some((x) => /past its \$1\.00 cap\. Send a message to go on\./.test(x)), "the cap doesn't say why it stopped");
    assert.ok(!notices(store).includes("You stopped this turn."), "the cap's stop says you made it");
  } finally {
    restore();
  }
});

test("A turn an app stops through Liner MCP is news and doesn't say you stopped it, while a Stop of your own is neither", async () => {
  const restore = fake(untilStopped);
  const { store, runtime, call } = engine();
  const outside = new Outside(store, { call: (m, p) => call(m, p) });
  try {
    const going = runtime.send("t", "go");
    await until(() => store.thread("t").status === "running", "the turn runs");
    await outside.call("liner_stop", { session: "t" });
    await going;
    assert.equal(store.thread("t").stopped, true);
    assert.equal(store.thread("t").unread, true, "a turn an app stopped is left without its fresh mark");
    assert.ok(!notices(store, 1).includes("You stopped this turn."), "the app's stop says you made it");
    // Yours, from the app's own box: you know, so it isn't news.
    store.patchThread("t", { unread: false });
    const again = runtime.send("t", "again");
    await until(() => store.thread("t").status === "running", "the second turn runs");
    await call("thread.stop", { id: "t" });
    await again;
    assert.equal(store.thread("t").unread, false, "a turn you stopped is news");
    assert.ok(notices(store, 2).includes("You stopped this turn."), "your own Stop doesn't say so");
  } finally {
    restore();
  }
});

test("Liner Security's own stops, when a scan's time runs out or its question waited too long, are not yours, and its Stop button still is", () => {
  const scan = readFileSync(new URL("../src/security-scan.ts", import.meta.url), "utf8");
  assert.match(scan, /live\.timedOut = true;\n {2}clearInterval\(live\.timer\);\n[^\n]*\n {2}sec\.host\.runtime\.stop\(s\.threadId, "other"\);/, "a scan whose time ran out is stopped as if by you");
  assert.match(scan, /q\.end\("expired"\);\n[^\n]*\n {4}sec\.host\.runtime\.stop\(t\.id, "other"\);/, "a scan whose question waited too long is stopped as if by you");
  const stopScan = scan.slice(scan.indexOf("export async function stopScan("), scan.indexOf("/* ---------- The second look"));
  assert.ok(stopScan.length > 0);
  assert.doesNotMatch(stopScan, /"other"/, "the Stop you press on a scan reads as somebody else's");
});

test("A turn you stop leaves the news of the turn before it unread, and a stop from elsewhere while nothing ran is never read as a later turn's", async () => {
  const restore = fake(async (text, sink, signal) => {
    if (text === "one") return sink.text("Done.", "a1");
    while (!signal.aborted) await tick(5);
  });
  const { store, runtime } = engine();
  try {
    await runtime.send("t", "one");
    assert.equal(store.thread("t").unread, true, "the first turn isn't news");
    // Turn 1 finished while you looked elsewhere; turn 2, queued behind it, you stopped.
    const two = runtime.send("t", "two");
    await until(() => store.thread("t").status === "running", "the second turn runs");
    runtime.stop("t");
    await two;
    assert.equal(store.thread("t").stopped, true);
    assert.equal(store.thread("t").unread, true, "your Stop wiped the news of the turn before it");
    assert.ok(notices(store, 2).includes("You stopped this turn."));
    // A stop from elsewhere with no turn running marks nothing: the next turn you stop is yours.
    store.patchThread("t", { unread: false });
    runtime.stop("t", "other");
    const three = runtime.send("t", "three");
    await until(() => store.thread("t").status === "running", "the third turn runs");
    runtime.stop("t");
    await three;
    assert.equal(store.thread("t").unread, false, "a turn you stopped reads as stopped by someone else");
    assert.ok(notices(store, 3).includes("You stopped this turn."), "a turn you stopped doesn't say you did");
  } finally {
    restore();
  }
});

/* ---------- 2. Going back ---------- */

test("Going back to a message says Stopped only when the turn it goes back to was stopped, whichever way it was before", async () => {
  const { store, call } = engine();
  const mark = (id: string, turn: number, status: "done" | "stopped"): Item => ({ kind: "turn", id, turn, at: turn, agent: "forge", model: "claude:claude-opus-5-5", status });
  const lay = (id: string, first: "done" | "stopped", second: "done" | "stopped") => {
    store.putThread({ id, projectId: "p", title: "Work", agent: "forge", status: "done", access: "full", turns: 2, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...(second === "stopped" ? { stopped: true } : {}) });
    store.putItem(id, mark(`${id}m1`, 1, first));
    store.putItem(id, { kind: "user", id: `${id}u1`, turn: 1, at: 1, text: "one" });
    store.putItem(id, mark(`${id}m2`, 2, second));
    store.putItem(id, { kind: "user", id: `${id}u2`, turn: 2, at: 2, text: "two" });
  };
  lay("a", "stopped", "done");
  await call("thread.rewind", { threadId: "a", itemId: "au2" });
  assert.equal(store.thread("a").stopped, true, "back at a turn that was stopped, the row says Finished");
  lay("b", "done", "stopped");
  await call("thread.rewind", { threadId: "b", itemId: "bu2" });
  assert.equal(store.thread("b").stopped, undefined, "back at a turn that finished, the row still says Stopped for the turn that came off");
});

/* ---------- 3. A restart ---------- */

test("A session whose turn an engine restart cut off says Stopped, not Finished, while one cut off only in its review still says Finished", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-review-load-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: home, git: false, createdAt: 1 });
  const at = { projectId: "p", title: "Work", agent: "forge", access: "full" as const, turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 };
  store.putThread({ id: "cut", status: "running", ...at });
  store.putItem("cut", { kind: "turn", id: "m1", turn: 1, at: 1, agent: "forge", model: "claude:claude-opus-5-5", status: "running" });
  store.putThread({ id: "review", status: "running", verdict: { state: "checking", round: 1 }, ...at });
  store.putItem("review", { kind: "turn", id: "m2", turn: 1, at: 1, agent: "forge", model: "claude:claude-opus-5-5", status: "done" });
  store.flush();
  const again = new Store(home);
  const cut = again.thread("cut");
  assert.equal(cut.status, "idle");
  assert.equal(cut.unread, true);
  assert.equal(cut.stopped, true, "a turn the restart cut off reads Finished");
  const review = again.thread("review");
  assert.equal(review.unread, true);
  assert.equal(review.stopped, undefined, "a turn that finished before its review was cut off reads Stopped");
});

/* ---------- 5 and 6. Steer ---------- */

test("Stop takes Steer off the message box at once, before the stopped turn has wound down", async () => {
  const restore = fake(
    async (_text, _sink, signal) => {
      while (!signal.aborted) await tick(5);
      // Its tool takes a moment to wind down after Stop.
      await tick(150);
    },
    async () => true,
  );
  const { store, runtime } = engine();
  try {
    const going = runtime.send("t", "go");
    await until(() => store.thread("t").steers === true, "the tool can steer");
    runtime.stop("t");
    assert.ok(runtime.isRunning("t"), "the turn had already wound down, so this proves nothing");
    assert.equal(store.thread("t").steers, undefined, "the box offers Steer into a turn you stopped");
    await going;
  } finally {
    restore();
  }
});

test("A Stop that comes while the turn's tool is still opening never has the box offer Steer for that turn", async () => {
  const restore = fake(untilStopped, async () => true);
  const { store, runtime } = engine();
  let stopped = false;
  let offered = false;
  // Stopped the moment the turn starts, before its tool has opened.
  store.on((e) => {
    if (e.type !== "thread" || e.thread.id !== "t") return;
    if (stopped && e.thread.steers) offered = true;
    if (!stopped && e.thread.status === "running") {
      stopped = true;
      runtime.stop("t");
    }
  });
  try {
    await runtime.send("t", "go");
    assert.ok(stopped);
    assert.equal(offered, false, "the box offered Steer into a turn already stopped");
  } finally {
    restore();
  }
});

test("A steer its tool couldn't take stops saying so once Stop has ended the turn and kept the queue, and on a new engine", async () => {
  let turned = false;
  const restore = fake(async (_text, _sink, signal) => {
    turned = true;
    while (!signal.aborted) await tick(5);
  });
  const { home, store, runtime } = engine();
  try {
    const going = runtime.send("t", "go");
    await until(() => turned, "the turn runs");
    await runtime.send("t", "only the tests", "steer");
    assert.equal(store.thread("t").queue?.[0]?.unsteered, true, "the steer that couldn't go in doesn't say why it waits");
    runtime.stop("t");
    await going;
    const queue = store.thread("t").queue ?? [];
    assert.equal(queue.length, 1, "Stop didn't keep the queue");
    assert.equal(queue[0].text, "only the tests");
    assert.equal(queue[0].unsteered, undefined, "with no turn running, its row still says its tool can't take a message mid-turn");
    // One saved while a turn ran is plain on a new engine.
    store.patchThread("t", { queue: [{ id: "q1", text: "and the docs", at: 1, unsteered: true }] });
    store.flush();
    assert.equal(new Store(home).thread("t").queue?.[0]?.unsteered, undefined, "a new engine's queue says a steer couldn't go in");
  } finally {
    restore();
  }
});

test("A steer its tool turns down only after the turn has ended waits in the queue as a plain message", async () => {
  let asked = false;
  let store: Store | undefined;
  const restore = fake(
    async (_text, sink) => {
      // The plan runs out, so the queue doesn't go by itself once the turn ends.
      sink.limited("Out of usage for now.");
      for (let i = 0; i < 300 && !asked; i++) await tick();
    },
    async () => {
      asked = true;
      // It answers only after the turn has ended.
      for (let i = 0; i < 300 && store?.thread("t").status !== "limited"; i++) await tick();
      return false;
    },
  );
  const e = engine();
  store = e.store;
  try {
    const going = e.runtime.send("t", "go");
    await until(() => e.store.thread("t").steers === true, "the tool can steer");
    await e.runtime.send("t", "only the tests", "steer");
    await going;
    assert.equal(e.store.thread("t").status, "limited");
    const queue = e.store.thread("t").queue ?? [];
    assert.equal(queue.length, 1);
    assert.equal(queue[0].unsteered, undefined, "a steer tried as the turn ended says its tool can't take one mid-turn, with no turn running");
  } finally {
    restore();
  }
});

/* ---------- 4. Clean up worktrees ---------- */

test("A clean-up's count keeps a worktree git would refuse to remove, locked or holding submodules set up in it, in git's own words, as the clean-up itself does", async () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "lc-review-wt-")));
  const g = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=a", "-c", "protocol.file.allow=always", ...args], { cwd, stdio: "pipe" }).toString();
  const lib = join(base, "lib");
  const repo = join(base, "repo");
  mkdirSync(lib);
  mkdirSync(repo);
  g(lib, "init", "-q", "-b", "main");
  g(lib, "commit", "-q", "--allow-empty", "-m", "lib");
  g(repo, "init", "-q", "-b", "main");
  g(repo, "commit", "-q", "--allow-empty", "-m", "start");
  g(repo, "submodule", "add", "-q", lib, "sub");
  g(repo, "commit", "-q", "-m", "a submodule");
  const at = (name: string) => join(base, name);
  g(repo, "worktree", "add", "-q", "-b", "locked", at("locked"));
  g(repo, "worktree", "lock", "--reason", "on a stick", at("locked"));
  g(repo, "worktree", "add", "-q", "-b", "bare-lock", at("bare-lock"));
  g(repo, "worktree", "lock", at("bare-lock"));
  g(repo, "worktree", "add", "-q", "-b", "subs", at("subs"));
  g(at("subs"), "submodule", "update", "-q", "--init");
  g(repo, "worktree", "add", "-q", "-b", "plain", at("plain"));
  const want: [string, string | null][] = [
    ["locked", "cannot remove a locked working tree, lock reason: on a stick"],
    ["bare-lock", "cannot remove a locked working tree"],
    ["subs", "working trees containing submodules cannot be moved or removed"],
    ["plain", null],
  ];
  // The count: nothing touched.
  for (const [name, why] of want) assert.equal(await wouldKeep(repo, at(name)), why, `the count says the wrong thing of ${name}`);
  for (const [name] of want) assert.ok(existsSync(at(name)), `counting removed ${name}`);
  // The clean-up: it keeps the same, and says the same.
  for (const [name, why] of want) {
    assert.equal(await removeWorktree(repo, at(name)), why, `the clean-up says otherwise of ${name}`);
    assert.equal(existsSync(at(name)), why !== null, `the clean-up and its count differ on ${name}`);
  }
});

/* ---------- 8. Ping an app ---------- */

test("Ping an app sends a session's name cut at 44 characters as before, so a name its first message gave carries no more of that message than it did", async () => {
  const sent: string[] = [];
  const hook = new Webhook({ url: () => "https://bot.example/hook", secret: () => undefined, fetch: (async (_u: string, init: RequestInit) => (sent.push(String(init.body)), new Response("ok"))) as typeof fetch, delays: [], lookup: async () => ["203.0.113.7"] });
  const first = "Make the tide table read like a sea chart, with the soundings in fathoms and the datum named under it";
  const title = titleFrom(first);
  assert.ok(title.length > 44, "a name keeps no more than 44 characters, so this proves nothing");
  const thread = (id: string, name: string, status: Thread["status"]) => ({ id, projectId: "p", title: name, agent: "a", status, access: "ask", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 }) as Thread;
  hook.hear({ type: "thread", thread: thread("a", title, "running") });
  hook.hear({ type: "thread", thread: thread("a", title, "waiting") });
  hook.hear({ type: "thread", thread: thread("b", "Tide chart", "running") });
  hook.hear({ type: "thread", thread: thread("b", "Tide chart", "waiting") });
  await until(() => sent.length === 2, "both weren't sent");
  const names = sent.map((b) => JSON.parse(b).session as string);
  assert.equal(names[0], `${first.slice(0, 42).trimEnd()}…`, "more of the first message left the Mac than before");
  assert.equal(names[1], "Tide chart", "a short name isn't sent as it is");
});
