/**
  Apps a bot may use (Gmail, a calendar, documents), through the person's own Composio account. The engine alone holds the
  account and talks to Composio (engine/src/apps-composio/); a bot asks for one thing at a time, and the engine decides from the
  tool itself whether it runs, asks the person first, or not at all.
*/

/**
  What a tool of an app does. `reads`: only looks. `changes`: adds or changes something in the person's own account. `sends`:
  sends, publishes, shares, pays or deletes, and everything nobody here knows, so a tool that is new never runs by itself.
*/
export type AppLevel = "reads" | "changes" | "sends";
/** What a bot does with a tool that adds or changes: asks on a card each time, does it, or never. Reading is always done, and sending always asks: neither is a setting. */
export type AppChanges = "asks" | "does" | "never";
export const APP_CHANGES: AppChanges[] = ["asks", "does", "never"];
/** An app's short name at Composio: "gmail", "googlecalendar", "_1password". */
export const APP_SLUG = /^[a-z0-9_][a-z0-9_-]{0,59}$/;
/** One of its tools: "GMAIL_SEND_EMAIL". */
export const APP_TOOL = /^[A-Z0-9_]{3,120}$/;

/** An app the person connected. `bots`: the ones that may use it, by id; none when it is new but for the one it was connected for. */
export type ConnectedApp = { slug: string; name: string; changes: AppChanges; bots: string[]; since: number; /** Its sign-in there ended: connecting again helps. */ trouble?: "signin"; /** Composio's names for the person's sign-ins at it ("ca_…"), where it said them: they tell this account from another when a new key is pasted. The engine's own; the window isn't given them. */ at?: string[] };

/** The account and its apps, as the engine reports them. Never a key, a token or an address with one in it. */
export type AppsStatus = {
  /** `none`: no account yet. `waiting`: the browser is open for its sign-in. `out`: it was signed in, and Composio takes it no more. */
  account: "none" | "waiting" | "on" | "out";
  how?: "signin" | "key";
  /** The account's address, where Composio says it. */
  who?: string;
  apps: ConnectedApp[];
  /** The app being connected in the browser now, and for which bot. */
  pending?: { slug: string; name: string; since: number; botId?: string };
  /** Why nothing can be reached or kept now, in words. */
  trouble?: string;
  /** Whether this computer can sign in with a browser. On a server only a key can be pasted. */
  browser: boolean;
};
export const NO_APPS: AppsStatus = { account: "none", apps: [], browser: true };

/**
  One line of what a tool would be given: `long` ones (a mail's text) are shown whole on a line of their own. `to`: who gets it by this
  field, each as they are written there. `aside`: it says nothing of who gets it, what it says or what it costs (a thread's id), so it
  may stand behind the card's button; any other is always in sight. The engine says both, from what the field is called and holds.
*/
export type AppField = { label: string; value: string; long?: true; to?: string[]; aside?: true };

/**
  In a bot's chat: something it wants to do in an app, as a card the person answers. What would be sent is kept by the engine
  with the ask (never by the bot's words), and `fields` are drawn from it. `running` is saved before the call goes out; one that
  was running as the engine stopped is `unknown`, and is never done again by itself.
*/
export type AppAskItem = {
  kind: "appask";
  app: { slug: string; name: string };
  tool: string;
  level: "changes" | "sends";
  /** What the button does, so its word fits: "Send", "Delete", "Do it". */
  verb: "send" | "delete" | "do";
  /** In a few words, from the tool's own name: "Send an email". */
  title: string;
  /** Why, in the bot's words. */
  why?: string;
  fields: AppField[];
  /** It is posted for everybody to read, known by the engine's own list of tools (apps-composio/public.ts), so no field names who gets it. `media`: the pictures or videos that go with it, each by its whole name. */
  public?: true;
  media?: string[];
  state: "asking" | "running" | "done" | "failed" | "declined" | "unknown" | "closed";
  /** What went wrong, or why it was closed, in words. */
  note?: string;
  answeredAt?: number;
};
/** In a bot's chat: an app it asks to have connected, or, with `connected`, to be let into. */
export type AppOfferItem = { kind: "appoffer"; app: { slug: string; name: string }; why?: string; connected?: true; state: "asking" | "connecting" | "added" | "declined" };
/**
  In a bot's chat: what it read or did in an app by itself, one quiet line. `ok` false: it didn't work. `sought`: the words it looked for.
  `thing`: what the one thing it opened or made is called (a mail's subject, a page's title), in the app's words, so it is outside text.
  One of the two at most, and none where the engine can't tell, as in a chat from before it did.
*/
export type AppUseItem = { kind: "appuse"; app: { slug: string; name: string }; title: string; level: AppLevel; ok: boolean; note?: string; sought?: string; thing?: string };
export type AppItem = AppAskItem | AppOfferItem | AppUseItem;

export type AppsEvent = { type: "apps"; status: AppsStatus };

/** What the window may ask; every one is a press of the person's. */
export type AppsRpc = {
  "apps.status": [Record<string, never>, AppsStatus];
  /** Opens Composio's sign-in: the page shows inside the window (desktop signin-page.ts), or in the person's browser. Asked again while it waits, it gives the same one. */
  "apps.signIn": [Record<string, never>, { url: string }];
  /** Takes a key the person pasted, once Composio took it. */
  "apps.key": [{ key: string }, AppsStatus];
  /** Stops waiting for the sign-in, or for an app. */
  "apps.cancel": [Record<string, never>, AppsStatus];
  /** Forgets the account here. The person's apps stay connected at Composio, and its page there is where they are taken out. */
  "apps.signOut": [Record<string, never>, AppsStatus];
  /** Whether Composio has an app by these words: its short names and names, ten at most. */
  "apps.look": [{ text: string }, { slug: string; name: string }[]];
  /** Connects an app, for a bot when it was asked from one. No `url`: it was connected there already. */
  "apps.connect": [{ slug: string; name?: string; botId?: string }, { url?: string; status: AppsStatus }];
  /** Who may use an app, and what is done with a change. */
  "apps.set": [{ slug: string; bots?: string[]; changes?: AppChanges }, AppsStatus];
  /** Takes an app out here, for every bot. */
  "apps.disconnect": [{ slug: string }, AppsStatus];
  /** The person's answer on a card in a bot's chat. `again`: once more, where nobody knows whether it ran. `url`: a yes to connecting an app goes on in the browser, there. */
  "apps.answer": [{ threadId: string; itemId: string; yes: boolean; again?: true }, { ok: true; url?: string }];
};
