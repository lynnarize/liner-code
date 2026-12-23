/*
  The app's word when the Mac runs short (ui/src/app/load-notice.ts), once for each kind a day, and the machine_load tool's
  words for an agent (engine/src/machine.ts loadSaid). Run with `node --test engine/test/load-notice.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { MachineLoad } from "../../contracts/src/index.ts";
import { dayOf, LOAD_EVERY_MS, loadNotice, sizeWords } from "../../ui/src/app/load-notice.ts";
import { loadSaid } from "../src/machine.ts";
import { toolsFor } from "../src/liner-tools.ts";

const GB = 1024 ** 3;
const calm: MachineLoad = { memFreeBytes: 6 * GB, memTotalBytes: 16 * GB, diskFreeBytes: 100 * GB, diskTotalBytes: 500 * GB, load1: 2, cpus: 10 };
const noon = new Date(2026, 11, 9, 12).getTime();

test("Nothing is said while nothing is short", () => {
  assert.equal(loadNotice(calm, {}, noon), null);
});

test("Memory that runs short is said once that day, with what is free and where to look", () => {
  const n = loadNotice({ ...calm, memFreeBytes: 0.9 * GB, warn: "memory" }, {}, noon)!;
  assert.equal(n.title, "This Mac is short of memory");
  assert.match(n.body, /^922 MB free of 16 GB\./);
  assert.match(n.body, /Settings › About and upkeep/);
  assert.deepEqual(n.said, { memory: dayOf(noon) });
  // Later that day, however often it comes back: nothing.
  assert.equal(loadNotice({ ...calm, memFreeBytes: 0.5 * GB, warn: "memory" }, n.said, noon + 3 * 3600_000), null);
  // The next day it is said again.
  assert.ok(loadNotice({ ...calm, memFreeBytes: 0.5 * GB, warn: "memory" }, n.said, noon + 24 * 3600_000));
});

test("Each kind is said once a day of its own: a short disk after short memory is still said", () => {
  const said = { memory: dayOf(noon) };
  const n = loadNotice({ ...calm, diskFreeBytes: 3 * GB, warn: "disk" }, said, noon)!;
  assert.equal(n.title, "This Mac's disk is nearly full");
  assert.match(n.body, /^3 GB free of 500 GB\./);
  assert.deepEqual(n.said, { memory: dayOf(noon), disk: dayOf(noon) });
  assert.equal(loadNotice({ ...calm, load1: 30, warn: "cpu" }, {}, noon)?.title, "This Mac is very busy");
});

test("Sizes read as a person says them", () => {
  assert.equal(sizeWords(16 * GB), "16 GB");
  assert.equal(sizeWords(1.14 * GB), "1.1 GB");
  assert.equal(sizeWords(640 * 1024 ** 2), "640 MB");
  assert.equal(sizeWords(10), "1 MB");
});

test("The app asks for the load every two minutes at most, by machine.load, not the heavier maintenance.get", () => {
  assert.ok(LOAD_EVERY_MS >= 120_000);
  const watch = readFileSync(new URL("../../ui/src/app/LoadWatch.tsx", import.meta.url), "utf8");
  assert.match(watch, /rpc\("machine\.load", \{\}\)/);
  assert.doesNotMatch(watch, /maintenance\.get/);
  assert.match(watch, /setInterval\(look, LOAD_EVERY_MS\)/);
});

test("machine_load tells an agent each figure, marks what is short, and says to hold off a heavy build", () => {
  assert.equal(loadSaid(calm), "Memory 6 GB free of 16 GB; disk 100 GB free of 500 GB; load 2 on 10 cores. There's room for a heavy build.");
  const short = loadSaid({ ...calm, memFreeBytes: 1.1 * GB, diskFreeBytes: 4 * GB, warn: "memory" });
  assert.match(short, /^Memory 1\.1 GB free of 16 GB — short; disk 4 GB free of 500 GB — short; load 2 on 10 cores\. Hold off/);
  assert.match(loadSaid({ ...calm, load1: 20, warn: "cpu" }), /load 20 on 10 cores — short\. The processors are busy/);
  assert.match(loadSaid({ ...calm, diskFreeBytes: 0, diskTotalBytes: 0 }), /disk unknown/);
});

test("Every session is offered machine_load, which only reads; a scan and a team's workers keep their own lists", () => {
  assert.ok(toolsFor({}).some((t) => t.name === "machine_load"));
  assert.ok(!toolsFor({ LINER_SECURITY: "scan" }).some((t) => t.name === "machine_load"));
  assert.ok(!toolsFor({ LINER_SWARM: "worker" }).some((t) => t.name === "machine_load"));
});
