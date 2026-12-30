/*
  A question of a bot's that nobody has answered: its notification comes once, and is easily missed while you are away from the
  computer, and all its work stands still until you answer. So you are told again after a quarter of an hour, and once more after four
  hours, and then no more. After a sleep, or with the app closed meanwhile, only the later of the two is said. One asked more than a day
  ago is left alone: it is in Needs you, and telling of it now would be news of nothing.

  Only of bots, in their chats and their work: they work while you do something else. A session of your own keeps its one notification.
*/
import type { Bot, Thread } from "../../contracts/src/index.ts";
import type { Store } from "./store.ts";

const MIN = 60_000;
/** How long after a question each reminder comes. */
export const REMIND_MS = [15 * MIN, 4 * 60 * MIN] as const;
const TOO_LATE_MS = 24 * 60 * MIN;

export class BotRemind {
  private store: Store;
  private held: (botId: string) => boolean;
  /** `held`: the person paused all bots, or this one waits for something else that keeps it from going on once answered. */
  constructor(store: Store, held: (botId: string) => boolean) {
    this.store = store;
    this.held = held;
  }

  /** Looked at once a minute (bots.ts). */
  look(now = Date.now()) {
    for (const t of [...this.store.threads]) {
      const b = this.botOf(t);
      if (!b || t.status !== "waiting" || t.archived || t.remote || (t.snoozedUntil ?? 0) > now || b.paused || b.retired || b.lives || this.held(b.id)) continue;
      const ask = this.store.askOpen(t.id);
      if (!ask || now - ask.at > TOO_LATE_MS) continue;
      const due = REMIND_MS.filter((ms) => now - ask.at >= ms).length;
      if (due <= (t.reminded?.item === ask.id ? t.reminded.times : 0)) continue;
      this.store.patchThread(t.id, { reminded: { item: ask.id, times: due } });
      this.store.emit({ type: "notify", threadId: t.id, kind: "waiting", title: `${b.name} still waits for you`, body: this.store.thread(t.id).asking?.text ?? t.title });
    }
  }

  private botOf(t: Thread): Bot | undefined {
    const id = t.bot ?? t.work?.botId;
    return id === undefined ? undefined : this.store.bots.find((b) => b.id === id);
  }
}
