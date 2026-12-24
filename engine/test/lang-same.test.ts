// With a translation of every piece and English on, the app says letter for letter what it said before there were any: real files of the
// app are bundled as they are and as the build wraps them (ui/lang/transform.ts), and both are run and compared. In Indonesian the
// same run shows the words went through the table, constants made as a file loads too.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { build, transformSync, type Plugin } from "esbuild";
import ts from "typescript";
import { filesIn } from "../../ui/lang/collect.ts";
import { LEFT, ROOT, shelve, type Dictionary } from "../../ui/lang/dictionary.ts";
import { bare, parse, piecesOf } from "../../ui/lang/pieces.ts";
import { hasWords, loneKey, wrap, type Sites } from "../../ui/lang/transform.ts";

const app = join(ROOT, "ui/src/app");
/** Every piece of the app in brackets, lone words too, at every place they stand. */
const words = new Map<string, string>();
const here = new Map<string, Map<string, string>>();
const sites: Sites = { reads: {}, lone: {} };
for (const f of filesIn("ui/src/app", "contracts/src")) {
  const path = relative(ROOT, f);
  if (!hasWords(path)) continue;
  const text = readFileSync(f, "utf8");
  for (const s of piecesOf(parse(f, text), LEFT[path])) if (s.shown === "yes") words.set(s.key, `[${bare(s.key)}]`);
  // Only these two of the lone ones: wrapping a value in brackets is what the places are kept to avoid.
  if (path === "ui/src/app/bots/wake-words.ts") for (const s of piecesOf(parse(f, text))) if (s.here && /^(?:today|yesterday|tomorrow)$/.test(s.key)) (here.get(path) ?? here.set(path, new Map()).get(path)!).set(s.key, `[${s.key}]`), (sites.lone[path] ??= []).push(loneKey(text, s.start, s.said));
}
const d: Dictionary = { words, here, nots: new Map(), same: new Map([["ui/src/app/bots/safety-words.ts", new Map([["today", "ui/src/app/bots/wake-words.ts"], ["tomorrow", "ui/src/app/bots/wake-words.ts"]])]]), areas: new Map(), hash: "" };
const shelf = shelve(d);

const ENTRY = `
import { renderToStaticMarkup as html } from "react-dom/server";
import { createElement as h, Fragment } from "react";
import * as model from ${JSON.stringify(join(app, "model.ts"))};
import * as wake from ${JSON.stringify(join(app, "bots/wake-words.ts"))};
import * as bots from ${JSON.stringify(join(app, "bots/words.ts"))};
import * as plan from ${JSON.stringify(join(app, "bots/plan-words.ts"))};
import * as safety from ${JSON.stringify(join(app, "bots/safety-words.ts"))};
import * as server from ${JSON.stringify(join(app, "bots/server-words.ts"))};
import * as kit from ${JSON.stringify(join(app, "bots/settings/kit-words.ts"))};
import * as env from ${JSON.stringify(join(app, "settings/environments.ts"))};
import * as places from ${JSON.stringify(join(app, "settings/places.ts"))};
import * as keys from ${JSON.stringify(join(app, "keymap.ts"))};
import * as lists from ${JSON.stringify(join(app, "worklists-logic.ts"))};
import * as contracts from ${JSON.stringify(join(ROOT, "contracts/src/index.ts"))};
import { Shapes } from "words:shapes";
const now = Date.UTC(2026, 11, 24, 9, 0);
const H = 3600_000;
const all = { model, wake, bots, plan, safety, server, kit, env, places, keys, lists, contracts };
/** Everything a file makes as it loads that isn't a function: its lists and tables of words. */
export const constants = Object.fromEntries(Object.entries(all).map(([k, m]) => [k, JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(m).filter(([, v]) => typeof v !== "function")), (_k, v) => (v instanceof Set ? [...v] : v instanceof Map ? [...v] : v instanceof RegExp ? String(v) : typeof v === "function" ? "f" : v)) ?? "{}")]));
export const said = [
  ...[1, 40, 61, 200, 60 * 50, 86400 * 9].map((s) => model.duration(s)),
  ...[0, 5, 90, 30 * 60, 90000, 86400 * 5, 86400 * 40].flatMap((s) => [model.ago(now - s * 1000, now), model.agoSaid(now - s * 1000, now), model.since(now - s * 1000, now)]),
  ...[0, 1, 2, 12].map((n) => model.plural(n, "file")), model.plural(2, "reply", "replies"), model.money(3.5), model.compact(1234567), model.compact(7510),
  ...[now, now - 24 * H, now + 24 * H, now + 100 * H].map((t) => bots.dayWords(t, now)),
  bots.copyNote({ left: 1 }), bots.copyNote({ left: 3 }), bots.memoryFrom({ by: "work", from: "Fix the login crash", at: now }), bots.jobEdit("a", "b", "c").label,
  ...["app.js", ""].map((n) => bots.jobLine(n)),
  ...places.findPlaces("worktree").map((p) => p.label), places.firstOf("language"), places.firstOf("Permissions"),
  env.thisMacLine(["Cove", "Keel"], []), env.thisMacLine([], [{}, {}]),
  ...[500, 48_000, 2_100_000].map((n) => kit.sizeWords(n)), kit.agoWords(now - 26 * H, now),
  ...[true, false].map((project) => JSON.stringify(lists.listEmptyWords({ noun: "issue", nouns: "issues", query: "", total: 0, state: "open", project, unread: false, from: "From GitHub" }))),
  JSON.stringify(contracts.accessOf ? 1 : 0),
].map(String);
export const page = html(h(Shapes, { n: 1, name: "Keel", list: ["a", "b"], on: true })) + html(h(Shapes, { n: 3, name: "<Cove>", list: [], on: false }));
`;
/** One page with every shape words are written in. */
const SHAPES = `
import { Fragment, type ReactNode } from "react";
const TITLES = { a: "First of all", b: "Last of all" } as const;
const Box = ({ title, children }: { title: ReactNode; children?: ReactNode }) => <section title={typeof title === "string" ? title : undefined}><h2>{title}</h2>{children}</section>;
export function Shapes({ n, name, list, on }: { n: number; name: string; list: string[]; on: boolean }) {
  return (
    <>
      <Box title="A plain title">Text on its own</Box>
      <Box title={\`\${n} \${n === 1 ? "file" : "files"} to review\`}>
        {n} file{n === 1 ? "" : "s"} changed by <b>{name}</b>, and {list.length ? \`\${list.join(" and ")} too\` : "nobody else"}.{" "}
        <button type="button" aria-label={on ? "Turn it off" : "Turn it on"} title={TITLES[on ? "a" : "b"]}>
          <i /> Press   here &amp; wait
        </button>
        {/* a note between */}
        {on && " Now."}
      </Box>
      <p>
        Two lines of words that
        go on, with “{name}” in them;
        and a \\ and a \` and a \${"{"} too.
      </p>
      <input placeholder='It has "quotes" in it' defaultValue={on ? "Kept as typed" : undefined} />
      {list.map((x) => <Fragment key={x}>For {x}</Fragment>)}
    </>
  );
}
`;

const made: string[] = [];
async function bundle(name: string, how: "plain" | "wrapped"): Promise<string> {
  const words: Plugin = {
    name: "words",
    setup(b) {
      b.onResolve({ filter: /^words:shapes$/ }, () => ({ path: join(app, "Shapes-of-words.tsx"), namespace: "shapes" }));
      b.onResolve({ filter: /^@contracts$/ }, () => ({ path: join(ROOT, "contracts/src/index.ts") }));
      b.onResolve({ filter: /^@liner\// }, (a) => ({ path: a.path, namespace: "none" }));
      b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export default {}; export const Segmented = 0, toast = 0, feedback = 0, cx = 0;", loader: "js" }));
      const read = (path: string, abs: string, source: string) => (how === "plain" ? null : wrap(path, source, d, shelf, { plain: relative(dirname(abs), join(app, "lang.ts")).replace(/^(?!\.)/, "./"), parts: relative(dirname(abs), join(app, "lang-parts.ts")).replace(/^(?!\.)/, "./") }, sites)) ?? source;
      b.onLoad({ filter: /.*/, namespace: "shapes" }, (a) => {
        // Its own pieces join the table, as a file of the app's would.
        for (const s of piecesOf(parse(a.path, SHAPES))) if (s.shown === "yes") d.words.set(s.key, `[${bare(s.key)}]`);
        Object.assign(shelf, shelve(d));
        return { contents: read(relative(ROOT, a.path), a.path, SHAPES), loader: "tsx", resolveDir: app };
      });
      b.onLoad({ filter: /\/(?:ui\/src\/app|contracts\/src)\/.*\.tsx?$/ }, (a) => ({ contents: hasWords(relative(ROOT, a.path)) ? read(relative(ROOT, a.path), a.path, readFileSync(a.path, "utf8")) : readFileSync(a.path, "utf8"), loader: a.path.endsWith("x") ? "tsx" : "ts" }));
      b.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }));
    },
  };
  const r = await build({ stdin: { contents: ENTRY, resolveDir: join(ROOT, "ui"), loader: "ts" }, bundle: true, write: false, format: "esm", platform: "node", jsx: "automatic", plugins: [words], external: ["react", "react-dom", "react-dom/server", "react/jsx-runtime"], logLevel: "silent", define: { "import.meta.env": "{}" } });
  // Beside the app's modules, so react is found.
  const file = join(ROOT, "ui", `.lang-same-${process.pid}-${name}.mjs`);
  writeFileSync(file, r.outputFiles[0].text);
  made.push(file);
  return pathToFileURL(file).href;
}
type Ran = { constants: Record<string, unknown>; said: string[]; page: string };
let plain: Ran;
let wrapped: string;
before(async () => {
  plain = (await import(await bundle("plain", "plain"))) as Ran;
  wrapped = await bundle("wrapped", "wrapped");
});
after(() => made.forEach((f) => rmSync(f, { force: true })));

test("In English every table of words, every sentence and a page of every shape read exactly as they do without the dictionary.", async () => {
  const en = (await import(`${wrapped}?en`)) as Ran;
  assert.ok(readFileSync(new URL(wrapped), "utf8").includes("tj`"), "the page's lines were wrapped");
  assert.deepEqual(en.constants, plain.constants);
  assert.deepEqual(en.said, plain.said);
  assert.equal(en.page, plain.page);
  assert.match(plain.page, /1 file to review/);
  assert.match(plain.page, /3 files changed by <b>&lt;Cove&gt;<\/b>, and nobody else\./);
});

test("Wrapped, every file of the app says letter for letter what it said: each call holds the very words that stood there, a hard space too.", () => {
  // Both read as the compiler does; then a call of ours is what it was given, a tagged template is the template, and a line of JSX its children.
  const wrong: string[] = [];
  for (const f of filesIn("ui/src/app", "contracts/src")) {
    const path = relative(ROOT, f);
    if (!hasWords(path)) continue;
    const source = readFileSync(f, "utf8");
    const out = wrap(path, source, d, shelf, { plain: "./lang.ts", parts: "./lang-parts.ts" }, sites);
    if (out === null) continue;
    const [was, now] = [textOf(path, source), textOf(path, out)];
    if (was === now) continue;
    let at = 0;
    while (was[at] === now[at]) at++;
    wrong.push(`${path}: ${JSON.stringify(was.slice(Math.max(0, at - 30), at + 30))} became ${JSON.stringify(now.slice(Math.max(0, at - 30), at + 30))}`);
  }
  assert.deepEqual(wrong, []);
});
/** Everything a file says, one after the other, white space and all, as the compiler makes it: how it is cut into strings, templates and children doesn't count. */
function textOf(path: string, source: string): string {
  const js = transformSync(source, { loader: path.endsWith("x") ? "tsx" : "ts", jsx: "automatic", charset: "utf8" }).code;
  let out = "";
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n)) return;
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) out += n.text;
    ts.forEachChild(n, visit);
  };
  visit(ts.createSourceFile("a.js", js, ts.ScriptTarget.ESNext, true));
  return out;
}

test("In Indonesian the same files say what the table has, in what they made as they loaded too, and what was typed stays.", async () => {
  (globalThis as { __LC_WORDS__?: unknown }).__LC_WORDS__ = shelve(d).table;
  try {
    const id = (await import(`${wrapped}?id`)) as Ran;
    const places = (id.constants.places as { PLACES: { id: string; label: string }[] }).PLACES;
    assert.equal(places.find((p) => p.id === "general")!.label, "[General]", "a constant");
    assert.ok(id.said.includes("[just now]"));
    assert.ok(id.said.includes("[Today]"));
    assert.match(id.page, /<h2>\[A plain title\]<\/h2>\[Text on its own\]/);
    assert.match(id.page, /\[Two lines of words that go on, with “Keel” in them; and a \\ and a ` and a \$\{ too\.\]/);
    assert.match(id.page, /title="\[3 \[files\] to review\]"/);
    assert.doesNotMatch(id.page, /\[Keel\]/, "a name is nobody's to translate");
  } finally {
    delete (globalThis as { __LC_WORDS__?: unknown }).__LC_WORDS__;
  }
});
