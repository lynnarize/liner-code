/*
  The words the app uses for one gesture (ui/src/app): asking again is named the same on every face. Run with `node --test engine/test/ui-words.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const face = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");

test("asking again is named Look again on every face", () => {
  // Add-ons, Settings and Usage say it through the one control that carries the word (ui.tsx LookAgain).
  assert.ok(face("ui.tsx").includes('{looking ? "Looking" : "Look again"}'), "the shared Look again control no longer carries the converged word");
  for (const f of ["Usage.tsx", "settings/AppUpdates.tsx"]) assert.ok(face(f).includes("<LookAgain "), `${f} no longer asks again with the shared Look again`);
  // Add-ons has one action at its head since the Library's look (2026-12-15): Look again is a row of its Add one menu, by the same word.
  assert.ok(face("AddonsPage.tsx").includes('<Row title={looking ? "Looking" : "Look again"}'), "Add-ons no longer asks again by the word Look again");
});
