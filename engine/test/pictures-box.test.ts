/*
  AI pictures in Liner Design as the person meets them (board Pictures): the message box's picture mode, the panel's Pictures
  tab and the Settings section. The UI is TSX, which Node can't load, so its wiring is read from the source as written.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const app = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const span = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker not found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `end marker not found after "${from}": ${to}`);
  return src.slice(a, b);
};
const pics = app("design/Pictures.tsx");

test("The makers are read from the engine's pictures.models, so ChatGPT through Codex shows beside the endpoints of Settings", () => {
  const read = span(pics, "export function usePictureModels(", "\n}\n");
  assert.match(pics, /rpc\("pictures\.models", \{\}\)/, "the makers are not asked of the engine");
  // Settings' endpoints alone never hold Codex: the list is asked again when they or Codex's sign-in change.
  assert.match(read, /useEngine\(\(s\) => s\.settings\.pictures\)/);
  assert.match(read, /s\.providers\.find\(\(p\) => p\.id === "codex"\)/, "a Codex signed in later never shows as a maker");
  assert.doesNotMatch(pics, /const usePictureModels = \(\) => useEngine\(\(s\) => s\.settings\.pictures\)/, "the makers are still Settings' endpoints only");
  const settings = span(pics, "export function PicturesSettings(", "\nconst NONE");
  assert.match(settings, /list\.find\(\(m\) => m\.id === CODEX_PICTURES\)/, "Settings doesn't list ChatGPT via Codex beside the endpoints");
  assert.match(settings, /No setup\. Paid from/);
});

test("Send in the picture box asks for four takes and puts the first in as one step to undo, and Stop names the ask", () => {
  const make = span(pics, "async function makeFor(", "\n/** Puts a picture in");
  assert.match(make, /const count = o\.count \?\? 4;/, "the box doesn't ask for four takes");
  assert.match(make, /rpc\("pictures\.make", \{ threadId, call: key,[^\n]*count, model: e\.id/);
  // Put in through the store, so ⌘Z takes it back: never pictures.make's own `into`, whose step the canvas wouldn't know.
  assert.doesNotMatch(make, /into:/, "the first take is put in by the engine, out of the canvas's undo");
  assert.match(make, /await placeIn\(frame, node, r\.paths\[0\]/);
  assert.match(span(pics, "async function placeIn(", "\n}\n"), /await design\.apply\(/);
  assert.match(pics, /export const stopMaking = \(key: string\) => void rpc\("pictures\.stop", \{ call: key \}\)/);
  const ask = span(pics, "export function PictureAsk(", "/** The maker menu");
  assert.match(ask, /stop=\{busy \? \{ onStop: \(\) => stopMaking\(busy\.key\)/, "Stop doesn't stand for Send while takes are made");
  assert.match(ask, /onClick=\{\(\) => p\.path !== inBox && void placePicture\(at\.frame, box, p\)\}/, "a take pressed isn't put in the box");
  // A stopped ask is said quietly, as the engine words it, not as a failure.
  assert.match(pics, /const STOPPED = "Stopped: no picture was made\.";/);
  assert.match(readFileSync(new URL("../src/pictures.ts", import.meta.url), "utf8"), /export const STOPPED = "Stopped: no picture was made\.";/, "the box's words for a stop are not the engine's");
});

test("A take being made is a soft, still place, with one moving mark for the whole strip", () => {
  const ask = span(pics, "export function PictureAsk(", "/** The maker menu");
  const soon = span(ask, '<div className="ld-pic-takes" aria-busy>', "</div>\n            </div>");
  assert.equal(soon.match(/<StateMark /g)?.length, 1, "the strip has more than one moving mark, or none");
  assert.doesNotMatch(soon, /l-shimmer|Spinner/, "each place being made moves on its own");
  const css = app("design/pictures.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const block = /\.ld-pic-soon\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.doesNotMatch(block, /animation/, "a take on its way moves");
});

test("3 more like this on a picture box asks for more takes, not more frames, and leaves what is in the box", () => {
  const ways = app("design/Ways.tsx");
  const more = span(ways, "sayBar.more = (sel) => {", "\n};");
  assert.match(more, /n\.kind === "image"/);
  assert.match(more, /import\("\.\/Pictures"\)\.then\(\(m\) => m\.moreTakes\(\)\)/, "a picture box still gets three frames");
  const takes = span(pics, "export function moreTakes(", "\n}\n");
  assert.match(takes, /place: false/, "more takes replace the picture in the box");
});

test("A change a maker can't do is greyed with why, and the Style tab's picture block is one row that opens the Pictures tab", () => {
  const tab = app("design/panel/Pictures.tsx");
  assert.match(tab, /!model\.can\?\.includes\(c\.how\) \? `\$\{nameOf\(model\)\} can't \$\{c\.cant\}`/, "a change the maker can't do isn't greyed with why");
  assert.match(tab, /changePicture\(p, how/);
  assert.match(tab, /bridge\.reveal\(dir\)/, "the assets folder isn't shown in Finder from the foot");
  const made = span(pics, "function MadeBy(", "\n}\n");
  assert.match(made, /openPanelTab\("pictures"\)/);
  assert.doesNotMatch(made, /SendBox|3 more like this/, "the Style tab still asks for pictures itself");
});

test("Pictures that finish after another design was opened are not put in it: they wait in their own design's tab", () => {
  // A run takes minutes; the canvas writes the design on screen, so a frame of the same name in another design would take them.
  const make = span(pics, "async function makeFor(", "\n}\n");
  assert.match(make, /const at = \{ cwd: s\.cwd, file: s\.file\.id \}/, "the ask doesn't remember which design it was for");
  assert.match(make, /o\.place !== false && stillOpen\(at, title\)\) await placeIn\(/, "a finished ask is put into whichever design is open");
  const change = span(pics, "export async function changePicture(", "\n}\n");
  assert.match(change, /how !== "set" && into && stillOpen\(at, title\)\) await placeIn\(/, "a finished change is put into whichever design is open");
  const still = span(pics, "function stillOpen(", "\n}\n");
  assert.match(still, /if \(isAt\(at\)\) return true;/);
  assert.match(still, /return false;/);
  assert.match(pics, /const isAt = \(m: At\) => getDesign\(\)\.cwd === m\.cwd && getDesign\(\)\.file\?\.id === m\.file;/);
});

test("Pictures being made for one design don't show in another: no line, no soft places, no busy box", () => {
  assert.match(pics, /type Making = \{ key: string; [^}]*cwd: string; file: string;/, "what is being made carries no design");
  assert.match(pics, /export const makingHere = \(all: Record<string, Making>\) => Object\.values\(all\)\.filter\(isAt\);/);
  assert.match(pics, /const busy = makingHere\(useMaking\(\)\)\.find\(/, "the box shows another design's ask as its own");
  assert.match(span(pics, "export function PicturesRow(", "\n}\n"), /makingHere\(mine\)/, "the row says another design is making pictures");
  assert.match(span(pics, "export function PictureOver(", "\n}\n"), /makingHere\(mine\)/, "another design's places show on this canvas");
  assert.doesNotMatch(pics, /Object\.values\((mine|useMaking\(\))\)/, "something still reads every design's asks");
  const tab = app("design/panel/Pictures.tsx");
  assert.match(tab, /const making = makingHere\(useMaking\(\)\);/, "the tab shows another design's soft places");
  // The last ask of a box is kept per design too, or a copied design's box offers the other one's takes.
  assert.match(pics, /lastAsk = \{ \.\.\.lastAsk, \[askKey\(at, frame, node\.id\)\]: r\.ask \}/);
});

test("A file of your own put in a box takes off an earlier AI picture's maker, words and lean", () => {
  const drop = app("design/Drop.ts");
  assert.match(drop, /const UNMARKED = \{ "data-by": null, "data-prompt": null, "data-lean": null \};/);
  const add = span(drop, "export async function addPictures(", "\n}\n");
  assert.match(add, /attr: \{ src: url, \.\.\.UNMARKED \}/, "an img keeps the old AI marks");
  assert.match(add, /\{ id: into\.node\.id, attr: UNMARKED \}/, "a box with a background keeps the old AI marks");
  const dropped = span(drop, "export async function dropFiles(", "\n}\n");
  assert.match(dropped, /attr: \{ src: src\(got\[0\]\.path\), \.\.\.UNMARKED \}/, "a dropped file keeps the old AI marks on an img");
  assert.match(dropped, /\{ id: picked\.id, attr: UNMARKED \}/, "a dropped file keeps the old AI marks on a box");
});

test("The Style tab never names a maker from the element, which anyone can write, only from the engine's record", () => {
  const made = span(pics, "function MadeBy(", "\n}\n");
  assert.doesNotMatch(made, /attrOf\(t\.node\.html, "data-by"\)/, "the maker is read from the element's data-by");
  assert.match(made, /: path \? "Not made here" : "No picture yet"/);
});

test("The picture plates use the app's scrim, the foot names the platform's file manager, and the no-maker line stays one row", () => {
  const css = readFileSync(new URL("../../ui/src/app/design/pictures.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /rgb\(|#fff\b/, "a literal colour is back in pictures.css");
  assert.match(span(css, ".ld-pics-by,\n.ld-pics-k {", "}"), /var\(--lc-scrim\)/);
  const tab = app("design/panel/Pictures.tsx");
  assert.match(tab, /in \$\{os\.fileManager\}/, "the foot says Finder on Windows too");
  assert.doesNotMatch(tab, /in Finder`/);
  const line = span(css, ".ld-pic-line {", "}");
  assert.match(line, /height: 28px;/);
  assert.match(line, /white-space: nowrap;/, "the no-maker line can wrap and push the box taller");
});
