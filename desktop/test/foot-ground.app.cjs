/*
  Run by foot-ground.test.ts inside real Electron: a chat with a message box over its end, in the app's own styles, in each look. The foot is pictured with the
  chat behind it and again with the chat taken out, scrolled to many places, and the pixels that differ are counted. One JSON line each.
*/
const { app, BrowserWindow } = require("electron");
const http = require("node:http");

app.setPath("userData", process.env.PROFILE);
const files = { "/page.js": ["text/javascript", process.env.PAGE_JS], "/page.css": ["text/css", process.env.PAGE_CSS] };
const server = http.createServer((q, r) => {
  const f = files[q.url];
  r.writeHead(200, { "content-type": f ? f[0] : "text/html" }).end(f ? require("node:fs").readFileSync(f[1]) : `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/page.css"><body><div id="root"></div><script type="module" src="/page.js"></script>`);
});
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function all() {
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const w = new BrowserWindow({ show: false, width: 900, height: 700, useContentSize: true, paintWhenInitiallyHidden: true, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  const wc = w.webContents;
  const js = (code) => wc.executeJavaScript(code);
  await wc.loadURL(`http://127.0.0.1:${server.address().port}/`);
  await wait(500);
  const shot = async (rect) => {
    // Two frames, so what is pictured is what was just set.
    await js("new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())))");
    return (await wc.capturePage(rect)).toBitmap();
  };
  for (const look of JSON.parse(process.env.LOOKS)) {
    const rect = await js(`window.look(${JSON.stringify(look)})`);
    await wait(120);
    let worst = 0;
    for (const up of [0, 37, 81, 124, 166, 215]) {
      await js(`window.up(${up})`);
      await js("window.chat(true)");
      const seen = await shot(rect);
      await js("window.chat(false)");
      const none = await shot(rect);
      let n = 0;
      for (let i = 0; i < seen.length; i += 4) if (Math.abs(seen[i] - none[i]) + Math.abs(seen[i + 1] - none[i + 1]) + Math.abs(seen[i + 2] - none[i + 2]) > 12) n++;
      worst = Math.max(worst, n);
    }
    console.log(`CASE ${JSON.stringify({ name: look.name, worst, height: rect.height })}`);
  }
  app.exit(0);
}
app.whenReady().then(all).catch((e) => (console.log(`FAILED ${e.stack}`), app.exit(1)));
