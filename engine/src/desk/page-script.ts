/*
  What runs in a page of a bot's browser, in a world of its own that the page's code can't see or change (chrome.ts): reading it, finding a
  control by the number it was given, and telling what the person did while they show the bot a task. Kept as text, as it is the page's to
  run and the engine is checked without a browser's types.
*/

export type PageRead = { title: string; url: string; text: string; controls: string[]; more: boolean; at: string };
export type Place = { x: number; y: number; password: boolean; list: boolean; field: boolean };
export type Step = { did: "press" | "fill" | "pick" | "enter" | "open"; what: string };

export const PAGE_WORLD = "liner";
export const PAGE_SCRIPT = String.raw`(() => {
  if (globalThis.liner) return;
  let els = [];
  // Fields that were for a password once stay so: a page may turn one into plain text to show it.
  const secret = new WeakSet();
  const line = (s, n) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(e);
    return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05;
  };
  const nameOf = (e, n = 90) => {
    const by = e.getAttribute("aria-labelledby")?.split(/\s+/).map((i) => e.ownerDocument.getElementById(i)?.textContent).join(" ");
    return line(e.getAttribute("aria-label") || by || e.labels?.[0]?.innerText || (e.tagName === "SELECT" ? "" : e.innerText) || e.getAttribute("placeholder") || e.getAttribute("title") || e.querySelector("img[alt]")?.getAttribute("alt") || (/^(submit|button)$/.test(e.type) ? e.value : "") || e.getAttribute("name"), n);
  };
  const USE = "a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch],[role=option],[role=combobox],[role=textbox],[contenteditable=''],[contenteditable=true]";
  const every = (root, each) => {
    for (const e of root.querySelectorAll("*")) {
      each(e);
      if (e.shadowRoot) every(e.shadowRoot, each);
      // Another site's frame has no document to see here: only a picture shows it.
      if (e.tagName === "IFRAME" && e.contentDocument && seen(e)) every(e.contentDocument, each);
    }
  };
  // Remembers the password fields, and says whether one shows its password as text now.
  const shows = () => {
    let any = false;
    every(document, (e) => {
      if (e.tagName !== "INPUT") return;
      if (e.type === "password") secret.add(e);
      else if (secret.has(e) && e.value) any = true;
    });
    return any;
  };
  const read = (most) => {
    shows();
    els = [];
    every(document, (e) => e.matches(USE) && seen(e) && els.push(e));
    const rows = els.map((e, i) => {
      const t = e.tagName, type = e.type, role = e.getAttribute("role");
      const kind = role || (t === "A" ? "link" : t === "INPUT" ? (/^(submit|button|image|reset)$/.test(type) ? "button" : (type || "text") + " field") : t === "SELECT" ? "list" : t === "TEXTAREA" ? "text field" : t.toLowerCase());
      const typed = (t === "INPUT" && !/^(submit|button|image|reset|checkbox|radio)$/.test(type)) || t === "TEXTAREA";
      const val = t === "SELECT" ? ' = "' + line(e.selectedOptions[0]?.text, 60) + '"' : secret.has(e) ? (e.value ? " (filled)" : "") : type === "checkbox" || type === "radio" ? (e.checked ? " (on)" : " (off)") : typed && e.value ? ' = "' + line(e.value, 60) + '"' : "";
      const r = e.getBoundingClientRect();
      return { near: r.bottom > 0 && r.top < innerHeight, row: "[" + (i + 1) + "] " + kind + ' "' + nameOf(e) + '"' + val + (e.disabled ? " (off now)" : "") };
    });
    // What is on the screen comes first where a page has more than fits.
    const list = rows.length > 150 ? [...rows.filter((r) => r.near), ...rows.filter((r) => !r.near)].slice(0, 150) : rows;
    let text = document.body?.innerText ?? "";
    every(document, (e) => e.tagName === "IFRAME" && e.contentDocument?.body && seen(e) && (text += "\n" + e.contentDocument.body.innerText));
    text = text.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
    const down = document.documentElement.scrollHeight - innerHeight;
    return { title: line(document.title, 200), url: location.href, text: text.slice(0, most), controls: list.map((r) => r.row), more: text.length > most || rows.length > list.length, at: down < 40 ? "all of it is on the screen" : Math.round((scrollY / down) * 100) + "% down the page" };
  };
  const place = (n) => {
    const e = els[n - 1];
    if (!e?.isConnected) return null;
    e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const r = e.getBoundingClientRect();
    let x = r.x + r.width / 2, y = r.y + r.height / 2;
    for (let w = e.ownerDocument.defaultView; w && w !== window && w.frameElement; w = w.parent) {
      const f = w.frameElement.getBoundingClientRect();
      x += f.x;
      y += f.y;
    }
    return { x, y, password: secret.has(e) || e.type === "password", list: e.tagName === "SELECT", field: e.tagName === "INPUT" || e.tagName === "TEXTAREA" || e.isContentEditable };
  };
  // Picks in a list by the words shown; the words there are when none is that.
  const pick = (n, want) => {
    const e = els[n - 1], w = want.trim().toLowerCase();
    const o = [...e.options].find((x) => x.text.trim().toLowerCase() === w) ?? [...e.options].find((x) => w && x.text.toLowerCase().includes(w));
    if (!o) return [...e.options].slice(0, 40).map((x) => x.text.trim());
    e.value = o.value;
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.dispatchEvent(new Event("change", { bubbles: true }));
    return null;
  };
  // What is in the field that has the keyboard is marked, so what is typed takes its place.
  const mark = () => {
    const e = document.activeElement;
    if (typeof e?.select === "function") e.select();
    else if (e?.isContentEditable) getSelection()?.selectAllChildren(e);
  };
  // Whether what is typed now goes into a password field, in a part or a frame of the page too. With "front", only where its
  // window has the keyboard, as on a desktop another may. A browser with no window never says that it has.
  const onPassword = (front) => {
    let e = !front || document.hasFocus() ? document.activeElement : null;
    while (e?.shadowRoot?.activeElement || e?.contentDocument?.activeElement) e = e.shadowRoot?.activeElement ?? e.contentDocument.activeElement;
    return Boolean(e && (e.type === "password" || secret.has(e)));
  };
  // The field a sign-in goes in, given the keyboard: the page's own, never one of a frame in it.
  const signIn = (which) => {
    const ok = (e) => !e.disabled && !e.readOnly && seen(e) && e.getBoundingClientRect().width > 10;
    const all = [...document.querySelectorAll("input")].filter(ok);
    const pass = all.find((e) => e.type === "password");
    const before = pass ? all.slice(0, all.indexOf(pass)) : all;
    const e = which === "password" ? pass : (all.find((x) => /\b(username|email)\b/.test(x.autocomplete)) ?? before.filter((x) => /^(email|text|tel)$/.test(x.type)).at(-1));
    if (!e) return false;
    if (which === "password") secret.add(e);
    e.focus();
    e.select();
    return document.activeElement === e;
  };
  let watched = false;
  const watch = (on) => {
    watched = on;
  };
  const tell = (did, what) => watched && globalThis.linerStep?.(JSON.stringify({ did, what }));
  addEventListener("click", (e) => {
    const t = e.isTrusted && e.composedPath()[0]?.closest?.("a,button,summary,label,[role],input[type=submit],input[type=button],input[type=checkbox],input[type=radio]");
    if (t) tell("press", nameOf(t, 80) || t.tagName.toLowerCase());
  }, true);
  addEventListener("change", (e) => {
    const t = e.composedPath()[0];
    if (!e.isTrusted || !t || t.type === "checkbox" || t.type === "radio") return;
    if (t.tagName === "SELECT") tell("pick", line(t.selectedOptions[0]?.text, 60) + ", in " + (nameOf(t, 60) || "a list"));
    // Which field, and never what was typed in it.
    else tell("fill", nameOf(t, 80) || (t.type === "password" ? "password" : "a field"));
  }, true);
  addEventListener("keydown", (e) => e.isTrusted && e.key === "Enter" && e.composedPath()[0]?.tagName === "INPUT" && tell("enter", nameOf(e.composedPath()[0], 80)), true);
  globalThis.liner = { read, place, pick, mark, signIn, shows, onPassword, watch };
})()`;
