// node takes.mjs <name>   films one live take of the isolated 0.3.6 Demo build, the whole window, into rig/takes/<name>
// Names: ask, design, sec, computers-map, computers-live, team, addons. The window is 1280 by 800 (a laptop's 16:10), filmed at 2x.
// Film with MOCK=1 so the Demo reads as Opus 5.5 (rec.mjs).
import { open, record, glide, click, clickOn, centre, face, close, W } from './rec.mjs';
import { rpc } from './rpc.mjs';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
const name = process.argv[2];
const out = fileURLToPath(new URL(`./takes/${name}`, import.meta.url));
const VW = 1280, VH = 800;
const state = async () => (await rpc('state.get')).result;
const start = async (p, x, y) => { await p.mouse.move(x, y); await p.evaluate(([x, y]) => window.__jump(x, y), [x, y]); };
const drop = async (st, begins) => { for (const t of st.threads) if (begins.some((b) => t.title.startsWith(b))) await rpc('thread.remove', { id: t.id }); };
// A session's row in the sidebar (0.3.6: .lc-sb-row, its title inside).
const row = (p, title) => p.locator('.lc-sb-row', { hasText: title }).first();
const until = async (test, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await test()) return true; await W(150); } return false; };
const threadOf = async (begins) => (await state()).threads.find((t) => t.title.startsWith(begins));
// The sample's tides.js back as committed, so the Demo's fix has something to change.
const cleanSample = async () => { const s = (await state()).projects.find((x) => x.name === 'Sample project'); execSync('git checkout -- src/tides.js', { cwd: s.path }); return s; };
// The card that says a whale swims on Home is closed for good, so it isn't in every picture.
const extra = { 'liner-code:sea-hello': '1' };

if (name === 'ask') {
  // Home, an ask typed and sent; the Demo leads as a pair (Settings' start is unset and the Demo build pairs it with itself):
  // it reads, hands a brief to its sidekick through Liner's sidekick tool, reads the diff back and ends done.
  const ASK = 'Fix the tide time after midnight';
  await drop(await state(), [ASK]); await cleanSample();
  const p = await open(VW, VH, extra);
  await start(p, 880, 560);
  await record(p, out, async (mark) => {
    await W(500);
    await clickOn(p, p.getByPlaceholder(/Ask for a change/).first(), 650, 0.3, 0.4); mark('focus');
    await W(200);
    await p.keyboard.type(ASK, { delay: 30 }); mark('typed');
    await W(250);
    const [sx, sy] = await centre(p.locator('button[aria-label="Send"]').first());
    await glide(p, sx, sy, 500); await W(90); await p.evaluate(() => window.__press()); await p.keyboard.press('Enter'); mark('send');
    await W(400);
    await glide(p, 1180, 700, 900);
    await until(async () => (await p.getByText(/Handed|brief to its sidekick|Sidekick:/).count()) > 0, 15000); mark('brief');
    await until(async () => (await threadOf(ASK))?.status === 'done', 20000); mark('finished');
    await W(1500); mark('done');
  });
  await close();
}
if (name === 'design') {
  // Liner Design's Home: the ask typed and sent; the Demo draws seven frames (Desktop, Brand, Web, four phones) on a new
  // design "on its own". The inspector stays shut (liner.ld.insp 0) and the intro is marked seen. Once the first frame is
  // on the canvas, it is zoomed and moved so all seven land above the chat box that floats over the canvas's foot, as
  // measured from a finished run (at 16% the seven span 660 by 299 from Desktop / Today's corner).
  const ASK = 'Design a home screen for the tide tables';
  // A design is a project of its own (kind "design", a folder under LINER_HOME/Liner Designs): earlier runs' are removed with their folders.
  { const st = await state(); await drop(st, ['Design a home screen']); for (const d of st.projects.filter((x) => x.kind === 'design' && x.name.startsWith('Design a home screen'))) { await rpc('project.remove', { id: d.id }); rmSync(d.path, { recursive: true, force: true }); } }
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
  const p = await open(VW, VH, { ...extra, 'liner.design.intro': 'seen', 'liner.ld.insp': '0' });
  await face(p, 'Design');
  await start(p, 900, 330);
  await record(p, out, async (mark) => {
    await W(500);
    await clickOn(p, p.getByPlaceholder(/say what to design/i).first(), 700, 0.3, 0.5); mark('focus');
    await W(200);
    await p.keyboard.type(ASK, { delay: 28 }); mark('typed');
    await W(300);
    const [sx, sy] = await centre(p.locator('button[aria-label="Send"]').first());
    await glide(p, sx, sy, 500); await W(90); await p.evaluate(() => window.__press()); await p.keyboard.press('Enter'); mark('send');
    await until(async () => !!(await fbox(p, 'Desktop / Today')), 15000); mark('first');
    await W(+(process.env.SETTLE ?? 600));
    const cv = await p.evaluate(() => { const r = document.querySelector('.ld-cv').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const b = await place(p, 'Desktop / Today', +(process.env.FW ?? 228), cv.x + 16, cv.y + 118); mark('placed');
    console.log('canvas', JSON.stringify(cv), 'frame', JSON.stringify(b));
    await glide(p, cv.x + cv.w - 60, cv.y + 40, 500);
    await until(async () => (await threadOf('Design a home screen'))?.status === 'done', 40000); mark('finished');
    await W(1500); mark('done');
  });
  await close();
}
if (name === 'sec') {
  // Liner Security's own Demo sample (seeded once the Demo is shown): the Overview answers first ("1 serious problem needs a
  // fix"), then Problems, the High one opened in its panel, the panel scrolled to its double-check by another maker, opened.
  const p = await open(VW, VH, extra);
  await face(p, 'Security'); await W(1200);
  await start(p, 760, 470);
  await record(p, out, async (mark) => {
    await W(1300); mark('overview');
    await clickOn(p, p.locator('.lc-sb').getByText('Problems', { exact: true }).first(), 800, 0.3, 0.5); mark('problems');
    await W(1100);
    await clickOn(p, p.getByText('The station id goes into the database query as text').first(), 700, 0.35, 0.5); mark('open');
    await W(1100);
    // The panel scrolls by small wheel steps under the pointer, so it glides rather than jumps, until the double-check's row is near the middle.
    const look = p.locator('.lf-x-frow', { hasText: 'Double-checked by' }).first();
    await glide(p, 1000, 520, 500);
    // Down until it reaches the middle or the panel's end (the row stops moving).
    const down = async (stop) => { let last = -1, same = 0; for (let i = 0; i < 120; i++) { const b = await look.boundingBox(); if (b && b.y < stop) break; if (b && Math.abs(b.y - last) < 1 && ++same > 3) break; if (b) last = b.y; await p.mouse.wheel(0, 24); await W(16); } };
    await down(430);
    mark('scrolled');
    // The panel scrolls smoothly: the row is measured again once it has come to rest.
    await W(700);
    await clickOn(p, look, 600, 0.25, 0.5); mark('double');
    await until(async () => (await look.getAttribute('aria-expanded')) === 'true', 2000);
    await W(450);
    // Opened at the panel's foot, its words are scrolled up into sight.
    await glide(p, 1000, 520, 400);
    await down(330);
    await glide(p, 1240, 290, 700);
    await W(1600); mark('done');
  });
  await close();
}

// ---- Other computers: a stand-in Grok Bot computer (bot.mjs) paired through the app's own door ----
// The map's line label says how a computer reaches this Mac. This isolated build keeps its listener on this Mac only (a dev
// build must never start the Tailscale Funnel the person's real app uses), so the label is dressed as "Funnel", the way a
// bot's own computer reaches a Mac for real. A mirror names its model by its full ref ("opencode-go/kimi-k3 asks to run a
// command"); that is dressed as "Kimi K3". Only these takes dress them.
const dressWords = (p, pairs) => p.evaluate((pairs) => {
  const fix = (root) => { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) for (const [a, b] of pairs) if (n.nodeValue && n.nodeValue.includes(a)) n.nodeValue = n.nodeValue.split(a).join(b); };
  fix(document.body);
  // Placeholders too (the box under an ask names the model), looked at often rather than observed.
  setInterval(() => { for (const e of document.querySelectorAll('[placeholder]')) { const v = e.getAttribute('placeholder'); for (const [a, b] of pairs) if (v.includes(a)) e.setAttribute('placeholder', v.split(a).join(b)); } }, 50);
  new MutationObserver((l) => { for (const m of l) fix(m.target.nodeType === 1 ? m.target : m.target.parentNode ?? document.body); }).observe(document.body, { subtree: true, childList: true, characterData: true });
}, pairs);
async function botReady() {
  const { Bot, seed, hunt } = await import('./bot.mjs');
  const st = await state(), c = (await rpc('computers.list')).result?.[0];
  if (!c) throw new Error('pair the bot first: node bot.mjs pair && node bot.mjs seed');
  // Sessions apps start through Liner MCP run on Grok Bot, so the page's one-time offer is answered and its switch reads Grok Bot.
  if (st.settings.appSessionsOn !== c.id) await rpc('settings.save', { appSessionsOn: c.id });
  // Earlier live hunts go; each run's hunt has an id of its own, as a removed mirror isn't brought back.
  for (const t of st.threads) if (t.remote?.threadId?.startsWith('th_hunt')) await rpc('thread.remove', { id: t.id });
  const bot = new Bot();
  if (!st.threads.some((t) => t.remote?.threadId === 'th_replay')) await seed(bot);
  bot.awake();
  return { bot, hunt, c };
}
const settingsAt = async (p, place) => { await p.locator('button[aria-label="Settings and your account"]').click(); await W(900); await p.getByText(place, { exact: true }).first().click(); await W(1200); };

if (name === 'computers-map') {
  // Settings › Computers on its map: Liner Code on this Mac, a line to Grok Bot's card (Debian 13 · OpenCode · Awake),
  // green while its hunt works. The take opens Settings from the sidebar's gear and goes to Computers.
  const { bot, hunt } = await botReady();
  void hunt(bot, { pace: 30 }).catch(() => {});
  await W(1500);
  const p = await open(VW, VH, extra);
  await dressWords(p, [['this Mac only', 'Funnel']]);
  await start(p, 700, 560);
  await record(p, out, async (mark) => {
    await W(500);
    await clickOn(p, p.locator('button[aria-label="Settings and your account"]'), 800); mark('settings');
    await W(900);
    await clickOn(p, p.getByText('Computers', { exact: true }).first(), 700, 0.4, 0.5); mark('computers');
    await W(1300);
    const card = p.locator('.lc-cmp-card').first();
    const [x, y] = await centre(card, 0.35, 0.5);
    await glide(p, x, y, 800); mark('card');
    await W(1400);
    await glide(p, 960, 700, 800); mark('rest');
    await W(1500); mark('done');
  });
  bot.sleep();
  await close();
}
if (name === 'computers-live') {
  // Code: Grok Bot's project in the sidebar with its two finished sessions, and a hunt that starts working on that computer as
  // the take begins. Its row is opened, its turn comes in as the computer pushes it, it stops on an ask (a command against
  // staging), and Run it is pressed here on the Mac: the answer goes to that computer's inbox and its turn goes on.
  const { bot, hunt } = await botReady();
  const p = await open(VW, VH, extra);
  await dressWords(p, [['opencode-go/kimi-k3', 'Kimi K3']]);
  await start(p, 760, 600);
  let asked = false, go0;
  // The hunt's first step is pushed and its session opened once before filming, so opening it in the take shows its turn at
  // once rather than "Opening the session"; then the take starts on one of its finished sessions, and the hunt goes on.
  const gate = new Promise((r) => (go0 = r));
  const run = hunt(bot, { onAsk: () => { asked = true; }, gate });
  await W(1200);
  await row(p, 'Hunt injection bugs').click(); await W(2000);
  await row(p, 'Fuzz the station id route').click(); await W(1800);
  await record(p, out, async (mark) => {
    await W(300); go0();
    await W(600); mark('working');
    await clickOn(p, row(p, 'Hunt injection bugs'), 800, 0.35, 0.5); mark('open');
    await glide(p, 1180, 420, 900);
    await until(async () => asked, 20000); mark('ask');
    // Run it in the ask at the message box, not the one the sidebar's row offers too.
    await p.getByRole('button', { name: /^Run it/ }).first().waitFor({ timeout: 5000 });
    const go = p.locator('.lc-main, main').getByRole('button', { name: /^Run it/ }).last();
    await W(900);
    await clickOn(p, go, 800); mark('answered');
    await glide(p, 1180, 420, 800);
    await run; mark('ran');
    await W(1600); mark('done');
  });
  bot.sleep();
  await close();
}
if (name === 'team') {
  // A Teamwork session (thread.create's swarm, as the composer's Teamwork mode makes one) with a writer, a reader and an
  // auditor added as the take runs, through the same calls the lead's team tool makes (swarm.addWorker). The reader gets
  // the shared workspace too: the Demo's worker edits whatever its brief says, and at Read only it reports "Not done".
  // Its "Started 4 agents" row is opened in place, then the Teamwork chip opens the Agents panel (RAM pool, hibernating).
  const st = await state(), sample = st.projects.find((x) => x.name === 'Sample project');
  await drop(st, ['Add an alert for spring tides']); await cleanSample();
  const o = await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access: 'auto', title: 'Add an alert for spring tides', swarm: { enabled: true, mode: 'teamwork', maxActive: 2 } });
  const id = o.result.id;
  const p = await open(VW, VH, extra);
  // The Sample project's folder in the sidebar may be folded; it is opened first.
  if (!(await row(p, 'Add an alert for').isVisible())) { await p.locator('.lc-sb').getByText('Sample project', { exact: true }).first().click(); await W(800); }
  await row(p, 'Add an alert for').click({ timeout: 6000 }); await W(1500);
  await start(p, 760, 470);
  await record(p, out, async (mark) => {
    await W(500); mark('add');
    await rpc('swarm.addWorker', { threadId: id, name: 'writer', role: 'Writes the alert', mode: 'write', workspace: 'share', brief: 'Add the spring-tide alert to src/alerts.js' });
    await W(300);
    await rpc('swarm.addWorker', { threadId: id, name: 'reader', role: 'Reads the feed', mode: 'write', workspace: 'share', brief: 'Find where tide heights are read from the feed' });
    await W(300);
    await rpc('swarm.addWorker', { threadId: id, name: 'auditor', role: 'Checks the writer', audit: true, of: 'writer', brief: "Check the writer's change" });
    mark('added');
    const started = p.getByText(/^Started \d agents/).first();
    await started.waitFor({ timeout: 5000 });
    await W(300);
    await clickOn(p, started, 700, 0.4, 0.5); mark('open');
    await W(2600);
    await clickOn(p, p.locator('.lc-paper').getByText(/^Teamwork/).first(), 800, 0.3, 0.5); mark('panel');
    await W(700);
    // Off every control, over the chat's empty middle; done before the coordinator's own turn starts (about 10 s in),
    // when the auditor's "Not done" report and a new plan come in.
    await glide(p, 640, 560, 900);
    await W(1500); mark('done');
  });
  await close();
}
if (name === 'addons') {
  // Add-ons from the sidebar: the magazine page with nothing added yet, so its cover is "Your first add-on". It sits, scrolls
  // down to the ideas an agent can make (words that come with the app, nothing downloaded), turns to "Just for fun" and rests on
  // a card. An add-on's own story page exists only for one that is added, and adding one means a Workshop session or a source,
  // so the take stops at the ideas and no "Make it" is pressed.
  const p = await open(VW, VH, extra);
  await start(p, 760, 560);
  await record(p, out, async (mark) => {
    await W(600);
    await clickOn(p, p.locator('.lc-sb').getByText('Add-ons', { exact: true }).first(), 800, 0.3, 0.5); mark('open');
    await glide(p, 900, 430, 700);
    await W(1500); mark('sat');
    // Small wheel steps under the pointer, so the page glides, until the ideas' heading is near the top.
    const head = p.locator('#lc-ao-ideas');
    for (let i = 0; i < 160; i++) { const b = await head.boundingBox(); if (b && b.y < 150) break; await p.mouse.wheel(0, 18); await W(16); }
    mark('ideas');
    await W(900);
    await clickOn(p, p.getByRole('tab', { name: 'Just for fun' }), 700, 0.5, 0.5); mark('fun');
    await W(900);
    const card = p.locator('.lc-ao-idea').nth(1);
    const [x, y] = await centre(card, 0.5, 0.3);
    await glide(p, x, y, 800); mark('card');
    await W(1600); mark('done');
  });
  await close();
}
