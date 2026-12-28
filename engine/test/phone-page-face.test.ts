/*
  Bots' faces on the phone (ui/src/phone/PhoneFace.tsx, face-box.ts): the app's own drawing, in browsers the app never runs in.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(new URL(`../../ui/src/${f}`, import.meta.url), "utf8");
type Hear = (list: unknown[], all: unknown) => void;
/** A page's own observer: Safari's, which knows no size in the screen's dots and refuses to be asked for it, or one that tells it. */
function browser(tells: boolean) {
  const seen: { el: unknown; box?: string }[] = [];
  let hear: Hear | undefined;
  class Observer {
    constructor(f: Hear) {
      hear = f;
    }
    observe(el: unknown, o?: { box?: string }) {
      if (o?.box === "device-pixel-content-box" && !tells) throw new TypeError("Type error");
      seen.push({ el, ...(o?.box ? { box: o.box } : {}) });
    }
  }
  class Entry {}
  if (tells) Object.defineProperty(Entry.prototype, "devicePixelContentBoxSize", { get: () => [] });
  Object.assign(globalThis, { ResizeObserver: Observer, ResizeObserverEntry: Entry, devicePixelRatio: 3 });
  return { Observer, seen, say: (entry: object) => hear!([entry], undefined) };
}
const now = () => (globalThis as unknown as { ResizeObserver: new (f: Hear) => { observe: (el: unknown, o?: object) => void } }).ResizeObserver;

test("Where a browser refuses to tell a box's size in the screen's own dots, as Safari does, a face is asked for all the same and told it", async () => {
  const b = browser(false);
  await import("../../ui/src/phone/face-box.ts?safari" as string);
  const told: { target: unknown; contentRect: { width: number }; devicePixelContentBoxSize: { inlineSize: number }[] }[] = [];
  // As face-live.ts does it.
  const sizes = new (now())((list) => told.push(...(list as typeof told)));
  sizes.observe("a face", { box: "device-pixel-content-box" });
  assert.deepEqual(b.seen, [{ el: "a face" }]);
  b.say({ target: "a face", contentRect: { width: 70.15, height: 70.15 } });
  assert.deepEqual(told, [{ target: "a face", contentRect: { width: 70.15, height: 70.15 }, devicePixelContentBoxSize: [{ inlineSize: 210, blockSize: 210 }] }]);
});

test("A browser that tells it is left as it is", async () => {
  const b = browser(true);
  await import("../../ui/src/phone/face-box.ts?others" as string);
  assert.equal(now(), b.Observer);
});

test("The phone's faces are the app's own drawing in Matrix, with that put right before it is read, and stand still where motion is reduced", () => {
  const face = read("phone/PhoneFace.tsx");
  const order = [...face.matchAll(/^import .*?"([^"]+)";$/gm)].map((m) => m[1]);
  assert.equal(order[0], "./face-box.ts", "face-live.ts makes its observer as it is loaded");
  assert.ok(order.includes("../app/bots/face-live.ts"));
  assert.match(face, /style: "matrix", dark: isDark, moves: !still, who/);
  assert.match(read("app/bots/face-live.ts"), /observe\(box, \{ box: "device-pixel-content-box" \}\)/, "what face-box.ts is for");
  // The room round a face, and the hole its ready pictures move behind, are the app's.
  const rule = (css: string, of: string) => css.slice(css.indexOf(`${of} {`)).split("}")[0].replace(/\s+/g, " ");
  for (const part of ["top: -26.25%", "left: -26.25%", "width: 152.5%", "height: 152.5%"]) assert.ok(rule(read("phone/phone.css"), ".ph-face-pic").includes(part) && rule(read("app/bots/bots.css"), ".lc-face > :is(.lc-face-pic, i)").includes(part), part);
  for (const part of ["position: absolute", "display: block", "overflow: hidden"]) assert.ok(rule(read("phone/phone.css"), ".ph-face-pic > span").includes(part) && rule(read("app/bots/bots.css"), ".lc-face-pic > span").includes(part), part);
});
