/*
  Run by words-field.test.ts inside real Electron: the page's own menu of a right-click (ui/src/app/WordsMenu.tsx) over fields of the kinds the app has, with the
  shell's side of it (words-menu.ts) and the app's preload. Every press and key is a real one; what each came to is printed as one JSON line.
  The clipboard is a word kept here, never the person's: Copy reads what is picked out in the page, Cut takes it away too, and Paste types it in, each done
  to whatever has the keyboard, as the real ones are.
*/
const { app, BrowserWindow, ipcMain } = require("electron");
const http = require("node:http");
const { WordsMenu } = require(process.env.WORDS_BUNDLE);

app.setPath("userData", process.env.PROFILE);
const files = { "/page.js": ["text/javascript", process.env.PAGE_JS], "/page.css": ["text/css", process.env.PAGE_CSS] };
const server = http.createServer((q, r) => {
  const f = files[q.url];
  r.writeHead(200, { "content-type": f ? f[0] : "text/html" }).end(f ? require("node:fs").readFileSync(f[1]) : `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/page.css"><body><div id="root"></div><script type="module" src="/page.js"></script>`);
});
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PICKED = `(() => { const e = document.activeElement; return typeof e.value === "string" ? e.value.slice(e.selectionStart, e.selectionEnd) : String(getSelection()); })()`;

async function all() {
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const w = new BrowserWindow({ show: false, width: 900, height: 700, useContentSize: true, paintWhenInitiallyHidden: true, webPreferences: { preload: process.env.PRELOAD, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  const wc = w.webContents;
  const js = (code) => wc.executeJavaScript(code);
  let clip = "";
  let told = null;
  const did = [];
  const take = (name) => async () => (did.push(name), (clip = await js(PICKED)), name === "cut" && wc.delete());
  const page = { mainFrame: wc.mainFrame, getZoomFactor: () => wc.getZoomFactor(), send: (...a) => wc.send(...a), cut: take("cut"), copy: take("copy"), paste: () => (did.push("paste"), wc.insertText(clip)), selectAll: () => (did.push("selectAll"), wc.selectAll()), replaceMisspelling: (x) => (did.push("spell"), wc.replaceMisspelling(x)), showDefinitionForSelection() {}, inspectElement() {}, session: { addWordToSpellCheckerDictionary: () => true } };
  const words = new WordsMenu({ isMac: process.platform === "darwin", inspect: false, copyText: () => {} });
  ipcMain.on("liner:boot", (e) => (e.returnValue = { base: "", token: "", machine: "", user: "", first: false, language: "en", platform: process.platform, lights: null, clear: false }));
  ipcMain.handle("liner", (_e, method, p) => {
    if (method === "wordsDrawn") words.draws(page, p.on === true);
    if (method === "words") words.pick(page, p.id, p.act, p.at);
    return { ok: true, value: null };
  });
  // Paste is offered whatever the person's clipboard holds: here it is the test's word that goes in.
  wc.on("context-menu", (_e, p) => (told = { misspelled: p.misspelledWord, taken: words.clicked(page, { x: p.x, y: p.y, frame: p.frame, linkURL: "", isEditable: p.isEditable, selectionText: p.selectionText, misspelledWord: p.misspelledWord, dictionarySuggestions: p.dictionarySuggestions, editFlags: { ...p.editFlags, canPaste: p.isEditable } }) }));

  await wc.loadURL(`http://127.0.0.1:${server.address().port}/`);
  // A window that isn't shown has no keyboard: with this its page is as a page in front is.
  wc.debugger.attach("1.3");
  await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
  await wait(400);

  const press = (x, y, button = "left") => ["mouseDown", "mouseUp"].forEach((type) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button, clickCount: 1 }));
  const key = (keyCode) => ["keyDown", "keyUp"].forEach((type) => wc.sendInputEvent({ type, keyCode }));
  const type = (text) => { for (const k of text) for (const t of ["keyDown", "char", "keyUp"]) wc.sendInputEvent({ type: t, keyCode: k }); };
  const boxOf = (code) => js(`(() => { const e = ${code}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const MENU = `document.querySelector(".lc-pop-panel[data-kept]:not([data-closing])")`;
  const menu = () => js(`(() => { const m = ${MENU}; if (!m) return null; const r = m.getBoundingClientRect(); const lit = m.querySelector("[data-lit]"); const has = document.activeElement; return { rows: [...m.querySelectorAll("button")].map((b) => b.querySelector("b").textContent), onTop: m.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 20)), lit: lit && lit.querySelector("b").textContent, heard: has.getAttribute("aria-activedescendant") === (lit ? lit.id : null), has: has.id, said: document.querySelector('[role="status"].l-sr-only')?.textContent }; })()`);
  const open = async (id) => {
    told = null;
    const r = await boxOf(`document.getElementById("${id}")`);
    press(r.x + 14, r.y + 12, "right");
    for (let i = 0; i < 40 && !(await js(`Boolean(${MENU}?.hasAttribute("data-ready"))`)); i++) await wait(50);
    await wait(250);
  };
  const row = async (n) => { const r = await boxOf(`${MENU}?.querySelectorAll("button")[${n}]`); if (r) press(r.x + 30, r.y + r.h / 2); await wait(350); };
  const state = (id) => js(`({ there: Boolean(document.getElementById("${id}")), value: document.getElementById("${id}")?.value, has: document.activeElement.id, saves: self.saves, rows: self.rows, menu: Boolean(${MENU}), said: ["aria-activedescendant", "aria-controls"].map((a) => document.getElementById("${id}")?.getAttribute(a) ?? null) })`);
  const pick = (id, from, to) => js(`(() => { const e = document.getElementById("${id}"); e.focus(); e.setSelectionRange(${from}, ${to}); })()`);
  const say = (name, what) => console.log(`CASE ${JSON.stringify({ name, ...what })}`);

  // Cut, Copy and Paste, by the pointer, in each kind of field: the word is taken from one place in it and put in another.
  for (const id of ["name", "line", "box", "ask", "find"]) {
    if (id === "ask") await js("openAsk()");
    if (id === "find") (await js("closeAsk()"), press(...(await boxOf(`document.querySelector(".lc-pop button")`).then((r) => [r.x + 5, r.y + 5]))));
    await wait(500);
    const out = { steps: [] };
    // Cut the first word, paste it at the end, copy it from there and paste it once more.
    for (const [from, to, n] of [[0, 5, 0], [99, 99, 2], [-5, 99, 1], [99, 99, 2]]) {
      const len = await js(`document.getElementById("${id}")?.value.length ?? 0`);
      if (!len) break;
      const at = (x) => Math.min(len, x < 0 ? len + x : x);
      await pick(id, at(from), at(to));
      // The press itself moves the caret, or picks the word under it: what this step means is picked out again, as a drag then a right-click on it is.
      await open(id);
      const m = await menu();
      out.first ??= m;
      await pick(id, at(from), at(to));
      await row(n);
      out.steps.push([did.at(-1), await js(`document.getElementById("${id}")?.value`)]);
    }
    Object.assign(out, await state(id));
    if (id === "find") out.popOpen = await js(`Boolean(document.querySelector(".lc-pop-panel:not([data-kept]):not([data-closing])"))`);
    say(id, out);
  }
  key("Escape");
  await wait(400);

  // By the keys, from a field that saves and closes as it loses the keyboard, and has an Escape of its own.
  await js("anew()");
  await wait(200);
  await open("name");
  const first = await menu();
  key("Down"); key("Down"); await wait(100);
  const second = await menu();
  key("Up"); key("Up"); await wait(100);
  const last = await menu();
  const { nodes } = await wc.debugger.sendCommand("Accessibility.getFullAXTree");
  const ax = nodes.find((n) => (n.properties ?? []).some((p) => p.name === "activedescendant"));
  key("Escape"); await wait(350);
  const escaped = { ...(await state("name")), own: await js("self.escaped") };
  await open("name");
  key("End"); key("Return"); await wait(300);
  say("keys", { first, second, last, ax: ax && { role: ax.role?.value, to: (ax.properties.find((p) => p.name === "activedescendant").value.relatedNodes ?? []).map((r) => nodes.find((n) => n.backendDOMNodeId === r.backendDOMNodeId)?.name?.value) }, escaped, did: did.at(-1), after: await state("name") });

  // Typing with the menu up is for the field.
  await open("name");
  await js(`document.getElementById("name").setSelectionRange(0, 0)`);
  type("ab"); await wait(300);
  say("typing", await state("name"));

  // A misspelled word in a one-line field: its marks are the field's only while it has the keyboard.
  await js(`(() => { const e = document.getElementById("line"); e.select(); })()`);
  type("recieve the tide. "); await wait(1500);
  await open("line");
  const found = told?.misspelled;
  const spelled = await menu();
  if (found) await row(0);
  say("spelling", { found, menu: spelled, ...(await state("line")) });

  // A menu opened beside a row low in the window, whose list comes half a second after it.
  key("Escape"); await wait(400);
  const pressOn = async (code) => { const r = await boxOf(code); if (r) press(r.x + 20, r.y + r.h / 2); };
  await pressOn(`[...document.querySelectorAll(".lc-pop button")].find((e) => e.textContent === "More")`); await wait(400);
  await pressOn(`document.querySelector('.lc-pop-panel [aria-haspopup="menu"]')`); await wait(250);
  const SIDE = `[...document.querySelectorAll('.lc-pop-panel[aria-label="Found"]')].at(-1)`;
  const early = await boxOf(SIDE);
  await wait(900);
  say("side", { early, late: await boxOf(SIDE), rows: await js(`${SIDE}?.querySelectorAll("button").length`), scrolls: await js(`(() => { const e = ${SIDE}; return e.scrollHeight > e.clientHeight; })()`), high: await js("innerHeight") });
  w.destroy();
  server.close();
}

app.whenReady().then(all).then(
  () => app.exit(0),
  (e) => (console.log(`FAILED ${e && e.stack}`), app.exit(1)),
);
