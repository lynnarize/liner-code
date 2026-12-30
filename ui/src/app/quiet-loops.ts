/*
  A looping animation that wakes nothing.

  React's root listens for every event there is, `animationiteration` among them, and while anything on the page listens for that
  one, Chromium wakes the page as each loop of each animation comes round, and works out its styles again. A session at work shows
  a few marks that loop, nine pixels each, so the page was woken some forty times a second for an event nothing in the app takes
  (quiet-loops.test.ts holds that). Never listened for, a loop is left to the part that draws it, and looks the same.

  Loaded before React makes its root (main.tsx). The app has no `onAnimationIteration`: one written would never be called.
*/
type Listens = { addEventListener(type: string, ...rest: never[]): void };

export function quietLoops(target: Listens) {
  const listen = target.addEventListener;
  target.addEventListener = function (this: Listens, type: string, ...rest: never[]) {
    if (type !== "animationiteration") listen.call(this, type, ...rest);
  };
}

if ("document" in globalThis) quietLoops(EventTarget.prototype as unknown as Listens);
