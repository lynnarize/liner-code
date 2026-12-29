/*
  Run by tray-panel.test.ts inside real Electron: the shell itself (main.ts, bundled), on a throwaway home, with a stub page for the
  app's and for the panel's. No window is ever shown or focused: what the shell asked for is written down instead. Linux has no panel,
  so there the shell is told that it is on Windows. Each case prints one JSON line.
*/
const electron = require("electron");
const Module = require("node:module");
const { writeSync } = require("node:fs");
const http = require("node:http");
const { app, BrowserWindow } = electron;
if (process.platform === "linux") {
  Object.defineProperty(process, "platform", { value: "win32" });
  app.setAppUserModelId = () => {};
}

const visible = new Set();
BrowserWindow.prototype.show = function () {
  visible.add(this.id);
};
BrowserWindow.prototype.hide = function () {
  visible.delete(this.id);
};
BrowserWindow.prototype.isVisible = function () {
  return visible.has(this.id);
};
BrowserWindow.prototype.showInactive = function () {};
BrowserWindow.prototype.focus = function () {};
app.focus = () => {};
let menu = null;
const tray = {};
class Tray {
  on(k, f) {
    tray[k] = f;
  }
  setToolTip() {}
  setImage() {}
  setTitle() {}
  destroy() {}
  popUpContextMenu(m) {
    menu = m;
  }
}
const load = Module._load;
const stand = new Proxy(electron, { get: (t, k) => (k === "Tray" ? Tray : t[k]) });
Module._load = function (id, ...rest) {
  return id === "electron" ? stand : load.call(this, id, ...rest);
};

/** Whether the panel's page says how tall it is, as the real one does once it is drawn. */
let speaks = false;
const page = () => `<!doctype html><title>Liner Code</title><script>window.said=[];linerShell.onCommand((c)=>said.push(c));if(new URLSearchParams(location.search).get("tray")&&${speaks})linerShell.call("trayHeight",{px:300})</script><body>`;
const say = (name, v) => writeSync(1, `CASE ${JSON.stringify({ name, v })}\n`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what) => {
  for (let i = 0; i < 200; i++) {
    const v = await f();
    if (v) return v;
    await wait(25);
  }
  throw new Error(`never: ${what}`);
};
const js = (w, code) => w.webContents.executeJavaScript(code);
const call = (w, method, params = {}) => js(w, `linerShell.call(${JSON.stringify(method)}, ${JSON.stringify(params)}).then(() => "done", (e) => "refused")`);
const isPanel = (w) => new URL(w.webContents.getURL() || "about:blank").searchParams.get("tray") === "1";
const panel = () => BrowserWindow.getAllWindows().find(isPanel);
const server = http.createServer((req, res) => {
  if (!req.url.startsWith("/rpc")) return res.setHeader("content-type", "text/html").end(page());
  req.resume().on("end", () => res.setHeader("content-type", "application/json").end('{"ok":true,"result":[]}'));
});
server.listen(0, "127.0.0.1", async () => {
  process.env.LINER_PORT = String(server.address().port);
  process.env.LINER_UI_URL = `http://127.0.0.1:${server.address().port}/`;
  try {
    require(process.env.SHELL_BUNDLE);
    await app.whenReady();
    app.dock?.hide();
    const main = await until(() => BrowserWindow.getAllWindows()[0], "a window");
    await until(() => main.webContents.getURL().startsWith("http") && !main.webContents.isLoading(), "the app's page");
    await call(main, "status", { show: true, working: [], needs: [{ id: "th_a", title: "Tides", waiting: false }], running: 0, asking: [], keepAwake: true });
    const area = electron.screen.getPrimaryDisplay().workArea;
    const item = { x: area.x + 300, y: area.y, width: 40, height: 20 };
    const click = () => tray.click({}, item);

    // A page that never says it is there: the menu opens in its place, and no window is left.
    click();
    await until(() => menu, "the menu");
    say("no page", { menu: menu.items.map((i) => i.label), panel: Boolean(panel()) });

    speaks = true;
    menu = null;
    click();
    const w = await until(() => [panel()].find((x) => x && visible.has(x.id)), "the panel");
    const b = w.getBounds();
    const p = w.webContents.getLastWebPreferences();
    say("opens", { menu, at: [b.x - item.x, b.y - item.y], size: [b.width, b.height], guards: [p.contextIsolation, p.sandbox, p.nodeIntegration], top: w.isAlwaysOnTop() });
    await call(w, "trayHeight", { px: 9000 });
    say("tallest", w.getBounds().height <= Math.min(540, area.height));

    // It may ask for its own few things and nothing else of the shell's.
    const no = {};
    for (const m of ["snapshot", "shotUrl", "openIn", "openExternal", "runInTerminal", "keychainSet", "status", "notify", "badge", "quit", "setAppearance", "pickFolder"]) no[m] = await call(w, m);
    say("refused", no);
    // Nor does the app's window have the panel's.
    say("not the app's", await call(main, "trayHide"));
    await js(w, `location.href = "http://127.0.0.1:1/away"`).catch(() => {});
    await wait(150);
    say("stays", { panel: isPanel(w), opened: await js(w, `window.open("https://example.com") === null`) });

    // What it opens is opened in the app's window, and it goes.
    await call(w, "inMain", { command: "open:th_a" });
    await wait(50);
    say("opens in the app", { main: await js(main, "said"), panel: await js(w, "said"), gone: !visible.has(w.id) });

    // The press that took the keyboard from it is the same one that is a click on the item: it closed it.
    click();
    await wait(50);
    const same = visible.has(w.id);
    await wait(350);
    click();
    await until(() => visible.has(w.id), "opened again");
    w.emit("blur");
    const blurred = visible.has(w.id);
    await wait(350);
    click();
    await until(() => visible.has(w.id), "and again");
    click();
    await wait(50);
    say("goes", { same, blurred, again: visible.has(w.id), windows: BrowserWindow.getAllWindows().length });

    menu = null;
    tray["right-click"]();
    await until(() => menu, "the menu by a right-click");
    say("right-click", menu.items.filter((i) => i.type !== "separator").map((i) => i.label));

    // Off the Mac the app quits as its window closes, which a panel kept out of sight would have held up.
    if (process.platform !== "darwin") {
      app.on("will-quit", () => say("holds nothing open", true));
      main.destroy();
      await wait(3000);
      throw new Error("the app goes on with no window");
    }
    app.exit(0);
  } catch (e) {
    writeSync(1, `FAILED ${e.stack}\n`);
    app.exit(1);
  }
});
