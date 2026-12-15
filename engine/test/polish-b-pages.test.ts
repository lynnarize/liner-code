/*
  Board 2, "Shell and Home" (Phase B of the 2026-12-04 polish build), its pages: one page header on Home, The Wall, Pull
  requests, Issues, Add-ons and a session; one empty state on The Wall, Add-ons, the lists, the sidebar and ⌘K; one chip
  for Home's pickers, the list filters and The Wall's tabs; Home's branch as a quiet caption; the whale's corner caption
  held still at 11 with no label pointing at the whale; and the area's smaller lines (one list heading, one badge, no
  inverted ink button). Read from the stylesheets and the pages' source as written, and what an empty list says from its
  logic itself. Run with `node --test engine/test/polish-b-pages.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { listEmptyWords } from "../../ui/src/app/worklists-logic.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^()]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string, property: string) => {
  const found = blocks(css, selector).map((b) => value(b, property)).filter((v) => v !== undefined);
  return found[found.length - 1];
};
// The source between two markers: a component's body, a block of JSX.
const span = (text: string, from: string, to: string) => {
  const at = text.indexOf(from);
  assert.ok(at >= 0, `${from} is missing`);
  return text.slice(at, text.indexOf(to, at + from.length));
};

test("The header title is one style in every face: 13 at 500 in the ink, the session's title and its project crumb at 13 too", () => {
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-title", "font-size"), "var(--lc-t-ui)");
  assert.equal(one(css, ".lc-title", "font-weight"), "500");
  assert.equal(one(css, ".lc-title", "letter-spacing"), "0");
  // The title menu's own 13.5 is gone: it takes the one rule.
  assert.equal(one(css, ".lc-tt .lc-title", "font-size"), undefined);
  assert.equal(one(css, ".lc-crumb", "font-size"), "var(--lc-t-ui)");
  assert.equal(one(css, ".lc-crumb", "color"), "var(--l-ink-3)");
  // Renaming in place writes at the title's size, not at a 15/600 of its own.
  assert.equal(one(css, ".lc-title-edit", "font-size"), "var(--lc-t-ui)");
  assert.equal(one(css, ".lc-title-edit", "font-weight"), "500");
  assert.equal(blocks(sheet("wall.css"), ".lc-wall .lc-top .lc-title").length, 0, "The Wall still sizes its title on its own");
});

test("Home, The Wall, Inbox and Add-ons each start with the one page header", () => {
  // Home's header title is plain words (polish-b-review-ui.test.ts): the question over the box is its one h1.
  assert.match(src("Home.tsx"), /<PageHead plain title="New chat"/);
  assert.doesNotMatch(src("Home.tsx"), /lc-home-crumb/);
  assert.match(src("Wall.tsx"), /<PageHead[\s\S]{0,200}The Wall/);
  assert.doesNotMatch(src("Wall.tsx"), /className="lc-title"/);
  // Inbox (Pull requests and Issues in one since 2026-12-11) draws the page header's own row, its kinds and filters in it.
  assert.match(src("Inbox.tsx"), /<header className="lc-top lc-phead lc-ibx-head" data-drag>[\s\S]{0,200}<h1 className="lc-phead-t">Inbox<\/h1>/);
  assert.doesNotMatch(sheet("worklists.css"), /\.lc-wl-title|\.lc-wl-count/);
  assert.match(src("AddonsPage.tsx"), /<PageHead title="Add-ons"/);
});

test("Add-ons has a top row with its actions in it at 28, and no 24px title or subtitle in the page", () => {
  const page = src("AddonsPage.tsx");
  const head = span(page, '<PageHead title="Add-ons"', "</PageHead>");
  // Look again at the row's 28, and Add one as the page's one main button in the action colour.
  assert.match(head, /<LookAgain size="md"/);
  assert.match(head, /data-kind="accent" onClick=\{\(\) => setAdding\("source"\)\}/);
  assert.match(head, /triggerAttrs=\{\{ "data-kind": "accent" \}\}/);
  // What it counts shows only when something is added.
  assert.match(head, /count=\{shown\.length \? `\$\{shown\.length\} added` : undefined\}/);
  assert.doesNotMatch(page, /lc-ao-head|lc-ao-acts|Turn on and set up what you've added/);
  const css = sheet("addons-page.css");
  assert.equal(blocks(css, ".lc-ao-head h1").length, 0, "the in-page 24px title is still drawn");
  // LookAgain gives a 28 button when asked, its small 24 everywhere else.
  const look = span(src("ui.tsx"), "export function LookAgain", "\n}\n");
  assert.match(look, /size = "sm"/);
  assert.match(look, /data-size=\{size === "sm" \? "sm" : undefined\}/);
});

test("The Wall says it is empty with the one empty state, its icon at 16, and Add-ons with its first cover", () => {
  const wall = src("Wall.tsx");
  assert.doesNotMatch(wall, /<PaneNote/);
  assert.match(wall, /<Empty icon=\{<I\.wall size=\{16\} \/>\} title="Nothing on the Wall yet" line="Sessions come here/);
  // An empty column says one quiet line (wall-board.ts COLUMNS), not the empty state: the board around it says the rest.
  assert.match(src("wall-board.ts"), /\{ kind: "working", name: "Working", none: "Nothing is working\." \}/);
  assert.match(wall, /<p className="lc-wall-none">\{c\.none\}<\/p>/);
  assert.doesNotMatch(wall, /Show them all/, "an empty column still offers the way back to a filter that is gone");
  const addons = src("AddonsPage.tsx");
  assert.doesNotMatch(addons, /<PaneNote/);
  // Nothing added (the magazine build, 2026-12-06): the cover says what an add-on is, with Make one with an agent, and no shelf heading over nothing.
  assert.match(addons, /\{cover \? \(\s*<CoverStory [^\n]*\/>\s*\) : \(\s*<FirstCover onMake=\{onMake\} /);
  assert.match(addons, /data-kind="accent" onClick=\{onMake\}>\s*<I\.mark size=\{14\} \/>\s*Make one with an agent/);
  assert.match(addons, /\{\(shown\.length > 0 \|\| removed\.length > 0\) && \(\s*<section className="lc-ao-sec" aria-labelledby="lc-ao-shelf">/);
});

test("A list hidden by a search says so at the list's left with no icon, how many it hides, and Clear the search", () => {
  const part = span(src("worklists-parts.tsx"), "export function ListEmpty", "\n}\n");
  assert.match(part, /<Empty align="left" title=\{title\} line=\{line\} action=\{onClear \? \{ label: "Clear the search", onClick: onClear \} : undefined\} \/>/);
  assert.doesNotMatch(part, /icon=/);
  for (const page of ["Inbox.tsx"]) {
    const text = src(page);
    assert.match(text, /<ListEmpty \{\.\.\.listEmptyWords\(\{/, `${page} doesn't use the one empty state`);
    assert.match(text, /onClear=\{q\.trim\(\) \? clear : undefined\}/);
    assert.doesNotMatch(text, /No (issue|pull request) matches that\./);
  }
  assert.deepEqual(listEmptyWords({ noun: "issue", query: " zzzqqq ", total: 6, state: "open", from: "x" }), { title: "No issue matches “zzzqqq”", line: "All 6 open issues are hidden by this search." });
  assert.deepEqual(listEmptyWords({ noun: "pull request", query: "zz", total: 1, state: "merged", from: "x" }), { title: "No pull request matches “zz”", line: "The one merged pull request is hidden by this search." });
  assert.deepEqual(listEmptyWords({ noun: "issue", query: "zz", total: 3, state: "all", from: "x" }).line, "All 3 issues are hidden by this search.");
  assert.equal(listEmptyWords({ noun: "issue", query: "zz", total: 0, state: "open", from: "x" }).line, undefined);
  // No search: none in this state, in this project, or in your projects at all with where they'd come from.
  assert.deepEqual(listEmptyWords({ noun: "pull request", query: "", total: 0, state: "closed", project: true, from: "x" }), { title: "No closed pull requests in this project" });
  assert.deepEqual(listEmptyWords({ noun: "pull request", query: "", total: 0, state: "open", unread: true, from: "x" }), { title: "No open pull requests" });
  assert.deepEqual(listEmptyWords({ noun: "issue", query: "", total: 0, state: "open", from: "GitHub's show here." }), { title: "No issues in your projects", line: "GitHub's show here." });
  const css = sheet("worklists.css");
  assert.equal(one(css, ".lc-wl-empty", "padding"), "12px 24px");
});

test("The sidebar's empty lists and ⌘K with nothing found take the one empty state at the left", () => {
  const side = src("Sidebar.tsx");
  assert.match(side, /const none = \(icon: ReactNode, what: string, how: string, next\?: \{ label: string; onClick: \(\) => void \}\) => <Empty className="lc-sb-none" align="left" icon=\{icon\} title=\{what\} line=\{how\} action=\{next\} \/>;/);
  const css = sheet("app.css");
  assert.equal(blocks(css, ".lc-sb-none > span").length, 0, "the sidebar's own 12.5 line is still drawn");
  assert.equal(one(css, ".lc-empty.lc-sb-none[data-align]", "margin"), "12px 0 0");
  // ⌘K is Liner's palette: overridden from the app's sheet, a step more specific than its own centred grey line.
  assert.equal(one(css, ".l-root .l-cmd__empty", "text-align"), "left");
  assert.equal(one(css, ".l-root .l-cmd__empty", "font-size"), "var(--lc-t-ui)");
  assert.equal(one(css, ".l-root .l-cmd__empty", "font-weight"), "500");
  assert.equal(one(css, ".l-root .l-cmd__empty", "color"), "var(--l-ink)");
});

test("Home's pickers, the list filters and The Wall's project filter are the one 28 chip, with no fill or ring of their own", () => {
  const home = src("Home.tsx");
  assert.equal((home.match(/triggerClass="lc-chip lc-home-chip"/g) ?? []).length, 3, "a Home picker isn't the one chip");
  assert.match(home, /<span className="lc-chip lc-home-chip" data-still/);
  const app = sheet("app.css");
  // Home's own rule for its chips holds layout only: no height, size or fill of its own against the chip's.
  for (const b of blocks(app, ".lc-chip.lc-home-chip")) for (const p of ["height", "font-size", "background", "padding"]) assert.equal(value(b, p), undefined, `Home's chip sets its own ${p}`);
  assert.equal(blocks(app, ".lc-home-chip").length, 0, "Home's 26 chip is still drawn");
  assert.equal(blocks(app, ".lc-home-name").length, 0);
  assert.match(span(src("worklists-parts.tsx"), "export function ChoiceChip", "\n}\n"), /triggerClass="lc-chip lc-wl-chip" trigger=\{<ChipFace caret>/);
  const wl = sheet("worklists.css");
  for (const b of blocks(wl, ".lc-chip.lc-wl-chip")) for (const p of ["height", "font-size", "background", "box-shadow"]) assert.equal(value(b, p), undefined, `the list filter sets its own ${p}`);
  assert.equal(blocks(wl, ".lc-wl-chip").length, 0, "the 30 filter with its wash and ring is still drawn");
  // The toolbar's field and icon buttons stand at the chips' 28.
  assert.equal(one(wl, ".lc-wl-field", "height"), "28px");
  assert.equal(one(wl, ".lc-wl-ib", "height"), "28px");
  assert.match(src("Wall.tsx"), /<Pop menu align="end" label=\{`Show: \$\{named \?\? "All projects"\}\. Change it`\} width=\{240\} triggerClass="lc-chip lc-wall-proj" trigger=\{<ChipFace caret>\{named \?\? "All projects"\}<\/ChipFace>\}>/);
  assert.equal(blocks(sheet("wall.css"), ".lc-wall-tab").length, 0, "The Wall's 12.5 tab is still drawn");
  assert.equal(blocks(sheet("wall.css"), ".lc-wall-proj").length, 0, "The Wall's project filter draws a chip of its own");
});

test("Home's branch is a quiet caption after the place chip, not a chip that does nothing", () => {
  const home = src("Home.tsx");
  const row = span(home, '<div className="lc-home-top">', "</div>");
  // Right after the place it describes, with no gap pushing it to the row's far end.
  assert.match(row, /<WhereChip [^\n]*\/>\s*<BranchChip /);
  assert.doesNotMatch(row, /lc-grow/);
  const chip = span(home, "function BranchChip", "\n}\n");
  assert.match(chip, /<span className="lc-home-on" title=/);
  assert.match(chip, /\{comparing \? "from" : "on"\} \{branch \?\? "HEAD"\}/);
  assert.doesNotMatch(chip, /directly<|lc-home-direct|lc-home-branch|align="end"/);
  const css = sheet("app.css");
  assert.equal(one(css, ".lc-home-on", "font-size"), "var(--lc-t-meta)");
  assert.equal(one(css, ".lc-home-on", "color"), "var(--l-ink-4)");
  assert.equal(one(css, ".lc-home-on", "padding"), undefined);
  assert.equal(blocks(css, ".lc-home-direct").length, 0);
});

test("The whale keeps a still corner caption at 11px, and no label or leader line points at it", () => {
  const sea = src("Sea.tsx");
  assert.doesNotMatch(sea, /SPECIMEN/);
  assert.doesNotMatch(sea, /9px \$\{mono\}|10px \$\{mono\}/);
  assert.match(sea, /ctx\.font = `11px \$\{mono\}`;/);
  // The reading is taken once as the whale comes into sight and held for its pass; while it's gone the line is still too.
  assert.match(sea, /if \(!marks\.seen\) reading = "";\s*else if \(!reading\) reading = seaReading\(/);
  assert.match(sea, /ctx\.fillText\(reading \|\| SEA_LISTENING, W - 16, 66\);/);
  assert.doesNotMatch(sea, /LISTENING\$\{/, "the listening dots still count up every frame");
  assert.match(sea, /export const seaReading = \(depth: number, heading: number, knots: number\) => `DEPTH \$\{Math\.round\(depth\)\} M/);
});

test("Lists take the one heading and the one badge: 12/500 in the third ink, a filled tag for a state and for a label", () => {
  const wl = sheet("worklists.css");
  assert.equal(one(wl, ".lc-wl-group", "font-size"), "var(--lc-t-meta)");
  assert.equal(one(wl, ".lc-wl-group", "font-weight"), "500");
  assert.equal(one(wl, ".lc-wl-group", "color"), "var(--l-ink-3)");
  assert.equal(one(wl, ".lc-wl-lbl", "box-shadow"), undefined, "a label still wears a ring");
  assert.match(one(wl, ".lc-wl-lbl", "background") ?? "", /var\(--lbl/);
  assert.equal(one(wl, ".lc-wl-lbl", "border-radius"), "var(--lc-r-tag)");
  assert.equal(one(wl, ".lc-wl-tag", "height"), "18px");
  assert.equal(one(wl, ".lc-wl-tag", "font-weight"), "500");
  assert.match(src("worklists-logic.ts"), /if \(p\.state === "draft"\) out\.push\(\{ text: "Draft", tone: "muted" \}\);/);
  // Add-ons is a magazine since 2026-12-06, not a list: its sections take a magazine's heads, and the old list's are gone.
  const ao = sheet("addons-page.css");
  assert.equal(one(ao, ".lc-ao-sh h2", "font-size"), "20px");
  assert.equal(blocks(ao, ".lc-ao-list .lc-ao-h").length, 0, "the old list heading is still drawn");
});

test("No page of board 2 draws the inverted ink button: its one main action is the action colour", () => {
  for (const file of ["Home.tsx", "Wall.tsx", "Inbox.tsx", "worklists-parts.tsx", "AddonsPage.tsx"]) {
    assert.doesNotMatch(src(file), /data-kind="(ink|primary|outline)"|"data-kind": "primary"/, `${file} still draws an ink button`);
  }
  assert.match(src("Wall.tsx"), /data-kind="accent" data-size="sm" disabled=\{busy\}/);
});
