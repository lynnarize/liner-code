/*
  What a release brings, for its card over the foot of the list and the dialog it opens (ui/src/app/PatchNotes.tsx).

  A release may carry two files of its own beside its downloads: whats-new.json (one line and four points at most) and whats-new.png
  (its picture). They are read from where the update itself comes from, by the same way in (updates.ts), and checked here before a word of
  them is kept: sizes, lengths, plain words with no HTML, link or mark of Markdown in them, icons by name out of a list. The release script
  checks them with this same code before it uploads them. A release without them, or whose files don't check out, has its notes made from
  its text on GitHub, which is Markdown as docs/CHANGELOG-next.md is written.

  The latest release's notes are kept in <home>/updates/notes, <version>.json and .png, so they are there with no connection and after the
  update went in. Older ones are asked for only when the person goes back to them, and kept for this run.
*/
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { NoteIcon, NotesView, ReleaseNotes } from "../../contracts/src/index.ts";
import { NOTE_ICONS, newerVersion } from "../../contracts/src/index.ts";

export const WORDS_FILE = "whats-new.json";
export const PICTURE_FILE = "whats-new.png";
/** The most either file may weigh. */
const WORDS_BYTES = 16 * 1024;
const PICTURE_BYTES = 2 * 1024 * 1024;
/** The longest each part may be: what the card and the dialog have room for. */
export const LONGEST = { line: 120, title: 60, words: 180 };
const POINTS = 4;
/** A title made from a release's text may take a second line of the dialog. */
const TWO_LINES = LONGEST.title + 30;
/** How many versions' notes stay on disk, the newest. */
const KEEP = 5;
/** How much of a release's text is read, of one of its lines or bullets, and of what stands before its first list: ours are a third of it. */
const TEXT_MOST = 64 * 1024;
const BULLET_MOST = 2000;
const LEAD_MOST = 4000;
/** One page of the releases list: about half a year of them. */
const PAGE = 20;

export type NotesAsset = { id: number; name: string; size: number; url: string; digest?: string | null };
export type NotesRelease = { tag_name: string; body?: string; html_url: string; published_at?: string; draft?: boolean; prerelease?: boolean; assets: NotesAsset[] };
type Said = Pick<ReleaseNotes, "line" | "points">;
/** Notes as kept, with what they were made from, so a look that finds the same release asks for nothing. */
type Kept = { notes: ReleaseNotes; from: string };

const VERSION = /^\d+\.\d+\.\d+$/;
export const versionIn = (tag: string) => /(\d+\.\d+\.\d+)/.exec(tag)?.[1];

// ---------- The release's own files ----------

/** Characters nothing shows for: the whole of Unicode's format class (joiners, direction marks, soft hyphens, tags), its two line ends, and the fillers that are blank letters. */
const UNSEEN = /[\p{Cf}\u2028\u2029\u034f\u115f\u1160\u2800\u3164\uffa0]/gu;
/** Text without them. The joiner stays where it makes one emoji of two, which is all it is for here. */
const seen = (s: string) => s.replace(UNSEEN, (c, i: number) => (c === "\u200d" && /\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?$/u.test(s.slice(Math.max(0, i - 4), i)) && /^\p{Extended_Pictographic}/u.test(s.slice(i + 1, i + 3)) ? c : ""));

/** One word at a time, so a long text costs no more than its length. */
const WORD = /[^\s()[\]{}"'“”‘’,;=|<>]+/g;
/** A file's ending, which reads as a name in "Node.js/npm" and is no country's or anyone's. */
const FILE = /\.(?:[cm]?js|jsx|tsx?|json|css|html|toml|ya?ml|txt)$/i;
/** A word that is an address though it names no scheme: "evil.example.com/x". `bare`: also "example.com" alone, which in a text of ours is only a name. */
function isAddress(word: string, bare = false): boolean {
  const host = /^[^\p{L}\p{N}]*((?:[\p{L}\p{N}-]+\.)+(?:\p{L}{2,}|\d{1,3}))(?=([/:?#]?))/u.exec(word);
  if (!host || FILE.test(host[1])) return false;
  if (/\d$/.test(host[1])) return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host[1]) && host[2] !== "";
  return (host[2] !== "" && word.length > word.indexOf(host[1]) + host[1].length + 1) || (bare && /\.(?:com|net|org|info|biz|io|dev|app|ai|co|me|xyz|link|site|online|top|sh|gg|ly|ru|cn)$/i.test(host[1]));
}

/** Why these words can't be shown as they are, or nothing. */
function wrongIn(s: string, bare = false): string | undefined {
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(s)) return "has a line break or a control character";
  if (seen(s) !== s) return "has a character that can't be seen";
  if (/[<>]|&(?:#\w+|\w+);/.test(s)) return "has HTML in it";
  if (/:\/\/|\bwww\.|\bmailto:|\]\(/i.test(s) || (s.match(WORD) ?? []).some((w) => isAddress(w, bare))) return "has a link in it";
  if (/\*\*|`/.test(s)) return "has Markdown in it";
  return undefined;
}

function words(of: string, x: unknown, max: number): string {
  if (typeof x !== "string" || !x.trim()) throw new Error(`${of} is missing.`);
  const s = x.trim();
  if (s.length > max) throw new Error(`${of} is ${s.length} letters long, and ${max} is the most.`);
  const wrong = wrongIn(s, true);
  if (wrong) throw new Error(`${of} ${wrong}: plain words only.`);
  return s;
}

/** Reads whats-new.json, or throws what is wrong with it. A field it doesn't know is passed over, so a later release may say more. */
export function whatsNew(text: string): Said {
  if (Buffer.byteLength(text) > WORDS_BYTES) throw new Error(`It is larger than ${WORDS_BYTES / 1024} KB.`);
  let x: { line?: unknown; points?: unknown };
  try {
    x = JSON.parse(text) as typeof x;
  } catch {
    throw new Error("It isn't JSON.");
  }
  if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("It isn't one object with a line and points.");
  const line = words("The line", x.line, LONGEST.line);
  if (!Array.isArray(x.points) || !x.points.length) throw new Error("It has no points.");
  if (x.points.length > POINTS) throw new Error(`It has ${x.points.length} points, and ${POINTS} is the most.`);
  const points = x.points.map((p: { icon?: unknown; title?: unknown; words?: unknown } | null, i) => {
    const n = `Point ${i + 1}`;
    if (!p || typeof p !== "object") throw new Error(`${n} isn't an icon, a title and words.`);
    if (!NOTE_ICONS.includes(p.icon as NoteIcon)) throw new Error(`${n}'s icon isn't one of the app's: ${String(p.icon).slice(0, 40)}.`);
    return { icon: p.icon as NoteIcon, title: words(`${n}'s title`, p.title, LONGEST.title), words: words(`${n}'s words`, p.words, LONGEST.words) };
  });
  return { line, points };
}

/** Throws unless these bytes are a whole PNG of a size and shape the card and the dialog can draw. */
export function pictureOk(b: Buffer) {
  if (b.length > PICTURE_BYTES) throw new Error(`It is ${(b.length / 1024 / 1024).toFixed(1)} MB, and ${PICTURE_BYTES / 1024 / 1024} is the most.`);
  if (b.length < 45 || b.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" || b.subarray(12, 16).toString("latin1") !== "IHDR") throw new Error("It isn't a PNG.");
  if (b.subarray(-8, -4).toString("latin1") !== "IEND") throw new Error("It is cut short.");
  const [w, h] = [b.readUInt32BE(16), b.readUInt32BE(20)];
  // It stands 480 by 252 in the dialog and is cropped to 232 by 124 on the card: much wider or taller, and what it shows is cut away.
  if (w < 480 || h < 252 || w > 4096 || h > 4096) throw new Error(`It is ${w} by ${h}: 960 by 504 is the size to make, 480 by 252 the least.`);
  if (w / h < 1.6 || w / h > 2.3) throw new Error(`It is ${w} by ${h}, and it is shown at 960 by 504: too much of it would be cut away.`);
}

/** What is wrong with a folder that holds the two files, a line each; nothing when they can go up. For scripts/release.sh. */
export function folderProblems(dir: string): string[] {
  const out: string[] = [];
  for (const [name, max, check] of [[WORDS_FILE, WORDS_BYTES, (b: Buffer) => void whatsNew(b.toString("utf8"))], [PICTURE_FILE, PICTURE_BYTES, pictureOk]] as const) {
    const file = join(dir, name);
    try {
      if (!existsSync(file)) throw new Error("It isn't there.");
      // Weighed before it is read: the folder is whatever was named.
      if (statSync(file).size > max) throw new Error(`It is larger than ${max / 1024} KB.`);
      check(readFileSync(file));
    } catch (e) {
      out.push(`${name}: ${(e as Error).message}`);
    }
  }
  return out;
}

// ---------- A release's text ----------

/**
  Markdown as plain words: marks, links and HTML gone, their words kept. What can't be made plain comes back empty. The text is whatever a
  release says, so each pattern here stops at the next mark of its own kind: none goes over the same letters again for every one it meets.
*/
function plain(md: string): string {
  const s = seen(md.slice(0, BULLET_MOST))
    .replace(/\s+/g, " ")
    .replace(/<!--(?:(?!<!--|-->).)*-->/g, " ")
    .replace(/!\[[^[\]]*\]\([^()]*\)/g, " ")
    .replace(/\[([^[\]]*)\]\([^()]*\)/g, "$1")
    .replace(/<\/?[a-z][^<>]*>/gi, " ")
    // GitHub's own list of changes ends each with who made it and where.
    .replace(/ by @[\w-]+(?:\[bot\])? in https?:\/\/\S+/g, "")
    .replace(/\S+/g, (w) => {
      const at = w.search(/:\/\/|www\.|mailto:/i);
      if (at < 0) return w;
      // What stands before the address stays, its scheme doesn't: "(https://x)" leaves its bracket.
      return w[at] === ":" ? w.slice(0, at).replace(/[a-z0-9+.-]{1,40}$/i, "") : w.slice(0, at);
    })
    .replace(WORD, (w) => (isAddress(w) ? "" : w))
    .replace(/&amp;/g, "&")
    .replace(/&(?:#\w+|\w+);/g, " ")
    .replace(/\*\*|`/g, "")
    .replace(/(^| )\*([^ *](?:[^*]*[^ *])?)\*(?=\W|$)/g, "$1$2")
    .replace(/(^| )__?([^ _](?:[^_]*[^ _])?)__?(?=\W|$)/g, "$1$2")
    .replace(/[<>]/g, " ")
    .replace(/ +/g, " ")
    .replace(/ ([.,;:])(?= |$)/g, "$1")
    .trim();
  return wrongIn(s) ? "" : s;
}

/** Where a sentence ends: a stop with a new sentence after it, or nothing. "0.3.9", "e.g. this" and "⌃⇧. step" go on. */
const STOP = /[.!?](?=["”)]?\s+["“(]?[^\sa-z]|["”)]?\s*$)/;
/** The first sentence of `s`, and what follows it. */
function firstOf(s: string): [string, string] {
  const at = STOP.exec(s)?.index;
  if (at === undefined) return [s, ""];
  // The quote or bracket that closes after the stop is the sentence's own.
  const end = at + (/["”)]/.test(s[at + 1] ?? "") ? 2 : 1);
  return [s.slice(0, end), s.slice(end).trim()];
}
/** Cut at a word, with a … for the rest. */
const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max).replace(/\s+\S*$/, "").replace(/[,;:.]$/, "")}…`);
/** As many whole sentences as fit; the first alone, cut, where not even it does. */
function fit(s: string, max: number): string {
  let out = "";
  for (let rest = s; rest; ) {
    const [one, next] = firstOf(rest);
    if ((out ? out.length + 1 : 0) + one.length > max) break;
    out = out ? `${out} ${one}` : one;
    rest = next;
  }
  return out || clip(s, max);
}
const upper = (s: string) => s.replace(/^[a-z]/, (c) => c.toUpperCase());
/** Where `mark` stands in `s` outside brackets and quotes, from the left. */
function places(s: string, mark: RegExp): number[] {
  const out: number[] = [];
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '"') quoted = !quoted;
    else if (s[i] === "(") depth++;
    else if (s[i] === ")") depth = Math.max(0, depth - 1);
    else if (!depth && !quoted && mark.test(s[i]) && s[i + 1] === " ") out.push(i);
  }
  return out;
}

/** What goes on after a comma with something said of the whole: anything else after one ("nvm, Volta") is the next thing of a list. */
const GOES_ON = /^(?:as|at|by|each|even|from|if|in|instead|just|like|never|not|on|once|only|so|such as|that|through|under|unless|until|when|where|which|while|who|whose|with|without|(?:and|but|or|so) (?:a|an|each|it|no|nothing|one|the|they|you)) /;
/** What begins with one of these waits for the rest of its sentence, so it is none alone. */
const WAITS = /^(?:after|as|at|before|below|beside|for|from|if|in|on|once|since|under|until|when|while|with|without) /i;
/** Whether a long title can end at that comma: what is before it stands alone. */
const standsAlone = (title: string, comma: number) => comma >= 12 && comma <= TWO_LINES && GOES_ON.test(title.slice(comma + 2)) && !WAITS.test(title);
/** One bullet as a point: its title up to its first colon or full stop, the rest its words. A long sentence with neither is parted at its first dash, or at its first comma where it can be. */
function pointOf(bullet: string): { title: string; words: string } | undefined {
  const s = plain(bullet);
  if (!s) return undefined;
  const [first, after] = firstOf(s);
  const colon = places(first, /:/)[0] ?? -1;
  let title = colon > 0 ? first.slice(0, colon) : first.replace(/[.!?]$/, "");
  let rest = colon > 0 ? `${first.slice(colon + 2)} ${after}`.trim() : after;
  if (title.length > LONGEST.title) {
    const comma = places(title, /[,;]/)[0];
    const dash = places(title, /[—–]/)[0];
    if (dash > 12 && dash <= TWO_LINES && !(comma < dash)) {
      rest = `${title.slice(dash + 2)}${colon > 0 ? ":" : "."} ${rest}`.trim();
      title = title.slice(0, dash).trimEnd();
    } else if (comma !== undefined && standsAlone(title, comma)) {
      const more = title.slice(comma + 2).replace(/^(?:and|but|so|or) /, "");
      rest = colon > 0 ? `${more}: ${rest}` : `${more}. ${rest}`.trim();
      title = title.slice(0, comma);
    }
  }
  // Still long: it stands over two lines as it is, or is cut with all of it under it.
  if (title.length > TWO_LINES) (rest = s), (title = clip(title, LONGEST.title));
  // A command keeps its own small letter.
  return { title: /^\s*`/.test(bullet) ? title : upper(title), words: rest ? upper(fit(rest, LONGEST.words)) : "" };
}

/** The bullets under a heading that says `named`, each whole: lines wrapped under it join it, and a list inside it is left out. */
function bulletsUnder(lines: string[], named: RegExp | null): string[] {
  const out: string[] = [];
  let on = named === null;
  let open = false;
  for (const l of lines) {
    const head = /^\s{0,3}#{1,6}\s+(\S.*)$/.exec(l) ?? /^\*\*([^*]+)\*\*:?$/.exec(l.trim());
    if (head) {
      on = named === null || named.test(plain(head[1]));
      open = false;
      continue;
    }
    if (!on) continue;
    const item = /^(\s?)[-*+]\s+(\S.*)$/.exec(l);
    if (item) {
      out.push(item[2]);
      open = true;
    } else if (/^\s+[-*+]\s/.test(l) || !l.trim()) open = false;
    else if (open && out[out.length - 1].length < BULLET_MOST) out[out.length - 1] += ` ${l.trim()}`;
  }
  return out;
}

/** A sentence on how to get a release, not on what is in it. */
const HOW_TO = /^update from \d|\brestart to update\b|\b(?:download|run) the new (?:dmg|zip|setup)\b/i;
/** Notes from a release's Markdown: its first sentence with bold in it, else its first that isn't how to update, then four bullets under Added, else Changed, else of any list. */
export function notesFromText(md = ""): Said {
  // GitHub ends the notes it writes with a line that is only a link.
  const lines = md.slice(0, TEXT_MOST).replace(/\r/g, "").replace(/```[\s\S]*?(?:```|$)/g, "").split("\n").map((l) => l.trimEnd().slice(0, BULLET_MOST)).filter((l) => !/^\W*full changelog\W/i.test(l));
  // The words before the first list or section, sentence by sentence, with a mark kept where each has bold.
  const lead: string[] = [];
  for (const l of lines) {
    if (/^\s{0,3}#{1,6}\s/.test(l) ? lead.some(Boolean) : /^\s*(?:[-*+]|\d+\.)\s/.test(l)) break;
    if (/^\s{0,3}#{1,6}\s/.test(l) || /^\s*[-*_]{3,}\s*$/.test(l)) continue;
    lead.push(l.trim());
  }
  const marked = lead.join(" ").replace(/\s+/g, " ").slice(0, LEAD_MOST).replace(/\*\*(?=\S)([^*]+?)\*\*/g, "\u0001$1\u0002").trim();
  let line = "";
  for (let rest = marked.replace(/([.!?])\u0002/g, "\u0002$1"); rest; ) {
    const at = /[.!?](?=["”)]?\s+["“(]?\u0001?[^\sa-z]|["”)]?\s*$)/.exec(rest)?.index;
    const one = at === undefined ? rest : rest.slice(0, at + 1);
    rest = at === undefined ? "" : rest.slice(at + 1).trim();
    const said = plain(one.replace(/[\u0001\u0002]/g, ""));
    // Ours begin with how to update, which the button under them says.
    if (!said || HOW_TO.test(said)) continue;
    if (one.includes("\u0001")) {
      line = said;
      break;
    }
    line ||= said;
  }
  const points: Said["points"] = [];
  for (const h of [/^added\b/i, /^changed\b/i, null]) {
    for (const b of bulletsUnder(lines, h)) {
      const p = pointOf(b);
      if (p) points.push(p);
      if (points.length === POINTS) break;
    }
    if (points.length) break;
  }
  return { line: clip(upper(line || points[0]?.title || ""), LONGEST.line), points };
}

// ---------- Where they are kept and asked for ----------

/** How notes are asked for: GitHub's API for the releases, and a file of one of them, up to so many bytes (updates.ts, with its sign-in for a private repository). */
export type Feed = { json: <T>(path: string) => Promise<T>; file: (asset: NotesAsset, max: number) => Promise<Buffer> };

export class NotesShelf {
  private readonly dir: string;
  private readonly repo?: string;
  private readonly feed: Feed;
  /** Read in this run: older ones, which aren't kept on disk, and their pictures. */
  private mem = new Map<string, Kept & { png?: Buffer }>();
  /** The one page of releases, once it was asked for. */
  private page?: NotesRelease[];
  private asking = new Map<string, Promise<ReleaseNotes>>();

  constructor(home: string, repo: string | undefined, feed: Feed) {
    this.dir = join(home, "updates", "notes");
    this.repo = repo;
    this.feed = feed;
  }

  /** The notes of a version that are here already, asking nothing. */
  has(version: string): ReleaseNotes | undefined {
    return this.kept(version)?.notes;
  }

  private kept(version: string): (Kept & { png?: Buffer }) | undefined {
    if (!VERSION.test(version)) return undefined;
    const mem = this.mem.get(version);
    if (mem) return mem;
    try {
      const k = JSON.parse(readFileSync(join(this.dir, `${version}.json`), "utf8")) as Kept;
      const n = k.notes;
      if (n?.version !== version || typeof n.line !== "string" || !Array.isArray(n.points)) return undefined;
      const { picture, ...rest } = n;
      const got: Kept = { from: String(k.from), notes: picture && existsSync(join(this.dir, `${version}.png`)) ? { ...rest, picture } : rest };
      this.mem.set(version, got);
      return got;
    } catch {
      return undefined;
    }
  }

  /** What a release's notes are made from: another text, or another file, and they are read again. */
  private static madeFrom(r: NotesRelease) {
    const files = [WORDS_FILE, PICTURE_FILE].map((n) => r.assets.find((a) => a.name === n)).map((a) => (a ? `${a.id}:${a.size}` : "-"));
    return createHash("sha256").update(JSON.stringify([r.body ?? "", r.published_at ?? "", ...files])).digest("hex").slice(0, 32);
  }

  /** Reads one release's notes, its files with them where it carries any. `keep`: on disk too, for the next start. */
  read(r: NotesRelease, keep = false): Promise<ReleaseNotes> {
    const version = versionIn(r.tag_name);
    if (!version) return Promise.reject(new Error(`${r.tag_name} isn't a version.`));
    const from = NotesShelf.madeFrom(r);
    const had = this.kept(version);
    if (had?.from === from) {
      // Read by a press on What's new before a look had said that it is the latest: kept for the next start from here on.
      if (keep && !existsSync(join(this.dir, `${version}.json`))) this.write(version, had, had.png);
      return Promise.resolve(had.notes);
    }
    const under = this.asking.get(version);
    // One under way that isn't to be kept, and this one is: the same answer, then kept.
    if (under) return keep ? under.then(() => this.read(r, true)) : under;
    const going = this.fetch(r, version, from, keep).finally(() => this.asking.delete(version));
    this.asking.set(version, going);
    return going;
  }

  private async fetch(r: NotesRelease, version: string, from: string, keep: boolean): Promise<ReleaseNotes> {
    const asset = (name: string) => r.assets.find((a) => a.name === name);
    /** A file that didn't come may come another time; one that came and is wrong stays wrong. */
    let missed = false;
    const file = async <T>(name: string, max: number, read: (b: Buffer) => T): Promise<T | undefined> => {
      const a = asset(name);
      if (!a) return undefined;
      if (a.size > max) return void console.error(`[updates] ${name} of ${version} isn't used: it is larger than ${max / 1024} KB.`);
      let b: Buffer;
      try {
        b = await this.feed.file(a, max);
      } catch (e) {
        missed = true;
        return void console.error(`[updates] ${name} of ${version} didn't come: ${(e as Error).message}`);
      }
      try {
        // GitHub's own sum, where it gives one: what is shown is what was published.
        const sum = a.digest?.startsWith("sha256:") ? a.digest.slice(7).toLowerCase() : undefined;
        if (sum && createHash("sha256").update(b).digest("hex") !== sum) throw new Error("It isn't the file the release names.");
        return read(b);
      } catch (e) {
        return void console.error(`[updates] ${name} of ${version} isn't used: ${(e as Error).message}`);
      }
    };
    const [said, png] = await Promise.all([file(WORDS_FILE, WORDS_BYTES, (b) => whatsNew(b.toString("utf8"))), file(PICTURE_FILE, PICTURE_BYTES, (b) => (pictureOk(b), b))]);
    const at = r.published_at ? Date.parse(r.published_at) : NaN;
    const page = /^https:\/\//.test(r.html_url ?? "") ? { url: r.html_url } : {};
    const notes: ReleaseNotes = { version, ...(Number.isFinite(at) ? { at } : {}), ...page, ...(said ?? notesFromText(r.body)), ...(png ? { picture: true as const } : {}) };
    const kept: Kept = { notes, from: missed ? "" : from };
    this.mem.set(version, { ...kept, png });
    if (keep) this.write(version, kept, png);
    return notes;
  }

  private write(version: string, kept: Kept, png?: Buffer) {
    try {
      mkdirSync(this.dir, { recursive: true });
      const [words, picture] = [join(this.dir, `${version}.json`), join(this.dir, `${version}.png`)];
      if (png) (writeFileSync(`${picture}.new`, png), renameSync(`${picture}.new`, picture));
      else rmSync(picture, { force: true });
      writeFileSync(`${words}.new`, JSON.stringify(kept, null, 2));
      renameSync(`${words}.new`, words);
      const all = readdirSync(this.dir).flatMap((f) => /^(\d+\.\d+\.\d+)\.json$/.exec(f)?.[1] ?? []).sort((a, b) => (newerVersion(a, b) ? -1 : 1));
      for (const old of all.slice(KEEP)) for (const ext of ["json", "png"]) rmSync(join(this.dir, `${old}.${ext}`), { force: true });
    } catch (e) {
      // A folder that can't be written to: they are here for this run all the same.
      console.error(`[updates] the notes of ${version} weren't kept: ${(e as Error).message}`);
    }
  }

  picture(version: string): { mime: "image/png"; data: string } | null {
    const k = this.kept(version);
    if (!k?.notes.picture) return null;
    try {
      const b = k.png ?? readFileSync(join(this.dir, `${version}.png`));
      return { mime: "image/png", data: b.toString("base64") };
    } catch {
      return null;
    }
  }

  /** The versions there is something to say of, the newest first: those on the page of releases, or while none was asked for those kept here. */
  private known(): string[] {
    const page = (this.page ?? []).flatMap((r) => versionIn(r.tag_name) ?? []);
    return [...new Set(this.page ? page : this.mem.keys())].sort((a, b) => (newerVersion(a, b) ? -1 : 1));
  }

  /** Notes with what is on either side of them. */
  private beside(notes: ReleaseNotes, current: string, latest?: string): NotesView {
    const v = notes.version;
    const all = [...new Set([...this.known(), ...(latest ? [latest] : [])])].sort((a, b) => (newerVersion(a, b) ? -1 : 1));
    const newer = all.filter((x) => newerVersion(x, v)).at(-1);
    const below = all.find((x) => newerVersion(v, x));
    // Before the list was asked for, the one before it is named only where its number says that it is: 0.3.9 before 0.3.10 or 0.4.0.
    const older = this.page ? below : follows(current, v) ? current : true;
    return { notes, ...(older ? { older } : {}), ...(newer ? { newer } : {}) };
  }

  /**
    The notes of `version`, or with `older` of the release before it. What is here is answered from here; `ask` says whether the feed may
    be asked for the rest. A release that can't be had leaves the one it was asked from.
  */
  async view(version: string, o: { older?: boolean; ask: boolean; current: string; latest?: string }): Promise<NotesView> {
    const stay = (missing: NotesView["missing"]): NotesView => {
      const here = this.has(version);
      return { ...(here ? this.beside(here, o.current, o.latest) : {}), missing };
    };
    const reach = (e: unknown) => stay((e as { status?: number }).status === 404 ? "none" : "offline");
    if (o.older && !this.page) {
      if (!o.ask) return stay("off");
      if (!this.repo) return stay("none");
      try {
        const all = await this.feed.json<NotesRelease[]>(`/repos/${this.repo}/releases?per_page=${PAGE}`);
        this.page = (Array.isArray(all) ? all : []).filter((r) => r && !r.draft && !r.prerelease && typeof r.tag_name === "string" && versionIn(r.tag_name) && Array.isArray(r.assets));
      } catch (e) {
        return reach(e);
      }
    }
    const want = o.older ? this.known().find((x) => newerVersion(version, x)) : version;
    if (!want) return stay("none");
    const here = this.has(want);
    if (here) return this.beside(here, o.current, o.latest);
    if (!o.ask) return stay("off");
    if (!this.repo) return stay("none");
    try {
      const r = this.page?.find((x) => versionIn(x.tag_name) === want) ?? (await this.feed.json<NotesRelease>(`/repos/${this.repo}/releases/tags/v${want}`));
      // A feed that answers with another release hasn't answered: its notes would stand under a name that isn't theirs.
      if (typeof r?.tag_name !== "string" || versionIn(r.tag_name) !== want || !Array.isArray(r.assets)) return stay("none");
      return this.beside(await this.read(r, want === o.current || want === o.latest), o.current, o.latest);
    } catch (e) {
      return reach(e);
    }
  }
}

/** Whether `b` is the very next number after `a`: 0.3.10, 0.4.0 or 1.0.0 after 0.3.9. */
function follows(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  return (y[0] === x[0] && y[1] === x[1] && y[2] === x[2] + 1) || (y[0] === x[0] && y[1] === x[1] + 1 && y[2] === 0) || (y[0] === x[0] + 1 && y[1] === 0 && y[2] === 0);
}
