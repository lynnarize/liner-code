/*
  Which language the person reads their bots in (bot-words.ts languageLine and languageAgain, runtime.ts languageFor). All a bot is told
  is English, so it is told once as it opens whose language it writes in, and again in a line wherever a turn starts with other words
  than the person's: a routine, a wait, another bot, what came back from work, an app's card, the conversation told again. Every prompt
  here is the one Claude Code (faked) was really sent. Run with `node --test engine/test/bots-language.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bot, Language } from "../../contracts/src/index.ts";
import { chatSoul, groupSoul, helperSoul, languageAgain, planHelperSoul, seatSoul, workSoul, writtenIn } from "../src/bot-words.ts";
import { ResumeFailed } from "../src/providers/types.ts";
import { rig as appsRig } from "./apps-rig.ts";
import { addProject, boot, fake, makeBot, repo, tick, until } from "./bots-stand-in.ts";
import { addRoutine, dueNow, ended, rig } from "./bots-wakes-rig.ts";

const NAME = { en: "English", id: "Indonesian" } as const;
const BOTH: Language[] = ["en", "id"];
const spoke = (l: Language) => languageAgain(l, { spoke: true });
const silent = (l: Language) => languageAgain(l, { spoke: false });
const times = (text: string, of: string) => text.split(of).length - 1;

test("A bot, its work, a group's lead, a seat and both helpers are each told once whose language to write in, with the app's as the last to go by, and nothing else they are told changes with it", () => {
  const bot = { name: "Keel", job: "Look after the tests.", limit: "shows" as const };
  const n = (t: string) => t;
  const members = [{ name: "Keel", job: "", limit: "shows" as const }, { name: "Cove", job: "", limit: "reads" as const }];
  const all = (language?: Language): Record<string, string> => ({
    chat: chatSoul(bot, { name: n, memory: [], language }),
    group: groupSoul(bot, { group: { name: "Login" }, project: "tides", name: n, memory: [], members, helper: true, language }),
    seat: seatSoul(bot, { group: { name: "Login" }, lead: "Cove", project: "tides", name: n, memory: [], members, helper: true, recent: [], language }),
    work: workSoul(bot, { language }),
    helper: helperSoul({ lead: "Keel", group: { name: "Login" }, language }),
    planHelper: planHelperSoul({ lead: "Keel", language }),
  });
  const [none, en, id] = [all(), all("en"), all("id")];
  for (const k of Object.keys(en)) {
    const line = en[k].split("\n\n").filter((p) => p.startsWith("Language: "));
    assert.equal(line.length, 1, k);
    assert.match(line[0], /until they have written, English, which their app is set to\./, k);
    assert.match(line[0], /Names, code and commands stay as they are/, k);
    assert.equal(none[k], en[k], `${k}: unset is English`);
    assert.equal(id[k], en[k].replace("until they have written, English,", "until they have written, Indonesian,"), `${k}: the one word`);
  }
  for (const k of ["chat", "group", "seat"]) assert.match(en[k], /in the language your job or a routine's own words name\. Where none is named, use the one the person writes in/, k);
  for (const k of ["chat", "group", "seat"]) assert.match(en[k], /all they read from you: messages, questions and their answers, titles, plans, and what you keep in memory/, k);
  // Who works from a brief sees nothing of how the person writes, so the brief says it, and what a project is written in stays.
  for (const k of ["chat", "group"]) assert.match(en[k], /Say in every brief which language its report is to be in\./, k);
  assert.doesNotMatch(en.seat, /in every brief/);
  assert.match(en.work, /in the language the brief or the job names/);
  for (const k of ["helper", "planHelper"]) assert.match(en[k], /in the language the brief names/, k);
  for (const k of ["work", "helper", "planHelper"]) assert.match(en[k], /what you write in the project's files keeps the language those have/, k);
});

test("A new bot's hello is told to be in the app's language, as nobody has written yet, whichever kind of bot it is", async () => {
  for (const language of BOTH) {
    const f = fake();
    try {
      const e = boot();
      await e.call("settings.save", { language });
      const b = await e.call<Bot>("bots.create", { name: "Keel", face: { shape: "round", tint: "teal" }, agent: "@claude:claude-opus-5-5" });
      await until(() => f.texts.length === 1, "it says hello");
      assert.match(f.texts[0].text, /^\(From Liner Code, not the person: you were just made/);
      assert.ok(f.texts[0].text.endsWith(`\n\n${silent(language)}`), f.texts[0].text);
      assert.match(silent(language), new RegExp(`hasn't written here yet, so write to them in ${NAME[language]}, .* unless your job names another language`));
      assert.match(String(f.opened[0].soul), new RegExp(`until they have written, ${NAME[language]},`));
      // Their own words start the next one: nothing is said behind them.
      await until(() => !e.runtime.isRunning(b.threadId), "and is done");
      await e.runtime.send(b.threadId, "Jaga tes saya ya");
      assert.equal(f.texts.at(-1)!.text, "Jaga tes saya ya");
    } finally {
      f.restore();
    }
  }
});

test("A routine, a wait, another bot's message, its answer and what came back from work each end with the line on the person's language, once", async () => {
  for (const language of BOTH) {
    const r = await rig((text, sink) => sink.text(/another of the person's bots, wrote to you/.test(text) ? "The login tests." : "OK."));
    const { e, f, bot } = r;
    try {
      await e.call("settings.save", { language });
      const cove = await makeBot(e, { name: "Cove" });
      for (const b of [bot, cove]) await e.runtime.send(b.threadId, "Halo");
      const sent = (re: RegExp) => f.texts.filter((x) => re.test(x.text)).map((x) => x.text);
      const routine = await addRoutine(e, bot.id);
      await dueNow(r, routine.id);
      await ended(e, routine.id);
      await e.bots.call(bot.threadId, "bot_wait", { for: "the build ends", request: "Read the log." });
      e.bots.wakes.woke(e.store.botWaits.at(-1)!.id, "exit 1");
      await until(() => sent(/the wait you set/).length === 1 && !e.runtime.isRunning(bot.threadId), "the wait woke it");
      // Written in a turn the person began, as a bot's own chat does it.
      const plain = f.work;
      f.work = async (text, sink, ...rest) => {
        if (text !== "Ask Cove") return plain(text, sink, ...rest);
        await e.bots.call(bot.threadId, "bot_message", { to: "Cove", message: "Which tests are slow?" });
        sink.text("Asked.");
      };
      await e.runtime.send(bot.threadId, "Ask Cove");
      await until(() => sent(/^\(From Liner Code, not the person: Cove answered your message/).length === 1, "asked and answered");
      const p = await addProject(e, await repo());
      f.work = async (text, sink, ...rest) => {
        if (text !== "Look") return plain(text, sink, ...rest);
        await e.bots.call(bot.threadId, "bot_work", { id: "read", project: p.id, title: "Read it", brief: "Read the tests." });
        sink.text("Started.");
      };
      await until(() => !e.runtime.isRunning(bot.threadId), "free again");
      await e.runtime.send(bot.threadId, "Look");
      await until(() => sent(/a piece of work you started has come back/).length === 1, "and hears of it");
      for (const re of [/your routine “/, /the wait you set/, /another of the person's bots, wrote to you/, /Cove answered your message/, /a piece of work you started has come back/]) {
        const [text, ...more] = sent(re);
        assert.equal(more.length, 0, String(re));
        assert.ok(text.endsWith(`\n\n${spoke(language)}`), text);
        assert.equal(times(text, spoke(language)), 1, String(re));
      }
      assert.match(spoke(language), new RegExp(`the language your job or a routine names, else the one they write in, else ${NAME[language]}\\.`));
      // What the person wrote goes as they wrote it, and a brief is told by what its session opens with.
      for (const own of ["Halo", "Ask Cove", "Look", "Read the tests."]) assert.ok(f.texts.some((x) => x.text === own), own);
      const work = f.opened.find((x) => x.botWork)!;
      assert.match(String(work.soul), new RegExp(`in the language the brief or the job names\\. .* until they have written, ${NAME[language]},`));
    } finally {
      f.restore();
    }
  }
});

test("What came of an app's card tells the bot the person's language again", async () => {
  for (const language of BOTH) {
    const r = await appsRig();
    try {
      const b = await r.make();
      await r.withApps({ gmail: [b] });
      await r.call("settings.save", { language });
      await r.use(b, "GMAIL_SEND_EMAIL", { recipient_email: "ana@example.com", subject: "Friday", body: "Lunch?" });
      await r.press(b, r.asks(b)[0].id);
      await until(() => r.texts.length === 1, "the bot hears of it");
      assert.match(r.texts[0].text, /^\(From Liner Code, not the person: what came of a card of yours/);
      assert.ok(r.texts[0].text.endsWith(`\n\n${silent(language)}`), r.texts[0].text);
    } finally {
      await r.end();
    }
  }
});

test("A chat that starts fresh with the conversation so far is told the person's language behind that note, ahead of their own words, and once when a wake starts it", async () => {
  for (const language of BOTH) {
    const r = await rig();
    const { e, f, bot } = r;
    try {
      await e.call("settings.save", { language });
      await e.runtime.send(bot.threadId, "Halo, apa kabar?");
      await e.call("bots.update", { id: bot.id, job: "Watch the build." });
      await e.runtime.send(bot.threadId, "Terus?");
      const own = f.texts.at(-1)!.text;
      assert.match(own, /^This conversation started before this session/);
      assert.ok(own.endsWith(`</earlier>\n\n${spoke(language)}\n\nTerus?`), own);
      await e.call("bots.update", { id: bot.id, job: "Watch the build and the tests." });
      const routine = await addRoutine(e, bot.id);
      await dueNow(r, routine.id);
      await ended(e, routine.id);
      const woke = f.texts.at(-1)!.text;
      assert.match(woke, /^This conversation started before this session[\s\S]*<\/earlier>\n\n\(From Liner Code, not the person: your routine “/);
      assert.ok(woke.endsWith(`\n\n${spoke(language)}`), woke);
      assert.equal(times(woke, spoke(language)), 1);
    } finally {
      f.restore();
    }
  }
});

test("A fresh start of a bot's work says it for work, and an ordinary session is told nothing of any language", async () => {
  const f = fake();
  try {
    const e = boot();
    await e.call("settings.save", { language: "id" });
    const b = await makeBot(e);
    const p = await addProject(e, await repo());
    const plain = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5" });
    await e.runtime.send(plain.id, "Hello");
    const task = e.store.putTask({ id: "bt_1", botId: b.id, projectId: p.id, title: "Read it", brief: "Read the tests.", state: "working", at: Date.now(), threadId: plain.id } as never);
    const opened = f.opened.at(-1)!;
    assert.doesNotMatch(String(opened.soul), /Language: /);
    assert.doesNotMatch(f.texts.at(-1)!.text, /which their app|write to the person/);
    // The same session as a bot's work, its own of the tool's gone: it is told the conversation, and the language as work is.
    e.store.patchThread(plain.id, { work: { botId: b.id, taskId: task.id }, botVersion: 0 } as never);
    await e.runtime.send(plain.id, "Terus?");
    const text = f.texts.at(-1)!.text;
    assert.ok(text.endsWith(`</earlier>\n\n${languageAgain("id", { spoke: true, work: true })}\n\nTerus?`), text);
    assert.match(languageAgain("id", { spoke: true, work: true }), /in the language your brief or your job names, else the one they write in here, else Indonesian\./);
    // Its bot hears that it ended before the next test puts another tool in place.
    await until(() => f.texts.some((x) => /a piece of work you started has come back/.test(x.text)) && !e.runtime.isRunning(b.threadId), "its bot heard of it");
  } finally {
    f.restore();
  }
});

test("Another language in Settings opens a bot's chat again with it, going on where it was, and leaves an ordinary session open", async () => {
  const f = fake();
  try {
    const e = boot();
    const b = await makeBot(e);
    const p = await addProject(e, await repo());
    const plain = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5" });
    for (const id of [b.threadId, plain.id]) await e.runtime.send(id, "Hello");
    assert.equal(f.opened.length, 2);
    await e.call("settings.save", { language: "id" });
    for (const id of [b.threadId, plain.id]) await e.runtime.send(id, "And now?");
    await tick();
    assert.equal(f.opened.length, 3, "only the bot's opened again");
    assert.match(String(f.opened[2].soul), /until they have written, Indonesian,/);
    assert.equal(e.store.bot(b.id).version, b.version, "its job is what it was");
  } finally {
    f.restore();
  }
});

test("After a chat is started fresh a routine still writes in the language the person wrote before, whatever the app is set to, and is shown none of their words", async () => {
  for (const [app, words, told] of [["en", "Halo, tolong jaga tes saya ya, jangan sampai ada yang gagal", "Indonesian"], ["id", "Please look after my tests, and tell me what is slow", "English"]] as const) {
    const r = await rig();
    const { e, f, bot } = r;
    try {
      await e.call("settings.save", { language: app });
      await e.runtime.send(bot.threadId, words);
      const routine = await addRoutine(e, bot.id);
      await e.call("bots.freshChat", { id: bot.id });
      await dueNow(r, routine.id);
      await ended(e, routine.id);
      const woke = f.texts.at(-1)!.text;
      assert.match(woke, new RegExp(`\\n\\n\\(From Liner Code: the person hasn't written since this chat was started fresh, so write to them in the language your job or a routine names, else ${told}, as they wrote here before\\.[^\\n]*\\)$`));
      assert.ok(!woke.includes(words) && !/hasn't written here yet/.test(woke), woke);
      // Once they write again, theirs is what it goes by.
      await e.runtime.send(bot.threadId, "Lanjut");
      await dueNow(r, routine.id);
      await until(() => f.texts.at(-1)!.text.endsWith(spoke(app)), "the usual line again");
    } finally {
      f.restore();
    }
  }
  assert.deepEqual(["Berapa yang belum beres?", "How many are left to do for me?", "Merci, c'est parfait", "ok", ""].map(writtenIn), ["id", "en", undefined, undefined, undefined]);
  assert.match(languageAgain("id", { spoke: false, before: "Merci, c'est parfait" }), /else the one your memory is written in, else Indonesian, which their app is set to\./);
});

test("A bot whose tool lost its own session is told the language again behind the conversation it starts over with", async () => {
  const f = fake();
  try {
    const e = boot();
    await e.call("settings.save", { language: "id" });
    const b = await makeBot(e);
    f.work = async (_text, sink) => (sink.session("s1"), sink.text("OK."));
    await e.runtime.send(b.threadId, "Halo");
    await e.runtime.closeThread(b.threadId);
    let lost = true;
    f.work = async (_text, sink) => {
      if (lost && !(lost = false)) throw new ResumeFailed("gone");
      sink.session("s2");
      sink.text("OK.");
    };
    await e.runtime.send(b.threadId, "Terus?");
    assert.equal(f.texts.at(-2)!.text, "Terus?", "it tried its own session first");
    assert.ok(f.texts.at(-1)!.text.endsWith(`</earlier>\n\n${spoke("id")}\n\nTerus?`), f.texts.at(-1)!.text);
  } finally {
    f.restore();
  }
});
