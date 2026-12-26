/*
  The setup page adds nothing to your projects that you did not pick (the owner, 2026-11-29: the list
  holds only the projects you add yourself): the repositories it finds on this Mac and the sample project are offered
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
  // The newest four are shown first, as an offer.
  assert.match(scan, /setFirst\(newest\);/);
  assert.doesNotMatch(scan, /setPicked\(/, "the scan ticks what it found");
  // Nothing starts ticked: the picks begin empty, or with what you had ticked when you changed the language there, and only a tick (pick) or an add fills them.
  assert.match(code, /const \[picked, setPicked\] = useState<Set<string>>\(\(\) => new Set\(ticks\.current\.picked\)\);/);
  assert.match(code, /const ticks = useRef<[^\n]*\(\{ picked: was\.picked \?\? \[\], sample: was\.sample === true, clone: was\.clone \?\? "" \}\);/);
});

test("The sample project is offered unticked, so Start alone adds no project", () => {
  assert.match(code, /const \[sample, setSample\] = useState\(ticks\.current\.sample\);/, "unticked but for a tick of yours a change of language carried over");
  assert.doesNotMatch(code, /useState\(offer\)/, "the sample project is ticked for you while the Demo is shown");
  // What Start adds is exactly what is ticked.
  assert.match(code, /const count = picked\.size \+ \(offer && sample \? 1 : 0\);/);
  assert.match(code, /adds\.count \? `Bring in \$\{plural\(adds\.count, "project"\)\} and start` : looking \|\| ready\.length \? "Start" : "Start without an agent"/);
});

test("The step's line asks you to tick, and never says your projects were guessed", () => {
  assert.doesNotMatch(page, /guessed all three/);
  assert.match(page, /title="Bring in a project" line="Tick the ones you want\./);
});
