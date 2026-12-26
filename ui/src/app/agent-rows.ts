/*
  Who the agents of a session are, in words, and whether it has any: plain code, so engine/test/pinned-card.test.ts runs it
  (no React, no alias imports). The rows they are shown as are team-list.ts's.
*/

/** The roles Liner Code gives a team's members itself: the engine keeps them in English, as the agents are told them (swarm.ts). Any other is the team's own word. */
const ROLES: Record<string, string> = { Coordinator: "Lead", "Swarm Coordinator": "Lead", "Teamwork Coordinator": "Lead", Writer: "Writer", Explorer: "Explorer", "Project Orchestrator": "Orchestrator", "Victory Auditor": "Auditor", "Task Interviewer": "Interviewer" };
/** What a worker you add is when you say nothing else, as it is shown. */
export const WRITER_SAID = ROLES.Writer;
/**
  A member's role as it is shown. It takes who has the role and not the word: handed the word, the build would put it in the
  window's language first (sites.json), and the engine's own name for it is what the list goes by.
*/
export function roleSaid(m: { role: string }): string {
  const own = ROLES[m.role];
  if (own) return own;
  const at = colonIn(m);
  if (at < 0) return m.role;
  const head = m.role.slice(0, at);
  return ROLES[head] ?? head;
}
/** Where a role goes on to say the work ("Writer: next high tide"), as a lead writes it; -1 where it is a role alone. */
const colonIn = (m: { role: string }) => (/^[^:]+: \S/.test(m.role) ? m.role.indexOf(": ") : -1);
/** The longest role the engine keeps (swarm.ts addWorkerNow): one that long may end in half a word. */
const ROLE_MAX = 48;
/** The work a role says after its colon, or nothing. */
export function roleJob(m: { role: string }): string {
  const at = colonIn(m);
  if (at < 0) return "";
  const job = m.role.slice(at + 2).trim();
  return m.role.length < ROLE_MAX ? job : job.replace(/\s+\S*$/, "");
}

/**
  Whether the session works with agents now or did: Fusion (a sidekick), a Swarm or Teamwork on for it, agents at work
  (what the line under the message box counts), or agents its tool sent at any time (what the Session surface counts).
  A session that works alone has none, and + and the panel's start page draw nothing of agents for it.
*/
export function hasAgents(s: { sidekick?: unknown; swarm?: boolean; atWork?: number; worked?: number }) {
  return Boolean(s.sidekick) || Boolean(s.swarm) || (s.atWork ?? 0) > 0 || (s.worked ?? 0) > 0;
}
