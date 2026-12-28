/*
  A long list of sessions draws whole only the rows near the view (ui/src/app/near-rows.ts), and still has every session's row in
  the page, for the arrows, ⌘1 to ⌘9, a ⇧-click's run, a drag and a screen reader. The sums are run here; how a row is drawn is read
  from the source. Run with `node --test engine/test/near-rows.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { drawnAnew, firstAt, nearRows, rangeNear } from "../../ui/src/app/near-rows.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const ids = Array.from({ length: 1500 }, (_, i) => `s${i}`);
const topOf = (i: number) => i * 78;
const whole = (rows: ReturnType<typeof nearRows>) => ids.filter((id) => rows.is(id)).map((id) => Number(id.slice(1)));

test("A long list draws whole the rows in view and a screen each way, and no more however long it is", () => {
  const rows = nearRows();
  rows.look(ids, topOf, { top: 0, height: 780 });
  assert.deepEqual([whole(rows)[0], whole(rows).at(-1)], [0, 19]);
  rows.look(ids, topOf, { top: 78 * 700, height: 780 });
  const at = whole(rows);
  // 700 to 709 are in view, ten more each way, and the one an edge cuts through.
  assert.deepEqual([at[0], at.at(-1)], [689, 719]);
  assert.ok(!rows.is("s0") && !rows.is("s1499"));
  // A list not yet laid out, or hidden, is taken to show its first screen rather than nothing.
  const shut = nearRows();
  shut.look(ids, topOf, { top: 0, height: 0 });
  assert.ok(whole(shut).length > 10 && whole(shut).length < 40);
  // Few rows, or none, are no trouble.
  assert.deepEqual(rangeNear(0, topOf, { top: 0, height: 780 }, 1), [0, 0]);
  assert.deepEqual(rangeNear(3, topOf, { top: 0, height: 780 }, 1), [0, 3]);
});

test("Finding the rows near the view reads the places of a few rows, not of them all", () => {
  let asked = 0;
  assert.equal(firstAt(1500, (i) => (asked++, topOf(i)), 78 * 900), 900);
  assert.ok(asked <= 11, `${asked} places were read`);
  assert.equal(firstAt(1500, topOf, 1e9), 1500);
  assert.equal(firstAt(1500, topOf, -5), 0);
});

test("Only a row that comes near or goes is told, a short scroll to and fro tells nobody, and the row the keyboard is in stays whole", () => {
  const rows = nearRows();
  const told: string[] = [];
  for (const id of ids) rows.on(id, () => told.push(id));
  rows.look(ids, topOf, { top: 0, height: 780 });
  told.length = 0;
  rows.look(ids, topOf, { top: 0, height: 780 });
  assert.deepEqual(told, [] as string[], "the same view told rows of nothing");
  rows.look(ids, topOf, { top: 78, height: 780 });
  assert.deepEqual(told, ["s20"]);
  rows.look(ids, topOf, { top: 0, height: 780 });
  assert.deepEqual(told, ["s20"], "a row just past the edge is let go at once and would come back at the next touch");
  // Far away: what was near goes, but for the one kept.
  rows.look(ids, topOf, { top: 78 * 700, height: 780 }, (id) => id === "s3");
  assert.ok(rows.is("s3") && !rows.is("s4"));
  rows.look(ids, topOf, { top: 78 * 700, height: 780 });
  assert.ok(!rows.is("s3"), "it stays whole after the keyboard left it");
  // One that left the page hears nothing more, and one drawn anew under its id keeps its own ear.
  const old = rows.on("s0", () => told.push("old"));
  rows.on("s0", () => told.push("new"));
  old();
  told.length = 0;
  rows.look(ids, topOf, { top: 0, height: 780 });
  assert.ok(told.includes("new") && !told.includes("old"));
});

test("A row out of view keeps its place, its press, its drag and its name, and how it stands for a screen reader; only its inside waits", () => {
  const cards = read("SideCards.tsx");
  const row = cards.slice(cards.indexOf("export const LineRow = "), cards.indexOf("\n});\n", cards.indexOf("export const LineRow = ")));
  // The row and its press are one part near or far, so the keyboard that brings a row near stays on it.
  assert.equal(row.split("className={cx(\"lc-sb-ln\"").length - 1, 1);
  assert.equal(row.split("lc-sb-ln-p lc-sb-stop").length - 1, 1);
  assert.match(row, /\{far \? \(\s*title\s*\) : \(\s*<span className="lc-sb-ln-t">/);
  assert.match(row, /data-lines=\{lines\} data-bare=\{bare \|\| undefined\}/, "a far row is as high as a near one");
  // How many lines it has goes by the list's own choices, never by whether it is near.
  assert.match(row, /const \{ lines, bare \} = rowLines\(look, \{ project: Boolean\(project\), asks: Boolean\(third\) \}\);/);
  const side = read("Sidebar.tsx");
  const session = side.slice(side.indexOf("const SessionRow = memo("), side.indexOf("\n});\n", side.indexOf("const SessionRow = memo(")));
  // What asks is taller, by its answers; what you rename or have a menu on is being used.
  assert.match(session, /const far = !useNear\(near, t\.id\) && !renaming && !menuOpen && !appAsk && t\.status !== "waiting";/);
  assert.match(session, /"aria-description": !far && stands === line\.text && worded \? undefined : stands,/);
  // It hears before the paint, and its list looks again as it scrolls, changes, or is made another size.
  assert.match(side, /useLayoutEffect\(\(\) => near\.on\(id, redraw\), \[near, id\]\);/);
  assert.match(side, /const look = \(\) => \{\s*lookNear\(\);/);
  assert.match(side, /rowsNow\.current = \[\.\.\.inner\.querySelectorAll<HTMLElement>\("\[data-row\]"\)\];\s*lookNear\(\);/);
  // The browser's own way of leaving out what isn't in view takes those rows from a screen reader too.
  for (const file of ["app.css", "rail.css", "surfaces.css"]) for (const m of read(file).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]*\.lc-sb-(?:ln|row|rows|inner)[^{}]*)\{([^}]*)\}/g)) assert.doesNotMatch(m[2], /content-visibility/, `${file}: ${m[1].trim()}`);
});

test("One session that goes to the top is drawn anew there, so the many it passed are left where they are in the page", () => {
  const top = [ids[900], ...ids.slice(0, 900), ...ids.slice(901)];
  assert.deepEqual([...drawnAnew(ids, top)], ["s900"]);
  // Two at once, and one of them new to the list.
  assert.deepEqual([...drawnAnew(ids, ["fresh", ids[900], ids[40], ...ids.filter((x) => x !== ids[900] && x !== ids[40])])].sort(), ["s40", "s900"]);
  // Down is React's own best way: it moves the one. So is no change, a new session alone, and one that is gone.
  assert.equal(drawnAnew(ids, [...ids.slice(1, 900), ids[0], ...ids.slice(900)]).size, 0);
  assert.equal(drawnAnew(ids, ids).size + drawnAnew(ids, ["fresh", ...ids]).size + drawnAnew(ids, ids.slice(5)).size + drawnAnew([], ids).size, 0);
  // Two that swap cost the same either way, so nothing is drawn anew for it.
  assert.equal(drawnAnew(["a", "b"], ["b", "a"]).size, 0);
  // Never a row in use: the keyboard, its menu or the name being typed would go with it.
  assert.equal(drawnAnew(ids, top, (id) => id === "s900").size, 0);
  assert.equal(drawnAnew(ids, top, (id) => id === "s3").size, 1, "a row it only passes is not touched, so the keyboard on it is safe");
  const side = read("Sidebar.tsx");
  assert.match(side, /drawnAnew\(shown\.current\.rows, ts\.map\(\(t\) => t\.id\), \(id\) => id === lastRow\.current \|\| id === renaming \|\| id === menu\?\.t\.id\)/);
  // Every flat list goes through it, and its answers still come in as news on a row that was there.
  assert.doesNotMatch(side, /\.map\(\(t\) => row\(t, (?:bucket \?\? )?place\(t\), true\)\)/);
  assert.match(side, /const wasHere = useRef\(again\);/);
});
