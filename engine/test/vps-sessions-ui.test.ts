/*
  What the app draws for a session on another computer (ui/src/app/remote-panel.ts, and what reads it): only the surfaces that computer
  answers for or this Mac's ssh reaches, and everything as before for a session of this Mac's own.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Computer } from "../../contracts/src/computers.ts";
import { dockThere, hasSurface, projectThere, thereOf } from "../../ui/src/app/remote-panel.ts";
import { emptyDock, openTab } from "../../ui/src/app/dock.ts";
import { listNames, listRows } from "../../ui/src/app/session-list.ts";
import { startPage, type StartInput } from "../../ui/src/app/surface-row.ts";

const ui = (f: string) => readFileSync(join(import.meta.dirname, "../../ui/src/app", f), "utf8");
const computer = (o: { asks?: boolean; shell?: boolean }) => ({ id: "c1", name: "devbox", createdAt: 1, ...(o.asks ? { facts: { asks: true } } : {}), ...(o.shell ? { shell: true } : {}) }) as unknown as Computer;
const away = { remote: { computerId: "c1", threadId: "th_1" } };

test("A session on another computer has the surfaces that computer answers for and ssh reaches, and none with an older Liner Code paired by a code", () => {
  assert.deepEqual(thereOf(away, [computer({ asks: true, shell: true })])!.surfaces, ["changes", "files", "pr", "terminal", "browser"]);
  assert.deepEqual(thereOf(away, [computer({ asks: true })])!.surfaces, ["changes", "files", "pr"]);
  assert.deepEqual(thereOf(away, [computer({ shell: true })])!.surfaces, ["terminal", "browser"]);
  assert.deepEqual(thereOf(away, [computer({})]), { asks: false, shell: false, surfaces: [] });
  assert.deepEqual(thereOf(away, []), { asks: false, shell: false, surfaces: [] }, "a computer not known yet has none");
  assert.equal(thereOf({}, [computer({ asks: true })]), undefined);
  // The same object each time: the store's readers are drawn again for a new one.
  assert.equal(thereOf(away, [computer({ asks: true })]), thereOf(away, [computer({ asks: true })]));
});

test("The panel of a session on another computer keeps only the tabs it has, and shuts where it has none, while this Mac's own is left as it is", () => {
  const dock = openTab(openTab(emptyDock(), "changes"), "design");
  assert.equal(dockThere(dock, undefined), dock);
  const some = dockThere(dock, thereOf(away, [computer({ asks: true })]));
  assert.deepEqual([some.open, some.panes.flatMap((p) => p.tabs)], [true, ["changes"]]);
  const none = dockThere(dock, thereOf(away, []));
  assert.deepEqual([none.open, none.panes], [false, dock.panes], "what was open is kept for when the computer is known");
  assert.equal(hasSurface(undefined, "design"), true);
  assert.equal(hasSurface(thereOf(away, [computer({ asks: true })]), "terminal"), false);
});

test("The list on the session and the panel's start page offer a session on another computer only what it has", () => {
  assert.deepEqual(listNames(true, ["changes", "files", "pr"]), ["files", "changes", "pr"]);
  assert.deepEqual(listRows(["changes"], false, ["changes", "files", "terminal", "browser"]).rows, ["files", "terminal", "browser"]);
  assert.ok(listNames(true).includes("design"), "this Mac's own sessions lost a surface");
  const input: StartInput = { ids: ["changes", "files", "browser", "agents", "pr", "design", "side"], labelOf: (id) => id, now: {} as StartInput["now"], changes: { files: 2, added: 5, removed: 3 }, servers: [], thread: {}, worked: 0, apps: [{ id: "a", name: "Notes" }], has: ["changes", "files", "pr"] };
  const page = startPage(input);
  assert.deepEqual(page.here.map((r) => r.id), ["changes", "files", "pr"]);
  assert.deepEqual([page.session, page.more, page.apps], [[], [], []]);
});

test("A session on another computer shows the folder and the branch it works on there, never this Mac's", () => {
  const p = { id: "pc_c1", name: "devbox", path: "/Users/me/.liner/computers/c1", git: false, createdAt: 1 };
  assert.deepEqual(projectThere(p, { ...away, there: { git: true, branch: "liner/1", folder: "/home/me/shore" } }), { ...p, git: true, branch: "liner/1", path: "/home/me/shore" });
  assert.equal(projectThere(p, {}), p);
});

test("Search and a message's own buttons offer a session on another computer nothing this Mac would refuse", () => {
  const app = ui("App.tsx");
  assert.match(app, /SURFACES\.filter\(\(s\) => hasSurface\(hereThere, s\.id\)\)/);
  for (const id of ["export", "fork", "reveal"]) assert.match(app, new RegExp(`\\.\\.\\.\\(here\\.remote \\? \\[\\] : \\[\\{\\s*id: "${id}"`), `⌘K offers ${id}`);
  assert.match(app, /\.\.\.\(hereThere && !hereThere\.asks \? \[\] : \[\{\s*id: "access"/);
  // Edit, undo and fork from a message go back in a conversation that is kept on that computer.
  assert.match(ui("Timeline.tsx"), /<span className="lc-you-more">\s*\{!away && <>\s*<button[^\n]*aria-label="Edit from here"/);
  assert.match(ui("SessionTop.tsx"), /\{!t\.remote && <Row title="Everything, as Markdown"/);
});
