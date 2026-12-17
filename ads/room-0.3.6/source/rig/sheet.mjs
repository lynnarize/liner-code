// node sheet.mjs <take name> [count]   a contact sheet of a take: about 12 frames spread over it, each labelled with its
// second, at rig/sheets/<name>.jpg, to look at before a take is kept. (This ffmpeg has no drawtext, so a page draws it.)
import { chromium } from '/Users/hilmi/Project/Claude/X Apps/Liner Code/site/node_modules/playwright/index.mjs';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const name = process.argv[2], K = +(process.argv[3] ?? 12);
const dir = fileURLToPath(new URL(`./takes/${name}/`, import.meta.url)), sheets = fileURLToPath(new URL('./sheets/', import.meta.url));
mkdirSync(sheets, { recursive: true });
const m = JSON.parse(readFileSync(dir + 'meta.json', 'utf8')), fr = m.frames, end = m.marks.end;
const picks = [...Array(K)].map((_, k) => { const t = end * k / (K - 1); let i = 0; fr.forEach((x, j) => { if (x <= t) i = j; }); return i; });
const marks = Object.entries(m.marks).map(([k, v]) => `${k} ${v}`).join(' · ');
const html = `<body style="margin:0;background:#222;font:600 22px system-ui;color:#ff0"><div style="padding:6px 10px;color:#fff">${name} · ${marks}</div><div style="display:grid;grid-template-columns:repeat(3,800px);gap:4px">${picks.map((i) => `<div style="position:relative"><img src="data:image/jpeg;base64,${readFileSync(dir + String(i).padStart(5, '0') + '.jpg').toString('base64')}" style="width:800px;display:block"><span style="position:absolute;left:8px;top:8px;background:#000c;padding:2px 8px">${fr[i].toFixed(2)}s</span></div>`).join('')}</div></body>`;
const b = await chromium.launch({ channel: 'chrome' }); const p = await b.newPage({ viewport: { width: 2408, height: 400 } });
await p.setContent(html); await p.waitForLoadState('load');
await p.screenshot({ path: sheets + name + '.jpg', type: 'jpeg', quality: 80, fullPage: true }); await b.close();
console.log(sheets + name + '.jpg', picks.map((i) => fr[i].toFixed(2)).join(' '), marks);
