/*
  The last conversation of a bot in another app, as it comes along: what the person wrote and what the bot answered, in order, with
  none of its steps. A bot here has one chat, so one conversation comes, the newest. It is read from that app's own database, never
  written to, and a message with a key in it is left out. Its first turn here is told it as the conversation so far (runtime.ts
  handoff), since no session of the other app's can be resumed.
*/
import type { ImportChat, Item } from "../../../contracts/src/index.ts";
import { IMPORT_CHAT_CHARS, IMPORT_CHAT_MAX } from "../../../contracts/src/index.ts";
import { holdsSecret } from "../bot-memory.ts";
import { tidyWords } from "../plain-words.ts";

export type ChatLine = { who: "you" | "bot"; text: string; at: number };
export type FoundChat = { title: string; lines: ChatLine[] };

/** The longest one message may be, and how the last ones are cut for the review. */
const LINE_MAX = 20_000;
const SHOWN = 6;
const SHOWN_CHARS = 600;

/** A conversation made to fit, and what of it stayed behind. Undefined when nothing of it is left. */
export function chatFits(c: FoundChat): { lines: ChatLine[]; shown: ImportChat; left: string[] } | undefined {
  const lines: ChatLine[] = [];
  let chars = 0;
  let keys = 0;
  let older = 0;
  // From the newest back, so what doesn't fit is the start of it.
  for (let i = c.lines.length - 1; i >= 0; i--) {
    const one = c.lines[i];
    if (lines.length >= IMPORT_CHAT_MAX || chars + Math.min(one.text.length, LINE_MAX) > IMPORT_CHAT_CHARS) {
      older = i + 1;
      break;
    }
    const text = tidyWords(one.text.length > LINE_MAX ? `${one.text.slice(0, LINE_MAX - 1)}…` : one.text).trim();
    if (!text) continue;
    if (holdsSecret(text)) {
      keys++;
      continue;
    }
    chars += text.length;
    lines.unshift({ ...one, text });
  }
  if (!lines.length) return undefined;
  const title = tidyWords(c.title).replace(/\s+/g, " ").trim().slice(0, 80);
  return {
    lines,
    shown: { title: title && !holdsSecret(title) ? title : "", at: lines.at(-1)!.at, messages: lines.length, last: lines.slice(-SHOWN).map((l) => ({ who: l.who, text: l.text.length > SHOWN_CHARS ? `${l.text.slice(0, SHOWN_CHARS - 1).trimEnd()}…` : l.text })) },
    left: [...(older ? [`Its chat is long, so the ${older.toLocaleString("en-US")} oldest messages stayed behind.`] : []), ...(keys ? [`${keys} ${keys === 1 ? "message" : "messages"} of its chat that ${keys === 1 ? "held" : "hold"} a key or a password ${keys === 1 ? "was" : "were"} left out.`] : [])],
  };
}

/** Those lines as the start of a bot's chat here, and how many turns they are. The first line says where they are from. */
export function chatItems(lines: ChatLine[], o: { from: string; agent: string; uid: (p: string) => string }): { items: Item[]; turns: number } {
  const items: Item[] = [];
  let turn = 0;
  let marked = 0;
  for (const l of lines) {
    if (l.who === "you" || !turn) turn++;
    if (!items.length) items.push({ kind: "notice", id: o.uid("it"), turn, at: l.at, text: `This conversation came from ${o.from}. It goes on here from its last message.` });
    if (l.who === "you") {
      items.push({ kind: "user", id: o.uid("it"), turn, at: l.at, text: l.text });
      continue;
    }
    if (marked !== turn) items.push({ kind: "turn", id: o.uid("it"), turn, at: l.at, agent: o.agent, model: o.agent.replace(/^@/, "").split(":").slice(1).join(":"), status: "done" });
    marked = turn;
    items.push({ kind: "text", id: o.uid("it"), turn, at: l.at, text: l.text, streaming: false });
  }
  return { items, turns: turn };
}
