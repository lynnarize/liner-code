// node clean.mjs   puts the sample file back and removes the ask's last session, so the next ask has something to fix
import { rpc } from './rpc.mjs';
import { execSync } from 'node:child_process';
const s = (await rpc('state.get')).result, sample = s.projects.find((p) => p.name === 'Sample project');
for (const t of s.threads) if (t.title.startsWith('Fix the tide time after midnight')) console.log('removed', t.title, (await rpc('thread.remove', { id: t.id })).ok);
console.log(execSync('git status --short; git checkout -- src/tides.js; git status --short', { cwd: sample.path ?? sample.dir }).toString() || 'sample is clean');
