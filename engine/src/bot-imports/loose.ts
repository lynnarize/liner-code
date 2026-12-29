/*
  The settings files two other apps keep, read as plain values: OpenClaw's (JSON5) and one part of Hermes' config.yaml. Only what those
  apps write themselves is known. Anything else throws, and the review says that part couldn't be read, rather than guessing at a
  command that would run here. Nothing is ever looked up or run while reading.
*/

/** How deep either may go: a real one goes to about six. */
const DEEP = 40;

/** JSON as people write it by hand: comments, commas at the end, names without quotes, single quotes. */
export function json5(text: string): unknown {
  const s = text.replace(/^\ufeff/, "");
  let i = 0;
  const no = (): never => {
    throw new Error("not JSON5");
  };
  const gap = () => {
    for (;;) {
      while (i < s.length && /\s/.test(s[i])) i++;
      if (s.startsWith("//", i)) while (i < s.length && s[i] !== "\n") i++;
      else if (s.startsWith("/*", i)) i = s.indexOf("*/", i + 2) < 0 ? no() : s.indexOf("*/", i + 2) + 2;
      else return;
    }
  };
  const quoted = () => {
    const q = s[i++];
    let out = "";
    for (; s[i] !== q; i++) {
      if (i >= s.length || s[i] === "\n") no();
      if (s[i] !== "\\") {
        out += s[i];
        continue;
      }
      const c = s[++i];
      const hex = c === "u" ? s.slice(i + 1, i + 5) : c === "x" ? s.slice(i + 1, i + 3) : "";
      if (c === "u" || c === "x") {
        if (!/^[0-9a-f]+$/i.test(hex) || hex.length !== (c === "u" ? 4 : 2)) no();
        out += String.fromCharCode(parseInt(hex, 16));
        i += hex.length;
      } else if (c === "\r" || c === "\n") {
        // A line that goes on in the next.
        if (c === "\r" && s[i + 1] === "\n") i++;
      } else out += ({ n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" } as Record<string, string>)[c] ?? c ?? no();
    }
    i++;
    return out;
  };
  const word = () => {
    const m = /[^\s,:{}[\]"'/]+/y;
    m.lastIndex = i;
    const w = m.exec(s)?.[0] ?? no();
    i += w.length;
    return w;
  };
  const value = (deep: number): unknown => {
    if (deep > DEEP) no();
    gap();
    if (s[i] === '"' || s[i] === "'") return quoted();
    if (s[i] === "[") {
      const out: unknown[] = [];
      for (i++, gap(); s[i] !== "]"; gap()) {
        out.push(value(deep + 1));
        gap();
        if (s[i] === ",") i++;
        else if (s[i] !== "]") no();
      }
      i++;
      return out;
    }
    if (s[i] === "{") {
      const out: Record<string, unknown> = Object.create(null);
      for (i++, gap(); s[i] !== "}"; gap()) {
        const k = s[i] === '"' || s[i] === "'" ? quoted() : word();
        gap();
        if (s[i++] !== ":") no();
        out[k] = value(deep + 1);
        gap();
        if (s[i] === ",") i++;
        else if (s[i] !== "}") no();
      }
      i++;
      return out;
    }
    const w = word();
    if (w === "true" || w === "false") return w === "true";
    if (w === "null") return null;
    const n = Number(w);
    return Number.isNaN(n) && !/^[+-]?NaN$/.test(w) ? no() : n;
  };
  const out = value(0);
  gap();
  return i < s.length ? no() : out;
}

type Line = { at: number; text: string };

/**
  What stands under one name at the outside of a YAML file, as maps, lists and words, or nothing when the name isn't there. Every value
  is left as its words ("true", "8080"). An anchor, an alias, a tag and a text in a block throw.
*/
export function yamlPart(text: string, name: string): unknown {
  const all = text.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").split("\n");
  const from = all.findIndex((l) => l === `${name}:` || l.startsWith(`${name}: `));
  if (from < 0) return undefined;
  const lines: Line[] = [];
  for (const [n, raw] of all.slice(from).entries()) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    if (n && /^[^\s-]/.test(raw)) break;
    if (/^\s*\t/.test(raw)) throw new Error("not YAML we know");
    lines.push({ at: raw.length - raw.trimStart().length, text: raw.trim() });
  }
  let i = 0;
  const no = (): never => {
    throw new Error("not YAML we know");
  };
  const scalar = (raw: string): unknown => {
    const v = raw.trim();
    if (/^[&*!|>%@`]/.test(v)) no();
    if (v[0] === '"') {
      const m = /^("(?:[^"\\]|\\.)*")\s*(?:#.*)?$/.exec(v);
      return m ? json5(m[1]) : no();
    }
    if (v[0] === "'") {
      const m = /^'((?:[^']|'')*)'\s*(?:#.*)?$/.exec(v);
      return m ? m[1].replace(/''/g, "'") : no();
    }
    if (v[0] === "[" || v[0] === "{") return flow(v);
    const plain = v.replace(/\s+#.*$/, "");
    return plain === "null" || plain === "~" ? null : plain;
  };
  /** A list or a map on one line: words with no quotes are taken as words. */
  const flow = (v: string) => {
    if (/^\[\s*\]$/.test(v)) return [];
    if (/^\{\s*\}$/.test(v)) return Object.create(null) as Record<string, unknown>;
    const list = /^\[([^[\]{}]*)\]$/.exec(v);
    const parts = (inner: string) => {
      const out = inner.match(/(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,"'])+/g) ?? [];
      return out.map((x) => x.trim()).filter(Boolean);
    };
    if (list) return parts(list[1]).map(scalar);
    const map = /^\{([^[\]{}]*)\}$/.exec(v);
    if (!map) return no();
    const out: Record<string, unknown> = Object.create(null);
    for (const p of parts(map[1])) {
      const kv = keyOf(p) ?? no();
      out[kv.k] = scalar(kv.rest);
    }
    return out;
  };
  const keyOf = (t: string) => {
    const m = /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^\s"'#&*!|>%@`[\]{},-][^:#]*?|-[^\s:#][^:#]*?))\s*:(?:\s+(.*))?$/.exec(t);
    return m ? { k: m[1] ?? m[2] ?? m[3], rest: m[4] ?? "" } : undefined;
  };
  /** A value that began on a line may go on in the ones under it that stand further in: a long text the app folded. */
  const folded = (first: string, over: number) => {
    let v = first;
    while (i < lines.length && lines[i].at > over) v += ` ${lines[i++].text}`;
    return scalar(v);
  };
  const block = (at: number, deep: number): unknown => {
    if (deep > DEEP) no();
    if (/^-(?:\s|$)/.test(lines[i].text)) {
      const out: unknown[] = [];
      while (i < lines.length && lines[i].at === at && /^-(?:\s|$)/.test(lines[i].text)) {
        const rest = lines[i].text.slice(1);
        const own = rest.trim();
        if (!own) {
          i++;
          out.push(i < lines.length && lines[i].at > at ? block(lines[i].at, deep + 1) : null);
        } else if (keyOf(own) && !/^["'[{]/.test(own)) {
          // A map that begins on the dash's own line stands as far in as its first name.
          lines[i] = { at: at + 1 + (rest.length - rest.trimStart().length), text: own };
          out.push(block(lines[i].at, deep + 1));
        } else {
          i++;
          out.push(folded(own, at));
        }
      }
      return out;
    }
    const out: Record<string, unknown> = Object.create(null);
    while (i < lines.length && lines[i].at === at) {
      const kv = keyOf(lines[i].text) ?? no();
      i++;
      const next = lines[i];
      const list = next && next.at === at && /^-(?:\s|$)/.test(next.text);
      if (kv.rest && !kv.rest.startsWith("#")) out[kv.k] = folded(kv.rest, at);
      else out[kv.k] = next && (next.at > at || list) ? block(next.at, deep + 1) : null;
    }
    if (i < lines.length && lines[i].at > at) no();
    return out;
  };
  const out = block(0, 0) as Record<string, unknown>;
  return i < lines.length ? no() : out[name];
}
