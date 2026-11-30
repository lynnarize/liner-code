// node takes.mjs <name>   films one live take of the Demo build into takes/<name>
import { open, record, glide, click, clickOn, centre, row, face, close, W } from './rec.mjs';
import { rpc } from './rpc.mjs';
import { writeFileSync, readFileSync } from 'node:fs';
const name = process.argv[2];
const out = new URL(`./takes/${name}`, import.meta.url).pathname;
const state = async () => (await rpc('state.get')).result;
const hide = (p) => p.getByRole('button', { name: 'Hide the sidebar' }).first().click({ timeout: 6000 });
const note = (o) => { const f = `${out}/meta.json`; writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), ...o })); };
const box = (p, sel, text) => p.evaluate(([sel, text]) => { const e = [...document.querySelectorAll(sel)].find((e) => !text || e.textContent.includes(text)); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }, [sel, text]);
const fbox = (page, t) => page.evaluate((t) => { const f = [...document.querySelectorAll('iframe.ld-iframe')].find((f) => f.title === t); const r = f.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, t);
async function place(page, title, w, x, y) {
  let b = await fbox(page, title);
  await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2);
  await page.keyboard.down('Control');
  for (let i = 0; i < 40 && Math.abs(b.w - w) > w * 0.03; i++) { const d = b.w < w ? (b.w < w * 0.8 ? -40 : -8) : (b.w > w * 1.2 ? 40 : 8); await page.mouse.wheel(0, d); await W(70); b = await fbox(page, title); await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2); }
  await page.keyboard.up('Control');
  await W(300);
  const c = await page.evaluate(() => { const r = document.querySelector('.ld-cv').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(c.x, c.y);
  for (let i = 0; i < 12; i++) { b = await fbox(page, title); const dx = b.x - x, dy = b.y - y; if (Math.abs(dx) < 2 && Math.abs(dy) < 2) break; await page.mouse.wheel(dx, dy); await W(160); }
  await W(500);
  return fbox(page, title);
}
const start = async (p, x, y) => { await p.mouse.move(x, y); await p.evaluate(([x, y]) => window.__jump(x, y), [x, y]); };

if (name === 'fusion') {
  const st = await state(), sample = st.projects.find((p) => p.name === 'Sample project');
  for (const t of st.threads) if (t.title === 'Fix the tide time after the last high tide') await rpc('thread.remove', { id: t.id });
  if (!st.threads.find((t) => t.title === 'New session')) await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access: 'auto', sidekick: '@demo:demo' });
  const p = await open(720, 720);
  await row(p, 'New session').click({ timeout: 6000 }); await W(1200);
  await hide(p); await W(1200);
  await start(p, 470, 330);
  await record(p, out, async (mark) => {
    await W(400);
    await clickOn(p, p.locator('textarea.lc-field').first(), 600, 0.3, 0.5); mark('focus');
    await W(200);
    await p.keyboard.type('Fix the tide time after the last high tide', { delay: 30 }); mark('typed');
    await W(250);
    await clickOn(p, p.locator('button[aria-label="Send"]').first(), 500); mark('send');
    await W(400);
    await glide(p, 600, 250, 800);
    await W(18500); mark('done');
  });
  await close();
}
if (name === 'wall') {
  const st = await state(), sample = st.projects.find((p) => p.name === 'Sample project'), harb = st.projects.find((p) => p.name === 'harbour-app');
  for (const t of st.threads) if (t.title.startsWith("Mark tomorrow's first high tide") || t.title.startsWith('Add a week view')) await rpc('thread.remove', { id: t.id });
  const o = await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access: 'ask' });
  await rpc('thread.send', { id: o.result.id, text: "Mark tomorrow's first high tide in the label" });
  await W(9000);
  const p = await open(1000, 640);
  await p.getByRole('button', { name: /^The Wall/ }).first().click({ timeout: 6000 }); await W(1000);
  await hide(p); await W(1200);
  await start(p, 700, 420);
  const h = await rpc('thread.create', { projectId: harb.id, agent: '@demo:demo', access: 'auto' });
  await rpc('thread.send', { id: h.result.id, text: 'Add a week view with the spring tides marked. Send agents to look, test and write fixtures at once.' });
  await W(1500);
  await record(p, out, async (mark) => {
    await W(700);
    const run = p.getByRole('button', { name: 'Run it' }).first();
    const [x, y] = await centre(run);
    await glide(p, x, y, 900); mark('hover');
    await W(450);
    await click(p, x, y, 10); mark('run');
    await W(7000); mark('after');
    await glide(p, 520, 300, 800);
    await W(1500);
  });
  await close();
}
if (name === 'session') {
  const p = await open(1100, 688);
  await row(p, 'Wrap round to tomorrow').click({ timeout: 6000 }); await W(1500);
  await start(p, 640, 380);
  await record(p, out, async (mark) => {
    await W(500);
    await clickOn(p, p.locator('button[aria-label="Session"]').first(), 800); mark('open');
    await W(1400);
    await glide(p, 930, 330, 900); mark('rest');
    await W(2500);
  });
  note({ panel: await box(p, '.lc-panel.lc-dockpanes') });
  await close();
}
if (name === 'point') {
  const p = await open(1000, 680);
  await face(p, 'Design');
  await p.locator('b', { hasText: 'Design a home screen' }).first().click({ timeout: 5000 }); await W(4000);
  await hide(p); await W(1200);
  const b = await place(p, 'Desktop / Today', 520, 70, 96);
  await start(p, 560, 470);
  await record(p, out, async (mark) => {
    await W(500);
    await click(p, b.x + b.w * 0.2, b.y + b.h * 0.27, 800); mark('sel');
    await W(1700);
    await clickOn(p, p.locator('.lc-panel-top button', { hasText: 'Checks' }).first(), 800); mark('checks');
    await W(700);
    await glide(p, 820, 300, 800);
    await W(1800);
  });
  note({ frame: b });
  await close();
}
if (name === 'sec') {
  const p = await open(1100, 688);
  await face(p, 'Security'); await W(1500);
  await start(p, 640, 430);
  await record(p, out, async (mark) => {
    await W(900);
    await clickOn(p, p.locator('.ls-side').getByText('Findings', { exact: true }).first(), 800); mark('findings');
    await W(1500);
    await clickOn(p, p.getByText('The station id goes into the database query as text').first(), 750, 0.4, 0.5); mark('open');
    await W(2300);
    const look = await p.evaluate(() => { const a = document.querySelector('aside.lf-x'); const e = [...a.querySelectorAll('*')].filter((e) => e.textContent.includes('Confirmed by Codex') && e.getBoundingClientRect().height < 120).sort((x, y) => y.getBoundingClientRect().height - x.getBoundingClientRect().height)[0]; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; });
    await glide(p, look ? look[0] + look[2] - 26 : 1040, look ? look[1] + look[3] + 14 : 420, 900); mark('look');
    await W(2500);
  });
  const all = await p.evaluate(() => { const a = document.querySelector('aside.lf-x'); const cands = [...a.querySelectorAll('*')].filter((e) => e.textContent.includes('Confirmed by Codex')); const e = cands.filter((e) => e.getBoundingClientRect().height < 120).sort((x, y) => y.getBoundingClientRect().height - x.getBoundingClientRect().height)[0]; const r = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }; return { panel: r(a), look: r(e) }; });
  note(all); console.log(JSON.stringify(all));
  await close();
}
if (name === 'draw') {
  const p = await open(1100, 688);
  await face(p, 'Design');
  await hide(p); await W(1200);
  await start(p, 760, 300);
  await record(p, out, async (mark) => {
    await W(500);
    await clickOn(p, p.getByPlaceholder(/say what to design/i).first(), 700, 0.3, 0.5); mark('focus');
    await W(200);
    await p.keyboard.type('Design a home screen for the tide tables', { delay: 30 }); mark('typed');
    await W(300);
    const send = p.locator('button[aria-label="Send"]').first();
    if (await send.count()) await clickOn(p, send, 500); else await p.keyboard.press('Enter');
    mark('send');
    await W(600);
    await glide(p, 735, 96, 900);
    await W(25000); mark('done');
  });
  await close();
}
