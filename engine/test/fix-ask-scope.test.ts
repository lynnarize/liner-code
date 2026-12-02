/*
  Fix from a scan's result card asks first in Problems (parts.tsx askToFix): the page opens on that problem with "Fix this
  problem?" showing. Problems lists the project picked in the Overview's and its own top row, which a scan's session doesn't
  follow (the sidebar lists every project's scans), so with another project picked the problem wasn't in the list, its panel
  never opened, and Fix did nothing a person could see; 0.3.4's Fix there started the fix itself. The scope now moves to the
  problem's project when it names another (picks.ts scopeToShow). Run with `node --test engine/test/fix-ask-scope.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { scopeToShow } from "../../ui/src/app/security/picks.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/security/${path}`, import.meta.url), "utf8");

test("Problems keeps the picked scope when it holds the problem, and moves to the problem's project when it names another", () => {
  assert.equal(scopeToShow(undefined, "b"), undefined, "All projects holds every problem");
  assert.equal(scopeToShow("b", "b"), "b");
  assert.equal(scopeToShow("a", "b"), "b", "a problem of project B is never looked for in project A's list");
  assert.equal(scopeToShow("a", undefined), "a", "with no project known, the scope stays");
});

test("Fix from a scan's result and from the Overview asks with the problem's project, so its panel opens", () => {
  const parts = read("parts.tsx");
  assert.match(parts, /export function askToFix\(findingId: string, projectId\?: string\) \{/);
  assert.match(parts, /const to = scopeToShow\(getSecurityScope\(\)\.projectId, projectId\);\s*if \(to !== getSecurityScope\(\)\.projectId\) setSecurityScope\(\{ projectId: to \}\);/, "askToFix leaves the scope on another project");
  const scan = read("ScanSession.tsx");
  assert.doesNotMatch(scan, /askToFix\([^,()]+\)/, "a scan's Fix asks without the problem's project");
  assert.match(scan, /askToFix\(r\.id, r\.f\?\.projectId \?\? scan\.projectId\)/);
  assert.match(scan, /askToFix\(toFix\[0\]\.id, scan\.projectId\)/);
  assert.doesNotMatch(read("Overview.tsx"), /askToFix\(f\.id\)/, "the Overview's Fix asks without the problem's project");
});
