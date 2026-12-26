/*
  The lists beside the rail hiding and showing (Hide the sidebar, ⌘\): the page's edge, the rail, its icons, the window's buttons
  and the start of the page's top row all move by the stylesheet, on one time and one curve (app.css --lc-list-ms). Here is the
  part it can't do: a chat whose width changes with the page's has its words laid out once, at the width they will end with,
  and the page's edge uncovers them.
*/

import { fadeOut, pictureOf } from "./glide.ts";
import { MOTION } from "./motion.ts";

/** Longer than the way itself at either Motion setting (300 at Full), so nothing is let go while it still moves. */
const OVER_MS = 360;
let over = 0;

const letGo = (app: HTMLElement) => {
  window.clearTimeout(over);
  delete app.dataset.lists;
  for (const tl of app.querySelectorAll<HTMLElement>(".lc-tl[data-words]")) {
    delete tl.dataset.words;
    tl.style.removeProperty("--lc-words");
  }
};

/**
  Hidden, the list waits as the small card it opens as from an icon (app.css [data-as="pop"]). Shown beside the rail again it comes
  in as the column it is, from the left, never growing from the card; and a card that was open fades where it stood. Called as
  its form has just changed (Sidebar.tsx), before that is drawn.
*/
export function comesAsColumn(list: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // As it is seen now: it starts for its new place from there.
  const seen = Number(getComputedStyle(list).opacity);
  if (seen > 0.05) {
    const card = pictureOf(list);
    card.el.dataset.as = "pop";
    // No glide of its own on top of the fade, and it answers to no name of the list's.
    card.el.style.transition = "none";
    card.el.style.pointerEvents = "none";
    list.after(card.el);
    card.at();
    fadeOut(card.el, MOTION.menuOut, seen, { to: "translateX(-10px) scale(0.97)" });
  }
  Object.assign(list.style, { transition: "none", opacity: "0", transform: "translateX(-12px)" });
  void list.offsetWidth;
  for (const p of ["transition", "opacity", "transform"]) list.style.removeProperty(p);
}

/**
  Call it as the shell's `data-sidebar` has just changed, before that is drawn. The page is given the width it is going to for one
  measure, which starts and stops nothing that moves, so pressed again half way it works from where things are.
*/
export function listsMove(app: HTMLElement) {
  letGo(app);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // Said for as long as it moves: a view opened a moment ago ends what starts in it (look.ts HINTS), and its top row must not get there first.
  app.dataset.lists = "";
  over = window.setTimeout(() => letGo(app), OVER_MS);
  const paper = app.querySelector<HTMLElement>(":scope > .lc-paper");
  const chats = [...(paper?.querySelectorAll<HTMLElement>(".lc-scroll-in > .lc-tl") ?? [])];
  if (!paper || !chats.length) return;
  // Where the page's edge is going, off the two parts that stand by it and never travel: the list's grip, and the hole under the window's buttons.
  const edge = app.dataset.sidebar !== undefined ? app.querySelector<HTMLElement>(":scope > .lc-side-rail") : app.querySelector<HTMLElement>(":scope > .lc-wb-hole");
  if (!edge || !edge.offsetWidth) return;
  const left = edge.offsetLeft + (edge.className === "lc-wb-hole" ? -10 : 4);
  const now = chats.map((c) => c.offsetWidth);
  paper.style.width = `${app.clientWidth - left - parseFloat(getComputedStyle(app).paddingRight)}px`;
  const then = chats.map((c) => c.offsetWidth);
  paper.style.removeProperty("width");
  chats.forEach((c, i) => {
    if (then[i] === now[i]) return;
    c.dataset.words = "";
    c.style.setProperty("--lc-words", `${then[i]}px`);
  });
}
