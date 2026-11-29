/*
  The keys behind the sidebar's ⌘1 to ⌘9 badges (jump-hints.ts), with no DOM, so the engine's tests typecheck and run them
  under plain Node (engine/test/key-hints.test.ts), as card-live-logic.ts is to card-live.ts.
*/

/** How long the key is held before the badges show: T3 Code's THREAD_JUMP_HINT_SHOW_DELAY_MS. */
export const JUMP_WAIT = 200;

export type Mods = { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean };

/** Whether ⌘ on a Mac, or Ctrl elsewhere, is down with no other modifier: the keys ⌘1 to ⌘9 are pressed with. */
export const heldAlone = (e: Mods, mac: boolean) => (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.shiftKey && !e.altKey;

/** Whether a key pressed while it is held leaves the badges up: the modifier itself, or a digit that jumps. Any other is a shortcut of its own. */
export const keepsHints = (key: string) => key === "Meta" || key === "Control" || /^[1-9]$/.test(key);
