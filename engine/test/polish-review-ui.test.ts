/*
  The UI logic a fresh review of the polish pass found wanting (2026-12-04): Behind Home's preview and its pictures, the
  sidebar's held order, The Wall's ask words and pick ring, one count for Needs you, the commit row, the Reviewer's switch,
  the design canvas's measuring, ⌘K, and the words and sizes the lead ruled on. Read from the source as written, and by
  what the pure parts do. Run with `node --test engine/test/polish-review-ui.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { emptyUsage, type Thread } from "../../contracts/src/index.ts";
import { needsYou, statusKind } from "../../ui/src/app/session-state.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
// The code without its comments, so a sentence that names a call doesn't pass for the call.
const code = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
// A function or const arrow's text, from its name to the first line that closes it at the left.
const fn = (text: string, head: string) => {
  const at = text.indexOf(head);
  assert.ok(at >= 0, `${head} is gone`);
  return text.slice(at, text.indexOf("\n}\n", at) + 2);
};
// From one piece of text to the next, the first after it.
const between = (text: string, from: string, to: string) => {
  const a = text.indexOf(from);
  assert.ok(a >= 0, `${from} is gone`);
  const b = text.indexOf(to, a + from.length);
  assert.ok(b >= 0, `${to} is gone after ${from}`);
  return text.slice(a, b);
};
const thread = (more: Partial<Thread> = {}): Thread => ({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });

/* ---------- Behind Home ---------- */

test("A picture given to Behind Home is shown from the page and reaches the engine only with Done, so a cancel leaves the engine's picture as it was", () => {
  const dots = code("Dots.tsx");
  const panel = fn(dots, "export function BehindHome(");
  const save = between(panel, "const save = (file: File) => {", "const remove = () => {");
  // Decoded here first; the engine is asked to keep it only when the page can't draw it.
  assert.match(save, /void decodePicture\(file\)\.then\(\(bm\) => \{/);
  const drawable = between(save, "if (bm) {", "return rpc(");
  assert.match(drawable, /showPicture\(pic, bm\);/, "a picture the page can draw isn't shown from the page");
  assert.match(drawable, /hold\(\{ data, name: called, pic \}\);/, "the picture on trial isn't held for Done");
  assert.doesNotMatch(drawable, /wallpaper\.save/, "a picture the page can draw is sent to the engine before Done");
  assert.ok(save.indexOf('rpc("wallpaper.save"') > save.indexOf("if (bm) {"), "the engine keeps every picture at once");
  // Done sends the one on trial, and closes only once the engine has it.
  const done = between(panel, "const done = () => {", "const cancelNow");
  assert.match(done, /rpc\("wallpaper\.save", \{ data: t\.data, name: t\.name \}\)\s*\.then\(\(\) => \{[\s\S]*kept\.current = true;\s*onClose\(\);/);
  // The page's own copy is kept under its own pic, as the engine's would be, and let go of when it isn't wanted.
  assert.match(fn(dots, "function showPicture("), /held = \{ pic, at: Promise\.resolve\(bm\) \};/);
  assert.match(fn(dots, "function forgetPicture("), /held = null;/);
});

test("Behind Home's cancel asks again for whatever picture the engine keeps, lets go of one on trial, and waits while Done is keeping one", () => {
  const panel = fn(code("Dots.tsx"), "export function BehindHome(");
  const back = between(panel, "const putBack = () => {", "const cancel = ");
  assert.match(back, /const back = pic === dotsOf\(\{ \.\.\.now, \.\.\.was \}\)\.pic \? was : \{ \.\.\.was, dots: \{ \.\.\.was\.dots, pic: pic \+ 1 \} \};/, "a cancel puts the old pic back, so Home draws the picture on trial or a stale one");
  assert.match(back, /if \(t\) forgetPicture\(t\.pic\);/);
  assert.match(panel, /const cancel = \(\) => keeping\.current \|\| \(putBack\(\), onClose\(\)\);/);
});

test("A drawing that lands after Behind Home was cancelled or closed doesn't switch Home to it", () => {
  const dots = code("Dots.tsx");
  const draw = fn(dots, "function drawPicture(");
  assert.match(draw, /function drawPicture\(prompt: string, model: string, asker: number\)/);
  assert.match(draw, /if \(asker === openNow\) updateDots\(\{ source: "picture", pic: dotsOf\(readLook\(\)\)\.pic \+ 1, focus: \{ x: 0\.5, y: 0\.5 \} \}\);\s*else keptBehind\(\);/);
  // Late, nothing switches: only a picture already showing is asked for again.
  const late = fn(dots, "function keptBehind(");
  assert.doesNotMatch(late, /source:/, "a late drawing still switches what's behind Home");
  assert.match(late, /if \(now\.source === "picture"\) updateDots\(\{ pic: now\.pic \+ 1 \}\);/);
  // Each opening says it's open, and stops being the open one as it goes.
  const panel = fn(dots, "export function BehindHome(");
  assert.match(panel, /openNow = me\.current;\s*return \(\) => \{\s*gone\.current = true;\s*if \(openNow === me\.current\) openNow = 0;/);
  assert.match(panel, /drawPicture\(prompt, drawWith\.id, me\.current\);/);
});

test("Quitting or reloading the app in the middle of Behind Home's preview puts back what was behind Home", () => {
  const panel = fn(code("Dots.tsx"), "export function BehindHome(");
  assert.match(panel, /const away = \(\) => void \(kept\.current \|\| putBack\(\)\);\s*window\.addEventListener\("pagehide", away\);/);
});

test("Behind Home says that a drawn picture is kept even without Done", () => {
  const panel = src("Dots.tsx").slice(src("Dots.tsx").indexOf("export function BehindHome("));
  assert.match(panel, /What it draws takes the place of Yours and is kept, even if you close this without Done\./);
  assert.match(panel, /\{keptNow && <p className="lc-bh-sub">Your new picture is kept already, even if you close this without Done\.<\/p>\}/);
  assert.doesNotMatch(panel, /Then it's a picture like any other\./);
});

/* ---------- The sidebar, The Wall, the counts ---------- */

test("The sidebar's held order settles when another face's body takes the list's place, as its pointerleave never comes", () => {
  const side = code("Sidebar.tsx");
  assert.match(side, /useEffect\(\(\) => \{\s*over\.current = false;\s*settle\(\);\s*\}, \[Boolean\(faceBody\)\]\);/);
});

test("The Wall's approval says Run it, Allow and Not this by the chat's and the sidebar cards' own rule, not by a list of tool names", () => {
  const wall = code("Wall.tsx");
  assert.match(wall, /import \{ isCommandAsk, NO_WORD, yesWord \} from "\.\/ask-words";/);
  assert.match(wall, /const shell = ask \? isCommandAsk\(ask\) : false;/);
  assert.doesNotMatch(wall, /ask\.tool === "Bash"/, "The Wall still decides from tool names");
  assert.match(wall, /\{yesWord\(shell\)\}/);
  assert.match(wall, /\{NO_WORD\}/);
  assert.doesNotMatch(wall, /\{shell \? "Run it" : "Allow"\}/);
});

test("The Wall shows its pick ring for keys the Wall itself takes, not for typing in a field or pressing a shortcut", () => {
  const wall = code("Wall.tsx");
  const onKey = between(wall, "const onKey = (e: KeyboardEvent) => {", 'if (e.key === "Escape") return void');
  const ring = onKey.indexOf("setKeys(true)");
  assert.ok(ring >= 0, "the pick ring is never shown");
  assert.ok(ring > onKey.indexOf('t?.closest("input, textarea, select'), "typing in a field shows the pick ring");
  assert.ok(ring > onKey.indexOf("if (e.metaKey || e.ctrlKey || e.altKey) return;"), "a shortcut shows the pick ring");
});

test("The Dock badge and the menu bar item count what the sidebar's pill counts: a finished session you haven't read is news, not a need", () => {
  const app = code("App.tsx");
  assert.match(app, /const needs = threads\.filter\(\(t\) => statusKind\(t\) === "needs"\)\.length;/);
  assert.match(app, /needs: live\.filter\(\(t\) => statusKind\(t\) === "needs"\)\.map\(/);
  assert.doesNotMatch(between(app, "const needs = threads", "useEffect(() => bridge.status("), /needsYou\(/, "the Dock or the tray still counts news as a need");
  // What the two tests say of one finished session not yet read: the Dock now follows the pill's.
  const news = thread({ status: "done", unread: true });
  assert.equal(needsYou(news), true);
  assert.equal(statusKind(news), "done");
  assert.equal(statusKind(thread({ status: "waiting", unread: true })), "needs");
  // The sidebar's note no longer says The Wall counts Liner Security's sessions.
  assert.doesNotMatch(src("Sidebar.tsx"), /Liner Security's too: The Wall, the Dock and the tray count them\./);
});

/* ---------- The details card, the Reviewer ---------- */

test("The details card shows Commit and Push only when they can act, by the same test as the environment menu", () => {
  const env = code("Env.tsx");
  assert.match(env, /const commitShows = \(files: number, then: Then, ahead: number\) => files > 0 \|\| then === "pr" \|\| \(then === "push" && ahead > 0\);/);
  assert.match(env, /const commitShown = commitShows\(files, then, status\?\.ahead \?\? 0\);/);
  const card = fn(env, "export function DetailsCard(");
  assert.match(card, /\{files === 0 && commitShows\(files, then, ahead\) && \(/, "the card offers a Push with nothing to push, or a Commit with nothing to commit");
  assert.doesNotMatch(card, /then === "commit"\}/, "the card still draws a Commit it can't press");
  // What the card knows of the branch, asked again as it can change.
  assert.match(card, /rpc\("git\.status", \{ projectId: project\.id, threadId: thread\.id \}\)\.then\(\(g\) => live && setAhead\(g\.ahead\)/);
  assert.match(card, /\}, \[thread\.id, thread\.turns, running, files === 0, pushed\]\);/);
});

/* ---------- Liner Design ---------- */

test("The design canvas measures where the say bar may sit in a layout effect, never in a render", () => {
  const canvas = code("design/Canvas.tsx");
  const sayAt = between(canvas, "const sayAt = (() => {", "})();");
  assert.doesNotMatch(sayAt, /getBoundingClientRect/, "the say bar's place still reads the layout in each render");
  assert.match(canvas, /useLayoutEffect\(\(\) => \{\s*const cv = root\.current;\s*if \(!picking \|\| !cv\) return;[\s\S]*?new ResizeObserver\(read\);[\s\S]*?\}, \[picking\]\);/);
});

test("Liner Design's top row refits from the fold it has, and only when its widths change", () => {
  const fold = fn(code("design/DesignFace.tsx"), "function useFold(");
  assert.doesNotMatch(fold, /let level = 0;/, "every change folds the row up again from the top");
  assert.match(fold, /let level = Math\.min\(FOLDS, Number\(el\.dataset\.fold\) \|\| 0\);/);
  assert.match(fold, /if \(widths\(\) === was\) return;/);
  // The zoom's number left the row in the redraw (2026-12-13, it is the canvas's chip), so every change in the row is heard;
  // widths() still keeps a change that moves nothing from refolding it.
  assert.match(fold, /const mo = new MutationObserver\(later\);/);
  assert.doesNotMatch(fold, /ld-zoom/);
});

test("A design tab's unused mark is gone, with the imports only it used", () => {
  const tabs = code("design/Tabs.tsx");
  assert.doesNotMatch(tabs, /markOfTab/);
  assert.doesNotMatch(tabs, /markStateOf|MarkState/);
});

/* ---------- ⌘K, and the ask and the message box ---------- */

test("⌘K lists Recent sessions only while nothing is typed: a session that matches a search is under Sessions", () => {
  const app = code("App.tsx");
  assert.match(app, /const recent = asked \? \[\] : threads\.filter\(/);
  assert.match(src("App.tsx"), /With nothing typed, the five sessions last at work come first under Recent sessions/);
});

test("⌘K's Delete this session opens the small dialog every Delete asks in, and the panel still hears its pages come and go", () => {
  // Board 5 topic 6: the ask is DeleteSession.tsx (system.tsx ConfirmDialog), not a page of ⌘K, so nothing marks the panel.
  const app = code("App.tsx");
  assert.match(app, /const DELETE_ASK = "Delete this session";/);
  assert.match(app, /label: DELETE_ASK,/);
  assert.match(app, /onSelect: \(\) => setDeleting\(here\),/);
  // Its close hands the focus back too (polish-b-review-ui.test.ts).
  assert.match(app, /\{deleting && <DeleteSession thread=\{deleting\} onClose=\{deleteAsked\} onGone=\{\(\) => leave\(deleting\.id\)\} \/>\}/);
  assert.doesNotMatch(app, /data-delete-ask/);
  assert.match(app, /const panel = document\.querySelector<HTMLElement>\("\.l-cmd \.l-cmd__panel"\);/);
  assert.match(app, /mo\.observe\(field, \{ childList: true \}\);/);
});

test("The ask and the message box don't import each other: the access levels' icons are a leaf of their own", () => {
  const ask = code("Ask.tsx");
  assert.doesNotMatch(ask, /from "\.\/Composer"/, "Ask.tsx still imports the message box, which imports Ask.tsx");
  assert.match(ask, /import \{ ACCESS_ICONS \} from "\.\/access-icons";/);
  assert.match(code("Composer.tsx"), /import \{ ACCESS_ICONS \} from "\.\/access-icons";/);
  assert.doesNotMatch(code("Composer.tsx"), /export const ACCESS_ICONS/);
  const leaf = code("access-icons.ts");
  assert.deepEqual([...leaf.matchAll(/from "([^"]+)"/g)].map((m) => m[1]).sort(), ["./icons", "@contracts", "react"]);
});

/* ---------- The lead's rulings ---------- */

test("Agents at work are counted in one wording everywhere: N agents working, and 1 agent working", () => {
  assert.match(code("Composer.tsx"), /\{plural\(working, "agent"\)\} working\n/);
  assert.doesNotMatch(code("Composer.tsx"), /"works" : "work"/);
  assert.match(code("SideList.tsx"), /return \{ text: `\$\{plural\(agents, "agent"\)\} working` \};/);
  assert.match(code("Wall.tsx"), /`\$\{plural\(t\.agentsAtWork \?\? 0, "agent"\)\} working in the background`/);
  assert.match(code("Crew.tsx"), /\(working \? `\$\{plural\(working, "agent"\)\} working` : "Nobody works now"\)/);
  for (const file of ["Composer.tsx", "SideList.tsx", "Wall.tsx", "Crew.tsx", "Sidebar.tsx", "Timeline.tsx", "Env.tsx"]) assert.doesNotMatch(code(file), /"agent"\)\}( still)? at work/, `${file} says "at work"`);
});

test("Home's and Liner Design's choices in the + menu hand it 14px icons, the size its rows draw", () => {
  assert.match(code("Home.tsx"), /label: "Mode",\s*icon: <I\.code size=\{14\} \/>,/);
  const dock = between(code("design/Dock.tsx"), "const choices: PlusChoice[] = [", "];");
  const home = between(code("design/DesignHome.tsx"), "const choices: PlusChoice[] = [", "];");
  for (const [name, list] of [["design/Dock.tsx", dock], ["design/DesignHome.tsx", home]] as const) {
    const icons = [...list.matchAll(/icon: <[ID]\.\w+ size=\{(\d+)\} \/>/g)].map((m) => m[1]);
    assert.ok(icons.length >= 2, `${name}'s choices lost their icons`);
    assert.deepEqual([...new Set(icons)], ["14"], `${name} hands the + menu icons at ${icons.join(", ")}`);
  }
});

test("Home's words are looked for when something changes size, never once a second, and the whale keeps its water down under them in its own drawing", () => {
  const keep = fn(code("Dots.tsx"), "export function keepOffWords(");
  assert.doesNotMatch(keep, /setInterval/, "the rectangle round Home's words is measured on a timer");
  assert.match(keep, /const ro = new ResizeObserver\(\(\) => measure\(\)\);/);
  assert.match(keep, /const watch = \(el: Element\) => void \(watched\.has\(el\) \|\| \(watched\.add\(el\), ro\.observe\(el\)\)\);/);
  assert.match(keep, /window\.addEventListener\("resize", measure\);/);
  assert.match(keep, /onCalm\(z && z\.map\(Math\.round\)\);/);
  assert.doesNotMatch(keep, /data-calm/, "the canvas still carries a mask while it moves");
  // The sea draws each kind of dot (its size and its shade under the words) as one path, in one pass over the lit cells.
  const sea = code("Sea.tsx");
  assert.match(sea, /calm\(z: number\[\] \| null\) \{\s*calmBox = z;\s*workOutCalm\(\);\s*if \(!raf && !timer\) paint\(\);/);
  assert.match(sea, /for \(let k = 0; k < nTouched; k\+\+\) if \(level\[k\] !== 255\) order\[kinds\[level\[k\]\]\+\+\] = touched\[k\];/);
});
