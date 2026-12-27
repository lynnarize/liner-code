/*
  Run by rings.test.ts inside real Electron: a pop-up of the app's with a row of choices, tiles and a field, pressed and typed at with real presses and keys.
  What has a ring round it after each is printed as one JSON line.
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
  const w = new BrowserWindow({ show: false, width: 900, height: 800, useContentSize: true, paintWhenInitiallyHidden: true, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  const wc = w.webContents;
  const js = (code) => wc.executeJavaScript(code);
  await wc.loadURL(`http://127.0.0.1:${server.address().port}/`);
  // A window that isn't shown has no keyboard: with this its page is as a page in front is.
  wc.debugger.attach("1.3");
  await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
  await wait(700);
  const key = async (keyCode) => (["keyDown", "keyUp"].forEach((type) => wc.sendInputEvent({ type, keyCode })), await wait(120));
  const press = async (id) => {
    const p = await js(`(() => { const r = document.getElementById("${id}").getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    for (const type of ["mouseDown", "mouseUp"]) wc.sendInputEvent({ type, ...p, button: "left", clickCount: 1 });
    await wait(120);
  };
  // Everything with a ring drawn round it, and how round each corner of it is. With macOS's Reduce Motion on every change is a fade of 1 ms, and a window that
  // isn't shown may draw no frame for longer than the wait: a ring was there with its corners still at 0 (GitHub's check, 2026-12-27). So fades are ended first.
  const say = async (name) => console.log(`CASE ${JSON.stringify({ name, ...(await js(`(() => {
    for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
    const has = document.activeElement;
    const rings = [...document.querySelectorAll("body *")].filter((e) => { const s = getComputedStyle(e); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 && !e.classList.contains("l-sr-only"); });
    return { has: has.id || has.tagName.toLowerCase(), rings: rings.map((e) => e.id || e.tagName.toLowerCase()), corners: rings.map((e) => { const s = getComputedStyle(e); return [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map(parseFloat); }), box: parseFloat(getComputedStyle(document.getElementById("ways")).borderTopLeftRadius) };
  })()`)) })}`);

  for (const id of ["words", "one", "tile", "shut"]) {
    await press(id);
    await key("Delete");
    await say(`${id}, Delete`);
  }
  // The pop-up itself has the keyboard, and a key that moves the focus was the last one pressed.
  await press("words");
  await key("Down");
  await say("words, Down");
  await press("one");
  await key("Down");
  await say("one, Down");
  await key("Up");
  await say("two, Up");
  await press("tile");
  await key("Tab");
  await say("tile, Tab");
  await press("field");
  await key("Delete");
  await say("field, Delete");
  app.exit(0);
}
app.whenReady().then(all).catch((e) => (console.log(`FAILED ${e.stack}`), app.exit(1)));
