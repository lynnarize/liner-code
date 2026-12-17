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
await rpc("settings.save",{showDemo:true,onboarded:true});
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

for(const [project,task] of [[light,'Update the lamp schedule'],[harbour,'Add a berth search'],[sample,'Sort stations by distance'],[sample,'Round heights to one decimal'],[sample,'Fix the midnight tide']]){
 if(project===sample) await cleanSample()
 const id=await run(project.id,task)
 console.log(task,id)
 await rpc('thread.update',{id,unread:false})
}
