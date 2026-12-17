// node still.mjs <page.html?query> out.png [t]   one frame of a page of the film, for looking at.
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, "../../../site/"))("playwright-core");
const [pg, out, t = "0"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--allow-file-access-from-files"] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 0.5 });
page.on("pageerror", (e) => console.error("page error:", e.message));
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.error(m.type(), m.text().slice(0, 600)); });
const [file, query = ""] = pg.split("?");
await page.goto(pathToFileURL(join(here, file)).href + "?capture&" + query);
await page.evaluate(() => window.ready);
await page.screenshot();
const t0 = Date.now();
for (const [i, tt] of t.split(",").entries()) { await page.evaluate((t) => window.seek(t), +tt); await page.screenshot({ path: t.includes(",") ? out.replace(".png", `-${i}.png`) : out }); }
console.log("drawn in", Date.now() - t0, "ms");
await browser.close();
