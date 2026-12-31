/*
  What the shell gives a page that asks for something of the computer's (src/permissions.ts), and that the packed Mac app may ask for
  the microphone at all. Run with `node --test desktop/test/permissions.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mayAsk, micSettings } from "../src/permissions.ts";

const APP = "http://127.0.0.1:7317";
const file = (p: string) => readFileSync(join(import.meta.dirname, "..", p), "utf8");

test("The app's own page may hear the microphone, and a server's page in it, which is the same page", () => {
  assert.equal(mayAsk("media", `${APP}/`, APP, ["audio"]), true);
  assert.equal(mayAsk("media", APP, APP, ["audio"]), true);
  assert.equal(mayAsk("media", `${APP}/?at=srv_1`, APP, ["audio"]), true);
});

test("No page gets the camera, alone or beside the microphone, and a request that doesn't say what it wants gets nothing", () => {
  for (const media of [["video"], ["audio", "video"], ["unknown"], [undefined], []]) assert.equal(mayAsk("media", `${APP}/`, APP, media), false, String(media));
  assert.equal(mayAsk("media", `${APP}/`, APP), false);
});

test("Nothing else gets the microphone: another port, a site, or what else is served at the app's address", () => {
  for (const url of ["http://127.0.0.1:3000/", "https://example.com/", `${APP}/panel-frame`, `${APP}/dsh/x/index.html`, "about:srcdoc", "null", "", undefined]) assert.equal(mayAsk("media", url, APP, ["audio"]), false, String(url));
  assert.equal(mayAsk("media", "http://127.0.0.1:7317/", "", ["audio"]), false, "before the app's address is known");
});

test("Copy and notifications go on as before, and every other permission is still refused", () => {
  assert.equal(mayAsk("clipboard-sanitized-write", `${APP}/`, APP), true);
  assert.equal(mayAsk("notifications", APP, APP), true);
  assert.equal(mayAsk("notifications", "https://example.com", APP), false);
  for (const p of ["geolocation", "clipboard-read", "display-capture", "openExternal", "midi"]) assert.equal(mayAsk(p, `${APP}/`, APP, ["audio"]), false, p);
});

test("The packed Mac app says why it asks and is signed to be allowed, without which macOS ends it or gives silence", () => {
  assert.match(file("package.ts"), /NSMicrophoneUsageDescription: "[^"]+"/);
  assert.match(file("entitlements.mac.plist"), /<key>com\.apple\.security\.device\.audio-input<\/key>\s*<true\/>/);
  assert.match(micSettings("darwin")!, /Privacy_Microphone$/);
  assert.equal(micSettings("linux"), undefined);
});
