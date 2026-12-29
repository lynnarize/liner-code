/*
  How often a page the app shows may move: the script that goes first in every one of them (contracts/src/pace.ts), run here in a
  stand-in window whose refreshes the test hands out, and the app's rules for when a page may slow down (ui/src/app/pace-rules.ts).
  What Chromium does with several frames is held in desktop/test/frame-pace.test.ts. Run with `node --test engine/test/pace.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, get } from "node:http";
import { join } from "node:path";
import { PACE, PACE_SLOW, paceName } from "../../contracts/src/index.ts";
import { Proxies } from "../src/proxy.ts";
import { PACE_STILL, paceEnds, paceOf, STILL_MS, TOUCHED_MS, WATCHED_MS } from "../../ui/src/app/pace-rules.ts";
import { designBox } from "../../ui/src/app/browserFrame.ts";
import { documentOf } from "../../ui/src/app/page-doc.ts";

type Msg = Record<string, unknown>;
/** A page's window with the script in it: `refresh` runs what waits for a frame of the screen, as Chromium would, at a time. */
function page(framed = true, more: Record<string, unknown> = {}) {
  let waiting: ((t: number) => void)[] = [];
  const heard: [string, (e: unknown) => void][] = [];
  const said: Msg[] = [];
  const errors: unknown[] = [];
  const parent = { postMessage: (m: Msg) => void said.push(m) };
  const w: Record<string, unknown> = {
    requestAnimationFrame(f: unknown) {
      if (typeof f !== "function") throw new TypeError("The callback provided as parameter 1 is not a function.");
      return waiting.push(f as (t: number) => void);
    },
    cancelAnimationFrame() {},
    addEventListener: (k: string, f: (e: unknown) => void) => void heard.push([k, f]),
    reportError: (e: unknown) => void errors.push(e),
    setTimeout,
    ...more,
  };
  w.parent = framed ? parent : w;
  new Function("window", PACE)(w);
  const post = (data: unknown, source: unknown = parent) => {
    let stopped = false;
    for (const [k, f] of heard) if (k === "message") f({ data, source, stopImmediatePropagation: () => (stopped = true) });
    return stopped;
  };
  return {
    raf: w.requestAnimationFrame as (f: unknown) => number,
    caf: w.cancelAnimationFrame as (id: number) => void,
    refresh(t: number) {
      const now = waiting;
      waiting = [];
      for (const f of now) f(t);
    },
    fire: (k: string) => heard.filter((x) => x[0] === k).forEach((x) => x[1]({})),
    post,
    said,
    errors,
    w,
  };
}
/** An animation, as pages write one; how many times it was drawn. */
const moving = (p: ReturnType<typeof page>) => {
  const drawn: number[] = [];
  const draw = (t: number) => {
    drawn.push(t);
    p.raf(draw);
  };
  p.raf(draw);
  return drawn;
};
/** A second of a screen, each refresh brought round `times` over. */
const second = (p: ReturnType<typeof page>, hz: number, times = 1, from = 1000) => {
  for (let i = 0; i < hz; i++) for (let n = 0; n < times; n++) p.refresh(from + (i * 1000) / hz);
};

test("an animation is drawn once a refresh however many frames beside it bring the refresh round again", () => {
  const p = page();
  const drawn = moving(p);
  second(p, 60, 8);
  assert.equal(drawn.length, 60);
  assert.equal(new Set(drawn).size, 60, "each at a time of its own");
});

test("asked to go slower it draws at half of a 60 Hz screen's refreshes, with true times, and at all of them again when told", () => {
  const p = page();
  const drawn = moving(p);
  p.post({ __linerPace: PACE_SLOW });
  second(p, 60);
  assert.equal(drawn.length, 30);
  assert.ok(drawn.every((t, i) => !i || Math.abs(t - drawn[i - 1] - 1000 / 30) < 0.01), "evenly, so it doesn't stutter");
  p.post({ __linerPace: 0 });
  second(p, 60, 1, 5000);
  assert.equal(drawn.length, 90);
});

test("only the window round the page sets its pace, and the page's own listeners hear nothing of it", () => {
  const p = page();
  const drawn = moving(p);
  assert.equal(p.post({ __linerPace: 1 }, {}), false, "said by somebody else");
  second(p, 60);
  assert.equal(drawn.length, 60);
  assert.equal(p.post({ __linerPace: PACE_SLOW }), true);
  assert.equal(p.post({ hello: "page" }), false, "the page's own messages go on to it");
  assert.equal(p.post("text"), false);
});

test("cancelling works before a drawing and from inside one, and one that throws stops nobody else", () => {
  const p = page();
  const ran: string[] = [];
  p.caf(p.raf(() => ran.push("cancelled")));
  let later = 0;
  p.raf(() => {
    ran.push("first");
    p.caf(later);
    throw new Error("the page's own");
  });
  later = p.raf(() => ran.push("cancelled by the one before it"));
  p.raf(() => ran.push("last"));
  p.refresh(10);
  p.refresh(20);
  assert.deepEqual(ran, ["first", "last"]);
  assert.equal((p.errors[0] as Error).message, "the page's own", "said as an error of the page");
  assert.throws(() => p.raf("no"), /not a function/);
});

test("what is asked for during a drawing waits for the next one, as in any browser", () => {
  const p = page();
  const ran: string[] = [];
  p.raf(() => (ran.push("one"), p.raf(() => ran.push("two"))));
  p.refresh(10);
  assert.deepEqual(ran, ["one"]);
  p.refresh(26);
  assert.deepEqual(ran, ["one", "two"]);
});

test("a page says it is there and when it is touched, at most once a second; a frame inside it speaks through it", () => {
  const p = page();
  assert.deepEqual(p.said, [{ __linerPaced: true }]);
  for (let i = 0; i < 50; i++) p.fire("pointermove");
  assert.deepEqual(p.said.slice(1), [{ __linerTouched: true }]);
  const inner: Msg[] = [];
  const kid = { postMessage: (m: Msg) => void inner.push(m) };
  assert.equal(p.post({ __linerPaced: true }, kid), true);
  p.post({ __linerPace: PACE_SLOW });
  assert.deepEqual(inner, [{ __linerPace: 0 }, { __linerPace: PACE_SLOW }]);
  const alone = page(false);
  assert.deepEqual(alone.said, [], "a page in a window of its own has nobody to ask");
});

test("a page whose scripts ran before its window had a size hears a resize when it has one, once, and not when Chromium says so itself", () => {
  const sent: string[] = [];
  const more = () => ({ innerWidth: 0, Event: class { type: string; constructor(type: string) { this.type = type; } }, dispatchEvent: (e: { type: string }) => void sent.push(e.type) });
  const p = page(true, more());
  p.refresh(10);
  assert.deepEqual(sent, [], "no size yet");
  p.w.innerWidth = 1280;
  for (const t of [20, 30, 40]) p.refresh(t);
  assert.deepEqual(sent, ["resize"]);
  const told = page(true, more());
  told.w.innerWidth = 1280;
  told.fire("resize");
  told.refresh(10);
  assert.deepEqual(sent, ["resize"]);
});

test("a page drawn at a known width is stopped before its own scripts while its window isn't that wide yet, and says when it is; it is never held for good", () => {
  const load = (name: string, innerWidth: number) => {
    const timers: (() => void)[] = [];
    let stopped = 0;
    const p = page(true, { name, innerWidth, stop: () => void stopped++, setTimeout: (f: () => void) => void timers.push(f) });
    return { p, stopped: () => stopped, pass: () => timers.splice(0).forEach((f) => f()) };
  };
  const early = load(paceName(1280), 448);
  assert.equal(early.stopped(), 1);
  early.pass();
  assert.deepEqual(early.p.said, [], "it says nothing until then");
  early.p.w.innerWidth = 1279;
  early.pass();
  assert.deepEqual(early.p.said, [{ __linerHeld: true }], "a pixel is the zoom's rounding");
  early.pass();
  assert.equal(early.p.said.length, 1);
  const never = load(paceName(1280), 0);
  for (let i = 0; i < 400; i++) never.pass();
  assert.deepEqual(never.p.said, [{ __linerHeld: false }]);
  // A slow computer's timers come far apart, so it is the time that counts there: 150 of them were a quarter of a minute with nothing to see.
  const now = Date.now;
  let clock = now();
  try {
    Date.now = () => clock;
    const slow = load(paceName(1280), 0);
    for (let i = 0; i < 30; i++) (clock += 100), slow.pass();
    assert.deepEqual(slow.p.said, [], "three seconds are given");
    (clock += 100), slow.pass();
    assert.deepEqual(slow.p.said, [{ __linerHeld: false }]);
  } finally {
    Date.now = now;
  }
  for (const [name, width] of [[paceName(1280), 1280], ["", 448], ["the page's own", 448]] as const) {
    const p = load(name, width);
    assert.equal(p.stopped(), 0, `${name || "no name"} at ${width}`);
    assert.deepEqual(p.p.said, [{ __linerPaced: true }]);
  }
});

test("a page you are at goes at every refresh; its agent at work, another app in front or a minute without a touch slow it, and pointing at it brings it back", () => {
  const at = { app: 0, page: Infinity, front: true };
  assert.equal(paceOf(undefined, at), 0);
  assert.equal(paceOf(undefined, { ...at, app: WATCHED_MS }), PACE_SLOW);
  assert.equal(paceOf(undefined, { ...at, front: false }), PACE_SLOW);
  assert.equal(paceOf("work", at), PACE_SLOW);
  for (const kind of ["work", undefined] as const) for (const front of [true, false]) assert.equal(paceOf(kind, { app: 0, page: 0, front }), 0, `${kind} ${front}`);
  for (const kind of ["small", "canvas"] as const) assert.equal(paceOf(kind, { app: 0, page: 0, front: true }), PACE_SLOW, `${kind}: never needs them all`);
});

test("the timer looks again just when a pace ends, and not at all once only a touch can change it", () => {
  for (const kind of ["work", undefined] as const)
    for (const front of [true, false])
      for (const page of [0, 3000, Infinity]) {
        const w = { app: 1000, page, front };
        const ends = paceEnds(kind, w);
        if (paceOf(kind, w)) assert.equal(ends, null);
        else {
          assert.equal(paceOf(kind, { app: w.app + ends! - 1, page: w.page + ends! - 1, front }), 0);
          assert.equal(paceOf(kind, { app: w.app + ends!, page: w.page + ends!, front }), PACE_SLOW);
        }
      }
  assert.equal(paceEnds("work", { app: 0, page: 0, front: true }), TOUCHED_MS);
  assert.equal(paceEnds("small", { app: 0, page: 0, front: true }), null);
});

test("every kind of page the app shows has it before the page's own scripts", async () => {
  const doc = documentOf("p", "<script>mine()</script>", {});
  assert.ok(doc.includes(PACE) && doc.indexOf(PACE) < doc.indexOf("mine()"), "a page in the chat");
  const src = (f: string) => readFileSync(join(import.meta.dirname, "../../ui/src/app", f), "utf8");
  assert.match(src("Design.tsx"), /SHIM = `<script>\$\{PACE\}<\/script>/, "a design in the chat, a version of one and the panel's small view");
  assert.match(src("design/Frame.tsx"), /">\$\{PACE\}window\.__linerComputed|`>\$\{PACE\}window\.__linerComputed|>\$\{PACE\}window\.__linerComputed/, "a frame of the canvas");
  const dev = createServer((_, r) => void r.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><script>mine()</script>"));
  await new Promise<void>((ok) => dev.listen(0, "127.0.0.1", ok));
  const proxies = new Proxies();
  try {
    const base = await proxies.url((dev.address() as { port: number }).port);
    const probe = await new Promise<string>((ok, no) => void get(`${base}/__liner/probe.js`, (r) => { let b = ""; r.on("data", (c) => (b += c)).on("end", () => ok(b)); }).on("error", no));
    assert.ok(probe.startsWith(PACE), "a page in the Browser, and a live frame");
  } finally {
    proxies.closeAll();
    dev.close();
  }
});

test("a design is drawn smaller by zoom, never by a transform, wherever one is shown", () => {
  assert.deepEqual(designBox(1280, 800, 0.35), { width: 1280, height: 800, zoom: 0.35 });
  assert.deepEqual(designBox(390, 844, 1), { width: 390, height: 844 });
  for (const f of ["Design.tsx", "DesignMini.tsx"]) {
    const text = readFileSync(join(import.meta.dirname, "../../ui/src/app", f), "utf8");
    assert.doesNotMatch(text, /height: [\w.]+, transform: /, `${f}: a page under a transform draws every pixel of its own size`);
  }
});

test("A preview that stands still draws its first frames and then no more, whatever you touch", () => {
  const at = { app: 0, page: 0, front: true };
  assert.equal(paceOf("still", { ...at, loaded: 0 }), PACE_SLOW);
  assert.equal(paceEnds("still", { ...at, loaded: 500 }), STILL_MS - 500);
  assert.equal(paceOf("still", { ...at, loaded: STILL_MS }), PACE_STILL);
  assert.equal(paceEnds("still", { ...at, loaded: STILL_MS }), null);
  const p = page();
  const drawn = moving(p);
  p.refresh(0);
  p.post({ __linerPace: PACE_STILL });
  for (let t = 16; t < 600_000; t += 997) p.refresh(t);
  assert.equal(drawn.length, 1, "it moves on");
});
