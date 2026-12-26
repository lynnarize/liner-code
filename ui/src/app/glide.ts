/*
  How a list's parts move when the list changes: what stays glides from its old place to its new one, what is new fades in,
  and what went may leave a picture of itself that fades where it stood. The list is laid out once, in its new shape, and the
  moves run on the compositor (translate and opacity), so a long list costs no more than a short one. The sums are in
  motion.ts, apart from the page so the tests can run them; here is the part that reads and moves the elements.
  Also here, since a list and a pop-up need the same thing: the picture itself (pictureOf, partingOf), for a part whose
  owner takes it out of the page while it still shows.
*/
import { useLayoutEffect, useRef } from "react";
import { EASE_IN, EXIT_SLACK, MOTION, movesOf, pulled, sameSpots, SETTLE, type Spot, type View } from "./motion.ts";

/** What runs a glide carries, so the next change can find it and carry on from it. */
export const GLIDE = "lc-glide";
/** A part that is new in the list: its fade, and the wait before it, so what is gliding off its place has mostly gone. */
export const CAME = { ms: 160, wait: 60 } as const;
/** So many new parts fade, and so many gone ones leave a picture; past that a list has been filled or emptied, not changed. */
export const FEW = 3;

/* ---------- The page ---------- */

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where `el` sits in `root` by the layout: offsets, which neither a glide's translate nor a scroll moves. `root` must be positioned. */
export function spotIn(el: HTMLElement, root: HTMLElement): Spot {
  let x = 0;
  let y = 0;
  for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) {
    x += n.offsetLeft;
    y += n.offsetTop;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

/** How far a running glide holds `el` from its place at this moment. */
const heldAt = (el: HTMLElement) => {
  const t = getComputedStyle(el).translate;
  if (!t || t === "none") return { x: 0, y: 0 };
  const [x, y] = t.split(" ").map(parseFloat);
  return { x: x || 0, y: y || 0 };
};

/** What a picture must not carry: names the app finds parts by, what makes it speak or take the keyboard, and what makes it join a form's group. */
const NAMES = ["id", "name", "for", "tabindex", "autofocus", "data-autofocus", "data-row", "data-bot", "data-folder", "data-fd", "data-band", "data-id", "data-current", "data-anchor", "data-hint", "data-tip", "title", "aria-current", "aria-live", "role"];

/**
  A still picture of a part: a copy nobody can press, reach or hear, its lists scrolled and its fields filled as they were.
  `at` puts its scrolls back, once it is in the page.
*/
export function pictureOf(el: HTMLElement): { el: HTMLElement; at: () => void } {
  const copy = el.cloneNode(true) as HTMLElement;
  const from = [el, ...el.querySelectorAll<HTMLElement>("*")];
  const to = [copy, ...copy.querySelectorAll<HTMLElement>("*")];
  const scrolls: [HTMLElement, number, number][] = [];
  from.forEach((a, i) => {
    const b = to[i];
    if (a.scrollTop || a.scrollLeft) scrolls.push([b, a.scrollLeft, a.scrollTop]);
    // Its name goes before its state: two radios of one name would undo each other.
    for (const n of NAMES) b.removeAttribute(n);
    if (a instanceof HTMLInputElement && b instanceof HTMLInputElement && a.type !== "file") (b.value = a.value), (b.checked = a.checked);
    if (a instanceof HTMLTextAreaElement && b instanceof HTMLTextAreaElement) b.value = a.value;
  });
  // What would load or play again.
  for (const b of copy.querySelectorAll("iframe, video, audio, object, embed, webview")) b.remove();
  copy.setAttribute("data-picture", "");
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  return { el: copy, at: () => scrolls.forEach(([b, x, y]) => b.scrollTo(x, y)) };
}

/** Fades a picture from `from` and takes it out of the page: at the fade's end, or by a timer if that never comes (a hidden window). */
export function fadeOut(el: HTMLElement, ms: number, from = 1, more: { transform?: string; to?: string } = {}) {
  const a = el.animate([{ opacity: from, ...(more.to ? { transform: more.transform ?? "none" } : {}) }, { opacity: 0, ...(more.to ? { transform: more.to } : {}) }], { duration: ms, easing: EASE_IN, fill: "forwards" });
  const gone = () => (window.clearTimeout(timer), el.remove());
  const timer = window.setTimeout(gone, ms + EXIT_SLACK);
  a.onfinish = gone;
}

/**
  For a part over the page (a menu, a hover note) that its owner takes away while it still shows: call it as it goes, before it is out
  of the page, and a picture of it finishes the fade in its place. Nothing is left where the part stays after all, had already faded,
  or went with the layer it was in. `inside` is for a part whose own layer always goes with it (a dialog's sheet, sheet.ts): where
  the picture goes instead, and what it is put in (a scrim), which then fades as one with it.
*/
export function partingOf(el: HTMLElement, ms: number, inside?: { into: HTMLElement; put: (picture: HTMLElement) => HTMLElement }) {
  if (!el.isConnected) return;
  const st = getComputedStyle(el);
  const from = Number(st.opacity);
  if (st.visibility === "hidden" || st.display === "none" || !(from > 0.05)) return;
  const transform = st.transform;
  const into = inside?.into ?? el.parentElement;
  const picture = pictureOf(el);
  const all = inside ? inside.put(picture.el) : picture.el;
  // The page has changed by then and nothing is drawn yet: whether the part really went is known.
  queueMicrotask(() => {
    if (el.isConnected || !into?.isConnected) return;
    all.style.pointerEvents = "none";
    into.append(all);
    picture.at();
    if (reduced()) fadeOut(all, MOTION.reduced, from);
    else fadeOut(all, ms, from, inside ? {} : { transform, to: "scale(0.96)" });
  });
}

export type GlideOptions = {
  /** The parts to follow, as a selector in the list. Never one inside another: it would move twice. */
  pick: string;
  /** A part's name for as long as it is the same thing; undefined leaves it out. Put its kind in it ("pin:3", "row:3") where a change of kind is a new part, not a move. */
  key: (el: HTMLElement) => string | undefined;
  /** What the list shows (a filter, a project, a place). A change of it is a new list, and nothing moves. */
  view?: string;
  /** Nothing moves for this change (a width being dragged); the places are kept for the next one. */
  still?: boolean;
  /** What scrolls the list, so parts out of sight are left alone and a list pulled down by its own end starts from the right place. */
  scroller?: HTMLElement | null;
  /** New parts fade in, when they are `most` or fewer (3 unless said), after `wait` ms (60 unless said). false: they are there at once. */
  came?: { most?: number; wait?: number } | false;
  /**
    Parts that went leave a fading picture, when they are `most` or fewer (3 unless said). Off unless asked. `alone`: only when nothing
    moves for it (a fold's rows): with something gliding up over them, words faded under words.
  */
  went?: { most?: number; alone?: boolean } | false;
  /** Where the pictures go, a positioned box over the list's own; the list itself unless said. */
  into?: HTMLElement | null;
};

/**
  Follows one list. Call `pass` after each change, before it is drawn (a layout effect, or a ResizeObserver on the list): it reads
  the new places and moves what changed. Called again with nothing changed it leaves a running glide alone, so an effect and an
  observer may both call it in one frame. A change in the middle of a glide carries on from where each part is seen.
  It returns the places, in the page's order.
*/
export function makeGlider() {
  let was: { root: HTMLElement; view: string; at: Map<string, Spot>; els: Map<string, HTMLElement>; seen?: View } | null = null;
  // The fade and the glide each part was last given, so one taken away in the middle leaves its picture as it was seen.
  const fades = new Map<string, Animation>();
  const glides = new Map<string, { run: Animation; dx: number; dy: number }>();
  /** How far a run has got, 0 to 1; one that is over, or was never started, is at 1. */
  const got = (a: Animation | undefined) => a?.effect?.getComputedTiming().progress ?? 1;
  let watched: HTMLElement | null = null;
  // Where the person has scrolled to since the last pass, so only the browser's own pull counts as one.
  const scrolled = () => {
    if (was?.seen && watched) was.seen = viewOf(watched);
  };
  const viewOf = (s: HTMLElement): View => ({ top: s.scrollTop, height: s.clientHeight, atEnd: s.scrollTop + s.clientHeight >= s.scrollHeight - 1 });
  const running = (root: HTMLElement) => root.getAnimations({ subtree: true }).filter((a) => a.id === GLIDE);
  const forget = () => {
    watched?.removeEventListener("scroll", scrolled);
    watched = null;
    was = null;
    fades.clear();
    glides.clear();
  };
  const pass = (root: HTMLElement | null, o: GlideOptions): ReadonlyMap<string, Spot> => {
    if (!root) return forget(), new Map();
    const scroller = o.scroller ?? null;
    if (scroller !== watched) {
      watched?.removeEventListener("scroll", scrolled);
      watched = scroller;
      watched?.addEventListener("scroll", scrolled, { passive: true });
    }
    const at = new Map<string, Spot>();
    const els = new Map<string, HTMLElement>();
    for (const el of root.querySelectorAll<HTMLElement>(o.pick)) {
      const key = el.closest("[data-picture]") ? undefined : o.key(el);
      if (key === undefined || els.has(key)) continue;
      els.set(key, el);
      at.set(key, spotIn(el, root));
    }
    const seen = scroller ? viewOf(scroller) : undefined;
    const before = was;
    was = { root, view: o.view ?? "", at, els, seen };
    if (!before || before.root !== root) return at;
    const over = before.view !== was.view || o.still || reduced();
    if (over) {
      fades.clear();
      glides.clear();
      for (const a of running(root)) a.cancel();
      for (const g of (o.into ?? root).querySelectorAll(":scope > [data-picture]")) g.remove();
      return at;
    }
    // Nothing changed place: a glide begun a moment ago, in this same frame, runs on.
    if (!pulled(before.seen, seen) && sameSpots(before.at, at)) return at;
    const live = new Map<Element, Animation[]>();
    for (const a of running(root)) {
      const el = (a.effect as KeyframeEffect).target;
      if (el) live.set(el, [...(live.get(el) ?? []), a]);
    }
    const moves = movesOf(before.at, at, { was: before.seen, now: seen, on: (k) => (live.has(els.get(k)!) ? heldAt(els.get(k)!) : { x: 0, y: 0 }) });
    for (const k of [...moves.moved.map((m) => m.key), ...moves.there]) for (const run of live.get(els.get(k)!) ?? []) run.cancel();
    const left = moves.went.map((key) => {
      const g = glides.get(key);
      const back = g ? 1 - got(g.run) : 0;
      return { key, opacity: got(fades.get(key)), dx: g ? g.dx * back : 0, dy: g ? g.dy * back : 0 };
    });
    for (const k of [...moves.went, ...moves.there]) glides.delete(k);
    for (const k of moves.went) fades.delete(k);
    for (const m of moves.moved) glides.set(m.key, { run: els.get(m.key)!.animate([{ translate: `${m.dx}px ${m.dy}px` }, { translate: "0px 0px" }], { duration: MOTION.fold, easing: SETTLE, id: GLIDE }), dx: m.dx, dy: m.dy });
    if (o.came !== false && before.at.size > 0 && moves.came.length <= (o.came?.most ?? FEW)) for (const k of moves.came) fades.set(k, els.get(k)!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CAME.ms, delay: o.came?.wait ?? CAME.wait, easing: "ease-out", fill: "backwards" }));
    if (o.went && moves.went.length <= (o.went.most ?? FEW) && !(o.went.alone && moves.moved.length)) {
      const into = o.into ?? root;
      for (const g of into.querySelectorAll(":scope > [data-picture]")) g.remove();
      for (const { key, opacity, dx, dy } of left) {
        const s = before.at.get(key)!;
        if (before.seen && (s.y + s.h <= before.seen.top || s.y >= before.seen.top + before.seen.height)) continue;
        const { el } = pictureOf(before.els.get(key)!);
        Object.assign(el.style, { position: "absolute", left: `${s.x + dx}px`, top: `${s.y + dy + pulled(before.seen, seen)}px`, width: `${s.w}px`, height: `${s.h}px`, margin: "0", boxSizing: "border-box", pointerEvents: "none" });
        into.append(el);
        fadeOut(el, MOTION.menuOut, opacity);
      }
    }
    return at;
  };
  return { pass, forget };
}
export type Glider = ReturnType<typeof makeGlider>;

/** The same, as a hook: the list glides whenever `deps` change. Leave a change out of `deps` and it is not looked at until the next. */
export function useGlide(list: () => HTMLElement | null, options: () => GlideOptions, deps: unknown[]): Glider {
  const g = useRef<Glider | null>(null);
  g.current ??= makeGlider();
  useLayoutEffect(() => void g.current!.pass(list(), options()), deps);
  useLayoutEffect(() => () => g.current!.forget(), []);
  return g.current;
}
