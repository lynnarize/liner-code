/*
  Asks one at a time, for what is looked at every few seconds: a computer that answers slowly, or not at all until its line gives up, would
  otherwise have a new question laid on the last with every tick, and all of them due at once. No React, so plain Node can test it
  (engine/test/one-ask.test.ts).
*/

/**
  `ask` as a tick may call it: let go while the last answer is still due. Called with "after", something changed since that was asked (the line
  came up, a key was saved), so it is asked once more as soon as the answer is in, however often it was called meanwhile.
*/
export function oneAsk(ask: () => Promise<unknown>): (after?: "after") => void {
  let due = false;
  let more = false;
  const go = () => {
    due = true;
    const over = () => {
      due = false;
      if (more) ((more = false), go());
    };
    void ask().then(over, over);
  };
  return (after) => (due ? void (more ||= after === "after") : go());
}
