/*
  Liner Design's sidebar after board A of 2026-12-02 ("the design lives on the sheet"): the sidebar body is only your designs,
  drawn the way Code lists its sessions, under Code's own places; the design's lean, pages and layers and the open tabs are
  not in it; thumbnails of a design's first frame cost what the Browser panel taught. The parts are component markup, so
  the wiring is read from the files as written (precedent: sidebar-lines-live.test.ts).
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

test("The Design sidebar shows Code's places, the same group Code draws, under New design, which opens Design Home", () => {
  // One group, defined once and drawn in both faces: Code's list and Liner Design's body each put it under the field.
  assert.equal((side.match(/<div className="lc-sb-places">/g) ?? []).length, 1, "the places are drawn twice");
  assert.match(side, /const places = \(onWall \|\| onAddons \|\| ROUTINES_ON\) && \(/);
  const branch = span(side, "{faceBody ? (", ") : (");
  assert.match(code(branch), /\{places\}\s*<div className="lc-sb-design" data-face=\{face\}>\{faceBody\}<\/div>/, "Liner Design's body isn't under the places");
  // Board 6 (FACES-20): no Home row of its own; New design opens Design Home and is lit while it shows, as New chat is on Code's Home.
  const places = span(side, "const places = ", "const out = (");
  assert.doesNotMatch(code(places), /<span>Home<\/span>/, "Liner Design still has a Home row besides New design");
  assert.match(side, /face === "design" && faceNew \? \{ \.\.\.faceNew, on: faceHomeOn \} : faceNew/);
  assert.match(drawer, /useFieldNew\(\{ label: "New design", title: "New design: say what to draw", onClick: \(\) => showTab\(HOME_TAB\) \}\)/);
  assert.match(app, /faceHomeOn=\{face === "design" && \(view\.kind === "home" \|\| view\.kind === "session"\) && !settings && designTabs\.at === HOME_TAB\}/);
  // Add-ons in Liner Design opens the page: its body has no place for the list of your apps.
  assert.match(side, /const ownApps = !faceBody && Boolean\(onApp\) && pages\.length > 0;/);
});

test("The Design sidebar holds only your designs: no open-design tabs and no lean, pages or layers", () => {
  const live = code(app);
  assert.doesNotMatch(live, /OpenDesigns|DesignSide|DesignFiles/, "the open tabs, the design's layers or Design Home's list are still in the sidebar");
  assert.match(app, /const DesignDrawer = lazyAgain\(\(\) => import\("\.\/design\/Drawer"\)\.then\(\(m\) => m\.DesignDrawer\)\);/);
  assert.match(span(app, "faceBody={", "faceHomeOn="), /<DesignDrawer shown=\{sidebar && !settings\} \/>/, "the drawer isn't the Design face's body, or isn't told when the sidebar hides");
  assert.doesNotMatch(read("design/Tabs.tsx"), /export function OpenDesigns/, "the open designs are still listed as a group");
  assert.doesNotMatch(read("design/DesignHome.tsx"), /export function DesignFiles/, "Design Home still has its own list of designs");
  assert.doesNotMatch(code(drawer), /DesignSide|Layers/, "the drawer draws the design's own column");
});

test("The tabs stay without a list: the top row's title menu and ⌃Tab, in the order the sidebar groups them", () => {
  const tabs = read("design/Tabs.tsx");
  assert.match(tabs, /export function TabTitle\(\)/);
  assert.match(tabs, /export function useTabKeys\(\)/);
  assert.match(read("design/Shell.tsx"), /useTabKeys/, "⌃Tab isn't heard");
  assert.match(tabs, /laidOut\(list, readKept\(VIEW_KEY, "folder", isView\), threads, projects\)\.order/);
  assert.match(drawer, /useKept<View>\(VIEW_KEY, "folder", isView\)/, "the sidebar's Group by isn't the one ⌃Tab follows");
});

test("A design is drawn with Code's parts: folders on a line, a live design a card answered in place, the open one the current row", () => {
  assert.match(drawer, /import \{ CardLive, FolderLabel, LineRow \} from "\.\.\/SideCards";/);
  assert.match(drawer, /import \{ foldedMark, liveNow, QUIET_MARKS, stopOf \} from "\.\.\/side-folders\.ts";/);
  const row = span(drawer, "const row = (e: Entry", "/** One folder on a line");
  // Live by Code's own rule, a card where it stands with its answer gate (card-live.ts through CardLive), else a quiet line.
  assert.match(drawer, /live: Boolean\(s && liveNow\(s, now\)\)/);
  assert.match(row, /shape=\{card \? "card" : "quiet"\}/);
  assert.match(row, /third=\{card && s \? <CardLive t=\{s\} working=\{busyNow\} title=\{f\.title\} \/> : undefined\}/);
  assert.match(row, /const current = k === at;/);
  assert.match(row, /current=\{current\}/);
  // Folders: On its own first, a folded one says what waits inside with one mark, as Code's do.
  assert.match(drawer, /out\.sort\(\(a, b\) => Number\(b\.id === OWN\) - Number\(a\.id === OWN\)\);/);
  const folder = span(drawer, "const folder = (fd:", "// By status:");
  assert.match(folder, /const waits = foldedMark\(/);
  assert.match(folder, /what="designs"/);
  assert.match(folder, /\{open \? fd\.items\.map\(\(e\) => row\(e, "line"\)\) : null\}/, "a folded folder's rows are still built");
  // ⌘1 to ⌘9 open a design's row as a press does, a tab or not.
  assert.match(app, /if \(row\.dataset\.designTab\) \(row\.querySelector<HTMLElement>\("\.lc-sb-ln-p"\) \?\? row\)\.click\(\);/);
});

test("The list header is the shape of Code's Sessions: Designs with its menu, and ··· with Group by, sort, Thumbnails and a new design in a folder", () => {
  const head = span(drawer, '<div className="lc-sb-lrow">', "{filtering && (");
  assert.match(head, /triggerClass="lc-sb-vw"/);
  assert.match(head, /<span>Designs<\/span>/);
  for (const r of ["Active designs", "Settled", "Filter designs", "Folder", "Status", "Last changed", "Name", "Thumbnails", "On its own"]) assert.ok(head.includes(`title="${r}"`), `the header menus have no ${r}`);
  // One New design control in the list (the polish build, 2026-12-04): the head keeps only ···, which holds "in a folder".
  assert.equal((head.match(/triggerClass="lc-ib lc-sb-lopt"/g) ?? []).length, 1, "the header has more than ··· at its end");
  assert.match(head, /<SubMenu title="New design in a folder"/, "··· has no way to start a design in a folder");
  assert.match(head, /newDesign\(\{ projectId: p\.id \}\)/, "··· can't make a design in a project");
});

test("Thumbnails are cheap: no origin and no scripts, CSS zoom and never a transform, only rows in view, twelve at most, none while hidden", () => {
  const thumb = span(drawer, "function Thumb(", "/** Built and in step");
  assert.match(thumb, /sandbox=""/, "a thumbnail's frame may run scripts or has an origin");
  assert.match(thumb, /zoom: TW \/ page\.w/, "a thumbnail isn't scaled by zoom");
  assert.doesNotMatch(code(thumb), /transform|scale\(/, "a thumbnail is scaled by a transform");
  assert.doesNotMatch(code(css), /transform/, "the drawer's sheet transforms something");
  assert.match(thumb, /\{live && page && \(\s*<iframe/, "a row out of view still holds an iframe");
  assert.match(drawer, /const MAX_THUMBS = 12;/);
  assert.match(drawer, /const liveThumbs = new Set\(shown \? lastOrder\.current\.filter\(\(k\) => inView\.has\(k\)\)\.slice\(0, MAX_THUMBS\) : \[\]\);/);
  assert.match(drawer, /new IntersectionObserver\(/);
  assert.match(drawer, /if \(!root \|\| !shown\) return;/, "rows are watched while the sidebar is hidden");
  // Read only as they come into view, a few at a time, and kept by when the design last changed.
  assert.match(drawer, /const AT_ONCE = 3;/);
  assert.match(thumb, /const key = live && f\.thumb && !f\.unreadable \? `\$\{cwd\}\\n\$\{f\.id\}\\n\$\{f\.thumb\}\\n\$\{f\.updated\}` : null;/);
  assert.match(drawer, /rpc\("canvas\.open", \{ cwd, file, peek: true \}\)/, "a thumbnail's read isn't a look only");
  assert.match(drawer, /rpc\("canvas\.frame\.read", \{ cwd, file, frame: f\.id, peek: true \}\)/);
  // Clipped square: a rounded clip round a page costs a pass a frame.
  const box = span(css, ".ld-dr-th {", "}");
  assert.match(box, /overflow: hidden;/);
  assert.doesNotMatch(box, /border-radius/, "the thumbnail's clip is round");
  // Off, a design is the plain line Code draws.
  assert.match(drawer, /const thumb = thumbs && !card;/);
  assert.match(drawer, /const stop = thumb \? "mark" : stopOf\(\{ card, mark \}\);/);
});

test("A row says no time and no count, and its one quiet sign is said once: the warn dot only while the checks are on", () => {
  const live = code(drawer);
  assert.doesNotMatch(live, /\bago\(|plural\(f\.frames|"frame"\)/, "a row says a time or a count of frames");
  assert.doesNotMatch(code(read("design/Tabs.tsx")), /No frames yet|plural\(n, "frame"\)/, "a design's words still count its frames");
  assert.match(drawer, /import \{ useChecks, useChecksOn, toFix \} from "\.\/checks";/);
  assert.match(drawer, /fix=\{current && checksOn && checksFile === f\.id \? toFixNow : 0\}/, "the warn dot shows with the checks off, or on a design they didn't run for");
  const sign = span(drawer, "function EndSign(", "\n}\n");
  assert.ok(sign.indexOf("if (mark)") < sign.indexOf("if (fix > 0)") && sign.indexOf("if (fix > 0)") < sign.indexOf("if (built)"), "more than one sign, or in another order");
  // Built is read for a design in a project only, while its row is in view.
  assert.match(sign, /useBuilt\(cwd, f, inProject && inView && !mark && !fix\)/);
});

test("Every action Design Home's list of designs had stays on a design's ··· and right-click, and Settled is one quiet row at the foot", () => {
  const menu = span(drawer, "<ContextMenu at={m ?", "</ContextMenu>");
  for (const r of ['title="Open"', 'title="Rename"', "title={`Show in ${os.fileManager}`}", 'title="Build in a project"', 'title="Stop it"', 'title="Remove"', 'title="Delete"', 'title="Settle"', 'title="Bring it back"']) assert.ok(menu.includes(r), `the menu has no ${r}`);
  assert.match(menu, /<ProjectChooser/, "Build in a project can't choose where");
  assert.match(menu, /rpc\("design\.unremove"/, "Delete has no Undo");
  assert.match(drawer, /onContextMenu=\{\(ev\) => \(ev\.preventDefault\(\), menuAt\(project, f, ev\.clientX, ev\.clientY\)\)\}/);
  assert.match(drawer, /onDoubleClick: \(\) => setRenaming\(k\)/);
  const feet = span(drawer, '<div className="lc-sb-feet">', "</div>");
  assert.match(feet, /className="lc-sb-frow lc-sb-fset l-focus"/);
  assert.match(feet, /<I\.settle size=\{14\} \/>\s*<span>Settled<\/span>/);
  // A settled design leaves the list for Settled, unless it is open.
  assert.match(drawer, /const active = entries\.filter\(\(e\) => match\(e\) && \(!e\.settled \|\| e\.k === at\)\);/);
});

test("With Thumbnails off, a design drawn in a Code session stands on the state mark at rest, never on an empty stop where the ring was", () => {
  const codeRow = span(drawer, "const codeRow = ", "\n  };\n");
  // stopOf gives every quiet row the "mark" stop (2026-12-12), so the row must hand LineRow a mark to stand there.
  assert.match(codeRow, /stop=\{thumb \? "mark" : stopOf\(\{ card: false, mark: "done" \}\)\}/);
  assert.match(codeRow, /mark=\{thumb \? <CodeThumb c=\{c\} live=\{liveThumbs\.has\(e\.k\)\} \/> : <SideMark state="done" size=\{12\} still \/>\}/, "Thumbnails off, the row's stop has no mark in it");
  // No other row on the line hands a "mark" stop with nothing in it: each draws its mark whenever its stop is "mark".
  assert.match(drawer, /const stopMark = thumb \? <Thumb[^\n]*: stop === "mark" \? <SideMark /);
  assert.match(read("Sidebar.tsx"), /const stopMark = appAsk \? leadMark : stop === "mark" \? <SideMark /);
  assert.match(read("security/Side.tsx"), /mark=\{stop === "mark" \? <SideMark /);
});
