/*
  Usage and cost on one page: what the period came to, day by day and by model, where it went, what each plan has left, and three small
  facts. Numbers come from each turn's own report, so they are estimates at API prices, not your bill. A period in which no turn said a
  cost ran on plans alone and is counted in tokens throughout: one page never mixes the two (usage-page.ts). Its sheet is usage.css.
*/
import { type CSSProperties, Fragment, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ToolLimits, UsageSummary } from "@contracts";
import { READS_GO_KEY } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { rpc, useEngine } from "./engine";
import { I, ModelMark } from "./icons";
import { dollars, markOf, money, plural } from "./model";
import { LookAgain, Num, ShowSidebar } from "./ui";
import { orList } from "./list-words";
import { inkOn, type Paint, paintsFor, REST } from "./usage-colours";
import { amount, axisOf, cents, chartWords, type Day, dayLines, daysOf, dayTipAt, foldRows, goneOf, inUnit, mixedOf, type Part, percent, type Period, periodWords, planOf, plansWords, resetWords, rounded, rowsOf, sharesOf, tickWords, turnWords, type Unit, unitOf, type UseRow, usersWords, whereWords, type Who, windowWords } from "./usage-page";
import { limitLevel, usedNow } from "./worklists-logic";
import "./usage.css";

/** A colour for either look, and what is written on it: usage.css (.lc-ug-p) takes the ones of the look the app is in. */
const painted = (p: Paint) => ({ "--cl": p.light, "--cd": p.dark, "--ol": inkOn(p.light), "--od": inkOn(p.dark) }) as CSSProperties;

export function Usage({ sidebar, onSidebar }: { sidebar: boolean; onSidebar: () => void }) {
  const [days, setDays] = useState<Period>("month");
  // A period's numbers are kept with the period they are of, so no word of the new one stands over the old one's while it is read.
  const [data, setData] = useState<{ of: Period; sum: UsageSummary } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const threads = useEngine((s) => s.threads.length);
  const n = days === "month" ? new Date().getDate() : Number(days);

  useEffect(() => {
    let live = true;
    setFailed(null);
    // Whole local days from midnight, so 'This month' (n = today's date) starts on the 1st.
    rpc("usage.summary", { days: n })
      .then((sum) => live && setData({ of: days, sum }))
      .catch((e) => live && (setData(null), setFailed(e instanceof Error ? e.message : String(e))));
    return () => {
      live = false;
    };
  }, [n, days, threads, again]);

  // The window come back to after a while: read again, as opening the page does.
  useEffect(() => {
    const back = () => setAgain((x) => x + 1);
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, []);

  return (
    <div className="lc-usage">
      <header className="lc-top" data-drag>
        {!sidebar && (
          <ShowSidebar onShow={onSidebar} />
        )}
        <h1 className="lc-title">Usage</h1>
        <Segmented
          size="sm"
          value={days}
          onValueChange={setDays}
          options={[
            { value: "month", label: "This month" },
            { value: "7", label: "7 days" },
            { value: "30", label: "30 days" },
          ]}
          aria-label="Period"
        />
        <span className="lc-grow" data-drag />
        <span className="lc-quiet" title="Estimates at API prices, not your bill">Estimates at API prices, not your bill</span>
      </header>
      <div className="lc-usage-in">
        {/* A failed read is said, not a confident $0; the first read shimmers instead. */}
        {failed ? (
          <div className="lc-ug-failed">
            <p className="lc-sinfo-note" role="alert">{failed}</p>
            <LookAgain onLook={() => setAgain((x) => x + 1)} />
          </div>
        ) : data === null ? (
          <p className="l-shimmer lc-sinfo-note">Reading your usage</p>
        ) : null}
        {data ? <Page of={data.of} sum={data.sum} again={again} /> : failed ? <Plans again={again} /> : null}
      </div>
    </div>
  );
}

function Page({ of, sum, again }: { of: Period; sum: UsageSummary; again: number }) {
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const addons = useEngine((s) => s.addons);
  const bots = useEngine((s) => s.bots);
  const who: Who = { agents, providers, bots, addons };
  // While the page is open a model stays in the colour it was first given, whatever period puts another before it.
  const kept = useRef(new Map<string, number>());
  const { unit, shown, rest, parts, others, paints, chart, mixed } = useMemo(() => {
    const unit = unitOf(sum);
    const rows = rowsOf(sum.byModel, providers);
    const { shown, rest } = foldRows(rows);
    const { parts, rest: others } = sharesOf(rows, shown, unit);
    return { unit, shown, rest, parts, others, paints: paintsFor(shown, kept.current), chart: daysOf(sum, of, parts, unit), mixed: mixedOf(rows, unit) };
  }, [sum, of, providers]);
  const t = sum.totals;
  const empty = !t.turns && !t.tokens;
  const period = periodWords(sum.from, sum.to);
  return (
    <>
      <section className="lc-fcard lc-ug-hero" aria-label={period}>
        <div className="lc-ug-sum">
          <span className="lc-ug-when">{period}</span>
          <div className="lc-ug-big" data-long={(unit === "usd" ? money(t.costUsd) : amount(t.tokens)).length > 6 || undefined}>
            {unit === "usd" || empty ? <Num value={t.costUsd} as="money" /> : <Num value={rounded(t.tokens)} as="compact" />}
          </div>
          {empty ? (
            <p className="lc-quiet">Nothing has run in this period yet. Each turn adds its tokens and cost here.</p>
          ) : unit === "usd" ? (
            <p>{`${amount(t.tokens)} tokens in ${plural(t.turns, "turn")}`}</p>
          ) : (
            <>
              <p>{`tokens in ${plural(t.turns, "turn")}`}</p>
              <p className="lc-ug-note">These ran on a plan, so no cost was reported.</p>
            </>
          )}
          {of === "month" && <Budget spent={t.costUsd} />}
        </div>
        <Chart days={chart} unit={unit} period={period} paints={paints} />
      </section>
      <div className="lc-ug-two">
        <section className="lc-fcard lc-ug-card">
          <div className="lc-ug-h">
            <h2>Where it went</h2>
            <span>{whereWords(parts, mixed)}</span>
          </div>
          {empty ? <p className="lc-quiet lc-ug-none">No turns yet.</p> : <Where shown={shown} rest={rest} parts={parts} others={others} paints={paints} unit={unit} mixed={mixed} who={who} />}
        </section>
        <Plans again={again} />
      </div>
      {!empty && (
        <div className="lc-ug-three">
          <section className="lc-fcard lc-ug-fact">
            <p>
              <b>{percent(t.cacheShare)}</b> <span>of input came from the cache</span>
            </p>
            <span className="lc-ug-bar" aria-hidden>
              <i style={{ width: `${t.cacheShare * 100}%` }} />
            </span>
          </section>
          {t.priciest && (
            <section className="lc-fcard lc-ug-fact">
              <p>
                <b>{unit === "usd" ? cents(t.priciest.costUsd) : amount(t.priciest.tokens)}</b> <span>{turnShare(unit === "usd" ? t.priciest.costUsd / t.costUsd : t.priciest.tokens / t.tokens, unit, of)}</span>
              </p>
              <small title={turnWords(t.priciest, who)}>{turnWords(t.priciest, who)}</small>
            </section>
          )}
          {/* What a turn costs, and its tokens beside that, are of the turns that said a cost alone: one on a plan would halve the one and swell the other. */}
          {unit === "usd" && t.paid.turns > 0 && (
            <section className="lc-fcard lc-ug-fact">
              <p>
                <b>{cents(t.paid.costUsd / t.paid.turns)}</b> <span>{mixed ? "a paid turn on average" : "a turn on average"}</span>
              </p>
              <small>{`About ${amount(t.paid.tokens / t.paid.turns)} tokens each`}</small>
            </section>
          )}
          {unit === "tokens" && t.turns > 0 && (
            <section className="lc-fcard lc-ug-fact">
              <p>
                <b>{amount(t.tokens / t.turns)}</b> <span>tokens a turn on average</span>
              </p>
              <small>{`Over ${plural(t.turns, "turn")}`}</small>
            </section>
          )}
        </div>
      )}
    </>
  );
}

/** The dearest turn's part of the period, after its amount. */
function turnShare(share: number, unit: Unit, of: Period) {
  const p = percent(share);
  if (of === "month") return unit === "usd" ? `for one turn, ${p} of the month` : `tokens in one turn, ${p} of the month`;
  return unit === "usd" ? `for one turn, ${p} of these ${of} days` : `tokens in one turn, ${p} of ${of} days`;
}

/** The month against a budget you set: how much is gone, and where this pace ends the month. Without one, that pace and the way to set one. */
function Budget({ spent }: { spent: number }) {
  const budget = useEngine((s) => s.settings.budgetUsd ?? 0);
  const [editing, onEdit] = useState(false);
  const now = new Date();
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const pace = (spent / Math.max(1, now.getDate() - 1 + now.getHours() / 24)) * days;
  const save = (v: string) => {
    void rpc("settings.save", { budgetUsd: Math.round(dollars(v)) });
    onEdit(false);
  };
  if (editing)
    return (
      <form
        className="lc-budget-edit"
        onSubmit={(e) => {
          e.preventDefault();
          save(String(new FormData(e.currentTarget).get("b") ?? ""));
        }}
      >
        <span className="lc-quiet">A monthly budget of $</span>
        <input name="b" className="lc-input" defaultValue={budget || ""} autoFocus inputMode="decimal" placeholder="200" aria-label="Monthly budget in dollars" onKeyDown={(e) => e.key === "Escape" && onEdit(false)} />
        {budget > 0 && (
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => save("0")}>
            No budget
          </button>
        )}
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => onEdit(false)}>
          Cancel
        </button>
        <button type="submit" className="lc-btn" data-kind="ink" data-size="sm">
          Set it
        </button>
      </form>
    );
  const over = budget > 0 && pace > budget;
  return (
    <>
      {budget > 0 ? (
        <>
          {/* On a plan alone nothing is spent of it, and an empty bar would say no more than the words. */}
          {spent > 0 && (
            <span className="lc-ug-bar lc-ug-budget" data-level={over ? "limit" : undefined} role="meter" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={Math.min(spent, budget)} aria-valuetext={`${money(spent)} of ${money(budget)}`} aria-label="Spent of the monthly budget">
              <i style={{ width: `${Math.min(1, spent / budget) * 100}%` }} />
              <b style={{ left: `${Math.min(100, (now.getDate() / days) * 100)}%` }} title="Today in the month" aria-hidden />
            </span>
          )}
          <p className="lc-ug-note">
            {spent > 0 ? `of a $${budget} budget, ` : `$0 of a $${budget} budget`}
            {spent > 0 && (over ? <span className="lc-ug-over">{`on pace for ${money(pace)}, over by ${money(pace - budget)}`}</span> : `on pace for ${money(pace)}`)}
          </p>
        </>
      ) : (
        spent > 0 && <p className="lc-ug-note">{days === 31 ? `On pace for ${money(pace)} by the ${days}st` : `On pace for ${money(pace)} by the ${days}th`}</p>
      )}
      <button type="button" className="lc-btn lc-ug-set" data-kind="ghost" onClick={() => onEdit(true)}>
        {budget > 0 ? "Change the budget" : "Set a budget"}
      </button>
    </>
  );
}

/* ---------- The days ---------- */

/** The plot's height (usage.css has the same), and the gap between two parts of a day. */
const PLOT = 148;
const GAP = 1.5;

/**
  The period's days as bars stacked by model, in the order the bar under them has. A day says itself in words as it is pointed at or
  reached: the days are one stop for Tab, and the arrows walk along them.
*/
function Chart({ days, unit, period, paints }: { days: Day[]; unit: Unit; period: string; paints: Map<string, Paint> }) {
  const most = Math.max(0, ...days.map((d) => d.value));
  const axis = axisOf(most);
  const ticks = axis.map((n) => tickWords(n, axis, unit));
  const last = days.findIndex((d) => d.today);
  const top = days.findIndex((d) => most > 0 && d.value === most);
  const [on, setOn] = useState<number | null>(null);
  const [stop, setStop] = useState<number | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const at = on !== null && days[on] && !days[on].ahead ? on : null;
  // Its words stand on the window, so they go as the page under them moves.
  useEffect(() => {
    if (at === null) return;
    const go = () => setOn(null);
    window.addEventListener("scroll", go, true);
    window.addEventListener("resize", go);
    return () => (window.removeEventListener("scroll", go, true), window.removeEventListener("resize", go));
  }, [at]);
  const walk = (e: KeyboardEvent, i: number) => {
    if (e.key === "Escape" && at !== null) return e.stopPropagation(), setOn(null);
    const to = e.key === "ArrowLeft" ? i - 1 : e.key === "ArrowRight" ? i + 1 : e.key === "Home" ? 0 : e.key === "End" ? last : null;
    if (to === null) return;
    e.preventDefault();
    row.current?.querySelectorAll<HTMLElement>("[data-day]")[Math.max(0, Math.min(last, to))]?.focus();
  };
  const tab = stop !== null && stop <= last ? stop : last;
  return (
    <div className="lc-ug-chart" style={{ "--gut": `calc(${Math.max(...ticks.map((x) => x.length))}ch + 10px)` } as CSSProperties}>
      <div className="lc-ug-plot">
        {axis.map((n, i) => (
          <Fragment key={n}>
            <span className="lc-ug-line" style={{ bottom: most ? (n / most) * PLOT : 0 }} />
            <span className="lc-ug-tick" style={{ bottom: most ? (n / most) * PLOT : 0 }} aria-hidden>
              {ticks[i]}
            </span>
          </Fragment>
        ))}
        <div ref={row} className="lc-ug-days" role="group" aria-label={chartWords(days, unit, period)} onPointerLeave={() => setOn(null)}>
          {days.map((d, i) => {
            if (d.ahead) return <span key={d.day} className="lc-ug-day" data-ahead onPointerEnter={() => setOn(null)}><i className="lc-ug-stub" /></span>;
            const { head, lines } = dayLines(d, unit);
            const stack = [...d.parts.map((p) => ({ key: p.key, value: p.value, paint: paints.get(p.key) ?? REST })), ...(d.rest > 0 ? [{ key: "", value: d.rest, paint: REST }] : [])];
            return (
              <span key={d.day} className="lc-ug-day" data-day data-on={at === i || undefined} role="img" tabIndex={i === tab ? 0 : -1} aria-label={[head, ...lines].join(", ")} onPointerEnter={() => setOn(i)} onFocus={() => (setOn(i), setStop(i))} onBlur={() => setOn((x) => (x === i ? null : x))} onKeyDown={(e) => walk(e, i)}>
                <span className="lc-ug-stack">
                  {i === top && <span className="lc-ug-most">{inUnit(d.value, unit)}</span>}
                  {stack.length ? [...stack].reverse().map((p, k) => <i key={p.key} className="lc-ug-p" style={{ ...painted(p.paint), height: Math.max(1.5, (p.value / most) * PLOT - (k === stack.length - 1 ? 0 : GAP)) }} />) : <i className="lc-ug-stub" />}
                </span>
              </span>
            );
          })}
        </div>
      </div>
      <div className="lc-ug-dates" aria-hidden>
        {days.map((d, i) => d.label && (
          <span key={d.day} data-today={d.today} style={{ left: `${((i + 0.5) / days.length) * 100}%` }}>
            {d.label}
          </span>
        ))}
      </div>
      {at !== null && <DayTip key="tip" of={() => row.current?.querySelectorAll("[data-day]")[at]?.querySelector(".lc-ug-stack")} day={days[at]} unit={unit} />}
    </div>
  );
}

/** A day in words over its bar. Placed before it is drawn, and hidden from a screen reader, which hears the day's own name. */
function DayTip({ of, day, unit }: { of: () => Element | null | undefined; day: Day; unit: Unit }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const bar = of()?.getBoundingClientRect();
    const el = box.current;
    if (!bar || !el) return;
    const p = dayTipAt(bar, { width: el.offsetWidth, height: el.offsetHeight }, window.innerWidth);
    el.style.left = `${p.left}px`;
    el.style.top = `${p.top}px`;
  });
  const { head, lines } = dayLines(day, unit);
  return createPortal(
    <span ref={box} className="lc-ug-tip" aria-hidden>
      <b>{head}</b>
      {lines.map((x) => (
        <span key={x}>{x}</span>
      ))}
    </span>,
    document.body,
  );
}

/* ---------- Where it went ---------- */

function Where({ shown, rest, parts, others, paints, unit, mixed, who }: { shown: UseRow[]; rest: UseRow[]; parts: Part[]; others: { value: number; share: number }; paints: Map<string, Paint>; unit: Unit; mixed: boolean; who: Who }) {
  const [open, setOpen] = useState(false);
  const more = new Set(rest.map((r) => r.key)).size;
  const all = [...parts, ...(others.value > 0 ? [{ key: "", name: "Other models", mark: undefined, ...others }] : [])];
  const sum = (of: (r: UseRow) => number) => rest.reduce((n, r) => n + of(r), 0);
  const cost = sum((r) => r.costUsd);
  // The cache's share of several is weighed by their tokens, near enough to their input for one quiet number.
  const cached = sum((r) => r.cacheShare * r.tokens) / (sum((r) => r.tokens) || 1);
  return (
    <>
      <div className="lc-ug-split" role="img" aria-label={all.map((p) => `${p.name} ${percent(p.share)}`).join(", ")}>
        {all.map((p) => (
          <span key={p.key} className="lc-ug-p" style={{ ...painted(paints.get(p.key) ?? REST), flexGrow: p.share * 100 }} title={`${p.name}: ${inUnit(p.value, unit)}, ${percent(p.share)}`}>
            <span>
              {p.mark && <ModelMark kind={p.mark} size={14} />}
              {percent(p.share)}
            </span>
          </span>
        ))}
      </div>
      <table className="lc-ug-list">
        <colgroup>
          <col />
          <col className="lc-ug-c1" />
          <col className="lc-ug-c2" />
          <col className="lc-ug-c3" />
        </colgroup>
        <thead>
          <tr>
            <th>
              <span className="l-sr-only">Model</span>
              {/* Over the lines that say Plan, in the column with no title of its own, so it takes no line of the page. */}
              {mixed && <span className="lc-ug-plannote">Turns on a plan show tokens and no cost</span>}
            </th>
            <th>Tokens</th>
            <th>Cached</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <Line key={r.ref} r={r} paint={paints.get(r.key)} who={who} />
          ))}
          {rest.length > 0 && (
            <tr>
              <td>
                <button type="button" className="lc-ug-more l-focus" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                  <I.chevR size={14} />
                  <span>{plural(more, "more model")}</span>
                  <small>{plural(sum((r) => r.turns), "turn")}</small>
                </button>
              </td>
              <td>{amount(sum((r) => r.tokens))}</td>
              <td>{percent(cached)}</td>
              <td data-plan={!cost || undefined}>{cost ? cents(cost) : "Plan"}</td>
            </tr>
          )}
          {open && rest.map((r) => <Line key={r.ref} r={r} who={who} />)}
        </tbody>
      </table>
    </>
  );
}

/** A model in one tool. Its mark is in its colour in the bar; one from behind the last line is in grey, as its part there is. */
function Line({ r, paint, who }: { r: UseRow; paint?: Paint; who: Who }) {
  const used = usersWords(r.by, who);
  return (
    <tr title={used}>
      <td>
        <span className={paint ? "lc-ug-model lc-ug-p" : "lc-ug-model"} style={paint && painted(paint)}>
          <ModelMark kind={r.mark} size={16} />
          <span>
            {r.name}
            <small>{[r.from, plural(r.turns, "turn")].filter(Boolean).join(" · ")}</small>
          </span>
          {used && <span className="l-sr-only">{used}</span>}
        </span>
      </td>
      <td>{amount(r.tokens)}</td>
      <td>{percent(r.cacheShare)}</td>
      <td data-plan={!r.costUsd || undefined}>{r.costUsd ? cents(r.costUsd) : "Plan"}</td>
    </tr>
  );
}

/* ---------- Plans ---------- */

/**
  Each plan's windows, as the tool reports them. Opening the page asks the tools, and so does coming back to it; the engine gives the
  answer it has while that is under a minute old (api.ts usage.limits), so no tool is started again and again.
*/
function Plans({ again }: { again: number }) {
  const tools = useEngine((s) => s.limits);
  // OpenCode's and Hermes's saved Go key is another tool's sign-in: read only once you say so here or in Settings.
  const providers = useEngine((s) => s.providers);
  const goTools = providers.filter((p) => p.available && (READS_GO_KEY as readonly string[]).includes(p.id)).map((p) => p.label);
  const readGoKey = useEngine((s) => s.settings.readGoKey === true);
  const [asking, setAsking] = useState(true);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let live = true;
    setAsking(true);
    void rpc("usage.limits", {})
      .catch(() => {})
      .finally(() => live && (setAsking(false), setNow(Date.now())));
    return () => {
      live = false;
    };
  }, [again]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <section className="lc-fcard lc-ug-card">
      <div className="lc-ug-h">
        <h2>Your plans</h2>
        <span>{plansWords(tools, now)}</span>
      </div>
      {tools.length === 0 && asking ? (
        <p className="l-shimmer lc-ug-none">Asking each tool</p>
      ) : tools.length === 0 ? (
        <p className="lc-quiet lc-ug-none">No signed-in tool reports plan limits. Claude Code and Codex on a plan do, and OpenCode Go, in OpenCode or added as an API endpoint.</p>
      ) : (
        tools.map((t) => <Plan key={`${t.provider}:${t.models ?? ""}`} t={t} now={now} />)
      )}
      {goTools.length > 0 && !readGoKey && (
        <p className="lc-quiet lc-ug-none">
          OpenCode Go's limits: Liner Code can read the Go key {orList(goTools)} saved, and send it to opencode.ai only, to ask what's left. It doesn't read that sign-in until you agree.{" "}
          <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => void rpc("settings.save", { readGoKey: true })}>
            Read the Go key
          </button>
        </p>
      )}
    </section>
  );
}

/** A tool, its plan and its windows, two side by side: how much is used, how much of the window's time has gone, and when it resets. */
function Plan({ t, now }: { t: ToolLimits; now: number }) {
  const plan = planOf(t);
  return (
    <div className="lc-ug-plan">
      <div className="lc-ug-tool" title={plan ? `${t.label}, ${plan}` : t.label}>
        <ModelMark kind={markOf(`${t.provider}:`)} size={18} />
        <span>
          <span>{t.label}</span>
          {plan && <small>{plan}</small>}
        </span>
      </div>
      <div className="lc-ug-windows">
        {t.windows.map((w) => {
          const used = Math.round(usedNow(w, now));
          const gone = goneOf(w, now);
          const name = windowWords(w);
          return (
            <div key={w.label} className="lc-ug-window">
              <span className="lc-ug-wl">
                <span title={name}>{name}</span>
                <b>{used}%</b>
              </span>
              <span className="lc-ug-bar" data-level={limitLevel(used)} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={used} aria-label={`${t.label}, ${name}`}>
                <i style={{ width: `${used}%` }} />
                {gone !== undefined && <b style={{ left: `${gone * 100}%` }} title="An even pace would be here" aria-hidden />}
              </span>
              <small>{resetWords(w, now)}</small>
            </div>
          );
        })}
        {!t.windows.length && <small className="lc-ug-none">{t.detail ?? "It didn't report any windows."}</small>}
      </div>
    </div>
  );
}
