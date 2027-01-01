/*
  A bot's face (ui/src/app/bots/faces.ts, face-bodies.ts, face-play.ts, blink.ts): every body and tint a bot can have, its three looks,
  what moves in it and what doesn't, the faces New bot offers, and the choices in Settings, Appearance. The bodies, the colours and
  the motion run as they are; the wiring is read from the source, as the other UI tests do. When a face is drawn: bots-faces-live.test.ts.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { BOT_SHAPES, BOT_TINTS } from "../../contracts/src/bots.ts";
import { BLINK_EVERY, BLINK_MS, blinkAt, blinkIn } from "../../ui/src/app/bots/blink.ts";
import { contours } from "../../ui/src/app/bots/bloub/catalog/contours.ts";
import type { Frame } from "../../ui/src/app/bots/bloub/drawing.ts";
import { radiusAt } from "../../ui/src/app/bots/bloub/geometry/silhouette.ts";
import { BODIES, bodyOf, dataUri, HALF, linePicture, lineSvg, ringPicture } from "../../ui/src/app/bots/face-bodies.ts";
import { loops, playFace, stillFrame } from "../../ui/src/app/bots/face-play.ts";
import { FACE_STYLES, faceColours, freshFace, NEW_SHAPES, NEW_TINTS, SHAPE_NAME, markColour, shapeOf, swatchOf, TINT_COLOUR, TINT_FLAT, TINT_GLOW, TINT_NAME, tintColour, tintOf, withOwn, type FaceState } from "../../ui/src/app/bots/faces.ts";
import { glance } from "../../ui/src/app/bots/glance.ts";
import { keptCanvas } from "../../ui/src/app/canvas.ts";
import { findPlaces } from "../../ui/src/app/settings/places.ts";

const ui = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const STATES: FaceState[] = ["awake", "working", "thinking", "asleep"];
/** The sizes faces are shown at, as their pictures: a sign at a row's end, a row's, a chat's and New bot's. */
const SIZES = [16, 24, 36, 80].map((n) => n * 1.525);

/** Whether both eyes of a frame are whole and inside its body. */
function eyesInside(frame: Frame, say: string) {
  assert.equal(frame.eyes.length, 2, `${say}: ${frame.eyes.length} eyes`);
  for (const eye of frame.eyes) for (const { x, y } of eye.points) assert.ok(Math.hypot(x, y) < radiusAt(frame.body.radii, Math.atan2(y, x)), `${say}: an eye at ${x.toFixed(2)}, ${y.toFixed(2)} is past the edge`);
}

test("Every body a bot can have has an outline all round, a name and a place for its eyes, every tint a paint, a glow, a flat colour and a name, and no two share a name", () => {
  for (const s of BOT_SHAPES) {
    const { radii, safeRadii } = bodyOf(s);
    assert.ok(SHAPE_NAME[s] && radii.length === 512 && safeRadii.length === 512, s);
    // Never a gap in it, and never so wide that a picture cuts it off.
    for (const r of radii) assert.ok(r > 0.5 && r < HALF / 100 - 0.2, `${s} reaches ${r}`);
    assert.equal(bodyOf(s), bodyOf(s), "read twice, and a face would blend from a body to itself");
  }
  for (const t of BOT_TINTS) {
    assert.ok(TINT_COLOUR[t] && /^#[0-9a-f]{6}$/.test(TINT_GLOW[t]) && TINT_NAME[t], t);
    for (const c of [TINT_FLAT[t]].flat()) assert.match(c, /^#[0-9a-f]{6}$/, t);
  }
  assert.equal(new Set(Object.values(SHAPE_NAME)).size, BOT_SHAPES.length);
  assert.equal(new Set(Object.values(TINT_NAME)).size, BOT_TINTS.length);
});

test("A bot saved before keeps its body and its tint, and the first of each is still what an unknown one falls back to", () => {
  assert.deepEqual(BOT_SHAPES.slice(0, 14), ["round", "block", "arch", "leaf", "hex", "bean", "drop", "pill", "kite", "sail", "gem", "clover", "bloom", "shell"]);
  assert.deepEqual(BOT_TINTS.slice(0, 11), ["ink", "red", "rust", "amber", "olive", "green", "teal", "navy", "violet", "plum", "slate"]);
  // Thirteen are bloub's own outlines and nine ours, each still what its name says: as wide and as tall as it was made, in a 32 box.
  const theirs = { round: "circle", squircle: "squircle", ghost: "ghost", triangle: "triangle", octopus: "octopus", cloud: "cloud", hex: "hexagon", pill: "capsule", kite: "diamond", bean: "pebble", drop: "droplet", gem: "pentagon", bloom: "flower" } as const;
  for (const [ours, name] of Object.entries(theirs)) assert.equal(BODIES[ours as keyof typeof theirs].path, contours[name], ours);
  const own = { block: [27, 27], arch: [25.6, 27.4], leaf: [27, 27], sail: [27.5, 26], clover: [24, 24], shell: [28.4, 28.2], dome: [27.2, 28.2], shield: [25.2, 27.6], octagon: [27.2, 27.2] };
  assert.equal(Object.keys(theirs).length + Object.keys(own).length, BOT_SHAPES.length);
  for (const [s, [wide, tall]] of Object.entries(own)) {
    const at = bodyOf(s).radii.map((r, i) => [r * Math.cos((i * Math.PI) / 256), r * Math.sin((i * Math.PI) / 256)].map((v) => (v * 44) / 3.05));
    const span = (n: number) => Math.max(...at.map((p) => p[n])) - Math.min(...at.map((p) => p[n]));
    assert.ok(Math.abs(span(0) - wide) < 0.15 && Math.abs(span(1) - tall) < 0.15, `${s} is ${span(0).toFixed(1)} by ${span(1).toFixed(1)}`);
  }
  assert.equal(shapeOf("bloom"), "bloom");
  assert.equal(shapeOf("cube"), "round");
  assert.equal(tintOf("mauve"), "ink");
  assert.equal(bodyOf(undefined), bodyOf("round"));
});

test("The eyes are inside the body in every body, state and size, all through what a face at work does and through a hop", () => {
  for (const shape of BOT_SHAPES) for (const state of STATES) {
    const play = playFace({ shape, state }, 0);
    for (const size of SIZES) {
      eyesInside(stillFrame(shape, state, size), `${shape} ${state} at ${size}, still`);
      for (let t = 0; t < (loops(state) ? 5.6 : 0.1); t += 0.2) eyesInside(play.frame(t, size), `${shape} ${state} at ${size}, ${t.toFixed(1)} s`);
    }
  }
  for (const shape of BOT_SHAPES) {
    const play = playFace({ shape, state: "awake" }, 0);
    play.hop(0);
    for (let t = 0; t < 1; t += 0.05) eyesInside(play.frame(t, 110), `${shape} hopping, ${t.toFixed(2)} s`);
  }
});

test("Eyes turned to the pointer stay inside the body, whichever way they look, and the body itself keeps still", () => {
  for (const shape of BOT_SHAPES) for (const size of [SIZES[1], SIZES[3]]) {
    const play = playFace({ shape, state: "awake" }, 0);
    const still = play.frame(0, size);
    let now = 0;
    for (let turn = 0; turn < 360; turn += 45) {
      play.look(glance(500 * Math.cos((turn * Math.PI) / 180), 500 * Math.sin((turn * Math.PI) / 180)));
      let frame = still;
      for (let i = 0; i < 200 && play.moving(now); i++) frame = play.frame((now += 1 / 60), size);
      assert.ok(!play.moving(now), `${shape}: its eyes never arrive`);
      eyesInside(frame, `${shape} looking ${turn} degrees round`);
      assert.deepEqual(frame.transform, still.transform, `${shape}: its body moved`);
      const by = [0, 1].map((i) => frame.eyes[i].x - still.eyes[i].x);
      if (turn === 180) assert.ok(by[0] < -0.1 && by[1] < -0.1, `${shape}: its eyes hardly turn`);
    }
    play.look(undefined);
    let frame = still;
    for (let i = 0; i < 200 && play.moving(now); i++) frame = play.frame((now += 1 / 60), size);
    assert.deepEqual(frame, still, `${shape}: its eyes don't come back`);
  }
});

test("Only an awake face looks at the pointer: one that sleeps or works takes no notice", () => {
  for (const state of STATES) if (state !== "awake") {
    const play = playFace({ shape: "ghost", state }, 0);
    play.look({ x: 1, y: 0 });
    assert.equal(play.quick(0), false, state);
  }
});

test("Every bot is in its own colour in all three looks, and the black and white one has white eyes in Matrix, a silver sticker, and turns round with the page in Flat", () => {
  for (const style of FACE_STYLES) for (const dark of [false, true]) assert.equal(new Set(BOT_TINTS.map((t) => faceColours(t, style, dark).body.join())).size, BOT_TINTS.length, `two tints are one in ${style}`);
  const [white, black] = [[1, 1, 1], [0, 0, 0]];
  assert.deepEqual(faceColours("ink", "matrix", false).lamp, white);
  assert.equal(faceColours("teal", "matrix", false).lamp, undefined, "bloub works a tint's light out itself");
  const [r, g, b] = faceColours("ink", "sticker", false).body;
  assert.ok(r === g && g === b && r > 0.5 && r < 0.8, "the main bot's sticker isn't a grey, which is what the foil turns silver for");
  assert.deepEqual([faceColours("ink", "flat", false).body, faceColours("ink", "flat", false).eyes], [black, white]);
  assert.deepEqual([faceColours("ink", "flat", true).body, faceColours("ink", "flat", true).eyes], [white, black]);
  // On a dark page the panel is near black on near black: its rim is what shows it.
  assert.equal(faceColours("teal", "matrix", true).onDark, true);
  assert.equal(faceColours("teal", "matrix", false).onDark, false);
});

test("A flat face's eyes show on every tint in both looks, at twice the body's light or more", () => {
  const light = (c: readonly number[]) => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const tint of BOT_TINTS) for (const dark of [false, true]) {
    const { body, eyes } = faceColours(tint, "flat", dark);
    const [a, b] = [light(body), light(eyes)].sort((x, y) => x - y);
    assert.ok((b + 0.05) / (a + 0.05) >= 2.1, `${tint}${dark ? " in dark" : ""}: ${((b + 0.05) / (a + 0.05)).toFixed(2)} to 1`);
  }
});

test("A picture's address holds nothing that would cut it short in a mask, and the page itself gets no ids", () => {
  assert.equal(dataUri('<a b="#1">\n  50%</a>'), "data:image/svg+xml,%3ca b='%231'%3e 50%25%3c/a%3e");
  // A line's end in one made a grey square of the line round a face, and of the ring round a group's.
  for (const s of BOT_SHAPES) for (const made of [ringPicture(s), linePicture(s)]) assert.match(made, /^url\("data:image\/svg\+xml,[^"#<>\n]+"\)$/, s);
  assert.doesNotMatch(ui("bots/Face.tsx"), /<svg|\sid=/);
});

test("Only a bot at work goes on moving: one that is awake or asleep has nothing to draw, and the same picture an hour later", () => {
  for (const state of STATES) {
    const play = playFace({ shape: "squircle", state }, 0);
    assert.equal(play.moving(3600), state === "working" || state === "thinking", state);
    if (!loops(state)) assert.deepEqual(play.frame(3600, 50), playFace({ shape: "squircle", state }, 0).frame(0, 50), `${state} drifts`);
  }
});

test("A blink closes the eyes and is over in a fifth of a second, only an awake face blinks, and never in the middle of something else", () => {
  const tall = (f: Frame) => Math.max(...f.eyes[0].points.map((p) => p.y)) - Math.min(...f.eyes[0].points.map((p) => p.y));
  const play = playFace({ shape: "ghost", state: "awake" }, 0);
  const open = play.frame(1, 110);
  assert.ok(play.blink(1) && play.moving(1.1));
  assert.ok(tall(play.frame(1 + (BLINK_MS / 1000) * 0.4, 110)) < tall(open) / 2, "its eyes stay open");
  assert.ok(!play.moving(1 + BLINK_MS / 1000) && BLINK_MS < 250);
  assert.deepEqual(play.frame(1.3, 110), open);
  for (const state of STATES) if (state !== "awake") assert.equal(playFace({ shape: "ghost", state }, 0).blink(1), false, state);
  play.be({ shape: "ghost", state: "asleep" }, 2);
  play.be({ shape: "ghost", state: "awake" }, 2.1);
  assert.equal(play.blink(2.2), false, "it blinks while its eyes change");
});

test("A face goes from one state to another without a jump, comes to rest, and the newest state always wins", () => {
  const far = (a: Frame, b: Frame) => Math.max(...[0, 1].map((i) => Math.hypot(a.eyes[i].x - b.eyes[i].x, a.eyes[i].y - b.eyes[i].y)), Math.abs(a.transform.roll - b.transform.roll));
  for (const from of STATES) for (const to of STATES) if (from !== to) {
    const play = playFace({ shape: "ghost", state: from }, 0);
    let was = play.frame(1, 110);
    play.be({ shape: "ghost", state: to }, 1);
    // Another change on its heels: the last one told is the one that shows.
    for (let t = 1; t < 1.1; t += 1 / 60) { const f = play.frame(t, 110); assert.ok(far(f, was) < 0.12, `${from} to ${to} jumps by ${far(f, was).toFixed(2)}`); was = f; }
    play.be({ shape: "ghost", state: "asleep" }, 1.1);
    for (let t = 1.1; t < 2; t += 1 / 60) { const f = play.frame(t, 110); assert.ok(far(f, was) < 0.12, `${from} to ${to} to asleep jumps by ${far(f, was).toFixed(2)}`); was = f; }
    assert.ok(!play.moving(2), `${from} to ${to} to asleep never rests`);
    assert.deepEqual(play.frame(2, 110), stillFrame("ghost", "asleep", 110), `${from} to ${to}: the older state won`);
  }
});

test("Another body picked for a face grows out of the one it has, and ends as the one picked", () => {
  const play = playFace({ shape: "ghost", state: "awake" }, 0);
  play.be({ shape: "kite", state: "awake" }, 1);
  const half = play.frame(1.15, 110).body.radii;
  assert.notDeepEqual(half, bodyOf("ghost").radii);
  assert.notDeepEqual(half, bodyOf("kite").radii);
  assert.equal(play.frame(1.4, 110).body.radii, bodyOf("kite").radii);
  assert.ok(!play.moving(1.4));
});

test("With Faces move off, or under the system's reduced motion, a face is one still picture of its state", () => {
  const look = ui("bots/face-look.ts");
  assert.match(look, /moves: l\.facesMove && !calm\?\.matches/);
  assert.match(look, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
  assert.match(look, /calm\?\.addEventListener\("change", again\)/);
  const stills = STATES.map((state) => JSON.stringify(stillFrame("ghost", state, 50)));
  assert.equal(new Set(stills).size, STATES.length, "two states are one picture");
  // Nothing of a face is animated by the page's styles.
  assert.doesNotMatch(ui("bots/bots.css").replace(/\/\*[\s\S]*?\*\//g, ""), /lc-face[^{}]*\{[^}]*(?:animation|transition):|@keyframes lc-face/);
});

test("Nothing is drawn over a face: a bot that needs you has no mark on it", () => {
  // A sparkle once stood past the top right of every body (the owner, 2026-12-27: no marks on faces).
  assert.match(ui("bots/Face.tsx"), /<i style=[^\n]*\n\s*<span ref=\{box\} className="lc-face-pic" \/>\n\s*<\/span>/, "something else is drawn over a face");
});

test("The face picked in New bot has a line round it that follows its own outline, clear of the sticker's white edge and inside its picture", () => {
  for (const shape of BOT_SHAPES) {
    const svg = lineSvg(shape);
    assert.equal(svg.split(BODIES[shape].path).length, 3, `${shape}: the line isn't its own outline`);
    const [gap, edge] = [...svg.matchAll(/stroke-width="([\d.]+)"/g)].map((m) => Number(m[1]) / 2);
    // The sticker's paper reaches 2 past the outline (its body at .923, and .103 of paper).
    assert.ok(gap > 12 && edge > gap && Math.max(...bodyOf(shape).radii) * 100 + edge < HALF, `${shape}: ${gap} to ${edge}`);
  }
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

test("The face a new bot starts with is a shape and a bright colour no other bot of yours has, and a deleted bot's is free again", () => {
  assert.deepEqual(freshFace([]), { shape: "ghost", tint: "lavender" });
  assert.deepEqual(freshFace([{ face: { shape: "round", tint: "ink" } }]), { shape: "ghost", tint: "lavender" }, "beside the main bot, which is the circle");
  assert.deepEqual(freshFace([{ face: { shape: "ghost", tint: "navy" } }, { face: { shape: "round", tint: "lavender" } }]), { shape: "squircle", tint: "teal" });
  assert.deepEqual(freshFace([{ face: { shape: "ghost", tint: "lavender" }, retired: true }]), { shape: "ghost", tint: "lavender" });
  // Bot after bot, none is ink and none repeats, past the last tint too.
  const bots: { face: ReturnType<typeof freshFace> }[] = [];
  for (let i = 0; i < 60; i++) bots.push({ face: freshFace(bots) });
  assert.equal(new Set(bots.map((b) => `${b.face.shape} ${b.face.tint}`)).size, 60);
  assert.ok(bots.every((b) => b.face.tint !== "ink"));
  assert.equal(new Set(bots.slice(0, 11).map((b) => b.face.tint)).size, 11);
  assert.equal(new Set(bots.slice(0, 11).map((b) => b.face.shape)).size, 11, "two of them have one shape");
  assert.ok(bots.slice(0, 11).every((b) => b.face.shape !== "round"), "one of them is the main bot's circle");
});

test("A bot that sleeps keeps its shape: a circle stays round, and a ghost isn't squeezed, with its eyes clear of its sides and lower than when it is awake", () => {
  for (const shape of BOT_SHAPES) {
    const { transform: t } = stillFrame(shape, "asleep", 110);
    assert.ok(Math.abs(t.scaleX / t.scaleY - 1) < 0.001, `${shape} is flattened: ${(t.scaleX / t.scaleY).toFixed(2)} times as wide`);
    assert.ok(t.roll < 0 && t.roll > -0.12, `${shape} leans by ${t.roll.toFixed(2)}`);
  }
  for (const shape of ["round", "ghost"]) for (const size of SIZES) {
    const frame = stillFrame(shape, "asleep", size);
    const middle = (frame.eyes[0].x + frame.eyes[1].x) / 2;
    assert.ok(Math.abs(middle) < 0.06, `${shape} at ${size}: its eyes are ${middle.toFixed(2)} off the middle`);
    assert.ok(frame.eyes[0].y > stillFrame(shape, "awake", size).eyes[0].y + 0.1, `${shape} at ${size}: its eyes are too high`);
  }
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
  for (const faces of ["sticker", "flat"]) {
    const kept = read({ faces, facesMove: false });
    assert.deepEqual([kept.faces, kept.facesMove], [faces, false]);
  }
});

test("Appearance has Bot faces as pictures to pick from with two switches under them, Restore defaults covers it, and Find a setting finds it", () => {
  const settings = ui("settings/Appearance.tsx");
  const group = settings.slice(settings.indexOf('<Section title="Bot faces" anchor="faces">'), settings.indexOf('<Section title="Layout"'));
  assert.match(group, /<PictureTile key=\{f\.value\} label=\{f\.label\} on=\{look\.faces === f\.value\} onPick=\{\(\) => set\(\{ faces: f\.value \}\)\}/);
  assert.match(group, /<BotFace key=\{x\.shape\} face=\{x\} drawn=\{f\.value\}/);
  assert.match(group, /<SwitchRow title="Faces move"[^\n]*checked=\{look\.facesMove\} onChange=\{\(facesMove\) => set\(\{ facesMove \}\)\}/);
  assert.match(ui("Settings.tsx"), /part\(\{ now: readLook, set: wear, first: \(was\) => backTo\(was, LOOK_DEFAULT\) \}\)/);
  for (const q of ["bot faces", "Matrix", "sticker", "flat", "faces move"]) assert.deepEqual(findPlaces(q).map((p) => p.id), ["appearance"], q);
});

test("A change of the look reaches every face at once, in another window too", () => {
  const look = ui("bots/face-look.ts");
  assert.match(look, /window\.addEventListener\("lc:look", again\)/);
  assert.match(look, /window\.addEventListener\("storage", \(e\) => \(e\.key === LOOK_KEY/);
});

test("A face is drawing alone: hidden from a screen reader, and never picked up in a copy or in a click's way", () => {
  const face = ui("bots/Face.tsx");
  assert.match(face, /className="lc-face"[^\n]*aria-hidden="true"/);
  assert.match(ui("bots/bots.css"), /\n\.lc-face \{[^}]*pointer-events: none;\s*user-select: none;/);
});

test("Settings thanks bloub under the three looks with a way to its page, its licence is in the app's notices, and its code is never put through the translation", async () => {
  const settings = ui("settings/Appearance.tsx");
  const group = settings.slice(settings.indexOf('<Section title="Bot faces" anchor="faces">'), settings.indexOf('<Section title="Layout"'));
  assert.match(settings, /const BLOUB = "https:\/\/github\.com\/meowsora\/bloub";/);
  assert.match(group, /<p className="lc-lkm-thanks">[\s\S]*?bridge\.openExternal\(BLOUB\)[\s\S]*?with thanks to MeowSora\.\s*<\/p>\s*<\/Picture>/);
  const root = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
  assert.ok(root("THIRD_PARTY_NOTICES.md").includes(root("ui/src/app/bots/bloub/LICENSE").trim()));
  // A shader's "points" said as "poin" is a face that isn't drawn.
  const { hasWords } = await import("../../ui/lang/transform.ts");
  assert.equal(hasWords("ui/src/app/bots/bloub/webgl/primitives.ts"), false);
  assert.equal(hasWords("ui/src/app/bots/Face.tsx"), true);
});

test("A face's body is as wide as its size, a big one has 24 under it, and the line round the picked one in New bot is drawn at the face's own scale", async () => {
  const { VIEW_EXTENT } = await import("../../ui/src/app/bots/bloub/constants.ts");
  const css = ui("bots/bots.css");
  const canvas = /\n\.lc-face > :is\(\.lc-face-pic, i\) \{([^}]*)\}/.exec(css)![1];
  // A body is two radii across, in a picture of VIEW_EXTENT of them.
  assert.equal(Number(/\swidth: ([\d.]+)%/.exec(canvas)![1]), (VIEW_EXTENT / 2) * 100);
  assert.equal(Number(/\stop: -([\d.]+)%/.exec(canvas)![1]), Math.round((VIEW_EXTENT / 2 - 1) * 5000) / 100);
  assert.match(ui("bots/bot-page.css"), /\.lc-ms-in > h1 \{\s*margin: 24px 0 8px;/);
  assert.match(css, /\.lc-bc-fresh \{[^}]*gap: 8px;[^}]*\}\s*\.lc-bc-fresh > b \{\s*margin-top: 16px;/);
  const size = Number(/tint: face\.tint \}\} size=\{(\d+)\}/.exec(ui("bots/NewBot.tsx"))![1]);
  assert.equal(Number(/\.lc-nb-line \{[^}]*?\swidth: (\d+)px/.exec(ui("bots/newbot.css"))![1]), Math.round((size * VIEW_EXTENT) / 2));
});
