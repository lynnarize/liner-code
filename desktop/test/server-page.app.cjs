/*
  Run by server-page.test.ts inside real Electron: the app's own index.html, without its bundle, in a window with the shell's preload,
  holding a frame of the same page for a server (?at=…), as ServerPage.tsx makes one, and two that aren't: the same address in a frame
  such as the Browser's, and the app's page with no server. Prints one JSON line: what each was lent, by which door a call of the
  server's page reaches the shell, and whether that page can load anything of another address on this Mac.
*/
const { app, BrowserWindow, ipcMain } = require("electron");
const http = require("node:http");
const { readFileSync } = require("node:fs");

app.setPath("userData", process.env.USER_DATA);
app.dock?.hide();
const page = readFileSync(process.env.INDEX_HTML, "utf8").replace(/<script type="module".*?<\/script>/, "");
let win;
ipcMain.on("liner:boot", (e) => (e.returnValue = { base: "http://engine", token: "the-token", machine: "Mac", user: "Sam", platform: "darwin", lights: { x: 1, y: 2 }, clear: false }));
for (const door of ["liner", "liner:page"]) ipcMain.handle(door, (e, method) => ({ ok: true, value: { door, method, main: e.senderFrame === win.webContents.mainFrame } }));
const seen = [];
const other = http.createServer((q, r) => (seen.push(q.url), r.setHeader("access-control-allow-origin", "*"), r.end("private")));
const server = http.createServer((q, r) => {
  r.setHeader("content-type", "text/html");
  r.end(q.url.startsWith("/?at=") || q.url === "/bare" ? page : page.replace("</body>", '<iframe class="lc-srvp-f" src="/?at=srv_1"></iframe><iframe class="lc-br-frame" src="/?at=srv_1"></iframe><iframe class="lc-srvp-f" src="/bare"></iframe></body>'));
});
const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
Promise.all([listen(server), listen(other), app.whenReady()]).then(async ([port, far]) => {
  win = new BrowserWindow({ show: false, webPreferences: { preload: process.env.PRELOAD, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  await win.loadURL(`http://127.0.0.1:${port}/`);
  const got = await win.webContents.executeJavaScript(`(async () => {
    const f = frames[0];
    const there = "http://127.0.0.1:${far}/";
    const load = (tag) => new Promise((r) => { const x = f.document.createElement(tag); x.onload = x.onerror = () => r(); x[tag === "link" ? "href" : "src"] = there + tag; if (tag === "link") x.rel = "stylesheet"; f.document.body.append(x); setTimeout(r, 1500); });
    const tried = await f.fetch(there + "fetch").then(() => "read", () => "refused");
    await Promise.all([load("img"), load("iframe"), load("script"), load("link")]);
    const inline = f.document.createElement("script"); inline.textContent = "window.ran = true"; f.document.body.append(inline);
    return { ran: f.ran === true, at: f.location.search, lent: f.__LINER__, shell: f.document.documentElement.dataset.shell, call: await f.linerShell.call("openExternal", {}), tried, others: [1, 2].map((i) => [typeof frames[i].__LINER__, typeof frames[i].linerShell]) };
  })()`);
  console.log(JSON.stringify({ ...got, seen }));
  app.quit();
});
