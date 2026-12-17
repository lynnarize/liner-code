// Offline comparison. Render the same geometry as the product, using only validated output.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { iconReply, iconSvg, iconDefault } from "../../../contracts/src/icon-sets.ts";
import { iconZip } from "../../../ui/src/app/design/icon-zip.ts";

const models = [["codex_gpt-6-luna","GPT-6 Luna"],["codex_gpt-6.3-astra","GPT-6.3 Astra"],["claude_claude-sonnet-5-5","Claude Sonnet 5.5"]];
const names = ["Sailboat","Lighthouse","Anchor","Ferry","Binoculars","Flag","Ferry","Binoculars","Flag"];
const rows = models.map(([file,label]) => {
  const runs = ["sailboat","ferry","repeat"].map(s => JSON.parse(readFileSync(new URL("./runs/"+file+"-"+s+".json",import.meta.url),"utf8")));
  assert.deepEqual(runs[1].brief, runs[2].brief);
  assert.deepEqual(runs[1].brief.references, runs[0].drawings);
  const drawings = runs.flatMap(r => {
    assert.deepEqual(r.brief.style,iconDefault);
    return iconReply(JSON.stringify({icons:r.drawings}),r.brief.subjects);
  });
  assert.deepEqual(drawings.map(d=>d.id),names.map(x=>x.toLowerCase()));
  writeFileSync(new URL("./"+file+".zip",import.meta.url),iconZip(drawings.map((d,i)=>i < 6 ? d : {...d,id:d.id+"-repeat"}),iconDefault));
  const seconds = (runs.reduce((sum,r)=>sum+r.ms,0)/3000).toFixed(1);
  return '<section><div><b>'+label+'</b><p>'+seconds+' s / batch</p><output></output></div>'+drawings.map(d=>'<article>'+iconSvg(d,iconDefault,78)+iconSvg(d,iconDefault,16)+'</article>').join("")+'</section>';
}).join("");

writeFileSync(new URL("./results.html", import.meta.url),`<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Liner Design · Coastal icons</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f6f8;color:#182738;font:15px -apple-system,BlinkMacSystemFont,Arial,sans-serif;padding:46px 52px;min-width:1150px}
main{max-width:1400px;margin:auto}
header{display:flex;align-items:center;justify-content:space-between}
h1{font-size:34px;letter-spacing:-1.2px;margin:10px 0 28px}small{color:#326492;letter-spacing:1.5px;font-weight:650}
section{display:grid;grid-template-columns:202px repeat(9,1fr);align-items:center;text-align:center}
section>div{text-align:left}b{font-size:18px;letter-spacing:-.4px}
article{display:grid;gap:16px;padding:29px 0;justify-items:center}
article:nth-child(5),article:nth-child(8){border-left:1px solid #dfE6ee}
section:first-of-type span{grid-column:span 3;font-weight:600;color:#316591}
section:nth-of-type(2){font-size:14px;padding:14px 0}
section:nth-of-type(n+3){background:white;border-bottom:1px solid #dfe6ee;padding:9px 0}
section:nth-of-type(n+3)>div{padding-left:18px}
p,output,footer{font-size:14px;line-height:1.6;color:#4d5f73}p{margin:8px 0}footer{margin-top:20px}
</style>
<main><header><div><small>LINER DESIGN &nbsp; / &nbsp; ICON SETS</small><h1>Coastal wayfinding</h1></div>
<div>27 drawings &nbsp; · &nbsp; 9 requests &nbsp; · &nbsp; 3 models<p>78 px and 16 px &nbsp; / &nbsp; 24-unit grid &nbsp; / &nbsp; 1.5 stroke</p></div></header>
<section><div></div><span>01 &nbsp; Initial drawings</span><span>02 &nbsp; Using the first three as references</span><span>03 &nbsp; Repeat with identical references</span></section>
<section><div></div>${names.map(n=>'<span>'+n+'</span>').join('')}</section>
${rows}
<footer>Overlap measures how much the shapes match between runs 02 and 03. A perfect repeat scores 100%.<br>
Spread measures variation in the area covered by the first six icons. Lower values mean more uniform visual density.</footer></main>
<script>
function pixels(svg) {
  const c=document.createElement('canvas');
  c.width=c.height=192;
  const ctx=c.getContext('2d');
  ctx.scale(8,8);
  ctx.lineWidth=1.5;
  ctx.lineJoin=ctx.lineCap='round';
  for(const p of svg.children){
    const path=new Path2D(p.getAttribute('d'));
    if(p.getAttribute('fill'))ctx.fill(path,'evenodd');
    else ctx.stroke(path);
  }
  return ctx.getImageData(0,0,192,192).data.filter((v,i)=>i%4===3).map(v=>+(v>=128));
}
const sum=a=>a.reduce((x,y)=>x+y,0);
const avg=a=>sum(a)/a.length;
for(const out of document.querySelectorAll('output')){
  const data=Array.from(out.closest('section').querySelectorAll('article svg:first-child'),pixels);
  const areas=data.slice(0,6).map(sum), mean=avg(areas);
  const spread=Math.sqrt(avg(areas.map(a=>(a-mean)**2)))/mean;
  const overlap=avg(data.slice(3,6).map((a,i)=>{
    const b=data[i+6];
    return sum(a.map((v,j)=>v&b[j]))/sum(a.map((v,j)=>v|b[j]));
  }));
  out.innerHTML='Overlap &nbsp; '+(overlap*100).toFixed(1)+'%<br>Spread &nbsp; '+(spread*100).toFixed(1)+'%';
}
</script></html>`);
