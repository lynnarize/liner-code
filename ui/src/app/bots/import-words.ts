/*
  What Import bots says when the bots come from another computer of yours (ImportComputer.tsx): how each computer stands, what one
  bot brings and what to know of it first, how its move goes and what to check once it is here. The move itself is servers.move,
  the same one a bot's own page makes, so its steps and its take-back are server-words.ts's. No React and no alias imports, so
  plain Node can test it (engine/test/bots-import-computer.test.ts).
*/
import type { MoveParts, MovePlan, MoveState, ServerLink } from "../../../../contracts/src/index.ts";
import { joinNames, moveLines, takeBackWords } from "./server-words.ts";
import { plural, type PartKey } from "./settings/kit-words.ts";

/** Said of every move here: where to is always this Mac, also in a window that looks at a server. */
export const HERE = "this Mac";

/** The line under a computer bots live on: how it stands, then who lives there, or the move from it that waits for you. */
export function computerLine(link: ServerLink | undefined, bots: readonly string[] | undefined, unfinished: boolean): string {
  if (unfinished) return "A move from it isn't finished. Open it to see where it stands.";
  if (link?.state === "offline") return "Offline. Liner can't reach it now, and keeps trying.";
  if (link?.state !== "connected") return "Connecting to it now.";
  if (!bots) return "Connected.";
  if (!bots.length) return "Connected. No bots live there.";
  return `Connected. ${bots.length > 3 ? `${bots.length} bots live` : `${joinNames(bots)} ${bots.length === 1 ? "lives" : "live"}`} there.`;
}
/** Why the bots of a computer can't be shown: it can't be reached (what SSH said stands under it, small), or it answered with a refusal. */
export const cantShow = (server: string, linked: boolean, why: string): { title: string; line: string; said?: string } =>
  linked ? { title: `${server} can't say who lives there`, line: `${why} Its bots stay as they are.` } : { title: `${server} can't be reached`, line: "It may be off, or the network is down. Its bots stay as they are, and Liner keeps trying.", said: why };
/** A computer that only runs sessions: said, so nobody looks for its bots. */
export const sessionsOnly = (state: string) => `${state}. It runs your sessions; no bots live there.`;

/** A move from a server to here that hasn't ended: going, or stuck until the person settles it. */
export const unfinished = (m: Pick<MoveState, "dir" | "step">) => m.dir === "from" && m.step !== "done" && m.step !== "failed" && m.step !== "forced";

/** The parts one bot brings in a move, as its chips say them. Its routines go on, unless they were off, or are checks (they run a command, so adopt switches them off). */
export function movePartsOf(b: MoveParts): { k: Exclude<PartKey, "chat" | "connections">; label: string }[] {
  const off = b.routines.filter((r) => !r.on || r.when.kind === "check").length;
  return [
    { k: "job" as const, label: b.job.trim() ? "Its job" : "No job" },
    ...(b.skills.length ? [{ k: "skills" as const, label: plural(b.skills.length, "skill") }] : []),
    ...(b.memory.length ? [{ k: "memory" as const, label: plural(b.memory.length, "memory", "memories") }] : []),
    ...(b.routines.length ? [{ k: "routines" as const, label: `${plural(b.routines.length, "routine")}${off ? (off === b.routines.length ? ", off" : `, ${off} off`) : ""}` }] : []),
    ...(b.files.length ? [{ k: "files" as const, label: plural(b.files.length, "file") }] : []),
  ];
}
/** What becomes of one routine on the way: a check comes off, as its command would run here; the others go on as they were. */
export const routineNote = (r: MoveParts["routines"][number]) => (r.when.kind === "check" ? `Comes switched off: its command would run on ${HERE}.` : r.on ? "Goes on here at the same times." : "Off, as it is there.");

/** The agent tool a bot thinks with that isn't ready here, by its name, or nothing. */
export function toolLacking(agent: string, tools: readonly { id: string; label: string; available: boolean }[]): string | undefined {
  const id = /^@([\w.-]+):/.exec(agent)?.[1];
  const t = tools.find((x) => x.id === id);
  return t?.available ? undefined : (t?.label ?? id);
}

/** What to know of a bot before it moves, each a sentence: who goes with it, the waits that end, what of it stays there, and a server too old to say more. `kept`: this computer still has the Telegram connection it left with. */
export function moveNotes(plan: MovePlan, botId: string, server: string, kept = false): string[] {
  const l = moveLines(plan, botId, server, "from", kept);
  const others = plan.bots.filter((b) => b.id !== botId).map((b) => b.name);
  return [
    ...(others.length ? [`Comes with ${joinNames(others)}: a group lives on one computer.`] : []),
    ...(l.waits ? [l.waits] : []),
    ...l.stays,
    ...(plan.parts ? [] : [`Liner Code on ${server} is too old to show what it brings. It comes whole all the same.`]),
  ];
}
/** What the moving bots' projects need here, once for all of them, or nothing. */
export function projectsNote(plans: readonly MovePlan[]): string | undefined {
  const names = [...new Set(plans.flatMap((p) => p.projects.filter((x) => !x.ticked && !x.problem).map((x) => x.name)))];
  return names.length ? `For ${joinNames(names)} they use your own ${names.length === 1 ? "folder" : "folders"} here, or a fresh clone in ~/Liner Projects if you have none.` : undefined;
}

/** How one move stands, for its row. `waits`: another one goes first. */
export type MoveNow = { state: "waiting" | "working" | "done" | "failed" | "stuck"; line: string; warn?: string };
export function moveNow(m: Pick<MoveState, "step" | "error">, server: string, waits: boolean): MoveNow {
  switch (m.step) {
    case "prepare":
      return waits ? { state: "waiting", line: "Waits for the one before it" } : { state: "working", line: `Getting its projects ready on ${HERE}` };
    case "freeze":
      return { state: "working", line: `${server} lets go of it` };
    case "adopt":
      return { state: "working", line: "Taking in its chat, memory, skills and files" };
    case "confirm":
    case "live":
      return { state: "working", line: "Waking it here" };
    case "done":
      return { state: "done", line: "Lives here now" };
    case "stuck":
      return { state: "stuck", line: `The move stopped halfway, so it may do no work until you settle it.`, ...(m.error ? { warn: m.error } : {}) };
    case "forced":
      return { state: "done", line: "Lives here now", ...(m.error ? { warn: m.error } : {}) };
    default:
      return { state: "failed", line: `Stayed on ${server}`, ...(m.error ? { warn: m.error } : {}) };
  }
}
/** What the pop-up says once no move goes any more: how many bots came, whether any didn't, and whether one waits to be settled. */
export function endedLine(came: number, rest: boolean, stuck: boolean, server: string): string {
  if (!came) return stuck ? `It stopped between ${server} and ${HERE}. Say below how it goes on.` : `Your bots are as they were on ${server}.`;
  const here = came === 1 ? "lives" : "live";
  return rest ? `${came === 1 ? "One" : came} ${here} on ${HERE} now. The rest needs a look.` : `${came === 1 ? "It" : "They"} ${here} on ${HERE} now, and no longer on ${server}.`;
}
/** Whether a move waits its turn: one to here that was started before it still goes. The engine takes them one after another. */
export const waitsTurn = (m: Pick<MoveState, "id" | "step">, all: readonly Pick<MoveState, "id" | "dir" | "step">[]) => {
  if (m.step !== "prepare") return false;
  const at = all.findIndex((x) => x.id === m.id);
  return all.slice(0, Math.max(0, at)).some((x) => unfinished(x) && x.step !== "stuck");
};
/**
  The ways out of a move that stopped halfway. Leaving it there only while this Mac can't have it yet (the engine asks and refuses
  otherwise), and taking it back without the server only once this Mac holds what it was given and the server can't be reached.
*/
export const waysOut = (m: Pick<MoveState, "dir" | "step" | "at">, linked: boolean, bot: string, server: string) => ({
  leave: m.step === "stuck" && (m.at === "freeze" || m.at === "adopt"),
  takeBack: m.at === "freeze" ? undefined : takeBackWords(m, linked, bot, server),
});

/** What to look at once a bot is here: each check that came switched off, and a tool that isn't ready. None: nothing to check. */
export function moveChecks(b: MoveParts | undefined, lacking: string | undefined): string[] {
  const checks = (b?.routines ?? []).filter((r) => r.when.kind === "check").map((r) => `“${r.title}”`);
  return [
    ...(checks.length ? [`${joinNames(checks)} came switched off. Turn ${checks.length === 1 ? "it" : "them"} on to let ${checks.length === 1 ? "its command" : "their commands"} run on ${HERE}.`] : []),
    ...(lacking ? [`${lacking} isn't ready on ${HERE}. Set it up in Settings, or give it another model.`] : []),
  ];
}
