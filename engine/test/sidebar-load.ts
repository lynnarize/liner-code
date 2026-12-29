/*
  For tests of Code's list of sessions: the list itself (ui/src/app/Sidebar.tsx SessionList), built as the app is and drawn to HTML
  by React from the sessions a test gives, so a test holds what a row shows and not how its source is spelled. React's server render
  has no subscriptions, so a store is read as it stands, and every row is near the view: nothing scrolls here.
*/
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { Thread } from "../../contracts/src/index.ts";
import { emptyUsage } from "../../contracts/src/index.ts";
import { ROOT } from "../../ui/lang/dictionary.ts";
import { page } from "./lang-load.ts";

const app = join(ROOT, "ui/src/app");
type State = Record<string, unknown>;
type Built = { state: () => State; draw: (props: object) => string; looks: { set: (place: "code", look: object) => void } };

/** A line put in for another, and an error when the source no longer has it: a test that drew something else would pass for nothing. */
const swap = (path: string, from: string, to: string) => {
  const source = readFileSync(path, "utf8");
  if (source.split(from).length !== 2) throw new Error(`${path} no longer has: ${from}`);
  return source.replace(from, to);
};

let built: Promise<Built> | undefined;
async function load(): Promise<Built> {
  page();
  (globalThis as { __LINER__?: unknown }).__LINER__ = { base: "http://x", token: "t", machine: "This Mac" };
  const dir = mkdtempSync(join(tmpdir(), "lc-side-"));
  const out = join(dir, "side.mjs");
  await build({
    stdin: {
      contents: `import { createElement as h } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { SessionList } from "./Sidebar.tsx"; import { getState } from "./engine.ts"; export { looks } from "./ViewMenu.tsx"; export const state = getState; export const draw = (p) => renderToStaticMarkup(h(SessionList, p));`,
      resolveDir: app, loader: "tsx",
    },
    outfile: out, bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "error",
    define: { "import.meta.env": '{"DEV":false}', "import.meta.glob": "Object" },
    alias: { "@liner": join(ROOT, "ui/src/liner"), "@contracts": join(ROOT, "contracts/src/index.ts") },
    loader: { ".css": "empty", ".svg": "text", ".png": "empty", ".jpg": "empty", ".webp": "empty", ".woff2": "empty" }, external: ["virtual:dsh-platform"],
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(${JSON.stringify(join(ROOT, "ui/package.json"))});` },
    plugins: [{
      name: "list",
      setup(b) {
        b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: a.path, namespace: "raw" }));
        b.onLoad({ filter: /.*/, namespace: "raw" }, () => ({ contents: "", loader: "text" }));
        b.onResolve({ filter: /^react$/ }, (a) => (a.importer.includes("node_modules") || a.namespace === "still" ? undefined : { path: "react", namespace: "still" }));
        b.onLoad({ filter: /.*/, namespace: "still" }, () => ({ contents: `module.exports = { ...require("react"), useSyncExternalStore: (_hear, get) => get() };`, loader: "js", resolveDir: join(ROOT, "ui") }));
        b.onLoad({ filter: /app\/Sidebar\.tsx$/ }, (a) => ({ contents: swap(a.path, "\nfunction SessionList(", "\nexport function SessionList("), loader: "tsx" }));
        b.onLoad({ filter: /app\/near-rows\.ts$/ }, (a) => ({ contents: swap(a.path, "is: (id: string) => near.has(id),", "is: (_id: string) => true,"), loader: "ts" }));
      },
    }],
  });
  try {
    return (await import(pathToFileURL(out).href)) as Built;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A part from where it begins to the end of its own <div>, without what stands after it. */
function whole(html: string): string {
  let deep = 0;
  for (const m of html.matchAll(/<(\/?)div\b/g)) if ((deep += m[1] ? -1 : 1) === 0) return html.slice(0, m.index + "</div>".length);
  return html;
}

/** A session that rests, with what a test says of it. */
export const session = (id: string, more: Partial<Thread> = {}): Thread => ({ id, projectId: "p", title: id, agent: "@claude:claude-opus-5-5", status: "done", access: "edits", turns: 1, usage: emptyUsage(), createdAt: 1, updatedAt: Date.now(), ...more });

/**
  The list as it is drawn with `state` in the app's store and `kept` in localStorage ("lc:sb-group" for its folders, "lc:sb-list" for its place).
  `look`: its rows Compact, or with some of their parts off (view-settings.ts). `rows`: each session's row by its id. `parts`: a list's sections, by the name a screen reader hears, with the ids in each.
*/
export async function drawList(state: State, kept: Record<string, string> = {}, look: object = {}): Promise<{ html: string; rows: Record<string, string>; parts: Record<string, string[]> }> {
  const app = await (built ??= load());
  Object.assign(app.state(), { projects: [{ id: "p", name: "foreshore", path: "/p", git: true, createdAt: 1 }], items: {}, bots: [], ...state });
  const none = () => {};
  for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v);
  app.looks.set("code", { compact: false, hid: [], ...look });
  try {
    const html = app.draw({ current: null, onOpen: none, onNew: none, onBeside: none, onPutAway: none, onCarryOn: none, make: { on: false, onClick: none } });
    const ids = (s: string) => [...s.matchAll(/ data-row="([^"]+)"/g)].map((m) => m[1]);
    const rows = Object.fromEntries(html.split(/(?=<div data-row=")/).slice(1).map((r) => [ids(r)[0], whole(r)]));
    return { html, rows, parts: Object.fromEntries(html.split(/(?=<section )/).slice(1).map((s) => [/aria-label="([^"]*)"/.exec(s)?.[1] ?? "", ids(s)])) };
  } finally {
    for (const k of Object.keys(kept)) localStorage.removeItem(k);
  }
}
