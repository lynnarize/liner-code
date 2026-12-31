/*
  Board 2, "Shell and Home" (Phase B of the 2026-12-04 polish build), its pages: one page header on Home, the Library, Pull
  requests, Issues, Add-ons and a session; one empty state on the Library, Add-ons, the lists, the sidebar and ⌘K; one chip
  for Home's pickers and the list filters; Home's branch as a quiet caption; the whale's corner caption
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
});

test("Home, the Library, Inbox and Add-ons each start with the one page header", () => {
  // Home's header title is plain words (polish-b-review-ui.test.ts): the question over the box is its one h1.
  // What starts is that title since 2026-12-23, and its picker.
  assert.match(src("Home.tsx"), /<PageHead plain title=\{kindPick\}/);
  assert.doesNotMatch(src("Home.tsx"), /lc-home-crumb/);
  // The Library has the shelf's head (shelf.tsx Shelf): the large title in the page, its top row empty.
  assert.match(src("LibraryPage.tsx"), /<Shelf title="Library"/);
  assert.doesNotMatch(src("LibraryPage.tsx"), /className="lc-title"/);
  // Inbox (Pull requests and Issues in one since 2026-12-11) draws the page header's own row, its kinds and filters in it.
  assert.match(src("Inbox.tsx"), /<header className="lc-top lc-phead lc-ibx-head" data-drag>[\s\S]{0,200}<h1 className="lc-phead-t">Inbox<\/h1>/);
  assert.doesNotMatch(sheet("worklists.css"), /\.lc-wl-title|\.lc-wl-count/);
  // Add-ons takes the Library's head since 2026-12-15 (shelf.tsx Shelf): the large title in the page, its top row empty.
  // It is the Library's second half since 2026-12-23, under the same title.
  assert.match(src("AddonsPage.tsx"), /<Shelf\s+title="Library"/);
});

test("Add-ons has the Library's head: the large title, the search, and Add one at its right at 28, with Look again in its menu", () => {
  const page = src("AddonsPage.tsx");
  const head = span(page, "<Shelf", "<ShelfTabs");
  // Add one as the page's one main button in the action colour, its other ways in the split's menu, Look again among them.
  assert.match(head, /end=\{/);
  assert.match(head, /data-kind="accent" onClick=\{\(\) => setAdding\("source"\)\}/);
  assert.match(head, /triggerAttrs=\{\{ "data-kind": "accent" \}\}/);
  assert.match(head, /<Row title=\{looking \? "Looking" : "Look again"\} [^\n]*onPick=\{\(\) => \(close\(\), refresh\(\)\)\} \/>/);
  assert.doesNotMatch(page, /<PageHead|<LookAgain|lc-ao-head|lc-ao-acts|Turn on and set up what you've added/);
  const css = sheet("addons-page.css");
  assert.equal(blocks(css, ".lc-ao-head h1").length, 0, "the in-page 24px title is still drawn");
  // LookAgain gives a 28 button when asked, its small 24 everywhere else.
  const look = span(src("ui.tsx"), "export function LookAgain", "\n}\n");
  assert.match(look, /size = "sm"/);
  assert.match(look, /data-size=\{size === "sm" \? "sm" : undefined\}/);
});

test("The Library says it is empty in one line with its ideas under it, and Add-ons with its first cover", () => {
  const lib = src("LibraryPage.tsx");
  assert.doesNotMatch(lib, /<PaneNote/);
  assert.match(lib, /<p className="lc-shelf-none lc-lib-lead">\{counting \? "Looking through your sessions for what your agents made\." : NONE_YET\}<\/p>/);
  const addons = src("AddonsPage.tsx");
  assert.doesNotMatch(addons, /<PaneNote/);
  // Nothing added: the Library's two halves, one line under them, then the ideas; no menu of kinds over nothing.
  assert.match(addons, /\{shown\.length > 0 && <ShelfPick label="Which kind of add-on"/);
  assert.match(addons, /\{!shown\.length && !removed\.length && <p className="lc-ao-lede">/);
  assert.match(addons, /<p className="lc-ao-lede">Say what you'd like and an agent makes it\./);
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

test("Every empty list beside the rail is the same drawn row in the middle of its free height, and ⌘K with nothing found says so at the left", () => {
  const side = src("Sidebar.tsx");
  assert.match(side, /const none = \(mark: ReactNode, what: string, how: string\) => <EmptyList mark=\{mark\} title=\{what\} line=\{how\} \/>;/);
  for (const f of ["design/Drawer.tsx", "security/Side.tsx"]) assert.match(src(f), /<EmptyList mark=\{<[IN]\.\w+ size=\{16\} \/>\} title="/, f);
  const css = sheet("app.css");
  assert.equal(blocks(css, ".lc-sb-none > span").length, 0, "the sidebar's own 12.5 line is still drawn");
  assert.equal(one(css, ".lc-sb-inner:has(> .lc-sb-none)", "min-height"), "100%");
  // Sessions brought in from other tools stand right under it, not at the window's foot.
  assert.equal(one(css, ".lc-empty.lc-sb-none[data-align]:not(:last-child)", "margin"), "0 auto");
  // ⌘K is Liner's palette: overridden from the app's sheet, a step more specific than its own centred grey line.
  assert.equal(one(css, ".l-root .l-cmd__empty", "text-align"), "left");
  assert.equal(one(css, ".l-root .l-cmd__empty", "font-size"), "var(--lc-t-ui)");
  assert.equal(one(css, ".l-root .l-cmd__empty", "font-weight"), "500");
  assert.equal(one(css, ".l-root .l-cmd__empty", "color"), "var(--l-ink)");
});

test("Home's pickers and the list filters are the one 28 chip, with no fill or ring of their own", () => {
  const home = src("Home.tsx");
  // What to start (the title), then in the row the project, the branch or a new worktree, and the computer: four since 2026-12-23, when the owner found the row too long.
  assert.equal((home.match(/triggerClass="lc-chip lc-home-chip( lc-home-proj)?"/g) ?? []).length, 4, "a Home picker isn't the one chip");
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
});

test("Home's row is short and starts with the project: then one picker for the branch or a new worktree, then the computer, and what starts is the title", () => {
  const home = src("Home.tsx");
  const row = home.slice(home.indexOf('className="lc-home-pick"'), home.indexOf("<Composer", home.indexOf('className="lc-home-pick"')));
  // The computer steps aside only where one was picked in the folder's place, which names it already (2026-12-28).
  assert.match(row, /^[^\n]*>\s*<ProjectName [^\n]*\/>\s*<TreeChip [^\n]*\/>\s*(?:\{\/\*[^\n]*\*\/\}\s*)?\{!\(env && isNoProject\(project\)\) && <WhereChip [^\n]*\/>\}\s*<\/div>/, "the row isn't the project, the branch and the computer");
  assert.doesNotMatch(row, /kindPick/, "what starts is still in the row");
  assert.doesNotMatch(home, /function BranchChip/, "the branch and the checkout are two pickers again");
  const chip = span(home, "function TreeChip", "\n}\n");
  // This checkout is said by its branch; a new worktree says so, and where it starts from only if that is another branch.
  assert.match(chip, /\{worktree \? "New worktree" : branch\}/);
  assert.match(chip, /\{worktree && from !== branch && <span className="lc-home-from">from \{from\}<\/span>\}/);
  assert.match(chip, /if \(inWorktree \|\| comparing\)\s*return \(\s*<span className="lc-chip lc-home-chip" data-still title=/, "a worktree carried on looks like it opens something");
  const rows = span(home, "function TreeRows", "\n}\n");
  assert.match(rows, /onBase\(b\), onWorktree\(true\), close\(\)/, "a branch picked doesn't make it a new worktree");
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
  // Add-ons takes the Library's section heads since 2026-12-15 (shelf.css .lc-shelf-sec): the magazine's and the old list's are gone.
  const ao = sheet("addons-page.css");
  assert.equal(blocks(ao, ".lc-ao-sh h2").length, 0, "the magazine's section head is still drawn");
  assert.equal(blocks(ao, ".lc-ao-list .lc-ao-h").length, 0, "the old list heading is still drawn");
});

test("No page of board 2 draws the inverted ink button: its one main action is the action colour", () => {
  for (const file of ["Home.tsx", "LibraryPage.tsx", "Inbox.tsx", "worklists-parts.tsx", "AddonsPage.tsx"]) {
    assert.doesNotMatch(src(file), /data-kind="(ink|primary|outline)"|"data-kind": "primary"/, `${file} still draws an ink button`);
  }
});
