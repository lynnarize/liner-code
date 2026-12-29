/*
  The rules of the rail at the window's left edge and the lists beside it, apart from React and the page so the engine's tests
  can run them (engine/test/rail.test.ts): which place a page belongs to, what finished there while you were elsewhere, what Inbox's
  icon says, and the order "next that needs you" goes round in.
*/
import type { Bot, BotGroup, BotPlan, BotTask, Thread } from "../../../contracts/src/index.ts";
import { GROUPS_ON, stillGoes } from "../../../contracts/src/index.ts";
import type { ThereRow } from "./bots/server-page.ts";
import { botAsks, botWaits, type Stops } from "./bots/words.ts";
import { markStateOf, reviewHeld, statusKind } from "./session-state.ts";

/** The rail's places, top to bottom: your sessions, your bots, your designs, and security's checks. Each has its own list. */
export type RailPlace = "code" | "bots" | "design" | "security";
export const RAIL_PLACES: readonly RailPlace[] = ["code", "bots", "design", "security"];
/** By itself: under a key called code it would be taken for code, and stay English in another language (ui/lang/pieces.ts). */
const HOME = "Home";
/** What each is called: on its icon, for a screen reader, and over its list. */
export const PLACE_NAME: Record<RailPlace, string> = { code: HOME, bots: "Bots", design: "Design", security: "Security" };
/** The card on top of each list, which makes that place's own new thing. */
export const NEW_NAME: Record<RailPlace, string> = { code: "New session", bots: "New bot", design: "New design", security: "New check" };
export const isRailPlace = (v: unknown): v is RailPlace => (RAIL_PLACES as readonly unknown[]).includes(v);

/** The icons the rail has: every place, and no Bots while they are switched off (Settings › Bots). */
export const railPlaces = (bots: boolean): readonly RailPlace[] => (bots ? RAIL_PLACES : RAIL_PLACES.filter((p) => p !== "bots"));

/**
  The place a page belongs to, by the face that draws it and the kind of page: what the list goes to when you open that page.
  Undefined for a page of no place (the Library, Inbox, Usage, Add-ons, an app): the list stays as it is. So it does for a bot's
  page while bots are switched off (`bots`, Settings › Bots), when their list has no icon to go with it.
*/
export function placeOfPage(face: "code" | "design" | "security", kind: string, bots = true): RailPlace | undefined {
  // Design and Security draw Home and a session themselves; any other page over them is the app's own.
  if (kind === "home" || kind === "session") return face;
  if (kind === "bot" || kind === "firstbot" || kind === "group") return bots ? "bots" : undefined;
  return kind === "compare" ? "code" : undefined;
}

/* ---------- What finished while you were elsewhere ---------- */

/**
  What finished and you haven't opened, by place, for the blue dot on Home's icon (the owner's ask, 2026-12-23) and the name of both for a screen reader: sessions with an
  answer you haven't read, and bots that answered or brought their work back, for which no dot shows (the owner, 2026-12-29). What asks you something is Inbox's amber dot, never
  this one; what you are looking at is read as it comes (Thread.unread), so it is no news. Home counts the
  rows that wear a blue dot in its list, a session a bot works in among them, so the icon and the list never disagree. A bot you hid is
  no news either: you put it out of sight, and Inbox has its row. `there`: the bots on your servers that ask you or wrote to you (bots/server-page.ts thereWaits).
*/
export function placeNews(o: { threads: readonly Thread[]; chats: readonly Thread[]; bots: readonly Bot[]; there?: readonly Pick<ThereRow, "id" | "on" | "asks">[]; asking?: ReadonlySet<string>; now?: number }): { code: number; bots: number } {
  const now = o.now ?? Date.now();
  const code = o.threads.filter((t) => !t.archived && !t.done && !(t.snoozedUntil && t.snoozedUntil > now) && markStateOf(t) === "fresh").length;
  const own = o.bots.filter((b) => {
    if (b.retired || b.lives || b.hidden || o.asking?.has(b.threadId)) return false;
    const chat = o.chats.find((c) => c.id === b.threadId);
    return Boolean(chat?.unread) && chat!.status !== "running" && !botAsks(chat);
  }).length;
  // One of those that doesn't ask is there because it wrote.
  const far = (o.there ?? []).filter((b) => !b.asks && !o.bots.some((x) => x.hidden && !x.retired && x.id === b.id && x.lives?.on === b.on)).length;
  return { code, bots: own + far };
}

/** A place's name for a screen reader, with what finished there. */
export const placeSays = (place: RailPlace, news: number) => {
  const name = place === "code" ? "Home, your sessions" : PLACE_NAME[place];
  return news > 0 ? `${name}, ${news} finished` : name;
};

/** Where Help in your menu goes, in your browser: the questions and answers beside this copy's releases, or the site for a copy that knows of none. */
export const helpPage = (repo: string | undefined) => (repo ? `https://github.com/${repo}/discussions` : "https://linercode.dev");

/* ---------- What needs you ---------- */

/**
  The chats of the bots and groups that wait for an answer of yours, one each, by the test their rows go by (words.ts botWaits). A
  deleted bot, one that lives on another computer (it asks there), an ended group and a seat in a group ask nothing.
*/
export const askingChats = (chats: readonly Thread[], bots: readonly Bot[], groups: readonly BotGroup[], tasks: readonly BotTask[], plans: readonly BotPlan[], stops: Stops) =>
  chats.filter((c) => bots.some((b) => b.threadId === c.id && !b.retired && !b.lives && botWaits(b, c, tasks, plans, stops)) || (botAsks(c) && groups.some((g) => g.threadId === c.id && !g.ended)));

/**
  What the menu bar item lists while the window is out of sight, and what ⌘Q asks about. `asking`: the chats that ask you (askingChats);
  `there`: the bots on your servers, one of which that asks is listed without its request, since this Mac's engine doesn't have it.
*/
export function trayOf(s: { threads: readonly Thread[]; sides: readonly Thread[]; chats: readonly Thread[]; asking: readonly Thread[]; there: readonly ThereRow[] }, groupsOn = GROUPS_ON) {
  const live = s.threads.filter((t) => !t.archived && !t.routine);
  // A saved group's chat that asked something as groups went off waits for nobody: it holds up no quit.
  const talks = groupsOn ? s.chats : s.chats.filter((t) => !t.room && !t.seat);
  const going = (t: Thread) => t.status === "running" || stillGoes(t);
  // Another computer's sessions (mirrors) aren't counted for a quit: quitting here ends nothing of theirs.
  const ours = [...s.threads, ...s.sides, ...talks].filter((t) => !t.archived && !t.remote);
  return {
    // A bot that answers in its chat works as a session does: its chat has the bot's name.
    working: [...live, ...talks.filter((t) => !t.archived && !t.remote)].filter(going).map((t) => ({ id: t.id, title: t.title })),
    needs: [
      ...[...live.filter((t) => statusKind(t) === "needs"), ...s.asking].map((t) => ({ id: t.id, title: t.title, waiting: (t.status === "waiting" && !reviewHeld(t)) || s.asking.includes(t) })),
      ...s.there.flatMap((b) => (b.asks && b.threadId ? [{ id: b.threadId, title: b.name, waiting: false }] : [])),
    ],
    // Every turn going, routines' and side chats' too: ⌘Q asks first while there are any.
    // Agents in the background count: quitting ends them.
    running: ours.filter(going).length,
    // Every session waiting on you, the same ones: ⌘Q asks first for those whose request still holds a turn open (the shell looks).
    asking: ours.filter((t) => t.status === "waiting" && !reviewHeld(t) && !stillGoes(t)).map((t) => t.id),
  };
}

/** Inbox's name for a screen reader and its tip: how many need you, else that a review or an issue there does. */
export const inboxWords = (needs: number, news: boolean) => (needs > 0 ? `Inbox, ${needs} ${needs === 1 ? "needs" : "need"} you` : news ? "Inbox, something there needs you" : "Inbox");

/* ---------- Your circle, with the foot of the rail in it ---------- */

/** What is in your circle while the lists are hidden: how many need you, whether Inbox has other news, how many things in the Library are new, how updates stand (update-notices.ts updateFace), and the version whose notes you haven't read. */
export type InCircle = { needs: number; news: boolean; fresh: number; update?: { kind: string; word: string; count?: string; bad?: string } | null; notes?: string };

/** The one dot on it: amber for what needs you or an update that didn't go in, else blue for something new, else none. The first counts for more, so it is never both. */
export const circleDot = (c: InCircle): "warn" | "new" | undefined => (c.needs > 0 || c.news || c.update?.bad ? "warn" : c.fresh > 0 || c.update || c.notes ? "new" : undefined);

/** Its name for a screen reader: whose it is, what is in it, and then what its dot is for, all of it. */
export function circleSays(who: string, c: InCircle): string {
  const said = [
    c.needs > 0 ? `${c.needs} ${c.needs === 1 ? "needs" : "need"} you` : c.news ? "Something in Inbox needs you" : "",
    c.update?.bad ? `${c.update.bad} didn't go in` : "",
    !c.update || c.update.kind === "failed" ? "" : c.update.kind === "ready" ? "An update is ready" : c.update.count ? `${c.update.word} ${c.update.count}` : c.update.word,
    c.notes ? `New in ${c.notes}` : "",
    c.fresh > 0 ? `${c.fresh} new in the Library` : "",
  ].filter(Boolean);
  return [`${who}: Library, Inbox, usage, settings and more`, ...said].join(". ");
}

/**
  The next one that needs you after the one on screen, going down `order` and round to its top. The order is the open list's rows
  first, then every other session and asking bot, newest first, so it goes through them all whichever list is open or hidden.
*/
export function nextNeeding(order: readonly string[], needs: readonly string[], here?: string): string | undefined {
  const all = [...new Set([...order, ...needs])];
  const at = here ? all.indexOf(here) : -1;
  const round = [...all.slice(at + 1), ...all.slice(0, at + 1)];
  return round.find((id) => id !== here && needs.includes(id));
}
