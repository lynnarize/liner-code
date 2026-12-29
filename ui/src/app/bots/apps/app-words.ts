/*
  What the screens of a bot's apps say and work out (Gmail, a calendar, documents, through the person's own Composio account), from
  plain data alone: no React and no alias imports, so plain Node can test it (engine/test/apps-ui-words.test.ts). The engine decides
  what may run (engine/src/apps-composio/levels.ts); nothing here does.
*/
import type { AppAskItem, AppChanges, AppField, AppOfferItem, AppsStatus, AppUseItem, Bot, ConnectedApp, Item } from "../../../../../contracts/src/index.ts";
import { locale } from "../../lang.ts";
import { andList as names } from "../../list-words.ts";
import { APP_KINDS, APP_SIGN_INS, APP_SITES, FIRST_APPS, KNOWN_APPS, type KnownApp } from "./app-list.ts";
import { toolTitle } from "./tool-title.ts";

export type App = { slug: string; name: string };
export type Ask = Extract<Item, AppAskItem>;
export type Offer = Extract<Item, AppOfferItem>;
export type Use = Extract<Item, AppUseItem>;

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** Where a Composio key is copied from: its own page of keys for other programs. */
export const KEY_PAGE = "https://dashboard.composio.dev/~/org/connect/clients";

/** The letter that stands for an app with no logo here: of its own word, so Google's and Microsoft's don't all read G and M. */
export const letterOf = (name: string) => (name.replace(/^(Google|Microsoft)\s+(?=\S)/, "").trim()[0] ?? "?").toUpperCase();

/* ---------- The pop-up "Connect an app" ---------- */

/**
  Google signs nobody in inside another program's window (its own rule), so an app that signs in through it opens in the person's
  browser, whatever else can be shown in here. By Composio's own short names: gmail, googledrive, youtube.
*/
export const viaGoogle = (slug: string) => /^(gmail|google|youtube)/.test(slug);

/**
  Where the person is in it, beside what the engine says: pasting a key, the app picked, or who may use one that is there. `here`: whose
  page shows inside the pop-up now, Composio's own sign-in ("") or an app's, by its short name. `first`: they began before there was an
  account, so what follows are two sign-ins and each says which it is.
*/
export type At = { key?: true; app?: App; here?: string; first?: true };
export type Step = "about" | "key" | "signing" | "list" | "ready" | "opening" | "page" | "who";
/** An app that is there and works. One whose sign-in ended is connected again as a new one is. */
export const isIn = (s: AppsStatus, slug: string) => s.apps.some((a) => a.slug === slug && !a.trouble);
/**
  The step that shows, from what the engine says first: whatever is waited for shows whoever opened this, so closed and opened again,
  here or in another window, it stands where it stood. The page inside shows from the press that asks for it, for that very sign-in
  alone: once the engine waits for another, or has the app, it doesn't.
*/
export function stepOf(s: AppsStatus, at: At): Step {
  if (s.account !== "on" && at.here === "") return "page";
  if (s.account === "waiting") return "signing";
  if (s.account !== "on") return at.key ? "key" : "about";
  if (s.pending) return at.here === s.pending.slug ? "page" : "opening";
  if (!at.app) return "list";
  return isIn(s, at.app.slug) ? "who" : at.here === at.app.slug ? "page" : "ready";
}
/** Whose page the person is waited for on: Google's for the apps that sign in through it. */
export const waitName = (s: Pick<AppsStatus, "account" | "pending">): string | undefined => (s.account === "waiting" ? "Composio" : s.pending ? (viaGoogle(s.pending.slug) ? "Google" : s.pending.name) : undefined);
/**
  Its title, which of the two sign-ins this is, and the words under it. `inside`: a sign-in page can be shown in the pop-up here (the
  app's own window); in a page of a browser each opens there, and the words say so.
*/
export function headOf(step: Step, s: AppsStatus, app: App | undefined, o: { inside?: boolean; first?: boolean } = {}): { title: string; count?: string; line?: string } {
  const name = app?.name ?? "";
  const connect = app ? `Connect ${name}` : "Connect an app";
  const google = app !== undefined && viaGoogle(app.slug);
  const inTurn = (n: 1 | 2) => (o.first && app ? { count: `${n} of 2` } : {});
  switch (step) {
    case "about":
      if (s.account === "out") return { title: "Sign in to Composio again", line: "Composio signed this computer out, so your bots can’t use your apps now." };
      // Where only a key can be pasted there is no sign-in to count.
      if (!s.browser) return { title: connect, line: "Your apps go through Composio, a service with an account of your own. Its key is needed only once, for all of them." };
      if (!app) return { title: connect, line: o.inside ? "One quick sign-in, right here. It is needed only once, for all your apps." : "One quick sign-in, in your browser. It is needed only once, for all your apps." };
      return { title: connect, line: !o.inside ? "Two quick sign-ins, both in your browser. The first is needed only once, for all your apps." : google ? "Two quick sign-ins: the first right here, then Google’s in your browser. The first is needed only once, for all your apps." : "Two quick sign-ins, both right here. The first is needed only once, for all your apps." };
    case "key":
      return { title: "Paste your Composio key", line: "Your bots use your apps with it, and never see it." };
    case "signing":
      return { title: app ? connect : "Sign in to Composio", ...inTurn(1), line: "Sign in to Composio in your browser, with your own account. Liner Code never sees your password." };
    case "page":
      return { title: s.account !== "on" && !app ? "Sign in to Composio" : connect, ...inTurn(s.account !== "on" ? 1 : 2) };
    case "list":
      return { title: connect, line: "With your own account. A bot uses an app only after you allow it." };
    case "ready":
    case "opening":
      if (step === "ready" && o.inside && !google) return { title: connect, ...inTurn(2), line: `You sign in to ${name} right here, with your own account.` };
      if (google) return { title: connect, ...inTurn(2), line: `Google only signs people in from their own browser, so this one page opens there. ${o.inside ? "Liner waits, and comes back to the front as soon as you’re done." : WAITS}` };
      return { title: connect, ...inTurn(2), line: `You sign in to ${name} in your browser, with your own account. ${o.inside ? "Liner waits, and comes back to the front as soon as you’re done." : WAITS}` };
    case "who":
      return { title: `${name} is connected`, line: "Who may use it?" };
  }
}
/** A page of a browser can't come to the front by itself. */
const WAITS = "Liner waits, and goes on by itself as soon as you’re done.";
/** Whether an address is the app's own: its site, or a name under it. */
const isOwn = (slug: string, host: string) => {
  const site = APP_SITES[slug] && new URL(APP_SITES[slug]).hostname.split(".").slice(-2).join(".");
  return [...(site ? [site] : []), ...(APP_SIGN_INS[slug] ?? [])].some((h) => host === h || host.endsWith(`.${h}`));
};
/**
  Under a page that shows inside, so nobody takes it for a part of the app: whose it is, and only by whose document the shell says is on
  screen (`host`). A sign-in goes by Composio's page first and may go by others, and where this can't tell whose one is, it sends the
  person to its address. `nameless`: there is a page and nobody can be named for it, as one that another page emptied and wrote in.
*/
export function pageNote(s: Pick<AppsStatus, "account">, app: App | undefined, host: string, nameless = false): string {
  if (nameless) return "Nobody can say whose page this is. Don’t type a password in it.";
  const composio = host === "composio.dev" || host.endsWith(".composio.dev");
  if (s.account !== "on") return !host || composio ? "You stay signed in. Next time it goes straight to the app." : "Look at the address over the page before you sign in.";
  const name = app?.name ?? "The app";
  if (!host) return `${name}’s page opens right here, inside Liner.`;
  if (app && isOwn(app.slug, host)) return `This is ${name}’s own page, opened inside Liner.`;
  return composio ? `This is Composio’s page. It takes you to ${name}.` : "Look at the address over the page before you sign in.";
}
/** Said before any of it: an app's own page asks for Composio, whose name nobody expects there. */
export const askWords = (app: App | undefined): string => `${app?.name ?? "Each app"} will ask about Composio, not Liner. That’s right.`;
/** Why a page isn't shown inside any more, and that it goes on in the browser. */
export const leftWords = (why: "google" | "failed", name: string): string =>
  why === "google" ? "This sign-in goes on at Google, which only signs people in from their own browser. Open the page there: Liner waits, and comes back to the front as soon as you’re done." : `${name}’s page can’t be shown here. Open it in your browser: Liner waits, and comes back to the front as soon as you’re done.`;

/* ---------- The foot of the bots (AppsPill.tsx) ---------- */

/** What the button at the foot of the bots says, by how the account and its apps stand, and whose logos follow its words. */
export type Pill = { state: "none" | "some" | "waits" | "again"; words: string; logos: App[]; more: number };
/** How many logos stand in it: past them they are counted. */
const LOGOS = 5;
export function pillOf(s: AppsStatus): Pill {
  const waits = waitName(s);
  if (waits) return { state: "waits", words: `Waiting for ${waits}…`, logos: [], more: 0 };
  if (s.account === "out") return { state: "again", words: "Sign in to Composio again", logos: [], more: 0 };
  const lost = s.apps.find((a) => a.trouble);
  if (lost) return { state: "again", words: `Sign in to ${lost.name} again`, logos: [lost], more: 0 };
  if (s.apps.length) return { state: "some", words: "Apps", logos: s.apps.slice(0, s.apps.length === LOGOS + 1 ? LOGOS + 1 : LOGOS), more: s.apps.length > LOGOS + 1 ? s.apps.length - LOGOS : 0 };
  return { state: "none", words: "Connect apps", logos: FIRST_APPS.slice(0, 3), more: 0 };
}
/** Its list for what is typed: your apps, those that need you first, then others to add: the few best known until something is typed, and then every one of them that fits. */
export function popRows(s: AppsStatus, typed: string): { mine: ConnectedApp[]; more: App[] } {
  const { mine, kinds } = listFor(s, typed);
  const there = new Set(s.apps.map((a) => a.slug));
  const more = said(typed) ? kinds.flatMap((k) => k.apps) : FIRST_APPS.filter((a) => !there.has(a.slug));
  return { mine: [...mine.filter((a) => a.trouble), ...mine.filter((a) => !a.trouble)], more: more.map(({ slug, name }) => ({ slug, name })) };
}
/** Who uses an app, short, at its row's end: "Cove", "3 bots". */
export function useWords(a: ConnectedApp, bots: readonly Bot[]): string {
  const who = botsFor(bots).filter((b) => a.bots.includes(b.id));
  return who.length > 1 ? plural(who.length, "bot") : (who[0]?.name ?? "No bot yet");
}
/** "Since 2 Dec", and with its year once that is another. */
export const sinceWords = (at: number, now = Date.now()): string => `Since ${new Date(at).toLocaleDateString(locale("en-GB"), { day: "numeric", month: "short", ...(new Date(at).getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) })}`;
/** What is done with a change, as the value of its row. */
export const CHANGES_SAID: Record<AppChanges, string> = { asks: "Asks first", does: "Does it", never: "Never" };

const said = (x: string) => x.trim().toLowerCase().replace(/\s+/g, " ");
/** The rows of the list for what is typed: the apps that are there, then the well-known ones by kind. All of a kind when its own name is typed. */
export function listFor(s: AppsStatus, typed: string): { mine: ConnectedApp[]; kinds: { kind: string; apps: KnownApp[] }[] } {
  const q = said(typed);
  const has = (...x: string[]) => !q || x.some((w) => w.toLowerCase().includes(q));
  const mine = s.apps.filter((a) => has(a.name));
  const there = new Set(s.apps.map((a) => a.slug));
  return { mine, kinds: APP_KINDS.map((k) => ({ kind: k.kind, apps: k.apps.filter((a) => !there.has(a.slug) && has(a.name, k.kind, a.line)) })).filter((k) => k.apps.length > 0) };
}
/** Whether Look for “…” on Composio is offered: there are words to look for, and no app here has a name that starts with them. */
export function offersLook(s: AppsStatus, typed: string): boolean {
  const q = said(typed);
  return q.length > 1 && ![...s.apps, ...KNOWN_APPS].some((a) => a.name.toLowerCase().startsWith(q));
}
/** What a look found that the list doesn't show already. */
export const newOf = (found: readonly App[], shown: { mine: readonly App[]; kinds: readonly { apps: readonly App[] }[] }): App[] => {
  const there = new Set([...shown.mine, ...shown.kinds.flatMap((k) => k.apps)].map((a) => a.slug));
  return found.filter((a) => !there.has(a.slug));
};

/** The bots that can use an app of this computer's, the one it was opened from first. One that moved away uses the apps of the computer it lives on. */
export function botsFor(bots: readonly Bot[], first?: string): Bot[] {
  const here = bots.filter((b) => !b.retired && !b.lives);
  return [...here.filter((b) => b.id === first), ...here.filter((b) => b.id !== first)];
}
/** Who uses it, for its row: "Used by Keel and Gull". */
export function whoWords(a: ConnectedApp, bots: readonly Bot[]): string {
  if (a.trouble) return "Signed out. Connect it again";
  const who = botsFor(bots).filter((b) => a.bots.includes(b.id)).map((b) => b.name);
  return who.length ? `Used by ${who.length > 3 ? plural(who.length, "bot") : names(who)}` : "No bot may use it";
}
/** The list of who may use an app, with one more or one less. Ids it holds of bots that aren't shown stay as they are. */
export const flipBot = (bots: readonly string[], id: string, on: boolean): string[] => (on ? [...bots.filter((x) => x !== id), id] : bots.filter((x) => x !== id));

/* ---------- What a bot does with an app ---------- */

/** The three answers for adding and changing, in the order they are offered. */
export const CHANGES: { value: AppChanges; label: string }[] = [
  { value: "asks", label: "Asks" },
  { value: "does", label: "Does it" },
  { value: "never", label: "Never" },
];
/** What a bot does with an app, in one line under its name. Sending and deleting always ask, and so does a change nobody here knows well enough (engine/src/apps-composio/levels.ts): no choice changes that. */
export const DOES: Record<AppChanges, string> = {
  asks: "Reads by itself, asks before it changes or sends",
  does: "Reads and makes everyday changes by itself, asks before it sends or does anything else",
  never: "Reads by itself, never changes, asks before it sends or deletes",
};
/** The same, of all who use it. */
export const THEY: Record<AppChanges, string> = {
  asks: "They read by themselves, and ask you before they change, send or delete anything.",
  does: "They read by themselves and make everyday changes, like a label, a task or a row, and ask you before anything else.",
  never: "They read by themselves, never change anything, and ask you before they send or delete.",
};
/** Under one app in a bot's settings. */
export function appLine(s: AppsStatus, a: ConnectedApp, botId: string): { text: string; tone?: "warn" } {
  if (s.account !== "on") return { text: "Waits until you sign in" };
  if (a.trouble) return { text: "Signed out. Connect it again", tone: "warn" };
  return { text: a.bots.includes(botId) ? DOES[a.changes] : "It may not use this one" };
}
/**
  A bot that came from another computer used apps there: the account that opens them stayed behind, so its settings say which to connect
  here. None once each is connected here, whoever may use it.
*/
export function hadWords(s: AppsStatus, bot: Pick<Bot, "name" | "appsHad">): string | undefined {
  const left = (bot.appsHad ?? []).filter((a) => !isIn(s, a.slug)).map((a) => a.name);
  return left.length ? `${bot.name} used ${left.length > 3 ? plural(left.length, "app") : names(left)} on the computer it came from. Your apps are connected on each computer by itself, so connect ${left.length > 1 ? "them" : "it"} here to go on.` : undefined;
}

/* ---------- Settings › MCP and add-ons ---------- */

/** How the account stands, for its one row. */
export function accountWords(s: AppsStatus): string {
  if (s.account === "waiting") return "Waiting for you to sign in";
  if (s.account === "out") return "Composio signed this computer out, so your bots can’t use your apps now";
  if (s.account === "none") return "Not connected. You connect an app under your bots’ list, or in a bot’s settings";
  return s.how === "key" ? "Connected with a key" : s.who ? `Signed in as ${s.who}` : "Signed in";
}
/** What Sign out stops, and what it leaves. */
export function signOutWords(s: AppsStatus): string {
  const apps = s.apps.map((a) => a.name);
  const stops = apps.length ? `Your bots can’t use ${apps.length > 4 ? `your ${apps.length} apps` : names(apps)} any more, and what they still ask to do there is closed. ` : "";
  return `${stops}${s.how === "key" ? "The key is deleted here. " : ""}At Composio your apps stay connected: its own page is where you take them out.`;
}

/* ---------- The cards in a bot's chat ---------- */

/**
  What a card shows at once and what stands behind See everything it sends. The engine says which fields may stand there (`aside`), by what
  they are called and hold: any it doesn't know is in sight, so nothing a bot was made to give is hidden from who presses. Nothing is
  ever left out: the rest is counted beside the button.
*/
export function fieldsOf(fields: readonly AppField[]): { first: AppField[]; rest: AppField[] } {
  const rest = fields.filter((f) => f.aside && !f.long);
  // One or two more are no longer than the button that would hide them, and where there is nothing else they are what there is to see.
  if (rest.length <= 2 || rest.length === fields.length) return { first: [...fields], rest: [] };
  return { first: fields.filter((f) => !rest.includes(f)), rest };
}
/** Who gets it, in a few words, everybody who gets a copy counted: "ana@example.com", "ana@example.com and 2 more". */
export function toWords(fields: readonly AppField[]): string | undefined {
  const [one, ...more] = fields.flatMap((f) => f.to ?? []);
  return more.length ? `${one} and ${more.length} more` : one;
}

/** The card's buttons, by what the press does. */
export const VERB: Record<AppAskItem["verb"], { yes: string; going: string; no: string }> = {
  send: { yes: "Send", going: "Sending…", no: "Don’t send" },
  delete: { yes: "Delete", going: "Deleting…", no: "Don’t delete" },
  do: { yes: "Do it", going: "Doing it…", no: "Don’t" },
};
/**
  What stands on a card that still waits: why it didn't go, when it can be pressed again, and that nobody knows whether it ran, which
  the person looks up before they try it again. The engine's own words go first: it knows what happened.
*/
export function waitNote(it: Pick<Ask, "app" | "verb" | "state" | "note">): string | undefined {
  const note = it.note?.trim() || undefined;
  if (it.state !== "unknown") return it.state === "asking" ? note : undefined;
  return note ?? `It isn’t known whether this ${it.verb === "send" ? "was sent" : it.verb === "delete" ? "was deleted" : "was done"}. Look in ${it.app.name} before you try again.`;
}
/** Whether a card still waits for the person. */
export const cardWaits = (it: Pick<Ask, "state">) => it.state === "asking" || it.state === "unknown";
/** The one line a settled card folds to; none while it still asks, runs, or isn't known. */
export function askDone(it: Ask): { text: string; ok: boolean } | undefined {
  const { name } = it.app;
  const why = it.note?.trim() ? `: ${it.note.trim()}` : "";
  const to = toWords(it.fields);
  switch (it.state) {
    case "done":
      return { ok: true, text: it.verb === "send" ? `Sent with ${name} · ${to ? `to ${to}` : toolTitle(it.title)}` : it.verb === "delete" ? `Deleted in ${name} · ${toolTitle(it.title)}` : `Done in ${name} · ${toolTitle(it.title)}` };
    case "failed":
      return { ok: false, text: `${toolTitle(it.title)} with ${name} didn’t work${why}` };
    case "declined":
      return { ok: false, text: `You said no · ${toolTitle(it.title)} with ${name}` };
    case "closed":
      return { ok: false, text: `Closed · ${toolTitle(it.title)} with ${name}${why}` };
    default:
      return undefined;
  }
}

/**
  How the card that asks for an app stands now. The status goes before the card's own state: an app connected or allowed from the
  settings meanwhile leaves nothing to ask. `use`: it is connected, and only this bot isn't let in.
*/
export function offerNow(it: Offer, s: AppsStatus, botId: string): { state: Offer["state"]; use: boolean } {
  const a = s.account === "on" ? s.apps.find((x) => x.slug === it.app.slug && !x.trouble) : undefined;
  if (it.state === "added" || it.state === "declined") return { state: it.state, use: Boolean(it.connected) };
  if (a?.bots.includes(botId)) return { state: "added", use: true };
  // Waited for in the browser: only while the engine does. One that ran out asks again.
  const waits = s.pending?.slug === it.app.slug || (s.account === "waiting" && it.state === "connecting");
  return { state: waits ? "connecting" : "asking", use: Boolean(a) };
}
/** The line it folds to. */
export const offerDone = (it: Offer, use: boolean, name: string): string | undefined => (it.state === "declined" ? `Not now · ${it.app.name}` : use ? `${name} may use ${it.app.name}` : `${it.app.name} is connected`);

/* ---------- What it read ---------- */

/** The quiet line of one thing it read or did by itself: "Read 12 emails in Gmail", "Done in Gmail · Create a draft". */
export function readWords(it: Pick<Use, "app" | "title" | "level" | "ok" | "note">): string {
  const note = it.note?.trim();
  if (!it.ok) return `${it.app.name} · ${toolTitle(it.title)} didn’t work${note ? `: ${note}` : ""}`;
  return `${it.level === "reads" ? `${toolTitle(it.title)} in ${it.app.name}` : `Done in ${it.app.name} · ${toolTitle(it.title)}`}${note ? ` · ${note}` : ""}`;
}
/** The apps of a stretch of reads, each once, in the order it went to them. */
export const appsOf = (rows: readonly Pick<Use, "app">[]): App[] => rows.map((r) => r.app).filter((a, i, all) => all.findIndex((x) => x.slug === a.slug) === i);
/** Past this many apps the rest are counted. */
const APPS_SAID = 3;
/** Whether there is more to a row than it says: several reads, or one that says what it was about. A change says that on its row. */
export const opens = (rows: readonly Use[]) => rows.length > 1 || (rows[0].ok && rows[0].level === "reads" && aboutWords(rows[0]) !== undefined);
/** What the row of it says: where it looked, and never how often, which is nothing to anybody. What has nothing more to show says it all. */
export function lookedWords(rows: readonly Use[]): string {
  if (!opens(rows)) return readWords(rows[0]);
  const apps = appsOf(rows).map((a) => a.name);
  return apps.length > APPS_SAID ? `Looked in ${apps.slice(0, APPS_SAID - 1).join(", ")} and ${apps.length - APPS_SAID + 1} more apps` : `Looked in ${names(apps)}`;
}
/** What a read or a change was about, where the engine could tell: the words it looked for, in quotes, or what the one thing is called. */
export const aboutWords = (r: Pick<Use, "sought" | "thing">): string | undefined => (r.sought ? `“${r.sought}”` : r.thing);
/** A line of what the row opens to: what it did, and what that was about. */
export type Looked = { id: string; app: App; did: string; about?: string; times: number };
/** The lines, in the order they came. Reads that say the same and nothing of what they were about stand on one line with how many there were: a second one tells nothing. */
export function lookedLines(rows: readonly Use[]): Looked[] {
  const out = new Map<string, Looked>();
  for (const r of rows) {
    // By what the engine said, before any of it is in the window's language.
    const key = JSON.stringify([r.app.slug, r.title, r.sought, r.thing]);
    const same = out.get(key);
    const about = aboutWords(r);
    if (same) same.times++;
    else out.set(key, { id: r.id, app: r.app, did: toolTitle(r.title), ...(about ? { about } : {}), times: 1 });
  }
  return [...out.values()];
}
/**
  What it read, by the first row's item: reads that worked, in whichever apps, with nothing of the chat between them (`hidden` says which
  items the chat doesn't draw), stand on one row. A change it made, or one that didn't work, always has a row of its own.
*/
export function readGroups(items: readonly Item[], hidden: (it: Item) => boolean): Map<string, Use[]> {
  const out = new Map<string, Use[]>();
  let open: Use[] | undefined;
  for (const it of items) {
    if (it.kind === "appuse") {
      const reads = it.ok && it.level === "reads";
      if (reads && open) open.push(it);
      else {
        const rows = [it];
        out.set(it.id, rows);
        open = reads ? rows : undefined;
      }
    } else if (!hidden(it)) open = undefined;
  }
  return out;
}

/** What a bot asks about an app, as a question for its row in the Bots list and for Inbox (Bot.appAsk). */
export function appAskLine(a: NonNullable<Bot["appAsk"]>): string {
  if (a.want === "do" && a.title) return `${toolTitle(a.title)} with ${a.app}?`;
  return a.want === "use" ? `May I use ${a.app}?` : `Connect ${a.app}?`;
}
