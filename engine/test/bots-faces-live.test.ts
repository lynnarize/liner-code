/*
  When a bot's face is drawn, and from what (ui/src/app/bots/face-live.ts, face-paint.ts), run as it is on a page made of stand-ins: a
  clock, frames and timers the test turns by hand, and canvases and images that count the pictures they are given. There is no WebGL here,
  so every face is drawn plainly, as on a computer without it.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BLINK_EVERY, BLINK_MS } from "../../ui/src/app/bots/blink.ts";

let clock = 0;
let frames: ((t: number) => void)[] = [];
let timers: { at: number; id: number; f: () => void }[] = [];
let ids = 0;
/** Faces drawn, wherever they went. */
let painted = 0;
let sized: (list: unknown[]) => void = () => {};
let seen: (list: unknown[]) => void = () => {};
const page = { visibilityState: "visible" };
const pen = new Proxy({}, { get: (_, k) => () => void (k === "clip" && painted++), set: () => true });
type Run = { keys: { transform: string; offset?: number }[]; ms: number; endless: boolean; state: "running" | "paused" | "idle"; startTime: number; plays: number; play: () => void; pause: () => void; cancel: () => void };
/** An element of the page: a box or a hole with something in it, a canvas or an image. */
class El {
  tag: string; style = {}; inside: El[] = []; up?: El; width = 0; height = 0; shows = 0; run?: Run; #src = "";
  constructor(tag: string) { this.tag = tag; }
  append(e: El) { (this.inside.push(e), (e.up = this)); }
  remove() { if (this.up) this.up.inside = this.up.inside.filter((x) => x !== this); }
  get src() { return this.#src; }
  set src(v: string) { (this.#src = v), this.shows++, counted++; }
  toDataURL() { return `data:${painted}`; }
  getContext(kind: string) { return kind === "2d" ? pen : { transferFromImageBitmap: (b: unknown) => b && (this.shows++, counted++) }; }
  animate(keys: Run["keys"], o: number | { duration: number; iterations: number }) {
    const run: Run = { keys, ms: typeof o === "number" ? o : o.duration, endless: typeof o !== "number", state: "running", startTime: clock, plays: 1, play() { (this.state = "running"), (this.startTime = clock), this.plays++; }, pause() { this.state = "paused"; }, cancel() { this.state = "idle"; } };
    return (this.run = run);
  }
}
/** Pictures put on the page, on any face. */
let counted = 0;
Object.defineProperty(performance, "now", { value: () => clock });
Object.assign(globalThis, {
  devicePixelRatio: 2,
  window: { setTimeout: (f: () => void, ms: number) => (timers.push({ at: clock + ms, id: ++ids, f }), ids) },
  clearTimeout: (id: number) => void (timers = timers.filter((t) => t.id !== id)),
  document: Object.assign(page, { createElement: (tag: string) => new El(tag) }),
  requestAnimationFrame: (f: (t: number) => void) => (frames.push(f), 1),
  ResizeObserver: class { constructor(f: typeof sized) { sized = f; } observe() {} unobserve() {} },
  IntersectionObserver: class { constructor(f: typeof seen) { seen = f; } observe() {} unobserve() {} },
  OffscreenCanvas: class { width: number; height: number; constructor(w: number, h: number) { (this.width = w), (this.height = h); } getContext(kind: string) { return kind === "2d" ? pen : null; } transferToImageBitmap() { return { width: this.width, height: this.height, close() {} }; } },
});
/** The page for `ms`, at 60 frames a second. A hidden window gets no frames. */
const run = (ms: number) => {
  for (const end = clock + ms; clock < end; clock += 1000 / 60) {
    for (const t of timers.filter((t) => t.at <= clock)) (timers.splice(timers.indexOf(t), 1), t.f());
    if (page.visibilityState !== "visible") continue;
    const now = frames;
    frames = [];
    for (const f of now) f(clock);
  }
};
type Face = { look: (to?: { x: number; y: number }) => void; hop: () => void };
const { openFace, dotsOf, faceIn } = (await import(new URL("../../ui/src/app/bots/face-live.ts", import.meta.url).href)) as { openFace: (box: unknown, now: object) => { wear: (now: object) => void; end: () => void }; dotsOf: (laid: number, width: number, ratio: number) => number; faceIn: (el: unknown) => Face };
const looks = { shape: "ghost", tint: "teal", style: "matrix", dark: false, moves: true, who: "keel" };
const put = (state: string, more: object = {}, px = 110) => {
  const box = new El("span");
  const now = { ...looks, state, ...more };
  const was = counted;
  const face = openFace(box, now);
  assert.equal(counted, was, "it is drawn before it has a size");
  sized([{ target: box, devicePixelContentBoxSize: [{ inlineSize: px }], contentRect: { width: px / 2 } }]);
  const shown = () => box.inside[0].inside[0];
  assert.deepEqual([counted, shown().width, shown().height], [was + 1, px, px], "a face with a size stays blank, or is soft");
  return {
    box, face, shown, as: faceIn({ querySelector: () => box }),
    wear: (next: object) => face.wear({ ...now, ...next }),
    during: (ms: number) => { const was = counted; run(ms); return counted - was; },
    onScreen: (on: boolean) => seen([{ target: box, isIntersecting: on }]),
  };
};
/** How far a run is from the moment of its loop that the clock says, in ms, for a loop that began at `from`. */
const late = (r: Run, from: number) => { const d = (((clock - r.startTime - (clock - from)) % r.ms) + r.ms * 1.5) % r.ms; return d - r.ms / 2; };

test("A face at rest draws nothing: a bot that sleeps, waits for you or is glad is an image, and an awake one draws its lids once and blinks from those", () => {
  for (const state of ["asleep", "needs", "glad"]) {
    const f = put(state);
    f.during(100);
    assert.equal(f.shown().tag, "img", `${state}: a canvas is a layer of its own, all day`);
    assert.equal(f.during(60_000), 0, state);
    f.face.end();
  }
  const f = put("awake");
  f.during(100);
  assert.ok(f.during(BLINK_EVERY) <= 1);
  const made = painted;
  const lids = f.shown().run!;
  const plays = lids.plays;
  assert.equal(f.during(BLINK_EVERY * 10), 0, "a blink is drawn anew");
  assert.deepEqual([painted, f.shown().run, lids.plays - plays, lids.ms, lids.endless], [made, lids, 10, BLINK_MS, false]);
  // It begins and ends with open eyes, the sheet's first place.
  assert.equal(lids.keys.at(-1)!.transform.replaceAll("-0", "0"), "translate(0px, 0px)");
  assert.equal(frames.length, 0, "a frame is still asked for");
  f.face.end();
});

test("A blink the pointer comes into, or that another state ends, is drawn on from where it was", () => {
  for (const act of [(f: ReturnType<typeof put>) => f.as.look({ x: 1, y: 0 }), (f: ReturnType<typeof put>) => f.wear({ state: "needs" }), (f: ReturnType<typeof put>) => f.as.hop()]) {
    const f = put("awake");
    while (!f.shown().run) run(1000 / 60);
    const lids = f.shown().run!;
    run(50);
    act(f);
    assert.equal(lids.state, "idle", "both are seen");
    assert.ok(f.during(BLINK_MS) > 5, "its eyes jump open");
    run(2000);
    assert.equal(f.during(1000), 0, "it never comes to rest");
    f.face.end();
  }
});

test("A bot at work is drawn 30 times a second for about a second, then goes on from ready pictures at the same moment of its loop, and nothing more is drawn", () => {
  for (const [state, seconds] of [["working", 3.2], ["thinking", 5.6]] as const) {
    const from = clock;
    const f = put(state);
    const a = f.during(900) / 0.9;
    assert.ok(a > 24 && a < 34, `${state}: ${a} a second`);
    assert.equal(f.shown().run, undefined, "a loop is made ready for a turn that may end at once");
    run(400);
    const loop = f.shown().run!;
    assert.deepEqual([loop.ms, loop.endless, loop.state], [seconds * 1000, true, "running"]);
    // Each picture stands around its own moment: half of one ahead.
    assert.ok(Math.abs(late(loop, from) - 1000 / 60) < 1, `${state}: ${late(loop, from)} ms off`);
    assert.ok(loop.keys.length > 40 && loop.keys.every((k, i, all) => k.offset! >= 0 && k.offset! <= 1 && (!i || k.offset! > all[i - 1].offset!)));
    const was = painted;
    assert.equal(f.during(60_000), 0);
    assert.deepEqual([painted - was, frames.length, timers.length], [0, 0, 0], "something still runs beside it");
    // Off screen it stands still, and is at the right moment as it comes back.
    f.onScreen(false);
    assert.equal(loop.state, "paused");
    run(1234);
    f.onScreen(true);
    assert.equal(loop.state, "running");
    assert.ok(Math.abs(late(loop, from) - 1000 / 60) < 1, `${state}, back on screen: ${late(loop, from)} ms off`);
    f.face.end();
    assert.equal(loop.state, "idle");
    run(1100);
    assert.equal(frames.length + timers.length, 0, "it goes on after its face left the page");
  }
});

test("A bot at work off screen or in a hidden window isn't drawn and makes nothing ready, and goes on as it comes back", () => {
  const f = put("working");
  run(200);
  f.onScreen(false);
  run(100);
  const was = painted;
  assert.equal(f.during(400), 0, "off screen");
  f.onScreen(true);
  assert.ok(f.during(100) > 1, "it doesn't come back");
  page.visibilityState = "hidden";
  const then = painted;
  assert.equal(f.during(3000), 0, "in a hidden window");
  assert.ok(painted === then && then - was < 10);
  page.visibilityState = "visible";
  run(500);
  assert.equal(f.shown().run?.endless, true);
  f.face.end();
});

test("Whatever a bot at work does next is drawn from the ready pictures' own moment on: another state, body, colour, look or size", () => {
  for (const next of [{ state: "awake" }, { state: "asleep" }, { shape: "kite" }, { tint: "pink" }, { style: "flat" }, { dark: true }]) {
    const f = put("working");
    run(1500);
    const loop = f.shown().run!;
    assert.ok(loop.endless);
    const was = counted;
    f.wear(next);
    assert.deepEqual([loop.state, counted], ["idle", was + 1], JSON.stringify(next));
    // Into another state it goes a picture at a time; else its new loop is ready within a few.
    assert.ok(f.during(200) > ("state" in next ? 4 : 1), `${JSON.stringify(next)}: it stands still`);
    run(3000);
    const now = f.shown().run;
    assert.equal(now?.endless === true && now.state === "running", !("state" in next), `${JSON.stringify(next)}: no new loop is made ready, or one for a bot that rests`);
    f.face.end();
  }
  const f = put("working");
  run(1500);
  const loop = f.shown().run!;
  sized([{ target: f.box, devicePixelContentBoxSize: [{ inlineSize: 74 }], contentRect: { width: 37 } }]);
  assert.deepEqual([loop.state, f.shown().width], ["idle", 74]);
  f.face.end();
});

test("Signs that look alike are one image drawn once, never blink, and one whose bot starts to work moves and goes back to its image", () => {
  const was = painted;
  const signs = Array.from({ length: 30 }, (_, i) => put("awake", { sign: true, who: `s${i}`, tint: "olive" }, 48));
  assert.equal(painted - was, 1);
  assert.equal(signs[0].during(BLINK_EVERY * 3), 0);
  assert.deepEqual(new Set(signs.map((s) => s.shown().src)).size, 1);
  signs[0].wear({ state: "working" });
  assert.ok(signs[0].during(900) > 20);
  assert.equal(signs[0].shown().tag, "canvas");
  signs[0].wear({ state: "awake" });
  run(1000);
  assert.deepEqual([signs[0].shown().tag, signs[0].shown().src, painted > was + 1], ["img", signs[1].shown().src, true]);
  assert.equal(signs[0].during(BLINK_EVERY * 2), 0);
  for (const s of signs) s.face.end();
});

test("With Faces move off a face is one still image, at work and awake, and turned on again it moves", () => {
  for (const state of ["awake", "working"]) {
    const f = put(state, { moves: false });
    run(100);
    assert.equal(f.shown().tag, "img");
    assert.equal(f.during(20_000), 0, state);
    f.wear({ moves: true });
    run(BLINK_EVERY + 100);
    assert.ok(f.shown().run, state);
    f.face.end();
  }
});

test("A loop too large to keep is drawn as it goes, and all that is kept has a bound that faces give back as they leave", () => {
  // A sticker of 64: two rounds of its loop, for its light.
  const big = put("working", { style: "sticker" }, 195);
  run(2000);
  assert.equal(big.shown().run, undefined);
  assert.ok(big.during(1000) > 24);
  big.face.end();
  const many = () => {
    const faces = Array.from({ length: 24 }, (_, i) => put("working", { who: `m${i}` }));
    run(4000);
    const ready = faces.filter((f) => f.shown().run).length;
    for (const f of faces) f.face.end();
    run(1100);
    return ready;
  };
  const first = many();
  assert.ok(first > 8 && first < 24, `${first} of 24 are kept`);
  assert.equal(many(), first, "what the first ones had is still counted");
});

test("Pictures of still faces are kept up to a number, the oldest going first, and none once no face is on the page", () => {
  const f = put("asleep", { tint: "red" });
  const again = () => { const was = painted; const g = put("asleep", { tint: "red" }); g.face.end(); return painted - was; };
  assert.equal(again(), 0);
  for (let i = 0; i < 130; i++) put("asleep", { sign: true }, 200 + i).face.end();
  assert.equal(again(), 1);
  f.face.end();
  assert.equal(again(), 1);
});

test("Another state, body or look is drawn at once, and a face that left the page leaves nothing in its box", () => {
  const f = put("asleep");
  run(100);
  for (const now of [{ tint: "pink" }, { dark: true }, { style: "flat" }]) {
    const was = counted;
    f.wear(now);
    assert.equal(counted, was + 1, JSON.stringify(now));
    run(100);
  }
  f.wear({ state: "needs" });
  assert.ok(f.during(600) > 10, "it changes in one jump");
  assert.equal(f.during(5000), 0);
  f.face.end();
  assert.equal(f.box.inside.length, 0);
});

test("Every face shares one WebGL surface, lets its memory go when nothing is drawn, is drawn again when the surface goes and when it is back, and is drawn plainly without it", () => {
  const read = (f: string) => readFileSync(new URL(`../../ui/src/app/bots/${f}`, import.meta.url), "utf8");
  const paint = read("face-paint.ts");
  assert.equal(paint.split('getContext("webgl2"').length, 2);
  // Without preventDefault a browser never gives a lost surface back.
  assert.match(paint, /const turn = \(e: Event\) => \{[^}]*e\.preventDefault\(\);\s*parts = undefined;\s*for \(const f of again\) f\(\);/);
  for (const e of ["webglcontextlost", "webglcontextrestored"]) assert.match(paint, new RegExp(`addEventListener\\("${e}", turn\\)`));
  assert.match(paint, /if \(!g \|\| g\.isContextLost\(\)\) return;/);
  assert.match(paint, /if \(drawn\) return drawn;[\s\S]*plain\(c, p,/);
  assert.match(paint, /resting = window\.setTimeout\(\(\) => gl && wide\(gl, 1, 1\), REST_MS\);/);
  const live = read("face-live.ts");
  // What a face showed was on the surface that went: it is drawn anew, ready pictures and still ones too.
  assert.match(live, /onSurface\(\(\) => \{\s*stills\.clear\(\);\s*for \(const f of faces\.values\(\)\) f\.live\(/);
  assert.match(live, /if \(!due\.size\) rest\(\);\s*else if/);
  // Nothing here asks the page where or how large anything is: that would lay it out anew for each face.
  assert.doesNotMatch(live, /getBoundingClientRect|offsetWidth|clientWidth|getComputedStyle/);
});

test("A face is drawn in the screen's own dots at any zoom, and as sharp where a browser only plays a sharper screen", () => {
  // Measured in Electron on a Retina screen, at 100% and at 125%.
  assert.equal(dotsOf(110, 55, 2), 110);
  assert.equal(dotsOf(138, 55, 2.5), 138);
  // Between two dots the screen's own count holds, or the picture would be stretched by one.
  assert.equal(dotsOf(137, 55, 2.5), 137);
  // A test browser told to be twice as sharp still counts 55.
  assert.equal(dotsOf(55, 55, 2), 110);
});
