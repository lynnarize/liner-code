/*
  What the recognizer says, as words in the message box. It settles words as it goes (a commit) and says what it makes of the rest so
  far (a partial), which the next one replaces. The words stand where the caret was when you began, with a space on each side where
  one is missing. No imports, so plain Node can test it (engine/test/voice-box.test.ts).
*/
/** `join`: written against the word before it, as Chinese, Japanese and Khmer are. */
export type Word = { text: string; join?: boolean };
export type HeardEvent = { type: "commit" | "replace"; words: Word[] } | { type: "partial"; open: Word[]; tail: Word[] } | { type: "eou" };
/** `sure` won't change any more; `open` hardly does; `tail` is the newest, still a guess. */
export type Heard = { sure: Word[]; open: Word[]; tail: Word[] };
export const NOTHING: Heard = { sure: [], open: [], tail: [] };

export function hear(h: Heard, events: HeardEvent[]): Heard {
  for (const e of events) {
    if (e.type === "commit") h = { sure: [...h.sure, ...e.words], open: [], tail: [] };
    else if (e.type === "replace") h = { sure: e.words, open: [], tail: [] };
    else if (e.type === "partial") h = { ...h, open: e.open, tail: e.tail };
  }
  return h;
}

/** Words as they are written: a space before each, but for one that joins the last and at either side of a new line. */
export const written = (words: Word[]) =>
  words.reduce((s, w) => (!w.text ? s : !s || w.join || /\s$/.test(s) || /^\s/.test(w.text) ? s + w.text : `${s} ${w.text}`), "");

/** The draft with what was heard in it, `at` being where the caret (or what was selected) stood in `draft`. `from` and `to`: the newest words, `end`: where the caret goes. */
export function placed(draft: string, at: { from: number; to: number }, h: Heard) {
  const all = written([...h.sure, ...h.open, ...h.tail]);
  if (!all) return { text: draft, from: at.to, to: at.to, end: at.to };
  const before = draft.slice(0, at.from);
  const after = draft.slice(at.to);
  const lead = before && !/\s$/.test(before) ? " " : "";
  const end = before.length + lead.length + all.length;
  return { text: before + lead + all + (after && !/^\s/.test(after) ? " " : "") + after, from: end - (h.tail.length ? all.length - written([...h.sure, ...h.open]).length : 0), to: end, end };
}

/**
  How loud each 40 ms of sound is, from 0 (the room itself, a fan included) to 1 (speaking up), as the bars show it. The room is the
  quietest it has been, forgotten slowly: half a decibel a second.
*/
export function meter() {
  let room = -45;
  return (sound: ArrayLike<number>) => {
    let sum = 0;
    for (let i = 0; i < sound.length; i++) sum += sound[i] * sound[i];
    const db = 10 * Math.log10(sum / (sound.length || 1) + 1e-12);
    room = Math.max(-52, Math.min(room + 0.02, db));
    return Math.min(1, Math.max(0, (db - room - 6) / 34));
  };
}
