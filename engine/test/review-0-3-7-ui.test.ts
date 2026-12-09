/*
  Faults a review of the 0.3.7 app changes found (Maintenance, Projects, Who checks, Add a tool, the load notice), each held
  where it was fixed: the deciding part as a pure function where there is one, and the wiring read from the file as written
  where it is component markup. Run with `node --test engine/test/review-0-3-7-ui.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { MachineLoad } from "../../contracts/src/index.ts";
import { loadNotice } from "../../ui/src/app/load-notice.ts";
import { loadWords } from "../../ui/src/app/settings/upkeep.ts";

const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const GB = 1024 ** 3;
const calm: MachineLoad = { memFreeBytes: 6 * GB, memTotalBytes: 16 * GB, diskFreeBytes: 100 * GB, diskTotalBytes: 500 * GB, load1: 2, cpus: 10 };

test("Add a tool isn't offered by a picker inside a dialog, where Settings would open out of sight under it", () => {
  const src = app("Models.tsx");
  const rail = src.slice(src.indexOf("function ToolRail("), src.indexOf("export function openAddTool("));
  assert.match(rail, /closest\("dialog"\)/, "the rail looks for a dialog it sits in, open or still opening");
  assert.match(rail, /\{!inDialog && \(\s*<button[^>]*lc-pk-add/, "and draws Add a tool only outside one");
});

test("The notice that memory runs short says PC on a PC, not Mac", () => {
  const n = loadNotice({ ...calm, memFreeBytes: 0.9 * GB, warn: "memory" }, {}, Date.now(), "PC")!;
  assert.equal(n.title, "This PC is short of memory");
  assert.equal(loadNotice({ ...calm, diskFreeBytes: 3 * GB, warn: "disk" }, {}, Date.now(), "PC")?.title, "This PC's disk is nearly full");
  assert.equal(loadNotice({ ...calm, load1: 30, warn: "cpu" }, {}, Date.now(), "PC")?.title, "This PC is very busy");
  assert.match(n.body, /^922 MB free of 16 GB\./);
  assert.match(app("LoadWatch.tsx"), /loadNotice\(l, readSaid\(\), Date\.now\(\), os\.machine\)/, "the app passes which machine it runs on");
});

test("Maintenance's load line says a Mac's memory as the notice does: a 16 GB Mac has 16 GB, not 17.2", () => {
  assert.match(loadWords({ ...calm, memFreeBytes: 0.9 * GB, warn: "memory" }), /^Memory is short: 922 MB free of 16 GB\./);
});
