/*
  The menu bar's Edit menu (edit-menu.ts): Paste and Match Style, so text copied with a picture of itself goes into the
  message box as text.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { MenuItemConstructorOptions } from "electron";
import { editMenu } from "../src/edit-menu.ts";

const items = (isMac: boolean) => editMenu(isMac).submenu as MenuItemConstructorOptions[];

test("The Edit menu has Paste and Match Style on Shift+Command+V, right after Paste", () => {
  const list = items(true);
  const at = list.findIndex((i) => i.role === "pasteAndMatchStyle");
  assert.ok(at > 0, "no Paste and Match Style");
  assert.equal(list[at - 1].role, "paste");
  assert.equal(list[at].accelerator, "CommandOrControl+Shift+V");
  // On a Mac the chord reaches the page only through the item, so the item takes it.
  assert.notEqual(list[at].registerAccelerator, false);
  assert.deepEqual(list.map((i) => i.role ?? i.type), ["undo", "redo", "separator", "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll"]);
});

test("On Windows and Linux Paste and Match Style shows its chord but leaves it to Chromium, so the text doesn't go in twice", () => {
  const item = items(false).find((i) => i.role === "pasteAndMatchStyle");
  assert.equal(item?.accelerator, "CommandOrControl+Shift+V");
  assert.equal(item?.registerAccelerator, false);
});

// main.ts starts Electron, so it can't be imported here: its menu is read as written.
test("The menu bar builds its Edit menu from editMenu", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  assert.match(main, /^\s*editMenu\(isMac\),$/m);
  assert.doesNotMatch(main, /label: "Edit", submenu:/);
});
