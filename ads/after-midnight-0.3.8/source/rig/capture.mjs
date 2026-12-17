import {open,quiet,W,close} from './rec.mjs'
import {rpc} from './rpc.mjs'
import {readFileSync, writeFileSync} from 'node:fs'
const state=(await rpc('state.get')).result
if(state.home!==process.env.D+'/home'|| !state.home.startsWith('/private/tmp/linerfilm.')) throw Error('Use the studio')
console.log('Version',state.version)
await rpc("settings.save",{onboarded:true,showDemo:true})
const fake=JSON.parse(readFileSync(new URL('./fake-ring.json',import.meta.url)))
fake.rpc={'pr.status':{gh:'ready',detail:null,branch:'liner/tide-after-midnight',ahead:1}}
const p=await open(1280,800,{'liner-code:sea-hello':'1','liner.design.intro':'seen','lc:sb-open':JSON.stringify(state.projects.map(p=>p.id))},fake)
p.setDefaultTimeout(5000)
await quiet(p)
await p.addStyleTag({content:'*{caret-color:transparent!important;cursor:none!important}'})
const q=s=>p.locator(s).first()
const button=n=>p.getByRole('button',{name:n,exact:true}).first()
const wait=async(ms=500)=>{await p.mouse.move(1279,799);await W(ms)}
const snap=async(name,sel='',ms=550)=>{
 await wait(ms);await p.evaluate(()=>document.fonts.ready)
 const rects=await p.evaluate(s=>Object.fromEntries(s.split(' ').filter(Boolean).map(k=>[k,Array.from(document.querySelectorAll(k),e=>{let r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(x=>+x.toFixed(2))})])),sel)
 console.log(name,JSON.stringify(rects));writeFileSync('frames/'+name+'.json',JSON.stringify(rects))
 await p.screenshot({path:'frames/'+name+'.png'})
}
const tab=async re=>{await p.locator('button,[role=button],[role=menuitem],[role=option]').filter({hasText:re}).first().click();await wait(900)}
const ib=async str=>p.locator('.lc-ibx-row',{hasText:str}).first().click()
try{
 await p.locator('.lc-sb-row',{hasText:'Fix the tide time after midnight'}).first().locator('.lc-sb-pick').click()
 await wait(1100)
 await button('Show the panel').click();await wait(800)
 await tab(/^Pull request/)
 await snap('review','.lc-sb .lc-sb-place .lc-sb-row .lc-thread .lc-panel .lc-pov-find .lc-uring .lc-sb-foot .lc-access .lc-tray .lc-pov-card')
 if(!process.argv.includes('diff')){
 await q('.lc-pov-find[data-sev="blocking"]').getByRole('button',{name:/Show the lines/}).click()
 await snap('peek','.lc-pov-peek .lc-pov-ln')
 await q('.lc-uring').click()
 await snap('usage','.lc-pop-panel .lc-lim .lc-lim-bar')
 await p.keyboard.press('Escape');await wait()
 await q('.lc-composer .lc-access').click()
 await snap('access','.lc-pop-panel .lc-access')
 await p.keyboard.press('Escape');await wait()
 await q('.lc-pov-find[data-sev="blocking"]').getByRole('button',{name:/Hide the lines/}).click()
 await wait()
 }
 await q('.lc-thread .lc-scroll').evaluate(e=>e.scrollTop=0)
 await snap('layers','.lc-thread .lc-panel .lc-tray',850)
 await p.locator('.lc-thread').getByText('Review',{exact:true}).first().click()
 await wait(900)
 await snap('changes','.lc-rv-file .lc-rv-l .lc-rv-pick')
 const line=q('.lc-rv-l[data-kind=add] .lc-rv-pick')
 await line.click()
 await snap('ask','.lc-rv-ask .lc-rv-ask>span .lc-rv-l')
 const box=q('.lc-rv-ask :is(textarea,input,[contenteditable=true])')
 await box.fill('Can we test the midnight rollover?')
 await snap('typed','.lc-rv-ask .lc-rv-ask>span .lc-rv-ask :is(textarea,input)')
 await p.keyboard.press('Escape');await wait()
 await button('Inbox').click();await wait(1200)
 await ib('Store tide alerts per harbour')
 const inbox='.lc-ibx-row .lc-ibx-det .lc-pov-card .lc-ibx-ans .lc-ibx-list'
 await snap('pull',inbox,950)
 await ib('Harbour alerts show for the wrong harbour')
 await snap('issue',inbox,950)
 await ib('Fix the tide time after midnight')
 await snap('tide',inbox,950)
}catch(e){console.error(e);await p.context().browser().close();process.exit(1)}
await close()
