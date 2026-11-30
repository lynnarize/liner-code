import { readFileSync } from 'node:fs';
const HOME = '/private/tmp/claude-501/-Users-hilmi-Project-Claude-X-Apps-Liner-Code/3eb31a82-b2ee-4ff9-8ff0-695b2d8752eb/scratchpad/app029/home';
const tok = () => readFileSync(HOME + '/dev-token', 'utf8').trim();
export async function rpc(method, params = {}) {
  const r = await fetch('http://127.0.0.1:7713/rpc', { method: 'POST', headers: { 'content-type': 'application/json', 'x-liner-token': tok() }, body: JSON.stringify({ method, params }) });
  const t = await r.text(); try { return JSON.parse(t); } catch { return t; }
}
if (process.argv[1]?.endsWith('rpc.mjs') && process.argv[2]) console.log(JSON.stringify(await rpc(process.argv[2], JSON.parse(process.argv[3] ?? '{}')), null, 1).slice(0, +(process.argv[4] ?? 3000)));
