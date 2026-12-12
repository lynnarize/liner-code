/*
  How much of a turn's diff Changes draws (Review.tsx), apart from the component so it can be tested. A turn that
  vendored a toolchain sent 60 files of whole new text, tens of thousands of rows drawn and coloured at once, and the
  panel froze on opening and lagged on every scroll after. Now a file draws its lines only near the screen, and a long
  one draws its first lines with the rest behind a button.
*/

/** A file's runs of lines as Changes draws them: lines in a row, or unchanged lines folded to one button. */
type Seg<R> = { kind: "rows"; rows: R[] } | { kind: "fold"; id: number; rows: R[] };

/** The lines a long file draws at first. */
export const FIRST_LINES = 400;
/** A file this many lines over FIRST_LINES draws whole: a button that shows a few more lines saves nothing. */
const SLACK = 100;
/** A line of code and a fold's button, in px (surfaces.css .lc-rv-code, .lc-rv-fold), and the code's padding. */
const LINE = 20;
const FOLD = 24;
const PAD = 8;

/**
  A file's runs cut to about `limit` drawn lines, a fold counting as one, and how many lines the cut leaves out. A file
  barely over the limit stays whole.
*/
export function firstLines<R>(segs: Seg<R>[], limit = FIRST_LINES): { segs: Seg<R>[]; rest: number } {
  const drawn = segs.reduce((n, s) => n + (s.kind === "fold" ? 1 : s.rows.length), 0);
  if (drawn <= limit + SLACK) return { segs, rest: 0 };
  const out: Seg<R>[] = [];
  let left = limit;
  let rest = 0;
  for (const s of segs) {
    if (left <= 0) rest += s.rows.length;
    else if (s.kind === "fold") (out.push(s), left--);
    else if (s.rows.length <= left) (out.push(s), (left -= s.rows.length));
    else {
      out.push({ kind: "rows", rows: s.rows.slice(0, left) });
      rest += s.rows.length - left;
      left = 0;
    }
  }
  return { segs: out, rest };
}

/** The room a file's lines take before they are drawn, so the scrollbar and what's below stay where they will be. */
export function roomOf<R>(segs: Seg<R>[], rest: number) {
  const px = segs.reduce((n, s) => n + (s.kind === "fold" ? FOLD : s.rows.length * LINE), 0);
  return PAD + px + (rest ? FOLD : 0);
}

/**
  What a file does when the list's watcher says it came near or went: draws (`near`), gives its lines up (`far`), or stays
  as it is (`keep`). With Changes behind another tab of the panel (display: none) the watcher says every file went, and
  none has a size: a file then keeps its lines, or each would keep a room of no height and coming back would lose your place.
*/
export const nearStep = (near: boolean, onScreen: boolean): "near" | "far" | "keep" => (near ? "near" : onScreen ? "far" : "keep");
