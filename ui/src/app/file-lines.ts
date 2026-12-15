/*
  An open file in Files, however big: its lines, which of them to draw, and their colours, worked out only for what is drawn.
  Files drew a row for every line of a file up to 2 MB, and coloured up to 20,000 lines in one go, so a big log or JSON froze
  the panel as it opened. Now it draws the rows in view and a few more, and the colours come a block of lines at a time.

  The colours read as Liner's code block reads them (code-block/tokenize.ts), and that tokenizer carries state from line to
  line: a block comment, a template string or a quote with no end on its line goes on over the lines after it. So a block
  can't be coloured on its own from its first line. A pass over the file in idle moments notes, for each block, a line
  before it where nothing is still open, and a block is coloured from there: the same tokens as colouring the whole file.
  Until the pass has reached a block, its lines show uncoloured, never in the wrong colours.
*/
import type { Lang, Token } from "../liner/components/code-block/tokenize.ts";

/** A file's lines: a line ends at \n or \r\n, and the last line break ends the last line rather than starting an empty one. */
export const splitLines = (text?: string) => (text === undefined || text === "" ? [] : text.replace(/\r?\n$/, "").split(/\r?\n/));

/** A row's height unwrapped, as `.lc-code-view` sets it (surfaces.css: a 20px line). */
export const ROW = 20;
/** Rows drawn past each edge of the view, so a quick scroll or a selection's drag meets drawn lines. */
export const OVERSCAN = 40;

export type Span = { first: number; last: number };

/** Which rows of equal height to draw for a view `height` tall scrolled to `top`: from `first` up to but not including `last`. */
export function rowsInView(top: number, height: number, count: number, row = ROW, over = OVERSCAN): Span {
  const first = Math.max(0, Math.min(count, Math.floor(Math.max(0, top) / row) - over));
  const last = Math.max(first, Math.min(count, Math.ceil((Math.max(0, top) + Math.max(0, height)) / row) + over));
  return { first, last };
}

/** Where each row starts, for rows of their own heights: `n + 1` offsets, the last one the height of them all. */
export function offsetsOf(heights: ArrayLike<number>) {
  const out = new Float64Array(heights.length + 1);
  for (let i = 0; i < heights.length; i++) out[i + 1] = out[i] + heights[i];
  return out;
}

/** The row at `y`: the last whose start is at or above it. */
export function rowAt(offsets: Float64Array, y: number) {
  let lo = 0;
  let hi = offsets.length - 2;
  if (hi < 0) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** As rowsInView, for rows of their own heights (wrapped lines). */
export function rowsInViewOf(offsets: Float64Array, top: number, height: number, over = OVERSCAN): Span {
  const count = offsets.length - 1;
  if (count <= 0) return { first: 0, last: 0 };
  const first = Math.max(0, rowAt(offsets, Math.max(0, top)) - over);
  const last = Math.min(count, rowAt(offsets, Math.max(0, top) + Math.max(0, height)) + 1 + over);
  return { first, last: Math.max(first, last) };
}

/** How wide a line is in characters, a tab to the next stop of 8 as `pre` draws it. */
export function widthOf(line: string) {
  if (!line.includes("\t")) return line.length;
  let n = 0;
  for (const ch of line) n += ch === "\t" ? 8 - (n % 8) : 1;
  return n;
}

/** How many rows a wrapped line likely takes in `cols` characters, going on under its `hang`: measured once drawn. */
export function wrappedRows(width: number, cols: number, hang: number) {
  if (cols <= 0 || width <= cols) return 1;
  return 1 + Math.ceil((width - cols) / Math.max(1, cols - hang));
}

/*
  The tokenizer's rules, in its order. code-block/tokenize.ts keeps them to itself and walks a whole text at once, and Files
  needs to stop and start the walk; "a block coloured from its line gives what colouring the whole file gives" in
  engine/test/files-big.test.ts holds these to that file's, so a change there that isn't made here fails.
*/
type Rule = [RegExp, string];
const KW = /\b(?:import|from|export|default|function|return|const|let|var|if|else|for|of|in|while|switch|case|break|continue|new|typeof|type|interface|extends|as|await|async|try|catch|finally|throw|satisfies|keyof|void|null|undefined|true|false|class|this)\b/;
const script: Rule[] = [
  [/\/\*[\s\S]*?\*\//, "comment"],
  [/\/\/[^\n]*/, "comment"],
  [/`(?:\\.|[^`\\])*`/, "string"],
  [/"(?:\\.|[^"\\])*"/, "string"],
  [/'(?:\\.|[^'\\])*'/, "string"],
  [/<\/?[A-Za-z][\w.]*/, "tag"],
  [/\/?>/, "tag"],
  [KW, "keyword"],
  [/\b\d+(?:\.\d+)?\b/, "number"],
  [/\b[A-Z][A-Za-z0-9]*\b/, "type"],
  [/\b[a-z_$][\w$]*(?=\s*\()/, "fn"],
  [/[a-zA-Z-]+(?==)/, "attr"],
];
const RULES: Record<Lang, Rule[]> = {
  tsx: script,
  ts: script,
  js: script,
  css: [
    [/\/\*[\s\S]*?\*\//, "comment"],
    [/"(?:\\.|[^"\\])*"/, "string"],
    [/@[\w-]+/, "keyword"],
    [/--[\w-]+/, "attr"],
    [/[\w-]+(?=\s*:[^:{};]*;)/, "attr"],
    [/#[\da-fA-F]{3,8}\b/, "number"],
    [/-?\d*\.?\d+(?:px|ms|s|%|em|rem|deg|fr|vh|vw)?\b/, "number"],
    [/[.#][\w-]+/, "tag"],
    [/\b[\w-]+(?=\()/, "fn"],
  ],
  json: [
    [/"(?:\\.|[^"\\])*"(?=\s*:)/, "attr"],
    [/"(?:\\.|[^"\\])*"/, "string"],
    [/\b(?:true|false|null)\b/, "keyword"],
    [/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/, "number"],
  ],
  bash: [
    [/#[^\n]*/, "comment"],
    [/"(?:\\.|[^"\\])*"/, "string"],
    [/'[^']*'/, "string"],
    [/(?:^|(?<=\n))\s*[\w./-]+/, "fn"],
    [/\s--?[\w-]+/, "attr"],
    [/\$\w+/, "keyword"],
  ],
  html: [
    [/<!--[\s\S]*?-->/, "comment"],
    [/<\/?[\w-]+/, "tag"],
    [/\/?>/, "tag"],
    [/[\w-]+(?==)/, "attr"],
    [/"(?:\\.|[^"\\])*"/, "string"],
  ],
};
const compiled = Object.fromEntries(Object.entries(RULES).map(([k, rs]) => [k, rs.map(([re, c]) => [new RegExp(re.source, "y"), c] as Rule)])) as Record<Lang, Rule[]>;

/** Lines in a block: coloured together, and remembered together. */
export const BLOCK = 256;
/** Blocks kept coloured: scrolling back over them costs nothing, and a long file's colours don't all stay in memory. */
const KEEP = 48;
/** A line this long draws uncoloured: one line of a minified file would be tens of thousands of parts. */
export const PLAIN_PAST = 20_000;

export type Painter = {
  /** Walks on for about `ms`; true once the whole file has been walked. */
  advance(ms: number, now?: () => number): boolean;
  /** Line `i`'s tokens, or undefined while the walk hasn't reached its block (or for a line too long to colour). */
  line(i: number): Token[] | undefined;
  /** How many lines from the top can be coloured yet: the walk has reached their blocks. */
  reach(): number;
};

/** A file's colours, a block at a time, for `lines` in `lang`. */
export function painter(lines: string[], lang: Lang): Painter {
  const rules = compiled[lang] ?? [];
  const code = lines.join("\n");
  const starts = new Uint32Array(lines.length + 1);
  for (let i = 0; i < lines.length; i++) starts[i + 1] = starts[i] + lines[i].length + 1;
  // For each block, a line at or before its first where the walk stood at the line's start with nothing open: walking on from
  // there is walking the whole file.
  const from: number[] = [0];
  const kept = new Map<number, Token[][]>();
  let pos = 0;
  let at = 0;
  let clean = 0;
  const breaks = (s: string) => {
    let n = 0;
    for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n", i + 1)) n++;
    return n;
  };
  // What matches at `p`, or null: the rule loop of code-block/tokenize.ts.
  const hit = (p: number): [string, string] | null => {
    for (const [re, kind] of rules) {
      re.lastIndex = p;
      const m = re.exec(code);
      if (m && m[0].length) return [m[0], kind];
    }
    return null;
  };

  const advance = (ms: number, now: () => number = () => performance.now()) => {
    const end = now() + ms;
    let n = 0;
    while (pos < code.length) {
      if (++n % 512 === 0 && now() > end) return false;
      const m = hit(pos);
      const was = at;
      if (m) {
        pos += m[0].length;
        at += breaks(m[0]);
      } else if (code.charCodeAt(pos++) === 10) at++;
      if (at === was) continue;
      // A block the walk just entered starts from its own first line if the walk stands at its start, or else from the last
      // clean line before this step, which is above the block: never from a clean line further down.
      while (from.length * BLOCK <= at && from.length * BLOCK < lines.length) from.push(at === from.length * BLOCK && pos === starts[at] ? at : clean);
      if (pos === starts[at]) clean = at;
    }
    while (from.length * BLOCK < lines.length) from.push(clean);
    return true;
  };

  // Lines `start` (where the walk stands clean) to `last`, walked as code-block/tokenize.ts walks them, with what isn't a token
  // put down at each line break: the same tokens, since a run of plain text is split at its line breaks anyway.
  const walk = (start: number, last: number) => {
    const out: Token[][] = [[]];
    let p = starts[start];
    let plain = "";
    const push = (text: string, kind: string) => {
      text.split("\n").forEach((part, i) => {
        if (i > 0) out.push([]);
        if (part) out[out.length - 1].push({ text: part, kind });
      });
    };
    const flush = () => {
      if (plain) push(plain, "");
      plain = "";
    };
    while (p < code.length && start + out.length - 1 <= last) {
      const m = hit(p);
      if (m) {
        flush();
        push(m[0], m[1]);
        p += m[0].length;
      } else {
        const ch = code[p++];
        plain += ch;
        if (ch === "\n") flush();
      }
    }
    flush();
    return out;
  };

  const block = (b: number) => {
    let got = kept.get(b);
    if (got) {
      kept.delete(b);
      kept.set(b, got);
      return got;
    }
    const start = from[b];
    if (start === undefined) return undefined;
    const first = b * BLOCK;
    got = walk(start, Math.min(lines.length, first + BLOCK) - 1).slice(first - start, first - start + BLOCK);
    kept.set(b, got);
    if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
    return got;
  };

  return {
    advance,
    reach: () => Math.min(lines.length, from.length * BLOCK),
    line: (i) => (lines[i] !== undefined && lines[i].length > PLAIN_PAST ? undefined : block(Math.floor(i / BLOCK))?.[i % BLOCK]),
  };
}

/** Where `query` is in `lines`, ignoring case: each match's line and column, the first `cap` of them. */
export function matchesIn(lines: string[], query: string, cap = 50_000) {
  const out: { line: number; col: number }[] = [];
  const q = query.toLowerCase();
  if (!q) return out;
  for (let i = 0; i < lines.length && out.length < cap; i++) {
    const low = lines[i].toLowerCase();
    // A letter that lowers to two ("İ") would move every column after it: such a line is searched as it is, in its case.
    const text = low.length === lines[i].length ? low : lines[i];
    for (let c = text.indexOf(q); c >= 0 && out.length < cap; c = text.indexOf(q, c + q.length)) out.push({ line: i, col: c });
  }
  return out;
}
