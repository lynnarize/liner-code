/*
  What a service's models are picked from (ModelScan.tsx draws it): which rows its list has and in what order, what was typed into its one
  field, and what a scan that failed says of the service. No React and no page here, so plain Node can test it (engine/test/settings-models.test.ts).
*/

/** The list's rows: the ones you have first, then what the service lists. */
export type PickRows = { listed: readonly string[] | null; ids: string[] };
/**
  The rows after a change. Their order is set as the service lists its models and only added to after that, so a tick moves no row under your
  hand and one you took away stays where it was, to be ticked again. One you typed comes first, where you see it.
*/
export function rowsOfPicks(was: PickRows | null, have: readonly string[], listed: readonly string[] | null): PickRows {
  if (!was || was.listed !== listed) return { listed, ids: [...new Set([...have, ...(listed ?? [])])] };
  const there = new Set(was.ids);
  const fresh = have.filter((m) => !there.has(m));
  return fresh.length ? { listed, ids: [...fresh, ...was.ids] } : was;
}

/** The model ids in what was typed or pasted: one, or several with spaces, commas or lines between them, as no id has any of those. */
export const typedIds = (text: string): string[] => [...new Set(text.split(/[\s,]+/).filter(Boolean))];

/** Whether what a scan failed with says that the service has no list to give, so its models are typed. `said` is the engine's own English. */
export const hasNoList = (said: string): boolean => /\banswered 404\b|doesn't list its models/.test(said);

/** What you have, as it will be once every press on its way is saved: `asked` has each model pressed since, on or off. */
export const withAsked = (models: readonly string[], asked: Readonly<Record<string, boolean>>): string[] => [...models.filter((m) => asked[m] !== false), ...Object.keys(asked).filter((m) => asked[m] && !models.includes(m))];
/** The presses still on their way: those that what is saved doesn't show yet. */
export const stillAsked = (models: readonly string[], asked: Readonly<Record<string, boolean>>): Record<string, boolean> => Object.fromEntries(Object.entries(asked).filter(([m, on]) => models.includes(m) !== on));
