/*
  Whether a card's letters answer it now. A click on a card's words puts the keyboard on the card too, and what is typed after it
  is a message, not an answer: "also add a test" once allowed the command by its first letter. So a card takes letters only while
  the keyboard went there by itself, with Tab or an arrow, and says so on itself (`data-keyed`), which its style reads as well.
  Asked of :focus-visible it wouldn't hold: a browser turns that on at the first key pressed after a click.
*/

type Holder = { toggleAttribute(name: string, on: boolean): boolean };
type Target = { closest(selector: string): Holder | null };

const MOVES = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Fn"]);

/** A card that has letters carries `data-letters`; the one the keyboard went to by itself, `data-keyed` too. */
export function letterFocus() {
  /** What the person used last, and so what a focus that comes now is from. */
  let by: "pointer" | "move" | "other" = "other";
  let on: Target | null = null;
  let card: Holder | null = null;
  const set = (next: Holder | null) => {
    if (next === card) return;
    card?.toggleAttribute("data-keyed", false);
    next?.toggleAttribute("data-keyed", true);
    card = next;
  };
  return {
    /** Any press lets the letters go, on the card itself too. */
    pointer() {
      by = "pointer";
      set(null);
    },
    key(key: string) {
      if (!MODIFIERS.has(key)) by = MOVES.has(key) ? "move" : "other";
    },
    /** The same place again (the window came back to the front) changes nothing. */
    focus(at: Target) {
      if (at === on) return;
      on = at;
      set(by === "move" ? at.closest("[data-letters]") : null);
    },
    /** A card that takes the keyboard by itself as it comes, from nobody who was typing (security/Questions.tsx). */
    give(to: Holder) {
      set(to);
    },
  };
}
