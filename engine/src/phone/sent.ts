/*
  What the phones sent, by the id each message was given there, for a day and over a restart: a phone that never heard the answer asks
  again with the same id, and a message must neither go twice nor be lost. Each is written down before it goes. One that a run of the
  engine before this one wrote down is looked for in the chat first: where it is, it went, and where it isn't, it didn't.

  It says too which message of the chat is which of the phone's, so what stands there as on its way is known again. Messages that waited
  for the same turn go as one (runtime.ts drainOwn), so one message of the chat can be several of the phone's.
*/
import { existsSync, readFileSync } from "node:fs";
import type { Item, QueuedMessage } from "../../../contracts/src/index.ts";
import { writePrivate } from "../telegram/private-file.ts";

export const SENT_MS = 24 * 3600_000;
const SENT_MAX = 2000;

/** `text` until it was found in the chat, `item` from then on (an item's id, or a question's that it answered). */
type Sent = { id: string; bot: string; at: number; text?: string; item?: string };

export class SentByPhones {
  private list: Sent[] = [];
  /** Those this run of the engine gave to the chat: there, or on their way into it. */
  private taken = new Set<string>();
  /** Which waiting message holds which, while it waits. */
  private waits = new Map<string, string>();
  private file: string;
  private now: () => number;
  private hide: (s: string) => string;

  constructor(o: { file: string; now: () => number; /** Known keys out of a text, as the chat keeps it. */ hide?: (s: string) => string }) {
    this.file = o.file;
    this.now = o.now;
    this.hide = o.hide ?? ((s) => s);
    try {
      const x = JSON.parse(existsSync(o.file) ? readFileSync(o.file, "utf8") : "{}") as { sent?: unknown };
      this.list = (Array.isArray(x.sent) ? x.sent : []).filter((s): s is Sent => Boolean(s) && typeof s.id === "string" && typeof s.bot === "string" && typeof s.at === "number");
    } catch {
      // Damaged: what was sent before is known no more, and the phone shows it as not sent rather than sending it again by itself.
    }
  }

  private save() {
    const since = this.now() - SENT_MS;
    this.list = this.list.filter((s) => s.at > since).slice(-SENT_MAX);
    writePrivate(this.file, JSON.stringify({ v: 1, sent: this.list }), { folder: true, sync: true });
  }

  /** Whether a message went already. Asked after `find`, so one of an earlier run is known by the chat. */
  went(id: string) {
    const s = this.list.find((x) => x.id === id);
    return Boolean(s && s.at > this.now() - SENT_MS && (s.item || this.taken.has(id)));
  }
  /** Written down before it goes; throws where the disk can't take it, and then it doesn't go. */
  begin(id: string, bot: string, text: string) {
    const was = this.list;
    this.list = [...this.list.filter((x) => x.id !== id), { id, bot, at: this.now(), text }];
    try {
      this.save();
    } catch (e) {
      this.list = was;
      throw e;
    }
  }
  /** It was taken. `item`: it answered this question, so no message of the person's will hold it. */
  took(id: string, item?: string) {
    this.taken.add(id);
    const s = this.list.find((x) => x.id === id);
    if (!s || !item) return;
    s.item = item;
    delete s.text;
    this.quietly();
  }
  /** It was refused: the same id may be sent again. */
  refused(id: string) {
    this.list = this.list.filter((x) => x.id !== id);
    this.quietly();
  }
  private quietly() {
    try {
      this.save();
    } catch {
      // What is known of it here holds for this run; the next one looks in the chat.
    }
  }

  /** Finds a bot's in its chat, and in what waits there. */
  find(bot: string, items: readonly Item[], queue: readonly QueuedMessage[] = []) {
    const open = this.list.filter((s) => s.bot === bot && !s.item && s.text !== undefined);
    if (!open.length) return;
    let found = false;
    const from = Math.min(...open.map((s) => s.at)) - 1000;
    // From the end, as they are nearly always the latest, and then in the order they were said.
    const mine: Extract<Item, { kind: "user" }>[] = [];
    for (let i = items.length - 1; i >= 0 && items[i].at >= from - SENT_MS; i--) {
      const it = items[i];
      if (it.kind === "user" && !it.from && it.at >= from) mine.unshift(it);
    }
    const has = new Set(this.list.flatMap((s) => (s.item ? [s.item] : [])));
    for (const it of mine) {
      if (has.has(it.id)) continue;
      for (const s of open) {
        const said = this.hide(s.text ?? "");
        if (s.item || it.at < s.at - 1000 || !holds(it.text, said)) continue;
        s.item = it.id;
        delete s.text;
        this.waits.delete(s.id);
        found = true;
        // It is all of this message, so another of the same words is another message.
        if (it.text === said) break;
      }
    }
    const waiting = new Set<string>();
    for (const s of open) {
      if (s.item) continue;
      const q = queue.find((x) => !x.from && !waiting.has(x.id) && x.at >= s.at - 1000 && this.hide(x.text) === this.hide(s.text!));
      if (q) (waiting.add(q.id), this.waits.set(s.id, `q_${q.id}`), this.taken.add(s.id));
      else this.waits.delete(s.id);
    }
    if (found) this.quietly();
  }
  /** The phone's ids for one item of the chat, or for one that waits. */
  of(item: string): string[] {
    return this.list.filter((s) => s.item === item || (!s.item && this.waits.get(s.id) === item)).map((s) => s.id);
  }
}

/** Whether a message is these words, or was joined out of several with them among it. */
const holds = (text: string, said: string) => text === said || text.startsWith(`${said}\n\n`) || text.endsWith(`\n\n${said}`) || text.includes(`\n\n${said}\n\n`);
