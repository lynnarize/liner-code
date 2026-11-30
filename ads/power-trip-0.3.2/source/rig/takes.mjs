// node takes.mjs <name>   films one live take of the isolated Demo build, the whole window, into rig/takes/<name>
// Names: ask, team, changes, wall, design, sec. The window is 1200 by 663 (the ad's window shape), filmed at 2x.
import { open, record, glide, click, clickOn, centre, row, face, close, W } from './rec.mjs';
import { rpc } from './rpc.mjs';
import { fileURLToPath } from 'node:url';
const name = process.argv[2];
const out = fileURLToPath(new URL(`./takes/${name}`, import.meta.url));
const VW = 1200, VH = 663;
const state = async () => (await rpc('state.get')).result;
const start = async (p, x, y) => { await p.mouse.move(x, y); await p.evaluate(([x, y]) => window.__jump(x, y), [x, y]); };
const drop = async (st, begins) => { for (const t of st.threads) if (begins.some((b) => t.title.startsWith(b))) await rpc('thread.remove', { id: t.id }); };
// The card that says a whale swims on Home is closed for good, so it isn't in every picture.
const extra = { 'liner-code:sea-hello': '1' };

if (name === 'ask') {
  await drop(await state(), ['Fix the tide time after midnight']);
  const p = await open(VW, VH, extra);
  await p.getByRole('button', { name: /^New session/ }).first().click({ timeout: 6000 }); await W(1500);
  await start(p, 820, 520);
  await record(p, out, async (mark) => {
    await W(500);
    await clickOn(p, p.locator('textarea.lc-field').first(), 600, 0.3, 0.4); mark('focus');
    await W(200);
    await p.keyboard.type('Fix the tide time after midnight', { delay: 30 }); mark('typed');
    await W(250);
    // The cursor goes to Send and the ask is sent with Return: in this headless build a mouse click on Home's Send started the session but left Home showing.
    const [sx, sy] = await centre(p.locator('button[aria-label="Send"]').first());
    await glide(p, sx, sy, 500); await W(90); await p.evaluate(() => window.__press()); await p.keyboard.press('Enter'); mark('send');
    // Home sometimes stays up here though the session has started; its row is opened so the take goes on.
    await W(280);
    await row(p, 'Fix the tide time after').click({ timeout: 4000 }).catch(() => {});
    await p.mouse.move(sx, sy);
    await W(220);
    await glide(p, 930, 250, 800);
    await W(8500); mark('done');
  });
  await close();
}
if (name === 'team') {
  const st = await state(), sample = st.projects.find((x) => x.name === 'Sample project');
  await drop(st, ['Add an alert for spring tides']);
  const o = await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access: 'auto', title: 'Add an alert for spring tides', swarm: { enabled: true, mode: 'teamwork', maxActive: 2 } });
  const id = o.result.id;
  const p = await open(VW, VH, extra);
  await row(p, 'Add an alert for').click({ timeout: 6000 }); await W(1500);
  await start(p, 700, 430);
  await record(p, out, async (mark) => {
    await W(500); mark('add');
    await rpc('swarm.addWorker', { threadId: id, name: 'writer', role: 'Writes the alert', mode: 'write', workspace: 'share', brief: 'Add the spring-tide alert to src/alerts.js' });
    await W(350);
    await rpc('swarm.addWorker', { threadId: id, name: 'reader', role: 'Reads the feed', mode: 'read', brief: 'Find where tide heights are read from the feed' });
    await W(350);
    await rpc('swarm.addWorker', { threadId: id, name: 'auditor', role: 'Checks the writer', mode: 'read', audit: true, of: 'writer', brief: "Check the writer's change" });
    mark('added');
    await W(600);
    const chip = p.locator('button', { hasText: /^\s*Teamwork/ }).first();
    if (await chip.count()) { await clickOn(p, chip, 700); mark('chip'); }
    await W(1600);
    const wt = p.getByText('Worktrees', { exact: true }).first();
    if (await wt.count()) { const [x, y] = await centre(wt); await glide(p, x + 60, y, 700); mark('worktrees'); }
    await W(5500); mark('done');
  });
  await close();
}
if (name === 'changes') {
  const p = await open(VW, VH, extra);
  await row(p, 'Rename tideHeight').click({ timeout: 6000 }); await W(1800);
  await start(p, 640, 420);
  await record(p, out, async (mark) => {
    await W(500);
    await clickOn(p, p.locator('button[aria-label^="Changes"]').first(), 800); mark('open');
    await W(1800);
    await glide(p, 930, 300, 900); mark('read');
    await W(1400);
    const commit = p.getByRole('button', { name: /^Commit/ }).first();
    if (await commit.count()) { const [x, y] = await centre(commit); await glide(p, x, y, 800); mark('commit'); }
    await W(1500); mark('done');
  });
  await close();
}
if (name === 'wall') {
  const st = await state(), sample = st.projects.find((x) => x.name === 'Sample project');
  await drop(st, ["Mark tomorrow's first high tide", 'Add a week view']);
  const o = await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access: 'ask' });
  await rpc('thread.send', { id: o.result.id, text: "Mark tomorrow's first high tide in the label" });
  await W(9000);
  const p = await open(VW, VH, extra);
  await p.getByRole('button', { name: /^The Wall/ }).first().click({ timeout: 6000 }); await W(1200);
  await start(p, 820, 470);
  const h = await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access: 'auto' });
  await rpc('thread.send', { id: h.result.id, text: 'Add a week view with the spring tides marked. Send agents to look, test and write fixtures at once.' });
  await W(1500);
  await record(p, out, async (mark) => {
    await W(600);
    const run = p.getByRole('button', { name: 'Run it' }).first();
    const [x, y] = await centre(run);
    await glide(p, x, y, 900); mark('hover');
    await W(400);
    await click(p, x, y, 10); mark('run');
    await W(6500); mark('after');
    await glide(p, 640, 330, 800);
    await W(1200); mark('done');
  });
  await close();
}
if (name === 'design') {
  // The inspector is hidden and the chat is its small row, so the canvas is wide; once the first frame is on it the
  // canvas is zoomed out and moved so that all seven frames land above the chat's box, not under it.
  const fbox = (page, t) => page.evaluate((t) => { const f = [...document.querySelectorAll('iframe.ld-iframe')].find((f) => f.title === t); if (!f) return null; const r = f.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, t);
  async function place(page, title, w, x, y) {
    let b = await fbox(page, title);
    await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2);
    await page.keyboard.down('Control');
    for (let i = 0; i < 40 && Math.abs(b.w - w) > w * 0.03; i++) { const d = b.w < w ? (b.w < w * 0.8 ? -40 : -8) : (b.w > w * 1.2 ? 40 : 8); await page.mouse.wheel(0, d); await W(60); b = await fbox(page, title); await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2); }
    await page.keyboard.up('Control');
    await W(200);
    for (let i = 0; i < 12; i++) { b = await fbox(page, title); const dx = b.x - x, dy = b.y - y; if (Math.abs(dx) < 2 && Math.abs(dy) < 2) break; await page.mouse.wheel(dx, dy); await W(120); }
    return fbox(page, title);
  }
  const p = await open(VW, VH, { ...extra, 'liner.ld.insp': '0', 'liner.design-chat': 'min' });
  await face(p, 'Design');
  await start(p, 820, 300);
  await record(p, out, async (mark) => {
    await W(500);
    await clickOn(p, p.getByPlaceholder(/say what to design/i).first(), 700, 0.3, 0.5); mark('focus');
    await W(200);
    await p.keyboard.type('Design a home screen for the tide tables', { delay: 28 }); mark('typed');
    await W(300);
    const send = p.locator('button[aria-label="Send"]').first();
    if (await send.count()) await clickOn(p, send, 500); else await p.keyboard.press('Enter');
    mark('send');
    for (let i = 0; i < 100 && !(await fbox(p, 'Desktop / Today')); i++) await W(100);
    mark('first');
    const cv = await p.evaluate(() => { const r = document.querySelector('.ld-cv').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const b = await place(p, 'Desktop / Today', +(process.env.FW ?? 215), cv.x + 86, cv.y + 54); mark('placed');
    console.log('canvas', JSON.stringify(cv), 'frame', JSON.stringify(b));
    await glide(p, cv.x + cv.w - 90, cv.y + 70, 500);
    await W(22000); mark('done');
  });
  await close();
}
if (name === 'sec') {
  const p = await open(VW, VH, extra);
  await face(p, 'Security'); await W(1500);
  await start(p, 700, 430);
  await record(p, out, async (mark) => {
    await W(900);
    await clickOn(p, p.locator('.ls-side').getByText('Findings', { exact: true }).first(), 800); mark('findings');
    await W(1500);
    await clickOn(p, p.getByText('The station id goes into the database query as text').first(), 750, 0.4, 0.5); mark('open');
    await W(1200);
    await glide(p, 980, 330, 900); mark('look');
    await W(2500); mark('done');
  });
  await close();
}
