/*
  Liner Security's open problem (the panel beside Problems, FindingPanel.tsx): Fix it asks first, and the ask must never be
  one keystroke from starting a fix; and what the foot offers follows the problem's state, so one marked not a problem
  with its fix ready offers Reopen, not Review the fix. The foot's choice is run (picks.ts panelActs); the ask's keyboard
  wiring is read from the source as written (precedent: review-fixes-design-security.test.ts).
  Run with `node --test engine/test/problem-panel.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { SecurityFinding } from "../../contracts/src/index.ts";
import { panelActs } from "../../ui/src/app/security/picks.ts";

const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
/** One region of a file, from its marker to the next marker (or the end of the file). */
const span = (src: string, from: string, to?: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  if (to === undefined) return src.slice(a);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};
const fix = (state: NonNullable<SecurityFinding["fix"]>["state"]) => ({ threadId: "th_1", state, at: 1 });

test("Fix it's ask lands the keyboard on its heading, never on Start the fix, so a second Enter starts nothing, and Escape takes it back to Fix it", () => {
  const panel = app("security/FindingPanel.tsx");
  const ask = span(panel, "function FixAsk(", "export function FindingPanel(");
  // The heading takes the keyboard as the ask opens, and names the ask for a screen reader.
  assert.match(ask, /<h3 ref=\{head\} id=\{`lf-x-ask-\$\{f\.id\}`\} tabIndex=\{-1\} data-back>/, "the ask's heading can't take the keyboard");
  assert.match(ask, /useEffect\(\(\) => head\.current\?\.focus\(\{ preventScroll: true \}\), \[\]\)/, "the ask doesn't put the keyboard on its heading as it opens");
  assert.match(ask, /aria-labelledby=\{`lf-x-ask-\$\{f\.id\}`\}/, "the ask isn't named by its heading");
  // Nothing in the ask moves the keyboard onto its ink button (Start the fix): Enter there would start a fix.
  assert.doesNotMatch(ask, /\[data-ink\][^\n]*\.focus\(/, "the ask still puts the keyboard on Start the fix");
  // Escape is Cancel (the picker's own Escape aside), and Cancel puts the keyboard back on the foot's Fix it.
  assert.match(ask, /if \(e\.key !== "Escape" \|\| e\.defaultPrevented \|\| \(e\.target as HTMLElement\)\.closest\?\.\("\.lc-pop-panel"\)\) return;[\s\S]*?onCancel\(\);/, "Escape no longer cancels the ask");
  assert.match(span(panel, "export function FindingPanel("), /const cancelAsk = \(\) => \(setAsking\(false\), requestAnimationFrame\(\(\) => root\.current\?\.querySelector<HTMLElement>\("\.lf-x-foot \[data-ink\]"\)\?\.focus\(/, "Cancel leaves the keyboard nowhere, not on Fix it");
});

test("A problem marked not a problem while its fix was ready offers Reopen as its one action and the fix only as a quiet link, never Review the fix", () => {
  assert.deepEqual(panelActs({ state: "dismissed", fix: fix("ready") }), { primary: "reopen", quiet: "see-fix" });
  assert.deepEqual(panelActs({ state: "dismissed", fix: fix("working") }), { primary: "reopen", quiet: "see-fix" });
  assert.deepEqual(panelActs({ state: "dismissed", fix: fix("stopped") }), { primary: "reopen" }, "a stopped fix is still offered");
  assert.deepEqual(panelActs({ state: "dismissed" }), { primary: "reopen" });
  // Open, the fix leads; fixed, Reopen leads with the merged fix beside it.
  assert.deepEqual(panelActs({ state: "open", fix: fix("ready") }), { primary: "review-fix" });
  assert.deepEqual(panelActs({ state: "open", fix: fix("working") }), { primary: "open-fix" });
  assert.deepEqual(panelActs({ state: "open", fix: fix("stopped") }), { primary: "fix" });
  assert.deepEqual(panelActs({ state: "open" }), { primary: "fix" });
  assert.deepEqual(panelActs({ state: "fixed", fix: fix("merged") }), { primary: "reopen", quiet: "open-fix" });
  // The panel draws its feet from this one choice: the open foot's ink and the closed foot's two buttons.
  const panel = span(app("security/FindingPanel.tsx"), "export function FindingPanel(");
  assert.match(panel, /const acts = panelActs\(f\);/, "the panel decides its foot on its own again");
  assert.match(panel, /\{acts\.quiet && <PaneButton onClick=\{\(\) => goThread\(f\.fix\?\.threadId\)\}>\{ACT_WORDS\[acts\.quiet\]\}<\/PaneButton>\}/, "the closed foot's way to the fix isn't the quiet one panelActs gives");
  assert.doesNotMatch(panel, /f\.fix\?\.state === "ready" \? "Review the fix"/, "the foot picks Review the fix from the fix's state alone");
});

test("The double-check's words show through lookText, so a record saved by an earlier build reads in today's words", () => {
  const panel = span(app("security/FindingPanel.tsx"), "export function FindingPanel(");
  assert.match(panel, /\{lookText\(f\.look\) && <p>\{lookText\(f\.look\)\}<\/p>\}/, "the double-check row doesn't read its words through lookText");
  assert.doesNotMatch(panel, /\{f\.look\.words\b/, "the panel still shows the double-check's stored words as they are");
});
