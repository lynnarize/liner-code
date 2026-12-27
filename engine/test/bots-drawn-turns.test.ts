/*
  What of a bot's chat is on the page, and the two things it works out from all of it at every frame (ui/src/app/bots/drawn-turns.ts,
  chat-lines.ts): the chat never ends, so it opens with its newest turns, whole, and nothing it does while a reply comes grows with its
  age by more than a look at each item. Run with `node --test engine/test/bots-drawn-turns.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { BotPlan, BotTask, Item } from "../../contracts/src/index.ts";
import { dayLines, echoesOf } from "../../ui/src/app/bots/chat-lines.ts";
import { cutHolds, DRAWN, drawnFrom, drawnOf, earlierThan, waitsFrom } from "../../ui/src/app/bots/drawn-turns.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const chat = (turns: number) => Array.from({ length: turns }, (_, i) => [{ id: `u${i + 1}`, turn: i + 1 }, { id: `a${i + 1}`, turn: i + 1 }]).flat();
const turnsOf = (items: { turn: number }[]) => [...new Set(items.map((x) => x.turn))];

/* ---------- What is drawn ---------- */

test("A bot's chat of six hundred turns opens with its newest sixty, each of them whole, and a shorter one with all it has", () => {
  const all = chat(600);
  const drawn = drawnOf(all, drawnFrom(all, DRAWN));
  assert.deepEqual(turnsOf(drawn), Array.from({ length: 60 }, (_, i) => 541 + i));
  assert.equal(drawn.length, 120, "a turn is cut in two");
  for (const n of [0, 1, 59, 60]) {
    const few = chat(n);
    assert.equal(drawnFrom(few, DRAWN), undefined);
    assert.equal(drawnOf(few, undefined), few, "a chat that is all there is given as a new list, and drawn again");
  }
});

test("A message asked for brings everything down from its turn, and Show earlier brings sixty turns more until there are none", () => {
  const all = chat(600);
  assert.equal(drawnFrom(all, DRAWN, { upTo: 12 }), 12);
  assert.equal(drawnFrom(all, DRAWN, { upTo: 590 }), 541, "one that is there already takes turns away");
  assert.equal(drawnFrom(all, DRAWN, { upTo: 1 }), undefined, "with the first turn asked for, that is all of it");
  assert.equal(earlierThan(all, 541, []), 481);
  assert.equal(earlierThan(all, 40, []), undefined);
});

test("What was said since the chat opened never takes a turn off its top", () => {
  const from = drawnFrom(chat(600), DRAWN);
  assert.deepEqual(turnsOf(drawnOf(chat(640), from)), Array.from({ length: 100 }, (_, i) => 541 + i));
});

test("A chat taken back past what it was drawn from is drawn anew, never as an empty page", () => {
  const from = drawnFrom(chat(600), DRAWN);
  assert.equal(cutHolds(chat(600), from), true);
  assert.equal(cutHolds(chat(541), from), true);
  assert.equal(cutHolds(chat(300), from), false);
  assert.equal(cutHolds([], from), true, "one not read yet is no chat taken back");
  assert.equal(cutHolds(chat(3), undefined), true);
  assert.match(ui("bots/use-drawn.ts"), /cut\?\.chat === chatId && cutHolds\(items, cut\.from\) \? cut : null/);
});

test("No cut goes through what stands on one card, and a turn that came late to an older one goes with it", () => {
  const all = chat(100);
  // Read in one app over three turns, drawn at the first of them; and a second group that starts where that one is taken back to.
  const read = [all[78], all[80], all[82]];
  const work = [all[70], all[78]];
  assert.equal(read[0].turn, 40);
  assert.equal(drawnFrom(all, DRAWN, { groups: [read] }), 40);
  assert.equal(drawnFrom(all, DRAWN, { groups: [read, work] }), 36);
  assert.equal(drawnFrom(all, DRAWN, { groups: [[all[0], all[1]], [all[190], all[192]]] }), 41, "a group on one side of the cut moves it");
  const late = [...all, { id: "late", turn: 3 }];
  assert.ok(!drawnOf(late, drawnFrom(late, DRAWN)).some((x) => x.id === "late"), "an old turn is drawn by its last item alone");
});

test("The page draws that part alone, works everything else out from the whole chat, and goes back for a message before it", () => {
  const code = ui("bots/BotChat.tsx");
  assert.match(code, /<Timeline threadId=\{chat\.id\} items=\{drawn\}/);
  assert.match(code, /\{more && \(\s*<button type="button" className="lc-btn l-focus lc-bc-earlier"[^>]*onClick=\{earlier\}>\s*Show earlier/);
  for (const whole of ["workGroups(items, unseen)", "readGroups(items, unseen)", "echoesOf(items)", "dayLines(items,", "useReplying(chat.id, items)", "items={items} onReply="]) assert.ok(code.includes(whole), `${whole} reads only what is drawn`);
  assert.match(code, /useSpot\(chat\.id, scroller, loaded, \(id\) => reach\(/, "a message the search found is looked for on the page alone");
  assert.match(ui("use-spot.ts"), /open\?\.\(asked\.itemId\);/);
  // A customer's card and a row of While you were away are found in the chat, and the chat goes to them as to any message.
  assert.match(code, /const it = items\.findLast\(\(x\) => x\.kind === "customerask" && x\.customer === id\);/);
  const away = ui("bots/AwayCard.tsx");
  assert.match(away, /if \(itemId\) askSpot\(threadId, itemId\);\s*window\.dispatchEvent\(new CustomEvent\("lc:open-session"/);
  assert.doesNotMatch(away, /querySelector/);
});

test("A card that still waits for you is on the page as the chat opens, however much was said since, and one you answered is not gone back for", () => {
  const talk = chat(200).map((x) => ({ ...x, kind: "user", at: 1, text: x.id })) as Item[];
  const opens = (card: object, plans: object[] = [], tasks: object[] = []) => {
    const items = [...talk.filter((x) => x.turn <= 20), { id: "card", turn: 20, at: 1, ...card } as Item, ...talk.filter((x) => x.turn > 20)];
    return drawnOf(items, drawnFrom(items, DRAWN, { upTo: waitsFrom(items, plans as BotPlan[], tasks as BotTask[]) })).some((x) => x.id === "card");
  };
  for (const kind of ["question", "skilloffer", "botmake", "botproposal", "appask", "appoffer"]) {
    assert.ok(opens({ kind, state: "asking" }), `a ${kind} that waits is off the page`);
    assert.ok(!opens({ kind, state: "declined" }), `the whole chat is drawn for a ${kind} that was answered`);
  }
  assert.ok(!opens({ kind: "routineoffer", state: "asking" }), "the bot's face says nothing of an offer of a routine");
  // A customer's newest card, not one of theirs from before it.
  const ask = { kind: "customerask", customer: "c1", name: "Rina" };
  assert.ok(opens({ ...ask, state: "waiting" }));
  assert.ok(!opens({ ...ask, state: "sent" }));
  const both = [{ id: "old", turn: 5, at: 1, ...ask, state: "replaced" }, { id: "new", turn: 30, at: 2, ...ask, state: "waiting" }] as Item[];
  assert.equal(waitsFrom(both, [], []), 30);
  // Two cards of bots being made ask side by side: the older one is on the page too.
  assert.equal(waitsFrom([{ kind: "botmake", id: "a", turn: 5, at: 1, state: "asking" }, { kind: "botmake", id: "b", turn: 30, at: 2, state: "asking" }] as Item[], [], []), 5);
  // A plan before Start, and work that asks which model it may use: on the plan's card, or on its own.
  assert.ok(opens({ kind: "botplan", planId: "p" }, [{ id: "p", state: "asking" }]));
  assert.ok(!opens({ kind: "botplan", planId: "p" }, [{ id: "p", state: "started" }]));
  assert.ok(opens({ kind: "botplan", planId: "p" }, [{ id: "p", state: "started" }], [{ id: "t", planId: "p", planIn: "b", state: "line", ask: { why: "gone" } }]));
  assert.ok(opens({ kind: "work", taskId: "t" }, [], [{ id: "t", state: "line", ask: { why: "first" } }]));
  assert.ok(!opens({ kind: "work", taskId: "t" }, [], [{ id: "t", state: "done" }]));
  assert.match(ui("bots/use-drawn.ts"), /drawnFrom\(items, DRAWN, \{ upTo: waits\(\), groups: groups\(\) \}\)/);
  assert.match(ui("bots/BotChat.tsx"), /waits: \(\) => \(bot\.lives \? undefined : waitsFrom\(items, plans, tasks\)\)/);
});

/* ---------- Its time lines ---------- */

const H = 3_600_000;
const T0 = new Date(2026, 11, 20, 9, 0).getTime();
const said = (id: string, at: number, kind: "user" | "text" = "user") => ({ kind, id, turn: 1, at, text: id, ...(kind === "text" ? { streaming: false } : {}) }) as Item;
const yours = (it: Item) => it.kind === "user";

test("A time stands over the first message of a day and again after a quiet hour, the bot's own words keeping the talk going", () => {
  const items = [said("a", T0), said("b", T0 + 10 * 60_000), said("bot", T0 + 60 * 60_000, "text"), said("c", T0 + 90 * 60_000), said("d", T0 + 90 * 60_000 + H), said("e", T0 + 15 * H - 1000), said("f", T0 + 15 * H)];
  assert.deepEqual([...dayLines(items, yours)], [["a", T0], ["d", T0 + 90 * 60_000 + H], ["e", T0 + 15 * H - 1000], ["f", T0 + 15 * H]]);
});

test("The lines are placed and never worded, so a frame of a reply words no date however old the chat is", () => {
  const date = Date.prototype.toDateString;
  let worded = 0;
  Date.prototype.toDateString = function () { return worded++, date.call(this); };
  try {
    dayLines(Array.from({ length: 2000 }, (_, i) => said(`m${i}`, T0 + i * 6 * H)), yours);
  } finally {
    Date.prototype.toDateString = date;
  }
  assert.equal(worded, 0);
  assert.doesNotMatch(ui("bots/chat-lines.ts").replace(/\/\*[\s\S]*?\*\//g, ""), /dayWords|hhmm|toLocale/);
  const code = ui("bots/BotChat.tsx");
  const memo = /const days = useMemo\([^\n]*\n/.exec(code)![0];
  assert.doesNotMatch(memo, /dayWords|hhmm/, "the chat words all its lines again at every frame");
  // A chat left open past midnight: today's date is part of what the turns are drawn by.
  assert.match(code, /const dayKey = \[new Date\(\)\.toDateString\(\), \.\.\.days\.keys\(\)\]\.join\(\);/);
});

/* ---------- Your answers its cards show ---------- */

const question = (id: string, at: number, answers: Record<string, string>, o: object = {}) => ({ kind: "question", id, turn: 1, at, state: "answered", questions: Object.keys(answers).map((q) => ({ question: q, options: [{ label: "Daily" }, { label: "Weekly" }] })), answers, ...o }) as Item;

test("A message that only carries an answer is known by its question's card: one you picked isn't drawn again, your own words are, and the same words said before aren't it", () => {
  const items = [
    said("How often?\nDaily", T0),
    question("q1", T0 + 1000, { "How often?": "Daily" }),
    { ...said("m1", T0 + 2000), text: "How often?\nDaily" } as Item,
    question("q2", T0 + 3000, { "Where?": "By the sea" }),
    { ...said("m2", T0 + 4000), text: "Where?\nBy the sea" } as Item,
    question("q3", T0 + 5000, { "When?": "Never said again" }),
    { ...question("q4", T0 + 6000, {}), state: "asking", answers: undefined } as Item,
  ];
  assert.deepEqual([...echoesOf(items)], [["m1", null], ["m2", "By the sea"]]);
});

test("A hundred and fifty questions in six thousand items are matched by a look or two at each message, not a search of the chat for each", () => {
  let reads = 0;
  const items = Array.from({ length: 6000 }, (_, i): Item => {
    const at = T0 + i * 1000;
    if (i % 40 === 0) return question(`q${i}`, at, { [`Question ${i}?`]: "Daily" });
    return Object.defineProperty({ ...said(`m${i}`, at) }, "text", { enumerable: true, get: () => (reads++, i % 40 === 1 ? `Question ${i - 1}?\nDaily` : `Message ${i}`) });
  });
  assert.equal(echoesOf(items).size, 150);
  assert.ok(reads <= 4 * items.length, `${reads} reads of ${items.length} items' words`);
});
