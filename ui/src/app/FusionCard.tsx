/*
  The parts of Fusion's card that say who does what (Composer.tsx WhoPanel): the bar two models share, with a line between them to
  drag, and the same choice job by job, each a switch between the two. Both read and write one hand-over (contracts' tuning.ts), so
  moving one moves the other. Their words and places are in fusion-words.ts, their look in fusion-card.css.
*/
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as KeyEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { HandOver, PairTuning } from "@contracts";
import { HAND_OVERS, HAND_STEPS, handPlace, jobsOf } from "@contracts";
import { alike, inkOn, paintOf } from "./brands";
import { barShare, doesLine, doesName, JOBS, shownWays, stepAt, swapNames, waysSaved, withJob, type SentWays } from "./fusion-words";
import { ModelMark, type MarkKind } from "./icons";
import { fillOf, stopKey } from "./picker";
import "./fusion-card.css";

/** One of the two: its short name and its maker's mark. */
export type Half = { name: string; mark: MarkKind };

/** How long a pick is shown that nothing says was saved: past a slow answer, and then the card says what holds. */
const SENT_MS = 5000;
/**
  A session's own ways as the card shows them (fusion-words.ts shownWays), and what sends others. A pick shows at once and until it is
  saved: the old one drawn in between slid the bar's line back and then forward again, and the next pick, a job or a finer line, was
  worked out from the ways before the last one and took it back.
*/
export function useWays(held: PairTuning | undefined, of: string, send: (t: PairTuning | undefined) => void): [PairTuning | undefined, (t: PairTuning | undefined) => void] {
  const [sent, setSent] = useState<SentWays | null>(null);
  // Only as what is held changes: sent back to what it still holds, while the pick before is on its way, it isn't saved yet.
  useEffect(() => setSent((s) => (s && (s.of !== of || waysSaved(held, s)) ? null : s)), [JSON.stringify(held ?? null), of]);
  useEffect(() => {
    if (!sent) return;
    const t = window.setTimeout(() => setSent(null), SENT_MS);
    return () => window.clearTimeout(t);
  }, [sent]);
  return [shownWays(held, sent, of), (to) => (setSent({ to, of }), send(to))];
}

const STOPS = HAND_STEPS.length;
/** How far a press may stray before it is a drag, in px. */
const STRAY = 3;

/**
  "Sidekick does": the step's name, the bar and who does what. The sidekick's part grows from the left in its maker's colour, the lead's
  fills the rest in its own, and each keeps its mark whatever the other does. A press goes to the step nearest it, a drag takes the line
  along and settles on the step it is let go by, and only then is it picked. Left and Right move it a step, Home and End go to the ends,
  Delete goes back to what is automatic (`auto`); Up and Down are the card's, which walks its parts with them. A mix of the person's own
  stands at the place of as many jobs, and any press or key from there is one of the steps again.
*/
export function SharedBar({ hand, auto, lead, side, onPick }: { hand: HandOver; auto: HandOver; lead: Half; side: Half; onPick: (h: HandOver) => void }) {
  // Where the line is while the pointer is down: at a step for a press, under the pointer once it is a drag.
  const [drag, setDrag] = useState<{ share: number; moved: boolean } | null>(null);
  const press = useRef<{ x: number; moved: boolean } | null>(null);
  const place = handPlace(hand);
  const now = drag ? HAND_STEPS[stepAt(drag.share)] : hand;
  const at = drag ? stepAt(drag.share) : place;
  const share = drag ? (drag.moved ? drag.share : fillOf(at, STOPS)) : fillOf(place, STOPS);
  // Beside a lead whose colour reads as the same one, the sidekick's is the lighter shade of it.
  const lighter = alike(lead.mark, side.mark);
  const shareOf = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return barShare(e.clientX - r.left, r.width);
  };
  const keys = (e: KeyEvent<HTMLDivElement>) => {
    const to = stopKey(e.key, place, STOPS);
    // Left at the lowest is the card's, which goes back with it (picker.ts stopKey).
    if (to === undefined) return;
    e.preventDefault();
    onPick(to === "own" ? auto : to === place ? hand : HAND_STEPS[to]);
  };
  const ends = () => ((press.current = null), setDrag(null));
  return (
    <>
      <div className="lc-row" data-still title="Only this session changes">
        <span className="lc-row-t">
          <b>Sidekick does</b>
        </span>
        <span className="lc-row-end">
          <span className="lc-row-v lc-fc-name">{doesName(now)}</span>
        </span>
      </div>
      <div
        className="lc-fc-bar l-focus"
        role="slider"
        tabIndex={0}
        data-rove
        data-drag={drag?.moved || undefined}
        aria-label="How much the sidekick does"
        aria-valuemin={0}
        aria-valuemax={STOPS - 1}
        aria-valuenow={at}
        aria-valuetext={`${doesName(now)}. ${doesLine(now, lead.name, side.name)}`}
        style={{ "--lc-fc-at": share } as CSSProperties}
        onKeyDown={keys}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          press.current = { x: e.clientX, moved: false };
          setDrag({ share: shareOf(e), moved: false });
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p) return;
          if (Math.abs(e.clientX - p.x) > STRAY) p.moved = true;
          if (p.moved) setDrag({ share: shareOf(e), moved: true });
        }}
        onPointerUp={(e) => {
          if (!press.current) return;
          ends();
          onPick(HAND_STEPS[stepAt(shareOf(e))]);
        }}
        onPointerCancel={ends}
      >
        {/* Each part is drawn whole and slid, never resized, inside a box that cuts it: the line stands over that box, a little taller. */}
        <span className="lc-fc-parts" aria-hidden>
          <span className="lc-fc-part" data-who="side" data-ink={inkOn(side.mark, lighter)} style={{ "--lc-fc-paint": paintOf(side.mark, lighter) } as CSSProperties} />
          <span className="lc-fc-part" data-who="lead" data-ink={inkOn(lead.mark)} style={{ "--lc-fc-paint": paintOf(lead.mark) } as CSSProperties} />
        </span>
        {/* The steps it doesn't stand on, each in the ink of the part it is on. */}
        {HAND_STEPS.map((h, i) => (
          <span key={h} className="lc-fc-dot" aria-hidden data-under={i === at || undefined} data-ink={i < at ? inkOn(side.mark, lighter) : inkOn(lead.mark)} style={{ "--lc-fc-to": fillOf(i, STOPS) } as CSSProperties} />
        ))}
        <span className="lc-fc-mark" data-who="side" data-ink={inkOn(side.mark, lighter)} aria-hidden>
          <ModelMark kind={side.mark} size={14} />
        </span>
        <span className="lc-fc-mark" data-who="lead" data-ink={inkOn(lead.mark)} aria-hidden>
          <ModelMark kind={lead.mark} size={14} />
        </span>
        <span className="lc-fc-line" aria-hidden />
        {/* What a press by each step would pick, for a mouse resting there. */}
        <span className="lc-fc-steps" aria-hidden>
          {HAND_STEPS.map((h) => (
            <span key={h} title={`${doesName(h)}. ${doesLine(h, lead.name, side.name)}`} />
          ))}
        </span>
      </div>
      {/* Every line it can say, one over the other with only its own in sight: the longest gives the room, so the card never moves under the pointer as the words change. */}
      <p className="lc-pk-say lc-fc-say">
        {HAND_OVERS.map((h) => (
          <span key={h} data-now={h === now || undefined} aria-hidden={h !== now || undefined}>
            {doesLine(h, lead.name, side.name)}
          </span>
        ))}
      </p>
    </>
  );
}

/**
  Who does which job, one row each (How it works): planning and reviewing with nothing to press, since they are always the lead's, then
  the three jobs, each a switch between the two models' marks, the whole row its control. Two models of one maker have one mark, so
  there the switch says their names.
*/
export function JobRows({ hand, lead, side, onPick }: { hand: HandOver; lead: Half; side: Half; onPick: (h: HandOver) => void }) {
  const named = lead.mark === side.mark;
  const [leadWord, sideWord] = swapNames([lead.name, side.name]);
  const face = (who: Half, word: string) => (named ? <span className="lc-fc-word">{word}</span> : <ModelMark kind={who.mark} size={14} />);
  return (
    <>
      <div className="lc-row" data-still title="The lead always plans and reviews">
        <span className="lc-row-t">
          <b>Plan and review</b>
        </span>
        <span className="lc-fc-two" data-only data-named={named || undefined}>
          <span data-on>{face(lead, leadWord)}</span>
          <span aria-hidden>{named && face(side, sideWord)}</span>
        </span>
      </div>
      {JOBS.map((j) => {
        const over = jobsOf(hand).includes(j.k);
        return (
          <button key={j.k} type="button" className="lc-row l-focus" data-rove data-job={j.k} title={j.tip} aria-label={over ? `${j.name}: ${side.name}. Give it to ${lead.name}` : `${j.name}: ${lead.name}. Give it to ${side.name}`} onClick={() => onPick(withJob(hand, j.k, !over))}>
            <span className="lc-row-t">
              <b>{j.name}</b>
            </span>
            <span className="lc-fc-two" data-over={over || undefined} data-named={named || undefined} aria-hidden>
              <span data-on={!over || undefined}>{face(lead, leadWord)}</span>
              <span data-on={over || undefined}>{face(side, sideWord)}</span>
            </span>
          </button>
        );
      })}
    </>
  );
}
