/*
  What people and bots write on GitHub and Linear (a pull request's or an issue's description, a comment), made into the
  markdown the app's own renderer draws (GhWords.tsx). GitHub hides some of it (HTML comments, the link definitions bots keep
  their data in) and takes HTML beside the markdown (tables, links, folds), which that renderer has no words for: the hidden
  parts are left out here, and the HTML it knows becomes markdown. No HTML is ever drawn as HTML and no picture is
  fetched: a picture is a link to it. Code stays as written. No React here, so a test runs it as it is.
*/

/** Markdown, or a part GitHub shows folded (<details>) under its summary. */
export type GhPart = { md: string } | { fold: string; parts: GhPart[] };

/** A line the writer broke inside a paragraph. GitHub keeps those breaks and the renderer joins such lines, so they travel as this character (GhWords.tsx draws it as a new line). */
export const BREAK = "\u2028";

// Code is lifted out while the words around it change, and stands as its number between two private characters.
const HELD = /[\uE000-\uE003]/g;
const FENCE = /\uE002(\d+)\uE003/;
const CODE = /\uE000(\d+)\uE001/g;
/** An HTML comment (one left open hides the rest, as on GitHub), a fence, or `code` inside one paragraph. */
const APART = /<!--[\s\S]*?(?:-->|$)|(?<=^|\n)([ \t>]*)(`{3,}|~{3,})([^\n`]*)(?:\n([\s\S]*?))??(?:\n[ \t>]*\2[`~]*[ \t]*(?=\n|$)|$)|(?<!`)(`+)(?!`)((?:(?!\n[ \t]*\n)[\s\S])*?)(?<!`)\5(?!`)/g;
/** `[name]: address`, a line GitHub never shows. A footnote's (`[^1]:`) is words, and stays. */
const DEFINED = /^ {0,3}\[([^\]\n^][^\]\n]*)\]:[ \t]*(?:\n[ \t]*)?(\S+)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*$/gm;
const PICTURE = /!\[([^[\]]*)\]\(\s{0,20}<?([^()\s<>]*)>?(?:\s{1,20}"[^"\n]*")?\s{0,20}\)/g;
const TAG = /<(\/?)([a-z][a-z0-9-]*)(?=[\s/>])((?:"[^"]*"|'[^']*'|[^"'<>])*)>/gi;

const WRAPS: Record<string, string> = { b: "**", strong: "**", i: "*", em: "*", del: "~~", s: "~~", strike: "~~" };
const LINES = new Set(["p", "div", "center", "section", "picture", "figure", "figcaption", "dl", "dt", "dd"]);
/** Tags that hold words worth keeping and say nothing the renderer can. */
const PLAIN = new Set(["a", "sub", "sup", "span", "font", "ins", "u", "small", "big", "mark", "abbr", "cite", "q", "var", "time", "source", "thead", "tbody", "tfoot", "caption", "colgroup", "col", "summary", "details", "table", "tr", "td", "th", "ul", "ol", "li", "blockquote", "pre", "code", "kbd", "samp", "tt", "h1", "h2", "h3", "h4", "h5", "h6"]);
/** A name that isn't HTML's (`Map<string>`) is the writer's own words and stays; a custom element's has a dash. */
const known = (tag: string) => Object.hasOwn(WRAPS, tag) || LINES.has(tag) || PLAIN.has(tag) || tag.includes("-");
/** Tags with nothing of their own to say: a table's rows are its table's, with or without a <tbody> round them. */
const PASSED = new Set(["source", "col", "colgroup", "thead", "tbody", "tfoot"]);
/** Tags open inside one another past this are left out: nobody writes so many, and each costs a pass over what it holds. */
const DEEPEST = 60;

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", middot: "·", bull: "•", copy: "©", reg: "®", trade: "™", larr: "←", rarr: "→", check: "✓", times: "×", laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", zwnj: "", zwj: "" };
/** `&lt;` as "<"; one that decodes to a mark of markdown's stays a character. */
const decoded = (s: string, mark = true) =>
  s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, dec?: string, hex?: string, name?: string) => {
    const n = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
    const c = name ? (Object.hasOwn(NAMED, name) ? NAMED[name] : undefined) : n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : undefined;
    return c === undefined ? all : mark && /^[\\`*_[\]#~|]$/.test(c) ? `\\${c}` : c;
  });
const attr = (attrs: string, name: string) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(attrs);
  return m ? decoded(m[1] ?? m[2] ?? m[3] ?? "", false).trim() : undefined;
};
const web = (href: string | undefined) => (href && /^(?:https?:|mailto:)/i.test(href) ? href.replace(/[\s()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`) : undefined);
/** Words on one line; a <br> in them stays. */
const flat = (s: string) => s.replace(/[^\S\u2028]+/g, " ").replace(/ ?\u2028 ?/g, BREAK).trim();

type Frame = { tag: string; attrs: string; out: string; parts?: GhPart[]; summary?: string; rows?: string[][]; count?: number };

/** What someone wrote, as the parts the app draws, or none when all of it was hidden. `picture` names a picture its writer gave no name. */
export function ghParts(text: string, picture = "Picture"): GhPart[] {
  const held: string[] = [];
  const hold = (s: string) => held.push(s) - 1;
  const src = text
    .replace(/\r\n?/g, "\n")
    .replace(HELD, "")
    .replace(APART, (all, lead: string | undefined, fence: string | undefined, lang: string | undefined, code: string | undefined, _ticks: string | undefined, inline: string | undefined) => {
      if (fence !== undefined) {
        // Its lines lose the quote marks or the indent its own line has: they come back with the place it ends up in.
        const body = (code ?? "").split("\n").map((l) => (l.startsWith(lead!) ? l.slice(lead!.length) : l.replace(/^[ \t]*>[ \t]?/, lead!.includes(">") ? "" : "$&")));
        return `${lead}\uE002${hold([`${fence}${lang}`, ...body, fence].join("\n"))}\uE003`;
      }
      return inline === undefined ? "" : `\uE000${hold(all.replace(/\n/g, " "))}\uE001`;
    });

  const links = new Map<string, string>();
  const named = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const md = src
    .replace(DEFINED, (_all, name: string, to: string) => {
      if (!links.has(named(name))) links.set(named(name), to.replace(/^<(.*)>$/, "$1"));
      return "";
    })
    .replace(/^((?:[ \t]*>)+[ \t]*)\[!(note|tip|important|warning|caution)\][ \t]*$/gim, (_all, lead: string, kind: string) => `${lead}**${kind[0].toUpperCase()}${kind.slice(1).toLowerCase()}**`)
    .replace(PICTURE, (all, alt: string, to: string, at: number, whole: string) => {
      const name = alt.trim() || picture;
      // A badge is a picture inside a link: its name is the link's words.
      if (whole[at - 1] === "[" && whole[at + all.length] === "]") return name;
      return web(to) ? `[${name}](${web(to)})` : name;
    })
    .replace(/\[([^[\]\n]+)\](?:\[([^[\]\n]*)\])?(?![[(:])/g, (all, words: string, name: string | undefined) => {
      const to = links.get(named(name || words));
      return to === undefined ? all : `[${words}](${to})`;
    });

  const put = (s: string) => backIn(brokenLines(s), held);
  const stack: Frame[] = [{ tag: "", attrs: "", out: "", parts: [] }];
  const top = () => stack[stack.length - 1];
  const flush = (f: Frame) => {
    const said = put(f.out);
    if (said) f.parts!.push({ md: said });
    f.out = "";
  };
  const close = () => {
    const f = stack.pop()!;
    const to = top();
    const words = flat(f.out);
    const mark = WRAPS[f.tag];
    if (f.tag === "details") {
      const said = f.summary ?? "";
      if (to.parts) {
        flush(f);
        flush(to);
        // One with nothing in it but hidden text has nothing to open.
        if (f.parts!.length) to.parts.push({ fold: ghPlain(put(said)), parts: f.parts! });
        else to.out += `\n\n${said}\n\n`;
      } else to.out += `\n\n${said ? `**${said}**` : ""}\n\n${f.out}\n\n`;
    } else if (f.tag === "summary" && to.tag === "details") to.summary = words;
    else if (f.tag === "table") to.out += `\n\n${tableOf(f.rows!)}\n\n`;
    else if (f.tag === "tr") to.rows?.push(f.rows![0]) ?? (to.out += f.rows![0].join(" "));
    else if (f.tag === "td" || f.tag === "th") {
      // A cell with no <tr> round it stands in the row before it, or begins the table's first: GitHub takes a table written so.
      if (to.rows && !to.rows.length) to.rows.push([]);
      to.rows ? to.rows.at(-1)!.push(FENCE.test(f.out) ? f.out : words) : (to.out += ` ${words} `);
    }
    else if (f.tag === "a") {
      const href = web(attr(f.attrs, "href"));
      to.out += words && href ? `[${words.replace(/\[([^[\]]*)\]\([^()]*\)/g, "$1")}](${href})` : words;
    } else if (mark) to.out += words ? `${/^\s/.test(f.out) ? " " : ""}${mark}${words}${mark}${/\s$/.test(f.out) ? " " : ""}` : f.out;
    else if (/^(?:code|kbd|samp|tt)$/.test(f.tag)) to.out += words && !HELD_AT.test(words) ? `\uE000${hold(tick(plainText(words)))}\uE001` : f.out;
    else if (f.tag === "pre") to.out += FENCE.test(f.out) ? f.out : `\n\n\uE002${hold(`\`\`\`\`\n${plainText(f.out.replace(CODE, (_all, n: string) => held[Number(n)].replace(/^`+ ?| ?`+$/g, ""))).replace(/^\n|\n$/g, "")}\n\`\`\`\``)}\uE003\n\n`;
    else if (/^h[1-6]$/.test(f.tag)) to.out += words ? `\n\n${"#".repeat(Number(f.tag[1]))} ${words}\n\n` : "";
    else if (f.tag === "blockquote") to.out += `\n\n${brokenLines(f.out).split("\n").map((l) => `> ${l}`).join("\n")}\n\n`;
    else if (f.tag === "li") {
      const lead = to.tag === "ol" ? `${(to.count = (to.count ?? 0) + 1)}. ` : "- ";
      const item = brokenLines(f.out).split("\n").filter((l) => l.trim()).map((l, i) => (i ? `  ${l}` : l.trimStart())).join("\n");
      if (item) to.out += `${to.out.endsWith("\n") || !to.out ? "" : "\n"}${lead}${item}\n`;
    } else if (f.tag === "ul" || f.tag === "ol") to.out += `${to.tag === "li" ? "\n" : "\n\n"}${f.out.replace(/^\n+/, "")}\n`;
    else if (LINES.has(f.tag)) to.out += `\n\n${FENCE.test(f.out) || /\n[ \t]*\n/.test(f.out.trim()) ? f.out : words}\n\n`;
    else to.out += f.out;
  };
  const say = (words: string) => {
    const f = top();
    // Between a table's or a list's tags stands only the room its writer left.
    if (f.rows || f.tag === "ul" || f.tag === "ol") {
      if (f.rows || !words.trim()) return;
    }
    f.out += words;
  };

  let at = 0;
  for (const m of md.matchAll(TAG)) {
    const tag = m[2].toLowerCase();
    if (tag !== "br" && tag !== "hr" && tag !== "img" && !known(tag)) continue;
    say(decoded(md.slice(at, m.index)));
    at = m.index + m[0].length;
    if (tag === "br") say(BREAK);
    else if (tag === "hr") say("\n\n---\n\n");
    else if (tag === "img") {
      // An empty name says the picture is only decoration.
      const name = attr(m[3], "alt") ?? picture;
      const to = web(attr(m[3], "src"));
      if (name) say(to && !stack.some((f) => f.tag === "a") ? `[${name.replace(/[[\]]/g, "")}](${to})` : name);
    } else if (m[1]) {
      const from = stack.findLastIndex((f) => f.tag === tag);
      if (from > 0) while (stack.length > from) close();
    } else if (!PASSED.has(tag) && !m[3].endsWith("/") && stack.length < DEEPEST) {
      // HTML lets these be left open: the next one closes the last.
      if ((tag === "li" || tag === "p" || tag === "tr") && top().tag === tag) close();
      if ((tag === "td" || tag === "th" || tag === "tr") && /^t[dh]$/.test(top().tag)) close();
      if (tag === "tr" && top().tag === "tr") close();
      const parts = tag === "details" && top().parts ? { parts: [] } : {};
      stack.push({ tag, attrs: m[3], out: "", ...parts, ...(tag === "table" ? { rows: [] } : tag === "tr" ? { rows: [[]] } : {}) });
    }
  }
  say(decoded(md.slice(at)));
  while (stack.length > 1) close();
  flush(stack[0]);
  return stack[0].parts!;
}

/** What the app's renderer can take: quotes inside quotes past this overflow it, and one paragraph past this (marks and all) holds the window. */
const DEEP_QUOTE = 40;
const LONG_LINE = 10_000;
/** Whether these words can be drawn as markdown. Nobody writes what can't be, but anyone may put it on a public repository; it is shown as plain text. */
export function drawable(md: string): boolean {
  let fence: string | undefined;
  return md.split("\n").every((line) => {
    const m = /^[ \t>]*(`{3,}|~{3,})/.exec(line);
    const quotes = /^[ \t>]*/.exec(line)![0].split(">").length - 1;
    if (quotes > DEEP_QUOTE) return false;
    if (fence ? m && m[1].startsWith(fence) : m) fence = fence ? undefined : m![1];
    return Boolean(fence) || line.length <= LONG_LINE;
  });
}

const HELD_AT = /[\uE000\uE002]/;
/** Characters as they are, for code: what was kept from being a mark is only itself there. */
const plainText = (s: string) => s.replace(/\\([\\`*_[\]#~|])/g, "$1").replaceAll(BREAK, "\n");
const tick = (s: string) => (s.includes("`") ? `\`\` ${s} \`\`` : `\`${s}\``);

/** A table in markdown; one of a single row, or with a block of code in it, only lays its words out, so they stand one after another. */
function tableOf(rows: string[][]): string {
  const said = rows.filter((r) => r.length);
  if (said.length < 2 || said.flat().some((c) => FENCE.test(c))) return said.flat().filter(Boolean).join("\n\n");
  const wide = Math.max(...said.map((r) => r.length));
  const row = (r: string[]) => `| ${Array.from({ length: wide }, (_, k) => (r[k] ?? "").replace(/(?<!\\)\|/g, "\\|")).join(" | ")} |`;
  return [row(said[0]), `|${" --- |".repeat(wide)}`, ...said.slice(1).map(row)].join("\n");
}

const QUOTED = /^((?: {0,3}>[ \t]?)*)(.*)$/s;
/** A line that starts something of its own, so it never goes on from the one above. */
const STARTS = /^\s*(?:#{1,6}(?:\s|$)|(?:[-*+]|\d{1,9}[.)])(?:\s|$)|([-*_])(?:[ \t]*\1){2,}[ \t]*$|\uE002)/;
const HEAD = /^\s*(?:#{1,6}\s|([-*_])(?:[ \t]*\1){2,}[ \t]*$|\uE002)/;
const UNDER_HEAD = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-*:?\s*)*\|?\s*$/;

/** The lines of one paragraph on one line, a BREAK where each ended. */
function brokenLines(s: string): string {
  const out: string[] = [];
  const lines = s.split("\n").map((l) => l.trimEnd());
  let table = false;
  let tabled = false;
  lines.forEach((line, i) => {
    const [, quote, words] = QUOTED.exec(line)!;
    const next = lines[i + 1];
    const heads = words.includes("|") && next !== undefined && next.includes("|") && next.includes("-") && UNDER_HEAD.test(QUOTED.exec(next)![2]);
    table = heads || (table && words.includes("|"));
    const last = out.at(-1);
    const [, wasQuote, was] = QUOTED.exec(last ?? "")!;
    const goesOn = last !== undefined && was.trim() && words.trim() && !table && !tabled && !STARTS.test(words) && !HEAD.test(was) && quote.replace(/\s/g, "") === wasQuote.replace(/\s/g, "");
    if (goesOn) out[out.length - 1] = `${last.replace(/\\$/, "")}${BREAK}${words.trimStart()}`;
    else out.push(line);
    tabled = table;
  });
  return out.join("\n").replace(/\n(?:[ \t]*\n){2,}/g, "\n\n").replace(/^(?:[ \t]*\n)+|\s+$/g, "");
}

/** The code back in its places, a fence's lines each behind the quote or the indent its first has. */
const backIn = (s: string, held: string[]) =>
  s
    .split("\n")
    .map((line) => {
      const m = FENCE.exec(line);
      return m ? held[Number(m[1])].split("\n").map((l) => line.slice(0, m.index) + l).join("\n") + line.slice(m.index + m[0].length) : line;
    })
    .join("\n")
    .replace(CODE, (_all, n: string) => held[Number(n)]);

/** Markdown as words on one line: links by their words, no marks. `code` keeps its ticks, for a line that draws them. */
export function ghPlain(md: string): string {
  const code: string[] = [];
  // It is one line of words: past this nobody reads on, and the marks aren't looked for either.
  return md
    .slice(0, 4000)
    .replaceAll(BREAK, " ")
    .replace(/(`+)(?!`)[^\n]*?[^`]\1(?!`)/g, (c) => `\uE000${code.push(c) - 1}\uE001`)
    .replace(/\[([^[\]]*)\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*(?:\s+"[^"\n]*")?\)/g, "$1")
    .replace(/<((?:https?:\/\/|mailto:)[^\s<>]+)>/gi, "$1")
    .replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, (_all, c: string) => `\uE000${code.push(c) - 1}\uE001`)
    .replace(/\*\*|~~|(?<!\w)__(?=\S)|(?<=\S)__(?!\w)/g, "")
    .replace(/(?<![\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])|(?<![\w_])_(?=\S)([^\n]*?\S)_(?![\w_])/g, (_all, a?: string, b?: string) => a ?? b ?? "")
    .replace(CODE, (_all, n: string) => code[Number(n)])
    .replace(/\s+/g, " ")
    .trim();
}
