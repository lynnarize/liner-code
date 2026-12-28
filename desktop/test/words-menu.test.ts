/*
  The right-click on words and on a field (words-menu.ts): the app's own page draws that menu, and the shell keeps what a page must not
  have. First by itself, then in real Electron with the real preload, where a hidden window is right-clicked: it is Chromium that says
  which frame was pressed and what is picked out, so only it can show that a page inside the app's page is never asked.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { before, test } from "node:test";
import { askFor, WordsMenu, type Clicked, type Words, type WordsAsk } from "../src/words-menu.ts";

const own = {};
const click = (p: Partial<Clicked> = {}): Clicked => ({ x: 10, y: 20, frame: own, linkURL: "", isEditable: false, selectionText: "", misspelledWord: "", dictionarySuggestions: [], editFlags: { canCut: false, canCopy: false, canPaste: false }, ...p });
const field = (p: Partial<Clicked> = {}) => click({ isEditable: true, editFlags: { canCut: true, canCopy: true, canPaste: true }, ...p });
const o = { id: 1, isMac: true, inspect: false, zoom: 1 };

/** A window's page that only writes down what is done to it. */
function page() {
  const did: string[] = [];
  const told: WordsAsk[] = [];
  const act = (name: string) => (word?: unknown) => void did.push(word === undefined ? name : `${name} ${String(word)}`);
  const wc: Words = {
    mainFrame: own,
    getZoomFactor: () => 1,
    send: (channel, ask) => (assert.equal(channel, "liner:words"), void told.push(ask as WordsAsk)),
    cut: act("cut"),
    copy: act("copy"),
    paste: act("paste"),
    selectAll: act("selectAll"),
    replaceMisspelling: act("spell"),
    showDefinitionForSelection: act("lookUp"),
    inspectElement: () => void did.push("inspect"),
    session: { addWordToSpellCheckerDictionary: (w) => (did.push(`learn ${w}`), true) },
  };
  const menu = new WordsMenu<Words>({ isMac: true, inspect: false, copyText: (t) => void did.push(`clipboard ${t}`) });
  return { wc, menu, did, told };
}

test("A right-click on nothing asks for no menu, and one on words or in a field says only what can be done with them", () => {
  assert.equal(askFor(click(), o), null);
  assert.equal(askFor(click({ selectionText: "  \n" }), o), null, "a stray space picked out is no word");
  const words = askFor(click({ selectionText: "tide" }), o)!;
  assert.deepEqual([words.field, words.copy, words.cut, words.paste, words.lookUp], [false, true, false, false, true]);
  const typed = askFor(field({ misspelledWord: "tdie", dictionarySuggestions: ["tide", "tied", "die", "tie", "ties", "tidy"] }), o)!;
  assert.deepEqual([typed.field, typed.cut, typed.paste, typed.learn], [true, true, true, true]);
  assert.deepEqual(typed.spell, ["tide", "tied", "die", "tie", "ties"], "five spellings at most");
  assert.equal(askFor(click({ selectionText: "tide" }), { ...o, isMac: false })!.lookUp, false, "only a Mac can look a word up");
  // The page is in its own pixels: at 200% a press at 100 is its 50.
  assert.deepEqual((({ x, y }) => [x, y])(askFor(click({ x: 100, y: 60, selectionText: "tide" }), { ...o, zoom: 2 })!), [50, 30]);
});

test("Copy the link is offered for an address on the web or a mail address, never for the app's own on this computer", () => {
  const link = (linkURL: string) => askFor(click({ linkURL, selectionText: "x" }), o)!.link;
  for (const url of ["https://linercode.dev/docs", "http://example.com", "mailto:a@example.com", "https://localhost.example.com"]) assert.equal(link(url), true, url);
  for (const url of ["http://127.0.0.1:7317/?token=secret", "http://localhost:5179/", "http://[::1]:7317/x", "file:///Users/me/.ssh/id", "javascript:alert(1)", ""]) assert.equal(link(url), false, url);
});

test("The shell acts once for each right-click, by the number of the menu it told of, and only on what that menu had", () => {
  const { wc, menu, did, told } = page();
  menu.draws(wc, true);
  assert.equal(menu.clicked(wc, click({ selectionText: "tide" })), true);
  menu.pick(wc, told[0].id, "paste");
  assert.deepEqual(did, [], "it pastes where only Copy was offered");
  assert.equal(menu.clicked(wc, click({ selectionText: "tide" })), true);
  menu.pick(wc, told[0].id, "copy");
  assert.deepEqual(did, [], "a menu that is gone still acts");
  menu.pick(wc, told[1].id, "copy");
  menu.pick(wc, told[1].id, "copy");
  assert.deepEqual(did, ["copy"], "one right-click copies more than once");
  // A page that asks without any right-click gets nothing, the clipboard least of all.
  menu.pick(wc, 99, "paste");
  assert.deepEqual(did, ["copy"]);
});

test("A spelling is picked by its place in the list the shell gave, so a page can't hand in a word of its own", () => {
  const { wc, menu, did, told } = page();
  menu.draws(wc, true);
  const ask = () => (menu.clicked(wc, field({ misspelledWord: "tdie", dictionarySuggestions: ["tide", "tied"] })), told.at(-1)!.id);
  menu.pick(wc, ask(), "spell", 1);
  menu.pick(wc, ask(), "spell", 7);
  menu.pick(wc, ask(), "learn");
  assert.deepEqual(did, ["spell tied", "learn tdie"]);
});

test("A page inside the app's page, and the app's page before it can draw or once it is left, get the system's menu", () => {
  const { wc, menu, told } = page();
  const press = (frame: unknown = own) => menu.clicked(wc, click({ frame, selectionText: "tide" }));
  assert.equal(press(), false, "asked before the page can draw");
  menu.draws(wc, true);
  assert.equal(press({}), false, "a frame of another page is told as the app's page is");
  assert.equal(press(null), false, "a frame that is gone is taken for the app's page");
  assert.equal(press(), true);
  menu.draws(wc, false);
  assert.equal(press(), false, "asked after another page took its place");
  assert.equal(told.length, 1);
});

// main.ts starts Electron, so it can't be imported here: how it joins the two is read as written.
test("The window hands its right-click to the page first, and forgets the page's menu as another page loads", () => {
  const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  assert.match(main, /wc\.on\("did-start-navigation", \(e\) => e\.isMainFrame && !e\.isSameDocument && words\.draws\(wc, false\)\);/);
  assert.match(main, /wc\.on\("context-menu", \(_e, p\) => \{\s*if \(words\.clicked\(wc, p\)\) return;/);
});

/* ---------- In real Electron ---------- */

const here = import.meta.dirname;
const require = createRequire(import.meta.url);
const electron = (() => {
  try {
    return require("electron") as string;
  } catch {
    return "";
  }
})();
const noDisplay = process.platform === "linux" && !process.env.DISPLAY;
const skip = !electron || !existsSync(electron) ? "Electron isn't installed" : noDisplay ? "no display for Electron" : false;
type Case = { name: string; mine: boolean | null; ask: WordsAsk | null; value?: string; picked?: string; error?: string };
const cases = new Map<string, Case>();

before(
  () => {
    if (skip) return;
    const out = mkdtempSync(join(tmpdir(), "lc-words-menu-"));
    const esbuild = require("esbuild") as typeof import("esbuild");
    const build = (from: string, to: string) => (esbuild.buildSync({ entryPoints: [join(here, "../src", from)], bundle: true, format: "cjs", platform: "node", external: ["electron"], outfile: join(out, to), logLevel: "error" }), join(out, to));
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const r = spawnSync(electron, [join(here, "words-menu.app.cjs")], { encoding: "utf8", timeout: 60_000, env: { ...env, WORDS_BUNDLE: build("words-menu.ts", "words.cjs"), PRELOAD: build("preload.ts", "preload.cjs"), PROFILE: join(out, "profile") } });
    const lines = r.stdout.split("\n");
    for (const l of lines) if (l.startsWith("CASE ")) ((c: Case) => cases.set(c.name, c))(JSON.parse(l.slice(5)));
    assert.equal(r.status, 0, lines.find((l) => l.startsWith("FAILED")) ?? r.stderr.slice(-2000));
  },
  { timeout: 70_000 },
);
const of = (name: string) => {
  const c = cases.get(name);
  assert.ok(c && !c.error, `${name}: ${c?.error ?? "no result"}`);
  return c;
};

test("In the app, a right-click on words picked out tells the page to offer Copy", { skip }, () => {
  const c = of("words");
  assert.equal(c.mine, true);
  assert.deepEqual([c.ask?.field, c.ask?.copy, c.ask?.paste], [false, true, false]);
});

test("In the app, a right-click in the message box offers what a field can do, and Select all picks out all of it", { skip }, () => {
  const c = of("field");
  assert.deepEqual([c.mine, c.ask?.field], [true, true]);
  assert.equal(c.picked, c.value, "the pick didn't reach the field");
});

test("In the app, a right-click in a page inside its page keeps the system's menu, and the app's page is told nothing", { skip }, () => {
  const c = of("a page inside");
  assert.deepEqual([c.mine, c.ask], [false, null]);
});
