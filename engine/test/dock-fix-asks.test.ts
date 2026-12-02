/*
  "Fix asks before it starts" holds in the scan dock too: a pull request's or an issue's finished scan offers Fix them
  (ScanDock.tsx), which started a fix session the moment it was pressed. It now asks first, in the card, as a problem's Fix
  asks in Problems: "Fix these 2 problems from #131?", what the fix does, then Cancel or Start the fix; the keyboard lands
  on the question, never on Start, and Escape is Cancel. The words are target-summary.ts fixThemAsk. Run with
  `node --test engine/test/dock-fix-asks.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fixThemAsk } from "../../ui/src/app/security/target-summary.ts";

const dock = readFileSync(new URL("../../ui/src/app/security/ScanDock.tsx", import.meta.url), "utf8");
/** One region of the file, from its marker to the next marker. */
const span = (from: string, to: string) => {
  const a = dock.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = dock.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return dock.slice(a, b);
};

test("The dock's ask says how many problems, from which pull request or issue, and what the fix does", () => {
  const pr = fixThemAsk(2, { kind: "pr", projectId: "p", number: 131 });
  assert.equal(pr.head, "Fix these 2 problems from #131?");
  assert.match(pr.lines[0], /separate copy, at the pull request's head/);
  assert.match(pr.lines[0], /until you review the change and merge it/);
  assert.match(pr.lines[1], /test that fails without the fix/);
  const issue = fixThemAsk(1, { kind: "issue", projectId: "p", key: "LIN-12" });
  assert.equal(issue.head, "Fix this problem from LIN-12?");
  assert.doesNotMatch(issue.lines[0], /pull request/, "an issue's fix has no pull request's head to start from");
});

test("Fix them asks first: its press opens the ask, and only Start the fix starts a fix", () => {
  const press = span("function FixThem(", "\n}\n");
  assert.doesNotMatch(press, /security\.targetFix/, "Fix them starts the fix on its press");
  const ask = span("function FixAsk(", "\n}\n");
  assert.equal((dock.match(/rpc\("security\.targetFix"/g) ?? []).length, 1, "the fix starts from more than one place");
  assert.match(ask, /rpc\("security\.targetFix", \{ scanId: r\.id \}\)/, "Start the fix doesn't start it");
  assert.match(ask, /"Start the fix"/);
  assert.match(ask, />\s*Cancel\s*</);
  // The keyboard lands on the question, so a second Enter on Fix them starts nothing; Escape cancels.
  assert.match(ask, /useEffect\(\(\) => head\.current\?\.focus\(\{ preventScroll: true \}\), \[\]\);/);
  assert.match(ask, /e\.key !== "Escape"/);
  assert.match(ask, /fixThemAsk\(n, r\.target!?\)/);
});
