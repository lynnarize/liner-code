/*
  Liner's mark folding into place (ui/src/app/bend-fold.ts): a strip grows, its far end folds back over the crease, and it stays.
  The owner, 2026-12-23: nothing bounces at the end. Every value comes from the time alone, so it is walked here one millisecond at a
  time. Run with `node --test engine/test/bend-fold.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ARM, BLUE, CARET, COVER_MARK, CREASE, DONE, drawn, FAR, farAt, FOLDED, GATHER, ICE, LEAD, openingAt, pose, REST, SPREAD, TURN } from "../../ui/src/app/bend-fold.ts";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const numbers = (d: string) => [...d.matchAll(/-?[\d.]+/g)].map((m) => Number(m[0]));

test("The mark at rest is the brand's own drawing, path for path and blue for blue", () => {
  const brand = read("docs/brand/bend/bend-white.svg");
  for (const [d, fill] of [[CARET, BLUE.main], [FAR, BLUE.back], [ARM, BLUE.main], [CREASE, BLUE.crease]]) assert.ok(brand.includes(`<path d="${d}" fill-rule="evenodd" fill="${fill}"/>`), `${d} isn't in the brand's file as it is here`);
  const still = drawn(pose(FOLDED), BLUE);
  assert.deepEqual(still, { up: 0, o: 1, far: FAR, farInk: BLUE.back, arm: ARM, crease: 1 });
  assert.equal(drawn(REST, ICE).farInk, ICE.back);
  // One copy: the still mark (Bend.tsx) and both boot screens draw these same paths.
  const bend = read("ui/src/app/Bend.tsx");
  assert.match(bend, /import \{ ARM, BLUE, CARET, CREASE, FAR, ICE, type Ink \} from "\.\/bend-fold\.ts";/);
  assert.doesNotMatch(bend, /"M52 18|"M4 66L52/, "Bend.tsx has a second copy of the folds");
});

test("The strip only grows and only folds, and never goes back a little on its way to rest", () => {
  let was = pose(0);
  for (let t = 1; t <= FOLDED; t++) {
    const now = pose(t);
    assert.ok(now.x >= was.x && now.f >= was.f && now.o >= was.o, `it goes back at ${t}ms`);
    was = now;
  }
  // It is a strip and nothing else before the fold begins, and its near arm never moves once it is whole.
  assert.equal(drawn(pose(200), BLUE).far, "M0 0");
  assert.equal(drawn(pose(200), BLUE).crease, 0);
  for (let t = 360; t <= 800; t++) assert.equal(drawn(pose(t), BLUE).arm, ARM);
});

test("Once the arm is past edge on, no corner of it ever moves away from its resting place or goes past it, so nothing bounces", () => {
  const rest = farAt(1);
  const corners = (t: number) => {
    const q = pose(t);
    return farAt(q.f).map(([x, y]) => [x, y + q.up]);
  };
  let from = 0;
  while (pose(from).f < 0.55) from++;
  assert.ok(from < 500, "the fold is slower than it was drawn");
  let was = corners(from);
  for (let t = from + 1; t <= 1200; t++) {
    const now = corners(t);
    now.forEach((c, i) => {
      for (const k of [0, 1]) {
        const [a, b] = [was[i][k] - rest[i][k], c[k] - rest[i][k]];
        assert.ok(Math.abs(b) <= Math.abs(a) + 1e-6, `corner ${i} moves away from its place at ${t}ms`);
        assert.ok(a * b >= -1e-6, `corner ${i} goes past its place at ${t}ms`);
      }
    });
    was = now;
  }
});

test("Nothing moves after 670ms", () => {
  assert.equal(FOLDED, 670);
  for (let t = FOLDED; t < 5000; t += 7) assert.deepEqual(pose(t), REST);
  // And it lands there: the frame before is within a pixel of rest, so the last one doesn't jump.
  const near = numbers(drawn(pose(FOLDED - 1), BLUE).far);
  numbers(FAR.replace("H88", "L88 18").replace("V110", "L124 110")).forEach((v, i) => assert.ok(Math.abs(v - near[i]) <= 1.21, `corner ${i >> 1} jumps into place`));
  assert.ok(pose(FOLDED - 1).up < 0.01);
});

test("The opening folds the mark, rests, draws it in to 0.88, and opens a hole of its own shape until no cover is left in the window", () => {
  assert.deepEqual([LEAD, GATHER, TURN, SPREAD, DONE], [160, 1290, 1450, 1500, 1880]);
  for (const [w, h] of [[1200, 780], [880, 580], [2560, 1440], [700, 1300]]) {
    assert.equal(openingAt(0, w, h).pose.o, 0, "the mark is there before the opening starts");
    assert.deepEqual(openingAt(GATHER, w, h), { pose: REST, scale: 1, opacity: 1, clip: "none" });
    let scale = 1;
    let size = 0;
    for (let t = 0; t <= DONE; t += 4) {
      const o = openingAt(t, w, h);
      assert.ok(o.scale <= scale && o.scale >= 0.88 - 1e-9, "the mark grows again while it draws in");
      scale = o.scale;
      if (t < TURN) assert.equal(o.clip, "none", "there is a hole before the mark turns into one");
      else {
        assert.match(o.clip, /^path\(evenodd,"M0 0H\d+V\d+H0ZM[^"]+Z"\)$/);
        const hole = numbers(o.clip.split("H0Z")[1]);
        const wide = Math.max(...hole.filter((_, i) => i % 2 === 0)) - Math.min(...hole.filter((_, i) => i % 2 === 0));
        assert.ok(wide >= size - 0.02, `the hole closes at ${t}ms`);
        size = wide;
      }
    }
    // The hole starts as the mark it takes the place of, in the same spot.
    const first = numbers(openingAt(TURN, w, h).clip.split("H0Z")[1]);
    const k = (0.88 * COVER_MARK) / 128;
    [4, 110, 4, 66, 52, 18, 88, 18, 124, 54, 124, 110, 75, 61, 26, 110].forEach((v, i) => assert.ok(Math.abs(first[i] - ((i % 2 ? h : w) / 2 + (v - 64) * k)) < 0.02, "the hole isn't where the mark was"));
    // At its end the window's corners and the middle of its foot are all inside the hole.
    const end = numbers(openingAt(DONE, w, h).clip.split("H0Z")[1]);
    const points = end.reduce<number[][]>((a, v, i) => (i % 2 ? (a[a.length - 1].push(v), a) : [...a, [v]]), []);
    const inside = (x: number, y: number) => points.reduce((is, [ax, ay], i) => { const [bx, by] = points[(i + 1) % points.length]; return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !is : is; }, false);
    for (const [x, y] of [[1, 1], [w - 1, 1], [1, h - 1], [w - 1, h - 1], [w / 2, h - 1], [w / 2, 1]]) assert.ok(inside(x, y), `the cover still shows at ${x}, ${y} of ${w} by ${h}`);
  }
});
