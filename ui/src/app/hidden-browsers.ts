/*
  When a Browser kept out of sight for an agent (agentBrowser.ts) is let go: after two minutes in which nothing was asked of it. Not
  while its session waits on you: the page a sign-in was asked for has to be there when you say yes, however long you take. No React
  here, so node can test it (engine/test/vault-login.test.ts).
*/
export const HIDDEN_IDLE_MS = 120_000;

/** The sessions whose hidden Browser may go now. `used`: when each was last asked something. */
export const letGo = (used: ReadonlyMap<string, number>, now: number, waits: (threadId: string) => boolean): string[] => [...used].filter(([id, at]) => now - at > HIDDEN_IDLE_MS && !waits(id)).map(([id]) => id);
