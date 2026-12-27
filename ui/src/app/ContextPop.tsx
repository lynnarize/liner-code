/*
  The context pill under a session's message box and what it opens: how full the context is, what fills it, where the tool compacts
  by itself, and Compact now. The total and the window are the tool's (thread.info); the parts are the tool's too, or worked out by Liner
  Code, with a ~ (context-use.ts). A part's tip has each source in it with its own. The pill is there once the tool has said both how much is used and how much there is; from three
  quarters it is amber and says so in words.
*/
import { useEffect, useState, type CSSProperties, type SyntheticEvent } from "react";
import type { CompactPick, ContextUse, SessionInfo, Thread } from "@contracts";
import { rpc } from "./engine";
import { I } from "./icons";
import { compact } from "./model";
import { compactsOn, contextWarns } from "./composer-rules";
import { compactMenu, compactNote, compactsAtOf, contextRows, markAt, towardsCompact } from "./context-use";
import { EffortMoved, useCompact } from "./DetailsParts";
import { MenuFoot, Pop, PopFact, PopTitle, Row, Sep } from "./ui";
import { toast } from "@liner/components/toast/toast";

/** How full, as the thread itself carries it, in percent; undefined until the tool has said. */
export const contextPct = (t: Pick<Thread, "usage">) => (t.usage.contextTokens && t.usage.contextWindow ? Math.min(100, Math.round((t.usage.contextTokens / t.usage.contextWindow) * 100)) : undefined);

export function ContextPill({ thread, still }: { thread: Thread; /** A session of another computer: what it says is shown, and nothing opens. */ still?: boolean }) {
  const pct = contextPct(thread);
  // Asked for as the pointer or the keyboard reaches it, so what it opens is whole from the first frame and doesn't grow under your eyes.
  const [info, setInfo] = useState<SessionInfo | null>(null);
  const ask = (e: SyntheticEvent) => void (e.currentTarget.contains(e.target as Node) && rpc("thread.info", { id: thread.id }).then(setInfo, () => {}));
  if (pct === undefined) return null;
  // Of the way to where the tool compacts, which is short of the whole: "soon" is about that.
  const warn = contextWarns(towardsCompact(thread.usage));
  const face = (
    <>
      {warn && (
        <span className="lc-ctxp-w">
          <span className="l-num">{pct}%</span>
          <span className="lc-under-w"> · compacts soon</span>
        </span>
      )}
      <i className="lc-ctxp" style={{ "--lc-v": `${pct}%` } as CSSProperties} aria-hidden />
    </>
  );
  const said = `${pct}% of the context used`;
  if (still)
    return (
      <span className="lc-under-u" data-warn={warn || undefined} role="img" aria-label={`${said} on that computer`} title={`${said} on that computer`}>
        {face}
      </span>
    );
  return (
    <span className="lc-under-pre" onPointerEnter={ask} onFocus={ask}>
    <Pop label={`${said}. What fills it, and Compact now`} tip={`${compact(thread.usage.contextTokens!)} of ${compact(thread.usage.contextWindow!)} tokens in the context`} side="top" align="end" triggerClass="lc-under-u lc-under-b lc-ctxp-b" triggerAttrs={{ "data-warn": warn ? "" : undefined }} trigger={face}>
      {(close) => <ContextPop thread={thread} from={info} close={close} />}
    </Pop>
    </span>
  );
}

function ContextPop({ thread, from, close }: { thread: Thread; /** What was asked for before it opened. */ from: SessionInfo | null; close: () => void }) {
  const [read, setInfo] = useState<SessionInfo | null>(null);
  const info = read ?? from;
  const { compacting, compactNow } = useCompact(thread);
  const running = thread.status === "running";
  // Asked again as a turn ends while it is open: the tool counts anew then.
  useEffect(() => {
    let on = true;
    rpc("thread.info", { id: thread.id }).then((i) => on && setInfo(i), () => {});
    return () => {
      on = false;
    };
  }, [thread.id, running]);
  // Until the answer is in, and where there is none: the total the session carries, with no parts made up for it.
  const use: ContextUse = info?.context ?? { used: thread.usage.contextTokens ?? 0, max: thread.usage.contextWindow ?? 0, parts: [] };
  const { rows, pct } = contextRows(use);
  // The row pointed at: its piece of the bar keeps its colour and the others step back.
  const [lit, setLit] = useState<string>();
  const about = use.worked ? "~" : "";
  const pick = info?.compactPick;
  const at = compactsAtOf(use);
  const width = (n: number) => (use.max > 0 ? `${Math.min(100, (n / use.max) * 100)}%` : "0%");
  const why = compactNote({ running, compacting, used: use.used });
  return (
    <>
      <PopTitle end={`${compact(use.used)} of ${compact(use.max)} · ${pct}%`} tip={use.worked && rows.length ? "The parts with ~ are worked out by Liner Code" : undefined}>
        Context
      </PopTitle>
      <div className="lc-ctxpop">
        <div className="lc-ctxpop-bar" data-lit={lit !== undefined || undefined} role="img" aria-label={rows.map((r) => `${r.name} ${about}${compact(r.tokens)}`).join(", ") || `${pct}% of the context used`}>
          {rows.length ? rows.map((r) => <i key={r.key} data-k={r.key} data-lit={lit === r.key || undefined} style={{ width: width(r.tokens) }} />) : <i style={{ width: width(use.used) }} />}
        </div>
        {at !== undefined && <span className="lc-ctxpop-at" style={{ left: markAt(at, use.max, rows) }} title={`Compacts by itself at ${compact(at)}`} />}
      </div>
      {rows.map((r) => (
        <div key={r.key} className="lc-ctxpop-row" onPointerEnter={() => setLit(r.key)} onPointerLeave={() => setLit(undefined)}>
          <PopFact name={r.name} value={`${about}${compact(r.tokens)}`} title={r.of.map((s) => `${s.name}  ${about}${compact(s.tokens)}`).join("\n")} mark={<i className="lc-ctxpop-k" data-k={r.key} aria-hidden />} />
        </div>
      ))}
      {(!info || compactsOn(info.provider)) && (
        <>
          <Sep />
          {pick ? <CompactAt thread={thread} pick={pick} used={use.used} onInfo={setInfo} /> : at !== undefined ? <PlainAt at={at} /> : null}
          {pick?.waits && <MenuFoot>Changes once its background work ends.</MenuFoot>}
          {!pick && use.autoCompact === false && <MenuFoot>Doesn't compact by itself</MenuFoot>}
          <Row title="Compact now" note={info ? why : undefined} keepNote={Boolean(info && why)} disabled={!info || why !== undefined} onPick={() => (compactNow(), close())} />
        </>
      )}
      <EffortMoved thread={thread} />
    </>
  );
}

/** Where a tool that can't be told compacts by itself: the same row, with nothing to press. */
const PlainAt = ({ at }: { at: number }) => (
  <div className="lc-ctxat">
    <span>Auto-compact at</span>
    <b>{compact(at)}</b>
  </div>
);

/** Where the session's tool sums up older messages by itself, picked for every session on its model (thread.compactAt). The button says the pick, and its list where Auto stands. */
function CompactAt({ thread, pick, used, onInfo }: { thread: Thread; pick: CompactPick; used: number; onInfo: (i: SessionInfo) => void }) {
  const said = pick.at !== undefined ? compact(pick.at) : "Auto";
  const put = (at: number | null) => void rpc("thread.compactAt", { id: thread.id, at }).then(onInfo, (e: Error) => void toast.error(e.message));
  return (
    <div className="lc-ctxat">
      <span title="Lower uses less of your limits, but sums up older messages sooner.">Auto-compact at</span>
      <Pop over menu side="top" align="end" out={10} label={`Auto-compact at: ${said}. Change it`} triggerClass="lc-ctxat-b" trigger={<>{said}<I.chevD size={10} /></>}>
        {(done) => (
          <>
            <div className="lc-ctxat-l">
              {compactMenu(pick, used).map((c) => (
                <Row
                  key={c.at ?? "auto"}
                  title={c.at === undefined ? "Auto" : compact(c.at)}
                  end={c.unfit ? "Doesn't fit now" : c.off ? "Already past it" : c.now ? "Would compact now" : c.at === undefined && c.size !== undefined ? compact(c.size) : undefined}
                  note={c.unfit ? "Doesn't fit this model now" : c.at === undefined && pick.auto ? `Compacts by itself at ${compact(pick.auto.from)}` : undefined}
                  on={c.on}
                  first={c.on}
                  disabled={c.off}
                  onPick={() => (done(), c.on || put(c.at ?? null))}
                />
              ))}
            </div>
            <MenuFoot>For every session on this model</MenuFoot>
          </>
        )}
      </Pop>
    </div>
  );
}
