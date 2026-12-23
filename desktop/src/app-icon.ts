/*
  Which picture the Dock wears while the app is open. Settings › Appearance offers four finishes; White is the app's own icon and
  turns Dark with the system. macOS 26 and later (Darwin 25) turn it by themselves with the icon in Assets.car, so a packaged app
  leaves the Dock alone there; before that macOS only knows the .icns, which is light, so the app puts the dark picture in. Run
  from source it is Electron's own app with Electron's icon, so there a picture always goes in. No Electron here, so a test can
  run it.
*/
export const APP_ICONS = ["white", "sky", "cobalt", "dark"] as const;
export type AppIcon = (typeof APP_ICONS)[number];
export const isAppIcon = (x: unknown): x is AppIcon => typeof x === "string" && (APP_ICONS as readonly string[]).includes(x);

/** The finish to put in the Dock, or null to leave (or give back) the bundle's own icon. */
export function dockIcon(o: { picked: unknown; dark: boolean; packaged: boolean; darwin: number }): AppIcon | null {
  const picked = isAppIcon(o.picked) ? o.picked : "white";
  if (picked !== "white") return picked;
  if (o.packaged && o.darwin >= 25) return null;
  return o.dark ? "dark" : "white";
}
