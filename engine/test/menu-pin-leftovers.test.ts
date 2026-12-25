/*
  Small faults left after the right panel and picker passes of 2026-11-25: a menu on the design canvas whose rows were not
  menu items, a side-menu row that called itself one outside any menu, the pinned column's end held under the message box,
  two picker controls the density pass missed, and words that still called the pinned Session card a popup. The UI has no
  DOM runner here, so the wiring is read from the source as written (precedent: stale-ui-state.test.ts). Run with
  `node --test engine/test/menu-pin-leftovers.test.ts`.
*/
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../ui/src/app/", import.meta.url);
const app = (file: string) => readFileSync(new URL(file, root), "utf8");
/** One region of a file, from its marker to the next marker. */
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};
/** The declarations of every rule whose selector list is exactly `sel`, in `css` (a container query's own rules included). */
const rules = (css: string, sel: string) => {
  const out: string[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (let m = re.exec(css); m; m = re.exec(css)) if (m[1].replace(/\/\*[\s\S]*?\*\//g, "").trim() === sel) out.push(m[2]);
  return out;
};
const value = (decls: string, prop: string) => new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+);`).exec(decls)?.[1].trim();

test("The findings at one spot on the design canvas are a menu whose rows are its items, walked by the arrow keys", () => {
  const ui = app("ui.tsx");
  const list = span(ui, "export function MenuList(", "\n}\n");
  assert.match(list, /role="menu"/, "the shared menu list isn't a menu");
  assert.match(list, /<InMenu\.Provider value>/, "the shared menu list doesn't make its rows menu items");
  assert.match(list, /movesRows\(e\.key, inText\(e\.target as HTMLElement\)\)/, "the shared menu list doesn't take the menu's keys");
  assert.match(list, /querySelectorAll<HTMLElement>\("\[role\^='menuitem'\]:not\(:disabled\)"\)/, "the shared menu list doesn't walk its items");
  const checks = app("design/ChecksTab.tsx");
  assert.doesNotMatch(checks, /role="menu"/, "the Checks tab still draws a menu of its own whose rows are plain buttons");
  assert.match(checks, /className="ld-ck-spot-list">\s*<MenuList label="The findings here">[\s\S]*?<Row key=\{x\.f\.key\}/, "the findings at a spot aren't the shared menu list");
});

test("A row that opens a menu to its side is a menu item only inside a menu, as every other row is", () => {
  const sub = span(app("ui.tsx"), "export function SubMenu(", "export function ConfirmRow(");
  assert.match(sub, /const inMenu = useContext\(InMenu\);/, "the side-menu row doesn't ask whether it is in a menu");
  assert.match(sub, /role=\{inMenu \? "menuitem" : undefined\}/, "the side-menu row isn't a menu item by being in a menu");
  assert.doesNotMatch(sub.slice(0, sub.indexOf("createPortal(")), /role="menuitem"/, "the side-menu row calls itself a menu item in the pinned Session card, which is no menu");
});

test("The details card's column keeps the message box clear at its end at every width, and the card scrolls inside it", () => {
  const css = app("app.css");
  // Board 4 topic 2: the column keeps the message box's height clear at every width, since under 456 the card still floats
  // over the chat (the chat steps left of it otherwise, 2026-12-05); there is no narrow rule of its own.
  assert.ok(!css.includes("@container lc-thread (max-width: 639.98px)"), "the card still behaves one way in a narrow thread and another in a wide one");
  const pinRule = rules(css, ".lc-pin")[0] ?? "";
  // 6px under the top row and 10px from the sheet's edge, as board Details floats it, and the message box's height clear at its end.
  assert.equal(value(pinRule, "padding"), "6px 10px calc(var(--lc-dock-h, 132px) + 12px)");
  assert.equal(value(pinRule, "top"), "var(--lc-head)", "the column doesn't start under the top row");
  assert.equal(value(pinRule, "bottom"), "0", "the column isn't bounded by the thread");
  // That padding only keeps the card clear if the card is bounded by the column and scrolls inside it: a card that grows
  // past it puts its lowest rows (Commit, Changes, Context) under the message box or off the sheet for good.
  const card = rules(css, ".lc-dcard")[0] ?? "";
  assert.equal(value(card, "overflow"), "hidden auto", "the card doesn't scroll past the room it has");
  assert.equal(value(card, "min-height"), "0", "the card can't shrink to the room it has, so it never scrolls");
  assert.equal(value(card, "flex"), "0 1 auto", "the card keeps its full height in the column, so it never scrolls");
  assert.equal(value(card, "overscroll-behavior"), "contain");
});

test("The model card's icons are the menus' 16px in the icon column, its star 14 in a 24px button, and its small controls have the row's corner", () => {
  const models = app("Models.tsx");
  assert.match(models, /className="lc-pk-star l-focus"[^\n]*>\s*\{starred \? <I\.starOn size=\{14\} \/> : <I\.star size=\{14\} \/>\}/);
  assert.match(models, /icon=\{<I\.layers size=\{16\} \/>\} title="Runs from"/);
  const css = app("models.css");
  assert.equal(value(rules(css, ".lc-pk-chip")[0] ?? "", "border-radius"), "var(--lc-r-row)");
  assert.equal(value(rules(css, ".lc-pk-star")[0] ?? "", "border-radius"), "var(--lc-r-row)", "the star's button keeps another corner than the card's rows");
});

test("The Session key and ⌘K say they show the session's details, and nothing in the app calls it a popup", () => {
  assert.match(app("keymap.ts"), /session: "Show or hide session details"/, "the keyboard settings don't name the details card the key shows");
  const palette = app("App.tsx");
  assert.match(palette, /\{ id: "surface-session", label: "Show session details",[^\n]*onSelect: \(\) => openSession\(here\.id, "session"\) \}/, "⌘K doesn't name the details card it shows");
  const files: string[] = [];
  const walk = (dir: URL, at: string) => {
    for (const name of readdirSync(dir)) {
      const url = new URL(name, dir);
      if (statSync(url).isDirectory()) walk(new URL(`${name}/`, dir), `${at}${name}/`);
      else if (/\.(tsx?|css)$/.test(name)) files.push(`${at}${name}`);
    }
  };
  walk(root, "");
  const stale = files.filter((f) => /Session popup/.test(app(f)));
  assert.deepEqual(stale, [], "these still call the pinned Session card a popup");
});
