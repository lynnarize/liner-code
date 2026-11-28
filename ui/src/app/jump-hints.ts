/*
  The sidebar's ⌘1 to ⌘9, shown only while you hold ⌘ (Ctrl off the Mac), as T3 Code does (Sidebar.logic.ts
  useThreadJumpHintsVisible, 0.1.7): the key has to be held alone for a moment, so a quick ⌘C or ⌘K never flashes them, and
  they go the moment it is let go. Every other place in the app keeps its keys to itself (Settings, Keyboard lists them).

  The badges are drawn by the stylesheet from a data-jump on the rows App's ⌘1 to ⌘9 open (.lc-side [data-row]), so the
  rows themselves are never drawn again for it, in every face's sidebar alike.
*/

/** How long the key is held before the badges show: T3 Code's THREAD_JUMP_HINT_SHOW_DELAY_MS. */
export const JUMP_WAIT = 200;

type Mods = { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean };

/** Whether ⌘ on a Mac, or Ctrl elsewhere, is down with no other modifier: the keys ⌘1 to ⌘9 are pressed with. */
export const heldAlone = (e: Mods, mac: boolean) => (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.shiftKey && !e.altKey;

/** Whether a key pressed while it is held leaves the badges up: the modifier itself, or a digit that jumps. Any other is a shortcut of its own. */
export const keepsHints = (key: string) => key === "Meta" || key === "Control" || /^[1-9]$/.test(key);

/**
  Watches the keyboard for the whole window and puts the badges on and off. `rows` gives the rows in ⌘1 to ⌘9's order,
  `label` a row's keys in words, and `blocked` says when they mustn't show (an overlay has the keyboard, or a terminal,
  whose shell may take the key first). Returns the way to stop watching.
*/
export function watchJumpHints(o: { mac: boolean; rows: () => HTMLElement[]; label: (n: number) => string; blocked: () => boolean }) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shown: HTMLElement[] = [];
  // Once another key is pressed with it, the press was a shortcut: no badges until the key is let go and held again.
  let spent = false;
  const hide = () => {
    clearTimeout(timer);
    timer = undefined;
    for (const r of shown) delete r.dataset.jump;
    shown = [];
  };
  const show = () => {
    timer = undefined;
    if (o.blocked()) return;
    shown = o.rows().slice(0, 9);
    shown.forEach((r, i) => (r.dataset.jump = o.label(i + 1)));
  };
  const down = (e: KeyboardEvent) => {
    if (!heldAlone(e, o.mac) || spent || !keepsHints(e.key)) {
      spent = heldAlone(e, o.mac) || e.metaKey || e.ctrlKey;
      return hide();
    }
    if (!timer && !shown.length && !e.repeat) timer = setTimeout(show, JUMP_WAIT);
  };
  const up = (e: KeyboardEvent) => {
    if (heldAlone(e, o.mac)) return;
    spent = false;
    hide();
  };
  const away = () => ((spent = false), hide());
  window.addEventListener("keydown", down, true);
  window.addEventListener("keyup", up, true);
  window.addEventListener("blur", away);
  document.addEventListener("visibilitychange", away);
  return () => {
    away();
    window.removeEventListener("keydown", down, true);
    window.removeEventListener("keyup", up, true);
    window.removeEventListener("blur", away);
    document.removeEventListener("visibilitychange", away);
  };
}
