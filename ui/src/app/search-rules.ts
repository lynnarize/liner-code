/*
  What ⌘K's search (Search.tsx) shows for what is typed: which rows match and how well, their order, and where the matched words are
  in a row's name. No React and no alias imports, so plain Node can test it (engine/test/search-ui.test.ts).
*/

/** The kinds of row, in the order they show once something is typed. A kind not here comes after them, as it was given. */
export const ORDER = ["Sessions", "Bots", "Messages", "Files", "Do", "This session", "Open beside it", "Projects", "Security sessions", "Team"];
// A kind goes by its name, which is in the language on screen, so the rules take the names from the list and never write one again.
const [SESSIONS, , MESSAGES, FILES, DO, , , , SECURITY] = ORDER;
/** The most of a kind shown while something is typed; every session is looked through, so a common word would list hundreds. */
const MOST = new Map([[SESSIONS, 20], [SECURITY, 10], [MESSAGES, 10], [FILES, 8]]);

/** What the search reads of a row. `care`: a press changes something (Land, Archive, Pause all bots), so it is last in its group and Enter runs it only once you moved to it. `found`: the engine matched it already (a message, a file), so it is kept as long as its name holds a word. */
export type Findable = { id: string; label: string; group: string; keywords?: readonly string[]; found?: true; care?: boolean };
/** How a row matched: at the start of a word of its name, inside its name, by a word that isn't in its name, or only by its letters in order. */
export type Fit = { fit: "start" | "in" | "by" | "loose"; hits: number[] };

export const wordsIn = (q: string) => [...new Set(q.trim().toLowerCase().split(/\s+/).filter(Boolean))];
const letters = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
/** Lower case with each letter in its place: "İ" lowers to two, which would move every match after it. */
export const fold = (s: string) => {
  const low = s.toLowerCase();
  return low.length === s.length ? low : Array.from(s, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join("");
};

/** Every place the words are in a name, letter by letter, for the bold part of a row. */
export function placesOf(label: string, words: readonly string[]): number[] {
  const low = fold(label);
  const at = new Set<number>();
  for (const w of words) for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) for (const n of letters(i, w.length)) at.add(n);
  return [...at].sort((a, b) => a - b);
}

/** How a row answers what was typed, or null. */
export function fitOf(r: Pick<Findable, "label" | "keywords">, typed: string): Fit | null {
  const q = typed.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return { fit: "start", hits: [] };
  const low = fold(r.label);
  for (let i = low.indexOf(q), first = i; i >= 0; i = low.indexOf(q, i + 1)) {
    if (!i || !/[\p{L}\p{N}]/u.test(low[i - 1])) return { fit: "start", hits: letters(i, q.length) };
    if (low.indexOf(q, i + 1) < 0) return { fit: "in", hits: letters(first, q.length) };
  }
  // The words apart ("view week"), each in the name or in what else the row is known by.
  const words = wordsIn(q);
  if (q.length > 1 && words.every((w) => low.includes(w) || r.keywords?.some((k) => k.toLowerCase().includes(w)))) return { fit: "by", hits: placesOf(r.label, words) };
  // Its letters in order ("nses" for New session), which only counts when nothing holds the words.
  const hits: number[] = [];
  let at = 0;
  for (const ch of q.replaceAll(" ", "")) {
    const i = low.indexOf(ch, at);
    if (i < 0) return null;
    hits.push(i);
    at = i + 1;
  }
  return q.length > 1 ? { fit: "loose", hits } : null;
}

const RANK = { start: 0, in: 1, by: 2, loose: 3 };
/**
  The rows for what was typed, in their groups. Nothing typed: every row, as given. Else the rows that match, the best first in each
  group and equals as given, and rows that match only by their letters go once any row holds the words. The groups keep one order,
  whatever matched better, so a list you know doesn't jump about, and in each a row that changes something is last, also with nothing typed; but a command whose name begins with what you typed ("settings")
  puts its group first, since Enter runs the first row. A row that changes something never does.
*/
export function shown<T extends Findable>(rows: readonly T[], typed: string): { group: string; rows: { row: T; hits: number[] }[] }[] {
  const q = typed.trim();
  const words = wordsIn(q);
  let hit = rows.flatMap((row) => {
    if (row.found && q) {
      const hits = placesOf(row.label, words);
      return hits.length ? [{ row, hits, rank: 0 }] : [];
    }
    const f = fitOf(row, q);
    return f ? [{ row, hits: f.hits, rank: RANK[f.fit] }] : [];
  });
  if (q && hit.some((h) => h.rank < 3)) hit = hit.filter((h) => h.rank < 3);
  const groups = new Map<string, typeof hit>();
  for (const h of hit) groups.set(h.row.group, [...(groups.get(h.row.group) ?? []), h]);
  const care = (h: { row: T }) => Number(Boolean(h.row.care));
  const out = [...groups].map(([group, list]) => ({ group, rows: [...list].sort((a, b) => care(a) - care(b) || (q ? a.rank - b.rank : 0)).slice(0, q ? (MOST.get(group) ?? Infinity) : Infinity) }));
  if (!q) return out;
  const begins = (g: (typeof out)[number]) => g.group === DO && g.rows.some((h) => !h.row.care && fold(h.row.label).startsWith(q.toLowerCase()));
  const place = (g: (typeof out)[number]) => (begins(g) ? -1 : ORDER.includes(g.group) ? ORDER.indexOf(g.group) : ORDER.length);
  return out.sort((a, b) => place(a) - place(b));
}

/** The rows before they are matched, in the order they show with nothing typed: the recent sessions, things to do with what is ready to land after them, the rest of the sessions, then what the engine found. */
export const laid = <T extends Findable>(o: { recent: readonly T[]; items: readonly T[]; land: readonly T[]; sessions: readonly T[]; found: readonly T[] }): T[] => [...o.recent, ...o.items, ...o.land, ...o.sessions, ...o.found];

/** The row lit until you move: the first that only opens or shows something, or none (-1) when every row changes something. */
export const startAt = (rows: readonly { row: Pick<Findable, "care"> }[]) => rows.findIndex((r) => !r.row.care);
/** Whether Enter runs the lit row. One that changes something only when the arrows took you to that very row (`moved`): lit under a pointer at rest isn't enough, a press on it is. */
export const enterRuns = (row: Pick<Findable, "id" | "care"> | undefined, moved: string | null) => Boolean(row && (!row.care || row.id === moved));

/** What the engine found for the words before, while it looks for these: those that still hold every word, so the list doesn't empty at each key. */
export const stillHold = <T,>(hits: readonly T[], text: (h: T) => string, typed: string) => {
  const words = wordsIn(typed);
  return hits.filter((h) => words.every((w) => text(h).toLowerCase().includes(w)));
};

/**
  The session whose Files a file of a project opens in, as Liner Code shows a file beside a session: the one on screen when it is of
  that project, else the one you used last that works in the project's own folder, else the last one used in a copy of it.
*/
export function sessionFor<T extends { id: string; projectId: string; updatedAt: number; archived?: boolean; security?: unknown; remote?: unknown; worktree?: unknown; imported?: unknown }>(projectId: string, threads: readonly T[], here: string | undefined): T | undefined {
  const own = threads.filter((t) => t.projectId === projectId && !t.archived && !t.security && !t.remote && (!t.imported || t.id === here));
  return own.find((t) => t.id === here) ?? own.sort((a, b) => Number(Boolean(a.worktree)) - Number(Boolean(b.worktree)) || b.updatedAt - a.updatedAt)[0];
}
