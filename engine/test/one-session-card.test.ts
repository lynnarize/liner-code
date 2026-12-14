/*
  One menu, one card (2026-12-14): the title's menu repeated seven rows of the session details card and two buttons already
  in view. The menu keeps the session's own four rows; the card is the one place for where a session works, every row in
  one shape (name, one fact at the right, one chevron), with its agents said plainly.
*/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { agentsFact, atWorkRows, foldFinished, sentBy, type AgentRow } from "../../ui/src/app/agent-rows.ts";
import { folderName } from "../../ui/src/app/session-pop.ts";

const read = (name: string) => readFileSync(new URL(`../../ui/src/app/${name}`, import.meta.url), "utf8");
const span = (s: string, from: string, to: string) => {
  const a = s.indexOf(from);
  assert.ok(a >= 0, `${from} is missing`);
  const b = s.indexOf(to, a + from.length);
  return s.slice(a, b < 0 ? undefined : b);
};
const row = (key: string, state: AgentRow["state"], more: Partial<AgentRow> = {}): AgentRow => ({ key, name: key, state, item: key, kids: [], ...more });

test("The title's menu holds only what acts on the session: rename, pin, move and open beside, and nothing the details card or a button in view already has", () => {
  const session = read("Session.tsx");
  const menu = span(session, "<EnvMenu", "/>\n              </>");
  for (const title of ['title="Rename"', '"Unpin" : "Pin"', "<MoveToProject", 'title="Open beside"']) assert.ok(menu.includes(title), `the menu lost ${title}`);
  assert.equal((menu.match(/<Row /g) ?? []).length, 3, "the menu has a row beyond rename, pin and open beside (move is its own part)");
  assert.doesNotMatch(menu, /Session details|title="Agents"|<Sep \/>/, "the menu repeats the details toggle or the card's Agents row");
  const env = read("Env.tsx");
  const pop = span(env, "export function EnvMenu(", "\n}\n");
  assert.doesNotMatch(pop, /EnvPanel/, "the menu draws the card's lists again");
  assert.match(pop, /width=\{240\}/, "four short rows in a menu as wide as the old eleven");
  // The lists live once, under the card's rows.
  assert.match(env, /function EnvPanel\(\{ thread, project, close, only, look \}: \{[^\n]*only: More;/, "a list can be drawn outside the card, with no row over it");
});

test("Every row of the details card reads name, then one fact at the right: the folder's name, the branch, files, a pull request's number, context, the preset", () => {
  const env = read("Env.tsx");
  const card = span(env, "export function DetailsCard(", "/** A row's state mark");
  assert.match(card, /<em>\{thread\.worktree \? "its own worktree" : folderName\(cwd\)\}<\/em>/, "where it runs says the checkout, not the folder");
  assert.match(card, /<span className="lc-dr-t">Branch<\/span>\s*<em className="lc-mono">\{branch \?\? "None"\}<\/em>/, "the branch is a bare name with no word for what it is");
  assert.ok(card.indexOf('flip("mac")') < card.indexOf('flip("branch")') && card.indexOf('flip("branch")') < card.indexOf("openIn(editor)"), "the branch isn't right under where it runs");
  assert.doesNotMatch(card, /Show the folder in|in the checkout|Add a project script|Standard preset/, "an old word or the second folder button is back");
  assert.match(card, /<span className="lc-dr-t">Add a script<\/span>/);
  // The fact is pushed to the right end by the sheet, and what follows it sits right after.
  const css = read("app.css");
  assert.match(span(css, ".lc-dr em {", "}"), /margin-left: auto;/, "a row's fact follows its name instead of ending the row");
  assert.match(span(css, ".lc-dr em + .lc-dr-v {", "}"), /margin-left: 0;/);
  assert.equal(folderName("/Users/someone/Projects/Tide Table"), "Tide Table");
  assert.equal(folderName("C:\\work\\tide-table\\"), "tide-table");
});

test("A row that unfolds in the card ends in a chevron down, one that opens the panel in a chevron right, and Compact shows only once the context holds something", () => {
  const env = read("Env.tsx");
  const card = span(env, "export function DetailsCard(", "/** A row's state mark");
  assert.match(card, /const turn = \(\s*<span className="lc-dr-v lc-dr-turn">\s*<I\.chevD size=\{14\} \/>/, "a row that unfolds has no chevron down of its own");
  assert.match(span(card, '<span className="lc-dr-t">Changes</span>', "</div>"), /className="lc-dr-end lc-dr-go"[^>]*onClick=\{onChanges\}>\s*<I\.chevR size=\{14\} \/>/, "Changes doesn't end in the panel's chevron after Commit");
  const parts = read("DetailsParts.tsx");
  const context = span(parts, "export function CardContext(", "export function CardSetup(");
  assert.match(context, /className="lc-dr-end lc-dc-chev"[^>]*>\s*<I\.chevD size=\{14\} \/>/, "Context unfolds in place but ends in the panel's chevron");
  assert.match(context, /\{info && ctx && compactsOn\(info\.provider\) && \(/, "Compact shows over an empty context, where it does nothing");
  assert.match(span(parts, "export function CardSetup(", "/** A list unfolding"), /<span className="lc-dr-v lc-dc-chev">\s*<I\.chevD size=\{14\} \/>/, "Setup unfolds in place but ends in the panel's chevron");
});

test("The card's one fact about its agents: who waits on you first, else how many work and how many finished", () => {
  assert.deepEqual(agentsFact([row("a", "working"), row("b", "working"), row("c", "done"), row("d", "done")], 4), { words: "2 working · 2 finished", waits: false });
  // An agent of an earlier message that finished has no row, and still counts.
  assert.deepEqual(agentsFact([row("a", "working")], 4), { words: "1 working · 3 finished", waits: false });
  assert.deepEqual(agentsFact([], 4), { words: "4 finished", waits: false });
  assert.deepEqual(agentsFact([row("a", "waits"), row("b", "working")], 2), { words: "1 waits for you", waits: true });
  assert.deepEqual(agentsFact([row("a", "waits"), row("b", "waits")], 2), { words: "2 wait for you", waits: true });
  assert.deepEqual(agentsFact([row("a", "working")], 1), { words: "1 working", waits: false });
  assert.deepEqual(agentsFact([], 0), { words: "", waits: false });
  // A team's members under its coordinator are counted through the tree.
  assert.equal(agentsFact([row("coordinator", "working", { kids: [row("w1", "working"), row("w2", "done")] })], 0).words, "2 working · 1 finished");
});

test("A session with no mode lists only its agents at work, the one that waits first, and never the model that sent them", () => {
  const lead: AgentRow = { key: "turn", name: "Opus 5.5", state: "working", kids: [row("explore", "working", { kids: [row("sub", "waits")] }), row("old", "done"), row("stopped", "idle")] };
  assert.deepEqual(sentBy([lead, row("earlier", "working")]).map((r) => r.key), ["explore", "old", "stopped", "earlier"], "the model's own part is counted as an agent");
  const live = atWorkRows([lead, row("earlier", "working")]);
  assert.deepEqual(live.map((r) => r.key), ["sub", "explore", "earlier"]);
  assert.ok(live.every((r) => r.kids.length === 0), "the list is flat");
  const env = read("Env.tsx");
  const section = env.slice(env.indexOf("function CardAgents("));
  assert.match(section, /const roots = swarmOn \? foldFinished\(team\) : pair \? sent : atWorkRows\(sent\);/);
  assert.match(section, /: pair \? "Fusion" : "Agents";/, "a session with no mode calls its agents by a mode's name");
  assert.doesNotMatch(section, /"Subagents"/);
  assert.match(section, /\{words && <em data-tone=\{fact\.waits \? "warn" : undefined\}>\{words\}<\/em>\}/, "the fact isn't the row's own, amber when someone waits");
  assert.doesNotMatch(section, /lc-da-head|data-head/, "the agents' row is a grey label again, unlike the card's other rows");
});

test("A team's finished members with no one under them fold into one line after the ones still on it, two or more on a level", () => {
  const team = foldFinished([row("coordinator", "working", { kids: [row("builder", "working"), row("a", "done"), row("b", "done"), row("lead", "done", { kids: [row("x", "done")] })] })]);
  assert.deepEqual(team[0].kids.map((r) => r.name), ["builder", "lead", "2 finished"]);
  assert.equal(team[0].kids[2].item, undefined, "the folded line opens one agent instead of the Agents surface");
  assert.deepEqual(team[0].kids[1].kids.map((r) => r.name), ["x"], "one finished member alone is folded away");
});

test("Open in shows the editor's own mark, by the id the engine lists it under, and the pencil for one with no drawing", () => {
  const marks = read("editor-icons.tsx");
  const engine = readFileSync(new URL("../src/apps.ts", import.meta.url), "utf8");
  const ids = [...span(marks, "const MARKS", "};").matchAll(/^\s+"([^"]+)": \{/gm)].map((m) => m[1]);
  assert.ok(ids.length >= 3, "fewer editors have a mark than Zed, VS Code and Cursor");
  for (const id of ids) assert.ok(engine.includes(`{ id: "${id}"`), `${id} has a mark but the engine never lists it`);
  assert.match(marks, /if \(!mark\) return kind === "terminal" \? <I\.terminal size=\{size\} \/> : <I\.edit size=\{size\} \/>;/);
  const env = read("Env.tsx");
  assert.match(env, /<EditorIcon id=\{editor\?\.id\} kind=\{editor\?\.kind\} \/>\s*<span className="lc-dr-t">\{editor \? `Open in \$\{editor\.name\}` : "Open in your editor"\}<\/span>/, "Open in keeps the pencil for every editor");
  assert.match(env, /<Row key=\{e\.id\} title=\{e\.name\} icon=\{<EditorIcon id=\{e\.id\} kind=\{e\.kind\} \/>\}/, "the list of editors shows no marks");
});
