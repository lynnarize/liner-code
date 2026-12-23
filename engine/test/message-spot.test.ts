/*
  A message found by ⌘K opens its chat at that message (ui/src/app/message-spot.ts, use-spot.ts, Search.tsx).
  Run with `node --test engine/test/message-spot.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { askSpot, onSpot, spotIn, spotWaits, takeSpot } from "../../ui/src/app/message-spot.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const items = [{ id: "u1", turn: 1 }, { id: "q", turn: 1 }, { id: "echo", turn: 1 }, { id: "a1", turn: 1 }, { id: "u2", turn: 2 }, { id: "hidden", turn: 3 }];

test("A message asked for waits for its own chat alone, is taken once, and isn't kept for a visit much later", () => {
  let told = 0;
  const off = onSpot(() => told++);
  askSpot("a", "m1", 1000);
  assert.equal(told, 1, "a chat already on screen isn't told");
  assert.equal(spotWaits("b", 1001), null);
  const s = spotWaits("a", 1001);
  assert.equal(s?.itemId, "m1");
  askSpot("a", "m2", 1002);
  takeSpot(s!);
  assert.equal(spotWaits("a", 1003)?.itemId, "m2", "taking the one before let go of a newer one");
  assert.equal(spotWaits("a", 1002 + 31_000), null);
  off();
});

test("A message is found at its own block, one a card shows at the nearest block of its turn and unmarked, and one that is gone nowhere", () => {
  const drawn = (...ids: string[]) => (id: string) => ids.includes(id);
  assert.deepEqual(spotIn(items, "a1", drawn("u1", "a1")), { id: "a1", exact: true });
  assert.deepEqual(spotIn(items, "echo", drawn("u1", "q", "a1")), { id: "q", exact: false });
  assert.equal(spotIn(items, "gone", drawn("u1", "a1")), null);
  assert.equal(spotIn(items, "hidden", drawn("u1", "u2")), null, "a turn that shows nothing sends you to another turn's words");
});

test("Every chat a message can be in goes to it, and the mark doesn't move where motion is off", () => {
  assert.match(src("Search.tsx"), /onSelect: \(\) => \(askSpot\(m\.threadId, m\.itemId\), onSession\(m\.threadId\)\)/);
  for (const file of ["Session.tsx", "bots/BotChat.tsx", "security/ScanSession.tsx"]) assert.match(src(file), /useSpot\((thread|chat)\.id, scroller, loaded/, `${file} opens where it always does`);
  // The place you were at last doesn't pull the chat back from the message.
  assert.match(src("Session.tsx"), /if \(spot && getState\(\)\.items\[thread\.id\]\?\.some\(\(x\) => x\.id === spot\.itemId\)\) return;/);
  assert.match(src("use-spot.ts"), /if \(!items\.some\(\(x\) => x\.id === asked\.itemId\)\) return;/, "a message that is gone still moves the chat");
  const css = src("surfaces.css");
  assert.match(css, /html\[data-motion="full"\] \.lc-blk\[data-spot\] \{\s*transition:/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*html\[data-motion="full"\] \.lc-blk\[data-spot\] \{\s*transition: none;/);
});
