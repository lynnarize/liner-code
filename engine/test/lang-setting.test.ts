// The language as a setting: English unless Indonesian is chosen, found by a search in either, read for the first frame before the app
// runs (ui/index.html), and in the engine only one it knows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { LANGUAGES, languageOf } from "../../contracts/src/index.ts";
import { findHits } from "../../ui/src/app/settings/places.ts";
import { ROOT } from "../../ui/lang/dictionary.ts";
import { tableScript } from "../../ui/lang/transform.ts";

const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

test("There are two languages, each named in its own words, and anything else is English.", () => {
  assert.deepEqual(LANGUAGES.map((l) => l.name), ["English", "Bahasa Indonesia"]);
  for (const x of [undefined, null, "", "fr", "ID", 1]) assert.equal(languageOf(x), "en");
  assert.equal(languageOf("id"), "id");
  assert.match(read("engine/src/api.ts"), /patch\.language = languageOf\(patch\.language\)/, "the engine keeps no other");
});

test("A search in Settings finds the language's row by language and by bahasa.", () => {
  for (const q of ["language", "bahasa"]) assert.ok(findHits(q).some((h) => h.place.id === "general" && h.parts.some((p) => p.at === "basics")), q);
  assert.match(read("ui/src/app/settings/General.tsx"), /<Section title="Basics" anchor="basics">\s*\{\/\*[^\n]*\*\/\}\s*<ChoiceRow title="Language" note="[^"]*" words="bahasa indonesia /);
});

/** Runs the page's small script as a browser does, and says what it did. */
function head(kept: Record<string, string> | null, shell?: { language?: string }) {
  const script = /<script>([\s\S]*?)<\/script>\n  <\/head>/.exec(read("ui/index.html"))![1].replace("<\\/script>", "<\\/script>");
  const wrote: string[] = [];
  const root = { lang: "en", dataset: {} as Record<string, string>, style: { setProperty() {} }, setAttribute() {}, removeAttribute() {} };
  const localStorage = kept && new Proxy(kept, { get: (t, k) => (k === "getItem" ? (n: string) => t[n] ?? null : t[k as string]) });
  const window: Record<string, unknown> = { __LINER__: shell, matchMedia: () => ({ matches: false }) };
  window.parent = window.top = window;
  const c = vm.createContext({ window, document: { documentElement: root, write: (s: string) => wrote.push(s) }, matchMedia: () => ({ matches: false }), location: { search: "" }, get localStorage() { if (!localStorage) throw new Error("shut"); return localStorage; } });
  vm.runInContext(script, c);
  return { wrote, lang: root.lang, asked: window.__LC_LANG__ };
}

test("In English the page reads nothing more; in Indonesian it reads the words before any of the app, and says so to a screen reader.", () => {
  assert.deepEqual(head({}), { wrote: [], lang: "en", asked: undefined });
  assert.deepEqual(head({ "lc:language": "en" }, { language: "id" }), { wrote: [], lang: "en", asked: undefined }, "the window's own copy first");
  assert.deepEqual(head({ "lc:language": "de" }).wrote, []);
  assert.deepEqual(head(null), { wrote: [], lang: "en", asked: undefined }, "storage that is shut is English");
  const id = { wrote: ['<script src="./lang/id.js"></script>'], lang: "id", asked: "id" };
  assert.deepEqual(head({ "lc:language": "id" }), id);
  assert.deepEqual(head({}, { language: "id" }), id, "the shell says it where the window keeps nothing");
  const html = read("ui/index.html");
  assert.ok(html.indexOf("lang/id.js") < html.indexOf('type="module"'), "before the app");
});

test("The table's script leaves every word as it is, a closing tag and an odd line break in one too.", () => {
  const table = { "a </script> b": "c </script> d", "one\u2028two": "“satu”\\n", 'say "hi"': "bilang 'hai'" };
  const self: { __LC_WORDS__?: unknown; __LC_SAID__?: unknown } = {};
  // One key of the engine's has another translation there: each table keeps its own.
  const said = { 'say "hi"': "bilang 'hai'", "one\u2028two": "“dua”" };
  const text = tableScript(table, said);
  assert.ok(!text.includes("</script"));
  vm.runInNewContext(text, { self, JSON, Object });
  assert.deepEqual({ ...(self.__LC_WORDS__ as object) }, table);
  assert.deepEqual({ ...(self.__LC_SAID__ as object) }, said);
});
