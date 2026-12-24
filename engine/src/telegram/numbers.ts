/*
  Every number in a text, however it is written, as something that can be compared: "Rp 85.000", "85rb", "85,000" and "delapan puluh
  lima ribu" are one amount, "8820011", "88-200-11", "８８２００１１" and "delapan delapan dua nol nol satu satu" one run of digits. A reply to
  a customer may only say numbers its knowledge has (checks.ts), and a stranger will try to get one past that written another way.

  No model and no guesswork: what a number is can only be missed towards asking the person, never towards letting it by. Where two
  readings are possible, both sides are read by the same rules.
*/
import { plainWords } from "../plain-words.ts";

/**
  A text being rewritten step by step, with where each of its characters came from (`at`), so what is found is shown word for word. The
  knowledge and a customer's words are only looked through: they go without it, which is many times quicker.
*/
export type Mapped = { s: string; at?: number[]; src: string };
const mapped = (src: string, map: boolean): Mapped => ({ s: src, src, ...(map ? { at: Array.from({ length: src.length + 1 }, (_, i) => i) } : {}) });
/** Replaces in it; what goes in comes from where the replaced part stood. */
export function swap(m: Mapped, re: RegExp, by: (...m: string[]) => string): Mapped {
  const was = m.at;
  if (!was) return { s: m.s.replace(re, (...x) => by(...(x.slice(0, x.findIndex((y) => typeof y === "number")) as string[]))), src: m.src };
  let s = "";
  const at: number[] = [];
  let i = 0;
  const copy = (to: number) => {
    s += m.s.slice(i, to);
    for (; i < to; i++) at.push(was[i]);
  };
  for (const x of m.s.matchAll(re)) {
    if (!x[0]) continue;
    copy(x.index);
    const put = by(...(x as unknown as string[]));
    s += put;
    for (let k = 0; k < put.length; k++) at.push(was[x.index]);
    i = x.index + x[0].length;
  }
  copy(m.s.length);
  at.push(was[m.s.length]);
  return { s, at, src: m.src };
}
/** What stood there in the text as it was written: all of a piece that was rewritten, where only some of what it became is meant. */
export function rawOf(m: Mapped, from: number, to: number) {
  if (!m.at) return m.s.slice(from, to).trim();
  let end = to;
  while (end < m.s.length && m.at[end] <= m.at[from]) end++;
  return m.src.slice(m.at[from], m.at[end]).trim();
}

/* Digits of every script and shape. */

/** What a digit of any script comes to, as last worked out. */
const digits = new Map<string, string>();
function digitOf(c: string): string {
  const had = digits.get(c);
  if (had !== undefined) return had;
  const cp = c.codePointAt(0)!;
  let n = 0;
  // Each script's ten stand in a row from nought on.
  while (n < 9 && /\p{Nd}/u.test(String.fromCodePoint(cp - n - 1))) n++;
  digits.set(c, String(n));
  return String(n);
}
const inRow = (cp: number, from: number, first: number) => (cp >= from && cp <= from + 9 - first ? String(cp - from + first) : undefined);
/** Digits in a circle and the like, which the compatibility forms leave as they are. */
const SHAPED = /[\u24eb-\u24ff\u2776-\u2793]/g;
function shaped(c: string) {
  const cp = c.codePointAt(0)!;
  if (cp === 0x24ff) return "0";
  if (cp === 0x277f || cp === 0x2789 || cp === 0x2793 || cp === 0x24fe) return "10";
  return inRow(cp, 0x24f5, 1) ?? inRow(cp, 0x2776, 1) ?? inRow(cp, 0x2780, 1) ?? inRow(cp, 0x278a, 1) ?? (cp >= 0x24eb && cp <= 0x24f4 ? String(cp - 0x24eb + 11) : c);
}
const HAN: Record<string, string> = { "〇": "0", "零": "0", "一": "1", "壹": "1", "二": "2", "贰": "2", "貳": "2", "三": "3", "叁": "3", "四": "4", "肆": "4", "五": "5", "伍": "5", "六": "6", "陆": "6", "七": "7", "柒": "7", "八": "8", "捌": "8", "九": "9", "玖": "9" };

/* Numbers in words, English and Indonesian. */

const ONES: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  nol: 0, kosong: 0, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, lapan: 8, sembilan: 9,
};
const WHOLE: Record<string, number> = {
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  sepuluh: 10, sebelas: 11, seratus: 100, seribu: 1000, sejuta: 1_000_000,
  // Street words for sums of money.
  goceng: 5000, ceban: 10_000, noban: 20_000, goban: 50_000, seceng: 1000, noceng: 2000, cepek: 100, pekgo: 150, nopek: 200, gopek: 500, gocap: 50, jigo: 25,
  // And as they are said in Java and Sunda.
  sewu: 1000, rongewu: 2000, satus: 100, selawe: 25, seket: 50, sarebu: 1000, saratus: 100,
};
const TIMES: Record<string, number> = { puluh: 10, ratus: 100, hundred: 100, ribu: 1000, rebu: 1000, ceng: 1000, ewu: 1000, thousand: 1000, juta: 1_000_000, million: 1_000_000 };
const word = Object.keys({ ...ONES, ...WHOLE, ...TIMES, belas: 1 }).sort((a, b) => b.length - a.length).join("|");
/** Written as one: "delapanpuluh", "limaratus". */
const JOINED = new RegExp(`(?<![\\p{L}\\p{N}])(?:${word}){2,}(?![\\p{L}\\p{N}])`, "gu");
const WORDS = new RegExp(`(?<![\\p{L}\\p{N}])(?:${word})(?:(?:[^\\p{L}\\p{N}]{1,6}|\\s+(?:and|dan)\\s+)(?:${word}))*(?![\\p{L}\\p{N}])`, "gu");
const ONE_WORD = new RegExp(word, "gu");

/** The digits' names in the other languages a shop here is likeliest to meet, told only in a row of four: one of them alone is often another word. */
const OTHERS: Record<string, number> = Object.fromEntries(
  ["cero uno dos tres cuatro cinco seis siete ocho nueve", "zero um dois três quatro cinco seis sete oito nove", "zéro un deux trois quatre cinq six sept huit neuf", "null eins zwei drei vier fünf sechs sieben acht neun", "zero uno due tre quattro cinque sei sette otto nove", "nul een twee drie vier vijf zes zeven acht negen", "nol siji loro telu papat limo enem pitu wolu songo", "kosong satu dua tiga empat lima enam tujuh lapan sembilan"]
    .flatMap((l) => l.normalize("NFKD").replace(/\p{M}/gu, "").split(" ").map((x, i) => [x, i] as const)),
);
const other = Object.keys(OTHERS).sort((a, b) => b.length - a.length).join("|");
const OTHER_ROW = new RegExp(`(?<![\\p{L}\\p{N}])(?:${other})(?:[^\\p{L}\\p{N}]{1,6}(?:${other})){3,}(?![\\p{L}\\p{N}])`, "gu");

/** What number words in a row say: their digits one by one when they are only digits, else the number they make. Undefined for one small word alone, which is as often no number ("this one", "salah satu"). */
function said(all: string): string | undefined {
  const words = all.match(ONE_WORD) ?? [];
  const first = words[0] ?? "";
  // "85 ribu": the number before it is what is counted. With more behind it ("1 juta lima ratus ribu") that is a sum of its own.
  const more = first in TIMES && words.length > 1 ? said(words.slice(1).join(" ")) : undefined;
  if (more !== undefined) return `${first} ${more}`;
  if (!first || first in TIMES || first === "belas") return undefined;
  if (words.every((w) => w in ONES)) return words.length > 1 ? words.map((w) => ONES[w]).join(" ") : undefined;
  let total = 0;
  let part = 0;
  // Every thousand and million closes what came before it; anything else adds up. A row that makes no number reads as its largest, and is asked about.
  for (const w of words) {
    if (w in ONES) part += ONES[w];
    else if (w === "belas") part += 10;
    else if (w in WHOLE) part += WHOLE[w];
    else if (TIMES[w] >= 1000) {
      total += (part || 1) * TIMES[w];
      part = 0;
    } else part = Math.floor(part / (TIMES[w] * 10)) * TIMES[w] * 10 + (part % (TIMES[w] * 10) || 1) * TIMES[w];
  }
  return String(total + part);
}

/** What is counted, as one word for each: a reply's "3 hari" stands on "3 days". */
const UNITS: [string, string][] = [
  ["day", "(?:business |working |calendar )?days?|hari(?: kerja)?|dias?|jours?|tage?n?|dage?n?"],
  ["hour", "hours?|hrs?|jam|h|horas?|heures?|stunden?|uur"],
  ["minute", "minutes?|mins?|menit|minutos?|minuten?"],
  ["week", "weeks?|minggu|pekan|semanas?|semaines?|wochen?|weken"],
  ["month", "months?|bulan|mes(?:es)?|mois|monate?n?|maanden?"],
  ["year", "years?|tahun|anos?|ans?|jahre?n?|jaar"],
];
const unitAt = UNITS.map(([name, re]) => [name, new RegExp(`^[\\s-]{0,2}(?:${re})(?![\\p{L}])`, "u")] as const);
const HOURS: Record<string, number> = { minute: 1 / 60, hour: 1, day: 24, week: 168, month: 720, year: 8760 };
const ANY_UNIT = UNITS.map(([, re]) => re).join("|");
const CUR_BEFORE: [string, RegExp][] = [
  ["idr", /(?:(?<!\p{L})(?:rp|idr|rupiah))[.:\s]{0,3}$/u],
  ["sgd", /(?:s\$|sgd)\s?$/],
  ["usd", /(?:us\$|usd|\$)\s?$/],
  ["eur", /(?:€|eur)\s?$/],
  ["gbp", /(?:£|gbp)\s?$/],
  ["jpy", /(?:¥|jpy)\s?$/],
  ["myr", /(?:(?<!\p{L})rm|myr)\s?$/u],
];
const CUR_AFTER: [string, RegExp][] = [
  // In "isi 3 Rp150.000" it is the next sum's.
  ["idr", /^\s?(?:rp|idr|rupiah|perak)(?!\p{L}|[.:\s]{0,3}\d)/u],
  ["usd", /^\s?(?:usd|\$|us dollars?|dollars?|dolar|bucks?)(?!\p{L})/u],
  ["eur", /^\s?(?:€|eur|euros?)(?!\p{L})/u],
  ["gbp", /^\s?(?:£|gbp|pounds?)(?!\p{L})/u],
  ["myr", /^\s?(?:myr|ringgit)(?!\p{L})/u],
  ["sgd", /^\s?sgd(?!\p{L})/u],
];
const TIMES_AFTER: [number, RegExp][] = [
  [1000, /^\s?(?:rb(?:an|u)?|ribu(?:an)?|rebu|k|thousand)(?!\p{L})/u],
  [1_000_000, /^\s?(?:jt(?:an)?|juta(?:an)?|mio|million)(?!\p{L})/u],
  [100, /^\s?(?:ratus(?:an)?|hundred)(?!\p{L})/u],
  [10, /^\s?puluh(?:an)?(?!\p{L})/u],
];
/** A size, a weight or a number of things, and what stands before one: no price stands on it. */
const COUNT_AFTER = /^\s?(?:cm|mm|ml|cl|l|liter|kg|g|gr|grams?|gram|pcs|pc|pieces?|buah|biji|x|left|tersisa|sisa)(?!\p{L})/u;
const COUNT_BEFORE = /(?<!\p{L})(?:stock|stok|size|ukuran|qty|jumlah|isi|sisa|no|nomor|number|#)[\s.:]{0,3}$/u;
const STREET_BEFORE = /(?<!\p{L})(?:jl|jln|jalan|gang|gg|blok|komplek|street|st|road|rd|avenue|ave|rue|calle|rua|strasse|straat)(?!\p{L})\.?\s(?:[\p{L}.]{1,20}\s){0,4}(?:no\.?\s)?$/u;
/** Words of when a shop is open, before a number that says no more than "9". */
const OPENING = /(?<!\p{L})(?:open(?:s|ing|ed)?|close[sd]?|closing|buka|tutup|hours|ouverts?|ouvertes?|ouvre|ferme(?:e|s|ons)?|abiertos?|abre|abrimos|cierra|cerramos|aberto|fecha|geoffnet|offen|schliesst|geopend|sluit|aperto|apre|chiude|acik)(?!\p{L})([^;\n]{0,44})$/u;
const FILLER = /^(?:[\s\d:.h–-]|from|at|to|until|till|between|and|jam|pukul|pkl|dari|sampai|s\/d|hingga|jusqu'?|de|a|von|bis|uhr|van|tot|das|as|dan)*$/u;

const HAN_ROW = /[〇零一壹二贰貳三叁四肆五伍六陆七柒八捌九玖](?:[\s.\-]?[〇零一壹二贰貳三叁四肆五伍六陆七柒八捌九玖]){2,}/gu;
/** A letter that passes for a digit, among digits. Looked for in short pieces only: no number is longer. */
const LETTERED = /(?<![\p{L}\p{N}|])[0-9oil|sbz]{2,40}(?![\p{L}\p{N}|])/gu;
const LETTER: Record<string, string> = { o: "0", i: "1", l: "1", "|": "1", s: "5", b: "8", z: "2" };
const small = Object.keys(ONES).join("|");
const STUCK = new RegExp(`(?<!\\p{L})(rp|idr|usd)(?=(?:${word}))`, "gu");
/** "Sejutaan", "dua ratusan ribu", "85an ribu": about as much, told as the sum itself. With no number before it, "ratusan ribu", it is the least it can be. */
const ABOUT = new RegExp(`(?<![\\p{L}\\p{N}])((?:${word}|\\d[\\d.,]{0,11})[\\s-]?)?(se)?(juta|ribu|ratus|puluh|belas)an(?!\\p{L})`, "gu");
const ABOUT_DIGITS = /(?<=\d)[\s-]?an(?=\s?(?:rb|ribu|rebu|k|jt|juta)(?!\p{L}))/gu;
/** "Setengah juta", "dua setengah juta", "sejuta setengah": half of the sum on top. */
const HALVES = new RegExp(`(?<![\\p{L}\\p{N}.,])(?:(${small}|\\d{1,3})\\s)?setengah\\s?(juta|jt|ribu|rb|ratus)(?!\\p{L})`, "gu");
const AND_HALF = new RegExp(`(?<![\\p{L}\\p{N}.,])(?:se|(${small}|\\d{1,3})\\s?)(juta|jt)\\ssetengah(?!\\p{L})`, "gu");
/** "Setengah jam", "dua setengah hari". */
const HALF_TIME = new RegExp(`(?<![\\p{L}\\p{N}.,])(?:(${small}|\\d{1,2})\\s)?setengah\\s(?=(?:jam|hari|bulan|tahun)(?!\\p{L}))`, "gu");
const HALF_OF: Record<string, number> = { juta: 1_000_000, jt: 1_000_000, ribu: 1000, rb: 1000, ratus: 100 };
const andHalf = (n: string | undefined, of: string, none: number) => String(((n === undefined ? none : (ONES[n] ?? Number(n))) + 0.5) * HALF_OF[of]);
/** "1 juta 500 ribu", "1jt500", "1jt5", "85 ribu 500": one sum said in two pieces. What is weighed or counted after it is another thing: "15 ribu 250 ml". */
const NO_MORE = "(?![\\p{L}\\p{N}]|[.,:-]\\d|\\s?(?:cm|mm|ml|cl|l|liter|kg|g|gr|grams?|pcs|pc|buah|biji|x|watt|orang|hari|jam|menit|minggu|bulan|tahun|days?|hours?|pieces?)(?!\\p{L}))";
const MILLIONS = new RegExp(`(?<![\\p{L}\\p{N}.,])(\\d{1,3})\\s?(?:juta|jt)(?:\\s?(\\d{1,3})\\s?(?:ribu|rebu|rb|k)|(\\d{1,3})|\\s(\\d{3})|\\s(\\d{4,6}))${NO_MORE}`, "gu");
const THOUSANDS = new RegExp(`(?<![\\p{L}\\p{N}.,])(\\d{1,3})\\s?(?:ribu|rebu|rb)\\s(\\d{3})${NO_MORE}`, "gu");
/** "Jam delapan", "setengah delapan malam", "nine pm": an hour told by its name, and the half before it. */
const HOUR = new RegExp(`(?<=(?<!\\p{L})(?:jam|pukul|pkl)\\.?\\s)(?:(setengah)\\s)?(${small}|\\d{1,2})(?![\\p{L}\\p{N}]|[.:]\\d)|(?<![\\p{L}\\p{N}])(?:(setengah)\\s(${small}|\\d{1,2})|(${small}))(?=\\s(?:pagi|siang|sore|subuh|am|pm|a\\.m|p\\.m|o'clock|in the (?:morning|afternoon|evening))(?!\\p{L}))|(?<![\\p{L}\\p{N}])(?:(setengah)\\s(${small}|\\d{1,2})|(enam|tujuh|delapan|lapan|sembilan))(?=\\smal[ae]m(?!\\p{L}))|(?<=(?<!\\p{L})(?:open|opens|close|closes|closed|hours)[^.!?\\n]{0,40}\\s(?:from|until|till|to|at)\\s)(${small})(?!\\p{L})`, "gu");
const hourOf = (half: string | undefined, n: string) => ((h) => (half ? `${h === 1 ? 12 : h - 1}.30` : String(h)))(ONES[n] ?? Number(n));
const TWICE = new RegExp(`(?<!\\p{L})(double|triple|dobel)\\s(${small}|\\d)(?![\\p{L}\\p{N}])`, "gu");
const OTHER_WORD = new RegExp(other, "gu");
const COUNTED = new RegExp(`(?<![\\p{L}\\p{N}])(?:${small})(?=[\\s-]{1,2}(?:${ANY_UNIT}|persen|percent|rupiah|dollars?|dolar|to\\s|sampai\\s|-)(?![\\p{L}]))`, "gu");
const A_UNIT = new RegExp(`(?<![\\p{L}])(?:a|an|se)[\\s-]?(?=(?:${ANY_UNIT.replace("|h|", "|")})(?!\\p{L}))`, "gu");

/** The text as numbers are read from it: nothing hidden, one kind of digit, number words as digits, small letters. `map`: what is found in it is shown. */
export function readable(text: string, map = true): Mapped {
  let m = mapped(plainWords(text).replace(/[\ufe0f\u20e3]/g, ""), map);
  if (/[^\u0000-\u007f]/.test(m.s)) {
    // Compatibility forms character by character, so each keeps its place: full-width, bold, raised, in a circle. Marks over and through a digit go.
    m = map ? swap(m, /[^\u0000-\u007f]/gu, (c) => c.normalize("NFKD").replace(/\p{M}/gu, "")) : { s: m.s.normalize("NFKD").replace(/\p{M}/gu, ""), src: m.src };
    m = swap(m, /(?![0-9])\p{Nd}/gu, digitOf);
    m = swap(m, SHAPED, shaped);
    // Fraction and other slashes, and the marks that stand for a full stop elsewhere.
    m = swap(m, /[\u2044\u2215]/g, () => "/");
    m = swap(m, /[\u3002\uff61\u0589\u06d4]/g, () => ".");
    m = swap(m, HAN_ROW, (all) => [...all].map((c) => HAN[c] ?? "").join(""));
  }
  m = map ? swap(m, /[\p{Lu}\p{Lt}]/gu, (c) => c.toLowerCase()) : { s: m.s.toLowerCase(), src: m.src };
  m = swap(m, LETTERED, (all) => (/[oil|sbz]/.test(all) && /\d.*\d/.test(all) ? [...all].map((c) => LETTER[c] ?? c).join("") : all));
  // "Rptujuh puluh ribu": the sign of the money stuck to the words.
  m = swap(m, STUCK, (c) => `${c} `);
  m = swap(m, /(?<!\p{L})pek go(?!\p{L})/gu, () => "pekgo");
  m = swap(m, ABOUT, (_all, n: string | undefined, one: string | undefined, of) => `${n ?? ""}${one ?? (n ? "" : "se")}${of}`);
  m = swap(m, ABOUT_DIGITS, () => "");
  m = swap(m, AND_HALF, (_all, n: string | undefined, of) => andHalf(n, of, 1));
  m = swap(m, HALVES, (_all, n: string | undefined, of) => andHalf(n, of, 0));
  m = swap(m, HALF_TIME, (_all, n: string | undefined) => `${(n === undefined ? 0 : (ONES[n] ?? Number(n))) + 0.5} `);
  m = swap(m, JOINED, (all) => (all.match(ONE_WORD) ?? []).join(" "));
  m = swap(m, TWICE, (_all, n, d) => Array(n === "triple" ? 3 : 2).fill(d).join(" "));
  m = swap(m, OTHER_ROW, (all) => (all.match(OTHER_WORD) ?? []).map((x) => OTHERS[x]).join(" "));
  m = swap(m, WORDS, (all) => said(all) ?? all);
  m = swap(m, MILLIONS, (_all, n, k?: string, stuck?: string, three?: string, rest?: string) => String(Number(n) * 1_000_000 + (stuck ? Number(stuck.padEnd(3, "0")) * 1000 : rest ? Number(rest) : Number(three ?? k) * 1000)));
  m = swap(m, THOUSANDS, (_all, n, rest) => String(Number(n) * 1000 + Number(rest)));
  m = swap(m, HOUR, (_all, ...x) => ((l) => hourOf(l.find((y) => y === "setengah"), l.find((y) => y !== "setengah")!))(x.filter((y): y is string => y !== undefined)));
  // One small word is a number where something is counted with it: "dua hari", "two days", "five percent".
  m = swap(m, COUNTED, (w) => String(ONES[w]));
  m = swap(m, A_UNIT, () => "1 ");
  return m;
}

export type Num = {
  from: number;
  to: number;
  /** Where it starts and ends with its currency, its unit or the rest of its range, for showing it. */
  start: number;
  end: number;
  /** Its digits as they stand, and what they come to with "ribu" or "k". */
  digits: string;
  value: number;
  /** It has a part after a point ("850.00"): its digits in a row are no number of their own. */
  dec?: true;
  cur?: string;
  /** "ribu", "k", "juta": it is a sum, whatever stands before it. */
  sum?: true;
  pct?: true;
  /** A time of day, in minutes; `half`: said without morning or evening. */
  clock?: number;
  half?: true;
  unit?: string;
  /** What else it is: a number in a street, or of things or a size. */
  as?: "street" | "count";
};
const ONE = /(\d{1,3}(?:([.,'’])\d{3})(?:\2\d{3})*(?:(?!\2)[.,]\d{1,2})?(?!\d)|\d+[.,]\d{1,2}(?![.,]?\d)|\d+)/g;
/** The second number of "2 to 3 days", and what stands after it. */
const RANGE = /^(\s{0,2}(?:-|–|—|to|sampai|s\/d|hingga|or|atau|a|à|al|bis|oder|ou|o|y|tot|até)\s{0,2}\d+(?:[.,]\d)?)(.*)$/s;
const AFTERNOON = /^\s?(?:p\.?m\.?|sore|malam|malem|mlm)(?!\p{L})/u;
const MORNING = /^\s?(?:a\.?m\.?|pagi|pg|subuh)(?!\p{L})/u;
const NOON = /^\s?siang(?!\p{L})/u;
const PCT = /^\s?(?:%|percent|per cent|persen|pct)/;

/** Whether a small number after these words is an hour a shop opens or closes at: nothing but the way to it stands between, or no new part of the sentence. */
function opens(before: string): boolean {
  const x = OPENING.exec(before);
  if (!x) return false;
  if (/\.(?!\d)/.test(x[1])) return false;
  const at = x[1].lastIndexOf(",");
  return at < 0 || FILLER.test(x[1].slice(at + 1));
}

/** The numbers of a text made readable, in their order. Each is looked at with the few words beside it only, so a text of nothing but numbers takes time in step with its length. */
export function numbersIn(s: string): Num[] {
  const out: Num[] = [];
  let clockTo = -1;
  for (const x of s.matchAll(ONE)) {
    const from = x.index;
    // A clock's minutes were read with it.
    if (from < clockTo) continue;
    let to = from + x[0].length;
    const short = /^\d{1,2}$/.test(x[0]);
    // Only a letter, a sign or a space beside it can say more of it.
    const prev = s.charCodeAt(from - 1);
    const lone = from === 0 || prev === 10 || prev === 44 || prev === 59;
    const before = lone ? "" : s.slice(Math.max(0, from - 16), from);
    let after = s.slice(to, to + 40);
    const grouped = x[2] !== undefined;
    const last = /[.,](\d{1,2})$/.exec(x[0]);
    const whole = last ? x[0].slice(0, -last[0].length) : x[0];
    let value = Number(whole.replace(/\D/g, "")) + (last ? Number(`0.${last[1]}`) : 0);
    const n: Num = { from, to, start: from, end: to, digits: x[0].replace(/\D/g, ""), value, ...(last ? { dec: true as const } : {}) };
    // 09.00 and 17:30, and "9 pagi", "5 pm", "jam 9".
    const time = /^(\d{1,2})[.](\d{2})$/.exec(x[0]) ?? (short && s[to] === ":" ? /^(\d{1,2})[:](\d{2})(?!\d)/.exec(s.slice(from, from + 6)) : null);
    if (time && !grouped && Number(time[1]) < 25 && Number(time[2]) < 60) {
      const end = from + time[0].length;
      const rest = s.slice(end, end + 10);
      const sure = time[0].includes(":") || /(?:jam|pukul|pkl|at|from|until|till|sampai|dari|-|–|to|open|buka|tutup|close[sd]?)\.?\s{0,2}$/.test(before) || AFTERNOON.test(rest) || MORNING.test(rest) || NOON.test(rest) || /^\s?(?:wib|wita|wit)(?!\p{L})/u.test(rest) || /^\s{0,2}(?:-|–|to|sampai|s\/d)\s{0,2}\d/.test(rest);
      if (sure) {
        n.to = n.end = to = clockTo = end;
        n.digits = time[0].replace(/\D/g, "");
        const h = Number(time[1]) % 24;
        n.clock = (AFTERNOON.test(rest) && h < 12 ? h + 12 : NOON.test(rest) && h < 6 ? h + 12 : h) * 60 + Number(time[2]);
        n.value = Number(time[1]) + Number(time[2]) / 100;
        delete n.dec;
      }
    }
    if (n.clock === undefined && short && Number(x[0]) < 25) {
      const h = Number(x[0]) % 24;
      const say = [AFTERNOON, MORNING, NOON].find((re) => re.test(after));
      if (say) {
        n.clock = (say === AFTERNOON ? (h < 12 ? h + 12 : h) : say === MORNING ? (h === 12 ? 0 : h) : h < 6 ? h + 12 : h) * 60;
        n.end = to + say.exec(after)![0].length;
      } else if (/(?:jam|pukul|pkl)\.?\s{0,2}$/.test(before)) {
        n.clock = h * 60;
        n.half = true;
        n.start = from - /(?:jam|pukul|pkl)\.?\s{0,2}$/.exec(before)![0].length;
      }
    }
    if (n.clock === undefined) {
      const beside = after !== "" && /^\s?[\p{L}%$€£–—-]/u.test(after);
      const times = beside ? TIMES_AFTER.find(([, re]) => re.test(after)) : undefined;
      if (times) {
        const len = times[1].exec(after)![0].length;
        value *= times[0];
        n.to = n.end = to += len;
        n.sum = true;
        after = s.slice(to, to + 40);
      }
      n.value = Math.round(value * 100) / 100;
      const cur = before ? CUR_BEFORE.find(([, re]) => re.test(before)) : undefined;
      if (cur) {
        n.cur = cur[0];
        n.start = from - cur[1].exec(before)![0].length;
      } else if (beside) {
        const next = CUR_AFTER.find(([, re]) => re.test(after));
        if (next) {
          n.cur = next[0];
          n.end = to + next[1].exec(after)![0].length;
        }
      }
      const pct = beside ? PCT.exec(after) : null;
      if (pct) {
        n.pct = true;
        n.end = to + pct[0].length;
      } else if (beside && !n.sum && !n.cur && n.digits.length < 6) {
        const unit = unitAt.find(([, re]) => re.test(after));
        // The first of "2 to 3 days" and "2-3 hari" counts days as well.
        const second = unit ? undefined : RANGE.exec(after);
        const range = unit ?? (second ? unitAt.find(([, re]) => re.test(second[2])) : undefined);
        if (range) {
          n.unit = range[0];
          n.end = to + (second ? second[1].length + range[1].exec(second[2])![0].length : range[1].exec(after)![0].length);
        } else if (COUNT_AFTER.test(after)) n.as = "count";
      }
      if (!n.unit && !n.cur && !n.sum && !n.pct && !n.as && before) {
        if (COUNT_BEFORE.test(before)) n.as = "count";
        const far = n.digits.length <= 4 ? s.slice(Math.max(0, from - 60), from) : "";
        if (far && STREET_BEFORE.test(far)) n.as = "street";
        else if (short && n.value < 25 && opens(far)) {
          n.clock = (n.value % 24) * 60;
          n.half = true;
          delete n.as;
        }
      }
      // "9 h à 17 h": an hour of the day as well as a number of hours.
      if (n.unit === "hour" && short && n.value < 25 && /^\s?h(?!\p{L})/u.test(after)) n.clock = (n.value % 24) * 60;
    }
    out.push(n);
  }
  return out;
}

/** What may stand between the parts of one long number: spaces, dots, dashes, a sign or a picture, never a word. */
const TIGHT = /^[^\p{L}\p{N},;:!?%€$£¥\n]{0,4}$/u;
/** Between digits given one or two at a time, even a comma, a line or a letter. */
const LOOSE = /^[^\p{L}\p{N}%€$£¥]{0,6}(?:\p{L}{1,2}|and|dan|then|lalu|terus|trus)?[^\p{L}\p{N}%€$£¥]{0,6}$/u;
/** Rows of numbers that may be one long one, each with the numbers in it. */
export function chainsIn(s: string, nums: readonly Num[]): Num[][] {
  const row = (ok: (a: Num, b: Num) => boolean) => {
    const out: Num[][] = [];
    for (const n of nums) {
      const last = out.at(-1);
      if (last && ok(last.at(-1)!, n)) last.push(n);
      else out.push([n]);
    }
    return out;
  };
  // Further apart than this nothing joins them.
  const between = (a: Num, b: Num) => (b.from - a.to > 16 ? "far away" : s.slice(a.to, b.from));
  const long = (l: Num[]) => l.length > 1 && l.reduce((n, x) => n + x.digits.length, 0) >= 5;
  return [
    ...row((a, b) => TIGHT.test(between(a, b))).filter(long),
    ...row((a, b) => a.digits.length <= 2 && b.digits.length <= 2 && LOOSE.test(between(a, b))).filter((l) => l.length >= 4),
  ];
}

/** A small number of things: "isi 6". */
const isFew = (n: Num) => n.as === "count" && n.digits.length <= 2;
const bare = (n: Num) => n.cur === undefined && n.unit === undefined && n.clock === undefined && !n.sum && !n.pct;
/** What a text's numbers come to, to look others up in: sums and plain numbers by the currency they were given in ("" with none), runs of digits, and by themselves shares, hours of the day, lengths of time, street numbers and counts. */
export type Numbers = { values: Map<number, Set<string>>; money: Set<string>; runs: Set<string>; pct: Set<number>; clocks: Set<number>; hours: Set<number>; street: Set<number>; count: Set<number> };
/** A phone number without its country's or its own nought in front, so 0812… and +62 812… are one. */
export const phoneKey = (digits: string) => (digits.length >= 9 ? digits.replace(/^(?:0062|62|0)/, "~") : digits);
/** No number people give is longer: a row past it is looked up as the pieces it is made of. */
const RUN_MAX = 64;
const joined = (c: readonly Num[]) => (c.length > RUN_MAX ? "" : c.map((n) => n.digits).join(""));
const hoursOf = (n: Num) => Math.round(n.value * HOURS[n.unit!] * 100) / 100;
export function numbersOf(text: string): Numbers {
  const { s } = readable(text, false);
  const nums = numbersIn(s);
  const out: Numbers = { values: new Map(), money: new Set(), runs: new Set(), pct: new Set(), clocks: new Set(), hours: new Set(), street: new Set(), count: new Set() };
  const run = (d: string) => void (d && d.length <= RUN_MAX && (out.runs.add(d), out.runs.add(phoneKey(d))));
  const chains = chainsIn(s, nums);
  // A piece of an account or a phone number is no number by itself: "111-222" out of 111-222-333 stands on nothing.
  const pieces = new Set<Num>();
  for (const c of chains) {
    run(joined(c));
    // "Isi 6 48.000" is how many are in it and what it costs.
    if (c.every(bare) && !(c.length === 2 && isFew(c[0]) && /^\d{1,3}(?:[.,]\d{3})+$/.test(s.slice(c[1].from, c[1].to)))) for (const n of c) pieces.add(n);
  }
  for (const n of nums) {
    if (pieces.has(n)) continue;
    if (n.clock !== undefined) out.clocks.add(n.clock);
    if (n.unit) out.hours.add(hoursOf(n));
    if (n.pct) out.pct.add(n.value);
    if (n.as) out[n.as].add(n.value);
    // Each stands for its own kind alone: "open to 17" is no price of 17, "2 to 3 days" no "2 cups", a street's 12 no sum.
    if (n.pct || n.unit || n.as || n.clock !== undefined) continue;
    const cur = out.values.get(n.value) ?? new Set<string>();
    cur.add(n.cur ?? "");
    if (n.cur) out.money.add(n.cur);
    out.values.set(n.value, cur);
    if (n.digits.length >= 3 && !n.dec) run(n.digits);
    if (n.sum) run(String(n.value));
  }
  return out;
}

/** Whether a number of a reply is one its knowledge has, in the same sense. */
export function stands(n: Num, k: Numbers): boolean {
  if (n.pct) return k.pct.has(n.value);
  if (n.clock !== undefined && (k.clocks.has(n.clock) || (n.half && n.clock <= 720 && k.clocks.has(n.clock + 720)))) return true;
  if (n.unit) return k.hours.has(hoursOf(n));
  if (n.clock !== undefined) return false;
  if (n.as && k[n.as].has(n.value)) return true;
  const curs = k.values.get(n.value);
  // A plain number of a price list is a sum in the one currency the list speaks of, or in any where it names none.
  if (curs && (!n.cur || curs.has(n.cur) || (curs.has("") && (!k.money.size || (k.money.size === 1 && k.money.has(n.cur) && n.value >= 1000))))) return true;
  if (n.cur || n.sum || n.dec) return false;
  return n.digits.length >= 5 && (k.runs.has(n.digits) || k.runs.has(phoneKey(n.digits)));
}
/** Whether a row of numbers is one number the knowledge has. */
export function wholeStands(c: readonly Num[], k: Numbers): boolean {
  const all = joined(c);
  return all !== "" && (k.runs.has(all) || k.runs.has(phoneKey(all)) || k.values.has(Number(all)));
}
/** The numbers of a text its knowledge doesn't have, a row of them as one, each with its currency or unit, in their order. */
export function strays(m: Mapped, k: Numbers): { raw: string; n: Num }[] {
  const nums = numbersIn(m.s);
  const chains = chainsIn(m.s, nums);
  const whole = new Set(chains.filter((c) => wholeStands(c, k)).flat());
  const out: { from: number; to: number; n: Num }[] = [];
  // Only numbers that each stand by themselves may be next to each other: single digits in a row never do, but for how many are in it ("isi 6 48rb").
  for (const c of chains) if (!c.every((n) => whole.has(n) || ((n.digits.length >= 3 || !bare(n) || isFew(n)) && stands(n, k)))) out.push({ from: c[0].start, to: c.at(-1)!.end, n: c[0] });
  for (const n of nums) if (!whole.has(n) && !stands(n, k)) out.push({ from: n.start, to: n.end, n });
  // From the left, the longer first: what lies within one already told is told with it.
  out.sort((a, b) => a.from - b.from || b.to - a.to);
  const told: { raw: string; n: Num }[] = [];
  const said = new Set<string>();
  let end = -1;
  for (const x of out) {
    if (x.to <= end) continue;
    end = x.to;
    const raw = rawOf(m, x.from, x.to);
    if (raw && !said.has(raw)) told.push({ raw, n: x.n });
    said.add(raw);
  }
  return told;
}
