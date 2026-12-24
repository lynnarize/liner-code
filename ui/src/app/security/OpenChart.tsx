/*
  The Overview's small line of open problems over the period (board A, beside the four counts): what was open at the end
  of each day as a stepped line in the second ink over a grey wash, a hairline under it, a dot at today's end, and a small
  dot under each day a scan ran. No axis and no dates: the caption under it says the period and the trend. Point at a day
  (or focus it and use the arrow keys) to read it: how many were open, the date, and what happened that day. Drawn at its
  box's own width, so 7, 30 and 90 days all fit. It was the big day-by-day chart until plain words (2026-12-02).
*/
import { useLayoutEffect, useRef, useState } from "react";
import type { OverviewDay, ScanRecord } from "@contracts";
import { scanName } from "@contracts";
import { plural } from "../model";
import { locale } from "../lang.ts";

const H = 58;
const TOP = 8;
const BASE = 50;
const AXIS = 52.5;
const DOTS = 56;

const dateOf = (at: number) => new Date(at).toLocaleDateString(locale("en-GB"), { day: "numeric", month: "short" });

/**
  A scan in a few words, for the readout: "Full scan: 2 new problems", "Quick checks: Nothing new", "Branch scan · main is
  reading". New problems (counts.fresh), as the scan's own screen and the sidebar count them: what was open already isn't news.
*/
export function scanSentence(s: ScanRecord | undefined) {
  if (!s) return "A scan ran";
  if (s.state === "running" || s.state === "asking") return `${scanName(s)} is reading`;
  return `${scanName(s)}: ${s.counts.fresh ? plural(s.counts.fresh, "new problem") : "Nothing new"}`;
}

/**
  What happened on a day, a line each. A day with no scan still says what was new (`fresh`: found for the first time or come
  back after a fix, as a scan's own count reads; `found` from an engine before it), so nothing that came back goes unsaid.
*/
function happened(d: OverviewDay, scans: ScanRecord[]) {
  const lines = d.scans.map((id) => scanSentence(scans.find((s) => s.id === id)));
  const fresh = d.fresh ?? d.found;
  if (!d.scans.length && fresh) lines.push(plural(fresh, "new problem"));
  if (d.fixed) lines.push(`${d.fixed} fixed`);
  if (d.dismissed) lines.push(`${d.dismissed} marked not a problem`);
  return lines;
}

export function OpenChart({ series, scans }: { series: OverviewDay[]; scans: ScanRecord[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(344);
  const [active, setActive] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setW(Math.max(160, Math.round(el.clientWidth)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = Math.max(1, series.length);
  const step = w / n;
  const max = Math.max(1, ...series.map((d) => d.open));
  const y = (v: number) => BASE - (v / max) * (BASE - TOP);
  const xs = (i: number) => i * step;
  const mid = (i: number) => (i + 0.5) * step;

  let line = series.length ? `M0 ${y(series[0].open).toFixed(1)}` : `M0 ${BASE}`;
  series.forEach((d, i) => {
    line += `H${xs(i + 1).toFixed(1)}`;
    const next = series[i + 1];
    if (next && next.open !== d.open) line += `V${y(next.open).toFixed(1)}`;
  });
  if (!series.length) line += `H${w}`;
  const area = `${line}V${AXIS - 0.5}H0Z`;
  const last = series[series.length - 1]?.open ?? 0;
  const most = Math.max(0, ...series.map((d) => d.open));

  const day = active === null ? null : series[active];
  const said = day ? happened(day, scans) : [];
  const readout = day ? `${day.open} open, ${dateOf(day.at)}${said.length ? `. ${said.join(". ")}` : ""}` : "";
  const label = `Open problems on each of the last ${plural(n, "day")}: ${last} open today, ${most} at most.`;

  return (
    <div className="lo-spark" ref={box}>
      <svg viewBox={`0 0 ${w} ${H}`} width={w} height={H} role="img" aria-label={label}>
        <path className="lo-sp-ar" d={area} />
        <path className="lo-sp-ln" d={line} />
        <path className="lo-sp-ax" d={`M0 ${AXIS}H${w}`} />
        <circle className="lo-sp-end" cx={w - 3} cy={y(last)} r={2.5} />
        {series.map((d, i) => d.scans.length > 0 && <circle key={d.day} className="lo-sp-sc" cx={mid(i)} cy={DOTS} r={1.4} />)}
      </svg>
      <div
        className="lo-days l-focus"
        style={{ left: 0, top: 0, width: w, height: H }}
        tabIndex={0}
        role="group"
        aria-label="Read the line day by day with the arrow keys"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setActive(Math.min(n - 1, Math.max(0, Math.floor((e.clientX - r.left) / step))));
        }}
        onMouseLeave={(e) => document.activeElement !== e.currentTarget && setActive(null)}
        onFocus={() => setActive((a) => a ?? n - 1)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          const go = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : e.key === "Home" ? -n : e.key === "End" ? n : 0;
          if (!go) return;
          e.preventDefault();
          setActive((a) => Math.min(n - 1, Math.max(0, (a ?? n - 1) + go)));
        }}
      >
        {day && active !== null && (
          <>
            <span className="lo-day-at" style={{ left: mid(active) }} />
            <span className="lo-day-dot" style={{ left: mid(active), top: y(day.open) }} />
            <span className="lo-tip" data-side={mid(active) > w / 2 ? "left" : "right"} style={{ left: mid(active) }}>
              <b>{day.open} open</b>
              <span>{dateOf(day.at)}</span>
              {said.map((s) => (
                <span key={s}>{s}</span>
              ))}
            </span>
          </>
        )}
      </div>
      <span className="l-sr-only" aria-live="polite">
        {readout}
      </span>
    </div>
  );
}
