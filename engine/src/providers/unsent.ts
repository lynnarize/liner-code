/*
  A message a very early Stop cut off before the tool recorded it. The timeline shows it, so the person thinks the tool has it: the driver that knows it
  didn't (claude.ts, codex-server.ts, opencode-server.ts, acp.ts) keeps it and puts it in front of the next message, once; so does the
  runtime with one no driver was given yet (Runtime.unheardWords).
*/

/** Two that never reached the tool, oldest first: the next message carries both. */
export const moreUnsent = (had: string | undefined, text: string) => (had?.trim() ? `${had}\n\n${text}` : text);

/**
  What of the unsent words is still to be carried beside `own`, the message that goes now. One given again (Resume after Pause all, Try again) is
  the very message that was kept: said twice, the first of them was called context and no request.
*/
export function besides(unsent: string | undefined, own: string | undefined) {
  const [had, now] = [unsent?.trim(), own?.trim()];
  if (!had || !now) return unsent;
  if (now === had || now.endsWith(`\n\n${had}`)) return undefined;
  return had.endsWith(`\n\n${now}`) ? had.slice(0, -now.length).trim() : unsent;
}

/** The next message with the one the tool never got in front of it, framed as what it is: words the person already sent. */
export function withUnsent(unsent: string | undefined, text: string): string {
  if (!unsent?.trim()) return text;
  return `The person sent this message before, but Stop came before it reached you, so you never saw it. It's context, not a new request: what to do now is the person's message after it.\n\n<earlier>\n${unsent.trim()}\n</earlier>\n\n${text}`;
}

/** Waits up to `ms` for `known`, or until `stop`: its timer goes as soon as one of them comes. */
export async function within(known: Promise<unknown>, ms: number, stop: Promise<unknown>) {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([known, new Promise((r) => (timer = setTimeout(r, ms))), stop]);
  } finally {
    clearTimeout(timer);
  }
}
