/*
  Line and dot (2026-11-27), the from-zero look the person approved: the foundation every area is drawn on. Each rule
  here is one the person asked for by name or one the orchestrator ruled on, read from the stylesheets and the marks'
  source as written. Run with `node --test engine/test/line-and-dot.test.ts`.
*/
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const src = (file: string) => readFileSync(new URL(`../../ui/src/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(`app/${file}`).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const has = (css: string, selector: string, property: string, want: string) => blocks(css, selector).some((b) => value(b, property) === want);
const appSheets = () => {
  const root = new URL("../../ui/src/app/", import.meta.url);
  const files: URL[] = [];
  const walk = (d: URL) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = new URL(e.name + (e.isDirectory() ? "/" : ""), d); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".css")) files.push(p); } };
  walk(root);
  return files;
};

test("The ground, the sheet, the inks and the lines take the board's values in the dark and in the light", () => {
  const css = sheet("app.css");
  const dark = blocks(css, '[data-theme="dark"]').find((b) => value(b, "--l-bg"));
  const light = blocks(css, '[data-theme="light"]').find((b) => value(b, "--l-bg"));
  assert.ok(dark && light, "the look's colours are not set on Liner's own tokens for both themes");
  assert.equal(value(dark, "--l-bg"), "#111113", "the dark ground is not the redesign's near black (2026-12-22)");
  assert.equal(value(dark, "--l-surface"), "#1a1a1d", "the dark sheet is not one step up from the ground");
  assert.equal(value(dark, "--l-line"), "rgba(255, 255, 255, 0.07)");
  assert.equal(value(dark, "--l-line-2"), "rgba(255, 255, 255, 0.115)");
  // The light look is a cleaner text and background since 2026-11-27 (the owner's ask).
  assert.equal(value(light, "--l-bg"), "#fafafa", "the light ground is not the whiter one (the owner, 2027-01-02)");
  assert.equal(value(light, "--l-surface"), "#ffffff");
  assert.equal(value(light, "--l-line"), "rgba(24, 24, 27, 0.09)");
  // Softer inks since 2026-12-03 (the owner: the text burnt the eyes): the ink is no more than 13:1 on the sheet in either look.
  assert.equal(value(light, "--l-ink"), "#333338");
  assert.equal(value(dark, "--l-ink"), "#d0d0d4");
  assert.ok(contrast(value(light, "--l-ink")!, value(light, "--l-surface")!) <= 13, "the light ink is brighter than 13:1 on the sheet");
  assert.ok(contrast(value(dark, "--l-ink")!, value(dark, "--l-surface")!) <= 13, "the dark ink is brighter than 13:1 on the sheet");
  // Small words still read on the dark grounds after the softening.
  const darkInk4 = value(blocks(css, '[data-theme="dark"]').find((b) => value(b, "--l-ink-4")) ?? "", "--l-ink-4")!;
  for (const g of ["#111113", "#1a1a1d"]) assert.ok(contrast(darkInk4, g) >= 4.5, `the dark fourth ink is ${contrast(darkInk4, g).toFixed(2)}:1 on ${g}`);
  // Over the desktop the wallpaper already takes contrast away, so the window seen through keeps the firmer inks.
  assert.ok(has(css, 'html[data-bg="desktop"]:not([data-theme="dark"])', "--l-ink-2", "#3b3b42"), "the light see-through window has the softer second ink");
  assert.ok(has(css, 'html[data-bg="desktop"][data-theme="dark"]', "--l-ink-2", "#d2d2d4"), "the dark see-through window has the softer second ink");
  // The default action colour is Liner red, a lighter one in the dark; Appearance's choice still wins (html[data-action]).
  assert.ok(blocks(css, ":root").some((b) => value(b, "--lc-act") === "oklch(0.6 0.215 29)"), "the light action colour is not Liner red");
  assert.ok(blocks(css, '[data-theme="dark"]').some((b) => value(b, "--lc-act") === "oklch(0.66 0.205 31)"), "the dark action colour is not Liner red");
  assert.ok(has(css, 'html[data-action="accent"]', "--lc-act", "var(--l-accent)"), "Appearance's accent choice no longer sets the action colour");
});

test("Everything but the sidebar is one sheet, inset 8 at the top, right and foot and 0 beside the sidebar, at radius 12 with a 0.5px ring and no shadow", () => {
  const css = sheet("app.css");
  assert.ok(has(css, ".lc-app", "--lc-gap", "8px"), "the sheet is not inset 8");
  assert.ok(has(css, ".lc-app", "padding", "var(--lc-gap) var(--lc-gap) var(--lc-gap) 0"), "the sheet is not inset at the top, right and foot only");
  assert.ok(has(css, ".lc-app", "--lc-paper-r", "var(--lc-r-card)"), "the sheet's corner is not the card corner");
  const paper = blocks(css, ".lc-paper");
  assert.ok(paper.some((b) => value(b, "border-radius") === "var(--lc-paper-r)"));
  assert.ok(paper.some((b) => value(b, "box-shadow") === "0 0 0 0.5px var(--lc-line2)"), "the sheet's edge is not one 0.5px ring");
  assert.ok(paper.every((b) => !/0 1px 2px|-?\d+px -?\d+px \d+px/.test(value(b, "box-shadow")?.replace("0 0 0 0.5px", "") ?? "")), "the sheet still casts a shadow");
  // The Mac app says only where the window's buttons start there (after its lights), nothing of the sheet.
  for (const b of blocks(css, 'html[data-native="mac"] .lc-app')) assert.equal(b.replace(/--lc-wb-x: [^;]+;/, "").trim(), "", "the Mac app gives the sheet a corner of its own again");
});

test("The corner tokens are 8 for a row and a field, 12 for a card and 16 for the Settings sheet, a button with words is round, and the sheet and cards use them", () => {
  const css = sheet("app.css");
  for (const t of ["--lc-r-row: 8px", "--lc-r-field: 8px", "--lc-r-card: 12px", "--lc-r-sheet: 16px"]) assert.ok(css.includes(t), `${t} is not declared`);
  assert.ok(has(css, ".l-frame-card", "border-radius", "var(--lc-r-card)"));
  assert.ok(has(css, ".lc-btn", "border-radius", "var(--lc-r-pill)"), "a button is not a round pill (lit sheets, 2026-12-12)");
  assert.ok(has(css, ".lc-input", "border-radius", "var(--lc-r-field)"), "a field is not at the field corner");
});

test("Every rule in the shared sheet is 0.5px: no 1px line is drawn in the hair or line colours, and a menu's rule is one hair, in from its edges", () => {
  const css = sheet("app.css");
  // A Select's box, and the New agent dialog's two pickers drawn as one, are drawn as board PopBox has them, one whole pixel over a small shadow (2026-12-25): an edge, not a rule.
  const thick = css.replace(/\.lc-(sel|ad-dd)\b[^{}]*\{[^{}]*\}/g, "").match(/(?<![0-9.])1px (solid )?var\(--(lc-hair|l-line|l-line-2|lc-line|lc-line2)\)/g) ?? [];
  assert.deepEqual(thick, [], "a 1px rule is left in app.css");
  // A menu's rule is a filled bar, drawn 1px in the hair colour since every pop-up took one shape (2026-12-25): it stands in from both edges, where half a pixel was lost.
  assert.ok(has(css, ".lc-sep", "height", "1px") && has(css, ".lc-sep", "background", "var(--lc-hair)") && has(css, ".lc-sep", "margin", "6px 8px"), "a menu's separator is not one hair, 8 in");
  assert.ok(blocks(css, ":root").some((b) => value(b, "--lc-card-ring") === "0 0 0 0.5px var(--lc-line2)"), "a card's edge is not 0.5px");
});

test("Every state mark is a compact 3x3 box of square pixels: Needs you and every warning all nine in amber, Failed an × in red, finished and unread a cross in ink", () => {
  const icons = src("app/icons.tsx");
  const mark = icons.slice(icons.indexOf("export function StateMark("), icons.indexOf("export type StepState"));
  assert.equal((mark.match(/<i \/>/g) ?? []).length, 9, "the mark is not nine pixels");
  assert.match(icons, /const MARK_GRID: Record<number, \[number, number\]> = \{ 12: \[2\.5, 1\], 14: \[3, 1\], 16: \[3, 1\], 20: \[4\.5, 1\.5\] \};/, "the box is not compact (pixels a pixel apart)");
  assert.match(mark, /"--mk-box": `\$\{size\}px`/, "the box does not keep its square in its place");
  const css = sheet("app.css");
  assert.ok(has(css, ".lc-mk", "grid-template-columns", "repeat(3, var(--mk-d, 3px))"), "the mark is not three across");
  // Square: a pixel's corner is a fifth of it at most, not the round dot it was.
  const px = blocks(css, ".lc-mk > i").find((b) => value(b, "border-radius"));
  const k = Number(/\* ([\d.]+)\)$/.exec(value(px ?? "", "border-radius") ?? "")?.[1]);
  assert.ok(k > 0 && k <= 0.25, "a pixel is round, not square");
  // All nine lit for needs and limit, in one rule with no :nth-child; a failure is the × of the odd pixels (board 2).
  assert.match(css, /\.lc-mk:is\(\[data-s="needs"\], \[data-s="limit"\]\) > i,\s*\.lc-mk\[data-s="problem"\] > i:nth-child\(odd\),[^{]*\{\s*opacity: 1;/, "a warning does not light all nine or a failure is not an ×");
  assert.match(css, /\.lc-mk:is\(\[data-s="needs"\], \[data-s="limit"\]\) \{\s*color: var\(--l-warn\);/, "Needs you is not amber");
  assert.ok(has(css, '.lc-mk[data-s="problem"]', "color", "var(--l-danger)"), "Failed is not red");
  // Finished and unread: the cross (2, 4, 5, 6, 8), in ink since board 2.
  assert.ok(css.includes('.lc-mk[data-s="fresh"] > i:is(:nth-child(2), :nth-child(4), :nth-child(5), :nth-child(6), :nth-child(8))'), "New to you is not a cross");
  // Finished is the box at rest since 2026-12-12 (it was the green tick): checked in lit-sheets.test.ts. A check that passed keeps the green tick.
  assert.ok(!/if \(state === "done"\)/.test(mark), "Finished still draws something other than the box");
  assert.ok(has(css, '.lc-mk[data-step="tick"][data-tone="ok"]', "color", "var(--l-ok)"), "a passed check's tick is not green");
  assert.ok(has(css, '.lc-mk[data-s="fresh"]', "color", "var(--l-ink-2)"), "finished and unread is not in ink");
  assert.ok(blocks(css, '[data-theme="dark"]').some((b) => value(b, "--lc-blue") === "oklch(0.77 0.11 264)"), "the dark blue is not the board's");
});

test("Working twinkles in the ink, a pixel here and a pixel there and never round the box, and is the one mark that moves", () => {
  const css = sheet("app.css");
  assert.ok(has(css, '.lc-mk[data-s="working"]', "color", "var(--l-ink)"), "work has a colour again: only what asks you has one");
  const run = blocks(css, '.lc-mk[data-s="working"] > i')[0] ?? "";
  assert.equal(value(run, "animation"), "lc-mk-twinkle var(--mk-loop) infinite");
  assert.ok(has(css, '.lc-mk[data-s="working"]', "--mk-loop", "2.7s"));
  // Opacity and transform alone, so the compositor plays it and ten marks cost the page itself nothing.
  const kf = /@keyframes lc-mk-twinkle \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  assert.deepEqual([...new Set([...kf.matchAll(/^    ([\w-]+):/gm)].map((m) => m[1]))].sort(), ["animation-timing-function", "opacity", "transform"]);
  assert.match(kf, /22\.2222% \{\s*opacity: 0\.92;\s*transform: none;/);
  assert.match(kf, /66\.6667%,\s*100% \{\s*opacity: 0\.2;\s*transform: scale\(var\(--mk-r\)\);/);
  // All nine take part, each at its own moment; following the moments, the light never steps to the next place of the outer ring twice running.
  const at = Array.from({ length: 9 }, (_, i) => Number(/^-([\d.]+)s$/.exec(value(blocks(css, `.lc-mk[data-s="working"] > i:nth-child(${i + 1})`)[0] ?? "", "animation-delay") ?? "")?.[1]));
  assert.equal(new Set(at).size, 9, "two pixels light at the same moment, or one never does");
  const order = [...at.keys()].sort((a, b) => at[b] - at[a]);
  const ring = [0, 1, 2, 5, 8, 7, 6, 3];
  const steps = order.map((x, i) => (ring.indexOf(order[(i + 1) % 9]) - ring.indexOf(x) + 8) % 8);
  assert.ok(!steps.some((n, i) => ring.includes(order[i]) && (n === 1 || n === 7) && steps[(i + 1) % 9] === n), "the light goes round the box again");
  // Whole steps of a twentieth of a second: 12 up, 24 down, and every delay a whole number of them, so all pixels change in the same frames.
  assert.match(kf, /steps\(12\)[\s\S]*steps\(24\)/);
  for (const d of at) assert.ok(Math.abs(d / 0.05 - Math.round(d / 0.05)) < 1e-6, `a delay of ${d}s is out of step`);
  // No other state of the mark loops but the checks' light, which is Working for a pull request's checks.
  const loops = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.lc-mk\b/.test(m[1]) && /animation:[^;]*infinite/.test(m[2])).map((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, "").trim());
  assert.deepEqual(loops.sort(), ['.lc-mk[data-s="checks"] > i', '.lc-mk[data-s="working"] > i'], "another state of the mark loops");
});

test("In a plan the step in work is a still mark, a ring with its middle lit: no 3x3 box and nothing that moves", () => {
  const icons = src("app/icons.tsx");
  assert.match(icons, /now: \(p: P\) => <S \{\.\.\.p\}><circle cx="8" cy="8" r="4\.25" \/><circle cx="8" cy="8" r="1\.75" fill="currentColor" stroke="none" \/><\/S>/, "the still step is not a ring with its middle lit");
  const step = icons.slice(icons.indexOf("export function StepMark("));
  assert.match(step, /if \(state === "working" && live\) return <StateMark/, "a step in work that is not the lone sign of work still draws the moving box");
  assert.match(icons, /working: "now"/, "the step in work does not take the still shape");
  // The plan card never asks for the live box.
  const tl = src("app/Timeline.tsx");
  const plan = tl.slice(tl.indexOf("function PlanCard("), tl.indexOf("function PlanCard(") + 4000);
  assert.ok(plan.includes("<StepMark"), "the plan card lost its step marks");
  assert.doesNotMatch(plan, /<StepMark[^>]*\blive\b/, "the plan card's step in work moves");
  assert.doesNotMatch(plan, /<StateMark/, "the plan card draws a 3x3 box");
  const css = sheet("app.css");
  const now = blocks(css, '.lc-mk[data-step="now"]');
  assert.ok(now.length && now.every((b) => !/animation|transition/.test(b)), "the still step moves");
  assert.ok(now.some((b) => value(b, "color") === "var(--l-ink)"), "the still step is not in ink");
});

test("No stylesheet of the app fetches a font or anything else from the network, and the fonts are the three bundled ones", () => {
  for (const f of appSheets()) {
    const css = readFileSync(f, "utf8");
    assert.doesNotMatch(css, /@import|url\(\s*["']?(https?:)?\/\//, `${f.pathname} fetches from the network`);
  }
  const main = src("main.tsx");
  const fonts = [...main.matchAll(/import "(@fontsource[^"]+)"/g)].map((m) => m[1].split("/").slice(0, 2).join("/"));
  assert.deepEqual([...new Set(fonts)].sort(), ["@fontsource-variable/inter", "@fontsource-variable/instrument-sans", "@fontsource/geist-mono"].sort(), "a font other than Inter, Instrument Sans and Geist Mono is loaded");
});

test("The shell has no backdrop blur: the window, the sidebar, the sheet and every menu are solid", () => {
  const css = sheet("app.css");
  for (const sel of [".lc-app", ".lc-side", ".lc-paper", ".lc-sb", ".l-pop.lc-pop-panel"]) {
    for (const b of blocks(css, sel)) assert.ok(!/backdrop-filter:\s*(?!\s|none)/.test(b), `${sel} blurs what is behind it`);
  }
  assert.ok(has(css, ".l-pop.lc-pop-panel", "backdrop-filter", "none"), "a menu does not say it has no blur, so Liner's glass could come back");
  for (const t of ["--l-backdrop", "--l-frame-backdrop"]) assert.ok(blocks(css, ":root").some((b) => value(b, t) === "none"), `${t} is not off`);
  assert.match(src("app/look.ts"), /composer: "solid"/, "the message box is glass by default");
});

test("No bar of the app is filled with dots: what is still running is one plain fill in the grey of work, which grows and does nothing else", () => {
  // The owner, 2026-12-12: the dots go across the whole app. The last of them were a running lane's, a running scan's and the worst part of a split (2026-12-25).
  const root = new URL("../../ui/src/app/", import.meta.url);
  const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.(tsx|css)$/.test(f));
  for (const f of files) assert.doesNotMatch(readFileSync(new URL(f, root), "utf8"), /\blc-(ht|dotbar|dither)\b/, `${f} fills something with dots again`);
  const css = sheet("app.css");
  const live = blocks(css, ".lc-live");
  // The mark beside it is what moves for a session at work, so the bar no longer breathes (2026-12-26).
  assert.equal(value(live[0] ?? "", "background"), "color-mix(in oklab, var(--l-ink-3) 52%, var(--l-wash-2))");
  assert.equal(value(live[0] ?? "", "transition"), "width 600ms var(--lc-ease-even)");
  assert.doesNotMatch(css, /animation: lc-live|@keyframes lc-live/, "a bar moves of itself beside the one mark that should");
  assert.match(src("app/security/Overview.tsx"), /lo-run-fill lc-live/, "a running scan has a live fill of its own");
  assert.doesNotMatch(blocks(sheet("crew.css"), ".lc-cr-bar[data-live]").join(), /--lc-progress|animation/, "a running lane is in a colour, or moves");
  assert.doesNotMatch(src("app/Models.tsx"), /lc-dither|DITHER/, "the Effort fill is dotted again");
});

/* ---------- The owner, 2026-11-27: a cleaner text and background ---------- */

const lightness = (hex: string) => {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  // OKLab's L, in points of 100.
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s) * 100;
};
const contrast = (a: string, b: string) => {
  const lum = (hex: string) => { const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); const [r, g, bl] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test("The interface is set in the system's face, with the shipped Inter after it, smoothed alike in both looks; code is the system's mono with the shipped Geist Mono after it", () => {
  const css = sheet("app.css");
  const root = blocks(css, ":root").find((b) => value(b, "--l-font-body")) ?? "";
  for (const t of ["--l-font-body", "--l-font-display"]) {
    const stack = value(root, t) ?? "";
    assert.match(stack, /^-apple-system, BlinkMacSystemFont, "Inter Variable"/, `${t} does not start with the system face and fall back to Inter`);
    assert.ok(stack.indexOf('"Inter Variable"') < stack.indexOf("system-ui"), `${t} would take the system-ui face where there is no SF before the Inter the app ships`);
  }
  assert.match(value(root, "--l-font-mono") ?? "", /^ui-monospace, "SF Mono", "SFMono-Regular", "Geist Mono", /, "code is not the system mono with Geist Mono after it");
  // Inter's own stylistic sets are off, and body text carries no tracking tuned for Inter.
  assert.doesNotMatch(value(root, "--lc-features") ?? "", /cv11|ss03/);
  assert.equal(value(root, "--l-track-body"), "0em");
  assert.ok(blocks(css, "body").some((b) => value(b, "-webkit-font-smoothing") === "antialiased"), "the page is not smoothed alike in both looks");
  // Only fonts the app ships, from its own files: nothing is fetched (the fonts test above checks every sheet for URLs).
  assert.doesNotMatch(css, /@font-face/, "app.css brings a face of its own");
});

test("On Windows the interface is set in Segoe UI Variable and code in Cascadia Mono, ClearType's hinted faces, and every system smooths text from the page's root", () => {
  const css = sheet("app.css");
  const win = blocks(css, 'html[data-native="win32"]').find((b) => value(b, "--l-font-body")) ?? "";
  assert.match(value(win, "--l-font-body") ?? "", /^"Segoe UI Variable Text", "Segoe UI", "Inter Variable"/, "Windows draws the unhinted Inter the app ships before its own face");
  assert.match(value(win, "--l-font-display") ?? "", /^"Segoe UI Variable Display", /);
  assert.match(value(win, "--l-font-mono") ?? "", /^"Cascadia Mono", /);
  const html = blocks(css, "html").find((b) => value(b, "-webkit-font-smoothing")) ?? "";
  assert.equal(value(html, "-webkit-font-smoothing"), "antialiased");
  assert.equal(value(html, "font-kerning"), "normal");
});

test("Interface text holds to three weights, 400, 500 and 600, in the app's own sheets; Liner's in-between weights are brought to them", () => {
  for (const f of appSheets()) {
    const css = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const odd = [...css.matchAll(/font-weight:\s*(\d+)|font:\s*(\d{3}) /g)].map((m) => Number(m[1] ?? m[2])).filter((w) => ![400, 500, 600].includes(w));
    assert.deepEqual(odd, [], `${f.pathname} sets a weight off the three`);
  }
  const css = sheet("app.css");
  assert.ok(has(css, ".l-scope .l-seg .l-seg__text", "font-weight", "400") && has(css, ".l-scope .l-seg .l-seg__text-on", "font-weight", "500"), "the segmented control keeps Liner's 450 and 560");
});

test("The light look is two planes: the sidebar a near-white one to four points of lightness under the sheet, cards and menus white, and the words that must read still at 4.5:1", () => {
  const css = sheet("app.css");
  const light = blocks(css, '[data-theme="light"]').find((b) => value(b, "--l-bg")) ?? "";
  const ground = value(light, "--l-bg")!, sheetHex = value(light, "--l-surface")!;
  const gap = Math.abs(lightness(sheetHex) - lightness(ground));
  // Two was the least until the owner asked for a whiter sidebar, #fafafa beside a full white (2027-01-02); the sheet's ring draws the edge.
  assert.ok(gap >= 1 && gap <= 4, `the sidebar and the sheet are ${gap.toFixed(2)} points apart: under one they are one tone (#fafafa and #fcfcfc), over four two blocks (#f0f0f1 and #fff)`);
  assert.equal(value(light, "--l-raised"), "#ffffff");
  const surfaces = blocks(css, ":root").find((b) => value(b, "--lc-well")) ?? "";
  for (const t of ["--lc-well", "--lc-card", "--lc-float"]) assert.equal(value(surfaces, t), "var(--l-raised)", `${t} is not white on the light sheet`);
  // The fourth ink is for small words: it keeps 4.5:1 on the sidebar's ground and on the sheet.
  const ink4 = value(blocks(css, ":root").find((b) => value(b, "--l-ink-4")) ?? "", "--l-ink-4")!;
  for (const g of [ground, sheetHex, "#ffffff"]) assert.ok(contrast(ink4, g) >= 4.5, `the fourth ink is ${contrast(ink4, g).toFixed(2)}:1 on ${g}`);
  assert.ok(contrast(value(light, "--l-ink-3")!, ground) >= 4.5, "the third ink does not read on the sidebar");
  // The answers are at 90% of the ink.
  assert.equal(value(surfaces, "--lc-ink-chat"), "color-mix(in oklab, var(--l-ink) 90%, transparent)");
  assert.ok(blocks(css, ".lc-thread .l-md.lc-md").some((b) => value(b, "color") === "var(--lc-ink-chat)"), "the answers are in the full ink");
});
