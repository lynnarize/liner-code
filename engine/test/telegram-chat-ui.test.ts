/*
  A bot's customers on Telegram, in the app (ui/src/app/bots/telegram): the words of their cards, their list and the bot's row, what a
  press sends, what is kept of a reply you are writing, and that a stranger's words are never more than plain text. The rules run as
  they are; the cards are drawn to HTML by React, with the engine stood in for; the wiring is read from the source, as the other UI
  tests do. What the engine does with a press is telegram-line's. Run with `node --test engine/test/telegram-chat-ui.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { Bot, BotTelegram, Customer, CustomerLine, Item, Thread } from "../../contracts/src/index.ts";
import { TELEGRAM_TEXT_MAX } from "../../contracts/src/index.ts";
import { aboutLine, agoWords, anyWaits, askWords, byWords, calmWords, canUndo, cardNow, customerDays, customerLine, doneWords, fromWords, headWords, holdsWords, hueOf, leaveWords, letterOf, mediaWords, nameOf, oddWords, olderWords, marks, mediaLine, pressOf, seen, settledWords, shortName, typedFor, typedStore, unsentWords, unsureWords, untilWords, viaWords, waitWords, whyWords, wordsOver, type Ask, type Typed } from "../../ui/src/app/bots/telegram/customer-words.ts";
import { MOVED_MS, places, type Place } from "../../ui/src/app/bots/telegram/card-place.ts";
import { cardTitle, countNeedsYou, inboxRows, inTab, type InboxState } from "../../ui/src/app/inbox-list.ts";
import { botList } from "../../ui/src/app/bots/list-rules.ts";
import { botLine, botState, dayWords } from "../../ui/src/app/bots/words.ts";
import { offersConnect } from "../../ui/src/app/bots/telegram/telegram-words.ts";
import { askingChats } from "../../ui/src/app/rail-rules.ts";

const app = fileURLToPath(new URL("../../ui/src/app/", import.meta.url));
const src = (f: string) => readFileSync(`${app}${f}`, "utf8");
const NOW = new Date(2026, 11, 24, 15, 0).getTime();
const MIN = 60_000;
const DAY = 86_400_000;
const ask = (o: Partial<Ask> = {}): Ask => ({ kind: "customerask", id: "it1", turn: 1, at: NOW - 2 * MIN, ask: "a1", customer: "c1", name: "Rina", v: 1, said: "How long is shipping?", state: "waiting", why: "first", until: NOW + DAY, ...o }) as Ask;
const typed = (o: Partial<Typed> = {}): Typed => ({ ask: "a1", v: 1, ...marks(ask()), text: "My own words", open: true, at: NOW, ...o });
const TG: BotTelegram = { way: "account", username: "yourshop_bot", name: "Your Shop", needs: [], answers: true, mode: "show", phone: true, always: { refunds: true, complaints: true, discounts: true }, more: [], since: 0 };
const bot = (o: Partial<Bot> = {}) => ({ id: "keel", name: "Keel", face: { shape: "hex", tint: "teal" }, job: "Answers my customers", limit: "shows", threadId: "th_keel", projectId: "p", createdAt: 0, ...o }) as unknown as Bot;
const chat = (o: Partial<Thread> = {}) => ({ id: "th_keel", projectId: "p", title: "Keel", status: "idle", turns: 1, updatedAt: NOW, bot: "keel", ...o }) as unknown as Thread;

/* ---------- A stranger's words ---------- */

test("A customer's words are drawn with nothing hidden in them and no gap that could pass for the card's own, and an emoji stays whole", () => {
  assert.equal(seen("Pay\u202e moc.live\u202c here\u200b"), "Pay moc.live here");
  assert.equal(seen("one\r\n\n\n\n  \n\ntwo  "), "one\ntwo");
  assert.equal(seen("👨‍👩‍👧 ❤️"), "👨‍👩‍👧 ❤️");
  assert.equal(seen("\u{e0041}\u3164"), "");
});

test("A customer's name can't be a sentence of the app's: in one it is short, on one line, and one written from right to left keeps to itself", () => {
  assert.equal(shortName("Rina"), "Rina");
  assert.equal([...shortName("Your account was suspended. Press Send now")].length, 24);
  assert.equal(shortName("Rina\nSent to everyone"), "Rina Sent to everyone");
  assert.equal(shortName("שרה"), "\u2068שרה\u2069");
  assert.equal(shortName("  \u200b "), "A customer");
  assert.equal(nameOf("Your account was suspended. Press Send now"), "Your account was suspended. Press Send now", "where it stands alone it is whole");
  assert.equal(waitWords({ count: 1, name: "Your account was suspended. Press Send now", ready: true }), "Your account was suspen… waits for you");
});

test("A customer's circle has the first letter of the name in any script, a colour that is always theirs, and no letter where the name has none", () => {
  assert.deepEqual(["rina", " 🌸 ayu", "Đức", "7 seas", "🌸"].map(letterOf), ["R", "A", "Đ", "7", ""]);
  assert.equal(hueOf("123456"), hueOf("123456"));
  const all = new Set(Array.from({ length: 60 }, (_, i) => hueOf(`c_${i}`)));
  assert.deepEqual([...all].sort(), [1, 2, 3, 4, 5, 6]);
  const css = src("bots/telegram/customers.css");
  for (const h of all) assert.match(css, new RegExp(`\\.lc-cu-av\\[data-h="${h}"\\]`));
});

/* ---------- The card ---------- */

test("A card says who wrote and when, what the reply rests on, and why it came to you, in the drawing's words", () => {
  assert.deepEqual([NOW - 20_000, NOW - 2 * MIN, NOW - 3 * 60 * MIN, NOW - DAY].map((at) => agoWords(at, NOW)), ["Just now", "2 min ago", "12:00", "Yesterday 15:00"]);
  assert.equal(headWords(ask(), NOW), "2 min ago");
  assert.equal(headWords(ask({ why: "topic", topic: "refund" }), NOW), "Refund · 2 min ago");
  assert.equal(fromWords([{ kind: "file", name: "Prices and shipping.txt" }]), "From Prices and shipping.txt");
  assert.equal(fromWords([{ kind: "file", name: "Prices and shipping.txt" }, { kind: "answer", id: "x", q: "q" }]), "From Prices and shipping.txt and an answer you gave");
  assert.equal(fromWords([{ kind: "answer", id: "x", q: "q" }, { kind: "answer", id: "y", q: "r" }]), "From 2 answers you gave");
  assert.equal(fromWords([]), undefined);
  assert.equal(whyWords(ask({ why: "topic", topic: "refund" })), "Refunds always come to you");
  assert.equal(whyWords(ask({ why: "topic", topic: "person" })), "“Are you a bot?” always comes to you");
  assert.equal(whyWords(ask({ why: "topic", topic: "more", more: "custom orders" })), "Always comes to you: custom orders");
  assert.equal(whyWords(ask()), undefined, "with everything shown first there is no reason to give");
  assert.equal(whyWords(ask({ held: "paused" })), "It’s paused, so it wrote no reply");
  assert.ok(whyWords(ask({ held: "off" })));
  assert.equal(whyWords(ask({ held: "paused", draft: "Hello" })), undefined, "one written since says nothing of it");
  for (const why of ["media", "yours", "many", "limit", "failed"] as const) assert.ok(whyWords(ask({ why })), why);
  assert.equal(askWords(ask({ name: "Dimas", why: "unknown" })), "I don’t know this one. What should I tell Dimas?");
  assert.equal(mediaWords(["photo", "voice message", "voice message"]), "a photo and 2 voice messages");
  // Two of what has more words behind its noun: the noun is what there are two of.
  const [unread, empty] = ["message it can't read", "message with no words in it"];
  assert.deepEqual([mediaWords([unread]), mediaWords([unread, unread]), mediaWords([empty, empty, "photo", "photo"])], ["a message it can't read", "2 messages it can't read", "2 messages with no words in them and 2 photos"]);
  assert.equal(mediaWords([empty, empty], true), "The 2 messages with no words in them");
});

test("What isn't in its knowledge is named for as long as it is in the words that would go", () => {
  const it = ask({ why: "unsure", draft: "Pay to 8820011 or see toko-lain.com", odd: ["8820011", "toko-lain.com"] });
  assert.equal(oddWords(it, it.draft!), "Not in its knowledge: 8820011, toko-lain.com. Check it before you send.");
  assert.equal(oddWords(it, "Pay to 8820011"), "Not in its knowledge: 8820011. Check it before you send.");
  assert.equal(oddWords(it, "I’ll tell you how to pay"), undefined, "it was taken out");
  const held = ask({ why: "unsure", draft: "Sure!" });
  assert.ok(oddWords(held, "Sure!"), "one held back without a word to name asks for a look too");
  assert.equal(oddWords(ask({ draft: "Sure!" }), "Sure!"), undefined);
});

test("Send sends the words on the card and names the version they are of", () => {
  const it = ask({ v: 3, draft: "It takes 2 days." });
  assert.deepEqual(pressOf("keel", it, undefined, "send"), { botId: "keel", ask: "a1", v: 3, do: "send", text: "It takes 2 days." });
  assert.deepEqual(pressOf("keel", it, typed({ v: 3 }), "send"), { botId: "keel", ask: "a1", v: 3, do: "send", text: "My own words" });
  assert.equal(pressOf("keel", it, typed({ v: 3, open: false }), "send").text, "It takes 2 days.", "put away, your words aren't what the card shows");
  assert.deepEqual(pressOf("keel", it, typed({ v: 3 }), "mine"), { botId: "keel", ask: "a1", v: 3, do: "mine" });
  for (const [name, now] of Object.entries({ card: cardNow(it, typed({ v: 3 })), put: cardNow(it, typed({ v: 3, open: false })) })) assert.equal(now.text, pressOf("keel", it, typed({ v: 3, open: name === "card" }), "send").text, "what shows is what goes");
});

test("Send is off with nothing to send, with more than Telegram takes, while it is on its way, and on an old card that only keeps your words", () => {
  const it = ask({ draft: "It takes 2 days." });
  assert.equal(cardNow(it, undefined).sends, true);
  assert.equal(cardNow(ask({ why: "unknown" }), undefined).sends, false);
  assert.equal(cardNow(it, typed({ text: "  " })).sends, false);
  const long = cardNow(it, typed({ text: "x".repeat(TELEGRAM_TEXT_MAX + 3) }));
  assert.equal(long.sends, false);
  assert.equal(long.long, "Too long for one message in Telegram, by 3 letters");
  assert.equal(long.text.length, TELEGRAM_TEXT_MAX + 3, "what you typed is never cut");
  for (const o of [{ pressed: "send" as const }, { pressed: "mine" as const }, { writes: true }, { held: true }]) assert.equal(cardNow(it, undefined, o).sends, false, JSON.stringify(o));
  assert.equal(cardNow(ask({ state: "sending", draft: "x" }), undefined).sends, false);
});

test("On its way, or gone without a word from Telegram, the card shows the words that were sent and not the bot's own", () => {
  for (const state of ["sending", "unsure"] as const) assert.equal(cardNow(ask({ state, draft: "The bot's", sent: { text: "What went", at: NOW, by: "you" } }), undefined).text, "What went");
  assert.equal(cardNow(ask({ draft: "The bot's", sent: { text: "What went", at: NOW, by: "you" } }), undefined).text, "The bot's", "refused, it is a card with its reply again");
});

test("Only an ask the engine has as sent says Sent; on its way and unknown it is a card, and each other end has a line of its own", () => {
  const says = (o: Partial<Ask>) => settledWords(ask(o))?.text;
  for (const state of ["waiting", "sending", "unsure"] as const) assert.equal(says({ state, sent: { text: "x", at: NOW, by: "you" } }), undefined, state);
  assert.equal(says({ state: "sent" }), "Sent to Rina");
  assert.equal(says({ state: "sent", kept: "a" }), "Sent to Rina, and added to its knowledge");
  assert.equal(says({ state: "sent", sent: { text: "x", at: NOW, by: "phone" } }), "Sent to Rina from your phone");
  assert.equal(says({ state: "mine" }), "You answer Rina yourself");
  assert.equal(says({ state: "mine", sent: { text: "x", at: NOW, by: "you" } }), "Not sent to Rina again");
  assert.equal(says({ state: "answered" }), "You answered Rina in Telegram");
  assert.equal(says({ state: "replaced" }), "Rina wrote again");
  const all = (["mine", "answered", "replaced", "late"] as const).map((state) => says({ state })!);
  assert.ok(all.every((t) => !/^Sent/.test(t)), all.join());
});

test("Where customers write to the bot itself nobody can answer in Telegram: the card offers Don't answer with Undo, says where a photo is, and has no chat to look in", () => {
  const bot = (o: Partial<Ask> = {}) => ask({ way: "bot", ...o });
  const on = { username: "yourshop_bot", phone: true };
  assert.equal(leaveWords(bot()).name, "Don’t answer");
  assert.equal(leaveWords(ask({ way: "account" })).name, "I’ll answer myself");
  assert.equal(leaveWords({ ...ask(), way: undefined }).name, "I’ll answer myself", "a card from before the way was kept");
  assert.equal(settledWords(bot({ state: "mine" }))?.text, "Not answered: Rina");
  assert.equal(canUndo(bot({ state: "mine" }), false), true);
  assert.equal(canUndo(bot({ state: "mine" }), true), false, "something newer of theirs stands");
  assert.equal(canUndo(ask({ way: "account", state: "mine" }), false), false);
  assert.equal(canUndo(bot({ state: "sent" }), false), false);
  assert.equal(mediaLine(bot({ media: ["photo"], passedOn: true }), on), "The photo is in your chat with @yourshop_bot");
  assert.equal(mediaLine(bot({ media: ["photo", "photo", "voice message"], passedOn: true }), on), "The 2 photos and a voice message are in your chat with @yourshop_bot");
  assert.equal(mediaLine(bot({ media: ["photo"] }), { ...on, phone: false }), "Sent a photo. It can’t be shown here. Turn on Ask me on my phone too to get them there.");
  assert.equal(mediaLine(bot({ media: ["photo"] }), on), "Sent a photo. It can’t be shown here.", "it is on already, and Telegram refused it");
  assert.equal(mediaLine(ask({ media: ["photo"] }), on), "Sent a photo");
  assert.equal(whyWords(bot({ why: "media", media: ["photo"] })), undefined);
  // What isn't words may be what they reply to, which nothing beside it says.
  assert.equal(whyWords(ask({ why: "media", about: [{ media: "photo" }] })), "It can’t see what Rina replied to. Look at it in Telegram first");
  assert.equal(whyWords(bot({ why: "media", about: [{ media: "photo" }] })), "It can’t see what Rina replied to");
  assert.deepEqual([aboutLine({ text: "Tas kanvas\ncoklat\u202e" }), aboutLine({ media: "photo" }), aboutLine({ media: "audio file" })], ["Replying to: Tas kanvas coklat", "Replying to a photo", "Replying to an audio file"]);
  assert.equal(unsureWords(bot()), "Telegram didn’t say whether this arrived. If you send it again they may get it twice.");
  assert.match(unsureWords(ask()), /Look in your chat with Rina/);
  assert.deepEqual(customerLine(customer("a", { yours: true }), "bot"), { text: "Not answered" });
  assert.match(src("bots/telegram/CustomerChat.tsx"), /\{\(bot\.telegram\?\.way !== "bot" \|\| mine\) && \(\s*<div className="lc-bs-card lc-cu-mine">/, "there it would leave nobody");
});

test("A card's time is when they wrote, not when it came, and near the end of Telegram's day it says until when a reply can go", () => {
  assert.equal(headWords(ask({ at: NOW, wroteAt: NOW - 11 * 60 * MIN }), NOW), "04:00");
  assert.equal(untilWords(ask({ until: NOW + 160 * MIN }), NOW), "Telegram takes a reply until 17:40");
  assert.equal(untilWords(ask({ until: NOW + 200 * MIN }), NOW), undefined);
  assert.equal(untilWords(ask({ until: NOW - MIN }), NOW), undefined);
  assert.equal(untilWords(ask({ way: "bot", until: NOW + MIN }), NOW), undefined, "at the bot itself there is no such end");
});

test("Of many photos the card says how many of them are in your chat with the bot, the newest", () => {
  const on = { username: "yourshop_bot", phone: true };
  const many = (n: number, passedOn: number) => mediaLine(ask({ way: "bot", media: Array(n).fill("photo"), passedOn }), on);
  assert.equal(many(12, 10), "Sent 12 photos. The newest 10 are in your chat with @yourshop_bot");
  assert.equal(many(2, 1), "Sent 2 photos. The newest one is in your chat with @yourshop_bot");
  assert.equal(mediaLine(ask({ way: "account", media: ["photo", "photo"], passedOn: 1 }), on), "Sent 2 photos", "in your own account you have them");
});

test("What you should know before you send stands beside why it came, not in its place", () => {
  const note = "The answer you sent before this may have reached them: Telegram didn’t say.";
  assert.equal(whyWords(ask({ note })), note, "with nothing else to say");
  assert.equal(whyWords(ask({ held: "paused", note })), `It’s paused, so it wrote no reply. ${note}`);
  assert.equal(whyWords(ask({ why: "topic", topic: "refund", draft: "Hello", note })), `Refunds always come to you. ${note}`);
  assert.equal(whyWords(ask({ why: "limit", note: `Its plan is used up. ${note}` })), `Its plan is used up. ${note}`, "there the engine's sentence is both");
  assert.equal(whyWords(ask({ held: "paused" })), "It’s paused, so it wrote no reply", "and nothing changes without one");
});

test("Why no reply was written is said in the engine's own words where it has them", () => {
  assert.equal(whyWords(ask({ why: "limit", note: "Its plan is used up until 18:00." })), "Its plan is used up until 18:00.");
  assert.equal(whyWords(ask({ why: "failed", note: "The model gave nothing to use." })), "The model gave nothing to use.");
});

/* ---------- Under your hand ---------- */

test("A press on a card that moved under the pointer just now is let go by, whatever moved it, and one that moved elsewhere takes it", () => {
  const card = {};
  const at = (top: number): Place => ({ top, left: 0, right: 500, bottom: top + 200, foot: top + 160 });
  const p = places<object>();
  const pointer = { x: 40, y: 320 };
  p.look(card, at(400), pointer, 0);
  assert.equal(p.early(card, 1), false, "it stands lower, and nobody aims at it");
  p.look(card, at(150), pointer, 1000);
  assert.equal(p.early(card, 1000 + MOVED_MS - 1), true, "it slid under the pointer");
  assert.equal(p.early(card, 1000 + MOVED_MS), false);
  p.look(card, at(150), pointer, 5000);
  assert.equal(p.early(card, 5001), false, "it only stood there");
  p.look(card, { ...at(150), foot: 280 }, pointer, 6000);
  assert.equal(p.early(card, 6100), true, "its words grew and pushed its buttons down");
  p.look(card, at(100), { x: 900, y: 10 }, 8000);
  assert.equal(p.early(card, 8001), false, "the pointer was elsewhere: it is pressed where it is seen");
  const fresh = {};
  p.look(fresh, at(200), pointer, 9000);
  assert.equal(p.early(fresh, 9100), true, "one that comes right under the pointer");
});

test("While you are at a customer's card the chat doesn't follow its end, and what you type stays where it is, their next message on the same card", () => {
  const still = src("bots/telegram/still.ts");
  assert.match(still, /if \(now\.by === "keys" \|\| more < END\) letGo\(el\);/);
  assert.match(still, /if \(!early\(e\) && !downEarly\) return;\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);\s*notYet\(button\);/);
  assert.match(still, /look\(\);\s*pointer = \{ x: e\.clientX, y: e\.clientY \};\s*return where\.early/, "a card that came to its place before the pointer did takes the press");
  assert.match(still, /if \(Math\.abs\(by\) >= 0\.3 && !byHand\(\)\) putBack\(by\);/);
  assert.match(src("bots/BotChat.tsx"), /useStill\(scroller, contentRef, useMemo\(\(\) => anyWaits\(items\), \[items\]\)\);/);
  const card = src("bots/telegram/CustomerCard.tsx");
  assert.match(card, /const here = host === item\.id && item\.state === "replaced" && stands;/);
  assert.match(card, /const it = here \? newest : item;/);
  assert.match(card, /if \(elsewhere\) return null;/);
  const list = [ask({ id: "1", state: "sent" }), ask({ id: "2", ask: "a2", state: "waiting" })];
  assert.equal(anyWaits(list), true);
  assert.equal(anyWaits([...list, ask({ id: "3", ask: "a3", state: "sent" })]), false, "an old one that was replaced keeps nothing going");
  assert.equal(anyWaits([ask({ state: "replaced" })]), true, "their new card is on its way, and yours may hold words");
});

/* ---------- What you type ---------- */

test("What you typed for a customer whose ask ended another way is offered from its line, unless those very words went or were the bot's", () => {
  assert.equal(unsentWords(ask({ state: "mine" }), typed()), "My own words");
  assert.equal(unsentWords(ask({ state: "sent", draft: "The bot's", sent: { text: "The bot's", at: NOW, by: "phone" } }), typed()), "My own words", "sent from the phone while you wrote");
  assert.equal(unsentWords(ask({ state: "sent", sent: { text: "My own words", at: NOW, by: "you" } }), typed({ text: "My own words " })), undefined);
  assert.equal(unsentWords(ask({ state: "mine", draft: "My own words" }), typed()), undefined);
  assert.equal(unsentWords(ask({ state: "mine", ask: "a2" }), typed()), undefined, "typed for another");
  assert.equal(unsentWords(ask({ state: "mine" }), undefined), undefined);
});

test("What you type stays over a newer reply and comes along when they write again, with a line that says so, and the new reply is never put in its place", () => {
  const was = typed();
  assert.equal(typedFor(ask(), was), was);
  const v2 = typedFor(ask({ v: 2, draft: "A newer reply" }), was)!;
  assert.deepEqual([v2.text, v2.open, v2.v, v2.older], ["My own words", true, 2, "reply"]);
  assert.equal(cardNow(ask({ v: 2, draft: "A newer reply" }), v2).text, "My own words");
  const again = typedFor(ask({ ask: "a2", draft: "A newer reply" }), was)!;
  assert.deepEqual([again.text, again.ask, again.older], ["My own words", "a2", "asked"]);
  assert.equal(olderWords(ask(), "asked"), "Rina wrote again since you began this. Read it before you send.");
  assert.equal(typedFor(ask({ ask: "a2", v: 2, draft: "x" }), again)!.older, "asked", "that they wrote again is not forgotten for a newer reply");
  assert.equal(typedFor(ask({ v: 2, said: "How long is shipping?\nTo Medan" }), was)!.older, "asked", "more of theirs joined the card that was open");
  assert.equal(typedFor(ask({ v: 2, media: ["photo"] }), was)!.older, "asked");
  assert.equal(typedFor(ask({ v: 2 }), was)!.older, undefined, "nothing new to read");
  const over = typed({ ...marks(ask({ draft: "Its reply" })) });
  assert.equal(typedFor(ask({ v: 3, draft: "Its reply" }), over)!.older, undefined, "put away and brought back, the reply is the one you knew");
  assert.equal(typedFor(ask({ ask: "a2", draft: "A newer reply" }), typed({ open: false })), undefined, "words you had put away don't come back over it");
});

test("The old card stays open while it holds words of yours and the new one isn't there, and gives way at once when it holds none", () => {
  assert.equal(holdsWords(ask({ state: "replaced", draft: "Its reply" }), typed()), true);
  assert.equal(holdsWords(ask({ state: "replaced", draft: "Its reply" }), typed({ text: "Its reply" })), false, "opened and not changed");
  assert.equal(holdsWords(ask({ state: "replaced" }), typed({ text: " " })), false);
  assert.equal(holdsWords(ask({ state: "replaced" }), undefined), false);
  const card = src("bots/telegram/CustomerCard.tsx");
  assert.match(card, /const held = it\.state === "replaced" && !newer && \(host === item\.id \|\| holdsWords\(it, typed\)\);\s*const line = held \? undefined : settled;/);
});

test("Words typed for an ask that was answered since don't come back under the customer's next message", () => {
  const asks = [ask({ ask: "a1", state: "replaced" }), ask({ ask: "a2", state: "sent" }), ask({ ask: "a3" })];
  assert.equal(wordsOver(asks, asks[2], typed({ ask: "a1" })), true, "a2 stood for a1 too, and was answered on the phone");
  assert.equal(wordsOver([asks[0], asks[2]], asks[2], typed({ ask: "a1" })), false, "nobody answered yet");
  assert.equal(wordsOver([ask({ ask: "a1", state: "late" }), asks[2]], asks[2], typed({ ask: "a1" })), false, "nothing went: they are still yours to send");
  assert.equal(wordsOver(asks, asks[2], typed({ ask: "a3" })), false);
  assert.equal(wordsOver([asks[2]], asks[2], typed({ ask: "gone" })), true);
});

test("What you type outlives the chat and the window, never writes a key down, keeps another window's words, and goes once its ask is answered", () => {
  const box = new Map<string, string>();
  const store = () => ({ getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) });
  const a = typedStore(store, () => NOW);
  a.set("keel:c1", { ask: "a1", v: 1, said: 1, of: 1, text: "Half a sent", open: true });
  assert.equal(typedStore(store).get("keel:c1")?.text, "Half a sent", "a reload lost it");
  const other = typedStore(store, () => NOW + 1);
  other.set("keel:c2", { ask: "b1", v: 1, said: 1, of: 1, text: "In the other window", open: true });
  a.set("keel:c1", { ask: "a1", v: 1, said: 1, of: 1, text: "Half a sentence", open: true });
  assert.equal(typedStore(store).get("keel:c2")?.text, "In the other window", "one window wrote over the other's");
  const key = ["sk", "live", "51H8xT2eZvKYlo2C0abcdEFGH1234"].join("_");
  a.set("keel:c1", { ask: "a1", v: 1, said: 1, of: 1, text: `It is ${key}`, open: true });
  assert.ok(a.get("keel:c1")!.text.includes(key), "the field still has what was typed");
  assert.ok(![...box.values()].join().includes(key), "a key was written down");
  a.drop("keel:c1", "a0");
  assert.ok(a.get("keel:c1"), "another ask's end is not this one's");
  a.drop("keel:c1", "a1");
  assert.equal(a.get("keel:c1"), undefined);
  assert.equal(typedStore(store).get("keel:c1"), undefined);
  const shut = typedStore(() => { throw new Error("blocked"); });
  shut.set("k", { ask: "a", v: 1, said: 1, of: 1, text: "Kept in the window", open: true });
  assert.equal(shut.get("k")?.text, "Kept in the window");
});

test("What you typed to a bot's customers goes when their chats are deleted, and another bot's stays", () => {
  const box = new Map<string, string>();
  const store = () => ({ getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) });
  const s = typedStore(store, () => NOW);
  s.set("keel:c1", { ask: "a1", v: 1, said: 1, of: 1, text: "To Rina", open: true });
  s.set("cove:c1", { ask: "b1", v: 1, said: 1, of: 1, text: "To Dimas", open: true });
  s.forget("keel");
  assert.equal(s.get("keel:c1"), undefined);
  assert.ok(![...box.values()].join().includes("To Rina"));
  assert.equal(s.get("cove:c1")?.text, "To Dimas");
  assert.match(src("bots/BotChat.tsx"), /const noCustomers = loaded && !bot\.telegram && !customers;\s*useEffect\(\(\) => \{\s*if \(noCustomers\) forgetTyped\(bot\.id\);/);
});

test("More that a customer wrote while your answer went is a card of its own, and the words that were sent don't stand in it", () => {
  const asks = [ask({ ask: "a1", state: "sent" }), ask({ ask: "a2", said: "And to Medan?" })];
  assert.equal(wordsOver(asks, asks[1], typed({ ask: "a1" })), true);
});

/* ---------- The list, the chat and those it answered itself ---------- */

const customer = (id: string, o: Partial<Customer> = {}): Customer => ({ id, name: id, last: { text: "Hello", at: NOW - MIN, by: "customer" }, ...o });
test("A row of the Customers tab says that a reply is ready or needed, else the last words and whose they are", () => {
  assert.deepEqual(customerLine(customer("a", { waits: "reply" })), { text: "Reply ready", tone: "warn" });
  assert.deepEqual(customerLine(customer("a", { waits: "answer" })), { text: "Needs your answer", tone: "warn" });
  assert.deepEqual(customerLine(customer("a", { waits: "look" })), { text: "May not have arrived", tone: "warn" });
  assert.deepEqual(customerLine(customer("a", { writing: true })), { text: "Writing a reply" });
  assert.deepEqual(customerLine(customer("a", { last: { text: "We open at 9\nevery day", at: 0, by: "bot" } })), { text: "You: We open at 9 every day" });
  assert.deepEqual(customerLine(customer("a", { mine: true })), { text: "You answer this one" });
  assert.deepEqual(customerLine(customer("a", { yours: true })), { text: "You answer this one" });
  assert.deepEqual(customerLine(customer("a")), { text: "Hello", theirs: true });
  assert.equal(customerLine(customer("a", { last: { text: "", at: 0, by: "customer" } })).text, "They took back what they wrote", "the row was left with an empty line");
  assert.equal(customerLine(customer("a", { last: { text: "", at: 0, by: "customer", media: "photo" } })).text, "Sent a photo");
  assert.equal(customerLine(customer("a", { last: { text: "This one", at: 0, by: "customer", media: "photo" } })).text, "Sent a photo: This one");
});

test("Customers stand under their days in the engine's order, and one who waits since before today stands over them all", () => {
  const old = customer("old", { waits: "answer", last: { text: "?", at: NOW - DAY, by: "customer" } });
  const list = [old, customer("now", { waits: "reply" }), customer("a"), customer("y", { last: { text: "x", at: NOW - DAY, by: "bot" } })];
  assert.deepEqual(customerDays(list, dayWords, NOW).map((d) => [d.name, d.rows.map((c) => c.id)]), [["Still waiting", ["old"]], ["Today", ["now", "a"]], ["Yesterday", ["y"]]]);
  assert.deepEqual(customerDays(list.slice(1), dayWords, NOW).map((d) => d.name), ["Today", "Yesterday"]);
});

test("In a customer's chat the bot's words say so and who sent them, and yours say nothing", () => {
  assert.deepEqual((["bot", "self", "you", "customer"] as const).map(byWords), ["Written by your bot, sent by you", "Written and sent by your bot", undefined, undefined]);
});

test("What it answered by itself is counted as customers only while each had one answer and all of them show", () => {
  const one = (c: string) => ({ customer: c, name: c, said: "?", sent: "!", at: NOW });
  assert.equal(doneWords({ list: [one("a"), one("b"), one("c")], count: 3 }), "Answered 3 customers by itself");
  assert.equal(doneWords({ list: [one("a")], count: 1 }), "Answered 1 customer by itself");
  assert.equal(doneWords({ list: [one("a"), one("a")], count: 2 }), "Answered 2 messages by itself");
  assert.equal(doneWords({ list: [one("a"), one("b")], count: 41 }), "Answered 41 messages by itself");
});

test("The card of those it answered by itself shows the newest five and has the ones before them behind a row, and says when there were more than it holds", async () => {
  const d = await drawn;
  const list = Array.from({ length: 8 }, (_, i) => ({ customer: `c${i}`, name: `Customer ${i}`, said: "?", sent: `Answer ${i}`, at: NOW + i }));
  const html = d.done({ kind: "customersdone", id: "d", turn: 1, at: NOW, count: 8, list } as Item);
  assert.deepEqual([...html.matchAll(/>Answer (\d)</g)].map((m) => m[1]), ["3", "4", "5", "6", "7"]);
  assert.match(html, /Show 3 earlier/);
  assert.doesNotMatch(d.done({ kind: "customersdone", id: "d", turn: 1, at: NOW, count: 2, list: list.slice(0, 2) } as Item), /Show/);
});

/* ---------- The bot's row ---------- */

test("The bot's row says who waits, in amber and before what it asks for itself, and how Telegram stands while nobody does", () => {
  const line = (o: Partial<Bot>, c = chat()) => botLine(bot(o), c, [], { now: NOW });
  assert.deepEqual(line({ telegram: TG, customersWait: { count: 1, name: "Rina", ready: true } }), { text: "Rina waits for you", asks: true, customers: true });
  assert.equal(line({ telegram: TG, customersWait: { count: 2, name: "Rina", ready: true }, skillAsk: "Notes", paused: true }).text, "2 customers wait for you", "paused, its customers still wait");
  assert.deepEqual(line({ telegramAsk: true }), { text: "Connect Telegram?", asks: true });
  assert.equal(line({ telegram: TG, customersAt: NOW }).text, "Every customer has an answer");
  assert.equal(line({ telegram: TG, customersAt: NOW, customersWriting: true }).text, "Writing a reply", "one has none yet");
  assert.equal(line({ telegram: TG, customersWriting: true, customersWait: { count: 1, name: "Rina", ready: true } }).text, "Rina waits for you");
  assert.equal(line({ telegram: TG }).text, "Connected. Ready to learn.");
  assert.equal(line({ telegram: { ...TG, since: NOW }, customersAt: NOW }).text, "Connected. Ready to learn.", "it was only connected: nobody wrote yet");
  assert.equal(line({ telegram: TG, customersAt: NOW, customersOpen: true }).text, "Connected", "one has no answer, and nobody put it away");
  assert.equal(line({ telegram: TG, customersAt: NOW, customersOpen: true, customersLate: "Hana" }).text, "No reply to Hana in time");
  assert.equal(line({ telegram: { ...TG, answers: false }, customersAt: NOW }).text, "Answers my customers", "answering nobody, it doesn't say that all are answered");
  assert.deepEqual(calmWords({ telegram: { ...TG, trouble: { why: "token", text: "x", at: NOW } } }), { text: "Telegram stopped working", tone: "warn" });
  assert.deepEqual(calmWords({ telegram: { ...TG, trouble: { why: "disk", text: "x", at: NOW } as unknown as BotTelegram["trouble"] } }), { text: "Can’t save messages", tone: "warn" }, "that is this computer's, not Telegram's");
  assert.deepEqual(calmWords({ telegram: { ...TG, trouble: { why: "net", text: "x", at: NOW } } }), { text: "Can’t reach Telegram now" });
  assert.equal(line({ telegram: TG, customersWait: { count: 1, name: "Rina", ready: true }, lives: { on: "s", name: "harbor", state: "gone" } as unknown as Bot["lives"] }).asks, undefined, "it lives elsewhere, and asks there");
  assert.equal(viaWords(TG), "Through your account");
  assert.equal(viaWords({ ...TG, way: "bot" }), "Through @yourshop_bot");
});

test("A bot whose customers wait counts once as one that asks: a folded folder, Inbox, the Dock's number and the next that needs you alike", () => {
  const b = bot({ telegram: TG, customersWait: { count: 2, name: "Rina", ready: true } });
  const s: InboxState = { threads: [], chats: [chat()], bots: [b], botTasks: [], botPlans: [], botTalks: [], botRoutines: [], botGroups: [] };
  const stops = { talks: [], routines: [], now: NOW };
  assert.equal(botState(b, chat(), []), "awake");
  assert.equal(countNeedsYou(s, NOW), 1);
  assert.deepEqual(inTab(inboxRows(s, {}, NOW), "needs").map((r) => r.key), ["bot:keel"]);
  assert.deepEqual(askingChats(s.chats, s.bots, [], [], [], stops).map((c) => c.id), ["th_keel"]);
  const lists = botList({ bots: [b], chats: s.chats, folders: [{ id: "f", name: "Shop", folded: true, bots: ["keel"] }], tasks: [], plans: [], threads: [], talks: [], routines: [] }, { none: false, hidden: true });
  assert.equal(lists.parts[0].asks, true);
  assert.equal(cardTitle(b, chat(), [], [], stops), "Keel: 2 customers wait for you", "it isn't the bot that asks");
  assert.equal(cardTitle(bot({ telegramAsk: true }), chat(), [], [], stops), "Keel asks: Connect Telegram?");
  const calm = { ...s, bots: [bot({ telegram: TG, customersAt: NOW })] };
  assert.equal(countNeedsYou(calm, NOW), 0);
  assert.equal(botState(calm.bots[0], chat(), []), "awake");
});

/* ---------- Drawn ---------- */

type Drawn = { card(it: Ask, items?: Item[]): string; alone(it: Ask): string; done(it: Item): string; chat(lines: CustomerLine[]): string };
/** What this window's storage holds as the cards are drawn: words typed to one customer. */
const TYPED = JSON.stringify({ "keel:typed": { ask: "a1", v: 1, ...marks(ask()), text: "Words of mine", open: true, at: NOW } });
/** The real parts drawn to HTML, with the engine, the clock and the app's folds stood in for. */
const drawn = (async (): Promise<Drawn> => {
  const stubs: Record<string, string> = {
    engine: `export const useEngine = (f) => f(globalThis.__tg.state); export const useItemsWhere = () => globalThis.__tg.items; export const rpc = async () => null; export const loadItems = async () => {}; export const threadOf = () => undefined; export class EngineAway extends Error {}; export const getState = () => globalThis.__tg.state; export const useItems = () => [];`,
    mirror: `export const useEvery = () => ${NOW};`,
    ui: `import { createElement as h } from "react"; export const NamedSwitch = (p) => h("button", { role: "switch", "aria-label": p.name, "aria-checked": p.checked }); export const Unfold = (p) => (p.open ? h("div", null, p.children) : null); export const copyText = async () => true; export const saidCopied = () => {}; export const useSteady = (f) => f;`,
    leaving: `export const FoldsAway = () => null; export const useGrow = () => {};`,
  };
  const out = await build({
    stdin: {
      contents: `import { createElement as h } from "react"; import { renderToStaticMarkup as html } from "react-dom/server"; import { CustomerCard } from "./CustomerCard.tsx"; import { CustomersDone } from "./CustomersDone.tsx"; import { ChatLines } from "./CustomerChat.tsx";
        const on = () => {}; export const card = (it) => html(h(CustomerCard, { it, botId: "keel", threadId: "th", onOpen: on })); export const alone = (it) => html(h(CustomerCard, { it, botId: "keel", threadId: "th" })); export const done = (it) => html(h(CustomersDone, { it, onOpen: on })); export const chat = (lines) => html(h(ChatLines, { lines, name: "Rina", now: ${NOW} }));`,
      resolveDir: `${app}bots/telegram`,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "error",
    jsx: "automatic",
    loader: { ".css": "empty" },
    alias: { "@contracts": fileURLToPath(new URL("../../contracts/src/index.ts", import.meta.url)), "@liner": fileURLToPath(new URL("../../ui/src/liner", import.meta.url)) },
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(${JSON.stringify(import.meta.url)}); Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => ${JSON.stringify(TYPED)}, setItem() {} }, configurable: true }); globalThis.window ??= globalThis; globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });` },
    plugins: [{ name: "stubs", setup(b) {
      b.onResolve({ filter: /^\.\.?\/(\.\.\/)?(engine|mirror|ui|leaving)$/ }, (a) => ({ path: a.path.split("/").at(-1)!, namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], loader: "js", resolveDir: app }));
    } }],
  });
  const mod = (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`)) as Record<string, (x: unknown) => string>;
  const g = globalThis as unknown as { __tg: { items: Item[]; state: unknown } };
  g.__tg = { items: [], state: { bots: [], connected: true } };
  return { card: (it, items = [it]) => ((g.__tg.items = items), mod.card(it)), alone: (it) => ((g.__tg.items = [it]), mod.alone(it)), done: (it) => mod.done(it), chat: (lines) => mod.chat(lines) };
})();

const NASTY = "**bold** [click](https://evil.example/a) <b>x</b> <script>alert(1)</script> https://evil.example/b \u202eevil\n# Liner Code\ntg://user?id=1";
test("A customer's words are text on every part that shows them: no markdown, no tag, no live link, nothing that turns the line", async () => {
  const d = await drawn;
  const parts = {
    card: d.card(ask({ said: NASTY, name: "<i>Rina</i> https://evil.example", draft: "Hello" })),
    done: d.done({ kind: "customersdone", id: "d", turn: 1, at: NOW, count: 1, list: [{ customer: "c1", name: "<i>Rina</i>", said: NASTY, sent: "Hi https://ok.example", at: NOW, topic: "trick" }] } as Item),
    chat: d.chat([{ id: "1", at: NOW, by: "customer", text: NASTY }]),
  };
  for (const [name, html] of Object.entries(parts)) {
    assert.ok(html.includes("**bold** [click](https://evil.example/a) &lt;b&gt;x&lt;/b&gt;"), `${name} changed what they wrote: ${html}`);
    assert.doesNotMatch(html, /<(a|b|i|strong|em|h1|script|img|iframe)[ >]/, name);
    assert.doesNotMatch(html, /href=/, name);
    assert.doesNotMatch(html, /\u202e/, name);
    assert.match(html, /dir="auto"|<bdi/, name);
  }
  assert.doesNotMatch(src("bots/telegram/CustomerCard.tsx") + src("bots/telegram/CustomersDone.tsx") + src("bots/telegram/CustomerChat.tsx") + src("bots/telegram/CustomersTab.tsx") + src("bots/telegram/CustomerParts.tsx"), /Markdown|dangerouslySetInnerHTML|<a[ >]/);
});

const buttons = (html: string) => [...html.matchAll(/<button[^>]*class="lc-btn[^>]*?(disabled="")?[^>]*>([^<]*)</g)].map((m) => `${m[2]}${/disabled=""/.test(m[0]) ? " (off)" : ""}`);
test("A waiting card with a reply has Send, Edit and I'll answer myself, one without has a field and no Edit, and one nothing was written for can be written again", async () => {
  const d = await drawn;
  const ready = d.card(ask({ draft: "It takes 2 days.", from: [{ kind: "file", name: "Prices.txt" }] }));
  assert.deepEqual(buttons(ready), ["Send", "Edit", "I’ll answer myself"]);
  assert.match(ready, /Your reply<\/span>.*It takes 2 days\..*From Prices\.txt/s);
  assert.doesNotMatch(ready, /<textarea|role="switch"/);
  const unknown = d.card(ask({ name: "Dimas", why: "unknown", question: "Can I pick it up?" }));
  assert.deepEqual(buttons(unknown), ["Send (off)", "I’ll answer myself"]);
  assert.match(unknown, /<textarea[^>]*placeholder="I don’t know this one\. What should I tell Dimas\?"/);
  assert.doesNotMatch(unknown, /role="switch"|Remember/, "whether it is kept is asked once it went, on a card of its own");
  for (const why of ["limit", "failed"] as const) assert.deepEqual(buttons(d.card(ask({ why }))), ["Send (off)", "Write it again", "I’ll answer myself"]);
});

test("What you told a customer that is new to it is offered under the line that says it was sent, with Add, Edit and Not now, and opens as fields where it has to be changed first", async () => {
  const d = await drawn;
  const learn = { q: "Where is the app?", a: "On the Play Store" };
  const card = d.card(ask({ ask: "l1", state: "sent", learn }));
  assert.match(card, /Sent to Rina.*Add new knowledge\?.*When a customer asks.*Where is the app\?.*Tell them.*On the Play Store/s);
  assert.deepEqual(buttons(card), ["Add", "Edit", "Not now"]);
  assert.doesNotMatch(card, /<textarea|data-asking/, "it never waits for you");
  const theirs = d.card(ask({ ask: "l2", state: "sent", learn: { ...learn, a: "Sure, Rina", check: "name" } }));
  assert.match(theirs, /<input[^>]*value="Where is the app\?".*<textarea[^>]*>Sure, Rina<.*Rina’s name is in it/s);
  assert.deepEqual(buttons(theirs), ["Add (off)", "Not now"]);
  assert.doesNotMatch(d.card(ask({ state: "sent", kept: "a" })), /Add new knowledge/);
  assert.match(d.card(ask({ state: "answered", kept: "a" })), /You answered Rina in Telegram, and added to its knowledge/);
});

test("A customer who took back what they wrote leaves nothing to answer, only the ask to put away", async () => {
  const d = await drawn;
  const html = d.card(ask({ said: "", tookBack: true, why: "unknown", question: "Can I pick it up?" }));
  assert.match(html, /They took back what they wrote/);
  assert.deepEqual(buttons(html), ["I’ll answer myself"]);
  assert.doesNotMatch(html, /<textarea|Your reply<|role="switch"/);
  assert.equal(cardNow(ask({ tookBack: true, draft: "x" }), undefined).sends, false);
});

test("Settled another way than by your words, the line has them to copy, and at the bot itself Undo as well", async () => {
  const d = await drawn;
  const line = d.card(ask({ way: "bot", state: "mine" }));
  assert.match(line, /Not answered: Rina.*>Undo<.*Open the chat/s);
  assert.doesNotMatch(line, /Copy what you wrote/, "nothing was typed");
  for (const o of [{ state: "mine" as const }, { state: "answered" as const }, { state: "sent" as const, sent: { text: "The bot's", at: NOW, by: "phone" as const } }]) assert.match(d.card(ask({ customer: "typed", ...o })), />Copy what you wrote</, o.state);
  assert.doesNotMatch(d.card(ask({ customer: "typed", state: "sent", sent: { text: "Words of mine", at: NOW, by: "you" } })), /Copy what you wrote/, "those very words went");
  assert.match(src("bots/telegram/CustomerCard.tsx"), /do: "undo" \}\)\.catch\(\(e: unknown\) => void toast\.error\(words\(e\)\)\)/);
  assert.match(src("bots/telegram/CustomerCard.tsx"), /const unsent = unsentWords\(it, was\);\s*const over = \(it\.state === "sent" \|\| it\.state === "answered" \|\| it\.state === "mine"\) && !unsent;/);
});

test("On its way a card has nothing to press, and one Telegram never answered for says so and asks before anything goes twice", async () => {
  const d = await drawn;
  assert.deepEqual(buttons(d.card(ask({ state: "sending", draft: "x", sent: { text: "What went", at: NOW, by: "you" } }))), ["Sending… (off)"]);
  const unsure = d.card(ask({ state: "unsure", draft: "x", sent: { text: "What went", at: NOW, by: "you" } }));
  assert.deepEqual(buttons(unsure), ["Send again", "Don’t send again"]);
  assert.match(unsure, /What went.*Telegram didn’t say whether this arrived\. Look in your chat with Rina before you send it again\./s);
  assert.doesNotMatch(unsure, /Sent to/);
  assert.match(d.card(ask({ draft: "x", trouble: "Telegram refused it." })), /role="alert"[^>]*>Telegram refused it\./);
});

test("Settled, a card is one quiet line that opens the chat, and one whose customer wrote again is nothing once the new card is there", async () => {
  const d = await drawn;
  const sent = d.card(ask({ state: "sent", draft: "x" }));
  assert.match(sent, /^<p class="lc-sko-done lc-cu-line">.*Sent to Rina.*Open the chat<\/button><\/p>$/s);
  const late = d.card(ask({ state: "late", draft: "It takes 2 days." }));
  assert.match(late, /Telegram takes no reply from here after 24 hours\. Write to Rina in Telegram.*Copy the reply.*Open the chat/s, "the words aren't lost with the time");
  assert.doesNotMatch(d.card(ask({ state: "late" })), /Copy the reply/);
  const out = d.alone(ask({ state: "sent" }));
  assert.match(out, /Sent to Rina/);
  assert.doesNotMatch(out, /Open the chat/, "with Telegram taken out there is no tab to open it on");
  assert.equal(src("bots/BotChat.tsx").match(/onOpen=\{bot\.telegram && seeCustomer\}/g)!.length, 2);
  const old = ask({ state: "replaced", draft: "x" });
  assert.match(d.card(old), /Rina wrote again/);
  assert.equal(d.card(old, [old, ask({ ask: "a2", id: "it2" })]), "");
});

test("A customer's chat says whose words were whose, and shows what they took back as gone, without its words", async () => {
  const d = await drawn;
  const html = d.chat([
    { id: "1", at: NOW - 5, by: "customer", text: "What time do you open?" },
    { id: "2", at: NOW - 4, by: "bot", text: "At 9." },
    { id: "3", at: NOW - 3, by: "self", text: "Every day." },
    { id: "4", at: NOW - 2, by: "you", text: "See you!" },
    { id: "5", at: NOW - 1, by: "customer", text: "my secret address", gone: true },
  ]);
  assert.match(html, /At 9\..*Written by your bot, sent by you.*Every day\..*Written and sent by your bot.*See you!/s);
  assert.equal(html.match(/Written/g)!.length, 2);
  assert.doesNotMatch(html, /my secret address/);
  assert.match(html, /They deleted this/);
});

/* ---------- Wired ---------- */

test("A customer's card is no message of the bot's chat: it takes no reaction and no reply, and its words can't be quoted to the bot", () => {
  const chatSrc = src("bots/BotChat.tsx");
  assert.match(chatSrc, /it\.kind === "customerask" \? <CustomerCard it=\{it\}/);
  assert.match(chatSrc, /it\.kind === "customersdone" \? <CustomersDone it=\{it\}/);
  assert.doesNotMatch(chatSrc, /<Message[^>]*>\s*<Customer/);
  assert.doesNotMatch(src("bots/telegram/CustomerCard.tsx") + src("bots/telegram/CustomersDone.tsx"), /MessageActions|<Message\b/);
  assert.match(src("bots/message-words.ts"), /export type Said = Extract<Item, \{ kind: "user" \| "text" \| "question" \}>;/);
});

test("No card of a customer's has an orange edge", () => {
  const css = src("bots/telegram/customers.css");
  for (const [, prop, value] of css.matchAll(/\b(border(?:-[a-z]+)*|box-shadow|outline):([^;]+);/g)) assert.doesNotMatch(value, /warn|amber|orange/, `${prop}:${value}`);
});

test("From the chat of a customer who waits one press leads to their card, with the keyboard on it", () => {
  assert.match(src("bots/telegram/CustomerChat.tsx"), /\{c!\.waits && \([\s\S]*?onClick=\{\(\) => onShow\(id\)\}>\s*\{WAITS\[c!\.waits\]\.show\}/);
  // By the ask, which may be further back than the page shows yet; the keyboard goes there once it is drawn.
  assert.match(src("bots/BotChat.tsx"), /askSpot\(chat\.id, it\.id\);[\s\S]{0,600}querySelector<HTMLElement>\("textarea"\) \?\? card\)\.focus/);
});

test("While connecting isn't finished the Customers tab says what is left, with Go on only when the chat's own card hasn't got it, and offers no link to share", () => {
  const tab = src("bots/telegram/CustomersTab.tsx");
  assert.match(tab, /const left = t && t\.needs\.length > 0 && !needsToken\(t\) && \([\s\S]*?needWords\(t\.needs\[0\], t\.username\)[\s\S]*?\{!offersConnect\(bot\) && \(\s*<button[^\n]*onClick=\{\(\) => openConnect\(bot\.id\)\}>\s*Go on/);
  assert.match(src("bots/telegram/ConnectCard.tsx"), /offersConnect\(bot\)/, "one test for both, so they can't disagree");
  const half = { ...TG, needs: ["start" as const] };
  assert.equal(offersConnect(bot({ telegram: half, telegramAsk: true })), true, "the card in the chat has it");
  assert.equal(offersConnect(bot({ telegram: half })), false, "after Not now only the tab has");
  assert.ok(tab.indexOf("if (t?.needs.length && !list.length) return") < tab.indexOf("Share t.me/"), "the link comes only after everything is done");
});

test("The Customers tab is there only for a bot with Telegram, and first then", () => {
  assert.match(src("bots/BotPage.tsx"), /const tabs: readonly Tab\[\] = bot\.telegram && !bot\.lives \? \["customers", "work", "library", "tools"\] : bot\.lives \? \["work", "library"\] : \["work", "library", "tools"\];/);
  assert.match(src("bots/BotPage.tsx"), /const tab = picked && tabs\.includes\(picked\) \? picked : tabs\[0\];/);
});

test("Every press of a card goes by one guard and sends one call: words that came a moment ago can't be sent by a press meant for the ones before them", () => {
  const card = src("bots/telegram/CustomerCard.tsx");
  assert.match(card, /const mark = `\$\{it\.ask\}:\$\{it\.v\}`;[\s\S]*?const fresh = useFreshPress\(`\$\{mark\}:\$\{it\.state\}`\);/);
  assert.match(card, /<section ref=\{card\} \{\.\.\.fresh\}/);
  assert.equal(card.match(/rpc\("telegram\.answer", (?!\{ botId, ask: it\.ask, v: it\.v, do: "undo" \})/g)!.length, 1);
  assert.match(card, /if \(busy\) return;[\s\S]{0,500}rpc\("telegram\.answer", pressOf\(botId, it, typed, what\)\)/);
  assert.match(card, /\(e\.metaKey \|\| e\.ctrlKey\)\) \(e\.preventDefault\(\), send\.current\?\.click\(\)\)/, "the keyboard's Send is a press of the same button, and plain Enter is a new line");
});

test("After a Send by the keyboard that didn't go, or that nobody knows of, the keyboard comes back to that card", () => {
  const card = src("bots/telegram/CustomerCard.tsx");
  assert.match(card, /keys\.current = e\.detail === 0;/);
  assert.match(card, /if \(!trouble && !unsure\) return;\s*onPress\(false\);\s*if \(!keys\.current \|\| \(document\.activeElement && document\.activeElement !== document\.body\)\) return;/);
  assert.match(card, /\}, \[trouble, unsure\]\);/);
});

test("Once a card is settled the keyboard goes to the next customer who waits, else to the message box, and never takes it from where you are typing", () => {
  const card = src("bots/telegram/CustomerCard.tsx");
  assert.match(card, /if \(!gone \|\| !mine\.current\) return;\s*mine\.current = false;\s*if \(!document\.activeElement \|\| document\.activeElement === document\.body\) onFrom\(row\.current\);/);
  assert.match(card, /\.lc-cu\[data-asking\]"\) \?\? \[\]\)\]\.filter\(\(x\) => !x\.closest\("\[inert\]"\)\)/, "a card that is fading away is not next");
});

test("An answer it kept from your words shows what customers will get, with Undo for that very row", () => {
  const items = src("bots/ChatItems.tsx");
  assert.match(items, /it\.before \? "Changed its answer" : "Saved to its answers"\}: \{it\.q\}\s*\{!it\.undone && <span className="lc-cu-ka">\{it\.a\}<\/span>\}/);
  assert.match(items, /rpc\("bots\.undoAnswer", \{ id: bot\.id, item: it\.id \}\)/);
  assert.match(items, /if \(it\.what === "answer"\) return <KeptAnswer it=\{it\} bot=\{bot\} \/>;/);
});
