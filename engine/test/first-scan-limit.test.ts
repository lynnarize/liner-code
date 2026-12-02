/*
  The Overview's first visit starts a full scan in one press (Overview.tsx Starts), "with the tool, time and plan Start a scan
  would use". It took the engine's defaults for who reads, the double-check and What to protect, but left out its time limit,
  so a person's very first full scan ran with no limit on their plan where Start a scan stops it at 30 minutes and says what
  it didn't get to (picks.ts fullScanOf). Run with `node --test engine/test/first-scan-limit.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { ScanOptions } from "../../contracts/src/index.ts";
import { fullScanOf } from "../../ui/src/app/security/picks.ts";

const defaults = (o: Partial<ScanOptions> = {}): ScanOptions => ({ projectId: "p1", depth: "project", reader: { kind: "own", agent: "@claude:opus" }, secondLook: "codex:gpt", threatModel: { file: "SECURITY.md", write: true }, stopsAfter: 30, ...o });

test("The first visit's full scan keeps Start a scan's time limit for a whole project", () => {
  assert.deepEqual(fullScanOf(defaults()), { projectId: "p1", depth: "project", reader: { kind: "own", agent: "@claude:opus" }, secondLook: "codex:gpt", threatModel: { file: "SECURITY.md", write: true }, stopsAfter: 30 });
});

test("A branch's short limit never stops a whole project's scan, and nothing set stays unset", () => {
  // On a branch with changes the defaults are for that branch: ten minutes, too short for every part of the project.
  const branch = fullScanOf(defaults({ depth: "branch", stopsAfter: 10, base: "main" }));
  assert.equal(branch.depth, "project");
  assert.equal(branch.stopsAfter, undefined);
  assert.equal("base" in branch, false, "a branch's base goes with a whole-project scan");
  const bare = fullScanOf({ projectId: "p1", depth: "project", reader: { kind: "own", agent: "" } });
  assert.deepEqual(bare, { projectId: "p1", depth: "project", reader: { kind: "own", agent: "" } });
});

test("The Overview's Start a full scan sends what fullScanOf makes", () => {
  const tsx = readFileSync(new URL("../../ui/src/app/security/Overview.tsx", import.meta.url), "utf8");
  assert.match(tsx, /const r = await rpc\("security\.scan\.start", fullScanOf\(\{ \.\.\.ok\.defaults, projectId: one\.projectId \}\)\);/);
});
