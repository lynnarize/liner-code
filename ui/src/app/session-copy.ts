/*
  What Copy in the page's ··· menu puts on the clipboard of a session's words (SessionTop.tsx). No React and no alias imports, so plain
  Node can test it (engine/test/session-menu.test.ts).
*/
import type { Item } from "../../../contracts/src/index.ts";

/** A plan's own tags, which the chat draws as a card and nobody wants in what they paste. */
const untag = (text: string) => text.replace(/<\/?plan\b[^>]*>/g, "").trim();

/**
  The last answer: what the agent said after the last thing it did in the newest turn it spoke in, so the words between its steps stay out;
  where it said nothing after them, the last words it did say. Undefined while there is none, or while it is still being written.
*/
export function lastAnswer(items: readonly Item[]): string | undefined {
  const at = items.findLastIndex((x) => x.kind === "text" && untag(x.text) !== "");
  const last = items[at];
  if (last?.kind !== "text" || last.streaming) return undefined;
  const said: string[] = [];
  for (let i = at; i >= 0 && items[i].turn === last.turn; i--) {
    const x = items[i];
    if (x.kind === "tool" || x.kind === "user") break;
    if (x.kind === "text" && untag(x.text)) said.unshift(untag(x.text));
  }
  return said.join("\n\n");
}
