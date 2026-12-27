/*
  The 2026-12-04 speed pass, the desktop shell's launch: the engine starts before Electron is ready, beside the window's
  start rather than after it, and gets its token and keys over stdin once the keys can be read. Run with
  `node --test desktop/test/polish-speed.test.ts`.
*/
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { test } from "node:test";

const until = async (ok: () => boolean, ms = 5000) => {
  for (const end = Date.now() + ms; !ok(); ) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};

test("The engine starts while its keys are still being read, and its first stdin line brings the token and the keys once they are", { timeout: 20_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "lc-keys-later-"));
  process.env.LINER_HOME = home;
  const { Engine } = await import("../src/engine.ts");
  const script = join(home, "engine.mjs");
  const started = join(home, "started");
  const line = join(home, "line");
  // A stand-in engine: it says it has started, waits for its first stdin line as the real one does, keeps it, and is ready.
  writeFileSync(script, `import { writeFileSync } from "node:fs"; import { createInterface } from "node:readline"; writeFileSync(${JSON.stringify(started)}, "x"); const rl = createInterface({ input: process.stdin }); rl.once("line", (l) => { writeFileSync(${JSON.stringify(line)}, l); process.stdout.write("LINER_READY " + JSON.stringify({ port: 4242 }) + "\\n"); });\n`);
  const e = new Engine();
  let read: (k: Record<string, string>) => void = () => {};
  const keys = new Promise<Record<string, string>>((r) => (read = r));
  const ready = new Promise<number>((r) => (e.onReady = r));
  e.start({ engine: script, ui: home }, { PATH: process.env.PATH }, keys);
  try {
    await until(() => existsSync(started));
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(existsSync(line), false, "the engine was handed its line before the keys were read");
    read({ anthropic: "sk-test" });
    assert.equal(await ready, 4242);
    const said = JSON.parse(readFileSync(line, "utf8")) as { token: string; keys: Record<string, string> };
    assert.equal(said.token, e.token);
    assert.deepEqual(said.keys, { anthropic: "sk-test" });
  } finally {
    await e.stop();
  }
});

test("The shell starts the engine before Electron is ready and reads the keys before it makes the window", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  const ready = main.indexOf("void app.whenReady().then(async () => {");
  const start = main.indexOf("engine.start(enginePaths,");
  assert.ok(ready > 0 && start > 0, "the launch is not where it was looked for");
  assert.ok(start < ready, "the engine is still started inside whenReady, after Electron and the window");
  assert.doesNotMatch(main.slice(start - 400, start), /await keys\.all/, "the engine still waits for the keys before it starts");
  const body = main.slice(ready, main.indexOf("\n});", ready));
  assert.ok(body.indexOf("keys.all()") >= 0 && body.indexOf("keys.all()") < body.indexOf("createWindow()"), "the keys are read after the window is made, so the engine waits on the window");
});
