/*
  The app's parts for a session on another computer, built as the app is and drawn to HTML by React from the app's own store, so a test holds what
  a person sees of what the engine really sends: the card over a session that stopped (StopCard.tsx useStopCard) and the chip in its box
  (mirror.tsx MirrorChip). What each computer can run is what the test gives (EnvModel.tsx `said`): React's server render has no effects to ask
  with. Not a test file itself.
*/
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { EnvTools, Thread } from "../../contracts/src/index.ts";
import { ROOT } from "../../ui/lang/dictionary.ts";
import { page } from "./lang-load.ts";
import { tmpdir } from "./temp.ts";

const app = join(ROOT, "ui/src/app");
type Drawn = { state: () => Record<string, unknown>; card: (t: Thread) => string; chip: (t: Thread) => string; pickNext: (t: Thread, ref: string) => void };
/** What each computer can run, by its id, as environments.agents would answer. */
export const tools = ((globalThis as { __envTools?: Record<string, EnvTools> }).__envTools ??= {});

let built: Promise<Drawn> | undefined;
export const drawn = () => (built ??= load());
async function load(): Promise<Drawn> {
  page();
  (globalThis as { __LINER__?: unknown }).__LINER__ = { base: "http://x", token: "t", machine: "This Mac" };
  const dir = mkdtempSync(join(tmpdir(), "lc-cloud-ui-"));
  const out = join(dir, "draw.mjs");
  const LIST = "let said: Record<string, EnvTools> = {};";
  await build({
    stdin: {
      contents: `import { createElement as h } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { StopCard, useStopCard } from "./StopCard.tsx"; import { MirrorChip } from "./mirror.tsx"; import { getState } from "./engine.ts";
        const Card = ({ t }) => { const c = useStopCard(t); return c ? h(StopCard, { thread: t, card: c }) : null; };
        export { pickNext } from "./cloud-models.ts"; export const state = getState; export const card = (t) => renderToStaticMarkup(h(Card, { t })); export const chip = (t) => renderToStaticMarkup(h(MirrorChip, { thread: t, align: "end" }));`,
      resolveDir: app, loader: "tsx",
    },
    outfile: out, bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "error",
    define: { "import.meta.env": '{"DEV":false}', "import.meta.glob": "Object" },
    alias: { "@liner": join(ROOT, "ui/src/liner"), "@contracts": join(ROOT, "contracts/src/index.ts") },
    loader: { ".css": "empty", ".svg": "text", ".png": "empty", ".jpg": "empty", ".webp": "empty", ".woff2": "empty" }, external: ["virtual:dsh-platform"],
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(${JSON.stringify(join(ROOT, "ui/package.json"))});` },
    plugins: [{
      name: "draw",
      setup(b) {
        b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: a.path, namespace: "raw" }));
        b.onLoad({ filter: /.*/, namespace: "raw" }, () => ({ contents: "", loader: "text" }));
        // Server rendering has no subscriptions: a store is read as it stands.
        b.onResolve({ filter: /^react$/ }, (a) => (a.importer.includes("node_modules") || a.namespace === "still" ? undefined : { path: "react", namespace: "still" }));
        b.onLoad({ filter: /.*/, namespace: "still" }, () => ({ contents: `module.exports = { ...require("react"), useSyncExternalStore: (_hear, get) => get() };`, loader: "js", resolveDir: join(ROOT, "ui") }));
        b.onLoad({ filter: /app\/EnvModel\.tsx$/ }, (a) => {
          const source = readFileSync(a.path, "utf8");
          if (!source.includes(LIST)) throw new Error(`${a.path} no longer has: ${LIST}`);
          return { contents: source.replace(LIST, "let said: Record<string, EnvTools> = (globalThis as any).__envTools;"), loader: "tsx" };
        });
      },
    }],
  });
  try {
    return (await import(pathToFileURL(out).href)) as Drawn;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
