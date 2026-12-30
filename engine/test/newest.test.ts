import assert from "node:assert/strict";
import { test } from "node:test";
import { Newest } from "../../ui/src/app/newest.ts";

test("What was read is kept up to a size, and the one longest unused goes first", () => {
  const kept = new Newest<string>(10);
  kept.set("a", "A", 4);
  kept.set("b", "B", 4);
  assert.equal(kept.get("a"), "A");
  kept.set("c", "C", 4);
  assert.deepEqual([kept.get("a"), kept.get("b"), kept.get("c")], ["A", undefined, "C"], "a was used since b");
  kept.set("a", "A2", 1);
  kept.set("d", "D", 5);
  assert.deepEqual([kept.get("a"), kept.get("c"), kept.get("d")], ["A2", "C", "D"], "one put in again counts once, at its new size");
});

test("One larger than all that is kept is still there for whoever asked for it, alone", () => {
  const kept = new Newest<string>(10);
  kept.set("a", "A", 4);
  kept.set("big", "B", 50);
  assert.deepEqual([kept.get("a"), kept.get("big")], [undefined, "B"]);
  kept.set("c", "C", 4);
  assert.deepEqual([kept.get("big"), kept.get("c")], [undefined, "C"]);
});

test("A picture is read once for all who ask at once, an old one is read again, and a failed read is asked again", async () => {
  const picture = Newest.reads<string>(10, (s) => s.length);
  let reads = 0;
  const read = (s: string) => () => (reads++, Promise.resolve(s));
  assert.deepEqual(await Promise.all([picture("a", read("aaaaaa")), picture("a", read("aaaaaa"))]), ["aaaaaa", "aaaaaa"]);
  assert.equal(reads, 1);
  await picture("a", read("aaaaaa"));
  assert.equal(reads, 1, "kept");
  await picture("b", read("bbbbbb"));
  await picture("a", read("aaaaaa"));
  assert.equal(reads, 3, "no room for both, so the first was let go");
  await assert.rejects(picture("c", () => Promise.reject(new Error("gone"))), /gone/);
  assert.equal(await picture("c", read("cc")), "cc");
});
