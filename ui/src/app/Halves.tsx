/*
  The page split in two (beside.ts has the rules, App.tsx the page): each half a sheet of its own, one beside the other or one over
  the other, with the edge between them to drag. The second half asks what goes in it until something does: a new session, or one of
  your last ones.
*/
import { useEffect, useRef, type CSSProperties, type MutableRefObject, type ReactNode, type RefObject } from "react";
import type { Thread } from "@contracts";
import { prefersReducedMotion } from "@liner/lib/spring";
import { halfPicks, HALF_LEAST, intoView, partIn, type SplitWay } from "./beside.ts";
import { byKeys } from "./bridge";
import { useEngine } from "./engine";
import { I } from "./icons";
import { ago } from "./model";
import { ProjectRowMark } from "./ProjectMark";
import { Row, Sep } from "./ui";
import "./halves.css";

/** Shares as the grid takes them. */
const shares = (part: number) => ({ "--lc-half-a": `${part * 100}fr`, "--lc-half-b": `${(1 - part) * 100}fr` }) as CSSProperties;

/** How long after a turn of the wheel the page is still the person's to scroll: a trackpad's last pushes come this far apart. */
const SCROLLING_MS = 200;

export function Halves({ box, way, part = 0.5, keys, bring, onPart, onSide, children }: {
  box: RefObject<HTMLDivElement | null>;
  way: SplitWay;
  part?: number;
  /** The half that has your keys. */
  keys: number;
  /** Set when a half was just given the keys by a split or a pick: it comes into view, in a window too small for both. */
  bring: MutableRefObject<boolean>;
  /** The first half's new share, once the edge is let go; undefined puts both back to the same. */
  onPart: (part: number | undefined) => void;
  /** A press or the keyboard went into a half: it has your keys from now on. */
  onSide: (target: EventTarget) => void;
  children: [ReactNode, ReactNode];
}) {
  const wheel = useRef(-Infinity);
  const show = (i: number) => {
    const page = box.current;
    const half = page?.children[i];
    if (!page || !half || performance.now() - wheel.current < SCROLLING_MS) return;
    const p = page.getBoundingClientRect();
    const h = half.getBoundingClientRect();
    const left = Math.round(intoView(h.left, h.right, p.left, p.right));
    const top = Math.round(intoView(h.top, h.bottom, p.top, p.bottom));
    // Past a hair: the half's ring and the page's edge aren't on the same pixel.
    if (Math.abs(left) > 2 || Math.abs(top) > 2) page.scrollBy({ left, top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };
  useEffect(() => {
    if (!bring.current) return;
    bring.current = false;
    show(keys);
  });
  return (
    <div
      ref={box}
      className="lc-besides"
      data-way={way}
      style={shares(part)}
      onWheelCapture={() => void (wheel.current = performance.now())}
      onFocusCapture={(e) => {
        onSide(e.target);
        // By the keyboard (F6, Tab) you go to a half without seeing it; a press is already where you look, and moves nothing.
        if (byKeys()) show([...e.currentTarget.children].findIndex((c, i) => i < 2 && c.contains(e.target)));
      }}
      onPointerDownCapture={(e) => onSide(e.target)}
    >
      <div className="lc-beside">{children[0]}</div>
      <div className="lc-beside">{children[1]}</div>
      <Edge way={way} part={part} onPart={onPart} />
    </div>
  );
}

/**
  The edge between the halves. A drag sets the shares on the page itself, so the halves follow the pointer and the whole app isn't
  drawn again for every pixel; let go, the share is kept with the page. A double-click makes both the same again.
*/
function Edge({ way, part, onPart }: { way: SplitWay; part: number; onPart: (part: number | undefined) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: number; at: number; room: number; now: number; moved: boolean } | null>(null);
  const page = () => el.current?.parentElement ?? null;
  /** The two halves' sizes along the way they are split, as they are drawn: a kept share gives way to what each needs (halves.css). */
  const sizes = () => [0, 1].map((i) => page()?.children[i]?.getBoundingClientRect()).map((r) => (r ? (way === "down" ? r.height : r.width) : 0));
  const room = () => sizes()[0] + sizes()[1];
  const drawn = () => (room() > 0 ? sizes()[0] / room() : part);
  // What a screen reader says of it is where it is drawn and how far it goes, which the window's size decides: worked out as it is reached.
  const said = () => {
    const least = Math.round(partIn(0, room(), way) * 100);
    el.current?.setAttribute("aria-valuemin", String(least));
    el.current?.setAttribute("aria-valuemax", String(100 - least));
    el.current?.setAttribute("aria-valuenow", String(Math.round(drawn() * 100)));
  };
  const set = (now: number) => {
    const p = page();
    if (p) for (const [k, v] of Object.entries(shares(now))) p.style.setProperty(k, String(v));
    el.current?.setAttribute("aria-valuenow", String(Math.round(now * 100)));
  };
  const along = (e: { clientX: number; clientY: number }) => (way === "down" ? e.clientY : e.clientX);
  const done = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    delete page()?.dataset.sizing;
    if (d.moved) onPart(d.now);
  };
  return (
    <div
      ref={el}
      className="lc-half-edge"
      role="separator"
      aria-label="The edge between the two halves"
      aria-orientation={way === "down" ? "horizontal" : "vertical"}
      aria-valuemin={20}
      aria-valuemax={80}
      aria-valuenow={Math.round(part * 100)}
      tabIndex={0}
      onFocus={said}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const at = drawn();
        drag.current = { from: along(e), at, room: room(), now: at, moved: false };
        page()?.setAttribute("data-sizing", "");
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        d.moved ||= Math.abs(along(e) - d.from) > 2;
        if (d.moved && d.room > HALF_LEAST[way] * 2) set((d.now = partIn(d.at + (along(e) - d.from) / d.room, d.room, way)));
      }}
      onPointerUp={done}
      onPointerCancel={done}
      onLostPointerCapture={done}
      onDoubleClick={() => (set(0.5), onPart(undefined))}
      onKeyDown={(e) => {
        const by = { ArrowLeft: way === "right" ? -1 : 0, ArrowRight: way === "right" ? 1 : 0, ArrowUp: way === "down" ? -1 : 0, ArrowDown: way === "down" ? 1 : 0 }[e.key];
        if (!by) return;
        e.preventDefault();
        if (room() > HALF_LEAST[way] * 2) onPart(partIn(drawn() + by * 0.05, room(), way));
      }}
    />
  );
}

/** The top row of a half that has no session yet: only its ×, and the window moves by the rest of it. */
export function HalfHead({ onClose }: { onClose: () => void }) {
  return (
    <header className="lc-top lc-half-top" data-drag>
      <span className="lc-grow" data-drag />
      <button type="button" className="lc-tb l-focus" aria-label="Close this side" title="Close this side" onClick={onClose}>
        <I.close size={16} />
      </button>
    </header>
  );
}

/** "What goes here?": a new session, then the ones you were last in, newest first. */
export function HalfPick({ open, onNew, onPick, onClose }: { /** The other half's session. */ open: Thread; onNew: () => void; onPick: (id: string) => void; onClose: () => void }) {
  const threads = useEngine((s) => s.threads);
  const projects = useEngine((s) => s.projects);
  const list = useRef<HTMLDivElement>(null);
  // It has the keys as it opens, so a session is Tab and Enter away; the split itself was asked for from a menu that has gone.
  useEffect(() => {
    const t = requestAnimationFrame(() => list.current?.querySelector("button")?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(t);
  }, []);
  const picks = halfPicks(threads, open.id);
  return (
    <>
      <HalfHead onClose={onClose} />
      <div ref={list} className="lc-half-pick" role="group" aria-label="What goes here?">
        <h2>What goes here?</h2>
        <Row title="New session" icon={<I.newSession size={16} />} onPick={onNew} />
        {picks.length > 0 && <Sep />}
        {picks.map((t) => (
          <Row key={t.id} title={t.title || "New session"} icon={<ProjectRowMark id={t.projectId} name={projects.find((p) => p.id === t.projectId)?.name} />} end={ago(t.updatedAt)} onPick={() => onPick(t.id)} />
        ))}
      </div>
    </>
  );
}
