/*
  A message a very early Stop cut off before the tool recorded it (T3 Code: CodexAdapterV2.ts and provider-opencode
  v2/adapter.ts, promptDropped). The timeline shows it, so the person thinks the tool has it: the driver that knows it
  didn't (codex-server.ts, opencode-server.ts) keeps it and puts it in front of the next message, once.
*/

/** Two that never reached the tool, oldest first: the next message carries both. */
export const moreUnsent = (had: string | undefined, text: string) => (had?.trim() ? `${had}\n\n${text}` : text);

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
