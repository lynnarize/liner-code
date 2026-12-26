/*
  The model picker's foot (the picked model, its Effort line and Ultracode) keeps its height beside a long list: a tool with
  many models (OpenCode's Go) cut the Effort line under "Older versions". Run with
  `node --test engine/test/polish-b-picker-foot.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../../ui/src/app/models.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

test("The model list gives way before what goes with the picked model, so a long list never cuts its Effort", () => {
  // The list takes what the rest leaves (a basis of 0) and gives way first; what goes with the pick keeps its height, and scrolls only once the list is down to two rows and a half.
  assert.match(rule(".lc-pk-scroll"), /flex:\s*1 100000 0;/);
  assert.match(rule(".lc-pk-mid > .lc-pk-det"), /flex:\s*0 1 auto;/);
  assert.match(rule(".lc-pk-scroll"), /min-height:\s*80px;/, "the list can be pushed to nothing");
});
