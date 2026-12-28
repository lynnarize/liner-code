/*
  The tests' own temporary folder (temp.ts): it goes however the test process ends, never while the process runs, and every test
  uses it. Each case is a real process with a temporary folder of its own.
  Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "./temp.ts";

const HELPER = pathToFileURL(join(import.meta.dirname, "temp.ts")).href;
const fresh = () => mkdtempSync(join(tmpdir(), "lc-temp-"));
const env = (at: string): NodeJS.ProcessEnv => {
  const { NODE_TEST_CONTEXT: _, ...rest } = process.env;
  return { ...rest, TMPDIR: at, TEMP: at, TMP: at };
};
/** A program that makes a folder as a test does, then does `then`. */
const program = (at: string, then: string, tested = false) => {
  const file = join(fresh(), tested ? "x.test.mjs" : "x.mjs");
  writeFileSync(file, `import { test } from "node:test"; import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"; import { join } from "node:path"; import { tmpdir } from ${JSON.stringify(HELPER)};\nconst dir = mkdtempSync(join(tmpdir(), "lc-x-")); writeFileSync(join(dir, "a"), "a");\n${then}\n`);
  return { file, env: env(at) };
};
const waiting = async (at: string, tested = false) => {
  const p = program(at, tested ? `test("waits", async () => { console.log("ready"); await new Promise((r) => setTimeout(r, 60_000)); });` : `console.log("ready"); setInterval(() => {}, 1000);`, tested);
  const child = spawn(process.execPath, [p.file], { env: p.env, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((resolve) => child.stdout.on("data", (d) => String(d).includes("ready") && resolve()));
  return child;
};
const ended = (c: ChildProcess, signal: NodeJS.Signals) => new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((r) => (c.once("exit", (code, by) => r({ code, signal: by })), c.kill(signal)));

test("What a test made is gone once its process ends, whether it passed, failed, threw, locked a folder or saved a file as it ended", () => {
  const cases = { passed: `test("a", () => {});`, failed: `test("a", () => { throw new Error("no"); });`, threw: `throw new Error("no");`, exited: `process.exit(3);`, saved: `process.once("exit", () => { mkdirSync(join(dir, "addons"), { recursive: true }); writeFileSync(join(dir, "addons", "storage.json"), "{}"); });`, locked: `mkdirSync(join(dir, "shut")); writeFileSync(join(dir, "shut", "b"), "b"); chmodSync(join(dir, "shut"), 0);` };
  for (const [name, then] of Object.entries(cases)) {
    const at = fresh();
    const p = program(at, then);
    const r = spawnSync(process.execPath, [p.file], { env: p.env, encoding: "utf8" });
    assert.equal(r.status === 0, ["passed", "locked", "saved"].includes(name), `${name}: ${r.stderr}`);
    assert.deepEqual(readdirSync(at), [], name);
  }
});

test("A test process that is interrupted takes its folder with it, and still ends by the interruption", { skip: process.platform === "win32" }, async () => {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    for (const tested of [false, true]) {
      const at = fresh();
      const child = await waiting(at, tested);
      assert.equal(readdirSync(at).length, 1, "there while it runs");
      const by = await ended(child, signal);
      assert.ok(by.signal === signal || by.code, `${signal}: ${JSON.stringify(by)}`);
      assert.deepEqual(readdirSync(at), [], `${signal}, ${tested ? "in a test" : "outside one"}`);
    }
});

test("What a killed test process left goes with a run a day later, and never the folder of one that still runs", { skip: process.platform === "win32" }, async () => {
  const at = fresh();
  const all = join(at, "lc-tests");
  const live = await waiting(at);
  try {
    const dead = await waiting(at);
    await ended(dead, "SIGKILL");
    const of = (c: ChildProcess) => join(all, readdirSync(all).find((n) => n.startsWith(`${c.pid}-`)) ?? "none");
    const [left, kept] = [of(dead), of(live)];
    const other = join(all, "not-a-test");
    mkdirSync(other);
    const run = () => {
      const p = program(at, "");
      assert.equal(spawnSync(process.execPath, [p.file], { env: p.env }).status, 0);
    };
    run();
    assert.ok(existsSync(left), "one that ended today stays");
    const old = new Date(Date.now() - 2 * 24 * 60 * 60_000);
    for (const dir of [left, kept, other]) utimesSync(dir, old, old);
    run();
    assert.ok(!existsSync(left), "a dead one's goes");
    assert.ok(existsSync(join(kept)), "a running one's stays, however old");
    assert.ok(existsSync(other), "what isn't a test process's stays");
  } finally {
    await ended(live, "SIGKILL");
  }
});

test("Every test takes its temporary folder from temp.ts, so none is left in the computer's own", () => {
  const root = join(import.meta.dirname, "../..");
  const wrong: string[] = [];
  for (const dir of ["engine/test", "desktop/test"])
    for (const name of readdirSync(join(root, dir)).filter((f) => f.endsWith(".ts") && !/^temp\.(test\.)?ts$/.test(f))) {
      const text = readFileSync(join(root, dir, name), "utf8");
      if (/\{[^}]*\btmpdir\b[^}]*\}\s*(?:from|= await import\()\s*"(?:node:)?os"/.test(text) || /mkdtemp(?:Sync)?\(\s*["'`]\/tmp/.test(text)) wrong.push(`${dir}/${name}`);
    }
  assert.deepEqual(wrong, []);
});
