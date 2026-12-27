/*
  What each tool's Install runs (engine/src/providers/install.ts): on a computer without Node none of them is an npm command, and
  where npm is there it is used as before. Nothing is installed or fetched here. Run with `node --test engine/test/tool-install.test.ts`.
*/
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import { CHECKS } from "../src/doctor.ts";
import { grok, opencode } from "../src/providers/acp.ts";
import { claude } from "../src/providers/claude.ts";
import { codex } from "../src/providers/codex.ts";
import { installOf, notInstalled } from "../src/providers/install.ts";

/** A home and a PATH with nothing on it, or with an npm that does nothing. */
const bare = (npm = false): NodeJS.ProcessEnv => {
  const home = mkdtempSync(join(tmpdir(), "lc-install-"));
  if (npm) writeFileSync(join(home, "npm"), "#!/bin/sh\n", { mode: 0o755 });
  return { HOME: home, PATH: home };
};

test("On a computer without Node no tool's Install is an npm command, and each signs in by the folder its script used", { skip: process.platform === "win32" }, async () => {
  for (const [tool, folder] of [[claude, ".local/bin"], [codex, ".local/bin"], [opencode, ".opencode/bin"], [grok, ""]] as const) {
    const d = await tool.detect(bare());
    assert.equal(d.available, false);
    assert.match(d.install ?? "", /^curl -fsSL https:\/\//, `${tool.id} is installed by npm, which isn't there`);
    assert.doesNotMatch(d.install!, /npm/);
    if (folder) assert.ok(d.install!.includes(`&& PATH="$PATH:$HOME/${folder}" `), `${tool.id}'s sign-in isn't found after its install`);
    assert.match(d.detail ?? "", / isn't installed\.$/);
  }
});

test("With npm there, OpenCode and Grok are installed by it as before, so Liner Code can update them by it later", { skip: process.platform === "win32" }, async () => {
  assert.equal((await opencode.detect(bare(true))).install, "npm install -g opencode-ai && opencode auth login");
  assert.equal((await grok.detect(bare(true))).install, "npm install -g @xai-official/grok");
});

test("On Windows npm installs every one of them, and without it there is no Install to press, only what is needed first", () => {
  const way = { npm: "@openai/codex", script: "curl -fsSL https://chatgpt.com/codex/install.sh | sh", dir: ".local/bin", then: "codex login" };
  assert.equal(installOf(way, bare(true), "win32"), process.platform === "win32" ? undefined : "npm install -g @openai/codex && codex login");
  assert.equal(installOf(way, bare(), "win32"), undefined);
  assert.equal(notInstalled("Codex", undefined), "Codex isn't installed. It needs Node.js first, from nodejs.org.");
  // Its check in Settings says the same, as one text.
  const found = CHECKS.find((c) => c.id === "found")!;
  const says = found.run({ kind: "tool", family: "codex", info: { available: false, detail: notInstalled("Codex", undefined) } } as never, { whereOf: () => undefined } as never) as { note?: string };
  assert.match(JSON.stringify(says), /It needs Node\.js first, from nodejs\.org\. Install it, then press Check again\./);
});
