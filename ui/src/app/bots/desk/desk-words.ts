/*
  What the app says of a bot's computer (contracts/src/desk.ts): the row in its profile, and what a key pressed over its screen is there.
  No React and no alias imports, so plain Node can test it (engine/test/desk-words.test.ts).
*/
import type { Bot, Desk, DeskHand, DesksStatus, DeskSetup } from "../../../../../contracts/src/index.ts";

export type DeskRowNow = {
  title: string;
  line: string;
  /** The one thing a press does: look at it, or what is missing first. */
  does?: "open" | "set-up" | "update" | "chrome";
  /** A small picture of it stands at the end. */
  picture?: true;
  /** The whole of what it needs the person for. */
  tip?: string;
};

/** The row, or nothing where a bot of this engine's can have no computer to speak of: one that lives elsewhere, or is retired. */
export function deskRow(b: Pick<Bot, "id" | "desk" | "deskAsk" | "lives" | "retired">, desks: DesksStatus, here: string): DeskRowNow | undefined {
  if (b.lives || b.retired) return undefined;
  const title = desks.kind === "browser" || desks.why === "chrome" ? "Its own browser" : "Its own computer";
  if (!desks.kind) {
    if (desks.why === "set-up") return { title, line: "A desktop it can use here", does: "set-up" };
    if (desks.why === "old") return { title, line: "Needs an update", does: "update" };
    return desks.why === "chrome" ? { title, line: `Needs Google Chrome on ${here}`, does: "chrome" } : undefined;
  }
  if (b.desk === false) return { title, line: "Off" };
  const d = desks.list.find((x) => x.botId === b.id);
  const at = d?.state === "awake" ? { does: "open", picture: true } as const : { does: "open" } as const;
  if (b.deskAsk && !d?.control) return { title, line: "Needs you", tip: b.deskAsk, ...at };
  if (!d) return { title, line: "Asleep", ...at };
  if (d.state === "waking") return { title, line: "Waking…", ...at };
  return { title, line: d.control ? "You’re in control" : d.on ? `On ${d.on}` : "Awake", ...at };
}

/** Under the screen, while somebody looks at it. */
export const deskSays = (d: Desk | undefined, mine: boolean) => (!d ? "Asleep" : d.state === "waking" ? "Waking…" : mine ? (d.showing ? "Show it the task" : "You’re in control") : d.control ? "Open in another window" : "Watching");

/** Where it went in one turn, for its quiet line in the chat. */
export const deskUsed = (sites: readonly string[]) => (!sites.length ? "Used its computer" : sites.length === 1 ? `Was on ${sites[0]}` : sites.length === 2 ? `Was on ${sites[0]} and ${sites[1]}` : `Was on ${sites[0]} and ${sites.length - 1} other sites`);

/** How setting a server up goes, by the step it is at. */
export const setUpLine: Record<Exclude<DeskSetup["step"], "failed" | "terminal">, string> = {
  look: "Looking at the server…",
  packages: "Putting the desktop in…",
  chrome: "Putting Chrome in…",
  accounts: "Making an account for each bot…",
  fence: "Keeping them apart from the rest…",
  done: "Ready",
};

/* ---------------------------------------------------------------- keys */

/** What the keyboard tells of a press, as the browser names it. */
export type KeySaid = { key: string; code: string; keyCode: number; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean };

/** The names of the screen's own protocol for keys that write nothing (X11's keysyms). */
const KEYSYM: Record<string, number> = {
  Backspace: 0xff08, Tab: 0xff09, Enter: 0xff0d, Escape: 0xff1b, Delete: 0xffff, Home: 0xff50, End: 0xff57, PageUp: 0xff55, PageDown: 0xff56, Insert: 0xff63,
  ArrowLeft: 0xff51, ArrowUp: 0xff52, ArrowRight: 0xff53, ArrowDown: 0xff54, Shift: 0xffe1, Control: 0xffe3, Alt: 0xffe9, Meta: 0xffeb, ContextMenu: 0xff67,
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, 0xffbe + i])),
};
/** The key as a Linux desktop knows it. `mac`: ⌘ is what Ctrl is there, and ⌥ only writes other letters. */
export function keysym(key: string, mac: boolean): number | undefined {
  if (mac && key === "Meta") return KEYSYM.Control;
  if (mac && key === "Alt") return undefined;
  if ([...key].length === 1) {
    const c = key.codePointAt(0)!;
    // Latin letters are their own number, and any other is its Unicode one with a mark.
    return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) ? c : c > 0xff ? 0x01000000 | c : undefined;
  }
  return KEYSYM[key];
}
export const modsOf = (e: Pick<KeySaid, "altKey" | "ctrlKey" | "metaKey" | "shiftKey">) => (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
/** The key as a browser takes it. */
export function keyHand(e: KeySaid, down: boolean): DeskHand {
  const writes = [...e.key].length === 1 && !e.ctrlKey && !e.metaKey;
  // A letter ⌥ made is written as it is: with Alt held a page would take it for a shortcut.
  const mods = writes ? modsOf(e) & ~1 : modsOf(e);
  const text = writes ? e.key : e.key === "Enter" && !(mods & 6) ? "\r" : undefined;
  return { t: "key", down, key: e.key, code: e.code, n: e.keyCode, ...(down && text ? { text } : {}), ...(mods ? { mods } : {}) };
}
/** Whether it is the paste of the computer the person sits at, whose words come with an event of their own. */
export const pastes = (e: KeySaid, mac: boolean) => e.key.toLowerCase() === "v" && !e.altKey && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
