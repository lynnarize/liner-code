/*
  The Usage page as one page (2026-12-27): where a period's use went, by model and in one unit alone, its days with their axis, what
  each plan has left in words, whose turns a model's were, and the colours the models have in the chart. The page's own logic is built as
  the app is and run in both languages; the drawing itself is read from the source where a test can't see it.
  Run with `node --test engine/test/usage-page.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { LimitWindow, ModelUser, ProviderInfo, ToolLimits, UsageSummary } from "../../contracts/src/index.ts";
import { inkOn, MAKER_COLOURS, type Maker, makerOf, paintsFor, REST, REST_COLOUR } from "../../ui/src/app/usage-colours.ts";
import { TINTS } from "../../ui/src/app/brands.ts";
import { inBoth } from "./lang-load.ts";

const src = (file: string) => readFileSync(new URL(`../../ui/src/app/${file}`, import.meta.url), "utf8");
const words = JSON.parse(readFileSync(new URL("../../ui/lang/id/session.json", import.meta.url), "utf8"));
/** What usage-page.ts gives the page: it takes the app's own imports, which the engine's types can't follow, so its shape is written here. */
type Unit = "usd" | "tokens";
type Row = { ref: string; key: string; name: string; from: string };
type Part = { key: string; name: string; mark: string; value: number; share: number };
type Day = { at: number; value: number; parts: { key: string; value: number }[]; rest: number; label?: string; ahead?: true };
type Who = { agents: never; providers: ProviderInfo[]; bots: { id: string; name: string }[]; addons: { id: string; name: string }[] };
type Logic = {
  unitOf(s: UsageSummary): Unit;
  cents(n: number): string;
  amount(n: number): string;
  percent(share: number): string;
  rowsOf(byModel: UsageSummary["byModel"], providers: ProviderInfo[]): Row[];
  foldRows(rows: Row[]): { shown: Row[]; rest: Row[] };
  sharesOf(rows: Row[], shown: Row[], unit: Unit): { parts: Part[]; rest: { value: number; share: number } };
  mixedOf(rows: Row[], unit: Unit): boolean;
  whereWords(parts: Part[], ofCost: boolean): string | undefined;
  periodWords(from: number, to: number): string;
  daysOf(s: UsageSummary, period: "month" | "7" | "30", parts: Part[], unit: Unit): Day[];
  axisOf(most: number): number[];
  tickWords(n: number, axis: number[], unit: Unit): string;
  dayLines(d: Day, unit: Unit): { head: string; lines: string[] };
  chartWords(days: Day[], unit: Unit, period: string): string;
  dayTipAt(bar: { left: number; right: number; top: number }, tip: { width: number; height: number }, vw: number): { left: number; top: number };
  usersWords(by: ModelUser[], who: Who): string | undefined;
  turnWords(p: NonNullable<UsageSummary["totals"]["priciest"]>, who: Who): string;
  windowWords(w: LimitWindow): string;
  plansWords(tools: ToolLimits[], now: number): string | undefined;
  goneOf(w: LimitWindow, now: number): number | undefined;
  resetWords(w: LimitWindow, now: number): string;
  planOf(t: Pick<ToolLimits, "label" | "plan">): string;
};
const { en, id } = await inBoth<Logic>("ui/src/app/usage-page.ts", { ...words, "{0} to {1}": "{0} sampai {1}", hour: "jam", turn: "giliran", "{0} {1}{2:|s}": "{0} {1}", Today: "Hari ini", "Resets {0}": "Direset {0}" });

const info = (id: string, label: string, models: [string, string][]): ProviderInfo => ({ id, label, available: true, adapter: true, login: "", models: models.map(([m, l]) => ({ id: m, label: l, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } }) as ProviderInfo;
const PROVIDERS = [info("claude", "Claude Code", [["claude-opus-5-6", "Opus 5.6"], ["claude-sonnet-5-6", "Sonnet 5.6"]]), info("opencode", "OpenCode", [["opencode-go/deepseek-v4.1-flash", "DeepSeek V4.1 Flash"]]), info("opencode.api-fireworks", "Fireworks", [])];
type Model = UsageSummary["byModel"][number];
const model = (ref: string, costUsd: number, tokens: number, more: Partial<Model> = {}): Model => ({ provider: ref.slice(0, ref.indexOf(":")), model: ref.slice(ref.indexOf(":") + 1), costUsd, tokens, cacheShare: 0.5, turns: 1, by: [], ...more }) as Model;
const OPUS = "claude:claude-opus-5-6";
const SONNET = "claude:claude-sonnet-5-6";
const FIREWORKS = "opencode.api-fireworks:accounts/fireworks/models/deepseek-v4p1-flash";
const GO = "opencode:opencode-go/deepseek-v4.1-flash";
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
/** A summary of the days from one to another, with these uses in it: [day of the month, model, cost, tokens]. */
function summary(from: [number, number, number], to: [number, number, number], use: [number, string, number, number][]): UsageSummary {
  const days: UsageSummary["days"] = [];
  for (let t = at(...from); t <= at(...to); t = new Date(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate() + 1, 12).getTime()) {
    const d = new Date(t);
    const mine = use.filter(([n]) => n === d.getDate());
    days.push({ day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, costUsd: mine.reduce((n, x) => n + x[2], 0), tokens: mine.reduce((n, x) => n + x[3], 0), turns: mine.length, models: mine.map(([, ref, costUsd, tokens]) => ({ provider: ref.slice(0, ref.indexOf(":")), model: ref.slice(ref.indexOf(":") + 1), costUsd, tokens })) as UsageSummary["days"][number]["models"] });
  }
  const refs = [...new Set(use.map((x) => x[1]))];
  const sum = (f: (x: (typeof use)[number]) => number, ref?: string) => use.filter((x) => !ref || x[1] === ref).reduce((n, x) => n + f(x), 0);
  return { from: at(...from, 0), to: at(...to, 20), totals: { costUsd: sum((x) => x[2]), tokens: sum((x) => x[3]), turns: use.length, cacheShare: 0, perTurn: 0, paid: { turns: 0, costUsd: 0, tokens: 0 } }, days, byAgent: [], byModel: refs.map((r) => model(r, sum((x) => x[2], r), sum((x) => x[3], r))) };
}

/* ---------- Where it went ---------- */

test("Every share is of one unit alone, dollars once any turn said a cost and tokens when none did, and all of them make the whole", () => {
  // The old bars set a model's dollars against another's millions of tokens: 20 million on a plan outweighed two dollars.
  const paid = summary([2026, 12, 1], [2026, 12, 27], [[3, OPUS, 2, 1e6], [4, SONNET, 1, 5e6], [5, GO, 0, 20e6]]);
  assert.equal(en.unitOf(paid), "usd");
  const rows = en.rowsOf(paid.byModel, PROVIDERS);
  const usd = en.sharesOf(rows, rows, "usd");
  assert.deepEqual(usd.parts.map((p) => [p.name, p.value, +p.share.toFixed(3)]), [["Opus 5.6", 2, 0.667], ["Sonnet 5.6", 1, 0.333]], "a model with no cost has no part of the dollars");
  const plan = summary([2026, 12, 1], [2026, 12, 27], [[3, OPUS, 0, 30e6], [5, GO, 0, 10e6]]);
  assert.equal(en.unitOf(plan), "tokens");
  const tokens = en.sharesOf(en.rowsOf(plan.byModel, PROVIDERS), en.rowsOf(plan.byModel, PROVIDERS), "tokens");
  assert.deepEqual(tokens.parts.map((p) => [p.value, p.share]), [[30e6, 0.75], [10e6, 0.25]]);
  for (const s of [usd, tokens]) assert.ok(Math.abs(s.parts.reduce((n, p) => n + p.share, s.rest.share) - 1) < 1e-9, "the shares don't make the whole");
  assert.equal(en.unitOf(summary([2026, 12, 1], [2026, 12, 2], [])), "usd", "a period with nothing in it is $0, not 0 tokens on a plan");
  // The page works a share out nowhere else.
  assert.ok(!/tokens \/ 1e6/.test(src("Usage.tsx")), "the page mixes dollars and tokens again");
});

test("One model through two tools is two lines of the list and one part of the bar, in one colour, each line with its tool", () => {
  const rows = en.rowsOf([model(FIREWORKS, 2, 40e6), model(OPUS, 1, 4e6), model(GO, 0, 18e6)], PROVIDERS);
  assert.deepEqual(rows.map((r) => [r.name, r.from]), [["DeepSeek V4.1 Flash", "Fireworks"], ["Opus 5.6", "Claude Code"], ["DeepSeek V4.1 Flash", "OpenCode Go"]]);
  assert.equal(rows[0].key, rows[2].key);
  assert.notEqual(rows[0].key, rows[1].key);
  assert.deepEqual(en.sharesOf(rows, rows, "tokens").parts.map((p) => [p.name, p.value]), [["DeepSeek V4.1 Flash", 58e6], ["Opus 5.6", 4e6]]);
});

test("Past six lines the smallest go into one, and a model that did much of the work on a plan is not among them", () => {
  const six = Array.from({ length: 6 }, (_, i) => model(`claude:m${i}`, 6 - i, 1e6));
  assert.equal(en.foldRows(en.rowsOf(six, [])).rest.length, 0);
  const many = [...six, model("claude:m6", 0.01, 1e6), model(GO, 0, 90e6)];
  const { shown, rest } = en.foldRows(en.rowsOf(many, PROVIDERS));
  assert.equal(shown.length, 5);
  assert.ok(shown.some((r) => r.ref === GO), "90 of 97 million tokens are folded away as the smallest");
  assert.deepEqual(rest.map((r) => r.ref), ["claude:m4", "claude:m5", "claude:m6"], "the smallest stay out, in their order");
  const { parts, rest: others } = en.sharesOf(en.rowsOf(many, PROVIDERS), shown, "usd");
  assert.ok(Math.abs(parts.reduce((n, p) => n + p.share, others.share) - 1) < 1e-9);
  assert.ok(Math.abs(others.value - 3.01) < 1e-9);
});

const answer = (words: Logic, shares: number[], ofCost = false) => words.whereWords(shares.map((share, i) => ({ key: `${i}`, name: `M${i}`, mark: "other", value: share, share })), ofCost);

test("The short answer says half for near enough to half, else the share, and all only for what leaves nothing to another", () => {
  const say = (...shares: number[]) => answer(en, shares);
  assert.deepEqual([say(0.52, 0.43), say(0.47, 0.4), say(0.56, 0.22), say(0.46, 0.3), say(0.54, 0.4), say(0.98, 0.02), say(0.999, 0.001), say(1), say()], ["Half to M0", "Half to M0", "56% to M0", "46% to M0", "54% to M0", "Nearly all to M0", "Nearly all to M0", "All to M0", undefined]);
  assert.equal(answer(id, [0.56, 0.44]), "56% ke M0");
});

test("Where others worked on a plan the short answer says its share is of the cost, so a cheap model never reads as having done the work", () => {
  // 76.8 of 76.82 million tokens were Codex's, which reports no cost, and the page said "Nearly all to DeepSeek V4.1 Flash".
  const s = summary([2026, 12, 1], [2026, 12, 27], [[3, FIREWORKS, 0.02, 20_000], [4, "codex:gpt-6-astra", 0, 76.8e6]]);
  const rows = en.rowsOf(s.byModel, PROVIDERS);
  const unit = en.unitOf(s);
  assert.equal(en.mixedOf(rows, unit), true);
  assert.equal(en.whereWords(en.sharesOf(rows, rows, unit).parts, en.mixedOf(rows, unit)), "All of the cost to DeepSeek V4.1 Flash");
  const say = (...shares: number[]) => answer(en, shares, true);
  assert.deepEqual([say(0.56, 0.44), say(0.5, 0.5), say(0.98, 0.02), say(1)], ["56% of the cost to M0", "Half of the cost to M0", "Nearly all of the cost to M0", "All of the cost to M0"]);
  assert.deepEqual([answer(id, [0.56, 0.44], true), answer(id, [1], true)], ["56% biaya ke M0", "Semua biaya ke M0"]);
  // Every model with a cost, and a period on plans alone, which counts tokens throughout, need no such word.
  assert.equal(en.mixedOf(rows.slice(0, 1), "usd"), false);
  assert.equal(en.mixedOf(rows, "tokens"), false);
});

test("In a month of paid and plan turns the page says once what a plan's turns show, and averages the paid ones alone", () => {
  const usage = src("Usage.tsx");
  assert.match(usage, /\{mixed && <span className="lc-ug-plannote">Turns on a plan show tokens and no cost<\/span>\}/);
  assert.equal((usage.match(/Turns on a plan show/g) ?? []).length, 1);
  assert.match(usage, /cents\(t\.paid\.costUsd \/ t\.paid\.turns\)/, "a plan's turns are in what a turn costs");
  assert.match(usage, /amount\(t\.paid\.tokens \/ t\.paid\.turns\)/, "a plan's tokens are in what a paid turn used");
  assert.doesNotMatch(usage, /perTurn/);
});

test("An amount too small for a cent says so rather than nothing, and a share that rounds to nothing too", () => {
  assert.deepEqual([en.cents(0.004), en.cents(0), en.cents(118.4), en.cents(1234.4)], ["<$0.01", "$0.00", "$118.40", "$1234"]);
  assert.deepEqual([en.percent(0.002), en.percent(0), en.percent(0.156)], ["<1%", "0%", "16%"]);
  assert.deepEqual([en.amount(63_712_000), en.amount(804_300_000), en.amount(975_000), en.amount(999_700)], ["63.7M", "804M", "975k", "1M"]);
  assert.deepEqual([id.cents(14.18), id.cents(0.004), id.amount(63_712_000)], ["$14,18", "<$0,01", "63,7 jt"]);
});

/* ---------- The days ---------- */

test("The axis has three or four round amounts from nothing up, none over the highest day", () => {
  assert.deepEqual([2.08, 14.18, 9.4, 19, 0.03, 7, 1].map(en.axisOf), [[0, 1, 2], [0, 5, 10], [0, 4, 8], [0, 5, 10, 15], [0, 0.01, 0.02, 0.03], [0, 2, 4, 6], [0, 0.5, 1]]);
  assert.deepEqual(en.axisOf(0), [0]);
  for (let i = 1; i < 4000; i++) {
    const most = 1.013 ** i / 1000;
    const axis = en.axisOf(most);
    assert.ok(axis.length === 3 || axis.length === 4, `${axis.length} amounts for ${most}`);
    assert.ok(axis.at(-1)! <= most * (1 + 1e-6), `${axis.at(-1)} is over ${most}`);
  }
  assert.deepEqual([0, 5, 10].map((n) => en.tickWords(n, [0, 5, 10], "usd")), ["$0", "$5", "$10"]);
  assert.deepEqual([0, 0.5, 1].map((n) => en.tickWords(n, [0, 0.5, 1], "usd")), ["$0", "$0.50", "$1.00"]);
  assert.deepEqual([0, 4e6].map((n) => en.tickWords(n, [0, 4e6], "tokens")), ["0", "4M"]);
});

test("A month shows whole, its days to come among them, with today named and no number crowding it", () => {
  const s = summary([2026, 12, 1], [2026, 12, 27], [[9, OPUS, 6.64, 1e6], [9, GO, 0, 2e6], [12, GO, 0, 3e6]]);
  const rows = en.rowsOf(s.byModel, PROVIDERS);
  const days = en.daysOf(s, "month", en.sharesOf(rows, rows, "usd").parts, "usd");
  assert.equal(days.length, 31);
  assert.deepEqual(days.map((d, i) => [i + 1, d.label]).filter(([, l]) => l), [[1, "1"], [8, "8"], [15, "15"], [22, "22"], [27, "Today"]], "29 stands too near today");
  assert.deepEqual(days.filter((d) => d.ahead).map((d) => new Date(d.at).getDate()), [28, 29, 30, 31]);
  assert.deepEqual(en.dayLines(days[8], "usd"), { head: "Dec 9 · $6.64", lines: ["Opus 5.6 $6.64"] });
  assert.deepEqual(en.dayLines(days[11], "usd"), { head: "Dec 12 · 3M tokens on a plan", lines: [] }, "a day of work on a plan reads as nothing");
  assert.equal(en.dayLines(days[1], "usd").head, "Dec 2 · nothing");
  assert.equal(en.chartWords(days, "usd", "December 1 to 27"), "Spend per day, December 1 to 27. The most was $6.64 on Dec 9.");
  assert.equal(id.dayLines(days[8], "usd").head, "9 Des · $6,64");
});

test("Seven days are named and thirty have a date a week apart back from today, and neither has days to come", () => {
  const week = summary([2026, 12, 21], [2026, 12, 27], [[22, OPUS, 1, 1e6]]);
  assert.deepEqual(en.daysOf(week, "7", [], "usd").map((d) => d.label), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Today"]);
  const thirty = en.daysOf(summary([2026, 11, 28], [2026, 12, 27], []), "30", [], "usd");
  assert.equal(thirty.length, 30);
  assert.deepEqual(thirty.flatMap((d) => d.label ?? []), ["Nov 29", "Dec 6", "Dec 13", "Dec 20", "Today"]);
});

test("A day's parts, with what no line of the list stands for, make its whole", () => {
  const s = summary([2026, 12, 1], [2026, 12, 3], [[2, OPUS, 3, 1e6], [2, SONNET, 1.5, 1e6], [2, FIREWORKS, 0.5, 1e6]]);
  const rows = en.rowsOf(s.byModel, PROVIDERS);
  const day = en.daysOf(s, "7", en.sharesOf(rows, rows.slice(0, 1), "usd").parts, "usd")[1];
  assert.deepEqual(day.parts.map((p) => p.value), [3]);
  assert.equal(day.rest, 2);
  assert.deepEqual(en.dayLines(day, "usd").lines, ["Opus 5.6 $3.00", "Other models $2.00"]);
  const whole = en.daysOf(s, "7", en.sharesOf(rows, rows, "usd").parts, "usd")[1];
  assert.equal(whole.rest, 0, "a rounding's dust reads as other models");
});

test("The period is said in words, in the order each language has them", () => {
  assert.deepEqual([en.periodWords(at(2026, 12, 1, 0), at(2026, 12, 27)), en.periodWords(at(2026, 11, 28, 0), at(2026, 12, 27)), en.periodWords(at(2026, 12, 1, 0), at(2026, 12, 1))], ["December 1 to 27", "November 28 to December 27", "December 1"]);
  assert.deepEqual([id.periodWords(at(2026, 12, 1, 0), at(2026, 12, 27)), id.periodWords(at(2026, 11, 28, 0), at(2026, 12, 27))], ["1 sampai 27 Desember", "28 November sampai 27 Desember"]);
});

test("A day's words stand over its bar, and beside it when there is no room over it, always inside the window", () => {
  assert.deepEqual(en.dayTipAt({ left: 500, right: 514, top: 200 }, { width: 160, height: 92 }, 1400), { left: 427, top: 102 });
  assert.deepEqual(en.dayTipAt({ left: 500, right: 514, top: 90 }, { width: 160, height: 92 }, 1400), { left: 526, top: 90 });
  assert.deepEqual(en.dayTipAt({ left: 1300, right: 1314, top: 90 }, { width: 160, height: 92 }, 1400), { left: 1128, top: 90 });
  assert.equal(en.dayTipAt({ left: 10, right: 24, top: 200 }, { width: 160, height: 92 }, 1400).left, 8);
});

/* ---------- Who used it ---------- */

test("A line says who gave a model its turns once that isn't the model alone: an agent, an app, a bot or a part Liner Code gave it", () => {
  const who = { agents: [{ id: "herald", name: "Herald" }] as never, providers: PROVIDERS, bots: [{ id: "b1", name: "Pilot" }], addons: [{ id: "notes", name: "Notes" }] };
  assert.equal(en.usersWords([{ agent: `@${OPUS}`, turns: 9 }], who), undefined);
  assert.equal(en.usersWords([{ agent: `@${OPUS}`, turns: 30 }, { agent: "sidekick", turns: 5 }, { agent: `@${OPUS}`, bot: "b1", turns: 12 }, { agent: "bot:b1", turns: 1 }, { agent: "herald", turns: 2 }, { agent: "addon:notes", turns: 1 }, { agent: "gone", turns: 1 }], who), "On its own: 30 turns\nPilot: 13 turns\nAs a sidekick: 5 turns\nHerald: 2 turns\nNotes (app): 1 turn\nA removed agent: 1 turn");
  assert.equal(id.usersWords([{ agent: "sidekick", turns: 5 }], who), "Sebagai pendamping: 5 giliran");
  assert.deepEqual([en.turnWords({ costUsd: 1, tokens: 1, agent: "x", title: "Move it" }, who), en.turnWords({ costUsd: 1, tokens: 1, agent: `@${OPUS}` }, who), en.turnWords({ costUsd: 1, tokens: 1, agent: "addon:notes" }, who), en.turnWords({ costUsd: 1, tokens: 1, agent: "bot:b1" }, who)], ["Move it", "A deleted session", "Notes, asking a model", "Pilot"]);
});

/* ---------- Plans ---------- */

const NOW = at(2026, 12, 27, 17);
const win = (label: string, usedPercent: number, more: Partial<LimitWindow> = {}): LimitWindow => ({ label, usedPercent, resetsAt: NOW + 3_600_000, ...more });
const tool = (label: string, windows: LimitWindow[], plan?: string): ToolLimits => ({ provider: "claude", label, windows, at: NOW, ...(plan ? { plan } : {}) });

test("The plans' short answer names the fullest window of them all from sixty percent on, and is plenty before it", () => {
  const say = (used: number, label = "5-hour window") => en.plansWords([tool("Codex", [win("Weekly", 10)]), tool("Claude Code", [win(label, used), win("Weekly", 5)])], NOW);
  assert.deepEqual([say(47), say(64), say(86), say(100), say(86, "Weekly"), say(100, "Monthly"), say(81, "Weekly, Opus")], ["Plenty left", "Claude Code’s 5 hours are more than half used", "Claude Code’s 5 hours are nearly used", "Claude Code’s 5 hours are used up", "Claude Code’s week is nearly used", "Claude Code’s month is used up", "Claude Code’s week for Opus is nearly used"]);
  assert.equal(en.plansWords([], NOW), undefined);
  assert.equal(en.plansWords([tool("Codex", [win("Weekly", 90, { resetsAt: NOW - 1 })])], NOW), "Plenty left", "a window that has reset still reads as nearly used");
  assert.equal(id.plansWords([tool("Claude Code", [win("5-hour window", 86)])], NOW), "Batas 5 jam Claude Code hampir habis");
});

test("A window is named by how long it runs, and a mark says how much of that time has gone", () => {
  assert.deepEqual(["5-hour window", "Weekly", "Monthly", "Weekly, Opus", "GPT-6 Spark, 5-hour window", "3-day window", "Short window"].map((l) => en.windowWords(win(l, 1))), ["5 hours", "Week", "Month", "Week, Opus", "5 hours, GPT-6 Spark", "3 days", "Short"]);
  assert.equal(en.goneOf(win("5-hour window", 20, { minutes: 300, resetsAt: NOW + 75 * 60_000 }), NOW), 0.75);
  assert.equal(+en.goneOf(win("Monthly", 22, { kind: "monthly", resetsAt: at(2027, 1, 1, 17) }), NOW)!.toFixed(2), 0.84, "a month's length comes from the calendar");
  assert.deepEqual([en.goneOf(win("Weekly", 0, { minutes: 10080 }), NOW), en.goneOf(win("Weekly", 9, { minutes: 10080, resetsAt: NOW - 1 }), NOW), en.goneOf(win("Long window", 9), NOW)], [undefined, undefined, undefined]);
  assert.equal(en.resetWords(win("Weekly", 9, { resetsAt: at(2026, 12, 29, 17) }), NOW), "Resets Tue 17:00");
  assert.deepEqual([en.planOf({ label: "OpenCode", plan: "OpenCode Go" }), en.planOf({ label: "Claude Code", plan: "max" }), en.planOf({ label: "Hermes", plan: "OpenCode Go" }), en.planOf({ label: "OpenCode Go", plan: "OpenCode Go" }), en.planOf({ label: "Codex", plan: undefined })], ["Go", "Max", "OpenCode Go", "", ""]);
});

test("Opening the page asks the tools with the engine's own minute between two asks, and nothing on it presses for more", () => {
  const usage = src("Usage.tsx");
  assert.match(usage, /rpc\("usage\.limits", \{\}\)/, "the page asks past the engine's minute, and tools are started again and again");
  assert.doesNotMatch(usage, /fresh:/);
  assert.equal((usage.match(/<LookAgain /g) ?? []).length, 1, "Look again is for a read that failed alone");
  assert.match(usage, /role="alert">\{failed\}<\/p>\s*<LookAgain /);
});

/* ---------- Colours ---------- */

// The chart checks' own measures: distance in OKLab ×100, as it is and to somebody who sees no red or no green (Machado and others, 2009).
const lin = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const lab = ([r, g, b]: number[]) => {
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const NO_RED = [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]];
const NO_GREEN = [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]];
const seen = (h: string, by?: number[][]) => lab(by ? by.map((row) => Math.max(0, Math.min(1, row.reduce((s, x, i) => s + x * lin(h)[i], 0)))) : lin(h));
const apart = (a: string, b: string, by?: number[][]) => 100 * Math.hypot(...seen(a, by).map((x, i) => x - seen(b, by)[i]));
const contrast = (a: string, b: string) => {
  const [x, y] = [a, b].map((h) => lin(h).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0.05));
  return Math.max(x, y) / Math.min(x, y);
};
const LOOKS = ["light", "dark"] as const;
const CARD = { light: "#FFFFFF", dark: "#252528" };

test("The makers a person is likely to have side by side are told apart at a glance in both looks, by somebody who sees no red or no green too", () => {
  const main: Maker[] = ["claude", "openai", "deepseek", "gemini", "qwen", "glm", "kimi"];
  for (const look of LOOKS)
    for (const [i, a] of main.entries())
      for (const b of main.slice(i + 1)) {
        const [x, y] = [MAKER_COLOURS[a][look][0], MAKER_COLOURS[b][look][0]];
        assert.ok(apart(x, y) >= 15, `${a} and ${b} are ${apart(x, y).toFixed(1)} apart in the ${look} look`);
        assert.ok(Math.min(apart(x, y, NO_RED), apart(x, y, NO_GREEN)) >= 8, `${a} and ${b} are one colour to some in the ${look} look`);
      }
});

test("Every maker has a colour of its own, its second and third model another step, and each stands on its card with a readable mark on it", () => {
  const makers = Object.keys(MAKER_COLOURS) as Maker[];
  for (const look of LOOKS) {
    for (const [i, a] of makers.entries()) for (const b of makers.slice(i + 1)) assert.ok(apart(MAKER_COLOURS[a][look][0], MAKER_COLOURS[b][look][0]) >= 8, `${a} and ${b} look the same in the ${look} look`);
    for (const m of makers) {
      const steps = MAKER_COLOURS[m][look];
      for (const [i, a] of steps.entries()) for (const b of steps.slice(i + 1)) assert.ok(apart(a, b) >= 10, `two models of ${m} look the same in the ${look} look`);
      for (const c of [...steps, REST_COLOUR[look]]) {
        assert.ok(contrast(c, inkOn(c)) >= 4.2, `the mark on ${c} is ${contrast(c, inkOn(c)).toFixed(1)}:1`);
        assert.ok(contrast(c, CARD[look]) >= 1.35, `${c} is lost on the ${look} card`);
      }
      assert.ok(seen(steps[1])[0] > seen(steps[0])[0] || m === "openai" || m === "none", `${m}'s second step is not lighter`);
    }
  }
  assert.deepEqual([inkOn("#D97757"), inkOn("#4664FA"), inkOn("#1C1C1F"), inkOn("#EDB8A5")], ["#1C1C1F", "#FFFFFF", "#FFFFFF", "#1C1C1F"]);
});

test("Every maker with a colour in its logo has one in the chart, and the rest are greys", () => {
  const TOOLS = new Set(["claudecode", "codex", "antigravity", "openrouter", "fireworks"]);
  for (const [brand, tint] of Object.entries(TINTS)) if (!TOOLS.has(brand) && (Array.isArray(tint) || tint!.startsWith("#"))) assert.equal(makerOf(brand), brand, `${brand} is grey in the chart`);
  assert.deepEqual(["claudecode", "codex", "antigravity", "grok", "hermes", "other", "demo", "none"].map(makerOf), ["claude", "openai", "gemini", "none", "none", "none", "none", "none"]);
});

test("A model keeps its colour when another period puts another one first, and a maker's fourth has the rest's grey", () => {
  const kept = new Map<string, number>();
  const of = (...keys: string[]) => paintsFor(keys.map((key) => ({ key, maker: "claude" as const })), kept);
  const [first, second, third] = MAKER_COLOURS.claude.light;
  assert.deepEqual([...of("opus", "sonnet")].map(([k, p]) => [k, p.light]), [["opus", first], ["sonnet", second]]);
  assert.deepEqual([...of("sonnet", "opus")].map(([k, p]) => [k, p.light]), [["sonnet", second], ["opus", first]], "the order repaints them");
  assert.equal(of("haiku", "sonnet").get("haiku")!.light, first, "alone with another, it has the first free one");
  const all = of("opus", "sonnet", "haiku", "fable");
  assert.deepEqual(["opus", "sonnet", "haiku", "fable"].map((k) => all.get(k)!.light), [first, second, third, REST.light]);
});

test("No word on the page is written in a model's colour, only its mark, its bar and what stands on it", () => {
  const css = src("usage.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const uses = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /var\(--c[,)]/.test(m[2])).map((m) => m[1].trim());
  assert.deepEqual(uses, [".lc-ug-stack > i", ".lc-ug-split > span", ".lc-ug-model > svg"]);
});
