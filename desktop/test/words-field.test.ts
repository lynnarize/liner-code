/*
  The menu of a right-click in a field, in real Electron with the page's real part of it (ui/src/app/WordsMenu.tsx, keep-field.ts). Three faults a review found on
  2026-12-25, each of which needs a browser to be seen: in a modal dialog the menu came up behind the dialog; a field that saves as it loses the keyboard (a
  session's title) closed under the menu, which then did nothing; and a spelling picked in a one-line field went nowhere, its mark gone with the keyboard.
  The same page shows a fourth of the menus' own: one opened beside a row stood where it was placed for "Looking", and ran off the window once its list came.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "../../engine/test/temp.ts";
import { join } from "node:path";
import { before, test } from "node:test";

const here = import.meta.dirname;
const root = join(here, "../..");
const require = createRequire(import.meta.url);
const electron = (() => {
  try {
    return require("electron") as string;
  } catch {
    return "";
  }
})();
const noDisplay = process.platform === "linux" && !process.env.DISPLAY;
const skip = !electron || !existsSync(electron) ? "Electron isn't installed" : noDisplay ? "no display for Electron" : false;

/** The page: a name that saves as it is left, in a row with a right-click menu of its own, a line, a box that grows, a field in a modal dialog and one in a pop-up of the app's. */
const PAGE = `
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { quietMenus } from "./bridge";
import { Pop, Row, SubMenu } from "./ui";
import { WordsMenu } from "./WordsMenu";
import "./app.css";
Object.assign(self, { saves: [], escaped: false, rows: 0 });
quietMenus();
function Field({ id, as: As = "input", ...more }) {
  const [v, set] = useState("tides at noon");
  return <As id={id} value={v} onChange={(e) => set(e.target.value)} style={{ display: "block", width: 300, margin: 10 }} {...more} />;
}
function Name() {
  const [n, set] = useState(1);
  self.anew = () => set((x) => Math.abs(x) + 1);
  return n > 0 ? <Field key={n} id="name" autoFocus onKeyDown={(e) => e.key === "Escape" && (self.escaped = true)} onBlur={(e) => (self.saves.push(e.target.value), set(-n))} /> : <p>Saved</p>;
}
function Late() {
  const [n, set] = useState(0);
  useEffect(() => void setTimeout(() => set(40), 500), []);
  return n ? Array.from({ length: n }, (_, i) => <Row key={i} title={"Repository " + i} onPick={() => {}} />) : <p>Looking</p>;
}
self.openAsk = () => document.getElementById("dialog").showModal();
self.closeAsk = () => document.getElementById("dialog").close();
createRoot(document.getElementById("root")).render(
  <div className="l-root l-scope" style={{ padding: 20 }}>
    <div onContextMenu={(e) => (e.preventDefault(), self.rows++)}><Name /></div>
    <Field id="line" />
    <Field id="box" as="textarea" rows={3} />
    <dialog id="dialog"><Field id="ask" /></dialog>
    <Pop label="Find one" trigger="Find">{() => <Field id="find" />}</Pop>
    <div style={{ position: "fixed", left: 20, bottom: 60 }}><Pop label="More" menu trigger="More">{() => <SubMenu title="Find" label="Found">{() => <Late />}</SubMenu>}</Pop></div>
    <WordsMenu />
  </div>,
);
`;

type Menu = { rows: string[]; onTop: boolean; lit: string | null; heard: boolean; has: string; said?: string } | null;
type State = { there: boolean; value?: string; has: string; saves: string[]; rows: number; menu: boolean; said: (string | null)[] };
type Box = { x: number; y: number; w: number; h: number };
type Case = State & { early: Box; late: Box; high: number; scrolls: boolean; name: string; steps: [string, string][]; popOpen?: boolean; first: Menu; second: Menu; last: Menu; ax?: { role: string; to: string[] }; escaped: State & { own: boolean }; did: string; after: State; found?: string };
const cases = new Map<string, Case>();

before(
  () => {
    if (skip) return;
    const out = mkdtempSync(join(tmpdir(), "lc-words-field-"));
    const esbuild = require("esbuild") as typeof import("esbuild");
    const shell = (from: string, to: string) => (esbuild.buildSync({ entryPoints: [join(here, "../src", from)], bundle: true, format: "cjs", platform: "node", external: ["electron"], outfile: join(out, to), logLevel: "error" }), join(out, to));
    esbuild.buildSync({ stdin: { contents: PAGE, resolveDir: join(root, "ui/src/app"), loader: "tsx", sourcefile: "page.tsx" }, bundle: true, format: "esm", platform: "browser", jsx: "automatic", alias: { "@liner": join(root, "ui/src/liner"), "@contracts": join(root, "contracts/src/index.ts") }, loader: { ".woff2": "empty", ".png": "empty", ".svg": "empty", ".webp": "empty", ".jpg": "empty", ".mp3": "empty" }, define: { "import.meta.env": "{}" }, outfile: join(out, "page.js"), logLevel: "error" });
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
    const r = spawnSync(electron, [join(here, "words-field.app.cjs")], { encoding: "utf8", timeout: 90_000, env: { ...env, WORDS_BUNDLE: shell("words-menu.ts", "words.cjs"), PRELOAD: shell("preload.ts", "preload.cjs"), PROFILE: join(out, "profile"), PAGE_JS: join(out, "page.js"), PAGE_CSS: join(out, "page.css") } });
    const lines = r.stdout.split("\n");
    for (const l of lines) if (l.startsWith("CASE ")) ((c: Case) => cases.set(c.name, c))(JSON.parse(l.slice(5)));
    assert.equal(r.status, 0, lines.find((l) => l.startsWith("FAILED")) ?? r.stderr.slice(-2000));
  },
  { timeout: 120_000 },
);
const of = (name: string) => {
  const c = cases.get(name);
  assert.ok(c, `no result for ${name}`);
  return c;
};
/** The first word cut, pasted at the end, copied from there and pasted once more. */
const STEPS = [["cut", " at noon"], ["paste", " at noontides"], ["copy", " at noontides"], ["paste", " at noontidestides"]];

test("Cut, Copy and Paste of the menu do their work in a line and in a box, and the field has the keyboard all the while", { skip }, () => {
  for (const id of ["line", "box"]) {
    assert.deepEqual(of(id).steps, STEPS, id);
    assert.equal(of(id).has, id, `${id} lost the keyboard`);
  }
});

test("A field that saves as it loses the keyboard stays open under the menu, saves nothing half-typed, and gets what is picked", { skip }, () => {
  const c = of("name");
  assert.deepEqual(c.steps, STEPS);
  assert.equal(c.there, true, "the field closed under the menu");
  assert.deepEqual(c.saves, [], "a half-typed name was saved");
  assert.equal(c.rows, 0, "the row being renamed opened its own menu over the name");
});

test("In a modal dialog the menu comes up over the dialog, and works there", { skip }, () => {
  const c = of("ask");
  assert.equal(c.steps.length, 4, "no menu in the dialog");
  assert.deepEqual(c.steps, STEPS);
  assert.equal(c.first?.onTop, true, "the dialog covers the menu");
});

test("A press in the menu closes no pop-up that holds the field", { skip }, () => {
  assert.deepEqual(of("find").steps, STEPS);
  assert.equal(of("find").popOpen, true, "the pop-up went with the press");
});

test("The arrows, Enter and Escape work the menu from the field, whose own Escape and Enter don't hear them", { skip }, () => {
  const c = of("keys");
  assert.equal(c.first?.lit, null, "a row is lit before a key was pressed");
  assert.equal(c.second?.lit, c.first?.rows[1]);
  assert.equal(c.last?.lit, c.first?.rows.at(-1), "Up from the first row doesn't come round");
  for (const m of [c.first, c.second, c.last]) assert.equal(m?.has, "name", "the keyboard left the field");
  assert.deepEqual([c.escaped.there, c.escaped.menu, c.escaped.own], [true, false, false], "Escape closed the field, or left the menu");
  assert.equal(c.after.there, true, "Enter was the field's");
  assert.equal(c.after.menu, false, "a row picked by Enter leaves the menu up");
});

test("A screen reader hears the menu though the keyboard never reaches it: its name as it comes up, then each row as the arrows light it", { skip }, () => {
  const c = of("keys");
  assert.ok(c.first?.said, "nothing says that a menu came up");
  for (const m of [c.first, c.second, c.last]) assert.equal(m?.heard, true, "the field points at another row than the one lit");
  assert.equal(c.ax?.role, "textbox");
  assert.equal(c.ax?.to[0]?.startsWith(c.last!.lit!), true, `the browser tells of ${c.ax?.to[0]}`);
  // What the field said of a list of its own before is as it was.
  assert.deepEqual(c.escaped.said, [null, null]);
});

test("Typing with the menu up goes on in the field, and the menu goes", { skip }, () => {
  const c = of("typing");
  assert.equal(c.value?.startsWith("ab"), true, c.value);
  assert.equal(c.menu, false);
});

test("A spelling picked in a one-line field takes the place of the misspelled word", { skip }, (t) => {
  const c = of("spelling");
  // The system's own checker finds the word, where it is on and reads English.
  if (!c.found) return t.skip("the system's spelling found nothing here");
  assert.equal(c.found, "recieve");
  assert.match(c.value ?? "", /^receive the tide/);
});

test("A menu opened beside a row is placed again as its list comes in, so it ends inside the window, and what doesn't fit scrolls in it", { skip }, () => {
  const c = of("side");
  assert.ok(c.early.h < 80, "its list was there from the start, which proves nothing");
  assert.equal((c as unknown as { rows: number }).rows, 40);
  assert.ok(c.late.y >= 0 && c.late.y + c.late.h <= c.high, `it runs from ${c.late.y} to ${c.late.y + c.late.h} in a window ${c.high} high`);
  assert.equal(c.scrolls, true);
});
