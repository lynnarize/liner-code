/*
  What of a turn's steps is open, by the turn's part (Timeline.tsx): a working turn's own row and the folded line that takes its
  place as the turn ends are two parts of the page, and each kept this for itself, so steps you had opened to watch snapped shut the
  moment the turn ended and the answer jumped up under your eyes. Kept while the session's chat is on the page, not past it.
*/

/** The list open or not, the steps open in it, how far it is scrolled, and whether it follows its end; then the agents it sent, open or not, and which of them are. */
export type StepsKept = { open: boolean; opened: string[]; top: number; stuck: boolean; agents: boolean; peeked: string[] };

const kept = new Map<string, Map<string, StepsKept>>();

/** The record of one part of a turn, made as it is first asked for. */
export function keptSteps(threadId: string, part: string): StepsKept {
  const parts = kept.get(threadId) ?? new Map<string, StepsKept>();
  kept.set(threadId, parts);
  const was = parts.get(part) ?? { open: false, opened: [], top: 0, stuck: true, agents: false, peeked: [] };
  parts.set(part, was);
  return was;
}

/** How many timelines on the page show each session's turns: a scan's chat has two, what it did and what came after. */
const held = new Map<string, number>();

/** A timeline of the session is on the page until what this returns is called; with the last one gone, its turns open folded again. */
export function holdSteps(threadId: string): () => void {
  held.set(threadId, (held.get(threadId) ?? 0) + 1);
  return () => {
    const left = held.get(threadId)! - 1;
    if (left > 0) return void held.set(threadId, left);
    held.delete(threadId);
    kept.delete(threadId);
  };
}
