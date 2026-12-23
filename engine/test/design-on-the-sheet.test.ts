/*
  Liner Design on the sheet. Board A (2026-12-02) put the design on Code's sheet; the redraw (2026-12-13, boards Main and
  Picked) took the design's own column away: its layers are the right panel's Design tab, its pages the canvas's chip at
  the lower left, and its lean the panel's Lean tab. Build is said once, as the top row's quiet pill, which opens the
  panel's Build tab (board Build); the checks are the panel's Checks tab; and the panel comes in only while something is
  picked or a tab is asked for. The face is TSX, which Node can't load, so its wiring is read from the source as written.
  Run with `node --test engine/test/design-on-the-sheet.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => app(file).replace(/\/\*[\s\S]*?\*\//g, "");
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};
/** The declarations of the first rule whose selector is exactly `sel`, in `css`. */
const rule = (css: string, sel: string) => {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1].trim() === sel) return m[2];
  return undefined;
};
const value = (body: string | undefined, prop: string) => body?.match(new RegExp(`(?:^|;|\\n)\\s*${prop}:\\s*([^;]+);`))?.[1].trim();

test("The design has no column of its own: its layers are the panel's Design tab, its pages the canvas's chip, its lean the panel's Lean tab", () => {
  const face = app("design/DesignFace.tsx");
  assert.doesNotMatch(face, /ld-dcol|SidePart|DesignSide|ld-col-b/, "the design's old column, or its button, is still in the face");
  assert.doesNotMatch(sheet("design/design-face.css"), /\.ld-dcol|\.ld-side-list|\.ld-col-b/, "the old column's rules are left behind");
  // The pages: a chip in the canvas's lower left, as the zoom is one at its lower right.
  const body = span(face, '<div className="ld-sheet">', "One composer and one conversation");
  assert.match(body, /<FaceBoundary what="pages">\s*<div className="ld-corner ld-corner-l" data-ld-ui>\s*<PageChip \/>/, "the pages are not the canvas's chip at its lower left");
  assert.match(body, /<ZoomChip cv=\{cv\} \/>/, "the zoom is not the canvas's chip");
  const chip = span(app("design/Layers.tsx"), "export function PageChip(", "\n}\n");
  for (const kept of ['title="Add a page"', "Rename ", "<ConfirmRow title={`Delete ${here.name}`}"]) assert.ok(chip.includes(kept), `the page chip lost ${kept}`);
  // The layers: the Design tab's upper pane, over Style.
  const insp = app("design/Inspector.tsx");
  assert.ok(insp.indexOf("<LayerList />") >= 0 && insp.indexOf("<LayerList />") < insp.indexOf("<StyleTab />"), "the layers are not over Style in the Design tab");
  // The lean and its skills: the Lean tab.
  const lean = app("design/panel/Lean.tsx");
  for (const kept of ["<LeanRow />", "Add DESIGN.md", "Open the lean"]) assert.ok(lean.includes(kept), `the Lean tab lost ${kept}`);
  const css = sheet("design/design-face.css");
  assert.equal(value(rule(css, ".ld-corner"), "position"), "absolute");
  assert.equal(value(rule(css, ".ld-corner"), "bottom"), "12px", "the corner chips are not 12 above the canvas's foot");
  assert.equal(value(rule(css, ".ld-insp-col"), "width"), "340px", "the panel is not 340 wide");
});

test("In a narrow face the panel lies over the canvas, and the dock and the zoom keep to the free part beside it", () => {
  const css = sheet("design/design-face.css");
  const narrow = span(css, "@container ld-face (max-width: 960px)", "\n}\n");
  const over = rule(narrow, ".ld-insp-col,\n  .ld-insp-col:has(> .ld-panel[data-wide])");
  assert.equal(value(over, "position"), "absolute", "the panel in a narrow face does not lie over the canvas");
  assert.equal(value(over, "width"), "min(340px, 88%)");
  assert.equal(value(rule(narrow, ".ld-face[data-insp] .ld-dock:not([data-place])"), "right"), "min(340px, 88%)", "the dock goes under the panel");
  assert.equal(value(rule(narrow, ".ld-face[data-insp] .ld-corner-r"), "right"), "calc(min(340px, 88%) + 12px)", "the zoom goes under the panel");
  // In a narrow canvas the corner chips go to its top corners, so the dock never runs under them.
  // As soon as the dock (560) no longer fits between them (148 each side), so its width has no step in it (2026-12-23).
  const cv = span(css, "@container ld-cv (max-width: 855px)", "\n}\n");
  assert.equal(value(rule(cv, ".ld-corner"), "top"), "12px");
});

test("The panel comes in only while something is picked, a tab is asked for or a tab other than Design shows, and its button turned off keeps it away", () => {
  const face = app("design/DesignFace.tsx");
  assert.match(face, /const picked = useDesign\(\(s\) => s\.sel\.length > 0\);/, "the face does not know whether anything is picked");
  assert.match(face, /const inspShown = inspOpen && \(picked \|\| asked \|\| tabAt !== "design"\);/, "the panel shows with nothing picked and nothing asked for, or past its button turned off");
  assert.match(face, /\{inspShown && \(\s*<PanelCol>/, "the panel's column is drawn whether or not it should show");
  assert.match(face, /function PanelCol\([\s\S]*?className="ld-insp-col"/, "the panel's column is not the one the sheet lays out");
  // An ask lasts until the pick changes, so letting go of what was picked sends the panel away again.
  assert.match(face, /useEffect\(\(\) => setAsked\(false\), \[picked\]\);/);
  // A tab asked for (openPanelTab, the old "ld:insp-tab") brings the panel in on that tab even with nothing picked: the face hears it, and panel/tabs.ts turns to it.
  const handler = span(face, "const hear = (e: Event) => {", 'window.addEventListener("ld:insp-tab", hear)');
  for (const step of ["keepInsp(true);", "setAsked(true);"]) assert.ok(handler.includes(step), `a tab asked for does not ${step}`);
  const tabs = app("design/panel/tabs.ts");
  assert.match(tabs, /export const openPanelTab = \(id: string\) => window\.dispatchEvent\(new CustomEvent\("ld:insp-tab", \{ detail: id \}\)\);/, "openPanelTab doesn't send the event the face hears");
  // The key reaches the toggle as it is now, not as it was when the listener was set.
  assert.match(face, /matches\(e, "mod\+alt\+i"\)\) return done\(\), toggleNow\.current\(\);/, "⌥⌘I toggles a stale copy of the panel's state");
  // While a kept copy is shown, the Design tab is out of reach as the rest is; the Versions tab stays usable.
  assert.match(app("design/Inspector.tsx"), /inert=\{old \|\| undefined\}/);
});

test("Build is said once, as the top row's quiet pill that opens the panel's Build tab, which holds every frame, what changes and the one action that sends", () => {
  // Since the redraw (2026-12-13, board Build) Build is a tab of the right panel (from + or the top row's pill), with its foot in the panel's foot slot.
  const tabs = app("design/panel/tabs.ts");
  const ids = [...tabs.matchAll(/\{ id: "(\w+)", label: "([^"]+)"/g)].map((m) => `${m[1]}:${m[2]}`);
  assert.deepEqual(ids, ["design:Design", "chat:Chat", "pictures:Pictures", "icons:Icons", "build:Build", "checks:Checks", "code:HTML", "lean:Lean", "versions:Versions"], "the panel's tabs are not the board's");
  const panelBuild = app("design/panel/Build.tsx");
  assert.match(panelBuild, /render: \(tab: string\) => \(tab === "build" \? createElement\(BuildFoot\) : null\)/, "the Build tab's foot is not the panel's, or shows beside another tab");
  const tsx = app("design/BuildTab.tsx");
  const top = span(tsx, "export function TopBuild(", "\n}\n");
  // The pill says held live changes first, as the dock no longer has a row for them.
  assert.match(top, /waiting \? `\$\{waiting\} to send` : ahead \? `\$\{ahead\} ahead`/, "the pill does not say the live changes waiting before the frames ahead");
  // The pill opens the tab, never a popover, and never sends to the agent itself: nothing goes to the agent from two places.
  assert.match(top, /className="lc-btn ld-top-build l-focus"/, "the top row's Build is not the quiet pill");
  assert.match(top, /onClick=\{\(\) => showInspectorTab\("build"\)\}/, "the top row's Build does not open the panel's Build tab");
  assert.doesNotMatch(top, /<Pop\s|askAgent\(/, "the top row's Build still opens a popover or sends by itself");
  const foot = span(tsx, "export function BuildFoot(", "export function TopBuild(");
  for (const word of ["Send to code", "Build ${plural(ticked.length, \"frame\")}"]) assert.ok(foot.includes(word), `the Build tab's foot lost ${word}`);
  // A frame's Screen or Not for code is a setting row of the panel: a Pop drawn as the body's row, as the panel's other settings are.
  const screen = span(tsx, "function ScreenRow(", "\n}\n");
  assert.match(screen, /<Pop [^\n]*triggerClass=\{`\$\{PANE_ROW\} l-focus`\}/, "a frame's Screen menu is not the panel's setting row");
});

test("The checks have no chip in the top row, the Checks tab is offered only while the checks are on, and the title's menu and + turn them back on", () => {
  const row = span(app("design/DesignFace.tsx"), "function TopRow(", "/** A project's tile");
  assert.doesNotMatch(row, /ChecksChip|<Versions|<ZoomChip|<Zoom /, "the top row still holds the checks, the kept copies or the zoom");
  const tabs = app("design/panel/tabs.ts");
  assert.match(tabs, /\{ id: "checks"[^}]*shown: "checks"/, "the Checks tab is not marked as shown only with the checks on");
  const panel = app("design/panel/Panel.tsx");
  // The row is panel/at.ts rowOf, which leaves a "checks" tab out while they are off (design-panel-tab-row.test.ts).
  assert.match(panel, /const row = rowOf\(PANEL_TABS, extra, checksOn\);/, "the Checks tab shows with the checks off");
  assert.match(panel, /setChecksOn\(true\), showPanelTab\(t\.id\)/, "+ can't turn the checks on");
  const more = span(app("design/DesignFace.tsx"), "function useMore(", "function TopRow(");
  assert.match(more, /\{!checksOn && <Row title="Turn checks on"[^\n]*setChecksOn\(true\)/, "with the checks off there is no way to turn them on in the title's menu");
});

test("Icon sets keep the inspector reachable when the normal panel would cover the drawing board", () => {
  const css = sheet("design/icon-sets.css");
  const icons = app("design/IconSets.tsx");
  assert.match(app("design/Rail.tsx"), /openPanelTab\("icons"\)/);
  assert.match(css, /@container ld-face \(max-width: 960px\)[\s\S]*?\.ld-insp-col:has\(> \.ld-panel\[data-tab=icons\]\)\s*\{\s*position: relative/);
  assert.match(css, /@container ld-face \(max-width: 700px\)[\s\S]*?\.ld-is button\.is-narrow \{ display: inline-flex/);
  assert.match(icons, /setInspecting\(true\)\}>Inspector/);
  assert.match(icons, /openPanelTab\("design"\)\}><I.back \/>Canvas/);
  assert.match(icons, /x.id === last.get\(key\)\?\.set/);
});
