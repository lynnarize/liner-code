/*
  A call's whole output, for its opened row. Opening a session sends a long output only as far as its shut row reads it
  (thread.load marks it outputCut); the row asks for the whole as it opens, once, and shows the end it came with meanwhile.
  No React and no alias imports here, so plain Node can test it (engine/test/rewind-memory-and-load.test.ts).
*/
import type { Item } from "../../../contracts/src/index.ts";

type Tool = Extract<Item, { kind: "tool" }>;
type Ask = (p: { threadId: string; itemId: string }) => Promise<{ output?: string }>;

/** The wholes asked for, newest last: a finished call's output never changes, so each is asked for once. */
const asked = new Map<string, Promise<string | undefined>>();
const KEPT = 200;

/** A call's whole output, asked of the engine once; a failed ask is asked again the next time. */
export function wholeOutput(threadId: string, itemId: string, ask: Ask): Promise<string | undefined> {
  const key = `${threadId}\n${itemId}`;
  const had = asked.get(key);
  if (had) return had;
  const p = ask({ threadId, itemId }).then(
    (r) => r.output,
    () => void asked.delete(key),
  );
  asked.set(key, p);
  if (asked.size > KEPT) asked.delete(asked.keys().next().value!);
  return p;
}

/** What an opened row prints of a call: the whole once it's here; until then the end it was sent, marked as cut. */
export const printedOf = (t: Tool, whole?: string) => (t.outputCut ? (whole ?? `…\n${t.output ?? ""}`) : (t.output ?? ""));
