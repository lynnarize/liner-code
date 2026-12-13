/*
  What the foot of the panel's Build tab offers, from its counts alone (BuildTab.tsx BuildFoot draws it). The foot has one
  ink action, the most pressing: send a live frame's held changes, else Build N frames, which writes the ticked frames, the
  ones ahead of their files (only what changed) and the new ones (whole), in one ask. Build must stay in reach while Send
  has the ink, or a frame not built yet, or one ahead of the code, could not be built at all beside a live frame's changes;
  there it is a quiet button before the ink one.
*/

export type FootCounts = {
  /** Live changes held for the code. */
  waiting: number;
  /** Frames ticked in the Build tab (ahead of their files, or not built yet). */
  ticked: number;
  /** Frames that could be built: ahead of their files or not built yet, ticked or not. */
  open: number;
  /** Frames that are screens of the app (not references). */
  screens: number;
};

export type FootButtons = { ink?: "send" | "build"; quietBuild: boolean };

export function footButtons(n: FootCounts): FootButtons {
  if (n.waiting) return { ink: "send", quietBuild: n.open > 0 };
  // Every screen built and in step: nothing to do, so the foot says so in words with no button. With frames to build but
  // none ticked, Build stays, unable to act, so the foot's place for it doesn't come and go with each tick.
  if (n.screens && !n.open) return { quietBuild: false };
  return { ink: "build", quietBuild: false };
}
