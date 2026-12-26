/*
  Which group of an open place the list marks as the one you're at. No React and no page here, so plain Node can
  test it (engine/test/settings-places.test.ts); Jumps.tsx measures and draws.
*/

/** A group and where its top is now, measured from the top of what scrolls. */
export type PartAt = { at: string; top: number };

/**
  The last group whose top has reached the line under the bar (and under a picture pinned there), or the first before any has. At the very end of
  the page the last one, which may be too short to ever reach the line. One you pressed is the answer until you scroll by hand: the page may
  still be gliding to it, or end before it can reach the line, and neither lights another.
*/
export function partShown(parts: readonly PartAt[], o: { line: number; end: boolean; pressed?: string }): string | undefined {
  if (o.pressed !== undefined && parts.some((p) => p.at === o.pressed)) return o.pressed;
  if (o.end && parts.length) return parts[parts.length - 1].at;
  return [...parts].reverse().find((p) => p.top <= o.line)?.at ?? parts[0]?.at;
}
