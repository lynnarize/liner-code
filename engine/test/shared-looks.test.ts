import assert from "node:assert/strict";
import { test } from "node:test";
import { lately, type Started } from "../src/providers/strays.ts";

test("Sessions that look at this computer's processes at about the same time share one listing of them", async () => {
  let listings = 0;
  const list = async (): Promise<Started[]> => [{ pid: ++listings, ppid: 1, command: "x" }];
  const all = await Promise.all([lately(list, 200), lately(list, 200), lately(list, 200)]);
  assert.equal(listings, 1, "one ps for the three of them");
  assert.deepEqual(all.map((x) => x[0].pid), [1, 1, 1]);
  await new Promise((r) => setTimeout(r, 250));
  assert.equal((await lately(list, 200))[0].pid, 2, "an old one is never passed off as now");
  const other = async (): Promise<Started[]> => [];
  assert.deepEqual(await lately(other, 200), [], "nor another's as this one's");
});
