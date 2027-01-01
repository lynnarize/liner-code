/*
  An API service's models in Settings › Agent tools: found by asking the service (ui/src/app/settings/ModelScan.tsx, model-picks.ts), ticked, and saved
  on the endpoint as it is at that moment (endpoint-saves.ts). The list and the page that adds a service are drawn to HTML by React with the
  engine stood in for. Run with `node --test engine/test/settings-models.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { Endpoint, Settings, ToolCheck, ToolCheckRow } from "../../contracts/src/index.ts";
import { endpointModels } from "../src/providers/endpoint.ts";
import { endpointSaver } from "../../ui/src/app/settings/endpoint-saves.ts";
import { checkedSince, sinceKey } from "../../ui/src/app/settings/key-checks.ts";
import { hasNoList, rowsOfPicks, stillAsked, typedIds, withAsked } from "../../ui/src/app/settings/model-picks.ts";

const app = fileURLToPath(new URL("../../ui/src/app/", import.meta.url));
const ui = (file: string) => readFileSync(`${app}${file}`, "utf8");

test("The models you have come first and ticking moves no row: one taken away stays where it was, one you typed comes on top, and only a new scan sorts them again", () => {
  const listed = ["a", "b", "c", "d"];
  const first = rowsOfPicks(null, ["c", "own"], listed);
  assert.deepEqual(first.ids, ["c", "own", "a", "b", "d"]);
  assert.deepEqual(rowsOfPicks(first, ["c", "own", "b"], listed).ids, first.ids, "a ticked row jumped away from under the pointer");
  const less = rowsOfPicks(first, ["c"], listed);
  assert.deepEqual(less.ids, first.ids, "a model of your own, taken away, can't be ticked again");
  assert.deepEqual(rowsOfPicks(less, ["c", "new-one"], listed).ids, ["new-one", ...first.ids]);
  assert.deepEqual(rowsOfPicks(less, ["b", "c"], [...listed]).ids, ["b", "c", "a", "d"], "a new scan doesn't put yours first");
  assert.deepEqual(rowsOfPicks(null, ["x"], null).ids, ["x"], "with no scan yet, the ones you have");
});

test("What is typed is one model or several, each once", () => {
  assert.deepEqual(typedIds("  accounts/fireworks/models/glm-5p3 "), ["accounts/fireworks/models/glm-5p3"]);
  assert.deepEqual(typedIds("a, b\nc  a"), ["a", "b", "c"]);
  assert.deepEqual(typedIds("  "), []);
});

test("A tick shows at once over what is saved, and is let go as soon as what is saved says the same", () => {
  const asked = { b: true, a: false };
  assert.deepEqual(withAsked(["a", "c"], asked), ["c", "b"]);
  assert.deepEqual(stillAsked(["a", "c"], asked), asked);
  assert.deepEqual(stillAsked(["a", "c", "b"], asked), { a: false }, "only the one not saved yet stays");
  assert.deepEqual(stillAsked(["c", "b"], asked), {});
});

test("A service that has no list is told from one that refuses the key, by the engine's own words", async () => {
  const server = createServer((q, r) => void r.writeHead(q.url!.startsWith("/bad") ? 401 : 404).end("{}"));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const said = (path: string) => endpointModels(`${at}/${path}`, "chat").then(() => "", (e: Error) => e.message);
    assert.equal(hasNoList(await said("none/v1")), true, "its models would have to be scanned for again and again");
    assert.equal(hasNoList(await said("bad/v1")), false, "a refused key is no reason to type ids");
  } finally {
    server.close();
  }
});

test("Two ticks in a row are both saved, on the endpoint as it is by then: what a scan wrote on it meanwhile stays, and so does another endpoint added since", async () => {
  const one = { id: "api-x", label: "X", url: "http://x", protocol: "chat", models: ["a"] } as Endpoint;
  let engine = { endpoints: [one] } as unknown as Settings;
  // The window hears of a save a moment after the answer to it, as over the engine's stream.
  let window_ = engine;
  const saver = endpointSaver(() => window_, async (endpoints) => {
    engine = { ...engine, endpoints };
    const now = engine;
    setTimeout(() => (window_ = now), 5);
    return now;
  });
  const tick = (m: string) => saver((all) => all.map((e) => (e.id === "api-x" ? { ...e, models: [...e.models, m] } : e)));
  // The scan's sizes, and another window's endpoint, after the page was drawn.
  window_ = engine = { ...engine, endpoints: [{ ...one, limits: { a: { context: 128000 } } }, { ...one, id: "api-y" }] } as Settings;
  await Promise.all([tick("b"), tick("c")]);
  assert.deepEqual(engine.endpoints!.map((e) => [e.id, e.models, e.limits]), [["api-x", ["a", "b", "c"], { a: { context: 128000 } }], ["api-y", ["a"], undefined]]);
  await new Promise((r) => setTimeout(r, 10));
  await tick("d");
  assert.deepEqual(engine.endpoints![0].models, ["a", "b", "c", "d"]);
  // One that fails is said, and doesn't hold up the next.
  let fails = true;
  const shaky = endpointSaver(() => window_, async (endpoints) => (fails ? Promise.reject(new Error("no")) : (engine = { ...engine, endpoints })));
  const bad = shaky((all) => all);
  fails = false;
  await bad.catch(() => {});
  await shaky((all) => all.slice(0, 1));
  assert.equal(engine.endpoints!.length, 1);
});

/* ---------- a new key ---------- */

const check = (id: string, tier: 1 | 2 | 3, began: number, took: number, detail?: string): ToolCheck => ({ id, label: id, tier, state: detail ? "failed" : "passed", detail, at: began + took, seconds: Math.round(took / 100) / 10 });
const rowOf = (...checks: ToolCheck[]): ToolCheckRow => ({ tool: "opencode.api-x", label: "X", kind: "endpoint", checks });

test("What was asked with the old key goes with it, the first checks and a test message that failed, and whether the tool keeps to the levels stays", () => {
  const row = rowOf(check("models", 1, 1000, 300, "answered 401"), check("levels", 2, 1000, 900), check("reply", 3, 1500, 800, "answered 401"));
  assert.deepEqual(sinceKey(row, 5000).checks.map((c) => c.id), ["levels"]);
  assert.deepEqual(sinceKey(row, undefined), row, "a service whose key wasn't touched keeps all it was told");
  // One that ended after the key was saved but began before it was made with the old one.
  assert.deepEqual(sinceKey(rowOf(check("models", 1, 4000, 3000, "answered 401")), 5000).checks, []);
  assert.deepEqual(sinceKey(rowOf(check("models", 1, 5001, 149)), 5000).checks.length, 1, "a check made at once with the new key isn't taken for an old one by its rounded seconds");
});

test("After a new key the old key's refusal is never taken, though the engine still gives it to whoever asks for seconds, and a key refused again says so of itself", async () => {
  // As engine/src/doctor.ts shares a check: one under way, and for five seconds after it, answers everyone.
  const world = (took: number) => {
    let now = 10_000;
    let key = "old";
    let asks = 0;
    let had: { ends: number; row: ToolCheckRow } | undefined;
    const ask = async () => {
      if (!had || now >= had.ends + 5000) (asks++, (had = { ends: now + took, row: rowOf(check("models", 1, now, took, key === "good" ? undefined : `${key} was refused`)) }));
      now = Math.max(now, had.ends);
      return [had.row];
    };
    return { ask, wait: async (ms: number) => void (now += ms), save: (k: string) => ((key = k), now), pass: (ms: number) => (now += ms), asks: () => asks };
  };
  const said = (rows?: ToolCheckRow[]) => rows?.[0].checks.map((c) => c.detail ?? c.state);
  for (const took of [40, 1800]) {
    const w = world(took);
    void w.ask();
    w.pass(200);
    assert.deepEqual(said(await checkedSince(w.save("good"), w.ask, () => true, w.wait)), ["passed"], "a good key is said to be refused");
    assert.equal(w.asks(), 2, "waiting for the new answer asks the service over and over");
    // Pasted again as soon as the answer was read: that one is still given out for the old key.
    w.pass(700);
    assert.deepEqual(said(await checkedSince(w.save("worse"), w.ask, () => true, w.wait)), ["worse was refused"]);
  }
  // Another key saved meanwhile: the first one's answer is nobody's.
  const w = world(40);
  assert.equal(await checkedSince(w.save("good"), w.ask, () => false, w.wait), undefined);
});

/* ---------- drawn ---------- */

type Props = Record<string, unknown>;
const drawn: Promise<{ scan: (p: Props) => string; key: (p: Props, keys: string[]) => string; sayOf: (p: object, row?: object, plan?: string, keyed?: boolean) => { line: string; bad?: boolean } }> = (async () => {
  const stubs: Record<string, string> = {
    engine: `export class RpcError extends Error {} export const getState = () => ({ settings: {} }); export const rpc = () => Promise.resolve({}); export const useEngine = (pick) => pick({ settings: {}, keys: globalThis.__keys ?? [], providers: [], limits: [], projects: [] });`,
    ui: `import { createElement as h } from "react"; const all = (p) => h("div", { "data-open": String(p.open ?? true), className: p.className }, p.open === false ? null : p.children); export const Unfold = all; export const UnfoldRows = all; export const NamedSwitch = () => null; export const takeFocus = () => {}; export const LookAgain = () => null; export const Tag = () => null; export const useConfirm = () => ({ asked: false, press() {} });`,
    Select: `export const Select = () => null;`,
    icons: `import { createElement as h } from "react"; export const I = new Proxy({}, { get: () => () => h("svg") }); export const ModelMark = () => h("svg"); export const StepMark = () => null;`,
    model: `export const levelName = (l) => l.charAt(0).toUpperCase() + l.slice(1); export const accessOf = () => ({ label: "" }); export const makerName = () => ""; export const markOf = (x) => x; export const plural = (n, w) => n + " " + w; export const since = () => "";`,
    os: `export const here = "this Mac"; export const keyStore = () => "the keychain"; export const windows = false;`,
    bridge: `export const bridge = {};`,
    services: `export const SERVICES = [];`,
    toast: `export const toast = Object.assign(() => {}, { error() {}, success() {} });`,
  };
  const out = await build({
    stdin: {
      contents: `import { createElement as h } from "react"; import { renderToStaticMarkup as html } from "react-dom/server"; import { ModelScan } from "./ModelScan.tsx"; import { EndpointKey, sayOf } from "./AgentTools.tsx"; export { sayOf };
        export const scan = (p) => html(h(ModelScan, { title: "Find more models", whose: "Fireworks", mark: "opencode.api-fireworks", onScan() {}, onTick() {}, onType() {}, have: [], ...p }));
        export const key = (p, keys) => { globalThis.__keys = keys; return html(h(EndpointKey, p)); };`,
      resolveDir: `${app}settings`,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "error",
    jsx: "automatic",
    loader: { ".css": "empty" },
    alias: { "@contracts": fileURLToPath(new URL("../../contracts/src/index.ts", import.meta.url)) },
    plugins: [{ name: "stubs", setup(b) {
      b.onResolve({ filter: /^\.\.\/(engine|ui|Select|icons|model|os|bridge|services)$/ }, (a) => ({ path: a.path.split("/").at(-1)!, namespace: "stub" }));
      b.onResolve({ filter: /^@liner\/components\/toast/ }, () => ({ path: "toast", namespace: "stub" }));
      b.onResolve({ filter: /design\/Pictures/ }, () => ({ path: "services", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], loader: "js", resolveDir: app }));
      b.onLoad({ filter: /settings\/AgentTools\.tsx$/ }, (a) => ({ contents: readFileSync(a.path, "utf8").replace("function EndpointKey(", "export function EndpointKey(").replace("function sayOf(", "export function sayOf("), loader: "tsx" }));
    } }],
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(${JSON.stringify(import.meta.url)});` },
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
})();

const NOT_YET = { busy: false, ids: null };
const ticks = (html: string) => [...html.matchAll(/role="checkbox"[^>]*aria-checked="(true|false)"([^>]*)>[\s\S]*?<b>([^<]*)<\/b>(?:<small>([^<]*)<\/small>)?/g)].map((m) => [m[3], m[1] === "true", ...(m[4] ? [m[4]] : []), ...(/aria-disabled="true"/.test(m[2]) ? ["held"] : [])]);

test("Before a scan there is one row with one button; after it the row says how many there are and each is a tick, yours first, by the name people know with its long id beside it", async () => {
  const { scan } = await drawn;
  const before = scan({ scan: NOT_YET, have: ["accounts/fireworks/models/glm-5p3"] });
  assert.match(before, /See what Fireworks has\./);
  assert.equal(before.match(/<button/g)!.length, 1);
  assert.match(before, />Scan<\/button>/);
  assert.match(scan({ scan: { ...NOT_YET, busy: true } }), /disabled=""[^>]*>Scanning<\/button>/);
  const after = scan({ scan: { shown: true, busy: false, ids: ["plain-id", "accounts/fireworks/models/glm-5p3"] }, have: ["accounts/fireworks/models/glm-5p3"], only: "accounts/fireworks/models/glm-5p3" });
  assert.match(after, /It lists 2 models\./);
  assert.match(scan({ scan: { busy: false, ids: ["a"] } }), /It lists 1 model\./);
  assert.match(after, />Scan again<\/button>/);
  assert.deepEqual(ticks(after), [["GLM 5.3", true, "accounts/fireworks/models/glm-5p3", "held"], ["plain-id", false]]);
  assert.match(after, /title="It needs one model\. Tick another first\."/, "the last model can't be taken away and doesn't say why");
  // One way to type one, last and quiet: no second Add and no Done.
  assert.equal(after.match(/Type a model id/g)!.length, 1);
  assert.doesNotMatch(after, />(?:Add|Done)<\/button>|<input/);
});

test("Each model of a scan says the effort levels it takes there, and one whose levels aren't known says nothing of them", async () => {
  const { scan } = await drawn;
  const efforts = { "accounts/fireworks/models/glm-5p4": [{ id: "low", label: "Low" }, { id: "high", label: "High" }, { id: "max", label: "Max" }], "accounts/fireworks/models/hy4p1-flash": [{ id: "none", label: "none" }, { id: "high", label: "High" }] };
  const html = scan({ scan: { shown: true, busy: false, ids: [...Object.keys(efforts), "plain-id"], efforts } });
  assert.deepEqual([...html.matchAll(/<b>([^<]*)<\/b>(?:<small>[^<]*<\/small>)?(?:<span class="lc-picks-lv"[^>]*>([^<]*)<\/span>)?/g)].map((m) => [m[1], m[2]]).slice(-3), [["GLM 5.4", "Low, High, Max"], ["Hy4.1 Flash", "None, High"], ["plain-id", undefined]]);
});

test("From eight models up the list has a field to find one in, and not before", async () => {
  const { scan } = await drawn;
  const many = (n: number) => scan({ scan: { shown: true, busy: false, ids: Array.from({ length: n }, (_, i) => `m-${i}`) } });
  assert.doesNotMatch(many(7), /Find a model/);
  assert.match(many(8), /placeholder="Find a model" aria-label="Find a model of Fireworks"/);
  assert.equal(ticks(many(400)).length, 400);
});

test("A scan that fails says why in the row itself, and a service with no list has the field to type in open", async () => {
  const { scan } = await drawn;
  const refused = scan({ scan: { ...NOT_YET, shown: true, bad: "api.fireworks.ai answered 401: check the key.", none: false } });
  assert.match(refused, /role="alert" data-tone="warn">api\.fireworks\.ai answered 401: check the key\.</);
  assert.match(refused, /Type a model id/);
  assert.doesNotMatch(refused, /<input/);
  for (const none of [{ shown: true, busy: false, ids: [], none: true }, { ...NOT_YET, shown: true, bad: "x answered 404: it doesn't list its models, so type them.", none: true }]) assert.match(scan({ scan: none }), /<input[^>]*aria-label="Model id"/);
  assert.match(scan({ scan: { busy: false, ids: [], none: true } }), /It doesn’t list its models\./);
});

test("A service's page says whether it has a key, or what is wrong with it, with one button for a new one", async () => {
  const { key } = await drawn;
  const e = { id: "api-fireworks", label: "Fireworks" };
  const line = (html: string) => /<small[^>]*>(?:<span[^>]*>)?([^<]*)/.exec(html)![1];
  const button = (html: string) => [...html.matchAll(/<button[^>]*aria-label="([^"]*)"[^>]*>([^<]*)</g)].map((m) => `${m[1]} | ${m[2]}`);
  const none = key({ e, p: { signedIn: true } }, []);
  assert.deepEqual([line(none), ...button(none)], ["None.", "Add a key for Fireworks | Add"]);
  const saved = key({ e, p: { signedIn: true } }, ["endpoint.api-fireworks"]);
  assert.deepEqual([line(saved), ...button(saved)], ["Saved.", "Replace the key for Fireworks | Replace"]);
  const shut = key({ e, p: { signedIn: false, detail: "Its key couldn't be opened after an update. Paste it again." } }, []);
  assert.equal(line(shut), "Its key couldn&#x27;t be opened after an update. Paste it again.");
  assert.equal(line(key({ e, p: { signedIn: false, detail: "Its key couldn't be opened after an update. Paste it again." }, trying: true }, ["endpoint.api-fireworks"])), "Saved.", "the new key is said to be shut like the old one");
});

test("A new key is tried as it is saved, and while it is, neither the page, its row in Agent tools nor its scan says what the old one was told", async () => {
  const { sayOf, scan } = await drawn;
  const p = { id: "opencode.api-x", available: true, adapter: true, signedIn: true, models: [] };
  const refused = rowOf(check("models", 1, 1000, 100, "x answered 401: check the key."));
  assert.deepEqual(sayOf(p, refused), { line: "x answered 401: check the key.", bad: true });
  assert.deepEqual(sayOf(p, refused, undefined, true), { line: "Checking its key." });
  assert.deepEqual(sayOf({ ...p, signedIn: false }, undefined, undefined, true), { line: "Checking its key." });
  // Asked again, the scan's row lets go of what failed and keeps the list under it open.
  const again = scan({ scan: { ...NOT_YET, busy: true, shown: true }, have: ["a"] });
  assert.doesNotMatch(again, /role="alert"/);
  assert.match(again, /data-open="true"/, "the list folds away and comes back as it is asked again");
  assert.match(ui("settings/ModelScan.tsx"), /setNow\(\(was\) => \(\{ \.\.\.was, busy: true, bad: undefined \}\)\);/);
  const at = ui("settings/AgentTools.tsx");
  assert.match(at, /await keepKey\(e\.id, key\);\s*setTyping\(false\);\s*onKept\(\);/, "a saved key isn't tried");
  assert.match(at, /onKept=\{\(\) => \(void checks\.keyed\(id\), \(found\.bad \|\| found\.busy\) && look\(endpoint\)\)\}/, "a scan the old key was refused stays, or comes in late");
  assert.match(at, /for \(const r of got\) by\.set\(r\.tool, sinceKey\(r, keyedAt\.get\(r\.tool\)\)\);/, "a check from before the key, still on its way, brings the refusal back");
  assert.match(at, /planOf\(y\.id, limits\), checks\.trying\.includes\(y\.id\)\)/, "its row in Agent tools keeps the old refusal");
});

/* ---------- as written ---------- */

test("A saved service is asked by its id alone, so its key goes to its own address, and every change to one is made on the endpoint as it is then", () => {
  const at = ui("settings/AgentTools.tsx");
  assert.match(at, /rpc\("endpoint\.models", \{ id: e\.id \}\)/);
  assert.match(at, /const changeEndpoints = endpointSaver\(\(\) => getState\(\)\.settings, /);
  assert.match(at, /all\.map\(\(x\) => \(x\.id === id \? \{ \.\.\.x, \.\.\.to\(x\) \} : x\)\)/, "an endpoint is built anew, without its limits");
  assert.doesNotMatch(at, /all\.map\(\(x\) => \(x === e \?/, "a change is still made on the endpoint as the page was drawn with it");
});

test("Adding a service asks it for its models as a key is pasted and never as one is typed, and a key pasted for one service isn't left in the field for the next", () => {
  const at = ui("settings/AgentTools.tsx");
  const page = at.slice(at.indexOf("function ModelPage("), at.indexOf("/** Another agent, a page inside"));
  assert.match(page, /onPaste=\{\(\) => \(pasted\.current = true\)\}/);
  assert.match(page, /if \(pasted\.current && known && now\.trim\(\)\) look\([^\n]*\);\s*pasted\.current = false;/);
  const pick = page.slice(page.indexOf("const pick = "), page.indexOf("// Picked, the keyboard goes"));
  assert.match(pick, /setKey\(""\);/, "the next service would be sent the last one's key");
  assert.match(pick, /forget\(\);/, "an answer from the last service would list its models under this one");
  assert.match(pick, /if \(s\?\.local\) look\(s, ""\);/);
  // Its address and how it is spoken to are asked only of a service that isn't known.
  assert.match(page, /\{service !== undefined && !known && \(\s*<Row key="speaks"/);
  assert.match(page, /const asksAddress = service !== undefined && \(!known \|\| Boolean\(known\.local && seen\.bad\)\);/);
  assert.match(page, /\{opencode && !opencode\.available && !cli\?\.available && \(cli \|\| opencode\.install\) && \(\s*<Section>\{cli \? <NeedsCli \/> : <NeedsOpenCode /);
  assert.doesNotMatch(at, /[Rr]uns? through (?:Claude Code|Codex)|run through \$\{/, "API models are said to run through a tool they don't");
});

test("An account you add never gets an id that reads as an API service's, and the check for one already there goes by that id", () => {
  assert.match(ui("settings/AgentTools.tsx"), /const id = accountId\(slug\(label\)\);\s*const clash = taken\.some\(\(a\) => a\.provider === tool && a\.id === id\);/);
});

test("A tool's own form for a model it doesn't list has one Add and a Cancel, room round it, and an Enter that isn't heard again by the button it gives the keyboard to", () => {
  const at = ui("settings/AgentTools.tsx");
  assert.match(at, /\{!adding && <SmallButton label="Add: A model it doesn’t list"/, "the row's Add stands over the form's");
  assert.match(at, /<Unfold open=\{adding\} className="lc-st-unfold"><CustomModelForm /, "a rule is drawn right over the form's fields");
  const form = at.slice(at.indexOf("function CustomModelForm("), at.indexOf("function CustomModelRow("));
  assert.match(form, /<SmallButton onClick=\{onDone\}>Cancel<\/SmallButton>/);
  assert.match(form, /if \(e\.key === "Enter" && !e\.nativeEvent\.isComposing\) \(e\.preventDefault\(\), add\(\)\);/, "the same press opens the form again");
  assert.match(ui("settings/agent-tools.css"), /\.lc-st-paper \.lc-st-form\.lc-at-cm \{[^}]*padding: 0 16px 16px;/);
});
