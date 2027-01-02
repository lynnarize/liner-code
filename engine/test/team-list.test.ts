/*
  What a team says of itself in the session's list, the small rail, the panel and the chat's card (ui/src/app/team-list.ts),
  without a page, and what its rows may never do (TeamRow.tsx, TeamList.tsx, Crew.tsx, team-list.css).
  Run with `node --test engine/test/team-list.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Item } from "../../contracts/src/index.ts";
import type { SwarmMember, SwarmSnapshot } from "../../contracts/src/swarm.ts";
import { atOnce, barOf, barParts, cameIn, canPause, cardShows, doneSays, doneShare, foldedSays, folderInTheWay, groupsOf, isCrowd, jobOf, kindOf, lineEnd, lineTip, listed, noFiles, onePress, postText, postTo, putAway, readyOf, restWords, sentTeam, SHOWN_MAX, standing, stepWords, takesList, teamOf, teamSays, timeSaid, toldOthers, whoLine, writtenSoFar, type Sent } from "../../ui/src/app/team-list.ts";
import { agentClock, nextChange } from "../../ui/src/app/agent-clock.ts";

/** The line under a job, as a row draws its two pieces. */
const said = (...a: Parameters<typeof whoLine>) => Object.values(whoLine(...a)).filter(Boolean).join(" · ");
const app = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
const NOW = 1_000_000_000;
const min = 60_000;
const m = (name: string, o: Partial<SwarmMember> = {}): SwarmMember => ({ name, role: "Writer", model: "claude:claude-opus-5-5", state: "working", workspace: "share", mode: "write", channels: [], brief: `Do ${name}.`, lastReadSeq: 0, tokens: 0, costUsd: 0, itemId: `it-${name}`, ...o });
const at = (name: string, mins: number, o: Partial<SwarmMember> = {}) => m(name, { startedAt: NOW - mins * min, ...o });
/** Its turn ended with a report on the board, as every turn's does. */
const over = (name: string, o: Partial<SwarmMember> = {}) => m(name, { state: "hibernated", startedAt: NOW - 9 * min, lastPostAt: NOW - 5 * min, ...o });
const lead = m("coordinator", { role: "Coordinator", state: "waiting" });
const snap = (members: SwarmMember[], o: Partial<SwarmSnapshot> = {}): SwarmSnapshot => ({ threadId: "t", mode: "swarm", active: true, maxActive: 2, hibernateSec: 30, stallMonitor: true, members: [lead, ...members], posts: [], activeSlots: 0, queuedCount: 0, hibernatedCount: 0, rssMb: 0, updatedAt: NOW, ...o });
const row = (name: string, seconds: number): Item => ({ kind: "tool", id: `it-${name}`, turn: 1, at: 0, tool: "liner.swarm", toolKind: "task", title: name, status: "done", seconds }) as Item;
const ask = (title: string): Item => ({ kind: "approval", id: "a", turn: 1, at: 0, tool: "Bash", title, risk: "low", fields: [], state: "asking" }) as Item;

const five = () => [over("scout", { role: "Explorer", brief: "Found where each month is loaded" }), over("data", { brief: "Loads a whole year at once", ready: true }), at("chart", 4, { brief: "Drawing the year view" }), at("tests", 1, { brief: "Running 42 tests" }), m("copy", { state: "queued", brief: "Writes the labels next" })];

test("A Swarm in the list says how far it is, who works with the job first, and everyone else in one line", () => {
  const t = teamOf(snap(five()), [row("scout", 130), row("data", 190)]);
  assert.deepEqual(teamSays(t), { words: "2 of 5 done" }, "the lead is counted as one more agent, or a finished one isn't done");
  assert.deepEqual(barOf(t), ["tick", "tick", "run", "run", "ring"], "the bar isn't the finished first, then who works, then who waits");
  const { rows, rest } = listed(t);
  assert.deepEqual(rows.map((r) => [r.job, said(r, NOW)]), [["Drawing the year view", "@chart · 4m"], ["Running 42 tests", "@tests · 1m"]]);
  assert.equal(restWords(rest), "1 waits, 2 finished");
  assert.deepEqual(rest.map((r) => said(r, NOW)), ["@copy · waits", "@scout · finished", "@data · finished"]);
});

test("In the panel a Swarm stands under Working, Waiting and Finished, and a Teamwork under who leads, builds and checks", () => {
  const swarm = groupsOf(teamOf(snap(five()), [row("scout", 130), row("data", 190)]));
  assert.deepEqual(swarm.map((g) => g.name), ["Working", "Waiting", "Finished"]);
  assert.deepEqual(swarm.flatMap((g) => g.rows.map((r) => said(r, NOW, { role: true, bare: true }))), ["@chart · Writer · 4m", "@tests · Writer · 1m", "@copy · Writer", "@scout · Explorer · 2m", "@data · Writer · 3m"]);
  const team = groupsOf(teamOf(snap([at("orch", 6, { role: "Project Orchestrator", canDelegate: true }), over("style"), at("tiles", 3), at("reader", 1, { role: "Explorer" }), m("auditor", { role: "Victory Auditor", audit: true, state: "queued" })], { mode: "teamwork" }), []));
  assert.deepEqual(team.map((g) => [g.name, g.rows.map((r) => said(r, NOW))]), [["Leads", ["Orchestrator · 6m"]], ["Builds", ["Writer · finished", "Writer · 3m", "Explorer · 1m"]], ["Checks", ["Auditor · waits"]]]);
});

test("A Teamwork with nobody but its lead to hand the work out shows the lead under Leads, and never counts it", () => {
  const t = teamOf(snap([at("a", 2), over("b")], { mode: "teamwork" }), []);
  assert.deepEqual(groupsOf(t)[0].rows.map((r) => r.who), ["Lead"]);
  assert.equal(teamSays(t).words, "1 of 2 done");
  assert.equal(barOf(t).length, 2);
  assert.equal(restWords(listed(t).rest), "1 finished", "the lead that waits is counted among the agents that wait");
});

test("One that asks leads the list with what it asks, in the only colour a row takes, and the team says so before how far it is", () => {
  const t = teamOf(snap(five()), [ask("@chart: May it add a chart library?")]);
  assert.deepEqual(teamSays(t), { words: "1 asks you", asks: true });
  assert.deepEqual(barOf(t), ["tick", "tick", "ask", "run", "ring"]);
  const first = listed(t).rows[0];
  assert.equal(first.job, "May it add a chart library?", "the name the engine puts before the ask is said twice");
  assert.equal(said(first, NOW), "@chart · asks you");
  // The lead's own question stands in the chat, and is no agent's.
  assert.equal(teamSays(teamOf(snap(five()), [ask("Run npm install")])).asks, undefined);
});

test("A paused team says who was cut off, who had finished and who had not begun", () => {
  const paused = { reason: "stopped" as const, at: NOW };
  const team = snap([over("done"), over("warm", { state: "stopped" }), at("cut", 4, { state: "stopped", held: true, lastPostAt: NOW }), m("never", { state: "hibernated", startedAt: undefined, held: true })], { paused });
  const t = teamOf(team, []);
  assert.deepEqual(t.rows.map((r) => r.kind), ["tick", "tick", "held", "ring"], "a pause stops the ones that had finished too, and they are still finished; one that had posted before it was cut off is not");
  assert.equal(said(t.rows[2], NOW), "@cut · paused");
  assert.deepEqual(barOf(t), ["tick", "tick", "held", "ring"]);
});

test("One whose turn is over is done while its tool is still warm, as the engine has it", () => {
  const t = teamOf(snap([over("a", { state: "waiting" }), at("b", 1)]), []);
  assert.equal(teamSays(t).words, "1 of 2 done");
  assert.deepEqual(barOf(t), ["tick", "run"]);
});

test("One the person stopped, one that could not start, and one that waits for the agents it sent are not finished", () => {
  const kind = (x: SwarmMember, others: SwarmMember[] = []) => kindOf(x, snap([x, ...others]), new Map());
  assert.equal(kind(at("a", 3, { state: "stopped", now: "Stopped" })), "stop");
  assert.equal(kind(at("a", 3, { state: "stopped", now: "Could not start: no key" })), "fail");
  assert.equal(kind(over("a", { canDelegate: true }), [at("kid", 1, { parent: "a" })]), "ring", "an orchestrator whose agents still work reads as finished");
  assert.equal(kind(over("a", { canDelegate: true }), [over("kid", { parent: "a" })]), "tick");
  assert.equal(kind(m("a", { state: "skipped" })), "skip");
  assert.equal(teamSays(teamOf(snap([over("a"), m("b", { state: "skipped" })]), [])).words, "All done", "a part the team did not need keeps it from being done");
  assert.equal(teamOf(snap([over("a"), m("gone", { state: "killed" })]), []).rows.length, 1, "one that was ended for good still has a row");
});

test("Twelve agents fit: the ones at work in sight, the rest in one line, and a crowd at work never fills the page", () => {
  const twelve = [...Array.from({ length: 6 }, (_, i) => over(`d${i}`)), at("chart", 4), at("tests", 1), m("print", { startedAt: NOW - 40_000 }), ...Array.from({ length: 3 }, (_, i) => m(`w${i}`, { state: "queued" }))];
  const t = teamOf(snap(twelve), []);
  assert.equal(teamSays(t).words, "6 of 12 done");
  assert.equal(barOf(t).length, 12);
  const { rows, rest } = listed(t);
  assert.deepEqual(rows.map((r) => said(r, NOW)), ["@chart · 4m", "@tests · 1m", "@print · 40s"]);
  assert.equal(restWords(rest), "3 wait, 6 finished");
  const crowd: Sent[] = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, name: "Explore", task: `Look at ${i}`, state: "running", at: NOW, stops: true }));
  const many = listed(sentTeam(crowd, false));
  assert.equal(many.rows.length, SHOWN_MAX);
  assert.equal(restWords(many.rest), "6 more");
});

/** A team of a hundred: 2 ask, 10 work, 60 wait, 28 are done. */
const hundred = () => teamOf(snap([at("a0", 3), at("a1", 2), ...Array.from({ length: 10 }, (_, i) => at(`w${i}`, 1 + i)), ...Array.from({ length: 60 }, (_, i) => m(`q${i}`, { state: "queued" })), ...Array.from({ length: 28 }, (_, i) => over(`d${i}`))]), [ask("@a0: Run npm install"), { ...ask("@a1: Which plan is the default?"), id: "b" } as Item]);

test("In the session's list a hundred agents are who asks and three headings: Working open with six and the rest counted, Waiting and Finished folded", () => {
  const { asks, groups } = standing(hundred());
  assert.deepEqual(asks.map((r) => r.job), ["Run npm install", "Which plan is the default?"]);
  assert.deepEqual(groups.map((g) => [g.name, g.n, g.open]), [["Working", 10, true], ["Waiting", 60, false], ["Finished", 28, false]]);
  assert.equal(groups[0].most, SHOWN_MAX);
  assert.equal(asks.length + groups.reduce((n, g) => n + g.n, 0), 100, "somebody is counted twice or left out");
  const list = app("TeamList.tsx");
  // Who asks stands before every heading, in two lines as anywhere; the rest of a group is one press away.
  assert.ok(list.indexOf("{asks.map(whole)}") > 0 && list.indexOf("{asks.map(whole)}") < list.indexOf("{groups.map((g) => {"));
  assert.match(list, /\{`\$\{g\.rows\.length - rows\.length\} more`\}/);
  assert.match(list, /aria-expanded=\{isOpen\(g\)\}/);
});

test("One that is paused, that failed or that was stopped has a heading of its own in the list, never a place under Finished", () => {
  const paused = teamOf(snap([at("cut", 4, { state: "stopped", held: true }), over("done"), m("next", { state: "queued", held: true })], { paused: { reason: "stopped", at: NOW } }), []);
  assert.deepEqual(standing(paused).groups.map((g) => [g.name, g.n, g.open]), [["Paused", 1, true], ["Waiting", 1, false], ["Finished", 1, false]]);
  const mixed = teamOf(snap([at("on", 1), at("bad", 3, { state: "stopped", now: "Could not start: no key" }), at("off", 3, { state: "stopped", now: "Stopped" }), over("done"), m("none", { state: "skipped" })]), []);
  assert.deepEqual(standing(mixed).groups.map((g) => [g.name, g.n]), [["Working", 1], ["Failed", 1], ["Stopped", 1], ["Finished", 1], ["Not needed", 1]]);
  assert.equal(standing(mixed).groups.find((g) => g.name === "Failed")!.open, true, "a failure is folded away");
  // It says in what way, in red, and so does its heading's count.
  assert.match(app("TeamList.tsx"), /r\.kind === "fail" \? whole\(r\) :/);
  assert.match(app("team-list.css"), /\.lc-squad-stand\[data-k="fail"\] > em \{\s*color: var\(--l-danger-text\);/);
});

test("The lead stands first under Working while it works on something itself, and is never one of those counted", () => {
  const all = teamOf(snap([at("a", 2), over("b")], { mode: "teamwork", members: [{ ...lead, state: "working", startedAt: NOW - min }, at("a", 2), over("b")] }), []);
  const working = standing(all).groups[0];
  assert.deepEqual([working.name, working.n, working.rows.map((r) => r.who)], ["Working", 1, ["Lead", "Writer"]]);
  const rests = teamOf(snap([at("a", 2), over("b")], { mode: "teamwork" }), []);
  assert.equal(standing(rests).groups.flatMap((g) => g.rows).some((r) => r.extra), false, "a lead that waits is one of the agents that wait");
});

test("Over the groups the team's row says how far it is though someone asks, whose rows stand right under it, and the rail and the card still say the ask first", () => {
  assert.equal(doneSays(hundred()), "28 of 100 done");
  assert.deepEqual(teamSays(hundred()), { words: "2 ask you", asks: true });
  assert.match(app("TeamList.tsx"), /\{grouped \? <em>\{doneSays\(team\)\}<\/em> : <em data-asks=\{says\.asks\}>\{says\.words\}<\/em>\}/);
  // The button's name says both, for one who hears it.
  assert.match(app("TeamList.tsx"), /aria-label=\{`\$\{teamName\(team\.kind\)\}, \$\{says\.words\}`\}/);
});

test("A one-line agent says its job and its time, and its tooltip who does it, on which model, and what it does now", () => {
  const [r] = teamOf(snap([at("chart", 4, { job: "Year view", now: "Edit src/year.tsx" })]), []).rows;
  assert.equal(lineEnd(r, NOW), "4m");
  assert.equal(lineTip(r, "Opus 5.5"), "Year view\n@chart \u00b7 Writer \u00b7 Opus 5.5\nNow: Edit src/year.tsx");
  const [waits, done] = teamOf(snap([m("a", { state: "queued" }), over("b")]), [row("a", 60), row("b", 130)]).rows;
  assert.equal(lineEnd(waits, NOW), "", "one that waits says how long its last turn took");
  assert.equal(lineEnd(done, NOW), "2m");
  assert.equal(lineTip(done), "Do b\n@b \u00b7 Writer");
});

test("A hundred agents are not drawn again as time goes by or one of them moves on: each line is given words alone, and only the times in sight are watched", () => {
  assert.match(app("TeamRow.tsx"), /export const AgentLine = memo\(function AgentLine\(/);
  const list = app("TeamList.tsx");
  assert.match(list, /const now = useMinute\(\[\.\.\.asks, \.\.\.groups\.flatMap\(shown\)\]\);/, "agents behind a folded heading keep the clock going");
  assert.match(list, /const open = useCallback\(\(item: string\) => showAgent\(id, item\), \[id\]\);/);
  const line = /<AgentLine [^\n]*\/>/.exec(list)![0];
  assert.doesNotMatch(line, /row=\{|=\{\(\)|=> |style=/, "it is given something new every time the team is read");
});

test("How you left the groups is kept while the app is open, and a group that is folded and opened again is its first rows once more", () => {
  const list = app("TeamList.tsx");
  assert.match(list, /const folds = new Map</);
  assert.match(list, /useState\(\(\) => folds\.get\(id\) \?\? \{\}\)/);
  assert.match(list, /leave\(g\.key, \{ open: !isOpen\(g\) \}\)/);
});

test("From 20 agents a team is a crowd, those that wait counted and its lead not, and the small rail says how much of it is done in percent", () => {
  const of = (n: number, done = 0) => teamOf(snap([at("on", 1), ...Array.from({ length: done }, (_, i) => over(`d${i}`)), ...Array.from({ length: n - 1 - done }, (_, i) => m(`q${i}`, { state: "queued" }))]), []);
  assert.deepEqual([19, 20].map((n) => isCrowd(of(n))), [false, true]);
  assert.equal(doneShare(hundred()), 28);
  assert.equal(doneShare(of(200, 199)), 99, "it says all is done while one works");
  const rail = app("TeamList.tsx");
  assert.match(rail, /const far = !asks && isCrowd\(team\) && canPause\(team\) \? `\$\{doneShare\(team\)\}%` : undefined;/, "a hand that asks, a pause or a team at rest has a percentage");
  assert.match(rail, /\{\(far \|\| n > 0\) && <b>\{far \?\? n\}<\/b>\}/);
});

test("The agents a model sent by itself read as the same rows under Agents, and the one at work is the one that asks", () => {
  const sent: Sent[] = [{ id: "1", name: "Explore", task: "Reading how tides load", state: "running", at: NOW - 48_000, stops: true, now: "Read a.ts" }, { id: "2", name: "Test runner", task: "Running npm test", state: "done", at: NOW - 90_000, seconds: 12, stops: true }, { id: "3", name: "Explore", task: "", state: "failed", at: NOW, stops: true }];
  const t = sentTeam(sent, false);
  assert.equal(teamSays(t).words, "1 of 3 done");
  assert.deepEqual(t.rows.map((r) => said(r, NOW, { team: "agents" })), ["Explore · 48s", "Test runner · finished", "ran into a problem"], "a name that stands as the job is said twice");
  assert.deepEqual(t.rows.map((r) => Boolean(r.stops)), [true, false, false], "one that ended can still be stopped, or one at work can't");
  assert.equal(sentTeam(sent, true).rows[0].kind, "ask");
  assert.equal(sentTeam([sent[0], { ...sent[0], id: "9" }], true).rows.some((r) => r.kind === "ask"), false, "with two at work nobody knows whose ask it is");
});

test("Agents briefed in the same first words go by their names in the list, so you can tell which one you stop", () => {
  const sent = (name: string, task: string): Sent => ({ id: name + task, name, task, state: "running", at: 1, stops: true });
  const jobs = (...all: Sent[]) => sentTeam(all, false).rows.map((r) => r.job);
  const brief = (n: number) => `In the working folder /app, read src/p${n}.ts.`;
  assert.deepEqual(jobs(sent("Scout", brief(1)), sent("Tester", brief(2)), sent("Sleeper", "Run the tests")), ["Scout: In the working folder /app, read src/p1.ts", "Tester: In the working folder /app, read src/p2.ts", "Run the tests"]);
  assert.deepEqual(jobs(sent("Explore", brief(1)), sent("Explore", brief(2))), ["In the working folder /app, read src/p1.ts", "In the working folder /app, read src/p2.ts"], "one name for all tells nothing");
});

test("What is ready stands under Changes: a part by its name, several by their number, all of it, and what stands in the way", () => {
  const plan = { goal: { title: "", line: "" }, tasks: { data: "Year data", chart: "Draw the year view" }, threads: [] };
  const ready = (o: Partial<SwarmSnapshot>, committed = false) => readyOf(snap(five(), { plan, ...o }), committed);
  assert.equal(ready({})!.words, "Year data is ready");
  assert.equal(ready({ members: [over("chart", { ready: true })] })!.words, "@chart's work is ready", "an order (Draw the year view) stands before is ready");
  assert.equal(ready({ mode: "teamwork", members: [over("chart", { ready: true })] })!.words, "Writer's work is ready");
  assert.equal(ready({ members: ["a", "b", "c"].map((n) => over(n, { ready: true })) })!.words, "3 parts are ready");
  assert.equal(ready({ members: [over("a")] }), null, "news with nothing ready");
  const gather = { at: NOW, parts: ["data"] };
  for (const state of ["joining", "sorting"] as const) assert.deepEqual(ready({ gather: { ...gather, state } }), { kind: "busy", words: "Putting it together" });
  assert.equal(ready({ gather: { ...gather, state: "ready" } })!.words, "Everything is ready");
  assert.equal(ready({ gather: { ...gather, state: "ready" } }, true), null, "committed, it is still news");
  assert.equal(ready({ gather: { ...gather, state: "ready", left: [{ name: "x", why: "stopped" }] } })!.words, "Ready, 1 part left out", "it says everything is ready with a part left out");
  assert.deepEqual(ready({ gather: { ...gather, state: "asks", text: "You changed a.ts too." } }), { kind: "asks", words: "You changed a.ts too." });
});

test("While two edits are joined the lead has a row, is not one more agent to finish, and is gone from the count afterwards", () => {
  const all = [over("a"), over("b")];
  const sorting = teamOf(snap([...all, m("lead", { startedAt: NOW - 12_000 })], { gather: { state: "sorting", at: NOW, parts: ["a", "b"], files: ["x.ts"], by: "lead" } }), []);
  assert.equal(teamSays(sorting).words, "All done");
  assert.deepEqual(listed(sorting).rows.map((r) => [r.job, said(r, NOW)]), [["Joining two edits", "Lead · 12s"]]);
  const after = teamOf(snap([...all, over("lead", { role: "Lead", parent: "coordinator", landed: true })], { gather: { state: "ready", at: NOW, parts: ["a", "b"] } }), []);
  assert.equal(teamSays(after).words, "All done");
  assert.equal(restWords(listed(after).rest), "2 finished", "the engine names it only while it joins, and then it counted as an agent");
  assert.equal(barOf(after).length, 2);
  assert.equal(teamSays(teamOf(snap([...all, over("lead", { role: "Lead", parent: "coordinator" })]), [])).words, "All done", "the next round has no gathering to name it");
  const by = (files: string[]) => teamOf(snap([...all, over("lead", { role: "Lead", parent: "coordinator", files: files.map((path) => ({ path, status: "modified" as const, added: 1, removed: 0 })) })]), []).rows.at(-1)!.job;
  assert.deepEqual([by([]), by(["x.ts"]), by(["x.ts", "y.ts", "z.ts"])], ["Joined two edits", "Joined two edits", "Joined edits in 3 files"]);
  const own = teamOf(snap(all, { gather: { state: "sorting", at: NOW - 5000, parts: ["a", "b"], files: ["x.ts", "y.ts"], by: "coordinator" } }), []);
  assert.deepEqual(listed(own).rows.map((r) => [r.job, r.who]), [["Joining edits in 2 files", "Lead"]]);
});

test("An agent's time moves on every ten seconds under a minute and once a minute after, never each second", () => {
  assert.deepEqual([undefined, 0, 48.9, 60, 299, 3900].map(timeSaid), ["", "0s", "48s", "1m", "4m", "1h 5m"]);
  assert.equal(nextChange([NOW], NOW), 10_000);
  assert.equal(nextChange([NOW - 57_000], NOW), 3000, "the last ten seconds end at the minute");
  assert.equal(nextChange([NOW - 60_000], NOW), 60_000);
  assert.equal(nextChange([NOW - 90_000], NOW), 30_000);
  assert.equal(nextChange([NOW - 90_000, NOW - 4000], NOW), 6000, "one under a minute waits for one past it");
});

test("One timer moves every agent's time, and there is none while nobody shown works or the window is hidden", () => {
  let now = NOW;
  let hidden = false;
  const timers = new Map<number, { run: () => void; at: number }>();
  let id = 0;
  const clock = agentClock({ now: () => now, set: (run, ms) => (timers.set(++id, { run, at: now + ms }), id), clear: (t) => void timers.delete(t as number), hidden: () => hidden });
  const next = () => {
    const [[key, t]] = timers;
    timers.delete(key);
    now = t.at;
    t.run();
  };
  let list = 0;
  let panel = 0;
  assert.equal(timers.size, 0);
  clock.watch([], () => list++);
  assert.equal(timers.size, 0, "it runs with nobody at work");
  const shutList = clock.watch([NOW], () => list++);
  const shutPanel = clock.watch([NOW - 90_000], () => panel++);
  assert.equal(timers.size, 1, "each place has a timer of its own");
  for (let i = 0; i < 6; i++) next();
  assert.equal(list, 6);
  assert.equal(panel, 6);
  assert.equal(Math.round((now - NOW) / 1000), 60);
  next();
  assert.equal(Math.round((now - NOW) / 1000), 90, "past a minute it still moves every ten seconds");
  hidden = true;
  clock.wake();
  assert.equal(timers.size, 0, "it runs behind a hidden window");
  hidden = false;
  clock.wake();
  assert.equal(list, 8, "the times stay old as the window comes back");
  assert.equal(timers.size, 1);
  shutList();
  shutPanel();
  assert.equal(timers.size, 0);
  assert.doesNotMatch(app("TeamRow.tsx"), /setInterval|requestAnimationFrame/);
});

test("The board says who, to whom and what, without the names twice, and a step in plain words", () => {
  assert.equal(postTo({ from: "a", to: ["all"] }), "everyone");
  assert.equal(postTo({ from: "a", to: [] }), "everyone");
  assert.equal(postTo({ from: "a", to: ["coordinator", "b"] }), "the lead, @b");
  assert.equal(postText({ text: "@b @c, All 365 days draw. Ask @d." }), "All 365 days draw. Ask @d.");
  assert.equal(postText({ text: "@b " }), "@b ", "a post of names alone is blank");
  assert.equal(toldOthers("Post to the swarm board"), "Told the others");
  assert.equal(toldOthers("Post the form"), undefined);
  assert.equal(stepWords("Edit src/a.ts", true), "Editing src/a.ts");
  assert.equal(stepWords("Write src/a.ts", false), "Wrote src/a.ts");
  assert.equal(stepWords("Reader is slow", false), "Reader is slow");
  assert.deepEqual(writtenSoFar([{ title: "", toolKind: "edit", status: "done", path: "a" }, { title: "", toolKind: "write", status: "running", path: "a" }, { title: "", toolKind: "read", status: "done", path: "b" }, { title: "", toolKind: "edit", status: "failed", path: "c" }]), ["a"]);
});

test("A job is the first sentence of what it was given, in plain words", () => {
  assert.equal(jobOf("## Task: load `src/tides.ts` a year at a time. Then report."), "Load src/tides.ts a year at a time");
  assert.equal(jobOf("Your job is to read the map style"), "Read the map style");
  assert.equal(jobOf(undefined), "");
  assert.equal(atOnce(2), "Two work at once");
  assert.equal(folderInTheWay({ members: [over("a"), over("b", { worktreePath: "/w/b" })], gather: { state: "asks", at: 0, parts: ["a", "b"] } }), "/w/b");
});

test("The chat's card shows for a team while there is something to watch, and for agents a model sent once one alone is not the live line's to say", () => {
  assert.equal(cardShows(teamOf(snap([over("a")]), []), false), false);
  assert.equal(cardShows(teamOf(snap([at("a", 1)]), []), false), true);
  assert.equal(cardShows(teamOf(snap([over("a")], { paused: { reason: "limit", at: 0 } }), []), false), true);
  const one: Sent = { id: "1", name: "Explore", task: "Look", state: "running", at: NOW, stops: true };
  assert.equal(cardShows(sentTeam([one], false), true), false);
  assert.equal(cardShows(sentTeam([one], false), false), true);
  assert.equal(cardShows(sentTeam([one, { ...one, id: "2" }], false), true), true);
});

test("An agent's row has its model's logo and words, never a mark that moves: that is the session's own work alone", () => {
  assert.doesNotMatch(app("TeamRow.tsx"), /StateMark|StepMark|\blc-mk\b/, "a row draws a state mark");
  assert.doesNotMatch(app("team-list.css"), /animation:|@keyframes/, "something of a team's moves by itself");
  // The two places the moving mark may stand: the work coming together, and the step an opened agent is on.
  assert.equal((app("TeamList.tsx").match(/<StateMark /g) ?? []).length, 1);
  assert.match(app("TeamList.tsx"), /ready\.kind === "busy" \? <StateMark state="working"/);
  const crew = app("Crew.tsx");
  assert.equal((crew.match(/<StateMark /g) ?? []).length, 2);
  assert.match(crew, /\{now \? <StateMark state="working" size=\{16\} label="Working" \/> : <Icon size=\{16\} \/>\}/);
  assert.match(app("team-list.css"), /\.lc-squad-job:not\(\[data-k="run"\], \[data-k="ask"\]\) > \.lc-squad-sign \{\s*opacity: 0\.4;/, "one that waits or has finished keeps its logo in full");
});

test("A crowd's bar is a few long pieces, never a row of dots, and up to twelve have a piece each", () => {
  const twelve = [...Array.from({ length: 5 }, (_, i) => over(`d${i}`)), ...Array.from({ length: 7 }, (_, i) => at(`w${i}`, 1))];
  assert.deepEqual(barParts(teamOf(snap(twelve), [])).map((p) => p.n), Array(12).fill(1));
  const forty = [...Array.from({ length: 9 }, (_, i) => over(`d${i}`)), ...Array.from({ length: 20 }, (_, i) => at(`w${i}`, 1)), m("off", { state: "stopped" }), ...Array.from({ length: 10 }, (_, i) => m(`q${i}`, { state: "queued" }))];
  const t = teamOf(snap(forty), []);
  assert.deepEqual(barParts(t).map((p) => [p.kind === "stop" ? "ring" : p.kind, p.n]), [["tick", 9], ["run", 20], ["ring", 11]], "those drawn alike aren't one piece");
  assert.equal(teamSays(t).words, "9 of 40 done");
  assert.match(app("TeamRow.tsx"), /flexGrow: p\.n/);
});

test("On Auto the panel says as many as the job needs, or that the rest wait for memory, and Auto stands first where it is changed", () => {
  assert.equal(atOnce("auto"), "As many as the job needs");
  assert.equal(atOnce(3), "Three work at once");
  const crew = app("Crew.tsx");
  assert.match(crew, /swarm\.auto \? "auto" : swarm\.maxActive/);
  assert.match(crew, /\["auto", 1, 2, 3, 4\]/);
  assert.match(crew, /swarm\.short \? "The rest wait for free memory" : atOnce\(most\)/);
  const settings = app("Agentic.tsx");
  assert.match(settings, /<Heads name="Workers at once" most=\{4\} value=\{workers\.value\} onPick=\{workers\.set\} onAuto=/);
  // The most it holds is not what starts with other apps open: the figure for now stands beside it where it is clearly less, and is read once.
  assert.match(settings, /room\.now < room\.most \* 0\.75 \? `The lead adds as many as the job needs\. This \$\{machine\} can run up to about \$\{room\.most\}, now about \$\{room\.now\}\.` : /);
  assert.equal(settings.match(/rpc\("machine\.load"/g)?.length, 1);
  assert.doesNotMatch(settings, /setInterval|In a Swarm/);
  assert.match(settings, /<Heads name="Readers at once" most=\{8\} value=\{readers\.value\} onPick=\{readers\.set\} \/>/, "Readers at once stays as it was");
});

test("Nobody lands an agent's work by hand, and no memory, slots or hibernation are on screen", () => {
  const crew = app("Crew.tsx");
  for (const f of ["Crew.tsx", "TeamList.tsx", "TeamRow.tsx", "team-list.ts", "CardLines.tsx"]) assert.doesNotMatch(app(f), /swarm\.land|>\s*Land\b|RAM|[Hh]ibernated|\bslots?\b|rssMb|\bMB\b/, `${f} still says it`);
  // When it can't come together by itself: why, a way to try again, and the folder to look in.
  const gathered = crew.slice(crew.indexOf("function Gathered("));
  assert.match(gathered, /rpc\("swarm\.gather", \{ threadId: thread\.id \}\)/);
  assert.match(gathered, /bridge\.openIn\(folder, "finder"\)/);
});

test("Everything the team's panel could do before is still there: the model, sleep and wake, ending one, how many at once, the nudge, a new agent, turning it off", () => {
  const crew = app("Crew.tsx");
  for (const call of ["swarm.swapModel", "swarm.hibernate", "swarm.wake", "swarm.killWorker", "swarm.config", "swarm.addWorker", "swarm.post", "swarm.stopAll", "swarm.resume", "swarm.enable", "thread.stopAgent", "thread.steerAgent", "launch.stop"]) assert.ok(crew.includes(`rpc("${call}"`), `nothing calls ${call}`);
  assert.match(crew, /maxActive: v/);
  assert.match(crew, /stallMonitor: !swarm\.stallMonitor/);
});

test("A session worked on from another computer has no team in its list, as it had no card of one", () => {
  const list = app("TeamList.tsx");
  assert.match(list, /return team && !thread\.remote \? \(\s*<>\s*\{works && [^\n]*\}\s*<TeamPart/);
  assert.match(list, /if \(!team \|\| thread\.remote\) return null;/);
  assert.match(list, /const on = isSwarm\(thread\) && !thread\.remote;/);
});

test("A long name gives way in a narrow row and never the time or that it asks you, which are a piece of their own that isn't cut", () => {
  const long = at("supercalifragilistic-expi", 4, { role: "Somebody with a very long part" });
  assert.deepEqual(whoLine(teamOf(snap([long]), []).rows[0], NOW, { role: true }), { who: "@supercalifragilistic-expi · Somebody with a very long part", how: "4m" });
  assert.equal(whoLine(teamOf(snap([long]), [ask("@supercalifragilistic-expi: May it?")]).rows[0], NOW).how, "asks you");
  const css = app("team-list.css");
  assert.match(css, /\.lc-squad-w > span \{\s*flex: none;\s*\}/, "the time can be cut");
  assert.match(css, /\.lc-squad-w > span:first-child \{\s*flex: 0 1 auto;\s*min-width: 0;\s*overflow: hidden;\s*text-overflow: ellipsis;/, "the name doesn't give way");
  assert.match(app("TeamRow.tsx"), /<span title=\{who\}>\{who\}<\/span>\}\s*\{how && <span>/);
});

test("A folded card says a team is held before how far it is, and an ask before either", () => {
  const paused = { reason: "stopped" as const, at: NOW };
  assert.equal(foldedSays(teamOf(snap(five(), { paused }), [])), "paused", "Liner Design's small chat says nothing of the pause");
  assert.equal(foldedSays(teamOf(snap(five()), [])), "2 of 5 done");
  assert.equal(foldedSays(teamOf(snap(five(), { paused }), [ask("@chart: May it?")])), "1 asks you");
  assert.match(app("CardLines.tsx"), /counts: foldedSays\(team\)/);
});

test("Everything is ready goes once nothing of what came in is uncommitted, however it was committed, discarded or stashed", () => {
  const change = (atMs: number, paths: string[], o: object = {}) => ({ kind: "checkpoint", id: `c${atMs}`, turn: 1, at: atMs, to: "x", files: paths.map((path) => ({ path, status: "modified", added: 1, removed: 0 })), ...o }) as unknown as Extract<Item, { kind: "checkpoint" }>;
  const came = cameIn([change(1, ["old.ts"]), change(12, ["src/a.ts", "new/b.ts"])], 10);
  assert.deepEqual(came, ["src/a.ts", "new/b.ts"], "a change from before it came in is counted with it");
  assert.equal(putAway(came, undefined), false, "it goes before anyone looked at the folder");
  assert.equal(putAway(came, ["src/a.ts", "other.ts"]), false);
  assert.equal(putAway(came, ["new/"]), false, "a new folder git names as one entry reads as put away");
  assert.equal(putAway(came, ["old.ts", "other.ts"]), true, "committed in a terminal, it is still news");
  assert.equal(putAway(came, ["packages/web/src/a.ts"]), false, "in a project that is a part of its repository it goes too soon");
  assert.equal(putAway(came, []), true);
  // Committed or undone from Liner Code, the session's own account says so before the folder is read.
  assert.equal(putAway(cameIn([change(12, ["a.ts"], { committed: "abc" }), change(13, ["b.ts"], { reverted: true })], 10), undefined), true);
  // Nothing recorded of it yet: too soon to say it is gone.
  assert.equal(putAway(cameIn([change(1, ["old.ts"], { committed: "abc" })], 10), []), false);
  const list = app("TeamList.tsx");
  assert.match(list, /rpc\("git\.status", \{ projectId: thread\.projectId, threadId: thread\.id \}\)/);
  assert.doesNotMatch(list, /setInterval|setTimeout/, "the folder is polled");
});

test("A button pressed twice asks once: a double press on Add adds one agent", async () => {
  let asked = 0;
  let end = () => {};
  const act = () => (asked++, new Promise<void>((r) => (end = r)));
  const first = onePress("addWorker:t", act);
  await onePress("addWorker:t", act);
  assert.equal(asked, 1);
  void onePress("stopAll:t", async () => void asked++);
  assert.equal(asked, 2, "another button waits for this one");
  end();
  await first;
  void onePress("addWorker:t", async () => void asked++);
  assert.equal(asked, 3, "once it ended it can't be pressed again");
  await assert.rejects(onePress("x", async () => { throw new Error("no"); }));
  void onePress("x", async () => void asked++);
  assert.equal(asked, 4, "after a refusal the button is dead");
  // Every one-shot button of a team goes through it. (Writing to an agent empties its field first, and Try again shuts itself.)
  const src = app("Crew.tsx") + app("TeamList.tsx");
  for (const call of ["swarm.resume", "swarm.stopAll", "swarm.enable", "swarm.hibernate", "swarm.killWorker", "swarm.addWorker", "thread.stopAgent"]) {
    const all = src.split(`rpc("${call}"`).slice(0, -1);
    assert.ok(all.length > 0 && all.every((before) => /press\(`[^`]*`, \(\) => $/.test(before)), `${call} can be asked twice by a double press`);
  }
  assert.match(app("Crew.tsx"), /data-ink disabled=\{adding\} onClick=\{add\}/);
});

test("Pause is offered while someone has a turn to stop, not for a team that is done and only warm", () => {
  assert.equal(canPause(teamOf(snap([over("a", { state: "waiting" })]), [])), false, "a team that asks what to do with its work offers Pause");
  assert.equal(canPause(teamOf(snap([over("a"), m("b", { state: "queued" })]), [])), true);
  assert.equal(canPause(teamOf(snap([at("a", 1)], { paused: { reason: "limit", at: NOW } }), [])), false, "Pause stands beside Carry on");
  assert.equal((app("Crew.tsx") + app("TeamList.tsx")).match(/canPause\(team\) && \(/g)?.length, 3, "the list, the panel or the card goes by another rule");
});

test("One whose turn never comes keeps nothing going: a team its lead closed before it began is done without it, and one put to sleep by hand leaves nothing to pause", () => {
  const parked = m("b", { state: "hibernated", now: "The coordinator closed the team" });
  const closed = teamOf(snap([over("a"), parked], { active: false }), []);
  assert.deepEqual([canPause(closed), takesList(closed), cardShows(closed, false)], [false, false, false], "the rows are aside for good, with a Pause that pauses nobody and a card of a team that is done");
  assert.deepEqual([teamSays(closed).words, standing(closed).groups.map((g) => [g.name, g.n])], ["All done", [["Finished", 1], ["Not needed", 1]]]);
  // One of them still at it when the lead closed the team is somebody to wait for, and to stop.
  assert.deepEqual([canPause, takesList].map((f) => f(teamOf(snap([at("a", 1), parked], { active: false }), []))), [true, true]);
  // Asleep by the person's hand it is still to be done, and starts when somebody wakes it.
  const asleep = teamOf(snap([over("a"), m("b", { state: "hibernated", now: "Hibernated (0 MB RAM)" })]), []);
  assert.deepEqual([canPause(asleep), takesList(asleep), cardShows(asleep, false)], [false, false, false]);
  assert.deepEqual([teamSays(asleep).words, standing(asleep).groups.map((g) => g.name)], ["1 of 2 done", ["Waiting", "Finished"]]);
  // Next in line it keeps all three, though nobody works this moment.
  const next = teamOf(snap([over("a"), m("b", { state: "queued" })]), []);
  assert.deepEqual([canPause(next), takesList(next), cardShows(next, false)], [true, true, true]);
});

test("The list makes room for a team, and for two agents or more a model has at work at once, not for one alone or a sidekick's brief", () => {
  const one = (id: string, o: Partial<Sent> = {}): Sent => ({ id, name: "Explore", task: `Look at ${id}`, state: "running", at: NOW, stops: true, ...o });
  const takes = (...sent: Sent[]) => takesList(sentTeam(sent, false));
  assert.equal(takes(one("a")), false);
  assert.equal(takes(one("a"), one("b")), true);
  assert.equal(takes(one("a"), one("b", { state: "done" }), one("c", { state: "failed" })), false, "those that ended are counted with the one at work");
  assert.equal(takes(one("s", { name: "Sidekick", side: true })), false, "the rows go and come back at every hand-over");
  assert.equal(takes(one("s", { name: "Sidekick", side: true }), one("a")), false);
  assert.equal(takes(one("s", { name: "Sidekick", side: true }), one("a"), one("b")), true);
  assert.equal(takesList(teamOf(snap([at("a", 1)]), [])), true, "one agent of a Swarm is a team at work");
  assert.equal(takesList(teamOf(snap([at("a", 1)], { mode: "teamwork", paused: { reason: "stopped", at: NOW } }), [])), false);
  assert.match(app("Crew.tsx"), /side: isSidekick\(t\),/, "nobody says which of them is the sidekick");
});

test("A part that is ready never says it changed no files, though nothing counted them", () => {
  assert.equal(noFiles({ ready: true }, true), "It changed files, which weren't counted");
  assert.equal(noFiles({ landed: true }, true), "It changed files, which weren't counted");
  assert.equal(noFiles({}, true), "It changed no files");
  assert.equal(noFiles({}, false), "No files yet");
});

test("Part is a piece of the work, and what an agent does on the team is its role", () => {
  assert.match(app("Crew.tsx"), /aria-label="Its role" placeholder="Role, like Writer"/);
  assert.doesNotMatch(app("Crew.tsx"), /"Its part"|"Part, like/);
});

/* Two briefs as a lead on Claude wrote them (2026-12-26): both begin with what the project is, and no plan names the work. */
const NEXT_BRIEF = "Small Node ESM project (src/index.js exports summary(tides = day); src/tides.js holds the data as {at:\"HH:MM\", height, kind}). In src/index.js make summary(tides = day, after = \"12:00\") also name the next high tide after `after`, with the logic in a new file src/next.js, plus a test (in test/). Default output in your worktree: \"4 tides today, next high 16:07\". Another writer is separately adding \", range 3.7 m\" to the same line; the final line will be \"4 tides today, next high 16:07, range 3.7 m\", so append your part right after \"today\" and do not add the range yourself. Decide something sensible if no high tide is later than `after` (omit that part). Keep it small. Don't touch README.md or notes.txt. Done: npm test passes. Do not commit or merge. Report the files changed and the test output.";
const RANGE_BRIEF = "Small Node ESM project (src/index.js exports summary(tides = day); src/tides.js holds the data as {at:\"HH:MM\", height, kind}). In src/index.js make summary() also say the day's range in metres (highest height minus lowest, one decimal), with the logic in a new file src/range.js, plus a test (in test/). Default output in your worktree: \"4 tides today, range 3.7 m\". Another writer is separately changing the same line to add \", next high 16:07\" after \"today\" and a second parameter after = \"12:00\" to summary; the final line will be \"4 tides today, next high 16:07, range 3.7 m\", so put your part at the end of the line and do not add the next-high part yourself. Keep it small. Don't touch README.md or notes.txt. Done: npm test passes. Do not commit or merge. Report the files changed and the test output.";
const next = (o: Partial<SwarmMember> = {}) => at("next-writer", 2, { role: "Writer: next high tide", brief: NEXT_BRIEF, ...o });
const range = (o: Partial<SwarmMember> = {}) => at("range-writer", 2, { role: "Writer: day's range", brief: RANGE_BRIEF, ...o });

test("Two agents whose briefs begin alike each say their own work: from the plan, the lead's few words, their role, or the first sentence that is theirs", () => {
  const rows = (a: SwarmMember, b: SwarmMember, o: Partial<SwarmSnapshot> = {}) => teamOf(snap([a, b], { mode: "teamwork", ...o }), []).rows.filter((r) => !r.extra).map((r) => [r.job, r.who]);
  assert.deepEqual(rows(next(), range()), [["Next high tide", "Writer"], ["Day's range", "Writer"]], "both read as the project's description");
  assert.deepEqual(rows(next({ job: "names the next high tide" }), range()), [["Names the next high tide", "Writer"], ["Day's range", "Writer"]]);
  const plan = { goal: { title: "", line: "" }, tasks: { "next-writer": "High tide line" }, threads: [] };
  assert.equal(rows(next({ job: "names the next high tide" }), range(), { plan })[0][0], "High tide line", "the plan's words come first");
  const [a, b] = rows(next({ role: "Writer" }), range({ role: "Writer" })).map((r) => r[0]);
  assert.match(a, /^In src\/index\.js make summary\(tides = day, after = "12:00"\) also name the next high tide/);
  assert.match(b, /^In src\/index\.js make summary\(\) also say the day's range in metres/);
  // Alone on the team its first sentence is its own; with nothing of its own to say it goes by its role.
  assert.match(teamOf(snap([next({ role: "Writer" })]), []).rows[0].job, /^Small Node ESM project/);
  assert.equal(teamOf(snap([at("x", 1, { brief: "Same words." }), at("y", 1, { brief: "Same words." })]), []).rows[0].job, "Writer");
});

test("A role that goes on to say the work is only the role in its line, stands in its own group, and never ends in half a word", () => {
  const t = teamOf(snap([next(), at("prober", 1, { role: "Writer: tests for the range" }), at("aud", 1, { role: "Victory Auditor: both parts" })], { mode: "teamwork" }), []);
  assert.deepEqual(groupsOf(t).map((g) => [g.name, g.rows.filter((r) => !r.extra).map((r) => r.who)]), [["Leads", []], ["Builds", ["Writer", "Writer"]], ["Checks", ["Auditor"]]], "a writer of tests is put with who checks");
  assert.equal(said(teamOf(snap([next()]), []).rows[0], NOW, { role: true }), "@next-writer \u00b7 Writer \u00b7 2m");
  assert.equal(teamOf(snap([at("w", 1, { role: "Writer: the next high tide after a given hou".padEnd(48, "r") })]), []).rows[0].job, "The next high tide after a given");
});

test("The ready row names the work as its row does", () => {
  const words = (m: SwarmMember) => readyOf(snap([{ ...m, state: "hibernated", ready: true }], { mode: "teamwork" }), false)!.words;
  assert.equal(words(next()), "Next high tide is ready");
  assert.equal(words(range()), "Day's range is ready");
  assert.equal(words(next({ job: "Year data" })), "Year data is ready");
  assert.equal(words(next({ job: "The next high tide in the summary line" })), "Writer's work is ready", "too long for the list");
  assert.equal(words(next({ role: "Writer" })), "Writer's work is ready", "a brief's sentence stands before is ready");
});
