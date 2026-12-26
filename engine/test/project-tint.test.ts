/*
  Each project's own colour (ui/src/app/project-tint.ts, 2026-11-28, the owner: "icon folder are back. but random dont all red"):
  one colour per project from its id, the same after every restart, spread over nine hues, white letters readable on all,
  and every project tile in the Code face takes it. Run with `node --test engine/test/project-tint.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { projectHue, projectTint, TINT_C, TINT_HUES, TINT_L } from "../../ui/src/app/project-tint.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const css = read("app.css").replace(/\/\*[\s\S]*?\*\//g, "");

/** White's contrast on an oklch colour, through linear sRGB (clipped to the screen's gamut) and WCAG's relative luminance. */
function whiteOn(L: number, C: number, h: number) {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((v) => Math.min(1, Math.max(0, v)));
  const y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return 1.05 / (y + 0.05);
}

const ids = ["p_liner", "p_foreshore", "p_bonsai", "p_site", "p_moor", "scratch", "demo-sample", "pr_mx03aq7x00msbf", "a", "b", "c", "d", "e", "f", "g", "h"];

test("A project's colour comes from its id alone, so it is the same every time and after a restart", () => {
  for (const id of ids) {
    assert.equal(projectTint(id), projectTint(id));
    assert.equal(projectTint(id), `oklch(${TINT_L} ${TINT_C} ${projectHue(id)})`);
    assert.ok((TINT_HUES as readonly number[]).includes(projectHue(id)), `${id} took a hue off the palette`);
  }
});

test("A set of projects spreads over several of the nine hues, and they are not all the accent red", () => {
  const hues = new Set(ids.map(projectHue));
  assert.ok(hues.size >= 6, `sixteen sample projects took only ${hues.size} hues`);
  assert.equal(new Set(TINT_HUES).size, 9, "the palette doesn't hold nine different hues");
  // The accent is oklch(0.6 0.215 29) in the light look; no tile is drawn in it, and at most a few land near its hue.
  const accent = read("app.css").match(/--lc-act: (oklch\([^)]*\));/)?.[1];
  assert.ok(accent, "no accent colour found");
  for (const id of ids) assert.notEqual(projectTint(id), accent);
  assert.ok(ids.filter((id) => projectHue(id) === 25).length < ids.length / 2, "most projects are red");
});

test("White letters read on every project colour, 4.5 to 1 or more, in the light and the dark look alike", () => {
  for (const h of TINT_HUES) assert.ok(whiteOn(TINT_L, TINT_C, h) >= 4.5, `white on hue ${h} is ${whiteOn(TINT_L, TINT_C, h).toFixed(2)} to 1`);
  // The tile's letters are white on its own colour; it never takes the page's ink or the accent's.
  const tile = css.match(/\.lc-crumb-tile,\n\.lc-home-tile \{([^}]*)\}/)?.[1] ?? "";
  assert.match(tile, /background: var\(--lc-tile, /);
  assert.match(tile, /color: #fff;/);
});

test("Every project tile in the Code face takes its colour from the project, never the accent: the sidebar, its card and Home's chip", () => {
  // No rule paints a project tile in the accent.
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) if (/lc-crumb-tile|lc-home-tile/.test(m[1])) assert.doesNotMatch(m[2], /--lc-act\b/, `"${m[1].trim()}" paints a project's tile in the accent`);
  // Each drawn tile is handed the project's colour, or is the grey one.
  // One ProjectMark (2026-12-18), as the sidebar's Look has it, in the project's colour as a folder and as letters. The session's
  // header names its project in grey words with no tile since the redesign (2026-12-22).
  const mark = read("ProjectMark.tsx");
  assert.match(mark, /const tint = \{ "--lc-tile": projectTint\(id\) \} as CSSProperties;/);
  assert.equal(mark.match(/style=\{tint\}/g)?.length, 2);
  const home = read("Home.tsx");
  assert.match(home, /<ProjectMark id=\{project\.id\} name=\{project\.name\} className="lc-home-tile" \/>/);
  const side = read("Sidebar.tsx");
  // The tile is one shared part (SideCards.tsx), so every list draws the same one, as a folder or as letters by the one choice; no
  // project has a colour of its own, always the same.
  const tile = read("SideCards.tsx").slice(read("SideCards.tsx").indexOf("export function ProjectTile("));
  assert.match(tile, /const tint = neutral \? undefined : id \? projectTint\(id\) : NO_PROJECT_TINT;/);
  assert.match(tile, /<span className="lc-crumb-tile" data-neutral=\{neutral \|\| !id \|\| undefined\} style=\{id \? style : undefined\}/);
  assert.match(tile, /<span className="lc-pmark" style=\{style\}/);
  // The sidebar draws its tiles through ProjectTile alone (Pinned's pin apart).
  for (const m of side.matchAll(/<span className="lc-crumb-tile"[^>]*>/g)) assert.ok(/projectTint|data-neutral(?![=])|data-neutral=\{neutral/.test(m[0]), `a sidebar tile isn't the project's colour or the grey one: ${m[0]}`);
  for (const file of ["Session.tsx", "Home.tsx", "Sidebar.tsx", "SideCards.tsx", "security/Side.tsx", "design/DesignFace.tsx"]) {
    const src = read(file);
    for (const m of src.matchAll(/<span className="lc-(?:crumb|home)-tile"[^>]*>/g)) assert.ok(/projectTint|data-neutral/.test(m[0]), `${file} draws a tile without the project's colour: ${m[0]}`);
  }
});
