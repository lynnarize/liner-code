/*
  The Add-ons page, a magazine since 2026-12-06 and in the Library's look since 2026-12-15: the newest three add-ons on
  plates and the rest as rows, ideas an agent can make in Workshop, and an add-on's story in the page's place. It must stay
  as light as the list it replaced: no picture, no download, no request, nothing running to draw a plate's window.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PANEL_ICONS } from "../../contracts/src/index.ts";
import { ADDON_IDEAS, IDEA_SHELVES, tryMaking } from "../../ui/src/app/addon-ideas.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const code = (file: string) => src(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

test("Every idea an agent can make has a mark the app draws, sits on a shelf of three, and has a name of its own", () => {
  const ids = new Set(ADDON_IDEAS.map((x) => x.id));
  assert.equal(ids.size, ADDON_IDEAS.length, "two ideas share an id");
  for (const x of ADDON_IDEAS) assert.ok((PANEL_ICONS as readonly string[]).includes(x.icon), `${x.name} has a mark the app can't draw`);
  for (const s of IDEA_SHELVES) assert.equal(ADDON_IDEAS.filter((x) => x.shelf === s.id).length, 3, `${s.label} doesn't hold three ideas, so its row of cards is ragged`);
});

test("Each idea's ask tells the agent where it shows, that it needs no other internet, and to check before asking to add it", () => {
  for (const x of ADDON_IDEAS) {
    // The card says Panel or Page; the ask must ask for the same place, or the agent makes something the card didn't promise.
    if (x.place === "dock") {
      assert.match(x.shows, /^Panel · /, `${x.name}'s card doesn't say it's a panel`);
      assert.match(x.ask, /panel beside my sessions/, `${x.name}'s ask doesn't ask for a panel`);
    } else {
      assert.match(x.shows, /^Page · /, `${x.name}'s card doesn't say it's a page`);
      assert.match(x.ask, /its own page in the sidebar/, `${x.name}'s ask doesn't ask for a page`);
    }
    assert.match(x.ask, /no (other )?internet/i, `${x.name}'s ask lets the agent reach the internet`);
    assert.match(x.ask, /Check that it works, then ask me to add it\.$/, `${x.name}'s ask doesn't end on the check`);
  }
});

test("The Add-ons page fetches nothing and draws no picture: a plate's window is CSS, and nothing on the page moves", () => {
  for (const file of ["AddonsPage.tsx", "addon-ideas.ts"]) {
    const c = code(file);
    assert.doesNotMatch(c, /<img|<iframe|https?:\/\/|\bfetch\(|new Image\(/, `${file} loads something to draw the page`);
  }
  const css = code("addons-page.css");
  assert.doesNotMatch(css, /url\(|@import|@font-face/, "the page's sheet loads a picture or a font");
  assert.doesNotMatch(css, /@keyframes|animation:/, "something on the page animates, which a static cover never needs");
  assert.doesNotMatch(css, /backdrop-filter/, "a cover blurs what's behind it, which costs every frame");
  // The dots went with the Library's look (2026-12-15): no pattern on any plate.
  assert.doesNotMatch(css, /radial-gradient|repeating-/, "a plate still draws a dot pattern");
});

test("Every icon an add-on can have has a colour for its mark and lit place, the plug included", () => {
  const page = src("AddonsPage.tsx");
  const tint = page.slice(page.indexOf("const TINT:"), page.indexOf("};", page.indexOf("const TINT:")));
  for (const icon of [...PANEL_ICONS, "plug"]) assert.match(tint, new RegExp(`\\n  ${icon}: \\["oklch`), `${icon} has no colour, so its mark would be blank`);
});

test("Pressing an idea starts a Workshop session with its own ask, and nothing is added until its card's yes", () => {
  const page = code("AddonsPage.tsx");
  const plate = page.slice(page.indexOf("function IdeaPlate("), page.indexOf("function Story("));
  assert.match(plate, /open=\{\(\) => void startCreator\(\{ title: x\.name, text: x\.ask \}\)\}/);
  assert.match(plate, /label=\{`Make \$\{x\.name\} with an agent`\}/);
  // An idea is only words: it never reaches the engine's add calls itself.
  assert.doesNotMatch(plate, /addons\.(adopt|source|update)/);
});

test("The newest three add-ons stand on plates and the rest are rows, newest first", () => {
  const page = code("AddonsPage.tsx");
  assert.match(page, /const shown = addons\.filter\(\(a\) => !a\.removed\)\.sort\(\(x, y\) => whenOf\(y\) - whenOf\(x\)\);/);
  assert.match(page, /mine\.slice\(0, PLATES\)\.map\(\(a\) => \(\s*<AddonPlate /);
  assert.match(page, /<ShelfRows [^\n]*items=\{mine\.slice\(PLATES\)\}/);
  // The date of the version in use, or when it was added when no date is kept.
  assert.match(page, /const whenOf = \(a: AddonInfo\) => a\.dates\?\.\[a\.version\] \?\? a\.by\.at;/);
});

test("A plate and a row open the add-on's story by one named press, and their switch (or Retry) sits outside it", () => {
  const page = code("AddonsPage.tsx");
  for (const part of ["function AddonPlate(", "function AddonRow("]) {
    const body = page.slice(page.indexOf(part), page.indexOf("\n}\n", page.indexOf(part)));
    assert.match(body, /act=\{<Act \{\.\.\.p\} \/>\} open=\{onOpen\} label=\{`Details for \$\{a\.name\}`\}/, `${part} lost its press or its switch`);
    // Off is said by the dimmed plate and the switch; a stopped one says so in the danger tone.
    assert.match(body, /dim=\{!a\.enabled\}/);
    assert.match(body, /word=\{wordOf\(failed\)\}/);
  }
  assert.match(page, /<span className="lc-shelf-word" data-tone="danger">Ran into a problem<\/span>/);
});

test("The search shows past three add-ons, and with none added the page is one line and the ideas", () => {
  const page = code("AddonsPage.tsx");
  assert.match(page, /const searching = shown\.length > 3;/);
  assert.match(page, /search=\{searching \? \{/);
  assert.match(page, /<p className="lc-ao-lede">Say what you'd like and an agent makes it\. Nothing goes in without your yes\.<\/p>/);
  // The old cover story, its shelf heading and the Other ways in section went: the Add one menu holds the ways in.
  assert.doesNotMatch(page, /CoverStory|FirstCover|On your shelf|Other ways in|lc-ao-hero/);
  assert.match(page, /const tries = tryMaking\(shown\.map\(\(a\) => a\.name\)\);/, "Try making isn't chosen from the add-ons shown, so removed ones would count as had");
  assert.match(page, /tries\.length > 0 && <IdeaShelf title="Try making" ideas=\{tries\} \/>/);
});

test("Try making offers three ideas from different shelves, none named as an add-on you have, in any case or spacing", () => {
  const names = (xs: { name: string }[]) => xs.map((x) => x.name);
  assert.deepEqual(names(tryMaking([])), IDEA_SHELVES.map((s) => ADDON_IDEAS.find((x) => x.shelf === s.id)!.name));
  const got = tryMaking(["  todo BOARD ", "How the day went", "Something else"]);
  assert.equal(got.length, 3);
  assert.ok(!names(got).includes("TODO board") && !names(got).includes("How the day went"), "it offers an idea already made");
  assert.deepEqual(new Set(got.map((x) => x.shelf)).size, 3, "the three don't spread over the shelves");
});

test("Try making takes more from one shelf when the others are used up, then fewer, then none", () => {
  const all = ADDON_IDEAS.map((x) => x.name);
  const onlyDay = all.filter((n) => !ADDON_IDEAS.some((x) => x.name === n && x.shelf === "day"));
  assert.deepEqual(tryMaking(onlyDay).map((x) => x.shelf), ["day", "day", "day"]);
  assert.equal(tryMaking(all.slice(1)).length, 1);
  assert.deepEqual(tryMaking(all), []);
});
