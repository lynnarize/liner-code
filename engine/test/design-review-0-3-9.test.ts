/*
  Faults found in Liner Design while reviewing 0.3.9 before its beta. The face is TSX, which Node can't load, so its wiring
  is read from the source as written. Run with `node --test engine/test/design-review-0-3-9.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};

test("The message box can't send while a kept copy is shown, even after it moves into the Chat tab or back onto the canvas", () => {
  // The Versions keeper makes the docks there as a copy is first shown inert; a dock drawn after that (the Chat tab opened,
  // or closed again) is a new element, so each dock says so itself.
  const chat = app("design/Chat.tsx");
  const panel = span(chat, "export function ChatPanel", "\n}\n");
  assert.match(panel, /scrub !== undefined/, "the Chat tab reads whether a kept copy is shown");
  assert.match(panel, /className="ld-dock" data-place="panel" inert=\{/, "the Chat tab's dock is inert while a copy is shown");
  const canvas = span(chat, "function DockOnCanvas", "\n}\n");
  assert.match(canvas, /scrub !== undefined/, "the canvas's dock reads whether a kept copy is shown");
  assert.match(canvas, /className="ld-dock" data-chat="min" inert=\{/, "the canvas's dock is inert while a copy is shown");
});

test("Pressing the Library's search button closes an empty search instead of opening it again", () => {
  // The field shut itself on blur as the press began, so the press then read "closed" and opened it again.
  const lib = app("design/Library.tsx");
  const button = span(lib, 'aria-label="Find a design"', "</button>");
  assert.match(button, /onMouseDown=\{\(ev\) => ev\.preventDefault\(\)\}/, "the button keeps the focus in the field, so the field's blur doesn't run first");
});

test("An empty canvas's hint points at the tools where they are, in the rail at the canvas's side", () => {
  const face = app("design/DesignFace.tsx");
  const hint = span(face, "function EmptyHint", "\n}\n");
  assert.doesNotMatch(hint, /tools in the top row/, "the tools left the top row in the redraw");
  assert.match(hint, /tools at the canvas's side/);
});
