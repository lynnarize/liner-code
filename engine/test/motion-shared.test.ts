/*
  The shared pieces of the app's motion (2026-12-23): a list's parts glide to their new places, menus, tips and dialogs turn round
  from where they are, a part its owner takes away still fades, Copy answers on the button, a thing opened in place unrolls, and
  everything pressed answers in the frame it is pressed. The sums run from motion.ts; the rest is read from the sources and sheets,
  since a stylesheet has nothing to run. Run with `node --test engine/test/motion-shared.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { EASE_IN, MOTION, movesOf, pulled, sameSpots, SETTLE, type Spot } from "../../ui/src/app/motion.ts";

const src = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const app = src("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
/** Every block whose selector list holds exactly `selector`, in file order. */
const blocks = (selector: string) => [...app.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string | undefined, property: string) => block?.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim().replace(/\s+/g, " ");
const fn = (code: string, name: string) => code.slice(code.indexOf(`function ${name}(`), code.indexOf("\n}\n", code.indexOf(`function ${name}(`)));

const list = (rows: Record<string, number>, h = 40) => new Map<string, Spot>(Object.entries(rows).map(([k, y]) => [k, { x: 0, y, w: 200, h }]));

/* ---------- Lists ---------- */

test("When a row goes, the rows under it travel from their old place, the ones over it stay, and what came and went is named", () => {
  const m = movesOf(list({ a: 0, b: 40, c: 80, d: 120 }), list({ a: 0, c: 40, d: 80, e: 120 }));
  assert.deepEqual(m.moved, [{ key: "c", dx: 0, dy: 40 }, { key: "d", dx: 0, dy: 40 }]);
  assert.deepEqual(m.came, ["e"]);
  assert.deepEqual(m.went, ["b"]);
  assert.deepEqual(m.there, []);
});

test("A row moved again in the middle of its glide starts from where it is seen, and one whose place didn't change is left to its glide", () => {
  const on = (k: string) => (k === "a" ? { x: 0, y: 25 } : k === "b" ? { x: 0, y: 10 } : { x: 0, y: 0 });
  // a stood at 0 by the layout but was drawn at 25: sent to 80, it starts 55 above its new place, not 80.
  const m = movesOf(list({ a: 0, b: 40 }), list({ a: 80, b: 40 }), { on });
  assert.deepEqual(m.moved, [{ key: "a", dx: 0, dy: -55 }]);
  assert.deepEqual(m.there, [], "a row that kept its place has its glide ended");
  // One already drawn at its new place has nowhere to go.
  assert.deepEqual(movesOf(list({ a: 0 }), list({ a: 25 }), { on }), { moved: [], there: ["a"], came: [], went: [] });
});

test("A list the browser pulls down as it gets shorter starts from where it was seen, and a person's own scroll is no move", () => {
  const was = { top: 120, height: 200, atEnd: true };
  const now = { top: 40, height: 200, atEnd: true };
  assert.equal(pulled(was, now), -80);
  assert.equal(pulled(was, { ...now, atEnd: false }), 0, "a scroll away from the end is taken for a pull");
  assert.equal(pulled(now, was), 0, "a scroll down is taken for a pull");
  assert.deepEqual(movesOf(list({ a: 160 }), list({ a: 160 }), { was, now }).moved, [{ key: "a", dx: 0, dy: -80 }]);
});

test("A row out of sight before and after a change doesn't travel, and one coming into sight does", () => {
  const view = { top: 0, height: 100, atEnd: false };
  const m = movesOf(list({ far: 900, near: 300 }), list({ far: 860, near: 60 }), { was: view, now: view });
  assert.deepEqual(m.moved.map((x) => x.key), ["near"]);
  assert.deepEqual(m.there, ["far"]);
});

test("Two layouts are the same when every part is within a pixel of its place, so an observer in the same frame ends no glide", () => {
  assert.ok(sameSpots(list({ a: 0, b: 40 }), list({ a: 0.4, b: 40.4 })));
  assert.ok(!sameSpots(list({ a: 0, b: 40 }), list({ a: 0, b: 41 })));
  assert.ok(!sameSpots(list({ a: 0 }), list({ a: 0, b: 40 })));
  assert.match(src("glide.ts"), /if \(!pulled\(before\.seen, seen\) && sameSpots\(before\.at, at\)\) return at;/);
});

test("The glide uses the app's own fold time and curves, and nothing travels under Reduce motion", () => {
  const css = src("app.css");
  assert.ok(css.includes(`--lc-ease-settle: ${SETTLE};`) && css.includes(`--lc-ease-in: ${EASE_IN};`));
  const glide = src("glide.ts");
  assert.match(glide, /duration: MOTION\.fold, easing: SETTLE, id: GLIDE/);
  assert.match(glide, /const over = before\.view !== was\.view \|\| o\.still \|\| reduced\(\);/);
});

test("The picture a part leaves carries no name the app finds rows by, can't be reached, pressed or heard, and joins no form's group", () => {
  const glide = src("glide.ts");
  const names = glide.match(/const NAMES = \[([^\]]*)\]/)?.[1] ?? "";
  for (const n of ["id", "name", "tabindex", "data-row", "data-bot", "data-folder", "data-current", "aria-live", "role"]) assert.ok(names.includes(`"${n}"`), `a picture keeps ${n}`);
  const picture = fn(glide, "pictureOf");
  assert.match(picture, /copy\.inert = true;/);
  assert.match(picture, /copy\.setAttribute\("aria-hidden", "true"\);/);
  const still = blocks("[data-picture]")[0];
  assert.equal(value(still, "animation"), "none !important", "what is in a picture plays its entrance again");
  assert.equal(value(still, "pointer-events"), "none !important");
});

/* ---------- What opens over the page ---------- */

test("A menu shut halfway in fades from where it is: its way in and its way out are one transition, held off until it is placed", () => {
  const ready = blocks(".l-pop.lc-pop-panel.lc-layer[data-ready]")[0];
  assert.equal(value(ready, "animation"), "none", "an entrance played as an animation is dropped by the closing state, and the menu goes in one frame");
  assert.ok(value(ready, "transition"));
  const ui = src("ui.tsx");
  // Its styles are worked out where it comes in from before it is made ready, or there is nothing to move from.
  assert.match(fn(ui, "standOff"), /p\.dataset\.side = side;\s*void getComputedStyle\(p\)\.transform;/);
  for (const part of ["usePlace", "ContextMenu", "SubMenu"]) assert.match(fn(ui, part), /hasAttribute\("data-ready"\)\) standOff\(/, `${part} doesn't hold its menu off first`);
  // Not hidden while it waits: under Reduce motion its rows still counted as hidden when the keyboard was sent to them.
  assert.equal(value(blocks(".l-pop.lc-pop-panel.lc-layer:not([data-ready])")[0], "visibility"), "visible");
});

test("A menu, a note or a dialog whose owner goes while it shows leaves a picture that finishes the fade", () => {
  const ui = src("ui.tsx");
  for (const part of ["Pop", "ContextMenu", "SubMenu"]) assert.match(fn(ui, part), /<Parting of=\{panel\} \/>/, `${part} goes in one frame with its owner`);
  assert.match(fn(ui, "HoverNote"), /<Parting of=\{box\} ms=\{MOTION\.cardFade\} \/>/);
  assert.match(fn(src("system.tsx"), "Dialog"), /useSheetParting\(ref\);/);
  assert.equal(value(blocks(".lc-parting")[0], "background"), "var(--l-scrim)", "the scrim goes at once");
});

test("A right-click on another row opens a new menu there while the old one fades where it was", () => {
  const ctx = fn(src("ui.tsx"), "ContextMenu");
  assert.match(ctx, /at\.x !== last\.current\.x \|\| at\.y !== last\.current\.y\)\) n\.current\+\+;/);
  assert.match(ctx, /key=\{nth\}/);
});

test("A dialog shut while it comes in, or opened again while it leaves, starts from what it shows then", () => {
  const sheet = src("sheet.ts");
  assert.match(sheet, /keepAt\(d\);\s*d\.dataset\.closing = "";/);
  assert.match(sheet, /else keepAt\(d\);/);
  for (const [name, rest] of [["lc-sheet-in", 0], ["lc-scrim-in", 0], ["lc-sheet-out", 1], ["lc-fade-out", 1]] as const) {
    const at = app.indexOf(`@keyframes ${name} {`);
    assert.ok(at >= 0 && app.slice(at, app.indexOf("}\n}", at)).includes(`opacity: var(--lc-sheet-at, ${rest});`), `${name} starts from full or from nothing whatever the sheet shows`);
  }
});

test("Settings shut while it comes in, or opened again while it leaves, starts from what it shows then", () => {
  const st = src("settings.css").replace(/\/\*[\s\S]*?\*\//g, "");
  // Keyframes start from a number of their own: shut half way in it went to full first, and opened again half way out it blinked to nothing.
  for (const [, selector, block] of st.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/\.lc-st-(pop|sheet)(\[data-closing\])?$/.test(selector.trim())) assert.doesNotMatch(block, /animation/, `${selector.trim()} moves by keyframes`);
  for (const name of ["lc-st-dim", "lc-st-rise", "lc-st-undim"]) assert.ok(!st.includes(name) && !app.includes(name), `${name} is still there`);
  // Under Reduce motion both still fade over its 100ms, and nothing else moves.
  const reduce = app.slice(app.lastIndexOf("@media (prefers-reduced-motion: reduce) {"));
  assert.match(reduce, /\.l-root\.l-scope \.lc-st-pop \{\s*transition-property: background-color !important;\s*transition-duration: var\(--lc-reduced\) !important;/);
  assert.match(reduce, /\.l-root\.l-scope \.lc-st-sheet(?:,[^{}]*)?\s*\{\s*transform: none !important;\s*transition-property: opacity !important;/);
});

test("A dialog's main button and its gentler way can close it with Cancel's fade, once, and the step after waits for the scrim", () => {
  const code = src("system.tsx");
  const dialog = fn(code, "Dialog");
  assert.match(dialog, /onClick=\{\(\) => !doing\.current && primary\.onClick\(done\)\}/, "a second press during the fade does the thing twice");
  assert.match(dialog, /closeSheet\(d, \(\) => \(onClose\(\), then\?\.\(\)\)\);/);
  assert.match(dialog, /if \(d\?\.hasAttribute\("data-closing"\)\) return void \(then && d\.addEventListener\("close"/, "a dialog already leaving drops the step after");
  assert.match(fn(code, "ConfirmDialog"), /onClick=\{\(\) => instead\.onClick\(done\)\}/);
});

test("A tip takes over from the one beside it in one frame, and a button that is on but has no menu keeps its tip", () => {
  const tips = src("Tips.tsx");
  assert.match(tips, /data-swap=\{tip\.swap \|\| undefined\}/);
  assert.equal(value(blocks(".lc-tip[data-swap]:not([data-ready])")[0], "opacity"), "1");
  // Hide the sidebar is aria-expanded whenever the sidebar shows, and never had a tip.
  assert.match(tips, /b\.hasAttribute\("aria-haspopup"\) && b\.getAttribute\("aria-expanded"\) === "true"/);
});

test("An older toast whose time is up fades behind the newer one instead of coming out over it", () => {
  const behind = '.l-toaster.lc-toaster:not([data-expanded]) .l-toast:not([data-removing]) ~ .l-toast[data-removing="auto"]';
  assert.equal(value(blocks(behind)[0], "z-index"), "0");
  assert.equal(value(blocks(`${behind} :is(.l-toast__body > *, .l-toast__close)`)[0], "opacity"), "0", "its words come back as it goes");
  // The one behind keeps its height until the new one has been measured, rather than standing at the library's guess for a frame.
  assert.equal(value(blocks(".l-toaster.lc-toaster .l-toast:not([data-mounted]) ~ .l-toast")[0], "height"), "auto");
  assert.doesNotMatch(value(blocks(".l-toaster.lc-toaster .l-toast").find((b) => value(b, "transition")), "transition") ?? "height", /height/);
});

/* ---------- Copy, and what opens in place ---------- */

test("Copy answers on the button for 1.4 seconds with a tick in ink, says it once to a screen reader, and a failure says so in words", () => {
  assert.equal(MOTION.copied, 1400);
  const ui = src("ui.tsx");
  const copy = fn(ui, "CopyIcon");
  assert.match(copy, /role="status">\s*\{on \? "Copied" : ""\}/);
  assert.match(copy, /aria-label=\{label\}/);
  assert.doesNotMatch(copy, /aria-label=\{on/, "the button is renamed under the focus");
  assert.doesNotMatch(copy, /toast/, "a toast says it as well");
  assert.match(ui.slice(ui.indexOf("export async function copyText")), /^[^}]*\}? catch \(e\) \{\s*toast\.error\("Couldn't copy it"/);
  assert.equal(value(blocks(".lc-copy[data-copied]")[0], "color"), "var(--l-ink)");
  // The rows that show their buttons only under the pointer stay while one says Copied.
  assert.equal(value(blocks(".lc-you > .lc-you-more:has([data-copied])")[0], "opacity"), "1");
  // A menu row's Copied has one toast, which a second copy brings back rather than stacking.
  assert.match(fn(ui, "saidCopied"), /if \(toast\.get\(\)\.some\(\(t\) => t\.id === COPIED && t\.removing\)\) toast\.remove\(COPIED\);\s*toast\(words, \{ \.\.\.opts, id: COPIED \}\);/);
});

test("What opens in place unrolls on the app's fold, holds what it showed while it shuts, and doesn't move when it was there from the start", () => {
  const unfold = fn(src("ui.tsx"), "Unfold");
  assert.match(unfold, /usePresence\(open, MOTION\.fold\)/);
  assert.match(unfold, /<div inert=\{life\.closing \|\| undefined\}/);
  assert.match(unfold, /<Held hold=\{life\.closing\}>\{life\.closing \? null : children\}<\/Held>/);
  assert.match(app, /@starting-style \{\s*\.lc-unfold\[data-open\]:not\(\[data-still\]\) > \.lc-fold \{\s*grid-template-rows: 0fr;/);
});

/* ---------- The press ---------- */

test("Everything pressed changes tone in the frame it is pressed, rows and tabs never change size, and only a picked segment keeps its look", () => {
  const press = [...app.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim().replace(/\s+/g, " "), body: m[2] })).filter((r) => r.sel.includes(":active") && r.sel.startsWith("body.l-root.l-scope"));
  const tone = press.find((r) => r.sel.includes(".lc-st-place"));
  assert.ok(tone, "no shared press");
  for (const c of [".lc-ib", ".lc-tb", "button.lc-chip", '.lc-seg-b:not([aria-pressed="true"])', ".lc-pane-tool", ".lc-iw-tab", ".lc-shelf-tab", ".lc-st-place", ".lc-ibx-row"]) assert.ok(tone.sel.includes(c), `${c} doesn't answer a press`);
  assert.equal(value(tone.body, "background"), "var(--l-wash-3)");
  assert.equal(value(tone.body, "transition-duration"), "0s");
  // A row takes the plate it will have once open; a press on a button inside it is not a press on the row.
  assert.ok(press.some((r) => r.sel.includes(".lc-sb-ln:not([data-current]):has(> .lc-sb-pick:active)") && value(r.body, "background") === "var(--lc-plate)"));
  // Every rule that changes size is an icon's glyph or a button with words, never something as wide as its list.
  for (const r of press.filter((r) => /(?:^|\s)(?:scale|transform):\s*(?!none)/.test(r.body))) assert.doesNotMatch(r.sel, /lc-row|lc-sb-ln|lc-sb-bot|lc-st-place|lc-ibx-row|tab|lc-seg-b|lc-chip/, r.sel);
  // The red of a confirm stays red.
  assert.match(value(press.find((r) => r.sel.includes(".lc-row[data-danger]:active"))?.body, "background") ?? "", /--l-danger/);
});

/* ---------- What is pressed first, and what changes size while open ---------- */

test("A menu whose parts change height while it is open is put in its new place before that frame is drawn", () => {
  const ui = src("ui.tsx");
  assert.doesNotMatch(ui, /new ResizeObserver\((?:place|\(\) => place\(\))\)/, "a menu stands one frame where its old height had put it");
  // A pop-up, a menu at the pointer, and a menu opened beside a row, whose list may come after it opens (2026-12-25: it ran off the window's foot).
  assert.equal(ui.match(/new ResizeObserver\(\(\) => flushSync\(place\)\)/g)?.length, 3);
  assert.match(ui, /\(watch\(\), flushSync\(place\)\)/);
});

test("What you press in a view just opened moves as ever at Quick: its entering window ends at the first press or key, and leaves nothing listening on the view", () => {
  const look = src("look.ts");
  const code = stripTypeScriptTypes(look.slice(look.indexOf("const windows = new WeakMap"), look.indexOf("/** Ends what has started in a view")).replace("export function", "function"));
  let settled = 0;
  let over = () => {};
  let watching = 0;
  class Watch {
    observe() {
      watching++;
    }
    disconnect() {
      watching--;
    }
  }
  const entering = new Function("document", "window", "MutationObserver", "clearTimeout", "ENTER_MS", "settle", `${code}\nreturn entering;`)({ documentElement: { dataset: { motion: "quick" } } }, { setTimeout: (f: () => void) => ((over = f), 1) }, Watch, () => {}, 700, () => settled++) as (el: unknown) => void;
  const on: string[] = [];
  class View extends EventTarget {
    addEventListener(...a: Parameters<EventTarget["addEventListener"]>) {
      on.push(a[0]);
      super.addEventListener(...a);
    }
    removeEventListener(...a: Parameters<EventTarget["removeEventListener"]>) {
      on.splice(on.indexOf(a[0]), 1);
      super.removeEventListener(...a);
    }
  }
  const view = new View();
  entering(view);
  entering(view);
  assert.deepEqual([settled, watching, on.length], [2, 1, 2], "opened again while it opens, it is one window");
  view.dispatchEvent(new Event("pointerdown"));
  assert.deepEqual([watching, on], [0, []], "a press ends it");
  // The page's own sheet, in which one session after another opens.
  for (let i = 0; i < 20; i++) (entering(view), over());
  assert.deepEqual([watching, on], [0, []], "and so does its time, so sessions opened all day leave nothing behind");
});

test("Behind Home fades as it closes, and a tick is drawn whether or not it is on, so it can come and go", () => {
  assert.match(src("Dots.tsx"), /<Parting of=\{panel\} \/>/);
  assert.doesNotMatch(src("Pane.tsx"), /\{checked && <I\.check/);
  assert.doesNotMatch(src("settings/Archive.tsx"), /\{on && <I\.check/);
});

test("The rows of a fold fade when nothing stands under them, and go at once when what stands there glides up over them", () => {
  assert.match(src("glide.ts"), /!\(o\.went\.alone && moves\.moved\.length\)/);
  assert.match(src("Sidebar.tsx"), /went: fold !== null \? \{ most: Infinity, alone: true \}/);
  assert.match(src("security/Side.tsx"), /went: folding\.current \? \{ most: Infinity, alone: true \}/);
  assert.match(src("bots/BotList.tsx"), /went: m\.fold \? \{ most: 12, alone: true \}/);
});

test("What unrolls is as wide as its place, so code in it scrolls, and once unrolled it is simply there when its chat is shown again", () => {
  assert.equal(value(blocks(".lc-fold > div")[0], "min-width"), "0", "a fold grows as wide as its widest line");
  assert.match(fn(src("ui.tsx"), "Unfold"), /still\.current = true;\s*box\.current\?\.setAttribute\("data-still", "true"\);\s*\}, MOTION\.fold \+ EXIT_SLACK\);/);
});
