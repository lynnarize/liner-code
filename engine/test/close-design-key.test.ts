/*
  ⌘W in Liner Design (File › Close Design) closes the design that shows, and only while it shows: Add-ons is a
  place in Liner Design's sidebar, the Library opens by its key, and Settings can lie over the face, and on any of them the design is behind, out of
  sight. There ⌘W must stay Close Window, never close a tab nobody sees (ui/src/app/face-pages.ts designOnScreen). Run with
  `node --test engine/test/close-design-key.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { designOnScreen } from "../../ui/src/app/face-pages.ts";

const app = readFileSync(new URL("../../ui/src/app/App.tsx", import.meta.url), "utf8");
const at = (tab: string, settings = false) => ({ settings, tab, home: "home" });

test("A design is on screen in Liner Design's own page, on a design's tab, with nothing over it", () => {
  assert.equal(designOnScreen("design", { kind: "home" }, at("p1::f1")), true);
  assert.equal(designOnScreen("design", { kind: "session" }, at("p1::f1")), true);
});

test("Design Home, another face, the Library, Add-ons or Settings over it is no design on screen", () => {
  assert.equal(designOnScreen("design", { kind: "home" }, at("home")), false, "Design Home has no design to close");
  assert.equal(designOnScreen("code", { kind: "home" }, at("p1::f1")), false, "Liner Code keeps ⌘W as Close Window");
  assert.equal(designOnScreen("design", { kind: "library" }, at("p1::f1")), false, "the Library, opened by its key from Liner Design, hides the design");
  assert.equal(designOnScreen("design", { kind: "addons" }, at("p1::f1")), false, "Add-ons hides the design");
  assert.equal(designOnScreen("design", { kind: "home" }, at("p1::f1", true)), false, "Settings over the face hides the design");
});

test("The menu's ⌘W and the command it sends both ask whether the design is on screen", () => {
  assert.match(app, /const designShown = designOnScreen\(face, view, \{ settings, tab: designTabs\.at, home: HOME_TAB \}\);/, "the menu is told a design shows while it is behind another page");
  assert.match(app, /useEffect\(\(\) => bridge\.setMenuFace\(face, designShown\), \[face, designShown\]\);/);
  // A menu built a moment before (or by another window) still sends close-design: it closes nothing out of sight.
  assert.match(app, /else if \(name === "close-design"\) \{\s*(?:\/\/[^\n]*\n\s*)?const t = designShown \? currentTab\(\) : undefined;/, "close-design closes a tab that isn't on screen");
});
