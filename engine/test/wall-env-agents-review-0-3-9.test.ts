// Faults found reviewing the Wall, the Add environment dialog and the Agents panel before 0.3.9 (ui/src/app/settings/AddEnvironment.tsx,
// environments.ts). The words are environments.ts's, which plain Node loads; what only the dialog does is read from its source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as env from "../../ui/src/app/settings/environments.ts";

const ui = (p: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${p}`, import.meta.url)), "utf8");

test("Closing Add an environment while its SSH run is still being started stops that run once the engine names it, instead of leaving it to set the server up unseen.", () => {
  const dlg = ui("settings/AddEnvironment.tsx");
  // The way's own cleanup marks it gone, and a start that answers after that cancels the run it was given.
  assert.match(dlg, /gone\.current = true;/, "the way says it is gone as it unmounts");
  // Development runs the effect twice: the second run must take the mark back, or every start would be cancelled.
  assert.match(dlg, /gone\.current = false;[\s\S]*environments\.hosts[\s\S]*gone\.current = true;/, "the way is here again as its effect runs");
  assert.match(dlg, /const r = await rpc\("environments\.add"[^\n]*\n\s*if \(gone\.current\) return void rpc\("environments\.cancel", \{ runId: r\.runId \}\)/, "an answer after the dialog went cancels its run");
});

test("A run the dialog can no longer read stops showing a step at work: that step reads as failed beside the problem, never as still going.", () => {
  const was = { id: "r1", target: "devbox", steps: [{ key: "reach", state: "done", fact: "Debian 13" }, { key: "node", state: "working" }, { key: "copy", state: "waiting" }] } as const;
  assert.deepEqual(env.lostRun(was as never, "r1", "devbox", "No run r1"), { id: "r1", target: "devbox", steps: [{ key: "reach", state: "done", fact: "Debian 13" }, { key: "node", state: "failed" }, { key: "copy", state: "waiting" }], problem: { kind: "other", message: "No run r1" } });
  // Before the first read there are no steps to keep.
  assert.deepEqual(env.lostRun(null, "r2", "devbox", "Engine gone"), { id: "r2", target: "devbox", steps: [], problem: { kind: "other", message: "Engine gone" } });
  assert.match(ui("settings/AddEnvironment.tsx"), /setRun\(\(r\) => lostRun\(r, runId, /, "the dialog takes the lost run from environments.ts");
});
