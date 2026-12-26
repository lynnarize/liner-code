/*
  The context pill under a session's message box and what it opens: how full the context is, what fills it, where the tool compacts
  by itself, Compact now, and the session's spend limit. The figures are the tool's (thread.info), summed into four parts (context-use.ts); a part's
  tip has each source in it with its own. The pill is there once the tool has said both how much is used and how much there is; from three
  quarters it is amber and says so in words.
*/
import { useEffect, useState, type CSSProperties, type SyntheticEvent } from "react";
import type { ContextUse, SessionInfo, Thread } from "@contracts";
import { rpc } from "./engine";
import { compact, modelLabel } from "./model";
import { compactsOn, contextWarns } from "./composer-rules";
import { compactNote, compactsWords, contextRows } from "./context-use";
import { EffortMoved, SpendLimit, useCompact } from "./DetailsParts";
import { useEngine } from "./engine";
import { I } from "./icons";
import { MenuFoot, Pop, PopFact, PopSay, PopTitle, Row, Sep } from "./ui";

/** How full, as the thread itself carries it, in percent; undefined until the tool has said. */
export const contextPct = (t: Pick<Thread, "usage">) => (t.usage.contextTokens && t.usage.contextWindow ? Math.min(100, Math.round((t.usage.contextTokens / t.usage.contextWindow) * 100)) : undefined);

export function ContextPill({ thread, model, still }: { thread: Thread; model?: string; /** A session of another computer: what it says is shown, and nothing opens. */ still?: boolean }) {
  const pct = contextPct(thread);
  // Asked for as the pointer or the keyboard reaches it, so what it opens is whole from the first frame and doesn't grow under your eyes.
  const [info, setInfo] = useState<SessionInfo | null>(null);
  const ask = (e: SyntheticEvent) => void (e.currentTarget.contains(e.target as Node) && rpc("thread.info", { id: thread.id }).then(setInfo, () => {}));
  if (pct === undefined) return null;
  const warn = contextWarns(pct);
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
  const auto = compactsWords(use);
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
          <Row title="Compact now" icon={<I.shrink size={16} />} note={compactNote({ running, used: use.used })} keepNote={Boolean(info) && (running || use.used <= 0)} disabled={running || compacting || !info || use.used <= 0} onPick={() => (compactNow(), close())} />
        </>
      )}
      {/* What the session may spend, beside what it has used of its context; one on a server is that server's to say. */}
      {!thread.lives && (
        <>
          <Sep />
          <SpendLimit thread={thread} />
        </>
      )}
      <EffortMoved thread={thread} />
    </>
  );
}
