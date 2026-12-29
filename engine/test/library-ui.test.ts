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
import type { LibraryContent, LibraryItem } from "../../contracts/src/library.ts";
import { actionsOf, bringsAll, changeAt, changeWords, CHANGE_GRACE, csvRows, extWords, framed, freshCount, goesWords, headWords, ideasShown, MOST_FRAMES, newWords, nothingWords, partTabs, pick, plateWords, projectsWith, rowSub, split, stageSays, stateOf, toolsShown, wantsShot, whenWords } from "../../ui/src/app/library-ui.ts";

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
  assert.deepEqual(pick([item({ id: "d", botId: "b1" }), item({ id: "e" })], { tab: "all", project: null, q: "pilot", projectName, botName: (id) => (id === "b1" ? "Pilot" : undefined) }).map((t) => t.id), ["d"], "the search doesn't read the bot that made it");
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
  // A plate says what it is, or the bot that made it, then where and when; a row says both, its project at its end.
  assert.equal(plateWords(item({ id: "r", at: at(15, 14) }), "Shop", undefined, now), "Document · Shop · 1 hour ago");
  assert.equal(plateWords(item({ id: "r", at: at(15, 14) }), "Shop", "Pilot", now), "Pilot · Shop · 1 hour ago");
  assert.equal(rowSub(item({ id: "r", at: at(15, 14) }), "Pilot", now), "Pilot · Document · 1 hour ago");
  assert.equal(rowSub(item({ id: "r", at: at(15, 14) }), undefined, now), "Document · 1 hour ago");
  assert.equal(headWords(item({ id: "r", at: at(15, 14) }), "Shop", now, "this Mac", "Pilot"), "Document by Pilot · Shop · 1 hour ago");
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

test("The Library is in the rail beside every list, on its key and in ⌘K, and Liner Design's own is reached from its list", () => {
  // Which places each face's top row had is gone with that row (the rail, 2026-12-22): one icon at the rail's foot serves them all.
  assert.match(app("Rail.tsx"), /icon\(\{ key: "library", name: libraryNew \? `Library, \$\{newWords\(libraryNew\)\}` : "Library"[^\n]*onClick: p\.onLibrary \}\)/);
  assert.match(app("design/Drawer.tsx"), /openLibrary\("list"\)/);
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

// How many need you is said once, by the amber dot on the rail's Inbox, whichever list is open (the rail, 2026-12-22): rail.test.ts.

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

test("A picture or a page too big to show says so where it would stand, with Open beside it", () => {
  const why = "That file is over 10 MB, too big to show.";
  assert.equal(stageSays("picture", undefined, why), why);
  assert.equal(stageSays("page", undefined, "That page is over 2 MB, too big to show."), "That page is over 2 MB, too big to show.");
  assert.equal(stageSays("document", undefined, "That file isn't there any more."), "That file isn't there any more.");
  assert.equal(stageSays("picture", undefined, undefined), undefined, "nothing is said while it is read");
  const c: LibraryContent = { kind: "data", mime: "image/png", data: "" };
  assert.equal(stageSays("picture", c, why), undefined, "the version before it still shows");
  assert.equal(stageSays("app", undefined, why), undefined, "an app has its own drawing");
  const page = app("LibraryPage.tsx");
  assert.match(page, /\(e: unknown\) => live && setBad\(\{ key, why: e instanceof Error \? e\.message : String\(e\) \}\)/, "the engine's words are thrown away");
  assert.match(page, /const says = stageSays\(t\.kind, c, why\);[\s\S]{0,120}if \(says\)[\s\S]{0,120}<p>\{says\}<\/p>\s*\{actionsOf\(t\)\.includes\("open"\) && \([\s\S]{0,140}onClick=\{\(\) => act\("open"\)\}/);
});

test("The Library holds what agents made and the add-ons, each with how many, and every old way to Add-ons opens that half", () => {
  assert.deepEqual(partTabs(12, 3).map((t) => t.label), ["Made by agents 12", "Add-ons 3"]);
  assert.deepEqual(partTabs(0, 0).map((t) => t.label), ["Made by agents", "Add-ons"]);
  const page = app("LibraryPage.tsx");
  assert.match(page, /if \(part === "addons" \|\| addon\) return <AddonsPage /);
  assert.match(page, /<MyAddons q=\{q\} onOpen=\{setAddon\} onMore=\{\(\) => tabsRow\.onPick\("addons"\)\} \/>/);
  const shell = app("App.tsx");
  assert.match(shell, /\{ id: "addons", label: "Add-ons"[^\n]*onSelect: showAddons \}/, "⌘K's Add-ons leads elsewhere");
  assert.match(shell, /onAddons: showAddons,/, "your menu's Add-ons leads elsewhere");
  // A place kept from when Add-ons was a page of its own.
  assert.match(shell, /if \(old\.kind === "addons"\) return \{ kind: "library", part: "addons" \};/);
  assert.doesNotMatch(shell, /go\(\{ kind: "addons"/);
});

test("A page that needs a script or a style from another file or address is known from one that has it all in it", () => {
  const three = '<script type="importmap">{"imports":{"three":"https://unpkg.com/three/build/three.module.js"}}</script>';
  const needs = ['<script src="game.js"></script>', '<script defer src=https://unpkg.com/three></script>', '<link rel="stylesheet" href="style.css">', '<link href="main.js" rel=modulepreload>', `${three}<script type="module">\nimport * as THREE from "three";\n</script>`, '<script type="module">import{a}from"./a.js"</script>', "<script>import('./a.js')</script>", '<style>@import "a.css";</style>', '<script>const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/three";</script>'];
  for (const html of needs) assert.equal(bringsAll(html), false, html);
  const whole = ["<p>Hello</p>", "<script>const important = 1; draw(important)</script>", '<!-- <script src="old.js"></script> --><b>1</b>', '<script src="data:text/javascript,1"></script>', '<link rel="icon" href="a.png">', "<p>import x from 'y'</p>"];
  for (const html of whole) assert.equal(bringsAll(html), true, html);
});

test("A page in a file and a design drawn by script are still pictures in the Library, and a page that must show its frame there stands still", () => {
  const page = app("LibraryPage.tsx");
  const part = (name: string) => page.slice(page.indexOf(`function ${name}(`), page.indexOf("\n}\n", page.indexOf(`function ${name}(`)));
  assert.match(part("PlateArt"), /const still = useStill\(t, stillOf\(t\), live\);/);
  assert.match(part("PlateArt"), /\{src \? <img [^\n]*: t\.kind === "page" \? frame/, "a plate's frame comes before its picture");
  assert.match(part("ThumbArt"), /useStill\(t, stillOf\(t\), live\)/);
  assert.match(part("SealedPage"), /data-pace=\{live \? undefined : "still"\}/, "a page moves on its plate");
  assert.match(app("library-design.tsx"), /useStill\(item, page\.runs \? /);
  // One picture at a time, and only for a place still in view when its turn comes.
  assert.match(app("library-still.ts"), /last\.then\(\(\) => \(wanted\(\) \? f\(\) : undefined\)\)/);
});
