/*
  How a Mac release is signed and notarized (scripts/mac-signing.sh, desktop/package.ts), against stand-ins for Apple's tools:
  what it can't show is Apple's own answer, which needs a Developer ID (docs/SIGNING.md). Run with
  `node --test desktop/test/signing.test.ts`.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tmpdir } from "../../engine/test/temp.ts";

const root = join(import.meta.dirname, "../..");
const skip = process.platform === "win32";
const ID = "Developer ID Application: Lin (AB12CD34EF)";

/** Runs `script` after mac-signing.sh, with Apple's tools stood in for: each writes its call down, and answers as `tools` says. */
function sign(script: string, tools: { identity?: boolean; profile?: boolean; status?: string } = {}, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "lc-signing-"));
  const calls = join(dir, "calls.txt");
  const tool = (name: string, body: string) => {
    writeFileSync(join(dir, name), `#!/bin/bash\necho "${name} $*" >> "${calls}"\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  tool("security", tools.identity ? `echo '  1) 0123456789ABCDEF "${ID}"'` : "echo '     0 valid identities found'");
  tool("codesign", "exit 0");
  tool("spctl", "exit 0");
  tool("xcrun", `case "$1 $2" in
  "notarytool history") exit ${tools.profile ? 0 : 1} ;;
  "notarytool submit") echo '{"id":"sub-1","status":"${tools.status ?? "Accepted"}"}' ;;
  "notarytool log") echo "why Apple refused it" ;;
esac`);
  const { LINER_SIGN_IDENTITY: _i, LINER_NOTARY_PROFILE: _p, ...rest } = process.env;
  const r = spawnSync("bash", ["-c", `set -euo pipefail\nsource "$0"\n${script}`, join(root, "scripts/mac-signing.sh")], { encoding: "utf8", env: { ...rest, ...env, PATH: `${dir}:${process.env.PATH}` } });
  return { code: r.status, out: r.stdout, err: r.stderr, calls: existsSync(calls) ? readFileSync(calls, "utf8") : "" };
}

test("a Mac with no Developer ID still makes a release, signed ad hoc, and says so", { skip }, () => {
  const r = sign("signing_ready; echo \"[$LINER_SIGN_IDENTITY]\"");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /signed ad hoc/);
  assert.match(r.out, /\[\]/);
});

test("a Developer ID with no notary profile stops the release before anything is built", { skip }, () => {
  const r = sign("signing_ready; echo built", { identity: true });
  assert.notEqual(r.code, 0);
  assert.match(r.err, /store-credentials "liner-code"/);
  assert.doesNotMatch(r.out, /built/);
});

test("a notary profile with no valid certificate stops the release rather than going ad hoc", { skip }, () => {
  const r = sign("signing_ready; echo built", { profile: true }, { LINER_NOTARY_PROFILE: "liner-code" });
  assert.notEqual(r.code, 0);
  assert.match(r.err, /no valid Developer ID Application certificate/);
  assert.doesNotMatch(r.out, /built/);
});

test("a Developer ID and the profile are found with nothing named", { skip }, () => {
  const r = sign("signing_ready; echo \"[$LINER_SIGN_IDENTITY|$LINER_NOTARY_PROFILE]\"", { identity: true, profile: true });
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes(`[${ID}|liner-code]`), r.out);
});

test("the disk image is signed, notarized and given its ticket, in that order", { skip }, () => {
  const r = sign("signing_ready; notarize_image /tmp/a.dmg", { identity: true, profile: true });
  assert.equal(r.code, 0, r.err);
  assert.match(r.calls, /codesign .*--timestamp.*a\.dmg\n[^]*notarytool submit \/tmp\/a\.dmg [^]*stapler staple .*a\.dmg\n[^]*spctl .*a\.dmg/);
});

test("a disk image Apple refuses stops the release with Apple's reasons, though notarytool ends well", { skip }, () => {
  const r = sign("signing_ready; notarize_image /tmp/a.dmg; echo published", { identity: true, profile: true, status: "Invalid" });
  assert.notEqual(r.code, 0);
  assert.match(r.err, /why Apple refused it/);
  assert.doesNotMatch(r.out, /published/);
  assert.doesNotMatch(r.calls, /stapler staple/);
});

test("an app that couldn't be signed as asked stops the build and says why", { skip: process.platform !== "darwin", timeout: 300_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-signing-app-"));
  const stage = join(dir, "stage");
  mkdirSync(stage);
  writeFileSync(join(stage, "package.json"), JSON.stringify({ name: "liner-code", version: "0.0.1", main: "main.cjs" }));
  writeFileSync(join(stage, "main.cjs"), "");
  const icon = join(root, "docs/brand/bend/AppIcon.iconset/icon_16x16.png");
  const { LINER_NOTARY_PROFILE: _p, LINER_TARGET: _t, ...rest } = process.env;
  const r = spawnSync(process.execPath, [join(root, "desktop/package.ts"), stage, icon, join(dir, "out")], { encoding: "utf8", env: { ...rest, LINER_SIGN_IDENTITY: "Developer ID Application: Nobody (ZZZZZZZZZZ)" } });
  assert.notEqual(r.status, 0, r.stdout);
  assert.match(r.stderr, /No identity found for signing/);
});
