/*
  How often a page the app shows may move: the first script in every page an agent made or you opened in the app (the Browser's
  probe, engine/src/proxy.ts; a design's frame, ui/src/app/design/Frame.tsx; the designs and pages in the chat, Design.tsx and
  page-doc.ts). It does three things.

  - Once a refresh, never more: it stands in for the page's requestAnimationFrame. Frames with no origin share one process, and there Chromium runs the animations of all of them
    again for each frame on the page: four moving frames were drawn 16 times a refresh, eight 64 times, and the Mac ran hot
    over a canvas that looked still enough. A run at a time already drawn waits for the next one.
  - Slower when asked. The app (ui/src/app/pace.ts) says how many times a second is enough: PACE_SLOW for a page drawn small, one
    on a canvas, one its agent works on or one nobody watches, 0 for every refresh. The page is told nothing and still sees true
    times, so what moves by the clock goes as fast as ever, in fewer steps.
  - Sees that a page knows its size. A frame that starts a process of its own runs its first scripts before Chromium has told it its
    size or its zoom, one time in three: a canvas made as large as the window came out empty, or a third of the frame. A page the app
    draws at a width it knows has that width in its frame's name (paceName): while it isn't true yet the page is stopped before any
    script of its own, and the app loads it again once it is. One with no name, 0 wide at first, hears a resize when its size comes.

  The page and the app talk by postMessage: the page says it is there and when it is touched, the app answers with a pace. Frames
  inside the page speak through the page. None of it reaches the page's own listeners. Every element of the page is as it was:
  its size, its devicePixelRatio and its styles are never touched.

  It is text, not a function handed over as text, so what a bundler does to a function never ends up in somebody's page. Held by
  engine/test/pace.test.ts, and in real Electron by desktop/test/frame-pace.test.ts.
*/

/** Times a second for a page that may go slower: still moving, at half the work. */
export const PACE_SLOW = 30;

/** The name of a frame whose page is laid out `width` wide: its page doesn't start before it is. */
export const paceName = (width: number) => `liner-wide:${width}`;

export const PACE = `((w) => {
  const raf = w.requestAnimationFrame, caf = w.cancelAnimationFrame;
  if (typeof raf !== "function" || w.__linerPacer) return;
  try { Object.defineProperty(w, "__linerPacer", { value: true }); } catch { return; }
  const say = (m) => { try { w.parent.postMessage(m, "*"); } catch {} };
  const wide = w.parent !== w && /^liner-wide:(\\d+)$/.exec(w.name);
  // A pixel either way is the zoom's rounding.
  const right = () => Math.abs(w.innerWidth - Number(wide[1])) < 2;
  if (wide && !right()) {
    // So many looks, and never longer than three seconds: a slow computer's timers come far apart, and the page is empty until then.
    const since = Date.now();
    let looks = 0;
    // A timer, not a refresh: a page stopped here has no body, and Chromium gives it none.
    const again = () => (right() || ++looks > 150 || Date.now() - since > 3000 ? say({ __linerHeld: right() }) : w.setTimeout(again, 8));
    w.stop();
    w.setTimeout(again, 0);
    return;
  }
  let least = 0, last = -1, asked = false, ids = 0, touched = -Infinity;
  let queue = new Map(), running = new Map();
  const ask = () => { asked = true; raf.call(w, tick); };
  const tick = (t) => {
    asked = false;
    if (!queue.size) return;
    // This refresh was drawn already (a frame beside this one brought it round again), or it comes too soon for the pace.
    if (last >= 0 && (t === last || (t > last && t - last < least))) return ask();
    last = t;
    running = queue;
    queue = new Map();
    for (const f of running.values()) {
      // One that throws doesn't stop the ones after it, and its error is said as the page's own.
      try { f(t); } catch (e) { w.reportError ? w.reportError(e) : w.setTimeout(() => { throw e; }); }
    }
    running = new Map();
  };
  w.requestAnimationFrame = function requestAnimationFrame(f) {
    // Anything but a function is refused in the browser's own words.
    if (typeof f !== "function") return raf.apply(w, arguments);
    queue.set(++ids, f);
    if (!asked) ask();
    return ids;
  };
  w.cancelAnimationFrame = function cancelAnimationFrame(id) {
    if (!arguments.length) return caf.apply(w, arguments);
    queue.delete(Number(id));
    running.delete(Number(id));
  };
  if (w.parent === w) return;
  if (w.innerWidth === 0) {
    let heard = false;
    w.addEventListener("resize", () => { heard = true; }, { once: true });
    const sized = () => { if (heard) return; if (w.innerWidth === 0) return void raf.call(w, sized); w.dispatchEvent(new w.Event("resize")); };
    raf.call(w, sized);
  }
  let pace = 0;
  const kids = new Set();
  const tell = (to) => { try { to.postMessage({ __linerPace: pace }, "*"); } catch {} };
  const touch = () => { const now = Date.now(); if (now - touched > 1000) { touched = now; say({ __linerTouched: true }); } };
  w.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || typeof d !== "object") return;
    if (typeof d.__linerPace === "number" && e.source === w.parent) {
      pace = d.__linerPace > 0 ? d.__linerPace : 0;
      // Well under the time between two drawings: a screen's refreshes don't fall exactly on it, and one just short would wait a whole refresh more.
      least = pace ? 650 / pace : 0;
      for (const k of kids) tell(k);
    } else if (d.__linerPaced === true && e.source) {
      kids.add(e.source);
      tell(e.source);
    } else if (d.__linerTouched === true && kids.has(e.source)) touch();
    else return;
    e.stopImmediatePropagation();
  });
  for (const k of ["pointermove", "pointerdown", "wheel", "keydown"]) w.addEventListener(k, touch, { capture: true, passive: true });
  say({ __linerPaced: true });
})(window);`;
