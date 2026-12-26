/*
  The icon a person can give a session, so it is found in the list by its look: one of eighteen, in one of seven colours. The two
  lists are fixed and shared, so the engine keeps nothing that the app couldn't draw. Its own file, with no imports, so the app's
  parts and the tests read it as it is.
*/

/** A session's icon as it is kept (Thread.icon). The words are not narrowed: a newer version may have kept one this version doesn't know. */
export type SessionIconPick = { name: string; color: string };

/** The icons, in the order the list shows them, by the app's own names (ui's icons.tsx says which picture each is). */
export const SESSION_ICONS = ["waves", "compass", "map", "chart", "bug", "flask", "rocket", "leaf", "bolt", "lifebuoy", "clipboard", "book", "camera", "palette", "wrench", "bell", "heart", "star"] as const;
export type SessionIconName = (typeof SESSION_ICONS)[number];

/** The colours, in the order the list shows them. How each looks in the light and the dark look is the app's (session-icon.css). */
export const SESSION_COLORS = ["grey", "red", "orange", "green", "teal", "blue", "purple"] as const;
export type SessionIconColor = (typeof SESSION_COLORS)[number];

export const isSessionIcon = (v: unknown): v is SessionIconName => SESSION_ICONS.includes(v as SessionIconName);
export const isSessionColor = (v: unknown): v is SessionIconColor => SESSION_COLORS.includes(v as SessionIconColor);

/** What was sent as a session's icon, made exactly the two words it is, or an error when either isn't on its list. */
export function sessionIconOf(v: unknown): { name: SessionIconName; color: SessionIconColor } {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (!isSessionIcon(o.name)) throw new Error("That icon isn't one a session can have.");
  if (!isSessionColor(o.color)) throw new Error("That colour isn't one a session's icon can have.");
  return { name: o.name, color: o.color };
}
