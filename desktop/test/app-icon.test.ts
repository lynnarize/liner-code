// The Dock's icon (desktop/src/app-icon.ts): the finish picked in Settings › Appearance, or the app's own, light or dark with the system.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { APP_ICONS, dockIcon, isAppIcon } from "../src/app-icon.ts";

const repo = (p: string) => new URL(`../../${p}`, import.meta.url);

test("With nothing picked the packaged app leaves the Dock alone on macOS 26 and later, which turns its icon with the system itself", () => {
  assert.equal(dockIcon({ picked: undefined, dark: false, packaged: true, darwin: 25 }), null);
  assert.equal(dockIcon({ picked: "white", dark: true, packaged: true, darwin: 27 }), null);
});

test("Before macOS 26, and run from source on any, White is put in by the app and is Dark while the system is dark", () => {
  assert.equal(dockIcon({ picked: undefined, dark: false, packaged: true, darwin: 24 }), "white");
  assert.equal(dockIcon({ picked: undefined, dark: true, packaged: true, darwin: 24 }), "dark");
  assert.equal(dockIcon({ picked: "white", dark: true, packaged: false, darwin: 27 }), "dark");
});

test("Sky, Cobalt and Dark stay as picked, whatever the system and the macOS", () => {
  for (const picked of ["sky", "cobalt", "dark"] as const) for (const dark of [true, false]) for (const packaged of [true, false]) assert.equal(dockIcon({ picked, dark, packaged, darwin: 27 }), picked);
});

test("A saved icon that isn't one of the four reads as White, not as a file name", () => {
  assert.equal(dockIcon({ picked: "../../secret", dark: false, packaged: false, darwin: 27 }), "white");
  assert.equal(isAppIcon("../x"), false);
});

test("Each finish has its picture, the build ships all four, and the app offers the same four", () => {
  for (const f of APP_ICONS) assert.ok(existsSync(repo(`docs/brand/bend/bend-${f}.png`)), f);
  assert.match(readFileSync(repo("scripts/build-mac.sh"), "utf8"), new RegExp(`for finish in ${APP_ICONS.join(" ")}; do cp "docs/brand/bend/bend-\\$finish\\.png" "\\$STAGE/icons/\\$finish\\.png"; done`));
  assert.match(readFileSync(repo("ui/src/app/app-icon.ts"), "utf8"), new RegExp(`APP_ICONS = \\[${APP_ICONS.map((x) => `"${x}"`).join(", ")}\\] as const`));
});
