/*
  The window's material, as the page names it: solid, or see-through to the desktop, crisp (clear)
  or blurred (frost). Kept apart from Electron so it can be tested. Older shells also had Liquid
  Glass and Vibrancy behind the sidebar; the page stopped asking for them on 29 Oct, so a
  shell.json that still says one of them, or anything else this doesn't know, is solid.
*/

export type Material = "solid" | "clear" | "frost";

/** The window turned see-through, the desktop behind the whole app (Settings, Appearance, Background: Desktop). */
export const seeThrough = (m: string) => m === "clear" || m === "frost";

/**
  What the page is painted on, as it says it: a CSS colour, kept to the characters one needs, since it goes into the boot screen's
  page as it is.
*/
export const groundOf = (g: unknown): string | undefined => (typeof g === "string" && g.length <= 160 && /^[\w\s.,%()#-]+$/.test(g) ? g : undefined);

/**
  What the boot screen is painted with at launch: the ground the page was last on, or a window set to Dark on a light Mac opens white
  until the engine is up. Not one from the other side of light and dark: with Mode on System the Mac may have changed since. Then a
  see-through window has a tint of the system's window colour (`color`), and a solid one shows that colour itself.
*/
export const bootGround = (kept: { ground?: string; groundDark?: boolean }, now: { dark: boolean; through: boolean; color: string }): string =>
  kept.ground && kept.groundDark === now.dark ? kept.ground : now.through ? `${now.color}99` : "transparent";

/** A material the shell can draw, from what the page sent or shell.json kept: anything else is solid. */
export const materialOf = (m: unknown): Material => (m === "clear" || m === "frost" ? m : "solid");
