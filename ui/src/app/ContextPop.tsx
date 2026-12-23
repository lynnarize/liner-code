/*
  The context pill under a session's message box and what it opens: how full the context is, what fills it, where the tool compacts
  by itself, and Compact now. The figures are the tool's (thread.info), summed into four parts (context-use.ts); the session details
  card has each source on its own. The pill is there once the tool has said both how much is used and how much there is; from three
  quarters it is amber and says so in words.
*/
import { useEffect, useState, type CSSProperties, type SyntheticEvent } from "react";
import type { ContextUse, SessionInfo, Thread } from "@contracts";
import { rpc } from "./engine";
import { compact, modelLabel } from "./model";
import { compactsOn, contextWarns } from "./composer-rules";
import { compactNote, compactsWords, contextRows } from "./context-use";
import { useCompact } from "./DetailsParts";
import { useEngine } from "./engine";
import { Pop } from "./ui";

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
    <Pop label={`${said}. What fills it, and Compact now`} tip={`${compact(thread.usage.contextTokens!)} of ${compact(thread.usage.contextWindow!)} tokens in the context`} side="top" align="end" width={330} triggerClass="lc-under-u lc-under-b lc-ctxp-b" triggerAttrs={{ "data-warn": warn ? "" : undefined }} trigger={face}>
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
    <div className="lc-ctxpop">
      <div className="lc-ctxpop-h">
        <b>Context</b>
        <span className="lc-grow" />
        <span className="lc-ctxpop-big l-num">{pct}%</span>
      </div>
      <div className="lc-ctxpop-s">
        <span className="l-num">
          {compact(use.used)} of {compact(use.max)} used
        </span>
        <span className="lc-grow" />
        <span>{[info?.tool, model && modelLabel(model, providers)].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="lc-ctxpop-bar" role="img" aria-label={rows.map((r) => `${r.name} ${compact(r.tokens)}`).join(", ")}>
        {rows.map((r) => (
          <i key={r.key} data-k={r.key} style={{ width: width(r.tokens) }} />
        ))}
      </div>
      <div className="lc-ctxpop-rows">
        {rows.map((r) => (
          <div key={r.key} className="lc-ctxpop-r" title={r.of}>
            <i data-k={r.key} aria-hidden />
            <span>{r.name}</span>
            <span className="lc-grow" />
            <em className="l-num">{compact(r.tokens)}</em>
          </div>
        ))}
        <div className="lc-ctxpop-r">
          <i data-k="free" aria-hidden />
          <span>Free</span>
          <span className="lc-grow" />
          <em className="l-num">{compact(free)}</em>
        </div>
      </div>
      {!known && asked && <p className="lc-ctxpop-n">{info?.tool ?? "The tool"} gives the total, not what fills it.</p>}
      {auto && <div className="lc-ctxpop-auto">{auto}</div>}
      {(!info || compactsOn(info.provider)) && (
        <div className="lc-ctxpop-act">
          <span>{compactNote({ running, used: use.used })}</span>
          <span className="lc-grow" />
          <button type="button" className="lc-btn l-focus" data-kind="accent" disabled={running || compacting || !info || use.used <= 0} onClick={() => (compactNow(), close())}>
            Compact now
          </button>
        </div>
      )}
    </div>
  );
}
