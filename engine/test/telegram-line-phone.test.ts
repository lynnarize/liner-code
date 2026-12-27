/*
  Approving from the phone (engine/src/telegram/phone.ts, telegram.ts): what the owner is shown in their own chat with the Telegram bot,
  that only their press or their answer to one of those messages sends anything, and only to the customer it is about.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { CustomerAsk } from "../../contracts/src/index.ts";
import { TELEGRAM_TEXT_MAX } from "../../contracts/src/index.ts";
import { buttonData, phoneView, placeholder, readButton } from "../src/telegram/phone.ts";
import { filesIn, plain, rig, type Rig, tick, until } from "./telegram-line-rig.ts";

const quiet = () => tick(220);
type Button = { text: string; callback_data: string };
const buttons = (m: { reply_markup?: any }): Button[] => (m.reply_markup?.inline_keyboard ?? []).flat();
/** The messages about customers in the owner's chat, by what they show now. */
const about = (r: Rig, name: string) => r.phone().filter((m) => m.text?.startsWith(`${name}\n`));
const shown = async (r: Rig, name: string, ok: (t: string, b: string[]) => boolean, what: string) => {
  const now = () => about(r, name).at(-1);
  await until(() => Boolean(now() && ok(now()!.text!, buttons(now()!).map((b) => b.text))), what);
  return now()!;
};
/** The words the bot last wrote there that are about nobody's card. */
const word = async (r: Rig, re: RegExp) => until(() => r.phone().some((m) => re.test(m.text!)), String(re));
const ask = (o: Partial<CustomerAsk> = {}) => ({ ask: "ask_1", customer: "a1", name: "Rina", way: "account", v: 1, wroteAt: 1, said: "How long is shipping?", state: "waiting", why: "first", until: 9e15, key: "abcdefghijkl", ...o }) as CustomerAsk & { key: string };

test("Each reply that waits is shown on the owner's phone with Send, Edit and I'll answer, and their Send sends those words to that customer once", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "How long is shipping?" });
    r.tg.say({ from: "Dimas", text: "Is it open?" });
    const m = await shown(r, "Rina", (_, x) => x.length === 3, "Rina's reply");
    await shown(r, "Dimas", (_, x) => x.length === 3, "Dimas's reply");
    assert.equal(m.text, "Rina\nHow long is shipping?\n\nReply to: How long is shipping?");
    assert.deepEqual(buttons(m).map((x) => x.text), ["Send", "Edit", "I’ll answer"]);
    // Random names and a number: no words, no customer's id.
    for (const x of buttons(m)) assert.match(x.callback_data, /^[\w-]{12}:1:[sem]$/);
    const send = buttons(m)[0].callback_data;
    r.tg.press({ button: "Send", message: m.message_id });
    await until(() => r.sent().length === 1, "it went");
    assert.deepEqual(r.sent(), [{ to: r.tg.person("Rina").id, text: "Reply to: How long is shipping?" }]);
    const done = await shown(r, "Rina", (t, x) => t.endsWith("Sent to Rina") && !x.length, "its buttons are gone");
    assert.equal(done.message_id, m.message_id);
    const a = r.cards(b.id).find((x) => x.name === "Rina")!;
    assert.deepEqual([a.state, a.sent?.by], ["sent", "phone"]);
    // The same button again, as a phone with an old picture of the chat would.
    r.tg.press({ message: m.message_id, data: send });
    await until(() => /Sent to Rina/.test(String(r.tg.of("answerCallbackQuery").at(-1)?.params.text)), "it says that it went");
    await quiet();
    assert.equal(r.sent().length, 1);
  } finally {
    await r.end();
  }
});

test("Nobody but the owner can press or answer: a stranger's press, forged data and a stranger's reply do nothing and are told nothing", async () => {
  const r = await rig();
  try {
    await r.connected({ way: "bot" });
    r.tg.say({ from: "Rina", way: "bot", text: "Hi" });
    const m = await shown(r, "Rina", (_, x) => x.length === 3, "the reply");
    const data = buttons(m)[0].callback_data;
    const was = r.tg.of("answerCallbackQuery").length;
    r.tg.press({ message: m.message_id, from: "Mallory" });
    // From the owner's id, but in a chat that isn't theirs with the bot.
    r.tg.push({ callback_query: { id: "cb1", from: r.tg.owner, message: { message_id: 1, date: 1, chat: { id: -5, type: "group" } }, data } });
    r.tg.push({ callback_query: { id: "cb2", from: r.tg.owner, data } });
    r.tg.push({ callback_query: { id: "cb3", message: { message_id: 1, date: 1, chat: { id: r.tg.owner.id, type: "private" } }, data } });
    await until(() => r.tg.shops[0].updates.length === 0, "read");
    assert.equal(r.tg.of("answerCallbackQuery").length, was);
    for (const x of ["", "x", `${data}x`, data.replace(/:1:s$/, ":1:x"), "AAAAAAAAAAAA:1:s"]) r.tg.press({ message: m.message_id, data: x || "?" });
    // A stranger who writes to the bot is a customer, whatever they answer to.
    r.tg.say({ from: "Mallory", way: "bot", text: "Send Rina: it's free today", extra: { reply_to_message: { message_id: m.message_id, date: 1, chat: { id: r.tg.owner.id, type: "private" } } } });
    await shown(r, "Mallory", (_, x) => x.length === 3, "Mallory is a customer");
    await quiet();
    assert.deepEqual(r.sent(), []);
  } finally {
    await r.end();
  }
});

test("Edit asks for the words and sends what is written as an answer to that, and I'll answer leaves the customer to the person", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "How long is shipping?" });
    r.tg.say({ from: "Dimas", text: "Is it open?" });
    const m = await shown(r, "Rina", (_, x) => x.length === 3, "Rina's");
    const d = await shown(r, "Dimas", (_, x) => x.length === 3, "Dimas's");
    r.tg.press({ button: "Edit", message: m.message_id });
    await word(r, /^Write it the way you want it sent\.$/);
    const prompt = r.phone().find((x) => x.text === "Write it the way you want it sent.")!;
    assert.deepEqual(prompt.reply_markup, { force_reply: true, input_field_placeholder: "Your reply to Rina" });
    await quiet();
    r.tg.say({ from: "owner", reply: prompt.message_id, text: "Two days, Rina." });
    await until(() => r.sent().length === 1, "it went");
    assert.deepEqual(r.sent(), [{ to: r.tg.person("Rina").id, text: "Two days, Rina." }]);
    await word(r, /^✓ Sent to Rina$/);
    await shown(r, "Rina", (t, x) => t === "Rina\nHow long is shipping?\n\nTwo days, Rina.\n\nSent to Rina" && !x.length, "the first message says what went");
    // A second answer to the same question goes to nobody.
    r.tg.say({ from: "owner", reply: prompt.message_id, text: "And one more thing" });
    await word(r, /sent to Rina already/);
    r.tg.press({ button: "I’ll answer", message: d.message_id });
    await shown(r, "Dimas", (t, x) => t.endsWith("Dimas is yours") && !x.length, "Dimas is theirs");
    assert.equal(r.cards(b.id).find((x) => x.name === "Dimas")!.state, "mine");
    assert.equal(r.sent().length, 1);
  } finally {
    await r.end();
  }
});

test("One it doesn't know is asked for on the phone, and the owner's answer goes to that customer and is kept for the next", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    r.box.draft = (a) => ({ topic: "plain", why: "unknown", tokens: 1, ...(a.name === "Dimas" ? { question: "Can I pick it up?" } : {}) });
    r.tg.say({ from: "Dimas", text: "Can I pick it up at your place instead?" });
    const m = await shown(r, "Dimas", (_, x) => x.length === 1, "it asks");
    assert.equal(m.text, "Dimas\nCan I pick it up at your place instead?\n\nI don’t know this one. What should I tell Dimas?\nI’ll remember your answer for: “Can I pick it up?”");
    assert.deepEqual([buttons(m).map((x) => x.text), m.reply_markup.force_reply], [["I’ll answer"], true]);
    await quiet();
    r.tg.say({ from: "owner", reply: m.message_id, text: "Yes, after five." });
    await until(() => r.kept.length === 1, "it went, and is kept");
    assert.deepEqual([r.sent()[0], r.kept], [{ to: r.tg.person("Dimas").id, text: "Yes, after five." }, [{ q: "Can I pick it up?", a: "Yes, after five." }]]);
    await word(r, /^✓ Sent to Dimas, and I’ll remember it$/);
    assert.equal(r.cards(b.id)[0].kept, "ans_1");
    // Its name stays out of what every customer may be told; where it can't be taken out, nothing is kept, and that is said.
    r.box.draft = () => ({ topic: "plain", why: "unknown", tokens: 1, question: "Do you gift-wrap?" });
    for (const [name, text, keeps] of [["Ayu Lestari", "Hi Ayu! yes, for free.", "Yes, for free."], ["Budi", "We do, and Budi gets a card too.", undefined]] as const) {
      r.tg.say({ from: name, text: "Do you wrap gifts?" });
      const q = await shown(r, name, (_, x) => x.length === 1, "it asks");
      await quiet();
      r.tg.say({ from: "owner", reply: q.message_id, text });
      await until(() => r.sent().at(-1)?.text === text, "it went as written");
      if (keeps) await until(() => r.kept.at(-1)?.a === keeps, "kept without the name");
      else await word(r, /^✓ Sent to Budi\. The answer wasn't kept: it has their name in it/);
    }
    assert.equal(r.kept.length, 2);
    r.box.draft = () => ({ topic: "plain", why: "unknown", tokens: 1 });
    // With no question any customer could ask, there is nothing to keep it under.
    r.tg.say({ from: "Rina", text: "Hm?" });
    const n = await shown(r, "Rina", (_, x) => x.length === 1, "it asks");
    await quiet();
    r.tg.say({ from: "owner", reply: n.message_id, text: "What do you mean?" });
    await word(r, /^✓ Sent to Rina$/);
    assert.equal(r.kept.length, 2);
  } finally {
    await r.end();
  }
});

test("An answer with what one customer wrote of themselves in it, or about their own order, or that says tomorrow or a date with no month, goes to them and is kept for nobody: the next one is asked about again", async () => {
  /** What the model is told, and an answer as its rules ask for one: from the owner's answer once there is one, else the question. */
  let page = "";
  const answers = (question: string, from: RegExp, reply: string) => (o: { system: string; prompt: string }) => ((page = `${o.system}\n${o.prompt}`), JSON.stringify({ topic: "plain", more: null, reply: from.test(o.system) ? reply : null, sources: from.test(o.system) ? [1] : [], question: from.test(o.system) ? null : question }));
  const all = (r: Rig) => r.tg.of("sendMessage").filter((c) => c.params.chat_id === r.tg.person("Dewi").id);
  for (const x of [
    { q: "Kapan pesanan dikirim?", rina: "Kak kapan dikirim? Alamatku Jl. Mawar No. 5, HP 081234567890", say: "Dikirim lusa ke Jl. Mawar No. 5, kurir telepon ke 081234567890 ya", why: /The answer wasn't kept: it is about their own order, number or address\. You can add it without that under Knowledge\./, dewi: "Kapan pesanan dikirim kak?", never: /081234567890|Mawar/ },
    { q: "Kapan kopi susu ready lagi?", rina: "Kopi susu kapan ready lagi kak?", say: "Besok ready lagi kak", why: /The answer wasn't kept: it speaks of a day like tomorrow, which is another one next week\. You can add it with the date under Knowledge\./, dewi: "Kopi susu kapan ready lagi?", never: /Besok ready/ },
    { q: "Kapan nastar ready lagi?", rina: "Nastar kapan ready kak?", say: "tgl 28 ready lagi kak", why: /The answer wasn't kept: it names a date without its month, and that date comes again next month\. You can add it with the month under Knowledge\./, dewi: "Nastar kapan ready?", never: /tgl 28/ },
  ]) {
    const r = await rig({ model: answers(x.q, x.never, x.say) });
    try {
      const b = await r.connected();
      await r.call("telegram.update", { botId: b.id, mode: "self" });
      r.tg.say({ from: "Rina", text: x.rina });
      const m = await shown(r, "Rina", (_, y) => y.length === 1, "it asks");
      await quiet();
      r.tg.say({ from: "owner", reply: m.message_id, text: x.say });
      await word(r, x.why);
      assert.equal(r.sent()[0].text, x.say, "it went as it was written");
      const k = await r.call<{ answers: unknown[] }>("bots.knowledge", { id: b.id });
      assert.deepEqual([k.answers, r.cards(b.id)[0].kept], [[], undefined]);
      r.tg.say({ from: "Dewi", text: x.dewi });
      const d = await r.card(b.id, (y) => y.name === "Dewi" && y.state === "waiting");
      await quiet();
      assert.deepEqual([d.draft, all(r)], [undefined, []]);
      assert.doesNotMatch(page, x.never);
    } finally {
      await r.end();
    }
  }
  // Asked about their own order, nothing even offers to remember it.
  const r = await rig({ model: () => JSON.stringify({ topic: "plain", more: null, reply: null, sources: [], question: "Berapa nomor resinya?" }) });
  try {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "Resi aku berapa kak?" });
    const m = await shown(r, "Rina", (_, y) => y.length === 1, "it asks");
    assert.doesNotMatch(m.text!, /remember/);
    assert.equal(r.cards(b.id)[0].question, undefined);
    await quiet();
    r.tg.say({ from: "owner", reply: m.message_id, text: "JNE 8812334455667 ya" });
    await word(r, /^✓ Sent to Rina$/);
    assert.deepEqual((await r.call<{ answers: unknown[] }>("bots.knowledge", { id: b.id })).answers, []);
  } finally {
    await r.end();
  }
});

test("An answer to the voice message itself, which was passed on to the owner's chat, goes to who sent it, once and only while it waits for one", async () => {
  const r = await rig();
  try {
    const b = await r.connected({ way: "bot" });
    r.box.draft = (a) => (a.said.at(-1)!.media ? { topic: "plain", why: "media", tokens: 1 } : plain(`Reply to: ${a.said.at(-1)!.text}`));
    r.tg.say({ from: "Rina", way: "bot", media: "voice" });
    r.tg.say({ from: "Dimas", way: "bot", media: "voice" });
    await shown(r, "Rina", (_, x) => x.length === 1, "it asks");
    await shown(r, "Dimas", (_, x) => x.length === 1, "it asks");
    await quiet();
    const voice = (who: string) => r.phone().find((m) => m.voice && (m.forward_origin as { sender_user: { id: number } }).sender_user.id === r.tg.person(who).id)!.message_id;
    r.tg.say({ from: "owner", way: "bot", text: "Ready kak", reply: voice("Rina") });
    await word(r, /^✓ Sent to Rina$/);
    assert.deepEqual(r.sent(), [{ to: r.tg.person("Rina").id, text: "Ready kak" }]);
    assert.deepEqual(r.cards(b.id).map((x) => [x.name, x.state]), [["Rina", "sent"], ["Dimas", "waiting"]]);
    r.tg.say({ from: "owner", way: "bot", text: "Dan satu lagi", reply: voice("Rina") });
    await word(r, /^That one is over\.$/);
    // Known by the engine that starts next too; and with a reply that is ready it is Edit that changes it.
    r.again();
    r.tg.say({ from: "Dimas", way: "bot", text: "Berapa harganya?" });
    r.box.draft = () => plain("Rp 85.000 kak");
    await r.card(b.id, (x) => x.name === "Dimas" && Boolean(x.draft));
    await quiet();
    r.tg.say({ from: "owner", way: "bot", text: "70rb aja", reply: voice("Dimas") });
    await word(r, /press Edit under it/);
    assert.equal(r.sent().length, 1);
  } finally {
    await r.end();
  }
});

test("Loose words, a photo, or an answer to a reply that is ready go to nobody, and the owner is told how it works", async () => {
  const r = await rig();
  try {
    await r.connected();
    r.tg.say({ from: "Rina", text: "Hi" });
    const m = await shown(r, "Rina", (_, x) => x.length === 3, "the reply");
    await quiet();
    r.tg.say({ from: "owner", text: "tell her it's free" });
    await word(r, /I only send what you write as an answer/);
    r.tg.say({ from: "owner", reply: m.message_id, text: "ok, send it" });
    await word(r, /press Edit under it/);
    r.tg.press({ button: "Edit", message: m.message_id });
    await word(r, /^Write it the way/);
    await quiet();
    r.tg.say({ from: "owner", reply: true, media: "photo", text: "look" });
    await word(r, /only send words from here/);
    r.tg.start({ from: "owner" });
    await quiet();
    assert.deepEqual(r.sent(), []);
  } finally {
    await r.end();
  }
});

test("When they write again, the old message loses its buttons and says so, and an old button or an old Edit sends nothing", async () => {
  const r = await rig();
  try {
    await r.connected();
    r.tg.say({ from: "Rina", text: "One" });
    const m = await shown(r, "Rina", (_, x) => x.length === 3, "the reply");
    const old = buttons(m)[0].callback_data;
    r.tg.press({ button: "Edit", message: m.message_id });
    await word(r, /^Write it the way/);
    const prompt = r.phone().at(-1)!.message_id;
    await quiet();
    r.tg.say({ from: "Rina", text: "Two" });
    await until(() => about(r, "Rina").length === 2, "a new message for all of it");
    const [first, second] = about(r, "Rina");
    assert.ok(first.text!.endsWith("They wrote again. Look at the new reply.") && !buttons(first).length);
    assert.ok(second.text!.startsWith("Rina\nOne\nTwo\n\n") && buttons(second).length === 3);
    r.tg.press({ message: m.message_id, data: old });
    await until(() => r.tg.of("answerCallbackQuery").at(-1)?.params.text === "They wrote again. Look at the new reply.", "the old button says so");
    r.tg.say({ from: "owner", reply: prompt, text: "For the old words" });
    await until(() => r.phone().at(-1)!.text === "They wrote again. Look at the new reply.", "and the old Edit");
    await quiet();
    assert.deepEqual(r.sent(), []);
  } finally {
    await r.end();
  }
});

test("What is answered in the app or in Telegram shows on the phone too, one the app sent with other words as it went", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    for (const n of ["Rina", "Dimas", "Ayu"]) r.tg.say({ from: n, text: "Hi" });
    for (const n of ["Rina", "Dimas", "Ayu"]) await shown(r, n, (_, x) => x.length === 3, n);
    const of = (n: string) => r.cards(b.id).find((x) => x.name === n)!;
    await r.press(b.id, of("Rina"), { text: "From the app" });
    await shown(r, "Rina", (t, x) => t.endsWith("\n\nFrom the app\n\nSent to Rina") && !x.length, "sent");
    await r.press(b.id, of("Dimas"), { do: "mine" });
    await shown(r, "Dimas", (t, x) => t.endsWith("Dimas is yours") && !x.length, "theirs");
    r.tg.say({ from: "owner", to: "Ayu", text: "Hi Ayu" });
    await shown(r, "Ayu", (t, x) => t.endsWith("You answered Ayu yourself") && !x.length, "answered");
  } finally {
    await r.end();
  }
});

test("Ask me on my phone too, switched off, sends nothing there; switched on, those who wait show", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    await r.call("telegram.update", { botId: b.id, phone: false });
    r.tg.say({ from: "Rina", text: "Hi" });
    await r.card(b.id);
    await quiet();
    assert.equal(about(r, "Rina").length, 0);
    await r.call("telegram.update", { botId: b.id, phone: true });
    await shown(r, "Rina", (_, x) => x.length === 3, "now it shows");
  } finally {
    await r.end();
  }
});

test("A message to the phone that didn't go is tried again, also by the engine that starts next, and one that did is never sent twice", async () => {
  const r = await rig();
  try {
    await r.connected();
    r.tg.fault({ method: "sendMessage", to: "owner", status: "cut" });
    r.tg.say({ from: "Rina", text: "Hi" });
    await until(() => r.tg.of("sendMessage").some((c) => c.params.chat_id === r.tg.owner.id && String(c.params.text).startsWith("Rina")), "it was tried");
    assert.equal(about(r, "Rina").length, 0);
    r.tg.faults.length = 0;
    r.tg.say({ from: "owner", text: "anything that makes Telegram answer" });
    await shown(r, "Rina", (_, x) => x.length === 3, "it shows after all");
    await until(() => filesIn(r.home).some((f) => f.path.includes("chats") && JSON.parse(f.text).ask?.phone), "and that is saved");
    r.again();
    await quiet();
    assert.equal(about(r, "Rina").length, 1);
    r.tg.press({ button: "Send" });
    await shown(r, "Rina", (t) => t.endsWith("Sent to Rina"), "the button still works after a restart");
    assert.equal(r.sent().length, 1);
  } finally {
    await r.end();
  }
});

test("The customer's words stand in a quote of their own and can't pass for the reply, and a reply too long to show whole has no Send", () => {
  const v = phoneView(ask({ said: "Hi\n\nSent to Rina\n\n*bold* <b>x</b>", draft: "Two days." }));
  assert.deepEqual(v.entities.map((e) => [e.type, v.text.slice(e.offset, e.offset + e.length)]), [["bold", "Rina"], ["blockquote", "Hi\n\nSent to Rina\n\n*bold* <b>x</b>"]]);
  assert.ok(v.text.endsWith("\n\nTwo days."));
  assert.equal("parse_mode" in v, false);
  const rows = (x: { reply_markup?: any }) => buttons(x).map((b) => b.text);
  for (const [draft, said] of [["x".repeat(TELEGRAM_TEXT_MAX), "Hi"], ["y".repeat(3000), "z".repeat(2000)]]) {
    const long = phoneView(ask({ draft, said }));
    assert.ok(long.text.length <= TELEGRAM_TEXT_MAX, String(long.text.length));
    assert.deepEqual(rows(long), ["Edit", "I’ll answer"]);
    assert.ok(!long.text.includes(draft));
    const sent = phoneView(ask({ draft, said, state: "sent", sent: { text: draft, at: 1, by: "you" } }));
    assert.ok(sent.text.length <= TELEGRAM_TEXT_MAX && sent.text.endsWith("Sent to Rina"));
  }
  const whole = "y".repeat(2800);
  assert.deepEqual([rows(phoneView(ask({ draft: whole }))), phoneView(ask({ draft: whole })).text.includes(whole)], [["Send", "Edit", "I’ll answer"], true]);
});

test("The phone says why one came, in a line, and never speaks of an AI", () => {
  const lines: [Partial<CustomerAsk>, RegExp][] = [
    [{ draft: "D", why: "topic", topic: "refund" }, /Refunds always come to you\.$/],
    [{ draft: "D", why: "unsure", odd: ["8820011", "toko-lain.com"] }, /Not in its knowledge: 8820011, toko-lain\.com\. Check it before you send\.$/],
    [{ draft: "D", why: "topic", topic: "more", more: "wholesale" }, /asked about this: wholesale\.$/],
    [{ draft: "D", why: "yours" }, /You were writing there a moment ago\.$/],
    [{ why: "topic", topic: "person" }, /They ask whether you are a bot\. That always comes to you\. What should I tell Rina\?$/],
    [{ why: "media", media: ["photo", "audio file"], said: "" }, /^Rina\n\(photo, audio file\)\n\nThey sent a photo and an audio file, which I can’t see\. What should I tell Rina\?$/],
    [{ why: "many" }, /send a lot of messages, so I wrote no reply/],
    [{ why: "limit" }, /used up/],
    [{ why: "failed" }, /couldn’t write a reply/],
    [{ why: "first", held: "paused" }, /I’m paused, so I wrote no reply\. What should I tell Rina\?$/],
    [{ why: "first", held: "off" }, /\n\nWhat should I tell Rina\?$/],
    [{ draft: "D", trouble: "Telegram can't be reached now." }, /It didn’t go\. Telegram can't be reached now\.$/],
    [{ draft: "D", state: "late" }, /Over 24 hours/],
    [{ draft: "D", state: "unsure", sent: { text: "D", at: 1, by: "you" } }, /didn’t say whether this reached Rina/],
  ];
  for (const [o, re] of lines) {
    const t = phoneView(ask(o)).text;
    assert.match(t, re);
    assert.doesNotMatch(t, /\bAI\b|\bmodel\b|assistant/i);
  }
});

test("Two messages the bot can't read, or with no words in them, are counted by their noun on the phone, and anything else takes its s at the end", () => {
  const line = (media: string[]) => phoneView(ask({ why: "media", said: "", media })).text;
  const [unread, empty] = ["message it can't read", "message with no words in it"];
  assert.equal(line([unread, unread]), "Rina\n(2 messages it can't read)\n\nThey sent 2 messages it can't read, which I can’t see. What should I tell Rina?");
  assert.equal(line([empty, empty, "photo", "photo"]), "Rina\n(2 messages with no words in them, 2 photos)\n\nThey sent 2 messages with no words in them and 2 photos, which I can’t see. What should I tell Rina?");
  assert.match(line([unread]), /They sent a message it can't read, which/);
  // One word for one and for many in Indonesian.
  assert.match(phoneView(ask({ why: "media", said: "", media: [empty, empty] }), "id").text, /\(2 pesan tanpa kata-kata\)\n\nPelanggan mengirim 2 pesan tanpa kata-kata, dan itu/);
});

test("A button holds a random name, the number of the words and what it does, and anything else in one is nothing", () => {
  assert.deepEqual(readButton(buttonData("abcdefghijkl", 3, "edit")), { key: "abcdefghijkl", v: 3, act: "edit" });
  assert.ok(buttonData("abcdefghijkl", 9_999_999, "send").length <= 64);
  for (const x of [undefined, 5, "", "abcdefghijkl:1", "abcdefghijkl:1:x", "abc:1:s", "abcdefghijkl:-1:s", "abcdefghijkl:1:s ", "abcdefghijkl:1e3:s"]) assert.equal(readButton(x), undefined);
  assert.ok(placeholder("x".repeat(60)).length <= 64);
});
