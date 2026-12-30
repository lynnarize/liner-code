/*
  How a session's page moves when something beside or under the chat opens or closes: the panel (the words you are reading keep their
  place while the column's width changes), the terminal (it rises with the box riding on it), and a card over the box that has gone
  (the chat settles down into its room). The sums are in session-sums.ts, apart from the page so the tests can run them.
*/
import { fadeOut, pictureOf } from "./glide.ts";
import { MOTION, SETTLE } from "./motion.ts";
import { firstIn, footAsks, hasRoom, riseOf, tabMove, type Block } from "./session-sums.ts";

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- The words you are reading ---------- */

/** A block of the chat, and how far under the view's top it stands. */
export type Place = { el: HTMLElement; off: number };

const blocksOf = function* (of: Element): Generator<Block<HTMLElement>> {
  for (const el of of.children) {
    if (!(el instanceof HTMLElement)) continue;
    const r = el.getBoundingClientRect();
    if (r.height) yield { is: el, top: r.top, bottom: r.bottom, inline: getComputedStyle(el).display.startsWith("inline"), holds: () => blocksOf(el) };
  }
};

/** Where you are reading in a chat scrolled up; null at its end, where the follow keeps the end in view by itself. */
export function readingIn(scroller: HTMLElement | null): Place | null {
  if (!scroller || !scroller.clientHeight || scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 30) return null;
  const top = scroller.getBoundingClientRect().top;
  const el = firstIn(blocksOf(scroller), top, top + scroller.clientHeight * 0.7);
  return el && { el, off: el.getBoundingClientRect().top - top };
}

/**
  Keeps the place you are reading where it is while the text takes each width on the way: `take` reads it off the page before the
  change, `keep` puts it back frame by frame for so long (asked again, it goes on that much longer). Where no one said a change was
  coming (the list at the left, the panel's edge dragged) `keep` takes it at the first width it sees. Your own scroll, press or key ends it.
*/
export function keepReading() {
  let at: { scroller: HTMLElement; place: Place } | null = null;
  let end = 0;
  let frame = 0;
  const put = () => {
    if (!at?.place.el.isConnected) return;
    const off = at.place.el.getBoundingClientRect().top - at.scroller.getBoundingClientRect().top - at.place.off;
    if (Math.abs(off) >= 0.5) at.scroller.scrollTop += off;
  };
  const step = () => {
    put();
    if (performance.now() < end) frame = requestAnimationFrame(step);
    else stop();
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    at = null;
    for (const e of ENDS) window.removeEventListener(e, stop, true);
  };
  const take = (scroller: HTMLElement | null) => {
    if (at) return;
    const place = readingIn(scroller);
    if (scroller && place) at = { scroller, place };
  };
  const keep = (scroller: HTMLElement | null, ms: number) => {
    take(scroller);
    if (!at) return;
    end = Math.max(frame ? end : 0, performance.now() + ms);
    put();
    if (frame) return;
    // Listened for from the next frame: the press that moved the panel is still on its way up.
    frame = requestAnimationFrame(() => {
      for (const e of ENDS) window.addEventListener(e, stop, { capture: true, passive: true });
      step();
    });
  };
  return { take, keep, stop };
}
const ENDS = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/* ---------- The words, laid out once ---------- */

const laying = new WeakMap<HTMLElement, number>();
const lets = (body: HTMLElement) => {
  window.clearTimeout(laying.get(body));
  laying.delete(body);
  if (body.dataset.lists === undefined) return;
  delete body.dataset.lists;
  // The lists beside the rail are on their way too: the words are theirs, and they let go of them (list-move.ts).
  if (body.closest(".lc-app[data-lists]")) return;
  for (const tl of body.querySelectorAll<HTMLElement>(".lc-tl[data-words]")) {
    delete tl.dataset.words;
    tl.style.removeProperty("--lc-words");
  }
};

/**
  Something beside the chat has just been opened or shut (the panel, a bot's profile) and the chat takes another width on the way:
  its words are laid out once, at the width they end with, as they are when the lists at the left move (list-move.ts). Broken again at
  every frame they couldn't be read, and a long chat was measured again each time. Call it after the change and before it is drawn.
  What moves is run to its end for one measure and put back where it was, so pressed again half way it works from where things are.
*/
export function wordsOnce(body: HTMLElement | null) {
  if (!body) return;
  lets(body);
  if (reduced()) return;
  const chats = [...body.querySelectorAll<HTMLElement>(".lc-scroll-in > .lc-tl")];
  if (!chats.length) return;
  const runs = [body, ...body.querySelectorAll(".lc-scroll")].flatMap((el) => el.getAnimations()).filter((a) => a instanceof CSSTransition);
  if (!runs.length) return;
  const now = chats.map((c) => c.offsetWidth);
  const at = runs.map((a) => a.currentTime);
  const ends = runs.map((a) => Number(a.effect?.getComputedTiming().endTime ?? 0));
  runs.forEach((a, i) => (a.currentTime = ends[i]));
  const then = chats.map((c) => c.offsetWidth);
  runs.forEach((a, i) => (a.currentTime = at[i]));
  if (then.every((w, i) => w === now[i])) return;
  // Taller or shorter at once, with the column as wide as it was: the follow would ease to the new end, and the last lines would dip on the way.
  const ending = chats.map((c) => c.closest<HTMLElement>(".lc-scroll")).filter((el) => el && el.scrollHeight - el.clientHeight - el.scrollTop < 30);
  body.dataset.lists = "";
  chats.forEach((c, i) => {
    c.dataset.words = "";
    c.style.setProperty("--lc-words", `${then[i]}px`);
  });
  for (const el of ending) el!.scrollTop = el!.scrollHeight;
  laying.set(body, window.setTimeout(() => lets(body), Math.max(...ends) + 40));
}

/* ---------- A fold pressed near the end ---------- */

/**
  At the end of a chat the follow keeps the end in view, so what you pressed to open slid up and away from the pointer by all that
  opened under it. Pressed in a turn that is over, with room for it above the message box, the row stays where it is and what is
  under it moves down; with no room the follow goes on, or it would open out of sight. While a turn works its end is what you watch.
  `letGo` stops the follow. One listener for the chat, on what scrolls.
*/
export function keepPressed(scroller: HTMLElement, letGo: (el: HTMLElement) => void): () => void {
  let timer = 0;
  const onClick = (e: MouseEvent) => {
    const row = e.target instanceof Element ? e.target.closest<HTMLElement>('button[aria-expanded="false"]') : null;
    const turn = row?.closest<HTMLElement>(".lc-turn");
    if (!row || !turn || turn.dataset.running !== undefined) return;
    // The press has been answered by the next frame, and what it opened is laid out in its fold, still shut.
    requestAnimationFrame(() => {
      if (row.getAttribute("aria-expanded") !== "true") return;
      const fold = foldOf(row);
      const inside = fold?.firstElementChild as HTMLElement | null | undefined;
      if (!fold || !inside) return;
      // A step opens inside its list, which grows only as far as its own height goes (timeline.css .lc-steps).
      const list = row.closest<HTMLElement>(".lc-steps");
      const most = list ? Math.max(0, (parseFloat(getComputedStyle(list).maxHeight) || Infinity) - list.offsetHeight) : Infinity;
      const box = turn.closest(".lc-thread")?.querySelector(".lc-thread-foot")?.getBoundingClientRect().top ?? scroller.getBoundingClientRect().bottom;
      const under = (list ?? row).getBoundingClientRect().bottom;
      if (!hasRoom({ foot: under, h: Math.min(most, inside.scrollHeight), box })) return;
      letGo(scroller);
      // The end may be under the box now: the follow works out where it is once the fold is open, for Latest to show if it is far.
      window.clearTimeout(timer);
      timer = window.setTimeout(() => scroller.dispatchEvent(new Event("scroll")), MOTION.fold + 20);
    });
  };
  scroller.addEventListener("click", onClick);
  return () => (window.clearTimeout(timer), scroller.removeEventListener("click", onClick));
}
/** The fold a row opens: beside it, or in a block of its own after it (ui.tsx Unfold). */
const foldOf = (row: HTMLElement) => {
  for (let el: HTMLElement | null = row; el && !el.classList.contains("lc-turn"); el = el.parentElement) {
    const fold = el.parentElement?.querySelector<HTMLElement>(":scope > .lc-fold, :scope > .lc-unfold > .lc-fold");
    if (fold) return fold;
  }
  return null;
};

/* ---------- The terminal ---------- */

/** How far a part is off its place now, up or down, by a move still running on it. */
const offOf = (el: HTMLElement) => parseFloat(getComputedStyle(el).translate.split(" ")[1] ?? "0") || 0;

type Ride = { rise: number; stop: () => void };
const rides = new WeakMap<HTMLElement, Ride>();

/**
  Brings the terminal up under the chat, or takes it down: the drawer from the foot, the message box on it and the end of the chat
  with them, by one move each on the compositor. While it runs the chat is laid out as it is without the drawer, which lies over its
  foot (surfaces.css, data-below="over"), so no line is cut on the way; `then` puts the page in its new shape, where everything
  already stands. Pressed again halfway each part turns round from where it is. `was`: the chat's scroll before the drawer began to
  close, since the view it gives back pulls a chat at its end down.
*/
export function rideBelow(thread: HTMLElement, up: boolean, was: number, then: () => void) {
  const drawer = thread.querySelector<HTMLElement>(":scope > .lc-below");
  const foot = thread.querySelector<HTMLElement>(":scope > .lc-thread-foot");
  const stage = thread.querySelector<HTMLElement>(":scope > .lc-stage");
  const chat = stage?.querySelector<HTMLElement>(":scope > .lc-scroll");
  if (!drawer || !foot || !stage || !chat) return then();
  const h = drawer.offsetHeight;
  const on = rides.get(thread);
  // Where each part is seen now: on its way, or at rest in the shape the page just left.
  const from = on ? { drawer: offOf(drawer), foot: offOf(foot), chat: offOf(chat) } : { drawer: up ? h : 0, foot: up ? 0 : -h, chat: 0 };
  const rise = on ? on.rise : up ? riseOf({ text: (chat.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0, view: chat.clientHeight, top: chat.scrollTop, h }) : Math.max(0, was - chat.scrollTop);
  if (!on && !up) from.chat = -rise;
  on?.stop();
  const o: KeyframeAnimationOptions = { duration: up ? MOTION.fold : MOTION.menuOut + 40, easing: SETTLE, fill: "both" };
  const go = (el: HTMLElement, a: number, b: number, pseudoElement?: string) => el.animate([{ translate: `0 ${a}px` }, { translate: `0 ${b}px` }], { ...o, ...(pseudoElement ? { pseudoElement } : {}) });
  const runs = [go(drawer, from.drawer, up ? 0 : h), go(foot, from.foot, up ? -h : 0), go(chat, from.chat, up ? -rise : 0), go(stage, from.foot, up ? -h : 0, "::after")];
  // Your prompts' ticks stand in the middle of what shows, so they go half the way.
  const ticks = stage.querySelector<HTMLElement>(":scope > .lc-pmap");
  if (ticks) runs.push(ticks.animate([{ transform: `translateY(${from.foot / 2}px)` }, { transform: `translateY(${up ? -h / 2 : 0}px)` }], o));
  let over = false;
  const stop = () => {
    over = true;
    window.clearTimeout(timer);
    rides.delete(thread);
    for (const r of runs) r.cancel();
  };
  // The parts stay where they ended until the page has its new shape: whoever draws it calls endRide.
  const done = () => !over && ((over = true), window.clearTimeout(timer), then());
  // In a hidden window the end never comes.
  const timer = window.setTimeout(done, Number(o.duration) + 80);
  runs[0].onfinish = done;
  rides.set(thread, { rise, stop });
}

/**
  The page has its new shape: the moves that held the parts where they are now laid out come off, in the same frame, and a chat at its
  end is scrolled by what it had risen, so its last line doesn't drop for a moment.
*/
export function endRide(thread: HTMLElement | null) {
  const on = thread ? rides.get(thread) : undefined;
  if (!thread || !on) return;
  on.stop();
  const chat = thread.querySelector<HTMLElement>(":scope > .lc-stage > .lc-scroll");
  if (chat && on.rise && thread.dataset.below === "up") chat.scrollTop += on.rise;
}

/* ---------- The room over the message box ---------- */

/** How much taller (or, below 0, shorter) a message box on its way to another height has still to get: 0 for one at rest. */
export function turnLeft(box: HTMLElement | null): number {
  for (const a of box?.getAnimations() ?? []) {
    const to = parseFloat(String((a.effect as KeyframeEffect).getKeyframes().at(-1)?.height ?? ""));
    if (to) return to - box!.offsetHeight;
  }
  return 0;
}

/** A change of the box's foot smaller than this is a line typed or sent, which the chat takes at once. */
export const SETTLE_LEAST = 24;

/**
  The chat down into the room a card left: from where it was seen to where it is laid out. The scroller moves and not the text in it,
  whose move would change how far it scrolls; the stage cuts it at its top (surfaces.css). A terminal on its way has the chat already.
*/
export function settleChat(chat: HTMLElement | null, by: number) {
  if (!chat || by < SETTLE_LEAST || reduced() || rides.has(chat.closest<HTMLElement>(".lc-thread")!)) return;
  const held = offOf(chat);
  for (const a of chat.getAnimations()) if (a.id === ROOM) a.cancel();
  chat.animate([{ translate: `0 ${held - by}px` }, { translate: "0 0" }], { duration: MOTION.fold, easing: SETTLE, id: ROOM });
}
const ROOM = "lc-room";

/**
  Keeps --lc-dock-h, the room the chat leaves under it for the message box's foot, and moves the chat's end with it. For any chat with
  a box floating over its foot: `follow` is its follow (useStickToBottom), which does nothing unless the chat is at its end.
*/
export function watchFoot({ foot, thread, chat, follow }: { foot: HTMLElement; thread: () => HTMLElement | null; chat: () => HTMLElement | null; follow: () => void }): () => void {
  let last = 0;
  let card = false;
  const ro = new ResizeObserver(() => {
    // One kept on the page while another shows (display: none) measures 0: that would take the text's room under the box away, so
    // the last real height stands until it shows again.
    if (!foot.offsetHeight) return;
    const had = card;
    card = Boolean(foot.querySelector(".lc-dock:not([data-picture], :empty)"));
    // The box gliding to another height (Composer.tsx) has its new one from the start here, and so has the field growing by a line in
    // it: the chat takes its room once. Every message in the chat inherits it, so a new one on each frame styled them all again.
    const now = Math.round(foot.offsetHeight + (turnLeft(foot.querySelector(".lc-tray[data-turning]")) || turnLeft(foot.querySelector(".lc-tray textarea.lc-field"))));
    const page = thread();
    if (now === last || !page) return;
    const el = chat();
    const top = el?.scrollTop ?? 0;
    page.style.setProperty("--lc-dock-h", `${now}px`);
    const asks = footAsks({ last, now, card: had });
    last = now;
    if (asks === "follow") follow();
    // The browser has just pulled a chat at its end down by what the card took: it comes down over the card's own fade instead.
    else if (asks === "settle" && el) settleChat(el, top - el.scrollTop);
  });
  ro.observe(foot);
  return () => ro.disconnect();
}

/* ---------- A row of tabs ---------- */

const TABS = "lc-tabs";
/**
  A row of tabs that scrolls sideways: one opened fades in, one closed fades where it stood, and the others go from where they were seen
  to where they are. By their places on screen and not in the row (glide.ts reads those): closing a tab of a scrolled row pulls the
  row along, so the tabs before it move and those after it may not. `pass` after each change, before it is drawn; `keep` whenever the
  row scrolls or takes another width, which moves nothing.
*/
export function followTabs() {
  type Seen = { el: HTMLElement; x: number; y: number; w: number; h: number };
  let was: { root: HTMLElement; at: Map<string, Seen> } | null = null;
  const heldBy = (el: HTMLElement) => parseFloat(getComputedStyle(el).translate) || 0;
  const read = (root: HTMLElement, pick: string) => {
    const zero = root.getBoundingClientRect();
    const at = new Map<string, Seen & { held: number }>();
    for (const el of root.querySelectorAll<HTMLElement>(pick)) {
      if (el.closest("[data-picture]")) continue;
      const r = el.getBoundingClientRect();
      const held = heldBy(el);
      at.set(el.dataset.tab ?? "+", { el, x: r.left - zero.left - held, y: r.top - zero.top, w: r.width, h: r.height, held });
    }
    return at;
  };
  const keep = (root: HTMLElement | null, pick: string) => void (root && (was = { root, at: read(root, pick) }));
  const pass = (root: HTMLElement | null, pick: string) => {
    if (!root) return void (was = null);
    const before = was;
    const at = read(root, pick);
    was = { root, at };
    // Into the top row, or back: a new row, where they simply are.
    if (!before || before.root !== root || reduced()) return;
    for (const [key, now] of at) {
      const then = before.at.get(key);
      if (!then) {
        now.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 60, easing: "ease-out", fill: "backwards" });
        continue;
      }
      if (Math.abs(then.x - now.x) < 1) continue;
      const by = tabMove(then.x, now.x, now.held);
      for (const a of now.el.getAnimations()) if (a.id === TABS) a.cancel();
      if (by) now.el.animate([{ translate: `${by}px 0` }, { translate: "0 0" }], { duration: MOTION.fold, easing: SETTLE, id: TABS });
    }
    for (const g of root.querySelectorAll(":scope > [data-picture]")) g.remove();
    const gone = [...before.at].filter(([key]) => !at.has(key));
    if (gone.length !== 1) return;
    const [, tab] = gone[0];
    const { el } = pictureOf(tab.el);
    Object.assign(el.style, { position: "absolute", left: `${tab.x}px`, top: `${tab.y}px`, width: `${tab.w}px`, height: `${tab.h}px`, margin: "0", pointerEvents: "none" });
    root.append(el);
    fadeOut(el, MOTION.menuOut);
  };
  return { pass, keep };
}
