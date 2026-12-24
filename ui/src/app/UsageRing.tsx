/*
  Plan usage in the rail (Rail.tsx), between Inbox and you: a small pie in the icons' own line, filled as far as the busiest
  plan window across every tool that reports limits; its name says it in words ("Claude Code: 38% of the 5-hour limit used").
  In the icons' ink, with colour only from 80% (warn) and for a limit used up. It isn't there while no tool reports a limit (API
  keys alone, the Demo). The numbers are EngineState.limits, which the engine keeps as each tool reports them. Pressed, it opens
  a small pop-up: a group for each tool under its logo, name and plan, its windows one line each that never wraps (the name, a
  bar, the share used and when it resets), then today's and this month's spend (of the monthly budget, when one is set, as the
  Usage page reads them), and the way to that page, beside what your bots do as a plan nears its limit (usage-words.ts).
*/
import { useEffect, useState } from "react";
import type { LimitWindow, ToolLimits } from "@contracts";
import { rpc, useEngine } from "./engine";
import { I, ModelMark } from "./icons";
import { tr } from "./lang.ts";
import { clock, markOf, money } from "./model";
import { Pop } from "./ui";
import { botsAtLine } from "./usage-words";
import { footRing, limitLevel, usedNow } from "./worklists-logic";
import "./usage-ring.css";

export function RailUsage() {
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
    <Pop label={`Plan usage. ${ring.tip}`} side="right" width={312} triggerClass="lc-rail-b lc-uring" triggerAttrs={{ "data-name": ring.tip, "data-level": limitLevel(ring.pct) }} trigger={<UsagePie pct={ring.pct} />}>
      {(close) => <UsagePop limits={limits} now={now} close={close} />}
    </Pop>
  );
}

/** The busiest window's share, as your menu says it ("62%"); nothing when no tool reports one. */
export const usageNow = (limits: ToolLimits[]) => {
  const ring = footRing(limits, Date.now());
  return ring ? `${ring.pct}%` : undefined;
};

/**
  The pie, drawn as its neighbours are on their 256 grid: their circle at their line (radius 96, 16 thick), and inside it a
  slice as large as the share used, from 12 o'clock clockwise. Its size is the rail's (rail.css), as every icon's there.
*/
export function UsagePie({ pct }: { pct: number }) {
  const r = 64;
  const share = Math.max(0, Math.min(100, pct)) / 100;
  const turn = share * 2 * Math.PI;
  const slice = `M 128 128 V ${128 - r} A ${r} ${r} 0 ${share > 0.5 ? 1 : 0} 1 ${+(128 + r * Math.sin(turn)).toFixed(2)} ${+(128 - r * Math.cos(turn)).toFixed(2)} Z`;
  return (
    <svg width={20} height={20} viewBox="0 0 256 256" fill="currentColor" aria-hidden className="lc-uring-mark">
      <circle cx="128" cy="128" r="96" fill="none" stroke="currentColor" strokeWidth="16" />
      {share >= 1 ? <circle className="lc-uring-arc" cx="128" cy="128" r={r} /> : share > 0 && <path className="lc-uring-arc" d={slice} />}
    </svg>
  );
}

/** A window's name for one short line: "5-hour window" says "5-hour", "Weekly, Opus" says "Weekly · Opus". */
export const windowName = (w: LimitWindow) => tr(w.label, "LimitWindow.label").replace(/ window$/i, "").replace(/, /g, " · ");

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

/** The pop-up: a group for every tool under its logo, name and plan, then the two spend facts and the way to the page. */
function UsagePop({ limits, now, close }: { limits: ToolLimits[]; now: number; close: () => void }) {
  const spend = useSpend();
  const budget = useEngine((s) => s.settings.budgetUsd ?? 0);
  const bots = useEngine((s) => botsAtLine({ bots: s.bots, limits, providers: s.providers, backup: s.settings.botBackup }, now));
  return (
    <div className="lc-lim">
      <div className="lc-lim-head">
        <b className="lc-lim-title">Plan usage</b>
        <span className="lc-grow" />
        <span className="lc-lim-zone">Resets shown in your time</span>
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
      <div className="lc-lim-foot">
        {bots ? <span className="lc-lim-bots">{bots}</span> : <span className="lc-grow" />}
        <button type="button" className="lc-lim-more l-focus" onClick={() => (close(), window.dispatchEvent(new CustomEvent("lc:usage")))}>
          Usage and cost
          <I.chevR size={12} />
        </button>
      </div>
    </div>
  );
}

/** A tool's windows, a line each: its name, a solid bar, the share used and when it resets, amber from 80% and red when used up. */
export function LimitLines({ tool, now }: { tool: ToolLimits; now: number }) {
  return (
    <>
      {tool.windows.map((w) => {
        const used = Math.round(usedNow(w, now));
        const reset = w.resetsAt !== undefined && w.resetsAt <= now;
        return (
          <div key={w.label} className="lc-lim-w" data-level={limitLevel(used)} title={w.resetsAt === undefined ? undefined : reset ? "Reset already: it shows again as the tool next reports it" : `Resets ${clock(w.resetsAt, now)}`}>
            <span className="lc-lim-n">{windowName(w)}</span>
            <span className="lc-lim-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={used} aria-label={`${tool.label}, ${w.label}`}>
              <span style={{ width: `${used}%` }} />
            </span>
            <span className="lc-lim-p">{used}%</span>
            <span className="lc-lim-r">{w.resetsAt !== undefined && !reset ? clock(w.resetsAt, now) : ""}</span>
          </div>
        );
      })}
    </>
  );
}
