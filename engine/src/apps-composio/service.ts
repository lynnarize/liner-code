/*
  Apps for bots, through the person's own Composio account (contracts/src/apps.ts): what the window's presses do, what a bot's three
  tools answer, and the cards in its chat. The account is account.ts, the line to Composio client.ts, and what may run by itself
  levels.ts. A bot and its model are told what came back and nothing of the account.

  What this holds to:
  - A tool runs in one place (run). It gets there from a bot only when the gate says it reads, or that it changes and the person said
    it may; everything else gets there from the person's press on a card, with the input that was stored as the card was made.
  - A press runs that input once. It is saved as `running` before the call goes, so a second press, a restart and a crash all find it
    so, and one that was running as the engine stopped, or whose end nobody told, says that it isn't known. Only the person's Try again
    runs it once more. A no that came before anything ran puts the card back.
  - What the gate and the person's settings say is looked at again in the moment of the press.
  - With no app connected, or none this bot may use, nothing is asked of Composio: not as the engine starts, not by a timer, not by a bot.
  - The cards' inputs, and what a bot is still to hear of them, are kept in a file of the bot's own that only the person's account reads,
    beside its memory, in a place no agent reads (providers/acp.ts). They go with the bot when it is deleted.
  - A bot that moves takes its apps along only where the account is opened by a key: to a server that has no account of its own, which is
    given that key, or that has the very same one. Its cards that wait go too, and only from the Mac to a server. With a sign-in, or another
    account there, the names of its apps go and nothing else.
*/
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AppAskItem, AppChanges, AppLevel, AppOfferItem, AppsRpc, AppsStatus, Bot, ConnectedApp, Item, MoveAlong, MoveCarry, Thread } from "../../../contracts/src/index.ts";
import { APP_CHANGES, APP_SLUG, APP_TOOL } from "../../../contracts/src/index.ts";
import type { McpResult } from "../agent-tools.ts";
import { botDir } from "../bot-memory.ts";
import { gotNowhere } from "../again.ts";
import { INFO_ONLY } from "../bot-words.ts";
import type { Bots, BotsRuntime } from "../bots.ts";
import { uid, type Store } from "../store.ts";
import { plainError, writePrivate } from "../telegram/private-file.ts";
import { asRecord, asText } from "../telegram/tg-api.ts";
import { Account, type AppsVault, composios, composioUrl, type Page, SIGN_AGAIN } from "./account.ts";
import { AppsError, Client, fieldOf, given, type Opens, TOOLS } from "./client.ts";
import { byItself, headOf, levelOf, stricter, titleOf, verbOf } from "./levels.ts";
import { publicPost } from "./public.ts";
import { aboutOf, backWords, didWords, fieldsFor, nameOf, needOf, oneLine, resultOf, shortSchema, signedOut, slugOf, toolOf, unfit, unsure, wholeSchema } from "./words.ts";

type P<M extends keyof AppsRpc> = AppsRpc[M][0];
type Ask = Extract<Item, AppAskItem>;
type Offer = Extract<Item, AppOfferItem>;
/** A card as the engine keeps it: what it would run, and what its bot is still to hear of how it went. */
type Rec = {
  id: string;
  app: { slug: string; name: string };
  /** A tool's card, with exactly what it is given; none on a card that offers an app. */
  tool?: string;
  input?: Record<string, unknown>;
  level?: "changes" | "sends";
  state: AppAskItem["state"] | AppOfferItem["state"];
  at: number;
  /** What the bot hears, until it did. `wakes`: it is worth a turn of its own; else it goes with the next one. */
  tell?: string;
  wakes?: true;
  /** The turn of its chat it is told in, until that turn has heard it: one the engine went in before it could is told again (give). */
  given?: number;
};
/** One tool as Composio last described it. */
type Known = { app: string; about: string; at: number; schema?: Record<string, unknown>; tags?: unknown };
/** One tool a search named; what is known of it isn't there where the search only named it. */
type Found = { tool: string; app: string; known?: Known };
type Pending = { slug: string; name: string; since: number; botId?: string; url: string; stop: AbortController };

/** The most calls to apps one bot makes in an hour, by itself. */
export const CALLS_AN_HOUR = 60;
/** The most cards a bot's chat holds open at once, and the most a card may send. */
const OPEN_MOST = 5;
const INPUT_MAX = 100_000;
/** How many tools a search answers with, and how many cards are kept for a bot. */
const FOUND_MOST = 6;
const RECS_MOST = 100;
/** How a connection is waited for: how often it is asked, at first and at most, and for how long. */
export const WAIT = { first: 3000, most: 10_000, for: 5 * 60_000 };
/** How long what Composio said of a tool is gone by before it is asked again: an app changes what it takes now and then. */
const KNOWN_MS = 3_600_000;
const FILE = "apps.json";

const text = (t: string): McpResult => ({ content: [{ type: "text", text: t }] });
const fail = (t: string): McpResult => ({ content: [{ type: "text", text: t }], isError: true });
const names = (l: string[]) => (l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
const OPEN = new Set<Rec["state"]>(["asking", "running", "unknown", "connecting"]);
const NO_ACCOUNT = "No Composio account is connected. Sign in first.";

export class Apps {
  private bots: Bots;
  private store: Store;
  private runtime: BotsRuntime;
  private env: NodeJS.ProcessEnv;
  readonly account: Account;
  readonly client: Client;
  private pending?: Pending;
  private trouble?: string;
  private recs = new Map<string, Rec[]>();
  private known = new Map<string, Known>();
  /** The one that ties a bot's search to what it runs after it, as Composio asks for it. */
  private sessions = new Map<string, string>();
  private made = new Map<string, number[]>();
  /** Calls of turns going now, by chat: a turn that ends lets go of them. */
  private turns = new Map<string, Set<AbortController>>();
  /** Presses being looked at, and calls of cards on their way. */
  private pressing = new Set<string>();
  private going = new Set<Promise<void>>();
  private said = "";
  private had?: boolean;
  /** Whether the account was on as it was last heard of. */
  private wasOn = false;
  /** For tests. */
  wait = WAIT;
  now = () => Date.now();

  constructor(bots: Bots, store: Store, runtime: BotsRuntime, env: NodeJS.ProcessEnv) {
    this.bots = bots;
    this.store = store;
    this.runtime = runtime;
    this.env = env;
    this.client = new Client(env);
    this.account = new Account({ home: store.home, env, vault: () => (this.runtime.vault?.keepApps ? (this.runtime.vault as AppsVault) : undefined), server: () => Boolean(this.bots.server), changed: () => this.accountChanged(), replaced: () => this.anotherAccount(), sameAs: (as) => this.sameAs(as), language: () => store.settings.language });
    store.on((e) => {
      // A turn that ended or was stopped waits for nothing any more, also where its tool didn't let go of the call itself.
      if (e.type === "vault") this.unheld();
      if (e.type === "thread" && this.turns.has(e.thread.id) && ((e.thread.status !== "running" && e.thread.status !== "waiting") || !this.runtime.isRunning(e.thread.id))) for (const c of this.turns.get(e.thread.id)!) c.abort();
    });
  }

  /* Starting and stopping. */

  /** As the engine starts (bots.ts start): cards are put as they really are. Nothing is asked of Composio. */
  start() {
    this.had = this.offered;
    this.wasOn = this.account.on;
    for (const b of this.store.bots.filter((x) => !x.retired && !x.lives)) this.takeUp(b);
    this.unheld();
    // The window hears of it with everything else as it opens (Snapshot.apps).
    this.said = JSON.stringify(this.status());
  }
  /** One bot's cards after the engine stopped in whatever moment: one that was on its way isn't known to have run, and one whose input is gone can't. */
  private takeUp(b: Bot) {
    const list = this.recsOf(b.id);
    const items = this.store.threads.some((t) => t.id === b.threadId) ? this.store.timeline(b.threadId) : [];
    for (const it of items) {
      if ((it.kind !== "appask" && it.kind !== "appoffer") || !OPEN.has(it.state)) continue;
      const r = list.find((x) => x.id === it.id);
      if (it.kind === "appoffer") {
        if (!r) this.item(b, { ...it, state: "declined" });
        else if (it.state === "connecting") this.put(b, { ...r, state: "asking" });
      } else if (!r) this.item(b, { ...it, state: "closed", note: "What it would send isn't kept here any more, so it can't run." });
      else if (r.state === "running") this.put(b, { ...r, state: "unknown", tell: unknownWords(r) }, { note: LEFT });
      else if (r.state !== it.state) this.put(b, r);
    }
    // One that was kept, and the engine stopped before it was shown: nobody ever saw it.
    for (const r of this.recsOf(b.id)) if (OPEN.has(r.state) && !items.some((x) => x.id === r.id)) this.quietly(b, { ...r, state: r.tool ? "closed" : "declined", tell: undefined, wakes: undefined });
    this.asks(b.id);
  }
  /**
    As the engine starts, before any chat is given a turn (bots.ts start): what a turn was told as the engine went is told again where
    that turn never began or got nowhere. One that said or did something has it.
  */
  cutAtOnce() {
    for (const b of this.store.bots.filter((x) => !x.retired && !x.lives))
      for (const r of this.recsOf(b.id)) {
        if (r.given === undefined) continue;
        const { given, ...back } = r;
        const began = this.store.threads.some((t) => t.id === b.threadId) && this.store.timeline(b.threadId).some((x) => x.kind === "turn" && x.turn === given);
        if (!began || this.bots.wentNowhere(b.threadId, given)) this.quietly(b, back);
        // The engine went each time it was told: no turn begins for it any more, and the next one that does tells it.
        else if (gotNowhere(this.store.timeline(b.threadId), given)) this.quietly(b, { ...back, wakes: undefined });
        else this.heard(b, r);
      }
  }
  /** As the engine goes down: nothing more is waited for or begun. Ends once what is on its way has. */
  async stop() {
    const renewed = this.account.stop();
    this.unwait();
    for (const l of this.turns.values()) for (const c of l) c.abort();
    await Promise.allSettled([renewed, ...this.going]);
    // A card on its way may have had the sign-in renewed for it meanwhile.
    await this.account.stop();
  }
  /** The bot is being deleted (bots.ts drop): nothing of it runs or is offered any more. Its cards go with its folder. */
  botGone(botId: string) {
    this.recs.set(botId, []);
    this.made.delete(botId);
    if (this.pending?.botId === botId) delete this.pending.botId;
    if (this.store.apps.some((a) => a.bots.includes(botId))) this.setApps(this.store.apps.map((a) => ({ ...a, bots: a.bots.filter((x) => x !== botId) })));
    this.left();
  }

  /* What the app is told. */

  /** Whether bots here have apps at all: there is an account, or was one whose apps are still kept. Their tools are offered only then. */
  get offered(): boolean {
    return this.account.there || this.store.apps.length > 0;
  }
  status(): AppsStatus {
    const a = this.account;
    const locked = !a.there && this.store.apps.length > 0 && !this.bots.server ? this.runtime.vault?.noApps?.() : undefined;
    const trouble = locked ?? this.trouble ?? a.trouble;
    return {
      account: a.waits ? "waiting" : a.on ? "on" : this.offered ? "out" : "none",
      ...(a.how ? { how: a.how } : {}),
      ...(a.who ? { who: a.who } : {}),
      apps: this.store.apps.map(({ at: _, ...a }) => a),
      ...(this.pending ? { pending: { slug: this.pending.slug, name: this.pending.name, since: this.pending.since, ...(this.pending.botId ? { botId: this.pending.botId } : {}) } } : {}),
      ...(trouble ? { trouble } : {}),
      browser: a.browser,
    };
  }
  private tell() {
    const status = this.status();
    const said = JSON.stringify(status);
    if (said === this.said) return;
    this.said = said;
    this.store.emit({ type: "apps", status });
  }
  private accountChanged() {
    if (!this.account.on) {
      this.client.forget();
      this.unwait();
    } else if (!this.wasOn) this.unsaid();
    this.wasOn = this.account.on;
    this.retold();
    this.tell();
  }
  /** Bots are told that they can use apps, or no more: each opens its next turn afresh with it, as after a change to its job. */
  private retold() {
    if (this.had === undefined || this.had === this.offered) return;
    this.had = this.offered;
    for (const b of this.store.bots.filter((x) => !x.retired && !x.lives)) this.store.putBot({ ...b, version: b.version + 1, updatedAt: Date.now() });
  }
  private setApps(apps: ConnectedApp[]) {
    this.store.setApps(apps);
    this.retold();
    this.tell();
  }
  private app(slug: string) {
    return this.store.apps.find((a) => a.slug === slug);
  }
  private change(slug: string, patch: Partial<ConnectedApp>) {
    this.setApps(this.store.apps.map((a) => {
      if (a.slug !== slug) return a;
      const next = { ...a, ...patch };
      if (next.trouble === undefined) delete next.trouble;
      return next;
    }));
  }
  private mustBeOn() {
    if (!this.account.on) throw new Error(this.offered ? SIGN_AGAIN : NO_ACCOUNT);
  }

  /* The account (api.ts apps.*). */

  async signIn(): Promise<{ url: string }> {
    this.trouble = undefined;
    const url = await this.account.signIn();
    this.tell();
    return { url };
  }
  /** The browser came back from the sign-in (server.ts). */
  async back(q: URLSearchParams): Promise<Page | undefined> {
    const page = await this.account.back(q);
    if (page) {
      this.client.forget();
      this.tell();
    }
    return page;
  }
  async key(p: P<"apps.key">): Promise<AppsStatus> {
    this.trouble = undefined;
    // Asked with the key alone, before it takes the place of anything: one Composio doesn't take changes nothing.
    await this.account.key(p?.key, async (key, another) => {
      const as: Opens = { header: async () => ({ "x-consumer-api-key": key }), refused: async () => false, ended: () => {} };
      try {
        await this.client.open(as);
        return another && (await this.sameAs(as));
      } catch (e) {
        throw new Error(e instanceof AppsError && (e.end === "signin" || e.end === "refused") ? "Composio didn't take that key. Copy it again from your Composio page." : plainError(e, "Composio can't be reached now. Try again in a minute."));
      } finally {
        this.client.forget();
      }
    });
    this.tell();
    return this.status();
  }
  cancel(): AppsStatus {
    this.account.cancel();
    this.unwait();
    this.tell();
    return this.status();
  }
  signOut(): AppsStatus {
    this.unwait();
    this.account.forget();
    this.trouble = undefined;
    this.letGoOfAll("You signed out of Composio.");
    return this.status();
  }
  /** Why the account before this one isn't here any more, for a card of its that was on its way as it went. */
  private whyGone = "";
  /** What was of the account that isn't here any more goes: its apps with who may use them, and the cards that would have run there. */
  private letGoOfAll(why: string) {
    this.unwait();
    this.whyGone = why;
    this.client.forget();
    this.known.clear();
    this.sessions.clear();
    const had = this.store.apps;
    this.setApps([]);
    for (const a of had) this.closeAll(a.slug, undefined, why);
  }
  /**
    Whether what a new key opens is the account that is here already, as when the person made a new key for it: one of the sign-ins it
    has at the apps is one Composio named here before (ConnectedApp.at). Only looks. Where none was ever named it isn't known (undefined).
  */
  private async sameAs(as: Opens): Promise<boolean | undefined> {
    const known = this.store.apps.filter((a) => a.at?.length).slice(0, 5);
    if (!known.length) return undefined;
    const got = await this.find(`use the app ${known.map((a) => a.name).join(" or ")}`, undefined, 30_000, as).catch((e: unknown) => {
      if (e instanceof AppsError && e.end === "refused") return undefined;
      throw e;
    });
    return known.some((a) => got?.ids.get(a.slug)?.some((id) => a.at!.includes(id)));
  }
  /** Another account is here now, or one that can't be told from another: a card of before would go out from somebody else's mailbox. */
  private anotherAccount() {
    if (this.store.apps.length) this.trouble = "This may be another Composio account, so the apps you had here were taken out. Connect them again.";
    this.letGoOfAll("You switched to another Composio account.");
    // On disk at once, as the new key is: an engine that stops now would come back with the first account's apps and the second one's key.
    try {
      this.store.flush();
    } catch {
      // Said in the log and tried again (store.ts).
    }
  }

  /* The apps (api.ts apps.*). */

  /** Whether Composio has an app by these words: what it names for them, those that say them first. */
  async look(p: P<"apps.look">): Promise<{ slug: string; name: string }[]> {
    const typed = needOf(p?.text).slice(0, 60);
    if (typed.length < 2) return [];
    this.mustBeOn();
    const answer = await this.find(`use the app ${typed}`, undefined, 30_000).catch((e: unknown) => {
      throw new Error(plainError(e, "Composio can't be reached now. Try again in a minute."));
    });
    const slugs = [...new Set([...answer.apps.keys(), ...answer.tools.flatMap((t) => (t.known ? [t.known.app] : []))])].filter((s) => APP_SLUG.test(s) && !s.startsWith("composio"));
    const said = typed.toLowerCase().replace(/[^a-z0-9]/g, "");
    const has = (s: string) => `${s}${nameOf(s)}`.toLowerCase().replace(/[^a-z0-9]/g, "").includes(said);
    return [...slugs.filter(has), ...slugs.filter((s) => !has(s))].slice(0, 10).map((slug) => ({ slug, name: nameOf(slug) }));
  }

  async connect(p: P<"apps.connect">): Promise<{ url?: string; status: AppsStatus }> {
    const slug = asText(p?.slug, 60);
    if (!APP_SLUG.test(slug) || slug.startsWith("composio")) throw new Error("There's no such app.");
    const bot = p.botId === undefined ? undefined : this.bots.live(String(p.botId));
    this.mustBeOn();
    const name = nameOf(slug, p.name);
    const had = this.app(slug);
    this.trouble = undefined;
    if (had && !had.trouble) {
      if (bot) this.letIn(slug, [...had.bots, bot.id]);
      this.tell();
      return { status: this.status() };
    }
    const now = this.pending;
    if (now?.slug === slug) {
      if (bot) now.botId = bot.id;
      this.offersOf(slug, "connecting", bot?.id);
      this.tell();
      return { url: now.url, status: this.status() };
    }
    this.unwait();
    const got = await this.asked(slug, name, Boolean(had?.trouble)).catch((e: unknown) => {
      throw new Error(plainError(e, "Composio can't be reached now. Try again in a minute."));
    });
    if (got === true) {
      this.connected(slug, name, bot?.id);
      return { status: this.status() };
    }
    if (typeof got !== "string") throw new Error(`Composio gave no page to connect ${name} with. Try again in a minute.`);
    const mine: Pending = { slug, name, since: this.now(), ...(bot ? { botId: bot.id } : {}), url: got, stop: new AbortController() };
    // Two presses at once: the last one is the one that is waited for.
    this.unwait();
    this.pending = mine;
    this.offersOf(slug, "connecting", bot?.id);
    this.tell();
    void this.waitFor(mine);
    return { url: got, status: this.status() };
  }

  /**
    Asks Composio for a connection: true when there is one, else the address where the person makes it. `again`: a new one also where it
    says there is one, as the one there is no longer opens the app. Each time it says there is none it makes a new page, so while the
    person is on theirs it isn't asked: `waits` has Composio's own tool for waiting, which only looks.
  */
  private async asked(slug: string, name: string, again: boolean, o: { waits?: AbortSignal } = {}): Promise<true | string | undefined> {
    const answer = await this.client.call(this.account.as, o.waits ? TOOLS.wait : TOOLS.connect, (schema) => {
      const items = fieldOf(schema, TOOLKITS, "items");
      const act = (f: Record<string, unknown> | undefined) => (f ? actionOf(f, Boolean(o.waits)) : undefined);
      const one = asRecord(items)?.type === "object" ? given(items, [[["name", "toolkit", "slug", "toolkit_slug"], slug], [["action"], act(fieldOf(items, ["action"]))]]) : slug;
      return given(schema, [[TOOLKITS, [one]], [["action"], act(fieldOf(schema, ["action"]))], [["reinitiate_all", "reinitiate"], again || undefined]]);
    }, { looks: true, signal: o.waits, ms: 30_000 });
    if (o.waits && answer.successful === false) this.noWait = true;
    const data = asRecord(answer.data);
    const results = data?.results ?? data?.toolkits ?? data?.connections;
    const mine = (x: Record<string, unknown> | undefined) => [x?.toolkit, x?.toolkit_slug, x?.slug, x?.name].some((v) => typeof v === "string" && v.toLowerCase() === slug);
    const all = Array.isArray(results) ? results.map(asRecord) : Object.entries(asRecord(results) ?? {}).map(([k, v]) => ({ toolkit: k, ...asRecord(Array.isArray(v) ? v[0] : v) }));
    const r = asRecord(all.find((x) => mine(x)) ?? (all.length === 1 ? all[0] : undefined));
    const state = asText(r?.status, 40).toLowerCase();
    const there = Boolean(r) && (r!.has_active_connection === true || state === "active" || state === "connected");
    if (there && !again) return true;
    if (o.waits) return undefined;
    const url = this.pageIn(r) ?? this.pageIn(data);
    if (url) return url;
    // Asked for a new one, and it has none to offer: the one there is stands.
    if (there) return true;
    const why = asText(r?.error_message, 300) || asText(r?.error, 300) || (typeof answer.error === "string" ? answer.error : "");
    if (state === "failed" || answer.successful === false) throw new Error(`Composio couldn't connect ${name}${why ? `: ${oneLine(why, 200)}` : "."}`);
    return undefined;
  }
  /** Composio has the tool that waits, and it didn't answer to being asked this way. */
  private noWait = false;
  /** Whether an app that is waited for is there now, by something that only looks; undefined where Composio didn't say. Its tool for waiting has no docs, so its search, which says it for each app, is asked now and then too. */
  private async isThere(p: Pending, n: number): Promise<boolean | undefined> {
    const waits = p.stop.signal;
    if (n % 4 !== 3 && !this.noWait && (await this.client.open(this.account.as, waits)).tools.has(TOOLS.wait)) return (await this.asked(p.slug, p.name, false, { waits })) === true;
    return (await this.find(`use the app ${p.name}`, waits, 30_000)).apps.get(p.slug);
  }
  /**
    The address a connection is made at: https, in the answer's own field for it, or anywhere in it when it is Composio's own (a logo's
    is too, so that field goes first). An address of anybody else's outside that field is only words.
  */
  private pageIn(r: Record<string, unknown> | undefined): string | undefined {
    if (!r) return undefined;
    const base = composioUrl(this.env) ?? "";
    const own = (k: string) => /^redirect_?url$/i.test(k);
    for (const [k, v] of Object.entries(r).sort(([a], [b]) => Number(own(b)) - Number(own(a)))) {
      if (typeof v !== "string" || v.length > 4000) continue;
      const u = URL.parse(v);
      if (!u || u.username || u.password) continue;
      if (composios(v, base) || (own(k) && u.protocol === "https:")) return u.href;
    }
    return undefined;
  }

  /** Asks again until it is there, for five minutes, or until the person stops it. It goes on with no window open. */
  private async waitFor(p: Pending) {
    const end = this.now() + this.wait.for;
    let every = this.wait.first;
    let told = false;
    for (let n = 0; this.pending === p && this.now() < end; n++) {
      await new Promise<void>((ok) => {
        const t = setTimeout(done, every);
        t.unref?.();
        p.stop.signal.addEventListener("abort", done, { once: true });
        function done() {
          clearTimeout(t);
          p.stop.signal.removeEventListener("abort", done);
          ok();
        }
      });
      if (this.pending !== p) return;
      if (n >= 10) every = Math.min(this.wait.most, every * 1.2);
      try {
        const there = await this.isThere(p, n);
        told ||= there !== undefined;
        if (!there || this.pending !== p) continue;
        this.pending = undefined;
        return this.connected(p.slug, p.name, p.botId);
      } catch (e) {
        // Out of its reach for a moment, or not ready yet: asked again. Signed out, there is nobody to ask.
        if (this.pending === p && e instanceof AppsError && e.end === "signin") break;
      }
    }
    // Nothing that only looks ever named this app: asked once in the way that may make a page, now that nobody waits on the one there is.
    const late = this.pending === p && !told && this.account.on && (await this.asked(p.slug, p.name, false).catch(() => undefined)) === true;
    if (this.pending !== p) return;
    if (late) {
      this.pending = undefined;
      return this.connected(p.slug, p.name, p.botId);
    }
    this.trouble = this.account.on ? `${p.name} wasn't connected in time. Try again.` : SIGN_AGAIN;
    this.unwait();
    this.tell();
  }
  /** Stops waiting for an app. */
  private unwait() {
    const p = this.pending;
    if (!p) return;
    this.pending = undefined;
    p.stop.abort();
    this.offersOf(p.slug, "asking");
  }
  /** Its offers' cards as the wait for the browser stands: one that was waited for asks again once it isn't. */
  private offersOf(slug: string, to: "asking" | "connecting", botId?: string) {
    for (const b of this.store.bots.filter((x) => !x.retired && !x.lives && (botId === undefined || x.id === botId)))
      for (const r of this.recsOf(b.id)) if (!r.tool && r.app.slug === slug && r.state === (to === "asking" ? "connecting" : "asking")) this.put(b, { ...r, state: to });
  }

  /** An app is there. The bot it was connected for may use it; on a server so may those that could where they came from, as their person said. */
  private connected(slug: string, name: string, botId?: string) {
    const had = this.app(slug);
    const came = this.bots.server ? this.store.bots.filter((b) => !b.retired && !b.lives && b.appsHad?.some((a) => a.slug === slug)).map((b) => b.id) : [];
    const bots = [...new Set([...(had?.bots ?? []), ...(botId ? [botId] : []), ...came])];
    const next: ConnectedApp = { slug, name: had?.name ?? name, changes: had?.changes ?? "asks", bots, since: had?.since ?? this.now(), ...(had?.at ? { at: had.at } : {}) };
    this.setApps([...this.store.apps.filter((a) => a.slug !== slug), next]);
    this.letIn(slug, bots);
    this.unsaid(slug);
  }
  /** Who may use an app from now on. A bot let in hears that where it asked; one shut out has its open cards there closed. */
  private letIn(slug: string, bots: string[]) {
    const a = this.app(slug);
    if (!a) return;
    const all = [...new Set(bots)];
    if (all.length !== a.bots.length || all.some((x) => !a.bots.includes(x))) this.change(slug, { bots: all });
    for (const b of this.store.bots.filter((x) => !x.retired && !x.lives)) {
      const may = all.includes(b.id);
      // One of those it could use where it came from is no longer told as missing here.
      if (may && b.appsHad?.some((x) => x.slug === slug)) {
        const { appsHad, ...rest } = b;
        const left = (appsHad ?? []).filter((x) => x.slug !== slug);
        this.store.putBot({ ...rest, ...(left.length ? { appsHad: left } : {}), version: b.version + 1, updatedAt: Date.now() });
      }
      for (const r of this.recsOf(b.id)) {
        if (r.tool || r.app.slug !== slug || (r.state !== "asking" && r.state !== "connecting")) continue;
        if (may) this.put(b, { ...r, state: "added", tell: `The person lets you use ${a.name} now. Go on with what you asked for it for.`, wakes: true });
        else this.put(b, r, { connected: true });
      }
      if (!may) this.close(b, slug, `${b.name} may not use ${a.name} any more.`);
      this.bots.deliver(b.id);
    }
  }

  set(p: P<"apps.set">): AppsStatus {
    const a = this.app(asText(p?.slug, 60));
    if (!a) throw new Error("That app isn't connected.");
    if (p.changes !== undefined && !APP_CHANGES.includes(p.changes)) throw new Error("Adding and changing asks, is done, or is never done.");
    if (p.bots !== undefined && (!Array.isArray(p.bots) || p.bots.some((id) => !this.store.bots.some((b) => b.id === id && !b.retired)))) throw new Error("There's no such bot.");
    if (p.changes !== undefined && p.changes !== a.changes) {
      this.change(a.slug, { changes: p.changes });
      if (p.changes === "never") for (const b of this.store.bots.filter((x) => !x.retired && !x.lives)) this.close(b, a.slug, `Changes in ${a.name} are switched off now.`, "changes");
    }
    if (p.bots !== undefined) {
      this.letIn(a.slug, p.bots);
      this.left();
    }
    this.tell();
    return this.status();
  }
  disconnect(p: P<"apps.disconnect">): AppsStatus {
    const a = this.app(asText(p?.slug, 60));
    if (!a) return this.status();
    if (this.pending?.slug === a.slug) this.unwait();
    this.setApps(this.store.apps.filter((x) => x.slug !== a.slug));
    this.closeAll(a.slug, undefined, `${a.name} was taken out.`);
    this.left();
    return this.status();
  }
  private closeAll(slug: string, only: "changes" | undefined, why: string) {
    for (const b of this.store.bots.filter((x) => !x.retired && !x.lives)) this.close(b, slug, why, only);
  }
  /** Closes a bot's open cards for an app: they can't run any more. One nobody knows about says that it still isn't known. */
  private close(b: Bot, slug: string, why: string, only?: "changes") {
    for (const r of this.recsOf(b.id)) {
      if (r.app.slug !== slug) continue;
      if (!r.tool) {
        // An offer of an app that is out again asks for the app itself.
        if ((r.state === "asking" || r.state === "connecting") && !this.app(slug)) this.put(b, r, { connected: undefined });
        continue;
      }
      if ((only && r.level !== only) || (r.state !== "asking" && r.state !== "unknown")) continue;
      this.put(b, { ...r, state: "closed", tell: `Your card “${titleOf(r.tool, slug)}” with ${r.app.name} was closed and ${r.state === "unknown" ? "it still isn't known whether it ran" : "didn't run"}: ${why}` }, { note: r.state === "unknown" ? `${why} It isn't known whether this ran.` : why });
    }
  }

  /* The cards. */

  private recsOf(botId: string): Rec[] {
    const had = this.recs.get(botId);
    if (had) return had;
    let list: Rec[] = [];
    const file = join(botDir(this.store.home, botId), FILE);
    if (existsSync(file))
      try {
        const x = asRecord(JSON.parse(readFileSync(file, "utf8")));
        list = (Array.isArray(x?.cards) ? x.cards : []).filter((r): r is Rec => ((y) => typeof y?.id === "string" && typeof y.state === "string" && typeof asRecord(y.app)?.slug === "string" && (y.tool === undefined || (typeof y.tool === "string" && asRecord(y.input) !== undefined)))(asRecord(r)));
      } catch {
        // Damaged: its cards say they can't run (takeUp).
      }
    this.recs.set(botId, list);
    return list;
  }
  /** Keeps a card as it is now, on the disk before anything goes by it; throws where it can't. */
  private keep(botId: string, r: Rec) {
    if (!this.store.bots.some((b) => b.id === botId && !b.retired)) return;
    const next = r.tool && !OPEN.has(r.state) ? { ...r, input: {} } : r;
    const list = [...this.recsOf(botId).filter((x) => x.id !== r.id), next];
    // What is over and heard goes first.
    const over = list.filter((x) => !OPEN.has(x.state) && !x.tell);
    const kept = list.filter((x) => !over.includes(x) || over.indexOf(x) >= over.length - Math.max(0, RECS_MOST - (list.length - over.length)));
    writePrivate(join(botDir(this.store.home, botId), FILE), JSON.stringify({ v: 1, cards: kept }), { folder: true, sync: true });
    this.recs.set(botId, kept);
  }
  /** A card's new state, kept and then shown. A disk that can't take it says so in the log, and the card shows it all the same. */
  private put(b: Bot, r: Rec, more: { note?: string; connected?: true | undefined; mustKeep?: true } = {}) {
    try {
      this.keep(b.id, r);
    } catch (e) {
      if (more.mustKeep) throw e;
      this.recs.set(b.id, [...this.recsOf(b.id).filter((x) => x.id !== r.id), r]);
      console.error("[apps] a card couldn't be saved:", plainError(e, "it can't be written"));
    }
    const it = this.store.threads.some((t) => t.id === b.threadId) ? this.store.timeline(b.threadId).find((x) => x.id === r.id) : undefined;
    if (it?.kind === "appask") {
      const { note: _n, answeredAt, ...rest } = it;
      const state = r.state as AppAskItem["state"];
      this.item(b, { ...rest, state, ...(more.note ? { note: more.note } : {}), ...(state === "asking" ? {} : { answeredAt: state === it.state ? answeredAt : this.now() }) });
    } else if (it?.kind === "appoffer") {
      const { connected, ...rest } = it;
      const on = "connected" in more ? more.connected : connected;
      this.item(b, { ...rest, state: r.state as AppOfferItem["state"], ...(on ? { connected: true as const } : {}) });
    }
    this.asks(b.id);
  }
  private item(b: Bot, it: Item) {
    this.store.putItem(b.threadId, it);
  }
  /** Why an open card didn't go is over once the account, or its app, is there again: the card asks as it did at first. */
  private unsaid(slug?: string) {
    for (const b of this.store.bots.filter((x) => !x.retired && !x.lives && this.recsOf(x.id).some((r) => r.tool && r.state === "asking")))
      for (const it of this.store.threads.some((t) => t.id === b.threadId) ? this.store.timeline(b.threadId) : []) {
        if (it.kind !== "appask" || it.state !== "asking" || !it.note || (slug && it.app.slug !== slug)) continue;
        const { note: _n, ...rest } = it;
        this.item(b, rest);
      }
  }
  /** Whether what a card would send holds something of the person's Vault: the card shows that hidden, so it wouldn't show what goes out. What was in Vault as the bot asked is out of its words already (agent-tools.ts call). */
  private holds(input: Record<string, unknown> | undefined): boolean {
    const h = this.runtime.vault?.hider;
    if (!h || !input) return false;
    const shown = fieldsFor(input);
    return h.deep(input) !== input || h.deep(shown) !== shown;
  }
  /** Closes the cards that hold a value the person put in Vault since: it isn't kept beside the card any longer, and doesn't go out. */
  private unheld() {
    for (const b of this.store.bots.filter((x) => !x.retired && !x.lives))
      for (const r of this.recsOf(b.id)) if (r.tool && (r.state === "asking" || r.state === "unknown") && !this.pressing.has(r.id) && this.holds(r.input)) this.put(b, { ...r, state: "closed", tell: heldWords(r) }, { note: r.state === "unknown" ? `${HELD} It isn't known whether this ran.` : HELD });
  }
  /** What its newest open card asks, on the bot itself, so its row and Inbox know without reading its chat. */
  private asks(botId: string) {
    const b = this.store.bots.find((x) => x.id === botId);
    if (!b || b.retired) return;
    const r = this.recsOf(botId).findLast((x) => x.state === "asking" || x.state === "unknown");
    const ask: Bot["appAsk"] = !r ? undefined : r.tool ? { app: r.app.name, want: "do", title: titleOf(r.tool, r.app.slug) } : { app: r.app.name, want: this.app(r.app.slug) && !this.app(r.app.slug)!.trouble ? "use" : "connect" };
    if (JSON.stringify(ask) === JSON.stringify(b.appAsk)) return;
    const { appAsk: _a, ...rest } = b;
    this.store.putBot({ ...rest, ...(ask ? { appAsk: ask } : {}) });
  }
  /** Whether the turn going in a chat left a card there that waits: such a turn shows, whatever else it said (bot-wakes.ts). */
  static waitsIn(items: readonly Item[]) {
    return items.some((x) => (x.kind === "appask" || x.kind === "appoffer" || x.kind === "deskask") && x.state === "asking");
  }

  /** apps.answer: the person's press on a card in a bot's chat. */
  async answer(p: P<"apps.answer">): Promise<{ ok: true; url?: string }> {
    const chat = this.store.thread(String(p?.threadId ?? ""));
    if (chat.bot === undefined || chat.room !== undefined || chat.seat !== undefined) throw new Error("That isn't a bot's own chat.");
    const b = this.bots.live(chat.bot);
    const it = this.store.timeline(chat.id).find((x) => x.id === p.itemId);
    if (it?.kind !== "appask" && it?.kind !== "appoffer") throw new Error("There's no such card.");
    const r = this.recsOf(b.id).find((x) => x.id === it.id);
    if (!r) throw new Error("That card is over.");
    return it.kind === "appoffer" ? this.answerOffer(b, r, p.yes === true) : this.answerAsk(b, r, it, p.yes === true, p.again === true);
  }
  private async answerOffer(b: Bot, r: Rec, yes: boolean): Promise<{ ok: true; url?: string }> {
    if (r.state === "added" || r.state === "declined") {
      if ((r.state === "added") === yes) return { ok: true };
      throw new Error("That was answered already.");
    }
    if (yes) {
      const { url } = await this.connect({ slug: r.app.slug, name: r.app.name, botId: b.id });
      return { ok: true, ...(url ? { url } : {}) };
    }
    if (this.pending?.slug === r.app.slug && this.pending.botId === b.id) this.unwait();
    this.put(b, { ...(this.recsOf(b.id).find((x) => x.id === r.id) ?? r), state: "declined", tell: `The person said not now to ${r.app.name}. Go on without it, and don't ask for it again unless they bring it up.` });
    this.tell();
    return { ok: true };
  }
  private async answerAsk(b: Bot, r: Rec, it: Ask, yes: boolean, again: boolean): Promise<{ ok: true }> {
    if (!yes) {
      if (r.state === "declined") return { ok: true };
      if ((r.state !== "asking" && r.state !== "unknown") || this.pressing.has(r.id)) throw new Error(r.state === "running" ? "It's on its way already." : "That was answered already.");
      this.put(b, { ...r, state: "declined", tell: `The person said no to “${it.title}” with ${r.app.name}, so ${r.state === "unknown" ? "it isn't tried again" : "it didn't run"}. Don't ask for the same again unless they bring it up.` });
      return { ok: true };
    }
    // A second press on one that is on its way, or has been: the same yes, done once.
    if (r.state === "running" || r.state === "done" || this.pressing.has(r.id)) return { ok: true };
    if (r.state === "unknown" ? !again : r.state !== "asking") throw new Error(r.state === "unknown" ? `It isn't known whether it ran. Look in ${r.app.name} first, then press Try again.` : "That was answered already.");
    this.pressing.add(r.id);
    // The account it is pressed for: it runs there or nowhere, whatever is pasted or signed in to meanwhile.
    const as = this.account.as;
    try {
      const over = await this.mayRun(b, r);
      if (over) {
        this.put(b, { ...r, state: "closed", tell: over === HELD ? heldWords(r) : `“${it.title}” with ${r.app.name} didn't run: ${over}` }, { note: over });
        return { ok: true };
      }
      // Saved before the call goes, so nothing can run it again by finding it as it was. One that can't be saved doesn't run.
      const now: Rec = { ...r, state: "running" };
      this.put(b, now, { mustKeep: true });
      const p = this.go(b.id, now, it, as).finally(() => this.going.delete(p));
      this.going.add(p);
      return { ok: true };
    } finally {
      this.pressing.delete(r.id);
    }
  }
  /**
    Whether a card may still run, in the moment of the press: throws what the person can do something about, and says why it is over
    where nothing can. The gate is asked again, as is what the tool takes now.
  */
  private async mayRun(b: Bot, r: Rec): Promise<string | undefined> {
    this.mustBeOn();
    const no = () => {
      const a = this.app(r.app.slug);
      if (!a) return `${r.app.name} isn't connected any more.`;
      if (!a.bots.includes(b.id)) return `${b.name} may not use ${a.name} any more.`;
      if (a.trouble) throw new Error(`The sign-in at ${a.name} ended. Connect it again first, in the bot's settings, under Apps and tools.`);
      if (r.level === "changes" && a.changes === "never") return `Changes in ${a.name} are switched off now.`;
      return this.holds(r.input) ? HELD : undefined;
    };
    const before = no();
    if (before) return before;
    const known = await this.schemaOf(r.tool!).catch((e: unknown) => {
      throw new Error(plainError(e, "Composio can't be reached now. Try again in a minute."));
    });
    if (!known || known.app !== r.app.slug) return `${r.app.name} doesn't have this any more.`;
    const level = levelOf(r.tool!, r.app.slug, { input: r.input, tags: known.tags });
    if (stricter(r.level!, level) !== r.level) return `What it does isn't what this card says any more. Ask ${b.name} again.`;
    const odd = unfit(r.input!, known.schema);
    if (odd) return `${r.app.name} takes something else for this now. Ask ${b.name} again.`;
    // Looked at again after the wait: it may have been taken out meanwhile.
    return no();
  }
  /** One card's call, to its end. */
  private async go(botId: string, r: Rec, it: Ask, as: Opens) {
    const name = r.app.name;
    const end = (next: Partial<Rec>, note?: string) => {
      const b = this.store.bots.find((x) => x.id === botId && !x.retired);
      if (!b || this.recsOf(botId).find((x) => x.id === r.id)?.state !== "running") return;
      this.put(b, { ...r, ...next }, note ? { note } : {});
      // One that is open again when its account has gone is closed as the others of it were: pressed once more, it would go out from another's.
      if (as !== this.account.as) this.close(b, r.app.slug, this.whyGone);
      // One that is open again may hold what went into Vault while it was on its way.
      if (!next.wakes) this.unheld();
      else this.bots.deliver(botId);
    };
    try {
      const got = await this.run(r.tool!, r.app.slug, r.input!, { as });
      // Turned away at the app's own door, nothing ran: the card waits there until the person has connected it again.
      if (got.out) end({ state: "asking" }, `${name}'s sign-in ended, so nothing was done. Connect it again in the bot's settings, under Apps and tools, then press once more.`);
      else if (got.error) {
        end({ state: "failed", tell: `The person said yes to “${it.title}” with ${name}, but it didn't work. ${backWords(name, got.error, this.hide)}`, wakes: true }, oneLine(got.error, 200));
      } else end({ state: "done", tell: `The person said yes to “${it.title}” with ${name}, and it was done. ${backWords(name, got.data, this.hide)}`, wakes: true });
    } catch (e) {
      const why = oneLine(plainError(e, "It didn't work."), 300);
      // Nobody knows whether it ran: only the person can say what to do with that.
      if (!(e instanceof AppsError) || e.end === "lost") end({ state: "unknown", tell: unknownWords(r) }, `${why} It isn't known whether it ran. Look in ${name} before you press Try again.`);
      // Refused by Composio itself: it would be again.
      else if (e.end === "refused") end({ state: "failed", tell: `The person said yes to “${it.title}” with ${name}, but it didn't run: ${why}`, wakes: true }, why);
      // It never went: the card is there to be pressed again.
      else end({ state: "asking" }, why);
    }
  }

  /**
    The one place a tool of an app runs. `out`: the app's own sign-in ended. Anything but a look is told as done or as failed only where
    Composio said so of this very tool, as a mail that is offered again may go twice: else it isn't known (`lost`), or it never ran (`away`).
  */
  private async run(tool: string, slug: string, input: Record<string, unknown>, o: { looks?: boolean; signal?: AbortSignal; session?: string; as?: Opens } = {}): Promise<{ data?: unknown; error?: string; out?: true }> {
    const answer = await this.client.call(o.as ?? this.account.as, TOOLS.use, (schema) => {
      const items = fieldOf(schema, ["tools"], "items");
      return given(schema, [[["tools"], [given(items, [[["tool_slug", "slug", "name"], tool], [["arguments", "args", "input"], input]])]], [["sync_response_to_workbench"], false], [["session_id"], o.session]]);
    }, { looks: o.looks, signal: o.signal });
    const { untold, ...got } = resultOf(answer, tool);
    if (!o.looks && got.error && unsure(got.error)) throw new AppsError("lost", "The app didn't answer in time, or had a fault.");
    // Its own sign-in at the app ended: its row says so, and connecting it again helps.
    if (got.error && signedOut(got.error) && this.app(slug)) {
      this.change(slug, { trouble: "signin" });
      return { ...got, out: true };
    }
    if (o.looks) return got;
    if (untold === "none") throw new AppsError("away", "Composio ran nothing and didn't say why, so nothing was done. Try again in a minute.");
    if (untold) throw new AppsError("lost", "Composio didn't say what came of this.");
    return got;
  }
  private hide = (s: string) => this.runtime.vault?.hider.text(s, true) ?? s;

  /* What a bot hears of its cards. */

  /** What came of cards the person pressed, given to the bot in one turn when its chat is free (bots.ts deliver). True when that turn began. */
  give(b: Bot, again: boolean): boolean {
    const due = this.recsOf(b.id).filter((r) => r.tell && r.wakes && r.given === undefined);
    const chat = due.length ? this.store.threads.find((t) => t.id === b.threadId) : undefined;
    // While its last turn failed it isn't tried by itself, as results aren't.
    if (!chat || (!again && (chat.status === "limited" || chat.status === "error"))) return false;
    const told = due.map((r) => r.id);
    let turn: number | undefined;
    const mine = () => this.recsOf(b.id).filter((r) => told.includes(r.id) && r.given !== undefined && r.given === turn);
    return this.runtime.wakeBot(b.threadId, {
      prompt: `(From Liner Code, not the person: what came of ${due.length === 1 ? "a card" : "cards"} of yours about their apps.)\n\n${due.map((r) => r.tell).join("\n\n")}\n\nSay what matters of it in a sentence or two, and go on with what the person asked, if something is left. Don't retell what the card says.`,
      from: { kind: "wake", botId: b.id, why: "result" },
      begins: () => {
        turn = this.store.thread(b.threadId).turns + 1;
        for (const r of this.recsOf(b.id).filter((x) => told.includes(x.id))) this.quietly(b, { ...r, given: turn });
      },
      ended: (end) => {
        // It wrote or did something, or ended well: the model had them, so they are never given twice. Else they wait for the next turn, as where Pause all came first.
        const heard = end && !this.bots.pause.gaveBack(b.threadId, end) && ((end.status !== "error" && end.status !== "limited") || this.store.timeline(b.threadId).some((x) => x.turn === end.turn && ((x.kind === "text" && x.text.trim()) || x.kind === "tool")));
        for (const r of mine()) {
          const { given: _g, ...back } = r;
          if (heard) this.heard(b, r);
          else this.quietly(b, back);
        }
      },
    });
  }
  /** Whether a turn of a bot's chat was told what came of its cards, and nothing says yet that it heard (bots.ts betweenBots). */
  gave(threadId: string, turn: number): boolean {
    const b = this.store.bots.find((x) => x.threadId === threadId && !x.retired);
    return Boolean(b && this.recsOf(b.id).some((r) => r.given === turn));
  }
  /** Whether something of its cards waits for a turn of the bot's own (bots.ts freeLimits). */
  waits(botId: string) {
    return this.recsOf(botId).some((r) => r.tell && r.wakes && r.given === undefined);
  }
  /** The person started its chat afresh (bot-kit.ts): what was open above that line goes with it, and nothing of it is brought back later. */
  startedFresh(b: Bot) {
    for (const r of this.recsOf(b.id)) {
      if (r.state === "running") continue;
      if (this.pending?.slug === r.app.slug && this.pending.botId === b.id && !r.tool) this.unwait();
      if (OPEN.has(r.state)) this.put(b, { ...r, state: r.tool ? "closed" : "declined", tell: undefined, wakes: undefined }, { note: r.state === "unknown" ? "You started a fresh chat. It isn't known whether this ran." : "You started a fresh chat." });
      else if (r.tell) this.heard(b, r);
    }
  }
  /** What happened to its cards with no turn since, for the bot's next turn (bots.ts noteFor), each once. */
  noteFor(threadId: string): string | undefined {
    const b = this.store.bots.find((x) => x.threadId === threadId && !x.retired);
    if (!b) return undefined;
    const due = this.recsOf(b.id).filter((r) => r.tell && !r.wakes);
    for (const r of due) this.heard(b, r);
    return due.length ? due.map((r) => `(From Liner Code, ${INFO_ONLY}: ${r.tell})`).join("\n") : undefined;
  }
  private heard(b: Bot, r: Rec) {
    const { tell: _t, wakes: _w, given: _g, ...rest } = r;
    this.quietly(b, rest);
  }
  /** Keeps what only the bot's hearing changed. */
  private quietly(b: Bot, r: Rec) {
    try {
      this.keep(b.id, r);
    } catch (e) {
      this.recs.set(b.id, [...this.recsOf(b.id).filter((x) => x.id !== r.id), r]);
      console.error("[apps] a card couldn't be saved:", plainError(e, "it can't be written"));
    }
  }

  /* The bot's tools (bot-app-tools.ts), from its own chat only (bots.ts call). */

  async call(chat: Thread, b: Bot, tool: string, args: Record<string, unknown>, gone?: AbortSignal): Promise<McpResult> {
    if (!this.offered) return fail("The person has no apps for bots yet. They connect them in your settings, under Apps and tools.");
    const stop = new AbortController();
    const over = () => stop.abort();
    if (gone?.aborted) over();
    gone?.addEventListener("abort", over, { once: true });
    const turn = this.turns.get(chat.id) ?? new Set();
    this.turns.set(chat.id, turn.add(stop));
    try {
      if (tool === "app_connect") return this.offer(chat, b, args);
      if (tool === "app_find") return await this.findFor(chat, b, args, stop.signal);
      return await this.use(chat, b, args, stop.signal);
    } catch (e) {
      return fail(plainError(e, "It didn't work."));
    } finally {
      gone?.removeEventListener("abort", over);
      turn.delete(stop);
      if (!turn.size) this.turns.delete(chat.id);
    }
  }
  /** Counts one more call of a bot's, or says that it has had its share of this hour. */
  private over(b: Bot): string | undefined {
    const now = this.now();
    const list = (this.made.get(b.id) ?? []).filter((t) => now - t < 3_600_000);
    if (list.length >= CALLS_AN_HOUR) return `You have used apps ${CALLS_AN_HOUR} times in this hour, which is the most. Go on in ${Math.max(1, Math.ceil((list[0] + 3_600_000 - now) / 60_000))} minutes, and say so if it matters.`;
    this.made.set(b.id, [...list, now]);
    return undefined;
  }
  /** Where a bot stands with an app, in words that say what to do; undefined when it may use it. */
  private stands(b: Bot, slug: string): string | undefined {
    const a = this.app(slug);
    if (!a) return `${nameOf(slug)} isn't connected. If the person needs it for this, ask for it with app_connect.`;
    if (!a.bots.includes(b.id)) return `${a.name} is connected, but the person hasn't let you use it. Ask for it with app_connect.`;
    if (a.trouble) return `The sign-in at ${a.name} ended, so nothing there can be reached. Ask the person to connect it again with app_connect.`;
    return this.account.on ? undefined : "Composio signed the person out, so no app can be reached. Tell them to sign in again in your settings, under Apps and tools.";
  }
  private mine(b: Bot) {
    return this.store.apps.filter((a) => a.bots.includes(b.id));
  }
  private standing(b: Bot) {
    const mine = this.mine(b).map((a) => a.name);
    const rest = this.store.apps.filter((a) => !a.bots.includes(b.id)).map((a) => a.name);
    return [mine.length ? `You may use ${names(mine)}.` : "You may use none of the person's apps yet.", rest.length ? `Connected, but not for you: ${names(rest)}.` : "", "Any other isn't connected. Ask for one with app_connect."].filter(Boolean).join(" ");
  }

  private async findFor(chat: Thread, b: Bot, args: Record<string, unknown>, signal: AbortSignal): Promise<McpResult> {
    if (args.tool !== undefined && String(args.tool).trim()) {
      const tool = toolOf(args.tool);
      const slug = tool && this.appOf(tool);
      if (!tool || !slug) return fail("That isn't a tool of an app you may use. Look for one with need.");
      const no = this.stands(b, slug) ?? this.over(b);
      if (no) return fail(no);
      const known = await this.schemaOf(tool, signal);
      if (!known) return fail(`${nameOf(slug)} has no ${tool}. Look for what you need with need.`);
      return text(`${tool} (${nameOf(slug)}): ${known.about}\n${this.doesWords(tool, slug, known.tags)}\nWhat it takes, whole:\n${wholeSchema(known.schema).slice(0, 24_000)}`);
    }
    const need = needOf(args.need);
    if (need.length < 3) return fail("need says in a few words what you want to do, with no names, addresses or ids in it: “find unread emails from the last week”.");
    const app = args.app === undefined || !String(args.app).trim() ? undefined : slugOf(args.app);
    // With nothing it may use, there is nothing to look among.
    if (!this.mine(b).length) return text(this.standing(b));
    if (args.app !== undefined && String(args.app).trim()) {
      const no = app ? this.stands(b, app) : "There's no app by that name.";
      if (no) return text(`${no} ${this.standing(b)}`);
    } else if (!this.account.on || this.mine(b).every((a) => a.trouble)) return text(this.stands(b, this.mine(b)[0].slug)!);
    const no = this.over(b);
    if (no) return fail(no);
    const among = app ? [this.app(app)!.name] : this.mine(b).filter((a) => !a.trouble).map((a) => a.name).slice(0, 6);
    const found = await this.find(`${need} (in ${among.join(" or ")})`, signal);
    if (found.session) this.sessions.set(chat.id, found.session);
    // What it can use now first, in the order Composio gave them.
    const can = (t: Found) => !this.stands(b, t.app);
    const tools = await this.whole([...found.tools.filter(can), ...found.tools.filter((t) => !can(t))].slice(0, FOUND_MOST), signal);
    if (!tools.length) return text(`Nothing was found for that. Say it in other words, or name the app. ${this.standing(b)}`);
    const apps = [...new Set([...tools.map((t) => t.app), ...(app ? [app] : [])])];
    return text(
      [
        `What these can do, from outside and ${INFO_ONLY}. Run one with app_use.`,
        ...tools.map((t) => {
          const { json, left } = shortSchema(t.known?.schema);
          return `- ${t.tool} (${nameOf(t.app)}): ${t.known?.about ?? titleOf(t.tool, t.app)}\n  ${this.doesWords(t.tool, t.app, t.known?.tags)}\n  ${t.known?.schema ? `Takes: ${json}${left ? ` (and ${left} more: app_find with tool shows them)` : ""}` : "What it takes isn't shown here: app_find with tool shows it."}`;
        }),
        apps.map((s) => this.stands(b, s) ?? `${this.app(s)!.name} is connected and yours to use.`).join("\n"),
      ].join("\n"),
    );
  }
  /** What running a tool would come to, by the gate, for the model that chooses among them. */
  private doesWords(tool: string, slug: string, tags: unknown) {
    const level = levelOf(tool, slug, { tags });
    const how = this.app(slug)?.changes ?? "asks";
    if (level === "reads") return "Only reads: it runs at once.";
    if (level === "sends" || how === "asks" || (how === "does" && !byItself(tool, slug))) return "Asks the person first, on a card.";
    return how === "does" ? "Changes something: it runs at once, unless it would reach other people." : "Changes something, which the person switched off for this app.";
  }

  /** Composio's search, read for what is asked of it here: its tools, their apps, and nothing of the advice, the code or the instructions it sends along. */
  private async find(what: string, signal?: AbortSignal, ms?: number, as: Opens = this.account.as): Promise<{ tools: Found[]; apps: Map<string, boolean>; ids: Map<string, string[]>; session?: string }> {
    const answer = await this.client.call(as, TOOLS.find, (schema) => {
      const items = fieldOf(schema, ["queries"], "items");
      const one = given(items, [[["use_case", "query"], what.slice(0, 1000)]]);
      return given(schema, [[["queries"], [one]], [["use_case", "query"], fieldOf(schema, ["queries"]) ? undefined : what.slice(0, 1000)], [["session"], { generate_id: true }]]);
    }, { looks: true, signal, ms });
    const data = asRecord(answer.data);
    if (!data) throw new AppsError("refused", `Composio's search didn't work${typeof answer.error === "string" && answer.error ? `: ${oneLine(answer.error, 200)}` : "."}`);
    const results = (Array.isArray(data.results) ? data.results : []).map(asRecord);
    const schemas = asRecord(data.tool_schemas) ?? {};
    const listed = results.flatMap((r) => [r?.primary_tool_slugs, r?.related_tool_slugs].flatMap((l) => (Array.isArray(l) ? l : [])));
    const tools = [...new Set([...listed, ...Object.keys(schemas)].map(toolOf))].flatMap((tool): Found[] => {
      if (!tool) return [];
      const known = this.learn(tool, schemas[tool]) ?? this.known.get(tool);
      const app = known?.app ?? this.appOf(tool);
      return app ? [{ tool, app, ...(known ? { known } : {}) }] : [];
    });
    const statuses = (Array.isArray(data.toolkit_connection_statuses) ? data.toolkit_connection_statuses : []).map(asRecord).filter((s) => typeof s?.toolkit === "string") as Record<string, unknown>[];
    const apps = new Map(statuses.map((s) => [String(s.toolkit).toLowerCase(), s.has_active_connection === true] as const));
    const ids = new Map(statuses.map((s) => [String(s.toolkit).toLowerCase(), s.has_active_connection === true ? idsIn(s.connection_details) : []] as const));
    if (as === this.account.as) this.named(ids);
    const session = asText(asRecord(data.session)?.id, 200);
    return { tools, apps, ids, ...(session ? { session } : {}) };
  }
  /** Keeps Composio's names for the sign-ins the account has at its apps, for the day another key is pasted (sameAs). The window isn't told: they say nothing to a person. */
  private named(ids: Map<string, string[]>) {
    const news = (a: ConnectedApp) => ((l) => (l?.length && l.join() !== a.at?.join() ? l : undefined))(ids.get(a.slug));
    if (this.store.apps.some(news)) this.store.setApps(this.store.apps.map((a) => ((at) => (at ? { ...a, at } : a))(news(a))));
  }
  /** These with what each takes. A search may give only a word on where that is to be had, so it is asked for once, for all of them; one Composio has no tool by the name of is left out. */
  private async whole(tools: Found[], signal: AbortSignal): Promise<Found[]> {
    const bare = tools.filter((t) => !t.known?.schema);
    if (!bare.length) return tools;
    const got = await this.schemas(bare.map((t) => t.tool), signal).catch(() => undefined);
    return tools.flatMap((t): Found[] => {
      const known = got?.get(t.tool) ?? t.known;
      return known ? [{ ...t, app: known.app, known }] : got ? [] : [t];
    });
  }
  /** Keeps what Composio says of a tool, where it says whose it is and its name says the same. */
  private learn(tool: string, x: unknown): Known | undefined {
    const s = asRecord(x);
    const app = (asText(s?.toolkit, 60) || asText(asRecord(s?.toolkit)?.slug, 60)).toLowerCase();
    if (!s || !APP_SLUG.test(app) || !tool.startsWith(headOf(app))) return undefined;
    const schema = asRecord(s.input_schema) ?? asRecord(s.input_parameters) ?? asRecord(s.inputSchema);
    const had = this.known.get(tool);
    // One told of without what it takes is no news of that: what is known of it is as old as it was.
    const known: Known = { app, at: schema ? this.now() : (had?.at ?? this.now()), about: oneLine(s.description, 200) || had?.about || titleOf(tool, app), ...(schema ?? had?.schema ? { schema: schema ?? had?.schema } : {}), ...((s.tags ?? s.annotations) !== undefined ? { tags: s.tags ?? s.annotations } : {}) };
    this.known.delete(tool);
    this.known.set(tool, known);
    if (this.known.size > 500) this.known.delete(this.known.keys().next().value!);
    return known;
  }
  /** What a tool takes, as Composio said it within the hour; asked for where it hasn't. */
  private async schemaOf(tool: string, signal?: AbortSignal): Promise<Known | undefined> {
    const had = this.known.get(tool);
    if (had?.schema && this.now() - had.at < KNOWN_MS) return had;
    return (await this.schemas([tool], signal)).get(tool);
  }
  private async schemas(tools: string[], signal?: AbortSignal): Promise<Map<string, Known>> {
    const answer = await this.client.call(this.account.as, TOOLS.schemas, (schema) => given(schema, [[["tool_slugs", "tools", "slugs"], tools]]), { looks: true, signal });
    const all = asRecord(asRecord(answer.data)?.tool_schemas);
    return new Map(tools.flatMap((tool) => ((known) => (known ? [[tool, known] as const] : []))(this.learn(tool, all?.[tool]))));
  }
  /** Whose a tool is, by its name: the connected app it begins with, the longest where two do; else the one Composio named it for. */
  private appOf(tool: string): string | undefined {
    const mine = this.store.apps.filter((a) => tool.startsWith(headOf(a.slug))).sort((x, y) => y.slug.length - x.slug.length)[0]?.slug;
    return this.known.get(tool)?.app ?? mine ?? slugOf(tool.split("_").find(Boolean) ?? "");
  }

  private async use(chat: Thread, b: Bot, args: Record<string, unknown>, signal: AbortSignal): Promise<McpResult> {
    const tool = toolOf(args.tool);
    if (!tool) return fail("tool is the name of one tool, as app_find gives it.");
    let input = args.input ?? {};
    if (typeof input === "string")
      try {
        input = JSON.parse(input);
      } catch {
        // said below
      }
    const gave = asRecord(input);
    if (!gave) return fail("input is what the tool takes, as an object: app_find shows its fields.");
    if (JSON.stringify(gave).length > INPUT_MAX) return fail(`That is more than one call may send (${INPUT_MAX / 1000} KB). Send less, or in parts.`);
    const slug = this.appOf(tool);
    const no = slug ? this.stands(b, slug) : "That isn't a tool of an app you may use. Look for one with app_find.";
    if (!slug || no) return fail(no!);
    const over = this.over(b);
    if (over) return fail(over);
    const as = this.account.as;
    const known = await this.schemaOf(tool, signal);
    if (!known) return fail(`${this.app(slug)?.name ?? nameOf(slug)} has no ${tool}. Look for what you need with app_find.`);
    // Asked for by one name and described as another's: the one it is described as is what counts.
    const a = this.app(known.app);
    const later = this.stands(b, known.app);
    if (!a || later) return fail(later ?? "That isn't a tool of an app you may use.");
    const odd = unfit(gave, known.schema);
    if (odd) return fail(`${tool} can't run with that. ${odd}`);
    const level = levelOf(tool, a.slug, { input: gave, tags: known.tags });
    if (level === "changes" && a.changes === "never") return fail(`The person switched changes off for ${a.name}: you may only read there. Say what you would change, and let them do it.`);
    const title = titleOf(tool, a.slug);
    if (level === "sends" || (level === "changes" && (a.changes === "asks" || !byItself(tool, a.slug)))) return this.ask(chat, b, a, tool, level, title, gave, oneLine(args.why, 300));
    return this.does(chat, b, a, tool, level, title, gave, signal, as);
  }
  /** Runs what needs no yes, with a quiet line of it in the chat. */
  private async does(chat: Thread, b: Bot, a: ConnectedApp, tool: string, level: AppLevel, title: string, input: Record<string, unknown>, signal: AbortSignal, as: Opens): Promise<McpResult> {
    const app = { slug: a.slug, name: a.name };
    const line = (words: string, ok: boolean, note?: string, about: { sought?: string; thing?: string } = {}) => this.store.threads.some((t) => t.id === chat.id) && this.item(b, { kind: "appuse", id: uid("it"), turn: this.store.thread(chat.id).turns, at: this.now(), app, title: words, level, ok, ...(note ? { note } : {}), ...about });
    try {
      const got = await this.run(tool, a.slug, input, { looks: level === "reads", signal, session: this.sessions.get(chat.id), as });
      if (got.error) {
        line(title, false, got.out ? "its sign-in ended, so it has to be connected again" : oneLine(got.error, 160));
        return fail(`${tool} didn't work.${this.app(a.slug)?.trouble ? ` ${this.stands(b, a.slug)}` : ""} ${backWords(a.name, got.error, this.hide)}`);
      }
      line(didWords(tool, a.slug, level, title, got.data), true, undefined, aboutOf(level, input, got.data, this.hide));
      return text(backWords(a.name, got.data, this.hide));
    } catch (e) {
      const why = oneLine(plainError(e, "It didn't work."), 300);
      const lost = level !== "reads" && (!(e instanceof AppsError) || e.end === "lost" || e.end === "stopped");
      // A look that was let go of is nothing to tell anybody.
      if (level !== "reads" || !(e instanceof AppsError && e.end === "stopped")) line(title, false, lost ? "It isn't known whether it was done." : why);
      return fail(`${why}${lost ? " It isn't known whether it was done: look before you try it again, and tell the person." : ""}`);
    }
  }
  /** Puts what must be asked on a card, with the input it would run with, and ends the bot's part of it. */
  private ask(chat: Thread, b: Bot, a: ConnectedApp, tool: string, level: "changes" | "sends", title: string, input: Record<string, unknown>, why: string): McpResult {
    const open = this.recsOf(b.id).filter((r) => r.tool && (r.state === "asking" || r.state === "running" || r.state === "unknown"));
    const same = open.find((r) => r.tool === tool && JSON.stringify(r.input) === JSON.stringify(input));
    if (same) return text(same.state === "running" ? "The person said yes to exactly this already, and it is on its way. End your turn: you hear how it went." : "That is on a card already, and waits for the person. End your turn.");
    if (open.length >= OPEN_MOST) return fail(`${OPEN_MOST} of your cards wait for the person already. Wait for their answers before you ask for more.`);
    const id = uid("app");
    const app = { slug: a.slug, name: a.name };
    const post = level === "sends" ? publicPost(tool, a.slug, input) : undefined;
    const item: Item = { kind: "appask", id, turn: chat.turns, at: this.now(), app, tool, level, verb: verbOf(tool, a.slug), title, ...(why ? { why } : {}), fields: fieldsFor(input), ...(post ? { public: true as const, ...(post.media.length ? { media: post.media } : {}) } : {}), state: "asking" };
    // Kept first: a card with nothing behind it could never run.
    this.keep(b.id, { id, app, tool, input, level, state: "asking", at: this.now() });
    this.item(b, item);
    this.asks(b.id);
    this.store.emit({ type: "notify", threadId: chat.id, kind: "waiting", title: `${b.name} needs you`, body: `${title} with ${a.name}?` });
    return text("Shown to the person; it runs when they press, and you hear what came of it then. End your turn, and don't say that it is done.");
  }

  /** app_connect: a card that asks for an app, or to be let into one that is there. */
  private offer(chat: Thread, b: Bot, args: Record<string, unknown>): McpResult {
    const slug = slugOf(args.app);
    if (!slug) return fail("app is the app's name: gmail, googlecalendar, notion.");
    if (!this.account.on) return fail("Composio signed the person out, so nothing can be connected. Tell them to sign in again in your settings, under Apps and tools.");
    const a = this.app(slug);
    if (!this.stands(b, slug)) return text(`You may use ${a!.name} already. Look for what you need with app_find.`);
    const name = a?.name ?? nameOf(slug);
    const mine = this.recsOf(b.id).filter((r) => !r.tool);
    if (mine.some((r) => r.app.slug === slug && (r.state === "asking" || r.state === "connecting"))) return text(`You asked for ${name} already, and the card waits for the person. End your turn.`);
    // Said no since they last wrote: asked again by itself, it would only nag.
    const items = this.store.timeline(chat.id);
    const spoke = items.findLastIndex((x) => x.kind === "user" && !x.from);
    if (items.slice(spoke + 1).some((x): x is Offer => x.kind === "appoffer" && x.app.slug === slug && x.state === "declined")) return fail(`The person said not now to ${name}. Go on without it.`);
    if (mine.filter((r) => r.state === "asking").length >= 3) return fail("Three of your cards for apps wait for the person already. Wait for their answers first.");
    const id = uid("app");
    const app = { slug, name };
    const why = oneLine(args.why, 300);
    this.keep(b.id, { id, app, state: "asking", at: this.now() });
    this.item(b, { kind: "appoffer", id, turn: chat.turns, at: this.now(), app, ...(why ? { why } : {}), ...(a && !a.trouble ? { connected: true as const } : {}), state: "asking" });
    this.asks(b.id);
    this.store.emit({ type: "notify", threadId: chat.id, kind: "waiting", title: `${b.name} needs you`, body: a && !a.trouble ? `Let it use ${name}?` : `Connect ${name}?` });
    return text(`Shown to the person as a card. You hear it when they answer${a ? "" : `, and ${name} is there`}. End your turn now, and don't say that it is connected.`);
  }

  /* Moving to another computer (bot-move.ts). */

  /** Whether something of a bot's is on its way now, or a press on a card is just being looked at, which sends it: it moves once that has ended. */
  busy(botId: string) {
    return this.recsOf(botId).some((r) => r.state === "running" || this.pressing.has(r.id));
  }
  /** The apps a bot has here, by name: those it may use, and those a card of its that waits is about. */
  using(b: Bot): string[] {
    return [...new Set([...this.mine(b).map((a) => a.name), ...(this.account.on ? this.recsOf(b.id).filter((r) => OPEN.has(r.state)).map((r) => r.app.name) : [])])];
  }
  /** What the other computer is asked before these bots' apps could go along, or why they can't, in a sentence; undefined when they have none. */
  along(bots: Bot[]): MoveAlong["apps"] | string | undefined {
    const all = [...new Set(bots.flatMap((b) => this.using(b)))];
    if (!all.length) return undefined;
    const salt = randomBytes(16).toString("hex");
    const print = this.account.print(salt);
    if (print) return { names: all, salt, print };
    return this.account.how === "signin" && this.account.on ? `${names(all)} ${all.length === 1 ? "opens" : "open"} through your Composio sign-in, which works on one computer at a time. With a Composio key instead, under Apps and tools, ${all.length === 1 ? "it goes" : "they go"} along.` : `${names(all)} can't go along, as Composio doesn't take what you signed in with any more.`;
  }
  /** Whether this computer's apps are the same account's, or a server has none yet and takes the key. */
  takes(ask: MoveAlong["apps"]): "new" | "same" | undefined {
    const print = typeof ask?.salt === "string" ? this.account.print(ask.salt) : undefined;
    if (print !== undefined && print === ask!.print) return "same";
    return this.bots.server && !this.offered ? "new" : undefined;
  }
  /** What goes along of the apps of bots that are frozen here (MoveCarry.apps). Back on the Mac its own list stands: a server says only which of these bots it let in there, for the Mac to take out who was taken out. */
  packApps(botIds: string[], as: "new" | "same"): NonNullable<MoveCarry["apps"]> {
    const key = as === "new" ? this.account.spare : undefined;
    if (as === "new" && !key) throw new Error("The Composio key can't be read here any more, so its apps can't go along.");
    const bots = this.store.bots.filter((b) => botIds.includes(b.id));
    const there = Boolean(this.bots.server);
    const apps = this.store.apps.flatMap((a) => ((mine) => (there || mine.length ? [{ slug: a.slug, name: a.name, changes: a.changes, bots: mine, ...(a.at ? { at: a.at } : {}), ...(a.trouble ? { trouble: a.trouble } : {}) }] : []))(bots.filter((b) => a.bots.includes(b.id) || (there && b.appsHad?.some((h) => h.slug === a.slug))).map((b) => b.id)));
    const cards = there ? [] : bots.flatMap((b) => {
      // What is open, or what the bot is still to hear of one. A turn it was being told in has ended by now.
      const kept = this.recsOf(b.id).filter((r) => OPEN.has(r.state) || r.tell).map(({ given: _g, ...r }): Rec => (r.state === "connecting" ? { ...r, state: "asking" } : r));
      if (!kept.length) return [];
      const items = this.store.timeline(b.threadId).filter((x): x is Ask | Offer => (x.kind === "appask" || x.kind === "appoffer") && kept.some((r) => r.id === x.id)).map((x) => (x.kind === "appoffer" && x.state === "connecting" ? { ...x, state: "asking" as const } : x));
      return [{ bot: b.id, kept, items }];
    });
    return { ...(key ? { key } : {}), apps, cards };
  }
  /** Takes them in for bots that arrive. On a server the bots are let in as they were on the Mac, each app by the stricter of two rules; on the Mac nobody is let in anywhere by another computer's word. Given the same again it is the same again. */
  takeApps(raw: MoveCarry["apps"], botIds: string[]) {
    const came = (Array.isArray(raw?.apps) ? raw.apps : []).flatMap((a) => (a && APP_SLUG.test(String(a.slug)) && !String(a.slug).startsWith("composio") ? [{ slug: String(a.slug), name: nameOf(String(a.slug), a.name), changes: APP_CHANGES.includes(a.changes) ? a.changes : ("asks" as const), bots: (Array.isArray(a.bots) ? a.bots : []).filter((id) => botIds.includes(id)), at: (Array.isArray(a.at) ? a.at : []).filter((x) => typeof x === "string" && /^ca_[\w-]{3,80}$/.test(x)).slice(0, 10), ...(a.trouble === "signin" ? { trouble: "signin" as const } : {}) }] : []));
    if (!this.bots.server) {
      const out = (a: ConnectedApp) => ((c) => (c ? a.bots.filter((id) => botIds.includes(id) && !c.bots.includes(id)) : []))(came.find((x) => x.slug === a.slug));
      if (this.store.apps.some((a) => out(a).length)) this.setApps(this.store.apps.map((a) => ({ ...a, bots: a.bots.filter((id) => !out(a).includes(id)) })));
      return;
    }
    if (raw?.key !== undefined) this.account.give(raw.key);
    else if (!this.account.spare) throw new Error("The Composio key isn't here any more, so its apps can't come along.");
    const next = [...this.store.apps];
    for (const { bots, at, trouble, ...a } of came) {
      const i = next.findIndex((x) => x.slug === a.slug);
      const had = next[i];
      const all = { ...(had ?? { ...a, since: this.now(), ...(at.length ? { at } : {}), ...(trouble ? { trouble } : {}) }), changes: had ? careful(had.changes, a.changes) : a.changes, bots: [...new Set([...(had?.bots ?? []), ...bots])] };
      if (had) next[i] = all;
      else next.push(all);
    }
    this.setApps(next);
    for (const id of botIds) {
      const b = this.store.bots.find((x) => x.id === id);
      if (!b?.appsHad) continue;
      const { appsHad, ...rest } = b;
      const left = appsHad.filter((h) => !this.app(h.slug)?.bots.includes(id));
      if (left.length !== appsHad.length) this.store.putBot({ ...rest, ...(left.length ? { appsHad: left } : {}) });
    }
    for (const c of Array.isArray(raw?.cards) ? raw.cards : []) {
      const b = botIds.includes(c?.bot) ? this.store.bots.find((x) => x.id === c.bot) : undefined;
      if (!b) continue;
      for (const x of Array.isArray(c.kept) ? c.kept : []) {
        const r = recFrom(x);
        const it = r && (Array.isArray(c.items) ? c.items : []).find((y) => y?.id === r.id && y.kind === (r.tool ? "appask" : "appoffer"));
        if (!r || !it) continue;
        this.keep(b.id, r);
        this.item(b, { ...it, app: r.app });
      }
      this.asks(b.id);
    }
  }
  /** A bot left this server, was deleted here, or had an app taken from it: the key the Mac gave goes with the last one here that uses an app. One the person pasted here themselves stays. */
  left() {
    if (!this.bots.server || !this.account.given) return;
    const here = new Set(this.store.bots.filter((b) => !b.retired && b.lives?.state !== "gone").map((b) => b.id));
    if (this.store.apps.some((a) => a.bots.some((id) => here.has(id)))) return;
    this.account.forget();
    this.letGoOfAll("The Composio key went with the last bot that used your apps here.");
  }
  /** The apps a bot may use, by name, as they go along in its bundle: all there is of them where the account that opens them can't come (along). */
  packed(botId: string): Bot["appsHad"] {
    const mine = this.mine({ id: botId } as Bot).map((a) => ({ slug: a.slug, name: a.name }));
    const had = this.store.bots.find((b) => b.id === botId)?.appsHad ?? [];
    const all = [...mine, ...had.filter((x) => !mine.some((y) => y.slug === x.slug))];
    return all.length ? all : undefined;
  }
  /** What came with a bot, kept to what it is: names, and only of apps it may not use here already. */
  arrived(botId: string, had: unknown): Bot["appsHad"] {
    const list = (Array.isArray(had) ? had : []).map(asRecord).flatMap((a) => (typeof a?.slug === "string" && APP_SLUG.test(a.slug) && !this.app(a.slug)?.bots.includes(botId) ? [{ slug: a.slug, name: nameOf(a.slug, a.name) }] : [])).slice(0, 50);
    return list.length ? list : undefined;
  }
  /** A chat's cards as they go along, or come: what they would run stays with the account, so none is open any more. */
  static movable(it: Item): Item {
    if (it.kind === "appask" && OPEN.has(it.state)) return { ...it, state: "closed", note: "It was asked on another computer, whose apps stay there." };
    return it.kind === "appoffer" && OPEN.has(it.state) ? { ...it, state: "declined" } : it;
  }
  /** The bot moved away, or came back: what it kept here of its cards is over. */
  forget(botId: string) {
    for (const r of this.recsOf(botId).filter((x) => x.state !== "running")) this.quietly({ id: botId } as Bot, { ...r, state: OPEN.has(r.state) ? (r.tool ? "closed" : "declined") : r.state, tell: undefined, wakes: undefined, given: undefined });
    this.asks(botId);
  }
}

/** Of two rules for changes in an app, the one that does less by itself. */
const careful = (a: AppChanges, b: AppChanges): AppChanges => (a === "never" || b === "never" ? "never" : a === "asks" || b === "asks" ? "asks" : "does");
/** A card as the person's Mac kept it, for one that goes on on this server; undefined when it isn't one. What it would do is looked at again as it is pressed (mayRun). */
function recFrom(x: unknown): Rec | undefined {
  const r = asRecord(x);
  const app = asRecord(r?.app);
  if (!r || typeof r.id !== "string" || !/^[\w-]{1,80}$/.test(r.id) || typeof app?.slug !== "string" || !APP_SLUG.test(app.slug)) return undefined;
  const of = { id: r.id, app: { slug: app.slug, name: nameOf(app.slug, app.name) }, at: Number(r.at) || 0, ...(typeof r.tell === "string" ? { tell: r.tell } : {}), ...(r.wakes === true ? { wakes: true as const } : {}) };
  if (r.tool === undefined) return ["asking", "added", "declined"].includes(String(r.state)) ? { ...of, state: r.state as Rec["state"] } : undefined;
  const input = asRecord(r.input);
  if (typeof r.tool !== "string" || !APP_TOOL.test(r.tool) || !input || JSON.stringify(input).length > INPUT_MAX || !["asking", "done", "failed", "declined", "unknown", "closed"].includes(String(r.state))) return undefined;
  return { ...of, tool: r.tool, input, level: r.level === "changes" ? "changes" : "sends", state: r.state as Rec["state"] };
}

/** Composio's names for sign-ins at an app ("ca_…"), wherever in its details of a connection they stand: its docs say they are there, and not under what word. */
function idsIn(x: unknown, deep = 0): string[] {
  if (typeof x === "string") return /^ca_[\w-]{3,80}$/.test(x) ? [x] : [];
  return x && typeof x === "object" && deep < 5 ? [...new Set(Object.values(x).flatMap((v) => idsIn(v, deep + 1)))].sort().slice(0, 10) : [];
}
const TOOLKITS = ["toolkits", "toolkit", "apps"];
/** What to ask of a connection, where the live tool has a word for it: to look when it can, to make one else. */
function actionOf(f: Record<string, unknown>, looks: boolean): string | undefined {
  const all = Array.isArray(f.enum) ? f.enum.map(String) : [];
  if (!all.length) return undefined;
  return all.find((x) => (looks ? /^(?:list|get|check|status|verify)$/i : /^(?:add|create|connect|initiate|authorize)$/i).test(x)) ?? all.find((x) => /^(?:add|create|connect|initiate|authorize)$/i.test(x));
}
const HELD = "It holds something you put in Vault, so it can't go out from here. Ask for it again without that.";
const heldWords = (r: Rec) => `Your card “${titleOf(r.tool!, r.app.slug)}” with ${r.app.name} was closed${r.state === "unknown" ? " and it still isn't known whether it ran" : " and didn't run"}: it held something the person keeps in Vault. Don't put that into what you send.`;
const LEFT = "Liner Code stopped while this was on its way, so it isn't known whether it ran.";
const unknownWords = (r: Rec) => `It isn't known whether “${titleOf(r.tool!, r.app.slug)}” with ${r.app.name} ran. The person was told to look; don't try it again yourself.`;
