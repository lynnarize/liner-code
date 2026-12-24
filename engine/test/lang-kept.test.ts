// What was typed is there when the page loads again in another language: an answer in the Inbox, and a message being changed in its place.
// A message box's own draft and where the window stands were kept before (Composer.tsx, App.tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../../ui/lang/dictionary.ts";
import { editOf, keepEdit } from "../../ui/src/app/kept-edit.ts";
import { inBoth } from "./lang-load.ts";

const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const store = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

test("A comment half written in the Inbox is kept with the message boxes' drafts, by its row, and is there for the page that follows.", async () => {
  // The two are two loads of the page: what one keeps the next finds.
  const { en, id } = await inBoth<{ draftOf: (key: string) => string; keepDraft: (key: string, text: string) => void }>("ui/src/app/Composer.tsx", { Send: "Kirim" });
  en.keepDraft("inbox:issue:p1#42", "I can see this too");
  assert.equal(id.draftOf("inbox:issue:p1#42"), "I can see this too");
  assert.equal(id.draftOf("inbox:issue:p1#43"), "");
  id.keepDraft("inbox:issue:p1#42", "");
  assert.equal(en.draftOf("inbox:issue:p1#42"), "", "sent, it goes");
  const inbox = read("ui/src/app/Inbox.tsx");
  assert.match(inbox, /useState\(\(\) => draftOf\(answerKey\(draftKey\)\)\)/);
  assert.match(inbox, /keepDraft\(answerKey\(draftKey\), v\)/);
  assert.doesNotMatch(inbox, /new Map<string, string>\(\)/, "never in the page alone");
});

test("The Inbox comes back to its tab and row after a page loads again, and starts afresh when you open it yourself.", () => {
  const inbox = read("ui/src/app/Inbox.tsx");
  assert.match(inbox, /useState\(\(\) => \(started \? null : keptRead<Place \| null>\(sessionStorage, PLACE_KEY, null, isPlace\)\)\)/, "only the first of a page looks");
  assert.match(inbox, /started = true;\s+return \(\) => keptWrite\(sessionStorage, PLACE_KEY, null\);/, "leaving it lets go");
  assert.match(inbox, /useEffect\(\(\) => keptWrite\(sessionStorage, PLACE_KEY, \{ on, open \} satisfies Place\), \[on, open\]\)/);
});

test("A message being changed in its place keeps its words by the message, without a key in them, until it is sent or left.", () => {
  const s = store();
  assert.equal(editOf(s, "a"), null);
  keepEdit(s, "a", "Make it blue");
  assert.equal(editOf(s, "a"), "Make it blue");
  assert.equal(editOf(s, "b"), null, "another message isn't being changed");
  keepEdit(s, "b", null);
  assert.equal(editOf(s, "a"), "Make it blue", "nor does closing another let go of it");
  keepEdit(s, "a", "");
  assert.equal(editOf(s, "a"), "", "emptied, it is still open");
  const key = `sk-ant-api03-${"aB3".repeat(31)}-${"xY9_".repeat(3)}AA`;
  keepEdit(s, "a", `Use ${key} for it`);
  assert.ok(![...s.m.values()].join().includes(key), "a key is never written down");
  keepEdit(s, "a", null);
  assert.equal(editOf(s, "a"), null);
  s.m.set("lc:edit-message", "{broken");
  assert.equal(editOf(s, "a"), null);
  const line = read("ui/src/app/Timeline.tsx");
  assert.match(line, /useState<string \| null>\(\(\) => editOf\(sessionStorage, it\.id\)\)/);
  assert.match(line, /wound = true;\s+keepEdit\(sessionStorage, it\.id, null\);/);
});
