/*
  Your phone in Where bots live, and the pop-up that adds one (ui/src/app/bots/AddPhone.tsx, phone-add.ts).
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PHONE_CODE_MS } from "../../contracts/src/phone.ts";
import { anewIn, asAddress, cameIn, EARLY_MS, mayOwn, newOnes, phoneNote, readSeen, rowNote, withSeen } from "../../ui/src/app/bots/phone-add.ts";

const phone = (id: string, name = "iPhone", seenAt?: number) => ({ id, name, addedAt: 1, ...(seenAt ? { seenAt } : {}) });
const read = (f: string) => readFileSync(new URL(`../../ui/src/app/bots/${f}`, import.meta.url), "utf8");

test("A picture is made anew before its code runs out, at once after the Mac slept, and never one right after another", () => {
  assert.equal(anewIn(1_000_000 + PHONE_CODE_MS, 1_000_000), PHONE_CODE_MS - EARLY_MS);
  assert.equal(anewIn(1_000_000, 5_000_000), 1_000);
});

test("A phone that came in with the picture is known from those that were there before it", () => {
  assert.deepEqual(cameIn([phone("a")], [phone("a"), phone("b", "iPad")]).map((p) => p.name), ["iPad"]);
  assert.deepEqual(cameIn([phone("a"), phone("b")], [phone("a")]), [], "one that was taken away is none");
});

test("The row names the phones there are, and each phone says what it can do and when it was last here", () => {
  assert.equal(rowNote([]), "Talk to them from anywhere");
  assert.equal(rowNote([phone("a"), phone("b", "iPad")]), "iPhone and iPad");
  assert.equal(rowNote(["a", "b", "c", "d", "e"].map((x) => phone(x, x))), "a, b and c +2");
  const now = new Date(2026, 11, 28, 12, 0).getTime();
  assert.equal(phoneNote(phone("a"), now), "Chats and answers only");
  assert.equal(phoneNote(phone("a", "iPhone", new Date(2026, 11, 28, 9, 5).getTime()), now), "Chats and answers only. Last here: Today 09:05");
});

test("An address of the person's own is offered for their own server alone, and a name typed without https is taken as one with it", () => {
  assert.deepEqual([mayOwn(false, undefined, false), mayOwn(false, "tailscale", false), mayOwn(true, "instabox", false), mayOwn(false, "own", false), mayOwn(false, undefined, true)], [true, true, false, false, false]);
  assert.deepEqual([asAddress(" bots.example.com "), asAddress("https://bots.example.com"), asAddress("http://bots.example.com"), asAddress("")], ["https://bots.example.com", "https://bots.example.com", "http://bots.example.com", ""]);
});

test("The link is drawn here and shown nowhere else: not as words, not kept, not logged, and made only as the pop-up opens", () => {
  const s = read("AddPhone.tsx");
  assert.deepEqual([...s.matchAll(/\blink\b(?=[}\s.)])/g)].length > 0, true);
  assert.doesNotMatch(s, /console\.|(?:local|session)Storage[^;]*(?:link|picture)|title=\{[^}]*link|\{picture\.link\}(?! \/>)|copyText\([^)]*link/);
  assert.match(s, /<Picture link=\{picture\.link\} \/>/);
  // The row only asks how it stands, which wakes no computer.
  const row = s.slice(s.indexOf("export function PhoneRow"), s.indexOf("export function AddPhone"));
  assert.match(row, /"phones\.state"/);
  assert.doesNotMatch(row, /"phones\.add"/);
  assert.match(read("BotPlaces.tsx"), /<PhoneRow \/>/);
});

test("The picture is dark on white in both looks, with the border a camera needs", () => {
  assert.match(read("AddPhone.tsx"), /viewBox=\{`\$\{-QUIET\} \$\{-QUIET\} \$\{n\} \$\{n\}`\}/);
  assert.match(read("add-phone.css"), /\.lc-aph-pic \{[^}]*background: #fff;/);
});

test("A phone that came in while nobody looked is marked as new until the list was put away with it in", () => {
  const mine = [phone("a")];
  let seen = readSeen(null);
  assert.deepEqual(newOnes(seen, "s1", mine).map((p) => p.id), ["a"]);
  seen = readSeen(JSON.stringify(withSeen(seen, "s1", mine)));
  assert.deepEqual(newOnes(seen, "s1", mine), []);
  const more = [...mine, phone("x", "iPhone")];
  assert.deepEqual(newOnes(seen, "s1", more).map((p) => p.id), ["x"], "another of the same name too");
  assert.equal(rowNote(more, newOnes(seen, "s1", more)), "Came in since you last looked: iPhone");
  assert.deepEqual(newOnes(seen, "s2", mine).map((p) => p.id), ["a"], "each computer has its own");
  assert.deepEqual([readSeen("{broken"), readSeen("[1]"), readSeen('{"s1":[1,"a"],"s2":7}')], [{}, {}, { s1: ["a"] }]);
  const s = read("AddPhone.tsx");
  assert.match(s, /onClose=\{\(\) => \(saw\(serverId, phones\), onClose\(\)\)\}/, "putting it away is what makes them seen");
  assert.equal(s.match(/\bsaw\(/g)!.length, 1, "and nothing else does");
});

test("Before Remove stands what it does to the other phones at Instabox, and one that needs a new picture says so until it came in again", () => {
  const s = read("AddPhone.tsx");
  assert.match(s, /\{box && phones\.length > 1 && !again && <p[^>]*>Removing one shuts the others out too, until you show each a new picture\.<\/p>\}/);
  assert.match(s, /if \(box && picture\) void make\(\);/, "the picture that shows is over then as well");
  const barred = { ...phone("a"), again: true as const };
  assert.equal(phoneNote(barred), "Needs a new picture to come in again");
  assert.deepEqual(cameIn([barred], [barred]), []);
  assert.deepEqual(cameIn([barred], [phone("a")]).map((p) => p.id), ["a"]);
});

test("A command to run stands there whole: it wraps, and is never cut", () => {
  assert.match(read("AddPhone.tsx"), /className="lc-env-cmd lc-aph-cmd"/);
  const css = /\.lc-aph-cmd code \{([^}]*)\}/.exec(read("add-phone.css"))![1];
  for (const rule of ["overflow: visible", "white-space: pre-wrap", "overflow-wrap: anywhere"]) assert.ok(css.includes(rule), rule);
});
