/*
  What the cards at the end of the chat say and when they show (SPEC rule 6, boards Swarm, Tray and Teamwork, 2026-11-25),
  kept apart from React so plain Node can test it (engine/test/chat-cards.test.ts): which plan is the Plan card and when
  its finished steps fold, each card's folded line, and what agents sent back to their lead. What a team's card says is team-list.ts's. No React and no alias imports here.
*/
import type { Item, PlanEntry, ReportHow, Sender, TeamReport } from "../../../contracts/src/index.ts";
import type { SwarmMember, SwarmSnapshot } from "../../../contracts/src/swarm.ts";
import { roleSaid } from "./agent-rows.ts";
import { tr } from "./lang.ts";
import { isJoiner, joinedWords, LEAD, memberJob, NAMED_FIRST, timeSaid } from "./team-list.ts";

// The Plan card's own rule is in contracts, where the engine counts the same plan for the sidebar's card (Thread.steps).
export { planCard } from "../../../contracts/src/plan-steps.ts";

/** A step's words carried on mid-sentence: "The menu turns…" is "the menu turns…", an acronym or a name kept as it is. */
const mid = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** The Plan card folded to one line: the step at work ("Now: …"), else the next one waiting, else that every step is done. */
export function planLine(entries: PlanEntry[]) {
  const now = entries.find((e) => e.status === "in_progress");
  if (now) return `Now: ${mid(now.title)}`;
  const next = entries.find((e) => e.status === "pending");
  if (next) return `Next: ${mid(next.title)}`;
  return entries.length ? "Every step is done" : "";
}

/** "2 of 6 done", or "All 6 done". */
export const planCount = (entries: PlanEntry[]) => {
  const done = entries.filter((e) => e.status === "completed").length;
  return done === entries.length && done > 0 ? `All ${done} done` : `${done} of ${entries.length} done`;
};

/**
  Where a press on a chat card's agents (its name, an agent's row, "N finished ›") takes you. The cards show in every
  face, but only a Code session has the Agents surface: with one on screen for the session, its panel; else the session
  opened in Liner Code with that surface showing; a Liner Security scan opens only in its own face, so there the rows are
  not buttons at all, rather than buttons that do nothing.
*/
export const agentsReach = (sessionShown: boolean, security: boolean): "panel" | "code" | "none" => (sessionShown ? "panel" : security ? "none" : "code");

/**
  The short line a message shows for what an agent was sent. One the engine wrote for you ("You can use STRIPE_KEY now") is said in the
  window's language; your own words, which are in what was sent too, stand as you wrote them.
*/
export function shownWords(it: Pick<Extract<Item, { kind: "user" }>, "text" | "shown">): string {
  const said = it.shown?.text ?? it.text;
  if (it.text.includes(said.trim())) return said;
  const posts = it.shown?.reports && /^The team reported: (\d+) posts?$/.exec(said)?.[1];
  return posts ? `The team reported: ${posts} ${posts === "1" ? "post" : "posts"}` : tr(said);
}

/** What a message about the pull request a session follows says in the chat (engine/src/pr-follow.ts newsFrom), a line for each thing. */
export function prNews(from: Extract<Sender, { kind: "pr" }>): string {
  const lines = [
    from.failed ? `${from.failed} ${from.failed === 1 ? "check" : "checks"} failed on #${from.number}` : "",
    from.clash ? `#${from.number} no longer merges cleanly` : "",
    from.words ? `${from.words} new ${from.words === 1 ? "comment" : "comments"} on #${from.number}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

type TeamRow = Extract<Item, { kind: "tool" }>;
/** The lead's name among the agents, where a text says it to or of the lead: no address, path or longer name. */
const TO_LEAD = /(^|[^\w@./-])@coordinator(?![\w/-]|\.\w)/gi;
/**
  An agent's words as the person reads them: the lead goes by "coordinator" among the agents, a name the person meets nowhere
  else, so it reads "@lead". `taken`: the team has a member called lead, so there it is "the lead", in words. Only what is
  shown: the post and what the agents are told keep the name they wake each other by.
*/
export const leadSaid = (text: string, taken: boolean): string =>
  text.replace(TO_LEAD, (_, before: string) => `${before}${!taken ? "@lead" : before === "" || before === "\n" ? "The lead" : "the lead"}`);
/** Whether a team has a member of its own called lead. */
export const leadTaken = (names: readonly string[]): boolean => names.includes("lead");
/** A sentence that is only a verdict or the word over one: "[pass]", "Verdict: PASS", "Result". */
const BARE_VERDICT = /^(?:(?:(?:final|overall|audit) )?(?:verdict|result|status|conclusion|outcome)\s*[:=—–-]*\s*)?(?:\[[\w -]{1,24}\]|pass(?:ed)?|fail(?:ed)?)?[\s:.!—–-]*$/i;
/** One that only says its work is over or not committed, which the line it stands under says already: "Done.", "It is done, not committed", "Nothing is committed." */
const ONLY_DONE = /^(?:(?:it|this|that|all|work|everything|all of it|(?:my|the|this) (?:part|work|change|changes))(?:'s| is| are)? )?(?:(?:now |all )?(?:done|finished|complete|completed|ready)|(?:not |un)(?:yet )?committed|nothing(?: is| was)? committed)(?:,? (?:and |but )?(?:(?:not |un)(?:yet )?committed|nothing(?: is| was)? committed))?[.!]*$/i;
/**
  What a report says was made or found, in one sentence of its own: the first sentence or list line past whom it is for, a bare
  verdict, word that it is done, and where it was done. `places`: the agent's own branch and worktree, which mean something to
  its lead and nothing to the person. Empty when it says no more than those. The lead reads as the person knows it (leadSaid's `taken`).
*/
export function firstSentence(text: string, places: readonly string[] = [], taken = false) {
  for (const line of text.split("\n")) {
    const bare = line.replace(/^[#>*\-\s]+/, "").replace(/^\d+[.)]\s+/, "").replace(/`|\*\*/g, "").trim().replace(NAMED_FIRST, "");
    for (const one of bare.split(/(?<=[.!?])\s+/)) {
      const said = one.trim();
      if (said && !BARE_VERDICT.test(said) && !ONLY_DONE.test(said) && !places.some((at) => said.includes(at))) return leadSaid(said, taken);
    }
  }
  return "";
}
/** The names an agent's own branch and worktree go by: the branch, and its folder, named after it and gone once its work is in (engine/src/swarm.ts). */
const placesOf = (m?: Pick<SwarmMember, "branch" | "worktreePath">): string[] => [m?.branch, m?.branch?.replaceAll("/", "-"), m?.worktreePath?.split("/").pop()].filter((x): x is string => Boolean(x));

/* ---------- What agents send back to their lead ---------- */

/** One agent in the line's fold: its job, who and how long, a sentence of what it said, and its row in the timeline, which opens its page. */
export type BackRow = { name: string; job: string; who: string; time: string; said: string; model?: string; item?: string };
/** One line: what happened, whose jobs (or which files), and the agents behind it. `warn`: something went wrong, so a sign stands where the logos do. */
export type BackLine = { key: ReportHow | "said"; head: string; rest: string; warn?: true; rows: BackRow[] };
/** What a report says, worst first. One saved before the engine told how it stood, or from an agent still at work, only says that it came. */
const WORST: (ReportHow | "said")[] = ["cut", "fail", "unrun", "ask", "join", "pass", "done", "said"];

/**
  The reports of a wake that are news to the person: those to the lead, and not one from an agent that had reported before and
  changed nothing since. The engine says which those are; no words are read for it.
*/
export const newsIn = (reports: readonly TeamReport[]): TeamReport[] => reports.filter((r) => r.to === "coordinator" && !r.same);

/**
  What the agents sent back, as the lines the chat says it in: what happened and not who wrote to whom, one line for each kind of
  thing and only for those there are. Who they are comes from the team as it is, and from their rows in the timeline for one the
  team no longer has.
*/
export function sentBack(reports: readonly TeamReport[], swarm: Pick<SwarmSnapshot, "plan" | "members"> | null, rows: readonly TeamRow[]): BackLine[] {
  const members = [...(swarm?.members ?? [])];
  for (const t of rows) {
    const name = t.agent?.taskId?.startsWith("swarm:") ? t.agent.taskId.slice(6) : "";
    if (name && name !== "coordinator" && !members.some((m) => m.name === name)) members.push({ name, role: t.agent!.name, brief: t.agent!.brief ?? t.agent!.task ?? "", model: t.agent!.model ?? "", itemId: t.id, files: t.agent!.files } as SwarmMember);
  }
  const taken = leadTaken(members.map((m) => m.name));
  const find = (name: string) => members.find((m) => m.name === name);
  const jobs = (names: readonly string[]) => [...new Set(names.map((n) => (find(n) ? jobShown(find(n)!, { plan: swarm?.plan, members }) : `@${n}`)))].join(", ");
  // An agent that wrote twice before the lead was woken is one agent, and the worst it said counts.
  const each = new Map<string, TeamReport>();
  const rank = (r: TeamReport) => WORST.indexOf(r.how ?? "said");
  for (const r of newsIn(reports)) if (!each.has(r.from) || rank(r) <= rank(each.get(r.from)!)) each.set(r.from, r);
  return WORST.flatMap((key): BackLine[] => {
    const of = [...each.values()].filter((r) => (r.how ?? "said") === key);
    if (!of.length) return [];
    const names = of.map((r) => r.from);
    const n = of.length;
    const files = [...new Set(of.flatMap((r) => r.files ?? []))];
    const about = [...new Set(of.flatMap((r) => r.about ?? []))];
    const said: Record<ReportHow | "said", [head: string, rest: string]> = {
      cut: [n === 1 ? "1 agent couldn't finish" : `${n} agents couldn't finish`, jobs(names)],
      fail: ["The check found a problem", jobs(about)],
      unrun: ["The check couldn't be finished", jobs(about)],
      ask: [n === 1 ? `@${names[0]} asked the lead something` : `${n} agents asked the lead something`, jobs(names)],
      join: [joinedWords({ files: files.map((path) => ({ path })) as SwarmMember["files"] }), files.map((path) => path.split("/").pop()).join(", ")],
      pass: ["The check passed", ""],
      done: [n === 1 ? "1 agent done" : `${n} agents done`, jobs(names)],
      said: [n === 1 ? "1 agent reported" : `${n} agents reported`, jobs(names)],
    };
    const row = (r: TeamReport): BackRow => {
      const m = find(r.from);
      const hand = r.how === "join" || (m && isJoiner(m));
      return { name: r.from, job: hand ? joinedWords(r.files ? { files: r.files.map((path) => ({ path })) as SwarmMember["files"] } : { files: m?.files }) : jobs([r.from]), who: hand ? LEAD : `@${r.from}`, time: timeSaid(r.secs), said: firstSentence(r.text, placesOf(m), taken), model: m?.model || undefined, item: m?.itemId };
    };
    return [{ key, head: said[key][0], rest: said[key][1], ...(key === "cut" || key === "fail" || key === "unrun" ? { warn: true as const } : {}), rows: of.map(row) }];
  });
}
/** A member's job as the list says it. A brief that begins with where to work (a worktree, a branch) or whom to tell says nothing to the person, so its part stands there. */
function jobShown(m: SwarmMember, swarm: Pick<SwarmSnapshot, "plan" | "members">): string {
  if (isJoiner(m)) return joinedWords(m);
  const job = memberJob(m, swarm);
  return /\bworktrees?\b|\bbranch(?:es)?\b|\bswarm\//i.test(job) || leadSaid(job, false) !== job ? roleSaid(m) || `@${m.name}` : job;
}

type Design = Extract<Item, { kind: "design" }>;
/**
  One card per design in a turn: when an agent shows a design, sees the picture and fixes it in the same turn,
  only the latest version of each design shows on the timeline (earlier versions stay in the Design panel's version
  list). `first` keeps the first item's id for each design so a newer version updates the card in place without
  re-running its entry motion.
*/
export function turnDesigns(items: readonly Item[]): { latest: Map<string, Design>; first: Map<string, string> } {
  const latest = new Map<string, Design>();
  const first = new Map<string, string>();
  for (const it of items) {
    if (it.kind !== "design") continue;
    if (!first.has(it.design)) first.set(it.design, it.id);
    latest.set(it.design, it);
  }
  return { latest, first };
}
