/*
  The one quiet card over a session's message box when it can't go on for a reason that isn't its work: its tool is signed out,
  or this computer has no internet (StopCard.tsx draws it). Which of the two, and its words, without React, so node tests them.
*/
import type { Bot, ProviderInfo, Thread } from "../../../contracts/src/index.ts";
import { splitModel } from "../../../contracts/src/index.ts";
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
*/
export function stopCardOf(o: { thread: Pick<Thread, "status" | "problem" | "remote" | "sideOf" | "queue" | "anyway">; ref: string | undefined; providers: readonly ProviderInfo[]; online: boolean; away?: boolean; carries?: boolean }): StopCard | null {
  const { thread: t } = o;
  if (t.remote || t.sideOf || !o.ref) return null;
  const { provider, model } = splitModel(o.ref);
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
  if (c.key && c.none) return { title: `There's no key for ${c.label} here`, line: "Your work is saved. Add its key again in Settings, then go on from here.", box: "Give it its key to go on" };
  if (c.key) return { title: `${c.label} refused its key`, line: "Your work is saved. Put a new key in Settings, then go on from here.", box: "Give it a new key to go on" };
  return {
    title: c.known ? `${c.label} is signed out` : `${c.label} couldn't sign in`,
    // What is known is when this session was refused, never when the sign-in itself ended.
    line: `${at ? (c.known ? `Its sign-in ended, and this stopped at ${at}. ` : `It refused at ${at}. `) : ""}${c.known && c.login ? "Your work is saved, and this session goes on from here once you sign in." : `Your work is saved. Sign in to it on ${here}, then go on from here.`}`,
    box: "Sign in to go on",
  };
}
