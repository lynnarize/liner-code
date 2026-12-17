// After Midnight. Times are frames on a 24 fps timeline. Distances are in UI points.
(()=>{
const sat=x=>Math.max(0,Math.min(1,x)), mix=(a,b,t)=>a+(b-a)*t
const smooth=x=>x*x*(3-2*x), S=(x,a,b)=>smooth(sat((x-a)/(b-a)))
const glide=t=>.42*t+.58*smooth(t), rise=(x,a,b)=>1-(1-sat((x-a)/(b-a)))**4
const shots=[], shot=(a,b,draw)=>shots.push({at:a/24,dur:(b-a)/24,draw})
const lens=(x,y,z,dist,focus,other={})=>({at:[x,y,z],dist,focus,tilt:52,spin:-27,fov:23,ap:64,lr:535,vig:.51,amb:.14,exp:1.12,body:.0017,...other})
const side=[0,8,256,784],chat=[256,8,516,784],panel=[772,8,500,784],win=[0,0,1280,800]
const card=(rect,z,args={})=>({rect,r:13,z,rim:.052,...args})
const base=(gain=1,src)=>card(win,0,{gain,src,rim:.042})
const plain=(rect,z,color,args={})=>card(rect,z,{color,r:0,rim:0,body:0,...args})
// A vertical rail built from the app's own glyphs. The lens cranes up from level with the ribbon.
shot(0,124,(s,u)=>{
 const p=glide(u), y=10+86*p
 const layers=[card([0,0,395,420],0,{color:'#09090b',rim:.028}),card([48,5,345,412],2,{color:'#101014',rim:.022})]
 for(let i=0;i<7;i++){
  const t=i?64+(i-1)*33:25
  const g=.49+.83*Math.exp(-((t-25-p*145)**2)/3200)
  layers.push(card([7,t-15,34,30],.12,{rim:0,gain:i===0?1.02:g+.25,body:i===0?.0006:.0011}))
 }
 return {intro:true,src:'review',layers,cam:lens(24,y,0,303+127*p,[24,25+132*p,0],{tilt:69-24*p,spin:0,ap:102-57*p,lr:109+70*p,vig:.73,exp:1.08,amb:.05,body:.0013})}
})
// Show the lines. The code unfolds below the finding and lifts out of the overview.
shot(124,206,(s,u)=>{
 const a=rise(s,1.30,2.08), f=S(s,.82,2.48), q=glide(u), z=12
 const layers=[base(.46,'review'),card(panel,z,{src:'review',shadow:.52})]
 if(a>0){
  layers.push(card([773,411+174*a,499,200],z+.3,{src:'peek',from:[773,585,499,200],r:0,rim:0,op:a}))
  layers.push(plain([785,409,478,174*a+5],z+.6,'#131315'))
  layers.push(card([834,375,402,35],z+1,{src:'peek',op:a,rim:0,r:0}))
  layers.push(card([835,414,401,168],z+1+15*a,{src:'peek',shadow:.78*a,over:z,op:a,dy:15-5*a,scale:.955+.045*a,rim:.13,gain:1.36,r:10}))
 }
 return {src:'review',layers,cam:lens(969+54*q,330+100*f+37*q,12,1070-156*q,[1005,345+171*f,12+21*f],{tilt:50+4*q,spin:-28+3*q,ap:66,lr:442})}
})
// Inbox. Replace the detail with the next card as the light crosses the divider.
shot(206,388,(s,u)=>{
 const p=glide(u),f=S(s,1.3,5.8), shift=S(s,2.65,3.38), end=S(s,4.97,5.68)
 const src=s<2.77?'pull':s<5.08?'issue':'tide'
 const layers=[base(.5),card([256,8,1016,784],8,{gain:.92,holes:[[682,52,590,740]],fill:'#101012',shadow:.5})]
 const det=[683,52,589,740]
 ;[['pull',1,shift],['issue',shift,end],['tide',end,0]].forEach(([name,incoming,outgoing],i)=>{
   if(incoming<=0||outgoing===1)return
   layers.push(card(det,22+11*i+13*(1-incoming)-12*outgoing,{src:name,dx:36*(1-incoming)-13*outgoing,dy:-27*(1-incoming)+14*outgoing,op:S(incoming,0,.43)*(1-S(outgoing,.25,.72)),shadow:.72,over:8,rim:.095,r:12,gain:1.28,body:.004}))
 })
 return {src,layers,cam:lens(545+305*p,243+52*p,10+19*p,1465-125*p,[452+434*f,246-39*f,8+37*f],{spin:-27+2*p,tilt:54,lr:625,ap:71,amb:.24,exp:1.23,vig:.42})}
})
// From sessions through chat to the pull request. Light travels on a different curve than camera position.
shot(388,539,(s,u)=>{
 const p=glide(u),q=S(s,.1,6.8)
 const layers=[card(side,0,{rim:.067,body:.004}),card(chat,22+9*p,{dx:17,shadow:.7,rim:.085}),card(panel,46+18*p,{dx:35,rim:.09,shadow:.7,over:24})]
 return {src:'layers',layers,cam:lens(317+414*p,121+46*p,19+28*p,1180+130*p,[140+809*q,142+12*q,64*q],{spin:-26-2*p,tilt:54,ap:65,amb:.021,lr:318+76*p,exp:1.03,vig:.7})}
})
// Plan ring to live limits. The label and bar fills come in with a short delay for each provider.
shot(539,720,(s,u)=>{
 const lift=rise(s,1.64,2.37),p=glide(u),q=S(s,1.15,3.32),follow=S(s,3.35,7.58)
 const layers=[base(.67-.53*q,'peek')]
 const pop=[192,400,300,347.5],z=1+29*lift
 if(lift>0){
  const dy=24*(1-lift)
  layers.push(card(pop,z,{dy,op:lift,rim:.115,gain:1.08,shadow:.83,blur:32,r:12}))
  ;[528.5,556.5,625,653,721.5].forEach((y,i)=>{
    let f=rise(s,2.02+i*.67,2.95+i*.67)
    if(f<1)layers.push(plain([376+64*f,y+dy,64*(1-f),4],z+.1,'#424245',{op:lift,r:2}))
  })
 }
 return {src:'usage',layers,cam:lens(178+128*q+30*p,738-183*q+64*follow,28*q,774+195*q-62*p,[206+106*q+43*follow,765-291*q+183*follow,z],{spin:-26,tilt:53-6*q,ap:79-34*q,lr:316+134*q,vig:.64,amb:.064,exp:1.07})}
})
// Access menu. A shorter focus throw to the row that is selected.
shot(720,866,(s,u)=>{
 const p=glide(u),lift=rise(s,1.33,2.02),q=S(s,1.06,2.78),r=S(s,3.05,6.13),z=25*lift
 const layers=[base(.34-.24*q,'peek'),card([399.56,718,82.03,28],1,{src:'peek',gain:1.46,r:9,rim:.06})]
 if(lift>0)layers.push(card([400,364,340,348],z,{r:12,op:lift,dy:17*(1-lift),scale:.945+.055*lift,rim:.12,shadow:.82,blur:38,gain:1.08}))
 // A subtle rollover, finishing on Reviewer decides.
 const hover=(y,h,strength)=>layers.push(plain([406,y,328,h],z+.1,'#babdd1',{r:7,op:.036*strength}))
 hover(458,49,S(s,2.37,2.79)*(1-S(s,3.63,3.98)))
 hover(508,68,S(s,3.64,4.1))
 return {src:'access',layers,cam:lens(484+38*q+46*p,696-175*q+36*r,z,783+272*q-67*p,[440+76*q,731-313*q+111*r,z],{tilt:51-4*q,spin:-27+2*p,ap:74-35*q,lr:314+148*q,amb:.048,exp:1.12,vig:.66})}
})
// Code review. Displace the lower diff by the height of the input, then reveal each glyph from the captured field.
const stops=[862,871.5,878.65,886,889,899.6,907,910,915,922.4,929,934,937,942,949.2,957,960,971.6,974.6,982.5,990,993.2,1001.35,1008.4,1013.5,1017,1021.9,1029.4,1032.5,1035.4,1043.1,1049.9,1057.3,1062.2,1069.5]
shot(866,1077,(s,u)=>{
 const p=glide(u),a=rise(s,1.42,2.08),f=S(s,.86,2.8),r=S(s,5.78,8.85),z=13+10*a
 const layers=[base(.63,'changes'),card(panel,12,{src:'changes',shadow:.55})]
 if(a>0){
  layers.push(plain([773,342,499,355],12.2,'#101012'))
  layers.push(card([773,342+66*a,499,290],12.4,{from:[773,408,499,290],r:0,rim:0}))
  layers.push(card([773,302,499,40],12.5,{r:0,rim:0,op:a}))
  const x=stops[Math.min(34,Math.max(0,Math.floor((s-2.36)*11.7)))]
  const dy=10-4*a
  layers.push(card([785,348,475,52],z,{op:a,r:11,rim:.084,shadow:.72,over:12,dy,blur:19}))
  if(x<1069)layers.push(card([x,361+dy,1073-x,25],z+.1,{from:[1080,361,1073-x>118?95:1073-x,25],r:0,rim:0,op:a}))
  if(x<1069||s%1<.53)layers.push(plain([x+.05,365+dy,1.1,18],z+.4,'#8db8ff',{op:a}))
 }
 return {src:'typed',layers,cam:lens(957+82*p,258+82*f+51*p,z,1164-247*f+125*r,[957-70*f+131*S(s,2.34,5.68),274+105*f+3*r,z],{spin:-29+5*p,tilt:50-5*f+4*r,ap:60-19*f,lr:480,amb:.22,exp:1.16,vig:.36})}
})
window.FILM={duration:1287/24,shots,end(t,el){
 el.style.opacity=t>=1077/24&&t<1202/24?'1':'0'
 document.getElementById('url').style.opacity=S(t,46,46.75)
}}
})()

// The 15-second placement keeps one task in view, from the request to its diff.
if(new URLSearchParams(location.search).has('short')){
 const original=window.FILM
 const take=(a,b,i,x=0,y=1)=>{
  const src=original.shots[i]
  return {at:a/24,dur:(b-a)/24,draw(s,u){
   const t=x+(y-x)*u
   return src.draw(t*src.dur,t)
  }}
 }
 window.FILM={duration:15,shots:[take(0,41,0,0,.78),take(41,103,3,.31,.985),take(103,185,1),take(185,288,6,.063,.896)],
 end(t,el){ el.style.opacity=t<12?'0':'1';document.getElementById('url').style.opacity=Math.min(1,Math.max(0,(t-12.25)*2.75))}}
}
