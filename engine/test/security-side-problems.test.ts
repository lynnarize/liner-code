/*
  Liner Security's list beside the rail (ui/src/app/security/Side.tsx, side-rules.ts): the open problems themselves, each opening its
  problem, with every scan and fix still a press away. Run with `node --test engine/test/security-side-problems.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SecurityFinding } from "../../contracts/src/index.ts";
import { byPress, fixAt, isSideList, problemSay, problemTitles } from "../../ui/src/app/security/side-rules.ts";

const tsx = readFileSync(new URL("../../ui/src/app/security/Side.tsx", import.meta.url), "utf8");
const f = (o: Partial<SecurityFinding> = {}) => ({ title: "The station id goes into the database query as text", short: "station id query", severity: "high", state: "open", source: "agent", file: "src/routes/station.ts", line: 18, ...o }) as SecurityFinding;
const fix = (state: string) => ({ threadId: "t", state, at: 1 }) as SecurityFinding["fix"];

test("A problem's row says its sentence or its few words, then how bad it is and where, each as long as the row has room for", () => {
  assert.deepEqual(problemTitles(f()), ["The station id goes into the database query as text", "Station id query"]);
  assert.deepEqual(problemSay(f()), ["High · src/routes/station.ts:18", "High · station.ts:18", "High · station.ts", "High"]);
  assert.deepEqual(problemSay(f({ file: "package.json", line: undefined })), ["High · package.json", "High"]);
  assert.match(problemSay(f({ file: undefined }))[0], /^High · ./, "a problem with no file doesn't say what found it");
});

test("A fix that is ready or at work is said after how bad the problem is", () => {
  assert.equal(problemSay(f({ fix: fix("ready") }))[0], "High · Fix ready, review it");
  assert.equal(problemSay(f({ fix: fix("working") }))[0], "High · Fixing");
  assert.equal(fixAt(f({ fix: fix("ready"), state: "fixed" })), null);
  assert.equal(fixAt(f({ fix: fix("stopped") })), null);
});

test("What waits for you leads, then what is at work, then the worst problems, then the newest", () => {
  const rows = [
    { id: "low", rank: 2, at: 9, severity: "low" as const },
    { id: "old", rank: 2, at: 1, severity: "critical" as const },
    { id: "new", rank: 2, at: 5, severity: "critical" as const },
    { id: "ready", rank: 0, at: 1, severity: "medium" as const },
    { id: "asks", rank: 0, at: 0 },
    { id: "scan", rank: 1, at: 3 },
  ];
  assert.deepEqual(rows.sort(byPress).map((r) => r.id), ["asks", "ready", "scan", "new", "old", "low"]);
});

test("The list is the open problems unless you picked the scans, a press opens the problem, and the scans that want you stay over them", () => {
  assert.ok(isSideList("checks") && !isSideList("archive"));
  assert.match(tsx, /return isSideList\(v\) \? v : "problems";/);
  assert.match(tsx, /go: \(\) => goSecurity\(\{ kind: "findings", finding: f\.id \}\)/);
  assert.match(tsx, /checks\.filter\(\(x\) => \(x\.rank < 2 \|\| x\.current\)/, "a scan that asks you something is out of sight behind the problems");
  assert.match(tsx, /onClick=\{\(\) => pickList\("checks"\)\} onKeyDown=\{listArrows\}>\s*Scans and fixes \(\{checks\.length\}\)/, "nothing in the list leads to the scans");
  assert.match(tsx, /f\.state === "open" && !hidden\(f\.projectId\)/, "the Demo's sample problems, or closed ones, are listed");
});
