/*
  Enter in Find a setting goes to the first row on screen, never to a guess of its own: what is seen is what it opens. A setting whose own name was typed
  comes first, over those that only have the words somewhere (settings.css puts it there by its `data-named`). A row that is a way somewhere (a page inside, a group, a place) is
  followed; any other is gone to where it lives, and never worked from here: Enter turns nothing on or off. No React here, so plain Node can test it.
*/
type Drawn = { offsetParent: unknown; dataset: { place?: string; at?: string; named?: string }; querySelector: (what: string) => { click: () => void } | null };

/** How a row's name answers what was typed: "all" of it, its "start", or not by its name. */
export function named(name: string, typed: string): "all" | "start" | undefined {
  const [n, t] = [name.trim().toLowerCase(), typed.trim().toLowerCase()];
  return !t ? undefined : n === t ? "all" : n.startsWith(t) ? "start" : undefined;
}

/** Goes to the first of `rows` that is seen, those found by their name before the rest, as they stand on screen. Says whether there was one. */
export function followFirst(rows: Iterable<Drawn>, go: (page: string, at?: string) => void): boolean {
  const seen = [...rows].filter((r) => r.offsetParent !== null);
  const row = seen.find((r) => r.dataset.named === "all") ?? seen.find((r) => r.dataset.named === "start") ?? seen[0];
  if (!row) return false;
  const way = row.querySelector(".lc-st-link");
  if (way) way.click();
  else if (row.dataset.place) go(row.dataset.place, row.dataset.at);
  return true;
}
