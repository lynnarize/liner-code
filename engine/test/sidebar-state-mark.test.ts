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

test("One icon column 26 wide, 5 into the list, holds the faces, the folders' icons and the state marks, and every name starts 10 after it", () => {
  assert.match(app, /\n\.lc-sb \{\s*--lc-sb-slot: 26px;\s*--lc-sb-axis: 18px;\s*--lc-sb-words: 41px;\s*\}/);
  // 8 of sidebar padding + 5 + 13 is the axis at 26, and 8 + 5 + 26 + 10 the names at 49, as the drawing measures.
  assert.equal(8 + (18 - 26 / 2) + 26 / 2, 26);
  assert.equal(8 + 41, 49);
  const gap = /gap: calc\(var\(--lc-sb-words\) - var\(--lc-sb-axis\) - var\(--lc-sb-slot\) \/ 2\);/;
  const pad = /padding: 0 [0-9]+px 0 calc\(var\(--lc-sb-axis\) - var\(--lc-sb-slot\) \/ 2\);/;
  for (const sel of [".lc-sb-bot", ".lc-sb-fd-b"]) {
    assert.match(block(app, sel), gap, `${sel} doesn't put its name on the text column`);
    assert.match(block(app, sel), pad, `${sel} doesn't put its mark in the icon column`);
  }
  assert.match(block(app, ".lc-sb-fd-tile"), /width: var\(--lc-sb-slot\);/);
  assert.match(block(app, ".lc-sb-bot-f"), /width: var\(--lc-sb-slot\);\s*height: var\(--lc-sb-slot\);/);
  // A session's row: its stop centred on the axis, its words on the text column, the mark 14 (3px pixels a pixel apart) in every face.
  assert.match(block(app, ".lc-sb-nd"), /left: calc\(var\(--lc-sb-axis\) - 8px \+ var\(--lc-sb-in, 0px\)\);/);
  assert.match(block(app, ".lc-sb-ln-p"), /padding: var\(--lc-sb-pad\) 8px 0 calc\(var\(--lc-sb-words\) \+ var\(--lc-sb-in, 0px\)\);/);
  assert.match(block(app, ".lc-sb-nd-s > .lc-mk"), /--mk-d: 3px !important;\s*--mk-g: 1px !important;\s*--mk-box: 14px !important;/);
  // Liner Security's place rows put their icon on the same axis and their name on the same column.
  assert.match(block(app, ".lc-sb-place"), /gap: calc\(var\(--lc-sb-words\) - var\(--lc-sb-axis\) - 7px\);[\s\S]*padding: 0 8px 0 calc\(var\(--lc-sb-axis\) - 7px\);/);
});

test("The sidebar takes the drawing's measures: headings 28 high 10 apart, a project 28 high and 6 after the last, rows 44 high touching on the plate when open, and a pull request's mark and number at the line's end", () => {
  assert.doesNotMatch(block(app, ".lc-sb-places"), /border-bottom/);
  assert.match(block(app, ".lc-sb-lrow"), /min-height: 28px;\s*margin-top: 10px;/);
  assert.match(block(app, ".lc-sb-fd + .lc-sb-fd"), /margin-top: 6px;/);
  assert.match(block(app, ".lc-sb-fd-b"), /height: 28px;/);
  assert.match(block(app, ".lc-sb-ln"), /--lc-sb-pad: 5px;[\s\S]*padding-bottom: 5px;/);
  assert.match(block(app, ".lc-sb-ln-s"), /color: var\(--l-ink-4\);/);
  assert.doesNotMatch(block(app, ".lc-sb-rows"), /gap/);
  assert.match(block(app, ".lc-sb-ln[data-current]"), /background: var\(--lc-plate\);/);
  assert.match(block(app, ".lc-sb-bot[aria-current]"), /background: var\(--lc-plate\);/);
  assert.match(block(app, ".lc-sb-ln-pr"), /gap: 3px;[\s\S]*font-size: 11px;\s*font-weight: 500;\s*line-height: 14px;/);
  assert.match(side, /\{pr\.num === "merged" \? <I\.merge size=\{12\} \/> : <I\.pr size=\{12\} \/>\}\s*<span>\{t\.pr\.number\}<\/span>/);
});
