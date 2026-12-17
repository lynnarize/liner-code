import { chromium } from '../../../../site/node_modules/playwright/index.mjs';
export const BASE = 'http://localhost:5786';
export const W = (ms) => new Promise((r) => setTimeout(r, ms));
// The texture is four pixels per UI point for macro shots.
const DPR = +(process.env.DPR ?? 4);
let browser;
// The Mac shell's layout in the browser: the page marks itself data-native="mac" only inside the app (ui/index.html), and
// that is CSS alone (the sidebar's head row moves right of the traffic lights and centres on them). The rig sets it, with
// the lights' place the shell reports by default (desktop/src/main.ts lastLights: they end at x 74, centre at y 30), so the
// ad can draw the three window buttons there. NATIVE=0 films the plain browser layout.
const NATIVE = () => {
  if (window.top !== window) return;
  const put = () => { const h = document.documentElement; if (!h) return; if (h.dataset.native !== 'mac') h.dataset.native = 'mac'; h.style.setProperty('--lc-lights-x', '74px'); h.style.setProperty('--lc-lights-y', '30px'); };
  put(); document.addEventListener('DOMContentLoaded', () => { put(); new MutationObserver(put).observe(document.documentElement, { attributes: true, attributeFilter: ['data-native'] }); });
};
export async function open(w, h, extra = {}, theme = 'dark') {
  browser ??= await chromium.launch({ channel: 'chrome', args: [`--force-device-scale-factor=${DPR}`, '--hide-scrollbars'] });
  const look = { theme, accent: 'blue', composer: 'tinted', designs: 'panel', designsAuto: true, action: 'red' };
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: DPR, colorScheme: theme });
  await ctx.addInitScript((s) => { try { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); } catch {} }, { 'liner-code:look': JSON.stringify(look), 'lc:sidebar': '1','lc:sb-line':'on','lc:sb-mark':'line','liner-code:sea-hello':'1','liner.design.intro':'seen','liner.ld.insp':'0', ...extra });

  if (process.env.NATIVE !== '0') await ctx.addInitScript(NATIVE);

  
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 120000 }); // a busy Mac can take a while over the dev server's many modules
  await W(3500);
  return page;
}
// Notices that pop up over Home (a newer release is out, a tool has an update) are closed before a take: they are news of the day, not the app.
export async function quiet(page) {
  await page.evaluate(() => { for (const b of document.querySelectorAll('button[aria-label]')) if (/^(Close|Dismiss|Hide)/i.test(b.getAttribute('aria-label')) && /is out|is ready|is waiting|is next/.test(b.closest('div[class]')?.parentElement?.textContent ?? '')) b.click(); });
  await W(400);
}
export const close = async () => { if (browser) await Promise.race([browser.close(), W(4000)]); process.exit(0); };
