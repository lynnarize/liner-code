/*
  The backups on this Mac of bots that live on a server of the person's: each is copied about once a day when something of it changed, while it
  goes on working there, and the newest wakes here if that server is lost (servers.ts forget, wakeHere). Before these the only copy here was the
  one from before the bot moved.

  A backup is one file, <home>/backups/<bot>/<number>.backup, readable by this account alone, in folders of its alone: a first line that says whose
  it is and from when, then all of the bot packed with gzip (its bundle, then its customers' chats a page at a time), and last the SHA-256 of what
  stands before it. It is written under another name, flushed, and takes its own only once every page is here and was looked through: whatever stops
  a copy on the way (the server gone, Liner Code quit, a full disk) leaves the ones before it as they were. Three are kept, and the oldest goes only
  after the new one stands. One made within an hour of the last (Back up now, pressed again and again) takes the place of that one instead, so that
  the days before stay. The number, not the clock, says which is newer: a clock can be set back. What was found out without a new file (it is
  as it was, the last try failed) is in state.json beside them, and is worth so little that its loss changes nothing.

  A bot is due as its server answers (servers.ts pingLink), so a Mac that slept for days copies as soon as it is back. One is copied at a time,
  behind everything else: no ping, move or list waits for it, and no computer that sleeps is woken or kept awake.

  What a server sends isn't believed further than it has to be: it is exactly that bot, this Mac could take it in as it is (bot-move.ts sound), and
  its ownership number is above that of the copy that left here. It holds no Telegram token, no key and no sign-in. Asked once more right before the
  file takes its name: a bot that came home, moves, was deleted or whose server was forgotten meanwhile gets no backup.

  Backups go once the bot is awake here or was deleted here, and those of a bot made on a server as the person says so, forgetting that server or
  deleting the bot, or once that server answered without it on 30 days. They never go because a server is silent or isn't in the list as the engine
  starts (the list may be what was lost), and those of a bot whose frozen copy is still here stay whatever its server says.
*/
import { createHash, type Hash } from "node:crypto";
import { closeSync, createReadStream, existsSync, fstatSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync } from "node:fs";
import { chmod, mkdir, open, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import type { Bot, BotBackup, BotCopy, BotCopyMore, BotFace, EngineEvent, Item, MoveBundle, ServerBot } from "../../contracts/src/index.ts";
import { BACKUP_EVERY_MS, BACKUP_RETRY_MS, BACKUPS_KEPT } from "../../contracts/src/index.ts";
import { writeAtomic } from "./atomic.ts";
import { type BotMove, restoreError } from "./bot-move.ts";
import { plainWords } from "./plain-words.ts";
import { Lost, type Servers } from "./servers.ts";
import { type Store, uid } from "./store.ts";
import { chatFrom } from "./telegram/customers.ts";
import { linkFrom } from "./telegram/link.ts";
import { telegramHad } from "./telegram/telegram.ts";

/** On how many days a server has to have answered without a bot that was made there before its backups go. */
export const GONE_DAYS = 30;
const DAY_MS = 24 * 3_600_000;
/** A copy made this soon after the one before it takes that one's place, so a few presses in a row don't push out the days before. */
const SOON_MS = 3_600_000;
/** How long nothing may come of one call before it counts as lost: a server reads all of a bot for it. */
const CALL_MS = 2 * 60_000;
/** The most pages of customers' chats one backup takes: a server that never says it is done isn't asked for ever. */
const PAGES = 10_000;
const FILE = /^(\d{8,15})\.backup$/;
const ID = /^[\w-]{1,80}$/;
const MARK = /^[0-9a-f]{64}$/;
/** The most of a file's start that its first line may be. */
const HEAD_MAX = 16_384;
/** The end of a whole file: a new line and the SHA-256, in letters. */
const TAIL = 65;

type Head = { v: 1; botId: string; server: { id: string; name: string }; name: string; face: BotFace; epoch: number; mark: string; at: number; telegram?: true };
/** `from`: where in the file what is packed begins. */
type Copy = { file: string; n: number; head: Head; from: number };
/** What is known of a bot beside its files. `same`: the copy of this mark was all of it still, then. `old`: the version of the server's Liner Code that couldn't be asked. `without`: on how many days its server answered without it, and the last of them. */
type Known = { serverId: string; same?: { mark: string; at: number }; error?: string; errorAt?: number; old?: string; without?: { days: number; last: number } };

export type BackupsOptions = {
  store: Store;
  servers: Pick<Servers, "list" | "has" | "connected" | "rpcVia" | "bots" | "moveOfBot">;
  move: Pick<BotMove, "sound" | "restore" | "undoHalf" | "waking">;
  emit: (e: EngineEvent) => void;
  now?: () => number;
  log?: (line: string) => void;
};

/** Nothing went wrong: the bot isn't one to back up any more. */
class Over extends Error {}
/** Why a backup came to nothing, in a sentence of this Mac's own. */
class Said extends Error {}

const full = (e: unknown) => ["ENOSPC", "EDQUOT"].includes(String((e as NodeJS.ErrnoException)?.code));

export class BotBackups {
  private o: BackupsOptions;
  private store: Store;
  private dir: string;
  private now: () => number;
  private copies = new Map<string, Copy[]>();
  private known = new Map<string, Known>();
  /** Bots copied now or in line for it, each once. */
  private inLine = new Map<string, Promise<void>>();
  private line: Promise<void> = Promise.resolve();
  private going?: string;
  /** How often the backups of a bot went: a copy that was under way then doesn't bring them back. */
  private went = new Map<string, number>();
  private last = "";
  private soon?: NodeJS.Timeout;
  private off: () => void;
  private stopped = false;

  constructor(o: BackupsOptions) {
    this.o = o;
    this.store = o.store;
    this.now = o.now ?? Date.now;
    this.dir = join(o.store.home, "backups");
    this.read();
    this.last = JSON.stringify(this.list());
    this.off = this.store.on((e) => {
      if (e.type === "servers" || e.type === "bot.removed" || (e.type === "bot" && (e.bot.lives || this.copies.has(e.bot.id) || this.known.has(e.bot.id)))) this.lookSoon();
    });
  }

  /** As the engine starts, before any server is asked: what a copy that was cut off left goes, and a bot that was coming back from its backup as the last engine went sleeps again. */
  async start() {
    try {
      for (const id of existsSync(this.dir) ? readdirSync(this.dir) : []) if (ID.test(id)) for (const f of readdirSync(join(this.dir, id))) if (f.endsWith(".tmp")) rmSync(join(this.dir, id, f), { force: true });
    } catch (e) {
      this.log("what was left of a copy is still here", e);
    }
    await this.o.move.undoHalf().catch((e: unknown) => this.log("a bot that was coming back couldn't be put back", e));
    this.look();
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.soon);
    this.off();
  }

  /** A line of the log: what kind of thing went wrong, never a path or anybody's words. */
  private log(what: string, e?: unknown) {
    const code = (e as NodeJS.ErrnoException | undefined)?.code;
    (this.o.log ?? ((l: string) => console.error(l)))(`[backups] ${what}${typeof code === "string" ? ` (${code})` : ""}`);
  }

  /* What is here. */

  private folder(botId: string) {
    if (!ID.test(botId)) throw new Said("That bot can't be named safely.");
    return join(this.dir, botId);
  }
  private read() {
    try {
      for (const id of existsSync(this.dir) ? readdirSync(this.dir) : []) {
        if (!ID.test(id)) continue;
        const list = readdirSync(this.folder(id)).flatMap((f) => ((c) => (c && c.head.botId === id ? [c] : []))(readHead(join(this.folder(id), f), f)));
        if (list.length) this.copies.set(id, list.sort((a, b) => b.n - a.n));
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOTDIR") this.log("the backups couldn't be read", e);
    }
    try {
      const saved = JSON.parse(readFileSync(join(this.dir, "state.json"), "utf8")) as { bots?: unknown };
      for (const [id, k] of Array.isArray(saved.bots) ? (saved.bots as [unknown, Known][]) : []) if (typeof id === "string" && ID.test(id) && typeof k?.serverId === "string") this.known.set(id, knownFrom(k));
    } catch {
      // Not there yet, or lost: the files say all that matters.
    }
  }
  private save() {
    if (!this.known.size && !existsSync(this.dir)) return;
    try {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      writeAtomic(join(this.dir, "state.json"), `${JSON.stringify({ v: 1, bots: [...this.known] })}\n`, { mode: 0o600 });
    } catch (e) {
      this.log("what is known of the backups couldn't be saved", e);
    }
  }
  private note(botId: string, serverId: string, patch: Partial<Known>) {
    const next = { ...this.known.get(botId), ...patch, serverId };
    for (const k of Object.keys(next) as (keyof Known)[]) if (next[k] === undefined) delete next[k];
    this.known.set(botId, next);
  }

  private record(botId: string): Bot | undefined {
    return this.store.bots.find((b) => b.id === botId && !b.retired);
  }
  /** The newest backup that would be taken in: one whose number is no higher than that of the frozen copy here is of a bot that is older than it. */
  private newest(botId: string): Copy | undefined {
    const own = this.record(botId);
    if (own && !own.lives) return undefined;
    return this.copies.get(botId)?.find((c) => !own || c.head.epoch > (own.epoch ?? 0));
  }
  /** When a copy was last known to be all of its bot. */
  private atOf(c: Copy) {
    const same = this.known.get(c.head.botId)?.same;
    return same?.mark === c.head.mark ? same.at : c.head.at;
  }

  /** servers.backups: every bot that lives on a server, those it had and this Mac has a backup or a frozen copy of included. */
  list(): BotBackup[] {
    const out = new Map<string, BotBackup>();
    const put = (botId: string, serverId: string, who: { name: string; face: BotFace }) => {
      const own = this.record(botId);
      if (out.has(botId) || (own && !own.lives)) return;
      const c = this.newest(botId);
      const k = this.known.get(botId);
      out.set(botId, { serverId, botId, name: who.name, face: who.face, ...(c ? { at: this.atOf(c), ...(c.head.telegram ? { telegram: true as const } : {}) } : {}), ...(k?.error ? { error: k.error, errorAt: k.errorAt } : {}), ...(this.going === botId ? { copying: true as const } : {}) });
    };
    const { servers } = this.o.servers.list();
    for (const s of servers) for (const b of s.bots ?? []) put(b.id, s.id, b);
    for (const b of this.store.bots) if (!b.retired && b.lives?.state === "gone") put(b.id, b.lives.on, b);
    for (const [id, [c]] of this.copies) put(id, this.record(id)?.lives?.on ?? c.head.server.id, c.head);
    return [...out.values()];
  }
  private changed() {
    const list = this.list();
    const key = JSON.stringify(list);
    if (key === this.last) return;
    this.last = key;
    this.o.emit({ type: "server.backups", backups: list });
  }
  /** After what goes on now: a bot's record is put awake before it is on the disk, and nothing goes before that. */
  private lookSoon() {
    if (this.stopped) return;
    this.soon ??= setTimeout(() => {
      this.soon = undefined;
      if (!this.stopped) this.look();
    }, 0);
    this.soon.unref?.();
  }
  /** What nobody needs any more goes, and the app hears how it stands. */
  private look() {
    for (const id of new Set([...this.copies.keys(), ...this.known.keys()])) {
      const own = this.record(id);
      if (!own || own.lives) continue;
      // Awake here: only once the disk says so too.
      try {
        this.store.flushDue();
      } catch {
        continue;
      }
      this.drop([id]);
    }
    this.changed();
  }

  /** The backups of these bots go: they are awake here, or the person deleted them. */
  drop(ids: readonly string[]) {
    for (const id of ids) {
      this.went.set(id, (this.went.get(id) ?? 0) + 1);
      this.copies.delete(id);
      this.known.delete(id);
      try {
        rmSync(this.folder(id), { recursive: true, force: true });
      } catch (e) {
        this.log("a backup nobody needs is still here", e);
      }
    }
    if (ids.length) this.save();
    this.changed();
  }

  /* Copying. */

  /** A server answered, and said which bots live there: those that are due are copied, behind everything else. Never waited for. */
  met(serverId: string, there: readonly Pick<ServerBot, "id">[]) {
    if (this.stopped) return;
    const now = this.now();
    let noted = false;
    for (const id of new Set([...this.copies.keys(), ...this.known.keys()])) {
      const k = this.known.get(id);
      const on = this.copies.get(id)?.[0].head.server.id ?? k?.serverId;
      if (on !== serverId) continue;
      const today = Math.floor(now / DAY_MS);
      const gone = !there.some((b) => b.id === id) && !this.record(id);
      // Each day once, and only one it answered on: this Mac may have been shut for weeks in between, or its clock set.
      if (gone ? k?.without && today <= k.without.last : !k?.without) continue;
      const days = (k?.without?.days ?? 0) + 1;
      if (gone && days > GONE_DAYS) {
        this.drop([id]);
        continue;
      }
      this.note(id, serverId, { without: gone ? { days, last: today } : undefined });
      noted = true;
    }
    if (noted) this.save();
    this.look();
    const version = this.versionOf(serverId);
    for (const b of there) if (this.due(b.id, now, version)) void this.enqueue(serverId, b.id);
  }
  private versionOf(serverId: string) {
    const s = this.o.servers.list().servers.find((x) => x.id === serverId);
    return s?.facts?.version ?? s?.version ?? "";
  }
  private due(botId: string, now: number, version: string) {
    const k = this.known.get(botId);
    // One that failed because Liner Code there was too old is asked again as soon as that is another.
    if (k?.errorAt !== undefined && k.errorAt <= now && now - k.errorAt < BACKUP_RETRY_MS && (k.old === undefined || k.old === version)) return false;
    const c = this.newest(botId);
    const at = c && this.atOf(c);
    // From later than now: the clock was set back since, and would keep it from being due for as long.
    return at === undefined || at > now || now - at >= BACKUP_EVERY_MS;
  }

  /** servers.backUp: the person's press. Every bot of that server that changed, one after the other, whenever it was last tried. */
  async backUp(serverId: string): Promise<BotBackup[]> {
    const s = this.o.servers.list().servers.find((x) => x.id === serverId);
    if (!s) throw new Error("That server isn't in Liner Code's list any more.");
    // One that sleeps isn't woken for it.
    if (!this.o.servers.connected(serverId)) throw new Error(`${s.name} can't be reached right now.`);
    const there = await this.o.servers.bots({ id: serverId });
    await Promise.all(there.map((b) => this.enqueue(serverId, b.id, true)));
    return this.list();
  }

  private enqueue(serverId: string, botId: string, pressed = false): Promise<void> {
    const had = this.inLine.get(botId);
    if (had) return had;
    const p = this.line.then(() => this.copyOne(serverId, botId, pressed)).finally(() => this.inLine.delete(botId));
    this.inLine.set(botId, p);
    this.line = p.catch(() => {});
    return this.line;
  }
  private async copyOne(serverId: string, botId: string, pressed: boolean) {
    // Its server went while it stood in line: nothing was tried, so it is due as that answers again.
    if (this.stopped || !this.o.servers.has(serverId) || (!pressed && !this.o.servers.connected(serverId))) return;
    const began = this.stands(serverId, botId);
    if (began === undefined) return;
    const name = this.o.servers.list().servers.find((x) => x.id === serverId)!.name;
    const version = this.versionOf(serverId);
    this.going = botId;
    this.changed();
    try {
      await this.copy(serverId, name, botId);
      this.note(botId, serverId, { error: undefined, errorAt: undefined, old: undefined, without: undefined });
    } catch (e) {
      // One that isn't to be backed up any more didn't fail, whatever the server said of it.
      if (!(e instanceof Over) && !this.stopped && this.stands(serverId, botId) === began) {
        const old = e instanceof Error && /^Unknown method\b/.test(e.message);
        this.note(botId, serverId, { error: old ? `Update Liner Code on ${name} first, then it can be backed up.` : this.said(e, name), errorAt: this.now(), old: old ? version : undefined });
        this.log("a bot couldn't be backed up", e);
      }
    } finally {
      this.going = undefined;
    }
    this.save();
    this.look();
  }
  /** Why it came to nothing, as the person reads it. */
  private said(e: unknown, name: string): string {
    if (full(e)) return "This Mac's disk is full.";
    if (e instanceof Said || e instanceof Lost) return e.message;
    if (typeof (e as NodeJS.ErrnoException)?.syscall === "string") return "The backup couldn't be written on this Mac.";
    // The server's own words, unless they are a program's, which may name folders or hold what somebody wrote.
    const words = e instanceof Error ? plainWords(e.message).replace(/\s+/g, " ").trim() : "";
    return words && words.length <= 300 && !/JSON|\b[A-Z]{4,}\b.*:|[\\/~][\w.-]+[\\/]/.test(words) ? words : `${name} couldn't make the copy.`;
  }

  /** What a copy that is begun now has to find again as it ends; undefined for a bot that isn't one to back up. */
  private stands(serverId: string, botId: string): string | undefined {
    const own = this.record(botId);
    if (!ID.test(botId) || !this.o.servers.has(serverId) || (own && !own.lives) || this.o.servers.moveOfBot(botId)) return undefined;
    // It went to another server of the list, and only that one has it.
    if (own?.lives && (own.lives.state !== "gone" || (own.lives.on !== serverId && this.o.servers.has(own.lives.on)))) return undefined;
    return JSON.stringify([own?.epoch, own?.lives, this.went.get(botId)]);
  }

  private async copy(serverId: string, server: string, botId: string) {
    const began = this.stands(serverId, botId);
    const still = () => {
      if (this.stopped || began === undefined || this.stands(serverId, botId) !== began) throw new Over();
    };
    const at = this.now();
    let had = this.newest(botId);
    // One that isn't whole any more is no reason to leave this one out.
    if (had && !(await whole(had))) had = void this.aside(had);
    const got = (await this.o.servers.rpcVia(serverId, "move.copy", { botId, ...(had ? { have: had.head.mark } : {}) }, CALL_MS)) as BotCopy | null;
    still();
    const odd = () => new Said(`${server} sent something that isn't a backup, so it wasn't kept.`);
    if (!got || typeof got !== "object" || !MARK.test(String(got.mark))) throw odd();
    if (got.same) {
      if (!had || got.mark !== had.head.mark) throw odd();
      return this.note(botId, serverId, { same: { mark: got.mark, at } });
    }
    const bundle = clean(got.bundle);
    const bot = bundle?.bots[0];
    if (!bundle || bundle.bots.length !== 1 || bot!.id !== botId || bundle.groups.length || bundle.asks.length) throw odd();
    try {
      this.o.move.sound(bundle);
    } catch {
      throw odd();
    }
    const epoch = Number.isSafeInteger(bot!.epoch) && bot!.epoch! >= 0 ? bot!.epoch! : 0;
    const own = this.record(botId);
    if (own && epoch <= (own.epoch ?? 0)) throw new Said(`${server} has an older ${own.name} than this Mac, so it wasn't copied.`);
    const before = this.copies.get(botId)?.[0];
    if (before && epoch < before.head.epoch) throw new Said(`${server} has an older ${before.head.name} than the last backup, so it wasn't copied.`);
    const kept = this.o.servers.list().servers.find((s) => s.id === serverId)?.bots?.find((b) => b.id === botId);
    const head: Head = { v: 1, botId, server: { id: serverId, name: server }, name: kept?.name ?? String(bot!.name), face: kept?.face ?? bot!.face, epoch, mark: got.mark, at, ...(got.chats && bot!.telegramAsk ? { telegram: true as const } : {}) };
    const folder = this.folder(botId);
    for (const d of [this.dir, folder]) await mkdir(d, { recursive: true, mode: 0o700 }).then(() => chmod(d, 0o700));
    const n = Math.max(0, ...readdirSync(folder).map((f) => Number(/^(\d{8,15})\./.exec(f)?.[1] ?? 0))) + 1;
    const file = join(folder, `${String(n).padStart(8, "0")}.backup`);
    const tmp = `${file}.${uid("w")}.tmp`;
    try {
      const from = await write(tmp, head, this.lines(serverId, botId, bundle, got.chats === true, still, odd));
      // Nothing is waited for from here to the name.
      still();
      renameSync(tmp, file);
      flushFolder(folder);
      this.copies.set(botId, [{ file, n, head, from }, ...(this.copies.get(botId) ?? [])]);
      this.note(botId, serverId, { same: undefined });
    } finally {
      rmSync(tmp, { force: true });
    }
    this.prune(botId);
  }
  /** What is packed in a backup, a line each: the bundle, then its customers' chats as they come from the server, each looked through first, and last their cards and how the Telegram bot stood. */
  private async *lines(serverId: string, botId: string, bundle: MoveBundle, chats: boolean, still: () => void, odd: () => Error): AsyncGenerator<string> {
    yield `${JSON.stringify(bundle)}\n`;
    if (!chats) return;
    /** Whose chat came, and the ask that waited in it. */
    const came = new Map<string, string | undefined>();
    let after: string | undefined;
    for (let i = 0; i < PAGES; i++) {
      const page = (await this.o.servers.rpcVia(serverId, "move.copyChats", { botId, ...(after === undefined ? {} : { after }) }, CALL_MS)) as BotCopyMore | null;
      still();
      if (!page || typeof page !== "object") throw odd();
      if (page.next !== undefined) {
        const list = Array.isArray(page.chats?.list) && page.chats.bot === botId ? page.chats.list.map(chatFrom) : [];
        if (typeof page.next !== "string" || !page.next || page.next === after || !list.length || list.some((c) => !c)) throw odd();
        for (const c of list) came.set(c!.id, c!.ask?.ask);
        after = page.next;
        yield `${JSON.stringify({ chats: { bot: botId, list }, next: "more" } satisfies BotCopyMore)}\n`;
        continue;
      }
      const t = page.telegram?.[0];
      // Its last customer let go of between the two calls: there is nothing of Telegram's any more.
      if (!t) return;
      const link = linkFrom(t.link);
      if (t.bot !== botId || page.telegram!.length !== 1 || (t.link !== undefined && !link)) throw odd();
      // Somebody who wrote for the first time while the pages came may have no chat in them: they, and their card, are in the next backup, as is a card that
      // waits for an answer its chat here doesn't ask for yet. Field by field, so that no token comes in here.
      const stands = (x: Item | undefined) => x?.kind === "customersdone" || (x?.kind === "customerask" && came.has(x.customer) && (!["waiting", "sending", "unsure"].includes(x.state) || came.get(x.customer) === x.ask));
      const cards = (Array.isArray(t.cards) ? t.cards : []).filter((c) => stands(c?.item)).map((c) => ({ ...(typeof c.after === "string" ? { after: c.after } : {}), item: c.item }));
      const customers = (Array.isArray(t.customers) ? t.customers : []).map(String).filter((id) => came.has(id));
      yield `${JSON.stringify({ telegram: [{ bot: botId, ...(link ? { link } : {}), customers, cards }] } satisfies BotCopyMore)}\n`;
      return;
    }
    throw odd();
  }
  /** One past three goes, with what isn't whole among the older ones: the oldest, or the one right before the new one where that was made under an hour earlier (SOON_MS). */
  private prune(botId: string) {
    const list = this.copies.get(botId) ?? [];
    const pressed = list.length > BACKUPS_KEPT && Math.abs(list[0].head.at - list[1].head.at) < SOON_MS;
    const kept = list.filter((_c, i) => !(pressed && i === 1)).slice(0, BACKUPS_KEPT);
    this.copies.set(botId, kept);
    const oldest = kept[BACKUPS_KEPT - 1]?.n;
    if (oldest === undefined) return;
    try {
      const gone = (n: number) => n < oldest || (pressed && n === list[1].n);
      for (const f of readdirSync(this.folder(botId))) if (/^\d{8,15}\./.test(f) && gone(Number.parseInt(f, 10))) rmSync(join(this.folder(botId), f), { force: true });
    } catch (e) {
      this.log("an old backup is still here", e);
    }
  }
  /** One that isn't whole is no backup any more. It stays beside the others under another name, until newer ones took its place. */
  private aside(c: Copy) {
    try {
      renameSync(c.file, `${c.file}.damaged`);
    } catch (e) {
      this.log("a damaged backup couldn't be put aside", e);
    }
    this.copies.set(c.head.botId, (this.copies.get(c.head.botId) ?? []).filter((x) => x !== c));
    if (!this.copies.get(c.head.botId)!.length) this.copies.delete(c.head.botId);
  }

  /* Waking one here. */

  /** Bots made on a server, which this Mac knows by their backups alone. */
  made(serverId: string): { id: string; name: string }[] {
    return [...this.copies.keys()].flatMap((id) => ((c) => (c && !this.record(id) && c.head.server.id === serverId ? [{ id, name: c.head.name }] : []))(this.newest(id)));
  }
  has(botId: string) {
    return this.newest(botId) !== undefined;
  }
  /** The server a bot was made on that this Mac knows by its backups alone; undefined for any other. */
  madeOn(botId: string): string | undefined {
    return this.record(botId) ? undefined : this.newest(botId)?.head.server.id;
  }
  /** A server is in the list no more, by the person's press: what is known of bots made there that have no backup goes. One that has any is settled by its own press first, or stays. */
  forgot(serverId: string) {
    this.drop([...this.known].filter(([id, k]) => k.serverId === serverId && !this.copies.has(id) && !this.record(id)).map(([id]) => id));
  }

  /**
    Before any of these bots wakes from its newest backup: whether each can still be read and taken in. One that can't be is set aside and the
    person is told of the next, whose date they haven't seen, rather than woken with that.
  */
  async sure(ids: readonly string[]) {
    for (const id of ids) {
      const c = this.newest(id);
      if (!c) continue;
      try {
        if (!(await whole(c))) throw new Error();
        this.o.move.sound((await this.bundleOf(c)) as MoveBundle);
        for await (const _ of this.more(c)) void _;
        continue;
      } catch (e) {
        this.log("a backup can't be read any more", e);
        // It may be whole, and only the disk doesn't give it now.
        if (typeof (e as NodeJS.ErrnoException).syscall === "string" && existsSync(c.file)) throw new Error(`The newest backup of ${c.head.name} can't be read right now, so nothing was changed. Try again.`);
      }
      this.aside(c);
      this.save();
      this.changed();
      const next = this.newest(id);
      const own = this.record(id);
      const at = next ? this.atOf(next) : own?.lives?.at;
      if (at === undefined) throw new Error(`The newest backup of ${c.head.name} is damaged, so it was set aside and nothing else was changed. There is no other copy of it here.`);
      const day = new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
      const time = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
      if (next) throw new Error(`The newest backup of ${c.head.name} is damaged, so it was set aside and nothing else was changed. The next one is of ${day} at ${time}: press again to use that.`);
      throw new Error(`The newest backup of ${c.head.name} is damaged, so it was set aside and nothing else was changed. What is left is the copy from before it moved, of ${day} at ${time}: press again to use that.`);
    }
  }
  /** A bot awake here from its newest backup, which goes once it is (look). False where there is none. */
  async wake(botId: string, above: number): Promise<boolean> {
    const b = this.record(botId);
    if (b && (!b.lives || this.o.move.waking(b))) throw new Error(b.lives ? `${b.name} is being woken from its backup now. Look again in a moment.` : `${b.name} is awake on this Mac already.`);
    const c = this.newest(botId);
    if (!c) return false;
    const bundle = (await this.bundleOf(c).catch((e: unknown) => {
      throw restoreError(e);
    })) as MoveBundle;
    const own = b?.lives;
    await this.o.move.restore({ bundle, more: () => this.more(c), from: own ? { id: own.on, name: own.name } : c.head.server, at: this.atOf(c), above: Math.max(above, c.head.epoch + 1) });
    return true;
  }
  private async bundleOf(c: Copy): Promise<unknown> {
    for await (const line of linesOf(c)) return JSON.parse(line) as unknown;
    throw new Error();
  }
  private async *more(c: Copy): AsyncGenerator<BotCopyMore> {
    let first = true;
    for await (const line of linesOf(c)) {
      if (!first) yield JSON.parse(line) as BotCopyMore;
      first = false;
    }
  }
}

/* ---------------------------------------------------------------- the files */

const knownFrom = (k: Known): Known => {
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
  const same = k.same && MARK.test(String(k.same.mark)) && num(k.same.at) !== undefined ? { mark: k.same.mark, at: k.same.at } : undefined;
  return { serverId: k.serverId, ...(same ? { same } : {}), ...(typeof k.error === "string" && num(k.errorAt) !== undefined ? { error: k.error, errorAt: k.errorAt } : {}), ...(typeof k.old === "string" ? { old: k.old } : {}), ...(num(k.without?.days) !== undefined && num(k.without?.last) !== undefined ? { without: { days: k.without!.days, last: k.without!.last } } : {}) };
};

/** The fields a bundle has and no others, with nothing of how the bot is connected to Telegram there. Undefined for what is none. */
function clean(b: MoveBundle | undefined): MoveBundle | undefined {
  if (!b || typeof b !== "object" || [b.bots, b.groups, b.homes, b.threads, b.routines, b.runs, b.asks, b.tasks, b.work].some((x) => !Array.isArray(x)) || !b.bots.every((x) => x && typeof x === "object")) return undefined;
  const { v, moveId, from, groups, homes, threads, items, memory, kit, routines, runs, asks, tasks, plans, work } = b;
  return { v, moveId, from: { name: String(from?.name ?? ""), zone: String(from?.zone ?? "") }, bots: b.bots.map(({ telegram: _t, lives: _l, telegramHad: had, ...x }) => ({ ...x, ...((as) => (as ? { telegramHad: as } : {}))(telegramHad(had)) }) as Bot), groups, homes, threads, items, memory, ...(kit === undefined ? {} : { kit }), routines, runs, asks, tasks, ...(plans === undefined ? {} : { plans }), work };
}

/** What a file's first line says of it, where it has the end of a whole one. */
function readHead(file: string, name: string): Copy | undefined {
  const n = Number(FILE.exec(name)?.[1] ?? 0);
  if (!n) return undefined;
  let fd: number | undefined;
  try {
    fd = openSync(file, "r");
    const { size } = fstatSync(fd);
    const start = Buffer.alloc(Math.min(size, HEAD_MAX));
    readSync(fd, start, 0, start.length, 0);
    const end = start.indexOf(10);
    const tail = Buffer.alloc(TAIL);
    if (end < 0 || size < end + 1 + TAIL || readSync(fd, tail, 0, TAIL, size - TAIL) !== TAIL || tail[0] !== 10 || !MARK.test(tail.toString("latin1", 1))) return undefined;
    const h = JSON.parse(start.toString("utf8", 0, end)) as Head;
    if (h?.v !== 1 || typeof h.botId !== "string" || typeof h.server?.id !== "string" || typeof h.server.name !== "string" || typeof h.name !== "string" || !h.face || !Number.isFinite(h.epoch) || !Number.isFinite(h.at) || !MARK.test(String(h.mark))) return undefined;
    return { file, n, head: h, from: end + 1 };
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Writes a whole one, and flushes it. Where what is packed begins in it. */
async function write(file: string, head: Head, lines: AsyncGenerator<string>): Promise<number> {
  const first = Buffer.from(`${JSON.stringify(head)}\n`);
  if (first.length > HEAD_MAX) throw new Said("That bot can't be named safely.");
  const fh = await open(file, "wx", 0o600);
  try {
    const sum: Hash = createHash("sha256").update(first);
    await fh.writeFile(first);
    await pipeline(Readable.from(lines), createGzip(), async (packed: AsyncIterable<Buffer>) => {
      for await (const piece of packed) {
        sum.update(piece);
        await fh.writeFile(piece);
      }
    });
    await fh.writeFile(`\n${sum.digest("hex")}`);
    await fh.sync();
  } finally {
    await fh.close();
  }
  return first.length;
}
/** The name of a file just put in a folder is on the disk too. */
function flushFolder(dir: string) {
  try {
    const fd = openSync(dir, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    // a folder that can't be flushed: the rename is as safe as the system makes it
  }
}

/** Whether a file is still what was written, by its own sum. */
async function whole(c: Copy): Promise<boolean> {
  try {
    const sum = createHash("sha256");
    let end: Buffer = Buffer.alloc(0);
    for await (const piece of createReadStream(c.file) as AsyncIterable<Buffer>) {
      const all = Buffer.concat([end, piece]);
      const cut = Math.max(0, all.length - TAIL);
      sum.update(all.subarray(0, cut));
      end = all.subarray(cut);
    }
    return end.toString("latin1") === `\n${sum.digest("hex")}`;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
}
/** What is packed in one, a line at a time: a bot's customers' chats may be far more than is held at once. */
async function* linesOf(c: Copy): AsyncGenerator<string> {
  const { size } = await stat(c.file);
  const out = createGunzip();
  const read = createReadStream(c.file, { start: c.from, end: size - TAIL - 1 });
  read.on("error", (e) => out.destroy(e));
  read.pipe(out);
  try {
    let open: Buffer[] = [];
    for await (const piece of out as AsyncIterable<Buffer>) {
      let from = 0;
      for (let end = piece.indexOf(10); end >= 0; end = piece.indexOf(10, from)) {
        yield Buffer.concat([...open, piece.subarray(from, end)]).toString("utf8");
        open = [];
        from = end + 1;
      }
      open.push(piece.subarray(from));
    }
  } finally {
    read.destroy();
    out.destroy();
  }
}
