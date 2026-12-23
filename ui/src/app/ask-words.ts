/*
  The words that answer an agent's ask, the same wherever it is answered: the chat's ask at the composer (Ask.tsx), the
  sidebar's live cards (card-live-logic.ts). "Allow" for any step, a command among them (the redesign, 2026-12-22: the card's own
  head says it is a command), and "Don't allow" to say no. A plan's no stays "Not this": a plan isn't a permission. No React and
  no alias imports, so plain Node can test it (engine/test/polish-sidebar.test.ts).
*/
/** The yes, for a command and for any other step. */
export const YES_WORD = "Allow";

/** The no to a step an agent asked for. */
export const NO_WORD = "Don't allow";

/** The no to a plan. */
export const PLAN_NO_WORD = "Not this";
