/*
  The sidebar you can drag wider (2026-11-28, the owner's ask: at a fixed 240 a session's title was cut to a few words, and
  pointing at the row cut it to fewer). The width's rules (ui/src/app/side-width.ts), the edge on the shell, and the row's
  buttons lying over the title's end instead of cutting it short. Run with `node --test engine/test/side-width.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHAT_KEEPS, RAIL_W, SIDE_DEFAULT, SIDE_KEY, SIDE_MAX, SIDE_MIN, sideClamp, sideMax, sideRead, sideStep, sideWrite } from "../../ui/src/app/side-width.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const css = read("app.css").replace(/\/\*[\s\S]*?\*\//g, "");

const store = (seed: Record<string, string> = {}) => {
  const m = new Map(Object.entries(seed));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

test("The list goes from 224 to 420 and starts at 252, 312 with the rail, the stylesheet's own default", () => {
  // The list stands beside a rail of 52, with the window's gap of 8 before it, and the width is the list's; it was the whole sidebar's, 256.
  assert.equal(SIDE_DEFAULT + RAIL_W, 312);
  assert.ok(css.includes(`--lc-rail: ${RAIL_W}px`));
  assert.equal(SIDE_MIN, 224);
  assert.equal(SIDE_MAX, 420);
  assert.ok(css.includes(`--lc-side: ${SIDE_DEFAULT}px`), "the stylesheet's default is not side-width.ts's");
  assert.equal(sideClamp(100, 1600), SIDE_MIN);
  assert.equal(sideClamp(999, 1600), SIDE_MAX);
  assert.equal(sideClamp(300.4, 1600), 300);
});

test("A narrow window keeps the chat its 640 beside the rail and the list, down to the list's least", () => {
  // The rail takes 60 of the window, so a small window gives the list its least rather than its default.
  assert.equal(sideMax(1000), 1000 - CHAT_KEEPS - RAIL_W);
  assert.equal(sideMax(800), SIDE_MIN, "a small window took the list under its least");
  assert.equal(sideMax(880), SIDE_MIN);
  assert.equal(sideClamp(400, 1000), 300);
  // The stylesheet holds a kept width the same way, so a width kept from a wide screen gives way in a small window.
  assert.ok(css.includes(`--lc-side-now: min(var(--lc-side), max(${SIDE_MIN}px, 100vw - ${CHAT_KEEPS + RAIL_W}px))`), "the drawn width is not held to the window as sideMax holds it");
  assert.match(css, /\.lc-app\[data-sidebar\] \{\s*--lc-left: calc\(var\(--lc-rail\) \+ var\(--lc-side-now\)\);/, "the page doesn't start at the held width");
  assert.match(css, /\n\.lc-list \{[^}]*left: var\(--lc-rail\);\s*width: var\(--lc-side-now\);/, "the list's body is not the held width");
});

test("A kept width comes back, the default is forgotten, and anything that is not a width is ignored", () => {
  const s = store();
  sideWrite(s, 300);
  assert.equal(s.m.get(SIDE_KEY), "300");
  assert.equal(sideRead(s), 300);
  sideWrite(s, SIDE_DEFAULT);
  assert.equal(s.m.has(SIDE_KEY), false, "the default was kept, so a later default would never reach you");
  for (const bad of ["", "wide", "NaN", "10", "9000"]) assert.equal(sideRead(store({ [SIDE_KEY]: bad })), undefined, bad);
  assert.equal(sideRead({ getItem: () => { throw new Error("blocked"); } }), undefined);
  assert.doesNotThrow(() => sideWrite({ setItem: () => { throw new Error("full"); }, removeItem: () => {} }, 300));
});

test("The arrow keys step the edge 8 at a time and 32 with Shift, and no other key moves it", () => {
  assert.equal(sideStep("ArrowRight", false), 8);
  assert.equal(sideStep("ArrowLeft", false), -8);
  assert.equal(sideStep("ArrowRight", true), 32);
  assert.equal(sideStep("ArrowUp", false), undefined);
  assert.equal(sideStep("Enter", false), undefined);
});

test("The edge is on the shell, over the seam, and stops the column's glide while you drag it", () => {
  const app = read("App.tsx");
  assert.match(app, /<SideRail off=\{!sidebar \|\| settings\} \/>/, "the edge is not drawn, or stays while the sidebar is hidden or Settings is open");
  // The edge must be the shell's own child: it finds the shell through its parent, and an absolute child takes no cell of the shell's grid.
  const at = app.indexOf("<SideRail");
  assert.ok(app.lastIndexOf('<div className="lc-app"', at) > app.lastIndexOf("</div>\n    );", at), "the edge is not inside the shell");
  const rail = read("SideRail.tsx");
  // A ref on the shell is given after the edge's layout effect, so the kept width never reached the first paint (2026-11-28).
  assert.doesNotMatch(rail, /shell: RefObject/, "the edge reads the shell through a ref that is empty when its layout effect runs");
  assert.match(rail, /rail\.current\?\.parentElement/, "the edge does not find the shell through its own element");
  assert.match(rail, /role="separator"/);
  assert.match(rail, /onDoubleClick/, "a double-click no longer puts the default back");
  assert.match(css, /\.lc-side-rail \{[^}]*left: calc\(var\(--lc-rail\) \+ var\(--lc-side-now\) - 4px\)/, "the edge is not centred on the seam");
  assert.match(css, /\.lc-app\[data-sizing\],\s*\.lc-app\[data-sizing\] \.lc-wb \{\s*transition: none;/, "the column glides behind the pointer while you drag");
  assert.match(css, /\.lc-app:not\(\[data-sidebar\]\) \.lc-side-rail \{\s*display: none;/, "the edge stays with the sidebar hidden");
});

test("Pointing at a session's row never cuts its title: its one button has the time's place, whose room the title never had", () => {
  // The old rule pushed the title's end in by the buttons' width, so "QA the app again, audit the app" read "QA the app again. …". The time
  // only stops showing under the pointer and keeps its room, so nothing there changes the words.
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/\.lc-sb-ln[^,]*:hover/.test(m[1]) && /\.lc-sb-ln-t/.test(m[1])) assert.doesNotMatch(m[2], /margin|padding|mask/, `"${m[1].trim()}" changes the title under the pointer`);
  assert.match(css, /\) \.lc-sb-ln-at \{\s*opacity: 0;\s*transition-duration: 0s;\s*\}/);
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/\.lc-sb-ln-at/.test(m[1])) assert.doesNotMatch(m[2], /display: none/, `"${m[1].trim()}" gives the title the time's room`);
});
