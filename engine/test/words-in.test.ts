/*
  A reply's words come in evenly (ui/src/app/words-in.ts, drawn by Streamed.tsx): a word or two on every frame, where they came in
  clumps twenty times a second. Run with `node --test engine/test/words-in.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FADED_MS, JOIN_AT, joined, newClock, wordsAt, wordsOn, type Shown } from "../../ui/src/app/words-in.ts";

const src = (name: string) => readFileSync(new URL(`../../ui/src/app/${name}`, import.meta.url), "utf8");
const prose = (words: number) => Array.from({ length: words }, (_, i) => `word${i}`).join(" ");
const none = (): Shown => ({ end: 0, pieces: [] });

/** Plays `text` at `speed` words a second on a screen of `hz`, and says how many words each frame brought. */
const play = (text: string | ((now: number) => string), speed: number, ms: number, hz = 60) => {
  const clock = newClock();
  const brought: number[] = [];
  let shown = none();
  for (let i = 1; (i * 1000) / hz <= ms; i++) {
    const now = 1000 + (i * 1000) / hz;
    const all = typeof text === "string" ? text : text(now - 1000);
    const next = wordsAt(shown, all, speed, clock, now);
    brought.push(next ? all.slice(shown.end, next.end).trim().split(/\s+/).length : 0);
    if (next) shown = next;
  }
  return { brought, shown };
};

test("The words of a reply come one or two at a frame, and no frame is left out", () => {
  const { brought } = play(prose(1000), 70, 1000);
  assert.ok(Math.max(...brought) <= 2, `a clump of ${Math.max(...brought)} words came at once`);
  assert.ok(brought.filter((n) => !n).length <= 2, "frames went by with nothing new, which reads as a stutter");
});

test("The words come at the pace they are given, on a screen of 60 frames a second as on one of 120", () => {
  for (const hz of [60, 120])
    for (const speed of [70, 300]) {
      const total = play(prose(5000), speed, 2000, hz).brought.reduce((a, n) => a + n, 0);
      assert.ok(Math.abs(total - speed * 2) <= speed * 0.05 + 2, `${total} words in 2 s at ${speed} a second and ${hz} frames`);
    }
});

test("Words that arrive at every frame don't start the time again", () => {
  // Each new text used to begin the wait anew, so a fast reply stood still until it paused.
  const all = prose(2000);
  const { brought } = play((ms) => all.slice(0, 40 + ms), 70, 1000);
  assert.ok(brought.reduce((a, n) => a + n, 0) >= 60, "a reply that kept coming hardly moved");
});

test("After a wait for more words the wait's own words don't land all at once", () => {
  const clock = newClock();
  const text = prose(500);
  const first = wordsAt(none(), text, 70, clock, 1000) ?? none();
  const next = wordsAt(first, text, 70, clock, 6000);
  assert.ok(!next || text.slice(first.end, next.end).trim().split(/\s+/).length <= 2, "a window that was hidden threw a paragraph in");
});

test("The last words end the reply exactly, with whatever space it ends in", () => {
  const text = "One two  three\n\n";
  assert.equal(wordsOn(text, 0, 2), "One two  ".length);
  assert.equal(wordsOn(text, 0, 9), text.length);
  const { shown } = play(text, 70, 1000);
  assert.equal(shown.end, text.length);
  assert.equal(wordsAt(shown, text, 70, newClock(), 9000), null, "it goes on once everything shows");
});

test("Words that have faded are joined, a batch at a time, so a long reply keeps few elements", () => {
  const { shown } = play(prose(5000), 70, 10_000);
  assert.ok(shown.pieces.length <= JOIN_AT + (FADED_MS / 1000) * 70 + 4, `${shown.pieces.length} pieces after ten seconds`);
  const fading = [{ at: 0, came: 0 }, { at: 4, came: 1000 }];
  assert.equal(joined(fading, 1010), fading, "one faded word redraws its line by itself");
});

test("The words are drawn by the clock that outlives a text, not by one begun again for each", () => {
  const drawn = src("Streamed.tsx");
  assert.match(drawn, /wordsAt\(/);
  assert.match(drawn, /cancelAnimationFrame\(/, "the clock goes on after the reply has left the page");
  assert.doesNotMatch(src("Timeline.tsx"), /<StreamedMarkdown[^\n]*speed=/, "a reply is drawn by the library's clumps again");
});
