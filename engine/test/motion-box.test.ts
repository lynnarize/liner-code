/*
  How the message box moves (the motion build of 2026-12-23): Send and Stop trade places, the box eases as a row or a file comes or
  goes, the lists over it and the card over it leave as menus do, and what the prompt check says never flashes. The sums run from
  arrive.ts and precheck-state.ts; the rest is read from the sources and sheets, since a stylesheet has nothing to run.
  Run with `node --test engine/test/motion-box.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SAY_AFTER, SAY_LEAST, sayWait } from "../../ui/src/app/precheck-state.ts";

// By its address: the engine's own check has no page's types, which this file's are.
const { risesOf } = await import(new URL("../../ui/src/app/arrive.ts", import.meta.url).href);
type Stand = { up: number; x: number; w: number; h: number };
const src = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
/** A sheet with its comments out, so a rule's words can't pass for the rule. */
const sheet = (path: string) => src(path).replace(/\/\*[\s\S]*?\*\//g, "");
/** Every block whose selector list holds exactly `selector`, in file order. */
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim().replace(/\s+/g, " ");
/** The first value a selector's blocks give, before any Reduce motion block further down overrides it. */
const first = (css: string, selector: string, property: string) => blocks(css, selector).map((b) => value(b, property)).filter(Boolean)[0];
const app = sheet("app.css");
const composer = src("Composer.tsx");

/* ---------- Send and Stop ---------- */

test("In the message box the arrow stays under Stop's square, so the two trade places as a turn starts and as it ends", () => {
  assert.equal(first(app, ".lc-send[data-clock] > .lc-send-up", "display"), "none", "the clock pill outside the box shows the arrow too");
  assert.equal(first(app, ".lc-card-row > .lc-send[data-clock] > .lc-send-up", "display"), "block", "the arrow is taken out of the box's button, so it blinks out and pops back");
});

test("Send's colour waits a moment before it goes grey, so a message sent turns into Stop without a dip between them", () => {
  assert.equal(first(app, ".lc-card-row > .lc-send:not([data-ready], [data-stop])", "transition-delay"), "120ms, 120ms, 0s, 0s");
  // Reduce motion cuts every length to 1ms but not the waits.
  const last = blocks(app, ".lc-card-row > .lc-send:not([data-ready], [data-stop])").map((b) => value(b, "transition-delay")).filter(Boolean).at(-1);
  assert.equal(last, "0s", "under Reduce motion Send still waits before it goes grey");
});

test("Stop says it was heard from the press or Escape until the turn ends, stays pressable, and never keeps saying it for good", () => {
  assert.match(composer, /onStop: \(\) => \(halt\(\), field\.current\?\.focus\(\)\)/);
  assert.match(composer, /\/\/ Taken: Escape stops the turn that runs\.\s*e\.preventDefault\(\);\s*halt\(\);/, "Escape stops the turn and the button says nothing");
  assert.match(composer, /useEffect\(\(\) => setHalting\(false\), \[turning, turnFrom\]\);/);
  assert.match(composer, /window\.setTimeout\(\(\) => setHalting\(false\), HALT_MS\)/);
  for (const s of [".lc-card-row > .lc-send.lc-halting[data-stop][data-clock]", ".lc-card-row > .lc-send.lc-halting[data-stop][data-clock]:hover"]) assert.equal(first(app, s, "background"), "var(--lc-round-send)", "under the pointer the button keeps the action colour");
});

/* ---------- The box and its rows ---------- */

const at = (up: number, x = 0, h = 38): Stand => ({ up, x, w: 700, h });

test("As a queued message comes under two others, the two rise with the box's edge from where they stood, and the new one is not moved", () => {
  const was = new Map([["one", at(90)], ["two", at(52)]]);
  const now = new Map([["one", at(128)], ["two", at(90)], ["three", at(52)]]);
  const { moved, came, went } = risesOf(was, now);
  // From 38 under its new place, which is where the row was seen: the box is held at its foot.
  assert.deepEqual(moved, [{ key: "one", dx: 0, dy: 38 }, { key: "two", dx: 0, dy: 38 }]);
  assert.deepEqual([came, went], [["three"], []]);
});

test("As one in the middle goes, only the rows over it come down, and the ones under it, which stand still in the window, don't move", () => {
  const was = new Map([["one", at(128)], ["two", at(90)], ["three", at(52)]]);
  const { moved, went } = risesOf(was, new Map([["one", at(90)], ["three", at(52)]]));
  assert.deepEqual(moved, [{ key: "one", dx: 0, dy: -38 }]);
  assert.deepEqual(went, ["two"]);
});

test("Two messages that trade places cross, and one changed again halfway goes on from where it is seen", () => {
  const was = new Map([["one", at(90)], ["two", at(52)]]);
  const now = new Map([["two", at(90)], ["one", at(52)]]);
  assert.deepEqual(risesOf(was, now).moved, [{ key: "two", dx: 0, dy: 38 }, { key: "one", dx: 0, dy: -38 }]);
  // Back again while each is still 20 from its place: from there, not from the place it never reached.
  const held = (k: string) => ({ x: 0, y: k === "two" ? 20 : -20 });
  assert.deepEqual(risesOf(now, was, held).moved, [{ key: "one", dx: 0, dy: 18 }, { key: "two", dx: 0, dy: -18 }]);
  // Seen at its new place already: its old move is ended, or it would carry the row away from it.
  assert.deepEqual(risesOf(new Map([["one", at(90)]]), new Map([["one", at(52)]]), () => ({ x: 0, y: 38 })), { moved: [], there: ["one"], came: [], went: [] });
});

test("A file taken off slides the ones after it along the row", () => {
  const { moved, went } = risesOf(new Map([["a", at(60, 16, 28)], ["b", at(60, 152, 28)], ["c", at(60, 288, 28)]]), new Map([["b", at(60, 16, 28)], ["c", at(60, 152, 28)]]));
  assert.deepEqual(moved, [{ key: "b", dx: 136, dy: 0 }, { key: "c", dx: 136, dy: 0 }]);
  assert.deepEqual(went, ["a"]);
});

test("Taking one attached file away leaves the others' chips as they are: each is named by its file, not by its place, and its picture is loaded once", () => {
  assert.match(composer, /<FileChip key=\{fileKey\(f\)\} file=\{f\}/);
  assert.doesNotMatch(composer, /key=\{`\$\{f\.name\}\$\{i\}`\}/, "a chip's name holds its place, so every one after it is made again");
  assert.equal(composer.match(/createObjectURL\(/g)?.length, 1);
  assert.match(composer, /\}, \[file, picture\]\);/, "a change to the other files loads this one's picture again");
  assert.equal(first(app, ".lc-file-chip", "animation"), "lc-chip-in var(--lc-menu-in) var(--lc-ease-out) backwards");
});

test("The box eases to its new height for a file, a queued message opened and any row over the field, at Quick as at Full, and not under Reduce motion or an open list", () => {
  assert.match(composer, /const go = !listUp\.current && !box\.hasAttribute\("data-travel"\) && !prefersReducedMotion\(\);/);
  assert.match(composer, /byHand\.current = null;\s*moveBox\.current\(\);\s*\}, \[files, editing\]\);/);
  assert.match(composer, /holds\(c\.target\)\) && moveBox\.current\(\)/);
  // To the height it will have: the field still easing to its own, the box stopped short and then jumped.
  assert.match(composer, /if \(go\) fit\(false\);\s*const by = box\.offsetHeight - from;/);
  // Only what a key changed in the field counts as typed: a message sent, brought back or opened to edit is not.
  assert.equal(composer.match(/byHand\.current = e\.target\.value;/g)?.length, 1);
});

test("A dragged queued message steps back and a line in the accent says which side of the row it would land on, and a row moved never plays its entrance again", () => {
  assert.match(composer, /data-over=\{[^}]*\(dragQueueIdx > i \? "top" : "bottom"\) : undefined\}/);
  assert.match(composer, /data-dragging=\{dragQueueIdx === i \|\| undefined\}/);
  // By its id: a message the turn takes mid-drag sends no dragend, and the one that slid into its place stayed faded.
  assert.match(composer, /const dragAt = dragQueueId === null \? -1 : queue\.findIndex\(\(q\) => q\.id === dragQueueId\);/);
  assert.equal(first(app, ".lc-queued-row[data-over]::after", "opacity"), "1", "nothing shows where it would land");
  assert.equal(first(app, ".lc-queued-row[data-dragging]", "opacity"), "0.45");
  assert.equal(first(app, ".lc-queued-row", "animation"), undefined, "the page puts a moved row in again, which starts its animation over");
});

test("As Queue and Steer come or go, who works slides over by their width", () => {
  assert.match(composer, /translate: `\$\{held \+ \(steerOn \? 1 : -1\) \* \(was\.wide \+ 10\)\}px 0`/);
  assert.match(composer, /chip\.offsetWidth !== wide \|\| line !== "one" \|\| prefersReducedMotion\(\)/);
});

/* ---------- Files over the window ---------- */

test("Files dragged anywhere over the window light the box that takes them, thin, and the full ring is only for over the box itself", () => {
  assert.equal(blocks(app, ".lc-composer[data-drag] .lc-tray").length, 0, "near and over look the same");
  assert.match(first(app, '.lc-composer[data-drag="near"] .lc-tray', "--lc-tray-ring") ?? "", /^0 0 0 1px /);
  assert.match(first(app, '.lc-composer[data-drag="over"] .lc-tray', "--lc-tray-ring") ?? "", /^0 0 0 1\.5px var\(--l-accent\)/);
  // The browser can miss saying that a drag left: the ring goes by itself then.
  assert.match(composer, /timer = window\.setTimeout\(gone, DRAG_GONE_MS\);/);
});

/* ---------- The lists over the box ---------- */

test("The /, @, $ and # list and the stashed drafts go back into the box as menus do, taking no key or press meanwhile, and a message sent takes them at once", () => {
  assert.equal(composer.match(/usePresence\((?:listOn|stashOpen), MOTION\.menuOut\)/g)?.length, 2);
  assert.equal(composer.match(/inert=\{(?:listLife|stashLife)\.closing \|\| undefined\}/g)?.length, 2);
  assert.equal(first(app, ".lc-mention", "animation"), undefined, "an animation is dropped as it closes, and the list goes in one frame");
  assert.equal(first(app, ".lc-mention", "transition"), "opacity var(--lc-menu-in) var(--lc-ease-out), transform var(--lc-menu-in) var(--lc-ease-out)");
  assert.equal(first(app, ".lc-mention[data-closing]", "transition"), "opacity var(--lc-menu-out) var(--lc-ease-in), transform var(--lc-menu-out) var(--lc-ease-in)");
  assert.equal(first(app, ".lc-mention[data-closing]", "pointer-events"), "none");
  assert.match(composer, /listCut\.current = true;\s*setMention\(null\);\s*check\.reset\(\);/);
});

test("A / or $ that matches nothing keeps its list with a line saying so, and says it only once the words were looked up", () => {
  assert.match(composer, /const listOn = Boolean\(mention\) && \(found\.length > 0 \|\| asked\);/);
  assert.match(composer, /\{asked && sought && found\.length === 0 && <MenuFoot>No /);
});

/* ---------- What the prompt check says ---------- */

test("Reading whether a message belongs is said only when it takes a moment, and then for long enough to be read", () => {
  assert.equal(sayWait(true, 0), SAY_AFTER);
  assert.ok(SAY_AFTER >= 200, "the rules' own answer takes a few milliseconds: said sooner, the row comes and goes in two frames on every send");
  assert.equal(sayWait(false, 50), SAY_LEAST - 50);
  assert.equal(sayWait(false, SAY_LEAST + 400), 0, "read for long enough, it still waits");
  const check = src("Precheck.tsx");
  assert.match(check, /const \[holding, putAway\] = useSaid\(reading, found !== null\);/);
  assert.match(check, /pending\.current\.passed = true;\s*setReading\(false\);\s*putAway\(\);/, "Send pressed past the reading leaves its row up");
});

/* ---------- The card over the box ---------- */

test("An ask over the box fades in at Quick too, leaves a picture that fades while the chat already has its room, and is out of reach from the press on", () => {
  const surfaces = sheet("surfaces.css");
  assert.equal(first(surfaces, ".lc-dask", "animation"), "lc-row-in var(--lc-fold-show) var(--lc-ease-out) backwards");
  assert.equal(blocks(surfaces, 'html[data-motion="quick"] .lc-dask').length, 0, "at Quick the card is there in one frame");
  assert.match(composer, /return \(\) => partCard\(el\);/);
  const part = src("arrive.ts").slice(src("arrive.ts").indexOf("export function partCard("));
  assert.match(part, /const \{ el: copy, at: scrolled \} = pictureOf\(card\);/, "what fades is the card itself, which a second Enter would answer");
  // Under the card that comes next, so there is no gap between the two.
  assert.match(part, /at\.prepend\(copy\);/);
  // Ready to land goes by its own word, with its place staying.
  assert.equal(src("LandCard.tsx").match(/<Leaves \/>/g)?.length, 2);
});

test("The next ask in line comes in on the same card, its buttons kept with the keyboard, and the card says how many more wait", () => {
  const ask = src("Ask.tsx");
  assert.match(ask, /<span className="lc-dask-n l-num">\{dock\.total - 1\} more waiting<\/span>/);
  assert.doesNotMatch(ask, /index: 1,/, "answered asks leave the line, so a place in it reads 1 every time");
  assert.match(ask, /freshen\(el\.querySelectorAll\(/);
  assert.match(ask, /if \(!prefersReducedMotion\(\)\) turn\.start\(el, shown\.current\.height, ARRIVE_EASE\);/);
  assert.match(ask, /return <CommandAsk dock=\{dock\} by=\{by\} \/>;/, "each ask is a card of its own, and the button with the keyboard goes with the last one");
  assert.match(composer, /const id = !dock \? "" : !ask \? "card" : ask\.kind === "command" && !ask\.it\.secret && !ask\.it\.login \? "ask" : ask\.it\.id;/);
});

/* ---------- What changed in place ---------- */

test("Only a model, an effort or an access level changed here fades in on its chip, by its id, and nothing plays as a session opens", () => {
  assert.match(composer, /if \(!was \|\| !el\) return;\s*if \(was\.who !== saidNow\.who\) freshen/);
  assert.match(composer, /\}, \[saidNow\.who, saidNow\.effort, saidNow\.access\]\);/);
});

/* ---------- Apps waiting on you ---------- */

test("An app's ask comes in where it stands, over the message box, and never flies up to it from the window's foot; one answered fades in its place", () => {
  const css = sheet("app-ask.css");
  assert.equal(first(css, ".lc-appask", "transition"), undefined, "the first card's way from the window's foot is eased, so it crosses the page");
  assert.equal(first(css, ".lc-appask[data-stands]", "transition"), "bottom 220ms var(--l-ease-out)", "it no longer goes with a box that grows under it");
  const code = src("AppAsk.tsx");
  assert.match(code, /if \(!any\) return setStands\(false\);/);
  assert.match(code, /went: \(\) => true, fade: MOTION\.menuOut/);
  assert.doesNotMatch(code, /if \(!any\) return null;/, "with the last card the place goes, and its fade with it");
});

/* ---------- What opens from the line under the box, and lists that open in a menu's place ---------- */

test("Speed and the context ask for their numbers as they are reached, so what they open is whole from its first frame", () => {
  for (const f of ["Speed.tsx", "ContextPop.tsx"]) assert.match(src(f), /className="lc-under-pre" onPointerEnter=\{ask\} onFocus=\{ask\}/, `${f} asks only once it is open, and grows as you read it`);
  assert.equal(first(app, ".lc-under-pre", "display"), "contents");
});

test("A list that opens in the model picker's place fades in; the + menu's lists open beside their row, as every menu's do, and Home's branches are in their picker", () => {
  assert.doesNotMatch(composer + src("Home.tsx"), /<Turned/, "a list takes the menu's place again");
  assert.match(composer.slice(composer.indexOf("function PlusMenu("), composer.indexOf("export function Composer(")), /<SubMenu /);
  // Under one field that finds a branch since the pickers became one wide shape (2026-12-28), so nothing opens for them.
  assert.match(src("Home.tsx"), /<PanelHead>A new worktree from<\/PanelHead>\s*<BaseRows /);
  assert.match(src("Models.tsx"), /pageWas\.current = page;\s*freshen\(/);
});
