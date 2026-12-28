/*
  What you do with one message of a bot's chat: React, Reply and More, three round buttons that come up beside a message as you
  point at it or the keyboard reaches it, at its right end for the bot's and at its left for yours. They float in the free room
  and move nothing; in a narrow chat they stand over the message's corner. A right-click has the same with the six reactions on
  top. What you picked stands as a small pill on the message's lower corner.
  The chat has one menu for all its messages (MessageActions, round the timeline), and each message its place (Message). Without
  one round it (a group's chat, which has no replies) a message is drawn plain, with Copy beside it as before.
  Where nothing can be written (the bot moved away, or is paused) there are no buttons, and the menu holds Copy alone.
  With the keyboard the messages are one stop of Tab's, and ↑ and ↓ go from one to the next (makeStops).
*/
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { cx } from "@liner/lib/hooks";
import { toast } from "@liner/components/toast/toast";
import { REACTIONS_FIRST, REACTIONS_MORE, reactionName, type ReplyTo } from "@contracts";
import { byKeys } from "../bridge";
import { rpc } from "../engine";
import { I } from "../icons";
import type { Box } from "../menu-place";
import { askSpot } from "../message-spot.ts";
import { ContextMenu, copyText, CopyIcon, Row, saidCopied, Sep, Unfold, usePresence, useSteady } from "../ui";
import { firstWords, firstWordsOf, messageName, stepMessage, stepReaction, stopOf, trayOver, whoSaid, wordsToCopy, type Said } from "./message-words.ts";
import "./message-actions.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** The tray's own fade, and a pill's. */
const FADE = 120;

type Kind = "react" | "more" | "press";
/** The menu that is up: whose, which of the three, the words Copy gives and where it hangs. */
type Open = { it: Said; kind: Kind; words: string; at: { x: number; y: number; under?: Box; row?: Box } };
type Acts = { threadId: string; name: string; /** Whether the chat can be written in. */ writes: boolean; reply: (it: Said) => void; open: (o: Open | null) => void; /** Which message Tab comes to. */ stops: Stops };
const ActsHere = createContext<Acts | null>(null);
const OpenNow = createContext<{ id: string; kind: Kind } | null>(null);
/** The chat's own acts, for a message that draws more than its words (the quote over a reply). */
export const useMessageActs = () => useContext(ActsHere);

/**
  The messages on the page and which of them is Tab's. Kept beside React: each message hears only whether it is the one, so a visit
  redraws the two it concerns and not the whole chat.
*/
type Stops = ReturnType<typeof makeStops>;
function makeStops() {
  const rows = new Map<string, HTMLElement>();
  const hear = new Set<() => void>();
  let last: string | undefined;
  let now: string | undefined;
  let due = false;
  // By where they stand and not by when they came: an earlier part of the chat is drawn after the later one.
  const ids = () => [...rows].sort(([, a], [, b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).map(([id]) => id);
  const settle = () => {
    due = false;
    const next = stopOf(ids(), last);
    if (next === now) return;
    now = next;
    for (const fn of [...hear]) fn();
  };
  /** A chat that opens brings its messages all at once: they are put in order once. */
  const soon = () => {
    if (due) return;
    due = true;
    queueMicrotask(settle);
  };
  return {
    is: (id: string) => now === id,
    onChange: (fn: () => void) => (hear.add(fn), () => void hear.delete(fn)),
    /** A message on the page, and its way out. One that comes while you are elsewhere makes the newest the stop again. */
    put: (id: string, el: HTMLElement) => {
      rows.set(id, el);
      if (last !== undefined && !rows.get(last)?.contains(document.activeElement)) last = undefined;
      soon();
      return () => {
        rows.delete(id);
        soon();
      };
    },
    visit: (id: string) => ((last = id), settle()),
    /** The message ↑ or ↓ goes to from this one. */
    step: (id: string, key: string) => {
      const to = stepMessage(ids(), id, key);
      return to === undefined ? undefined : rows.get(to);
    },
  };
}

const react = (threadId: string, it: Said, emoji: string) => void rpc("thread.react", { id: threadId, itemId: it.id, emoji, on: !it.reactions?.includes(emoji) }).catch(fail);

/** Round a bot's timeline: its messages take the buttons, and the one menu they share is here. */
export function MessageActions({ threadId, name, writes, onReply, items, children }: { threadId: string; name: string; writes: boolean; onReply: (it: Said) => void; /** The chat as it is now, so the menu shows what changed while it is up. */ items: readonly { id: string }[]; children: ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  const reply = useSteady(onReply);
  const [stops] = useState(makeStops);
  const acts = useMemo<Acts>(() => ({ threadId, name, writes, reply, open: setOpen, stops }), [threadId, name, writes, reply, stops]);
  const now = useMemo(() => open && { id: open.it.id, kind: open.kind }, [open]);
  const close = useCallback(() => setOpen(null), []);
  useEffect(close, [threadId]);
  const it = open && ((items.find((x) => x.id === open.it.id) as Said | undefined) ?? open.it);
  const pick = (f: () => void) => (close(), f());
  return (
    <ActsHere.Provider value={acts}>
      <OpenNow.Provider value={now}>{children}</OpenNow.Provider>
      <ContextMenu at={open?.at ?? null} label={open?.kind === "react" ? "React" : "Message actions"} onClose={close}>
        {() =>
          it &&
          open && (
            <>
              {open.kind !== "more" && writes && <Reactions it={it} onPick={(e) => pick(() => react(threadId, it, e))} />}
              {open.kind === "press" && writes && <Sep />}
              {open.kind !== "react" && (
                <>
                  {writes && <Row title="Reply" icon={<I.reply size={14} />} onPick={() => pick(() => reply(it))} />}
                  <Row title="Copy" icon={<I.copy size={14} />} onPick={() => pick(() => void copyText(open.words).then((ok) => ok && saidCopied()))} />
                  {writes && it.kind === "question" && it.state === "asking" && (
                    <>
                      <Sep />
                      <Row title="Skip" icon={<I.skip size={16} />} onPick={() => pick(() => void rpc("question.answer", { threadId, itemId: it.id }).catch(fail))} />
                    </>
                  )}
                </>
              )}
            </>
          )
        }
      </ContextMenu>
    </ActsHere.Provider>
  );
}

/** The six reactions in reach and the +, which opens the rest under them in the same menu. */
function Reactions({ it, onPick }: { it: Said; onPick: (emoji: string) => void }) {
  const [more, setMore] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const on = (e: string) => Boolean(it.reactions?.includes(e));
  const one = ([emoji, name]: readonly [string, string]) => (
    <button key={emoji} type="button" className="lc-rx-b l-focus" role="menuitemcheckbox" aria-checked={on(emoji)} aria-label={name} title={name} data-on={on(emoji) || undefined} onClick={() => onPick(emoji)}>
      {emoji}
    </button>
  );
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    const all = [...(box.current?.querySelectorAll<HTMLElement>(".lc-rx-b") ?? [])].filter((b) => !b.closest("[inert]"));
    const to = stepReaction(all.indexOf(document.activeElement as HTMLElement), e.key, more ? REACTIONS_MORE.length : 0);
    // Past their edge the keys are the menu's: its next row down, or round to its last one up.
    const rows = [...(box.current?.closest("[role=menu]")?.querySelectorAll<HTMLElement>(".lc-row:not(:disabled)") ?? [])];
    (to !== null ? all[to] : e.key === "ArrowDown" ? rows[0] : rows.at(-1))?.focus({ preventScroll: true });
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div ref={box} className="lc-rx-pick" role="group" aria-label="Reactions" onKeyDown={onKey}>
      <div className="lc-rx-bar">
        {REACTIONS_FIRST.map(one)}
        <button type="button" className="lc-rx-b l-focus" role="menuitem" data-more="" aria-label={more ? "Fewer reactions" : "More reactions"} title={more ? "Fewer" : "More"} aria-expanded={more} onClick={() => setMore(!more)}>
          <I.plus size={16} />
        </button>
      </div>
      <Unfold open={more}>
        <div className="lc-rx-grid">{REACTIONS_MORE.map(one)}</div>
      </Unfold>
    </div>
  );
}

/**
  One message: what it draws, with the buttons beside it while you are at it and what you reacted on its corner. `words`: what Copy
  gives, where that isn't the item's own text (an answer shown without its question).
*/
export function Message({ it, className, words, children, ...rest }: { it: Said; className: string; words?: string; children: ReactNode } & Omit<HTMLAttributes<HTMLDivElement>, "children" | "className">) {
  const acts = useContext(ActsHere);
  if (!acts)
    return (
      <div className={className} {...rest}>
        {children}
        {it.kind === "text" && !it.streaming && <CopyIcon text={words ?? it.text} label="Copy" className="lc-bc-copy" />}
      </div>
    );
  return (
    <Placed acts={acts} it={it} className={className} words={words ?? wordsToCopy(it)} {...rest}>
      {children}
    </Placed>
  );
}

function Placed({ acts, it, className, words, children, ...rest }: { acts: Acts; it: Said; className: string; words: string; children: ReactNode } & Omit<HTMLAttributes<HTMLDivElement>, "children" | "className">) {
  const open = useContext(OpenNow);
  const row = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const [keyed, setKeyed] = useState(false);
  const done = !(it.kind === "text" && it.streaming);
  useLayoutEffect(() => (done && row.current ? acts.stops.put(it.id, row.current) : undefined), [done, it.id, acts.stops]);
  const stop = useSyncExternalStore(acts.stops.onChange, () => acts.stops.is(it.id));
  // One message at a time has them: while a menu is up, the one it is of.
  const life = usePresence(acts.writes && done && (open ? open.id === it.id : over || keyed), FADE);
  // Its menu shut and gave the keyboard back to what opened it. React hears no focus that moves while it draws, so it is looked at here,
  // or the buttons would fade from under the keyboard.
  const mine = open?.id === it.id;
  useLayoutEffect(() => {
    if (!mine && byKeys() && row.current?.contains(document.activeElement)) setKeyed(true);
  }, [mine]);
  const menuAt = (x: number, y: number, box?: Box) => acts.open({ it, kind: "press", words, at: box ? { x, y, row: box } : { x, y } });
  return (
    <div
      {...rest}
      ref={row}
      className={cx(className, "lc-msg")}
      role="group"
      aria-label={messageName(it, acts.name)}
      tabIndex={done ? (stop ? 0 : -1) : undefined}
      data-marked={it.reactions?.length ? "" : undefined}
      onPointerEnter={(e) => e.pointerType !== "touch" && setOver(true)}
      onPointerLeave={() => setOver(false)}
      // By the keyboard only: a press on the words or in a question's own line is not a visit to the message.
      onFocus={(e) => (acts.stops.visit(it.id), setKeyed(byKeys() && !(e.target as HTMLElement).matches("input, textarea")))}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setKeyed(false)}
      onContextMenu={(e: MouseEvent<HTMLDivElement>) => {
        // Words you selected and a field you type in keep the menu they have everywhere.
        const sel = window.getSelection();
        if (!done || (e.target as HTMLElement).closest("input, textarea, a[href]") || (sel && !sel.isCollapsed && sel.containsNode(e.currentTarget, true))) return;
        e.preventDefault();
        if (e.clientX || e.clientY) return menuAt(e.clientX, e.clientY);
        const r = saidIn(e.currentTarget).getBoundingClientRect();
        menuAt(r.left, r.bottom + 4, r);
      }}
      // The keyboard's right-click: Enter on the message itself. From there ↑ and ↓ go to its neighbours.
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        const to = e.metaKey || e.ctrlKey || e.altKey || e.shiftKey ? undefined : acts.stops.step(it.id, e.key);
        if (to) return e.preventDefault(), to.focus();
        if (e.key !== "Enter") return;
        e.preventDefault();
        const r = saidIn(e.currentTarget).getBoundingClientRect();
        menuAt(r.left, r.bottom + 4, r);
      }}
    >
      {/* First in the message, so Tab comes to it from the message and before what the message holds. */}
      {life.mounted && <Tray row={row} acts={acts} it={it} words={words} up={mine ? open.kind : undefined} closing={life.closing} />}
      {children}
      <Pills acts={acts} it={it} />
    </div>
  );
}

/** What the message says, in its row: the last part that isn't its buttons or its pills. A quote or a file over the words is above it. */
const saidIn = (row: HTMLElement) => [...row.children].filter((x): x is HTMLElement => !x.matches(".lc-ma, .lc-rx")).at(-1) ?? row;

/** The three buttons. Beside the message they keep to its foot, and to the part of a long one that is in sight (message-actions.css). */
function Tray({ row, acts, it, words, up, closing }: { row: RefObject<HTMLDivElement | null>; acts: Acts; it: Said; words: string; up?: Kind; closing: boolean }) {
  const yours = it.kind === "user";
  const [at, setAt] = useState<{ over: boolean; left?: number; right?: number; top?: number } | null>(null);
  const [tab, setTab] = useState(0);
  // Which menu was up as the press began: the press itself closes it, and must not open it again.
  const was = useRef<Kind | undefined>(undefined);
  useLayoutEffect(() => {
    const r = row.current;
    if (!r) return;
    const said = saidIn(r);
    const place = () => {
      const end = said.offsetLeft + said.offsetWidth;
      const over = trayOver(yours ? said.offsetLeft : r.clientWidth - end);
      setAt(over ? { over, top: said.offsetTop, ...(yours ? { left: said.offsetLeft } : { right: r.clientWidth - end }) } : { over, ...(yours ? { right: r.clientWidth - said.offsetLeft } : { left: end }) });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(r);
    ro.observe(said);
    return () => ro.disconnect();
  }, []);
  const menu = (kind: Kind) => (e: MouseEvent<HTMLButtonElement>) => {
    if (was.current === kind) return void (was.current = undefined);
    const under = e.currentTarget.getBoundingClientRect();
    acts.open({ it, kind, words, at: { x: under.left, y: under.bottom, under } });
  };
  const button = (i: number, label: string, icon: ReactNode, onClick: (e: MouseEvent<HTMLButtonElement>) => void, kind?: Kind) => (
    <button type="button" className="lc-ib lc-ma-b l-focus" aria-label={label} title={label} tabIndex={tab === i ? 0 : -1} aria-haspopup={kind && "menu"} aria-expanded={kind && up === kind} data-open={(kind && up === kind) || undefined} onFocus={() => setTab(i)} onPointerDown={() => (was.current = kind && up === kind ? kind : undefined)} onClick={onClick}>
      {icon}
    </button>
  );
  return (
    <div className="lc-ma" data-over={at?.over || undefined} data-closing={closing || undefined} style={{ left: at?.left, right: at?.right, top: at?.top, visibility: at ? undefined : "hidden" }}>
      <div
        className="lc-ma-bar"
        role="toolbar"
        aria-label="Message actions"
        onKeyDown={(e) => {
          const all = [...e.currentTarget.querySelectorAll<HTMLElement>("button")];
          const i = all.indexOf(e.target as HTMLElement);
          const to = e.key === "ArrowRight" ? (i + 1) % all.length : e.key === "ArrowLeft" ? (i - 1 + all.length) % all.length : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : undefined;
          if (to !== undefined) (e.preventDefault(), all[to].focus());
          else if (e.key === "Escape" && !up) (e.preventDefault(), row.current?.focus({ preventScroll: true }));
        }}
      >
        {button(0, "React", <I.smile size={16} />, menu("react"), "react")}
        {button(1, "Reply", <I.reply size={16} />, () => acts.reply(it))}
        {button(2, "More", <I.more size={16} />, menu("more"), "more")}
      </div>
    </div>
  );
}

/** What you reacted, on the message's lower corner at its speaker's side; a press takes one off. */
function Pills({ acts, it }: { acts: Acts; it: Said }) {
  const now = it.reactions ?? [];
  // One taken off stays for its fade; one put on after the message was drawn comes in, the ones that were there don't.
  const all = useRef<string[]>(now);
  const there = useRef(new Set(now));
  all.current = [...all.current, ...now.filter((e) => !all.current.includes(e))];
  for (const e of there.current) if (!now.includes(e)) there.current.delete(e);
  if (!all.current.length) return null;
  return (
    <div className="lc-rx" role={now.length ? "group" : undefined} aria-label={now.length ? "Your reactions" : undefined}>
      {all.current.map((e) => (
        <Pill key={e} emoji={e} on={now.includes(e)} still={there.current.has(e)} off={acts.writes ? () => react(acts.threadId, it, e) : undefined} />
      ))}
    </div>
  );
}
function Pill({ emoji, on, still, off }: { emoji: string; on: boolean; still: boolean; off?: () => void }) {
  const life = usePresence(on, FADE);
  if (!life.mounted) return null;
  const name = reactionName(emoji);
  const more = { className: cx("lc-rx-p", off && "l-focus"), "data-new": !still || undefined, "data-closing": life.closing || undefined };
  return off ? (
    <button type="button" {...more} aria-label={`${name}. Take it off`} title="Take it off" disabled={life.closing} onClick={off}>
      {emoji}
    </button>
  ) : (
    <span {...more} role="img" aria-label={name}>
      {emoji}
    </span>
  );
}

/** Over your bubble: the first words of the message it answers. A press goes to that message and lights it for a moment (use-spot.ts). */
export function Quoted({ reply }: { reply: ReplyTo }) {
  const acts = useContext(ActsHere);
  if (!acts) return null;
  const words = firstWords(reply.text) || "A message";
  return (
    <button type="button" className="lc-rp-q l-focus" title="Go to it" aria-label={`In reply to ${reply.by === "you" ? "yourself" : acts.name}: ${words}`} onClick={() => askSpot(acts.threadId, reply.id)}>
      <I.reply size={12} />
      <span>{words}</span>
    </button>
  );
}

/** Over the box while the next message answers one: which, and a way to let go of it (Esc in the empty box does the same). */
export function ReplyLine({ it, name, alone, onDrop }: { it: Said; name: string; /** What is written can't go as a reply now, and why. */ alone?: string; onDrop: () => void }) {
  return (
    <div className="lc-replying" role="status">
      <I.reply size={14} />
      {alone ? (
        <span className="lc-replying-t">{alone}</span>
      ) : (
        <>
          <span className="lc-replying-w">Replying to {whoSaid(it, name)}</span>
          <span className="lc-replying-t">{firstWordsOf(it)}</span>
        </>
      )}
      <button type="button" className="lc-ib l-focus" aria-label="Don't reply to it" title="Don't reply to it (Esc)" onClick={onDrop}>
        <I.close size={16} />
      </button>
    </div>
  );
}

/** The message each chat's next words answer, kept as its draft is while you look at another chat. */
const kept = new Map<string, string>();
/** What the next message in a chat answers: the message, how to pick one or let go of it, and what to do around a send. */
export function useReplying(threadId: string, items: readonly { id: string }[]) {
  const [, redraw] = useState(0);
  const id = kept.get(threadId);
  const it = useMemo(() => (id ? (items.find((x) => x.id === id) as Said | undefined) : undefined), [id, items]);
  const set = (next: string | undefined) => {
    if (next) kept.set(threadId, next);
    else kept.delete(threadId);
    redraw((n) => n + 1);
  };
  /** Takes it for a message on its way; the way back, for one that didn't go, unless you picked another meanwhile. */
  const take = () => {
    set(undefined);
    return () => void (it && !kept.has(threadId) && set(it.id));
  };
  return { it, set, take };
}
