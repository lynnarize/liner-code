/*
  A bot's chat in a window of its own, in real Electron: the shell as it ships (main.ts and preload.ts, bundled for the test) on a
  throwaway home, with a stub page for the app's. What the source alone can't show: that a second press brings the same window
  forward, that it is guarded as the app's own is, whom its notices and commands reach, and what closes with what.
  The rules by themselves are in window-state.test.ts.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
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

test("Keeping this computer awake is one switch, Settings': off there nothing is held, and the menu bar item's tick is that switch", opts, () => {
  const awake = ["prevent-app-suspension"];
  assert.deepEqual(at("awake"), { off: [], on: awake, idle: [], ticks: [[true, { keepAwake: false }], [false, { keepAwake: true }]] });
});

test("the switch the menu bar item used to have, turned off there, is off in Settings from the first launch on, once", async () => {
  const main = readFileSync(join(here, "../src/main.ts"), "utf8");
  const from = main.indexOf("function carryKeepAwake() {");
  const carry = main.slice(from, main.indexOf("\n}\n", from) + 2);
  const goes = async (keepAwake: boolean | undefined, answers = true) => {
    const prefs = { port: 1, ...(keepAwake === undefined ? {} : { keepAwake }) };
    const said: unknown[] = [];
    let saves = 0;
    new Function("prefs", "savePrefs", "engineRpc", `${carry}\ncarryKeepAwake();`)(prefs, () => saves++, (m: string, p: unknown) => (said.push([m, p]), answers ? Promise.resolve() : Promise.reject(new Error("no"))));
    await new Promise((r) => setImmediate(r));
    return { said, kept: "keepAwake" in prefs, saves };
  };
  assert.deepEqual(await goes(false), { said: [["settings.save", { keepAwake: false }]], kept: false, saves: 1 });
  assert.deepEqual(await goes(false, false), { said: [["settings.save", { keepAwake: false }]], kept: true, saves: 0 }, "an engine that didn't answer loses the choice");
  assert.deepEqual(await goes(true), { said: [], kept: false, saves: 1 });
  assert.deepEqual(await goes(undefined), { said: [], kept: false, saves: 0 });
  assert.match(main, /engine\.onReady = \(port\) => \{\s*tellPower\(\);\s*carryKeepAwake\(\);/, "nothing carries it over");
});

test("the shell keeps the mode and what the page is painted on, with the side that is on, for its next launch", opts, () => {
  assert.deepEqual(at("look kept"), { dark: { appearance: "dark", material: "solid", ground: "#000000", groundDark: true }, light: { appearance: "light", material: "solid" }, system: "none" });
});

test("with two windows of the app open a notice comes once, and still comes when either closes", opts, () => {
  const { together, after } = at<{ together: number; after: number }>("one notice");
  assert.deepEqual({ together, after }, { together: 1, after: 1 });
});

test("a server's page tells its news from whichever window it is open in, a bot's own too, and once where two show it", opts, () => {
  const { page, shared } = at<{ page: number; shared: number }>("one notice");
  assert.equal(page, 2, "a bot on your server that finished says nothing when its page is open anywhere but the window last in front");
  assert.equal(shared, 1);
  // The page says which news is its own (bots/ServerPage.tsx); what every window hears is told by one of them.
  const ui = (f: string) => readFileSync(join(here, "../../ui/src/app", f), "utf8");
  assert.match(ui("bots/ServerPage.tsx"), /m\.liner === "notice" && [^\n]*bridge\.notify\(tr\(m\.title, "EngineEvent\.title"\), askTitle\(tr\(m\.body, "EngineEvent\.body"\)\), undefined, true\);/);
  assert.match(ui("bridge.ts"), /call\("notify", \{ title, body, threadId, own \}\)/);
});
