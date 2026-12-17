/*
  The sidebar's polish (2026-12-04 audit, builder S1): one count for what needs you, a stopped turn that says so, rows that
  hold still under the pointer, one set of words for an ask, status headings, the ⌘K palette's recent sessions and marks, and
  the menus, buttons, fields and rules drawn one way. Behaviour is tested where it lives in plain modules (session-state.ts,
  side-folders.ts, ask-words.ts, card-live-logic.ts, menu-place.ts, the engine's runtime and memory); the drawing is read
  from the source as written. Run with `node --test engine/test/polish-sidebar.test.ts`.
*/
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Item, ProviderInfo, Thread } from "../../contracts/src/index.ts";
import { emptyUsage, PR_TEST_TOOL } from "../../contracts/src/index.ts";
import { markStateOf, statusKind } from "../../ui/src/app/session-state.ts";
import { heldOrder } from "../../ui/src/app/side-folders.ts";
import { isCommandAsk, NO_WORD, yesWord } from "../../ui/src/app/ask-words.ts";
import { cardAskOf } from "../../ui/src/app/card-live-logic.ts";
import { EDGE, placeMenu } from "../../ui/src/app/menu-place.ts";
import { TITLE_MAX, titledBy, titleForAgents, titleFrom } from "../src/memory.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const css = src("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
const side = src("Sidebar.tsx");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const block = (selector: string) => {
  const all = blocks(selector);
  assert.ok(all.length > 0, `no ${selector} block`);
  return all.join("\n");
};
const value = (b: string, property: string) => b.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const t = (more: Partial<Thread> = {}): Thread => ({ id: "t", projectId: "p", title: "Work", agent: "forge", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: 1, ...more });

/* ---------- SHELL-02: one count ---------- */

test("The Sessions heading's pill and its spoken label count the sessions that ask you something, never a finished one you haven't read, and pressing it opens the first", () => {
  // Two questions and five unread answers read "7 waiting" beside "Needs you 7": now both say 2.
  const ts = [t({ id: "a", status: "waiting", unread: true }), t({ id: "b", status: "waiting" }), ...[1, 2, 3, 4, 5].map((i) => t({ id: `d${i}`, status: "done", unread: true }))];
  assert.equal(ts.filter((x) => statusKind(x) === "needs").length, 2);
  assert.equal(statusKind(t({ status: "error" })), "needs", "a problem still needs you");
  assert.equal(statusKind(t({ status: "done", unread: true })), "done", "news is under Finished");
  // The pill and its label count statusKind's needs, and say what they count.
  assert.match(side, /const waiting = openNow\.filter\(\(t\) => statusKind\(t, now\) === "needs"\);\s*const waits = waiting\.length;/);
  // Drawn as the app's one tag in amber since board 2 (SHELL-29), not a pill of its own.
  assert.match(side, /<Tag tone="warn">\s*\{\/\*[^*]*\*\/\}\s*\{waits\}\s*<span className="lc-sb-needs-w"> \{waits === 1 \? "needs" : "need"\} you<\/span>\s*<\/Tag>/);
  assert.match(side, /const needsWords = `\$\{waits\} \$\{waits === 1 \? "needs" : "need"\} you`;/);
  assert.match(side, /className="lc-sb-needs l-focus" aria-label=\{`\$\{needsWords\}: open the first`\}[^\n]*onClick=\{firstNeeds\}/);
  assert.doesNotMatch(side, /\{waits\} waiting/, "the pill still says waiting");
});

/* ---------- SHELL-03: a stopped turn ---------- */

const ready: ProviderInfo[] = [{ id: "claude", label: "claude", available: true, adapter: true, login: "", models: [{ id: "claude-opus-5-5", label: "Opus", description: "" }], supports: { approvals: true, resume: true, effort: true, plan: true } }];
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
function fake(work: (sink: TurnSink, signal: AbortSignal) => Promise<void>) {
  const make: Provider = { id: "claude", detect: async () => ready[0], open: (_o: OpenOptions) => ({ turn: (_t, sink, signal) => work(sink, signal), close() {} }) };
  const saved = providers.claude;
  providers.claude = make;
  return () => (providers.claude = saved);
}
function session() {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-polish-side-")));
  store.putProject({ id: "p", name: "p", path: mkdtempSync(join(tmpdir(), "lc-polish-side-dir-")), git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "New session", agent: "forge", status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now() });
  const runtime = new Runtime(store, process.env);
  runtime.providerInfo = ready;
  return { store, runtime };
}

test("A turn you stopped leaves its session saying Stopped, with no fresh mark, and the next turn that finishes clears it", async () => {
  let restore = fake(async (_sink, signal) => {
    while (!signal.aborted) await tick(5);
  });
  const { store, runtime } = session();
  try {
    const going = runtime.send("t", "go");
    for (let i = 0; i < 200 && store.thread("t").status !== "running"; i++) await tick();
    runtime.stop("t");
    await going;
    const stopped = store.thread("t");
    assert.equal(stopped.stopped, true, "the session doesn't know its turn was stopped");
    assert.ok(!stopped.unread, "a stopped turn is left unread, so its row is news with a fresh mark");
    assert.equal(stopped.status, "done");
    assert.notEqual(markStateOf(stopped), "fresh");
    restore();
    restore = fake(async (sink) => sink.text("Done.", "a1"));
    await runtime.send("t", "again");
    const done = store.thread("t");
    assert.equal(done.stopped, undefined, "a finished turn still says Stopped");
    assert.equal(done.unread, true, "a finished turn is news again");
  } finally {
    restore();
  }
  // Its words: Stopped in Finished's place, in grey (no tone), as Crew's agents say it.
  const list = src("SideList.tsx");
  assert.match(list, /return \{ text: t\.stopped \? "Stopped" : "Finished" \};/);
  assert.match(src("Crew.tsx"), /stopped: "Stopped"/);
});

/* ---------- SHELL-04: rows hold still ---------- */

test("While the pointer is on the list, or just after you act on a row, what is on screen keeps its order and anything new takes its own place", () => {
  const id = (x: { id: string }) => x.id;
  const row = (x: string) => ({ id: x });
  // b was answered and would sink under c; a new one, n, comes in at the top.
  const next = ["n", "a", "c", "b"].map(row);
  assert.deepEqual(heldOrder(next, ["a", "b", "c"], id).map(id), ["n", "a", "b", "c"]);
  assert.deepEqual(heldOrder(next, [], id).map(id), ["n", "a", "c", "b"], "with nothing on screen it is the new order");
  // The list holds it: the pointer over the list and a press or a key on a row start it, and it lets go 2 s after the last act.
  assert.match(side, /const HOLD_MS = 2000;/);
  assert.match(side, /onPointerEnter=\{\(\) => \(\(over\.current = true\), settle\(\)\)\}/);
  assert.match(side, /onPointerLeave=\{\(\) => \(\(over\.current = false\), settle\(\)\)\}/);
  assert.match(side, /onClickCapture=\{acted\}/);
  assert.match(side, /open: \(id\) => \(acted\(\), onOpen\(id\)\),/);
  for (const fn of ["const act = async", "const archive = async", "const moveTo = async"]) assert.match(side.slice(side.indexOf(fn), side.indexOf(fn) + 200), /acted\(\);/, `${fn} doesn't hold the list`);
  // Every order the list draws goes through the hold: a folder's rows, the folders, groups, Pinned and the status list.
  assert.match(side, /const here = hold\(/);
  assert.match(side, /shown: hold\(order, \(f\) => f\.id, "folders"\)/);
  assert.match(side, /const flat = useMemo\(\(\) => hold\(flatOrder\(list, now\), \(t\) => t\.id, "rows"\)/);
  assert.match(side, /const pinnedList = useMemo\(\(\) => hold\(/);
  // Sort by's side list says the order it draws: Needs you first, ticked under the time order, and it can be turned off (the menus stay open).
  assert.match(side, /<Row title="Needs you first" keepIcon on=\{first\} onPick=\{\(\) => setNeedsFirst\(first \? "off" : "on"\)\} \/>/);
  assert.match(side, /const rank = \(t: Thread\) => \(!first \? 0 : needs\(t\) \? 0 : works\(t\) \? 1 : 2\);/);
});

/* ---------- SHELL-05: one set of words for an ask ---------- */

test("An ask is answered in the chat's words everywhere: Run it for a command, Allow for another step, and Not this", () => {
  assert.equal(yesWord(true), "Run it");
  assert.equal(yesWord(false), "Allow");
  assert.equal(NO_WORD, "Not this");
  assert.equal(isCommandAsk({ tool: "Edit", fields: [{ label: "Command", value: "npm test" }] } as never), true);
  assert.equal(isCommandAsk({ tool: PR_TEST_TOOL, fields: [] } as never), true);
  assert.equal(isCommandAsk({ tool: "Edit", fields: [{ label: "File", value: "a.ts" }] } as never), false);
  const ask = (tool: string): Item => ({ kind: "approval", id: "a1", turn: 1, at: 1, tool, title: "x", risk: "low", fields: [], state: "asking" }) as unknown as Item;
  const waiting = { id: "s", status: "waiting" } as unknown as Thread;
  assert.deepEqual(cardAskOf(waiting, [ask("Bash")])?.choices.map((c) => c.label), ["Run it", "Not this"]);
  assert.deepEqual(cardAskOf(waiting, [ask("Edit")])?.choices.map((c) => c.label), ["Allow", "Not this"]);
  // The chat's ask takes its yes from the same rule, and the sidebar draws the pair as the app's small buttons.
  assert.match(src("Ask.tsx"), /const yes = yesWord\(shell\);/);
  const cards = src("SideCards.tsx");
  // The first is the one main button in the action red (board 2), no longer the inverted ink.
  assert.match(cards, /className="lc-btn lc-sb-bt l-focus"\s*data-size="sm"\s*data-kind=\{c\.primary \? "accent" : ask\.kind !== "question" \? "ghost" : undefined\}/);
  assert.equal(value(block(".lc-btn"), "border-radius"), "var(--lc-r-pill)");
  assert.equal(value(block(".lc-sb-bt"), "border-radius"), undefined, "the card's buttons keep a corner of their own");
});

/* ---------- SHELL-06: status headings ---------- */

test("Grouped by status, the list draws its headings over their rows, Needs you, Working and Done, in the Sessions heading's type and with no counts", () => {
  assert.match(side, /\{ kind: "needs", name: "Needs you" \},\s*\{ kind: "working", name: "Working" \},\s*\{ kind: "done", name: "Done" \},/);
  assert.match(side, /const kind = \(t: Thread\) => \(held && shown\.current\.bands\.get\(t\.id\)\) \|\| statusKind\(t, now\);/);
  assert.match(side, /<h3 className="lc-sb-bh">\{b\.name\}<\/h3>/);
  const head = block(".lc-sb-bh");
  const sessions = block(".lc-sb-vw");
  for (const p of ["font-size", "font-weight", "color"]) assert.equal(value(head, p), value(sessions, p), `a heading's ${p} isn't the Sessions heading's`);
});

/* ---------- SHELL-10: ⌘K ---------- */

test("⌘K opened with nothing typed lists five recent sessions above the actions, each drawn with the mark its sidebar row stands on", () => {
  const app = src("App.tsx");
  // Only while nothing is typed (review round, 2026-12-04): a match while searching is under Sessions.
  assert.match(app, /const recent = asked \? \[\] : threads\.filter\(\(x\) => !x\.archived && !x\.security && x\.id !== here\?\.id\)\.sort\(\(a, b\) => b\.updatedAt - a\.updatedAt\)\.slice\(0, 5\);/);
  assert.match(app, /items\.unshift\(\.\.\.recent\.map\(\(t\) => \(\{ id: `t-\$\{t\.id\}`, \.\.\.sessionPick\(t\), group: "Recent sessions"/);
  assert.match(app, /!first\.has\(x\.id\)/, "a recent session is listed twice");
  assert.match(app, /icon: <SessionMark t=\{t\} brand=\{ref \? markOf\(ref\) : undefined\} \/>/);
  // The mark is the row's stop: its state mark, or the grey dot of a question you have seen (a finished session was a green tick in ⌘K, then a ring; since 2026-12-12 the box at rest).
  const list = src("SideList.tsx");
  assert.match(list, /const stop = stopOf\(\{ card: rowShape\(t, now\) === "card", mark \}\);/);
  assert.match(list, /<i className="lc-sb-st" data-k=\{stop\} \/>/);
});

/* ---------- SHELL-11, 18, 26: the menus' rows ---------- */

test("The list's menus say what each row does, a folder's menu holds only what its buttons don't, and every row of a menu with icons keeps the icon column", () => {
  assert.match(side, /<PanelHead>Project mark<\/PanelHead>/);
  for (const r of ["Initials", "Folder", "None"]) assert.ok(side.includes(`<Row title="${r}" keepIcon`), `no ${r}`);
  assert.doesNotMatch(side, /<PanelHead>Folder icon<\/PanelHead>|title="No icon"|title="Session line"/);
  // A folder's ··· has Settle the project; the + and the label itself start a chat and fold it.
  const proj = side.slice(side.indexOf("<ContextMenu at={projMenu}"), side.indexOf("</ContextMenu>", side.indexOf("<ContextMenu at={projMenu}")));
  assert.match(proj, /<Row title="Settle the project"/);
  assert.doesNotMatch(proj, /New chat here|Fold its sessions|Show its sessions/);
  // The view menu: Active sessions has its list icon, and the words follow one pattern (Active …, Archived).
  assert.match(side, /<Row title="Active sessions" icon=\{<I\.list size=\{16\} \/>\} keepIcon/);
  assert.match(side, /<Row title="Archived" icon=\{<I\.box size=\{16\} \/>\}/);
  // A row with no icon in a menu that has any keeps the empty slot, in the list's menus and the sidebar's other menus alike.
  assert.equal(value(block(".lc-sl-menu:has(.lc-row-tick:not(:empty)) .lc-row[data-bare]::before"), "width"), "14px");
  assert.equal(value(block(".lc-sb-menu:not(.lc-sl-menu):has(.lc-row-tick) > .lc-row[data-bare]"), "grid-template-columns"), "14px minmax(0, 1fr) auto");
  assert.match(side, /label="Snooze until" width=\{250\}>\s*\{\(\) => \(\s*\/\/[^\n]*\n\s*<div className="lc-sb-menu">/);
});

/* ---------- SHELL-27, 28, 41: the menus' and buttons' shapes ---------- */

test("The face menu's names are 400 on rows with no gap between, every in-row button is one 24 square with the row corner, and Stop it is the outline stop", () => {
  assert.equal(value(block(".lc-face-tx > b"), "font-weight"), "400");
  assert.equal(blocks(".lc-face-opt + .lc-face-opt").length, 0, "the face menu's rows still have a gap");
  // .lc-sb-a is defined once (the floating bulk bar's 28 is a rule of the bar's, .lc-sb-bulk .lc-sb-a).
  assert.equal(src("app.css").split("\n.lc-sb-a {").length - 1, 1, ".lc-sb-a is defined more than once");
  const a = block(".lc-sb-a");
  assert.equal(value(a, "width"), "24px");
  assert.equal(value(a, "height"), "24px");
  assert.equal(value(a, "border-radius"), "var(--lc-r-row)");
  assert.match(side, /<Row title="Stop it" icon=\{<StopIcon size=\{14\} weight="regular" aria-hidden focusable=\{false\} \/>\} red/);
  assert.doesNotMatch(side, /<Row title="Stop it" icon=\{<I\.stop/);
});

/* ---------- SHELL-34, 35: rename and the keyboard ---------- */

test("Renaming in place takes the title's font and width, the row corner and the field ring, picks all of it with its start in view, and the keyboard rings the whole row", () => {
  const r = block(".lc-sb-rename");
  assert.equal(value(r, "font"), "inherit");
  assert.equal(value(r, "font-size"), undefined, "the field has a size of its own");
  assert.equal(value(r, "width"), "calc(100% + 8px)");
  assert.equal(value(r, "border-radius"), "var(--lc-r-row)");
  assert.match(r, /box-shadow:\s*inset 0 0 0 1px color-mix\(in oklab, var\(--l-accent\) 70%, transparent\),\s*0 0 0 3px var\(--l-accent-soft\);/);
  assert.match(side, /onFocus=\{\(e\) => \(e\.currentTarget\.setSelectionRange\(0, e\.currentTarget\.value\.length, "backward"\), \(e\.currentTarget\.scrollLeft = 0\)\)\}/);
  assert.equal(value(block(".lc-sb-row > .lc-sb-pick:focus-visible"), "outline"), "none");
  assert.match(block(":root:not([data-pointer]) .lc-sb-row:has(> .lc-sb-pick:focus-visible)"), /outline: 2px solid/);
});

/* ---------- SHELL-37: titles ---------- */

test("A session's name keeps 120 characters of its first message, and one saved when it kept 42 is still read as given by that message", () => {
  const long = "Fix the tide time after midnight so the morning table reads the right day, and check the week view and the print view";
  assert.equal(titleFrom(long), long, "a title under 120 characters is cut");
  const longer = `${long} too, with every port on the coast`;
  assert.ok(titleFrom(longer).length <= TITLE_MAX && titleFrom(longer).endsWith("…"));
  const old = `${long.slice(0, 42).trimEnd()}…`;
  assert.equal(titledBy(old, long), true, "a title saved before isn't known as its message's");
  assert.equal(titledBy(long, long), true);
  assert.equal(titledBy("Menu fixes", long), false);
  // An agent reads the name the message's own words give, for an old title too.
  const store = { threads: [], peek: () => [{ kind: "user", id: "u", turn: 1, at: 1, text: "Fix nextHigh in tides.js", shown: { text: long } }] } as unknown as Store;
  assert.equal(titleForAgents(store, t({ title: old })), "Fix nextHigh in tides.js");
  assert.equal(titleForAgents(store, t({ title: long })), "Fix nextHigh in tides.js");
});

/* ---------- SHELL-38, 40; FACES-30, 31 ---------- */

test("The sidebar's one rule is the foot's hairline 8 in, a row's menu hangs right-aligned under its ··· inside the sidebar, the foot rows are 13 with 8 between, and each face's New has its own icon", () => {
  // The places have no hairline under them since the lit sheets mockup (2026-12-12): the Sessions heading says where the list starts.
  assert.doesNotMatch(block(".lc-sb-places"), /border-bottom/);
  const foot = block(".lc-sb-foot::before");
  assert.equal(value(foot, "border-top"), "0.5px solid var(--lc-hair)");
  assert.equal(value(foot, "left"), "8px");
  assert.equal(value(foot, "right"), "8px");
  assert.ok(!blocks(".lc-sb-foot").some((b) => /box-shadow/.test(b)), "the foot still draws its rule full width");
  // The ··· at x 218 to 242 in a sidebar from 0: the menu fits between the sidebar's inset and the ···'s right edge.
  assert.match(side, /const menuWidth = \(most: number, under: Box\) => \{\s*const left = Math\.max\(MENU_EDGE, \(nav\.current\?\.getBoundingClientRect\(\)\.left \?\? 0\) \+ 8\);\s*return Math\.max\(160, Math\.min\(most, Math\.floor\(under\.right - left\)\)\);/);
  assert.match(side, /menuAt: \(t, x, y, under, row\) => setMenu\(\{ t, x, y, under, row, w: under \? menuWidth\(ROW_MENU_W, under\) : undefined \}\)/);
  const under = { left: 218, top: 200, right: 242, bottom: 224 };
  const w = Math.max(160, Math.min(250, Math.floor(under.right - Math.max(EDGE, 0 + 8))));
  const at = placeMenu({ at: { x: under.right, y: under.bottom }, under, row: { left: 8, top: 190, right: 248, bottom: 230 }, w, h: 300, vw: 1440, vh: 900 });
  assert.equal(at.left + w, under.right, "the menu isn't right-aligned to its ···");
  assert.ok(at.left >= EDGE && at.left + w <= 256, "the menu runs past the sidebar");
  const frow = block(".lc-sb-frow");
  assert.equal(value(frow, "font-size"), value(block(".lc-sb-place"), "font-size"));
  // Sidebar B: the foot rows' icon on the icon axis and their name on the text column, as the place rows'.
  assert.equal(value(frow, "gap"), "calc(var(--lc-sb-words) - var(--lc-sb-axis) - 8px)");
  assert.match(side, /const NEW_ICON: Record<Face, ReactNode> = \{ code: <I\.compose size=\{14\} \/>, design: <I\.design size=\{14\} \/>, security: <N\.shieldPlus size=\{14\} \/> \};/, "Start a scan doesn't wear the shield with a plus (board 6, FACES-20)");
  assert.match(side, /\{fresh\.icon \?\? NEW_ICON\[face\]\}/);
  assert.match(src("SideList.tsx"), /export type FieldNew = \{ label: string; title\?: string; on\?: boolean; icon\?: ReactNode; onClick: \(\) => void \};/);
});
