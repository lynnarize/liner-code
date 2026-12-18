/*
  The app reads the engine's state through useEngine, whose selector must hand back the same value while nothing changed: one that
  builds a new list on every read (a filter, a map, a list of the person's projects) makes React draw again and again until it gives
  up, which is how the New routine pop-up first broke its chat.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../../ui/src/app/bots/", import.meta.url);

test("No bot screen reads the engine's state with a selector that builds a new list on every read", () => {
  const bad: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".tsx"))) {
    readFileSync(new URL(f, dir), "utf8").split("\n").forEach((line, i) => {
      const sel = /useEngine\(\(s\) => (.*)\);/.exec(line)?.[1];
      if (sel && /\.filter\(|\.map\(|\.flatMap\(|codeProjects\(|\[\.\.\./.test(sel)) bad.push(`${f}:${i + 1}: ${sel}`);
    });
  }
  assert.deepEqual(bad, []);
});
