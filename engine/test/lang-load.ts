/*
  For the language tests: a file of the app, built as the app is with a small dictionary in place of the real one (ui/lang/transform.ts), and run
  in both languages. The dictionary is what the test gives, so a test says what goes wrong whatever the translations are; what the build
  knows of the source (ui/lang/sites.json) and the compared words (not-words.json, `same`) are the real ones: after a change to the app's
  words `npm run words` writes them again.
*/
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { readNots, ROOT } from "../../ui/lang/dictionary.ts";
import { words as wordsOf } from "../../ui/lang/transform.ts";

const app = join(ROOT, "ui/src/app");
const TOAST = `const f=(k)=>(title,o)=>void(globalThis.TOASTS??=[]).push({k,title,...o});export const toast=Object.assign(f("plain"),{error:f("error"),success:f("success"),info:f("info"),dismiss(){}});export const Toaster=()=>null;`;

type Words = { [english: string]: string | Words };
/** `entry` is from the root of the repo. `said`: which of the words are the engine's own sentences, all of them unless it is given. The page's globals a file reads as it loads are there, and say nothing. */
export async function inBoth<T>(entry: string, words: Words, said: readonly string[] = Object.keys(words)): Promise<{ en: T; id: T }> {
  const dir = mkdtempSync(join(tmpdir(), "lc-lang-"));
  mkdirSync(join(dir, "id"));
  writeFileSync(join(dir, "id", "app.json"), JSON.stringify(words));
  writeFileSync(join(dir, "id", "not-words.json"), JSON.stringify({ same: readNots().same }));
  const w = wordsOf({ dir: join(dir, "id"), plain: join(app, "lang.ts"), parts: join(app, "lang-parts.ts"), said });
  const out = join(dir, "out.mjs");
  await build({
    stdin: { contents: `export * from ${JSON.stringify(join(ROOT, entry))};`, resolveDir: join(ROOT, "ui"), loader: "ts" },
    outfile: out, bundle: true, format: "esm", platform: "browser", jsx: "automatic", logLevel: "error",
    define: { "import.meta.env": '{"DEV":false}', "import.meta.glob": "Object", "process.env.NODE_ENV": '"production"' },
    alias: { "@liner": join(ROOT, "ui/src/liner"), "@contracts": join(ROOT, "contracts/src/index.ts") },
    loader: { ".css": "empty", ".svg": "text", ".png": "empty", ".woff2": "empty" }, external: ["virtual:dsh-platform"],
    plugins: [{
      name: "words",
      setup(b) {
        b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: join(a.resolveDir, a.path.slice(0, -4)), namespace: "raw" }));
        b.onLoad({ filter: /.*/, namespace: "raw" }, (a) => ({ contents: readFileSync(a.path, "utf8"), loader: "text" }));
        b.onLoad({ filter: /components\/toast\/toast\.tsx?$/ }, () => ({ contents: TOAST, loader: "js" }));
        b.onLoad({ filter: /\/(?:ui\/src|contracts\/src)\/.*\.tsx?$/ }, (a) => {
          const source = readFileSync(a.path, "utf8");
          return { contents: w.run(a.path, source) ?? source, loader: a.path.endsWith("x") ? "tsx" : "ts" };
        });
      },
    }],
  });
  page();
  const g = globalThis as { __LC_WORDS__?: unknown; __LC_SAID__?: unknown };
  const at = pathToFileURL(out).href;
  const en = (await import(`${at}?en`)) as T;
  g.__LC_SAID__ = w.said();
  g.__LC_WORDS__ = w.table();
  try {
    return { en, id: (await import(`${at}?id`)) as T };
  } finally {
    delete g.__LC_WORDS__;
    delete g.__LC_SAID__;
  }
}

/** As much of a page as the app's files ask of one while they load. */
export function page() {
  const g = globalThis as Record<string, unknown>;
  if (g.document) return;
  const nothing: unknown = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? function* () {} : k === "length" ? 0 : nothing), apply: () => nothing, construct: () => nothing as object, set: () => true, has: () => true });
  const kept = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: () => null, length: 0 };
  };
  Object.assign(g, { document: nothing, window: g, localStorage: kept(), sessionStorage: kept(), matchMedia: () => ({ matches: false, addEventListener() {} }), location: { search: "", href: "http://x/", protocol: "http:", origin: "http://x", pathname: "/" }, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true, requestAnimationFrame: () => 0 });
  for (const k of ["HTMLElement", "Element", "Node"]) g[k] ??= class {};
  for (const k of ["MutationObserver", "ResizeObserver", "IntersectionObserver"]) g[k] ??= class { observe() {} disconnect() {} };
  Object.defineProperty(g, "navigator", { value: { platform: "MacIntel", userAgent: "x", onLine: true }, configurable: true });
}
