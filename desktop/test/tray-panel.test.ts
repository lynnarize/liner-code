/*
  The panel under the menu bar item (tray-panel.ts): where it goes, then in real Electron the shell as it ships, with a stub page for
  the app's: that a click opens it and another puts it away, that the item's menu opens where it can't, what it may ask of the shell,
  and that it holds nothing open. What it lists is engine/test/tray-panel.test.ts's.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { before, test } from "node:test";
import { trayFrame } from "../src/window-state.ts";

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

const cases = new Map<string, unknown>();
const at = <T,>(name: string) => {
  assert.ok(cases.has(name), `no result for "${name}"`);
  return cases.get(name) as T;
};

before(
  () => {
    if (skip) return;
    const dir = mkdtempSync(join(tmpdir(), "lc-tray-panel-"));
    const esbuild = require("esbuild") as typeof import("esbuild");
    for (const f of ["main", "preload"]) esbuild.buildSync({ entryPoints: [join(here, `../src/${f}.ts`)], bundle: true, format: "cjs", platform: "node", external: ["electron"], outfile: join(dir, `${f}.cjs`), logLevel: "error" });
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const r = spawnSync(electron, [join(here, "tray-panel.app.cjs")], { encoding: "utf8", timeout: 60_000, env: { ...env, SHELL_BUNDLE: join(dir, "main.cjs"), LINER_HOME: join(dir, "home") } });
    const lines = r.stdout.split("\n");
    for (const l of lines) if (l.startsWith("CASE ")) (({ name, v }: { name: string; v: unknown }) => cases.set(name, v))(JSON.parse(l.slice(5)));
    assert.equal(r.status, 0, lines.find((l) => l.startsWith("FAILED")) ?? r.stderr.slice(-2000));
  },
  { timeout: 70_000 },
);
const opts = { skip };

test("The panel hangs under its item, stands over one in a bar at the bottom, and never passes the screen's edge", () => {
  const mac = { x: 0, y: 32, width: 1512, height: 950 };
  assert.deepEqual(trayFrame({ x: 1000, y: 0, width: 60, height: 32 }, 400, mac), { x: 850, y: 38, width: 360, height: 400 });
  assert.equal(trayFrame({ x: 1480, y: 0, width: 30, height: 32 }, 400, mac).x, 1512 - 360 - 8, "by the right edge");
  assert.equal(trayFrame({ x: 0, y: 0, width: 30, height: 32 }, 400, mac).x, 8, "by the left edge");
  const win = { x: 0, y: 0, width: 1920, height: 1040 };
  const over = trayFrame({ x: 1700, y: 1044, width: 24, height: 32 }, 400, win);
  assert.ok(over.y + over.height <= 1040, "it covers the taskbar");
  assert.equal(over.y + over.height, trayFrame({ x: 1700, y: 1044, width: 24, height: 32 }, 600, win).y + 600, "as it grows it keeps to the bar");
  const second = trayFrame({ x: -900, y: -200, width: 40, height: 24 }, 5000, { x: -1440, y: -176, width: 1440, height: 500 });
  assert.ok(second.y >= -176 && second.y + second.height <= 324, "taller than a low screen");
  assert.ok(second.x >= -1440 && second.x + second.width <= 0, "on another screen than the item's");
});

test("A click opens the panel under the item, as tall as its page says and guarded as the app's window is", opts, () => {
  const o = at<{ menu: null; at: number[]; size: number[]; guards: boolean[]; top: boolean }>("opens");
  assert.equal(o.menu, null, "the menu opened as well");
  assert.deepEqual(o.size, [360, 300]);
  assert.deepEqual(o.at, [20 - 180, 26]);
  assert.deepEqual([o.guards, o.top], [[true, true, false], true]);
  assert.equal(at("tallest"), true);
});

test("The item's menu opens where the panel's page doesn't come, and by a right-click", opts, () => {
  const { menu, panel } = at<{ menu: string[]; panel: boolean }>("no page");
  assert.ok(menu.includes("Tides") && !panel);
  assert.deepEqual(at("right-click"), ["1 needs you", "Tides", "Keep awake while working", "Open Liner Code", "Quit Liner Code"], "what needs you is said once");
});

test("The panel may ask the shell for its own few things only, and never leaves its page", opts, () => {
  assert.deepEqual([...new Set(Object.values(at<Record<string, string>>("refused")))], ["refused"]);
  assert.deepEqual(at("stays"), { panel: true, opened: true });
});

test("What the panel opens is opened in the app's window, and the panel goes", opts, () => {
  assert.deepEqual(at("opens in the app"), { main: ["open:th_a"], panel: [], gone: true });
});

test("A click on the item while the panel is open puts it away, and so does a press anywhere else", opts, () => {
  assert.deepEqual(at("goes"), { same: false, blurred: false, again: false, windows: 2 });
});

test("A panel kept out of sight doesn't keep the app running once its window is closed", { skip: skip || (process.platform === "darwin" ? "A Mac app goes on with no window" : false) }, () => {
  assert.equal(at("holds nothing open"), true);
});
