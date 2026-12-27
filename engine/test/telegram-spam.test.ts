/*
  What a customer who sends message after message may cost (engine/src/telegram/telegram.ts paced and flood, customers.ts floods): a few
  replies in a row and then one for all that came since, and nothing at all for a flood, which is told without a model. Another
  customer is answered meanwhile, and the person can always answer themselves. Against the stand-in in telegram-fake.ts.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { floods } from "../src/telegram/customers.ts";
import { rig, tick, until } from "./telegram-line-rig.ts";

const quiet = () => tick(300);
const line = (at: number, text: string, by: "customer" | "you" = "customer") => ({ at, text, by });

test("The same words five times in ten minutes, or fifteen messages in a minute, are a flood; an album, a long talk and an impatient customer aren't", () => {
  const every = (ms: number, n: number, text: (i: number) => string) => Array.from({ length: n }, (_, i) => line(i * ms, text(i)));
  assert.equal(floods(every(30_000, 5, (i) => ["Halo", "halo!!", "HALO", "halo ", "Halo?"][i])), true);
  assert.equal(floods(every(30_000, 5, () => "🔥")), true, "with no letter in it too");
  assert.equal(floods(every(2000, 15, (i) => `spam ${i}`)), true);
  assert.equal(floods(every(30_000, 4, () => "Halo")), false);
  assert.equal(floods(every(200_000, 8, () => "ok")), false, "an ok now and then");
  assert.equal(floods(every(10_000, 30, (i) => `question ${i}`)), false);
  assert.equal(floods(every(1, 40, () => "")), false, "photos have no words");
  assert.equal(floods([...every(100, 14, (i) => `mine ${i}`).map((x) => ({ ...x, by: "you" as const })), line(1500, "Hi")]), false, "yours don't count");
  assert.equal(floods([]), false);
});

test("The same message sent again and again stops costing anything, on one card that says why, while others are answered; an hour after the last it is written for again", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    await r.call("telegram.update", { botId: b.id, mode: "self" });
    for (let i = 0; i < 5; i++) r.tg.say({ from: "Spammer", text: "BELI FOLLOWERS MURAH" });
    const a = await r.card(b.id, (x) => x.why === "many");
    const cost = r.asked.length;
    assert.ok(cost <= 1, `${cost} calls`);
    for (let i = 0; i < 40; i++) r.tg.say({ from: "Spammer", text: i % 2 ? "BELI FOLLOWERS MURAH" : `murah ${i}` });
    await until(() => r.cards(b.id).at(-1)!.said.includes("murah 38"), "all of it came in");
    await quiet();
    assert.deepEqual([r.asked.length, r.cards(b.id).length, r.cards(b.id)[0].ask], [cost, 1, a.ask], "nothing more was written, and it is one card");
    r.tg.say({ from: "Rina", text: "Is it ready?" });
    await until(() => r.sent().some((x) => x.to === r.tg.person("Rina").id), "Rina is answered");
    // It holds over a restart, and ends by itself.
    r.crash();
    r.again();
    await quiet();
    assert.equal(r.asked.filter((x) => x.name === "Spammer").length, cost);
    r.t.now = () => Date.now() + 3_700_000;
    r.t["mend"](r.t["lines"].get(b.id)!);
    await until(() => r.asked.filter((x) => x.name === "Spammer").length === cost + 1, "one reply for all of it");
  } finally {
    await r.end();
  }
});

test("After a few replies in a row the next waits, and one is written for all that came meanwhile", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    await r.call("telegram.update", { botId: b.id, mode: "self" });
    r.t.pacing = { n: 3, ms: 1500 };
    for (let i = 1; i <= 3; i++) {
      r.tg.say({ from: "Rina", text: `Question ${i}` });
      await until(() => r.sent().length === i, `answer ${i}`);
    }
    for (let i = 4; i <= 9; i++) {
      r.tg.say({ from: "Rina", text: `Question ${i}` });
      await tick(60);
    }
    assert.equal(r.asked.length, 3, "none while it waits");
    r.tg.say({ from: "Dimas", text: "Hi" });
    await until(() => r.sent().length === 4, "nobody else waits for it");
    await until(() => r.sent().length === 5, "then one goes");
    await quiet();
    assert.deepEqual([r.asked.length, r.asked.at(-1)!.open], [5, 6], "for all six at once");
  } finally {
    await r.end();
  }
});
