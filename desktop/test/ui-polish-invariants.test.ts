/*
  Regression tests for the UI/UX audit and unified polish pass: checks the broken borders,
  undefined shadow tokens, colliding classes, dark-mode contrast inversions, and dead breakpoints
  found across Code, Liner Design and Liner Security.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

function walkCss(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walkCss(p));
    else if (p.endsWith(".css")) out.push(p);
  }
  return out;
}

test("the composer tray head aligns with the 16px card corners, blurs scrolled text behind it, and draws no doubled bottom seam", () => {
  const css = read("ui/src/app/app.css");
  const head = css.match(/\.lc-tray-head\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(head, /margin:\s*0\s+16px/, "tray head inset must clear the 16px card radius");
  assert.match(head, /border-bottom:\s*0/, "tray head must omit its bottom border where it meets the composer card");
  assert.match(head, /backdrop-filter:/, "tray head must blur scrolled timeline items behind it");
  assert.match(css, /\.lc-tray-head:has\(>\s*\.lc-dask\)/, "docked question cards must unclip inside the tray head");
});

test("the Queue and Steer toggle in the composer draws an active pressed state", () => {
  const css = read("ui/src/app/app.css");
  assert.match(css, /\.lc-seg-b\[aria-pressed="true"\]\s*\{[^}]*background:\s*var\(--l-raised\)/);
});

test("no app stylesheet references undefined --l-shadow-lg which wipes out drawer borders and shadows", () => {
  const files = walkCss(join(ROOT, "ui/src/app"));
  for (const f of files) {
    const txt = readFileSync(f, "utf8");
    assert.doesNotMatch(txt, /var\(--l-shadow-lg\)/, `${f} still uses undefined --l-shadow-lg`);
  }
});

test("textarea.lc-input expands for multi-line editors such as SECURITY.md", () => {
  const css = read("ui/src/app/app.css");
  assert.match(css, /textarea\.lc-input\s*\{[^}]*height:\s*auto/);
});

test("Browser RunAsk uses its own class so it never collides with the 320px floating element picker", () => {
  const tsx = read("ui/src/app/Browser.tsx");
  const css = read("ui/src/app/surfaces.css");
  assert.match(tsx, /className="lc-br-run-ask"/);
  assert.match(css, /\.lc-br-run-ask\s*\{[^}]*width:\s*min\(460px,\s*100%\)/);
  assert.equal((css.match(/^\.lc-br-ask\s*\{/gm) ?? []).length, 2, "only the floating 320px picker and its max-width cap use .lc-br-ask");
});

test("Settings narrow-window breakpoint sits after the base .lc-st-sheet rule so it actually takes effect", () => {
  const css = read("ui/src/app/settings.css");
  const baseIdx = css.lastIndexOf("\n.lc-st-sheet {");
  const mediaIdx = css.indexOf("@media (max-width: 760px)");
  assert.ok(baseIdx >= 0 && mediaIdx > baseIdx, "@media (max-width: 760px) must come after the final base .lc-st-sheet rule");
});

test("iPhone simulator bezel stays dark hardware in dark mode rather than flipping to --l-ink", () => {
  const css = read("ui/src/app/surfaces.css");
  const block = css.match(/\.lc-dev-screen\s*\{[^}]+\}/)?.[0] ?? "";
  assert.doesNotMatch(block, /var\(--l-ink\)/);
});

test("Terminal container establishes a positioning context for its FindBar and removes the dead 34px tab gap", () => {
  const css = read("ui/src/app/surfaces.css");
  const term = css.match(/\.lc-term\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(term, /position:\s*relative/);
  const belowTabs = css.match(/\.lc-terms\[data-below\]\s*>\s*\.lc-terms-tabs\s*\{[^}]+\}/)?.[0] ?? "";
  assert.doesNotMatch(belowTabs, /margin-right:\s*34px/);
});

test("Worklists detail pane keeps a single hairline divider and stacks above the list on narrow windows", () => {
  const css = read("ui/src/app/worklists.css");
  assert.doesNotMatch(css, /inset 0\.5px 0 0 var\(--lc-hair\),\s*inset 0\.5px 0 0 var\(--lc-hair\)/);
  const narrow = css.slice(css.indexOf("@media (max-width: 980px)"));
  assert.match(narrow, /z-index:\s*\d+/);
});

test("ModelSearch Enter key respects refused models and FileTree renders empty directories as folders", () => {
  const models = read("ui/src/app/Models.tsx");
  const enterBlock = models.slice(models.indexOf('e.key === "Enter"'), models.indexOf('e.key === "Enter"') + 320);
  assert.match(enterBlock, /if\s*\(refused\)\s*return/);

  const tree = read("ui/src/app/FileTree.tsx");
  assert.match(tree, /const isDir = Array\.isArray\(n\.children\)/);
  assert.match(tree, /isDir \? FOLDER : FILE/);
});

test("Liner Security defines a bright dark-mode Critical severity token and keeps Problems navigation free of stale import filters", () => {
  const secCss = read("ui/src/app/security/security.css");
  const darkBlock = secCss.match(/\[data-theme="dark"\]\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(darkBlock, /--ls-sv-c:/);

  const findings = read("ui/src/app/security/Findings.tsx");
  assert.match(findings, /if\s*\(page\.kind === "findings"\)\s*setSources\(source \? \[source\] : \[\]\)/);
});

test("search inputs across Pane, Setup, PR picker and Device share visible hairlines and focus-only accent rings", () => {
  const pane = read("ui/src/app/pane.css");
  assert.match(pane, /\.lc-pane-field:focus-within\s*\{/);
  const setup = read("ui/src/app/setup.css");
  const keyf = setup.match(/\.lc-wel-keyf\s*\{[^}]+\}/)?.[0] ?? "";
  assert.doesNotMatch(keyf, /var\(--l-accent\)/, "Setup API key field must not look permanently focused");
  assert.match(setup, /\.lc-wel-keyf:focus-within\s*\{/);
});

test("narrow Security FoundPanel clears the 44px top bar and Design dock avoids double-boxing .lc-card", () => {
  const scan = read("ui/src/app/security/scan.css");
  const narrow = scan.match(/\.lsc-scan\[data-narrow\]\s+\.lsc-found\s*\{[^}]+\}/)?.[0] ?? "";
  assert.match(narrow, /top:\s*var\(--lc-head\)/);
  const face = read("ui/src/app/design/design-face.css");
  assert.match(face, /\.ld-dock\s+\.lc-card\s*\{[^}]*box-shadow:\s*none/);
});
