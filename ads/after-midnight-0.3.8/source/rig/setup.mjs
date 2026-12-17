import {W} from './rec.mjs';
import { rpc } from './rpc.mjs';
import { execSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
const HOME=process.env.D+'/home';
if(!/^\/private\/tmp\/linerfilm\.\w+\/home$/.test(HOME)) throw Error('Use the temporary studio.');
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
const FIX = 'Fix the tide time after midnight';
const ASK = "Mark tomorrow's first high tide in the label";
if ((await state()).home!==HOME) throw Error("Studio mismatch");
await rpc("settings.save",{showDemo:true});
if(!await sampleOf()) await rpc("project.add",{path:"@sample"});
await W(1700);
const st = await state();
const original=await sampleOf();
if (!original?.path.startsWith(HOME+'/') || st.threads.some(t=>!t.security)) throw Error('Use a fresh studio. '+JSON.stringify(st.projects.map(x=>x.path)));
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

  // The fix session as filmed: a new session (its log not read yet), its log the real run's, then a Reviewer's read of it.
  const items = readFileSync(`${HOME}/threads/${real}.jsonl`, 'utf8');
  const r = (await state()).threads.find((x) => x.id === real);
  const c = (await rpc('thread.create', { projectId: sample.id, agent: '@demo:demo', access: 'auto', title: FIX })).result;
  const at = Date.now();
  const review = { kind: 'review', id: 'it_rvfilm01', turn: r.turns, at, reviewer: 'codex:gpt-5.5', round: 1, status: 'blocked', seconds: 21, summary: 'The lookup wraps around, but it still reads from today’s table.',
    findings: [
      { file: 'src/tides.js', line: 7, endLine: 8, severity: 'blocking', note: 'After midnight, read the first high tide from tomorrow’s table.' },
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
