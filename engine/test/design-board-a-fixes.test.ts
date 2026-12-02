/*
  The fix round after board A of 2026-12-02 ("the design lives on the sheet"): a design's tab can be closed again, the
  checks stop when turned off, the sidebar's designs cost nothing while you edit the open one and keep their thumbnails
  when regrouped, the inspector says when it is off, and the top row fits a 1000 and a 900 wide window with the sidebar
  open. The parts are component markup and style, so the wiring is read from the files as written (precedent:
  design-drawer.test.ts). Run with `node --test engine/test/design-board-a-fixes.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const ui = (path: string) => read(`ui/src/app/${path}`);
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
/** Every block of a style sheet with this selector among its own, at any depth. */
const blocks = (css: string, selector: string) => [...code(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
/** The body of a container query, by its condition. */
const query = (css: string, cond: string) => {
  const a = css.indexOf(`@container ${cond} {`);
  assert.ok(a >= 0, `no @container ${cond}`);
  let depth = 0;
  for (let i = css.indexOf("{", a); i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(a, i + 1);
  }
  throw new Error(`@container ${cond} never closes`);
};

const tabs = ui("design/Tabs.tsx");
const drawer = ui("design/Drawer.tsx");
const checks = ui("design/checks.ts");
const face = ui("design/DesignFace.tsx");
const faceCss = ui("design/design-face.css");

test("A design's tab closes from the title's menu: each open design has its × and a middle-click, and the one that shows its Close with ⌘W", () => {
  const title = span(tabs, "export function TabTitle()", "/** Where ⌃Tab is someone else's");
  const live = code(title);
  // The × sits beside the row (a row is a button) and closes that tab through close(), not face.ts's bare closeTab.
  assert.match(live, /<div key=\{k\} className="ld-tt-r" onMouseDown=\{\(e\) => e\.button === 1 && e\.preventDefault\(\)\} onAuxClick=\{\(e\) => e\.button === 1 && \(e\.preventDefault\(\), close\(k\)\)\}>/, "a design row can't be closed by a middle-click");
  assert.match(live, /<button type="button" className="ld-tt-x" tabIndex=\{-1\} aria-label=\{`Close \$\{nameOf\(t\)\}`\}[^>]*onClick=\{\(\) => close\(k\)\}>/, "a design row has no ×");
  assert.match(live, /\{here && <Row title=\{`Close \$\{nameOf\(here\)\}`\}[^\n]*end=\{os\.keys\("mod\+w"\)\} onPick=\{\(\) => \(done\(\), close\(at\)\)\} \/>\}/, "the design that shows has no Close naming ⌘W");
  // Closing still lets go of what it parked and drops a design untouched since New design made it.
  const close = span(tabs, "export function close(key: string)", "\n}\n");
  assert.match(close, /closeTab\(key\);\s*design\.forget\(key\);\s*if \(tab\?\.fresh\) void dropIfUntouched\(tab\);/);
  // The × shows over the tick while you point at the row.
  assert.ok(blocks(faceCss, ".ld-tt-r:hover > .ld-tt-x").some((b) => /opacity: 1/.test(b)), "the × never shows");
});

test("⌘W closes the design that shows through the shell's menu, and is Close Window everywhere else", () => {
  const app = ui("App.tsx");
  // The menu is told whether a design shows in Liner Design; Code, Design Home and a page over the design keep ⌘W as Close Window
  // (close-design-key.test.ts).
  assert.match(app, /const designShown = designOnScreen\(face, view, \{ settings, tab: designTabs\.at, home: HOME_TAB \}\);\s*useEffect\(\(\) => bridge\.setMenuFace\(face, designShown\), \[face, designShown\]\);/);
  assert.match(ui("bridge.ts"), /setMenuFace\(face: "code" \| "design" \| "security", design = false\) \{\s*if \(isNative\(\)\) void call\("setMenuFace", \{ face, design \}\)/);
  const main = read("desktop/src/main.ts");
  // Kept per window, so the menu follows the window in front (desktop/test/window-state.test.ts).
  assert.match(main, /const design = next === "design" && p\.design === true;[^\n]*\n[^\n]*\n\s*if \(menuFaces\.set\(from\.id, \{ face: next, design \}, from\.isFocused\(\)\)\) buildMenu\(\);/);
  assert.match(main, /\.\.\.\(menuDesign \? \[item\("Close Design", "close-design", "mod\+w"\)\] : \[\]\)/, "File has no Close Design on ⌘W");
  assert.match(main, /\{ role: isMac \? "close" : "quit", label: isMac \? "Close Window" : isWin \? "Exit" : "Quit", \.\.\.\(isMac && menuDesign \? \{ accelerator: "CommandOrControl\+Shift\+W" \} : \{\}\) \}/, "Close Window doesn't step aside to ⇧⌘W while a design shows, or does so outside Liner Design");
  // The command closes the tab that shows, through Tabs.tsx close (an untouched new design goes with it), only while it shows.
  const run = span(app, 'else if (name === "close-design") {', "else if (name === \"sidebar\")");
  assert.match(run, /const t = designShown \? currentTab\(\) : undefined;\s*if \(t\) void import\("\.\/design\/Tabs"\)\.then\(\(m\) => m\.close\(tabKey\(t\)\)\);/);
  // Not one of the renderer's own keys: the menu alone takes ⌘W, so a press never closes a tab and the window both.
  assert.doesNotMatch(span(ui("keymap.ts"), "export const MENU_COMMANDS", "\n"), /close-design/);
  assert.match(ui("keymap.ts"), /\{ group: "In Liner Design", label: "Close the design that shows: it stays in the sidebar", keys: \[MOD, "W"\] \}/, "Settings › Keyboard doesn't list ⌘W");
});

test("Turned off, the checks stop: no worker takes another frame, the hidden frames aren't made again, and waits for one settle at once", () => {
  const run = span(checks, "export async function runChecks(", "\n}\n");
  assert.match(run, /const next = async \(\): Promise<void> => \{\s*if \(era !== epoch \|\| !on\) return;\s*const f = queue\.shift\(\);/, "a worker goes on checking after the checks are turned off");
  assert.match(span(checks, "function hostEl()", "\n}\n"), /if \(!on\) throw offNow\(\);/, "the hidden frames' host is made again while off");
  assert.match(span(checks, "function slotFor(w: number): Slot {", "\n}\n"), /if \(!on\) throw offNow\(\);/, "a hidden frame is made again while off");
  const runAt = span(checks, "function runAt(", "\n}\n");
  assert.match(runAt, /sl\.busy\.then\(async \(\) => \{\s*\/\/[^\n]*\n\s*if \(!on\) throw offNow\(\);/, "a run that waited its turn lays a page out while off");
  assert.match(runAt, /const size = await ready;\s*if \(!on\) throw offNow\(\);/, "a run goes on measuring a frame that went");
  // Every wait for a hidden frame is kept, and turning off settles them all before the frames go.
  assert.match(checks, /const t = setTimeout\(off, 8000\);\s*waits\.add\(off\);/);
  const off = span(checks, "export function setChecksOn(next: boolean)", "\n}\n");
  assert.match(off, /if \(!next\) \{[\s\S]*?for \(const off of \[\.\.\.waits\]\) off\(\);\s*for \(const sl of slots\.values\(\)\) detach\(sl\.key, sl\.el\);/);
});

test("Editing the open design reads no list: its own row takes the change once editing rests, and other designs' changes look again", () => {
  const live = code(drawer);
  assert.doesNotMatch(live, /relistSlowly/, "the open design's every edit still asks design.all");
  const hear = span(drawer, "const offStream = onStream((e) => {", "});");
  assert.match(code(hear), /if \(e\.gone === undefined && e\.cwd === s\.cwd && e\.file === s\.file\?\.id\) touchOpen\(e\.cwd, e\.file, e\.at\);\s*else relist\(\);/);
  const touch = span(drawer, "function touchOpen(", "\n}\n");
  assert.doesNotMatch(touch, /rpc\(/, "the open design's row asks the engine");
  assert.match(touch, /clearTimeout\(resting\);\s*resting = window\.setTimeout\(\(\) => \{/, "each edit doesn't put the row's change off again");
  assert.match(touch, /\}, IDLE\);/);
  assert.match(drawer, /const IDLE = 3000;/);
  // Its time, first frame and count from the canvas's file; one not listed yet is looked for.
  assert.match(touch, /updated: Math\.max\(was\.updated, at\), \.\.\.\(open \? \{ frames: open\.frames\.length, thumb: open\.frames\[0\]\?\.id \} : \{\}\)/);
  assert.match(touch, /if \(!hit\) return relist\(\);/);
});

test("Rows are watched for being in view from the moment each is on the page, so regrouping never leaves their thumbnails flat", () => {
  const live = code(drawer);
  assert.match(drawer, /<LineRow\s+key=\{k\}\s+className="lc-sb-row"\s+ref=\{watch\}/, "a design's row isn't watched by its ref");
  const watch = span(drawer, "const watch = useCallback((el: HTMLDivElement | null) => {", "}, []);");
  assert.match(watch, /rows\.current\.add\(el\);\s*io\.current\?\.observe\(el\);/);
  assert.match(watch, /io\.current\?\.unobserve\(el\);/);
  // One observer while the sidebar shows; it isn't remade by the rows' order, and it never looks rows up by their order.
  assert.match(live, /for \(const el of rows\.current\) ob\.observe\(el\);\s*return \(\) => \(\(io\.current = null\), ob\.disconnect\(\)\);\s*\}, \[shown\]\);/);
  assert.doesNotMatch(live, /querySelectorAll<HTMLElement>\("\[data-dr\]"\)|drawnKeys/, "rows are still found by the order they were drawn in");
});

test("A thumbnail stands still: no animation, no transition, and no video that plays by itself", () => {
  const doc = span(drawer, "function docOf(html: string, base: string) {", "\n}\n");
  assert.match(doc, /\*,\*::before,\*::after\{animation:none!important;transition:none!important\}/);
  assert.match(doc, /html = html\.replace\(\/<\(\?:video\|audio\)\\b\[\^>\]\*>\/gi, \(tag\) => tag\.replace\(\/\\sautoplay/, "autoplay isn't taken off a video or a sound");
});

test("⌃Tab walks the open designs in the order the sidebar lists them", () => {
  assert.match(tabs, /export const setListOrder = \(keys: string\[\]\) => void \(listOrder = keys\);/);
  const keys = span(tabs, "export function useTabKeys()", "\n}\n");
  assert.match(keys, /const listed = listOrder \? listOrder\.filter\(\(k\) => open\.includes\(k\)\) : \[\];\s*const ring = \[HOME_TAB, \.\.\.listed, \.\.\.open\.filter\(\(k\) => !listed\.includes\(k\)\)\];/);
  // The sidebar says its order, folded folders too, as it draws.
  assert.match(drawer, /const listOrder = \(group === "status" \? flat : folders\.flatMap\(\(fd\) => fd\.items\)\)\.map\(\(e\) => e\.k\)\.join\("\\n"\);\s*useEffect\(\(\) => setListOrder\(listOrder \? listOrder\.split\("\\n"\) : \[\]\), \[listOrder\]\);/);
});

test("A design opened from the sidebar has its project known first, so a project made a moment ago doesn't close its tab", () => {
  const open = span(drawer, "function openDesign(project: Project, f: DesignFileInfo) {", "\n}\n");
  assert.ok(open.indexOf("knowProject(project);") >= 0 && open.indexOf("knowProject(project);") < open.indexOf("openTab(next)"), "openDesign doesn't know the project before it opens the tab");
});

test("The inspector button says when it is off, apart from on with nothing picked", () => {
  const btn = span(face, 'className="lc-sw-b ld-insp-b l-focus"', "</button>");
  assert.match(btn, /data-off=\{inspOff \|\| undefined\}/);
  assert.match(btn, /aria-label=\{inspShown \? "Hide inspector" : inspOff \? "Inspector off: show it, and on a pick" : "Show inspector"\}/);
  assert.match(face, /inspShown=\{inspShown\} inspOff=\{!inspOpen\}/, "the button isn't told the saved on or off");
  assert.ok(blocks(faceCss, ".ld-insp-b[data-off]::after").length === 1, "off looks like on");
});

test("What the board A change left untrue is gone: the old lists' rules, the inspector's `end`, a Checks note that couldn't show, and words about tabs and feet", () => {
  assert.doesNotMatch(faceCss, /\.ld-files|\.ld-open|OpenDesigns/);
  const insp = ui("design/Inspector.tsx");
  assert.doesNotMatch(insp, /`end`|\{ end \}|tools=\{end\}/);
  assert.doesNotMatch(ui("design/ChecksTab.tsx"), /title="Checks are off"/);
  assert.match(ui("design/build-foot.ts"), /What the foot of the top row's Build popover offers/);
  assert.doesNotMatch(ui("design/Compare.tsx"), /the Build tab's button/);
  // Liner Design's drawer sits under the places as Code's list does, its own header 8 under them: no 8 added on top.
  const app = ui("app.css");
  assert.equal(blocks(app, ".lc-sb > .lc-sb-tools + .lc-sb-design").length, 0, "the drawer still gets the Security body's margin");
  assert.equal(blocks(app, '.lc-sb > .lc-sb-tools + .lc-sb-design:not([data-face="design"])').length, 1);
});

test("Liner Design's top row fits a 1000 and a 900 wide window with the sidebar open: the title keeps its first letters and words give way, never the buttons", () => {
  // The title shortens but never to nothing.
  assert.ok(blocks(faceCss, ".ld-bar .lc-pop:has(> .ld-tt)").some((b) => /min-width: 72px;/.test(b)), "the title can shrink to nothing");
  // At 760 (1000 wide with the sidebar): the checks chip's words, Compare's word, Build's note and the kept copy's name go.
  const at760 = query(faceCss, "ld-bar (max-width: 760px)");
  for (const sel of [".ld-bar > .ld-crumb", ".ld-bar .ld-ck-chip-w", ".ld-bar .ld-top-cmp > .ld-top-w", ".ld-bar .ld-top-n", ".ld-bar .ld-ver-t .ld-ell"]) assert.ok(blocks(at760, sel).some((b) => /display: none;/.test(b)), `${sel} doesn't give way at 760`);
  // At 640 (900 wide with the sidebar): the kept copies and the zoom's chevron.
  const at640 = query(faceCss, "ld-bar (max-width: 640px)");
  for (const sel of [".ld-ver", ".ld-bar .ld-zoom > svg"]) assert.ok(blocks(at640, sel).some((b) => /display: none;/.test(b)), `${sel} doesn't give way at 640`);
  // The words that give way are their own parts, and their buttons' labels say them whole.
  const chip = span(ui("design/ChecksTab.tsx"), "export function ChecksChip()", "\n}\n");
  assert.match(chip, /<span>\s*\{all\.length\}\s*<span className="ld-ck-chip-w"> to fix<\/span>\s*<\/span>/, "the chip's count and words are one");
  assert.match(chip, /<span className="ld-ck-chip-w">\{word\}<\/span>/);
  assert.match(chip, /label=\{`Checks: \$\{word\}`\}/);
  const top = span(ui("design/BuildTab.tsx"), "export function TopBuild()", "\n}\n");
  assert.match(top, /aria-label=\{comparing \? "Stop comparing" : "Compare"\}/);
  assert.match(top, /<span className="ld-top-w">\{comparing \? "Stop comparing" : "Compare"\}<\/span>/);
  assert.match(top, /\{note && <span className="ld-top-n">\{note\}<\/span>\}/);
});
