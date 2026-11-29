/*
  The setup page is one page that never scrolls (the owner, 2026-11-29: "make it one page not scrollable"): the welcome and
  the foot are always in view, Agents sits beside Projects and Who works, and only a list too long for its column scrolls,
  inside itself. Read from the source. Run with `node --test engine/test/setup-one-page.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const css = read("setup.css");
const page = read("Setup.tsx");
const block = (sel: string) => {
  const at = css.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `no rule for ${sel}`);
  return css.slice(at, css.indexOf("}", at));
};

test("The setup page's sheet never scrolls: the page is the sheet's height, with the welcome and the foot at their own size and the columns taking the rest", () => {
  assert.match(block(".lc-wel-sheet"), /overflow: hidden;/);
  assert.doesNotMatch(block(".lc-wel-sheet"), /overflow: hidden auto|overflow-y: auto/, "the sheet scrolls again");
  const main = block(".lc-wel-main");
  assert.match(main, /display: flex;/);
  assert.match(main, /flex: 1;/);
  assert.match(main, /min-height: 0;/);
  assert.match(main, /box-sizing: border-box;/);
  assert.match(css, /\.lc-wel-head,\n\.lc-wel-foot \{\s*flex: none;/);
  const body = block(".lc-wel-body");
  assert.match(body, /flex: 1;/);
  assert.match(body, /min-height: 0;/);
  assert.match(body, /grid-template-columns: minmax\(0, 1\.1fr\) minmax\(0, 1fr\);/);
});

test("Agents is one column and Projects with Who works the other, and a long list scrolls inside its own column while the rest stays put", () => {
  const body = page.slice(page.indexOf('<div className="lc-wel-body">'), page.indexOf('<div className="lc-wel-foot"'));
  const cols = body.split('<div className="lc-wel-col">');
  assert.equal(cols.length, 3, "the page isn't two columns");
  assert.match(cols[1], /<Part label="Agents"/);
  assert.match(cols[2], /<Part label="Projects"[\s\S]*<Part label="Who works"/);
  // The foot comes after the columns, outside them, so it never scrolls away.
  assert.ok(page.indexOf('<div className="lc-wel-foot"') > page.indexOf('<div className="lc-wel-body">'));
  assert.match(block(".lc-wel-col .lc-wel-rows"), /overflow: hidden auto;/);
  // In Projects the repositories scroll and Add a folder and Clone stay under them.
  assert.match(block(".lc-wel-col .lc-wel-rows:has(> .lc-wel-repos)"), /overflow: hidden;/);
  assert.match(block(".lc-wel-col .lc-wel-repos"), /overflow: hidden auto;/);
  // Who works keeps its own height under Projects.
  assert.match(block(".lc-wel-col > .lc-wel-part + .lc-wel-part"), /flex: none;/);
});

test("A short window shows an agent as its name alone, and a narrow one stacks the columns between the welcome and the foot", () => {
  assert.match(css, /@media \(max-height: 719px\) \{\s*\.lc-wel-rh \{\s*min-height: 38px;\s*\}\s*\.lc-wel-rt > \.lc-wel-line \{\s*display: none;/);
  assert.match(css, /@media \(max-width: 959px\) \{\s*\.lc-wel-body \{\s*display: flex;\s*flex-direction: column;\s*gap: 20px;\s*overflow: hidden auto;/);
});
