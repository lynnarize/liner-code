/*
  How fast the model writes, on the line under the message box before the plan ring (board "Plan ring and speed", approved
  2026-12-07: "add speed like tok/s, and show advanced insight as a pop-up when opened"). The figure is the session's
  Thread.speed: live while a turn runs, from what its tool streams, with nothing but the figure moving to say so (the owner
  took the green dot off), then the last turn's. Pressed, it opens what the engine makes of it (usage.speed): the figure, a
  plain verdict against what that model usually does on this Mac, the last turn's lines, and your models side by side over
  the last 7 days. It has no foot, and no chart of turns (the owner: "meaningless", so the verdict took its place).
*/
import { useEffect, useState, type SyntheticEvent } from "react";
import { speedVerdict, type SpeedInsight, type Thread } from "@contracts";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { compact, duration, modelLabel } from "./model";
import { Pop, Sep } from "./ui";

const VERDICT = { faster: { tone: "ok", word: "Faster than usual" }, usual: { tone: "muted", word: "Usual" }, slower: { tone: "warn", word: "Slower than usual" } } as const;
/** Your models in the pop-up, the fastest first: this many at most. */
const MODELS_SHOWN = 5;

export function Speed({ thread, model }: { thread: Thread; model?: string }) {
  const s = thread.speed;
  // Asked for as the pointer or the keyboard reaches it, so what it opens has its rows from the first frame: asked for once open,
  // the pop-up came in at a third of its height and grew over the chat while you looked.
  const [info, setInfo] = useState<SpeedInsight | null>(null);
  const ask = (e: SyntheticEvent) => void (e.currentTarget.contains(e.target as Node) && rpc("usage.speed", { threadId: thread.id }).then(setInfo, () => {}));
  if (!s) return null;
  const tip = s.live ? `Writing about ${s.tps} tokens a second now` : s.whole ? `${s.tps} tokens a second over its last turn, tool runs and all` : `${s.tps} tokens a second while it wrote its last turn`;
  return (
    <span className="lc-under-pre" onPointerEnter={ask} onFocus={ask}>
    <Pop label={`${tip}. How fast it writes`} tip={tip} side="top" align="end" width={330} triggerClass="lc-speed" trigger={<><I.speed size={12} /><b>{s.tps}</b>tok/s</>}>
      {() => <SpeedPop thread={thread} model={model} from={info} />}
    </Pop>
    </span>
  );
}

export function SpeedPop({ thread, model, from = null }: { thread: Thread; model?: string; /** What was asked for before it opened. */ from?: SpeedInsight | null }) {
  const providers = useEngine((s) => s.providers);
  const [read, setInfo] = useState<SpeedInsight | null>(null);
  const info = read ?? from;
  const s = thread.speed;
  const live = Boolean(s?.live);
  // Asked again as a turn ends while it's open: the live figure becomes the last turn's, with its lines.
  useEffect(() => {
    let on = true;
    rpc("usage.speed", { threadId: thread.id }).then((i) => on && setInfo(i), () => {});
    return () => {
      on = false;
    };
  }, [thread.id, live]);
  if (!s) return null;
  const last = info?.last;
  const ref = !live && last ? `${last.provider}:${last.model}` : model;
  const name = ref ? modelLabel(ref, providers) : "";
  const verdict = speedVerdict(s.tps, info?.usual);
  const max = Math.max(1, ...(info?.models ?? []).map((m) => m.tps));
  const shown = (info?.models ?? []).slice(0, MODELS_SHOWN);
  return (
    <div className="lc-spd">
      <div className="lc-spd-top">
        <span className="lc-spd-big">{s.tps}</span>
        <span className="lc-spd-unit">tok/s</span>
        <span className="lc-grow" />
        <span className="lc-spd-of">
          {name ? `${name} · ` : ""}
          {live ? "now" : "last turn"}
        </span>
      </div>
      <p className="lc-spd-note">{s.whole ? "Counted over the whole turn, its steps and all." : live ? "Counted only while it writes." : "Counted only while it was writing."}</p>
      {info && (
        <div className="lc-spd-v">
          {verdict ? (
            <>
              <span className="lc-badge" data-tone={VERDICT[verdict].tone}>
                {VERDICT[verdict].word}
              </span>
              <span>Its usual here: {Math.round(info.usual!)} tok/s</span>
            </>
          ) : (
            <span>Not enough turns yet to know its usual.</span>
          )}
        </div>
      )}
      {info && (last || info.session) && <Sep />}
      {!live && last?.first !== undefined && (
        <div className="lc-spd-row">
          <span>First word</span>
          <span className="lc-grow" />
          <b>{duration(last.first / 1000)}</b>
        </div>
      )}
      {!live && last && (
        <div className="lc-spd-row">
          <span>The turn</span>
          <small>{compact(last.outputTokens)} out</small>
          <span className="lc-grow" />
          <b>{duration(last.seconds)}</b>
        </div>
      )}
      {!live && last && !last.whole && last.wholeTps !== undefined && (
        <div className="lc-spd-row">
          <span>Whole turn</span>
          <small>tool runs too</small>
          <span className="lc-grow" />
          <b>{Math.round(last.wholeTps)} tok/s</b>
        </div>
      )}
      {info?.session && (
        <div className="lc-spd-row">
          <span>This session</span>
          <small>{info.session.whole ? "whole turns" : "average"}</small>
          <span className="lc-grow" />
          <b>{Math.round(info.session.tps)} tok/s</b>
        </div>
      )}
      {shown.length > 0 && (
        <>
          <Sep />
          <div className="lc-spd-h">Your models, last 7 days</div>
          {shown.map((m) => {
            const key = `${m.provider}:${m.model}`;
            return (
              <div key={key} className="lc-spd-m" data-this={key === ref || undefined} title={m.whole ? `Over ${m.turns} whole turns, their steps and all: its tool didn't stream enough to time its writing` : `Over ${m.turns} turns, counted while it wrote`}>
                <span>{modelLabel(key, providers)}</span>
                <span className="lc-grow" />
                <span className="lc-dotbar lc-spd-bar" aria-hidden>
                  <span style={{ width: `${Math.round((m.tps / max) * 100)}%` }} />
                </span>
                <b>{Math.round(m.tps)} tok/s</b>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
