/*
  A bot's own files when they are damaged or can't be opened (engine/src/bot-memory.ts keptFile): what it remembers, its skills, the
  answers it gives customers and which of its files are for them. None is ever written over by the next save.
  Run with `node --test engine/test/bot-memory-file.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Bot, BotSkill } from "../../contracts/src/index.ts";
import type { McpResult } from "../src/agent-tools.ts";
import { addBotLine, botDir, botMemory, rawBotMemory } from "../src/bot-memory.ts";
import { botSkills } from "../src/bot-skills.ts";
import { say } from "../src/say.ts";
import { botAnswers, customersFiles, putAnswer, setForCustomers } from "../src/telegram/knowledge.ts";
import { boot, fake, makeBot, until, type Engine } from "./bots-stand-in.ts";
import { rig, tick } from "./telegram-line-rig.ts";

const said = (r: McpResult) => r.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
const fileOf = (e: Engine, b: Bot, name: string) => join(botDir(e.home, b.id), name);
/** Three characters off its end, as a hand's edit or a sync tool may leave it. */
const damage = (file: string) => {
  const was = readFileSync(file, "utf8");
  writeFileSync(file, was.slice(0, -3));
  return was.slice(0, -3);
};
const notices = (e: Engine, b: Bot) => e.store.timeline(b.threadId).flatMap((x) => (x.kind === "notice" ? [x.text] : []));
/** Whether this run may read a file nobody may: root may, and then nothing here can be shut. */
const root = process.getuid?.() === 0;

test("A damaged memory file is put aside, never written over: the bot goes on with the copy from before, and its chat says so once", async () => {
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e);
    for (let i = 0; i < 30; i++) addBotLine(e.home, b.id, { text: `Fact number ${i}.`, by: "you" }, "you");
    const file = fileOf(e, b, "memory.json");
    const was = damage(file);
    assert.match(said(await e.bots.call(b.threadId, "bot_remember", { fact: "The tide feed is slow." })), /Remembered/);
    assert.equal(readFileSync(`${file}.broken`, "utf8"), was, "all of the damaged file is there");
    const lines = botMemory(e.home, b.id).lines.map((l) => l.text);
    assert.deepEqual([lines.length, lines[0], lines.at(-1)], [30, "Fact number 0.", "The tide feed is slow."], "but for the last change before it");
    assert.equal(notices(e, b).length, 1);
    assert.match(notices(e, b)[0], /^The file with Keel's memory was damaged and is kept aside as memory\.json\.broken\. Keel goes on with the copy from before the last change/);
    // Damaged again, the first one put aside stays too.
    damage(file);
    assert.equal(botMemory(e.home, b.id).lines.length, 29);
    assert.equal(botMemory(e.home, b.id).lines.length, 29, "read twice before anything is saved");
    assert.equal(readdirSync(botDir(e.home, b.id)).filter((n) => n.startsWith("memory.json.broken")).length, 2);
    assert.equal(readFileSync(`${file}.broken`, "utf8"), was);
    assert.equal(notices(e, b).length, 2);
  } finally {
    f.restore();
  }
});

test("A memory file with no copy from before is put aside too, and one that can't be opened is left alone: nothing is remembered over it, and no move leaves it behind", { skip: root }, async () => {
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e);
    addBotLine(e.home, b.id, { text: "Ships on Fridays.", by: "you" }, "you");
    const file = fileOf(e, b, "memory.json");
    const was = damage(file);
    addBotLine(e.home, b.id, { text: "Weeks start on Monday.", by: "you" }, "you");
    assert.equal(readFileSync(`${file}.broken`, "utf8"), was);
    assert.match(notices(e, b)[0], /no older copy, so it starts empty/);

    const whole = readFileSync(file, "utf8");
    chmodSync(file, 0o000);
    try {
      const r = await e.bots.call(b.threadId, "bot_remember", { fact: "The tide feed is slow." });
      assert.equal(r.isError, true);
      assert.match(said(r), /can't be read right now, so nothing was changed/);
      assert.throws(() => rawBotMemory(e.home, b.id), /can't be read right now/);
      // A turn still goes, without what it remembers.
      await e.call("thread.send", { id: b.threadId, text: "Hello" });
      await until(() => f.texts.length === 1 && !e.runtime.isRunning(b.threadId), "it answered");
      assert.doesNotMatch(f.opened.at(-1)!.soul ?? "", /Weeks start/);
    } finally {
      chmodSync(file, 0o600);
    }
    assert.equal(readFileSync(file, "utf8"), whole);
    assert.deepEqual(botMemory(e.home, b.id).lines.map((l) => l.text), ["Weeks start on Monday."]);
  } finally {
    f.restore();
  }
});

test("Damaged skills and answers for customers are put aside the same way, and a damaged list of files for customers lets no file in", async () => {
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e);
    for (const name of ["One", "Two", "Three"]) await e.call<BotSkill[]>("bots.saveSkill", { id: b.id, name, when: "asked", text: "Do it." });
    const skills = damage(fileOf(e, b, "skills.json"));
    await e.call("bots.saveSkill", { id: b.id, name: "Four", when: "asked", text: "Do it." });
    assert.deepEqual(botSkills(e.home, b.id).map((s) => s.name), ["One", "Two", "Four"]);
    assert.equal(readFileSync(fileOf(e, b, "skills.json.broken"), "utf8"), skills);

    for (const q of ["Is there parking?", "Do you ship abroad?", "Are you open on Sunday?"]) putAnswer(e.home, b.id, { q, a: "Yes." });
    const answers = damage(fileOf(e, b, "answers.json"));
    putAnswer(e.home, b.id, { q: "Do you gift wrap?", a: "Yes." });
    assert.deepEqual(botAnswers(e.home, b.id).map((x) => x.q), ["Is there parking?", "Do you ship abroad?", "Do you gift wrap?"]);
    assert.equal(readFileSync(fileOf(e, b, "answers.json.broken"), "utf8"), answers);

    for (const name of ["Prices.txt", "Diary.txt"]) await e.call("bots.addFile", { id: b.id, name, data: Buffer.from("Words.").toString("base64") });
    for (const name of ["Prices.txt", "Diary.txt"]) setForCustomers(e.home, b.id, name, true);
    setForCustomers(e.home, b.id, "Diary.txt", false);
    damage(fileOf(e, b, "files-customers.json"));
    assert.deepEqual(customersFiles(e.home, b.id), [], "no older list is read, which had the diary in it");
    assert.ok(!existsSync(fileOf(e, b, "files-customers.json.bak")));
    assert.ok(existsSync(fileOf(e, b, "files-customers.json.broken")));
    assert.equal(notices(e, b).length, 3);
  } finally {
    f.restore();
  }
});

test("A bot that answers customers by itself shows every reply first once its answers were damaged, says so, and goes back to it only by the person's press", async () => {
  // As its knowledge stands with each reply, so what the older copy brings back is what it would tell.
  const r = await rig({ model: (o) => JSON.stringify({ topic: "plain", more: null, reply: /Rp 20\.000/.test(o.system) ? "Rp 20.000 kak" : "Rp 25.000 kak", sources: [1], question: null }) });
  try {
    const b = await r.connected();
    await r.call("telegram.update", { botId: b.id, mode: "self" });
    const { answers } = await r.call<{ answers: { id: string }[] }>("bots.saveAnswer", { id: b.id, q: "Berapa harga kopi susu?", a: "Rp 20.000 kak" });
    await r.call("bots.saveAnswer", { id: b.id, answer: answers[0].id, q: "Berapa harga kopi susu?", a: "Rp 25.000 kak" });
    r.tg.say({ from: "Rina", text: "Kopi susu berapa kak?" });
    await until(() => r.sent().length === 1, "an easy one goes by itself");
    assert.equal(r.sent()[0].text, "Rp 25.000 kak");
    const before = r.bot(b.id).version;
    damage(join(botDir(r.home, b.id), "answers.json"));
    r.tg.say({ from: "Dewi", text: "Kopi susu brp?" });
    const card = await r.card(b.id, (a) => a.name === "Dewi" && a.state === "waiting");
    assert.equal(card.draft, "Rp 20.000 kak", "the older copy has the older price");
    await tick(200);
    assert.equal(r.sent().length, 1, "and nobody was told it");
    assert.deepEqual([r.bot(b.id).telegram!.mode, r.bot(b.id).version], ["show", before + 1], "its chat is told how its customers stand now");
    const said = r.store.timeline(b.threadId).flatMap((x) => (x.kind === "notice" ? [x.text] : []));
    assert.equal(said.length, 1);
    assert.match(said[0], /^The file with Rook's answers for customers was damaged and is kept aside as answers\.json\.broken\. Rook goes on with the copy from before the last change: look whether something is missing\. Rook now shows you every reply to a customer first, until you have looked and turned on Answer easy ones by itself again, under Telegram in its settings\.$/);
    // Said whole in Indonesian too, with the switch by its name there.
    assert.match(say(said[0], "id"), /^File jawaban untuk pelanggan milik Rook rusak dan disisihkan sebagai answers\.json\.broken\. Rook lanjut dengan salinan dari sebelum perubahan terakhir: periksa apakah ada yang hilang\. Sekarang Rook menunjukkan setiap balasan untuk pelanggan ke kamu dulu, sampai kamu sudah memeriksanya dan menyalakan lagi Jawab sendiri yang mudah, di Telegram pada pengaturannya\.$/);
    r.again();
    assert.equal(r.bot(b.id).telegram!.mode, "show", "also after a restart");
    await r.call("telegram.update", { botId: b.id, mode: "self" });
    r.tg.say({ from: "Sari", text: "Kopi susu berapa?" });
    await until(() => r.sent().length === 2, "once the person turned it on");
    // Damage to anything else leaves how it answers as it is, and so does this one for a bot that showed them already.
    await r.call("bots.saveSkill", { id: b.id, name: "One", when: "asked", text: "Do it." });
    await r.call("bots.saveSkill", { id: b.id, name: "Two", when: "asked", text: "Do it." });
    damage(join(botDir(r.home, b.id), "skills.json"));
    await r.call("bots.skills", { id: b.id });
    assert.equal(r.bot(b.id).telegram!.mode, "self");
    await r.call("telegram.update", { botId: b.id, mode: "show" });
    await r.call("bots.saveAnswer", { id: b.id, q: "Buka jam berapa?", a: "Jam 8 kak" });
    damage(join(botDir(r.home, b.id), "answers.json"));
    await r.call("bots.knowledge", { id: b.id });
    const last = r.store.timeline(b.threadId).findLast((x) => x.kind === "notice");
    assert.ok(last?.kind === "notice" && last.text.endsWith("look whether something is missing."), "nothing changed for it, so nothing is said of it");
  } finally {
    await r.end();
  }
});
