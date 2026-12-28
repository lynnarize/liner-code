/*
  The one quiet card over a session's message box when it can't go on for a reason that isn't its work: its tool is signed out,
  or this computer has no internet (StopCard.tsx draws it). Which of the two, and its words, without React, so node tests them.
  A session on another computer has it for that computer's own refusals (`there`): what helps is on that computer's page, never this Mac's sign-in.
  So has a bot's chat in a server's own page when the key refused is one this Mac gave that server.
*/
import type { Bot, ProviderInfo, Thread } from "../../../contracts/src/index.ts";
import { GO_KEY, isEndpoint, splitModel } from "../../../contracts/src/index.ts";
import { isGo, leftBehind } from "./cloud-models.ts";
import { locale } from "./lang.ts";
import { andList } from "./list-words.ts";

export type StopCard =
  | { kind: "offline"; /** The line is back, and what waited is about to go. */ back: boolean; /** Settings says cut work stays where it stopped. */ stays?: true; /** Something waits here for the line, so it can be sent anyway. */ held?: true }
  | {
      kind: "signin";
      provider: string;
      label: string;
      /** The command that signs it in; none for an endpoint, whose key is in Settings. */
      login?: string;
      /** The tool itself says it is signed out, so its status can also say when it is in again. */
      known: boolean;
      /** An endpoint of yours refused its key. */
      key: boolean;
      /** It was called with none: this computer has no key for it (engine endpoint.ts). */
      none?: true;
      /** Another tool that is ready, by its model and its name. */
      other?: { model: string; label: string };
      /** It was refused on another computer, where the session runs: which one, what is refused there, and whether another model can be picked for the session from here. */
      there?: { id: string; name: string; tool: { id: string; kind: "go" | "endpoint" | "signin" }; switches: boolean; /** A model of another tool was picked for the next message since, by its name: the refusal isn't its. */ next?: string };
    };

/** Whether an address is this computer's own (engine/src/offline.ts onThisComputer says the same of what waits). A tool's own settings can say so too (ModelInfo.here). */
const here = (url: string | undefined) => {
  if (!url) return false;
  try {
    return /^(?:localhost|.+\.localhost|\[::1\]|127\..+|0\.0\.0\.0)$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

/**
  What the card says of this session now, or null. `ref`: the model it runs ("claude:…"). `online`: this computer's line.
  A session that runs elsewhere (a mirror, `away`: the window looks at a server) has nothing to do with this computer's line, and
  one whose model answers from here or that is the Demo needs none. `carries`: Settings' switch for cut work going on by itself.
  `on`: the computer a mirror runs on, whether it takes another model for a session that is going, and the one picked for its next message; or, in
  a server's own page, that server. A mirror's `ref` is the model it ran on, never the pick.
*/
export function stopCardOf(o: { thread: Pick<Thread, "id" | "status" | "problem" | "remote" | "sideOf" | "queue" | "anyway">; ref: string | undefined; providers: readonly ProviderInfo[]; online: boolean; away?: boolean; carries?: boolean; on?: On }): StopCard | null {
  const { thread: t } = o;
  if (t.sideOf || !o.ref) return null;
  if (t.remote) return refusedThere({ thread: t, ref: o.ref, providers: o.providers, on: o.on ?? { id: t.remote.computerId, name: "that computer", switches: false } });
  const { provider, model } = splitModel(o.ref);
  const given = o.away && o.on && (isGo(o.ref) || isEndpoint(provider)) ? refusedThere({ thread: t, ref: o.ref, providers: o.providers, on: o.on }) : null;
  if (given) return given;
  const p = o.providers.find((x) => x.id === provider);
  const waits = t.status === "error" && Boolean(t.problem?.waits);
  const local = provider === "demo" || here(p?.endpoint) || p?.models.some((m) => m.id === model && m.here) || (t.anyway && !waits);
  if (!o.away && !local && (!o.online || waits)) return { kind: "offline", back: o.online, ...(o.carries === false ? { stays: true as const } : {}), ...(!o.online && (waits || t.queue?.some((q) => q.offline)) ? { held: true as const } : {}) };
  // Another tool picked since: the one that was refused is no longer this session's.
  if (t.status !== "error" || !t.problem || (t.problem.tool ?? provider) !== provider || provider === "demo") return null;
  // A clear refusal, or a failure that says nothing of why in a tool that says itself it is out. Any other error is its own.
  if (t.problem.kind !== "auth" && !(t.problem.kind === "unknown" && p?.signedIn === false)) return null;
  const other = t.problem.fallback;
  const name = other && o.providers.find((x) => x.id === splitModel(other).provider)?.label;
  return {
    kind: "signin",
    provider,
    label: p?.label ?? provider,
    // An added agent's or an endpoint's `login` is no sign-in (an agent's is the command that runs it).
    // Nor can this window's terminal sign in a tool on a server.
    ...(p?.login && !p.endpoint && !p.added && !o.away ? { login: p.login } : {}),
    known: p?.signedIn === false,
    key: Boolean(p?.endpoint),
    ...(p?.endpoint && /^Liner Code has no key for /.test(t.problem.message) ? { none: true as const } : {}),
    ...(other && name ? { other: { model: other, label: name } } : {}),
  };
}

type On = { id: string; name: string; switches: boolean; pick?: { ref: string; label: string } };
/**
  A session on another computer that stopped as its key or its sign-in was refused there. What was refused is what `problem.tool` names, and in a
  record from before it was kept, the model the session ran on (`ref`): never one picked since, which the card only names as what goes on next.
  A session that is on another tool by now has none, nor has a message just sent on another model while that computer hasn't said how it went.
*/
function refusedThere({ thread: t, ref, providers, on }: { thread: Pick<Thread, "id" | "status" | "problem">; ref: string; providers: readonly ProviderInfo[]; on: On }): StopCard | null {
  const { provider } = splitModel(ref);
  if (t.status !== "error" || t.problem?.kind !== "auth" || (t.problem.tool ?? provider) !== provider || leftBehind(t)) return null;
  const go = isGo(ref);
  const kind = go ? "go" : isEndpoint(provider) ? "endpoint" : "signin";
  // By the name a computer has for it (ComputerTool.id): an endpoint's own id, without the tool it runs through.
  const id = go ? GO_KEY : kind === "endpoint" ? provider.slice(provider.indexOf(".") + 1) : provider;
  const label = go ? "OpenCode Go" : (providers.find((x) => x.id === provider)?.label ?? (id === "codex" ? "Codex" : id === "claude" ? "Claude Code" : id));
  const other = on.pick && (splitModel(on.pick.ref).provider !== provider || isGo(on.pick.ref) !== go);
  return { kind: "signin", provider, label, known: false, key: kind !== "signin", there: { id: on.id, name: on.name, tool: { id, kind }, switches: on.switches, ...(other ? { next: on.pick!.label } : {}) } };
}

/** A moment as the card says it: "10:46", and on another day the day too, so an old one never reads as today's. */
export function whenWords(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString(locale("en-GB"), { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date(now).toDateString() ? time : `${time} on ${d.toLocaleDateString(locale("en-GB"), { day: "numeric", month: "long" })}`;
}

/** The sessions stopped by the same tool's refused sign-in, and the bots they are: each stands where that refusal left it, in the bot's chat or in work of its. Not a paused bot's, nor `but`'s own. */
export function alsoOut(provider: string, but: Pick<Thread, "id" | "bot" | "work">, o: { threads: readonly Thread[]; bots: readonly Bot[] }): { bots: string[]; threads: string[] } {
  const names = new Set<string>();
  const ids: string[] = [];
  for (const t of o.threads) {
    if (t.id === but.id || t.archived || t.status !== "error" || t.problem?.kind !== "auth" || t.problem.tool !== provider) continue;
    const id = t.bot ?? t.work?.botId;
    const bot = id === undefined || id === (but.bot ?? but.work?.botId) ? undefined : o.bots.find((b) => b.id === id && !b.retired && !b.lives && !b.paused);
    // A group's chats stand still while groups are off, and work whose bot is gone is a session like any other.
    if (!bot || t.room !== undefined || t.seat !== undefined) continue;
    names.add(bot.name);
    ids.push(t.id);
  }
  return { bots: [...names], threads: ids };
}
/** "Quill waits for this too", for the card's end; three names at most, so it stays a line. */
export function alsoWords(names: readonly string[]): string {
  if (!names.length) return "";
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more bots`] : names;
  return `${andList(shown)} ${names.length === 1 ? "waits" : "wait"} for this too`;
}

/** The card's words. "Signed out" only when the tool says so itself: a refusal alone can be a key that was taken back. `at`: when the refusal stopped the session (whenWords). */
export function stopWords(c: StopCard, here: string, at?: string): { title: string; line: string; box: string } {
  if (c.kind === "offline")
    return c.back
      ? { title: "The internet is back", line: c.stays ? "What you sent goes in a moment." : "What waited goes on in a moment.", box: "Write to this session" }
      : { title: "You're offline", line: `What you send waits${c.stays ? " until the internet is back" : ", and work that was cut goes on by itself when the internet is back"}. Files, changes and the terminal still work.`, box: "Write now; it goes when you're back online" };
  if (c.there) {
    const { name, switches, next } = c.there;
    const title = c.key ? `${c.label} refused ${name}’s key` : `${c.label} couldn’t sign in on ${name}`;
    if (next) return { title, line: `Your work is saved. Your next message goes on with ${next}.`, box: "Write to this session" };
    if (c.key) return { title, line: switches ? "Your work is saved. Put a new key in, or pick another model." : "Your work is saved. Put a new key in, then go on from here.", box: "Give it a new key to go on" };
    return { title, line: switches ? "Your work is saved. Sign in there, or pick another model." : "Your work is saved. Sign in there, then go on from here.", box: "Sign in to go on" };
  }
  if (c.key && c.none) return { title: `There's no key for ${c.label} here`, line: "Your work is saved. Add its key again in Settings, then go on from here.", box: "Give it its key to go on" };
  if (c.key) return { title: `${c.label} refused its key`, line: "Your work is saved. Put a new key in Settings, then go on from here.", box: "Give it a new key to go on" };
  return {
    title: c.known ? `${c.label} is signed out` : `${c.label} couldn't sign in`,
    // What is known is when this session was refused, never when the sign-in itself ended.
    line: `${at ? (c.known ? `Its sign-in ended, and this stopped at ${at}. ` : `It refused at ${at}. `) : ""}${c.known && c.login ? "Your work is saved, and this session goes on from here once you sign in." : `Your work is saved. Sign in to it on ${here}, then go on from here.`}`,
    box: "Sign in to go on",
  };
}
