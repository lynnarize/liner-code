/*
  What the person sent a session on a cloud computer, and stopped, against that computer starting anew at any moment (engine/src/computers.ts inbox,
  headless/reporter.ts): its messages run in the order they were written, and nothing they stopped runs later. This Mac's real door and the
  real daemon talk to each other here (cloud-models-rig.ts macAndBox); only the agent tools are stand-ins. Run with
  `node --test engine/test/cloud-models-order.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { claude } from "../src/providers/claude.ts";
import { providers } from "../src/runtime.ts";
import { macAndBox, signIn, signInStandIns, temp, world } from "./cloud-models-rig.ts";
import { until } from "./headless-fake-door.ts";

/** A session there whose first turn is over, and its id there. */
async function ended(b: Awaited<ReturnType<typeof macAndBox>>) {
  await b.boot();
  await until(() => b.d.runners.states.get("opencode")?.state === "ready", 8000, "OpenCode");
  const m = await b.start("Fix it");
  const at = m.remote!.threadId;
  await until(() => b.said(at)?.length === 1 && b.d.store.thread(at).status !== "running" && !b.waits() && b.store.thread(m.id).status !== "running", 15_000, "its first turn");
  return { m: () => b.store.thread(m.id), at };
}

test("After Liner there started anew, a message that waited goes before the one written since, at once and not a minute later", async (t) => {
  signInStandIns(t);
  const b = await macAndBox(t, "again");
  const { m, at } = await ended(b);
  b.hold();
  await b.boot();
  b.computers.command(m(), "thread.send", { text: "Delete the old branch" });
  await wait(600);
  await b.boot();
  b.computers.command(m(), "thread.send", { text: "No, keep it" });
  await wait(600);
  assert.deepEqual(b.said(at), ["Fix it"], "both wait");
  b.go();
  await until(() => !b.waits(), 10_000, "both to run");
  await until(() => b.said(at)!.length === 3 || (b.d.store.thread(at).queue ?? []).length > 0, 5000, "both to be there");
  await until(() => b.said(at)!.length === 3, 10_000, "both to be said");
  assert.deepEqual(b.said(at), ["Fix it", "Delete the old branch", "No, keep it"]);
});

test("Stop ends a message that waited when Liner there started anew, and it doesn't run once its minute is over", async (t) => {
  signInStandIns(t);
  const b = await macAndBox(t, "stopped");
  const { m, at } = await ended(b);
  b.hold();
  await b.boot();
  b.computers.command(m(), "thread.send", { text: "Delete the old branch" });
  await wait(600);
  await b.boot();
  b.computers.command(m(), "thread.stop", {});
  await until(() => b.said(at)!.length === 2, 5000, "the stop to end it");
  b.go();
  b.later(61_000);
  await wait(1500);
  assert.deepEqual(b.said(at), ["Fix it", "not sent: Delete the old branch"]);
  assert.equal(b.waits(), false);
});

test("Stop ends a new session that waited, or that a computer that was away never had: it is there at rest with what was written, and never starts", async (t) => {
  signInStandIns(t);
  const b = await macAndBox(t, "new");
  await ended(b);
  b.hold();
  await b.boot();
  const waited = await b.start("Delete the old branch");
  await wait(600);
  await b.boot();
  b.computers.command(b.store.thread(waited.id), "thread.stop", {});
  await until(() => b.said(waited.remote!.threadId)?.length === 1, 5000, "the first to end");
  // Written and stopped while that computer was off.
  await b.quit();
  const never = await b.start("Push it to main");
  b.computers.command(b.store.thread(never.id), "thread.send", { text: "And tag it" });
  b.computers.command(b.store.thread(never.id), "thread.stop", {});
  b.computers.command(b.store.thread(never.id), "thread.send", { text: "Just look at it" });
  b.go();
  await b.boot();
  await until(() => b.said(never.remote!.threadId)?.length === 3, 15_000, "the second to end");
  b.later(61_000);
  await wait(1500);
  assert.deepEqual(b.said(waited.remote!.threadId), ["not sent: Delete the old branch"]);
  assert.deepEqual(b.said(never.remote!.threadId), ["not sent: Push it to main", "not sent: And tag it", "Just look at it"], "what was written after the stop goes");
  assert.equal(b.d.store.thread(waited.remote!.threadId).status, "idle", "it was the person's own stop, no error");
  await until(() => b.store.thread(waited.id).status === "idle", 5000, "and it is at rest here too");
  assert.equal(b.waits(), false);
});

test("A command that computer still works at isn't run twice when it is handed out again with a later one, or after a minute", async (t) => {
  signInStandIns(t);
  const b = await macAndBox(t, "twice");
  const { m, at } = await ended(b);
  b.hold();
  await b.boot();
  b.computers.command(m(), "thread.send", { text: "One" });
  await wait(300);
  b.later(61_000);
  b.computers.command(m(), "thread.send", { text: "Two" });
  await wait(300);
  b.later(61_000);
  await wait(500);
  b.go();
  await until(() => !b.waits(), 10_000, "both to run");
  await until(() => b.said(at)!.length === 3, 10_000, "both to be said");
  await wait(500);
  assert.deepEqual(b.said(at), ["Fix it", "One", "Two"]);
});

test("While a message waits its session reads as at work on this Mac, with what it waits for, so it can be stopped; and then as it was", async (t) => {
  signInStandIns(t);
  const b = await macAndBox(t, "work");
  const { m, at } = await ended(b);
  const was = b.d.store.thread(at).status;
  b.hold();
  await b.boot();
  b.computers.command(m(), "thread.send", { text: "Go on" });
  await until(() => m().status === "running", 5000, "it to read as at work here");
  assert.equal(m().doing?.text, "Getting OpenCode ready");
  b.computers.command(m(), "thread.stop", {});
  await until(() => m().status !== "running", 5000, "it to be as it was");
  assert.equal(b.d.store.thread(at).status, was);
  assert.equal(b.d.store.thread(at).doing, undefined);
});

test("When a sign-in is refused there, this Mac is told whose it was, so a session moved to another model since isn't said to have been refused by that one", async (t) => {
  signInStandIns(t);
  const b = await macAndBox(t, "refused");
  mkdirSync(join(b.root, ".local", "bin"), { recursive: true });
  writeFileSync(join(b.root, ".local", "bin", "claude"), "#!/bin/sh\necho 9.9.9\n", { mode: 0o755 });
  signIn(b.root, "claude");
  await b.boot();
  await until(() => Boolean(b.computers.agents()[b.computerId].tools.find((x) => x.id === "claude")?.models.length), 8000, "Claude Code there");
  const m = (await b.computers.startFor({ computerId: b.computerId, message: "Refuse this", title: "T", folder: "x", agent: "claude:claude-opus-5-6" }))!;
  await until(() => b.store.thread(m.id).status === "error" && Boolean(b.store.thread(m.id).problem), 15_000, "its turn to fail");
  // As the engine there says it, and not as a test would.
  assert.equal(b.d.store.thread(m.remote!.threadId).problem?.tool, "claude");
  assert.deepEqual([b.store.thread(m.id).problem!.kind, b.store.thread(m.id).problem!.tool], ["auth", "claude"]);
  b.computers.command(b.store.thread(m.id), "thread.send", { text: "Go on", agent: "opencode.fw:tide-2" });
  assert.deepEqual([b.store.thread(m.id).agent, b.store.thread(m.id).problem!.tool], ["@opencode.fw:tide-2", "claude"]);
});

test("An OpenCode that is ready only once its Liner has quit changes nothing any more", async (t) => {
  signInStandIns(t);
  const b = await macAndBox(t, "late");
  b.hold();
  await b.boot();
  await wait(300);
  await b.quit();
  // As the next Liner has it: the one that quit would take it away, as nobody signed in there.
  providers.claude = claude;
  b.go();
  await wait(1200);
  assert.ok(Object.hasOwn(providers, "claude"));
});

test("One stop ends every message then waiting for its session, at once, also one that came in the same answer, and none of another's", async (t) => {
  signInStandIns(t);
  const root = temp("stops");
  let w = await world("stops", {}, { root });
  // Its OpenCode goes on once nothing holds it, or the test would wait for it.
  t.after(() => (rmSync(join(root, "hold"), { force: true }), w.down()));
  for (const id of ["th_a", "th_b"]) w.door.inbox.push({ id: `s_${id}`, kind: "start", threadId: id, text: "Fix it", agent: "opencode.fw:tide-2" });
  await until(() => ["th_a", "th_b"].every((id) => w.door.acks.flat().includes(`s_${id}`) && w.d.store.thread(id).status !== "running"), 15_000, "both first turns");
  await w.down(true);
  writeFileSync(join(root, "hold"), "");
  w = await world("stops", {}, { root, up: w.up, early: true });
  const said = (id: string) => w.d.store.timeline(id).flatMap((x) => (x.kind === "user" ? [x.text] : x.kind === "notice" && /wasn't sent/.test(x.text) ? [`not sent: ${/What you wrote: (.*)$/s.exec(x.text)?.[1]}`] : []));
  const done = (...ids: string[]) => until(() => ids.every((id) => w.door.acks.flat().includes(id)), 3000, `${ids.join(", ")} to end`);
  w.door.inbox.push({ id: "c1", kind: "send", threadId: "th_a", text: "One" }, { id: "c1s", kind: "stop", threadId: "th_a" });
  await done("c1", "c1s");
  w.door.inbox.push({ id: "c2", kind: "send", threadId: "th_a", text: "Two" }, { id: "c3", kind: "send", threadId: "th_a", text: "Three", agent: "opencode.fw:tide-2" }, { id: "c4", kind: "send", threadId: "th_b", text: "Other" });
  await wait(500);
  w.door.inbox.push({ id: "c2s", kind: "stop", threadId: "th_a" });
  await done("c2", "c3", "c2s");
  assert.deepEqual(said("th_a"), ["Fix it", "not sent: One", "not sent: Two", "not sent: Three"]);
  assert.ok(!w.door.acks.flat().includes("c4"), "the other session's still waits");
});

test("A message stopped in the same answer isn't begun, whatever else stands between the two", async (t) => {
  signInStandIns(t);
  const w = await world("between");
  t.after(() => w.down());
  w.door.inbox.push({ id: "s", kind: "start", threadId: "th_a", text: "Fix it", agent: "opencode.fw:tide-2" });
  await until(() => w.door.acks.flat().includes("s") && w.d.store.thread("th_a").status !== "running", 15_000, "its first turn");
  // Its tool is ready, so the message would go at once.
  w.door.inbox.push({ id: "m", kind: "send", threadId: "th_a", text: "Push it" }, { id: "c", kind: "config" }, { id: "x", kind: "stop", threadId: "th_a" });
  await until(() => ["m", "c", "x"].every((id) => w.door.acks.flat().includes(id)), 5000, "all three to end");
  assert.deepEqual(w.d.store.timeline("th_a").flatMap((x) => (x.kind === "user" ? [x.text] : [])), ["Fix it"]);
  assert.match(w.d.store.timeline("th_a").flatMap((x) => (x.kind === "notice" ? [x.text] : [])).at(-1)!, /You stopped it before it went\. What you wrote: Push it$/);
});
