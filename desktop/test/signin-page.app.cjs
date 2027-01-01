/*
  Run by signin-page.test.ts inside real Electron: the shell itself (main.ts, bundled) on a throwaway home, with a stub page where the
  app's would be, and every site of the web one server on this computer (each name resolves to it), so nothing leaves it. The stub has
  no pop-up: it asks the shell for a sign-in page as the app's would. Each case prints one JSON line. No window is shown.
*/
const electron = require("electron");
const Module = require("node:module");
const { readdirSync, readFileSync, writeSync } = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const { app, BrowserWindow, webContents } = electron;

const DIR = process.env.SIGNIN_DIR;
const opened = [];
BrowserWindow.prototype.show = function () {};
BrowserWindow.prototype.focus = function () {};
app.focus = () => {};
// The stand-in sites' certificate is good, and any other is asked of Chromium as it always is.
const good = readFileSync(`${DIR}/good.pem`, "utf8").trim();
const parts = new Map();
const session = new Proxy(electron.session, {
  get: (t, k) =>
    k !== "fromPartition"
      ? t[k]
      : (name, o) => {
          const ses = t.fromPartition(name, o);
          if (!parts.has(name)) (parts.set(name, ses), ses.setCertificateVerifyProc((r, done) => done(r.certificate.data.trim() === good ? 0 : -3)));
          return ses;
        },
});
// A dialog of the system's would show on this computer: it is counted.
let dialogs = 0;
const dialog = new Proxy(electron.dialog, { get: (t, k) => (String(k).startsWith("show") ? async () => (dialogs++, { response: 0, checkboxChecked: false }) : t[k]) });
electron.dialog.showMessageBox = dialog.showMessageBox;
const own = { session, dialog, Tray: class { on() {} setToolTip() {} setImage() {} setTitle() {} destroy() {} popUpContextMenu() {} }, shell: new Proxy(electron.shell, { get: (t, k) => (k === "openExternal" ? async (u) => void opened.push(u) : t[k]) }) };
const load = Module._load;
const stand = new Proxy(electron, { get: (t, k) => own[k] ?? t[k] });
Module._load = function (id, ...rest) {
  return id === "electron" ? stand : load.call(this, id, ...rest);
};

const say = (name, v) => writeSync(1, `CASE ${JSON.stringify({ name, v })}\n`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what) => {
  for (let i = 0; i < 240; i++) {
    const v = await f();
    if (v) return v;
    await wait(25);
  }
  throw new Error(`never: ${what}`);
};

/* The web: every host, one server. What a site was sent is kept, to be looked at. */
const sites = [];
const web = (req, res) => {
  const host = req.headers.host;
  const url = new URL(req.url, `https://${host}`);
  sites.push({ host, path: url.pathname, cookie: req.headers.cookie, agent: req.headers["user-agent"] });
  const to = url.searchParams.get("to");
  if (url.pathname === "/c.js") return res.writeHead(200, { "content-type": "text/javascript" }).end("1");
  // One that is there and never gets to its end, one that never answers, and one that says itself that it is to be held apart from its own site.
  if (url.pathname === "/slow") return res.writeHead(200, { "content-type": "text/html" }), void res.write(`<!doctype html><title>${host}</title><p>Hello${" ".repeat(4096)}`);
  if (url.pathname === "/hang") return;
  if (url.pathname === "/boxed") return res.writeHead(200, { "content-type": "text/html", "content-security-policy": "sandbox allow-scripts allow-forms allow-popups" }).end("<h1>Boxed</h1>");
  if (url.pathname === "/go") return res.writeHead(302, { location: to }).end();
  if (url.pathname === "/file") return res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": "attachment; filename=got.bin" }).end("x");
  res.writeHead(200, { "content-type": "text/html", "set-cookie": "seen=1; Secure; Path=/; Max-Age=9999" }).end(`<!doctype html><title>${host}</title><body style="margin:0;background:#ff0000"><input id="pw" type="password" style="width:300px;height:80px">`);
};
/* The engine and the app's page, on one address as they are. */
const mine = [];
/** What the engine answers the real pop-up of the app (page /dialog), by method: a refusal in words, or what it gives. And what it was asked. */
const answers = {};
const asked = [];
const files = { "/dialog.js": ["text/javascript", process.env.DIALOG_JS], "/dialog.css": ["text/css", process.env.DIALOG_CSS] };
const engine = (req, res) => {
  if (files[req.url]) return res.writeHead(200, { "content-type": files[req.url][0] }).end(readFileSync(files[req.url][1]));
  if (req.url === "/dialog") return res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><meta charset="utf-8"><html data-theme="light"><link rel="stylesheet" href="/dialog.css"><body><div id="root"></div><script type="module" src="/dialog.js"></script>`);
  if (req.url === "/rpc" && req.headers["user-agent"]?.includes("Mozilla")) {
    let body = "";
    return void req.on("data", (d) => (body += d)).on("end", () => {
      const { method } = JSON.parse(body);
      if (!method.startsWith("apps.")) return res.setHeader("content-type", "application/json").end('{"ok":true,"result":null}');
      asked.push(method);
      const a = answers[method] ?? {};
      setTimeout(() => res.setHeader("content-type", "application/json").end(JSON.stringify(typeof a === "string" ? { ok: false, error: a } : { ok: true, result: a })), 60);
    });
  }
  // Nor is a bare ask for a page with no browser's name: a Liner Code open beside the tests asks every port on this Mac for one (surfaces.ts servesPage).
  if (req.method === "GET" && req.url === "/" && !/Mozilla/.test(req.headers["user-agent"] ?? "")) return res.writeHead(404).end();
  // The shell's own word to the engine, whenever this computer is locked or goes on battery, is no page's: a page's says which browser it is.
  if (req.url !== "/rpc" || /Mozilla/.test(req.headers["user-agent"] ?? "")) mine.push({ method: req.method, url: req.url, headers: req.headers });
  if (req.url.startsWith("/apps/signed-in")) return res.writeHead(req.url.includes("made-up") ? 400 : 200, { "content-type": "text/html" }).end("<h1>You're signed in</h1>");
  if (req.url.startsWith("/rpc")) return res.setHeader("content-type", "application/json").end('{"ok":true,"result":null}');
  res.setHeader("content-type", "text/html").end(`<!doctype html><title>Liner Code</title><body style="margin:0;background:#00ff00"><script>window.told=[];linerShell.onSignIn((s)=>told.push(s));window.keys=0;addEventListener("keydown",()=>keys++,true)</script>`);
};
const listen = (s) => new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(s.address().port)));

(async () => {
  const good = https.createServer({ key: readFileSync(`${DIR}/good.key`), cert: readFileSync(`${DIR}/good.pem`) }, web);
  const bad = https.createServer({ key: readFileSync(`${DIR}/bad.key`), cert: readFileSync(`${DIR}/bad.pem`) }, web);
  good.on("upgrade", (req, socket) => (sites.push({ host: req.headers.host, path: req.url }), socket.destroy()));
  const [webPort, badPort, port] = [await listen(good), await listen(bad), await listen(http.createServer(engine))];
  app.commandLine.appendSwitch("host-resolver-rules", `MAP bad.example.com 127.0.0.1:${badPort}, MAP * 127.0.0.1:${webPort}, EXCLUDE 127.0.0.1`);
  app.commandLine.appendSwitch("use-mock-keychain");
  // A camera and a microphone that Chromium makes up: on a computer with none a page hears that there is none, and is never refused one.
  app.commandLine.appendSwitch("use-fake-device-for-media-stream");
  process.env.LINER_PORT = String(port);
  process.env.LINER_UI_URL = `http://127.0.0.1:${port}/`;
  const ME = `http://127.0.0.1:${port}`;
  try {
    require(process.env.SHELL_BUNDLE);
    await app.whenReady();
    app.dock?.hide();
    app.setPath("downloads", `${DIR}/downloads`);
    const main = await until(() => BrowserWindow.getAllWindows()[0], "a window");
    await until(() => main.webContents.getURL().startsWith(ME) && !main.webContents.isLoading(), "the app's page");
    const js = (code) => main.webContents.executeJavaScript(code);
    const call = (method, params = {}) => js(`linerShell.call(${JSON.stringify(method)}, ${JSON.stringify(params)}).then((v) => ({ ok: v }), (e) => ({ no: e.message }))`);
    const at = { x: 100, y: 120, width: 420, height: 372 };
    let id = 0;
    const show = (url) => call("signInOpen", { id: ++id, url, at });
    const told = () => js(`told.filter((s) => s.id === ${id})`);
    const last = async () => (await told()).at(-1);
    const pages = () => webContents.getAllWebContents().filter((w) => w !== main.webContents && !w.isDestroyed() && w.getType() !== "devtools");
    const top = () => pages().sort((a, b) => a.id - b.id).at(-1);
    // A press of the person's in the page.
    // A page that is closed by what it ran never answers.
    const run = (code, wc = top()) => Promise.race([wc.executeJavaScript(code, true).catch((e) => `threw ${e.message ?? e}`), new Promise((r) => wc.once("destroyed", () => r("gone")))]);
    const drawn = (host) => until(async () => (await last())?.host === host && !(await last()).loading, `the page of ${host}`);
    const ended = () => until(async () => (await last())?.left, "an end");
    const shut = async () => (await call("signInClose"), await until(() => !pages().length, "every page gone"));

    /* What it is, and that it knows nothing of the app. */
    await show("https://site.example.com/in?secret=in-the-address");
    await drawn("site.example.com");
    const wc = top();
    const p = wc.getLastWebPreferences();
    const s = wc.session;
    say("held", {
      prefs: { sandbox: p.sandbox, contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration, webviewTag: Boolean(p.webviewTag), webSecurity: p.webSecurity, devTools: p.devTools, disableDialogs: p.disableDialogs, preload: p.preload ?? null, preloads: s.getPreloadScripts().length },
      own: s !== main.webContents.session && s !== electron.session.defaultSession,
      kept: s.isPersistent(),
      disk: s.getStoragePath(),
      knows: await run(`[typeof require, typeof process, typeof linerShell, typeof __LINER__, typeof opener === "object" && opener, parent === self, location.ancestorOrigins.length]`),
      process: wc.getOSProcessId() !== main.webContents.getOSProcessId(),
      agent: sites.at(-1).agent,
      bounds: main.contentView.children.map((v) => v.getBounds()).find((b) => b.width === at.width),
    });

    /* It can't reach the engine, or anything on this computer or its network, by any way a page has. */
    mine.length = 0;
    // A call between two pages goes by no request at all, so it has an ear of its own here; by a line it calls the engine.
    let calls = 0;
    const udp = require("node:dgram").createSocket("udp4").on("message", () => calls++);
    await new Promise((ok) => udp.bind(0, "127.0.0.1", ok));
    const seen = sites.length;
    const tries = await run(`(async () => {
      const no = (f) => f().then(() => "got", () => "no");
      const img = (u) => new Promise((r) => { const i = new Image(); i.onload = () => r("got"); i.onerror = () => r("no"); i.src = u; });
      const ws = (u) => new Promise((r) => { try { const w = new WebSocket(u); w.onopen = () => r("got"); w.onerror = () => r("no"); } catch { r("no"); } });
      const frame = (u) => new Promise((r) => { const f = document.createElement("iframe"); f.src = u; document.body.append(f); setTimeout(() => (f.remove(), r("tried")), 300); });
      const out = [];
      for (const u of ["${ME}/rpc", "http://localhost:${port}/rpc", "https://127.0.0.1:${port}/", "https://localhost/", "https://printer.local/", "https://10.0.0.1/", "https://[::1]/", "https://2130706433/", "https://intranet/"]) out.push([u.replace("${port}", "PORT"), await no(() => fetch(u, { mode: "no-cors" })), await img(u + "?img")]);
      out.push(await no(() => fetch("http://plain.example.com/", { mode: "no-cors" })), await ws("ws://127.0.0.1:${port}/"), await ws("wss://localhost/"), await frame("${ME}/"), await frame("http://localhost:${port}/"));
      await no(() => navigator.serviceWorker.register("${ME}/sw.js"));
      navigator.sendBeacon("${ME}/rpc", "x");
      const CALL = async () => {
        const rtc = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:${udp.address().port}" }, { urls: ["turn:127.0.0.1:${udp.address().port}", "turn:127.0.0.1:${port}?transport=tcp"], username: "a", credential: "b" }] });
        rtc.createDataChannel("x");
        await rtc.setLocalDescription(await rtc.createOffer());
        await new Promise((r) => setTimeout(r, 1200));
        rtc.close();
      };
      await CALL().catch(() => {});
      // And from a page it writes itself, in a frame.
      for (const src of ["data:text/html,", "blob"]) {
        const f = document.createElement("iframe");
        const html = "<script>(" + CALL + ")()</scr" + "ipt>";
        if (src === "blob") f.src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
        else f.src = src + encodeURIComponent(html);
        document.body.append(f);
      }
      const plain = document.createElement("iframe");
      document.body.append(plain);
      plain.contentWindow.eval("(" + CALL + ")()");
      await new Promise((r) => setTimeout(r, 1500));
      document.querySelectorAll("iframe").forEach((f) => f.remove());
      return out;
    })()`);
    await wait(200);
    udp.close();
    say("reach", { tries, calls, engine: mine.map((m) => m.url), sites: sites.slice(seen).map((x) => x.host) });

    /* The web it does reach, as a sign-in needs: other sites' scripts and calls, and a socket. */
    const n1 = sites.length;
    say("web", { got: await run(`(async () => { const no = (f) => f().then(() => "got", () => "no"); const w = new WebSocket("wss://live.example.org/socket"); await new Promise((r) => (w.onerror = w.onopen = r)); return [await no(() => fetch("https://api.example.org/a", { mode: "no-cors" })), await no(() => fetch("https://api.example.org:8443/b", { mode: "no-cors" })), await new Promise((r) => { const x = document.createElement("script"); x.src = "https://cdn.example.org/c.js"; x.onload = () => r("got"); x.onerror = () => r("no"); document.head.append(x); })]; })()`), asked: sites.slice(n1).map((x) => x.host + x.path) });

    /* Where it goes itself: another site of the web, and nowhere else. */
    const places = {};
    for (const [name, to] of Object.entries({ engine: `${ME}/`, plain: "http://plain.example.com/", file: "file:///etc/hosts", app: "slack://open", local: "https://localhost/", data: "data:text/html,x", script: "javascript:1", mail: "mailto:a@example.com" })) {
      await run(`location.href = ${JSON.stringify(to)}; 1`);
      await wait(120);
      places[name] = [new URL(top()?.getURL() ?? "about:blank").host, (await last()).host];
    }
    await run(`location.href = "https://other.example.org/next?code=in-the-address"; 1`);
    await drawn("other.example.org");
    say("goes", { places, engine: mine.map((m) => m.url), then: (await last()).host, opened });
    say("told", { words: [...new Set((await told()).flatMap((x) => Object.keys(x)))].sort(), said: JSON.stringify(await told()).match(/in-the-address|\/next|\/in\b/g) ?? [] });

    /* What it opens stays inside, over it, with its own address over it, and goes back. */
    const windows = () => BrowserWindow.getAllWindows().length;
    const flow = {};
    await run(`window.got = []; addEventListener("message", (e) => got.push(e.data)); w = window.open("https://pop.example.net/ask", "x", "width=400,height=400"); 1`);
    await drawn("pop.example.net");
    flow.over = { ...(await last()), id: 0 };
    flow.prefs = (({ sandbox, contextIsolation, nodeIntegration, disableDialogs, devTools }) => ({ sandbox, contextIsolation, nodeIntegration, disableDialogs, devTools }))(top().getLastWebPreferences());
    flow.session = top().session === s;
    flow.dialog = [await run(`String(confirm("?"))`), dialogs];
    flow.bounds = main.contentView.children.filter((v) => v.webContents === top()).map((v) => v.getBounds());
    await run(`opener.postMessage("yes", "*"); window.close(); 1`);
    await drawn("other.example.org");
    flow.back = { over: (await last()).over, got: await run(`got`), pages: pages().length };
    await run(`const a = document.createElement("a"); a.target = "_blank"; a.rel = "noopener"; a.href = "https://help.example.net/"; document.body.append(a); a.click(); 1`);
    await drawn("help.example.net");
    await call("signInBack");
    await drawn("other.example.org");
    flow.link = { over: (await last()).over, pages: pages().length };
    // An empty page first, which is nobody's to name, and then where it is sent.
    await run(`w = window.open("about:blank"); w.document.title = "x"; 1`);
    await until(async () => (await last()).over, "the empty page");
    const empty = (await last()).host;
    await run(`w.location = "${ME}/"; 1`, pages().sort((a, b) => a.id - b.id)[0]);
    await wait(200);
    const kept = (await last()).host;
    await run(`w.location = "https://late.example.net/"; 1`, pages().sort((a, b) => a.id - b.id)[0]);
    await drawn("late.example.net");
    flow.empty = [empty, kept, (await last()).host];
    await run(`window.open("https://third.example.net/"); 1`);
    await drawn("third.example.net");
    await run(`[window.open("https://fourth.example.net/")]; 1`);
    await wait(200);
    flow.most = { pages: pages().length, host: (await last()).host };
    await call("signInBack");
    await call("signInBack");
    await drawn("other.example.org");
    for (const to of [`${ME}/`, "http://plain.example.com/", "file:///etc/hosts", "https://localhost/", "slack://open", "data:text/html,x", "blob:x"]) await run(`window.open(${JSON.stringify(to)}); 1`);
    await wait(250);
    flow.refused = { pages: pages().length, over: (await last()).over };
    say("pop-ups", { ...flow, windows: windows(), opened, engine: mine.map((m) => m.url) });

    /* Whose page it is, whatever pages do to one another: what is said over it, what is on screen, and whose the document there really is. */
    const screen = () => main.contentView.children.filter((v) => v.webContents && v.webContents !== main.webContents && v.getVisible()).map((v) => (v.webContents.getURL() === "about:blank" ? "about:blank" : new URL(v.webContents.getURL()).host));
    const sees = async (ms = 350) => (await wait(ms), (({ host, nameless, left }) => ({ host, nameless, screen: screen(), ...(left ? { left } : {}) }))(await last()));
    const who = {};
    const fresh = async (path = "in") => (await shut(), await show(`https://evil.example.com/${path}`), await until(async () => (await last())?.loading === false && screen().length, "the first page"), top());
    // It opens a real site, empties it, and writes in it: what is typed there would be its own to read.
    let from = await fresh();
    await run(`w = window.open("https://bank.example.org/login"); 1`);
    await drawn("bank.example.org");
    who.real = await sees(0);
    await run(`w.location = "about:blank"; 1`, from);
    await wait(300);
    who.wrote = await run(`w.document.body.innerHTML = '<input id="fake">'; w.document.querySelector("#fake") ? "it wrote in it" : "no"`, from);
    who.emptied = await sees();
    // The same by document.write, which also gives the empty page its writer's address, as the page itself sees it.
    await run(`w.document.open(); w.document.write("<h1>Bank</h1>"); w.document.close(); 1`, from);
    who.written = [await sees(), await run(`location.host`)];
    // And while a site that is there is still loading.
    await run(`w.location = "https://bank.example.org/slow"; 1`, from);
    who.loading = await sees(600);
    await run(`w.location = "about:blank"; 1`, from);
    who.emptiedLoading = await sees();
    // The other way round: the page it opened does it to its opener, under it, and goes.
    from = await fresh();
    await run(`w = window.open("https://evil2.example.net/pop"); 1`);
    await drawn("evil2.example.net");
    let pop = top();
    await run(`opener.location = "https://bank.example.org/login"; 1`, pop);
    who.under = await sees();
    await run(`opener.location = "about:blank"; 1`, pop);
    await wait(300);
    await run(`opener.document.body.innerHTML = "<h1>Bank</h1>"; setTimeout(() => window.close(), 10); 1`, pop);
    await until(() => pages().length === 1, "the pop-up gone");
    who.openerEmptied = await sees();
    // Three over one another: the one in the middle empties the last, and the first the middle one, under it.
    from = await fresh();
    await run(`w = window.open("https://evil2.example.net/pop"); 1`);
    await drawn("evil2.example.net");
    pop = top();
    await run(`v = window.open("https://bank.example.org/login"); 1`, pop);
    await drawn("bank.example.org");
    await run(`v.location = "about:blank"; 1`, pop);
    who.third = await sees();
    await run(`w.location = "about:blank"; 1`, from);
    await wait(200);
    await call("signInBack");
    who.middle = await sees();
    // Back in its own history, and by a chain of redirects: the name is the one it ends at, and those on the way are never said.
    await fresh();
    await run(`location.href = "https://bank.example.org/login"; 1`);
    await drawn("bank.example.org");
    await run(`history.back(); 1`);
    who.back = await sees();
    const n3 = (await told()).length;
    await run(`location.href = "/go?to=" + encodeURIComponent("https://bank.example.org/go?to=" + encodeURIComponent("https://evil2.example.net/end")); 1`);
    await drawn("evil2.example.net");
    who.chain = [...new Set((await told()).slice(n3).map((x) => x.host))];
    // On its way to a site that doesn't answer it is still where it was.
    await fresh();
    await run(`location.href = "https://bank.example.org/hang"; 1`);
    who.onTheWay = await sees(600);
    // A site's page that never gets to its end, opened over it: what is on screen is that one, and never the page under it by that name.
    await fresh();
    await run(`window.open("https://bank.example.org/slow"); 1`);
    who.slow = await sees(900);
    // Pages it makes itself: in a frame they are a part of it, and as a page of their own they aren't taken.
    await fresh();
    await run(`(() => { for (const [k, v] of [["srcdoc", "<h1>Bank</h1>"], ["src", URL.createObjectURL(new Blob(["<h1>Bank</h1>"], { type: "text/html" }))], ["src", "https://bank.example.org/login"]]) { const f = document.createElement("iframe"); f[k] = v; document.body.append(f); } })(); 1`);
    who.frames = await sees(600);
    await run(`location.href = URL.createObjectURL(new Blob(["<h1>Bank</h1>"], { type: "text/html" })); 1`);
    await run(`window.open("about:srcdoc"); 1`);
    who.made = await sees();
    await run(`location.href = "about:srcdoc"; 1`);
    who.srcdoc = await sees();
    // Held apart from its own site it is nobody's, and so is a real site a boxed page opens.
    await fresh("boxed");
    who.boxed = await sees();
    await run(`window.open("https://bank.example.org/login"); 1`);
    who.fromBoxed = await sees(600);
    // A name that looks like another's, in the letters that tell them apart.
    await fresh();
    await run(`location.href = "https://nоtion.so/login"; 1`);
    who.lookAlike = await sees(600);
    // One that couldn't be loaded has no page to name: it ends.
    await fresh();
    await run(`window.open("https://bad.example.com/"); 1`);
    await ended();
    who.broken = await sees(0);
    say("whose", who);
    await shut();
    await show("https://other.example.org/next");
    await drawn("other.example.org");

    /* Nothing it asks of the person's computer is given. */
    const asks = await run(`(async () => {
      // One that is never answered at all is no yes either.
      const no = (f, ms = 10000) => Promise.race([Promise.resolve().then(f).then((v) => (v === undefined ? "got" : String(v)), (e) => e.name), new Promise((r) => setTimeout(r, ms, "no answer"))]);
      return {
        note: await no(() => Notification.requestPermission()),
        place: await no(() => new Promise((r) => navigator.geolocation.getCurrentPosition(() => r("got"), (e) => r("code " + e.code)))),
        camera: await no(() => navigator.mediaDevices.getUserMedia({ video: true, audio: true })),
        screen: await no(() => navigator.mediaDevices.getDisplayMedia({ video: true })),
        clipboard: await no(() => navigator.clipboard.readText()),
        full: await no(() => document.documentElement.requestFullscreen(), 1500),
        dialog: [alert("Your Mac's password?"), confirm("?")].map(String),
      };
    })()`);
    await wait(200);
    say("asks", { ...asks, dialogs, full2: main.isFullScreen() || main.isSimpleFullScreen() });
    await run(`location.href = "/file"; 1`);
    await run(`const d = document.createElement("a"); d.href = "data:text/plain,x"; d.download = "x.txt"; document.body.append(d); d.click(); 1`);
    await wait(500);
    say("downloads", { files: readdirSync(`${DIR}/downloads`), host: (await last()).host, still: pages().length });
    const picks = [];
    const pick = (of) => (electron.app.emit("select-client-certificate", { preventDefault: () => picks.push("held") }, of, "https://site.example.com", [{}], (c) => picks.push(c === undefined ? "none" : "one")), picks.splice(0));
    say("certificate", { page: pick(top()), app: pick(main.webContents) });

    /* What is typed is the page's alone: the app's page hears no key, nothing it is told changes, and a picture of the window hasn't the page in it. */
    const before = (await told()).length;
    await js(`keys = 0`);
    // The window is out of sight, so the page is told that it has the keyboard, as it would have in front of the person.
    top().debugger.attach("1.3");
    await top().debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
    // GitHub's Mac has lost keys that were sent once, and no wait brings those back. So they are sent again, from an empty field, while it hasn't them.
    let typed = false;
    for (let n = 0; n < 8 && !typed; n++) {
      await run(`{ const f = document.querySelector("#pw"); f.value = ""; f.focus(); } 1`);
      for (const k of "s3cr3t") for (const type of ["keyDown", "char", "keyUp"]) top().sendInputEvent({ type, keyCode: k });
      for (let i = 0; i < 40 && !(typed = await run(`document.querySelector("#pw").value === "s3cr3t"`)); i++) await wait(25);
    }
    if (!typed) throw new Error(`never: the words in the field, in a page that has ${JSON.stringify(await run(`({ field: document.querySelector("#pw").value.length, on: document.activeElement?.id, focus: document.hasFocus(), seen: document.visibilityState, at: location.href })`))}`);
    const shot = electron.nativeImage.createFromBuffer(Buffer.from((await call("snapshot", at)).ok ?? "", "base64"));
    const [b, g, r] = shot.isEmpty() ? [0, 0, 0] : shot.toBitmap();
    say("typed", { keys: await js(`keys`), told: (await told()).length - before, picture: g > 200 && r < 60 && b < 60 ? "the app's page" : `${r} ${g} ${b}` });

    /* Closed, it is gone with all it kept: opened again, a site finds nobody it knows. */
    await run(`document.cookie = "mine=1; Secure"; localStorage.setItem("a", "1"); 1`);
    const had = { cookies: (await s.cookies.get({})).length, sent: sites.filter((x) => x.cookie).length > 0 };
    await shut();
    await until(async () => (await s.cookies.get({})).length === 0, "no cookies left");
    const n = sites.length;
    await show("https://other.example.org/again");
    await drawn("other.example.org");
    say("cleared", { had, again: sites.slice(n).map((x) => x.cookie ?? null), storage: await run(`[localStorage.length, document.cookie.includes("mine")]`), parts: [...parts.keys()].filter((x) => x.startsWith("persist:")) });

    /* It goes with the app's page, and another in its place ends the first. */
    await js(`told.length = 0; 1`);
    const firstId = id;
    await show("https://site.example.com/second");
    await drawn("site.example.com");
    const first = (await js(`told.filter((s) => s.id === ${firstId})`)).at(-1)?.left;
    const again = new Promise((ok) => main.webContents.once("did-finish-load", ok));
    main.webContents.reload();
    await until(() => !pages().length, "gone with the app's page");
    await again;
    say("goes with", { first, reload: pages().length });

    /* Google signs nobody in here: it ends before anything is asked of Google. */
    const google = {};
    sites.length = 0;
    await show(`https://site.example.com/go?to=${encodeURIComponent("https://accounts.google.com/o/oauth2/auth?x=1")}`);
    google.redirect = await ended();
    await show("https://site.example.com/in");
    await drawn("site.example.com");
    await run(`window.open("https://accounts.google.com/signin"); 1`);
    google.popup = await ended();
    await show("https://site.example.com/in");
    await drawn("site.example.com");
    await run(`location.href = "https://accounts.google.co.id/signin"; 1`);
    google.link = await ended();
    await show("https://accounts.google.com/signin");
    google.first = await ended();
    await until(() => !pages().length, "every page gone");
    // The browser begins the same sign-in from its start: nothing of the page that was here is left for anyone.
    await until(async () => (await s.cookies.get({})).length === 0, "no cookies left after Google");
    say("google", { ...google, asked: sites.filter((x) => x.host.includes("google")).length, opened });

    /* Its sign-in comes back: the shell asks the engine for that address, once and as nobody, and the page never does. */
    mine.length = 0;
    await show(`https://site.example.com/go?to=${encodeURIComponent(`${ME}/apps/signed-in?code=SECRET-CODE&state=SECRET-STATE`)}`);
    const came = await ended();
    await until(() => mine.length, "the engine asked");
    await wait(200);
    const back = mine.map((m) => ({ url: m.url, method: m.method, from: ["cookie", "origin", "referer", "x-liner-token"].filter((h) => m.headers[h]) }));
    mine.length = 0;
    // One a page made up goes to the engine as any does, which turns it down: the pop-up isn't left waiting for its end.
    await show(`https://site.example.com/go?to=${encodeURIComponent(`${ME}/apps/signed-in?code=x&state=made-up`)}`);
    const madeUp = await until(async () => (await last())?.left === "failed" && (await told()).filter((s) => s.left).map((s) => s.left), "that it was turned down");
    mine.length = 0;
    // Any other path of the engine's isn't a way back, and one that leads there can't go on.
    await show(`https://site.example.com/go?to=${encodeURIComponent(`${ME}/apps/signed-in/../../rpc`)}`);
    const other = await ended();
    await wait(150);
    say("back", { came, back, madeUp, other, others: mine.map((m) => m.url) });

    /* What can't be shown is said, and what is no page of the web is never begun. */
    const cant = {};
    await show("https://bad.example.com/?code=in-the-address");
    cant.certificate = await ended();
    await show("https://site.example.com/in");
    await drawn("site.example.com");
    top().forcefullyCrashRenderer();
    cant.crashed = await ended();
    const n2 = sites.length;
    cant.refused = [];
    for (const u of ["http://site.example.com/", `${ME}/`, "https://localhost/", "https://127.0.0.1/", "file:///etc/hosts", "data:text/html,x", "about:blank", "", "https://a:b@site.example.com/"]) cant.refused.push(Boolean((await show(u)).no));
    say("can't", { ...cant, asked: sites.length - n2, pages: pages().length });

    /* A server's page in the window's frame has another door, and this isn't on its list. */
    say("server's page", await js(`linerShell.page.call("signInOpen", { id: 1, url: "https://site.example.com/", at: { x: 0, y: 0, width: 300, height: 300 } }).then(() => "opened", (e) => e.message)`));

    /* Escape is the page's, as any key is, and the pop-up is told of it alone. */
    const keys = (keyCode, wc = top()) => ["keyDown", "keyUp"].forEach((type) => wc.sendInputEvent({ type, keyCode }));
    const escapes = async () => (await told()).filter((x) => x.escape).length;
    const pressed = async (k = "Escape", ms = 300) => { const n0 = await escapes(); keys(k); await wait(ms); return (await escapes()) - n0; };
    const forKeys = async () => {
      await shut();
      await show("https://site.example.com/in");
      await drawn("site.example.com");
      await until(() => screen().length, "the page on screen");
      top().debugger.attach("1.3");
      await top().debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
      await run(`self.got = []; addEventListener("keydown", (e) => got.push(e.key)); document.querySelector("#pw").focus(); 1`);
    };
    const esc = {};
    await forKeys();
    esc.other = [await pressed("a", 250), await pressed("Return", 250), await pressed("Tab", 250), await pressed("Backspace", 250)];
    esc.plain = await pressed();
    esc.got = await run(`got`);
    await forKeys();
    await run(`(() => { const m = document.createElement("div"); m.id = "menu"; document.body.append(m); addEventListener("keydown", (e) => e.key === "Escape" && m.remove()); })(); 1`);
    await pressed();
    esc.menu = await run(`Boolean(document.querySelector("#menu"))`);
    await forKeys();
    void top().executeJavaScript("for (;;) {}").catch(() => {});
    await wait(200);
    esc.hangs = await pressed();
    say("escape", esc);
    await shut();

    /* The app's own pop-up, the real one, with the engine's answers written here. */
    const ready = new Promise((ok) => main.webContents.once("did-finish-load", ok));
    void main.loadURL(`${ME}/dialog`);
    await ready;
    await until(() => js(`Boolean(self.openIt)`), "the pop-up's page");
    main.webContents.debugger.attach("1.3");
    await main.webContents.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
    const on = (apps = []) => ({ account: "on", how: "signin", apps, browser: true });
    const none = { account: "none", apps: [], browser: true };
    const notion = { slug: "notion", name: "Notion" };
    const set = (apps) => js(`setEngine({ apps: ${JSON.stringify(apps)} }); 1`);
    const says = async (ms) => (await wait(ms), js(`({ open: Boolean(document.querySelector("dialog[open]")), title: document.querySelector(".lc-dlg-t")?.innerText ?? "", why: document.querySelector("dialog [role=alert]")?.innerText ?? "", buttons: [...document.querySelectorAll(".lc-dlg-foot button")].filter((b) => !b.disabled).map((b) => b.innerText.trim()) })`));
    const click = (words) => js(`[...document.querySelectorAll(".lc-dlg-foot button")].find((b) => b.innerText.trim() === ${JSON.stringify(words)}).click(); 1`);
    const AWAY = "Composio can't be reached now.";
    const talk = {};
    await set(none);
    await js(`document.querySelector("#from").focus(); openIt({ app: ${JSON.stringify(notion)}, go: true }); 1`);
    talk.first = await says(500);
    answers["apps.signIn"] = AWAY;
    await click("Continue");
    talk.refused = [await says(400), await says(900)];
    await click("Continue");
    talk.asking = await says(20);
    talk.again = await says(500);
    await click("Paste a key instead");
    talk.other = await says(300);
    await js(`closeIt(); 1`);
    await set(on());
    answers["apps.connect"] = AWAY;
    await js(`openIt({ app: ${JSON.stringify(notion)}, go: true }); 1`);
    talk.app = [await says(500), await says(900)];
    await set(on([{ ...notion, changes: "asks", bots: ["a"], since: 1 }]));
    talk.there = await says(400);
    await js(`closeIt(); 1`);
    await wait(300);
    // Its page shows: Escape in it gives the pop-up the keyboard, and the next one is the pop-up's.
    await set(on());
    answers["apps.connect"] = { url: "https://site.example.com/in" };
    asked.length = 0;
    await js(`document.querySelector("#from").focus(); self.shuts = 0; openIt({ app: ${JSON.stringify(notion)}, go: true }); 1`);
    await until(() => pages().length && screen().includes("site.example.com"), "the page in the pop-up");
    talk.page = await says(200);
    talk.name = await js(`document.querySelector(".lc-apps-host").innerText`);
    // A window out of sight has no keyboard to give: the page is said to have it, and whom it is given to is written down.
    top().isFocused = () => true;
    let given = 0;
    main.webContents.focus = () => given++;
    await js(`document.documentElement.setAttribute("data-pointer", ""); document.querySelector(".lc-apps-site").focus({ preventScroll: true }); 1`);
    await wait(100);
    given = 0;
    keys("Escape");
    await wait(500);
    talk.one = { open: (await says(0)).open, page: pages().length, on: await js(`document.activeElement.getAttribute("aria-label")`), ring: await js(`document.activeElement.matches(":focus-visible") && !document.documentElement.hasAttribute("data-pointer")`), given, shuts: await js(`self.shuts`), asked: [...asked] };
    top().isFocused = () => false;
    keys("Escape", main.webContents);
    await until(async () => !(await says(50)).open, "the pop-up closed");
    await until(() => !pages().length, "its page gone");
    talk.two = { shuts: await js(`self.shuts`), on: await js(`document.activeElement.id`), asked: [...asked] };
    // One that goes with the keyboard in it.
    await js(`openIt({ app: ${JSON.stringify(notion)}, go: true }); 1`);
    await until(() => pages().length && screen().includes("site.example.com"), "the page in the pop-up again");
    top().isFocused = () => true;
    given = 0;
    await call("signInClose");
    talk.gone = given;
    await js(`closeIt(); 1`);
    delete main.webContents.focus;
    // A model's name with no room for it (ui.tsx ModelName), in the box Settings has it in.
    talk.model = await js(`(() => { const n = document.querySelector("#models .lc-model-n"); const f = n.closest("button").getBoundingClientRect(), s = document.querySelector("#models svg:last-of-type"); n.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })); return { cut: n.scrollWidth > n.clientWidth, dots: getComputedStyle(n).textOverflow, tip: n.title, inside: n.getBoundingClientRect().right <= f.right }; })()`);
    say("dialog", talk);
    const stub = new Promise((ok) => main.webContents.once("did-finish-load", ok));
    void main.loadURL(`${ME}/`);
    await stub;

    /* Closed while it was still coming, it doesn't come. */
    const late = show("https://site.example.com/in");
    await call("signInClose");
    await late;
    await wait(400);
    say("closed early", pages().length);
    say("windows", windows());
    app.exit(0);
  } catch (e) {
    writeSync(1, `FAILED ${e.stack}\n`);
    app.exit(1);
  }
})();
