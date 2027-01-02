/*
  The words and rules of Always on (contracts/src/always-on.ts) in the app: the one switch in a bot's settings and profile, what the
  pop-up over it asks, the line while a bot moves and the messages written meanwhile, the one quiet card, and what Where bots live says
  of a computer. No React and no alias imports, so plain Node can test it (engine/test/always-on-ui.test.ts).
*/
import { ENDPOINT_TOOL, LINER_CLI_PROVIDER } from "../../../../contracts/src/index.ts";
import type { AlwaysOn, AlwaysOnPlan, Bot, BotServer, Computer, ComputerTool, InstaboxBox, InstaboxState, Item, MoveState, ServerFacts, ServerLink } from "../../../../contracts/src/index.ts";
import { botsSuit } from "../../../../contracts/src/instabox.ts";
import { isGo } from "../cloud-models.ts";
import { tr } from "../lang.ts";
import { andList } from "../list-words.ts";
import { boxOf, boxState, priceLine, rests, sleeps } from "../settings/instabox-words.ts";
import { APPS_KEY, few, moveGoes } from "./server-words.ts";

/** What Instabox asks a month for its plan that lets a computer stay on (its pricing page, 2026-12-28). It takes the first of what the computers there use. */
export const PLAN_MONTH = "$20";

type Lives = Bot["lives"];
/** The computer bots live on, once it really keeps them: nothing is missing. While something is, new bots are made here as ever. */
export const homeOf = (a: AlwaysOn | undefined) => (a?.home && !a.lacks ? a.home : undefined);
/** Whether that server is the one bots live on, also while something is still missing: its name isn't said beside each bot's, a cloud is. */
export const isHome = (a: AlwaysOn | undefined, serverId: string | undefined) => Boolean(serverId && a?.home?.serverId === serverId);

/** Where the first bot is to live as the page that wakes it opens: the computer your bots go to by themselves, else the one picked for new bots (`usual`), else here (""). */
export const wakesOn = (a: AlwaysOn | undefined, servers: readonly Pick<BotServer, "id">[], usual: string | undefined): string => servers.find((s) => s.id === (homeOf(a)?.serverId ?? usual))?.id ?? "";

/**
  The server whose page is kept loaded while the Bots list is up (server-frames.ts), so a bot there opens like any other: the one bots live on,
  while it answers and a bot is there, or on its way. Never one that sleeps when nothing runs: a page that is open would wake it, or hold it awake.
*/
export function pageToKeep(s: { alwaysOn?: AlwaysOn; serverLinks: Record<string, Pick<ServerLink, "state" | "resting">>; bots: readonly Pick<Bot, "lives" | "retired">[]; serverBots: Record<string, readonly unknown[]> }, listUp: boolean): string | undefined {
  const home = s.alwaysOn?.home;
  const link = home && s.serverLinks[home.serverId];
  if (!listUp || !home?.staysOn || link?.state !== "connected" || link.resting) return undefined;
  return s.bots.some((b) => !b.retired && b.lives?.on === home.serverId) || s.serverBots[home.serverId]?.length || s.alwaysOn?.bots.some((b) => b.is === "moving") ? home.serverId : undefined;
}

/* ---------- The switch ---------- */

/** The switch as it stands: whether it is on, the one line under it, and the sign-in that helps where that is what it waits for. */
export type SwitchNow = { on: boolean; line: string; /** Nothing to read but where it is: the line stays one, and a long name is cut with the whole of it in the tip. */ short?: true; /** Its tool isn't signed in there: the one way out there is. */ sign?: { id: "claude" | "codex"; label: string }; /** It is on its way, one way or the other. */ moving?: true; /** Switched off, and it is there still: the switch takes the change of mind. */ undo?: true };
/**
  How Always on stands for a bot. `at`: the server whose page this is, where the bot has no `lives` of its own; `naps`: the computer it lives
  on pauses when nothing runs, which the line then says, as it does that the computer can't be reached (`away`); `here`: this computer, in the system's own word.
*/
export function switchNow(bot: { id: string; lives?: Lives }, a: AlwaysOn | undefined, o: { at?: string; naps?: boolean; away?: boolean; here: string }): SwitchNow {
  const e = a?.bots.find((b) => b.id === bot.id);
  const to = (name: string): SwitchNow => ({ on: true, line: `Moving to ${name}…`, moving: true });
  const home: SwitchNow = { on: false, line: `Moving to ${o.here}…`, moving: true };
  const off: SwitchNow = { on: false, line: `It stops when ${o.here} is off.` };
  const works = (name: string): SwitchNow => (o.away ? { on: true, line: `Lives on ${name}, which can’t be reached now.` } : o.naps ? { on: true, line: `Works on ${name}, which sleeps when nothing runs.` } : { on: true, line: `Works on ${name}`, short: true });
  // Switched off, and it waits there for a quiet moment to come back: the engine says after what.
  const back: SwitchNow | undefined = e?.is === "moving" && e.why ? { ...home, line: tr(e.why), ...(e.wait ? { undo: true as const } : {}) } : undefined;
  const l = bot.lives;
  if (o.at) {
    // In the server's own page: "mac" is where it goes to or comes from.
    if (!l) return e?.is === "here" ? home : (back ?? works(o.at));
    return l.state === "leaving" ? home : l.state === "arriving" ? to(o.at) : { on: false, line: `It lives on ${l.name} now.` };
  }
  if (l) return l.state === "leaving" ? to(l.name) : l.state === "arriving" ? home : (back ?? works(l.name));
  if (e?.is === "moving") return to(a?.home?.name ?? "your server");
  // One the person asked for goes also while the others don't by themselves (`lacks: "off"`): the engine's word on each bot is what counts.
  if (e?.is !== "waits") return off;
  const why = e.why && tr(e.why);
  const name = a?.home?.name ?? "your server";
  switch (e.wait) {
    case "signin":
      return { on: true, line: why ?? `It waits for a sign-in on ${name}.`, ...(e.tool ? { sign: e.tool } : {}) };
    case "away":
      return { on: true, line: why ?? `${name} can’t be reached now. It goes there once it answers.` };
    case "quiet":
      return { on: true, line: why ?? `It goes to ${name} in a quiet moment.` };
    default:
      return { on: true, line: why ?? `It can’t go to ${name} yet.` };
  }
}

/**
  The computers a bot of this Mac's can be moved to by hand, behind the row's ···: all but the one the switch takes it to by itself. That one is
  there too while the switch alone doesn't get it there: it waits for something that a press may do without, or the plan there can't stay on.
*/
export function byHand<S extends { id: string }>(servers: readonly S[], a: AlwaysOn | undefined, botId: string): S[] {
  const e = a?.bots.find((b) => b.id === botId);
  const goes = Boolean(a?.home) && a?.lacks !== "plan" && !(e?.is === "waits" && e.wait !== "quiet" && e.wait !== "away");
  return servers.filter((s) => !(goes && s.id === a?.home?.serverId));
}

/* ---------- The pop-up over the switch ---------- */

type Named = AlwaysOnPlan["go"][number];
/** What the pop-up asks: for a computer first, for a plan that can stay on, for one sign-in, or whether the bot goes. */
export type KeepAsk =
  | { kind: "none" }
  | { kind: "plan"; home: { serverId: string; name: string } }
  | { kind: "signin"; home: { serverId: string; name: string }; tool: { id: "claude" | "codex"; label: string } }
  | {
      kind: "go";
      home: { serverId: string; name: string };
      /** All of them, when there are others to take along. */
      all?: Named[];
      /** What the bot itself waits for, in one sentence; `lose`: it can be moved by hand all the same, and goes without what stays. */
      waits?: string;
      lose?: true;
      /** Who of the others stays for now, and why. */
      others?: string;
    };
/** Several plans of one bot each as one for them all: where some are left out of it, the engine's own for all of them says too much. */
export function joinPlans(plans: readonly AlwaysOnPlan[]): AlwaysOnPlan {
  const once = <T>(xs: T[], id: (x: T) => unknown) => xs.filter((x, i) => xs.findIndex((y) => id(y) === id(x)) === i);
  const leaves = once(plans.flatMap((p) => p.leaves ?? []), (x) => x);
  const { home, lacks } = plans[0] ?? {};
  return { ...(home ? { home } : {}), ...(lacks ? { lacks } : {}), go: once(plans.flatMap((p) => p.go), (x) => x.id), stay: once(plans.flatMap((p) => p.stay), (x) => x.id), gives: once(plans.flatMap((p) => p.gives), (x) => x), ...(leaves.length ? { leaves } : {}) };
}
/** Who "all my bots" are for a press on one's switch: those of this Mac's, without the others that the person switched off, whom only their own switch takes along. */
export const allBut = (bots: readonly Pick<Bot, "id" | "retired" | "lives" | "staysHere">[], botId: string): string[] => bots.filter((b) => !b.retired && !b.lives && (!b.staysHere || b.id === botId)).map((b) => b.id);
/** The pop-up's ask, from the plan for this bot alone and the one for all of them. */
export function keepAsk(botId: string, one: AlwaysOnPlan, all: AlwaysOnPlan): KeepAsk {
  const home = one.home ?? all.home;
  if (!home || one.lacks === "none") return { kind: "none" };
  if (one.lacks === "plan") return { kind: "plan", home };
  const me = one.stay.find((b) => b.id === botId);
  if (me?.wait === "signin" && me.tool) return { kind: "signin", home, tool: me.tool };
  const every = [...all.go, ...all.stay].filter((b, i, xs) => xs.findIndex((x) => x.id === b.id) === i);
  const held = all.stay.filter((b) => b.id !== botId && b.wait !== "quiet");
  return {
    kind: "go",
    home,
    ...(every.some((b) => b.id !== botId) ? { all: every.map(({ id, name, face }) => ({ id, name, face })) } : {}),
    ...(me && me.wait !== "quiet" ? { waits: tr(me.why), ...(me.wait === "lose" ? { lose: true as const } : {}) } : {}),
    ...(held.length ? { others: held.length === 1 ? `${held[0].name} stays here for now. ${tr(held[0].why)}` : `${andList(held.map((b) => b.name))} stay here for now. Their settings say why.` } : {}),
  };
}
/** The keys that go there for the first time with who is picked, in one line. Whether they are kept there is the tick under it (keepTick). */
export function keysWords(server: string, all: readonly string[], o: { many: boolean }): string {
  const keys = all.filter((k) => k !== APPS_KEY);
  // The key that opens the person's apps goes from there by itself, with the last bot that uses them.
  const apps = keys.length < all.length ? `${server} gets your ${APPS_KEY} key too, for as long as a bot there uses your apps.` : "";
  if (!keys.length) return apps;
  const list = andList(keys);
  const gets = o.many ? (keys.length === 1 ? `${server} gets your ${list} key with them, until you switch it off there.` : `${server} gets your ${list} keys with them, until you switch them off there.`) : keys.length === 1 ? `${server} gets your ${list} key with it, until you switch it off there.` : `${server} gets your ${list} keys with it, until you switch them off there.`;
  return [gets, apps].filter(Boolean).join(" ");
}
/**
  The tick that keeps those keys on that computer, so its bots can think after it started again with this Mac off. On, where they lie is said;
  off, what a restart there does. `named`: how many keys the line over it names; `one`: the bot's name, where it goes alone; `codex`: Codex is
  installed there, which can read that file on Linux.
*/
export function keepTick(server: string, on: boolean, o: { named: number; one?: string; codex: boolean; here: string }): { label: string; note: string } {
  const { named, one, here } = o;
  // Whole sentences, as "it" and "them" can't be translated by themselves.
  const label = one
    ? named === 1 ? `Keep it on ${server}, so ${one} goes on after ${server} restarts` : named ? `Keep them on ${server}, so ${one} goes on after ${server} restarts` : `Keep its key on ${server}, so ${one} goes on after ${server} restarts`
    : named === 1 ? `Keep it on ${server}, so your bots go on after ${server} restarts` : named ? `Keep them on ${server}, so your bots go on after it restarts` : `Keep their keys on ${server}, so your bots go on after it restarts`;
  if (on) return { label, note: o.codex ? "In a file there that only your account reads. Codex there can read it too." : "In a file there that only your account reads." };
  return { label, note: one ? `After a restart there it waits for ${here}.` : `After a restart there they wait for ${here}.` };
}
/** Whether any of these thinks with a key of the person's, and not with a tool's own sign-in. */
export const onKeys = (bots: readonly { agent?: string }[]) => bots.some((b) => ((n) => Boolean(n && "model" in n))(b.agent ? needOf(b.agent) : undefined));
/** Whether that computer keeps the keys a bot brings by itself, so the words may say so: it does already, or nobody said otherwise (BotServer.keepChosen). The same rule as the engine's (servers.ts mayKeep). */
export function keepsThere(server: Pick<BotServer, "mayUse" | "keepChosen"> | undefined, computer: Pick<Computer, "keepKeys"> | undefined): boolean {
  if (!server) return true;
  if (computer) return computer.keepKeys || server.keepChosen === false;
  return !server.mayUse || server.mayUse.keepKeys || server.keepChosen === false;
}
/** The add-ons of this Mac's that are on for those that go and that none of them used lately: a small line, and no reason to stay. */
export const leavesWords = (names: readonly string[], here: string): string => (names.length === 1 ? `${names[0]} stays on ${here}.` : `${few(names)} stay on ${here}.`);

/* ---------- While it moves ---------- */

/** The move of a bot that goes now, shown as one quiet line: not one that waits for the person, which has its card (MoveCard.tsx). */
export const movesNow = (moves: readonly MoveState[], botId: string): MoveState | undefined => moves.find((m) => m.botIds.includes(botId) && moveGoes(m) && m.step !== "stuck");
/** Whether a move that ended other than well is told on a card: not where the bot goes again by itself, whose switch says what it waits for. */
export const toldMove = (m: Pick<MoveState, "step" | "dir" | "byItself">, a: AlwaysOn | undefined, botId: string) => !(m.step === "failed" && (m.byItself || (m.dir === "to" && a?.bots.some((b) => b.id === botId && (b.is === "waits" || b.is === "moving")))));
/** How long after a move ended well its bot's page there may take to come up: till then the chat stands here as it was, with its box. */
export const COMES_UP_MS = 60_000;
/** The move that takes a bot to a server, from its start until its page there can be expected to be up. */
export const comesUp = (moves: readonly MoveState[], botId: string, now: number): MoveState | undefined => moves.find((m) => m.dir === "to" && m.botIds.includes(botId) && (m.step === "done" ? now - m.updatedAt < COMES_UP_MS : moveGoes(m) && m.step !== "stuck"));
/** The line over the message box. `waits`: what is fetched there first (server-words.ts moveWaits), which can take minutes. */
export const movingLine = (to: string, waits?: string) => (waits ? `Getting ${to} ready for ${waits}. It can take minutes, and you can keep writing.` : `Moving to ${to}. You can keep writing.`);

/** The last line of its chat there, which this Mac's copy from before it went can't have: as the engine there puts it in while the bot wakes (engine/src/bot-move.ts live). It has no words of its own: what stands there until the page is up says that more may be coming (Opening.tsx Newest), and nothing in a chat's data is ever a translated word. */
export const withArrival = (items: Item[], bot: Pick<Bot, "name" | "lives">): Item[] =>
  bot.lives?.state === "gone" ? [...items, { kind: "botline", what: "note", id: `it_lives_${bot.lives.moveId}`, turn: items.at(-1)?.turn ?? 0, at: bot.lives.at }] : items;
/** The bot as its page there shows it: at home, with all that its profile offers one that is, and no offer that is only this Mac's old record. */
export const asThere = (bot: Bot): Bot => ({ ...bot, lives: undefined, telegramAsk: undefined });

/** How far apart the clocks of two computers may stand where one's message is looked for in the other's chat. */
const CLOCKS_MS = 60_000;
type Held = AlwaysOn["held"][number];
/**
  What you wrote to it while it moved and isn't in its chat yet. A message that is there has arrived, also one whose answer was lost: it isn't
  shown a second time, nor offered to be sent again.
*/
export const heldOf = (a: AlwaysOn | undefined, botId: string, items: readonly Item[]): Held[] =>
  (a?.held ?? []).filter((h) => h.botId === botId && !items.some((it) => it.kind === "user" && !it.from && h.text.trim() !== "" && it.text.startsWith(h.text.trim()) && it.at >= h.at - CLOCKS_MS));
/**
  Those of them that went already while its page there is still on its way, so the chat that stands in for it can't have them: shown until the page
  is seen, since this Mac's copy never will. `sent`: what was written in this window, by the id it was held under.
*/
export const wentOn = <M extends Pick<Held, "id" | "botId">>(sent: readonly M[], a: AlwaysOn | undefined, botId: string): M[] => sent.filter((m) => m.botId === botId && !a?.held.some((h) => h.id === m.id));
/** `to`: where the bot is on its way to; `settles`: its move stopped, and waits for the person; `answers`: the computer it lives on, which doesn't answer now. */
export const heldWords = (h: Pick<Held, "failed">, o: { to?: string; settles?: boolean; answers?: string }) => (h.failed ? `Not sent. ${tr(h.failed)}` : o.settles ? "Sent once this is settled" : o.to ? `Sent once it is on ${o.to}` : o.answers ? `Sent once ${o.answers} answers` : "On its way");
/** Over the box while a reply can't go along with what is written: it goes by itself, and the message it answers isn't said there. */
export const aloneWords = (name: string, moving: boolean) => (moving ? `A reply can’t go along while ${name} moves. This goes as a message of its own.` : "A reply can’t go along yet. This goes as a message of its own.");

/* ---------- The one quiet card ---------- */

export type AlwaysCard = { kind: "went"; key: string; name: string; serverId: string; bots: NonNullable<AlwaysOn["went"]>["bots"] } | { kind: "told"; key: string; name: string; serverId: string; bots: Pick<Bot, "id" | "name" | "face" | "telegram">[] };
/**
  The card there is to show, one at most: what went by itself comes first, then a computer that suits and that the person hasn't been told about.
  `away`: those put away, by their keys, which never come back. A told card needs a bot to speak of, and the other one that still lives there:
  one brought back by its own switch is no news any more, and with its computer out of the list (`servers`) none of them is.
*/
export function cardOf(a: AlwaysOn | undefined, bots: readonly Pick<Bot, "id" | "name" | "face" | "lives" | "retired" | "staysHere" | "telegram">[], away: readonly string[], servers: readonly Pick<BotServer, "id">[]): AlwaysCard | undefined {
  const went = a?.went;
  const there = went && servers.some((s) => s.id === went.serverId) ? went.bots.filter((x) => bots.some((b) => b.id === x.id && !b.retired && b.lives?.state === "gone" && b.lives.on === went.serverId)) : [];
  if (went && there.length) {
    const key = `went:${went.serverId}:${went.at}`;
    if (!away.includes(key)) return { kind: "went", key, name: went.name, serverId: went.serverId, bots: there };
  }
  if (a?.lacks !== "told" || !a.home) return undefined;
  const key = `told:${a.home.serverId}`;
  const here = bots.filter((b) => !b.retired && !b.lives && !b.staysHere);
  return here.length && !away.includes(key) ? { kind: "told", key, name: a.home.name, serverId: a.home.serverId, bots: here } : undefined;
}
/** `naps`: that computer sleeps when nothing runs, so nobody is told that a bot there is always on. `kept`: the keys they bring are kept there (keepsThere). */
export function cardWords(c: Pick<AlwaysCard, "kind" | "name"> & { bots: readonly { name: string; telegram?: unknown }[] }, o: { here: string; naps?: boolean; kept: boolean }): { title: string; line: string } {
  const { here } = o;
  const one = c.bots.length === 1 ? c.bots[0].name : undefined;
  if (c.kind === "went" && o.naps) return { title: one ? `${one} lives on ${c.name} now.` : `Your bots live on ${c.name} now.`, line: one ? `It goes on with ${here} off. ${c.name} sleeps when nothing runs and wakes as you write, but for its routines ${here} has to be awake.` : `They go on with ${here} off. ${c.name} sleeps when nothing runs and wakes as you write, but for their routines ${here} has to be awake.` };
  if (c.kind === "went") return one ? { title: `${one} is always on now, on ${c.name}.`, line: `It works with ${here} off. Its chat is where it was.` } : { title: `Your bots are always on now, on ${c.name}.`, line: `They work with ${here} off. Their chats are where they were.` };
  return { title: one ? `Keep ${one} on with ${here} off?` : `Keep your bots on with ${here} off?`, line: one ? `It can live on ${c.name}, with ${goesAlong(Boolean(c.bots[0].telegram), o.kept, true)}.` : `They can live on ${c.name}, with ${goesAlong(c.bots.some((b) => b.telegram), o.kept)}.` };
}

/* ---------- Where bots live ---------- */

/** How a computer stands, as its card says it under its name. */
export function standsLine(o: { link?: ServerLink["state"]; error?: string; box?: InstaboxBox; facts?: Pick<ServerFacts, "restarting">; free: boolean }): { text: string; tone?: "warn" } {
  const { box } = o;
  if (box) {
    if (box.stands === "gone") return { text: "It was deleted there. Forget it here." };
    if (box.stands === "elsewhere" || box.stands === "error" || rests(box)) return { text: tr(box.why) ?? boxState(box).word, tone: "warn" };
    if (box.stands === "making" || box.stands === "waking") return { text: boxState(box).word };
    if (o.free) return { text: "On Instabox’s free plan, which can’t stay on" };
    if (sleeps(box)) return { text: "Asleep. It wakes as you write" };
  } else if (o.link === "offline" || (o.link === "connecting" && o.error)) return { text: tr(o.error) ?? "It can’t be reached now", tone: "warn" };
  if (o.facts?.restarting) return { text: "Switching to the new Liner Code once no bot works" };
  return { text: box && !box.staysOn ? "On while something runs" : "On day and night" };
}
/** A computer at Instabox on a paid plan that still pauses: what it costs to keep it on, said before the press that does it. Nothing on the free plan, which can't. */
export function napsRow(box: InstaboxBox | undefined, s: InstaboxState | undefined): { title: string; note: string } | undefined {
  if (!box || box.staysOn || !s?.account || !botsSuit(s.account) || !s.account.staysOn || ["gone", "elsewhere", "making", "error"].includes(box.stands)) return undefined;
  return { title: `${box.name} sleeps when nothing runs`, note: `Kept on: ${priceLine(s.account.tier, box.spec, true).replace(/^A/, "a")}` };
}

/** The tool or the key a bot thinks with, as a computer names it: Claude Code, Codex, or one of the person's endpoints and Go (ServerFacts.models). */
export function needOf(agent: string): { tool: "claude" | "codex" } | { model: string } | undefined {
  const ref = agent.replace(/^@/, "");
  const by = ref.split(":")[0];
  if (by === "claude" || by === "codex") return { tool: by };
  if (isGo(ref)) return { model: "go" };
  if (by === LINER_CLI_PROVIDER) return { model: by };
  return by.startsWith(`${ENDPOINT_TOOL.chat}.`) ? { model: by.slice(ENDPOINT_TOOL.chat.length + 1) } : undefined;
}
/**
  The second line of Sign-ins and keys: only whether something is missing that a bot there needs. A tool that is out and that no bot there thinks with
  isn't said, and has no colour. `bots`: those that live there, and those that wait for a sign-in to go there.
*/
export function needsLine(name: string, bots: readonly { name: string; agent?: string }[], facts: Pick<ServerFacts, "tools" | "models"> | undefined, waiting: readonly { name: string; tool: string }[] = []): { text: string; tone?: "warn" } {
  for (const w of waiting) return { text: `${w.name} waits for a sign-in to ${w.tool}`, tone: "warn" };
  if (!facts) return { text: `${name} hasn’t said what it has yet` };
  for (const b of bots) {
    const n = b.agent ? needOf(b.agent) : undefined;
    if (!n) continue;
    if ("tool" in n) {
      const t = facts.tools.find((x) => x.id === n.tool);
      if (t && !t.key && (!t.installed || t.signedIn === false)) return { text: t.installed ? `${b.name} needs a sign-in to ${t.label}` : `${b.name} needs ${t.label}, which isn’t installed there`, tone: "warn" };
    } else {
      const t = facts.models?.find((x: ComputerTool) => (n.model === "go" ? x.kind === "go" : x.id === n.model));
      if (t?.why === "refused" || t?.why === "no-key") return { text: `${b.name} needs the ${t.label} key`, tone: "warn" };
    }
  }
  return { text: bots.length ? "All your bots need is there" : "For the bots that come to live there" };
}
/** The tools that the bots of a server think with: one of these that isn't signed in there is a thing to mend, any other is only so. */
export const toolsNeeded = (bots: readonly { agent?: string }[]): Set<string> => new Set(bots.flatMap((b) => ((n) => (n && "tool" in n ? [n.tool] : []))(b.agent ? needOf(b.agent) : undefined)));
/** Under This Mac, by who lives here and where new ones go. */
export function hereLine(n: number, a: AlwaysOn | undefined, here: string): string {
  const home = homeOf(a);
  if (n) return `They stop when ${here} is off.`;
  return home ? `No bots live here. New ones go to ${home.name}.` : "No bots live here.";
}
/**
  Under Bots live on in Settings, with This Mac picked: what is so of those that are elsewhere still, by name, for they go on there until they are brought
  back. `there`: each with the computer it lives on.
*/
export function stillThere(there: readonly { name: string; on: string }[]): { title: string; note: string; act: string } | undefined {
  if (!there.length) return undefined;
  const on = andList([...new Set(there.map((b) => b.on))]);
  if (there.length === 1) return { title: `${there[0].name} still lives on ${on}`, note: "It goes on there until you bring it back.", act: "Bring it back" };
  return { title: there.length > 3 ? `${there.length} bots still live on ${on}` : `${andList(there.map((b) => b.name))} still live on ${on}`, note: "They go on there until you bring them back.", act: "Bring them back" };
}
/** The servers that aren't bots' home and could be, with one press: only when there is more than one to pick from. */
export const couldBeHome = (a: AlwaysOn | undefined, server: Pick<BotServer, "id">, servers: readonly unknown[], s: InstaboxState | undefined) => servers.length > 1 && !isHome(a, server.id) && !(boxOf(s, server.id) && !botsSuit(s?.account));

/* ---------- As a computer is added ---------- */

/** Whether the pop-ups that add a computer say that bots go to live there: to someone with bots, and only while none is their home already. */
export const saysGo = (a: AlwaysOn | undefined, bots: number) => bots > 0 && !homeOf(a);
/** All that leaves this Mac with them: their chats and keys, the customers of any that answers on Telegram, and that the keys are kept there (`kept`). It is what the person says yes to, so nothing of it goes unsaid. */
export function goesAlong(customers: boolean, kept: boolean, one = false): string {
  if (one) return customers ? (kept ? "its chats, its customers on Telegram and the keys it uses, which are kept there" : "its chats, its customers on Telegram and the keys it uses") : kept ? "its chats and the keys it uses, which are kept there" : "its chats and the keys it uses";
  return customers ? (kept ? "their chats, their customers on Telegram and the keys they use, which are kept there" : "their chats, their customers on Telegram and the keys they use") : kept ? "their chats and the keys they use, which are kept there" : "their chats and the keys they use";
}
/** `on`: what that computer does when nothing runs, or that its plan can't keep it on. `customers`: a bot of theirs answers on Telegram. */
export const goThere = (on: "always" | "sleeps" | "free", customers: boolean) => ({ label: "My bots go to live there", note: on === "free" ? `By themselves once the plan can keep it on, with ${goesAlong(customers, true)}.` : on === "sleeps" ? `By themselves, with ${goesAlong(customers, true)}. One that stays on suits them best.` : `By themselves, with ${goesAlong(customers, true)}. They work there day and night.` });
