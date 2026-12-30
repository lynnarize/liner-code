/*
  "On this session": the one list of what a session has, at the page's right while the panel is shut (2026-12-26; the session details card
  that said most of it a second time is gone). Files; Changes with how many files, what its agents have ready under it; its pull request once it
  has one, by number and title; Terminal; Browser with the port of what the session runs; Design; a gap; the Reviewer with its last word,
  and what the session no longer asks about while there is something; a gap; its team (TeamList.tsx). A press opens the thing in the panel,
  the Terminal under the chat.

  The tabs the panel was shut with stand over all that as "Open tabs" (the owner, 2026-12-28), each with all its row says and not named a second
  time under it; a press goes back to the tab as it was left. With none left there is no such part.

  While a team works, or two agents and more that a model sent (team-list.ts takesList), its agents are what you look for, so all over
  them steps aside and the title alone stays, with how many files are changed: it opens those rows as a card over the list, so nothing under it moves (session-list.ts asideIn, rowsCard). What must not be
  missed keeps its row: a change the Reviewer blocked, and what the agents have ready or ask.

  » folds it to a small rail of icons, a number under one that has one, and « opens it again; which one stands is session-list.ts's to
  say. » shows while the list is pointed at or has the keyboard. In a page with no room for the wide list, « lays it over the page (`over`) until you press elsewhere. The chat stands in the
  middle of what either leaves (session-page.css). Long, it scrolls in itself, and it ends over the terminal.
*/
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { isSwarm, type LocalServer, type Thread } from "@contracts";
import { useTeam } from "./Crew";
import { rpc } from "./engine";
import { I } from "./icons";
import { AllowedRows, useAllowed } from "./Allowed";
import { MOTION } from "./motion";
import { useThere } from "./mirror";
import { asideIn, listNames, listRows, openMenus, rowsCard } from "./session-list.ts";
import type { Tab } from "./Surfaces";
import { prShort } from "./surface-row";
import { keys } from "./Switcher";
import { useTabFace } from "./tab-face";
import { takesList, type Team } from "./team-list.ts";
import { ReadyRow, TeamRail, TeamRows } from "./TeamList";
import { MenuNone, Pop, Unfold, usePresence } from "./ui";

/** The Reviewer as its row says it (Session.tsx useReviewer), and what its row opens. `short`: there where the word is the model that will read, its name for a row too narrow for the whole of it. */
export type ReviewerSay = { on: boolean; state?: string; word: string; short?: string; tip: string; menu: (close: () => void) => ReactNode };
/** The row and all it says, for a screen reader: a model's name as it is written, any other word as a part of the sentence. */
export const reviewerSaid = (r: ReviewerSay) => `Reviewer: ${r.short === undefined ? r.word.toLowerCase() : r.word}. ${r.tip}. Change it`;
type ListProps = {
  thread: Thread;
  changes: number;
  /** None for a session on another computer: this Mac's Reviewer doesn't read there. */
  reviewer?: ReviewerSay;
  onOpen: (t: Tab) => void;
  /** The tabs the panel was shut with (dock.ts). */
  tabs: readonly Tab[];
  /** Whether the terminal is up: one that has just started something may have a port to show. */
  below: boolean;
  /** It takes its place while you watch, so it fades in; there as the session opens, it is simply there. */
  came?: boolean;
  /** On its way out, and takes no press. */
  closing?: boolean;
};

/** One row of the list, or one icon of the rail. */
type Part = { id: Tab; label: string; icon: (p: { size?: number }) => ReactNode; end?: string; tone?: string; said: string; /** The whole of a label that may be cut. */ whole?: string };

/** The port of the page this session runs: asked as the list comes, as a turn starts or ends, as the terminal comes or goes, and as you reach for it. */
function usePort(thread: Thread, below: boolean) {
  const [port, setPort] = useState<number>();
  const asked = useRef(0);
  const look = () => {
    asked.current = performance.now();
    // Only what this session started, and only what a browser can show: another session's server, or a database, is not its page.
    void rpc("ports.list", { threadId: thread.id }).then((l: LocalServer[]) => setPort(l.find((x) => x.owner === "session" && x.web)?.port), () => {});
  };
  useEffect(look, [thread.id, thread.turns, thread.status === "running", below]);
  return { port, reach: () => void (performance.now() - asked.current > 3000 && look()) };
}

/** What a row says now, for any surface or open tab, the same in the wide list and the rail. */
function usePart(thread: Thread, changes: number, port: number | undefined): (id: Tab) => Part {
  const { nameOf, iconOf } = useTabFace(thread);
  return (id) => {
    const label = nameOf(id);
    const icon = iconOf(id);
    if (id === "pr" && thread.pr) {
      const pr = prShort(thread.pr);
      const { number, title } = thread.pr;
      // Its title is known once the pull request has been read; until then the row says what it is.
      const whole = title ? `#${number} ${title}` : undefined;
      return { id, label: whole ?? label, whole, icon, end: pr.word, tone: pr.tone, said: `Pull request #${number}${title ? `, ${title}` : ""}, ${pr.word}` };
    }
    const end = id === "changes" && changes > 0 ? String(changes) : id === "browser" && port ? `:${port}` : undefined;
    return { id, label, icon, end, said: id === "changes" && changes > 0 ? `${label}, ${changes} ${changes === 1 ? "file" : "files"}` : end ? `${label}, localhost${end}` : label };
  };
}
const withKey = (id: Tab, words: string) => (keys(`surface.${id}`) ? `${words} (${keys(`surface.${id}`)})` : words);

/** The Reviewer's word at its row's end. A model's name too long for the row is its short one, never a name cut in the middle. */
export function ReviewerWord({ reviewer }: { reviewer: ReviewerSay }) {
  const at = useRef<HTMLElement>(null);
  const [tight, setTight] = useState(false);
  useLayoutEffect(() => void (at.current && at.current.scrollWidth > at.current.clientWidth && setTight(true)), []);
  return (
    <em ref={at} className="lc-rvw-word" title={reviewer.tip} data-state={reviewer.state} data-name={reviewer.short === undefined ? undefined : ""}>
      {(tight && reviewer.short) || reviewer.word}
    </em>
  );
}

/** The menus the list's rows have open, by row, and where the keyboard goes when a row goes with it (useAside). */
type Menus = { turn: (row: symbol, open: boolean) => void; left: () => void };
type MenuPop = Pick<Parameters<typeof Pop>[0], "label" | "trigger" | "children"> & { menus: Menus; tip: string };
/** A row whose menu opens beside it. One that goes takes its menu with it and nobody else hears of that, so it says itself that the menu is shut. */
function OneMenu({ menus, tip, onTurn, ...pop }: MenuPop & { onTurn: (open: boolean) => void }) {
  const at = useRef<HTMLDivElement>(null);
  const [row] = useState(() => Symbol());
  useLayoutEffect(
    () => () => {
      menus.turn(row, false);
      if (at.current?.contains(document.activeElement)) menus.left();
    },
    [],
  );
  return (
    <div ref={at} className="lc-on-one">
      <Pop {...pop} menu side="left" className="lc-on-p" triggerClass="lc-on-r" triggerAttrs={{ title: tip }} onOpenChange={(open) => (onTurn(open), menus.turn(row, open))} />
    </div>
  );
}
/** The same, there while it has something to say (`there`) and for as long as its own menu is open: what you press in a menu never takes it from under your hand. */
function MenuRow({ there = true, ...pop }: MenuPop & { there?: boolean }) {
  const [open, setOpen] = useState(false);
  return there || open ? <OneMenu {...pop} onTurn={setOpen} /> : null;
}

/** The Reviewer's row, whose menu opens beside it. */
const ReviewerRow = ({ reviewer, menus, there }: { reviewer: ReviewerSay; menus: Menus; there?: boolean }) => (
  <MenuRow
    there={there}
    menus={menus}
    label={reviewerSaid(reviewer)}
    tip={reviewer.tip}
    trigger={
      <>
        <I.reviewer size={18} />
        <span className="lc-on-n">Reviewer</span>
        <ReviewerWord key={reviewer.word} reviewer={reviewer} />
      </>
    }
  >
    {reviewer.menu}
  </MenuRow>
);

/** Rows that open something in the panel, or the Terminal under the chat. */
function PartRows({ thread, parts, onOpen }: { thread: Thread; parts: Part[]; onOpen: (t: Tab) => void }) {
  return parts.map((p) => (
    <div key={p.id} className="lc-on-one">
      <button type="button" className="lc-on-r l-focus" aria-label={p.said} title={p.whole} onClick={() => onOpen(p.id)}>
        <p.icon size={18} />
        <span className="lc-on-n">{p.label}</span>
        {keys(`surface.${p.id}`) && (
          <kbd className="lc-on-k" aria-hidden>
            {keys(`surface.${p.id}`)}
          </kbd>
        )}
        {p.end && (
          <em className="l-num" data-tone={p.tone}>
            {p.end}
          </em>
        )}
      </button>
      {p.id === "changes" && <ReadyRow thread={thread} />}
    </div>
  ));
}

/** The tabs the panel was shut with, under their own heading, with the gap to what comes after. */
const OpenTabs = ({ thread, parts, onOpen }: { thread: Thread; parts: Part[]; onOpen: (t: Tab) => void }) => (
  <div role="group" aria-label="Open tabs">
    <div className="lc-on-h" aria-hidden>
      Open tabs
    </div>
    <PartRows thread={thread} parts={parts} onOpen={onOpen} />
    <span className="lc-on-gap" aria-hidden />
  </div>
);

/** The rows from Files to what is allowed here, in the list or in the card over it. */
function Rows({ thread, parts, reviewer, onOpen, menus }: { thread: Thread; parts: Part[]; reviewer?: ReviewerSay; onOpen: (t: Tab) => void; menus: Menus }) {
  const allowed = useAllowed(thread);
  const n = allowed.yeses.length;
  return (
    <>
      <PartRows thread={thread} parts={parts} onOpen={onOpen} />
      <span className="lc-on-gap" aria-hidden />
      {reviewer && <ReviewerRow reviewer={reviewer} menus={menus} />}
      <MenuRow
        there={n > 0}
        menus={menus}
        label={`Allowed here: ${n}. What this session no longer asks you about`}
        tip="What this session no longer asks you about"
        trigger={
          <>
            <I.hand size={18} />
            <span className="lc-on-n">Allowed here</span>
            {n > 0 && <em className="l-num">{n}</em>}
          </>
        }
      >
        {() => (n > 0 ? <AllowedRows {...allowed} /> : <MenuNone>Every ask comes to you again</MenuNone>)}
      </MenuRow>
    </>
  );
}

/** What stands in the layer above the window: a menu of the list's is there, and is the list's own. */
const LAYER = ".lc-layer";
/** What a click came from: Enter and Space make one that names no pointer. A pen can point without pressing, as a mouse does. */
const pressedBy = (e: MouseEvent) => {
  const by = (e as PointerEvent).pointerType;
  return by === "mouse" || by === "pen" ? "mouse" : by === "touch" ? "finger" : "key";
};
/** How often it is looked at whether you are still where you were last heard to be, while something waits for you to leave. */
const LOOK_AGAIN_MS = 400;
/** How far a mouse goes before it is being used and not only nudged. */
const MOVED_PX = 40;
/**
  Whether the rows are aside for the team, and the card the title opens then. Where you are is heard on the page itself: a menu that goes
  from under the pointer says nothing to what it was opened from. What goes while it has the keyboard may say nothing at all, so for as
  long as being in the list holds something up, where you are is also read off the page (`look`).
*/
function useAside(thread: Thread, team: Team | null, nav: RefObject<HTMLElement | null>) {
  const title = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [menu, setMenu] = useState(false);
  const [near, setNear] = useState(false);
  const [card] = useState(() => rowsCard({ show: setShown, set: (run, ms) => window.setTimeout(run, ms), clear: (t) => window.clearTimeout(t as number) }));
  /** The keyboard put back on the title as the card shuts, which is no way of asking for it again. */
  const back = useRef(false);
  const mine = (t: EventTarget | null) => t instanceof Node && Boolean(title.current?.contains(t) || panel.current?.contains(t));
  const above = (t: EventTarget | null) => t instanceof Element && Boolean(t.closest(LAYER));
  /** Whether the pointer, and whether the keyboard, is in the list, as last heard. */
  const here = useRef({ over: false, keyed: false });
  const say = () => setNear(here.current.over || here.current.keyed);
  const toHead = (el: HTMLElement | null) => {
    back.current = true;
    (el ?? nav.current?.querySelector<HTMLElement>(".lc-on-fd"))?.focus({ preventScroll: true });
    back.current = false;
  };
  const toTitle = () => toHead(title.current);
  const [menus] = useState((): Menus => ({ turn: openMenus((any) => (setMenu(any), card.menu(any))), left: toTitle }));
  const look = () => {
    const pointed = (el: HTMLElement | null) => Boolean(el?.matches(":hover"));
    if (!pointed(nav.current)) here.current.over = false;
    if (!pointed(title.current) && !pointed(panel.current)) card.point(false);
    // A window left behind keeps what it had: the keyboard is where it was as it comes back.
    if (document.hasFocus()) {
      const at = document.activeElement;
      const key = Boolean(at?.matches(":focus-visible"));
      if (!key || !nav.current?.contains(at)) here.current.keyed = false;
      if (!key || !mine(at)) card.reach(false);
    }
    say();
  };
  useEffect(() => {
    const onOver = (e: PointerEvent) => {
      here.current.over = Boolean(nav.current?.contains(e.target as Node));
      // A finger has no way of pointing without pressing. From one part of the title to another is no coming to it, or a card just shut there opened again.
      if (e.pointerType !== "touch" && !(mine(e.target) && mine(e.relatedTarget))) card.point(mine(e.target));
      say();
    };
    const onOut = () => ((here.current.over = false), card.point(false), say());
    const onFocus = (e: FocusEvent) => {
      const t = e.target as Element;
      const key = t.matches(":focus-visible");
      // Put there by the list itself, it says nothing new of where you are.
      if (back.current) return;
      here.current.keyed = key && Boolean(nav.current?.contains(t));
      card.reach(key && mine(t), t === title.current);
      say();
    };
    // To nowhere, as a press on the page's own ground does.
    const onBlur = (e: FocusEvent) => void (!e.relatedTarget && document.hasFocus() && ((here.current.keyed = false), card.reach(false), say()));
    document.addEventListener("pointerover", onOver, { passive: true });
    document.documentElement.addEventListener("pointerleave", onOut);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    return () => {
      document.removeEventListener("pointerover", onOver);
      document.documentElement.removeEventListener("pointerleave", onOut);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onBlur);
      card.shut();
    };
  }, []);
  // Escape is a menu's of the card first, and the card's before the list's where that lies over the page (Session.tsx).
  useEffect(() => {
    if (!shown) return;
    const onDown = (e: PointerEvent) => void (!mine(e.target) && !above(e.target) && card.shut());
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.defaultPrevented || document.querySelector(`${LAYER}.lc-pop-panel:not([data-closing])`)) return;
      e.preventDefault();
      e.stopPropagation();
      if (panel.current?.contains(document.activeElement)) toTitle();
      card.shut();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => (window.removeEventListener("pointerdown", onDown, true), window.removeEventListener("keydown", onKey, true));
  }, [shown]);

  const works = Boolean(team && takesList(team));
  // A team is read a moment after its session opens. Until then the session's own count says whether one works, so the rows don't come only to go.
  const [aside, setAside] = useState(() => works || (!team && (thread.agentsAtWork ?? 0) > (isSwarm(thread) ? 0 : 1)));
  const [born] = useState(() => performance.now());
  const wait = asideIn({ works, aside, held: near || shown || menu, fresh: performance.now() - born < 1000 });
  useEffect(() => {
    if (wait === undefined) return;
    const t = window.setTimeout(() => {
      // The title goes as the rows come back, and the keyboard it may have goes on beside it.
      if (!works && title.current && title.current === document.activeElement) toHead(null);
      setAside(works);
    }, wait);
    return () => window.clearTimeout(t);
  }, [wait, works]);
  const waits = shown || (near && works !== aside);
  useEffect(() => {
    if (!waits) return;
    // Escape leaves the keyboard on a row though it was the mouse that went there. Once that is moved about elsewhere you have left; a nudge of it is nothing.
    let from: PointerEvent | undefined;
    const onKey = () => void (from = undefined);
    const onMove = (e: PointerEvent) => {
      from ??= e;
      if (e.pointerType === "touch" || Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) < MOVED_PX || nav.current?.contains(e.target as Node) || above(e.target)) return;
      here.current.keyed = false;
      card.reach(false);
      say();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointermove", onMove, { passive: true });
    const t = window.setInterval(look, LOOK_AGAIN_MS);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointermove", onMove);
      window.clearInterval(t);
    };
  }, [waits]);
  return { aside, title, panel, shown, card, menus };
}

export function OnSession({ thread, changes, reviewer, onOpen, tabs, below, onSmall, over, came, closing }: ListProps & { /** Folds it to the rail, or puts it away where it lies over the page. */ onSmall: () => void; over?: boolean }) {
  const { port, reach } = usePort(thread, below);
  const team = useTeam(thread);
  const there = useThere(thread);
  const nav = useRef<HTMLElement>(null);
  const { aside, title, panel, shown, card, menus } = useAside(thread, team, nav);
  const life = usePresence(shown, MOTION.menuOut);
  const id = useId();
  const partOf = usePart(thread, changes, port);
  // A row pressed opens its tab as the list goes: on its way out the list stays as it was pressed, and the row doesn't jump up under the pointer.
  const left = useRef(tabs);
  if (!closing) left.current = tabs;
  const listed = listRows(left.current, Boolean(thread.pr), there?.surfaces);
  const [open, parts] = [listed.open.map(partOf), listed.rows.map(partOf)];
  // It ends where the list may, over the terminal and the message box, and scrolls in itself.
  useLayoutEffect(() => {
    const el = panel.current;
    const room = nav.current?.offsetParent;
    if (life.mounted && el && room) el.style.maxHeight = `${Math.max(120, room.getBoundingClientRect().bottom - el.getBoundingClientRect().top - 6)}px`;
  }, [life.mounted]);
  return (
    <nav ref={nav} className="lc-on" aria-label="On this session" data-over={over || undefined} data-aside={aside || undefined} data-came={came || undefined} data-closing={closing || undefined} inert={closing || undefined} onPointerEnter={reach}>
      {/* With the rows aside the open tabs are in the card with them, so the team stands right under the title. */}
      <div className="lc-on-tabs">
        <Unfold open={!aside && open.length > 0}>
          <OpenTabs thread={thread} parts={open} onOpen={onOpen} />
        </Unfold>
      </div>
      <div className="lc-on-h">
        {aside ? (
          <button ref={title} type="button" className="lc-on-t l-focus" aria-expanded={shown} aria-controls={life.mounted ? id : undefined} aria-label={changes > 0 ? `On this session, ${changes} ${changes === 1 ? "file" : "files"} changed` : undefined} onClick={(e) => card.press(pressedBy(e.nativeEvent))}>
            On this session
            <I.chevD size={12} />
            {changes > 0 && (
              <span className="lc-on-q l-num">
                <I.changes size={12} />
                {changes}
              </span>
            )}
          </button>
        ) : (
          <span aria-hidden>On this session</span>
        )}
        {life.mounted && (
          <div ref={panel} id={id} className="lc-on-card" role="group" aria-label="On this session" data-closing={life.closing || undefined} inert={life.closing || undefined} onTransitionEnd={life.onEnd}>
            {open.length > 0 && <OpenTabs thread={thread} parts={open} onOpen={(t) => (card.shut(), onOpen(t))} />}
            <Rows thread={thread} parts={parts} reviewer={reviewer} onOpen={(t) => (card.shut(), onOpen(t))} menus={menus} />
          </div>
        )}
        <button type="button" className="lc-on-fd l-focus" aria-label={over ? "Close the list" : "Make it small"} title={withKey("session", over ? "Close the list" : "Make it small")} onClick={onSmall}>
          <I.small size={14} />
        </button>
      </div>
      <div className="lc-on-in">
        <Unfold open={!aside}>
          <Rows thread={thread} parts={parts} reviewer={reviewer} onOpen={onOpen} menus={menus} />
        </Unfold>
        <Unfold open={aside}>
          <ReadyRow thread={thread} />
          {reviewer && <ReviewerRow reviewer={reviewer} menus={menus} there={reviewer.state === "blocked"} />}
        </Unfold>
        <div className="lc-on-team">
          <TeamRows thread={thread} team={team} works={aside} />
        </div>
      </div>
    </nav>
  );
}

export function OnSessionRail({ thread, changes, reviewer, onOpen, below, onBig, lit, came, closing }: Omit<ListProps, "tabs"> & { onBig: () => void; /** The wide list lies over the page, from here. */ lit?: boolean }) {
  const { port, reach } = usePort(thread, below);
  const partOf = usePart(thread, changes, port);
  const there = useThere(thread);
  return (
    <nav className="lc-on-rail" aria-label="On this session, small" data-tips="left" data-came={came || undefined} data-closing={closing || undefined} inert={closing || undefined} onPointerEnter={reach}>
      <button type="button" className="lc-on-b lc-on-big l-focus" aria-label="Open the list" aria-expanded={Boolean(lit)} data-tip={withKey("session", "Open the list")} onClick={onBig}>
        <I.big size={15} />
      </button>
      {listNames(Boolean(thread.pr), there?.surfaces).map(partOf).map((p) => {
        // Only how many files are changed is a number under its icon: a port and a pull request's state are words for the tip.
        const n = p.id === "changes" ? p.end : undefined;
        return (
          <button key={p.id} type="button" className="lc-on-b l-focus" data-has={n ? "" : undefined} data-tone={p.tone} aria-label={p.said} data-tip={withKey(p.id, p.end && !n ? `${p.label}: ${p.end}` : p.label)} onClick={() => onOpen(p.id)}>
            <p.icon size={18} />
            {n && <span className="lc-on-c l-num">{n}</span>}
          </button>
        );
      })}
      {/* Off, it has nothing to say here; the wide list turns it on. */}
      {reviewer?.on && (
        <Pop label={reviewerSaid(reviewer)} menu side="left" triggerClass="lc-on-b" tip={`Reviewer: ${reviewer.word}`} trigger={<I.reviewer size={18} />}>
          {reviewer.menu}
        </Pop>
      )}
      <TeamRail thread={thread} />
    </nav>
  );
}
