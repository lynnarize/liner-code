/*
  The cards at the end of the chat, without a page (ui/src/app/chat-cards.ts): which plan is the Plan card and when its finished steps fold, each card's folded line,
  and what agents sent back to their lead. A team's card is team-list.test.ts's.
  Run with `node --test engine/test/chat-cards.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Item, PlanEntry, TeamReport } from "../../contracts/src/index.ts";
import type { SwarmMember, SwarmSnapshot } from "../../contracts/src/swarm.ts";
import { firstSentence, leadSaid, leadTaken, newsIn, planCard, planCount, planLine, sentBack, turnDesigns } from "../../ui/src/app/chat-cards.ts";

const turn = (n: number, status = "done"): Item => ({ kind: "turn", id: `t${n}`, turn: n, at: n, agent: "demo", model: "demo:demo", status }) as unknown as Item;
const user = (n: number): Item => ({ kind: "user", id: `u${n}`, turn: n, at: n, text: "next" }) as unknown as Item;
const plan = (n: number, entries: PlanEntry[]): Item => ({ kind: "plan", id: `p${n}`, turn: n, at: n, entries }) as unknown as Item;
const step = (title: string, status: PlanEntry["status"], owner?: string): PlanEntry => ({ title, status, ...(owner ? { owner } : {}) }) as PlanEntry;
const never = () => false;

test("The Plan card is the newest plan, while its turn is the newest or steps are left to do", () => {
  const steps = [step("Read how it is drawn", "completed"), step("Make it 3D", "in_progress")];
  const items = [turn(1), plan(1, steps)];
  assert.equal(planCard(items, never)?.plan.id, "p1");
  // A newer message, and the plan still has steps: it stays the card, its finished steps folding.
  const later = [...items, user(2), turn(2, "running")];
  assert.equal(planCard(later, never)?.plan.id, "p1", "an unfinished plan left the end of the chat when you sent a new message");
  assert.equal(planCard(later, never)?.foldDone, true, "finished steps don't fold once you have sent a newer message");
  assert.equal(planCard(items, never)?.foldDone, false, "finished steps fold before you have said anything new");
  // Every step done and a newer turn: it goes back to its own turn.
  const done = [turn(1), plan(1, [step("One", "completed")]), user(2), turn(2)];
  assert.equal(planCard(done, never), null, "a finished plan of an older turn stays at the chat's end for ever");
  // A plan whose run was stopped stays in its turn once a newer turn starts.
  assert.equal(planCard(later, () => true), null, "a stopped plan was lifted to the end of a newer turn");
  assert.equal(planCard([turn(1)], never), null);
});

test("A folded Plan says the step at work, else the next, and counts what is done", () => {
  assert.equal(planLine([step("Read it", "completed"), step("The menu turns wind on", "in_progress")]), "Now: the menu turns wind on");
  assert.equal(planLine([step("Read it", "completed"), step("Add a slider", "pending")]), "Next: add a slider");
  assert.equal(planLine([step("Read it", "completed")]), "Every step is done");
  assert.equal(planLine([step("NOAA feed", "in_progress")]), "Now: NOAA feed", "an acronym lost its capitals");
  assert.equal(planCount([step("a", "completed"), step("b", "pending")]), "1 of 2 done");
  assert.equal(planCount([step("a", "completed")]), "All 1 done");
});

test("What a report says is its first line that says something, past whom it is for and a verdict on a line of its own", () => {
  // As a real auditor wrote it (2026-12-26): the row read "@auditor reported to the lead  @coordinator  18 lines".
  assert.equal(firstSentence("@coordinator\n\n[pass]\n\n[pass] @next-writer: the code does what was asked\n[pass] @range-writer: so does this"), "[pass] @next-writer: the code does what was asked");
  assert.equal(firstSentence("**@coordinator** @chart\n## Verdict: PASS\n1. The year view draws. It is quick."), "The year view draws.");
  assert.equal(firstSentence("@coordinator — [fail] The menu does not close."), "[fail] The menu does not close.", "a verdict that says why is what it says");
  assert.equal(firstSentence("Passed all 14 tests"), "Passed all 14 tests");
  // That it is done is what the line over it says already.
  assert.equal(firstSentence("@coordinator Done. The label says tomorrow. Tests pass."), "The label says tomorrow.");
  assert.equal(firstSentence("Done.\nThe label says tomorrow."), "The label says tomorrow.");

  // One with nothing more to say has no sentence, rather than a poor one.
  for (const none of ["@coordinator\n[pass]", "@coordinator", "Done.", "It is done, not committed.\nNothing is committed."]) assert.equal(firstSentence(none), "", none);
  assert.equal(firstSentence("I asked @coordinator for the file."), "I asked @lead for the file.");
  assert.equal(firstSentence("I asked @coordinator for the file.", [], true), "I asked the lead for the file.");
});

test("A turn shows one card per design when the same design is updated several times in that turn", () => {
  const dz = (id: string, design: string, version: number, note?: string): Item => ({ kind: "design", id, turn: 1, at: version, design, title: "Sidebar", path: ".liner/designs/sidebar.html", version, size: "desktop", ...(note ? { note } : {}) });
  const items = [turn(1), dz("d1", "dz_1", 1, "first"), dz("d2", "dz_2", 1, "other"), dz("d3", "dz_1", 2, "taller")];
  const { latest, first } = turnDesigns(items);
  assert.equal(latest.size, 2);
  assert.equal(latest.get("dz_1")?.id, "d3", "only the newest version of dz_1 shows as a card in the turn");
  assert.equal(latest.get("dz_1")?.version, 2);
  assert.equal(first.get("dz_1"), "d1", "keeps the first item's id so the card updates in place");
  assert.equal(latest.get("dz_2")?.id, "d2", "another design in the same turn keeps its own card");
  assert.equal(turnDesigns([turn(1)]).latest.size, 0);
});

test("In a post the person reads, the lead is @lead, or the lead in words where a member is called that, and names that only look like it stay", () => {
  assert.equal(leadSaid("Ask @coordinator, then @coordinator.\n@coordinator decides.", false), "Ask @lead, then @lead.\n@lead decides.");
  assert.equal(leadSaid("@coordinator, @lead is done. Tell @coordinator.\n@coordinator decides.", true), "The lead, @lead is done. Tell the lead.\nThe lead decides.");
  for (const kept of ["me@coordinator", "@coordinator-2", "@coordinator/core", "@coordinator.ts", "@coordinators", "the coordinator"]) assert.equal(leadSaid(kept, false), kept);
  assert.equal(leadTaken(["coordinator", "lead"]), true);
  assert.equal(leadTaken(["coordinator", "lead-2", "chart"]), false);
});

/* ---------- What agents send back, one line for each thing that happened (the owner, 2026-12-26, board Reports, A) ---------- */

// A real run's team and posts (2026-12-26): two writers whose edits met, an auditor that first could not run the tests, and the lead's hand. #3, #4, #6, #10 and #14 are whole, as they were posted.
const BRIEF = "Small Node ESM project (src/index.js exports summary(tides = day)).";
const mate = (name: string, role: string, model = "claude:claude-opus-5-5", more: object = {}) => ({ name, role, parent: "coordinator", brief: BRIEF, model, itemId: `sw_${name}`, ...more }) as SwarmMember;
const TEAM = { members: [mate("coordinator", "Coordinator"), mate("next-writer", "Writer: next high tide", undefined, { branch: "swarm/053x5q-next-writer", worktreePath: "/x/worktrees/swarm-053x5q-next-writer" }), mate("range-writer", "Writer: day's range", "codex:gpt-6.1-sol", { branch: "swarm/053x5q-range-writer" }), mate("auditor", "Victory Auditor", undefined, { brief: "Audit two uncommitted pieces of work in separate worktrees." }), mate("lead", "Lead", undefined, { files: [{ path: "src/index.js", status: "modified", added: 9, removed: 2 }] })] };
const POSTS: Record<number, [from: string, text: string]> = {
  3: ["next-writer", "@coordinator Done, uncommitted in worktree swarm-053x5q-next-writer.\n- src/next.js:2: new nextHigh(tides, after), earliest high strictly later than `after`\n- src/index.js:2,5-8: summary(tides = day, after = \"12:00\") appends \", next high HH:MM\" after \"today\"; omitted if no later high\n- test/next.test.js (new): default, strictly-after, none-later (the first uses a prefix match, so appending \", range 3.7 m\" won't break it)\nDefault output: \"4 tides today, next high 16:07\". npm test: 4 tests, 4 pass, 0 fail.\nMerge note: the return template at src/index.js:7 will likely conflict with the range writer; put the range after the next-high expression. README.md and notes.txt untouched."],
  4: ["range-writer", "@coordinator range part is done in my worktree (branch swarm/053x5q-range-writer), not committed.\n- src/range.js:2 (new): range(tides) returns highest minus lowest as a one-decimal string, or null for no tides.\n- src/index.js:2 imports it; src/index.js:6-7 appends \", range 3.7 m\" at the end of the summary line. With no tides the range is left out (\"0 tides today\").\n- test/range.test.js (new): 3 tests.\nnpm test: 4 pass, 0 fail. Default output: \"4 tides today, range 3.7 m\". README.md and notes.txt untouched.\nMerge note: src/index.js:7 will conflict with the next-high change. Keep `const metres` and the range suffix at the end, and put \", next high …\" right after \"today\". My test at test/range.test.js:12 expects the range to stay last, and :16 expects summary([]) to be exactly \"0 tides today\", so check that against the next-high handling of an empty list."],
  6: ["auditor", "@coordinator\n[fail] @next-writer: not verified, because this read-only session refused `npm test`; I found no code defect.\n[fail] @range-writer: not verified, because this read-only session refused `npm test`; I found no code defect.\n\nI ran no tests, so both writers' \"4 pass, 0 fail\" is their claim only. To clear this, someone allowed to execute needs to run `npm test` in both worktrees and on the merged result.\n\nStatic review (from reading the diffs and files):\n- next: src/next.js:4-6 really filters high tides later than `after` and takes the earliest. No hardcoded result; default after=\"12:00\" is what the brief asked for. From src/tides.js:2-7 the output should be \"4 tides today, next high 16:07\". test/next.test.js:5-16 covers the default, strictly-later and none-later cases, all through summary().\n- range: src/range.js:3-5 really computes max minus min to one decimal, and returns null for an empty list. 4.4 - 0.7 gives \"3.7\". test/range.test.js:6-16 covers the calculation with its own input, the output suffix and the empty list. Not self-certifying.\n- Each src/index.js diff holds only its own part.\n\nMerge (worked out by reading, not run): src/index.js needs both imports, the signature summary(tides = day, after = \"12:00\"), and a body like\n  const next = nextHigh(tides, after);\n  const metres = range(tides);\n  return `${tides.length} tides today${next ? `, next high ${next.at}` : \"\"}${metres === null ? \"\" : `, range ${metres} m`}`;\nBy my reading this gives \"4 tides today, next high 16:07, range 3.7 m\", and summary([]) gives \"0 tides today\" (nextHigh returns undefined, range returns null). The tests in next.test.js, range.test.js and index.test.js should then all hold. The range must stay last (test/range.test.js:11).\n\nI changed nothing."],
  7: ["range-writer", "@coordinator The auditor's review found no defect in my range change. I have nothing to add to my earlier report."],
  8: ["next-writer", "Re #6, from next-writer: no code change. My earlier result (#3) stands."],
  10: ["auditor", "@coordinator\n[pass] @next-writer: the code does what was asked (my static review), and the tests pass on your run.\n[pass] @range-writer: the code does what was asked (my static review), and the tests pass on your run.\n\nVerified by me, by reading: the diffs, the new src and test files, git status in both worktrees, no hardcoded or facade code, and tests that check real output.\nResting on your run, not mine: `npm test` at 4 pass, 0 fail in each worktree. I did not try `node --test`, since it runs the same tests this session had already refused to run through `npm test`.\nNot run by me: the merged line. By reading, it should give \"4 tides today, next high 16:07, range 3.7 m\", and \"0 tides today\" for an empty list (details in #6). Run `npm test` on it after land, as you planned."],
  14: ["lead", "@coordinator I joined the @next-writer and @range-writer changes in src/index.js (conflict marks removed, nothing committed).\n- src/index.js:1-3 imports both nextHigh and range.\n- src/index.js:6-10 is now `summary(tides = day, after = \"12:00\")`, with the next high after \"today\" and the range at the end. Each part is left out when it has no value.\n- I made no changes to src/next.js, src/range.js or the tests.\nChecks: `npm test` passes 7/7 (0 fail). The default output is \"4 tides today, next high 16:07, range 3.7 m\". The src/index.js edit is unstaged on top of the staged version (git status shows MM)."],
};
const post = (seq: number, more: Partial<TeamReport> = {}): TeamReport => ({ from: POSTS[seq][0], to: "coordinator", text: POSTS[seq][1], lines: 6, ...more });
const says = (reports: TeamReport[], team: Pick<SwarmSnapshot, "plan" | "members"> | null = TEAM, rows: never[] = []) => sentBack(reports, team, rows).map((l) => [l.head, l.rest].filter(Boolean).join(" \u00b7 "));

test("All a lead was woken with is one line of what happened and whose jobs, not a line for each that says who wrote to whom", () => {
  assert.deepEqual(says([post(3, { how: "done" }), post(4, { how: "done" })]), ["2 agents done \u00b7 Next high tide, Day's range"]);
  assert.deepEqual(says([post(3, { how: "done" })]), ["1 agent done \u00b7 Next high tide"]);
  assert.deepEqual(says([post(10, { how: "pass" })]), ["The check passed"]);
  assert.deepEqual(says([post(14, { how: "join", files: ["src/index.js"] })]), ["Joined two edits \u00b7 index.js"]);
  assert.deepEqual(says([post(14, { how: "join", files: ["src/index.js", "src/next.js"] })]), ["Joined edits in 2 files \u00b7 index.js, next.js"]);
  assert.deepEqual(says([post(3, { how: "ask" })]), ["@next-writer asked the lead something \u00b7 Next high tide"]);
  // One that wrote twice before the lead was woken is one agent.
  assert.deepEqual(says([post(3), post(8, { how: "done" })]), ["1 agent done \u00b7 Next high tide"]);
});

test("What went wrong comes first, on a line of its own with a sign that is not amber, and a check that could not run is not said to have found a problem", () => {
  const all = sentBack([post(3, { how: "done" }), post(4, { how: "cut" }), post(6, { how: "fail", about: ["range-writer"] }), post(14, { how: "join", files: ["a.js"] })], TEAM, []);
  assert.deepEqual(all.map((l) => [l.head, l.rest, Boolean(l.warn)]), [["1 agent couldn't finish", "Day's range", true], ["The check found a problem", "Day's range", true], ["Joined two edits", "a.js", false], ["1 agent done", "Next high tide", false]]);
  assert.deepEqual(says([post(6, { how: "unrun", about: ["next-writer", "range-writer"] })]), ["The check couldn't be finished \u00b7 Next high tide, Day's range"]);
  assert.doesNotMatch(readFileSync(new URL("../../ui/src/app/sent-back.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), /amber|--l-warn|--l-danger/);
});

test("An answer with nothing new has no line, as the engine tells it and never by its words, and neither has one agent's word to another", () => {
  assert.deepEqual(newsIn([post(7, { how: "done", same: true }), post(8, { how: "done", same: true })]), []);
  assert.deepEqual(says([post(10, { how: "pass" }), post(7, { how: "done", same: true })]), ["The check passed"]);
  // The same words with work behind them are news.
  assert.equal(newsIn([post(7, { how: "done" })]).length, 1);
  assert.deepEqual(says([{ ...post(3, { how: "done" }), to: "range-writer" }]), [], "who handed what to whom is in the list");
});

test("What was saved before the engine told how a report stood gets the same line from what there is, with the team gone too", () => {
  assert.deepEqual(says([post(3), post(4)]), ["2 agents reported \u00b7 Next high tide, Day's range"]);
  const row = (name: string, role: string) => ({ kind: "tool", id: `sw_${name}`, turn: 1, at: 1, tool: "liner.swarm", toolKind: "task", title: role, status: "done", agent: { name: role, task: BRIEF, brief: BRIEF, model: "claude:claude-opus-5-5", taskId: `swarm:${name}`, state: "done" } }) as never;
  const [line] = sentBack([post(3)], null, [row("next-writer", "Writer: next high tide"), row("range-writer", "Writer: day's range")]);
  assert.deepEqual([line.head, line.rest, line.rows[0].item, line.rows[0].model], ["1 agent reported", "Next high tide", "sw_next-writer", "claude:claude-opus-5-5"]);
  assert.deepEqual(says([post(3)], null), ["1 agent reported \u00b7 @next-writer"], "nothing is known of it but its name");
});

test("A line never shows a branch, a worktree, the engine's name for the lead or how many lines a report has, whatever the brief and the post say", () => {
  const reports = [3, 4, 6, 7, 8, 10, 14].map((n) => post(n, { how: n === 6 ? "unrun" : n === 14 ? "join" : "done", ...(n === 6 ? { about: ["auditor"] } : {}) }));
  for (const l of sentBack(reports, TEAM, [])) assert.doesNotMatch(`${l.head} ${l.rest} ${l.rows.map((r) => `${r.job} ${r.who}`).join(" ")}`, /worktree|branch|swarm\/|coordinator|\blines?\b|reported to/i, l.head);
});

test("Opened, each agent says its job, who and how long, and one sentence of what it said; the lead's hand goes by Lead", () => {
  const [line] = sentBack([post(3, { how: "done", secs: 20 }), post(4, { how: "done", secs: 83 })], TEAM, []);
  assert.deepEqual(line.rows.map((r) => [r.job, r.who, r.time, r.item]), [["Next high tide", "@next-writer", "20s", "sw_next-writer"], ["Day's range", "@range-writer", "1m", "sw_range-writer"]]);
  const [check] = sentBack([post(10, { how: "pass" })], TEAM, []);
  assert.equal(check.rows[0].said, "[pass] @next-writer: the code does what was asked (my static review), and the tests pass on your run.");
  const [join] = sentBack([post(14, { how: "join", files: ["src/index.js"] })], TEAM, []);
  assert.deepEqual([join.rows[0].job, join.rows[0].who], ["Joined two edits", "Lead"]);
});

test("The line is drawn wherever a team's chat is, opens with the app's own fold, and leads to the agent's page; a team's start says only that it started", () => {
  const src = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
  const tl = src("Timeline.tsx"), back = src("SentBack.tsx"), crew = src("Crew.tsx");
  // Every face draws its chat with Timeline, and an empty wake leaves no block and no bubble of the person's.
  assert.match(tl, /else if \(it\.kind === "user" && it\.shown\?\.reports\) \{\s*if \(newsIn\(it\.shown\.reports\)\.length\) blocks\.push\(\{ key: it\.id, node: <SentBack /);
  assert.match(back, /<button type="button" className="lc-back-h l-focus" aria-expanded=\{open\}/);
  assert.match(back, /<Unfold open=\{open\}>/);
  assert.match(back, /<button key=\{r\.name\} type="button" className="lc-back-r l-focus"[^\n]*onClick=\{\(\) => showAgent\(threadId, r\.item!\)\}/);
  assert.match(back, /agentsReach\(false, Boolean\(threadOf\(s, threadId\)\?\.security\)\) !== "none"/, "a scan's rows are buttons that open nothing");
  // "With 2 agents, what each sent back" over "2 agents done" said one thing twice. A plain crew has no such line and keeps its words.
  // Since 2026-12-28 those words are on the turn's own line (agents-on-the-line.test.ts), where a team's still say only that it was started.
  assert.match(crew, /sentSaid\(tools, isSidekick, Boolean\(live\)\)/);
  for (const f of ["Timeline.tsx", "chat-cards.ts", "crew.css"]) assert.doesNotMatch(src(f), /lc-hand|HandOver|reportHead|lineCount/, `${f} keeps the old line`);
});

test("The sentence says what was made or found and is for the person: past where it was done, that it is done and that it isn't committed", () => {
  const said = (n: number, how: TeamReport["how"] = "done") => sentBack([post(n, { how })], TEAM, [])[0].rows[0].said;
  // Written for the lead: "Done, uncommitted in worktree swarm-053x5q-next-writer." and "range part is done in my worktree (branch swarm/…), not committed."
  assert.equal(said(3), "src/next.js:2: new nextHigh(tides, after), earliest high strictly later than after");
  assert.equal(said(4), "src/range.js:2 (new): range(tides) returns highest minus lowest as a one-decimal string, or null for no tides.");
  assert.equal(said(6, "unrun"), "[fail] @next-writer: not verified, because this read-only session refused npm test; I found no code defect.");
  assert.equal(said(10, "pass"), "[pass] @next-writer: the code does what was asked (my static review), and the tests pass on your run.");
  assert.equal(said(14, "join"), "I joined the @next-writer and @range-writer changes in src/index.js (conflict marks removed, nothing committed).");
  // Its folder is gone once its work is in, and its branch still says what that was called.
  const [gone] = sentBack([{ ...post(4, { how: "done" }), text: "@coordinator Done in swarm-053x5q-range-writer." }], TEAM, []);
  assert.equal(gone.rows[0].said, "");
  // Another's branch is not its own, and a sentence that goes on past "done" says something.
  assert.equal(firstSentence("Compared with swarm/a-b.", ["swarm/a-c"]), "Compared with swarm/a-b.");
  assert.equal(firstSentence("All done with the year view, which draws 365 days."), "All done with the year view, which draws 365 days.");
});
