/*
  Liner headless's reporter (engine/src/headless/reporter.ts) against a fake Mac door on 127.0.0.1: events about sessions go
  out with their sessions and leave the outbox once acked; they wait on disk while the Mac is away and go when it's back;
  a restarted reporter goes on from its outbox with its seq still counting; streamed text goes as whole items, not deltas;
  a 401 stops everything; the inbox's commands run through the api once each and are acked; a full outbox keeps the newest.
  Run with `node --test engine/test/headless-reporter.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { emptyUsage, type Thread } from "../../contracts/src/index.ts";
import { Store } from "../src/store.ts";
import { Door } from "../src/headless/door.ts";
import { backoff, Reporter, type ReporterOptions } from "../src/headless/reporter.ts";
import { fakeDoor, until } from "./headless-fake-door.ts";

const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "lc-headless-rep-")));
const facts = async () => ({ platform: "linux", arch: "x64", cores: 8, memoryTotal: 8e9, memoryFree: 4e9, node: "24.22.0", version: "0.3.5", runners: [], maxAgents: 3 });
const waits = { min: 30, max: 120, delta: 60, facts: 60_000, gather: 10 };

function session(store: Store, id = "th_a"): Thread {
  if (!store.projects.length) store.putProject({ id: "pr_a", name: "a", path: "/tmp", git: false, createdAt: 1 });
  return store.putThread({ id, projectId: "pr_a", title: "Fix the tide offset", agent: "@opencode.e1:m", status: "idle", access: "ask", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1 });
}

function reporter(store: Store, home: string, door: Door, more: Partial<ReporterOptions> = {}) {
  const calls: [string, unknown][] = [];
  const r = new Reporter({ store, home, door, call: async (m, p) => void calls.push([m, p]), facts, onConfig: async () => void calls.push(["config", {}]), onForget: async () => void calls.push(["forget", {}]), onUnpaired: () => {}, waits, ...more });
  return { r, calls };
}

test("Events about a session go to the Mac with the session as it stands, and leave the outbox once the Mac acks them", async () => {
  const door = await fakeDoor();
  const home = temp();
  const store = new Store(home);
  const { r } = reporter(store, home, new Door(door.url, door.key));
  r.start();
  try {
    session(store);
    store.putItem("th_a", { kind: "user", id: "it_1", turn: 1, at: 1, text: "Fix it" });
    // Not about a session: stays here.
    store.setSettings({ notify: false });
    await until(() => door.pushes.flatMap((p) => p.events).length >= 2 && r.outbox.length === 0, 5000, "two events pushed and acked");
    const events = door.pushes.flatMap((p) => p.events);
    assert.deepEqual(events.map((e) => e.event.type), ["thread", "item"]);
    assert.deepEqual(events.map((e) => e.seq), [1, 2], "numbered from one, in order");
    assert.ok(door.pushes.some((p) => p.threads?.some((t) => t.id === "th_a" && t.title === "Fix the tide offset")), "the session goes with its events");
    assert.ok(door.pushes[0].facts?.cores === 8, "the facts go with the first push");
    assert.equal(readFileSync(join(home, "outbox.jsonl"), "utf8"), "", "what the Mac kept leaves the file");
    assert.equal(statSync(join(home, "outbox.jsonl")).mode & 0o777, 0o600);
  } finally {
    await r.stop();
    await door.close();
  }
});

test("While the Mac is away events wait on disk, retried with a growing backoff, and go once it's back", async () => {
  const door = await fakeDoor();
  door.down = true;
  const home = temp();
  const store = new Store(home);
  const { r } = reporter(store, home, new Door(door.url, door.key));
  r.start();
  try {
    session(store);
    await until(() => r.pushFails >= 3, 5000, "three failed pushes");
    assert.equal(r.last?.ok, false);
    assert.equal(door.pushes.length, 0);
    assert.equal(readFileSync(join(home, "outbox.jsonl"), "utf8").trim().split("\n").length, 1, "the event is on disk");
    door.down = false;
    await until(() => r.outbox.length === 0, 5000, "the outbox to empty");
    assert.equal(door.pushes.flatMap((p) => p.events)[0].event.type, "thread");
    assert.equal(r.last?.ok, true);
  } finally {
    await r.stop();
    await door.close();
  }
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((n) => backoff(n)), [2000, 4000, 8000, 16000, 32000, 60000, 60000], "2 s, doubling, a minute at most");
});

test("A reporter started again sends what the last one left in its outbox, and its seq keeps counting", async () => {
  const door = await fakeDoor();
  door.down = true;
  const home = temp();
  const store = new Store(home);
  const first = reporter(store, home, new Door(door.url, door.key)).r;
  first.start();
  session(store);
  store.putItem("th_a", { kind: "user", id: "it_1", turn: 1, at: 1, text: "Fix it" });
  await first.stop();
  const again = reporter(store, home, new Door(door.url, door.key)).r;
  assert.deepEqual(again.outbox.map((p) => p.seq), [1, 2], "read back from outbox.jsonl");
  door.down = false;
  again.start();
  try {
    await until(() => again.outbox.length === 0, 5000, "the outbox to empty");
    store.putItem("th_a", { kind: "user", id: "it_2", turn: 2, at: 2, text: "And the docs" });
    await until(() => door.pushes.flatMap((p) => p.events).length === 3, 5000, "the third event");
    assert.deepEqual(door.pushes.flatMap((p) => p.events).map((e) => e.seq), [1, 2, 3]);
  } finally {
    await again.stop();
    await door.close();
  }
});

test("Streamed text goes to the Mac as its whole item so far, never word by word as deltas", async () => {
  const door = await fakeDoor();
  const home = temp();
  const store = new Store(home);
  const { r } = reporter(store, home, new Door(door.url, door.key));
  r.start();
  try {
    session(store);
    store.putItem("th_a", { kind: "text", id: "it_t", turn: 1, at: 1, text: "", streaming: true }, false);
    for (const w of ["The ", "tide ", "offset ", "was ", "wrong."]) store.appendText("th_a", "it_t", w);
    await until(() => door.pushes.flatMap((p) => p.events).some((e) => e.event.type === "item" && e.event.item.kind === "text" && e.event.item.text === "The tide offset was wrong."), 5000, "the folded text");
    const events = door.pushes.flatMap((p) => p.events).map((e) => e.event);
    assert.ok(!events.some((e) => e.type === "delta"), "no deltas");
    assert.ok(events.filter((e) => e.type === "item" && e.item.id === "it_t").length <= 3, "the five words went as at most a few items");
  } finally {
    await r.stop();
    await door.close();
  }
});

test("A 401 from the Mac stops pushing and asking, and says this computer is unpaired", async () => {
  const door = await fakeDoor();
  door.refuse = true;
  const home = temp();
  const store = new Store(home);
  let said = "";
  const { r } = reporter(store, home, new Door(door.url, door.key), { onUnpaired: (why) => void (said = why) });
  r.start();
  session(store);
  await until(() => Boolean(r.unpaired), 5000, "unpaired");
  assert.match(said, /isn't valid/);
  const before = door.pushes.length;
  store.putItem("th_a", { kind: "user", id: "it_1", turn: 1, at: 1, text: "Fix it" });
  await new Promise((res) => setTimeout(res, 200));
  assert.equal(door.pushes.length, before, "nothing more is sent");
  assert.equal(r.outbox.length, 2, "what wasn't sent stays");
  await r.stop();
  await door.close();
});

test("The Mac's commands run through the api once each and are acked; one sent again after a lost ack isn't run twice", async () => {
  const door = await fakeDoor();
  const home = temp();
  const store = new Store(home);
  session(store);
  const { r, calls } = reporter(store, home, new Door(door.url, door.key));
  door.inbox.push(
    { id: "c1", kind: "send", threadId: "th_a", text: "Now the docs" },
    { id: "c2", kind: "approval", threadId: "th_a", itemId: "it_ask", allow: true, always: true, grant: "rule", scope: "project" },
    { id: "c2b", kind: "proposal", threadId: "th_a", itemId: "it_plan", approve: true, note: "Keep it short" },
    { id: "c3", kind: "question", threadId: "th_a", itemId: "it_q", answers: { "Which file?": "tides.js" } },
    { id: "c4", kind: "stop", threadId: "th_a" },
    { id: "c5", kind: "config" },
  );
  r.start();
  try {
    await until(() => door.acks.flat().includes("c5"), 5000, "the acks");
    assert.deepEqual(door.acks.flat(), ["c1", "c2", "c2b", "c3", "c4", "c5"]);
    assert.deepEqual(calls, [
      ["thread.send", { id: "th_a", text: "Now the docs" }],
      ["approval.answer", { threadId: "th_a", itemId: "it_ask", allow: true, always: true, grant: "rule", scope: "project" }],
      ["proposal.answer", { threadId: "th_a", itemId: "it_plan", approve: true, note: "Keep it short" }],
      ["question.answer", { threadId: "th_a", itemId: "it_q", answers: { "Which file?": "tides.js" } }],
      ["thread.stop", { id: "th_a" }],
      ["config", {}],
    ]);
    door.inbox.push({ id: "c1", kind: "send", threadId: "th_a", text: "Now the docs" });
    await until(() => door.acks.length >= 2, 5000, "the second ack");
    assert.deepEqual(door.acks.at(-1), ["c1"], "acked again");
    assert.equal(calls.filter(([m]) => m === "thread.send").length, 1, "not run twice");
  } finally {
    await r.stop();
    await door.close();
  }
});

test("A start from the Mac that takes long (a clone) doesn't hold up the inbox: a stop for another session runs meanwhile, and a message for the new one waits for it", async () => {
  const door = await fakeDoor();
  const home = temp();
  const store = new Store(home);
  session(store);
  let cloned!: () => void;
  const clone = new Promise<void>((r) => (cloned = r));
  const order: string[] = [];
  const { r, calls } = reporter(store, home, new Door(door.url, door.key), {
    onStart: async (c) => {
      order.push(`start ${c.threadId}`);
      await clone;
      session(store, c.threadId);
      order.push(`made ${c.threadId}`);
    },
  });
  door.inbox.push({ id: "s1", kind: "start", threadId: "th_new", text: "Fix the build", folder: "tide" }, { id: "c1", kind: "stop", threadId: "th_a" }, { id: "c2", kind: "send", threadId: "th_new", text: "And the docs" });
  r.start();
  try {
    await until(() => door.acks.flat().includes("c1"), 5000, "the stop for the other session to go while the clone runs");
    assert.deepEqual(calls, [["thread.stop", { id: "th_a" }]], "the message for the new session waits for it to be made");
    assert.ok(!door.acks.flat().includes("s1"), "the start isn't acked before its session is made");
    // The Mac hands the start out again (its ack is late): it isn't started a second time.
    door.inbox.push({ id: "s1", kind: "start", threadId: "th_new", text: "Fix the build", folder: "tide" });
    await new Promise((res) => setTimeout(res, 100));
    cloned();
    await until(() => door.acks.flat().includes("s1") && calls.some(([m]) => m === "thread.send"), 5000, "the start acked and the message sent");
    assert.deepEqual(order, ["start th_new", "made th_new"]);
    assert.deepEqual(calls.at(-1), ["thread.send", { id: "th_new", text: "And the docs" }]);
  } finally {
    cloned();
    await r.stop();
    await door.close();
  }
});

test("A message from the Mac that would pass the agent limit isn't run: the session says why, and it's acked", async () => {
  const door = await fakeDoor();
  const home = temp();
  const store = new Store(home);
  session(store);
  const { r, calls } = reporter(store, home, new Door(door.url, door.key), { refuseSend: () => "This computer already runs 1 agent, the most its free memory allows (1)." });
  door.inbox.push({ id: "c1", kind: "send", threadId: "th_a", text: "Go on" });
  r.start();
  try {
    await until(() => door.acks.flat().includes("c1"), 5000, "the ack");
    assert.equal(calls.length, 0);
    assert.ok(store.timeline("th_a").some((x) => x.kind === "notice" && /the most its free memory allows/.test(x.text)));
  } finally {
    await r.stop();
    await door.close();
  }
});

test("Forget from the Mac is acked, then the daemon forgets it and the reporter stops", async () => {
  const door = await fakeDoor();
  const home = temp();
  const store = new Store(home);
  const { r, calls } = reporter(store, home, new Door(door.url, door.key));
  door.inbox.push({ id: "f1", kind: "forget" });
  r.start();
  await until(() => calls.some(([m]) => m === "forget"), 5000, "forget");
  assert.deepEqual(door.acks.flat(), ["f1"]);
  await r.stop();
  await door.close();
});

test("An outbox past its cap while the Mac is away keeps its newest events and counts the ones that went", async () => {
  const door = await fakeDoor();
  door.down = true;
  const home = temp();
  const store = new Store(home);
  const { r } = reporter(store, home, new Door(door.url, door.key), { outboxMax: 20_000 });
  r.start();
  try {
    session(store);
    for (let i = 0; i < 120; i++) store.putItem("th_a", { kind: "user", id: `it_${i}`, turn: 1, at: i, text: `message ${i} ${"x".repeat(200)}` });
    assert.ok(r.dropped > 0, "some went");
    assert.ok(r.outboxBytes <= 20_000, "under the cap");
    const last = r.outbox.at(-1)!.event;
    assert.ok(last.type === "item" && last.item.id === "it_119", "the newest stays");
    assert.equal(readFileSync(join(home, "outbox.jsonl"), "utf8").trim().split("\n").length, r.outbox.length, "the file matches");
  } finally {
    await r.stop();
    await door.close();
  }
});

test("Every push names its epoch: the same across a restart, a new one when the reporter's record of its numbering is lost", async () => {
  const door = await fakeDoor();
  const home = temp();
  const store = new Store(home);
  const first = reporter(store, home, new Door(door.url, door.key)).r;
  first.start();
  session(store);
  await until(() => door.pushes.some((p) => p.events.length), 5000, "a push");
  await first.stop();
  const epoch = door.pushes[0].epoch;
  assert.match(epoch, /^[0-9a-f-]{36}$/);
  assert.ok(door.pushes.every((p) => p.epoch === epoch));
  const again = reporter(store, home, new Door(door.url, door.key)).r;
  assert.equal(again.epoch, epoch, "kept beside the seq");
  rmSync(join(home, "reporter.json"));
  const lost = reporter(store, home, new Door(door.url, door.key)).r;
  assert.notEqual(lost.epoch, epoch, "numbering from nothing again: a new epoch");
  await door.close();
});

test("A batch the door refuses as too large is split, and an event too large alone is left out with a notice, so nothing behind it waits", async () => {
  const door = await fakeDoor();
  door.maxBytes = 6000;
  const home = temp();
  const store = new Store(home);
  const { r } = reporter(store, home, new Door(door.url, door.key));
  r.start();
  session(store);
  for (let i = 0; i < 10; i++) store.putItem("th_a", { kind: "user", id: `it_${i}`, turn: 1, at: i, text: `message ${i} ${"x".repeat(700)}` });
  store.putItem("th_a", { kind: "user", id: "it_big", turn: 1, at: 20, text: "é".repeat(4000) });
  store.putItem("th_a", { kind: "user", id: "it_after", turn: 1, at: 21, text: "after the big one" });
  try {
    const sent = () => door.pushes.flatMap((p) => p.events).map((e) => e.event);
    await until(() => sent().some((e) => e.type === "item" && e.item.id === "it_after"), 5000, "the event after the big one");
    assert.ok(door.tooLarge > 0, "the door refused some");
    assert.ok(!sent().some((e) => e.type === "item" && e.item.id === "it_big"), "the big one is left out");
    assert.ok(sent().filter((e) => e.type === "item" && e.item.kind === "user").length >= 11, "the ten and the one after all went");
    await until(() => sent().some((e) => e.type === "item" && e.item.kind === "notice" && /couldn't be sent to your Mac/.test(e.item.text)), 5000, "the notice");
  } finally {
    await r.stop();
    await door.close();
  }
});

test("The size of a push is counted in bytes, as the door counts it, so an event of many two-byte letters is left out before it's sent", async () => {
  const door = await fakeDoor();
  const home = temp();
  const store = new Store(home);
  // Under 3000 characters, over 3000 bytes.
  const { r } = reporter(store, home, new Door(door.url, door.key), { pushMaxBytes: 3000 });
  r.start();
  session(store);
  store.putItem("th_a", { kind: "user", id: "it_wide", turn: 1, at: 1, text: "é".repeat(1300) });
  try {
    await until(() => door.pushes.flatMap((p) => p.events).some((e) => e.event.type === "item" && e.event.item.kind === "notice"), 5000, "the notice");
    assert.ok(!door.pushes.flatMap((p) => p.events).some((e) => e.event.type === "item" && e.event.item.id === "it_wide"));
  } finally {
    await r.stop();
    await door.close();
  }
});

test("A 401 for a key the Mac forgot is a forget: the inbox is asked once, and the forget is done in full rather than marking unpaired", async () => {
  const door = await fakeDoor();
  door.forgotten = true;
  const home = temp();
  const store = new Store(home);
  let unpaired = false;
  const { r, calls } = reporter(store, home, new Door(door.url, door.key), { onUnpaired: () => void (unpaired = true) });
  session(store);
  r.start();
  await until(() => calls.some(([m]) => m === "forget") || unpaired, 5000, "forget or unpaired");
  assert.equal(unpaired, false);
  assert.ok(calls.some(([m]) => m === "forget"));
  assert.deepEqual(door.acks.flat(), ["forget-1"]);
  await r.stop();
  await door.close();
});
