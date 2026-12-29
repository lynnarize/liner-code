/*
  What the Usage page works out from the engine's summary (usage.summary) and the plans' windows, and how it says it: which unit the
  page counts in, a model's rows and its share, the days with their axis, the short answers beside the titles, and who used a model.
  Apart from React, so a test runs it in both languages (engine/test/usage-page.test.ts).

  One unit at a time: dollars when any turn of the period said a cost, else tokens. A share is always of one of the two, never of both.
*/
import type { AddonInfo, AgentProfile, Bot, LimitWindow, ModelUser, ProviderInfo, ToolLimits, UsageSummary } from "@contracts";
import { familyOf, isGoModel, plainId, splitModel } from "@contracts";
import type { MarkKind } from "./icons";
import { locale, point, tr } from "./lang.ts";
import { agentOf, clock, compact, markOf, modelLabel, plural, providerLabel } from "./model";
import { type Maker, makerOf } from "./usage-colours.ts";
import { whenText } from "./when.ts";
import { usedNow } from "./worklists-logic";

/* ---------- Amounts ---------- */

export type Unit = "usd" | "tokens";
/** A period in which nothing ran is counted in dollars: there is no plan's work to count otherwise. */
export const unitOf = (s: UsageSummary): Unit => (s.totals.costUsd > 0 || !s.totals.tokens ? "usd" : "tokens");
/** Dollars to the cent, as a list of them says it. One too small for a cent says so rather than $0.00. */
export const cents = (n: number) => (n > 0 && n < 0.005 ? `<$${point("0.01")}` : `$${point(n.toFixed(n >= 1000 ? 0 : 2))}`);
/** Tokens as they are said: to the million once there are a hundred of them, so no decimal follows, and a million where the thousands round to a thousand ("1M", never "1000k"). */
export const rounded = (n: number) => (n >= 1e8 ? Math.round(n / 1e6) * 1e6 : n >= 999_500 && n < 1e6 ? 1e6 : Math.round(n));
export const amount = (n: number) => compact(rounded(n));
export const inUnit = (n: number, unit: Unit) => (unit === "usd" ? cents(n) : amount(n));
/** A share in percent: what is there but rounds to nothing says so. */
export const percent = (share: number) => (share > 0 && share < 0.005 ? "<1%" : `${Math.round(share * 100)}%`);

/* ---------- Models ---------- */

/** A model in one tool: a line of the list. `key` is the model itself, whichever tool ran it, so both its lines have one colour and one part of the bar. */
export type UseRow = { ref: string; key: string; name: string; from: string; mark: MarkKind; maker: Maker; turns: number; tokens: number; cacheShare: number; costUsd: number; by: ModelUser[] };

/** Which model an id is: past its source, without Claude's own prefix, and with its dots and dashes left out, as tools spell a version both ways ("glm-5.3", "claude-opus-5-5"). */
const keyOf = (ref: string) => {
  const { provider, model } = splitModel(ref);
  const id = plainId(model);
  const bare = id.slice(Math.max(id.lastIndexOf("/"), id.lastIndexOf(":")) + 1).toLowerCase().replace(/^claude-/, "").replace(/[^a-z0-9[\]]/g, "");
  return !bare || bare === "default" ? provider : bare;
};
/** The tool it ran in, with OpenCode Go named: it is a plan of its own beside OpenCode's. */
const fromOf = (ref: string, providers: ProviderInfo[]) => {
  const { provider, model } = splitModel(ref);
  const tool = providerLabel(ref, providers);
  return !isGoModel({ id: model }) ? tool : familyOf(provider) === "opencode" ? "OpenCode Go" : `${tool} (OpenCode Go)`;
};

export const rowsOf = (byModel: UsageSummary["byModel"], providers: ProviderInfo[]): UseRow[] =>
  byModel.map(({ provider, model, ...m }) => {
    const ref = `${provider}:${model}`;
    const name = modelLabel(ref, providers);
    const from = fromOf(ref, providers);
    const mark = markOf(ref);
    return { ...m, ref, key: keyOf(ref), name, from: from === name ? "" : from, mark, maker: makerOf(mark) };
  });

/** The most lines the list has before the smallest go into one. */
export const ROWS_MOST = 6;
/**
  The lines the list shows, and those behind its last one. What stays is what weighs most, in dollars or in tokens, so a model that
  did half the work on a plan is never among "the smallest" for having no cost. Both keep their order.
*/
export function foldRows(rows: UseRow[]): { shown: UseRow[]; rest: UseRow[] } {
  if (rows.length <= ROWS_MOST) return { shown: rows, rest: [] };
  const cost = rows.reduce((n, r) => n + r.costUsd, 0) || 1;
  const tokens = rows.reduce((n, r) => n + r.tokens, 0) || 1;
  const weight = (r: UseRow) => Math.max(r.costUsd / cost, r.tokens / tokens);
  const big = new Set([...rows].sort((a, b) => weight(b) - weight(a)).slice(0, ROWS_MOST - 1));
  return { shown: rows.filter((r) => big.has(r)), rest: rows.filter((r) => !big.has(r)) };
}

/** One model's part of the bar, and of a day. */
export type Part = { key: string; name: string; mark: MarkKind; value: number; share: number };
const valueOf = (x: { costUsd: number; tokens: number }, unit: Unit) => (unit === "usd" ? x.costUsd : x.tokens);
/** The bar's parts, the largest first, and what the models behind the last line make together. All in one unit, and together all of it. */
export function sharesOf(rows: UseRow[], shown: UseRow[], unit: Unit): { parts: Part[]; rest: { value: number; share: number } } {
  const parts = new Map<string, Part>(shown.map((r) => [r.key, { key: r.key, name: r.name, mark: r.mark, value: 0, share: 0 }]));
  const total = rows.reduce((n, r) => n + valueOf(r, unit), 0) || 1;
  let rest = 0;
  for (const r of rows) {
    const p = parts.get(r.key);
    if (p) p.value += valueOf(r, unit);
    else rest += valueOf(r, unit);
  }
  return { parts: [...parts.values()].filter((p) => p.value > 0).map((p) => ({ ...p, share: p.value / total })).sort((a, b) => b.value - a.value), rest: { value: rest, share: rest / total } };
}

/** Whether a period counted in dollars has work with none: a model that ran on a plan alone, whose tokens are in no share of the page. */
export const mixedOf = (rows: Pick<UseRow, "costUsd" | "tokens">[], unit: Unit) => unit === "usd" && rows.some((r) => r.tokens > 0 && !r.costUsd);
/**
  The short answer beside "Where it went". Near enough to half is half, and all is what leaves nothing for another. `ofCost`: other
  models worked on a plan (mixedOf), so it says that the share is of the cost: most of the work may have been theirs.
*/
export function whereWords(parts: Part[], ofCost: boolean): string | undefined {
  const top = parts[0];
  if (!top) return undefined;
  const p = Math.round(top.share * 100);
  if (top.share > 1 - 1e-9) return ofCost ? `All of the cost to ${top.name}` : `All to ${top.name}`;
  if (p >= 97) return ofCost ? `Nearly all of the cost to ${top.name}` : `Nearly all to ${top.name}`;
  if (p >= 47 && p <= 53) return ofCost ? `Half of the cost to ${top.name}` : `Half to ${top.name}`;
  return ofCost ? `${p}% of the cost to ${top.name}` : `${p}% to ${top.name}`;
}

/* ---------- Days ---------- */

export type Period = "month" | "7" | "30";
const noon = (day: string) => new Date(`${day}T12:00`).getTime();
/** "December 1 to 27", "November 28 to December 27", "December 1" on the 1st. */
export function periodWords(from: number, to: number): string {
  const long = (at: number) => whenText(at, locale("en-US"), { month: "long", day: "numeric" });
  const [a, b] = [new Date(from), new Date(to)];
  if (a.toDateString() === b.toDateString()) return long(to);
  return a.getMonth() === b.getMonth() ? `${whenText(from, locale("en-US"), { month: "long" })} ${a.getDate()} to ${b.getDate()}` : `${long(from)} to ${long(to)}`;
}
/** "Dec 9". */
export const dayWords = (at: number) => whenText(at, locale("en-US"), { month: "short", day: "numeric" });

/** One day of the chart: its parts in the bar's order, the rest on top. `ahead`: a day of this month still to come. */
export type Day = { day: string; at: number; value: number; tokens: number; parts: { key: string; name: string; value: number }[]; rest: number; today?: true; ahead?: true; label?: string };
/**
  The period's days, and for a month the ones to come. Under them stand the numbers a week apart from the 1st, a week apart back from
  today for 30 days, and each day's name for 7; today says Today, and a number too near it gives way.
*/
export function daysOf(s: UsageSummary, period: Period, parts: Part[], unit: Unit): Day[] {
  const last = s.days.length - 1;
  const days: Day[] = s.days.map((d, i) => {
    const use = new Map<string, number>();
    for (const m of d.models) {
      const key = keyOf(`${m.provider}:${m.model}`);
      use.set(key, (use.get(key) ?? 0) + valueOf(m, unit));
    }
    const mine = parts.flatMap((p) => ((use.get(p.key) ?? 0) > 0 ? [{ key: p.key, name: p.name, value: use.get(p.key)! }] : []));
    const value = valueOf(d, unit);
    // What is no model of the bar's own; a rounding's dust isn't a part.
    const left = value - mine.reduce((n, p) => n + p.value, 0);
    return { day: d.day, at: noon(d.day), value, tokens: d.tokens, parts: mine, rest: left > value * 1e-6 ? left : 0, ...(i === last ? { today: true as const } : {}) };
  });
  if (period === "month" && days.length) {
    const end = new Date(days[last].at);
    const most = new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
    for (let n = end.getDate() + 1; n <= most; n++) {
      const at = new Date(end.getFullYear(), end.getMonth(), n, 12).getTime();
      days.push({ day: `+${n}`, at, value: 0, tokens: 0, parts: [], rest: 0, ahead: true });
    }
  }
  return days.map((d, i) => {
    const near = Math.abs(i - last) < 3;
    const label = d.today ? "Today" : period === "7" ? whenText(d.at, locale("en-US"), { weekday: "short" }) : near ? undefined : period === "month" ? (i % 7 === 0 ? String(new Date(d.at).getDate()) : undefined) : (last - i) % 7 === 0 ? dayWords(d.at) : undefined;
    return label ? { ...d, label } : d;
  });
}

/** The axis's amounts: from nothing up to the last round one under the highest day, three or four in all. */
export function axisOf(most: number): number[] {
  if (!(most > 0)) return [0];
  const ten = 10 ** Math.floor(Math.log10(most));
  const step = [5 * ten, 4 * ten, 2 * ten, ten, 0.5 * ten].find((s) => most / s >= 2) ?? 0.5 * ten;
  return Array.from({ length: Math.floor(most / step + 1e-9) + 1 }, (_, i) => +(i * step).toPrecision(6));
}
/** An amount on the axis: whole dollars where they are whole, all in the same shape. */
export function tickWords(n: number, axis: number[], unit: Unit): string {
  if (unit === "tokens") return amount(n);
  const step = axis[1] ?? 1;
  return n === 0 ? "$0" : `$${point(n.toFixed(step >= 1 ? 0 : Math.max(2, Math.ceil(-Math.log10(step)))))}`;
}

/** A day in words: its date and total, then each model's part. A day that ran on a plan alone says its tokens, not that nothing was done. */
export function dayLines(d: Day, unit: Unit): { head: string; lines: string[] } {
  const date = dayWords(d.at);
  if (!(d.value > 0)) return { head: d.tokens > 0 ? `${date} · ${amount(d.tokens)} tokens on a plan` : `${date} · nothing`, lines: [] };
  return {
    head: unit === "usd" ? `${date} · ${cents(d.value)}` : `${date} · ${amount(d.value)} tokens`,
    lines: [...d.parts.map((p) => `${p.name} ${inUnit(p.value, unit)}`), ...(d.rest > 0 ? [`Other models ${inUnit(d.rest, unit)}`] : [])],
  };
}
/** The chart as one sentence, for a screen reader. */
export function chartWords(days: Day[], unit: Unit, period: string): string {
  const top = days.reduce<Day | undefined>((m, d) => (d.value > (m?.value ?? 0) ? d : m), undefined);
  if (!top) return `Nothing on any day, ${period}`;
  return unit === "usd" ? `Spend per day, ${period}. The most was ${cents(top.value)} on ${dayWords(top.at)}.` : `Tokens per day, ${period}. The most was ${amount(top.value)} on ${dayWords(top.at)}.`;
}

/** Where a day's words float: over its bar, and beside the bar when there is no room over it, so they never lie on the day they are about. */
export function dayTipAt(bar: { left: number; right: number; top: number }, tip: { width: number; height: number }, vw: number, gap = 6, edge = 8): { left: number; top: number } {
  const over = bar.top - gap - tip.height;
  if (over >= edge) return { left: Math.round(Math.max(edge, Math.min(vw - edge - tip.width, (bar.left + bar.right - tip.width) / 2))), top: Math.round(over) };
  const right = bar.right + 2 * gap;
  return { left: Math.round(right + tip.width <= vw - edge ? right : Math.max(edge, bar.left - 2 * gap - tip.width)), top: Math.round(Math.max(edge, bar.top)) };
}

/* ---------- Who used it ---------- */

export type Who = { agents: AgentProfile[]; providers: ProviderInfo[]; bots: readonly Pick<Bot, "id" | "name">[]; addons: readonly Pick<AddonInfo, "id" | "name">[] };
/** What Liner Code itself writes as the agent of a record, in words (engine: runtime.ts, api.ts, doctor.ts, icon-sets.ts, security-scan.ts). */
const OWN_WORDS: Record<string, string> = { sidekick: "As a sidekick", subagent: "As a subagent", swarm: "In a team", reviewer: "As the Reviewer", "second look": "As a second look", precheck: "Checking a message", title: "Naming a session", check: "Testing a tool", "design-icons": "Drawing icons" };
const ownWords = (agent: string) => (Object.hasOwn(OWN_WORDS, agent) ? OWN_WORDS[agent] : undefined);
const itself = (u: Pick<ModelUser, "agent" | "bot">) => !u.bot && (u.agent.startsWith("@") || u.agent === "demo");
function nameOf(u: Pick<ModelUser, "agent" | "bot">, who: Who): string {
  const bot = u.bot ?? (u.agent.startsWith("bot:") ? u.agent.slice(4) : undefined);
  if (bot) return who.bots.find((b) => b.id === bot)?.name ?? "A bot";
  if (u.agent.startsWith("addon:")) {
    const app = who.addons.find((a) => a.id === u.agent.slice(6))?.name;
    return app ? `${app} (app)` : "An app";
  }
  return itself(u) ? "On its own" : (ownWords(u.agent) ?? agentOf(u.agent, who.agents, who.providers).name);
}
/** Whose turns a model's were, a line each with the most first. Nothing when it was the model alone, which its name says. */
export function usersWords(by: ModelUser[], who: Who): string | undefined {
  if (by.every(itself)) return undefined;
  const turns = new Map<string, number>();
  for (const u of by) turns.set(nameOf(u, who), (turns.get(nameOf(u, who)) ?? 0) + u.turns);
  return [...turns].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name}: ${plural(n, "turn")}`).join("\n");
}
/** What the dearest turn was of: its session, or whose it was where it had none. */
export function turnWords(p: NonNullable<UsageSummary["totals"]["priciest"]>, who: Who): string {
  if (p.title) return p.title;
  if (p.agent.startsWith("addon:")) return `${who.addons.find((a) => a.id === p.agent.slice(6))?.name ?? "An app"}, asking a model`;
  return p.agent.startsWith("bot:") || p.agent === "check" || p.agent === "design-icons" ? nameOf(p, who) : "A deleted session";
}

/* ---------- Plans ---------- */

const SPAN = /^(?:(\d+)-(hour|day) window|(Weekly)|(Monthly)|(?:Short|Long) window)$/;
/** What an engine's label says of a window: how long it runs, and what else it is for ("Weekly, Opus" is Opus's week). */
function spanOf(w: LimitWindow) {
  const parts = w.label.split(", ");
  const at = parts.findIndex((p) => SPAN.test(p));
  const m = at < 0 ? null : SPAN.exec(parts[at]);
  const n = Number(m?.[1] ?? 0);
  return { hours: m?.[2] === "hour" ? n : 0, days: m?.[2] === "hour" ? 0 : n, week: Boolean(m?.[3]), month: Boolean(m?.[4]), label: at < 0 ? w.label : parts[at], of: at < 0 ? "" : parts.filter((_, i) => i !== at).join(", ") };
}
/** "5 hours", "Week", "Month", "Week, Opus". */
export function windowWords(w: LimitWindow): string {
  const s = spanOf(w);
  const name = s.hours ? plural(s.hours, "hour") : s.days ? plural(s.days, "day") : s.week ? "Week" : s.month ? "Month" : tr(s.label, "LimitWindow.label").replace(/ window$/i, "");
  return s.of ? `${name}, ${s.of}` : name;
}
/** From this share of a window on, the answer names it. */
const PAST_HALF = 60;
/** The short answer beside "Your plans": how the fullest window of them all stands. Nothing while no tool reports one. */
export function plansWords(tools: ToolLimits[], now: number): string | undefined {
  let top: { tool: ToolLimits; w: LimitWindow; used: number } | undefined;
  for (const tool of tools) for (const w of tool.windows) {
    const used = Math.round(usedNow(w, now));
    if (!top || used > top.used) top = { tool, w, used };
  }
  if (!top) return undefined;
  if (top.used < PAST_HALF) return "Plenty left";
  const s = spanOf(top.w);
  const tool = top.tool.label;
  const many = s.hours + s.days > 1;
  const span = s.hours ? `${tool}’s ${plural(s.hours, "hour")}` : s.days ? `${tool}’s ${plural(s.days, "day")}` : s.week ? `${tool}’s week` : s.month ? `${tool}’s month` : `${tool}’s limit`;
  const what = s.of ? `${span} for ${s.of}` : span;
  if (top.used >= 100) return many ? `${what} are used up` : `${what} is used up`;
  if (top.used >= 80) return many ? `${what} are nearly used` : `${what} is nearly used`;
  return many ? `${what} are more than half used` : `${what} is more than half used`;
}
/** How much of a window's time has gone, 0 to 1: where an even pace would be. None for a window nothing was used of, one that has reset, or one whose length nobody says. */
export function goneOf(w: LimitWindow, now: number): number | undefined {
  if (w.resetsAt === undefined || w.resetsAt <= now || usedNow(w, now) <= 0) return undefined;
  let from: number | undefined;
  if (w.minutes) from = w.resetsAt - w.minutes * 60_000;
  else if (w.kind === "monthly") {
    // A month back from its reset, on the last day of a shorter month.
    const d = new Date(w.resetsAt);
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    from = d.getTime();
  }
  return from === undefined ? undefined : Math.max(0, Math.min(1, (now - from) / (w.resetsAt - from)));
}
/** "Resets 19:30", "Resets Tue 17:00", and once that time has passed when it was. */
export const resetWords = (w: LimitWindow, now: number): string => (w.resetsAt === undefined ? "" : w.resetsAt <= now ? `Reset at ${clock(w.resetsAt, now)}` : `Resets ${clock(w.resetsAt, now)}`);
/** A plan's name as its maker has it, without the tool's own name before it: OpenCode's "OpenCode Go" is "Go" there. */
export const planOf = (t: Pick<ToolLimits, "label" | "plan">): string => {
  const plan = t.plan && t.plan !== t.label ? (t.plan.startsWith(`${t.label} `) ? t.plan.slice(t.label.length + 1) : t.plan) : "";
  return plan && plan[0].toUpperCase() + plan.slice(1);
};
