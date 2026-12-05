import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
// The ribbon's two shapes as site/public/brand/logo-duotone.svg draws them.
const L = "M17.6 12H22.9A2.6 2.6 0 0 1 25.5 14.6V40A1.5 1.5 0 0 0 27 41.5H46.4A2.6 2.6 0 0 1 49 44.1V49.4A2.6 2.6 0 0 1 46.4 52H18A3 3 0 0 1 15 49V14.6A2.6 2.6 0 0 1 17.6 12Z";
const bar = 'x="30.5" y="12" width="10.5" height="40" rx="2.6"';

test("While the app starts, both boot screens show the slanted ribbon mark coming in and breathing, not the words Starting the engine", () => {
  const brand = read("site/public/brand/logo-duotone.svg");
  assert.ok(brand.includes(L) && brand.includes(bar), "the brand mark has changed: draw the boot screens' mark from it again");

  const main = read("desktop/src/main.ts");
  const page = main.slice(main.indexOf("const bootPage"), main.indexOf("</html>`;", main.indexOf("const bootPage")));
  assert.ok(page.includes(L) && page.includes(bar), "the shell's boot page doesn't draw the ribbon");
  assert.doesNotMatch(page, />Starting the engine</, "the shell's boot page still shows the words");
  for (const k of ["rise", "drop", "breathe"]) assert.match(page, new RegExp(`@keyframes ${k}\\{`), `the shell's mark has no ${k}`);
  assert.match(page, /prefers-reduced-motion:reduce\)\{path,rect\{animation:none\}/, "the shell's mark moves under Reduce motion");

  const app = read("ui/src/app/App.tsx");
  const boot = app.slice(app.indexOf("function Boot("), app.indexOf("\n}\n", app.indexOf("function Boot(")));
  assert.ok(boot.includes(L) && boot.includes(bar), "the page's boot screen doesn't draw the ribbon");
  assert.doesNotMatch(boot, /l-shimmer/, "the page's boot screen still shows a line of words");
  assert.match(boot, /role="status" aria-label=\{label\}/, "a screen reader no longer hears what the app is doing");

  const css = read("ui/src/app/app.css");
  assert.match(css, /\.lc-boot-mark \{[^}]*top: calc\(50% \+ 24px\)/, "the page's mark isn't where the shell's is, so it jumps");
  assert.match(page, /top:calc\(50% \+ 24px\)/, "the shell's mark isn't where the page's is, so it jumps");
  assert.match(css, /\.lc-boot-bar \{[^}]*lc-mark-breathe 1\.8s ease-in-out 800ms infinite alternate/, "the blue stroke doesn't breathe while the app waits");
  assert.match(css, /html\[data-shell="electron"\] \.lc-boot-l,/, "in the shell the page brings the mark in a second time");
  assert.match(css, /\.lc-boot-l,\n  \.lc-boot-bar \{\n    animation: none !important;/, "the page's mark moves under Reduce motion");
});
