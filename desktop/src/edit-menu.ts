/*
  The Edit menu of the menu bar, kept apart from main.ts (which starts Electron) so a plain test can read it.
*/
import type { MenuItemConstructorOptions } from "electron";

/** Copy alone, as the right-click menu has it on words that can't be changed. Made each time it is asked for: its name follows the language. */
export const copyItem = (): MenuItemConstructorOptions => ({ role: "copy", label: "Copy" });
/** What the right-click menu does with text in a field. Electron names its roles in English alone, so each is named here as it names it. */
export const textActions = (can: { canCut: boolean; canCopy: boolean; canPaste: boolean }): MenuItemConstructorOptions[] => [
  { role: "cut", label: "Cut", enabled: can.canCut },
  { ...copyItem(), enabled: can.canCopy },
  { role: "paste", label: "Paste", enabled: can.canPaste },
  { type: "separator" },
  { role: "selectAll", label: "Select All" },
];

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
      { role: "undo", label: "Undo" },
      { role: "redo", label: "Redo" },
      { type: "separator" },
      { role: "cut", label: "Cut" },
      { role: "copy", label: "Copy" },
      { role: "paste", label: "Paste" },
      { role: "pasteAndMatchStyle", label: "Paste and Match Style", accelerator: "CommandOrControl+Shift+V", ...(isMac ? {} : { registerAccelerator: false }) },
      { role: "selectAll", label: "Select All" },
    ],
  };
}
