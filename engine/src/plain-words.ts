/*
  Words somebody else wrote, made so that what the person reads before they say yes is all there is, and so that they keep to
  their own place in what a model is told. For a bot's skills, memory, bot files and imports.
*/

/**
  Every character that shows as nothing, or turns or hides what is beside it: controls, soft hyphens, joiners, marks of
  direction, blank letters (Hangul fillers, the empty Braille cell), variation selectors and tags.
*/
const UNSEEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffb]|[\u{e0000}-\u{e0fff}]/gu;
/** An emoji whole, with the joiner and the selector it is made of ("a family", "a red heart", a keycap): the one place those two stay. */
const EMOJI = /(?:\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]?(?:\u200d\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]?)*|[0-9#*]\ufe0f\u20e3)/gu;

/** Words with nothing hidden in them. A line or paragraph separator, which shows as a new line, is one. */
export function plainWords(s: string): string {
  const t = s.replace(/[\u2028\u2029]/g, "\n");
  let out = "";
  let at = 0;
  for (const m of t.matchAll(EMOJI)) {
    out += t.slice(at, m.index).replace(UNSEEN, "") + m[0];
    at = m.index + m[0].length;
  }
  return out + t.slice(at).replace(UNSEEN, "");
}

/** The most empty lines left in a row: more only push what follows out of sight. */
const EMPTY = 1;
/** A text of several lines with nothing hidden in it and nothing far below: line ends as one kind, no spaces after a line, no long run of empty lines. */
export function tidyWords(s: string): string {
  const out: string[] = [];
  let empty = 0;
  for (const l of plainWords(s).replace(/\r\n?/g, "\n").split("\n")) {
    const line = l.trimEnd();
    empty = line ? 0 : empty + 1;
    if (empty <= EMPTY) out.push(line);
  }
  return out.join("\n").trim();
}

/**
  A text as it goes inside a part of a model's instructions: its own headings are made smaller than any of Liner Code's, so
  "## How you work" in a skill or a job reads as a line of that skill, never as the next part.
*/
export const nestedWords = (s: string) => s.replace(/^([ \t]{0,3})(#{1,6})(?=[ \t]|$)/gm, (_m, space: string) => `${space}####`).replace(/^([ \t]{0,3})(?==+[ \t]*$)/gm, "$1\\");
