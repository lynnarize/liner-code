/*
  No step of the first-time setup scrolls as a page (the owner, 2026-11-29: "make it one page not scrollable"; three steps since
  2026-12-23): the mark, the title and the main button are always in view, a panel gives way in a low window, and only a list too
  long for its panel scrolls, inside itself. Read from the source. Run with `node --test engine/test/setup-one-page.test.ts`.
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

test("A step is the sheet's height and never scrolls: its panel gives way, and everything else in it keeps its size", () => {
  assert.match(block(".lc-wel"), /position: fixed;[^}]*overflow: hidden;/);
  assert.match(block(".lc-wel-sheet"), /overflow: hidden;/);
  assert.doesNotMatch(block(".lc-wel-sheet"), /overflow: hidden auto|overflow-y: auto/, "the sheet scrolls again");
  const step = block(".lc-wel-step");
  assert.match(step, /position: absolute;\s*inset: 0;/);
  assert.match(step, /box-sizing: border-box;/);
  assert.doesNotMatch(step, /overflow/, "a step scrolls as a page");
  assert.match(block(".lc-wel-step > *"), /flex: none;/);
  const panel = block(".lc-wel-step > .lc-wel-pn");
  assert.match(panel, /flex: 0 1 auto;/);
  assert.match(panel, /min-height: 0;/);
});

test("Only the tools and the repositories scroll, inside their panel, while who works, the key, Add a folder and Clone stay under them", () => {
  assert.match(block(".lc-wel-pn > *"), /flex: none;/);
  const list = block(".lc-wel-pn > :is(.lc-wel-list, .lc-wel-repos)");
  assert.match(list, /flex: 0 1 auto;\s*min-height: 0;\s*overflow: hidden auto;/);
  assert.equal(css.match(/overflow(?:-y)?: (?:hidden )?auto/g)?.length, 1, "something else in the setup scrolls");
  const agents = page.slice(page.indexOf("function Tools("), page.indexOf("function startNow("));
  assert.match(agents, /<div className="lc-wel-list">\s*<SystemRows mac=\{mac\} onRun=\{inTerminal\} \/>[\s\S]*<\/div>\s*\{children\}\s*<div className="lc-wel-last">/, "what the computer lacks isn't first, or who works scrolls away with the tools");
  const projects = page.slice(page.indexOf("function Projects("));
  assert.ok(projects.indexOf('className="lc-wel-extras"') > projects.indexOf('className="lc-wel-repos"'));
});

test("A low window brings everything closer, so the main button stays in view at the window's least size", () => {
  assert.match(css, /@media \(max-height: 719px\) \{\s*\.lc-wel-step \{\s*padding: 14px 24px;/);
  // At 880 by 580 the sheet is 564 high: what isn't the panel, without its list, leaves the panel room for its own fixed parts and three rows.
  const fixed = 2 * 14 + 56 + 12 + 29 + 8 + 40 + 16 + 14 + 32;
  assert.ok(564 - fixed >= 48 + 40 + 3 * 46, "the panel has no room left at the window's least size");
});
