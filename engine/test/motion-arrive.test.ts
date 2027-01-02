/*
  A session started from Home arrives with Home's box (the mockup approved by the owner 2026-12-14, "Yes, build it"):
  Home's chips stand under the box, and pressing Enter carries the box down to the session's foot while the rest of the
  session comes in round it. The sums run from arrive.ts; the rest is read from the sources and sheets, since a stylesheet
  has nothing to run. Run with `node --test engine/test/motion-arrive.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// By its address: the engine's own check has no page's types, which this file's are.
const { afterStart, ARRIVE, ARRIVE_EASE, arrived, arriveMs, arriving, firstOf, leaveHome, shiftOf } = await import(new URL("../../ui/src/app/arrive.ts", import.meta.url).href);
const src = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
/** A sheet with its comments out, so a rule's words can't pass for the rule. */
const sheet = (path: string) => src(path).replace(/\/\*[\s\S]*?\*\//g, "");
/** Every block whose selector list holds exactly `selector`, in file order. */
const blocks = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).includes(selector)).map((m) => m[2]);
const value = (block: string, property: string) => block.match(new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`))?.[1].trim().replace(/\s+/g, " ");
const one = (css: string, selector: string, property: string) => blocks(css, selector).map((b) => value(b, property)).filter(Boolean).at(-1);
const app = sheet("app.css");
const home_ = sheet("home.css");

/** Home's box and the session's, as measured in a 1024 x 768 window. */
const HOME = { left: 280, top: 273, width: 712, height: 108 };
const FOOT = { left: 270, top: 642, width: 732, height: 80 };

test("Home's greeting stands over the box, and under it the pickers, on the edge of the words in it, and then the quick starts", () => {
  // The owner's pick of four boards (2027-01-02).
  const home = src("Home.tsx");
  const compose = home.slice(home.indexOf('className="lc-home-compose"'), home.indexOf('className="lc-home-foot"'));
  assert.match(compose, /<Hello \/>\s*<Composer[\s\S]*\/>\s*(?:\{\/\*[^\n]*\*\/\}\s*)?<div className="lc-home-pick" [^\n]*>\s*<ProjectName [\s\S]*?<\/div>[\s\S]*<div className="lc-home-chips">/, "the greeting, the box, the pickers and the chips aren't in their order");
  assert.equal(one(home_, ".lc-home-pick", "padding"), "0 8px");
  assert.equal(one(sheet("system.css"), ".lc-chip", "padding"), "0 8px");
});

test("Home notes where its box stood only for a session that opens here, and the note is read by that session alone", () => {
  leaveHome("a", HOME, 1000);
  assert.equal(arriving("b", 1010), null, "another session took the box");
  assert.deepEqual(arriving("a", 1010), HOME);
  // Read twice (React runs a new view's effects twice in development), then taken.
  assert.deepEqual(arriving("a", 1020), HOME);
  arrived("b");
  assert.deepEqual(arriving("a", 1030), HOME, "another session's arrival took the note");
  arrived("a");
  assert.equal(arriving("a", 1040), null, "the session opened again and the box travelled again");
});

test("A session opened long after it was started from Home has no box travelling into it", () => {
  leaveHome("a", HOME, 1000);
  assert.equal(arriving("a", 1000 + ARRIVE.fresh + 1), null);
  assert.equal(arriving("a", 1010), null, "a stale note came back");
  const home = src("Home.tsx");
  // Started in the background (⌘Enter) or as a comparison, Home stays: nothing is noted and nothing goes.
  assert.match(home, /const opens = !quietly && !\(compare\.length && asMode === "standard"\);\s*if \(opens\) setSending\(true\);/);
  assert.match(home, /\} else \{\s*const tray = box\.current\?\.querySelector\("\.lc-tray"\);\s*if \(tray\) leaveHome\(t\.id, tray\.getBoundingClientRect\(\), Date\.now\(\), round\(\)\);\s*onStarted\(t\.id\);/);
  assert.match(home, /\} catch \(e\) \{\s*setSending\(false\);/, "a send that was turned down leaves Home without its headline");
});

test("What you start from New opens while New is still on screen, and is offered by a toast once you have gone elsewhere", () => {
  assert.equal(afterStart({ here: true, quietly: false }), "open");
  assert.equal(afterStart({ here: true, quietly: true }), "toast", "⌘Enter starts it without opening it");
  assert.equal(afterStart({ here: false, quietly: false }), "toast", "the window leaves the chat you went to, and takes your typing with it");
  // Every way out of New and of its With a bot goes by it: none calls its opener past the check.
  const here = /const here = useRef\(true\);\s*useEffect\(\(\) => \(\(here\.current = true\), \(\) => void \(here\.current = false\)\), \[\]\);/;
  const home = src("Home.tsx");
  assert.match(home, here);
  const start = home.slice(home.indexOf("  const start = async ("), home.indexOf("  // To the bots or back"));
  assert.equal([...start.matchAll(/^ *(?:if \([^\n]*\) )?on(?:Started|Compare)\(/gm)].length, 3);
  assert.equal([...start.matchAll(/afterStart\(\{ here: here\.current, quietly(?:: false)? \}\) === "(?:toast|open)"\)/g)].length, 3);
  assert.match(home, /onHanded: \(to\) => \{[\s\S]{0,200}if \(afterStart\(\{ here: here\.current, quietly: false \}\) === "open"\) open\(\);\s*else toast\(/);
  const bots = src("bots/StartBots.tsx");
  assert.match(bots, here);
  assert.match(bots, /if \(afterStart\(\{ here: here\.current, quietly: false \}\) === "open"\) onGroup\(g\.id\);\s*else toast\(/);
  assert.match(bots, /await rpc\("thread\.send"[^\n]*\n\s*if \(afterStart\(\{ here: here\.current, quietly: false \}\) === "open"\) \{[\s\S]*?onBot\(lead\.id\);\s*\} else toast\(/, "the bot's chat opens past the check");
  // Nor does the prompt check's Start new session, pressed in a session you then left.
  const check = src("Precheck.tsx");
  assert.match(check, here);
  assert.match(check, /if \(afterStart\(\{ here: here\.current, quietly: false \}\) === "open"\) openSession\(t\.id\);\s*else toast\(/);
});

test("The box starts exactly where Home had it: as tall, as wide, and shifted back to its corner", () => {
  const first = firstOf(HOME, FOOT);
  assert.deepEqual(first, { height: 108, inset: 10 });
  // Laid out in its first frame the session's box grows upward from the foot and comes in by 10 at each side.
  const laid = { left: FOOT.left + first.inset, top: FOOT.top - (first.height - FOOT.height), width: FOOT.width - 2 * first.inset, height: first.height };
  const shift = shiftOf(HOME, laid);
  assert.deepEqual({ left: laid.left + shift.x, top: laid.top + shift.y, width: laid.width, height: laid.height }, HOME);
  // A box that was shorter or wider on Home is never squeezed: it starts at the session's size and only travels.
  assert.deepEqual(firstOf({ ...HOME, width: 800, height: 60 }, FOOT), { height: 80, inset: 0 });
});

test("The way takes 680ms, 480 at Quick, on a curve the eye can follow, and plays at Quick instead of being ended", () => {
  assert.equal(arriveMs(undefined), 680);
  assert.equal(arriveMs("full"), 680);
  assert.equal(arriveMs("quick"), 480);
  // Less than half of the way is behind it after a tenth of a second at Quick: on the ease-out it had, most of it was, and the box seemed to jump.
  const [x1, y1, x2, y2] = ARRIVE_EASE.match(/[\d.]+/g)!.map(Number);
  const on = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let t = 0;
  while (on(x1, x2, t) < 100 / 480) t += 0.001;
  assert.ok(on(y1, y2, t) < 0.5, `it is ${Math.round(on(y1, y2, t) * 100)}% down by then`);
  const look = src("look.ts");
  assert.match(look, /const HINTS = "[^"]*\[data-travel\], \[data-arrive\] \.lc-you > p, \[data-arrive\] \.lc-bc-you > p[,"]/, "Quick ends the box's way as the session opens");
  const box = src("Composer.tsx");
  assert.match(box, /if \(prefersReducedMotion\(\)\) return arrived\(arriveId\);/, "the box travels under Reduce motion");
  assert.match(box, /const timing = \{ duration: arriveMs\(document\.documentElement\.dataset\.motion\), easing: ARRIVE_EASE \};/);
  // The paper's own fade is off before the box is measured, or its 6px slide would be in the shift.
  assert.ok(box.indexOf("for (const a of session?.getAnimations() ?? []) a.finish();") < box.indexOf("const first = firstOf("), "the box is measured while the paper still slides");
  // No rule switches the paper's entry off on the mark: it would start again when the mark comes off, after the box had landed.
  assert.equal(blocks(app, ".lc-session[data-arrive]").length, 0, "the paper's entry plays a second time once the box has landed");
});

test("The times in the sheet are the ones arrive.ts holds", () => {
  const tokens = blocks(app, ":root").find((b) => value(b, "--lc-arrive-head")) ?? "";
  assert.equal(value(tokens, "--lc-arrive-head"), `${ARRIVE.headOut}ms`);
  assert.equal(value(tokens, "--lc-arrive-wait"), `${ARRIVE.youWait}ms`);
  assert.equal(value(tokens, "--lc-arrive-you"), `${ARRIVE.youIn}ms`);
  assert.equal(one(app, ".lc-session[data-arrive] .lc-you > p", "animation"), "lc-arrive-you var(--lc-arrive-you) var(--l-ease-out) var(--lc-arrive-wait) backwards");
  // The greeting, the pickers and the chips go as the box leaves, at once under Reduce motion.
  assert.equal(one(home_, ".lc-home-in[data-sending] :is(.lc-hello, .lc-home-pick, .lc-home-chips)", "opacity"), "0");
  assert.match(home_, /\.lc-home-chips \{\s*transition: opacity var\(--lc-arrive-head\) /);
});

test("The pill of the turn that starts comes in only once the box is down past its place, at Quick too", () => {
  const tokens = blocks(app, ":root").find((b) => value(b, "--lc-arrive-head")) ?? "";
  assert.equal(value(tokens, "--lc-arrive-pill"), `${ARRIVE.pillWait}ms`);
  assert.equal(one(app, ".lc-session[data-arrive] .lc-lp", "animation"), "lc-chunk-in 180ms ease var(--lc-arrive-pill) backwards", "the box comes down over the pill");
  assert.equal(one(app, 'html[data-motion="quick"] .lc-session[data-arrive] .lc-lp', "animation-delay"), "calc(var(--lc-arrive-pill) * 0.7)");
  assert.match(src("look.ts"), /const HINTS = "[^"]*\[data-arrive\] \.lc-lp[,"]/, "Quick ends the wait as the session opens");
  // The pill stands 12 over the box, and the box has under 12 of its way left by then, from as high as a tall window has Home's.
  const [x1, y1, x2, y2] = ARRIVE_EASE.match(/[\d.]+/g)!.map(Number);
  const on = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  for (const [wait, way] of [[ARRIVE.pillWait, ARRIVE.move], [ARRIVE.pillWait * 0.7, ARRIVE.moveQuick]]) {
    let t = 0;
    while (on(x1, x2, t) < wait / way) t += 0.001;
    assert.ok((1 - on(y1, y2, t)) * 500 < 12, `${Math.round((1 - on(y1, y2, t)) * 500)} of 500 left`);
  }
});

test("What was still going as Home handed over goes on behind the box in the session, once, and the row whose place the session's own line has does not", () => {
  const home = src("Home.tsx");
  assert.match(home, /const round = \(\) => box\.current\?\.querySelectorAll<HTMLElement>\("\.lc-hello, \.lc-home-chips"\) \?\? \[\];/);
  // Before the box is moved, and never under Reduce motion, which has returned by then.
  const box = src("Composer.tsx");
  const still = box.indexOf("return arrived(arriveId);");
  const put = box.indexOf("stillGoing(arriveId, session);");
  assert.ok(still > 0 && put > still && put < box.indexOf("const first = firstOf("));
  // Taken as they are put in: React runs a new view's effects twice in development, and the second run would put them in again.
  assert.match(src("arrive.ts"), /of note\.left\.splice\(0\)\) \{/);
  assert.match(src("arrive.ts"), /el\.setAttribute\("data-travel", ""\);\s*into\.prepend\(el\);/, "Quick ends the fade as the session opens");
  assert.ok(ARRIVE.underOut < ARRIVE.headOut);
});
