/*
  "On this session", the one list at a page's right (2026-12-26): what it holds, when it is the small rail, that your choice is kept, and that
  the chat has its room beside either. It took the place of the session details card. The rules are run (session-list.ts, surface-row.ts,
  dock.ts) and the room is worked out from the stylesheet's own expression; the wiring is read as text, as the UI has no DOM runner here.
  Run with `node --test engine/test/session-list.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import * as dock from "../../ui/src/app/dock.ts";
import { tipPlace } from "../../ui/src/app/motion.ts";
import { ASIDE_AFTER_MS, asideIn, BACK_AFTER_MS, CARD_LEAVE_MS, CARD_OPEN_MS, foldList, listShape, listSmall, onFoldList, openMenus, RAIL_FROM, roomOfPage, rowsCard, setListSmall, showList, WIDE_FROM } from "../../ui/src/app/session-list.ts";
import { ALWAYS, MENU_ORDER, prShort, START_HERE, surfaceRows } from "../../ui/src/app/surface-row.ts";

const at = (path: string) => new URL(`../../ui/src/app/${path}`, import.meta.url);
const read = (path: string) => readFileSync(at(path), "utf8");
const sheet = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "");
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};
const value = (css: string, sel: string, prop: string) => {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1].split(/,(?![^()]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(sel)) {
    const v = m[2].match(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+);`))?.[1].trim();
    if (v !== undefined) return v;
  }
};

test("The list is wide where the page has room and you left it so, the rail in a half and in a narrow page, and nothing only where even the rail has no room", () => {
  assert.equal(listShape({ room: "wide", half: false, small: false }), "list");
  assert.equal(listShape({ room: "wide", half: false, small: true }), "rail");
  assert.equal(listShape({ room: "narrow", half: false, small: false }), "rail");
  // A half that is wide (split down) has the rail all the same, as both halves are drawn.
  assert.equal(listShape({ room: "wide", half: true, small: false }), "rail");
  assert.equal(listShape({ room: "tight", half: true, small: false }), "none");
  assert.deepEqual([WIDE_FROM - 1, WIDE_FROM, RAIL_FROM - 1, RAIL_FROM].map(roomOfPage), ["narrow", "wide", "tight", "narrow"]);
});

test("Folding the list is one choice for every session and launch, and a page too narrow for it leaves the choice as it was", () => {
  setListSmall(false);
  foldList();
  assert.equal(listSmall(), true, "⌘K with no session on screen folds nothing");
  showList();
  assert.equal(listSmall(), false);
  // A page on screen that keeps the press to itself (it lays the list over the page) changes nothing for the others.
  const off = onFoldList(() => true);
  foldList();
  assert.equal(listSmall(), false, "a narrow page's press changed the choice of every session");
  off();
  assert.match(read("session-list.ts"), /localStorage\.setItem\(KEY, next \? "small" : "wide"\)/, "the choice isn't kept across launches");
  const session = read("Session.tsx");
  assert.match(session, /if \(half \|\| room !== "wide"\) return void \(room !== "tight" && setOver\(true\)\);\s*setListSmall\(false\);/, "« in a narrow page or a half changes the remembered choice");
  assert.match(session, /if \(is\(e, "surface\.session"\)\) return void \(e\.preventDefault\(\), !e\.repeat && foldRef\.current\(\)\);/, "the list has no key");
});

test("The rows step aside a moment after a team starts and are back a while after it is done, and nothing turns while you are in the list", () => {
  const on = { works: true, aside: false, held: false, fresh: false };
  assert.equal(asideIn(on), ASIDE_AFTER_MS);
  assert.equal(asideIn({ ...on, works: false, aside: true }), BACK_AFTER_MS);
  assert.equal(asideIn({ ...on, aside: true }), undefined);
  assert.equal(asideIn({ ...on, works: false }), undefined);
  // Under the pointer, the keyboard, an open card or a menu of the list's nothing moves, whichever way it was to turn.
  assert.equal(asideIn({ ...on, held: true }), undefined);
  assert.equal(asideIn({ ...on, works: false, aside: true, held: true }), undefined);
  // A session opened with its team at work has them aside at once; that its team is done is waited out all the same.
  assert.equal(asideIn({ ...on, fresh: true }), 0);
  assert.equal(asideIn({ ...on, works: false, aside: true, fresh: true }), BACK_AFTER_MS);
  assert.ok(BACK_AFTER_MS >= 1000, "one round of agents after another opens and shuts the list");
  const list = read("OnSession.tsx");
  assert.match(list, /const works = Boolean\(team && takesList\(team\)\);/, "a team that is paused, done or gone keeps the rows aside");
  assert.match(list, /asideIn\(\{ works, aside, held: near \|\| shown \|\| menu, fresh: /);
  assert.match(list, /useState\(\(\) => works \|\| \(!team && \(thread\.agentsAtWork \?\? 0\) > \(isSwarm\(thread\) \? 0 : 1\)\)\)/, "the rows come and go as a session with a team at work opens");
});

/** The card over a made-up clock: `pass` lets time go by. */
function carded() {
  const at = { open: false, shows: 0 };
  let now = 0;
  let id = 0;
  const timers = new Map<number, { run: () => void; at: number }>();
  const card = rowsCard({ show: (open) => ((at.open = open), at.shows++), set: (run, ms) => (timers.set(++id, { run, at: now + ms }), id), clear: (t) => void timers.delete(t as number) });
  const pass = (ms: number) => {
    now += ms;
    for (const [k, t] of [...timers]) if (t.at <= now) (timers.delete(k), t.run());
  };
  return { at, card, pass, timers };
}

test("Pointed at, the title opens its card, one that only passes opens nothing, and the way from the title into the card doesn't shut it", () => {
  const { at, card, pass, timers } = carded();
  card.point(true);
  pass(CARD_OPEN_MS - 1);
  card.point(false);
  pass(5000);
  assert.equal(at.open, false, "a pointer on its way somewhere else opened it");
  card.point(true);
  pass(CARD_OPEN_MS);
  assert.equal(at.open, true);
  card.point(false);
  pass(CARD_LEAVE_MS - 1);
  card.point(true);
  pass(5000);
  assert.equal(at.open, true, "it went under a pointer that crossed to it");
  card.point(false);
  pass(CARD_LEAVE_MS);
  assert.equal(at.open, false);
  assert.equal(timers.size, 0);
});

test("The card never goes under a menu one of its rows has open, and goes once that is shut with nobody in it", () => {
  const { at, card, pass } = carded();
  card.press("mouse");
  card.point(true);
  card.menu(true);
  card.point(false);
  pass(5000);
  assert.equal(at.open, true, "the Reviewer's menu lost the row it hangs from");
  card.menu(false);
  pass(CARD_LEAVE_MS);
  assert.equal(at.open, false);
});

test("The keyboard opens the card at the title, keeps it while it is in it, and shuts it by leaving; a key or a finger on the title turns it, a mouse keeps what its pointing opened", () => {
  const { at, card, pass } = carded();
  card.reach(true, true);
  assert.equal(at.open, true);
  card.reach(true);
  pass(5000);
  assert.equal(at.open, true);
  card.reach(false);
  pass(CARD_LEAVE_MS);
  assert.equal(at.open, false);
  card.press("key");
  assert.equal(at.open, true);
  card.press("key");
  assert.equal(at.open, false);
  card.press("key");
  card.reach(false);
  pass(CARD_LEAVE_MS);
  assert.equal(at.open, false, "opened by Enter after an Escape, it stays when the keyboard goes on");
  card.press("finger");
  card.reach(false);
  pass(5000);
  assert.equal(at.open, true, "what a finger opened goes because no keyboard is in it");
  card.press("finger");
  assert.equal(at.open, false);
  card.point(true);
  pass(CARD_OPEN_MS);
  card.press("mouse");
  assert.equal(at.open, true, "a click on the title one points at shuts what it opened");
});

test("A menu that goes with its row counts as shut, so the rows come back and the card goes: the row says so itself, and stays for as long as its own menu is open", () => {
  const { at, card, pass } = carded();
  let held = false;
  const turn = openMenus((any) => ((held = any), card.menu(any)));
  const reviewer = Symbol();
  const allowed = Symbol();
  card.press("mouse");
  turn(reviewer, true);
  pass(5000);
  assert.deepEqual([held, at.open], [true, true]);
  // The row goes with its menu open, and says it is shut on its way.
  turn(reviewer, false);
  pass(CARD_LEAVE_MS);
  assert.deepEqual([held, at.open], [false, false], "the rows stay gone for good, or the card open");
  // One row's going never shuts what another has open, and a row that had nothing open says nothing.
  turn(allowed, true);
  turn(reviewer, false);
  assert.equal(held, true);
  turn(allowed, false);
  assert.equal(held, false);
  const list = read("OnSession.tsx");
  assert.match(list, /menus\.turn\(row, false\);\s*if \(at\.current\?\.contains\(document\.activeElement\)\) menus\.left\(\);\s*\},\s*\[\],/, "a row goes without a word of its menu, or drops the keyboard");
  assert.match(list, /return there \|\| open \? <OneMenu /, "a press in a row's menu takes the row and the menu from under the pointer");
  assert.equal((list.match(/<Pop\b/g) ?? []).length, 2, "a menu of the wide list's opens by another way than its row's (the other is the rail's)");
  assert.match(list, /turn: openMenus\(\(any\) => \(setMenu\(any\), card\.menu\(any\)\)\)/);
});

test("Where you are is read off the page for as long as it holds something up, since what goes with the keyboard or the pointer in it may say nothing", () => {
  const list = read("OnSession.tsx");
  const look = span(list, "const look = () => {\n    const pointed = ", "\n  };");
  assert.match(look, /if \(!pointed\(nav\.current\)\) here\.current\.over = false;/);
  assert.match(look, /if \(!key \|\| !nav\.current\?\.contains\(at\)\) here\.current\.keyed = false;/);
  assert.match(look, /card\.point\(false\);[\s\S]*card\.reach\(false\);[\s\S]*say\(\);/);
  const waits = span(list, "const waits = shown || (near && works !== aside);", "}, [waits]);");
  assert.match(waits, /if \(!waits\) return;[\s\S]*const t = window\.setInterval\(look, LOOK_AGAIN_MS\);/, "it looks for no reason, or not while the rows wait");
  // Escape puts the keyboard on a row though a mouse went there: that mouse used elsewhere is leaving too.
  assert.match(waits, /< MOVED_PX \|\| nav\.current\?\.contains\(e\.target as Node\) \|\| above\(e\.target\)\) return;\s*here\.current\.keyed = false;\s*card\.reach\(false\);/);
  assert.match(list, /if \(!works && title\.current && title\.current === document\.activeElement\) toHead\(null\);/, "the keyboard is dropped as the title goes");
  assert.match(list, /if \(back\.current\) return;/);
});

test("Shut by Escape, a press elsewhere or a row, the card stays shut under a resting pointer and opens again as you come back to it", () => {
  const { at, card, pass } = carded();
  card.point(true);
  pass(CARD_OPEN_MS);
  card.shut();
  pass(5000);
  assert.equal(at.open, false);
  card.point(false);
  card.point(true);
  pass(CARD_OPEN_MS);
  assert.equal(at.open, true, "it took the pointer to be in it still");
  const shows = at.shows;
  card.shut();
  card.shut();
  assert.equal(at.shows, shows + 1);
});

test("Aside, the title says it opens something, names how many files are changed, and keeps in sight what must not be missed: a blocked change and what the agents have ready or ask", () => {
  const list = read("OnSession.tsx");
  const wide = span(list, "export function OnSession(", "export function OnSessionRail(");
  assert.match(wide, /className="lc-on-t l-focus" aria-expanded=\{shown\} aria-controls=\{life\.mounted \? id : undefined\}/);
  assert.match(wide, /`On this session, \$\{changes\} \$\{changes === 1 \? "file" : "files"\} changed`/);
  assert.match(wide, /<Unfold open=\{!aside\}>\s*<Rows [^\n]*onOpen=\{onOpen\} menus=\{menus\} \/>\s*<\/Unfold>\s*<Unfold open=\{aside\}>\s*<ReadyRow thread=\{thread\} \/>\s*<ReviewerRow reviewer=\{reviewer\} menus=\{menus\} there=\{reviewer\.state === "blocked"\} \/>\s*<\/Unfold>/);
  // The card has the list's own rows, and a row of it takes you there and shuts it.
  assert.match(wide, /<Rows [^\n]*onOpen=\{\(t\) => \(card\.shut\(\), onOpen\(t\)\)\} menus=\{menus\} \/>/);
  const css = sheet("session-page.css");
  assert.equal(value(css, ".lc-on-card", "position"), "absolute", "the card pushes the list down");
  assert.equal(value(css, ".lc-on-card", "overflow"), "hidden auto");
  const still = [...read("session-page.css").matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  assert.match(still, /\.lc-on-card,\s*\.lc-on-card\[data-closing\] \{\s*transition: none;/);
});

test("Escape shuts a menu of the card first, then the card, then the list where that lies over the page", () => {
  assert.match(read("Session.tsx"), /\|\| overAt\.current\?\.querySelector\("\.lc-on-card:not\(\[data-closing\]\)"\)\) return;/, "the list goes with its card");
  const list = read("OnSession.tsx");
  assert.match(list, /e\.key !== "Escape" \|\| e\.isComposing \|\| e\.defaultPrevented \|\| document\.querySelector\(`\$\{LAYER\}\.lc-pop-panel:not\(\[data-closing\]\)`\)\) return;/);
  // The keyboard goes back to the title, which doesn't open it again by that.
  assert.match(list, /back\.current = true;\s*\(el \?\? nav\.current\?\.querySelector<HTMLElement>\("\.lc-on-fd"\)\)\?\.focus\(\{ preventScroll: true \}\);\s*back\.current = false;/);
  assert.match(list, /if \(panel\.current\?\.contains\(document\.activeElement\)\) toTitle\(\);\s*card\.shut\(\);/);
  assert.match(list, /if \(back\.current\) return;[\s\S]{0,120}card\.reach\(/);
});

test("The Reviewer's row says the model that will read, whole or by its short name, and it is said the same in the page's menu and on the rail", () => {
  const session = read("Session.tsx");
  const say = span(session, "function useReviewer(", "\n}\n");
  assert.match(say, /const who = !state && now \? modelLabel\(now, providers\) : undefined;/, "it names a model though there is newer to say");
  assert.match(say, /const word = who \?\? \(/);
  assert.doesNotMatch(say, /"On"/);
  assert.match(say, /\{ short: shortModel\(who\) \}/);
  const list = read("OnSession.tsx");
  assert.match(list, /at\.current\.scrollWidth > at\.current\.clientWidth && setTight\(true\)/);
  assert.equal((list.match(/<ReviewerWord key=\{reviewer\.word\} reviewer=\{reviewer\} \/>/g) ?? []).length, 1);
  assert.match(read("SessionTop.tsx"), /value=\{<ReviewerWord key=\{reviewer\.word\} reviewer=\{reviewer\} \/>\} label=\{reviewerSaid\(reviewer\)\}/);
  assert.match(list, /tip=\{`Reviewer: \$\{reviewer\.word\}`\}/);
  // A model's name is written as it is, and "Reviewer" is never cut for it.
  assert.match(list, /r\.short === undefined \? r\.word\.toLowerCase\(\) : r\.word/);
  assert.match(sheet("session-page.css"), /:is\(\.lc-on-r, \.lc-row\):has\(\.lc-rvw-word\[data-name\]\) > :is\(\.lc-on-n, \.lc-row-t\) \{\s*flex: 1 0 auto;/);
});

test("The Reviewer has its own icon wherever it is meant, and Design one icon in the list, the rail and Liner Design", () => {
  const icons = read("icons.tsx");
  assert.match(icons, /\n {2}reviewer: ph\(EyeglassesIcon\),/);
  assert.match(icons, /\n {2}design: ph\(PaintBrushIcon\),/);
  for (const n of ["design: n(PaintBrushIcon)", 'designOn: n(PaintBrushIcon, { weight: "fill" })', "newDesign: withPlus(PaintBrushIcon)"]) assert.ok(icons.includes(n), n);
  assert.doesNotMatch(icons, /PenNib/);
  for (const file of ["OnSession.tsx", "SessionTop.tsx", "Crew.tsx", "Review.tsx", "Agentic.tsx", "PrOver.tsx"]) {
    assert.match(read(file), /<I\.reviewer size=/, file);
    assert.doesNotMatch(read(file), /<I\.shield /, `${file} still draws the Reviewer as Permissions`);
  }
  assert.match(read("Timeline.tsx"), /<ModelMark kind=\{markOf\(review\.reviewer\)\} size=\{12\} \/> : <I\.reviewer size=\{12\} \/>/);
  // The shield stays with Permissions.
  assert.match(read("Settings.tsx"), /permissions: <I\.shield size=\{18\} \/>/);
});

test("The list steps aside for the panel, an app's own view and a mirror, and goes away over the page at a press elsewhere or Escape, after a menu it opened", () => {
  const session = read("Session.tsx");
  assert.match(session, /const lists = !dock\.open && !thread\.remote && view === "chat";/);
  assert.match(session, /if \(dock\.open\) setDock\(hideDock\);/, "its key does nothing you can see while the panel is open");
  const over = span(session, "    if (!over) return;", "}, [over]);");
  assert.match(over, /overAt\.current\?\.contains\(e\.target\) \|\| e\.target\.closest\("\.lc-layer, \.lc-on-big, dialog"\)/, "a press in the Reviewer's menu puts the list under it away");
  assert.match(over, /e\.key !== "Escape" \|\| e\.isComposing \|\| e\.defaultPrevented \|\| anyModal\(document\.querySelectorAll\(MODAL\)\) \|\| document\.querySelector\("\.lc-layer\.lc-pop-panel:not\(\[data-closing\]\)"\)/, "Escape closes the list before the menu over it");
  assert.match(over, /window\.addEventListener\("keydown", onKey, true\);/);
  assert.match(over, /window\.removeEventListener\("keydown", onKey, true\)/);
  // » and « take each other's place, so the keyboard goes on on the other.
  assert.match(session, /over \|\| shape === "list" \? "\.lc-on:not\(\[data-closing\]\) \.lc-on-fd" : "\.lc-on-big"/);
});

test("The list and the rail start under what Liner Security pins over the chat, however tall it is", () => {
  const session = read("Session.tsx");
  // Where the chat starts is where the pinned card ends, and the chat's box gets another height when that card does.
  const under = span(session, "const pinned = Boolean(slot?.pin);", "}, [pinned]);");
  assert.match(under, /setUnder\(el\.offsetTop\)/);
  assert.match(under, /new ResizeObserver\(read\);\s*ro\.observe\(el\);/, "a card that gets another line runs under the list");
  assert.match(session, /<div ref=\{stageAt\} className="lc-stage"/);
  assert.match(session, /under !== undefined \? \{ "--lc-on-top": `\$\{under\}px` \} : \{\}/);
  assert.equal(value(sheet("session-page.css"), ".lc-on-at", "top"), "var(--lc-on-top, var(--lc-head))");
});

test("Folded or opened by its key with the keyboard in the list, the keyboard goes on on the other shape's arrow", () => {
  assert.match(read("Session.tsx"), /const fold = \(\) => \{[^\n]*\n[^\n]*\n\s*if \(document\.activeElement\?\.closest\("\.lc-on-at"\)\) pressed\.current = true;\s*if \(over\)/);
});

test("The list has Changes, Files, Terminal, Browser and Design, the pull request only once there is one, then the Reviewer, what is allowed here while there is something, and the team", () => {
  const list = read("OnSession.tsx");
  assert.match(list, /const parts: Part\[\] = PANEL_FIRST\.map\(/);
  assert.match(list, /if \(thread\.pr\) \{\s*const pr = prShort\(thread\.pr\);/);
  const rows = span(list, "function Rows(", "\n}\n");
  assert.match(rows, /\{p\.id === "changes" && <ReadyRow thread=\{thread\} \/>\}/, "what the agents have ready isn't right under Changes");
  assert.match(rows, /const n = allowed\.yeses\.length;[\s\S]*<MenuRow\s*there=\{n > 0\}/, "Allowed here shows with nothing allowed");
  assert.ok(rows.indexOf("parts.map") < rows.indexOf("<ReviewerRow") && rows.indexOf("<ReviewerRow") < rows.indexOf("Allowed here"));
  const wide = span(list, "export function OnSession(", "export function OnSessionRail(");
  assert.ok(wide.indexOf("<Rows ") < wide.indexOf("<TeamRows"));
  // No setup, no way to add a script, no bot, no Land: the owner's rules for it.
  assert.doesNotMatch(list, /Setup|Add a script|Land\b|BotFace/);
  const rail = list.slice(list.indexOf("export function OnSessionRail("));
  assert.match(rail, /\{reviewer\.on && \(/, "a Reviewer that is off takes a place in the rail");
  assert.match(rail, /const n = p\.id === "changes" \? p\.end : undefined;/, "the rail writes words under an icon");
  assert.match(rail, /<TeamRail thread=\{thread\} \/>/);
});

test("Browser says the port only of a page this session runs, never another session's server or one no browser shows", () => {
  assert.match(read("OnSession.tsx"), /rpc\("ports\.list", \{ threadId: thread\.id \}\)[^\n]*l\.find\(\(x\) => x\.owner === "session" && x\.web\)\?\.port/);
});

test("A pull request's row says its checks in a word or two, with how many failed", () => {
  const pr = (state: string, checks?: { state: string; failed?: number }) => prShort({ number: 7, state, ...(checks ? { checks } : {}) } as never);
  assert.deepEqual(pr("OPEN", { state: "failed", failed: 2 }), { word: "2 failed", tone: "bad" });
  assert.deepEqual(pr("OPEN", { state: "failed" }), { word: "Failed", tone: "bad" });
  assert.deepEqual(pr("OPEN", { state: "passed" }), { word: "Passed", tone: "ok" });
  assert.deepEqual(pr("OPEN", { state: "running" }), { word: "Checking", tone: "dim" });
  assert.deepEqual(pr("OPEN"), { word: "Open", tone: "dim" });
  assert.deepEqual(pr("MERGED", { state: "failed", failed: 2 }), { word: "Merged", tone: "merged" });
  assert.equal(pr("CLOSED").word, "Closed");
});

/** The room the chat gives up, from the stylesheet's own words, in a page `w` wide with a measure of `m`, for a list or a rail (`room`). */
const roomAt = (expr: string, w: number, m: number, room: number) => {
  const js = expr.replace(/var\(--lc-room-w\)/g, String(room)).replace(/var\(--lc-room-at\)/g, String(w)).replace(/var\(--lc-measure\)/g, String(m)).replace(/(\d+(?:\.\d+)?)px/g, "$1").replace(/\bmax\(/g, "Math.max(").replace(/\bmin\(/g, "Math.min(");
  assert.match(js, /^[\d\s.+\-*/(),Mathmaxin]+$/, `the room is no longer plain arithmetic: ${js}`);
  return Function(`return ${js};`)() as number;
};

test("The chat and the message box never run under the list or the rail, and folding the list never moves the chat to the left", () => {
  const css = sheet("session-page.css");
  const foot = (room: string) => `.lc-thread[data-room="${room}"] > .lc-thread-foot`;
  const both = '.lc-thread:is([data-room="list"], [data-room="rail"]) > .lc-thread-foot';
  const app = sheet("app.css");
  const expr = value(app, ".lc-thread > .lc-thread-foot", "--lc-card-room")!;
  assert.ok(expr, "the room isn't worked out where the message box is");
  assert.equal(value(app, ".lc-thread > .lc-stage > .lc-scroll", "--lc-card-room"), expr, "the chat and the box make different room");
  assert.doesNotMatch(css, /--lc-card-room:/, "the room is worked out in two places");
  const wide = parseInt(value(css, both, "--lc-room-w")!);
  const small = parseInt(value(css, foot("rail"), "--lc-room-w")!);
  const right = 12;
  assert.equal(value(css, ".lc-on-at", "right"), `${right}px`);
  const listW = parseInt(value(css, ".lc-on", "width")!);
  const railW = parseInt(value(css, ".lc-on-rail", "width")!);
  assert.deepEqual([listW, railW], [216, 36]);
  const measure = (w: number) => (w >= 1120 ? Math.min(840, Math.max(720, 0.58 * w)) : 720);
  /** Where the box ends, from the page's left. It stands in the middle of what is left, as wide as the measure and its sides, 14 in from its own edge. */
  const boxEnd = (w: number, room: number) => (w - room + Math.min(w - room, measure(w) + 60)) / 2 - 14;
  for (const w of [WIDE_FROM, 900, 968, 1100, 1184, 1400, 1600, 1900]) assert.ok(boxEnd(w, roomAt(expr, w, measure(w), wide)) <= w - right - listW - 8, `at ${w} the message box runs under the list`);
  for (const w of [RAIL_FROM, 420, 480, 560, 700, WIDE_FROM, 968, 1184, 1600]) {
    const rail = roomAt(expr, w, measure(w), small);
    assert.ok(boxEnd(w, rail) <= w - right - railW - 8, `at ${w} the message box runs under the rail`);
    if (w >= WIDE_FROM) assert.ok(rail <= roomAt(expr, w, measure(w), wide), `at ${w} folding the list takes more room from the chat`);
  }
  // Up as the session opened it moves nothing; a change seen here eases the chat over (app.css, data-card).
  const session = read("Session.tsx");
  assert.match(session, /const cardRoom = roomOf \? \(listMoved\.current \? "open" : "on"\) : listMoved\.current \? "shut" : undefined;/);
  assert.match(session, /if \(settled\.current\) listMoved\.current = true;/, "a session opened in a narrow page slides its chat as it comes");
});

test("A long list scrolls in itself, ends over the terminal, and laid over the page it ends over the message box", () => {
  const css = sheet("session-page.css");
  for (const part of [".lc-on-in", ".lc-on-rail"]) assert.equal(value(css, part, "overflow"), "hidden auto", `${part} runs on past its room`);
  assert.equal(value(css, ".lc-on-in", "min-height"), "0");
  for (const part of [".lc-on", ".lc-on-rail"]) assert.match(value(css, part, "max-height")!, /^calc\(100% - \d+px\)$/);
  assert.match(value(css, ".lc-on-at[data-below]", "bottom")!, /var\(--lc-below-h\)/);
  assert.match(value(css, ".lc-on-over", "height")!, /100% - var\(--lc-on-foot\)/);
  assert.match(read("Session.tsx"), /"--lc-on-foot": `\$\{foot\.current\?\.offsetHeight \?\? 132\}px`/);
});

test("With Reduce motion the list and the rail change at once", () => {
  const css = read("session-page.css");
  const still = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).find((b) => b.includes(".lc-on-rail"));
  assert.match(still ?? "", /\.lc-on,\s*\.lc-on-rail,\s*:is\(\.lc-on, \.lc-on-rail\)\[data-closing\] \{\s*transition: none;/);
});

test("An icon of the rail has its name in a tip at its left, where it lies over none of the others, and under it where there is no room", () => {
  const button = { left: 1228, top: 100, width: 28, height: 28 };
  assert.deepEqual(tipPlace(button, { width: 80, height: 24 }, 1280, 820, undefined, undefined, true), { left: 1142, top: 102, side: "left" });
  assert.equal(tipPlace({ ...button, left: 40 }, { width: 80, height: 24 }, 1280, 820, undefined, undefined, true).side, "bottom");
  assert.match(read("OnSession.tsx"), /<nav className="lc-on-rail"[^\n]*data-tips="left"/);
});

test("Session is no surface of the panel, and nothing of the details card is left: a kept layout loses its tab", () => {
  assert.equal(existsSync(at("SessionInfo.tsx")), false, "the Session surface's file is back");
  assert.doesNotMatch(read("Surfaces.tsx"), /id: "session"/);
  for (const list of [MENU_ORDER, ALWAYS, [...START_HERE]]) assert.ok(!list.includes("session"), "a + or start page list names Session");
  const rows = surfaceRows(["session", "changes", "files", "browser"], { agents: false, pr: false, canvas: false, device: false, open: ["session"] });
  assert.ok(!rows.top.includes("session") && !rows.more.includes("session"), "+ or More lists Session, even as an open tab");
  assert.deepEqual(dock.GONE_TABS, ["session"]);
  assert.equal(dock.isEmptyOpen(dock.readDock({ open: true, full: false, panes: [{ tabs: ["session"], tab: "session" }], at: 0 })!), true);
  const session = read("Session.tsx");
  assert.match(session, /tab === "session" \? openList\(\) :/, "asking for the Session surface opens a tab");
  for (const file of ["Session.tsx", "Env.tsx", "DetailsParts.tsx", "SessionTop.tsx"]) assert.doesNotMatch(read(file), /DetailsCard|CardContext|CardSetup|"\.lc-pin"/, `${file} still draws the card`);
  assert.doesNotMatch(sheet("app.css"), /\.lc-(?:pin|dcard|dr|dfold|envp)\b|\.lc-d[ac]-|\[data-room="card"\]/, "the card's rules are left behind");
  // The key keeps its id, so a binding of yours still works.
  assert.match(read("keymap.ts"), /\["session", "Session", "i"\]/);
});

test("The Reviewer's row opens its menu beside the list, and its settings shut that menu as Settings opens", () => {
  const session = read("Session.tsx");
  assert.match(span(session, "function useReviewer(", "\n}\n"), /menu: \(close\) => <ReviewerMenu thread=\{thread\} on=\{on\} close=\{close\} \/>/);
  const list = read("OnSession.tsx");
  assert.equal((list.match(/\{reviewer\.menu\}/g) ?? []).length, 2, "the wide list and the rail don't open the same menu");
});
