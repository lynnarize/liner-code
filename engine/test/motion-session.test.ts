/*
  A session's page as things beside, under and over the chat open and close: the right panel, the details card, the terminal, a card
  over the message box, the folds of a turn, the panel's tabs. What the page did before each fix is in the test that holds it.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { firstIn, footAsks, hasRoom, riseOf, tabMove, type Block } from "../../ui/src/app/session-sums.ts";
import { holdSteps, keptSteps } from "../../ui/src/app/turn-steps.ts";

const src = (name: string) => readFileSync(fileURLToPath(new URL(`../../ui/src/app/${name}`, import.meta.url)), "utf8");
const sheet = (name: string) => src(name).replace(/\/\*[\s\S]*?\*\//g, "");
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (css: string, selector: string, property: string) => blocks(css, selector).map((b) => b.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim().replace(/\s+/g, " ")).find(Boolean);
/** A function of a file, to the next one at the same depth. */
const fn = (s: string, name: string) => {
  const from = s.search(new RegExp(`\\n(?:export )?function ${name}\\b`));
  assert.ok(from >= 0, `no ${name}`);
  return s.slice(from, s.indexOf("\n}\n", from));
};
const app = sheet("app.css");
const surfaces = sheet("surfaces.css");
const page = sheet("session-page.css");

/* ---------- The panel ---------- */

/** The settling curve, cubic-bezier(0.2, 0, 0, 1), at `t`. */
const settle = (t: number) => {
  let lo = 0;
  let hi = 1;
  const at = (u: number, a: number, b: number) => 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u ** 2 * b + u ** 3;
  for (let i = 0; i < 40; i++) at((lo + hi) / 2, 0.2, 0) < t ? (lo = (lo + hi) / 2) : (hi = (lo + hi) / 2);
  return at(lo, 0, 1);
};
/** The message box's two edges in a chat `w` wide, with a share `k` of the room for a card or a list `pin` wide, as the stylesheet has them: worked out from the page's width, `page`. */
const room = value(app, ".lc-thread > .lc-thread-foot", "--lc-card-room")!;
const boxAt = (w: number, pin: number, k: number, page: number) => {
  const js = room.replace(/var\(--lc-room-w\)/g, String(pin)).replace(/var\(--lc-measure\)/g, "720").replace(/var\(--lc-room-at\)/g, String(page)).replace(/(\d)px/g, "$1").replace(/\bmax\(/g, "Math.max(").replace(/\bmin\(/g, "Math.min(");
  const free = w - k * (Function(`return ${js};`)() as number);
  const foot = Math.min(free, 780);
  return { left: (free - foot) / 2 + 14, right: (free + foot) / 2 - 14 };
};

test("Opening or closing the panel, the message box's left edge stays or goes one way and its right edge follows the panel, whatever stood beside the chat", () => {
  // It went 318, 264, 247, 277, 318: a move of the chat ran beside the column's own change of width.
  for (const w of [980, 976, 1040, 1200, 1500, 1900]) {
    for (const pin of [176, 284]) {
      for (const panel of [320, 500, 700]) {
        const to = Math.max(420, w - panel);
        const way = Array.from({ length: 61 }, (_, i) => settle(i / 60)).map((e) => boxAt(w + (to - w) * e, pin, 1 - e, w));
        for (let i = 1; i < way.length; i++) {
          assert.ok(way[i].left <= way[i - 1].left + 0.6, `at ${w} with a panel of ${panel} the left edge turns back at step ${i}: ${way[i - 1].left} to ${way[i].left}`);
          assert.ok(way[i].right <= way[i - 1].right + 0.6, `at ${w} with a panel of ${panel} the right edge turns back at step ${i}: ${way[i - 1].right} to ${way[i].right}, with ${pin} kept`);
        }
        assert.ok(Math.min(...way.map((x) => x.left)) >= 13.9, "the box goes past the sheet's edge");
      }
    }
  }
});

test("The chat's room and the panel's column share one clock and one curve, both ways, at Quick as at Full", () => {
  const moving = '.lc-thread:is([data-card="open"], [data-card="shut"]) > .lc-thread-foot';
  assert.equal(value(app, moving, "transition"), "--lc-room-k var(--lc-side-shut) var(--lc-ease-settle), --lc-room-w var(--lc-side-shut) var(--lc-ease-settle)");
  assert.match(value(app, ".lc-body", "transition")!, /^grid-template-columns var\(--lc-side-shut\) var\(--lc-ease-settle\)/);
  assert.equal(value(app, `.lc-session[data-panel] ${moving}`, "transition-duration"), "var(--lc-side-open)");
  assert.equal(value(app, ".lc-session[data-panel] .lc-body", "transition-duration"), "var(--lc-side-open)");
  // A length and a number can only be blended when the browser is told what they are.
  assert.match(app, /@property --lc-room-k \{\s*syntax: "<number>";\s*inherits: false;/);
  // Pressed in the first moments of a session, it moves all the same: Quick ends what a view starts as it opens, but not these.
  for (const part of [".lc-body", ".lc-scroll", ".lc-thread-foot", ".lc-below"]) assert.ok(src("look.ts").match(/const HINTS = "([^"]*)"/)![1].split(", ").includes(part), `${part} is ended as a session opens`);
});

test("On this session stands still while the panel moves: it is in the page's body, not in the chat's column, and fades both ways", () => {
  const session = src("Session.tsx");
  assert.ok(session.indexOf("<OnSession ") > session.indexOf("</section>"), "the list hangs from the chat's edge, which moves");
  assert.match(session, /const listLife = usePresence\(listed, MOTION\.menuOut\);/);
  assert.equal(value(app, ".lc-body", "position"), "relative");
  assert.equal(value(page, ".lc-on[data-closing]", "opacity"), "0");
});

test("The words you are reading keep their place while the chat changes width: the first block that starts in the view is held", () => {
  const b = (is: string, top: number, bottom: number, holds: Block<string>[] = [], inline = false): Block<string> => ({ is, top, bottom, inline, holds: () => holds });
  const chat = [
    b("turn 1", -900, -40),
    b("turn 2", -40, 700, [b("answer", -40, 700, [b("a paragraph from above", -40, 80, [b("a word", 20, 40, [], true)]), b("the next paragraph", 96, 200), b("a list", 210, 400)])]),
    b("turn 3", 710, 900),
  ];
  assert.equal(firstIn(chat, 0, 600), "the next paragraph", "a block that re-wraps out of sight above the view pushed the words along");
  // Nothing starts in the view: no place to hold, and a word in a line is not one, since its line wraps.
  assert.equal(firstIn([b("one long paragraph", -400, 900, [b("a word", 20, 40, [], true)])], 0, 600), null);
  assert.equal(firstIn([b("far below", 650, 900)], 0, 600), null);
  const session = src("Session.tsx");
  // Read before the page changes, and never at the end, where the follow keeps the end itself.
  assert.match(session, /if \(widthWas\.current !== widthKey\) \{[\s\S]*?if \(away\) reading\.take\(scroller\.current\);\s*\}/);
});

test("Finding the block at the top of a long chat measures the turns' own boxes first, so scrolling lays out no turn that is out of sight", () => {
  // Every [data-item] of the chat was measured by halves: each one in a skipped turn laid that turn out, some 30ms a scroll in a chat of 80 turns.
  const at = fn(src("Session.tsx"), "blockAt");
  assert.match(at, /under\(\(under\(el\.querySelectorAll<HTMLElement>\("\.lc-turn"\)\) \?\? el\)\.querySelectorAll<HTMLElement>\("\[data-item\]"\)\)/);
});

test("Fill the window and Back beside the chat put the columns in place at once, so the button you pressed is still under the pointer, and Back fades the chat in", () => {
  const session = src("Session.tsx");
  assert.match(session, /setRefit\(prevDock\.open && dock\.open && prevDock\.full !== dock\.full\);/);
  assert.match(session, /data-refit=\{refit \|\| undefined\}/);
  assert.equal(value(app, ".lc-session[data-panel][data-refit] .lc-body", "transition"), "none");
  assert.match(session, /if \(!dock\.full && !prefersReducedMotion\(\)\) for \(const el of [^\n]*\.animate\(\[\{ opacity: 0 \}, \{ opacity: 1 \}\]/);
  // Closing from the whole window, the panel keeps its width: it shrank to a strip at the left, its rows a word wide.
  assert.equal(value(app, ".lc-session[data-left-wide] .lc-body > .lc-panel[data-leaving]", "justify-self"), "stretch");
});

test("A panel that covers the chat fades over it, both ways, with no blank page between", () => {
  const over = value(app, ".lc-session[data-wide]:not([data-refit]) .lc-thread > :is(.lc-stage, .lc-thread-foot)", "transition");
  assert.match(over ?? "", /^opacity var\(--lc-panel-hide\) ease, visibility 0s var\(--lc-panel-hide\)/, "the chat is hidden in one frame, before the panel has come in");
  const narrow = [...app.matchAll(/@container lc-session \(max-width: 786px\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  assert.match(narrow, /\.lc-session \.lc-body > \.lc-panel\[data-leaving\] \{\s*z-index: 2;\s*grid-column: 1 \/ -1;/, "in a narrow session a closing panel jumps out past the right edge");
});

test("A panel's tab that opens or closes moves the others to their places", () => {
  assert.equal(tabMove(180, 90, 0), 90, "the tab after a closed one starts from where it was seen");
  assert.equal(tabMove(180, 90, 40), 130, "moved again on its way, it goes on from where it is");
  assert.equal(tabMove(300, 300, 0), 0, "one the scrolled row kept in its place flies in from the side");
  for (const [file, part] of [["Switcher.tsx", "PanelTabs"], ["Terminal.tsx", "TerminalSurface"]]) assert.match(fn(src(file), part), /useLayoutEffect\(\(\) => follow\.pass\(/, `${part}'s tabs jump`);
  // A tab on its way reached past the row and left its end faded as if there were more to scroll to.
  assert.doesNotMatch(fn(src("Switcher.tsx"), "PanelTabs"), /scrollWidth/);
});

test("A wait shorter than a glance says nothing: the panel's words for one come after 200ms, by a timer Quick can't cut short", () => {
  assert.match(src("Panel.tsx"), /const waitFor = \(what: string\) => \(\s*<Late>/);
  assert.match(src("Late.tsx"), /export const LATE_MS = 200;/);
  assert.match(src("Late.tsx"), /window\.setTimeout\(\(\) => setDue\(true\), ms\)/);
});

/* ---------- The terminal ---------- */

test("The terminal takes the end of the chat up by what no longer fits, and leaves one you have scrolled up where it is", () => {
  assert.equal(riseOf({ text: 2000, view: 700, top: 1300, h: 270 }), 270, "a long chat at its end goes up with the box");
  assert.equal(riseOf({ text: 600, view: 700, top: 0, h: 270 }), 170, "a short one goes up only by what is covered");
  assert.equal(riseOf({ text: 300, view: 700, top: 0, h: 270 }), 0, "one that still fits doesn't move");
  assert.equal(riseOf({ text: 2000, view: 700, top: 400, h: 270 }), 0, "what you are reading further up moved");
});

test("The terminal comes up and goes down as a move, at Quick too, and one already up as the session opens is simply there", () => {
  const session = src("Session.tsx");
  // Its fade was on the element Quick settles, so it never played; closing it, the drawer was gone in one frame.
  assert.match(session, /<div className="lc-below" role="region" aria-label="Bottom panel" inert=\{!below \|\| undefined\}>/);
  assert.match(session, /<div ref=\{entering\} className="lc-below-in">/);
  assert.doesNotMatch(surfaces, /lc-below-in 260ms|@keyframes lc-below-in/);
  assert.match(session, /useState<"shut" \| "over" \| "up">\(belowOn \? "up" : "shut"\)/);
  assert.match(session, /setBelowAt\(prefersReducedMotion\(\) \? \(belowOn \? "up" : "shut"\) : "over"\);/);
  // On its way it lies over a page laid out without it, so no line of the chat is cut before the drawer is there.
  assert.equal(value(surfaces, '.lc-thread[data-below="over"] > .lc-below', "position"), "absolute");
  const ride = fn(src("session-moves.ts"), "rideBelow");
  assert.match(ride, /const from = on \? \{ drawer: offOf\(drawer\), foot: offOf\(foot\), chat: offOf\(chat\) \}/, "pressed again halfway, it starts over instead of turning round");
  assert.doesNotMatch(ride, /height:|bottom:/, "the ride lays the page out on every frame");
});

/* ---------- The card over the box ---------- */

test("The chat's end rises clear of a card that comes up over the box and settles as it goes, and opening a session or sending a message moves nothing", () => {
  assert.equal(footAsks({ last: 90, now: 240, card: false }), "follow", "an ask covered the last lines you were reading");
  assert.equal(footAsks({ last: 240, now: 90, card: true }), "settle", "the chat dropped by the card's height in one frame");
  assert.equal(footAsks({ last: 240, now: 90, card: false }), null, "a box emptied by Send pulls the chat about");
  assert.equal(footAsks({ last: 0, now: 90, card: false }), null, "the first measure scrolls a session away from where you were");
  assert.equal(footAsks({ last: 90, now: 90, card: true }), null);
});

/* ---------- The folds of a turn ---------- */

test("Steps opened while a turn works stay open as it ends, with the steps opened in them and their scroll", () => {
  // The live line and the folded line that takes its place each kept this for itself, so the list snapped shut and the answer jumped up.
  const first = holdSteps("t1");
  const second = holdSteps("t1");
  const live = keptSteps("t1", "part1");
  assert.deepEqual(live, { open: false, opened: [], top: 0, stuck: true });
  Object.assign(live, { open: true, opened: ["it_3"], top: 60 });
  assert.equal(keptSteps("t1", "part1"), live, "the folded line reads another record");
  assert.equal(keptSteps("t1", "part2").open, false, "another part of the turn opens with it");
  // A scan's chat has two timelines of one session: folding the first away leaves what is open in the other.
  second();
  assert.equal(keptSteps("t1", "part1"), live, "folding How it went forgets the working turn's open steps");
  first();
  assert.equal(keptSteps("t1", "part1").open, false, "a chat that left the page comes back unfolded");
  const tl = src("Timeline.tsx");
  assert.match(tl, /const kept = inTurn && part !== undefined \? keptSteps\(threadId, part\) : undefined;/, "the pinned line shares the turn's own open state");
  assert.match(fn(tl, "Summary"), /const kept = keptSteps\(threadId, part\);\s*const \[open, setOpen\] = useOpen\(kept\);/);
});

test("What opens in the chat unrolls on the app's one fold, and every arrow turns with it", () => {
  const tl = src("Timeline.tsx");
  for (const part of ["PlanCard", "StepRow", "Escalation", "TurnFoot"]) assert.match(fn(tl, part), /<Unfold open=/, `${part} pops open`);
  assert.match(fn(src("Crew.tsx"), "Fanout"), /<Unfold open=\{open\}>[\s\S]*<\/Unfold>/);
  assert.match(fn(src("Crew.tsx"), "Fanout"), /<Unfold open=\{peeked\.has\(t\.id\)\}>/);
  const turn = "rotate var(--lc-fold) var(--lc-ease-settle)";
  assert.equal(value(sheet("timeline.css"), ".lc-sum-chev", "transition"), turn);
  assert.equal(value(sheet("crew.css"), ".lc-ccard-chev", "transition"), turn);
  for (const chev of [".lc-trail-chev", ".lc-row-chev", ".lc-foot-chev"]) assert.equal(value(surfaces, chev, "transition"), turn, `${chev} has a pace of its own`);
  // The line pinned over the box opens at once: folding there would move the chat's end on every frame.
  assert.match(tl, /\{!inTurn && open && opened\}/);
});

test("A row pressed to open near the end stays under the pointer when what it opens has room over the message box, and the end is followed when it hasn't", () => {
  assert.equal(hasRoom({ foot: 440, h: 236, box: 720 }), true);
  assert.equal(hasRoom({ foot: 600, h: 236, box: 720 }), false);
  const keep = fn(src("session-moves.ts"), "keepPressed");
  assert.match(keep, /turn\.dataset\.running !== undefined\) return;/, "a turn at work loses its end");
});

test("The plan card in a chat shares no class with Settings' plans, whose sheet, loaded a moment after launch, gave it their padding and took its edge", () => {
  const plans = [...sheet("settings/plan.css").matchAll(/\.(lc-plan-card[\w-]*)/g)].map((m) => m[1]);
  assert.ok(plans.length > 0);
  assert.doesNotMatch(fn(src("Timeline.tsx"), "PlanCard"), /lc-plan-card/, "the chat's plan card changes shape a second after launch");
});

test("While you are asked whether to undo to a message, what would go stands faint, and Cancel brings it back", () => {
  const you = fn(src("Timeline.tsx"), "You");
  assert.match(you, /const cut = running \? undefined : edit !== null \? "edit" : rewinding \? "undo" : undefined;/);
  assert.match(you, /return \(\) => void delete turn\.dataset\.cut;/, "turns stay faint after Cancel");
  assert.equal(value(surfaces, ".lc-turn[data-cut] ~ .lc-turn", "opacity"), "0.4");
  // An undo takes the message itself too; an edit keeps it.
  assert.ok(blocks(surfaces, '.lc-turn[data-cut="undo"] .lc-you > :not(.lc-you-un, .lc-you-more)').length > 0);
});

/* ---------- Find, Latest, the details card ---------- */

test("Find, Latest and the details card fade out as they close, and Find gives the page and the keyboard back at the press", () => {
  const session = src("Session.tsx");
  assert.match(session, /const findLife = usePresence\(finding > 0 && view === "chat", MOTION\.menuOut\);/);
  assert.match(session, /const jumpLife = usePresence\(away, MOTION\.menuOut\);/);
  assert.equal(value(sheet("models.css"), ".lc-find[data-closing]", "opacity"), "0");
  assert.equal(value(app, ".lc-jump.l-glass[data-closing]", "opacity"), "0");
  assert.equal(value(app, ".lc-pin[data-closing] > .lc-dcard", "opacity"), "0");
  const find = src("Find.tsx");
  assert.match(find, /useLayoutEffect\(\(\) => \{\s*if \(closing\) return;[\s\S]*?paint\(\)\?\.delete\("lc-find"\);[\s\S]*?\}, \[closing\]\);/, "the matches stay lit until the bar has faded");
});

test("The details card opens at its full height: the context's bar has its line before the tool has answered", () => {
  // It came up 20px short and grew under the pointer as thread.info came back.
  assert.match(fn(src("DetailsParts.tsx"), "CardContext"), /const ctx = info \? info\.context : \(kept\.get\(thread\.id\) \?\?/);
});

test("On this session takes its presses: the chat is drawn over what is beside it only while the details card is in it", () => {
  const css = src("app.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const lifts = [...css.matchAll(/([^{}]*\.lc-body > \.lc-thread[^{}]*)\{([^{}]*)\}/g)].filter((m) => /z-index:/.test(m[2]) && /\[data-card/.test(m[1]));
  assert.equal(lifts.length, 1);
  assert.match(lifts[0][1], /\.lc-thread\[data-room="card"\]:is\(/, "the list's rows lie under the chat, which takes every press on them");
  assert.match(src("Models.tsx"), /listShown\(\{[^}]*pair: form \}\)/);
});

test("The panel's open tab always has its ×, the five it always names too", () => {
  assert.match(src("Switcher.tsx"), /\{\(own \|\| on\) && \(\s*<button type="button" className="lc-ptab-x l-focus"/);
});
