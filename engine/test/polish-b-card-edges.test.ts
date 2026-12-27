/*
  A chat card's edges (2026-12-05): the owner saw the plan, file and error cards of older turns lose their left and right
  rings and the ends of their corners. A turn well above the fold skips painting (surfaces.css, content-visibility), and
  skipping clips what the turn paints to its own box, the 720 column the cards fill; the cards' 0.5px rings are drawn just
  outside it. Read from the stylesheets as written. Run with `node --test engine/test/polish-b-card-edges.test.ts`.
*/
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const src = (file: string) => readFileSync(new URL(`../../ui/src/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every rule as its selector list and its declarations, in file order (blocks inside @media and the like included).
const rules = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim().replace(/\s+/g, " "), body: m[2] }));
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const px = (v: string | undefined) => (v && /^-?[\d.]+px$/.test(v) ? Math.abs(parseFloat(v)) : undefined);
const appSheets = () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(new URL(`../../ui/src/${dir}`, import.meta.url), { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${dir}${e.name}/`);
      else if (e.name.endsWith(".css")) files.push(`${dir}${e.name}`);
    }
  };
  walk("app/");
  return files;
};

// How far past a turn's box the chat draws, read from the rules that draw it there.
const reach = () => {
  const app = sheet("app/app.css");
  const timeline = sheet("app/timeline.css");
  // The cards' ring: a spread of box-shadow drawn outside the card (the token, and the error card's own red one).
  const ring = (shadow: string | undefined) => Number(shadow?.match(/^0 0 0 ([\d.]+)px/)?.[1] ?? NaN);
  const cardRing = ring(rules(app).map((r) => value(r.body, "--lc-card-ring")).find(Boolean));
  const errorRing = ring(rules(app).filter((r) => r.selector === ".lc-error").map((r) => value(r.body, "box-shadow")).find(Boolean));
  assert.ok(cardRing > 0, "the card ring is no longer a spread drawn outside the card: read this test again");
  assert.ok(errorRing > 0, "the error card's ring is no longer a spread drawn outside it: read this test again");
  // An open part's steps reach past the column by their negative margin, so a row's wash bleeds past it.
  const steps = rules(timeline).find((r) => r.selector === ".lc-steps");
  const bleed = Math.max(...(value(steps?.body ?? "", "margin") ?? "").split(/\s+/).map((m) => (m.startsWith("-") ? px(m) ?? 0 : 0)));
  // A focus ring: its width and its offset (Liner's .l-focus).
  const foundation = sheet("liner/foundation.css");
  const focus = rules(foundation).find((r) => r.selector.split(",").map((s) => s.trim()).includes(".l-focus:focus-visible"));
  const outline = px(value(focus?.body ?? "", "outline")?.split(/\s+/)[0]) ?? 0;
  const offset = px(value(focus?.body ?? "", "outline-offset")) ?? 0;
  return { cardRing, errorRing, bleed, focus: outline + offset };
};

test("A turn that skips painting while far from the view still paints the cards' rings, corners, washes and focus rings past its box", () => {
  const css = sheet("app/surfaces.css");
  const skipping = rules(css).filter((r) => r.selector.includes(".lc-turn") && value(r.body, "content-visibility") === "auto");
  assert.ok(skipping.length > 0, "turns no longer skip painting: read this test again");
  const need = reach();
  assert.ok(need.bleed >= 6, "the steps no longer bleed past the column: read this test again");
  for (const r of skipping) {
    const margin = px(value(r.body, "overflow-clip-margin"));
    assert.ok(margin !== undefined, `${r.selector} skips painting with no overflow-clip-margin: a card's 0.5px ring at the column's edge is cut off`);
    // A unitless 0 or a bare number is dropped by the browser: the margin must be a length.
    for (const [what, n] of Object.entries(need)) assert.ok(margin! >= n, `${r.selector} clips ${margin}px out, short of ${what} (${n}px)`);
  }
});

test("No rule anywhere in the app clips what it paints to its box by containment without a margin past the chat's rings", () => {
  for (const file of appSheets()) {
    for (const r of rules(sheet(file))) {
      const contain = value(r.body, "contain") ?? "";
      const clips = value(r.body, "content-visibility") === "auto" || /\b(paint|strict|content)\b/.test(contain);
      if (!clips) continue;
      const margin = px(value(r.body, "overflow-clip-margin"));
      assert.ok(margin !== undefined && margin >= 1, `${file}: ${r.selector} clips its painting to its box, which cuts the 0.5px rings drawn just outside the cards in it`);
    }
  }
});

test("The cards keep their ring outside their box and fill the column, which is why the turn's clip must stand past it", () => {
  const app = sheet("app/app.css");
  // The changed files stand in one of the chat's cards again (2026-12-27), with the plan; the error is one with a ring of its own.
  assert.equal(value(rules(sheet("app/crew.css")).find((r) => r.selector === ".lc-ccard")?.body ?? "", "box-shadow"), "var(--lc-card-ring)");
  const error = rules(app).find((r) => r.selector === ".lc-error");
  assert.match(value(error?.body ?? "", "box-shadow") ?? "", /^0 0 0 0\.5px /);
});
