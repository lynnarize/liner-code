/*
  How fast the model writes, on the line under the message box before the plan ring (board "Plan ring and speed", approved
  2026-12-07: "add speed like tok/s, and show advanced insight as a pop-up when opened"). The figure is the session's
  Thread.speed: live while a turn runs, from what its tool streams, with nothing but the figure moving to say so (the owner
  took the green dot off), then the last turn's. Pressed, it opens a dial (board Speed, look A, 2026-12-28): the figure on a scale all
  models share, in its maker's colour, a short line at what that model usually does on this Mac, the verdict in words, the last turn's
  facts, and your models over the last 7 days. A pair has a ring each, the lead's outside, and says who wrote what in place of that list.
*/
import { useEffect, useId, useState, type CSSProperties, type ReactNode, type SyntheticEvent } from "react";
import { speedShown, speedVerdict, USUAL_MIN_TURNS, type SpeedInsight, type Thread } from "@contracts";
import { alike, strokeOf } from "./brands";
import { rpc, useEngine } from "./engine";
import { ModelMark } from "./icons";
import { compact, duration, markOf, modelLabel } from "./model";
import { alongOf, DIAL, factsOf, ofOneTurn, ringOf, SCALE, usualOf } from "./speed-dial";
import { PanelHead, Pop, PopFact, Sep } from "./ui";
import "./speed.css";

const VERDICT = { faster: "Faster than usual", usual: "As fast as usual", slower: "Slower than usual" } as const;
/** Your models in the pop-up, the fastest first: this many at most. */
const MODELS_SHOWN = 5;

export function Speed({ thread, model }: { thread: Thread; model?: string }) {
  // With a sidekick, whoever is writing now (contracts speedShown).
  const s = thread.speed && speedShown(thread.speed);
  // Asked for as the pointer or the keyboard reaches it, so what it opens has its rows from the first frame: asked for once open,
  // the pop-up came in at a third of its height and grew over the chat while you looked.
  const [info, setInfo] = useState<Asked | null>(null);
  const ask = (e: SyntheticEvent) => void (e.currentTarget.contains(e.target as Node) && insightOf(thread).then(setInfo, () => {}));
  if (!s) return null;
  const tip = s.live ? `Writing about ${s.tps} tokens a second now` : s.whole ? `${s.tps} tokens a second over its last turn, tool runs and all` : `${s.tps} tokens a second while it wrote its last turn`;
  return (
    <span className="lc-under-pre" onPointerEnter={ask} onFocus={ask}>
    <Pop label={`${tip}. How fast it writes`} tip={tip} side="top" align="end" triggerClass="lc-speed" trigger={<><b>{s.tps}</b>tok/s</>}>
      {() => <SpeedPop thread={thread} model={model} from={info} />}
    </Pop>
    </span>
  );
}

/** What the engine made of it, and the turn it was asked in: an answer from before a turn ended says the one before it. */
type Asked = { info: SpeedInsight; turn: string };
const turnOf = (t: Thread) => `${t.id}:${t.turns}:${t.speed?.turn}:${t.status}`;
const insightOf = (thread: Thread): Promise<Asked> => rpc("usage.speed", { threadId: thread.id }).then((info) => ({ info, turn: turnOf(thread) }));

/** One ring of the dial and what is said of it. `tps` unset: it hasn't written yet, so it has no figure and nothing on its ring. */
type Writer = { ref: string; name: string; tps?: number; whole?: boolean; usual?: number; lighter?: boolean; rest?: boolean };
const COUNTED = { whole: "Counted over the whole turn, its steps and all.", live: "Counted only while it writes.", over: "Counted only while it was writing." } as const;

function Ring({ of: w, r, wide }: { of: Writer; r: number; wide: number }) {
  const id = useId();
  const colours = strokeOf(markOf(w.ref), w.lighter);
  return (
    <>
      {colours.length > 1 && (
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={DIAL.x - r} x2={DIAL.x + r} y1="0" y2="0">
          {colours.map((c, i) => (
            <stop key={c} offset={i / (colours.length - 1)} style={{ stopColor: c }} />
          ))}
        </linearGradient>
      )}
      <path className="lc-dial-track" d={ringOf(r)} strokeWidth={wide} />
      {w.tps !== undefined && <path className="lc-dial-fill" data-rest={w.rest || undefined} d={ringOf(r)} pathLength={1} strokeWidth={wide} style={{ stroke: colours.length > 1 ? `url("#${id}")` : colours[0], "--lc-dial-at": alongOf(w.tps).toFixed(4) } as CSSProperties} />}
      {w.tps !== undefined && w.usual !== undefined && <path className="lc-dial-usual" data-rest={w.rest || undefined} d={usualOf(w.usual, r, wide)} />}
    </>
  );
}

/** A ring in words, for who can't see it. */
const ringSaid = (w: Writer) => `${w.name}: ${w.tps === undefined ? "nothing written yet" : `${w.tps} tokens a second`}${w.tps === undefined || w.usual === undefined ? "" : `, usually ${Math.round(w.usual)}`}`;

function Dial({ rings, children }: { rings: Writer[]; children: ReactNode }) {
  const pair = rings.length > 1;
  return (
    <div className="lc-dial">
      <svg viewBox={`0 0 ${DIAL.w} ${DIAL.h}`} width={DIAL.w} height={DIAL.h} role="img" aria-label={rings.map(ringSaid).join(". ")}>
        {rings.map((w, i) => (
          <Ring key={i} of={w} r={pair ? 112 - i * 16 : 110} wide={pair ? 10 : 12} />
        ))}
        {SCALE.map((m) => (
          <text key={m.tps} x={m.x} y={m.y} textAnchor="middle">
            {compact(m.tps)}
          </text>
        ))}
      </svg>
      <div className="lc-dial-mid">{children}</div>
    </div>
  );
}

const verdictOf = (w: Writer) => (w.tps === undefined ? undefined : speedVerdict(w.tps, w.usual));

/** One of a pair under the dial. `wrote`: what it wrote in the last turn. */
function Who({ of: w, part, wrote }: { of: Writer; part: string; wrote?: string | false }) {
  const verdict = verdictOf(w);
  const says = verdict && (verdict === "usual" ? VERDICT.usual : `${VERDICT[verdict]}, ${Math.round(w.usual!)}`);
  return (
    <div className="lc-dial-who" data-rest={w.rest || undefined}>
      <ModelMark kind={markOf(w.ref)} size={16} />
      <span>
        <span className="lc-dial-name">
          <b title={w.name}>{w.name}</b>
          <small>{part}</small>
        </span>
        {w.tps !== undefined && <em>{w.tps}</em>}
      </span>
      {(verdict || wrote) && (
        <span>
          <small title={says}>{says}</small>
          {wrote && <small title={wrote}>{wrote}</small>}
        </span>
      )}
    </div>
  );
}

export function SpeedPop({ thread, model, from = null }: { thread: Thread; model?: string; /** What was asked for before it opened. */ from?: Asked | null }) {
  const providers = useEngine((s) => s.providers);
  const [read, setRead] = useState<Asked | null>(null);
  const turn = turnOf(thread);
  // Asked again as a turn begins and as it ends while it's open: the running figure becomes the last turn's, with its facts.
  useEffect(() => {
    let on = true;
    insightOf(thread).then((i) => on && setRead(i), () => {});
    return () => {
      on = false;
    };
  }, [turn]);
  const asked = read ?? from;
  if (!thread.speed) return null;
  const info = asked?.info;
  const { running, s, last } = ofOneTurn(thread, info, asked?.turn === turn);
  const aside = last ? info?.sidekick : undefined;
  const refOf = (r?: { provider: string; model: string }) => r && `${r.provider}:${r.model}`;
  // A usual is one model's, timed one way. The last turn's comes with it; a turn that still runs is weighed against what the model did this week.
  const usualFor = (ref: string, r: { provider: string; model: string; whole?: true } | undefined, usual: number | undefined) =>
    running ? info?.models.find((m) => refOf(m) === ref && !m.whole && m.turns >= USUAL_MIN_TURNS)?.tps : refOf(r) === ref ? usual : undefined;
  const lead: Writer = (() => {
    const ref = refOf(last) ?? model ?? refOf(info?.last) ?? "";
    return { ref, name: ref ? modelLabel(ref, providers) : "", ...(s.tps > 0 ? { tps: s.tps } : {}), whole: s.whole, usual: usualFor(ref, info?.last, info?.usual), rest: Boolean(s.sidekick?.live) };
  })();
  const counted = (w: Writer) => [w.name, COUNTED[w.whole ? "whole" : running ? "live" : "over"]].filter(Boolean).join(" · ");

  if (s.sidekick || aside) {
    const ref = refOf(aside) ?? s.sidekick?.ref ?? thread.sidekick ?? refOf(info?.sidekick) ?? "";
    const side: Writer = { ref, name: ref ? modelLabel(ref, providers) : "", tps: s.sidekick?.tps, whole: s.sidekick?.whole, usual: usualFor(ref, info?.sidekick, info?.sidekick?.usual), lighter: alike(markOf(lead.ref), markOf(ref)), rest: Boolean(s.live) };
    return (
      <>
        <Dial rings={[lead, side]}>
          {[lead, side].map((w, i) => w.tps !== undefined && (
            <span key={i} className="lc-dial-two" data-rest={w.rest || undefined} title={counted(w)}>
              <ModelMark kind={markOf(w.ref)} size={15} />
              <b>{w.tps}</b>
            </span>
          ))}
          <small>tok/s</small>
        </Dial>
        <Who of={lead} part="Lead" wrote={last && last.outputTokens > 0 && `${compact(last.outputTokens)} in ${duration(last.seconds)}`} />
        <Who of={side} part="Sidekick" wrote={aside && aside.outputTokens > 0 && `${compact(aside.outputTokens)} in ${aside.briefs} ${aside.briefs === 1 ? "brief" : "briefs"}`} />
      </>
    );
  }
  const verdict = verdictOf(lead);
  const f = last ? factsOf(last) : {};
  const shown = (info?.models ?? []).slice(0, MODELS_SHOWN);
  return (
    <>
      <Dial rings={[lead]}>
        {lead.tps !== undefined && <b title={counted(lead)}>{lead.tps}</b>}
        <small>tok/s</small>
      </Dial>
      {info && (running || last) && (
        <p className="lc-dial-say">
          {lead.tps === undefined ? (
            "Nothing written yet"
          ) : verdict ? (
            <>
              <b>{VERDICT[verdict]}</b> {Math.round(lead.usual!)}
            </>
          ) : (
            "Not enough turns yet to know its usual"
          )}
        </p>
      )}
      {(f.first || f.seconds || f.wrote) && (
        <dl className="lc-dial-facts">
          {f.first && (
            <div>
              <dt>First word</dt>
              <dd>{duration(f.first)}</dd>
            </div>
          )}
          {f.seconds && (
            <div>
              <dt>The turn</dt>
              <dd>{duration(f.seconds)}</dd>
            </div>
          )}
          {f.wrote && (
            <div>
              <dt>Wrote</dt>
              <dd>{compact(f.wrote)}</dd>
            </div>
          )}
        </dl>
      )}
      {shown.length > 0 && (
        <div className="lc-dial-model">
          <Sep />
          <PanelHead>Your models, last 7 days</PanelHead>
          {shown.map((m) => {
            const key = `${m.provider}:${m.model}`;
            const name = modelLabel(key, providers);
            return <PopFact key={key} mark={<ModelMark kind={markOf(key)} size={14} />} name={name} value={Math.round(m.tps)} title={`${name}. ${m.whole ? `Over ${m.turns} whole turns, their steps and all: its tool didn't stream enough to time its writing` : `Over ${m.turns} turns, counted while it wrote`}`} />;
          })}
        </div>
      )}
    </>
  );
}
