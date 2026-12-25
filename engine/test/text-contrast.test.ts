// Appearance's Text contrast: one slider that softens or firms the words in both looks, over Liner's inks or a theme of your own.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const look = src("look.ts");
const settings = src("settings/Appearance.tsx");

// The mixing rule itself, lifted out of look.ts with its types taken off, so the test runs the code the app runs.
const inkAtSource = look.match(/export const inkAt = \(([^)]*)\) =>\s*([\s\S]*?);\n/);
assert.ok(inkAtSource, "look.ts has no inkAt");
const params = inkAtSource[1].replace(/:\s*(string|boolean|number)/g, "");
const inkAt = new Function(`return (${params}) => ${inkAtSource[2]};`)() as (ink: string, sheet: string, dark: boolean, c: number) => string;

test("Text contrast is saved on the look, from 60% to 150% in steps of 5, and 100% is Liner's own inks", () => {
  assert.match(look, /contrast\?: number;/);
  assert.match(look, /export const CONTRAST_MIN = 60;/);
  assert.match(look, /export const CONTRAST_MAX = 150;/);
  assert.match(look, /export const contrastOf = \(l: Look\) => Math\.round\(within\(l\.contrast, CONTRAST_MIN, CONTRAST_MAX, 100\) \/ 5\) \* 5;/);
});

test("Under 100% an ink fades toward the sheet, over 100% it moves toward black in the light look and white in the dark, and at 100% it is left alone", () => {
  assert.equal(inkAt("#333338", "#fdfdfd", false, 80), "color-mix(in oklab, #333338 80%, #fdfdfd)");
  assert.equal(inkAt("#333338", "#fdfdfd", false, 130), "color-mix(in oklab, #333338, #000 30%)");
  assert.equal(inkAt("#d0d0d4", "#1a1a1d", true, 130), "color-mix(in oklab, #d0d0d4, #fff 30%)");
  assert.equal(inkAt("#d0d0d4", "#1a1a1d", true, 100), "#d0d0d4");
});

test("The contrast mixes the four text inks only, last in applyLook so a theme of your own and the see-through window are mixed too, and lands in one frame", () => {
  assert.match(look, /const TEXT_INKS = \["--l-ink", "--l-ink-2", "--l-ink-3", "--l-ink-4"\];/);
  const apply = look.slice(look.indexOf("export function applyLook("), look.indexOf("/** The look as it is now"));
  assert.ok(apply.indexOf("applyContrast(h, l);") > apply.indexOf('h.toggleAttribute("data-frost"'), "the contrast is mixed before the desktop's inks are in place");
  assert.ok(apply.indexOf("clearTheme(h);") < apply.indexOf("applyContrast(h, l);"), "the last contrast's inks are not taken off before the new one is mixed");
  assert.match(apply, /const colours = \[[^\]]*contrastOf\(l\)\]\.join/, "a new contrast does not hold transitions while every colour changes");
});

test("Appearance shows Text contrast as a slider under the look, with the way back beside its name once it is off 100%, and resetting Appearance takes it back to 100%", () => {
  const row = settings.split("\n").find((l) => l.includes('<SliderRow title="Text contrast"'))!;
  assert.ok(settings.indexOf("<PictureName>Look</PictureName>") < settings.indexOf(row));
  assert.match(row, /min=\{CONTRAST_MIN\} max=\{CONTRAST_MAX\} step=\{5\} unit="%" value=\{contrastOf\(look\)\}/);
  assert.match(row, /back=\{contrastOf\(look\) === 100 \? undefined : \(\) => set\(\{ contrast: undefined \}\)\}/);
  assert.match(src("Settings.tsx"), /part\(\{ now: readLook, set: wear, first: \(was\) => backTo\(was, LOOK_DEFAULT\) \}\)/);
  assert.doesNotMatch(look.match(/export const LOOK_DEFAULT: Look = \{[^}]*\}/)![0], /contrast/);
});
