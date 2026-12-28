/*
  The graphics process ended over and over, in real Electron (gpu.app.cjs): the app outlives it, and its engine with it. What only
  the real one can show, since it is Chromium that ends the app. Run with `npm test -w desktop`.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import { keepAliveAfterLastGpuFallback } from "../src/gpu.ts";

const here = import.meta.dirname;
const require = createRequire(import.meta.url);
const electron = (() => {
  try {
    return require("electron") as string;
  } catch {
    return "";
  }
})();
const noDisplay = process.platform === "linux" && !process.env.DISPLAY;
const skip = !electron || !existsSync(electron) ? "Electron isn't installed" : noDisplay ? "no display for Electron" : false;

test("The app stays up when the graphics process keeps falling, so the work behind it goes on", { skip, timeout: 60_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-gpu-"));
  const esbuild = require("esbuild") as typeof import("esbuild");
  esbuild.buildSync({ entryPoints: [join(here, "../src/gpu.ts")], bundle: true, format: "cjs", platform: "node", outfile: join(dir, "gpu.cjs"), logLevel: "error" });
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
  const r = spawnSync(electron, [join(here, "gpu.app.cjs")], { encoding: "utf8", timeout: 50_000, env: { ...env, USER_DATA: join(dir, "data"), GPU_BUNDLE: join(dir, "gpu.cjs") } });
  assert.match(r.stdout, /^STILL HERE after [89]\b|^STILL HERE after \d\d/m, `it ended with ${r.status ?? r.signal}: ${r.stderr.slice(-600)}`);
  assert.equal(r.status, 0);
});

test("The limit on those falls comes off only in Chromium's last way of drawing, once, and the shell asks for it before Electron is ready", async () => {
  const listeners = new Set<(e: unknown, d: { type: string; reason: string; exitCode: number }) => void>();
  const switches: string[] = [];
  let last = false;
  keepAliveAfterLastGpuFallback({ on: (_e, f) => listeners.add(f), off: (_e, f) => listeners.delete(f), getGPUInfo: () => (last ? Promise.reject(new Error("GPU access not allowed")) : Promise.resolve({})), commandLine: { appendSwitch: (s) => switches.push(s) } });
  const falls = async (type: string) => { for (const f of [...listeners]) f({}, { type, reason: "killed", exitCode: 9 }); await new Promise((r) => setImmediate(r)); };
  await falls("GPU");
  assert.deepEqual(switches, [], "taken off at the first fall, it never goes over to drawing in software");
  last = true;
  await falls("Utility");
  assert.deepEqual(switches, []);
  await falls("GPU");
  await falls("GPU");
  assert.deepEqual([switches, listeners.size], [["disable-gpu-process-crash-limit"], 0]);
  const main = readFileSync(join(here, "../src/main.ts"), "utf8");
  assert.ok(main.indexOf("\nkeepAliveAfterLastGpuFallback(app);") > 0 && main.indexOf("\nkeepAliveAfterLastGpuFallback(app);") < main.indexOf("app.whenReady()"));
});
