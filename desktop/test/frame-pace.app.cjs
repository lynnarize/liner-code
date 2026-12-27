/*
  Run by frame-pace.test.ts inside real Electron: several moving pages side by side, each in a frame with no origin as the app shows
  a design or a page of an agent's, and how often each was drawn in the same second, with the app's pacing script first in the page
  and without it; and what a page drawn smaller by zoom finds its window to be, in a process that is new each time. Each case is
  printed as one JSON line.
*/
const { app, BrowserWindow } = require("electron");
const { readFileSync } = require("node:fs");
const { PACE, PACE_SLOW, paceName } = require(process.env.PACE_BUNDLE);
/** The app's own side of it (ui/src/app/pace.ts), as a script. */
const APP = readFileSync(process.env.PACE_APP, "utf8");

// A covered window's refreshes stop, and this one may well be under the others.
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-features", "MacWebContentsOcclusion,CalculateNativeWinOcclusion");

// Anybody's animation. It counts its drawings, and those at a time it had drawn already, for as long as it is asked to.
const moving = `<script>let n=0,again=0,last=-1;const draw=(t)=>{n++;if(t===last)again++;last=t;requestAnimationFrame(draw)};requestAnimationFrame(draw);
addEventListener("message",(e)=>{if(e.data==="count"){n=0;again=0;const from=performance.now();setTimeout(()=>parent.postMessage({n,again,ms:performance.now()-from},"*"),1000)}})</` + "script>";

async function run(name, frames, paced, pace) {
  const w = new BrowserWindow({ width: 640, height: 480, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  const out = { name, frames };
  try {
    await w.loadURL("data:text/html,<!doctype html><body>");
    const doc = (paced ? `<script>${PACE}</` + "script>" : "") + moving;
    out.drawn = await w.webContents.executeJavaScript(`(async()=>{
      const got=[],all=[],there=new Set();
      addEventListener("message",(e)=>{if(e.data.__linerPaced){there.add(e.source);if(${pace})e.source.postMessage({__linerPace:${pace}},"*")}else if("n" in e.data)got.push(e.data)});
      for(let i=0;i<${frames};i++){const f=document.createElement("iframe");f.sandbox="allow-scripts";f.width=120;f.height=90;f.srcdoc=${JSON.stringify(doc)};all.push(new Promise((ok)=>f.onload=ok));document.body.append(f)}
      await Promise.all(all);await new Promise((ok)=>setTimeout(ok,400));
      // The screen's own rate, counted in the window round them while they draw.
      let own=0,last=-1,on=true;const see=(t)=>{if(t!==last)own++;last=t;on&&requestAnimationFrame(see)};requestAnimationFrame(see);
      for(const f of document.querySelectorAll("iframe"))f.contentWindow.postMessage("count","*");
      const till=performance.now()+4000;while(got.length<${frames}&&performance.now()<till)await new Promise((ok)=>setTimeout(ok,50));
      on=false;return {frames:got,screen:own,there:there.size};
    })()`);
  } catch (e) {
    out.error = String(e);
  }
  w.destroy();
  console.log(`CASE ${JSON.stringify(out)}`);
}

// A page that looks at its window once, as its first script runs, and never again.
const once = `<!doctype html><html><head><script>${PACE}</` + `script><script>const w=[innerWidth,innerHeight];parent.postMessage({ran:w},"*")</` + "script></head><body>A page</body></html>";
async function sizes(name, tries, width = 1280) {
  const seen = await Promise.all(
    Array.from({ length: tries }, async (_, i) => {
      // A session of its own for each window, or the frame gets a process that is there already, and that one knows its size.
      const w = new BrowserWindow({ width: 640, height: 480, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false, partition: `pace-${i}` } });
      try {
        await w.loadURL("data:text/html,<!doctype html><body>");
        await w.webContents.executeJavaScript(`${APP};paceApp.startPace();0`);
        return await w.webContents.executeJavaScript(`(async()=>{const ran=[];let held=0;addEventListener("message",(e)=>{if(e.data.ran)ran.push(e.data.ran);if("__linerHeld" in e.data)held++});
          const f=document.createElement("iframe");f.sandbox="allow-scripts";f.name=${JSON.stringify(paceName(1280))};f.style.cssText="border:0;width:${width}px;height:800px;zoom:.35";f.srcdoc=${JSON.stringify(once)};document.body.append(f);
          const till=performance.now()+15000;while(!ran.length&&performance.now()<till)await new Promise((ok)=>setTimeout(ok,20));await new Promise((ok)=>setTimeout(ok,400));return {ran,held}})()`);
      } catch (e) {
        return String(e);
      } finally {
        w.destroy();
      }
    }),
  );
  console.log(`CASE ${JSON.stringify({ name, frames: tries, seen })}`);
}

app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  try {
    await run("four without it", 4, false, 0);
    await run("four with it", 4, true, 0);
    await run("one with it", 1, true, 0);
    await run("four asked to go slower", 4, true, PACE_SLOW);
    // A few at a time, so a small machine isn't asked for them all at once.
    await sizes("zoomed, in a new process", 6);
    await sizes("never as wide as it is drawn for", 1, 640);
    app.exit(0);
  } catch (e) {
    console.log(`FAILED ${e?.stack ?? e}`);
    app.exit(1);
  }
});
