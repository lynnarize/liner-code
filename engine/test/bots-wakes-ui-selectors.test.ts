/*
  The app reads the engine's state through useEngine, whose selector must hand back the same value while nothing changed: one that
  builds a new list on every read (a filter, a map, a list of the person's projects) makes React draw again and again until it gives
  up, which is how the first pop-up for a routine broke its chat.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../../ui/src/app/bots/", import.meta.url);

test("No bot screen reads the engine's state with a selector that builds a new list on every read", () => {
  const bad: string[] = [];
  // Its settings and its customers on Telegram are in folders of their own.
  const files = readdirSync(dir, { recursive: true }).map(String).filter((x) => x.endsWith(".tsx"));
  assert.ok(files.includes("telegram/CustomerCard.tsx"), "the folders under it are read too");
  for (const f of files) {
    readFileSync(new URL(f, dir), "utf8").split("\n").forEach((line, i) => {
      const sel = /useEngine\(\(s\) => (.*)\);/.exec(line)?.[1];
      if (sel && /\.filter\(|\.map\(|\.flatMap\(|codeProjects\(|\[\.\.\./.test(sel)) bad.push(`${f}:${i + 1}: ${sel}`);
    });
  }
  assert.deepEqual(bad, []);
});
