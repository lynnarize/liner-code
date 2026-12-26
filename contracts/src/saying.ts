/*
  Liner's own words in the person's language, for text that is already whole: the engine writes its errors, notes and waits in English
  and keeps them so, and the window (ui/src/app/lang.ts), the phone and the system's notifications (engine/src/say.ts) say them in
  the language chosen. A sentence is looked up as it is, then by the patterns of those with gaps ("{0} can't be found"), whose gaps go
  over as they are: a name, a path, what a person wrote. No match, no change.

  Some gaps hold words of the engine's own ("{0} off: turn {1} on", of "Its routine is"). Which ones, for each gap of each sentence, was
  worked out from the code (ui/lang/gaps.ts, ui/lang/id/gaps.json), and only those are said in the language there: a project called "it" is
  nobody's to translate. A gap that can hold nothing else has to hold one of them, which also tells two sentences apart that read alike.

  The table is of the engine's own sentences alone (ui/lang/id/said.json lists them): the app's have patterns that would fit what
  anybody writes ("The {0}", "Run {0}"). Text that an agent or a person may have written as well is held to more (`written`).
*/

/** "{0} of {1}" → [0, " of ", 1]. */
export function split(text: string): (string | number)[] {
  const out: (string | number)[] = [];
  let at = 0;
  for (const m of text.matchAll(/\{(\d+)\}/g)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push(Number(m[1]));
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
/** The words with what is in the gaps, as a template writes it. */
export const fill = (parts: readonly (string | number)[], gaps: readonly unknown[]) => {
  let out = "";
  for (const p of parts) out += typeof p === "number" ? `${gaps[p] as string}` : p;
  return out;
};

/** Where a table keeps the words of its plurals, between bars. */
export const PLURALS = "\u0002";
/** Where it keeps what can stand in the gaps (`Gaps`, as JSON): it is read the first time a sentence with gaps is looked for. */
export const GAPS = "\u0003";

/** What can stand in one gap: the engine's own words, spelled as the dictionary has them ("{0} {1:file|files}"), and these marks. The same words with other words in their gaps are told apart by a number, "{0}: {1}~2". */
export type Slot = string[];
const plainKey = (key: string) => key.replace(/~\d+$/, "");
const hasGaps = (key: string) => /\{\d+[:}]/.test(key);
/** Anything else can stand there too, a name or what somebody wrote. A number written the English way ("4,000"). A clock's or a calendar's words ("Fri 18:02"). What an error says, or another whole sentence of the engine's: only where one can stand is one looked for, since a task called "Nothing changed." is somebody's. */
export const [ANY, NUMBER, TIME, ERROR] = ["*", "#", "@", "!"];
const MARKS = new Set([ANY, NUMBER, TIME, ERROR]);
/** In a field's list: not only the engine writes there. So a gap of its short sentences holds the engine's words, a name in one piece or a command, never more of a sentence ("Run the tests first?" is an agent's). */
export const OTHERS = "?";
const COMMAND = /^(?:npm|pnpm|yarn|bun|npx|bunx|node|deno|git|gh|glab|cargo|go|make|docker(?:-compose)?|kubectl|brew|pip3?|python3?|uv|ls|cat|curl|rm|rmdir|mkdir|mv|cp|ln|cd|chmod|chown|echo|grep|rg|sed|awk|wget|tar|unzip|ssh|scp|rsync|sudo|sh|bash|zsh|tsc|tsx|vite|vitest|jest|eslint|prettier|pytest|php|mvn|gradle|xcodebuild|flutter|psql|sqlite3|terraform|aws|gcloud|vercel|wrangler)(?: [\w:-]{1,20}){0,3}(?: [^\s"'`]*[-./:_=][^\s"'`]*){0,8}$/;
/** Several of them in one line, or one whose words went to a file or another: what stands between them is no word of a sentence's. */
const JOINED = /\s(?:&&|\|\|?|;|>>?|2>&1)(?:\s|$)|;\s/;
const isCommand = (words: string) => COMMAND.test(words) || (JOINED.test(words) && COMMAND.test(words.split(JOINED)[0]));
/** A name of a few words, each with a capital: "Claude Code". */
const PROPER = /^\p{Lu}[\p{L}\d.-]*(?: [\p{Lu}\d][\p{L}\d.-]*){1,3}$/u;
/** A name with somebody's words in brackets after it, "codex:gpt-5 (it was slow)", which a sentence of three words of its own can hold. */
const ASIDE = /^\S+ \([^()]*\)$/;
/** Of so many words of its own even such a sentence is sure, whatever its gap holds: "Search the web for {0}?". */
const SURE = 4;
/**
  `of`: a sentence's gaps, in order. `in`: those of the words that stand in one. `to`: such words in the table's language, by the sentence too where one says
  them its own way ("sentence\u0001words"). `near`: by a field the engine fills ("WakeRun.note"), its sentences that are too short to be looked for anywhere else,
  and those with only marks of their own ("{0}: {1}", which are under `ANY` too, for anywhere); `OTHERS` among them when an agent, a person or a file writes there too.
*/
export type Gaps = { of: Record<string, Slot[]>; in: Record<string, Slot[]>; to: Record<string, string>; near: Record<string, string[]> };

/** The same as `npm run words` keeps it beside the dictionary (ui/lang/id/gaps.json): the sentences by the file that has them, and nothing of any language. A sentence with only marks of its own says its file after an "@", under `near`. */
export type KeptGaps = { of: Record<string, Record<string, Slot[]>>; in: Record<string, Slot[]>; near: Record<string, string[]> };
/** Gaps with nothing but marks between them, "{0}: {1}": the same in every language, and known by what stands in them alone. */
const onlyMarks = (key: string) => !/\p{L}/u.test(key.replace(/\{\d+(?::[^{}]*)?\}/g, ""));
/** What a table carries of them. `to` gives a piece's words in the language, those of one file first when it is named; without any, a sentence isn't looked for and a gap's words stay as they are. */
export function gapsIn(kept: KeptGaps, to: (words: string, file?: string) => string | undefined): string {
  const out: Gaps = { of: {}, in: {}, to: {}, near: {} };
  const seen = new Set<string>();
  /** A gap as it is worth carrying: of one that can hold anything, only the words that change. */
  const carry = (slots: Slot[], file?: string, sentence?: string): Slot[] =>
    slots.map((slot) => {
      const open = slot.includes(ANY);
      return slot.filter((w) => {
        if (MARKS.has(w)) return true;
        const [own, theirs] = [to(plainKey(w)), file ? to(plainKey(w), file) : undefined];
        if (own !== undefined) out.to[w] = own;
        if (theirs !== undefined && theirs !== own) out.to[`${sentence}\u0001${w}`] = theirs;
        const inner = kept.in[w];
        // Once for each file, since one can say its words its own way.
        if (inner && !seen.has(`${file}\n${w}`)) {
          seen.add(`${file}\n${w}`);
          out.in[w] ??= [];
          const slots = carry(inner, file, w);
          if (!out.in[w].length) out.in[w] = slots;
        }
        return !open || own !== undefined || theirs !== undefined || Boolean(out.in[w]?.some((s) => s.some((x) => x.length > 1)));
      });
    });
  /** A gap of a sentence that two files have can hold what either puts there. */
  const both = (a: Slot = [], b: Slot = []): Slot => (a.length || b.length ? [...new Set([...a, ...b, ...(a.length && b.length ? [] : [ANY])])] : []);
  for (const [file, sentences] of Object.entries(kept.of))
    for (const [k, slots] of Object.entries(sentences)) {
      if (to(k) === undefined) continue;
      const [had, now] = [out.of[k], carry(slots, file, k)];
      out.of[k] = had ? now.map((s, i) => both(had[i], s)) : now;
    }
  for (const [field, list] of Object.entries(kept.near)) {
    // One with only marks of its own says whose it is: "{0} {1}~2 @contracts/src/doing.ts".
    const known = list.flatMap((k) => {
      const [, name = k, file] = /^(.*) @((?:engine|contracts)\/\S+)$/s.exec(k) ?? [];
      return file ? (carry([[name]], file), [name]) : k !== OTHERS && to(k) !== undefined ? [k] : [];
    });
    if (known.length) out.near[field] = [...(list.includes(OTHERS) ? [OTHERS] : []), ...known];
  }
  return JSON.stringify(out);
}

type Pattern = { key: string; size: number; own: number; /** Of its own words, those that tell whose they are. */ tells: number; parts: (string | number)[]; to: (string | number)[]; slots?: Slot[]; /** Its own words never change: a mark between two gaps. */ same?: true; /** One and the rest of a list ("{0}, {1}", "{0} and {1}"). */ list?: true; /** The gap of a title and a colon it begins with ("{0}: nothing for {1} minutes."). */ head?: number };
/** How many answers are remembered: the same few sentences are drawn again and again. */
const KEPT = 2000;
/** Words that say nothing by themselves of whose sentence it is: "{0} is in {1}" would fit anybody's. */
const SMALL = /^(?:a|an|the|and|or|of|to|in|on|is|are|for|with|it|its|as|at|by|not|no|from|has|have|was|were|be|can|will|this|that|you|your)$/i;
const WORD = /[A-Za-z][A-Za-z'’]+/g;
/** A word as a text is taken apart by them. */
const TOKEN = /[\p{L}\p{N}_'’]+/gu;
const tellsOf = (words: readonly string[]) => words.filter((w) => !SMALL.test(w)).length;
/** The whole words of a piece of a pattern, for finding the pattern by them: one that touches a gap may only be a part of a word there. */
const wholeWords = (parts: readonly (string | number)[]) =>
  parts.flatMap((p, i) => (typeof p !== "string" ? [] : [...p.matchAll(TOKEN)].filter((m) => (m.index > 0 || i === 0) && (m.index + m[0].length < p.length || i === parts.length - 1)).map((m) => m[0])));
/** The words a pattern has round its gaps, all of them English; none when they are only small ones. */
const wordsOf = (parts: readonly (string | number)[]) => {
  const words = parts.flatMap((p) => (typeof p === "string" ? (p.match(WORD) ?? []) : []));
  return words.some((w) => !SMALL.test(w)) ? words : [];
};
/** The fewest words of its own a sentence needs to be surely Liner's, those of its own in its gaps counted: one word and a gap would fit anybody's, and in text that may be an agent's only a long one is. */
const [LEAST, LEAST_WRITTEN] = [2, 8];
/** The computer the person sits at, where another's name could stand: never a name anybody gave. */
const HERE = /^[Tt]his (?:Mac|PC|computer|server)$/;
/** What English puts after a noun for many. */
const ENDING = /^(?:s|es|ies|y)$/;
/** The longest text a sentence is looked for in by what stands in its gaps alone. */
const LONG = 600;
/** How often the words after a gap are looked for further on, when what stood in it was none of its own. */
const TRIES = 24;
/** How many gaps are looked into inside one another: a list holds itself, and "{0} {1}" would be looked for in its own gap for ever. */
const DEEPEST = 6;
/** How often a pattern is tried on one text, what stands in its gaps included, before it is left as it came. The engine's longest notice takes some two thousand; only a text made to be slow comes near. */
const MOST = 12000;
/** The words of an engine's sentence that make it surely that one even with a long run of unknown words in a gap; with fewer, what stands there has to look like a name. */
const FIRM = 3;
/** The most words a name has. */
const NAME = 7;

const DAYS = { Mon: "Sen", Tue: "Sel", Wed: "Rab", Thu: "Kam", Fri: "Jum", Sat: "Sab", Sun: "Min", Monday: "Senin", Tuesday: "Selasa", Wednesday: "Rabu", Thursday: "Kamis", Friday: "Jumat", Saturday: "Sabtu", Sunday: "Minggu" } as Record<string, string>;
const MONTHS = { May: "Mei", Aug: "Agu", Oct: "Okt", Dec: "Des", January: "Januari", February: "Februari", March: "Maret", June: "Juni", July: "Juli", August: "Agustus", October: "Oktober", December: "Desember" } as Record<string, string>;
/** A clock's and a calendar's words as English writes them, in Indonesian: "1:05 pm" is "13.05", "Fri 18 Dec, 09:00" is "Jum 18 Des, 09.00". */
export const timeWords = (s: string) =>
  s
    .replace(/\b(\d{1,2}):(\d\d)(?::\d\d)?(?: ?([ap])m\b)?/gi, (_all, h: string, m: string, half?: string) => `${half ? String((Number(h) % 12) + (/p/i.test(half) ? 12 : 0)).padStart(2, "0") : h}.${m}`)
    .replace(/\p{Lu}\p{Ll}+/gu, (w) => DAYS[w] ?? MONTHS[w] ?? w);
/** A number as English writes it, "4,000" or "1.5", with the marks Indonesian has: a dot between thousands, a comma for the rest. */
export const numberWords = (s: string) => (/^\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^\d+\.\d+$/.test(s) ? s.replace(/[.,]/g, (m) => (m === "," ? "." : ",")) : s);

/** Whether a text is only a clock's or a calendar's: "May" is a name too, "5 May" and "Fri" are not. */
const isTime = (s: string) => (/\d/.test(s) || /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*$/.test(s)) && (s.match(/\p{L}+/gu) ?? []).every((w) => DAYS[w] || MONTHS[w] || /^(?:Jan|Feb|Mar|Apr|April|Jun|Jul|Sep|Sept|September|Nov|November|[ap]m)$/i.test(w));

/** What stands in the gaps when a text is of a pattern. Two side by side share one text, by the first of them. */
type Run = { gaps: number[]; text: string };
/** The work one text may cost, counted down. */
type Work = { left: number };
/**
  The words round the gaps are looked for from left to right, each where it first comes and the last at the text's end, so a long text
  costs one walk however many gaps there are. Only when what stands before one can't be there (`right`) is it looked for further on. A gap holds a name or a sentence, never a line break.
  `ends`: where a gap's own words end when the text goes on with them, which is looked at first: "the bot 7 times" has two words in its first gap, and a gap may hold two sentences.
*/
function fits(parts: readonly (string | number)[], text: string, work: Work, right?: (run: Run) => boolean, ends?: (gap: number, at: number) => number[]): Run[] | undefined {
  const on = (i: number, at: number): Run[] | undefined => {
    let tries = TRIES;
    const gaps: number[] = [];
    while (typeof parts[i] === "number") gaps.push(parts[i++] as number);
    const p = parts[i] as string | undefined;
    if (p === undefined) {
      if (!gaps.length) return at === text.length ? [] : undefined;
      const run = { gaps, text: text.slice(at) };
      return !run.text.includes("\n") && (!right || right(run)) ? [run] : undefined;
    }
    const last = i === parts.length - 1;
    if (right && ends && gaps.length && !last)
      for (const to of ends(gaps[gaps.length - 1], at)) {
        if (!text.startsWith(p, to) || work.left-- <= 0) continue;
        const run = { gaps, text: text.slice(at, to) };
        const rest = right(run) ? on(i + 1, to + p.length) : undefined;
        if (rest) return [run, ...rest];
      }
    let from = !gaps.length ? (text.startsWith(p, at) ? at : -1) : last ? (text.endsWith(p) ? text.length - p.length : -1) : text.indexOf(p, at);
    while (from >= at && work.left-- > 0) {
      const run = gaps.length ? { gaps, text: text.slice(at, from) } : undefined;
      if (run?.text.includes("\n")) return undefined;
      if (!run || !right || right(run)) {
        const rest = on(i + 1, from + p.length);
        if (rest) return run ? [run, ...rest] : rest;
      }
      if (!right || !run || last || --tries < 0) return undefined;
      from = text.indexOf(p, from + 1);
    }
    return undefined;
  };
  return on(0, 0);
}

/**
  Says a whole text of Liner's in the table's language. The patterns are sorted the first time one is needed. `written`: the text may be
  an agent's or a person's as well (a question, a review's words), so a lone word is left alone, one sentence among others too, and a pattern has to be a long one.
  `field`: the field it was read from. What is said only there is known only there: "{0} paused" is a routine's, in the list of what went on while you were away, and anybody's elsewhere.
  One text costs only so much (`MOST`, `DEEPEST`): past that it comes back as it was.
*/
export function sayer(table: Record<string, string>, written = false): (text: string, field?: string) => string {
  const words = new Map(Object.entries(table));
  /** Whether the table says what stands in its gaps. In one that doesn't, any of them may hold a sentence of the engine's or a plural's word. */
  const told = words.has(GAPS);
  let gaps: Gaps | undefined;
  const known = () => (gaps ??= { of: {}, in: {}, to: {}, near: {}, ...(JSON.parse(words.get(GAPS) ?? "{}") as Partial<Gaps>) });
  const kept = new Map<string, string>();
  const work: Work = { left: 0 };
  const patternOf = (key: string, to: string, slots?: Slot[]): Pattern => {
    // A gap that only chooses between English's one and many holds one of the two.
    for (const m of key.matchAll(/\{(\d+):([^{}|]*)\|([^{}|]*)\}/g)) (slots = [...(slots ?? [])])[Number(m[1])] = [m[2], m[3]];
    const parts = split(plainKey(key).replace(/\{(\d+):[^{}]*\}/g, "{$1}"));
    const own = wordsOf(parts);
    return { key, size: own.reduce((n, w) => n + w.length, 0), own: own.length, tells: tellsOf(own), parts, to: split(to), ...(slots && { slots }), ...(onlyMarks(key) && { same: true as const }), ...(/^\{0\}\W+(?:and\W+)?\{1\}(?:~\d+)?$/.test(key) && { list: true as const }), ...(/^\{0\}: [^{]/.test(key) && { head: 0 }) };
  };
  /** One with only marks of its own. */
  const marked = (key: string) => patternOf(key, plainKey(key).replace(/\{(\d+):[^{}]*\}/g, "{$1}"), known().in[key]);
  /** The one with the most words of its own first: the others are looser. */
  const sorted = (list: Pattern[]) => list.sort((a, b) => b.size - a.size);
  /**
    Words of which a text has to have one before a pattern is tried on it at all, which turns nearly every text away at once: its own longest,
    or for one with hardly any of its own, those that can stand in its gaps.
  */
  const probes = new Map<Pattern, string[]>();
  const probesOf = (p: Pattern, deep = 0): string[] => {
    let list = probes.get(p);
    if (list) return list;
    const own = p.parts.reduce<string>((best, x) => (typeof x === "string" && x.trim().length > best.length ? x.trim() : best), "");
    if (!p.same && count(own)) list = [own];
    else {
      const of = deep > 3 ? [] : p.parts.flatMap((x) => (typeof x === "number" ? [readied(p, x)] : [])).flatMap((r) => (r ? [...[...r.exact.keys()].filter(count), ...r.patterns.flatMap((q) => (q.key === p.key ? [] : probesOf(q, deep + 1)))] : []));
      list = [...new Set(of)];
    }
    probes.set(p, list);
    return list;
  };
  const mayBe = (p: Pattern, text: string) => probesOf(p).some((w) => text.includes(w));
  /** All the patterns, the longest first, and where each is by the rarest whole word of its own: a text is only tried on those it has the word of. `rest`: those with no such word. */
  let patterns: { list: Pattern[]; by: Map<string, number[]>; rest: number[] } | undefined;
  const all = () => {
    if (patterns) return patterns;
    const list = sorted(
      [...words, ...(known().near[ANY] ?? []).map((k) => [k, ""] as [string, string])].flatMap(([k, v]) => {
        if (!k.includes("{0}") || k.includes("\u0001")) return [];
        const p = v ? patternOf(k, v, known().of[k]) : marked(k);
        // A short one is looked for when what stands in its gaps can tell.
        return p.own >= (written ? LEAST_WRITTEN : LEAST) || p.slots?.some((s) => s?.some((w) => w.length > 1)) ? [p] : [];
      }),
    );
    const theirs = list.map((p) => [...new Set(wholeWords(p.parts))]);
    const often = new Map<string, number>();
    for (const w of theirs.flat()) often.set(w, (often.get(w) ?? 0) + 1);
    patterns = { list, by: new Map(), rest: [] };
    for (const [i, own] of theirs.entries()) {
      const rarest = own.reduce<string | undefined>((best, w) => (best === undefined || often.get(w)! < often.get(best)! ? w : best), undefined);
      if (rarest === undefined) patterns.rest.push(i);
      else (patterns.by.get(rarest) ?? patterns.by.set(rarest, []).get(rarest)!).push(i);
    }
    return patterns;
  };
  const candidates = (text: string): Pattern[] => {
    const { list, by, rest } = all();
    const at = new Set(rest);
    for (const w of new Set(text.match(TOKEN) ?? [])) for (const i of by.get(w) ?? []) at.add(i);
    return [...at].sort((a, b) => a - b).map((i) => list[i]);
  };
  /** What can stand in a gap, ready to be looked for: whole words, and those with gaps of their own. */
  type Ready = { exact: Map<string, string>; /** Those of several words, the longest first. */ long: string[]; patterns: Pattern[]; any: boolean; number: boolean; time: boolean; error: boolean };
  const ready = new Map<Pattern, Ready[]>();
  const readied = (p: Pattern, i: number): Ready | undefined => {
    const slot = p.slots?.[i];
    if (!slot?.length) return undefined;
    let of = ready.get(p);
    if (!of) ready.set(p, (of = []));
    let r = of[i];
    if (!r) {
      const g = known();
      const own = slot.filter((w) => !MARKS.has(w));
      const to = (w: string) => g.to[`${p.key}\u0001${w}`] ?? g.to[w] ?? plainKey(w).replace(/\{(\d+):[^{}]*\}/g, "{$1}");
      of[i] = r = { exact: new Map(own.filter((w) => !hasGaps(w)).map((w) => [w, to(w)])), long: own.filter((w) => !hasGaps(w) && w.includes(" ")).sort((a, b) => b.length - a.length), patterns: sorted(own.filter(hasGaps).map((w) => patternOf(w, to(w), g.in[w]))), any: slot.includes(ANY), number: slot.includes(NUMBER), time: slot.includes(TIME), error: slot.includes(ERROR) };
    }
    return r;
  };
  /** The words English changes for one and for many ("file", "files"), which stand in a gap of their own. Known by their gap where the table says what gaps hold: a folder called "files" stands in others. */
  const counted = new Set(told ? [] : (words.get(PLURALS) ?? "").split("|"));
  /** What a gap's text is in the language, whether it can be there, whether it is the engine's words, and how many of them that tell whose they are. */
  type Said = { to: string; right: boolean; known: boolean; own: number; from: string; /** Its first word is one of those, and may begin small or with a capital. */ first?: boolean };
  const wordAt = (s: string) => /^\S*/.exec(s)![0];
  /** How many words of a text tell whose they are. */
  const count = (s: string) => tellsOf(s.match(WORD) ?? []);
  /** How much of a text is known when it is one of the engine's: all its words, when any of them tells whose they are. */
  const size = (s: string) => (count(s) ? s.match(WORD)!.length : 0);
  /** What was found for a gap's text already, for the sentence being said now: each is asked for again when its pattern is fitted another way. */
  const found = new Map<Ready | undefined, Map<string, Said>>();
  const inGap = (text: string, r: Ready | undefined, deep: number): Said => {
    let of = found.get(r);
    if (!of) found.set(r, (of = new Map()));
    const had = of.get(text);
    if (had) return had;
    const said = sayGap(text, r, deep);
    of.set(text, said);
    return said;
  };
  const sayGap = (text: string, r: Ready | undefined, deep: number): Said => {
    const core = text.trim();
    const say = (to: string, own?: number, right = true, first = own !== undefined): Said => ({ to: core && to !== core ? text.replace(core, () => to) : text, right, known: own !== undefined, own: own ?? 0, from: core, first: first && wordAt(to) !== wordAt(core) });
    const sentence = /\s\S*[.?…]$/.test(core);
    /** Whether a sentence of the engine's can stand there. */
    const sentences = !told || r?.error === true;
    if (r) {
      const tried = new Set<Pattern>();
      const own = r.exact.get(core);
      if (own !== undefined) return say(own, size(core));
      if (sentence && sentences && words.has(core)) return say(words.get(core)!, size(core));
      // A list whose every item is known is one, before a single item's words are found at its two ends.
      let best: Said | undefined;
      let long = 0;
      for (const p of [...r.patterns.filter((x) => x.list), ...r.patterns]) {
        // Of the same words from two places, the one whose gaps are known.
        if (best && p.size < long) break;
        const s = by(p, core, deep + 1, p.list && !tried.has(p) ? (tried.add(p), "known") : undefined);
        const own = s?.right ? s.own + p.own : 0;
        if (s?.right && (!best || own > best.own)) (best = say(s.to, own, true, s.first ?? false)), (long = p.size);
      }
      if (best) return best;
      // Where only a number can stand, one is as good as a word: "OpenRouter answered 500." is the engine's.
      if (r.number && /^-?\d[\d.,]*$/.test(core)) return r.any ? say(numberWords(core)) : { ...say(numberWords(core), 1), first: false };
      if (r.time && isTime(core)) return say(timeWords(core));
    }
    // What isn't known for that gap goes over as it is, a title that happens to be a word of Liner's too. Where a sentence of the engine's can stand, one is looked for,
    // and an error's words may have lost their full stop, or never had one. Anywhere else a sentence is somebody's: only one that is surely Liner's is said (`written`).
    const error = () => {
      if (!r?.error || !/\s/.test(core)) return undefined;
      const stopped = whole(core, deep + 1) ?? whole(`${core}.`, deep + 1);
      return stopped && { ...stopped, to: stopped.to.replace(/\.$/, "") };
    };
    const word = counted.has(core) ? words.get(core) : HERE.test(core) ? (known().to[core] ?? words.get(core)) : undefined;
    const found = word !== undefined ? { to: word, own: 1 } : deep < 3 ? (sentence ? whole(core, deep + 1, undefined, written || !sentences) : error()) : undefined;
    return say(found?.to ?? core, found?.own, found !== undefined || !r || r.any || r.time);
  };
  /** A pattern without the space it begins or ends with, for one that ends a text shared by two gaps or begins it. Made once: what is known of a pattern is kept by it. */
  const trims = new Map<Pattern, { end?: Pattern; start?: Pattern }>();
  const trimmed = (q: Pattern, at: "start" | "end"): Pattern => {
    let of = trims.get(q);
    if (!of) trims.set(q, (of = {}));
    return (of[at] ??= { ...q, parts: at === "end" ? [(q.parts[0] as string).trimStart(), ...q.parts.slice(1)] : [...q.parts.slice(0, -1), (q.parts[q.parts.length - 1] as string).trimEnd()] });
  };
  /** The words a text shared by two gaps ends with, that are the last one's own, or begins with, that are the first one's. */
  const shares = new Map<string, Map<Ready, string | undefined>>();
  const share = (r: Ready | undefined, at: "startsWith" | "endsWith", run: string, deep: number): string | undefined => {
    if (!r) return undefined;
    const text = run.trim();
    const id = `${at === "startsWith" ? "<" : ">"}${text}`;
    const of = shares.get(id) ?? shares.set(id, new Map()).get(id)!;
    if (of.has(r)) return of.get(r);
    let best = r.exact.has("") ? "" : undefined;
    const take = (s: string) => void ((best === undefined || s.length > best.length) && (best = s));
    // Whole words only, or an English ending: "it" doesn't begin "itself", and "s" ends "bots".
    for (const w of r.exact.keys()) if (w && text[at](w) && (ENDING.test(w) || !/[\p{L}\p{N}]{2}/u.test(at === "startsWith" ? text.slice(w.length - 1, w.length + 1) : text.slice(text.length - w.length - 1, text.length - w.length + 1)))) take(w);
    for (const q of r.patterns) {
      if (at === "endsWith" && typeof q.parts[0] === "string") {
        const cut = trimmed(q, "end");
        const from = text.lastIndexOf(cut.parts[0] as string);
        if (from >= 0 && by(cut, text.slice(from), deep + 1)?.right) take(text.slice(from));
      } else if (at === "startsWith" && typeof q.parts[q.parts.length - 1] === "string") {
        const cut = trimmed(q, "start");
        const end = cut.parts[cut.parts.length - 1] as string;
        const to = text.indexOf(end);
        if (to > 0 && by(cut, text.slice(0, to + end.length), deep + 1)?.right) take(text.slice(0, to + end.length));
      }
    }
    of.set(r, best);
    return best;
  };
  /** Gaps with nothing between them: whose own words begin or end the text says where one stops. Else the first is an English ending, and empty. */
  const dealt = (p: Pattern, run: Run, deep: number): Said[] => {
    if (run.gaps.length === 1) return [inGap(run.text, readied(p, run.gaps[0]), deep)];
    const [first, last] = [run.gaps[0], run.gaps[run.gaps.length - 1]];
    const tail = share(readied(p, last), "endsWith", run.text, deep);
    let byTail: Said[] | undefined;
    if (tail !== undefined) {
      const at = tail ? run.text.lastIndexOf(tail) : run.text.length;
      const before = run.text.slice(0, at);
      const space = tail ? before.length - before.trimEnd().length : 0;
      byTail = [...dealt(p, { gaps: run.gaps.slice(0, -1), text: before.slice(0, before.length - space) }, deep), inGap(run.text.slice(at - space), readied(p, last), deep)];
      if (byTail.every((s) => s.right)) return byTail;
    }
    // The last of a list is known by itself, and the rest of it isn't the first gap's: then the first one's words say where it stops.
    const lead = share(readied(p, first), "startsWith", run.text, deep);
    if (lead !== undefined) {
      const byLead = [inGap(lead, readied(p, first), deep), ...dealt(p, { gaps: run.gaps.slice(1), text: run.text.slice(run.text.indexOf(lead) + lead.length) }, deep)];
      if (!byTail || byLead.every((s) => s.right)) return byLead;
    }
    return byTail ?? [inGap("", undefined, deep), ...dealt(p, { gaps: run.gaps.slice(1), text: run.text }, deep)];
  };
  /** Where the longer of a gap's own words end, for one that stands at a place of the text. */
  const endsOf = (r: Ready | undefined, text: string, at: number): number[] => {
    if (!r) return [];
    const from = text[at] === " " ? at + 1 : at;
    return r.long.flatMap((w) => (text.startsWith(w, from) ? [from + w.length] : []));
  };
  type By = { to: string; right: boolean; own: number; first?: boolean; /** What isn't the engine's in its gaps looks like a name, or stands where any words may: in quotes, or after a colon. */ named: boolean };
  const named = (p: Pattern, runs: readonly Run[], gaps: readonly Said[]) =>
    runs.every((r) => {
      const at = p.parts.indexOf(r.gaps[0]);
      const before = p.parts[at - 1];
      return p.head === r.gaps[0] || (typeof before === "string" && /(?:[:“"`(]|: )$/.test(before)) || r.gaps.every((i) => gaps[i].known || ((gaps[i].from.match(/\S+/g) ?? []).length <= NAME && !/[,;.?!] /.test(gaps[i].from)));
    });
  /** A text by one pattern: what it says in the language, whether every gap holds what it can, and how many words in them are the engine's. `only`: each gap has to hold words of the engine's (`known`), or those, a name in one piece or a command (`name`). */
  const by = (p: Pattern, text: string, deep: number, only?: "known" | "name"): By | undefined => {
    if (deep > DEEPEST || --work.left < 0) return undefined;
    const right = p.slots || only ? (r: Run) => dealt(p, r, deep).every((s) => s.right && (!only || s.known || (only === "name" && (p.own >= SURE || p.head === r.gaps[0] || !/\s/.test(s.from) || isCommand(s.from) || PROPER.test(s.from) || (p.own > 2 && ASIDE.test(s.from)))))) : undefined;
    const runs = fits(p.parts, text, work, right, p.slots && ((gap, at) => endsOf(readied(p, gap), text, at)));
    const loose = runs || only ? undefined : fits(p.parts, text, work);
    if (!runs && !loose) return undefined;
    const all = (runs ?? loose)!;
    // By their numbers: two sentences can have theirs in another order.
    const gaps: Said[] = [];
    for (const r of all) dealt(p, r, deep).forEach((s, i) => (gaps[r.gaps[i]] = s));
    const lead = p.to[0];
    return { to: put(p, gaps, text, deep), right: Boolean(runs), own: gaps.reduce((n, s) => n + s.own, 0), first: typeof lead === "string" || gaps[lead]?.first, named: named(p, all, gaps) };
  };
  /** The words with what is in their gaps. One of the engine's own that comes first in the sentence now begins with a capital as the English did, and one that no longer does has none. */
  const put = (p: Pattern, gaps: Said[], text: string, deep: number) => {
    let out = "";
    p.to.forEach((x, i) => {
      if (typeof x === "string") return void (out += x);
      const g = gaps[x];
      if (!g) return;
      let to = g.to;
      if (g.first) {
        if (i === 0 && !deep && /^[\p{Lu}\d]/u.test(text)) to = to.replace(/^\s*\p{L}/u, (c) => c.toUpperCase());
        else if (i > 0 && p.parts[0] === x && /[\p{L}\d,] $/u.test(out)) to = to.replace(/^(\s*)(\p{Lu})(?=\p{Ll})/u, (_all, s: string, c: string) => s + c.toLowerCase());
      }
      out += to;
    });
    return out;
  };
  const near = new Map<string, { list: Pattern[]; others: boolean }>();
  /** The sentences only a field's text is looked for as, and whether others write in it too. Several fields stand between bars. */
  const nearOf = (field: string) => {
    let of = near.get(field);
    if (!of) {
      const keys = field.split("|").flatMap((f) => known().near[f] ?? []);
      near.set(field, (of = { list: sorted(keys.flatMap((k) => (k === OTHERS ? [] : onlyMarks(k) ? [marked(k)] : hasGaps(k) && words.has(k) ? [patternOf(k, words.get(k)!, known().of[k])] : []))), others: written || keys.includes(OTHERS) }));
    }
    return of;
  };
  /** A whole sentence and how many of its words are known, or nothing when it is none of Liner's. `careful`: somebody else may have written it. */
  const whole = (text: string, deep: number, field?: string, careful = written): { to: string; own: number } | undefined => {
    const own = words.get(text);
    // In a gap a few words can be somebody's title, whoever has the same ones.
    if (own !== undefined && !/\{\d+\}/.test(text) && !(careful && deep && (text.match(/\S+/g)?.length ?? 0) < SURE)) return { to: own, own: Math.max(1, size(text)) };
    let loose: { to: string; own: number } | undefined;
    let best: { to: string; own: number } | undefined;
    const least = careful ? LEAST_WRITTEN : LEAST;
    const all = text.match(WORD)?.length ?? 0;
    for (const p of candidates(text)) {
      // One that knows most of the text is it: what is left are gaps with only marks between them, which hold the most and take the longest.
      if (best && (work.left <= 0 || (p.same && best.own * 2 >= all))) break;
      if ((p.own < least && text.length > LONG) || !mayBe(p, text)) continue;
      const s = by(p, text, deep);
      if (!s) continue;
      const own = p.own + s.own;
      if (p.tells + s.own < FIRM && !s.named) continue;
      // Of two that fit, the one that knows more of the text: "The manifest isn't right: {0}" and what is wrong with it, not that with all before it for a name.
      if (s.right && own >= least) best = !best || own > best.own ? { to: s.to, own } : best;
      // One whose gaps hold what the code isn't known to put there is it all the same, when its own words are plain enough.
      else if (!careful && p.tells >= FIRM) loose ??= { to: s.to, own };
    }
    if (field) {
      // The field's own short ones too, when they know more of the text: "The wait for {0}" of "The wait for the build failed" leaves a word.
      const { list, others } = nearOf(field);
      for (const p of list) {
        const s = by(p, text, deep, others ? "name" : undefined);
        if (s?.right && p.own + s.own > (best?.own ?? 0)) best = { to: s.to, own: p.own + s.own };
      }
    }
    return best ?? loose;
  };
  const say = (text: string, field?: string): string => {
    // Lines put together are each said for themselves, unless the text is one of Liner's that has them: a program's own words often follow its sentence.
    if (!written && text.includes("\n") && !words.has(text.trim())) {
      const lines = text.split(/(\n+)/);
      const said = lines.map((l, i) => (i % 2 ? l : part(l, field)));
      return said.join("") !== text ? said.join("") : (whole(text.trim(), 0, field)?.to ?? text);
    }
    return part(text, field);
  };
  const part = (text: string, field?: string): string => {
    const core = text.trim();
    const start = text.indexOf(core);
    const [before, after] = [text.slice(0, start), text.slice(start + core.length)];
    // Several sentences or lines put together are said one by one, or as the one sentence that knows more of them: "{0} Install it, then press Check again." has a sentence in its gap.
    // One can begin with an agent's name: "… not committed (1 file). @audit couldn't run npm test."
    // Of what others may have written only the lines are, in a field the engine writes in line by line.
    const bits = written ? (field && core.includes("\n") ? core.split(/(\n+)/) : [core]) : core.split(/(\n+|(?<=[.?…]) (?=[\p{Lu}“"@]))/u);
    // A line of a list is said without its mark.
    const line = (b: string) => (/^[-•] /.test(b) ? ((s) => s && { ...s, to: b.slice(0, 2) + s.to })(whole(b.slice(2), 0, field)) : whole(b, 0, field));
    const one = whole(core, 0, field);
    if (bits.length < 2 || words.has(core)) return one ? before + one.to + after : text;
    const said = bits.map((b, i) => (i % 2 ? { to: b, own: 0 } : line(b)));
    // What cost too much wasn't looked for to the end, and half of a sentence is worse than none.
    if (work.left < 0) return one ? before + one.to + after : text;
    const own = said.reduce((n, s) => n + (s?.own ?? 0), 0);
    if (one && (one.own > own || (one.own === own && said.includes(undefined)))) return before + one.to + after;
    return own || said.some((s, i) => s && !(i % 2)) ? before + bits.map((b, i) => said[i]?.to ?? b).join("") + after : text;
  };
  /** One word alone in what an agent may have written is said only where the engine writes that word. */
  const lone = (text: string, field?: string) => Boolean(field?.split("|").some((f) => known().near[f]?.includes(text.trim())));
  return (text, field) => {
    if (!text || text.length > 4000 || !/\p{L}/u.test(text) || (written && !/\S\s+\S/.test(text) && !lone(text, field))) return text;
    const id = field ? `${field}\n${text}` : text;
    const had = kept.get(id);
    if (had !== undefined) return had;
    work.left = MOST;
    const to = say(text, field);
    found.clear();
    shares.clear();
    if (kept.size >= KEPT) kept.clear();
    kept.set(id, to);
    return to;
  };
}
