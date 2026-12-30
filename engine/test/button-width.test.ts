/*
  Liner UI's Button gives itself a width so it can spring to a new label. It asked for that width as it was mounted, which laid out the
  part of the page it stands in there and then: a chat of 200 turns, each with a copy button, took over a second to open, though all
  but the last few turns are left out of the layout until you scroll to them (content-visibility, surfaces.css).
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const button = readFileSync(join(import.meta.dirname, "../../ui/src/liner/components/button/button.tsx"), "utf8");

test("A button's width is read only when the browser has laid it out, so opening a long chat doesn't lay out every old turn", () => {
  const from = button.indexOf("useIsoLayoutEffect(() => {");
  const effect = button.slice(from, button.indexOf("}, []);", from));
  assert.ok(from > 0 && effect.includes("new ResizeObserver(() => setWidth(el.offsetWidth))"), "the button no longer follows its content's width");
  assert.equal(effect.match(/offsetWidth|clientWidth|scrollWidth|getBoundingClientRect/g)?.length, 1, "the width is read outside the observer too");
  assert.doesNotMatch(effect, /measure\(\)/);
});
