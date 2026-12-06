/*
  Keys out of everything the daemon keeps or sends: an agent that prints a key (a config file it read, its environment)
  puts it in its session's timeline, and from there it would go to the outbox, the Mac's mirror, a handback and the log.
  Every exact occurrence of a key value this daemon knows (the endpoints' and Go's real keys, the pairing key, the relay's
  tokens) becomes "[key]", as it is and as JSON escapes it.
*/
export const KEY_MARK = "[key]";
/** Shorter values aren't treated as keys: "[key]" in place of every "abc" would garble the text and protect nothing. */
const SHORTEST = 8;

export class Redactor {
  private values = new Set<string>();
  /** Longest first, so a key that holds another is replaced whole. */
  private order: string[] = [];

  add(...values: (string | undefined)[]) {
    let changed = false;
    for (const v of values) {
      if (!v || v.length < SHORTEST || this.values.has(v)) continue;
      this.values.add(v);
      // As JSON writes it, too, for one with a quote or a backslash in it.
      const escaped = JSON.stringify(v).slice(1, -1);
      if (escaped !== v) this.values.add(escaped);
      changed = true;
    }
    if (changed) this.order = [...this.values].sort((a, b) => b.length - a.length);
  }

  text(s: string): string {
    if (!this.order.length || !s) return s;
    let out = s;
    for (const v of this.order) if (out.includes(v)) out = out.split(v).join(KEY_MARK);
    return out;
  }

  /** A value with every string in it redacted, through its JSON; the same value when nothing changed. */
  value<T>(x: T): T {
    if (!this.order.length || x === undefined || x === null) return x;
    const json = JSON.stringify(x);
    const clean = this.text(json);
    return clean === json ? x : (JSON.parse(clean) as T);
  }
}
