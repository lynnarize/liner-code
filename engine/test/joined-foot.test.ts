/*
  The foot of the rail in your circle while the lists are hidden (Rail.tsx, rail.css): the Library, Inbox and plan usage go into it one after
  another and come out again, its one dot and its name say what is in it, and its menu starts with them. The rules run here (rail-rules.ts),
  the way in is worked out from the stylesheet's own numbers, and the rest is read from the source; it was measured in the running app too.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { circleDot, circleSays } from "../../ui/src/app/rail-rules.ts";

const read = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const css = read("rail.css").replace(/\/\*[\s\S]*?\*\//g, "");
const rail = read("Rail.tsx");
const rule = (sel: string) => css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`))?.[1] ?? assert.fail(`no rule for ${sel}`);
const NOTHING = { needs: 0, news: false, fresh: 0, update: null };
const OUT = { kind: "out", word: "Update", count: "3" };

test("One dot on your circle: amber for what needs you or an update that didn't go in, else blue for something new, else none", () => {
  assert.equal(circleDot(NOTHING), undefined);
  assert.equal(circleDot({ ...NOTHING, needs: 1, fresh: 2, update: OUT }), "warn");
  assert.equal(circleDot({ ...NOTHING, news: true }), "warn");
  assert.equal(circleDot({ ...NOTHING, update: { kind: "failed", word: "Update", count: "1", bad: "Codex CLI" } }), "warn");
  assert.equal(circleDot({ ...NOTHING, update: { kind: "ready", word: "Restart", bad: "Codex CLI" } }), "warn", "Restart hid the one that didn't go in");
  for (const c of [{ fresh: 1 }, { update: OUT }, { notes: "0.4.0" }]) assert.equal(circleDot({ ...NOTHING, ...c }), "new");
});

test("Its name says what is in it, then all that its dot stands for", () => {
  assert.equal(circleSays("Lin", { ...NOTHING, needs: 1 }), "Lin: Library, Inbox, usage, settings and more. 1 needs you");
  assert.equal(circleSays("Lin", NOTHING), "Lin: Library, Inbox, usage, settings and more");
  assert.equal(circleSays("Lin", { needs: 2, news: true, fresh: 3, update: OUT, notes: "0.4.0" }), "Lin: Library, Inbox, usage, settings and more. 2 need you. Update 3. New in 0.4.0. 3 new in the Library");
  assert.equal(circleSays("Lin", { ...NOTHING, update: { kind: "failed", word: "Update", count: "1", bad: "Codex CLI" } }), "Lin: Library, Inbox, usage, settings and more. Codex CLI didn't go in");
  assert.equal(circleSays("Lin", { ...NOTHING, update: { kind: "ready", word: "Restart", bad: "Codex CLI" } }), "Lin: Library, Inbox, usage, settings and more. Codex CLI didn't go in. An update is ready");
});

/** The way of one of the three at a share of the whole, by the numbers in rail.css. */
const way = (joined: number, n: number) => {
  const [, step, long] = rule(".lc-rail-j").match(/var\(--lc-joined\) - var\(--lc-n\) \* ([\d.]+)\) \/ ([\d.]+), 1\)/)!.map(Number);
  const t = Math.min(1, Math.max(0, (joined - n * step) / long));
  return t * t * (3 - 2 * t);
};

test("The nearest goes first and all are in within half a second, each ending on the circle's own middle and none past it", () => {
  const ms = Number(rule(".lc-rail").match(/--lc-join-ms: (\d+)ms;/)?.[1]);
  assert.ok(ms > 400 && ms <= 500, String(ms));
  for (const n of [0, 1, 2]) {
    assert.equal(way(0, n), 0);
    assert.equal(way(1, n), 1);
    for (let j = 0.01; j <= 1; j += 0.01) assert.ok(way(j, n) >= way(j - 0.01, n) && way(j, n) <= 1, "it goes back or past its end");
  }
  assert.ok(way(0.3, 0) > way(0.3, 1) && way(0.3, 1) > way(0.3, 2));
  // A step is a button and the rail's gap.
  const step = Number(rule(".lc-rail-j").match(/\(var\(--lc-n\) \+ 1\) \* (\d+)px/)?.[1]);
  assert.equal(step, Number(rule(".lc-rail-b").match(/height: (\d+)px/)?.[1]) + Number(rule(".lc-rail").match(/gap: (\d+)px/)?.[1]));
  // How many stand between each and the circle, with the pie and without it.
  assert.match(rail, /joins\(ring \? 2 : 1, icon\(\{ key: "library"/);
  assert.match(rail, /joins\(ring \? 1 : 0, icon\(\{ key: "inbox"/);
  assert.match(rail, /\{ring && joins\(0, <RailUsage ring=\{ring\} shown=\{p\.shown\} \/>\)\}/);
});

test("Turned round halfway they go back from where they are: one number moves, with no wait on any part, and by transform and opacity alone", () => {
  assert.match(css, /@property --lc-joined \{\s*syntax: "<number>";\s*inherits: true;\s*initial-value: 0;/);
  assert.match(rule(".lc-rail"), /transition: --lc-joined var\(--lc-join-ms\) linear;/);
  assert.match(rule(".lc-app:not([data-sidebar]) .lc-rail"), /^\s*--lc-joined: 1;\s*$/);
  assert.doesNotMatch(rule(".lc-rail-j"), /transition|animation|delay|\b(?:top|margin|height|width):/);
});

test("With Reduce motion on nothing of it moves, and at Quick it takes less time", () => {
  const calm = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(calm, /\.lc-rail \{\s*transition: none;\s*\}\s*\.lc-rail-j \{\s*transform: none;\s*\}\s*\.lc-rail-me > \.lc-rail-mark \{\s*scale: none;/);
  assert.match(css, /html\[data-motion="quick"\] \.lc-rail \{\s*--lc-join-ms: 320ms;/);
});

test("Hidden, the three are not there for the keyboard or a screen reader, and a keyboard on one of them goes on at the circle", () => {
  assert.match(rail, /className="lc-rail-j" style=\{[^}]*\} as CSSProperties\} inert=\{!p\.shown\}>/);
  assert.match(rail, /querySelectorAll<HTMLElement>\("\.lc-rail-b:not\(\[inert\] \*\)"\)/, "the arrows still walk to them");
  assert.match(rail, /if \(!p\.shown && document\.activeElement\?\.closest\("\.lc-rail-j"\)\) nav\.current\?\.querySelector<HTMLElement>\("\.lc-rail-me"\)\?\.focus/);
});

test("Hidden, your menu starts with updates, then the three, and usage is in it once; with the lists shown it is as it was", () => {
  const menu = rail.slice(rail.indexOf("function YouMenu("), rail.indexOf("function useDemoTaps("));
  const at = ["<UpdateList close={close} menu />", "`New in ${notes.version}`", 'title="Library"', 'title="Inbox"', "<UsageRow ring={ring} close={close} /> : usage", 'title="Settings"', 'title="Agent tools"', 'title="Add-ons"', 'title="Help"', 'title="Quit Liner"'].map((x) => menu.indexOf(x));
  assert.ok(at.every((x, i) => x > 0 && (!i || x > at[i - 1])), String(at));
  assert.match(menu, /\{shown && \(\s*<>\s*<Sep \/>\s*\{usage\}/);
  assert.match(menu, /const update = shown \? null :/, "updates are in the menu beside their own button");
  // A page opened from it lights the circle, since its own icon is in there.
  assert.match(rail, /const here = !p\.shown && \(p\.libraryOn \|\| p\.inboxOn\);/);
  assert.match(rail, /title="What's new" [^\n]*onPick=\{pick\(\(\) => openNotes\(\)\)\}/);
});
