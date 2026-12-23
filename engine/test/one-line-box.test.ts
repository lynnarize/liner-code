/*
  The redesign's first step (2026-12-22): two planes with the small greys still readable on them, one pair of row heights,
  and the message box as one line until your words need more. The rule for the box runs from composer-rules.ts; the rest is
  read as text. Run with `node --test engine/test/one-line-box.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CHECK_THEME } from "../src/panels.ts";
import { BOX_MIN, boxTall, boxTurn } from "../../ui/src/app/composer-rules.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const css = src("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
const composer = src("Composer.tsx");
/** Every block whose selector list holds exactly `selector`, in file order. */
const blocks = (selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim().replace(/\s+/g, " ");
/** The last value `selector` gives `property`, which is the one that stands. */
const last = (selector: string, property: string) => blocks(selector).map((b) => value(b, property)).filter(Boolean).at(-1);

/* ---------- Colours: contrast, and a colour mixed in oklab as the sheet mixes them ---------- */

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const lum = (h: string) => rgb(h).map(linear).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const lab = (h: string) => {
  const [r, g, b] = rgb(h).map(linear);
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const mix = (a: string, b: string, p: number) => {
  const [x, y] = [lab(a), lab(b)];
  const [L, A, B] = x.map((v, i) => v * p + y[i] * (1 - p));
  const [l, m, s] = [L + 0.3963377774 * A + 0.2158037573 * B, L - 0.1055613458 * A - 0.0638541728 * B, L - 0.0894841775 * A - 1.291485548 * B].map((v) => v ** 3);
  const out = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return "#" + out.map((c) => Math.round(Math.min(1, Math.max(0, gamma(c))) * 255).toString(16).padStart(2, "0")).join("");
};
const look = (theme: "light" | "dark") => {
  const b = theme === "light" ? [...blocks(":root"), ...blocks('[data-theme="light"]')] : [...blocks(":root"), ...blocks('[data-theme="dark"]')];
  const get = (name: string) => b.map((x) => value(x, name)).filter(Boolean).at(-1)!;
  // A share of the ink over the sheet, as the dark look's cards and menus are written.
  const share = (name: string) => Number(/^color-mix\(in oklab, var\(--l-ink\) ([\d.]+)%, var\(--lc-paper\)\)$/.exec(get(name))?.[1]) / 100;
  return { get, share, ground: get("--l-bg"), sheet: get("--l-surface"), ink: get("--l-ink") };
};
/** How far a colour's channels are from another's, the largest of the three. */
const off = (a: string, b: string) => Math.max(...rgb(a).map((v, i) => Math.abs(v - rgb(b)[i]) * 255));

test("The app is two planes in both looks, with cards one step over the sheet and menus one over a card", () => {
  const light = look("light"), dark = look("dark");
  assert.deepEqual([light.ground, light.sheet], ["#f3f3f4", "#fdfdfd"]);
  assert.deepEqual([dark.ground, dark.sheet], ["#111113", "#1a1a1d"]);
  assert.equal(value(blocks(":root").find((b) => value(b, "--lc-card")) ?? "", "--lc-card"), "var(--l-raised)", "a light card isn't white");
  const card = mix(dark.ink, dark.sheet, dark.share("--lc-card")), float = mix(dark.ink, dark.sheet, dark.share("--lc-float"));
  assert.ok(off(card, "#232327") <= 2, `a dark card is ${card}, not the board's #232327`);
  assert.ok(lum(dark.ground) < lum(dark.sheet) && lum(dark.sheet) < lum(card) && lum(card) < lum(float), "the dark planes don't go up step by step");
});

test("The small greys keep 4.5:1 on the ground, the sheet, a card and a menu in both looks", () => {
  for (const theme of ["light", "dark"] as const) {
    const l = look(theme);
    const over = theme === "light" ? ["#ffffff"] : [mix(l.ink, l.sheet, l.share("--lc-card")), mix(l.ink, l.sheet, l.share("--lc-float"))];
    for (const ink of ["--l-ink-3", "--l-ink-4"]) for (const g of [l.ground, l.sheet, ...over]) assert.ok(contrast(l.get(ink), g) >= 4.5, `${theme} ${ink} is ${contrast(l.get(ink), g).toFixed(2)}:1 on ${g}`);
  }
});

test("The colours the engine draws with itself are the app's: the light theme an add-on is checked in, and the sign-in page in both looks", () => {
  // Page.tsx says which of the app's tokens each of a frame's variables is.
  const light = look("light"), dark = look("dark");
  const pairs = [...src("Page.tsx").matchAll(/^  \["(--[\w-]+)", "(--[\w-]+)"\],$/gm)].map((m) => [m[1], m[2]] as const);
  assert.deepEqual(pairs.map(([k]) => k), Object.keys(CHECK_THEME), "the check has other variables than a frame gets");
  for (const [k, token] of pairs.filter(([, t]) => /^--l-(bg|surface|wash|ink|line)/.test(t))) assert.equal(CHECK_THEME[k as keyof typeof CHECK_THEME], light.get(token), `${k} isn't the app's ${token}`);
  assert.equal(CHECK_THEME["--well"], light.get("--l-raised"));
  assert.equal(CHECK_THEME["--hair"], light.get("--l-line"));
  const plate = value(blocks(":root").find((b) => value(b, "--lc-card")) ?? "", "--lc-plate") ?? "";
  assert.equal(CHECK_THEME["--plate"], mix(light.ink, light.sheet, Number(/var\(--l-ink\) ([\d.]+)%/.exec(plate)?.[1]) / 100));
  const html = readFileSync(new URL("../src/mcp-oauth.ts", import.meta.url), "utf8");
  assert.ok(html.includes(`color:${light.ink};background:${light.ground}}`), "the sign-in page isn't in the app's light colours");
  assert.ok(html.includes(`body{color:${dark.ink};background:${dark.ground}}`), "the sign-in page isn't in the app's dark colours");
});

test("An open row in the sidebar is darker than the ground in the light look and lighter in the dark, so it shows on the grey", () => {
  const at = (theme: "light" | "dark") => Number(look(theme).get("--lc-plate-on-ground").replace("%", "")) / 100;
  assert.match(blocks(".lc-sb").map((b) => value(b, "--lc-plate")).join(" "), /color-mix\(in oklab, var\(--l-ink\) var\(--lc-plate-on-ground\), var\(--lc-ground\)\)/);
  const [l, d] = [look("light"), look("dark")];
  assert.equal(mix(l.ink, l.ground, at("light")), "#e3e3e4");
  assert.equal(mix(d.ink, d.ground, at("dark")), "#272729");
});

/** A wash (white or near-black at a share) laid over a solid colour. */
const under = (wash: string, base: string) => {
  const [r, g, b, a] = /rgba\(([^)]+)\)/.exec(wash)![1].split(",").map(Number);
  return "#" + rgb(base).map((v, i) => Math.round([r, g, b][i] * a + v * 255 * (1 - a)).toString(16).padStart(2, "0")).join("");
};

test("The second line of a sidebar row reads at 4.5:1 on the row's own fill, open and under the pointer, for sessions, bots and designs", () => {
  const token = (color: string | undefined) => /^var\((--l-ink-\d)\)$/.exec(color ?? "")?.[1] ?? "";
  const design = src("design/drawer.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const lines = {
    session: /\.lc-sb \.lc-sb-ln:is\(\[data-current\], :hover\) :is\(\.lc-sb-ln-s,[^{]*\{\s*color: ([^;]+);/.exec(css)?.[1] ?? last(".lc-sb-ln-s", "color"),
    bot: /\.lc-sb \.lc-sb-bot:is\(\[aria-current\], :hover\) \.lc-sb-bot-s:not\(\[data-tone\]\) \{\s*color: ([^;]+);/.exec(css)?.[1] ?? last(".lc-sb-bot-s", "color"),
    design: /\.ld-dr-row:is\(\[data-current\], :hover\) \.ld-dr-l2:not\(\[data-tone\]\) \{\s*color: ([^;]+);/.exec(design)?.[1] ?? "var(--l-ink-3)",
  };
  for (const theme of ["light", "dark"] as const) {
    const l = look(theme);
    const plate = mix(l.ink, l.ground, Number.parseFloat(l.get("--lc-plate-on-ground")) / 100), hover = under(l.get("--l-wash"), l.ground);
    for (const [row, color] of Object.entries(lines)) for (const g of [plate, hover]) assert.ok(contrast(l.get(token(color)), g) >= 4.5, `a ${row}'s second line is ${contrast(l.get(token(color)), g).toFixed(2)}:1 on ${g} in the ${theme} look`);
  }
});

test("The rail's button for the open list stands apart from the ground, and from one under the pointer", () => {
  // The top row's pills went with the rail (2026-12-22): the open place is a fill on the ground now, its icon filled in as well.
  const rail = src("rail.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const on = /\.lc-rail-b:is\(\[data-on\], \[data-open\]\) \{\s*background: color-mix\(in oklab, var\(--l-ink\) var\((--[a-z-]+)\), var\(--lc-ground\)\);/.exec(rail)![1];
  assert.match(rail, /\.lc-rail-b:not\(\[data-on\], \[data-open\]\):hover \{\s*background: var\(--l-wash\);/);
  for (const theme of ["light", "dark"] as const) {
    const l = look(theme);
    const c = mix(l.ink, l.ground, Number.parseFloat(l.get(on)) / 100), h = under(l.get("--l-wash"), l.ground);
    for (const [name, a, b, least] of [["open beside the ground", c, l.ground, 1.12], ["open beside hover", c, h, 1.05]] as const) assert.ok(contrast(a, b) >= least, `${theme}: ${name} is ${contrast(a, b).toFixed(2)}:1 (${a} on ${b})`);
  }
});

test("A card in Settings is the app's card in both looks", () => {
  const settings = src("settings.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.deepEqual([...settings.matchAll(/--lc-st-card:\s*([^;]+);/g)].map((m) => m[1]), ["var(--lc-card)"], "a look gives Settings' cards a fill of their own");
});

test("A list's row is 30 with one line and 46 with two, and marks and icon buttons stand in a 28 slot", () => {
  const root = blocks(":root").join("");
  assert.deepEqual(["--lc-row-1", "--lc-row-2", "--lc-slot"].map((t) => value(root, t)), ["30px", "46px", "28px"]);
});

/* ---------- When the box is one line ---------- */

const plain = { text: "Fix the tide", files: 0, editing: false, width: 700, words: 90, room: 400 };

test("The box is one line while it is empty and while your words fit beside its controls", () => {
  assert.equal(boxTall(false, { ...plain, text: "", words: 0 }), false);
  assert.equal(boxTall(false, plain), false);
});

test("The box goes tall when the words no longer fit, on a new line, with a file, for a queued message being edited, and under 480 wide", () => {
  assert.equal(boxTall(false, { ...plain, words: 401 }), true);
  assert.equal(boxTall(false, { ...plain, words: 398 }), true, "the words may touch the controls before the box grows");
  assert.equal(boxTall(false, { ...plain, text: "one\n" }), true);
  assert.equal(boxTall(false, { ...plain, text: "", files: 1 }), true);
  assert.equal(boxTall(false, { ...plain, editing: true }), true);
  assert.equal(BOX_MIN, 480);
  assert.equal(boxTall(false, { ...plain, text: "", width: 479 }), true);
  assert.equal(boxTall(false, { ...plain, text: "", width: 480 }), false);
  // A bot's box holds only the + and Send beside the words, so it is one line in a narrow window too.
  assert.equal(boxTall(false, { ...plain, text: "", width: 420, bot: true }), false);
  assert.equal(boxTall(false, { ...plain, text: "", width: 299, bot: true }), true);
});

test("Once tall the box stays tall while you type and delete, and is one line again only when it is empty", () => {
  let tall = false;
  // Typed past the edge, then deleted back to one letter: it turns once.
  for (const words of [390, 396, 410, 396, 200, 8]) tall = boxTall(tall, { ...plain, words });
  assert.equal(tall, true);
  assert.equal(boxTall(tall, { ...plain, text: "", words: 0 }), false);
});

test("A hidden box, which measures nothing, decides nothing from its width or its room", () => {
  assert.equal(boxTall(false, { ...plain, width: 0, room: 0, words: 9000 }), false);
  assert.equal(boxTall(true, { ...plain, width: 0, room: 0 }), true);
});

test("A suggested message too long for the line makes the empty box tall, so it can be read before it is taken, and a short one leaves it one line", () => {
  const empty = { ...plain, text: "", words: 0 };
  assert.equal(boxTall(false, { ...empty, hint: "Run the tests", words: 90 }), false);
  assert.equal(boxTall(false, { ...empty, hint: "Now add a test for the hour after the last high tide", words: 500 }), true);
  assert.equal(boxTall(false, { ...empty, hint: "one\ntwo", words: 20 }), true);
  // Gone, or one that fits in its place, the empty box is one line again; taken as your words, it stays tall.
  assert.equal(boxTall(true, empty), false);
  assert.equal(boxTall(true, { ...empty, hint: "Run the tests", words: 90 }), false);
  assert.equal(boxTall(true, { ...plain, text: "Now add a test" }), true);
  // The box's usual grey words are not a hint: the only thing handed in is the suggestion.
  assert.match(composer, /boxTall\(was, \{ text, hint: suggested, /);
  assert.match(composer, /wordsWide\(text \|\| suggested!, r\.font\)/, "a suggestion isn't measured as typed words are");
});

/* ---------- Its way between the two ---------- */

/** A box that keeps what is asked of it, with ways that say nothing when they are cancelled, as the page's own do until later. */
const fakeBox = (heights: number[]) => {
  const ways: { cancelled: boolean; onfinish: any; oncancel: any; cancel(): void }[] = [];
  return { dataset: {} as Record<string, string | undefined>, ways, get offsetHeight() { return heights.length > 1 ? heights.shift()! : heights[0]; }, animate: () => { const way = { cancelled: false, onfinish: null, oncancel: null, cancel() { way.cancelled = true; } }; ways.push(way); return way; } };
};

test("A box filled and emptied in the same moment is never left clipped: a turn cut short takes its mark with it", () => {
  const box = fakeBox([104, 52]);
  const turn = boxTurn();
  turn.start(box, 52, "ease");
  assert.ok("turning" in box.dataset && box.ways.length === 1, "the box doesn't turn");
  // Emptied before a frame was drawn: it is 52 again and was never seen taller, so there is no way back to take.
  turn.start(box, 52, "ease");
  assert.ok(box.ways[0].cancelled);
  assert.ok(!("turning" in box.dataset), "the box is clipped for good, and the / list over it with it");
});

test("The box's mark goes when its way ends, is stopped, or is cancelled by something else, and an old way's end never takes a new one's mark", () => {
  for (const end of [(b: ReturnType<typeof fakeBox>) => b.ways[0].onfinish(), (b: ReturnType<typeof fakeBox>) => b.ways[0].oncancel()]) {
    const box = fakeBox([104]);
    boxTurn().start(box, 52, "ease");
    end(box);
    assert.ok(!("turning" in box.dataset));
  }
  const box = fakeBox([104, 52]);
  const turn = boxTurn();
  turn.start(box, 52, "ease");
  turn.start(box, 80, "ease");
  box.ways[0].oncancel();
  assert.ok("turning" in box.dataset, "the first way's end cut the second one short");
  turn.stop();
  assert.ok(!("turning" in box.dataset) && box.ways[1].cancelled);
  // Composer stops it as it leaves the page and whenever the box turns with no way to take, and marks the box nowhere else.
  assert.match(composer, /useEffect\(\(\) => turn\.stop, \[turn\]\);/);
  assert.match(composer, /turn\.stop\(\);[^;]*if \(go\) fit\(false\);\s*const by = box\.offsetHeight - from;/);
  assert.match(composer, /if \(go\) turn\.start\(box, from, ARRIVE_EASE\);/);
  assert.doesNotMatch(composer, /dataset\.turning/);
});

/* ---------- How it is drawn ---------- */

test("The one-line box is 52 high with a 26 corner, 20 under rows docked in it, its + and Send round 32s, laid out from one attribute", () => {
  assert.equal(value(blocks(":root").join(""), "--lc-r-line"), "26px");
  assert.equal(last('.lc-composer[data-box="one"] .lc-card', "min-height"), "52px");
  assert.equal(last('.lc-composer[data-box="one"] .lc-tray', "border-radius"), "var(--lc-r-line)");
  assert.match(css, /\.lc-composer\[data-box="one"\] \.lc-tray:has\(> :is\(\.lc-tray-head:not\(:empty\), \.lc-queued\)\) \{\s*border-radius: var\(--lc-r-box\);/);
  assert.equal(last('.lc-composer[data-box="one"] .lc-card-row', "display"), "contents");
  assert.match(css, /\.lc-composer\[data-box\] \.lc-field \{\s*font-size: var\(--lc-text-chat\);/, "the words aren't 15");
  // Grey words too long for the row fade at its end: the browser draws no ellipsis while the field has the caret.
  assert.equal(last('.lc-composer[data-box="one"] .lc-field::placeholder', "white-space"), "nowrap");
  assert.match(last('.lc-composer[data-box="one"] .lc-field:placeholder-shown', "mask-image") ?? "", /^linear-gradient\(to left, transparent, #000 24px\)$/);
  // Reduce motion's 1ms transitions on everything would hold the old layout for a frame, with Send out of its place.
  assert.match(css, /\.lc-composer\[data-box\] :is\(\.lc-card, \.lc-card > \.lc-field-box, \.lc-card > \.lc-card-row, \.lc-card-row > :not\(button\)\) \{\s*transition: none;/);
  assert.equal(composer.match(/<textarea\b/g)?.length, composer.slice(0, composer.indexOf("export function Composer")).match(/<textarea\b/g)!.length + 1, "the box has more than one field, so one of them is made again as it grows");
});

test("Only a session's box, a bot's chat and a group's are ever one line: Home, Liner Design, the side chat and Liner Security keep the tall box", () => {
  assert.match(composer, /const lined = variant === "session" && !canvas && !aside && !checkOff;/);
  assert.match(composer, /data-box=\{line\}/);
  assert.match(src("security/ScanSession.tsx"), /checkOff/, "a scan's box no longer says it has no prompt check, which is what keeps it tall");
});

test("The box measures its words without laying out the page on each key, and typed past its line it grows at once unless Motion is Full", () => {
  const settle = composer.slice(composer.indexOf("settle.current = () => {"), composer.indexOf("useLayoutEffect", composer.indexOf("settle.current = () => {")));
  assert.match(settle, /wordsWide\(text \|\| suggested!, r\.font\)/);
  assert.doesNotMatch(settle, /clientWidth|offsetWidth|offsetHeight|scrollHeight|getBoundingClientRect|getComputedStyle/, "a key reads the page's layout");
  // Everything else that makes it grow or shrink (a file, a queued message opened, a message sent) eases at Quick too (motion-box.test.ts).
  assert.match(composer, /if \(byHand\.current === text && document\.documentElement\.dataset\.motion !== "full"\) turn\.stop\(\);\s*else moveBox\.current\(\);/);
});
