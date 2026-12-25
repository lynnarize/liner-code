/*
  What Restore defaults puts back that the engine doesn't keep: this window's Sounds and Enter while an agent works, the look, and the app icon the shell
  wears. Each is a value to read, a way to set it and what it is untouched. No React here, so plain Node can test it.
*/

/** Puts one back unless it is there already. Gives the way to undo it, or nothing when it didn't move. */
export type Part = () => Promise<(() => void) | undefined>;
/** `first`: what it is untouched, or that worked out of what it is now (the look keeps what a person made). */
export const part =
  <T>(k: { now: () => T | Promise<T>; set: (value: T) => void; first: (now: T) => T }): Part =>
  async () => {
    const was = await k.now();
    const first = k.first(was);
    if (JSON.stringify(first) === JSON.stringify(was)) return undefined;
    k.set(first);
    return () => k.set(was);
  };

/** Puts them all back, and gives the way to undo it: only those it moved, each to what it was. */
export async function windowBack(parts: readonly Part[]): Promise<() => void> {
  const undo: ((() => void) | undefined)[] = [];
  for (const one of parts) undo.push(await one());
  return () => undo.forEach((f) => f?.());
}
