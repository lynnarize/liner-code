// In Plain Sight — one continuous musical phrase, 117 bpm. Each camera works in captured UI points.
(()=>{
const short=new URLSearchParams(location.search).has('short'), bar=240/117
const clamp=x=>Math.max(0,Math.min(1,x)), smooth=x=>x*x*(3-2*x), S=(x,a=0,b=1)=>smooth(clamp((x-a)/(b-a)))
const move=t=>.36*t+.64*smooth(t), out=t=>1-(1-clamp(t))**4
const shots=[]
function add(start,stop,fn,lo=0,hi=1){
 shots.push({at:start,dur:stop-start,draw:(s,u)=>{const t=lo+(hi-lo)*u;return fn(t,t*2*bar)}})
}
const eye=(x,y,dist,tilt,spin,focus,ap,more={})=>({at:[x,y,0],focus,dist,tilt,spin,ap,lr:550,vig:.38,body:.0008,amb:.14,exp:1.15,fov:24,...more})
const win=[0,0,1280,800], sheet=(rect=win,z=0,ext={})=>({rect,z,r:0,rim:0,...ext})
const paper=(ext={})=>sheet(win,0,{r:18,rim:.086,...ext})
const dot=(rect,z,color,ext={})=>sheet(rect,z,{color,body:0,...ext})
const caption=(words,x,y,size,align='left',ext={})=>({words,x,y,size,align,...ext})
// Actual glyph boundaries in the text field captures, including the gaps between words.
const task=[404,414,422,430,437.8,445,449,456,464.5,469.8,472.7,481,489,492,498,501,509.5,517.6,525,528,539.5,542,547.8,555,559,564.5,572,577.8,585.3,593,597,604.5,613,621,628.7,634,641.5]
const question=[861.3,874,881,888.4,893.5,897,904,911.3,919.5,927.3,934.7,942,949,952,959.2,964,968.8,976,981.3,985,996,998.8,1006.5,1014.2,1017.4,1025.3,1032.5,1037.5,1045]
function typing(layers,stops,time,start,dur,y,h,blank,z=1){
 const t=clamp((time-start)/dur)
 const n=Math.min(stops.length-1,Math.max(0,Math.floor((t+.006*Math.sin(t*38))*stops.length)))
 const x=stops[n],w=stops.at(-1)+5-x
 if(n<stops.length-1)layers.push(sheet([x,y,w,h],z,{from:[blank,y,55,h]}))
 if(t<1||time%.89<.48)layers.push(dot([x+.1,y+2,1.15,h-4],z+.07,'#9ecbff',{r:.5}))
}
// Camera leaves the aurora of square dots and finds the real Home question.
function home(u,s){
 const p=move(u),f=S(u,.05,.84)
 return {src:'aurora-dark',layers:[paper()],cam:eye(879-340*out(.71*u),133+61*p,354+535*p,65-37*p,-16+13*p,[841-310*f,145+41*f],92-54*p,{lr:263+186*p,amb:.07,exp:.85+.33*p,vig:.58}),aura:'cool',wash:.4}
}
function ask(u,s){
 const p=move(u),layers=[paper()]
 typing(layers,task,s,.27,2.83,274,23,680)
 return {src:'auroraAsk-dark',layers,cam:eye(526+51*p,307-8*p,628+90*p,28+9*p,-10-5*p,[443+155*p,313-31*p],37,{lr:354,vig:.5,exp:1.25})}
}
function sessions(u,s){
 const p=move(u),layers=[paper()]
 // Same square size, 150 ms cadence, order and three lit pixels as .lc-mk[data-s=working].
 const ring=[0,1,2,5,8,7,6,3],k=Math.floor(s/.15)%8
 layers.push(sheet([17,223,14,14],.1,{from:[30,223,6,14]}))
 for(let i=0;i<9;i++){
  const on=i!==4&&(ring.indexOf(i)+8-k)%8<3
  layers.push(dot([19.25+(i%3)*3.5,225.25+Math.floor(i/3)*3.5,2.5,2.5],.15,on?'#80b6ff':'#354055',{r:.54}))
 }
 return {src:'running2-dark',layers,cam:eye(-5+29*p,213+55*p,545+177*p,29+7*p,-9-4*p,[85,231+13*p],48,{lr:295,vig:.37,amb:.095,exp:1.34}),
 text:caption('See what’s|running.',127,405,105),aura:'blue',wash:1,bg:'#06080d'}
}
function plan(u,s){
 const p=move(u),layers=[paper()]
 // Resolve each line of the captured plan at its normal position.
 for(let i=0;i<4;i++){
   const y=288+i*32, reveal=out((s-.19-i*.45)/.67)
   if(reveal<1)layers.push(sheet([410,y,706,27],.1,{from:[410,268,5,9],op:1-reveal}))
 }
 return {src:'running2-dark',layers,cam:eye(596+47*p,240+107*p,934-163*p,47-11*p,-20+2*p,[539+73*p,220+157*p],48,{lr:491,exp:1.35,vig:.48})}
}
function agents(u,s){
 const p=move(u),i=1+(s>.82)+(s>1.77)+(s>2.82)+(s>3.75)
 const src='agents'+(i===1?'':i)+'-dark'
 return {src,layers:[paper()],cam:eye(1209-31*p,294+78*p,1224+27*p,25+4*p,5+3*p,[965+56*p,223+183*p],36,{lr:573,amb:.14,vig:.23,exp:1.27}),text:caption('Three agents.|One timeline.',1804,427,82,'right',{tint:'#f3c75b'}),aura:'gold',wash:.88,bg:'#080808'}
}
// A matched cut, with chat and Changes in their captured positions.
function compare(u,s){
 const p=move(u)
 const layers=[paper()]
 return {src:'split-dark',layers,cam:eye(732+39*p,142+54*p,1640-139*p,15-7*p,-5+3*p,[733+156*p,253],27,{amb:.45,lr:919,exp:1.28,vig:.2}),text:caption('Chat and code, side by side.',960,89,77,'center',{highlight:'side by side.'}),bg:'#080a12',aura:'top',wash:1}
}
function line(u,s){
 const p=move(u),a=out((s-.47)/.48),b=S(u,.04,.39)
 const layers=[paper({src:'split-dark'})]
 if(a>0){
  layers.push(sheet([773,314,499,201],.1,{from:[775,551,4,4]}))
  layers.push(sheet([773,314+66*a,499,136],.3,{from:[773,380,499,136]}))
  layers.push(sheet([773,274,499,40],.4,{op:a}))
  layers.push(sheet([785,320,475,52],1,{op:a,dy:-8*(1-a),r:10}))
  if(a>.97)typing(layers,question,s,1.03,1.93,334.5,23,1060,1.15)
 }
 return {src:'question-dark',layers,cam:eye(977+39*p,283+65*b,867-119*b+50*p,31-9*b,-17+10*p,[930+70*p,291+55*b],41-7*b,{lr:417,exp:1.23,amb:.22,vig:.37})}
}
function theme(u,s){
 const p=move(u),f=S(s,1.72,2.25)
 // Wipe between two real captures of the same diff.
 const w=1280*S(s,1.67,2.34),layers=[paper({src:'question-dark',shadow:.66,z:1,sy:20,blur:76})]
 if(w>.03)layers.push(sheet([0,0,w,800],1.02,{src:'question-light',r:w>=1279?15:0}))
 return {src:'question-dark',layers,cam:eye(654-12*p,292+51*p,2170+591*p,15-14*p,-6+6*p,[777,353],23-18*p,{lr:1190+3100*f,exp:1.26-.19*f,amb:.55+.43*f,vig:.13-.13*f}),text:caption(s<2.02?'Dark.':'Light.',960,54,79,'center',{light:s>=2.02}),bg:new THREE.Color('#080913').lerp(new THREE.Color('#d3dae3'),f*f*f),aura:'top',wash:1-f}
}
function personal(u,s){
 const p=move(u),src=s<1.05?'moon-dark':s<2.06?'ridges-dark':'aurora-dark'
 return {src,layers:[paper({shadow:.76,z:1,sy:16,blur:73})],cam:eye(640,287+46*p,2460+273*p,7-7*p,0,[640,228],9,{lr:1400,amb:.76,exp:1.15,vig:.14}),text:caption('Make it yours.',960,72,81,'center',{highlight:'yours.'}),bg:'#05070b',aura:'top',wash:.8}
}
if(!short){
 const scenes=[home,ask,sessions,plan,agents,compare,line,theme,personal]
 scenes.forEach((fn,i)=>add(i*2*bar,(i+1)*2*bar,fn))
}else{
 add(0,1.79,home,.48,1)
 add(1.79,3.84,sessions,.08,.9)
 add(3.84,5.9,agents,0,1)
 add(5.9,7.94,compare,0,1)
 add(7.94,10.25,line,.085,.96)
 add(10.25,12.30,personal,0,1)
}
const words=document.querySelector('#words'),aura=document.querySelector('#aura')
const glows={
 blue:'radial-gradient(ellipse 48% 94% at 22% 114%,#153461,transparent 98%)',
 gold:'radial-gradient(ellipse 45% 78% at 89% 120%,#533112,transparent 98%)',
 top:'radial-gradient(ellipse 72% 52% at 53% -25%,#2a455f,transparent 96%)',
 cool:'radial-gradient(ellipse 75% 50% at 90% 120%,#0a4845,transparent 100%)'
}
function compose(d,s,len){
 const tx=d.text
 words.style.display=tx?'block':'none'
 aura.style.background=glows[d.aura]||'transparent';aura.style.opacity=d.wash??0
 if(!tx)return
 const {x,y,size,align,highlight,light}=tx
 const key=JSON.stringify(tx)
 if(key!==words.dataset.key){
  words.dataset.key=key;words.replaceChildren()
  tx.words.split('|').forEach((sentence,i)=>{
   const span=document.createElement('span')
   if(i===1)span.style.color=tx.tint||'#8abaff'
   const hi=highlight?sentence.indexOf(highlight):Infinity
   let offset=0
   for(const w of sentence.split(' ')){
    const b=document.createElement('b'); b.textContent=w
    if(offset>=hi)b.style.color='#91befe'
    if(offset)span.append(' ')
    span.append(b);offset+=w.length+1
   }
   words.append(span)
  })
 }
 Object.assign(words.style,{fontSize:size+'px',left:x+'px',top:y+'px',textAlign:align,transform:'translateX('+({left:0,center:-50,right:-100}[align])+'%)',color:light?'#14171e':'#f7f7fa'})
 ;[...words.querySelectorAll('b')].forEach((el,i)=>{
  const f=out((s-i*.064)/.55)
  el.style.transform='translateY('+((1-f)*28)+'px)'
  el.style.filter='blur('+((1-f)*12)+'px)'
  el.style.opacity=f*(1-S(s,len-.23,len))
 })
}
const title=short?12.30:18*bar
window.FILM={duration:short?15:42,shots,compose,end(t,el){
 const s=t-title
 if(s<0){el.style.opacity=0;return}
 words.style.display='none';aura.style.opacity=0
 const a=out((s+.09)/.75),b=out((s-.29)/.74)
 el.style.opacity=1
 const lock=document.querySelector('#lock')
 lock.style.opacity=a;lock.style.transform='translateY('+(-35+20*(1-a))+'px) scale('+(1-.075*(1-a))+')';lock.style.filter='blur('+((1-a)*13)+'px)'
 document.querySelector('#url').style.opacity=b
}}
})()
