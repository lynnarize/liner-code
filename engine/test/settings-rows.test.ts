/*
  Settings' rows (ui/src/app/settings/parts.tsx), drawn to HTML by React with the engine stood in for: a search leaves only the live rows that fit, each saying where
  it lives, a picture gives way, and a group found by its own words alone has one line to it; a setting that differs from the engine's default, and only
  that one, has the arrow that puts it back. Run with `node --test engine/test/settings-rows.test.ts`.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { defaultSettings } from "../src/store.ts";
import { fitter } from "../../ui/src/app/settings/places.ts";

const app = fileURLToPath(new URL("../../ui/src/app/", import.meta.url));
type Sent = { method: string; params: unknown };
type Drawn = { found: (fits: (w: string) => boolean) => string; page: () => string; setting: (keys: string, read: (s: never) => unknown, write?: (v: never) => object) => { value: unknown; back?: () => void; set: (v: unknown) => void }; AmountField: (p: object) => Drawing; KeyButton: (p: object) => Drawing; leaves: (e: object) => boolean };
type Drawing = { props: { children?: unknown; [k: string]: unknown } };
const world = { settings: { ...defaultSettings } as Record<string, unknown>, sent: [] as Sent[], hear: [] as (() => void)[] };
(globalThis as { __rows?: unknown }).__rows = world;

const drawn: Promise<Drawn> = (async () => {
  const stubs: Record<string, string> = {
    engine: `const w = globalThis.__rows; export const useEngine = (pick) => pick({ settings: w.settings }); export const rpc = (method, params) => { w.sent.push({ method, params }); return Promise.resolve(method === "settings.defaults" ? ${JSON.stringify(defaultSettings)} : {}); };`,
    ui: `import { createElement as h } from "react"; export const NamedSwitch = (p) => h("button", { role: "switch", "aria-label": p.name, "aria-checked": p.checked, disabled: p.disabled }); export const takeFocus = (el) => el?.focus(); export const Tag = (p) => h("i", null, p.children); export const Kbd = (p) => h("kbd", null, p.children);`,
    Select: `import { createElement as h } from "react"; export const Select = (p) => h("button", { className: "lc-sel", "aria-label": p.name + ": " + p.value, style: { width: p.width } });`,
    icons: `import { createElement as h } from "react"; export const I = new Proxy({}, { get: () => () => h("svg") });`,
    keymap: `export const bindingsOf = () => [{ key: "mod+n" }]; export const glyphs = () => ["N"]; export const COMMANDS = []; export const FIXED = []; export const onBindings = () => () => {}; export const readBindings = () => ({}); export const specOf = () => undefined;`,
    model: `export const plural = (n, w) => n + " " + w; export const dollars = Number;`,
    os: `export const macKeys = true; export const keys = (k) => k;`,
    toast: `export const toast = Object.assign(() => {}, { error() {} });`,
  };
  const out = await build({
    stdin: {
      contents: `import { createElement as h } from "react"; import { renderToStaticMarkup as html } from "react-dom/server"; import { ActionRow, OpenRow, Picture, Row, SearchIn, Section, SettingChoice, SettingSwitch } from "./parts.tsx"; import { useDefaults, useSetting } from "./defaults.ts"; export { AmountField } from "./Amount.tsx"; export { KeyButton, leaves } from "./Keyboard.tsx";
        const Page = () => h("div", null,
          h(Section, { title: "Storage", anchor: "storage" }, h(Picture, null, "the bar"), h(SettingSwitch, { title: "Keep the Mac awake", note: "Closing the lid still sleeps it.", words: "caffeine", keys: "keepAwake", read: (s) => s.keepAwake !== false }), h(ActionRow, { title: "Look", note: "Now.", action: "Again", onAct: () => {} })),
          h(Section, { title: "Updates", anchor: "updates" }, h(SettingChoice, { title: "Liner Code", note: "New versions of the app.", keys: "updateApp", read: (s) => s.updateApp ?? "auto", options: [{ value: "auto", label: "Automatic" }] })),
          h(Section, { title: "Archive", anchor: "archive" }, h(OpenRow, { title: "Put away", note: "Bring one back.", to: "@archive", onOpen: () => {} })));
        export const page = () => html(h(Page));
        export const found = (fits) => html(h(SearchIn, { value: { fits, page: "maintenance", place: "Maintenance", open: () => {} } }, h(Page)));
        export const setting = (keys, read, write) => { let got; const Ask = () => ((got = useSetting(keys, read, write)), null); html(h(Ask)); return got; };
        export const known = () => html(h(() => (useDefaults() ? "yes" : "no")));`,
      resolveDir: `${app}settings`,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "error",
    jsx: "automatic",
    alias: { "@contracts": fileURLToPath(new URL("../../contracts/src/index.ts", import.meta.url)) },
    // React's server render has no subscription, so the defaults are read as they stand: known from the start here.
    plugins: [{ name: "stubs", setup(b) {
      b.onResolve({ filter: /^\.\.\/(engine|ui|Select|icons|keymap|model|os)$/ }, (a) => ({ path: a.path.split("/").at(-1)!, namespace: "stub" }));
      b.onResolve({ filter: /^@liner\/components\/toast/ }, () => ({ path: "toast", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], loader: "js", resolveDir: app }));
      b.onLoad({ filter: /settings\/defaults\.ts$/ }, async (a) => ({ contents: (await import("node:fs")).readFileSync(a.path, "utf8").replace("let known: Settings | null = null;", `let known: Settings | null = ${JSON.stringify(defaultSettings)} as Settings;`).replace("useSyncExternalStore(listen, () => known)", "useSyncExternalStore(listen, () => known, () => known)"), loader: "ts" }));
    } }],
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(${JSON.stringify(import.meta.url)});` },
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`)) as Drawn;
})();

/** The names and lines of the rows in some HTML, one marked as a way to a group with ">". */
const rows = (html: string) => [...html.matchAll(/<div class="lc-st-row"( data-go="true")?[\s\S]*?<span class="lc-st-n">([^<]*)<\/span>[\s\S]*?<small[^>]*>([^<]*)<\/small>/g)].map((m) => `${m[1] ? "> " : ""}${m[2]} | ${m[3]}`);

test("A search leaves only the rows that fit, each live and saying where it lives, by its name, its line, its group, its place and the words it was given", async () => {
  const d = await drawn;
  assert.deepEqual(rows(d.found(fitter("awake"))).filter((r) => !r.startsWith(">")), ["Keep the Mac awake | Maintenance, Storage"]);
  assert.deepEqual(rows(d.found(fitter("lid closing"))).filter((r) => !r.startsWith(">")), ["Keep the Mac awake | Maintenance, Storage"], "by its line, in any order");
  assert.deepEqual(rows(d.found(fitter("caffeine"))), ["Keep the Mac awake | Maintenance, Storage"]);
  assert.match(d.found(fitter("caffeine")), /role="switch" aria-label="Keep the Mac awake" aria-checked="true"/, "it is the switch itself");
  assert.equal(rows(d.found(fitter("maintenance"))).filter((r) => !r.startsWith(">")).length, 4, "a place's name finds all it holds");
  assert.deepEqual(rows(d.found(fitter("zzzz"))), []);
  // The row that opens a page inside is found by that page's own words (places.ts), so the page needs no line of its own.
  assert.ok(rows(d.found(fitter("delete for good"))).includes("Put away | Maintenance, Archive"));
});

test("A picture and the groups' names give way to a search, and a group found by its own words alone has one line that goes to it", async () => {
  const d = await drawn;
  const html = d.found(fitter("worktree"));
  assert.ok(!html.includes("the bar") && !html.includes("<h2"));
  assert.deepEqual(rows(html), ["> Storage | Maintenance"]);
  assert.match(d.page(), /<h2 data-title="Storage">Storage<\/h2>/);
  assert.match(d.page(), /the bar/);
});

test("A setting that differs from the engine's default has the arrow that puts it back, and one set to what the default already is has none", async () => {
  const d = await drawn;
  const arrows = () => [...d.page().matchAll(/aria-label="(Put [^"]+ back)"/g)].map((m) => m[1]);
  world.settings = { ...defaultSettings };
  assert.deepEqual(arrows(), []);
  world.settings = { ...defaultSettings, keepAwake: true, updateApp: "auto" };
  assert.deepEqual(arrows(), [], "turned off and on again it is as it came");
  world.settings = { ...defaultSettings, keepAwake: false };
  assert.deepEqual(arrows(), ["Put Keep the Mac awake back"]);
});

test("Putting one setting back unsets it at the engine, and one kept with others in the same setting goes back alone", async () => {
  const d = await drawn;
  world.settings = { ...defaultSettings, keepAwake: false, cleanup: { merged: true, deleted: true } };
  world.sent.length = 0;
  d.setting("keepAwake", (s: Record<string, unknown>) => s.keepAwake !== false).back!();
  assert.deepEqual(world.sent.at(-1), { method: "settings.restore", params: { keys: ["keepAwake"] } });
  const rule = d.setting("cleanup", ((s: { cleanup?: { merged?: boolean } }) => s.cleanup?.merged === true) as never, ((on: boolean) => ({ cleanup: { ...(world.settings.cleanup as object), merged: on } })) as never);
  assert.equal(rule.value, true);
  rule.back!();
  assert.deepEqual(world.sent.at(-1), { method: "settings.save", params: { cleanup: { merged: false, deleted: true } } }, "the other rule was put back with it");
});

test("A row's list is a box 196 wide, and a small button says what it does and to what", async () => {
  const html = (await drawn).page();
  assert.match(html, /class="lc-sel" aria-label="Liner Code: auto" style="width:196px"/);
  assert.match(html, /aria-label="Again: Look"/);
});

/** Every element in what a component gives back, the first that fits. */
const find = (el: unknown, fits: (x: Drawing) => boolean): Drawing | undefined => {
  if (Array.isArray(el)) return el.map((x) => find(x, fits)).find(Boolean);
  const x = el as Drawing | null;
  return !x?.props ? undefined : fits(x) ? x : find(x.props.children, fits);
};

test("An amount of your own takes the old one's place: its field opens with what it holds picked, so 20 typed over $5 is $20 and not $520", async () => {
  const kept: string[] = [];
  const input = find((await drawn).AmountField({ name: "Session limit", value: 5, onKeep: (v: string) => kept.push(v), onLeave: () => kept.push("left") }), (x) => x.props.inputMode === "decimal")!;
  assert.equal(input.props.defaultValue, 5);
  const did: string[] = [];
  (input.props.ref as (el: object) => void)({ focus: () => did.push("focus"), select: () => did.push("select") });
  assert.deepEqual(did, ["focus", "select"]);
  (input.props.onKeyDown as (e: object) => void)({ key: "Escape", preventDefault() {} });
  assert.deepEqual(kept, ["left"], "Escape kept what was typed");
});

test("New keys are heard only from a press on the keys themselves, never from their row, and no more once the button is left", async () => {
  const d = await drawn;
  const did: string[] = [];
  const button = d.KeyButton({ k: { recording: "new", record: (id: string) => did.push(`record ${id}`), stop: (id: string) => did.push(`stop ${id}`) }, id: "new", label: "New session" });
  // `data-row` is what a press on a row works (parts.tsx WORKS).
  assert.equal(button.props["data-row"], undefined);
  (button.props.onClick as () => void)();
  (button.props.onBlur as () => void)();
  assert.deepEqual(did, ["record new", "stop new"]);
  // Tab goes on, as from any button; Tab with a key held can still be a shortcut.
  assert.ok(d.leaves({ key: "Tab" }) && !d.leaves({ key: "Tab", ctrlKey: true }) && !d.leaves({ key: "n", metaKey: true }));
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(`${app}settings/Keyboard.tsx`, "utf8");
  assert.match(page, /if \(leaves\(e\)\) return setRecording\(null\);\s*e\.preventDefault\(\);/);
  assert.match(page, /closest\("\.lc-kb-rec\[data-on\]"\)\) && setRecording\(null\)\);/, "a press elsewhere leaves it on");
});

test("A row's one line is read out with its control, whatever the control is, and one with a description of its own keeps it", async () => {
  const { tieLine } = await import("../../ui/src/app/settings/tie-line.ts");
  const control = (own?: string) => {
    const at = new Map(own ? [["aria-describedby", own]] : []);
    return { at, getAttribute: (n: string) => at.get(n) ?? null, setAttribute: (n: string, v: string) => void at.set(n, v), removeAttribute: (n: string) => void at.delete(n) };
  };
  const [a, own] = [control(), control("mine")];
  const box = { querySelectorAll: () => [a, own] };
  tieLine(box, "line", true);
  assert.deepEqual([a.at.get("aria-describedby"), own.at.get("aria-describedby")], ["line", "mine"]);
  tieLine(box, "line", false);
  assert.deepEqual([a.at.has("aria-describedby"), own.at.get("aria-describedby")], [false, "mine"], "it points at a line that is gone");
  // Every row has its line under an id, and does the tying itself.
  const html = (await drawn).page();
  const lines = [...html.matchAll(/<small id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(lines.length, 4);
  assert.equal(new Set(lines).size, 4);
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync(`${app}settings/parts.tsx`, "utf8"), /useLayoutEffect\(\(\) => tieLine\(box\.current, said, Boolean\(line\)\)\);/);
});

test("Under a search a row says where it lives, for Enter to go there", async () => {
  assert.match((await drawn).found(fitter("caffeine")), /<div class="lc-st-row" data-place="maintenance" data-at="storage">/);
  assert.doesNotMatch((await drawn).page(), /data-place/);
});
