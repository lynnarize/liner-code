/*
  The sidekick's chooser (2026-12-12): the Sidekick line in the model picker's Fusion foot opens a second pop-up beside
  the first, the whole picker the lead is picked from, rather than a short list of what's ready in the list's place. Read
  from the source as written, since a component needs a page to run. Run with `node --test engine/test/sidekick-pop.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const body = (text: string, head: string) => {
  const at = text.indexOf(head);
  assert.ok(at >= 0, `${head} is gone`);
  return text.slice(at, text.indexOf("\n}\n", at));
};

test("The Sidekick line opens the whole model picker in a pop-up of its own, not a short list of what's ready", () => {
  const panel = body(code("Composer.tsx"), "function WhoPanel(");
  assert.doesNotMatch(panel, /Find a sidekick|from what's ready|fewSide|pickSidekick/, "the short list of what's ready is still there");
  const chooser = panel.slice(panel.indexOf("const sideChooser = "), panel.indexOf("const pairBlock ="));
  assert.ok(chooser.length > 0, "the sidekick has no chooser of its own");
  assert.match(chooser, /<Pop\s[^>]*\bover\b/, "the chooser isn't a pop-up stacked over the picker");
  assert.match(chooser, /side="right"/, "the chooser doesn't open beside the picker");
  assert.match(chooser, /within=\{\(\) => leadRow\.current\?\.closest<HTMLElement>\("\.lc-pop-panel"\)/, "the chooser isn't placed past the picker's own card");
  // The same picker the lead is picked from, over every tool but the Demo, as the lead's is.
  assert.match(chooser, /<ModelPicker\s+value=\{side\}\s+only=\{notDemo\}\s+side="foot"/, "the chooser isn't the lead's picker");
  assert.match(panel, /<ModelPicker\s+value=\{oneValue\}[\s\S]*?only=\{notDemo\}/, "the lead's picker offers other tools than the chooser");
  assert.match(chooser, /triggerAttrs=\{\{ "data-rove": true/, "the Sidekick line isn't reached by the foot's arrow keys");
  assert.match(chooser, /label=\{`Sidekick: \$\{label\(side\)\}\. Change it`\}/, "the Sidekick line has no name for a screen reader");
});

test("In the sidekick's chooser the lead's model stays listed in grey as Lead, and a pick sets the sidekick and closes only that pop-up", () => {
  const panel = body(code("Composer.tsx"), "function WhoPanel(");
  const chooser = panel.slice(panel.indexOf("const sideChooser = "), panel.indexOf("const pairBlock ="));
  assert.match(chooser, /refuse=\{\(ref\) => \(ref === leadModel \? "Lead" : undefined\)\}/, "the lead's model can be picked as its sidekick");
  assert.match(chooser, /onPick=\{\(ref, how\) => pickSends\(how\) && pickSide\(ref, done\)\}/, "a pick doesn't go through pickSide with the pop-up's close");
  const pick = panel.slice(panel.indexOf("const pickSide = "), panel.indexOf("const leadRuns ="));
  assert.match(pick, /if \(ref === leadModel\) return toast\("The lead and its sidekick are two different models"/, "a key's pick of the lead's model isn't refused with the toast");
  assert.match(pick, /onSettings\([^\n]*sidekick: ref[^\n]*\);\s*done\(\);/, "a pick doesn't set the sidekick and close the pop-up");
  assert.doesNotMatch(pick, /close\(\)/, "a pick of the sidekick closes the model picker too");
});

test("A pop opened inside another counts as that one's own, and one stacked over it is the only one a press outside closes", () => {
  const ui = code("ui.tsx");
  const pop = body(ui, "export function Pop(");
  // Registered with the panel it was opened from, as a side menu is, so a press in it doesn't close that one.
  assert.match(pop, /const outer = useContext\(Subs\);\s*useLayoutEffect\(\(\) => \{\s*const p = panel\.current;\s*if \(!open \|\| !p \|\| !outer\) return;\s*outer\.add\(p\);\s*return \(\) => void outer\.delete\(p\);\s*\}, \[open\]\);/, "a pop inside another isn't counted as that one's own");
  assert.match(pop, /data-over=\{\(over && !life\.closing\) \|\| undefined\}/, "a stacked pop doesn't say so on its panel");
  const subs = body(ui, "function useSubs(");
  assert.match(subs, /s\.contains\(n\) \|\| s\.hasAttribute\("data-over"\)/, "a press outside a stacked pop closes the pop under it too");
});
