/*
  An API service's checks after its key changed (AgentTools.tsx). The engine gives a check that still runs, or ended within seconds, to whoever
  asks next (engine/src/doctor.ts, shared): right after a new key that one was made with the old, and its refusal would stand beside a key that
  is good. So what began before the key was saved is never taken. No page here, so plain Node can test it (engine/test/settings-models.test.ts).
*/
import type { ToolCheck, ToolCheckRow } from "../../../../contracts/src/index.ts";

/** A check says when it ended, and how long it took to a tenth of a second: when it began is known no closer than this, in ms. */
const ROUNDED = 60;
const began = (c: ToolCheck) => c.at - (c.seconds ?? 0) * 1000;

/** A row without what was asked with the key from before: the first checks and the test messages. Whether its tool keeps to the levels has nothing to do with a key. */
export const sinceKey = (row: ToolCheckRow, keyed: number | undefined): ToolCheckRow => (keyed === undefined ? row : { ...row, checks: row.checks.filter((c) => c.tier === 2 || began(c) >= keyed - ROUNDED) });

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/**
  Asks for a service's first checks until they are ones that began with the key it has now, and answers with them. Each ask before that is given the
  old ones and starts nothing, so it costs the service nothing. `still` is false once another key was saved or the page has gone: then there is no answer.
*/
export async function checkedSince(keyed: number, ask: () => Promise<ToolCheckRow[]>, still: () => boolean, wait: (ms: number) => Promise<void> = pause): Promise<ToolCheckRow[] | undefined> {
  for (let tries = 0; ; tries++) {
    const rows = (await ask()).map((r) => sinceKey(r, keyed));
    if (!still()) return undefined;
    // The engine lets go of a check after five seconds; past twice that, there is nothing newer to wait for.
    if (rows.some((r) => r.checks.some((c) => c.tier === 1)) || tries >= 20) return rows;
    await wait(500);
  }
}
