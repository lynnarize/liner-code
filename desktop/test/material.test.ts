/*
  The window's material: only solid, clear and frost are left, and anything else the page sends or
  an older shell.json kept (Glass and Vibrancy, which are gone, or nothing at all) is solid.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { bootGround, groundOf, materialOf, seeThrough } from "../src/material.ts";

test("solid, clear and frost stay what they are", () => {
  for (const m of ["solid", "clear", "frost"]) assert.equal(materialOf(m), m);
});

test("a retired or unknown material is solid, at load and from the page", () => {
  for (const m of ["glass", "vibrancy", "", "Clear", "FROST", " clear", undefined, null, 3, {}]) assert.equal(materialOf(m), "solid");
});

test("only clear and frost are see-through", () => {
  assert.equal(seeThrough("clear"), true);
  assert.equal(seeThrough("frost"), true);
  for (const m of ["solid", "glass", "vibrancy"]) assert.equal(seeThrough(m), false);
});

test("The boot screen is painted with what the page was last on, unless the window is on the other side of light and dark now", () => {
  const kept = { ground: "#000000", groundDark: true };
  assert.equal(bootGround(kept, { dark: true, through: false, color: "#1e1e1e" }), "#000000", "a black window opens in another colour");
  // Mode on System, and the Mac went light while the app was shut.
  assert.equal(bootGround(kept, { dark: false, through: false, color: "#ececec" }), "transparent");
  assert.equal(bootGround(kept, { dark: false, through: true, color: "#ececec" }), "#ececec99");
  // Kept by an older version, which didn't say which side it was on, or never kept.
  assert.equal(bootGround({ ground: "#000000" }, { dark: true, through: false, color: "#1e1e1e" }), "transparent");
  assert.equal(bootGround({}, { dark: true, through: true, color: "#1e1e1e" }), "#1e1e1e99");
});

test("A ground is kept only as a CSS colour's own characters, since it goes into a page as it is", () => {
  for (const g of ["#000000", "rgb(16, 24, 32)", "color-mix(in oklab, #f3f3f4 80%, transparent)", "oklch(0.98 0.002 250)"]) assert.equal(groundOf(g), g);
  for (const g of ["red}</style><script>", "url(\"x\")", "a;b", "x".repeat(161), "", undefined, 7, null]) assert.equal(groundOf(g), undefined, String(g));
});
