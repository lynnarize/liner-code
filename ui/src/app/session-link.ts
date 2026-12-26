/*
  A link to one session, which the installed app takes from the system (desktop/src/deeplink.ts) and answers by showing that session.
  It carries the session's id and nothing else: no title, no folder, nothing to run.
*/

/** The link that opens this session in Liner Code on this Mac. */
export function sessionLink(threadId: string): string {
  return `liner-code://session/${encodeURIComponent(threadId)}`;
}
