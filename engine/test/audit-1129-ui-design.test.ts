/*
  The 2026-11-29 pre-release audit's fixes in Liner Design: a frame's move or rename saved a moment later goes to the
  design it was made in, Open in Liner Design and a picture drop leave the tab shown before as it was, one take per tool
  checks and takes away a take in its own design, the take labels hear only the turn seconds they show and keep their
  hooks in order, and the layer rows are a tree the keys can walk.
  The design store and Drop.ts are loaded for real with the engine, React and the bridge stubbed (the hooks below);
  Ways.tsx and Layers.tsx are TSX, which Node can't load, so their wiring is read from the source as written.
  Run with `node --test engine/test/audit-1129-ui-design.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

const APP = new URL("../../ui/src/app/", import.meta.url);
const app = (file: string) => readFileSync(new URL(file, APP), "utf8");
/** One region of a file, from its marker to the next marker. */
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};

// ---------- The design store, loaded with what it leans on stubbed

type Call = { method: string; params: Record<string, unknown> };
const calls: Call[] = [];
const toasts: unknown[][] = [];
/** Each design: one "desktop" frame, so two designs share a frame id as name slugs often do. */
const designs: Record<string, { id: string; title: string; frames: Record<string, unknown>[]; pages: { id: string; name: string }[] }> = {};
const fileOf = (id: string) => (designs[id] ??= { id, title: id, frames: [{ id: "desktop", name: "Desktop", kind: "drawn", x: 0, y: 0, w: 1440, h: 900, page: "p1" }], pages: [{ id: "p1", name: "Page 1" }] });
const ctl = { delay: 2 };
let added = 0;
async function rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
  calls.push({ method, params });
  await new Promise((r) => setTimeout(r, ctl.delay));
  const f = typeof params.file === "string" ? fileOf(params.file) : undefined;
  if (method === "canvas.list") return Object.keys(designs).map((id, i) => ({ id, title: id, updated: i }));
  if (method === "canvas.open") return { file: structuredClone(f), base: "", revs: {} };
  if (method === "canvas.frame.read") return { html: "<body></body>", rev: "r1" };
  if (method === "canvas.save") return structuredClone(f);
  if (method === "pictures.add") return { path: `assets/${String(params.name)}` };
  if (method === "canvas.frame.add") {
    f!.frames.push({ id: `pic-${++added}`, name: "pic", kind: "drawn", x: 0, y: 0, w: 40, h: 40, page: "p1" });
    return structuredClone(f);
  }
  return {};
}
const g = globalThis as Record<string, unknown>;
g.__ui = {
  rpc,
  toast: (...a: unknown[]) => void toasts.push(a),
};
g.window = globalThis;
g.addEventListener ??= () => {};
g.requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0);
g.cancelAnimationFrame = (t: ReturnType<typeof setTimeout>) => clearTimeout(t);
g.localStorage = { getItem: () => null, setItem: () => {} };
g.sessionStorage = { getItem: () => null, setItem: () => {} };
g.FileReader = class {
  result: unknown;
  onload?: () => void;
  onerror?: () => void;
  readAsDataURL() {
    this.result = "data:image/png;base64,AA==";
    setTimeout(() => this.onload?.(), 0);
  }
};
g.Image = class {
  naturalWidth = 200;
  naturalHeight = 100;
  onload?: () => void;
  set src(_v: string) {
    setTimeout(() => this.onload?.(), 0);
  }
};

const STUBS: Record<string, string> = {
  react: "export const useSyncExternalStore = () => undefined;",
  "@liner/components/toast/toast": "export const toast = Object.assign((...a) => globalThis.__ui.toast(...a), { error: (...a) => globalThis.__ui.toast('error', ...a) });",
  "../engine": "export class EngineAway extends Error {}\nexport const saidBy = (e) => (e instanceof Error ? e.message : String(e));\nexport const rpc = (m, p) => globalThis.__ui.rpc(m, p);\nexport const getState = () => ({ connected: true, threads: [], items: {} });\nexport const onStream = () => () => {};\nexport const subscribe = () => () => {};",
  "../model": "export const agentOf = () => undefined;",
  "./bridge": "export const frames = { apply: async () => true, hit: async () => null, read: async () => undefined };\nexport const lockEditing = () => {};",
  "../face": "let f = 'design';\nexport const getFace = () => f;\nexport const setFace = (x) => void (f = x);\nexport const subscribeFace = () => () => {};",
};
const DESIGN = new URL("design/", APP).href;
registerHooks({
  resolve(spec, ctx, next) {
    if (ctx.parentURL?.startsWith(DESIGN) && STUBS[spec] !== undefined) return { url: `liner-stub:${spec}`, shortCircuit: true };
    if (spec === "@contracts") return { url: new URL("../../contracts/src/index.ts", import.meta.url).href, shortCircuit: true };
    // The app's own imports leave off the extension, as Vite allows.
    if (ctx.parentURL?.startsWith(DESIGN) && spec.startsWith(".") && !/\.\w+$/.test(spec)) return { url: new URL(`${spec}.ts`, ctx.parentURL).href, shortCircuit: true };
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.startsWith("liner-stub:")) return { format: "module", source: STUBS[url.slice("liner-stub:".length)], shortCircuit: true };
    const r = next(url, ctx);
    if (url.startsWith(DESIGN) && r.source) return { ...r, source: String(r.source).replaceAll("import.meta.env", "({ DEV: false })") };
    return r;
  },
});
// Loaded by a path tsc doesn't follow: the store is the app's, typed against the DOM, which the engine's typecheck hasn't got.
type Frame = { id: string; x: number; y: number; w: number; h: number };
type Store = {
  design: {
    open(cwd: string, file?: string): Promise<void>;
    show(key: string, cwd: string, file: string): Promise<void>;
    close(): void;
    place(changes: { id: string; x: number; y: number }[], o: { before: Frame[] }): void;
    rename(frame: string, name: string): void;
    record(step: { label?: string; undo: () => void; redo: () => void }): unknown;
    adopt(cwd: string, d: { title: string; html: string; size: string }): Promise<unknown>;
  };
  getDesign(): { canUndo: boolean; file?: { id: string; frames: Frame[] } };
};
const load = (file: string) => import(new URL(file, APP).href);
const { design, getDesign } = (await load("design/store.ts")) as Store;
const { dropFiles } = (await load("design/Drop.ts")) as { dropFiles: (files: File[], at: { x: number; y: number }) => Promise<void> };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const saves = () => calls.filter((c) => c.method === "canvas.save").map((c) => ({ file: c.params.file, patch: c.params.patch }));
const reset = async () => {
  fileOf("a");
  fileOf("b");
  design.close();
  await wait(300);
  calls.length = 0;
  toasts.length = 0;
  ctl.delay = 2;
};

test("A frame moved just before you switch to another design is saved to the design it was moved in, not the one open now", async () => {
  await reset();
  fileOf("a");
  fileOf("b");
  await design.open("/p", "a");
  calls.length = 0;
  const before = getDesign().file!.frames.map((f) => ({ ...f }));
  design.place([{ id: "desktop", x: 500, y: 300 }], { before });
  await design.open("/p", "b");
  await wait(300);
  assert.deepEqual(saves(), [{ file: "a", patch: { frames: [{ id: "desktop", x: 500, y: 300, w: 1440, h: 900 }] } }]);
});

test("A frame renamed just before the next design has loaded, or before the last design tab closes, is still saved to its own design", async () => {
  await reset();
  await design.open("/p", "a");
  calls.length = 0;
  ctl.delay = 200;
  design.rename("desktop", "Hero");
  const opening = design.open("/p", "b");
  await wait(300);
  await opening;
  assert.deepEqual(saves(), [{ file: "a", patch: { frames: [{ id: "desktop", name: "Hero" }] } }]);

  await reset();
  await design.open("/p", "a");
  calls.length = 0;
  design.rename("desktop", "Hero 2");
  design.close();
  await wait(300);
  assert.deepEqual(saves(), [{ file: "a", patch: { frames: [{ id: "desktop", name: "Hero 2" }] } }]);
});

test("Open in Liner Design from the Code face leaves the design tab shown before with its own undo steps", async () => {
  await reset();
  fileOf("x");
  fileOf("y");
  await design.show("tab-x", "/p", "x");
  design.record({ label: "a step in x", undo: () => {}, redo: () => {} });
  await wait(20);
  assert.equal(getDesign().canUndo, true);
  // The Code face's Open in Liner Design: the design is adopted, then its tab is shown.
  await design.adopt("/p", { title: "y", html: "<body><p>Hi</p></body>", size: "desktop" });
  await design.show("tab-y", "/p", "y");
  await design.show("tab-x", "/p", "x");
  await wait(20);
  assert.equal(getDesign().file?.id, "x");
  assert.equal(getDesign().canUndo, true, "x's undo steps were thrown away when y was adopted");
});

test("Pictures dropped on the empty canvas that finish uploading after a switch to another design tab leave that tab's design open", async () => {
  await reset();
  fileOf("x");
  // A page of its own, so a page read from the design open after the switch shows in the frame the drop adds.
  designs.z = { id: "z", title: "z", frames: [{ id: "desktop", name: "Desktop", kind: "drawn", x: 0, y: 0, w: 1440, h: 900, page: "pz" }], pages: [{ id: "pz", name: "Page 1" }] };
  await design.show("tab-x", "/p", "x");
  ctl.delay = 60;
  const file = { name: "sea.png", type: "image/png", size: 10 };
  const dropping = dropFiles([file as unknown as File], { x: 0, y: 0 });
  await wait(30);
  ctl.delay = 2;
  await design.show("tab-z", "/p", "z");
  ctl.delay = 60;
  await dropping;
  await wait(20);
  assert.equal(getDesign().file?.id, "z", "the drop opened its own design under the other tab");
  // The picture's frame still went into the design it was dropped on, on that design's page.
  const add = calls.find((c) => c.method === "canvas.frame.add");
  assert.equal(add?.params.file, "x");
  assert.equal((add?.params.frame as { page?: string }).page, "p1");
});

test("One take per tool checks and takes away a take in the design it was drawn in, and says which tools weren't asked when another design is opened", () => {
  const ways = app("design/Ways.tsx");
  const failure = span(ways, "async function failure(", "\n/** Waits until");
  assert.doesNotMatch(failure, /getDesign\(\)/, "a take is checked in whatever design is open when its turn ends");
  assert.match(failure, /rpc\("canvas\.frame\.read", \{ cwd: at\.cwd, file: at\.file, frame \}\)/);
  const one = span(ways, "async function onePerTool(", "\n// ---------- The menu");
  assert.doesNotMatch(one, /design\.removeFrames\(/, "a failed take is taken away from the design open now");
  assert.match(one, /await takeAway\(at, id\);[\s\S]*await takeAway\(at, id\);/);
  const away = span(ways, "async function takeAway(", "\n}\n");
  assert.match(away, /if \(isOpen\(at\)\) return void \(await design\.removeFrames\(\[frame\]\)\);\s*await rpc\("canvas\.frame\.remove", \{ cwd: at\.cwd, file: at\.file, frame \}\)/);
  // The rest of the tools aren't dropped without a word.
  assert.doesNotMatch(one, /getDesign\(\)\.file\?\.id !== file\) return;/);
  assert.match(one, /if \(!isOpen\(at\)\) return void notAsked\(tools\.slice\(i\)\);/);
  assert.match(one, /const sel = isOpen\(at\) \? selectionOf\(/, "the take's ask names another design's selection");
});

test("A take's label and the dock's row of takes hear only the turn seconds they show, and the label calls its hooks before it can return nothing", () => {
  const ways = app("design/Ways.tsx");
  // A selector that hands back the whole items map draws again on every streamed frame of any session.
  for (const m of ways.matchAll(/useEngine\(\(s\) => [^\n]*/g)) assert.doesNotMatch(m[0], /\bs\.items(?!\[)/, `selects every session's items: ${m[0]}`);
  const label = span(ways, "export function WayLabel(", "\ntype BoxOf");
  const early = label.indexOf("return null");
  assert.ok(early > 0);
  assert.doesNotMatch(label.slice(early), /\buse[A-Z]\w*\(/, "a hook is called after the early return");
});

test("The layer rows are a tree the keys can walk: one row in the Tab order, arrows to move, open and fold, Enter to pick", () => {
  const layers = app("design/Layers.tsx");
  for (const m of layers.matchAll(/role="treeitem"(?!\])[^>]*/g)) assert.match(m[0], /tabIndex=\{/, `a tree row can't be focused: ${m[0].slice(0, 80)}`);
  const tree = span(layers, 'role="tree"', ">");
  assert.match(tree, /onKeyDown=\{treeKeys\}/);
  const keys = span(layers, "function treeKeys(", "\n}\n");
  for (const k of ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Enter", " "]) assert.ok(keys.includes(`"${k}"`), `${k} does nothing in the tree`);
  // The face's own keys leave a focused row its Enter and Space: no text edit of what was picked before, no pan.
  assert.match(app("design/DesignFace.tsx"), /e\.key === "Enter" && [^\n]*!\(e\.target instanceof Element && e\.target\.matches\('\[role="treeitem"\]'\)\)/);
  assert.match(span(app("design/Canvas.tsx"), "const CONTROL = ", ";\n"), /\[role=treeitem\]/);
});

test("A picture ask of your own names its call, so the engine's progress for it moves its count", () => {
  const pics = app("design/Pictures.tsx");
  const make = span(pics, "async function makeFor(", "\n/** Puts a picture in");
  assert.match(make, /rpc\("pictures\.make", \{ threadId, call: key,/, "the ask doesn't say which call it is");
  const hear = span(pics, "function hearProgress() {", "\n/** A path from");
  // The `agent:` entries it looked for were never made; the count is the ask's own, by its call.
  assert.doesNotMatch(hear, /agent:/);
  assert.match(hear, /const was = making\[e\.call\];/);
  assert.match(readFileSync(new URL("../../contracts/src/index.ts", import.meta.url), "utf8"), /"pictures\.make": \[\{ threadId: string; [^\]]*\bcall\?: string;/);
});

test("A press on a layer row leaves the focus off the row, so Space held still pans and Enter still edits the text it picked", () => {
  const layers = app("design/Layers.tsx");
  // A row focused by a press would keep Space and Enter for itself (treeKeys, and the face's keys skip a focused row).
  assert.match(span(layers, 'role="tree"', ">"), /onMouseDown=\{pressOnly\}/, "a press on a row focuses it");
  const press = span(layers, "function pressOnly(", "\n}\n");
  assert.match(press, /closest\("input, button"\)/, "a press in the rename field or on a button loses its own focus");
  assert.match(press, /e\.preventDefault\(\);/);
  // The focus leaves what had it, as a press on a row did before the rows could be focused: the chat's box no longer takes Space or Delete.
  assert.match(press, /document\.activeElement[^\n]*\.blur\(\)/);
});

test("A take's session that was never asked anything, because another design was opened, its frame wasn't made or its ask didn't go, is removed", () => {
  const ways = app("design/Ways.tsx");
  assert.match(ways, /const unasked = \(session: string\) => void rpc\("thread\.remove", \{ id: session \}\)/);
  const one = span(ways, "async function onePerTool(", "\n// ---------- The menu");
  const made = one.indexOf('rpc("thread.create"');
  assert.ok(made > 0);
  const after = one.slice(made);
  // Every way out between making the session and asking it takes the session away.
  assert.match(after, /if \(!isOpen\(at\)\) return void \(unasked\(session\), notAsked\(tools\.slice\(i\)\)\);/);
  assert.match(span(after, "if (!id) {", "continue;"), /unasked\(session\);/);
  assert.match(span(after, "} catch (e) {\n      await takeAway(at, id);", "continue;"), /unasked\(session\);/);
});
