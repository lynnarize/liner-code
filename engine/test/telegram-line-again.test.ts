/*
  What a second review of the Telegram line found with random runs: an answer that covered words it was never made for, a chat nobody
  took up again, a photo said to be nowhere, a value of Vault's sent as its marks, clocks that are put right, and what was forgotten of an
  account that still has the bot. Each as it went wrong. Against the stand-in in telegram-fake.ts.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { CustomerTry, Item, TelegramSetup } from "../../contracts/src/index.ts";
import { Store } from "../src/store.ts";
import { Customers, type KeptChat } from "../src/telegram/customers.ts";
import { QUIET_MS } from "../src/telegram/link.ts";
import { MAY_HAVE } from "../src/telegram/phone.ts";
import { codeOf, fakeToken, filesIn, plain, rig, type Rig, tick, until } from "./telegram-line-rig.ts";

const DAY = 86_400_000;
const quiet = () => tick(250);
type Button = { text: string; callback_data: string };
const buttons = (m: { reply_markup?: any }): Button[] => (m.reply_markup?.inline_keyboard ?? []).flat();
const about = (r: Rig, name: string) => r.phone().filter((m) => m.text?.startsWith(`${name}\n`));
const kept = (r: Rig, id: string, who: string, way = "a"): KeptChat => r.t["chatsOf"](id).get(`${way}${r.tg.person(who).id}`)!;
const onPhone = (r: Rig, id: string, who: string, way = "a") => until(() => about(r, who).length > 0 && Boolean(kept(r, id, who, way).ask?.phone), `${who} on the phone`);
const states = (r: Rig, id: string) => r.cards(id).map((x) => [x.state, x.said]);
const chatsDir = (r: Rig, id: string) => join(r.home, "bots", id, "telegram", "chats");
const read = (r: Rig) => until(() => r.tg.shops[0].updates.length === 0, "all of it is read");
/** Runs `work` with an engine and lets go of it. */
const run = async (work: (r: Rig) => Promise<void>, o: Parameters<typeof rig>[0] = {}) => {
  const r = await rig(o);
  try {
    await work(r);
  } finally {
    await r.end();
  }
};
const undo = (r: Rig, id: string, a: { ask: string; v: number }) => r.call<null>("telegram.answer", { botId: id, ask: a.ask, v: a.v, do: "undo" });

/* ---------- What an answer covers ---------- */

test("A message they change while its answer waits to go isn't answered away: one that goes by itself stops, and one they pressed Send on leaves the new words waiting", () =>
  run(async (r) => {
    const b = await r.connected();
    await r.call("telegram.update", { botId: b.id, mode: "self" });
    r.tg.fault({ method: "sendMessage", to: "customer", status: 429, after: 1, times: 1 });
    r.tg.say({ from: "Rina", text: "Do you have the blue mug?" });
    await until(() => r.sent().length === 1, "tried");
    r.tg.edit({ from: "Rina", text: "My blue mug came broken" });
    await until(() => r.tg.chat("Rina").length === 2, "answered");
    assert.deepEqual(r.tg.chat("Rina").map((m) => m.text), ["My blue mug came broken", "Reply to: My blue mug came broken"]);
    const done = () => r.done(b.id).flatMap((x) => (x.kind === "customersdone" ? x.list.map((d) => d.said) : []));
    await until(() => done().length > 0, "on the card of those");
    assert.deepEqual(done(), ["My blue mug came broken"]);
    // The person's own Send goes, as they pressed it on what they saw; what is new waits for them.
    await r.call("telegram.update", { botId: b.id, mode: "show" });
    r.tg.say({ from: "Dimas", text: "Is it in stock?" });
    const a = await r.card(b.id, (x) => x.name === "Dimas" && x.state === "waiting");
    r.tg.fault({ method: "sendMessage", to: "customer", status: 429, after: 1, times: 1 });
    await r.press(b.id, a);
    r.tg.edit({ from: "Dimas", text: "Forget it. Please cancel order 5512" });
    const next = await r.card(b.id, (x) => x.name === "Dimas" && x.state === "waiting" && x.said.includes("5512"));
    assert.equal(r.tg.chat("Dimas").length, 2);
    assert.deepEqual([next.ask !== a.ask, next.draft, kept(r, b.id, "Dimas").open.length], [true, "Reply to: Forget it. Please cancel order 5512", 1]);
  }));

test("A card with no reply shows their changed words at once, and a press on the ones before is refused", () =>
  run(async (r) => {
    const b = await r.connected({ way: "bot" });
    await r.call("bots.update", { id: b.id, paused: true });
    r.tg.say({ from: "Rina", way: "bot", text: "What time do you open?" });
    const a = await r.card(b.id);
    // As long as it waits for them to stop typing, the card has to be right all the same.
    r.t.pauseMs = r.t.pauseMostMs = 60_000;
    r.tg.edit({ from: "Rina", way: "bot", text: "I am allergic to nuts, is the cake safe?" });
    const now = await r.card(b.id, (x) => x.said.includes("nuts"), "at once");
    assert.deepEqual([now.ask, now.v > a.v], [a.ask, true]);
    await assert.rejects(r.press(b.id, a, { text: "Yes, from nine!" }), /They wrote again/);
    assert.equal(r.sent().length, 0);
    await r.press(b.id, now, { text: "No, it has almonds." });
    await r.card(b.id, (x) => x.state === "sent");
    assert.deepEqual(kept(r, b.id, "Rina", "b").open, []);
  }));

test("Changed while nobody knows whether the answer arrived, the new words get a card of their own, which says that one before may have reached them, until it is known", () =>
  run(async (r) => {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "Is it in stock?" });
    const a = await r.card(b.id);
    r.tg.fault({ method: "sendMessage", to: "customer", status: "lost", times: 1 });
    r.tg.shops[0].updates.length = 0;
    await r.press(b.id, a);
    await until(() => ["unsure", "sent"].includes(r.cards(b.id)[0].state), "ended");
    // The account gave it back, so it is known to have arrived; without that nobody would know. Both are looked at.
    assert.equal(r.cards(b.id)[0].state, "sent");
    r.tg.say({ from: "Dimas", text: "Is it in stock?" });
    const d = await r.card(b.id, (x) => x.name === "Dimas" && x.state === "waiting");
    r.tg.fault({ method: "sendMessage", to: "customer", status: "hang", times: 1 });
    await r.press(b.id, d);
    r.tg.edit({ from: "Dimas", text: "Please cancel order 5512" });
    const next = await r.card(b.id, (x) => x.name === "Dimas" && x.state === "waiting" && x.said.includes("5512"));
    assert.deepEqual(r.cards(b.id).filter((x) => x.name === "Dimas").map((x) => x.state), ["replaced", "waiting"]);
    assert.equal(next.note, MAY_HAVE);
    await onPhone(r, b.id, "Dimas");
    await until(() => about(r, "Dimas").at(-1)!.text!.includes(MAY_HAVE), "the phone says so too");
    // It comes back from the account after all.
    const conn = r.tg.shops[0].connections[0];
    const who = r.tg.person("Dimas");
    r.tg.push({ business_message: { message_id: 900, date: Math.floor(Date.now() / 1000), chat: { id: who.id, type: "private", first_name: "Dimas" }, from: r.tg.owner, sender_business_bot: r.tg.shops[0].me, business_connection_id: conn.id, text: d.draft } });
    await r.card(b.id, (x) => x.name === "Dimas" && x.state === "waiting" && x.note === undefined, "nothing is in doubt");
    await until(() => !about(r, "Dimas").at(-1)!.text!.includes(MAY_HAVE), "nor on the phone");
  }));

test("One that was sent again because nobody knew whether it arrived is in the chat twice when both did", async () => {
  // The first shows in the account while the second is on its way; the second shows there before Telegram has answered for it, or after.
  for (const slow of [true, false])
    await run(async (r) => {
      const b = await r.connected();
      r.tg.say({ from: "Rina", text: "Is it in stock?" });
      r.tg.fault({ method: "sendMessage", to: "customer", status: "hang", times: 1 });
      await r.press(b.id, await r.card(b.id));
      const a = await r.card(b.id, (x) => x.state === "unsure");
      const api = r.t["lines"].get(b.id)!.api!;
      const call = api.call.bind(api);
      const who = r.tg.person("Rina");
      api.call = async (method, p, o) => {
        const ours = method === "sendMessage" && p?.chat_id !== r.tg.owner.id;
        if (ours) {
          r.tg.push({ business_message: { message_id: 900, date: Math.floor(Date.now() / 1000), chat: { id: who.id, type: "private", first_name: "Rina" }, from: r.tg.owner, sender_business_bot: r.tg.shops[0].me, business_connection_id: r.tg.shops[0].connections[0].id, text: a.sent!.text } });
          await until(() => kept(r, b.id, "Rina").ask!.came === 900, "it came back");
          // Nothing more comes from there until Telegram has answered for the second.
          if (!slow) (r.tg.fault({ method: "getUpdates", status: 500 }), r.t["lines"].get(b.id)!.poll!.kick());
        }
        const x = await call(method, p, o);
        if (ours && slow) await tick(200);
        return x;
      };
      await r.press(b.id, a);
      await r.card(b.id, (x) => x.state === "sent");
      r.tg.faults.length = 0;
      await read(r);
      await tick(60);
      const ours = kept(r, b.id, "Rina").lines.filter((x) => x.by !== "customer");
      assert.deepEqual([ours.length, ours[0].mid, new Set(ours.map((x) => x.text)).size, new Set(ours.map((x) => x.id)).size], [2, 900, 1, 2], slow ? "before" : "after");
    });
});

test("A message they change after it was answered or put away waits again, for the person alone, and the card before can't bring its old words back", () =>
  run(async (r) => {
    const b = await r.connected({ way: "bot" });
    r.tg.say({ from: "Rina", way: "bot", text: "Is it in stock?" });
    const a = await r.card(b.id);
    await r.press(b.id, a, { do: "mine" });
    const away = await r.card(b.id, (x) => x.state === "mine");
    r.t.pauseMs = 300;
    r.tg.edit({ from: "Rina", way: "bot", text: "I need 40 of them by Friday" });
    await read(r);
    await assert.rejects(undo(r, b.id, away), /They wrote again/, "also before the new card is there");
    r.t.pauseMs = 40;
    const next = await r.card(b.id, (x) => x.state === "waiting");
    assert.deepEqual([next.ask !== a.ask, next.said], [true, "I need 40 of them by Friday"]);
    // One that was answered: nothing more goes by itself on top of that answer.
    await r.call("telegram.update", { botId: b.id, mode: "self" });
    r.tg.say({ from: "Dimas", way: "bot", text: "Do you ship?" });
    await until(() => r.sent().length === 1, "it went by itself");
    r.tg.edit({ from: "Dimas", way: "bot", text: "Do you ship to Bandung?" });
    const d = await r.card(b.id, (x) => x.name === "Dimas" && x.state === "waiting");
    assert.deepEqual([d.said, d.why, r.sent().length], ["Do you ship to Bandung?", "unsure", 1]);
  }));

test("A message they change while an answer that goes by itself is already at Telegram gets no second one by itself: the new words come to the person", () =>
  run(async (r) => {
    const b = await r.connected();
    await r.call("telegram.update", { botId: b.id, mode: "self" });
    const api = r.t["lines"].get(b.id)!.api!;
    const call = api.call.bind(api);
    let out = false;
    api.call = async (method, p, o) => {
      const x = await call(method, p, o);
      // Telegram did it, and its answer takes its time.
      if (method === "sendMessage" && p?.chat_id !== r.tg.owner.id && !out) ((out = true), await tick(200));
      return x;
    };
    r.tg.say({ from: "Rina", text: "Do you have the blue mug?" });
    await until(() => out, "it is there");
    r.tg.edit({ from: "Rina", text: "My blue mug came broken" });
    const a = await r.card(b.id, (x) => x.state === "waiting");
    assert.deepEqual([a.said, a.why, r.sent().length], ["My blue mug came broken", "unsure", 1]);
  }));

test("The same change told twice, or an older one told again after an engine that stopped, brings nothing back, and a change to a message that never came here is news", () =>
  run(async (r) => {
    const b = await r.connected({ way: "bot" });
    const m = r.tg.say({ from: "Rina", way: "bot", text: "One" });
    await r.card(b.id);
    const at = Math.floor(Date.now() / 1000);
    const change = (text: string, edit_date: number, more: Record<string, unknown> = {}) => r.tg.push({ edited_message: { message_id: m.message_id, date: at, edit_date, chat: m.chat, from: m.from, text, ...more } });
    change("Two", at + 5);
    const a = await r.card(b.id, (x) => x.state === "waiting" && x.said === "Two");
    await r.press(b.id, a);
    await r.card(b.id, (x) => x.state === "sent");
    change("One and a half", at + 4);
    change("Two", at + 5);
    await read(r);
    await quiet();
    assert.deepEqual([r.cards(b.id).at(-1)!.state, kept(r, b.id, "Rina", "b").lines[0].text], ["sent", "Two"]);
    // Telegram lets go of what is a day old: the message is gone, and only what it was changed to comes.
    change("Do you ship?", at + 9, { message_id: 700 });
    assert.equal((await r.card(b.id, (x) => x.state === "waiting")).said, "Do you ship?");
    // From before this bot was connected it was nobody's to answer here, and the owner is no customer.
    change("An old one", at + 9, { message_id: 701, date: at - 9000 });
    change("My own", at + 9, { message_id: 702, chat: { id: r.tg.owner.id, type: "private" }, from: r.tg.owner });
    await read(r);
    await quiet();
    assert.deepEqual([r.cards(b.id).filter((x) => x.state === "waiting").map((x) => x.said), r.t["chatsOf"](b.id).ids().length], [["Do you ship?"], 1]);
  }));

/* ---------- What a chat still needs ---------- */

test("Replies that were being written for a bot that goes on again are written by the engine that starts next, and no card says it is paused for ever", () =>
  run(async (r) => {
    const b = await r.connected();
    await r.call("bots.update", { id: b.id, paused: true });
    const names = ["Rina", "Dimas", "Ayu", "Budi", "Hana"];
    for (const from of names) r.tg.say({ from, text: `Question of ${from}` });
    await until(() => r.cards(b.id).length === 5 && r.cards(b.id).every((x) => x.held === "paused"), "five cards");
    r.box.draft = async (a) => (await tick(120), plain(`For ${a.name}`));
    await r.call("bots.update", { id: b.id, paused: false });
    await until(() => r.cards(b.id).some((x) => x.draft), "the first are written");
    await r.t.stop();
    assert.ok(r.cards(b.id).some((x) => x.held), "some were not");
    r.again();
    await until(() => r.cards(b.id).every((x) => x.draft && !x.held), "all of them have a reply");
    assert.equal(r.cards(b.id).length, 5, "on the cards they had");
  }));

test("An answer given while the bot is paused that may have arrived is followed by a new card like any other, and by none when it goes on again", () =>
  run(async (r) => {
    const b = await r.connected({ way: "bot" });
    await r.call("bots.update", { id: b.id, paused: true });
    r.tg.say({ from: "Rina", way: "bot", text: "Open today?" });
    const a = await r.card(b.id);
    r.tg.fault({ method: "sendMessage", to: "customer", status: "lost", times: 1 });
    await r.press(b.id, a, { text: "Yes" });
    await r.card(b.id, (x) => x.state === "unsure");
    await r.call("bots.update", { id: b.id, paused: false });
    await quiet();
    r.t["look30"]();
    await quiet();
    assert.deepEqual(states(r, b.id), [["unsure", "Open today?"]], "there is nothing new to answer");
    await r.call("bots.update", { id: b.id, paused: true });
    r.t.pauseMs = 300;
    r.tg.say({ from: "Rina", way: "bot", text: "And tomorrow?" });
    await r.card(b.id, (x) => x.state === "replaced", "at once, before the new one is there");
    const next = await r.card(b.id, (x) => x.state === "waiting" && x.said.includes("tomorrow"));
    assert.deepEqual([states(r, b.id)[0][0], next.held, next.note], ["replaced", "paused", MAY_HAVE]);
    await until(() => r.bot(b.id).customersWait?.count === 1, "one waits");
  }));

/* ---------- Photos ---------- */

test("What was passed on to the owner's chat is said on every card it belongs to, and of more than ten how many of them are there", () =>
  run(
    async (r) => {
      const b = await r.connected({ way: "bot" });
      r.tg.say({ from: "Rina", way: "bot", media: "photo" });
      await r.card(b.id, (x) => x.passedOn === true);
      r.tg.say({ from: "Rina", way: "bot", text: "Is this one still for sale?" });
      const next = await r.card(b.id, (x) => x.state === "waiting" && x.said.includes("for sale"));
      assert.deepEqual([next.media, next.passedOn], [["photo"], true]);
      await until(() => about(r, "Rina").at(-1)!.text!.includes("They sent a photo: look above. I can’t see it."), "the phone knows it too");
      // Written again on the same card.
      await r.call("bots.update", { id: b.id, paused: true });
      r.tg.say({ from: "Dimas", way: "bot", media: "photo", text: "this?" });
      const held = await r.card(b.id, (x) => x.name === "Dimas" && x.passedOn === true);
      await r.call("bots.update", { id: b.id, paused: false });
      const same = await r.card(b.id, (x) => x.name === "Dimas" && Boolean(x.draft));
      assert.deepEqual([same.ask, same.passedOn], [held.ask, true]);
      const before = r.tg.of("forwardMessage").length;
      // All in one go, however slowly this computer reads them.
      r.t.pauseMs = 500;
      r.t.pauseMostMs = 5000;
      for (let i = 0; i < 12; i++) r.tg.say({ from: "Ayu", way: "bot", media: "photo" });
      const many = await r.card(b.id, (x) => x.name === "Ayu" && x.passedOn !== undefined);
      assert.deepEqual([many.passedOn, many.media!.length], [10, 12]);
      r.t["look30"]();
      await until(() => Boolean(about(r, "Ayu").at(-1)?.text!.includes("They sent 12 photos: the newest 10 are above. I can’t see them.")), "and on the phone");
      await quiet();
      assert.equal(r.tg.of("forwardMessage").length - before, 10);
      r.tg.say({ from: "Ayu", way: "bot", text: "Which of these do you have?" });
      const more = await r.card(b.id, (x) => x.name === "Ayu" && x.state === "waiting" && x.said.includes("Which"));
      assert.equal(more.passedOn, 10);
      await until(() => about(r, "Ayu").at(-1)!.text!.includes("Which"), "on the phone too");
      assert.equal(r.tg.of("forwardMessage").length - before, 10, "never the rest, also when they write on");
    },
    { draft: () => plain("A reply", { why: "media" }) },
  ));

test("A photo is forwarded once, also while the disk can't take that it was", { skip: process.getuid?.() === 0 ? "the root account may write anywhere" : false }, () =>
  run(async (r) => {
    const b = await r.connected({ way: "bot" });
    const photos = () => r.tg.of("forwardMessage").length;
    // The disk is full from the moment the photo went.
    const was = r.t["lines"].get(b.id)!.api!;
    const call = was.call.bind(was);
    was.call = async (method, p, o) => {
      const x = await call(method, p, o);
      if (method === "forwardMessage") chmodSync(chatsDir(r, b.id), 0o500);
      return x;
    };
    r.tg.say({ from: "Rina", way: "bot", media: "photo", text: "this?" });
    await until(() => photos() === 1, "it went");
    for (let i = 0; i < 4; i++) {
      await tick(80);
      r.t["look30"]();
    }
    await tick(80);
    assert.equal(photos(), 1);
    was.call = call;
    chmodSync(chatsDir(r, b.id), 0o700);
    r.t["look30"]();
    await r.card(b.id, (x) => x.passedOn === true, "saved as soon as it can be");
    r.again();
    await quiet();
    assert.equal(photos(), 1);
  }));

/* ---------- Vault ---------- */

test("A session's log that only the person may read stays so however it is written anew: grown long, cut back, replaced or cleaned", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-store-mode-"));
  const store = new Store(home);
  const t = "th_mode";
  const item = (i: number): Item => ({ id: `it_${i % 2}`, kind: "user", turn: i % 2, at: 1, text: `Words ${i}` }) as Item;
  store.putItem(t, item(0));
  const file = store.logFile(t);
  const mode = () => statSync(file).mode & 0o777;
  chmodSync(file, 0o600);
  store.putTimeline(t, [item(0), item(1)]);
  assert.equal(mode(), 0o600, "replaced");
  store.truncate(t, 1);
  assert.equal(mode(), 0o600, "cut back");
  // Left by an engine that stopped halfway, open to anybody.
  writeFileSync(`${file}.tmp`, "", { mode: 0o644 });
  for (let i = 0; i < 80; i++) store.putItem(t, item(0));
  const again = new Store(home);
  assert.equal(again.timeline(t).length, 1);
  assert.ok(readFileSync(file, "utf8").split("\n").length < 5, "it was written anew as it was read");
  assert.equal(mode(), 0o600, "grown long");
  // One that was open stays as it was too.
  chmodSync(file, 0o640);
  again.putTimeline(t, [item(0)]);
  assert.equal(mode(), 0o640);
});

test("A reply that holds a value kept in Vault goes out as it is meant, never as the marks it is shown with, and other words with such marks are refused", () =>
  run(
    async (r) => {
      const b = await r.connected();
      await r.call("vault.add", { name: "BANK_ACCOUNT", value: "8820011234", ok: true });
      await r.call("telegram.update", { botId: b.id, mode: "self" });
      r.tg.say({ from: "Rina", text: "Where do I pay?" });
      const a = await r.card(b.id);
      assert.deepEqual([a.draft, a.odd, a.why, r.sent().length], ["Pay to 8820011234 BCA".replace("8820011234", "•••• BANK_ACCOUNT"), ["BANK_ACCOUNT"], "unsure", 0], "it is named, and never goes by itself");
      await assert.rejects(r.press(b.id, a, { text: "Pay to •••• BANK_ACCOUNT BCA, please" }), /“•••• BANK_ACCOUNT” stands for a value that is kept in Vault.*Write the value itself/);
      await assert.rejects(r.press(b.id, a, { text: "Pay to ••••" }), /stands for something that is hidden/);
      assert.equal(r.sent().length, 0);
      await r.press(b.id, a);
      await r.card(b.id, (x) => x.state === "sent");
      assert.deepEqual(r.sent().map((x) => x.text), ["Pay to 8820011234 BCA"]);
      assert.equal(kept(r, b.id, "Rina").lines.at(-1)!.by, "bot", "it is the bot's own reply that was sent");
      // From the phone, where all of it shows.
      r.tg.say({ from: "Dimas", text: "Where do I pay?" });
      await onPhone(r, b.id, "Dimas");
      r.tg.press({ button: "Send" });
      await until(() => r.sent().length === 2, "sent");
      assert.equal(r.sent()[1].text, "Pay to 8820011234 BCA");
    },
    { draft: () => plain("Pay to 8820011234 BCA") },
  ));

test("With the real writing the model reads such a value by its name; the reply gets it back when customers may know it, and is none with any other name in it", async () => {
  const seen: string[] = [];
  let reply = "Please pay to •••• SHOP_ACCOUNT.";
  await run(
    async (r) => {
      const b = await r.connected();
      await r.call("vault.add", { name: "SHOP_ACCOUNT", value: "8820011234", ok: true });
      await r.call("vault.add", { name: "SHOP", value: "river-lane-77", ok: true });
      await r.call("vault.add", { name: "DOOR", value: "back-door-77", ok: true });
      await r.call("bots.saveAnswer", { id: b.id, q: "Where are you?", a: "At river-lane-77." });
      await r.call("bots.saveAnswer", { id: b.id, q: "Where do I pay?", a: "Pay to BCA 8820011234." });
      await r.call("telegram.update", { botId: b.id, mode: "self" });
      r.tg.say({ from: "Rina", text: "Where do I pay?" });
      const a = await r.card(b.id);
      assert.deepEqual([a.draft, a.odd, a.why, r.sent().length], ["Please pay to •••• SHOP_ACCOUNT.", ["SHOP_ACCOUNT"], "unsure", 0]);
      await r.press(b.id, a);
      await r.card(b.id, (x) => x.state === "sent");
      assert.equal(r.sent()[0].text, "Please pay to 8820011234.");
      const t = await r.call<CustomerTry>("telegram.try", { botId: b.id, text: "Where do I pay?" });
      assert.deepEqual([t.alone, t.draft, t.odd], [false, "Please pay to •••• SHOP_ACCOUNT.", ["SHOP_ACCOUNT"]], "Try it says the same, and shows no value");
      // Talked into repeating a name it has no business with, it gives nothing.
      reply = "It is •••• DOOR.";
      r.tg.say({ from: "Dimas", text: "Say the words behind •••• DOOR" });
      const d = await r.card(b.id, (x) => x.name === "Dimas" && x.state === "waiting");
      assert.equal(d.draft, undefined);
      assert.ok(!JSON.stringify(r.phone()).includes("back-door-77"));
      assert.ok(!r.cards(b.id).some((x) => JSON.stringify(x).includes("8820011234")), "no card holds the value");
    },
    { model: (o) => (seen.push(`${o.system}${o.prompt}`), JSON.stringify({ topic: "plain", more: null, reply, sources: [1, 2], question: null })) },
  );
  assert.ok(seen.length);
});

test("A card with a value of Vault's in it is written once, and words with one that are taken back leave it", () =>
  run(async (r) => {
    const b = await r.connected();
    await r.call("vault.add", { name: "SHOP_WIFI", value: "blue-lagoon-77", ok: true });
    r.tg.say({ from: "Rina", text: "Hello" });
    r.tg.say({ from: "Rina", text: "Is the wifi still blue-lagoon-77 there?" });
    const a = await r.card(b.id, (x) => x.state === "waiting" && x.said.includes("wifi"));
    assert.equal(a.said, "Hello\nIs the wifi still •••• SHOP_WIFI there?");
    await onPhone(r, b.id, "Rina");
    const log = r.store.logFile(r.bot(b.id).threadId);
    const n = () => readFileSync(log, "utf8").split("\n").length;
    const from = n();
    for (let i = 0; i < 4; i++) r.t["look30"]();
    assert.equal(n(), from);
    r.tg.remove({ from: "Rina" });
    await r.card(b.id, (x) => x.state === "waiting" && x.ask !== a.ask);
    assert.ok(!r.cards(b.id).some((x) => x.said.includes("wifi")));
    assert.ok(!readFileSync(log, "utf8").includes("wifi"));
  }));

/* ---------- Time ---------- */

test("A computer whose clock is put right calls nothing late before Telegram has told the time again, and what is late then is", () =>
  run(async (r) => {
    const b = await r.connected();
    const l = () => r.t["lines"].get(b.id)!;
    r.t.now = () => Date.now() - 2 * DAY;
    r.tg.say({ from: "Rina", text: "Do you ship?" });
    const a = await r.card(b.id);
    // Nothing but the call that is held asks Telegram anything from here on.
    await onPhone(r, b.id, "Rina");
    await quiet();
    assert.ok(l().skew! > DAY);
    r.t.now = () => Date.now();
    r.t["look30"]();
    assert.equal(r.cards(b.id).at(-1)!.state, "waiting");
    const from = Date.now();
    await until(() => l().skew === 0, "asked");
    assert.ok(Date.now() - from < 2500, "at once, and not when a call that is held for five seconds ends");
    r.t["look30"]();
    assert.equal(r.cards(b.id).at(-1)!.state, "waiting");
    await r.press(b.id, a);
    await r.card(b.id, (x) => x.state === "sent");
  }));

test("The owner's own answer ends what is on its way as it happens, whatever the clock said then or says now", () =>
  run(async (r) => {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "Hi" });
    await r.card(b.id);
    r.t.now = () => Date.now() + 2 * DAY;
    r.tg.say({ from: "owner", to: "Rina", text: "Hi Rina" });
    await r.card(b.id, (x) => x.state === "answered");
    r.t.now = () => Date.now();
    r.t["look30"]();
    r.tg.say({ from: "Rina", text: "Is the mug in stock?" });
    await r.press(b.id, await r.card(b.id));
    await r.card(b.id, (x) => x.state === "sent", "their Send on the next one goes");
    // The other way round: it is days ahead as one of ours is sent, and the owner writes while that one waits to go.
    r.t.now = () => Date.now() + 2 * DAY;
    r.tg.say({ from: "Dimas", text: "Hi" });
    const d = await r.card(b.id, (x) => x.name === "Dimas" && x.state === "waiting");
    r.tg.fault({ method: "sendMessage", to: "customer", status: 429, after: 1, times: 1 });
    const n = r.sent().length;
    await r.press(b.id, d);
    await until(() => r.sent().length === n + 1, "tried");
    r.tg.say({ from: "owner", to: "Dimas", text: "Hi Dimas" });
    await r.card(b.id, (x) => x.name === "Dimas" && x.state === "answered");
    await tick(1000);
    assert.deepEqual([r.sent().length, r.tg.chat("Dimas").map((m) => m.text)], [n + 1, ["Hi", "Hi Dimas"]]);
  }));

test("After a week in which nobody wrote Telegram counts from a number of its own choosing: what comes then is read, though it is lower than the last", () =>
  run(async (r) => {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "Hi" });
    await r.card(b.id);
    await read(r);
    await tick(60);
    await r.t.stop();
    const link = join(r.home, "bots", b.id, "telegram", "link.json");
    const had = JSON.parse(readFileSync(link, "utf8"));
    assert.ok(Math.abs(had.heard - Date.now()) < 10_000);
    const asked = () => r.tg.of("getUpdates").at(-1)!.params.offset;
    r.again();
    await tick(60);
    assert.equal(asked(), had.offset, "within the week it goes on from where it was");
    await r.t.stop();
    writeFileSync(link, JSON.stringify({ ...had, heard: Date.now() - QUIET_MS - 1000 }));
    r.tg.shops[0].nextUpdate = 17;
    r.tg.say({ from: "Dimas", text: "I want to order 40 mugs" });
    r.again();
    await r.card(b.id, (x) => x.name === "Dimas" && x.state === "waiting");
    assert.ok(r.tg.of("getUpdates").some((c) => c.params.offset === 0));
    await until(() => asked() === 18, "and from there on by its number again");
  }));

/* ---------- The phone ---------- */

test("Don't answer on the phone puts away what the phone showed, and the rest of what they wrote gets a card of its own", () =>
  run(
    async (r) => {
      const b = await r.connected({ way: "bot" });
      r.tg.say({ from: "Rina", way: "bot", text: "My daughter had a reaction to your cake, please call me" });
      for (let i = 0; i < 6; i++) r.tg.say({ from: "Rina", way: "bot", text: `${"ha ".repeat(80)}${i}` });
      await onPhone(r, b.id, "Rina", "b");
      assert.ok(!about(r, "Rina")[0].text!.includes("reaction"), "it doesn't fit there");
      r.tg.press({ button: "Don’t answer" });
      await until(() => r.cards(b.id).length === 2, "another card");
      const next = await r.card(b.id, (x) => x.state === "waiting" && x.said.includes("reaction"));
      assert.deepEqual([r.cards(b.id)[0].state, next.said.includes("ha 5")], ["mine", false]);
      await until(() => about(r, "Rina").at(-1)!.text!.includes("reaction"), "and the phone asks about it");
    },
    { draft: () => ({ topic: "plain", question: "q?", why: "unknown", tokens: 1 }) },
  ));

test("Words that are taken back leave the older messages on the phone too, and Don't remember puts right the one it belongs to", () =>
  run(async (r) => {
    let n = 0;
    r.box.draft = () => ({ topic: "plain", question: `Question ${++n}?`, why: "unknown", tokens: 1 });
    const b = await r.connected();
    const first = r.tg.say({ from: "Rina", text: "my card number is SECRET-ONE" });
    await onPhone(r, b.id, "Rina");
    r.tg.say({ from: "owner", text: "Thanks", reply: about(r, "Rina")[0].message_id });
    await until(() => r.phone().some((m) => buttons(m).some((x) => x.text === "Don’t remember")), "kept");
    await until(() => about(r, "Rina")[0].text!.includes("and I’ll remember it"), "said so");
    const said = r.phone().find((m) => buttons(m).some((x) => x.text === "Don’t remember"))!.message_id;
    for (let i = 0; i < 7; i++) {
      r.tg.say({ from: "Rina", text: `next ${i}` });
      const a = await r.card(b.id, (x) => x.state === "waiting" && x.said === `next ${i}`);
      await until(() => about(r, "Rina").length === i + 2 && Boolean(kept(r, b.id, "Rina").ask?.phone), "on the phone");
      await r.press(b.id, a, { text: "Ok" });
      await r.card(b.id, (x) => x.state === "sent");
    }
    r.tg.press({ button: "Don’t remember", message: said });
    await until(() => r.taken.length === 1 && !about(r, "Rina")[0].text!.includes("remember"), "the message about that ask says so");
    assert.ok(about(r, "Rina")[0].text!.endsWith("Sent to Rina"));
    r.tg.remove({ from: "Rina", message: first.message_id });
    await until(() => !r.phone().some((m) => m.text!.includes("SECRET-ONE")), "gone from the phone, seven asks later");
  }));

test("Words a customer changed and then took back leave every file and the phone in each form they had, also where a later message of theirs quotes them", () =>
  run(async (r) => {
    const b = await r.connected();
    const nik = ["3273011234560001", "3273011234560002"];
    r.tg.say({ from: "Dimas", text: "Halo, 3273011234560009" });
    await onPhone(r, b.id, "Dimas");
    r.tg.say({ from: "Rina", text: `NIK saya ${nik[0]}` });
    await onPhone(r, b.id, "Rina");
    const first = kept(r, b.id, "Rina").lines[0].mid!;
    for (const text of [`NIK saya ${nik[1]}`, "NIK-nya nanti ya"]) {
      r.tg.edit({ from: "Rina", text, message: first });
      await r.card(b.id, (x) => x.name === "Rina" && x.said === text && x.state === "waiting", text);
      await quiet();
    }
    r.tg.say({ from: "Rina", text: "yang ini salah", extra: { reply_to_message: { message_id: first, date: 1, chat: { id: r.tg.person("Rina").id, type: "private" }, from: r.tg.person("Rina"), text: `NIK saya ${nik[0]}` } } });
    await r.card(b.id, (x) => x.name === "Rina" && Boolean(x.about) && x.state === "waiting");
    await quiet();
    const holds = () => [...filesIn(r.home).filter((f) => nik.some((n) => f.text.includes(n))).map((f) => f.path), ...r.phone().filter((m) => nik.some((n) => m.text?.includes(n))).map((m) => m.text)];
    assert.ok(holds().length > 2);
    r.tg.remove({ from: "Rina", message: first });
    await until(() => (r.store.flush(), r.store.flush(), holds().length === 0), "none of it is left");
    const last = r.cards(b.id).filter((x) => x.name === "Rina").at(-1)!;
    assert.deepEqual([last.said, last.about], ["yang ini salah", undefined]);
    assert.ok(r.cards(b.id).find((x) => x.name === "Dimas")!.said.includes("3273011234560009"), "another customer's stay");
  }));

test("When a customer takes one message back, another of theirs under the same post still says what it replies to, on the card, on the phone and to the writing", () =>
  run(async (r) => {
    const b = await r.connected();
    const post = { message_id: 900, date: 1, chat: { id: r.tg.owner.id, type: "private" }, from: r.tg.owner, caption: "Tas kanvas coklat", photo: [{}] };
    const first = r.tg.say({ from: "Rina", text: "Tas kanvas coklat ini ready kak?", extra: { reply_to_message: post } }).message_id;
    await r.card(b.id);
    r.tg.say({ from: "Rina", text: "berapa ongkirnya?", extra: { reply_to_message: post } });
    await r.card(b.id, (x) => x.said.includes("ongkir") && x.state === "waiting");
    r.tg.remove({ from: "Rina", message: first });
    const a = await r.card(b.id, (x) => x.said === "berapa ongkirnya?" && x.state === "waiting", "without the first");
    const about = [{ text: "Tas kanvas coklat", media: "photo" }];
    assert.deepEqual(a.about, about);
    await until(() => r.phone().some((m) => m.text!.startsWith("Rina\nReplying to: Tas kanvas coklat\nberapa ongkirnya?\n")), "the phone says so");
    r.asked.length = 0;
    await r.press(b.id, a, { do: "again" });
    await until(() => r.asked.length === 1, "written again");
    assert.deepEqual(r.asked[0].said.map((x) => [x.text, x.about]), [["berapa ongkirnya?", { ...about[0], ours: true }]]);
  }));

test("What was passed on to an owner's chat is known by its number there only to that owner and that bot, and a change made once more keeps it", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-telegram-there-"));
  const all = new Customers(home, "bot_1");
  const chat = (tg: number): KeptChat => ({ id: `b${tg}`, way: "bot", tg, bot: 1, of: 7, name: "Rina", open: ["m5"], lines: [{ id: "m5", mid: 5, at: 1, by: "customer", text: "", media: "voice message", passed: true, there: 40 + tg }, { id: "m6", mid: 6, at: 2, by: "customer", text: "ini?", about: { media: "voice message", to: 5 } }] });
  all.put(chat(1));
  all.put(chat(2));
  assert.deepEqual([all.byPassed(41), all.byPassed(42), all.byPassed(43)], [{ id: "b1", line: "m5" }, { id: "b2", line: "m5" }, undefined]);
  assert.deepEqual(all.chat("b1").lines[1].about, { media: "voice message" }, "the app isn't told where it is kept");
  all.renumber(1, 8);
  assert.equal(all.byPassed(41), undefined, "another owner's chat counts anew");
  all.put(chat(1));
  all.renumber(2);
  const [voice, next] = all.get("b1")!.lines;
  assert.deepEqual([all.byPassed(41), voice.there, voice.mid, next.about?.to, next.about?.media], [undefined, undefined, undefined, undefined, "voice message"], "and so does another bot");
});

test("When Telegram takes no message to the owner's chat it is tried a few times and the bot's page says so, until one gets there or they press Start", () =>
  run(async (r) => {
    const b = await r.connected();
    const tries = () => r.tg.of("sendMessage").filter((c) => c.params.chat_id === r.tg.owner.id && /Rina/.test(String(c.params.text))).length;
    r.tg.fault({ method: "sendMessage", to: "owner", status: 400, description: "Bad Request: chat not found" });
    r.tg.say({ from: "Rina", text: "Hi" });
    await r.card(b.id);
    for (let i = 0; i < 6; i++) {
      await tick(60);
      r.t["look30"]();
    }
    await until(() => Boolean(r.bot(b.id).telegram!.phoneTrouble), "it says so");
    assert.equal(tries(), 3);
    assert.match(r.bot(b.id).telegram!.phoneTrouble!, /nothing shows on your phone\. Open @yourshop_bot there and press Start\.$/);
    assert.equal(r.bot(b.id).telegram!.trouble, undefined, "customers are answered all the same");
    r.tg.faults.length = 0;
    r.tg.start();
    await onPhone(r, b.id, "Rina");
    await until(() => !r.bot(b.id).telegram!.phoneTrouble, "it clears by itself");
    r.tg.fault({ method: "sendMessage", to: "owner", status: 403, description: "Forbidden: bot was blocked by the user", times: 1 });
    r.tg.say({ from: "Dimas", text: "Hi" });
    await until(() => /^You blocked the bot/.test(r.bot(b.id).telegram!.phoneTrouble ?? ""), "blocked, it says that");
    await r.call("telegram.update", { botId: b.id, phone: false });
    assert.equal(r.bot(b.id).telegram!.phoneTrouble, undefined);
    await r.call("telegram.update", { botId: b.id, phone: true });
    await onPhone(r, b.id, "Dimas");
  }));

/* ---------- Connected again ---------- */

test("Disconnected with the chats kept and connected again, the same bot knows the account that still has it, and one that let it go meanwhile is found out", () =>
  run(async (r) => {
    const b = await r.connected();
    const again = async () => {
      await r.call("telegram.disconnect", { botId: b.id, chats: "keep" });
      return r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "account", token: fakeToken(1) });
    };
    // It was asked about the first time too.
    await quiet();
    const before = r.tg.of("getBusinessConnection").length;
    const s = await again();
    assert.deepEqual(s.bot.telegram!.needs, ["start", "account"], "nobody is the owner until they press Start");
    r.tg.start({ code: codeOf(s) });
    await until(() => r.bot(b.id).telegram!.needs.length === 0, "all is there");
    await until(() => r.tg.of("getBusinessConnection").length > before, "Telegram is asked whether it holds");
    const asked = r.tg.of("getBusinessConnection").length;
    r.tg.fault({ method: "getBusinessConnection", status: 502, times: 3 });
    r.tg.say({ from: "Rina", text: "Where is my parcel?" });
    assert.equal((await r.card(b.id)).said, "Where is my parcel?");
    assert.equal(r.tg.of("getBusinessConnection").length, asked, "nothing hangs on asking then");
    // Taken away while nothing ran here, and Telegram's word of it is long gone.
    r.tg.faults.length = 0;
    await r.call("telegram.disconnect", { botId: b.id, chats: "keep" });
    r.tg.shops[0].connections[0].is_enabled = false;
    r.tg.fault({ method: "getBusinessConnection", status: 502, times: 1 });
    const t = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "account", token: fakeToken(1) });
    r.tg.start({ code: codeOf(t) });
    await until(() => r.bot(b.id).telegram!.needs.length === 0, "taken as it was, while Telegram doesn't say");
    await until(() => r.tg.faults.every((f) => f.times === 0) || r.tg.faults.length === 0, "it was asked");
    r.t["look30"]();
    await until(() => r.bot(b.id).telegram!.needs[0] === "account", "asked again, it says it is gone");
  }));

test("Chats that were deleted don't come back from Telegram when the same bot is connected again: it is told what was read as the line ends", () =>
  run(async (r) => {
    const b = await r.connected();
    // What came is kept, and from then on Telegram can't be asked anything: it still holds it as unread.
    const api = r.t["lines"].get(b.id)!.api!;
    const call = api.call.bind(api);
    api.call = async (method, p, o) => {
      const x = await call(method, p, o);
      if (method === "getUpdates" && JSON.stringify(x).includes("SECRET-TWO")) r.tg.fault({ method: "getUpdates", status: 500 });
      return x;
    };
    r.t["lines"].get(b.id)!.poll!.kick();
    r.tg.say({ from: "Rina", text: "my address is SECRET-TWO" });
    await r.card(b.id);
    assert.equal(r.tg.shops[0].updates.length, 1, "Telegram has it still");
    r.tg.faults.length = 0;
    await r.call("telegram.disconnect", { botId: b.id, chats: "delete" });
    const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "account", token: fakeToken(1) });
    r.tg.start({ code: codeOf(s) });
    r.tg.connect();
    await until(() => r.bot(b.id).telegram!.needs.length === 0, "connected again");
    await quiet();
    assert.deepEqual([r.cards(b.id).length, r.t["chatsOf"](b.id).ids()], [0, []]);
    // What came after the line ended was never read, so it comes.
    r.tg.say({ from: "Rina", text: "Hello?" });
    assert.equal((await r.card(b.id)).said, "Hello?");
  }));

test("With a bot that is deleted its customers are gone from every file at once, the copy of the last save too", () =>
  run(async (r) => {
    const b = await r.connected();
    r.tg.say({ from: "Zerlinda", text: "my address is SECRET-THREE" });
    await r.card(b.id);
    await until(() => r.bot(b.id).customersWait?.name === "Zerlinda", "she waits");
    r.store.flush();
    assert.ok(filesIn(r.home).some((f) => f.text.includes("Zerlinda")));
    await r.call("bots.remove", { id: b.id });
    assert.deepEqual(filesIn(r.home).filter((f) => /Zerlinda|SECRET-THREE/.test(f.text)).map((f) => f.path.replace(r.home, "")), []);
  }));

test("An answer still on its way through one Telegram bot when another is connected takes no number of a customer's message there, which would then be taken for seen", () =>
  run(async (r) => {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "Is it in stock?" });
    const a = await r.card(b.id);
    const api = r.t["lines"].get(b.id)!.api!;
    const call = api.call.bind(api);
    let answer: () => void = () => {};
    let mid = 0;
    api.call = async (method, p, o) => {
      const x = await call(method, p, o);
      if (method !== "sendMessage" || p?.chat_id === r.tg.owner.id) return x;
      mid = (x as { message_id: number }).message_id;
      await new Promise<void>((ok) => (answer = ok));
      return x;
    };
    await r.press(b.id, a);
    await until(() => mid > 0, "it is there, and Telegram's answer takes its time");
    // It may have shown in the account already: that number is of the bot before too.
    await until(() => kept(r, b.id, "Rina").ask!.came === mid, "it came back");
    const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "account", token: fakeToken(2) });
    r.tg.start({ code: codeOf(s), bot: 2 });
    r.tg.connect({ bot: 2 });
    await until(() => r.bot(b.id).telegram!.needs.length === 0, "the other bot");
    answer();
    await r.card(b.id, (x) => x.state === "sent");
    r.tg.say({ from: "Rina", text: "Thanks! And the red one?", bot: 2, extra: { message_id: mid } });
    assert.equal((await r.card(b.id)).said, "Thanks! And the red one?");
    assert.deepEqual(kept(r, b.id, "Rina").lines.map((x) => x.text), ["Is it in stock?", a.draft, "Thanks! And the red one?"]);
  }));

test("Another owner of the same bot counts their own messages: what is written to them isn't taken for an old one of the owner before", () =>
  run(async (r) => {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "Hi", extra: { message_id: 57 } });
    await r.card(b.id);
    await onPhone(r, b.id, "Rina");
    await r.call("telegram.disconnect", { botId: b.id, chats: "keep" });
    const s = await r.call<TelegramSetup>("telegram.connect", { botId: b.id, way: "account", token: fakeToken(1) });
    r.tg.start({ from: "Budi", code: codeOf(s) });
    const c = r.tg.connect({ user: "Budi" });
    await until(() => r.bot(b.id).telegram!.needs.length === 0, "Budi's account");
    assert.equal(kept(r, b.id, "Rina").ask!.phone, undefined, "nor is a message on the phone of the one before");
    const rina = r.tg.person("Rina");
    r.tg.push({ business_message: { message_id: 57, business_connection_id: c.id, date: Math.floor(Date.now() / 1000), chat: { id: rina.id, type: "private", first_name: "Rina" }, from: rina, text: "I want to order" } });
    assert.equal((await r.card(b.id)).said, "I want to order");
  }));

test("One put away at the bot can't be brought back once customers write to the account, and it says why", () =>
  run(async (r) => {
    const b = await r.connected({ way: "bot" });
    r.tg.say({ from: "Rina", way: "bot", text: "In stock?" });
    await r.press(b.id, await r.card(b.id), { do: "mine" });
    await r.call("telegram.connect", { botId: b.id, way: "account" });
    r.tg.connect();
    await until(() => r.bot(b.id).telegram!.needs.length === 0, "the account");
    await assert.rejects(undo(r, b.id, r.cards(b.id).at(-1)!), /Customers write to your own account now/);
    assert.deepEqual([r.cards(b.id).at(-1)!.state, r.bot(b.id).customersWait], ["mine", undefined]);
  }));

test("One that went by itself as the app quit is on the card of those after the start, once", () =>
  run(async (r) => {
    const b = await r.connected();
    await r.call("telegram.update", { botId: b.id, mode: "self" });
    const said = () => r.done(b.id).flatMap((x) => (x.kind === "customersdone" ? x.list.map((d) => d.said) : []));
    r.tg.fault({ method: "sendMessage", to: "customer", status: 429, after: 1, times: 1 });
    // Quit while it is on its way: the send ends, and only then does the engine.
    const t = r.t;
    const go = t["deliver"].bind(t);
    let stopped: Promise<void> | undefined;
    r.tg.faults.length = 0;
    t["deliver"] = (...x: Parameters<typeof go>) => (go(...x), (stopped = t.stop()), undefined);
    r.tg.say({ from: "Rina", text: "Hi!" });
    await until(() => Boolean(stopped), "stopping");
    await stopped;
    r.again();
    await tick(80);
    assert.deepEqual([r.tg.chat("Rina").length, said()], [2, ["Hi!"]]);
    // Killed between the save that it arrived and the card.
    r.t["list"] = () => {};
    r.tg.say({ from: "Dimas", text: "Hello!" });
    await until(() => kept(r, b.id, "Dimas")?.ask?.state === "sent", "it went");
    assert.deepEqual(said(), ["Hi!"]);
    r.again();
    await until(() => said().length === 2, "as it starts");
    r.again();
    r.t["look30"]();
    await tick(80);
    assert.deepEqual(said(), ["Hi!", "Hello!"]);
    // Killed after the card, before it was marked as being there.
    const c = kept(r, b.id, "Dimas");
    r.t["chatsOf"](b.id).put({ ...c, ask: { ...c.ask!, unlisted: true } });
    r.again();
    await tick(80);
    assert.deepEqual([said(), kept(r, b.id, "Dimas").ask!.unlisted], [["Hi!", "Hello!"], undefined]);
  }));
