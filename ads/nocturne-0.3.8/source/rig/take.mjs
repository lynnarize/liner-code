import {open,quiet,W,close} from './rec.mjs'
import {rpc} from './rpc.mjs'
import {writeFileSync} from 'node:fs'
const state=async()=> (await rpc('state.get')).result
const st=await state()
if(st.home!==process.env.D+'/home'||!/^\/private\/tmp\/linerfilm\.\w+\/home$/.test(st.home)||st.version!=='0.3.8')throw Error('Use the isolated v0.3.8 studio')
if(process.argv[2]==='clear'){
 for (const t of st.threads) if(t.title==='Check spring tides with three agents')await rpc('thread.remove',{id:t.id})
 process.exit(0)
}
const sample=st.projects.find(x=>x.name==='Sample project')
const [mode,theme='dark']=process.argv.slice(2)
const look={theme,accent:'blue',composer:'tinted',action:'red',home:'dots',dots:{source:mode,cell:4,tone:'picture',light:52,fade:64,style:'squares'}}
const p=await open(1280,800,{...(['moon','ridges','aurora'].includes(mode)?{'liner-code:look':JSON.stringify(look),'liner-code:dots-hello':'1'}:{}),'lc:sb-open':JSON.stringify(st.projects.map(t=>t.id))},theme)
p.setDefaultTimeout(5000)
const q=sel=>p.locator(sel).first()
const btn=name=>p.getByRole('button',{name,exact:true}).first()
const move=async(ms=650)=>{await p.mouse.move(1279,799);await W(ms)}
const row=async title=>{await p.locator('.lc-sb-row',{hasText:title}).first().locator('.lc-sb-pick').click();await move(900)}
const capture=async(name,ms=540)=>{
 await move(ms)
 const info=await p.evaluate(()=>{
  const nav=document.querySelector('[data-mark="line"]:not([data-line="off"])')
  if(/\bDemo\b/.test(document.body.innerText)) throw Error('Unexpected label'); if(!nav)throw Error('The session marks must sit on the line')
  const keys=['.lc-sb-row','.lc-sb-row .lc-mk','.lc-home-h','.lc-tray','.lc-field','.lc-thread','.lc-panel','.lc-crew','.lc-plan','.lc-rv-file','.lc-rv-l','.lc-rv-ask','.lc-sb-fd-h','.lc-sb-facepick','.lc-pop-panel']
  return {mark:nav.dataset.mark,rects:Object.fromEntries(keys.map(k=>[k,[...document.querySelectorAll(k)].map(el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(v=>+v.toFixed(2))})]))}
 })
 console.log(name,theme,info.mark)
 const path='frames/'+name+'-'+theme
 writeFileSync(path+'.json',JSON.stringify(info))
 await p.screenshot({path:path+'.png'})
}
// Ad-only display names in this isolated tab. No change to the provider or to the app.
await p.evaluate(()=>{
 const substitute=s=>s.replace(/Demo run|\bDemo\b/g,'GPT-6.3 Astra').replaceAll('Sample project','Foreshore').replace(/^SP$/,'FO')
 const label=()=>{
   let w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
   for(let n=w.nextNode();n;n=w.nextNode())if(/Demo|Sample project|^SP$/.test(n.nodeValue)){
     const to=substitute(n.nodeValue)
     if(to!==n.nodeValue)n.nodeValue=to
   }
   for(const e of document.querySelectorAll('[placeholder]'))if(e.placeholder?.includes('Demo'))e.placeholder=substitute(e.placeholder)
 }
 label()
 new MutationObserver(label).observe(document.body,{subtree:true,characterData:true,childList:true,attributes:true,attributeFilter:['placeholder']})
})
await quiet(p)
await p.addStyleTag({content:'*{caret-color:transparent!important;cursor:none!important}'})
try{
if (['moon','ridges','aurora'].includes(mode)){
 await capture(mode)
 const box=q('textarea.lc-field')
 let prompt="Check spring tides with three agents"
 await box.fill(prompt)
 await capture(mode+'Ask')
}
if(mode==='active'){
 const thread=(await rpc('thread.create',{projectId:sample.id,agent:'@demo:demo',access:'auto'})).result
 await q('.lc-sb-row[data-row="'+thread.id+'"] .lc-sb-pick').click()
 await move(500)
 await rpc('thread.send',{id:thread.id,text:'Check spring tides with three agents'})
 await capture('running',1830)
 await capture('running2',280)
 await p.keyboard.press('Meta+Shift+A')
 await W(280)
 await p.getByText('Every agent, in the panel',{exact:true}).first().click()
 await capture('agents',540)
 await capture('agents2',750)
 await capture('agents3',890)
 await capture('agents4',1530)
 await capture('agents5',1650)
}
if(mode==='menus'){
 const thread=(await rpc('thread.create',{projectId:sample.id,agent:'@demo:demo',access:'auto'})).result
 await q('.lc-sb-row[data-row="'+thread.id+'"] .lc-sb-pick').click()
 await move(500)
 await rpc('thread.send',{id:thread.id,text:'Check spring tides with three agents'})
 await capture('beforeCrew',2300)
 await p.keyboard.press('Meta+Shift+A')
 await capture('crew',420)
 await capture('crew2',1350)
 await capture('crew3',1450)
 await capture('crew4',1450)
 await p.keyboard.press('Escape')
}
if(mode==='menus'||mode==='details'){
 await row('Fix the midnight')
 await p.locator('.lc-thread').getByText('Review',{exact:true}).first().click()
 await capture('preDetail',1100)
 await p.mouse.click(920,71)
 await capture('files')
 await p.keyboard.press('Escape')
 await p.mouse.click(1250,71)
 await capture('detail')
 await p.keyboard.press('Escape')
 await p.mouse.click(405,30)
 await capture('nameMenu')
}
if(mode==='layout'){
 await capture('home')
 await row('Fix the midnight')
 await capture('chat')
 await p.locator('.lc-thread').getByText('Review',{exact:true}).first().click()
 await capture('diff',1150)
 await q('.lc-thread .lc-scroll').evaluate(el=>el.scrollTop=0)
 await capture('split')
 const line=btn('Ask about line 7')
 await line.click();await capture('inline')
 await q('.lc-rv-ask :is(textarea,input,[contenteditable=true])').fill('What happens after midnight?')
 await capture('question')
 console.log('field',await q('.lc-rv-ask :is(textarea,input,[contenteditable=true])').boundingBox())
}
}catch(e){console.log(e.message); console.log((await p.locator('body').innerText()).slice(0,1150));await p.screenshot({path:process.env.D+'/'+mode+'.png'});await p.context().browser().close();process.exit(1)}
await close()
