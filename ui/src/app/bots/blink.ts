/* When each face blinks. No React here, so plain Node can test it (engine/test/bots-faces.test.ts). */
/** An awake face blinks once in this many milliseconds, closing and opening again in BLINK_MS. */
export const BLINK_EVERY = 5200;
export const BLINK_MS = 416;
const seen = new Map<string, number>();
/**
  A bot's moment in the round. Each new one is put 0.618 of the round after the last, which keeps any few of them well apart, so
  a list never blinks together; and it stays that bot's, so its face in the list and in its chat close as one.
*/
export const blinkAt = (who: string) => {
  let n = seen.get(who);
  if (n === undefined) seen.set(who, (n = seen.size));
  return Math.round(((n * 0.618034) % 1) * BLINK_EVERY);
};
/** How long from `now` until its next blink. Always more than a blink away, so one never starts over another. */
export const blinkIn = (who: string, now: number) => {
  const wait = (((blinkAt(who) - now) % BLINK_EVERY) + BLINK_EVERY) % BLINK_EVERY;
  return wait > BLINK_MS ? wait : wait + BLINK_EVERY;
};
