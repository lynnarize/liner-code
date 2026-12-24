// Which pieces of a source file are English a person reads (ui/lang/pieces.ts), by where they stand and what they look like, and
// what the build makes of them (ui/lang/transform.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { transform } from "esbuild";
import { filesIn } from "../../ui/lang/collect.ts";
import { LEFT, ROOT, shelve, type Dictionary } from "../../ui/lang/dictionary.ts";
import { bare, jsxWords, parse, piecesOf } from "../../ui/lang/pieces.ts";
import { hasWords, loneKey, pieceKey, readKey, wrap } from "../../ui/lang/transform.ts";

const shown = (source: string, path = "a.tsx") => piecesOf(parse(path, source)).filter((s) => s.shown === "yes").map((s) => s.key);
const dictionary = (words: Record<string, string>, more: Partial<Dictionary> = {}): Dictionary => ({ words: new Map(Object.entries(words)), here: new Map(), nots: new Map(), same: new Map(), areas: new Map(), hash: "", ...more });
const built = (source: string, d: Dictionary, sites?: Parameters<typeof wrap>[5], path = "a.tsx") => wrap(path, source, d, shelve(d), { plain: "./lang.ts", parts: "./lang-parts.ts" }, sites);

test("Text, the attributes people read, and strings that are shown are pieces, and what code goes by never is.", () => {
  assert.deepEqual(shown(`const a = <button type="button" className="lc-btn l-focus" data-kind="plain" title="Save it" aria-label="Save the file">Save</button>;`).sort(), ["Save", "Save it", "Save the file"]);
  assert.deepEqual(shown(`const x = s === "In use" ? "Working" : "Not ready yet"; rpc("thread.send", { text: "Fix the tests" }); el.querySelector("button[aria-label='Send it']"); localStorage.getItem("lc:a b");`), ["Working", "Not ready yet"]);
  assert.deepEqual(shown(`switch (k) { case "The gate": f("Opens the gate"); } if (["The end", "A start"].includes(w)) throw new Error("It stopped.");`), ["Opens the gate", "It stopped."]);
  assert.deepEqual(shown(`const s = { transition: "opacity 140ms ease", width: "calc(100% - 8px)" }; const p = "M4 66L52 18H88Z"; const m = "dialog[open], .l-pop.lc-layer"; const u = "https://a.b/c d";`), []);
  assert.deepEqual(shown(`const home = join(homedir(), "Library", "Application Support"); const said = [a, b].join(" and ");`), ["and"]);
});

test("A template is one piece with numbered gaps, and a gap that only makes an English plural says its two words.", () => {
  const [s] = piecesOf(parse("a.ts", "const t = `${n} ${n === 1 ? \"file\" : \"files\"} changed in ${name}`;")).filter((x) => x.kind === "template");
  assert.equal(s.key, "{0} {1:file|files} changed in {2}");
  assert.equal(bare(s.key), "{0} {1} changed in {2}", "the running app looks it up without them");
  assert.deepEqual(s.gaps[1].plural, ["file", "files"]);
  assert.deepEqual(shown("const t = `${n} step${n === 1 ? \"\" : \"s\"}`;", "a.ts"), ["{0} step{1:|s}"], "the ending is no piece of its own");
  assert.deepEqual(shown("const t = `${n} ${word}${n === 1 ? \"\" : \"s\"}`;", "a.ts"), ["{0} {1}{2:|s}"], "nor is a template of nothing but gaps, but for its English ending");
  assert.deepEqual(shown("const key = `bot:${id}`; const c = `lc-x-${n}`; const id = `${a}:${b}`;", "a.ts"), []);
});

test("Words and expressions in one line of JSX are one piece, and an icon or a line of its own isn't part of it.", () => {
  assert.deepEqual(shown(`const a = <p>Nothing matches “{q.trim()}”.</p>;`), ["Nothing matches “{0}”."]);
  assert.deepEqual(shown("const a = (\n  <button>\n    <I.check size={14} />\n    Mark all as read\n  </button>\n);"), ["Mark all as read"]);
  assert.deepEqual(shown("const a = <p>Show {n} more <span>of {all}</span></p>;"), ["Show {0} more {1}", "of {0}"]);
  assert.deepEqual(shown("const a = <code>npm run dev</code>;"), [], "what is typed is the same in both");
  assert.equal(jsxWords("\n      Two lines\n      of words, \n    "), "Two lines of words,", "as React gets them");
});

test("A lone lower-case word is a question for its own file, and is translated only at the places it was found to be shown.", () => {
  const source = "export const mark = (s) => ({ state: \"done\" });\nexport const said = (s) => (s ? \"done\" : \"done\");\n";
  const [first, second] = piecesOf(parse("a.ts", source)).filter((s) => s.key === "done");
  assert.ok(first.shown === "ask" && first.here && second.here);
  const d = dictionary({}, { here: new Map([["a.ts", new Map([["done", "selesai"]])]]) });
  assert.equal(built(source, d, undefined, "a.ts"), null, "answered, but no place of it is known to be shown");
  const out = built(source, d, { reads: {}, lone: { "a.ts": [loneKey(source, second.start, "done")] } }, "a.ts")!;
  assert.match(out, /state: "done" \}/);
  assert.match(out, /s \? __t\("done"\) : "done"/, "the first of the two on its line, not the other");
});

test("What a word is compared with is translated only where that was settled, so both sides change together.", () => {
  const source = `const w = off ? "Offline" : "Ready"; const line = w === "Offline" ? "dashed" : "solid";`;
  const words = { Offline: "Luring", Ready: "Siap" };
  assert.match(built(source, dictionary(words))!, /w === "Offline"/);
  assert.match(built(source, dictionary(words, { same: new Map([["a.tsx", new Map([["Offline", "a.tsx"]])]]) }))!, /w === __t\("Offline"\)/);
});

test("A key's name, a hyphened word and a line with a colon are words where a person reads, and code where the code stands.", () => {
  assert.deepEqual(shown(`const a = <Row title="Delete" />; const b = <h2>Home</h2>; const c = { confirm: "Delete" };`), ["Delete", "Home", "Delete"]);
  assert.deepEqual(shown('const a = <p aria-label={`${who} asks: ${q}`} />; const b = { value: `v${n}, which stays kept` }; const c = [n && `, ${n} double-checked`, `built v${n}, changed since`, `${n} failed${more}`];'), ["{0} asks: {1}", "v{0}, which stays kept", ", {0} double-checked", "built v{0}, changed since", "{0} failed{1}"]);
  assert.deepEqual(shown(`const k = e.key === "Delete" || KEYS.has("Home"); const c = "lc-row is-on"; const d = "lc-a lc-b"; const t = "transform-origin fill-box"; const q = "(prefers-reduced-motion: reduce)";`), []);
  const asks = (source: string) => piecesOf(parse("a.tsx", source)).filter((s) => s.shown === "ask").map((s) => `${s.key}${s.here ? " here" : ""}`);
  assert.deepEqual(asks(`const a = <p title="add-on">{plural(n, "add-on")}</p>;`), ["add-on", "add-on"], "asked about, never dropped");
  assert.deepEqual(asks('const h = `${h}h ${m}m`; const k = ["Home"]; const w = `${n}-hour`;'), ["{0}h {1}m here", "Home here", "{0}-hour here"]);
  assert.deepEqual(asks(`const a = <p title="#4a4a50">M</p>; const b = <a title="https://a.b/c">x</a>;`), [], "a colour, a mark and an address are the same in both");
});

test("A letter written by its name comes out as that very letter, and one nobody knows stops the build.", () => {
  assert.equal(jsxWords("Paused&nbsp;·"), "Paused\u00a0·");
  assert.equal(jsxWords("a&ensp;b&emsp;c&thinsp;d&#8202;e"), "a\u2002b\u2003c\u2009d\u200ae");
  assert.throws(() => jsxWords("caf&eacute;"), /&eacute; isn't in ui\/lang\/pieces\.ts/);
});

test("Of the same code twice on one line only the place that is shown is looked up, and what an agent gets stays as it is.", () => {
  const line = `const c = q.map((o) => ({ label: o.label, send: { answer: o.label } }));`;
  const at = line.indexOf("o.label");
  const out = built(line, dictionary({ x: "y" }), { reads: {}, either: { "a.ts": [readKey(line, at, "o.label")] }, lone: {} }, "a.ts")!;
  assert.match(out, /label: __tw\(o\.label\), send: \{ answer: o\.label \}/);
  const told = "const a = say(n ? \"this frame\" : \"none\"); const b = tell(n ? \"this frame\" : \"none\");";
  const from = told.lastIndexOf('"this frame"');
  const text = built(told, dictionary({ "this frame": "frame ini" }), { reads: {}, lone: {}, left: { "a.ts": [pieceKey(told, from, from + '"this frame"'.length)] } }, "a.ts")!;
  assert.match(text, /say\(n \? __t\("this frame"\) : "none"\); const b = tell\(n \? "this frame"/);
});

test("A field the engine writes in its own words goes through tr at the places found, and nowhere else.", () => {
  const source = "const a = <p>{it.note}</p>;\nconst b = <p>{it.text}</p>;\n";
  const out = built(source, dictionary({ x: "y" }), { reads: { "a.tsx": [readKey(source, source.indexOf("it.note"), "it.note")] }, lone: {} })!;
  assert.match(out, /<p>\{__tr\(it\.note\)\}<\/p>/);
  assert.match(out, /<p>\{it\.text\}<\/p>/);
});

test("Every file of the app still compiles with each of its pieces translated, and no line of it moves.", async () => {
  const files = filesIn("ui/src/app", "contracts/src", "desktop/src").filter((f) => hasWords(f.slice(ROOT.length + 1)));
  const words: Record<string, string> = {};
  for (const f of files) for (const s of piecesOf(parse(f, readFileSync(f, "utf8")), LEFT[f.slice(ROOT.length + 1)])) if (s.shown === "yes") words[s.key] = `[${bare(s.key)}]`;
  assert.ok(Object.keys(words).length > 7000, "the pieces were found");
  const d = dictionary(words);
  const shelf = shelve(d);
  const wrong: string[] = [];
  for (const f of files) {
    const path = f.slice(ROOT.length + 1);
    const source = readFileSync(f, "utf8");
    const out = wrap(path, source, d, shelf, { plain: "./lang.ts", parts: "./lang-parts.ts" });
    if (out === null) continue;
    if (out.split("\n").length !== source.split("\n").length) wrong.push(`${path}: its lines moved`);
    try {
      await transform(out, { loader: path.endsWith("x") ? "tsx" : "ts", jsx: "automatic" });
    } catch (e) {
      wrong.push(`${path}: ${(e as Error).message.slice(0, 300)}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("The dictionary has no word that a path, a key or another program's name would take: the shell's own files are read by the same rules.", () => {
  const main = readFileSync(join(ROOT, "desktop/src/main.ts"), "utf8");
  const found = piecesOf(parse("desktop/src/main.ts", main), LEFT["desktop/src/main.ts"]).filter((s) => s.shown === "yes").map((s) => s.key);
  for (const w of ["Start Menu", "Programs", "Microsoft", "Plus", "Up", "Down"]) assert.ok(!found.includes(w), `${w} is a folder or a key there`);
  for (const w of ["New Session", "Quit", "Command Menu"]) assert.ok(found.includes(w));
});
