/*
  Small pieces the screens share: an anchored glass panel with rich rows, agent discs, the
  model chip, badges and the session's status mark.
*/
import { Children, Component, createContext, isValidElement, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import { createPortal, flushSync } from "react-dom";
import { useDismiss } from "@liner/lib/overlay";
import { cx } from "@liner/lib/hooks";
import type { AgentProfile } from "@contracts";
import { Glyph, I, ModelMark, StateMark, type MarkKind, type MarkState } from "./icons";
import { locale, short } from "./lang.ts";
import { stopIgnored } from "./stop-guard";
import { clockSaid, clockWords, runFor } from "./stop-clock";
import { CONFIRM_LAPSE, confirmPress } from "./confirm";
import { keepField, layerAt } from "./keep-field.ts";
import { FOLDER_W, headsFor, panelLeft, panelSide, PICK_W, placeMenu, POP_W, sideMenuLeft, sideMenuTop, TOP_ROW, UPDATES_W, type Box } from "./menu-place";
import { backFromSide, FIRST_FOCUS, inText, movesRows } from "./menu-keys";
import { cardAfter, EXIT_SLACK, MOTION, originCss, originOf, rowsAfter, stageAfter, type CardStage, type Stage } from "./motion";
import { RollingNumber } from "@liner/components/rolling-number/rolling-number";
import { Switch, type SwitchProps } from "@liner/components/switch/switch";
import { toast, type ToastOptions } from "@liner/components/toast/toast";
import { partingOf } from "./glide";

/** A callback that keeps one identity while it calls the latest one given, so it doesn't redraw what it's handed to (a memoised Turn, Session, a sidebar row). */
export function useSteady<A extends unknown[], R = void>(fn: ((...a: A) => R) | undefined) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...a: A) => ref.current?.(...a) as R, []);
}

type Side = "top" | "bottom";
const EDGE = 10;
const GAP = 6;
/** `origin`: where it grows from, the trigger's centre on the edge it hangs from (motion.ts originOf). */
type Place = { side: Side | "left" | "right"; top: number; left: number; max?: number; w?: number; origin?: string; ready: boolean };
const samePlace = (a: Place, b: Place) => a.ready === b.ready && a.side === b.side && a.top === b.top && a.left === b.left && a.max === b.max && a.w === b.w && a.origin === b.origin;

/**
  A part that closes with a motion (a menu, a side menu, a tip): it stays on screen in its closing state until its exit
  ends (`end`, from its transitionend) or, if that never comes (a hidden window, Reduce motion, nothing animated), until a
  timer a little past `ms` (motion.ts stageAfter). Open once more after an exit began it is the same element still, so it goes
  back from where the exit had got to, as long as it comes in by a transition and not by an animation (app.css, .lc-pop-panel).
*/
export function usePresence(open: boolean, ms: number) {
  const [stage, setStage] = useState<Stage>(open ? "open" : "shut");
  const now = stageAfter(stage, open ? "open" : "close");
  if (now !== stage) setStage(now);
  const end = useCallback(() => setStage((s) => stageAfter(s, "ended")), []);
  const closing = now === "closing";
  useEffect(() => {
    if (!closing) return;
    const t = window.setTimeout(end, ms + EXIT_SLACK);
    return () => window.clearTimeout(t);
  }, [closing]);
  /** For the panel's onTransitionEnd: its own opacity finishing while it closes ends the exit. */
  const onEnd = (e: { target: EventTarget; currentTarget: EventTarget; propertyName?: string }) => {
    if (closing && e.target === e.currentTarget && (e.propertyName === undefined || e.propertyName === "opacity")) end();
  };
  return { mounted: now !== "shut", closing, onEnd };
}

/**
  For a part over the page that its owner may take away while it shows (a row deleted under its own open menu, a page left with
  a menu up): it would go in one frame, its exit cut or never begun. Drawn inside it, this leaves a still picture as it goes, which
  finishes the fade in its place (glide.ts partingOf). One that closes in its own time has faded already and leaves nothing.
  (A part of its own, since only something inside what is being removed is told before it is out of the page.)
*/
export function Parting({ of, ms = MOTION.menuOut }: { of: RefObject<HTMLElement | null>; ms?: number }) {
  const el = useRef<HTMLElement | null>(null);
  useEffect(() => void (el.current = of.current), []);
  useLayoutEffect(() => () => void (el.current && partingOf(el.current, ms)), []);
  return null;
}

/**
  Stands a menu where it comes in from, in the frame before it shows: placed and measured but not yet ready, it is held 4px off
  and at 96% on the side it opens to (app.css), and its styles are worked out there, so becoming ready moves it to rest from
  that side. A transition and not an animation, so closed halfway in it turns round from where it is.
*/
function standOff(p: HTMLElement, side: string) {
  p.dataset.side = side;
  void getComputedStyle(p).transform;
}

/** A closing panel's parts: a side menu opened from it closes with it. */
const Closing = createContext(false);

/**
  What a panel holds while it closes: drawn as it was when it closed and not again from its caller, whose rows may be gone by
  then (a menu for a row just deleted). Parts inside that redraw on their own and fail meanwhile draw nothing rather than take
  the window down; a failure while it is open is passed on as ever. Give it `closing ? null : children`: what it held stays.
*/
export class Held extends Component<{ hold: boolean; children: ReactNode }, { error: unknown; wasHold: boolean }> {
  state = { error: undefined as unknown, wasHold: false };
  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error("A closing panel failed") };
  }
  static getDerivedStateFromProps(p: { hold: boolean }, s: { error: unknown; wasHold: boolean }) {
    return s.error !== undefined && s.wasHold && !p.hold ? { error: undefined, wasHold: false } : { wasHold: p.hold };
  }
  shouldComponentUpdate(next: { hold: boolean }, nextState: { error: unknown }) {
    return !next.hold || nextState.error !== this.state.error;
  }
  render() {
    if (this.state.error !== undefined) {
      if (this.props.hold) return null;
      throw this.state.error;
    }
    return this.props.children;
  }
}

/** The least room a panel that keeps its side needs there, before it gives up and flips. */
const KEEP_MIN = 260;

/**
  Where a panel opens. Panels live in a layer above the whole window (a portal), so no sidebar,
  paper or scroller clips them. It takes the preferred side when it fits, else the side with more
  room, is never taller than that room (it scrolls inside), and stays inside the window sideways.
  One that `keep`s its side stays there while it has a fair room, and fits itself to it. One
  `beside` its trigger opens to its left, level with it, while there's room there. One kept
  `within` an element (the sidebar's foot menu) starts inside that element's box, its padding
  apart, sideways. Its width is every pop-up's (widthOf), whatever it opens from.
  One beside on the right opens past that element's right edge instead (the sidebar's Carry on
  opens beside the sidebar, never over your sessions), its top a little above the trigger's so
  its title sits level with it; with no room there it opens under the trigger as any other.
*/
function usePlace(open: boolean, anchor: RefObject<HTMLElement | null>, panel: RefObject<HTMLElement | null>, prefer: Side, align: "start" | "end" | "center", keep: boolean, beside: "left" | "right" | false = false, within?: () => HTMLElement | null, whole = false, out = 0) {
  const [at, setAt] = useState<Place>({ side: prefer, top: -9999, left: -9999, ready: false });
  useLayoutEffect(() => {
    if (!open) return setAt((a) => ({ ...a, ready: false }));
    // A place measured again the same keeps the one it has, so the panel isn't drawn again for nothing.
    const settle = (next: Place) => {
      if (panel.current && !panel.current.hasAttribute("data-ready")) standOff(panel.current, next.side);
      setAt((was) => (samePlace(was, next) ? was : next));
    };
    const place = () => {
      const a = anchor.current;
      const p = panel.current;
      if (!a || !p) return;
      const r = a.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const below = vh - r.bottom - GAP - EDGE;
      // Above it stops at the window's top row, where the Mac's window buttons are (menu-place.ts).
      const above = r.top - GAP - TOP_ROW;
      // The box it keeps inside sideways: the window, or the element it's kept within, its padding apart.
      const box = within?.();
      const pad = box ? getComputedStyle(box) : null;
      const b = box?.getBoundingClientRect();
      const lo = b && pad ? Math.max(EDGE, b.left + parseFloat(pad.paddingLeft)) : EDGE;
      const hi = b && pad ? Math.min(vw - EDGE, b.right - parseFloat(pad.paddingRight)) : vw - EDGE;
      // The one width, in a window too narrow for it the window's own; one kept within something narrower stands out past it.
      const w = Math.min(widthOf(p), vw - EDGE * 2);
      // Beside, to the right: past the right edge of what it's kept within (or the trigger's), while the window has room for it there.
      const from = Math.round((b ? b.right : r.right) + GAP + 2);
      const right = beside === "right" && w <= vw - EDGE - from;
      // Measured at the width it will have: one first drawn at its own width wraps otherwise, and its
      // height (and so where a panel over its trigger starts) would be a line out until it settled.
      p.style.width = `${w}px`;
      // Its own height, not the one a room it was fitted to gave it: a panel that shrinks into its
      // room would otherwise read as fitting, open up again, and never settle.
      // The room a whole panel's cards were fitted to goes too, or they would measure as fitting where they don't.
      const fitted = p.style.maxHeight;
      const fittedRoom = p.style.getPropertyValue("--lc-pop-room");
      p.style.maxHeight = "none";
      p.style.removeProperty("--lc-pop-room");
      const h = p.scrollHeight;
      p.style.maxHeight = fitted;
      if (fittedRoom) p.style.setProperty("--lc-pop-room", fittedRoom);
      // What a whole panel holds may say how much of it must show: a number, or all of it (the model picker on Fusion's rows).
      const says = whole ? p.querySelector<HTMLElement>("[data-least]")?.dataset.least : undefined;
      const { side, max: room, slide } = panelSide({ h, below, above, prefer, keep, keepMin: KEEP_MIN, whole, least: says === "all" ? h : says ? Number(says) : undefined });
      const max = slide ? Math.min(room!, vh - EDGE - TOP_ROW) : room;
      const tall = Math.min(h, max ?? h);
      // It grows out of its trigger, from the edge it hangs from, wherever it was placed (above, below, beside).
      const grow = (s: Place["side"] | "over", left: number, top: number, width: number, height: number) => originCss(originOf(s, { left, top, width, height }, r));
      if (right) {
        const fit = Math.min(h, vh - EDGE - TOP_ROW);
        const top = Math.max(TOP_ROW, Math.min(r.top - 8, vh - EDGE - fit));
        settle({ side: "right", top: Math.round(top), left: from, max: h > fit ? fit : undefined, w, origin: grow("right", from, Math.round(top), w, fit), ready: true });
        return;
      }
      // Beside, to the left (the session tray's menus): level with the trigger's top, kept on screen.
      if (beside === "left" && r.left - GAP - w >= EDGE) {
        const fit = Math.min(h, vh - EDGE - TOP_ROW);
        const top = Math.max(TOP_ROW, Math.min(r.top, vh - EDGE - fit));
        const left = Math.round(r.left - GAP * 2 - w);
        settle({ side: "left", top: Math.round(top), left, max: h > fit ? fit : undefined, w, origin: grow("left", left, Math.round(top), w, fit), ready: true });
        return;
      }
      const left = panelLeft(align, r, w, lo, hi, out);
      const top = slide ? vh - EDGE - tall : side === "bottom" ? r.bottom + GAP : Math.max(TOP_ROW, r.top - GAP - tall);
      settle({ side, top: Math.round(top), left: Math.round(left), max, w, origin: grow(slide ? "over" : side, Math.round(left), Math.round(top), w, tall), ready: true });
    };
    place();
    window.addEventListener("resize", place);
    // A scroller under the trigger moving it: the panel follows rather than floating off. Its own
    // lists scrolling move nothing, and measuring would put them back at the top mid-scroll. Nor does
    // a scroller the trigger isn't in: a reply streaming in the chat scrolls it every frame.
    const moved = (e: Event) => {
      const t = e.target;
      if (!(t instanceof Node) || panel.current?.contains(t)) return;
      if (anchor.current && t.contains(anchor.current)) place();
    };
    window.addEventListener("scroll", moved, true);
    // Content that arrives after it opens (a list still loading) gets room, or the other side. Drawn before the frame it came in is
    // shown (flushSync): left to React's own time, the menu stood one frame where its old height had put it.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => flushSync(place));
    const watch = () => {
      ro?.disconnect();
      for (const c of panel.current?.children ?? []) ro?.observe(c);
    };
    watch();
    // A panel whose parts are swapped for others (a choice of the + menu's, opened in the menu's place, and back) is
    // placed again for the new parts and watches them: watching only the parts it opened with, it kept the short list's
    // place and the levels ran down over the message box and off the window. Only its own parts: what changes deeper in
    // (a long list's rows as it scrolls) is not watched, as measuring would put that list back at its top.
    // A closing panel stays where it was for its exit.
    const mo = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => panel.current?.hasAttribute("data-closing") || (watch(), flushSync(place)));
    if (panel.current) mo?.observe(panel.current, { childList: true });
    return () => {
      mo?.disconnect();
      ro?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", moved, true);
    };
  }, [open, out]);
  return at;
}

/** How wide a panel stands: as every pop-up does, or as the model picker, the folder menu (FolderMenu.tsx) or the list of updates (Updates.tsx) does where it holds one. */
const widthOf = (panel: HTMLElement) => (panel.querySelector(".lc-pk") ? PICK_W : panel.querySelector(".lc-fm, .lc-dial") ? FOLDER_W : panel.querySelector(".lc-up") ? UPDATES_W : POP_W);

/** A press in the menu of a right-click in a field (ContextMenu `keep`): it is over whatever holds that field, and closes none of it. */
const inKept = (n: Node | null) => n instanceof Element && Boolean(n.closest("[data-kept]"));
/** Rows inside a menu are its items: role="menuitem", which the arrow keys go by. */
const InMenu = createContext(false);
/**
  The panels a menu has opened to its side (SubMenu): they live in the layer above the window, outside the
  menu's own box, so a press in one would read as a press outside the menu and close both. The menu that
  opened them counts them as its own.
*/
const Subs = createContext<Set<HTMLElement> | null>(null);
/** The side list that a resting pointer's menu has open now (SubMenu `hover`), how long a rest opens or shuts one, and how long while the pointer is on its way to the open one. */
let resting: { menu: HTMLElement; panel: HTMLElement; shut: () => void } | null = null;
const REST = 90;
const REST_AIM = 320;
/**
  A ref the dismiss hook can ask: is this node in one of the side panels? While a pop opened over the panel is up
  (`data-over`, the sidekick's chooser over the model picker) every press counts as the panel's own: a press outside
  closes only the pop on top, which goes by its own dismiss. So does a press in the menu of a right-click in one of the panel's fields.
*/
function useSubs() {
  const subs = useRef(new Set<HTMLElement>());
  const inside = useRef({ contains: (n: Node | null) => inKept(n) || [...subs.current].some((s) => s.contains(n) || s.hasAttribute("data-over")) } as unknown as HTMLElement);
  return { subs: subs.current, inside };
}

/**
  A trigger and a pop-up under (or over) it, in the layer above the window, in the app's one shape and width (menu-place.ts POP_W,
  app.css .lc-pop-panel). The panel gets `close`.
*/
export function Pop({
  trigger,
  label,
  children,
  align = "start",
  side = "bottom",
  className,
  triggerClass,
  disabled,
  keep = false,
  menu = false,
  triggerAttrs,
  within,
  describedBy,
  bare = false,
  out = 0,
  open: openAsked,
  onOpenChange,
  tip,
  over = false,
}: {
  trigger: ReactNode;
  label: string;
  children: (close: () => void) => ReactNode;
  align?: "start" | "end" | "center";
  /** "left" opens beside the trigger, as the session tray's menus do; "right" past the right edge of `within` (or the trigger), as the sidebar's Carry on does. */
  side?: "top" | "bottom" | "left" | "right";
  /** Does nothing: every pop-up is one width. Here only until the last caller has dropped it. */
  width?: number | "trigger" | "within";
  className?: string;
  triggerClass?: string;
  disabled?: boolean;
  /** Stay on `side` while there's fair room, fitting to it, rather than flip to where it all fits. */
  keep?: boolean;
  /** A menu of actions rather than a panel: its rows are menu items, and the arrow keys move between them. */
  menu?: boolean;
  /** More for the trigger itself: the page it stands for being open (aria-current), a state its look reads. */
  triggerAttrs?: Record<string, string | boolean | undefined>;
  /** An element it stays inside sideways (its padding apart), as the sidebar's foot menu stays in the sidebar. */
  within?: () => HTMLElement | null;
  /** The id of a line inside the panel that says what it is (Carry on's), read after its label. */
  describedBy?: string;
  /** No glass of its own: what it holds draws its own cards (the model picker's rail, list and side card). */
  bare?: boolean;
  /** How far it hangs out past the trigger's edge it is aligned on, in px: the model picker's side card past its chip (picker.ts pickerOut). */
  out?: number;
  /** Open or shut from outside, as a key opens the agents popup; leave both unset and the trigger alone opens it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The app's tip on an icon-only trigger (Tips.tsx), its key in grey as "Add (⌘U)" gives it. */
  tip?: string;
  /** Opened from inside another pop and stacked over it (the sidekick's chooser): a press outside or Escape closes only this one. */
  over?: boolean;
}) {
  const [own, setOwn] = useState(false);
  const open = openAsked ?? own;
  const setOpen = (v: boolean) => {
    if (openAsked === undefined) setOwn(v);
    onOpenChange?.(v);
  };
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { subs, inside } = useSubs();
  // A pop inside another's panel lives in the layer outside that panel's box, so a press in it would read as a press
  // outside the one it was opened from and close both: counted as that one's own while it is open.
  const outer = useContext(Subs);
  useLayoutEffect(() => {
    const p = panel.current;
    if (!open || !p || !outer) return;
    outer.add(p);
    return () => void outer.delete(p);
  }, [open]);
  // Shut, it stays on screen for its exit (usePresence), placed where it was, then goes.
  const life = usePresence(open, MOTION.menuOut);
  const at = usePlace(life.mounted, btn, panel, side === "left" || side === "right" ? "bottom" : side, align, keep, side === "left" || side === "right" ? side : false, within, bare, out);
  useDismiss(open, () => setOpen(false), [wrap, panel, inside], btn);
  const close = () => {
    setOpen(false);
    btn.current?.focus({ preventScroll: true });
  };
  // Shut from outside (a key, its caller) with the keyboard in it: the keyboard goes back to the trigger at once, not when the exit ends.
  useLayoutEffect(() => {
    if (life.closing && panel.current?.contains(document.activeElement)) btn.current?.focus({ preventScroll: true });
  }, [life.closing]);
  // Focus moves into the panel once it is placed, so the keyboard carries on inside it.
  useEffect(() => {
    if (!open || !at.ready) return;
    // A part may say where the keyboard starts (the model picker's Find, past its rail); else the first that takes it.
    const first = panel.current?.querySelector<HTMLElement>("[data-autofocus]") ?? panel.current?.querySelector<HTMLElement>("input, textarea, [data-on], button, [tabindex]:not([tabindex='-1'])");
    first?.focus({ preventScroll: true });
    // The one picked far down a long list is brought into the list's view, which moves nothing but the list.
    if (first?.hasAttribute("data-autofocus")) first.scrollIntoView({ block: "nearest" });
  }, [open, at.ready]);
  return (
    <div ref={wrap} className={cx("lc-pop", className)}>
      <button ref={btn} type="button" data-tip={tip} {...triggerAttrs} className={cx("lc-pick l-focus", triggerClass)} aria-haspopup={menu ? "menu" : "dialog"} aria-expanded={open} aria-label={label} disabled={disabled} data-open={open || undefined} onClick={() => setOpen(!open)}>
        {trigger}
      </button>
      {life.mounted &&
        createPortal(
          <div
            ref={panel}
            className={cx("l-pop lc-pop-panel lc-layer", bare && "lc-pop-bare")}
            data-side={at.side}
            data-align={align}
            data-ready={at.ready || undefined}
            data-closing={life.closing || undefined}
            data-over={(over && !life.closing) || undefined}
            // Closing, it takes no presses and a screen reader no longer finds it; the trigger has the keyboard already.
            inert={life.closing || undefined}
            aria-hidden={life.closing || undefined}
            role={menu ? "menu" : "dialog"}
            aria-label={label}
            aria-describedby={describedBy}
            onTransitionEnd={life.onEnd}
            // Placed here, not by Liner's anchored rules: those (bottom, translate) would fight the fixed layer.
            style={{ width: at.w ?? POP_W, maxHeight: at.max, ...(at.max !== undefined ? { "--lc-pop-room": `${at.max}px` } : {}), top: at.top, left: at.left, right: "auto", bottom: "auto", translate: "none", transformOrigin: at.origin }}
            onKeyDown={(e) => {
              // Something inside that took the Escape first (a list open in the panel) has closed itself; the panel stays.
              if (e.key === "Escape" && !e.defaultPrevented) {
                e.preventDefault();
                close();
              }
              // A menu's rows, by the arrow keys, Home and End, round from the last to the first; a text field in it keeps them for its caret.
              if (menu && movesRows(e.key, inText(e.target as HTMLElement))) {
                const rows = [...(panel.current?.querySelectorAll<HTMLElement>("[role^='menuitem']:not(:disabled)") ?? [])];
                const i = rows.indexOf(document.activeElement as HTMLElement);
                const to = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
                rows[to]?.focus();
                e.preventDefault();
              }
            }}
          >
            <Parting of={panel} />
            <Closing.Provider value={life.closing}>
              <Subs.Provider value={subs}>
                <InMenu.Provider value={menu}>
                  <Held hold={life.closing}>{life.closing ? null : children(close)}</Held>
                </InMenu.Provider>
              </Subs.Provider>
            </Closing.Provider>
          </div>,
          // Inside a modal dialog the panel joins it in the top layer, or the dialog would cover it.
          wrap.current?.closest("dialog[open]") ?? document.body,
        )}
    </div>
  );
}

/**
  A menu at the pointer, for right-clicks, or hung under a row's ··· (`under`, the button's box, and `row`, the row's):
  the same pop-up at the same width, kept inside the window and under its top row (menu-place.ts). Asked for in a modal dialog it is drawn in
  that dialog, or the dialog would cover it. `keep`: the field that has the keyboard keeps it (keep-field.ts), and the menu is worked from there.
*/
export function ContextMenu({ at, label, onClose, keep = false, children }: { at: { x: number; y: number; under?: Box; row?: Box } | null; label: string; onClose: () => void; children: (close: () => void) => ReactNode; /** Does nothing (see Pop). */ width?: number; keep?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const [put, setPos] = useState<{ n: number; top: number; left: number; w: number; max?: number; side: "top" | "bottom"; origin: string } | null>(null);
  const { subs, inside } = useSubs();
  useDismiss(Boolean(at), onClose, [panel, inside]);
  // Focus goes back where it was when the menu goes: a row whose menu the keyboard opened keeps the keyboard.
  const shown = Boolean(at);
  useLayoutEffect(() => {
    if (!shown || keep) return;
    const back = document.activeElement as HTMLElement | null;
    return () => back?.focus({ preventScroll: true });
  }, [shown]);
  // Shut, it stays where it was for its exit (usePresence): the place it was opened at is kept until it has gone.
  const life = usePresence(shown, MOTION.menuOut);
  // Asked for at another place while it shows or fades (a right-click on another row), it comes in there as a new menu, and the old
  // one fades where it was: one panel carried across the window in a frame read as a jump.
  const last = useRef(at);
  const n = useRef(1);
  if (!life.mounted) last.current = null;
  if (at && last.current && (at.x !== last.current.x || at.y !== last.current.y)) n.current++;
  if (at) last.current = at;
  const nth = n.current;
  const pos = put?.n === nth ? put : null;
  const held = at ?? (life.mounted ? last.current : null);
  // Looked for once for each menu, as it comes in: it stays in the layer it opened in until it has gone.
  const layer = useRef<{ n: number; el: Element } | null>(null);
  if (!held) layer.current = null;
  else if (layer.current?.n !== nth) layer.current = { n: nth, el: layerAt(held) };
  useLayoutEffect(() => {
    const p = panel.current;
    const at = held;
    if (!at || !p) return setPos(null);
    const place = () => {
      const w = Math.min(widthOf(p), document.documentElement.clientWidth - EDGE * 2);
      // Measured at the width it will have, and at its own height, not the room it was fitted to last time.
      p.style.width = `${w}px`;
      const fitted = p.style.maxHeight;
      p.style.maxHeight = "none";
      const h = p.scrollHeight;
      p.style.maxHeight = fitted;
      const to = placeMenu({ at, under: at.under, row: at.row, w, h, vw: document.documentElement.clientWidth, vh: window.innerHeight });
      // It grows from what opened it: the ··· it hangs from, else the pointer, on the side it was put (over it or under it).
      const from = at.under ? { left: at.under.left, top: at.under.top, width: at.under.right - at.under.left, height: at.under.bottom - at.under.top } : { left: at.x, top: at.y, width: 0, height: 0 };
      const origin = originCss(originOf(to.side, { left: to.left, top: to.top, width: w, height: to.max ?? h }, from));
      if (!p.hasAttribute("data-ready")) standOff(p, to.side);
      setPos((was) => (was && was.n === nth && was.top === to.top && was.left === to.left && was.w === w && was.max === to.max && was.side === to.side && was.origin === origin ? was : { n: nth, top: to.top, left: to.left, w, max: to.max, side: to.side, origin }));
    };
    place();
    // A list that opens in the menu's place (Snooze until, Move to a group) is another height: the menu keeps to its button, above or below.
    // The panel itself is watched, since its rows may sit in a part that draws no box of its own (display: contents).
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => flushSync(place));
    ro?.observe(p);
    window.addEventListener("resize", place);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [held?.x, held?.y, nth]);
  // The first row (or the field that finds in it) has the keyboard once it is placed; placed again (a list opened in it), the focus stays where the list put it.
  useEffect(() => {
    if (pos && at && !keep) (panel.current?.querySelector<HTMLElement>("[data-autofocus]") ?? panel.current?.querySelector<HTMLElement>("button:not(:disabled)"))?.focus({ preventScroll: true });
  }, [pos?.n]);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const field = document.activeElement;
    if (keep && shown && pos && panel.current && field instanceof HTMLElement) return keepField(field, panel.current, () => close.current());
  }, [keep, shown, pos?.n]);
  if (!held) return null;
  const over = layer.current?.el ?? document.body;
  const menu = createPortal(
    <div
      key={nth}
      ref={panel}
      id={id}
      data-kept={keep || undefined}
      className="l-pop lc-pop-panel lc-layer"
      // The side it was put on, over the pointer or under it, so it grows from that edge (it said "bottom" whatever happened).
      data-side={pos?.side ?? "bottom"}
      data-ready={pos ? true : undefined}
      data-closing={life.closing || undefined}
      inert={life.closing || undefined}
      aria-hidden={life.closing || undefined}
      role="menu"
      aria-label={label}
      onTransitionEnd={life.onEnd}
      style={{ width: pos?.w ?? Math.min(POP_W, document.documentElement.clientWidth - EDGE * 2), top: pos?.top ?? -9999, left: pos?.left ?? -9999, maxHeight: pos?.max, right: "auto", bottom: "auto", translate: "none", transformOrigin: pos?.origin }}
      onKeyDown={(e) => {
        if (movesRows(e.key, inText(e.target as HTMLElement))) {
          const list = [...(panel.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
          const i = list.indexOf(document.activeElement as HTMLElement);
          list[e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
          e.preventDefault();
        }
      }}
    >
      <Parting of={panel} />
      <Closing.Provider value={life.closing}>
        <Subs.Provider value={subs}>
          <InMenu.Provider value>
            <Held hold={life.closing}>{life.closing ? null : children(onClose)}</Held>
          </InMenu.Provider>
        </Subs.Provider>
      </Closing.Provider>
    </div>,
    over,
  );
  // The keyboard never comes to a kept menu, so that it came up is said beside it: empty first, then its name, which is what a screen reader hears.
  return (
    <>
      {menu}
      {keep && createPortal(<span className="l-sr-only" role="status">{pos && !life.closing ? label : ""}</span>, over)}
    </>
  );
}

/**
  A menu that a part draws in place rather than in a Pop (the findings at one spot on the design canvas): its rows are
  the menu's items, so a reader hears them as such, and ↑ ↓ Home End walk them as they do in every other menu.
*/
export function MenuList({ className, label, children }: { className?: string; label: string; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={list}
      className={className}
      role="menu"
      aria-label={label}
      onKeyDown={(e) => {
        if (!movesRows(e.key, inText(e.target as HTMLElement))) return;
        const rows = [...(list.current?.querySelectorAll<HTMLElement>("[role^='menuitem']:not(:disabled)") ?? [])];
        const i = rows.indexOf(document.activeElement as HTMLElement);
        const to = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
        rows[to]?.focus();
        e.preventDefault();
      }}
    >
      <InMenu.Provider value>{children}</InMenu.Provider>
    </div>
  );
}

/**
  The app's one menu row, in every menu and picker of Code, Bots, Liner Design and Liner Security: one line 32px high, set 5px in
  from the menu's edge with a corner of 8, a 16px icon in the icons' grey (never the accent), the title in ink at 14px, and at the
  far right, in 13px grey, its key or value (`end`: words too long for the row are cut, the name keeps its place), a tick when it is
  the one picked (`on`), a switch for one that is turned on and off with the menu still open (`sw`), or for a row that opens a list in
  the menu's place (`opens`, the list's name, which the row carries as data-opens so focus can come back to it)
  a ›. A row whose value leads somewhere else (a surface, a page) without opening a list takes `chevron`
  for the same ›. A row with no icon starts its words at the icons' edge. `red`: a destructive row, in the
  danger colour from the start (Stop, Turn the swarm off); `forGood` is the same look for a row that deletes.
  A `note` is the row's tooltip, not a second line: only a row that can't be read without it shows it
  under the title (`keepNote`: a confirm about to act, a row that can't be pressed and says why); the row is then 46 high.
  That line is one line, cut with its whole in the tooltip, so say it in about thirty letters (`tip`: more of it, for the tooltip); a
  confirm, a row that can't be pressed, or one whose line must be read before it is given (`whole`: what a yes covers) takes the lines it needs.
  A note that says WHICH thing the row is (`which`: a project's path or remote beside another of the same name, a skill's
  path, a version's frame count) stays in sight on the title's line, at its end in the third ink, cut with an ellipsis
  (from the left for a path, `whichPath`, so its end shows) and whole in its tooltip. A note that isn't words (code, two
  lines) can't be a tooltip, so without `keepNote` it shows there too rather than being dropped.
  `path`: its name is a path, cut from its start where it doesn't fit, so the file it ends in shows.
  `rove`: one of the rows the arrow keys walk in a place that walks them (the model picker's pinned rows, Models.tsx rove).
  `first`: the row the keyboard starts on as the menu opens (a Select's own pick), in place of the menu's first.
  Picked, its tick goes at the end and the icon stays (`keepIcon` is how that was asked for once; it is the
  rule now, and the prop stays so the rows that pass it need no change).
  `danger`: the confirm's look, a row about to do what can't be undone (ConfirmRow). `forGood`: a row
  that deletes for good is red from the start; one that can be undone (Archive) never is.
*/
export function Row({ title, note, tip: more, keepNote, whole, path, which, whichPath, rove, first, on, sw, icon, end, opens, chevron, disabled, keepIcon: _keepIcon, danger, forGood, red, label, back, onPick, onBlur }: { title: ReactNode; note?: ReactNode; tip?: string; keepNote?: boolean; whole?: boolean; path?: boolean; which?: string; whichPath?: boolean; rove?: boolean; first?: boolean; on?: boolean; sw?: boolean; icon?: ReactNode; end?: ReactNode; opens?: string; chevron?: boolean; disabled?: boolean; keepIcon?: boolean; danger?: boolean; forGood?: boolean; red?: boolean; label?: string; back?: boolean; onPick?: () => void; onBlur?: () => void }) {
  const tickEnd = Boolean(on);
  const inMenu = useContext(InMenu);
  const shown = keepNote && note;
  const words = typeof note === "string" || typeof note === "number";
  const tip = more ?? (!shown && words ? String(note) : undefined);
  // What it says of itself to a screen reader: the one picked of several, or a switch.
  const checked = sw ?? on;
  const loose = !shown && !words && note !== undefined && note !== null && note !== false ? note : undefined;
  const aside = which ? (
    <span className="lc-row-which" data-path={whichPath || undefined} title={which}>
      {whichPath ? <bdi>{which}</bdi> : which}
    </span>
  ) : loose !== undefined ? (
    <span className="lc-row-which">{loose}</span>
  ) : undefined;
  return (
    <button type="button" className="lc-row l-focus" role={inMenu ? (checked === undefined ? "menuitem" : "menuitemcheckbox") : undefined} aria-label={label} aria-haspopup={opens ? "menu" : undefined} data-opens={opens} data-back={back || undefined} data-rove={rove || undefined} data-autofocus={first || undefined} title={tip} data-on={on || undefined} data-danger={danger || undefined} data-for-good={forGood || red || undefined} data-bare={icon ? undefined : true} data-whole={whole || undefined} disabled={disabled} aria-pressed={inMenu ? undefined : checked} aria-checked={inMenu ? checked : undefined} onPointerEnter={saidWhole} onClick={onPick} onBlur={onBlur}>
      {icon && <span className="lc-row-tick">{icon}</span>}
      <span className="lc-row-t">
        {aside ? (
          <span className="lc-row-line">
            <b>{title}</b>
            {aside}
          </span>
        ) : (
          <b data-path={path || undefined}>{path ? <bdi>{title}</bdi> : title}</b>
        )}
        {shown && <small>{note}</small>}
      </span>
      {(end || tickEnd || sw !== undefined || opens || chevron) && (
        <RowEnd end={end} under={Boolean(shown)}>
          {tickEnd && <I.check size={14} className="lc-row-on" />}
          {sw !== undefined && (
            <span className="lc-row-sw" data-on={sw || undefined} aria-hidden>
              <i />
            </span>
          )}
          {(opens || chevron) && <I.chevR size={12} />}
        </RowEnd>
      )}
    </button>
  );
}
/**
  What a row had to cut with an ellipsis (its name, its value, the line under it) says itself whole in a tooltip, looked at as the pointer comes, since
  only the drawn row knows what didn't fit. The row's own note, a tooltip too, goes under it. Words that went for want of room can't be pointed at, so
  the row's own tooltip says them.
*/
export function saidWhole(e: { currentTarget: HTMLElement }) {
  const row = e.currentTarget;
  const was = row.dataset.gone;
  const own = was !== undefined && row.title.endsWith(was) ? row.title.slice(0, row.title.length - was.length) : row.title;
  const words = row.querySelector<HTMLElement>(".lc-row-say > .lc-row-v");
  const gone = words && words.offsetWidth === 0 && !own.includes(words.textContent ?? "") ? `${own ? "\n" : ""}${words.textContent}` : undefined;
  if (gone) (row.title = own + gone), (row.dataset.gone = gone);
  else if (was !== undefined) (row.title = own), delete row.dataset.gone;
  for (const el of row.querySelectorAll<HTMLElement>("b, small, .lc-row-v, .lc-row-which")) {
    if (el.scrollWidth > el.clientWidth + 1) (el.title = [el.textContent, row.title].filter(Boolean).join("\n")), (el.dataset.cut = "");
    else if (el.dataset.cut !== undefined) el.removeAttribute("title"), delete el.dataset.cut;
  }
}
/** An end of more than this many letters is words, which take only what the row's name leaves them; a shorter one (2h, ⌘F, #42) is a value, always whole. */
const LONG_END = 9;
/**
  A row of a list the message box's own keys work (what @, / and $ find, the stashed drafts): drawn as a menu's row, but an option that the arrows light
  while the words you type keep the caret. `path`: a name cut from its start, so a file deep in the project still shows which one it is.
*/
export function OptionRow({ title, path, icon, end, tag, tip, lit, onLit, onPick, ...data }: { title: string; path?: boolean; icon?: ReactNode; end?: ReactNode; tag?: string; tip?: string; lit: boolean; onLit: () => void; onPick: () => void; "data-kind"?: string }) {
  return (
    <button type="button" role="option" tabIndex={-1} aria-selected={lit} className="lc-row lc-mention-row" title={tip} data-bare={icon ? undefined : true} {...data} onPointerEnter={saidWhole} onMouseEnter={onLit} onMouseDown={(e) => (e.preventDefault(), onPick())}>
      {icon && <span className="lc-row-tick">{icon}</span>}
      <span className="lc-row-t">
        <b data-path={path || undefined}>{path ? <bdi>{title}</bdi> : title}</b>
      </span>
      {(end || tag) && <RowEnd end={end}>{tag && <span className="lc-row-tag">{tag}</span>}</RowEnd>}
    </button>
  );
}
/**
  What stands at a row's right end: its value or key, then what the row draws itself (a tick, a switch, a ›), which nothing pushes out. Words there
  are the second to be read: the name is whole for as long as it fits, they are cut to what is left, and go when that is under some eight letters
  (app.css .lc-row-say). `under`: the row has a line under its name, which may be longer than the name and would take all the room; there they share.
*/
function RowEnd({ end, under, children }: { end?: ReactNode; under?: boolean; children?: ReactNode }) {
  const words = typeof end === "string" || typeof end === "number" ? String(end) : undefined;
  const long = words !== undefined && words.length > LONG_END;
  if (long && !under)
    return (
      <>
        <span className="lc-row-say">
          <span className="lc-row-v">{end}</span>
        </span>
        {Children.toArray(children).length > 0 && <span className="lc-row-end">{children}</span>}
      </>
    );
  return (
    <span className="lc-row-end" data-long={long || undefined}>
      {words === undefined ? (
        end
      ) : (
        <span className="lc-row-v">{end}</span>
      )}
      {children}
    </span>
  );
}

/**
  The way back from a list that opened in a menu's place (the branches under From a branch, older versions): a menu row like every other, its ‹ in the icons' column and the list's
  name as its words in the second ink (put a Sep after it where the menu has rules). It carries data-back, so a part that puts the keyboard on the
  list's first row passes over it with `:not([data-back])`. In a menu it is one of the menu's items; `menu`
  makes it one where the panel is not a Pop menu. `rove`: one of the rows the arrow keys walk (Models.tsx rove),
  on by default as the old back row was.
*/
export function BackRow({ name, label, menu, rove = true, onBack }: { name: ReactNode; label?: string; menu?: boolean; rove?: boolean; onBack: () => void }) {
  const row = <Row title={name} icon={<I.chevL size={14} />} label={label ?? (typeof name === "string" ? `Back from ${name}` : "Back")} back rove={rove} onPick={onBack} />;
  return menu ? <InMenu.Provider value>{row}</InMenu.Provider> : row;
}

/**
  A row that opens a menu to its side (board Menus: Your apps, a Browser's Width, Snooze until): the row
  with its value and a ›, and beside the menu it is in, level with the row, a menu of its own in the same
  shape. It opens by a press, Enter or →, and goes by Escape or ←, back to its row; a press outside every
  menu closes them all, and a press on another row of the first closes this one. `children` gets `done`,
  which closes it; pass the outer menu's `close` too when a pick should close everything. It works inside
  a Pop and a ContextMenu.
  `hover`: resting the pointer on the row opens it too (the folder menu's lists), and it stays while the pointer is on it, on its row or on
  the way there (menu-place.ts headsFor); another row of the menu closes it. The keyboard stays where it was then, so what is typed goes on.
*/
export function SubMenu({ title, icon, value, label, disabled, note, hover, children }: { title: ReactNode; icon?: ReactNode; value?: ReactNode; label: string; disabled?: boolean; /** Its tooltip, as a Row's note is. */ note?: string; /** Does nothing (see Pop). */ width?: number; hover?: boolean; children: (done: () => void) => ReactNode }) {
  const subs = useContext(Subs);
  // A menu item only inside a menu, as Row is: in the pinned Session card, which is no menu, it is a plain button that opens one.
  const inMenu = useContext(InMenu);
  const row = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; max?: number; side: "left" | "right"; w: number; origin: string } | null>(null);
  /*
    Whether it opens to the menu's left (no room at its right, as +'s More at the window's right edge): its row's chevron
    then points left, the way it goes. Read as the row is pointed at or reached by the keyboard, before it is pressed, and
    from where it was placed once open.
  */
  const [leftward, setLeftward] = useState(false);
  const guess = () => {
    const r = row.current;
    if (!r || open) return;
    const menu = r.closest<HTMLElement>(".lc-pop-panel");
    const m = (menu ?? r).getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    setLeftward(sideMenuLeft(m, Math.min(menu ? widthOf(menu) : POP_W, vw - EDGE * 2), vw, menu?.dataset.side === "left") < m.left);
  };
  /*
    Opened by resting on its row. A press or a key opens it with the keyboard inside; this leaves the keyboard alone. One list of a menu is
    open at a time (`resting`), and the next waits a little longer while the pointer is on its way to that one.
  */
  const rested = useRef(false);
  const wait = useRef(0);
  const later = (e: { clientX: number; clientY: number; movementX: number; movementY: number }, to: HTMLElement | null | undefined, go: () => void) => {
    const heads = Boolean(to) && headsFor({ x: e.clientX - e.movementX, y: e.clientY - e.movementY }, { x: e.clientX, y: e.clientY }, to!.getBoundingClientRect());
    if (wait.current && !heads) return;
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => ((wait.current = 0), go()), heads ? REST_AIM : REST);
  };
  /** Whether its list has room beside the menu. In a window too narrow for that it would lie over the menu's other rows, so only a press opens it there. */
  const beside = () => {
    const menu = row.current?.closest<HTMLElement>(".lc-pop-panel");
    if (!menu) return true;
    const m = menu.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const w = Math.min(widthOf(menu), vw - EDGE * 2);
    const left = sideMenuLeft(m, w, vw, menu.dataset.side === "left");
    return left >= m.right || left + w <= m.left;
  };
  const stay = () => {
    window.clearTimeout(wait.current);
    wait.current = 0;
  };
  useEffect(() => stay, []);
  const shutBy = useRef(() => {});
  shutBy.current = () => {
    stay();
    // The keyboard in it goes back to the row, as when a key shuts it.
    if (panel.current?.contains(document.activeElement)) return done();
    setOpen(false);
  };
  useEffect(() => {
    if (!open) return void (rested.current = false);
    const menu = row.current?.closest<HTMLElement>(".lc-pop-panel");
    const p = panel.current;
    if (!hover || !menu || !p) return;
    const me = { menu, panel: p, shut: () => shutBy.current() };
    resting = me;
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const at = (e.target as Element).closest?.(".lc-row, input");
      if (!at || row.current?.contains(at)) return stay();
      later(e, panel.current, () => shutBy.current());
    };
    menu.addEventListener("pointermove", over);
    menu.addEventListener("pointerleave", stay);
    p.addEventListener("pointerenter", stay);
    return () => {
      stay();
      if (resting === me) resting = null;
      menu.removeEventListener("pointermove", over);
      menu.removeEventListener("pointerleave", stay);
      p.removeEventListener("pointerenter", stay);
    };
  }, [open]);
  const done = () => {
    setOpen(false);
    row.current?.focus({ preventScroll: true });
  };
  // Shut, it plays its exit as a menu does; the menu it opened from closing takes it with it, in step.
  const life = usePresence(open, MOTION.menuOut);
  const outerClosing = useContext(Closing);
  const closing = life.closing || outerClosing;
  // Counted as the menu's own while it shows, so a press in it doesn't close the menu.
  useLayoutEffect(() => {
    const p = panel.current;
    if (!open || !p || !subs) return;
    subs.add(p);
    return () => void subs.delete(p);
  }, [open]);
  // Beside the menu it opened from: to its right while the window has room, else its left (menu-place.ts sideMenuLeft).
  useLayoutEffect(() => {
    if (!life.mounted) return setPos(null);
    // While it closes it stays where it was.
    if (!open) return;
    const r = row.current;
    const p = panel.current;
    const menu = r?.closest<HTMLElement>(".lc-pop-panel");
    if (!r || !p) return;
    const place = () => {
      const m = (menu ?? r).getBoundingClientRect();
      const rr = r.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const w = Math.min(widthOf(p), vw - EDGE * 2);
      // Measured at the width it will have, as a pop-up under its trigger is (usePlace).
      p.style.width = `${w}px`;
      const left = sideMenuLeft(m, w, vw, menu?.dataset.side === "left");
      // Its own height, not the room it was fitted to last time.
      const fitted = p.style.maxHeight;
      p.style.maxHeight = "none";
      const h = p.scrollHeight;
      p.style.maxHeight = fitted;
      const fit = Math.min(h, vh - EDGE - TOP_ROW);
      const up = menu?.dataset.side === "top" || menu?.dataset.up !== undefined;
      if (up) p.dataset.up = "";
      const top = sideMenuTop({ row: rr, menu: m, h: fit, vh, up });
      const side = left < m.left ? "left" : "right";
      // It grows out of its row, from the edge it opened beside.
      const origin = originCss(originOf(side, { left: Math.round(left), top: Math.round(top), width: w, height: fit }, rr));
      if (!p.hasAttribute("data-ready")) standOff(p, side);
      const to = { top: Math.round(top), left: Math.round(left), max: h > fit ? fit : undefined, side, w, origin } as const;
      setPos((was) => (was && was.top === to.top && was.left === to.left && was.max === to.max && was.side === to.side && was.w === to.w ? was : to));
      setLeftward(side === "left");
    };
    place();
    // What it lists may come after it opens (your repositories, a project's branches): it was placed for "Looking" and ran off the window once they came.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => flushSync(place));
    ro?.observe(p);
    window.addEventListener("resize", place);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [open, life.mounted]);
  // The keyboard goes in once it is placed: to its text field when it has one (a chooser's find field), else its first row.
  // A list still being read has no row yet: the keyboard stays on this row and goes in with the first one that comes (`waits`).
  const waits = useRef(false);
  const goIn = () => {
    const p = panel.current;
    const to = p?.querySelector<HTMLElement>(FIRST_FOCUS) ?? p?.querySelector<HTMLElement>(".lc-fm-list button:not(:disabled)") ?? (p?.querySelector(".lc-pop-none.l-shimmer") ? null : p?.querySelector<HTMLElement>("button:not(:disabled)"));
    waits.current = !to;
    to?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const p = panel.current;
    if (!open || !p) return void (waits.current = false);
    const mo = new MutationObserver(() => {
      if (!waits.current) return;
      const at = document.activeElement;
      // Gone on to something else meanwhile, it isn't pulled back.
      if (at === row.current || !at || at === document.body) goIn();
      else waits.current = false;
    });
    mo.observe(p, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [open]);
  useEffect(() => {
    if (pos && !rested.current) goIn();
  }, [Boolean(pos)]);
  // A press anywhere but here or on its row closes it (another row of the menu, or outside, where the menu goes too). A press in
  // a side menu opened from this one (Your apps inside +'s More) is one of its own: that menu is among the outer menu's `subs`.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || row.current?.contains(t) || inKept(t)) return;
      // (Two side menus of one menu are never open at once, a press on another row closing this one, so any other is this one's.)
      if ([...(subs ?? [])].some((s) => s !== panel.current && s.contains(t))) return;
      setOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [open]);
  return (
    <>
      <button
        ref={row}
        type="button"
        className="lc-row l-focus"
        role={inMenu ? "menuitem" : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        data-open={open || undefined}
        data-bare={icon ? undefined : true}
        disabled={disabled}
        title={note}
        onPointerEnter={(e) => (guess(), saidWhole(e))}
        onFocus={guess}
        onPointerMove={hover && !open ? (e) => e.pointerType === "mouse" && beside() && later(e, resting?.menu.contains(e.currentTarget) ? resting.panel : null, () => (resting?.menu.contains(row.current) && resting.shut(), (rested.current = true), setOpen(true))) : undefined}
        onPointerLeave={hover && !open ? stay : undefined}
        // Open already by resting on it, a press leaves it open, and a key goes in.
        onClick={(e) => (hover && open && rested.current ? e.detail === 0 && goIn() : (stay(), hover && !open && resting?.menu.contains(row.current) && resting.shut(), setOpen(!open)))}
        onKeyDown={(e) => {
          // ← on the row shuts a list the keyboard isn't in, as it does from inside.
          if (e.key === "ArrowLeft" && open) return void (e.preventDefault(), done());
          if (e.key !== "ArrowRight") return;
          e.preventDefault();
          if (open) goIn();
          else setOpen(true);
        }}
      >
        {icon && <span className="lc-row-tick">{icon}</span>}
        <span className="lc-row-t">
          <b>{title}</b>
        </span>
        <RowEnd end={value}>{leftward ? <I.chevL size={12} /> : <I.chevR size={12} />}</RowEnd>
      </button>
      {life.mounted &&
        createPortal(
          <div
            ref={panel}
            className="l-pop lc-pop-panel lc-layer"
            data-side={pos?.side ?? "right"}
            data-ready={pos ? true : undefined}
            data-closing={closing || undefined}
            inert={closing || undefined}
            aria-hidden={closing || undefined}
            role="menu"
            aria-label={label}
            onTransitionEnd={life.onEnd}
            style={{ width: pos?.w ?? Math.min(POP_W, document.documentElement.clientWidth - EDGE * 2), top: pos?.top ?? -9999, left: pos?.left ?? -9999, maxHeight: pos?.max, right: "auto", bottom: "auto", translate: "none", transformOrigin: pos?.origin }}
            onKeyDown={(e) => {
              // Its own Escape and ←: back to its row, the menu it came from still open. A text field in it keeps ← for its caret.
              const typing = inText(e.target as HTMLElement);
              if (backFromSide(e.key, typing) && !e.defaultPrevented) {
                e.preventDefault();
                e.stopPropagation();
                done();
              }
              if (movesRows(e.key, typing)) {
                const rows = [...(panel.current?.querySelectorAll<HTMLElement>("[role^='menuitem']:not(:disabled)") ?? [])];
                const i = rows.indexOf(document.activeElement as HTMLElement);
                const to = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
                rows[to]?.focus();
                e.preventDefault();
                e.stopPropagation();
              }
            }}
          >
            <Parting of={panel} />
            <Closing.Provider value={closing}>
              <InMenu.Provider value>
                <Held hold={closing}>{closing ? null : children(done)}</Held>
              </InMenu.Provider>
            </Closing.Provider>
          </div>,
          row.current?.closest("dialog[open]") ?? document.body,
        )}
    </>
  );
}
/**
  A row that asks before it acts: the first press turns it into its confirm (`sure`, in the danger look) and only a later
  press acts. The ask lives in the row, so it goes with the menu: shut, or another row's menu opened, it asks from the
  start. A press that comes too soon after the ask (confirm.ts) is the second click of a double-click and does nothing.
  The confirm's `sureNote` shows under it, since it says what the press will do; the first state's `note` is its tooltip.
  Where the row stays up (the team card pinned beside the chat), the ask runs out after CONFIRM_LAPSE or once the focus
  leaves the row, so it never waits in red for a press meant for something else.
*/
export function ConfirmRow({ title, sure, note, sureNote, icon, end, forGood, red, onConfirm }: { title: ReactNode; sure: ReactNode; note?: ReactNode; sureNote?: ReactNode; icon?: ReactNode; end?: ReactNode; forGood?: boolean; red?: boolean; onConfirm: () => void }) {
  const [askedAt, setAskedAt] = useState<number | null>(null);
  const asked = askedAt !== null;
  useEffect(() => {
    if (askedAt === null) return;
    const t = setTimeout(() => setAskedAt(null), CONFIRM_LAPSE);
    return () => clearTimeout(t);
  }, [askedAt]);
  return (
    <Row
      title={asked ? sure : title}
      note={asked ? sureNote : note}
      keepNote={asked}
      icon={icon}
      end={asked ? undefined : end}
      danger={asked}
      forGood={forGood}
      red={red}
      onBlur={asked ? () => setAskedAt(null) : undefined}
      onPick={() => {
        const now = performance.now();
        const step = confirmPress(askedAt, now);
        if (step === "ask") setAskedAt(now);
        else if (step === "do") onConfirm();
      }}
    />
  );
}
/**
  ConfirmRow's two presses for a control that isn't a menu row: `press(act)` asks on the first press and acts on a later
  one (confirm.ts), and the ask runs out after CONFIRM_LAPSE or when `reset` is called (the focus leaving), so it never
  waits for a press meant for something else.
*/
export function useConfirm() {
  const [askedAt, setAskedAt] = useState<number | null>(null);
  useEffect(() => {
    if (askedAt === null) return;
    const t = setTimeout(() => setAskedAt(null), CONFIRM_LAPSE);
    return () => clearTimeout(t);
  }, [askedAt]);
  return {
    asked: askedAt !== null,
    press: (act: () => void) => {
      const now = performance.now();
      const step = confirmPress(askedAt, now);
      if (step === "ask") setAskedAt(now);
      else if (step === "do") (setAskedAt(null), act());
    },
    reset: () => setAskedAt(null),
  };
}
/** A button that asks before it acts: its words turn into `sure` at the first press, and a later press acts (useConfirm). */
export function SureButton({ className, attrs, sure, onConfirm, children }: { className: string; attrs?: Record<string, string | undefined>; sure: ReactNode; onConfirm: () => void; children: ReactNode }) {
  const c = useConfirm();
  return (
    <button type="button" className={className} {...attrs} data-danger={c.asked || undefined} aria-live="polite" onBlur={c.reset} onClick={() => c.press(onConfirm)}>
      <AskWords asked={c.asked}>{c.asked ? sure : children}</AskWords>
    </button>
  );
}
/** The words of a button that asks before it acts: as they turn into the question, and back, the new ones fade in. As first drawn they are just there. */
export function AskWords({ asked, children }: { asked: boolean; children: ReactNode }) {
  const was = useRef(asked);
  const turned = useRef(false);
  if (was.current !== asked) (was.current = asked), (turned.current = true);
  return (
    <span key={String(asked)} className="lc-ask-w" data-turned={turned.current || undefined}>
      {children}
    </span>
  );
}
/* ---------- Copy ---------- */

/** The one "Copied" toast: said again, it takes the last one's place rather than stacking under it. */
const COPIED = -1;
/** Says a copy worked, for one made from a menu row or a command, where no button stays to show it (CopyIcon does). */
export function saidCopied(words = "Copied", opts?: ToastOptions) {
  // One on its way out would go on leaving with the new words in it.
  if (toast.get().some((t) => t.id === COPIED && t.removing)) toast.remove(COPIED);
  toast(words, { ...opts, id: COPIED });
}
/** Puts words on the clipboard and says in words when it couldn't. True once they are there. */
export async function copyText(text: string | (() => string | Promise<string>)): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(typeof text === "string" ? text : await text());
    return true;
  } catch (e) {
    toast.error("Couldn't copy it", { description: e instanceof Error ? e.message : String(e) });
    return false;
  }
}
/** Whether a copy worked a moment ago (MOTION.copied), and what to call once one did. A second copy starts the moment afresh. */
export function useCopied() {
  const [on, setOn] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const mark = () => {
    window.clearTimeout(timer.current);
    setOn(true);
    timer.current = window.setTimeout(() => setOn(false), MOTION.copied);
  };
  return [on, mark] as const;
}
/**
  The one Copy button: an icon button whose own icon turns into a tick, in ink, once the clipboard has the words, and back after
  a moment. So the answer is where you pressed, and no toast says it across the window. Its name never changes (a button renamed
  under the focus is read twice); a line only a screen reader hears says "Copied". A copy that fails says so in a toast. `label` is
  its name and its tip (`title` for another tip, or a key). `text` may be a function, for words that take time to get.
  While it says so it has data-copied, for a row that hides its buttons when the pointer leaves (app.css keeps two such rows up).
*/
export function CopyIcon({ text, label, title = label, size = 16, className, small, disabled, onCopied }: { text: string | (() => string | Promise<string>); label: string; title?: string; size?: number; className?: string; small?: boolean; disabled?: boolean; onCopied?: () => void }) {
  const [on, mark] = useCopied();
  const here = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={here} type="button" className={cx("lc-ib lc-copy l-focus", className)} data-size={small ? "sm" : undefined} data-copied={on || undefined} aria-label={label} title={title} disabled={disabled} onClick={() => void copyText(text).then((ok) => ok && here.current && (mark(), onCopied?.()))}>
        <I.copy size={size} />
        <I.check size={size} />
      </button>
      <span className="l-sr-only" role="status">
        {on ? "Copied" : ""}
      </span>
    </>
  );
}

/* ---------- Unfold ---------- */

/**
  Something that opens in place under what was pressed: it unrolls on the app's fold (.lc-fold, 240ms both ways), and is in the page
  only while it is open or folding. Folding, it is drawn as it was (Held: what it shows may be gone by then) and takes no press or key.
  Pressed again halfway it turns round from where it is. There as the page opens, it is simply there. A caller whose own root has
  data-open and wants the .lc-fold itself does the same with usePresence(open, MOTION.fold). A field in it that takes the focus as it
  opens must do so with preventScroll, or the browser scrolls to it mid-fold.
*/
export function Unfold({ open, className, still: there = open, onGone, children }: { open: boolean; className?: string; /** Simply there on its first draw, not unrolled (what is open from the start is, unless said). */ still?: boolean; /** Once it has folded away. */ onGone?: () => void; children: ReactNode }) {
  const life = usePresence(open, MOTION.fold);
  // Still until it has been shut once: what is open on the first draw was not opened by anybody.
  const still = useRef(there);
  if (!open) still.current = false;
  const box = useRef<HTMLDivElement>(null);
  // Unrolled, it is simply there from then on: a chat hidden behind an add-on's tab and shown again starts its styles anew, and
  // every fold you had opened unrolled again.
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      still.current = true;
      box.current?.setAttribute("data-still", "true");
    }, MOTION.fold + EXIT_SLACK);
    return () => window.clearTimeout(t);
  }, [open]);
  useEffect(() => {
    if (!life.mounted) onGone?.();
  }, [life.mounted]);
  if (!life.mounted) return null;
  return (
    <div ref={box} className={cx("lc-unfold", className)} data-open={open || undefined} data-still={still.current || undefined}>
      <div className="lc-fold">
        <div inert={life.closing || undefined} aria-hidden={life.closing || undefined}>
          <Held hold={life.closing}>{life.closing ? null : children}</Held>
        </div>
      </div>
    </div>
  );
}

/**
  Rows that come and go one at a time under your hand (a rule removed, a model added): one that goes folds away where it stood and
  one that comes unrolls, so the rows under it slide rather than jump. Give it the rows with their keys. A change of `view` (what is
  searched for, another list), or more than `most` rows at once, is a new list, not a change to this one, and is simply there. Each
  row stands in a wrapper of its own (`className`), which is what the list's own rules see.
*/
export function UnfoldRows({ className, view, most = 3, children }: { className?: string; view?: unknown; most?: number; children: ReactNode }) {
  const [, redraw] = useState(0);
  const kids = Children.toArray(children).filter(isValidElement) as ReactElement[];
  const was = useRef<{ view: unknown; rows: { key: string; here: boolean; still: boolean }[] } | null>(null);
  const keys = kids.map((k) => String(k.key));
  const before = was.current;
  const rows = rowsAfter(before && before.view === view ? before.rows : null, keys, most);
  was.current = { view, rows };
  return (
    <>
      {rows.map((r) => (
        <Unfold key={r.key} open={r.here} still={r.still} className={className} onGone={() => was.current && ((was.current.rows = was.current.rows.filter((x) => x.key !== r.key || x.here)), redraw((n) => n + 1))}>
          {kids[keys.indexOf(r.key)]}
        </Unfold>
      ))}
    </>
  );
}

/** For a field in something that unrolls (`ref={takeFocus}` in place of autoFocus): the browser would scroll to it while its box is still shut. */
export const takeFocus = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

/**
  A group's name in a menu (13px grey, 28 high, on the rows' own edge), over the rows it names: "Dev servers", "This session". A
  menu with more than one kind of choice names each group with one, a Sep between groups.
  `end` is a live note at its right end ("1 running", "1 open"), in the same grey; `tip` says where the rows come from, for who asks.
*/
export const PanelHead = ({ children, end, tip }: { children: ReactNode; end?: ReactNode; tip?: string }) => (
  <div className="lc-pop-head" title={tip}>
    <span>{children}</span>
    {end && <span>{end}</span>}
  </div>
);
/** A line between a menu's groups: 8 in from each side, 6px above and below. */
export const Sep = () => <span className="lc-sep" role="separator" />;
/** A menu's grey foot line, saying how things stand or what a pick will do: "Servers come from .claude/launch.json", "The next scan won't raise it again". */
export const MenuFoot = ({ children }: { children: ReactNode }) => <div className="lc-pop-foot">{children}</div>;
/**
  The field at the top of a long menu that finds in it: a row like the rest, its glass in the icons' column. The keyboard starts in it. ↓ and ↑
  leave it for the menu's rows (its own ← → Home End stay with its caret, menu-keys.ts), Enter takes the first one found (`onEnter`), and a
  letter typed on a row goes on in the field.
*/
export function MenuFind({ label, value, onChange, onEnter }: { label: string; value: string; onChange: (value: string) => void; onEnter?: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const panel = field.current?.closest<HTMLElement>(".lc-pop-panel");
    const typed = (e: KeyboardEvent) => {
      if (e.key.length !== 1 || !/\S/.test(e.key) || e.metaKey || e.ctrlKey || e.altKey || inText(e.target as HTMLElement)) return;
      field.current?.focus({ preventScroll: true });
    };
    panel?.addEventListener("keydown", typed);
    return () => panel?.removeEventListener("keydown", typed);
  }, []);
  return (
    <label className="lc-pop-find">
      <I.search size={16} />
      <input
        ref={field}
        type="text"
        value={value}
        placeholder={label}
        aria-label={label}
        spellCheck={false}
        autoComplete="off"
        data-autofocus
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && onEnter) return void (e.preventDefault(), onEnter());
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          const rows = [...(e.currentTarget.closest(".lc-pop-panel")?.querySelectorAll<HTMLElement>("[role^='menuitem']:not(:disabled)") ?? [])];
          rows[e.key === "ArrowDown" ? 0 : rows.length - 1]?.focus();
          e.preventDefault();
        }}
      />
    </label>
  );
}
/** The rows of a list that can be long (your projects, a project's branches): about seven show and it scrolls in itself, so the rows after it keep their place. */
export const MenuScroll = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="lc-pop-list" role="group" aria-label={label}>
    {children}
  </div>
);
/** Words in a list's place while there is nothing to list: still reading, nothing found. */
export const MenuNone = ({ children, busy }: { children: ReactNode; busy?: boolean }) => <p className={busy ? "lc-pop-none l-shimmer" : "lc-pop-none"}>{children}</p>;

/* ---------- A pop-up that says something: a card in the menu's own shape ---------- */

/** Its title, 14 semibold in a row's height, a short grey fact at its end ("62%", "last turn"). */
export const PopTitle = ({ children, end, tip }: { children: ReactNode; end?: ReactNode; tip?: string }) => (
  <div className="lc-pop-title" title={tip} onPointerEnter={saidWhole}>
    <b>{children}</b>
    {end !== undefined && end !== null && end !== false && <span>{end}</span>}
  </div>
);
/** The grey words under it, as many lines as they need. */
export const PopSay = ({ children }: { children: ReactNode }) => <p className="lc-pop-say">{children}</p>;
/** One fact: its name (with a quieter note beside it) and its value at the end, 28 high. `mark` stands before the name (a key's colour). */
export const PopFact = ({ name, note, value, mark, title }: { name: ReactNode; note?: ReactNode; value: ReactNode; mark?: ReactNode; title?: string }) => (
  <div className="lc-pop-fact" title={title}>
    {mark}
    <span>
      {name}
      {note && <small>{note}</small>}
    </span>
    <b>{value}</b>
  </div>
);
/** A fact drawn as a row, with its icon ("week-view", "5 files"): nothing to press, so it isn't lit or read as a menu's item. */
export const StillRow = ({ title, icon, end, tip }: { title: ReactNode; icon?: ReactNode; end?: ReactNode; tip?: string }) => (
  <div className="lc-row" data-still title={tip} onPointerEnter={saidWhole}>
    {icon && <span className="lc-row-tick">{icon}</span>}
    <span className="lc-row-t">
      <b>{title}</b>
    </span>
    {end !== undefined && end !== null && end !== false && <RowEnd end={end} />}
  </div>
);
/** The buttons at its foot, at the right. */
export const PopActs = ({ children }: { children: ReactNode }) => <div className="lc-pop-acts">{children}</div>;

/** An agent's disc: a planner's from before pairs is filled (when the caller says so), the rest are outlined. */
export function Disc({ agent, size = 22, lead }: { agent: Pick<AgentProfile, "glyph" | "role" | "name">; size?: number; lead?: boolean }) {
  const filled = Boolean(lead);
  return (
    <span className="lc-disc" data-filled={filled || undefined} style={{ width: size, height: size }} aria-hidden>
      <Glyph glyph={agent.glyph} size={Math.round(size * 0.28) * 2} />
    </span>
  );
}

/** A model's mark and name, quiet. */
export const ModelTag = ({ kind, label, size = 12 }: { kind: MarkKind; label: string; size?: number }) => (
  <span className="lc-model">
    <ModelMark kind={kind} size={size} />
    <ModelName>{label}</ModelName>
  </span>
);
/** A model's name after its mark. Where it has no room it ends in an ellipsis and is whole in its tooltip: loose words in a line of parts (.lc-model) are cut in the middle of a letter. */
export const ModelName = ({ children }: { children: string }) => (
  <span
    className="lc-model-n"
    onPointerEnter={({ currentTarget: el }) => {
      if (el.scrollWidth > el.clientWidth) el.title = el.textContent;
      else el.removeAttribute("title");
    }}
  >
    {children}
  </span>
);

/**
  Show the sidebar was a button every page drew at its top row's start while the list was hidden. The window's own four buttons
  stand there now for every page alike (Sidebar.tsx .lc-wb), and app.css makes a top row start after them, so there is nothing
  left for a page to draw. The pages still ask for it until each is next worked on; App tells them the list shows, so none does.
*/
export function ShowSidebar(_: { onShow: () => void }) {
  return null;
}

/**
  "Look again": asks again for what a list or a page shows (your tools, add-ons, limits, releases,
  what agents remember), one control everywhere: a quiet small button with its refresh mark and the
  words, "Looking" while it asks. Busy is the words, not a state mark: nothing runs that you'd watch.
  In a page's top row it is the row's 28 (`size` "md"), beside the page's other actions.
*/
export function LookAgain({ looking = false, onLook, title, size = "sm" }: { looking?: boolean; onLook: () => void; title?: string; size?: "sm" | "md" }) {
  return (
    <button type="button" className="lc-btn" data-kind="ghost" data-size={size === "sm" ? "sm" : undefined} disabled={looking} title={title} onClick={onLook}>
      <I.refresh size={14} />
      {looking ? "Looking" : "Look again"}
    </button>
  );
}

/** A tag's tones (app.css .lc-badge): neutral for a plain fact or a count, new once per feature, ok, warn, danger, muted for Default and the like. */
export type TagTone = "neutral" | "new" | "ok" | "warn" | "danger" | "muted";
/**
  The one tag (board 1; board 3 topic 5; board 5 topic 4): a short word that tells something (Beta, New, In use, Default,
  a trail's "Read 2", "3 steps · 1 file"), 18 high, 11 at 500, the tag corner, a fill and no ring. A tag tells and a
  button does, so it is never pressable. `mark` puts the state mark before the word where the word says how a thing that
  runs stands (a session, a check, a pull request), so no tag has a dot of its own. `title` is its tooltip.
*/
export function Tag({ tone = "neutral", children, mark, title, className }: { tone?: TagTone; children: ReactNode; mark?: MarkState; title?: string; className?: string }) {
  return (
    <span className={className ? `lc-badge ${className}` : "lc-badge"} data-tone={tone} title={title}>
      {mark && <StateMark state={mark} size={12} />}
      {children}
    </span>
  );
}
/** The tag under its old name: "accent" is the new tone's. */
export function Badge({ tone = "neutral", children, mark }: { tone?: TagTone | "accent"; children: ReactNode; mark?: MarkState }) {
  return (
    <Tag tone={tone === "accent" ? "new" : tone} mark={mark}>
      {children}
    </Tag>
  );
}

/**
  The composer's one round button: while a turn runs
  and there's nothing to send it is Stop, a neutral ink square; the moment you write, it is Send in
  the action colour. Both marks are always drawn and only the one in use shows, so one turns into the
  other in place (app.css, .lc-send[data-stop]). `stop` unset is a plain Send. `stop.from`, when the running turn began
  (stop-clock.ts turnStartOf), makes Stop a pill with the red square and how long the turn has run, "0:08" (lit sheets,
  2026-12-12); without it Stop is the square alone. The clock ticks on one timer while it shows. Its name stays "Stop", so
  a focused Stop is never renamed each second; the time is its description, read on demand, in whole minutes, so even that
  changes at most once a minute.
*/
export function SendButton({ ready, stop, label, title, disabled, submit, className, size = 16, onSend }: { ready: boolean; size?: number; stop?: { onStop: () => void; title?: string; from?: number }; label: string; title?: string; disabled?: boolean; submit?: boolean; className?: string; onSend?: () => void }) {
  const stopping = Boolean(stop) && !ready;
  const from = stopping ? stop?.from : undefined;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (from === undefined) return;
    setNow(Date.now());
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [from]);
  const ran = from === undefined ? undefined : runFor(from, now);
  const face = ran === undefined ? undefined : clockWords(ran);
  const said = ran === undefined ? undefined : ran < 60 ? "Running for under a minute" : `Running for ${clockSaid(ran - (ran % 60))}`;
  // When it last became Stop, so the second click of a double-click on Send doesn't stop the turn it just sent to (stop-guard.ts).
  const since = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    since.current = stopping ? performance.now() : undefined;
  }, [stopping]);
  return (
    <button
      type={submit && !stopping ? "submit" : "button"}
      className={cx("lc-send l-focus", className)}
      aria-label={stopping ? "Stop" : label}
      aria-description={said}
      title={stopping ? (stop?.title ?? "Stop") : title}
      data-ready={(ready && !disabled) || undefined}
      data-stop={stopping || undefined}
      data-clock={face !== undefined || undefined}
      // Nothing to send yet: a press does nothing, and a screen reader hears so, while the button still takes the focus and its tip.
      aria-disabled={(!stopping && !(ready && !disabled)) || undefined}
      disabled={!stopping && disabled}
      onClick={(e) => {
        if (stopping) {
          e.preventDefault();
          if (stopIgnored(since.current, performance.now(), e.detail)) return;
          stop!.onStop();
        } else if (onSend) onSend();
      }}
    >
      <I.send size={size} className="lc-send-up" />
      <I.stop size={Math.round((size * 11) / 16)} className="lc-send-sq" />
      {/* As wide as its digits, so the button holds still as they change (tabular figures, one width a character). */}
      {face !== undefined && (
        <span className="lc-send-t l-num" aria-hidden style={{ minWidth: `${face.length}ch` }}>
          {face}
        </span>
      )}
    </button>
  );
}

/**
  An explanation kept out of the way: it shows on glass under what it explains once the pointer
  rests there (or keyboard focus reaches it), drawn over the page so a scrolling column or a
  popover's edge never cuts it, and flipped above when there's no room under. It never takes the
  pointer, so moving on closes it.
*/
export function HoverNote({ note, children, className }: { note: ReactNode; children: ReactNode; className?: string }) {
  const at = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const stage = useRef<CardStage>("hidden");
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  // Fading out (data-closing); reached again it returns from where the fade had got to.
  const [fading, setFading] = useState(false);
  // Taking over from another note, it is there at once: the two trade places in one frame rather than one going and one coming.
  const [swap, setSwap] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const me = useRef({ drop: () => {} });
  const place = () => {
    const r = at.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - POP_W - 8));
    setPos(window.innerHeight - r.bottom > 140 ? { left, top: r.bottom + 6 } : { left, bottom: window.innerHeight - r.top + 6 });
  };
  /** Where motion.ts cardAfter says it goes next, with its timer. */
  const to = (n: { to: CardStage; wait?: number; swap?: boolean }) => {
    window.clearTimeout(timer.current);
    stage.current = n.to;
    if (n.to === "shown") {
      place();
      setFading(false);
      // One note at a time: another still up gives way at once, so moving along goes from one to the next with no wait and no blink.
      const over = notesUp !== null && notesUp !== me.current;
      if (over) notesUp!.drop();
      setSwap(over);
      notesUp = me.current;
    }
    if (n.to === "fading") setFading(true);
    if (n.to === "hidden") {
      setPos(null);
      setFading(false);
      if (notesUp === me.current) notesUp = null;
    }
    if (n.wait !== undefined) timer.current = window.setTimeout(() => to(cardAfter(stage.current, "timer")), n.wait);
  };
  // Hidden first, so no picture of it is left fading beside the one that takes over.
  me.current.drop = () => (box.current?.style.setProperty("visibility", "hidden"), to({ to: "hidden" }));
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (notesUp === me.current) notesUp = null;
    },
    [],
  );
  // At once from the keyboard, or while another note is up; else after the rest's wait.
  const show = (now = false) => to(now || (notesUp && notesUp !== me.current) ? { to: "shown" } : cardAfter(stage.current, "enter"));
  const leave = () => to(cardAfter(stage.current, "leave"));
  // A press or Escape doesn't wait: it fades now.
  const fade = () => (stage.current === "hidden" || stage.current === "waiting" ? to({ to: "hidden" }) : to(cardAfter("lingering", "timer")));
  return (
    <span
      ref={at}
      className={cx("lc-hnote-at", className)}
      onPointerEnter={(e) => e.pointerType === "mouse" && show()}
      onPointerLeave={leave}
      onPointerDown={fade}
      onFocus={(e) => (e.target as HTMLElement).matches(":focus-visible") && show(true)}
      onBlur={leave}
      onKeyDown={(e) => e.key === "Escape" && pos && !fading && (e.stopPropagation(), fade())}
    >
      {children}
      {pos && createPortal(<span ref={box} role="tooltip" className="lc-hnote" data-closing={fading || undefined} data-swap={swap || undefined} aria-hidden={fading || undefined} style={{ ...pos, width: POP_W }}><Parting of={box} ms={MOTION.cardFade} />{note}</span>, document.body)}
    </span>
  );
}
/** The hover note up now (shown, lingering or fading), so the next one reached takes over from it at once. */
let notesUp: { drop: () => void } | null = null;

/** +19 −7, in mono; a long count in groups of three, as it is read. */
export const Lines = ({ added, removed }: { added: number; removed: number }) => (
  <span className="lc-lines">
    {added > 0 && <span data-add>+{added.toLocaleString(locale("en-US"))}</span>}
    {removed > 0 && <span data-del>−{removed.toLocaleString(locale("en-US"))}</span>}
  </span>
);

/** "2h 14m", "3d 4h", "12m": how long until `ms` from now. */
export const until = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 60_000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
};

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="lc-kbd">{children}</kbd>;

/** What a card shows in place of a secret's value (the engine's launch.ts, HIDDEN). */
const HIDDEN_VALUE = "(set, not shown)";
/** A variable as a card shows it, KEY=value: a value kept back reads quieter, its name kept, so it isn't taken for the value. */
export const EnvLine = ({ k, v }: { k: string; v: string }) => (
  <>
    {k}={v === HIDDEN_VALUE ? <span className="lc-env-hidden">{v}</span> : v}
  </>
);

/**
  A figure that rolls to its new value, digit by digit (Liner's rolling number), written the way
  the rest of Liner Code writes it: 152k, 1.2M, $0.31, 77%.
*/
export function Num({ value, as = "count" }: { value: number; as?: "count" | "compact" | "money" | "percent" }) {
  const loc = locale("en-US");
  if (as === "money") return <RollingNumber value={value} locale={loc} format={{ style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: value >= 100 ? 0 : 2, maximumFractionDigits: value >= 100 ? 0 : 2 }} />;
  if (as === "percent") return <RollingNumber value={value} locale={loc} format={{ style: "percent", maximumFractionDigits: 0 }} />;
  if (as === "compact" && value >= 1e3) {
    const big = value >= 1e6;
    const n = big ? value / 1e6 : value / 1e3;
    return (
      <span className="lc-num">
        <RollingNumber value={n} locale={loc} format={{ maximumFractionDigits: big || n < 10 ? 1 : 0 }} />
        {short("", big ? "M" : "k")}
      </span>
    );
  }
  return <RollingNumber value={value} locale={loc} />;
}

/**
  Liner's Switch with a name for screen readers, when its words sit beside it (a settings row's
  title) rather than in its own label. The wrapper takes no room, so the row lays out as before.
*/
export function NamedSwitch({ name, rove, ...props }: SwitchProps & { name: string; rove?: boolean }) {
  const wrap = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const sw = wrap.current?.querySelector('[role="switch"]');
    sw?.setAttribute("aria-label", name);
    // In a list the arrows walk (rove, data-rove), as the Effort part's extras are, the switch is one of its stops.
    if (rove) sw?.setAttribute("data-rove", "");
    else sw?.removeAttribute("data-rove");
  }, [name, rove]);
  return (
    <span ref={wrap} style={{ display: "contents" }}>
      <Switch {...props} />
    </span>
  );
}
