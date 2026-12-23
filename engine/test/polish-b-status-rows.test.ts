/*
  Grouped by status, a session's row was three lines as a put-away one's was (the owner, 2026-12-05). Since the rail (22 December
  2026, "a row is 46 high") every list draws the one two-line row, and where no project stands over it the row's second line starts
  with its project. Run with `node --test engine/test/polish-b-status-rows.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const side = readFileSync(new URL("../../ui/src/app/Sidebar.tsx", import.meta.url), "utf8");
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};

test("Grouped by status and in a put-away place a row is the same row as in a project, its project named first on its second line, with what it asks answered there too", () => {
  const row = span(side, "const SessionRow = memo(", "\n});\n");
  assert.equal(row.split("<LineRow ").length - 1, 1, "a session has more than one shape");
  assert.match(row, /project: where, /);
  assert.match(row, /third=\{asksNow \? <CardLive /);
  assert.match(side, /\{b\.list\.map\(\(t\) => row\(t, place\(t\), true\)\)\}/);
  assert.match(side, /\{ts\.map\(\(t\) => row\(t, bucket \?\? place\(t\), true\)\)\}/);
  assert.match(side, /\{row\(t, place\(t\), false, /, "a row in a project names it again");
  assert.match(side, /where=\{named \? whereOf\(t\) : undefined\}/);
});
