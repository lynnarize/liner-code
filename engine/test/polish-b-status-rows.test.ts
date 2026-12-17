/*
  Grouped by status, Code's sessions are three lines, as a put-away row (Archive, Snoozed, Settled) is (the owner, 2026-12-05:
  "session by status make it three row. just like in archived", and "adapt it the animation progress"): line one the project's
  tile and name as a put-away row has them (its moving state mark in the tile's place only while it works, the owner's later
  word the same day) and the model's mark in the time's place; line two the title; line three the words a row on the line says (a question, what it does with its plan's steps, a
  problem, Stopped), else where it runs with its icon and its pull request's number. What a card answers in place follows under
  them, the same part the folder view's cards draw. The rows' drawing is read from the source as written (precedent:
  polish-b-rows.test.ts). Run with `node --test engine/test/polish-b-status-rows.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const side = read("Sidebar.tsx");
const list = read("SideList.tsx");
const cards = read("SideCards.tsx");
const css = read("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
/** One region of a file, from its marker to the next marker. */
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};
const block = (selector: string) => {
  const m = css.match(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`));
  assert.ok(m, `no rule for ${selector}`);
  return m[2];
};
const row = span(side, "const SessionRow = memo(", "\n});\n");
const loose = span(row, 'if (shape === "loose") {', "\n    }\n");
const flat = span(list, "if (compact && shape)", "\n    );\n");

test("Grouped by status, a row is the put-away row's three-line part, not a row on the line", () => {
  assert.match(loose, /<SideRow\s+className="lc-sb-row"\s+\{\.\.\.root\}/);
  assert.match(loose, /compact\s+shape="flat"/);
  assert.doesNotMatch(loose, /<LineRow/);
  // The bands still hand their rows to the same row shape.
  assert.match(side, /\{b\.list\.map\(\(t\) => row\(t, place\(t\), "loose"\)\)\}/);
  // The put-away part draws three lines: the place with its end, the title, then the state line with what follows its words.
  assert.ok(flat.indexOf('className="lc-sl-place"') < flat.indexOf('className="lc-sl-title"') && flat.indexOf('className="lc-sl-title"') < flat.indexOf('className="lc-sl-l2"'), "the three lines are out of order");
  assert.match(flat, /\{end && <span className="lc-sl-mark">\{end\}<\/span>\}/);
  assert.match(flat, /\{second\}\s*\{after\}/);
  assert.match(block(".lc-sl-row[data-shape] .lc-sl-pick"), /grid-template-rows: 20px 22px 20px;/);
});

test("Line one is its project's tile and name as a put-away row has them, and who works in it at its end", () => {
  // The put-away row's own place: the tile (the folder icon where the list draws folders) and the project's name.
  assert.match(row, /const place = loose \? \(\s*<>\s*<ProjectTile id=\{whereId \|\| undefined\} name=\{loose\} neutral=\{whereNeutral\} \/>\s*<span className="lc-sl-place-n">\{loose\}<\/span>/);
  // Sidebar B (2026-12-17): the same mark a row under a folder ends with, a bot's face for its work, else the tool's logo in its colours.
  assert.match(loose, /end=\{who\}/);
  assert.match(span(side, "function Who(", "\n}\n"), /<span className="lc-sb-who"[^\n]*role="img" aria-label=\{words\} title=\{words\}>\s*\{bot \? <BotFace face=\{bot\.face\} size=\{14\} \/> : <ColourMark kind=\{mark\} size=\{12\} \/>\}/);
  // No time on it, and its project named where a put-away row names it.
  assert.doesNotMatch(loose, /\bago=/);
  assert.match(block(".lc-sl-place-i"), /width: 16px;/);
  assert.match(block(".lc-sl-place-i"), /height: 16px;/);
});

test("Only while it works does a status row's moving state mark stand in its tile's place; needs you, a problem, Stopped and finished keep the tile", () => {
  // The owner, 2026-12-05: the 3x3 mark only while it runs, every other state said by line three's words.
  assert.match(loose, /place=\{\s*mark === "working" && !appAsk \? \(\s*<>\s*<span className="lc-sl-place-i">\s*<SideMark state=\{mark\} size=\{12\} brand=\{markOf\(on\.ref\)\} label=\{markLabelOf\(t, mark\)\} \/>\s*<\/span>\s*<span className="lc-sl-place-n">\{loose\}<\/span>\s*<\/>\s*\) : \(\s*place\s*\)\s*\}/);
  // The working mark moves: it is never held still here.
  assert.doesNotMatch(span(loose, "place={", "end={"), /still=/);
  // No stop of the folder's line is drawn here any more: no dot, ring or held mark in the tile's place.
  assert.doesNotMatch(loose, /lc-sl-stop|stopMark|data-k=\{stop\}/, "a status row still wears its folder line's stop in the tile's place");
  // Its state line has no mark of its own: its words carry the state.
  assert.match(loose, /mark=\{undefined\}/);
});

test("Line two is the title, in full ink while the row is live and the second ink once it is finished", () => {
  assert.match(loose, /quiet=\{!live\}\s+loud=\{live\}\s+title=\{title\}/);
});

test("Line three says the row's state where it has one, with a working row's steps at its end, else where it runs with its pull request's number", () => {
  assert.match(loose, /sub=\{where \? runs\.name : second\}/);
  assert.match(loose, /lead=\{where \? <PlaceIcon place=\{runs\} \/> : undefined\}/);
  assert.match(loose, /<span className="lc-sl-pr" data-s=\{pr\.num\}[^\n]*>\s*#\{t\.pr\.number\}\s*<\/span>/);
  assert.match(loose, /: steps\s*\}/);
  // What it does now is grey, its moving mark says it works; a question, a problem and the rest keep their colour.
  assert.match(loose, /tone=\{where \|\| \(card && busy && !appAsk\) \? undefined : tone\}/);
  // The words and the steps are the same ones a row on a folder's line shows.
  assert.match(row, /const second = card \? words : where \? undefined : said\.pr && t\.pr \? prLine\(t\.pr\) : said\.text;/);
  assert.match(row, /const steps = card && busy && !appAsk && t\.steps && t\.steps\.total > 0 \? <RowSteps steps=\{t\.steps\} \/> : undefined;/);
});

test("What a card answers in place follows under its three lines, the folder view's own part, and a press beside it opens the session", () => {
  assert.match(loose, /\{card && <CardLive t=\{t\} appAsk=\{appAsk\} working=\{busy\} title=\{t\.title \|\| "New session"\} plan=\{false\} \/>\}\s*<\/SideRow>/);
  assert.match(loose, /onClick=\{\(e\) => !\(e\.target as HTMLElement\)\.closest\("button, input, a, \.lc-sl-pick"\) && pick\.onClick\?\.\(e\)\}/);
  const go = block(".lc-sl-row[data-shape] > .lc-sb-go");
  assert.match(go, /grid-column: 1 \/ -1;/);
  assert.match(go, /grid-row: 2;/);
});

test("A status row keeps the open row's plate, its ···, its fade rule, the keyboard's home and the glide between bands", () => {
  // The plate is drawn under a .lc-sl-row (the put-away rows' and now these).
  assert.match(side, /sc\.querySelector<HTMLElement>\(`\.lc-sl-row\[data-row="\$\{CSS\.escape\(current\)\}"\]`\)/);
  assert.match(loose, /acts=\{renaming \? undefined : acts\}\s+pick=\{pick\}/);
  assert.match(loose, /data-fresh=\{fresh \|\| undefined\}/);
  // The keyboard's way back finds a session's row in either shape, by its root and its pick.
  assert.match(side, /lastRow\.current = t\.classList\.contains\("lc-sb-pick"\) \? \(t\.closest<HTMLElement>\("\.lc-sb-row\[data-row\]"\)\?\.dataset\.row \?\? null\) : null;/);
  assert.match(cards, /querySelectorAll<HTMLElement>\("\.lc-sb-row\[data-row\]"\)/);
  // Rows glide by data-row whatever their shape, and the bands' order holds while the pointer is on the list.
  assert.match(side, /for \(const el of inner\.querySelectorAll<HTMLElement>\("\[data-row\]"\)\) at\.set/);
  assert.match(side, /const flat = useMemo\(\(\) => hold\(flatOrder\(list, now\), \(t\) => t\.id, "rows"\), \[list, now, held\]\);/);
  // The rows are 1px apart, as a put-away list's.
  assert.match(block(".lc-sb-rows[data-band]"), /gap: 0;/);
});

test("By folder, a session stays on its folder's line in two lines", () => {
  assert.match(row, /<LineRow\s+className="lc-sb-row"\s+\{\.\.\.root\}/);
  assert.doesNotMatch(span(row, "    return (\n      <LineRow", "</LineRow>"), /shape === "loose"/);
});
