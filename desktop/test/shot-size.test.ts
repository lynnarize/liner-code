/*
  The picture an agent gets of a page while its session isn't on screen (main.ts, shoot), in real Electron: as large as the page itself.
  On a Mac's own screen it came out twice as wide and as tall, so a point an agent took from it for browser_click was twice as far off:
  beside what it meant, or off the page. Run with `npm test -w desktop`.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { test } from "node:test";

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

test("A picture of a page out of sight is as large as the page on a screen with twice the pixels, so a point on it is that point of the page", { skip, timeout: 60_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-shot-"));
  // The shell's main file starts the app when it is loaded, so the part that takes the picture is cut from it, from its window to its deadline.
  const main = readFileSync(join(here, "../src/main.ts"), "utf8");
  const [from, to] = [main.indexOf("async function offscreen<T>("), main.indexOf("/**\n  A design drawn out of sight")];
  assert.ok(from > 0 && to > from && main.slice(from, to).includes("const shoot = "), "shoot isn't between offscreen and look any more");
  const esbuild = require("esbuild") as typeof import("esbuild");
  const { code } = esbuild.transformSync(`module.exports = ({ BrowserWindow, isLocal, sealed, lookAt }) => {\n${main.slice(from, to)}\nreturn { shoot };\n};`, { loader: "ts", format: "cjs" });
  writeFileSync(join(dir, "shoot.cjs"), code);
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
  const r = spawnSync(electron, [join(here, "shot-size.app.cjs")], { encoding: "utf8", timeout: 50_000, env: { ...env, USER_DATA: join(dir, "data"), SHOOT: join(dir, "shoot.cjs") } });
  const shots = r.stdout.split("\n").filter((l) => l.startsWith("SHOT ")).map((l) => JSON.parse(l.slice(5)));
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr.slice(-800)}`);
  // With the looks taken round it for a page a login was filled on, and without: the same picture.
  assert.deepEqual(shots, [
    { looked: false, width: 800, height: 600, button: "f00", beside: "fff" },
    { looked: true, width: 800, height: 600, button: "f00", beside: "fff", looks: 2 },
  ]);
});
