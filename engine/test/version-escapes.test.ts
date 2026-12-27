/*
  A tool's version as the app shows it (Settings › Agent tools, the setup page). OpenCode prints its name and number in
  colour even into a pipe when FORCE_COLOR is set (a dev build's engine takes the environment of the shell it was started from), and the app showed the codes as
  `[1mopencode[0m …`. Every tool's --version answer is read through exec.ts versionLine, and the gate's (acp.ts toolGate)
  and a check's error words (doctor.ts words) take the same codes out. Run with `node --test engine/test/version-escapes.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { versionLine, versionOf } from "../src/exec.ts";
import { toolGate } from "../src/providers/acp.ts";
import { words } from "../src/doctor.ts";

/** OpenCode's own answer under FORCE_COLOR=1: its name bold, the v dim, the number bold. */
const OPENCODE = "\u001b[1mopencode\u001b[0m \u001b[2mv\u001b[0m\u001b[1m2.4.3\u001b[0m\n";

test("A version line has no terminal colour codes and keeps the tool's own words, as plain answers already read", () => {
  assert.equal(versionLine("\u001b[1mopencode\u001b[0m 1.14.2\n"), "opencode 1.14.2");
  assert.equal(versionLine(OPENCODE), "opencode v2.4.3");
  assert.equal(versionLine("opencode 1.14.2\n"), "opencode 1.14.2");
  assert.equal(versionLine("2.1.334 (Claude Code)\n"), "2.1.334 (Claude Code)");
  assert.equal(versionLine("codex-cli 0.173.0\n"), "codex-cli 0.173.0");
});

test("A version line is the first line that says something, without a link's or a title's OSC codes, and at most 80 characters", () => {
  assert.equal(versionLine("\u001b]0;opencode\u0007\n\n  Hermes Agent v0.23.6  \nInstall directory: /somewhere\n"), "Hermes Agent v0.23.6");
  assert.equal(versionLine("\u001b]8;;https://example.com\u001b\\tool 1.0.0\u001b]8;;\u001b\\\n"), "tool 1.0.0");
  assert.equal(versionLine(`${"x".repeat(100)} 1.0.0`)?.length, 80);
  assert.equal(versionLine("\u001b[0m\n"), undefined);
  assert.equal(versionLine(""), undefined);
});

test("A tool's --version read from the program itself comes back without the colour codes it printed", { skip: process.platform === "win32" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "liner-version-"));
  try {
    const bin = join(dir, "opencode");
    writeFileSync(bin, `#!/bin/sh\nprintf '${OPENCODE.replace(/\u001b/g, "\\033").replace("\n", "\\n")}'\n`);
    chmodSync(bin, 0o755);
    assert.equal(await versionOf(bin, { PATH: process.env.PATH }), "opencode v2.4.3");
    // Codes alone on stdout don't hide a version said on stderr.
    const quiet = join(dir, "quiet");
    writeFileSync(quiet, `#!/bin/sh\nprintf '\\033[0m'\necho 'quiet 3.2.1' >&2\n`);
    chmodSync(quiet, 0o755);
    assert.equal(await versionOf(quiet, { PATH: process.env.PATH }), "quiet 3.2.1");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("A tool's gate reads its version without colour codes, and an old one is still turned away by its number", () => {
  assert.deepEqual(toolGate(OPENCODE, 0, "0.0.0", "OpenCode", "opencode"), { version: "opencode v2.4.3" });
  const old = toolGate("\u001b[1magy\u001b[0m \u001b[1m1.4.0\u001b[0m\n", 0, "1.5.1", "Antigravity", "agy");
  assert.equal(old.version, "agy 1.4.0");
  assert.match(old.why ?? "", /Antigravity 1\.4\.0 has no ACP/);
});

test("A check's detail from a tool's error has no colour codes in it", () => {
  assert.equal(words(new Error("\u001b[31mError:\u001b[0m model \u001b[1mnot found\u001b[0m\n  try again")), "Error: model not found try again");
  assert.equal(words("plain words"), "plain words");
});
