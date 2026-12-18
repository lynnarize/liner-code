/*
  What the app says about your servers and the bots on them (contracts/src/servers.ts): where a bot lives, the row of a bot that
  moved away and what it is doing there, the server's card in Where bots live (its facts and the tools signed in there), the
  six steps of adding a server and what stops them, the Move pop-up's lines and steps, and a pushed piece of work. No React
  and no alias imports, so plain Node can test it (engine/test/servers-ui-words.test.ts).
*/
import type { Bot, BotLives, MovePlan, MoveState, MoveStep, ServerBotNow, ServerFacts, ServerProblem, ServerStepKey, ServerTool } from "../../../../contracts/src/index.ts";
import { problemWords, type ProblemWords } from "../settings/environments.ts";
import type { FaceState } from "./faces.ts";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "Pilot", "Pilot and Keel", "Pilot, Keel and Gull". */
export const joinNames = (names: readonly string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** What a bot on a server is doing, as its row says after the server's name; idle says nothing more. */
export function nowWords(now: ServerBotNow | undefined): string {
  switch (now) {
    case "working":
      return "Working";
    case "needs":
      return "Asks you";
    case "waking":
      return "Waking up";
    case "paused":
      return "Paused";
    default:
      return "";
  }
}

/** The face a bot on a server shows in this side's list, from what it is doing there. */
export function nowFace(now: ServerBotNow | undefined): FaceState {
  if (now === "needs") return "needs";
  if (now === "paused") return "asleep";
  if (now === "working" || now === "waking") return "working";
  return "awake";
}

/**
  The line under a bot that lives on the other computer (Bot.lives), in the Bots list: "Moving to harbor…" while it moves,
  "On this Mac" for one a server's window shows that went back to the Mac, else the server's name and what the bot is doing
  there now ("harbor · Working"), "Can't be reached" while the server's link is down. One that asks you there carries the
  Asks tag, as any bot's row does.
*/
export function frozenLine(lives: BotLives, now: ServerBotNow | undefined, linked: boolean | undefined): { text: string; asks?: true } {
  if (lives.state === "leaving") return { text: `Moving to ${lives.name}…` };
  if (lives.state === "arriving") return { text: arrivingWords(lives) };
  if (lives.on === "mac") return { text: `On ${lives.name}` };
  if (linked === false) return { text: `${lives.name} · Can't be reached` };
  const doing = nowWords(now);
  return { text: doing ? `${lives.name} · ${doing}` : lives.name, ...(now === "needs" ? { asks: true as const } : {}) };
}

/**
  Where a bot lives, as its page's home line says it: "On this Mac", "On harbor, always awake" (a bot this engine holds, seen in
  a server's window, or one that moved to a server), "Moving to harbor…" while a move holds it. `server`: the name of the server
  whose engine the window looks at, when it is one.
*/
export function homeWords(lives: BotLives | undefined, server: string | undefined): string {
  if (lives?.state === "leaving") return `Moving to ${lives.name}…`;
  if (lives?.state === "arriving") return arrivingWords(lives);
  if (lives) return lives.on === "mac" ? `On ${lives.name}` : `On ${lives.name}, always awake`;
  return server ? `On ${server}, always awake` : "On this Mac";
}

/** Over a moved bot's chat on this side, in place of its message box: where it lives now, and that its chat is read here only. */
export function livesLine(name: string, lives: BotLives): string {
  if (lives.state === "leaving") return `${name} is moving to ${lives.name}…`;
  if (lives.state === "arriving") return `${name} wakes here once its move ends`;
  return `${name} lives on ${lives.name} now`;
}

/**
  A bot a move brings in, frozen until the move's last step (BotLives.state "arriving"; `on` and `name` are where it comes from):
  "Arriving from harbor…" on this Mac, "On its way here from this Mac" in a server's window.
*/
export const arrivingWords = (lives: Pick<BotLives, "on" | "name">) => (lives.on === "mac" ? `On its way here from ${lives.name}` : `Arriving from ${lives.name}…`);

/** Whether a group lives on the other computer: its lead moved away (a group lives on one computer, and moves with its lead). */
export const groupLives = (leadId: string, bots: readonly Pick<Bot, "id" | "lives">[]) => bots.find((b) => b.id === leadId)?.lives;

/** An agent tool on a server, as the server's card says it: signed in by you there, not (with the line to run there once), not installed. */
export function toolWords(t: ServerTool, server: string): { text: string; command?: string; tone?: "warn" } {
  if (!t.installed) return { text: "Not installed" };
  if (t.signedIn === true) return { text: "Signed in" };
  if (t.signedIn === false) return { text: `Not signed in: run it on ${server} once`, command: t.id, tone: "warn" };
  return { text: "Couldn't tell whether it's signed in" };
}

const GB = 2 ** 30;
/** "Up 12 days", "Up 1 day", "Up 5 hours", "Up a few minutes". */
export function uptimeWords(seconds: number): string {
  const s = Math.max(0, seconds);
  if (s >= 86400) return `Up ${plural(Math.floor(s / 86400), "day")}`;
  if (s >= 3600) return `Up ${plural(Math.floor(s / 3600), "hour")}`;
  return "Up a few minutes";
}
/** "3.1 of 8 GB in use": a machine's memory said the way its maker sells it, whole gigabytes from 4 up. */
export function memWords(total: number, free: number): string {
  const used = Math.max(0, total - free) / GB;
  const all = total / GB;
  return `${used.toFixed(1)} of ${all >= 4 ? Math.round(all) : all.toFixed(1)} GB in use`;
}
/** "a moment ago", "5 minutes ago", "3 hours ago", "2 days ago". */
export function agoWords(at: number, now: number): string {
  const m = Math.floor(Math.max(0, now - at) / 60_000);
  if (m < 1) return "a moment ago";
  if (m < 60) return `${plural(m, "minute")} ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${plural(h, "hour")} ago`;
  return `${plural(Math.floor(h / 24), "day")} ago`;
}
/**
  The server card's grey line: "Your server. Up 12 days, 3.1 of 8 GB in use." from what it says now, or, while it can't be
  reached, when it was last heard from.
*/
export function factsLine(facts: ServerFacts | undefined, stale: boolean, at: number | undefined, now: number): string {
  if (!facts) return "Your server. Nothing heard from it yet.";
  if (stale) return at ? `Your server. Last seen ${agoWords(at, now)}.` : "Your server. Not heard from lately.";
  return `Your server. ${uptimeWords(facts.uptime)}, ${memWords(facts.memTotal, facts.memFree)}.`;
}

/** Each step of adding a server, in the pop-up's words. */
export function serverStepWords(key: ServerStepKey, target: string): string {
  const words: Record<ServerStepKey, string> = {
    reach: `Reach ${target} over SSH`,
    node: "Look for Node 24",
    send: "Send Liner Code from this Mac",
    install: "Install it",
    start: "Start it as your own service, kept running",
    link: "Link this Mac to it through SSH",
  };
  return words[key];
}

/**
  Why adding (or updating) a server stopped, in the panel under the steps: SSH's problems as an environment's say them, and
  the server's own: Node (fetched into Liner's own folder), no server package in this Liner Code, the service that didn't start,
  and the line to run once there so systemd keeps it running after you log out.
*/
export function serverProblemWords(p: ServerProblem, target: string): ProblemWords {
  const pick = { label: "Pick another server", act: "pick" } as const;
  const again = { label: "Try again", act: "again" } as const;
  switch (p.kind) {
    case "node":
      return { title: `Node isn't on ${target}`, line: "Liner Code needs Node 24 there. It can fetch Node into its own folder on the server: no sudo, nothing else on the server changes.", quiet: { label: "I'll install it myself", act: "self" }, main: { label: "Fetch Node", act: "fetch" } };
    case "package":
      return { title: "This Liner Code carries no server package", line: p.message, quiet: pick, main: again };
    case "service":
      return { title: `The service didn't start on ${target}`, line: p.message, ...(p.command ? { command: p.command } : {}), quiet: pick, main: again };
    case "linger":
      return { title: `${target} would stop Liner Code when you log out`, line: "Run this once there, then try again. It asks for your password on the server.", ...(p.command ? { command: p.command } : {}), quiet: pick, main: again };
    default:
      return problemWords({ kind: p.kind, message: p.message, ...(p.command ? { command: p.command } : {}) }, target);
  }
}

/** The four steps a move shows, in order. */
export const MOVE_STEPS = ["prepare", "freeze", "adopt", "confirm"] as const;
type ShownStep = (typeof MOVE_STEPS)[number];
/** One step of a move in the pop-up's words: from this Mac to the server ("to"), or back ("from"). */
export function moveStepWords(key: ShownStep, dir: "to" | "from", bot: string, server: string): string {
  const there = dir === "to" ? server : "this Mac";
  const here = dir === "to" ? "this Mac" : server;
  const words: Record<ShownStep, string> = {
    prepare: `Get its projects ready on ${there}`,
    freeze: `Hold ${bot} on ${here} while it moves`,
    adopt: `${there.charAt(0).toUpperCase()}${there.slice(1)} takes it over`,
    confirm: `Mark it as moved on ${here}`,
  };
  return words[key];
}
/**
  How each of the four steps stands for a move as the Mac keeps it: the steps before the one going are done, it works, the rest
  wait; all done once it is done; the step that was going (`at`) failed when it stuck or failed. A move taken back without the
  server leaves every step after holding it as failed. The last step (`live`, the bots waking there) shows as the fourth's end.
*/
export function moveSteps(m: Pick<MoveState, "step" | "at">): { key: ShownStep; state: "waiting" | "working" | "done" | "failed" }[] {
  const shown = (s: MoveStep | undefined) => MOVE_STEPS.indexOf((s === "live" ? "confirm" : s) as ShownStep);
  if (m.step === "done") return MOVE_STEPS.map((key) => ({ key, state: "done" }));
  const stopped = m.step === "stuck" || m.step === "failed" || m.step === "forced";
  const at = stopped ? Math.max(0, shown(m.at)) : shown(m.step);
  return MOVE_STEPS.map((key, i) => ({ key, state: i < at ? "done" : i === at ? (stopped ? "failed" : "working") : "waiting" }));
}

/**
  Whether a stuck move offers Take it back anyway, and what its confirm says. Back from a server that can't be reached, as
  ever; and a move to a server that stuck once the server may hold the bot (adopt, confirm), when the server's copy never runs
  and freezes for good the next time it answers; or at its last step (live), when the server may have woken it, so it may run on
  both until that server answers. Otherwise none.
*/
export function takeBackWords(m: Pick<MoveState, "dir" | "step" | "at">, linked: boolean, bot: string, server: string): { title: string; description: string } | undefined {
  if (m.step !== "stuck") return undefined;
  if (m.dir === "from") {
    if (linked) return undefined;
    return { title: `Take ${bot} back without ${server}?`, description: `${server} can't be reached, so it can't say whether it has ${bot}. If ${server} still runs, ${bot} may run on both until ${server} answers; then ${server} is told to hold it.` };
  }
  if (m.at === "adopt" || m.at === "confirm") return { title: `Keep ${bot} on this Mac without ${server}?`, description: `${server} may have taken it in, but it never woke there. Its copy on ${server} never runs, and freezes for good the next time ${server} answers.` };
  if (m.at === "live") return { title: `Keep ${bot} on this Mac without ${server}?`, description: `${server} may have woken it already. ${bot} may run on both until ${server} answers; then its copy there freezes for good.` };
  return undefined;
}

/** The Move pop-up's lines, worked out from the plan (servers.planMove): who goes, what goes with them, and what stays or ends. */
export type MoveLines = {
  title: string;
  who: string;
  groups?: string;
  projectsHead?: string;
  projects: { name: string; line: string; problem?: string }[];
  waits?: string;
  routines?: string;
  sessions?: string;
  why?: string;
};
export function moveLines(plan: MovePlan, botId: string, server: string, dir: "to" | "from"): MoveLines {
  const there = dir === "to" ? server : "this Mac";
  const here = dir === "to" ? "this Mac" : server;
  const first = plan.bots.find((b) => b.id === botId) ?? plan.bots[0];
  const name = first?.name ?? "This bot";
  const others = plan.bots.filter((b) => b.id !== first?.id).map((b) => b.name);
  const groups = plan.groups.map((g) => g.name);
  const projects = plan.projects.map((p) => ({ name: p.name, line: p.origin ?? "No remote", ...(p.problem ? { problem: p.problem } : {}) }));
  return {
    title: `Move ${name} to ${there}`,
    who: others.length ? `${name} goes, with ${joinNames(others)}: a group lives on one computer.` : `${name} goes, with its chat, memory and routines.`,
    ...(groups.length ? { groups: groups.length === 1 ? `The group chat ${groups[0]} goes with it.` : `The group chats ${joinNames(groups)} go with them.` } : {}),
    ...(projects.length ? { projectsHead: dir === "to" ? `${server} works from what's pushed to origin; changes not pushed stay here.` : "This Mac works from your own folder of each project, found by its remote." } : {}),
    projects,
    ...(plan.waits.length ? { waits: plan.waits.length === 1 ? `Its wait "${plan.waits[0].title}" ends: its command runs on ${here}.` : `${plan.waits.length} waits end: their commands run on ${here}.` } : {}),
    ...(plan.routines ? { routines: `${plural(plan.routines, "routine")} ${plan.routines === 1 ? "goes" : "go"} along, at your own clock.` } : {}),
    ...(plan.sessions ? { sessions: `${plural(plan.sessions, "work session")} ${plan.sessions === 1 ? "stays" : "stay"} on ${here}.` } : {}),
    ...(!plan.can ? { why: plan.why ?? `It can't move now.` } : {}),
  };
}

/** A piece of work a server pushed (BotTask.pushed), as its line says it. */
export const pushedWords = (p: { branch: string }) => `Pushed ${p.branch} to origin`;
/** What Land here did, in words. */
export function landHereWords(r: { files: number; onto?: string; folder: string }): string {
  return `Landed ${plural(r.files, "file")} in ${r.folder}${r.onto ? `, onto ${r.onto}` : ""}.`;
}
/** A piece of work whose session stayed on the computer the bot moved from (BotTask.on). */
export const onWords = (on: string) => `Its session is on ${on}`;

/** The name of the server whose engine the window sees, for "Runs on harbor": the Mac's name for it, else the server's own, else none (this Mac). */
export function serverName(o: { server?: { name: string }; place: string; servers: readonly { id: string; name: string }[] }): string | undefined {
  if (!o.server) return undefined;
  return o.servers.find((x) => x.id === o.place)?.name ?? o.server.name;
}
/** The one question Land here asks before it merges: the branch, how many files, and where on this Mac. */
export function landHereAsk(p: { branch: string; files: number }, project: string | undefined): string {
  const files = `${p.files} ${p.files === 1 ? "file" : "files"}`;
  return `Land ${p.branch} (${files}) in ${project ? `your folder of ${project}` : "your own folder of this project"} on this Mac?`;
}
