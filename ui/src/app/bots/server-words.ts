/*
  What the app says about your servers and the bots on them (contracts/src/servers.ts): where a bot lives, the row of a bot that
  moved away and what it is doing there, the server's card in Where bots live (its facts and the tools signed in there), the
  six steps of adding a server and what stops them, the Move pop-up's lines and steps, and a pushed piece of work. No React
  and no alias imports, so plain Node can test it (engine/test/servers-ui-words.test.ts).
*/
import { ENDPOINT_TOOL, LINER_CLI_PROVIDER } from "../../../../contracts/src/index.ts";
import type { Bot, BotLives, BotServer, ComputerTool, MovePlan, MoveState, MoveStep, ServerBotNow, ServerFacts, ServerLink, ServerProblem, ServerStepKey, ServerTool } from "../../../../contracts/src/index.ts";
import { isBehind, problemWords, type ProblemWords, type StepAt } from "../settings/environments.ts";
import { isGo } from "../cloud-models.ts";
import type { FaceState } from "./faces.ts";
import { point, tr } from "../lang.ts";
import { andList } from "../list-words.ts";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "Pilot", "Pilot and Keel", "Pilot, Keel and Gull". */
export const joinNames = andList;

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
  if (now === "paused") return "asleep";
  if (now === "working" || now === "waking") return "working";
  return "awake";
}

/**
  The line under a bot that lives on the other computer (Bot.lives), in the Bots list: "Moving to harbor…" while it moves,
  "On this Mac" for one a server's window shows that went back to the Mac, else the server's name and what the bot is doing
  there now ("On harbor · Working"), "harbor can't be reached" while its link is down. One that asks you there carries the
  Asks tag, as any bot's row does, and so does one whose move stopped (`stopped`): its chat has the card that settles it, and
  until then it runs nowhere.
*/
export function frozenLine(lives: BotLives, now: ServerBotNow | undefined, linked: boolean | undefined, stopped?: boolean, /** It lives on the computer that keeps your bots on, as nearly all of them do: the row says what it does, or else this, and not where. */ idle?: string): { text: string; asks?: true } {
  if (stopped) return { text: "Move stopped", asks: true };
  if (lives.state === "leaving") return { text: `Moving to ${lives.name}…` };
  if (lives.state === "arriving") return { text: arrivingWords(lives) };
  if (lives.on === "mac") return { text: `On ${lives.name}` };
  if (linked === false) return { text: `${lives.name} can't be reached` };
  const doing = nowWords(now);
  if (idle !== undefined) return { text: doing || idle, ...(now === "needs" ? { asks: true as const } : {}) };
  return { text: doing ? `On ${lives.name} · ${doing}` : `On ${lives.name}`, ...(now === "needs" ? { asks: true as const } : {}) };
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

/** Whether people besides you write to it now: one connected to Telegram, all steps done, that lives here. */
export const metByCustomers = (bot: Pick<Bot, "lives" | "telegram">) => Boolean(bot.telegram && !bot.telegram.needs.length && !bot.lives);
/** Under a bot's name in its settings: whose it is, and where it lives. `here`: this computer, in the system's own word. */
export function whoseLine(bot: Pick<Bot, "lives" | "telegram">, server: string | undefined, here: string): string {
  if (bot.lives && bot.lives.state !== "gone") return `Private to you. ${homeWords(bot.lives, server)}`;
  const at = bot.lives?.name ?? server ?? here;
  return metByCustomers(bot) ? `Your customers write to it on Telegram. It lives on ${at}` : `Private to you, on ${at}`;
}

/** Over a moved bot's chat on this side, in place of its message box: where it lives now, and that its chat is read here only. */
export function livesLine(name: string, lives: BotLives, listed = true): string {
  if (lives.state === "gone" && !listed) return `${name} went to ${lives.name}, which isn't in Liner Code any more`;
  if (lives.state !== "gone") return `${name} is moving. You can write again in a moment.`;
  return `${name} lives on ${lives.name} now`;
}

/** Over the settings of a bot that isn't run here, which are off: where they are changed, or that they come back once its move is over. */
export const lockedLine = (name: string, lives: BotLives): string => (lives.state === "gone" ? `${name} lives on ${lives.name} now. Change its settings there.` : `${name} is moving. Its settings can be changed again in a moment.`);

/**
  A bot a move brings in, frozen until the move's last step (BotLives.state "arriving"; `on` and `name` are where it comes from):
  "Arriving from harbor…" on this Mac, "On its way here from this Mac" in a server's window.
*/
export const arrivingWords = (lives: Pick<BotLives, "on" | "name">) => (lives.on === "mac" ? `On its way here from ${lives.name}` : `Arriving from ${lives.name}…`);

/** Whether a group lives on the other computer: its lead moved away (a group lives on one computer, and moves with its lead). */
export const groupLives = (leadId: string, bots: readonly Pick<Bot, "id" | "lives">[]) => bots.find((b) => b.id === leadId)?.lives;

/**
  An agent tool on a server, as the server says it: signed in by you there, on a key you gave it, not signed in, not installed; and the press that
  helps. `waits`: its sign-in was opened in the Terminal here and hasn't landed yet, so it says that it waits, and what to do there (`how`).
*/
export function toolWords(t: ServerTool, waits?: boolean): { text: string; act?: "sign-in" | "install"; tone?: "warn"; how?: string } {
  if (!t.installed) return waits ? { text: "Installing in the Terminal", act: "install", how: `Its sign-in comes right after. ${signInHow(t.id)}` } : { text: "Not installed", act: "install" };
  if (t.key) return { text: "Uses its API key" };
  if (t.signedIn === true) return { text: "Signed in" };
  if (waits) return { text: "Waiting for you in the Terminal", act: "sign-in", how: signInHow(t.id) };
  if (t.signedIn === false) return { text: "Not signed in", act: "sign-in", tone: "warn" };
  return { text: "Can't tell whether it's signed in", act: "sign-in" };
}
/** What each tool's own sign-in asks for on a computer with no browser of its own. */
export const signInHow = (id: ServerTool["id"]): string => (id === "codex" ? "Open the link in the Terminal and type the code it shows." : "Open the link in the Terminal, then paste the code back there.");
/** The command that signs a tool in there, for a computer no Terminal line of ours reaches. */
export const signInCommand = (id: ServerTool["id"]): string => THERE[id].login;
/** Whether a server's Liner Code is older than this Mac's, or was packed before it: one that doesn't say what its bots can run on through OpenCode runs them on Claude Code and Codex alone. */
export const serverBehind = (s: Pick<BotServer, "version" | "facts">, here: string | undefined): boolean => isBehind(s.facts?.version ?? s.version, here) || Boolean(s.facts && !s.facts.models);
/**
  What each tool is signed in and installed with on a computer with no screen of its own. Installed under the person's own folder:
  with the system's Node npm's own place is /usr, which only root may write. ~/.local/bin is first where the line below and the
  server's engine (servers.ts serverStartScript) look for programs.
*/
const THERE: Record<ServerTool["id"], { login: string; install: string }> = {
  claude: { login: "claude auth login", install: "npm install -g --prefix $HOME/.local @anthropic-ai/claude-code" },
  codex: { login: "codex login --device-auth", install: "npm install -g --prefix $HOME/.local @openai/codex" },
};
/**
  The line for this computer's Terminal that does it on the server: the person's own ssh, to a target Liner Code already uses, with a
  terminal there (-t) and the folders the server's engine looks for its tools in. Every word of the far part is one of ours, quoted
  whole, so nothing in it is read by the shell here. Windows runs it inside a line of its own quotes (desktop main.ts runInTerminal),
  where the far part's come out unpaired: so it has none of what cmd acts on (& | < > ^ %), and the sign-in after an install is an `if`. A target holds no quote or space (ssh-env.ts okTarget).
*/
export function serverLine(target: string, tool: ServerTool["id"], what: "sign-in" | "install", windows: boolean, /** The start of the line up to the computer's name, as the engine gives it, for one the person's own ssh doesn't know (instabox.terminal). */ ssh?: string): string {
  const t = THERE[tool];
  const far = `export PATH=$HOME/.local/bin:$HOME/.liner-server/node/bin:$HOME/.npm-global/bin:/usr/local/bin:$PATH; ${what === "install" ? `if ${t.install}; then ${t.login}; fi` : t.login}`;
  const q = windows ? '"' : "'";
  if (ssh) return `${ssh} ${q}${far}${q}`;
  return `ssh -t ${/^[A-Za-z0-9._@:-]+$/.test(target) ? target : `${q}${target}${q}`} ${q}${far}${q}`;
}
/** How many bots a server's memory holds at work, in its own count; or that it doesn't say. */
export function roomWords(f: ServerFacts, server: string): string {
  if (f.room === undefined) return `${server} doesn't say how many bots it has room for.`;
  if (f.room === 0) return `No room for a bot at work on ${server} right now: ${point((f.memFree / GB).toFixed(1))} GB of its memory is free.`;
  return `Room for about ${plural(f.room, "bot")} at work at once on ${server}, from the memory free there now.`;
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
  return `${point(used.toFixed(1))} of ${all >= 4 ? Math.round(all) : point(all.toFixed(1))} GB in use`;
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

/**
  What a server's menu offers to get Liner Code running there: an update when it runs an older one than this Mac, else a start
  while it doesn't answer (with no systemd there nothing else brings it back once it stopped), else nothing. Both are the same run.
*/
export function bringUp(link: ServerLink["state"] | undefined, behind: boolean): "update" | "start" | undefined {
  if (behind) return "update";
  return link === "offline" || link === "connecting" ? "start" : undefined;
}

/** Each step of adding a server, in the pop-up's words: what it will do, what it does now, and what it did. */
export function serverStepWords(key: ServerStepKey, target: string, state: StepAt = "waiting"): string {
  const words: Record<ServerStepKey, [string, string, string]> = {
    reach: [`Reach ${target} over SSH`, `Reaching ${target} over SSH`, `Reached ${target} over SSH`],
    node: ["Look for Node 24", "Looking for Node 24", "Found Node 24"],
    send: ["Send Liner Code from this Mac", "Sending Liner Code from this Mac", "Sent Liner Code from this Mac"],
    install: ["Install it", "Installing it", "Installed it"],
    start: ["Start it as your own service, kept running", "Starting it as your own service", "Started it as your own service"],
    link: ["Link this Mac to it through SSH", "Linking this Mac to it through SSH", "Linked this Mac to it through SSH"],
  };
  return words[key][state === "working" ? 1 : state === "done" ? 2 : 0];
}
/** The quiet line under a step: the fact it came back with, once done, else what it means for the server. */
export function serverStepNote(key: ServerStepKey, state: StepAt = "waiting", fact?: string): string {
  if (state === "done" && fact) return fact;
  if (state === "done" && key === "node") return "Ready to use";
  const notes: Record<ServerStepKey, string> = {
    reach: "With the keys your SSH already uses",
    node: "If it isn't there, you're asked before anything is fetched",
    send: "The same version as this Mac's",
    install: "Into Liner's own folder, nothing system-wide",
    start: "Keeps running when you log out or close this Mac",
    link: "A private tunnel: no open port, no public address",
  };
  return notes[key];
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
/**
  One step of a move as its card says it, from this Mac to the server ("to") or back ("from"): what it will do, what it does now
  and what it did, and a quiet line on what that means.
*/
export function moveStepWords(key: ShownStep, dir: "to" | "from", bot: string, server: string, state: StepAt = "waiting"): { title: string; note: string } {
  const there = dir === "to" ? server : "this Mac";
  const here = dir === "to" ? "this Mac" : server;
  const words: Record<ShownStep, [string, string, string, string]> = {
    prepare: [`Get its projects ready on ${there}`, `Getting its projects ready on ${there}`, `Got its projects ready on ${there}`, "Its own copy of each, found by the project's remote"],
    freeze: [`Hold ${bot} on ${here}`, `Holding ${bot} on ${here}`, `Held ${bot} on ${here}`, "Nothing of it runs while it moves"],
    adopt: ["Hand it over", "Handing it over", "Handed it over", "Its chats, memory, plans, routines, skills and files"],
    confirm: [`Wake up on ${there}`, `Waking up on ${there}`, `Woke up on ${there}`, dir === "to" ? "Then it carries on with this Mac closed" : "It runs here again, while this Mac is awake"],
  };
  const w = words[key];
  return { title: w[state === "working" ? 1 : state === "done" ? 2 : 0], note: w[3] };
}
/**
  What a move to a server waits for before anything is held, by the name of what the bot thinks with: OpenCode, which runs it, is fetched there
  once the first key is switched on, and that can take minutes. Nothing for a bot that doesn't need it, or once it is there.
*/
export function moveWaits(m: Pick<MoveState, "dir" | "step" | "botIds">, bots: readonly Pick<Bot, "id" | "agent">[], models: readonly ComputerTool[] | undefined): string | undefined {
  if (m.dir !== "to" || m.step !== "prepare") return undefined;
  const refs = bots.filter((b) => m.botIds.includes(b.id)).map((b) => b.agent.replace(/^@/, ""));
  const t = models?.find((t) => t.why === "fetching" && refs.some((r) => (t.kind === "go" ? isGo(r) : t.kind === "cli" ? r.startsWith(`${t.id}:`) : r.startsWith(`${ENDPOINT_TOOL.chat}.${t.id}:`))));
  return t?.kind === "cli" ? t.id : t?.label;
}
/** `by` is what moveWaits says: a service's name, or Liner Code Cli by its id, which fetches itself. */
export const moveWaitsWords = (by: string): string => by === LINER_CLI_PROVIDER ? "Installing Liner Code Cli." : `Fetching OpenCode for ${by}. It can take minutes.`;
/** "Step 3 of 4": the one going, or that stopped. */
export function moveStepAt(steps: readonly { state: StepAt }[]): string {
  const at = steps.findIndex((s) => s.state === "working" || s.state === "failed");
  return `Step ${at < 0 ? steps.length : at + 1} of ${steps.length}`;
}
/** What a move's card and pop-up are called, by what happened to it. */
export function moveTitle(m: Pick<MoveState, "step" | "dir">, bot: string, server: string): string {
  const there = m.dir === "to" ? server : "this Mac";
  switch (m.step) {
    case "done":
      return `${bot} lives on ${there} now`;
    case "stuck":
      return `${bot}'s move to ${there} stopped`;
    case "failed":
      return `${bot} didn't move to ${there}`;
    // Taken back by hand: a bot on its way out of this Mac never left it.
    case "forced":
      return m.dir === "to" ? `${bot} stays on this Mac` : `${bot} was taken back to this Mac`;
    default:
      return `Moving ${bot} to ${there}`;
  }
}
/** Why a stuck move waits: a server that never answered, or a side that answered no, and why. */
export function stuckWords(m: Pick<MoveState, "dir" | "at" | "unanswered">, server: string): string {
  if (m.unanswered) return `No answer from ${server}`;
  const there = m.dir === "to" ? server : "this Mac";
  const here = m.dir === "to" ? "this Mac" : server;
  const who = m.at === "freeze" || m.at === "confirm" ? here : there;
  return `${who === "this Mac" ? "This Mac" : who} said no`;
}
/** Beside a bot this Mac runs, when a server says it runs there as well (BotServer.twice). An old copy is held by itself once the server hears it; a newer one waits for you. */
export function twiceWords(botId: string, servers: readonly BotServer[]): { text: string; tone?: "warn" } | undefined {
  for (const s of servers) {
    const t = s.twice?.find((x) => x.id === botId);
    if (t) return t.kind === "old" ? { text: `Old copy runs on ${s.name}` } : { text: `Newer copy runs on ${s.name}`, tone: "warn" };
  }
  return undefined;
}
/** The card in a bot's chat while a server runs it too: what is so, and what settles it. */
export function twiceCard(botId: string, bot: string, servers: readonly BotServer[]): { server: BotServer; kind: "old" | "newer"; title: string; line: string } | undefined {
  for (const s of servers) {
    const t = s.twice?.find((x) => x.id === botId);
    if (t?.kind === "newer") return { server: s, kind: t.kind, title: `A newer copy of ${bot} runs on ${s.name}`, line: `Both run until you pick one. The other is held where it is. If this Mac was put back from a backup, ${s.name}'s is the one with your latest chats.` };
    if (t) return { server: s, kind: t.kind, title: `An old copy of ${bot} still runs on ${s.name}`, line: `${s.name} is told to hold it each time it answers. If this stays, update Liner Code there.` };
  }
  return undefined;
}
/** Who a server doesn't have any more: "Reef isn't on harbor any more". */
export const goneFrom = (names: readonly string[], server: string) => (names.length === 1 ? `${names[0]} isn't on ${server} any more` : `${few(names)} aren't on ${server} any more`);
/** What the picks in Forget go on from, once this Mac has a backup of any of them: the newest of each, and what it can't have. Which day that is stands beside each one (backup-words.ts). */
const fromBackup = (names: readonly string[]) => ` ${names.length === 1 ? `Here ${names[0]} goes on from its newest backup` : "Here each one goes on from its newest backup"}. What came after that is lost.`;
/**
  Forget, for a server that answers and has none of these bots any more, though this Mac still has them: nothing there is lost that isn't already, so
  it says what the picks go on from. `first`: what forgetting it leaves there, in its own sentences.
*/
export const forgetEmptyWords = (first: string, server: string, names: readonly string[], saved: readonly string[]): string => `${first} ${goneFrom(names, server)}.${saved.length ? fromBackup(saved) : names.length === 1 ? " The copy here is from before it moved. Pick what becomes of it." : " The copies here are from before they moved. Pick what becomes of each."}`;
/** Forget it anyway, for a server that can't be reached: what is not known, and what the picks below do. `saved`: who they are, once this Mac has a backup of any. */
export function forgetAnywayWords(server: string, bots: number, made: readonly string[], saved: readonly string[] = []): string {
  const runs = `${server} can't be reached, so nothing there is stopped: if it still runs, ${made.length ? `${joinNames(made)} and any other bot on it go` : "its bots go"} on there.`;
  if (saved.length) return `${runs}${fromBackup(saved)}`;
  const back = bots ? ` ${bots === 1 ? "The copy here is" : "The copies here are"} from before ${bots === 1 ? "it" : "they"} moved. Pick what becomes of ${bots === 1 ? "it" : "each"}.` : "";
  return `${runs}${back} Add ${server} again later, and it is told to hold its copies of the bots that live here by then.`;
}
/** Phones that were added on a computer that can't be asked: they get in there until it is added here again, when they are let go of. */
export function phonesLeftWords(phones: readonly { name: string }[]): string {
  if (!phones.length) return "";
  return phones.length === 1 ? `${phones[0].name} can still get in there until you add that computer here again. Turn it off if it is lost.` : "Phones you added can still get in there until you add that computer here again. Turn it off if one of them is lost.";
}
/** Forget, for an Instabox computer that was deleted there: nothing runs on it any more, so only what is here is to be settled. */
export function forgetGoneWords(name: string, bots: number, made: readonly string[], saved: readonly string[] = []): string {
  const lost = made.length ? ` ${joinNames(made)} had no copy here and went with it.` : "";
  const back = saved.length ? fromBackup(saved) : bots ? ` ${bots === 1 ? "The copy here is" : "The copies here are"} from before ${bots === 1 ? "it" : "they"} moved. Pick what becomes of ${bots === 1 ? "it" : "each"}.` : "";
  return `${name} was deleted at Instabox, so nothing runs there any more.${lost}${back}`;
}
/** Why a server can't be forgotten yet, as the engine would say it (servers.ts forget): bots live there and it can be asked to give them back. */
export const forgetFirst = (server: string, bots: readonly string[]) => `${joinNames(bots)} ${bots.length === 1 ? "lives" : "live"} on ${server}. Move ${bots.length === 1 ? "it" : "them"} to this Mac or delete ${bots.length === 1 ? "it" : "them"} there first.`;
/** What Forget does and leaves: `bots`, those made there that a server out of reach keeps running; the keys given for its tools stay in its own folder. */
export function forgetWords(server: string, facts: ServerFacts | undefined, bots: readonly string[]): string {
  const keys = (facts?.tools ?? []).filter((t) => t.key).map((t) => (t.id === "codex" ? "Codex" : "Claude Code"));
  const runs = bots.length ? `${joinNames(bots)} ${bots.length === 1 ? "goes" : "go"} on there, with no way to ${bots.length === 1 ? "it" : "them"} from here` : "Liner Code goes on running there";
  const kept = keys.length ? `the API ${keys.length === 1 ? "key" : "keys"} you gave it for ${joinNames(keys)}` : facts ? "" : "any API key you gave it";
  return `This Mac stops reaching it, and nothing on it is removed. ${runs}. ${kept ? `The sign-ins you made there and ${kept} stay on ${server}` : `The sign-ins you made there stay on ${server}`}: to end them, sign out there${kept ? " and take the key back at its provider" : ""}. Add it again to use it.`;
}
/** Whether a move still goes, or waits for the person to settle it. */
export const moveGoes = (m: Pick<MoveState, "step">) => m.step !== "done" && m.step !== "failed" && m.step !== "forced";
/** Whether a move of this bot stopped and hasn't been settled. */
export const moveStopped = (moves: readonly Pick<MoveState, "step" | "botIds">[], botId: string) => moves.some((m) => m.step === "stuck" && m.botIds.includes(botId));
/** How long a move that stopped, or that was taken back by hand, stays told in the bot's chat. */
export const MOVE_TOLD_MS = 60 * 60_000;
/** The move a bot's chat shows: the one going, else the newest that ended other than well a while ago. One that went through needs no card: the bot is there. */
export function moveShown(moves: readonly MoveState[], botId: string, now: number): MoveState | undefined {
  const mine = moves.filter((m) => m.botIds.includes(botId));
  return mine.find(moveGoes) ?? mine.filter((m) => m.step !== "done" && now - m.updatedAt < MOVE_TOLD_MS && !mine.some((x) => x.createdAt > m.createdAt)).at(-1);
}
/** How a move ended, in the engine's own words where it has any: they say what was and wasn't left behind. */
export function moveEnded(m: Pick<MoveState, "step" | "error">, bot: string, server: string, there: string): string | undefined {
  if (m.step === "done") return `${bot} lives on ${there} now.`;
  if (m.step === "forced") return m.error ?? `${bot} is back on this Mac. It may run on both until ${server} answers, and ${server} is told to hold it then.`;
  return m.step === "failed" ? (m.error ?? "The move stopped before anything was held. Nothing changed.") : undefined;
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
  /** The other side's engine can't take its skills and files. */
  kit?: string;
  /** What it uses that stays on the computer it leaves: how its customers are answered, its apps, its add-ons. One sentence each. */
  stays: string[];
  /** It answers customers, and the computer it goes to sleeps: said before the press. */
  customers?: string;
  /** Its tool isn't signed in on the server yet. */
  signIn?: string;
  /** Which of your keys the server gets with it. */
  gives?: string;
  why?: string;
};
/** "Gmail", "Gmail and Linear", "Gmail, Linear, Notion and 4 more". */
export const few = (names: readonly string[]) => (names.length <= 4 ? joinNames(names) : joinNames([...names.slice(0, 3), `${names.length - 3} more`]));
/** What the key that opens the person's apps is called among those a server is given (MovePlan.gives). */
export const APPS_KEY = "Composio";
/**
  The keys a server gets as a bot that thinks with them moves or is made there, said before the press. They stay on for it after the bot, until
  they are switched off on its page. `keeps`: it keeps them in a file. Else they are in its memory alone, and the bot has to wait for this Mac
  once it has restarted.
*/
export function givesWords(server: string, all: readonly string[], keeps: boolean): string {
  const keys = all.filter((k) => k !== APPS_KEY);
  // The key that opens the person's apps is no key a bot thinks with, and goes from there by itself (engine/src/apps-composio/).
  const apps = keys.length < all.length ? `${server} gets your ${APPS_KEY} key with it, for its apps, for as long as a bot there uses them.` : "";
  if (!keys.length) return apps;
  const gets = keys.length === 1 ? `${server} gets your ${keys[0]} key with it. It stays there until you switch it off on ${server}’s page.` : `${server} gets your ${joinNames(keys)} keys with it. They stay there until you switch them off on ${server}’s page.`;
  return [keeps ? gets : `${gets} After a restart there it waits for this Mac, unless you turn on Keep keys there.`, apps].filter(Boolean).join(" ");
}
/** `kept`: coming back, it was connected to Telegram on this Mac before it left, and goes on with that connection (bot-move.ts adopt). */
export function moveLines(plan: MovePlan, botId: string, server: string, dir: "to" | "from", kept = false, /** The server keeps the keys it is given (ServerMayUse.keepKeys). */ keeps = true, /** A bot that answers customers on Telegram goes to a computer that sleeps when nothing runs, where nobody reads Telegram meanwhile; "free": its plan can't keep it on. */ customersWait?: "paid" | "free"): MoveLines {
  const there = dir === "to" ? server : "this Mac";
  const here = dir === "to" ? "this Mac" : server;
  const first = plan.bots.find((b) => b.id === botId) ?? plan.bots[0];
  const name = first?.name ?? "This bot";
  const others = plan.bots.filter((b) => b.id !== first?.id).map((b) => b.name);
  const groups = plan.groups.map((g) => g.name);
  // All that goes over (bot-move.ts out). Skills and files only where there are some and the other side can take them (`kit` says when it can't).
  const goes = joinNames(["chats", "memory", "plans", "routines", ...(plan.kit && !plan.kitStays ? ["skills", "files"] : [])]);
  const { telegram = [], apps = [], connections = [], used = [] } = plan.stays ?? {};
  // Every add-on is on for a bot unless it was switched off: only one it really used is something it goes without.
  const idle = connections.filter((c) => !used.includes(c));
  const stays = [
    kept && dir === "from"
      ? `Customers on Telegram are answered from this Mac again, through the connection it had here.`
      : telegram.length
        ? `The Telegram ${telegram.length === 1 ? "connection" : "connections"} of ${joinNames(telegram)} ${telegram.length === 1 ? "stays" : "stay"} on ${here}: customers get no answer until it is connected on ${there}.`
        : "",
    apps.length ? `${few(apps)} ${apps.length === 1 ? "stays" : "stay"} connected on ${here}. On ${there} ${name} uses the apps connected ${dir === "to" ? "there" : "here"}.` : "",
    used.length ? `The ${used.length === 1 ? "add-on" : "add-ons"} ${few(used)} ${used.length === 1 ? "stays" : "stay"} on ${here}${dir === "to" ? `: its work on ${there} goes without` : ""}.` : "",
    // And why, with what would mend it, as the engine says it.
    plan.staysWhy ? tr(plan.staysWhy) : "",
    idle.length ? `${few(idle)} ${idle.length === 1 ? "stays" : "stay"} on ${here}.` : "",
  ].filter(Boolean);
  // One the person only ticked for the bot is looked for there and needs nothing of them: it isn't news.
  const projects = plan.projects.filter((p) => !p.ticked).map((p) => ({ name: p.name, line: p.origin ?? "No remote", ...(p.problem ? { problem: tr(p.problem) } : {}) }));
  return {
    title: `Move ${name} to ${there}`,
    who: others.length ? `${name} goes, with ${joinNames(others)}: a group lives on one computer. Each brings its ${goes}.` : `${name} goes, with its ${goes}.`,
    ...(groups.length ? { groups: groups.length === 1 ? `The group chat ${groups[0]} goes with it.` : `The group chats ${joinNames(groups)} go with them.` } : {}),
    ...(projects.length ? { projectsHead: dir === "to" ? `${server} works from what's pushed to origin; changes not pushed stay here.` : "This Mac works from your own folder of each project, found by its remote." } : {}),
    projects,
    ...(plan.waits.length ? { waits: plan.waits.length === 1 ? `Its wait "${plan.waits[0].title}" ends: its command runs on ${here}.` : `${plan.waits.length} waits end: their commands run on ${here}.` } : {}),
    ...(plan.routines ? { routines: `${plural(plan.routines, "routine")} ${plan.routines === 1 ? "goes" : "go"} along, at your own clock.` } : {}),
    ...(plan.kitStays ? { kit: `Skills and files stay on ${here}: Liner Code on ${there} is too old to take them. Update it there first to bring them along.` } : {}),
    ...(plan.sessions ? { sessions: `${plural(plan.sessions, "work session")} ${plan.sessions === 1 ? "stays" : "stay"} on ${here}.` } : {}),
    stays,
    ...(customersWait && dir === "to" ? { customers: customersWait === "free" ? `${server} sleeps when nothing runs, and customers wait while it does.` : `${server} sleeps when nothing runs, and customers wait while it does. Keep it on day and night to answer them at once.` } : {}),
    ...(plan.gives?.length ? { gives: givesWords(server, plan.gives, keeps) } : {}),
    ...(plan.signIn?.length ? { signIn: plan.signIn.map((x) => `${x.tool} isn't signed in on ${server}. ${x.bot} moves, and starts once you sign in there.`).join(" ") } : {}),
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
