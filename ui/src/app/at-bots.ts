/*
  @ and a bot's name in a session's message box, or on the New session page (Composer.tsx): the message goes to that bot's own chat
  as you send it, and not to the session; until then nothing of it is sent, and a line over the box says where it goes. Which bots
  are named is read off the words alone, so a draft kept from before still says it. No React, so plain Node can test it.
*/
import type { Bot } from "../../../contracts/src/index.ts";

/** The bots @ can name here: not a deleted one, nor one that lives on another computer, whose chat is there. */
export const canName = <B extends Pick<Bot, "retired" | "lives">>(bots: readonly B[]) => bots.filter((b) => !b.retired && !b.lives);
/** The most bots the list shows before anything is typed, so the project's files are in sight too. */
export const AT_BOTS_FIRST = 4;
/** The ones a query offers, by the start of a word of their names. */
export function botsFor<B extends Pick<Bot, "name">>(bots: readonly B[], query: string): B[] {
  const q = query.toLowerCase();
  if (!q) return bots.slice(0, AT_BOTS_FIRST);
  return bots.filter((b) => b.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)));
}

/**
  "@Keel" on its own, after a space, a bracket or a quote: never the start of a longer word in any script ("@Anaïs" isn't Ana), a
  path ("@keel/notes") or a file ("@keel.md"). An accent typed as a letter and a mark is one letter, as a bot's name is kept.
*/
const nameIn = (name: string) => new RegExp(`(^|[\\s([{"'“‘«])@${name.normalize("NFC").replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}(?![\\p{L}\\p{M}\\p{N}_/-]|\\.[\\p{L}\\p{N}_])`, "iu");
/** The bots a message names, in your list's order; of two names where one starts the other ("Keel", "Keel two") only the longer. A command's words name none. */
export function botsNamed<B extends Pick<Bot, "name">>(text: string, bots: readonly B[]): B[] {
  if (!text.includes("@") || text.startsWith("/")) return [];
  let left = text.normalize("NFC");
  const hit = new Set<B>();
  for (const b of [...bots].sort((x, y) => y.name.length - x.name.length)) {
    const re = nameIn(b.name);
    if (!re.test(left)) continue;
    hit.add(b);
    left = left.replace(new RegExp(re.source, "giu"), "$1");
  }
  return bots.filter((b) => hit.has(b));
}
/** What the bot is sent: your words, without its own name where they start with it. Words that were only its name stay. */
export function wordsFor(typed: string, name: string): string {
  const text = typed.normalize("NFC");
  const m = nameIn(name).exec(text);
  // Named inside a bracket or a quote it is part of what you say.
  if (!m || m[1].trim() || text.slice(0, m.index).trim()) return typed;
  return text.slice(m.index + m[0].length).replace(/^[\s,:]+/, "") || text;
}

const list = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/**
  Sends a message to each bot in turn, and stops at the first that doesn't take it: `got` are the ones that have it, so sending the
  same words again leaves them out.
*/
export async function handOut<B extends Pick<Bot, "id">>(bots: readonly B[], send: (b: B) => Promise<unknown>): Promise<{ got: B[]; failed?: { why: unknown } }> {
  const got: B[] = [];
  for (const b of bots) {
    try {
      await send(b);
    } catch (why) {
      return { got, failed: { why } };
    }
    got.push(b);
  }
  return { got };
}

/** The line over the box. `home`: no session is there yet, so none starts. `had`: the ones that got it already, when another didn't. */
export function handWords(bots: readonly Pick<Bot, "name" | "paused">[], home: boolean, had: readonly Pick<Bot, "name">[] = []): string {
  const has = had.length ? `${list(had.map((b) => b.name))} ${had.length === 1 ? "has" : "have"} it already. ` : "";

  const off = bots.filter((b) => b.paused).map((b) => b.name);
  if (off.length) return `${list(off)} ${off.length === 1 ? "is" : "are"} paused, so this can't go there now`;
  return `${has}Goes to ${list(bots.map((b) => b.name))} when you send it. ${home ? "No session starts" : "This session doesn't get it"}`;
}
/** Named in your words only: the message is the session's after all. */
export const keepWords = (home: boolean) => (home ? "Start a session instead" : "Send it here instead");
