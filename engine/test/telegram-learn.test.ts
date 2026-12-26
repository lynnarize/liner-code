/*
  "Add new knowledge?" (engine/src/telegram/telegram.ts offer and taught): what the person told a customer that the bot didn't know is
  offered to its knowledge, on a card they can change first. Nothing is kept before they say so, nothing of one customer's reaches the
  next, and a reply that says nothing new asks nothing. Against the stand-in in telegram-fake.ts, with the bot's real knowledge.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { botAnswers, putAnswer } from "../src/telegram/knowledge.ts";
import type { Drafted } from "../src/telegram/types.ts";
import { plain, rig, type Rig, tick, until } from "./telegram-line-rig.ts";

const quiet = () => tick(250);
const unknown = (question?: string): Drafted => ({ topic: "plain", why: "unknown", ...(question ? { question } : {}), tokens: 1 });
/** The real keeping of answers in place of the rig's stand-in, on the engine that runs now. */
const keeps = (r: Rig) => void (r.bots.writer.saveAnswer = (id, p) => ({ ...putAnswer(r.home, id, p), knowledge: { files: [], answers: [] } }));
async function real(draft: () => Drafted, body: (r: Rig, id: string) => Promise<void>, way: "account" | "bot" = "account") {
  const r = await rig({ draft });
  try {
    keeps(r);
    const b = await r.connected({ way });
    await body(r, b.id);
  } finally {
    await r.end();
  }
}
const kept = (r: Rig, id: string) => botAnswers(r.home, id).map((x) => [x.q, x.a]);
const newest = (r: Rig, id: string) => r.cards(id).at(-1)!;

test("An answer to what it didn't know is offered as it would be kept, is added in the person's own words after Edit, and is asked about once", () =>
  real(() => unknown("How do I download the app?"), async (r, id) => {
    r.tg.say({ from: "Kevin", text: "Bagaimana caranya download aplikasi" });
    await r.press(id, await r.card(id), { text: "Halo Kevin, lewat Play Store ya" });
    const a = await r.card(id, (x) => x.state === "sent");
    assert.deepEqual([a.learn, kept(r, id)], [{ q: "How do I download the app?", a: "Lewat Play Store ya" }, []], "the greeting with the name is off, and nothing is kept yet");
    // It is there after a restart too.
    r.crash();
    r.again();
    keeps(r);
    assert.deepEqual(newest(r, id).learn, a.learn);
    await assert.rejects(r.learn(id, a, { a: " " }), /Write the answer to it/);
    await assert.rejects(r.learn(id, a, { a: "Lewat Play Store ya Kevin" }), /Their name is in it/);
    await assert.rejects(r.learn(id, a, { q: "Download buat Kevin?" }), /Their name is in it/);
    assert.ok(newest(r, id).learn, "refused, it stays to be put right");
    await r.learn(id, a, { q: "Kevin, cara download aplikasi?", a: "Cari di Play Store, lalu tekan Install." });
    const done = newest(r, id);
    assert.deepEqual([kept(r, id), done.learn, done.kept], [[["Cara download aplikasi?", "Cari di Play Store, lalu tekan Install."]], undefined, botAnswers(r.home, id)[0].id]);
    await r.learn(id, a);
    assert.equal(kept(r, id).length, 1, "pressed again, in another window, it does nothing");
  }));

test("Not now adds nothing and is the end of it", () =>
  real(() => unknown("Can I pick it up?"), async (r, id) => {
    r.tg.say({ from: "Rina", text: "Can I pick it up?" });
    await r.press(id, await r.card(id), { text: "Yes, after five." });
    const a = await r.card(id, (x) => x.state === "sent" && Boolean(x.learn));
    await r.learn(id, a, { do: "skip" });
    assert.deepEqual([kept(r, id), newest(r, id).learn, newest(r, id).kept], [[], undefined, undefined]);
    r.tg.say({ from: "owner", to: "Rina", text: "At Jl. Mawar No. 5, by the way" });
    await quiet();
    assert.equal(newest(r, id).learn, undefined, "nor is it asked again for the same ask");
  }));

test("What is this customer's own, or passes with the day, is offered with the reason it has to be changed first, and isn't added as it is", async () => {
  for (const [said, text, check, why] of [
    ["Can I pick it up?", "Sure, tell them Rina sent you", "name", /name is in it/],
    ["Kirim ke Jl. Mawar No. 5 bisa?", "Bisa, kurir ke Jl. Mawar No. 5", "theirs", /own order, number or address/],
    ["When is it back?", "Tomorrow!", "day", /day like tomorrow/],
  ] as const)
    await real(() => unknown("When or where?"), async (r, id) => {
      r.tg.say({ from: "Rina", text: said });
      await r.press(id, await r.card(id), { text });
      const a = await r.card(id, (x) => x.state === "sent");
      assert.deepEqual(a.learn, { q: "When or where?", a: text, check });
      await assert.rejects(r.learn(id, a), why);
      assert.deepEqual(kept(r, id), []);
    });
});

test("A reply you changed or sent is offered only where it says something its knowledge doesn't have, under what the customer asked", () =>
  real(() => plain("Hello there"), async (r, id) => {
    putAnswer(r.home, id, { q: "What does shipping cost?", a: "Rp 12.000 with JNE" });
    r.tg.say({ from: "Rina", text: "How much is shipping?" });
    await r.press(id, await r.card(id), { text: "It is Rp 12.000 with JNE" });
    assert.equal((await r.card(id, (x) => x.state === "sent")).learn, undefined, "it knew that");
    r.tg.say({ from: "Dimas", text: "How much is the blue one?" });
    await r.press(id, await r.card(id, (x) => x.name === "Dimas" && x.state === "waiting"), { text: "It is Rp 85.000" });
    assert.deepEqual((await r.card(id, (x) => x.name === "Dimas" && x.state === "sent")).learn, { q: "How much is the blue one?", a: "It is Rp 85.000" });
    // With no question of the model's, what is theirs alone is nobody else's and is not asked about at all.
    r.tg.say({ from: "Ayu", text: "My number is 081234567890, call me?" });
    await r.press(id, await r.card(id, (x) => x.name === "Ayu" && x.state === "waiting"), { text: "The courier calls 081234567890 at 15.00" });
    assert.equal((await r.card(id, (x) => x.name === "Ayu" && x.state === "sent")).learn, undefined);
  }));

test("An answer you wrote in Telegram itself is offered too once it says something new, and 'one moment' before it isn't", () =>
  real(() => unknown("How do I download the app?"), async (r, id) => {
    r.tg.say({ from: "Kevin", text: "Where do I get the app?" });
    await r.press(id, await r.card(id), { do: "mine" });
    r.tg.say({ from: "owner", to: "Kevin", text: "Sebentar ya" });
    await quiet();
    assert.deepEqual([newest(r, id).state, newest(r, id).learn], ["mine", undefined]);
    r.tg.say({ from: "owner", to: "Kevin", text: "It is at toko-senja.com/app" });
    const a = await r.card(id, (x) => Boolean(x.learn));
    assert.deepEqual([a.state, a.learn], ["mine", { q: "How do I download the app?", a: "It is at toko-senja.com/app" }]);
    await r.learn(id, a);
    assert.deepEqual([kept(r, id), newest(r, id).state], [[["How do I download the app?", "It is at toko-senja.com/app"]], "mine"]);
  }));

test("What went by itself is never offered, and an offer under a customer's own words goes when they take those back", () =>
  real(() => plain("It is Rp 85.000"), async (r, id) => {
    const m = r.tg.say({ from: "Rina", text: "How much is the blue one?" });
    await r.press(id, await r.card(id));
    assert.equal((await r.card(id, (x) => x.state === "sent")).learn?.q, "How much is the blue one?");
    r.tg.remove({ from: "Rina", message: m.message_id });
    await until(() => newest(r, id).said === "", "taken back");
    assert.equal(newest(r, id).learn, undefined);
    await r.call("telegram.update", { botId: id, mode: "self" });
    const n = r.sent().length;
    r.tg.say({ from: "Dimas", text: "And the red one?" });
    await until(() => r.sent().length === n + 1, "it went by itself");
    await quiet();
    assert.ok(!r.cards(id).some((x) => x.name === "Dimas" && x.learn));
  }));
