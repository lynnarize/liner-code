/*
  Two asks of the app's owner on 2026-12-05 for a session's view: no commit card always on over the message box (a commit is typed, or made
  from Changes), and what stands at the chat's right (the details card then, the session's list now) not hovering over the chat: while it is
  up the chat and the message box stand in the middle of what it leaves (the owner, 2026-12-28). How much room they leave is worked out in session-list.test.ts. Run with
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
  // Commit is still a press away: Changes, first on the session's list, has it at its foot.
  assert.match(src("Review.tsx"), /<CommitButton thread=\{thread\} files=\{toCommit\}/);
});

test("The thread says its list is up by an attribute, and only a change seen here moves the chat", () => {
  const session = src("Session.tsx");
  assert.match(session, /<section ref=\{threadRef\} className="lc-thread"[^>]*data-card=\{cardRoom\}/, "the thread doesn't say the card is up");
  // Since 2026-12-26 what stands there is the session's one list, wide or folded to its rail (session-list.test.ts).
  assert.match(session, /const roomOf = chatRoom\(shape, room\);/);
  const css = sheet("app.css");
  assert.doesNotMatch(css, /\.lc-thread:has\(|:has\([^)]*\.lc-(pin|dcard)/, "a rule asks the thread with :has() whether the card is up");
  // While it is up (opened here or already up as the session opened) the scroller and the box's foot keep the room free: the
  // whole of it (--lc-room-k 1), else none (its initial 0).
  const up = /\n\.lc-thread:is\(\[data-card="on"\], \[data-card="open"\]\) > \.lc-stage > \.lc-scroll,\n\.lc-thread:is\(\[data-card="on"\], \[data-card="open"\]\) > \.lc-thread-foot \{\s*--lc-room-k: 1;\s*\}/;
  assert.match(css, up);
  assert.match(css, /\n\.lc-thread > \.lc-stage > \.lc-scroll \{\s*padding-right: max\(0px, var\(--lc-room-k\) \* var\(--lc-room-w\) - var\(--lc-bar, 0px\)\);/);
  assert.match(css, /\n\.lc-thread > \.lc-thread-foot \{\s*right: calc\(var\(--lc-room-k\) \* var\(--lc-room-w\)\);\s*\}/);
  // Changed on purpose, 2026-12-23: the room comes and goes on the panel's own clock and curve, where a move of the whole chat ran
  // beside the column's and the two swung the message box past the sheet's edge and back (motion-session.test.ts has the sums).
  assert.doesNotMatch(css, /lc-room-in|lc-room-out/, "the chat is moved beside its column again");
  // Only a card opened or shut here moves it: the one that was up as the session opened ("on") has no transition.
  assert.match(css, /\n\.lc-thread:is\(\[data-card="open"\], \[data-card="shut"\]\) > \.lc-stage > \.lc-scroll,\n[^{]*\{\s*transition:\s*--lc-room-k var\(--lc-side-shut\) var\(--lc-ease-settle\),/);
  assert.doesNotMatch(css, /\[data-card="on"\][^{]*\{[^}]*transition/);
});
