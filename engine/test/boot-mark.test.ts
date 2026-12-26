import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ARM, BLUE, CREASE, FAR } from "../../ui/src/app/bend-fold.ts";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("While the app starts, both boot screens show Liner's mark coming in once and breathing, not the words Starting the engine", () => {
  const main = read("desktop/src/main.ts");
  const page = main.slice(main.indexOf("const bootPage"), main.indexOf("</html>`;", main.indexOf("const bootPage")));
  // The brand's folds in its own blue, in both looks, from the back to the front.
  const folds = [[FAR, BLUE.back], [ARM, BLUE.main], [CREASE, BLUE.crease]].map(([d, fill]) => page.indexOf(`d="${d}" fill="${fill}"`));
  assert.ok(folds.every((at) => at > 0) && folds[0] < folds[1] && folds[1] < folds[2], "the shell's boot page doesn't draw the mark as the brand has it");
  assert.doesNotMatch(page, /prefers-color-scheme/, "the mark changes its blue with the look");
  assert.doesNotMatch(page, />Starting the engine</, "the shell's boot page still shows the words");
  assert.match(page, /role="status" aria-label="Starting the engine"/);
  for (const k of ["rise", "breathe"]) assert.match(page, new RegExp(`@keyframes ${k}\\{`), `the shell's mark has no ${k}`);
  assert.match(page, /prefers-reduced-motion:reduce\)\{svg,\.far\{animation:none\}/, "the shell's mark moves under Reduce motion");

  const app = read("ui/src/app/App.tsx");
  const boot = app.slice(app.indexOf("function Boot("), app.indexOf("\n}\n", app.indexOf("function Boot(")));
  assert.match(boot, /<path className="lc-boot-far" d=\{FAR\} fill=\{BLUE\.back\} \/>\s*<path d=\{ARM\} fill=\{BLUE\.main\} \/>\s*<path d=\{CREASE\} fill=\{BLUE\.crease\} \/>/, "the page's boot screen doesn't draw the mark");
  assert.match(boot, /<span className="lc-boot-wm"[^>]*>\s*Liner Code\s*<\/span>/, "the name over it went");
  assert.doesNotMatch(boot, /l-shimmer/, "the page's boot screen still shows a line of words");
  assert.equal(boot.match(/role="status" aria-label=\{label\}/g)?.length, 2, "a screen reader no longer hears what the app is doing");

  const css = read("ui/src/app/app.css");
  assert.match(css, /\.lc-boot-mark \{[^}]*top: calc\(50% \+ 24px\);[^}]*width: 30px;\s*height: 30px;/, "the page's mark isn't where the shell's is, so it jumps");
  assert.match(page, /top:calc\(50% \+ 24px\);left:50%;width:30px;height:30px/, "the shell's mark isn't where the page's is, so it jumps");
  assert.match(css, /\.lc-boot-mark \{[^}]*lc-mark-rise 420ms var\(--lc-ease-settle\) backwards/, "it doesn't come in once, or comes in on a curve that springs");
  assert.match(page, /animation:rise 420ms cubic-bezier\(\.2,0,0,1\) backwards/);
  assert.match(css, /\.lc-boot-far \{[^}]*lc-mark-breathe 1\.8s ease-in-out 420ms infinite alternate/, "the far arm doesn't breathe while the app waits");
  assert.match(css, /html\[data-shell="electron"\] \.lc-boot-mark,/, "in the shell the page brings the mark in a second time");
  assert.match(css, /\.lc-boot-mark,\n  \.lc-boot-far \{\n    animation: none !important;/, "the page's mark moves under Reduce motion");
});
