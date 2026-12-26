/*
  A message whose box has gone before the send was over (ui/src/app/draft-back.ts): its words come back to the draft it left when
  the send fails, and leave that draft when it goes. The two moves run here on a plain draft; that the message box makes them is
  read from Composer.tsx. Run with `node --test engine/test/draft-back.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cameBack, wentOut, type DraftPlace } from "../../ui/src/app/draft-back.ts";

type Pic = { name: string };
const place = (words = "", files: Pic[] = []) => {
  const now = { words, files };
  const at: DraftPlace<Pic> = { words: () => now.words, files: () => now.files, set: (w, f) => void ((now.words = w), (now.files = f)) };
  return { now, at };
};
const tide: Pic = { name: "tide.png" };
const map: Pic = { name: "map.png" };
const sent = (text: string, files: Pic[] = [], kept = text) => ({ text, kept, files });

test("A message that fails after you moved on comes back to the draft it left, with its files", () => {
  const { now, at } = place();
  cameBack(at, sent("Draw the tide table", [tide]), true, 10);
  assert.deepEqual(now, { words: "Draw the tide table", files: [tide] });
});

test("What you wrote in that chat since is kept, and the failed message stands after it", () => {
  const { now, at } = place("And the moon\n", [map]);
  cameBack(at, sent("Draw the tide table", [tide, map]), true, 10);
  assert.deepEqual(now, { words: "And the moon\n\nDraw the tide table", files: [map, tide] });
  // A short one is put back even where the newer words happen to hold it.
  const short = place("look at this");
  cameBack(short.at, sent("ok"), true, 10);
  assert.equal(short.now.words, "look at this\n\nok");
});

test("A message that failed before its words left the draft isn't written there twice, and no draft takes more files than a message may have", () => {
  const { now, at } = place("Draw the tide table", [tide]);
  cameBack(at, sent("Draw the tide table", [tide]), false, 10);
  assert.deepEqual(now, { words: "Draw the tide table", files: [tide] });
  const full = place("", [map]);
  cameBack(full.at, sent("", [tide, { name: "third.png" }]), true, 2);
  assert.deepEqual(full.now, { words: "", files: [map, tide] });
});

test("A message that went out after you moved on leaves the draft, so it isn't there to be sent again", () => {
  const { now, at } = place("Draw the tide table", [tide, map]);
  assert.equal(wentOut(at, sent("Draw the tide table", [tide])), true);
  assert.deepEqual(now, { words: "", files: [map] }, "a file added since stays");
  // A draft is kept without a key that was in its words.
  const key = place("The token is ");
  assert.equal(wentOut(key.at, sent("The token is abc", [], "The token is ")), true);
  assert.equal(key.now.words, "");
  // The draft a queued message being edited had pushed aside comes back in its place.
  const edited = place("The message as edited");
  wentOut(edited.at, sent("The message as edited"), "What I was writing");
  assert.equal(edited.now.words, "What I was writing");
});

test("Words changed since the message was taken stay as they are", () => {
  const { now, at } = place("Draw the tide table and the moon");
  assert.equal(wentOut(at, sent("Draw the tide table")), false);
  assert.equal(now.words, "Draw the tide table and the moon");
});

test("The message box does both when it has gone, in the box on screen for that draft or in what is kept of it", () => {
  const src = readFileSync(new URL("../../ui/src/app/Composer.tsx", import.meta.url), "utf8");
  const send = src.slice(src.indexOf("  const send = async (how: Outgoing"), src.indexOf("  const addFiles = "));
  assert.match(src, /const here = useRef\(true\);\s*useEffect\(\(\) => \(\(here\.current = true\), \(\) => void \(here\.current = false\)\), \[\]\);/);
  assert.match(send, /left = here\.current \? box\.current\.text === said : wentOut\(draftPlace\(key\), draft, edit\?\.draft\);\s*setText\(/, "a box that has gone leaves the words it sent in its draft");
  assert.match(send.slice(send.indexOf("} catch (e) {")), /if \(!here\.current\) cameBack\(draftPlace\(key\), draft, left, MAX_FILES\);\s*setText\(/, "a failed send of a box that has gone loses its words");
  assert.match(send, /const key = draftKey;/, "the key is the one the message was sent from");
  assert.match(src, /const draftPlace = \(key: string\): DraftPlace<File> => shownBoxes\.get\(key\) \?\? \{/);
});

test("Tasks of a split that didn't start are back in the draft too, when you left before it was over", () => {
  const src = readFileSync(new URL("../../ui/src/app/Composer.tsx", import.meta.url), "utf8");
  // The check says "The rest is back in the box", and the box it knew has gone by then.
  assert.match(src, /keep: \(t\) => \(here\.current \? setText\(\(cur\) => \(cur\.trim\(\) \? cur : t\)\) : cameBack\(draftPlace\(draftKey\), \{ text: t, kept: t, files: \[\] \}, true, MAX_FILES\)\) \}\);/);
});

test("Words that come back while you write in that box again leave the caret in yours", () => {
  const src = readFileSync(new URL("../../ui/src/app/Composer.tsx", import.meta.url), "utf8");
  const set = src.slice(src.indexOf("    const mine: DraftPlace<File> = {"), src.indexOf("    shownBoxes.set(draftKey, mine);"));
  // Taken before the text changes, and only when it does: one left over would move the caret at the next letter.
  assert.match(set, /if \(el && document\.activeElement === el && words !== box\.current\.text\) caretStays\.current = \[el\.selectionStart, el\.selectionEnd\];\s*setText\(words\);/);
  assert.match(src, /useLayoutEffect\(\(\) => \{\s*const at = caretStays\.current;\s*caretStays\.current = null;\s*if \(at\) field\.current\?\.setSelectionRange\(at\[0\], at\[1\]\);\s*\}, \[text\]\);/);
});
