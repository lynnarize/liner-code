import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SwarmMember } from "../../contracts/src/swarm.ts";
import { DEPTH_MAX, foldOf, hasAgents, ROWS_MAX, setFold, shownRows, startsOpen, swarmRows, type AgentRow } from "../../ui/src/app/agent-rows.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");
/** The body of the first rule with exactly this selector. */
const rule = (css: string, sel: string) => {
  const at = css.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `no rule ${sel}`);
  return css.slice(at, css.indexOf("\n}", at));
};

test("The session details card floats from the session's ··· menu, one choice kept for every session and across launches", () => {
  // The menu's first row since the redesign (2026-12-22; it was the first of three toggles), ticked while the card is on.
  const menu = read("SessionTop.tsx");
  assert.match(menu, /<Row title="Session details" [^\n]*on=\{details\.on\} onPick=\{\(\) => \(close\(\), details\.onToggle\(\)\)\} \/>\s*<Row title="Terminal"/, "the menu's first row isn't the details card's");
  assert.match(read("Session.tsx"), /<SessionMore details=\{\{ on: detailsOn, onToggle: toggleDetails \}\}/);
  const session = read("Session.tsx");
  assert.match(session, /const sessionOpen = useSessionPinned\(\);/, "the card's state isn't the shared choice (pinned.ts)");
  assert.match(session, /<aside className="lc-pin"[\s\S]*?\{cardLife\.mounted && project && \([\s\S]*?<DetailsCard[\s\S]*?<\/aside>/, "the card isn't in the column under the top row");
  // Drawn while it shows and for the moment it fades (2026-12-23), as every pop-up is.
  assert.match(session, /const cardLife = usePresence\(cardShown, MOTION\.menuOut\);/);
  // Since 2026-12-15 the card steps aside while the panel is open (card-steps-aside.test.ts); its toggle is the card's alone.
  // A mirror (Thread.remote) never shows it: its details are on its own computer.
  assert.match(session, /const cardShown = cardShows\(\{ pinned: sessionOpen, panel: dock\.open, over: cardOver \}\) && !thread\.remote;/, "the card shows on another rule than the shared one (pinned.ts cardShows)");
  assert.match(session, /const toggleDetails = \(\) => toggleCard\(dock\.open, thread\.id\);/, "the toggle opens something other than the card");
  assert.match(session, /if \(is\(e, "surface\.session"\)\) return void \(e\.preventDefault\(\), !e\.repeat && toggleDetails\(\)\);/, "the Session key isn't the details toggle");
  assert.match(read("pinned.ts"), /localStorage\.setItem\(KEY, v \? "1" : "0"\)/, "the toggle's state isn't kept across launches");
});

test("While the details card shows, the chat and the message box step left of it by the thread's word, not the old gutter", () => {
  // Board 4 topic 2 (2026-12-04): the old gutter beside the card squeezed the message box to 330px, under the chat's own 420
  // floor. Since 2026-12-05 (the owner: the card no longer hovers over the chat) the chat steps left by data-card, floored
  // at 420 (polish-b-session-card.test.ts).
  const css = read("app.css");
  assert.doesNotMatch(css, /\[data-pinned\]|--lc-pin-gutter|--lc-pin-shift/, "the chat still keeps a gutter beside the card");
  assert.doesNotMatch(read("Session.tsx"), /data-pinned=/, "the thread still says the card is up by the old word");
  assert.match(css, /\.lc-thread:is\(\[data-card="on"\], \[data-card="open"\]\) > \.lc-thread-foot \{\s*--lc-room-k: 1;/, "the message box doesn't step left of the card");
  assert.match(css, /\n\.lc-thread \{\s*--lc-pin-w: 284px;/, "the card is not the board's 284 wide");
  assert.match(rule(css, ".lc-pin"), /z-index: 4;/, "the column isn't under the message box's 5");
});

test("The details card floats as every pop-up does: the float fill, the one float shadow, a small pop-up's corner, and scrolling never cuts its corner", () => {
  // Board 4 topic 2 (option A): it lost its shadow when it sat flat beside the chat; over the chat it really floats, so it
  // takes the system's own rule for floating things. The scroller is still the card itself, whose shadow (ring included) is
  // drawn outside it, and the column round it doesn't clip.
  const css = read("app.css");
  const card = rule(css, ".lc-dcard");
  assert.match(card, /background: var\(--lc-float\);/, "the card is not in the float fill");
  assert.match(card, /box-shadow: var\(--lc-float-shadow\);/, "the card has no float shadow");
  // One card (2026-12-14): a small pop-up's 16.
  assert.match(card, /border-radius: var\(--lc-r-menu\);/);
  assert.match(card, /overflow: hidden auto;/, "the card doesn't scroll itself");
  assert.match(rule(css, ".lc-pin"), /overflow: visible;/, "the column clips the card's corner and shadow");
});

test("The details card is as lean as a menu: 30px rows at 13 regular on the menu row's corner, a card with a 16px corner 4 in, and no money anywhere in it", () => {
  // The owner, 2026-11-27: make it leaner. It was 34px rows at 13.5/500 on a 16px corner, 6 in.
  const css = read("app.css");
  const box = rule(css, ".lc-dcard");
  assert.match(box, /border-radius: var\(--lc-r-menu\);/);
  assert.match(box, /padding: 4px;/);
  assert.match(box, /--lc-stroke: var\(--lc-menu-stroke\);/, "the card's icons are not drawn lighter, as a menu's");
  assert.match(rule(css, ".lc-dr"), /height: 30px;/);
  const main = rule(css, ".lc-dr-main");
  assert.match(main, /height: 30px;/);
  // A row is 8 where it stands alone; in the card, 4 in from its 16, it takes a menu row's 12 as a menu's rows do (One card).
  assert.match(main, /border-radius: var\(--lc-r-row\);/);
  assert.match(rule(css, ".lc-dcard :is(.lc-dr-main, .lc-da-main, .lc-dc-ctx)"), /border-radius: var\(--lc-r-menu-row\);/, "a lit row pokes out of the card's corner");
  assert.match(main, /font-size: 13px;\s*font-weight: 400;/, "a row's words are heavier than a menu row's");
  assert.match(rule(css, ".lc-dr-main > svg"), /width: 14px;\s*height: 14px;\s*color: var\(--lc-icon\);/, "a row's icon isn't 14 in the muted grey");
  assert.match(rule(css, ".lc-dr-sep"), /height: 0\.5px;\s*margin: 4px -4px;/, "a rule doesn't run edge to edge of the card's 4px");
  const env = read("Env.tsx");
  const card = env.slice(env.indexOf("export function DetailsCard("));
  assert.doesNotMatch(card, /money\(|costUsd|\$\{?\s*[\d.]|"\$/, "the details card says what the session costs");
  for (const words of ["Open in", "Add a script", "Commit", "Changes", "Context", "Fusion"]) assert.ok(card.includes(words), `the card has no ${words} row`);
});

test("Teamwork and a Swarm are not pinned over the chat: their chip opens the team in the Agents panel, the right tab that lists it", () => {
  const crew = read("Crew.tsx");
  assert.doesNotMatch(crew, /export function TeamPin/, "the team still has a card pinned at the chat's right");
  assert.match(crew, /function TeamChip[\s\S]*?onClick=\{\(\) => showTeamView\(threadId, "all"\)\}/, "the team's chip doesn't open the Agents panel");
  assert.doesNotMatch(read("Session.tsx"), /<TeamPin\b/, "the pinned column still holds a team card");
});

test("A Code session keeps no agents, Teamwork or Swarm card at the chat's end, where its Agents panel lists them; Liner Design's chat and a Security scan, with no such panel, keep theirs", () => {
  const session = read("Session.tsx");
  assert.match(session, /<Timeline threadId=\{thread\.id\} docked teamCard=\{false\}/, "the Code session still pins the team's card at the chat's end");
  assert.match(read("Timeline.tsx"), /teamCard = true,/, "the other faces lost the team's card");
  assert.doesNotMatch(read("design/Chat.tsx"), /teamCard=\{false\}/);
  assert.doesNotMatch(read("security/ScanSession.tsx"), /teamCard=\{false\}/);
  const crew = read("Crew.tsx");
  assert.match(crew, /function CrewCardOf\(\{ thread, team \}[\s\S]*?if \(!team\) return null;/, "the card doesn't stand aside for the panel, for a team or a plain crew alike");
});

test("Turning Teamwork or a Swarm on opens the team in the Agents panel, from /teamwork and /swarm, the only way to start one since the Multi-agent row went", () => {
  const session = read("Session.tsx");
  const send = session.slice(session.indexOf("const send = async"), session.indexOf("const send = async") + 1200);
  assert.match(send, /showTeam\(thread\.id\);/, "/teamwork doesn't show the team");
  assert.doesNotMatch(read("DetailsParts.tsx"), /MultiAgentRow|swarm\.enable/, "the details card's Setup starts a team again");
  assert.match(read("Crew.tsx"), /export function showTeam\(threadId: string\) \{\s*showTeamView\(threadId, "all"\);/, "showing the team doesn't open the Agents panel");
});

test("The details card lists only the servers this session started, not every server that runs in the project's folder", () => {
  const env = read("Env.tsx");
  const card = env.slice(env.indexOf("export function DetailsCard("));
  assert.match(card, /rpc\("ports\.list", \{ threadId: thread\.id \}\)[^\n]*x\.owner === "session"/, "the card's servers aren't held to the session's own");
  assert.doesNotMatch(card, /x\.owner !== null/, "the card lists the project's servers too");
});

/* ---------- The details card's agents (the owner's ask, after Antigravity's overview card) ---------- */

const leaf = (key: string, state: AgentRow["state"] = "done"): AgentRow => ({ key, name: key, state, kids: [] });
const member = (o: Partial<SwarmMember> & { name: string }): SwarmMember => ({ role: "", model: "demo:demo", state: "hibernated", workspace: "inherit", mode: "read", channels: [], brief: "", lastReadSeq: 0, tokens: 0, costUsd: 0, ...o }) as SwarmMember;

test("The card's agents show only for a session with agents: Fusion, a tool's subagents, a Swarm or a Teamwork; a session that works alone has no section and no Agents row", () => {
  assert.equal(hasAgents({}), false, "a session that works alone shows agents");
  assert.equal(hasAgents({ sidekick: undefined, swarm: false, atWork: 0, worked: 0 }), false);
  assert.equal(hasAgents({ sidekick: "codex:gpt" }), true, "Fusion shows no agents");
  assert.equal(hasAgents({ worked: 3 }), true, "a tool's subagents that ran show nothing");
  assert.equal(hasAgents({ atWork: 1 }), true, "agents at work (the line under the message box) show nothing");
  assert.equal(hasAgents({ swarm: true }), true, "a Swarm or Teamwork shows nothing");
  const env = read("Env.tsx");
  const card = env.slice(env.indexOf("export function DetailsCard("), env.indexOf("/** A row's state mark"));
  assert.match(card, /<CardAgents thread=\{thread\} onAgents=\{onAgents\} \/>/, "the card has no agents section");
  assert.doesNotMatch(card, /worked\.count > 0 \? `\$\{worked\.count\} worked`|thread\.sidekick \|\| worked\.count > 0/, "today's last row (Fusion · N worked / Agents) is drawn again");
  const section = env.slice(env.indexOf("function CardAgents("));
  assert.match(section, /if \(!hasAgents\(\{ sidekick: thread\.sidekick, swarm: swarmOn, atWork: thread\.agentsAtWork, worked \}\)\) return null;/, "the section shows for a session with no agents");
  // The Session surface's "N agents worked" row, gone with it, said how long they worked: the section's label says it in its tip.
  assert.match(section, /title=\{worked > 0 && duration\(seconds\) \? `\$\{plural\(worked, "agent"\)\} worked for \$\{duration\(seconds\)\}\. Open the Agents surface` : "Open the Agents surface"\}/, "how long the agents worked is lost with the Session surface");
});

test("The card's agent tree is the app's own: crewOf through crewRows for a message's crew, teamTree for a Swarm or a Teamwork, and it asks for nothing", () => {
  const env = read("Env.tsx");
  const section = env.slice(env.indexOf("function CardAgents("));
  assert.match(section, /swarmRows\(swarm\.members, swarm\.mode === "swarm", Boolean\(swarm\.paused\)\) : \[\];\s*const sent = !swarmOn && crew \? crewRows\(crew, providers, asking\) : \[\];/, "the card builds its tree some other way");
  assert.match(section, /const crew = useCrew\(thread\);/, "the crew isn't the Agents surface's");
  assert.doesNotMatch(section, /rpc\(|setInterval|setTimeout/, "the section asks or polls on its own");
  assert.doesNotMatch(read("agent-rows.ts"), /\.parent\b|rpc\(/, "agent-rows works out who is whose child itself");
  assert.match(read("Crew.tsx"), /export function crewRows\(crew: Crew,[\s\S]*?kids: n\.kids\.map\(node\)/, "crewRows doesn't follow crewOf's nesting");
  // A Teamwork: the coordinator, its team as teamTree nests it (a gone parent's member under the coordinator).
  const team = swarmRows([member({ name: "coordinator", role: "Coordinator" }), member({ name: "orch", role: "Project Orchestrator", state: "working" }), member({ name: "tree", role: "Working Tree Explorer", parent: "orch", state: "working" }), member({ name: "lost", role: "Task Interviewer", parent: "gone" })], false, false);
  assert.equal(team.length, 1);
  assert.equal(team[0].name, "Coordinator");
  assert.deepEqual(team[0].kids.map((k) => k.name), ["Project Orchestrator", "Task Interviewer"]);
  assert.deepEqual(team[0].kids[0].kids.map((k) => [k.name, k.state]), [["Working Tree Explorer", "working"]]);
  // A Swarm paused for you: the coordinator waits on you (amber).
  assert.equal(swarmRows([member({ name: "coordinator" }), member({ name: "scout" })], true, true)[0].state, "waits");
  assert.equal(swarmRows([member({ name: "coordinator" }), member({ name: "scout" })], true, false)[0].kids[0].name, "@scout", "a Swarm's peers don't go by @name");
});

test("The card's agent rows: 28 high on a 0.5px guide line 16 in a level, three levels at most, eight rows at most with N more", () => {
  const css = read("app.css");
  const row = rule(css, ".lc-da");
  assert.match(row, /height: 28px;/);
  assert.match(row, /padding-left: calc\(var\(--lc-da-d\) \* 16px\);/, "a level isn't 16 in");
  assert.match(row, /repeating-linear-gradient\(90deg, var\(--lc-hair\) 0 0\.5px, transparent 0\.5px 16px\)/, "children sit on no guide line");
  // At a menu row's 13 regular since the lean pass (2026-11-27), still 28 high.
  assert.match(rule(css, ".lc-da-main"), /height: 28px;[\s\S]*font-size: 13px;/);
  // Three levels: a fourth folds into its parent's count, and its parent can't unfold.
  const deep: AgentRow = { key: "a", name: "a", state: "working", kids: [{ key: "b", name: "b", state: "working", kids: [{ key: "c", name: "c", state: "working", kids: [leaf("d", "working")] }] }] };
  const shown = shownRows([deep], () => true).rows;
  assert.deepEqual(shown.map((r) => [r.node.key, r.depth]), [["a", 0], ["b", 1], ["c", 2]], "more than three levels show");
  assert.equal(DEPTH_MAX, 3);
  assert.deepEqual([shown[2].folds, shown[2].count], [false, 1], "the third level's children don't fold into its count");
  // Eight at most: past that seven and "N more".
  const many = Array.from({ length: 12 }, (_, i) => leaf(`w${i}`));
  const capped = shownRows(many, () => true);
  assert.equal(ROWS_MAX, 8);
  assert.deepEqual([capped.rows.length, capped.more], [7, 5], "more than eight rows show, or N more counts wrong");
  assert.deepEqual([shownRows(many.slice(0, 8), () => true).rows.length, shownRows(many.slice(0, 8), () => true).more], [8, 0], "eight rows don't all show");
  assert.match(read("Env.tsx"), /\{more > 0 && \([\s\S]*?\{more\} more/, "the card has no N more row");
});

test("Folding: a parent with a child at work or waiting starts open, one whose children all finished starts folded, and your folding stays per session", () => {
  const done: AgentRow = { key: "p1", name: "p", state: "done", kids: [leaf("k1"), leaf("k2", "failed")] };
  const busy: AgentRow = { key: "p2", name: "p", state: "working", kids: [leaf("k3"), leaf("k4", "working")] };
  const asks: AgentRow = { key: "p3", name: "p", state: "working", kids: [leaf("k5", "waits")] };
  assert.equal(startsOpen(done), false, "a parent whose children all finished starts open");
  assert.equal(startsOpen(busy), true, "a parent with a child at work starts folded");
  assert.equal(startsOpen(asks), true, "a parent with a child waiting on you starts folded");
  assert.equal(foldOf("t1", done), false);
  setFold("t1", "p1", true);
  assert.equal(foldOf("t1", done), true, "your unfolding isn't kept");
  assert.equal(foldOf("t2", done), false, "one session's folding reaches another");
  assert.deepEqual(shownRows([done], (n) => foldOf("t2", n)).rows.map((r) => r.node.key), ["p1"], "a folded parent's children show");
  assert.deepEqual(shownRows([done], (n) => foldOf("t1", n)).rows.map((r) => r.node.key), ["p1", "k1", "k2"]);
});
