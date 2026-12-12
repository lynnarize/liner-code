/*
  The usage ring at the sidebar's foot (board Foot, "After", approved 2026-12-11; before that it sat in the message box, a
  bare ring since board "Plan ring and speed"). Its arc is the busiest plan window right now across every tool that
  reports limits; its tooltip says it in words ("Claude Code: 38% of the 5-hour limit used"). It stands between Inbox and
  Settings as their equal (2026-12-12): the same 28 button, the same 16 box and Phosphor's own line, their ink at rest,
  with colour only for warn (from 80%) and a limit used up. It isn't there while no tool reports a limit (API keys alone,
  the Demo). The numbers are EngineState.limits, which the engine keeps as each tool reports them. Pressed, it opens a
  small pop-up: Usage and cost with Open the page, today's and this month's spend as two facts, a name over its figure
  (of the monthly budget, when one is set, as the Usage page reads them), then a group for each tool under its logo, name
  and plan, its windows one line each that never wraps (the owner's note: "more compact, don't let text become 2 rows").
*/
import { useEffect, useState } from "react";
import type { LimitWindow, ToolLimits } from "@contracts";
import { rpc, useEngine } from "./engine";
import { I, ModelMark, PH_LINE } from "./icons";
import { clock, markOf, money } from "./model";
import { Pop } from "./ui";
import { footRing, limitLevel, usedNow } from "./worklists-logic";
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
    <Pop label={`Usage and cost. ${ring.tip}`} tip={ring.tip} side="top" align="start" width={300} triggerClass="lc-ib lc-sb-fi lc-uring" triggerAttrs={{ "data-level": limitLevel(ring.pct) }} trigger={<RingMark pct={ring.pct} size={16} />}>
      {(close) => <UsagePop limits={limits} now={now} close={close} />}
    </Pop>
  );
}

/**
  The ring itself, drawn as its neighbours are: Phosphor's circle (radius 6 on the 16 grid) at Phosphor's line, a faint
  full track and over it one solid arc for the share used, from 12 o'clock clockwise with round ends. Both are the button's
  ink; only the arc takes the warn or limit colour (usage-ring.css). An arc path, so nothing in it is dashed.
*/
export function RingMark({ pct, size = 16 }: { pct: number; size?: number }) {
  const r = 6;
  const share = Math.max(0, Math.min(100, pct)) / 100;
  const turn = share * 2 * Math.PI;
  const arc = `M 8 ${8 - r} A ${r} ${r} 0 ${share > 0.5 ? 1 : 0} 1 ${+(8 + r * Math.sin(turn)).toFixed(3)} ${+(8 - r * Math.cos(turn)).toFixed(3)}`;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={PH_LINE} strokeLinecap="round" aria-hidden className="lc-uring-mark">
      <circle className="lc-uring-track" cx="8" cy="8" r={r} />
      {share >= 1 ? <circle className="lc-uring-arc" cx="8" cy="8" r={r} /> : share > 0 && <path className="lc-uring-arc" d={arc} />}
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

/** The pop-up: its head with Open the page, the two spend facts, then a group for every tool under its logo, name and plan. */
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
        <div className="lc-lim-fact">
          <span className="lc-lim-fn">Today</span>
          <b className="lc-lim-fv">{spend ? money(spend.today) : "…"}</b>
        </div>
        <div className="lc-lim-fact">
          <span className="lc-lim-fn">This month</span>
          <span className="lc-lim-fv">
            <b>{spend ? money(spend.month) : "…"}</b>
            {budget > 0 && <small> of {money(budget)}</small>}
          </span>
        </div>
      </div>
      {limits.filter((t) => t.windows.length > 0).map((tool) => (
        <section key={`${tool.provider}:${tool.models ?? ""}`} className="lc-lim-group" aria-label={tool.plan ? `${tool.label}, ${tool.plan}` : tool.label}>
          <div className="lc-lim-toolrow">
            <ModelMark kind={markOf(`${tool.provider}:`)} size={16} />
            <span className="lc-lim-tool">{tool.label}</span>
            {tool.plan && (
              <span className="lc-chip lc-lim-plan" data-size="sm">
                {tool.plan}
              </span>
            )}
          </div>
          <LimitLines tool={tool} now={now} />
        </section>
      ))}
    </div>
  );
}

/** A tool's windows, a line each: its name, when it resets, a solid bar and the share used, amber from 80% and red when used up. */
export function LimitLines({ tool, now }: { tool: ToolLimits; now: number }) {
  return (
    <>
      {tool.windows.map((w) => {
        const used = Math.round(usedNow(w, now));
        const reset = w.resetsAt !== undefined && w.resetsAt <= now;
        return (
          <div key={w.label} className="lc-lim-w" data-level={limitLevel(used)} title={w.resetsAt === undefined ? undefined : reset ? "Reset already: it shows again as the tool next reports it" : `Resets ${clock(w.resetsAt, now)}`}>
            <span className="lc-lim-n">{windowName(w)}</span>
            {w.resetsAt !== undefined && !reset && <span className="lc-lim-r">{clock(w.resetsAt, now)}</span>}
            <span className="lc-grow" />
            <span className="lc-lim-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={used} aria-label={`${tool.label}, ${w.label}`}>
              <span style={{ width: `${used}%` }} />
            </span>
            <span className="lc-lim-p">{used}%</span>
          </div>
        );
      })}
    </>
  );
}
