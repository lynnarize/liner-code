// Draws the link preview picture (1200 x 630) from the redesigned site's own assets:
// new L/ translucent ribbon mark, self-hosted Instrument Sans + Geist Mono, and v0.3.5 face-code-dark.webp.
// Run from site/: node scripts/og.mjs public/og-4.png
import { chromium } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';

const out = process.argv[2] ?? 'public/og-4.png';
const b64 = (p, t) => 'data:' + t + ';base64,' + readFileSync(new URL(p, import.meta.url)).toString('base64');
const shot = b64('../public/shots/face-code-dark.webp', 'image/webp');
const fontSans = b64('../public/fonts/instrument-sans.woff2', 'font/woff2');
const fontMono = b64('../public/fonts/geist-mono-500.woff2', 'font/woff2');
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:'Instrument Sans';src:url(${fontSans}) format('woff2');font-weight:400 700;}
@font-face{font-family:'Geist Mono';src:url(${fontMono}) format('woff2');font-weight:500;}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:#050608;color:#f5f6f8;font-family:'Instrument Sans',sans-serif;position:relative;overflow:hidden;display:grid;grid-template-columns:460px 1fr;align-items:center;padding:0 54px;gap:40px}
.glow{position:absolute;inset:0;background:radial-gradient(680px 380px at 78% 42%,rgba(0,85,255,.26),transparent 70%),radial-gradient(420px 260px at 22% 84%,rgba(255,54,41,.10),transparent 70%);pointer-events:none}
.left{position:relative;z-index:2;display:flex;flex-direction:column;align-items:flex-start;gap:18px}
.brand{display:flex;align-items:center;gap:11px;font-size:20px;font-weight:600;letter-spacing:-.025em}
.tag{display:inline-flex;align-items:center;gap:8px;font-family:'Geist Mono',monospace;font-size:12px;color:rgba(245,246,248,.62)}
.pill{background:#0055ff;color:#fff;padding:3px 7px;font-size:11px}
h1{font-size:50px;line-height:54px;font-weight:500;letter-spacing:-.032em}
.rule{width:100%;height:1px;background:rgba(255,255,255,.12);position:relative}
.rule::before{content:'';position:absolute;top:0;left:0;width:12px;height:2px;background:#ff3629}
p{font-size:18px;line-height:27px;color:rgba(245,246,248,.66)}
.frame{position:relative;z-index:2;border:1px solid rgba(255,255,255,.14);background:#0e1014;box-shadow:0 30px 80px rgba(0,0,0,.78)}
.frame::before{content:'';position:absolute;top:-1px;left:-1px;width:12px;height:2px;background:#ff3629;z-index:4}
.frame img{width:100%;height:auto;display:block}
</style></head><body>
<div class="glow"></div>
<div class="left">
  <div class="brand">
    <svg width="28" height="28" viewBox="0 0 64 64" fill="none"><g transform="translate(32 32) skewX(-22) translate(-32 -32)"><path d="M17.6 12H22.9A2.6 2.6 0 0 1 25.5 14.6V40A1.5 1.5 0 0 0 27 41.5H46.4A2.6 2.6 0 0 1 49 44.1V49.4A2.6 2.6 0 0 1 46.4 52H18A3 3 0 0 1 15 49V14.6A2.6 2.6 0 0 1 17.6 12Z" fill="#fff"/><rect x="30.5" y="12" width="10.5" height="40" rx="2.6" fill="#2e77ff" fill-opacity=".9"/></g></svg>
    <span>Liner Code</span>
  </div>
  <div class="tag"><span class="pill">${pkg.version}</span><span>linercode.dev · MIT</span></div>
  <h1>One desktop app for every coding agent.</h1>
  <div class="rule"></div>
  <p>Live Design canvas, cross-maker Security &amp; Review, and self-extending Workshop.</p>
</div>
<div class="frame"><img src="${shot}"></div>
</body></html>`;

const browser = await chromium.launch({
  executablePath: existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : undefined,
  headless: true,
});
try {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })).newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  await page.screenshot({ path: out });
  console.log('OG written:', out);
} finally {
  await browser.close();
}
