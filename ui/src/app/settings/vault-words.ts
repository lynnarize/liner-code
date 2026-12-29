/*
  Vault's words: what a row, a page and a card say of a secret, from the facts the engine gives (contracts/src/vault.ts). No React
  here, so node can test them (engine/test/vault-ui.test.ts). They say what is so: what keeps the values, and that a command an
  agent runs can read what it is given.
*/
import type { LoginAsk, SecretAsk, VaultEntry, VaultKeyRow, VaultKeeper, VaultLogin, VaultUse } from "../../../../contracts/src/index.ts";
import { siteHere, siteOf } from "../../../../contracts/src/vault.ts";
import { projectSaid } from "../no-project.ts";
import { inShapes } from "../shapes.ts";

/** A row of the list: one of Vault's own, or a key that lives in another place of Settings. */
export type VaultRow = { kind: "env"; entry: VaultEntry } | { kind: "login"; login: VaultLogin } | { kind: "api" | "service"; key: VaultKeyRow };
export type VaultTab = "all" | "env" | "api" | "service" | "login";
export const TAB_NAMES: Record<VaultTab, string> = { all: "All", env: "Env secrets", api: "API keys", service: "Service keys", login: "Logins" };

/** A key that lives in another place of Settings, by the name the engine has for it in English (engine/src/vault.ts labelOf, tokenLabel), in the window's language: what is yours or a maker's in it stays. */
export const keyNameSaid = inShapes([
  [/^Anthropic API key$/, () => "Anthropic API key"],
  [/^OpenAI API key$/, () => "OpenAI API key"],
  [/^Bitbucket app password$/, () => "Bitbucket app password"],
  [/^Ping an app's secret$/, () => "Ping an app's secret"],
  [/^Composio account$/, () => "Composio account"],
  [/^A key$/, () => "A key"],
  [/^Telegram token of a bot$/, () => "Telegram token of a bot"],
  [/^Telegram token of (.+)$/s, (bot) => `Telegram token of ${bot}`],
  [/^(.+) key$/s, (name) => `${name} key`],
]);

/** The list, the keys kept elsewhere first as they are the oldest, narrowed to a kind and to what was typed. */
export function rowsOf(entries: readonly VaultEntry[], keys: readonly VaultKeyRow[], tab: VaultTab = "all", query = "", logins: readonly VaultLogin[] = []): VaultRow[] {
  const all: VaultRow[] = [...keys.filter((k) => k.kind === "api").map((key): VaultRow => ({ kind: "api", key })), ...entries.map((entry): VaultRow => ({ kind: "env", entry })), ...keys.filter((k) => k.kind === "service").map((key): VaultRow => ({ kind: "service", key })), ...logins.map((login): VaultRow => ({ kind: "login", login }))];
  const q = query.trim().toLowerCase();
  return all.filter((r) => (tab === "all" || r.kind === tab) && (!q || (r.kind === "env" ? `${r.entry.name} ${r.entry.note ?? ""}` : r.kind === "login" ? `${siteOf(r.login.origin)} ${r.login.user}` : `${r.key.label} ${r.key.what} ${keyNameSaid(r.key.label)}`).toLowerCase().includes(q)));
}

const list = (names: string[], most = 3) => (names.length <= most ? names.join(", ") : `${names.slice(0, most - 1).join(", ")} and ${names.length - most + 1} more`);

/** Who may use one, for its row: "foreshore · Pilot, Keel", "foreshore · every bot", "liner-site · your sessions only", "no project yet". */
export function whoLine(e: Pick<VaultEntry, "projects" | "bots" | "mine">, projectName: (id: string) => string | undefined, botName: (id: string) => string | undefined): string {
  const projects = e.projects.map(projectName).filter((n): n is string => Boolean(n));
  if (!projects.length) return "no project yet";
  const bots = e.bots === "all" ? [] : e.bots.map(botName).filter((n): n is string => Boolean(n));
  const some = e.bots === "all" ? "every bot" : bots.length ? list(bots) : "";
  const who = some ? (e.mine ? `you, ${some}` : some) : e.mine ? "your sessions" : "nobody yet";
  return `${list(projects)} · ${who}`;
}

/** Who had it last: the bot's name, the app that started the session, or "You". */
export const usedBy = (u: Pick<VaultUse, "botId" | "app">, botName: (id: string) => string | undefined) => (u.botId ? (botName(u.botId) ?? "A bot that is gone") : (u.app ?? "You"));

/** When a key kept elsewhere was last used, for the end of its row: "Pilot · 9:15" for a session's, the time alone for one Liner Code sent itself. Nothing until a use was seen. */
export const keyUsed = (k: Pick<VaultKeyRow, "used">, botName: (id: string) => string | undefined, ago: (at: number) => string): string | undefined => (k.used ? `${k.used.botId || k.used.app || k.used.you ? `${usedBy(k.used, botName)} · ` : ""}${ago(k.used.at)}` : undefined);

/** What keeps the values here, as the foot of the page says it. `store`: the system's own name for it (os.ts keyStore). */
export function keeperLine(keeper: VaultKeeper, store: string): string {
  if (keeper === "off") return "";
  const kept = keeper === "keychain" ? `Sealed with a key kept in ${store}.` : "Sealed in Liner Code's folder, with the key in a file beside it that only your account can read. This Liner Code runs from source: the app itself keeps that key in the keychain.";
  return `${kept} A value can't be shown again after you save it.`;
}
/** What an agent can do with one, said wherever a secret is allowed. */
export const READS = "Agents are told only the name, and Liner Code hides the value in chats. A command an agent runs can still read what you give it, so allow each one only where it is needed.";

/** How the value reaches a session, on its own page. */
export const HOW = "in the environment of the commands a session runs, with Claude Code, Codex, OpenCode and Hermes. Other tools don't get it yet.";

/** Said while adding or replacing, of a value that hiding can't do well with. */
export function valueWarning(value: string): string | undefined {
  const v = value.trim();
  if (!v) return undefined;
  if (v.length < 6) return "Shorter than 6 characters, so Liner Code won't hide it in chats.";
  if (/^[a-z]{6,14}$/i.test(v)) return "This is an ordinary word: Liner Code will hide it wherever it appears in chats.";
  return undefined;
}

/** The ask card's words. `who`: the agent or bot that asks. */
export function askWords(s: SecretAsk, who: string): { title: string; stands: string; line: string } {
  const stands = !s.have ? "Not in your Vault" : s.onceOnly ? "In your Vault, asks every time" : `In your Vault, not allowed for ${projectSaid(s.project)} yet`;
  return {
    title: `${who} needs`,
    stands,
    line: `${s.have ? "Given" : s.onceOnly ? "Used this once, not kept, and given" : "Kept in your Vault and given"} to commands here as $${s.name}. ${who} is told only the name, but a command it runs can read the value.`,
  };
}

/** One answered, as a quiet row of the work: "You allowed STRIPE_TEST_KEY once", in parts so the name can be drawn as a name. */
export function answeredWords(state: "asking" | "approved" | "denied" | "expired", s: SecretAsk): { before: string; after: string } {
  if (state === "asking") return { before: "Asks for", after: "" };
  if (state === "denied") return { before: "You said no to", after: "" };
  if (state === "expired") return { before: "Asked for", after: "and the turn ended first" };
  return s.how === "once" ? { before: "You allowed", after: "once" } : { before: "You allowed", after: `for ${projectSaid(s.project)}` };
}

/* ---------------------------------------------------------------- logins */

/** Said of a site on this computer, wherever its login is typed or filled: the page is the project's own, so its code can read it. */
const HERE = (who: string) => `This page runs on your computer, so whoever writes its code can read what is typed into it, ${who} included. Use an account made for tests.`;

/** The sign-in card's words. `who`: the agent or bot that asks; `user`: the login picked, none when the person is adding one. */
export function loginWords(l: LoginAsk, who: string, user?: string): { title: string; stands: string; line: string; here?: string } {
  const site = siteOf(l.origin);
  const only = l.part === "user" ? " This page asks for the user name first, so only that is typed now." : l.part === "password" ? " This page has only the password's field." : "";
  return {
    title: `${who} wants to sign in to`,
    stands: l.logins.length ? "Login from your Vault" : "Not in your Vault",
    line: l.logins.length
      ? `Liner Code types your ${user ?? l.logins[0].user} login into the page itself, this once.${only} ${who} isn't told the password, and ${siteHere(l.origin) ? `it goes only into a page of ${site}` : `Liner Code won't fill it on a page that only looks like ${site}`}.`
      : `Add your login and Liner Code types it into the page itself.${only} It is kept in your Vault for ${projectSaid(l.project)}, asks you each time, and ${who} isn't told the password.`,
    ...(siteHere(l.origin) ? { here: HERE(who) } : {}),
  };
}

/** One answered, as a quiet row of the work: "You said yes to signing in to localhost:5173, once, as keel-bot". */
export function loginAnswered(state: "asking" | "approved" | "denied" | "expired", l: LoginAsk): { before: string; after: string } {
  if (state === "asking") return { before: "Asks to sign in to", after: "" };
  if (state === "denied") return { before: "You said no to signing in to", after: "" };
  if (state === "expired") return { before: "Asked to sign in to", after: "and the turn ended first" };
  return { before: "You said yes to signing in to", after: l.as ? `once, as ${l.as}` : "once" };
}

/** Said of a site while its login is added, and on its page: what the Browser can do with it. `here`: this computer, as the app names it. */
export function siteNote(origin: string, here: string): string {
  return siteHere(origin) ? HERE("an agent working on it") : `Liner Code's Browser opens only pages on ${here} for now. On a bot's computer you can fill this one in while you have control.`;
}

/** Said as bots move to a server: which of the secrets and logins they may use here won't be there. Undefined when they use none. */
export function staysLine(entries: readonly VaultEntry[], bots: readonly { id: string; name: string }[], server: string, here: string, logins: readonly VaultLogin[] = []): string | undefined {
  const theirs = (e: Pick<VaultEntry, "projects" | "bots">) => e.projects.length > 0 && (e.bots === "all" || bots.some((b) => e.bots.includes(b.id)));
  const secrets = [...new Set(entries.filter(theirs).map((e) => e.name))];
  const sites = [...new Set(logins.filter(theirs).map((l) => `your login for ${siteOf(l.origin)}`))];
  if (!secrets.length && !sites.length) return undefined;
  const kinds = secrets.length && sites.length ? "Secrets and logins stay" : sites.length ? "Logins stay" : "Secrets stay";
  return `${kinds} on ${here}: on ${server} ${bots.length === 1 ? bots[0].name : "they"} will work without ${list([...secrets, ...sites], 4)}.`;
}
