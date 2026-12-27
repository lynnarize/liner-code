/*
  A server's page is a frame of the window's (ui/src/app/place.ts), and what it draws is the word of a server that may not be what it
  was. The window lends that one frame where the engine is and a door of the shell of its own (ui/index.html, preload.ts `page`), which
  does only what is on a short list (window-state.ts PAGE_CALLS); every other frame gets nothing. The first test is in real Electron.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import { leavesItsPlace, PAGE_CALLS } from "../src/window-state.ts";

const here = import.meta.dirname;
const require = createRequire(import.meta.url);
const electron = (() => {
  try {
    return require("electron") as string;
  } catch {
    return "";
  }
})();
const skip = !electron || !existsSync(electron) ? "Electron isn't installed" : process.platform === "linux" && !process.env.DISPLAY ? "no display for Electron" : false;

test("A server's page in the window's frame is lent the engine's address and its own door to the shell, loads nothing of another address here, and no other frame of the app's page is lent anything", { skip, timeout: 60_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-server-page-"));
  const preload = join(dir, "preload.cjs");
  (require("esbuild") as typeof import("esbuild")).buildSync({ entryPoints: [join(here, "../src/preload.ts")], bundle: true, format: "cjs", platform: "node", external: ["electron"], outfile: preload, logLevel: "error" });
  const r = spawnSync(electron, [join(here, "server-page.app.cjs")], { encoding: "utf8", timeout: 50_000, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, USER_DATA: join(dir, "data"), INDEX_HTML: join(here, "../../ui/index.html"), PRELOAD: preload } as NodeJS.ProcessEnv });
  const line = r.stdout.split("\n").find((l) => l.startsWith("{"));
  assert.ok(line, `no answer from the page: ${r.stderr.slice(-400)}`);
  const got = JSON.parse(line) as { at: string; lent: { base: string; token: string }; shell: string; call: { door: string; method: string; main: boolean }; tried: string; others: string[][]; seen: string[]; ran: boolean };
  assert.equal(got.at, "?at=srv_1");
  assert.equal(got.lent.base, "http://engine");
  assert.equal(got.lent.token, "the-token");
  assert.equal(got.shell, "electron", "it wears the shell's look");
  assert.deepEqual(got.call, { door: "liner:page", method: "openExternal", main: true }, "by its own door, never the app's");
  assert.deepEqual(got.others, [["undefined", "undefined"], ["undefined", "undefined"]], "the Browser's frame, and one with no server");
  assert.equal(got.tried, "refused");
  assert.deepEqual(got.seen, [], "no picture, page, script, style or call of another address on this Mac");
  assert.equal(got.ran, false, "and no script written into the page");
});

test("The shell does for a server's page only what its list names, and no picture, address, file, folder, key or window is on it", () => {
  const main = readFileSync(join(here, "../src/main.ts"), "utf8");
  const door = main.slice(main.indexOf('ipcMain.handle("liner:page"'));
  assert.match(door.slice(0, door.indexOf("\n});")), /if \(!PAGE_CALLS\.has\(str\(method\)\)\) return \{ ok: false/);
  const all = [...main.slice(main.indexOf("async function handle(")).matchAll(/^ {4}case "(\w+)":/gm)].map((m) => m[1]);
  assert.ok(all.length > 20 && all.includes("shotPage"), "the shell's calls were read");
  assert.deepEqual(all.filter((m) => PAGE_CALLS.has(m)), ["haptic"]);
});

test("A server's page stays that server's: a link in it never turns its frame into another server's or a page on this Mac", () => {
  const ours = (u: string) => new URL(u).origin === "http://127.0.0.1:7317";
  const at = (id: string) => `http://127.0.0.1:7317/?at=${id}`;
  assert.equal(leavesItsPlace(at("srv_1"), at("srv_1"), ours), false);
  for (const to of [at("srv_2"), "http://127.0.0.1:7317/", "http://localhost:5173/", "https://example.com/", "about:blank"]) assert.equal(leavesItsPlace(at("srv_1"), to, ours), true, to);
  assert.equal(leavesItsPlace("http://localhost:5173/", "http://localhost:5173/next", ours), false, "a page in the Browser goes on as before");
  assert.equal(leavesItsPlace("about:blank", at("srv_1"), ours), false, "its first load");
});

test("A mail link in a server's page goes to the mail app by the way every other one does, on a press in that page, and nothing else of it leaves", () => {
  const main = readFileSync(join(here, "../src/main.ts"), "utf8");
  const at = main.indexOf("if (!e.isMainFrame && leavesItsPlace(");
  const part = main.slice(at, main.indexOf("return;\n", at));
  assert.match(part, /e\.preventDefault\(\);[\s\S]*if \(\/\^mailto:\/i\.test\(e\.url\)\) goOut\(e\.url, \{ frame: e\.frame\?\.frameTreeNodeId \?\? -1 \}\);/);
  assert.match(main, /setWindowOpenHandler\(\(\{ url, referrer \}\) => \{\n\s*if \(\/\^\(https\?\|mailto\):\/i\.test\(url\)\) goOut\(url,/);
});
