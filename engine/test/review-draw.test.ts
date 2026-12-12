/*
  How much of a heavy turn Changes draws (ui/src/app/review-draw.ts): a turn that added 60 long files froze the panel
  drawing every line of them at once.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIRST_LINES, firstLines, roomOf } from "../../ui/src/app/review-draw.ts";

const lines = (n: number) => Array.from({ length: n }, (_, i) => i);

test("A new file of thousands of lines draws its first lines and counts the rest behind a button", () => {
  const { segs, rest } = firstLines([{ kind: "rows", rows: lines(2568) }]);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].rows.length, FIRST_LINES);
  assert.equal(rest, 2568 - FIRST_LINES);
});

test("A file a little over the first lines draws whole, as a button for a few more lines saves nothing", () => {
  const all = [{ kind: "rows" as const, rows: lines(FIRST_LINES + 50) }];
  assert.deepEqual(firstLines(all), { segs: all, rest: 0 });
});

test("An unchanged run folded to its button counts as one drawn line, and runs past the cut count in the rest", () => {
  const segs = [
    { kind: "rows" as const, rows: lines(300) },
    { kind: "fold" as const, id: 0, rows: lines(5000) },
    { kind: "rows" as const, rows: lines(300) },
    { kind: "fold" as const, id: 1, rows: lines(40) },
  ];
  const cut = firstLines(segs);
  assert.deepEqual(
    cut.segs.map((s) => [s.kind, s.rows.length]),
    [
      ["rows", 300],
      ["fold", 5000],
      ["rows", 99],
    ],
  );
  assert.equal(cut.rest, 300 - 99 + 40);
});

test("A file not drawn yet keeps the room its lines and folds will take, and the button's", () => {
  assert.equal(roomOf([{ kind: "rows", rows: lines(10) }], 0), 8 + 10 * 20);
  assert.equal(roomOf([{ kind: "rows", rows: lines(10) }, { kind: "fold", id: 0, rows: lines(99) }], 120), 8 + 10 * 20 + 24 + 24);
});

test("Changes hidden behind another tab keeps each file's lines, so coming back to it keeps your place", async () => {
  const { nearStep } = await import("../../ui/src/app/review-draw.ts");
  // Hidden (display: none), the watcher says every file went out of reach with no size at all: a file keeps its lines.
  assert.equal(nearStep(false, false), "keep");
  assert.equal(nearStep(false, true), "far");
  assert.equal(nearStep(true, true), "near");
  // Review.tsx asks it, with whether the file is drawn on screen at all, and reads the newest of the watcher's entries.
  const src = (await import("node:fs")).readFileSync(new URL("../../ui/src/app/Review.tsx", import.meta.url), "utf8");
  const near = src.slice(src.indexOf("function useNear"), src.indexOf("const FileBody"));
  assert.match(near, /nearStep\([^)]*getClientRects\(\)\.length/);
  assert.match(near, /es\[es\.length - 1\]/);
  // A room is never kept at no height.
  assert.match(src, /if \(code\.current\?\.offsetHeight\) had\.current = /);
});
