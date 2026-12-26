/*
  What a bot's computer at Instabox last showed, for the page of it while it sleeps (boxes.ts remote): the engine's snapshot there and its
  bots' chats, with any session there that waits for an answer, taken through the line just before it is let go. So a chat can be read, and written to, without waking anything. Files
  only this account reads, as the servers' tokens are, and gone with the computer's entry here.
*/
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writePrivate } from "../telegram/private-file.ts";
import { asRecord } from "./client.ts";

export type Shown = { snapshot: Record<string, unknown>; chats: Record<string, unknown> };
/** The chats kept, the ones written in last first, and the most all of it may hold. */
const CHATS = 12;
const MOST = 24 * 1024 * 1024;

export class Last {
  private dir: string;
  private had = new Map<string, Shown>();
  constructor(home: string) {
    this.dir = join(home, "instabox", "last");
  }
  private file(serverId: string) {
    if (!/^s_[a-f0-9]{8,16}$/.test(serverId)) throw new Error("That server can't be named safely.");
    return join(this.dir, `${serverId}.json`);
  }

  of(serverId: string): Shown | undefined {
    const had = this.had.get(serverId);
    if (had) return had;
    try {
      const j = asRecord(JSON.parse(readFileSync(this.file(serverId), "utf8")));
      const snapshot = asRecord(j?.snapshot);
      if (!snapshot) return undefined;
      const s = { snapshot, chats: asRecord(j?.chats) ?? {} };
      this.had.set(serverId, s);
      return s;
    } catch {
      return undefined;
    }
  }

  /** Asked of the engine there, through a line that is up. What it can't say leaves what was known. */
  async take(serverId: string, ask: (method: string, params: unknown) => Promise<unknown>) {
    const snapshot = asRecord(await ask("state.get", {}));
    if (!snapshot || !Array.isArray(snapshot.threads)) return;
    const chats: Record<string, unknown> = {};
    let size = JSON.stringify(snapshot).length;
    const threads = (snapshot.threads as unknown[]).map(asRecord).filter((t) => t && (t.bot !== undefined || t.status === "waiting") && typeof t.id === "string" && /^[\w-]{1,80}$/.test(t.id));
    // What waits for the person first, a bot's work in a project too: its question has to be there to be answered.
    threads.sort((a, b) => Number(b!.status === "waiting") - Number(a!.status === "waiting") || Number(b!.updatedAt ?? 0) - Number(a!.updatedAt ?? 0));
    for (const t of threads.slice(0, CHATS)) {
      const id = t!.id as string;
      const chat = await ask("thread.load", { id });
      size += JSON.stringify(chat ?? null).length;
      if (size > MOST) break;
      chats[id] = chat;
    }
    if (size > MOST && !Object.keys(chats).length) return;
    const s = { snapshot, chats };
    this.had.set(serverId, s);
    writePrivate(this.file(serverId), JSON.stringify(s), { folder: true });
  }

  drop(serverId: string) {
    this.had.delete(serverId);
    rmSync(this.file(serverId), { force: true });
  }
}
