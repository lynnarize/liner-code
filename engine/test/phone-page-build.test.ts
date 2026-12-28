/*
  The phone's page as it is built (ui/vite.phone.config.ts): what the door lets run (engine/src/phone/door.ts) and a phone's line can carry.
*/
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { tmpdir } from "./temp.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const dir = mkdtempSync(join(tmpdir(), "lc-phone-page-"));
const out = join(dir, "dist-phone");
let page = "";
let files: { name: string; text: string }[] = [];
before(() => {
  // A dictionary of the test's own, so it says what goes wrong whatever the translations are.
  mkdirSync(join(dir, "id"));
  writeFileSync(join(dir, "id", "app.json"), JSON.stringify({ "Open my bots on this phone": "Buka bot saya di ponsel ini", "Waking {0}…": "Membangunkan {0}…", "Words of the app alone": "Kata aplikasi saja" }));
  execFileSync(process.execPath, [join(ROOT, "node_modules/vite/bin/vite.js"), "build", "-c", "vite.phone.config.ts", "--logLevel", "error"], { cwd: join(ROOT, "ui"), env: { ...process.env, NODE_ENV: "production", LINER_PHONE_OUT: out, LINER_WORDS_DIR: join(dir, "id") }, stdio: ["ignore", "ignore", "inherit"] });
  page = readFileSync(join(out, "phone.html"), "utf8");
  files = readdirSync(join(out, "assets")).map((name) => ({ name, text: readFileSync(join(out, "assets", name), "utf8") }));
});

test("The page is one HTML file with nothing written into it that runs or styles, and beside it only files with a hash in their name", () => {
  assert.deepEqual(readdirSync(out).sort(), ["assets", "phone.html"]);
  assert.ok(files.length >= 4);
  for (const { name } of files) assert.match(name, /^[\w.-]+-[\w-]{8}\.(?:js|css|svg)$/, "the door lets a phone keep these for a year");
  for (const [tag] of page.matchAll(/<script[^>]*>[^<]*<\/script>/g)) assert.match(tag, /<script type="module" crossorigin src="\.\/assets\/[\w.-]+\.js"><\/script>/);
  assert.doesNotMatch(page, /<style|\sstyle=|\son\w+=/);
});

test("The page asks for nothing from anywhere else, and carries no font", () => {
  assert.doesNotMatch(page, /(?:src|href)="(?!\.\/assets\/)/);
  for (const { name, text } of files.filter((f) => f.name.endsWith(".css"))) assert.doesNotMatch(text, /url\(|@import|@font-face/, name);
  // What stands in the scripts as an address: names of what a picture is made of, a message of React's, and none that is asked.
  for (const { name, text } of files.filter((f) => f.name.endsWith(".js"))) for (const [, host] of text.matchAll(/https?:\/\/([\w.-]+)/g)) assert.ok(["www.w3.org", "react.dev"].includes(host), `${name}: ${host}`);
});

test("The page is small enough for a phone's line", () => {
  const size = files.reduce((n, f) => n + gzipSync(f.text, { level: 9 }).length, gzipSync(page).length);
  // About 105 of them are the page and 32 the faces' own drawing (ui/src/app/bots/bloub), which is the app's as it is.
  assert.ok(size < 150_000, `${Math.round(size / 1000)} KB gzipped`);
});

test("In Indonesian the page's own words come as one file that is read before any that says them, and none of the app's come along", () => {
  const words = files.filter((f) => f.text.includes("Buka bot saya di ponsel ini"));
  assert.equal(words.length, 1);
  assert.match(words[0].text, /Membangunkan \{0\}…/);
  assert.doesNotMatch(words[0].text, /Kata aplikasi saja/);
  // The first script, and all it brings with it at once, know nothing of the words: they'd be looked up before the table is there.
  const first = /src="\.\/assets\/([\w.-]+)"/.exec(page)![1];
  const seen = new Set<string>();
  const walk = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const [, next] of files.find((f) => f.name === name)!.text.matchAll(/(?:import|from)\s*"\.\/([\w.-]+)"/g)) walk(next);
  };
  walk(first);
  for (const name of seen) assert.doesNotMatch(files.find((f) => f.name === name)!.text, /__LC_WORDS__/, name);
  assert.ok(files.some((f) => f.text.includes("Open my bots on this phone")), "and in English they are in the page itself");
});
