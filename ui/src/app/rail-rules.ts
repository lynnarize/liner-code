/*
  The rules of the rail at the window's left edge and the lists beside it, apart from React and the page so the engine's tests
  can run them (engine/test/rail.test.ts): which place a page belongs to, what finished there while you were elsewhere, what Inbox's
  icon says, and the order "next that needs you" goes round in.
*/
import type { Bot, BotGroup, BotPlan, BotTask, Thread } from "../../../contracts/src/index.ts";
import { botAsks, botWaits, type Stops } from "./bots/words.ts";
import { markStateOf } from "./session-state.ts";

/** The rail's places, top to bottom: your sessions, your bots, your designs, and security's checks. Each has its own list. */
export type RailPlace = "code" | "bots" | "design" | "security";
export const RAIL_PLACES: readonly RailPlace[] = ["code", "bots", "design", "security"];
/** What each is called: on its icon, for a screen reader, and over its list. */
export const PLACE_NAME: Record<RailPlace, string> = { code: "Home", bots: "Bots", design: "Design", security: "Security" };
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
  What finished and you haven't opened, by place, for the blue dot on Home's and Bots' icons (the owner's ask, 2026-12-23): sessions with an
  answer you haven't read, and bots that answered or brought their work back. What asks you something is Inbox's amber dot, never
  this one; what you are looking at is read as it comes (Thread.unread), so it is no news. Home counts the
  rows that wear a blue dot in its list, a session a bot works in among them, so the icon and the list never disagree. `there`: the bots that live on a server of yours, as it last said.
*/
export function placeNews(o: { threads: readonly Thread[]; chats: readonly Thread[]; bots: readonly Bot[]; there?: readonly { unread?: boolean; asks?: boolean }[]; asking?: ReadonlySet<string>; now?: number }): { code: number; bots: number } {
  const now = o.now ?? Date.now();
  const code = o.threads.filter((t) => !t.archived && !t.done && !(t.snoozedUntil && t.snoozedUntil > now) && markStateOf(t) === "fresh").length;
  const own = o.bots.filter((b) => {
    if (b.retired || b.lives || o.asking?.has(b.threadId)) return false;
    const chat = o.chats.find((c) => c.id === b.threadId);
    return Boolean(chat?.unread) && chat!.status !== "running" && !botAsks(chat);
  }).length;
  return { code, bots: own + (o.there ?? []).filter((b) => b.unread && !b.asks).length };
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

/** Inbox's name for a screen reader and its tip: how many need you, else that a review or an issue there does. */
export const inboxWords = (needs: number, news: boolean) => (needs > 0 ? `Inbox, ${needs} ${needs === 1 ? "needs" : "need"} you` : news ? "Inbox, something there needs you" : "Inbox");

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
