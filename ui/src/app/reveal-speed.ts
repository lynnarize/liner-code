/*
  How fast a reply's words come up, in words a second, for StreamedWords. At one pace whatever comes, a fast model's reply fell
  behind, and one handed over whole was still being typed out long after its turn was done.
*/

/** The pace of a reply that comes at the speed of reading or slower. */
const PACE = 70;
/** A word and the space after it, near enough: counting them at every frame of a long reply would cost more than showing them. */
const WORD = 6;

/**
  `chars`: how long the reply is now, `seconds`: how long it has been coming, `streaming`: whether more is to come. While it comes the
  words go a third faster than they arrive, so what waits is soon shown; once it is all here, the whole of it takes about a second.
*/
export function revealSpeed({ chars, seconds, streaming }: { chars: number; seconds: number; streaming: boolean }): number {
  const words = chars / WORD;
  return Math.max(PACE, streaming ? (1.3 * words) / Math.max(0.5, seconds) : words);
}
