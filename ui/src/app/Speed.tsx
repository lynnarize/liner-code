/*
  How fast the model writes, on the line under the message box before the plan ring (board "Plan ring and speed", approved
  2026-12-07: "add speed like tok/s, and show advanced insight as a pop-up when opened"). The figure is the session's
  Thread.speed: live while a turn runs, from what its tool streams, with nothing but the figure moving to say so (the owner
  took the green dot off), then the last turn's. Pressed, it opens what the engine makes of it (usage.speed): the figure, a
  plain verdict against what that model usually does on this Mac, the last turn's facts, and your models side by side over
  the last 7 days, in the pop-ups' one shape (ui.tsx PopTitle, PopFact). It has no foot, and no chart of turns (the owner: "meaningless", so the verdict took its place).
*/
import { useEffect, useState, type SyntheticEvent } from "react";
import { speedVerdict, type SpeedInsight, type Thread } from "@contracts";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { compact, duration, modelLabel } from "./model";
import { PanelHead, Pop, PopFact, PopSay, PopTitle, Sep } from "./ui";

const VERDICT = { faster: "Faster than usual", usual: "As fast as usual", slower: "Slower than usual" } as const;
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
    <Pop label={`${tip}. How fast it writes`} tip={tip} side="top" align="end" triggerClass="lc-speed" trigger={<><I.speed size={12} /><b>{s.tps}</b>tok/s</>}>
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
  const shown = (info?.models ?? []).slice(0, MODELS_SHOWN);
  return (
    <>
      <PopTitle end={live ? "now" : "last turn"} tip={[name, s.whole ? "Counted over the whole turn, its steps and all." : live ? "Counted only while it writes." : "Counted only while it was writing."].filter(Boolean).join(" · ")}>
        {s.tps} tok/s
      </PopTitle>
      {info && <PopSay>{verdict ? `${VERDICT[verdict]}, ${Math.round(info.usual!)}` : "Not enough turns yet to know its usual"}</PopSay>}
      {!live && last?.first !== undefined && <PopFact name="First word" value={duration(last.first / 1000)} />}
      {!live && last && <PopFact name="The turn" note={`${compact(last.outputTokens)} out`} value={duration(last.seconds)} />}
      {!live && last && !last.whole && last.wholeTps !== undefined && <PopFact name="Whole turn" note="tool runs too" value={`${Math.round(last.wholeTps)} tok/s`} />}
      {info?.session && <PopFact name="This session" note={info.session.whole ? "whole turns" : "average"} value={`${Math.round(info.session.tps)} tok/s`} />}
      {shown.length > 0 && (
        <>
          <Sep />
          <PanelHead>Your models, last 7 days</PanelHead>
          {shown.map((m) => {
            const key = `${m.provider}:${m.model}`;
            return <PopFact key={key} name={modelLabel(key, providers)} value={Math.round(m.tps)} title={m.whole ? `Over ${m.turns} whole turns, their steps and all: its tool didn't stream enough to time its writing` : `Over ${m.turns} turns, counted while it wrote`} />;
          })}
        </>
      )}
    </>
  );
}
