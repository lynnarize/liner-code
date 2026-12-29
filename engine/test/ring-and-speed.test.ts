/*
  The plan ring and the speed on the line under the message box (board "Plan ring and speed", approved 2026-12-07): the ring
  is bare and opens a compact pop-up of the plan's windows; the speed is counted only while the model writes, said live as a
  turn runs and kept as the last turn's after it, and its pop-up weighs it against that model's usual. Fake tools stand in
  for every model. Run with `npm test -w engine`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "./temp.ts";
import { join } from "node:path";
import type { ProviderInfo, Thread, UsageRecord } from "../../contracts/src/index.ts";
import { CHARS_PER_TOKEN, emptyUsage, speedOf, speedOver, speedVerdict, WRITING_GAP_MS } from "../../contracts/src/index.ts";
import { strokeOf } from "../../ui/src/app/brands.ts";
import { alongOf, DIAL, factsOf, ofOneTurn, pointAt, ringOf, SCALE, usualOf } from "../../ui/src/app/speed-dial.ts";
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
  assert.deepEqual(s.last, { turn: 3, provider: "claude", model: "claude-opus-5-5", tps: 60, first: 1800, seconds: 134, outputTokens: 6500, wholeTps: 6500 / 134 }, "the late count is the last turn's");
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
  assert.match(ring, /<Pop label=\{`Plan usage\. \$\{ring\.tip\}`\} side="right" [^>]*trigger=\{<UsagePie pct=\{ring\.pct\} \/>\}>/, "pressed, it opens the limits pop-up, its share said in words on its name");
  assert.match(ring, /<PopTitle>Plan usage<\/PopTitle>[\s\S]*?<Row title=\{<span data-hint="usage" className="lc-hintable">Usage and cost<\/span>\}[^\n]*chevron/, "the way to the whole page is named for it, under the windows");
  assert.match(ring, /close\(\), window\.dispatchEvent\(new CustomEvent\("lc:usage"\)\)/);
  // A foot only where bots have moved to their backup, which is news.
  assert.equal(ring.match(/<MenuFoot>/g)?.length, 1);
  assert.match(ring, /\{bots && <MenuFoot>\{bots\}<\/MenuFoot>\}/);
  // One line a window, never two: names give way with an ellipsis. 26 a line in four columns, so the bars of one tool stand under one another in the one pop-up's width.
  assert.match(css, /\n\.lc-lim-w \{[^}]*height: 26px;[^}]*white-space: nowrap;/);
  assert.match(css, /\.lc-lim-n \{[^}]*text-overflow: ellipsis;/);
  assert.match(css, /\.lc-lim-w\[data-level="warn"\] \.lc-lim-bar > \* \{\s*background: var\(--lc-amber\);/, "amber from 80%");
});

test("plan usage is drawn as the rail's other icons are, in their line and ink, with colour only for warn and a limit used up", () => {
  const ring = read("ui/src/app/UsageRing.tsx");
  const css = read("ui/src/app/usage-ring.css");
  const mark = ring.slice(ring.indexOf("export function UsagePie"), ring.indexOf("/** A window's name"));
  // A pie in the rail since 2026-12-22, where a ring was: at 36 across a thin arc said little of how much is used.
  assert.match(mark, /viewBox="0 0 256 256" fill="currentColor"/, "the icons' own grid");
  assert.match(mark, /r="104" fill="none" stroke="currentColor" strokeWidth="20"/, "the icons' own circle at their own line");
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

test("the usage pop-up shows each tool as its own group under its logo, its name and its plan in small grey", () => {
  const ring = read("ui/src/app/UsageRing.tsx");
  const css = read("ui/src/app/usage-ring.css");
  assert.match(ring, /<section className="lc-lim-group" aria-label=\{tool\.plan \? /, "a group a tool, named for a screen reader");
  assert.match(ring, /<ModelMark kind=\{markOf\(`\$\{tool\.provider\}:`\)\} size=\{16\} \/>\s*<span className="lc-lim-tool">\{tool\.label\}<\/span>/, "the tool's real logo at 16 before its name");
  assert.match(ring, /\{tool\.plan && <small>\{tool\.plan\}<\/small>\}/, "the plan beside its name");
  assert.match(css, /\.lc-lim-toolrow > small \{[^}]*color: var\(--l-ink-3\);/);
  // A menu's rule parts one tool from the next (board PopCards, 2026-12-25), and the last from the spend.
  assert.match(ring, /<\/section>\s*<Sep \/>/, "no rule between groups");
  assert.match(css, /\.lc-lim-group \{[^}]*padding: 0 9px;/, "a group doesn't stand in as a row's words do");
  assert.match(css, /\.lc-lim-r \{[^}]*color: var\(--l-ink-3\);/, "the reset time in grey");
});

test("a limit's bar is a solid thin track with a solid fill, never a row of dots, and only warn and limit colour it and its share", () => {
  const ring = read("ui/src/app/UsageRing.tsx");
  const css = read("ui/src/app/usage-ring.css");
  assert.doesNotMatch(ring, /lc-dotbar/, "the bar of dots is still drawn");
  assert.match(ring, /<span className="lc-lim-bar" role="meter" aria-valuemin=\{0\} aria-valuemax=\{100\} aria-valuenow=\{used\}/);
  assert.match(ring, /className="lc-lim-w" data-level=\{limitLevel\(used\)\}/);
  assert.match(css, /\.lc-lim-bar \{[^}]*height: 5px;[^}]*border-radius: var\(--lc-r-pill\);[^}]*background: var\(--l-wash-2\);/, "a thin solid track, fully round");
  assert.match(css, /\.lc-lim-bar > \* \{[^}]*border-radius: var\(--lc-r-pill\);[^}]*background: var\(--l-ink-2\);/, "a solid fill in ink while fine");
  assert.match(css, /\.lc-lim-w\[data-level="limit"\] \.lc-lim-bar > \* \{\s*background: var\(--l-danger\);/, "red when used up");
  assert.match(css, /\.lc-lim-w\[data-level="limit"\] \.lc-lim-p \{\s*color: var\(--l-danger-text\);/);
  assert.match(css, /\.lc-lim-p \{[^}]*text-align: right;[^}]*font-variant-numeric: tabular-nums;/, "the share right-aligned in figures of one width");
  assert.doesNotMatch(css.slice(0, css.indexOf("/* The speed on the line")), /dotted|dashed|radial-gradient|repeating-/, "nothing dotted or dashed in the ring and its pop-up");
});

test("today's and this month's spend read as fact rows under a rule after the tools, the month beside its budget when one is set", () => {
  const ring = read("ui/src/app/UsageRing.tsx");
  assert.match(ring, /<PopFact name="Today" value=\{spend \? money\(spend\.today\) : "…"\} \/>/);
  assert.match(ring, /<PopFact name="This month" note=\{budget > 0 \? `of \$\{money\(budget\)\}` : undefined\} value=\{spend \? money\(spend\.month\) : "…"\} \/>/, "the month of the budget, when one is set");
  // A fact is every pop-up's (ui.tsx PopFact): its figure at the row's end, in figures of one width.
  assert.doesNotMatch(read("ui/src/app/usage-ring.css"), /\.lc-lim-(fact|spend|tile)/, "the spend has a look of its own");
  assert.match(read("ui/src/app/app.css"), /\.lc-pop-fact > b \{[^}]*font-variant-numeric: tabular-nums;/);
});

test("the speed stands on the line, the ring gone to the sidebar's foot, with no dot of its own, and its pop-up is a dial with a verdict in words", () => {
  const composer = read("ui/src/app/Composer.tsx");
  const speed = read("ui/src/app/Speed.tsx");
  const under = composer.slice(composer.indexOf("const server = useEngine"), composer.indexOf("const ready = Boolean(text"));
  const at = under.indexOf("<Speed thread={thread} model={modelNow} />");
  assert.ok(at > 0, "the speed is on the line");
  assert.doesNotMatch(under, /UsageRing/, "the ring moved to the sidebar's foot (board Foot)");
  assert.match(under, /\{!mirrored && <Speed thread=\{thread\} model=\{modelNow\} \/>\}/, "not on a session mirrored from another computer, whose records are there");
  assert.doesNotMatch(speed, /lc-under-dot|l-ok\b/, "nothing but the figure moving says it's live");
  // Words alone on the line, with no gauge before the figure and no shield before the access level (the owner, 2026-12-28).
  assert.match(speed, /trigger=\{<><b>\{\w+(?:\.tps)?\}<\/b>tok\/s<\/>\}/);
  assert.match(composer, /\{!accessUnder && <LevelIcon size=\{14\} \/>\}/);
  assert.match(composer, /\{!accessUnder && <I\.lock size=\{14\} \/>\}/);
  assert.match(speed, /rpc\("usage\.speed", \{ threadId: thread\.id \}\)/);
  for (const words of ["Faster than usual", "Slower than usual", "Not enough turns yet to know its usual", "First word", "The turn", "Wrote", "Your models, last 7 days", "Counted only while it was writing.", "Counted over the whole turn, its steps and all."]) assert.ok(speed.includes(words), `the pop-up lost "${words}"`);
  // Two figures nobody asked for left with the dial (board Speed, look A, 2026-12-28).
  for (const words of ["Whole turn\"", "This session\""]) assert.ok(!speed.includes(words), `the pop-up still says ${words}`);
  assert.doesNotMatch(speed, /MenuFoot/, "no foot");
  // One drawing, the dial, which says itself to who can't see it.
  assert.equal(speed.match(/<svg/g)?.length, 1);
  assert.match(speed, /<svg [^>]*role="img" aria-label=\{rings\.map\(ringSaid\)/);
  // A lead that hasn't written yet has no figure, and the last turn's facts are never said of the one that runs.
  assert.match(speed, /\.\.\.\(s\.tps > 0 \? \{ tps: s\.tps \} : \{\}\)/);
  assert.match(speed, /const \{ running, s, last \} = ofOneTurn\(thread, info, asked\?\.turn === turn\);/);
});

test("the speed's pop-up is of one turn: one that runs begins with no figure and says no facts, and a 0 is no fact", () => {
  const last = { turn: 1, provider: "claude" as const, model: "m", tps: 40, first: 900, seconds: 30, outputTokens: 900 };
  const info = { last, models: [] };
  const old = { tps: 40, turn: 1 };
  assert.deepEqual(ofOneTurn({ status: "done", turns: 1, speed: old }, info, true), { running: false, s: old, last });
  // Turn 2 has begun and nothing of it is timed; then a brief of it has ended, with no word coming right now.
  assert.deepEqual(ofOneTurn({ status: "running", turns: 2, speed: old }, info, true), { running: true, s: { tps: 0 } });
  const brief = { tps: 0, turn: 2, sidekick: { tps: 1000, ref: "codex:x" } };
  assert.deepEqual(ofOneTurn({ status: "running", turns: 2, speed: brief }, { models: [] }, true), { running: true, s: brief }, "the turn before's facts under the running one's");
  assert.equal(ofOneTurn({ status: "waiting", turns: 2, speed: old }, info, true).running, true, "it waits on you in the middle of a turn");
  assert.equal(ofOneTurn({ status: "waiting", turns: 1, speed: old }, info, true).running, false, "it waits on you after its turn");
  assert.equal(ofOneTurn({ status: "done", turns: 1, speed: old }, info, false).last, undefined, "an answer from before the turn ended");
  assert.deepEqual(factsOf({ first: 12, seconds: 0.4, outputTokens: 0 }), { seconds: 0.4 });
  assert.deepEqual(factsOf(last), { first: 0.9, seconds: 30, wrote: 900 });
});

test("a turn stopped before a word leaves the figure of the turn before, and what the pop-up says is of that turn, whichever model the stopped one ran on", () => {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-spd-stop-")));
  const now = Date.now();
  store.putProject({ id: "p", name: "p", path: store.home, git: false, createdAt: now });
  const put = (speed: Thread["speed"]) => store.putThread({ id: "t", projectId: "p", title: "Work", agent: "@codex:gpt-6-luna", status: "idle", access: "full", turns: 2, usage: emptyUsage(), createdAt: now, updatedAt: now, speed });
  const rec = (o: Partial<UsageRecord>): UsageRecord => ({ at: now - 60_000, threadId: "t", projectId: "p", agent: "a", provider: "claude", model: "claude-opus-5-5", inputTokens: 0, outputTokens: 900, cacheReadTokens: 0, costUsd: 0, seconds: 30, turn: 1, writing: 10, wrote: 540, first: 900, ...o });
  store.logUsage(rec({}));
  store.logUsage(rec({ turn: 2, provider: "codex", model: "gpt-6-luna", outputTokens: 0, seconds: 0.4, writing: undefined, wrote: undefined, first: undefined }));
  // With its turn, and one saved before figures had theirs.
  for (const speed of [{ tps: 54, turn: 1 }, { tps: 54 }]) {
    put(speed);
    const { last } = speedInsight(store, "t", now);
    assert.deepEqual([last?.turn, last?.model, last?.outputTokens], [1, "claude-opus-5-5", 900]);
  }
  put({ tps: 0, turn: 3, sidekick: { tps: 900, live: true } });
  assert.equal(speedInsight(store, "t", now).last, undefined, "a turn that runs has no record yet, and the one before isn't it");
});

test("under a pair's names what doesn't fit beside the verdict goes under it, inside the card, and is whole in a title", () => {
  const css = read("ui/src/app/speed.css");
  assert.match(css, /\.lc-dial-who > span \+ span \{\s*flex-wrap: wrap;/);
  assert.match(css, /\.lc-dial-who > span \+ span > small \{\s*flex: 0 1 auto;\s*min-width: 0;\s*max-width: 100%;/);
  assert.match(read("ui/src/app/Speed.tsx"), /<small title=\{says\}>\{says\}<\/small>\s*\{wrote && <small title=\{wrote\}>/);
});

test("a figure saved while a turn was writing is gone after a restart, and one of a turn that ended stays", () => {
  const home = mkdtempSync(join(tmpdir(), "lc-speed-cut-"));
  const base = { projectId: "p", agent: "@claude:opus", title: "One", status: "waiting", access: "ask", turns: 1, createdAt: 1, updatedAt: 1 };
  const speeds = { cut: { tps: 24, live: true }, helper: { tps: 0, sidekick: { tps: 30, live: true } }, ended: { tps: 40 }, whole: { tps: 12, whole: true, turn: 1 } };
  writeFileSync(join(home, "state.json"), JSON.stringify({ projects: [], threads: Object.entries(speeds).map(([id, speed]) => ({ ...base, id, speed })), settings: { onboarded: true } }));
  const store = new Store(home);
  assert.deepEqual(store.threads.map((t) => [t.id, t.speed]), [["cut", undefined], ["helper", undefined], ["ended", speeds.ended], ["whole", speeds.whole]]);
});

test("the dial goes from 10 to 2000 tokens a second, each ten times as far as the last, and what is slower or faster stays on its ends", () => {
  assert.equal(alongOf(10), 0);
  assert.equal(alongOf(2000), 1);
  for (const [tps, at] of [[0, 0], [-5, 0], [3, 0], [9000, 1], [Infinity, 1]] as const) assert.equal(alongOf(tps), at, `${tps}`);
  assert.ok(Math.abs(alongOf(100) - alongOf(10) - (alongOf(1000) - alongOf(100))) < 1e-9, "10 to 100 is not as long as 100 to 1000");
  assert.ok(alongOf(41) > 0.2 && alongOf(41) < 0.35 && alongOf(1302) > 0.85, "a slow and a fast model don't both read");
  // The ends of a ring, and its top.
  assert.deepEqual([pointAt(0, 110), pointAt(0.5, 110), pointAt(1, 110)], [{ x: DIAL.x - 110, y: DIAL.y }, { x: DIAL.x, y: DIAL.y - 110 }, { x: DIAL.x + 110, y: DIAL.y }]);
  assert.equal(ringOf(110), `M${DIAL.x - 110} ${DIAL.y}A110 110 0 0 1 ${DIAL.x + 110} ${DIAL.y}`);
  // The line at the usual lies on the ring's own radius, 2.5 past both edges of a ring 12 thick, and on the end for one off the scale.
  const far = (d: string) => [...d.matchAll(/([\d.]+) ([\d.]+)/g)].map((m) => Math.hypot(Number(m[1]) - DIAL.x, Number(m[2]) - DIAL.y));
  for (const usual of [4, 41, 763, 5000]) assert.deepEqual(far(usualOf(usual, 110, 12)).map((n) => Math.round(n * 10) / 10), [101.5, 118.5]);
  // Every word of the scale is inside the drawing, whose pop-up cuts off what is past it.
  assert.deepEqual(SCALE.map((m) => m.tps), [10, 100, 1000]);
  for (const m of SCALE) assert.ok(m.x > 8 && m.x < DIAL.w - 8 && m.y >= 11 && m.y <= DIAL.h - 3, `${m.tps} is cut off at ${m.x}, ${m.y}`);
});

test("the dial is drawn in its maker's colour, a pair that reads as one in two shades, and its sweep plays neither at Quick nor under Reduce motion", () => {
  assert.deepEqual(strokeOf("deepseek"), ["#4D6BFE"]);
  assert.equal(strokeOf("gemini").length, 4, "a gradient is a stroke's own colours, not a CSS one");
  assert.deepEqual([strokeOf("openai"), strokeOf("other")], [["var(--lc-bw)"], ["var(--lc-bw)"]], "ink for a maker in black and white, or with no colour");
  assert.notDeepEqual(strokeOf("openai", true), strokeOf("openai"));
  assert.match(read("ui/src/app/Speed.tsx"), /lighter: alike\(markOf\(lead\.ref\), markOf\(ref\)\)/);
  const css = read("ui/src/app/speed.css");
  assert.match(css, /html\[data-motion="quick"\] \.lc-dial-fill \{\s*animation: none;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lc-dial-fill,[^}]*animation: none;/);
});

test("the speed's pop-up has a pair's sidekick apart from its lead: that turn's briefs together, against that model's own usual, and never in the lead's figures", () => {
  const store = new Store(mkdtempSync(join(tmpdir(), "lc-spd-pair-")));
  const now = Date.now();
  const lead = (o: Partial<UsageRecord>): UsageRecord => ({ at: now - 60_000, threadId: "t", projectId: "p", agent: "@claude:claude-opus-5-5", provider: "claude", model: "claude-opus-5-5", inputTokens: 0, outputTokens: 900, cacheReadTokens: 0, costUsd: 0, seconds: 30, worked: 30, turn: 1, writing: 10, wrote: 400, ...o });
  const side = (o: Partial<UsageRecord>): UsageRecord => ({ ...lead({}), agent: "sidekick", provider: "codex", model: "gpt-6-luna", turn: undefined, worked: undefined, during: 1, seconds: 20, outputTokens: 5000, writing: 5, wrote: 3000, first: 700, ...o });
  for (const threadId of ["t", "u", "v"]) store.logUsage(side({ threadId, wrote: 2000 }));
  store.logUsage(lead({ turn: 1 }));
  // The last turn: two briefs, then the lead's own record as the turn ends.
  store.logUsage(side({ during: 2, first: 900 }));
  store.logUsage(side({ during: 2, writing: 5, wrote: 5000 }));
  store.logUsage(lead({ turn: 2 }));
  const s = speedInsight(store, "t", now);
  assert.equal(s.last!.tps, 40);
  assert.deepEqual(s.session, { tps: 40 }, "the sidekick's writing is in the lead's session figure");
  assert.deepEqual(s.sidekick, { provider: "codex", model: "gpt-6-luna", tps: 800, first: 900, seconds: 40, outputTokens: 10000, briefs: 2, usual: 400, session: { tps: 10000 / 15 } });
  assert.deepEqual(s.models.map((m) => [m.model, m.turns]), [["gpt-6-luna", 5], ["claude-opus-5-5", 2]], "a model that only ever was a sidekick isn't among yours");
  // A later turn with no brief has no sidekick to say.
  store.logUsage(lead({ turn: 3 }));
  assert.equal(speedInsight(store, "t", now).sidekick, undefined);
});
