/*
  Archive acts only on the rows it shows. Rows ticked and then hidden by the find field, a project or an ending stay ticked
  for when they show again, but Bring back and Delete never reach a session the person can't see, and the bar counts only
  what it will act on. Read from the source. Run with `node --test engine/test/archive-ticked-shown.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const archive = readFileSync(new URL("../../ui/src/app/settings/Archive.tsx", import.meta.url), "utf8");

test("Archive's Bring back and Delete reach only the ticked rows it shows, and its bar counts those", () => {
  assert.match(archive, /const tickedShown = all\.filter\(\(t\) => ticked\.has\(t\.id\) && ids\.includes\(t\.id\)\);/, "a ticked row hidden by the find field or a filter is still acted on");
  // It fades as it goes, with the count it had, and takes no press by then.
  assert.match(archive, /const bar = usePresence\(tickedShown\.length > 0, BAR_OUT_MS\);/, "the bar shows for ticked rows that are hidden");
  assert.match(archive, /if \(tickedShown\.length\) lastTicked\.current = tickedShown\.length;/, "the bar counts ticked rows that are hidden");
  assert.match(archive, /\{bar\.mounted && \(\s*<div className="lc-ar-bar"[^>]*inert=\{bar\.closing\}[^>]*>\s*<span>\{lastTicked\.current\} selected<\/span>/);
});
