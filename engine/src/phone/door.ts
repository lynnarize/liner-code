/*
  The door a phone comes in through, on the computer the bots live on (contracts/src/phone.ts): a listener of its own, apart from the
  engine's (server.ts), that answers a phone the person added and nobody else, and only the few calls a phone may make:
  - GET  /p/, /p/assets/…    the phone's page, from memory by exact name (page.ts)
  - POST /p/pair             a code from the Mac's picture for a cookie, once
  - GET  /p/state, /p/chat, /p/events   the person's bots that live here, their own chats and what happens in them (feed.ts, items.ts)
  - POST /p/do               a message, a stop, an answer (deeds.ts)
  - GET  /p/here/…           the Mac trying the address: a word only this door can make (look.ts), and to anybody else a page that isn't there
  Everything else is an empty 404. Nothing of the engine's own (/rpc, /events, /surface, the app) is on this listener.

  It stands open to the internet, behind whatever forwards an https address to it, so it is built for strangers. It listens only while a
  phone is added or one is being added, on this computer's own loopback, or wider where what forwards to it can't reach that. A request is
  answered only when its Host is one of the addresses the Mac named, or loopback, as a forwarder may write it; a change only with the Origin
  of that address and as JSON. A body is small and has a time to come in. A code is 192 random bits, kept in memory as its hash, good once
  and for ten minutes; the right one is taken however many wrong ones were tried, so nobody can keep the person out by guessing. A phone's
  cookie is 256 random bits, which only the browser holds: here is its hash alone, in a 0600 file. What says no says it alike for whatever
  reason, and says nothing of what this is.
*/
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import type { Bot, BotFace, Language, Phone, PhoneDoor, PhoneEvent, PhoneNoTailscale, PhoneState } from "../../../contracts/src/index.ts";
import { LANGUAGES, PHONE_CODE_MS, PHONE_PATH, PHONE_PORT, PHONES_MAX, BOT_SHAPES, BOT_TINTS } from "../../../contracts/src/index.ts";
import type { Bots } from "../bots.ts";
import { cleanName } from "../mcp-apps.ts";
import { enginePath } from "../paths.ts";
import { plainWords } from "../plain-words.ts";
import { sayIn } from "../say.ts";
import type { Store } from "../store.ts";
import { writePrivate } from "../telegram/private-file.ts";
import { defaultDeps, Tunnel, type TunnelDeps } from "../tunnel.ts";
import { Deeds } from "./deeds.ts";
import { Feed, livesHere, type FeedOptions } from "./feed.ts";
import type { About } from "./items.ts";
import { answerLook, newLook } from "./look.ts";
import { pageFiles, type PageFile } from "./page.ts";
import { Room } from "./room.ts";
import { SentByPhones } from "./sent.ts";

export type DoorOptions = {
  store: Store;
  bots: Bots;
  /** The engine's own calls, for the few the door makes for a phone. */
  call: (method: string, params: unknown) => Promise<unknown>;
  computer: string;
  env: NodeJS.ProcessEnv;
  /** The folder with the phone's page (ui/dist-phone, which the server's package has at the same place). */
  page?: string;
  /** What each bot does now (server-mode.ts botsNow). Unset: worked out from its chat alone. */
  standing?: FeedOptions["standing"];
  /** Why nothing new starts here now (a restart), or undefined. */
  draining?: () => string | undefined;
  /** Known keys out of a text (vault.ts hide). */
  hide?: (s: string) => string;
  now?: () => number;
  log?: (line: string) => void;
  /** The first port tried; 0 is any free one. */
  port?: number;
  /** How Tailscale is run: a test's own, never the real one. */
  tunnel?: TunnelDeps;
  waits?: Partial<Waits>;
};
type Waits = {
  /** How long a request may take to come in, headers and body. */
  requestMs: number;
  /** How often a stream says that the way is up, and how long one stands before it is ended for the phone to open the next. */
  beatMs: number;
  streamMs: number;
  /** How long until Tailscale is asked again, where it didn't do what it was to. */
  againMs: number;
  gatherMs?: number;
};
const WAITS: Waits = { requestMs: 15_000, beatMs: 15_000, streamMs: 30 * 60_000, againMs: 60_000 };

const COOKIE = "__Host-liner-phone";
const YEAR_S = 365 * 86_400;
/** A phone that didn't come for longer than its cookie lasts holds none any more. */
const GONE_MS = (YEAR_S + 30 * 86_400) * 1000;
/** Wrong codes a minute, from everybody together, and what one phone may ask in a minute, its presses apart. */
export const PAIR_RATE = 10;
export const PHONE_RATE = 300;
export const DO_RATE = 60;
export const STREAMS_MAX = 4;
const PAIR_BYTES = 2 * 1024;
const DO_BYTES = 64 * 1024;
/** What may wait unread for one phone before its stream is let go of. */
const BEHIND_BYTES = 1024 * 1024;
/** Connections at once with nothing of a phone's on them (room.ts), how long a stranger has for the headers of a request, and for the whole of it with its answer. */
const STRANGERS = 128;
const HEADERS_MS = 5000;
const STRANGER_MS = 30_000;
/** Bodies with a code in them that are read at once, and how long one may take. */
export const PAIRS_READ = 20;
const PAIR_MS = 5000;
/** Requests of one phone at once, its streams among them. */
const PHONE_AT_ONCE = 24;
/** Ports tried after the first, one after the other, before any free one. */
const NEXT_PORTS = 20;
const SEEN_SAVE_MS = 5 * 60_000;
const OTHERS_MAX = 200;
const LAST_WORDS_MS = 500;
/** How long taking a phone away waits for the door to shut before it answers. */
const SHUT_MS = 1500;

const hash = (s: string) => createHash("sha256").update(s).digest("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

type Kept = Phone & { hash: string };
type Other = { id: string; name: string; face: BotFace };
type File = { v: 1; phones: Kept[]; hosts: string[]; everywhere?: true; /** `on`: the person's Tailscale is to lead here. `off`: it is to no more, and that isn't sure to be done. Kept until it is. */ funnel?: "on" | "off"; port?: number; /** Ports it listened on before, which a Funnel of ours may still lead to. */ ports?: number[]; others: Other[]; computer?: string; /** The Mac's, which is the person's: what the door says is in it. */ language?: Language; /** The first number of the last run's news (feed.ts). */ from?: number };
/** `out`: the phone was taken away, which its page can't find out once nothing listens here. Resolves as the last of it has gone. */
type Stream = { phone: string; end: (out?: true) => Promise<void> };

/** An address's host as a browser writes it in Host, or undefined for what is none. */
export function hostOf(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw || raw.length > 255 || !/^[a-z0-9.-]+(?::\d{1,5})?$/i.test(raw)) return undefined;
  const u = URL.parse(`https://${raw}`);
  return u?.hostname ? u.host.toLowerCase() : undefined;
}

export class PhoneListener {
  protected o: DoorOptions;
  private now: () => number;
  private waits: Waits;
  private dir: string;
  private data: File;
  private server?: Server;
  private port?: number;
  private files = new Map<string, PageFile>();
  private code_?: { hash: string; until: number };
  /** The code that was used last, for as long as it would have been good: whoever comes with it second is told that somebody was first, which the person may have to act on. */
  private used?: { hash: string; until: number };
  /** Listening goes on until then with no phone added: one is being added. */
  private until = 0;
  private timer?: NodeJS.Timeout;
  private streams = new Set<Stream>();
  /** The last words on their way to phones that were taken away. */
  private leaving: Promise<void>[] = [];
  private room = new Room(STRANGERS);
  /** Requests of each phone that go on now, and the bodies with a code that are being read, the longest first. */
  private atOnce = new Map<string, number>();
  private pairs = new Set<IncomingMessage>();
  private again?: NodeJS.Timeout;
  private counts = new Map<string, { from: number; n: number }>();
  private look = newLook();
  private savedSeen = 0;
  private stopped = false;
  private turn: Promise<unknown> = Promise.resolve();
  /** What is asked of Tailscale, one after the other too, and apart: it can take a minute over one thing, and a phone that is added or taken away waits for none of it. */
  private tail: Promise<unknown> = Promise.resolve();
  private readonly tunnel: Tunnel;
  /** The port Tailscale was last told to lead to. */
  private leads?: number;
  private readonly feed: Feed;
  private readonly deeds: Deeds;

  constructor(o: DoorOptions) {
    this.o = o;
    this.now = o.now ?? Date.now;
    this.waits = { ...WAITS, ...o.waits };
    this.dir = join(o.store.home, "phone");
    this.data = this.read();
    // Above whatever the run before gave, also with a clock that was put back.
    const from = Math.max(this.now() * 1000, (this.data.from ?? 0) + 1e9);
    this.data.from = Number.isSafeInteger(from) ? from : 0;
    const sent = new SentByPhones({ file: join(this.dir, "sent.json"), now: this.now, hide: o.hide });
    const about = (b: Bot): About => ({
      bot: b,
      language: this.language(),
      ...(o.env.HOME ? { home: o.env.HOME } : {}),
      ...(o.hide ? { hide: o.hide } : {}),
      task: (id) => o.store.botTasks.find((x) => x.id === id),
      plan: (id) => o.store.botPlans.find((x) => x.id === id),
      wait: (id) => o.store.botWaits.find((x) => x.id === id),
      nameOf: (id) => (o.store.bots.find((x) => x.id === id) ?? this.data.others.find((x) => x.id === id))?.name,
      sent: (id) => sent.of(id),
    });
    this.feed = new Feed({ store: o.store, about, standing: o.standing ?? (() => this.standing()), others: () => this.data.others, language: () => this.language(), claim: (b, items, queue) => sent.find(b.id, items, queue), from: this.data.from, ...(this.waits.gatherMs !== undefined ? { gatherMs: this.waits.gatherMs } : {}) });
    this.deeds = new Deeds({ store: o.store, call: o.call, about, sent, language: () => this.language(), draining: () => o.draining?.(), others: () => this.data.others });
    this.tunnel = new Tunnel(o.tunnel ?? { ...defaultDeps(o.env), probe: undefined }, { path: "", ports: () => [...(this.data.port ? [this.data.port] : []), ...(this.data.ports ?? [])], here: o.computer });
  }

  private log(line: string) {
    this.o.log?.(`[phone] ${line}`);
  }
  private language(): Language | undefined {
    return this.data.language ?? this.o.store.settings.language;
  }
  /** What it says to a phone itself, in that language, as what the bots' chats say is: the page shows it as it comes. */
  private get t() {
    return sayIn(this.language(), "engine/src/phone/door.ts");
  }
  /** Where a server's own engine says nothing of what its bots do. */
  private standing(): ReturnType<FeedOptions["standing"]> {
    const { store } = this.o;
    return store.bots.filter(livesHere).map((b) => ((t) => ({ id: b.id, now: b.paused ? ("paused" as const) : t?.status === "waiting" ? ("needs" as const) : t?.status === "running" ? ("working" as const) : ("idle" as const) }))(store.threads.find((x) => x.id === b.threadId)));
  }

  /* ---------------------------------------------------------------- what is kept */

  private get file() {
    return join(this.dir, "door.json");
  }
  private read(): File {
    const none: File = { v: 1, phones: [], hosts: [], others: [] };
    try {
      if (!existsSync(this.file)) return none;
      const x = JSON.parse(readFileSync(this.file, "utf8")) as Partial<File>;
      const phones = (Array.isArray(x.phones) ? x.phones : []).filter((p) => p && typeof p.id === "string" && typeof p.name === "string" && typeof p.addedAt === "number" && typeof p.hash === "string" && /^[\w-]{43}$/.test(p.hash)).slice(0, PHONES_MAX);
      const port = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0 && (n as number) < 65_536;
      return {
        v: 1,
        phones,
        hosts: (Array.isArray(x.hosts) ? x.hosts : []).flatMap((h) => hostOf(h) ?? []),
        others: othersOf(x.others),
        ...(x.everywhere === true ? { everywhere: true } : {}),
        ...(x.funnel === "on" || x.funnel === "off" ? { funnel: x.funnel } : {}),
        ...(port(x.port) ? { port: x.port } : {}),
        ...(Array.isArray(x.ports) ? { ports: x.ports.filter(port).slice(-10) } : {}),
        ...(typeof x.computer === "string" ? { computer: x.computer.slice(0, 80) } : {}),
        ...(LANGUAGES.some((l) => l.id === x.language) ? { language: x.language } : {}),
        ...(Number.isSafeInteger(x.from) ? { from: x.from } : {}),
      };
    } catch (e) {
      this.log(`what was kept of the phones couldn't be read, so they have to be added again: ${e instanceof Error ? e.message : String(e)}`);
      return none;
    }
  }
  private save() {
    this.savedSeen = this.now();
    writePrivate(this.file, JSON.stringify(this.data), { folder: true, sync: true });
  }

  /* ---------------------------------------------------------------- open and shut */

  /** One after the other: an open and a close at once would leave a listener nobody knows of. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const p = this.turn.then(work, work);
    this.turn = p.catch(() => {});
    return p;
  }

  private inTail<T>(work: () => Promise<T>): Promise<T> {
    const p = this.tail.then(work, work);
    this.tail = p.catch(() => {});
    return p;
  }

  /** As the engine starts: open again where a phone is added, by the way it was. */
  async start(): Promise<void> {
    await this.inTurn(async () => {
      const now = this.now();
      const phones = this.data.phones.filter((p) => now - Math.max(p.addedAt, p.seenAt ?? 0) < GONE_MS);
      if (phones.length !== this.data.phones.length) {
        this.data.phones = phones;
        this.save();
      }
      // An engine that died while a phone was being added, or before Tailscale did as it was told, left its Funnel up.
      if (!phones.length) return this.data.funnel || this.data.hosts.length ? this.settle() : undefined;
      try {
        await this.listen();
        if (this.data.funnel) void this.tend().catch((e: unknown) => this.log(`Tailscale: ${e instanceof Error ? e.message : String(e)}`));
      } catch (e) {
        this.log(`it couldn't be opened: ${e instanceof Error ? e.message : String(e)}`);
      }
    });
    if (!this.server) await this.tail;
  }
  /** The engine goes: nothing answers here any more, so nothing may lead here either. */
  stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.again);
    const seen = this.data.phones.some((p) => (p.seenAt ?? 0) > this.savedSeen);
    if (seen)
      try {
        this.save();
      } catch {
        // Only when each was here last.
      }
    void this.shut();
    // The mark of it stays, so the next engine puts it up again, or takes down what couldn't be here.
    return this.data.funnel ? this.tunnel.stop().then(() => this.tunnel.clear()).then(() => {}) : Promise.resolve();
  }

  state(): PhoneDoor {
    return { open: Boolean(this.server), ...(this.server && this.port ? { port: this.port } : {}), phones: this.data.phones.map(({ id, name, addedAt, seenAt }) => ({ id, name, addedAt, ...(seenAt ? { seenAt } : {}) })), ...(this.server ? { look: this.look } : {}) };
  }

  open(p: { hosts: string[]; everywhere?: boolean }): Promise<PhoneDoor> {
    return this.inTurn(async () => {
      if (!Array.isArray(p?.hosts) || p.hosts.length > 5) throw new Error("Name the addresses it answers to.");
      const hosts = p.hosts.map((h) => {
        const host = hostOf(h);
        if (!host) throw new Error("That isn't an address a phone can open.");
        return host;
      });
      const everywhere = p.everywhere === true;
      if (Boolean(this.data.everywhere) !== everywhere) await this.shut();
      this.data.hosts = [...new Set(hosts)];
      if (everywhere) this.data.everywhere = true;
      else delete this.data.everywhere;
      await this.listen();
      this.until = Math.max(this.until, this.now() + PHONE_CODE_MS);
      this.watch();
      this.save();
      return this.state();
    });
  }

  code(): { code: string; until: number } {
    if (!this.server) throw new Error("Nothing leads to this computer yet.");
    if (this.data.phones.length >= PHONES_MAX) throw new Error(`${PHONES_MAX} phones are added already. Take one away first.`);
    const code = randomBytes(24).toString("base64url");
    const until = this.now() + PHONE_CODE_MS;
    // The one before is over with it.
    this.code_ = { hash: hash(code), until };
    this.until = until;
    this.watch();
    return { code, until };
  }

  /**
    It is out from this moment, whatever else goes on here: only the shutting waits for its turn, as Tailscale may take half a minute over
    what it was asked before. The answer waits for that a moment, and no longer.
  */
  remove(p: { id: string }): Promise<PhoneDoor> {
    return this.out((x) => x.id === p?.id);
  }
  close(): Promise<PhoneDoor> {
    this.code_ = this.used = undefined;
    this.until = 0;
    return this.out(() => true);
  }
  private async out(which: (p: Kept) => boolean): Promise<PhoneDoor> {
    try {
      this.forget(which);
    } finally {
      const shut = this.inTurn(() => this.settle()).then(() => (this.data.phones.length ? undefined : this.tail)).catch((e: unknown) => this.log(e instanceof Error ? e.message : String(e)));
      await Promise.race([shut, new Promise((ok) => setTimeout(ok, SHUT_MS))]);
    }
    return this.state();
  }
  /** Phones that may not come in any more: their cookies are worth nothing from here on, and what they hear ends now. */
  private forget(which: (p: Kept) => boolean) {
    const gone = this.data.phones.filter(which);
    this.leaving = [];
    this.data.phones = this.data.phones.filter((p) => !gone.includes(p));
    for (const s of [...this.streams]) if (gone.some((p) => p.id === s.phone)) this.leaving.push(s.end(true));
    // Out of what is in memory first, so a disk that is full keeps nobody in; it says so all the same.
    this.save();
  }

  others(p: { bots: Other[]; language?: Language; computer?: string }): null {
    const others = othersOf(p?.bots);
    const computer = typeof p?.computer === "string" ? cleanName(plainWords(p.computer), "").slice(0, 80) : undefined;
    const was = this.language() ?? "en";
    const language = LANGUAGES.find((l) => l.id === p?.language)?.id;
    if (computer) this.data.computer = computer;
    if (language) this.data.language = language;
    this.data.others = others;
    this.save();
    this.feed.list();
    // Every line the door writes itself is another one now.
    if (language && language !== was) this.feed.anew();
    return null;
  }

  /* ---------------------------------------------------------------- the person's own Tailscale */

  tailscale(p: { on: boolean }): Promise<{ url?: string; no?: PhoneNoTailscale }> {
    return this.on(p?.on === true);
  }
  private async on(on: boolean): Promise<{ url?: string; no?: PhoneNoTailscale }> {
    if (!on) return this.inTail(() => this.unfunnel()).then(() => ({}));
    await this.inTurn(async () => {
      await this.listen();
      this.until = Math.max(this.until, this.now() + PHONE_CODE_MS);
      this.watch();
    });
    return this.inTail(async () => {
      // Shut again before its turn came: nothing is to lead here now.
      if (!this.server) return { no: "failed" as const };
      const was = this.data.funnel === "on";
      // Marked before it is asked for: an engine that dies in the middle finds the mark as it starts again.
      this.data.funnel = "on";
      this.save();
      const got = await this.raise();
      // Phones came by it before: it is wanted still, and tried again. For one that never was, nothing may be left of the try.
      if (got.no) await (was ? this.later() : this.unfunnel());
      return got;
    });
  }
  private async raise(): Promise<{ url?: string; no?: PhoneNoTailscale }> {
    if (!this.port || !this.server) return { no: "failed" };
    if (this.tunnel.now.state !== "up" || this.leads !== this.port) await this.tunnel.start("tailscale", (this.leads = this.port));
    const { state, url } = this.tunnel.now;
    return state === "up" && url ? { url } : { no: noOf(this.tunnel) };
  }
  /** Down, and the mark of it gone only once it surely leads here no more. Asked again until then, also by the next engine. */
  private async unfunnel() {
    if (!this.data.funnel) return;
    this.data.funnel = "off";
    this.save();
    await this.tunnel.stop();
    if (!(await this.tunnel.clear())) return this.later();
    delete this.data.funnel;
    this.save();
  }
  /** What the person's Tailscale is to do, done: it may not have been running, or signed in, as it was asked before. */
  private tend() {
    return this.inTail(async () => {
      if (this.stopped || !this.data.funnel) return;
      if (this.data.funnel === "off") return this.unfunnel();
      if ((await this.raise()).no) this.later();
    });
  }
  private later() {
    clearTimeout(this.again);
    if (this.stopped) return;
    this.again = setTimeout(() => void this.tend().catch((e: unknown) => this.log(e instanceof Error ? e.message : String(e))), this.waits.againMs);
    this.again.unref?.();
  }

  /* ---------------------------------------------------------------- the listener */

  private async listen() {
    if (this.server || this.stopped) return;
    const files = pageFiles(this.o.page ?? enginePath("..", "..", "ui", "dist-phone"));
    if (!files) throw new Error("The phone's page isn't in the Liner Code on this computer. Update it there first.");
    this.files = files;
    const server = createServer({ connectionsCheckingInterval: Math.max(50, Math.min(1000, Math.floor(this.waits.requestMs / 3))) }, (req, res) => {
      void this.handle(req, res).catch((e: unknown) => {
        this.log(e instanceof Error ? e.message : String(e));
        if (res.headersSent) return void res.destroy();
        res.writeHead(500, { ...SAFE, connection: "close" }).end();
      });
    });
    server.headersTimeout = Math.min(HEADERS_MS, this.waits.requestMs);
    server.requestTimeout = this.waits.requestMs;
    // Longer than those that forward keep one: a line ended by both sides at once loses what was just sent down it.
    server.keepAliveTimeout = 95_000;
    // One that takes nothing in for a minute is let go of. A stream has its own beat, well under it.
    server.timeout = 60_000;
    // No most for all of them together, which strangers could fill: they have a room of their own, and only that can be full.
    server.on("connection", (s) => this.room.came(s));
    const at = this.data.everywhere ? "0.0.0.0" : "127.0.0.1";
    const first = this.o.port ?? PHONE_PORT;
    const tries = [...new Set([...(this.data.port ? [this.data.port] : []), first, ...(first ? Array.from({ length: NEXT_PORTS }, (_x, i) => first + 1 + i) : []), 0])].filter((n) => n < 65_536);
    let port: number | undefined;
    for (const n of tries) if ((port = await bound(server, n, at)) !== undefined) break;
    if (port === undefined) throw new Error("No port was free for it on this computer.");
    // Asked to stop while it opened.
    if (this.stopped) return void server.close();
    server.on("error", (e) => this.log(e.message));
    this.server = server;
    this.port = port;
    if (this.data.port !== port) {
      this.data.ports = [...new Set([...(this.data.ports ?? []), ...(this.data.port ? [this.data.port] : [])])].filter((n) => n !== port).slice(-10);
      this.data.port = port;
    }
    this.save();
    this.feed.start();
    this.watch();
  }
  private async shut() {
    const server = this.server;
    this.server = undefined;
    for (const s of [...this.streams]) void s.end();
    this.feed.stop();
    if (!server) return;
    // A moment for them to get there, and no longer: who doesn't take them in is let go of all the same.
    await Promise.race([Promise.all(this.leaving.splice(0)), new Promise((ok) => setTimeout(ok, LAST_WORDS_MS))]);
    await new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
  }
  /** With no phone added and none being added, nothing listens and nothing leads here. */
  private async settle() {
    if (this.data.phones.length || this.until > this.now()) return this.watch();
    clearTimeout(this.timer);
    this.code_ = undefined;
    await this.shut();
    this.data.hosts = [];
    delete this.data.everywhere;
    this.save();
    void this.inTail(() => this.unfunnel()).catch((e: unknown) => this.log(e instanceof Error ? e.message : String(e)));
  }
  private watch() {
    clearTimeout(this.timer);
    if (this.stopped || this.data.phones.length) return;
    this.timer = setTimeout(() => void this.inTurn(() => this.settle()).catch((e: unknown) => this.log(e instanceof Error ? e.message : String(e))), Math.max(1000, this.until - this.now() + 50));
    this.timer.unref?.();
  }

  /* ---------------------------------------------------------------- a request */

  /** Whether a request came by an address of ours, and the origins a change may come from then. */
  private came(req: IncomingMessage): string[] | undefined {
    const host = hostOf(req.headers.host);
    if (!host) return undefined;
    if (this.data.hosts.includes(host)) return [`https://${host}`];
    // A forwarder may write this computer's own address there; the browser's Origin is the public one all the same.
    const own = host === `127.0.0.1:${this.port}` || host === `localhost:${this.port}` || host === "127.0.0.1" || host === "localhost";
    return own ? this.data.hosts.map((h) => `https://${h}`) : undefined;
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const nothing = () => void res.writeHead(404, { ...SAFE, ...(req.method === "GET" ? {} : { connection: "close" }) }).end();
    const origins = this.came(req);
    if (!origins) return nothing();
    const raw = req.url ?? "";
    // Compared as it came, by exact name: nothing is decoded and nothing is put together, so no spelling of a path leads anywhere else.
    const path = raw.split("?", 1)[0];
    const { method } = req;
    const { origin } = req.headers;
    // A page of somebody else's may not even read here with this browser's cookie, and no change comes without saying from where.
    if (origin !== undefined ? !origins.includes(origin) : method !== "GET") return nothing();
    // Whose it is comes before anything is read or given: a phone's is kept, and a stranger's has the strangers' room and a short time.
    const phone = this.verify(req);
    if (phone) {
      const n = this.atOnce.get(phone.id) ?? 0;
      if (n >= PHONE_AT_ONCE) return say(res, 429, { ok: false, why: "wait", message: this.t`That was too much at once. Wait a minute.` }, req, { "retry-after": "5" });
      this.atOnce.set(phone.id, n + 1);
      const over = this.room.knows(req.socket);
      res.once("close", () => {
        over();
        const left = (this.atOnce.get(phone.id) ?? 1) - 1;
        if (left > 0) this.atOnce.set(phone.id, left);
        else this.atOnce.delete(phone.id);
      });
    } else {
      const late = setTimeout(() => res.destroy(), STRANGER_MS);
      res.once("close", () => clearTimeout(late));
    }
    const site = req.headers["sec-fetch-site"];
    if (method === "GET") {
      if (path === "/" || path === PHONE_PATH) return void res.writeHead(302, { ...SAFE, location: `${PHONE_PATH}/` }).end();
      const file = this.files.get(path);
      if (file) return this.give(req, res, file);
      const answer = answerLook(this.look, path);
      if (answer) return void res.writeHead(200, { ...SAFE, "content-type": "text/plain" }).end(answer);
    }
    const what = path.startsWith(`${PHONE_PATH}/`) ? path.slice(PHONE_PATH.length + 1) : "";
    if (method === "POST" ? what !== "pair" && what !== "do" : method !== "GET" || (what !== "state" && what !== "chat" && what !== "events")) return nothing();
    if (site !== undefined && site !== "same-origin" && !(site === "none" && method === "GET")) return nothing();
    if (what === "pair") return this.pair(req, res, phone);
    if (!phone) return say(res, 401, { ok: false, why: "out", message: this.t`This phone isn't added here.` }, req);
    if (this.over(phone.id, PHONE_RATE) || (what === "do" && this.over(`${phone.id} do`, DO_RATE))) return say(res, 429, { ok: false, why: "wait", message: this.t`That was too much at once. Wait a minute.` }, req, { "retry-after": "20" });
    this.seen(phone);
    const q = new URLSearchParams(raw.slice(path.length + 1));
    if (what === "state") {
      this.feed.flush();
      const language = this.language();
      const state: PhoneState = { v: 1, seq: this.feed.seq, computer: this.data.computer ?? this.o.computer, ...(language ? { language } : {}), bots: this.feed.bots() };
      // Its year begins anew each time the page is opened.
      return say(res, 200, state, req, { "set-cookie": cookie(this.token(req)!) });
    }
    if (what === "chat") {
      const chat = this.feed.chat(q.get("bot") ?? "", q.get("before") ?? undefined);
      return chat ? say(res, 200, chat, req) : say(res, 404, { ok: false, why: "over", message: this.t`That bot isn't here.` }, req);
    }
    if (what === "events") return this.stream(res, phone, q.get("since"));
    const body = await jsonOf(req, res, DO_BYTES);
    if (body === undefined) return;
    // Taken away while its words came in.
    if (!this.data.phones.includes(phone)) return say(res, 401, { ok: false, why: "out", message: this.t`This phone isn't added here.` }, req);
    const came = await this.deeds.do(body);
    return say(res, came.status, came.done, req);
  }

  private give(req: IncomingMessage, res: ServerResponse, f: PageFile) {
    const zipped = f.gzip && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
    const bytes = zipped ? f.gzip! : f.bytes;
    res.writeHead(200, { ...SAFE, "content-type": f.type, "content-length": String(bytes.length), "cache-control": f.keeps ? "public, max-age=31536000, immutable" : "no-cache", vary: "accept-encoding", ...(zipped ? { "content-encoding": "gzip" } : {}) }).end(bytes);
  }

  /** A code for a cookie. The right one is looked for before the wrong ones are counted: with 192 bits there is nothing to guess, and a flood must not keep the person out. */
  private async pair(req: IncomingMessage, res: ServerResponse, was: Kept | undefined) {
    const no = (used = false) => say(res, 403, used ? { ok: false, why: "used", message: this.t`This picture was used already. If that wasn't you, take that phone away on your Mac.` } : { ok: false, why: "code", message: this.t`The ten minutes of this picture are over. Make a new one on your Mac.` }, req);
    const good = (c: { hash: string; until: number } | undefined) => (c && c.until > this.now() && this.server ? c : undefined);
    const held = () => good(this.code_);
    // No code to be right about, so nothing of it is read.
    if (!held() && !good(this.used)) return no();
    // Only so many are read at once, and the one that has taken longest makes way: a phone's comes all in one piece.
    for (const old of this.pairs) if (this.pairs.size >= PAIRS_READ) (this.pairs.delete(old), old.destroy());
    this.pairs.add(req);
    const late = setTimeout(() => req.destroy(), Math.min(PAIR_MS, this.waits.requestMs));
    const body = await jsonOf(req, res, PAIR_BYTES).finally(() => (clearTimeout(late), this.pairs.delete(req)));
    if (body === undefined) return;
    const { code, name } = body as { code?: unknown; name?: unknown };
    const now = this.now();
    const right = typeof code === "string" && code.length <= 200 && same(hash(code), held()?.hash ?? hash(""));
    if (!held() || !right) {
      if (this.over("pair", PAIR_RATE)) return say(res, 429, { ok: false, why: "wait", message: this.t`That was too many tries. Wait a minute.` }, req, { "retry-after": "60" });
      return no(typeof code === "string" && code.length <= 200 && same(hash(code), good(this.used)?.hash ?? ""));
    }
    // Used from here on, whatever comes of it: a second one with it at the same moment finds none. Nobody is waited for any more.
    this.used = this.code_;
    this.code_ = undefined;
    this.until = 0;
    // The same phone added once more takes its own place.
    if (was) {
      this.data.phones = this.data.phones.filter((p) => p !== was);
      for (const s of [...this.streams]) if (s.phone === was.id) void s.end();
    }
    if (this.data.phones.length >= PHONES_MAX) return say(res, 403, { ok: false, why: "code", message: this.t`Too many phones are added. Take one away on your Mac first.` }, req);
    const token = randomBytes(32).toString("base64url");
    const phone: Kept = { id: `ph_${randomBytes(6).toString("hex")}`, name: this.nameOf(name), addedAt: now, seenAt: now, hash: hash(token) };
    this.data.phones.push(phone);
    try {
      this.save();
    } catch (e) {
      // Not kept, it would be a stranger again after the next start: it isn't added at all.
      this.data.phones = this.data.phones.filter((p) => p !== phone);
      throw e;
    }
    this.watch();
    this.log(`${phone.name} was added`);
    return say(res, 200, { ok: true }, req, { "set-cookie": cookie(token) });
  }
  private nameOf(x: unknown) {
    const base = cleanName(typeof x === "string" ? plainWords(x.slice(0, 200)) : "", "Phone").slice(0, 40);
    const taken = new Set(this.data.phones.map((p) => p.name));
    for (let i = 1; ; i++) if (!taken.has(i === 1 ? base : `${base} ${i}`)) return i === 1 ? base : `${base} ${i}`;
  }

  /** The cookie of ours a request carries, in shape alone. */
  private token(req: IncomingMessage): string | undefined {
    for (const part of String(req.headers.cookie ?? "").split(";")) {
      const at = part.indexOf("=");
      if (at > 0 && part.slice(0, at).trim() === COOKIE) return /^[\w-]{43}$/.exec(part.slice(at + 1).trim())?.[0];
    }
    return undefined;
  }
  /** The phone a request comes from. Every one is compared, so how long it takes says nothing. */
  private verify(req: IncomingMessage): Kept | undefined {
    const token = this.token(req);
    if (!token) return undefined;
    const h = hash(token);
    let hit: Kept | undefined;
    for (const p of this.data.phones) if (same(p.hash, h)) hit = p;
    return hit && this.now() - Math.max(hit.addedAt, hit.seenAt ?? 0) < GONE_MS ? hit : undefined;
  }
  private seen(p: Kept) {
    p.seenAt = this.now();
    if (p.seenAt - this.savedSeen < SEEN_SAVE_MS) return;
    try {
      this.save();
    } catch {
      // Only when it was here last.
    }
  }
  /** A count for the minute now. One that is refused isn't counted. */
  private over(key: string, rate: number) {
    const now = this.now();
    let w = this.counts.get(key);
    if (!w || now - w.from >= 60_000 || now < w.from) this.counts.set(key, (w = { from: now, n: 0 }));
    if (w.n >= rate) return true;
    w.n++;
    return false;
  }

  private stream(res: ServerResponse, phone: Kept, since: string | null) {
    const mine = [...this.streams].filter((s) => s.phone === phone.id);
    // A phone that was away left its old ones open here: the newest are the ones it hears.
    for (const s of mine.slice(0, Math.max(0, mine.length - STREAMS_MAX + 1))) void s.end();
    res.writeHead(200, { ...SAFE, "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" });
    // Some browsers hold the first small pieces of an answer back until there is more of it.
    res.write(`${" ".repeat(1000)}\n`);
    let stuck = false;
    const put = (line: string) => {
      if (res.destroyed) return;
      if (res.writableLength > BEHIND_BYTES) return void res.destroy();
      res.write(line);
    };
    const beat = setInterval(() => {
      // Nothing was taken in since the last beat: nobody is there.
      if (res.writableLength > 0 && stuck) return void res.destroy();
      stuck = res.writableLength > 0;
      put("\n");
    }, this.waits.beatMs);
    const s: Stream = {
      phone: phone.id,
      end: (out) => {
        stop();
        if (out) put(`${JSON.stringify({ seq: this.feed.seq, type: "out" } satisfies PhoneEvent)}\n`);
        return new Promise((done) => (res.once("close", () => done()), res.end(() => done())));
      },
    };
    const last = setTimeout(() => void s.end(), this.waits.streamMs);
    for (const line of this.feed.missed(since !== null && /^\d{1,16}$/.test(since) ? Number(since) : -1)) put(line);
    const off = this.feed.listen(put);
    const stop = () => {
      clearInterval(beat);
      clearTimeout(last);
      off();
      this.streams.delete(s);
    };
    this.streams.add(s);
    res.on("close", stop);
  }
}

/* ---------------------------------------------------------------- small things */

/** On every answer: nothing from anywhere else runs or is shown, nothing frames it, and nobody keeps it. */
const SAFE: Record<string, string> = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "strict-transport-security": "max-age=31536000",
  "x-robots-tag": "noindex",
  "cache-control": "no-store",
};
const cookie = (token: string) => `${COOKIE}=${token}; Path=/; Max-Age=${YEAR_S}; HttpOnly; Secure; SameSite=Strict`;

function say(res: ServerResponse, status: number, body: unknown, req: IncomingMessage, headers: Record<string, string> = {}) {
  // What it still sends of a body nobody reads isn't waited for.
  res.writeHead(status, { ...SAFE, "content-type": "application/json; charset=utf-8", ...(req.complete ? {} : { connection: "close" }), ...headers }).end(JSON.stringify(body));
}

/** A request's body as an object, or undefined once it was answered why not. One that is too long is let go of as soon as it is. */
async function jsonOf(req: IncomingMessage, res: ServerResponse, max: number): Promise<object | undefined> {
  const no = (status: number, message: string) => void say(res, status, { ok: false, why: "other", message }, req);
  if (!/^application\/json\s*(?:;|$)/i.test(String(req.headers["content-type"] ?? ""))) return no(415, "Send JSON."), undefined;
  if (Number(req.headers["content-length"] ?? 0) > max) return no(413, "That is too long."), undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    // Not let go of as this ends early, or the answer would never get there.
    for await (const c of req.iterator({ destroyOnReturn: false })) {
      size += (c as Buffer).length;
      if (size > max) return no(413, "That is too long."), undefined;
      chunks.push(c as Buffer);
    }
    const x = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (x && typeof x === "object" && !Array.isArray(x)) return x;
  } catch {
    if (res.headersSent || res.destroyed) return undefined;
  }
  return no(400, "That isn't JSON."), undefined;
}

/** The port a server came to listen on, or undefined where this one is taken. */
function bound(server: Server, port: number, host: string): Promise<number | undefined> {
  return new Promise((done, fail) => {
    const off = () => (server.off("error", no), server.off("listening", yes));
    const no = (e: NodeJS.ErrnoException) => (off(), e.code === "EADDRINUSE" || e.code === "EACCES" ? done(undefined) : fail(e));
    const yes = () => (off(), done(((a) => (a && typeof a === "object" ? a.port : undefined))(server.address())));
    server.once("error", no);
    server.once("listening", yes);
    server.listen(port, host);
  });
}

const othersOf = (x: unknown): Other[] =>
  (Array.isArray(x) ? x : []).slice(0, OTHERS_MAX).flatMap((b: Partial<Other> | null) => (b && typeof b.id === "string" && /^[\w-]{1,80}$/.test(b.id) && typeof b.name === "string" && b.face && BOT_SHAPES.includes(b.face.shape) && BOT_TINTS.includes(b.face.tint) ? [{ id: b.id, name: cleanName(plainWords(b.name), "Bot").slice(0, 60), face: { shape: b.face.shape, tint: b.face.tint } }] : []));

/** Why Tailscale didn't come up, in the one word the Mac has a sentence for. */
function noOf(t: Tunnel): PhoneNoTailscale {
  const bad = t.checks.find((c) => c.state === "bad");
  // Only root may change what it serves until the person says otherwise.
  return ({ tool: "missing", signedIn: "out", funnelOn: "tailnet", free: "taken" } as const)[bad?.id ?? ""] ?? (/denied|operator|sudo/i.test(`${bad?.why ?? ""} ${t.now.note ?? ""}`) ? "operator" : "failed");
}
