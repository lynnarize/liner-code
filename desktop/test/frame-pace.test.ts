/*
  Moving pages side by side, in real Electron: Chromium runs the animations of every frame with no origin once for each such frame
  on the page, so four of them were drawn sixteen times a refresh and the Mac ran hot over Liner Design's canvas. With the script
  the app puts first in each (contracts/src/pace.ts) they are drawn once a refresh, or half as often when the app asks. This is
  what would show an Electron update that mends it, or one that changes the times the script goes by.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { before, test } from "node:test";

const here = import.meta.dirname;
const require = createRequire(import.meta.url);
type Case = { name: string; frames: number; error?: string; seen?: ({ ran: number[][]; held: number } | string)[]; drawn?: { frames: { n: number; again: number; ms: number }[]; screen: number; there: number } };

const electron = (() => {
  try {
    return require("electron") as string;
  } catch {
    return "";
  }
})();
const noDisplay = process.platform === "linux" && !process.env.DISPLAY;
const skip = !electron || !existsSync(electron) ? "Electron isn't installed" : noDisplay ? "no display for Electron" : false;

const cases = new Map<string, Case>();
/** How often a second each frame was drawn, and how many of those at a time it had drawn already. */
const at = (name: string) => {
  const c = cases.get(name);
  assert.ok(c?.drawn && c.drawn.frames.length === c.frames, `${name}: ${c?.error ?? "not every page said how often it was drawn"}`);
  return { ...c.drawn, rates: c.drawn.frames.map((f) => (f.n / f.ms) * 1000), again: c.drawn.frames.map((f) => f.again) };
};

before(
  () => {
    if (skip) return;
    const bundle = join(mkdtempSync(join(tmpdir(), "lc-frame-pace-")), "pace.cjs");
    const esbuild = require("esbuild") as typeof import("esbuild");
    esbuild.buildSync({ entryPoints: [join(here, "../../contracts/src/pace.ts")], bundle: true, format: "cjs", platform: "node", outfile: bundle, logLevel: "error" });
    const side = join(bundle, "../app.js");
    esbuild.buildSync({ entryPoints: [join(here, "../../ui/src/app/pace.ts")], bundle: true, format: "iife", globalName: "paceApp", outfile: side, logLevel: "error" });
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const r = spawnSync(electron, [join(here, "frame-pace.app.cjs")], { encoding: "utf8", timeout: 60_000, env: { ...env, PACE_BUNDLE: bundle, PACE_APP: side } });
    const lines = r.stdout.split("\n");
    for (const l of lines) if (l.startsWith("CASE ")) ((c: Case) => cases.set(c.name, c))(JSON.parse(l.slice(5)));
    assert.equal(r.status, 0, lines.find((l) => l.startsWith("FAILED")) ?? r.stderr.slice(-2000));
  },
  { timeout: 70_000 },
);

const opts = { skip };

test("the test can see: without the script, frames side by side are drawn again and again in the same refresh", opts, () => {
  const c = at("four without it");
  assert.ok(c.again.every((n) => n > c.screen), `drawn at a time already drawn: ${c.again.join(", ")} in ${c.screen} refreshes. If Chromium has mended this, only the slower pace is left for the script to do.`);
});

test("with it four frames side by side are each drawn once a refresh, as one alone is", opts, () => {
  for (const name of ["four with it", "one with it"]) {
    const c = at(name);
    assert.deepEqual(c.again, c.again.map(() => 0), `${name}: never twice at one time`);
    for (const r of c.rates) assert.ok(r > c.screen * 0.5, `${name}: still moving at the screen's own rate, ${r.toFixed(0)} of ${c.screen}`);
  }
});

test("each says it is there, and asked to go slower is drawn about thirty times a second", opts, () => {
  const c = at("four asked to go slower");
  assert.equal(c.there, 4);
  for (const r of c.rates) assert.ok(r > 15 && r < 46, `${r.toFixed(0)} a second`);
});

test("a page drawn smaller by zoom starts once, and only when its window is as wide as it is drawn for, in a process of its own too", opts, () => {
  const c = cases.get("zoomed, in a new process");
  assert.ok(c?.seen?.length === c?.frames, "every window said what its page saw");
  // Without the wait one in three found 448 or 0 here, and a canvas it made for its window stayed that small.
  for (const s of c!.seen!) {
    assert.ok(typeof s === "object", String(s));
    assert.equal(s.ran.length, 1, `started ${s.ran.length} times, loaded again ${s.held} times`);
    // A computer so slow that the width was late every time gets the page as it is, after the last try (ui/src/app/pace.ts).
    if (s.held <= 20) assert.deepEqual(s.ran, [[1280, 800]]);
  }
});

test("a page whose window never gets as wide as it is drawn for starts all the same, once, and isn't loaded again for ever", opts, () => {
  const s = cases.get("never as wide as it is drawn for")?.seen?.[0];
  assert.ok(typeof s === "object", String(s));
  assert.deepEqual([s.ran.length, s.held], [1, 1]);
});
