/*
  A model's name after its mark (ui.tsx ModelTag), in a box too short for it: Settings › Agents and modes in a small window cut
  "Configured model" in the middle of a letter, as loose words in a line of parts have no ellipsis.
  Run with `node --test engine/test/model-name.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");

test("A model's name that has no room ends in an ellipsis and is whole in its tooltip, wherever it stands beside its mark", () => {
  const ui = src("ui.tsx");
  assert.match(ui, /<ModelMark kind=\{kind\} size=\{size\} \/>\s*<ModelName>\{label\}<\/ModelName>/, "never loose words beside the mark");
  assert.match(src("Models.tsx"), /<ColourMark kind=\{tool\} size=\{14\} \/>\s*<ModelName>/, "nor in the pick itself");
  assert.match(ui, /if \(el\.scrollWidth > el\.clientWidth\) el\.title = el\.textContent;\s*else el\.removeAttribute\("title"\);/);
  const rule = /\n\.lc-model-n \{([^}]*)\}/.exec(src("app.css"))?.[1] ?? "";
  for (const line of ["min-width: 0;", "overflow: hidden;", "text-overflow: ellipsis;"]) assert.ok(rule.includes(line), line);
});
