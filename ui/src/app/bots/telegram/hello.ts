/*
  The first message a separate bot sends to a new customer, while it is typed in the last step of Connect (Connect.tsx). It is saved
  as the field, the step or the pop-up is left. Where that didn't work (the person kept a key out of what goes to customers, or the
  engine didn't answer) the words stay in the box: the step stays open, or opens again, once. Left again as they are, they wait here for
  the next time it is opened. In memory alone, so no file ever holds a key that was typed there.
  No React and no calls of its own, so node can test it (engine/test/telegram-settings-ui.test.ts).
*/
const typed = new Map<string, string>();
/** What was typed for this bot and not saved, to go on with. */
export const typedHello = (botId: string): string | null => typed.get(botId) ?? null;

export function helloSaver(botId: string, o: { save: (welcome: string) => Promise<unknown>; saved: () => void; fail: (e: unknown) => void }) {
  let going: { words: string; end: Promise<boolean> } | undefined;
  let refused: string | undefined;
  const save = (text: string | null, now: string): Promise<boolean> => {
    const welcome = text?.trim();
    if (text === null || welcome === undefined || welcome === now) return typed.delete(botId), o.saved(), Promise.resolve(true);
    // Leaving the field and leaving the step are one press: it is asked once.
    if (going?.words === welcome) return going.end;
    const end = o.save(welcome).then(
      () => (typed.delete(botId), o.saved(), true),
      (e: unknown) => {
        typed.set(botId, text);
        refused = welcome;
        if (going?.end === end) going = undefined;
        o.fail(e);
        return false;
      },
    );
    going = { words: welcome, end };
    return end;
  };
  return {
    /** Saves what is typed, where it says something new. False: it wasn't saved. */
    save,
    /** The step is left with these words: whether it may go. */
    leave: (text: string | null, now: string): Promise<boolean> => (text !== null && text.trim() === refused ? Promise.resolve(true) : save(text, now)),
    /** Other words than those a save is under way for. */
    typing: () => void (going = undefined),
  };
}
