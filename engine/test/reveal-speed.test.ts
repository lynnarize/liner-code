/*
  How fast a reply's words come up (ui/src/app/reveal-speed.ts): never slower than they arrive, and all of it within about a second of
  its end. Run with `node --test engine/test/reveal-speed.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { revealSpeed } from "../../ui/src/app/reveal-speed.ts";

/** What a pace comes out as on a screen of 60 frames a second: itself, since every frame takes the words due by then (words-in.test.ts). */
const real = (speed: number) => speed;

test("A reply that is all here is shown within about a second, and a fast one never falls behind", () => {
  const words = 1000;
  assert.ok(words / real(revealSpeed({ chars: words * 6, seconds: 0.2, streaming: false })) <= 1.1, "a finished reply is typed out for longer than a second");
  assert.ok(real(revealSpeed({ chars: words * 6, seconds: 60, streaming: false })) >= 700, "how long it took to come slows it once it is here");
  // 200 words a second, looked at all the way through.
  for (const seconds of [1, 3, 10, 40]) assert.ok(real(revealSpeed({ chars: 1200 * seconds, seconds, streaming: true })) > 200, `it falls behind after ${seconds}s`);
});

test("A reply that comes at the speed of reading, or a short one, comes up as it always did", () => {
  assert.equal(revealSpeed({ chars: 40 * 6 * 5, seconds: 5, streaming: true }), 70);
  assert.equal(revealSpeed({ chars: 200, seconds: 3, streaming: false }), 70);
  // A clock that is behind the one the reply was timed by: nothing negative, nothing endless.
  assert.ok(Number.isFinite(revealSpeed({ chars: 600, seconds: -20, streaming: true })));
});

test("Every reply the timeline draws is given its pace: a session's answer, a bot's words, and what a lead says round its plan", () => {
  const timeline = readFileSync(new URL("../../ui/src/app/Timeline.tsx", import.meta.url), "utf8");
  const live = [...timeline.matchAll(/<StreamedWords[^\n]*animate=\{(?!false)[^\n]*/g)].map((m) => m[0]);
  assert.equal(live.length, 4);
  for (const line of live) assert.match(line, /speed=\{wordPace\(it, /, `a reply is left at the default pace: ${line}`);
});
