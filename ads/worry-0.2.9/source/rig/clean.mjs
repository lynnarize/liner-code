// Removes what an earlier take left: second copies of the drawn design and the last Fusion session, and puts the sample file back.
import { rpc } from './rpc.mjs';
import { execSync } from 'node:child_process';
const KEEP = 'th_mwms6fe64grtg3', KEEP_P = 'pr_mwms6fdl4flh87';
const s = (await rpc('state.get')).result;
for (const t of s.threads) if ((t.title.startsWith('Design a home screen') && t.id !== KEEP) || t.title === 'Fix the tide time after the last high tide' || t.title === 'New session') console.log('rm thread', t.title, (await rpc('thread.remove', { id: t.id })).ok);
for (const p of s.projects) if (p.name.startsWith('Design a home screen') && p.id !== KEEP_P) console.log('rm project', p.name, JSON.stringify(await rpc('project.remove', { id: p.id })).slice(0, 80));
const d = await rpc('design.list'); console.log('designs', JSON.stringify(d).slice(0, 600));
execSync('git checkout -- src/tides.js', { cwd: '/private/tmp/claude-501/-Users-hilmi-Project-Claude-X-Apps-Liner-Code/3eb31a82-b2ee-4ff9-8ff0-695b2d8752eb/scratchpad/app029/home/Sample project' });
const s2 = (await rpc('state.get')).result;
for (const p of s2.projects) console.log('P', p.id, p.name);
for (const t of s2.threads) console.log(t.id, '|', t.title, '|', t.status);
