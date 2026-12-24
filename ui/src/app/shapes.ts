/*
  A line the engine writes in English in one of a few shapes, round names and titles that are yours, said in the window's language. The
  engine's sentences are mostly found by their own words (lang.ts tr); these have too few of them to be told from what anybody
  writes, so each is known where its field is shown. The words of every shape stand there whole, as any other words of the app do.
*/
export type Shape = readonly [RegExp, (...held: string[]) => string];
/** Says a line by the first shape it is of, and one of none of them as it came. */
export const inShapes = (shapes: readonly Shape[]) => (said: string) => {
  for (const [shape, words] of shapes) {
    const m = shape.exec(said);
    if (m) return words(...m.slice(1).map((x) => x ?? ""));
  }
  return said;
};
