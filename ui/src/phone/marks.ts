/*
  A bot's words as the phone draws them: bold, lists, code and links, and nothing else. They are read into plain pieces here and built as
  elements (Marks.tsx), never as HTML: a bot repeats what strangers wrote, and a page that can answer for the person must run none of it.
  Whatever isn't one of the four stays as it was written. No React here, so plain Node can test it (engine/test/phone-page-marks.test.ts).
*/

export type Bit = { is: "text"; text: string } | { is: "code"; text: string } | { is: "bold"; bits: Bit[] } | { is: "link"; to: string; text: string; /** Where it really goes, for one whose words don't say just that. */ host?: string };
export type Block = { is: "words"; bits: Bit[] } | { is: "code"; text: string } | { is: "list"; items: { bits: Bit[]; deep: number; /** Its number, in a list that has them. */ n?: number }[] };

/** An address the phone may open: a page of the web, with nobody's name or password in it. */
export function pageAt(s: string): string | undefined {
  if (!/^https?:\/\//i.test(s)) return undefined;
  try {
    const u = new URL(s);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password && u.hostname ? u.href : undefined;
  } catch {
    return undefined;
  }
}
/**
  The site a link opens, unless its words are that very site or an address on it. A bot writes what it read, and "Open paypal.com" can lead
  anywhere: so whatever else the words are, the site stands after them (Marks.tsx). Letters that aren't plain ones come as the web itself
  writes them (xn--…), in which none looks like another.
*/
function hostOf(label: string, to: string): { host?: string } {
  const { host, protocol } = new URL(to);
  const [, said, rest] = /^(?:https?:\/\/)?([^\s/?#]+)([/?#]\S*)?$/i.exec(label) ?? [];
  if (said?.toLowerCase() !== host) return { host };
  // An address on it is that very one: "site.example/→bank.example" isn't.
  return !rest || pageAt(/^https?:/i.test(label) ? label : `${protocol}//${label}`) === to ? {} : { host };
}
/** A link's own words, without what turns the letters round it or shows as nothing. */
const labelOf = (s: string) => s.replace(/\*\*|`/g, "").replace(/[\p{Cc}\p{Cf}]/gu, "").trim();

const text = (out: Bit[], s: string) => {
  if (!s) return;
  const last = out.at(-1);
  if (last?.is === "text") last.text += s;
  else out.push({ is: "text", text: s });
};

/** The bits of a line or a paragraph. `plain`: inside bold, where bold means nothing more. */
export function bitsOf(s: string, plain = false): Bit[] {
  const out: Bit[] = [];
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    // Code first: nothing in it is anything else.
    const code = /^(`+)(?!`)([^]*?[^`])\1(?!`)/.exec(rest);
    if (code) {
      out.push({ is: "code", text: /^ .*[^ ].* $/s.test(code[2]) ? code[2].slice(1, -1) : code[2] });
      i += code[0].length;
      continue;
    }
    if (rest[0] === "`") {
      const ticks = /^`+/.exec(rest)![0];
      text(out, ticks);
      i += ticks.length;
      continue;
    }
    if (!plain) {
      const bold = /^\*\*(?=\S)([^]*?\S)\*\*/.exec(rest);
      if (bold) {
        out.push({ is: "bold", bits: bitsOf(bold[1], true) });
        i += bold[0].length;
        continue;
      }
    }
    const link = /^\[([^\][\n]{1,300})\]\(<?([^\s()<>]+(?:\([^\s()<>]*\)[^\s()<>]*)*)>?(?:\s+"[^"\n]*")?\)/.exec(rest);
    const to = link && pageAt(link[2]);
    if (link && to) {
      const label = labelOf(link[1]);
      out.push({ is: "link", to, text: label || new URL(to).host, ...(label ? hostOf(label, to) : {}) });
      i += link[0].length;
      continue;
    }
    if (/^https?:\/\//i.test(rest) && !/[\p{L}\p{N}]/u.test(s[i - 1] ?? "")) {
      // The mark that ends the sentence isn't the address's, nor a bracket it didn't open.
      let at = /^[^\s<>"`]+/.exec(rest)![0].replace(/\*\*.*$/, "").replace(/[.,;:!?'’”…]+$/, "");
      while (at.endsWith(")") && at.split(")").length > at.split("(").length) at = at.slice(0, -1).replace(/[.,;:!?]+$/, "");
      const bare = pageAt(at);
      if (bare) {
        out.push({ is: "link", to: bare, text: at, ...hostOf(at, bare) });
        i += at.length;
        continue;
      }
    }
    // On to the next letter that could begin something.
    const next = rest.slice(1).search(/[`*[]|https?:\/\//i);
    const to2 = next < 0 ? rest.length : next + 1;
    text(out, rest.slice(0, to2));
    i += to2;
  }
  return out;
}

const ITEM = /^(\s*)(?:[-*+•]|(\d{1,4})[.)])\s+(\S.*)$/;
/** A bot's words as blocks. One that is still being written reads the same way: code that isn't closed yet is code to its end. */
export function blocksOf(said: string): Block[] {
  const lines = said.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let words: string[] = [];
  const flush = () => {
    const t = words.join("\n").replace(/^\n+|\s+$/g, "");
    words = [];
    if (t) out.push({ is: "words", bits: bitsOf(t) });
  };
  for (let i = 0; i < lines.length; i++) {
    const fence = /^\s*(```+|~~~+)[^`]*$/.exec(lines[i]);
    if (fence) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !(lines[i].trim().startsWith(fence[1]) && !lines[i].trim().slice(fence[1].length).trim()); i++) code.push(lines[i]);
      out.push({ is: "code", text: code.join("\n") });
      continue;
    }
    const item = ITEM.exec(lines[i]);
    if (item) {
      flush();
      const deep = Math.min(3, Math.floor(item[1].replace(/\t/g, "  ").length / 2));
      const one = { bits: bitsOf(item[3]), deep, ...(item[2] ? { n: Number(item[2]) } : {}) };
      const last = out.at(-1);
      if (last?.is === "list") last.items.push(one);
      else out.push({ is: "list", items: [one] });
      continue;
    }
    // A line under an item and in from the edge goes on with it.
    const last = out.at(-1);
    if (last?.is === "list" && !words.length && /^\s{2,}\S/.test(lines[i])) {
      const bits = last.items.at(-1)!.bits;
      text(bits, "\n");
      for (const b of bitsOf(lines[i].trim())) b.is === "text" ? text(bits, b.text) : bits.push(b);
      continue;
    }
    if (!lines[i].trim()) {
      flush();
      continue;
    }
    // A heading reads as a line in bold.
    const head = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(lines[i]);
    if (head?.[1]) {
      flush();
      out.push({ is: "words", bits: [{ is: "bold", bits: bitsOf(head[1].replace(/\*\*/g, ""), true) }] });
      continue;
    }
    words.push(lines[i]);
  }
  flush();
  return out;
}
