import assert from "node:assert/strict";
import { test } from "node:test";
import { whileSeen } from "../../ui/src/app/bots/desk/while-seen.ts";

test("A bot's browser is drawn only while the window can be seen, and shows its newest page as you come back", () => {
  let back = () => {};
  const page = { hidden: false, addEventListener: (_: string, f: () => void) => void (back = f), removeEventListener: () => void (back = () => {}) };
  const drawn: string[] = [];
  const [show, off] = whileSeen((b) => drawn.push(b.type), page);
  const picture = (name: string) => new Blob([], { type: name });
  show(picture("1"));
  page.hidden = true;
  back();
  for (const n of ["2", "3", "4"]) show(picture(n));
  assert.deepEqual(drawn, ["1"], "nothing is drawn for nobody");
  page.hidden = false;
  back();
  assert.deepEqual(drawn, ["1", "4"], "the newest, though the page has gone still and sends no more");
  back();
  show(picture("5"));
  assert.deepEqual(drawn, ["1", "4", "5"]);
  page.hidden = true;
  show(picture("6"));
  off();
  page.hidden = false;
  back();
  assert.deepEqual(drawn, ["1", "4", "5"], "closed, it draws no more");
});
