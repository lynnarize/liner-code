/* The window's one watch of how the keyboard got to a lettered card (letter-focus.ts says when its letters answer). */
import { letterFocus } from "./letter-focus";

const live = letterFocus();
document.addEventListener("pointerdown", () => live.pointer(), true);
document.addEventListener("keydown", (e) => live.key(e.key), true);
document.addEventListener("focusin", (e) => e.target instanceof Element && live.focus(e.target), true);

/** A card that takes the keyboard by itself as it comes answers to its letters at once. */
export const giveLetters = (card: Element) => live.give(card);
/** Whether the keyboard went to this card by itself, so its letters answer it. */
export const lettersOn = (card: Element) => card.hasAttribute("data-keyed");
