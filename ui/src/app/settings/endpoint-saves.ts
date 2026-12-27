/*
  Saving changes to your API endpoints. They are one list in the settings, so whoever saves one of them saves them all: each change is made on the
  list as it is at that moment, one after another, never on the list as it was when a page was drawn. A scan writes what each model holds on
  its endpoint meanwhile (Endpoint.limits), and two ticks in a row would each be saved without the other's.
  No page and no engine here: both are handed in, so plain Node can test it (engine/test/settings-models.test.ts).
*/
import type { Endpoint, Settings } from "../../../../contracts/src/index.ts";

/** `now` is the settings as the window has them, and `save` saves a list and answers with the settings as saved. */
export function endpointSaver(now: () => Settings, save: (endpoints: Endpoint[]) => Promise<Settings>) {
  let saving: Promise<unknown> = Promise.resolve();
  // The answer to a save can come before the news of it, so until the window's settings move the next change is made on that answer.
  let answered: { over: Settings; endpoints: Endpoint[] } | undefined;
  return (to: (all: Endpoint[]) => Endpoint[]): Promise<void> => {
    const next = saving.then(async () => {
      const saved = await save(to(answered?.over === now() ? answered.endpoints : (now().endpoints ?? [])));
      answered = { over: now(), endpoints: saved.endpoints ?? [] };
    });
    saving = next.catch(() => {});
    return next;
  };
}
