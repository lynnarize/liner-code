/* The colours Settings › Appearance and the first-time setup both offer, kept apart so the setup doesn't load the Settings page for them. */
import type { ActionColour } from "./look";

export const ACCENTS: { id: string; name: string; color: string }[] = [
  { id: "blue", name: "blue", color: "oklch(0.6 0.19 258)" },
  { id: "violet", name: "violet", color: "oklch(0.58 0.2 292)" },
  { id: "teal", name: "teal", color: "oklch(0.62 0.12 195)" },
  { id: "orange", name: "orange", color: "oklch(0.68 0.17 50)" },
  { id: "rose", name: "rose", color: "oklch(0.62 0.2 12)" },
];
/** The main buttons' colours (look.ts): red, the accent you picked, or ink. */
export const ACTIONS: { id: ActionColour; label: string; color: string }[] = [
  { id: "red", label: "Red", color: "oklch(0.6 0.215 27)" },
  { id: "accent", label: "The accent", color: "var(--l-accent)" },
  { id: "ink", label: "Ink", color: "var(--lc-ctl)" },
];
