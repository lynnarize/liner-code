/*
  ⌘K's search in the app (ui/src/app/Search.tsx and the rules in search-rules.ts): which rows match, the one order of their kinds,
  what Enter runs, and where a file opens. The rules are run as they are; the wiring is read from the source.
  Run with `node --test engine/test/search-ui.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { enterRuns, fitOf, laid, placesOf, sessionFor, shown, startAt, stillHold, type Findable } from "../../ui/src/app/search-rules.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const row = (id: string, label: string, group: string, more: Partial<Findable> = {}): Findable => ({ id, label, group, ...more });
const said = (rows: Findable[], q: string) => shown(rows, q).map((g) => `${g.group}: ${g.rows.map((r) => r.row.id).join(" ")}`);

const all = laid({
  recent: [],
  items: [row("new", "New session", "Do", { keywords: ["new chat"] }), row("settings", "Settings", "Do"), row("pilot", "Pilot", "Bots", { keywords: ["bot"] })],
  land: [row("land", "Land “Add a week view”", "Do", { care: true })],
  sessions: [row("s1", "Add a week view", "Sessions", { keywords: ["Claude Code"] }), row("s2", "Midweek plan", "Sessions"), row("s3", "Change the settings page", "Sessions")],
  found: [row("m1", "Get 0.5 ready: a week view", "Messages", { found: true }), row("f1", "src/week.tsx", "Files", { found: true })],
});

/** The app's own commands, in the order App.tsx lists them, read from its source: their ids, names, groups and whether they change something. */
const appRows = (() => {
  const app = src("App.tsx");
  const list = app.slice(app.indexOf("const items: SearchItem[] = ["), app.indexOf("// Your bots by name: a press opens its chat."));
  const out: Findable[] = [];
  for (const m of list.matchAll(/id: "([\w-]+)",\s*label: ([^\n]*?),?\s*group: "([^"]+)",(\s*care: true)?/g)) {
    // A name worked out as it is drawn stands for the words in it: "Unpin" : "Pin".
    const said = /"([^"]*)"[^"]*$/.exec(m[2])?.[1] ?? (m[1] === "delete" ? "Delete this session" : m[1] === "unread" ? "Mark as unread" : m[1] === "reveal" ? "Show the project in Finder" : m[1]);
    out.push(row(m[1], said, m[3], m[4] ? { care: true } : {}));
  }
  return out;
})();
const landRows = [row("land-a", "Land “New landing page for settings”", "Do", { care: true }), row("land-b", "Land “Add a week view”", "Do", { care: true })];

test("Something typed shows sessions, bots, messages, files and then what to do, always in that order", () => {
  assert.deepEqual(said(all, "week"), ["Sessions: s1 s2", "Messages: m1", "Files: f1", "Do: land"]);
  // Nothing typed: every row as it was given.
  assert.deepEqual(said(all, "  "), ["Do: new settings land", "Bots: pilot", "Sessions: s1 s2 s3", "Messages: m1", "Files: f1"]);
});

test("A command whose name begins with what is typed comes first, so Enter runs it, but never Land, which changes your files", () => {
  assert.equal(said(all, "settings")[0], "Do: settings");
  assert.equal(said(all, "new s")[0], "Do: new");
  assert.equal(said([...all, row("s4", "Redraw the landing page", "Sessions")], "land")[0], "Sessions: s4");
});

test("A row matches by its words in any order or by what else it is known by, and by its letters alone only when nothing holds the words", () => {
  assert.equal(fitOf(row("a", "Add a week view", ""), "view week")?.fit, "by");
  assert.equal(fitOf(row("a", "Add a week view", "", { keywords: ["Claude Code"] }), "claude")?.fit, "by");
  assert.equal(fitOf(row("a", "Midweek", ""), "week")?.fit, "in");
  assert.equal(fitOf(row("a", "Midweek week", ""), "week")?.fit, "start");
  assert.equal(fitOf(row("a", "Tides", ""), "week"), null);
  assert.deepEqual(said(all, "nwsn"), ["Do: new"]);
  assert.ok(!said(all, "pl").join().includes("settings"), "a loose match shows beside rows that hold the words");
});

test("The words found are marked wherever they are in a row's name", () => {
  assert.deepEqual(placesOf("A week, a week", ["week"]), [2, 3, 4, 5, 10, 11, 12, 13]);
  assert.deepEqual(placesOf("İ week", ["week"]), [2, 3, 4, 5], "a letter that lowers to two moves the marks");
});

test("While the engine looks for longer words, what it found for the shorter ones stays where it still holds them", () => {
  assert.deepEqual(stillHold(["a week view", "this week"], (x) => x, "week vi"), ["a week view"]);
});

test("Every session is looked through, and a common word lists the first twenty that match", () => {
  const many = Array.from({ length: 500 }, (_, i) => row(`t${i}`, `Tide ${i}`, "Sessions"));
  assert.equal(shown(many, "tide")[0].rows.length, 20);
  assert.equal(shown(many, "tide 499")[0].rows[0].row.id, "t499");
});

test("A file opens beside the session on screen when that is of its project, else beside the newest that works in the project's own folder", () => {
  const t = (id: string, projectId: string, updatedAt: number, more: object = {}) => ({ id, projectId, updatedAt, ...more });
  const threads = [t("copy", "p", 9, { worktree: {} }), t("a", "p", 5), t("b", "p", 7), t("gone", "p", 99, { archived: true }), t("far", "p", 98, { remote: {} }), t("other", "q", 50)];
  assert.equal(sessionFor("p", threads, "a")?.id, "a");
  assert.equal(sessionFor("p", threads, "other")?.id, "b");
  assert.equal(sessionFor("p", [threads[0]], undefined)?.id, "copy");
  const waits = t("waits", "p", 60, { imported: { source: "codex", at: 1 } });
  assert.equal(sessionFor("p", [...threads, waits], "other")?.id, "b", "one only opened from Imported is nobody's place to open a file, but its own");
  assert.equal(sessionFor("p", [...threads, waits], "waits")?.id, "waits");
  assert.equal(sessionFor("z", threads, "a"), undefined, "a project with no session has nowhere to open it but its folder");
  assert.match(src("App.tsx"), /if \(!t\) return p && bridge\.reveal\(/);
});

test("Land is offered only for work the engine says can land now, and a command's keys show only while ⌘ is held", () => {
  const search = src("Search.tsx");
  assert.match(search, /rpc\("bots\.landing", \{ taskId \}\)\.then\(\(l\) => live && l\.can && l\.files > 0 && setCan/);
  assert.match(search, /rpc\("bots\.land", \{ taskId \}\)/);
  assert.match(search, /\{held && row\.shortcut && \(/);
  // An Enter that ends a word being composed picks nothing.
  assert.match(search, /if \(e\.nativeEvent\.isComposing\) return;/);
});

test("With the app's own commands, nothing typed and any first letters leave Land last in its group, and Enter runs only a row that opens something", () => {
  assert.ok(appRows.length > 20 && appRows[0].id === "new", "the app's commands weren't read from App.tsx");
  const typed = ["", "new", "settings", "l", "la", "land", "a", "s", "set", "p", "st", "arch", "stop it", "delete", "week"];
  const lists = [laid({ recent: [], items: appRows, land: landRows, sessions: [], found: [] }), laid({ recent: [row("t1", "Tides", "Recent sessions")], items: appRows, land: landRows, sessions: [row("t2", "Older", "Sessions")], found: [] })];
  for (const rows of lists)
    for (const q of typed) {
      const groups = shown(rows, q);
      for (const g of groups) {
        const care = g.rows.map((r) => Boolean(r.row.care));
        assert.deepEqual(care, [...care].sort((a, b) => Number(a) - Number(b)), `“${q}”: a row that changes something is above one that doesn't, in ${g.group}`);
      }
      const flat = groups.flatMap((g) => g.rows);
      const lit = flat[startAt(flat)]?.row;
      assert.ok(!lit?.care, `“${q}” and Enter would run ${lit?.label}`);
      // Whatever a pointer at rest lights, Enter runs none of them.
      for (const r of flat) if (r.row.care) assert.equal(enterRuns(r.row, null), false, `“${q}”: Enter ran ${r.row.label}`);
    }
});

test("A row that changes something runs on Enter only when the arrows took you to that very one, and every such command says it is one", () => {
  const land = landRows[0];
  assert.equal(enterRuns(land, land.id), true);
  assert.equal(enterRuns(land, landRows[1].id), false);
  assert.equal(enterRuns(row("new", "New session", "Do"), null), true);
  assert.equal(enterRuns(undefined, null), false);
  assert.equal(startAt(landRows.map((r) => ({ row: r }))), -1, "with only such rows one is lit from the start");
  const care = new Set(appRows.filter((r) => r.care).map((r) => r.id));
  for (const id of ["pin", "unread", "settle", "export", "stop", "archive", "fork", "delete"]) assert.ok(care.has(id), `${id} runs on a bare Enter`);
  const app = src("App.tsx");
  assert.match(app, /x\.id === "pause-bots" \? \{ care: true as const \}/, "Pause all bots runs on a bare Enter");
  assert.match(app, /id: `access-\$\{l\.id\}`, care: true,/, "a permission level is set by a bare Enter");
  const search = src("Search.tsx");
  assert.match(search, /group: "Do", care: true, icon: <I\.merge/);
  assert.match(search, /enterRuns\(active, moved\) && select\(active,/);
  // Pointing lets go of where the arrows were; typing does too.
  assert.match(search, /\(\(byPointer\.current = true\), setMoved\(null\), setPicked\(row\.id\)\)/);
  assert.match(search, /useEffect\(\(\) => \(setMoved\(null\), setPicked\(null\)\), \[query, pages\.length\]\);/);
});
