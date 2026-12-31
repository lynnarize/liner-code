/*
  Liner Security in plain words (2026-12-02), the Overview, the first visit, Projects and the sidebar: the rules of the
  approved boards A and D that these pages keep, read from their components and stylesheets as written (TSX can't load in
  Node). Run with `node --test engine/test/security-face-plain-words.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "");
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();

test("A project never scanned shows its Scan on Projects without being pointed at, since a scan is what it wants", () => {
  const tsx = read("security/Projects.tsx");
  // The row says it was never scanned. Its Scan has the one look every row's action has (the polish build, 2026-12-04,
  // FACES-25): never filled on one row and plain on the next; the row's words say it was never scanned.
  assert.match(tsx, /<div className="lo-tr-wrap" data-open=\{open \|\| undefined\} data-never=\{never \|\| undefined\} role="rowgroup">/, "a never-scanned row doesn't say so");
  assert.match(tsx, /className="lc-btn lo-scan l-focus" data-size="sm"/, "a project's Scan is not the one row action look");
  assert.doesNotMatch(tsx, /lo-scan l-focus" data-kind=/, "a project's Scan changes its look by the row");
  const css = sheet("security/overview.css");
  // The actions hide until hover (opacity 0); the never-scanned row's Scan is the exception, after that rule.
  assert.equal(value(blocks(css, ".lo-tr-wrap[data-never] .lo-td-act > .lo-scan")[0] ?? "", "opacity"), "1", "a never-scanned project's Scan still waits for the pointer");
  assert.ok(css.indexOf(".lo-tr-wrap[data-never] .lo-td-act > .lo-scan") > css.indexOf(".lo-td-act > * {"), "the hidden-actions rule comes after and wins");
});

test("The Overview answers first: the orb, one sentence and one next step, then the four counts that agree with To do", () => {
  const tsx = read("security/Overview.tsx");
  assert.match(tsx, /<Orb tone=\{tone\} label=/, "the answer has no orb");
  // Open, Fixing and the three groups come from one list with the contract's rule, so they can't disagree.
  assert.match(tsx, /const k = problemGroup\(f\);/, "To do isn't grouped by the contract's one rule");
  assert.match(tsx, /open: loaded \? open\.length : o\.open, fixing: loaded \? g\.fixing\.length : \(o\.fixing \?\? 0\)/, "Open and Fixing aren't counted from To do's own list");
  for (const words of ["open", "of them", "fixed", "not a problem"]) assert.match(tsx, new RegExp(`</b>${words}\\n`), `the counts have no "${words}"`);
  // A fix at work is counted among the open ones (board 6, FACES-13): "1 of them being fixed".
  assert.match(tsx, /<small>being fixed<\/small>/);
  for (const words of ["Needs a fix", "Not sure", "Fixing"]) assert.ok(tsx.includes(`"${words}"`), `To do has no group "${words}"`);
  // The old sentence about last week is unambiguous now, and the big chart is the small line.
  assert.doesNotMatch(tsx, /more than a week ago/);
  assert.match(tsx, /up \$\{diff\} since last week/);
  // Fix it asks first, in the Problems panel (parts.tsx askToFix), never starting a fix from the Overview.
  assert.doesNotMatch(tsx, /act\.fix\(|security\.finding\.fix/, "the Overview starts a fix without asking");
  assert.match(tsx, /askToFix\(f\.id, f\.projectId\)/);
  const orb = blocks(sheet("security/security.css"), ".ls-orb::before")[0] ?? "";
  assert.match(value(orb, "background") ?? "", /radial-gradient\(circle, currentColor 1\.05px, transparent 1\.35px\) 0 0 \/ 4px 4px/, "the orb is not dots on a 4px grid");
  // It stands still while a scan runs too (2026-12-26): the scan's own row says that, with the one mark that moves.
  assert.doesNotMatch(sheet("security/security.css"), /ls-orb[^{]*\{[^}]*animation/, "the orb moves beside the running scan's own mark");
});

test("The first visit offers the quick checks and a full scan with the real default tool, its time and whose plan", () => {
  const tsx = read("security/Overview.tsx");
  assert.match(tsx, /Let's find out\./);
  assert.match(tsx, /useSec\("security\.scan\.options"/, "the full scan's card doesn't read the engine's tool, time and plan");
  assert.match(tsx, /<ModelMark kind=\{toolMarkOf\(ref\.split\(":"\)\[0\]\)\}/, "the full scan's card has no tool mark from brands.ts");
  for (const words of ["Run quick checks", "Start a full scan", "Import them", "Read the problems"]) assert.ok(tsx.includes(words), `the first visit has no "${words}"`);
});

test("Security's sidebar is Scans and fixes, rows named by kind, and no line in it ends in an ellipsis", () => {
  const tsx = read("security/Side.tsx");
  assert.match(tsx, /<h3 className="lc-sb-bh ls-side-h">\s*\{inProblems \? "Open problems" : "Scans and fixes"\}/, "nothing over the list says what it shows");
  assert.match(tsx, /const name = scanName\(s\);/, "a scan's row is not named by its kind");
  assert.match(tsx, /const name = f && covers <= 1 \? fixName\(f\)/, "a fix's row is not named by its problem");
  // The two ways to import are the title's ···, each saying what it needs or how many it brought (they were rows at the foot until 2026-12-28).
  const more = tsx.slice(tsx.indexOf("<TitleMenu "), tsx.indexOf("</TitleMenu>"));
  for (const [words, source] of [["Import GitHub alerts", "github"], ["Import a report file", "sarif"]]) assert.match(more, new RegExp(`<Row title="${words}" note=\\{[^\\n]*goSecurity\\(\\{ kind: "findings", source: "${source}" \\}\\)`), `··· has no "${words}"`);
  assert.ok(tsx.includes('title="Nothing yet" line="Your scans and the fixes you start show up here."'), "the empty list's line is not board D's");
  // Words are picked to fit, and the sheet never draws the ellipsis glyph on a row's title or words.
  assert.match(tsx, /\{fit\.title\(o\.title, o\.shape, at, Boolean\(o\.model\) && shows\(look, "maker"\)\)\}<\/span>\}/, "a row's name is not picked to fit");
  assert.match(tsx, /words=\{fit\.sub\(say, o\.shape, Boolean\(o\.model\) && shows\(look, "maker"\)\)\}/, "a row's words are not picked to fit");
  // A row at rest says the computer it is on, and how it ended is in its tooltip.
  assert.match(tsx, /title=\{<span title=\{o\.rests \|\| !worded \? `\$\{o\.name\}: \$\{o\.say\[0\]\}` : o\.name\}>/);
  // (Its selector has a comma inside :is(), so it is matched whole rather than through blocks().)
  assert.match(sheet("security/side.css"), /\.ls-side \.lc-sb-ln :is\(\.lc-sb-ln-t, \.lc-sb-ln-w\) \{\s*text-overflow: clip;/, "a row's words can still end in an ellipsis");
  for (const old of ["new finding", "Bring in", "Pick a SARIF file"]) assert.ok(!tsx.includes(old), `the sidebar still says "${old}"`);
});

test("A tool is named as people know it wherever Security says who scanned, double-checked or reads: Codex, not Codex CLI", () => {
  // parts.tsx is TSX with imports Node can't load: its one-line helper is read out and run as written.
  const line = read("security/parts.tsx").match(/export const toolName = \(label: string\) => ([^\n]+);/);
  assert.ok(line, "parts.tsx has no toolName");
  const toolName = new Function("label", `return ${line![1]};`) as (label: string) => string;
  assert.equal(toolName("Codex CLI"), "Codex");
  assert.equal(toolName("Claude Code"), "Claude Code");
  assert.equal(toolName("Gemini cli"), "Gemini");
  const overview = read("security/Overview.tsx");
  assert.match(overview, /double-checked by \$\{toolName\(providerLabel\(/, "the answer's card names the double-check by its CLI's label");
  assert.match(overview, /` by \$\{toolName\(providerLabel\(readerRef\(agentScan\)/, "the answer's card names the scan's tool by its CLI's label");
  assert.match(read("security/Projects.tsx"), /const tool = toolName\(providerLabel\(ref, providers\)\);/, "Projects' Who scans it names a tool by its CLI's label");
});

test("A package problem is named by its short name and nothing is parsed out of a problem's words: npm's 'The package lodash has…' never reads '1, The'", () => {
  const tsx = read("security/Overview.tsx");
  assert.match(tsx, /name=\{c === "packages" && pkg\.length === 1 \? shortOf\(pkg\[0\]\) : undefined\}/, "the Quick checks card doesn't name the package by its short name");
  assert.doesNotMatch(tsx, /\.title\.split\(/, "a package's name is still the first word of its title");
  assert.doesNotMatch(tsx, /\.how\.match\(|updateTo/, "a row still reads a version out of How to fix it's sentence");
  // A package row's hint comes from the engine's field (explain.fix.update: lodash, or a transitive one's parent mkdirp), and
  // without it the row says only where it came from.
  assert.match(tsx, /const up = f\.explain\?\.fix\?\.update;/, "a package row's hint is not read from explain.fix.update");
  assert.ok(tsx.includes("{`update ${up.name}${up.to ? ` to ${up.to}` : \"\"}`}"), "a package row doesn't say update <name> to <version>");
  assert.match(tsx, /\) : \(\s*"quick checks"\s*\);/, "a package row without update doesn't fall back to the source alone");
});

test("A quick checks scan in the sidebar opens Problems on its Open tab, narrowed to that scan, never on whichever tab was last used", () => {
  const side = read("security/Side.tsx");
  assert.match(side, /goSecurity\(\{ kind: "findings", scan: s\.id, state: "open" \}\)/, "a scan with no session opens Problems on the last tab used");
  assert.doesNotMatch(side, /goSecurity\(\{ kind: "findings", scan: s\.id \}\)/);
  // The page's state is what puts Problems on that tab (store.ts goSecurity).
  assert.match(read("security/store.ts"), /if \(next\.state\) patch\.tab = next\.state;/);
});

test("A fix reads Fix ready, review it only while its problem is open: one marked not a problem or fixed says so instead", () => {
  const side = read("security/Side.tsx");
  assert.match(side, /const ready = !said && !merged && !setAside && !t\.pr && \(f \? f\.state === "open" && f\.fix\?\.state === "ready" : t\.status === "done"\);/, "a ready fix stays amber after its problem closed");
  assert.match(side, /const setAside = f\?\.state === "dismissed";/);
  assert.match(side, /: setAside \? \{ say: \["Not a problem"\] \}/, "a fix whose problem was marked not a problem doesn't say so");
  assert.match(side, /f\?\.fix\?\.state === "merged" \|\| f\?\.state === "fixed";/, "a fix whose problem was fixed another way doesn't say Fixed");
  // A fix of several problems (a pull request's) keeps the title the engine gave it, not its first problem's name.
  assert.match(side, /const name = f && covers <= 1 \? fixName\(f\)/, "a fix of several problems is named after the first alone");
});

test("A scan that found nothing new says Nothing new everywhere, and a day's readout says what was new from `fresh`", () => {
  const side = read("security/Side.tsx");
  const end = side.slice(side.indexOf("const scanEnd ="), side.indexOf("\n", side.indexOf("const scanEnd =")));
  assert.match(end, /: "Nothing new"\);$/);
  assert.doesNotMatch(end, /All clear/, "a scan's row says All clear while its project may have problems open");
  assert.doesNotMatch(read("security/Projects.tsx"), /"Nothing found"/);
  const chart = read("security/OpenChart.tsx");
  assert.match(chart, /: "Nothing new"\}`;/);
  assert.match(chart, /const fresh = d\.fresh \?\? d\.found;/, "the readout doesn't read the day's new problems");
  // A row's time is the short one every list has (2026-12-25), never a second way of saying it.
  assert.match(side, /const at = rowAgo\(o\.at, now\);/);
  assert.doesNotMatch(side, /whenShort|\bago\(/, "Security's rows say their time in words of their own");
});

test("Security's sidebar is drawn as Code's and Design's are: its places in Code's place rows, one flat list per session by default, Group by Folder on Code's folder lines, and no count on a row", () => {
  // The owner, 2026-12-04: "make the whole left tab design consistent ... in case of security default are per session not folder".
  const tsx = read("security/Side.tsx");
  assert.match(tsx, /<div className="lc-sb-places">[\s\S]*?<span>Overview<\/span>[\s\S]*?<ProblemsNav[\s\S]*?<span>Projects<\/span>/, "Security's places aren't Code's place rows");
  assert.doesNotMatch(tsx, /lc-sb-nav|ls-num/, "a place still uses the older nav row");
  // Session is the default group: nothing stored, or anything else stored, reads as Session.
  assert.match(tsx, /return v === "folder" \|\| v === "kind" \? v : "session";/, "Security's list isn't per session by default");
  assert.match(tsx, /catch \{\s*return "session";\s*\}/);
  for (const g of ["Session", "Folder", "Kind"]) assert.ok(tsx.includes(`{ id: "${g.toLowerCase()}", title: "${g}" }`), `Group has no ${g}`);
  // Per session: Code's flat list, each row with its project on a first line of its own, as Code's have with no folders; by folder: Code's folder label.
  assert.match(tsx, /group === "session" && flatList\(all, "Scans and fixes"\)/);
  assert.match(tsx, /<section className="lc-sb-rows" data-flat aria-label=\{label\}>\s*\{\[\.\.\.items\]\.sort\(byPress\)\.map\(\(x\) => x\.draw\("loose"\)\)\}/);
  assert.match(tsx, /project=\{o\.shape === "loose" \? \{ name: project, mark: <ProjectTile id=\{o\.projectId\} name=\{project\} \/>, tint: projectTint\(o\.projectId\) \} : undefined\}/, "a flat row doesn't name its project");
  assert.match(tsx, /<FolderLabel\s+key=\{p\.id\}/, "a folder isn't Code's folder label");
  // No count on a row: the row is handed none.
  const row = tsx.slice(tsx.indexOf("<LineRow"), tsx.indexOf("/>", tsx.indexOf("<LineRow")));
  assert.doesNotMatch(row, /count=/, "a row in Security's sidebar says a count");
  // Its body takes the sidebar's height, its list scrolls as Code's, and its places sit right under the title.
  assert.match(tsx, /<div ref=\{scroll\} className="lc-sb-scroll"/);
  const css = sheet("security/side.css");
  assert.equal(value(blocks(css, ".ls-side")[0], "flex"), "1");
  assert.equal(value(blocks(css, ".ls-side > .lc-sb-places")[0], "margin"), "0");
});
