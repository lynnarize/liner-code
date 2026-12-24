/*
  The words and the small sums of what you do with one message of a bot's chat (MessageActions.tsx), apart from the page so the
  engine's tests can run them.
*/
import type { Item } from "../../../../contracts/src/index.ts";
import { letterOf } from "./page-words.ts";

/** The messages that take a reply and a reaction: yours, the bot's words and its questions (engine/src/bot-reply.ts isSaid). */
export type Said = Extract<Item, { kind: "user" | "text" | "question" }>;

/** Whose a message is, as "Replying to …" says it. */
export const whoSaid = (it: Pick<Said, "kind">, name: string) => (it.kind === "user" ? "yourself" : name);
/** What a screen reader hears as the keyboard comes to a message. */
export const messageName = (it: Pick<Said, "kind">, name: string) => (it.kind === "user" ? "Your message" : it.kind === "question" ? `${name}'s question` : `${name}'s message`);

/** A message as Copy gives it: its words, and a question with its answers under their letters. */
export const wordsToCopy = (it: Said): string => (it.kind === "question" ? it.questions.map((q) => [q.question, ...q.options.map((o, i) => `${letterOf(i)}. ${o.label}`)].join("\n")).join("\n\n") : it.kind === "user" ? (it.shown?.text ?? it.text) : it.text);

/** A message's first words on one line, without the marks its markdown is written in. */
export function firstWords(text: string, most = 160): string {
  const plain = text
    .replace(/^\s*(?:```|~~~).*$/gm, "")
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,3}[.)]\s+)/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|~~|`)(?=\S)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])([*_])(?=\S)([^*_\n]+?)\2(?=[\s).,:;!?]|$)/g, "$1$3")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > most ? `${plain.slice(0, most - 1).replace(/[\ud800-\udbff]$/, "").trimEnd()}…` : plain;
}
/** The same of a message in the chat. */
export const firstWordsOf = (it: Said) => firstWords(it.kind === "question" ? it.questions.map((q) => q.question).join(" ") : wordsToCopy(it));

/** The tray's three buttons and the gap to the message: with less room than this beside it, the tray stands over its corner. */
export const TRAY_ROOM = 96;
export const trayOver = (room: number) => room < TRAY_ROOM;

/**
  The one message Tab comes to, of those on the page: the one you were at last while it is there, else the newest. A chat of a year has
  a thousand, and with a stop at each the box under them was out of the keyboard's reach. `ids`: in the chat's order.
*/
export const stopOf = (ids: readonly string[], last: string | undefined): string | undefined => (last !== undefined && ids.includes(last) ? last : ids.at(-1));
/** Where ↑ and ↓ go from a message: to the one before it and after it. None at the first and the last, where the key scrolls the chat as it does everywhere. */
export const stepMessage = (ids: readonly string[], at: string, key: string): string | undefined => {
  const i = ids.indexOf(at);
  return i < 0 ? undefined : key === "ArrowUp" ? ids[i - 1] : key === "ArrowDown" ? ids[i + 1] : undefined;
};

/** How many stand in a row: the six and the + in the bar, and the ones behind the +. */
export const BAR = 7;
export const GRID = 8;
/**
  Where an arrow key goes from reaction `i`: the bar's seven come first, then the grid's (`more` of them, none while it is shut), a
  column at a time up and down. Null leaves them, down past the last row or up past the bar, for the menu's own rows.
*/
export function stepReaction(i: number, key: string, more: number): number | null {
  const all = BAR + more;
  if (key === "ArrowRight") return (i + 1) % all;
  if (key === "ArrowLeft") return (i - 1 + all) % all;
  if (key === "Home") return 0;
  if (key === "End") return all - 1;
  if (key === "ArrowDown") {
    if (i < BAR) return more ? Math.min(BAR + i, all - 1) : null;
    if (i + GRID < all) return i + GRID;
    // The last row may be short: from over its empty end, to its last one.
    return Math.floor((i - BAR) / GRID) < Math.floor((more - 1) / GRID) ? all - 1 : null;
  }
  if (key === "ArrowUp") return i < BAR ? null : i < BAR + GRID ? Math.min(i - BAR, BAR - 1) : i - GRID;
  return i;
}
