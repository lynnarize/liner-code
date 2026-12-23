/*
  What the owner asked for after trying the bots (2026-12-23): a bot's question takes your own answer as its last row, and a bot's
  face notices the mouse. The rules that need no page run here; how they are drawn is read from the source.
  Run with `node --test engine/test/bots-own-answer.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");

test("A bot's question ends with a row for your own answer, with the next letter, sent by Enter or its arrow and never by the letter", () => {
  const cards = read("bots/BotCards.tsx");
  // It stands while the card asks, and folds away with the rows you didn't pick once it is answered (motion-bots.test.ts).
  assert.match(cards, /\{life\.mounted && \(\s*<Answer stays=\{asking\}>\s*<OwnAnswer letter=\{letterOf\(all\.length\)\} question=\{q\.question\} busy=\{busy \|\| !asking\}[^\n]* onSay=\{\(text\) => answer\(\{ \[q\.question\]: text \}\)\} \/>/, "an answered card keeps the field, or its words go nowhere");
  const own = cards.slice(cards.indexOf("function OwnAnswer("), cards.indexOf("function OwnPill("));
  assert.match(own, /data-letter=\{letter\}/);
  assert.match(own, /const say = \(\) => text\.trim\(\) && !busy && onSay\(text\.trim\(\)\);/, "an empty answer can be sent, or one sent twice");
  assert.match(own, /if \(e\.nativeEvent\.isComposing \|\| e\.keyCode === 229\) return;/, "the Enter of an IME sends the answer");
  // Its letter puts the caret in it; the other letters answer.
  assert.match(cards, /b instanceof HTMLInputElement \? b\.focus\(\) : b\.click\(\)/);
  // Two questions on one card: your own is one more pill for each.
  assert.match(cards, /\{asking && <OwnPill busy=\{busy\} /);
});

test("A bot's face hops once as the mouse comes to its row and its eyes follow, only with faces moving, and a small sign stays still", async () => {
  const { glance, GREETS_FROM } = await import("../../ui/src/app/bots/glance.ts");
  assert.deepEqual(glance(0, 0, 40), { x: 0, y: 0 });
  const right = glance(200, 0, 40);
  assert.ok(right.x > 1.5 && right.x < 3 && right.y === 0, JSON.stringify(right));
  assert.ok(glance(-200, 0, 40).x < 0);
  assert.ok(Math.abs(glance(0, 200, 40).y) < right.x, "up and down they have less room");
  assert.ok(glance(10, 0, 40).x < right.x / 4, "a pointer nearly on the face turns the eyes all the way");
  assert.equal(GREETS_FROM, 22, "the 20px sign at a session's end hops as you run down the list");
  const greet = read("bots/face-greet.ts");
  assert.match(greet, /if \(!host \|\| !facesMove\(\)\) return;/, "faces hop with Faces move off or with reduced motion");
  assert.match(greet, /e\.pointerType === "mouse"/);
  // The eyes move by `translate`, since a blink is a transform.
  assert.match(greet, /on\.eyes\.style\.translate = /);
  assert.match(read("bots/Face.tsx"), /import "\.\/face-greet";/);
});
