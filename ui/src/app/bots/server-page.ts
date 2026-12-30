/*
  What the window and a server's page in it say to each other (place.ts says why they are two pages). The window tells the page
  what to show; the page asks the window for what is the window's. Every message is one of the few below, read field by field, so
  nothing else passes: no call, no key, no words of a chat. An id in one is the server's own, and the window only keeps it to
  hand back to the same page. Both pages are the app's own, on one origin; whatever else posts here is not heard (heardFrom).

  Also which server a bot's chat is on (whereLives), and the rows of bots that live on a server and that this Mac has no record
  of (thereOnly): New bot made them there. No React and no alias imports, so plain Node can test it (engine/test/servers-ui-frame.test.ts).
*/
import type { Bot, BotServer, ServerBot } from "../../../../contracts/src/index.ts";
import { computerAsked, toolAsked } from "../settings/places.ts";

/** What a server's page shows: a bot's chat, or a page opened from it (a session it runs, that server's usage). */
export type Show = { bot: string; page?: { kind: "session"; id: string; /** A surface of its panel to bring up. */ tab?: string } | { kind: "usage" } };

/** The window to the page. `sidebar`: the list shows beside it; hidden, the window's own buttons stand over the start of the page's top row. */
export type ToPage = { liner: "show"; show: Show; sidebar: boolean; /** The person's own shortcuts, which are this Mac's settings (Settings.keybindings). */ keys: unknown[] } | { liner: "pressed" } | /** The page goes out of sight and stays loaded (server-frames.ts): it shows no bot until it is asked for one again. */ { liner: "rest" };
/**
  What was being written in the window's own copy of a chat is the page's now: its box reads the draft again, which both keep in one place.
  An event the window sets off in the page and no message, since a message comes a moment later, and a letter typed in it would be lost.
*/
export const TAKE_DRAFT = "lc:take-draft";
/** The same for the keyboard: the chat's box there takes it as its page comes to be seen, and not before, when it would take the letters typed here. */
export const TAKE_KEYS = "lc:take-keys";
/**
  How the window tells the page: an event it sets off there, with a ToPage in it, and no message either. What it says is so when the call is
  over, so the box of the bot you just opened is there before the first letter after the press.
*/
export const TO_PAGE = "lc:to-page";
/** The page to the window. */
export type ToWindow =
  /** Its code is in, and it waits for what to show. */
  | { liner: "up" }
  /** The server's engine answered (or answers no more), and whether it has the bot asked for. */
  | { liner: "state"; ready: boolean; gone: boolean }
  /** Something of the server's to show in this page's place, so the window's Back goes back from it. */
  | { liner: "open"; show: Show }
  /** A page or pop-up of the window's: Where bots live, Add a computer. */
  | { liner: "window"; ask: "places" | "places-add" }
  /** A place in this Mac's own Settings, where a key that server was given is changed: an endpoint's page, or that server's (settings/places.ts placeOf). */
  | { liner: "settings"; place: string }
  /** The Move pop-up for this bot, back to this Mac. */
  | { liner: "move"; bot: string }
  /** Always on was switched off for this bot: it comes back to this Mac, and stays. */
  | { liner: "off"; bot: string }
  /** And on again before it left: it stays there. */
  | { liner: "on"; bot: string }
  /** The pop-up that gives this server's bots computers of their own: this Mac does that, as the server's administrator. */
  | { liner: "desk" }
  /** A bot of another computer's (""  is this Mac): the window opens it. */
  | { liner: "go"; place: string; bot: string }
  /** A dialog stands over the page: the window dims the rest with it. */
  | { liner: "over"; on: boolean }
  /** Where its top row moves the window, and the buttons in it that don't: the shell reads that from the window's own page alone. */
  | { liner: "bar"; bar: Bar[] }
  /** What the server's engine wants the person told, while they may be elsewhere. */
  | { liner: "notice"; title: string; body: string };

/** A part of the page's top row, in its own pixels; `hole`: a button there, which takes the press. */
export type Bar = { x: number; y: number; w: number; h: number; hole?: true };
const BAR_MAX = 40;

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const id = (v: unknown): v is string => typeof v === "string" && ID.test(v);
const words = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");

/** Whether a place asked for in a server's page is this Mac's to show: the keys of its endpoints and of Go are changed here, and handed to it. */
export const macPlace = (place: string) => computerAsked(place) !== undefined || /^tool:[a-z]+\.api-/.test(toolAsked(place) ? place.trim() : "");
/** What to show as it is read from a message, or from where the window kept it: its known fields alone, or nothing. */
export function readShow(v: unknown): Show | undefined {
  const s = v as { bot?: unknown; page?: { kind?: unknown; id?: unknown; tab?: unknown } } | null;
  if (!s || typeof s !== "object" || !id(s.bot)) return undefined;
  const p = s.page;
  if (p === undefined) return { bot: s.bot };
  if (p?.kind === "usage") return { bot: s.bot, page: { kind: "usage" } };
  if (p?.kind !== "session" || !id(p.id)) return undefined;
  return { bot: s.bot, page: { kind: "session", id: p.id, ...(typeof p.tab === "string" && /^[a-z-]{1,30}$/.test(p.tab) ? { tab: p.tab } : {}) } };
}
export const sameShow = (a: Show, b: Show) => JSON.stringify(readShow(a)) === JSON.stringify(readShow(b));

/** A message from the page, as the window takes it: one of ToWindow, made anew from its fields, or nothing. */
export function readToWindow(v: unknown): ToWindow | undefined {
  const m = v as Record<string, unknown> | null;
  if (!m || typeof m !== "object") return undefined;
  switch (m.liner) {
    case "up":
      return { liner: "up" };
    case "state":
      return { liner: "state", ready: m.ready === true, gone: m.gone === true };
    case "open": {
      const show = readShow(m.show);
      return show && { liner: "open", show };
    }
    case "window":
      return m.ask === "places" || m.ask === "places-add" ? { liner: "window", ask: m.ask } : undefined;
    case "settings":
      return typeof m.place === "string" && macPlace(m.place) ? { liner: "settings", place: m.place } : undefined;
    case "move":
    case "off":
    case "on":
      return id(m.bot) ? { liner: m.liner, bot: m.bot } : undefined;
    case "go":
      return id(m.bot) && (m.place === "" || id(m.place)) ? { liner: "go", place: m.place, bot: m.bot } : undefined;
    case "desk":
      return { liner: "desk" };
    case "over":
      return { liner: "over", on: m.on === true };
    case "bar": {
      const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n) : 0);
      const list = Array.isArray(m.bar) ? (m.bar.slice(0, BAR_MAX) as (Record<string, unknown> | null)[]) : [];
      return { liner: "bar", bar: list.flatMap((b) => (b && typeof b === "object" ? [{ x: num(b.x), y: num(b.y), w: num(b.w), h: num(b.h), ...(b.hole === true ? { hole: true as const } : {}) }] : [])) };
    }
    case "notice":
      return words(m.title, 1) ? { liner: "notice", title: words(m.title, 200), body: words(m.body, 400) } : undefined;
    default:
      return undefined;
  }
}
/** A message from the window, as the page takes it. */
export function readToPage(v: unknown): ToPage | undefined {
  const m = v as Record<string, unknown> | null;
  if (!m || typeof m !== "object") return undefined;
  if (m.liner === "pressed" || m.liner === "rest") return { liner: m.liner };
  const show = m.liner === "show" ? readShow(m.show) : undefined;
  return show && { liner: "show", show, sidebar: m.sidebar === true, keys: Array.isArray(m.keys) ? m.keys : [] };
}

/** Whether a message came from the one other page this one talks to, on the app's own origin: a page shown in the Browser, a design or an add-on's frame can post here too. */
export const heardFrom = (e: { source: unknown; origin: string }, other: unknown, origin: string) => Boolean(other) && e.source === other && e.origin === origin;

/** Whether a server lists a bot: by its last answer, or by what it said before that. */
const lists = (s: { serverBots: Record<string, ServerBot[]> }, x: BotServer, botId: string) => Boolean((s.serverBots[x.id] ?? x.bots)?.some((b) => b.id === botId));

/**
  The server a bot's chat is on, or undefined for one this Mac runs. Its own record first (Bot.lives, once it has gone there: on its
  way it is still read here), but for the row of another server that lists it too (`at`, the place it was asked for with): the row
  pressed says which. Then, for a bot this Mac has no record of, or whose server is in the list no more, the place asked for, else the
  first server that lists it. Only a server in the Mac's list counts.
*/
export function whereLives(botId: string, s: { bots: readonly Bot[]; servers: readonly BotServer[]; serverBots: Record<string, ServerBot[]> }, at?: string): BotServer | undefined {
  const mine = s.bots.find((b) => b.id === botId && !b.retired);
  if (mine && mine.lives?.state !== "gone") return undefined;
  const asked = at ? s.servers.find((x) => x.id === at) : undefined;
  const any = () => s.servers.find((x) => lists(s, x, botId));
  if (!mine) return asked ?? any();
  return (asked && lists(s, asked, botId) ? asked : undefined) ?? s.servers.find((x) => x.id === mine.lives!.on) ?? any();
}

/** One row of the Bots list by an id of its own: a second server that lists the same bot has a row too, by both (an id holds no @). */
export const rowOf = (botId: string, server: string) => `${botId}@${server}`;
export function ofRow(row: string): { id: string; at?: string } {
  const [id, at] = row.split("@");
  return at ? { id, at } : { id };
}

/**
  The bots that live on a server and that this Mac has no record of there, each as the Bots list takes one: by name and face, living
  there; as last read while a server hasn't answered yet (BotServer.bots). One that two servers list has a row for each, and so has
  one that moved to a server while another lists it as well: both run, and only a row can show it. One this Mac runs itself is its own
  row's to say (server-words.ts twiceWords). One this Mac deleted counts as unknown: a server that runs it shows it.
*/
export function thereOnly(s: { bots: readonly Bot[]; servers: readonly BotServer[]; serverBots: Record<string, ServerBot[]> }): Bot[] {
  const mine = new Map(s.bots.filter((b) => !b.retired).map((b) => [b.id, b]));
  return s.servers.flatMap((x) =>
    (s.serverBots[x.id] ?? x.bots ?? []).flatMap((b): Bot[] => {
      const own = mine.get(b.id);
      if (own && (own.lives?.state !== "gone" || whereLives(b.id, s) === x)) return [];
      return [{ id: b.id, name: b.name, face: b.face, job: "", version: 0, agent: "", limit: "shows", projectId: "", threadId: b.threadId ?? "", createdAt: 0, lives: { on: x.id, name: x.name, state: "gone", moveId: "", at: 0 } } as Bot];
    }),
  );
}
/** Your bots and those only on your servers, as the rows of one list: each with an id no other has. */
export function botRows(s: { bots: readonly Bot[]; servers: readonly BotServer[]; serverBots: Record<string, ServerBot[]> }): Bot[] {
  const there = thereOnly(s);
  const ids = new Set(there.map((b) => b.id));
  const rows = s.bots.filter((b) => !(b.retired && ids.has(b.id)));
  const seen = new Set(rows.map((b) => b.id));
  for (const b of there) {
    rows.push(seen.has(b.id) ? { ...b, id: rowOf(b.id, b.lives!.on) } : b);
    seen.add(b.id);
  }
  return rows;
}

/**
  What stands in the place of a server's bot: that server's page (`frame`), once it answered; the wait for it; that it has no such bot
  any more (`gone`, which its page says as it answers); or, asked for in either of those two, the chat as it was before the bot moved.
*/
export function serverShows(o: { shown: boolean; gone: boolean; reading: boolean }): "frame" | "waits" | "gone" | "before" {
  if (o.reading && (!o.shown || o.gone)) return "before";
  return o.gone ? "gone" : o.shown ? "frame" : "waits";
}

/** Whether there is any bot for Pause all bots to stop: here, or on a server of yours, as last read. */
export const anyBots = (s: { bots: readonly Pick<Bot, "retired">[]; servers: readonly Pick<BotServer, "id" | "bots">[]; serverBots: Record<string, readonly unknown[]> }) => s.bots.some((b) => !b.retired) || s.servers.some((x) => Boolean((s.serverBots[x.id] ?? x.bots)?.length));

/** A bot on a server that asks the person or wrote to them, for Inbox and its count: only from a server that answers now, since what an unreachable one said last may be over. */
export type ThereRow = { id: string; name: string; face: ServerBot["face"]; on: string; server: string; asks: boolean; at: number; /** Its chat there, which the menu bar item opens it by (App.tsx go). */ threadId?: string };
export const thereWaits = (s: { servers: readonly BotServer[]; serverBots: Record<string, ServerBot[]>; serverLinks: Record<string, { state: string }> }): ThereRow[] =>
  s.servers.flatMap((x) => (s.serverLinks[x.id]?.state !== "connected" ? [] : (s.serverBots[x.id] ?? []).flatMap((b) => (b.now === "needs" || b.unread ? [{ id: b.id, name: b.name, face: b.face, on: x.id, server: x.name, asks: b.now === "needs", at: b.at ?? 0, ...(b.threadId ? { threadId: b.threadId } : {}) }] : []))));

/** The bots that wait for the person in a server's newest list and didn't in the one before it: none for a list read for the first time, which is no news. */
export function newlyAsking(was: Record<string, ServerBot[]>, now: Record<string, ServerBot[]>): { server: string; bot: ServerBot }[] {
  return Object.entries(now).flatMap(([server, list]) => (was[server] ? list.filter((b) => b.now === "needs" && was[server].find((x) => x.id === b.id)?.now !== "needs").map((bot) => ({ server, bot })) : []));
}

/** How far the middle of a server's page is from the middle of the window it stands in, in whole pixels: its dialogs move back by as much (server-page.css). */
export const offMiddle = (frame: { left: number; width: number }, windowWidth: number) => Math.round(frame.left + frame.width / 2 - windowWidth / 2);

/**
  Which presses of the keyboard in a server's page the window hears as well: its own shortcuts (a key with Command, Ctrl or Alt,
  the F keys), and Command or Ctrl by itself, held to see them. Typing isn't, nor what a text field does with such a press.
*/
export function windowsKey(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; defaultPrevented: boolean }, typing: boolean): boolean {
  if (e.defaultPrevented) return false;
  if (/^F\d{1,2}$/.test(e.key) || e.key === "Meta" || e.key === "Control") return true;
  if (!e.metaKey && !e.ctrlKey) return e.altKey && !typing;
  return !(typing && /^([acvxzy]|Backspace|Delete|Home|End|Arrow\w+)$/i.test(e.key));
}
