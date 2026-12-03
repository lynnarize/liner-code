/*
  One thing at a time from a form's buttons (AgentDialog's Save and Remove): busy while it runs, free again however it ends.
  The dialog stays on the page when it shuts (a <dialog> closed, not taken away), so a busy left on after a Remove that went
  through would open it next time with "Saving…" and every button off. No React here, so plain Node can test it
  (engine/test/ui-polish-port.test.ts).
*/

/**
  Runs `work` unless one is already running: `flag` is read and set at once, so a second press before the page redraws
  sends nothing; `show` is what the buttons draw from. Says whether it ran.
*/
export async function whileBusy(flag: { current: boolean }, show: (on: boolean) => void, work: () => Promise<void>): Promise<boolean> {
  if (flag.current) return false;
  flag.current = true;
  show(true);
  try {
    await work();
    return true;
  } finally {
    flag.current = false;
    show(false);
  }
}
