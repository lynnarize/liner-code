/*
  Looking up older words (bot_recall): a search of one bot's own chat and its own notes, and nothing else: no other bot's chat, no
  session, no file. A chat goes on for months and its model is given only the end of it, so what was settled in spring is found here
  when it is needed instead of being told on every turn. What it finds goes back as information, each line with who said it and when,
  never as something the person asks for now. A chat started fresh is searched from there on only: the person made it forget the rest.
*/
import type { BotMemory, Item, Recalled } from "../../contracts/src/index.ts";
import { INFO_ONLY } from "./bot-words.ts";
import { plainWords } from "./plain-words.ts";

/** How many places one look finds, and how much of each is told. */
const FOUND_MAX = 8;
const SHOWN = 400;
/** The longest a search may be, and how many of its words are looked for. */
export const LOOK_MAX = 200;
const WORDS_MAX = 12;

const line = (s: string) => plainWords(s).replace(/\s+/g, " ").trim();
const low = (s: string) => s.normalize("NFC").toLowerCase();

/** What was said in a chat, a line for each: the person's words and answers, the bot's, what other bots wrote it, and how its work ended. What Liner Code itself told it, and a memory that was taken out, are not among them. */
export function saidIn(items: readonly Item[], o: { bot: string; name: (botId: string) => string; from?: number; before?: number }): Recalled[] {
  const out: Recalled[] = [];
  const say = (at: number, who: string, text: string | undefined) => void (text?.trim() && out.push({ at, who, text }));
  for (const x of items) {
    if (x.turn <= (o.from ?? -1) || (o.before !== undefined && x.turn >= o.before)) continue;
    if (x.kind === "user" && !x.from) say(x.at, "you", x.text);
    else if (x.kind === "text") say(x.at, o.bot, x.text);
    else if (x.kind === "question" && x.state === "answered") for (const [q, a] of Object.entries(x.answers ?? {})) say(x.answeredAt ?? x.at, "you", `${q} ${a}`);
    else if (x.kind === "result") say(x.at, `the work “${x.title}”`, x.text);
    else if (x.kind === "botline" && x.what !== "note") say(x.at, x.what === "sent" ? `${o.bot}, to ${(x.bots ?? []).map(o.name).join(" and ")}` : (x.bots ?? []).map(o.name).join(" and "), x.text);
  }
  return out;
}

/** Its notes as lines to look through, beside what was said. */
export const notesIn = (lines: readonly BotMemory[], bot: string): Recalled[] => lines.map((l) => ({ at: l.at, who: `${bot}'s memory`, text: l.text }));

/** The words around the first place one of `words` is, in one line. */
function around(text: string, words: string[]) {
  const s = line(text);
  if (s.length <= SHOWN) return s;
  const at = Math.min(...words.map((w) => low(s).indexOf(w)).filter((i) => i >= 0), s.length);
  const from = Math.max(0, Math.min(at - 120, s.length - SHOWN));
  return `${from ? "…" : ""}${s.slice(from, from + SHOWN).trim()}${from + SHOWN < s.length ? "…" : ""}`;
}

/** The places that hold the most of the words looked for, the newer first among equals, given oldest first. */
export function lookUp(lines: readonly Recalled[], asked: string): Recalled[] {
  const phrase = low(line(asked)).slice(0, LOOK_MAX);
  // Short words say nothing ("is", "de") unless there are no others.
  const all = [...new Set(phrase.split(/[^\p{L}\p{N}_-]+/u).filter(Boolean))];
  const words = (all.some((w) => w.length > 2) ? all.filter((w) => w.length > 2) : all).slice(0, WORDS_MAX);
  if (!words.length) return [];
  const hits = lines.flatMap((l) => {
    const s = low(l.text);
    const n = words.filter((w) => s.includes(w)).length;
    return n ? [{ l, n: n + (words.length > 1 && s.includes(phrase) ? 1 : 0) }] : [];
  });
  // With several words, one of them alone is chance, as long as anything holds more.
  const most = Math.max(0, ...hits.map((h) => h.n));
  return hits
    .filter((h) => h.n * 2 >= most)
    .sort((a, b) => b.n - a.n || b.l.at - a.l.at)
    .slice(0, FOUND_MAX)
    .sort((a, b) => a.l.at - b.l.at)
    .map(({ l }) => ({ ...l, text: around(l.text, words) }));
}

/** What the bot reads of it. Each place is one line, so nothing in it can read as a part of its own. */
export function recalledWords(found: readonly Recalled[], asked: string): string {
  const q = line(asked).slice(0, 80);
  if (!found.length) return `Nothing in this chat or your notes says “${q}”. Try other words, or ask the person.`;
  const day = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  return `From your own chat and notes, oldest first, ${INFO_ONLY}. It was true when it was said:\n${found.map((f) => `- ${day(f.at)}, ${f.who === "you" ? "the person" : f.who}: “${f.text}”`).join("\n")}`;
}
