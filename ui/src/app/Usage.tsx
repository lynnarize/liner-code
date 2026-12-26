/*
  Usage and cost: what each account spent, by day, by agent and by model. Numbers come from
  each turn's own report, so they are estimates at API prices, not your bill; plan sessions
  show their tokens with no cost.
*/
import { useEffect, useState } from "react";
import type { UsageSummary } from "@contracts";
import { READS_GO_KEY } from "@contracts";
import { BarChart } from "@liner/components/bar-chart/bar-chart";
import { Segmented } from "@liner/components/segmented/segmented";
import { RollingNumber } from "@liner/components/rolling-number/rolling-number";
import { rpc, useEngine } from "./engine";
import { ModelMark } from "./icons";
import { agentOf, compact, dollars, markOf, modelLabel, money, plural } from "./model";
import { LimitRow, LookAgain, ModelTag, ShowSidebar } from "./ui";
import { locale, point } from "./lang.ts";
import { orList } from "./list-words";

export function Usage({ sidebar, onSidebar }: { sidebar: boolean; onSidebar: () => void }) {
  const [days, setDays] = useState<"7" | "30" | "month">("month");
  const [data, setData] = useState<UsageSummary | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const agents = useEngine((s) => s.agents);
  const providers = useEngine((s) => s.providers);
  const addons = useEngine((s) => s.addons);
  const threads = useEngine((s) => s.threads.length);
  const budget = useEngine((s) => s.settings.budgetUsd ?? 0);
  const [editing, setEditing] = useState(false);
  const n = days === "month" ? new Date().getDate() : Number(days);

  useEffect(() => {
    let live = true;
    setFailed(null);
    // Whole local days from midnight, so 'This month' (n = today's date) starts on the 1st.
    rpc("usage.summary", { days: n })
      .then((d) => live && setData(d))
      .catch((e) => live && (setData(null), setFailed(e instanceof Error ? e.message : String(e))));
    return () => {
      live = false;
    };
  }, [n, threads, again]);

  const t = data?.totals;
  const maxAgent = Math.max(1e-9, ...(data?.byAgent ?? []).map((a) => a.costUsd || a.tokens / 1e6));
  // Day numbers on the axis; the month is in the subtitle.
  const dayLabel = (day: string) => String(new Date(`${day}T12:00`).getDate());
  const spend = (data?.days ?? []).map((d) => ({ label: dayLabel(d.day), value: d.costUsd || 0 }));
  const anyCost = (data?.days ?? []).some((d) => d.costUsd > 0);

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
        <span className="lc-quiet">Estimates at API prices, not your bill</span>
      </header>
      <div className="lc-usage-in">
        {/* A failed read is said, not a confident $0; the first read shimmers instead. */}
        {failed ? (
          <p className="lc-sinfo-note" role="alert">{failed}</p>
        ) : data === null ? (
          <p className="l-shimmer lc-sinfo-note">Reading your usage</p>
        ) : (
        <div className="lc-usage-top">
          <section className="lc-frame lc-usage-hero">
            <div className="lc-fcard">
              <div className="lc-usage-h">
                <b>{days === "month" ? "This month" : `Last ${n} days`}</b>
                <span className="lc-quiet">{data ? `${(days === "month" ? new Date(new Date().getFullYear(), new Date().getMonth(), 1) : new Date(data.from)).toLocaleDateString(locale("en-US"), { month: "short", day: "numeric" })} to ${new Date(data.to).toLocaleDateString(locale("en-US"), { month: "short", day: "numeric" })}` : ""}</span>
              </div>
              <div className="lc-usage-big">
                <RollingNumber value={t?.costUsd ?? 0} locale={locale("en-US")} format={{ style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: 2, maximumFractionDigits: 2 }} />
              </div>
              <p className="lc-quiet">
                {t?.turns ? `${plural(t.turns, "turn")} across your sessions. Sessions on a plan show tokens without a cost.` : "Nothing has run in this period yet. Each turn adds its tokens and cost here."}
              </p>
              <Budget spent={days === "month" ? (t?.costUsd ?? 0) : null} budget={budget} editing={editing} onEdit={setEditing} />
            </div>
          </section>
          <div className="lc-usage-tiles">
            <Tile label="Tokens" value={compact(t?.tokens ?? 0)} note={plural(t?.turns ?? 0, "turn")} />
            <Tile label="Per turn" value={money(t?.perTurn ?? 0)} note="on average" />
            <Tile label="From cache" value={`${Math.round((t?.cacheShare ?? 0) * 100)}%`} note="of input tokens" />
            <Tile label="Most expensive turn" value={money(t?.priciest?.costUsd ?? 0)} note={t?.priciest?.title ?? "—"} />
          </div>
        </div>
        )}
        <Limits again={again} onAgain={() => setAgain((n) => n + 1)} />
        {data && (
        <div className="lc-usage-mid">
          {anyCost ? (
            <BarChart title="Spend per day" subtitle={days === "month" ? new Date().toLocaleDateString(locale("en-US"), { month: "long" }) : `Last ${n} days`} data={spend} height={190} format={(v) => `$${point(v.toFixed(v < 10 ? 2 : 0))}`} />
          ) : (
            <BarChart title="Tokens per day" subtitle={`${days === "month" ? new Date().toLocaleDateString(locale("en-US"), { month: "long" }) : `Last ${n} days`} · no cost reported, these ran on a plan`} data={(data?.days ?? []).map((d) => ({ label: dayLabel(d.day), value: d.tokens }))} height={190} format={compact} />
          )}
          <section className="lc-frame">
            <div className="lc-fcard lc-usage-list">
              <div className="lc-usage-h">
                <b>By agent</b>
              </div>
              {(data?.byAgent ?? []).map((a) => {
                // An app asking a model (access.ai) is named by the app.
                const app = a.agent.startsWith("addon:") ? addons.find((x) => x.id === a.agent.slice(6)) : undefined;
                const ag = a.agent.startsWith("addon:") ? { ...agentOf(undefined, agents, providers), name: `${app?.name ?? "An app"} (app)`, role: "asking a model" } : agentOf(a.agent, agents, providers);
                const v = a.costUsd || a.tokens / 1e6;
                return (
                  <div key={a.agent} className="lc-bar-row">
                    <span>
                      {/* Who, by its model's mark and its name, as every list of models and agents shows it. */}
                      <b>
                        <ModelMark kind={markOf(ag.model)} size={14} />
                        <span className="lc-bar-n">{ag.name}</span>
                      </b>
                      <small>{[ag.role, plural(a.turns, "turn")].filter(Boolean).join(" · ")}</small>
                    </span>
                    <span className="lc-bar">
                      <i style={{ width: `${(v / maxAgent) * 100}%` }} />
                    </span>
                    <span className="lc-mono">{a.costUsd ? money(a.costUsd) : compact(a.tokens)}</span>
                  </div>
                );
              })}
              {!data?.byAgent.length && <p className="lc-quiet">No turns yet.</p>}
            </div>
          </section>
        </div>
        )}
        {data && (
        <section className="lc-frame">
          <div className="lc-fcard">
            <div className="lc-usage-h">
              <b>By model</b>
              <span className="lc-quiet">tokens, from cache and cost</span>
            </div>
            <table className="lc-table">
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Tokens</th>
                  <th>From cache</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                {(data?.byModel ?? []).map((m) => (
                  <tr key={`${m.provider}:${m.model}`}>
                    <td>
                      <ModelTag kind={markOf(`${m.provider}:${m.model}`)} label={modelLabel(`${m.provider}:${m.model}`, providers)} />
                    </td>
                    <td className="lc-mono">{compact(m.tokens)}</td>
                    <td className="lc-mono">{Math.round(m.cacheShare * 100)}%</td>
                    <td className="lc-mono">{m.costUsd ? money(m.costUsd) : "Plan"}</td>
                  </tr>
                ))}
                {!data?.byModel.length && (
                  <tr>
                    <td colSpan={4} className="lc-quiet">
                      No turns yet.
                    </td>
                  </tr>
                )}
              </tbody>
              {data && data.byModel.length > 0 && (
                <tfoot>
                  <tr>
                    <td>All models</td>
                    <td className="lc-mono">{compact(t?.tokens ?? 0)}</td>
                    <td className="lc-mono">{Math.round((t?.cacheShare ?? 0) * 100)}%</td>
                    <td className="lc-mono">{money(t?.costUsd ?? 0)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
        )}
      </div>
    </div>
  );
}

const Tile = ({ label, value, note }: { label: string; value: string; note: string }) => (
  <div className="lc-frame">
    <div className="lc-fcard lc-tile-card">
      <small>{label}</small>
      <b className="l-num">{value}</b>
      <span className="lc-quiet">{note}</span>
    </div>
  </div>
);

/** The month against a budget you set: how much is gone, and where this pace ends the month. */
function Budget({ spent, budget, editing, onEdit }: { spent: number | null; budget: number; editing: boolean; onEdit: (on: boolean) => void }) {
  const now = new Date();
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const pace = spent === null ? 0 : (spent / Math.max(1, now.getDate() - 1 + now.getHours() / 24)) * days;
  const save = (v: string) => {
    void rpc("settings.save", { budgetUsd: Math.round(dollars(v)) });
    onEdit(false);
  };
  if (editing || !budget)
    return editing ? (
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
    ) : (
      <button type="button" className="lc-link l-focus lc-budget-set" onClick={() => onEdit(true)}>
        Set a monthly budget
      </button>
    );
  if (spent === null)
    return (
      <p className="lc-budget-line lc-quiet">
        Budget {money(budget)} a month.{" "}
        <button type="button" className="lc-link l-focus" onClick={() => onEdit(true)}>
          Change it
        </button>
      </p>
    );
  const used = Math.min(1, spent / budget);
  const over = pace > budget;
  return (
    <div className="lc-budget">
      <div className="lc-budget-bar" data-over={over || undefined} role="meter" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={spent} aria-label="Spent of the monthly budget">
        <i style={{ width: `${used * 100}%` }} />
        <b style={{ left: `${Math.min(100, (now.getDate() / days) * 100)}%` }} aria-hidden />
      </div>
      <p className="lc-budget-line">
        <span>
          {money(spent)} of {money(budget)}
        </span>
        <span className={over ? "lc-budget-over" : "lc-quiet"}>{over ? `On pace for ${money(pace)}, over by ${money(pace - budget)}` : days === 31 ? `On pace for ${money(pace)} by the ${days}st` : `On pace for ${money(pace)} by the ${days}th`}</span>
        <button type="button" className="lc-link l-focus" onClick={() => onEdit(true)}>
          Change
        </button>
      </p>
    </div>
  );
}

/** Each plan's windows, as the tool reports them: how much is used, and when it resets. */
function Limits({ again, onAgain }: { again: number; onAgain: () => void }) {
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
    void rpc("usage.limits", { fresh: again > 0 })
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
    <section className="lc-frame lc-limits">
      <div className="lc-fcard">
        <div className="lc-usage-h">
          <b>Limits</b>
          <span className="lc-quiet">What each plan has left, from the tool itself</span>
          <span className="lc-grow" />
          <LookAgain looking={asking} onLook={onAgain} />
        </div>
        {tools.length === 0 && asking ? (
          <p className="l-shimmer lc-limits-none">Asking each tool</p>
        ) : tools.length === 0 ? (
          <p className="lc-quiet lc-limits-none">No signed-in tool reports plan limits. Claude Code and Codex on a plan do, and OpenCode Go, in OpenCode or added as an API endpoint.</p>
        ) : (
          <div className="lc-limits-grid">
            {tools.map((t) => (
              <div key={t.provider} className="lc-limits-tool">
                <div className="lc-limits-h">
                  <ModelMark kind={markOf(`${t.provider}:`)} size={16} />
                  <b>{t.label}</b>
                  {t.plan && <span className="lc-mp-def">{t.plan[0].toUpperCase() + t.plan.slice(1)}</span>}
                </div>
                {t.windows.map((w) => (
                  <LimitRow key={w.label} w={w} label={t.label} now={now} />
                ))}
                {!t.windows.length && <small className="lc-quiet">{t.detail ?? "It didn't report any windows."}</small>}
              </div>
            ))}
          </div>
        )}
        {goTools.length > 0 && !readGoKey && (
          <p className="lc-quiet lc-limits-none">
            OpenCode Go's limits: Liner Code can read the Go key {orList(goTools)} saved, and send it to opencode.ai only, to ask what's left. It doesn't read that sign-in until you agree.{" "}
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => void rpc("settings.save", { readGoKey: true })}>
              Read the Go key
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
