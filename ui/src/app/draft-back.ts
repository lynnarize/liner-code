/*
  What becomes of a draft when its message box has gone before the send was over: you pressed Enter and opened another chat while
  the prompt check read, the files were read or the session was still being made. That box can't empty itself then, nor put its own
  words back, so both are done to the draft it left behind, or in the box that is on screen for that draft again (Composer.tsx).
  No React and no storage here, so plain Node can test it (engine/test/draft-back.test.ts).
*/

/** Where a draft is now: the box on screen for it, else what is kept of it. */
export type DraftPlace<F> = { words: () => string; files: () => readonly F[]; set: (words: string, files: F[]) => void };
/** What a send took with it. `kept`: its words as a draft keeps them, which is without a key that was in them. */
export type Sent<F> = { text: string; kept: string; files: readonly F[] };

/**
  The message is on its way: its words and files leave the draft, and `after` stands there instead (the draft that a queued message
  being edited had pushed aside). Words changed since stay as they are. Says whether the words left.
*/
export function wentOut<F>(at: DraftPlace<F>, sent: Sent<F>, after = ""): boolean {
  const was = at.words();
  const left = was === sent.text || was === sent.kept;
  at.set(
    left ? after : was,
    at.files().filter((f) => !sent.files.includes(f)),
  );
  return left;
}

/** The message didn't go: its files come back, and its words if they had left, after anything written there since. At most `most` files. */
export function cameBack<F>(at: DraftPlace<F>, sent: Sent<F>, left: boolean, most: number) {
  const was = at.words();
  const files = at.files();
  at.set(!left || !sent.text.trim() ? was : was.trim() ? `${was.trimEnd()}\n\n${sent.text}` : sent.text, [...files, ...sent.files.filter((f) => !files.includes(f))].slice(0, most));
}
