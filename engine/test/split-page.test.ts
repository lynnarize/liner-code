/*
  The page split in two, one session beside the other or below it: what stands in each half (beside.ts), the edge between them, and
  that App.tsx, the sidebar and ⌘D all come through that one file. Run with `node --test engine/test/split-page.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { closeHalf, HALF_LEAST, halfPicks, intoView, keptSplit, partIn, partOf, putBeside, splitPage, type SplitPage } from "../../ui/src/app/beside.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const at = (more: Partial<SplitPage> = {}): SplitPage => ({ kind: "session", id: "L", ...more });

test("Splitting a session alone on the page opens a second half that asks what goes there, beside it or below it", () => {
  assert.deepEqual(splitPage(at(), "L", "right", 0), { page: { kind: "session", id: "L", other: "pick" }, focus: 1 });
  assert.deepEqual(splitPage(at(), "L", "down", 0), { page: { kind: "session", id: "L", other: "pick", way: "down" }, focus: 1 });
  // From Home or any other page the session opens with the question beside it.
  assert.deepEqual(splitPage(null, "X", "down", 0), { page: { kind: "session", id: "X", other: "pick", way: "down" }, focus: 1 });
});

test("In a split, the other way turns it: both sessions stay where they are, and so do your keys", () => {
  assert.deepEqual(splitPage(at({ beside: "R" }), "R", "down", 1), { page: { kind: "session", id: "L", beside: "R", way: "down" }, focus: 1 });
  assert.deepEqual(splitPage(at({ beside: "R", way: "down" }), "L", "right", 0), { page: { kind: "session", id: "L", beside: "R" }, focus: 0 });
  assert.deepEqual(splitPage(at({ other: "new" }), "L", "down", 0).page, { kind: "session", id: "L", other: "new", way: "down" }, "a new session being written goes on");
  // The edge you moved is that way's: turned, the halves are the same again; asked for the same way, it stays.
  assert.equal(splitPage(at({ beside: "R", part: 0.3 }), "L", "down", 0).page.part, undefined);
  assert.equal(splitPage(at({ beside: "R", part: 0.3 }), "L", "right", 0).page.part, 0.3);
});

test("Splitting a session from the list puts it in the half you aren't in, and fills the half that asked", () => {
  assert.deepEqual(splitPage(at(), "X", "down", 0), { page: { kind: "session", id: "L", beside: "X", way: "down" }, focus: 1 });
  assert.deepEqual(splitPage(at({ beside: "R" }), "X", "right", 1), { page: { kind: "session", id: "X", beside: "R" }, focus: 0 });
  // The keys may still be in the half that only asks: there is one session, so it keeps its place.
  assert.deepEqual(splitPage(at({ other: "pick" }), "X", "right", 1), { page: { kind: "session", id: "L", beside: "X" }, focus: 1 });
});

test("Open beside keeps the way the page is split and the edge you moved", () => {
  assert.deepEqual(putBeside(at({ beside: "R", way: "down", part: 0.4 }), "X", 0), { page: { kind: "session", id: "L", beside: "X", way: "down", part: 0.4 }, focus: 1 });
  assert.equal(putBeside(at(), "L", 0), null);
});

test("Closing a half leaves the other alone on the page, and never an empty page", () => {
  assert.deepEqual(closeHalf(at({ beside: "R", way: "down", part: 0.4 }), 0), { kind: "session", id: "R" });
  assert.deepEqual(closeHalf(at({ beside: "R" }), 1), { kind: "session", id: "L" });
  assert.deepEqual(closeHalf(at({ other: "pick", way: "down" }), 0), { kind: "session", id: "L" });
});

test("A split is kept with the page: read back whole, a page from before there was a down opens as it was, and a broken word is left out", () => {
  const down = at({ beside: "R", way: "down", part: 0.4 });
  assert.deepEqual(keptSplit(JSON.parse(JSON.stringify(down))), down);
  assert.deepEqual(keptSplit(at({ beside: "R" })), at({ beside: "R" }));
  assert.deepEqual(keptSplit({ kind: "session", id: "L", way: "up", other: "game", part: "x", beside: 4 } as never), at());
  assert.deepEqual(keptSplit(at({ beside: "L", part: 0.4 })), at(), "a session beside itself");
  assert.equal(keptSplit(at({ beside: "R", part: 7 })).part, 0.8);
  assert.equal(partOf(0.01), 0.2);
  assert.match(read("App.tsx"), /if \(v\.kind === "session"\) return keptSplit\(v\);/);
});

test("What goes here offers the four sessions you were last in, never the one beside it, one put away or one of Liner Security's", () => {
  const t = (id: string, updatedAt: number, more = {}) => ({ id, updatedAt, ...more });
  const all = [t("a", 1), t("open", 99), t("b", 5), t("c", 4), t("old", 98, { archived: true }), t("scan", 97, { security: { kind: "scan" } }), t("side", 96, { sideOf: "a" }), t("d", 3), t("e", 2)];
  assert.deepEqual(halfPicks(all, "open").map((x) => x.id), ["b", "c", "d", "e"]);
  const half = read("Halves.tsx");
  assert.ok(half.indexOf('title="New session"') < half.indexOf("picks.map("), "a new session comes first");
});

test("Every way to split comes through split.ts, the keys, the panel and F6 follow the half you are in, and both rows are lit", () => {
  const app = read("App.tsx");
  const side = read("Sidebar.tsx");
  assert.match(side, /title="Split right"[^\n]*splitSession\(t\.id, "right"\)/);
  assert.match(side, /title="Split down"[^\n]*splitSession\(t\.id, "down"\)/);
  assert.match(app, /window\.addEventListener\(SPLIT_EVENT, on\)/);
  assert.match(app, /is\(e, "split"\) && getFace\(\) === "code"/);
  assert.match(read("keymap.ts"), /id: "split", [^\n]*keys: \["mod\+d"\]/);
  assert.match(app, /splits keys=\{sideFocus === 0\} onCloseSide=\{closeAt\[0\]\}/);
  assert.match(app, /splits keys=\{sideFocus === 1\} onCloseSide=\{closeAt\[1\]\}/);
  assert.match(side, /current=\{t\.id === current \|\| t\.id === beside\}/);
  // The edge is the last child, so the second half still comes right after the first: the window's buttons stand over the first one's row alone.
  assert.match(read("Halves.tsx"), /children\[1\]\}<\/div>\s*<Edge /);
});

test("Each half keeps 440 wide beside the other and 320 high over it at every window size: the drag, the arrow keys and a kept share are held to that, and the page scrolls where both don't fit", () => {
  // Down to what each needs, and no further.
  assert.equal(partIn(0.2, 1200, "right"), 440 / 1200);
  assert.equal(partIn(0.9, 1200, "right"), 1 - 440 / 1200);
  assert.equal(partIn(0.5, 1200, "right"), 0.5);
  assert.equal(partIn(0.2, 800, "down"), 0.4);
  // A big window still never gives a half less than a fifth.
  assert.equal(partIn(0.05, 4000, "right"), 0.2);
  // No room for both: the edge has nowhere to go.
  assert.equal(partIn(0.2, 700, "right"), 0.5);
  assert.equal(partIn(0.8, 0, "down"), 0.5);
  const css = read("halves.css");
  assert.match(css, new RegExp(`data-way="right"\\] \\{\\s*grid-template: minmax\\(0, 1fr\\) / minmax\\(${HALF_LEAST.right}px, [^;]* minmax\\(${HALF_LEAST.right}px, [^;]*;\\s*overflow: auto hidden;`));
  assert.match(css, new RegExp(`data-way="down"\\] \\{\\s*grid-template: minmax\\(${HALF_LEAST.down}px, [^;]* minmax\\(${HALF_LEAST.down}px, [^;]*;\\s*overflow: hidden auto;`));
  assert.doesNotMatch(css, /@media \(max-(width|height)/, "a half's least depends on the window's size again");
  const half = read("Halves.tsx");
  assert.match(half, /partIn\(d\.at \+ \(along\(e\) - d\.from\) \/ d\.room, d\.room, way\)/, "the drag isn't held to it");
  assert.match(half, /onPart\(partIn\(drawn\(\) \+ by \* 0\.05, room\(\), way\)\)/, "the arrow keys aren't held to it");
});

test("In a window too small for both, the half given the keys comes into view, at once with Reduce motion, never under a turning wheel or a press", () => {
  // Already in view: nothing moves. Past the end or before the start: only as far as shows it. Bigger than the view: from its start.
  assert.equal(intoView(300, 740, 300, 876), 0);
  assert.equal(intoView(748, 1188, 300, 876), 312);
  assert.equal(intoView(-12, 428, 300, 876), -312);
  assert.equal(intoView(620, 1240, 300, 876), 320);
  const half = read("Halves.tsx");
  assert.match(half, /behavior: prefersReducedMotion\(\) \? "auto" : "smooth"/);
  assert.match(half, /if \(!page \|\| !half \|\| performance\.now\(\) - wheel\.current < SCROLLING_MS\) return;/);
  assert.match(half, /if \(byKeys\(\)\) show\(/);
  const app = read("App.tsx");
  // A split, Open beside and a pick in the empty half each ask for it.
  assert.equal(app.match(/bring\.current = true/g)?.length, 3);
});

test("Splitting keeps a name being typed, as leaving its field does, and does nothing on a session that is put away", () => {
  const app = read("App.tsx");
  assert.match(app, /if \(el instanceof HTMLInputElement && paper\.current\?\.contains\(el\)\) el\.blur\(\);/);
  const split = app.slice(app.indexOf("const splitOn = "), app.indexOf("const splitRef"));
  assert.match(split, /if \(t\.archived\) return;/);
  assert.ok(split.indexOf("keepTyped();") > 0 && split.indexOf("keepTyped();") < split.indexOf("setView("), "the page is drawn anew before the name is kept");
  assert.match(app, /const closeSide = \(side: number\) => \(keepTyped\(\),/);
  assert.match(app.slice(app.indexOf("const openBeside = "), app.indexOf("const splitOn = ")), /keepTyped\(\);/);
});

test("⌘K folds or opens the session's list only where one is on the page: not in Liner Design, nor for a session on another computer that has nothing to list", () => {
  assert.match(read("App.tsx"), /\.\.\.\(face === "code" && view\.kind === "session" \? \[\{ id: "surface-session",/);
  assert.match(read("Session.tsx"), /onFoldList\(\(\) => \(!keysOn\.current \|\| bare \? false : /);
});

test("The rows of What goes here have room for their focus ring inside the list that scrolls", () => {
  assert.match(read("halves.css"), /\.lc-half-pick \{[^}]*width: min\(308px, [^}]*padding: 4px 4px 40px;/);
});

test("⌘K's Open beside lists the sessions to pick from, whatever you typed to find it", () => {
  assert.match(read("Search.tsx"), /if \(!item\.keepOpen\) onOpenChange\(false\);\s*\/\/[^\n]*\n\s*else setQuery\(""\);/);
  assert.match(read("App.tsx"), /id: "beside", label: "Open beside"[^\n]*keepOpen: true/);
});
