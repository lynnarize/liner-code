/*
  On a computer that runs Liner Code headless, the endpoints' keys and the pairing with the Mac sit in keys.json and
  pairing.json in its home. The real-tool check before 0.3.9 found Codex below Full could read keys.json and send it to the
  model, because the profile closed only the Mac app's own key files. Run with `node --test engine/test/codex-headless-keys.test.ts`.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { keyPlaces } from "../src/providers/codex-keys.ts";

test("Below Full, Codex can't read Liner Code headless's keys or its pairing, whether LINER_HOME points there or not", () => {
  const moved = keyPlaces({ cwd: "/work/app", env: { HOME: "/home/bot", LINER_HOME: "/home/bot/.liner-headless" } });
  const plain = keyPlaces({ cwd: "/work/app", env: { HOME: "/home/bot" } });
  for (const places of [moved, plain]) {
    assert.equal(places["/home/bot/.liner-headless/keys.json"], "deny");
    assert.equal(places["/home/bot/.liner-headless/pairing.json"], "deny");
  }
  assert.equal(plain["/home/bot/.liner-code/outside.json"], "deny");
});
