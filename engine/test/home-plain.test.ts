/*
  Home with nothing chosen behind it is the plain paper. Read from the source as written, as the other UI tests are.
  Run with `node --test engine/test/home-plain.test.ts`.
*/
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const app = (name: string) => new URL(`../../ui/src/app/${name}`, import.meta.url);

test("Home with nothing behind it draws no dots in its corner: no drifting canvas, no still halftone, and no code left for either", () => {
  const sea = readFileSync(app("Sea.tsx"), "utf8");
  const shown = sea.slice(sea.indexOf("export function Sea()"), sea.indexOf("\n}\n", sea.indexOf("export function Sea()")));
  assert.doesNotMatch(shown, /home === "none"/, "Home draws something when nothing is chosen behind it");
  assert.doesNotMatch(sea, /startTide|lc-home-ht|lc-home-tide/, "the corner's dots are still drawn");
  assert.equal(existsSync(app("homeTide.ts")), false, "homeTide.ts is still there");
  assert.equal(existsSync(app("tide.ts")), false, "tide.ts is still there");
  assert.doesNotMatch(readFileSync(app("app.css"), "utf8"), /\.lc-home-ht|\.lc-home-tide/, "a rule for the corner's dots is left");
});
