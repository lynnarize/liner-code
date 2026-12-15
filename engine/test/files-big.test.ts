/*
  A big file opened in Files (2026-12-14). Files drew one row per line of a file up to 2 MB, and coloured up to 20,000 lines
  in one go on the main thread, so opening a big log or JSON froze the panel; and a file saved with \r\n line ends showed a
  stray \r on every line. Now it draws only the rows in view and some either side, colours them a block at a time from a walk
  over the file in idle moments, and hands Find a search of its own over the file's lines, since the rows off screen aren't
  on the page. The pure parts are imported as they are; the rest is read from the source, as layout-rules.test.ts does. Run
  with `node --test engine/test/files-big.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tokenize, type Lang } from "../../ui/src/liner/components/code-block/tokenize.ts";
import { BLOCK, matchesIn, offsetsOf, painter, PLAIN_PAST, rowsInView, rowsInViewOf, splitLines, wrappedRows } from "../../ui/src/app/file-lines.ts";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

/** Every line's tokens from the painter, the walk run to its end first. */
function painted(lines: string[], lang: Lang) {
  const p = painter(lines, lang);
  while (!p.advance(50));
  return lines.map((_, i) => p.line(i) ?? []);
}

test("A file's lines end at \\n or \\r\\n, and its last line break starts no empty line", () => {
  assert.deepEqual(splitLines("a\r\nb\r\nc\r\n"), ["a", "b", "c"]);
  assert.deepEqual(splitLines("a\nb\r\nc"), ["a", "b", "c"]);
  assert.deepEqual(splitLines("a\n\n"), ["a", ""]);
  assert.deepEqual(splitLines("a\rb"), ["a\rb"], "a lone \\r is not a line end, as the engine and the diff count lines");
  assert.deepEqual(splitLines(""), []);
  assert.deepEqual(splitLines(undefined), []);
  assert.match(read("ui/src/app/code.tsx"), /export const linesOf = splitLines;/, "the lines Files, Review and the diff marks read still keep a \\r");
});

test("Only the rows in view and a margin either side are drawn, for rows of one height and for wrapped rows", () => {
  assert.deepEqual(rowsInView(0, 400, 50_000, 20, 40), { first: 0, last: 60 });
  assert.deepEqual(rowsInView(20_000, 400, 50_000, 20, 40), { first: 960, last: 1060 });
  assert.deepEqual(rowsInView(999_600, 400, 50_000, 20, 40), { first: 49_940, last: 50_000 }, "the last rows are drawn at the foot");
  assert.deepEqual(rowsInView(-30, 400, 10, 20, 40), { first: 0, last: 10 }, "an overscrolled top or a short file draws what there is");
  assert.deepEqual(rowsInView(0, 400, 0, 20, 40), { first: 0, last: 0 });
  // Wrapped: rows of 20, 60 (three rows) and 20.
  const o = offsetsOf([20, 60, 20, 20, 20]);
  assert.deepEqual([...o], [0, 20, 80, 100, 120, 140]);
  assert.deepEqual(rowsInViewOf(o, 30, 10, 0), { first: 1, last: 2 }, "a view inside a tall wrapped line draws that line");
  assert.deepEqual(rowsInViewOf(o, 80, 25, 0), { first: 2, last: 4 });
  assert.deepEqual(rowsInViewOf(o, 0, 1000, 1), { first: 0, last: 5 });
  assert.equal(wrappedRows(10, 80, 0), 1);
  assert.equal(wrappedRows(200, 80, 4), 3, "the rows after the first hang under the line's indent: 80, then 76 and 44");
});

test("A block coloured from its line gives what colouring the whole file gives, a comment or a string open over the block's edge included", () => {
  // Blocks that start inside a block comment, a template string and a quote with no end on its line, in each language that
  // carries one over a line break, and real files of the repo long enough for many blocks.
  const pad = (n: number, s: string) => Array.from({ length: n }, (_, i) => s.replace("#", String(i)));
  const samples: [Lang, string[]][] = [
    ["ts", [...pad(BLOCK - 3, "const a# = f(#); // line #"), "/* a comment", ...pad(BLOCK, " * still the comment #"), " */ const after = `a", ...pad(BLOCK + 7, "template ${#} still"), "` + 1;", 'const q = "open', ...pad(20, "still in the quote #"), '";', "export function last() {}"]],
    ["css", [...pad(BLOCK - 1, ".a# { color: #fff; }"), "/*", ...pad(BLOCK * 2, "inside #"), "*/ .b { margin: 1px; }"]],
    ["html", [...pad(BLOCK + 5, '<div class="x#">#</div>'), "<!--", ...pad(BLOCK, "hidden #"), "-->", "<p>end</p>"]],
    ["bash", [...pad(BLOCK - 1, "echo $HOME # line"), "", "  ls -la", ...pad(BLOCK, 'printf "%s" "#"'), "", "", "  tail"]],
    ["json", ["{", ...pad(BLOCK * 3, '  "k#": [#, true, null, "v#"],'), '  "end": 0', "}"]],
    ["tsx", splitLines(read("ui/src/app/Session.tsx"))],
    ["css", splitLines(read("ui/src/app/surfaces.css"))],
    ["json", splitLines(read("package-lock.json")).slice(0, 6000)],
  ];
  for (const [lang, lines] of samples) {
    const whole = tokenize(lines.join("\n"), lang);
    assert.equal(whole.length, lines.length);
    const got = painted(lines, lang);
    for (let i = 0; i < lines.length; i++) if (lines[i].length <= PLAIN_PAST) assert.deepEqual(got[i], whole[i], `${lang} line ${i + 1} is coloured otherwise than in the whole file`);
  }
});

test("A block the walk hasn't reached draws uncoloured, and one it has reached is coloured on its own without the rest", () => {
  const lines = Array.from({ length: BLOCK * 40 }, (_, i) => (i === 3 ? "/* opened" : i === BLOCK * 20 ? "closed */ const x = 1;" : `const v${i} = ${i};`));
  const p = painter(lines, "ts");
  assert.ok(p.line(0), "the top is coloured at once, before any walk");
  assert.equal(p.line(BLOCK * 30), undefined, "a block below the walk would be coloured wrong without what is open above it");
  // A walk that stops early, by a clock that runs out at once.
  let t = 0;
  assert.equal(p.advance(1, () => (t += 10)), false);
  while (!p.advance(50));
  assert.equal(p.reach(), lines.length);
  const whole = tokenize(lines.join("\n"), "ts");
  assert.deepEqual(p.line(BLOCK * 10), whole[BLOCK * 10], "a line deep in the comment is the comment's colour");
  assert.equal(p.line(BLOCK * 10)?.[0].kind, "comment");
  assert.deepEqual(p.line(BLOCK * 30), whole[BLOCK * 30]);
});

test("Find in a file finds in all its lines, ignoring case, each match by its line and column", () => {
  const lines = Array.from({ length: 30_000 }, (_, i) => (i === 29_000 ? "the Needle and another needle" : `line ${i}`));
  assert.deepEqual(matchesIn(lines, "needle"), [{ line: 29_000, col: 4 }, { line: 29_000, col: 23 }]);
  assert.deepEqual(matchesIn(lines, ""), []);
  assert.equal(matchesIn(lines, "line", 100).length, 100);
});

test("Files draws only the rows in view, colours them as they come within reach, and gives Find a search of its own", () => {
  const files = read("ui/src/app/Files.tsx");
  const code = files.slice(files.indexOf("const Code = memo("), files.indexOf("/** A size in words"));
  assert.doesNotMatch(code, /lines\.map\(/, "every line of the file is a row on the page again");
  assert.match(code, /rowsInViewOf\(o, sc\.scrollTop, sc\.clientHeight\) : rowsInView\(sc\.scrollTop, sc\.clientHeight, n\)/);
  assert.match(code, /for \(let i = first; i < last; i\+\+\) rows\.push\(<Line /);
  assert.match(code, /toks=\{paint\?\.line\(i\)\}/, "rows aren't coloured from the walk's blocks");
  assert.doesNotMatch(files, /tokensOf\(/, "Files colours the whole file at once again");
  assert.match(files, /<FindBar search=\{asSource \? search : undefined\} root=\{asSource \? undefined : scroller\}/, "Find in the source paints only the rows on the page");
  assert.match(files, /hits\.current = matchesIn\(linesRef\.current, query\);/);
});
