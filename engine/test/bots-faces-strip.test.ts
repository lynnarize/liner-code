/*
  The ready pictures of a bot's face (ui/src/app/bots/face-strip.ts): the lids of a blink and one loop of a bot at work. What is on a sheet
  must be what would be drawn at that moment, a loop must close with no seam, and nothing may be cut off. That the dots are the same ones
  was compared in a browser; how a face goes to them and back is in bots-faces-live.test.ts.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOT_SHAPES } from "../../contracts/src/bots.ts";
import { LIGHT_SPEED, VIEW_EXTENT } from "../../ui/src/app/bots/bloub/constants.ts";
import type { Frame } from "../../ui/src/app/bots/bloub/drawing.ts";
import { playFace } from "../../ui/src/app/bots/face-play.ts";
import { across, BLINK_STEPS, bytesOf, LID_FRAMES, lid, lidCut, loopOf, planLoop } from "../../ui/src/app/bots/face-strip.ts";
import { FACE_STYLES, type FaceState } from "../../ui/src/app/bots/faces.ts";

const LOOPS: FaceState[] = ["working", "thinking"];
const planOf = (o: Omit<Parameters<typeof planLoop>[0], "size" | "light"> & { light?: (t: number) => number }) => {
  const plan = planLoop({ size: o.px / 2, light: () => 0, ...o });
  for (;;) { const { done, value } = plan.next(); if (done) return value; }
};
/** Points of a frame's outline and eyes on its picture, in dots. */
const dots = ({ transform: { x, y, scaleX, scaleY, roll }, body, eyes }: Frame, px: number) => {
  const k = px / VIEW_EXTENT;
  const at = (a: number, b: number): [number, number] => [(x + a * scaleX * Math.cos(roll) - b * scaleY * Math.sin(roll)) * k + px / 2, (y + a * scaleX * Math.sin(roll) + b * scaleY * Math.cos(roll)) * k + px / 2];
  return { body: body.radii.map((r, i) => at(r * Math.cos((i * Math.PI) / 256), r * Math.sin((i * Math.PI) / 256))), eyes: eyes.flatMap((e) => e.points.map((p) => at(p.x, p.y))) };
};
const apart = (a: Frame, b: Frame, px: number) => {
  const [p, q] = [dots(a, px), dots(b, px)];
  return Math.max(...[...p.body, ...p.eyes].map(([x, y], i) => { const [u, v] = [...q.body, ...q.eyes][i]; return Math.max(Math.abs(x - u), Math.abs(y - v)); }));
};

test("A loop's pictures are of 30 moments a second, and one is left out only where it would move nothing by more than a quarter of a dot", () => {
  for (const state of LOOPS) for (const px of [73, 110, 195]) {
    const { seconds, pictures } = planOf({ shape: "ghost", state, style: "matrix", px });
    const play = playFace({ shape: "ghost", state }, 0);
    const n = Math.round(seconds * 30);
    assert.ok(pictures.length < n * 0.8, `${state} at ${px} keeps ${pictures.length} of ${n}`);
    assert.deepEqual([pictures[0].at, pictures[0].shows], [0, 0]);
    for (let i = 0; i < n; i++) {
      const now = pictures.findLast((p) => p.shows <= i / n + 1e-9)!;
      const off = apart(now.frame, play.frame((i / n) * seconds, px / 2), px);
      assert.ok(off < 0.3, `${state} at ${px}, picture ${i}: ${off.toFixed(2)} dots from where the face is`);
      if (now.shows === i / n) assert.equal(off, 0);
    }
  }
});

test("A loop closes: the picture after its last is its first, the sticker's light with it, which goes at most a tenth slower or faster for that", () => {
  for (const state of LOOPS) for (const style of FACE_STYLES) {
    const { seconds, light } = loopOf(state, style);
    const play = playFace({ shape: "squircle", state }, 0);
    assert.ok(apart(play.frame(0, 55), play.frame(seconds, 55), 110) < 1e-6, `${state}: the clip`);
    if (style !== "sticker") { assert.equal(light, 1); continue; }
    assert.ok(Math.abs(light - 1) < 0.1, `${state}: the light goes at ${light.toFixed(2)}`);
    // Its glint, its stars and its fold: at once, twice and twice the speed.
    for (const speed of [LIGHT_SPEED, 2 * LIGHT_SPEED]) assert.ok(Math.abs(Math.sin(speed * (3 + seconds * light) + 1) - Math.sin(speed * 3 + 1)) < 1e-9, `${state}: the light jumps where the loop starts over`);
  }
  const read = (f: string) => readFileSync(new URL(`../../ui/src/app/bots/bloub/materials/sticker/${f}`, import.meta.url), "utf8");
  // Every speed the finish has is one of those two.
  assert.match(read("body.frag.ts"), /GLINT_SPEED = \$\{LIGHT_SPEED\};[\s\S]*STAR_SPEED = \$\{2 \* LIGHT_SPEED\};/);
  assert.deepEqual([...read("body.frag.ts").matchAll(/(\w+) \* uLight\.x|uLight\.x \* (\w+)/g)].map((m) => m[1] ?? m[2]).sort(), ["GLINT_SPEED", "STAR_SPEED"]);
  assert.match(read("index.ts"), /const FREQUENCY = 2 \* LIGHT_SPEED;/);
  assert.equal(read("index.ts").split("clock *").length, 2);
});

test("What is kept of each picture holds the whole body through the loop with room for its rim or its paper, in every body and look", () => {
  const room = { matrix: 0.13, sticker: 0.25, flat: 0 };
  for (const shape of BOT_SHAPES) for (const style of FACE_STYLES) for (const px of [73, 110]) {
    for (const state of LOOPS) {
      const { cut, pictures } = planOf({ shape, state, style, px });
      const need = (room[style] * px) / VIEW_EXTENT;
      for (const { frame } of pictures) for (const [x, y] of dots(frame, px).body) {
        // A picture ends at its own edge anyway.
        assert.ok(x - need >= cut.x || cut.x === 0, `${shape} ${style} ${state} at ${px}: cut on the left`);
        assert.ok(y - need >= cut.y || cut.y <= 1, `${shape} ${style} ${state} at ${px}: cut at the top`);
        assert.ok(x + need <= cut.x + cut.w || cut.x + cut.w >= px, `${shape} ${style} ${state} at ${px}: cut on the right`);
        assert.ok(y + need <= cut.y + cut.h || cut.y + cut.h >= px, `${shape} ${style} ${state} at ${px}: cut at the foot`);
      }
      // One dot over, at the top, where a picture is an odd number of them.
      assert.ok(cut.w <= px + 1 && cut.h <= px + 1, "more is kept than was drawn");
    }
    // Pairs of dots stay pairs, counted from the picture's left and from its foot (face-strip.ts cut says why).
    for (const cut of [planOf({ shape, state: "working", style, px }).cut, lidCut(shape, style, px, px / 2)]) assert.deepEqual([cut.x % 2, cut.w % 2, cut.h % 2, Math.abs(px - cut.y) % 2], [0, 0, 0, 0], `${shape} ${style} at ${px}`);
  }
});

test("A blink's pictures start with the face at rest and shut ever more, and its twelve steps go down them and back up", () => {
  const tall = (f: Frame) => Math.max(...f.eyes[0].points.map((p) => p.y)) - Math.min(...f.eyes[0].points.map((p) => p.y));
  for (const shape of BOT_SHAPES) {
    assert.deepEqual(lid(shape, 0, 55), playFace({ shape, state: "awake" }, 0).frame(9, 55), shape);
    const down = Array.from({ length: LID_FRAMES }, (_, i) => tall(lid(shape, i, 55)));
    assert.ok(down.every((h, i) => !i || h < down[i - 1]) && down.at(-1)! < down[0] * 0.5, `${shape}: ${down.map((h) => h.toFixed(2))}`);
  }
  const shut = BLINK_STEPS.indexOf(LID_FRAMES - 1);
  assert.equal(BLINK_STEPS.length, 12);
  assert.ok(shut > 1 && shut < 6, "it never shuts, or as late as it opens");
  assert.ok(BLINK_STEPS.every((s, i) => !i || (i <= shut ? s >= BLINK_STEPS[i - 1] : s <= BLINK_STEPS[i - 1])), `${BLINK_STEPS}`);
  assert.ok(BLINK_STEPS[0] <= 1 && BLINK_STEPS.at(-1)! <= 1);
});

test("A sheet's size counts every place on it, the empty ones too, and the lids leave none empty", () => {
  const cut = { x: 0, y: 0, w: 90, h: 94 };
  assert.equal(bytesOf(LID_FRAMES, cut), LID_FRAMES * 90 * 94 * 4);
  for (const n of [1, 5, 69, 192]) {
    assert.ok(bytesOf(n, cut) >= n * 90 * 94 * 4 && bytesOf(n, cut) <= (n * 1.03 + 1) * 90 * 94 * 4, `${n}: ${across(n)} in a row`);
    // About square, so that it is within what any graphics process takes for one picture.
    assert.ok(across(n) >= 1 && across(n) <= 1.4 * Math.sqrt(n) + 1 && across(n) >= 0.7 * Math.sqrt(n));
  }
});
