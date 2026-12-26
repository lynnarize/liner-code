/*
  What a session's own icon is made of, apart from SessionIcon.tsx so plain Node can test it: the lists (shared with the engine,
  contracts/src/session-icon.ts), the words a screen reader says for each, and what may be drawn.
*/
import { isSessionColor, isSessionIcon, SESSION_COLORS, SESSION_ICONS, type SessionIconColor, type SessionIconName, type SessionIconPick } from "../../../contracts/src/session-icon.ts";

export { SESSION_COLORS, SESSION_ICONS };
export type { SessionIconColor, SessionIconName, SessionIconPick };

/** What an icon is called where only its picture shows. */
export const ICON_WORDS: Record<SessionIconName, string> = { waves: "Waves", compass: "Compass", map: "Map", chart: "Chart", bug: "Bug", flask: "Flask", rocket: "Rocket", leaf: "Leaf", bolt: "Lightning", lifebuoy: "Lifebuoy", clipboard: "Clipboard", book: "Book", camera: "Camera", palette: "Palette", wrench: "Wrench", bell: "Bell", heart: "Heart", star: "Star" };
export const COLOR_WORDS: Record<SessionIconColor, string> = { grey: "Grey", red: "Red", orange: "Orange", green: "Green", teal: "Teal", blue: "Blue", purple: "Purple" };

/** The colour as CSS (session-icon.css has each in both looks). */
export const iconInk = (color: SessionIconColor) => `var(--lc-si-${color})`;

/** How many icons stand in a row of the list. */
export const ICON_COLUMNS = 6;
/**
  Where an arrow key goes in the Edit icon list, by place: the icons from 0, then the colours, then No icon, when there is one to take away; `last` is the last there is. → and ← go
  one on or back, from the icons into the colours too; ↑ and ↓ a row, to what stands over or under it. Undefined is a key the list
  has no use for: ← on the first, which goes back to the menu it opened from.
*/
export function iconMove(key: string, at: number, last: number): number | undefined {
  const icons = SESSION_ICONS.length;
  const colors = SESSION_COLORS.length;
  const across = (i: number, from: number, to: number) => Math.round((i * (to - 1)) / (from - 1));
  if (key === "ArrowRight") return Math.min(at + 1, last);
  if (key === "ArrowLeft") return at > 0 ? at - 1 : undefined;
  if (key === "Home") return 0;
  if (key === "End") return last;
  if (key === "ArrowDown") return at + ICON_COLUMNS < icons ? at + ICON_COLUMNS : at < icons ? icons + across(at % ICON_COLUMNS, ICON_COLUMNS, colors) : last >= icons + colors ? last : at;
  if (key === "ArrowUp") return at >= icons + colors ? icons : at >= icons ? icons - ICON_COLUMNS + across(at - icons, colors, ICON_COLUMNS) : at >= ICON_COLUMNS ? at - ICON_COLUMNS : at;
  return undefined;
}

/** What of a kept icon is drawn: nothing for a picture this version doesn't know (it stays kept), and grey for a colour it doesn't. */
export function drawnIcon(icon: SessionIconPick | undefined): { name: SessionIconName; color: SessionIconColor } | null {
  if (!icon || !isSessionIcon(icon.name)) return null;
  return { name: icon.name, color: isSessionColor(icon.color) ? icon.color : "grey" };
}
