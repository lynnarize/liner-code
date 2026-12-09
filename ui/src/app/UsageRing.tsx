/*
  The usage ring in the message box, beside who works on it (board Approve, 2026-11-26), and since 2026-12-07 a bare ring
  (board "Plan ring and speed", approved: "remove the percentage and only ring fill, show a mini pop-up when opened first
  before the full canvas"). Its fill is the chosen tool's busiest plan window right now, amber from 80%; its tooltip says it
  in words ("Claude Code: 38% of the 5-hour limit used"). It follows the tool picked in the box, and isn't there when that
  tool reports no limit (an API key, the Demo). The numbers are EngineState.limits, which the engine keeps as each tool
  reports them. Pressed, it opens a small pop-up of the plan's windows, one line each that never wraps (the owner's note:
  "more compact, don't let text become 2 rows"), with Usage and cost at its head for the whole page.
*/
import { useEffect, useState } from "react";
import type { LimitWindow, ToolLimits } from "@contracts";
import { useEngine } from "./engine";
import { I } from "./icons";
import { clock } from "./model";
import { Pop, Sep } from "./ui";
import { LIMIT_HIGH, limitsFor, ringOf, usedNow } from "./worklists-logic";
import "./usage-ring.css";

export function UsageRing({ model }: { model?: string }) {
  const limits = useEngine((s) => s.limits);
  // A window's reset passing empties it: the ring looks again now and then, not on every render.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const ring = model ? ringOf(limits, model, now) : null;
  const tool = model ? limitsFor(limits, model) : undefined;
  if (!ring || !tool) return null;
  return (
    <Pop label={`${ring.tip}. Plan limits`} tip={ring.tip} side="top" align="end" width={320} triggerClass="lc-uring" triggerAttrs={{ "data-high": ring.high || undefined }} trigger={<RingMark pct={ring.pct} />}>
      {(close) => <LimitsPop tool={tool} now={now} close={close} />}
    </Pop>
  );
}

/** The ring itself: the fill of the busiest window over a faint track, its colour the button's (amber when high). */
export function RingMark({ pct }: { pct: number }) {
  const r = 5.5;
  const c = 2 * Math.PI * r;
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden>
      <circle cx="7" cy="7" r={r} fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.75" />
      {pct > 0 && <circle cx="7" cy="7" r={r} fill="none" stroke="currentColor" strokeWidth="1.75" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} strokeLinecap="round" transform="rotate(-90 7 7)" />}
    </svg>
  );
}

/** A window's name for one short line: "5-hour window" says "5-hour", "Weekly, Opus" says "Weekly · Opus". */
export const windowName = (w: LimitWindow) => w.label.replace(/ window$/i, "").replace(/, /g, " · ");

/** The plan's windows: its tool and plan, Usage and cost, then a line for each (name, reset, bar of dots, share). No foot. */
export function LimitsPop({ tool, now, close }: { tool: ToolLimits; now: number; close: () => void }) {
  return (
    <div className="lc-lim">
      <div className="lc-lim-head">
        <span className="lc-lim-tool">{tool.label}</span>
        {tool.plan && <span className="lc-lim-plan">{tool.plan}</span>}
        <span className="lc-grow" />
        <button type="button" className="lc-lim-more l-focus" onClick={() => (close(), window.dispatchEvent(new CustomEvent("lc:usage")))}>
          Usage and cost
          <I.chevR size={12} />
        </button>
      </div>
      <Sep />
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
    </div>
  );
}
