// Drives the isolated Demo build in a headless Chrome and films it: a cursor drawn into the page, the page's own
// frames taken over CDP's screencast with their times, and a list of named moments to cut the ad by.
import { chromium } from '/Users/hilmi/Project/Claude/X Apps/Liner Code/site/node_modules/playwright/index.mjs';
import { mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
export const BASE = 'http://localhost:5736';
export const W = (ms) => new Promise((r) => setTimeout(r, ms));
// DPR=3 films three pixels to the point, for a take the ad moves far in on.
const DPR = +(process.env.DPR ?? 2);
let browser;
const CURSOR = () => {
  if (window.top !== window) return;
  const add = () => {
    if (document.getElementById('__cur')) return;
    const c = document.createElement('div');
    c.id = '__cur';
    c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:0;height:0;transform:translate(-100px,-100px)';
    c.innerHTML = '<div id="__ring" style="position:absolute;left:-17px;top:-17px;width:34px;height:34px;border-radius:50%;border:2px solid rgba(91,150,247,.95);background:rgba(91,150,247,.22);opacity:0;transform:scale(.3)"></div>'
      + '<svg width="22" height="31" viewBox="0 0 14 20" style="position:absolute;left:-2px;top:-2px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))"><path d="M1 1 L1 16.2 L4.9 12.6 L7.7 18.9 L10.2 17.8 L7.4 11.6 L12.6 11.6 Z" fill="#0b0b0c" stroke="#fff" stroke-width="1.15" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    const s = (window.__c = window.__c || { x: -100, y: -100 });
    const put = () => { c.style.transform = `translate(${s.x}px,${s.y}px)`; };
    put();
    window.__glide = (x, y, ms) => new Promise((res) => {
      const x0 = s.x, y0 = s.y, t0 = performance.now();
      const step = (now) => { let p = Math.min(1, (now - t0) / ms); p = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; s.x = x0 + (x - x0) * p; s.y = y0 + (y - y0) * p; put(); if (now - t0 < ms) requestAnimationFrame(step); else res(); };
      requestAnimationFrame(step);
    });
    window.__jump = (x, y) => { s.x = x; s.y = y; put(); };
    window.__press = () => { const r = document.getElementById('__ring'); r.animate([{ opacity: 0.95, transform: 'scale(.3)' }, { opacity: 0, transform: 'scale(1.25)' }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' }); };
  };
  if (document.documentElement) add();
  document.addEventListener('DOMContentLoaded', add);
};
// With MOCK=1 the footage is dressed for an ad, and only the footage: the Demo agent is shown as Opus 5.5 with Claude's
// mark wherever its name or mark stands (0.3.6: the Demo's mark is Liner's two strokes in one ink, markMono),
// the Reviewer chip's "Reviewer: nobody ready" (only one model in a Demo build) reads "Reviewer", the line about the Demo's effort is left out, and the tick box that shows in a
// finding's margin on pointing is hidden, and so is the line that says the Demo is scripted (the sheet before a fix). Nothing in the app or its data changes; the runs are still the Demo's script.
const CLAUDE = JSON.parse(readFileSync(new URL('../brands.js', import.meta.url), 'utf8').replace(/^[^{]*/, '').replace(/;\s*$/, '')).claude.paths[0];
const MOCK = (claude) => {
  if (window.top !== window) return;
  const NAME = 'Opus 5.5', DEMO_MARK = 'M3.45 13.05 7.05 2.95M8.95 13.05 12.55 2.95';
  const word = (s) => s.replace(/Demo run/g, NAME).replace(/\b[Tt]he Demo\b/g, NAME).replace(/\bDemo\b/g, NAME).replace('Reviewer: nobody ready', 'Reviewer');
  const dress = (root) => {
    if (!root || !root.querySelectorAll) return;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const v = n.nodeValue;
      if (!v || !(v.includes('Demo') || v.includes('nobody ready'))) continue;
      if (v.includes('is scripted')) { const row = n.parentElement.closest('p, li'); if (row) row.style.display = 'none'; continue; }
      if (v.includes('has no Low effort')) { const box = n.parentElement.closest('p, div'); if (box) box.style.display = 'none'; continue; }
      const to = word(v);
      if (to !== v) n.nodeValue = to;
    }
    for (const e of root.querySelectorAll('[placeholder*="Demo"]')) e.setAttribute('placeholder', word(e.getAttribute('placeholder')));
    for (const path of root.querySelectorAll('svg > path:only-child')) {
      const d = path.getAttribute('d') || '';
      if (!d.startsWith(DEMO_MARK)) continue;
      const svg = path.parentNode;
      svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'currentColor'); svg.setAttribute('stroke', 'none'); svg.setAttribute('fill-rule', 'evenodd');
      path.setAttribute('d', claude);
    }
  };
  const go = () => {
    const css = document.createElement('style');
    css.textContent = '.lf-li > .lc-pane-check { display: none !important; }';
    document.head.appendChild(css);
    dress(document.body);
    new MutationObserver((list) => { for (const m of list) { if (m.type === 'characterData') { if (m.target.nodeValue && /Demo|nobody ready/.test(m.target.nodeValue)) dress(m.target.parentNode); } else if (m.type === 'attributes') dress(m.target.parentNode); else for (const n of m.addedNodes) dress(n.nodeType === 1 ? n.parentNode || n : n.parentNode); } }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'd'] });
  };
  if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
};
// The Mac shell's layout in the browser: the page marks itself data-native="mac" only inside the app (ui/index.html), and
// that is CSS alone (the sidebar's head row moves right of the traffic lights and centres on them). The rig sets it, with
// the lights' place the shell reports by default (desktop/src/main.ts lastLights: they end at x 74, centre at y 30), so the
// ad can draw the three window buttons there. NATIVE=0 films the plain browser layout.
const NATIVE = () => {
  if (window.top !== window) return;
  const put = () => { const h = document.documentElement; if (!h) return; if (h.dataset.native !== 'mac') h.dataset.native = 'mac'; h.style.setProperty('--lc-lights-x', '74px'); h.style.setProperty('--lc-lights-y', '30px'); };
  put(); document.addEventListener('DOMContentLoaded', () => { put(); new MutationObserver(put).observe(document.documentElement, { attributes: true, attributeFilter: ['data-native'] }); });
};
export async function open(w, h, extra = {}) {
  browser ??= await chromium.launch({ channel: 'chrome', args: [`--force-device-scale-factor=${DPR}`, '--hide-scrollbars'] });
  const look = { theme: 'dark', accent: 'blue', composer: 'tinted', designs: 'panel', designsAuto: true, action: 'red' };
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: DPR, colorScheme: 'dark' });
  await ctx.addInitScript((s) => { try { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); } catch {} }, { 'liner-code:look': JSON.stringify(look), 'lc:sidebar': '1', ...extra });
  await ctx.addInitScript(CURSOR);
  if (process.env.NATIVE !== '0') await ctx.addInitScript(NATIVE);
  if (process.env.MOCK) await ctx.addInitScript(MOCK, CLAUDE);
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
// The cursor: glide there, then let the page know the pointer arrived.
export async function glide(page, x, y, ms = 600) { await page.evaluate(([x, y, ms]) => window.__glide(x, y, ms), [x, y, ms]); await page.mouse.move(x, y); }
export async function click(page, x, y, ms = 600, hold = 90) { await glide(page, x, y, ms); await W(hold); await page.evaluate(() => window.__press()); await page.mouse.down(); await W(60); await page.mouse.up(); }
export async function centre(loc, fx = 0.5, fy = 0.5) { const b = await loc.boundingBox(); return [b.x + b.width * fx, b.y + b.height * fy]; }
export async function clickOn(page, loc, ms = 600, fx = 0.5, fy = 0.5) { const [x, y] = await centre(loc, fx, fy); await click(page, x, y, ms); return [x, y]; }
// Film what fn does. Frames go to dir as 00000.jpg..., with meta.json: { w, h, frames:[t], marks:{name:t} }, t in seconds from the start.
export async function record(page, dir, fn, quality = 92) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const times = []; let size = null, t0 = null;
  cdp.on('Page.screencastFrame', (f) => {
    const n = times.length; times.push(f.metadata.timestamp);
    writeFileSync(`${dir}/${String(n).padStart(5, '0')}.jpg`, Buffer.from(f.data, 'base64'));
    size ??= [f.metadata.deviceWidth, f.metadata.deviceHeight];
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  const marks = {};
  const mark = (name) => { marks[name] = Date.now() / 1000; };
  const vp = page.viewportSize();
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality, everyNthFrame: 1, maxWidth: vp.width * DPR, maxHeight: vp.height * DPR });
  await W(250);
  t0 = Date.now() / 1000; marks.start = t0;
  await fn(mark);
  marks.end = Date.now() / 1000;
  await W(250);
  await cdp.send('Page.stopScreencast');
  const base = marks.start;
  const meta = { size, n: times.length, frames: times.map((t) => +(t - base).toFixed(4)), marks: Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, +(v - base).toFixed(3)])) };
  writeFileSync(`${dir}/meta.json`, JSON.stringify(meta));
  const dur = marks.end - marks.start;
  console.log(dir.split('/').pop(), 'frames', times.length, 'in', dur.toFixed(1) + 's =', (times.length / dur).toFixed(1), 'fps; marks', JSON.stringify(meta.marks));
  return meta;
}
export const row = (p, title) => p.locator('.lc-sl-title', { hasText: title }).first();
export async function face(page, name) {
  // 0.3.6: the face switch at the sidebar's foot opens a menu of Code, Design and Security.
  await page.locator('.lc-sb-facepick').first().click({ timeout: 6000 });
  await W(500);
  await page.getByRole('menuitemradio', { name: new RegExp(name) }).click({ timeout: 5000 });
  await W(2500);
  if (name === 'Design') { await page.getByRole('button', { name: 'Start drawing' }).click({ timeout: 2500 }).catch(() => {}); await W(800); }
}
