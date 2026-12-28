/*
  The left side of the window and opening a session (2026-12-23): a session just made opens at once, the lists hide and show as one
  piece, and what changes in a list moves to its new place. The app's own engine.ts is bundled and run against an engine whose answers
  and events come in the order the test gives them; list-move.ts is run on stand-ins for the few elements it reads; what only a page
  can show is held by its stylesheet and source.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { build } from "esbuild";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const src = (f: string) => readFileSync(at(`../../ui/src/app/${f}`), "utf8");
const bare = (f: string) => src(f).replace(/\/\*[\s\S]*?\*\//g, "");
/** Every rule whose selector is exactly this, its declarations as one text. */
const rules = (css: string, sel: string) => [...css.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim()).includes(sel) || m[1].trim() === sel).map((m) => m[2]);
const value = (block: string | undefined, prop: string) => new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+);`).exec(block ?? "")?.[1].replace(/\s+/g, " ").trim();
// By its address: the engine's own check has no page's types, which this file's are.
const { listsMove } = (await import(new URL("../../ui/src/app/list-move.ts", import.meta.url).href)) as { listsMove: (shell: unknown) => void };
const app = src("App.tsx");
const side = src("Sidebar.tsx");

/* ---------- A session just made ---------- */

type Thread = { id: string; projectId: string; status: string; title?: string; bot?: string; sideOf?: string };
type State = { threads: Thread[]; sides: Thread[]; chats: Thread[] };
let code: Promise<string> | undefined;
const bundled = () => (code ??= build({ entryPoints: [at("../../ui/src/app/engine.ts")], bundle: true, format: "iife", globalName: "app", write: false, platform: "browser", define: { "import.meta.env.DEV": "false", "process.env.NODE_ENV": '"production"' } }).then((r) => r.outputFiles[0].text));

/** The app's engine.ts in a world of its own. `answers`: what each call answers; `push` sends an event down the stream. */
async function page(answers: Record<string, unknown>) {
  const enc = new TextEncoder();
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  const push = (e: unknown) => stream!.enqueue(enc.encode(`${JSON.stringify(e)}\n`));
  const hello = { type: "hello", snapshot: { version: "1", home: "/", projects: [], threads: [{ id: "old", projectId: "p", status: "done" }], agents: [], providers: [], settings: {}, keys: [] } };
  const world: Record<string, unknown> = {
    location: { search: "", origin: "http://x" }, __LINER__: { base: "http://x", token: "t" }, console, clearTimeout, setInterval: () => 0,
    setTimeout: (f: () => void, ms: number) => { const t = setTimeout(f, ms); t.unref?.(); return t; },
    requestAnimationFrame: (f: () => void) => setTimeout(f, 0), cancelAnimationFrame: clearTimeout, URLSearchParams, AbortController, TextDecoderStream, CustomEvent: class {}, dispatchEvent: () => true, navigator: {},
    localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} },
    fetch: async (url: string, o: { body?: string }) => {
      if (url.endsWith("/events")) return { ok: true, status: 200, body: new ReadableStream<Uint8Array>({ start: (c) => ((stream = c), push(hello)) }) };
      const { method } = JSON.parse(o.body!) as { method: string };
      return { ok: true, status: 200, json: async () => ({ ok: true, result: answers[method] ?? [] }) };
    },
  };
  world.window = world.self = world.globalThis = world.parent = world.top = world;
  world.frameElement = null;
  vm.runInNewContext(`${await bundled()}\nthis.app = app;`, world);
  const engine = world.app as { rpc: (m: string, p: unknown) => Promise<unknown>; startEngine: () => void; getState: () => State };
  engine.startEngine();
  await new Promise((r) => setTimeout(r, 60));
  return { engine, push, settle: () => new Promise((r) => setTimeout(r, 40)) };
}
const made = (id: string, o: Partial<Thread> = {}): Thread => ({ id, projectId: "p", status: "idle", ...o });

test("A session is in the window from the moment the call that made it answers, before the engine's own word of it", async () => {
  const { engine } = await page({ "thread.create": made("new"), "environments.start": made("far"), "compare.start": [made("a"), made("b")], "security.scan.start": { scan: {}, thread: made("scan") }, "thread.side": made("beside", { sideOf: "old" }) });
  assert.equal(engine.getState().threads.length, 1);
  await engine.rpc("thread.create", { projectId: "p" });
  assert.ok(engine.getState().threads.some((t) => t.id === "new"), "Home opened a session the window didn't know, and went back to Home");
  for (const m of ["environments.start", "compare.start", "security.scan.start", "thread.side"]) await engine.rpc(m, {});
  assert.deepEqual(Array.from(engine.getState().threads, (t) => t.id), ["old", "new", "far", "a", "b", "scan"]);
  // A side chat goes where side chats are, not among the sessions.
  assert.deepEqual(Array.from(engine.getState().sides, (t) => t.id), ["beside"]);
});

test("An answer never writes over what the stream said since, nor brings back a session deleted while it was on its way", async () => {
  const { engine, push, settle } = await page({ "thread.create": made("new", { title: "as it was made" }) });
  push({ type: "thread", thread: made("new", { title: "named since", status: "running" }) });
  await settle();
  await engine.rpc("thread.create", {});
  assert.deepEqual({ ...engine.getState().threads.find((t) => t.id === "new") }, made("new", { title: "named since", status: "running" }));
  push({ type: "thread.removed", id: "new" });
  await settle();
  await engine.rpc("thread.create", {});
  assert.equal(engine.getState().threads.some((t) => t.id === "new"), false);
});

test("Only a session that was here can have gone: one opened before the window knows it keeps its place, with an end if it never comes", () => {
  const effect = app.slice(app.indexOf("const wasHere = useRef("), app.indexOf("A session put away (archived, deleted)"));
  assert.match(effect, /if \(current\) return void \(wasHere\.current = view\.id\);/);
  assert.match(effect, /if \(wasHere\.current === view\.id\) return handBack\(\);\s*const t = window\.setTimeout\(handBack, COMING_MS\);\s*return \(\) => clearTimeout\(t\);/);
  // Its place is empty meanwhile, and never Home, whose branch is the last.
  assert.match(app, /\) : view\.kind === "session" \? \(\s*\/\/[^\n]*\n\s*null\s*\) : view\.kind === "bot" \? \(/);
});

/* ---------- The lists hide and show ---------- */

test("Everything that moves as the lists hide or show takes one time, one curve and no wait, so no part gets there before another", () => {
  const css = bare("app.css");
  const rail = bare("rail.css");
  const moves: [string, string, string[]][] = [
    [css, ".lc-app", ["grid-template-columns"]],
    [css, "html body .lc-app :is(.lc-top, .ld-bar)", ["padding-left"]],
    [rail, ".lc-wb", ["width"]],
    // How far in what is on the sheet starts: the sheet, each half of a page split in two, a bot's settings and the frame of a server's page.
    [css, ".lc-paper", ["padding-left"]],
    [bare("halves.css"), ".lc-app .lc-beside:first-child", ["padding-left"]],
    [bare("bots/settings/page.css"), ".lc-bsp", ["left"]],
    [bare("bots/settings/page.css"), ".lc-bsp-bar", ["padding-left"]],
    [bare("bots/settings/page.css"), ".lc-bsp-scroll", ["padding-left"]],
    [bare("bots/server-page.css"), ".lc-srvp-f", ["left", "width"]],
  ];
  for (const [sheet, sel, props] of moves) {
    const said = rules(sheet, sel).map((b) => value(b, "transition")).find((x) => x?.includes("--lc-")) ?? "";
    for (const p of props) assert.ok(said.split(/,(?![^(]*\))/).some((x) => x.trim() === `${p} var(--lc-list-ms) var(--lc-ease-settle)`), `${sel} moves its ${p} on a clock of its own: ${said}`);
  }
  assert.doesNotMatch(rail, /transition-(?:duration|delay): var\(--lc-side/);
});

test("Pressed just after a page opened, the page's top row still travels with its edge at Quick", () => {
  assert.match(src("look.ts"), /const HINTS = "[^"]*\.lc-app\[data-lists\] :is\(\.lc-paper, \.lc-beside, \.lc-top, \.ld-bar, \.lc-bsp, \.lc-bsp-bar, \.lc-bsp-scroll, \.lc-srvp-f\)";/);
  assert.match(app, /if \(listsWere\.current === sidebar\) return;\s*listsWere\.current = sidebar;\s*if \(side\.current\?\.parentElement\) listsMove\(side\.current\.parentElement\);/);
});

/** A stand-in for an element: just what listsMove reads and sets. */
const part = (o: Record<string, unknown> = {}) => {
  const style: Record<string, string> & { setProperty?: unknown; removeProperty?: unknown } = {};
  Object.defineProperties(style, { setProperty: { value: (k: string, v: string) => (style[k] = v) }, removeProperty: { value: (k: string) => delete style[k] } });
  return { dataset: {} as Record<string, string>, style: style as Record<string, string>, ...o };
};

test("A chat that gets wider or narrower with the page has its words laid out once, at the width it ends with, and one that keeps its width is left alone", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const g = globalThis as Record<string, unknown>;
  const kept = { window: g.window, matchMedia: g.matchMedia, getComputedStyle: g.getComputedStyle };
  let reduce = false;
  Object.assign(g, { window: g, matchMedia: () => ({ matches: reduce }), getComputedStyle: (el: { pad?: number }) => ({ paddingRight: "8px", paddingLeft: `${el.pad ?? 0}px` }) });
  t.after(() => Object.assign(g, kept));
  // `pad`: how far the page's own start has come on its way to the rail's icons, which the measure must not take for where it ends.
  const run = (panel: number, pad = 0) => {
    const paper = part({ pad });
    // The chat is what the page leaves beside the panel, 36 of it padding, and never past 720.
    const width = () => Math.min(720, (paper.style.width ? parseFloat(paper.style.width) - pad : 960) - panel - 36);
    const chat = part();
    Object.defineProperty(chat, "offsetWidth", { get: width });
    Object.assign(paper, { querySelectorAll: () => [chat] });
    const rail = part({ offsetWidth: 52, offsetLeft: 8 });
    const shell = part({ clientWidth: 1280, querySelector: (s: string) => (s.endsWith(".lc-paper") ? paper : s.endsWith(".lc-rail") ? rail : null), querySelectorAll: () => (chat.dataset.words === undefined ? [] : [chat]) });
    listsMove(shell);
    return { paper, chat, shell };
  };
  const narrow = run(500);
  assert.equal(narrow.chat.style["--lc-words"], "676px", "1280 less the rail's 60, the gap's 8, the panel and its padding");
  assert.equal(narrow.chat.dataset.words, "");
  assert.equal(narrow.paper.style.width, undefined, "the page is left at the width it was measured at");
  assert.equal(narrow.shell.dataset.lists, "");
  t.mock.timers.tick(400);
  assert.equal(narrow.chat.dataset.words, undefined);
  assert.equal(narrow.chat.style["--lc-words"], undefined);
  assert.equal(narrow.shell.dataset.lists, undefined);
  const wide = run(0);
  assert.equal(wide.chat.dataset.words, undefined, "a chat in the middle of a wide page only moves");
  t.mock.timers.tick(400);
  assert.equal(run(500, 30).chat.style["--lc-words"], "676px", "pressed again half way, it measured the page's start where it was just then");
  t.mock.timers.tick(400);
  reduce = true;
  assert.equal(run(500).shell.dataset.lists, undefined);
  // The stylesheet lays the words out at that width.
  assert.equal(value(rules(bare("app.css"), ".lc-app[data-lists] .lc-tl[data-words] .lc-blk > .lc-md")[0], "width"), "var(--lc-words)");
});

test("A list opened from its icon grows out of it and goes back at both Motion settings, only fades with Reduce motion, and gives way to the column when the lists come back", () => {
  const css = bare("app.css");
  assert.doesNotMatch(css, /html\[data-motion="quick"\][^{}]*\.lc-list[^{}]*\{[^}]*transition: none/, "at Quick the pop-up is there and gone in one frame");
  assert.equal(value(rules(css, '.lc-list[data-as="pop"][data-open]')[0], "transition-duration"), "var(--lc-menu-in), var(--lc-menu-in), 0s");
  const reduce = bare("rail.css").slice(bare("rail.css").indexOf("prefers-reduced-motion"));
  assert.match(reduce, /\.l-root\.l-scope \.lc-app \.lc-list\[data-as="pop"\] \{\s*transition:\s*opacity var\(--lc-reduced\) linear,\s*visibility 0s !important;/);
  assert.match(side, /if \(formWas\.current && !floats && list\.current\) comesAsColumn\(list\.current\);/);
  // And ⌘\ is heard while one is open: it counts as a dialog, which holds every other key.
  assert.match(app, /LIST_KEYS\.includes\(name\) \? heldOverList\(\) : hasOpenModal\(\)/);
});

test("Dragging the list's edge starts from the list's own width, not the rail's and the list's together, so the edge is under the pointer", () => {
  const rail = src("SideRail.tsx");
  assert.match(rail, /const drawn = \(\) => shell\.current\?\.querySelector<HTMLElement>\("\.lc-list"\)\?\.offsetWidth \|\| SIDE_DEFAULT;/);
  assert.match(rail, /const w = Math\.round\(drawn\(\)\);\s*drag\.current = \{ x: e\.clientX, w, now: w, frame: 0 \};/);
});

/* ---------- What changes in a list ---------- */

test("Folders' labels, status headings and Show N more glide with the rows, and a row's answers coming or going moves what is under it", () => {
  const follow = side.slice(side.indexOf("follow.current = () => {"), side.indexOf("const foldProject = "));
  assert.match(follow, /pick: "\[data-row\], \[data-imported\], \.lc-sb-fd-h, \.lc-sb-bh, \.lc-sb-more,/);
  assert.match(follow, /key: placeKey,\s*view: `\$\{view\}\|\$\{drawnAs\}`,\s*scroller: scroller\.current,/);
  // Its height is watched too: the answers aren't in what the list says it draws.
  assert.match(side, /const ro = new ResizeObserver\(\(\) => \(follow\.current\(\), look\(\)\)\);/);
  // The order a hold keeps is the rows' alone.
  assert.match(follow, /rowsNow\.current = \[\.\.\.inner\.querySelectorAll<HTMLElement>\("\[data-row\]"\)\];[\s\S]*?rows: rowsNow\.current\.map\(/);
  // A row you put away leaves its picture, and so do the rows of a fold; one that went by itself doesn't.
  assert.match(follow, /went: fold !== null \? \{ most: Infinity, alone: true \} : Date\.now\(\) - actedAt\.current < HOLD_MS \? \{\} : false,/);
});

test("A folder, a session's forks and Show N more open with what stands under them moving over first, and the forks' arrow ends with their rows", () => {
  assert.equal([...side.matchAll(/folding\.current = [^;\n]*?FOLD_WAIT/g)].length, 3);
  assert.match(side, /came: fold !== null \? \{ most: Infinity, wait: fold \} : \{\},/);
  assert.doesNotMatch(side, /still\.current/, "a fold still switches the glide off");
  assert.equal(value(rules(bare("app.css"), ".lc-sb-forks > svg:first-child").find((b) => b.includes("transition")), "transition"), "transform var(--lc-fold) var(--lc-ease-settle)");
});

test("A row's words fade in only when they change, not as it stops being the open row, moves, or its list is opened", () => {
  const cards = src("SideCards.tsx");
  assert.match(cards, /if \(said\.current === words\) return;\s*said\.current = words;/);
  assert.doesNotMatch(cards, /key=\{words\}/);
  assert.equal(value(rules(bare("app.css"), ".lc-sb-ln-w")[0], "animation"), undefined);
  // Its answers fade in on a row that was there before it asked.
  assert.match(cards, /if \(offers && watched\.current && !prefersReducedMotion\(\)\) go\.current\?\.animate\(/);
  assert.match(side, /arrives=\{wasHere\.current\}/);
});

test("Bringing sessions back from Archive closes the list up over them, and its bar fades with the count it had", () => {
  const archive = src("settings/Archive.tsx");
  assert.match(archive, /useGlide\(\(\) => list\.current, \(\) => \(\{ pick: "\[data-id\], \[data-head\]"[^\n]*\bview, scroller: list\.current, went: \{\} \}\), \[ids\.join\(\), view\]\);/);
  assert.equal(value(rules(bare("settings/archive.css"), ".lc-ar-list")[0], "position"), "relative", "the places are measured in the list");
  assert.equal(value(rules(bare("settings/archive.css"), ".lc-ar-bar[data-closing]")[0], "opacity"), "0");
});

/* ---------- Search ---------- */

test("In Search the lit row is on the row in the frame an arrow is pressed, and the list is still again before the next letter", () => {
  const css = bare("models.css");
  assert.equal(value(rules(css, ".l-root .l-cmd__hl")[0], "transition"), "none");
  assert.equal(value(rules(css, ".l-root .l-cmd__list").find((b) => !/none/.test(b)), "transition"), "height var(--lc-menu-out) var(--lc-ease-settle)");
  const search = src("Search.tsx");
  assert.match(search, /if \(!el\.offsetHeight\) return;/, "a height of nothing, kept from when it was shut, grew the list as it opened");
  assert.match(search, /list\.current\.style\.transition = justOpened\.current \? "none" : "";/);
});

test("Pressing Enter twice in Search runs the row once, and pressed once it runs at once", () => {
  const select = src("Search.tsx").slice(src("Search.tsx").indexOf("const select = ("), src("Search.tsx").indexOf("const up = ()"));
  assert.match(select, /if \(!open \|\| !item/);
  assert.doesNotMatch(select, /setTimeout/);
});
