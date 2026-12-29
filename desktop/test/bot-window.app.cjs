/*
  Run by bot-window.test.ts inside real Electron: the shell itself (main.ts, bundled), on a throwaway home, with a stub page where
  the app's would be. No window is ever shown or focused and nothing is opened outside: what the shell asked for is written down
  instead. Each case prints one JSON line.
*/
const electron = require("electron");
const Module = require("node:module");
const { writeSync } = require("node:fs");
const http = require("node:http");
const { app, BrowserWindow } = electron;

const asked = { opened: [], notes: [], shown: [], blocks: [], rpc: [] };
let front = null;
class Note {
  static isSupported() {
    return true;
  }
  constructor(o) {
    this.o = o;
    this.on = (k, f) => ((this[`_${k}`] = f), this);
  }
  show() {
    asked.notes.push(this);
  }
}
BrowserWindow.prototype.show = function () {
  asked.shown.push(this.id);
};
BrowserWindow.prototype.showInactive = function () {};
BrowserWindow.prototype.focus = function () {
  front = this;
  this.emit("focus");
};
BrowserWindow.getFocusedWindow = () => front;
app.focus = () => {};
// The menu bar item, which would show in this computer's own, and the computer kept awake, are written down too.
let menu = null;
let pressTray = () => {};
class Tray {
  on(k, f) {
    // Its menu: a click opens the panel (tray-panel.test.ts).
    if (k === "right-click") pressTray = f;
  }
  setToolTip() {}
  setImage() {}
  setTitle() {}
  destroy() {}
  popUpContextMenu(m) {
    menu = m;
  }
}
const powerSaveBlocker = { start: (kind) => asked.blocks.push(kind) - 1, isStarted: () => true, stop: (id) => (asked.blocks[id] = "over") };
const own = { Tray, powerSaveBlocker, Notification: Note, shell: new Proxy(electron.shell, { get: (t, k) => (k === "openExternal" ? async (u) => void asked.opened.push(u) : t[k]) }) };
const load = Module._load;
const stand = new Proxy(electron, { get: (t, k) => own[k] ?? t[k] });
Module._load = function (id, ...rest) {
  return id === "electron" ? stand : load.call(this, id, ...rest);
};

const page = `<!doctype html><title>Liner Code</title><script>const b=new URLSearchParams(location.search).get("bot");if(b)document.title=b;window.said=[];linerShell.onCommand((c)=>said.push(c))</script><body style="margin:0"><a id="a" target="_blank" href="https://example.com/x" style="position:fixed;left:20px;top:100px;width:120px;height:40px">A link</a>`;
// A person's click, through the browser's own input: one inside a page the window shows is told in that page's own coordinates.
const press = async (w, x, y) => {
  const d = w.webContents.debugger;
  if (!d.isAttached()) d.attach("1.3");
  for (const type of ["mousePressed", "mouseReleased"]) await d.sendCommand("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  await wait(400);
};
// Written at once: what is still on its way when the app exits would be lost.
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
const call = (w, method, params = {}) => js(w, `linerShell.call(${JSON.stringify(method)}, ${JSON.stringify(params)}).then((v) => ({ ok: v }), (e) => ({ no: e.message }))`);
// Before its first page a window has no address.
const at = (w) => new URL(w.webContents.getURL() || "about:blank");
const loaded = (w, bot) => until(() => !w.isDestroyed() && at(w).protocol === "http:" && at(w).searchParams.get("bot") === bot && !w.webContents.isLoading(), `the page of ${bot}`);
const prefs = (w) => (({ contextIsolation, sandbox, nodeIntegration, webviewTag, webSecurity }) => ({ contextIsolation, sandbox, nodeIntegration, webviewTag: Boolean(webviewTag), webSecurity }))(w.webContents.getLastWebPreferences());

const server = http.createServer((req, res) => {
  if (!req.url.startsWith("/rpc")) return res.setHeader("content-type", "text/html").end(page);
  let body = "";
  req.on("data", (d) => (body += d)).on("end", () => (asked.rpc.push(JSON.parse(body)), res.setHeader("content-type", "application/json").end('{"ok":true,"result":null}')));
});
server.listen(0, "127.0.0.1", async () => {
  // The shell talks to an engine by this port alone, so to no engine on this computer.
  process.env.LINER_PORT = String(server.address().port);
  process.env.LINER_UI_URL = `http://127.0.0.1:${server.address().port}/`;
  try {
    require(process.env.SHELL_BUNDLE);
    await app.whenReady();
    app.dock?.hide();
    const main = await until(() => BrowserWindow.getAllWindows()[0], "a window");
    await loaded(main, null);
    front = main;

    say("bad ids", [await call(main, "botWindow", { bot: "../x", thread: "th_a" }), await call(main, "botWindow", { bot: "a", thread: "b&c" }), BrowserWindow.getAllWindows().length]);
    await call(main, "botWindow", { bot: "cove", thread: "th_cove" });
    const cove = await until(() => BrowserWindow.getAllWindows().find((w) => w !== main), "the bot's window");
    await loaded(cove, "cove");
    await call(main, "botWindow", { bot: "cove", thread: "th_cove" });
    say("one a bot", { windows: BrowserWindow.getAllWindows().length, forward: front === cove, title: cove.getTitle(), size: cove.getSize(), min: cove.getMinimumSize() });
    say("the same guards", { main: prefs(main), bot: prefs(cove), node: await js(cove, "typeof require + typeof process"), bridge: await js(cove, "typeof linerShell.call") });

    // It never leaves the app's page, and a link opens in the browser.
    await js(cove, `location.href = "http://127.0.0.1:1/away"`).catch(() => {});
    await js(cove, `window.open("https://example.com/by-itself") === null`);
    await wait(200);
    const unpressed = [...asked.opened];
    await press(cove, 60, 120);
    const inBot = asked.opened.splice(0);
    await press(main, 60, 120);
    say("stays", { bot: at(cove).searchParams.get("bot"), unpressed, inBot, inMain: asked.opened.splice(0), windows: BrowserWindow.getAllWindows().length });

    // A page shown in the app's window (the Browser's, on another site of this Mac) that goes on trying to open an address, and one with a button.
    const site = (name) => new Promise((ok) => { const s = require("node:http").createServer((_q, r) => r.writeHead(200, { "content-type": "text/html" }).end(`<body style="margin:0"><button style="width:100px;height:60px" onclick="window.open('https://example.com/${name}')">Go</button><script>setInterval(() => window.open("https://example.com/${name}"), 80)</script>`)); s.listen(0, "localhost", () => ok(`http://localhost:${s.address().port}/`)); });
    const [one, two] = [await site("one"), await site("two")];
    await js(main, `for (const [i, u] of ${JSON.stringify([one, two])}.entries()) { const f = document.createElement("iframe"); f.src = u; f.style.cssText = "position:fixed;border:0;width:200px;height:120px;top:200px;left:" + (20 + i * 300) + "px"; document.body.append(f); }`);
    await wait(900);
    const alone = asked.opened.splice(0);
    await press(main, 700, 500);
    const inApp = asked.opened.splice(0);
    await press(main, 340, 220);
    say("pages", { alone, app: inApp, second: asked.opened.splice(0) });
    await js(main, `document.querySelectorAll("iframe").forEach((f) => f.remove())`);

    // The menu's commands and what it asks for go to the app's own window.
    await call(cove, "inMain", { command: "open:th_work" });
    await call(cove, "inMain", { command: "open-path:/etc" });
    await call(cove, "inMain", { command: "close-design" });
    await wait(100);
    say("asks the app", { main: await js(main, "said"), bot: await js(cove, "said"), forward: front === main });

    // Notices: with its window in front, news of its own chat says itself; of another session it does not.
    front = cove;
    await call(main, "notify", { title: "Cove", body: "asks", threadId: "th_cove" });
    await call(main, "notify", { title: "Other", body: "asks", threadId: "th_other" });
    front = main;
    await call(main, "notify", { title: "Other", body: "asks", threadId: "th_other" });
    front = null;
    await call(main, "notify", { title: "Cove", body: "asks", threadId: "th_cove" });
    const notes = asked.notes.map((n) => n.o.title);
    asked.notes.at(-1)._click();
    const forward = front === cove;
    await wait(50);
    say("notices", { notes, forward, main: (await js(main, "said")).length });

    // Kept awake while agents work by the one switch, Settings': the page says it, and the menu bar item's tick is the same one.
    const status = { show: true, working: [], needs: [], running: 1, asking: [] };
    const held = () => asked.blocks.filter((b) => b !== "over");
    await call(main, "status", { ...status, keepAwake: false });
    const off = held();
    await call(main, "status", { ...status, keepAwake: true });
    const on = held();
    await call(main, "status", { ...status, running: 0, keepAwake: true });
    const idle = held();
    const tick = async (keepAwake) => {
      await call(main, "status", { ...status, keepAwake });
      menu = null;
      pressTray();
      const item = await until(() => menu?.items.find((i) => i.type === "checkbox"), "the tick");
      const was = item.checked;
      item.click();
      return [was, (await until(() => asked.rpc.find((r) => r.method === "settings.save"), "the switch saved")).params];
    };
    const ticks = [await tick(true)];
    asked.rpc.length = 0;
    ticks.push(await tick(false));
    await call(main, "status", { ...status, running: 0, show: false, keepAwake: true });
    say("awake", { off, on, idle, ticks });

    // The look, for the next launch: the side it is on is known as soon as it is set.
    const fs = require("node:fs");
    const kept = async () => (await wait(500), (({ appearance, material, ground, groundDark }) => ({ appearance, material, ground, groundDark }))(JSON.parse(fs.readFileSync(`${process.env.LINER_HOME}/shell/shell.json`, "utf8"))));
    await call(main, "setAppearance", { theme: "dark" });
    await call(main, "setMaterial", { material: "solid", ground: "#000000" });
    const dark = await kept();
    await call(main, "setAppearance", { theme: "light" });
    await call(main, "setMaterial", { material: "solid", ground: "red}</style>" });
    const light = await kept();
    await call(main, "setAppearance", { theme: "system" });
    await call(main, "setMaterial", { material: "solid", ground: "#f3f3f4" });
    say("look kept", { dark, light, system: (await kept()).appearance ?? "none" });

    // A second window of the app hears the same news: one notice all the same, from whichever is left when the other closes.
    const at0 = asked.notes.length;
    electron.Menu.getApplicationMenu().items.find((i) => i.label === "File").submenu.items.find((i) => i.label === "New Window").click();
    const second = await until(() => BrowserWindow.getAllWindows().find((w) => w !== main && w !== cove), "New Window");
    await loaded(second, null);
    second.focus();
    front = null;
    const news = { title: "Sonnet needs you", body: "Run npm test", threadId: "th_other" };
    for (const w of [main, second]) await call(w, "notify", news);
    const together = asked.notes.length - at0;
    // News of a server's page is told by the windows it is open in alone: a bot's own, or one that isn't the last in front. Two that show it are one notice.
    const at1 = asked.notes.length;
    const far = (body) => ({ title: "Harbour finished", body, own: true });
    await call(cove, "notify", far("in its own window"));
    await call(main, "notify", far("in the window behind"));
    const page = asked.notes.length - at1;
    for (const w of [main, second, cove]) await call(w, "notify", far("in all of them"));
    const shared = asked.notes.length - at1 - page;
    const at2 = asked.notes.length;
    second.destroy();
    await wait(50);
    await call(main, "notify", news);
    say("one notice", { together, after: asked.notes.length - at2, page, shared });

    // The app's window can't be closed by a page's word; closed by hand beside a bot's window, a Mac hides it and goes on.
    await call(main, "closeWindow");
    await wait(100);
    const still = !main.isDestroyed();
    let hid = 0;
    main.hide = () => hid++;
    if (process.platform === "darwin") main.close();
    await wait(100);
    say("the app stays", { still, hid, main: !main.isDestroyed(), bot: !cove.isDestroyed() });

    // Another bot's stands a step aside; each closes on its own, and the app goes on.
    cove.setBounds({ x: 120, y: 120, width: 500, height: 600 });
    await wait(500);
    await call(main, "botWindow", { bot: "pilot", thread: "th_pilot" });
    const pilot = await until(() => BrowserWindow.getAllWindows().find((w) => w !== main && w !== cove), "the second bot's window");
    await loaded(pilot, "pilot");
    const [a, b] = [cove.getBounds(), pilot.getBounds()];
    // Not waited for: the page that asks goes with its window, and its answer with it.
    void call(cove, "closeWindow").catch(() => {});
    await until(() => cove.isDestroyed(), "the bot's window closed");
    say("on its own", { aside: [b.x - a.x, b.y - a.y], size: [b.width === a.width, b.height === a.height], main: !main.isDestroyed(), pilot: !pilot.isDestroyed(), windows: BrowserWindow.getAllWindows().length });
    // Opened again after it closed, it is a new window.
    await call(main, "botWindow", { bot: "cove", thread: "th_cove" });
    await until(() => BrowserWindow.getAllWindows().length === 3, "opened again");
    say("again", true);
    app.exit(0);
  } catch (e) {
    writeSync(1, `FAILED ${e.stack}\n`);
    app.exit(1);
  }
});
