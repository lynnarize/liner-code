/*
  The right panel keeps one width whatever it shows (2026-12-03): Changes once kept a width of its own, so the panel's edge
  jumped each time you went to Changes or from it. Read from the source as written, as layout-rules.test.ts does.
  Run with `node --test engine/test/panel-one-width.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const session = readFileSync(new URL("../../ui/src/app/Session.tsx", import.meta.url), "utf8");

test("Every surface in the panel shows at the one width, so going to Changes or from it never moves the panel's edge", () => {
  assert.doesNotMatch(session, /lc:panel-w-changes/, "Changes still keeps a width of its own");
  assert.match(session, /"--lc-panel-w": `\$\{panelW\}px`/, "the panel's width is not the one width you dragged it to");
  const grips = session.match(/<PanelGrip\b[^>]*\/>/g) ?? [];
  assert.equal(grips.length, 1, "the panel's edge has more than one grip, one for each width");
  assert.doesNotMatch(grips[0], /store=|threadMin=/, "the grip keeps its width somewhere other than the panel's one width");
});
