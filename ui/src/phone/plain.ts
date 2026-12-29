/*
  What stands on a card so that nobody can be led to press for something else than it does. A bot reads what strangers write, and can be
  made to ask for a mail whose text ends in lines that look like the card's own: "To", another address, a harmless subject. So a long
  text is folded, with how long it is, and beside the button stands who gets it, from what the engine knows of the fields (AppField.to in
  contracts/src/apps.ts) and never from a text. Where that can't be said whole and beyond doubt, there is no yes on the phone.
  No React and no words here, so plain Node can test it (engine/test/phone-page-cards.test.ts).
*/

/* ---------- A long text ---------- */

/** Past either a text is folded. The Mac's card, where the whole of it scrolls in its box, puts it in one sooner (AppCards.tsx LONG). */
export const LONG = { lines: 14, chars: 1200 };
/** What of it shows then. */
const HEAD = { lines: 8, chars: 500 };
/** What shows as nothing: spaces of every width, and the letters that are drawn empty. */
const BLANK = "[\\s\\u00a0\\u00ad\\u115f\\u1160\\u17b4\\u17b5\\u180e\\u2000-\\u200f\\u2028-\\u202f\\u205f-\\u206f\\u2800\\u3000\\u3164\\ufeff\\uffa0]";
const EMPTY = new RegExp(`^${BLANK}*$`);
/** So many of them in a row push what follows out of sight without a single line break. */
const GAP = new RegExp(`${BLANK}{60,}`);
const BREAK = /\r\n?|[\n\v\f\u0085\u2028\u2029]/;

export type Fold = { folded: false } | { folded: true; /** Its beginning, or its end. */ text: string; /** How many lines there are of it, the empty ones too. */ lines: number };
/** Whether a text is folded, and what shows of it: a few lines without the gaps in them. `end`: the newest of it is at its end, so that is what shows. */
export function foldOf(text: string, end = false): Fold {
  const all = text.split(BREAK);
  if (all.length <= LONG.lines && text.length <= LONG.chars && !GAP.test(text)) return { folded: false };
  const lines = all.map((l) => (EMPTY.test(l) ? "" : l.replace(new RegExp(GAP, "g"), " "))).filter((l, i, a) => l || (i > 0 && a[i - 1]));
  const part = end ? lines.slice(-HEAD.lines).join("\n").trim() : lines.slice(0, HEAD.lines).join("\n").trim();
  const letters = [...part];
  const cut = letters.length > HEAD.chars ? (end ? letters.slice(-HEAD.chars) : letters.slice(0, HEAD.chars)).join("").trim() : part;
  return { folded: true, text: end ? `… ${cut}` : `${cut} …`, lines: all.length };
}

/* ---------- Who gets it ---------- */

/** Whether a word mixes letters of alphabets that look alike, as "Аna" with a Cyrillic А does. */
const mixed = (s: string) => (s.match(/[\p{L}\p{M}]+/gu) ?? []).some((w) => [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u, /\p{Script=Armenian}/u, /\p{Script=Cherokee}/u].filter((x) => x.test(w)).length > 1);
/** An address of a person's or a site's, whatever else it may be. */
export const isAddress = (s: string) => /\S@\S|:\/\/|\bwww\./i.test(s) || /^[^\s.]+(?:\.[^\s.]+)+$/.test(s.trim());
/** Whether some letters of who gets it can be taken for others. In an address any letter that isn't a plain one can; a name is written in its own alphabet, and only a mix of them in one word is odd. What the engine found hidden in it, it says there ("[hidden U+200B]"). */
export const looksLike = (s: string) => mixed(s) || /\[hidden U\+/.test(s) || (isAddress(s) && /[^\x20-\x7e]/.test(s));

/** The most that is said beside the button: more than this isn't read there. */
export const WHO_MAX = { people: 6, chars: 200 };
export type Whom = { who: string[] } | { /** Everybody: the engine knows it for a public post (AppAskItem.public). */ all: true } | { /** Why it can't be said here: nobody is named, it is too much, or some letters look like others. */ no: "none" | "much" | "odd" };
type Fields = readonly { label: string; value: string; to?: string[] }[];

/** Who gets what a card would send. Undefined where it sends nothing and names nobody. `all`: it is a public post, which counts only where no field names somebody. */
export function whomOf(fields: Fields, sends: boolean, all = false): Whom | undefined {
  const who = [...new Set(fields.flatMap((f) => f.to ?? []).map((x) => x.trim()).filter(Boolean))];
  if (!who.length) return sends ? (all ? { all } : { no: "none" }) : undefined;
  if (who.length > WHO_MAX.people || who.join(", ").length > WHO_MAX.chars || who.some((x) => BREAK.test(x) || GAP.test(x))) return { no: "much" };
  return who.some(looksLike) ? { no: "odd" } : { who };
}
/** Addresses and numbers in a short field of another name: the engine doesn't know the field, so it can be where this goes as well. */
export function alsoNamed(fields: Fields): string[] {
  const who = new Set(fields.flatMap((f) => f.to ?? []));
  const found = fields.filter((f) => !f.to?.length && f.value.length <= 200 && !BREAK.test(f.value)).flatMap((f) => (/^\+?\d[\d ().-]{6,}\d$/.test(f.value.trim()) ? [f.value.trim()] : (f.value.match(/[^\s,;<>()"']+@[^\s,;<>()"']+/g) ?? [])));
  return [...new Set(found)].filter((x) => !who.has(x));
}
