/*
  Which rows of a long list are drawn whole. Every session has its row in the page always, with its name and what a press on it
  does, so the arrows, ⌘1 to ⌘9, a ⇧-click's run, a drag and a screen reader reach them all; the rest of a row (its time, sign, words, logo and
  buttons, some twenty parts) is drawn only near what is in view. With 1,500 sessions and no folders the page held 33,000 parts, and
  one session moving to the top cost it 200 ms. (`content-visibility: auto` on the rows would be quicker still, and takes the ones out
  of view from a screen reader: 25 of 500 were left.) No React and no alias imports, so plain Node can test it (engine/test/near-rows.test.ts).
*/

/** So many screens past each edge a row is made whole, and so many before it is let go: apart, so a scroll to and fro redraws nothing. */
const COMES = 1;
const GOES = 2;
/** What a list with no height yet (just opened, or hidden) is taken to show. */
const UNSEEN = 900;

/** The first of `n` places, whose tops only grow, that is at `y` or below it; `n` when none is. It asks for few of them, as each is read from the page. */
export function firstAt(n: number, topOf: (i: number) => number, y: number): number {
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (topOf(mid) >= y) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** The rows within `screens` of the view, as [from, to): the one an edge cuts through is in. `topOf` is from the top of the list. */
export function rangeNear(n: number, topOf: (i: number) => number, view: { top: number; height: number }, screens: number): [number, number] {
  const h = view.height || UNSEEN;
  return [Math.max(0, firstAt(n, topOf, view.top - h * screens) - 1), firstAt(n, topOf, view.top + h * (1 + screens))];
}

/**
  The rows that are whole now, told to each row alone: one coming near redraws that row and nothing else. `look` is called as the list
  scrolls, changes or is made another size; `keep` says which rows stay whole wherever they are (the one the keyboard is in).
*/
export function nearRows() {
  let near = new Set<string>();
  const hears = new Map<string, () => void>();
  return {
    is: (id: string) => near.has(id),
    /** A row's own ear, for as long as it is in the page. */
    on: (id: string, fn: () => void) => {
      hears.set(id, fn);
      return () => void (hears.get(id) === fn && hears.delete(id));
    },
    look: (ids: readonly string[], topOf: (i: number) => number, view: { top: number; height: number }, keep: (id: string) => boolean = () => false) => {
      const [from, to] = rangeNear(ids.length, topOf, view, COMES);
      const [first, past] = rangeNear(ids.length, topOf, view, GOES);
      const next = new Set(ids.slice(from, to));
      for (let i = first; i < past; i++) if (near.has(ids[i])) next.add(ids[i]);
      for (const id of near) if (!next.has(id) && keep(id)) next.add(id);
      const was = near;
      near = next;
      for (const id of was) if (!next.has(id)) hears.get(id)?.();
      for (const id of next) if (!was.has(id)) hears.get(id)?.();
    },
  };
}
export type NearRows = ReturnType<typeof nearRows>;

/**
  The rows to draw anew where they stand now, when a few went up past many. React keeps the element of a row that went up and puts
  every row it passed into the page again: one session from place 900 to the top moved 900 rows. Drawn anew it is one row put in, and
  the rest are left alone. None when React's own way moves no more than that (a row that went down), or when one of them is in use (`used`):
  the keyboard, a menu or a name being typed would be lost with it. A row new to the list is no move.
*/
export function drawnAnew(was: readonly string[], now: readonly string[], used: (id: string) => boolean = () => false): Set<string> {
  const at = new Map(was.map((id, i) => [id, i]));
  let last = -1;
  let moves = 0;
  for (const id of now) {
    const i = at.get(id);
    if (i === undefined) continue;
    if (i < last) moves++;
    else last = i;
  }
  const up: string[] = [];
  let least = Infinity;
  for (let k = now.length - 1; moves > 0 && k >= 0; k--) {
    const i = at.get(now[k]);
    if (i === undefined) continue;
    if (i > least) up.push(now[k]);
    else least = i;
  }
  return new Set(up.length < moves && !up.some(used) ? up : []);
}
