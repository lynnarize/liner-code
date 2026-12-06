/*
  The Add-ons page as a magazine (2026-12-06): the newest add-on as the cover story, a shelf of cards,
  ideas an agent can make in Workshop, and an add-on's story in the page's place. It must stay as light
  as the list it replaced: no picture, no download, no request, nothing running to draw a cover.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PANEL_ICONS } from "../../contracts/src/index.ts";
import { ADDON_IDEAS, IDEA_SHELVES } from "../../ui/src/app/addon-ideas.ts";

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

test("The Add-ons page fetches nothing and draws no picture: a cover is CSS, and nothing on the page moves", () => {
  for (const file of ["AddonsPage.tsx", "addon-ideas.ts"]) {
    const c = code(file);
    assert.doesNotMatch(c, /<img|<iframe|https?:\/\/|\bfetch\(|new Image\(/, `${file} loads something to draw the page`);
  }
  const css = code("addons-page.css");
  assert.doesNotMatch(css, /url\(|@import|@font-face/, "the page's sheet loads a picture or a font");
  assert.doesNotMatch(css, /@keyframes|animation:/, "something on the page animates, which a static cover never needs");
  assert.doesNotMatch(css, /backdrop-filter/, "a cover blurs what's behind it, which costs every frame");
});

test("Every icon an add-on can have has a colour for its tile and cover, the plug included", () => {
  const page = src("AddonsPage.tsx");
  const tint = page.slice(page.indexOf("const TINT:"), page.indexOf("};", page.indexOf("const TINT:")));
  for (const icon of [...PANEL_ICONS, "plug"]) assert.match(tint, new RegExp(`\\n  ${icon}: \\["oklch`), `${icon} has no colour, so its cover would be blank`);
});

test("Make it starts a Workshop session with the idea's own ask, and nothing is added until its card's yes", () => {
  const page = code("AddonsPage.tsx");
  const card = page.slice(page.indexOf("function IdeaCard("), page.indexOf("function Story("));
  assert.match(card, /onClick=\{\(\) => void startCreator\(\{ title: x\.name, text: x\.ask \}\)\}/);
  // An idea is only words: it never reaches the engine's add calls itself.
  assert.doesNotMatch(card, /addons\.(adopt|source|update)/);
});

test("The shelf puts the newest add-on first, and that one is the cover story", () => {
  const page = code("AddonsPage.tsx");
  assert.match(page, /const shown = addons\.filter\(\(a\) => !a\.removed\)\.sort\(\(x, y\) => whenOf\(y\) - whenOf\(x\)\);/);
  assert.match(page, /const cover = shown\[0\];/);
  // The date of the version in use, or when it was added when no date is kept.
  assert.match(page, /const whenOf = \(a: AddonInfo\) => a\.dates\?\.\[a\.version\] \?\? a\.by\.at;/);
});

test("A card's cover and its name open the same story, and the keyboard stops on the name alone", () => {
  const page = code("AddonsPage.tsx");
  const card = page.slice(page.indexOf("function ShelfCard("), page.indexOf("function IdeaCard("));
  assert.match(card, /className="lc-ao-card-cover" tabIndex=\{-1\} aria-hidden onClick=\{onOpen\}/);
  assert.match(card, /className="lc-ao-card-t l-focus" aria-label=\{`Details for \$\{a\.name\}`\} onClick=\{onOpen\}/);
});
