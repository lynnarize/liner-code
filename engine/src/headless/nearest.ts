/*
  The names in a list nearest to one asked for, for a message that says what there is instead: by edit distance, a shared
  start counting for more, so "hy4-flash-free" brings up "hy4-flash" and "hy4-preview" before "kimi-k3".
*/

/** How many single-letter changes turn `a` into `b`. */
export function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const was = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = was;
    }
  }
  return row[b.length];
}

/** Up to `n` names of `list` nearest to `name`, nearest first. */
export function nearest(name: string, list: string[], n = 8): string[] {
  const want = name.toLowerCase();
  const shared = (s: string) => {
    let i = 0;
    while (i < s.length && i < want.length && s[i] === want[i]) i++;
    return i;
  };
  return [...new Set(list)]
    .map((m) => ({ m, d: distance(want, m.toLowerCase()) - shared(m.toLowerCase()) }))
    .sort((x, y) => x.d - y.d || x.m.localeCompare(y.m))
    .slice(0, n)
    .map((x) => x.m);
}
