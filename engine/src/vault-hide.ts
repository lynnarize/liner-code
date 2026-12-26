/*
  Known values out of everything Liner Code shows or saves. An agent that prints a secret (a test's output, its environment, a
  config file it read) puts it in its answer, and from there it would go to the window, the saved chat, an export, a note handed to
  another tool and the engine's log. Each value Vault keeps, and each API or service key Liner Code holds, is replaced by its name,
  in every way of writing it that formsOf lists.

  A value that comes in pieces (streamed text) is caught too: what could be the start of one is held back until the next piece says
  whether it is (Streams). What this can't do is said in SECURITY_MODEL.md: a value an agent changes first (reversed, cut in two,
  encoded some other way) is not known, and what an agent has read has already gone to its model.

  How it looks: every form is found by its first six letters (a rolling hash over the text, so a letter costs the same with one secret
  or a thousand), then compared whole. There is no pattern made of the values: one of those grows past what the regular expression
  engine takes, and its error then quotes the values. And nothing here lets an error out: a text that can't be checked is given
  back as one fixed line (UNCHECKED), never as it was.
*/
import { hiddenAs, HIDE_MIN, wordy } from "../../contracts/src/vault.ts";

/** A value to hide, and the words that take its place. */
export type Known = { name: string; value: string };

/** An API key kept in Settings is hidden from this length on: shorter ones are a local server's stand-ins ("ollama", "none"), which are ordinary words. */
export const KEY_HIDE_MIN = 12;
/** What Liner Code puts where it cut a text short before its values were taken out. */
export const CUT = "\u2026";
/** The longest a text can be cut to and still have a value that starts where it is shown in it whole: the longest value there is, and what is shown. */
export const LONGEST = 34_000;
/** Text as an agent finds things in it: the marks of what was hidden out, whole or cut short, so a search can't ask whether a guess it had printed was right. */
export const unmarked = (s: string) => s.replace(/\u2022{4} (?:\[[^\]\n]*(?:\]|$)|[A-Z][A-Z0-9_]*)|\u2022+/gm, " ");
/** What stands in for a text that couldn't be checked. */
export const UNCHECKED = "[hidden: Vault couldn't check this text]";

/** A run of secret matter in a value of several parts (a private key's lines, a token in a JSON file) is hidden by itself from this length on. */
const RUN_MIN = 24;
/** Letters every form is found by. */
const HEAD = 6;
/** A value cut off at the end of a text, or at a cut mark, is hidden from this many letters on. */
const EDGE_MIN = 8;
/** In base64, a value's own middle is hidden from this many letters on. */
const CORE_MIN = 8;
/** How deep in a record words are looked for: past it, words are given back as UNCHECKED rather than read. */
const DEEP_MAX = 100;

/** One way a value is written. `loose`: base64, which may be broken over lines wherever its writer broke it. */
type Form = { text: string; loose?: true };

/** A form with every letter but the safest percent-encoded, as strict encoders do, and the letters some leave as they are. */
const percent = (v: string, keep = "") => [...Buffer.from(v, "utf8")].map((b) => ((b >= 48 && b <= 57) || (b >= 65 && b <= 90) || (b >= 97 && b <= 122) || "-._~".includes(String.fromCharCode(b)) || (keep && keep.includes(String.fromCharCode(b))) ? String.fromCharCode(b) : `%${b.toString(16).toUpperCase().padStart(2, "0")}`)).join("");

/** Whether a run of letters looks like key matter rather than words, a path or a name: it mixes capitals, small letters and digits, or is a long run of hex. */
function matter(run: string): boolean {
  const bare = run.replace(/=+$/, "");
  if (/^[0-9a-f]{32,}$/i.test(bare)) return /[0-9]/.test(bare) && /[a-f]/i.test(bare);
  return /[0-9]/.test(bare) && /[a-z]/.test(bare) && /[A-Z]/.test(bare) && !wordy(bare);
}

/**
  Every way a value is written that hiding knows: as it is (without spaces at its ends, which printing often drops), in JSON (with /
  escaped or not, and with letters outside ASCII as \\u), in HTML, quoted for a shell, percent-encoded as strict and loose encoders do, in
  hex, and in base64. In base64 the letters depend on where the value starts, in threes: for each of the three starts, the letters that
  are the value's alone, leaving out the ones at either end it shares with what stands beside it. Of a value of several parts, each
  run of key matter too, for output that numbers, indents or picks out lines; its ordinary words are never hidden by themselves.
*/
export function formsOf(value: string): Form[] {
  const out = new Map<string, Form>();
  const add = (text: string, loose?: true) => void (text.length >= HIDE_MIN && !out.has(text) && out.set(text, loose ? { text, loose } : { text }));
  const v = value.trim();
  add(v);
  const json = JSON.stringify(v).slice(1, -1);
  add(json);
  add(json.replaceAll("/", "\\/"));
  // Letters outside ASCII written as \uXXXX, in either case, as some JSON writers do.
  const ascii = (upper: boolean) => json.replace(/[^\x00-\x7f]/g, (c) => { const h = c.charCodeAt(0).toString(16).padStart(4, "0"); return `\\u${upper ? h.toUpperCase() : h}`; });
  add(ascii(false));
  add(ascii(true));
  const html = v.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  add(html);
  for (const q of ["&#39;", "&#x27;"]) add(html.replaceAll("'", q));
  add(v.replaceAll("'", `'\\''`));
  add(v.replaceAll("'", `'"'"'`));
  add(v.replace(/[^A-Za-z0-9_@%+=:,./\n-]/g, (c) => `\\${c}`));
  const urls = [percent(v), percent(v, "/"), percent(v, "!'()*"), percent(v, "/!'()*:,;@&=+$?#")];
  try {
    urls.push(new URLSearchParams({ a: v }).toString().slice(2));
  } catch {
    // Not one of the ways this value can be written.
  }
  for (const u of urls) for (const t of [u, u.replaceAll("%20", "+")]) add(t), add(t.replace(/%[0-9A-F]{2}/g, (x) => x.toLowerCase()));
  // A value of several parts: its own runs of key matter.
  if (/\s|["',]/.test(v)) for (const [run] of v.replaceAll("\\n", "\n").replaceAll("\\r", "\r").matchAll(/[A-Za-z0-9+/_.~-]{24,}={0,2}/g)) if (run.length >= RUN_MIN && matter(run)) add(run);
  const bytes = Buffer.from(v, "utf8");
  add(bytes.toString("hex"));
  add(bytes.toString("hex").toUpperCase());
  for (const s of [0, 1, 2]) {
    const b64 = Buffer.concat([Buffer.alloc(s), bytes]).toString("base64").replace(/=+$/, "");
    const from = s === 0 ? 0 : s === 1 ? 2 : 3;
    const whole = (s + bytes.length) % 3 === 0;
    const core = b64.slice(from, whole ? undefined : -1);
    if (core.length < CORE_MIN) continue;
    // Broken over lines inside its first letters, it is found from the line after: those few letters stay.
    const starts = core.length >= 40 ? [0, 1, 2, 3, 4, 5] : [0];
    for (const c of new Set([core, core.replaceAll("+", "-").replaceAll("/", "_")])) for (const at of starts) add(c.slice(at), true);
  }
  return [...out.values()];
}

/** Parts of a chat's record that say what it is rather than hold words: a value is never looked for there, so none can break it. */
const NOT_WORDS = new Set(["kind", "id", "toolId", "taskId", "botId", "threadId", "projectId", "groupId", "planId", "waitId", "runId", "routineId", "askId", "itemId", "status", "state", "tool", "toolKind", "model", "agent", "provider", "reviewer", "part", "risk", "access", "place", "op", "mode", "how", "tone", "effort", "parent", "key", "child", "addon", "design", "version", "data", "mimeType", "type"]);

/** The rolling hash's base, and it to the power of HEAD - 1, for taking the oldest letter out. */
const BASE = 0x01000193;
let TOP = 1;
for (let i = 1; i < HEAD; i++) TOP = Math.imul(TOP, BASE);
const headOf = (s: string, i: number) => {
  let h = 0;
  for (let k = 0; k < HEAD; k++) h = (Math.imul(h, BASE) + s.charCodeAt(i + k)) | 0;
  return h;
};
const spot16 = (h: number) => ((h >>> 16) ^ h) & 0xffff;

type Found = { from: number; to: number; as: string };
/** `end` where the form ends in the text, "open" when the text ends (or is cut) while it still fits, null when it isn't there. */
type Fit = number | "open" | null;

/** Everything to hide, ready to be found. Made whole before it is used, so a set that can't be made changes nothing. */
class Index {
  private byHead = new Map<number, { form: Form; as: string }[]>();
  /** Which heads there are, by 16 bits of them: a no here is a no, and nearly every letter of a text gets one. */
  private some = new Uint8Array(0x10000);
  /** The first one to five letters of every form, for a piece that ends inside them. */
  private starts = new Set<string>();
  /** Letters compared so far in one text, and the most there may be: a text made to be slow to check is given back unchecked. */
  private work = 0;
  private most = 0;

  constructor(known: readonly Known[]) {
    const had = new Set<string>();
    for (const k of known)
      for (const form of formsOf(k.value)) {
        if (had.has(form.text)) continue;
        had.add(form.text);
        const h = headOf(form.text, 0);
        this.some[spot16(h)] = 1;
        const same = this.byHead.get(h);
        if (same) same.push({ form, as: hiddenAs(k.name) });
        else this.byHead.set(h, [{ form, as: hiddenAs(k.name) }]);
        for (let n = 1; n < HEAD; n++) this.starts.add(form.text.slice(0, n));
      }
    // Longest first, so a value that holds another is replaced whole.
    for (const l of this.byHead.values()) l.sort((a, b) => b.form.text.length - a.form.text.length);
  }

  get empty() {
    return this.byHead.size === 0;
  }

  private spend(n: number) {
    if ((this.work += n) > this.most) throw new Error("too slow to check");
  }

  /** Whether `form` stands in `s` at `i`, with `s` taken to end at `end`. */
  private fits({ text: f, loose }: Form, s: string, i: number, end: number): Fit {
    const L = f.length;
    if (loose) {
      let j = i;
      let k = 0;
      let broken = false;
      while (k < L) {
        if (j >= end) return this.spend(j - i), "open";
        const c = s.charCodeAt(j);
        if (c === f.charCodeAt(k)) k++, j++, (broken = false);
        else if (c === 10 || c === 13) j++, (broken = true);
        // A line's end as JSON writes it.
        else if (c === 92 && (j + 1 >= end || s[j + 1] === "n" || s[j + 1] === "r")) (j += 2), (broken = true);
        else if (broken && (c === 32 || c === 9)) j++;
        else return this.spend(j - i), null;
      }
      return this.spend(j - i), j;
    }
    const n = Math.min(L, end - i);
    // A few letters across it first, so one that only begins the same is let go at once.
    if (s.charCodeAt(i + n - 1) !== f.charCodeAt(n - 1) || s.charCodeAt(i + (n >> 1)) !== f.charCodeAt(n >> 1) || s.charCodeAt(i + (n >> 2)) !== f.charCodeAt(n >> 2)) return null;
    this.spend(n);
    if (n === L) return s.startsWith(f, i) ? i + L : null;
    return f.startsWith(s.slice(i, end)) ? "open" : null;
  }

  /**
    Goes through a text once. `more`: another piece follows, and what could still become a value is where it stops (`held`).
    Otherwise the text is whole, and a value cut off at its end or at a cut mark is replaced as far as it goes; not with `whole`, which
    replaces only what stands there from its first letter to its last.
  */
  scan(s: string, more: boolean, whole = false): { found: Found[]; held: number } {
    const n = s.length;
    const found: Found[] = [];
    this.work = 0;
    this.most = 8_000_000 + n * 64;
    let at = 0;
    let mark = more ? -1 : s.indexOf("\u2026");
    let i = 0;
    let h = n >= HEAD ? headOf(s, 0) : 0;
    while (i + HEAD <= n) {
      if (this.some[spot16(h)]) {
        const here = this.byHead.get(h);
        if (here) {
          if (mark >= 0 && mark < i) mark = s.indexOf("\u2026", i);
          const end = mark >= 0 ? mark : n;
          let hit: Found | undefined;
          for (const { form, as } of here) {
            // Longest first: one that still fits what there is comes before a shorter one that is whole.
            const fit = this.fits(form, s, i, more ? n : end);
            if (fit === "open") {
              if (more) return { found, held: i };
              // Longer than what is left before the mark, but whole past it: the mark is part of the text, not a cut.
              const past = end < n ? this.fits(form, s, i, n) : null;
              if (typeof past === "number") {
                hit = { from: i, to: past, as };
                break;
              }
              const part = s.slice(i, end);
              if (!whole && !hit && part.length >= EDGE_MIN && /[0-9]/.test(part) && /[a-z]/i.test(part) && !wordy(part)) hit = { from: i, to: end, as };
            } else if (typeof fit === "number") {
              // A whole one beats a longer one cut short, unless that covers more.
              if (!hit || fit > hit.to) hit = { from: i, to: fit, as };
              break;
            }
          }
          if (hit) {
            found.push(hit);
            at = i = hit.to;
            if (i + HEAD <= n) h = headOf(s, i);
            continue;
          }
        }
      }
      h = (Math.imul(h - Math.imul(s.charCodeAt(i), TOP), BASE) + s.charCodeAt(i + HEAD)) | 0;
      i++;
    }
    if (more) for (let k = Math.max(at, n - HEAD + 1); k < n; k++) if (this.starts.has(s.slice(k))) return { found, held: k };
    return { found, held: n };
  }
}

/** What a text reads as with what was found in it replaced, up to `end`. */
function said(s: string, found: readonly Found[], end = s.length): string {
  if (!found.length) return end === s.length ? s : s.slice(0, end);
  let out = "";
  let at = 0;
  for (const f of found) {
    out += s.slice(at, f.from) + f.as;
    at = f.to;
  }
  return out + s.slice(at, end);
}

export class Hider {
  private known: readonly Known[] = [];
  private index = new Index([]);
  /** The values couldn't be made ready: nothing can be checked, so nothing is let through as it is. */
  private broken = false;

  /**
    Everything to hide now, in place of what was. Says whether anything changed. Never throws: a set that can't be made ready hides
    every text whole until one can (try it first, `ready`, where a person can still be told).
  */
  set(known: readonly Known[]): boolean {
    const seen = new Set<string>();
    const list = known.filter((k) => k.value.trim().length >= HIDE_MIN && !seen.has(`${k.name}\0${k.value}`) && seen.add(`${k.name}\0${k.value}`));
    if (!this.broken && list.length === this.known.length && list.every((k, i) => k.name === this.known[i].name && k.value === this.known[i].value)) return false;
    this.known = list;
    try {
      this.index = new Index(list);
      this.broken = false;
    } catch {
      this.broken = true;
    }
    return true;
  }

  /** Whether these can all be made ready, and each is really hidden: asked before one is saved. Says nothing of why not, as that could quote one. */
  static ready(known: readonly Known[]): boolean {
    try {
      const h = new Hider();
      h.set(known);
      return !h.broken && known.every((k) => {
        const v = k.value.trim();
        const seen = v.length < HIDE_MIN ? "" : h.text(`a ${v} b`);
        return !seen.includes(v) && seen !== UNCHECKED;
      });
    } catch {
      return false;
    }
  }

  get on() {
    return this.broken || !this.index.empty;
  }

  /**
    `whole`: only values that stand there whole, for what an agent is answered. Were one begun and cut off hidden as well, an agent that
    knew eight letters of a value could print them with one more and read off, a letter at a time, whether they were hidden. So whatever
    is hidden this way is hidden before it is cut.
  */
  text(s: string, whole = false): string {
    if (!this.on || s.length < HIDE_MIN) return s;
    if (this.broken) return UNCHECKED;
    try {
      return said(s, this.index.scan(s, false, whole).found);
    } catch {
      return UNCHECKED;
    }
  }

  /**
    A text as an agent may have it, cut to `most`: values go out before the cut. One Liner Code had cut short itself before (it ends in
    CUT, far past `most`) has the value it was cut in taken out too.
  */
  short(s: string, most: number): string {
    const out = this.text(s, true);
    return (out.length > most && out.endsWith(CUT) ? this.text(out) : out).slice(0, most);
  }

  /** Whether a text holds a value whole, as it is or with white space between its letters. */
  holds(s: string): boolean {
    const tight = s.replace(/\s+/g, "");
    return this.text(s, true) !== s || this.text(tight, true) !== tight;
  }

  /** Where a text holds a value, and whose, for a message about to be sent. One it couldn't check is all one place, with no name. */
  spots(s: string): { name: string; from: number; to: number }[] {
    if (!this.on) return [];
    try {
      if (!this.broken) return this.index.scan(s, false).found.map((f) => ({ name: f.as.slice(hiddenAs("").length), from: f.from, to: f.to }));
    } catch {
      // Said below.
    }
    return [{ name: "", from: 0, to: s.length }];
  }

  /** A value with every string of words in it cleaned; the same object when nothing changed, so what compares by identity still does. */
  deep<T>(x: T, whole = false, skip: ReadonlySet<string> = NOT_WORDS, level = 0): T {
    if (!this.on || x === null || x === undefined) return x;
    if (typeof x === "string") return this.text(x, whole) as T;
    if (typeof x !== "object") return x;
    if (level > DEEP_MAX) return UNCHECKED as T;
    if (Array.isArray(x)) {
      let out: unknown[] | null = null;
      for (let i = 0; i < x.length; i++) {
        const v = this.deep(x[i], whole, skip, level + 1);
        if (v !== x[i]) (out ??= [...x])[i] = v;
      }
      return (out ?? x) as T;
    }
    let out: Record<string, unknown> | null = null;
    for (const [k, v] of Object.entries(x)) {
      // A word that only labels stays; an object under the same name (a step's agent, say) is still read.
      if (typeof v === "string" && skip.has(k)) continue;
      const w = this.deep(v, whole, skip, level + 1);
      // Answers are kept by their question: the question's words are the name there, and are cleaned as words are.
      const name = this.text(k, whole);
      if (w === v && name === k) continue;
      out ??= { ...(x as Record<string, unknown>) };
      if (name !== k) delete out[k];
      out[name] = w;
    }
    return (out ?? x) as T;
  }

  /** The next piece of a text that comes in pieces: what can be shown now, and what waits for the piece after. */
  piece(held: string, delta: string): { out: string; held: string } {
    const s = held + delta;
    if (!this.on) return { out: s, held: "" };
    if (this.broken) return { out: UNCHECKED, held: "" };
    try {
      const r = this.index.scan(s, true);
      return { out: said(s, r.found, r.held), held: s.slice(r.held) };
    } catch {
      return { out: UNCHECKED, held: "" };
    }
  }
}

/** Texts that come in pieces, each by its item's id: what each holds back, let out when the item ends. */
export class Streams {
  private held = new Map<string, string>();
  private hider: Hider;
  constructor(hider: Hider) {
    this.hider = hider;
  }
  push(id: string, delta: string): string {
    const had = this.held.get(id);
    if (had === undefined && !this.hider.on) return delta;
    const p = this.hider.piece(had ?? "", delta);
    if (p.held) this.held.set(id, p.held);
    else if (had !== undefined) this.held.delete(id);
    return p.out;
  }
  /** The item ended: what it still held, cleaned (it may be a whole value a longer one was waited for). */
  end(id: string): string {
    const had = this.held.get(id);
    if (had === undefined) return "";
    this.held.delete(id);
    return this.hider.text(had);
  }
  drop(id: string) {
    this.held.delete(id);
  }
}
