/*
  A project's own colour, for its tile wherever the Code face draws one (the sidebar's folders and rows, the hover card, the
  session's header, Home's project chip), so one project never shows two colours and two projects usually differ. The owner
  (2026-11-28): "icon folder are back. but random dont all red". Not random: the colour comes from the project's id, so it is
  the same after every restart. Its own file, with no imports, so the engine's tests read it.
*/

/**
  Nine hues spread round the wheel, at one lightness and chroma dark enough that the tile's white letters read on every one
  of them (4.5:1 or more, engine/test/project-tint.test.ts measures it). The same in the light and the dark look: a tile is
  its own small surface, not the page's.
*/
export const TINT_HUES = [25, 55, 85, 145, 185, 230, 265, 300, 340] as const;
export const TINT_L = 0.52;
export const TINT_C = 0.14;

/** A stable 32-bit hash of a string (FNV-1a), so an id always lands on the same hue. */
function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** The hue a project's tile takes, from its id. */
export const projectHue = (id: string) => TINT_HUES[hash(id) % TINT_HUES.length];

/** The project's tile colour, as CSS: set it as the tile's --lc-tile. */
export const projectTint = (id: string) => `oklch(${TINT_L} ${TINT_C} ${projectHue(id)})`;
/** What stands for sessions of no project: a folder like the others, always in this one colour. */
export const NO_PROJECT_TINT = `oklch(${TINT_L} ${TINT_C} 25)`;
