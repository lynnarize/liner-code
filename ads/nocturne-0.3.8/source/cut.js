// Nocturne. Camera and light positions use logical app points.
(()=>{
const short=new URLSearchParams(location.search).has('short')
const clamp=x=>Math.max(0,Math.min(1,x)), smooth=x=>x*x*(3-2*x), S=(x,a=0,b=1)=>smooth(clamp((x-a)/(b-a)))
const move=t=>.36*t+.64*smooth(t), out=t=>1-(1-clamp(t))**4
const shots=[]
function add(start,stop,fn,lo=0,hi=1){
 shots.push({at:start,dur:stop-start,draw:(s,u)=>{const t=lo+(hi-lo)*u;return fn(t,t*(stop-start)/(hi-lo))}})
}
const eye=(x,y,dist,tilt,spin,focus,ap,more={})=>({at:[x,y,0],focus,dist,tilt,spin,ap,lr:550,vig:.38,body:.0008,amb:.14,exp:1.15,fov:24,...more})
const win=[0,0,1280,800], sheet=(rect=win,z=0,ext={})=>({rect,z,r:0,rim:0,...ext})
const paper=(ext={})=>sheet(win,0,{r:18,rim:.086,...ext})
const dot=(rect,z,color,ext={})=>sheet(rect,z,{color,body:0,...ext})
// Actual glyph boundaries in the text field captures, including the gaps between words.
const question=[861.3,874,881,888.4,893.5,897,904,911.3,919.5,927.3,934.7,942,949,952,959.2,964,968.8,976,981.3,985,996,998.8,1006.5,1014.2,1017.4,1025.3,1032.5,1037.5,1045]
function typing(layers,stops,time,start,dur,y,h,blank,z=1){
 const t=clamp((time-start)/dur)
 const n=Math.min(stops.length-1,Math.max(0,Math.floor((t+.006*Math.sin(t*38))*stops.length)))
 const x=stops[n],w=stops.at(-1)+5-x
 if(n<stops.length-1)layers.push(sheet([x,y,w,h],z,{from:[blank,y,55,h]}))
 if(t<1||time%.89<.48)layers.push(dot([x+.1,y+2,1.15,h-4],z+.07,'#9ecbff',{r:.5}))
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
 return {src:'running2-dark',layers,cam:eye(29+32*p,27+220*p,358+202*p,69-26*p,0,[40,69+164*p],88-45*p,{lr:127+73*p,amb:.04,exp:1.16,vig:.72})}
}
const side=[0,8,256,784],chat=[256,8,516,784],panel=[772,8,500,784]
const card=(rect,z,args)=>sheet(rect,z,{r:13,rim:.055,shadow:.68,...args})
function plan(u,s){
 const p=move(u),a=out((s-1.24)/.92),f=S(s,.95,2.37),rect=[404,254,720,161]
 const layers=[paper({holes:[rect],fill:'#101012'}),card(rect,.1+23*a,{gain:1+.48*a,shadow:.82*a,rim:.014+.08*a})]
 return {src:'running2-dark',layers,cam:eye(541+45*p,205+80*f+14*p,1082-157*p,52-2*p,-27+2*p,[540+59*p,196+134*f,24*f],49,{lr:419,vig:.53})}
}
function agents(u,s){
 const p=move(u),f=S(s,.97,5.62),a=out((s-.9)/1.25),n=1+(s>1.47)+(s>3.46)+(s>4.99)+(s>6.46)
 const src='agents'+(n===1?'':n)+'-dark'
 const layers=[sheet(side,0),card(chat,8,{rim:.04}),card(panel,12+24*a,{dx:8+18*a,over:8,gain:1.15,holes:[[1045,337,225,31]],fill:'#101012'})]
 // Isolate the three actual agent rows in turn as the panel comes into focus.
 const z=12+24*a
 for(let i=0;i<3;i++){
   const lift=S(s,2.14+i*1.62,2.7+i*1.62)*(1-S(s,3.72+i*1.62,4.23+i*1.62))
   if(lift<=0) continue
   const row=[847,207+40*i,410,40]
   layers[2].holes.push(row)
   layers.push(card(row,z+.08+12*lift,{dx:8+18*a,over:z,rim:.12*lift,r:8*lift,gain:1.15+.87*lift,shadow:.86*lift,body:.0008+.004*lift}))
 }
 return {src,layers,cam:eye(538+374*p,264-78*p,1510-217*p,53,-28+2*p,[449+542*f,298-85*f+96*S(s,2.5,6.5),8+38*f],64,{lr:535,amb:.125,vig:.52})}
}
function panes(u,s){
 const p=move(u),f=S(u,.02,1)
 const layers=[card(side,0,{rim:.052,body:.0028}),card(chat,23+8*p,{dx:17}),card(panel,47+17*p,{dx:35,over:24})]
 return {src:'split-dark',layers,cam:eye(301+483*p,144+40*p,1204+147*p,54,-26-2*p,[122+870*f,180-19*f,64*f],65,{at:[301+483*p,144+40*p,18+29*p],amb:.02,lr:317+83*p,exp:1.07,vig:.67})}
}
function crew(u,s){
 const p=move(u),a=out((s-1.57)/.56),f=S(s,1.15,2.93),j=1+(s>3.04)+(s>4.66)+(s>6.21)
 const src='crew'+(j===1?'':j)+'-dark'
 const layers=[paper({src:'beforeCrew-dark',gain:.88-.29*f})]
 if(a>0){
   layers.push(sheet([632,14,248,32],.3,{op:a}))
   layers.push(card([634,51,340,257],1+18*a,{op:a,dy:-9*(1-a),scale:.96+.04*a,r:12,rim:.082,gain:1.31,shadow:.87}))
 }
 return {src,layers,cam:eye(645+83*p,78+74*f+19*p,944+151*p,55-6*p,-28+3*p,[739+26*p,31+89*f+68*p,19*f],67,{lr:337,amb:.08,vig:.6,exp:1.17})}
}
function detail(u,s){
 const p=move(u),a=out((s-1.31)/.48),f=S(s,1,2.49),y=112+31*S(s,3.1,3.41)+78*S(s,4.19,4.60)
 const layers=[paper({src:'preDetail-dark',gain:.82-.33*f})]
 if(a>0){
  layers.push(sheet([1235,56,30,30],.1,{op:a}))
  layers.push(card([1004,92,260,205],.3+18*a,{op:a,dy:-7*(1-a),scale:.96+.04*a,rim:.08,gain:1.24,shadow:.87}))
  layers.push(dot([1011,y-14,246,28],18.5,'#464650',{op:.38*S(s,2.22,2.62),r:7}))
 }
 return {src:'detail-dark',layers,cam:eye(1130+18*p,88+83*f+16*p,975-122*p,52-6*p,-27+2*p,[1216-80*f,72+(y-72)*f,18*f],69,{lr:309,vig:.61,amb:.067})}
}
function line(u,s){
 const p=move(u),a=out((s-1.82)/.48),b=S(u,.16,.39)
 const layers=[paper({src:'split-dark'})]
 if(a>0){
  layers.push(sheet([773,314,499,201],.1,{from:[775,551,4,4]}))
  layers.push(sheet([773,314+66*a,499,136],.3,{from:[773,380,499,136]}))
  layers.push(sheet([773,274,499,40],.4,{op:a}))
  layers.push(sheet([785,320,475,52],1,{op:a,dy:-8*(1-a),r:10}))
  if(a>.97)typing(layers,question,s,2.84,4.21,334.5,23,1060,1.15)
 }
 return {src:'question-dark',layers,cam:eye(956+68*p,212+111*b+29*p,1118-201*b+45*p,52-5*b,-28+4*p,[923+87*p,224+116*b],65-14*b,{lr:410,exp:1.15,amb:.19,vig:.48})}
}
const times=[0,124,206,388,539,720,866,1077]
const seq=[sessions,plan,agents,panes,crew,detail,line]
if(!short) seq.forEach((fn,i)=>add(times[i]/24,times[i+1]/24,fn))
else {
 const edit=[[0,0,.08,1],[49,1,.18,1],[98,3,.04,1],[148,4,.09,.76],[222,6,.16,.99],[295]]
 for(let i=0;i<edit.length-1;i++){
   const [start,j,lo,hi]=edit[i]
   add(start/24,edit[i+1][0]/24,(u)=>seq[j](u,u*(times[j+1]-times[j])/24),lo,hi)
 }
}
window.FILM={duration:short?15:1287/24,shots,compose(d){d.bg='#000000'},end(t,el){
 el.style.opacity=short?+(t>=295/24):+(t>=1077/24&&t<1202/24)
}}
})()
