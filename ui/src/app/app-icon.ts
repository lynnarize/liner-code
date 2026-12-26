/*
  The app icon's finishes, as Settings › Appearance offers them. The Mac app shows the picked one in the Dock while it is open
  (desktop/src/main.ts setDockIcon); the browser has no icon to change, so the picker isn't there. No React, so a test can read it.
*/
export const APP_ICONS = ["white", "sky", "cobalt", "dark"] as const;
export type AppIcon = (typeof APP_ICONS)[number];
export const APP_ICON_NAMES: Record<AppIcon, string> = { white: "White", sky: "Sky", cobalt: "Cobalt", dark: "Dark" };
export const isAppIcon = (x: unknown): x is AppIcon => typeof x === "string" && (APP_ICONS as readonly string[]).includes(x);
/** Said on the window when the icon is put back from outside its picker (Restore defaults), so the picker shows it. */
export const APP_ICON_EVENT = "lc:app-icon";
