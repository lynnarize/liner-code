/*
  The app's scripts are read ready compiled from its second launch on, in real Electron (code-cache.app.cjs): only that shows whether
  Chromium uses what it kept. Run with `npm test -w desktop`.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import { useCompiledCode } from "../src/code-cache.ts";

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

test("The second launch reads the page's script as the first one compiled it", { skip, timeout: 90_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-code-cache-"));
  const esbuild = require("esbuild") as typeof import("esbuild");
  esbuild.buildSync({ entryPoints: [join(here, "../src/code-cache.ts")], bundle: true, format: "cjs", platform: "node", outfile: join(dir, "code-cache.cjs"), logLevel: "error" });
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
  const launch = (port: number) => {
    const r = spawnSync(electron, [join(here, "code-cache.app.cjs")], { encoding: "utf8", timeout: 40_000, env: { ...env, USER_DATA: join(dir, "data"), BUNDLE: join(dir, "code-cache.cjs"), PORT: String(port) } });
    const said = /^READ (.*)$/m.exec(r.stdout)?.[1];
    assert.ok(said, `it ended with ${r.status ?? r.signal}: ${r.stdout}${r.stderr.slice(-600)}`);
    return JSON.parse(said) as { port: number; title: string; streamed?: boolean; ready: boolean };
  };
  // The same address both times, as the app's is: what Chromium keeps, it keeps by address.
  const first = launch(0);
  assert.deepEqual([first.title, first.ready], ["run", false]);
  const second = launch(first.port);
  assert.deepEqual(second, { port: first.port, title: "run", streamed: false, ready: true });
});

test("What Chromium was already told to leave off stays off", () => {
  const given: Record<string, string> = { "disable-features": "Vulkan" };
  useCompiledCode({ commandLine: { appendSwitch: (n, v) => void (given[n] = v), getSwitchValue: (n) => given[n] ?? "" } });
  assert.equal(given["disable-features"], "Vulkan,BackgroundResourceFetch");
});
