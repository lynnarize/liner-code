// node look.mjs <out.jpg> <w> <h> [js to run with (p, W, rpc)]   a look at the build, for setting takes up
import { open, close, W, face, quiet } from './rec.mjs';
import { rpc } from './rpc.mjs';
const p = await open(+process.argv[3], +process.argv[4], { 'liner-code:sea-hello': '1', 'liner.design.intro': 'seen', 'liner.ld.insp': '0' });
await quiet(p);
if (process.argv[5]) await new Function('p', 'W', 'rpc', 'face', `return (async () => { ${process.argv[5]} })()`)(p, W, rpc, face).catch((e) => console.log('ERR', e.message.slice(0, 400)));
await p.screenshot({ path: process.argv[2], type: 'jpeg', quality: 80 });
await close();
