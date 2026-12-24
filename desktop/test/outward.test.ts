/*
  What a page shown in the window may do outside it: open the person's own browser only on their own press in it (src/outward.ts), and
  what a page drawn out of sight shows, as the browser itself tells it (src/page-look.ts).
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { goesOutside } from "../../ui/src/app/goes-outside.ts";
import { PRESS_MS, type Pressed, Presses, presses, samePage } from "../src/outward.ts";
import { lookOf, type Snapshot } from "../src/page-look.ts";

const page = { frame: 7, origin: "http://localhost:50001" };
const other = { frame: 9, origin: "http://localhost:50002" };
const app: Pressed = { frame: 1, origin: "http://127.0.0.1:7317", app: true };
const at = (p: Pressed | null) => Promise.resolve(p);

test("a page opens an outside address only on the person's press inside that very page, once a press and soon after it", async () => {
  const p = new Presses();
  const asks = { origin: page.origin, shown: [page, other] };
  assert.equal(await p.mayOpen(asks, 1000), false, "nothing was pressed: a script's, a timer's, or an agent's");
  p.note(at(app), 1000);
  assert.equal(await p.mayOpen(asks, 1010), false, "a press in the app");
  p.note(at(other), 2000);
  assert.equal(await p.mayOpen(asks, 2010), false, "a press in another page");
  assert.equal(await p.mayOpen({ frame: page.frame, shown: [page, other] }, 2010), false, "nor for a page that sends itself out");
  p.note(at(null), 2500);
  assert.equal(await p.mayOpen(asks, 2510), false, "a press nobody could place");
  p.note(at(page), 3000);
  assert.equal(await p.mayOpen(asks, 3010), true);
  assert.equal(await p.mayOpen(asks, 3020), false, "one press opens one thing");
  p.note(at(page), 4000);
  assert.equal(await p.mayOpen(asks, 4000 + PRESS_MS + 1), false, "long after it");
  p.note(at(page), 6000);
  assert.equal(await p.mayOpen({ frame: page.frame, shown: [page, other] }, 6010), true);
});

test("a page that doesn't say who asks is let out only when it is the one page shown, and never on the app's own origin while such a page is", () => {
  assert.equal(samePage(page, { shown: [page] }), true);
  assert.equal(samePage(page, { shown: [page, other] }), false);
  assert.equal(samePage(page, { origin: page.origin, shown: [page, { ...page, frame: 8 }] }), false, "two pages at one address");
  assert.equal(samePage(app, { origin: app.origin, shown: [page] }), true, "the app's own link");
  assert.equal(samePage(app, { origin: app.origin, shown: [{ frame: 5, origin: app.origin }] }), false, "a server's page on the app's origin could be the one asking");
});

test("a mail address in a bot's chat or an opened document opens your mail app, as a web address opens your browser, and nothing else is passed on", () => {
  assert.deepEqual(["https://linercode.dev", "http://localhost:3000/", "mailto:mara@example.com", "MAILTO:mara@example.com"].map(goesOutside), [true, true, true, true]);
  assert.deepEqual(["file:///etc/passwd", "javascript:alert(1)", "liner-code://open", "data:text/html,x", "#top", ""].map(goesOutside), [false, false, false, false, false, false]);
  // A chat with no handler of its own for links goes by the page's one: the window's own way out turns away a link that names no page.
  assert.match(readFileSync(new URL("../../ui/src/app/bridge.ts", import.meta.url), "utf8"), /if \(!a \|\| e\.defaultPrevented \|\| !isNative\(\) \|\| !goesOutside\(a\.href\)\) return;\s*e\.preventDefault\(\);\s*bridge\.openExternal\(a\.href\);/);
});

test("the keys that press what has the keyboard count as a press, typing and a held key don't", () => {
  assert.deepEqual([{ type: "keyDown", key: "Enter" }, { type: "keyDown", key: " " }, { type: "keyDown", key: "a" }, { type: "keyUp", key: "Enter" }, { type: "keyDown", key: "Enter", isAutoRepeat: true }].map(presses), [true, true, false, false, false]);
});

test("all that a page drawn out of sight shows is looked through, closed shadow roots too, and another site's frame is said to be out of reach", () => {
  const strings = ["IFRAME", "INPUT", "P", "type", "password", "secret-in-dots", "typed text", "in a closed root", "in its own frame"];
  const snap = (own: boolean, size = 100): Snapshot => ({
    strings,
    documents: [
      { nodes: { nodeName: [0, 1, 1, 2], attributes: [[], [3, 4], [], []], inputValue: { index: [1, 2], value: [5, 6] }, contentDocumentIndex: own ? { index: [0], value: [1] } : { index: [], value: [] } }, layout: { nodeIndex: [0, 1, 2, 3], bounds: [[0, 0, size, size], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1]], text: [-1, -1, -1, 7] } },
      ...(own ? [{ nodes: {}, layout: { nodeIndex: [], bounds: [], text: [8] } }] : []),
    ],
  });
  assert.deepEqual(lookOf(snap(true), "L1"), { doc: "L1", holds: false, cut: false, blind: false, text: "in a closed root\ntyped text\nin its own frame" });
  assert.equal(lookOf(snap(false), "L1").blind, true);
  assert.equal(lookOf(snap(false, 0), "L1").blind, false, "one that takes no room shows nothing");
});
