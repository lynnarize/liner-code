/*
  What is said, as words in the message box (ui/src/app/voice/rules.ts), and how the newest are drawn (mdMirror.tsx).
  Run with `node --test engine/test/voice-box.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { hear, meter, NOTHING, placed, written, type HeardEvent, type Word } from "../../ui/src/app/voice/rules.ts";

const w = (s: string): Word[] => (s ? s.split(" ").map((text) => ({ text })) : []);
const commit = (s: string): HeardEvent => ({ type: "commit", words: w(s) });
const partial = (open: string, tail = ""): HeardEvent => ({ type: "partial", open: w(open), tail: w(tail) });
const at = (n: number, to = n) => ({ from: n, to });

test("Settled words stay and each new guess takes the last one's place", () => {
  let h = hear(NOTHING, [partial("", "tolong")]);
  h = hear(h, [partial("tolong", "rapi")]);
  h = hear(h, [partial("tolong rapikan", "ha")]);
  assert.equal(placed("", at(0), h).text, "tolong rapikan ha");
  h = hear(h, [commit("Tolong rapikan halamannya."), { type: "eou" }]);
  assert.deepEqual(placed("", at(0), h), { text: "Tolong rapikan halamannya.", from: 26, to: 26, end: 26 });
  h = hear(h, [partial("Lalu", "te")]);
  assert.equal(placed("", at(0), h).text, "Tolong rapikan halamannya. Lalu te");
});

test("Only the newest words are drawn as a guess", () => {
  const p = placed("Hi", at(2), hear(NOTHING, [partial("fix the", "si")]));
  assert.equal(p.text, "Hi fix the si");
  assert.equal(p.text.slice(p.from, p.to), " si");
  const only = placed("", at(0), hear(NOTHING, [partial("", "fix")]));
  assert.equal(only.text.slice(only.from, only.to), "fix");
});

test("Words go in where the caret was, or over what was selected, with a space only where one is missing", () => {
  const h = hear(NOTHING, [commit("baru")]);
  assert.deepEqual(placed("Awal akhir", at(4), h), { text: "Awal baru akhir", from: 9, to: 9, end: 9 });
  assert.equal(placed("Awal akhir", at(5), h).text, "Awal baru akhir");
  assert.equal(placed("Awal lama akhir", at(5, 9), h).text, "Awal baru akhir");
  assert.equal(placed("Satu\n", at(5), h).text, "Satu\nbaru");
});

test("While nothing was heard the draft stays as it is, with what was selected in it", () => {
  assert.deepEqual(placed("Awal akhir", at(0, 4), NOTHING), { text: "Awal akhir", from: 4, to: 4, end: 4 });
});

test("Languages written without spaces are, and a new line takes none beside it", () => {
  assert.equal(written([{ text: "你" }, { text: "好", join: true }, { text: "吗", join: true }]), "你好吗");
  assert.equal(written([...w("Satu."), { text: "\n\n" }, ...w("Dua tiga")]), "Satu.\n\nDua tiga");
});

test("The bars stay low for a room's own noise and rise with a voice over it", () => {
  const sound = (db: number) => new Float32Array(640).fill(10 ** (db / 20));
  const loud = meter();
  for (let i = 0; i < 25; i++) loud(sound(-42));
  assert.equal(loud(sound(-42)), 0);
  assert.ok(loud(sound(-20)) > 0.4);
  assert.ok(loud(sound(-10)) <= 1);
  assert.equal(meter()(new Float32Array(640)), 0, "silence, and no infinity from it");
});
