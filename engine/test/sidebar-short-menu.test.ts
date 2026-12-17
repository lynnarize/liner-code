/*
  The Sessions list's ··· menu cut from fourteen rows to five, each choice opening beside its row (the owner, 2026-12-15: "the 3
  dot option session are too long"), and no settled line under a folder any more ("just remove the settled. since it already
  has in session 'v'"): a settled session shows only in the Settled place, which the Sessions menu opens. The choosing is read
  from Sidebar.tsx, the side lists' keys and placing from menu-keys.ts and menu-place.ts, and which projects get a folder from
  side-folders.ts, which plain Node runs. Run with `node --test engine/test/sidebar-short-menu.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { listedProjects } from "../../ui/src/app/side-folders.ts";
import { backFromSide } from "../../ui/src/app/menu-keys.ts";
import { sideMenuLeft } from "../../ui/src/app/menu-place.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const side = read("Sidebar.tsx");
const ui = read("ui.tsx");
const folders = read("side-folders.ts");
// side-guide.css held the line down a folder, which went with sidebar B (2026-12-17); app.css holds what is left.
const guide = read("app.css");
const t = (id: string, more: Partial<Thread> = {}): Thread => ({ id, projectId: "p", title: id, agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
const now = 1_000_000;
// The list menu's own body, from its Pop to the end of that Pop.
const at = side.indexOf('label="List display and organization options"');
const menu = side.slice(at, side.indexOf("</Pop>", at));
// The menu's own rows: what is left once the side lists' bodies are taken out.
const top = menu.replace(/\{\(\) => \([\s\S]*?\n\s{20}\)\}/g, "");
const sub = (title: string) => {
  const from = menu.indexOf(`<SubMenu title="${title}"`);
  assert.ok(from >= 0, `no ${title} row`);
  return menu.slice(from, menu.indexOf("</SubMenu>", from));
};

test("The list's ··· menu is Group by, Sort by and Look opening beside them, then a rule and New group, and Add a project is the heading's + beside it", () => {
  const rows = [...top.matchAll(/<(SubMenu|Row) title="([^"]+)"|<(Sep) \/>/g)].map((m) => m[2] ?? m[3]);
  assert.deepEqual(rows, ["Group by", "Sort by", "Look", "Sep", "New group"]);
  // Sidebar B: one purpose, one control. Add a project left the menu for the Sessions heading's own +, right after it.
  assert.match(side.slice(at), /^[\s\S]*?<\/Pop>\s*<button type="button" className="lc-ib lc-sb-lopt l-focus" aria-label="Add a project" title="Add a project" onClick=\{addProject\}>/);
  // No head and no choice left at the top: every choice is in a side list.
  assert.doesNotMatch(top, /<PanelHead>/);
  // The menu keeps its own size: 228 wide, in the list menu's wrapper.
  assert.match(menu, /width=\{228\}/);
  assert.match(menu, /<div className="lc-sb-menu lc-sl-menu">\s*<SubMenu title="Group by"/);
});

test("Group by and Sort by say the one in use at their row's end, and Look says nothing there", () => {
  assert.match(menu, /<SubMenu title="Group by" value=\{groupBy === "folder" \? "Folder" : "Status"\} label="Group by" width=\{180\}>/);
  assert.match(menu, /<SubMenu title="Sort by" value=\{order === "activity" \? "Last activity" : "Date started"\} label="Sort by" width=\{196\}>/);
  assert.match(menu, /<SubMenu title="Look" label="Look" width=\{212\}>/);
  // The value is drawn in the row's end, before its caret, as every side menu's row draws it.
  assert.match(ui, /<span className="lc-row-end">\s*\{value\}\s*\{leftward \? <I\.chevL size=\{14\} \/> : <I\.chevR size=\{14\} \/>\}/);
});

test("Each side list holds the choices the old menu's group did, ticking the one in use, in the same pop as the menu", () => {
  const group = sub("Group by");
  assert.match(group, /<Row title="Folder" keepIcon on=\{groupBy === "folder"\} onPick=\{\(\) => setGroupBy\("folder"\)\} \/>\s*<Row title="Status" keepIcon on=\{groupBy === "status"\} onPick=\{\(\) => setGroupBy\("status"\)\} \/>/);
  const sort = sub("Sort by");
  // Needs you first under a rule after the time orders, and only while grouped by folder, as before.
  assert.match(sort, /<Row title="Last activity" keepIcon on=\{order === "activity"\} onPick=\{\(\) => setOrder\("activity"\)\} \/>\s*<Row title="Date started" keepIcon on=\{order === "started"\} onPick=\{\(\) => setOrder\("started"\)\} \/>/);
  assert.match(sort, /\{groupBy === "folder" && \(\s*<>\s*<Sep \/>\s*<Row title="Needs you first" keepIcon on=\{first\} onPick=\{\(\) => setNeedsFirst\(first \? "off" : "on"\)\} \/>/);
  const look = sub("Look");
  const order = ["<PanelHead>Project mark</PanelHead>", 'title="Initials"', 'title="Folder"', 'title="None"'];
  for (let i = 1; i < order.length; i++) assert.ok(look.indexOf(order[i - 1]) >= 0 && look.indexOf(order[i - 1]) < look.indexOf(order[i]), `${order[i - 1]} isn't before ${order[i]}`);
  // No line runs down a folder since sidebar B, so the line's two choices left Look.
  assert.doesNotMatch(look, /Line down each folder|State mark on the line|<Sep \/>/);
  // Each side list is in the list menu's own wrapper, so its padding, corner and rows are the menu's.
  for (const s of [group, sort, look]) assert.match(s, /\{\(\) => \(\s*\/\/[^\n]*\n\s*<div className="lc-sb-menu lc-sl-menu">/);
});

test("A pick in a side list applies and leaves the menus open, while New group closes them as before", () => {
  for (const s of ["Group by", "Sort by", "Look"]) assert.doesNotMatch(sub(s), /close\(\)/, `a pick in ${s} closes the menu`);
  assert.match(top, /\{groupBy === "folder" && \(\s*<>\s*<Sep \/>\s*<Row title="New group" icon=\{<I\.plus size=\{16\} \/>\} onPick=\{\(\) => \(close\(\), setNaming\(\{\}\)\)\} \/>/);
});

test("Every choice keeps its stored key and its values, so nobody's setting is lost, and the line's two keys are no longer read", () => {
  assert.match(side, /useStored<Order>\("lc:sb-order", "activity", \["activity", "started"\]\)/);
  assert.match(side, /useStored<"folder" \| "status">\("lc:sb-group", "folder", \["folder", "status"\]\)/);
  // The Project mark keeps its key and values; Folder is the default since sidebar B for who never chose, and a kept choice stands.
  assert.match(side, /const tiles = useProjectLook\(\);\s*const setTiles = look\.set;/); // its key, values and default: project-mark.test.ts
  assert.doesNotMatch(side, /"lc:sb-line"|"lc:sb-mark"/);
  assert.match(side, /useStored<"on" \| "off">\("lc:sb-bands", "on", \["on", "off"\]\)/);
});

test("A side list opens on a press, Enter, Space or the right arrow, goes back to its row on the left arrow or Escape, and opens on the menu's other side when the right has no room", () => {
  // Its row is a button (a press, Enter and Space) that also opens on →.
  assert.match(ui, /onClick=\{\(\) => setOpen\(!open\)\}\s*onKeyDown=\{\(e\) => \{\s*if \(e\.key === "ArrowRight" && !open\) \(e\.preventDefault\(\), setOpen\(true\)\);/);
  // ← and Escape close it alone (the menu stays for a second Escape); ← in a text field stays the caret's.
  assert.equal(backFromSide("Escape", false), true);
  assert.equal(backFromSide("ArrowLeft", false), true);
  assert.equal(backFromSide("ArrowLeft", true), false);
  assert.equal(backFromSide("ArrowDown", false), false);
  assert.match(ui, /if \(backFromSide\(e\.key, typing\) && !e\.defaultPrevented\) \{\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);\s*done\(\);/);
  // Beside the 228 menu: to its right while the window has room, else to its left, never out of the window.
  assert.ok(sideMenuLeft({ left: 20, right: 248 }, 212, 1200) >= 248, "with room it does not open to the right");
  assert.ok(sideMenuLeft({ left: 960, right: 1188 }, 212, 1200) + 212 <= 960, "with no room on the right it does not open on the left");
  assert.ok(sideMenuLeft({ left: 4, right: 232 }, 212, 300) >= 0, "it leaves the window");
  // A press on another row of the menu closes the one that is open, so only one is ever open.
  assert.match(ui, /if \(panel\.current\?\.contains\(t\) \|\| row\.current\?\.contains\(t\)\) return;[\s\S]{0,300}setOpen\(false\);/);
});

test("A folder no longer lists its settled sessions: a project whose sessions are all settled has no folder, and one with the open session has one that is not live and holds nothing it does not list", () => {
  const ts = [t("s1", { projectId: "set", done: true }), t("o1", { projectId: "open" }), t("s2", { projectId: "open", done: true })];
  assert.deepEqual(listedProjects(["set", "open"], ts, { now }), ["open"]);
  // The open session settled: its project keeps a folder while it is open, as any project holding the open session does.
  assert.deepEqual(listedProjects(["set", "open"], ts, { now, current: "s1" }), ["set", "open"]);
  assert.match(side, /sum: x\.section\?\.sum \?\? \{ live: false, holdsCurrent: false, mark: null \},/);
  // The folder's rows are only what it lists, and its spoken count is theirs.
  assert.match(side, /\{!open \? null : f\.top\.length \? f\.top\.map\(\(t\) => branch\(t\)\) : f\.empty\}\n\s*<\/FolderLabel>/);
  assert.match(side, /label=\{`\$\{f\.name\}, \$\{plural\(f\.all\.length, "session"\)\}/);
  // No project is drawn only when it lists something.
  assert.match(side, /\{folders\.none && projectFolder\(\{ id: "", name: "No project", last: lastUsed\(folders\.none\.all\), section: folders\.none \}\)\}/);
  // The line, its rows, its kept state and its styles are gone.
  assert.doesNotMatch(side, /settledLine|settledBy|settledOpen|foldSettled|lc:sb-settled-open|lc-sb-settled|f\.settled/);
  assert.doesNotMatch(folders, /settledByFolder|settledWords/);
  assert.doesNotMatch(guide, /lc-sb-settled/);
});

test("The Sessions menu still offers Settled with its count, which opens the Settled place listing every settled session", () => {
  assert.match(side, /\{putAwayAll\.settled > 0 && <Row title="Settled" icon=\{<I\.settle size=\{16\} \/>\} keepIcon end=\{putAwayAll\.settled\} onPick=\{pick\("settled"\)\} \/>\}/);
  assert.match(side, /settled: byBucket\.settled\.length/);
  assert.match(side, /\{view === "settled" && block\("Settled", byBucket\.settled, "settled"\)\}/);
  // The rest of that menu is as it was.
  for (const r of ['<Row title="Active sessions"', '<Row title="Snoozed"', '<Row title="Archived"', 'title="Carry on"']) assert.ok(side.includes(r), `the Sessions menu lost ${r}`);
});
