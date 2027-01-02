/*
  The agents a turn sent, said on that turn's own line and opened under it (the owner, 2026-12-28). They had a second line pushed in under it,
  "With 3 agents · what each sent back", while the first said "Sent 3" at its end. The words run as a plain function (team-list.ts sentSaid); the
  wiring is read as text, as the UI has no DOM runner here. Run with `node --test engine/test/agents-on-the-line.test.ts`.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { AgentRun, Item } from "../../contracts/src/index.ts";
import { sentSaid } from "../../ui/src/app/team-list.ts";
import { keptSteps } from "../../ui/src/app/turn-steps.ts";

const src = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const fn = (s: string, name: string) => {
  const from = s.search(new RegExp(`\\n(?:export )?function ${name}\\b`));
  assert.ok(from >= 0, `no ${name}`);
  return s.slice(from, s.indexOf("\n}\n", from));
};
type Tool = Extract<Item, { kind: "tool" }>;
let n = 0;
const agent = (status: Tool["status"], a: Partial<AgentRun> = {}, tool = "Agent") => ({ kind: "tool", id: `a${++n}`, turn: 1, at: n, tool, toolKind: "task", title: "Explore: look", status, agent: { name: "Explore", ...a } }) as Tool;
const side = (t: Tool) => t.tool === "sidekick";
const words = (tools: Tool[], live = false) => {
  const s = sentSaid(tools, side, live);
  return [s.head, ...s.bad, ...s.rest].join(", ");
};

test("The line says how many agents the turn sent, and while they work how many are done", () => {
  assert.equal(words([agent("done"), agent("done"), agent("done")]), "3 agents");
  assert.equal(words([agent("done"), agent("running"), agent("running")], true), "3 agents, 1 done");
  assert.equal(words([agent("running"), agent("running")], true), "2 agents");
  assert.equal(words([agent("done"), agent("done")], true), "2 agents", "all of them done is what a finished line says too");
  assert.equal(words([agent("done")]), "1 agent");
});

test("One that failed or was stopped is said in words, the failed first, where a narrow line can't cut it, and in red", () => {
  const some = [agent("done"), agent("failed"), agent("done", { state: "stopped" }), agent("running")];
  assert.equal(words(some), "4 agents, 1 failed, 1 stopped, 1 still working");
  assert.equal(words(some, true), "4 agents, 1 failed, 1 stopped, 1 done");
  // Of one alone the number isn't said twice.
  assert.equal(words([agent("failed")]), "1 agent, failed");
  assert.equal(words([agent("done", { state: "stopped" })]), "1 agent, stopped");
  assert.deepEqual(sentSaid([agent("failed"), agent("done")], side, false).bad, ["1 failed"]);
  assert.match(fn(src("Crew.tsx"), "SentButton"), /\{bad\.length > 0 && <>, <b>\{bad\[0\]\}<\/b><\/>\}/);
  assert.match(src("crew.css"), /\.lc-sentb-t > b \{[^}]*color: var\(--l-danger-text\);/);
});

test("Agents left in the background, or waiting their turn, are said on a line whose turn is over", () => {
  const back = agent("done", { background: true, state: "running" });
  assert.equal(words([back, agent("done")]), "2 agents, 1 still working", "a finished turn reads as if all of them were back");
  assert.equal(words([back, agent("running")], true), "2 agents, 1 in the background");
  assert.equal(words([back]), "1 agent, still working");
  assert.equal(words([agent("done"), agent("running", { waits: true })], true), "2 agents, 1 done, 1 waits");
});

test("A sidekick was handed briefs and is no agent sent, a team was only started, and its lead is never counted", () => {
  const brief = () => agent("done", {}, "sidekick");
  assert.equal(words([brief()]), "1 brief to its sidekick");
  assert.equal(words([brief(), brief()]), "2 briefs to its sidekick");
  assert.equal(words([brief(), agent("done"), agent("done")]), "its sidekick and 2 agents");
  const team = [agent("running", { taskId: "swarm:coordinator" }), agent("done", { taskId: "swarm:a" }), agent("done", { taskId: "swarm:b" })];
  assert.equal(words(team), "started 2 agents");
});

test("A row from before agents were kept on it still counts", () => {
  const { agent: _, ...old } = agent("done");
  assert.equal(words([old as Tool]), "1 agent");
});

test("The steps and the agents are two buttons on one line, each named and saying whether it is open, and neither opens the other", () => {
  const button = fn(src("Crew.tsx"), "SentButton");
  assert.match(button, /<button type="button" className="lc-sentb l-focus" aria-expanded=\{open\} aria-label=\{`\$\{words\}: what each sent back`\}/);
  const sum = fn(src("Timeline.tsx"), "Summary");
  assert.match(sum, /aria-expanded=\{has \? open : undefined\}[^\n]*: its steps`/);
  // Side by side and never one in the other: a button in a button is reached by no keyboard.
  assert.match(sum, /<div className="lc-trail-row">\s*\{own\}\s*<SentButton [^\n]*onOpen=\{\(\) => setAgentsOpen\(!agentsOpen\)\} \/>\s*\{did\}/);
  // While the turn works they are two pills side by side, and one card over them shows what the pressed one opens.
  const pill = fn(src("Timeline.tsx"), "LivePill");
  assert.match(pill, /aria-expanded=\{rows\.length \? card === "steps" : undefined\}[^\n]*onClick=\{press\("steps"\)\}>[\s\S]*<\/button>\s*\{sent\.length > 0 && \(\s*<button type="button" className="lc-lp-b l-focus" aria-expanded=\{card === "agents"\}[^\n]*onClick=\{press\("agents"\)\}>/);
  // With none sent the whole line is the steps' button, as it was.
  assert.match(sum, /\{!agents && did\}\s*<\/button>/);
});

test("What you opened stays open as the turn ends, and no row changes its height as its agent ends", () => {
  const kept = keptSteps("agents-line", "p");
  Object.assign(kept, { agents: true, peeked: ["a1"] });
  assert.deepEqual([keptSteps("agents-line", "p").agents, keptSteps("agents-line", "p").open], [true, false]);
  const tl = src("Timeline.tsx");
  assert.match(fn(tl, "Summary"), /useAgentsOpen\(kept\)/, "the line forgets that the agents were open");
  for (const part of ["LivePill", "Summary"]) assert.match(fn(tl, part), /<Fanout threadId=\{threadId\} tools=\{sent\} kept=\{kept\} \/>/, `${part} forgets which agents were open`);
  const fan = fn(src("Crew.tsx"), "Fanout");
  // An agent's row was two lines at work and one after. A sidekick's has a second for what it changed, so it has one at work too.
  assert.match(fan, /\{side && on && \(\s*<span className="lc-fan-2">/);
  assert.doesNotMatch(fan, /\{on && \(\s*<span className="lc-fan-2">/);
  // The line under them is 6 closer only while nothing is open.
  assert.match(src("session-page.css"), /\.lc-trail:not\(\[data-open\], :has\(> \[data-open\]\)\) \{\s*margin-bottom: -6px;/);
});

test("Open, each agent still has its steps in place, what it was sent to do, on which model, and the way to its page", () => {
  const crew = src("Crew.tsx");
  assert.match(fn(crew, "Fanout"), /<Unfold open=\{peeked\.has\(t\.id\)\}>\s*<Peek threadId=\{threadId\} t=\{t\} about=\{\[[^\n]*task, !side && model, agentCounts\(t\)\]/);
  assert.match(fn(crew, "Peek"), /\{about && <span[\s\S]*onClick=\{\(\) => showAgent\(threadId, t\.id\)\}>\s*Open in Agents/);
});
