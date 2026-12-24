/*
  How Changes, Files, the Browser, Design and Security move (2026-12-23): what is only read again stays as it is drawn, a fold keeps
  the strip you pressed under the pointer, the change you step to is marked, the canvas glides to another view, and what opens over
  a surface goes as it came. The canvas's sums run from view-moves.ts; the rest is read from the sources and the sheets, since
  neither runs without a page. Run with `node --test engine/test/motion-surfaces.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { panToShow, settleAt, SHOW_ROOM, viewBetween, type CanvasView } from "../../ui/src/app/design/view-moves.ts";

const src = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const sheet = (path: string) => src(path).replace(/\/\*[\s\S]*?\*\//g, "");
/** Every block whose selector list holds exactly `selector`, in file order. */
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const span = (code: string, from: string, to: string) => {
  const a = code.indexOf(from);
  assert.ok(a >= 0, `${from} is not there`);
  const b = code.indexOf(to, a + from.length);
  assert.ok(b >= 0, `${to} is not there`);
  return code.slice(a, b);
};

/* ---------- The canvas's view ---------- */

const A: CanvasView = { zoom: 0.5, pan: { x: 100, y: 40 } };
const B: CanvasView = { zoom: 2, pan: { x: -300, y: -500 } };
/** Where a point of the plane is seen in a view. */
const seen = (v: CanvasView, x: number, y: number) => ({ x: v.pan.x + x * v.zoom, y: v.pan.y + y * v.zoom });

test("A zoom of the canvas starts and ends on its two views and goes by equal ratios between, so half way from 50% to 200% is 100%", () => {
  assert.deepEqual(viewBetween(A, B, 0), A);
  assert.deepEqual(viewBetween(A, B, 1), B);
  assert.ok(Math.abs(viewBetween(A, B, 0.5).zoom - 1) < 1e-9);
});

test("One point of the canvas stands still for the whole of a zoom, so the design doesn't swim sideways and back", () => {
  // The point both views show at the same place: pan + w * zoom is one number in both.
  const wx = (A.pan.x - B.pan.x) / (B.zoom - A.zoom);
  const wy = (A.pan.y - B.pan.y) / (B.zoom - A.zoom);
  const at = seen(A, wx, wy);
  for (const t of [0.1, 0.35, 0.6, 0.9]) {
    const now = seen(viewBetween(A, B, t), wx, wy);
    assert.ok(Math.abs(now.x - at.x) < 1e-6 && Math.abs(now.y - at.y) < 1e-6, `at ${t} it is at ${now.x}, ${now.y}`);
  }
  // At one zoom it is a plain pan.
  assert.deepEqual(viewBetween(A, { zoom: 0.5, pan: { x: 200, y: 140 } }, 0.25), { zoom: 0.5, pan: { x: 125, y: 65 } });
});

test("The canvas's glide settles without passing its place", () => {
  let was = 0;
  for (let i = 0; i <= 50; i++) {
    const now = settleAt(i / 50);
    assert.ok(now >= was && now <= 1, `it goes back or past at ${i / 50}`);
    was = now;
  }
  assert.equal(settleAt(1), 1);
  assert.ok(settleAt(0.3) > 0.6, "it doesn't start at once and settle");
});

test("Something picked in a list is brought in by the least move with room round it, and not moved when it is in sight already", () => {
  const room = { left: 50, top: 0, width: 800, height: 600 };
  assert.deepEqual(panToShow({ left: 60, top: 10, width: 200, height: 100 }, room), { x: 0, y: 0 }, "in sight, and the canvas moved");
  assert.deepEqual(panToShow({ left: 1000, top: 10, width: 200, height: 100 }, room), { x: 850 - SHOW_ROOM - 200 - 1000, y: 0 });
  assert.deepEqual(panToShow({ left: -400, top: 700, width: 200, height: 100 }, room), { x: 50 + SHOW_ROOM + 400, y: 600 - SHOW_ROOM - 100 - 700 });
  // Longer than the room: its start comes in, unless half the room shows it already.
  assert.equal(panToShow({ left: 100, top: 900, width: 200, height: 2000 }, room).y, SHOW_ROOM - 900);
  assert.equal(panToShow({ left: 100, top: -500, width: 200, height: 2000 }, room).y, 0);
});

test("Fit, Actual size and the zoom keys glide, a second press counts from where the first was going, and your own hand ends it; opening a design doesn't glide", () => {
  const travel = src("design/travel.ts");
  const canvas = src("design/Canvas.tsx");
  const face = src("design/DesignFace.tsx");
  assert.match(span(travel, "export function zoomBy(", "\n}\n"), /const s = headedFor\(\);/, "quick presses count from the half-way zoom and lose steps");
  assert.match(travel, /prefersReducedMotion\(\) \|\| full \|\| document\.hidden\) return design\.view\(/, "Reduce motion doesn't jump to the view");
  assert.equal(face.match(/fit\(cv\.current, "(all|actual)", true\)/g)?.length, 5, "a press for a view still teleports");
  assert.match(canvas, /if \(!keepsView\(file\.id\)\) fit\(root\.current\);/, "a design just opened glides into view");
  assert.match(canvas, /onPointerDownCapture=\{stopTravel\}/);
  assert.match(span(canvas, "const wheel = (e: WheelEvent) => {", "const s = getDesign();"), /stopTravel\(\);/);
  for (const f of ["design/Layers.tsx", "design/BuildTab.tsx"]) assert.match(src(f), /onClick=\{\(\) => pickAndShow\(|return pickAndShow\(/, `${f} picks what is out of sight and leaves it there`);
});

/* ---------- Changes and Files ---------- */

test("A diff that is only read again (a commit, an undo, a turn that ended) stays drawn until its answer is here, and only another view clears it", () => {
  const review = src("Review.tsx");
  assert.doesNotMatch(review, /setDiff\(null\)/, "the diff is blanked before it is read again");
  assert.match(review, /const showing = `\$\{thread\.id\}:\$\{cps\.length \? pick : "worktree"\}`;/);
  assert.match(review, /read\?\.of === showing \? read : UNREAD/);
  // The scroll to a file asked for is once a press, or the diff read again would scroll you back to it.
  assert.match(review, /if \(!diff \|\| !focus\?\.path \|\| wentTo\.current === focus\) return;/);
});

test("The open file stays drawn while it is read again, and its new text comes in with its own changed lines", () => {
  const files = src("Files.tsx");
  assert.doesNotMatch(files, /setFile\(null\);\s*setDiff\(null\)/, "the file is taken away before it is read again");
  assert.match(files, /if \(!again\) void text\.then/, "a file read again shows its text before its changed lines");
  assert.match(files, /Promise\.all\(\[text, lines\]\)/);
});

test("What is being read is said only once it has taken a moment, so a quick read never flashes the words", () => {
  // By Late's timer: a CSS delay is ended with everything else a surface starts as it opens at Quick (look.ts), and the words flashed.
  assert.doesNotMatch(sheet("surfaces.css"), /\.lc-late\b/);
  const review = src("Review.tsx");
  assert.equal(review.match(/Reading the changes/g)?.length, 2);
  assert.equal(review.match(/<div className="lc-diff-wait">\s*<Late>\s*<span className="l-shimmer">Reading the changes<\/span>\s*<\/Late>/g)?.length, 2, "Changes says it at once");
  assert.match(src("Files.tsx"), /const Wait = [^\n]*\n  <Late>\n    <span className="l-shimmer lc-files-wait">/);
  assert.doesNotMatch(src("Files.tsx").replace(/const Wait = [\s\S]*?\n\);/, ""), /l-shimmer/, "a wait in Files shows at once");
});

test("Folding a file keeps its strip where you pressed it, and folding every file keeps the topmost one in sight, before anything is drawn", () => {
  const review = src("Review.tsx");
  assert.match(review, /const fold = useStable\(\(path: string\) => \(holdStrip\(path\), setFolded\(/);
  assert.match(review, /holdStrip\(\), setFolded\(allFolded/);
  assert.match(review, /useLayoutEffect\(\(\) => \{\s*const was = strip\.current;[\s\S]*?box\.current\.scrollTop \+= [\s\S]*?\}, \[folded\]\);/, "the scroll is put right after the fold is drawn, or not at all");
});

test("The change you step to is marked for a moment, one at a time, and the first step goes to the first change", () => {
  const review = src("Review.tsx");
  const light = span(review, "const light = (", "const goChange = (");
  assert.match(light, /for \(const a of lit\.current\) a\.cancel\(\);/, "holding J leaves a trail");
  assert.match(light, /rows\.length < MARK_ROWS/, "a change of hundreds of lines is painted whole");
  assert.match(review, /const nextChange = \(\) => goChange\(stepped\.current \? at \+ 1 : 0\);/);
});

test("A comment box on a line opens and folds away under it, and the browser isn't left to scroll to a field nobody can see yet", () => {
  const review = src("Review.tsx");
  assert.match(review, /leaving\.includes\(r\.new\)/, "the box is taken away with the line you picked");
  assert.match(span(review, "function LineAsk(", "\n}\n"), /focus\(\{ preventScroll: true \}\)/);
  assert.doesNotMatch(blocks(sheet("surfaces.css"), ".lc-rv-ask").join(""), /animation/, "the box's own entrance plays over its fold");
});

test("A folder of the Files tree opens by gliding what stands under it, and the rows aren't cut on their way", () => {
  assert.match(src("FileTree.tsx"), /useGlide\(/);
  assert.match(blocks(sheet("surfaces.css"), ".lc-files-tree .l-tree__group")[0] ?? "", /overflow: visible;/);
});

/* ---------- The Browser ---------- */

test("The page's box eases only to a width you pick, and follows an edge being dragged frame for frame", () => {
  const css = sheet("surfaces.css");
  assert.doesNotMatch(blocks(css, ".lc-br-zoom").join(""), /transition: width/, "the box trails every width it is given");
  assert.match(blocks(css, ".lc-br-stage[data-easing] .lc-br-zoom")[0] ?? "", /transition: width var\(--lc-side-shut\) var\(--lc-ease-settle\);/);
  assert.match(blocks(css, ".lc-session[data-resizing] .lc-br-zoom")[0] ?? "", /transition: none;/);
  assert.match(src("Browser.tsx"), /const pickWidth = \(w: Width\) => \(setWidth\(w\), setEasing\(/);
});

test("The console slides over the page and takes its room only once it stands, so the page is laid out once each way", () => {
  const drawer = span(src("Pane.tsx"), "export function PaneDrawer(", "\n}\n");
  assert.match(drawer, /data-moving=/);
  assert.match(blocks(sheet("pane.css"), ".lc-drawer[data-moving]")[0] ?? "", /position: absolute;/);
  for (const f of ["Browser.tsx", "Device.tsx"]) assert.match(src(f), /<PaneDrawer open=/, `${f}'s drawer is there in one frame`);
});

/* ---------- What opens over a surface ---------- */

test("Cards, hints and bars over a surface come and go by one transition, take no press as they go, and only fade under Reduce motion", () => {
  const css = sheet("pane.css");
  assert.match(blocks(css, ".lc-over")[0] ?? "", /animation: none;[\s\S]*opacity var\(--lc-menu-in\)/);
  assert.match(blocks(css, ".lc-over[data-closing]")[0] ?? "", /opacity: 0;\s*pointer-events: none;/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{[\s\S]*\.lc-over \{\s*transition-property: opacity !important;/);
  const over = span(src("Pane.tsx"), "export function Over(", "\n}\n");
  assert.match(over, /inert=\{life\.closing/);
  assert.match(over, /<Held hold=\{life\.closing\}>/, "a card that closes draws what is no longer there");
  for (const [f, cls] of [["Browser.tsx", "lc-br-ask l-glass"], ["Device.tsx", "lc-br-ask lc-dev-ask"], ["Design.tsx", "lc-br-ask l-glass"], ["design/Versions.tsx", "ld-scrub"], ["design/Live.tsx", "ld-lpick-float"], ["design/IconSets.tsx", "ld-is ld-is-board"]]) assert.match(src(f), new RegExp(`<Over [^\\n]*className="[^"]*${cls}`), `${f}'s ${cls} is cut as it closes`);
});

test("The say bar is one bar from pick to pick, hides while something is dragged, and comes in by a fade alone", () => {
  const canvas = src("design/Canvas.tsx");
  assert.match(canvas, /\{barAt\.current && <SayBar open=\{barUp\.current\} away=\{dragging\}/, "the bar is taken away and put back, and its entrance plays again");
  assert.match(canvas, /if \(sayAt && !dragging\) barAt\.current = sayAt;/, "the bar is measured on every move of a drag");
  assert.match(canvas, /setRects\(\(was\) => \(\{ \.\.\.was, \[`\$\{f\.id\}:\$\{hitNode\.id\}`\]: hitNode\.rect \}\)\);/, "a pick waits for the frame before its ring shows");
  for (const f of ["design/design-face.css", "design/ways.css"]) assert.doesNotMatch(sheet(f), /l-swap-in/, `${f} still blurs a bar in`);
});

test("Design's panel opens and shuts its column rather than cutting the canvas, and leaves a picture as it goes", () => {
  const column = src("design/panel/column.ts");
  assert.match(column, /pictureOf\(col\)/);
  assert.match(column, /if \(prefersReducedMotion\(\)/);
  assert.match(src("design/DesignFace.tsx"), /<div ref=\{useColumn\(\)\} className="ld-insp-col">/);
  // In Code's time at both settings: quicker, it parted from the dock and the corner, which move aside for it.
  assert.match(column, /duration: MOTION\.sideShut, easing: SETTLE/);
  assert.match(column, /window\.setTimeout\(gone, MOTION\.sideShut \+ EXIT_SLACK\)/);
  assert.doesNotMatch(column, /dataset\.motion/);
});

test("The examples in Design's box change by a timer while the window is in use, and by no endless animation", () => {
  assert.doesNotMatch(sheet("design/library.css"), /infinite/, "the window is drawn for as long as Design's first page is open");
  const ideas = src("design/Ideas.tsx");
  assert.match(ideas, /if \(prefersReducedMotion\(\)\) return;\s*const t = window\.setInterval\(\(\) => !document\.hidden && document\.hasFocus\(\) && setAt\(/);
  const css = sheet("design/library.css");
  assert.match(blocks(css, ".ld-idea-examples > span")[0], /opacity: 0;/);
  assert.match(blocks(css, ".ld-idea-examples > span[data-now]")[0], /opacity: 1;/);
});

/* ---------- Security ---------- */

test("A problem's panel fades in with no blur over the window's height, and what a scan found shuts with its column", () => {
  const css = sheet("security/findings.css");
  assert.match(blocks(css, ".lf-x")[0] ?? "", /animation: lc-chunk-in 160ms var\(--lc-ease-out\) backwards;/);
  const scan = src("security/ScanSession.tsx");
  assert.match(scan, /usePresence\(panel, MOTION\.sideShut\)/);
  assert.match(scan, /panelLife\.closing && !prefersReducedMotion\(\)/, "Reduce motion keeps a panel that has gone");
  assert.match(blocks(sheet("security/scan.css"), ".lsc-found[data-leaving]")[0] ?? "", /opacity: 0;\s*pointer-events: none;/);
});

test("The next problem never folds away what was open in the last one", () => {
  const panel = src("security/FindingPanel.tsx");
  assert.match(panel, /const folds = foldsOf\.of === f\.id \? foldsOf\.open : NO_FOLDS;/);
  assert.match(panel, /const asking = askingOf === f\.id;/);
});

test("No sheet of these surfaces brings anything in from a blur", () => {
  const sheets = ["pane.css", "design.css", "shelf.css", ...["design", "security"].flatMap((d) => readdirSync(new URL(`../../ui/src/app/${d}/`, import.meta.url)).filter((f) => f.endsWith(".css")).map((f) => `${d}/${f}`))];
  for (const f of sheets) assert.doesNotMatch(sheet(f), /animation: (l-swap-in|l-pop-in|l-pop-up|l-blur-in|l-unblur)/, `${f} plays one of the library's blurs`);
});

test("A scan's card moved again while it is still gliding starts from where it is seen, not from its place", () => {
  const dock = src("security/ScanDock.tsx");
  assert.match(dock, /const held = parseFloat\(getComputedStyle\(el\)\.translate/);
  assert.match(dock, /translate: `0 \$\{from - to \+ held\}px`/);
});
