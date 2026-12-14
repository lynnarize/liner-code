/*
  A multiple choice's answer as the question card gives it back: its labels joined with ", " (ui question-seed.ts answerOf).
  The drivers whose tools take several choices as a list (opencode-server.ts, acp.ts) turn it back into the separate values.
*/

/**
  The options' values, by label in `value`, and what is left over as your own words. A label may hold ", " too, so the longest
  run of parts that is a label is that label.
*/
export function pickedParts(said: string, value: Map<string, string>): { values: string[]; mine: string } {
  const parts = said.split(", ");
  const values: string[] = [];
  const mine: string[] = [];
  for (let i = 0; i < parts.length; ) {
    let n = parts.length - i;
    while (n > 0 && !value.has(parts.slice(i, i + n).join(", "))) n--;
    if (n > 0) values.push(value.get(parts.slice(i, i + n).join(", "))!), (i += n);
    else mine.push(parts[i++]);
  }
  return { values, mine: mine.join(", ") };
}

/** The same as one list: your own words, if any, as one more. */
export function picked(said: string, value: Map<string, string>): string[] {
  const { values, mine } = pickedParts(said, value);
  return mine ? [...values, mine] : values;
}
