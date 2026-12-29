/*
  A session's own icon (Thread.icon): what the engine keeps of it, what the app draws, and where. Run with
  `node --test engine/test/session-icon.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { Store } from "../src/store.ts";
import { COLOR_WORDS, drawnIcon, ICON_WORDS, iconMove, SESSION_COLORS, SESSION_ICONS } from "../../ui/src/app/session-icon.ts";

const temp = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), `lc-icon-${name}-`)));
const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const thread = (id: string, more: Partial<Thread> = {}): Thread => ({ id, projectId: "p", title: id, agent: "@claude:x", status: "idle", access: "auto", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });

async function apiFor() {
  const { createApi } = await import("../src/api.ts");
  const { Runtime } = await import("../src/runtime.ts");
  const store = new Store(temp("home"));
  store.putProject({ id: "p", name: "p", path: temp("dir"), git: false, createdAt: 1 });
  const env = { PATH: "/usr/bin:/bin", HOME: store.home };
  const api = createApi(store, new Runtime(store, env), env, { routines: { routines: [], recent: [] }, terms: {}, logs: {}, proxies: {} } as never);
  return { store, call: <T>(m: string, p: unknown) => api.call(m, p) as Promise<T> };
}

test("A session keeps the icon and colour picked for it, only those two words, and null takes it away", async () => {
  const { store, call } = await apiFor();
  store.putThread(thread("t"));
  await call("thread.update", { id: "t", icon: { name: "waves", color: "teal", html: "<b>" } });
  assert.deepEqual(store.thread("t").icon, { name: "waves", color: "teal" });
  // Another change to the session leaves it alone.
  await call("thread.update", { id: "t", title: "Tides" });
  assert.deepEqual(store.thread("t").icon, { name: "waves", color: "teal" });
  await call("thread.update", { id: "t", icon: null });
  assert.equal(store.thread("t").icon, undefined);
});

test("An icon or a colour that isn't on the lists is refused, and what the session had stays", async () => {
  const { store, call } = await apiFor();
  store.putThread(thread("t", { icon: { name: "bug", color: "red" } }));
  for (const icon of [{ name: "skull", color: "red" }, { name: "bug", color: "#f00" }, { name: "bug" }, "bug", ["bug", "red"], { name: "toString", color: "red" }]) await assert.rejects(call("thread.update", { id: "t", icon }), /isn't one/, JSON.stringify(icon));
  assert.deepEqual(store.thread("t").icon, { name: "bug", color: "red" });
});

test("An icon only a newer version knows is kept through other changes and a restart, and draws nothing here", async () => {
  const { store, call } = await apiFor();
  const newer = { name: "volcano", color: "red" };
  store.putThread(thread("t", { icon: newer }));
  await call("thread.update", { id: "t", pinned: true });
  store.flush();
  assert.deepEqual(new Store(store.home).thread("t").icon, newer);
  assert.equal(drawnIcon(newer), null);
  assert.deepEqual(drawnIcon({ name: "star", color: "gold" }), { name: "star", color: "grey" }, "a known picture in a colour from later is drawn in grey");
  assert.equal(drawnIcon(undefined), null);
});

test("A fork starts without its parent's icon, which tells the two apart", async () => {
  const { store, call } = await apiFor();
  store.putThread(thread("t", { icon: { name: "leaf", color: "green" }, agent: "demo" }));
  const fork = await call<Thread>("thread.create", { projectId: "p", agent: "demo", forkOf: "t" });
  assert.equal(fork.forkOf, "t");
  assert.equal(store.thread(fork.id).icon, undefined);
  assert.deepEqual(store.thread("t").icon, { name: "leaf", color: "green" });
});

test("There are eighteen icons and seven colours, each with a picture, a name to be read out, and a colour of its own in the light and the dark look", () => {
  assert.equal(SESSION_ICONS.length, 18);
  assert.equal(SESSION_COLORS.length, 7);
  const icons = read("icons.tsx");
  const glyphs = icons.slice(icons.indexOf("export const SESSION_GLYPHS"), icons.indexOf("};", icons.indexOf("export const SESSION_GLYPHS")));
  for (const n of SESSION_ICONS) {
    assert.match(glyphs, new RegExp(`\\b${n}: icon\\(set\\.`), n);
    assert.ok(ICON_WORDS[n], n);
  }
  const css = read("session-icon.css");
  const dark = css.slice(css.indexOf('[data-theme="dark"]'));
  for (const c of SESSION_COLORS) {
    assert.match(css, new RegExp(`--lc-si-${c}: `), c);
    // Grey is an ink of the app's, which each look has its own of.
    if (c !== "grey") assert.match(dark, new RegExp(`--lc-si-${c}: oklch`), c);
    assert.ok(COLOR_WORDS[c], c);
  }
});

test("The icon stands in the row's left column, where the title doesn't move for it, and only when one is picked", () => {
  assert.match(read("Sidebar.tsx"), /icon=\{drawnIcon\(t\.icon\) && <SessionIcon thread=\{t\} \/>\}/);
  assert.match(read("session-icon.css"), /\.lc-sb-ln-ic \{\s*position: absolute;/);
  const menu = read("SessionIcon.tsx");
  // The sidebar's menu holds the session as it was when it opened: the list reads it as it is now, so an icon picked after a colour keeps that colour.
  assert.match(menu, /const thread = useEngine\(\(s\) => s\.threads\.find\(\(t\) => t\.id === opened\.id\)\) \?\? opened;/);
  // A colour picked before any icon waits for one, rather than give the session a picture nobody chose.
  assert.match(menu, /if \(now\) pick\(\{ name: now\.name, color: c \}\);/);
});

test("The arrow keys move in the Edit icon list as in the grid it is, on into the colours and No icon, with one stop for Tab", () => {
  const go = (at: number, ...keys: string[]) => keys.reduce((i, k) => iconMove(k, i, 25) ?? -1, at);
  assert.equal(go(0, "ArrowRight"), 1);
  assert.equal(go(0, "ArrowDown"), 6);
  assert.equal(go(8, "ArrowUp"), 2);
  assert.equal(go(2, "ArrowUp"), 2, "the first row has none over it");
  // From the last row to the colour under it, seven under six, then No icon, and back.
  assert.deepEqual([12, 15, 17].map((i) => go(i, "ArrowDown")), [18, 22, 24]);
  assert.equal(go(20, "ArrowDown"), 25);
  assert.deepEqual([18, 24].map((i) => go(i, "ArrowUp")), [12, 17]);
  assert.equal(go(25, "ArrowUp"), 18);
  assert.equal(go(17, "ArrowRight"), 18);
  assert.equal(go(25, "ArrowRight"), 25);
  assert.deepEqual([go(9, "Home"), go(9, "End")], [0, 25]);
  // ← on the first goes back to the menu, whose key it is; with no icon to take away the colours are the last row.
  assert.equal(iconMove("ArrowLeft", 0, 25), undefined);
  assert.equal(iconMove("a", 3, 25), undefined);
  assert.equal(iconMove("ArrowDown", 20, 24), 20);
  const menu = read("SessionIcon.tsx");
  assert.match(menu, /b\.tabIndex = i === at\.current \? 0 : -1/);
  assert.match(menu, /e\.stopPropagation\(\);\s*all\[to\]\?\.focus\(\);/);
});

test("A row under a folder with no icon of its own has a small dot in the folder icon's column, and a row that names its project has none while its words say how it stands", () => {
  const row = read("SideCards.tsx");
  assert.match(row, /\{\(icon \|\| !project \|\| wordless\) && !far && <span className="lc-sb-ln-ic">\{icon \|\| \(inColumn && state\) \|\| <i className="lc-sb-dot" aria-hidden \/>\}<\/span>\}/);
  // 6 across in the 16 the icons have, so its middle is the folder icon's.
  assert.match(read("session-icon.css"), /\.lc-sb-dot \{\s*display: block;\s*width: 6px;\s*height: 6px;\s*margin: 5px;\s*border-radius: 50%;/);
});
