/*
  The setup page adds nothing to your projects that you did not pick (the owner, 2026-11-29, after T3 Code, which lists
  only the projects you add yourself): the repositories it finds on this Mac and the sample project are offered
  unticked. Before, the newest three and the sample were ticked for you, and each run of the setup brought three more in.
  Read from the source. Run with `node --test engine/test/setup-no-auto-add.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../../ui/src/app/Setup.tsx", import.meta.url), "utf8");
const code = page.replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}|\/\/[^\n]*/g, "");

test("A repository the setup page finds is offered and never ticked for you", () => {
  const scan = code.slice(code.indexOf('rpc("projects.scan"'), code.indexOf(".catch(() => setFound([]))"));
  assert.ok(scan.length > 0, "the scan isn't where this test reads it");
  // The newest three are shown first, as an offer.
  assert.match(scan, /setFirst\(newest\);/);
  assert.doesNotMatch(scan, /setPicked\(/, "the scan ticks what it found");
  // Nothing starts ticked: the picks begin empty and only a tick (pick) or an add fills them.
  assert.match(code, /const \[picked, setPicked\] = useState<Set<string>>\(new Set\(\)\);/);
});

test("The sample project is offered unticked, so Start alone adds no project", () => {
  assert.match(code, /const \[sample, setSample\] = useState\(false\);/);
  assert.doesNotMatch(code, /useState\(offer\)/, "the sample project is ticked for you while the Demo is shown");
  // What Start adds is exactly what is ticked.
  assert.match(code, /const count = picked\.size \+ \(offer && sample \? 1 : 0\);/);
  assert.match(code, /adds\.count \? `Bring in \$\{plural\(adds\.count, "project"\)\} and start` : "Start"/);
});

test("The page's opening line no longer says it guessed your projects", () => {
  assert.doesNotMatch(page, /guessed all three/);
  assert.match(page, /Tick a project to bring in, add a folder, or start without one\./);
});
