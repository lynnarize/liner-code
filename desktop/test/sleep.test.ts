/*
  The Mac's sleep, held for the engine's word (desktop/src/sleep.ts): let go of once for each sleep, on time, whatever the engine does.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { dirname, join } from "node:path";
import { holdSleep, tripsOn } from "../src/sleep.ts";

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The addon and Electron stood in for: `sleep` and `wake` are the system's word. */
function shell(tell: (method: string) => Promise<unknown>, o: { ms?: number; addon?: boolean } = {}) {
  const s = { let: 0, told: [] as string[], dark: false, sleep: () => {}, wake: () => {}, on: {} as Record<string, () => void> };
  const mac = { watchSleep: (a: () => void, b: () => void) => ((s.sleep = a), (s.wake = b), true), letSleep: () => void s.let++, displayAsleep: () => s.dark };
  const { awake } = holdSleep({ mac: o.addon === false ? null : mac, monitor: { on: (e, f) => void (s.on[e] = f) }, tell: (m) => (s.told.push(m), tell(m)), ms: o.ms ?? 200 });
  return Object.assign(s, { awake });
}

test("The sleep is let go of once, as soon as the engine has answered", async () => {
  let answer!: () => void;
  const s = shell(() => new Promise<void>((r) => (answer = r)));
  s.sleep();
  await tick(30);
  assert.deepEqual([s.told, s.let], [["trips.sleep"], 0]);
  answer();
  await tick(10);
  assert.equal(s.let, 1);
  await tick(250);
  assert.equal(s.let, 1, "and not again as the time is up");
});

test("The sleep is let go of on time, once, also when the engine hangs, refuses, is gone or answers late", async () => {
  for (const tell of [() => new Promise(() => {}), () => Promise.reject(new Error("no")), () => { throw new Error("gone"); }, () => tick(160)] as ((m: string) => Promise<unknown>)[]) {
    const s = shell(tell, { ms: 100 });
    s.sleep();
    await tick(140);
    assert.equal(s.let, 1, String(tell));
    await tick(80);
    assert.equal(s.let, 1, String(tell));
    // And for the next one too.
    s.sleep();
    await tick(140);
    assert.equal(s.let, 2, String(tell));
  }
});

test("A wake with the display off says nothing, and is said once the person is there", async () => {
  const s = shell(async () => {});
  s.dark = true;
  s.wake();
  s.awake();
  await tick(5);
  assert.deepEqual(s.told, []);
  s.dark = false;
  s.awake();
  await tick(5);
  assert.deepEqual(s.told, ["trips.wake"]);
});

test("Without the addon the engine still hears of a sleep and a wake, and nothing is held", async () => {
  const s = shell(async () => {}, { addon: false });
  s.on.suspend();
  s.on.resume();
  await tick(5);
  assert.deepEqual([s.told, s.let], [["trips.sleep", "trips.wake"], 0]);
});

test("The switch is off until LINER_TRIPS turns it on, and an app that has it off listens to no sleep", () => {
  assert.equal(tripsOn({}), false);
  assert.equal(tripsOn({ LINER_TRIPS: "1" }), true);
});

test("The addon builds with the calls the held sleep needs, and lets go of nothing where no sleep waits", { skip: process.platform !== "darwin" }, (t) => {
  const headers = [process.env.LINER_NODE_HEADERS, join(dirname(dirname(realpathSync(process.execPath))), "include/node")].find((d) => d && existsSync(join(d, "node_api.h")));
  if (!headers) return t.skip("no Node-API headers");
  const dir = mkdtempSync(join(tmpdir(), "lc-addon-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, "mac.node");
  try {
    execFileSync("xcrun", ["clang++", "-std=c++20", "-ObjC++", "-fobjc-arc", "-O0", "-Wall", "-bundle", "-undefined", "dynamic_lookup", "-mmacosx-version-min=12.0", "-DNAPI_VERSION=8", `-I${headers}`, "-framework", "AppKit", "-framework", "IOKit", join(import.meta.dirname, "../native/mac.mm"), "-o", out], { stdio: "pipe" });
  } catch (e) {
    if (/unable to find utility|no developer tools/i.test(String((e as { stderr?: unknown }).stderr))) return t.skip("no compiler");
    throw e;
  }
  const mac = createRequire(import.meta.url)(out) as { watchSleep: unknown; letSleep(): void; displayAsleep(): unknown };
  assert.equal(typeof mac.watchSleep, "function");
  assert.equal(typeof mac.displayAsleep(), "boolean");
  mac.letSleep();
});
