/*
  Two asks of the app's owner on 2026-12-05 for a session's view: no commit card always on over the message box (a commit
  is typed, or made from the details card's Changes row and the Changes surface), and the details card no longer hovering
  over the chat: while it is up the chat and the message box step left of it, keeping the 720 measure while there is room
  and never going under 420. The room is worked out here from the stylesheet's own expression at several widths. Run with
  `node --test engine/test/polish-b-session-card.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const sheet = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "");
// Every block whose selector list holds exactly this selector, in file order: its declarations as text.
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim();
const one = (css: string, selector: string) => {
  const all = blocks(css, selector);
  assert.equal(all.length, 1, `${selector} is set ${all.length} times`);
  return all[0];
};

/** The card's room as the stylesheet says it, in a thread `w` wide whose measure is `m`, in px. */
const roomAt = (expr: string, w: number, m: number, pin = 284) => {
  const js = expr
    .replace(/var\(--lc-room-w\)/g, String(pin))
    .replace(/var\(--lc-room-at\)/g, "100cqi")
    .replace(/var\(--lc-measure\)/g, String(m))
    .replace(/(\d+(?:\.\d+)?)cqi/g, (_, n) => `(${n} * ${w} / 100)`)
    .replace(/(\d+(?:\.\d+)?)px/g, "$1")
    .replace(/\bmax\(/g, "Math.max(")
    .replace(/\bmin\(/g, "Math.min(");
  assert.match(js, /^[\d\s.+\-*/(),Mathmaxin]+$/, `the room is no longer plain arithmetic: ${js}`);
  return Function(`return ${js};`)() as number;
};
/** Where the text and the box end and where the card starts, from the thread's right edge leftwards, for a room `p`. */
const place = (w: number, m: number, p: number) => {
  const region = w - p;
  // The scroller's content is the measure and 18 a side, centred in what the room leaves; the box is 16 past the measure.
  const content = Math.min(region, m + 36);
  const text = { width: content - 36, right: (region + content) / 2 - 18 };
  const foot = Math.min(region, m + 60);
  const box = { width: foot - 28, right: (region + foot) / 2 - 14 };
  return { text, box, card: w - 10 - 284 };
};

test("No commit card stands over the message box: the row, its component and the code only it used are gone", () => {
  const session = src("Session.tsx");
  assert.doesNotMatch(session, /ToCommit|to commit<|lc-trow-open|lc-trow-dim|heldMessage|askCommit/, "the always-on commit card is still in the session");
  // The one card over the box (the redesign): the ask, else where the session is while it is on a server (TripCard.tsx), else why it can't go on (signed out, offline), else, for a bot's own work, its Land.
  assert.match(session, /dock=\{asking \? <AskDock dock=\{asking\} [^\n]*\/> : tripCard \? tripCard : stop \? <StopCard thread=\{thread\} card=\{stop\} \/> : thread\.work \? <LandCard thread=\{thread\} [^\n]*\/> : undefined\}/, "the place over the box carries something else");
  const css = sheet("app.css");
  for (const gone of ["button.lc-trow-open", ".lc-trow-dim", ".lc-trow .lc-lines"]) assert.equal(blocks(css, gone).length, 0, `${gone} is left behind`);
  assert.doesNotMatch(src("commit-held.ts"), /export function heldMessage/, "the tab's reader of the held message is left behind");
  // The rows over the field (inside the box's card since One card, 2026-12-14) hide while there are none.
  assert.equal(value(one(css, ".lc-tray-head:empty"), "display"), "none");
  assert.match(src("Composer.tsx"), /<div className="lc-tray-head" data-ask=\{ask \? "" : undefined\}>\s*\{top\}/);
  // Commit is still a press away: the title menu and the details card open Changes with its commit form.
  assert.match(src("Env.tsx"), /askCommit\(thread\.id, then\)/);
});

test("The thread says the card is up by an attribute, and only a card opened or shut here moves the chat", () => {
  const session = src("Session.tsx");
  assert.match(session, /<section ref=\{threadRef\} className="lc-thread"[^>]*data-card=\{cardRoom\}/, "the thread doesn't say the card is up");
  // "On this session" stands in the card's place while the card and the panel are away (the redesign), and takes room the same way.
  assert.match(session, /const roomOf = cardShown \? "card" : listed \? "list" : "";/);
  assert.match(session, /const cardRoom = roomOf \? \(cardMoved\.current \? "open" : "on"\) : cardMoved\.current \? "shut" : undefined;/);
  const css = sheet("app.css");
  assert.doesNotMatch(css, /\.lc-thread:has\(|:has\([^)]*\.lc-(pin|dcard)/, "a rule asks the thread with :has() whether the card is up");
  // While it is up (opened here or already up as the session opened) the scroller and the box's foot keep the room free: the
  // whole of it (--lc-room-k 1), else none (its initial 0).
  const up = /\n\.lc-thread:is\(\[data-card="on"\], \[data-card="open"\]\) > \.lc-stage > \.lc-scroll,\n\.lc-thread:is\(\[data-card="on"\], \[data-card="open"\]\) > \.lc-thread-foot \{\s*--lc-room-k: 1;\s*\}/;
  assert.match(css, up);
  assert.match(css, /\n\.lc-thread > \.lc-stage > \.lc-scroll \{\s*padding-right: calc\(var\(--lc-room-k\) \* var\(--lc-card-room\)\);\s*\}/);
  assert.match(css, /\n\.lc-thread > \.lc-thread-foot \{\s*right: calc\(var\(--lc-room-k\) \* var\(--lc-card-room\)\);\s*\}/);
  // Changed on purpose, 2026-12-23: the room comes and goes on the panel's own clock and curve, where a move of the whole chat ran
  // beside the column's and the two swung the message box past the sheet's edge and back (motion-session.test.ts has the sums).
  assert.doesNotMatch(css, /lc-room-in|lc-room-out/, "the chat is moved beside its column again");
  // Only a card opened or shut here moves it: the one that was up as the session opened ("on") has no transition.
  assert.match(css, /\n\.lc-thread:is\(\[data-card="open"\], \[data-card="shut"\]\) > \.lc-stage > \.lc-scroll,\n[^{]*\{\s*transition:\s*--lc-room-k var\(--lc-side-shut\) var\(--lc-ease-settle\),/);
  assert.doesNotMatch(css, /\[data-card="on"\][^{]*\{[^}]*transition/);
  // Escape inside the card and the toggle still put it away; a press in the chat no longer does (popup-stays.test.ts).
  assert.match(session, /if \(!\(e\.target instanceof Element && e\.target\.closest\("\.lc-pin"\)\)\) return;/);
});

test("The open card gives the chat a right gutter of its width and a gap: the 720 measure kept while there is room, and never under 420", () => {
  const css = sheet("app.css");
  const roomOf = (sel: string) => blocks(css, sel).map((b) => value(b, "--lc-card-room")).find(Boolean);
  const expr = roomOf(".lc-thread > .lc-thread-foot");
  assert.ok(expr, "the card's room isn't worked out where the chat and the box are");
  assert.equal(roomOf(".lc-thread > .lc-stage > .lc-scroll"), expr, "the chat and the box make different room");
  assert.match(css, /@property --lc-room-w \{\s*syntax: "<length>";\s*inherits: false;\s*initial-value: 284px;/, "the room is not the card's 284");
  assert.match(css, /\n\.lc-thread \{\s*--lc-pin-w: 284px;/, "the card is not 284 wide");
  for (const w of [1600, 1400, 1184, 1100, 1000, 900, 844, 760]) {
    const m = w >= 1120 ? Math.min(840, Math.max(720, 0.58 * w)) : 720;
    const p = roomAt(expr!, w, m);
    const at = place(w, m, p);
    // Wherever the chat is 420 or more, the box ends 16 short of the card, and the text 20.
    assert.ok(at.box.right <= at.card - 16 + 0.01, `at ${w} the box runs under the card (${at.box.right} past ${at.card - 16})`);
    assert.ok(at.text.right <= at.card - 20 + 0.01, `at ${w} the text runs under the card`);
    assert.ok(at.text.width >= 420 - 0.01, `at ${w} the chat is ${at.text.width} wide, under 420`);
    assert.ok(p <= 296 + 0.01, `at ${w} the chat keeps more room than the card takes`);
  }
  // A wide thread keeps its whole measure and moves only as far as it must, nothing at all when it is clear already.
  assert.equal(roomAt(expr!, 1184, 720), 188);
  assert.equal(place(1184, 720, 188).text.width, 720, "the 720 measure is given up while there is room for it");
  assert.equal(roomAt(expr!, 1700, 840), 0, "a thread with room beside the chat still moves it");
  // The floor: a thread too narrow for 420 beside the card keeps the chat at 420 and lets the card float over its end,
  // wholly so under 456; the room never goes negative.
  assert.equal(roomAt(expr!, 700, 720), 700 - 456);
  assert.equal(place(700, 720, 700 - 456).text.width, 420);
  assert.equal(roomAt(expr!, 456, 720), 0);
  assert.equal(roomAt(expr!, 380, 720), 0);
});
