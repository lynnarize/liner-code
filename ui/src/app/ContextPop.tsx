/*
  The context pill under a session's message box and what it opens: how full the context is, what fills it, where the tool compacts
  by itself, and Compact now. The figures are the tool's (thread.info), summed into four parts (context-use.ts); a part's
  tip has each source in it with its own. The pill is there once the tool has said both how much is used and how much there is; from three
  quarters it is amber and says so in words.
*/
import { useEffect, useState, type CSSProperties, type SyntheticEvent } from "react";
import type { CompactPick, ContextUse, SessionInfo, Thread } from "@contracts";
import { rpc } from "./engine";
import { compact, modelLabel } from "./model";
import { compactsOn, contextWarns } from "./composer-rules";
import { compactMenu, compactNote, compactsWords, contextRows, towardsCompact } from "./context-use";
import { EffortMoved, useCompact } from "./DetailsParts";
import { useEngine } from "./engine";
import { MenuFoot, Pop, PopFact, PopSay, PopTitle, Row, Sep, SubMenu } from "./ui";
import { toast } from "@liner/components/toast/toast";

/** How full, as the thread itself carries it, in percent; undefined until the tool has said. */
export const contextPct = (t: Pick<Thread, "usage">) => (t.usage.contextTokens && t.usage.contextWindow ? Math.min(100, Math.round((t.usage.contextTokens / t.usage.contextWindow) * 100)) : undefined);

export function ContextPill({ thread, model, still }: { thread: Thread; model?: string; /** A session of another computer: what it says is shown, and nothing opens. */ still?: boolean }) {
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
      {(close) => <ContextPop thread={thread} model={model} from={info} close={close} />}
    </Pop>
    </span>
  );
}

function ContextPop({ thread, model, from, close }: { thread: Thread; model?: string; /** What was asked for before it opened. */ from: SessionInfo | null; close: () => void }) {
  const [read, setInfo] = useState<SessionInfo | null>(null);
  const info = read ?? from;
  const [asked, setAsked] = useState(from !== null);
  const providers = useEngine((s) => s.providers);
  const { compacting, compactNow } = useCompact(thread);
  const running = thread.status === "running";
  // Asked again as a turn ends while it is open: the tool counts anew then.
  useEffect(() => {
    let on = true;
    rpc("thread.info", { id: thread.id }).then((i) => on && setInfo(i), () => {}).finally(() => on && setAsked(true));
    return () => {
      on = false;
    };
  }, [thread.id, running]);
  // Until the tool's own answer is in, and when it has none: the total the session carries, with no parts made up for it.
  const use: ContextUse = info?.context ?? { used: thread.usage.contextTokens ?? 0, max: thread.usage.contextWindow ?? 0, parts: [] };
  const { rows, known, free, pct } = contextRows(use);
  // The row says where it compacts once it can be picked there.
  const pick = info?.compactPick;
  const auto = pick ? undefined : compactsWords(use);
  const width = (n: number) => (use.max > 0 ? `${Math.min(100, (n / use.max) * 100)}%` : "0%");
  return (
    <>
      <PopTitle end={`${pct}%`}>Context</PopTitle>
      <PopSay>{[`${compact(use.used)} of ${compact(use.max)}`, model ? modelLabel(model, providers) : info?.tool].filter(Boolean).join(" · ")}</PopSay>
      <div className="lc-ctxpop-bar" role="img" aria-label={rows.map((r) => `${r.name} ${compact(r.tokens)}`).join(", ")}>
        {rows.map((r) => (
          <i key={r.key} data-k={r.key} style={{ width: width(r.tokens) }} />
        ))}
      </div>
      {rows.map((r) => (
        <PopFact key={r.key} name={r.name} value={compact(r.tokens)} title={r.of?.map((s) => `${s.name}  ${compact(s.tokens)}`).join("\n")} mark={<i className="lc-ctxpop-k" data-k={r.key} aria-hidden />} />
      ))}
      <PopFact name="Free" value={compact(free)} mark={<i className="lc-ctxpop-k" data-k="free" aria-hidden />} />
      {!known && asked && <MenuFoot>{info?.tool ?? "The tool"} gives the total, not what fills it.</MenuFoot>}
      {auto && <MenuFoot>{auto}</MenuFoot>}
      {(!info || compactsOn(info.provider)) && (
        <>
          <Sep />
          {pick && <CompactAt thread={thread} pick={pick} used={use.used} onInfo={setInfo} />}
          {pick?.waits && <MenuFoot>Changes once its background work ends.</MenuFoot>}
          <Row title="Compact now" note={compactNote({ running, used: use.used })} keepNote={Boolean(info) && (running || use.used <= 0)} disabled={running || compacting || !info || use.used <= 0} onPick={() => (compactNow(), close())} />
        </>
      )}
      <EffortMoved thread={thread} />
    </>
  );
}

/** Where the session's tool sums up older messages by itself, picked for every session on its model (thread.compactAt). No icon on it or on Compact now under it: the value is what the row is for, and it needs that room. */
function CompactAt({ thread, pick, used, onInfo }: { thread: Thread; pick: CompactPick; used: number; onInfo: (i: SessionInfo) => void }) {
  const said = pick.at !== undefined ? compact(pick.at) : pick.auto ? `Auto, at ${compact(pick.auto.at)}` : "Auto";
  const put = (at: number | null) => void rpc("thread.compactAt", { id: thread.id, at }).then(onInfo, (e: Error) => void toast.error(e.message));
  return (
    <SubMenu title="Auto-compact" value={said} note="For every session on this model" label={`Auto-compact at: ${said}. Change it`}>
      {(done) => (
        <>
          {compactMenu(pick, used).map((c) => (
            <Row key={c.at ?? "auto"} title={c.at === undefined ? "Auto" : compact(c.at)} note={c.now ? "Would compact now" : c.unfit ? "Doesn't fit this model now" : undefined} keepNote={c.now || c.unfit} end={c.at === undefined && c.size !== undefined ? compact(c.size) : undefined} on={c.on} first={c.on} disabled={c.off} onPick={() => (done(), c.on || put(c.at ?? null))} />
          ))}
          <MenuFoot>Lower uses less of your limits, but sums up older messages sooner.</MenuFoot>
        </>
      )}
    </SubMenu>
  );
}
