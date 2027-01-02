/*
  One light mark for work, and time as a stopwatch (the owner, 2026-12-26, board Mark): the words and wheels of a running time
  (stopwatch.ts), the clock and the marks as React draws them, and that nothing else in the app says "at work" by moving.
  Run with `node --test engine/test/one-mark-and-clock.test.ts`.
*/
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { ROOT } from "../../ui/lang/dictionary.ts";
import { byMinute, stopwatch, untilNext, wheels } from "../../ui/src/app/stopwatch.ts";

const app = join(ROOT, "ui/src/app");
const src = (file: string) => readFileSync(join(app, file), "utf8");

/** The clock and the mark, built as the app is and drawn to HTML by React. */
async function drawn() {
  const dir = mkdtempSync(join(tmpdir(), "lc-clock-"));
  const out = join(dir, "clock.mjs");
  await build({
    stdin: {
      contents: `import { createElement as h } from "react"; import { renderToStaticMarkup as draw } from "react-dom/server"; import { Clock } from "./Clock.tsx"; import { I, N, StateMark } from "./icons.tsx"; export const clock = (p) => draw(h(Clock, p)); export const mark = (p) => draw(h(StateMark, p)); export const changes = [draw(h(I.changes, {})), draw(h(N.changes, {}))];`,
      resolveDir: app, loader: "tsx",
    },
    outfile: out, bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "error",
    alias: { "@contracts": join(ROOT, "contracts/src/index.ts") }, loader: { ".css": "empty" },
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(${JSON.stringify(join(ROOT, "ui/package.json"))});` },
  });
  try {
    return (await import(pathToFileURL(out).href)) as { clock: (p: object) => string; mark: (p: object) => string; changes: string[] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("A running time says whole seconds, never one it hasn't reached, and keeps two digits after its first unit so its width holds", () => {
  assert.deepEqual([0, 0.9, 8, 59.99, 60, 65, 599, 3599.9, 3600, 3725, 36000].map(stopwatch), ["0s", "0s", "8s", "59s", "1m 00s", "1m 05s", "9m 59s", "59m 59s", "1h 00m", "1h 02m", "10h 00m"]);
  assert.equal(stopwatch(-3), "0s", "a clock a hair ahead of the engine's says less than nothing");
  assert.deepEqual([0, 59, 60, 299, 3900].map(byMinute), ["", "", "1m", "4m", "1h 5m"]);
});

test("A wheel is known by what it counts, so past 59s and 59m the ones that were there roll on and only the new unit's come in", () => {
  const keys = (s: number) => wheels(s).filter((p) => "digit" in p).map((p) => p.key);
  const digits = (s: number) => Object.fromEntries(wheels(s).flatMap((p) => ("digit" in p ? [[p.key, p.digit]] : [])));
  assert.deepEqual(keys(59), ["s1", "s0"]);
  assert.deepEqual(keys(60), ["m0", "s1", "s0"], "the seconds' wheels were swapped for others at a full minute");
  assert.deepEqual(digits(59), { s1: "5", s0: "9" });
  assert.deepEqual(digits(60), { m0: "1", s1: "0", s0: "0" }, "the three wheels don't turn in the same click");
  assert.deepEqual(keys(3599), ["m1", "m0", "s1", "s0"]);
  assert.deepEqual(keys(3600), ["h0", "m1", "m0"], "the minutes' wheels were swapped for others at a full hour");
  // From one second to the next only what changed turns.
  const turned = (a: number, b: number) => Object.keys(digits(b)).filter((k) => digits(a)[k] !== digits(b)[k]);
  assert.deepEqual(turned(64, 65), ["s0"]);
  assert.deepEqual(turned(69, 70), ["s1", "s0"]);
  assert.equal(wheels(3725).map((p) => ("digit" in p ? p.digit : p.text)).join(""), stopwatch(3725));
});

test("The clock ticks at the second itself and not more often than once a second, however late the last tick came", () => {
  // Tick after tick, each a little late: every second is said once, and none is skipped.
  let now = 1_000_300;
  const since = 1_000_000;
  const said: string[] = [];
  for (let i = 0; i < 70; i++) {
    const wait = untilNext(since, now);
    assert.ok(wait > 0 && wait <= 1004, `a wait of ${wait} ms`);
    now += wait + (i % 7) * 9;
    said.push(stopwatch((now - since) / 1000));
  }
  assert.deepEqual(said, Array.from({ length: 70 }, (_, i) => stopwatch(i + 1)));
  // Asleep for an hour, then one tick: right at once, since it is read off the wall's clock.
  assert.equal(stopwatch((since + 3_600_000 + 5_000 - since) / 1000), "1h 00m");
  const tsx = src("Clock.tsx");
  assert.match(tsx, /const at = Date\.now\(\);\s*setNow\(at\);\s*if \(!document\.hidden\) timer = window\.setTimeout\(read, untilNext\(since, at\)\);/);
  assert.match(tsx, /document\.addEventListener\("visibilitychange", read\)/, "the time is old when the window is back");
  assert.doesNotMatch(tsx, /setInterval|requestAnimationFrame/);
});

test("The clock is words to a screen reader, never announced by itself, and its wheels are hidden from it; stopped, it stands at the seconds it was given", async () => {
  const { clock } = await drawn();
  const html = clock({ since: Date.now() - 65_200, running: true });
  assert.match(html, /<span class="l-sr-only">1m 05s<\/span><span class="lc-clk-w" aria-hidden="true">/);
  assert.doesNotMatch(html, /aria-live|role="(?:timer|status)"/);
  assert.equal(html.match(/class="lc-clk-d"/g)?.length, 3);
  assert.doesNotMatch(html, /data-turn/, "the wheels roll as the clock comes, before a second has passed");
  assert.match(clock({ since: 0, running: false, secs: 52.8 }), /<span class="l-sr-only">52s<\/span>/);
  const css = src("clock.css");
  assert.match(css, /\.lc-clk-d \{[^}]*width: 1ch;/, "a digit's window follows its digit's width");
  for (const roll of ["in", "out"]) assert.match(css, new RegExp(`animation: lc-clk-${roll} 240ms cubic-bezier\\(0\\.77, 0, 0\\.175, 1\\);`), "the roll springs, loops or is another length");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lc-clk-d\[data-turn\] \{\s*mask: none;\s*\}\s*\.lc-clk-d\[data-turn\] > :is\(i, u\) \{\s*animation: none;/, "the digits roll when less motion is asked for");
});

test("At rest a digit of the clock stands alone and whole on the words' line: the digit before it is out of the way, and nothing cuts or fades the one that stands", async () => {
  // The digit before stood over the new one, half of it showing, from the first tick on (2026-12-27): the strip was a line less 4px high, and each
  // digit in it 4px less again, since 1lh is an element's own line and theirs was already the shorter one.
  const { clock } = await drawn();
  assert.equal(clock({ since: 0, running: false, secs: 59 }).match(/<span class="lc-clk-d"><i>\d<\/i><\/span>/g)?.length, 2, "a window holds more than its digit");
  const css = src("clock.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ on: m[1].trim(), says: m[2] }));
  const rest = rules.filter((r) => /^\.lc-clk/.test(r.on) && !r.on.includes("[data-turn]"));
  assert.ok(rest.length >= 4);
  for (const r of rest) assert.doesNotMatch(r.says, /(?:^|[\s;])(?:height|line-height|overflow|mask|transform|margin-top|vertical-align):/, `${r.on} moves, cuts or fades a digit at rest`);
  for (const r of rules) assert.ok(!(/line-height:[^;]*lh/.test(r.says) && /(?:^|[\s;])height:[^;]*lh/.test(r.says)), `${r.on} counts its height from a line it has just made shorter`);
  // Kept or not, the digit before is laid out of the line and is seen by the roll alone.
  assert.match(rules.find((r) => r.on === ".lc-clk-d > u")?.says ?? "", /position: absolute;[\s\S]*visibility: hidden;/, "the digit before shows, or pushes the one that stands");
  const tsx = src("Clock.tsx");
  assert.match(tsx, /onAnimationEnd=\{turns \? \(\) => setAt\(\(a\) => \(\{ \.\.\.a, was: undefined \}\)\) : undefined\}/, "the digit before stays in its window once the roll is over");
  assert.match(tsx, /was: still\(\) \? undefined : at\.digit/, "with less motion asked for no roll ends, so the digit before would stay");
});

test("Only the live line's clock counts seconds in the chat, it is gone while the turn waits on you, and the time a turn took stands where it stopped", () => {
  const tl = src("Timeline.tsx");
  assert.equal(tl.match(/<Clock /g)?.length, 1);
  assert.match(tl, /\{waiting \? \(\s*<b className="lc-lp-wait">Waiting for you<\/b>\s*\) : \(\s*<>[\s\S]{0,420}<Clock since=\{from\} running \/>/);
  assert.match(tl, /const from = first\.at \+ waited;/, "the time you were waited for is counted as work");
  assert.match(tl, /<Tick className="lc-wk-time l-num" text=\{\(\) => byMinute\(/, "a step at work counts seconds beside the line's own clock");
  assert.match(tl, /`Worked for \$\{tookWords\(took\)\}`/);
  assert.match(tl, /const tookWords = \(s: number\) => \(s < 1 \? duration\(s\) : stopwatch\(s\)\);/, "a turn's time jumps to other words as it ends");
});

test("Every working mark on screen moves in step: its pixels count from the page's own start, as it comes and when it is shown again", async () => {
  const icons = src("icons.tsx");
  assert.match(icons, /if \(a instanceof CSSAnimation && a\.startTime !== 0\) a\.startTime = 0;/);
  assert.match(icons, /useLayoutEffect\(\(\) => \(state === "working" && el\.current \? inStep\(el\.current\) : undefined\), \[state\]\);/, "a mark is drawn once out of step");
  assert.match(icons, /onAnimationStart=\{state === "working" \? \(e\) => inStep\(e\.currentTarget\) : undefined\}/, "a list shown again moves apart from the rest");
  assert.doesNotMatch(icons.slice(icons.indexOf("function inStep("), icons.indexOf("export type StepState")), /requestAnimationFrame|setInterval|setTimeout/, "the mark runs code as it moves");
  const { mark } = await drawn();
  assert.match(mark({ state: "working", size: 16, label: "Working" }), /^<span class="lc-mk" data-s="working" style="--mk-d:3px;--mk-g:1px;--mk-box:16px" role="img" aria-label="Working">(?:<i><\/i>){9}<\/span>$/);
  // With less motion asked for it still shows it works, by its light alone.
  assert.match(src("app.css"), /@media \(prefers-reduced-motion: reduce\) \{\s*\.lc-mk\[data-s="working"\] \{\s*--mk-r: 1;\s*\}\s*\.l-scope \.lc-mk > i \{\s*animation-duration: var\(--mk-loop, 0s\) !important;\s*animation-iteration-count: infinite !important;/);
});

test("An agent beside the session never has the moving mark: the Reviewer reading and Opus asked for a plan show their model's logo in its colour", () => {
  const tl = src("Timeline.tsx");
  assert.match(tl, /\{review\.status === "running" \? <ModelMark kind=\{markOf\(review\.reviewer\)\} size=\{12\} \/> : <I\.reviewer size=\{12\} \/>\}/);
  assert.match(tl, /\{state === "working" \? <ModelMark kind=\{markOf\(`claude:[^\n]*size=\{14\} \/> : <StateMark state=\{state\} label=/);
  assert.match(src("surfaces.css"), /:is\(\.lc-foot-chip, \.lc-esc-h\) > \.lc-mark\[data-brand\] \{\s*fill: var\(--lc-tint, currentColor\);/);
  assert.doesNotMatch(src("security/ScanSession.tsx"), /<StateMark state="working" label=\{MARK_WORD\.working\} \/>\s*<span>Reading what the scan found/, "the double-check moves beside the scan's own mark");
});

test("No list, bar or picture says a session works by a movement of its own, and what loops in the app is named here", () => {
  // Loops that say something else: a page or picture loading, a button's or a sign-in's short wait, the checks of a pull request, a bot's own face, the start-up screen, a demo picture.
  const known = new Set(["lc-frame-wait", "lc-wl-spin", "lc-mk-light", "lc-mk-twinkle", "lc-mark-breathe", "lc-breathe", "l-spin", "lc-thumb-wait", "lc-face-dot", "lc-map-goes"]);
  for (const file of (readdirSync(app, { recursive: true }) as string[]).filter((f) => f.endsWith(".css") && !f.endsWith("design/intro.css")))
    for (const m of src(file).matchAll(/animation: ([\w-]+)[^;]*\binfinite\b/g)) assert.ok(known.has(m[1]), `${file}: ${m[1]} is a second way to say something is at work`);
});

test("Changes is the set's plus over a minus, in the rows and in the header alike", async () => {
  const { changes } = await drawn();
  const d = changes.map((svg) => /<path d="([^"]+)"/.exec(svg)?.[1]);
  // The icons are the app's own set since 2026-12-28 (docs/brand/icons).
  const real = readFileSync(join(ROOT, "docs/brand/icons/svg/changes.svg"), "utf8");
  for (const path of d) assert.ok(path && real.includes(`"${path}"`), "Changes is another icon");
});

test("A Code session's chat ends with what was said last: its team is in its list and panel; Design's chat, a scan and the side chat, which have neither, keep the card", () => {
  assert.match(src("Timeline.tsx"), /\{teamCard && \(\s*<Boundary label="The cards" quiet>\s*<ChatCards threadId=\{threadId\} \/>/);
  assert.match(src("Session.tsx"), /<Timeline threadId=\{thread\.id\} docked teamCard=\{false\}/);
  for (const file of ["design/Chat.tsx", "security/ScanSession.tsx", "SideChat.tsx"]) {
    assert.match(src(file), /<Timeline /);
    assert.doesNotMatch(src(file), /teamCard=\{false\}/, `${file} lost its team's card and has nothing in its place`);
  }
});

test("One agent at work is stopped from its own row in a Code session's list, rail and panel, and from the live line only where there is no such list", () => {
  const tl = src("Timeline.tsx");
  // The live line's Stop stands aside for the list, but not in a session worked on from another computer, which has no list here.
  assert.match(src("Session.tsx"), /<LiveLine threadId=\{thread\.id\} listed \/>/);
  assert.match(tl, /return t && \(!listed \|\| t\.remote\) \? <LoneStop thread=\{t\} \/> : null;/);
  // What took its place: a row's Stop asks for the same agents the live line's did, those with a task the engine can end, and the rail opens the same rows.
  assert.match(src("Crew.tsx"), /stops: Boolean\(t\.agent\?\.taskId\),/);
  const list = src("TeamList.tsx");
  assert.match(list, /onStop=\{plain && r\.stops \? \(\) => stopAgents\(thread\.id, \[r\.item!\]\) : undefined\}/);
  assert.match(list, /\{\(close\) => <TeamPart thread=\{thread\}/, "the rail's button no longer opens the rows, so nothing there stops an agent");
  assert.match(src("TeamRow.tsx"), /aria-label=\{`Stop \$\{row\.who \|\| row\.job\}`\} onClick=\{onStop\}/);
});

test("The person reads Lead, never Coordinator: the engine's name for it is turned or left out wherever it would show", () => {
  // In the app's own sources no word that is shown has it: only the engine's name, compared or turned (chat-cards.ts leadSaid), and words that find a setting.
  for (const file of (readdirSync(app, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)))
    src(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").split("\n").forEach((line) => {
      const left = line.replace(/^const TO_LEAD = .*/, "").replace(/["'](?:swarm:)?coordinator["']/g, "").replace(/words="[^"]*"/g, "").replace(/(?:\bCoordinator|"(?:Swarm|Teamwork) Coordinator"): "Lead"/g, "");
      assert.doesNotMatch(left, /coordinator/i, `${file}: ${line.trim().slice(0, 120)}`);
    });
  // The / menu and the line that says a team is on are the engine's words, read by the person alone.
  const api = readFileSync(join(ROOT, "engine/src/api.ts"), "utf8");
  assert.doesNotMatch(api.slice(api.indexOf("export const LINER_COMMANDS"), api.indexOf("];", api.indexOf("export const LINER_COMMANDS"))), /coordinator/i);
  assert.doesNotMatch(api, /is on for this session\.[^"]*coordinator/i);
  // The lead's own row in the timeline ("Teamwork Coordinator") is the session itself, so the live line and its counts pass it by.
  assert.match(src("Timeline.tsx"), /const entries = all\.filter\(\(e\) => e\.kind !== "tool" \|\| !isLeadRow\(e\.it\)\);/);
});

test("On the board and on an agent's page a post says the lead and never the engine's name for it, and the post itself is not changed", () => {
  const crew = src("Crew.tsx");
  assert.match(crew, /<p>\{leadSaid\(p\.from === "system" \? tr\(postText\(p\)\) : postText\(p\), taken\)\}<\/p>/);
  assert.match(crew, /<div className="lc-cr-report">\{m && swarm \? leadSaid\(report, /);
  assert.match(crew, /if \(t\.agent\?\.report && t\.agent\.taskId\?\.startsWith\("swarm:"\)\) return firstSentence\(t\.agent\.report, \[\], true\) \|\| "Finished";/, "a team's agent is said by whom it wrote to");
  // Only what is drawn: the app sends no post that went through it.
  assert.doesNotMatch(crew, /rpc\([^\n]*leadSaid/);
});
