/*
  What was picked on a bot's card when the person sends something else (engine/src/runtime.ts settleAsks, thread.send's `reply` in
  api.ts): the card is answered with it, the bot hears it ahead of their words in the same turn, and only what the engine itself has
  of the card counts. Also a card of a bot that moved away, which takes no answer here. Claude Code is faked (bots-stand-in.ts).
  Run with `node --test engine/test/bots-card-picks.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Bot, Item, Question } from "../../contracts/src/index.ts";
import { keptAnswers, SKIPPED } from "../../contracts/src/index.ts";
import { handoff } from "../src/runtime.ts";
import { answersFrom, partialOf, pickedOf, questionRows, SKIP_PAGE } from "../../ui/src/app/bots/page-words.ts";
import { addProject, boot, fake, makeBot, repo, tick, until, type Engine } from "./bots-stand-in.ts";

type Ask = Extract<Item, { kind: "question" }>;
type User = Extract<Item, { kind: "user" }>;
const ui = (p: string) => readFileSync(new URL(`../../ui/src/app/${p}`, import.meta.url), "utf8");
const SIZE: Question = { question: "Which size?", options: [{ label: "Small" }, { label: "Large" }] };
const PARTS: Question = { question: "Which parts?", options: [{ label: "Hours" }, { label: "Prices" }, { label: "Refunds" }], multiSelect: true };
const WHEN: Question = { question: "By when?", options: [{ label: "Friday" }, { label: "Monday" }] };
const card = (e: Engine, b: Bot, id: string) => e.store.item(b.threadId, id) as Ask;
const yours = (e: Engine, b: Bot) => e.store.timeline(b.threadId).filter((x): x is User => x.kind === "user" && !x.from);
const idle = (e: Engine, b: Bot) => !e.runtime.isRunning(b.threadId);
async function talk(e: Engine, b: Bot, text: string, more: Record<string, unknown> = {}) {
  const before = e.store.thread(b.threadId).turns;
  await e.call("thread.send", { id: b.threadId, text, ...more });
  await until(() => e.store.thread(b.threadId).turns > before && idle(e, b), `the turn for “${text}” ended`);
}
const pick = (e: Engine, b: Bot, itemId: string, answers: Record<string, string>) => e.call("question.partial", { threadId: b.threadId, itemId, answers });

test("A message sent while a card has picks on it answers the card with them, and the bot hears them ahead of the message in the same turn", async () => {
  const f = fake((_t, sink) => sink.text("Right."));
  try {
    const e = boot();
    const bot = await makeBot(e);
    await talk(e, bot, "Hi");
    const said = e.store.timeline(bot.threadId).find((x) => x.kind === "text")!;
    for (const [n, more] of [{}, { reply: said.id }, { files: [{ name: "note.txt", data: Buffer.from("x").toString("base64") }] }].entries()) {
      const id = e.runtime.leaveQuestion(bot.threadId, [SIZE, PARTS, WHEN]);
      await pick(e, bot, id, { "Which size?": "Large", "Which parts?": "Hours, only the evening ones" });
      const turns = f.texts.length;
      await talk(e, bot, `Something else ${n}`, more);
      await tick(40);
      assert.equal(f.texts.length, turns + 1, "one turn, not one for the card and one for the words");
      const told = f.texts.at(-1)!.text;
      const answers = "Which size?\nLarge\n\nWhich parts?\nHours, only the evening ones\n\nBy when?\n(Skipped)";
      assert.ok(told.indexOf(answers) > 0 && told.indexOf(answers) < told.indexOf(`Something else ${n}`), told);
      assert.match(told, /^\(From Liner Code: these are the person's own answers to your card/);
      assert.equal(told.split("The person's own message:").length, 2, "their words begin at one place");
      const it = card(e, bot, id);
      assert.equal(it.state, "answered");
      assert.deepEqual(it.answers, { "Which size?": "Large", "Which parts?": "Hours, only the evening ones", "By when?": SKIPPED });
      assert.equal(yours(e, bot).at(-1)!.text, `Something else ${n}`, "your bubble has your words alone");
    }
    // Told once: the next message says nothing of the card.
    await talk(e, bot, "Next");
    assert.equal(f.texts.at(-1)!.text, "Next");
  } finally {
    f.restore();
  }
});

test("With nothing picked the card is skipped as before, and picks the app sends along are not read", async () => {
  const f = fake((_t, sink) => sink.text("Right."));
  try {
    const e = boot();
    const bot = await makeBot(e);
    await talk(e, bot, "Hi");
    for (const partial of [undefined, { "Which size?": SKIPPED }]) {
      const id = e.runtime.leaveQuestion(bot.threadId, [SIZE, WHEN]);
      if (partial) await pick(e, bot, id, partial);
      await talk(e, bot, "Never mind", { answered: { "Which size?": "Large" }, partial: { "Which size?": "Large" }, answers: { "Which size?": "Large" } });
      assert.equal(card(e, bot, id).state, "skipped");
      assert.equal(card(e, bot, id).answers, undefined);
      assert.equal(f.texts.at(-1)!.text, "Never mind");
    }
    // A /compact is no word to the bot: the card and its picks stay for the next one.
    const id = e.runtime.leaveQuestion(bot.threadId, [SIZE, WHEN]);
    await pick(e, bot, id, { "Which size?": "Small" });
    await talk(e, bot, "/compact");
    assert.equal(card(e, bot, id).state, "asking");
    await talk(e, bot, "Go on");
    assert.match(f.texts.at(-1)!.text, /Which size\?\nSmall/);
    // Only in a bot's own chat: a session's question is skipped by a new message, as ever.
    const p = await addProject(e, await repo());
    const t = await e.call<{ id: string }>("thread.create", { projectId: p.id, agent: "@claude:claude-opus-5-5" });
    const ended = (turns: number) => until(() => !e.runtime.isRunning(t.id) && e.store.thread(t.id).turns === turns, "the session's turn ended");
    await e.call("thread.send", { id: t.id, text: "Look" });
    await ended(1);
    const q = e.runtime.leaveQuestion(t.id, [SIZE]);
    await e.call("question.partial", { threadId: t.id, itemId: q, answers: { "Which size?": "Small" } });
    await e.call("thread.send", { id: t.id, text: "Do it" });
    await ended(2);
    assert.equal((e.store.item(t.id, q) as Ask).state, "skipped");
  } finally {
    f.restore();
  }
});

test("Words written in the box join the ticks of a card with one question that takes several, and are the answer of one that takes one", async () => {
  const f = fake((_t, sink) => sink.text("Right."));
  try {
    const e = boot();
    const bot = await makeBot(e);
    for (const [q, partial, text, answer] of [
      [PARTS, "Hours, Prices", "and the delivery", "Hours, Prices, and the delivery"],
      [PARTS, "Hours, Prices", "Prices", "Hours, Prices"],
      [PARTS, undefined, "Refunds", "Refunds"],
      [SIZE, "half a word", "Medium", "Medium"],
    ] as const) {
      const id = e.runtime.leaveQuestion(bot.threadId, [q]);
      if (partial) await pick(e, bot, id, { [q.question]: partial });
      const turns = f.texts.length;
      await talk(e, bot, text, { reply: id });
      assert.equal(card(e, bot, id).state, "answered");
      assert.deepEqual(card(e, bot, id).answers, { [q.question]: answer });
      assert.equal(f.texts.length, turns + 1);
      assert.equal(f.texts.at(-1)!.text, `${q.question}\n${answer}`);
    }
  } finally {
    f.restore();
  }
});

test("The answers stay with the message they went with: a fresh context is told them, and the card shows them all", async () => {
  const answered = { "Which size?": "Large", "By when?": SKIPPED };
  const note = handoff([{ kind: "user", id: "a", turn: 1, at: 1, text: "Also blue", answered }, { kind: "text", id: "b", turn: 1, at: 1, text: "Fine.", streaming: false }], "restart");
  assert.match(note, /The person's answers to the card that asked them:\nWhich size\?\nLarge\nBy when\?\n\(Skipped\)\nYou were asked: Also blue/);
  // Your own words alone on a card of one question stand as your message, but no message says them when something else was sent.
  const it: Ask = { kind: "question", id: "q", turn: 1, at: 1, questions: [SIZE], state: "answered", answers: { "Which size?": "Something wide" } };
  assert.equal(questionRows(it)[0].said, "Something wide");
  const [row] = questionRows({ ...it, kept: true });
  assert.equal(row.said, undefined);
  assert.deepEqual(row.own, { label: "Something wide", letter: "C" });
  // The engine reads a card as the card itself would send it.
  for (const picks of [["Large", "Hours, Prices", undefined], [undefined, undefined, "Friday"], [undefined, undefined, undefined]].map((a) => [SIZE, PARTS, WHEN].map((q, i) => (a[i] ? pickedOf(q, a[i]) : SKIP_PAGE))))
    assert.deepEqual(keptAnswers([SIZE, PARTS, WHEN], partialOf([SIZE, PARTS, WHEN], picks)), answersFrom([SIZE, PARTS, WHEN], picks));
});

test("The chat waits for what was just typed on the card before it sends, names the card its words answer, and shows no quick asks while any card asks", () => {
  const chat = ui("bots/BotChat.tsx");
  assert.match(chat, /if \(question\) await cardKept\(question\.id\);\s*await rpc\("thread\.send"/);
  assert.match(chat, /const question = useMemo\(\(\) => items\.findLast\([^\n]*=> x\.kind === "question" && x\.state === "asking"\), \[items\]\);/, "a card with pages isn't seen");
  assert.match(chat, /<QuickAsks bot=\{bot\} asks=\{Boolean\(question \|\| asking\)\}/);
  assert.match(chat, /question\.questions\.length === 1 && !asking && m\.text\.trim\(\) && !m\.files\.length \? question\.id : undefined/);
  assert.doesNotMatch(chat, /"question\.answer"/, "the app sends no answer of its own making");
  const cards = ui("bots/BotCards.tsx");
  assert.match(cards, /keeping\.set\(it\.id, \(\) => \(keeps\.current !== undefined \? keep\(\) : saved\.current\)\);/, "a word whose wait still runs is kept at once");
  assert.match(cards, /saved\.current = saved\.current\.then\(\(\) => rpc\("question\.partial"/, "an older save can land on a newer one");
});

test("A card of a bot that moved away takes no answer here: it is refused in words, stays as it was, and can't be pressed", async () => {
  const f = fake((_t, sink) => sink.text("Right."));
  const lost: unknown[] = [];
  const on = (e: unknown) => void lost.push(e);
  process.on("unhandledRejection", on);
  try {
    const e = boot();
    const bot = await makeBot(e);
    const id = e.runtime.leaveQuestion(bot.threadId, [SIZE]);
    e.store.putBot({ ...e.store.bot(bot.id), lives: { on: "s1", name: "tidebox", state: "gone", moveId: "m1", at: Date.now() } });
    await assert.rejects(e.call("question.answer", { threadId: bot.threadId, itemId: id, answers: { "Which size?": "Large" } }), /tidebox/);
    await assert.rejects(e.call("question.answer", { threadId: bot.threadId, itemId: id }), /tidebox/);
    await assert.rejects(pick(e, bot, id, { "Which size?": "Large" }), /tidebox/);
    assert.throws(() => e.runtime.answerQuestion(bot.threadId, id, { "Which size?": "Large" }), /tidebox/, "whoever asks the runtime");
    await tick(40);
    assert.deepEqual([card(e, bot, id).state, card(e, bot, id).partial, card(e, bot, id).answers], ["asking", undefined, undefined]);
    assert.deepEqual(lost, []);
    assert.match(ui("bots/BotChat.tsx"), /<QuestionCard it=\{it\} threadId=\{chat\.id\} away=\{Boolean\(bot\.lives\)\} \/>/);
    assert.match(ui("bots/BotCards.tsx"), /const asking = it\.state === "asking" && !away;/);
    assert.ok(questionRows({ ...card(e, bot, id), state: "expired" })[0].none, "its answers are there to read");
  } finally {
    process.off("unhandledRejection", on);
    f.restore();
  }
});
