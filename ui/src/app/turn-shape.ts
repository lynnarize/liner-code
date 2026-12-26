/*
  A turn's items as the turn draws them while a reply streams. Each frame of words gives the streaming item a new object
  (engine.ts takeDeltas), and a turn that read it would fold its asks, read its designs, gather its trails and redraw
  every block, earlier answers too, once a frame. The shape keeps the object the item had when anything but its words
  last changed, so the turn's own work runs when what it holds changes; the block that streams reads its own words
  (Timeline's Answer and Thought, and the live line through liveThoughts).
*/
import type { Item } from "../../../contracts/src/index.ts";

type Words = Extract<Item, { kind: "text" | "reasoning" }>;

/** True when `next` is `was` with only its words grown: one more frame of a reply or a thought that is still coming. */
function onlyWords(was: Item, next: Item): boolean {
  if (was.id !== next.id || was.kind !== next.kind || (next.kind !== "text" && next.kind !== "reasoning")) return false;
  if (!next.streaming || !(was as Words).streaming) return false;
  // Thinking with no words yet has no row, so its first words change the turn's rows.
  if (next.kind === "reasoning" && !(was as Words).text.trim()) return false;
  const a = was as Record<string, unknown>;
  const b = next as Record<string, unknown>;
  for (const k in b) if (k !== "text" && a[k] !== b[k]) return false;
  for (const k in a) if (!(k in b)) return false;
  return true;
}

/**
  The turn's items, as the same array while only the words of what streams change. Only while the turn runs: once it ends
  every item is as the engine has it (its Copy takes the words). A lead writing its plan keeps its words live, since the
  turn itself splits them around the plan (Timeline's draftOf).
*/
export function turnShape(items: Item[], before?: Item[]): Item[] {
  const running = items.some((x) => x.kind === "turn" && x.status === "running");
  const planning = items.some((x) => x.kind === "turn" && x.planning);
  let same = before !== undefined && before.length === items.length;
  const out = items.map((it, i) => {
    const was = before?.[i];
    if (was === it) return it;
    if (was && running && !(planning && it.kind === "text") && onlyWords(was, it)) return was;
    same = false;
    return it;
  });
  return same ? before! : out;
}

/**
  The session's newest turn (`turns`, its count), for the turn whose items these are and nothing for any other. The count goes up with
  every message sent, so a turn told it whichever it is would be drawn again each time, all of a long session at once.
*/
export const latestIn = (items: readonly Item[], turns: number | undefined): number | undefined => (turns !== undefined && items.some((x) => x.turn === turns) ? turns : undefined);

/** A streaming item's words as the timeline has them now (`list`), since the turn's shape may keep an older object of it. */
export function liveText(list: readonly Item[] | undefined, it: Words): string {
  if (!list) return it.text;
  // The item that streams is nearly always the last one.
  for (let i = list.length - 1; i >= 0; i--) {
    const x = list[i];
    if (x.id === it.id) return x.kind === "text" || x.kind === "reasoning" ? x.text : it.text;
  }
  return it.text;
}

/**
  The turn's items with each thought still coming as the timeline has it now, for the live line's thinking words. A reply's
  words aren't the live line's, so while only they stream this gives the same array back (`before`, what it gave for these
  `items` last time) and the live line reads nothing again.
*/
export function liveThoughts(list: readonly Item[] | undefined, items: Item[], before?: Item[]): Item[] {
  if (!list) return items;
  let out: Item[] | undefined;
  for (const [i, it] of items.entries()) {
    if (it.kind !== "reasoning" || !it.streaming) continue;
    const text = liveText(list, it);
    if (text === it.text) continue;
    const was = before?.[i];
    out ??= items.slice();
    out[i] = was && was.id === it.id && was.kind === "reasoning" && was.text === text ? was : { ...it, text };
  }
  if (!out) return items;
  return before && before.length === out.length && out.every((x, i) => x === before[i]) ? before : out;
}
