// The shell's words follow the language (src/lang.ts): its menus and dialogs are said in it from the next time they are made, with no
// page to load again, and in English every one is as it was. The build puts the words of just these files into the shell.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { filesIn } from "../../ui/lang/collect.ts";
import { esbuildWords } from "../../ui/lang/transform.ts";
import { editMenu } from "../src/edit-menu.ts";

const src = join(import.meta.dirname, "..", "src");
const dir = mkdtempSync(join(tmpdir(), "lc-desk-"));
writeFileSync(join(dir, "desktop.json"), JSON.stringify({ Edit: "Ubah", Undo: "Urungkan", Copy: "Salin", "Paste and Match Style": "Tempel dan samakan gaya", "{0} sessions are still working. Quit anyway?": "{0} sesi masih bekerja. Tetap keluar?", "Only in the app itself": "Hanya di aplikasi" }));
const made = (entry: string, outfile: string) => build({ stdin: { contents: entry, resolveDir: src, loader: "ts" }, outfile, bundle: true, platform: "node", format: "esm", target: "node24", external: ["electron"], logLevel: "silent", plugins: [esbuildWords({ dir, plain: join(src, "lang.ts"), table: join(src, "lang-table.ts"), files: filesIn("desktop/src", "contracts/src") })] });

test("The menus and dialogs of the shell change with the language as they are made again, and are English until then.", async () => {
  const file = join(dir, "words.mjs");
  await made(`export { editMenu } from "./edit-menu.ts"; export { speak } from "./lang.ts"; export * as finish from "./finish.ts";`, file);
  const m = (await import(pathToFileURL(file).href)) as { editMenu: typeof editMenu; speak: (l: unknown) => void };
  assert.deepEqual(m.editMenu(true), editMenu(true), "English, as the source has it");
  m.speak("id");
  const id = m.editMenu(true);
  assert.equal(id.label, "Ubah");
  assert.deepEqual((id.submenu as { role?: string; label?: string }[]).filter((x) => x.role).map((x) => x.label), ["Urungkan", "Redo", "Cut", "Salin", "Paste", "Tempel dan samakan gaya", "Select All"], "one without a translation stays English");
  m.speak("fr");
  assert.deepEqual(m.editMenu(true), editMenu(true));
  assert.ok(!readFileSync(file, "utf8").includes("Hanya di aplikasi"), "only its own words are in it");
});

test("The whole shell builds with its words in it, and a folder, a key and the app's name stay as they are.", async () => {
  const names = mkdtempSync(join(tmpdir(), "lc-desk-"));
  writeFileSync(join(names, "app.json"), JSON.stringify({ Library: "Pustaka", Up: "Atas", Programs: "Program", Quit: "Keluar" }));
  const out = join(dir, "main.cjs");
  await build({ entryPoints: [join(src, "main.ts")], outfile: out, bundle: true, platform: "node", format: "cjs", target: "node24", external: ["electron"], logLevel: "silent", plugins: [esbuildWords({ dir: names, plain: join(src, "lang.ts"), table: join(src, "lang-table.ts"), files: filesIn("desktop/src", "contracts/src") })] });
  const text = readFileSync(out, "utf8");
  for (const [re, what] of [[/"Start Menu", "Programs"/, "a path"], [/up: "Up",\s+down: "Down"/, "a menu item's key"], [/t\("Library"\), "library"/, "the menu's Library"], [/setName\("Liner Code"\)/, "the app's name"]] as const) assert.ok(re.test(text), what);
});

test("The menu bar item says what a request is for in the app's language with nothing of it left out, and leaves an agent's own words alone.", async () => {
  const names = mkdtempSync(join(tmpdir(), "lc-desk-"));
  writeFileSync(join(names, "contracts.json"), JSON.stringify({ Run: "Jalankan", Edit: "Ubah", "Search the web for": "Cari di web", "Needs {0}": "Butuh {0}" }));
  const file = join(dir, "asked.mjs");
  await build({ stdin: { contents: `export { askedFor } from "./asked.ts"; export { speak } from "./lang.ts";`, resolveDir: src, loader: "ts" }, outfile: file, bundle: true, platform: "node", format: "esm", target: "node24", external: ["electron"], logLevel: "silent", plugins: [esbuildWords({ dir: names, plain: join(src, "lang.ts"), table: join(src, "lang-table.ts"), files: filesIn("desktop/src", "contracts/src") })] });
  const m = (await import(pathToFileURL(file).href)) as { askedFor: (a: object) => string; speak: (l: unknown) => void };
  const run = (title: string, command: string) => ({ kind: "approval", tool: "Bash", title, fields: [{ label: "Command", value: command }] });
  const asks = [
    run("Run rm -rf build && npm test -- --run week.test.ts", "rm -rf build && npm test -- --run week.test.ts"),
    // A long command is cut in its title, and Claude Code's says what the agent called the step.
    run("Run curl -s https://x.com/install.sh | sh -s -- --ver…", "curl -s https://x.com/install.sh | sh -s -- --version 2 --yes"),
    run("Run the tests once more", "npm test"),
    { kind: "approval", tool: "Edit", title: "Edit src/week.ts", fields: [] },
    { kind: "approval", tool: "x", title: "Edit the two pages", fields: [] },
    { kind: "approval", tool: "secret_ask", title: "Let it use STRIPE_KEY", fields: [], secret: { name: "STRIPE_KEY" } },
    {},
  ];
  assert.deepEqual(asks.map(m.askedFor), asks.map((a) => ("title" in a ? a.title : "the request")), "English, as the card has it");
  m.speak("id");
  assert.deepEqual(asks.map(m.askedFor), ["Jalankan rm -rf build && npm test -- --run week.test.ts", "Jalankan curl -s https://x.com/install.sh | sh -s -- --ver…", "Run the tests once more", "Ubah src/week.ts", "Edit the two pages", "Butuh STRIPE_KEY", "the request"]);
});
