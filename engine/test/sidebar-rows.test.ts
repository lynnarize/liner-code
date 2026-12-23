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

test("A pull request on a row says its number first, then how it stands", () => {
  assert.equal(prLine(pr("OPEN")), "#131 open");
  assert.equal(prLine(pr("OPEN", "running")), "#131 open, checks running");
  assert.equal(prLine(pr("OPEN", "passed")), "#131 open, checks passed");
  assert.equal(prLine(pr("OPEN", "failed", 2)), "#131 open, 2 checks failed");
  assert.equal(prLine(pr("OPEN", "failed", 1)), "#131 open, 1 check failed");
  assert.equal(prLine(pr("OPEN", "failed")), "#131 open, checks failed");
  assert.equal(prLine(pr("MERGED")), "#131 merged");
  // The row says it only when rowWords' words are the pull request's; the mark is the row's sign (the rail, 2026-12-22: side-folders.ts rowLine, rail.test.ts).
  assert.match(read("side-folders.ts"), /if \(said\.pr && t\.pr\) return [^\n]*prLine\(t\.pr\)/);
  assert.match(list, /ready: I\.settle,\s*merged: I\.merge,/);
  assert.match(list, /return \{ text: pr\.text, tone: pr\.tone, pr: true \};/);
});

// Every list draws the one two-line row since the rail (2026-12-22): polish-b-status-rows.test.ts and rail.test.ts.

// A row where no project stands over it names its project first on its second line: polish-b-status-rows.test.ts.

test("The state line carries the state alone: not the app that started the session, which the hover card names", () => {
  assert.match(row, /ask: appAsk && appAskWords\(appAsk\.appName, appAsk\.tool\)/);
  assert.doesNotMatch(row, /by\.name|<AppLogo/, "the state line still names or shows the app that started it");
  const card = side.slice(side.indexOf("const cardBody = (t: Thread) =>"), side.indexOf("/** Where a session is, said on its row"));
  assert.match(card, /\{t\.startedBy && \(/);
  assert.match(card, /<AppLogo kind=\{t\.startedBy\.kind\} name=\{t\.startedBy\.name\} \/>/);
  assert.match(card, /Started by \{t\.startedBy\.name\}/);
  assert.match(card, /#\{t\.pr\.number\} · \{prSaid\(t\.pr\)\.text\}/);
});

test("A project's folder is its label: its name in its own colour, no date and no count, folded one sign and a chevron, with its + and ··· at the end under the pointer", () => {
  // Every folder, Pinned, your groups, Designs and No project too, is drawn by FolderLabel with a tile before its name (Pinned's, the groups', Designs' and No project's grey).
  assert.doesNotMatch(side, /<SideFolder\b/, "a folder in Code's sidebar is still the shared section label");
  assert.match(side, /tile: <ProjectTile id=\{x\.id \|\| undefined\} name=\{x\.name\} neutral=\{x\.id === DESIGNS\} \/>,/);
  assert.match(folderRow, /onKeyDown=\{listArrows\}>\s*\{tile && <span className="lc-sb-fd-tile">\{tile\}<\/span>\}\s*<span className="lc-sb-fd-n">\{name\}<\/span>/);
  // A screen reader hears how many it holds and what waits in it, in words.
  // Its count is spoken, not drawn; settled sessions are not under a folder (2026-12-15), so it counts only what it lists.
  assert.match(side, /label=\{`\$\{f\.name\}, \$\{plural\(f\.all\.length, "session"\)\}\$\{m \? `, \$\{MARK_WORD\[m\.state\]\.toLowerCase\(\)\}` : ""\}`\}/);
  // The rail's board (2026-12-22): one line, 28 with its buttons, no icon column (sidebar-lines-live.test.ts has its measures).
  assert.match(block(".lc-sb-fd-b"), /height: 28px;/);
  // + first, then the ···, at the name's end, in the folded sign's and the chevron's place.
  assert.match(side, /data-new aria-label=\{`New session in \$\{x\.name\}`\}[\s\S]{0,900}aria-label=\{`Settle and more for \$\{x\.name\}`\}/);
  assert.match(block(".lc-sb-fd-acts"), /right: 6px;/);
  assert.doesNotMatch(folderRow, /ago|count|Num/);
});

test("Every folder opens and folds by a press on its label, kept in lc:sb-open and lc:sb-folded, with aria-expanded and the arrow keys", () => {
  assert.match(folderRow, /<button type="button" className="lc-sb-fd-b lc-sb-stop l-focus"[^\n]* aria-expanded=\{open\}[^\n]*title=\{open \? `Fold its \$\{what\}` : `Show its \$\{what\}`\} onClick=\{onToggle\} onKeyDown=\{listArrows\}>/);
  // Its tip names what it folds: Code's sessions by default, Liner Design's designs (design/Drawer.tsx).
  assert.match(parts, /onContextMenu, what = "sessions", children, \.\.\.rest \}/, "a folder's tip no longer says sessions unless told otherwise");
  assert.match(side, /const \[openFolders, setOpenFolders\] = useIds\("lc:sb-open"\);/);
  assert.doesNotMatch(side, /useIds\("lc:sb-shut"\)/, "projects still read their folds from lc:sb-shut");
  assert.match(side, /useIds\("lc:sb-shut-forks"\)/, "forks lost their own folds");
  assert.match(side, /onToggle=\{\(\) => foldProject\(f\.id, open\)\}/);
  // Pinned and the groups are folders too, Pinned under its own id.
  assert.match(side, /folderRow\(\{\s*id: PINNED,/);
  assert.match(side, /id: `group:\$\{g\.id\}`,/);
});

test("Renaming a row in place draws no buttons over the field, which keeps the title's line and shows its whole ring", () => {
  assert.match(row, /acts=\{renaming \? undefined : acts\}/);
  assert.match(css, /\.lc-sb-ln-t:has\(\.lc-sb-rename\) \{\s*overflow: visible;/, "the field's ring is cut by the title's box");
  assert.match(block(".lc-sb-ln-t .lc-sb-rename"), /height: 19px;/, "renaming grows the row");
});

test("A row or folder you clicked does not keep its buttons up: they show for the pointer or keyboard focus, and stay in the tab order while hidden", () => {
  // No reveal in the list's parts reads :focus-within any more (a mouse press leaves focus in the row).
  for (const part of [".lc-sb-ln-acts", ".lc-sb-fd-acts"]) {
    for (const r of rulesFor(part)) assert.doesNotMatch(r.sel, /:focus-within/, `"${r.sel}" still reveals on :focus-within`);
    assert.match(block(part), /display: flex;[\s\S]*opacity: 0;\s*pointer-events: none;/);
    for (const r of rulesFor(part)) {
      // A rule that only reads the buttons (in a :has) to hide the sign, the chevron, or ⌘'s badge in their place, is fine.
      const tail = r.sel.slice(r.sel.lastIndexOf(part) + part.length);
      if (/data-jump/.test(r.sel) || /\.lc-sb-(fd-b|fd-mk|ln-end)/.test(tail)) continue;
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
  // No solid ground colour is laid over the list's foot: the old overlay is gone.
  assert.doesNotMatch(css + side, /lc-sb-blur/);
  // What stands under a list (Security's imports) sits on its edge; the 12 above is the list's own, inside what scrolls.
  assert.doesNotMatch(block(".lc-sb-feet"), /margin/);
  assert.match(block(".lc-sb-inner"), /padding-bottom: 12px;/);
  // Nothing sizes the list or its neighbours by data-down: that moves the list's edge and sets data-down again (it flickered so).
  for (const r of rulesFor("[data-down]")) assert.doesNotMatch(r.body, /margin|padding|height|display/, `"${r.sel}" changes a size while the list overflows`);
  // data-down is set only while the list runs on past its foot.
  assert.match(side, /const down = sc\.scrollTop \+ sc\.clientHeight < sc\.scrollHeight - 2;/);
});

// ⌘1 to ⌘9 stand in the sign's place on every row (the rail, 2026-12-22): rail.test.ts.

test("The window's own row is Hide and Search, then Back and Forward, at 16 in 28px buttons, and nothing else", () => {
  const head = side.slice(side.indexOf('<div className="lc-wb"'), side.indexOf("</div>", side.indexOf('<div className="lc-wb"')));
  // Hide says Show while the list is hidden, when the same four stand in the page's top row (the rail, 2026-12-22).
  assert.equal(head.split("<button ").length - 1, 4);
  for (const icon of ["N.sidebar", "N.search", "N.caretL", "N.caretR"]) assert.ok(head.includes(`<${icon} size={16} />`), `${icon} isn't 16`);
  assert.doesNotMatch(head, /<Pop/, "a menu is in the top row");
});

// The top row's pill and round buttons went with the rail (2026-12-22): rail.test.ts has the card, the rail's icons and Inbox's dot.

test("The Sessions header holds the view switcher on the left and ··· options on the right, with no duplicate Filter field", () => {
  assert.doesNotMatch(side, /<SideHead|title="Sessions"/, "the old SideHead is still drawn");
  assert.doesNotMatch(side, /lc-sb-view|VIEW_WORDS|"By status"|"By folder"/, "the old view menu or By status is still in the sidebar");
  assert.equal(css.includes(".lc-sb-view"), false, "the old view menu's styles are still in the stylesheet");
  const lrow = side.slice(side.indexOf('<div className="lc-sb-lrow" data-k="sessions">'), side.indexOf("<CarryOn "));
  for (const r of ["Active sessions", "Settled", "Snoozed", "Archived", "Carry on", "Folder", "Status", "Needs you first", "Last activity", "Date started", "Initials", "None", "Group by", "Sort by", "Look", "New group", "Add a project"]) assert.ok(lrow.includes(`title="${r}"`), `the header menus have no ${r}`);
  // No line runs down a folder since sidebar B, so its two choices left the Look menu, and their keys are no longer read.
  for (const r of ["Line down each folder", "State mark on the line"]) assert.ok(!side.includes(r), `the Look menu still offers ${r}`);
  assert.doesNotMatch(side, /"lc:sb-line"|"lc:sb-mark"/);
  // Add a project is the ··· menu's last row, and no + stands beside it (the rail, 2026-12-22: still one control for it).
  assert.match(lrow, /<Row title="Add a project"[^\n]*addProject\(\)/);
  assert.doesNotMatch(lrow, /aria-label="Add a project"/);
  assert.doesNotMatch(lrow, /Filter the list/);
  assert.match(lrow, /\{putAwayAll\.snoozed > 0 && <Row title="Snoozed"/);
  assert.doesNotMatch(side, /lc-sb-ladd|lc-sb-lmore|lc-sb-filter/);
  assert.match(read("CarryOn.tsx"), /side\(\)\?\.querySelector<HTMLElement>\("\.lc-sb-vw"\)/);
  // A list's own heading since the rail (2026-12-22): 15/600 in the ink, in the name's type, its chevron only under the pointer or with the keyboard on it.
  const vw = block(".lc-sb-vw");
  assert.match(vw, /height: 28px;/);
  assert.match(vw, /font-size: 15px;/);
  assert.match(vw, /font-weight: 600;/);
  assert.match(vw, /color: var\(--l-ink\);/);
  assert.match(block(".lc-sb-vw > svg"), /opacity: 0;/);
  assert.match(css, /\.lc-sb-vw:is\(:hover, :focus-visible, \[aria-expanded="true"\]\) > svg \{\s*opacity: 1;/);
  assert.match(block(".lc-sb-scroll"), /margin: calc\(8px - var\(--lc-ring\)\)/);
});

// Add-ons and your apps: sidebar-lines-live.test.ts. Security's foot rows: polish-sidebar.test.ts.

test("Everything the old sidebar did is still reachable from the rail and its lists", () => {
  // Where each went with the rail (2026-12-22): read from the list, the rail and App together.
  const all = side + read("Rail.tsx") + read("App.tsx");
  const reach: [string, RegExp][] = [
    ["New session", /if \(at === "code"\) return newSession\(\);/],
    ["Search", /aria-label="Search"[^\n]*onClick=\{p\.onSearch\}/],
    ["the Library", /onClick: p\.onLibrary/],
    ["Inbox", /onClick: p\.onInbox/],
    ["plan usage", /<RailUsage \/>/],
    ["Settings", /onPick=\{pick\(onSettings\)\}/],
    ["Liner Design and Security", /railPlaces\(showBots\)\.map/],
    ["Routines, while they are on", /onClick: p\.onRoutines/],
    ["the Demo, by six taps", /taps\.current\.length < 6/],
    ["a new version of the app", /updates\.dismiss\("app"\)/],
    ["the next session or bot that needs you", /id: "next-needs"/],
    ["the Add-ons page", /onPick=\{pick\(onAddons\)\}/],
    ["a bot's chat, and your first bot", /<BotList current=\{current\} onBot=\{onBot\} onFirst=\{onFirst\} /],
    ["New bot, from the card over the bots", /if \(at === "bots"\) return setPop\(null\), setBotDialog\(\{\}\);/],
    ["each app", /onClick: \(\) => p\.onApp\(a\.id\)/],
    ["Carry on", /carryOpen\.current\?\.\(\)/],
    ["Settled, from the Sessions menu", /pick\("settled"\)/],
    ["the way back from a put-away place", /aria-label="Back to sessions"[^\n]*onClick=\{backToFolders\}/],
    ["Snoozed", /pick\("snoozed"\)/],
    ["Archive", /pick\("archive"\)/],
    ["the sort", /setOrder\("started"\)/],
    ["a new project", /<Row title="Add a project"/],
    ["Add-ons, from ⌘K", /id: "addons", label: "Add-ons"/],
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
  for (const [what, re] of reach) assert.match(all, re, `${what} is no longer reachable`);
});
