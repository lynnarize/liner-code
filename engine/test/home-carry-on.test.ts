/*
  Home as the owner ruled it for "line and dot" (2026-11-27, board Home): the headline with no two-stroke mark above it,
  no "Runs on" row, the offer to import sessions at Home's foot (2026-12-03, redrawn 2026-12-28), and one switch in Settings (on by
  default) that takes it and Carry on away everywhere: the offer, the sidebar's panel and the reads behind them. These read the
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

test("Home's one heading is its greeting, and With a bot, which has none to look at, still says one to a screen reader", () => {
  // The owner asked for the greeting on 2027-01-02. Board SHome (2026-12-22) had taken the headline of that time and the switch beside it out.
  const home = app("Home.tsx");
  assert.match(home, /\{botsOn && <h1 className="l-sr-only">New, with your bots<\/h1>\}/);
  assert.equal([...home.matchAll(/<h1[ >]/g)].length, 2);
  assert.match(home, /<h1 className="lc-hello">\s*\{greetingAt\(hour, firstName\(given \|\| /);
  assert.doesNotMatch(home, /What are we making|lc-home-h"|Segmented/);
});

test("Home has no Runs on row", () => {
  for (const f of ["Home.tsx", "CarryOn.tsx"]) assert.doesNotMatch(app(f), /Runs on/i, `${f} has a Runs on row`);
});

test("Home offers to bring in other tools' sessions in one card at its foot, only while the switch is on", () => {
  // The offer and its card have parts and tests of their own since 2026-12-28 (ImportCard.tsx, import-card.test.ts).
  const home = app("Home.tsx");
  const compose = home.indexOf('className="lc-home-compose"');
  const foot = home.indexOf('className="lc-home-foot"');
  assert.ok(compose > 0 && foot > compose, "the offer isn't under the box");
  assert.match(home.slice(foot, foot + 200), /\{carryOn && <HomeImport \/>\}/, "the offer doesn't wait on the switch");
  assert.match(home, /const carryOn = useEngine\(\(s\) => carryOnOn\(s\.settings\)\)/);
  const offer = span(app("ImportCard.tsx"), "export function HomeImport(", "\n}\n");
  assert.match(offer, /onClick=\{\(\) => setOpen\(true\)\}/, "pressing the offer doesn't open the card");
  // Gone, it fades from its place, and the card holds the part up while it is open.
  assert.match(offer, /usePresence\(offer\.length > 0, MOTION\.menuOut\)/);
  assert.match(offer, /if \(!life\.mounted && !open\) return null;/);
  assert.match(rule(app("folders.css"), ".lc-im-offer"), /background: var\(--lc-card\);\s*box-shadow: var\(--lc-card-ring\);/, "the offer isn't the boards' card");
  assert.match(rule(app("app.css"), ".lc-home-foot"), /justify-content: flex-end;/, "the offer doesn't rest at Home's foot");
});

test("Carry on's panel lists only tools that are not brought in, whose sessions wait in Imported", () => {
  const carry = app("CarryOn.tsx");
  assert.match(carry, /const brought = useImports\(\)\.sources;/);
  assert.match(carry, /found\.filter\(\(x\) => !brought\.includes\(x\.tool as ImportSource\)\)/);
  for (const t of ["opencode", "hermes"]) assert.match(span(carry, "const TOOLS:", ";\n"), new RegExp(`${t}: \\{ name: `), `${t} is shown by its id`);
});

test("Turned off, the sidebar's Carry on is not mounted, so it reads nothing and its menu rows count none", () => {
  const carry = app("CarryOn.tsx");
  const outer = span(carry, "export function CarryOn(", "\n}\n");
  assert.match(outer, /const on = useEngine\(\(s\) => carryOnOn\(s\.settings\)\);\s*return on \? <CarryOnPanel \{\.\.\.props\} \/> : null;/);
  // Going away, it says there is nothing, so the menus' rows go with it.
  assert.match(span(carry, "function CarryOnPanel(", "\n}\n"), /onCount\(0\);\s*opener\.current = null;/);
  // sessions.recent is asked from the panel's own hook alone.
  assert.equal((carry.match(/rpc\("sessions\.recent"/g) ?? []).length, 1);
  assert.doesNotMatch(app("Sidebar.tsx"), /rpc\("sessions\.recent"/, "the sidebar still reads the tools' sessions itself");
});

test("Settings has one switch for the import offer on Home, on by default and kept by the engine, in Appearance", () => {
  const settings = app("settings/Appearance.tsx");
  assert.match(settings, /<SettingSwitch title="Import offer on Home" note="[^"]+" words="carry on [^"]*" keys="carryOn" read=\{carryOnOn\} \/>/);
  assert.equal(settings.match(/carryOn\b/g)?.length, 1);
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

// The longest names ("Computers and devices", "Agents and modes") carry no tag: the approved boards' 236 holds them.
test("Settings' column of places is wide enough for the longest place, and a long name never carries a tag", () => {
  const css = app("settings.css");
  const cols = [...css.matchAll(/grid-template-columns: (\d+)px minmax\(0, 1fr\);/g)].map((m) => Number(m[1]));
  assert.equal(cols[0], 236, `the column is ${cols[0]}px, and the longest place is cut short`);
  // Only a small window has a narrower one.
  assert.match(css, /@media \(max-width: 860px\) \{\s*\.lc-st-sheet \{\s*grid-template-columns: 200px/);
  for (const m of app("settings/places.ts").matchAll(/label: "([^"]+)",\s*group: "[^"]*",\s*tag: /g)) assert.ok(m[1].length <= 12, `${m[1]} and its tag don't fit the column`);
});
