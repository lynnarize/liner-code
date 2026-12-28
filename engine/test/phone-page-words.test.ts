/*
  What the phone's page says (ui/src/phone/words.ts): when, how a bot stands, and what is wrong when there is no way in, one plain sentence
  for each. And that the page asks for nothing a phone may not do.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { PhoneBot, PhoneItem } from "../../contracts/src/phone.ts";
import { appWords, boxNote, chatLine, gateWords, lineWhen, outLine, overLine, pressLine, rowLine, rowWhen } from "../../ui/src/phone/words.ts";

const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min).getTime();
const now = at(2026, 12, 28, 21, 50);
const nova = (p: Partial<PhoneBot> = {}): PhoneBot => ({ id: "n", name: "Nova", face: { shape: "round", tint: "ink" }, now: "idle", ...p });

test("A row says the time today, then the day, then the date, and a line in the chat always the time too", () => {
  assert.deepEqual([at(2026, 12, 28, 21, 42), at(2026, 12, 27, 23, 59), at(2026, 12, 25, 8, 23), at(2026, 12, 2, 8, 23), at(2025, 12, 2, 8, 23)].map((t) => rowWhen(t, now)), ["21:42", "Yesterday", "Friday", "2 Dec", "2 Dec 2025"]);
  assert.deepEqual([at(2026, 12, 28, 17, 40), at(2026, 12, 27, 23, 59), at(2026, 12, 25, 8, 23), at(2026, 12, 2, 8, 23)].map((t) => lineWhen(t, now)), ["Today 17:40", "Yesterday 23:59", "Friday 08:23", "2 December 08:23"]);
  assert.equal(rowWhen(at(2026, 12, 29, 0, 1), at(2026, 12, 28, 23, 59)), "00:01", "a phone whose clock is behind says no strange day");
});

test("A bot's row says what it waits for, that it works or is paused, or the last thing said; one on the Mac says where it is", () => {
  assert.deepEqual(rowLine(nova({ now: "needs", last: "Send this answer?" })), { text: "Asks: Send this answer?", lit: true });
  assert.deepEqual([rowLine(nova({ last: "Done." })), rowLine(nova({ now: "working", last: "Done." })), rowLine(nova({ now: "paused" })), rowLine(nova()), rowLine(nova({ now: "away" }))].map((x) => x.text), ["Done.", "Working…", "Paused", "Nothing said yet", "On your Mac"]);
  assert.equal(chatLine(nova(), "up", "main"), "Always on");
  assert.equal(chatLine(nova({ now: "working" }), "waking", "main"), "Waking main…", "how it stood is no news while nothing can be known");
});

test("Each way there can be no way in has its own words, with the computer's name where it is known", () => {
  const gate = (at: "stranger" | "removed" | "shut" | "opening", way: "up" | "waking" | "away" | "offline" | "barred", computer = "main") => gateWords({ at, way, computer })?.title;
  assert.deepEqual([gate("stranger", "up"), gate("removed", "up"), gate("shut", "up"), gate("opening", "waking"), gate("opening", "away"), gate("opening", "offline"), gate("opening", "waking", ""), gate("opening", "away", "")], ["This phone isn’t added", "This phone was removed", "This browser can’t stay added", "Waking main…", "main doesn’t answer", "No internet on this phone", "Waking your computer…", "Your computer doesn’t answer"]);
  assert.equal(gate("opening", "barred"), "This phone needs a new picture");
  assert.match(boxNote(nova(), "barred", "main")!.text, /as it is when a phone is removed.*new picture/);
  assert.match(readFileSync(new URL("../../ui/src/phone/App.tsx", import.meta.url), "utf8"), /v\.pairing\.used \? "This picture was used already\. If that wasn’t you, remove that phone on your Mac/, "whoever saw the picture first came in with it");
  assert.equal(gate("opening", "up"), undefined, "a moment's wait is no message");
  assert.equal(boxNote(nova(), "waking", "main"), undefined);
  assert.match(boxNote(nova(), "away", "main")!.text, /goes to Nova once it answers/);
  assert.equal(boxNote(nova({ now: "paused" }), "up", "main")!.title, "Nova is paused");
});

test("Under a message stands only what the person has to know, and a failed one says the door's own reason", () => {
  const o = { id: "x", bot: "n", text: "Hi", at: now };
  assert.equal(outLine({ ...o, is: "there" }, "up", "main"), undefined);
  assert.deepEqual(outLine({ ...o, is: "going" }, "up", "main"), { text: "Sending…", late: true });
  assert.deepEqual(outLine({ ...o, is: "waits" }, "waking", "main"), { text: "Goes once main answers" });
  assert.deepEqual(outLine({ ...o, is: "no" }, "up", "main"), { text: "It didn’t go.", wrong: true });
  assert.deepEqual(outLine({ ...o, is: "no", why: "Nova is paused." }, "up", "main"), { text: "Nova is paused.", wrong: true });
  assert.match(pressLine({ is: "clean" }, "main")!, /^main can’t take it now, so nothing was sent/);
  assert.equal(pressLine({ is: "going" }, "main"), undefined);
});

test("A card that is over says what came of it, and that it was answered on another screen where it was", () => {
  const ask: PhoneItem = { id: "q", at: now, kind: "ask", open: false, questions: [], answers: ["Tuesday"] };
  assert.equal(overLine(ask, true), "Answered on another screen");
  assert.equal(overLine({ ...ask, answers: undefined } as PhoneItem, true), "It doesn’t wait for this any more", "nobody answered it: the bot went on");
  assert.equal(overLine({ id: "c", at: now, kind: "customer", open: false, key: "a", v: 1, from: "Ana", said: [], note: "Sent to Ana" }, true), "Sent to Ana");
  const app = { id: "a", at: now, kind: "app" as const, open: true, app: "Gmail", title: "Send an email", fields: [] };
  assert.deepEqual([appWords({ ...app, verb: "send" }).yes, appWords({ ...app, verb: "delete" }).yes, appWords({ ...app, verb: "do" }).yes, appWords({ ...app, sends: true }).yes, appWords(app).yes], ["Send", "Delete", "Do it", "Send", "Do it"]);
});

test("The page has no Always allow, no yes to a card of the Mac's, and no other address than the door's five", () => {
  const dir = new URL("../../ui/src/phone/", import.meta.url);
  const all = readdirSync(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => [f, readFileSync(new URL(f, dir), "utf8")] as const);
  for (const [f, text] of all) {
    const code = text.replace(/\/\*[^]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(code, /always allow|always: true/i, f);
    assert.doesNotMatch(code, /["'`](?:https?:)?\/\/[a-z]/i, `${f} names an address of somewhere else`);
    if (f !== "main.tsx" && f !== "wire.ts") assert.doesNotMatch(code, /\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/, f);
  }
  const store = all.find(([f]) => f === "store.ts")![1];
  assert.deepEqual([...new Set([...store.matchAll(/this\.env\.get, [`"]([a-z]+)/g)].map((m) => m[1]))].sort(), ["chat", "do", "events", "pair", "state"]);
  const other = all.find(([f]) => f === "Cards.tsx")![1].split("export function OtherCard")[1];
  assert.doesNotMatch(other, /<button|onPress/);
});
