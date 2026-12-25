/*
  Where a row's 3x3 state mark stands in the sidebar since sidebar B (2026-12-17, the person's "create a new session to build
  it using sidebar B"): no line runs down a folder, so the old choice of the mark beside the line or on it is gone, and the mark
  stands in the one icon column the bots' faces and the folders' icons share, with every name on one text column. The measures
  are the drawing's (the SideB board): at 256 wide the column's axis is 26 from the sidebar's edge and the names start at 49.
  Run with `node --test engine/test/sidebar-state-mark.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const side = read("Sidebar.tsx");
const app = read("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
const block = (css: string, sel: string) => {
  const at = css.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `no "${sel}" rule`);
  return css.slice(at, css.indexOf("}", at));
};

test("The Look menu no longer offers where the state mark stands, its key is no longer read, and the line's own sheet is gone", () => {
  assert.doesNotMatch(side, /markAt|setMarkAt|"lc:sb-mark"|data-mark=/);
  assert.doesNotMatch(side, /State mark on the line|Line down each folder|"lc:sb-line"|data-line=/);
  assert.doesNotMatch(side, /side-guide\.css/);
  assert.equal(existsSync(new URL("../../ui/src/app/side-guide.css", import.meta.url)), false, "the line's sheet is still there");
  assert.doesNotMatch(app, /data-mark="(beside|line)"|--lc-sb-tree/);
});

// No column of marks stands before the names: names and titles share one edge and the sign stands before a row's last words (sidebar-lines-live.test.ts, rail.test.ts).

test("The lists take the board's measures: a heading and a project 32 high, a project 10 after the last, rows touching, on the plate when open", () => {
  // The boards Sessions and SessionsBoth (2026-12-25); a row's own measures are in rail.test.ts.
  assert.doesNotMatch(block(app, ".lc-sb-places"), /border-bottom/);
  assert.match(block(app, ".lc-sb-lrow"), /height: 32px;/);
  assert.match(block(app, ".lc-sb-fd + .lc-sb-fd"), /margin-top: 10px;/);
  assert.match(block(app, ".lc-sb-fd-b"), /height: 32px;/);
  assert.doesNotMatch(block(app, ".lc-sb-rows"), /gap/);
  assert.match(block(app, ".lc-sb-ln[data-current]"), /background: var\(--lc-plate\);/);
  assert.match(block(app, ".lc-sb-bot[aria-current]"), /background: var\(--lc-plate\);/);
});
