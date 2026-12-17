// node takes.mjs <name>   films one take of the isolated 0.3.8 Demo build into the scratchpad's takes/<name>.
// `setup` first (once, and again before a refilm that changed data): it builds the sidebar's world on the Demo, in the
// throwaway home only. Then `rows`, `finding`, `inbox`, `layers`, `problems`, `ring`, `turn`.
// The window is 1280 by 800; film with MOCK=1 DPR=3 so the Demo reads as Opus 5.5 and the sample as tidewater (rec.mjs).
import { open, record, glide, click, clickOn, centre, close, quiet, face, rect, rectsOf, radius, press, park, W } from './rec.mjs';
import { rpc } from './rpc.mjs';
import { execSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
const name = process.argv[2];
const HOME = '/private/tmp/claude-501/s/860357276790/scratchpad/app038/home';
const out = `/private/tmp/claude-501/s/860357276790/scratchpad/takes/${name}`;
const VW = 1280, VH = 800;
const state = async () => (await rpc('state.get')).result;
const until = async (test, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await test()) return true; await W(150); } return false; };
const threadOf = async (begins) => (await state()).threads.find((t) => !t.archived && t.title.startsWith(begins));
const sampleOf = async () => (await state()).projects.find((x) => x.agent === 'demo' && x.kind !== 'design');
const projectNamed = async (n) => (await state()).projects.find((x) => x.name === n);
// The sample's tides.js back as committed, so the Demo's fix has something to change.
const cleanSample = async () => { const s = await sampleOf(); execSync('git checkout -- src', { cwd: s.path }); return s; };
const begin = async (projectId, text, access = 'auto') => { const o = await rpc('thread.create', { projectId, agent: '@demo:demo', access }); await rpc('thread.send', { id: o.result.id, text }); return o.result.id; };
const settle = async (id, ms = 20000) => until(async () => { const t = (await state()).threads.find((x) => x.id === id); return t && t.status !== 'running' && t.turns > 0; }, ms);
const run = async (projectId, text, access = 'auto') => { const id = await begin(projectId, text, access); await W(600); await settle(id); return id; };
const FIXED = '/private/tmp/claude-501/s/860357276790/scratchpad/fixed-tides.js';
// tides.js as the fix session left it (setup keeps a copy): the Reviewer's lines point into it, and a later run edits it again.
const fixedSample = async () => { const s = await sampleOf(); writeFileSync(`${s.path}/src/tides.js`, readFileSync(FIXED, 'utf8')); return s; };
// Sessions the takes start (rows, layers' second turn aside, turn) go before the next take, so each starts on setup's world.
const LIVE = ['Check the station list with three agents', 'Dim the lamp after midnight', 'Make the tide time work after midnight'];
// The sample's finished rows in a known order under the asking one (fix, the test, the stations): each touch moves a session
// up by last activity, and writing tides.js back moves the sessions that worked in it, so this runs last before a take.
const order = async () => { await W(1500); for (const b of ['Handle stations', 'Add a test', FIX]) { const t = await threadOf(b); if (t) await rpc('thread.update', { id: t.id, unread: false }); } };
const tidy = async () => { for (const t of (await state()).threads) if ([...LIVE, 'Show the next high tide first', 'New session'].some((b) => t.title.startsWith(b))) await rpc('thread.remove', { id: t.id }); };
// The session's own pull request tab, gh standing in as installed and signed in (this build's engine has no gh on its PATH):
// in the page only, the answer pr.status gives says ready, on a branch one commit ahead with no pull request opened yet.
const GH = { rpc: { 'pr.status': { gh: 'ready', detail: null, branch: 'liner/tide-after-midnight', ahead: 1 } } };
const RING = JSON.parse(readFileSync(new URL('./fake-ring.json', import.meta.url), 'utf8'));
const take = async (fake, fn) => { const p = await open(VW, VH, await extra(), fake); await quiet(p); await fn(p); await close(); };
const openRow = async (p, title) => { await p.locator('.lc-sb-row', { hasText: title }).first().locator('.lc-sb-pick').click(); await W(1600); };
const openPr = async (p) => {
  await p.getByRole('button', { name: 'Show the panel' }).click(); await W(1000);
  await p.locator('button, [role=button], [role=menuitem], [role=option]').filter({ hasText: /^Pull request/ }).first().click();
  await p.locator('.lc-pov-rv').waitFor({ timeout: 8000 }); await W(1200);
};
const SB = '.lc-sb', CHAT = 'section.lc-thread', PANEL = 'aside.lc-panel', COMPOSER = '.lc-composer .lc-tray', STOP = 'button.lc-send[aria-label="Stop"]';
const inView = (rs) => rs.filter(([x, y, w, h]) => y < VH && y + h > 0);
// Every project folder open, the settled lines folded.
const extra = async () => ({ 'liner-code:sea-hello': '1', 'liner.design.intro': 'seen', 'lc:sb-open': JSON.stringify((await state()).projects.map((p) => p.id)) });
const FIX = 'Fix the tide time after midnight';
const ASK = "Mark tomorrow's first high tide in the label";

if (name === 'setup') {
  // Everything from before goes, then the world is built again: two small made-up projects beside the sample, the
  // sessions run for real on the Demo one after another, a few settled, and the fix session staged with a Reviewer's
  // findings (the Demo can't review: a Reviewer must be another maker's model, and only the Demo is here).
  const st = await state();
  // Liner Security's own sample sessions (t.security) stay: the seed made them once and doesn't make them again.
  for (const t of st.threads) if (!t.security) await rpc('thread.remove', { id: t.id });
  const sample = await cleanSample();
  for (const [dir, file, body] of [['harbour-api', 'src/berths.js', 'export const berths = [];\n'], ['lighthouse', 'src/lamp.js', 'export const dusk = "18:40";\n']]) {
    const path = `${HOME}/${dir}`;
    if (!existsSync(`${path}/.git`)) {
      mkdirSync(`${path}/src`, { recursive: true }); writeFileSync(`${path}/${file}`, body); writeFileSync(`${path}/README.md`, `# ${dir}\n`);
      execSync('git init -q -b main && git add -A && git -c user.name=dev -c user.email=dev@example.com commit -qm start', { cwd: path });
    }
    if (!st.projects.some((p) => p.path === path)) await rpc('project.add', { path, agent: '@demo:demo' });
  }
  const harbour = await projectNamed('harbour-api'), light = await projectNamed('lighthouse');
  // Settled ones first (oldest), then the finished ones, the asking one, and the fix last, so the file ends as it fixed it.
  const settled = [];
  for (const text of ['Rename the tide label', 'Bump the tide data to 2027', 'Explain how the tide table loads']) { await cleanSample(); settled.push(await run(sample.id, text)); }
  settled.push(await run(harbour.id, 'Explain the booking flow'));
  for (const id of settled) await rpc('thread.update', { id, done: true, unread: false });
  await run(light.id, 'Fix the lamp schedule at dusk');
  await run(harbour.id, 'Add rate limits to the berth API');
  await cleanSample(); await run(sample.id, 'Add a test for the 23:59 tide');
  await cleanSample(); await run(sample.id, 'Handle stations with one tide a day');
  await cleanSample();
  const asking = await begin(sample.id, ASK, 'ask');
  await until(async () => (await state()).threads.find((x) => x.id === asking)?.status === 'waiting', 20000);
  await cleanSample();
  const real = await run(sample.id, FIX);
  writeFileSync(FIXED, readFileSync(`${sample.path}/src/tides.js`, 'utf8'));
  // The fix session as filmed: a new session (its log not read yet), its log the real run's, then a Reviewer's read of it.
  const items = readFileSync(`${HOME}/threads/${real}.jsonl`, 'utf8');
  const r = (await state()).threads.find((x) => x.id === real);
  const c = (await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access: 'auto', title: FIX })).result;
  const at = Date.now();
  const review = { kind: 'review', id: 'it_rvfilm01', turn: r.turns, at, reviewer: 'codex:gpt-5.5', round: 1, status: 'blocked', seconds: 21, summary: 'The wrap round works, but it hands back today\'s time for tomorrow, and times are still compared as text.',
    findings: [
      { file: 'src/tides.js', line: 7, endLine: 8, severity: 'blocking', note: 'Tomorrow\'s first high tide is given today\'s time: tides come about 50 minutes later each day, so the label will be early. Read it from tomorrow\'s table.' },
      { file: 'src/tides.js', line: 4, severity: 'note', note: '`t.at > from` compares times as text, so "9:05" sorts after "21:52". Pad the hour or compare minutes.' },
      { file: 'src/tides.test.js', line: 12, endLine: 14, severity: 'note', note: 'No test covers a time after the last high tide; one for 23:30 would hold the wrap round in place.' },
    ] };
  appendFileSync(`${HOME}/threads/${c.id}.jsonl`, items + JSON.stringify(review) + '\n');
  await rpc('thread.update', { id: c.id, turns: r.turns, status: 'done', usage: r.usage, lastTurn: r.lastTurn, steps: r.steps, speed: r.speed, providerSession: r.providerSession, turnBy: r.turnBy, unread: false });
  await rpc('thread.remove', { id: real });
  // Read, oldest first and the fix last, so the rows stand by last activity in a known order: the fix under the asking one.
  for (const t of (await state()).threads.sort((a, b) => a.createdAt - b.createdAt)) if (t.id !== asking && t.id !== c.id && !t.done) await rpc('thread.update', { id: t.id, unread: false });
  await rpc('thread.update', { id: c.id, unread: false });
  const now = await state();
  console.log(now.threads.map((t) => `${t.title} | ${t.status} | done ${!!t.done} | unread ${!!t.unread}`).join('\n'));
  console.log('fix session', c.id, (await rpc('thread.items', { id: c.id })).result.map((x) => x.kind).join(' '));
  process.exit(0);
}

if (name === 'rows') {
  // The Code face, the sidebar full: the sample's sessions (one asking Run npm test?, finished ones, 3 settled folded),
  // harbour-api's and lighthouse's. Just before the take, three agents set to work in a new sample session, open beside the
  // sidebar: open, it doesn't turn unread as it finishes, so no row changes place. Nothing is pressed.
  await tidy(); await order();
  const sample = await sampleOf();
  const t = (await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access: 'auto' })).result;
  const ROWS = `${SB} :is(.lc-sb-head, .lc-sb-place, .lc-sb-lrow, .lc-sb-fd-h, .lc-sb-row, .lc-sb-settled)`;
  await take(null, async (p) => {
    await p.locator(`.lc-sb-row[data-row="${t.id}"] .lc-sb-pick`).click(); await W(1500);
    await park(p, 760, 600);
    await rpc('thread.send', { id: t.id, text: LIVE[0] });
    await W(500);
    await record(p, out, async (mark, rects) => {
      rects.sidebar = await rect(p, p.locator(SB));
      rects.rows = await rectsOf(p, p.locator(ROWS));
      rects.foot = await rect(p, p.locator('.lc-sb-foot'));
      await W(9000);
      rects.rowsEnd = await rectsOf(p, p.locator(ROWS));
    });
  });
}
if (name === 'finding') {
  // The fix session, its Pull request tab on the Overview with the Reviewer's findings; the blocker's Show the lines opens
  // the lines of src/tides.js it is about.
  await tidy(); await fixedSample(); await order();
  await take(GH, async (p) => {
    await openRow(p, FIX); await openPr(p);
    await park(p, 520, 655);
    const blocker = p.locator('.lc-pov-find[data-sev="blocking"]').first();
    const show = blocker.getByRole('button', { name: /Show the lines/ });
    await record(p, out, async (mark, rects) => {
      await W(1200);
      const [x, y] = await centre(show);
      await glide(p, x, y, 1200);
      await W(200);
      rects.sidebar = await rect(p, p.locator(SB)); rects.chat = await rect(p, p.locator(CHAT)); rects.panel = await rect(p, p.locator(PANEL)); rects.finding = await rect(p, blocker);
      mark('plate'); await W(300);
      await click(p, x, y, 0, 0); mark('open');
      await p.locator('.lc-pov-peek .lc-pov-ln').first().waitFor({ timeout: 5000 });
      await W(500);
      rects.code = await rect(p, p.locator('.lc-pov-peek'));
      await W(2500);
    });
  });
}
if (name === 'inbox') {
  // The Inbox: what needs you first, blue dots on unread rows; a pull request (#131, its lint failing), then an issue (#42),
  // then a third row (#129, yours).
  await tidy(); await order();
  await take(null, async (p) => {
    await p.getByRole('button', { name: 'Inbox' }).first().click(); await W(2500);
    await park(p, 980, 560);
    const row = (t) => p.locator('.lc-ibx-row', { hasText: t }).first();
    await record(p, out, async (mark, rects) => {
      rects.sidebar = await rect(p, p.locator(SB)); rects.list = await rect(p, p.locator('.lc-ibx-list'));
      rects.items = inView(await rectsOf(p, p.locator('.lc-ibx-row')));
      await W(1200);
      await clickOn(p, row('Store tide alerts per harbour'), 1200, 0.45, 0.45); mark('pick1');
      await p.locator('.lc-ibx-det .lc-pov-card').first().waitFor({ timeout: 5000 });
      await W(600);
      rects.detail = await rect(p, p.locator('.lc-ibx-det')); rects.cards = inView(await rectsOf(p, p.locator('.lc-ibx-det .lc-pov-card'))); rects.detailScroll = await rect(p, p.locator('.lc-ibx-dscroll')); rects.answer = await rect(p, p.locator('.lc-ibx-ans'));
      await W(1600);
      await clickOn(p, row('Harbour alerts show for the wrong harbour'), 1000, 0.45, 0.45); mark('pick2');
      await W(2200);
      await clickOn(p, row('Fix the tide time after midnight'), 1100, 0.45, 0.45); mark('pick3');
      await W(2500);
    });
  });
}
if (name === 'layers') {
  // Three columns at rest: the sidebar, the fix session's chat, its Pull request Overview. 1.5 s in a second turn is sent to
  // it by rpc and runs live in the chat (Stop counts) to its end.
  await tidy(); await fixedSample(); await order();
  const fix = await threadOf(FIX);
  await take(GH, async (p) => {
    await openRow(p, FIX); await openPr(p);
    // The chat from its top: the ask, the chips of what it did, the plan and the answer.
    await p.locator(`${CHAT} .lc-scroll`).evaluate((e) => { e.scrollTop = 0; }); await W(600);
    await park(p, 600, 655);
    await record(p, out, async (mark, rects) => {
      rects.sidebar = await rect(p, p.locator(SB)); rects.chat = await rect(p, p.locator(CHAT)); rects.panel = await rect(p, p.locator(PANEL)); rects.composer = await rect(p, p.locator(COMPOSER));
      await W(1500);
      await rpc('thread.send', { id: fix.id, text: 'Make sure it wraps round to tomorrow, then run the tests' }); mark('send');
      await p.locator(STOP).waitFor({ timeout: 5000 });
      await W(1200);
      rects.stop = await rect(p, p.locator(STOP));
      await until(async () => (await state()).threads.find((t) => t.id === fix.id)?.status !== 'running' && (await p.locator(STOP).count()) === 0, 30000); mark('finished');
      await W(2500);
    });
  });
}
if (name === 'problems') {
  // Liner Security's Problems page: the answer first, a card for each severity; the High problem opens beside it.
  await take(null, async (p) => {
    await face(p, 'Security');
    await p.locator(SB).getByText('Problems', { exact: true }).first().click(); await W(2000);
    await park(p, 1000, 730);
    const worst = p.locator('.lf-grp').first().locator('.lf-rw').first();
    await record(p, out, async (mark, rects) => {
      rects.sidebar = await rect(p, p.locator(SB)); rects.page = await rect(p, p.locator('.lf-col')); rects.cards = await rectsOf(p, p.locator('.lf-grp'));
      await W(1500);
      const [x, y] = await centre(worst, 0.3, 0.5);
      await glide(p, x, y, 1200); await W(200);
      mark('plate'); await W(300);
      await click(p, x, y, 0, 0); mark('open');
      await p.locator('aside.lf-x').waitFor({ timeout: 5000 });
      await W(600);
      rects.detail = await rect(p, p.locator('aside.lf-x'));
      // The list as it stands with the problem open beside it (narrower, the facts row gone).
      rects.pageOpen = await rect(p, p.locator('.lf-col')); rects.cardsOpen = await rectsOf(p, p.locator('.lf-grp'));
      await W(2400);
    });
  });
}
if (name === 'ring') {
  // The usage ring at the sidebar's foot, pressed: today's and this month's spend and each tool's limits. The limits and the
  // spend are made up in the page (fake-ring.json); the Demo reports none.
  await tidy(); await order();
  await take(RING, async (p) => {
    const ring = p.locator('.lc-uring').first();
    await ring.waitFor({ timeout: 8000 });
    await park(p, 820, 560);
    await record(p, out, async (mark, rects) => {
      rects.sidebar = await rect(p, p.locator(SB)); rects.foot = await rect(p, p.locator('.lc-sb-foot')); rects.ring = await rect(p, ring);
      await W(1200);
      const [x, y] = await centre(ring);
      // Pressed 0.3 s after it arrives: the ring's tooltip waits longer than that, so it doesn't come up over the pop-up.
      await glide(p, x, y, 1300);
      mark('plate'); await W(300);
      await click(p, x, y, 0, 0); mark('open');
      const pop = p.locator('.lc-pop-panel', { has: p.locator('.lc-lim') });
      await pop.waitFor({ timeout: 5000 });
      await W(600);
      rects.popup = await rect(p, pop); rects.popupRadius = await radius(p, pop);
      await W(2900);
    });
  });
}
if (name === 'turn') {
  // A new session in the sample, chat only: the ask typed in the message box, sent with Enter, run live to its answer.
  await tidy(); await fixedSample(); await order();
  const sample = await sampleOf();
  const t = (await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access: 'auto' })).result;
  if (t.agent !== '@demo:demo') throw new Error(`the new session runs on ${t.agent}`);
  await take(null, async (p) => {
    await p.locator(`.lc-sb-row[data-row="${t.id}"] .lc-sb-pick`).click(); await W(1800);
    await park(p, 760, 420);
    const box = p.locator('.lc-composer textarea').first();
    await record(p, out, async (mark, rects) => {
      rects.sidebar = await rect(p, p.locator(SB)); rects.chat = await rect(p, p.locator(CHAT));
      await W(1200);
      await clickOn(p, box, 1200, 0.3, 0.5); mark('focus');
      await W(500);
      await p.keyboard.type(LIVE[2], { delay: 70 }); mark('typed');
      await W(700);
      rects.composer = await rect(p, p.locator(COMPOSER));
      await p.keyboard.press('Enter'); mark('send');
      await p.locator(STOP).waitFor({ timeout: 5000 });
      await W(1500);
      rects.stop = await rect(p, p.locator(STOP)); rects.row = await rect(p, p.locator(`.lc-sb-row[data-row="${t.id}"]`));
      await until(async () => (await state()).threads.find((x) => x.id === t.id)?.status !== 'running' && (await p.locator(STOP).count()) === 0, 30000); mark('finished');
      await W(2500);
    });
  });
}
