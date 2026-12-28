/*
  What the phone's page works out by itself (ui/src/phone): the code in its address, what it sends again and what it never does, how a chat
  takes in what the door says, and what goes back for a question.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PhoneItem } from "../../contracts/src/phone.ts";
import { botIn, chatAddress, codeIn } from "../../ui/src/phone/address.ts";
import { answersOf, goesOn, hasAny, NONE, pick, write, type Question } from "../../ui/src/phone/answers.ts";
import { aboutCard, listed, oneQuestion, rowsOf, withItem, withNewest, withOlder } from "../../ui/src/phone/chat.ts";
import { after, again, arrived, going, looked, next, OUT_MAX, put, readOuts, type Out } from "../../ui/src/phone/outbox.ts";
import { phoneName } from "../../ui/src/phone/phone-name.ts";

const MIN = 60_000;
const at = new Date(2026, 11, 28, 9, 0).getTime();
const me = (id: string, n: number, sent?: string): PhoneItem => ({ id, at: at + n * MIN, kind: "me", text: id, ...(sent ? { sent } : {}) });
const bot = (id: string, n: number, writing?: true): PhoneItem => ({ id, at: at + n * MIN, kind: "bot", text: id, ...(writing ? { writing } : {}) });
const out = (id: string, is: Out["is"], n = 0, who = "b"): Out => ({ id, bot: who, text: id, at: at + n * MIN, is });
const ids = (l: readonly { id: string }[]) => l.map((x) => x.id).join(" ");

/* ---------- The address ---------- */

test("Only a code that can be one is read from the address, and the computer's name in it is short and holds nothing hidden", () => {
  const code = "aB3-".repeat(8);
  assert.deepEqual(codeIn(`#c=${code}&n=main`), { code, name: "main" });
  assert.deepEqual(codeIn(`#c=${code}`), { code });
  assert.deepEqual(codeIn(`#c=${code}&n=${encodeURIComponent("my\u202ebox\n\u0000 of tea")}`), { code, name: "my box of tea" });
  assert.equal(codeIn(`#c=${code}&n=${"x".repeat(200)}`)!.name!.length, 40);
  for (const no of ["", "#", "#c=", "#c=short", "#c=has space in it", "#c=<script>alert(1)</script>", `#c=${"a".repeat(201)}`, "#bot=abc"]) assert.equal(codeIn(no), undefined, no);
  assert.equal(botIn(chatAddress("b_1/ä&c=x")), "b_1/ä&c=x");
  assert.equal(botIn(`#c=${code}`), undefined);
});

test("The Mac's list calls a phone what it is, and an iPad that says it is a Mac is an iPad", () => {
  assert.equal(phoneName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Version/18.2 Mobile/15E148 Safari/604.1", 5), "iPhone");
  assert.equal(phoneName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.2 Safari/605.1.15", 5), "iPad");
  assert.equal(phoneName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.2 Safari/605.1.15", 0), "Mac");
  assert.equal(phoneName("Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0.0.0 Mobile Safari/537.36", 5), "Android");
  assert.equal(phoneName("Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP4A.250105.002) Chrome/143.0.0.0 Mobile", 5), "Pixel 9");
});

/* ---------- What it sends again ---------- */

test("A message whose answer was lost is never sent again by itself: it is looked for in the chat, and one that isn't there waits for a press", () => {
  let o: readonly Out[] = put([], out("a", "waits"));
  assert.equal(next(o)?.id, "a");
  o = after(going(o, "a"), "a", { is: "lost" });
  assert.equal(next(o), undefined);
  // It is in the chat after all: done.
  assert.deepEqual(arrived(o, "b", [me("m1", 0, "a")]), []);
  // The chat was read since, and it isn't: it says so, and still goes nowhere by itself.
  o = looked(o, "b", new Set(["a"]));
  assert.equal(o[0].is, "no");
  assert.equal(next(o), undefined);
  assert.equal(next(again(o, "a"))?.id, "a", "a press sends it, under the same id");
});

test("One that was lost after the reading of the chat began isn't said to have failed by that reading", () => {
  assert.deepEqual(looked([out("a", "lost"), out("b", "lost")], "b", new Set(["a"])).map((x) => x.is), ["no", "lost"]);
  assert.equal(looked([out("a", "lost", 0, "other")], "b", new Set(["a"]))[0].is, "lost", "nor one of another bot's chat");
});

test("A message that was turned away unread, or never tried, goes by itself; one the door said no to doesn't, and says why", () => {
  assert.equal(next(after(going([out("a", "waits")], "a"), "a", { is: "clean" }))?.id, "a");
  const no = after(going([out("a", "waits")], "a"), "a", { is: "no", why: "Social is paused." });
  assert.equal(next(no), undefined);
  assert.equal(no[0].why, "Social is paused.");
  assert.equal(again(no, "a")[0].why, undefined);
});

test("Messages to one bot go one after the other in their order, and one bot's don't hold up another's", () => {
  const o = [out("a1", "waits", 0, "a"), out("a2", "waits", 1, "a"), out("b1", "waits", 2, "b")];
  assert.equal(next(o)?.id, "a1");
  assert.equal(next(going(o, "a1"))?.id, "b1");
  assert.equal(next(after(going(o, "a1"), "a1", { is: "ok" }))?.id, "a2");
  assert.equal(next(after(going(o, "a1"), "a1", { is: "no" }))?.id, "a2", "one that didn't go stops none behind it");
});

test("After the page loaded again what was on its way is lost until the chat says, and what was taken stays taken", () => {
  const kept = JSON.stringify([out("a", "going"), out("b", "there"), out("c", "waits"), out("d", "no"), { id: 1 }, null, { ...out("e", "waits"), is: "sent" }]);
  assert.deepEqual(readOuts(kept).map((x) => `${x.id} ${x.is}`), ["a lost", "b there", "c waits", "d no"]);
  assert.deepEqual([readOuts(null), readOuts("{}"), readOuts("{broken")], [[], [], []]);
  assert.equal(readOuts(JSON.stringify(Array.from({ length: 80 }, (_x, i) => out(`x${i}`, "waits")))).length, OUT_MAX);
});

test("A message counts as arrived under its own id, as one of several that went as one, or as the answer to a question", () => {
  const o = [out("a", "there"), out("b", "lost"), out("c", "going"), out("d", "there")];
  const items: PhoneItem[] = [{ id: "m", at, kind: "me", text: "a\nb", sent: "a", also: ["b"] }, { id: "q", at, kind: "ask", open: false, questions: [{ q: "?", options: [] }], answers: ["c"], sent: "c" }];
  assert.equal(ids(arrived(o, "b", items)), "d");
  // Taken long before the first thing that is loaded: it is higher up, not on its way for ever.
  assert.equal(ids(arrived(o, "b", [bot("later", 60)])), "b c");
  assert.equal(arrived(o, "b", []), o, "nothing changed, nothing drawn again");
});

test("A message keeps the question it was written to in all that becomes of it, and never gets one later", () => {
  let o: readonly Out[] = [{ ...out("a", "waits"), card: "q" }, out("b", "waits")];
  o = after(going(o, "a"), "a", { is: "lost" });
  o = again(looked(o, "b", new Set(["a"])), "a");
  assert.deepEqual(o.map((x) => x.card), ["q", undefined]);
  assert.deepEqual(readOuts(JSON.stringify([...o, { ...out("c", "waits"), card: 7 }])).map((x) => x.card), ["q", undefined, undefined]);
});

test("What is typed is about the question that was there with its first letter: one that comes in the middle of a word isn't answered by it", () => {
  assert.equal(aboutCard("", "Y", undefined, "q"), "q");
  assert.equal(aboutCard("Y", "Ye", undefined, "q"), undefined, "it came after the first letter");
  assert.equal(aboutCard("Y", "Ye", "q", undefined), "q", "scrolled away since");
  assert.equal(aboutCard("Yes", "", "q", "q"), undefined);
  assert.equal(aboutCard("  ", "No", "q", "q2"), "q2", "emptied, it begins anew");
  const ask = (id: string, n: number, open: boolean): PhoneItem => ({ id, at, kind: "ask", open, questions: Array.from({ length: n }, () => ({ q: "?", options: [] })) });
  assert.equal(oneQuestion([ask("q", 1, true), bot("b", 1)]), "q");
  assert.equal(oneQuestion([ask("q", 1, false)]), undefined);
  assert.equal(oneQuestion([ask("q", 1, true), ask("r", 3, true)]), undefined, "one with pages is answered on its card alone");
});

/* ---------- A chat ---------- */

test("Something new stands by when it was said, something changed where it was, and a change of what was never read is left", () => {
  const all = [me("a", 0), bot("b", 2), me("c", 4)];
  assert.equal(ids(withItem(all, bot("d", 5))), "a b c d");
  assert.equal(ids(withItem(all, bot("d", 3))), "a b d c");
  const changed = withItem(all, { ...bot("b", 9), text: "new" } as PhoneItem);
  assert.equal(ids(changed), "a b c");
  assert.equal((changed[1] as { text: string }).text, "new");
  assert.equal(withItem(all, bot("old", -5), true), all);
  assert.equal(ids(withItem(all, bot("old", -5), false)), "old a b c", "unless the chat is here from its beginning");
});

test("A message that waited for the bot's turn and is read now is one bubble all the way, not two and not none", () => {
  const all = [bot("b", 1), me("q_1", 2, "x1"), me("q_2", 3, "x2")];
  const read = withItem(all, { id: "m9", at: at + 4 * MIN, kind: "me", text: "both", sent: "x1", also: ["x2"] });
  assert.equal(ids(read), "b m9");
  assert.equal(rowsOf(all, [], "idle").find((r) => r.is === "item" && r.item.id === "q_1")!.key, rowsOf(read, [], "idle").at(-1)!.key, "and it stays the same element on the page");
});

test("Older messages go before those that are here, none twice, and a page that brings nothing new ends the asking", () => {
  const chat = { items: [me("c", 4), me("d", 5)], more: true };
  const more = withOlder(chat, { items: [me("a", 1), me("b", 2), me("c", 4)], more: true });
  assert.equal(ids(more.items), "a b c d");
  assert.equal(more.more, true);
  assert.equal(withOlder(chat, { items: [me("c", 4)], more: true }).more, false);
});

test("A chat that is read again keeps the older days that were loaded, and where something between is missing only the new page", () => {
  const chat = { items: [me("a", 1), me("b", 2), me("c", 3), bot("d", 4)], more: false };
  const joined = withNewest(chat, { items: [me("c", 3), bot("d", 4), bot("e", 5)], more: true });
  assert.equal(ids(joined.items), "a b c d e");
  assert.equal(joined.more, false, "the beginning was reached before");
  const gap = withNewest(chat, { items: [bot("x", 50), bot("y", 51)], more: true });
  assert.equal(ids(gap.items), "x y");
  assert.equal(gap.more, true);
});

test("What the door said while a chat was on its way is newer than the chat that arrives", () => {
  const card = { id: "q", at, kind: "ask" as const, open: true, questions: [] };
  const got = withNewest(undefined, { items: [card, bot("gone", 1)], more: false }, new Map<string, PhoneItem | null>([["q", { ...card, open: false }], ["gone", null], ["new", bot("new", 2)]]));
  assert.equal(ids(got.items), "q new");
  assert.equal((got.items[0] as { open: boolean }).open, false);
});

test("A day line stands over the first thing of a day and after a quiet hour, and Thinking only until its words are there", () => {
  const items = [me("a", 0), bot("b", 1), me("c", 62), me("d", 24 * 60)];
  assert.deepEqual(rowsOf(items, [], "idle").map((r) => r.is), ["when", "item", "item", "when", "item", "when", "item"]);
  assert.equal(rowsOf(items, [], "working").at(-1)!.is, "works");
  assert.equal(rowsOf([...items, bot("e", 24 * 60 + 1, true)], [], "working").at(-1)!.is, "item");
  assert.equal(rowsOf([], [out("x", "waits")], undefined).at(-1)!.is, "out");
  assert.deepEqual(rowsOf([{ ...bot("e", 0, true), text: "  " } as PhoneItem], [], "idle"), [], "words that aren't there yet are no empty bubble");
});

test("The list has who spoke last at the top, and bots on the Mac under all the others", () => {
  const b = (id: string, at: number | undefined, now: "idle" | "away" = "idle") => ({ id, name: id, face: { shape: "round" as const, tint: "ink" as const }, now, ...(at ? { at } : {}) });
  assert.equal(ids(listed([b("mac", 99, "away"), b("one", 5), b("two", 9), b("never", undefined), b("tie", 5)])), "two one tie never mac");
});

/* ---------- A question ---------- */

test("What goes back for a question is one list for each page: the labels as they stand, the person's own words last, and nothing for one passed over", () => {
  const one: Question = { q: "Which day?", options: [{ label: "Tuesday" }, { label: "Thursday" }] };
  const many: Question = { q: "Where?", options: [{ label: "Post" }, { label: "Site" }, { label: "Shop" }], several: true };
  const both = pick(many, pick(many, write(many, NONE, " and the harbour "), "Shop"), "Post");
  assert.deepEqual(answersOf([one, many, one], [pick(one, NONE, "Thursday"), both, NONE]), [["Thursday"], ["Post", "Shop", "and the harbour"], []]);
  assert.deepEqual(pick(many, both, "Shop").labels, ["Post"], "pressed again it is off");
  // With one answer to give, a press takes the place of words, and words of a press.
  assert.deepEqual(answersOf([one], [write(one, pick(one, NONE, "Tuesday"), "Monday")]), [["Monday"]]);
  assert.deepEqual(answersOf([one], [pick(one, write(one, NONE, "Monday"), "Tuesday")]), [["Tuesday"]]);
  assert.deepEqual([hasAny(NONE), hasAny(write(one, NONE, "  ")), hasAny(write(one, NONE, "x"))], [false, false, true]);
  assert.deepEqual([goesOn(one, pick(one, NONE, "Tuesday")), goesOn(many, pick(many, NONE, "Post"))], [true, false]);
});
