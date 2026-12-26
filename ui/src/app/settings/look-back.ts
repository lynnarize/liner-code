/*
  What Restore defaults does to the look (look.ts, kept in the window): every switch and choice of Appearance goes back to the look the app starts
  with, and what the person made stays to be picked again: a colour of their own for highlights and for main buttons, and how their dots are
  drawn. Their themes and their picture are kept elsewhere and are only no longer in use. No React here, so plain Node can test it.
*/
export function backTo<L extends { accentColor?: string; actionColor?: string; dots?: unknown }>(look: L, first: L): L {
  const next = { ...first };
  for (const made of ["accentColor", "actionColor", "dots"] as const) if (look[made] !== undefined) (next as Record<string, unknown>)[made] = look[made];
  return next;
}
