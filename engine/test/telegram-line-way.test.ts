/*
  What a review of the screens asked of the Telegram line: a separate bot, where the person has no chat with the customer to answer in;
  messages from before the owner is known; words that are taken back; until when a reply can go; and the bot's record, whose events never
  go back in time. Against the stand-in in telegram-fake.ts.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bot, Customer, TelegramSetup } from "../../contracts/src/index.ts";
import { type KeptChat, without } from "../src/telegram/customers.ts";
import { codeOf, fakeToken, filesIn, plain, rig, type Rig, tick, until } from "./telegram-line-rig.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const quiet = () => tick(250);
type Button = { text: string; callback_data: string };
const buttons = (m: { reply_markup?: any }): Button[] => (m.reply_markup?.inline_keyboard ?? []).flat();
const about = (r: Rig, name: string) => r.phone().filter((m) => m.text?.startsWith(`${name}\n`));
const kept = (r: Rig, id: string, who: string, way = "b"): KeptChat => r.t["kept"].get(id)!.get(`${way}${r.tg.person(who).id}`)!;
const onPhone = (r: Rig, id: string, who: string, way = "b") => until(() => about(r, who).length > 0 && Boolean(kept(r, id, who, way).ask?.phone), `${who} on the phone`);
const rows = (r: Rig, id: string) => r.call<Customer[]>("telegram.customers", { botId: id });
/** A time goes by, at Telegram and here alike. */
const later = (r: Rig, ms: number) => {
  r.tg.clock.ahead = ms;
  r.t.now = () => Date.now() + ms;
  r.t.count = () => performance.now() + ms;
};

test("At a separate bot the third button leaves a customer unanswered, here and on the phone, and Undo brings the same card back as it was", async () => {
  const r = await rig();
  try {
    const b = await r.connected({ way: "bot" });
    r.tg.say({ from: "Rina", way: "bot", text: "Hi" });
    const a = await r.card(b.id);
    assert.deepEqual([a.way, typeof a.wroteAt], ["bot", "number"]);
    await onPhone(r, b.id, "Rina");
    assert.deepEqual(buttons(about(r, "Rina")[0]).map((x) => x.text), ["Send", "Edit", "Don’t answer"]);
    await assert.rejects(r.press(b.id, a, { do: "undo" as never }), /That one is over/);
    r.tg.press({ button: "Don’t answer" });
    const m = await r.card(b.id, (x) => x.state === "mine");
    await until(() => about(r, "Rina")[0].text!.endsWith("\n\nNot answered") && !buttons(about(r, "Rina")[0]).length, "said there");
    await until(() => !r.bot(b.id).customersWait, "nobody waits");
    await r.press(b.id, m, { do: "undo" as never });
    const n = await r.card(b.id, (x) => x.state === "waiting");
    assert.deepEqual([n.ask, n.v, n.draft, n.said, r.cards(b.id).length, r.asked.length], [a.ask, m.v + 1, a.draft, a.said, 1, 1], "the same card and words, with nothing written anew");
    await until(() => buttons(about(r, "Rina")[0]).length === 3, "and its buttons");
    await until(() => r.bot(b.id).customersWait?.name === "Rina", "she waits again");
    await assert.rejects(r.press(b.id, m), /They wrote again/, "a press from before is an old one");
    await r.press(b.id, n);
    await r.card(b.id, (x) => x.state === "sent");
    assert.equal(r.sent().length, 1);
    // A send nobody knows of is that again; and with something newer there is nothing to bring back.
    r.tg.say({ from: "Dimas", way: "bot", text: "Hi" });
    const d = await r.card(b.id, (x) => x.name === "Dimas" && x.state === "waiting");
    r.tg.fault({ method: "sendMessage", to: "customer", status: 500, times: 1 });
    await r.press(b.id, d);
    await r.card(b.id, (x) => x.state === "unsure");
    assert.equal((await rows(r, b.id)).find((x) => x.name === "Dimas")!.waits, "look", "the list says it may not have arrived");
    await onPhone(r, b.id, "Dimas");
    await until(() => about(r, "Dimas")[0].text!.endsWith("If you send it again, in Liner Code, they may get it twice."), "there is no chat to look in");
    await r.press(b.id, d, { do: "mine" });
    const e = await r.card(b.id, (x) => x.state === "mine");
    await r.press(b.id, e, { do: "undo" as never });
    const u = await r.card(b.id, (x) => x.state === "unsure");
    assert.equal(u.sent?.text, d.draft);
    await r.press(b.id, u, { do: "mine" });
    const f = await r.card(b.id, (x) => x.state === "mine");
    r.tg.say({ from: "Dimas", way: "bot", text: "Hello?" });
    await r.card(b.id, (x) => x.state === "waiting" && x.said === "Hello?");
    await assert.rejects(r.press(b.id, f, { do: "undo" as never }), /They wrote again/);
    // Also before there is a card for what they wrote since.
    const g = r.cards(b.id).at(-1)!;
    await r.press(b.id, g, { do: "mine" });
    const h = await r.card(b.id, (x) => x.state === "mine");
    r.t.pauseMs = 1000;
    r.tg.say({ from: "Dimas", way: "bot", text: "Anyone?" });
    await until(() => kept(r, b.id, "Dimas").open.length === 1, "it came in");
    await assert.rejects(r.press(b.id, h, { do: "undo" as never }), /They wrote again/);
    r.t.pauseMs = 40;
    await assert.rejects(r.call("telegram.mine", { botId: b.id, customer: d.customer, mine: true }), /nobody would answer them/);
  } finally {
    await r.end();
  }
});

test("On the person's own account the button and the words are as before, and there is nothing to undo", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "Hi" });
    const a = await r.card(b.id);
    await onPhone(r, b.id, "Rina", "a");
    assert.deepEqual([a.way, buttons(about(r, "Rina")[0]).map((x) => x.text)], ["account", ["Send", "Edit", "I’ll answer"]]);
    await r.press(b.id, a, { do: "mine" });
    const m = await r.card(b.id, (x) => x.state === "mine");
    await until(() => about(r, "Rina")[0].text!.endsWith("Rina is yours"), "said");
    await assert.rejects(r.press(b.id, m, { do: "undo" as never }), /you answer that one in Telegram/);
  } finally {
    await r.end();
  }
});

test("What a customer sends the bot that isn't words goes on to the owner's chat just ahead of the question about it, and only there", async () => {
  const r = await rig({ draft: () => ({ topic: "plain", why: "media", tokens: 1 }) });
  try {
    const b = await r.connected({ way: "bot" });
    r.t.pauseMs = 200;
    r.tg.say({ from: "Rina", way: "bot", media: "photo", text: "is this one blue?" });
    r.tg.say({ from: "Rina", way: "bot", media: "voice" });
    r.t.pauseMs = 40;
    await onPhone(r, b.id, "Rina");
    const phone = r.phone().slice(1);
    assert.deepEqual(phone.map((m) => ["photo", "voice", "text"].find((k) => k in m)), ["photo", "voice", "text"]);
    assert.ok(phone[2].text!.includes("They sent a photo and a voice message: look above. I can’t see them. What should I tell Rina?"));
    const calls = r.tg.of("forwardMessage").map((c) => c.params);
    assert.deepEqual(calls.map((p) => [p.chat_id, p.from_chat_id]), [[r.tg.owner.id, r.tg.person("Rina").id], [r.tg.owner.id, r.tg.person("Rina").id]]);
    await r.card(b.id, (x) => x.passedOn === true, "the card says where it is");
    assert.equal(r.cards(b.id)[0].v, 1);
    r.again();
    await quiet();
    assert.equal(r.tg.of("forwardMessage").length, 2, "once each, whatever starts anew");
    // One that joins a card that is there already goes on alone.
    await r.call("bots.update", { id: b.id, paused: true });
    r.tg.say({ from: "Mira", way: "bot", media: "photo" });
    await onPhone(r, b.id, "Mira");
    r.tg.say({ from: "Mira", way: "bot", media: "voice" });
    await r.card(b.id, (x) => x.name === "Mira" && x.media?.length === 2 && x.passedOn === true);
    assert.equal(r.tg.of("forwardMessage").length, 4);
    await r.call("bots.update", { id: b.id, paused: false });
    await r.card(b.id, (x) => x.name === "Mira" && x.held === undefined);
    r.tg.calls.length = 0;
    // Refused by Telegram, or with the phone switched off, it is nowhere, and nothing says it is.
    r.tg.fault({ method: "forwardMessage", status: 400, times: 1 });
    r.tg.say({ from: "Dimas", way: "bot", media: "photo" });
    await onPhone(r, b.id, "Dimas");
    assert.ok(about(r, "Dimas")[0].text!.includes("They sent a photo, which I can’t see."));
    assert.equal(r.cards(b.id).find((x) => x.name === "Dimas")!.passedOn, undefined);
    await r.call("telegram.update", { botId: b.id, phone: false });
    r.tg.say({ from: "Ayu", way: "bot", media: "photo" });
    await r.card(b.id, (x) => x.name === "Ayu");
    await quiet();
    assert.equal(r.tg.of("forwardMessage").length, 1);
    // On the person's own account it is before them already.
    const w = await r.connected({ name: "Wren", n: 2 });
    r.tg.say({ from: "Rina", media: "photo", bot: 2 });
    await r.card(w.id);
    await quiet();
    assert.equal(r.tg.of("forwardMessage").length, 1);
  } finally {
    await r.end();
  }
});

test("What customers wrote before the owner pressed Start stays at Telegram, is kept nowhere here, and comes in once they have", async () => {
  for (const way of ["bot", "account"] as const) {
    const r = await rig();
    try {
      const b = await r.make();
      const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way, token: fakeToken(1) });
      if (way === "account") r.tg.connect();
      r.tg.say({ from: "Rina", way, text: "Early words" });
      // The owner tried it out before they had the link.
      r.tg.say({ from: "owner", way: "bot", text: "hello?" });
      const from = r.tg.of("getUpdates").length;
      await until(() => r.tg.of("getUpdates").length > from + 3, "asked again and again");
      assert.ok(r.tg.shops[0].updates.some((u) => JSON.stringify(u).includes("Early words")), "still there");
      assert.ok(!filesIn(r.home).some((f) => f.text.includes("Early words")) && !JSON.stringify(r.events).includes("Early words"));
      assert.equal(r.bot(b.id).telegram?.trouble, undefined);
      // Also over a restart.
      r.again();
      r.tg.start({ code: codeOf(await r.call<TelegramSetup>("telegram.look", { botId: b.id })) });
      assert.ok(codeOf(s));
      const a = await r.card(b.id);
      assert.deepEqual([a.name, a.said, r.cards(b.id).length], ["Rina", "Early words", 1], way);
      await quiet();
      assert.equal(r.phone().filter((m) => /only send what you write/.test(m.text!)).length, 0, "the owner isn't told off for what they wrote before");
      assert.equal(r.phone().filter((m) => /I know you now/.test(m.text!)).length, 1);
    } finally {
      await r.end();
    }
  }
});

test("While nobody can press Start, as their link ran out, what waits is asked for seldom, and a new link has it asked for at once", async () => {
  const r = await rig();
  try {
    const b = await r.make();
    await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "bot", token: fakeToken(1) });
    r.tg.say({ from: "Rina", way: "bot", text: "Early words" });
    const count = async (ms: number) => {
      const from = r.tg.of("getUpdates").length;
      await tick(ms);
      return r.tg.of("getUpdates").length - from;
    };
    await until(() => r.tg.of("getUpdates").length > 4, "asked for again and again");
    r.t["lines"].get(b.id)!.poll!["pace"].taken = 60_000;
    r.t.now = () => Date.now() + 31 * 60_000;
    await tick(100);
    assert.equal(await count(400), 0);
    const s = await r.call<TelegramSetup>("telegram.look", { botId: b.id });
    r.tg.start({ code: codeOf(s) });
    await r.card(b.id, (x) => x.said === "Early words");
  } finally {
    await r.end();
  }
});

test("Where more wait before the owner's Start than Telegram shows at once, the newest hundred that could be a customer's are kept, and what is written in a group takes no room", async () => {
  const r = await rig();
  try {
    const b = await r.make();
    const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "bot", token: fakeToken(1) });
    const group = (n: number) => {
      for (let i = 0; i < n; i++) r.tg.push({ message: { message_id: 5000 + i, date: Math.floor(Date.now() / 1000), chat: { id: -100500, type: "supergroup", title: "Mums" }, from: { id: 900000 + i, is_bot: false, first_name: "X" }, text: "chat" } });
    };
    r.tg.say({ from: "Dimas", way: "bot", text: "I want to order" });
    group(110);
    r.tg.say({ from: "Rina", way: "bot", text: "early 0" });
    await until(() => r.tg.shops[0].updates.length === 1, "the group is let go, and Rina's stays there");
    assert.deepEqual([r.t["chatsOf"](b.id).ids(), r.t["lines"].get(b.id)!.held.length], [[], 1], "kept nowhere on the disk");
    // The first of those that could be a customer's go once there are more than a hundred of them, and no sooner.
    for (let i = 1; i < 180; i++) r.tg.say({ from: "Rina", way: "bot", text: `early ${i}` });
    await until(() => r.tg.shops[0].updates.length < 100 && r.t["lines"].get(b.id)!.held.length === 100, "all that fits is held");
    r.tg.start({ code: codeOf(s) });
    await until(() => r.bot(b.id).telegram?.owner === "Sari", "the owner is known");
    const a = await r.card(b.id);
    const said = kept(r, b.id, "Rina").lines.map((l) => l.text);
    assert.deepEqual([a.said.endsWith("early 179"), said.at(0), said.length], [true, `early ${180 - said.length}`, said.length]);
    assert.ok(said.length >= 150, `${said.length}`);
    assert.equal(new Set(said).size, said.length, "each once");
    assert.ok(!r.cards(b.id).some((x) => x.said.includes("chat")));
  } finally {
    await r.end();
  }
});

test("Words a customer took back leave every card, the phone and the log; with some left a reply is written for those, with none the card says so and nothing can be sent", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "PRIVATE first" });
    await r.card(b.id);
    r.tg.say({ from: "Rina", text: "Are you open?" });
    await r.card(b.id, (x) => x.state === "waiting" && x.said === "PRIVATE first\nAre you open?");
    await onPhone(r, b.id, "Rina", "a");
    const first = kept(r, b.id, "Rina", "a").lines[0].mid;
    r.tg.remove({ from: "Rina", message: first });
    const left = await r.card(b.id, (x) => x.state === "waiting" && x.said === "Are you open?");
    assert.equal(left.draft, "Reply to: Are you open?");
    await until(() => !r.phone().some((m) => m.text!.includes("PRIVATE")), "off the phone, from the older message too");
    r.store.flush();
    assert.deepEqual(filesIn(r.home).filter((f) => f.text.includes("PRIVATE")).map((f) => f.path), []);
    // Nothing is left.
    r.tg.remove({ from: "Rina" });
    const t = await r.card(b.id, (x) => x.tookBack === true);
    assert.deepEqual([t.ask, t.v, t.said, t.draft, t.state], [left.ask, left.v + 1, "", undefined, "waiting"]);
    for (const p of [{ text: "Yes!" }, { do: "again" as const }]) await assert.rejects(r.press(b.id, t, p), /took back what they wrote, so there is nothing to answer/);
    await until(() => about(r, "Rina").at(-1)!.text === "Rina\n\nThey took back what they wrote." && !buttons(about(r, "Rina").at(-1)!).length, "and on the phone");
    await until(() => !r.bot(b.id).customersWait, "nobody waits");
    assert.deepEqual((({ waits, last }) => [waits, last.text])((await rows(r, b.id))[0]), [undefined, ""]);
    await until(() => !r.bot(b.id).customersOpen, "nor is anything left open");
    await r.press(b.id, t, { do: "mine" });
    await r.card(b.id, (x) => x.state === "mine");
    r.tg.say({ from: "Rina", text: "Hi again" });
    await r.card(b.id, (x) => x.state === "waiting" && x.said === "Hi again");
    assert.deepEqual(r.sent(), []);
  } finally {
    await r.end();
  }
});

test("A message goes off a card as it stood there: whole, in the middle, or by its end where it was too long", () => {
  assert.equal(without("One\nTwo\nThree", "Two"), "One\nThree");
  assert.equal(without("One\nTwo", "One"), "Two");
  assert.equal(without("One", "One"), "");
  assert.equal(without("One more\nOne", "One"), "One more");
  assert.equal(without("a\nb\nc", "a\nb"), "c");
  assert.equal(without("…\nOne", "One"), "");
  assert.equal(without("…\n…tail of it", "a very long tail of it"), "");
  assert.equal(without("One", ""), "One");
  assert.equal(without("$& One", "$&"), "$& One");
});

test("In the last three hours the phone says until when Telegram takes a reply, on the account alone", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "Hi" });
    const a = await r.card(b.id);
    await onPhone(r, b.id, "Rina", "a");
    assert.ok(!about(r, "Rina")[0].text!.includes("takes a reply until"));
    later(r, 20 * HOUR);
    r.t["look30"]();
    await quiet();
    assert.ok(!about(r, "Rina")[0].text!.includes("takes a reply until"));
    later(r, 21 * HOUR + 60_000);
    r.t["look30"]();
    const at = new Date(a.until);
    const said = `Telegram takes a reply until ${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}.`;
    await until(() => about(r, "Rina")[0].text!.endsWith(said) && buttons(about(r, "Rina")[0]).length === 3, "it says so");
    // One that comes in that late says it from the start.
    r.tg.say({ from: "Dimas", text: "Hi", ago: 22 * 3600 });
    await onPhone(r, b.id, "Dimas", "a");
    assert.match(about(r, "Dimas")[0].text!, /Telegram takes a reply until \d\d:\d\d\.$/);
    const w = await r.connected({ name: "Wren", n: 2, way: "bot" });
    r.tg.say({ from: "Rina", way: "bot", text: "Hi", ago: 22 * 3600, bot: 2 });
    await until(() => r.phone(2).some((m) => m.text!.startsWith("Rina\n")), "on the phone");
    assert.ok(!r.phone(2).some((m) => /takes a reply until/.test(m.text!)) && w.id);
  } finally {
    await r.end();
  }
});

test("The row can say what stands: a customer nobody answered, and one whose time ran out, for a day and no longer", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    await r.call("telegram.update", { botId: b.id, answers: false });
    r.tg.say({ from: "Rina", text: "Hi" });
    await until(() => r.bot(b.id).customersOpen === true, "nobody answers her");
    r.tg.say({ from: "owner", to: "Rina", text: "Hi Rina" });
    await until(() => !r.bot(b.id).customersOpen, "answered");
    await r.call("telegram.update", { botId: b.id, answers: true });
    r.tg.say({ from: "Hana", text: "Do you ship?" });
    await r.card(b.id, (x) => x.name === "Hana" && x.state === "waiting");
    await until(() => r.bot(b.id).customersWait?.name === "Hana" && !r.bot(b.id).customersOpen, "a card waits for her");
    later(r, DAY + 60_000);
    r.t["look30"]();
    await until(() => r.bot(b.id).customersLate === "Hana" && !r.bot(b.id).customersWait, "in vain");
    assert.equal(r.bot(b.id).customersOpen, undefined);
    r.tg.say({ from: "owner", to: "Hana", text: "Sorry! Yes, we do." });
    await until(() => !r.bot(b.id).customersLate, "something was said since");
    r.tg.say({ from: "Ayu", text: "Do you ship?", ago: 90_000 });
    await until(() => r.bot(b.id).customersLate === "Ayu", "in vain too");
    later(r, 2 * DAY + 60_000);
    r.t["look30"]();
    await until(() => !r.bot(b.id).customersLate, "that was yesterday");
  } finally {
    await r.end();
  }
});

test("No event carries an older record of a bot than one before it, whoever listens last", async () => {
  const r = await rig();
  try {
    const seen: string[] = [];
    const listen = () =>
      r.store.on((e) => {
        if (e.type !== "bot" || r.store.bots.find((b) => b.id === e.bot.id) === e.bot) return;
        const now = r.store.bots.find((b) => b.id === e.bot.id) as Bot | undefined;
        seen.push(`${JSON.stringify(e.bot.customersWait)} while it is ${JSON.stringify(now?.customersWait)}, ${e.bot.telegram?.way}/${now?.telegram?.way}`);
      });
    listen();
    const b = await r.connected({ way: "bot" });
    r.tg.say({ from: "Santi", way: "bot", text: "How long is shipping?" });
    await r.card(b.id);
    await until(() => r.bot(b.id).customersWait?.name === "Santi", "she waits");
    await r.call("telegram.connect", { botId: b.id, way: "account" });
    await until(() => !r.bot(b.id).customersWait, "not that way");
    await r.call("telegram.connect", { botId: b.id, way: "bot" });
    await r.call("bots.update", { id: b.id, paused: true });
    await r.call("bots.update", { id: b.id, paused: false });
    await r.call("bots.pauseAll", { on: true });
    await r.call("bots.pauseAll", { on: false });
    r.box.draft = () => new Promise(() => {});
    r.tg.say({ from: "Rina", way: "bot", text: "Hi" });
    await until(() => r.asked.length > 1, "being written");
    await r.call("telegram.update", { botId: b.id, answers: false });
    await r.call("telegram.update", { botId: b.id, answers: true });
    await quiet();
    await r.call("telegram.disconnect", { botId: b.id, chats: "keep" });
    await quiet();
    assert.deepEqual(seen, []);
  } finally {
    await r.end();
  }
});

test("Paused in the very moment a reply comes back, it doesn't go: the pause is looked at, not what was known of it", async () => {
  const r = await rig();
  try {
    const b = await r.connected({ way: "bot" });
    await r.call("telegram.update", { botId: b.id, mode: "self" });
    let go!: () => void;
    r.box.draft = () => new Promise((ok) => (go = () => ok(plain("Too late"))));
    r.tg.say({ from: "Rina", way: "bot", text: "Hi" });
    await until(() => Boolean(go), "being written");
    // Both in one step, before anybody else has a turn.
    go();
    r.store.putBot({ ...r.bot(b.id), paused: true });
    await quiet();
    assert.deepEqual(r.sent(), []);
  } finally {
    await r.end();
  }
});

test("Only private chats are answered, on the owner's account and at a separate bot: what stands in a group or a channel, or is changed there, is kept nowhere, shown to no model and gets no reply", async () => {
  for (const way of ["account", "bot"] as const) {
    const r = await rig();
    try {
      const b = await r.connected({ way });
      const conn = way === "account" ? { business_connection_id: r.tg.shops[0].connections[0].id } : {};
      const [fresh, edited] = way === "account" ? ["business_message", "edited_business_message"] : ["message", "edited_message"];
      const mum = { id: 900001, is_bot: false, first_name: "Mum" };
      // The last has the number of the person who writes, as a private chat does: what a chat is, Telegram says by its type.
      const chats = [{ id: -100500, type: "supergroup", title: "Mums" }, { id: -500, type: "group", title: "Family" }, { id: -100700, type: "channel", title: "News" }, { id: mum.id, type: "group", title: "Odd" }];
      chats.forEach((chat, i) => {
        const m = { message_id: 7000 + i, date: Math.floor(Date.now() / 1000), chat, from: mum, text: `ELSEWHERE ${i}`, ...conn };
        r.tg.push({ [fresh]: m });
        r.tg.push({ [edited]: { ...m, edit_date: m.date + 1, text: `ELSEWHERE ${i} anew` } });
      });
      r.tg.push({ channel_post: { message_id: 7100, date: Math.floor(Date.now() / 1000), chat: chats[2], text: "ELSEWHERE post" } });
      r.tg.say({ from: "Rina", way, text: "Is it ready?" });
      const a = await r.card(b.id, (x) => x.name === "Rina");
      await quiet();
      assert.deepEqual([r.cards(b.id).map((x) => x.name), r.asked.length], [["Rina"], 1], `${way}: only the private chat has a reply written`);
      assert.deepEqual(r.t["chatsOf"](b.id).ids(), [`${way === "account" ? "a" : "b"}${r.tg.person("Rina").id}`], `${way}: and only it is kept`);
      assert.deepEqual(filesIn(r.home).filter((f) => f.text.includes("ELSEWHERE")).map((f) => f.path), []);
      assert.ok(!JSON.stringify(r.asked).includes("ELSEWHERE"));
      await r.press(b.id, a);
      await r.card(b.id, (x) => x.state === "sent");
      assert.deepEqual(r.sent().map((m) => m.to), [r.tg.person("Rina").id]);
    } finally {
      await r.end();
    }
  }
});
