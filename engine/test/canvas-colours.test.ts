/*
  The canvases (Settings › Appearance, the owner, 2026-12-23): four colours for the left tab, the sheet and its boxes in each look.
  The names and the pictures' colours come from canvas.ts and the page's from app.css, whose tokens are worked out here as the
  browser does for the page's root: var(), color-mix() and oklch() resolved. The first paint's script (ui/index.html) is run.
  Run with `node --test engine/test/canvas-colours.test.ts`.
*/
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { CANVASES, canvasFor, canvasOf, keptCanvas, setCanvas, type CanvasId, type LookSide } from "../../ui/src/app/canvas.ts";
import { TINT_C, TINT_HUES, TINT_L } from "../../ui/src/app/project-tint.ts";
import { findPlaces } from "../../ui/src/app/settings/places.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const bare = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
const css = bare("app.css");
const foundation = readFileSync(new URL("../../ui/src/liner/foundation.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const look = src("look.ts");
const SIDES: LookSide[] = ["dark", "light"];
const ALL = SIDES.flatMap((side) => CANVASES[side].map((c) => ({ side, c, say: `${side} ${c.name}` })));

/* ---------- The page's tokens, for one look and canvas ---------- */

type Rgba = [number, number, number, number];
const blocksOf = (sheet: string) => [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selectors: m[1].split(/,(?![^(]*\))/).map((s) => s.trim()), body: m[2] }));
const BLOCKS = [...blocksOf(foundation), ...blocksOf(css)];
const declared = (body: string) => [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()] as const);
/** The root's tokens: the shared blocks and the look's in file order, then the canvas's, whose selectors are stronger. */
function tokens(side: LookSide, id: CanvasId): Map<string, string> {
  const plain = [":root", "[data-theme]", '[data-accent="blue"]', `[data-theme="${side}"]`, `:root[data-theme="${side}"]`];
  const mine = [`html[data-canvas="${id}"][data-theme="${side}"]`, ...(id === "black" || id === "all" ? [`html:is([data-canvas="black"], [data-canvas="all"])[data-theme="${side}"]`] : [])];
  const out = new Map<string, string>();
  for (const set of [plain, mine]) for (const b of BLOCKS) if (b.selectors.some((s) => set.includes(s))) for (const [k, v] of declared(b.body)) out.set(k, v);
  return out;
}
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gamma = (c: number) => Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
const toLab = ([r, g, b]: Rgba) => {
  const [R, G, B] = [r, g, b].map(linear);
  const [l, m, s] = [0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B, 0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B, 0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B].map(Math.cbrt);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const fromLab = ([L, a, b]: number[]): Rgba => {
  const [l, m, s] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
  return [gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s), 1];
};
const parts = (s: string) => {
  const out = [""];
  let deep = 0;
  for (const c of s) {
    deep += c === "(" ? 1 : c === ")" ? -1 : 0;
    if (c === "," && !deep) out.push("");
    else out[out.length - 1] += c;
  }
  return out.map((x) => x.trim());
};
/** A colour as the root has it. */
function colour(text: string, t: Map<string, string>): Rgba {
  const v = text.trim();
  const fn = /^([\w-]+)\(([\s\S]*)\)$/.exec(v);
  if (fn?.[1] === "var") {
    const set = t.get(parts(fn[2])[0]);
    assert.ok(set, `${v} isn't set on the page`);
    return colour(set, t);
  }
  if (fn?.[1] === "color-mix") {
    const [, a, b] = parts(fn[2]);
    const [, first, share] = /^([\s\S]+) ((?:[\d.]+%)|var\(--[\w-]+\))$/.exec(a)!;
    const p = parseFloat(plainOf(share, t)) / 100;
    const x = colour(first, t);
    if (b === "transparent") return [x[0], x[1], x[2], x[3] * p];
    const [m, n] = [toLab(x), toLab(colour(b, t))];
    return fromLab(m.map((q, i) => q * p + n[i] * (1 - p)));
  }
  if (fn?.[1] === "oklch") {
    const [L, C, h] = fn[2].split(/[\s/]+/).map(Number);
    return fromLab([L, C * Math.cos((h * Math.PI) / 180), C * Math.sin((h * Math.PI) / 180)]);
  }
  if (fn?.[1] === "rgba") {
    const [r, g, b, a] = fn[2].split(",").map(Number);
    return [r / 255, g / 255, b / 255, a];
  }
  assert.match(v, /^#[0-9a-f]{6}$/i, `a colour this test can't read: ${v}`);
  return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16) / 255).concat(1) as Rgba;
}
/** A token that isn't a colour, through any var(). */
const plainOf = (v: string, t: Map<string, string>): string => (v.startsWith("var(") ? plainOf(t.get(v.slice(4, -1))!, t) : v);
const over = (top: Rgba, under: Rgba): Rgba => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as Rgba;
const hex = (c: Rgba) => `#${c.slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
const lum = (c: Rgba) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
const contrast = (a: Rgba, b: Rgba) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const PLANES = [["the tab", "--lc-ground"], ["the sheet", "--lc-paper"], ["a card", "--lc-card"], ["a menu", "--lc-float"]] as const;
const read = (side: LookSide, id: CanvasId) => {
  const t = tokens(side, id);
  const of = (name: string) => colour(`var(${name})`, t);
  const row = (share: string) => colour(`color-mix(in oklab, var(--l-ink) var(${share}), var(--lc-ground))`, t);
  return { t, of, row, planes: PLANES.map(([say, name]) => [say, of(name)] as const) };
};

/* ---------- The pictures and the page ---------- */

test("Each look offers four canvases, the first of them the app as it was, and a picture's colours are the page's own", () => {
  assert.deepEqual(CANVASES.dark.map((c) => c.name), ["Dark grey", "Black canvas", "All black", "Midnight"]);
  assert.deepEqual(CANVASES.light.map((c) => c.name), ["Light grey", "White tab", "All white", "Warm"]);
  for (const side of SIDES) assert.equal(CANVASES[side][0].id, "grey");
  for (const { side, c, say } of ALL) {
    const { of } = read(side, c.id);
    // Dark grey's card is a share of the ink, which lands within a step of the picture's.
    const near = (a: string, b: string) => [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 1);
    assert.equal(hex(of("--lc-ground")), c.tab, `${say}: the tab`);
    assert.equal(hex(of("--lc-paper")), c.sheet, `${say}: the sheet`);
    assert.ok(near(hex(of("--lc-card")), c.card), `${say}: a card is ${hex(of("--lc-card"))}, the picture's ${c.card}`);
  }
  assert.match(css, /html\[data-canvas="black"\]\[data-theme="dark"\] \{/);
  assert.doesNotMatch(css, /data-canvas="grey"/, "the first canvas sets something of its own");
  assert.doesNotMatch(css, /(?<!html)(?<!html:is\()(?<!, )\[data-canvas=/, "a canvas is set on something other than the page's root");
});

/* ---------- Reading on them ---------- */

test("Every ink that carries words is 4.5:1 or more on the tab, the sheet, a card and a menu of every canvas", () => {
  for (const { side, c, say } of ALL) {
    const { of, planes } = read(side, c.id);
    for (const ink of ["--l-ink", "--l-ink-2", "--l-ink-3", "--l-ink-4"]) for (const [on, plane] of planes) assert.ok(contrast(of(ink), plane) >= 4.5, `${say}: ${ink} is ${contrast(of(ink), plane).toFixed(2)}:1 on ${on}`);
  }
});

test("The words are no harsher than they were on any canvas: the ink is 11 to 12.7:1 on the sheet", () => {
  for (const { side, c, say } of ALL) {
    const { of } = read(side, c.id);
    const n = contrast(of("--l-ink"), of("--lc-paper"));
    assert.ok(n >= 11 && n <= 12.7, `${say}: the ink is ${n.toFixed(2)}:1 on the sheet`);
  }
});

test("The state words, the blue, the accent's words and a project's name are 4.5:1 or more on every canvas", () => {
  // A project's name takes its tile's hue at a lightness of each look's (app.css, .lc-sb-fd-n).
  const light = css.match(/\n:is\(\.lc-sb-fd-b, [^)]*\)\[data-tint\] > :is\(\.lc-sb-fd-n, [^)]*\) \{\s*color: oklch\(from var\(--lc-tile\) ([\d.]+) c h\);/)!;
  const dark = css.match(/\[data-theme="dark"\] :is\(\.lc-sb-fd-b, [^)]*\)\[data-tint\] > :is\(\.lc-sb-fd-n, [^)]*\) \{\s*color: oklch\(from var\(--lc-tile\) ([\d.]+) ([\d.]+) h\);/)!;
  assert.ok(TINT_L > 0);
  for (const { side, c, say } of ALL) {
    const { t, of, planes } = read(side, c.id);
    const words = ["--l-ok-text", "--l-warn-text", "--l-danger-text", "--lc-blue", "--lc-merged", "--l-accent-text"].map((n) => [n, of(n)] as const);
    const names = TINT_HUES.map((h) => [`a project's name of hue ${h}`, colour(side === "light" ? `oklch(${light[1]} ${TINT_C} ${h})` : `oklch(${dark[1]} ${dark[2]} ${h})`, t)] as const);
    for (const [name, ink] of [...words, ...names]) for (const [on, plane] of planes) assert.ok(contrast(ink, plane) >= 4.5, `${say}: ${name} is ${contrast(ink, plane).toFixed(2)}:1 on ${on}`);
  }
});

test("A menu's icons are 3:1 or more on it, and the second line of a sidebar row 4.5:1 on the open row and the one under the pointer", () => {
  for (const { side, c, say } of ALL) {
    const { of, row } = read(side, c.id);
    for (const icon of ["--lc-icon", "--lc-icon-faint"]) assert.ok(contrast(of(icon), of("--lc-float")) >= 3, `${say}: ${icon} is ${contrast(of(icon), of("--lc-float")).toFixed(2)}:1`);
    for (const [name, plate] of [["open", row("--lc-plate-on-ground")], ["hovered", over(of("--l-wash"), of("--lc-ground"))]] as const) assert.ok(contrast(of("--l-ink-2"), plate) >= 4.5, `${say}: ${contrast(of("--l-ink-2"), plate).toFixed(2)}:1 on the ${name} row`);
  }
});

/* ---------- What stands on what still shows ---------- */

test("A switch that is off is a track and not only a knob: in the dark 3:1 or more on a card and in a menu of every canvas, and its knob on it too", () => {
  for (const c of CANVASES.dark) {
    const { of } = read("dark", c.id);
    for (const plane of ["--lc-card", "--lc-float"]) assert.ok(contrast(of("--lc-sw-off"), of(plane)) >= 3, `${c.name}: the track is ${contrast(of("--lc-sw-off"), of(plane)).toFixed(2)}:1 on ${plane}`);
    assert.ok(contrast([1, 1, 1, 1], of("--lc-sw-off")) >= 3, `${c.name}: the white knob goes under in its track`);
  }
  // Settings, a dialog and a menu draw it with the one colour, at rest and pointed at, and none has a grey of its own.
  const track = (sel: string) => new RegExp(`${sel.replace(/[.[\]():]/g, "\\$&")} \\{[^}]*?background: ([^;]+);`).exec(css)?.[1];
  assert.equal(track(".l-scope .l-switch[data-size]"), "var(--lc-sw-off)");
  assert.equal(track(".lc-row-sw"), "var(--lc-sw-off)");
  assert.equal(track(".l-scope .l-switch:not([data-on]):not(:disabled):hover"), "color-mix(in oklab, var(--l-ink) 10%, var(--lc-sw-off))");
  for (const file of ["settings.css", "bots/apps/apps.css", "bots/settings/settings.css"]) for (const [, sel, body] of bare(file).matchAll(/([^{}]*\.l-switch(?!-)[^{}]*)\{([^{}]*)\}/g)) if (!/\[data-on\]/.test(sel.replace(/:not\([^)]*\)/g, ""))) assert.doesNotMatch(body, /background/, `${file}: ${sel.trim()}`);
});

test("In the dark every step over the sheet is as far from a card as in Dark grey, on pure black too", () => {
  const today = read("dark", "grey");
  for (const c of CANVASES.dark.slice(1)) {
    const now = read("dark", c.id);
    assert.ok(contrast(now.of("--lc-card"), now.of("--lc-paper")) >= 1.1, `${c.name}: a card goes under in the sheet`);
    for (const step of ["--lc-bubble", "--lc-float", "--lc-plate", "--lc-g4"]) {
      const [a, b] = [now, today].map((x) => contrast(x.of(step), x.of("--lc-card")));
      assert.ok(Math.abs(a - b) <= 0.02, `${c.name}: ${step} is ${a.toFixed(3)}:1 over a card, ${b.toFixed(3)} in Dark grey`);
      assert.ok(lum(now.of(step)) > lum(now.of("--lc-card")), `${c.name}: ${step} is under the card`);
    }
    assert.equal(hex(now.of("--lc-well")), hex(now.of("--lc-card")), `${c.name}: the message box isn't a card`);
    for (const wash of ["--l-wash", "--l-wash-2", "--l-line", "--l-line-2"]) {
      const [a, b] = [now, today].map((x) => contrast(over(x.of(wash), x.of("--lc-paper")), x.of("--lc-paper")));
      assert.ok(a >= b - 0.05, `${c.name}: ${wash} is ${a.toFixed(3)}:1 on the sheet, ${b.toFixed(3)} in Dark grey`);
    }
    for (const line of ["--lc-add", "--lc-del"]) {
      const [a, b] = [now, today].map((x) => contrast(over(x.of(line), x.of("--lc-paper")), x.of("--lc-paper")));
      assert.ok(a >= b - 0.03, `${c.name}: a diff's ${line} is ${a.toFixed(3)}:1 on the sheet, ${b.toFixed(3)} in Dark grey`);
    }
  }
});

test("The sidebar's open row shows on the tab of every canvas, and stands apart from the row under the pointer", () => {
  // On Black canvas the tab is a step over the sheet and keeps its own washes (.lc-side).
  const side = new Map(declared(blocksOf(css).find((b) => b.selectors.includes('html[data-canvas="black"][data-theme="dark"] .lc-side'))!.body));
  for (const { side: look, c, say } of ALL) {
    const { t, of, row } = read(look, c.id);
    const wash = c.id === "black" ? colour(side.get("--l-wash")!, t) : of("--l-wash");
    const [open, hover] = [row("--lc-plate-on-ground"), over(wash, of("--lc-ground"))];
    assert.ok(contrast(open, of("--lc-ground")) >= 1.12, `${say}: the open row is ${contrast(open, of("--lc-ground")).toFixed(3)}:1`);
    assert.ok(contrast(hover, of("--lc-ground")) >= 1.05, `${say}: a hovered row is ${contrast(hover, of("--lc-ground")).toFixed(3)}:1`);
    assert.ok(contrast(open, hover) >= 1.05, `${say}: open and hovered are ${contrast(open, hover).toFixed(3)}:1 apart`);
    // Over the page the list stands on a menu's colour, where the same row is a plate of its own share.
    const pop = colour("color-mix(in oklab, var(--l-ink) var(--lc-plate-on-float), var(--lc-float))", t);
    const n = contrast(pop, of("--lc-float"));
    assert.ok(n >= 1.12 && n <= 1.4, `${say}: the open row of a list over the page is ${n.toFixed(3)}:1`);
  }
  assert.match(css, /\.lc-list\[data-as="pop"\] > \.lc-sb \{\s*--lc-plate: color-mix\(in oklab, var\(--l-ink\) var\(--lc-plate-on-float\), var\(--lc-float\)\);/);
});

/* ---------- What a look keeps ---------- */

test("A look keeps only the canvases that were chosen, a pick for each side, and a word it doesn't know reads as the first", () => {
  assert.equal(canvasOf({}, "dark").id, "grey");
  assert.equal(canvasOf({ canvas: { dark: "black" } }, "dark").id, "black");
  assert.equal(canvasOf({ canvas: { dark: "black" } }, "light").id, "grey");
  for (const odd of [{ dark: "plaid" }, { dark: "warm" }, "black", null, 7]) assert.equal(canvasOf({ canvas: odd } as never, "dark").id, "grey", JSON.stringify(odd));
  assert.deepEqual(setCanvas({}, "dark", "black"), { dark: "black" });
  assert.deepEqual(setCanvas({ canvas: { dark: "black" } }, "light", "warm"), { dark: "black", light: "warm" });
  assert.deepEqual(setCanvas({ canvas: { dark: "black", light: "warm" } }, "dark", "grey"), { light: "warm" });
  assert.equal(setCanvas({ canvas: { dark: "black" } }, "dark", "grey"), undefined);
  assert.deepEqual(keptCanvas({ canvas: { dark: "plaid", light: "tab" } } as never), { light: "tab" });
  assert.equal(keptCanvas({ canvas: "black" } as never), undefined);
  assert.equal(canvasFor("dark"), "For the dark look. Light keeps its own.");
  assert.equal(canvasFor("light"), "For the light look. Dark keeps its own.");
  assert.match(look, /look\.canvas = keptCanvas\(look\);/, "a saved look isn't cleaned as it is read");
});

/** The script ui/index.html runs before the first paint, on a page of its own: what it leaves on <html>. */
function firstPaint(saved: unknown, o: { system?: LookSide; themes?: string; set?: Record<string, string> } = {}) {
  const html = readFileSync(new URL("../../ui/index.html", import.meta.url), "utf8");
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
  const dataset: Record<string, string> = {};
  const attrs: Record<string, string> = {};
  const window: Record<string, unknown> = {};
  window.parent = window.top = window;
  runInNewContext(script, {
    window,
    location: { search: "", href: "http://localhost/", host: "localhost" },
    localStorage: { getItem: (k: string) => (k === "liner-code:look" ? JSON.stringify(saved) : k === "liner-code:themes" ? (o.themes ?? null) : null) },
    matchMedia: (q: string) => ({ matches: q.includes("prefers-color-scheme: dark") && o.system === "dark" }),
    document: { documentElement: { dataset, style: { setProperty: (k: string, v: string) => void (o.set && (o.set[k] = v)) }, setAttribute: (k: string, v: string) => (attrs[k] = v), toggleAttribute() {} } },
  });
  return dataset;
}

test("The first paint wears the canvas the look has, by the same rule as the app: none for the first one, an unknown word or a theme of your own", () => {
  for (const { side, c, say } of ALL) {
    const now = firstPaint({ theme: side, canvas: { [side]: c.id } });
    assert.equal(now.theme, side);
    assert.equal(now.canvas, c.id === "grey" ? undefined : c.id, say);
    // The other look's pick is not this one's, and System takes the side the system is on.
    assert.equal(firstPaint({ theme: side === "dark" ? "light" : "dark", canvas: { [side]: c.id } }).canvas, undefined, `${say} shows in the other look`);
    assert.equal(firstPaint({ theme: "system", canvas: { [side]: c.id } }, { system: side }).canvas, c.id === "grey" ? undefined : c.id);
  }
  assert.equal(firstPaint({}).canvas, undefined);
  for (const odd of [{ dark: "plaid" }, { dark: "warm" }, "black", null]) assert.equal(firstPaint({ theme: "dark", canvas: odd }).canvas, undefined, JSON.stringify(odd));
  const themes = JSON.stringify([{ id: "mine", colors: {} }]);
  assert.equal(firstPaint({ theme: "dark", custom: "mine", canvas: { dark: "black" } }, { themes }).canvas, undefined, "a canvas stands over a theme of your own");
  assert.equal(firstPaint({ theme: "dark", custom: "gone", canvas: { dark: "black" } }, { themes }).canvas, "black", "a theme that was deleted still holds the canvas off");
  // What can't be read costs the canvas alone, not the accent or how much moves.
  const torn = firstPaint({ theme: "dark", accent: "rose", motion: "full", custom: "mine", canvas: { dark: "black" } }, { themes: "{" });
  assert.deepEqual([torn.accent, torn.motion], ["rose", "full"]);
});

test("The first paint is in your own theme's colours, on the side the theme is drawn for, whatever Mode says", () => {
  const colors = { bg: "#101820", surface: "#18222c", ink: "#e0e6ec", accent: "#2f7ae5" };
  const themes = JSON.stringify([{ id: "other", base: "light", colors: { bg: "#ffffff" } }, { id: "mine", base: "dark", colors }]);
  const paint = (saved: object, system: LookSide = "light") => { const set: Record<string, string> = {}; return { theme: firstPaint({ accent: "blue", ...saved }, { system, themes, set }).theme, set }; };
  for (const theme of ["light", "system", "dark"]) assert.deepEqual(paint({ theme, custom: "mine" }), { theme: "dark", set: { "--l-bg": "#101820", "--l-surface": "#18222c", "--l-ink": "#e0e6ec" } }, `Mode ${theme} opens in Liner's own colours first`);
  assert.deepEqual(paint({ theme: "dark", custom: "other" }), { theme: "light", set: { "--l-bg": "#ffffff" } });
  // One that was deleted leaves nothing, and what the app takes off when another look comes is all of these.
  assert.deepEqual(paint({ theme: "light", custom: "gone" }), { theme: "light", set: {} });
  const all = src("themes.ts");
  for (const k of ["--l-bg", "--l-surface", "--l-ink"]) assert.ok(all.includes(`"${k}"`), `${k} stays on the page after the theme goes`);
});

test("The app puts the canvas on the page's root and takes it off for the first one and for a theme of your own, in one frame, before the inks are read", () => {
  const apply = look.slice(look.indexOf("export function applyLook("), look.indexOf("/** The look as it is now"));
  assert.match(apply, /const canvas = canvasOf\(l, sideOf\(l\)\)\.id;/);
  assert.match(apply, /if \(own \|\| canvas === "grey"\) delete h\.dataset\.canvas;\s*else h\.dataset\.canvas = canvas;/);
  assert.match(apply, /const colours = \[dark, l\.custom, canvas, /, "a new canvas crosses the window in a hundred fades");
  assert.ok(apply.indexOf("h.dataset.canvas") < apply.indexOf("applyContrast(h, l);"), "Text contrast mixes the inks of the canvas before");
});

test("Text contrast mixes each ink once, the fourth too where it is the third by name", () => {
  // applyContrast lifted out with its types off, on a page whose fourth ink reads the third as it stands.
  const code = look.match(/function applyContrast\(h: HTMLElement, l: Look\) (\{[\s\S]*?\n\})/)![1];
  const set: Record<string, string> = { "--l-surface": "#000000", "--l-ink": "#c2c2c6", "--l-ink-2": "#9e9ea3", "--l-ink-3": "#88888d" };
  const h = { dataset: { theme: "dark" }, style: { setProperty: (k: string, v: string) => void (set[k] = v) } };
  const css = { getPropertyValue: (k: string) => set[k] ?? (k === "--l-ink-4" ? set["--l-ink-3"] : "") };
  new Function("h", "l", "contrastOf", "getComputedStyle", "TEXT_INKS", "inkAt", code)(h, {}, () => 80, () => css, ["--l-ink", "--l-ink-2", "--l-ink-3", "--l-ink-4"], (ink: string) => `mixed(${ink})`);
  assert.equal(set["--l-ink-3"], "mixed(#88888d)");
  assert.equal(set["--l-ink-4"], "mixed(#88888d)", "the fourth ink was mixed from the third's mix");
});

test("Everything that reads the page's colours in script hears of a new canvas", () => {
  assert.match(src("Page.tsx"), /export const THEME_ATTRS = \[[^\]]*"data-canvas"/, "pages and add-ons keep the last canvas's colours");
  assert.match(src("Terminal.tsx"), /attributeFilter: \[[^\]]*"data-canvas"/, "a terminal keeps the last canvas's ink");
  assert.match(src("Dots.tsx"), /JSON\.stringify\(\[next, paper, paperRgb, font/, "your dots keep the last canvas's paper");
  assert.match(src("Dots.tsx"), /look\.canvas, look\.custom/);
});

/* ---------- The picker and Settings ---------- */

test("The canvases are four radios with one stop for Tab, the arrows move the pick, and a theme of your own leaves none picked", () => {
  const pick = src("CanvasPick.tsx");
  assert.match(pick, /role="radiogroup" aria-label="Canvas" onKeyDown=\{arrows\}/);
  assert.match(pick, /role="radio" aria-checked=\{i === at\} tabIndex=\{i === Math\.max\(0, at\) \? 0 : -1\}/);
  assert.match(pick, /const at = own \? -1 : /);
  assert.match(pick, /tiles\.current\[next\]\?\.focus\(\);/);
  // The ring keeps its gap in whatever the pictures sit on, and no colour of a picture is written twice.
  assert.match(bare("canvas-pick.css"), /\.lc-cvp-t\[aria-checked="true"\] > \.lc-cvp-pic \{\s*outline: 2px solid var\(--l-accent\);\s*outline-offset: 2px;/);
  assert.doesNotMatch(bare("canvas-pick.css"), /#[0-9a-f]{3,6}\b/i);
});

test("Settings has Canvas beside Look for the look showing, none of them picked while a theme of your own is on, found by its words and cleared by Restore defaults", () => {
  const page = src("settings/Appearance.tsx");
  const [mode, canvas, contrastRow] = ["<PictureName>Look</PictureName>", "<PictureName>Canvas</PictureName>", '<SliderRow title="Text contrast"'].map((x) => page.indexOf(x));
  assert.ok(mode > 0 && mode < canvas && canvas < contrastRow, "Canvas isn't beside Look");
  assert.match(page, /\{CANVASES\[side\]\.map\(\(c\) => \(\s*<PictureTile key=\{c\.id\} label=\{c\.name\} on=\{!own && canvasOf\(look, side\)\.id === c\.id\} onPick=\{\(\) => set\(\{ canvas: setCanvas\(look, side, c\.id\), custom: undefined \}\)\}/);
  // The side is the one Look gives, not a theme's base: a pick goes back to Liner's own colours, and has to be the ones it lands in.
  assert.match(page, /const side = sideOf\(look\);/);
  // Each window is drawn in its canvas's own colours, so no colour of one is written twice.
  assert.match(page, /style=\{\{ background: c\.tab, color: c\.line \}\}/);
  for (const w of ["canvas", "black", "white", "background", "sidebar", "color", "colour"]) assert.ok(findPlaces(w).some((p) => p.id === "appearance"), `Settings' search doesn't find Canvas by "${w}"`);
  // The setup offers the same colours without loading the Settings page.
  assert.ok(existsSync(new URL("../../ui/src/app/look-choices.ts", import.meta.url)));
  assert.match(page, /import \{ ACCENTS, ACTIONS \} from "\.\.\/look-choices";/);
});

test("The shell is told the ground of a solid window too, after which side it is on, so the next launch opens in it", () => {
  const apply = look.slice(look.indexOf("export function applyLook("), look.indexOf("/** The look as it is now"));
  const line = apply.split("\n").find((l) => l.includes("bridge.setMaterial("))!;
  const told = (desk: boolean) => {
    let said: unknown[] = [];
    new Function("bridge", "desk", "l", "h", "getComputedStyle", "deskGround", line)({ setMaterial: (...a: unknown[]) => (said = a) }, desk, {}, {}, () => ({ getPropertyValue: (k: string) => (k === "--lc-ground" ? " #000000" : "") }), () => "a tint");
    return said;
  };
  assert.deepEqual(told(false), ["solid", "#000000"], "a window set to Dark on a light Mac opens white");
  assert.deepEqual(told(true), ["clear", "a tint"]);
  assert.ok(apply.indexOf("bridge.setAppearance(") < apply.indexOf(line) && apply.indexOf("bridge.setAppearance(") > 0, "the ground is kept with the side the window had before");
});
