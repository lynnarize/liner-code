/*
  The polish build's fixes to Liner Design and Liner Security (the QA audit's FACES findings, 2026-12-04). The pure parts
  (where the say bar stands, what a layer is called, what a thumbnail is given to draw) are run; the rest is read from the
  stylesheets and the source as written. Run with `node --test engine/test/polish-faces.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { TreeNode } from "../../contracts/src/index.ts";
import { nameIn, nameLayers } from "../../ui/src/app/design/layer-names.ts";
import { LABEL_H, SAY_GAP, SAY_H, SAY_W, sayPlace, type Box } from "../../ui/src/app/design/say-place.ts";
import { noScripts } from "../../ui/src/app/design/thumb-doc.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string) => {
  const found = blocks(css, selector);
  assert.ok(found.length, `no rule for ${selector}`);
  return found[found.length - 1];
};

const overlaps = (a: Box, b: Box) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
const barAt = (at: { x: number; top: number }): Box => ({ left: at.x - SAY_W / 2, top: at.top, width: SAY_W, height: SAY_H });
const node = (id: string, kind: TreeNode["kind"], name: string, tag = "div", children: TreeNode[] = []): TreeNode => ({ id, tag, name, kind, rect: { x: 0, y: 0, w: 10, h: 10 }, children });

/* ---------- Liner Design ---------- */

test("Liner Design's top row gives way in steps by measuring itself, not at two fixed widths that let it spill at 1100", () => {
  const face = src("app/design/DesignFace.tsx");
  assert.match(face, /function useFold\(bar: React\.RefObject<HTMLElement \| null>\)/, "the top row doesn't measure what fits");
  assert.match(face, /<header ref=\{bar\} className="ld-bar" data-drag>/, "the top row isn't the one measured");
  const css = sheet("app/design/design-face.css");
  assert.doesNotMatch(css, /@container ld-bar \(max-width/, "the top row still folds at fixed widths, which let it spill past the window at 1100");
  assert.match(css, /\.ld-bar:is\(\[data-fold="1"\], \[data-fold="2"\], \[data-fold="3"\]\) > \.ld-crumb \{\s*display: none;/, "the crumb is not the first to go");
  assert.match(css, /\.ld-bar\[data-fold="3"\] :is\(\.ld-ver, \.ld-zoom > svg:last-child\) \{\s*display: none;/, "the kept copies and the zoom's chevron don't go last");
});

test("In a narrow Design window the dock sits in the free part beside an overlaid inspector or layers column", () => {
  const css = src("app/design/design-face.css");
  assert.match(css, /\.ld-face\[data-insp\] \.ld-dock:not\(\[data-place\]\) \{\s*right: min\(292px, 88%\);/, "the dock stays under the overlaid inspector, where Send can't be pressed");
  assert.match(css, /\.ld-face\[data-col\] \.ld-dock:not\(\[data-place\]\) \{\s*left: min\(236px, 88%\);/, "the dock stays under the overlaid layers column, where + can't be pressed");
});

test("The Page row and the layer rows keep their height and share one row: 28 high at the regular weight, 8 apart", () => {
  const css = sheet("app/design/design-face.css");
  assert.equal(value(one(css, ".ld-side-list > *"), "flex"), "none", "the side list squeezes its rows instead of scrolling");
  const page = one(css, ".ld-tr");
  assert.equal(value(page, "flex"), "none");
  assert.equal(value(page, "font-weight"), "400", "the Page row is bolder than the layer rows");
  assert.equal(value(page, "gap"), "8px");
  assert.equal(value(one(css, ".ld-ly b"), "font-weight"), "400");
});

test("The say bar under a whole frame goes over its name when the next row's names lie under it", () => {
  const frame = { left: 100, top: 100, width: 400, height: 200 };
  const nextName: Box = { left: 100, top: 330 - LABEL_H, width: 200, height: 18 };
  const at = sayPlace({ pick: frame, frame, whole: true, others: [nextName], floor: 800 });
  assert.ok(at.top < frame.top - LABEL_H, "the bar doesn't go above the frame's name");
  assert.ok(!overlaps(barAt(at), nextName), "the bar lies on another frame's name");
  assert.ok(!overlaps(barAt(at), frame), "the bar covers the frame it is about");
});

test("The say bar under a whole frame stays under it when the canvas is free there", () => {
  const frame = { left: 100, top: 100, width: 400, height: 200 };
  const at = sayPlace({ pick: frame, frame, whole: true, others: [], floor: 800 });
  assert.equal(at.top, frame.top + frame.height + SAY_GAP);
  assert.equal(at.x, 300);
});

test("The say bar for something inside a frame stands outside the frame, on its emptier side and within its width", () => {
  const frame = { left: 100, top: 400, width: 400, height: 300 };
  const pick = { left: 420, top: 600, width: 60, height: 20 };
  // More canvas above the frame than under it (the dock's top at 760): the bar goes above, clear of the frame's name.
  const at = sayPlace({ pick, frame, whole: false, others: [], floor: 760 });
  assert.ok(at.top + SAY_H <= frame.top - LABEL_H, "the bar covers the frame or its name");
  assert.ok(at.x - SAY_W / 2 >= frame.left && at.x + SAY_W / 2 <= frame.left + frame.width, "the bar runs past the frame's sides");
  // With the room under it, it goes under.
  const under = sayPlace({ pick, frame: { ...frame, top: 60 }, whole: false, others: [], floor: 900 });
  assert.equal(under.top, 60 + 300 + SAY_GAP);
});

test("The HTML tab with a whole frame picked says to pick something inside it and offers the frame's HTML", () => {
  const code = src("app/design/CodeTab.tsx");
  assert.match(code, /if \(whole && !frame\) return <WholeFrame id=\{whole\} \/>;/, "a whole frame still shows the empty Pick something note");
  assert.match(code, /title=\{`Pick something inside \$\{name\} to see its HTML`\}/);
  assert.match(code, /Copy frame HTML/);
});

test("The open designs menu ticks the open one once, at its end, and each design row has a frame's icon", () => {
  const tabs = src("app/design/Tabs.tsx");
  assert.match(tabs, /<Row title=\{nameOf\(t\)\} icon=\{<HashIcon size=\{16\} weight=\{WEIGHT\} aria-hidden focusable=\{false\} \/>\} on=\{k === at\} keepIcon/, "a design row has no icon of its own, so its tick shows twice");
  assert.match(tabs, /triggerClass="lc-tt ld-tt" trigger=\{<><span className="lc-title">\{name\}<\/span><I\.caret size=\{16\} \/><\/>\}/, "the design's title is not the Code face's title pick");
});

test("A layer's checks read as the canvas label does, a warning mark and amber, and Load a skill says how many more", () => {
  assert.match(src("app/design/ChecksTab.tsx"), /<span className="ld-ck-ly" data-bad role="img" aria-label=\{`\$\{n\} to fix`\} title=\{`\$\{n\} to fix`\}>\s*<I\.alert size=\{12\} \/>/);
  assert.match(sheet("app/design/checks.css"), /\.ld-ck-ly\[data-bad\] \{\s*color: var\(--l-warn-text, var\(--l-warn\)\);/);
  assert.match(src("app/design/Skills.tsx"), /\{rest > 0 && <span className="ld-m">\{rest\} more<\/span>\}/, "Load a skill's count is a bare number");
});

test("Versions count turns from 1, call the first copy Before the first turn, and step with Older copy and Newer copy", () => {
  const v = src("app/design/Versions.tsx");
  assert.match(v, /export const turnName = \(turn: number\) => \(turn > 0 \? `Turn \$\{turn\}` : "Before the first turn"\);/);
  assert.doesNotMatch(sheet("app/design/Versions.tsx"), /`Turn \$\{v\.turn\}`|Turn 0/, "a copy can still be called Turn 0");
  assert.match(v, /<Row title="Older copy"/);
  assert.match(v, /<Row title="Newer copy"/);
  assert.match(src("app/design/DesignFace.tsx"), /"Bring back the copy from before the first turn"/);
});

test("Build state shows only once a frame is built: no Not built head note and no Compare before then", () => {
  const b = src("app/design/BuildTab.tsx");
  assert.match(b, /\{built\.length > 0 && <span className="ld-bt-s">Not built<\/span>\}/, "Not built shows before anything is built");
  assert.match(b, /\{\(comparing \|\| target\) && \(\s*<button\s+type="button"\s+className="lc-btn ld-top-cmp l-focus"\s+data-kind="ghost"/, "Compare shows with nothing built to compare");
});

test("Liner Design's top row: every control 28 high, the checks as an icon and amber words, Build the one ink button", () => {
  const face = sheet("app/design/design-face.css");
  assert.equal(value(one(face, ".ld-zoom"), "height"), "28px");
  assert.equal(value(one(sheet("app/design/build.css"), ".ld-ver-t"), "height"), "28px");
  assert.match(src("app/design/ChecksTab.tsx"), /triggerClass="ld-zoom ld-ck-chip"/, "the checks are a chip of their own, not a plain control of the row");
  assert.equal(value(one(sheet("app/design/checks.css"), ".ld-zoom.ld-ck-chip[data-warn]"), "color"), "var(--l-warn-text)");
  assert.match(src("app/design/BuildTab.tsx"), /triggerAttrs=\{\{ "data-kind": "ink", title:/);
});

test("The intro's picture shows the foot's real switch, Code, Design and Security, and its open point is never a sunken well", () => {
  const intro = src("app/design/Intro.tsx");
  for (const face of ["Code", "Design", "Security"]) assert.match(intro, new RegExp(`<b[^>]*>[\\s\\S]{0,160}?${face}`), `the picture's switch has no ${face} row`);
  const css = sheet("app/design/intro.css");
  // Its base is the plate a picked point wears (builder T's ruling for the same rule, SETTINGS-45); never the well that read as a hole.
  assert.notEqual(value(one(css, '.ld-in-pt[data-auto][aria-pressed="true"]'), "background"), "var(--lc-well)");
  assert.equal(value(blocks(css, ".ld-in-prog")[0], "background"), "var(--l-wash)", "the progress over the open point is a darker plate");
});

test("Layers are named by what they are and hold, and no two siblings share a name", () => {
  const root = node("r", "stack", "Frame", "body", [
    node("a", "image", "Img", "img"),
    node("b", "box", "Wm", "div"),
    node("c", "box", "Div", "div"),
    node("d", "stack", "", "div", [node("d1", "text", "Hi", "span"), node("d2", "text", "Yo", "span")]),
    node("e", "stack", "div", "div", [node("e1", "box", "", "i"), node("e2", "box", "", "i")]),
    node("f", "text", "Tuesday 11 November", "p"),
    node("g", "stack", "Navigation", "nav"),
  ]);
  const named = nameLayers(root);
  const names = named.children.map((c) => c.name);
  assert.deepEqual(names, ["Picture", "Box 1", "Box 2", "Group of 2 · 1", "Group of 2 · 2", "Tuesday 11 November", "Navigation"]);
  assert.equal(new Set(names).size, names.length, "two siblings share a name");
  assert.ok(!names.some((n) => /^(Div|Wm|Img)$/.test(n)), "a tag or a class's few letters is still a name");
  // Short words in a text are its words, not a guess.
  assert.deepEqual(named.children[3].children.map((c) => c.name), ["Hi", "Yo"]);
  assert.equal(nameIn(named, "e2"), "Box 2");
  const store = src("app/design/store.ts");
  assert.match(store, /const root = nameLayers\(await frames\.tree\(frame\)\);/, "the outline is shown with the agent's guesses");
  assert.match(store, /name: nameIn\(state\.tree\[first\.frame\], read\.id\) \?\? read\.name/, "the inspector's head names a layer differently from Layers");
});

test("A design's thumbnail is given its page without scripts, so its empty sandbox refuses nothing and logs no error", () => {
  const page = `<!doctype html><html><head><script src="app.js"></script><SCRIPT type="module">import x from "y"; if (a < b) go();</SCRIPT></head><body><h1>Tide</h1><script>let s = "</div>";</script><p>Low water</p></body></html>`;
  const out = noScripts(page);
  assert.doesNotMatch(out, /<script/i, "a script is left in the thumbnail's page");
  assert.match(out, /<h1>Tide<\/h1><p>Low water<\/p>/, "the page's own words went with the scripts");
  assert.equal(noScripts("<p>a</p><script>never closed"), "<p>a</p>", "a script left open at the end stays in");
  assert.equal(noScripts("<p>No script here</p>"), "<p>No script here</p>");
  const drawer = src("app/design/Drawer.tsx");
  assert.match(drawer, /function docOf\(html: string, base: string(?:, under = "frames\/")?\) \{[\s\S]*?html = noScripts\(html\);/, "the thumbnail's page keeps its scripts");
  assert.match(drawer, /<iframe\s+className="ld-dr-thf"[^>]*?\ssandbox=""\s/, "the thumbnail's sandbox is no longer empty");
});

test("The Design sidebar has one New design control: no + in the list's head and no button in the empty list", () => {
  const drawer = src("app/design/Drawer.tsx");
  assert.doesNotMatch(drawer, /trigger=\{<I\.plus size=\{16\} \/>\}/, "the list's head still has its own + for a new design");
  assert.match(drawer, /<SubMenu title="New design in a folder" icon=\{<I\.plus size=\{16\} \/>\} label="New design in a folder"/, "a new design in a folder has no place in the ··· menu");
  const none = drawer.slice(drawer.indexOf('<div className="lc-sb-none">'), drawer.indexOf("const body ="));
  assert.doesNotMatch(none, /<button/, "the empty list still has a New design button of its own");
});

test("The Design and Security list menus use Code's words, Active, Archived and Filter, with an icon on every row", () => {
  const drawer = src("app/design/Drawer.tsx");
  assert.match(drawer, /<Row title="Active designs" icon=\{<I\.list size=\{16\} \/>\} keepIcon on onPick=\{close\} \/>/);
  assert.match(drawer, /<Row title="Filter designs" icon=\{<N\.search size=\{16\} \/>\} keepIcon/);
  const side = src("app/security/Side.tsx");
  assert.match(side, /<Row title="Active scans and fixes" icon=\{<I\.list size=\{16\} \/>\} keepIcon on onPick=\{close\} \/>/, "Security's first row is a bare Active with no icon");
  assert.match(side, /<Row title="Archived" icon=\{<I\.box size=\{16\} \/>\} keepIcon/);
  assert.match(side, /<Row title="Filter scans and fixes" icon=\{<N\.search size=\{16\} \/>\} keepIcon/);
});

test("Tabs in the Design inspector and on Security's pages are one part, 28 high at 13px", () => {
  const insp = one(sheet("app/design/inspector.css"), ".ld-itab");
  const sec = one(sheet("app/security/security.css"), ".ls-sg");
  for (const [p, want] of [["height", "28px"], ["font-size", "13px"], ["font-weight", "500"], ["padding", "0 10px"], ["gap", "6px"]] as const) {
    assert.equal(value(insp, p), want, `the inspector's tab ${p} is not ${want}`);
    assert.equal(value(sec, p), want, `Security's tab ${p} is not ${want}`);
  }
});

test("Floating parts over the canvas are lifted with the app's float shadow, and frames carry only their ring", () => {
  const face = sheet("app/face.css");
  assert.equal(value(one(face, ":root"), "--ld-pop"), "var(--lc-float-shadow)");
  assert.doesNotMatch(face, /--ld-pop: 0 0 0/, "the dark look keeps a drop shadow of its own for what floats");
  assert.equal(value(one(sheet("app/design/build.css"), ".ld-scrub"), "box-shadow"), "var(--lc-float-shadow)");
  assert.equal(value(one(sheet("app/design/design-face.css"), ".ld-frame"), "box-shadow"), "0 0 0 0.5px var(--lc-line2)", "a frame still floats over the sheet on a drop shadow");
});

/* ---------- Liner Security ---------- */

test("The Problems tabs count what Filter and the find field leave, so a tab's number is the rows it shows", () => {
  const page = src("app/security/Findings.tsx");
  assert.match(page, /const tabCounts = useMemo\(\(\) => \{[\s\S]*?if \(!kept\(f\)\) continue;/, "the tabs count before the filter");
  // The tabs are the round switch the Inbox's head has (lit sheets, 2026-12-12): each carries its count from tabCounts.
  assert.match(page, /options=\{TABS\.map\(\(t\) => \(\{ value: t\.value, label: t\.label, count: list \? tabCounts\[t\.value\] : undefined \}\)\)\}/);
  assert.match(page, /\.filter\(\(f\) => inTab\(f, tab\) && kept\(f\)\)/, "the list and its tabs narrow by different rules");
});

test("A scan's row is lit while Problems shows only what it found, and the page's title names the scan", () => {
  const side = src("app/security/Side.tsx");
  assert.match(side, /const current = opened\(s\.threadId\) \|\| shownScan === s\.id;/, "the scan's row is never lit on its Problems page");
  assert.match(side, /<ProblemsNav current=\{shownScan \? undefined : on\("findings"\)\}/, "Problems stays lit beside the scan's row");
  assert.match(src("app/security/Findings.tsx"), /title=\{scan && scanRec \? `\$\{scanName\(scanRec\)\} · Problems` : "Problems"\}/);
});

test("While a fix says it is ready, the tray's Commit and the change card's Review step aside for its one next step", () => {
  assert.match(src("app/security/ScanSession.tsx"), /<section className="lsr-card lsf-card" aria-label="Fix status" data-ready=\{tone === "warn" \|\| undefined\}>/);
  assert.match(sheet("app/security/scan.css"), /\.lsf-fix:has\(\.lsf-card\[data-ready\]\) :is\(\.lc-trow-commit, \.lc-ledger-h > \.lc-btn\) \{\s*display: none;/, "three ways to commit show at once");
});

test("Overview's top row has no Start a scan of its own: the sidebar and ⌘N start one, and the answer's next step is the one ink button", () => {
  const o = src("app/security/Overview.tsx");
  const top = o.slice(o.indexOf('<PageTop title="Overview"'), o.indexOf("</PageTop>"));
  assert.doesNotMatch(top, /Start a scan<\/|lo-go/, "the top row still starts a scan");
  assert.equal(blocks(sheet("app/security/overview.css"), ".ls-top .lo-go").length, 0);
});

test("Security's titles are the Code face's: the shared page title, and a scan's head is Code's crumb and title pick", () => {
  // Since the polish build's second phase the shared .lc-title is 13/500 on the type tokens, and Security sets nothing of its own on it.
  assert.equal(blocks(sheet("app/security/security.css"), ".ls-top .lc-title").length, 0, "Security's page titles keep a size of their own");
  const scan = src("app/security/ScanSession.tsx");
  assert.match(scan, /<span className="lc-crumb-tile" style=\{\{ "--lc-tile": projectTint\(project\.id\) \} as CSSProperties\}>\{tileLetters\(project\.name\)\}<\/span>/, "the scan's crumb has no project tile");
  assert.match(scan, /className="lc-tt-pop" triggerClass="lc-tt" trigger=\{<><span className="lc-title">\{name\}<\/span><I\.caret size=\{16\} \/><\/>\}/, "the scan's title is no pick");
  assert.match(scan, /\{isScan && finished && <Row title="Scan again"/, "Scan again is not in the title's menu");
  assert.doesNotMatch(scan, /More for this scan/, "a ··· beside the title still holds what its menu holds");
  assert.equal(blocks(sheet("app/security/scan.css"), ".lsc-crumb").length, 0);
});

test("Security's top-row picks are 28 high at 13px, as Code's are", () => {
  for (const [file, sel] of [["app/security/overview.css", ".lo-cb"], ["app/security/findings.css", ".lf-proj"]] as const) {
    const b = one(sheet(file), sel);
    assert.equal(value(b, "height"), "28px", `${sel} is not 28 high`);
    assert.equal(value(b, "font-size"), "13px", `${sel} is not 13px`);
  }
  // Problems' project pick stands beside its title on the sheet since the lit sheets (2026-12-12): a round pick, the pill's shape.
  assert.equal(value(one(sheet("app/security/findings.css"), ".lf-proj"), "border-radius"), "var(--lc-r-pill)");
});

test("Every row action in Security has the one wash look, never filled on one row and plain on the next", () => {
  for (const file of ["Overview.tsx", "Projects.tsx", "ScanSession.tsx"]) assert.doesNotMatch(src(`app/security/${file}`), /data-kind=\{[^}]*"ghost"/, `${file} picks a row action's look by the row`);
});

test("A problem's status is the app's one tag on its row, as the Inbox's rows carry theirs, and the severity tag is the app's one tag at 18, 11/500 on the tag corner", () => {
  // Since the lit sheets (2026-12-12) a row's states are the Inbox's tags (ui.tsx Tag), a fix ready in the warn tone, with no word look of their own.
  assert.equal(blocks(sheet("app/security/findings.css"), ".lf-chip").length, 0, "a problem's status still has a look of its own");
  assert.match(src("app/security/Findings.tsx"), /<Tag key="s" tone="warn"><StateMark state="needs" size=\{12\} still \/>Fix ready<\/Tag>/);
  const sev = one(sheet("app/security/security.css"), ".ls-sev");
  assert.equal(value(sev, "height"), "18px");
  assert.equal(value(sev, "font-size"), "var(--lc-t-tag)");
  assert.equal(value(sev, "font-weight"), "500");
  assert.equal(value(sev, "border-radius"), "var(--lc-r-tag)");
});

test("A project's mark in Security is the app's one tile, not a folder icon or a bigger tile of its own", () => {
  assert.match(src("app/security/Overview.tsx"), /<ProjectTile id=\{p\.projectId\} name=\{p\.name\} \/>/);
  assert.doesNotMatch(src("app/security/Overview.tsx"), /className="lo-tile"/);
  const projects = src("app/security/Projects.tsx");
  assert.match(projects, /<ProjectTile id=\{p\.projectId\} name=\{p\.name\} \/>\s*<span className="lo-tl1">/, "the Projects page marks a project with a folder icon");
  assert.equal(blocks(sheet("app/security/overview.css"), ".lo-tile").length, 0);
});

test("Overview's chart readout is the app's tooltip, over the line, so it never lies on the caption", () => {
  const tip = one(sheet("app/security/overview.css"), ".lo-tip");
  assert.equal(value(tip, "box-shadow"), "var(--lc-float-shadow)");
  // A tooltip is at the row corner (board 1), the menu's 12 being for menus.
  assert.equal(value(tip, "border-radius"), "var(--lc-r-row)");
  assert.equal(value(tip, "padding"), "4px 8px");
  assert.equal(value(tip, "font-size"), "12px");
  assert.equal(value(tip, "font-weight"), "500");
  assert.equal(value(tip, "bottom"), "calc(100% + 6px)", "the readout hangs down over the caption");
  assert.equal(value(tip, "top"), undefined);
});

test("The narrow Found panel is lifted with the float shadow, and a scan's answers are menu rows at 13px", () => {
  const scan = sheet("app/security/scan.css");
  assert.equal(value(one(scan, ".lsc-scan[data-narrow] .lsc-found"), "box-shadow"), "var(--lc-float-shadow)");
  const opt = one(scan, ".lsc-ask-opt");
  assert.equal(value(opt, "font-size"), "13px");
  assert.equal(value(opt, "border-radius"), "var(--lc-r-row)");
});
