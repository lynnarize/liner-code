/*
  Home as the owner ruled it for "line and dot" (2026-11-27, board Home): the headline with no two-stroke mark above it,
  no "Runs on" row, Carry on as an import banner at Home's foot (2026-12-03, it was three cards), and one switch in Settings ("Show Carry on on Home", on by
  default) that takes Carry on away everywhere: the banner, the sidebar's panel and the reads behind them. These read the
  app's source as text. Run with `node --test engine/test/home-carry-on.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
/** The text from `from` up to the first `to` after it. */
const span = (s: string, from: string, to: string) => {
  const a = s.indexOf(from);
  assert.ok(a >= 0, `${from} is missing`);
  const b = s.indexOf(to, a + from.length);
  return s.slice(a, b < 0 ? undefined : b);
};

test("Home's headline is the board's words in the name's face, with nothing drawn above it", () => {
  const home = app("Home.tsx");
  const head = span(home, '<div className="lc-home-head">', "</h1>");
  // It asks for a folder only while there is none (No project): the chip under it names the one picked (polish, SHELL-17).
  assert.match(head, /What are we making\?\{project\.name === NO_PROJECT && <> <span>Pick a folder, say it plainly\.<\/span><\/>\}/);
  // Nothing before the headline in its block: no icon, no mark, no picture.
  const before = head.slice(0, head.indexOf("<h1"));
  assert.doesNotMatch(before, /<I\.|<svg|Mark|<img|lc-ht/, "something is drawn above the headline");
  const css = app("app.css");
  assert.match(span(css, ".lc-home-h {", "}"), /font: 600 28px\/1\.15 var\(--lc-font-name\)/, "the headline isn't Instrument Sans 28/600");
});

test("Home has no Runs on row", () => {
  for (const f of ["Home.tsx", "CarryOn.tsx"]) assert.doesNotMatch(app(f), /Runs on/i, `${f} has a Runs on row`);
});

test("Carry on shows on Home as one import banner at its foot, only while it is on, and no longer as cards", () => {
  const home = app("Home.tsx");
  const compose = home.indexOf('className="lc-home-compose"');
  const foot = home.indexOf('className="lc-home-foot"');
  assert.ok(compose > 0 && foot > compose, "Carry on isn't under the box");
  assert.match(home.slice(foot, foot + 200), /\{carryOn && <HomeImport projectId=\{project\.id\} onOpen=\{onStarted\} \/>\}/, "the banner doesn't wait on the switch");
  assert.match(home, /const carryOn = useEngine\(\(s\) => carryOnOn\(s\.settings\)\)/);
  const carry = app("CarryOn.tsx");
  assert.doesNotMatch(carry, /lc-hc-card|HOME_CARDS|export function HomeCarry/, "Home still draws Carry on's cards");
  const banner = span(carry, "export function HomeImport(", "\n}\n");
  // The sessions only: the work not committed stays in the sidebar's panel, and no Git is asked for Home.
  assert.match(banner, /useCarry\(undefined, false, onOpen\)/);
  assert.match(banner, /<b>\{offerOf\(tools\)\}<\/b>/);
  assert.match(banner, /onClick=\{\(\) => setOpen\(true\)\}/, "pressing the banner doesn't open the pop-up");
  assert.match(banner, /\{open && <ImportDialog /);
  const css = app("app.css");
  assert.match(rule(css, ".lc-imp"), /background: var\(--lc-card\);\s*box-shadow: var\(--lc-card-ring\);/, "the banner isn't the boards' faint card");
  assert.match(rule(css, ".lc-home-foot"), /justify-content: flex-end;/, "the banner doesn't rest at Home's foot");
});

test("Closing Home's import banner keeps it away until a session it hasn't offered turns up, not when one it offered moves on", () => {
  const banner = span(app("CarryOn.tsx"), "export function HomeImport(", "\n}\n");
  // By which sessions it offered, never by time: a Claude Code session still going on moves on every turn.
  assert.match(banner, /const fresh_ = c\.theirs\.filter\(\(x\) => !shut\.has\(keyOf\(x\)\)\);/, "the banner isn't kept away by the sessions it offered");
  assert.doesNotMatch(banner, /x\.at > shut/, "a session that moves on brings the closed banner back");
  assert.match(banner, /if \(!fresh_\.length && !open\) return null;/);
  assert.match(banner, /localStorage\.setItem\(SHUT, JSON\.stringify\(ones\)\)/, "closing doesn't keep the sessions it offered");
});

test("The import is for every agent tool, not Claude Code alone: its words name none in the pop-up, and the banner names at most two", () => {
  const carry = app("CarryOn.tsx");
  const dlg = span(carry, "function ImportDialog(", "\n}\n");
  assert.match(dlg, /title="Import sessions"/);
  assert.doesNotMatch(dlg, /Claude Code|Codex/, "the pop-up names a tool in its words");
  const offer = span(carry, "const offerOf =", "};");
  assert.match(offer, /return "Import your sessions from other tools";/, "three tools or more are each named in the banner");
  for (const t of ["opencode", "hermes"]) assert.match(span(carry, "const TOOLS:", ";\n"), new RegExp(`${t}: \\{ name: `), `${t} is shown by its id`);
  // A row says only what differs: the tool's mark where tools are mixed, the project when it isn't the one open on Home.
  assert.match(dlg, /\{mixed && <ModelMark /);
  assert.match(dlg, /\{x\.projectId !== here && <span>\{c\.nameOf\(x\.projectId\)\}<\/span>\}/);
  // Three tools or more, the chips keep to one line: a mark and a count, the name in the tooltip.
  assert.match(dlg, /const named = from\.length <= 2;/);
  // Chips to show one tool's sessions only when more than one tool has any.
  assert.match(dlg, /\{from\.length > 1 && \(\s*<div className="lc-imp-chips"/);
});

test("The import pop-up reads every tool's sessions, comes with the banner's sessions ticked, and brings in only the ticked ones", () => {
  const carry = app("CarryOn.tsx");
  const dlg = span(carry, "function ImportDialog(", "\n}\n");
  // From each tool, so a busy one doesn't crowd the others out.
  assert.match(dlg, /rpc\("sessions\.recent", \{ limit: IMPORT_MAX, each: true \}\)/);
  assert.match(carry, /const IMPORT_MAX = 50;/, "it asks for more than the engine gives");
  assert.match(dlg, /useState\(\(\) => new Set\(picked\.map\(keyOf\)\)\)/, "the banner's sessions don't come ticked");
  assert.match(dlg, /c\.bringAll\(on\)/);
  // Bring in is the one dialog's primary (system.tsx Dialog, board 5), at the foot's right, never a full-width bar.
  assert.match(dlg, /disabled: !on\.length \|\| busy/, "Bring in can be pressed with nothing ticked");
  assert.doesNotMatch(dlg, /lc-imp-go/, "Bring in is still a full-width bar in the dialog's body");
  // One brought in opens; several land in the sidebar.
  assert.match(span(carry, "const bringAll = async", "\n  };"), /if \(ids\.length === 1 && !failed\) onOpen\(ids\[0\]\);/);
});

test("Turned off, the sidebar's Carry on is not mounted, so it reads nothing and its menu rows count none", () => {
  const carry = app("CarryOn.tsx");
  const outer = span(carry, "export function CarryOn(", "\n}\n");
  assert.match(outer, /const on = useEngine\(\(s\) => carryOnOn\(s\.settings\)\);\s*return on \? <CarryOnPanel \{\.\.\.props\} \/> : null;/);
  // Going away, it says there is nothing, so the menus' rows go with it.
  assert.match(span(carry, "function CarryOnPanel(", "\n}\n"), /onCount\(0\);\s*opener\.current = null;/);
  // sessions.recent is asked from the hook both places mount, and from the import's pop-up, which only Home's banner mounts.
  assert.equal((carry.match(/rpc\("sessions\.recent"/g) ?? []).length, 2);
  assert.doesNotMatch(app("Sidebar.tsx"), /rpc\("sessions\.recent"/, "the sidebar still reads the tools' sessions itself");
});

test("Settings has one switch for Carry on, on by default, where Home's other choices are", () => {
  const settings = app("Settings.tsx");
  const field = span(settings, "function CarryOnField()", "\n}\n");
  assert.match(field, /const on = useEngine\(\(x\) => carryOnOn\(x\.settings\)\);/);
  assert.match(field, /<NamedSwitch name="Show Carry on on Home" checked=\{on\} onCheckedChange=\{\(carryOn\) => save\(\{ carryOn \}\)\} \/>/);
  assert.match(span(settings, '<Group title="Home"', "</Group>"), /<CarryOnField \/>/, "the switch isn't in Appearance's Home group");
});

test("On The Wall no tile carries dots in its corner, whatever state it is in", () => {
  const wall = app("Wall.tsx");
  assert.doesNotMatch(wall, /lc-ht|DOTS_OF/, "a tile carries dots again");
  assert.doesNotMatch(app("wall.css"), /\.lc-ht\b/, "the tile's dots keep a rule");
});

/** The body of the first rule whose selector list is exactly `selector`. */
const rule = (css: string, selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `${selector} has no rule`);
  return css.slice(at, css.indexOf("}", at));
};

test("Everything Home shows sits above whatever is behind it, its words straight on the backdrop with no sheet behind them", () => {
  const css = app("app.css");
  assert.match(rule(css, ".lc-home > .lc-top,\n.lc-home > .lc-home-in"), /position: relative;\s*z-index: 1;/, "Home's content is not lifted over the backdrop");
  assert.match(rule(css, ".lc-sea"), /z-index: 0;/, "the backdrop is not on the lower layer");
  // The owner's ruling ("remove the white"): no fill, fade, mask or pseudo-element sheet behind the headline, the chips row.
  const words = /\.lc-home-(head|h|top|chip|cap|tile|branch|direct|name)\b/;
  for (const [sel, body] of [...css.matchAll(/(^|\n)([^{}\n][^{}]*)\{([^{}]*)\}/g)].map((m) => [m[2].trim(), m[3]] as const)) {
    if (!words.test(sel)) continue;
    assert.doesNotMatch(sel, /::?(before|after)\b/, `${sel} draws a sheet behind Home's words`);
    assert.doesNotMatch(body, /mask-image|backdrop-filter/, `${sel} fades or blurs the backdrop behind Home's words`);
    if (!/\[data-open\]|:hover/.test(sel) && !/lc-home-tile/.test(sel)) assert.doesNotMatch(body, /(^|\n)\s*background(-color)?: (?!none)/, `${sel} puts a fill behind Home's words`);
  }
});

test("Settings' column of places is wide enough for Source control & issues with its New tag", () => {
  const css = app("settings.css");
  const cols = [...css.matchAll(/grid-template-columns: (\d+)px minmax\(0, 1fr\);/g)].map((m) => Number(m[1]));
  assert.ok(cols.at(-1)! >= 248, `the column is ${cols.at(-1)}px, and the longest place is cut short`);
});

test("On The Wall each column's head draws the state mark of what it holds, and no card draws one of its own", () => {
  const wall = app("Wall.tsx");
  assert.match(wall, /const COLUMN_MARK = \{ needs: "needs", working: "working", done: "done" \} as const;/);
  assert.match(wall, /<h2 className="lc-wall-ch">\s*<StateMark state=\{COLUMN_MARK\[c\.kind\]\} \/>/, "a column's head lost its mark");
  assert.doesNotMatch(wall, /lc-wt-mark|<SideMark /, "a card draws a mark of its own beside its column's");
});
