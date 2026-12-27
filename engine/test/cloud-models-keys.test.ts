/*
  Claude Code's and Codex's sign-ins on a computer that runs sessions on them are key places for every tool there, as Liner headless's home is,
  also where CLAUDE_CONFIG_DIR and CODEX_HOME put them (engine/src/providers/acp.ts, codex-keys.ts), and whether one is signed in is told
  without its file being opened (sign-ins.ts). Run with `node --test engine/test/cloud-models-keys.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keyPlace, namesKeys } from "../src/providers/acp.ts";
import { keyPlaces } from "../src/providers/codex-keys.ts";
import { signedInBy, signInFiles } from "../src/sign-ins.ts";
import { tmpdir } from "./temp.ts";

test("The sign-ins of Claude Code and Codex are closed to agents at their usual places and where the environment moves them", (t) => {
  for (const f of Object.values(signInFiles({ HOME: "/home/me" }))) assert.equal(keyPlace(f), true, f);
  const was = { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, CODEX_HOME: process.env.CODEX_HOME };
  t.after(() => {
    for (const [k, v] of Object.entries(was)) {
      delete process.env[k];
      if (v !== undefined) process.env[k] = v;
    }
  });
  assert.equal(keyPlace("/srv/codex/auth.json"), false);
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: "/srv/claude", CODEX_HOME: "/srv/codex" });
  assert.equal(keyPlace("/srv/codex/auth.json"), true);
  assert.equal(keyPlace("/srv/claude/.credentials.json"), true);
  assert.equal(namesKeys("cat /srv/codex/auth.json"), true);
  assert.equal(keyPlace("/srv/codex/config.toml"), false, "its settings are no key");
  const closed = keyPlaces({ cwd: "/work/app", env: { HOME: "/home/me", LINER_HOME: "/home/me/.liner-headless", CLAUDE_CONFIG_DIR: "/srv/claude", CODEX_HOME: "/srv/codex" } });
  for (const f of ["/srv/claude/.credentials.json", "/srv/codex/auth.json", "/home/me/.liner-headless/keys.json", "/home/me/.liner-headless/runners/opencode-home"]) assert.equal(closed[f], "deny", f);
});

test("Whether one is signed in is told by its file being there, also one that can't be read", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-signins-"));
  const { codex } = signInFiles({ HOME: home });
  assert.equal(signedInBy(codex), process.platform === "linux" ? false : undefined);
  mkdirSync(join(home, ".codex"));
  writeFileSync(codex, "{}");
  chmodSync(codex, 0o000);
  assert.equal(signedInBy(codex), true);
  chmodSync(codex, 0o600);
});
