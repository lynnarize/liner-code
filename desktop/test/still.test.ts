/*
  The Library's still picture of a page (main.ts still, still.ts), in real Electron: the page draws by a script from a file beside it,
  as a three.js scene does, its picture has what the script drew, and the page is gone afterwards, so nothing of it runs on. While it
  is taken the page reaches its own folder and nothing else of this computer. Run with `npm test -w desktop`.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import { headerOf, LIBRARY_HOSTS, mayLoad, stillHeaders, turnedAway } from "../src/still.ts";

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
const HOME = "http://127.0.0.1:5000/a/index.html";

test("A page pictured for the Library loads from its own folder and the hosts of published libraries, and from nowhere else", () => {
  for (const url of ["http://127.0.0.1:5000/a/main.js", "https://unpkg.com/three@0.170.0/build/three.module.js", "https://fonts.gstatic.com/s/inter.woff2", "data:image/png;base64,AA", "blob:http://127.0.0.1:5000/1"]) assert.equal(mayLoad("page", HOME, url), true, url);
  for (const url of ["http://127.0.0.1:7317/rpc", "http://localhost:5000/a/main.js", "https://example.com/x.js", "https://unpkg.com.example.com/x.js", "https://unpkg.com:8443/x.js", "http://unpkg.com/x.js", "ws://127.0.0.1:5000/", "wss://unpkg.com/", "file:///etc/passwd", "nonsense"]) assert.equal(mayLoad("page", HOME, url), false, url);
  assert.equal(mayLoad("page", HOME, "https://unpkg.com/x", "POST"), false, "a page sends something out");
});

test("A design pictured for the Library loads from the web as on the canvas, never from another address of this computer, and has no origin", () => {
  assert.equal(mayLoad("design", HOME, "https://images.example.com/a.jpg"), true);
  assert.equal(mayLoad("design", HOME, "http://127.0.0.1:7317/rpc"), false);
  assert.deepEqual(stillHeaders("design", HOME, { type: "text/html", frame: "main" }), { "content-security-policy": ["sandbox allow-scripts"] });
  // A page's WebRTC is held by the allowlist, which names its own address and those hosts.
  const [list] = stillHeaders("page", HOME, { type: "text/html", frame: "main" })["connection-allowlist"];
  assert.ok(list.startsWith('("http://127.0.0.1:5000/*" ') && [...LIBRARY_HOSTS].every((h) => list.includes(`"https://${h}/*"`)), list);
});

test("All that can run in a page pictured for the Library is held to its places, and a file to download is let nowhere near it", () => {
  const list = (type: string | undefined, frame?: "main" | "sub") => "connection-allowlist" in stillHeaders("page", HOME, { type, frame });
  for (const type of ["text/html; charset=utf-8", "application/xhtml+xml", "image/svg+xml"]) assert.equal(list(type, "sub"), true, type);
  for (const type of ["text/javascript", "text/plain", undefined]) assert.equal(list(type), true, `a worker's file, ${type}`);
  // Electron 44 ends with that header on a download.
  for (const type of ["application/zip", "application/octet-stream", "image/png", undefined]) assert.equal(list(type, "main"), false, type);
  assert.equal(turnedAway({ type: "text/html", disposition: "attachment; filename=a.html", frame: "main" }), true);
  assert.equal(turnedAway({ type: undefined, frame: "sub" }), true, "a page that doesn't say it is one");
  assert.equal(turnedAway({ type: undefined, frame: undefined }), false);
  assert.equal(turnedAway({ type: "text/html", disposition: "inline", frame: "main" }), false);
  assert.equal(headerOf({ "Content-Type": ["text/html"] }, "content-type"), "text/html");
});

test("A page's still picture has what its script drew, the page reaches nothing but its folder, and it is gone once pictured", { skip, timeout: 60_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "lc-still-"));
  // The shell's main file starts the app when it is loaded, so the parts that take the picture are cut from it.
  const main = readFileSync(join(here, "../src/main.ts"), "utf8");
  const cut = (from: string, to: string) => {
    const [a, b] = [main.indexOf(from), main.indexOf(to)];
    assert.ok(a > 0 && b > a, `${from} isn't before ${to} any more`);
    return main.slice(a, b);
  };
  const code = [cut("async function offscreen<T>(", "/** What an agent's screenshot shows"), cut("const stuck = (w: BrowserWindow)", "/**\n  A design drawn out of sight"), cut("let stills: Promise<unknown>", "/** A sign-in page of the web")].join("\n");
  const esbuild = require("esbuild") as typeof import("esbuild");
  writeFileSync(join(dir, "still.cjs"), esbuild.transformSync(`module.exports = ({ BrowserWindow, session, isLocal, sealed, mayLoad, stillHeaders, headerOf, turnedAway }) => {\n${code}\nreturn { still };\n};`, { loader: "ts", format: "cjs" }).code);
  writeFileSync(join(dir, "rules.cjs"), esbuild.transformSync(readFileSync(join(here, "../src/still.ts"), "utf8"), { loader: "ts", format: "cjs" }).code);
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
  const r = spawnSync(electron, [join(here, "still.app.cjs")], { encoding: "utf8", timeout: 50_000, env: { ...env, USER_DATA: join(dir, "data"), STILL: join(dir, "still.cjs"), RULES: join(dir, "rules.cjs") } });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr.slice(-800)}`);
  const said = r.stdout.split("\n").filter((l) => l.startsWith("STILL ")).map((l) => JSON.parse(l.slice(6)));
  assert.deepEqual(said, [
    // Two pixels for each of the page's, so it is sharp when opened large.
    { kind: "page", width: 1280, height: 800, drawn: "f00", folder: true, outside: 0, windows: 0, ran: 0 },
    // With no origin a design draws the same, and can't read a file of the folder.
    { kind: "design", width: 1280, height: 800, drawn: "f00", folder: false, outside: 0, windows: 0, ran: 0 },
    // One that sends itself to a file, and one that makes a file and prints: no picture is needed of them, only that nothing ends or asks.
    { kind: "leaves", ended: true, quick: true, saves: 0 },
    { kind: "makes", ended: true, quick: true, saves: 0 },
    { kind: "missing", error: "That page isn't there any more." },
  ]);
});
