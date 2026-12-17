/*
  Code's sidebar rows and folders (2026-11-28), and since lines with live sessions (2026-11-29) its sessions on their
  folders' lines (sidebar-lines-live.test.ts has the line, the cards and the rows on it): a flat row of three lines in a
  put-away list, a finished row told apart by colour alone; a folder is its label, the project's tile in its own colour, its
  name and a chevron; only the ··· on a row (Pin and Settle are in its menu); the state line carries the state alone; the
  Folders menu over the list holds what the view menu did; the Library and Add-ons are places under New; Settled opens from
  the Sessions menu. Read from the source and from session-state.ts, which plain Node runs. Run with
  `node --test engine/test/sidebar-rows.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { liveRow, prLine } from "../../ui/src/app/session-state.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const side = read("Sidebar.tsx");
const list = read("SideList.tsx");
const css = read("app.css");
/** Every block whose selector list is exactly `selector`, joined. */
const block = (selector: string) => {
  const re = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "g");
  const found = [...css.matchAll(re)].map((m) => m[2]);
  assert.ok(found.length > 0, `no ${selector} block`);
  return found.join("\n");
};
/** Every rule whose selector names `part`, with the selector, for checks that read what a rule does to it. */
const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
const rulesFor = (part: string) => [...bare.matchAll(/(^|\n)\s*([^\s{}@][^{}]*?) \{([^}]*)\}/g)].map((m) => ({ sel: m[2], body: m[3] })).filter((r) => r.sel.includes(part));
const t = (more: Partial<Thread> = {}): Thread => ({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
const pr = (state: string, checks?: "running" | "passed" | "failed", failed?: number) => ({ number: 131, state, url: "https://example.test/pr/131", ...(checks ? { checks: { state: checks, failed } } : {}) }) as unknown as NonNullable<Thread["pr"]>;
const row = side.slice(side.indexOf("const SessionRow = memo("), side.indexOf("\n});\n", side.indexOf("const SessionRow = memo(")));
const shaped = list.slice(list.indexOf("if (compact && shape)"), list.indexOf("if (compact)\n", list.indexOf("if (compact && shape)")));
const parts = read("SideCards.tsx");
const folderRow = parts.slice(parts.indexOf("export function FolderLabel("), parts.indexOf("\n}\n", parts.indexOf("export function FolderLabel(")));

test("A row reads as live while it works, waits on you, hit a limit, ran into a problem, was blocked by the Reviewer, finished unopened, is snoozed until something, or has files to review or an open pull request", () => {
  assert.equal(liveRow(t({ status: "running" }), { busy: true }), true);
  assert.equal(liveRow(t({ status: "done", agentsAtWork: 2 }), { busy: true }), true, "agents it sent still at work");
  assert.equal(liveRow(t({ status: "waiting" }), { busy: false }), true);
  assert.equal(liveRow(t({ status: "waiting", unread: false }), { busy: false }), true, "a question you have seen still waits on you");
  assert.equal(liveRow(t({ status: "limited" }), { busy: false }), true);
  assert.equal(liveRow(t({ status: "error" }), { busy: false }), true);
  assert.equal(liveRow(t({ status: "waiting", held: "review" }), { busy: false }), true);
  assert.equal(liveRow(t({ unread: true }), { busy: false }), true, "finished and not opened yet");
  assert.equal(liveRow(t({ snoozedUntil: Date.now() + 3600_000 }), { busy: false, snoozed: true }), true);
  assert.equal(liveRow(t({ wake: { kind: "checks", pr: 131 }, snoozedUntil: Date.now() + 3600_000 }), { busy: false, snoozed: true }), true);
  assert.equal(liveRow(t({ toReview: 16 }), { busy: false }), true);
  for (const p of [pr("OPEN"), pr("OPEN", "running"), pr("OPEN", "passed"), pr("OPEN", "failed", 2)]) assert.equal(liveRow(t({ pr: p }), { busy: false }), true, `${p.state} ${p.checks?.state ?? ""}`);
});

test("A row reads as finished when it finished and was read, has not started, its pull request was merged or closed, or it is archived", () => {
  assert.equal(liveRow(t(), { busy: false }), false);
  assert.equal(liveRow(t({ turns: 0, status: "idle" as Thread["status"] }), { busy: false }), false, "not started");
  assert.equal(liveRow(t({ pr: pr("MERGED") }), { busy: false }), false);
  assert.equal(liveRow(t({ pr: pr("CLOSED") }), { busy: false }), false);
  // Its words follow rowWords' order: a merged pull request is what the row would say, so files left over don't make it live.
  assert.equal(liveRow(t({ pr: pr("MERGED"), toReview: 3 }), { busy: false }), false);
  assert.equal(liveRow(t({ status: "waiting", archived: true }), { busy: false }), false, "archived");
  // The open session in a focused window is being looked at: finished and unread is no news there.
  assert.equal(liveRow(t({ unread: true }), { busy: false, looking: true }), false);
});

test("A pull request on a row says its number first, then how it stands, after its own mark", () => {
  assert.equal(prLine(pr("OPEN")), "#131 open");
  assert.equal(prLine(pr("OPEN", "running")), "#131 open, checks running");
  assert.equal(prLine(pr("OPEN", "passed")), "#131 open, checks passed");
  assert.equal(prLine(pr("OPEN", "failed", 2)), "#131 open, 2 checks failed");
  assert.equal(prLine(pr("OPEN", "failed", 1)), "#131 open, 1 check failed");
  assert.equal(prLine(pr("OPEN", "failed")), "#131 open, checks failed");
  assert.equal(prLine(pr("MERGED")), "#131 merged");
  // The row hands its words, mark and colour over to it only when rowWords' words are the pull request's.
  assert.match(row, /const text = said\.pr && t\.pr \? prLine\(t\.pr\) : said\.text;/);
  assert.match(row, /const lead = here \? <PlaceIcon place=\{here\} \/> : said\.pr && !appAsk \? <N\.pr size=\{14\} \/> : undefined;/, "the pull request's mark doesn't lead its words");
  // A put-away row's pull request keeps its own words and mark: it never says where it runs in their place.
  assert.match(row, /const here = !appAsk && !said\.pr && saysPlace\(/);
  assert.match(list, /return \{ text: pr\.text, tone: pr\.tone, pr: true \};/);
});

test("Every row of a put-away list has one shape and never loses a line: three lines, and a finished row differs by colour alone", () => {
  // Code draws a row on a folder's line, in the flat list by status, or a flat row (a put-away list); the nested shape went with the folders' old rows.
  // (A row on the line is a card or a quiet row, SideCards.tsx LineRow; the put-away row takes no kind.)
  assert.match(row, /shape="flat"/);
  assert.match(side, /type RowShape = "flat" \| "line" \| "loose";/);
  assert.match(list, /shape\?: "flat";/);
  assert.doesNotMatch(row, /kind=/, "a row still takes a quiet kind");
  // The state line is drawn on every row, whatever it says.
  assert.match(shaped, /<span className="lc-sl-at">\s*\{end && <span className="lc-sl-mark">\{end\}<\/span>\}\s*\{ago && <span className="lc-sl-ago">\{ago\}<\/span>\}\s*<\/span>\s*<span className="lc-sl-l2">/);
  assert.doesNotMatch(shaped, /kind === "live"|shape === "nested" &&/);
  // 8 above and below, three lines, not indented: its words 10 in.
  for (const r of rulesFor("[data-shape")) assert.doesNotMatch(r.body, /padding(-left)?: [^;]*\b(36|26)px/, `"${r.sel}" indents a row`);
  assert.equal(rulesFor('[data-shape="flat"]').filter((r) => !r.sel.includes(":not(")).length, 0, "a rule is left for one shape of several");
  const flat = block(".lc-sl-row[data-shape] .lc-sl-pick");
  assert.match(flat, /grid-template-rows: 20px 22px 20px;/);
  assert.match(flat, /padding: 8px 10px;/);
  const title = block(".lc-sl-row[data-shape] .lc-sl-title");
  // Board 2's one sidebar scale: every title 13/500.
  assert.match(title, /font-size: var\(--lc-t-ui\);/);
  assert.match(title, /font-weight: 500;/);
  assert.match(title, /color: var\(--l-ink-2\);/);
  // Nothing sets a row's height or lines by whether it is finished (data-quiet) or live (data-loud).
  for (const r of rulesFor("[data-shape")) if (/data-quiet|data-loud/.test(r.sel)) assert.doesNotMatch(r.body, /height|grid-template-rows|padding|display/, `"${r.sel}" changes a row's shape by its state`);
  // A finished row: the title steps back (quiet) and its words are grey (no tone).
  assert.match(row, /quiet=\{!live\}/);
  assert.match(row, /const tone = !live \? undefined :/);
  // Rows sit 1px apart.
  // (Forks are only drawn on a folder's line now, so no flat row sits under a fork list.)
  assert.match(css, /\n:is\(\.lc-sl-row, \.lc-sl-fold\) \+ \.lc-sl-row\[data-shape\] \{\s*margin-top: 1px;/);
  assert.equal(css.includes(".lc-sb-kids > .lc-sl-row"), false, "a flat row's fork spacing is left over");
});

test("A row in a list with no folders leads with its project's tile, in the project's own colour as its folder has it, then its name at 12 in grey, and never a folder glyph", () => {
  assert.match(shaped, /<span className="lc-sl-place">\{place\}<\/span>\s*<span className="lc-sl-title">/);
  assert.match(row, /const place = loose \? \(\s*<>\s*<ProjectTile id=\{whereId \|\| undefined\} name=\{loose\} neutral=\{whereNeutral\} \/>\s*<span className="lc-sl-place-n">\{loose\}<\/span>/, "a flat row's first line has no tile");
  assert.match(side, /whereId=\{named \? \(projects\.find\(\(p\) => p\.id === t\.projectId\)\?\.id \?\? ""\) : undefined\}/);
  assert.match(block(".lc-sl-place > .lc-crumb-tile"), /flex: none;/);
  const place = block(".lc-sl-place");
  assert.match(place, /font-size: 12px;/);
  assert.match(place, /font-weight: 500;/);
  assert.match(place, /color: var\(--l-ink-3\);/);
  // No row draws the folder glyph before its words.
  assert.match(list, /\{lead \?\? \(where && !shape && <I\.folder size=\{12\} \/>\)\}/);
  // A flat row names its project on its first line, never on its state line (grouped by status, a row on the line names it at its second line's end: sidebar-lines-live.test.ts).
  assert.doesNotMatch(row.slice(row.indexOf("<SideRow")), /\bwhere=\{/, "a flat row still hands its project to the state line");
});

test("The state line carries the state alone: not the app that started the session, which the hover card names, and never the project", () => {
  assert.match(row, /const words = appAsk \? appAskWords\(appAsk\.appName, appAsk\.tool\) : text;/);
  assert.doesNotMatch(row, /by\.name|<AppLogo/, "the state line still names or shows the app that started it");
  const card = side.slice(side.indexOf("const cardBody = (t: Thread) =>"), side.indexOf("/** Where a session is, said on its row"));
  assert.match(card, /\{t\.startedBy && \(/);
  assert.match(card, /<AppLogo kind=\{t\.startedBy\.kind\} name=\{t\.startedBy\.name\} \/>/);
  assert.match(card, /Started by \{t\.startedBy\.name\}/);
  assert.match(card, /#\{t\.pr\.number\} · \{prSaid\(t\.pr\)\.text\}/);
  // The 12px state mark leads it only for the states that say something; files to review and a pull request carry none of their own.
  assert.match(row, /const leadMark = [^\n]*<SideMark state=\{mark\} size=\{12\}/);
  assert.match(row, /!said\.pr && \(mark === "working" \|\| mark === "needs" \|\| mark === "limit" \|\| mark === "problem" \|\| mark === "fresh" \|\| mark === "stopped"\)/);
});

test("A project's folder is its label: its mark in the icon column on the sidebar's axis, its name at 12/600 on the text column, no date and no count, folded one mark, and a small chevron at 10 that turns when it opens", () => {
  // Every folder, Pinned, your groups, Designs and No project too, is drawn by FolderLabel with a tile before its name (Pinned's, the groups', Designs' and No project's grey).
  assert.doesNotMatch(side, /<SideFolder\b/, "a folder in Code's sidebar is still the shared section label");
  assert.match(side, /tile: <ProjectTile id=\{x\.id \|\| undefined\} name=\{x\.name\} neutral=\{x\.id === DESIGNS\} \/>,/);
  assert.match(folderRow, /onKeyDown=\{listArrows\}>\s*<span className="lc-sb-fd-tile">\{tile\}<\/span>\s*<span className="lc-sb-fd-n">\{name\}<\/span>\s*\{!open && mark && <span className="lc-sb-fd-mk">\{mark\}<\/span>\}\s*\{\/\*[^\n]*\*\/\}\s*<span className="lc-sb-fd-at" aria-hidden \/>\s*<I\.chevR size=\{10\} \/>\s*<\/button>/, "the label isn't the tile, the name, the folded mark, the buttons' room, then the chevron");
  // A screen reader hears how many it holds and what waits in it, in words.
  // Its count is spoken, not drawn; settled sessions are not under a folder (2026-12-15), so it counts only what it lists.
  assert.match(side, /label=\{`\$\{f\.name\}, \$\{plural\(f\.all\.length, "session"\)\}\$\{m \? `, \$\{MARK_WORD\[m\.state\]\.toLowerCase\(\)\}` : ""\}`\}/);
  // Sidebar B (2026-12-17): 28 high, its mark in the 26 wide icon column 5 in, its name 10 after it on the text column.
  assert.match(block(".lc-sb-fd-b"), /height: 28px;/);
  assert.match(block(".lc-sb-fd-b"), /padding: 0 10px 0 calc\(var\(--lc-sb-axis\) - var\(--lc-sb-slot\) \/ 2\);/);
  assert.match(block(".lc-sb-fd-b"), /gap: calc\(var\(--lc-sb-words\) - var\(--lc-sb-axis\) - var\(--lc-sb-slot\) \/ 2\);/);
  assert.match(block(".lc-sb-fd-tile"), /width: var\(--lc-sb-slot\);\s*height: 16px;/);
  // The drawing's label: 12/600 in the third ink, a grey heading over its sessions.
  const name = block(".lc-sb-fd-n");
  assert.match(name, /font-size: var\(--lc-t-meta\);/);
  assert.match(name, /font-weight: 600;/);
  assert.match(name, /color: var\(--l-ink-3\);/);
  // The chevron turns down while open and is always there, as the drawing has it (sidebar B): never hidden or taken out of the label's layout.
  for (const r of rulesFor(".lc-sb-fd-b")) if (/> svg/.test(r.sel)) assert.doesNotMatch(r.body, /visibility: hidden|display: none|opacity: 0;/, `"${r.sel}" hides the chevron`);
  // ··· and + come just left of the chevron, and the folded mark leaves them its room.
  assert.match(block(".lc-sb-fd-acts"), /right: 24px;/);
  assert.match(css, /\.lc-sb-fd-h:has\(> \.lc-sb-fd-acts > :nth-child\(2\)\) \{\s*--lc-sb-acts-w: 48px;/);
});

test("Every folder opens and folds by a press on its label, kept in lc:sb-open and lc:sb-folded, with aria-expanded and the arrow keys", () => {
  assert.match(folderRow, /<button type="button" className="lc-sb-fd-b lc-sb-stop l-focus" aria-expanded=\{open\}[^\n]*title=\{open \? `Fold its \$\{what\}` : `Show its \$\{what\}`\} onClick=\{onToggle\} onKeyDown=\{listArrows\}>/);
  // Its tip names what it folds: Code's sessions by default, Liner Design's designs (design/Drawer.tsx).
  assert.match(parts, /onContextMenu, what = "sessions", children, \.\.\.rest \}/, "a folder's tip no longer says sessions unless told otherwise");
  assert.match(side, /const \[openFolders, setOpenFolders\] = useIds\("lc:sb-open"\);/);
  assert.doesNotMatch(side, /useIds\("lc:sb-shut"\)/, "projects still read their folds from lc:sb-shut");
  assert.match(side, /useIds\("lc:sb-shut-forks"\)/, "forks lost their own folds");
  assert.match(side, /onToggle=\{\(\) => foldProject\(f\.id, f\.all\.map\(\(t\) => t\.id\), open\)\}/);
  // Pinned and the groups are folders too, Pinned under its own id.
  assert.match(side, /folderRow\(\{\s*id: PINNED,/);
  assert.match(side, /id: `group:\$\{g\.id\}`,/);
});

test("Renaming a row in place draws no buttons or facts over the field, which takes the title's whole line", () => {
  assert.match(row, /facts=\{renaming \? undefined : facts\}/);
  assert.match(row, /acts=\{renaming \? undefined : acts\}/);
  assert.match(block(".lc-sl-row[data-shape] .lc-sl-title:has(.lc-sb-rename)"), /grid-column: 1 \/ -1;/);
  assert.match(block(".lc-sl-row[data-shape]:has(.lc-sb-rename) .lc-sl-at"), /display: none;/);
  assert.match(css, /\.lc-sl-title:has\(\.lc-sb-rename\) \{\s*overflow: visible;/, "the field's ring is cut by the title's box");
});

test("A row or folder you clicked does not keep its buttons and facts up: they show for the pointer or keyboard focus, and stay in the tab order and the accessibility tree while hidden", () => {
  // No reveal in the list's parts reads :focus-within any more (a mouse press leaves focus in the row).
  for (const part of [".lc-sl-acts", ".lc-sl-facts", ".lc-sb-ln-acts", ".lc-sb-fd-acts", ".lc-sl-fold-end", ".lc-sl-ago"]) for (const r of rulesFor(part)) assert.doesNotMatch(r.sel, /:focus-within/, `"${r.sel}" still reveals on :focus-within`);
  // Actions are always laid out (so Tab reaches them) and hidden by sight.
  const acts = block(".lc-sl-acts");
  assert.match(acts, /display: flex;/);
  assert.match(acts, /opacity: 0;/);
  assert.match(acts, /pointer-events: none;/);
  assert.match(css, /\.lc-sl-row:is\(:hover, :has\(:focus-visible\)\) > \.lc-sl-acts,\n\.lc-sl-fold:is\(:hover, :has\(:focus-visible\)\) > \.lc-sl-acts,\n\.lc-sl-acts:has\(\[data-open\]\) \{\s*opacity: 1;\s*pointer-events: auto;/);
  // Nothing takes a row's or folder's actions, or a button in them, out of the tab order.
  for (const r of rulesFor(".lc-sl-acts")) {
    if (!/display:\s*none/.test(r.body)) continue;
    // A rule that only reads the actions (in a :has) to hide something else, the time or a folder's end, is fine.
    const tail = r.sel.slice(r.sel.lastIndexOf(".lc-sl-acts") + ".lc-sl-acts".length);
    if (/\.lc-sl-(fold|title|mark|ago|at)/.test(tail)) continue;
    assert.fail(`"${r.sel.trim()}" takes the actions out of the tab order`);
  }
  // The facts are hidden by sight alone, for the pointer and the keyboard.
  const facts = block(".lc-sl-row[data-shape]:not(:hover, :has(:focus-visible)) .lc-sl-facts");
  assert.match(facts, /clip-path: inset\(50%\);/);
  assert.match(facts, /position: absolute;/);
  for (const r of rulesFor(".lc-sl-facts")) if (r.sel.includes("[data-shape")) assert.doesNotMatch(r.body, /display:\s*none/);
  // A row's on the line and a folder's buttons the same: hidden by sight alone, shown for the pointer or the keyboard.
  for (const part of [".lc-sb-ln-acts", ".lc-sb-fd-acts"]) {
    assert.match(block(part), /opacity: 0;/);
    assert.match(block(part), /pointer-events: none;/);
    for (const r of rulesFor(part)) {
      // A rule that only reads the buttons (in a :has) to hide the time, the lights or the end, or ⌘'s badge in their place, is fine.
      const tail = r.sel.slice(r.sel.lastIndexOf(part) + part.length);
      if (/data-jump/.test(r.sel) || /\.lc-sb-(fd-at|fd-mk|ln-t)/.test(tail)) continue;
      assert.doesNotMatch(r.body, /display:\s*none|visibility:\s*hidden/, `"${r.sel}" takes ${part} out of the tab order`);
    }
  }
  assert.match(css, /\.lc-sb-ln:is\(:hover, :has\(:focus-visible\)\) > \.lc-sb-ln-acts,\n\.lc-sb-ln-acts:has\(\[data-open\]\) \{\s*opacity: 1;\s*pointer-events: auto;/);
  assert.match(css, /\.lc-sb-fd-h:is\(:hover, :has\(:focus-visible\)\) > \.lc-sb-fd-acts,/);
});

test("The list fades at its foot only while more is under it, by 24px and never to nothing, so the next row shows through it, a list that fits shows its last row whole, and no blank band sits above the foot groups", () => {
  assert.match(block(".lc-sb-scroll[data-down]"), /--lc-fade-down: 24px;/);
  assert.match(css, /@property --lc-fade-down \{\s*syntax: "<length>";\s*inherits: false;\s*initial-value: 0px;/);
  // The mask's foot ends at a fifth, not transparent: a row under the edge still shows (it ended at nothing, and the next row never peeked).
  const mask = block(".lc-sb-scroll").match(/mask-image: linear-gradient\(([^;]*)\);/)?.[1] ?? "";
  assert.match(mask, /#000 calc\(100% - var\(--lc-fade-down\)\), rgb\(0 0 0 \/ 0\.2\)$/, "the list's foot fades to nothing");
  // No solid ground colour is laid over the list's foot: nothing makes the old overlay visible.
  for (const r of rulesFor(".lc-sb-blur")) assert.doesNotMatch(r.body, /opacity:\s*(?!0;)\S/, `"${r.sel}" draws a band of the ground's colour over the list`);
  // The foot groups sit on the list's edge; the 12 above them is the list's own, inside what scrolls.
  assert.match(block(".lc-sb-feet"), /margin-top: 0;/);
  assert.match(block(".lc-sb-inner"), /padding-bottom: 12px;/);
  // Nothing sizes the list or its neighbours by data-down: that moves the list's edge and sets data-down again (it flickered so).
  for (const r of rulesFor("[data-down]")) assert.doesNotMatch(r.body, /margin|padding|height|display/, `"${r.sel}" changes a size while the list overflows`);
  // data-down is set only while the list runs on past its foot.
  assert.match(side, /const down = sc\.scrollTop \+ sc\.clientHeight < sc\.scrollHeight - 2;/);
});

test("⌘1 to ⌘9 sit on a flat row's first line, in the time's place, with its buttons on the same line", () => {
  const badge = block(".lc-side .lc-sl-row[data-shape][data-jump]::after");
  assert.match(badge, /top: 8px;/);
  assert.match(badge, /right: 10px;/);
  assert.match(block(".lc-sl-row[data-shape]:has(.lc-sl-l2) > .lc-sl-acts"), /margin-top: 6px;/);
});

test("The top row is the lights, then Hide and Search beside them and Back and Forward at its end, at 16 in 28px buttons, and nothing else", () => {
  const head = side.slice(side.indexOf('<div className="lc-sb-head" data-drag>'), side.indexOf("</div>", side.indexOf('<div className="lc-sb-head" data-drag>')));
  assert.deepEqual([...head.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]), ["Hide the sidebar", "Search", "Back", "Forward"]);
  for (const icon of ["N.sidebar", "N.search", "N.back", "N.forward"]) assert.ok(head.includes(`<${icon} size={16} />`), `${icon} isn't 16`);
  // Hide and Search beside the lights, the drag area, then Back and Forward at the row's end (2026-12-03).
  const drag = head.indexOf('<span className="lc-grow" data-drag />');
  assert.ok(head.indexOf('aria-label="Search"') < drag && drag < head.indexOf('aria-label="Back"'), "Search isn't beside the lights or Back and Forward aren't at the row's end");
  assert.doesNotMatch(head, /<Pop/, "a menu is in the top row");
});

test("The Library and Add-ons are round buttons in the top row beside the New pill, named and lit on their page, and the waiting pill is on the Sessions heading's row", () => {
  const top = side.slice(side.indexOf("const topRow = ("), side.indexOf("const out = ("));
  // Sidebar B (2026-12-17): one row, the face's New as the app's pill, then its places as round pills 32 across.
  assert.match(top, /<button type="button" className="lc-btn lc-sb-new l-focus" aria-current=\{fresh\.on \? "page" : undefined\}/);
  assert.match(top, /\{placesOf\(face, ROUTINES_ON\)\.map\(\(p\) => placeRow\[p\]\)\}/);
  const places = side.slice(side.indexOf("const round = "), side.indexOf("const topRow = ("));
  assert.match(places, /className=\{`lc-btn lc-sb-rb l-focus\$\{cls\}`\} aria-current=\{on \? "page" : undefined\} aria-label=\{label\} title=\{title\} onClick=\{onClick\}>/, "a round button has no name, tip or lit state");
  // The Library's count of new things is a dot on it and stays in its spoken name.
  assert.match(places, /library: round\("library", <N\.library size=\{16\} \/>, `Library\$\{libraryNew \? `, \$\{newWords\(libraryNew\)\}` : ""\}`[^\n]*libraryOn, onLibrary, libraryNew > 0, " lc-sb-lib"\)/);
  assert.match(places, /\{dot && <span className="lc-sb-rb-dot" aria-hidden \/>\}/);
  assert.match(places, /addons: round\("addons", <N\.puzzle size=\{16\} \/>, "Add-ons", "Add-ons: connections, panels and apps", view === "addons" \|\| addonsOn, onAddons && openAddons\)/);
  assert.doesNotMatch(places, /tone="warn"/, "the count of what needs you is still among the places");
  const lrow = side.slice(side.indexOf('<div className="lc-sb-lrow" data-k="sessions">'), side.indexOf("The list's ··· (the owner", side.indexOf('<div className="lc-sb-lrow" data-k="sessions">')));
  assert.match(lrow, /className="lc-sb-needs l-focus"[^\n]*onClick=\{firstNeeds\}>\s*<Tag tone="warn">/);
  // The pill and the round buttons are the app's pill, 32 high, with no shadow of their own.
  assert.match(block(".lc-sb-new"), /height: 32px;/);
  assert.match(block(".lc-sb-rb"), /width: 32px;\s*height: 32px;/);
  for (const r of rulesFor(".lc-sb-rb").concat(rulesFor(".lc-sb-new")).filter((r) => !r.sel.includes("-dot"))) assert.doesNotMatch(r.body, /box-shadow/, `"${r.sel}" draws a shadow of its own`);
  assert.doesNotMatch(side, /<span>More<\/span>/);
});

test("The Sessions header holds the view switcher on the left and ··· options on the right, with no duplicate Filter field", () => {
  assert.doesNotMatch(side, /<SideHead|title="Sessions"/, "the old SideHead is still drawn");
  assert.doesNotMatch(side, /lc-sb-view|VIEW_WORDS|"By status"|"By folder"/, "the old view menu or By status is still in the sidebar");
  assert.equal(css.includes(".lc-sb-view"), false, "the old view menu's styles are still in the stylesheet");
  const lrow = side.slice(side.indexOf('<div className="lc-sb-lrow" data-k="sessions">'), side.indexOf("<CarryOn "));
  for (const r of ["Active sessions", "Settled", "Snoozed", "Archived", "Carry on", "Folder", "Status", "Needs you first", "Last activity", "Date started", "Initials", "None", "Group by", "Sort by", "Look", "New group", "Add a project"]) assert.ok(lrow.includes(`title="${r}"`), `the header menus have no ${r}`);
  // No line runs down a folder since sidebar B, so its two choices left the Look menu, and their keys are no longer read.
  for (const r of ["Line down each folder", "State mark on the line"]) assert.ok(!side.includes(r), `the Look menu still offers ${r}`);
  assert.doesNotMatch(side, /"lc:sb-line"|"lc:sb-mark"/);
  // Add a project is the heading's own +, not a row of the ··· menu (one purpose, one control).
  assert.match(lrow, /<button type="button" className="lc-ib lc-sb-lopt l-focus" aria-label="Add a project" title="Add a project" onClick=\{addProject\}>/);
  assert.doesNotMatch(lrow, /<Row title="Add a project"/);
  assert.doesNotMatch(lrow, /Filter the list/);
  assert.match(lrow, /\{putAwayAll\.snoozed > 0 && <Row title="Snoozed"/);
  assert.doesNotMatch(side, /lc-sb-ladd|lc-sb-lmore|lc-sb-filter/);
  assert.match(read("CarryOn.tsx"), /side\(\)\?\.querySelector<HTMLElement>\("\.lc-sb-vw"\)/);
  // The sidebar's one heading (board 2): 12/500 in the third ink, a small button's 24 at the row corner.
  const vw = block(".lc-sb-vw");
  assert.match(vw, /height: 24px;/);
  assert.match(vw, /font-size: var\(--lc-t-meta\);/);
  assert.match(vw, /font-weight: 500;/);
  assert.match(vw, /border-radius: var\(--lc-r-row\);/);
  assert.match(vw, /color: var\(--l-ink-3\);/);
  assert.match(block(".lc-sb-scroll"), /margin: calc\(2px - var\(--lc-ring\)\)/);
});

test("Add-ons is in the top nav strip (opening your apps under ‹ Add-ons or the Add-ons page when there are none), and Code's list has no foot row", () => {
  const apps = side.slice(side.indexOf('{view === "addons" && onAddons && ('), side.indexOf('{view === "snoozed"'));
  assert.ok(apps.length > 0, "the Add-ons list shows nothing");
  // Your apps (More's before): their own icon at 14 as icons in rows are (board 2), a grey puzzle where there is none, then Build an add-on, then the page itself.
  assert.match(apps, /const Icon = a\.panel\?\.icon \? appIcon\(a\.panel\.icon\) : I\.puzzle;/);
  assert.match(apps, /onClick=\{\(\) => onApp\(a\.id\)\} onKeyDown=\{listArrows\}>\s*<Icon size=\{14\} \/>/);
  assert.match(apps, /data-make[^\n]*onClick=\{onMakeAddon \?\? onAddons\} onKeyDown=\{listArrows\}>\s*<I\.plus size=\{14\} \/>\s*<span>Build an add-on<\/span>/);
  assert.match(apps, /aria-current=\{addonsOn \? "page" : undefined\}[^\n]*onClick=\{onAddons\} onKeyDown=\{listArrows\}>\s*<N\.puzzle size=\{14\} \/>/);
  assert.match(read("App.tsx"), /onMakeAddon=\{\(\) => void createAddon\(\)\}/, "App doesn't hand the sidebar Build an add-on");
  // No counter of news is made up for an app.
  assert.doesNotMatch(apps, /new<\/|\bnew\b`/);
  assert.match(block(".lc-sb-app"), /height: 32px;/);
  const places = side.slice(side.indexOf("const placeRow: "), side.indexOf("const topRow = ("));
  assert.match(places, /"Add-ons"/);
  // Routines only while switched on, and never in Liner Security (library-ui.ts placesOf).
  assert.match(places, /routines: round\("routines", <N\.routines size=\{16\} \/>/);
  assert.match(side, /placesOf\(face, ROUTINES_ON\)/);
  // Settled left the foot (2026-12-03) and opens from the Sessions menu; the foot row's style stays for Liner Design's own.
  assert.doesNotMatch(side, /lc-sb-feet|lc-sb-fset/, "Code's list still has a foot row");
  const frow = block(".lc-sb-frow");
  assert.match(frow, /height: 28px;/);
  // At 13, its icon on the icon axis and its name on the text column, as the place rows (.lc-sb-place, sidebar B).
  assert.match(frow, /font-size: 13px;/);
  assert.match(frow, /gap: calc\(var\(--lc-sb-words\) - var\(--lc-sb-axis\) - 8px\);/);
  assert.match(frow, /color: var\(--l-ink-3\);/);
  assert.match(block(".lc-sb-feet"), /flex: none;/);
});

test("Everything the old sidebar did is still reachable from the new one", () => {
  const reach: [string, RegExp][] = [
    ["New", /\{ label: "New", title: `New \(\$\{os\.keys\(shortcutOf\("new"\) \?\? "mod\+n"\)\}\)`, on: homeOn, onClick: \(\) => onNew\(\) \}/],
    ["Search", /aria-label="Search"[^\n]*onClick=\{onSearch\}/],
    ["the Library", /libraryOn, onLibrary,/],
    ["the first session that needs you", /onClick=\{firstNeeds\}/],
    ["the Add-ons page", /onClick=\{onAddons\}/],
    ["a bot's chat, and New bot", /<BotList current=\{currentBot\} onBot=\{onBot\} onNewBot=\{onNewBot\} now=\{now\} all=\{botsAll === "all"\} onAll=\{[^}]*\} \/>/],
    ["New bot from the Bots heading", /aria-label="New bot" title="New bot" onClick=\{onNewBot\}/],
    ["each app", /onClick=\{\(\) => onApp\(a\.id\)\}/],
    ["Carry on", /carryOpen\.current\?\.\(\)/],
    ["Settled, from the Sessions menu", /pick\("settled"\)/],
    ["the way back from a put-away place", /aria-label="Back to sessions"[^\n]*onClick=\{backToFolders\}/],
    ["Snoozed", /pick\("snoozed"\)/],
    ["Archive", /pick\("archive"\)/],
    ["the sort", /setOrder\("started"\)/],
    ["a new project", /aria-label="Add a project" title="Add a project" onClick=\{addProject\}/],
    ["the Add-ons list or page, from the top row", /onAddons && openAddons/],
    ["a new group", /setNaming\(\{\}\)/],
    ["renaming in place", /onDoubleClick: \(e\) => !\(e\.metaKey \|\| e\.ctrlKey \|\| e\.shiftKey\) && ctl\.current\.rename\(t\.id\)/],
    ["drag", /draggable: !renaming && !t\.archived,/],
    ["a row's context menu", /onContextMenu: \(e: React\.MouseEvent<HTMLDivElement>\) => \{\s*e\.preventDefault\(\);\s*ctl\.current\.hideCard\(\);\s*ctl\.current\.menuAt\(t, e\.clientX, e\.clientY\);/],
    ["a folder's context menu", /menu: \(e\) => \(e\.preventDefault\(\), setProjMenu\(/],
    ["forks", /className="lc-sb-forks l-focus"/],
    ["several rows picked", /className="lc-sb-bulk" role="toolbar"/],
    ["Pin and Unpin, in the row's ··· and right-click menu and on P", /<Row title=\{t\.pinned \? "Unpin" : "Pin"\} icon=\{<I\.pin size=\{14\} \/>\} end="P" onPick=\{\(\) => \(close\(\), void act\(t, "pin"\)\)\} \/>/],
    ["Settle and Bring it back, in the row's ··· and right-click menu and on D", /<Row title=\{settled \? "Bring it back" : "Settle"\}[^\n]*end="D" onPick=\{\(\) => \(close\(\), void act\(t, "settle"\)\)\} \/>/],
    ["P and D from the keyboard", /if \(e\.key === "p" \|\| e\.key === "P"\) void act\(t, "pin"\);\s*else if \(e\.key === "d" \|\| e\.key === "D"\) void act\(t, "settle"\);/],
    ["⌘1 to ⌘9 (the rows App jumps to)", /"data-row": t\.id,/],
  ];
  for (const [what, re] of reach) assert.match(side, re, `${what} is no longer reachable`);
});
