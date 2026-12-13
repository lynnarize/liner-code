/*
  The Design panel's tab row (the redraw of 2026-12-13): the tab that shows is in the row. Turning the checks off took Checks
  out of the row while `at` stayed "checks", so the panel drew Design yet stayed on screen with nothing picked, and came
  back so after a reload. The row and the tab that shows are plain data (panel/at.ts); the panel and its store are TSX and
  React, so how they use it is read from the source. Run with `node --test engine/test/design-panel-tab-row.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { atIn, rowOf, type RowTab } from "../../ui/src/app/design/panel/at.ts";

const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const TABS: RowTab[] = [{ id: "design", fixed: true }, { id: "chat", fixed: true }, { id: "pictures", fixed: true }, { id: "build" }, { id: "checks", shown: "checks" }, { id: "code" }];

test("The row is the fixed tabs, then those from + in the order they came, and Checks only while the checks are on", () => {
  assert.deepEqual(rowOf(TABS, ["code", "checks"], true).map((t) => t.id), ["design", "chat", "pictures", "code", "checks"]);
  assert.deepEqual(rowOf(TABS, ["code", "checks"], false).map((t) => t.id), ["design", "chat", "pictures", "code"]);
});

test("With the checks turned off while Checks showed, the tab that shows is Design, not a tab the row no longer has", () => {
  assert.equal(atIn("checks", rowOf(TABS, ["checks"], false)), "design");
  assert.equal(atIn("checks", rowOf(TABS, ["checks"], true)), "checks");
  assert.equal(atIn("code", rowOf(TABS, ["code"], false)), "code");
});

test("The panel hands `at` to the tab it shows, and a kept Checks gives way to Design as the panel's store loads", () => {
  const panel = app("design/panel/Panel.tsx");
  assert.match(panel, /const row = rowOf\(PANEL_TABS, extra, checksOn\);/);
  assert.match(panel, /useLayoutEffect\(\(\) => void \(on\.id !== at && showPanelTab\(on\.id\)\), \[on\.id, at\]\);/, "the panel shows Design but leaves `at` on a tab it dropped, so the face keeps it up");
  assert.match(app("design/panel/tabs.ts"), /state\.at = atIn\(state\.at, rowOf\(PANEL_TABS, state\.extra, checksOn\(\)\)\);/, "after a reload a kept Checks with the checks off still keeps the panel up");
  // The face keeps the panel up for a tab other than Design: that is why `at` must be one the row shows.
  assert.match(app("design/DesignFace.tsx"), /const inspShown = inspOpen && \(picked \|\| asked \|\| tabAt !== "design"\);/);
});
