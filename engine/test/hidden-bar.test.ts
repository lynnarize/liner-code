/*
  The left bar hidden (⌘\): its list goes and the page's sheet comes in under the rail, whose icons stay exactly as they are. What the
  stylesheet has to hold for that is read here; every page was measured in the running app, hidden and shown, at three widths.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const bare = (f: string) => ui(f).replace(/\/\*[\s\S]*?\*\//g, "");
/** Every rule of a sheet that has no rule inside it, as its selectors and its lines. */
const rules = (css: string) => [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim().replace(/\s+/g, " "), body: m[2] }));
const of = (css: string, sel: string) => rules(css).filter((r) => r.sel === sel).map((r) => r.body).join("");
const px = (css: string, name: string) => Number(new RegExp(`${name}: (\\d+)px;`).exec(css)?.[1]);
const app = bare("app.css");
const rail = bare("rail.css");
const HID = ".lc-app:not([data-sidebar])";

test("The rail's icons keep their size and place as the lists hide, and nothing but their colours is said of them there", () => {
  const boxes = /(?:^|[;\s])(?:width|height|inset|top|right|bottom|left|margin[\w-]*|padding[\w-]*|gap|font[\w-]*|transform|translate|scale|zoom|border-radius|display|position)\s*:/;
  for (const f of ["rail.css", "app.css", "usage-ring.css", "bots/server-page.css"])
    for (const r of rules(bare(f))) {
      // Its hole in the drag region draws nothing.
      if (!/data-sidebar/.test(r.sel) || !/\.lc-rail\b/.test(r.sel) || /\.lc-rail-hole/.test(r.sel)) continue;
      assert.doesNotMatch(r.body, boxes, `${f}: ${r.sel} gives the rail another size or place with the lists hidden or shown`);
    }
  assert.doesNotMatch(rail + app, /--lc-rail-hid/, "the wider rail is back");
  // Nor do they travel: nothing about their boxes is eased.
  for (const sel of [".lc-rail", ".lc-rail-b", ".lc-rail-b > svg", ".lc-rail-mark"]) assert.doesNotMatch(of(rail, sel), /--lc-list-ms/, `${sel} moves with the lists`);
  assert.match(of(rail, ".lc-rail-b"), /width: 36px;\s*height: 36px;/);
  assert.match(of(rail, ".lc-rail-b > svg"), /width: 19px;\s*height: 19px;/);
});

test("Hidden, the sheet has the same gap on every side, the icons stand 8 in from its edge, and it has no strip or ground under them", () => {
  assert.match(of(app, ".lc-app"), /--lc-left: var\(--lc-gap\);/);
  assert.match(of(rail, ".lc-rail"), /left: var\(--lc-gap\);[\s\S]*width: calc\(var\(--lc-rail\) - var\(--lc-gap\)\);/);
  const [gap, room] = [px(app, "--lc-gap"), px(app, "--lc-rail")];
  // The button's own edge from the sheet's: on it, the open place's plate would run along the sheet's corner.
  assert.equal(gap + (room - gap - 36) / 2 - gap, 8);
  assert.doesNotMatch(of(rail, ".lc-rail"), /background|box-shadow|border/);
});

test("No page's top row takes a press on an icon to move the window, though a bot's settings have one that reaches the first icon", () => {
  const hole = of(rail, `${HID} > .lc-rail-hole`);
  assert.match(hole, /pointer-events: none;\s*-webkit-app-region: no-drag;/);
  // It covers what the rail does.
  for (const line of [/top: calc\(var\(--lc-top-at\) \+ var\(--lc-top-row\) \+ 2px\);/, /bottom: calc\(var\(--lc-foot-mid\) - 18px\);/, /left: var\(--lc-gap\);/, /width: calc\(var\(--lc-rail\) - var\(--lc-gap\)\);/]) for (const box of [hole, of(rail, ".lc-rail")]) assert.match(box, line);
  // After the page in the document, since the last word on a spot decides whether it drags.
  const shell = ui("App.tsx");
  assert.ok(shell.indexOf('className="lc-rail-hole"') > shell.indexOf("          </main>\n"));
});

test("What is on the sheet keeps clear of the icons on every page, and what is behind it goes on to the sheet's edge", () => {
  assert.match(of(app, ".lc-app"), /--lc-in: calc\(var\(--lc-rail\) - var\(--lc-gap\)\);/);
  assert.match(of(app, ".lc-app[data-sidebar]"), /--lc-in: 0px;/);
  assert.match(of(app, ".lc-paper"), /box-sizing: border-box;\s*padding-left: var\(--lc-in\);/);
  // A bot's own window has no rail to keep clear of.
  assert.match(of(bare("bots/bot-window.css"), ".lc-app.lc-solo"), /--lc-in: 0px;/);
  // The band of a bot's settings reaches the sheet's left edge, and what scrolls over it doesn't go under the icons.
  const settings = bare("bots/settings/page.css");
  assert.match(of(settings, ".lc-bsp"), /left: calc\(-1 \* var\(--lc-in\)\);/);
  assert.match(of(settings, ".lc-bsp-band"), /left: 0;/);
  assert.match(of(settings, ".lc-bsp-scroll"), /padding: 0 0 0 var\(--lc-in\);/);
  // Design's grey ground, and the sea behind Home.
  assert.match(of(bare("design/design-face.css"), '[data-theme="light"] .ld-cv'), /background: var\(--lc-plate\);\s*box-shadow: calc\(-1 \* var\(--lc-in\)\) 0 0 var\(--lc-plate\);/);
  assert.match(of(app, ".lc-sea"), /left: calc\(-1 \* var\(--lc-in, 0px\)\);/);
  // Two sheets: each at the left edge goes under the icons itself.
  const halves = bare("halves.css");
  assert.match(of(halves, '.lc-app .lc-beside:first-child, .lc-app [data-way="down"] > .lc-beside'), /padding-left: var\(--lc-in\);/);
  assert.match(of(halves, ".lc-app .lc-paper[data-two]"), /padding-left: 0;/);
});

test("Two halves always fit the page while the lists are hidden, so none is scrolled under the icons or the window's buttons", () => {
  const halves = bare("halves.css");
  assert.match(of(halves, `${HID} .lc-besides[data-way="right"]`), /--lc-half-least: min\(440px, \(100% - var\(--lc-in\) - var\(--lc-gap\)\) \/ 2\);/);
  assert.match(of(halves, `${HID} .lc-besides[data-way="down"]`), /--lc-half-least: min\(320px, \(100% - var\(--lc-gap\)\) \/ 2\);/);
});

test("A server's page in its frame fills the sheet and keeps clear of the icons itself, and hears where the window's lights end", () => {
  const css = bare("bots/server-page.css");
  assert.match(of(css, ".lc-srvp-f"), /left: calc\(-1 \* var\(--lc-in\)\);\s*width: calc\(100% \+ var\(--lc-in\)\);/);
  assert.match(of(css, ".lc-srvp-bar"), /margin-left: calc\(-1 \* var\(--lc-in\)\);/, "the window is dragged beside the frame's own top row");
  // A dialog in the frame puts the page over the dim, and the icons that stand on the page with it.
  assert.match(of(css, `.lc-app[data-srv-dim]${HID.replace(".lc-app", "")} :is(.lc-rail, .lc-wb)`), /z-index: 7;[\s\S]*pointer-events: none;/);
  const frame = ui("bots/ServerFrame.tsx");
  assert.match(frame, /setProperty\("--lc-lights-x", there\.style\.getPropertyValue\("--lc-lights-x"\) \|\| "0px"\)/);
  assert.match(frame, /useEdges\(\);\s*useLights\(\);/);
});

test("A list opened from its icon is a card beside the icons, never over them", () => {
  const pop = of(app, '.lc-list[data-as="pop"]');
  assert.match(pop, /left: calc\(var\(--lc-rail\) \+ 4px\);/);
  assert.match(pop, /width: 272px;/);
  assert.match(pop, /border-radius: var\(--lc-r-sheet\);/);
});
