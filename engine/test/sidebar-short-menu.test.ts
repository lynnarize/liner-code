/*
  The Sessions list's two menus. View has how the list is shown, each choice opening beside its row (the owner, 2026-12-15: "the 3
  dot option session are too long"), and ··· what can be done with it, since 2026-12-28; before, a grey "Sessions" and a ··· shared
  them. No settled line under a folder ("just remove the settled"): a settled session shows only in the Settled place, which View's
  Filter opens. The choosing is read from Sidebar.tsx, the side lists' keys and placing from menu-keys.ts and menu-place.ts, and which
  projects get a folder from side-folders.ts, which plain Node runs. Run with `node --test engine/test/sidebar-short-menu.test.ts`.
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
const part = (from: string, to: string) => {
  const at = side.indexOf(from);
  assert.ok(at >= 0, `no ${from}`);
  return side.slice(at, side.indexOf(to, at));
};
const view = part('label="View: what the list shows and how"', "<TitleMenu ");
const more = part('<TitleMenu label="Sessions: add, import and carry on"', "</TitleMenu>");
const every = read("ViewMenu.tsx");

test("··· holds only what can be done: New group, Add a project, Import sessions… and Carry on, each closing the menu", () => {
  assert.deepEqual([...more.matchAll(/<(?:SubMenu|Row|PickRow)\s+title="([^"]+)"/g)].map((m) => m[1]), ["New group", "Add a project", "Import sessions…", "Carry on"]);
  // Your groups are folders: in a flat list or a put-away place nothing would show a new one.
  assert.match(more, /\{view === "folder" && groupBy === "folder" && <Row title="New group" icon=\{<I\.plus size=\{16\} \/>\} onPick=\{\(\) => \(close\(\), setNaming\(\{\}\)\)\} \/>\}/);
  assert.match(more, /<Row title="Add a project"[^\n]*onPick=\{\(\) => \(close\(\), addProject\(\)\)\} \/>/);
  assert.match(more, /<Row title="Import sessions…"[^\n]*onPick=\{\(\) => \(close\(\), askImport\(\)\)\} \/>/);
  assert.doesNotMatch(side, /aria-label="Add a project"/);
});

test("View holds every choice the two old menus had: the order, what is listed, the groups, the mark before a folder's name and Needs you first", () => {
  assert.deepEqual([...view.matchAll(/<(?:PickRow|Row)\s+title="([^"]+)"/g)].map((m) => m[1]), ["Sort", "Filter", "Group", "Needs you first", "Show forks"]);
  const list = (name: string) => [...side.slice(side.indexOf(`const ${name}: readonly {`), side.indexOf("\n];", side.indexOf(`const ${name}: readonly {`))).matchAll(/\{ id: "(\w+)", title: "([^"]+)" \}/g)].map((m) => `${m[1]}=${m[2]}`);
  assert.deepEqual(list("ORDERS"), ["activity=Last active", "started=Date started", "name=Name"]);
  assert.deepEqual(list("GROUPS"), ["folder=Folders", "status=Status", "none=None"]);
  assert.deepEqual([...view.matchAll(/\{ id: "(\w+)", title: "([^"]+)", count: /g)].map((m) => `${m[1]}=${m[2]}`), ["folder=Active", "settled=Settled", "snoozed=Snoozed", "archive=Archived"]);
  // What Look did, under what stands on a row; the default first (sidebar-lines-live.test.ts has the words).
  assert.match(view, /<PanelHead>Before a folder's name<\/PanelHead>\s*\{\(\["folder", "letters", "none"\] as const\)\.map\(/);
  // Only by folder: by status its headings do that, and a list with no folders is the order picked.
  assert.match(view, /\{groupBy === "folder" && <Row title="Needs you first" [^\n]*sw=\{first\} onPick=\{\(\) => setNeedsFirst\(first \? "off" : "on"\)\} \/>\}/);
});

test("Each choice says the one in use at its row's end, ticks it in the list beside it, and a pick leaves the menus open", () => {
  const pick = every.slice(every.indexOf("export function PickRow<"), every.indexOf("\n}\n", every.indexOf("export function PickRow<")));
  assert.match(pick, /<SubMenu title=\{title\} icon=\{icon\} value=\{options\.find\(\(o\) => o\.id === on\)\?\.title\} label=\{title\}>/);
  assert.match(pick, /<div className="lc-sb-menu lc-sl-menu">[\s\S]*on=\{o\.id === on\} onPick=\{\(\) => onPick\(o\.id\)\}/);
  assert.doesNotMatch(pick, /close/);
  assert.doesNotMatch(view.slice(0, view.indexOf("last={")), /close\(/, "a pick in View closes it");
  // The value is drawn in the row's end, before its caret, as every side menu's row draws it.
  assert.match(ui, /<RowEnd end=\{value\}>\{leftward \? <I\.chevL size=\{12\} \/> : <I\.chevR size=\{12\} \/>\}<\/RowEnd>/);
  // The app's one pop-up, with no width of its own (2026-12-25).
  assert.doesNotMatch(view + more + every, /\bwidth=/);
});

test("Every choice keeps its stored key and its values, so nobody's setting is lost, and the line's two keys are no longer read", () => {
  assert.match(side, /useStored<Order>\("lc:sb-order", "activity", \["activity", "started", "name"\]\)/);
  assert.match(side, /useStored<GroupBy>\("lc:sb-group", "folder", \["folder", "none", "status"\]\)/);
  // The Project mark keeps its key and values; Folder is the default since sidebar B for who never chose, and a kept choice stands.
  assert.match(side, /const tiles = useProjectLook\(\);\s*const setTiles = look\.set;/); // its key, values and default: project-mark.test.ts
  assert.doesNotMatch(side, /"lc:sb-line"|"lc:sb-mark"/);
  assert.match(side, /useStored<"on" \| "off">\("lc:sb-bands", "on", \["on", "off"\]\)/);
  assert.match(side, /useStored<"on" \| "off">\("lc:sb-forks", "on", \["on", "off"\]\)/);
});

test("A side list opens on a press, Enter, Space or the right arrow, goes back to its row on the left arrow or Escape, and opens on the menu's other side when the right has no room", () => {
  // Its row is a button (a press, Enter and Space) that also opens on →.
  assert.match(ui, /setOpen\(!open\)\)\)\}\s*onKeyDown=\{\(e\) => \{\s*[^\n]*\n[^\n]*e\.key === "ArrowLeft" && open\) [^\n]*done\(\)[^\n]*\n\s*if \(e\.key !== "ArrowRight"\) return;\s*e\.preventDefault\(\);\s*if \(open\) goIn\(\);\s*else setOpen\(true\);/);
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
  assert.match(ui, /if \(panel\.current\?\.contains\(t\) \|\| row\.current\?\.contains\(t\) \|\| inKept\(t\)\) return;[\s\S]{0,300}setOpen\(false\);/);
});

test("A folder no longer lists its settled sessions: a project whose sessions are all settled has no folder, and one with the open session has one that is not live and holds nothing it does not list", () => {
  const ts = [t("s1", { projectId: "set", done: true }), t("o1", { projectId: "open" }), t("s2", { projectId: "open", done: true })];
  assert.deepEqual(listedProjects(["set", "open"], ts, { now }), ["open"]);
  // The open session settled: its project keeps a folder while it is open, as any project holding the open session does.
  assert.deepEqual(listedProjects(["set", "open"], ts, { now, current: "s1" }), ["set", "open"]);
  assert.match(side, /sum: x\.section\?\.sum \?\? \{ live: false, holdsCurrent: false, mark: null \},/);
  // The folder's rows are only what it lists, and its spoken count is theirs.
  assert.match(side, /\{!open \? null : f\.top\.length \? f\.top\.map\(\(t\) => branch\(t\)\) : f\.empty\}/);
  assert.match(side, /label=\{`\$\{f\.name\}, \$\{plural\(f\.all\.length, "session"\)\}/);
  // No project is drawn only when it lists something.
  assert.match(side, /\{folders\.none && projectFolder\(\{ id: "", name: "No project", last: lastUsed\(folders\.none\.all\), section: folders\.none \}\)\}/);
  // The line, its rows, its kept state and its styles are gone.
  assert.doesNotMatch(side, /settledLine|settledBy|settledOpen|foldSettled|lc:sb-settled-open|lc-sb-settled|f\.settled/);
  assert.doesNotMatch(folders, /settledByFolder|settledWords/);
  assert.doesNotMatch(guide, /lc-sb-settled/);
});

test("View's Filter opens the Settled place, which lists every settled session", () => {
  assert.match(view, /\{ id: "settled", title: "Settled", count: putAwayAll\.settled \}/);
  assert.match(view, /onPick=\{setView\}/);
  assert.match(side, /settled: byBucket\.settled\.length/);
  assert.match(side, /\{view === "settled" && block\("Settled", byBucket\.settled, "settled"\)\}/);
});
