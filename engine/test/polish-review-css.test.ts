/*
  The polish build's review round (2026-12-04), the stylesheets: what a fresh reader of every CSS change found still off the
  flat sheet's one set of rules. Each test reads the stylesheets and the source as written, as line-and-dot.test.ts does, and
  fails on the fault it names. Run with `node --test engine/test/polish-review-css.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (file: string) => readFileSync(new URL(`../../ui/src/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(`app/${file}`).replace(/\/\*[\s\S]*?\*\//g, "");
/** A selector list split at its own commas, not those inside :is(), :where(), :not() or :has(). */
const selectors = (list: string) => {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === "(") depth++;
    else if (list[i] === ")") depth--;
    else if (list[i] === "," && depth === 0) (out.push(list.slice(from, i)), (from = i + 1));
  }
  return [...out, list.slice(from)].map((s) => s.trim().replace(/\s+/g, " "));
};
const rules = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ list: selectors(m[1]), body: m[2] }));
// Every block whose selector list holds this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => rules(css).filter((r) => r.list.includes(selector)).map((r) => r.body);
// Blocks written for this selector alone, not as one of a list.
const alone = (css: string, selector: string) => rules(css).filter((r) => r.list.length === 1 && r.list[0] === selector).map((r) => r.body);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim().replace(/\s+/g, " ");
// The value that draws: the last block's that sets it.
const one = (css: string, selector: string, property: string) => blocks(css, selector).map((b) => value(b, property)).filter((v) => v !== undefined).at(-1);
const px = (v: string | undefined) => {
  assert.ok(v && /^(-?[\d.]+px|0)$/.test(v), `${v} is not a length in px`);
  return Number.parseFloat(v);
};

test("Every menu lights the row you point at or reach by keyboard with the menu's highlight, and a picked level has no plate", () => {
  const app = sheet("app.css");
  assert.equal(one(app, ".lc-row:focus-visible", "background"), "var(--lc-menu-hl)");
  assert.equal(one(app, ".lc-row:hover:not([data-danger]):not(:disabled)", "background"), "var(--lc-menu-hl)");
  // The + menu has no lit row of its own: a second wash there made the box's pop-ups light at another strength.
  assert.equal(blocks(app, ".lc-plus-menu .lc-row:focus-visible").length + blocks(app, ".lc-plus-menu .lc-row:hover:not([data-danger]):not(:disabled)").length, 0, "the + menu lights its rows on the second wash");
  assert.equal(one(app, '.lc-mention-row[aria-selected="true"]', "background"), "var(--lc-menu-hl)", "the / and @ lists light their row on the second wash");
  assert.equal(one(app, ".lc-sl-menu .lc-row:hover:not(:disabled)", "background"), "var(--lc-menu-hl)", "the sidebar heading's menu lights its rows on the second wash");
  assert.equal(one(app, ".lc-sl-menu .lc-row:focus-visible", "background"), "var(--lc-menu-hl)");
  // The Permissions menu's picked level is marked by its tick and its weight, as every menu's picked row is.
  assert.equal(one(app, ".lc-perm-r[data-on]", "background"), undefined, "the picked level sits on a plate");
  // The Clear × in a worklist's search is a quiet control: the quieter wash.
  assert.equal(one(sheet("worklists.css"), ".lc-wl-clear:hover", "background"), "var(--l-wash)");
});

test("A picked or open control keeps its wash under the pointer: the quieter hover wash never covers it", () => {
  const face = sheet("design/design-face.css");
  for (const sel of [".ld-zoom", ".ld-ver-t"]) {
    assert.equal(blocks(face, `${sel}:hover`).length, 0, `${sel}'s hover wash covers it while it is open`);
    assert.equal(one(face, `${sel}:hover:not([data-open])`, "background"), "var(--l-wash)");
    assert.equal(one(face, `${sel}[data-open]`, "background"), "var(--l-wash-2)");
  }
  const insp = sheet("design/inspector.css");
  assert.equal(blocks(insp, ".ld-itab:hover").length, 0, "the inspector's picked tab loses its wash under the pointer");
  assert.equal(one(insp, '.ld-itab:hover:not([aria-selected="true"])', "background"), "var(--l-wash)");
  const pane = sheet("pane.css");
  assert.equal(blocks(pane, ".lc-pane-tool:hover:not(:disabled)").length, 0, "a pressed pane tool loses its wash under the pointer");
  assert.equal(one(pane, '.lc-pane-tool:hover:not(:disabled):not([aria-pressed="true"]):not([data-open])', "background"), "var(--l-wash)");
  assert.equal(one(pane, '.lc-pane-tool[aria-pressed="true"]', "background"), "var(--l-wash-2)");
});

test("The panel's and the bottom terminal's tabs are the app's one tab chip: 28 high at 13/500, 10 in, 6 between icon and name", () => {
  const security = sheet("security/security.css");
  const chip = { height: one(security, ".ls-sg", "height"), padding: one(security, ".ls-sg", "padding"), gap: one(security, ".ls-sg", "gap"), "font-size": one(security, ".ls-sg", "font-size") };
  assert.deepEqual(chip, { height: "28px", padding: "0 10px", gap: "6px", "font-size": "13px" });
  const dock = sheet("dock.css");
  // The Wall's tabs are the one chip since board 2 topic 5 (system.tsx Chip, 28 at 13/400): polish-b-pages.test.ts holds them.
  for (const [css, sel] of [[dock, ".lc-ptab-b"]] as const) {
    for (const [prop, want] of Object.entries(chip)) assert.equal(one(css, sel, prop), want, `${sel}'s ${prop} isn't the tab chip's`);
  }
  assert.equal(one(dock, ".lc-ptab", "height"), "28px", "a panel tab's plate is shorter than its button");
  // The bottom terminal's tab is a block (its name ends in an ellipsis), so its line is its height.
  const below = ".lc-terms[data-below] .lc-terms-tab > button:first-child";
  const surfaces = sheet("surfaces.css");
  assert.equal(one(surfaces, below, "height"), "28px");
  assert.equal(one(surfaces, below, "line-height"), "28px", "the shell's name sits off the middle of its 28");
  assert.equal(one(surfaces, below, "font-size"), "13px");
  assert.equal(one(surfaces, `${below} > svg`, "margin-right"), "6px");
  // Each still fits the 44px head row.
  assert.equal(one(dock, ".lc-ptabs", "height"), "var(--lc-head)");
});

test("A tab with its name dropped centres its icon in 28, and while you point at it its × takes the icon's place, so nothing in the row moves", () => {
  const dock = sheet("dock.css");
  const button = ".lc-ptab[data-short] > .lc-ptab-b";
  assert.equal(one(dock, button, "justify-content"), "center");
  assert.equal(one(dock, button, "padding"), "0");
  assert.equal(one(dock, ".lc-ptab-b", "align-items"), "center", "the icon doesn't sit in the middle of the 28");
  const x = ".lc-ptab[data-short] > .lc-ptab-x";
  assert.equal(one(dock, x, "width"), "16px");
  assert.equal(one(dock, x, "height"), "16px");
  assert.equal(px(one(dock, x, "top")) * 2 + 16, px(one(dock, ".lc-ptab", "height")), "the × isn't in the middle of the tab's height");
  assert.equal(px(one(dock, x, "left")) * 2 + 16, px(one(dock, button, "width")), "the × isn't where the icon is, in the middle of the tab");
  assert.equal(blocks(dock, `${x} > svg`).length, 0, "the cross is drawn smaller than the row's 12");
  assert.equal(blocks(dock, ".lc-ptab[data-short] > .lc-ptab-x:hover").length, 0, "the × still wears a plate over the icon");
  const hidden = ".lc-ptab[data-short]:is(:hover, :focus-within) > .lc-ptab-b > svg";
  assert.equal(one(dock, hidden, "opacity"), "0", "the icon still shows under the × while you point at the tab");
  assert.equal(one(dock, hidden, "transform"), undefined, "the icon moves aside under the pointer again");
  const tabs = src("app/Switcher.tsx");
  assert.match(tabs, /<Icon size=\{iconOnly \? 16 : 14\} \/>/);
  assert.match(tabs, /className="lc-ptab-x l-focus"[^\n]*\n\s*<I\.close size=\{12\} \/>/);
});

test("Your message's buttons, the answer's Copy and an error's Copy put their icon on the text's edge", () => {
  // 28 icon buttons drawing 16px icons: 6 of each side is room, taken back at the edge the icon lines up with.
  const room = -(28 - 16) / 2;
  assert.equal(px(one(sheet("surfaces.css"), ".lc-you-more", "margin-right")), room);
  assert.equal(px(one(sheet("timeline.css"), ".lc-turn-end", "margin-left")), room);
  // An error's Copy is a button in its card since board 3 (topic 5): 24 with a 14px icon, 5 taken back at the words' edge.
  assert.equal(one(sheet("app.css"), ".lc-error-acts > .lc-ib:first-child", "margin-left"), `${-(24 - 14) / 2}px`);
});

test("A row's button is 24 with a 14px icon everywhere, the floating picked bar's stay 28 with 16px icons, and a menu trigger in a row takes its ink", () => {
  const app = sheet("app.css");
  assert.equal(one(app, ".lc-sb-a", "width"), "24px");
  assert.equal(one(app, ".lc-sb-a > svg", "width"), "14px", "a row's buttons draw the 16px icons their callers pass");
  assert.equal(one(app, ".lc-sb-a > svg", "height"), "14px");
  // The bar that acts on picked sessions floats (and Findings' bar is the same one): 28 buttons, 16px icons.
  assert.equal(one(app, ".lc-sb-bulk .lc-sb-a", "width"), "28px", "the floating bar's buttons shrank to a row's 24");
  assert.equal(one(app, ".lc-sb-bulk .lc-sb-a", "height"), "28px");
  assert.equal(one(app, ".lc-sb-bulk .lc-sb-a > svg", "width"), "16px");
  assert.match(src("app/security/Findings.tsx"), /<div className="lc-sb-bulk l-glass lf-bulk"[\s\S]*?aria-label="Let go of them"/, "Findings' Let go of them is not in the bar the rule sizes");
  // A Pop's trigger sits inside its .lc-pop, so only a descendant rule reaches it.
  for (const acts of [".lc-sb-ln-acts", ".lc-sb-fd-acts"]) {
    assert.equal(blocks(app, `${acts} > button`).length, 0, `${acts} reaches only the buttons that aren't a menu's trigger`);
    assert.equal(one(app, `${acts} .lc-sb-a`, "color"), "var(--l-ink-2)");
  }
  assert.doesNotMatch(src("app/SideList.tsx"), /28px on a folder/, "SideList's note still sizes a folder's buttons 28");
});

test("A segmented control's picked part is flat on the second wash, with no raised pill and no drop shadow", () => {
  // The mode guide's tabs are the one chip now (system.css, board 5), picked on the same second wash.
  for (const [file, sel] of [["app.css", '.lc-seg > .lc-seg-b[aria-pressed="true"]'], ["system.css", '.lc-chip:is([data-on], [data-open], [aria-selected="true"], [aria-expanded="true"])'], ["dock.css", '.lc-view-b[aria-selected="true"]']]) {
    const css = sheet(file);
    assert.equal(one(css, sel, "background"), "var(--l-wash-2)", `${sel} is a raised pill`);
    assert.ok([undefined, "none"].includes(one(css, sel, "box-shadow")), `${sel} still casts a shadow`);
  }
});

test("A Select in a Settings form rings as the text field beside it does, so a form has one focus ring", () => {
  const app = sheet("app.css");
  // Board 5: one ring for a row, a form and a dialog alike, the text field's, so there is no outset Settings ring left to win.
  const form = ":is(.lc-st-c, .lc-st-form, .lc-mem-add, .lc-dlg) .l-select .l-in-box:focus-visible";
  assert.equal(one(app, form, "box-shadow"), one(app, ".lc-input:focus", "box-shadow"));
  assert.equal(blocks(app, ":is(.lc-st-c, .lc-st-form, .lc-mem-add) .l-select .l-in-box:focus-visible").length, 0, "the outset Settings ring is still written");
});

test("The panel's design Zoom sits flat in its own strip: no fill, no ring, no float shadow", () => {
  const css = sheet("design.css");
  assert.equal(one(css, ".lc-dz-zoom", "box-shadow"), "none", "Zoom floats in a strip of its own");
  assert.equal(one(css, ".lc-dz-zoom", "background"), "none");
  assert.equal(one(css, ".lc-dz-zoom > button", "height"), "28px");
});

test("A step list fades its foot only while there is more below, and the live line's moving steps are never under a mask", () => {
  const tl = sheet("timeline.css");
  assert.equal(one(tl, ".lc-steps", "mask-image"), undefined, "every step list, the live one too, is drawn under a mask");
  const fade = ".lc-steps[data-down]:not(.lc-ll .lc-steps)";
  assert.match(one(tl, fade, "mask-image") ?? "", /calc\(100% - var\(--lc-fade-down\)\), transparent/);
  assert.equal(one(tl, fade, "--lc-fade-down"), "24px");
  const masked = rules(tl).filter((r) => /mask-image/.test(r.body) && r.list.some((s) => /\.lc-steps/.test(s)));
  assert.ok(masked.every((r) => r.list.every((s) => s.endsWith(":not(.lc-ll .lc-steps)"))), "a mask still reaches the live line's steps");
});

test("An answer's table is drawn as its code blocks are, its rule draws on a 1x screen, and its headings are 16/600 then 14/600", () => {
  const app = sheet("app.css");
  const md = ".lc-thread .l-md.lc-md";
  assert.equal(one(app, `${md} .l-md-table`, "box-shadow"), one(app, ".lc-md .l-md-code", "box-shadow"), "the table and the code block ring in two lines");
  // A 1px box with its line as an inset 0.5px shadow (board 3, CHAT-55): it draws on a 1x screen and never a whole pixel wide.
  assert.equal(one(app, `${md} hr`, "height"), "1px", "the rule has no box to draw in");
  assert.equal(one(app, `${md} hr`, "box-shadow"), "inset 0 -0.5px 0 var(--lc-hair)");
  assert.equal(one(app, `${md} hr`, "background"), "none", "the vendored rule's 1px fill still shows under the line");
  // The vendored renderer draws # and ## as h3 and the rest as h4, so those two rules are the answer's two heading levels.
  assert.match(src("liner/pro/ai-kit/markdown.tsx"), /b\.level <= 2 \? <h3>/);
  assert.deepEqual([one(app, `${md} h3`, "font-size"), one(app, `${md} h3`, "font-weight")], ["16px", "600"], "the answer's top heading is not 16/600");
  assert.deepEqual([one(app, `${md} h4`, "font-size"), one(app, `${md} h4`, "font-weight")], ["14px", "600"]);
});

test("The Wall's rules are each written once with the values that drew, and the leftovers of earlier rounds are gone", () => {
  const wall = sheet("wall.css");
  for (const sel of [".lc-wall-grid", ".lc-wt", ".lc-wt-head", ".lc-wt-title", ".lc-wt-sub", ".lc-wt-said", ".lc-wt-body::before", ".lc-wt-card", ".lc-wt-cmd", ".lc-wt-chip", ".lc-wt-chip:hover:not(:disabled)", ".lc-wt-lead-line", ".lc-wt-points > li", ".lc-wt-foot"]) {
    assert.equal(alone(wall, sel).length, 1, `${sel} is written ${alone(wall, sel).length} times`);
  }
  assert.equal(blocks(wall, ".lc-wt-foot > .lc-btn").length, 0, "a foot button's margin is set and set back");
  // The later copies' values, which were the ones drawn.
  assert.equal(one(wall, ".lc-wall-grid", "padding"), "4px 20px 20px");
  assert.equal(one(wall, ".lc-wt", "padding"), "0");
  assert.equal(one(wall, ".lc-wt", "box-shadow"), "0 0 0 0.5px var(--lc-line2)");
  assert.equal(value(alone(wall, ".lc-wt")[0], "animation"), "lc-wt-in 200ms var(--l-ease-out) backwards");
  assert.equal(one(wall, ".lc-wt-head", "padding"), "11px 12px 0");
  assert.equal(one(wall, ".lc-wt-card", "border-radius"), "var(--lc-r-field)");
  assert.equal(one(wall, ".lc-wt-chip", "height"), "24px");
  assert.equal(one(wall, ".lc-wt-foot", "min-height"), "44px");
  // The global rule makes every scrollbar thin: only the shell's own viewport, which xterm styles, still says so.
  const thin = rules(sheet("surfaces.css")).filter((r) => value(r.body, "scrollbar-width") === "thin").map((r) => r.list.join(", "));
  assert.deepEqual(thin, [".lc-term-box .xterm-viewport"]);
  assert.equal(rules(sheet("timeline.css")).filter((r) => value(r.body, "scrollbar-width") === "thin").length, 0);
  // The tab over the message box is the card's solid fill, so a paper layer under it showed nothing.
  assert.equal(blocks(sheet("app.css"), ".lc-tray-head::before").length, 0, "the dead paper layer under the tab is still there");
  assert.equal(one(sheet("app.css"), ".lc-tray-head", "background"), "var(--lc-card)");
  // No @container ld-bar is left, so the top row is no container.
  assert.doesNotMatch(sheet("design/design-face.css"), /container: ld-bar/);
  assert.doesNotMatch(sheet("design/design-face.css"), /@container ld-bar/);
  assert.doesNotMatch(src("app/app.css"), /its round Send/, "the small box's note still calls its square Send round");
});

test("Off-scale corners, rings, sizes and greys come back to the scale", () => {
  const app = sheet("app.css");
  assert.equal(one(app, ".lc-under-b", "border-radius"), "var(--lc-r-row)");
  assert.equal(one(app, ".lc-pop-panel:has(> .lc-sl-menu)", "border-radius"), "var(--lc-r-menu)", "the sidebar heading's menu has a corner of its own");
  assert.equal(one(app, ".lc-sl-menu .lc-row", "gap"), "8px", "the heading menu's icons sit further from their names than every menu's");
  // A key field and a Settings select are the one field now (board 5 topic 2): the wash and an inset 0.5px line, as .lc-input.
  for (const sel of [".lc-keyin-f", ":is(.lc-st-c, .lc-st-form, .lc-mem-add, .lc-dlg) .l-select .l-in-box"]) assert.equal(one(app, sel, "box-shadow"), one(app, ".lc-input", "box-shadow"), `${sel} isn't drawn as the one field`);
  // One strength for a button that can't be pressed now.
  assert.equal(one(app, ".lc-ib:disabled", "opacity"), "0.45");
  assert.equal(one(app, ".lc-btn:disabled", "opacity"), "0.45");
  assert.equal(one(sheet("pane.css"), ".lc-pane-tool:disabled", "opacity"), "0.45");
  assert.equal(one(app, ".lc-envp-more", "color"), "var(--lc-icon-faint)", "the editors' › is not a menu icon's grey");
  assert.equal(one(app, ".lc-sbox", "border-radius"), "var(--lc-r-field)");
  assert.equal(one(sheet("surfaces.css"), ".lc-files-tree .l-tree__row", "gap"), one(sheet("pane.css"), ".lc-pane-row", "gap"), "a Files row's parts sit closer than a panel row's");
  assert.equal(one(sheet("crew.css"), ".lc-cr-h", "font-size"), "13px");
  assert.equal(one(sheet("pane.css"), ".lc-pane-lab", "font-size"), "13px");
  const crew = sheet("crew.css");
  for (const sel of [".lc-ccard-rb", ".lc-ccard-more"]) assert.equal(one(crew, sel, "height"), one(crew, ".lc-ccard-r", "min-height"), `${sel} is shorter than the row it fills`);
  // Add one and the ask's Run it are one split: a pixel apart, a 26px arrow half with its chevron in the middle.
  const addons = sheet("addons-page.css");
  const surfaces = sheet("surfaces.css");
  // The actions sit in the one page header's row now (board 2 topic 3), which holds them at 28 (system.css .lc-phead-end).
  const pad = one(addons, ".lc-ao-split > button:first-child", "padding")?.split(" ") ?? [];
  assert.ok(pad.length <= 2 || pad[1] === pad[3], `Add one's padding ${pad.join(" ")} is lopsided`);
  assert.equal(one(addons, ".lc-ao-split", "gap"), one(surfaces, ".lc-dask-split", "gap"));
  assert.equal(one(surfaces, ".lc-dask-split", "gap"), "1px");
  assert.equal(one(addons, ".lc-btn.lc-ao-split-more", "box-shadow"), undefined, "Add one's halves are parted by a drawn line, not the ask's gap");
  for (const [css, sel] of [[addons, ".lc-btn.lc-ao-split-more"], [surfaces, ".lc-pick.lc-dask-arrow"]] as const) {
    assert.equal(one(css, sel, "width"), "26px", `${sel} is not the 26px half`);
    assert.equal(one(css, sel, "padding"), "0");
    assert.equal(one(css, sel, "justify-content"), "center");
  }
});

test("Nothing that sits in the page lifts: the line ask, editing a message, a background tile and an add-on's tile are flat", () => {
  const surfaces = sheet("surfaces.css");
  for (const sel of [".lc-rv-ask", ".lc-you-edit"]) {
    assert.equal(one(surfaces, sel, "box-shadow"), "var(--lc-card-ring)", `${sel} lifts on a shadow with an accent ring`);
    assert.equal(one(surfaces, sel, "border-radius"), "var(--lc-r-card)");
  }
  // Editing in place rings only while you write in it; the line ask's field (the shared box) wears its own ring.
  assert.equal(one(surfaces, ".lc-you-edit:focus-within", "box-shadow"), one(sheet("app.css"), ".lc-sbox:focus-within", "box-shadow"));
  assert.match(src("app/Review.tsx"), /<div className="lc-rv-ask">[\s\S]*?<SendBox /);
  const app = sheet("app.css");
  const hover = '.lc-bgs-t:not([data-on], [aria-disabled="true"]):hover';
  assert.equal(blocks(app, hover).length, 0, "a background tile lifts on a shadow as you point at it");
  assert.equal(one(app, `${hover}::after`, "background"), "var(--l-wash)");
  assert.doesNotMatch(blocks(app, ".lc-bgs-t").join(""), /translate/);
  assert.equal(one(sheet("addons-page.css"), ".lc-ao-tile", "box-shadow"), "var(--lc-card-ring)", "an add-on's tile casts a drop");
});

test("⌘K's Delete asks in the small dialog, so no page of ⌘K is matched by an English label or a row's id", () => {
  // Board 5 topic 6: a session's Delete asks in system.tsx's ConfirmDialog (DeleteSession.tsx), not on a page of ⌘K.
  const app = sheet("app.css");
  assert.doesNotMatch(app, /data-delete-ask/, "a ⌘K page for the ask is still styled");
  assert.doesNotMatch(app, /Back from Delete this session|-delete-keep"\]\)/, "the ask is still matched by its words");
  assert.match(src("app/App.tsx"), /onSelect: \(\) => setDeleting\(here\)/, "⌘K's Delete doesn't open the dialog");
});
