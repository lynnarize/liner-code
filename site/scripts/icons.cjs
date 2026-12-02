// Regenerate favicon-32.png and apple-touch-icon.png from public/brand/app-icon-dark.svg using Playwright.
// Run from site/: node scripts/icons.cjs
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const pub = path.join(__dirname, '..', 'public');
const svg = fs.readFileSync(path.join(pub, 'brand', 'app-icon-dark.svg'), 'utf8');

(async () => {
  const browser = await chromium.launch({
    executablePath: fs.existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : undefined,
    headless: true,
  });
  try {
    for (const [size, file, bg] of [
      [32, 'favicon-32.png', 'transparent'],
      [180, 'apple-touch-icon.png', '#0B0C11'],
    ]) {
      const ctx = await browser.newContext({ viewport: { width: 256, height: 256 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px;background:${bg};display:grid;place-items:center;overflow:hidden">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</div></body></html>`);
      await page.screenshot({ path: path.join(pub, file), clip: { x: 0, y: 0, width: size, height: size }, omitBackground: bg === 'transparent' });
      await ctx.close();
    }
    console.log('icons written: favicon-32.png, apple-touch-icon.png');
  } finally {
    await browser.close();
  }
})();
