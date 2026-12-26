/*
  A menu that leaves the keyboard where it is: the one of a right-click in a field (WordsMenu.tsx, ui.tsx ContextMenu `keep`). Many fields
  save and close as they lose the keyboard (a session's title, a name in the sidebar), a one-line field's spelling marks go with it, and what
  the menu does (cut, paste, a spelling) goes to the field that has it. So the menu never takes it: a press in it moves nothing, and the keys
  that work a menu are taken from the field while it is up. The field says which row is lit (aria-activedescendant), as a field
  with a list under it does, so a screen reader reads the rows though the keyboard never reaches them. No React, so a page in a test can run it.
*/

/** What the menu that is up does with a key. Asked before any other listener: this file is loaded before a part of the app listens, and some of those (Search's list) take the arrows too. */
let up: ((e: KeyboardEvent) => void) | null = null;
if (typeof window !== "undefined") window.addEventListener("keydown", (e) => up?.(e), true);

/** Keys that only hold: ⌘ on its way to ⌘V closes nothing. */
const HELD = /^(Shift|Meta|Control|Alt|CapsLock|Fn)$/;
/** What the field says of the menu while it is up; what it said before (the message box has a list of its own) is put back. */
const SAYS = ["aria-activedescendant", "aria-controls", "aria-haspopup"];

/** Works `panel` from `field`, which keeps the keyboard, until what it returns is called. `close` shuts the menu. */
export function keepField(field: HTMLElement, panel: HTMLElement, close: () => void): () => void {
  const said = SAYS.map((a) => field.getAttribute(a));
  field.setAttribute("aria-haspopup", "menu");
  field.setAttribute("aria-controls", panel.id);
  const rows = () => [...panel.querySelectorAll<HTMLElement>("button:not(:disabled)")];
  let lit: HTMLElement | undefined;
  const light = (row: HTMLElement | undefined) => {
    lit?.removeAttribute("data-lit");
    lit = row;
    if (!row) return field.removeAttribute("aria-activedescendant");
    row.id ||= `${panel.id}-${rows().indexOf(row)}`;
    row.setAttribute("data-lit", "");
    row.scrollIntoView({ block: "nearest" });
    field.setAttribute("aria-activedescendant", row.id);
  };
  const key = (e: KeyboardEvent) => {
    if (e.isComposing || HELD.test(e.key)) return;
    // The dialog it was in has gone and taken it along: nothing to work, and the key is the page's.
    if (!panel.checkVisibility()) return close();
    const all = rows();
    const at = lit ? all.indexOf(lit) : -1;
    const move = !e.metaKey && !e.ctrlKey && !e.altKey;
    // Which row the arrows mean is said by them alone, whatever the pointer rests on.
    const to = (i: number) => (panel.setAttribute("data-keys", ""), light(all[(i + all.length) % all.length]));
    if (move && e.key === "ArrowDown") to(at + 1);
    else if (move && e.key === "ArrowUp") to(at < 0 ? all.length - 1 : at - 1);
    else if (move && e.key === "Home") to(0);
    else if (move && e.key === "End") to(all.length - 1);
    else if (move && (e.key === "Enter" || (e.key === " " && lit))) lit ? lit.click() : close();
    else if (e.key === "Escape" || e.key === "Tab") close();
    // Anything else is for the field: the menu goes, and what you type or paste lands where you were.
    else return close();
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  // The keyboard moved after all (another session opened itself, the window was left): what the menu would do is no longer meant for what has it.
  const left = () => close();
  const press = (e: Event) => e.preventDefault();
  const over = (e: Event) => {
    panel.removeAttribute("data-keys");
    const row = (e.target as Element).closest<HTMLElement>("button:not(:disabled)") ?? undefined;
    if (row !== lit) light(row);
  };
  const out = () => light(undefined);
  up = key;
  field.addEventListener("blur", left);
  panel.addEventListener("mousedown", press);
  panel.addEventListener("pointermove", over);
  panel.addEventListener("pointerleave", out);
  return () => {
    if (up === key) up = null;
    field.removeEventListener("blur", left);
    panel.removeEventListener("mousedown", press);
    panel.removeEventListener("pointermove", over);
    panel.removeEventListener("pointerleave", out);
    light(undefined);
    SAYS.forEach((a, i) => (said[i] === null ? field.removeAttribute(a) : field.setAttribute(a, said[i]!)));
  };
}

/**
  Where a menu at the pointer is drawn: in the modal dialog it was asked for in, whose layer is over everything else in the window and would
  cover it, else over the page. A dialog is told by the point pressed, then by what has the keyboard, then as the last one opened.
*/
export function layerAt(at: { x: number; y: number }): Element {
  const open = [...document.querySelectorAll("dialog[open]")].filter((d) => d.matches(":modal"));
  if (!open.length) return document.body;
  const of = (el: Element | null | undefined) => el?.closest("dialog[open]") ?? undefined;
  return of(document.elementFromPoint(at.x, at.y)) ?? of(document.activeElement) ?? open[open.length - 1];
}
