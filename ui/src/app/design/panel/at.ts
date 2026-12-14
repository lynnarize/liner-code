/*
  Which tab of the Design panel's row shows, as plain data so it can be tested without the app: the tab kept as the one
  showing (`at`) while it is in the row, else the row's first (Design). A tab drops out of the row while it stays kept, as
  Checks does when the checks are turned off: `at` must follow, or the panel would draw Design while the face, reading
  `at`, kept it on screen with nothing picked (and again after a reload, from sessionStorage).
*/
export type RowTab = { id: string; fixed?: boolean; shown?: "checks" };

/** The row: the fixed tabs, then those from + in the order they came; a "checks" tab only while the checks are on. */
export function rowOf<T extends RowTab>(tabs: T[], extra: string[], checksOn: boolean): T[] {
  const byId = (id: string) => tabs.find((t) => t.id === id);
  return [...tabs.filter((t) => t.fixed), ...extra.map(byId).filter((t): t is T => Boolean(t))].filter((t) => t.shown !== "checks" || checksOn);
}

/** The tab that shows: `at` while it is in the row, else the first. */
export const atIn = (at: string, row: RowTab[]): string => (row.some((t) => t.id === at) ? at : (row[0]?.id ?? "design"));
