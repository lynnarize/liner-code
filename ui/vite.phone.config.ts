/*
  The phone's page (phone.html, src/phone/) as a build of its own, dist-phone: it is no part of the app, and is answered by the computer the
  bots live on (engine/src/phone/door.ts), which gets it with its engine (stageServer in engine/src/servers.ts). One HTML file, and beside it
  only files with a hash in their name, as the door lets a phone keep those for a year. The door's rule for the page is that only its own
  files run, so nothing here may be written into the HTML, and nothing is asked of anywhere else.
*/
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { LEFT, readDictionary, shelve } from "./lang/dictionary.ts";
import { bare, parse, piecesOf } from "./lang/pieces.ts";
import { readSites, wrap } from "./lang/transform.ts";
import { isWeightTable, keepWeights } from "./phosphor-weights.ts";

const UI = dirname(fileURLToPath(import.meta.url));
const REPO = join(UI, "..");
const slash = (p: string) => p.split(sep).join("/");
const WORDS = "virtual:phone-words";

/** The files of the page's own whose words are shown, from the root of the repo. The app's few it draws with (faces, dates) have none on this page. */
const own = () => readdirSync(join(UI, "src/phone")).filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".d.ts")).map((f) => `ui/src/phone/${f}`);

/**
  The page's words in Indonesian, by the app's own dictionary and its own way of putting them in (lang/transform.ts), with one difference:
  only this page's words go along, as a file that is loaded where they are needed. All of the app's would be many times the page.
*/
function phoneWords(dir = process.env.LINER_WORDS_DIR || undefined): Plugin {
  const d = readDictionary(dir);
  const shelf = shelve(d);
  const sites = readSites();
  return {
    name: "phone-words",
    enforce: "pre",
    resolveId: (id) => (id === WORDS ? `\0${WORDS}` : null),
    load(id) {
      if (id !== `\0${WORDS}`) return null;
      const said = new Set(own().flatMap((f) => piecesOf(parse(f, readFileSync(join(REPO, f), "utf8")), LEFT[f]).map((s) => bare(s.key))));
      // Out of the whole table, so which of several translations a number means stays the same.
      const table = Object.fromEntries(Object.entries(shelf.table).filter(([k]) => said.has(k.split("\u0001")[0])));
      return `export const put=()=>{globalThis.__LC_WORDS__=JSON.parse(${JSON.stringify(JSON.stringify(table))});};`;
    },
    transform(code, id) {
      const path = slash(relative(REPO, id));
      if (!/^ui\/src\/phone\/.*\.tsx?$/.test(path)) return null;
      const out = wrap(path, code, d, shelf, { plain: "../app/lang.ts", parts: "../app/lang-parts.ts" }, sites);
      // No map: lines are where they were.
      return out === null ? null : { code: out, map: null };
    },
  };
}

/** Phosphor's icons with only the weights the app draws (phosphor-weights.ts). */
const phosphorWeights = (): Plugin => ({ name: "phosphor-weights", apply: "build", transform: (code, id) => (isWeightTable(id) ? { code: keepWeights(code), map: null } : null) });

export default defineConfig({
  root: UI,
  plugins: [phoneWords(), react(), phosphorWeights()],
  base: "./",
  // Under npm run dev this page isn't served: it needs the door, whose address is /p/ (engine/src/phone/door.ts).
  server: { port: 5180, strictPort: true },
  build: {
    outDir: process.env.LINER_PHONE_OUT || "dist-phone",
    emptyOutDir: true,
    // Safari 16.4 and Chrome 111, both of early 2023, have all that is used here.
    target: ["safari16.4", "chrome111"],
    // A small file written into another one as data: would be a style's or a script's own, and the door lets a picture alone be that.
    assetsInlineLimit: 0,
    // Its helper for old browsers asks for nothing the others don't do by themselves.
    modulePreload: { polyfill: false },
    reportCompressedSize: false,
    rollupOptions: { input: join(UI, "phone.html"), treeshake: { manualPureFunctions: ["__t", "__tt", "__tn", "__tj", "__tjn"] } },
  },
});
