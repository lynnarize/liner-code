/*
  Who holds what (bot-holds.ts): bots' work uses the Browser one at a time, the next going by itself once the one before is done
  with it; the person's own session never waits; Let it go first and Stop waiting do what they say; a bot that waits for a
  project's folder says whose it is. Run with `node --test engine/test/bots-holds.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { BotHold, EngineEvent } from "../../contracts/src/index.ts";
import { addProject, boot, fake, Gates, makeBot, repo, tick, until, within } from "./bots-stand-in.ts";

/** Two bots at work, each turn held until the test opens it. */
async function twoBots() {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => (await gates.wait(signal), sink.text("Done.")));
  const e = boot();
  const p = await addProject(e, await repo());
  const heard: BotHold[][] = [];
  e.store.on((x: EngineEvent) => void (x.type === "bots.holds" && heard.push(x.holds)));
  const pilot = await makeBot(e, { name: "Pilot" });
  const keel = await makeBot(e, { name: "Keel" });
  for (const b of [pilot, keel]) await e.bots.call(b.threadId, "bot_work", { id: "check", title: `${b.name}'s check`, brief: "Look at the page in the Browser.", project: p.id });
  await until(() => f.texts.length === 2, "both at work");
  const session = (id: string) => e.store.botTasks.find((t) => t.botId === id)!.threadId!;
  return { f, e, gates, heard, pilot, keel, session, p };
}
const answered = async (p: Promise<unknown>) => (await Promise.race([p.then(() => true), tick(30).then(() => false)])) as boolean;

test("A second bot waits for the Browser while the first uses it, says who has it, and goes by itself once that turn ends", async () => {
  const { f, e, heard, pilot, keel, session } = await twoBots();
  try {
    assert.equal(await e.bots.holds.browser(session(pilot.id)), undefined);
    assert.equal(await e.bots.holds.browser(session(pilot.id)), undefined, "the one that has it goes on");
    const waits = e.bots.holds.browser(session(keel.id));
    assert.equal(await answered(waits), false);
    const [h] = e.bots.holds.list();
    assert.deepEqual([h.botId, h.by.botId, h.what], [keel.id, pilot.id, "browser"]);
    assert.equal(heard.at(-1)?.length, 1, "the app is told");
    assert.ok(e.bots.holds.waiting(session(keel.id)), "so its silence isn't a stuck tool's");
    e.runtime.stop(session(pilot.id), "you");
    assert.equal(await within(waits, "the Browser"), undefined);
    assert.equal(heard.at(-1)?.length, 0);
  } finally {
    f.restore();
  }
});

test("A bot done with the Browser for two minutes gives it up without ending its turn, and the person's own session never waits", async () => {
  const { f, e, pilot, keel, session, p } = await twoBots();
  try {
    let now = Date.now();
    e.bots.holds.now = () => now;
    await e.bots.holds.browser(session(pilot.id));
    e.bots.holds.done(session(pilot.id));
    const mine = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5" });
    assert.equal(await answered(e.bots.holds.browser(mine.id)), true);
    now += 121_000;
    assert.equal(await answered(e.bots.holds.browser(session(keel.id))), true);
  } finally {
    f.restore();
  }
});

test("A bot in the middle of a long call keeps the Browser, however long that call takes", async () => {
  const { f, e, pilot, keel, session } = await twoBots();
  try {
    let now = Date.now();
    e.bots.holds.now = () => now;
    await e.bots.holds.browser(session(pilot.id));
    now += 5 * 60_000;
    const waits = e.bots.holds.browser(session(keel.id));
    assert.equal(await answered(waits), false, "its call hasn't answered yet");
    e.bots.holds.done(session(pilot.id));
    now += 121_000;
    const third = e.bots.holds.browser(session(keel.id));
    assert.equal(await answered(third), true, "two minutes after the call answered it is free");
  } finally {
    f.restore();
  }
});

test("Let it go first hands the Browser over at once, and Stop waiting tells the bot to do without", async () => {
  const { f, e, pilot, keel, session } = await twoBots();
  try {
    await e.bots.holds.browser(session(pilot.id));
    const first = e.bots.holds.browser(session(keel.id));
    await tick(5);
    await e.call("bots.hold", { id: e.bots.holds.list()[0].id, do: "first" });
    assert.equal(await within(first, "the Browser"), undefined);
    const back = e.bots.holds.browser(session(pilot.id));
    await tick(5);
    assert.equal(e.bots.holds.list()[0].botId, pilot.id, "the one that had it waits its turn now");
    await e.call("bots.hold", { id: e.bots.holds.list()[0].id, do: "stop" });
    assert.match((await within(back, "an answer")) ?? "", /told you not to wait/);
    await assert.rejects(e.call("bots.hold", { id: "nope", do: "stop" }), /isn't waiting any more/);
  } finally {
    f.restore();
  }
});

test("Work that has to use the project's own folder says whose turn it waits for there, and Stop waiting takes it out", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink, signal) => (await gates.wait(signal), sink.text("Done.")));
  const e = boot();
  try {
    const p = await addProject(e, realpathSync(mkdtempSync(join(tmpdir(), "lc-holds-"))));
    const bot = await makeBot(e, { name: "Keel" });
    const mine = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5", title: "Write the readme" });
    void e.call("thread.send", { id: mine.id, text: "Write it" });
    await until(() => f.texts.length === 1, "my turn");
    e.store.putTask({ id: "task_1", botId: bot.id, key: "x", title: "Tidy", brief: "Tidy the folder.", projectId: p.id, state: "line", inFolder: true, createdAt: Date.now() });
    e.bots.pump();
    const [h] = e.bots.holds.list();
    assert.deepEqual([h.what, h.botId, h.by.threadId, h.by.botId], ["folder", bot.id, mine.id, undefined]);
    await assert.rejects(e.call("bots.hold", { id: h.id, do: "first" }), /Another session works in that folder/);
    await e.call("bots.hold", { id: h.id, do: "stop" });
    assert.equal(e.store.botTasks[0].state, "stopped");
    assert.equal(e.bots.holds.list().length, 0);
  } finally {
    f.restore();
  }
});
