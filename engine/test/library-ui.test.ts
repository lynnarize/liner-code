/*
  The Library page in the app (ui/src/app/LibraryPage.tsx and the rules in library-ui.ts): what a tab, a project and the
  search leave, how the list folds, the words for an empty pick and for when a thing was made, each kind's actions, the
  sidebar's places in each face, the sealed frames and only in view, and the run ask before a start nobody trusted yet. And
  that the Wall it replaced is gone from the app and the desktop shell. The rules are run as they are; the wiring is read
  from the source. Run with `node --test engine/test/library-ui.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { LibraryItem } from "../../contracts/src/library.ts";
import { actionsOf, changeAt, changeWords, CHANGE_GRACE, csvRows, extWords, framed, freshCount, goesWords, headWords, ideasShown, MOST_FRAMES, newWords, nothingWords, pick, placesOf, plateWords, projectsWith, split, stateOf, toolsShown, wantsShot, whenWords } from "../../ui/src/app/library-ui.ts";

const app = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const item = (o: Partial<LibraryItem> & { id: string }): LibraryItem => ({ kind: "document", name: o.id, projectId: "p1", at: 0, ...o });
const names: Record<string, string> = { p1: "Shop", p2: "Reports" };
const projectName = (id: string) => names[id] ?? id;

test("A tab, a project and the search each leave only what they match, and the search reads the name, the project and the kind", () => {
  const all = [item({ id: "a", kind: "app", name: "Tide site" }), item({ id: "b", kind: "picture", name: "Logo", projectId: "p2" }), item({ id: "c", kind: "document", name: "Notes", projectId: "p2" })];
  const ids = (o: Partial<Parameters<typeof pick>[1]>) => pick(all, { tab: "all", project: null, q: "", projectName, ...o }).map((t) => t.id);
  assert.deepEqual(ids({}), ["a", "b", "c"]);
  assert.deepEqual(ids({ tab: "picture" }), ["b"]);
  assert.deepEqual(ids({ project: "p2" }), ["b", "c"]);
  assert.deepEqual(ids({ q: "tide" }), ["a"]);
  assert.deepEqual(ids({ q: "reports" }), ["b", "c"], "the search doesn't read the project's name");
  assert.deepEqual(ids({ q: "Picture" }), ["b"], "the search doesn't read the kind's word");
  assert.deepEqual(ids({ tab: "document", project: "p1" }), []);
  // The project filter lists only projects that have something, by name.
  assert.deepEqual(projectsWith(all, projectName), [{ id: "p2", name: "Reports" }, { id: "p1", name: "Shop" }]);
});

test("An empty pick says why in plain words: what the search didn't match, or which kind a project has none of yet", () => {
  assert.equal(nothingWords({ q: " x ", tab: "all" }), "Nothing matches “x”.");
  assert.equal(nothingWords({ q: "", tab: "picture", projectName: "Reports" }), "No pictures in Reports yet.");
  assert.equal(nothingWords({ q: "", tab: "app" }), "No apps yet.");
  assert.equal(nothingWords({ q: "", tab: "all", projectName: "Shop" }), "No results in Shop yet.");
});

test("Three things stand on plates and the rest are rows that fold behind Show N older, and the tools show only past three things", () => {
  const all = ["a", "b", "c", "d", "e"].map((id) => item({ id }));
  assert.deepEqual(split(all.map((t) => t.id)), { plates: ["a", "b", "c"], rows: ["d", "e"] });
  assert.equal(toolsShown(all.slice(0, 3)), false, "three things already show the tabs and the search");
  assert.equal(toolsShown(all.slice(0, 4)), true);
  // Up to four things, the three ideas show under them; more, and they go.
  assert.equal(ideasShown(all.slice(0, 4)), true);
  assert.equal(ideasShown(all), false);
  const page = app("LibraryPage.tsx");
  assert.match(page, /<ShelfRows\b/, "the rows past the plates don't fold");
  assert.match(app("shelf.tsx"), /Show \{more\} \{noun\}/);
  assert.match(app("shelf.tsx"), /noun = "older"/);
});

test("When a thing was made reads Just now, minutes, hours today, Yesterday, a weekday within the week, then a date", () => {
  const now = new Date(2026, 11, 15, 15, 0).getTime();
  const at = (d: number, h: number, m = 0, y = 2026, mo = 11) => new Date(y, mo, d, h, m).getTime();
  assert.equal(whenWords(now - 20_000, now), "Just now");
  assert.equal(whenWords(now - 12 * 60_000, now), "12 min ago");
  assert.equal(whenWords(at(15, 14), now), "1 hour ago");
  assert.equal(whenWords(at(15, 1), now), "14 hours ago");
  assert.equal(whenWords(at(14, 23), now), "Yesterday");
  assert.equal(whenWords(at(12, 9), now), "Saturday");
  assert.equal(whenWords(at(2, 9), now), "2 Dec");
  assert.equal(whenWords(at(2, 9, 0, 2025), now), "2 Dec 2025");
  assert.equal(whenWords(now + 5000, now), "Just now", "a clock a little ahead says a time to come");
  // A plate says what it is and when; the opened thing's header says where too.
  assert.equal(plateWords(item({ id: "r", at: at(15, 14) }), now), "Document · 1 hour ago");
  assert.equal(headWords(item({ id: "r", at: at(15, 14) }), "Shop", now), "Document · Shop · 1 hour ago");
});

test("Each kind offers its own actions: an app Start, or Stop and Open in browser while it runs; a file Open; a design Open in Liner Design; a page shown in a chat none", () => {
  const app0 = (state: "running" | "starting" | "stopped") => item({ id: "s", kind: "app", app: { state, port: 3000, url: "http://localhost:3000" } });
  assert.deepEqual(actionsOf(app0("stopped")), ["start"]);
  assert.deepEqual(actionsOf(app0("starting")), ["stop"]);
  assert.deepEqual(actionsOf(app0("running")), ["stop", "browser"]);
  assert.deepEqual(actionsOf(item({ id: "d", kind: "document", path: "/p/r.md" })), ["open"]);
  assert.deepEqual(actionsOf(item({ id: "i", kind: "picture", path: "/p/a.png" })), ["open"]);
  assert.deepEqual(actionsOf(item({ id: "g", kind: "design", design: { file: "/p/a.liner" } })), ["design"]);
  assert.deepEqual(actionsOf(item({ id: "h", kind: "page", path: "/p/a.html" })), ["open"]);
  assert.deepEqual(actionsOf(item({ id: "w", kind: "page", shown: true })), [], "a page shown in a chat has no file to open");
  // An app's header says its state; one that ended badly says why.
  assert.equal(headWords(app0("running"), "Shop", 0, "this Mac"), "Running on this Mac");
  assert.equal(headWords(item({ id: "s", kind: "app", app: { state: "stopped", port: 1, ended: "Port 3000 is taken" } }), "Shop"), "Stopped: Port 3000 is taken");
  assert.equal(headWords(item({ id: "s", kind: "app", app: { state: "stopped", port: 1 }, shot: 1 }), "Shop"), "Stopped. This is how it last looked.");
});

test("A thing's one state word: Changing while its session works, Running for an app that runs, New until opened", () => {
  assert.deepEqual(stateOf(item({ id: "a", fresh: true }), "changing"), { word: "Changing" });
  assert.deepEqual(stateOf(item({ id: "a", kind: "app", fresh: true, app: { state: "running", port: 1 } }), null), { word: "Running", tone: "ok" });
  assert.deepEqual(stateOf(item({ id: "a", fresh: true }), null), { word: "New" });
  assert.equal(stateOf(item({ id: "a" }), null), null);
  // Changing holds a few seconds before the turn starts, then while the session works, then ends.
  const c = { threadId: "t", at: 1000 };
  assert.equal(changeAt(c, { status: "idle" }, 1000 + CHANGE_GRACE - 1), "changing");
  assert.equal(changeAt(c, { status: "running" }, 1000 + CHANGE_GRACE * 10), "changing");
  assert.equal(changeAt(c, { status: "idle", agentsAtWork: 1 }, 1000 + CHANGE_GRACE * 10), "changing");
  assert.equal(changeAt(c, { status: "idle" }, 1000 + CHANGE_GRACE), null);
  assert.equal(changeAt(undefined, { status: "running" }), null);
  // A session that stops to ask you can't go on by itself, so the thing says Needs you for as long as it waits, never Changing.
  assert.equal(changeAt(c, { status: "waiting" }, 1001), "needs");
  assert.equal(changeAt(c, { status: "waiting" }, 1000 + CHANGE_GRACE * 10), "needs");
  assert.equal(changeAt(c, { status: "error" }, 1000 + CHANGE_GRACE), "needs");
  assert.equal(changeAt(c, { status: "waiting", held: "review" }, 1000 + CHANGE_GRACE * 10), null, "a change held for your review is made");
  assert.deepEqual(stateOf(item({ id: "a", fresh: true }), "needs"), { word: "Needs you", tone: "warn" });
  assert.equal(changeWords("needs", { status: "waiting" }), "It needs your answer before it can go on.");
  assert.equal(changeWords("needs", { status: "error" }), "It stopped before this was done.");
  // A change goes to the session that made it, else a new one in the thing's project.
  assert.equal(goesWords(item({ id: "a", from: { threadId: "t", title: "Shop site" } }), "Shop"), "Goes to the session that made it: Shop site");
  assert.equal(goesWords(item({ id: "a" }), "Shop"), "Starts a new session in Shop");
  // The engine sends a change past an archived session to a new one, so the line must not name the archived one.
  assert.equal(goesWords(item({ id: "a", from: { threadId: "t", title: "Shop site", archived: true } }), "Shop"), "Starts a new session in Shop");
  // The sidebar's quiet count.
  assert.equal(freshCount([item({ id: "a", fresh: true }), item({ id: "b" }), item({ id: "c", fresh: true })]), 2);
  assert.equal(newWords(2), "2 new");
  assert.equal(newWords(0), "");
});

test("The Library is a place in Code and Liner Security, and Liner Design keeps its own Library row with no second one", () => {
  assert.deepEqual(placesOf("code", false), ["library", "addons"]);
  assert.deepEqual(placesOf("code", true), ["library", "addons", "routines"]);
  assert.deepEqual(placesOf("security", true), ["library"]);
  assert.deepEqual(placesOf("design", false), ["designs", "addons"]);
  assert.ok(!placesOf("design", true).includes("library"), "Liner Design draws a second Library row");
  // ⌘⇧O opens the Library from any face, and pressing it again goes back; the desktop menu names it.
  const keymap = app("keymap.ts");
  assert.match(keymap, /id: "library", label: "Library: what your agents made, and back"[^\n]*keys: \["mod\+shift\+o"\]/);
  assert.match(readFileSync(new URL("../../desktop/src/main.ts", import.meta.url), "utf8"), /item\("Library", "library", "mod\+shift\+o"\)/);
  assert.match(app("App.tsx"), /\{ id: "library", label: "Library"/, "⌘K has no Library");
  // An old saved "wall" view opens Home; an old key binding to the Wall moves to the Library.
  assert.match(app("App.tsx"), /if \(old\.kind === "wall"\) return \{ kind: "home" \};/);
  assert.match(keymap, /\/\^-\?wall\$\/\.test\(b\.command\) \? \{ \.\.\.b, command: b\.command\.replace\("wall", "library"\) \}/);
});

test("A page's preview is a sealed frame, 1280 wide and scaled, that takes no pointer or keyboard on the list, and only plates in view hold one", () => {
  const page = app("LibraryPage.tsx");
  const frame = page.slice(page.indexOf("function SealedPage("), page.indexOf("\n}\n", page.indexOf("function SealedPage(")));
  assert.match(frame, /documentOf\(id, html, theme\(\)\)/, "the page's html is not sealed by documentOf");
  assert.match(frame, /<iframe [^\n]*sandbox="allow-scripts"/);
  assert.doesNotMatch(frame, /allow-same-origin/);
  assert.match(frame, /tabIndex=\{live \? undefined : -1\}/);
  assert.match(frame, /width: 1280,[^\n]*zoom,[^\n]*pointerEvents: live \? undefined : "none"/);
  // Only the first few plates in view hold a frame, and a row never does: it draws a still page.
  const order = ["a", "b", "c", "d", "e", "f", "g", "h"];
  assert.deepEqual([...framed(order, new Set(["b", "d"]))], ["b", "d"]);
  assert.equal(framed(order, new Set(order)).size, MOST_FRAMES);
  assert.match(page, /const frames = framed\(\s*plates\.filter\(\(t\) => t\.kind === "page"\)\.map\(\(t\) => t\.id\),\s*inView,\s*\);/);
  const thumb = page.slice(page.indexOf("function ThumbArt("), page.indexOf("\n}\n", page.indexOf("function ThumbArt(")));
  assert.doesNotMatch(thumb, /SealedPage|iframe/, "a row holds a frame");
  // What is in view is watched against the window: an observer kept on the list's scroller saw nothing once you came back from a thing.
  const seen = page.slice(page.indexOf("function useInView("), page.indexOf("return { inView, watch };"));
  assert.match(seen, /new IntersectionObserver\([\s\S]*\{ rootMargin: "120px 0px" \}/);
  assert.doesNotMatch(seen, /root:/, "the observer watches a scroller that is drawn anew on the way back");
});

test("An app's picture is taken once while it runs at an address that is its own, and a document's preview reads its words", () => {
  // `own`: the engine's word that the port is the app's own (contracts/src/library.ts), not a program that took it first.
  const run = item({ id: "s", kind: "app", app: { state: "running", port: 1, url: "http://localhost:1", own: true } as LibraryItem["app"] });
  assert.equal(wantsShot(run, new Set()), true);
  assert.equal(wantsShot(item({ id: "s", kind: "app", app: { state: "running", port: 1, url: "http://localhost:1" } }), new Set()), false, "an app whose port may be another program's is pictured");
  assert.equal(wantsShot(run, new Set(["s"])), false, "a second picture is taken in one run");
  assert.equal(wantsShot(item({ id: "s", kind: "app", app: { state: "running", port: 1 } }), new Set()), false);
  assert.equal(wantsShot(item({ id: "s", kind: "app", app: { state: "stopped", port: 1, url: "http://localhost:1" } }), new Set()), false);
  assert.deepEqual(csvRows('name,"a, b",c\n\n1,2,3', 8, 2), [["name", "a, b"], ["1", "2"]]);
  assert.equal(extWords("pdf"), "PDF");
  assert.equal(extWords("zip"), "ZIP file");
});

test("Starting an app nobody has trusted yet shows the Browser's run ask first, and a yes starts it with that ask's key", () => {
  const page = app("LibraryPage.tsx");
  assert.match(page, /const s = await rpc\("library\.start", \{ id: t\.id, \.\.\.\(allow \? \{ allow \} : \{\}\) \}\);\s*setAsked\(s\.ask \?\? null\);/);
  assert.match(page, /<RunAsk asked=\{\{ name: t\.name, ask: asked \}\} onYes=\{\(\) => start\(asked\.key\)\} onNo=\{\(\) => setAsked\(null\)\} \/>/);
  assert.match(app("Browser.tsx"), /export function RunAsk\(/);
});

test("Opening a thing marks it seen, its box sends with Enter but never mid-composition, and Escape goes back unless Settings or a field has it", () => {
  const page = app("LibraryPage.tsx");
  assert.match(page, /if \(t\.fresh\) void rpc\("library\.seen", \{ id: t\.id \}\)/);
  assert.match(page, /\}, \[t\.id, t\.at, t\.fresh\]\);/, "a change to the thing doesn't mark it seen again");
  // SendBox is the message box's own: Enter sends, Shift+Enter is a new line, and an IME's Enter never sends.
  assert.match(page, /<SendBox className="lc-lib-box"[^\n]*placeholder="Say what to change"/);
  assert.match(page, /rpc\("library\.change"/);
  assert.match(page, /e\.key !== "Escape" \|\| e\.defaultPrevented \|\| e\.isComposing \|\| settingsOver\(e\.target, document\)/);
  // The ideas open Home with their words in the box, not sent.
  assert.match(app("App.tsx"), /onAsk=\{\(text\) => go\(\{ kind: "home", prompt: \{ text, at: Date\.now\(\) \} \}\)\}/);
});

test("Nothing of the Wall is left in the app or the desktop shell but the two lines that move an old view and an old key", () => {
  const walk = (dir: URL): string[] => readdirSync(dir).flatMap((n) => (statSync(new URL(n, dir)).isDirectory() ? walk(new URL(`${n}/`, dir)) : [fileURLToPath(new URL(n, dir))]));
  const files = [...walk(new URL("../../ui/src/app/", import.meta.url)), ...walk(new URL("../../desktop/src/", import.meta.url))].filter((f) => /\.(tsx?|css)$/.test(f));
  const left: string[] = [];
  for (const f of files) {
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (!/\b[Ww]all\b|\b[Ww]all[A-Z]|lc-wall|lc-wt-|wall-board/.test(line.replace(/[Ww]allpaper/g, ""))) return;
      if (/OLD_KINDS = \[[^\]]*"wall"|old\.kind === "wall"|\^-\?wall\$/.test(line)) return;
      left.push(`${f.slice(f.indexOf("/src/") + 5)}:${i + 1}`);
    });
  }
  assert.deepEqual(left, [], "the Wall is still named");
  for (const gone of ["Wall.tsx", "wall.css", "wall-board.ts"]) assert.throws(() => statSync(new URL(`../../ui/src/app/${gone}`, import.meta.url)), `${gone} is still there`);
});

test("Where the Sessions heading isn't drawn, a quiet row under the top row says how many need you and opens the first, and never beside the pill", () => {
  const side = app("Sidebar.tsx");
  // The heading shows in Code's own list only: not under Liner Design's or Liner Security's body, nor in a put-away place.
  assert.match(side, /const headingShown = !faceBody && !away;/);
  assert.match(side, /const needsRow = waits > 0 && !headingShown && \(/, "the row shows beside the pill, or with nothing waiting");
  assert.match(side, /\{waits > 0 && headingShown && \(\s*<button type="button" className="lc-sb-needs l-focus"/, "the pill shows where the heading isn't");
  const row = side.slice(side.indexOf("const needsRow = "), side.indexOf("const topRow = ("));
  assert.match(row, /className="lc-sb-place lc-sb-needrow l-focus" aria-label=\{`\$\{needsWords\}: open the first`\}[^\n]*onClick=\{firstNeeds\}>\s*<StateMark state="needs" size=\{14\} \/>\s*<span>\{needsWords\}<\/span>/);
  assert.match(side, /const needsWords = `\$\{waits\} \$\{waits === 1 \? "needs" : "need"\} you`;/);
  // Drawn under the top row in every face: over Liner Design's and Liner Security's bodies, and over Code's list.
  assert.equal((side.match(/\n\s*\{needsRow\}\n/g) ?? []).length, 2, "the row isn't under the top row in both branches");
  // The mark is a span, and the places' first span takes the row's room: the row keeps its mark at its size, the words after it.
  const css = readFileSync(new URL("../../ui/src/app/app.css", import.meta.url), "utf8");
  assert.match(css, /\n\.lc-sb-needrow > span\.lc-mk \{\s*flex: none;\s*\}/, "the needs mark is stretched across the row");
  // Opening a session from another face goes to Code, as the Wall's row did.
  assert.match(app("App.tsx"), /if \(t && getFace\(\) !== "code"\) setFace\("code"\);/);
});

test("Nothing listens for a window event to open the Library that nothing sends", () => {
  assert.doesNotMatch(app("App.tsx"), /"lc:library"/);
});

test("Escape in the run ask puts the ask away and leaves the focus on Start, and doesn't leave the thing", () => {
  const page = app("LibraryPage.tsx");
  const key = page.slice(page.indexOf("const onKey = (e: KeyboardEvent) => {"), page.indexOf("onBack();", page.indexOf("const onKey = (e: KeyboardEvent) => {")));
  const ask = key.indexOf('if (at?.closest(".lc-lib-ask")) {');
  assert.ok(ask > 0, "Escape in the ask goes back to the list");
  assert.match(key.slice(ask), /^if \(at\?\.closest\("\.lc-lib-ask"\)\) \{\s*e\.preventDefault\(\);\s*setAsked\(null\);\s*requestAnimationFrame\(\(\) => document\.querySelector<HTMLElement>\('\.lc-lib-act\[data-act="start"\]'\)\?\.focus\(\)\);\s*return;\s*\}/);
  assert.match(page, /className="lc-btn lc-lib-act" data-act=\{a\}/);
});
