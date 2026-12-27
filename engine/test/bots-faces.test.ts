/*
  A bot's face (ui/src/app/bots/faces.ts, face-draw.ts, blink.ts): every body and tint a bot can have, its two drawings, what moves
  in them and what doesn't, the faces New bot offers, and the two choices in Settings, Appearance. The drawing and its rules run as
  they are; the wiring is read from the source, as the other UI tests do.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { BOT_SHAPES, BOT_TINTS } from "../../contracts/src/bots.ts";
import { BLINK_EVERY, BLINK_MS, blinkAt, blinkIn } from "../../ui/src/app/bots/blink.ts";
import { dataUri, faceLayers, facePictures, linePicture, lineSvg, PAD, ringPicture, type FaceDraw } from "../../ui/src/app/bots/face-draw.ts";
import { glance, GREETS_FROM } from "../../ui/src/app/bots/glance.ts";
import { FACE_STYLES, freshFace, NEW_SHAPES, NEW_TINTS, SHAPE_META, SHAPE_NAME, SHAPE_PATH, markColour, shapeOf, swatchOf, TINT_COLOUR, TINT_GLOW, TINT_NAME, tintColour, tintOf, withOwn, type FaceState } from "../../ui/src/app/bots/faces.ts";
import { keptCanvas } from "../../ui/src/app/canvas.ts";
import { findPlaces } from "../../ui/src/app/settings/places.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const STATES: FaceState[] = ["awake", "working", "asleep", "needs", "glad"];
/** Every drawing there is, once each, with whether it moves. */
function* everyFace(): Generator<[FaceDraw, boolean]> {
  for (const shape of BOT_SHAPES) for (const style of FACE_STYLES) for (const state of STATES) for (const dark of [false, true]) for (const tiny of [false, true]) for (const moves of [false, true]) yield [{ face: { shape, tint: "teal" }, state, style, dark, tiny }, moves];
}
const say = (d: FaceDraw) => `${d.face?.shape} ${d.style} ${d.state}${d.tiny ? " tiny" : ""}`;

/** A path as a polygon, for asking whether a point is inside it: the commands faces.ts uses, absolute and relative. */
function outline(d: string): [number, number][] {
  const out: [number, number][] = [];
  const parts = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  let i = 0, x = 0, y = 0, qx = 0, qy = 0, cmd = "";
  const num = () => Number(parts[i++]);
  while (i < parts.length) {
    if (/[a-zA-Z]/.test(parts[i])) cmd = parts[i++];
    const rel = cmd === cmd.toLowerCase();
    const k = cmd.toUpperCase();
    if (k === "Z") continue;
    const [ox, oy] = rel ? [x, y] : [0, 0];
    const [x0, y0] = [x, y];
    const curve = (n: number, at: (t: number) => [number, number]) => { for (let s = 1; s <= n; s++) out.push(at(s / n)); };
    if (k === "H") (x = ox + num()), out.push([x, y]);
    else if (k === "V") (y = oy + num()), out.push([x, y]);
    else if (k === "M" || k === "L") (x = ox + num()), (y = oy + num()), out.push([x, y]);
    else if (k === "C" || k === "S") {
      // S starts from the last curve's handle, turned round.
      const [ax, ay] = k === "C" ? [ox + num(), oy + num()] : [2 * x0 - qx, 2 * y0 - qy];
      const [bx, by, ex, ey] = [ox + num(), oy + num(), ox + num(), oy + num()];
      [qx, qy] = [bx, by];
      curve(16, (t) => [(1 - t) ** 3 * x0 + 3 * (1 - t) ** 2 * t * ax + 3 * (1 - t) * t * t * bx + t ** 3 * ex, (1 - t) ** 3 * y0 + 3 * (1 - t) ** 2 * t * ay + 3 * (1 - t) * t * t * by + t ** 3 * ey]);
      [x, y] = [ex, ey];
    } else if (k === "Q" || k === "T") {
      [qx, qy] = k === "Q" ? [ox + num(), oy + num()] : [2 * x0 - qx, 2 * y0 - qy];
      const [ex, ey] = [ox + num(), oy + num()];
      const [ax, ay] = [qx, qy];
      curve(12, (t) => [(1 - t) ** 2 * x0 + 2 * (1 - t) * t * ax + t * t * ex, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * ay + t * t * ey]);
      [x, y] = [ex, ey];
    } else if (k === "A") {
      let [rx, ry] = [num(), num()];
      const [, large, sweep, ex, ey] = [num(), num(), num(), ox + num(), oy + num()];
      const [dx, dy] = [(x0 - ex) / 2, (y0 - ey) / 2];
      const grow = Math.sqrt(Math.max(1, (dx / rx) ** 2 + (dy / ry) ** 2));
      [rx, ry] = [rx * grow, ry * grow];
      const f = Math.sqrt(Math.max(0, ((rx * ry) ** 2 - (rx * dy) ** 2 - (ry * dx) ** 2) / ((rx * dy) ** 2 + (ry * dx) ** 2))) * (large === sweep ? -1 : 1);
      const [cx, cy] = [(f * rx * dy) / ry, (-f * ry * dx) / rx];
      const a0 = Math.atan2((dy - cy) / ry, (dx - cx) / rx);
      let turn = Math.atan2((-dy - cy) / ry, (-dx - cx) / rx) - a0;
      if (sweep && turn < 0) turn += 2 * Math.PI;
      if (!sweep && turn > 0) turn -= 2 * Math.PI;
      curve(24, (t) => [cx + (x0 + ex) / 2 + rx * Math.cos(a0 + turn * t), cy + (y0 + ey) / 2 + ry * Math.sin(a0 + turn * t)]);
      [x, y] = [ex, ey];
    } else assert.fail(`a path command this test can't read: ${cmd}`);
  }
  return out;
}
const inside = (poly: [number, number][], px: number, py: number) => poly.reduce((odd, [ax, ay], i) => {
  const [bx, by] = poly[(i + 1) % poly.length];
  return ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax ? !odd : odd;
}, false);

test("Every body a bot can have has an outline, a name and a place for its eyes, every tint a paint, a glow and a name, and no two share a name", () => {
  for (const s of BOT_SHAPES) assert.ok(SHAPE_PATH[s]?.startsWith("M") && SHAPE_NAME[s] && SHAPE_META[s], s);
  for (const t of BOT_TINTS) assert.ok(TINT_COLOUR[t] && /^#[0-9a-f]{6}$/.test(TINT_GLOW[t]) && TINT_NAME[t], t);
  assert.equal(new Set(Object.values(SHAPE_NAME)).size, BOT_SHAPES.length);
  assert.equal(new Set(Object.values(TINT_NAME)).size, BOT_TINTS.length);
  for (const [d, moves] of everyFace()) for (const l of faceLayers(d, moves)) assert.match(l.svg, /<(path|circle|rect|ellipse)/, `${say(d)}: ${l.k} is empty`);
});

test("A bot saved before the new faces keeps its body and its tint, the first of each is still what an unknown one falls back to", () => {
  assert.deepEqual(BOT_SHAPES.slice(0, 14), ["round", "block", "arch", "leaf", "hex", "bean", "drop", "pill", "kite", "sail", "gem", "clover", "bloom", "shell"]);
  assert.deepEqual(BOT_TINTS.slice(0, 11), ["ink", "red", "rust", "amber", "olive", "green", "teal", "navy", "violet", "plum", "slate"]);
  // Their outlines are the ones they were made with.
  assert.equal(SHAPE_PATH.round, "M16 2a14 14 0 1 1 0 28a14 14 0 0 1 0-28Z");
  assert.equal(SHAPE_PATH.pill, "M11 5.6H21a10.4 10.4 0 0 1 0 20.8H11A10.4 10.4 0 0 1 11 5.6Z");
  assert.equal(shapeOf("bloom"), "bloom");
  assert.equal(shapeOf("cube"), "round");
  assert.equal(tintOf("mauve"), "ink");
  assert.equal(facePictures({ face: undefined, state: "awake", style: "matrix", dark: false, tiny: false }, false), facePictures({ face: { shape: "round", tint: "ink" }, state: "awake", style: "matrix", dark: false, tiny: false }, false));
});

test("Every lit dot of every face is inside its body, in every state", () => {
  for (const shape of BOT_SHAPES) {
    const body = outline(SHAPE_PATH[shape]);
    for (const state of STATES) {
      const layers = faceLayers({ face: { shape, tint: "teal" }, state, style: "matrix", dark: false, tiny: false }, true);
      const dots = layers.flatMap((l) => [...l.svg.replace(/<defs>.*?<\/defs>/s, "").matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)"/g)]);
      assert.ok(dots.length >= 4, `${shape} ${state} has ${dots.length} dots`);
      for (const [, x, y] of dots) assert.ok(inside(body, Number(x), Number(y)), `${shape} ${state}: a dot at ${x}, ${y} is outside`);
    }
  }
});

test("Eyes turned to the pointer as far as they go stay inside the body, in every body, both drawings and every size, whichever way they look", () => {
  // The edge of each open eye, on the 32 box: a dot's or an ellipse's outline, with a hair to spare for the body's own line.
  const edge = (cx: number, cy: number, rx: number, ry: number, rot = 0) =>
    Array.from({ length: 24 }, (_, i): [number, number] => {
      const [t, r] = [(i * Math.PI) / 12, (rot * Math.PI) / 180];
      const [ex, ey] = [(rx + 0.4) * Math.cos(t), (ry + 0.4) * Math.sin(t)];
      return [cx + ex * Math.cos(r) - ey * Math.sin(r), cy + ex * Math.sin(r) + ey * Math.cos(r)];
    });
  for (const shape of BOT_SHAPES) {
    const body = outline(SHAPE_PATH[shape]);
    for (const style of FACE_STYLES) {
      const svg = faceLayers({ face: { shape, tint: "teal" }, state: "awake", style, dark: false, tiny: false }, true).find((l) => l.k === "eyes")!.svg.replace(/<defs>.*?<\/defs>/s, "");
      const n = (m: RegExpMatchArray) => m.slice(1).map(Number);
      const eyes = [...[...svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)].map(n).map(([x, y, r]) => edge(x, y, r, r)), ...[...svg.matchAll(/<ellipse cx="([\d.]+)" cy="([\d.]+)" rx="([\d.]+)" ry="([\d.]+)" transform="rotate\((-?[\d.]+)/g)].map(n).map(([x, y, rx, ry, rot]) => edge(x, y, rx, ry, rot))];
      assert.ok(eyes.length >= 2, `${shape} ${style}: no eyes found`);
      // By the px of three sizes and back, since what counts is how far they go of the face.
      for (const size of [GREETS_FROM, 40, 68]) for (let turn = 0; turn < 360; turn += 15) {
        const to = glance(500 * Math.cos((turn * Math.PI) / 180), 500 * Math.sin((turn * Math.PI) / 180), size);
        for (const [x, y] of eyes.flat()) assert.ok(inside(body, x + (to.x * 32) / size, y + (to.y * 32) / size), `${shape} ${style} at ${size}px, looking ${turn} degrees round: past the edge at ${(x + (to.x * 32) / size).toFixed(1)}, ${(y + (to.y * 32) / size).toFixed(1)}`);
      }
    }
  }
});

test("The tint is the eyes' glow in Matrix, white for the black and white one, and the sticker is the same foil in every tint but that one", () => {
  const draw = (style: "matrix" | "sticker", tint: "teal" | "pink" | "ink") => faceLayers({ face: { shape: "ghost", tint }, state: "awake", style, dark: false, tiny: false }, false)[0].svg;
  assert.match(draw("matrix", "pink"), /flood-color="#ff4fa3"/);
  assert.match(draw("matrix", "ink"), /flood-color="#ffffff"/);
  assert.equal(draw("sticker", "pink"), draw("sticker", "teal"));
  assert.notEqual(draw("sticker", "ink"), draw("sticker", "teal"));
});

test("No id is used twice in a picture, everything a picture points at is in it, and the page itself gets no ids", () => {
  for (const [d, moves] of everyFace())
    for (const { k, svg } of faceLayers(d, moves)) {
      const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
      assert.equal(new Set(ids).size, ids.length, `${say(d)}, ${k}: ${ids}`);
      for (const [, to] of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(to), `${say(d)}, ${k} points at #${to}`);
    }
  assert.doesNotMatch(ui("bots/Face.tsx"), /<svg|\sid=/);
});

test("A picture's address holds nothing that would cut it short in an img or a mask", () => {
  assert.equal(dataUri('<a b="#1">50%</a>'), "data:image/svg+xml,%3ca b='%231'%3e50%25%3c/a%3e");
  assert.match(ringPicture("ghost"), /^url\("data:image\/svg\+xml,[^"#<>]+"\)$/);
});

test("What moves is a picture of its own: the eyes while awake at 22px and up and the three dots while working, and nothing else", () => {
  const keys = (state: FaceState, tiny: boolean, style: "matrix" | "sticker" = "matrix") => faceLayers({ face: { shape: "squircle", tint: "navy" }, state, style, dark: false, tiny }, true).map((l) => l.k);
  assert.deepEqual(keys("awake", false), ["base", "eyes"]);
  assert.deepEqual(keys("awake", false, "sticker"), ["base", "eyes", "flap"]);
  assert.deepEqual(keys("awake", true), ["base"]);
  for (const tiny of [false, true]) {
    assert.deepEqual(keys("working", tiny), ["base", "c1", "c2", "c3"]);
    assert.deepEqual(keys("needs", tiny), ["base"]);
    assert.deepEqual(keys("asleep", tiny), ["base"]);
    assert.deepEqual(keys("glad", tiny), ["base"]);
  }
  assert.deepEqual(keys("working", false, "sticker"), ["base", "c1", "c2", "c3"]);
});

test("With Faces move off, or under the system's reduced motion, a face is one still picture with nothing to animate", () => {
  for (const [d, moves] of everyFace()) if (!moves) assert.deepEqual(faceLayers(d, false).map((l) => l.k), ["base"], say(d));
  const look = ui("bots/face-look.ts");
  assert.match(look, /moves: l\.facesMove && !calm\?\.matches/);
  assert.match(look, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
  assert.match(look, /calm\?\.addEventListener\("change", again\)/);
  // The styles say it too: every animation of a face is inside the no-preference block.
  const css = ui("bots/bots.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const at = css.indexOf("@media (prefers-reduced-motion: no-preference) {\n  .lc-face");
  assert.ok(at >= 0);
  const block = css.slice(at, css.indexOf("\n}\n", at));
  assert.equal(block.split("lc-face-dot 1.2s").length, 2);
  assert.doesNotMatch(css.slice(0, at) + css.slice(at + block.length), /animation: lc-face/);
  // Only opacity moves in them: nothing the page has to paint again.
  assert.doesNotMatch(/\{([\s\S]*?)\n\}/.exec(css.slice(css.indexOf("@keyframes lc-face-dot")))![1], /filter|fill|width|height|background/);
});

test("A bot that waits for you stands still: only a face at work moves without end", () => {
  const css = ui("bots/bots.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const at = css.indexOf("@media (prefers-reduced-motion: no-preference) {\n  .lc-face");
  const block = css.slice(at, css.indexOf("\n}\n", at));
  // A bot can wait for hours, and one endless animation has the window drawn 60 times a second for all of them.
  assert.deepEqual([...block.matchAll(/([^{}]+)\{([^{}]*infinite[^{}]*)\}/g)].map((m) => m[1].trim()), ['.lc-face > img:is([data-k="c1"], [data-k="c2"], [data-k="c3"])']);
});

test("A face that needs you wears no mark in either drawing: nothing of it stands past its body, and only its eyes are other than awake", () => {
  // The sparkle stood at 26 and more across and under 9 down, past the top right of every body (the owner, 2026-12-27: no marks on faces).
  for (const style of FACE_STYLES) for (const tiny of [false, true]) for (const shape of BOT_SHAPES) {
    const draw = (state: FaceState) => faceLayers({ face: { shape, tint: "teal" }, state, style, dark: false, tiny }, false).map((l) => l.svg.replace(/<defs>.*?<\/defs>/s, "")).join("");
    const body = outline(SHAPE_PATH[shape]);
    const [needs, awake] = [draw("needs"), draw("awake")];
    for (const [, x, y] of needs.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)"/g)) assert.ok(inside(body, Number(x), Number(y)), `${shape} ${style}: something at ${x}, ${y} is off its body`);
    const count = (svg: string) => [...svg.matchAll(/<(?:path|rect|g)\b/g)].length;
    assert.ok(count(needs) <= count(awake), `${shape} ${style}: more is drawn than on one that is awake`);
    assert.notEqual(needs, awake, "its eyes say it");
  }
  assert.doesNotMatch(ui("bots/bots.css") + ui("look.ts"), /data-k="?badge/);
});

test("The face picked in New bot has a line round it that follows its own outline, clear of the sticker's white edge and inside its picture", () => {
  for (const shape of BOT_SHAPES) {
    const svg = lineSvg(shape);
    assert.equal(svg.split(SHAPE_PATH[shape]).length, 3, `${shape}: the line isn't its own outline`);
    const [gap, edge] = [...svg.matchAll(/stroke-width="([\d.]+)"/g)].map((m) => Number(m[1]) / 2);
    assert.ok(gap > 2.8 / 2 + 1 && edge > gap && edge < PAD, `${shape}: ${gap} to ${edge}`);
  }
  assert.match(linePicture("ghost"), /^url\("data:image\/svg\+xml,[^"#<>]+"\)$/);
  assert.match(ui("bots/NewBot.tsx"), /\{face\.shape === s && <i className="lc-nb-line" style=\{\{ "--lc-nb-o": linePicture\(s\) \}/);
});

test("A bot's colour as a mark on the page shows in both looks: the black and white bot's is the page's ink, and a bubble keeps its paint", () => {
  // Its paint has white words on it and is near black in the dark look too: a bar or a name in it was not to be seen there.
  assert.equal(markColour("ink"), "var(--l-ink)");
  assert.equal(markColour(undefined), "var(--l-ink)");
  for (const tint of BOT_TINTS) if (tint !== "ink") assert.equal(markColour(tint), tintColour(tint));
  assert.equal(tintColour("ink"), TINT_COLOUR.ink);
  for (const file of ["bots/AwayCard.tsx", "bots/Chain.tsx", "bots/BotRoutines.tsx"]) {
    assert.match(ui(file), /markColour\(/, `${file} draws no mark by it`);
    assert.doesNotMatch(ui(file), /tintColour/, `${file} draws a mark in a bubble's paint`);
  }
});

test("Six bots in a list never blink together, each blinks once in 5.2 seconds, and a bot's moment stays its own", () => {
  const list = Array.from({ length: 6 }, (_, i) => `bot-${i}`);
  const at = list.map(blinkAt);
  for (let i = 0; i < 6; i++) for (let j = 0; j < i; j++) {
    const apart = Math.abs(at[i] - at[j]);
    assert.ok(Math.min(apart, BLINK_EVERY - apart) > BLINK_MS, `${i} and ${j} are ${apart} ms apart`);
  }
  assert.deepEqual(list.map(blinkAt), at);
  for (const now of [0, 1, 777, 5199, 123456.7]) {
    const wait = blinkIn("bot-3", now);
    assert.ok(wait > BLINK_MS && wait <= BLINK_EVERY + BLINK_MS, `${wait}`);
    assert.ok(Math.abs(((now + wait) % BLINK_EVERY) - at[3]) < 0.01);
  }
});

test("New bot offers twelve bodies and twelve tints, and a bot that has an older one finds its own first, still picked", () => {
  assert.equal(NEW_SHAPES.length, 12);
  assert.equal(NEW_TINTS.length, 12);
  assert.deepEqual(withOwn(NEW_SHAPES, "bloom"), ["bloom", ...NEW_SHAPES]);
  assert.deepEqual(withOwn(NEW_TINTS, "olive"), ["olive", ...NEW_TINTS]);
  assert.equal(withOwn(NEW_SHAPES, "ghost"), NEW_SHAPES);
  assert.equal(withOwn(NEW_TINTS, undefined), NEW_TINTS);
  const dialog = ui("bots/NewBot.tsx");
  assert.match(dialog, /withOwn\(NEW_SHAPES, edit\?\.face\.shape\)/);
  assert.match(dialog, /withOwn\(NEW_TINTS, edit\?\.face\.tint\)/);
  assert.match(dialog, /background: swatchOf\(t\)/);
  assert.equal(swatchOf("ink"), "#1d1e24");
  assert.equal(swatchOf("sky"), TINT_GLOW.sky);
});

test("The face a new bot starts with is a bright one no other bot of yours has, and a deleted bot's is free again", () => {
  assert.deepEqual(freshFace([]), { shape: "ghost", tint: "lavender" });
  assert.deepEqual(freshFace([{ face: { shape: "ghost", tint: "navy" } }, { face: { shape: "round", tint: "lavender" } }]), { shape: "squircle", tint: "teal" });
  assert.deepEqual(freshFace([{ face: { shape: "ghost", tint: "lavender" }, retired: true }]), { shape: "ghost", tint: "lavender" });
  // Bot after bot, none is ink and none repeats, past the last tint too.
  const bots: { face: ReturnType<typeof freshFace> }[] = [];
  for (let i = 0; i < 60; i++) bots.push({ face: freshFace(bots) });
  assert.equal(new Set(bots.map((b) => `${b.face.shape} ${b.face.tint}`)).size, 60);
  assert.ok(bots.every((b) => b.face.tint !== "ink"));
  assert.equal(new Set(bots.slice(0, 11).map((b) => b.face.tint)).size, 11);
});

test("A look saved before the faces, or with a word this build doesn't know, shows Matrix faces that move, and a choice is kept", () => {
  // readLook itself, lifted out of look.ts with its types taken off, so the test runs the code the app runs.
  const look = ui("look.ts");
  const cut = (from: string, to: string) => look.slice(look.indexOf(from), look.indexOf(to, look.indexOf(from)) + to.length).replace(/^export /gm, "");
  const code = [cut("const MOTIONS", ";\n"), cut("const HOMES", ";\n"), cut("const oneOf", ";\n"), cut("export const LOOK_DEFAULT", ";\n"), cut("export const readLook", "\n};\n")].join("\n");
  const read = (saved: unknown) => new Function("localStorage", "FACE_STYLES", "LOOK_KEY", "DESK_MAX", "keptCanvas", `${stripTypeScriptTypes(code)}\nreturn readLook();`)({ getItem: () => (saved === undefined ? null : JSON.stringify(saved)) }, FACE_STYLES, "k", 0.5, keptCanvas) as { faces: string; facesMove: boolean };
  for (const saved of [undefined, {}, { faces: "hologram", facesMove: "yes" }, { faces: null, facesMove: 0 }]) {
    const { faces, facesMove } = read(saved);
    assert.deepEqual({ faces, facesMove }, { faces: "matrix", facesMove: true }, JSON.stringify(saved));
  }
  const kept = read({ faces: "sticker", facesMove: false });
  assert.deepEqual([kept.faces, kept.facesMove], ["sticker", false]);
});

test("Appearance has Bot faces as pictures to pick from with two switches under them, Restore defaults covers it, and Find a setting finds it", () => {
  const settings = ui("settings/Appearance.tsx");
  const group = settings.slice(settings.indexOf('<Section title="Bot faces" anchor="faces">'), settings.indexOf('<Section title="Layout"'));
  assert.match(group, /<PictureTile key=\{f\.value\} label=\{f\.label\} on=\{look\.faces === f\.value\} onPick=\{\(\) => set\(\{ faces: f\.value \}\)\}/);
  assert.match(group, /<BotFace key=\{x\.shape\} face=\{x\} drawn=\{f\.value\}/);
  assert.match(group, /<SwitchRow title="Faces move"[^\n]*checked=\{look\.facesMove\} onChange=\{\(facesMove\) => set\(\{ facesMove \}\)\}/);
  assert.match(ui("Settings.tsx"), /part\(\{ now: readLook, set: wear, first: \(was\) => backTo\(was, LOOK_DEFAULT\) \}\)/);
  for (const q of ["bot faces", "Matrix", "sticker", "faces move"]) assert.deepEqual(findPlaces(q).map((p) => p.id), ["appearance"], q);
});

test("A change of the look reaches every face at once, in another window too", () => {
  const look = ui("bots/face-look.ts");
  assert.match(look, /window\.addEventListener\("lc:look", again\)/);
  assert.match(look, /window\.addEventListener\("storage", \(e\) => \(e\.key === LOOK_KEY/);
});

test("A face is drawing alone: hidden from a screen reader, and never dragged, picked up in a copy or in a click's way", () => {
  const face = ui("bots/Face.tsx");
  assert.match(face, /className="lc-face"[^\n]*aria-hidden="true"/);
  assert.match(face, /alt="" draggable=\{false\}/);
  assert.match(ui("bots/bots.css"), /\n\.lc-face \{[^}]*pointer-events: none;\s*user-select: none;/);
});
