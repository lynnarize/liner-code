/*
  The review round of the board build (Phase B of the 2026-12-04 polish build), its styling: the plan card's last line, the
  chat no longer showing under the line below the box, the main button in red, every pick in ink, flat knobs, one rule
  where layers of them fought, one type scale and the corner tokens everywhere. Read from the stylesheets as written. Run
  with `node --test engine/test/polish-b-review-css.test.ts`.
*/
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const appDir = fileURLToPath(new URL("../../ui/src/app/", import.meta.url));
const raw = (file: string) => readFileSync(join(appDir, file), "utf8");
const sheet = (file: string) => raw(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^()]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string, property: string) => {
  const found = blocks(css, selector).map((b) => value(b, property)).filter((v) => v !== undefined);
  return found[found.length - 1];
};
// Every stylesheet of the app, not the vendored library (ui/src/liner sits outside this folder).
const sheets = (dir = appDir): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? sheets(path) : name.endsWith(".css") ? [path.slice(appDir.length)] : [];
});

test("A stopped plan's line under its rows is a grey 12px line with the step's name a step brighter, not a bare paragraph", () => {
  const crew = sheet("crew.css");
  // 14 in at its sides since "One card" (2026-12-14), as the rows are; no rule over it since the card has none (2026-12-27).
  assert.equal(one(crew, ".lc-ccard-foot", "margin"), "0 14px", "the plan card's foot still has a paragraph's margins");
  assert.equal(one(crew, ".lc-ccard-foot", "font-size"), "var(--lc-t-meta)");
  assert.equal(one(crew, ".lc-ccard-foot", "line-height"), "var(--lc-lh-meta)");
  assert.equal(one(crew, ".lc-ccard-foot", "color"), "var(--l-ink-3)");
  assert.equal(one(crew, ".lc-ccard-foot", "box-shadow"), undefined);
  assert.equal(one(crew, ".lc-ccard-foot b", "font-weight"), "500");
  assert.equal(one(crew, ".lc-ccard-foot b", "color"), "var(--l-ink-2)");
});

test("With a session scrolled up, the chat fades out above the line under the box and never reads through beside This Mac", () => {
  const css = sheet("app.css");
  // The line under the box is 34 high (30 until its words grew to 14, 2026-12-28) and the foot keeps 8 under it: the end is clear for those 42 and fades above them.
  assert.equal(one(css, ".lc-under", "height"), "34px");
  const fade = blocks(css, "html:not([data-bg]) .lc-thread .lc-stage::after").find((b) => value(b, "height")) ?? "";
  const height = Number.parseFloat(value(fade, "height") ?? "0");
  const solidAt = Number.parseFloat((value(fade, "background") ?? "").match(/var\(--lc-paper\) (\d+)px/)?.[1] ?? "NaN");
  assert.ok(height - solidAt >= 42, `the paper is solid for only ${height - solidAt}px at the stage's foot`);
  // Over a picture it is masked out from the foot's top down, whatever stands in the foot, and from 42 where its height isn't known yet.
  const mask = one(css, ".lc-thread .lc-scroll", "mask-image") ?? "";
  const clear = Number.parseFloat(mask.match(/transparent calc\(100% - var\(--lc-dock-h, (\d+)px\)\)\)/)?.[1] ?? "0");
  assert.ok(clear >= 42, `over a picture the chat is masked out only ${clear}px from the foot`);
  // The same with the bottom panel open, where the foot stands on the panel's top line.
  const surfaces = sheet("surfaces.css");
  const below = blocks(surfaces, "html:not([data-bg]) .lc-thread[data-below=\"up\"] .lc-stage::after")[0] ?? "";
  const belowSolid = Number.parseFloat(value(below, "height") ?? "0") - Number.parseFloat((value(below, "background") ?? "").match(/var\(--lc-paper\) (\d+)px/)?.[1] ?? "NaN");
  assert.ok(belowSolid >= 42, `with the bottom panel open the paper is solid for only ${belowSolid}px`);
  assert.equal(one(surfaces, "html[data-bg] .lc-thread[data-below=\"up\"] .lc-scroll", "mask-image"), undefined, "over a picture with the bottom panel open the chat has a mask of its own, which ends lower than the foot's");
});

test("The main button is the action red with its own ink, ink and primary alike, and it brightens under the pointer as accent does", () => {
  const css = sheet("app.css");
  for (const kind of ["primary", "ink", "accent"]) {
    assert.equal(one(css, `.lc-btn[data-kind="${kind}"]`, "background"), "var(--lc-act)", `a ${kind} button is not the action colour`);
    assert.equal(one(css, `.lc-btn[data-kind="${kind}"]`, "color"), "var(--lc-act-ink)");
  }
  assert.doesNotMatch(css, /\.lc-btn[^{]*data-kind="(?:ink|primary)"[^{]*\{[^}]*background: (?:var\(--l-ink\)|color-mix\(in oklab, var\(--l-ink\))/, "an ink button is still the inverted ink");
  assert.equal(one(css, '.lc-btn:is([data-kind="accent"], [data-kind="ink"], [data-kind="primary"]):hover:not(:disabled)', "filter"), "brightness(1.08)");
});

test("Every pick in the review's list is ink: the second wash or the ink, never the accent's tint, ring or raised plate", () => {
  const pane = sheet("pane.css");
  assert.equal(one(pane, '.lc-pane-check[aria-checked="true"]', "background"), "var(--l-ink)");
  assert.equal(one(pane, ".lc-pane-check", "color"), "var(--l-surface)", "the tick is not the paper's on the ink");
  assert.equal(one(pane, ".lc-pane-check", "border-radius"), "var(--lc-r-tick)");
  const app = sheet("app.css");
  assert.equal(one(app, ".lc-opt[data-on]", "background"), "var(--l-wash-2)");
  assert.equal(one(app, ".lc-opt[data-on]", "box-shadow"), "none", "the picked answer still wears the accent ring");
  assert.equal(one(app, ".lc-radio[data-on]", "box-shadow"), "inset 0 0 0 5px var(--l-ink)", "a picked radio is still red");
  assert.equal(one(app, ".lc-dots i[data-on]", "background"), "var(--l-ink)");
  assert.equal(one(app, ".lc-sb .lc-sb-row[data-picked]", "background"), "var(--l-wash-2)");
  assert.equal(one(app, ".lc-sb .lc-sb-row[data-picked]", "box-shadow"), "none");
  const ask = sheet("app-ask.css");
  assert.equal(one(ask, ".lc-appask-level[data-on]", "background"), "var(--l-wash-2)");
  assert.equal(one(ask, ".lc-appask-level[data-on]", "box-shadow"), "none");
  assert.equal(one(ask, ".lc-appask-level[data-on] > i", "box-shadow"), "inset 0 0 0 4px var(--l-ink)");
  const models = sheet("models.css");
  // A model picked is told by its tick alone, as in every menu; the row the search's keys are on has the menus' own fill.
  assert.equal(one(models, ".lc-pk-mrow[data-hl] > .lc-row", "background"), "var(--lc-menu-hl)", "the row the keys are on looks picked");
  const surfaces = sheet("surfaces.css");
  assert.equal(one(surfaces, ".lc-kb-rec[data-on]", "background"), "var(--l-wash-2)", "the key recorder is still a raised plate");
  assert.doesNotMatch(one(surfaces, ".lc-kb-rec[data-on]", "box-shadow") ?? "", /accent-soft/, "the recorder still has the accent's halo");
  assert.equal(one(surfaces, ".lc-rv-l[data-sel]", "background"), "var(--l-wash-2)");
  assert.equal(one(surfaces, ".lc-rv-l[data-sel]", "box-shadow"), "inset 2px 0 0 var(--l-ink)");
  // Liner's segmented control: round segments 4 apart, its pick the plate with the pill's ring (lit sheets, 2026-12-12), its words 13 like every control.
  assert.equal(one(app, ".l-scope .l-seg .l-seg__pill", "background"), "var(--lc-plate)");
  assert.equal(one(app, ".l-scope .l-seg .l-seg__pill", "box-shadow"), "0 0 0 0.5px var(--lc-pill-ring)");
  assert.equal(one(app, '.l-scope .l-seg:not([data-variant="underline"]) .l-seg__track', "gap"), "4px");
  assert.equal(one(app, ".l-scope .l-seg[data-size]", "--sg-fs"), "var(--lc-t-ui)");
});

test("The Settings slider's knob is flat, as the Effort knob is: an edge and no drop under it", () => {
  const knob = one(sheet("settings.css"), ".lc-st-c .l-slider__edge", "box-shadow") ?? "";
  assert.doesNotMatch(knob, /,/, "the knob still has a second shadow");
  assert.doesNotMatch(knob, /0 1px 2px/, "the knob still casts a drop");
});

test("No rule fights another: the dead sheet head and foot are gone and each Settings place, title and group head has one rule", () => {
  const app = sheet("app.css");
  for (const sel of [".lc-sheet-head", ".lc-sheet-head b", ".lc-sheet-head small", ".lc-sheet-foot"]) assert.equal(blocks(app, sel).length, 0, `${sel} is still in app.css`);
  const settings = sheet("settings.css");
  for (const sel of [".lc-st-place", ".lc-st-place[aria-current]", ".lc-st-place-i", ".lc-st-head h1", ".lc-st-paper .lc-st-group > header :is(h2, h3)", ".lc-st-place:not([aria-current]):hover"]) {
    assert.equal(blocks(settings, sel).length, 1, `${sel} is set by more than one rule`);
  }
  // A place's row is 31 at 14, and a group's name 16 over its card (the approved boards of 2026-12-25).
  assert.equal(one(settings, ".lc-st-place", "height"), "31px");
  assert.equal(one(settings, ".lc-st-place", "font-size"), "var(--lc-t-read)");
  assert.equal(one(settings, ".lc-st-head h1", "font-size"), "var(--lc-t-page)");
  assert.equal(one(settings, ".lc-st-paper .lc-st-group > header :is(h2, h3)", "font-size"), "var(--lc-t-title)");
  // A design's row (since 2026-12-13 two lines, From Code said on its second) is set by one rule.
  assert.equal(blocks(sheet("design/drawer.css"), ".ld-dr-row").length, 1, "a design's row has two rules");
});

test("Every app stylesheet keeps to the seven sizes, but for a drawn picture or wordmark that says why on its line", () => {
  const off: string[] = [];
  for (const file of sheets()) {
    raw(file).split("\n").forEach((line, i) => {
      const size = line.match(/\bfont-size:\s*(\d+(?:\.\d+)?)px/)?.[1] ?? line.match(/\bfont:\s*\d+\s+(\d+(?:\.\d+)?)px/)?.[1];
      if (size && !["28", "20", "16", "14", "13", "12", "11"].includes(size) && !/off the type scale/.test(line)) off.push(`${file}:${i + 1} ${size}px`);
    });
  }
  assert.deepEqual(off, [], "sizes off the scale");
  const app = sheet("app.css");
  // A waiting card's title is 14/500 since "One card" (2026-12-14), as the docked ask's head reads.
  assert.equal(one(app, ".lc-plan-top b", "font-size"), "14px", "the plan's title is not the cards' 14");
  assert.equal(one(app, ".lc-plan-top b", "line-height"), "20px");
  assert.equal(one(app, ".lc-cmd-foot", "font-size"), "var(--lc-t-meta)");
  // Security's severity is the one tag: 18 high, 11 at 500, the tag corner; no list sets it back to 22.
  const sev = blocks(sheet("security/security.css"), ".ls-sev")[0];
  assert.equal(value(sev, "height"), "18px");
  assert.equal(value(sev, "font-size"), "var(--lc-t-tag)");
  assert.equal(value(sev, "border-radius"), "var(--lc-r-tag)");
  const scan = sheet("security/scan.css");
  for (const sel of [".lsc-tl-rw .ls-sev", ".lsr-row .ls-sev", ".lsf-pin .ls-sev"]) {
    assert.equal(one(scan, sel, "height"), undefined, `${sel} sets its own height`);
    assert.equal(one(scan, sel, "font-size"), undefined, `${sel} sets its own size`);
  }
});

test("Corners come from the tokens: no 5, 6, 7, 10 or 14px corner is left in the app's stylesheets but one drawn shape that says why", () => {
  const off: string[] = [];
  for (const file of sheets()) {
    const lines = raw(file).split("\n");
    lines.forEach((line, i) => {
      if (/border(?:-[a-z]+)?-radius:[^;]*(?<![\d.])(?:5|6|7|10|14)px/.test(line) && !/\*\//.test(lines[i - 1] ?? "")) off.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(off, [], "literal corners");
});

test("A repository's label is a filled tag with no ring, and the plan's run picker is a 24px button", () => {
  const wl = sheet("worklists.css");
  assert.equal(one(wl, ".lc-wl-lbl", "box-shadow"), undefined, "a label still wears a ring");
  assert.match(one(wl, ".lc-wl-lbl", "background") ?? "", /var\(--lbl/, "a label's fill is not its own colour");
  assert.equal(one(sheet("surfaces.css"), ".lc-plan-modeb", "height"), "24px");
});

test("The import offer's picked place wears the second wash and a quiet ring, and the plan's facts sit one small gap apart, not a doubled one", () => {
  const dock = sheet("dock.css");
  assert.equal(one(dock, '.lc-offer-place[aria-checked="true"]', "background"), "var(--l-wash-2)", "the picked place has no fill of its own");
  assert.doesNotMatch(one(dock, '.lc-offer-place[aria-checked="true"]', "box-shadow") ?? "", /1\.5px/, "the picked place still wears the heavy ink ring");
  assert.equal(one(sheet("surfaces.css"), ".lc-plan-meta", "gap"), "4px", "the plan's facts keep an 8px gap before the dot that already separates them");
});
