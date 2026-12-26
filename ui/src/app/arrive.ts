/*
  A session started from Home arrives with Home's box (the mockup approved 2026-12-14): the box you wrote in travels down
  to the session's foot, the line under it going with it, and the rest of the session comes in round it. Home and the
  session are two views, so Home leaves a note of where its box stood as it hands over, and the session's box starts from
  there. The numbers and the small sums are here, apart from React and the page, so the tests can run them.
  Below them, how the box moves once it is there: a row or a file that comes or goes while the box eases to its new height
  (makeStack), what changed in place fading in (freshen), and the card over it leaving (partCard).
*/
import { CAME, fadeOut, pictureOf } from "./glide.ts";
import { MOTION, SETTLE } from "./motion.ts";

/** Milliseconds. Quick halves the box's way and the bubble's; under the system's Reduce motion nothing travels. */
export const ARRIVE = {
  /** The box's way from Home's place to the session's foot. */
  move: 460,
  /** Home's headline, and the chips the session has no place for, going as the ask is sent. */
  headOut: 160,
  /** Your words: the wait before the bubble, then its fade. */
  youWait: 140,
  youIn: 260,
  /** How long Home's note stands: a session opened later than this has nothing to do with the box. */
  fresh: 1500,
} as const;

/** The curve of the way: the app's own ease-out (--l-ease-out). */
export const ARRIVE_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

export type Box = { left: number; top: number; width: number; height: number };

let note: { id: string; box: Box; at: number } | null = null;

/** Home's box as it stood when the session with this id was started from it. */
export function leaveHome(id: string, box: Box, now: number) {
  note = { id, box: { left: box.left, top: box.top, width: box.width, height: box.height }, at: now };
}

/**
  Where this session's box starts from, or null when it wasn't started from Home just now. Reading it doesn't take it:
  in development React runs a new view's effects twice, and the second run must find what the first did. arrived() takes it.
*/
export function arriving(id: string, now: number): Box | null {
  if (!note || note.id !== id) return null;
  if (now - note.at > ARRIVE.fresh || now < note.at) {
    note = null;
    return null;
  }
  return note.box;
}

/**
  What follows once it is started: it opens where Home stood, or a toast offers it. Started with ⌘Enter it always was the toast; and
  so it is when you went somewhere else while it was being made, or the window would leave what you are reading, and what you type
  there would go to the new session. `here`: the page it was started from is still on screen.
*/
export const afterStart = ({ here, quietly }: { here: boolean; quietly: boolean }): "open" | "toast" => (here && !quietly ? "open" : "toast");

/** The way is done (or was never taken): the note goes, so opening the session again moves nothing. */
export function arrived(id: string) {
  if (note?.id === id) note = null;
}

/**
  The box's first frame in the session's own layout: as tall as Home's, and brought in at each side by half of what the
  session's box is wider. A box that was shorter or wider on Home starts at the session's size and only travels.
*/
export function firstOf(from: Box, to: Box): { height: number; inset: number } {
  return { height: Math.max(from.height, to.height), inset: Math.max(0, (to.width - from.width) / 2) };
}

/** How far the box, laid out in its first frame, stands from where Home had it: the shift that puts it back there. */
export function shiftOf(from: Box, laid: Box): { x: number; y: number } {
  return { x: from.left - laid.left, y: from.top - laid.top };
}

/** How long the way takes at a Motion setting ("quick" or anything else, which is Full). */
export const arriveMs = (motion: string | undefined) => (motion === "quick" ? ARRIVE.move / 2 : ARRIVE.move);

/* ---------- The rows in the box ---------- */

/** A part as it stands in something held at its foot: how far its own foot is over that one, how far in, and its size. */
export type Stand = { up: number; x: number; w: number; h: number };

/**
  What stayed and moved, what is new and what went, between two layouts of a stack held at its foot. `held`: how far a move
  still running holds a part from its place, so one moved again goes on from where it is seen (`there`: seen at its new place already). Counted from the foot, since
  that is what stays put in the window as the box takes a row: from the top every row would seem to have moved but the ones that did.
*/
export function risesOf<K>(was: ReadonlyMap<K, Stand>, now: ReadonlyMap<K, Stand>, held: (key: K) => { x: number; y: number } = () => ({ x: 0, y: 0 })): { moved: { key: K; dx: number; dy: number }[]; there: K[]; came: K[]; went: K[] } {
  const moved: { key: K; dx: number; dy: number }[] = [];
  const there: K[] = [];
  const came: K[] = [];
  for (const [key, to] of now) {
    const from = was.get(key);
    if (!from) {
      came.push(key);
      continue;
    }
    if (Math.abs(from.up - to.up) < 1 && Math.abs(from.x - to.x) < 1) continue;
    const at = held(key);
    const dx = from.x + at.x - to.x;
    const dy = to.up - from.up + at.y;
    if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) moved.push({ key, dx, dy });
    else there.push(key);
  }
  return { moved, there, came, went: [...was.keys()].filter((k) => !now.has(k)) };
}

const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** How long a part that went takes to fade. */
const WENT = 90;
/** The name a part's running move goes by. */
const RISE = "lc-rise";

export type StackOptions = {
  /** How long the moves take, and on which curve: the box's own while it eases, so its rows go with its edge. */
  ms?: number;
  easing?: string;
  /** The places are kept and nothing moves (a width being dragged, a view just opened). */
  still?: boolean;
  /** Parts that fade in when they are new; the others have an entrance of their own, or none. */
  came?: (el: HTMLElement) => boolean;
  /** Parts that leave a fading picture where they stood. */
  went?: (el: HTMLElement) => boolean;
  /** How long those fade; WENT unless said. */
  fade?: number;
  /** Where the pictures go: a layer as large as the stack and held at its foot. */
  into?: HTMLElement | null;
};

/**
  Follows the parts of a stack held at its foot (the message box's rows and files, the asks at the window's foot). Call `pass`
  after a change and before it is drawn; the stack must be positioned. A part is itself for as long as its element is.
*/
export function makeStack() {
  let was: Map<HTMLElement, Stand> | null = null;
  const stands = (root: HTMLElement, parts: Iterable<HTMLElement>) => {
    const at = new Map<HTMLElement, Stand>();
    const foot = root.offsetHeight;
    for (const el of parts) {
      let x = 0;
      let y = 0;
      for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) (x += n.offsetLeft), (y += n.offsetTop);
      at.set(el, { up: foot - y - el.offsetHeight, x, w: el.offsetWidth, h: el.offsetHeight });
    }
    return at;
  };
  const runs = (el: HTMLElement) => el.getAnimations().filter((a) => a.id === RISE);
  const heldAt = (el: HTMLElement) => {
    const [x, y] = runs(el).length ? getComputedStyle(el).translate.split(" ").map(parseFloat) : [0, 0];
    return { x: x || 0, y: y || 0 };
  };
  /** The places as they are now, for the next pass; what is moving goes on. */
  const keep = (root: HTMLElement, parts: Iterable<HTMLElement>) => void (was = stands(root, parts));
  const pass = (root: HTMLElement, parts: Iterable<HTMLElement>, o: StackOptions = {}) => {
    const before = was;
    const now = stands(root, parts);
    was = now;
    if (!before) return;
    if (o.still || still()) {
      for (const el of now.keys()) for (const a of runs(el)) a.cancel();
      return;
    }
    const { moved, there, came, went } = risesOf(before, now, heldAt);
    for (const el of there) for (const a of runs(el)) a.cancel();
    for (const { key: el, dx, dy } of moved) {
      const old = runs(el);
      el.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0px 0px" }], { duration: o.ms ?? MOTION.fold, easing: o.easing ?? SETTLE, id: RISE });
      for (const a of old) a.cancel();
    }
    for (const el of came) if (o.came?.(el)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CAME.ms, delay: CAME.wait, easing: "ease-out", fill: "backwards" });
    const into = o.into ?? root;
    for (const el of went) {
      if (!o.went?.(el)) continue;
      const s = before.get(el)!;
      const { el: copy } = pictureOf(el);
      Object.assign(copy.style, { position: "absolute", left: `${s.x}px`, bottom: `${s.up}px`, width: `${s.w}px`, height: `${s.h}px`, margin: "0", boxSizing: "border-box" });
      into.append(copy);
      // Quickly, and quickest at first: its neighbours are on their way into its place, and two lines of words over each other read as a smear.
      fadeOut(copy, o.fade ?? WENT);
    }
  };
  return { pass, keep };
}

/** What changed where it stands (the model's name on its chip, a menu's list turned to another) comes in by a short fade, nothing moving. At once under Reduce motion. */
export function freshen(els: Iterable<Element | null | undefined>, ms: number = CAME.ms) {
  if (still()) return;
  for (const el of els) el?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: "ease-out" });
}

/* ---------- The card over the box ---------- */

/** Cards that have left their picture, so one told twice in the same moment (the card's own word, then its place's) leaves one. */
const parted = new WeakSet<HTMLElement>();
/**
  The card over the message box has been answered: it is out of the page at once, so the chat takes the room back from the press on
  and a second Enter finds nothing to answer, and a picture of it fades where it stood, sinking 4px towards the box. Call it as the
  card goes, before it is out of the page. The next card in line is drawn over the picture, so there is no gap between the two.
*/
export function partCard(card: HTMLElement | null | undefined) {
  const at = card?.parentElement;
  if (!card || !at || parted.has(card) || !card.offsetHeight) return;
  parted.add(card);
  const inside = [...card.children];
  const from = Number(getComputedStyle(inside[0] ?? card).opacity) || 0;
  const { el: copy, at: scrolled } = pictureOf(card);
  queueMicrotask(() => {
    parted.delete(card);
    // It stayed after all, or its whole page went with it.
    if (!at.isConnected || (card.isConnected && inside.some((x) => x.isConnected)) || from < 0.05) return;
    Object.assign(copy.style, { position: "absolute", left: "0", right: "0", bottom: "0" });
    at.prepend(copy);
    scrolled();
    if (still()) fadeOut(copy, MOTION.reduced, from);
    else fadeOut(copy, MOTION.menuOut, from, { to: "translateY(4px)" });
  });
}
