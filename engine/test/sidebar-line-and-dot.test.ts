/*
  The sidebar in line and dot (2026-11-27): what the person asked for by name, read from the source. Search in the lights'
  row and New as a row under it (since 2026-12-03), the name at the foot, a session's rich second line, the open row as a
  raised card, Settled in the Sessions menu, and the traffic lights on the top rows' one centre line.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
/** Every block whose selector list is exactly `selector`, joined. */
const block = (css: string, selector: string) => {
  const re = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "g");
  const found = [...css.matchAll(re)].map((m) => m[2]);
  assert.ok(found.length > 0, `no ${selector} block`);
  return found.join("\n");
};
const side = read("Sidebar.tsx");
const css = read("app.css");

test("Search is an icon beside Hide by the lights, Back and Forward at the list's end, and the place's own new thing is under them, a row in Sessions and the title's + elsewhere", () => {
  // One row of four since 2026-12-03, no Search field. Since the rail (2026-12-22) the same row stands in the page's top row while the list is hidden.
  const head = side.slice(side.indexOf('<div className="lc-wb"'), side.indexOf("</div>", side.indexOf('<div className="lc-wb"')));
  const at = (s: string) => head.indexOf(s);
  assert.ok(at('"Hide the sidebar"') > 0 && at('"Hide the sidebar"') < at('aria-label="Search"') && at('aria-label="Search"') < at('<span className="lc-wb-gap" data-drag />') && at('<span className="lc-wb-gap" data-drag />') < at('aria-label="Back"') && at('aria-label="Back"') < at('aria-label="Forward"'));
  assert.match(head, /aria-label="Search" title=\{`Search sessions, messages, files and commands [^\n]*onClick=\{p\.onSearch\}>\s*<N\.search size=\{16\} \/>/, "Search doesn't open the palette");
  assert.match(side, /const make: Make = \{ on: p\.newOn === at, onClick: \(\) => p\.onNewThing\(at\) \};/);
  assert.match(side, /<button type="button" className="lc-new l-focus" data-hint="new" aria-current=\{make\.on \? "page" : undefined\} title=\{newTip\("code"\)\} onClick=\{make\.onClick\}>/);
  assert.equal(/\.lc-sb-field\b|\.lc-sb-fs\b|\.lc-sb-fnew\b|\.lc-sb-tops\b|\.lc-sb-head\b/.test(css), false, "the old top rows' parts are still in the stylesheet");
});

// The foot went with the rail (2026-12-22): the three faces, Inbox, plan usage and Settings are icons of the rail (rail.test.ts).

test("A session's second line is grey while it works and wears a colour only for what it wants of you or what went wrong, and a landed one its purple on the sign", () => {
  // The live blue and the green and purple words left the line with the rail (2026-12-22): the sign at the row's end has the state's colour.
  const tones = [...css.matchAll(/\.lc-sb-ln-w\[data-tone="([a-z]+)"\] \{\s*color: ([^;]+);/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(tones, [["warn", "var(--l-warn-text)"], ["danger", "var(--l-danger-text)"]]);
  assert.match(css, /\.lc-sign\[data-s="merged"\] \{\s*color: var\(--lc-merged\);/, "what landed isn't purple");
  assert.match(css, /\.lc-sign\[data-s="problem"\] \{\s*color: var\(--l-danger-text\);/);
});

test("The open session's row is a flat tint of the ink in both looks, with no ring or lift that reads as glass", () => {
  const open = block(css, ".lc-sb-ln[data-current]");
  assert.match(open, /background: var\(--lc-plate\);/);
  assert.doesNotMatch(open, /box-shadow|border/);
  assert.doesNotMatch(css, /\[data-theme="dark"\] \.lc-sb-ln/, "the dark look still paints the open row its own colour");
});

test("Settled is in View's Filter alone, with no row at the list's foot; the Library's name in the rail says how many things are new", () => {
  // Since 2026-12-03 Code's foot has no Settled row.
  assert.doesNotMatch(side, /lc-sb-fset/, "Settled still has a row at the foot");
  assert.match(side, /\{ id: "settled", title: "Settled", count: putAwayAll\.settled \}/);
  assert.match(read("Rail.tsx"), /name: libraryNew \? `Library, \$\{newWords\(libraryNew\)\}` : "Library"/);
});

// The shared section header is gone: every place's folders are Code's own label (SideCards.tsx FolderLabel, sidebar-rows.test.ts).

test("The traffic lights, the sidebar's top row and the sheet's top row share one centre line, 31 from the window's top", () => {
  const main = readFileSync(new URL("../../desktop/src/main.ts", import.meta.url), "utf8");
  const lights = main.match(/const LIGHTS = \{ x: (\d+), y: (\d+) \};/);
  assert.ok(lights, "no LIGHTS");
  // The buttons are 14 high: their centre is y + 7.
  const centre = Number(lights[2]) + 7;
  const gap = Number(css.match(/\.lc-app \{\s*--lc-gap: (\d+)px;/)?.[1]);
  const head = Number(css.match(/--lc-head: (\d+)px;/)?.[1]);
  assert.equal(centre, gap + head / 2, "the lights aren't on the sheet's top row's centre");
  assert.match(main, /if \(!isMac\) return \{ x: 0, y: LIGHTS\.y \+ 7 \};/, "a window with no lights doesn't report the same line");
  // The window's four buttons (28 high) sit on that line too, the list shown or hidden (the rail, 2026-12-22).
  assert.match(read("rail.css"), /\.lc-wb \{[^}]*top: calc\(var\(--lc-top-at\) \+ var\(--lc-top-row\) \/ 2 - 14px\);/);
});

test("With Carry on switched off in Settings the sidebar names it nowhere: the title's ··· has no Carry on", () => {
  assert.match(side, /import \{[^}]*\bcarryOnOn\b[^}]*\} from "@contracts";/);
  assert.match(side, /const carryOn = useEngine\(\(s\) => carryOnOn\(s\.settings\)\);/, "the sidebar doesn't read the switch");
  // The menu draws its row only while it is on: a count left from before the switch went off must not bring it back.
  const from = side.indexOf('<TitleMenu label="Sessions: add, import and carry on"');
  const menu = side.slice(from, side.indexOf("</TitleMenu>", from));
  assert.match(menu, /\{carryOn && \(\s*<Row\s+title="Carry on"/, "the list's menu still offers Carry on while it is off");
  assert.doesNotMatch(side, /"More: /, "More is still in the sidebar");
  assert.equal((side.match(/title="Carry on"/g) ?? []).length, 1, "Carry on is named somewhere else in the sidebar");
});

// Each list's own new thing is the card on top of it, and ⌘N goes by the open list (the rail, 2026-12-22): rail.test.ts.

test("A session's row shows no count of lines left not committed: its second line says how many files, and Changes says the lines", () => {
  // The owner, 2026-11-28, with a column of rows reading "+1231 −0", "+1035 −1", "+51 −0": "remove changes code".
  assert.doesNotMatch(side, /linesLine|openLines\(/, "the sidebar still reads each session's lines");
  assert.doesNotMatch(side, /lines=\{/, "a row is still handed its lines");
  assert.equal(css.includes(".lc-sl-lines"), false, "the count's styles are still in the stylesheet");
});

test("A put-away place's title goes back to the folders, and grouping by status is a choice of its own, never a view", () => {
  // By status is how the first view groups (lc:sb-group), so "status" is not a view and one stored from the old list reads as the folders.
  assert.match(side, /useStored<View>\("lc:sb-list", "folder", \["folder", "snoozed", "settled", "archive"\]\)/);
  // Add-ons was a view too, until your apps became icons of the rail (2026-12-22): kept from before, it is no longer allowed and reads as the folders.
  assert.match(side, /const backToFolders = \(\) => \(\(focusNext\.current = "\.lc-lt-view"\), setView\("folder"\)\);/);
  assert.match(side, /back: "Back to sessions", onBack: backToFolders \}/);
  assert.match(read("TabTitle.tsx"), /aria-label=\{away\.back\} title=\{away\.back\} onClick=\{away\.onBack\}>\s*<I\.chevL size=\{18\} \/>/);
  // "‹ Settled 12", "‹ Snoozed 2", "‹ Archive".
  assert.match(side, /away \? \{ name: PUT_AWAY\[away\], count: away === "archive" \? undefined : putAwayAll\[away\],/);
});

test("A project's tile letters follow one rule wherever they are drawn: two words give their first letters, one word its first two, in any script", async () => {
  const { tileLetters } = await import("../../ui/src/app/letters.ts");
  assert.equal(tileLetters("Liner Code"), "LC");
  assert.equal(tileLetters("foreshore"), "FO");
  assert.equal(tileLetters("liner-code"), "LC");
  assert.equal(tileLetters("linercode.dev"), "LD");
  assert.equal(tileLetters("linerCode"), "LC");
  assert.equal(tileLetters("Überall"), "ÜB");
  assert.equal(tileLetters("東京 アプリ"), "東ア");
  assert.equal(tileLetters("😀app"), "😀A");
  assert.equal(tileLetters(""), "?");
  assert.equal(tileLetters(" - "), "?");
  // Home's chip, the session's top row and the sidebar's card all take it, and none keeps a rule of its own.
  for (const file of ["ProjectMark.tsx", "SideCards.tsx"]) {
    const src = read(file);
    assert.match(src, /import \{ tileLetters \} from "\.\/letters";/, `${file} doesn't use the shared letters`);
    assert.doesNotMatch(src, /function (tileOf|badgeLetters)\(|const tileLetters = /, `${file} keeps letters of its own`);
  }
});

// The menu of the three faces went with the rail (2026-12-22).

test("The empty list is a row drawn as it would be, what is missing and one sentence, with no button and never New session's own icon", () => {
  const none = side.slice(side.indexOf("const none = ("), side.indexOf(";\n", side.indexOf("const none = (")));
  assert.match(none, /<EmptyList mark=\{mark\} title=\{what\} line=\{how\} \/>/);
  assert.doesNotMatch(none, /<button|data-kind="ink"/, "the empty list draws a button of its own");
  // No button of its own there: New session stands right over it (the rail, 2026-12-22).
  assert.match(side, /none\(undefined, "No sessions yet", "A session you start shows up here\."\);/);
  assert.doesNotMatch(side, /none\(<I\.[a-z]+ size=\{20\}/, "an empty list's icon is still the big one");
  assert.doesNotMatch(side, /none\(<I\.(?:compose|newSession|plus)/, "New session's icon is drawn twice, one under the other");
  // With no mark of its own the row wears a session's grey dot.
  assert.match(read("system.tsx"), /<span className="lc-ghost-m">\{mark \?\? <i \/>\}<\/span>/);
});

// The app's name left the window with the sidebar's foot (the rail, 2026-12-22).

test("A design row's three dots stand in the model mark's place on the facts' line, clear of the state mark that ends the name's line", () => {
  const drawer = readFileSync(new URL("../../ui/src/app/design/drawer.css", import.meta.url), "utf8");
  const more = block(drawer, ".ld-dr-more");
  const end = block(drawer, ".ld-dr-end");
  assert.match(end, /right: 12px;/);
  assert.match(end, /bottom: 9px;/);
  // The mark is 14 square and the button 24: 5 further out on each side puts one's middle on the other's.
  assert.match(more, /right: 7px;/);
  assert.match(more, /bottom: 4px;/);
  assert.equal(/top: 50%/.test(more), false, "the three dots are in the row's middle again, under the name's state mark");
});
