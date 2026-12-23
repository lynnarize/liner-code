/*
  The colours of the bots' screens as the page works them out: app.css and bots/bots.css read together, by the browser's own order
  (the stronger selector, then the later rule), with var() and color-mix() resolved. A test that looks for one rule's words can't
  see a stronger rule elsewhere win over it, which is how a Stop came to be near-black on a bot's tint.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TINT_COLOUR } from "../../ui/src/app/bots/faces.ts";

type El = { tag: string; cls?: string[]; at?: Record<string, string>; hover?: boolean; style?: Record<string, string> };
type Rule = { selectors: string[]; props: Map<string, string> };

/** A list split on its commas (or spaces), those inside brackets left alone. */
function split(s: string, by: RegExp): string[] {
  const out = [""];
  let deep = 0;
  for (const c of s) {
    if (c === "(" || c === "[") deep++;
    if (c === ")" || c === "]") deep--;
    if (!deep && by.test(c)) out.push("");
    else out[out.length - 1] += c;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}
/** Every rule in the order the page has them. Of the at-rules only a pointer that hovers is on. */
function read(css: string): Rule[] {
  const out: Rule[] = [];
  const walk = (from: number, to: number) => {
    for (let i = from; i < to; ) {
      const open = css.indexOf("{", i);
      if (open < 0 || open >= to) return;
      const head = css.slice(i, open).split(";").at(-1)!.trim();
      let end = open + 1;
      for (let deep = 1; deep; end++) deep += css[end] === "{" ? 1 : css[end] === "}" ? -1 : 0;
      if (/^@media \(hover: hover\)$/.test(head)) walk(open + 1, end - 1);
      else if (!head.startsWith("@")) out.push({ selectors: split(head, /,/), props: new Map(split(css.slice(open + 1, end - 1), /;/).map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim().replace(/\s+/g, " ")] as const)) });
      i = end;
    }
  };
  walk(0, css.length);
  return out;
}
const sheet = (f: string) => read(readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""));
const RULES = [...sheet("app.css"), ...sheet("bots/bots.css")];

/** How strongly one compound (a tag, classes, attributes, pseudos) takes an element, or null when it doesn't. */
function compound(sel: string, path: El[], i: number): number | null {
  const el = path[i];
  let n = 0;
  for (const part of sel.match(/::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?|\.[\w-]+|\[[^\]]+\]|\*|[\w-]+/g) ?? []) {
    const inner = /^:(is|not|where)\(([\s\S]*)\)$/.exec(part);
    if (inner) {
      const hits = split(inner[2], /,/).map((s) => matches(s, path.slice(0, i + 1)));
      if (inner[1] === "not" ? hits.some((h) => h !== null) : hits.every((h) => h === null)) return null;
      if (inner[1] === "is") n += Math.max(...hits.map((h) => h ?? 0));
      if (inner[1] === "not") n += 100;
    } else if (part === ":root") {
      if (i) return null;
      n += 100;
    } else if (part === ":hover") {
      if (!el.hover) return null;
      n += 100;
    } else if (part[0] === ":") return null;
    else if (part[0] === ".") {
      if (!el.cls?.includes(part.slice(1))) return null;
      n += 100;
    } else if (part[0] === "[") {
      const [, name, , want] = /^\[([\w-]+)(=["']?([^"'\]]*)["']?)?\]$/.exec(part) ?? [];
      const has = el.at?.[name];
      if (!name || has === undefined || (want !== undefined && has !== want)) return null;
      n += 100;
    } else if (part !== "*") {
      if (el.tag !== part) return null;
      n += 1;
    }
  }
  return n;
}
function matches(sel: string, path: El[]): number | null {
  if (/[+~]/.test(sel.replace(/\([^)]*\)/g, ""))) return null;
  const parts = split(sel.replace(/\s*>\s*/g, " >"), /\s/);
  const from = (k: number, i: number): number | null => {
    if (i < 0) return null;
    const mine = compound(parts[k].replace(/^>/, ""), path, i);
    if (mine === null) return null;
    if (k === 0) return mine;
    for (let j = i - 1; j >= 0; j--) {
      const rest = from(k - 1, j);
      if (rest !== null) return rest + mine;
      if (parts[k][0] === ">") return null;
    }
    return null;
  };
  return from(parts.length - 1, path.length - 1);
}
/** The value an element has of a property, as written: its own, then (for a colour or a variable) the one it inherits. */
function valueOf(path: El[], prop: string): { value: string; path: El[] } | null {
  if (!path.length) return null;
  let best = -1;
  let value = path.at(-1)!.style?.[prop];
  if (value === undefined)
    for (const r of RULES) {
      const v = r.props.get(prop);
      if (v === undefined) continue;
      for (const s of r.selectors) {
        const n = matches(s, path);
        if (n !== null && n >= best) [best, value] = [n, v];
      }
    }
  if (value === undefined || value === "inherit") return prop === "background" ? null : valueOf(path.slice(0, -1), prop);
  return { value, path };
}

type Rgba = [number, number, number, number];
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
const over = (top: Rgba, under: Rgba): Rgba => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as Rgba;
/** A colour as the element at the end of `path` sees it. */
function colour(text: string, path: El[]): Rgba {
  const t = text.trim();
  const fn = /^([\w-]+)\(([\s\S]*)\)$/.exec(t);
  if (fn?.[1] === "var") {
    const [name, ...rest] = split(fn[2], /,/);
    const set = valueOf(path, name);
    if (set) return colour(set.value, set.path);
    assert.ok(rest.length, `${name} isn't set`);
    return colour(rest.join(", "), path);
  }
  if (fn?.[1] === "color-mix") {
    const [space, a, b] = split(fn[2], /,/);
    assert.equal(space, "in oklab");
    const [, first, share] = /^([\s\S]+) ((?:\S+%)|var\(--[\w-]+\))$/.exec(a)!;
    const p = parseFloat(share.startsWith("var") ? valueOf(path, share.slice(4, -1))!.value : share) / 100;
    const [x, y] = [toLab(colour(first, path)), toLab(colour(b, path))];
    return fromLab(x.map((v, i) => v * p + y[i] * (1 - p)));
  }
  if (fn?.[1] === "oklch") {
    const [L, C, h] = fn[2].split(/\s+/).map(Number);
    return fromLab([L, C * Math.cos((h * Math.PI) / 180), C * Math.sin((h * Math.PI) / 180)]);
  }
  if (fn && /^rgba?$/.test(fn[1])) {
    const [r, g, b, a = 1] = fn[2].split(/[\s,/]+/).map(Number);
    return [r / 255, g / 255, b / 255, a];
  }
  if (t === "black") return [0, 0, 0, 1];
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t)?.[1];
  assert.ok(hex, `a colour this test can't read: ${t}`);
  const six = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  return [0, 2, 4].map((i) => parseInt(six.slice(i, i + 2), 16) / 255).concat(1) as Rgba;
}
/** What a background paints over what is under it: its layers from the last, a flat gradient being a wash. */
function paint(set: { value: string; path: El[] } | null, under: Rgba): Rgba {
  if (!set || set.value === "none") return under;
  const whole = /^var\((--[\w-]+)(?:, ([\s\S]+))?\)$/.exec(set.value);
  if (whole) return paint(valueOf(set.path, whole[1]) ?? { value: whole[2], path: set.path }, under);
  return split(set.value, /,/).reduceRight((u, layer) => over(colour(/^linear-gradient\(([\s\S]+) 0 0\)$/.exec(layer)?.[1] ?? layer, set.path), u), under);
}
const hex = (c: Rgba) => `#${c.slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
const lum = (c: Rgba) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
const contrast = (a: Rgba, b: Rgba) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

const THEMES = ["light", "dark"] as const;
/** Main buttons in Settings: Liner's own, the ink, and a light colour and a dark one of your own (look.ts sets both on the page). */
const ACTIONS: [string, Partial<El>][] = [["Liner's", {}], ["the ink", { at: { "data-action": "ink" } }], ["#ffd84d", { style: { "--lc-act": "#ffd84d", "--lc-act-ink": "#18181b" } }], ["#1d3a8a", { style: { "--lc-act": "#1d3a8a", "--lc-act-ink": "#ffffff" } }]];
const page = (theme: string, own: Partial<El> = {}): El => ({ tag: "html", ...own, at: { "data-theme": theme, ...own.at } });
const STATES: [string, Record<string, string>][] = [["ready", { "data-ready": "" }], ["Stop", { "data-stop": "" }], ["Stop with its clock", { "data-stop": "", "data-clock": "" }], ["Send with a clock kept", { "data-ready": "", "data-clock": "" }]];
/** The message box's button in a chat, its fill and the mark that shows on it. */
function send(html: El, chat: El, at: Record<string, string>, hover: boolean): { fill: Rgba; mark: Rgba } {
  const button = [html, { tag: "div", cls: ["lc-app"] }, chat, { tag: "div", cls: ["lc-composer"], at: { "data-box": "one" } }, { tag: "div", cls: ["lc-card-row"] }, { tag: "button", cls: ["lc-send", "l-focus"], at, hover }];
  const mark = valueOf([...button, { tag: "svg", cls: ["data-stop" in at ? "lc-send-sq" : "lc-send-up"] }], "color")!;
  return { fill: paint(valueOf(button, "background"), [1, 1, 1, 1]), mark: colour(mark.value, mark.path) };
}

test("In a group chat Send and Stop carry the paper's colour on the ink, 4.5:1 or more, ready, as Stop and under the pointer, in both looks and with any action colour", () => {
  for (const theme of THEMES)
    for (const [action, own] of ACTIONS)
      for (const [state, at] of STATES)
        for (const hover of [false, true]) {
          const html = page(theme, own);
          const { fill, mark } = send(html, { tag: "div", cls: ["lc-session", "lc-botchat", "lc-groupchat"] }, at, hover);
          const say = `${theme}, ${action}, ${state}${hover ? ", hovered" : ""}: ${hex(mark)} on ${hex(fill)}, ${contrast(fill, mark).toFixed(2)}:1`;
          assert.equal(hex(mark), hex(colour("var(--lc-paper)", [html])), say);
          assert.ok(contrast(fill, mark) >= 4.5, say);
          if (!hover) assert.equal(hex(fill), hex(colour("var(--l-ink)", [html])), say);
        }
});

test("In a bot's own chat Send and Stop are the bot's colour with a white mark in every state, whatever action colour you picked", () => {
  for (const theme of THEMES)
    for (const [action, own] of ACTIONS)
      for (const [tint, paintOf] of Object.entries(TINT_COLOUR))
        for (const [state, at] of STATES)
          for (const hover of [false, true]) {
            const { fill, mark } = send(page(theme, own), { tag: "div", cls: ["lc-session", "lc-botchat"], style: { "--lc-bot-tint": paintOf } }, at, hover);
            const say = `${theme}, ${action}, ${tint}, ${state}${hover ? ", hovered" : ""}: ${hex(mark)} on ${hex(fill)}`;
            assert.equal(hex(mark), "#ffffff", say);
            assert.ok(contrast(fill, mark) >= 4.5, say);
            if (!hover) assert.equal(hex(fill), hex(colour(paintOf, [])), say);
          }
});

test("The ring round a group's faces and the helper's disc are the colour their row stands on: closed, under the pointer and open, in both looks", () => {
  // The two shapes the ring is painted with (Face.tsx): the faces' own under-shape and the helper's disc, both from the one colour.
  const drawn = (sel: string) => RULES.filter((r) => r.selectors.includes(sel)).map((r) => r.props.get("background")).filter(Boolean).at(-1);
  assert.equal(drawn(".lc-face > i"), "var(--lc-gf-ring, var(--lc-paper))");
  assert.equal(drawn(".lc-gf-h::before"), "var(--lc-gf-ring, var(--lc-paper))");
  for (const r of RULES) if (r.selectors.some((s) => /\.lc-gf-h(?![\w-])/.test(s))) assert.equal(r.props.get("box-shadow"), undefined, "a shadow's one colour can't be a wash over the ground");
  for (const theme of THEMES)
    for (const [state, on] of [["closed", {}], ["hovered", { hover: true }], ["open", { at: { "aria-current": "page" } }], ["open and hovered", { at: { "aria-current": "page" }, hover: true }]] as [string, Partial<El>][]) {
      const html = page(theme);
      const ground = colour("var(--lc-ground)", [html]);
      const row = [html, { tag: "nav", cls: ["lc-sb"] }, { tag: "div", cls: ["lc-sb-botsec"] }, { tag: "button", cls: ["lc-sb-bot", "lc-sb-stop", "l-focus"], ...on }];
      const faces = [...row, { tag: "span", cls: ["lc-sb-bot-f"] }, { tag: "span", cls: ["lc-gf"], at: { "data-shape": "trio" } }];
      const stands = hex(paint(valueOf(row, "background"), ground));
      if (state !== "closed") assert.notEqual(stands, hex(ground), `${theme}, ${state}: the row has no fill of its own, so this test looks at nothing`);
      assert.equal(hex(paint({ value: "var(--lc-gf-ring, var(--lc-paper))", path: faces }, [1, 0, 1, 1])), stands, `${theme}, ${state}`);
    }
});
