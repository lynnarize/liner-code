/*
  The layout rules that were wrong once (plans/layout): each is read from the stylesheet as written, since a
  stylesheet has nothing to run. Run with `node --test engine/test/layout-rules.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const sheet = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
// One property's value in a block, or undefined.
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();

test("A finding's foot is the panel's own, so its buttons never spill out of a narrow panel", () => {
  // Its words give way with an ellipsis and its buttons keep their size (pane.css), where its own bar once spilled them out.
  assert.equal(blocks(sheet("security/findings.css"), ".lf-x-act-bar").length, 0, "the finding keeps a foot bar of its own");
  const tsx = readFileSync(new URL("../../ui/src/app/security/FindingPanel.tsx", import.meta.url), "utf8");
  assert.match(tsx, /<PaneFoot say=/, "the finding's foot is not the frame's PaneFoot");
  const pane = sheet("pane.css");
  assert.equal(value(blocks(pane, ".lc-pane-say")[0], "min-width"), "0", "the foot's words don't give way to its buttons");
  assert.equal(value(blocks(pane, ".lc-pane-btn")[0], "flex"), "none", "the foot's buttons shrink under their words");
});

test("Liner Design's top row folds by what its script measures, never the tools, and is no container nothing queries", () => {
  const css = sheet("design/design-face.css");
  // No @container ld-bar is left since the fold took over (the review round of 2026-12-04), so the row names no container either.
  assert.ok(blocks(css, ".ld-bar").every((b) => value(b, "container") === undefined), "the row is still a container no query reads");
  assert.doesNotMatch(css, /@container ld-bar\b/);
  // Its last step gives up the words beside icons (DesignFace.tsx useFold measures which step it needs; the polish build,
  // 2026-12-04). The kept copies left the row in the redraw (2026-12-13), and the tools in layout C: the rail stays whole.
  assert.match(css, /\.ld-bar\[data-fold="2"\] :is\(\.ld-top-n, \.ld-from > span\) \{\s*display: none;/, "no narrow step hides the words");
  assert.doesNotMatch(css, /\.ld-bar\[data-fold[^{]*\.ld-rail/, "a narrow step still hides a tool");
});

test("In a bot's profile \"For tricky jobs\" is never cut: a model's grey Default goes to the chip's tip, and a long model's name gives way first", () => {
  // The panel is 340 at any window's width, too narrow for the label, "Claude Opus 5.5" and "Default" in one row.
  const css = sheet("bots/bot-page.css");
  const rule = (selector: string) => blocks(css, selector).at(-1) ?? "";
  assert.equal(value(rule(".lc-pf-set > .lc-pf-t"), "flex"), "none");
  // The chip gives way only when what holds it does too, or it runs out past the row's end.
  assert.equal(value(rule(".lc-pf-set > .lc-pop"), "min-width"), "0");
  assert.equal(value(rule(".lc-pf-set .lc-pick.lc-pc"), "min-width"), "0");
  assert.equal(value(rule(".lc-pf-set .lc-pick.lc-pc"), "max-width"), "100%");
  assert.equal(value(rule(".lc-pf-set .lc-pc [data-tail]"), "display"), "none");
  const chip = readFileSync(new URL("../../ui/src/app/bots/PickChip.tsx", import.meta.url), "utf8");
  assert.match(chip, /triggerAttrs=\{\{ title: words,/, "the chip has no tip with the whole of it");
  assert.match(chip, /\{tail && <span className="lc-pc-e" data-tail>\{tail\}<\/span>\}/);
});

test("Words that are longer in another language than in English stay inside the profile's card and their column of Security's projects", () => {
  // "Tidak ada yang lebih kuat" ran out of the card beside "Untuk tugas sulit", and "Belum pernah dipindai" over the next column.
  const word = blocks(sheet("bots/bot-page.css"), ".lc-pf-set .lc-pc > .lc-pc-e:first-child").at(-1) ?? "";
  assert.deepEqual(["flex", "min-width", "overflow", "text-overflow"].map((p) => value(word, p)), ["0 1 auto", "0", "hidden", "ellipsis"]);
  const tsx = readFileSync(new URL("../../ui/src/app/security/Projects.tsx", import.meta.url), "utf8");
  assert.match(tsx, /<span className=\{never \? "lo-td lo-ell" : "lo-td"\} role="cell">\s*\{never \? \(\s*<span className="lo-q">Never scanned<\/span>/);
  assert.equal(value(blocks(sheet("security/overview.css"), ".lo-td.lo-ell")[0], "overflow"), "hidden");
});

test("The Add-ons page's top row is in the flow, not laid over its scroller", () => {
  const tops = blocks(sheet("addons-page.css"), ".lc-ao-page > .lc-top");
  assert.ok(tops.every((b) => value(b, "position") === undefined), "a block for the top row still sets position");
});

test("An add-on's story keeps the shelf's measure, and Add-ons draws no 24px title of its own", () => {
  const css = sheet("addons-page.css");
  const cols = blocks(css, ".lc-ao-col");
  assert.equal(cols.length, 1);
  // The magazine build (2026-12-06) widened it past Settings' 760; since the Library's look (2026-12-15) the list is the shelf's
  // column (shelf.css .lc-shelf-col) and the story keeps the same 1080, so opening one doesn't change the page's width.
  assert.equal(value(cols[0], "max-width"), "1080px", "the story's column lost the shelf's measure");
  assert.equal(value(blocks(sheet("shelf.css"), ".lc-shelf-col")[0], "max-width"), "1080px");
  // Board 2 topic 3 (2026-12-04): the 24px title and its subtitle went; the title is the top row's (system.tsx PageHead).
  assert.equal(blocks(css, ".lc-ao-head h1").length, 0, "Add-ons still draws its own 24px title in the page");
});

test("Every menu has the one lean menu shape's corner (16 since One card, 12 from board 1) and 4px inset, outweighing Liner's own sheet", () => {
  const css = sheet("app.css");
  const panels = blocks(css, ".l-pop.lc-pop-panel");
  assert.ok(css.includes("--lc-r-menu: 16px"), "the menu's corner has no token of its own");
  assert.ok(panels.some((b) => value(b, "border-radius") === "var(--lc-r-menu)" && value(b, "padding") === "4px" && value(b, "gap") === "0"), "no .l-pop.lc-pop-panel block draws the menu corner with 4px round its touching rows");
  // blocks() only matches whole selectors, so scan every selector that mentions the panel for the old corners too.
  const stale = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].includes("lc-pop-panel") && ["13px", "14px"].includes(value(m[2], "border-radius") ?? ""));
  assert.equal(stale.length, 0, "a block whose selector contains lc-pop-panel still draws 13 or 14px");
  // A rule runs edge to edge, a label is grey, and a foot line sits under a rule.
  assert.ok(blocks(css, ".lc-pop-panel > .lc-sep").some((b) => value(b, "margin") === "4px -4px"), "a menu's rule doesn't run edge to edge");
  assert.ok(blocks(css, ".lc-pop-head").some((b) => value(b, "font-size") === "12px" && value(b, "min-height") === "26px" && value(b, "color") === "var(--l-ink-4)"), "a menu's label isn't 12px and 26 high (menus in named groups, 2026-12-12) in the fourth ink");
  assert.ok(blocks(css, ".lc-pop-foot").some((b) => value(b, "border-top") === "0.5px solid var(--lc-line2)" && value(b, "color") === "var(--l-ink-3)"), "a menu's foot line isn't grey under a 0.5px rule edge to edge (line and dot)");
});

test("A menu's rows stand 2px apart in every list of rows", () => {
  // The session's title menu (.lc-envp) is the exception the polish of 2026-12-04 ruled (SHELL-12): rows on a 28 pitch, touching.
  const lists: [string, string][] = [
    ["app.css", ".lc-who-scroll"], ["app.css", ".lc-rvm"], ["app.css", ".lc-qp-list"],
    ["crew.css", ".lc-crp"], ["crew.css", ".lc-cr-files"], ["models.css", ".lc-pc-list"],
  ];
  for (const [file, selector] of lists) {
    const bs = blocks(sheet(file), selector);
    assert.equal(bs.length, 1, `${file} should hold one ${selector} block`);
    assert.equal(value(bs[0], "gap") ?? value(bs[0], "row-gap"), "2px", `${selector} in ${file} does not stand its rows 2px apart`);
  }
});

test("Beside the thread the panel is a flush column of the paper: no card, no ring, no inset, one hairline at its left", () => {
  const css = sheet("app.css");
  // The card is gone: nothing gives the open panel a margin, a corner or a ring of its own.
  for (const sel of [".lc-session:not([data-wide]) .lc-body > .lc-panel", ".lc-session:not([data-wide]) .lc-body > .lc-panel:not([data-leaving])"]) {
    for (const b of blocks(css, sel)) {
      assert.equal(value(b, "border-radius"), undefined, `${sel} still rounds the panel into a card`);
      assert.equal(value(b, "--lc-card-top"), undefined, `${sel} still insets the panel as a card`);
      assert.ok(!(value(b, "margin") ?? "").includes("--lc-card-top"), `${sel} still sets the card's margin`);
    }
  }
  assert.ok(blocks(css, ".lc-session[data-beside] .lc-panel").some((b) => value(b, "box-shadow") === "inset 0.5px 0 0 var(--lc-line2)"), "the panel has no 0.5px rule, in the edge's strength, down its left edge");
  assert.ok(blocks(css, ".lc-session .lc-body > .lc-panel").some((b) => value(b, "background") === "var(--lc-paper)" && value(b, "flex-direction") === "column"), "the panel isn't a column on the paper");
  assert.ok(blocks(css, ".lc-session:not([data-wide]) .lc-grip::after").some((b) => value(b, "top") === "0" && value(b, "bottom") === "0"), "the grip's line stops short of the panel's ends, as it did round the card");
  // A surface out of sight lies over the whole panel, now that no strip of tabs stands over them.
  assert.ok(blocks(sheet("surfaces.css"), ".lc-surface[hidden]").some((b) => value(b, "inset") === "0"), "a hidden surface still leaves room for a strip of tabs");
});

test("The panel's column lands on whole pixels, in one pane and in two", () => {
  // Line and dot (board Main): the panel is 500 wide until you drag it, a whole number of pixels already.
  const one = blocks(sheet("app.css"), ".lc-session[data-panel] .lc-body").filter((b) => (value(b, "grid-template-columns") ?? "").includes("--lc-panel-w"));
  assert.equal(one.length, 1, "app.css should hold one column for the panel");
  assert.ok((value(one[0], "grid-template-columns") ?? "").includes("var(--lc-panel-w, 500px)"), "the panel is not 500 wide until it is dragged");
  assert.ok(!(value(one[0], "grid-template-columns") ?? "").includes("36%"), "the panel's default width is a share of the paper again, which can land between pixels");
  const two = blocks(sheet("dock.css"), ".lc-session[data-panel][data-panes=\"2\"]:not([data-wide]) .lc-body").filter((b) => (value(b, "grid-template-columns") ?? "").includes("* 1.6"));
  assert.equal(two.length, 1, "dock.css should hold one times-1.6 column for two panes");
  assert.ok((value(two[0], "grid-template-columns") ?? "").includes("round(down, calc(var(--lc-panel-w, clamp(340px, 36%, 520px)) * 1.6), 1px)"), "the two-pane column is not rounded down to a whole pixel");
});

test("Commit's bar keeps its controls on the composer's row, shorter inside the card", () => {
  const feet = blocks(sheet("app.css"), ".lc-panel-foot");
  assert.equal(feet.length, 1);
  assert.equal(value(feet[0], "height"), "calc(70px - 2 * var(--lc-card-top, 0px))", "the foot's height does not give back the card's top and bottom margins");
});

test("The Agents surface starts its text 16px in, like the other text-led surfaces", () => {
  const panels = blocks(sheet("crew.css"), ".lc-agents-panel.lc-cr");
  assert.equal(panels.length, 1);
  assert.equal(value(panels[0], "padding"), "2px 16px 16px", "Agents keeps its own 14px side inset");
});

test("The more-files line in Changes' files menu is the menus' grey foot line, and the full canvas's column keeps its own", () => {
  const css = sheet("surfaces.css");
  const base = blocks(css, ".lc-rv-more");
  assert.equal(base.length, 1);
  assert.equal(value(base[0], "padding"), "6px 8px", "the line in the full canvas's files column keeps the padding sized for its list");
  // In the side panel the files are a menu under the head's "N files ⌄" (Review.tsx): its foot is the shared MenuFoot, not rows of its own.
  const review = readFileSync(new URL("../../ui/src/app/Review.tsx", import.meta.url), "utf8");
  assert.ok(/<MenuFoot>\{\[hidden > 0 \? `\$\{plural\(hidden, "test file"\)\} hidden` : "", diff && total > diff\.length \? moreFilesSaid\(/.test(review), "the files menu doesn't say the hidden tests and the files not sent in its foot line");
  assert.equal(blocks(css, ".lc-rv-fm").length, 0, "the files menu still draws rows of its own");
});

test("The panel takes the paper at 786px of session, and two panes at 946px, not the old 700 and 860", () => {
  for (const file of ["app.css", "dock.css"]) {
    assert.ok(!sheet(file).includes("@container lc-session (max-width: 700px)"), `${file} still hands the paper over at 700px, a breakpoint set before the rail was counted`);
  }
  assert.ok(sheet("app.css").includes("@container lc-session (max-width: 786px)"), "app.css does not hand the paper over at 786px (thread 420 + panel 320 + rail 46)");
  const dock = sheet("dock.css");
  assert.ok(!dock.includes("@container lc-session (max-width: 860px)"), "dock.css still hands the paper over to two panes at 860px");
  assert.ok(dock.includes("@container lc-session (max-width: 946px)"), "dock.css does not hand the paper over to two panes at 946px");
});

test("Over the whole paper, and in a session too narrow for both, the panel lies under the session header, which stays in view with its row of surfaces", () => {
  const css = sheet("app.css");
  const over = (b: string) => value(b, "grid-column") === "1 / -1" && value(b, "margin-top") === "var(--lc-head)" && value(b, "z-index") === "2";
  assert.ok(blocks(css, ".lc-session[data-wide] .lc-body > .lc-panel").some(over), "in the full canvas the panel doesn't lie under the header");
  assert.ok(blocks(css, ".lc-session[data-wide] .lc-body > .lc-thread").some((b) => value(b, "grid-area") === "1 / 1"), "the thread loses its cell, and its header drops under the panel");
  // The details card (.lc-pin) stays: it is a pop-up under its toggle in the top row, over the panel too (board 4 topic 1).
  assert.ok(blocks(css, ".lc-session[data-wide] .lc-thread > :not(.lc-top):not(.lc-pin)").some((b) => value(b, "visibility") === "hidden"), "the rest of the thread stays in sight under the panel");
  assert.equal(blocks(css, ".lc-session[data-wide] .lc-thread").filter((b) => value(b, "opacity") === "0").length, 0, "the whole thread, its header too, still goes see-through in the full canvas");
  const narrow = [...css.matchAll(/@container lc-session \(max-width: 786px\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  assert.ok(blocks(narrow, ".lc-session[data-panel]:not([data-wide]) .lc-body > .lc-panel:not([data-leaving])").some(over), "a narrow session's panel doesn't lie under the header");
  assert.ok(blocks(narrow, ".lc-session[data-panel] .lc-body > .lc-thread").some((b) => value(b, "grid-area") === "1 / 1"), "a narrow session's thread loses its cell");
  assert.ok(blocks(narrow, ".lc-session[data-panel] .lc-thread > :not(.lc-top):not(.lc-pin)").some((b) => value(b, "visibility") === "hidden"), "a narrow session's thread stays in sight under the panel");
  // The panel never has a row of its own as the paper's header, so nothing puts one under the Mac's lights.
  assert.ok(!css.includes(".lc-panel-top {\n  --lc-up"), "a rule still puts the panel's own row under the traffic lights");
  assert.ok(!sheet("dock.css").includes(".lc-stabs-lead"), "the sidebar's button still has a place in a panel row");
});

test("A panel that was the whole paper closes as it was, under the header, told by the session's data-left-wide", () => {
  const css = sheet("app.css");
  assert.ok(blocks(css, ".lc-session[data-left-wide] .lc-body > .lc-panel[data-leaving]").some((b) => value(b, "grid-column") === "1 / -1" && value(b, "margin-top") === "var(--lc-head)"), "a closing full-canvas panel jumps into the column beside the thread");
  assert.ok(blocks(css, ".lc-session[data-left-wide] .lc-body > .lc-thread").some((b) => value(b, "grid-area") === "1 / 1"), "the thread loses its cell while the full canvas closes");
  assert.ok(blocks(css, "html[data-bg] .lc-session .lc-body > .lc-panel").some((b) => value(b, "background") === "color-mix(in oklab, var(--lc-paper) 86%, transparent)"), "the panel's own ground over a picture is gone");
});

test("Two panes fit their column while open, and keep their width less the card's margin while closing", () => {
  const dock = sheet("dock.css");
  const open = blocks(dock, '.lc-session[data-panes="2"]:not([data-wide]) .lc-body > .lc-panel');
  assert.equal(open.length, 0, "a two-pane width still outweighs the card's width: auto while open");
  const closing = blocks(dock, '.lc-session[data-panes="2"]:not([data-wide]) .lc-body > .lc-panel[data-leaving]');
  assert.equal(closing.length, 1, "no closing-only width for two panes");
  assert.equal(value(closing[0], "width"), "calc(max(100%, min(calc(var(--lc-panel-w, clamp(340px, (100cqw - 46px) * 0.36, 520px)) * 1.6), calc(100cqw - 466px))) - 8px)", "the closing two-pane width does not know the rail and the card's margin");
});

test("The thread's column keeps the composer's width, its side inset the composer's 14 plus the tray's 4", () => {
  const ins = blocks(sheet("app.css"), ".lc-scroll-in");
  assert.equal(ins.length, 1);
  assert.equal(value(ins[0], "max-width"), "calc(var(--lc-measure) + 36px)", "the thread's column is not the composer's 748");
  assert.equal(value(ins[0], "padding"), "24px 18px calc(var(--lc-dock-h, 132px) + 18px)", "the thread's side inset is not the composer's 14 plus the tray's 4");
});

test("The conversation's text starts where the composer's text does: it takes the whole measure, and the box's 16 of padding meets it", () => {
  // Line and dot (board Main): a 720 column and a 752 box, the box 16 past the column on each side, so neither insets its text twice.
  const tls = blocks(sheet("surfaces.css"), ".lc-scroll-in > .lc-tl");
  assert.equal(tls.length, 1);
  assert.equal(value(tls[0], "padding-inline"), "0", "the timeline insets its text inside the measure again");
});

test("Liner Design's top row starts its words at the same edge as Code's", () => {
  const bar = blocks(sheet("design/design-face.css"), ".ld-bar");
  assert.equal(bar.length, 1);
  assert.equal(value(bar[0], "padding"), "6px 10px 6px 20px", "Design's row keeps its own 16px left instead of the row's 20");
  // The title is Code's own pick (app.css .lc-tt, the polish build 2026-12-04): its 8px padding is pulled back by its own
  // margin, and Design adds no edge of its own.
  assert.match(readFileSync(new URL("../../ui/src/app/design/Tabs.tsx", import.meta.url), "utf8"), /triggerClass="lc-tt ld-tt"/, "Design's title is not Code's title pick");
  assert.equal(value(blocks(sheet("app.css"), ".lc-tt")[0], "margin-left"), "-8px", "the title's own 8px padding is not pulled back to the row's edge");
  assert.equal(value(blocks(sheet("design/design-face.css"), ".ld-tt")[0], "margin-left"), undefined, "Design's title keeps an edge of its own");
});

test("the lean page's title starts on the row's edge too", () => {
  const t = blocks(sheet("design/design-face.css"), ".ld-title");
  assert.equal(value(t[0], "margin-left"), "-8px", "the lean title's own 8px padding is not pulled back to the row's edge");
});

test("Settings' crumbs start their word, not their box, on the row's edge", () => {
  const c = blocks(sheet("app.css"), ".lc-st-crumbs");
  assert.equal(value(c[0], "margin-left"), "-6px", "a crumb's own 6px padding is not pulled back to the row's edge");
});

test("the Found panel's header is a pane's head, not a page's top row", () => {
  const tsx = readFileSync(new URL("../../ui/src/app/security/FoundPanel.tsx", import.meta.url), "utf8");
  assert.equal(tsx.includes("lc-top"), false, "the Found header still carries lc-top, so the traffic-light rule reaches it");
  assert.match(tsx, /<PaneHead\s+name="Found"/, "the Found panel does not draw the frame's head");
  assert.equal(value(blocks(sheet("pane.css"), ".lc-pane-head")[0], "height"), "var(--lc-head)", "a pane's head is not the top row's height");
});

test("Usage folds by its own width, not the window's", () => {
  const css = sheet("app.css");
  assert.equal(css.includes("@media (max-width: 980px)"), false, "Usage still folds by the window's width");
  assert.equal((css.match(/container: lc-usage \/ inline-size/g) ?? []).length, 1, "Usage's container is not named once");
  assert.equal(css.includes("@container lc-usage (max-width: 968px)"), true, "Usage does not fold by its own 968px");
});

test("the lean page folds by its own width, not the window's", () => {
  const css = sheet("design/lean-page.css");
  assert.equal(css.includes("@media (max-width: 900px)"), false, "the lean page still folds by the window's width");
  assert.equal((css.match(/container: ld-lp \/ inline-size/g) ?? []).length, 1, "the lean page's container is not named once");
  assert.equal(css.includes("@container ld-lp (max-width: 888px)"), true, "the lean page does not fold by its own 888px");
});

test("a finding's panel folds by its page's width, not the window's", () => {
  const css = sheet("security/findings.css");
  assert.equal(css.includes("@media (max-width: 1240px)"), false, "the finding panel still folds by the window's width");
  assert.equal((css.match(/container: lf-page \/ inline-size/g) ?? []).length, 1, "the findings page's container is not named once");
  assert.equal(css.includes("@container lf-page (max-width: 1228px)"), true, "the finding panel does not fold by its page's own width");
});

test("a session's forks are no longer spaced as flat rows: they sit under their session, touching as its folder's rows do", () => {
  // Since lines with live sessions (2026-11-29) forks are only drawn under a session on a folder's line (.lc-sb-kids holds .lc-sb-ln rows), so the flat rows' fork spacing went.
  const css = sheet("app.css");
  assert.equal(blocks(css, ".lc-sb-kids > .lc-sl-row:first-child").length, 0, "the flat rows' fork spacing is left over");
  assert.equal(css.includes(".lc-sb-kids + .lc-sl-row"), false, "the flat rows' fork spacing is left over");
  // Sidebar B (2026-12-17): a folder's rows touch, 44 apart, and its forks with them.
  assert.equal(value(blocks(css, ".lc-sb-kids")[0], "gap"), undefined);
  assert.equal(value(blocks(css, ".lc-sb-rows")[0], "gap"), undefined);
});

test("the Limits card keeps the grid's single gap under it", () => {
  assert.equal(blocks(sheet("surfaces.css"), ".lc-limits").length, 0, "Limits still adds its own margin under the grid's gap");
});

test("notices hang under the top row as it is now, not the old 52px one", () => {
  const css = sheet("app.css");
  assert.equal(value(blocks(css, ".l-toaster.lc-toaster")[0], "top"), "calc(6px + var(--lc-head) + 6px)", "the toaster hangs at the old header's height");
  assert.equal(value(blocks(css, '.lc-broke[data-place="float"]')[0], "top"), "calc(6px + var(--lc-head) + 6px)", "the floating notice hangs at the old header's height");
});

test("Liner Design's layer rows stand 2px apart, as the shared ones do, and Design Home's old list leaves no rules behind", () => {
  const css = sheet("design/design-face.css");
  // The design's own column went in the redraw (2026-12-13); its layers are the panel's Design tab.
  assert.equal(blocks(css, ".ld-side").length, 0, "the old column's list is still styled");
  for (const sel of [".ld-layers"]) assert.equal(value(blocks(css, sel)[0], "gap"), "2px", sel + " keeps 1px between rows");
  // The designs are listed by the sidebar's drawer now (design/drawer.css); the old lists' rules went with them.
  for (const sel of [".ld-files", ".ld-open", ".ld-open-list", ".ld-open-tabs", ".ld-open-none"]) assert.equal(blocks(css, sel).length, 0, sel + " is still styled, with nothing drawn by it");
});

test("a problem's last line ends clear of its foot, with no fade over it", () => {
  const css = sheet("security/findings.css");
  // Since the plain-words redesign (board B) the panel's body is one column of parts (.lf-x-col), no pane sections: the
  // column itself ends 20px over the foot's rule, and nothing fades its last lines.
  for (const sel of [".lf-x-body", ".lf-x-col"]) assert.ok(blocks(css, sel).every((b) => !value(b, "mask-image")), `${sel} still fades the problem's last lines out`);
  assert.equal(value(blocks(css, ".lf-x-col")[0], "padding")?.split(/\s+/)[2], "20px", "the problem's last part ends flush on the foot's rule");
});

test("Liner Design's chat tab keeps its box 8px in from the panel's edges, as the conversation over it is", () => {
  // The open chat with its header went in the redraw (2026-12-13): the chat is the panel's Chat tab, the box at its foot.
  assert.equal(value(blocks(sheet("design/chat.css"), ".ldc-foot")[0], "padding"), "0 8px 8px", "the box in the Chat tab is not 8px in");
});

test("the add-ons-off banner keeps the grid's gap, not a margin on top of it", () => {
  assert.equal(value(blocks(sheet("settings.css"), ".lc-st-banner")[0], "margin"), "0", "the banner adds 18px to the grid's 28px gap");
});

test("the composer's queued messages are head rows inside its card, and the cache line over it stands on the card's 4px edge", () => {
  const css = sheet("app.css");
  // Since "One card" (2026-12-14) what is queued is rows of the box's card, words 14 in, with no padding round the list.
  assert.equal(value(blocks(css, ".lc-queued")[0], "padding"), undefined, "the queued messages are held in from the card's edge again");
  assert.equal(value(blocks(css, ".lc-queued-row")[0], "padding"), "0 6px 0 14px", "a queued message's words don't start at a head row's 14");
  assert.equal(value(blocks(css, ".lc-cold")[0], "margin"), "0 4px 6px", "the cache line sits 2px in, not the card's 4");
});

test("Browser's servers, pages and the rest of the Mac are in the address's list, not rows on a start page", () => {
  const browser = readFileSync(new URL("../../ui/src/app/Browser.tsx", import.meta.url), "utf8");
  const list = browser.slice(browser.indexOf("function AddressList("));
  // Other apps' ports wait behind one row since board 4 topic 5, and the foot says where this session's own come from.
  for (const label of ["<PanelHead>This session</PanelHead>", "<PanelHead end={runningNote(servers)}>Dev servers</PanelHead>", "<PanelHead>Pages in this folder</PanelHead>", "<SubMenu title={`Other ports on ${os.here}`}", '<MenuFoot>{error ?? "Servers come from .claude/launch.json and what this session starts."}</MenuFoot>']) assert.ok(list.includes(label), `${label} is not in the address's list`);
  assert.equal(blocks(sheet("surfaces.css"), ".lc-br-start-in .lc-br-ports").length, 0, "the start page still draws its own rows of servers");
  assert.ok(!/lc-br-ports|LaunchRows/.test(browser), "the start page or a servers button still lists what the address's list lists");
});

test("Setup's list of every repository ends in the middle of a row to say it scrolls", () => {
  const setup = readFileSync(new URL("../../ui/src/app/Setup.tsx", import.meta.url), "utf8");
  assert.match(setup, /const TALLEST = 6\.5;/, "the list ends at a row's end, as if there were no more");
  assert.match(setup, /style=\{\{ maxHeight: Math\.min\(rows, TALLEST\) \* REPO_H \}\}/);
  assert.equal(value(blocks(sheet("setup.css"), ".lc-wel-repo")[0], "height"), "44px", "a row isn't the height the list counts in");
  assert.match(setup, /const REPO_H = 44;/);
});

import { readdirSync } from "node:fs";

test("the classes nothing references are gone from every stylesheet", () => {
  const root = new URL("../../ui/src/app/", import.meta.url);
  const files: URL[] = [];
  const walk = (d: URL) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = new URL(e.name + (e.isDirectory() ? "/" : ""), d); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".css")) files.push(p); } };
  walk(root);
  const dead = ["lc-stop", "lc-box-keys", "lc-agent-card-t", "lc-ask-title", "lc-accent-t", "lc-tstep-line", "lc-tstep-target", "lc-trail-agent-t"];
  for (const f of files) {
    const css = readFileSync(f, "utf8");
    for (const c of dead) assert.equal(new RegExp(`(^|[^A-Za-z0-9_-])${c}([^A-Za-z0-9_-]|$)`).test(css), false, `${c} is still in ${f.pathname}`);
  }
});

test("the sidebar's width is said once", () => {
  const css = sheet("app.css");
  assert.equal((css.match(/--lc-side:/g) ?? []).length, 1, "--lc-side is declared more than once");
  assert.ok(css.includes("--lc-side: 252px"), "the one declaration is not --lc-side: 252px (the list beside the 52 wide rail, 304 together, since 2026-12-22), so a wrong width would pass");
});

test("the corner scale declares its four tokens", () => {
  const css = sheet("app.css");
  // Board 1 (2026-12-04): rows and fields 8 (a field shares the button's corner), cards, menus and dialogs 12, the Settings sheet 16.
  for (const t of ["--lc-r-row: 8px", "--lc-r-field: 8px", "--lc-r-card: 12px", "--lc-r-sheet: 16px"]) assert.equal(css.includes(t), true, t + " is not declared");
});

test("corners follow the four-size scale outside the skipped ranges", () => {
  const root = new URL("../../ui/src/app/", import.meta.url);
  const files: URL[] = [];
  const walk = (d: URL) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = new URL(e.name + (e.isDirectory() ? "/" : ""), d); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".css")) files.push(p); } };
  walk(root);
  const skippedSel = /(^|[\s,])(\.lc-rt|\.lc-rb|\.lc-run|\.lc-pr-(head|title|checks|dot|status|spin)|\.lc-pv-)/;
  const banned = /border-radius: (7|9|11|13|15)px;/;
  for (const f of files) {
    const lines = readFileSync(f, "utf8").split("\n");
    const isIntro = f.pathname.endsWith("/intro.css");
    for (let i = 0; i < lines.length; i++) {
      if (!banned.test(lines[i])) continue;
      if (isIntro && i + 1 >= 150 && i + 1 <= 815) continue;
      let j = i; while (j > 0 && !lines[j].trimEnd().endsWith("{")) j--;
      const sel = lines[j].trimEnd().slice(0, -1);
      if (skippedSel.test(sel)) continue;
      assert.fail(`${f.pathname}:${i + 1} has an off-scale corner outside the skipped ranges: ${lines[i].trim()}`);
    }
  }
});

test("the dead [data-panel] closing copy of the panel's look is gone", () => {
  const css = sheet("app.css");
  assert.equal(blocks(css, ".lc-session[data-panel]:not([data-wide]) .lc-body > .lc-panel").length, 0, "the closing copy that asks for [data-panel] is still there: the session has lost that mark by then, so it never matches");
});

test("an add-on's story takes the page's place with the way back to Add-ons, and Remove asks in its ··· as a confirm row that isn't red", () => {
  // The sheet from the right became a story in the page (the magazine build, 2026-12-06); Remove still keeps the files.
  const page = readFileSync(new URL("../../ui/src/app/AddonsPage.tsx", import.meta.url), "utf8");
  const story = page.slice(page.indexOf("function Story("), page.indexOf("type Opened ="));
  assert.match(story, /className="lc-apppage-back l-focus" onClick=\{onClose\}/, "the story has no way back to Add-ons");
  assert.match(page, /if \(picked && !picked\.removed\)\s*return \(\s*<ShelfPage className="lc-ao-page">\s*<Story /, "the story doesn't take the page's place");
  const confirm = story.match(/<ConfirmRow [^\n]*title="Remove" sure="Remove it"[^\n]*\/>/)?.[0];
  assert.ok(confirm, "Remove is not a confirm row in the story's ···");
  assert.ok(!/\b(red|forGood)\b/.test(confirm), "Remove keeps the files, so it should not be red from the start");
  assert.match(story, /data-kind="accent" onClick=\{\(\) => \(onClose\(\), openApp\(\{ id: a\.id, place: "page" \}\)\)\}>\s*Open it/, "Open it is not the story's main action");
  assert.equal(blocks(sheet("addons-page.css"), ".lc-ao-remove").length, 0, "a rule is left for the old Remove button");
  assert.equal(blocks(sheet("addons-page.css"), ".lc-ao-sheet").length, 0, "a rule is left for the old sheet");
});

test("Design's title wrapper is a flex parent, so the title button shortens instead of running under the chip", () => {
  const wrap = blocks(sheet("design/design-face.css"), ".ld-bar-l .lc-pop:has(> .ld-tt)");
  assert.ok(wrap.some((b) => value(b, "display") === "flex"), "the title's wrapper is not a flex parent, so the button in it keeps its width and is drawn under the chip");
});

test("Liner Design's top row keeps the title, Build, Play and the panel button while the panel is hidden, and puts the rest under the title's menu", () => {
  // Who is drawing, the server chip and the On-its-own chip once crowded the row (and each needed a narrow step to hide): they live on the frames and in the sidebar.
  // Since the redraw (2026-12-13) the kept copies are the panel's Versions tab, the zoom the canvas's chip, and the ··· rows the title's menu.
  // Layout C took the tools to a rail on the canvas, and the panel button to the panel's own tab row while it shows.
  const face = readFileSync(new URL("../../ui/src/app/design/DesignFace.tsx", import.meta.url), "utf8");
  const row = face.slice(face.indexOf("function TopRow("), face.indexOf("/** Under an empty canvas"));
  for (const gone of ["ld-who", "OwnChip", "LiveChip", "<Versions", "<TopMore", "ld-more"]) assert.ok(!row.includes(gone), `the top row still draws ${gone}`);
  for (const gone of ["<RailPart />"]) assert.ok(!row.includes(gone), `the top row still draws ${gone}`);
  for (const kept of ["<TabTitle more={more.rows} />", "<BuildPill />", "aria-label=\"Play", "{!inspShown && <PanelButton "]) assert.ok(row.includes(kept), `the top row lost ${kept}`);
  const css = sheet("design/design-face.css");
  assert.equal(blocks(css, ".ld-who").length + blocks(css, ".ld-own-t").length, 0, "a rule is left for a part the top row no longer has");
  // The kept copies are one menu: no back and forward buttons beside it.
  const versions = readFileSync(new URL("../../ui/src/app/design/Versions.tsx", import.meta.url), "utf8");
  assert.ok(!/<button[^>]*aria-label="A copy (back|forward)"/.test(versions), "the kept copies still have their own back and forward buttons beside the menu");
});

test("with the sidebar hidden, Design's title keeps clear of Show the sidebar", () => {
  // Show the sidebar is the session header's 32px button (lc-sw-b) in Design's row, as in Code's.
  const after = blocks(sheet("design/design-face.css"), ".ld-bar-l > .lc-sw-b + .lc-pop > .ld-tt");
  assert.ok(after.some((b) => value(b, "margin-left") === "-4px"), "the title keeps its full -10px pull after the sidebar button, so its hover plate covers the button's last 4px");
});

test("the checks' dots and counts keep their round sides at 999px", () => {
  // Setup's choices left this list: board 5 has no pill buttons, so they are chips at the row corner (polish-b-settings).
  const pills: [string, string][] = [
    ["design/checks.css", ".ld-ck-n"], ["design/checks.css", ".ld-ck-mark[data-more]"],
    ["design/checks.css", ".ld-ck-mark"],
  ];
  for (const [file, selector] of pills) {
    const bs = blocks(sheet(file), selector);
    assert.ok(bs.some((b) => value(b, "border-radius") === "999px"), `${selector} in ${file} is not a full pill: the corner scale flattened what was half its height`);
  }
});

test("the add-on split button's halves take the round ends of the 28px pill they are, and no 11px corner is left on the page", () => {
  const css = sheet("addons-page.css");
  // Since the polish of 2026-12-04 (SHELL-22) Add one is the app's 28px primary .lc-btn; round as a pill since the lit sheets (2026-12-12).
  const left = blocks(css, ".lc-ao-split > button:first-child");
  assert.ok(left.some((b) => value(b, "border-radius") === "var(--lc-r-pill) 0 0 var(--lc-r-pill)"), "the split's first half isn't round at its end");
  const right = blocks(css, ".lc-btn.lc-ao-split-more");
  assert.ok(right.some((b) => value(b, "border-radius") === "0 var(--lc-r-pill) var(--lc-r-pill) 0"), "the split's chevron half isn't round at its end");
  const stale = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => (value(m[2], "border-radius") ?? "").includes("11px"));
  assert.equal(stale.length, 0, "a border-radius on the Add-ons page still draws 11px");
});

test("the state mark moves whatever Reduce motion and the Motion setting say", () => {
  const css = sheet("app.css");
  // foundation.css cuts every animation and transition under .l-scope to a moment, with !important: the mark's dots outrank it.
  const kept = blocks(css, ".l-scope .lc-mk > i");
  assert.ok(kept.some((b) => (value(b, "animation-iteration-count") ?? "").includes("!important") && (value(b, "transition-duration") ?? "").includes("!important")), "nothing holds the mark's dots against foundation.css's reduced-motion rule, so its light and its change of state stop");
  // No rule of the app's own puts the mark's dots, or the mark, to sleep (one that leaves them out with :not() is fine; the middle dot of working stays dim on purpose).
  // One exception by design (2026-11-26, calmer): a working step in a row of a list is drawn still unless it is `live`, so it is
  // the still variant, not a moving mark put to sleep, and Reduce motion has no say in it either way.
  // Since line and dot the still variant draws no pixels at all (StepMark's "now" ring), and only a live step is the moving box.
  assert.match(readFileSync(new URL("../../ui/src/app/icons.tsx", import.meta.url), "utf8"), /if \(state === "working" && live\) return <StateMark state="working"/, "the still row variant left a live one out");
  for (const file of ["app.css", "surfaces.css", "crew.css", "library.css", "shelf.css", "design.css", "design/design-face.css", "security/scan.css"]) {
    const still = [...sheet(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.lc-mk\b/.test(m[1].replace(/:not\([^)]*\)\)?/g, "")) && /animation:\s*none|transition:\s*none/.test(m[2]) && !/nth-child\(5\)/.test(m[1]) && !/\.lc-stepmark\[data-s="working"\]:not\(\.lc-mk-live\)/.test(m[1]));
    assert.equal(still.length, 0, `${file} stops the state mark: ${still.map((m) => m[1].trim()).join(", ")}`);
  }
  // Quick motion's entering window ends what a view starts as it opens, except its hints: the mark's dots are one.
  const look = readFileSync(new URL("../../ui/src/app/look.ts", import.meta.url), "utf8");
  assert.match(look, /const HINTS = "[^"]*\.lc-mk > i/, "look.ts's entering window would end a mark's change of state as a view opens");
});

test("The live line's newest step slides in whatever Reduce motion and the Motion setting say", () => {
  const css = sheet("timeline.css");
  // foundation.css cuts every animation under .l-scope to a moment, with !important: the step's slide outranks it, at its own length.
  assert.ok(blocks(css, '.l-scope .lc-ll-tick > [data-ph="in"]').some((b) => value(b, "animation-duration") === "300ms !important"), "Reduce motion stops the newest step sliding up into place");
  assert.ok(blocks(css, '.l-scope .lc-ll-tick > [data-ph="out"]').some((b) => value(b, "animation-duration") === "200ms !important"), "Reduce motion stops the old step leaving upward");
  assert.ok(blocks(css, '.lc-ll-step[data-ph="in"]').some((b) => /lc-ll-in 300ms/.test(value(b, "animation") ?? "")), "the step comes in over 300ms");
  // No rule of the app's own puts the step to sleep.
  for (const file of ["app.css", "surfaces.css", "timeline.css", "design/chat.css", "security/scan.css"]) {
    const still = [...sheet(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.lc-ll-(?:tick|step)\b/.test(m[1]) && /animation:\s*none/.test(m[2]));
    assert.equal(still.length, 0, `${file} stops the live line's step: ${still.map((m) => m[1].trim()).join(", ")}`);
  }
  // Quick motion's entering window leaves the step's slide to play.
  const look = readFileSync(new URL("../../ui/src/app/look.ts", import.meta.url), "utf8");
  assert.match(look, /const HINTS = "[^"]*\.lc-ll-tick > \*/, "look.ts's entering window would end the newest step's slide as a view opens");
});

test("Liner Design's and Liner Security's buttons, chips and tabs take the app's sizes, as Code's do", () => {
  // In-content buttons and chips are 28 square or high (lc-ib's size): none of the 18 to 26 or 34 they once had. The live picker's rows are the menu's own Row now (28).
  // A choice inside the inspector's well is 24, so the well with its 2 round it is the field's 28 (board 6, FACES-34).
  const sized: [string, string, string, string][] = [
    ["design/inspector.css", ".ld-ib", "height", "28px"], ["design/inspector.css", ".ld-stops > button", "height", "24px"], ["design/inspector.css", ".ld-swt", "height", "28px"],
    ["design/design-face.css", ".ld-chip", "height", "28px"], ["design/build.css", ".ld-live-lk", "height", "28px"],
["pane.css", ".lc-pane-pick", "height", "28px"], ["design.css", ".lc-dz-zoom > button", "height", "28px"],
    ["security/security.css", ".ls-sg", "height", "28px"], ["security/overview.css", ".lo-chev", "height", "28px"],
  ];
  for (const [file, selector, property, want] of sized) {
    const found = blocks(sheet(file), selector).map((b) => value(b, property)).filter(Boolean);
    assert.ok(found.length && found.every((v) => v === want), `${selector} in ${file} is ${found.join(", ") || "unset"}, not ${want}`);
  }
  // One tab look in Security: no page sets its own height or size on the shared tab.
  const findings = sheet("security/findings.css");
  for (const tab of [".lf-tab", ".lf-x-tab"]) assert.ok(blocks(findings, tab).every((b) => !value(b, "height") && !value(b, "font-size")), `${tab} sizes Security's shared tab its own way`);
  // Start a scan's Sign in, Look again and Add are the app's own small buttons (LookAgain, .lc-btn), not a 28px look of its own.
  assert.equal(blocks(sheet("security/scan.css"), ".lsc-pb").length, 0, "Start a scan keeps its own button look");
  assert.match(readFileSync(new URL("../../ui/src/app/security/StartScan.tsx", import.meta.url), "utf8"), /<LookAgain looking=\{looking\}/, "Start a scan's Look again is not the app's one LookAgain");
  // A model's working light, a fact's dot: the server's live dot is words now, so no 7px dot is left in Design's sheets.
  assert.equal(blocks(sheet("design/build.css"), ".ld-bdot").length, 0, "the server's live dot is back in build.css");
  // A finding's code excerpt is code as Files, Changes and Compare show it: 13 on a 22px line.
  const excerpt = blocks(findings, ".lf-x-ev");
  assert.ok(excerpt.some((b) => value(b, "font-size") === "13px" && value(b, "line-height") === "22px"), "a finding's excerpt is not 13px on a 22px line");
});

test("Code's and the shell's buttons, marks and code take the app's sizes, one look each", () => {
  const app = sheet("app.css");
  // Every icon button is 28 since line and dot (a header's was 30, R11), in content and in a header, the sidebar's Hide too.
  assert.ok(blocks(app, ".lc-tb").some((b) => value(b, "height") === "28px" && value(b, "min-width") === "28px"), "the header's button is not 28px");
  assert.ok(blocks(sheet("rail.css"), ".lc-wb-b").some((b) => value(b, "width") === "28px" && value(b, "height") === "28px"), "the window's Hide is not 28 square");
  // Pressed, an icon button looks as the right edge's lit icon does: a wash, no ring, in content and in a header.
  for (const sel of ['.lc-ib[aria-pressed="true"]', '.lc-tb[aria-pressed="true"]']) {
    const b = blocks(app, sel);
    assert.ok(b.length && b.every((x) => value(x, "background") === "var(--l-wash-2)" && value(x, "box-shadow") === undefined), `${sel} is not the lit icon's look`);
  }
  // A model's or tool's mark is bare: a setting's mark place and a line's small mark place have no plate.
  for (const sel of [".lc-st-mark", ".lc-tile"]) assert.ok(blocks(app, sel).every((b) => !value(b, "background") && !value(b, "box-shadow")), `${sel} draws a tile round its mark`);
  const crew = sheet("crew.css");
  assert.ok(blocks(crew, ".lc-cr-tile").every((b) => !value(b, "background")), "an agent's mark in the Agents surface sits on a plate");
  // A word on a pill has no dot of its own: a state is the state mark.
  assert.equal(blocks(app, ".lc-badge[data-dot]::before").length, 0, "Badge draws its own dot again");
  // Code is 12 on a 20px line in a file view, as in Changes and Compare (line and dot, board Main).
  const surfaces = sheet("surfaces.css");
  assert.ok(blocks(surfaces, ".lc-code-view").some((b) => value(b, "font-size") === "12px" && value(b, "line-height") === "20px"), "Files shows code at another size than Changes");
  assert.ok(blocks(surfaces, ".lc-rv-code").some((b) => value(b, "font-size") === "12px" && value(b, "line-height") === "20px"), "Changes shows code at another size");
  assert.ok(blocks(surfaces, ".lc-cmp-body .l-cdiff__rows").some((b) => value(b, "font-size") === "12px" && value(b, "line-height") === "20px"), "Compare shows code at another size");
  // A changed line in Files is tinted green as an added line in Changes is, never amber.
  assert.equal(blocks(surfaces, '.lc-cl[data-mark="changed"]').length, 0, "Files tints a changed line its own amber again");
  // A shell tab's close is 18px, as the panel's tabs' close is (the polish build's panel pass, PANEL-19).
  assert.ok(blocks(surfaces, ".lc-terms-x").some((b) => value(b, "width") === "18px" && value(b, "height") === "18px"), "a shell tab's close is not 18px");
  // The one chip is 28 high (board 2 topic 5): system.tsx ChipFace.
  assert.ok(blocks(sheet("system.css"), ".lc-chip").some((b) => value(b, "height") === "28px"), "the one chip is not 28 high");
});

test("Every action in an actions menu carries an icon, so no menu has some rows with one and some without", () => {
  // The source as written, comments and all: a menu's rows are one to a line, so each line with a <Row is read on its own.
  const source = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
  const between = (text: string, from: string, to: string) => {
    const i = text.indexOf(from);
    assert.ok(i >= 0, `${from} is gone`);
    return text.slice(i, text.indexOf(to, i));
  };
  const menus: { file: string; from: string; to: string; actions: string[] }[] = [
    // The session row's ··· and right-click menu (SessionMenu, board RowMenu): the snooze times and the groups are choices in the menus two of its rows open to the side; the rest act.
    { file: "Sidebar.tsx", from: "function SessionMenu(", to: "\n}\n", actions: ['"Open beside"', '"Unpin"', 'unreadRow(t).title', '"Settle"', '"Snooze until"', '"Group"', '"Wake it now"', '"New group"', '"Take it out of its group"', '"Rename"', '"Export as Markdown"', '"Stop it"', '"Archive"', '"Bring it back"'] },
    // Several rows picked: the groups are where they go, and taking them out is an action.
    { file: "Sidebar.tsx", from: 'label="Move them to a group"', to: "</Pop>", actions: ['"Take them out of their group"'] },
    // Liner Design's zoom menu, as the zoom buttons elsewhere draw it.
    { file: "design/DesignFace.tsx", from: "<Pop label={`Zoom,", to: "</Pop>", actions: ['"Zoom in"', '"Zoom out"', '"Zoom to fit"', '"Actual size"'] },
    // The access menu: the levels are choices; what the session no longer asks about (moved there from Run it's arrow in the 2026-12-04 polish) is an action after them.
    { file: "Composer.tsx", from: "function AccessMenu(", to: "\n}\n", actions: ["no longer asks about"] },
  ];
  for (const m of menus) {
    // A row that opens a menu to its side (SubMenu) is a row of the menu too.
    const rows = between(source(m.file), m.from, m.to).split("\n").filter((l) => l.includes("<Row ") || l.includes("<SubMenu "));
    for (const a of m.actions) {
      const lines = rows.filter((l) => l.includes(a));
      assert.ok(lines.length, `${m.file} has no ${a} row in its menu`);
      for (const l of lines) assert.equal((l.match(/icon=\{/g) ?? []).length, (l.match(/<(Row|SubMenu) /g) ?? []).length, `${a} in ${m.file} has no icon`);
    }
  }
});

test("The model picker is one card, the rail and the list side by side with the model picked in its foot, of one size whatever the tool", () => {
  const css = sheet("models.css");
  const one = (selector: string) => {
    const bs = blocks(css, selector);
    assert.equal(bs.length, 1, `models.css should hold one ${selector} block`);
    return bs[0];
  };
  // Board B: a 37px rail (flat in a menu; the floating card below is wider) with a hairline at its right, then the list; one fill and shadow, no gaps.
  assert.equal(value(one(".lc-pk"), "grid-template-columns"), "37px minmax(0, 1fr)", "the rail isn't 37 wide beside the list");
  assert.equal(value(one(".lc-pk"), "gap"), undefined, "the picker's parts stand apart");
  assert.match(value(one(".lc-pk"), "--lc-pk-tall") ?? "", /^min\(var\(--lc-pk-h, 480px\)/, "the card isn't at most 480 high");
  assert.equal(value(one(".lc-pk"), "align-items"), "start");
  const card = one(".lc-pk[data-side]");
  // Board SModelPick: the floating card is roomier than the flat picker in a menu, whose sizes are read below.
  assert.equal(value(card, "width"), "356px", "the card isn't 356 wide");
  assert.equal(value(card, "grid-template-columns"), "48px minmax(0, 1fr)", "the floating rail isn't 48 wide");
  assert.equal(value(one(".lc-pk[data-side] .lc-pk-tool"), "height"), "34px");
  assert.equal(value(one(".lc-pk[data-side] .lc-who-row.lc-pk-row"), "height"), "36px");
  assert.equal(value(one(".lc-pk[data-side] .lc-pk-top"), "height"), "46px");
  assert.equal(value(card, "border-radius"), "var(--lc-r-menu)");
  assert.equal(value(card, "background"), "var(--lc-float)");
  assert.equal(value(card, "box-shadow"), "var(--lc-float-shadow)");
  // An inset 0.5px shadow since board 3 (CHAT-55), never a 0.5px border a newer Chromium draws a pixel wide.
  assert.equal(value(one(".lc-pk[data-side] .lc-pk-rail"), "box-shadow"), "inset -0.5px 0 0 var(--lc-line2)", "no hairline parts the rail from the list");
  assert.doesNotMatch(css, /\.lc-pk-(side|col|line|head|fz|card)\b/, "a part of the old three-card picker is left in the sheet");
  // As tall as its rows, up to the card's height (the 2026-12-04 polish, CHAT-22: one model no longer sits in an empty
  // 408px column), with nothing spilling out of it.
  const mid = one(".lc-pk-mid");
  assert.equal(value(mid, "height"), undefined, "the list keeps one height whatever it holds");
  assert.equal(value(mid, "max-height"), "var(--lc-pk-tall)");
  assert.equal(value(mid, "overflow"), "hidden");
  // Only the middle scrolls: every other part keeps its height, and the scroller takes what is left.
  assert.equal(value(one(".lc-pk-mid > *"), "flex"), "none", "Find, the pinned rows or the foot row give up height to the list");
  const scroll = one(".lc-pk-scroll");
  assert.equal(value(scroll, "flex"), "1 100000 auto", "the models don't take the list's room, or don't give way before the foot does");
  assert.equal(value(scroll, "overflow"), "hidden auto", "the models don't scroll inside the card");
  // The picker's rows are the app's lean menu rows (app.css .lc-row): the same height, inset, gap and corner, and the
  // app's text size at 400. Read from the menu's own rule, so a picker that sizes its rows apart again fails here.
  const app = sheet("app.css");
  const menuRow = blocks(app, ".lc-row")[0];
  assert.ok(menuRow, "the app's menu row is gone");
  const row = one(".lc-pk .lc-who-row");
  assert.equal(value(row, "min-height"), value(menuRow, "min-height"), "the picker's rows aren't a menu row's height");
  assert.equal(value(row, "padding"), value(menuRow, "padding"), "the picker's rows aren't a menu row's inset");
  assert.equal(value(row, "gap"), value(menuRow, "column-gap"), "the picker's rows aren't a menu row's gap");
  assert.equal(value(one(".lc-pk"), "--lc-pk-r"), value(menuRow, "border-radius"), "the picker's row corner isn't a menu row's");
  assert.equal(value(row, "font-size"), "var(--lc-text)", "the picker's rows aren't the app's text size");
  assert.equal(value(row, "font-weight"), "400");
  assert.equal(value(one(".lc-pk"), "font-size"), "var(--lc-text)");
  assert.equal(value(one(".lc-who-row.lc-pk-row"), "height"), value(menuRow, "min-height"), "a model's row isn't a menu row's height");
  assert.equal(value(one(".lc-pk .lc-mp-pick"), "min-height"), value(menuRow, "min-height"), "Find's results aren't menu rows");
  const pickerSheet = css.slice(css.indexOf(".lc-pk {"), css.indexOf(".l-root .l-cmd"));
  assert.doesNotMatch(pickerSheet, /font-size: 1[12]\.5px/, "the picker draws a text size of its own between the app's");
  assert.equal(value(one(".lc-pk-scroll"), "gap"), undefined, "the models' rows have room between them");
  assert.equal(value(one(".lc-pk-models"), "gap"), undefined, "the models' rows have room between them");
  // A menu's label (app.css .lc-pop-head): 12px, 26 high since the lit sheets; the search line keeps its 32; the rail its 28px buttons.
  const label = blocks(app, ".lc-pop-head")[0];
  assert.equal(value(one(".lc-pk-lab"), "min-height"), value(label, "min-height"), "a label isn't a menu label's height");
  assert.equal(value(one(".lc-pk-lab"), "font-size"), value(label, "font-size"), "a label isn't a menu label's size");
  assert.equal(value(one(".lc-pk-top"), "height"), "32px", "Find is not the 32px search line");
  assert.equal(value(one(".lc-pk .lc-pk-top"), "height"), undefined, "the picker sizes its search line apart again");
  assert.equal(value(one(".lc-pk-rule"), "margin"), "4px -4px", "the hairline between makers isn't edge to edge with 4 above and below");
  assert.equal(value(one(".lc-pk-rail"), "width"), "37px", "the rail is not 37 wide");
  assert.equal(value(one(".lc-pk-tool"), "width"), "28px", "a tool's button is not 28 square");
  assert.equal(value(one(".lc-pk-tool"), "height"), value(menuRow, "min-height"), "a tool's button is not a menu row's 28 high");
  // The tool shown is on the second wash with its mark in ink, as a pressed icon button (the plate was the card's own fill).
  assert.equal(value(one('.lc-pk-tool[aria-pressed="true"]'), "background"), "var(--l-wash-2)", "the tool shown can't be told from the rest");
  // The foot: a hairline over it, 4 in as a menu, its first line a menu row's height and its Effort line 28 (board 3 topic 4).
  assert.equal(value(one(".lc-pk-det"), "box-shadow"), "inset 0 0.5px 0 var(--lc-line2)");
  assert.equal(value(one(".lc-pk-det"), "padding"), "4px");
  assert.equal(value(one(".lc-pk-sh"), "min-height"), value(menuRow, "min-height"));
  assert.equal(value(one(".lc-pk-fl"), "min-height"), "28px");

  const models = readFileSync(new URL("../../ui/src/app/Models.tsx", import.meta.url), "utf8");
  const picker = models.slice(models.indexOf("export function ModelPicker("), models.indexOf("export type PickChoice"));
  assert.ok(picker.length > 500, "ModelPicker is gone");
  // In the list, in this order: Find, the pinned rows, the models, a note, the foot about the pick, the foot row.
  const order = ["{top}", 'className="lc-pk-pin"', 'className="lc-pk-scroll"', 'className="lc-pk-note"', 'className="lc-pk-det"', 'className="lc-pk-foot"'];
  let at = picker.indexOf('className="lc-pk-mid"');
  assert.ok(at > 0, "the list is gone");
  for (const o of order) {
    const i = picker.indexOf(o, at);
    assert.ok(i > at, `${o} is not where the list's order puts it`);
    at = i;
  }
  // The sources' chip sits in the Find row, never in what scrolls.
  const top = picker.slice(picker.indexOf("const top ="), picker.indexOf("const pinned ="));
  assert.match(top, /className="lc-pk-chip lc-pk-srcchip l-focus"/, "the sources' chip isn't in the Find row");
  assert.match(top, /label=\{form \? "Find a model to lead" : tool \? `Find in \$\{tool\.label\}` : "Find a model"\}/, "Find doesn't name the rail's tool");
  assert.match(models, /className="lc-pk-rail" role="toolbar" aria-orientation="vertical" aria-label="Tools"/, "the rail isn't a vertical toolbar");
  assert.match(models, /className="lc-pk-slide l-focus"\s+role="slider"/, "the effort levels aren't one slider");
  assert.doesNotMatch(picker, /onPointerOver|onPointerEnter|settle\(|overCard|data-low/, "the foot still follows the pointer");

  // The message box's who chip opens the one card, its list over the chip.
  const composer = readFileSync(new URL("../../ui/src/app/Composer.tsx", import.meta.url), "utf8");
  const pop = composer.split("\n").find((l) => l.includes("<Pop label={`Who works on this, and how hard"));
  assert.ok(pop, "the who panel's Pop is gone");
  // The chip stands straight after the + (board Main), so the picker hangs from its left edge, the rail before the chip.
  assert.match(pop, /align=\{hang\} width=\{PICKER\.width\} out=\{pickerOut\(hang\)\} bare/, "the who chip doesn't open the picker at its width, its list over the chip, drawing its own card");
  assert.match(composer, /side="foot"/, "the who panel isn't the one card");
  const picker_ = readFileSync(new URL("../../ui/src/app/picker.ts", import.meta.url), "utf8");
  assert.match(picker_, /export const PICKER = \{ rail: 48, list: 308, width: 356, height: 480, least: 320 \} as const;/, "the picker's sizes moved");
  assert.doesNotMatch(picker_, /PICKER_WIDE|PICKER_NARROW|pickerWide/, "the wide and narrow forms are left behind");
});

test("No effort level is invented in the app: a model's levels are what its tool reported for it, and nothing stands in when it reported none", () => {
  const dir = new URL("../../ui/src/app/", import.meta.url);
  const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.(ts|tsx)$/.test(f));
  for (const f of files) {
    const text = readFileSync(new URL(f, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    // A list of levels kept in the app: an object naming a level by id beside its label ({ id: "medium", label: "Medium" }).
    assert.doesNotMatch(text, /\{\s*id:\s*"(minimal|low|medium|high|xhigh|max)",\s*label:/, `${f} keeps a list of effort levels of its own`);
    assert.doesNotMatch(text, /PAIR_EFFORTS|const EFFORTS\b/, `${f} keeps a list of effort levels of its own`);
  }
  const model = readFileSync(new URL("model.ts", dir), "utf8");
  const body = model.slice(model.indexOf("export function effortsFor("), model.indexOf("\n}\n", model.indexOf("export function effortsFor(")));
  assert.doesNotMatch(body, /supports\.effort/, "a model's levels still follow whether its tool takes levels at all");
  assert.match(body, /m\?\.efforts\?\.length \? \{ list: m\.efforts, fallback: m\.defaultEffort(, said)? \} : \{ list: \[\], fallback: undefined(, said)? \}/, "a model's levels are not exactly its own");
  // Settings' lead's effort is the levels of the lead's model, not the app's three.
  assert.match(readFileSync(new URL("Agentic.tsx", dir), "utf8"), /<EffortPick modelRef=\{c\.lead\}/, "Settings' lead's effort isn't the lead model's levels");
});

test("No level word is saved or sent as a default from the app: a new session, a pair's lead, the Demo and a new agent ask only for a level the model's tool listed", () => {
  const dir = new URL("../../ui/src/app/", import.meta.url);
  const code = (f: string) => readFileSync(new URL(f, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const word = "(minimal|low|medium|high|xhigh|max)";
  for (const f of ["model.ts", "Home.tsx", "design/session.ts", "AgentDialog.tsx", "Composer.tsx"]) {
    const text = code(f);
    // A word put in as the effort ("effort: \"low\"", "?? \"medium\"", "word = \"medium\""), not a preset's wish that goes through keptLevel.
    const given = new RegExp(`(effort|word|pairEffort)\\s*(:|=|\\?\\?)\\s*"${word}"|\\?\\?\\s*"${word}"|useState<Effort>\\("${word}"\\)`);
    const lines = text.split("\n").filter((l) => given.test(l) && !/^\s*\{\s*id:\s*"\w+",\s*label:/.test(l));
    assert.deepEqual(lines, [], `${f} gives a level word as an effort`);
  }
  // A new agent saves the level kept for its model, never the preset's word as it is.
  assert.match(code("AgentDialog.tsx"), /effort: levelOf\(model\)/, "a new agent saves its preset's level whether the model lists it or not");
  assert.match(code("AgentDialog.tsx"), /keptLevel\(/, "a new agent's level doesn't go through keptLevel");
  // A model alone and a pair's lead start at a level their tool listed.
  const model = code("model.ts");
  assert.match(model, /export function startEffort\(ref: string, providers: ProviderInfo\[\]\): string \{[\s\S]*?return startLevel\(list, fallback\);/, "a new session's level isn't startLevel");
  assert.match(model, /return keptLevel\(list, pairEffort, fallback, pairEffort !== undefined\);/, "a pair's lead's level isn't keptLevel");
});

test("A menu row is one line 28px high at the row corner, with a 14px icon in the muted icon grey, and no menu draws its icons in the accent", () => {
  const css = sheet("app.css");
  const row = blocks(css, ".lc-row");
  assert.equal(row.length, 1, "the menu row has more than one base rule");
  assert.equal(value(row[0], "min-height"), "28px", "a menu row is not 28 high");
  // The row corner token (8) since the 2026-12-04 polish (CHAT-32, CHAT-34), so the composer's menus and every other share one row.
  assert.equal(value(row[0], "border-radius"), "var(--lc-r-row)", "a menu row's corner is not the row corner");
  assert.equal(value(row[0], "padding"), "0 8px", "a menu row's padding gives it a second line's height");
  assert.equal(value(row[0], "align-items"), "center", "a menu row's icon and title don't sit on one line");
  assert.equal(value(row[0], "color"), "var(--l-ink)", "a menu row's words are not in ink");
  const tick = blocks(css, ".lc-row-tick");
  assert.equal(tick.length, 1);
  assert.equal(value(tick[0], "color"), "var(--lc-icon)", "a menu row's icon is not in the muted icon grey");
  assert.ok(blocks(css, ".lc-row-tick > svg").some((b) => value(b, "width") === "14px" && value(b, "height") === "14px"), "a menu row's icon is not 14px");
  assert.ok(blocks(css, ".lc-row-end").some((b) => value(b, "font-size") === "13px" && value(b, "color") === "var(--l-ink-4)"), "a row's end is not 13px in the fourth ink");
  assert.ok(blocks(css, ".lc-row[data-bare]").some((b) => value(b, "grid-template-columns") === "minmax(0, 1fr) auto"), "a row with no icon keeps an empty icon column");
  const title = blocks(css, ".lc-row-t b");
  assert.ok(title.some((b) => value(b, "white-space") === "nowrap"), "a menu row's title wraps onto a second line");
  // No sheet puts a row's icon, tick or end back in the accent.
  for (const file of ["app.css", "modes.css", "surfaces.css", "dock.css", "models.css", "design.css", "design/design-face.css", "security/security.css", "security/side.css"]) {
    const text = sheet(file);
    for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/\.lc-row-(tick|end)\b/.test(m[1])) assert.doesNotMatch(m[2], /--l-accent/, `${file}: ${m[1].trim()} draws a menu row's icon in the accent`);
    }
  }
  // The note under a title is the row's tooltip; it shows only where a caller keeps it (keepNote).
  const ui = readFileSync(new URL("../../ui/src/app/ui.tsx", import.meta.url), "utf8");
  const rowSource = ui.slice(ui.indexOf("export function Row("), ui.indexOf("export function SubMenu("));
  assert.match(rowSource, /const shown = keepNote && note;/, "a row shows its note without being asked to");
  assert.match(rowSource, /\{shown && <small>\{note\}<\/small>\}/, "a kept note is not under the title");
  assert.match(rowSource, /title=\{tip\}/, "a note that goes is not the row's tooltip");
  // The picked one's tick is at the end, the icon stays; a › ends a row that opens a list or leads elsewhere.
  assert.match(rowSource, /\{tickEnd && <I\.check size=\{14\} className="lc-row-on" \/>\}/, "the picked row's tick isn't at its end");
  assert.match(rowSource, /\{\(opens \|\| chevron\) && <I\.chevR size=\{14\} \/>\}/, "a row that opens a list has no 14px › at its end");
  // A confirm about to act keeps its note: it says what the press will do.
  assert.match(ui.slice(ui.indexOf("export function ConfirmRow("), ui.indexOf("export const PanelHead")), /keepNote=\{asked\}/, "a confirm's second state hides what it will do");
});

test("The session menu's rows go in the board's order, and its snooze times and groups open to the side", () => {
  const side = readFileSync(new URL("../../ui/src/app/Sidebar.tsx", import.meta.url), "utf8");
  const menu = side.slice(side.indexOf("function SessionMenu("), side.indexOf("\n}\n", side.indexOf("function SessionMenu(")));
  assert.ok(menu.length > 100, "SessionMenu is gone");
  // Board RowMenu: Pin, Mark unread, Settle, Snooze until, Group, Move to project; a rule; Open beside, Rename, Export as Markdown; a rule; Stop it, Archive. No note shows under any.
  const order = ['"Pin"', "unreadRow(t).title", '"Settle"', '<SubMenu title="Snooze until"', '<SubMenu title="Group"', "<MoveToProject t={t}", "<Sep />", '"Open beside"', '"Rename"', '"Export as Markdown"', "<Sep />", '"Stop it"', '<Row title="Archive"'];
  let at = -1;
  for (const o of order) {
    const i = menu.indexOf(o, o === "<Sep />" ? at + 1 : 0);
    assert.ok(i > at, `${o} is not where the menu's order puts it`);
    at = i;
  }
  assert.doesNotMatch(menu, /keepNote/, "a row in the session menu keeps a second line");
  assert.doesNotMatch(menu, /title="Archive"[^\n]*forGood|title="Archive"[^\n]*\bred\b|title="Archive"[^\n]*danger/, "Archive, which can be undone, is red");
  // Stop it is red, and only there while the session works (row-menu.ts stopShows, tested in row-menu.test.ts).
  assert.match(menu, /\{stopShows\(t\) && <Row title="Stop it"[^\n]*\bred\b[^\n]*rpc\("thread\.stop", \{ id: t\.id \}\)/, "Stop it is not the message box's red stop, shown while it works");
  // Group says the group it is in at its end.
  assert.match(menu, /<SubMenu title="Group"[^\n]*value=\{groupValue\(t, groups\)\}/, "Group doesn't say which group it is in");
  // No list opens in the menu's place any more, so no way back row.
  assert.doesNotMatch(menu, /BackRow|setList/, "a list still opens in the menu's place");
  assert.match(side, /<SessionMenu\s+key=\{menu\.t\.id\}/, "the menu keeps one session's state for the next");
  // S still snoozes for an hour from the row, and the hour's row says so before its clock time.
  assert.match(side, /else if \(e\.key === "s" \|\| e\.key === "S"\) void act\(t, "snooze", snoozeTimes\(\)\[0\]\.at\);/, "S no longer snoozes for an hour");
  // The one with no end (Until I bring it back) says no time.
  assert.match(menu, /end=\{s\.forever \? undefined : i === 0 \? `S  \$\{s\.note\}` : `\$\{day\(new Date\(s\.at\)\)\} \$\{s\.note\}`\}/, "the hour's row lost its S, or the others their day and time at the end");
  // Pointing at a row: the ··· alone, with Pin, Settle (the owner, 2026-11-28: "remove pin and settled session as they included in three dot menu") and Archive in the menu.
  const row = side.slice(side.indexOf("const acts = t.archived ?"), side.indexOf("return (", side.indexOf("const acts = t.archived ?")));
  assert.ok(row.indexOf("menuAt(t") > 0, "pointing at a row doesn't show the ···");
  assert.doesNotMatch(row, /act\(t, "pin"\)|<I\.pin /, "Pin is back beside the row");
  assert.doesNotMatch(row, /act\(t, "settle"\)|<I\.settle /, "Settle is back beside the row");
  assert.doesNotMatch(row, /\.archive\(t\)/, "Archive is still beside the row, not in its menu");
});

test("Home's project chooser is a small card: the picker's plain find line, six rows before its list scrolls, and two foot rows pinned under a hairline", () => {
  const src = readFileSync(new URL("../../ui/src/app/Projects.tsx", import.meta.url), "utf8");
  const quick = src.slice(src.indexOf("export function ProjectQuickPick("), src.indexOf("export function ProjectChooser("));
  // The find line is the model picker's: FindField in .lc-pk-top, no boxed field of its own.
  assert.match(quick, /<div className="lc-pk-top">\s*<FindField value=\{query\} onChange=\{setQuery\} field=\{find\} label="Find a project" autoFocus \/>/, "the chooser's Find is not the picker's plain line");
  assert.doesNotMatch(quick, /lc-qp-find|"Recent"/, "the chooser still draws a boxed field or a Recent label over a list of recents");
  assert.match(src.slice(src.indexOf("export function ProjectChooser(")), /<div className="lc-pk-top lc-pc-find">/, "the full chooser's Find is a third look");
  // The rows: the app's Row, the folder its folder is in at its end (path-hint.ts, polish SHELL-39), the tick on the one picked; the foot: two rows, Add a project opening in place.
  assert.match(quick, /<Row key=\{p\.id\} rove keepIcon title=\{p\.name\} which=\{parentHint\(p\.name, tilde\(p\.path\)\)\} whichPath on=\{p\.id === value\}/);
  assert.match(quick, /<div className="lc-qp-foot">\s*<Row rove title="Add a project" icon=\{<I\.plus size=\{16\} \/>\} opens="add" onPick=\{\(\) => go\("add"\)\} \/>\s*<Row rove title="Manage projects"/, "the foot isn't Add a project and Manage projects");
  assert.match(quick, /detail: "projects"/, "Manage projects doesn't open Settings › Projects");
  assert.match(quick, /<BackRow name="Add a project" label="Back to your projects"/, "the ways to add a project don't open in place with a way back");
  for (const way of ["title={`A folder on ${os.here}`}", 'title="From GitHub"', "title={`Find on ${os.here}`}"]) assert.ok(quick.includes(way), `${way} is missing from the ways to add a project`);
  assert.match(quick, /bridge\.pickFolder\(\)\.then\(add\)/, "a folder on this Mac no longer opens the folder dialog");
  assert.match(quick, /if \(e\.key === "Escape" && view && !e\.defaultPrevented\) return void \(e\.preventDefault\(\), go\(view === "add" \? "" : "add"\)\)/, "Escape doesn't step back out of a list in place before closing");
  assert.match(quick, /rove\(e, card\.current\)/, "Up and Down don't walk the rows and the foot");
  // The card: never taller than its room, only the list scrolling, six rows in sight.
  const css = sheet("app.css");
  const card = blocks(css, ".lc-qp")[0];
  assert.equal(value(card, "max-height"), "calc(var(--lc-pop-room, calc(100vh - 24px)) - 8px)", "the card runs past the room its Pop was given (the room less the panel's 4px above and below)");
  const list = blocks(css, ".lc-qp-list")[0];
  assert.equal(value(list, "max-height"), "calc(30px * 6 + 2px * 5)", "more than six rows show before the list scrolls");
  assert.equal(value(list, "overflow"), "hidden auto");
  assert.equal(value(list, "min-height"), "0", "the list can't give way to a short room");
  assert.equal(value(blocks(css, ".lc-qp-foot")[0], "border-top"), "0.5px solid var(--l-line)", "no 0.5px hairline over the foot rows");
  assert.match(readFileSync(new URL("../../ui/src/app/Home.tsx", import.meta.url), "utf8"), /label=\{`Project: \$\{project\.name\}\. Change it`\}\s*width=\{260\}/, "the chooser isn't 260 wide");
  assert.match(readFileSync(new URL("../../ui/src/app/ui.tsx", import.meta.url), "utf8"), /\.\.\.\(at\.max !== undefined \? \{ "--lc-pop-room"/, "a Pop's room isn't handed to what it holds");
});

test("The chat's Plan and crew cards have a class of their own, so the message box's card keeps its padding and has no border", () => {
  // The message box is `.lc-card` (app.css). A second `.lc-card` rule in another sheet restyled it: a 1px border and no room round the words.
  for (const file of ["crew.css", "timeline.css", "surfaces.css", "pane.css"]) assert.doesNotMatch(sheet(file), /(^|[\s,>+~])\.lc-card(?![\w-])/m, `${file} styles .lc-card, the message box's own class`);
  assert.match(sheet("crew.css"), /^\.lc-ccard \{/m, "the chat cards have no rule of their own");
  const tsx = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
  for (const file of ["Crew.tsx", "Timeline.tsx"]) assert.doesNotMatch(tsx(file), /className="lc-card"/, `${file} draws a chat card with the message box's class`);
  assert.match(tsx("Composer.tsx"), /<div className="lc-card">/, "the message box lost its card");
});

test("A problem's tick box stands inside its row's left edge, in a slot of its own under its card head's mark, never over the row's words", () => {
  // The lit sheets (2026-12-12): rows sit in a card per severity, so the box no longer hangs in the column's margin; the row
  // keeps room for it at its left (its words start under the head's word), the same with a problem open or not.
  const css = sheet("security/findings.css");
  const px = (v: string | undefined) => Number.parseFloat(v ?? "NaN");
  const box = px(value(blocks(sheet("pane.css"), ".lc-pane-check")[0], "width"));
  const row = blocks(css, ".lf-rw")[0];
  const inset = px(value(row, "margin")?.split(/\s+/)[1]);
  const words = inset + px(value(row, "padding")?.split(/\s+/)[3]);
  const left = px(value(blocks(css, ".lf-li > .lc-pane-check")[0], "left"));
  assert.ok(left >= inset, `the box (left ${left}px) hangs outside the row, which starts at ${inset}px`);
  assert.ok(left + box + 2 <= words, `the box (left ${left}px, ${box}px wide) runs into the row's words at ${words}px`);
  // Over the row, a box that isn't showing must take no press, or a press on it ticks the row instead of opening it.
  assert.equal(value(blocks(css, ".lf-li > .lc-pane-check")[0], "pointer-events"), "none", "the hidden box still takes the row's presses");
  // A row that was clicked keeps the focus, which once kept the box showing on the open problem: only the keyboard's focus shows it.
  assert.equal(blocks(css, ".lf-li:focus-within > .lc-pane-check").length, 0, "any focus in a row still shows its box");
  assert.equal(blocks(css, ".lf-li:has(:focus-visible) > .lc-pane-check").length, 1, "the keyboard's focus doesn't show a row's box");
  assert.equal(value(blocks(css, ".lf[data-panel] .lf-col")[0], "margin"), "0 24px");
});

test("No rule asks the window's own boxes what they hold in order to style something below them, which restyled the whole page at every word of a reply", () => {
  const files = (readdirSync(new URL("../../ui/src/app/", import.meta.url), { recursive: true }) as string[]).filter((f) => f.endsWith(".css"));
  assert.ok(files.length > 30, "the sheets are not where they were looked for");
  // One that styles the box itself (.ld-face:has(...) { … }) costs nothing: it is what comes after it that has every part looked at again.
  const big = /(?:^|[\s>+~,(])(?:html|body|:root|\.lc-app|\.lc-paper|\.lc-session|\.lc-tl|\.ld-face)(?:[.#\[:][^\s>+~]*)?$/;
  const found: string[] = [];
  for (const file of files)
    for (const [, selectors] of sheet(file).matchAll(/([^{}]+)\{/g)) {
      for (let at = selectors.indexOf(":has("); at >= 0; at = selectors.indexOf(":has(", at + 1)) {
        let end = at + 5;
        for (let depth = 1; depth && end < selectors.length; end++) depth += selectors[end] === "(" ? 1 : selectors[end] === ")" ? -1 : 0;
        const after = selectors.slice(end).replace(/^(?:[.#:\[][^\s>+~,]*)+/, "");
        if (big.test(selectors.slice(0, at)) && /^\s*[^\s,]/.test(after)) found.push(`${file}: ${selectors.trim().replace(/\s+/g, " ")}`);
      }
    }
  assert.deepEqual(found, []);
  // The dim of a dialog in a server's page is said by a mark on the window instead, which goes with the page.
  assert.equal(value(blocks(sheet("bots/server-page.css"), ".lc-app[data-srv-dim] > .lc-paper")[0], "z-index"), "6");
  const page = readFileSync(new URL("../../ui/src/app/bots/ServerPage.tsx", import.meta.url), "utf8");
  assert.match(page, /useLayoutEffect\(\(\) => \{\s*const app = over \? document\.querySelector\("\.lc-app"\) : null;\s*app\?\.setAttribute\("data-srv-dim", ""\);\s*return \(\) => app\?\.removeAttribute\("data-srv-dim"\);\s*\}, \[over\]\);/);
});

test("A streamed word lets go of its fade once it has come in, so a long reply doesn't keep a layer for each of its words", () => {
  const fade = value(blocks(sheet("app.css"), ".l-scope .l-chunk")[0], "animation") ?? "";
  assert.match(fade, /^lc-chunk-in 180ms ease-out backwards$/);
});
