/*
  Who helps (2026-12-25): the Sidekick row in the model card turns the card into the whole picker the lead is picked from, every tool
  again with the lead grey in it, at the card's one size and not in a second pop-up beside it. Read from the source as written, since
  a component needs a page to run. Run with `node --test engine/test/sidekick-pop.test.ts`.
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

test("The Sidekick row turns the card into the whole model picker, not a short list of what's ready", () => {
  const panel = body(code("Composer.tsx"), "function WhoPanel(");
  assert.doesNotMatch(panel, /Find a sidekick|from what's ready|fewSide|pickSidekick/, "the short list of what's ready is still there");
  assert.match(panel, /title="Sidekick" value=\{label\(side\)\} opens data-view="side" [^\n]*aria-label=\{`Sidekick: \$\{label\(side\)\}\. Change it`\} onClick=\{\(\) => setOpen\("side"\)\}/);
  const helps = panel.slice(panel.indexOf('if (own && open === "side" && side)'), panel.indexOf('key="who"'));
  // The same picker the lead is picked from, over every tool but the Demo, as the lead's is.
  assert.match(helps, /<ModelPicker\s+key="side"\s+box=\{card\}\s+value=\{side\}\s+only=\{notDemo\}\s+side="foot"/, "who helps isn't the lead's picker");
  assert.match(helps, /back=\{\{ title: "Who helps", onBack: shutSide \}\}/, "there is no way back to the pair");
  assert.match(panel, /key="who"[\s\S]*?only=\{notDemo\}/, "the lead's picker offers other tools than who helps");
  assert.match(body(code("Models.tsx"), "export function ModelPicker("), /else if \(back\) \(e\.preventDefault\(\), back\.onBack\(\)\);/, "Escape shuts the card instead of going back to the pair");
});

test("In Who helps the lead's model stays listed in grey as Lead, and a pick sets the sidekick and comes back to the pair with the card open", () => {
  const panel = body(code("Composer.tsx"), "function WhoPanel(");
  const helps = panel.slice(panel.indexOf('if (own && open === "side" && side)'), panel.indexOf('key="who"'));
  assert.match(helps, /refuse=\{\(ref\) => \(ref === leadModel \? "Lead" : undefined\)\}/, "the lead's model can be picked as its sidekick");
  assert.match(helps, /onPick=\{\(ref, how\) => pickSends\(how\) && pickSide\(ref\)\}/, "a pick doesn't go through pickSide");
  const pick = panel.slice(panel.indexOf("const pickSide = "), panel.indexOf("const leadRuns ="));
  assert.match(pick, /if \(ref === leadModel\) return toast\("The lead and its sidekick are two different models"/, "a key's pick of the lead's model isn't refused with the toast");
  assert.match(pick, /onSettings\([^\n]*sidekick: ref[^\n]*\);\s*shutSide\(\);/, "a pick doesn't set the sidekick and come back to the pair");
  assert.doesNotMatch(pick, /\bclose\(\)/, "a pick of the sidekick closes the card");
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
