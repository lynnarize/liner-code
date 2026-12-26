/*
  The person's own order of the Bots list (contracts/src/bots.ts BotFolder, Bot.hidden): their folders, which bots are in each, and
  which bots are hidden. Only about the list: nothing here changes what a bot does, and no agent tool reaches it. A pin is the bot's
  chat's own (Thread.pinned), set as any session's; a bot pinned, deleted or gone leaves its folder here, whichever way that happened.

  The list is this computer's, so a bot that lives on the person's server is sorted here like any other: its record here changes in
  nothing but this mark, and a move takes none of it along (bot-move.ts).
*/
import type { Bot, BotFolder } from "../../contracts/src/index.ts";
import { BOT_FOLDER_NAME_MAX, BOT_FOLDERS_MAX } from "../../contracts/src/index.ts";
import { uid, type Store } from "./store.ts";

export class BotFolders {
  private store: Store;

  constructor(store: Store) {
    this.store = store;
    store.on((e) => {
      if (e.type === "thread" && e.thread.pinned && e.thread.bot !== undefined) this.takeOut(e.thread.bot);
      if (e.type === "bot" && e.bot.retired) this.takeOut(e.bot.id);
      if (e.type === "bot.removed") this.takeOut(e.id);
    });
  }

  /** A folder's name as it is kept: no spaces round it, on one line. */
  private checkName(name: unknown) {
    const n = typeof name === "string" ? name.normalize("NFC").trim() : "";
    if (!n || n.length > BOT_FOLDER_NAME_MAX) throw new Error(`A folder's name is 1 to ${BOT_FOLDER_NAME_MAX} characters.`);
    if (/[\p{Cc}\u2028\u2029]/u.test(n)) throw new Error("A folder's name is on one line, in letters you can see.");
    return n;
  }
  private folder(id: unknown) {
    const f = this.store.botFolders.find((x) => x.id === id);
    if (!f) throw new Error("There's no such folder.");
    return f;
  }
  /** A bot in the list: not deleted. One that lives on a server counts, as the list is here. */
  private bot(id: unknown) {
    const b = this.store.bots.find((x) => x.id === id && !x.retired);
    if (!b) throw new Error("There's no such bot.");
    return b;
  }

  private without(botId: string) {
    return this.store.botFolders.map((f) => (f.bots.includes(botId) ? { ...f, bots: f.bots.filter((x) => x !== botId) } : f));
  }
  /** A bot out of whichever folder it is in; nothing is said when it is in none. */
  private takeOut(botId: string) {
    if (this.store.botFolders.some((f) => f.bots.includes(botId))) this.store.setBotFolders(this.without(botId));
  }
  /** In a folder a bot isn't pinned: putting it in one takes its pin off. */
  private unpin(b: Bot) {
    if (this.store.threads.find((t) => t.id === b.threadId)?.pinned) this.store.patchThread(b.threadId, { pinned: undefined });
  }

  /** bots.hide: out of the list, or back in it. Its folder and its pin stay, so it comes back where it was. */
  hide(p: { id: string; hidden: boolean }): Bot {
    const b = this.bot(p.id);
    if (typeof p.hidden !== "boolean") throw new Error("Say whether the bot is hidden.");
    if (Boolean(b.hidden) === p.hidden) return b;
    const { hidden: _h, ...rest } = b;
    return this.store.putBot(p.hidden ? { ...rest, hidden: true } : rest);
  }

  add(p: { name: string; botId?: string }): BotFolder {
    const name = this.checkName(p.name);
    const b = p.botId === undefined ? undefined : this.bot(p.botId);
    if (this.store.botFolders.length >= BOT_FOLDERS_MAX) throw new Error(`You can have ${BOT_FOLDERS_MAX} folders at most. Delete one first.`);
    if (b) this.unpin(b);
    const f: BotFolder = { id: uid("fold"), name, bots: b ? [b.id] : [] };
    this.store.setBotFolders([...(b ? this.without(b.id) : this.store.botFolders), f]);
    return f;
  }

  update(p: { id: string; name?: string; folded?: boolean }): BotFolder {
    const f = this.folder(p.id);
    const name = p.name === undefined ? f.name : this.checkName(p.name);
    if (p.folded !== undefined && typeof p.folded !== "boolean") throw new Error("A folder is folded or open.");
    const folded = p.folded ?? Boolean(f.folded);
    if (name === f.name && folded === Boolean(f.folded)) return f;
    const next: BotFolder = { id: f.id, name, ...(folded ? { folded: true as const } : {}), bots: f.bots };
    this.store.setBotFolders(this.store.botFolders.map((x) => (x.id === f.id ? next : x)));
    return next;
  }

  order(p: { ids: string[] }): BotFolder[] {
    const all = this.store.botFolders;
    const ids = Array.isArray(p.ids) ? p.ids : [];
    // Every folder once: an order from a list that is out of date would lose one otherwise.
    if (ids.length !== all.length || all.some((f) => !ids.includes(f.id))) throw new Error("Your folders changed meanwhile. Try again.");
    return this.store.setBotFolders(ids.map((id) => this.folder(id)));
  }

  remove(p: { id: string }): BotFolder[] {
    const f = this.folder(p.id);
    return this.store.setBotFolders(this.store.botFolders.filter((x) => x.id !== f.id));
  }

  put(p: { botId: string; folder: string | null; at?: number }): BotFolder[] {
    const b = this.bot(p.botId);
    if (p.folder === null) {
      this.takeOut(b.id);
      return this.store.botFolders;
    }
    const to = this.folder(p.folder);
    if (p.at !== undefined && (!Number.isInteger(p.at) || p.at < 0)) throw new Error("A place in a folder is 0 or more.");
    this.unpin(b);
    if (p.at === undefined && to.bots.includes(b.id)) return this.store.botFolders;
    return this.store.setBotFolders(
      this.without(b.id).map((f) => {
        if (f.id !== to.id) return f;
        const at = Math.min(p.at ?? f.bots.length, f.bots.length);
        return { ...f, bots: [...f.bots.slice(0, at), b.id, ...f.bots.slice(at)] };
      }),
    );
  }
}
