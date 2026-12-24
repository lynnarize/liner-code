/*
  The 2026-12-04 speed pass: the whale behind Home rests while the window isn't the one in use, and the first script
  carries only the icon weights the app draws. Run with `node --test engine/test/polish-speed.test.ts`.
*/
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { isWeightTable, keepWeights, KEPT_WEIGHTS } from "../../ui/phosphor-weights.ts";

const ui = new URL("../../ui/", import.meta.url);
const src = (file: string) => readFileSync(new URL(`src/${file}`, ui), "utf8");
/** Every .ts and .tsx file of the app (not the vendored library), with its path. */
const appFiles = () => {
  const out: [string, string][] = [];
  const walk = (d: URL) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = new URL(e.name + (e.isDirectory() ? "/" : ""), d);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name)) out.push([p.pathname, readFileSync(p, "utf8")]);
    }
  };
  walk(new URL("src/app/", ui));
  return out;
};
/** Phosphor's own weight table for an icon, as the build reads it. */
const phosphorDefs = (name: string) => {
  const pkg = createRequire(new URL("package.json", ui)).resolve("@phosphor-icons/react/package.json");
  return join(dirname(pkg), "dist", "defs", `${name}.es.js`);
};

test("An icon's weight table keeps the weights the app draws and loses the others, and still reads as a module", () => {
  const file = phosphorDefs("Moon");
  assert.ok(isWeightTable(file), "Phosphor's weight tables are not recognised");
  assert.equal(isWeightTable(phosphorDefs("Moon").replace("/defs/", "/csr/")), false, "an icon's component is taken for its weight table");
  const before = readFileSync(file, "utf8");
  const after = keepWeights(before);
  for (const w of ["regular", "bold", "fill"]) assert.match(after, new RegExp(`\\[\\s*"${w}"`), `${w} was dropped`);
  for (const w of ["duotone", "light", "thin"]) assert.doesNotMatch(after, new RegExp(`\\[\\s*"${w}"`), `${w} was kept`);
  assert.ok(after.length < before.length * 0.65, "the table is hardly smaller");
  // What's left is still a module that parses: the brackets, strings and the closing of the Map are whole.
  const dir = mkdtempSync(join(tmpdir(), "lc-phosphor-"));
  writeFileSync(join(dir, "Moon.mjs"), after);
  const check = spawnSync(process.execPath, ["--check", join(dir, "Moon.mjs")], { encoding: "utf8" });
  assert.equal(check.status, 0, check.stderr);
  // A table of another shape is left as it was, never half cut.
  assert.equal(keepWeights("export default 1;"), "export default 1;");
  assert.equal(keepWeights('const a = new Map([["regular", f("[", ")")]]);'), 'const a = new Map([["regular", f("[", ")")]]);');
  assert.equal(keepWeights('const a = new Map([["thin", x("]")], ["regular", y]]);'), 'const a = new Map([["regular", y]]);');
});

test("Every icon weight the app asks for is one the build keeps, so no icon is drawn empty", () => {
  assert.match(src("app/icons.tsx"), /export const WEIGHT: IconWeight = "(regular|bold|fill)";/, "the app's one weight is not one the build keeps");
  const asked = new Set<string>();
  for (const [path, text] of appFiles()) {
    for (const m of text.matchAll(/\bweight(?:=|:\s*)["'`](\w+)["'`]/g)) {
      // A font's weight is a number; an icon's is a word.
      if (/^\d+$/.test(m[1])) continue;
      asked.add(`${m[1]} (${path.replace(/.*\/ui\/src\//, "")})`);
      assert.ok((KEPT_WEIGHTS as readonly string[]).includes(m[1]), `${path} asks for the ${m[1]} weight, which the build drops (ui/phosphor-weights.ts)`);
    }
    // Phosphor's context could change the weight every icon under it draws: the app sets none.
    assert.doesNotMatch(text, /IconContext/, `${path} sets Phosphor's context, which the weights check can't see`);
  }
  assert.ok(asked.size > 0, "no icon weights were found to check");
});

test("The whale draws nothing while the window isn't the one in use, and moves again when it is", () => {
  const sea = src("app/Sea.tsx");
  const frames = /const FRAME_MS = \{([^}]*)\}/.exec(sea)?.[1] ?? "";
  assert.ok(frames, "the frame rates are not where they were looked for");
  assert.doesNotMatch(frames, /away/, "a window not in use still draws frames");
  assert.match(sea, /const awake = \(\) => !document\.hidden && document\.hasFocus\(\);/, "it doesn't ask whether the window is the one in use");
  // A frame drawn while the window let go is the last one: the next is never asked for.
  assert.match(sea, /paint\(\);\s*\/\/[^\n]*\n\s*if \(!awake\(\)\) return;/, "a frame drawn after the window let go asks for the next one");
  assert.match(sea, /if \(still \|\| raf \|\| timer \|\| !awake\(\)\) return;/, "it starts again while the window isn't in use");
  for (const on of ['window.addEventListener("focus", onFocus)', 'window.addEventListener("blur", onFocus)', 'document.addEventListener("visibilitychange", onFocus)']) assert.ok(sea.includes(on), `it doesn't hear ${on}`);
  for (const off of ['window.removeEventListener("focus", onFocus)', 'window.removeEventListener("blur", onFocus)', 'document.removeEventListener("visibilitychange", onFocus)']) assert.ok(sea.includes(off), `it keeps listening after it goes (${off})`);
  // While it rests, a new theme is drawn at once in its inks, not when the window is used again.
  assert.match(sea, /new MutationObserver\(\(\) => \{\s*if \(raf \|\| timer\) return;\s*readInks\(\);\s*paint\(\);/);
});

test("Dots that breathe draw nothing while the window isn't the one in use, and breathe again when it is", () => {
  const dots = src("app/Dots.tsx");
  assert.match(dots, /const FRAME_MS = 1000 \/ 15;/, "a window not in use has a rate of its own again");
  assert.match(dots, /const awake = \(\) => !document\.hidden && document\.hasFocus\(\);/);
  assert.match(dots, /if \(timer \|\| raf \|\| !awake\(\) \|\| !d \|\| moveOf\(d\) === "still"\) return;/, "the next frame is asked for while nobody uses the window");
  assert.match(dots, /const onVisible = \(\) => \(awake\(\) \? kick\(\) : pause\(\)\);/);
  for (const [on, name] of [["window", "focus"], ["window", "blur"], ["document", "visibilitychange"]]) for (const how of ["add", "remove"]) assert.ok(dots.includes(`${on}.${how}EventListener("${name}", onVisible)`), `${how} ${name} is missing`);
});

test("The details card asks nothing of the thread with :has(), looked at again for every line an answer adds: the thread says it by an attribute", () => {
  const css = src("app/app.css").replace(/\/\*[\s\S]*?\*\//g, "");
  // A :has() on the thread was matched again on every element added anywhere in it, and now and then restyled the whole chat.
  assert.doesNotMatch(css, /\.lc-thread:has\(/, "a rule still asks the thread with :has()");
  // The chat steps left of the card (2026-12-05) by the thread's own attribute, set from the card's state.
  assert.doesNotMatch(css, /\.lc-thread\[data-pinned\]/, "the old gutter word is back");
  assert.doesNotMatch(css, /:has\([^)]*\.lc-(pin|dcard)/, "a rule asks with :has() whether the card is up");
  const session = src("app/Session.tsx");
  assert.match(session, /data-card=\{cardRoom\}/, "the thread doesn't say the card is up");
  assert.match(session, /<aside className="lc-pin"[^\n]*>\s*\{cardLife\.mounted && project && \(/, "the card is drawn on another condition than its toggle's");
});

test("Pages Home and a session don't draw stay out of the first script, and Inbox is fetched at idle so its first open doesn't wait", () => {
  const app = src("app/App.tsx");
  for (const page of ["Settings", "Usage", "LibraryPage", "AgentDialog", "Inbox", "Routines", "RoutineBuilder", "Compare", "design/Shell", "security/Shell", "security/Side"]) {
    assert.doesNotMatch(app, new RegExp(`^import [^;]* from "\\./${page.replace("/", "\\/")}(\\.tsx)?";`, "m"), `${page} is imported with launch`);
    // (Add-ons come with the Library, whose half they are.)
    assert.match(app, new RegExp(`import\\("\\./${page.replace("/", "\\/")}"\\)`), `${page} is not loaded apart`);
  }
  assert.doesNotMatch(app, /^import [^;]* from "\.\/AddonsPage/m, "Add-ons are imported with launch");
  const idle = /requestIdleCallback[\s\S]*?Promise\.all\(\[([^\]]*)\]\)/.exec(app)?.[1] ?? "";
  for (const s of ["SettingsScreen", "UsageScreen", "LibraryScreen", "AgentScreen", "InboxScreen"]) assert.ok(idle.includes(`${s}.fetch()`), `${s} isn't fetched at idle`);
});
