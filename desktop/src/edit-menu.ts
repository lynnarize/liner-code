/*
  The Edit menu of the menu bar, kept apart from main.ts (which starts Electron) so a plain test can read it.
*/
import type { MenuItemConstructorOptions } from "electron";

/**
  Undo to Select All, with Paste and Match Style (⇧⌘V) after Paste. That paste hands the page the clipboard's plain text
  alone, so text copied from Word or Keynote, which brings a picture of itself, goes into the message box as text and never
  as an attached image. On a Mac the chord reaches the page only through this item. On Windows and Linux Chromium pastes
  Ctrl+Shift+V as plain text by itself, so the item shows the chord without taking it, or the text would go in twice.
*/
export function editMenu(isMac: boolean): MenuItemConstructorOptions {
  return {
    label: "Edit",
    submenu: [
      { role: "undo" },
      { role: "redo" },
      { type: "separator" },
      { role: "cut" },
      { role: "copy" },
      { role: "paste" },
      { role: "pasteAndMatchStyle", accelerator: "CommandOrControl+Shift+V", ...(isMac ? {} : { registerAccelerator: false }) },
      { role: "selectAll" },
    ],
  };
}
