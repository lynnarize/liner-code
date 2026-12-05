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

test("Short of room, the model list gives way before the picked model's foot, so a long list never cuts the Effort line", () => {
  const flex = rule(".lc-pk-scroll").match(/flex:\s*([^;]+);/)?.[1].trim().split(/\s+/) ?? [];
  const listShrink = Number(flex[1]);
  const footFlex = rule(".lc-pk-mid > .lc-pk-det").match(/flex:\s*([^;]+);/)?.[1].trim().split(/\s+/) ?? [];
  const footShrink = Number(footFlex[1]);
  // Shrink is shared by flex-shrink × size: a list ten times the foot's height must still take nearly all of it.
  assert.ok(listShrink >= 100 * footShrink, `the list shrinks at ${listShrink} beside the foot's ${footShrink}, so the foot loses height while the list is still long`);
  assert.match(rule(".lc-pk-scroll"), /min-height:\s*92px;/, "the list no longer keeps its three rows when the foot needs the room");
});
