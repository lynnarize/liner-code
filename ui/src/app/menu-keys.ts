/*
  Which keys a menu takes for itself (ui.tsx Pop and SubMenu, board Menus): ↑ ↓ Home End move between its rows, and ←
  takes a side menu back to its row. A text field in a menu (Dismiss › Other's note, the pull request picker's find
  field, a project chooser's find field) keeps those keys for its caret, so the menu leaves them alone there; Escape
  still closes it. Apart from React so plain Node can test it (engine/test/code-face-fixes.test.ts).
*/

const ROW_KEYS = ["ArrowDown", "ArrowUp", "Home", "End"];

/** A field that takes typing: a switch or a tick box is not one, and keeps the menu's keys. */
const TEXT = "input:not([type='checkbox']):not([type='radio']):not([type='range']), textarea, [contenteditable]:not([contenteditable='false'])";

/** Whether the key was pressed in a text field: an input, a textarea, or something editable. */
export const inText = (target: { closest?: (selector: string) => unknown } | null) => Boolean(target?.closest?.(TEXT));

/** Whether the menu moves between its rows for this key. */
export const movesRows = (key: string, typing: boolean) => !typing && ROW_KEYS.includes(key);

/** Whether a side menu goes back to the row it opened from for this key. */
export const backFromSide = (key: string, typing: boolean) => key === "Escape" || (key === "ArrowLeft" && !typing);

/**
  Which of `names` typing goes to in a list, or -1: the next one after `from` that starts with what was typed. One letter goes on to the
  next name that has it (typed again, the one after that); more of them may still be the name it is on.
*/
export function typedRow(names: string[], from: number, typed: string): number {
  const said = typed.toLowerCase();
  // The same letter again and again is that letter, not a name that starts "sss".
  const same = said.length > 1 && [...said].every((c) => c === said[0]);
  const want = same && !names.some((n) => n.toLowerCase().startsWith(said)) ? said[0] : said;
  for (let n = want.length === 1 ? 1 : 0; n <= names.length; n++) {
    const i = (Math.max(from, want.length === 1 ? -1 : 0) + n + names.length) % names.length;
    if (names[i]?.toLowerCase().startsWith(want)) return i;
  }
  return -1;
}

/** What a side menu focuses as it opens: its text field when it has one (the chooser's find field), else its first row. A switch is not a text field. */
export const FIRST_FOCUS = "input:not([type='checkbox']):not([type='radio']):not([type='range']):not(:disabled), textarea:not(:disabled), [data-autofocus]";

/**
  What hasOpenModal (App.tsx) looks for: a dialog, a popup layer, a sheet, a part that says it is a dialog, or a bot's settings, which
  cover its chat (bots/BotSettings.tsx). Settings'
  pop-up (.lc-st-sheet) is a dialog too, but the app's keys go on working over it, as they did when it was a page: ⌘,
  closes it and ⌘N or ⌘K go somewhere and close it. A dialog opened inside it still holds the keys.
*/
export const MODAL = "dialog[open], .l-pop.lc-layer, .lc-ao-sheet, .lc-bsp, [role='dialog']:not(.lc-st-sheet)";
/**
  Whether any of the elements found for MODAL holds the app's keys: one that shows, and is not one of the ask cards left
  over a page (the Browser's, the Device's, a design's comment), which stay up while you work round them. `hidden` on
  the element alone missed a card in a surface the panel had hidden, and the app's keys stayed off until you went back.
  Nor the list beside the rail while it is put away: it waits as a pop-up (role="dialog", inert), and held every key but ⌘K.
*/
export const anyModal = (found: Iterable<{ closest: (selector: string) => unknown; checkVisibility?: () => boolean }>) => [...found].some((el) => !el.closest(".lc-br-ask") && !el.closest("[inert]") && el.checkVisibility?.() !== false);
/**
  Those found for MODAL that hold the app's own shortcuts: all but a bot's settings (bots/BotSettings.tsx), which are a page beside the
  lists. They are in MODAL for what is under them, a chat whose keys wait. A pop-up or a dialog opened from them holds the keys still.
*/
export const butPages = <T extends { matches: (selector: string) => boolean }>(found: Iterable<T>): T[] => [...found].filter((el) => !el.matches(".lc-bsp"));
/** Those of them that hold a list's own keys (New and ⌘1 to ⌘9): all but the list itself, open over the page (Sidebar.tsx). A menu or a dialog opened from it holds them still. */
export const butList = <T extends { matches: (selector: string) => boolean }>(found: Iterable<T>): T[] => butPages(found).filter((el) => !el.matches(".lc-list"));
/** The Settings sheet while it is up (Settings.tsx): one on its way out says data-closing. */
const SHEET = ".lc-st-pop:not([data-closing]) .lc-st-sheet";
/**
  Whether a key belongs to the Settings sheet rather than the view under it (Liner Design's canvas, the Library): pressed
  inside it, or pressed anywhere while it is open, focus on the page under it included. Settings is left out of MODAL so
  the app's own shortcuts work over it, but a view's keys (Esc, Delete, the tool letters, 1 to 9) would deselect or delete
  layers, or leave the Library, where you meant to close Settings. A sheet on its way out (data-closing) has let go already.
*/
export const settingsOver = (target: unknown, doc: { querySelector: (selector: string) => unknown }) => Boolean((target as { closest?: (selector: string) => unknown } | null)?.closest?.(SHEET) || doc.querySelector(SHEET));
