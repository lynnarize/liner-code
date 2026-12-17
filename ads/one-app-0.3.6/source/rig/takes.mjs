// node takes.mjs <name>   films one slow take of the isolated 0.3.6 Demo build into rig/takes/<name>: `ask`, `live`, `sec` or `faces`.
// The window is 1040 by 650, filmed at 2x: smaller than the room ad's takes, so the app stands larger in the ad's window.
// Nothing hurries here: the typing and the pointer go at an easy pace, since the ad plays these near their real speed.
// Film with MOCK=1 so the Demo reads as Opus 5.5 (rec.mjs).
import { open, record, glide, click, clickOn, centre, close, quiet, face, W } from './rec.mjs';
import { rpc } from './rpc.mjs';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
const name = process.argv[2];
const out = fileURLToPath(new URL(`./takes/${name}`, import.meta.url));
const VW = 1040, VH = 650;
const state = async () => (await rpc('state.get')).result;
const start = async (p, x, y) => { await p.mouse.move(x, y); await p.evaluate(([x, y]) => window.__jump(x, y), [x, y]); };
const drop = async (st, begins) => { for (const t of st.threads) if (begins.some((b) => t.title.startsWith(b))) await rpc('thread.remove', { id: t.id }); };
const until = async (test, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await test()) return true; await W(120); } return false; };
const threadOf = async (begins) => (await state()).threads.find((t) => t.title.startsWith(begins));
// The sample's tides.js back as committed, so the Demo's fix has something to change.
const cleanSample = async () => { const s = (await state()).projects.find((x) => x.id === 'pr_mxet725a00oizr'); execSync('git checkout -- src/tides.js', { cwd: s.path }); return s; };
const extra = { 'liner-code:sea-hello': '1' };

if (name === 'ask') {
  // Home, an ask typed and sent; the Demo leads as a pair: it reads, hands a brief to its sidekick, reads the diff back and ends done.
  const ASK = 'Fix the tide time after midnight';
  await drop(await state(), [ASK, 'Show the next high tide', "Mark tomorrow's first", 'Handle stations']); await cleanSample();
  const p = await open(VW, VH, extra); await quiet(p);
  await start(p, 760, 500);
  await record(p, out, async (mark) => {
    await W(1400);
    await clickOn(p, p.getByPlaceholder(/Ask for a change/).first(), 1300, 0.3, 0.4); mark('focus');
    await W(500);
    await p.keyboard.type(ASK, { delay: 85 }); mark('typed');
    await W(600);
    const [sx, sy] = await centre(p.locator('button[aria-label="Send"]').first());
    await glide(p, sx, sy, 1000); await W(200); await p.evaluate(() => window.__press()); await p.keyboard.press('Enter'); mark('send');
    await W(700);
    await glide(p, 940, 560, 1400);
    await until(async () => (await p.getByText(/Handed|brief to its sidekick|Sidekick:/).count()) > 0, 15000); mark('brief');
    await until(async () => (await threadOf(ASK))?.status === 'done', 25000); mark('finished');
    await W(2000); mark('done');
  });
  await close();
}
if (name === 'live') {
  // The sidebar while three sessions run at once. The first is at Asks first, so when it wants to run the tests its row asks,
  // with Run it and Not this in the row itself; Run it is pressed there, and the row goes back to work and finishes.
  const ASKS = [["Mark tomorrow's first high tide", 'ask'], ['Show the next high tide first', 'auto'], ['Handle stations with one tide a day', 'auto']];
  await drop(await state(), ASKS.map((a) => a[0].slice(0, 16)));
  const sample = await cleanSample();
  const p = await open(VW, VH, extra); await quiet(p);
  await start(p, 700, 470);
  const begin = async ([text, access]) => { const o = await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access }); await rpc('thread.send', { id: o.result.id, text }); return o.result.id; };
  await record(p, out, async (mark) => {
    await W(900);
    const asking = await begin(ASKS[0]); mark('one');
    await W(1100);
    await begin(ASKS[1]); mark('two');
    await W(1100);
    await begin(ASKS[2]); mark('three');
    const go = p.locator('.lc-sb').getByRole('button', { name: /^Run it/ }).first();
    await go.waitFor({ timeout: 20000 }); mark('ask');
    await W(1600);
    // The rows change places as their sessions move on, so the pointer goes to the button, and again if it moved meanwhile.
    let at = await centre(go); await glide(p, at[0], at[1], 1300);
    for (let i = 0; i < 8; i++) { const now = await centre(go); if (Math.abs(now[0] - at[0]) < 1 && Math.abs(now[1] - at[1]) < 1) break; at = now; await glide(p, at[0], at[1], 320); }
    await W(160); await p.evaluate(() => window.__press()); await p.mouse.down(); await W(60); await p.mouse.up(); mark('run');
    await W(500);
    await glide(p, 700, 470, 1500);
    const ok = await until(async () => (await state()).threads.find((t) => t.id === asking)?.status === 'done', 20000); mark('finished');
    console.log('the asking session finished:', ok);
    await W(2500); mark('done');
  });
  await close();
}
if (name === 'sec') {
  // Liner Security's own sample, in a 1280 by 800 window (its problem panel needs the room): the Overview answers first, then
  // Problems, the High one opened in its panel, the panel scrolled to its double-check by another maker, and that opened.
  const p = await open(1280, 800, extra); await quiet(p);
  await face(p, 'Security'); await W(1200);
  await start(p, 760, 470);
  await record(p, out, async (mark) => {
    await W(1800); mark('overview');
    await clickOn(p, p.locator('.lc-sb').getByText('Problems', { exact: true }).first(), 1200, 0.3, 0.5); mark('problems');
    await W(1500);
    await clickOn(p, p.getByText('The station id goes into the database query as text').first(), 1100, 0.35, 0.5); mark('open');
    await W(1800);
    const look = p.locator('.lf-x-frow', { hasText: 'Double-checked by' }).first();
    await glide(p, 1000, 520, 800);
    // Small wheel steps under the pointer, so the panel glides, until the row is near `stop` or the panel's end.
    const down = async (stop) => { let last = -1, same = 0; for (let i = 0; i < 200; i++) { const b = await look.boundingBox(); if (b && b.y < stop) break; if (b && Math.abs(b.y - last) < 1 && ++same > 3) break; if (b) last = b.y; await p.mouse.wheel(0, 12); await W(16); } };
    await down(430);
    mark('scrolled');
    await W(900);
    await clickOn(p, look, 900, 0.25, 0.5); mark('double');
    await p.waitForFunction((e) => e.getAttribute('aria-expanded') === 'true', await look.elementHandle(), { timeout: 2000 }).catch(() => {});
    await W(600);
    await glide(p, 1000, 520, 600);
    await down(330);
    await glide(p, 1240, 290, 1100);
    await W(2200); mark('done');
  });
  await close();
}
if (name === 'faces') {
  // One unbroken take of the other two faces, in a 1160 by 725 window. It starts on Code's Home. The face switch at the
  // sidebar's foot goes to Liner Design: the ask is typed and sent, the agent draws seven frames, the canvas is zoomed out
  // by hand (small wheel steps, as a person does) so they all show, then zoomed in on the desktop frame, and its big time is
  // picked, which opens the inspector. The face switch again goes to Liner Security: the Overview, See the problem, Fix it,
  // Start the fix, and the fix's session opens and gets to work. NOFIX=1 stops before Start the fix, for trying the path.
  const ASK = 'Design a home screen for the tide tables';
  { const st = await state(); await drop(st, ['Design a home screen', 'Fix: station id query']); for (const d of st.projects.filter((x) => x.kind === 'design' && x.name.startsWith('Design a home screen'))) { await rpc('project.remove', { id: d.id }); rmSync(d.path, { recursive: true, force: true }); } }
  const p = await open(1160, 725, { ...extra, 'liner.design.intro': 'seen' }); await quiet(p);
  const fbox = (t) => p.evaluate((t) => { const f = [...document.querySelectorAll('iframe.ld-iframe')].find((f) => f.title === t); if (!f) return null; const r = f.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, t);
  const ease = (i, n) => Math.sin(((i + 0.5) / n) * Math.PI) * (Math.PI / 2) / n; // steps that start and end small and add up to 1
  // The canvas's own zoom about the pointer (Ctrl and the wheel), by `k`, in small steps.
  const zoom = async (k, n = 44) => { await p.keyboard.down('Control'); for (let i = 0; i < n; i++) { await p.mouse.wheel(0, (-Math.log(k) / 0.01) * ease(i, n)); await W(16); } await p.keyboard.up('Control'); await W(150); };
  const pan = async (dx, dy, n = 40) => { for (let i = 0; i < n; i++) { await p.mouse.wheel(dx * ease(i, n), dy * ease(i, n)); await W(16); } await W(150); };
  const faceTo = async (to, mark, m) => { await clickOn(p, p.locator('.lc-sb-facepick').first(), 1000); mark(m + 'menu'); await W(520); await clickOn(p, p.getByRole('menuitemradio', { name: new RegExp(to) }), 650); mark(m); };
  await start(p, 760, 470);
  await record(p, out, async (mark) => {
    await W(900);
    await faceTo('Design', mark, 'design');
    const box = p.getByPlaceholder(/say what to design/i).first();
    await box.waitFor({ timeout: 8000 }); await W(700);
    await clickOn(p, box, 900, 0.3, 0.5); mark('focus');
    await W(250);
    await p.keyboard.type(ASK, { delay: 38 }); mark('typed');
    await W(350);
    const [sx, sy] = await centre(p.locator('button[aria-label="Send"]').first());
    await glide(p, sx, sy, 650); await W(120); await p.evaluate(() => window.__press()); await p.keyboard.press('Enter'); mark('send');
    await until(async () => !!(await fbox('Desktop / Today')), 15000); mark('first');
    // The canvas is left alone until the desktop frame is drawn (the next frame arriving says so): a zoom while its
    // pieces come in can leave it half drawn.
    await until(async () => !!(await fbox('Brand / Board')), 15000); mark('second');
    await W(250);
    const cv = await p.evaluate(() => { const r = document.querySelector('.ld-cv').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    let b = await fbox('Desktop / Today');
    console.log('canvas', JSON.stringify(cv), 'first frame', JSON.stringify(b));
    await glide(p, cv.x + cv.w * 0.45, cv.y + cv.h * 0.4, 700);
    await zoom(+(process.env.FW ?? 230) / b.w);
    b = await fbox('Desktop / Today');
    await pan(b.x - (cv.x + 70), b.y - (cv.y + 96)); mark('placed');
    await glide(p, cv.x + cv.w - 70, cv.y + 330, 900);
    await until(async () => (await threadOf('Design a home screen'))?.status === 'done', 40000); mark('finished');
    // Now and then the build leaves the desktop frame's right half blank. Its mean brightness there tells: a blank half is
    // pure white. Such a take is given up here, before anything in Security is touched, so it can simply be filmed again.
    // The check's own picture shows in the recording for a few frames (the page is drawn large for it), so the
    // moment is marked on both sides and export.py holds the frame before it across them.
    mark('check');
    { const q = await fbox('Desktop / Today'); const png = await p.screenshot({ clip: { x: q.x + q.w * 0.66, y: q.y + q.h * 0.2, width: q.w * 0.3, height: q.h * 0.6 } });
      const lum = execSync('ffmpeg -v error -i - -vf scale=1:1 -f rawvideo -pix_fmt gray -', { input: png })[0];
      console.log('desktop frame brightness', lum);
      if (lum > 251) { console.log('RETRY'); await close(); process.exit(0); } }
    await W(150); mark('checked');
    await W(700);
    // In on the desktop frame, then over so it sits in the room the inspector will leave.
    b = await fbox('Desktop / Today');
    await glide(p, b.x + b.w / 2, b.y + b.h / 2, 800);
    await zoom(+(process.env.ZIN ?? 2.39));
    b = await fbox('Desktop / Today');
    await pan(b.x - (cv.x + 24), b.y - (cv.y + 70), 30); mark('zoomed');
    b = await fbox('Desktop / Today');
    await W(300);
    await click(p, b.x + b.w * 0.17, b.y + b.h * 0.27, 700); mark('pick');
    await W(1700);
    await faceTo('Security', mark, 'security');
    const see = p.getByRole('button', { name: 'See the problem' }).first();
    await see.waitFor({ timeout: 8000 }); await W(1300); mark('overview');
    await clickOn(p, see, 1000); mark('open');
    await W(1500);
    const fix = p.getByRole('button', { name: /^Fix it/ }).last();
    await clickOn(p, fix, 1000); mark('fixit');
    await W(1500);
    if (!process.env.NOFIX) { await clickOn(p, p.getByRole('button', { name: 'Start the fix' }), 800); mark('go'); await glide(p, 900, 560, 900); await W(1300); }
    mark('done');
  });
  await close();
}
