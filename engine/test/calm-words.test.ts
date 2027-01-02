/* The words on a working turn's pill stay long enough to read, however fast the model goes (ui/src/app/calm-words.ts). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { THINKS_FOR, waitFor, WORDS_STAY, type Words } from "../../ui/src/app/calm-words.ts";

/** What the pill shows over a turn whose words change at the times given, as useCalm does it: each time it changed, and to what. */
function played(wants: [number, Words][], end: number): [number, string][] {
  const out: [number, string][] = [[0, wants[0][1].id]];
  let shown = 0;
  let id = wants[0][1].id;
  let want = wants[0][1];
  let due = Infinity;
  for (let t = 0; t <= end; t++) {
    const next = wants.findLast(([at]) => at <= t)![1];
    if (next.id !== want.id) {
      want = next;
      due = want.id === id ? Infinity : t + waitFor(want, shown, t, t);
    }
    if (t < due) continue;
    shown = t;
    id = want.id;
    due = Infinity;
    out.push([t, id]);
  }
  return out;
}

test("With a very fast model the pill's words stay long enough to read, and it ends on the newest step", () => {
  const steps = Array.from({ length: 25 }, (_, i): [number, Words] => [i * 100, { id: `Editing part-${i}.js` }]);
  const shown = played(steps, 5_000);
  for (let i = 1; i < shown.length; i++) assert.ok(shown[i][0] - shown[i - 1][0] >= WORDS_STAY, `words were gone after ${shown[i][0] - shown[i - 1][0]} ms`);
  assert.equal(shown.at(-1)![1], "Editing part-24.js");
  // The steps it passed over are in the list; the pill goes to what the turn is at by then, never through each in turn.
  assert.ok(shown.length <= 4, `${shown.length} changes in 2.4 seconds`);
});

test("A step that comes after the words have stayed long enough shows at once", () => {
  assert.equal(waitFor({ id: "Running npm test" }, 0, 2_000, 2_000), 0);
});

test("A moment's thinking between two quick steps never takes the pill's words", () => {
  const thinks = { id: "Thinking", brief: true };
  const shown = played([[0, { id: "Reading a" }], [2_000, thinks], [2_000 + THINKS_FOR - 50, { id: "Reading b" }]], 4_000);
  assert.deepEqual(shown.map(([, id]) => id), ["Reading a", "Reading b"]);
  const longer = played([[0, { id: "Reading a" }], [2_000, thinks]], 4_000);
  assert.deepEqual(longer, [[0, "Reading a"], [2_000 + THINKS_FOR, "Thinking"]]);
});
