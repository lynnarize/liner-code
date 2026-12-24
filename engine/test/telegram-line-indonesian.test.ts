/*
  The owner's phone with the app in Indonesian (engine/src/telegram/phone.ts, telegram.ts, say.ts): every message, button, answer and
  trouble there is Indonesian from end to end, a customer's name and words stay as they are, and another language chosen while asks wait
  changes the messages that are there and sends no new one. The dictionary is the real one (ui/lang/id). English is held to the letter in
  telegram-line-phone.test.ts.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { CustomerAsk, CustomerAskState, CustomerWhy } from "../../contracts/src/index.ts";
import { TELEGRAM_TEXT_MAX, TELEGRAM_WELCOME } from "../../contracts/src/index.ts";
import { say, sayIn } from "../src/say.ts";
import { diskTrouble, TROUBLE } from "../src/telegram/link.ts";
import { forgetButton, forgotten, MAY_HAVE, outcome, PHONE, phoneOff, phoneView, placeholder, THINGS } from "../src/telegram/phone.ts";
import { MEDIA } from "../src/telegram/telegram.ts";
import { rig, type Rig, plain, tick, until } from "./telegram-line-rig.ts";

const quiet = () => tick(220);
type Button = { text: string; callback_data: string };
const buttons = (m: { reply_markup?: any }): Button[] => (m.reply_markup?.inline_keyboard ?? []).flat();
const about = (r: Rig, name: string) => r.phone().filter((m) => m.text?.startsWith(`${name}\n`));
const shown = async (r: Rig, name: string, ok: (t: string, b: string[]) => boolean, what: string) => {
  const now = () => about(r, name).at(-1);
  await until(() => Boolean(now() && ok(now()!.text!, buttons(now()!).map((b) => b.text))), what);
  return now()!;
};
const word = async (r: Rig, text: string) => until(() => r.phone().some((m) => m.text === text), text);
const ask = (o: Partial<CustomerAsk> = {}) => ({ ask: "ask_1", customer: "a1", name: "Rina", way: "account", v: 1, wroteAt: 1, said: "Ongkir ke Bandung brp kak", state: "waiting", why: "first", until: 9e15, key: "abcdefghijkl", ...o }) as CustomerAsk & { key: string };
/** Small words that stand in nearly every English sentence and in no Indonesian one. */
const ENGLISH = /\b(?:the|a|an|is|are|was|to|of|and|or|you|your|it|its|they|them|their|that|this|what|when|was|were|has|have|so|in|on|for|not|no|sent|reply|answer|from|here|there)\b|’(?:ll|ve|m|t|s)\b|n't\b/i;
const isIndonesian = (text: string, but: readonly string[] = []) => {
  const left = [...but, "Reply to messages", "Chat Automation", "Liner Code"].reduce((s, x) => s.split(x).join(" "), text);
  assert.doesNotMatch(left, ENGLISH, text);
};

/** An ask of every kind the phone can show, by what is told apart in it. */
function* kinds(): Generator<Partial<CustomerAsk> & { near?: string; doubt?: true; cut?: true }> {
  const whys: CustomerWhy[] = ["first", "topic", "unknown", "media", "unsure", "yours", "many", "limit", "failed"];
  const states: CustomerAskState[] = ["waiting", "sending", "sent", "unsure", "mine", "answered", "replaced", "late"];
  for (const way of ["account", "bot"] as const) {
    for (const why of whys) for (const draft of [undefined, "85.000 kak"]) yield { way, why, ...(draft ? { draft } : {}) };
    for (const topic of ["refund", "complaint", "discount", "person"] as const) yield { way, why: "topic", topic, draft: "Oke kak" };
    for (const more of [undefined, "grosir"]) yield { way, why: "topic", topic: "more", ...(more ? { more } : {}) };
    for (const state of states) for (const extra of [{}, { kept: "ans_1" }, { trouble: "The answer wasn't kept: it is about their own order, number or address. You can add it without that under Knowledge." }]) yield { way, state, draft: "85.000 kak", sent: { text: "85.000 kak", at: 1, by: "you" }, ...extra };
    for (const passedOn of [undefined, true, 1, 2] as const) for (const media of [["photo"], ["photo", "photo", "voice message"], ["sticker", "file", "contact"]]) yield { way, why: "media", said: "", media, ...(passedOn ? { passedOn } : {}) };
    yield { way, why: "media", about: [{ media: "photo" }] };
    yield { way, about: [{ text: "Tas kanvas 250rb" }, { media: "video message" }] };
    yield { way, held: "paused" };
    yield { way, held: "off" };
    yield { way, draft: "Oke", odd: ["8820011", "a value in Vault"] };
    yield { way, tookBack: true, said: "" };
    yield { way, why: "unknown", question: "Apakah bisa COD?" };
    yield { way, draft: "Oke", cut: true, doubt: true, near: "21:05 (Asia/Jakarta)" };
    for (const note of ["Its model gave no reply that could be used.", "Its model's plan is used up for now.", "The reply couldn't be written."]) yield { way, why: "limit", note };
  }
}

test("Every message the phone can show is Indonesian from end to end, within Telegram's length, with the same buttons for the same presses", () => {
  let n = 0;
  for (const o of kinds()) {
    const [en, id] = [phoneView(ask(o)), phoneView(ask(o), "id")];
    isIndonesian(id.text, ["85.000 kak"]);
    assert.ok(id.text.length <= TELEGRAM_TEXT_MAX);
    assert.deepEqual(buttons(id).map((b) => b.callback_data), buttons(en).map((b) => b.callback_data), "what a press does is no matter of language");
    assert.deepEqual(id.entities.map((e) => e.type), en.entities.map((e) => e.type));
    for (const e of id.entities) assert.ok(e.offset + e.length <= id.text.length);
    for (const b of buttons(id)) assert.ok(["Kirim", "Ubah", "Saya balas sendiri", "Jangan balas"].includes(b.text) && Buffer.byteLength(b.text) <= 30, b.text);
    n++;
  }
  assert.ok(n > 100, String(n));
  assert.deepEqual(buttons(phoneView(ask({ draft: "D" }), "id")).map((b) => b.text), ["Kirim", "Ubah", "Saya balas sendiri"]);
  assert.deepEqual(buttons(phoneView(ask({ draft: "D", way: "bot" }), "id")).map((b) => b.text), ["Kirim", "Ubah", "Jangan balas"]);
  assert.deepEqual([forgetButton("id"), forgetButton()], ["Jangan diingat", "Don’t remember"]);
  assert.deepEqual([forgotten("Rina", "id"), forgotten("Rina")], ["✓ Terkirim ke Rina. Saya tidak akan mengingatnya.", "✓ Sent to Rina. I won’t remember it."]);
  // A reply too long to show is still not to be sent from there, however long the words round it are.
  const long = phoneView(ask({ draft: "x".repeat(TELEGRAM_TEXT_MAX), said: "y".repeat(2000) }), "id");
  assert.ok(long.text.length <= TELEGRAM_TEXT_MAX && long.text.includes("Balasannya terlalu panjang"));
  assert.deepEqual(buttons(long).map((b) => b.text), ["Ubah", "Saya balas sendiri"]);
  assert.equal(placeholder("Rina", "id"), "Balasan kamu ke Rina");
  assert.ok(placeholder("x".repeat(60), "id").length <= 64);
});

test("What a customer sent is counted the Indonesian way, and every kind of thing Telegram can bring has its word", () => {
  const line = (media: string[], o: Partial<CustomerAsk> = {}) => phoneView(ask({ why: "media", said: "", media, ...o }), "id").text;
  assert.match(line(["photo", "photo", "voice message"]), /^Rina\n\(2 foto, pesan suara\)\n\nPelanggan mengirim 2 foto dan 1 pesan suara, dan itu tidak bisa saya lihat\. Apa yang harus saya sampaikan ke Rina\?$/);
  assert.match(line(["photo"]), /\n\(foto\)\n\nPelanggan mengirim foto, dan itu/);
  assert.match(line(["photo", "video"]), /Pelanggan mengirim foto dan video, dan itu/);
  assert.match(line(["photo", "sticker", "file"]), /Pelanggan mengirim foto, stiker, dan file, dan itu/);
  assert.match(line(["photo", "photo", "photo"], { passedOn: 2 }), /Pelanggan mengirim 3 foto: 2 yang terbaru ada di atas\. Saya tidak bisa melihatnya\./);
  for (const w of new Set([...MEDIA.map(([, w]) => w), "message with no words in it", "message"])) {
    assert.ok(THINGS[w], `${w} has its words in phone.ts`);
    isIndonesian(line([w]));
  }
});

test("A customer's name, their words and the bot's reply are never taken for words of Liner's", () => {
  for (const name of ["That one is over.", "the reply", "They sent a photo", "photo", "{0}", "{1} {0}", "$& $1"]) {
    const v = phoneView(ask({ name, said: "Send\nThey wrote again. Look at the new reply.", draft: "Not answered", why: "unsure" }), "id");
    assert.deepEqual(v.entities.slice(0, 2).map((e) => v.text.slice(e.offset, e.offset + e.length)), [name, "Send\nThey wrote again. Look at the new reply."]);
    assert.ok(v.text.includes("\n\nNot answered\n\nPeriksa yang ini sebelum kamu kirim."), v.text);
    assert.equal(outcome(ask({ name, state: "sent" }), "id"), `Terkirim ke ${name}`);
    assert.equal(outcome(ask({ name, state: "sent" })), `Sent to ${name}`);
  }
  const q = phoneView(ask({ why: "unknown", question: "It didn’t go. Really?" }), "id").text;
  assert.ok(q.includes("Jawaban kamu akan saya ingat untuk: “It didn’t go. Really?”"), q);
});

test("Every line the owner is told there, and every trouble, has its Indonesian, short enough for Telegram's pop-up", () => {
  const refused = ["It's on its way already.", "It’s on its way.", "Something was sent to Rina already.", "Over 24 hours have passed since they wrote, and Telegram takes no reply after that. Write to them in Telegram yourself.", "They took back what they wrote, so there is nothing to answer.", "Write what to send first.", "That is too long: Telegram takes 4096 characters, and this is 5000.", "The bot may not answer in your Telegram account yet. Turn on Reply to messages for it, in Telegram's Chat Automation.", "The bot isn't connected to your Telegram account now, so nothing can be sent. Add it again in Telegram's Chat Automation.", "That answer was changed since, so it stays. You can remove it under Knowledge in its settings.", "It couldn't be saved. Nothing was sent."];
  for (const x of [...Object.values(PHONE), MAY_HAVE, ...refused]) {
    const to = say(x, "id");
    assert.notEqual(to, x);
    isIndonesian(to, ["Rina"]);
    // What answers a press is cut at 200 there.
    if (!/^(?:Hi!|I only send)/.test(x)) assert.ok(to.length <= 200, `${to.length}: ${to}`);
    assert.equal(say(x, "en"), x);
  }
  const trouble = [...Object.values(TROUBLE), diskTrouble(Object.assign(new Error("full"), { code: "ENOSPC" })), phoneOff(true, "tide_bot"), phoneOff(false, "tide_bot"), "Telegram can't be reached now, so nothing was sent. Try again.", "Telegram asks to wait 30 seconds. Nothing was sent yet.", "Rina has blocked the bot or left Telegram, so nothing was sent.", "Telegram didn't take it, so nothing was sent. It says: MESSAGE_TOO_LONG", "The answer wasn't kept: it has their name in it. You can add it without the name under Knowledge.", "The answer wasn't kept: it is about their own order, number or address. You can add it without that under Knowledge.", "The answer wasn't kept: it speaks of a day like tomorrow, which is another one next week. You can add it with the date under Knowledge.", "The answer wasn't kept: it names a date without its month, and that date comes again next month. You can add it with the month under Knowledge."];
  for (const x of trouble) isIndonesian(say(x, "id"), ["Rina", "MESSAGE_TOO_LONG", "BotFather"]);
  const gone = say("Liner Code didn’t hear from Telegram from Mon 09:10 to Wed 18:02. Telegram keeps messages for one day, so some customers may have to write again. Look in your own Telegram for who wrote.", "id");
  assert.equal(gone, "Liner Code tidak mendapat kabar dari Telegram dari Sen 09.10 sampai Rab 18.02. Telegram menyimpan pesan selama satu hari, jadi beberapa pelanggan mungkin harus menulis lagi. Lihat di Telegram kamu sendiri siapa saja yang menulis.");
});

test("A sentence put together where it is said is looked up with its gaps open, one file's own words first, and is English to the letter without the language", () => {
  const phone = sayIn("id", "engine/src/telegram/phone.ts");
  assert.equal(phone`Sent to ${"Rina"}`, "Terkirim ke Rina");
  assert.equal(sayIn("id", "engine/src/other.ts")`Sent to ${"Rina"}`, "Dikirim ke Rina", "everybody else's word for it");
  assert.equal(phone`Nobody wrote this down for ${"Rina"} yet.`, "Nobody wrote this down for Rina yet.");
  for (const l of [undefined, "en", "xx" as never] as const) assert.equal(sayIn(l, "engine/src/telegram/phone.ts")`Sent to ${"{0}"}. ${3}`, "Sent to {0}. 3");
});

test("From the phone in Indonesian a reply is sent, changed and answered as in English, and each answer there is Indonesian", async () => {
  const r = await rig();
  try {
    await r.call("settings.save", { language: "id" });
    const b = await r.connected();
    await word(r, "Hai, sekarang saya kenal kamu. Kalau ada pelanggan menulis, balasannya saya tunjukkan ke kamu di sini dulu.");
    r.box.draft = (a) => (/COD/.test(a.said.at(-1)!.text) ? { topic: "plain", why: "unknown", question: "Apakah bisa COD?", tokens: 1 } : plain("85.000 kak"));
    r.tg.say({ from: "Rina", text: "Brp harganya kak" });
    r.tg.say({ from: "Dimas", text: "Bisa COD?" });
    const m = await shown(r, "Rina", (_, x) => x.length === 3, "Rina's");
    const d = await shown(r, "Dimas", (_, x) => x.length === 1, "Dimas's");
    assert.equal(d.text, "Dimas\nBisa COD?\n\nSaya tidak tahu soal ini. Apa yang harus saya sampaikan ke Dimas?\nJawaban kamu akan saya ingat untuk: “Apakah bisa COD?”");
    r.tg.press({ button: "Ubah", message: m.message_id });
    await word(r, "Tulis persis seperti yang mau kamu kirim.");
    const prompt = r.phone().find((x) => x.text?.startsWith("Tulis persis"))!;
    assert.deepEqual(prompt.reply_markup, { force_reply: true, input_field_placeholder: "Balasan kamu ke Rina" });
    await quiet();
    r.tg.say({ from: "owner", reply: prompt.message_id, text: "80.000 aja kak" });
    await word(r, "✓ Terkirim ke Rina");
    r.tg.say({ from: "owner", reply: prompt.message_id, text: "satu lagi" });
    await word(r, "Sudah ada yang dikirim ke Rina.");
    r.tg.say({ from: "owner", reply: d.message_id, text: "Bisa kak, khusus Jakarta" });
    await word(r, "✓ Terkirim ke Dimas, dan saya akan mengingatnya");
    const kept = r.phone().find((x) => x.text?.startsWith("✓ Terkirim ke Dimas"))!;
    assert.deepEqual(buttons(kept).map((x) => x.text), ["Jangan diingat"]);
    await quiet();
    r.tg.press({ button: "Jangan diingat", message: kept.message_id });
    await word(r, "✓ Terkirim ke Dimas. Saya tidak akan mengingatnya.");
    r.tg.say({ from: "owner", text: "halo?" });
    await word(r, "Saya hanya mengirim yang kamu tulis sebagai balasan ke salah satu pesan saya tentang pelanggan. Yang ini tidak dikirim ke siapa pun.");
    r.tg.press({ message: m.message_id, data: "AAAAAAAAAAAA:1:s" });
    await until(() => r.tg.of("answerCallbackQuery").at(-1)?.params.text === "Yang itu sudah selesai.", "a press on nothing");
    assert.deepEqual(r.sent().map((x) => x.text), ["80.000 aja kak", "Bisa kak, khusus Jakarta"]);
    // What is kept, and what the window is sent, stays the engine's English.
    assert.ok(!r.cards(b.id).some((a) => /Terkirim|Tidak/.test(`${a.note ?? ""}${a.trouble ?? ""}`)));
  } finally {
    await r.end();
  }
});

test("Another language chosen while asks wait changes the messages that are there, sends no new one, and holds for an engine that starts later", async () => {
  const r = await rig();
  try {
    const b = await r.connected();
    r.tg.say({ from: "Rina", text: "Brp kak" });
    r.tg.say({ from: "Dimas", text: "Halo" });
    const m = await shown(r, "Rina", (_, x) => x.length === 3, "Rina's");
    await shown(r, "Dimas", (_, x) => x.length === 3, "Dimas's");
    r.tg.press({ button: "Send", message: (await shown(r, "Dimas", () => true, "it")).message_id });
    await shown(r, "Dimas", (t) => t.endsWith("Sent to Dimas"), "it went");
    await quiet();
    const [new0, edits0] = [r.phone().length, r.tg.of("editMessageText").length];
    await r.call("settings.save", { language: "id" });
    const now = await shown(r, "Rina", (_, x) => x[0] === "Kirim", "it is said anew");
    assert.equal(now.message_id, m.message_id);
    await quiet();
    assert.deepEqual([r.phone().length, r.tg.of("editMessageText").length], [new0, edits0 + 1], "one message changed, none came");
    // Saved again, or another setting: nothing to say.
    await r.call("settings.save", { language: "id" });
    await r.call("settings.save", { keepAwake: false });
    await quiet();
    assert.equal(r.tg.of("editMessageText").length, edits0 + 1);
    // What is long done keeps the words it ended with, however often what is there is looked over.
    for (let i = 0; i < 3; i++) (r.t["look30"](), await tick(60));
    assert.equal(r.tg.of("editMessageText").length, edits0 + 1);
    assert.ok(about(r, "Dimas").at(-1)!.text!.endsWith("Sent to Dimas"));
    // Its button still sends, by the words it was shown with.
    r.tg.press({ button: "Kirim", message: m.message_id });
    await shown(r, "Rina", (t, x) => t.endsWith("Terkirim ke Rina") && !x.length, "it went");
    assert.equal(r.sent().length, 2);
    // Chosen while no line ran here: said anew as the next engine starts.
    r.tg.say({ from: "Sari", text: "Ready?" });
    await shown(r, "Sari", (_, x) => x[0] === "Kirim", "Sari's");
    await quiet();
    r.crash();
    r.store.setSettings({ language: "en" });
    r.store.flush();
    const n = r.phone().length;
    const edits = r.tg.of("editMessageText").length;
    r.again();
    await shown(r, "Sari", (_, x) => x[0] === "Send", "in English again");
    await quiet();
    r.t["look30"]();
    await quiet();
    assert.deepEqual([r.phone().length, r.tg.of("editMessageText").length], [n, edits + 1]);
    assert.equal(r.cards(b.id).filter((a) => a.state === "waiting").length, 1);
  } finally {
    await r.end();
  }
});

test("A shop's own bot greets in Indonesian from the start when the app is, and keeps the words the person wrote", async () => {
  const r = await rig();
  try {
    await r.call("settings.save", { language: "id" });
    const b = await r.connected({ way: "bot" });
    assert.equal(r.bot(b.id).telegram!.welcome, say(TELEGRAM_WELCOME, "id"));
    isIndonesian(r.bot(b.id).telegram!.welcome!);
    await r.call("telegram.update", { botId: b.id, welcome: "Selamat datang di Toko Laut" });
    await r.call("settings.save", { language: "en" });
    assert.equal(r.bot(b.id).telegram!.welcome, "Selamat datang di Toko Laut");
    await r.call("telegram.update", { botId: b.id, welcome: "" });
    assert.equal(r.bot(b.id).telegram!.welcome, TELEGRAM_WELCOME);
  } finally {
    await r.end();
  }
});

test("On the phone the bot speaks of itself as saya throughout, no sentence says twice that it can't see a thing, and a right-to-left name never starts one", () => {
  const text = (o: Partial<CustomerAsk>) => phoneView(ask({ ...o }), "id").text;
  assert.match(text({ draft: "D", why: "unsure", odd: ["Rp15.000"] }), /\nTidak ada di pengetahuan saya: Rp15\.000\. Periksa dulu sebelum mengirim\.$/);
  assert.match(text({ why: "media", about: [{ media: "message it can't read" }] }), /\nMembalas pesan jenis lain\n[\s\S]*\nPelanggan membalas pesan jenis lain yang tidak bisa saya lihat\. /);
  assert.equal(outcome(ask({ name: "محمد", state: "mine" }), "id"), "Kamu yang menangani محمد");
  assert.match(text({ draft: "D", ...{ near: "Fri 21:05" } }), /\nTelegram menerima balasan sampai Jum 21\.05\.$/);
  for (const o of kinds()) assert.doesNotMatch(phoneView(ask(o), "id").text, /-nya\b|pengetahuannya|yang tidak bisa saya \p{L}+ yang tidak bisa/u);
});

test("A press that can't be done, and the day nobody heard from Telegram, are told on the phone in Indonesian too", async () => {
  const r = await rig();
  try {
    await r.call("settings.save", { language: "id" });
    await r.connected();
    r.tg.say({ from: "Rina", text: "Brp kak" });
    const m = await shown(r, "Rina", (_, x) => x.length === 3, "Rina's");
    // Between the message on the phone and the press the bot was taken out of the owner's account.
    const send = r.t["send"];
    r.t["send"] = () => {
      throw new Error("The bot isn't connected to your Telegram account now, so nothing can be sent. Add it again in Telegram's Chat Automation.");
    };
    r.tg.press({ button: "Kirim", message: m.message_id });
    await until(() => Boolean(r.tg.of("answerCallbackQuery").at(-1)?.params.text), "it says why");
    isIndonesian(String(r.tg.of("answerCallbackQuery").at(-1)!.params.text));
    r.t["send"] = send;
    const [l] = r.t["lines"].values();
    r.t["missed"](l, Date.now() - 3 * 86_400_000, Date.now());
    await until(() => r.phone().some((x) => x.text?.startsWith("Liner Code tidak mendapat kabar dari Telegram dari ")), "the days nobody heard");
    isIndonesian(r.phone().at(-1)!.text!);
  } finally {
    await r.end();
  }
});
