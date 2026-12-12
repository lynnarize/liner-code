/*
  Where a row's 3x3 state mark stands in the sidebar, and the lit sheets mockup's measures (the owner, 2026-12-12: "give the
  option 3x3 inside the rail or outside. and make it same as mockup for the rest"). The choice is read from Sidebar.tsx and
  the shapes from side-guide.css and app.css. Run with `node --test engine/test/sidebar-state-mark.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const side = read("Sidebar.tsx");
const guide = read("side-guide.css").replace(/\/\*[\s\S]*?\*\//g, "");
const app = read("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
const block = (css: string, sel: string) => {
  const at = css.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `no "${sel}" rule`);
  return css.slice(at, css.indexOf("}", at));
};
const BESIDE = '.lc-sb[data-mark="beside"] :is(.lc-sb-rows, .lc-sb-kids) > .lc-sb-ln';

test("The Sessions menu's State mark offers Beside the line and On the line, beside it by default, kept in lc:sb-mark and set on the sidebar without a reload", () => {
  assert.match(side, /const \[markAt, setMarkAt\] = useStored<"beside" \| "line">\("lc:sb-mark", "beside", \["beside", "line"\]\);/);
  assert.match(side, /data-mark=\{markAt\}/);
  assert.match(side, /<PanelHead>State mark<\/PanelHead>\s*<Row title="Beside the line" keepIcon on=\{markAt === "beside"\} onPick=\{\(\) => \(close\(\), setMarkAt\("beside"\)\)\} \/>\s*<Row title="On the line" keepIcon on=\{markAt === "line"\} onPick=\{\(\) => \(close\(\), setMarkAt\("line"\)\)\} \/>/);
  // The faces' lists (Liner Design's drawer, Liner Security's side) are drawn inside the same nav, so they take the choice too.
  assert.ok(side.indexOf("data-mark={markAt}") < side.indexOf("{faceBody ? ("), "the choice is set below the faces' lists");
  assert.match(side, /import "\.\/side-guide\.css";/);
});

test("Beside the line, a row stands 23 into the list with its 11 wide mark 8 in and its words 8 after it, and the line on the axis runs unbroken past the marks", () => {
  assert.match(block(guide, '.lc-sb[data-mark="beside"]'), /--lc-sb-tree: 23px;/);
  const row = block(guide, BESIDE);
  assert.match(row, /--lc-sb-words: 27px;/);
  assert.match(row, /--lc-sb-gap: 0px;/);
  assert.match(row, /margin-left: var\(--lc-sb-tree\);/);
  assert.match(block(guide, `${BESIDE} .lc-sb-nd`), /left: calc\(var\(--lc-sb-axis\) - var\(--lc-sb-tree\) - 8px \+ var\(--lc-sb-in, 0px\)\);/);
  assert.match(block(guide, `${BESIDE} .lc-sb-nd-s`), /left: calc\(var\(--lc-sb-tree\) - var\(--lc-sb-axis\) \+ 13\.5px\);/);
  // The mockup's mark: 3px pixels 1 apart, 11 across.
  assert.match(block(guide, `${BESIDE} .lc-sb-nd-s > .lc-mk`), /--mk-d: 3px !important;\s*--mk-g: 1px !important;\s*--mk-box: 14px !important;/);
  // Each piece meets the next across the 1 between rows: from 1 above the row to its foot, the last to its title's middle.
  assert.match(block(guide, `${BESIDE} .lc-sb-nd::before`), /top: -1px;\s*height: calc\(var\(--lc-sb-pad\) \+ 10px\);/);
  assert.match(block(guide, `${BESIDE} .lc-sb-nd::after`), /top: calc\(var\(--lc-sb-pad\) \+ 9px\);/);
  // The settled line is indented as a row is.
  assert.match(block(guide, '.lc-sb[data-mark="beside"] .lc-sb-settled'), /width: auto;\s*margin-left: var\(--lc-sb-tree\);\s*padding-left: 27px;/);
  assert.match(block(guide, '.lc-sb[data-mark="beside"] .lc-sb-settled-c'), /left: 5\.5px;/);
});

test("On the line keeps today's shapes: nothing in the sheets is scoped to it, so the mark stays on the axis with the line parted round it", () => {
  assert.equal(/data-mark="line"\]/.test(guide + app), false, "On the line has rules of its own");
  assert.match(block(app, '.lc-sb-ln[data-stop="mark"]'), /--lc-sb-gap: 9px;/);
  assert.match(app, /\n\.lc-sb-nd::after \{\s*top: calc\(var\(--lc-sb-pad\) \+ 9px \+ var\(--lc-sb-gap\)\);/);
});

test("The sidebar takes the mockup's measures: 30 high places with no hairline, a project in full ink 30 high and 6 after the last, rows 47 high and 1 apart on the plate when open, and a pull request's mark and number at the line's end", () => {
  assert.doesNotMatch(block(app, ".lc-sb-places"), /border-bottom/);
  assert.match(block(app, ".lc-sb-place"), /height: 30px;/);
  assert.match(block(app, ".lc-sb-lrow"), /min-height: 28px;\s*margin-top: 10px;/);
  assert.match(block(app, ".lc-sb-fd + .lc-sb-fd"), /margin-top: 6px;/);
  assert.match(block(app, ".lc-sb-fd-b"), /height: 30px;/);
  assert.match(block(app, ".lc-sb-fd-n"), /color: var\(--l-ink\);/);
  assert.match(block(app, ".lc-sb-ln"), /--lc-sb-pad: 6px;[\s\S]*padding-bottom: 6px;/);
  assert.match(block(app, ".lc-sb-ln-s"), /margin-top: 1px;[\s\S]*color: var\(--l-ink-4\);/);
  assert.match(block(app, ".lc-sb-rows"), /gap: 1px;/);
  assert.match(block(app, ".lc-sb-ln[data-current]"), /background: var\(--lc-plate\);/);
  assert.match(block(app, ".lc-sb-ln-pr"), /gap: 3px;[\s\S]*font-size: 11px;\s*font-weight: 500;\s*line-height: 14px;/);
  assert.match(side, /\{pr\.num === "merged" \? <I\.merge size=\{12\} \/> : <I\.pr size=\{12\} \/>\}\s*<span>\{t\.pr\.number\}<\/span>/);
  // A folded project is its tile and name at rest, as an open one: its chevron shows only where you point or focus.
  assert.doesNotMatch(app, /\.lc-sb-fd:not\(\[data-open\]\) > \.lc-sb-fd-h > \.lc-sb-fd-b > svg,/);
});
