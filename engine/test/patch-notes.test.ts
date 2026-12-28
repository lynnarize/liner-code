/*
  The patch notes in the app: what their one button does for each way a version can stand (ui/src/app/patch-notes.ts), the card and a
  release's body as React draws them with the engine stood in for, and where they are opened from. What the engine reads and keeps of a
  release is release-notes.test.ts. Run with `node --test engine/test/patch-notes.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { NOTE_ICONS, type AppUpdate, type ReleaseNotes, type Updates } from "../../contracts/src/index.ts";
import { allReleases, missingWords, nextStep, notesOn, releasePage } from "../../ui/src/app/patch-notes.ts";
import { read as drawing } from "../../scripts/icons.ts";

const dir = fileURLToPath(new URL("../../ui/src/app/", import.meta.url));
const source = (f: string) => readFileSync(`${dir}${f}`, "utf8");
const app = (o: Partial<AppUpdate> = {}): AppUpdate => ({ current: "0.3.9", latest: "0.4.0", state: "available", can: "install", repo: "o/n", ...o });

/* ---------- The one button ---------- */

test("The button does what is next for the version that is out: get it, wait for it, then restart into it", () => {
  assert.deepEqual(nextStep(app(), "0.4.0", true), { act: "download", say: "Update to 0.4.0" });
  assert.deepEqual(nextStep(app({ state: "downloading", progress: 0.624 }), "0.4.0", true), { act: "wait", say: "Downloading, 62%" });
  assert.deepEqual(nextStep(app({ state: "downloading" }), "0.4.0", true).say, "Downloading, 0%");
  assert.deepEqual(nextStep(app({ state: "ready" }), "0.4.0", true), { act: "restart", say: "Restart to update" });
  const browser = nextStep(app({ state: "ready" }), "0.4.0", false);
  assert.equal(browser.act, "close", "a page in a browser can't restart the app");
  assert.match(browser.why ?? "", /^Restart Liner Code/);
});

test("A version that is in, an older one and one passed over have nothing to do but be read", () => {
  for (const v of ["0.3.9", "0.3.8", "0.3.10"]) assert.deepEqual(nextStep(app(), v, true), { act: "close", say: "Got it" }, v);
  assert.equal(nextStep(app({ current: "0.4.0", state: "current" }), "0.4.0", true).act, "close");
  // A copy built from newer source than the last release.
  assert.equal(nextStep(app({ current: "0.5.0", state: "current" }), "0.4.0", true).act, "close");
});

test("A copy that can't update itself is sent to the release page, with why in a line", () => {
  const why = { source: /runs from source/, manual: /doesn't update itself yet/, translocated: /Move Liner Code to Applications/, readonly: /can't write to the folder/ } as const;
  for (const can of ["source", "manual", "translocated", "readonly"] as const) {
    const s = nextStep(app({ can }), "0.4.0", true);
    assert.deepEqual([s.act, s.say], ["page", "Release page"], can);
    assert.match(s.why ?? "", why[can]);
  }
  const none = nextStep(app({ error: "This release has no download for this Mac yet." }), "0.4.0", true);
  assert.deepEqual([none.act, none.why], ["page", "This release has no download for this Mac yet."]);
});

test("An update that failed can be tried again and says why; one that couldn't take the app's place comes from its page", () => {
  assert.deepEqual(nextStep(app({ state: "failed", error: "The download stopped." }), "0.4.0", true), { act: "download", say: "Try again", why: "The download stopped." });
  assert.deepEqual(nextStep(app({ state: "failed", stuck: true, error: "It couldn't go in." }), "0.4.0", true), { act: "page", say: "Release page", why: "It couldn't go in." });
});

test("What's new opens on the version that was named, else on the one that is out, else on this one", () => {
  assert.equal(notesOn(app(), "0.3.7"), "0.3.7");
  assert.equal(notesOn(app()), "0.4.0");
  assert.equal(notesOn(app({ current: "0.4.0", state: "current" })), "0.4.0");
  assert.equal(notesOn(app({ current: "0.4.0", latest: undefined, state: "idle" })), "0.4.0");
});

test("Notes that aren't here say why, and never leave the dialog empty", () => {
  for (const why of ["off", "offline", "none"] as const) for (const older of [true, false]) assert.match(missingWords(why, older), /^[A-Z].+\.$/, `${why}, ${older}`);
  assert.equal(releasePage("o/n", "0.4.0"), "https://github.com/o/n/releases/tag/v0.4.0");
  assert.equal(allReleases(undefined), undefined, "a copy with nowhere to look has no page to open");
});

/* ---------- As it is drawn ---------- */

type Drawn = { toCircle: () => void; card: () => string; body: (n: ReleaseNotes) => string; dialog: () => string; glyphs: Record<string, string> };
const world = { updates: { checking: false, app: app(), tools: [], dismissed: {} } as Updates, state: {} as Record<string, unknown> };
(globalThis as { __notes?: unknown }).__notes = world;
const drawn: Promise<Drawn> = (async () => {
  const out = await build({
    stdin: {
      contents: `import { createElement as h } from "react"; import { renderToStaticMarkup as html } from "react-dom/server";
        import { NotesCard, toCircle } from "./NotesCard.tsx"; export { toCircle }; import { Body, NOTE_GLYPHS, Notes } from "./PatchNotes.tsx";
        export const card = () => html(h(NotesCard)); export const body = (notes) => html(h(Body, { notes, id: "d" })); export const dialog = () => html(h(Notes, { onClose() {} }));
        export const glyphs = Object.fromEntries(Object.entries(NOTE_GLYPHS).map(([k, G]) => [k, html(h(G, { size: 18 }))]));`,
      resolveDir: dir, loader: "tsx",
    },
    bundle: true, write: false, format: "esm", platform: "node", logLevel: "error", jsx: "automatic",
    alias: { "@contracts": fileURLToPath(new URL("../../contracts/src/index.ts", import.meta.url)) }, loader: { ".css": "empty" },
    plugins: [{ name: "stubs", setup(b) {
      const stubs: Record<string, string> = {
        engine: `export const useEngine = (pick) => pick({ updates: globalThis.__notes.updates, settings: {}, threads: [], sides: [], chats: [], ...globalThis.__notes.state }); export const rpc = () => new Promise(() => {}); export const getState = () => ({ servers: [] });`,
        bridge: `export const bridge = {}; export const isNative = () => true;`,
        Updates: `export const updates = {};`,
        ui: `export const usePresence = (open) => ({ mounted: open, closing: false, onEnd() {} });`,
      };
      b.onResolve({ filter: /^\.\/(engine|bridge|Updates|ui)$/ }, (a) => ({ path: a.path.slice(2), namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], loader: "js" }));
    } }],
    banner: { js: `import { createRequire } from "node:module"; const require = createRequire(${JSON.stringify(import.meta.url)});` },
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`)) as Drawn;
})();

test("The card is there only while there are notes to tell of, one button with the name and the line, and a × of its own", async () => {
  const d = await drawn;
  world.updates.unread = undefined;
  assert.equal(d.card(), "");
  world.updates.unread = { version: "0.4.0", line: "One folder, one row.", picture: true };
  const html = d.card();
  assert.match(html, /<button type="button" class="lc-nc-b l-focus"><span class="lc-nc-p"><\/span><b>Liner Code 0\.4\.0<\/b><span class="lc-nc-l">One folder, one row\.<\/span><\/button>/, "the picture's room is there before it is");
  assert.match(html, /aria-label="Put it away"/);
  // Without a picture it stands with its words alone, and leaves no gap for one.
  world.updates.unread = { version: "0.4.0", line: "One folder, one row." };
  assert.match(d.card(), /data-plain="true"><b>/);
});

test("The keyboard goes on to your circle as the card it was on goes, and stays where it is anywhere else", async (t) => {
  const { toCircle } = await drawn;
  let focused = 0;
  const body = { closest: () => null };
  const page = { body, activeElement: body as unknown, querySelector: (s: string) => (s === ".lc-rail-me" ? { focus: () => focused++ } : null) };
  (globalThis as { document?: unknown }).document = page;
  t.after(() => void delete (globalThis as { document?: unknown }).document);
  toCircle();
  // On the card as it goes, then on a button of the dialog that was just shut, where the browser leaves it until the next frame.
  for (const on of [".lc-nc", "dialog:not([open])"]) (page.activeElement = { closest: (s: string) => (s.split(", ").includes(on) ? {} : null) }), toCircle();
  assert.equal(focused, 3);
  page.activeElement = { closest: () => null };
  toCircle();
  assert.equal(focused, 3, "it took the keyboard from something else");
  // Put away by its × or in another window: before it is inert, which leaves the keyboard nowhere.
  assert.match(source("NotesCard.tsx"), /useLayoutEffect\(\(\) => \{\s*if \(life\.closing && card\.current\?\.contains\(document\.activeElement\)\) toCircle\(\);/);
});

test("A release's words are drawn as text whatever is in them, with an icon where one is named, and one that says nothing points to its page", async () => {
  const d = await drawn;
  const html = d.body({ version: "0.4.0", line: "A <b>line</b>", points: [{ icon: "folder", title: "One & all", words: "Words." }, { title: "No icon", words: "" }] });
  assert.match(html, /<p id="d" class="lc-pn-l">A &lt;b&gt;line&lt;\/b&gt;<\/p>/);
  assert.match(html, /<li><svg [^>]*>.*?<\/svg><div><b>One &amp; all<\/b><p>Words\.<\/p><\/div><\/li><li><div><b>No icon<\/b><\/div><\/li>/);
  assert.match(d.body({ version: "0.4.0", line: "", points: [] }), /Its release page says what changed\./);
  // Under a picture the line is read out and not drawn: the points say it.
  assert.match(d.body({ version: "0.4.0", line: "A line", points: [], picture: true }), /<span class="lc-pn-p"><\/span>.*class="l-sr-only">A line/);
  assert.doesNotMatch(source("PatchNotes.tsx") + source("NotesCard.tsx"), /dangerouslySetInnerHTML|StreamedMarkdown/);
});

test("Each icon a release may name is drawn as the set's own file of that name", async () => {
  const d = await drawn;
  assert.deepEqual(Object.keys(d.glyphs).sort(), [...NOTE_ICONS].sort());
  for (const name of NOTE_ICONS) {
    const { line, fill } = drawing(name, readFileSync(new URL(`../../docs/brand/icons/svg/${name}.svg`, import.meta.url), "utf8"));
    for (const path of [line, fill]) if (path) assert.ok(d.glyphs[name].includes(`d="${path}"`), `${name} is drawn as something else`);
  }
});

test("Before Restart to update the notes count every session a restart would cut, as the list of updates does", async (t) => {
  const d = await drawn;
  const before = world.updates.app;
  t.after(() => ((world.updates.app = before), (world.state = {})));
  world.updates.app = app({ state: "ready" });
  const at = (id: string, status: string, more: object = {}) => ({ id, status, archived: false, ...more });
  world.state = { settings: { continueAfterRestart: false }, threads: [at("a", "done"), at("far", "running", { remote: {} })] };
  assert.match(d.dialog(), /Restart to update<\/button><p>Or it goes in when you next quit\.<\/p>/, "one on another computer is not cut by a restart here");
  // One that waits for your answer, a side chat and a bot's chat were left out, and the button said nothing of them.
  world.state = { ...world.state, threads: [at("a", "waiting")] };
  assert.match(d.dialog(), /A restart stops the session at work\./);
  world.state = { ...world.state, sides: [at("s", "running")], chats: [at("b", "running")] };
  assert.match(d.dialog(), /A restart stops the 3 sessions at work\./);
});

/* ---------- Where it is opened ---------- */

test("The dialog is drawn once for the window, and What's new in Settings opens it rather than a page", () => {
  assert.equal(source("App.tsx").match(/<PatchNotes \/>/g)?.length, 1);
  assert.match(source("settings/AppUpdates.tsx"), /What's new in \$\{notesOn\(a\)\}`\}[^\n]*onAct=\{\(\) => openNotes\(\)\}/);
  assert.match(source("Rail.tsx"), /title="What's new"[^\n]*openNotes\(/, "What's new in Help still opens Settings");
});

test("It leaves through the app's one way out, and the button at its foot stays put from one release to the next", () => {
  const s = source("PatchNotes.tsx");
  assert.match(s, /const leave = \(\) => closeSheet\(ref\.current, onClose\);/);
  assert.match(s, /onCancel=\{\(e\) => \(e\.preventDefault\(\), leave\(\)\)\}/);
  assert.match(s, /foot\.current - d\.offsetHeight/);
  // In React's development mode an effect runs twice, and the first clean-up once left the dialog deaf to the answer it had asked for.
  assert.match(s, /live\.current = true\), \(\) => void \(live\.current = false\)/);
  const css = source("patch-notes.css");
  assert.match(css, /\.lc-pn-p \{[^}]*flex: 0 9999 252px;/, "the picture gives way before the points scroll");
  assert.match(css, /\.lc-pn-b \{[^}]*min-height: 0;[^}]*overflow: hidden auto;/);
  for (const [, px] of css.matchAll(/border-radius: (\d+px)/g)) assert.fail(`a corner of ${px} that isn't one of the app's`);
  for (const [, size] of css.matchAll(/font-size: ([^;]+);/g)) assert.match(size, /^var\(--lc-t-/);
});
