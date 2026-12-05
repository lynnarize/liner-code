/*
  The polish build's panel pass (2026-12-04): the session's right panel and bottom panel, after the audit's PANEL findings.
  Each test reads the stylesheets and the source as written, as line-and-dot.test.ts does, and fails on the fault it names.
  Run with `node --test engine/test/polish-panel.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ICON_TAB, shortTabs } from "../../ui/src/app/surface-row.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const has = (css: string, selector: string, property: string, want: string) => blocks(css, selector).some((b) => value(b, property) === want);
const all = (css: string, selector: string, property: string) => blocks(css, selector).map((b) => value(b, property)).filter(Boolean);
const span = (text: string, from: string, to: string) => {
  const i = text.indexOf(from);
  assert.ok(i >= 0, `no ${from}`);
  const j = text.indexOf(to, i + from.length);
  return text.slice(i, j < 0 ? undefined : j);
};

test("The panel's tabs drop their names before the row scrolls: each tab is measured whole, its ×'s room included", () => {
  const fit = span(src("Switcher.tsx"), "const fit = () => {", "useLayoutEffect(fit);");
  assert.match(fit, /full\.current\[tab\.dataset\.tab!\] = tab\.offsetWidth;/, "a tab is measured without the room its hidden × keeps");
  assert.doesNotMatch(fit, /querySelector<HTMLElement>\("\.lc-ptab-b"\)\?\.offsetWidth/, "the button alone is still what is measured");
  // Four tabs measured whole (the button and 16px of × room each) at 500px: the far ones give way, nothing has to scroll.
  const whole = { agents: 96, pr: 125, device: 92, side: 110 };
  const short = shortTabs(["agents", "pr", "device", "side"], "side", whole, 392);
  const left = Object.entries(whole).reduce((n, [t, w]) => n + (short.has(t) ? ICON_TAB : w), 0) + 2 * 3;
  assert.ok(short.size > 0 && left <= 392, "the row still needs to scroll after dropping names");
});

test("A tab with its name dropped is 32 wide with its icon centred and its × laid over its right end", () => {
  const css = sheet("dock.css");
  assert.equal(ICON_TAB, 32);
  assert.ok(has(css, ".lc-ptab[data-short] > .lc-ptab-b", "width", "32px") && has(css, ".lc-ptab[data-short] > .lc-ptab-b", "padding", "0"), "a short tab keeps its padding either side");
  assert.ok(has(css, ".lc-ptab[data-short] > .lc-ptab-b", "justify-content", "center"), "a short tab's icon is not centred");
  assert.ok(has(css, ".lc-ptab[data-short] > .lc-ptab-x", "position", "absolute") && has(css, ".lc-ptab[data-short] > .lc-ptab-x", "margin", "0"), "a short tab's × still keeps a room beside its icon");
});

test("A panel tab's focus ring is drawn inside the tab, round its × too, so the scrolling row can't cut it", () => {
  const css = sheet("dock.css");
  assert.ok(has(css, ".lc-ptab-b.l-focus:focus-visible", "outline", "none"), "the button's own ring, cut by the row, still shows");
  assert.ok(has(css, ".lc-ptab:has(> .lc-ptab-b:focus-visible)", "outline-offset", "-2px"), "the tab draws no ring of its own inside its edge");
});

test("A diff's numbers sit on their line's first line: the new side's number has no browser padding and every row is 20px a line", () => {
  const css = sheet("surfaces.css");
  assert.ok(has(css, ".lc-rv-l", "align-items", "start"), "a wrapped line's numbers and its + are centred down its height");
  assert.ok(has(css, ".lc-rv-pick", "padding", "0 8px 0 0"), "the new side's number keeps the browser's button padding");
  assert.ok(has(css, ".lc-rv-pick", "line-height", "20px"), "the new side's number is not on the 20px line");
});

test("The bottom panel's Run menu opens from its button at the row's left end, and says No scripts yet only with none to offer", () => {
  const session = src("Session.tsx");
  const pick = span(session, "function ScriptsPick(", "function ScriptsMenu(");
  assert.match(pick, /<Pop\s+label="Run a script"\s+align="start"/, "the Run menu is end-aligned to a button at the bar's left end");
  const menu = span(session, "function ScriptsMenu(", "\n}\n");
  assert.match(menu, /scripts\.length === 0 && npm !== null && fresh\.length === 0 && <p className="lc-quiet lc-pop-note">No scripts yet/, "No scripts yet stands over package.json's scripts");
});

test("The bottom panel's row is the right panel's head: 44 high with a hairline under it, tabs at 13 and the 18px × with its 12px cross", () => {
  const css = sheet("surfaces.css");
  assert.ok(has(css, ".lc-below .lc-terms", "grid-template-rows", "var(--lc-head) minmax(0, 1fr)"), "the row is not the head's height");
  assert.ok(has(css, ".lc-terms[data-below] > .lc-terms-tabs", "height", "var(--lc-head)"));
  assert.ok(has(css, ".lc-below .lc-terms-pane", "border-top", "0.5px solid var(--lc-hair)"), "no hairline under the row");
  assert.ok(has(css, ".lc-terms[data-below] .lc-terms-tab > button:first-child", "font-size", "13px"), "a shell's tab is not at the tabs' 13");
  assert.ok(has(css, ".lc-terms-x", "width", "18px") && has(css, ".lc-terms-x", "height", "18px"), "a shell's × is not the tabs' 18px");
  assert.match(span(src("Terminal.tsx"), 'className="lc-terms-x l-focus"', "</button>"), /<I\.close size=\{12\} \/>/, "a shell's × is not the 12px cross");
  assert.ok(has(css, ".lc-below-tools .lc-term-where", "font-size", "12px"), "the folder name is at 0.92 of 12");
});

test("The bottom panel hides from its own row's right end, with the header toggle's key", () => {
  const term = src("Terminal.tsx");
  assert.match(term, /\{onHide && \(\s*<button type="button" className="lc-sw-b lc-below-hide l-focus" aria-pressed aria-label="Hide the terminal" title=\{keys\("surface\.terminal"\)/, "the row has no Hide with the terminal's key");
  assert.match(src("Session.tsx"), /<TerminalSurface thread=\{thread\} visible below lead=\{[\s\S]*?\} onHide=\{\(\) => setBelow\(false\)\} \/>/, "the bottom panel isn't handed a way to hide");
  assert.ok(has(sheet("surfaces.css"), ".lc-terms[data-below] > .lc-terms-tabs > .lc-below-hide", "position", "absolute"), "Hide scrolls away with the shells' tabs");
});

test("The bottom panel's default height is a whole pixel", () => {
  const css = sheet("surfaces.css");
  assert.ok(has(css, ".lc-below", "height", "round(down, min(var(--lc-below-h), calc(100% - 140px)), 1px)"), "a third of the column lands on a part of a pixel");
  assert.ok(has(css, ".lc-thread[data-below] > .lc-thread-foot", "bottom", "round(down, min(var(--lc-below-h), calc(100% - 140px)), 1px)"), "the composer's foot and the panel's top part by a part of a pixel");
});

test("A new shell starts at the size it is drawn at, fitted once the mono font is in", () => {
  const term = src("Terminal.tsx");
  const sized = span(term, "const sized = () =>", "void (p.id");
  assert.match(sized, /document\.fonts\.ready\.then\(\(\) => \{[\s\S]*?f\.fit\(\);/, "the shell is opened before its view is fitted with the font in");
  assert.match(term, /void \(p\.id \? Promise\.resolve\(p\.id\) : sized\(\)\.then\(\(\) => start\(thread\.id, p, t\.cols \|\| 80, t\.rows \|\| 24\)\)\)/, "the shell starts before the fit");
});

test("The side chat's agents line stays one line, cut to an ellipsis, in a narrow panel", () => {
  const css = sheet("crew.css");
  assert.ok(has(css, ".lc-sc .lc-fan-h", "white-space", "nowrap"), "the agents line wraps");
  assert.ok(has(css, ".lc-sc .lc-fan-h > .lc-quiet", "text-overflow", "ellipsis") && has(css, ".lc-sc .lc-fan-h > .lc-quiet", "min-width", "0"), "the line's note wraps into a stack beside the head");
});

test("Changes' bar ends in the ··· every surface's bar has, at one text size and one pressed look", () => {
  const review = src("Review.tsx");
  const options = span(review, 'const options = (', "{(close) =>");
  assert.match(options, /trigger=\{<I\.more size=\{16\} \/>\}/, "Changes' view menu is not under ···");
  assert.doesNotMatch(options, /I\.sliders/, "Changes' view menu is still the sliders");
  const surfaces = sheet("surfaces.css");
  assert.ok(has(surfaces, ".lc-rv > .lc-pane-bar", "font-size", "13px") && has(surfaces, ".lc-rv-tot .lc-lines", "font-size", "13px"), "the bar's words and totals are not at its pickers' 13");
  const pane = sheet("pane.css");
  assert.equal(blocks(pane, '.lc-pane-seg > .lc-pane-tool[aria-pressed="true"]').length, 0, "one column or side by side is pressed on a plate of its own");
  assert.equal(blocks(pane, ".lc-pane-seg > .lc-pane-tool").length, 0, "the pair's tools are sized apart from the bar's other 28px tools");
  assert.equal(value(blocks(pane, ".lc-pane-seg")[0] ?? "", "background"), undefined, "the pair sits on a track the bar's other tools don't");
});

test("A file's strip gives its small parts one corner, and its Viewed check is drawn as the app's checks are", () => {
  const pane = sheet("pane.css");
  for (const sel of [".lc-pane-fold", ".lc-pane-st", ".lc-pane-check"]) assert.deepEqual(all(pane, sel, "border-radius"), ["var(--lc-r-tick)"], `${sel} has another corner`);
  const check = blocks(pane, ".lc-pane-check")[0];
  assert.equal(value(check, "border"), "0", "the check keeps its 1.5px border");
  assert.equal(value(check, "box-shadow"), "inset 0 0 0 1px var(--l-line-strong)", "the check is not ringed as Liner's checkbox is");
  assert.ok(has(pane, '.lc-pane-check[aria-checked="true"]', "background", "var(--l-ink)"), "a ticked check is not filled in ink as the app's checks are");
});

test("The Files tree marks a change with its strip's letter, on panel rows: 30 high with a 14px icon", () => {
  assert.match(src("FileTree.tsx"), /\{n\.meta && <PaneStatus status=\{n\.meta\} \/>\}/, "the tree's letter is a bare grey letter");
  const css = sheet("surfaces.css");
  assert.ok(has(css, ".lc-files-tree .l-tree__row", "height", "30px") && has(css, ".lc-files-tree .l-tree__row", "border-radius", "var(--lc-r-row)"), "a tree row is not PaneRow's");
  assert.ok(has(css, ".lc-files-tree .l-tree__icon svg", "width", "14px"), "the tree's icons are off the 12/14/16 scale");
  assert.equal(blocks(css, ".lc-files-tree .l-tree__meta").length, 0, "the tree's letter keeps a size of its own");
});

test("Files' find with no match is the one empty state, with no icon under the search and Clear the search as its way out", () => {
  const files = src("Files.tsx");
  // The owner's choice 6 (2026-12-04): under a search field the empty state has no icon; the field says it is a search.
  assert.match(files, /<Empty title="No file matches" action=\{\{ label: "Clear the search", onClick: \(\) => setQuery\(""\) \}\} \/>/, "no match is not the empty state with a way out");
  assert.doesNotMatch(files, /No file matches that\./, "the bare grey line is back");
});

test("The Browser's address field is built as Files' find field: its icon, its own 13px words, the list at its width, the arrows as the bar's tools", () => {
  const browser = src("Browser.tsx");
  const head = span(browser, "const head = (", "if (!target) {");
  assert.match(head, /<PaneField className="lc-br-field" icon=\{<I\.globe size=\{14\} \/>\} boxRef=\{field\}>/, "the address field is not the pane's field with its icon");
  assert.match(head, /<PaneTool label="Back"[\s\S]*?<PaneTool label="Forward"[\s\S]*?<PaneTool label="Reload"/, "Back, Forward and Reload are not the bar's 28px tools");
  assert.match(head, /width="within"\s+\/\/[^\n]*\n\s+within=\{\(\) => field\.current\?\.parentElement \?\? null\}/, "the address list is not the field's width");
  const css = sheet("surfaces.css");
  assert.equal(blocks(css, ".lc-br-nav").length, 0, "the 24px arrows of the field's own are still drawn");
  const addr = blocks(css, ".lc-br-addrb")[0];
  assert.equal(value(addr, "font-size"), "13px", "the address is not the field's 13px");
  assert.equal(value(addr, "background"), "none", "the address sits on a plate of its own");
  assert.equal(blocks(css, ".lc-br-addrb:hover").length, 0, "pointing at the address raises a plate inside the field");
});

test("A tablet or phone in the Browser is a card: its corner, its 0.5px ring, no shadow and no edge drawn inside the ring", () => {
  const css = sheet("surfaces.css");
  assert.ok(has(css, ".lc-br-zoom", "border-radius", "var(--lc-r-card)"), "the frame keeps its 14px corner");
  assert.ok(has(css, ".lc-br-zoom::after", "border-radius", "var(--lc-r-card)"));
  assert.ok(blocks(css, ".lc-br-zoom::after").some((b) => /^inset 0 0 0 0\.5px var\(--lc-br-edge\)/.test(value(b, "box-shadow") ?? "")), "the frame's edge is a 1px line inside its ring");
  const device = blocks(css, '.lc-br-stage[data-width="tablet"] .lc-br-zoom');
  assert.ok(device.length && device.every((b) => !/l-drop/.test(b)), "a tablet or phone still has a drop shadow");
  assert.ok(device.some((b) => value(b, "--lc-br-edge") === "var(--lc-line2)"), "its ring is not the card's line");
  assert.ok(!/l-drop/.test(blocks(css, '.lc-br-stage[data-width="tablet"] .lc-br-frame').join("")), "the frame itself still has a drop shadow");
});

test("The panel's design board is a flat card on a whole pixel, and Zoom is a 28px control clear of it, flat on the paper", () => {
  const css = sheet("design.css");
  const board = blocks(css, ".lc-dz-board")[0];
  assert.equal(value(board, "border-radius"), "var(--lc-r-card)");
  assert.equal(value(board, "box-shadow"), "var(--lc-card-ring)", "the board still lifts on a 56px shadow");
  assert.equal(blocks(css, '.lc-dz-stage[data-size="phone"] .lc-dz-board').length, 0, "a phone's board keeps its 22px corner");
  const zoom = blocks(css, ".lc-dz-zoom")[0];
  assert.equal(value(zoom, "height"), "28px", "Zoom is not a 28px control");
  // It sits in its own strip, so it doesn't float (the review round of 2026-12-04): no fill, no ring, no shadow.
  assert.equal(value(zoom, "box-shadow"), "none", "Zoom still floats on a shadow in its own strip");
  assert.equal(value(zoom, "background"), "none");
  assert.ok(has(css, ".lc-dz-canvas", "padding-bottom", "40px"), "the board can run under Zoom");
  const design = src("Design.tsx");
  assert.match(design, /<div className="lc-dz-board" style=\{\{ width: evenTo\(px\(W \* scale\), box\.w - WRAP_X\), height: evenTo\(px\(frameH \* scale\), box\.h - WRAP_Y\) \}\}>/, "the board's size isn't matched to the room it is centred in");
  const evenTo = new Function(`return ${/const evenTo = (\([^;]+);/.exec(design)?.[1].replace(/: number/g, "")}`)() as (n: number, room: number) => number;
  assert.equal(evenTo(390, 451), 389, "an odd room left over still centres the board on a half pixel");
  assert.equal(evenTo(390, 452), 390);
  assert.equal(evenTo(900, 451), 900, "a board wider than its room, which scrolls from its edge, is cut");
});

test("Agents' section heads are the pane's: 32 or 38 high, centred, in ink", () => {
  const css = sheet("crew.css");
  const head = blocks(css, ".lc-cr-h")[0];
  assert.equal(value(head, "align-items"), "center", "Agents' heads sit at their foot");
  assert.equal(value(head, "height"), "38px");
  assert.equal(value(head, "color"), "var(--l-ink)", "Agents' heads are in the second ink");
  assert.ok(has(css, ".lc-cr-h:first-child", "height", "32px"));
});

test("The side chat's empty note stands in the middle, as every surface's does, and its box is 12px in from three sides", () => {
  const css = sheet("surfaces.css");
  assert.ok(has(css, ".lc-sc-in:has(> .lc-panel-empty)", "min-height", "100%"), "the side chat's note sits at the top");
  assert.ok(has(css, ".lc-sc > .lc-compose", "padding", "0 12px 12px"), "the side chat's box is 7px off the foot and 13 off the sides");
});

test("Empty states keep their buttons 12px under the note, in words only", () => {
  assert.match(sheet("app.css"), /\.lc-panel-empty > :is\(button, \.lc-btn, \.lc-pane-btn, \.lc-noproj-acts\) \{\s*margin-top: 12px;/, "a pair of buttons sits 6px under its note");
  // A note's one action is a plain button on the second wash (board 4 topic 4); the red is for a surface's one main action.
  assert.match(src("Device.tsx"), /action=\{<PaneButton onClick=\{\(\) => void load\(\)\}>Look again<\/PaneButton>\}/, "Device's Look again carries an icon");
});

test("The details card says Changes once, with Commit as its action, and its rows end one way per kind", () => {
  const env = src("Env.tsx");
  const card = span(env, "export function DetailsCard(", "/** A row's state mark");
  assert.doesNotMatch(card, /\{files > 0 \? "Commit" :/, "a Commit row still stands over the Changes row");
  const changes = span(card, '<span className="lc-dr-t">Changes</span>', "</div>");
  assert.match(changes, /<I\.chevR size=\{14\} \/>/, "Changes opens a surface but ends in no ›");
  assert.match(changes, /className="lc-dc-compact l-focus"[^>]*onClick=\{commit\}>\s*Commit\s*<\/button>\s*\{panel\("commit", "After committing"\)\}/, "Commit is not the Changes row's own action");
  const pr = span(card, '<span className="lc-dr-t">Pull request</span>', "</button>");
  assert.match(pr, /\{pr\.word\}\s*<I\.chevR size=\{14\} \/>/, "the pull request opens a surface but ends in no ›");
});

test("Durations are the sans at 12 with even figures in the side chat's agents card, as in the Agents surface", () => {
  const css = sheet("crew.css");
  const n = blocks(css, ".lc-ccard-n")[0];
  assert.equal(value(n, "font-family"), undefined, "the agents card's times are in mono");
  assert.equal(value(n, "font-size"), "12px");
  assert.equal(value(n, "font-variant-numeric"), "tabular-nums");
  assert.ok(has(css, ".lc-cr-n", "font-variant-numeric", "tabular-nums"));
});

test("The start page says the working tree's lines, as Changes does", () => {
  const session = src("Session.tsx");
  assert.match(session, /setWtLines\(sumLines\(st\.changes\)\)/, "the working tree's lines are never read");
  assert.match(session, /added: openFiles > 0 \? lines\.added : wtLines\.added, removed: openFiles > 0 \? lines\.removed : wtLines\.removed/, "the start page is handed no lines for the working tree");
});

test("The Agents surface counts the agents sent, as the chat, the start page and the details card do, not their lead too", () => {
  const crew = src("Crew.tsx");
  assert.match(crew, /export const sentOf = \(crew: Crew\) => crew\.agents\.length \+ crew\.earlier\.length;/, "there is no one count of the agents sent");
  const surface = span(crew, "export function AgentsSurface(", "function CrewView(");
  assert.match(surface, /plural\(sentOf\(crew\), "agent"\)/, "the head counts the lead with its agents");
  assert.doesNotMatch(surface, /countOf\(crew\)/, "the head still counts everyone on it");
  assert.match(crew, /\{working \? "Who's on it" : "Who worked on it"\}/, "the head says Who's on it once they have all finished");
});

test("A side menu that opens to the left points its row's chevron left", () => {
  const sub = span(src("ui.tsx"), "export function SubMenu(", "\n}\n");
  assert.match(sub, /\{leftward \? <I\.chevL size=\{14\} \/> : <I\.chevR size=\{14\} \/>\}/, "the row's chevron always points right");
  assert.match(sub, /setLeftward\(side === "left"\);/, "where it was placed doesn't turn its chevron");
  assert.match(sub, /onPointerEnter=\{guess\}\s+onFocus=\{guess\}/, "the chevron turns only after it opens");
});

test("The panel's empty words read as English", () => {
  const browser = src("Browser.tsx");
  assert.match(browser, /"No dev server running in this session yet"/);
  assert.match(browser, /What the page logs shows up here\./);
  assert.match(src("Switcher.tsx"), /"No server listening yet"/);
  assert.doesNotMatch(browser + src("Switcher.tsx"), /"Nothing of this session's/, "the old words are back");
});

test("Every surface's foot is 48 high, the Browser's console head too, and Pane.tsx says so", () => {
  assert.ok(has(sheet("surfaces.css"), ".lc-br-console-h", "height", "48px"), "the console's head is 40");
  assert.ok(has(sheet("pane.css"), ".lc-pane-foot", "height", "48px"));
  const pane = src("Pane.tsx");
  assert.match(pane, /A surface's foot, 48px with a hairline over it/, "Pane.tsx still says the foot is 56");
  assert.match(pane, /A foot's button, 28 high/, "Pane.tsx still says a foot's button is 30");
});

test("One scrollbar width everywhere: thin in the global rule, and the panel's scrollers set none of their own", () => {
  assert.ok(has(sheet("app.css"), ":where(*)", "scrollbar-width", "thin"), "the global rule sets only the colour");
  const css = sheet("surfaces.css");
  for (const sel of [".lc-rv-files", ".lc-files-tree", ".lc-files-code", ".lc-sc-scroll", ".lc-br-logs"]) assert.deepEqual(all(css, sel, "scrollbar-width"), [], `${sel} keeps a copy of its own`);
});

test("The panel's grip is centred on its edge, half over the chat, as the bottom panel's is", () => {
  const css = sheet("app.css");
  assert.ok(has(css, ".lc-grip", "translate", "-5px 0"), "the grip lies over the panel's first 10px");
  assert.ok(has(css, ".lc-grip::after", "left", "4px"), "the grip's line isn't on the edge");
});
