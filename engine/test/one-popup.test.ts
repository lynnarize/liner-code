/*
  Every pop-up in the app is one shape (boards PopShape to PopRest, 2026-12-25): one width, set in one place, and no list that is the system's
  own. These hold that, so the next pop-up can't start a size of its own, and the parts of it that are logic: how typing finds a row, where a
  side menu stands, and what a right-click on words offers.
*/
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { typedRow } from "../../ui/src/app/menu-keys.ts";
import { PICK_W, POP_W, sideMenuTop, TOP_ROW } from "../../ui/src/app/menu-place.ts";
import { placeOf, wordsGroups, wordsPlace, type WordsAsk } from "../../ui/src/app/words-menu.ts";

const root = new URL("../../ui/src/", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), "utf8");
/** The app's own files; ui/src/liner is a copy of the library, which has parts the app doesn't use. */
const files = (end: string) => (readdirSync(root, { recursive: true }) as string[]).map((f) => f.split("\\").join("/")).filter((f) => f.endsWith(end) && !f.startsWith("liner/"));
/** The tags that open with `<Name`, whole, whatever > their handlers hold. */
function tags(src: string, name: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(new RegExp(`<${name}(?=[\\s>])`, "g"))) {
    let depth = 0;
    for (let i = m.index; i < src.length; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") depth--;
      else if (src[i] === ">" && depth === 0) {
        out.push(src.slice(m.index, i + 1));
        break;
      }
    }
  }
  return out;
}
/** A tag's own attribute, not one of an element inside a prop of it. */
const has = (tag: string, attr: string) => {
  let depth = 0;
  for (let i = 0; i < tag.length; i++) {
    if (tag[i] === "{") depth++;
    else if (tag[i] === "}") depth--;
    else if (depth === 0 && /\s/.test(tag[i]) && new RegExp(`^${attr}=`).test(tag.slice(i + 1))) return true;
  }
  return false;
};

/** Settings' pages that still hand their pop-ups the width they had. It does nothing: each goes from here as its page is next worked on, and none is added. */
const STILL_SAY = ["Archive"].map((f) => `app/settings/${f}.tsx`);

test("No pop-up has a width of its own but the model picker, New session's pickers, the speed's dial and the list of updates: a menu, a side menu and a right-click's are all POP_W, and no caller asks for another", () => {
  assert.equal(POP_W, 236);
  assert.match(read("app/app.css"), new RegExp(`--lc-pop-w: ${POP_W}px;`), "the sheets' width and the script's have come apart");
  const ui = read("app/ui.tsx");
  // The three panels, and nothing else in the file that sets how wide one is.
  const panels = tags(ui, "div").filter((t) => /lc-pop-panel/.test(t));
  assert.equal(panels.length, 3, "a fourth kind of pop-up is drawn in ui.tsx: hold its width here too");
  for (const p of panels) assert.match(p, /style=\{\{ width: (at\.w \?\? POP_W|(?:pos\?\.w \?\? )?Math\.min\(POP_W, )/, `a panel is not as wide as every other: ${p.slice(0, 160)}`);
  // The one exception, by the owner's word: whatever holds the picker is as wide as it, under its trigger and beside a menu alike.
  assert.match(read("app/app.css"), new RegExp(`--lc-pick-w: ${PICK_W}px;`), "the picker's width and the script's have come apart");
  // And the pickers over New session's box with the lists beside them, by the owner's word of 2026-12-28 ("ours it's too small"), and the speed's dial as wide (its board of that day). The list of updates is 312, as its board of 2026-12-29 has it.
  assert.match(ui, /const widthOf = \(panel: HTMLElement\) => \(panel\.querySelector\("\.lc-pk"\) \? PICK_W : panel\.querySelector\("\.lc-fm, \.lc-dial"\) \? FOLDER_W : panel\.querySelector\("\.lc-up"\) \? UPDATES_W : POP_W\);/);
  assert.equal(ui.split("Math.min(widthOf(p), vw - EDGE * 2)").length - 1, 2, "a panel that may hold the picker is placed at a menu's width");
  const asks: string[] = [];
  for (const f of files(".tsx")) for (const name of ["Pop", "ContextMenu", "SubMenu"]) for (const t of tags(read(f), name)) if (has(t, "(width|least|minWidth)") && !STILL_SAY.includes(f)) asks.push(`${f}: ${t.slice(0, 90)}`);
  assert.deepEqual(asks, [], "a pop-up asks for a width of its own: give it a better layout instead");
});

test("No sheet makes a pop-up wider or narrower, and what floats in the same shape beside the menus takes the same width", () => {
  const wrong: string[] = [];
  for (const f of files(".css")) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      // The panel itself, by its last part: what is in it, and what it is hung from, may be any size.
      const panel = m[1].split(/,(?![^(]*\))/).some((s) => /\.lc-pop-panel(?![\w-])[^\s>+~]*(::?[\w-]+)?\s*$/.test(s.trim()) && !/::(before|after)/.test(s));
      const w = /(?:^|[;\s])(?:min-)?width:\s*([^;]+);/.exec(m[2])?.[1].trim();
      if (panel && w && w !== "var(--lc-pop-w)") wrong.push(`${f}: ${m[1].trim()} is ${w}`);
    }
  }
  assert.deepEqual(wrong, []);
  const width = (file: string, selector: string) => {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    const all = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").some((s) => s.trim() === selector));
    return all.map((m) => /(?:^|[;\s])width:\s*([^;]+);/.exec(m[2])?.[1].trim()).find(Boolean);
  };
  // The list over the message box, and putting the running app on Design's canvas.
  for (const [file, sel] of [["app/app.css", ".lc-mention"], ["app/design/build.css", ".l-pop.ld-lpick-float"]] as const) assert.equal(width(file, sel), "var(--lc-pop-w)", `${sel} has a width of its own`);
  // A confirm and a notice are cards of the same width.
  assert.match(read("app/system.tsx"), /width=\{POP_W\}/, "a small confirm has a width of its own");
});

test("No list in the app is the system's own: every choice in a form or a row is a Select, whose list is the app's pop-up", () => {
  const left = files(".tsx").filter((f) => /<(select|option|optgroup|datalist)[\s>]/.test(read(f).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")));
  assert.deepEqual(left, [], "a <select> is back: use Select (Select.tsx)");
  for (const f of files(".tsx")) assert.doesNotMatch(read(f), /@liner\/components\/select/, `${f} opens the library's own list`);
  // What a system list gave for nothing: it says what it chooses and what is chosen, opens by the arrows and by typing, and takes the keyboard to the pick.
  const select = read("app/Select.tsx");
  assert.match(select, /label=\{`\$\{name\}: \$\{chosen\?\.label \?\? placeholder\}`\}/);
  assert.match(select, /if \(e\.key === "ArrowDown" \|\| e\.key === "ArrowUp"\) return void \(e\.preventDefault\(\), t\.click\(\)\);/);
  assert.match(select, /first=\{o\.value === \(start \?\? chosen\?\.value\)\}/);
  assert.match(select, /onOpenChange=\{\(o\) => \(\(typed\.current = \{ words: "", at: 0 \}\)/, "a letter typed at the box is still held once its list is open, so the next one looks for both");
});

test("Typing in a list goes to the next name that starts so, letter by letter, and the same letter again to the one after", () => {
  const names = ["Every day", "Every weekday", "Every week", "Every few hours", "Once"];
  assert.equal(typedRow(names, 0, "o"), 4);
  assert.equal(typedRow(names, 0, "e"), 1, "the first letter starts after the row you are on");
  assert.equal(typedRow(names, 3, "e"), 0, "and comes round from the end");
  assert.equal(typedRow(names, 1, "ee"), 2, "the same letter twice is that letter again, not a name that starts with both");
  assert.equal(typedRow(names, 1, "every w"), 1, "a name being typed stays on the row it already fits");
  assert.equal(typedRow(names, 0, "EVERY F"), 3, "capitals don't matter");
  assert.equal(typedRow(names, 2, "x"), -1);
  assert.equal(typedRow(["Sass", "Ssh"], 0, "ss"), 1, "two of one letter are a name where one starts with them");
  assert.equal(typedRow([], -1, "a"), -1, "an empty list has nowhere to go");
});

test("A side menu's first row is level with the row it opened from, and beside a menu that opened upwards it never comes down over the message box", () => {
  const vh = 820;
  assert.equal(sideMenuTop({ row: { top: 200 }, menu: { bottom: 400 }, h: 120, vh, up: false }), 195);
  // Low in the window it moves up until it is whole.
  assert.equal(sideMenuTop({ row: { top: 760 }, menu: { bottom: 790 }, h: 300, vh, up: false }), 510);
  // The + menu's last row, its foot 640 and the message box under it: ten rows end where the menu does.
  const top = sideMenuTop({ row: { top: 600 }, menu: { bottom: 640 }, h: 330, vh, up: true });
  assert.equal(top + 330, 640, "it lies over what you write");
  assert.equal(sideMenuTop({ row: { top: 600 }, menu: { bottom: 640 }, h: 330, vh, up: false }) + 330, 810, "the same menu opened downwards may use the window");
  // Taller than all the room over the box, it starts under the top row and runs past the menu's foot rather than off the window.
  assert.equal(sideMenuTop({ row: { top: 300 }, menu: { bottom: 340 }, h: 600, vh, up: true }), TOP_ROW);
});

const ask = (p: Partial<WordsAsk> = {}): WordsAsk => ({ id: 1, x: 0, y: 0, field: false, cut: false, copy: false, paste: false, spell: [], learn: false, link: false, lookUp: false, inspect: false, ...p });
/** The rows by what they do, as nothing here should hang on the words shown. */
const does = (a: WordsAsk, place?: Parameters<typeof wordsGroups>[1]) => wordsGroups(a, place).map((g) => g.map((r) => ("act" in r ? r.act : r.here) + (r.off ? " off" : "")));

test("A right-click on words offers Copy, and in a chat asking about them and Find; in a field it offers what a field can do, what can't be done now in grey", () => {
  assert.deepEqual(does(ask({ copy: true, lookUp: true })), [["copy"], ["lookUp"]]);
  const chat = { ask: () => {}, find: () => {} };
  assert.deepEqual(does(ask({ copy: true, lookUp: true, link: true }), chat), [["copy", "ask", "find"], ["copyLink", "lookUp"]]);
  assert.deepEqual(does(ask({ field: true, paste: true }), chat), [["cut off", "copy off", "paste", "selectAll"]], "a field asks about nothing");
  assert.deepEqual(does(ask({ link: true })), [["copyLink"]], "no empty group, so no rule over nothing");
});

test("A misspelled word's spellings come first, each by its place in the shell's list, with no mark that would read as picked", () => {
  const [spelling, text] = wordsGroups(ask({ field: true, cut: true, copy: true, paste: true, spell: ["tide", "tied"], learn: true }));
  assert.deepEqual(spelling.map((r) => ("act" in r ? [r.act, r.at, r.icon] : null)), [["spell", 0, undefined], ["spell", 1, undefined], ["learn", undefined, "learn"]]);
  assert.equal(text.length, 4);
});

test("What can be done with words in a part of the page goes with that part", () => {
  const node = {};
  const gone = wordsPlace({ holds: (n) => n === node, ask: () => {} });
  assert.ok(placeOf(node)?.ask);
  assert.equal(placeOf({}), undefined, "words of another part are asked about here");
  assert.equal(placeOf(null), undefined);
  gone();
  assert.equal(placeOf(node), undefined, "a session that is left is still asked");
});

test("A row's name is whole for as long as it fits: the words after it are cut to what it leaves, and go under some eight letters, said in the tooltip then", () => {
  const css = read("app/app.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].trim() === selector).map((m) => m[2]).join("");
  // They start from nothing and take what is left. Starting from their own width, both parts shrank in proportion, and the hair that took off the name cut it: "teamwo…".
  assert.match(rule(".lc-row-say"), /flex: 1 1 0;\s*min-width: 0;/);
  assert.match(rule(".lc-row-t:has(+ .lc-row-say)"), /flex: 0 1 auto;/, "the name takes less than its own width");
  assert.match(rule(".lc-row-which"), /flex: 1 1 0;\s*min-width: 4ch;/, "what tells two of one name apart takes room off the name, or can go");
  assert.match(rule(".lc-row-say"), /container: lc-say \/ inline-size;/);
  assert.match(css, /@container lc-say \(max-width: 61px\) \{\s*\.lc-row-say > \.lc-row-v \{\s*display: none;/, "a letter or two of the words is left standing");
  // Every row with an end draws it by the one part: a menu's, a side menu's, the / @ $ lists' and a fact's.
  const ui = read("app/ui.tsx");
  for (const name of ["export function Row(", "export function OptionRow(", "export function SubMenu(", "export const StillRow = "]) assert.match(ui.slice(ui.indexOf(name), ui.indexOf("\n/**", ui.indexOf(name))), /<RowEnd end=/, `${name} draws its end by itself`);
  assert.match(ui, /if \(long && !under\)\s*return \(\s*<>\s*<span className="lc-row-say">/);
  assert.match(ui, /const gone = words && words\.offsetWidth === 0/, "words that went are said nowhere");
});

test("A level's line under its name fits beside its number and its tick, and a long branch is cut from its start, so the end that tells it apart shows", () => {
  // Read as written: model.ts brings in parts that plain Node can't.
  const briefs = [...read("app/model.ts").matchAll(/brief: "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(briefs.length >= 6);
  // 143 px beside "1" and the tick at 12 px: 24 letters of these words, as measured in the app; the last level has no number.
  for (const b of briefs) assert.ok(b.length <= (b.startsWith("Asks if") ? 26 : 24), `"${b}" is cut once its level is picked`);
  assert.match(read("app/Home.tsx"), /<Row key=\{b\.name\} title=\{b\.name\} path /);
});

test("A project is its folder in its colour wherever it is named, or its letters where you picked those: no place draws a tile of its own", () => {
  const own = files(".tsx").filter((f) => !["app/ProjectMark.tsx", "app/SideCards.tsx"].includes(f)).filter((f) => /className="lc-(crumb|home)-tile"[^>]*style=|tileLetters\(|tileOf\(project/.test(read(f)));
  assert.deepEqual(own, [], "use ProjectMark, or ProjectRowMark in a row");
});
