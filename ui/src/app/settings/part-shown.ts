/*
  Which part of a long Settings page its row of jumps marks as the one you're at. No React and no page here, so plain Node can
  test it (engine/test/settings-places.test.ts); Jumps.tsx measures and draws.
*/

/** A part and where its top is now, measured from the top of what scrolls. */
export type PartAt = { at: string; top: number };

/**
  The last part whose top has reached the line under the row of jumps, or the first before any has. At the very end of the page the
  last one, which may be too short to ever reach the line. One you pressed is marked as long as it can be seen (`height` is
  what shows), so a press on a part near the end never lights another.
*/
export function partShown(parts: readonly PartAt[], o: { line: number; height: number; end: boolean; pressed?: string }): string | undefined {
  const pressed = o.pressed === undefined ? undefined : parts.find((p) => p.at === o.pressed);
  if (pressed && pressed.top >= 0 && pressed.top < o.height) return pressed.at;
  if (o.end && parts.length) return parts[parts.length - 1].at;
  return [...parts].reverse().find((p) => p.top <= o.line)?.at ?? parts[0]?.at;
}

/** A row of jumps earns its place from three parts on; a shorter page is read whole at a glance. */
export const JUMPS_FROM = 3;
