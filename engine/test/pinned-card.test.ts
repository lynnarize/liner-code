import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasAgents } from "../../ui/src/app/agent-rows.ts";

const read = (path: string) => readFileSync(new URL(`../../ui/src/app/${path}`, import.meta.url), "utf8");

test("While the session's list shows, the chat and the message box step left of it by the thread's word, not the old gutter", () => {
  // Board 4 topic 2 (2026-12-04): the old gutter beside the card squeezed the message box to 330px, under the chat's own 420
  // floor. Since 2026-12-05 (the owner: the card no longer hovers over the chat) the chat steps left by data-card, now for
  // the list and its rail (session-list.test.ts has the room).
  const css = read("app.css");
  assert.doesNotMatch(css, /\[data-pinned\]|--lc-pin-gutter|--lc-pin-shift/, "the chat still keeps a gutter beside the list");
  assert.doesNotMatch(read("Session.tsx"), /data-pinned=/, "the thread still says it is up by the old word");
  assert.match(css, /\.lc-thread:is\(\[data-card="on"\], \[data-card="open"\]\) > \.lc-thread-foot \{\s*--lc-room-k: 1;/, "the message box doesn't step left of the list");
});

test("Teamwork and a Swarm are not pinned over the chat: their name on the session's list opens the team in the Agents panel, the right tab that lists it", () => {
  const crew = read("Crew.tsx");
  assert.doesNotMatch(crew, /export function TeamPin/, "the team still has a card pinned at the chat's right");
  assert.match(read("TeamList.tsx"), /showTeamView\(thread\.id, "all"\)/, "the team's name doesn't open the Agents panel");
  assert.doesNotMatch(read("Session.tsx"), /<TeamPin\b/, "the pinned column still holds a team card");
});

test("A Code session keeps no agents, Teamwork or Swarm card at the chat's end, where its Agents panel lists them; Liner Design's chat and a Security scan, with no such panel, keep theirs", () => {
  const session = read("Session.tsx");
  assert.match(session, /<Timeline threadId=\{thread\.id\} docked teamCard=\{false\}/, "the Code session still pins the team's card at the chat's end");
  assert.match(read("Timeline.tsx"), /teamCard = true,/, "the other faces lost the team's card");
  assert.doesNotMatch(read("design/Chat.tsx"), /teamCard=\{false\}/);
  assert.doesNotMatch(read("security/ScanSession.tsx"), /teamCard=\{false\}/);
  const crew = read("Crew.tsx");
  assert.match(crew, /export function CrewCard\(\{ threadId, team = true \}[\s\S]*?if \(!thread \|\| !team\) return null;/, "the card doesn't stand aside for the panel, for a team or a plain crew alike");
});

test("Turning Teamwork or a Swarm on opens the team in the Agents panel, from /teamwork and /swarm, the only way to start one since the Multi-agent row went", () => {
  const session = read("Session.tsx");
  const send = session.slice(session.indexOf("const send = async"), session.indexOf("const send = async") + 1200);
  assert.match(send, /showTeam\(thread\.id\);/, "/teamwork doesn't show the team");
  assert.doesNotMatch(read("DetailsParts.tsx"), /MultiAgentRow|swarm\.enable/, "the details card's Setup starts a team again");
  assert.match(read("Crew.tsx"), /export function showTeam\(threadId: string\) \{\s*showTeamView\(threadId, "all"\);/, "showing the team doesn't open the Agents panel");
});

test("A session has agents to show only with Fusion, a tool's subagents, a Swarm or a Teamwork; one that works alone has none", () => {
  assert.equal(hasAgents({}), false, "a session that works alone shows agents");
  assert.equal(hasAgents({ sidekick: undefined, swarm: false, atWork: 0, worked: 0 }), false);
  assert.equal(hasAgents({ sidekick: "codex:gpt" }), true, "Fusion shows no agents");
  assert.equal(hasAgents({ worked: 3 }), true, "a tool's subagents that ran show nothing");
  assert.equal(hasAgents({ atWork: 1 }), true, "agents at work (the line under the message box) show nothing");
  assert.equal(hasAgents({ swarm: true }), true, "a Swarm or Teamwork shows nothing");
});
