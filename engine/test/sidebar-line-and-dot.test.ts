/*
  The sidebar in line and dot (2026-11-27): what the person asked for by name, read from the source. Search in the lights'
  row and New as a row under it (since 2026-12-03), the name at the foot, a session's rich second line, the open row as a
  raised card, Settled in the Sessions menu, and the traffic lights on the top rows' one centre line.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
/** Every block whose selector list is exactly `selector`, joined. */
const block = (css: string, selector: string) => {
  const re = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "g");
  const found = [...css.matchAll(re)].map((m) => m[2]);
  assert.ok(found.length > 0, `no ${selector} block`);
  return found.join("\n");
};
const side = read("Sidebar.tsx");
const list = read("SideList.tsx");
const css = read("app.css");

test("Search is an icon beside Hide in the lights' row, Back and Forward at its end, and New is a row of its own under it", () => {
  // A cleaner top (2026-12-03): no Search field. The head row reads Hide, Search, the drag area, then Back and Forward,
  // and the face's New is the first row under it in the places' shape, its icon and its name.
  const head = side.slice(side.indexOf('<div className="lc-sb-head" data-drag>'), side.indexOf("</div>", side.indexOf('<div className="lc-sb-head" data-drag>')));
  const at = (s: string) => head.indexOf(s);
  for (const kept of ['aria-label="Hide the sidebar"', 'aria-label="Search"', 'aria-label="Back"', 'aria-label="Forward"']) assert.ok(at(kept) >= 0, `${kept} isn't in the lights' row`);
  assert.ok(at('aria-label="Hide the sidebar"') < at('aria-label="Search"') && at('aria-label="Search"') < at('<span className="lc-grow" data-drag />') && at('<span className="lc-grow" data-drag />') < at('aria-label="Back"') && at('aria-label="Back"') < at('aria-label="Forward"'), "the row isn't Hide, Search, the drag area, Back, Forward");
  assert.match(head, /aria-label="Search" title=\{`Search sessions, projects and commands \(\$\{os\.keys\("mod\+k"\)\}\)`\} onClick=\{onSearch\}>\s*<N\.search size=\{16\} \/>/, "Search doesn't open the palette or doesn't name ⌘K");
  const tools = side.slice(side.indexOf('<div className="lc-sb-tools">'), side.indexOf("{faceBody ? (", side.indexOf('<div className="lc-sb-tools">')));
  assert.match(tools, /<button type="button" className="lc-sb-place l-focus" aria-current=\{fresh\.on \? "page" : undefined\} title=\{fresh\.title \?\? fresh\.label\} onClick=\{fresh\.onClick\}>[\s\S]{0,200}?\{fresh\.icon \?\? NEW_ICON\[face\]\}\s*<span>\{fresh\.label\}<\/span>/, "New isn't a row with its icon and name");
  assert.match(side, /\{ label: "New chat", on: homeOn, onClick: \(\) => onNew\(\) \}/, "Code's New row doesn't say New chat");
  assert.doesNotMatch(side, /<span>New (session|chat)<\/span>/, "New chat is still a place row written out of its own");
  // The places follow New right under it, as their own rows stand (lit sheets, 2026-12-12: places 30, one under another); the field's parts are gone from the stylesheet.
  assert.match(css, /\.lc-sb > \.lc-sb-tools \+ \.lc-sb-places \{\s*margin-top: 0;/);
  assert.equal(/\.lc-sb-field\b|\.lc-sb-fs\b|\.lc-sb-fnew\b|\.lc-sb-kcap/.test(css), false, "the old field's parts are still in the stylesheet");
});

test("The name at the foot stays: Liner in ink and the face in grey, the small arrow, Instrument Sans 16/600, with Inbox, the usage ring and Settings beside it", () => {
  const foot = side.slice(side.indexOf('<div className="lc-sb-foot"'), side.indexOf("</nav>", side.indexOf('<div className="lc-sb-foot"')));
  assert.match(foot, /triggerClass="lc-sb-facepick lc-sb-name"/, "the name is no longer the face switch");
  assert.match(foot, /<span className="lc-brand">Liner<\/span>\s*<span className="lc-sb-name-face">\{FACE_NAME\[face\]\}<\/span>\s*<I\.chevD size=\{12\} \/>/);
  for (const f of ['"code"', '"design"', '"security"']) assert.ok(foot.includes(`onFace(${f})`), `the menu can't switch to ${f}`);
  // Pull requests and Issues are one Inbox since board Foot (2026-12-11), and the plan's ring stands beside it in Code.
  assert.match(foot, /onInbox && face === "code"/);
  assert.match(foot, /\{face === "code" && <FootUsage \/>\}/);
  assert.match(foot, /aria-label="Settings and your account"/);
  const name = block(css, ".lc-sb-foot .lc-sb-name");
  assert.match(name, /font-family: var\(--lc-font-name\);/);
  assert.match(name, /font-size: 16px;/);
  assert.match(name, /font-weight: 600;/);
  assert.match(name, /color: var\(--l-ink\);/);
  assert.match(block(css, ".lc-sb-name-face"), /color: var\(--l-ink-3\);/, "the face isn't grey");
  assert.match(css, /--lc-font-name: "Instrument Sans/, "the name's type isn't Instrument Sans");
});

test("A session's row has a rich state line: what it does on the left, blue while it works and amber when it wants you; while you point at it, the tool and where it runs at its end, and a pull request in its state's colour", () => {
  // The order of the facts: who runs it, where (a laptop for this Mac, a branch for a worktree), then the pull request with its mark (the Wall's and Settings' rows still pass one).
  const facts = list.slice(list.indexOf("export function SideFacts("), list.indexOf("\n}\n", list.indexOf("export function SideFacts(")));
  const who = facts.indexOf("<ModelMark kind={model}");
  const branch = facts.indexOf("<I.branch size={12} />");
  const laptop = facts.indexOf("<I.laptop size={12} />");
  const pr = facts.indexOf("<I.pr size={12} />#{pr.number}");
  assert.ok(who > 0 && branch > who && laptop > branch && pr > laptop, "the facts aren't in the board's order: tool, where, pull request");
  assert.match(css, /\.lc-sl-pr\[data-s="open"\] \{\s*color: var\(--l-ok-text\);/, "an open pull request isn't green");
  assert.match(css, /\.lc-sl-pr\[data-s="merged"\] \{\s*color: var\(--lc-merged\);/, "a merged pull request isn't purple");
  // Code's rows pass the tool's mark and where it runs (Code's rows: the pull request is in the words or the card); the words are blue while it works.
  const row = side.slice(side.indexOf("const SessionRow = memo("), side.indexOf("\n});\n", side.indexOf("const SessionRow = memo(")));
  assert.match(row, /const runs = toolOn\(on\.ref, providers\);/, "the row doesn't name the tool that runs it");
  assert.match(row, /<SideFacts model=\{runs\.mark\} modelName=\{runs\.name\} branch=\{t\.worktree\?\.branch\} local=\{!t\.worktree\} \/>/);
  assert.match(row, /const tone = !live \? undefined : appAsk \? "warn" : busy \? "live" : \(prTone \?\? said\.tone\);/, "a working row's words aren't the live blue");
  assert.match(css, /\.lc-sl-sub\[data-tone="live"\] \{\s*color: var\(--lc-blue\);/);
  assert.match(css, /\.lc-sl-sub\[data-tone="warn"\] \{\s*color: var\(--l-warn-text\);/);
  assert.match(css, /\.lc-sl-sub\[data-tone="ok"\] \{\s*color: var\(--l-ok-text\);/, "an open pull request's words aren't green");
  // The title and the time on every row (a flat row's time is on its first line, by the project); the state mark leads the state line, which every row has.
  // Grouped by status (2026-12-05) the model's mark stands before the time's place on the first line (`end`).
  assert.match(list, /<span className="lc-sl-title">\{title\}<\/span>\s*<span className="lc-sl-at">\s*\{end && <span className="lc-sl-mark">\{end\}<\/span>\}\s*\{ago && <span className="lc-sl-ago">\{ago\}<\/span>\}\s*<\/span>\s*<span className="lc-sl-l2">\s*\{mark && <span className="lc-sl-lead">\{mark\}<\/span>\}/);
  assert.match(row, /ago=\{ago\(t\.updatedAt, now\)\}/);
});

test("The open session's row is a flat tint of the ink in both looks, with no ring or lift that reads as glass", () => {
  const plate = block(css, ".lc-sb-plate");
  assert.match(plate, /background: var\(--l-wash-2\);/);
  assert.doesNotMatch(plate, /box-shadow/);
  assert.match(block(css, ".lc-sl-row[data-current]"), /background: var\(--l-wash-2\);/);
  assert.doesNotMatch(block(css, ".lc-sl-row[data-current]"), /box-shadow/);
  assert.doesNotMatch(css, /\[data-theme="dark"\] \.lc-sb-plate/, "the dark look still paints the open row its own colour");
});

test("Settled is in the Sessions menu alone, with no row at the list's foot; The Wall's label says how many on it need you and work", () => {
  // Since 2026-12-03 Code's foot has no Settled row: the Sessions scope menu is where Settled opens.
  assert.doesNotMatch(side, /lc-sb-fset/, "Settled still has a row at the foot");
  assert.match(side, /<Row title="Settled" icon=\{<I\.settle size=\{16\} \/>\} keepIcon end=\{putAwayAll\.settled\} onPick=\{pick\("settled"\)\} \/>/);
  assert.match(side, /const wallLive = onWallNow\.filter\(worksNow\)\.length;/);
  assert.match(side, /aria-label=\{`The Wall\$\{wallWaits \? `, \$\{wallWaits\} \$\{wallWaits === 1 \? "needs" : "need"\} you` : ""\}\$\{wallLive \? `, \$\{wallLive\} working` : ""\}`\}/);
});

test("A project's header in the list is the fold arrow, the name, and folded, its count at the end", () => {
  // The compact header Liner Design and Security still draw (Code's folders are its own: SideCards.tsx, sidebar-rows.test.ts).
  const folder = list.slice(list.indexOf("{compact ? ("), list.indexOf(") : (", list.indexOf("{compact ? (") + 4));
  const arrow = folder.indexOf("<I.chevR size={12} />");
  const name = folder.indexOf('<span className="lc-sl-fold-n">');
  const count = folder.indexOf('<span className="lc-sl-count">');
  assert.ok(arrow > 0 && name > arrow && count > name, "the header isn't arrow, name, then count");
  assert.match(folder, /\{!open && \(\s*<span className="lc-sl-fold-end">/, "an open folder still shows its count");
  assert.doesNotMatch(folder, /icon \?\? <I\.folder/, "every folder still draws a folder icon");
});

test("The traffic lights, the sidebar's top row and the sheet's top row share one centre line, 30 from the window's top", () => {
  const main = readFileSync(new URL("../../desktop/src/main.ts", import.meta.url), "utf8");
  const lights = main.match(/const LIGHTS = \{ x: (\d+), y: (\d+) \};/);
  assert.ok(lights, "no LIGHTS");
  // The buttons are 14 high: their centre is y + 7.
  const centre = Number(lights[2]) + 7;
  const gap = Number(css.match(/\.lc-app \{\s*--lc-gap: (\d+)px;/)?.[1]);
  const head = Number(css.match(/--lc-head: (\d+)px;/)?.[1]);
  assert.equal(centre, gap + head / 2, "the lights aren't on the sheet's top row's centre");
  assert.match(main, /if \(!isMac\) return \{ x: 0, y: 30 \};/, "a window with no lights doesn't report the same line");
  // The sidebar's head (34 high on a Mac, 17 its half) sits on the lights' centre, under the window's gap.
  assert.match(css, /html\[data-native="mac"\] \.lc-sb \{\s*padding-top: max\(0px, calc\(var\(--lc-lights-y, 30px\) - var\(--lc-gap\) - 17px\)\);/);
});

test("With Carry on switched off in Settings the sidebar names it nowhere: the Sessions menu over the list has no Carry on", () => {
  assert.match(side, /import \{[^}]*\bcarryOnOn\b[^}]*\} from "@contracts";/);
  assert.match(side, /const carryOn = useEngine\(\(s\) => carryOnOn\(s\.settings\)\);/, "the sidebar doesn't read the switch");
  // The menu draws its row only while it is on: a count left from before the switch went off must not bring it back.
  const menu = side.slice(side.indexOf('triggerClass="lc-sb-vw"'), side.indexOf("</Pop>", side.indexOf('triggerClass="lc-sb-vw"')));
  assert.match(menu, /\{carryOn && \(\s*<>\s*<Sep \/>\s*<Row\s+title="Carry on"/, "the list's menu still offers Carry on while it is off");
  assert.doesNotMatch(side, /"More: /, "More is still in the sidebar");
  assert.equal((side.match(/title="Carry on"/g) ?? []).length, 1, "Carry on is named somewhere else in the sidebar");
});

test("Design and Security put their own new thing in the New row under the lights as Code does, New design and Start a scan, and keep no separate row for it", () => {
  // The New row is Code's New chat, or the face body's own (SideList.tsx useFieldNew), named and lit as the face says. In
  // Liner Design (2026-12-13) New design and the Library row open one page, and the Library row is the one lit on it.
  assert.match(side, /const fresh: FieldNew \| null = faceBody \? \(face === "design" && faceNew \? \{ \.\.\.faceNew, on: false \} : faceNew\) : \{ label: "New chat", on: homeOn, onClick: \(\) => onNew\(\) \};/);
  assert.match(side, /aria-current=\{faceHomeOn \? "page" : undefined\} aria-label=\{`Library\$\{/, "the Library row isn't lit on its page");
  assert.match(side, /\{fresh && \(\s*<div className="lc-sb-tools">\s*<button type="button" className="lc-sb-place l-focus" aria-current=\{fresh\.on \? "page" : undefined\} title=\{fresh\.title \?\? fresh\.label\}/, "a face's own new thing isn't the New row");
  const security = read("security/Side.tsx");
  assert.match(security, /useFieldNew\(\{ label: "Start a scan", on: !away && page\.kind === "start", onClick: \(\) => goSecurity\(\{ kind: "start" \}\) \}\);/, "Security doesn't put Start a scan in the field, lit on its page");
  assert.doesNotMatch(security, /<span>Start a scan<\/span>/, "Security still has a Start a scan row of its own");
  // Liner Design's sidebar body is its list of designs since 2026-12-02 (Drawer.tsx), which says New design for the field.
  const design = read("design/Drawer.tsx");
  // Since board 6 (FACES-20) New design opens the page where you say what to draw, as New chat opens Code's Home: the Library, at its top.
  assert.match(design, /useFieldNew\(\{ label: "New design", title: "New design: say what to draw", onClick: \(\) => openLibrary\("top"\) \}\);/, "Design doesn't put New design in the field");
  assert.doesNotMatch(design, /<span>New design<\/span>/, "Design still has a New design row of its own");
  // ⌘N is each face's row 1 (App.tsx's "new" goes by the face): the Library at its top with the box focused, Start a scan, or a new session.
  assert.match(read("App.tsx"), /if \(name === "new"\) getFace\(\) === "design" \? [^\n]*openLibrary\("top"\)[^\n]*getFace\(\) === "security" \? [^\n]*goSecurity\(\{ kind: "start" \}\)[^\n]*: newSession\(\);/);
});

test("A session's row shows no count of lines left not committed: its second line says how many files, and Changes says the lines", () => {
  // The owner, 2026-11-28, with a column of rows reading "+1231 −0", "+1035 −1", "+51 −0": "remove changes code".
  assert.doesNotMatch(side, /linesLine|openLines\(/, "the sidebar still reads each session's lines");
  assert.doesNotMatch(side, /lines=\{/, "a row is still handed its lines");
  const facts = list.slice(list.indexOf("export function SideFacts("), list.indexOf("\n}\n", list.indexOf("export function SideFacts(")));
  assert.doesNotMatch(facts, /lc-sl-lines|lines\./, "the row's facts still draw a count of lines");
  assert.equal(css.includes(".lc-sl-lines"), false, "the count's styles are still in the stylesheet");
  // The pull request's number stays where it was.
  assert.match(facts, /<I\.pr size=\{12\} \/>#\{pr\.number\}/);
});

test("A put-away place's back row goes back to the folders, and grouping by status is a choice of its own, never a view", () => {
  // By status is how the first view groups (lc:sb-group), so "status" is not a view and one stored from the old list reads as the folders.
  assert.match(side, /useStored<View>\("lc:sb-list", "folder", \["folder", "addons", "snoozed", "settled", "archive"\]\)/);
  // Add-ons kept from before reads as the folders where there is no Add-ons page to show.
  assert.match(side, /const view: View = kept === "addons" && !onAddons \? "folder" : kept;/);
  assert.match(side, /const backToFolders = \(\) => \(\(focusNext\.current = "\.lc-sb-vw"\), setView\("folder"\)\);/);
  assert.match(side, /<button type="button" className="lc-ib lc-sb-backb l-focus" aria-label="Back to sessions" title="Back to sessions" onClick=\{backToFolders\}>\s*<I\.chevL size=\{16\} \/>/);
  // "‹ Settled 12", "‹ Snoozed 2", "‹ Archive".
  assert.match(side, /<span>\{PUT_AWAY\[away\]\}<\/span>/);
});

test("A project's tile letters follow one rule wherever they are drawn: two words give their first letters, one word its first two, in any script", async () => {
  const { tileLetters } = await import("../../ui/src/app/letters.ts");
  assert.equal(tileLetters("Liner Code"), "LC");
  assert.equal(tileLetters("foreshore"), "FO");
  assert.equal(tileLetters("liner-code"), "LC");
  assert.equal(tileLetters("linercode.dev"), "LD");
  assert.equal(tileLetters("linerCode"), "LC");
  assert.equal(tileLetters("Überall"), "ÜB");
  assert.equal(tileLetters("東京 アプリ"), "東ア");
  assert.equal(tileLetters("😀app"), "😀A");
  assert.equal(tileLetters(""), "?");
  assert.equal(tileLetters(" - "), "?");
  // Home's chip, the session's top row and the sidebar's card all take it, and none keeps a rule of its own.
  for (const file of ["Home.tsx", "Session.tsx", "SideCards.tsx"]) {
    const src = read(file);
    assert.match(src, /import \{ tileLetters \} from "\.\/letters";/, `${file} doesn't use the shared letters`);
    assert.doesNotMatch(src, /function (tileOf|badgeLetters)\(|const tileLetters = /, `${file} keeps letters of its own`);
  }
});

test("The face menu at the sidebar's foot shows each face's line whole at the sidebar's 240: Sessions in your projects, Frames drawn with an agent, Findings and scans", () => {
  const foot = side.slice(side.indexOf('<div className="lc-sb-foot"'), side.indexOf("</nav>", side.indexOf('<div className="lc-sb-foot"')));
  for (const line of ["Sessions in your projects", "Frames drawn with an agent", "Findings and scans"]) assert.ok(foot.includes(`<small>${line}</small>`), `"${line}" is gone or shortened`);
  // The room the line has, from the parts round it: the menu (222 inside the 240 sidebar, 4 in), the row's insets, the tile, the gaps and the chosen row's tick.
  const px = (v: string) => v.split(/\s+/).map((x) => Number.parseFloat(x));
  const opt = block(css, ".lc-face-opt");
  const [, right, , left] = px(opt.match(/padding: ([^;]+);/)![1]);
  const gap = px(opt.match(/gap: ([^;]+);/)![1])[0];
  const tile = px(block(css, ".lc-face-tile").match(/width: ([^;]+);/)![1])[0];
  const tick = Number(foot.match(/face === "code" && <I\.check size=\{(\d+)\} \/>/)![1]);
  const room = 222 - 4 * 2 - left - right - tile - gap * 2 - tick;
  // "Sessions in your projects" at 12px Inter, the wider face the interface falls back to where there is no SF (120 in SF),
  // measures 142 in the build (the longest of the three that sits beside the tick).
  assert.ok(room >= 142, `the first row's line has ${room}px, and needs 142`);
});

test("The empty list is the one empty state at the left: its own small icon, what is missing, one sentence, and at most one small button", () => {
  // The one empty state since board 2 topic 4 (system.tsx Empty): one action at most, its button the part's own.
  const none = side.slice(side.indexOf("const none = ("), side.indexOf(";\n", side.indexOf("const none = (")));
  assert.match(none, /<Empty className="lc-sb-none" align="left" icon=\{icon\} title=\{what\} line=\{how\} action=\{next\} \/>/);
  assert.doesNotMatch(none, /<button|data-kind="ink"/, "the empty list draws a button of its own");
  assert.match(side, /none\(<I\.compose size=\{16\} \/>, "No sessions yet", "A session you start shows up here\.", \{ label: "New chat"/);
  assert.doesNotMatch(side, /none\(<I\.[a-z]+ size=\{20\}/, "an empty list's icon is still the big one");
});

test("The face's word at the foot keeps its tails: cut to an ellipsis on a line taller than its letters, so the g of Design and the y of Security are not clipped", () => {
  const footCss = readFileSync(new URL("../../ui/src/app/sidebar-foot.css", import.meta.url), "utf8");
  const face = block(footCss, ".lc-sb-foot .lc-sb-name-face");
  assert.match(face, /overflow: hidden;/);
  const lh = /line-height: ([\d.]+);/.exec(face);
  assert.ok(lh && Number(lh[1]) >= 1.3, "the face's line is as short as its letters, and the clip cuts the tails off");
});

test("A design row's three dots stand in the model mark's place on the facts' line, clear of the state mark that ends the name's line", () => {
  const drawer = readFileSync(new URL("../../ui/src/app/design/drawer.css", import.meta.url), "utf8");
  const more = block(drawer, ".ld-dr-more");
  const end = block(drawer, ".ld-dr-end");
  assert.match(end, /right: 12px;/);
  assert.match(end, /bottom: 9px;/);
  // The mark is 14 square and the button 24: 5 further out on each side puts one's middle on the other's.
  assert.match(more, /right: 7px;/);
  assert.match(more, /bottom: 4px;/);
  assert.equal(/top: 50%/.test(more), false, "the three dots are in the row's middle again, under the name's state mark");
});
