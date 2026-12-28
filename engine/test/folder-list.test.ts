/*
  The folder menu's rules (ui/src/app/folder-list.ts): one row for one folder whatever tools worked in it, the last four you worked in,
  and nothing in either list because of an import. And the wide pickers' shape (FolderMenu.tsx, Home.tsx, folders.css), read as text.
  Run with `node --test engine/test/folder-list.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Project, Thread } from "../../contracts/src/index.ts";
import { cloneOf, firstFolder, foldersHere, listHere, matching, pathKey, recentsOf, toolsAt, usedAt } from "../../ui/src/app/folder-list.ts";
import { FOLDER_W, headsFor } from "../../ui/src/app/menu-place.ts";

const app = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const project = (id: string, path: string, more: Partial<Project> = {}): Project => ({ id, name: path.split("/").pop()!, path, git: true, createdAt: 1, ...more }) as Project;
const session = (projectId: string, updatedAt: number, more: Partial<Thread> = {}) => ({ id: `${projectId}${updatedAt}`, projectId, updatedAt, ...more }) as Thread;
const home = "/Users/a/.liner-code";
const here = (ps: Project[], ts: Thread[], demo = false) => foldersHere(ps, usedAt(ts), { home, demo, platform: "darwin" });
const names = (xs: { project: Project }[]) => xs.map((x) => x.project.name);

test("Recents are the last four folders you worked in, the newest first, and a folder that was only added, opened or imported is not among them", () => {
  const ps = ["a", "b", "c", "d", "e", "added", "imported"].map((n) => project(n, `/x/${n}`));
  const ts = [session("a", 10), session("b", 50), session("c", 30), session("d", 40), session("e", 20), session("imported", 99, { imported: { source: "codex", at: 1 } })];
  assert.deepEqual(names(recentsOf(here(ps, ts))), ["b", "d", "c", "e"]);
});

test("A folder taken off Recents stays off until a session there is newer than that, and stays in this Mac's list", () => {
  const off = project("a", "/x/a", { offRecents: 100 });
  assert.deepEqual(names(recentsOf(here([off], [session("a", 90)]))), []);
  assert.deepEqual(names(listHere(here([off], [session("a", 90)]), [], [off]).worked), ["a"]);
  assert.deepEqual(names(recentsOf(here([off], [session("a", 101)]))), ["a"]);
});

test("One folder is one row: two projects by one path are one, used when either was, and the one worked in last speaks for it", () => {
  const ps = [project("one", "/x/Liner Code"), project("two", "/x/liner code/")];
  const [f, ...rest] = here(ps, [session("one", 10), session("two", 20)]);
  assert.equal(rest.length, 0, "the same folder is listed twice");
  assert.equal(f.project.id, "two");
  assert.equal(f.used, 20);
  assert.deepEqual(f.ids, ["one", "two"]);
});

test("This Mac's folders leave out No project, folders that are gone, another computer's, the app's own, a design's, a bot's and one only an import made", () => {
  const ps = [
    project("none", `${home}/Scratch`, { name: "No project" }),
    project("gone", "/x/gone", { missing: true }),
    project("pc_1", `${home}/computers/1`),
    project("own", `${home}/something`),
    project("design", "/x/design", { kind: "design" }),
    project("bot", "/x/bot", { kind: "bot" }),
    project("brought", "/x/brought", { imported: true }),
    project("sample", `${home}/sample`, { agent: "demo" }),
    project("mine", "/x/mine"),
  ];
  assert.deepEqual(names(here(ps, [])), ["mine"]);
  assert.deepEqual(names(here(ps, [], true)), ["sample", "mine"], "the Demo's sample can't be reached while the Demo is on");
});

test("Not used here yet holds the projects never worked in and the repositories found on the disk, each once, by name", () => {
  const ps = [project("used", "/x/used"), project("never", "/x/never"), project("brought", "/x/brought", { imported: true })];
  const found = [{ path: "/x/used", name: "used", added: true, projectId: "used" }, { path: "/x/new", name: "new", added: false }, { path: "/x/NEW/", name: "new", added: false }, { path: "/link/never", name: "never", added: true, projectId: "never" }, { path: "/x/brought", name: "brought", added: true, projectId: "brought" }];
  const list = listHere(here(ps, [session("used", 5)]), found, ps, "darwin");
  assert.deepEqual(names(list.worked), ["used"]);
  // A folder that only an import knows is a find like any other: picked, it is added.
  assert.deepEqual(list.unused.map((u) => [u.name, u.project?.id]), [["brought", undefined], ["never", "never"], ["new", undefined]]);
});

test("A repository on GitHub that is on this Mac is its folder, or its path when it is no project yet, and one that isn't here is neither", () => {
  const fs = here([project("lc", "/x/Liner Code")], []);
  assert.equal(cloneOf({ projectId: "lc" }, fs)?.project?.id, "lc");
  assert.equal(cloneOf({ path: "/x/liner code/" }, fs, "darwin")?.project?.id, "lc");
  assert.deepEqual(cloneOf({ path: "/x/fournotes" }, fs), { path: "/x/fournotes" });
  assert.equal(cloneOf({}, fs), undefined);
});

test("A search takes names before paths, and nothing typed is everything", () => {
  const rows = [{ n: "alpha", p: "/four/alpha" }, { n: "fournotes", p: "/x/fournotes" }, { n: "beta", p: "/x/beta" }];
  assert.deepEqual(matching(rows, " FOUR ", (r) => r.n, (r) => r.p).map((r) => r.n), ["fournotes", "alpha"]);
  assert.equal(matching(rows, "", (r) => r.n).length, 3);
});

test("New session starts in the folder you worked in last, else the newest added, else in none, which is No project", () => {
  const ps = [project("old", "/x/old", { createdAt: 1 }), project("new", "/x/new", { createdAt: 9 })];
  assert.equal(firstFolder(here(ps, [session("old", 5)]))?.id, "old");
  assert.equal(firstFolder(here(ps, []))?.id, "new");
  assert.equal(firstFolder(here([], [])), undefined);
  const h = app("Home.tsx");
  assert.match(h, /useEffect\(\(\) => void \(none && void scratch\(\)\), \[none\]\);/, "with no folder nothing makes No project's");
  assert.doesNotMatch(h, /Add a project to start|lc-noproj/, "Home still asks for a project first");
});

test("A pointer on its way to a side list is known from one that goes to another row, so the list it goes to stays", () => {
  const box = { left: 300, right: 600, top: 100, bottom: 500 };
  assert.equal(headsFor({ x: 200, y: 400 }, { x: 206, y: 398 }, box), true);
  assert.equal(headsFor({ x: 200, y: 400 }, { x: 201, y: 412 }, box), false, "straight down is another row");
  assert.equal(headsFor({ x: 200, y: 400 }, { x: 194, y: 400 }, box), false, "away from it");
  assert.equal(headsFor({ x: 700, y: 300 }, { x: 690, y: 300 }, box), true, "a list that opened to the left");
});

test("The three pickers over New session's box are one shape, 300 wide: a field, a list that scrolls in itself, and a foot where there is something always there", () => {
  assert.equal(FOLDER_W, 300);
  const h = app("Home.tsx");
  for (const field of ["Search branches", "Search computers"]) assert.ok(h.includes(`<MenuFind label="${field}"`), `${field} is missing`);
  assert.equal(h.match(/<div className="lc-fm">/g)?.length, 2);
  const menu = app("FolderMenu.tsx");
  assert.match(menu, /computers \? "Search folders, GitHub, computers…" : "Search folders and GitHub…"/);
  assert.match(menu, /<PickFoot>\s*<Row title="Open a folder…"/, "Open a folder… doesn't end the menu");
  assert.match(menu, /<PickFoot>\s*<Row title="Manage folders"/, "Manage folders isn't at the foot of this Mac's list");
  assert.doesNotMatch(menu, /"Add a project"|"Manage projects"/);
  // Side lists open on a rest of the pointer as well as a press.
  assert.equal(menu.match(/<SubMenu hover /g)?.length, 3);
  const css = app("folders.css");
  assert.match(css, /\.lc-fm > \.lc-pop-find \{[^}]*height: 44px;[^}]*border-bottom: 1px solid var\(--lc-hair\);/);
  assert.match(css, /\.lc-fm-foot \{[^}]*border-top: 1px solid var\(--lc-hair\);/);
});

test("No project is one row, once, and always in its one colour, also where its folder has an id", () => {
  const menu = app("FolderMenu.tsx");
  assert.equal(menu.match(/title=\{NO_PROJECT_SAID\}/g)?.length, 1);
  assert.match(app("ProjectMark.tsx"), /id && name !== NO_PROJECT_SAID \? projectTint\(id\) : NO_PROJECT_TINT/);
});

test("Two paths that differ in case alone are one folder on a Mac and a PC, and two on Linux, by the engine's system and not the window's", () => {
  const ps = [project("one", "/srv/App"), project("two", "/srv/app")];
  const on = (platform?: string) => foldersHere(ps, usedAt([session("one", 1), session("two", 2)]), { home, demo: false, platform }).length;
  assert.deepEqual([on("darwin"), on("win32"), on("linux"), on(undefined)], [1, 1, 2, 2]);
  assert.equal(pathKey("/srv/App/", "linux"), "/srv/App");
  assert.equal(cloneOf({ path: "/srv/APP" }, foldersHere(ps, new Map(), { home, demo: false, platform: "linux" }), "linux")?.project, undefined);
  // The engine says what it runs on.
  assert.match(readFileSync(new URL("../src/api.ts", import.meta.url), "utf8"), /home: store\.home, platform: process\.platform,/);
  assert.match(app("engine.ts"), /platform: s\.platform,/);
});

test("A folder's tip names the tools that worked in it, each once: those of sessions here and of what waits in Imported from it", () => {
  const by = toolsAt([{ path: "/x/App", tool: "codex" }, { path: "/x/App", tool: "grok" }, { path: "/x/App", tool: "codex" }], [{ path: "/x/app/", source: "claude" }, { path: "/x/App", source: "t3" }, { source: "hermes" }], ["claude", "opencode", "codex", "t3", "hermes"], "darwin");
  assert.deepEqual([...by], [["/x/app", ["claude", "codex", "t3", "grok"]]]);
  assert.match(app("FolderMenu.tsx"), /note=\{\[os\.tilde\(path\), toolsOf\(path\)\.join\(", "\)\]/);
});

test("A computer picked in the folder's place is named once on New session, and ticked in the menu", () => {
  const h = app("Home.tsx");
  assert.match(h, /\{!\(env && isNoProject\(project\)\) && <WhereChip /);
  assert.match(h, /<WithComputers menu=\{menu\} computers=\{computers\} on=\{there\?\.id\}/);
  assert.match(app("FolderMenu.tsx"), /on=\{c\.on \|\| undefined\}/);
});

test("A picker's list that runs on past an edge fades there, so one cut right under a row still says there is more", () => {
  const menu = app("FolderMenu.tsx");
  assert.match(menu, /toggleAttribute\("data-down", el\.scrollTop \+ el\.clientHeight < el\.scrollHeight - 2\)/);
  assert.match(app("folders.css"), /\.lc-fm-list:is\(\[data-up\], \[data-down\]\) \{[^}]*mask-image: linear-gradient/);
});

test("The keyboard gets into a side list that was still loading as it opened, and → goes into any open one", () => {
  const ui = app("ui.tsx");
  const sub = ui.slice(ui.indexOf("export function SubMenu("), ui.indexOf("export function ConfirmRow("));
  assert.match(sub, /waits\.current = !to;/, "with no row yet the keyboard is not kept waiting for one");
  assert.match(sub, /new MutationObserver\(\(\) => \{\s*if \(!waits\.current\) return;/);
  assert.match(sub, /if \(open\) goIn\(\);\s*else setOpen\(true\);/, "→ goes in only when the pointer opened it");
});
