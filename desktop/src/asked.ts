/*
  What a request waits for, as the menu of the menu bar item says it beside Allow and Deny. It is the title of the card in the session, and in another
  language that title still: a person allows here what they read here, so the whole command and the whole path stay, and only the verb the engine put
  before them is said in the language. What an agent called its own step ("Run the tests once more") stays as the agent wrote it.
*/
import { askingOf, type AskingItem } from "../../contracts/src/doing.ts";
import { inEnglish } from "./lang.ts";

/** An approval as the engine gives it, or as much of it as came. */
export type Request = { title?: string } & Partial<Extract<AskingItem, { kind: "approval" }>>;
export const askedFor = (a: Request): string => {
  if (inEnglish() || !a.title) return a.title ?? "the request";
  // Those with no words of an agent's in them: a key by its name, a site to sign in to, an add-on.
  if (a.kind === "approval" && a.fields && (a.secret || a.login || a.addon)) return askingOf(a as AskingItem)?.replace(/\?$/, "") ?? a.title;
  // Made as it is asked for, since the language can change while the app runs.
  const verbs: Record<string, string> = { Run: "Run", Edit: "Edit", Write: "Write", Read: "Read", Fetch: "Fetch", "Search the web for": "Search the web for" };
  const [, verb, rest] = /^(Run|Edit|Write|Read|Fetch|Search the web for) (.+)$/s.exec(a.title) ?? [];
  const command = a.fields?.find((f) => f.label === "Command")?.value;
  // "Run" is the engine's only before the command itself, which a long title has the beginning of.
  const theirs = verb === "Run" ? !command?.replace(/\s+/g, " ").includes(rest.replace(/\s+/g, " ").replace(/…$/, "")) : verb === "Edit" || verb === "Write" || verb === "Read" ? !/^\S+$|[/\\.]/.test(rest) : false;
  return verb && !theirs ? `${verbs[verb]} ${rest}` : a.title;
};
