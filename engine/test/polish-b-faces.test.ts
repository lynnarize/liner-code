/*
  The polish build's second phase for Liner Design and Liner Security (board 6, "Design and Security work the way Code
  already does", as the owner approved it on 2026-12-05). The engine part is a behaviour test: design.all lists what a Code
  session drew under its project from the first open. The rest reads the UI's source and CSS with small helpers, in the
  style of line-and-dot.test.ts. Run with `node --test engine/test/polish-b-faces.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { createFile, designCtx } from "../src/canvas.ts";
import { allDesigns, type StartHost } from "../src/design-start.ts";
import { Designs } from "../src/designs.ts";
import { Store } from "../src/store.ts";

const ui = join(import.meta.dirname, "../../ui/src/app");
const read = (p: string) => readFileSync(join(ui, p), "utf8");
/** The source with its comments taken out, so a rule is found in the code and not in the words about it. */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
/** The text from `from` to the first `to` after it. */
function span(s: string, from: string, to: string) {
  const i = s.indexOf(from);
  assert.ok(i >= 0, `${from} is not there`);
  const j = s.indexOf(to, i + from.length);
  return s.slice(i, j < 0 ? undefined : j + to.length);
}
/** The declarations of a CSS rule whose selector is exactly `sel`, the last one in the file that has it. */
function rule(css: string, sel: string) {
  const re = new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "g");
  let m: RegExpExecArray | null;
  let last = "";
  while ((m = re.exec(css))) last = m[2];
  assert.ok(last, `no rule for ${sel}`);
  return last;
}

/* ---------- Topic 1: a design a Code session drew is listed from the first open (FACES-07) ---------- */

const thread = (id: string, p: Partial<Thread> = {}): Thread => ({ id, projectId: "site", title: "Design a home screen", agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...p });
const page = (body: string) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;

function setup() {
  const home = mkdtempSync(join(tmpdir(), "lc-pbf-home-"));
  const root = mkdtempSync(join(tmpdir(), "lc-pbf-site-"));
  const store = new Store(home);
  store.putProject({ id: "site", name: "Sample project", path: root, git: false, createdAt: 1 });
  const designs = new Designs(store);
  designs.cwdOf = () => root;
  const env = { PATH: "/usr/bin:/bin", HOME: home } as NodeJS.ProcessEnv;
  const ctx = designCtx(store, { env });
  // design.all reads only the store and the canvas.
  const host = { store, ctx: () => ctx, env } as unknown as StartHost;
  return { home, root, store, designs, ctx, host };
}

test("A design a Code session showed is listed under its project from the first open, marked as from Code, until its folder holds a design file of that name", () => {
  const { root, store, designs, ctx, host } = setup();
  store.putThread(thread("t1"));
  designs.show("t1", { title: "Tide screen", html: page("<h1>High water</h1>"), size: "phone" });
  // Before the fix the project had no design file, so design.all left it out and the sidebar said "No designs yet".
  const first = allDesigns(host);
  const site = first.find((x) => x.project.id === "site");
  assert.ok(site, "a project whose Code session drew a design is not listed");
  assert.deepEqual(site.files, [], "a design file was made just by listing");
  assert.deepEqual(site.code?.map((d) => [d.threadId, d.title, d.size]), [["t1", "Tide screen", "phone"]]);
  // Another version of the same design is still one row.
  designs.show("t1", { title: "Tide screen", html: page("<h1>High water, larger</h1>") });
  assert.equal(allDesigns(host).find((x) => x.project.id === "site")?.code?.length, 1, "a design is listed once per version");
  // Opened in Liner Design it is a design file of the same name in the session's folder: from then on it is listed as that file only.
  createFile(ctx, root, "Tide screen");
  const after = allDesigns(host).find((x) => x.project.id === "site");
  assert.deepEqual(after?.files.map((f) => f.title), ["Tide screen"]);
  assert.equal(after?.code, undefined, "a design brought in is still listed as from Code");
});

test("Only a Code session's own designs are listed from Code: not an archived session's, a side chat's, a scan's or a design session's", () => {
  const { store, designs, host } = setup();
  store.putThread(thread("old", { archived: true }));
  store.putThread(thread("side", { sideOf: "old" }));
  store.putThread(thread("scan", { security: { kind: "scan" } as Thread["security"] }));
  store.putThread(thread("drawn", { design: { file: "landing" } }));
  for (const id of ["old", "side", "scan", "drawn"]) designs.show(id, { title: `Page of ${id}`, html: page(id) });
  assert.equal(allDesigns(host).find((x) => x.project.id === "site"), undefined, "a session that isn't a Code one put its design in the list");
});

/* ---------- Topic 1: Design Home and its sidebar read like Code's (FACES-44, 43, 07) ---------- */

test("The Library has Code Home's head: the headline over the box, where the design lives as a chip in the box's tray, and an empty canvas among the ways to start", () => {
  const home = read("design/DesignHome.tsx");
  assert.match(home, /<div className="ld-lib-ask">\s*<h1 className="ld-lib-h1">What should we draw\?<\/h1>/, "the Library has no headline over its box");
  const chip = span(home, "function PlaceChip(", "\n}\n");
  assert.match(chip, /triggerClass="lc-seg-b ld-place"/, "the place is not a chip in the tray");
  assert.doesNotMatch(chip, /triggerClass="lc-home-name"/);
  assert.match(chip, /<I\.folder size=\{14\} \/>/, "on its own the chip has no folder icon");
  assert.match(home, /\{ key: "place", [^\n]*chip: <PlaceChip place=\{project \? place : OWN\} onPlace=\{setPlace\} \/> \}/, "the place chip isn't always in the tray");
  // An empty design starts quietly under the box, now that New design opens this page and makes nothing.
  assert.match(home, /<button type="button" className="ld-lib-start l-focus" onClick=\{empty\}>\s*<I\.plus size=\{14\} \/>\s*Empty canvas/);
});

test("A design's row is two lines beside a 60 by 40 picture of its first frame (board Library), the pen when nothing is drawn yet", () => {
  const drawer = read("design/Drawer.tsx");
  const css = read("design/drawer.css");
  assert.match(drawer, /const TW = 60;/, "the picture is not 60 wide");
  assert.doesNotMatch(code(css), /--lc-sb-words/, "the drawer still pushes a design's words in by Code's line");
  assert.doesNotMatch(code(css), /\.lc-sb-nd-s\s*\{/, "the drawer still styles Code's stop slot");
  const th = rule(css, ".ld-dr-th");
  assert.match(th, /width: 60px;/);
  assert.match(th, /height: 40px;/);
  assert.match(rule(css, ".ld-dr-row"), /height: 54px;/, "a design's row is not 54 high");
  assert.match(drawer, /\{empty && <I\.design size=\{14\} \/>\}/, "a design with nothing drawn is still a dark box");
  assert.match(drawer, /empty=\{!f\.unreadable && \(!f\.thumb \|\| page === null\)\}/);
});

test("The Design sidebar and the Library list a Code session's design with its project, say From Code, and opening it brings it in", () => {
  const drawer = read("design/Drawer.tsx");
  assert.match(drawer, /for \(const c of x\.code \?\? \[\]\) entries\.push\(/, "design.all's Code designs are not listed");
  assert.match(drawer, /if \(e\.code\) return <CodeRow e=\{e\} c=\{e\.code\} live=\{live\} watch=\{watch\} \/>;/);
  assert.match(drawer, /<span className="ld-dr-facts">From Code · \{e\.project\.name\}<\/span>/);
  assert.match(read("design/Library.tsx"), /\{code \? `From Code · \$\{project\.name\}` :/, "a card of a Code session's design doesn't say so");
  assert.match(span(drawer, "function openCode(", "\n}\n"), /m\.openInLinerDesign\(t, \{ design: c\.design, title: c\.title, size: c\.size \}\)/, "opening it doesn't bring it in as Open in Liner Design does");
});

/* ---------- Topic 2: the canvas says only what's live, and says when Play is on (FACES-49, 12, 34) ---------- */

test("A frame's label says its name and checks always, its size only when pointed at or picked, its build facts only once something is built", () => {
  const canvas = read("design/Canvas.tsx");
  assert.match(canvas, /const sized = picked \|\| hover\?\.frame === f\.id;/);
  assert.equal((canvas.match(/<span className="ld-num" data-shy=\{sized \? undefined : ""\}>/g) ?? []).length, 2, "a frame's size is said on every label");
  const css = read("design/design-face.css");
  assert.match(rule(css, ".ld-label .ld-num[data-shy]"), /display: none;/);
  assert.match(rule(css, ".ld-label:hover .ld-num[data-shy]"), /display: block;/);
  const mark = span(read("design/BuildTab.tsx"), "export function FrameMark(", "\n}\n");
  const built = mark.indexOf('if (!Object.values(all).some((x) => x.state !== "none")) return null;');
  assert.ok(built > 0, "a frame says its build state before anything is built");
  assert.ok(built < mark.indexOf("Not for code"), "Not for code shows before anything is built");
});

test("Play shows a banner where the versions banner speaks, with Esc and Stop, and the Say bar and handles stay away", () => {
  const face = read("design/DesignFace.tsx");
  const bar = span(face, "function PlayBar(", "\n}\n");
  assert.match(bar, /className="ld-scrub ld-play" role="status"/, "Play has no banner of the versions banner's shape");
  assert.match(bar, /<b>Playing:<\/b> try the screens as they would run\./);
  assert.match(bar, /<kbd className="ld-kc">esc<\/kbd>/);
  assert.match(bar, /<PaneButton onClick=\{\(\) => design\.setTool\("select"\)\}>Stop<\/PaneButton>/);
  assert.match(face, /<EmptyHint \/>\s*<PlayBar \/>/, "the banner isn't on the canvas");
  assert.match(read("design/build.css"), /\[data-ld-play\] :is\(\.ld-say, \.ld-way-keep, \.ld-sel\) \{\s*display: none;/);
});

test("The inspector reads at 13: its fields and choices at 13 with the field's corner, its section names at 500", () => {
  const css = read("design/inspector.css");
  assert.doesNotMatch(code(css), /12\.5px/, "the inspector still sets 12.5");
  const fld = rule(css, ".ld-fld");
  assert.match(fld, /font-size: 13px;/);
  assert.match(fld, /border-radius: var\(--lc-r-field\);/, "a field keeps the row's corner");
  assert.match(rule(css, ".ld-stops > button"), /font-size: 13px;/);
  // The inspector is the right panel's Design tab since the redraw (2026-12-13).
  assert.match(rule(css, ".ld-panel .lc-pane-lab"), /font-weight: 500;/);
});

/* ---------- Topic 3: every problem sits in one tab (FACES-13) ---------- */

test("Problems has three tabs, Open, Fixed and Not a problem, and a Fixing chip narrows Open, so the counts add up", () => {
  const f = read("security/Findings.tsx");
  const tabs = span(f, "const TABS:", "];");
  assert.doesNotMatch(tabs, /"fixing"/, "Fixing is still a tab beside Open");
  assert.deepEqual([...tabs.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]), ["Open", "Fixed", "Not a problem"]);
  // The tabs are the round switch since the lit sheets (2026-12-12): Fixing shows Open picked.
  assert.match(f, /value=\{tab === "fixing" \? "open" : tab\}/, "Open isn't the tab picked while Fixing narrows it");
  const chip = span(f, "<Chip\n", "</Chip>");
  assert.match(chip, /on=\{tab === "fixing"\}/);
  assert.match(chip, /count=\{tabCounts\.fixing\}/);
  assert.match(chip, /const next = tab === "fixing" \? "open" : "fixing";/);
  assert.match(read("security/Overview.tsx"), /<b>\{counts\.fixing\}<\/b>of them\s*<small>being fixed<\/small>/, "Overview still counts fixing as a place of its own");
});

/* ---------- Topic 4: Security's sidebar and search sit where the other faces put them (FACES-20, 31, 32) ---------- */

test("Row 1 starts something in every face and a Library is row 2 in all three; Start a scan wears the shield with a plus", () => {
  const side = read("Sidebar.tsx");
  const branch = span(side, "{faceBody ? (", ") : (");
  assert.doesNotMatch(code(branch), /face === "design" && places/, "Liner Security still has no Library");
  // The places by face (library-ui.ts placesOf): Liner Design's own Library of designs stands in the Library's place, Security has the Library alone.
  assert.match(side, /placesOf\(face, ROUTINES_ON\)\.map\(\(p\) => placeRow\[p\]\)/);
  assert.match(side, /security: <N\.shieldPlus size=\{14\} \/>/, "Start a scan still wears Overview's shield");
  assert.match(read("icons.tsx"), /shieldPlus: n\(ShieldPlusIcon\)/);
  // ⌘N in Liner Design opens Design Home, as New design does: nothing is made until you send.
  assert.match(read("App.tsx"), /getFace\(\) === "design" \? \(setSettings\(false\), openLibrary\("top"\)\)/);
  // While the Library shows in Liner Security, its list lights nothing.
  assert.match(read("App.tsx"), /<SecuritySide away=\{view\.kind !== "home" && view\.kind !== "session"\} \/>/);
  assert.match(read("security/Side.tsx"), /const on = \(kind: SecurityPage\["kind"\]\) => \(!away && page\.kind === kind \? "page" : undefined\);/);
});

test("A search field sits right above the list it searches: Projects under its tabs, a scan's Found panel under Problems", () => {
  const p = read("security/Projects.tsx");
  const top = span(p, '<PageTop title="Projects"', "</PageTop>");
  assert.doesNotMatch(top, /PaneField/, "Find a project is still in the top row");
  assert.ok(p.indexOf('className="lo-find"') > p.indexOf("<CountTabs<Tab>"), "Find a project isn't under the tabs");
  const found = read("security/FoundPanel.tsx");
  assert.doesNotMatch(span(found, '<PaneHead\n        name="Found"', "tools={"), /PaneField|shows=/, "the Found panel's head still holds the search");
  const problems = span(found, 'label="Problems"', "</PaneSection>");
  assert.match(problems, /<PaneField className="lsc-found-find"/, "Find a problem isn't over the Found panel's problems");
});

/* ---------- Topic 5: a pick is a quiet fill, and a scan's result comes after its words (FACES-36, 50) ---------- */

test("Start a scan's picked card and tool are the second wash with an ink radio, never a ring in the ink or a red dot", () => {
  const css = read("security/scan.css");
  for (const sel of [".lsc-opt[data-on]", ".lsc-who[data-on]"]) {
    const r = rule(css, sel);
    assert.match(r, /background: var\(--l-wash-2\);/, `${sel} has no quiet fill`);
    assert.doesNotMatch(r, /1\.5px var\(--l-ink\)/, `${sel} keeps its ring in the ink`);
  }
  const rad = rule(css, "[data-on] > .lsc-opt-top > .lsc-rad,\n.lsc-who[data-on] .lsc-rad");
  assert.match(rad, /var\(--l-ink\)/);
  assert.doesNotMatch(rad, /--lc-act/, "a picked radio is red");
});

test("A finished scan's result card follows its words, as Code ends a turn with its cards after the answer", () => {
  const s = read("security/ScanSession.tsx");
  const done = span(s, '<div className="lc-tl lsc-done">', "</div>\n                  ) : null}");
  const at = (x: string) => done.indexOf(x);
  assert.ok(at("<Worked ") < at("<Closing ") && at("<Closing ") < at("<Result "), "the result card comes before the scan's words");
  assert.ok(at("<Voice ") < at("<Result "), "the result card comes before the double-check's words");
  assert.match(rule(read("security/scan.css"), ".lsr-card"), /border-radius: var\(--lc-r-card\);/);
});
