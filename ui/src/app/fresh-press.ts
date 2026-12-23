/*
  The one guard on a card whose button says yes to something that then runs, is typed or is sent: a press in its first moments, or the
  second press of a double click, was meant for what stood there before it (ask-text.ts pressTooSoon). Spread on the card's own element,
  so every button in it goes by it, a card of the library's too.
*/
import { useRef, type MouseEvent } from "react";
import { pressTooSoon } from "./ask-text";
import "./fresh-press.css";

/** A press held back says so: its button dims for a moment, and is said to be off, so it reads as not ready yet rather than as broken. */
export function notYet(button: Element | null | undefined) {
  if (!button || button.hasAttribute("data-not-yet")) return;
  button.setAttribute("data-not-yet", "");
  const was = button.getAttribute("aria-disabled");
  button.setAttribute("aria-disabled", "true");
  setTimeout(() => {
    button.removeAttribute("data-not-yet");
    if (was === null) button.removeAttribute("aria-disabled");
    else button.setAttribute("aria-disabled", was);
  }, 500);
}

/** `key`: which ask the card is of, so the next one in the same place starts its moments again. */
export function useFreshPress(key: string) {
  const shown = useRef({ key: "", at: 0 });
  if (shown.current.key !== key) shown.current = { key, at: Date.now() };
  const onClickCapture = (e: MouseEvent<HTMLElement>) => {
    const button = (e.target as Element).closest?.("button");
    if (!button || !pressTooSoon(e.detail, Date.now(), shown.current.at)) return;
    e.preventDefault();
    e.stopPropagation();
    notYet(button);
  };
  return { onClickCapture };
}
