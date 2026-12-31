/*
  The app's icons (ui/src/app/icons.tsx) are one set, kept as files in docs/brand/icons and drawn from ui/src/app/icon-set.ts, which
  scripts/icons.ts writes from them. These draw every icon by React and hold it beside its file.
  Run with `node --test engine/test/icon-set.test.ts`.
*/
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { SESSION_ICONS } from "../../contracts/src/index.ts";
import { MARKS, nameOf, read, written } from "../../scripts/icons.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const app = join(ROOT, "ui/src/app");
const file = (p: string) => readFileSync(join(ROOT, p), "utf8");
const svg = (name: string) => file(`docs/brand/icons/svg/${name}.svg`);

type Drawn = { html: Record<string, string>; phone: Record<string, string>; cube: string; level: string[]; discs: Record<string, string> };
let drawn: Drawn;
const dir = mkdtempSync(join(tmpdir(), "lc-icons-"));
before(async () => {
  const out = join(dir, "icons.mjs");
  await build({
    stdin: {
      contents: `
        import { createElement as h } from "react"; import { renderToStaticMarkup as draw } from "react-dom/server";
        import { Glyph, I, ModelMark, N, SESSION_GLYPHS } from "./icons.tsx"; import { P } from "../phone/icons.tsx";
        const all = (at, o) => Object.fromEntries(Object.entries(o).map(([k, C]) => [at + k, draw(h(C))]));
        export const html = { ...all("I.", I), ...all("N.", N), ...all("SESSION_GLYPHS.", SESSION_GLYPHS) };
        export const phone = all("", P);
        export const cube = draw(h(ModelMark, { kind: "other" }));
        export const level = [0, 1, 2, 3].map((n) => draw(h(I.level, { n })));
        export const discs = Object.fromEntries(["sun", "moon", "pen", "code", "scope", "lens", "shapes", "leaf", "spark"].map((g) => [g, draw(h(Glyph, { glyph: g }))]));`,
      resolveDir: app, loader: "tsx",
    },
    outfile: out, bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "error",
    alias: { "@contracts": join(ROOT, "contracts/src/index.ts") }, loader: { ".css": "empty" },
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(${JSON.stringify(join(ROOT, "ui/package.json"))});` },
  });
  drawn = (await import(pathToFileURL(out).href)) as Drawn;
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** Which file stands for which name, as the set's own list has it: "I.settle" to "settle". */
const LIST = new Map(file("docs/brand/icons/names.csv").trim().split(/\r?\n/).slice(1).map((l) => l.split(",")).map(([key, path]) => [key, path.replace(/^svg\/|\.svg$/g, "")]));
/** The still marks of a step: written in icons.tsx, as their line is matched to a column of steps, and the same shapes as the set's. */
const STILL = ["I.dot", "I.ring", "I.now"];
const paths = (html: string) => [...html.matchAll(/<path ([^>]*?)\/?>/g)].map((m) => Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));

test("The app's drawings are the ones in the set's files, with nothing changed by hand on either side", () => {
  assert.equal(file("ui/src/app/icon-set.ts"), written(), "run node scripts/icons.ts");
  assert.equal(readdirSync(join(ROOT, "docs/brand/icons/svg")).length, 197);
});

test("A file with more in it than lines and filled parts is refused, never drawn with a piece missing", () => {
  const whole = svg("settle");
  assert.ok(read("settle", whole).line);
  for (const [was, now] of [["</svg>", '<circle cx="8" cy="8" r="2"/></svg>'], ['stroke-width="1.25"', 'stroke-width="2"'], ["<path d=", '<path stroke="#f00" d='], ['d="M', 'd="m']])
    assert.throws(() => read("settle", whole.replace(was, now)), /^Error: settle: /, `${was} as ${now} went through`);
});

test("Every icon of the app, its navigation and a session's own is drawn from the set, by the file the set's list names for it", () => {
  assert.deepEqual(Object.keys(drawn.html).sort(), [...LIST.keys()].sort(), "an icon has no drawing in the set, or the set has one the app doesn't");
  assert.deepEqual(SESSION_ICONS.filter((n) => !LIST.has(`SESSION_GLYPHS.${n}`)), []);
  for (const [key, html] of Object.entries(drawn.html)) {
    const name = LIST.get(key)!;
    if (MARKS.includes(name) || STILL.includes(key)) continue;
    const { line, fill } = read(name, svg(name));
    // Each path says its own fill and line, so neither a logo's colour rule nor any other on the svg can turn a line drawing into a shape.
    const wanted = [line && { d: line, fill: "none" }, fill && { d: fill, fill: "currentColor", "fill-rule": "evenodd", stroke: "none" }].filter(Boolean);
    assert.deepEqual(paths(html), wanted, `${key} isn't ${name}.svg`);
    assert.match(html, /^<svg width="(\d+)" height="\1" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1\.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">/, key);
  }
});

test("An icon keeps the size it had: 16, 20 in the rail and the rows of places, and Stop's 11", () => {
  for (const [key, html] of Object.entries(drawn.html)) assert.match(html, new RegExp(`^<svg width="${key === "I.stop" ? 11 : key.startsWith("N.") ? 20 : 16}"`), key);
});

test("The marks written in code are the set's own: Liner's strokes, Fusion's, the step's still shapes, and a level's bars at any level", () => {
  const ds = (html: string) => paths(html).map((p) => p.d);
  for (const [key, name] of [["I.mark", "liner"], ["I.markMono", "liner-mono"], ["I.fusion", "fusion"]]) assert.deepEqual(ds(drawn.html[key]), ds(svg(name)), key);
  // The middle setting is the file's; the bars past the level are faint, and none goes away.
  assert.deepEqual(ds(drawn.level[2]).join(""), ds(svg("level")).join(""));
  assert.deepEqual(drawn.level.map((html) => paths(html).map((p) => p["stroke-opacity"])), [["0.28", "0.28", "0.28"], ["1", "0.28", "0.28"], ["1", "1", "0.28"], ["1", "1", "1"]]);
  assert.match(svg("waiting"), /a4\.25 4\.25 /);
  assert.match(drawn.html["I.ring"], /r="4\.25"/);
  assert.match(drawn.html["I.now"], /r="4\.25"/);
  assert.match(svg("dot"), /a3 3 /);
  assert.match(drawn.html["I.dot"], /r="3"/);
});

test("A model with no logo is a cube in lines, where a logo's colour rule would have filled it black", () => {
  assert.match(drawn.cube, /class="lc-mark"/);
  assert.deepEqual(paths(drawn.cube).map((p) => p.fill), ["none"]);
});

test("Every agent's disc has a drawing, and only the planet and the crosshair, which the set lacks, are from outside it, at the same line", () => {
  for (const [glyph, html] of Object.entries(drawn.discs)) {
    const outside = glyph === "sun" || glyph === "scope";
    assert.equal(/viewBox="0 0 256 256"/.test(html), outside, glyph);
    // 16 of a 256 grid with 2 more to either side is 1.25 of a 16 one.
    if (outside) assert.match(html, /stroke="currentColor" stroke-width="4"/, glyph);
  }
});

test("The phone's page draws from the same set, and brings none of the app's list of icons nor any other family's along", () => {
  const src = file("ui/src/phone/icons.tsx");
  assert.doesNotMatch(src, /from "[^"]*(?:app\/icons|phosphor)/i);
  for (const [name, at] of Object.entries({ back: "chevron-left", send: "send", out: "open-in", stop: "stop", down: "down", cloud: "cloud", laptop: "laptop", alert: "warning", check: "check", file: "attach" })) {
    const { line, fill } = read(at, svg(at));
    assert.deepEqual(paths(drawn.phone[name]).map((p) => p.d), [line, fill].filter(Boolean), name);
    assert.match(drawn.phone[name], /^<svg width="18"/, name);
  }
});

test("Only what the set has no drawing for is taken from outside it, and no call site takes a drawing past the names", () => {
  const taken: Record<string, string[]> = {};
  const direct: string[] = [];
  for (const f of (readdirSync(app, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f))) {
    const text = readFileSync(join(app, f), "utf8");
    for (const m of text.matchAll(/import \{([^}]*)\} from "@phosphor-icons\/react"/g)) (taken[f] ??= []).push(...m[1].split(",").map((x) => x.trim()).filter((x) => x && !x.startsWith("type ")));
    if (/from "(?:\.\.?\/)+icon-set"/.test(text)) direct.push(f);
  }
  const logos = taken["bots/apps/AppLogo.tsx"] ?? [];
  assert.ok(logos.length && logos.every((x) => x.endsWith("LogoIcon")), "an app's logo place draws an icon");
  delete taken["bots/apps/AppLogo.tsx"];
  assert.deepEqual(Object.fromEntries(Object.entries(taken).map(([f, xs]) => [f, xs.sort()])), {
    "icons.tsx": ["CrosshairIcon", "PlanetIcon"],
    "design/Rail.tsx": ["AlignBottomIcon", "AlignCenterHorizontalIcon", "AlignCenterVerticalIcon", "AlignLeftIcon", "AlignRightIcon", "AlignTopIcon", "ArrowsHorizontalIcon", "ArrowsVerticalIcon", "HashIcon", "ImageIcon", "TextTIcon"],
    "design/Pictures.tsx": ["CropIcon", "MagnifyingGlassPlusIcon"],
    "design/Tabs.tsx": ["HashIcon"],
  });
  assert.deepEqual(direct.sort(), ["design/Pictures.tsx", "design/Rail.tsx", "icon-draw.tsx", "icons.tsx"]);
  assert.equal(nameOf("new-session"), "NewSession");
});
