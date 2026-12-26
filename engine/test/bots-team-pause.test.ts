/*
  Pause all (engine/src/bot-pause.ts) over bots working together: a message, an answer and a plan's parts stop where they are and
  each goes on once after Resume, never twice; a Stop pressed meanwhile holds after Resume, and Go on pressed meanwhile starts
  nothing before it; one bot paused on its own keeps its part back. Claude Code is faked (bots-team-rig.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { Gates, tick, until } from "./bots-stand-in.ts";
import { asks, idle, rig, write, WROTE, type Rig } from "./bots-team-rig.ts";

const PLAN = /of the plan the person started ha(s|ve) come back/;
/** Work and answers wait at their gate; a turn that is cut says nothing. */
const slow = (gates: Gates, o: { hears?: Gates } = {}): Parameters<typeof rig>[0] => async ({ who, text, sink, signal, call }) => {
  if (who === "Cove" && text.startsWith("Ask")) return void (await call("bot_message", { to: "Keel", message: "Which tests are slow?" }), sink.text("Asked."));
  if (!who || WROTE.test(text)) await gates.wait(signal);
  if (who && PLAN.test(text) && o.hears) await o.hears.wait(signal);
  if (!signal.aborted) sink.text(who ? "The login tests." : "Done.");
};
const all = async (r: Rig, on: boolean) => (await r.e.call("bots.pauseAll", { on }), void (r.e.bots.pause.gapMs = 5));
const plan = async (r: Rig) => {
  await r.e.bots.call(r.cove.threadId, "bot_plan", { project: r.p.name, rows: [{ bot: "Keel", title: "A", brief: "Make the change now." }, { bot: "helper", title: "H", brief: "Tidy the readme now." }] });
  await r.e.call("bots.plan.start", { id: r.e.store.botPlans.at(-1)!.id });
  await until(() => r.e.store.botTasks.every((t) => t.threadId && !idle(r.e, t.threadId)), "both parts work");
};
const quiet = (r: Rig) => until(() => r.e.store.threads.every((t) => idle(r.e, t.id)), "all stopped");

test("A message cut by Pause all is asked once after Resume, not carried on as well", async () => {
  const gates = new Gates();
  const r = await rig(slow(gates));
  try {
    r.e.bots.pause.gapMs = 5;
    await write(r.e, r.cove, "Ask Keel");
    await until(() => asks(r.e)[0]?.state === "asking" && idle(r.e, r.cove.threadId), "Keel answers");
    await all(r, true);
    await quiet(r);
    await tick(60);
    assert.equal(asks(r.e)[0].state, "waiting");
    await all(r, false);
    for (let i = 0; i < 4; i++) gates.open();
    await until(() => Boolean(asks(r.e)[0].heard), "answered");
    await tick(80);
    assert.equal(r.f.texts.filter((x) => x.cwd.includes(r.keel.id)).length, 2, "the cut turn, and one more");
  } finally {
    r.f.restore();
  }
});

test("A plan's parts and the turn that hears them stop at Pause all and go on after Resume, each once", async () => {
  const gates = new Gates();
  const hears = new Gates();
  const r = await rig(slow(gates, { hears }));
  try {
    r.e.bots.pause.gapMs = 5;
    await plan(r);
    await all(r, true);
    await quiet(r);
    await tick(60);
    assert.ok(r.e.store.botTasks.every((t) => t.state === "working" && t.held));
    await all(r, false);
    for (let i = 0; i < 6; i++) gates.open();
    await until(() => r.e.bots.hearsPlan(r.cove.threadId), "Cove hears it all");
    await all(r, true);
    await quiet(r);
    await tick(60);
    await all(r, false);
    for (let i = 0; i < 3; i++) hears.open();
    await until(() => r.e.store.timeline(r.cove.threadId).every((x) => x.kind !== "result" || Boolean(x.heard)) && idle(r.e, r.cove.threadId), "heard");
    await tick(80);
    assert.equal(r.f.texts.filter((x) => PLAN.test(x.text)).length, 2, "the cut one and one more");
    assert.equal(r.f.texts.filter((x) => x.cwd.includes(r.cove.id)).length, 2, "nothing else in Cove's chat");
  } finally {
    r.f.restore();
  }
});

test("Stop pressed while all are paused holds a plan after Resume until Go on, and Go on pressed while paused starts nothing before Resume", async () => {
  const gates = new Gates();
  const r = await rig(slow(gates));
  const working = () => r.e.store.botTasks.filter((t) => t.threadId && !idle(r.e, t.threadId)).length;
  try {
    r.e.bots.pause.gapMs = 5;
    await plan(r);
    await all(r, true);
    await quiet(r);
    await r.e.call("bots.talk.stop", { id: r.cove.id });
    await all(r, false);
    await tick(150);
    assert.equal(working(), 0, "still stopped");
    await all(r, true);
    await r.e.call("bots.talk.goOn", { id: r.cove.id });
    await tick(100);
    assert.equal(working(), 0, "paused");
    await all(r, false);
    await until(() => working() === 2, "both go on");
    for (let i = 0; i < 6; i++) gates.open();
    await until(() => Boolean(r.e.store.botPlans[0].ended), "ended");
    assert.equal(r.e.store.botTasks.length, 2);
  } finally {
    r.f.restore();
  }
});

test("A bot paused on its own holds back its part and its answers alone; the rest of the plan and the chain go on", async () => {
  const gates = new Gates();
  const r = await rig(slow(gates));
  try {
    await r.e.call("bots.update", { id: r.keel.id, paused: true });
    await r.e.bots.call(r.cove.threadId, "bot_plan", { project: r.p.name, rows: [{ bot: "Keel", title: "A", brief: "Make the change now." }, { bot: "Gull", title: "B", brief: "Read the change now." }] });
    await r.e.call("bots.plan.start", { id: r.e.store.botPlans[0].id });
    await write(r.e, r.cove, "Ask Keel");
    for (let i = 0; i < 6; i++) gates.open();
    await until(() => r.e.store.botTasks.find((t) => t.title === "B")!.state === "done", "Gull's part is done");
    assert.equal(r.e.store.botTasks.find((t) => t.title === "A")!.state, "line");
    assert.equal(asks(r.e)[0].state, "waiting");
    await r.e.call("bots.update", { id: r.keel.id, paused: false });
    await until(() => Boolean(r.e.store.botPlans[0].ended) && Boolean(asks(r.e)[0].heard), "both once it is on");
  } finally {
    r.f.restore();
  }
});
