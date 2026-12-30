/*
  A bot's computer: what it opens web pages and programs on by itself (engine/src/desk/). On a server that was set up for it, a whole desktop
  with a screen, a mouse and a keyboard, in an account of the bot's own; on the person's own computer a browser alone, with a folder of the
  bot's own. Either sleeps until it is used, and the person can watch it, take control and hand it back.
*/

export type DeskKind = "desktop" | "browser";
/** Why bots of this engine have none: nothing was set up on this server yet, it was by an older Liner Code, or this computer has no Chrome. */
export type DeskWhy = "set-up" | "old" | "chrome";

/** One bot's, while there is something to say of it: none in the list is asleep. */
export type Desk = {
  botId: string;
  state: "waking" | "awake";
  /** The site or the program in front, for its row: "linercode.dev", "Terminal". */
  on?: string;
  /** Counts what changed on it, so its small picture is asked for again only then. */
  seen: number;
  /** The person has control: which of their views holds it. */
  control?: string;
  /** What they do is told to the bot as they stop, since then. */
  showing?: number;
  /** Its Chrome runs with nothing driving it, for a site that signs nobody in otherwise. On the person's own computer that is a window of Chrome's own. */
  plain?: true;
};

export type DesksStatus = { kind?: DeskKind; why?: DeskWhy; list: Desk[] };
export type DesksEvent = { type: "desks"; desks: DesksStatus };

/** In a bot's chat: something only the person can do on its computer (a sign-in, a code from their phone), as a card. */
export type DeskAskItem = { kind: "deskask"; what: string; site?: string; state: "asking" | "done" | "declined" };
/** In a bot's chat: that it used its computer in this turn, one quiet line with where it went. */
export type DeskUseItem = { kind: "deskuse"; sites: string[] };
export type DeskItem = DeskAskItem | DeskUseItem;

/** What a window that watches is given: the screen's own protocol (`desktop`), or one JPEG after another, each after its length in four bytes (`browser`). */
export type DeskView = { view: string; kind: DeskKind; width: number; height: number };
/** What the person's hand does in a browser's view, in its own dots. `mods`: Alt 1, Ctrl 2, Meta 4, Shift 8. */
export type DeskHand =
  | { t: "move" | "down" | "up"; x: number; y: number; button?: "left" | "middle" | "right"; buttons?: number; count?: number; mods?: number }
  | { t: "wheel"; x: number; y: number; dx: number; dy: number; mods?: number }
  | { t: "key"; down: boolean; key: string; code: string; n: number; text?: string; mods?: number }
  | { t: "text"; text: string }
  | { t: "go"; to: string }
  | { t: "back" };

/** How setting a server up for its bots' computers goes. `line`: what the person runs in their Terminal, where only they can say yes as its administrator. */
export type DeskSetup = { serverId: string; step: "look" | "packages" | "chrome" | "accounts" | "fence" | "done" | "failed" | "terminal"; why?: string; line?: string };

export type DeskRpc = {
  "desk.status": [Record<string, never>, DesksStatus];
  /** Starts to watch, which wakes it. The stream is GET /desk/<bot>/live?view=…, and what the hand does goes to POST /desk/<bot>/hand?view=…. */
  "desk.watch": [{ botId: string }, DeskView];
  "desk.take": [{ botId: string; view: string }, null];
  "desk.back": [{ botId: string }, null];
  "desk.sleep": [{ botId: string }, null];
  /** A small picture of it as it is now, as a data: address; nothing while it sleeps. */
  "desk.shot": [{ botId: string }, { url: string } | null];
  /** From here on, or no longer, what the person does is a task they show. `keep` false: it is thrown away. */
  "desk.show": [{ botId: string; on: boolean; keep?: boolean }, null];
  /** Its cookies, sign-ins and files there go for good. */
  "desk.wipe": [{ botId: string }, null];
  /** "Not now" on its card in the chat. */
  "desk.decline": [{ botId: string; itemId: string }, null];
  /** Whether a bot may use one at all. */
  "desk.allow": [{ botId: string; on: boolean }, null];
  /** The site in front, between two engines of the person's: a sign-in of their Vault goes only there. */
  "desk.site": [{ botId: string; view: string }, { origin?: string }];
  "desk.fill": [{ botId: string; view: string; origin: string; user: string; password: string }, { user: boolean; password: boolean }];
  /** The sign-ins in this computer's Vault for the site in front, and one filled there. `serverId`: the bot lives on that server. */
  "desk.logins": [{ botId: string; view: string; serverId?: string }, { origin?: string; logins: { id: string; user: string }[] }];
  "desk.signIn": [{ botId: string; view: string; serverId?: string; login: string }, { user: boolean; password: boolean }];
  /** Sets a server up, from the person's own computer; asked again it says how that goes. */
  "desk.setUp": [{ serverId: string; again?: boolean }, DeskSetup];
};
