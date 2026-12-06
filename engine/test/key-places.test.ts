/*
  Where keys live, as Auto and the read tools judge a path (acp.ts CREDENTIAL, linerKey, readableOutside, outsideWord): a Liner
  headless home whole, the desktop's own key files in ~/.liner-code, and a process's environment and memory under /proc, where
  a running engine's keys can be read. Each asks at every level below Full. Run with `node --test engine/test/key-places.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
