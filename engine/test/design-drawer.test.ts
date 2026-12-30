/*
  Liner Design's sidebar after the redraw of 2026-12-13 (the owner's "build it as shown"; before it, board A of 2026-12-02):
  the sidebar body is your recent designs as two-line rows with a picture, under Code's own places with the Library first
  among them; every design is in the Library, the face's first page. The design's lean, pages and layers and the open tabs
  are not in it; pictures of a design's frames cost what the Browser panel taught. The parts are component markup, so the
  wiring is read from the files as written (precedent: sidebar-lines-live.test.ts).
  Run with `node --test engine/test/design-drawer.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
/** One region of a file, from its marker to the next marker. */
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};
/** The code without its comments, so words in a comment never pass or fail a check. */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}|\/\/[^\n]*/g, "");
const app = read("App.tsx");
const side = read("Sidebar.tsx");
const drawer = read("design/Drawer.tsx");
const css = read("design/drawer.css");
const lib = read("design/Library.tsx");
const home = read("design/DesignHome.tsx");

test("Liner Design's list stands under New design, which opens its Library at its top, and every design is a press away", () => {
  // The rail (2026-12-22): the places left the list, so Design's own Library is reached from New design, the heading's menu and the list's end.
  assert.match(read("rail-rules.ts"), /design: "New design"/);
  assert.match(app, /if \(at === "design"\) openLibrary\("top"\);/);
  assert.match(drawer, /<Row title="Every design" note="In the Library"[^\n]*openLibrary\("list"\)/);
  assert.match(drawer, /className="lc-sb-more lc-sb-stop l-focus" onClick=\{\(\) => openLibrary\("list"\)\}/);
  assert.match(side, /<div className="lc-sb-design">\{place === "design" \? p\.design : p\.security\}<\/div>/);
  // New is lit in words only while that page shows.
  assert.match(app, /newOn=\{view\.kind === "home" && !settings && \(face === "code" \|\| \(face === "design" && designTabs\.at === HOME_TAB\)\) \? face : null\}/);
  // The count comes from the one design.all the list reads.
  assert.match(drawer, /setDesignCount\(l\.reduce\(\(n, x\) => n \+ x\.files\.length, 0\)\);/);
});

test("The Design sidebar holds only recent designs, under their projects' folders: no open-design tabs and no lean, pages or layers", () => {
  const live = code(app);
  assert.doesNotMatch(live, /OpenDesigns|DesignSide|DesignFiles/, "the open tabs, the design's layers or Design Home's list are still in the sidebar");
  assert.match(app, /const DesignList = early\(\(\) => import\("\.\/design\/Drawer"\)\.then\(\(m\) => m\.DesignDrawer\)\);\nconst DesignDrawer = DesignList\.View;/);
  // Open as the list or as a pop-up (the rail, 2026-12-22), and told when neither shows, and when another face's page is on the sheet.
  assert.match(span(app, "design={", "security={"), /<DesignDrawer shown=\{\(sidebar \|\| pop === "design"\) && !settings\} away=\{face !== "design" \|\| !keptOnFaceChange\(view\.kind\)\} \/>/, "the drawer isn't Design's list, or isn't told when it is out of sight");
  assert.match(drawer, /const at = away \? HOME_TAB : tabAt;/, "a design is lit while a session is on the page");
  assert.doesNotMatch(read("design/Tabs.tsx"), /export function OpenDesigns/, "the open designs are still listed as a group");
  assert.doesNotMatch(code(drawer), /DesignSide|Layers|CardLive/, "the drawer draws the design's own column");
  // Folders and rows are Code's own parts (2026-12-25), by folder until you pick No folders, and those on their own under one folder.
  assert.match(drawer, /useKept<GroupBy>\("ld:sb-group", "folder", isGroupBy\)/);
  assert.match(drawer, /<FolderLabel\s+key=\{id\}\s+data-fd=\{id\}/);
  assert.match(drawer, /const folderName = \(e: Entry\) => \(e\.folder === OWN \? "On their own" : e\.project\.name\);/);
  // The one working mark, in step with every other, and what its session wants is said by Code's own rule, else the computer it is on.
  const row = span(drawer, "function SideDesign(", "/**\n  Liner Design's list.");
  assert.match(row, /<SideSign state=\{line\.sign\}[^\n]* size=\{14\} \/>/);
  assert.match(row, /s && \(s\.turns > 0 \|\| busy\) \? rowLine\(s, rowWords\(s,/);
  assert.match(row, /\{ sign: "problem", text: "Can't be read", tone: "danger" \}/);
  // Its facts, which the row has no room for, are in its tooltip, and what checks found with them.
  assert.match(row, /title=\{e\.code \? [^\n]*`\$\{f\.title\}: \$\{facts\}`\}/);
  assert.match(row, /const facts = `\$\{factsOf\(e, build\)\}\$\{fix > 0 \? ` · \$\{fix\} to fix` : ""\}`;/);
});

test("The tabs stay without a list: the top row's title menu and ⌃Tab, in the order Recent sorts them", () => {
  assert.match(read("design/Shell.tsx"), /useTabKeys/, "⌃Tab isn't heard");
  assert.match(drawer, /const active = entries\.filter\(\(e\) => !e\.settled \|\| e\.k === at\)\.sort\(bySort\(sort\)\);/);
  assert.match(drawer, /const listOrder = \(byFolder \? inFolders\(active\)\.flatMap\(\(x\) => x\.entries\) : active\)\.map\(\(e\) => e\.k\)\.join\("\\n"\);/, "the order ⌃Tab follows isn't the sidebar's");
});

test("In the Library's list a design is one row on two lines: its picture, its name with the moving mark while it works, its facts or what it asks, the model's mark at the end", () => {
  const row = span(drawer, "export function DesignRow(", "/** A design a Code session drew, not brought in yet");
  assert.match(row, /<Thumb cwd=\{project\.path\} f=\{f\} live=\{live\} \/>/);
  assert.match(row, /<span className="ld-dr-l1">/);
  assert.match(row, /<span className="ld-dr-l2" data-tone=\{said\?\.tone\}>/);
  // The moving mark while its session works, on the open design too; a quiet one for news.
  assert.match(row, /const sign = busyNow \? <SideMark state="working" size=\{16\} label=/);
  // Line two: what its session asks, else its facts ("10 frames · 2 ahead", "5 pictures").
  assert.match(row, /const asks = Boolean\(s && e\.live && asksYou\(s\) && needsYou\(s, now\)\);/);
  assert.match(row, /\{said\?\.text \?\? \(fix > 0 \?[^\n]*: factsOf\(e, build\)\)\}/);
  assert.match(row, /<WhoMark s=\{s\} \/>/, "the model's mark isn't at the row's end");
  // The open design is the current row, the flat plate Code's open row has.
  assert.match(row, /data-current=\{current \|\| undefined\}/);
  assert.match(css, /\.ld-dr-row\[data-current\] \{\s*background: var\(--lc-plate\);/);
  // Live by Code's own rule.
  assert.match(drawer, /live: Boolean\(s && liveNow\(s, now\)\)/);
  // ⌘1 to ⌘9 click the row itself (App.tsx): it opens as its name does.
  assert.match(app, /if \(row\.dataset\.designTab \|\| row\.dataset\.bot \|\| row\.dataset\.group\) row\.click\(\);/);
  assert.match(row, /onClick=\{\(ev\) => ev\.target === ev\.currentTarget && !renaming && openDesign\(project, f\)\}/);
});

test("A design's facts: its frames or, for pictures only, its pictures, then how many screens are ahead of their code or that it is built", () => {
  const facts = span(drawer, "export function factsOf(", "\n}\n");
  assert.match(facts, /const what = f\.frames \? plural\(f\.frames, "frame"\) : f\.pictures \? plural\(f\.pictures, "picture"\) : "Empty";/);
  assert.match(facts, /return b\?\.ahead \? `\$\{what\} · \$\{b\.ahead\} ahead` : b\?\.built \? `\$\{what\} · built` : what;/);
  // Build facts only for a design in a project, only while it is in view.
  assert.match(drawer, /const build = useBuild\(project\.path, f, inView && e\.folder !== OWN && !e\.code\);/);
  assert.match(drawer, /x\.state === "design-ahead"/);
});

test("Recent shows as many designs as fit, eight at most, the open one always among them, then All N designs, which opens the Library at its list", () => {
  assert.match(drawer, /const MOST = 8;/);
  // A row is as high as the list draws it, compact or not (tab-titles.test.ts).
  assert.match(drawer, /const rowH = rowHeight\(look, !byFolder\);/);
  // A folder's label takes room too, and a folded one's designs take none.
  assert.match(drawer, /fit < Math\.min\(MOST, found\.length\)/);
  assert.match(drawer, /left -= !byFolder \? rowH : \(seen\.has\(folder\) \? 0 : FOLDER_H \+ \(seen\.size \? FOLDER_GAP : 0\)\) \+ \(shut\.includes\(folder\) \? 0 : rowH\);\s*if \(left < 0 && fit >= FEWEST\) break;/);
  assert.match(drawer, /if \(openOne && !rows\.includes\(openOne\)\) rows = \[\.\.\.rows\.slice\(0, fit - 1\), openOne\];/);
  assert.match(drawer, /<button type="button" className="lc-sb-more lc-sb-stop l-focus" onClick=\{\(\) => openLibrary\("list"\)\} onKeyDown=\{listArrows\}>/);
  // A settled design leaves Recent, unless it is open; the Library has a Settled filter while there are some.
  assert.match(lib, /settled: \(e\) => e\.settled,/);
  assert.match(lib, /\.\.\.\(settled \? \[\{ id: "settled" as const, label: "Settled", n: settled \}\] : \[\]\)/);
});

test("Design's title has View with its order, its filter and its groups, and ··· with a new design in a folder and every design", () => {
  const head = span(drawer, "<TitleEnds>", "</TitleEnds>");
  assert.match(head, /<ViewMenu\s+place="design"/);
  for (const r of ['title="Sort"', 'title="Filter"', 'title="Group"', 'title="Every design" note="In the Library"', 'title="On its own"']) assert.ok(head.includes(r), `the title's menus have no ${r}`);
  for (const w of ["Last changed", "Name", "Folders", "None"]) assert.ok(drawer.includes(`title: "${w}" }`), `View has no ${w}`);
  assert.equal((head.match(/<TitleMenu /g) ?? []).length, 1, "the title has more than one ···");
  assert.match(head, /<SubMenu title="New design in a folder"/, "··· has no way to start a design in a folder");
  assert.match(head, /newDesign\(\{ projectId: p\.id \}\)/, "··· can't make a design in a project");
});

test("Pictures are cheap: no origin and no scripts, CSS zoom and never a transform, only what is in view, a cap, none while hidden", () => {
  const framed = span(drawer, "export function Framed(", "\n}\n");
  assert.match(framed, /sandbox=""/, "a picture's frame may run scripts or has an origin");
  assert.match(framed, /const zoom = width \/ page\.w;/, "a picture isn't scaled by zoom");
  assert.doesNotMatch(code(framed), /transform|scale\(/, "a picture is scaled by a transform");
  assert.doesNotMatch(code(css), /transform/, "the drawer's sheet transforms something");
  // In the Library the rule is for its pictures: the row of ideas above them may lift an icon and move a line of text.
  for (const [, sel, body] of code(read("design/library.css")).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/\.ld-lib-(?:cover|frames?|shots|card|pick)\b/.test(sel)) assert.doesNotMatch(body, /transform/, `the Library's pictures are transformed by ${sel.trim()}`);
  }
  assert.match(drawer, /\{live && page && <Framed page=\{page\} width=\{TW\} \/>\}/, "a row out of view still holds an iframe");
  assert.match(drawer, /export const MAX_COVERS = 12;/);
  // The list beside the rail holds no page at all, shown or hidden, and reads a design's facts only while it shows.
  const beside = span(drawer, "function SideDesign(", "\n}\n") + span(drawer, "export function DesignDrawer(", "\n}\n");
  assert.doesNotMatch(beside, /Thumb|Framed|iframe|DesignRow/, "a design beside the rail holds a page");
  assert.match(beside, /inView=\{shown\}/);
  assert.match(lib, /const live = new Set\(items\.filter\(\(e\) => inView\.has\(e\.k\)\)\.slice\(0, MAX_COVERS\)\.map\(\(e\) => e\.k\)\);/, "covers out of view hold pages");
  assert.match(lib, /new IntersectionObserver\(/);
  // Read only as they come into view, a few at a time, and kept by when the design last changed.
  assert.match(drawer, /const AT_ONCE = 3;/);
  assert.match(drawer, /const key = live && f\.thumb && !f\.unreadable \? `\$\{cwd\}\\n\$\{f\.id\}\\n\$\{f\.thumb\}\\n\$\{f\.updated\}` : null;/);
  assert.match(drawer, /rpc\("canvas\.open", \{ cwd, file, peek: true \}\)/, "a picture's read isn't a look only");
  assert.match(drawer, /rpc\("canvas\.frame\.read", \{ cwd, file, frame: f\.id, peek: true \}\)/);
  // A cover reads at most three frames, as the board lays them out.
  assert.match(drawer, /if \(tall\.length\) return tall\.slice\(0, 3\);/);
});

test("The open design's row says what its checks found in quiet words, only while they are on, never as an amber dot, and a row says no time", () => {
  assert.doesNotMatch(code(drawer), /\bago\(/, "a row says a time");
  assert.match(drawer, /import \{ useChecks, useChecksOn, toFix \} from "\.\/checks";/);
  assert.match(drawer, /fix=\{e\.k === at && checksOn && checksFile === e\.f\.id \? toFixNow : 0\}/, "the row says checks with the checks off, or on a design they didn't run for");
  assert.match(drawer, /fix > 0 \? `\$\{factsOf\(e, build\)\} · \$\{fix\} to fix` : factsOf\(e, build\)/, "the facts line doesn't say what is to fix");
  assert.doesNotMatch(code(drawer) + code(css), /ld-dr-warn/, "the amber warn dot is still drawn");
  // Design's own Library keeps its icon in the list's menu; the whole app's Library is the rail's stack (2026-12-22).
  assert.match(read("icons.tsx"), /library: n\(set\.Library\),/);
  assert.match(drawer, /<N\.library size=\{16\} \/>/);
});

test("Every action a design had stays on its ··· and right-click, in the sidebar and on the Library's cards alike", () => {
  const menu = span(drawer, "<ContextMenu at={m ?", "</ContextMenu>");
  for (const r of ['title="Open"', 'title="Rename"', "title={`Show in ${os.fileManager}`}", 'title="Build in a project"', 'title="Stop it"', 'title="Remove"', 'title="Delete"', 'title="Settle"', 'title="Bring it back"']) assert.ok(menu.includes(r), `the menu has no ${r}`);
  // The menu's own chooser since every pop-up took one shape (2026-12-25).
  assert.match(menu, /<ProjectQuickPick/, "Build in a project can't choose where");
  assert.match(menu, /rpc\("design\.unremove"/, "Delete has no Undo");
  assert.match(drawer, /onContextMenu=\{\(ev\) => \(ev\.preventDefault\(\), menu\.menuAt\(project, f, ev\.clientX, ev\.clientY\)\)\}/);
  assert.match(drawer, /onDoubleClick=\{\(\) => menu\.setRenaming\(k\)\}/);
  // The Library's cards open the same menu, from their ··· and a right-click.
  assert.match(lib, /const menu = useDesignMenu\(sessions\);/);
  assert.match(lib, /menu\.menuAt\(project, f, ev\.clientX, ev\.clientY\)/);
  assert.match(lib, /menu\.fromButton\(project, f, ev, "\.ld-lib-card"\)/);
});

test("The Library replaces Design Home: the box a little above the middle, the ways to start under it, then Your designs as cards with a sticky heading", () => {
  assert.match(read("design/Shell.tsx"), /if \(!tab \|\| !project\) return <DesignHome /, "the face's first page isn't the Library");
  assert.match(home, /<span className="ld-lib-crumb">Library<\/span>/);
  assert.match(home, /<YourDesigns root=\{page\} head=\{head\} \/>/);
  for (const w of ["From a screenshot", "From the running app", "From a brand or a site", "Pictures only", "Empty canvas"]) assert.ok(home.includes(w), `no ${w} under the box`);
  const libCss = read("design/library.css");
  assert.match(libCss, /\.ld-lib-ask \{\s*width: min\(680px, calc\(100% - 48px\)\);/);
  assert.match(libCss, /\.ld-lib-h \{\s*position: sticky;\s*top: 0;/);
  assert.match(libCss, /grid-template-columns: repeat\(auto-fill, minmax\(196px, 1fr\)\);\s*gap: 30px 16px;/);
  for (const c of ['"all"', '"project"', '"own"', '"pictures"']) assert.ok(lib.includes(`id: ${c}`), `no filter ${c}`);
  // Library and All N designs open it at Your designs; New design at its top with the box focused.
  assert.match(home, /el\.scrollTop = head\.current\.offsetTop;/);
  assert.match(home, /el\.querySelector<HTMLTextAreaElement>\("\.ld-lib-ask textarea"\)\?\.focus\(\{ preventScroll: true \}\);/);
});

test("The open design's row and card take its new pictures once editing rests, since only the engine counts what its assets/ holds", () => {
  // A picture run saves pictures and says canvas.changed with no frame changed; touchOpen patched frames only, so "5 pictures" and the Pictures filter stayed old.
  const touch = span(drawer, "function touchOpen(", "\n}\n");
  assert.match(touch, /listed = next;\s*listFns\.forEach\(\(f\) => f\(\)\);\s*relist\(\);\s*\}, IDLE\);/, "the open design's pictures and shots are never read again after it rests");
  assert.match(drawer, /if \(e\.gone === undefined && e\.cwd === s\.cwd && e\.file === s\.file\?\.id\) touchOpen\(e\.cwd, e\.file, e\.at\);/);
  // The Drawing tag on a cover is drawn in the app's tokens, never a literal colour.
  const tag = read("design/library.css").slice(read("design/library.css").indexOf(".ld-lib-tag {"));
  assert.doesNotMatch(tag.slice(0, tag.indexOf("}")), /rgb\(|#[0-9a-f]{3}/i, "the Drawing tag keeps a literal colour");
});
