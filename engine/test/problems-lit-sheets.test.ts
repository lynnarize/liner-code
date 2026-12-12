/*
  Liner Security's Problems page in the lit sheets' shape (2026-12-12): the list and the open problem are drawn with the
  parts the Inbox and the pull request Overview share (PrOver.tsx OverHead, OverFacts, OverCard; pr-over.css), the open
  problem says each fact once, and every action the page had is still on it. Read from the source as written (precedent:
  problem-panel.test.ts). Run with `node --test engine/test/problems-lit-sheets.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => app(file).replace(/\/\*[\s\S]*?\*\//g, "");
/** One region of a file, from its marker to the next marker (or the end of the file). */
const span = (src: string, from: string, to?: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  if (to === undefined) return src.slice(a);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};
const panel = () => span(app("security/FindingPanel.tsx"), "export function FindingPanel(");
const page = () => app("security/Findings.tsx");

test("An open problem shows its severity, status, who found it and when as facts, and Sure only when the double-check wasn't sure", () => {
  const p = panel();
  const facts = span(p, "const facts:", "];");
  assert.deepEqual([...facts.matchAll(/name: "([^"]+)"/g)].map((m) => m[1]), ["Severity", "Status", "Found by", "Found", "Sure"]);
  assert.match(facts, /\.\.\.\(f\.look\.state === "unconfirmed" \? \[\{ name: "Sure", word: "Not sure" \}\] : \[\]\)/, "Sure shows when the double-check held, or is missing when it wasn't sure");
  assert.match(facts, /chips: <SevChip severity=\{f\.severity\} \/>/, "Severity is not the chip in its own colour");
  assert.match(p, /<OverFacts facts=\{facts\} \/>/, "the facts are not the Overview's facts row");
  // The chip carries its colour as a thin tone, never a filled slab.
  const chip = sheet("security/findings.css").match(/span\.lc-chip\.lf-sevchip,\s*span\.lc-chip\.lf-sevchip:hover \{([^}]*)\}/)?.[1] ?? "";
  assert.match(chip, /background: color-mix\(in oklab, var\(--lf-sv\) 8%, var\(--l-wash\)\);/, "the severity chip is not a thin tone of its colour");
});

test("An open problem says nothing twice: no lone severity tag or double-check chip in its head, no found-by line, and its double-check fold doesn't repeat Not sure", () => {
  const p = panel();
  const head = span(p, "<PaneHead", "/>\n\n      <PaneBody");
  assert.doesNotMatch(head, /SevMark|LookChip|ProblemChip/, "the head still carries a tag the facts say");
  assert.doesNotMatch(p, /found by the quick checks|imported from GitHub|className="lf-x-meta"/, "the found-by line is still drawn beside the facts");
  assert.doesNotMatch(p, /`Not sure: \$\{lookBy\} couldn't confirm it`/, "the double-check's fold still says Not sure, which the Sure fact says");
  assert.match(p, /Fix it makes this change for you in a separate copy\./, "How to fix it still names the tool its head names");
  // The list's facts say neither the counts by state (the switch's) nor by severity (the cards' heads).
  const facts = span(page(), "function pageFacts(", "\n}\n");
  assert.deepEqual([...facts.matchAll(/name: "([^"]+)"/g)].map((m) => m[1]), ["Worst open", "Double-checked", "Found by", "Last found"]);
});

test("The Problems page and its open problem draw with the Overview's and the Inbox's shared parts, not looks of their own", () => {
  const f = page();
  const p = panel();
  for (const src of [f, app("security/FindingPanel.tsx")]) assert.match(src, /import "\.\.\/pr-over\.css";/, "the Overview's sheet is not loaded");
  assert.match(f, /import \{ OverCard, OverFacts, type OverFact \} from "\.\.\/PrOver";/);
  assert.match(f, /<OverCard key=\{g\.sev\} label=\{`\$\{SEVERITY_LABEL\[g\.sev\]\}, \$\{g\.items\.length\}`\} className="lf-card lf-grp" mark=\{<SevSquare severity=\{g\.sev\} \/>\} title=\{SEVERITY_LABEL\[g\.sev\]\} meta=\{g\.items\.length\}>/, "a severity group is not a card with its mark, word and count in its head");
  assert.match(f, /<Segmented\s+size="sm"\s+aria-label="Problems by how they stand"/, "the tabs are not the round switch the Inbox has");
  assert.match(f, /<label className="lc-wl-field lf-search">/, "the find field is not the Inbox's");
  assert.match(f, /<h1 className="lc-pov-title">\{title\}<\/h1>/, "the page's title is not the Overview's");
  for (const card of ['label="Where in the code"', 'label="How to fix it"', 'label="Who can do it and what they get"', 'label="More about it"']) assert.match(p, new RegExp(`<OverCard\\s+${card}`), `${card} is not an Overview card`);
  // No dotted, dashed or tinted slab is left in the page's sheet.
  const css = sheet("security/findings.css");
  for (const gone of [".lf-x-leadbox", ".lf-sevh", ".lf-sevh-ln", ".lf-x-meta", ".lf-chip", ".lf-dot"]) assert.doesNotMatch(css, new RegExp(`${gone.replace(/[.-]/g, (c) => `\\${c}`)}[\\s{,:]`), `${gone} is still styled`);
  assert.doesNotMatch(css, /dashed|dotted|radial-gradient/, "the page draws a dotted, dashed or halftone device");
});

test("Every action on Problems is still there: tabs, Fixing, find, Filter and its saves, the project pick, picking several, Fix it, Not a problem, Ask about it, Reopen and the folds", () => {
  const f = page();
  for (const word of ["Where from", "How bad", "Double-check", "Order", "Save this list", "As a report file (.sarif)", "As Markdown", "Show them all", "Reopen them", "Let go of them", "All projects", "Find a problem", "Start a scan"]) assert.ok(f.includes(word), `Problems lost ${word}`);
  assert.match(f, /<PaneCheck checked=\{pickedIds\.has\(f\.id\)\} label=\{`Pick \$\{f\.title\}`\}/, "a row can't be picked");
  assert.match(f, /if \(e\.metaKey \|\| e\.ctrlKey\) return pickRow\(f\.id, !pickedIds\.has\(f\.id\)\);/, "⌘-click no longer picks a row");
  assert.match(f, /onKeyDown=\{onListKey\}/, "↑ and ↓ no longer move through the list");
  const p = app("security/FindingPanel.tsx");
  for (const word of ["Fix it", "Ask about it", "Not a problem", "Double-check it", "How to see it yourself", "History and notes", "Not checked yet", "What can happen", "Who can do it", "What they get", "Where in the code", "How to fix it", "Open in your editor", "Start the fix"]) assert.ok(p.includes(word), `the open problem lost ${word}`);
  assert.match(panel(), /onPrev=\{onPrev\}|disabled=\{!onPrev\} onClick=\{onPrev\}/, "the problem before can't be reached");
  assert.match(panel(), /disabled=\{!onNext\} onClick=\{onNext\}/, "the next problem can't be reached");
  assert.match(panel(), /<button type="button" className="lf-x-file l-focus" title="Open in your editor" onClick=\{openWhere\}>/, "where it is under the title no longer opens the file");
});

test("With a problem open the list keeps its cards and folds its facts away, and the facts wrap in a narrow panel rather than clip", () => {
  const css = sheet("security/findings.css");
  assert.match(css, /\.lf\[data-panel\] \.lf-facts \{\s*display: none;/, "the list's facts still show beside an open problem");
  assert.match(sheet("pr-over.css"), /\.lc-pov-facts \{[^}]*flex-wrap: wrap;/, "the facts row no longer wraps");
});
