/*
  The plan ring and the speed on the line under the message box (board "Plan ring and speed", approved 2026-12-07): the ring
  is bare and opens a compact pop-up of the plan's windows; the speed is counted only while the model writes, said live as a
  turn runs and kept as the last turn's after it, and its pop-up weighs it against that model's usual. Fake tools stand in
  for every model. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProviderInfo, Thread, UsageRecord } from "../../contracts/src/index.ts";
import { CHARS_PER_TOKEN, emptyUsage, speedOf, speedOver, speedVerdict, WRITING_GAP_MS } from "../../contracts/src/index.ts";
import { AgentTools } from "../src/agent-tools.ts";
import { speedInsight } from "../src/api.ts";
import { providers, Runtime } from "../src/runtime.ts";
import type { OpenOptions, Provider, TurnSink } from "../src/providers/types.ts";
import { Store } from "../src/store.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const info = (id: ProviderInfo["id"], models: string[]): ProviderInfo => ({ id, label: id, available: true, adapter: true, login: "", models: models.map((m) => ({ id: m, label: m, description: "" })), supports: { approvals: true, resume: true, effort: true, plan: true } });

type Script = (o: OpenOptions, text: string, sink: TurnSink, signal: AbortSignal) => Promise<void>;
function fake(id: "claude" | "codex", script: Script) {
  const p: Provider = { id, detect: async () => info(id, []), open: () => ({ close: () => {}, turn: (text, sink, signal) => script({} as OpenOptions, text, sink, signal) }) };
  const saved = providers[id];
  providers[id] = p;
  return { restore: () => (providers[id] = saved) };
}
function session(extra: Partial<Thread> = {}) {
  const home = mkdtempSync(join(tmpdir(), "lc-spd-"));
  const dir = mkdtempSync(join(tmpdir(), "lc-spd-dir-"));
  const store = new Store(home);
  store.putProject({ id: "p", name: "p", path: dir, git: false, createdAt: Date.now() });
  store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@claude:claude-opus-5-5", status: "idle", access: "full", turns: 0, usage: emptyUsage(), createdAt: Date.now(), updatedAt: Date.now(), ...extra });
  const tools = new AgentTools(store, process.env);
  tools.url = "http://127.0.0.1:9";
  const runtime = new Runtime(store, process.env, tools);
  tools.host = runtime;
  runtime.providerInfo = [info("claude", ["claude-opus-5-5"]), info("codex", ["gpt-6-luna"])];
  runtime.doingMs = 0;
  return { store, runtime };
}

test("a turn's speed is counted over the time it was writing, else over the whole turn, and too little to time says nothing", () => {
  assert.deepEqual(speedOf({ outputTokens: 9000, seconds: 60, writing: 4, wrote: 200 }), { tps: 50 }, "a file it wrote through a step isn't counted as speed");
  assert.deepEqual(speedOf({ outputTokens: 600, seconds: 30, worked: 20 }), { tps: 30, whole: true }, "no streamed words: the whole turn, its waits on you left out");
  assert.equal(speedOf({ outputTokens: 600, seconds: 30, writing: 0.4, wrote: 30 })?.whole, true, "a moment of streaming is too little to time");
  assert.equal(speedOf({ outputTokens: 0, seconds: 0.2 }), undefined);
  // Several turns weigh by their writing time, and those that streamed are preferred to whole turns.
  assert.deepEqual(speedOver([{ outputTokens: 1, seconds: 9, writing: 10, wrote: 400 }, { outputTokens: 1, seconds: 9, writing: 30, wrote: 2000 }, { outputTokens: 500, seconds: 5 }]), { tps: 60, turns: 2 });
  assert.deepEqual(speedOver([{ outputTokens: 500, seconds: 5 }, { outputTokens: 100, seconds: 5 }]), { tps: 60, whole: true, turns: 2 });
});

test("the speed's verdict is faster or slower than usual only past a fair margin, and none without a usual", () => {
  assert.equal(speedVerdict(48, 41), "faster");
  assert.equal(speedVerdict(44, 41), "usual");
  assert.equal(speedVerdict(30, 41), "slower");
  assert.equal(speedVerdict(48, undefined), undefined);
});

test("a turn's writing is timed from the words its tool streams, a step's run left out, said live while it writes and kept on the session after", async () => {
  let burst = 0;
  const tool = fake("claude", async (_o, _t, sink) => {
    const words = "abcdefgh".repeat(5);
    // Nine words 150 ms apart: eight of them follow another, about 1.2 s of writing in all.
    const from = Date.now();
    for (let i = 0; i < 9; i++) {
      sink.text(words);
      if (i < 8) await sleep(150);
    }
    burst = (Date.now() - from) / 1000;
    // A step that runs past the gap: neither its time nor the word that comes after it counts.
    sink.tool({ key: "s", tool: "Bash", toolKind: "exec", title: "Run tests", status: "running" });
    await sleep(WRITING_GAP_MS + 150);
    sink.tool({ key: "s", tool: "Bash", toolKind: "exec", title: "Run tests", status: "done" });
    sink.text(words.repeat(10));
    sink.usage({ inputTokens: 10, outputTokens: 5000 });
  });
  const { store, runtime } = session();
  const seen: Thread["speed"][] = [];
  const off = store.on((e) => void (e.type === "thread" && e.thread.id === "t" && e.thread.speed?.live && seen.push(e.thread.speed)));
  try {
    await runtime.send("t", "write");
    const rec = store.usage(0).find((r) => r.threadId === "t" && r.turn === 1)!;
    assert.ok(rec.first !== undefined && rec.first >= 0 && rec.first < 2000, `its first word came soon (${rec.first})`);
    assert.ok(Math.abs(rec.writing! - burst) < 0.1, `the run of words, ${burst} s, not the step's run too (${rec.writing})`);
    assert.equal(rec.wrote, (8 * 40) / CHARS_PER_TOKEN, "the words that followed another, not the first one nor the one after the step");
    assert.equal(rec.outputTokens, 5000, "the tool's own count stays on the record as it was");
    assert.ok(seen.length >= 1 && seen.every((s) => s!.tps > 0), "said live as it wrote");
    const speed = store.thread("t").speed!;
    assert.equal(speed.live, undefined, "no longer live once the turn ended");
    assert.equal(speed.tps, Math.round(rec.wrote! / rec.writing!), "the last turn's speed is kept on the session");
  } finally {
    off();
    tool.restore();
  }
});

test("a tool that sends its answer only at the end has its speed counted over the whole turn", async () => {
  const tool = fake("codex", async (_o, _t, sink) => {
    await sleep(1100);
    sink.text("All of it at once.");
    sink.usage({ inputTokens: 10, outputTokens: 330 });
  });
  const { store, runtime } = session({ agent: "@codex:gpt-6-luna" });
  try {
    await runtime.send("t", "write");
    const speed = store.thread("t").speed!;
    assert.equal(speed.whole, true);
    assert.ok(speed.tps > 200 && speed.tps <= 300, `330 tokens over a little more than 1.1 s (${speed.tps})`);
    assert.equal(store.usage(0).find((r) => r.threadId === "t")?.writing, undefined, "nothing streamed to time");
  } finally {
    tool.restore();
  }
});

test("the speed's pop-up weighs the last turn against that model's other turns this week, the session's own, and every model side by side", () => {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-spd-in-")));
  const now = Date.now();
  const rec = (o: Partial<UsageRecord>): UsageRecord => ({ at: now - 60_000, threadId: "t", projectId: "p", agent: "@claude:claude-opus-5-5", provider: "claude", model: "claude-opus-5-5", inputTokens: 0, outputTokens: 900, cacheReadTokens: 0, costUsd: 0, seconds: 30, worked: 30, turn: 1, ...o });
  // The model's other turns: 40 tok/s each, one of them in another session.
  store.logUsage(rec({ turn: 1, writing: 10, wrote: 400 }));
  store.logUsage(rec({ turn: 2, writing: 10, wrote: 400 }));
  store.logUsage(rec({ threadId: "u", turn: 1, writing: 10, wrote: 400 }));
  // Not a turn of its own: a sidekick's line, and a count that came late.
  store.logUsage(rec({ agent: "sidekick", turn: undefined, writing: 1, wrote: 900 }));
  // Older than a week: in no figure but the session's own.
  store.logUsage(rec({ at: now - 9 * 86_400_000, threadId: "old", turn: 1, writing: 10, wrote: 5000 }));
  // Another model, whose tool sends its words at the end.
  store.logUsage(rec({ threadId: "v", provider: "codex", model: "gpt-6-luna", turn: 1, outputTokens: 300, seconds: 10, worked: 10 }));
  // The session's last turn: 60 tok/s, its first word after 1.8 s.
  store.logUsage(rec({ turn: 3, writing: 10, wrote: 600, first: 1800, outputTokens: 6400, seconds: 134, worked: 134 }));
  store.logUsage(rec({ turn: 3, late: true, outputTokens: 100, seconds: 0, worked: undefined }));

  const s = speedInsight(store, "t", now);
  assert.deepEqual(s.last, { provider: "claude", model: "claude-opus-5-5", tps: 60, first: 1800, seconds: 134, outputTokens: 6500, wholeTps: 6500 / 134 }, "the late count is the last turn's");
  assert.equal(s.usual, 40, "the model's other turns this week, the last one left out");
  assert.equal(speedVerdict(s.last!.tps!, s.usual), "faster");
  assert.deepEqual(s.session, { tps: 1400 / 30 }, "the session's own turns");
  assert.deepEqual(s.models.map((m) => [m.model, Math.round(m.tps), m.whole ?? false, m.turns]), [["claude-opus-5-5", 45, false, 4], ["gpt-6-luna", 30, true, 1]]);
  // Too few other turns: no usual, so no verdict.
  assert.equal(speedInsight(store, "v", now).usual, undefined);
  assert.deepEqual(speedInsight(store, "none", now), { models: s.models });
});

test("plan usage in the rail is a bare pie, its fill the only figure, and pressed opens a compact pop-up of the plans' windows with the way to Usage and cost", () => {
  const ring = read("ui/src/app/UsageRing.tsx");
  const css = read("ui/src/app/usage-ring.css");
  // (Your menu's Usage and cost row does say the share in figures: usageNow.)
  assert.doesNotMatch(ring.slice(ring.indexOf("export function RailUsage"), ring.indexOf("/** The busiest window's share")), /\{ring\.pct\}%/, "a percentage beside the pie");
  // It is one of the rail's icons since 2026-12-22, still the busiest window of every tool, and its pop-up opens beside the rail.
  assert.match(ring, /<Pop label=\{`Plan usage\. \$\{ring\.tip\}`\} side="right" width=\{312\}[^>]*trigger=\{<UsagePie pct=\{ring\.pct\} \/>\}>/, "pressed, it opens the limits pop-up, its share said in words on its name");
  assert.match(ring, /Plan usage<\/b>[\s\S]*?className="lc-lim-more l-focus"[\s\S]*?Usage and cost\s*<I\.chevR/, "the way to the whole page is named for it, under the windows");
  assert.match(ring, /close\(\), window\.dispatchEvent\(new CustomEvent\("lc:usage"\)\)/);
  assert.doesNotMatch(ring, /MenuFoot|lc-pop-foot/, "no foot");
  // One line a window, never two: names give way with an ellipsis. 28 a line in four columns, so the bars of every tool stand under one another (the rail's board), under a head row 38.
  assert.match(css, /\n\.lc-lim-w \{[^}]*height: 28px;[^}]*white-space: nowrap;/);
  assert.match(css, /\.lc-lim-head \{[^}]*height: 38px;/, "the head row isn't 38 high");
  assert.match(css, /\.lc-lim-n \{[^}]*text-overflow: ellipsis;/);
  assert.match(css, /\.lc-lim-w\[data-level="warn"\] \.lc-lim-bar > \* \{\s*background: var\(--l-warn\);/, "amber from 80%");
});

test("plan usage is drawn as the rail's other icons are, in their line and ink, with colour only for warn and a limit used up", () => {
  const ring = read("ui/src/app/UsageRing.tsx");
  const css = read("ui/src/app/usage-ring.css");
  const mark = ring.slice(ring.indexOf("export function UsagePie"), ring.indexOf("/** A window's name"));
  // A pie in the rail since 2026-12-22, where a ring was: at 36 across a thin arc said little of how much is used.
  assert.match(mark, /viewBox="0 0 256 256" fill="currentColor"/, "the icons' own grid");
  assert.match(mark, /r="96" fill="none" stroke="currentColor" strokeWidth="16"/, "the icons' own circle at their own line");
  assert.match(mark, /V \$\{128 - r\} A/, "the slice starts at 12 o'clock");
  assert.doesNotMatch(mark, /strokeDasharray|strokeDashoffset/, "no dashes");
  // The button is the rail's whole: no colour, size or wash of its own, so it rests, hovers and opens as its neighbours do.
  assert.match(ring, /triggerClass="lc-rail-b lc-uring" triggerAttrs=\{\{ "data-name": ring\.tip, "data-level": limitLevel\(ring\.pct\) \}\}/);
  assert.doesNotMatch(css, /\.lc-uring \{|\.lc-uring:hover|\.lc-uring\[data-open\]/, "its button has a look of its own");
  assert.match(css, /\.lc-uring\[data-level="warn"\] \.lc-uring-arc \{\s*fill: var\(--lc-amber\);/);
  assert.match(css, /\.lc-uring\[data-level="limit"\] \.lc-uring-arc \{\s*fill: var\(--l-danger\);/);
  const logic = read("ui/src/app/worklists-logic.ts");
  assert.match(logic, /export const limitLevel = \(pct: number\): "warn" \| "limit" \| undefined => \(pct >= 100 \? "limit" : pct >= LIMIT_HIGH \? "warn" : undefined\);/, "warn from 80%, limit at 100%, nothing while fine");
});

test("the usage pop-up shows each tool as its own group under its logo, its name and its plan as a small round chip", () => {
  const ring = read("ui/src/app/UsageRing.tsx");
  const css = read("ui/src/app/usage-ring.css");
  assert.match(ring, /<section key=\{`\$\{tool\.provider\}:\$\{tool\.models \?\? ""\}`\} className="lc-lim-group" aria-label=/, "a group a tool, named for a screen reader");
  assert.match(ring, /<ModelMark kind=\{markOf\(`\$\{tool\.provider\}:`\)\} size=\{16\} \/>\s*<span className="lc-lim-tool">\{tool\.label\}<\/span>/, "the tool's real logo at 16 before its name");
  assert.match(ring, /<span className="lc-chip lc-lim-plan" data-size="sm">\s*\{tool\.plan\}/, "the plan as the small fact chip");
  // The logo and the name part one tool from the next, with no rule between (the rail's board, 2026-12-22): the one rule is over the spend.
  assert.doesNotMatch(css, /\.lc-lim-group \+ \.lc-lim-group/, "a rule between groups");
  assert.match(css, /\.lc-lim-group \{[^}]*padding: 2px 0;/, "even padding in a group");
  assert.match(css, /\.lc-lim-tool \{[^}]*font-weight: 500;[^}]*color: var\(--l-ink\);/, "the name in medium ink");
  assert.match(css, /\.lc-lim-r \{[^}]*color: var\(--l-ink-4\);/, "the reset time in the lightest ink");
});

test("a limit's bar is a solid thin track with a solid fill, never a row of dots, and only warn and limit colour it and its share", () => {
  const ring = read("ui/src/app/UsageRing.tsx");
  const css = read("ui/src/app/usage-ring.css");
  assert.doesNotMatch(ring, /lc-dotbar/, "the bar of dots is still drawn");
  assert.match(ring, /<span className="lc-lim-bar" role="meter" aria-valuemin=\{0\} aria-valuemax=\{100\} aria-valuenow=\{used\}/);
  assert.match(ring, /className="lc-lim-w" data-level=\{limitLevel\(used\)\}/);
  assert.match(css, /\.lc-lim-bar \{[^}]*height: 5px;[^}]*border-radius: var\(--lc-r-pill\);[^}]*background: var\(--l-wash-3\);/, "a thin solid track, fully round");
  assert.match(css, /\.lc-lim-bar > \* \{[^}]*border-radius: var\(--lc-r-pill\);[^}]*background: var\(--l-ink\);/, "a solid fill in ink while fine");
  assert.match(css, /\.lc-lim-w\[data-level="limit"\] \.lc-lim-bar > \* \{\s*background: var\(--l-danger\);/, "red when used up");
  assert.match(css, /\.lc-lim-w\[data-level="warn"\] \.lc-lim-p \{\s*color: var\(--l-warn-text\);/);
  assert.match(css, /\.lc-lim-w\[data-level="limit"\] \.lc-lim-p \{\s*color: var\(--l-danger-text\);/);
  assert.match(css, /\.lc-lim-p \{[^}]*text-align: right;[^}]*font-variant-numeric: tabular-nums;[^}]*color: var\(--l-ink-2\);/, "the share right-aligned in figures of one width, ink while fine");
  assert.doesNotMatch(css.slice(0, css.indexOf("/* The speed on the line")), /dotted|dashed|radial-gradient|repeating-/, "nothing dotted or dashed in the ring and its pop-up");
});

test("today's and this month's spend read as fact rows, a grey name in a fixed column and its figure in ink, under one rule after the tools, with no filled tile", () => {
  const ring = read("ui/src/app/UsageRing.tsx");
  const css = read("ui/src/app/usage-ring.css");
  assert.doesNotMatch(ring + css, /lc-lim-tile/, "the filled tiles are still there");
  assert.match(ring, /<div className="lc-lim-fact">\s*<span className="lc-lim-fn">Today<\/span>\s*<b className="lc-lim-fv">\{spend \? money\(spend\.today\) : "…"\}<\/b>/);
  assert.match(ring, /<span className="lc-lim-fn">This month<\/span>\s*<span className="lc-lim-fv">\s*<b>\{spend \? money\(spend\.month\) : "…"\}<\/b>\s*\{budget > 0 && <small> of \{money\(budget\)\}<\/small>\}/, "the month of the budget, when one is set");
  assert.match(css, /\.lc-lim-spend \{[^}]*grid-template-columns: minmax\(0, 1fr\);/, "one fact a row");
  assert.match(css, /\.lc-lim-spend \{\s*margin-top: 4px;\s*background: linear-gradient\(var\(--lc-hair\) 0 0\) center top \/ calc\(100% - 8px\) 0\.5px no-repeat;/, "no rule over the spend, 8 in from the sides");
  assert.match(css, /\.lc-lim-fact \{[^}]*grid-template-columns: 84px minmax\(0, 1fr\);[^}]*height: 28px;/, "the name isn't in a fixed column, or the row isn't a window's 28");
  assert.doesNotMatch(css, /\.lc-lim-fact \+ \.lc-lim-fact/, "a rule between the two facts");
  // Only painted hairlines between them: no fill, and no mono figure.
  assert.doesNotMatch(css.slice(css.indexOf(".lc-lim-spend {"), css.indexOf(".lc-lim-group {")), /background: (?!linear-gradient\(var\(--lc-hair\) 0 0\))|--l-font-mono/, "no fill and no mono figure");
  assert.match(css, /\.lc-lim-fn \{[^}]*color: var\(--l-ink-3\);/, "the name isn't grey");
  assert.match(css, /\.lc-lim-fv \{[^}]*font-variant-numeric: tabular-nums;[^}]*color: var\(--l-ink\);/, "the figure isn't in ink");
});

test("the speed stands on the line, the ring gone to the sidebar's foot, with no dot of its own, and its pop-up has a verdict in place of a chart of turns", () => {
  const composer = read("ui/src/app/Composer.tsx");
  const speed = read("ui/src/app/Speed.tsx");
  const under = composer.slice(composer.indexOf("const server = useEngine"), composer.indexOf("const ready = Boolean(text"));
  const at = under.indexOf("<Speed thread={thread} model={modelNow} />");
  assert.ok(at > 0, "the speed is on the line");
  assert.doesNotMatch(under, /UsageRing/, "the ring moved to the sidebar's foot (board Foot)");
  assert.match(under, /\{!mirrored && <Speed thread=\{thread\} model=\{modelNow\} \/>\}/, "not on a session mirrored from another computer, whose records are there");
  assert.doesNotMatch(speed, /lc-under-dot|l-ok\b/, "nothing but the figure moving says it's live");
  assert.match(speed, /trigger=\{<><I\.speed size=\{12\} \/><b>\{s\.tps\}<\/b>tok\/s<\/>\}/);
  assert.match(speed, /rpc\("usage\.speed", \{ threadId: thread\.id \}\)/);
  for (const words of ["Faster than usual", "Slower than usual", "Its usual here:", "First word", "Whole turn", "tool runs too", "This session", "Your models, last 7 days", "Counted only while it was writing."]) assert.ok(speed.includes(words), `the pop-up lost "${words}"`);
  assert.doesNotMatch(speed, /MenuFoot|<svg/, "no foot, and no chart");
});
