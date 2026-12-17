// Films ad.html frame by frame into an MP4, or writes stills.
//
//   node render.mjs video out.mp4 [fps=60] [from to]   (from/to in frames, to film one part of it)
//   node render.mjs stills outdir t1 t2 ...            (seconds; PNG at 2x)
//
// Needs Google Chrome, ffmpeg, and playwright-core (taken from ../../../site/node_modules).

import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, "../../../site/"))("playwright-core");
const [mode, out, ...rest] = process.argv.slice(2);
// The sheets are WebGL textures made of the takes' pictures; Chrome only lets a page opened from a file
// use its neighbouring files that way with this switch.
const browser = await chromium.launch({ channel: "chrome", args: ["--allow-file-access-from-files"] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: mode === "stills" ? 2 : 1 });
page.on("pageerror", (e) => console.error("page error:", e.message));
await page.goto(pathToFileURL(join(here, process.env.PAGE ?? "ad.html")).href + "?capture" + (process.env.Q ? "&" + process.env.Q : ""));
await page.evaluate(() => window.ready);
await page.screenshot(); // the first capture after load can come out tiled; throw one away

if (mode === "stills") {
  mkdirSync(out, { recursive: true });
  for (const t of rest) {
    await page.evaluate((t) => window.seek(t), +t);
    const file = join(out, `t${t}.png`);
    await page.screenshot({ path: file });
    console.log(resolve(file));
  }
} else {
  const fps = +(rest[0] ?? 60);
  const total = Math.round((await page.evaluate(() => window.DURATION)) * fps);
  const from = +(rest[1] ?? 0), to = Math.min(+(rest[2] ?? total), total);
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-i", "-",
    "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", out], { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = from; i < to; i++) {
    await page.evaluate((t) => window.seek(t), i / fps);
    const buf = await page.screenshot({ type: "jpeg", quality: 97 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    if ((i - from) % 300 === 0) console.log(`frame ${i} (${from}-${to} of ${total})`);
  }
  writeFileSync(out + ".used.json", JSON.stringify(await page.evaluate(() => [...(window.__used ?? [])])));
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  console.log(resolve(out));
}
await browser.close();
