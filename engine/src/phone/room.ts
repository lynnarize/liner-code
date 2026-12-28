/*
  Who may hold a connection to the door. Anybody can open one, and hold it with half a request, a body that never ends or an answer that is
  never read. So strangers have a small room of their own: when it is full, the one that is there longest goes, never the one that just
  came, since that may be the phone's. A connection is a stranger's until a request on it shows a phone's cookie, and while such a request
  goes on it stands outside that room, where nobody can push it out.

  What forwards to the door may send one person's requests and another's down the same connection, so it is told by each request anew.
*/
import type { Socket } from "node:net";

export class Room {
  /** Connections with nothing of a phone's on them now, the longest there first. */
  private strangers = new Set<Socket>();
  /** How many requests of phones go on on each. */
  private phones = new Map<Socket, number>();
  private most: number;

  constructor(most: number) {
    this.most = most;
  }

  came(s: Socket) {
    s.once("close", () => {
      this.strangers.delete(s);
      this.phones.delete(s);
    });
    this.waits(s);
  }
  private waits(s: Socket) {
    this.strangers.add(s);
    for (const old of this.strangers) {
      if (this.strangers.size <= this.most) break;
      this.strangers.delete(old);
      old.destroy();
    }
  }
  /** A request of a phone's on it, until what this gives is called. */
  knows(s: Socket): () => void {
    this.strangers.delete(s);
    this.phones.set(s, (this.phones.get(s) ?? 0) + 1);
    let over = false;
    return () => {
      if (over) return;
      over = true;
      const left = (this.phones.get(s) ?? 1) - 1;
      if (left > 0) return void this.phones.set(s, left);
      this.phones.delete(s);
      if (!s.destroyed) this.waits(s);
    };
  }
}
