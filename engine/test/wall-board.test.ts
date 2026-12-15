/*
  The Wall as a board (2026-12-15): three columns by By status's own test, a project filter in place of the tabs, compact
  cards, and a pick that is a session. The rules are wall-board.ts's, which plain Node can load; what only the drawing
  says is read from Wall.tsx and wall.css.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { columnIds, COLUMNS, filesWords, leadOf, offersReview, stepLine, wallColumns, wallFilter, wallPick, wallProject, wallProjects, wallStep } from "../../ui/src/app/wall-board.ts";

const t = (id: string, more: Partial<Thread> = {}): Thread => ({ id, projectId: "p", title: id, agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });
const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const ids = (list: Thread[]) => list.map((x) => x.id);

test("Each session lands in the column By status puts it under: an ask, a problem or a limit under Needs you, a running turn or agents still at work under Working, the rest under Finished", () => {
  const all = [t("ask", { status: "waiting" }), t("run", { status: "running" }), t("fin", { status: "done" }), t("err", { status: "error" }), t("bg", { status: "done", agentsAtWork: 2 }), t("lim", { status: "limited" }), t("news", { status: "done", unread: true }), t("held", { status: "waiting", held: "review" })];
  const cols = wallColumns(all);
  assert.deepEqual(ids(cols.needs), ["ask", "err", "lim"]);
  assert.deepEqual(ids(cols.working), ["run", "bg"]);
  // A finished answer you haven't read is news, not a need; one the Reviewer holds waits on its changes, not on an answer.
  assert.deepEqual(ids(cols.done), ["fin", "news", "held"]);
  assert.deepEqual(COLUMNS.map((c) => c.name), ["Needs you", "Working", "Finished"]);
  assert.deepEqual(COLUMNS.map((c) => c.none), ["Nothing needs you.", "Nothing is working.", "Everything is settled."]);
  // 1 to 9 count down the columns, left to right.
  assert.deepEqual(columnIds(cols).flat(), ["ask", "err", "lim", "run", "bg", "fin", "news", "held"]);
});

test("A column keeps the order it is given, so the Wall's order and the order held under the pointer hold inside each column", () => {
  const cols = wallColumns([t("b", { status: "running" }), t("a", { status: "running" }), t("c", { status: "waiting" })]);
  assert.deepEqual(ids(cols.working), ["b", "a"]);
  assert.deepEqual(ids(cols.needs), ["c"]);
});

test("A finished session with changes to review offers Review, and one without has Settle alone", () => {
  assert.equal(offersReview({ toReview: 2, status: "done" }), true);
  assert.equal(offersReview({ toReview: 0, status: "done" }), false);
  assert.equal(offersReview({ status: "done" }), false);
  // The Reviewer holding its changes is something to review too.
  assert.equal(offersReview({ status: "waiting", held: "review" }), true);
  const wall = app("Wall.tsx");
  assert.match(wall, /\{offersReview\(t\) && \(\s*<button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick=\{review\}>\s*Review/);
  // Review opens the session with Changes, as a link that asks for Changes does.
  assert.match(wall, /keepDock\(t\.id, openTab\(keptDock\(t\.id\), "changes"\)\);\s*onOpen\(t\.id\);/);
  assert.match(wall, /onClick=\{settle\}>\s*<I\.check size=\{12\} \/>\s*Settle/);
});

test("A finished card says one file by its name and several by how many, with the lines added and removed", () => {
  assert.deepEqual(filesWords([{ path: "src/tides.js", added: 3, removed: 1 }]), { text: "tides.js", added: 3, removed: 1 });
  assert.deepEqual(filesWords([{ path: "a/b.ts", added: 40, removed: 2 }, { path: "c.css", added: 8, removed: 10 }]), { text: "2 files", added: 48, removed: 12 });
  assert.equal(filesWords([]), null);
});

test("A finished card leads with its answer's first paragraph, its marks taken out, or its first point when it opens with a list", () => {
  assert.equal(leadOf("## Done\n\nThe label wraps round to **tomorrow's** first high tide. The test passes.\n\n- one\n- two"), "The label wraps round to tomorrow's first high tide. The test passes.");
  assert.equal(leadOf("- **Fixed** the clock\n- Added a test"), "Fixed the clock");
  assert.equal(leadOf("```\ncode only\n```"), undefined);
  // The bullet points and the file rows of the old tiles are not drawn.
  assert.doesNotMatch(app("Wall.tsx"), /lc-wt-points|lc-wt-files" aria-label|ROW_MIN|ROW_MAX|ROOMY|--lc-wall-row/);
});

test("A working card counts its plan only when it has one with steps, the agents it sent ahead of the step, and fills its bar to the steps done", () => {
  assert.equal(stepLine({}), null);
  assert.equal(stepLine({ steps: { done: 0, current: null, total: 0 } }), null);
  assert.deepEqual(stepLine({ steps: { done: 1, current: 1, total: 3 } }), { text: "Step 2 of 3", done: 1 / 3 });
  assert.deepEqual(stepLine({ steps: { done: 1, current: 1, total: 4 }, agentsAtWork: 2 }), { text: "2 agents · step 2 of 4", done: 0.25 });
  assert.equal(stepLine({ steps: { done: 0, current: 0, total: 2 }, agentsAtWork: 1 })?.text, "1 agent · step 1 of 2");
  // The bar is a plain solid line in the working blue, no dots.
  const css = app("wall.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.lc-wt-bar > i \{[^}]*background: var\(--lc-blue\);/);
  assert.doesNotMatch(css, /dotted|radial-gradient/);
});

test("The project filter lists the projects with sessions on the Wall, shows one at a time, and falls back to all when its project has gone", () => {
  const projects = [{ id: "p1", name: "Sample project" }, { id: "p2", name: "Bonsai" }, { id: "p3", name: "Quiet" }];
  const all = [t("a", { projectId: "p2" }), t("b", { projectId: "p1" }), t("c", { projectId: "p1" }), t("d", { projectId: "gone" })];
  // In the order of your projects, only those with sessions here, and No project last for one in none known.
  assert.deepEqual(wallProjects(all, projects), [{ id: "p1", name: "Sample project" }, { id: "p2", name: "Bonsai" }, { id: "", name: "No project" }]);
  assert.deepEqual(ids(wallFilter(all, null, projects)), ["a", "b", "c", "d"]);
  assert.deepEqual(ids(wallFilter(all, "p1", projects)), ["b", "c"]);
  assert.deepEqual(ids(wallFilter(all, "", projects)), ["d"]);
  const list = wallProjects(all, projects);
  assert.equal(wallProject("p2", list), "p2");
  assert.equal(wallProject("p3", list), null, "a project with nothing on the Wall leaves an empty board");
  assert.equal(wallProject(null, list), null);
  // The tabs are gone, and the pill says All projects first.
  const wall = app("Wall.tsx");
  assert.doesNotMatch(wall, /role="tab"|Review queue|lc:wall-filter/);
  assert.match(wall, /<Row title="All projects" on=\{project === null\}/);
});

test("↑ and ↓ move the pick within its column and stop at its ends, and ← and → go to the nearest card in the next column that has any", () => {
  const cols = [["n1"], [], ["d1", "d2", "d3"]];
  assert.equal(wallStep(cols, "d2", "ArrowUp"), "d1");
  assert.equal(wallStep(cols, "d1", "ArrowUp"), "d1");
  assert.equal(wallStep(cols, "d3", "ArrowDown"), "d3");
  // Working is empty: → from Needs you skips it.
  assert.equal(wallStep(cols, "n1", "ArrowRight"), "d1");
  assert.equal(wallStep(cols, "d3", "ArrowLeft"), "n1");
  // At the last column there is nowhere further: the pick stays.
  assert.equal(wallStep(cols, "d2", "ArrowRight"), "d2");
  // Nearest on screen: by the middle of each card.
  const y: Record<string, number> = { n1: 300, d1: 40, d2: 160, d3: 320 };
  assert.equal(wallStep(cols, "n1", "ArrowRight", (id) => y[id]), "d3");
  // Nothing picked yet: any arrow picks the first card.
  assert.equal(wallStep(cols, null, "ArrowDown"), "n1");
  assert.equal(wallStep([[], []], null, "ArrowDown"), undefined);
});

test("A session that goes from Needs you to Working keeps the pick, so words you're writing never change session", () => {
  const before = [t("a", { status: "waiting" }), t("b", { status: "waiting" }), t("c", { status: "running" })];
  const was = columnIds(wallColumns(before)).flat();
  assert.equal(wallPick(was, "b", { onWall: true, lastAt: 1, adrift: false }), "b");
  // Answered: b runs now, and sits under Working at another place.
  const after = [t("a", { status: "waiting" }), t("b", { status: "running" }), t("c", { status: "running" })];
  const cols = wallColumns(after);
  assert.deepEqual(ids(cols.working), ["b", "c"]);
  const now = columnIds(cols).flat();
  assert.equal(wallPick(now, "b", { onWall: true, lastAt: 1, adrift: false }), "b");
  // Hidden by the project filter: the first card shown takes it; gone with words written to it: nothing is picked.
  assert.equal(wallPick(["a", "c"], "b", { onWall: true, lastAt: 1, adrift: false }), "a");
  assert.equal(wallPick(now, "gone", { onWall: false, lastAt: 1, adrift: true }), null);
  // Gone with nothing written: the card at its place takes it.
  assert.equal(wallPick(now, "gone", { onWall: false, lastAt: 2, adrift: false }), "c");
});

test("A narrow Wall stacks its columns in order and scrolls as one, never sideways", () => {
  const css = app("wall.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const narrow = /@container lc-wall \(max-width: 900px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  assert.match(narrow, /\.lc-wall-board \{[^}]*grid-template-columns: minmax\(0, 1fr\);[^}]*overflow-y: auto;/);
  assert.match(narrow, /\.lc-wall-cards \{[^}]*overflow: visible;/);
  assert.doesNotMatch(css, /overflow-x: (auto|scroll)/);
});
