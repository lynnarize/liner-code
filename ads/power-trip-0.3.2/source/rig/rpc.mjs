import { readFileSync } from 'node:fs';
const HOME = '/private/tmp/claude-501/-Users-hilmi--claude-spares-spare-aFVSJh/77615f2d-8df5-4345-910b-0ea8e021d08d/scratchpad/app032/home';
const tok = () => readFileSync(HOME + '/dev-token', 'utf8').trim();
export async function rpc(method, params = {}) {
  const r = await fetch('http://127.0.0.1:7723/rpc', { method: 'POST', headers: { 'content-type': 'application/json', 'x-liner-token': tok() }, body: JSON.stringify({ method, params }) });
  const t = await r.text(); try { return JSON.parse(t); } catch { return t; }
}
if (process.argv[1]?.endsWith('rpc.mjs') && process.argv[2]) console.log(JSON.stringify(await rpc(process.argv[2], JSON.parse(process.argv[3] ?? '{}')), null, 1).slice(0, +(process.argv[4] ?? 3000)));
