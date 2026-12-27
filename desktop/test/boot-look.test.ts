/*
  The window before the engine is up, in real Electron (boot-look.app.cjs): in the colour the app was left in, whichever side the
  system is on, and on the very first launch the setup's cover. The rules by themselves are in material.test.ts. Run with
  `npm test -w desktop`.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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

let built = "";
/** The shell where its own folders are as in the repo, with an engine beside it that never says it is ready. */
function shell() {
  if (built) return built;
  const root = mkdtempSync(join(tmpdir(), "lc-boot-look-"));
  mkdirSync(join(root, "engine/src"), { recursive: true });
  writeFileSync(join(root, "engine/src/main.ts"), 'process.stdin.on("end", () => process.exit()).resume();\n');
  const esbuild = require("esbuild") as typeof import("esbuild");
  for (const f of ["main", "preload"]) esbuild.buildSync({ entryPoints: [join(here, `../src/${f}.ts`)], bundle: true, format: "cjs", platform: "node", external: ["electron"], outfile: join(root, "desktop/dist", `${f}.cjs`), logLevel: "error" });
  return (built = join(root, "desktop/dist/main.cjs"));
}
/** One launch, with what the last one left in shell.json (none: the very first). */
function launch(kept?: object) {
  const home = mkdtempSync(join(tmpdir(), "lc-boot-home-"));
  mkdirSync(join(home, "shell"), { recursive: true });
  // Its keys were looked for before, so nothing is asked of a keychain here.
  writeFileSync(join(home, "shell/keys.json"), "{}");
  if (kept) writeFileSync(join(home, "shell/shell.json"), JSON.stringify(kept));
  const { ELECTRON_RUN_AS_NODE: _, LINER_UI_URL: __, ...env } = process.env;
  const r = spawnSync(electron, [join(here, "boot-look.app.cjs")], { encoding: "utf8", timeout: 40_000, env: { ...env, SHELL_BUNDLE: shell(), LINER_HOME: home, HOME: home, ZDOTDIR: home, SHELL: "/bin/zsh" } });
  const saw = r.stdout.split("\n").find((l) => l.startsWith("SAW "));
  assert.ok(saw, r.stderr.slice(-1500));
  return JSON.parse(saw.slice(4)) as { ground: string; says: string; seen: string; dark: boolean };
}

test("The window opens in the colour the app was left in, also when the system is on the other side of light and dark", { skip, timeout: 90_000 }, () => {
  // One of the two is always the side this computer isn't on.
  const dark = launch({ appearance: "dark", ground: "#000000", groundDark: true });
  assert.deepEqual([dark.dark, dark.ground], [true, "rgb(0, 0, 0)"]);
  const light = launch({ appearance: "light", ground: "#fbf7f0", groundDark: false });
  assert.deepEqual([light.dark, light.ground], [false, "rgb(251, 247, 240)"]);
});

test("The very first launch opens on the setup's cover, with its word there and not to be seen yet", { skip, timeout: 60_000 }, () => {
  const first = launch();
  assert.deepEqual([first.says, first.seen], ["Starting…", "0"]);
});
