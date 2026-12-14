/*
  Liner Design's chat opened or closed from the keyboard leaves the focus in the message box. Since the redraw
  (2026-12-13, board Working) the chat is the panel's Chat tab and the one box moves between the canvas and the tab's foot:
  the quiet row's Open the chat goes with the move, so the focus goes on to the box's field in its new place; closing the
  chat gives the field its focus and caret back on the canvas. Read from Chat.tsx and Composer.tsx, since the source has
  nothing to run. Run with `node --test engine/test/design-chat-focus.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p: string) => readFileSync(new URL(`../../ui/src/app/${p}`, import.meta.url), "utf8");

test("Liner Design's chat opened or closed from the keyboard leaves the focus in the message box, in its new place", () => {
  const chat = read("design/Chat.tsx");
  const composer = read("Composer.tsx");
  // The field the moves look for is the composer's own: a textarea named Message.
  assert.match(composer, /<textarea\s+ref=\{field\}[\s\S]{0,1500}?aria-label="Message"/, "the composer's field is no longer named Message, so nothing finds it after a move");
  // A focus whose element went with the old place (the row's Open the chat) goes to the field in the host that moved.
  const back = chat.slice(chat.indexOf("function giveBack("), chat.indexOf("/** A place a host goes"));
  assert.match(back, /h\.focus\.isConnected \? h\.focus : host\.querySelector<HTMLElement>\("textarea\[aria-label='Message'\]"\)/, "a focus lost with the row goes nowhere");
  // Opening from the row by the keyboard: the Chat tab puts the focus in the box at its foot.
  const panel = chat.slice(chat.indexOf("export function ChatPanel("), chat.indexOf("const QUEUE_MAX"));
  assert.match(panel, /if \(!here \|\| !fromRow\) return;/);
  assert.match(panel, /hosts\?\.composer\.querySelector<HTMLElement>\("textarea\[aria-label='Message'\]"\)\?\.focus\(\{ preventScroll: true \}\)/, "the box in the tab does not take the focus from the row");
  assert.match(chat, /fromRow = Boolean\(document\.activeElement\?\.closest\("\.ldc-min, \.ldc-live"\)\);/, "the row does not say the focus was on it");
  // Closing it turns the panel back to Design, which puts the box back on the canvas (the Slot gives its field back).
  assert.match(chat, /const minimise = useCallback\(\(\) => showPanelTab\("design"\), \[\]\);/);
});
