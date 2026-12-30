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
import { ASIDE_AFTER_MS, asideIn, BACK_AFTER_MS, CARD_LEAVE_MS, CARD_OPEN_MS, chatRoom, foldList, listRows, listShape, listSmall, onFoldList, openMenus, RAIL_FROM, roomOfPage, rowsCard, setListSmall, showList, WIDE_FROM } from "../../ui/src/app/session-list.ts";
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
  assert.match(wide, /<Unfold open=\{!aside\}>\s*<Rows [^\n]*onOpen=\{onOpen\} menus=\{menus\} \/>\s*<\/Unfold>\s*<Unfold open=\{aside\}>\s*<ReadyRow thread=\{thread\} \/>\s*\{reviewer && <ReviewerRow reviewer=\{reviewer\} menus=\{menus\} there=\{reviewer\.state === "blocked"\} \/>\}\s*<\/Unfold>/);
  // The card has the list's own rows, and a row of it takes you there and shuts it.
  assert.match(wide, /<Rows [^\n]*onOpen=\{\(t\) => \(card\.shut\(\), onOpen\(t\)\)\} menus=\{menus\} \/>/);
  // The open tabs go into the card with them, so the team stands right under the title.
  assert.match(wide, /<Unfold open=\{!aside && open\.length > 0\}>\s*<OpenTabs /);
  assert.match(wide, /\{open\.length > 0 && <OpenTabs [^\n]*onOpen=\{\(t\) => \(card\.shut\(\), onOpen\(t\)\)\} \/>\}/);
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
  assert.match(icons, /\n {2}reviewer: icon\(set\.Reviewer\),/);
  assert.match(icons, /\n {2}design: icon\(set\.Design\),/);
  for (const n of ["design: n(set.Design)", "designOn: n(set.DesignActive)", "newDesign: n(set.NewDesign)"]) assert.ok(icons.includes(n), n);
  assert.doesNotMatch(icons, /PenNib/);
  for (const file of ["OnSession.tsx", "SessionTop.tsx", "Crew.tsx", "Review.tsx", "Agentic.tsx", "PrOver.tsx"]) {
    assert.match(read(file), /<I\.reviewer size=/, file);
    assert.doesNotMatch(read(file), /<I\.shield /, `${file} still draws the Reviewer as Permissions`);
  }
  assert.match(read("Timeline.tsx"), /<ModelMark kind=\{markOf\(review\.reviewer\)\} size=\{12\} \/> : <I\.reviewer size=\{12\} \/>/);
  // The shield stays with Permissions.
  assert.match(read("Settings.tsx"), /permissions: <I\.shield size=\{18\} \/>/);
});

test("The list steps aside for the panel, an app's own view and a mirror with nothing to list, and goes away over the page at a press elsewhere or Escape, after a menu it opened", () => {
  const session = read("Session.tsx");
  assert.match(session, /const lists = !dock\.open && !bare && view === "chat";/);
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

test("The list has Files, Changes, the pull request only once there is one, Terminal, Browser and Design, then the Reviewer, what is allowed here while there is something, and the team", () => {
  const list = read("OnSession.tsx");
  // Files first and the pull request beside Changes, where it was last (the owner, 2026-12-28).
  assert.deepEqual(listRows([], true).rows, ["files", "changes", "pr", "terminal", "browser", "design"]);
  assert.deepEqual(listRows([], false).rows, ["files", "changes", "terminal", "browser", "design"]);
  assert.match(list, /listRows\(left\.current, Boolean\(thread\.pr\), there\?\.surfaces\)/);
  assert.match(list, /listNames\(Boolean\(thread\.pr\), there\?\.surfaces\)\.map\(partOf\)/, "the rail has another order than the list");
  const rows = span(list, "function Rows(", "\n}\n");
  assert.match(span(list, "function PartRows(", "\n}\n"), /\{p\.id === "changes" && <ReadyRow thread=\{thread\} \/>\}/, "what the agents have ready isn't right under Changes");
  assert.match(rows, /const n = allowed\.yeses\.length;[\s\S]*<MenuRow\s*there=\{n > 0\}/, "Allowed here shows with nothing allowed");
  assert.ok(rows.indexOf("<PartRows ") >= 0 && rows.indexOf("<PartRows ") < rows.indexOf("<ReviewerRow") && rows.indexOf("<ReviewerRow") < rows.indexOf("Allowed here"));
  const wide = span(list, "export function OnSession(", "export function OnSessionRail(");
  assert.ok(wide.indexOf("<Rows ") < wide.indexOf("<TeamRows"));
  // No setup, no way to add a script, no bot, no Land: the owner's rules for it.
  assert.doesNotMatch(list, /Setup|Add a script|Land\b|BotFace/);
  const rail = list.slice(list.indexOf("export function OnSessionRail("));
  assert.match(rail, /\{reviewer\?\.on && \(/, "a Reviewer that is off takes a place in the rail");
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

test("The tabs the panel was shut with stand over the list as open tabs, in the order they were opened, and none is named twice", () => {
  assert.deepEqual(listRows(["browser", "side", "changes"], true), { open: ["browser", "side", "changes"], rows: ["files", "pr", "terminal", "design"] });
  assert.deepEqual(listRows(["pr"], true).rows, ["files", "changes", "terminal", "browser", "design"]);
  assert.deepEqual(listRows([], true).open, [], "a group with nothing in it");
  // The terminal is the drawer under the chat, and the old guide no place to go back to: neither is a tab, whatever a kept layout holds.
  assert.deepEqual(listRows(["guide", "terminal", "files", "files"], false), { open: ["files"], rows: ["changes", "terminal", "browser", "design"] });
  // Shut, the panel keeps its tabs, and a press on one shows that one again with the others still there.
  const shut = dock.hideDock(dock.openTab(dock.openTab(dock.emptyDock(), "changes"), "browser"));
  assert.deepEqual(shut.panes.flatMap((p) => p.tabs), ["changes", "browser"]);
  const back = dock.openTab(shut, "changes");
  assert.deepEqual([back.open, back.panes[0].tab, back.panes[0].tabs], [true, "changes", ["changes", "browser"]]);
  const session = read("Session.tsx");
  assert.match(session, /const tabs = dock\.panes\.flatMap\(\(p\) => p\.tabs\);/);
  assert.equal((session.match(/<OnSession [^\n]* tabs=\{tabs\} /g) ?? []).length, 2, "the list laid over a narrow page doesn't know the open tabs");
  const list = read("OnSession.tsx");
  // The row you press opens its tab while the list fades, and must not jump up into the group on its way out.
  assert.match(list, /if \(!closing\) left\.current = tabs;/);
  // One that isn't among the list's own rows has the name and the icon it has in the panel's head.
  assert.match(list, /const \{ nameOf, iconOf \} = useTabFace\(thread\);/);
  assert.match(read("Panel.tsx"), /const \{ asks, nameOf \} = useTabFace\(thread\);/);
});

test("The pull request's row is its number and title once that is known, and says what it is until then; failed, it is red in the rail too", () => {
  const part = span(read("OnSession.tsx"), "function usePart(", "\n}\n");
  assert.match(part, /const whole = title \? `#\$\{number\} \$\{title\}` : undefined;/);
  assert.match(part, /label: whole \?\? label, whole,/);
  assert.match(part, /said: `Pull request #\$\{number\}\$\{title \? `, \$\{title\}` : ""\}, \$\{pr\.word\}`/, "a screen reader hears a number and no word of what it is");
  assert.match(read("OnSession.tsx"), /title=\{p\.whole\}/, "a title cut at the row's end can't be read anywhere");
  const css = sheet("session-page.css");
  assert.match(css, /\.lc-on-r > em:is\(\[data-tone="bad"\], \[data-state="blocked"\]\) \{\s*color: var\(--l-danger-text\);/);
  assert.equal(value(css, '.lc-on-rail .lc-on-b[data-tone="bad"]', "color"), "var(--l-danger-text)");
});

test("The list is 240 wide with rows of 32, words at 14 and icons at 18, its agents' rows on the same columns, and the rail's icons are 18 too", () => {
  const css = sheet("session-page.css");
  assert.equal(value(css, ".lc-on", "width"), "240px");
  assert.deepEqual(["height", "gap", "padding", "font-size"].map((p) => value(css, ".lc-on .lc-on-r", p)), ["32px", "9px", "0 9px", "var(--lc-t-read)"]);
  assert.deepEqual(["height", "font-size"].map((p) => value(css, ".lc-on-h", p)), ["26px", "var(--lc-t-ui)"]);
  assert.equal(value(css, ".lc-on-r > em", "font-size"), "var(--lc-t-ui)");
  const team = read("team-list.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(team, /\.lc-on :is\(\.lc-squad-row, \.lc-squad-line\) \{\s*gap: 9px;\s*height: 32px;\s*padding: 0 9px;\s*font-size: var\(--lc-t-read\);/, "an agent's row is smaller than the list's own");
  const list = read("OnSession.tsx");
  assert.doesNotMatch(list, /size=\{16\}/, "a row's icon kept its old size");
  assert.equal((list.match(/<p\.icon size=\{18\} \/>/g) ?? []).length, 2);
});

test("The arrow that folds the list shows while the list is pointed at or has the keyboard, and always where it is the way to put the list away or nothing can point", () => {
  const css = sheet("session-page.css");
  assert.match(css, /@media \(hover: hover\) \{\s*\.lc-on:not\(\[data-over\], :hover, :has\(:focus-visible\)\) > \.lc-on-h > \.lc-on-fd \{\s*opacity: 0;/);
  assert.doesNotMatch(css, /\.lc-on-fd \{[^}]*(?:visibility|display: none)/, "the keyboard can't reach it");
});

test("The chat and the message box stand in the middle of what the list leaves, at every page width, and never under the list or the rail", () => {
  const css = sheet("session-page.css");
  const app = sheet("app.css");
  // The words you read and the box you write in keep the same room, a share of the one width said by data-room.
  // A scrollbar with a width of its own counts as part of that room, or has as much on the chat's other side: it pushed the chat 5.5 left of the box.
  assert.equal(value(app, ".lc-thread > .lc-stage > .lc-scroll", "padding-right"), "max(0px, var(--lc-room-k) * var(--lc-room-w) - var(--lc-bar, 0px))");
  assert.equal(value(app, ".lc-thread > .lc-stage > .lc-scroll", "padding-left"), "max(0px, var(--lc-bar, 0px) - var(--lc-room-k) * var(--lc-room-w))");
  assert.match(read("Session.tsx"), /el\.style\.setProperty\("--lc-bar", `\$\{el\.offsetWidth - el\.clientWidth\}px`\)/);
  assert.equal(value(app, ".lc-thread > .lc-thread-foot", "right"), "calc(var(--lc-room-k) * var(--lc-room-w))");
  // Changed on purpose, 2026-12-28 (the owner): before, a wide page kept its chat in the page's middle and moved it only as far as it must.
  assert.doesNotMatch(app + css, /--lc-room-at|--lc-card-room/, "the room is cut down to what the chat must give up again");
  const roomW = (room: string) => {
    const of = [".lc-stage > .lc-scroll", ".lc-thread-foot"].map((part) => parseInt(value(css, `.lc-thread[data-room="${room}"] > ${part}`, "--lc-room-w")!));
    assert.equal(of[0], of[1], `${room}: the chat and the box keep different room`);
    return of[0];
  };
  const right = parseInt(value(css, ".lc-on-at", "right")!);
  const listFrom = right + parseInt(value(css, ".lc-on", "width")!);
  const railFrom = right + parseInt(css.match(/\n\.lc-on-rail \{[^}]*\sright: (-?\d+px);/)![1]) + parseInt(value(css, ".lc-on-rail", "width")!);
  assert.deepEqual([listFrom, railFrom], [252, 46]);
  // The list's column is its width, what is between it and the page's edge, and 8 before it.
  assert.equal(roomW("list"), listFrom + 8);
  assert.equal(roomW("rail"), railFrom + 8);
  assert.equal(roomW("middle"), 0);
  const measure = (w: number) => (w >= 1120 ? Math.min(840, Math.max(720, 0.58 * w)) : 720);
  for (let w = RAIL_FROM; w <= 2600; w++)
    for (const [half, small] of [[false, false], [false, true], [true, false]]) {
      const room = roomOfPage(w);
      const shape = listShape({ room, half, small });
      const kept = roomW(chatRoom(shape, room));
      const box = Math.min(w - kept, measure(w) + 60) - 28;
      const left = (w - kept - box) / 2;
      assert.ok(left + box <= w - (shape === "list" ? listFrom : railFrom) - 6, `at ${w} the message box runs under the ${shape}`);
    }
  // A small list in a wide page leaves the page to the chat, which is in its middle; the panel open, or no list, there is no room to keep.
  assert.deepEqual([chatRoom("list", "wide"), chatRoom("rail", "wide"), chatRoom("rail", "narrow"), chatRoom("none", "wide")], ["list", "middle", "rail", ""]);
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
