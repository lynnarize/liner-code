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
// FAKE (open's fourth argument, for one take only): what the page is told, changed in the page and nowhere else. The app's
// fetch to the engine is wrapped: `rpc` merges fields into a method's answer ({ 'pr.status': { gh: 'ready' } }); `spend`
// answers usage.summary's totals ({ today, month }, by its days: 1 is today); `limits` puts tool limits in the event
// stream's hello and in every limits event (a window's `resetIn` is minutes from now, made resetsAt here).
const FAKE = (f) => {
  if (window.top !== window) return;
  const real = window.fetch.bind(window);
  const limits = () => (f.limits ?? []).map((t) => ({ ...t, at: Date.now(), windows: t.windows.map(({ resetIn, ...w }) => (resetIn ? { ...w, resetsAt: Date.now() + resetIn * 60000 } : w)) }));
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url ?? String(input);
    if (/\/rpc$/.test(url) && typeof init?.body === 'string') {
      let m = null; try { m = JSON.parse(init.body); } catch {}
      const said = m && f.rpc?.[m.method];
      const spend = m && m.method === 'usage.summary' && f.spend;
      if (said || spend) {
        const res = await real(input, init);
        const j = await res.clone().json().catch(() => null);
        if (!j || !j.ok) return res;
        if (said) j.result = { ...(j.result ?? {}), ...said };
        if (spend) j.result = { ...j.result, totals: { ...(j.result?.totals ?? {}), costUsd: m.params?.days === 1 ? spend.today : spend.month } };
        return new Response(JSON.stringify(j), { status: 200, headers: { 'content-type': 'application/json' } });
      }
    }
    if (f.limits && /\/events$/.test(url)) {
      const res = await real(input, init);
      if (!res.ok || !res.body) return res;
      let buf = '';
      const enc = new TextEncoder(), dec = new TextDecoder();
      const fix = (line) => { try { const e = JSON.parse(line); if (e.type === 'hello') e.snapshot.limits = limits(); else if (e.type === 'limits') e.tools = limits(); return JSON.stringify(e); } catch { return line; } };
      const body = res.body.pipeThrough(new TransformStream({
        transform(chunk, c) { buf += dec.decode(chunk, { stream: true }); let i; let outs = ''; while ((i = buf.indexOf('\n')) >= 0) { outs += fix(buf.slice(0, i)) + '\n'; buf = buf.slice(i + 1); } if (outs) c.enqueue(enc.encode(outs)); },
        flush(c) { if (buf) c.enqueue(enc.encode(fix(buf))); },
      }));
      return new Response(body, { status: res.status, headers: res.headers });
    }
    return real(input, init);
  };
};
export async function open(w, h, extra = {}, fake = null) {
  browser ??= await chromium.launch({ channel: 'chrome', args: [`--force-device-scale-factor=${DPR}`, '--hide-scrollbars'] });
  const look = { theme: 'dark', accent: 'blue', composer: 'tinted', designs: 'panel', designsAuto: true, action: 'red' };
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: DPR, colorScheme: 'dark' });
  await ctx.addInitScript((s) => { try { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); } catch {} }, { 'liner-code:look': JSON.stringify(look), 'lc:sidebar': '1', ...extra });

  if (process.env.NATIVE !== '0') await ctx.addInitScript(NATIVE);

  if (fake) await ctx.addInitScript(FAKE, fake);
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
