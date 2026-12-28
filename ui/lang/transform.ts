/*
  Puts the app's words through the dictionary as it is built (vite.config.ts, desktop/build.ts). The source keeps its English; here
  each piece that has an Indonesian translation is wrapped in a call that looks it up (ui/src/app/lang.ts), and everything else is left
  exactly as it is. In English the calls give back the very words they were given. Lines stay where they were, so a stack and a
  breakpoint still point at the source; only columns move.

  `"Save"` becomes `__t("Save")`, a template becomes a tagged one, so its expressions stay code in their place, and a line of JSX with
  expressions in it becomes one tagged template whose gaps are the expressions and the elements.
*/
import { createHash } from "node:crypto";
import { existsSync, readFileSync, watch } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import ts from "typescript";
import { ID_DIR, LEFT, readDictionary, ROOT, shelve, wordFor, type Dictionary, type Shelf } from "./dictionary.ts";
import { bare, jsxWords, parse, piecesOf, placeOf, type Site } from "./pieces.ts";

type Edit = { at: number; end: number; to: string };
const lines = (s: string) => s.split("\n").length - 1;
const inTemplate = (s: string) => s.replace(/[\\`]/g, "\\$&").replace(/\$(?=\{)/g, "\\$");
/** What the file asks of lang.ts and lang-parts.ts. */
const PLAIN = ["t", "tt", "tn", "tr", "tw"] as const;
const PARTS = ["tj", "tjn"] as const;

/**
  What only the type checker can tell, kept beside the source for the build (collect.ts finds it, `npm run words` writes it): in each file,
  `reads`, where the app shows a field the engine writes in words of its own, `either`, one an agent or a person may have written too, each with the field's name where the look-up needs it,
  `lone`, which of its lone words are for a person, since "done" can be shown in one line and be a state in the next, and `left`, words
  that only an agent gets here, though the same are shown elsewhere. A place is known by a hash of its line and the one before, and by
  which of the same on that line it is (a label is shown and sent back in one line), so it may move but not change.
*/
export type Sites = { reads: Record<string, string[]>; either?: Record<string, string[]>; lone: Record<string, string[]>; left?: Record<string, string[]> };
/** Of the line and the one before it: the same line can stand in a file twice. */
const hashOf = (text: string, at: number) => {
  const from = text.lastIndexOf("\n", at - 1) + 1;
  return createHash("sha1").update(`${lineAt(text, Math.max(0, from - 1)).trim()}\n${lineAt(text, at).trim()}`).digest("hex").slice(0, 7);
};
/** Which one it is of the same code on its line, from 1. */
const nth = (text: string, at: number, end: number) => text.slice(text.lastIndexOf("\n", at - 1) + 1, at).split(text.slice(at, end)).length;
export const readKey = (text: string, at: number, expression: string) => `${hashOf(text, at)} ${expression} ${nth(text, at, at + expression.length)}`;
/** The expression of a read's key, and the field it reads when some of its words are said only there (saying.ts, `near`), which comes after a tab. */
const expressionOf = (key: string) => key.slice(8, key.lastIndexOf(" "));
const fieldOf = (key: string): [string, string | undefined] => (key.includes("\t") ? (key.split("\t") as [string, string]) : [key, undefined]);
/** A lone word at a place: its line, the word, and which of the same on that line it is. */
export const loneKey = (text: string, at: number, word: string) => `${hashOf(text, at)} ${word} ${nth(text, at, at + word.length + 2)}`;
/** A string or a template at a place, which can be long: its line, a hash of it, and which of the same on that line it is. */
export const pieceKey = (text: string, at: number, end: number) => `${hashOf(text, at)} ${createHash("sha1").update(text.slice(at, end)).digest("hex").slice(0, 7)} ${nth(text, at, end)}`;
const lineAt = (text: string, at: number) => text.slice(text.lastIndexOf("\n", at - 1) + 1, text.indexOf("\n", at) < 0 ? undefined : text.indexOf("\n", at));
export const SITES_FILE = join(ROOT, "ui", "lang", "sites.json");
export const readSites = (): Sites => ({ reads: {}, either: {}, lone: {}, left: {}, ...(existsSync(SITES_FILE) ? (JSON.parse(readFileSync(SITES_FILE, "utf8")) as Partial<Sites>) : {}) });

/** The source with its translated pieces wrapped, or null when it has none. `path` is from the root of the repo. */
export function wrap(path: string, source: string, d: Dictionary, shelf: Shelf, from: { plain: string; parts: string }, sites: Sites = { reads: {}, lone: {} }): string | null {
  const reads = sites.reads[path] ?? [];
  const either = sites.either?.[path] ?? [];
  const lone = new Set(sites.lone[path]);
  const left = new Set(sites.left?.[path]);
  const file = parse(path, source);
  const same = d.same.get(path);
  const edits: Edit[] = [];
  const asked = new Set<string>();
  const call = (name: string) => (asked.add(name), `__${name}`);
  for (const s of piecesOf(file, LEFT[path])) {
    // A word the app compares with one it shows changes with it, where that was settled by hand (not-words.json, `same`).
    if (s.shown === "no" && !(same?.has(s.key) && s.kind === "string")) continue;
    if (s.here && !lone.has(loneKey(source, s.start, s.said))) continue;
    if (left.size && left.has(pieceKey(source, s.start, s.end))) continue;
    const to = s.shown === "no" ? wordFor(d, same!.get(s.key)!, { key: s.key }) : wordFor(d, path, s);
    if (to === undefined) continue;
    edit(s, shelf.numberOf(s.key, to));
  }
  if (reads.length + either.length) {
    const how = new Map([...reads.map((k) => [k, "tr"] as const), ...either.map((k) => [k, "tw"] as const)].map(([k, by]) => [fieldOf(k)[0], { by, field: fieldOf(k)[1] }] as const));
    const names = new Set([...how.keys()].map(expressionOf));
    const visit = (n: ts.Node) => {
      const to = (ts.isPropertyAccessExpression(n) || ts.isIdentifier(n)) && names.has(n.getText(file)) ? how.get(readKey(source, n.getStart(file), n.getText(file))) : undefined;
      if (to && placeOf(n).at !== "never") {
        const start = n.getStart(file);
        edits.push({ at: start, end: start, to: `${/[\w$]/.test(source[start - 1] ?? "") ? " " : ""}${call(to.by)}(` }, { at: n.end, end: n.end, to: to.field ? `, ${JSON.stringify(to.field)})` : ")" });
        return;
      }
      ts.forEachChild(n, visit);
    };
    visit(file);
  }
  if (!edits.length) return null;

  function edit(s: Site, n: number) {
    const raw = source.slice(s.start, s.end);
    if (s.kind === "attr") return edits.push({ at: s.start, end: s.end, to: `{${call("t")}(${JSON.stringify(s.said)}${n ? `, ${n}` : ""})}${"\n".repeat(lines(raw))}` });
    // `return"x"` needs a space before a name.
    const gap = /[\w$]/.test(source[s.start - 1] ?? "") ? " " : "";
    if (s.kind === "string") return edits.push({ at: s.start, end: s.start, to: `${gap}${call("t")}(` }, { at: s.end, end: s.end, to: n ? `, ${n})` : ")" });
    if (s.kind === "template") return edits.push({ at: s.start, end: s.start, to: gap + (n ? `${call("tn")}(${n})` : call("tt")) });
    if (s.kind === "text") {
      const before = lines(/^\s*/.exec(raw)![0]);
      return edits.push({ at: s.start, end: s.end, to: `${"\n".repeat(before)}{${call("t")}(${JSON.stringify(s.said)}${n ? `, ${n}` : ""})}${"\n".repeat(lines(raw) - before)}` });
    }
    // A run: from its first child to its last, everything between it too (a comment, white space that says nothing).
    const parts = new Set<ts.Node>(s.parts);
    const kids = (s.parts![0].parent as ts.JsxElement | ts.JsxFragment).children;
    const [first, last] = [kids.indexOf(s.parts![0]), kids.indexOf(s.parts![s.parts!.length - 1])];
    // Line breaks inside the words of a template would be words, so they wait for the next gap, or the end.
    let owed = 0;
    // Its end is noted first: at the spot where its last element ends too, the element's comes before it (below).
    const end = { at: s.end, end: s.end, to: "" };
    edits.push(end);
    let open = `{${n ? `${call("tjn")}(${n})` : call("tj")}\``;
    for (const c of kids.slice(first, last + 1)) {
      const text = ts.isJsxText(c) ? jsxWords(c.getFullText()) : ts.isJsxExpression(c) && c.expression && ts.isStringLiteralLike(c.expression) && !/\S/.test(c.expression.text) ? c.expression.text : undefined;
      if (!parts.has(c) || text !== undefined) {
        edits.push({ at: c.pos, end: c.end, to: open + (parts.has(c) ? inTemplate(text!) : "") });
        owed += lines(source.slice(c.pos, c.end));
      } else if (ts.isJsxExpression(c)) {
        edits.push({ at: c.pos, end: c.pos + 1, to: `${open}\${${"\n".repeat(owed)}` });
        owed = 0;
      } else {
        edits.push({ at: c.pos, end: c.pos, to: `${open}\${${"\n".repeat(owed)}` }, { at: c.end, end: c.end, to: "}" });
        owed = 0;
      }
      open = "";
    }
    end.to = `\`}${"\n".repeat(owed)}`;
  }

  // At one spot, what ends goes before what begins, and an inner piece's end before its outer's.
  const order = edits.map((e, i) => ({ ...e, i })).sort((a, b) => a.at - b.at || a.end - b.end || rank(a) - rank(b) || (rank(a) ? a.i - b.i : b.i - a.i));
  let out = "";
  let at = 0;
  for (const e of order) {
    out += source.slice(at, e.at) + e.to;
    at = Math.max(at, e.end);
  }
  out += source.slice(at);
  const ask = (names: readonly string[], file: string) => {
    const used = names.filter((n) => asked.has(n));
    return used.length ? `import { ${used.map((n) => `${n} as __${n}`).join(", ")} } from ${JSON.stringify(file)}; ` : "";
  };
  return ask(PLAIN, from.plain) + ask(PARTS, from.parts) + out;
}
/** Whether an edit opens something (after what closes there). */
const rank = (e: Edit) => (/^\)|^, (?:\d+|"[^\n]*")\)$|^\}$|^`\}/.test(e.to) ? 0 : 1);

/* ---------- In the build ---------- */

const slash = (p: string) => p.split(sep).join("/");
/** bloub's code draws the bots' faces and says nothing to a person: its words are names inside a shader, which must reach it as they are. */
const DRAWS = "ui/src/app/bots/bloub/";
/** The files whose words the app shows: its own, the phone's page (built apart, vite.phone.config.ts), the parts it draws with (whose copy here is never edited, but says a word or two), and the types and small logic it shares with the engine. */
export const hasWords = (path: string) => /^(?:ui\/src\/app|ui\/src\/phone|ui\/src\/liner|contracts\/src|desktop\/src)\/.*\.tsx?$/.test(path) && !/\.d\.ts$/.test(path) && !path.startsWith(DRAWS) && !/^(?:ui\/src\/app\/lang(?:-parts)?|contracts\/src\/saying|desktop\/src\/lang(?:-table)?)\.ts$/.test(path);

/** The transform for a build of one kind, with the results kept by what went in, so a file that didn't change isn't read twice. */
export function words(o: { dir?: string; plain: string; parts?: string; said?: readonly string[] }) {
  let d = readDictionary(o.dir);
  let shelf = shelve(d, o.said);
  let sites = readSites();
  const kept = new Map<string, { sum: string; code: string | null }>();
  const run = (abs: string, source: string): string | null => {
    const path = slash(relative(ROOT, abs));
    if (!hasWords(path) || (!d.words.size && !d.here.size)) return null;
    const sum = createHash("sha1").update(source).digest("base64");
    const had = kept.get(path);
    if (had?.sum === sum) return had.code;
    const to = (f: string) => slash(relative(dirname(abs), f)).replace(/^(?!\.)/, "./");
    const code = wrap(path, source, d, shelf, { plain: to(o.plain), parts: to(o.parts ?? o.plain) }, sites);
    kept.set(path, { sum, code });
    return code;
  };
  const again = () => {
    d = readDictionary(o.dir);
    shelf = shelve(d, o.said);
    sites = readSites();
    kept.clear();
  };
  return { run, again, table: () => shelf.table, said: () => shelf.said, dictionary: () => d };
}

/** An object as a script reads it from one string, which starts quicker than one written out. */
const parsed = (o: object) => `JSON.parse(${JSON.stringify(JSON.stringify(o)).replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`).replace(/<\//g, "<\\/")})`;
/** The classic script ui/index.html loads before the app when the words are Indonesian: the table, and the part of it that is the engine's own sentences, which alone are looked for in what the engine sends. */
export const tableScript = (table: Record<string, string>, said: Record<string, string>) => `self.__LC_SAID__=${parsed(said)};self.__LC_WORDS__=Object.assign({},self.__LC_SAID__,${parsed(Object.fromEntries(Object.entries(table).filter(([k, v]) => said[k] !== v)))});\n`;

/** The part of a Vite plugin this is, without a type of Vite's: the desktop's build reads this file too. */
type ViteServer = { middlewares: { use: (path: string, f: (req: unknown, res: { setHeader: (k: string, v: string) => void; end: (s: string) => void }) => void) => void }; moduleGraph: { invalidateAll: () => void }; ws: { send: (m: { type: "full-reload" }) => void } };

export function linerWords(dir = process.env.LINER_WORDS_DIR || ID_DIR) {
  const w = words({ dir, plain: join(ROOT, "ui/src/app/lang.ts"), parts: join(ROOT, "ui/src/app/lang-parts.ts") });
  return {
    name: "liner-words",
    enforce: "pre" as const,
    transform(code: string, id: string) {
      const out = /\.tsx?$/.test(id) ? w.run(id, code) : null;
      // No map: lines are where they were.
      return out === null ? null : { code: out, map: null };
    },
    configureServer(server: ViteServer) {
      server.middlewares.use("/lang/id.js", (_req, res) => {
        res.setHeader("content-type", "text/javascript");
        res.setHeader("cache-control", "no-store");
        res.end(tableScript(w.table(), w.said()));
      });
      // A changed dictionary changes any file of the app.
      if (!existsSync(dir)) return;
      let t: NodeJS.Timeout | undefined;
      watch(dir, () => {
        clearTimeout(t);
        t = setTimeout(() => {
          try {
            w.again();
          } catch (e) {
            // Half written: the next change reads it again.
            return console.warn(`[liner-words] ${(e as Error).message}`);
          }
          server.moduleGraph.invalidateAll();
          server.ws.send({ type: "full-reload" });
        }, 80);
      }).unref();
    },
    generateBundle(this: { emitFile: (f: { type: "asset"; fileName: string; source: string }) => void }) {
      this.emitFile({ type: "asset", fileName: "lang/id.js", source: tableScript(w.table(), w.said()) });
    },
  };
}

/** For esbuild (desktop/build.ts): the same, with the table of just these files' words as a module, since the shell loads no script before its own. */
export function esbuildWords(o: { plain: string; dir?: string; table: string; files: readonly string[] }) {
  const w = words({ dir: o.dir, plain: o.plain });
  return {
    name: "liner-words",
    setup(b: { onLoad: (o: { filter: RegExp }, f: (a: { path: string }) => { contents: string; loader: "ts" | "json" } | undefined) => void }) {
      b.onLoad({ filter: /[\\/](?:contracts|desktop)[\\/]src[\\/][^\\/]+\.ts$/ }, (a) => {
        if (a.path === o.table) return { contents: `export default ${JSON.stringify(only())};`, loader: "ts" };
        const code = w.run(a.path, readFileSync(a.path, "utf8"));
        return code === null ? undefined : { contents: code, loader: "ts" };
      });
    },
  };
  /** The words the files have in them. */
  function only(): Record<string, string> {
    const have = new Set(o.files.flatMap((f) => piecesOf(parse(f, readFileSync(f, "utf8")), LEFT[slash(relative(ROOT, f))]).map((s) => bare(s.key))));
    // Out of the whole table, so which of several translations a number means stays the same.
    return Object.fromEntries(Object.entries(w.table()).filter(([k]) => have.has(k.split("\u0001")[0])));
  }
}
