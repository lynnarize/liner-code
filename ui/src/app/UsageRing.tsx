/*
  The usage ring at the sidebar's foot (board Foot, "After", approved 2026-12-11; before that it sat in the message box, a
  bare ring since board "Plan ring and speed"). Its fill is the busiest plan window right now across every tool that
  reports limits, amber from 80%; its tooltip says it in words ("Claude Code: 38% of the 5-hour limit used"). It isn't
  there while no tool reports a limit (API keys alone, the Demo). The numbers are EngineState.limits, which the engine
  keeps as each tool reports them. Pressed, it opens a small pop-up: Usage and cost with Open the page, today's and this
  month's spend (of the monthly budget, when one is set, as the Usage page reads them), then each tool's windows, one
  line each that never wraps (the owner's note: "more compact, don't let text become 2 rows").
*/
import { useEffect, useState } from "react";
import type { LimitWindow, ToolLimits } from "@contracts";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { clock, money } from "./model";
import { Pop } from "./ui";
import { footRing, LIMIT_HIGH, usedNow } from "./worklists-logic";
import "./usage-ring.css";

export function FootUsage() {
  const limits = useEngine((s) => s.limits);
  // A window's reset passing empties it: the ring looks again now and then, not on every render.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const ring = footRing(limits, now);
  if (!ring) return null;
  return (
    <Pop label={`Usage and cost. ${ring.tip}`} tip={ring.tip} side="top" align="start" width={300} triggerClass="lc-ib lc-sb-fi lc-uring" triggerAttrs={{ "data-high": ring.high || undefined }} trigger={<RingMark pct={ring.pct} size={15} />}>
      {(close) => <UsagePop limits={limits} now={now} close={close} />}
    </Pop>
  );
}

/** The ring itself: the fill of the busiest window over a faint track, its colour the button's (amber when high). */
export function RingMark({ pct, size = 14 }: { pct: number; size?: number }) {
  const r = 5.5;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden>
      <circle cx="7" cy="7" r={r} fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.75" />
      {pct > 0 && <circle cx="7" cy="7" r={r} fill="none" stroke="currentColor" strokeWidth="1.75" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} strokeLinecap="round" transform="rotate(-90 7 7)" />}
    </svg>
  );
}

/** A window's name for one short line: "5-hour window" says "5-hour", "Weekly, Opus" says "Weekly · Opus". */
export const windowName = (w: LimitWindow) => w.label.replace(/ window$/i, "").replace(/, /g, " · ");

/** Today's and this month's spend, as the Usage page reads them (usage.summary, whole local days from midnight). */
function useSpend() {
  const [spend, setSpend] = useState<{ today: number; month: number } | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([rpc("usage.summary", { days: 1 }), rpc("usage.summary", { days: new Date().getDate() })]).then(
      ([d, m]) => live && setSpend({ today: d.totals.costUsd, month: m.totals.costUsd }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return spend;
}

/** The pop-up: its head with Open the page, the two spend tiles, then every tool's windows under its name and plan. */
function UsagePop({ limits, now, close }: { limits: ToolLimits[]; now: number; close: () => void }) {
  const spend = useSpend();
  const budget = useEngine((s) => s.settings.budgetUsd ?? 0);
  return (
    <div className="lc-lim">
      <div className="lc-lim-head">
        <b className="lc-lim-title">Usage and cost</b>
        <span className="lc-grow" />
        <button type="button" className="lc-lim-more l-focus" onClick={() => (close(), window.dispatchEvent(new CustomEvent("lc:usage")))}>
          Open the page
          <I.chevR size={12} />
        </button>
      </div>
      <div className="lc-lim-spend">
        <span className="lc-lim-tile">
          <small>Today</small>
          <b>{spend ? money(spend.today) : "…"}</b>
        </span>
        <span className="lc-lim-tile">
          <small>This month</small>
          <span>
            <b>{spend ? money(spend.month) : "…"}</b>
            {budget > 0 && <small> of {money(budget)}</small>}
          </span>
        </span>
      </div>
      {limits.filter((t) => t.windows.length > 0).map((tool) => (
        <div key={`${tool.provider}:${tool.models ?? ""}`} className="lc-lim-group">
          <div className="lc-lim-toolrow">
            <span className="lc-lim-tool">{tool.label}</span>
            {tool.plan && <span className="lc-lim-plan">{tool.plan}</span>}
          </div>
          <LimitLines tool={tool} now={now} />
        </div>
      ))}
    </div>
  );
}

/** A tool's windows, a line each: its name, when it resets, a bar of dots and the share used, amber from 80%. */
export function LimitLines({ tool, now }: { tool: ToolLimits; now: number }) {
  return (
    <>
      {tool.windows.map((w) => {
        const used = Math.round(usedNow(w, now));
        const reset = w.resetsAt !== undefined && w.resetsAt <= now;
        return (
          <div key={w.label} className="lc-lim-w" data-high={used >= LIMIT_HIGH || undefined} title={w.resetsAt === undefined ? undefined : reset ? "Reset already: it shows again as the tool next reports it" : `Resets ${clock(w.resetsAt, now)}`}>
            <span className="lc-lim-n">{windowName(w)}</span>
            {w.resetsAt !== undefined && !reset && <span className="lc-lim-r">{clock(w.resetsAt, now)}</span>}
            <span className="lc-grow" />
            <span className="lc-dotbar lc-lim-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={used} aria-label={`${tool.label}, ${w.label}`}>
              <span style={{ width: `${used}%` }} />
            </span>
            <span className="lc-lim-p">{used}%</span>
          </div>
        );
      })}
    </>
  );
}
