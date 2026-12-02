/*
  Liner Design, board A ("the design lives on the sheet", 2026-12-02): the design's pages, layers and lean are a column on
  the sheet before the canvas, not the sidebar's body; Build is said once, in the top row, its popover holding what the
  inspector's Build tab held; the checks chip sits before Compare; and the inspector comes in only while something is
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

test("The design's pages, layers and lean are a column on the sheet before the canvas, about 236 wide, with the lean at its foot", () => {
  const face = app("design/DesignFace.tsx");
  const body = span(face, '<div className="ld-sheet">', "One composer and one conversation");
  const col = body.indexOf('<aside className="ld-dcol" aria-label="This design">');
  assert.ok(col >= 0, "the face has no column of its own for the design");
  assert.ok(col < body.indexOf('className="ldc-split"'), "the design's column is not before the canvas");
  assert.match(body, /<SidePart key=\{key\} cwd=\{cwd\} \/>/, "the column does not hold Layers.tsx's DesignSide for this tab's folder");
  const side = span(app("design/Layers.tsx"), "export function DesignSide(", "\n}\n");
  // Pages, then Layers, in the part that scrolls; the lean and its skills after it, at the foot.
  const list = side.indexOf('className="ld-side-list"');
  const lean = side.indexOf('className="ld-side-lean"');
  assert.ok(list >= 0 && lean > list, "the lean is not at the column's foot, after Pages and Layers");
  assert.ok(side.indexOf('name="Pages"') > list && side.indexOf('name="Pages"') < side.indexOf('<SideLabel name="Layers" />'), "Pages is not the column's first section, over Layers");
  for (const kept of ["<LeanRow cwd={cwd} />", "<Skills cwd={cwd} />", "Add DESIGN.md"]) assert.ok(side.slice(lean).includes(kept), `the lean's foot lost ${kept}`);
  const css = sheet("design/design-face.css");
  assert.equal(value(rule(css, ".ld-dcol"), "width"), "236px");
  assert.equal(value(rule(css, ".ld-dcol"), "box-shadow"), "0.5px 0 0 var(--lc-hair)", "the column has no hairline at its right edge");
  assert.equal(value(rule(css, ".ld-side-list"), "overflow"), "hidden auto", "Pages and Layers do not scroll above the lean");
  assert.equal(value(rule(css, ".ld-side-lean"), "flex"), "none", "the lean does not keep its place at the foot");
});

test("In a narrow face the design's column folds away behind a top-row button and, asked for, lies over the canvas as the inspector does", () => {
  const row = span(app("design/DesignFace.tsx"), "function TopRow(", "/** A project's tile");
  assert.match(row, /className="lc-sw-b ld-col-b l-focus"[^>]*aria-pressed=\{colOpen\}[^>]*onClick=\{onToggleCol\}/, "the top row has no button for the design's column");
  const css = sheet("design/design-face.css");
  assert.equal(value(rule(css, ".ld-bar > .ld-col-b"), "display"), "none", "the column's button shows in a wide face, where the column is always there");
  const narrow = span(css, "@container ld-face (max-width: 960px)", "\n}\n");
  assert.equal(value(rule(narrow, ".ld-dcol"), "display"), "none", "the column does not fold away in a narrow face");
  assert.equal(value(rule(narrow, ".ld-bar > .ld-col-b"), "display"), "inline-grid", "the column's button does not show in a narrow face");
  const open = rule(narrow, ".ld-face[data-col] .ld-dcol");
  assert.equal(value(open, "position"), "absolute", "the column asked for in a narrow face does not lie over the canvas");
  assert.equal(value(open, "display"), "flex");
});

test("The inspector comes in only while something is picked or a tab is asked for, and its button turned off keeps it away", () => {
  const face = app("design/DesignFace.tsx");
  assert.match(face, /const picked = useDesign\(\(s\) => s\.sel\.length > 0\);/, "the face does not know whether anything is picked");
  assert.match(face, /const inspShown = inspOpen && \(picked \|\| asked\);/, "the inspector shows with nothing picked and nothing asked for, or past its button turned off");
  assert.match(face, /\{inspShown && \(\s*<div className="ld-insp-col"/, "the inspector's column is drawn whether or not it should show");
  // An ask lasts until the pick changes, so letting go of what was picked sends the column away again.
  assert.match(face, /useEffect\(\(\) => setAsked\(false\), \[picked\]\);/);
  // A tab asked for (the checks chip's Open Checks) brings the column in on that tab even with nothing picked: the face hears it, not only the inspector.
  const handler = span(face, "const hear = (e: Event) => {", 'window.addEventListener("ld:insp-tab", hear)');
  for (const step of ["keepTab(id);", "keepInsp(true);", "setAsked(true);"]) assert.ok(handler.includes(step), `a tab asked for does not ${step}`);
  // The key reaches the toggle as it is now, not as it was when the listener was set.
  assert.match(face, /matches\(e, "mod\+alt\+i"\)\) return done\(\), toggleNow\.current\(\);/, "⌥⌘I toggles a stale copy of the inspector's state");
  // While a kept copy is shown, the inspector coming in on a pick is out of reach as the rest is.
  assert.match(face, /<div className="ld-insp-col" inert=\{old \|\| undefined\}>/);
});

test("Build is said once, in the top row: the inspector has no Build tab or foot, and the top row's Build popover holds what the tab did", () => {
  const tabs = app("design/inspect/tabs.ts");
  const ids = [...tabs.matchAll(/\{ id: "(\w+)", label: "([^"]+)"/g)].map((m) => `${m[1]}:${m[2]}`);
  assert.deepEqual(ids, ["style:Style", "code:HTML", "checks:Checks"], "the inspector's tabs are not Style, HTML and Checks");
  assert.doesNotMatch(tabs, /from "\.\.\/BuildTab"/, "the inspector still has a Build tab");
  assert.doesNotMatch(app("design/BuildTab.tsx"), /\bFOOT\b/, "Build's foot is still in the inspector");
  const top = span(app("design/BuildTab.tsx"), "export function TopBuild(", "export function WaitRow(");
  // The popover holds every frame and its state (the Build tab's body), and the foot with the waiting changes and the one ink action.
  assert.match(top, /<Pop\s[\s\S]*?triggerClass="lc-btn ld-top-build"/, "the top row's Build does not open a popover");
  assert.match(top, /<BuildTab \/>[\s\S]*<BuildFoot \/>/, "the popover does not hold the frames and the foot that sends");
  assert.doesNotMatch(top, /showInspectorTab|onShow/, "the top row's Build still sends you to the inspector");
  const foot = span(app("design/BuildTab.tsx"), "function BuildFoot(", "export function TopBuild(");
  for (const word of ["Send to code", "Update code", "Build"]) assert.ok(foot.includes(word), `the popover's foot lost ${word}`);
  // A frame's Screen or Not for code is a side menu of the popover: a Pop of its own would count its press as outside the popover and close both before the pick.
  const screen = span(app("design/BuildTab.tsx"), "function ScreenRow(", "\n}\n");
  assert.match(screen, /<SubMenu /, "a frame's Screen menu is a Pop inside the popover");
  assert.doesNotMatch(screen, /<Pop /);
});

test("The checks chip sits in the top row before Compare, the Checks tab shows only while the checks are on, and the top row's ··· turns them back on", () => {
  const row = span(app("design/DesignFace.tsx"), "function TopRow(", "/** A project's tile");
  assert.ok(row.includes("<ChecksChip />"), "the top row has no checks chip");
  assert.ok(row.indexOf("<ChecksChip />") < row.indexOf("<TopBuild />"), "the checks chip is not before Compare");
  const tabs = app("design/inspect/tabs.ts");
  assert.match(tabs, /\{ id: "checks"[^}]*shown: "checks"/, "the Checks tab is not marked as shown only with the checks on");
  const insp = app("design/Inspector.tsx");
  assert.match(insp, /const checksOn = useChecksOn\(\);\s*const tabs = checksOn \? TABS : TABS\.filter\(\(t\) => t\.shown !== "checks"\);/, "the Checks tab shows with the checks off");
  assert.match(insp, /\{tabs\.map\(\(t, i\) => \{/, "the strip draws every tab, Checks with the checks off");
  const more = span(app("design/DesignFace.tsx"), "function TopMore(", "function TopRow(");
  assert.match(more, /\{!checksOn && <Row title="Turn checks on"[^\n]*setChecksOn\(true\)/, "with the checks off there is no way to turn them on in the top row's ···");
});
