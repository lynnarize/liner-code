// Films ad.html frame by frame into an MP4, or writes stills.
//
//   node render.mjs video out.mp4 [fps=30] [--cut creator]
//   node render.mjs stills outdir t1 t2 ... [--cut creator]     (PNG at 2x)
//
// --cut creator films Creator mode alone, and its times start at that cut's beginning.
//
// Needs playwright-core (npm i playwright-core), Google Chrome and ffmpeg.

import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";
import { mkdirSync } from "node:fs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const cutAt = args.indexOf("--cut");
const cut = cutAt >= 0 ? args.splice(cutAt, 2)[1] : null;
const [mode, out, ...rest] = args;
const browser = await chromium.launch({ channel: "chrome" });
const scale = mode === "stills" ? 2 : 1;
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
page.on("pageerror", (e) => console.error("page error:", e.message));
await page.goto(pathToFileURL(join(here, "ad.html")).href + "?capture" + (cut ? `&cut=${cut}` : ""));
await page.evaluate(() => window.ready);
// The first capture after load can come out tiled; take one to throw away.
await page.screenshot();

if (mode === "stills") {
  mkdirSync(out, { recursive: true });
  for (const t of rest) {
    await page.evaluate((t) => window.seek(t), +t);
    const file = join(out, `t${t}.png`);
    await page.screenshot({ path: file });
    console.log(resolve(file));
  }
} else {
  const fps = +(rest[0] ?? 30);
  const duration = await page.evaluate(() => window.DURATION);
  const frames = Math.round(duration * fps);
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-i", "-",
    "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = 0; i < frames; i++) {
    await page.evaluate((t) => window.seek(t), i / fps);
    const buf = await page.screenshot({ type: "jpeg", quality: 95 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    if (i % 150 === 0) console.log(`frame ${i}/${frames}`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  console.log(resolve(out));
}
await browser.close();
