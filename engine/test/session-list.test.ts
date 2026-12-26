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
import { foldList, listShape, listSmall, onFoldList, RAIL_FROM, roomOfPage, setListSmall, showList, WIDE_FROM } from "../../ui/src/app/session-list.ts";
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
  const wide = span(list, "export function OnSession(", "export function OnSessionRail(");
  assert.match(wide, /\{p\.id === "changes" && <ReadyRow thread=\{thread\} \/>\}/, "what the agents have ready isn't right under Changes");
  assert.match(wide, /\{allowed\.yeses\.length > 0 && \(\s*<Pop/, "Allowed here shows with nothing allowed");
  assert.ok(wide.indexOf("Reviewer") < wide.indexOf("Allowed here") && wide.indexOf("Allowed here") < wide.indexOf("<TeamRows"));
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
