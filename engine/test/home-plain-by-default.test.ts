/*
  Out of the box Home shows no whale, in the dark look or the light one (the owner, 2026-12-06): what's behind Home is nothing
  until you choose the sea or your dots in Settings or Behind Home, and Restore defaults puts nothing back. A look that chose
  keeps its choice, and one that turned the old sea switch on keeps the sea. Read from the source.
  Run with `node --test engine/test/home-plain-by-default.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { backTo } from "../../ui/src/app/settings/look-back.ts";

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
const look = strip(readFileSync(new URL("../../ui/src/app/look.ts", import.meta.url), "utf8"));
const settings = strip(readFileSync(new URL("../../ui/src/app/Settings.tsx", import.meta.url), "utf8"));

test("A look that never chose what's behind Home has nothing there", () => {
  assert.match(look, /export const homeOf = \(l: Look\): BehindHome => oneOf\(l\.home, HOMES, l\.sea === true \? "sea" : "none"\);/);
  assert.match(look, /if \(!HOMES\.includes\(look\.home as BehindHome\)\) look\.home = look\.sea === true \? "sea" : "none";/);
});

test("Restore defaults in Appearance puts nothing behind Home", () => {
  assert.match(settings, /part\(\{ now: readLook, set: wear, first: \(was\) => backTo\(was, LOOK_DEFAULT\) \}\)/);
  // What the look starts with says nothing of Home, which reads as nothing behind it.
  assert.doesNotMatch(look.match(/export const LOOK_DEFAULT: Look = \{[^}]*\}/)![0], /home|sea/);
  type L = { accent: string; home?: string; sea?: boolean; accentColor?: string };
  assert.deepEqual(backTo<L>({ home: "sea", sea: true, accent: "teal" }, { accent: "blue" }), { accent: "blue" });
  assert.doesNotMatch(settings, /home: "sea"/);
});
