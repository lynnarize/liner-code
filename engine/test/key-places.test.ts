/*
  Where keys live, as Auto and the read tools judge a path (acp.ts CREDENTIAL, linerKey, readableOutside, outsideWord): a Liner
  headless home whole, the desktop's own key files in ~/.liner-code, and a process's environment and memory under /proc, where
  a running engine's keys can be read. Each asks at every level below Full. Run with `node --test engine/test/key-places.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { keyPlaces } from "../src/providers/codex-keys.ts";
import { commandWords, keyPlace, namesKeys, outsideWord, readableOutside, runWords, secretPlace } from "../src/providers/acp.ts";

const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "lc-keyplaces-")));

/** A home as a Linux bot's computer has it, with HOME pointed there for the length of `work`. */
function withHome<T>(work: (home: string, proj: string) => T): T {
  const home = temp();
  for (const d of [".liner-headless", ".liner-code", "proj"]) mkdirSync(join(home, d), { recursive: true });
  for (const f of ["keys.json", "pairing.json", "headless.json", "config.json"]) writeFileSync(join(home, ".liner-headless", f), "{}");
  for (const f of ["mcp-apps.json", "computers.json", "state.json"]) writeFileSync(join(home, ".liner-code", f), "{}");
  const was = { HOME: process.env.HOME, LINER_HOME: process.env.LINER_HOME };
  process.env.HOME = home;
  delete process.env.LINER_HOME;
  try {
    return work(home, join(home, "proj"));
  } finally {
    for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}
const autoLeaves = (cmd: string, home: string, proj: string) => outsideWord(runWords(proj, undefined, commandWords(cmd), home), proj, [], true);

test("A Liner headless home is a key place whole, and a read of it or a search over it asks at Auto", () => {
  withHome((home, proj) => {
    for (const f of ["keys.json", "pairing.json", "headless.json", "config.json"]) {
      const p = join(home, ".liner-headless", f);
      assert.equal(secretPlace(p, "linux"), true, f);
      assert.equal(readableOutside(p, proj), false, f);
    }
    assert.ok(autoLeaves("cat ~/.liner-headless/keys.json", home, proj));
    assert.ok(autoLeaves(`cat ${home}/.liner-headless/pairing.json`, home, proj));
    assert.equal(readableOutside(home.split("/").slice(0, -1).join("/") || "/", proj), false, "a folder above it would sweep it up");
    assert.equal(namesKeys("cat ~/.liner-headless/keys.json"), true);
  });
});

test("A headless home that LINER_HOME moved is a key place whole too, told by its files", () => {
  withHome((home, proj) => {
    const moved = join(home, "bot-liner");
    mkdirSync(moved);
    writeFileSync(join(moved, "pairing.json"), "{}");
    writeFileSync(join(moved, "outbox.jsonl"), "");
    process.env.LINER_HOME = moved;
    assert.equal(secretPlace(join(moved, "outbox.jsonl"), "linux"), true);
    assert.equal(keyPlace(join(moved, "outbox.jsonl")), true);
    assert.ok(autoLeaves(`cat ${moved}/outbox.jsonl`, home, proj));
  });
});

test("The desktop's own key files ask, and the rest of its home reads as before", () => {
  withHome((home, proj) => {
    for (const f of ["mcp-apps.json", "computers.json"]) assert.equal(readableOutside(join(home, ".liner-code", f), proj), false, f);
    assert.equal(secretPlace(join(home, ".liner-code", "state.json"), "linux"), false, "not a key file");
  });
});

test("A process's environment and memory under /proc ask at Auto, and the rest of /proc reads as before", () => {
  withHome((home, proj) => {
    for (const p of ["/proc/self/environ", "/proc/1234/environ", "/proc/self/task/77/environ", "/proc/self/cmdline", "/proc/self/mem", "/proc/self/maps"]) {
      assert.equal(secretPlace(p, "linux"), true, p);
      assert.equal(keyPlace(p), true, p);
    }
    assert.equal(secretPlace("/proc/cpuinfo", "linux"), false);
    assert.ok(autoLeaves("cat /proc/self/environ", home, proj));
    assert.ok(autoLeaves("grep -a KEY /proc/self/environ", home, proj));
    assert.equal(namesKeys("tr '\\0' '\\n' < /proc/self/environ"), true);
  });
});

test("Your servers' tokens, the bundles of moves going and the backups of bots, a server's own token and keys, and who may come in there by phone, are key places to every tool", () => {
  withHome((home, proj) => {
    const app = join(home, ".liner-code");
    const server = join(home, ".liner-server");
    const all = [...[app, server].flatMap((h) => ["servers/s_ab12cd34ef.token", "servers/moves/mv_aaaaaaaaaaaa.json", "backups/bot_1/00000001.backup", "token", "vault/vault.key", "server-keys.json", "phone/door.json", "phone/sent.json"].map((f) => join(h, f)))];
    for (const f of all) {
      assert.equal(secretPlace(f, "linux"), true, f);
      assert.equal(namesKeys(`cat ${f}`), true, f);
    }
    assert.equal(keyPlace(join(server, "worktrees", "app", "src", "a.ts")), false, "the bots' work there is no key");
    const closed = keyPlaces({ cwd: proj, env: { HOME: home } });
    for (const h of [app, server]) for (const f of ["servers", "backups", "token", "server-keys.json", "vault", "phone"]) assert.equal(closed[join(h, f)], "deny", join(h, f));
    // Where LINER_HOME moved it, on a server whose bots' worktrees are beside them.
    const moved = join(home, "elsewhere");
    mkdirSync(moved);
    writeFileSync(join(moved, "server-keys.json"), "{}");
    process.env.LINER_HOME = moved;
    for (const f of ["servers/s_ab12cd34ef.token", "servers/moves/mv_aaaaaaaaaaaa.json", "backups/bot_1/00000001.backup", "token", "server-keys.json", "phone/door.json"]) assert.equal(namesKeys(`cat ${join(moved, f)}`), true, f);
    assert.equal(keyPlace(join(moved, "worktrees", "app", "a.ts")), false, "keys for a server's tools don't close the whole home, as a headless one's do");
    assert.equal(keyPlaces({ cwd: proj, env: { HOME: home, LINER_HOME: moved } })[join(moved, "servers")], "deny");
  });
});
