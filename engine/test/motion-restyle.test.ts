/*
  What moves beside, under or around a chat doesn't work the whole chat out again on every frame: its words are laid out once at the
  width they end with, the message box takes its room once for a line more, and an edge that is dragged says its place only to what
  stands on it. Run with `node --test engine/test/motion-restyle.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// By its address: it is a part of the page, and the engine's own types know nothing of one.
const { watchFoot, wordsOnce } = await import(new URL("../../ui/src/app/session-moves.ts", import.meta.url).href);

const src = (name: string) => readFileSync(new URL(`../../ui/src/app/${name}`, import.meta.url), "utf8");
const sheet = (name: string) => src(name).replace(/\/\*[\s\S]*?\*\//g, "");

/** Sets what a browser has and Node doesn't, for one test. */
const given = async (names: Record<string, unknown>, run: () => void | Promise<void>) => {
  const g = globalThis as Record<string, unknown>;
  const had = Object.fromEntries(Object.keys(names).map((k) => [k, Object.getOwnPropertyDescriptor(g, k)]));
  for (const [k, v] of Object.entries(names)) Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
  try {
    await run();
  } finally {
    for (const [k, d] of Object.entries(had)) d ? Object.defineProperty(g, k, d) : delete g[k];
  }
};

test("A line more in the message box takes its room from the chat once, not again on every frame it grows", async () => {
  let resized = () => {};
  class ResizeObserver {
    constructor(run: () => void) {
      resized = run;
    }
    observe() {}
    disconnect() {}
  }
  await given({ ResizeObserver }, () => {
    let high = 44;
    let growing = false;
    const field = { get offsetHeight() { return high; }, getAnimations: () => (growing ? [{ effect: { getKeyframes: () => [{ height: "44px" }, { height: "66px" }] } }] : []) };
    const foot = { get offsetHeight() { return 102 + high; }, querySelector: (q: string) => (q === ".lc-tray textarea.lc-field" ? field : null) };
    const rooms: string[] = [];
    const page = { style: { setProperty: (_: string, v: string) => void rooms.push(v) } };
    let followed = 0;
    watchFoot({ foot: foot as never, thread: () => page as never, chat: () => null, follow: () => void followed++ });
    resized();
    growing = true;
    for (high of [44, 52, 57, 61, 63, 64, 65, 66]) resized();
    growing = false;
    resized();
    assert.deepEqual(rooms, ["146px", "168px"], "every message in the chat was styled again on each frame of a new line");
    assert.equal(followed, 1);
  });
});

test("The words of a chat take the width they end with at once, stay at its end, and are let go after the move", async () => {
  class CSSTransition {
    currentTime = 0;
    effect = { getComputedTiming: () => ({ endTime: 300 }) };
  }
  const waits: { run: () => void; ms: number }[] = [];
  const windowed = { setTimeout: (run: () => void, ms: number) => waits.push({ run, ms }), clearTimeout: () => {} };
  await given({ CSSTransition, window: windowed }, () => {
    const move = new CSSTransition();
    const kept: Record<string, string> = {};
    const scroll = { scrollHeight: 5000, clientHeight: 800, scrollTop: 4200, getAnimations: () => [] };
    const words = {
      dataset: {} as Record<string, string>,
      style: { setProperty: (k: string, v: string) => void (kept[k] = v), removeProperty: (k: string) => void delete kept[k] },
      // 720 wide now, 584 once the column has moved.
      get offsetWidth() { return 720 - (136 * move.currentTime) / 300; },
      closest: () => scroll,
    };
    const body = {
      dataset: {} as Record<string, string>,
      getAnimations: () => [move],
      closest: () => null,
      querySelectorAll: (q: string) => (q === ".lc-scroll" ? [scroll] : [words]),
    };
    wordsOnce(body as never);
    assert.equal(kept["--lc-words"], "584px");
    assert.ok("words" in words.dataset && "lists" in body.dataset);
    assert.equal(move.currentTime, 0, "the measure left the panel at its end, so it no longer slid");
    assert.equal(scroll.scrollTop, 5000, "the last lines dipped as the words were laid out again");
    assert.equal(waits.length, 1);
    assert.ok(waits[0].ms >= 300 && waits[0].ms < 400);
    waits[0].run();
    assert.deepEqual([kept, words.dataset, body.dataset], [{}, {}, {}], "the chat kept a width of its own after the move");
  });
});

test("The panel of a session, a bot's profile and what a scan found all lay the chat's words out once", () => {
  for (const name of ["Session.tsx", "bots/BotChat.tsx", "security/ScanSession.tsx"]) assert.match(src(name), /\bwordsOnce\(/, `${name} breaks its lines again at every frame`);
  assert.match(sheet("app.css"), /\.lc-body\[data-lists\] \.lc-tl\[data-words\] \.lc-blk > \.lc-md[^{]*\{\s*width: var\(--lc-words\);/);
});

test("Dragging the list's edge doesn't change a width the whole app inherits until it is let go", () => {
  const rail = src("SideRail.tsx");
  const move = rail.slice(rail.indexOf("onPointerMove="), rail.indexOf("onPointerUp="));
  assert.match(move, /requestAnimationFrame\(\(\) => follow\(d\.now\)\)/);
  assert.doesNotMatch(move, /\bset\(/, "every pixel of a drag styles the whole window again");
  const follow = rail.slice(rail.indexOf("const follow ="), rail.indexOf("// The width you kept"));
  assert.doesNotMatch(follow, /--lc-side/);
  assert.match(rail, /if \(d\.now !== d\.w\) set\(d\.now\);\s*follow\(undefined\);/, "the width let go of isn't the one kept, or the drag's own stays on");
});

test("Dragging the edge between two chats says its share to the page alone, not to all that stands in the chats", () => {
  const css = sheet("halves.css");
  for (const half of ["--lc-half-a", "--lc-half-b"]) assert.match(css, new RegExp(`@property ${half} \\{\\s*syntax: "\\*";\\s*inherits: false;`), `${half} is handed down to both chats`);
});
