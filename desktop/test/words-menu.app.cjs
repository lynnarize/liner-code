/*
  Run by words-menu.test.ts inside real Electron: a hidden window with the app's own preload, whose page listens for a right-click on words
  as WordsMenu.tsx does, and holds another page in a frame. (Of the same site: a press sent by hand reaches no frame that is another process, as the
  Browser panel's is; what counts is the same for both, a frame that isn't the window's own page.) Each case is a real press of the right button; what the page was told of it is printed as one JSON line. Nothing here touches the clipboard, which is the person's own.
*/
const { app, BrowserWindow, ipcMain } = require("electron");
const http = require("node:http");
const { WordsMenu } = require(process.env.WORDS_BUNDLE);

app.setPath("userData", process.env.PROFILE);
const words = new WordsMenu({ isMac: process.platform === "darwin", inspect: false, copyText: () => {} });
// What the preload asks of the shell as it starts, and its calls, answered as main.ts does.
ipcMain.on("liner:boot", (e) => (e.returnValue = { base: "", token: "", machine: "", user: "", first: false, language: "en", platform: process.platform, lights: null, clear: false }));
ipcMain.handle("liner", (e, method, p) => {
  if (method === "wordsDrawn") words.draws(e.sender, p.on === true);
  if (method === "words") words.pick(e.sender, p.id, p.act, p.at);
  return { ok: true, value: undefined };
});

const inside = `<!doctype html><body style="margin:0;font:20px sans-serif"><p id="p" style="margin:10px">Words of another page</p>`;
const page = `<!doctype html><body style="margin:0;font:20px sans-serif"><p id="p" style="position:absolute;top:0;left:10px;margin:10px 0">The tide turns at noon</p><textarea id="t" style="position:absolute;top:100px;left:10px;width:300px;height:60px;font:20px sans-serif">what the box holds</textarea><iframe id="f" src="/inside" style="position:absolute;top:200px;left:10px;width:300px;height:80px;border:0"></iframe><script>self.told=null;linerShell.onWords((a)=>{told=a})</` + `script>`;
const server = http.createServer((q, r) => r.writeHead(200, { "content-type": "text/html" }).end(q.url === "/inside" ? inside : page));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function all() {
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const w = new BrowserWindow({ show: false, width: 500, height: 400, useContentSize: true, paintWhenInitiallyHidden: true, webPreferences: { preload: process.env.PRELOAD, sandbox: true, contextIsolation: true, nodeIntegrationInSubFrames: false, backgroundThrottling: false } });
  const wc = w.webContents;
  let mine = null;
  wc.on("context-menu", (_e, p) => {
    mine = words.clicked(wc, p);
  });
  await wc.loadURL(`http://127.0.0.1:${server.address().port}/`);
  await wait(500);
  const js = (code) => wc.mainFrame.executeJavaScript(code);
  const press = async (name, x, y, then) => {
    const c = { name, mine: null, ask: null };
    try {
      mine = null;
      await js("told = null, undefined");
      for (const type of ["mouseDown", "mouseUp"]) wc.sendInputEvent({ type, x, y, button: "right", clickCount: 1 });
      for (let i = 0; i < 40 && mine === null; i++) await wait(50);
      await wait(100);
      c.mine = mine;
      c.ask = await js("told");
      if (then) Object.assign(c, await then(c.ask));
    } catch (e) {
      c.error = String(e);
    }
    console.log(`CASE ${JSON.stringify(c)}`);
  };
  await js("getSelection().selectAllChildren(p), undefined");
  await press("words", 60, 22);
  await js("getSelection().removeAllRanges(), t.focus(), t.setSelectionRange(0, 0), undefined");
  await press("field", 60, 120, async (ask) => {
    if (!ask) return {};
    await js(`linerShell.call("words", { id: ${ask.id}, act: "selectAll" })`);
    await wait(200);
    return js("({ value: t.value, picked: t.value.slice(t.selectionStart, t.selectionEnd) })");
  });
  await wc.mainFrame.framesInSubtree[1].executeJavaScript("getSelection().selectAllChildren(p), undefined");
  await press("a page inside", 60, 222);
  w.destroy();
  server.close();
}

app.whenReady().then(all).then(
  () => app.exit(0),
  (e) => (console.log(`FAILED ${e && e.stack}`), app.exit(1)),
);
