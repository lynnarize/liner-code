/*
  The message a chat was asked to open at (⌘K's messages, Search.tsx), kept until that chat has its timeline and takes it
  (use-spot.ts): it may be on screen already, or load a moment after it opens. No React, so the engine's tests run the rules
  (engine/test/message-spot.test.ts).
*/
export type Spot = { threadId: string; itemId: string; at: number };
let waiting: Spot | null = null;
const listeners = new Set<() => void>();
/** One not taken by now belongs to a chat that never came: it isn't kept for a later visit. */
const KEPT_MS = 30_000;

export function askSpot(threadId: string, itemId: string, now = Date.now()) {
  waiting = { threadId, itemId, at: now };
  for (const l of [...listeners]) l();
}
/** The message a chat still has to go to, if there is one. */
export const spotWaits = (threadId: string, now = Date.now()): Spot | null => (waiting && waiting.threadId === threadId && now - waiting.at < KEPT_MS ? waiting : null);
export const takeSpot = (s: Spot) => void (waiting === s && (waiting = null));
export const onSpot = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));

/**
  Where a message is in the chat as drawn. `exact`: its own block, the only one that may be marked. A message with no block of its
  own (an answer its question's card shows) is at the nearest block of its turn; one that is gone, or whose turn shows nothing, is
  nowhere, and the chat stays as it opened.
*/
export function spotIn(items: readonly { id: string; turn: number }[], itemId: string, drawn: (id: string) => boolean): { id: string; exact: boolean } | null {
  const i = items.findIndex((x) => x.id === itemId);
  if (i < 0) return null;
  if (drawn(itemId)) return { id: itemId, exact: true };
  const turn = items[i].turn;
  for (let n = 1; n < items.length; n++)
    for (const x of [items[i - n], items[i + n]]) if (x && x.turn === turn && drawn(x.id)) return { id: x.id, exact: false };
  return null;
}
