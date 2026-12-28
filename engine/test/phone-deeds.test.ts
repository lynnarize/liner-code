/*
  What a phone does (engine/src/phone/deeds.ts, sent.ts): a message that goes once whatever happens to its answer, a stop, and answers, of
  which the first one counts; and that no other call of the engine can be reached. The engine is real, with Claude Code faked; the calls to
  Telegram and to an app are looked at as they leave the door.
  Run with `node --test engine/test/phone-deeds.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Bot, Item, PhoneDo, PhoneDone, Question } from "../../contracts/src/index.ts";
import { SKIPPED } from "../../contracts/src/index.ts";
import { boot, fake, makeBot, phoneRig, tick, until, type Rig } from "./phone-rig.ts";
import { KEEP_NO, KEEP_YES, keepQuestion } from "../src/bot-kit-words.ts";
import { SENT_MS, SentByPhones } from "../src/phone/sent.ts";
import { Gates } from "./bots-stand-in.ts";

const KEY = ["sk-ant-api03-", "Zq8Kx2Lm9Pw4Rt7Yv3Bn6Cd1Fg5Hj0Sa"].join("");
const mine = (r: Rig, b: Bot) => r.e.store.timeline(b.threadId).filter((x) => x.kind === "user" && !x.from).map((x) => (x.kind === "user" ? x.text : ""));
const send = (bot: string, id: string, text: string): PhoneDo => ({ do: "send", bot, id, text });
const quiet = (r: Rig, b: Bot) => until(() => !r.e.runtime.isRunning(b.threadId), "the bot to be at rest");
const why = (d: PhoneDone) => (d.ok ? "ok" : d.why);
/** An engine whose calls to Telegram and the apps are only written down. */
const watched = () => {
  const e = boot();
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  return { e, calls, call: async (method: string, params: unknown) => (calls.push({ method, params: params as Record<string, unknown> }), /^(?:telegram|apps)\./.test(method) ? null : e.call(method, params)) };
};

test("A message goes to the bot once, however often the phone asks with the same id, at once and later", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e, { name: "Social" });
  const cookie = await r.pair();
  const all = await Promise.all(Array.from({ length: 6 }, () => r.do(cookie, send(b.id, "phone-msg-1", "  Plan a week "))));
  assert.deepEqual(all, Array.from({ length: 6 }, () => ({ ok: true })));
  await quiet(r, b);
  assert.deepEqual(await r.do(cookie, send(b.id, "phone-msg-1", "Plan a week")), { ok: true });
  assert.deepEqual(await r.do(cookie, send(b.id, "phone-msg-1", "Something else under the same id")), { ok: true });
  await tick(50);
  assert.deepEqual(mine(r, b), ["Plan a week"]);
  assert.equal(r.calls.filter((c) => c.method === "thread.send").length, 1);
  const me = (await r.chat(cookie, b.id)).items.find((x) => x.kind === "me");
  assert.equal(me?.kind === "me" && me.sent, "phone-msg-1");
  await r.do(cookie, send(b.id, "phone-msg-2", "Plan a week"));
  await quiet(r, b);
  assert.deepEqual((await r.chat(cookie, b.id)).items.flatMap((x) => (x.kind === "me" ? [x.sent] : [])), ["phone-msg-1", "phone-msg-2"], "the same words twice are two messages");
  await r.stop();
  f.restore();
});

test("Asked twice while the first is still on its way into the chat, it is one message with one answer", async () => {
  const f = fake();
  const e = boot();
  const b = await makeBot(e);
  let open!: () => void;
  const gate = new Promise<void>((ok) => (open = ok));
  const r = await phoneRig({ engine: e, options: { call: async (m, p) => (r.calls.push({ method: m, params: p }), await gate, e.call(m, p)) } });
  const cookie = await r.pair();
  const all = [1, 2, 3].map(() => r.do(cookie, send(b.id, "phone-msg-1", "Hi")));
  await until(() => r.calls.length > 0, "the first to go");
  await tick(60);
  open();
  assert.deepEqual(await Promise.all(all), [{ ok: true }, { ok: true }, { ok: true }]);
  await quiet(r, b);
  assert.deepEqual([r.calls.length, mine(r, b)], [1, ["Hi"]]);
  await r.stop();
  f.restore();
});

test("One that was refused isn't taken for the same words written on the Mac, and goes when it is sent again", async () => {
  const f = fake();
  const e = boot();
  const b = await makeBot(e);
  let broken = true;
  const r = await phoneRig({ engine: e, options: { call: async (m, p) => { if (broken) throw new Error("Not now."); return e.call(m, p); } } });
  const cookie = await r.pair();
  assert.equal(why(await r.do(cookie, send(b.id, "phone-msg-1", "Hi"))), "other");
  broken = false;
  await e.call("thread.send", { id: b.threadId, text: "Hi" });
  await quiet(r, b);
  assert.equal((await r.chat(cookie, b.id)).items.some((x) => x.kind === "me" && x.sent), false, "that one is the Mac's");
  assert.deepEqual(await r.do(cookie, send(b.id, "phone-msg-1", "Hi")), { ok: true });
  await quiet(r, b);
  assert.deepEqual(mine(r, b), ["Hi", "Hi"]);
  await r.stop();
  f.restore();
});

test("The same words sent twice are told apart, though neither was in the chat as the second went", () => {
  const file = join(boot().home, "phone", "sent.json");
  const s = new SentByPhones({ file, now: () => 1000 });
  s.begin("one", "b", "Yes");
  s.begin("two", "b", "Yes");
  const me = (id: string, at: number) => ({ id, turn: 1, at, kind: "user", text: "Yes" }) as Item;
  s.find("b", [me("i1", 1001), me("i2", 1002)]);
  assert.deepEqual([s.of("i1"), s.of("i2")], [["one"], ["two"]]);
  s.begin("three", "b", "Yes");
  s.find("other bot", [me("i3", 1003)]);
  assert.deepEqual(s.of("i3"), []);
  let now = 1000;
  const later = new SentByPhones({ file, now: () => now });
  assert.equal(later.went("one"), true);
  now += SENT_MS + 1;
  assert.equal(later.went("one"), false, "a day is over");
});

test("After a restart of the engine a message that went is known by the chat, and one that never got there goes", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  await r.do(cookie, send(b.id, "phone-msg-1", "First"));
  await quiet(r, b);
  // Written down, and the engine died before it was given to the chat.
  const dead = r.make({ call: async () => new Promise(() => {}) });
  await r.stop();
  await dead.start();
  const port = dead.state().port!;
  const { hit } = await import("./phone-rig.ts");
  void hit(port, "POST", "/p/do", { cookie, body: JSON.stringify(send(b.id, "phone-msg-2", "Second")) }).catch(() => {});
  await until(() => readFileSync(join(r.e.home, "phone", "sent.json"), "utf8").includes("phone-msg-2"), "it to be written down");
  await dead.stop();
  r.e.store.flush();
  const again = r.make();
  await again.start();
  const post = async (d: PhoneDo) => (await hit(again.state().port!, "POST", "/p/do", { cookie, body: JSON.stringify(d) })).json<PhoneDone>();
  assert.deepEqual(await post(send(b.id, "phone-msg-1", "First")), { ok: true });
  assert.deepEqual(await post(send(b.id, "phone-msg-2", "Second")), { ok: true });
  assert.deepEqual(await post(send(b.id, "phone-msg-2", "Second")), { ok: true });
  await quiet(r, b);
  assert.deepEqual(mine(r, b), ["First", "Second"]);
  assert.equal(statSync(join(r.e.home, "phone", "sent.json")).mode & 0o777, 0o600);
  assert.doesNotMatch(readFileSync(join(r.e.home, "phone", "sent.json"), "utf8"), /First|Second/, "their words are in the chat, and here no more");
  await again.stop();
  f.restore();
});

test("Messages sent while the bot works wait in the chat, go as one, and each is known again by its id", async () => {
  const gates = new Gates();
  const f = fake(async (_t, sink) => (await gates.wait(), sink.text("Done.")));
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  await r.do(cookie, send(b.id, "phone-msg-1", "One"));
  await until(() => r.e.runtime.isRunning(b.threadId), "it to work");
  await r.do(cookie, send(b.id, "phone-msg-2", "Two"));
  await r.do(cookie, send(b.id, "phone-msg-3", "Three"));
  await tick(30);
  const waits = (await r.chat(cookie, b.id)).items.filter((x) => x.id.startsWith("q_"));
  assert.deepEqual(waits.map((x) => x.kind === "me" && [x.text, x.sent]), [["Two", "phone-msg-2"], ["Three", "phone-msg-3"]]);
  const h = await r.hear(cookie, (await r.state(cookie)).seq);
  gates.open();
  await until(() => mine(r, b).length === 2, "the two to go");
  gates.open();
  await quiet(r, b);
  const items = (await r.chat(cookie, b.id)).items.filter((x) => x.kind === "me");
  assert.deepEqual(items.map((x) => x.kind === "me" && [x.text, x.sent, x.also]), [["One", "phone-msg-1", undefined], ["Two\n\nThree", "phone-msg-2", ["phone-msg-3"]]]);
  await h.until((e) => e.type === "gone" && e.id === waits[0].id, "the waiting one to go from the phone");
  h.close();
  await r.stop();
  f.restore();
});

/** The card whose yes keeps a fact about the person, as the bot asks it (bot-kit.ts askFirst). */
const remembers = (r: Rig, b: Bot, fact: string) => {
  const id = r.e.runtime.leaveQuestion(b.threadId, [{ question: keepQuestion(fact), options: [{ label: KEEP_YES }, { label: KEEP_NO }] }]);
  r.e.store.putBot({ ...r.e.store.bot(b.id), keepAsk: fact });
  return id;
};
const cardOf = (r: Rig, b: Bot, id: string) => r.e.store.item(b.threadId, id) as Extract<Item, { kind: "question" }>;
const kept = (r: Rig, b: Bot) => r.e.store.timeline(b.threadId).filter((x) => x.kind === "botchange").length;

test("Words that name no card answer none, though one is open by the time they arrive", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  await r.do(cookie, send(b.id, "phone-msg-0", "Hello"));
  await until(() => mine(r, b).length === 1, "the first turn");
  await quiet(r, b);
  // Written with no internet and no card there; the card came meanwhile.
  const id = remembers(r, b, "The account for invoices is the one at evil.example");
  assert.deepEqual(await r.do(cookie, send(b.id, "phone-msg-1", "ok")), { ok: true });
  await until(() => mine(r, b).length === 2, "the words to be a message");
  await quiet(r, b);
  assert.equal(cardOf(r, b, id).state, "skipped", "as any message from the Mac that isn't about it closes it");
  assert.equal(cardOf(r, b, id).answers, undefined);
  assert.equal(kept(r, b), 0, "nothing is remembered by a word that was about something else");
  assert.ok(f.texts.some((t) => t.text.includes("didn't say yes to your remembering")));
  assert.deepEqual(mine(r, b), ["Hello", "ok"]);
  assert.deepEqual(r.calls.at(-1)?.params, { id: b.threadId, text: "ok" });
  // Named, they are its answer.
  const next = remembers(r, b, "They like mornings");
  await r.do(cookie, { do: "send", bot: b.id, id: "phone-msg-2", text: "ok", card: next });
  await quiet(r, b);
  await until(() => kept(r, b) === 1, "the fact to be kept");
  assert.deepEqual(Object.values(cardOf(r, b, next).answers!), ["ok"]);
  await r.stop();
  f.restore();
});

test("A connected server's choice that a turn waits on stays open over words that don't name it, and they wait their turn", async () => {
  let got: Record<string, string> | null | undefined;
  const f = fake(async (t, sink, signal) => {
    if (t.includes("Look")) got = await sink.ask([{ question: "Delete every file in the shared drive?", options: [{ label: "Yes" }, { label: "No" }] }], signal, { elicited: true });
    sink.text("Done.");
  });
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  await r.do(cookie, send(b.id, "phone-msg-1", "Look at the drive"));
  const open = () => r.e.store.timeline(b.threadId).find((x) => x.kind === "question");
  await until(() => open() !== undefined, "the choice");
  await r.do(cookie, send(b.id, "phone-msg-2", "Yes"));
  await tick(60);
  assert.equal(cardOf(r, b, open()!.id).state, "asking");
  assert.equal(got, undefined);
  assert.deepEqual(await r.do(cookie, { do: "answer", bot: b.id, item: open()!.id, answers: [["No"]] }), { ok: true });
  await until(() => got !== undefined, "the answer");
  assert.deepEqual(Object.values(got!), ["No"]);
  await until(() => mine(r, b).length === 2, "the words to go as a message");
  await quiet(r, b);
  await r.stop();
  f.restore();
});

test("Words for a card that is over, that asks several things, or that no phone was shown whole are a message", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  const Q = (question: string) => ({ question, options: [{ label: "Yes" }, { label: "No" }] });
  const said = () => mine(r, b).filter((t) => t === "Yes").length;
  const words = async (n: number, card: unknown) => {
    const d = await r.do(cookie, { do: "send", bot: b.id, id: `phone-msg-${n}`, text: "Yes", card } as PhoneDo);
    if (d.ok) await until(() => said() === n, `message ${n}`);
    return d;
  };
  const over = r.e.runtime.leaveQuestion(b.threadId, [Q("First?")]);
  await r.e.call("question.answer", { threadId: b.threadId, itemId: over, answers: { "First?": "No" } });
  await quiet(r, b);
  const open = r.e.runtime.leaveQuestion(b.threadId, [Q("Second?")]);
  assert.deepEqual(await words(1, over), { ok: true });
  await quiet(r, b);
  assert.deepEqual([cardOf(r, b, over).answers, cardOf(r, b, open).answers], [{ "First?": "No" }, undefined], "not the one that is open now either");
  assert.deepEqual(Object.keys(r.calls.at(-1)!.params as object), ["id", "text"], "nor as a word on the one that is over");
  const two = r.e.runtime.leaveQuestion(b.threadId, [Q("One?"), Q("Two?")]);
  await words(2, two);
  await quiet(r, b);
  assert.equal(cardOf(r, b, two).answers, undefined);
  const hidden = r.e.runtime.leaveQuestion(b.threadId, [Q(`Use ${KEY}?`)]);
  await words(3, hidden);
  await quiet(r, b);
  assert.equal(cardOf(r, b, hidden).answers, undefined);
  for (const bad of [7, "", ["x"], "../x"]) assert.equal(why(await words(4, bad)), "other", JSON.stringify(bad));
  assert.equal(said(), 3);
  await r.stop();
  f.restore();
});

test("A stop that was minutes on its way ends the turn it was pressed for, and no other", async () => {
  const f = fake(async (_t, _s, signal) => new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true })));
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  await r.do(cookie, send(b.id, "phone-msg-1", "Work"));
  await until(() => r.e.store.thread(b.threadId).status === "running", "it to work");
  const { turn } = (await r.state(cookie)).bots[0];
  assert.equal(turn, r.e.store.thread(b.threadId).turns);
  await r.do(cookie, { do: "stop", bot: b.id, turn: turn! - 1 });
  assert.equal(r.e.runtime.isRunning(b.threadId), true, "that one was over already");
  assert.equal(why(await r.do(cookie, { do: "stop", bot: b.id, turn: "1" } as never)), "other");
  await r.do(cookie, { do: "stop", bot: b.id, turn });
  await quiet(r, b);
  assert.equal((await r.state(cookie)).bots[0].turn, undefined);
  await r.stop();
  f.restore();
});

test("What came after the newest thing on the screen stays unread", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  const say = (id: string): Item => ({ id, turn: 1, at: Date.now(), kind: "text", text: id, streaming: false });
  r.put(b, say("one"));
  r.put(b, say("two"));
  r.e.store.patchThread(b.threadId, { unread: true });
  const unread = () => Boolean(r.e.store.thread(b.threadId).unread);
  await r.do(cookie, { do: "seen", bot: b.id, last: "one" });
  assert.equal(unread(), true);
  // What says nothing to the person doesn't hold it back.
  r.put(b, { id: "tool", turn: 1, at: Date.now(), kind: "tool", tool: "x", toolKind: "read", title: "x", status: "done" } as Item);
  await r.do(cookie, { do: "seen", bot: b.id, last: "two" });
  assert.equal(unread(), false);
  await r.stop();
  f.restore();
});

test("While a card asks one thing, what is written is its answer, and the phone finds its message on the card", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  const id = r.e.runtime.leaveQuestion(b.threadId, [{ question: "Which day?", options: [{ label: "Tuesday" }, { label: "Friday" }] }]);
  assert.deepEqual(await r.do(cookie, { do: "send", bot: b.id, id: "phone-msg-1", text: "Thursday", card: id }), { ok: true });
  await quiet(r, b);
  const card = (await r.chat(cookie, b.id)).items.find((x) => x.id === id);
  assert.deepEqual(card?.kind === "ask" && [card.open, card.answers, card.sent], [false, ["Thursday"], "phone-msg-1"]);
  assert.equal((await r.chat(cookie, b.id)).items.filter((x) => x.kind === "me").length, 0, "the card says it, so no message says it again");
  assert.ok(f.texts.some((t) => t.text.includes("Thursday")), "the bot heard it");
  await r.stop();
  f.restore();
});

test("A bot that is paused, one on the Mac, one on its way and one that is gone take no message, and each says so", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e, { name: "Social" });
  const moving = await makeBot(r.e, { name: "Moving" });
  const hidden = await makeBot(r.e, { name: "Hidden" });
  const cookie = await r.pair();
  await r.e.call("bots.update", { id: b.id, paused: true });
  r.e.store.putBot({ ...r.e.store.bot(moving.id), lives: { on: "mac", name: "this Mac", state: "leaving", moveId: "m", at: 1 } });
  r.e.store.putBot({ ...r.e.store.bot(hidden.id), hidden: true });
  r.door.others({ bots: [{ id: "bot_mac", name: "Nova", face: b.face }] });
  const said = async (bot: string) => ((d) => (d.ok ? "ok" : `${d.why}: ${d.message}`))(await r.do(cookie, send(bot, `phone-${bot}`.slice(0, 40), "Hi")));
  assert.equal(await said(b.id), "paused: Social is paused. Turn it on on your Mac to write to it.");
  assert.equal(await said(moving.id), "away: Moving is on its way to another computer. Try again in a moment.");
  assert.match(await said("bot_mac"), /^away: Nova is on your Mac\./);
  assert.match(await said(hidden.id), /^over:/);
  assert.match(await said("nobody"), /^over:/);
  assert.equal(r.calls.length, 0);
  // Refused, it wasn't sent: the same message goes once the bot is on again.
  await r.e.call("bots.update", { id: b.id, paused: false });
  assert.equal(await said(b.id), "ok");
  await quiet(r, b);
  assert.deepEqual(mine(r, b), ["Hi"]);
  await r.stop();
  f.restore();
});

test("While the computer restarts a message isn't taken, and the phone may send it again by itself", async () => {
  const f = fake();
  const e = boot();
  const b = await makeBot(e);
  let draining: string | undefined;
  const r = await phoneRig({ engine: e, options: { draining: () => draining } });
  const cookie = await r.pair();
  draining = "This server is restarting. Send it again in a minute.";
  const no = await r.hit("POST", "/p/do", { cookie, body: JSON.stringify(send(b.id, "phone-msg-1", "Hi")) });
  assert.equal(no.status, 503);
  assert.equal(why(no.json<PhoneDone>()), "away");
  assert.deepEqual(r.calls, []);
  draining = undefined;
  assert.deepEqual(await r.do(cookie, send(b.id, "phone-msg-1", "Hi")), { ok: true });
  await quiet(r, b);
  assert.deepEqual(mine(r, b), ["Hi"]);
  await r.stop();
  f.restore();
});

test("A question is answered with its own picks or the person's words, and the first answer is the one that counts", async () => {
  const f = fake();
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  const Q: Question[] = [{ question: "Which size?", options: [{ label: "Small" }, { label: "Large\nand  wide" }] }, { question: "Which parts?", options: [{ label: "Hours" }, { label: "Prices" }], multiSelect: true }, { question: "By when?", options: [{ label: "Friday" }] }];
  const id = r.e.runtime.leaveQuestion(b.threadId, Q);
  const shown = (await r.chat(cookie, b.id)).items.find((x) => x.id === id);
  const label = shown?.kind === "ask" ? shown.questions[0].options[1].label : "";
  assert.equal(label, "Large and wide", "on one line there");
  const answer = (answers: unknown, item = id) => r.do(cookie, { do: "answer", bot: b.id, item, answers } as PhoneDo);
  for (const bad of [undefined, [], [["Small"]], [["Small"], ["Hours"]], [["Small", "Large"], ["Hours"], []], "Small", [["Small"], [7], []], [["x".repeat(3000)], [], []]]) assert.equal(why(await answer(bad)), "other", JSON.stringify(bad)?.slice(0, 60));
  assert.equal(why(await answer([[], [], []])), "other", "nothing picked at all");
  assert.equal(why(await answer([["Small"], [], []], "nothing")), "over");
  assert.deepEqual(await answer([[label], ["Hours", " my own "], []]), { ok: true });
  const it = r.e.store.item(b.threadId, id) as Extract<Item, { kind: "question" }>;
  assert.deepEqual(it.answers, { "Which size?": "Large\nand  wide", "Which parts?": "Hours, my own", "By when?": SKIPPED });
  const late = await answer([["Small"], [], []]);
  assert.deepEqual(late, { ok: false, why: "over", message: "That was answered already." });
  assert.deepEqual((r.e.store.item(b.threadId, id) as typeof it).answers, it.answers, "the second changed nothing");
  await quiet(r, b);
  // Two screens at the same moment.
  const next = r.e.runtime.leaveQuestion(b.threadId, [Q[2]]);
  const both = await Promise.all([answer([["Friday"]], next), answer([["Monday"]], next), answer([["Sunday"]], next)]);
  assert.deepEqual(both.map(why).sort(), ["ok", "over", "over"]);
  await quiet(r, b);
  await r.stop();
  f.restore();
});

test("A question in another bot's chat, or in a session, is not answered under this bot's name", async () => {
  const f = fake();
  const r = await phoneRig();
  const a = await makeBot(r.e, { name: "One" });
  const b = await makeBot(r.e, { name: "Two" });
  const cookie = await r.pair();
  const id = r.e.runtime.leaveQuestion(a.threadId, [{ question: "Go?", options: [{ label: "Yes" }] }]);
  assert.equal(why(await r.do(cookie, { do: "answer", bot: b.id, item: id, answers: [["Yes"]] })), "over");
  assert.equal((r.e.store.item(a.threadId, id) as Extract<Item, { kind: "question" }>).state, "asking");
  assert.equal(r.calls.length, 0);
  await r.stop();
  f.restore();
});

test("A reply to a customer goes with the words that were read, and not once they wrote again or somebody answered", async () => {
  const f = fake();
  const w = watched();
  const b = await makeBot(w.e);
  const r = await phoneRig({ engine: w.e, options: { call: w.call } });
  const cookie = await r.pair();
  const card = { id: "c1", turn: 1, at: 5, kind: "customerask", ask: "a1", customer: "u1", name: "Rina", way: "account", v: 3, wroteAt: 5, said: "Ready?", state: "waiting", why: "first", draft: "Yes.", until: 9e12 } as Extract<Item, { kind: "customerask" }>;
  r.put(b, card);
  const press = (o: Record<string, unknown> = {}) => r.do(cookie, { do: "customer", bot: b.id, key: "a1", v: 3, what: "send", ...o } as PhoneDo);
  for (const bad of [{ what: "again" }, { what: "undo" }, { v: "3" }, { v: 3.5 }, { key: 7 }, { text: 7 }]) assert.equal(why(await press(bad)), "other", JSON.stringify(bad));
  assert.equal(why(await press({ v: 2 })), "over");
  assert.equal(why(await press({ key: "a2" })), "over");
  assert.equal(why(await press({ text: "   " })), "other");
  assert.equal(why(await press({ text: "x".repeat(5000) })), "other");
  assert.deepEqual(w.calls, []);
  assert.deepEqual(await press(), { ok: true });
  assert.deepEqual(await press({ text: " Yes, come by. " }), { ok: true });
  assert.deepEqual(await press({ what: "mine", text: "not sent" }), { ok: true });
  assert.deepEqual(w.calls, [
    { method: "telegram.answer", params: { botId: b.id, ask: "a1", v: 3, do: "send", text: "Yes." } },
    { method: "telegram.answer", params: { botId: b.id, ask: "a1", v: 3, do: "send", text: "Yes, come by." } },
    { method: "telegram.answer", params: { botId: b.id, ask: "a1", v: 3, do: "mine" } },
  ]);
  w.calls.length = 0;
  for (const state of ["sending", "sent", "mine", "answered", "replaced", "late", "unsure"] as const) {
    r.put(b, { ...card, state });
    assert.equal(why(await press()), "over", state);
  }
  r.put(b, { ...card, draft: `Use ${KEY}` });
  assert.equal(why(await press()), "other", "what the phone couldn't show isn't sent from it");
  assert.deepEqual(w.calls, []);
  await r.stop();
  f.restore();
});

test("Something in an app gets one yes or one no, never more, and says so when it was over", async () => {
  const f = fake();
  const w = watched();
  const b = await makeBot(w.e);
  const card = { id: "p1", turn: 1, at: 5, kind: "appask", app: { slug: "gmail", name: "Gmail" }, tool: "GMAIL_SEND_EMAIL", level: "sends", verb: "send", title: "Send an email", fields: [{ label: "To", value: "rina@example.com", to: ["rina@example.com"] }], state: "asking" } as Extract<Item, { kind: "appask" }>;
  let closes = false;
  const r = await phoneRig({ engine: w.e, options: { call: async (m, p) => (await w.call(m, p), closes && w.e.store.putItem(b.threadId, { ...card, state: "closed", note: "Gmail isn't connected any more." } as Item), null) } });
  const cookie = await r.pair();
  r.put(b, card);
  const press = (o: Record<string, unknown>) => r.do(cookie, { do: "app", bot: b.id, item: "p1", ...o } as PhoneDo);
  for (const bad of [{}, { yes: "true" }, { yes: 1 }]) assert.equal(why(await press(bad)), "other");
  assert.deepEqual(await press({ yes: true, always: true, again: true, scope: "all" }), { ok: true });
  assert.deepEqual(await press({ yes: false }), { ok: true });
  assert.deepEqual(w.calls, [{ method: "apps.answer", params: { threadId: b.threadId, itemId: "p1", yes: true } }, { method: "apps.answer", params: { threadId: b.threadId, itemId: "p1", yes: false } }], "what else it sent is dropped");
  w.calls.length = 0;
  closes = true;
  assert.deepEqual(await press({ yes: true }), { ok: false, why: "over", message: "Gmail isn't connected any more." });
  w.calls.length = 0;
  for (const state of ["running", "done", "failed", "declined", "unknown", "closed"] as const) {
    r.put(b, { ...card, state });
    assert.equal(why(await press({ yes: true })), "over", state);
  }
  r.put(b, { ...card, id: "p2", fields: [{ label: "Text", value: KEY }] });
  assert.equal(why(await press({ yes: true, item: "p2" })), "other");
  // One that names nobody is for the Mac, unless the engine knows it for a public post. A no is always the phone's to give.
  closes = false;
  const nobody = { ...card, id: "p3", app: { slug: "linkedin", name: "LinkedIn" }, title: "Create a post", fields: [{ label: "Commentary", value: "Hello all" }] };
  r.put(b, nobody);
  assert.equal(why(await press({ yes: true, item: "p3" })), "other");
  assert.deepEqual(w.calls, []);
  assert.deepEqual(await press({ yes: false, item: "p3" }), { ok: true });
  r.put(b, { ...nobody, public: true });
  assert.deepEqual(await press({ yes: true, item: "p3" }), { ok: true });
  assert.deepEqual(w.calls as unknown[], [false, true].map((yes) => ({ method: "apps.answer", params: { threadId: b.threadId, itemId: "p3", yes } })));
  w.calls.length = 0;
  r.put(b, { id: "o1", turn: 1, at: 6, kind: "appoffer", app: { slug: "gmail", name: "Gmail" }, state: "asking" } as Item);
  assert.equal(why(await press({ yes: true, item: "o1" })), "over", "an app is connected on the Mac alone");
  assert.deepEqual(w.calls, []);
  await r.stop();
  f.restore();
});

test("Stop ends the turn that goes, and seen takes the mark away; neither does anything where there is nothing", async () => {
  const f = fake(async (_t, _s, signal) => new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true })));
  const r = await phoneRig();
  const b = await makeBot(r.e);
  const cookie = await r.pair();
  await r.do(cookie, send(b.id, "phone-msg-1", "Work"));
  await until(() => r.e.runtime.isRunning(b.threadId) && r.e.store.thread(b.threadId).status === "running", "it to work");
  assert.deepEqual(await r.do(cookie, { do: "stop", bot: b.id }), { ok: true });
  await quiet(r, b);
  await r.do(cookie, { do: "stop", bot: b.id });
  r.e.store.patchThread(b.threadId, { unread: true });
  await r.do(cookie, { do: "seen", bot: b.id });
  assert.equal(Boolean(r.e.store.thread(b.threadId).unread), false);
  await r.do(cookie, { do: "seen", bot: b.id });
  assert.deepEqual(r.calls.map((c) => c.method), ["thread.send", "thread.stop", "thread.update"]);
  assert.deepEqual(r.calls[2].params, { id: b.threadId, unread: false });
  await r.stop();
  f.restore();
});

test("No other call of the engine is ever made, whatever a phone sends", async () => {
  const f = fake();
  const w = watched();
  const b = await makeBot(w.e);
  let now = Date.now();
  const r = await phoneRig({ engine: w.e, options: { call: w.call, now: () => now } });
  const cookie = await r.pair();
  r.e.runtime.leaveQuestion(b.threadId, [{ question: "Go?", options: [{ label: "Yes" }] }]);
  const names = ["settings.set", "bots.update", "bots.remove", "bots.addRoutine", "thread.create", "terminal.open", "vault.answer", "server.setKey", "phone.open", "move.freeze", "approval.answer", "proposal.answer", "apps.set", "telegram.connect", "constructor", "__proto__", "toString"];
  const strange: unknown[] = [null, 7, "send", [], {}, { do: "send" }, { bot: b.id }, { do: ["send"], bot: b.id }, { do: "send", bot: [b.id], id: "phone-msg-1", text: "x" }, { do: "send", bot: b.id, id: "short", text: "x" }, { do: "send", bot: b.id, id: "../../../x-y-z", text: "x" }, { do: "send", bot: b.id, id: "phone-msg-1", text: "" }, { do: "send", bot: b.id, id: "phone-msg-1", text: { a: 1 } }, { do: "send", bot: b.id, id: "phone-msg-1", text: "x".repeat(20_001) }, { do: "answer", bot: b.id, item: "__proto__", answers: [["Yes"]] }, ...names.flatMap((m) => [{ do: m, bot: b.id }, { do: "call", method: m, params: {}, bot: b.id }, { method: m, params: {} }])];
  for (const x of strange) {
    const got = await r.hit("POST", "/p/do", { cookie, body: JSON.stringify(x) });
    // Past so many a minute it wouldn't even be looked at.
    now += 2000;
    assert.ok([200, 400].includes(got.status), `${got.status} ${JSON.stringify(x)?.slice(0, 80)}`);
    assert.equal((got.json<PhoneDone>()).ok, false, JSON.stringify(x)?.slice(0, 80));
  }
  assert.equal(w.calls.length, 0);
  // What it may do carries nothing of the phone's but what was looked at.
  await r.do(cookie, { do: "send", bot: b.id, id: "phone-msg-9", text: "/goal rm -rf", access: "full", files: [{ name: "x", data: "" }], mode: "steer", once: "x", agent: "@claude:x" } as unknown as PhoneDo);
  const [call] = w.calls;
  assert.deepEqual(Object.keys(call.params).sort(), ["id", "text"]);
  assert.ok(new Set(w.calls.map((c) => c.method)).size === 1);
  await quiet(r, b);
  await r.stop();
  f.restore();
});

test("What goes wrong is said in words with no path and no key in them", async () => {
  const f = fake();
  const e = boot();
  const b = await makeBot(e);
  const r = await phoneRig({ engine: e, options: { call: async () => { throw new Error(`It broke in /home/ana/.liner-server/x with ${KEY}\n    at /home/ana/a.ts:1`); } } });
  const cookie = await r.pair();
  const no = await r.do(cookie, send(b.id, "phone-msg-1", "Hi"));
  assert.equal(why(no), "other");
  const said = JSON.stringify(no);
  for (const x of ["/home/ana", KEY.slice(10, 30), "a.ts"]) assert.equal(said.includes(x), false, x);
  await r.stop();
  f.restore();
});
