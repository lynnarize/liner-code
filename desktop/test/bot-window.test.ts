/*
  A bot's chat in a window of its own, in real Electron: the shell as it ships (main.ts and preload.ts, bundled for the test) on a
  throwaway home, with a stub page for the app's. What the source alone can't show: that a second press brings the same window
  forward, that it is guarded as the app's own is, whom its notices and commands reach, and what closes with what.
  The rules by themselves are in window-state.test.ts.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";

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
    const dir = mkdtempSync(join(tmpdir(), "lc-bot-window-"));
    const esbuild = require("esbuild") as typeof import("esbuild");
    for (const f of ["main", "preload"]) esbuild.buildSync({ entryPoints: [join(here, `../src/${f}.ts`)], bundle: true, format: "cjs", platform: "node", external: ["electron"], outfile: join(dir, `${f}.cjs`), logLevel: "error" });
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const r = spawnSync(electron, [join(here, "bot-window.app.cjs")], { encoding: "utf8", timeout: 90_000, env: { ...env, SHELL_BUNDLE: join(dir, "main.cjs"), LINER_HOME: join(dir, "home") } });
    const lines = r.stdout.split("\n");
    for (const l of lines) if (l.startsWith("CASE ")) (({ name, v }: { name: string; v: unknown }) => cases.set(name, v))(JSON.parse(l.slice(5)));
    assert.equal(r.status, 0, lines.find((l) => l.startsWith("FAILED")) ?? r.stderr.slice(-2000));
  },
  { timeout: 100_000 },
);
const opts = { skip };

test("a bot's window opens once, small and named for it, and a second press brings it forward", opts, () => {
  assert.deepEqual(at("one a bot"), { windows: 2, forward: true, title: "cove", size: [480, 760], min: [380, 420] });
  const [a, b, n] = at<[{ no?: string }, { no?: string }, number]>("bad ids");
  assert.ok(a.no && b.no && n === 1, "an id that is no id made a window");
});

test("it is guarded as the app's own window is, and never leaves the app's page", opts, () => {
  const g = at<{ main: object; bot: object; node: string; bridge: string }>("the same guards");
  assert.deepEqual(g.bot, g.main);
  assert.deepEqual(g.bot, { contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, webSecurity: true });
  assert.equal(g.node, "undefinedundefined");
  assert.equal(g.bridge, "function");
  // A link opens in the person's browser when they press it, in the bot's window as in the app's own, and nothing does without a press.
  assert.deepEqual(at("stays"), { bot: "cove", unpressed: [], inBot: ["https://example.com/x"], inMain: ["https://example.com/x"], windows: 2 });
});

test("a page the window shows opens the person's browser only on their press inside that page, however often it tries", opts, () => {
  assert.deepEqual(at("pages"), { alone: [], app: [], second: ["https://example.com/two"] });
});

test("what it asks for is done in the app's own window, which comes forward, and only the few things it may ask", opts, () => {
  assert.deepEqual(at("asks the app"), { main: ["open:th_work"], bot: [], forward: true });
});

test("its own chat's news makes no notice while it is in front, other news does, and a notice's press goes to the window that has the chat", opts, () => {
  assert.deepEqual(at("notices"), { notes: ["Other", "Cove"], forward: true, main: 1 });
});

test("closing it leaves the app, and closing the app's window beside it hides that one on a Mac, never the last way back in", opts, () => {
  assert.deepEqual(at("the app stays"), { still: true, hid: process.platform === "darwin" ? 1 : 0, main: true, bot: true });
  assert.deepEqual(at("on its own"), { aside: [26, 26], size: [true, true], main: true, pilot: true, windows: 2 });
  assert.equal(at("again"), true);
});
