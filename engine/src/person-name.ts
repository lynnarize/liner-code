/*
  The person's name (Settings.name), as it is kept: for the window's own tile and Settings' foot, on this computer only. Nothing else in the
  engine reads it: no agent, bot, computer, server or count is given it (engine/test/person-name.test.ts holds the engine to that).
*/

/** The longest name kept, counted as a text field counts (ui/src/app/settings/General.tsx). */
export const NAME_MAX = 60;

/**
  A name as it is saved: on one line, with nothing in it that can't be seen (a control character, or a mark that turns the text round it), and
  never cut through the middle of a character. Empty is no name.
*/
export function nameIn(said: unknown): string | undefined {
  if (said === undefined || said === null) return undefined;
  if (typeof said !== "string") throw new Error("Your name is text.");
  const plain = said.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/[\p{Cc}\s]+/gu, " ").trim();
  let kept = "";
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(plain)) {
    if (kept.length + segment.length > NAME_MAX) break;
    kept += segment;
  }
  return kept.trim() || undefined;
}
