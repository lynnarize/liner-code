/*
  The person's phones, on this Mac (contracts/src/phone.ts): opens a way in to the computer their bots live on, makes the code a phone is
  added with, and takes a phone away. The computer itself answers the phone (phone/door.ts); this Mac only sets it up, through its tunnel.

  Three ways lead there. Instabox gives a port of one of its computers an https address that only its token opens; a server of the person's
  is reached through their Tailscale, which the engine there turns on, or through an address they forward to it themselves. Whichever it is,
  this Mac asks the address before it shows a picture of it, with a word only that door can answer (phone/look.ts).

  What is kept here of a server is in one 0600 file beside its token: its addresses, Instabox's token for them, and its phones as last
  heard, so nothing has to be asked of a computer that sleeps. What couldn't be told to a computer that doesn't answer is owed to it, and
  told as soon as it does. One that was forgotten before that lets its phones in until it is in the list again: whatever computer comes to
  the list, under whatever name, is asked first who may come in there, and lets go of all of them (meet).

  A phone that is taken away is out at once, by whatever can be reached first: the computer is told past the line of what goes on with it,
  and Instabox's address gets another token, so its own gate stops that phone and it can't even wake the computer. The other phones came by
  the token before, so they need a new picture then (Phone.again).

  The computer at the other end may be somebody else's by now. What it says is a number, a name or one of a few words, each looked at: every
  sentence, page and line to run that the person gets is written here.
*/
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { BotServer, Phone, PhoneDoor, PhoneNoTailscale, PhoneReach, PhonesState } from "../../contracts/src/index.ts";
import { INSTABOX_HOME, PHONE_CODE_MS, PHONE_PATH, PHONES_MAX } from "../../contracts/src/index.ts";
import type { Instabox } from "./instabox/boxes.ts";
import { BoxError, readUpTo } from "./instabox/client.ts";
import { askLook } from "./phone/look.ts";
import { Lost, type Servers } from "./servers.ts";
import type { Store } from "./store.ts";
import { plainError, writePrivate } from "./telegram/private-file.ts";
import { ownAddress } from "./tunnel.ts";

export type PhonesOptions = {
  store: Store;
  servers: Servers;
  boxes?: () => Instabox | undefined;
  now?: () => number;
  log?: (line: string) => void;
  /** How an address is asked; a test's own, which stays on this Mac. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  waits?: Partial<Waits>;
};
type Waits = {
  /** How long a new address may take to lead there, and how long between two tries. */
  leadsMs: number;
  againMs: number;
  /** One try, and one call to the computer. */
  tryMs: number;
  callMs: number;
  /** How long changes of the bots gather before they are told. */
  gatherMs: number;
  /** How often what Instabox still has to do is tried again, as something is heard. */
  oweMs: number;
};
const WAITS: Waits = { leadsMs: 20_000, againMs: 1500, tryMs: 8000, callMs: 20_000, gatherMs: 1000, oweMs: 30_000 };
/** Tailscale's own commands take their time, the first Funnel most of all. */
const FUNNEL_MS = 90_000;

type Problem = NonNullable<PhonesState["problem"]>;
/** One way in: its origin, and for Instabox the token that opens it, the address with it for a browser, and which computer's port it is. */
type Way = { url: string; token?: string; open?: string; box?: string; port?: number };
type Kept = {
  v: 1;
  /** The way the last phone was added by. All of them stay open, for the phones that came by each. */
  reach?: PhoneReach;
  ways: Partial<Record<PhoneReach, Way>>;
  /** What forwards to the door there needs it on every address of that computer. */
  everywhere?: true;
  phones: Phone[];
  /**
    Phones that need a new picture, each with when it was last there as that began: it came in since once that is another time. "*": all
    there are, as the computer hasn't said yet which those are and when each was there last.
  */
  again?: Record<string, number>;
  /** What that computer couldn't be told yet, and Instabox: another token for its address. */
  owes?: { close?: true; remove?: string[]; anew?: true };
  /** PhonesState.dropped. */
  dropped?: string[];
};
/** Which servers of the list were asked, once as they came to it, for phones that somebody let in there before; and the addresses at Instabox of computers that were forgotten, which are still to go. */
type Book = { v: 1; met: Record<string, number>; gone: { box: string; port: number }[] };
const NONE = (): Kept => ({ v: 1, ways: {}, phones: [] });
const REACHES: PhoneReach[] = ["instabox", "tailscale", "own"];
const ID = /^s_[a-f0-9]{8,16}$/;
const OLD = /^Unknown method phone\.|phone's page isn't in the Liner Code/;
/** A tailnet's own name, and nothing with it. */
const TAILNET = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net\/?$/;
/** What the person is told where Tailscale there isn't ready, with the page or the line that mends it. */
const NO_TAILSCALE: Record<PhoneNoTailscale, (name: string) => Problem> = {
  missing: (name) => ({ why: "tailscale", message: `Tailscale isn't on ${name}. Install it there and sign in, then try again.`, link: "https://tailscale.com/download/linux", command: "curl -fsSL https://tailscale.com/install.sh | sh" }),
  out: (name) => ({ why: "tailscale", message: `Tailscale isn't running or signed in on ${name}. Sign in there, then try again.`, command: "sudo tailscale up" }),
  tailnet: () => ({ why: "funnel", message: "Your tailnet hasn't turned on HTTPS and Funnel yet. Tailscale's page turns both on in one step. Then try again.", link: "https://login.tailscale.com/f/funnel" }),
  taken: (name) => ({ why: "funnel", message: `Tailscale Funnel already serves something else on ${name}, so Liner Code leaves it alone. Use an address of your own instead.`, command: "tailscale funnel status" }),
  operator: (name) => ({ why: "funnel", message: `Tailscale on ${name} doesn't let Liner Code turn Funnel on. Run this line there once, then try again.`, command: "sudo tailscale set --operator=$USER" }),
  failed: (name) => ({ why: "funnel", message: `Tailscale Funnel didn't start on ${name}. Look there whether Tailscale works, then try again.`, command: "tailscale status" }),
};
class Stop extends Error {
  readonly problem: Problem;
  constructor(problem: Problem) {
    super(problem.message);
    this.problem = problem;
  }
}

export class Phones {
  protected o: PhonesOptions;
  private waits: Waits;
  private kept = new Map<string, Kept>();
  private turns = new Map<string, Promise<unknown>>();
  /** Computers something is done with now, and those a phone is being added to, which can take most of a minute: nobody waits behind that. */
  private busy = new Set<string>();
  private adding = new Set<string>();
  /** Servers whose line was up at the last look, and what each was last told of the bots elsewhere. */
  private up = new Set<string>();
  private told = new Map<string, string>();
  /** What is asked of Instabox about a computer's address, one after the other and apart from the rest: a phone that goes waits for nothing else. */
  private gates = new Map<string, Promise<unknown>>();
  private owedAt = 0;
  private kept_?: Book;
  private timer?: NodeJS.Timeout;
  private off?: () => void;

  constructor(o: PhonesOptions) {
    this.o = o;
    this.waits = { ...WAITS, ...o.waits };
  }

  start() {
    // Whoever never added a phone has no file here, and nothing is asked of anybody.
    for (const id of this.filed()) this.of(id);
    this.off = this.o.store.on((e) => {
      if (e.type === "servers") return this.looked();
      if ((e.type === "bot" || e.type === "bot.removed" || e.type === "settings") && this.used().length) this.soon();
    });
    this.looked();
  }
  stop() {
    this.off?.();
    this.off = undefined;
    clearTimeout(this.timer);
  }
  private log(line: string) {
    this.o.log?.(`[phones] ${line}`);
  }
  private now() {
    return (this.o.now ?? Date.now)();
  }

  /* ---------------------------------------------------------------- what is kept */

  private get dir() {
    return join(this.o.store.home, "servers");
  }
  private file(id: string) {
    if (!ID.test(id)) throw new Error("That server can't be named safely.");
    return join(this.dir, `${id}.phone.json`);
  }
  private filed(): string[] {
    return existsSync(this.dir) ? readdirSync(this.dir).flatMap((f) => (f.endsWith(".phone.json") && ID.test(f.slice(0, -11)) ? [f.slice(0, -11)] : [])) : [];
  }
  private of(id: string): Kept {
    const had = this.kept.get(id);
    if (had) return had;
    const k = NONE();
    this.kept.set(id, k);
    try {
      const file = this.file(id);
      if (!existsSync(file)) return k;
      const x = JSON.parse(readFileSync(file, "utf8")) as Partial<Kept>;
      for (const r of REACHES) {
        const w = x.ways?.[r];
        const u = ownAddress(w?.url);
        if (w && u) k.ways[r] = { url: u.origin, ...(typeof w.token === "string" ? { token: w.token } : {}), ...(typeof w.open === "string" ? { open: w.open } : {}), ...(typeof w.box === "string" ? { box: w.box } : {}), ...(typeof w.port === "number" ? { port: w.port } : {}) };
      }
      if (x.reach && REACHES.includes(x.reach)) k.reach = x.reach;
      if (x.everywhere === true) k.everywhere = true;
      k.phones = phonesOf(x.phones);
      if (x.owes) k.owes = { ...(x.owes.close === true ? { close: true } : {}), ...(x.owes.anew === true ? { anew: true } : {}), ...(Array.isArray(x.owes.remove) ? { remove: x.owes.remove.filter((s) => typeof s === "string") } : {}) };
      if (x.again && typeof x.again === "object") k.again = Object.fromEntries(Object.entries(x.again).filter(([, n]) => typeof n === "number"));
      if (Array.isArray(x.dropped)) k.dropped = x.dropped.filter((s) => typeof s === "string").slice(0, PHONES_MAX);
    } catch {
      // Damaged: its phones are read from the computer itself, and a token that is lost is made anew.
    }
    return k;
  }
  /** Those with a way in, a phone, or something they have to hear. */
  private used() {
    return [...this.kept].flatMap(([id, k]) => (Object.keys(k.ways).length || k.phones.length || k.owes || k.dropped ? [id] : []));
  }

  private get book(): Book {
    if (this.kept_) return this.kept_;
    const b: Book = { v: 1, met: {}, gone: [] };
    this.kept_ = b;
    try {
      const x = JSON.parse(readFileSync(join(this.dir, "phones.json"), "utf8")) as Partial<Book>;
      for (const [id, at] of Object.entries(x.met ?? {})) if (typeof at === "number") b.met[id] = at;
      for (const g of Array.isArray(x.gone) ? x.gone : []) if (g && typeof g.box === "string" && typeof g.port === "number") b.gone.push({ box: g.box, port: g.port });
    } catch {
      // None yet, or damaged: each computer of the list is asked once more.
    }
    return b;
  }
  private saveBook() {
    writePrivate(join(this.dir, "phones.json"), JSON.stringify(this.book), { folder: true, sync: true });
  }
  private save(id: string) {
    if (this.used().includes(id)) return writePrivate(this.file(id), JSON.stringify(this.of(id)), { folder: true, sync: true });
    this.told.delete(id);
    rmSync(this.file(id), { force: true });
  }

  /** One thing after the other for each computer. */
  private gate<T>(id: string, work: () => Promise<T>): Promise<T> {
    const p = (this.gates.get(id) ?? Promise.resolve()).then(work);
    this.gates.set(id, p.catch(() => {}));
    return p;
  }
  private inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
    const go = async () => {
      this.busy.add(id);
      try {
        return await work();
      } finally {
        this.busy.delete(id);
      }
    };
    const p = (this.turns.get(id) ?? Promise.resolve()).then(go);
    this.turns.set(id, p.catch(() => {}));
    return p;
  }

  /* ---------------------------------------------------------------- what is asked of it */

  private server(id: unknown) {
    const s = typeof id === "string" ? this.o.servers.list().servers.find((x) => x.id === id) : undefined;
    if (!s) throw new Error("That computer isn't in Liner Code's list any more.");
    return s;
  }
  /** Its computer at Instabox, where it is one. */
  private box(serverId: string) {
    return this.o.boxes?.()?.state().boxes.find((b) => b.serverId === serverId);
  }
  /** Asks that computer. What it says went wrong is for the log: the person gets this Mac's own words. */
  private async call(id: string, method: string, params: unknown = {}, ms = this.waits.callMs): Promise<unknown> {
    try {
      return await this.o.servers.rpcVia(id, method, params, ms);
    } catch (e) {
      const { name } = this.server(id);
      const said = e instanceof Error ? e.message : String(e);
      if (e instanceof Lost) throw new Stop({ why: "away", message: `${name} doesn't answer now. Try again in a moment.` });
      if (OLD.test(said)) throw new Stop({ why: "old", message: `Liner Code on ${name} is older than this one. Update it there first, then add your phone.` });
      this.log(`${name}, ${method}: ${JSON.stringify(said.slice(0, 200))}`);
      throw new Stop({ why: "other", message: `${name} didn't do that. Look whether Liner Code there is up to date, then try again.` });
    }
  }
  private async door(id: string, method: "phone.state" | "phone.open" | "phone.remove" | "phone.close", params: unknown = {}): Promise<PhoneDoor> {
    const d = (await this.call(id, method, params)) as Partial<PhoneDoor> | null;
    return { open: d?.open === true, phones: phonesOf(d?.phones), ...(Number.isInteger(d?.port) && d!.port! > 0 && d!.port! < 65_536 ? { port: d!.port } : {}), ...(typeof d?.look === "string" && d.look.length <= 200 ? { look: d.look } : {}) };
  }

  /** phones.state: from what is kept, and from the computer itself only over a line that is up. It wakes none and keeps none awake. */
  async state(p: { serverId: string }): Promise<PhonesState> {
    const s = this.server(p?.serverId);
    let problem: Problem | undefined;
    // While a phone is being added there, what is known answers.
    if (this.o.servers.connected(s.id)) problem = this.adding.has(s.id) ? undefined : await this.inTurn(s.id, async () => (await this.meet(s.id), await this.read(s.id))).catch((e: unknown) => this.said(e, s));
    else if (!this.o.servers.route(s.target)) problem = { why: "away", message: `${s.name} doesn't answer now.` };
    return this.view(s.id, problem);
  }
  private view(id: string, problem?: Problem): PhonesState {
    const s = this.server(id);
    const k = this.of(id);
    const way = k.reach && k.ways[k.reach];
    return { serverId: s.id, name: s.name, ...(k.reach ? { reach: k.reach } : {}), ...(way ? { url: `${way.url}${PHONE_PATH}/` } : {}), phones: k.phones.map((p) => ({ ...p, ...(k.again && (Object.hasOwn(k.again, p.id) || Object.hasOwn(k.again, "*")) ? { again: true as const } : {}) })), ...(problem ? { problem } : {}), ...(k.dropped?.length ? { dropped: [...k.dropped] } : {}) };
  }
  /** Its phones as the computer has them, once it was told what it is owed. */
  private async read(id: string): Promise<undefined> {
    await this.owed(id);
    const door = await this.door(id, "phone.state");
    this.heard(id, door);
    // The last one was taken away, or a picture ran out with nobody added: its address leads to nothing, so it goes too.
    if (!door.open && !door.phones.length && Object.keys(this.of(id).ways).length) await this.unlead(id);
    return undefined;
  }
  private heard(id: string, door: PhoneDoor) {
    const k = this.of(id);
    const was = JSON.stringify([k.phones, k.again]);
    // One that is on its way out is out here already, whatever that computer has heard of it.
    k.phones = k.owes?.close ? [] : door.phones.filter((p) => !k.owes?.remove?.includes(p.id));
    if (k.again && Object.hasOwn(k.again, "*")) k.again = Object.fromEntries(k.phones.map((p) => [p.id, p.seenAt ?? 0]));
    else for (const [phone, at] of Object.entries(k.again ?? {})) if (!k.phones.some((p) => p.id === phone && (p.seenAt ?? 0) <= at)) delete k.again![phone];
    if (k.again && !Object.keys(k.again).length) delete k.again;
    if (JSON.stringify([k.phones, k.again]) !== was) this.save(id);
  }
  /**
    A computer that is new to the list is asked once whether somebody lets phones in there. This Mac let none in, so whoever did, it was
    before: this Mac itself, which forgot it while it was away, or another. They would go on seeing the bots that go there now, so they are
    let go of, and the person is told their names (PhonesState.dropped).
  */
  private async meet(id: string) {
    const s = this.server(id);
    const { book } = this;
    if (book.met[id] === s.addedAt) return;
    let door: PhoneDoor;
    try {
      door = await this.door(id, "phone.state");
    } catch (e) {
      // One from before phones lets none in. It is asked again once it is a newer one.
      if (e instanceof Stop && e.problem.why === "old") return;
      throw e;
    }
    if (door.phones.length) {
      await this.door(id, "phone.close");
      this.of(id).dropped = door.phones.map((p) => p.name);
      this.save(id);
    }
    book.met[id] = s.addedAt;
    this.saveBook();
  }

  /** What went wrong, as the problem it is. */
  private said(e: unknown, { id }: { id: string }): Problem {
    if (e instanceof Stop) return e.problem;
    const words = plainError(e, "That didn't work. Try again.");
    if (e instanceof BoxError) return e.kind === "limit" ? { why: "plan", message: words, link: INSTABOX_HOME } : { why: e.kind === "busy" ? "away" : "other", message: words };
    return { why: this.o.servers.connected(id) ? "other" : "away", message: words };
  }

  /* ---------------------------------------------------------------- adding one */

  add(p: { serverId: string; reach?: PhoneReach; url?: string }): Promise<{ link: string; until: number } | { problem: Problem }> {
    const s = this.server(p?.serverId);
    return this.inTurn(s.id, async () => {
      this.adding.add(s.id);
      try {
        await this.wake(s.id);
        await this.meet(s.id);
        await this.owed(s.id);
        const k = this.of(s.id);
        const box = this.box(s.id);
        const now = await this.door(s.id, "phone.state");
        this.heard(s.id, now);
        delete k.dropped;
        if (now.phones.length >= PHONES_MAX) throw new Stop({ why: "other", message: `${PHONES_MAX} phones are added already. Take one away first.` });
        const reach = p.reach ?? k.reach ?? (box ? "instabox" : "tailscale");
        if (!REACHES.includes(reach) || (reach === "instabox" && !box)) throw new Error("That isn't a way to this computer.");
        if (reach === "instabox") await this.byInstabox(s.id, box!.id, s.name);
        else if (reach === "tailscale") await this.byTailscale(s.id, s.name);
        else await this.byOwn(s.id, p.url, s.name);
        k.reach = reach;
        this.save(s.id);
        await this.tellOthers(s.id, true);
        // Ten minutes by this Mac's own clock, from before it was asked for: what that computer says of the time is its own.
        const until = this.now() + PHONE_CODE_MS;
        const { code } = ((await this.call(s.id, "phone.code")) ?? {}) as { code?: unknown };
        if (typeof code !== "string" || !/^[\w-]{16,200}$/.test(code)) throw new Error(`${s.name} gave no code. Try again.`);
        // Read here and not before: a phone taken away meanwhile made Instabox's way in anew.
        const way = k.ways[reach];
        if (!way) throw new Stop({ why: "address", message: `The way in to ${s.name} was just closed. Try again.` });
        // What is behind # stays in the phone's browser: no server between sees the code, and the name is for the page to greet with.
        const link = new URL(way.open ?? way.url);
        link.pathname = `${PHONE_PATH}/`;
        link.hash = `c=${code}&n=${encodeURIComponent(s.name)}`;
        return { link: link.href, until };
      } catch (e) {
        return { problem: this.said(e, s) };
      } finally {
        this.adding.delete(s.id);
      }
    });
  }
  /** The person's press: one that sleeps is woken for it, and one that doesn't answer is said to. */
  private async wake(id: string) {
    const s = this.server(id);
    const route = this.o.servers.route(s.target);
    if (route) {
      try {
        await route.wake(s.target);
      } catch (e) {
        throw new Stop({ why: "away", message: plainError(e, `${s.name} couldn't be woken. Try again in a moment.`) });
      }
    }
    if (!this.o.servers.connected(id)) throw new Stop({ why: "away", message: `${s.name} doesn't answer now. Try again in a moment.` });
  }
  /** The door there open, for every address there is and `more`. */
  private open(id: string, more?: string) {
    const k = this.of(id);
    const hosts = [...new Set([...Object.values(k.ways).map((w) => w.url), ...(more ? [more] : [])].map((u) => new URL(u).host))];
    return this.door(id, "phone.open", { hosts, ...(k.everywhere ? { everywhere: true } : {}) });
  }

  /**
    Instabox's address for the door's port, private, and its token kept as soon as it is said, which it is once. `anew`: with another token,
    so whoever came by the one before is stopped at the gate: every phone there needs a new picture.
  */
  private lead(id: string, box: string, port: number, anew = false): Promise<void> {
    return this.gate(id, async () => {
      const client = this.o.boxes?.()?.client;
      if (!client) throw new Error("Instabox isn't available here.");
      const k = this.of(id);
      const was = k.ways.instabox;
      const as = { name: "Liner Code, for your phone" };
      // Wanted again: it isn't to go any more.
      if (this.book.gone.some((g) => g.box === box && g.port === port)) {
        this.book.gone = this.book.gone.filter((g) => g.box !== box || g.port !== port);
        this.saveBook();
      }
      let got = await client.publish(box, port, { ...as, ...(anew ? { anew } : {}) });
      const kept = !got.token && was?.url === got.url && was.token && was.open ? { token: was.token, open: was.open } : undefined;
      // Only a token that was lost here is made anew where nobody asked for that.
      if (!got.token && (anew || !kept)) got = await client.publish(box, port, { ...as, anew: true });
      if (!got.token && !kept) throw new BoxError("other", "Instabox gave no way in to that address. Try again in a few minutes.");
      k.ways.instabox = { url: got.url, box, port, ...(got.token ? { token: got.token, open: got.open } : kept) };
      if (got.token && (was || k.phones.length)) k.again = { "*": 0 };
      if (k.owes?.anew) delete k.owes.anew;
      if (k.owes && !Object.keys(k.owes).length) delete k.owes;
      this.save(id);
      // One it had on another port leads to nothing now.
      if (was?.port && was.box && was.port !== port) await client.unpublish(was.box, was.port).catch(() => {});
    });
  }

  private async byInstabox(id: string, box: string, name: string) {
    const k = this.of(id);
    const { port } = await this.open(id);
    if (!port) throw new Error(`${name} didn't open a way in. Try again.`);
    await this.lead(id, box, port);
    const way = () => k.ways.instabox;
    const door = await this.open(id);
    // When each was last there, before anybody can have a new picture.
    this.heard(id, door);
    if (await this.leads(way, door.look)) return;
    // Its documents don't say whether what forwards comes from that computer itself. Only where loopback wasn't enough is it opened wider.
    if (!k.everywhere) {
      k.everywhere = true;
      const wide = await this.open(id);
      if (await this.leads(way, wide.look)) return this.save(id);
      delete k.everywhere;
      await this.open(id);
    }
    throw new Stop({ why: "address", message: `Instabox's address doesn't lead to ${name} yet. Try again in a minute.` });
  }

  private async byTailscale(id: string, name: string) {
    await this.open(id);
    const got = (await this.call(id, "phone.tailscale", { on: true }, FUNNEL_MS)) as { url?: unknown; no?: unknown } | null;
    if (typeof got?.url !== "string") throw new Stop((typeof got?.no === "string" && Object.hasOwn(NO_TAILSCALE, got.no) ? NO_TAILSCALE[got.no as PhoneNoTailscale] : NO_TAILSCALE.failed)(name));
    // The picture opens it and this Mac asks it, so it is a tailnet's own name or it is nothing.
    if (!TAILNET.test(got.url)) throw new Stop(NO_TAILSCALE.failed(name));
    const way: Way = { url: new URL(got.url).origin };
    this.of(id).ways.tailscale = way;
    this.save(id);
    const { look } = await this.open(id);
    const no = await this.leads(() => way, look, true);
    if (no === true) return;
    throw new Stop({ why: "address", message: no === "dns" ? "The address Tailscale gave can't be found yet. A new one can take a few minutes. Then try again." : `The address Tailscale gave doesn't lead to ${name} yet. Try again in a minute.` });
  }

  private async byOwn(id: string, url: string | undefined, name: string) {
    const k = this.of(id);
    const u = ownAddress(url ?? k.ways.own?.url);
    if (!u || (u.pathname !== "/" && u.pathname !== `${PHONE_PATH}/` && u.pathname !== PHONE_PATH) || u.search || u.hash) throw new Stop({ why: "address", message: "Type an https address of your own with nothing after its name, like https://bots.example.com." });
    const { look, port } = await this.open(id, u.origin);
    const way: Way = { url: u.origin };
    const no = await this.leads(() => way, look, true);
    if (no === true) {
      k.ways.own = way;
      return this.save(id);
    }
    // One that doesn't lead there isn't an address the door answers to.
    await this.open(id);
    const to = `http://127.0.0.1:${port ?? ""}`;
    throw new Stop({ why: "address", message: no === "dns" ? `${u.host} can't be found. Look at its name, or wait until it is known everywhere.` : no === "none" ? `Nothing answers at ${u.host}. Forward it to ${to} on ${name}, then try again.` : `${u.host} answers, but not as Liner Code on ${name} does. Forward it to ${to} there, then try again.` });
  }

  /** Whether an address leads to that very door. A new one takes a while, so it is tried for some seconds. `why`: says what was the matter instead. */
  private leads(way: () => Way | undefined, look: string | undefined): Promise<boolean>;
  private leads(way: () => Way | undefined, look: string | undefined, why: true): Promise<true | "dns" | "none" | "other">;
  private async leads(way: () => Way | undefined, look: string | undefined, why?: true): Promise<boolean | "dns" | "none" | "other"> {
    const end = Date.now() + this.waits.leadsMs;
    for (let last: "dns" | "none" | "other" = "none"; ; ) {
      const to = way();
      const r = look && to ? await this.asks(to, look) : "none";
      if (r === true) return true;
      last = r;
      if (Date.now() + this.waits.againMs > end) return why ? last : false;
      await new Promise((ok) => setTimeout(ok, this.waits.againMs));
    }
  }
  private async asks(way: Way, look: string): Promise<true | "dns" | "none" | "other"> {
    const { path, answer } = askLook(look);
    try {
      const get = this.o.fetch ?? ((url: string, init: RequestInit) => fetch(url, init));
      const r = await get(`${way.url}${path}`, { redirect: "manual", headers: way.token ? { authorization: `Bearer ${way.token}` } : {}, signal: AbortSignal.timeout(this.waits.tryMs) });
      const said = await readUpTo(r, 4096).catch(() => "");
      return r.status === 200 && said === answer ? true : [502, 503, 504, 530].includes(r.status) ? "none" : "other";
    } catch (e) {
      const code = (e as { cause?: { code?: string } }).cause?.code;
      return code === "ENOTFOUND" || code === "EAI_AGAIN" ? "dns" : "none";
    }
  }

  /* ---------------------------------------------------------------- taking away */

  /** Out here at once, and there by whatever is quicker: past the line of what goes on with that computer, and at Instabox by its own gate too. */
  async remove(p: { serverId: string; id: string }): Promise<PhonesState> {
    const s = this.server(p?.serverId);
    const k = this.of(s.id);
    if (typeof p.id !== "string" || !p.id || p.id.length > 100) throw new Error("That phone isn't added there.");
    const phone = k.phones.find((x) => x.id === p.id);
    // Owed from here on, whatever happens to this press: a phone that was lost must not stay in because a line went.
    k.owes = { ...k.owes, remove: [...new Set([...(k.owes?.remove ?? []), p.id])] };
    k.phones = k.phones.filter((x) => x.id !== p.id);
    if (k.again) delete k.again[p.id];
    if (k.ways.instabox) k.owes.anew = true;
    this.save(s.id);
    return this.goes(s, async () => {
      const w = k.ways.instabox;
      if (!w?.box || !w.port) return false;
      const only = Object.keys(k.ways).length === 1;
      await this.lead(s.id, w.box, w.port, true);
      return only;
    }, (why) => (why ? `${s.name} doesn't answer now. ${phone?.name ?? "That phone"} is taken away as soon as it does.` : undefined));
  }

  /** The way in is shut and every phone forgotten. At Instabox the address itself goes at once, so a computer that sleeps needn't wake for it. */
  async close(p: { serverId: string }): Promise<PhonesState> {
    const s = this.server(p?.serverId);
    // Nobody was ever let in there, so there is nothing to shut and nobody to tell.
    if (!this.used().includes(s.id)) return this.view(s.id);
    const k = this.of(s.id);
    k.owes = { close: true };
    k.phones = [];
    delete k.again;
    delete k.dropped;
    this.save(s.id);
    const only = Object.keys(k.ways).every((r) => r === "instabox");
    return this.goes(s, () => this.unlead(s.id).then(() => only), (why) => (why ? `${s.name} doesn't answer now. It lets no phone in any more as soon as it does.` : undefined));
  }

  /**
    What is owed there done now, both ways at once and in no line: `cut` stops it at Instabox's gate, and says whether that is the only way
    in. Only where neither worked is a computer that sleeps woken for it; and one that can't be reached at all is told later, which is said.
  */
  private async goes(s: BotServer, cut: () => Promise<boolean>, away: (why: true) => string | undefined): Promise<PhonesState> {
    const failed = (what: string) => (e: unknown) => (this.log(`${s.name}: ${what}: ${e instanceof Error ? e.message : String(e)}`), false);
    const [told, stopped] = await Promise.all([this.o.servers.connected(s.id) ? this.owed(s.id).then(() => true, failed("it wasn't told")) : false, cut().catch(failed("Instabox's gate wasn't shut"))]);
    try {
      if (!told && !stopped) {
        await this.wake(s.id);
        await this.owed(s.id);
      }
      // The rest is only what it has to say now. While a phone is being added there, that reads it.
      if (this.o.servers.connected(s.id) && !this.adding.has(s.id))
        await this.inTurn(s.id, async () => {
          await this.read(s.id);
          // Nobody is left, by its own word: what is still open there is a picture whose address is over.
          if (this.of(s.id).phones.length || !Object.keys(this.of(s.id).ways).length) return;
          await this.door(s.id, "phone.close");
          await this.unlead(s.id);
        });
      return this.view(s.id);
    } catch (e) {
      if (told || stopped) return this.view(s.id);
      const { why, message } = this.said(e, s);
      return this.view(s.id, { why, message: (why === "away" ? away(true) : undefined) ?? message });
    }
  }

  /** The addresses there go, where they are ours to take away. */
  private unlead(id: string): Promise<void> {
    return this.gate(id, async () => {
      const k = this.of(id);
      const w = k.ways.instabox;
      if (w?.box && w.port) await this.o.boxes?.()?.client.unpublish(w.box, w.port);
      k.ways = {};
      delete k.reach;
      delete k.everywhere;
      delete k.again;
      if (k.owes?.anew) delete k.owes.anew;
      if (k.owes && !Object.keys(k.owes).length) delete k.owes;
      this.save(id);
    });
  }

  /** Tells a computer that answers what it couldn't be told before. Each thing is owed until it heard it, whatever is asked of it meanwhile. */
  private async owed(id: string) {
    const k = this.of(id);
    const done = (is: (o: NonNullable<Kept["owes"]>) => void) => {
      if (!k.owes) return;
      is(k.owes);
      if (!k.owes.remove?.length) delete k.owes.remove;
      if (!Object.keys(k.owes).length) delete k.owes;
      this.save(id);
    };
    // An engine there from before phones has none to let in.
    const tell = (method: "phone.close" | "phone.remove", p: unknown) => this.door(id, method, p).then(() => {}, (e: unknown) => {
      if (!(e instanceof Stop) || e.problem.why !== "old") throw e;
    });
    if (k.owes?.close) {
      await tell("phone.close", {});
      done((o) => delete o.close);
    }
    for (const phone of [...(k.owes?.remove ?? [])]) {
      await tell("phone.remove", { id: phone });
      done((o) => (o.remove = o.remove?.filter((x) => x !== phone)));
    }
  }

  /* ---------------------------------------------------------------- what they hear of this Mac */

  /** The servers' list or a line of theirs changed. */
  private looked() {
    const { servers } = this.o.servers.list();
    for (const id of new Set([...this.used(), ...Object.keys(this.book.met)])) if (!servers.some((s) => s.id === id)) this.forgotten(id);
    for (const s of servers) {
      const up = this.o.servers.connected(s.id);
      if (!up) this.up.delete(s.id);
      // Once for each time its line comes up; and as often as it is heard from while it hasn't heard something yet.
      const owes = this.kept.get(s.id)?.owes;
      if (!up || (this.up.has(s.id) && !((owes?.close || owes?.remove?.length) && !this.busy.has(s.id)))) continue;
      this.up.add(s.id);
      this.told.delete(s.id);
      // One that was asked already, and where nobody ever added a phone, is asked nothing more.
      if (this.book.met[s.id] === s.addedAt && !this.used().includes(s.id)) continue;
      void this.inTurn(s.id, async () => {
        await this.meet(s.id);
        if (!this.used().includes(s.id)) return;
        await this.read(s.id);
        await this.tellOthers(s.id);
      }).catch((e: unknown) => this.log(`${s.name}: ${e instanceof Error ? e.message : String(e)}`));
    }
    void this.gatesOwed();
  }
  /** What Instabox couldn't be told: an address that was to go, or to have another token. It needs no computer that is awake. */
  private async gatesOwed() {
    const anew = this.used().filter((id) => this.of(id).owes?.anew);
    if ((!this.book.gone.length && !anew.length) || Date.now() - this.owedAt < this.waits.oweMs) return;
    this.owedAt = Date.now();
    const client = this.o.boxes?.()?.client;
    for (const g of client ? [...this.book.gone] : [])
      try {
        await client!.unpublish(g.box, g.port);
        this.book.gone = this.book.gone.filter((x) => x !== g);
        this.saveBook();
      } catch {
        // Tried again as something is heard next.
      }
    for (const id of anew) {
      const w = this.of(id).ways.instabox;
      if (w?.box && w.port) await this.lead(id, w.box, w.port, true).catch(() => {});
    }
  }
  /**
    A server that is in the list no more. Its address at Instabox goes. A door that couldn't be told lets its phones in until the computer is
    added again (meet), which Forget says.
  */
  private forgotten(id: string) {
    const w = this.of(id).ways.instabox;
    if (w?.box && w.port) (this.book.gone.push({ box: w.box, port: w.port }), (this.owedAt = 0));
    delete this.book.met[id];
    this.saveBook();
    this.kept.delete(id);
    this.told.delete(id);
    this.up.delete(id);
    rmSync(this.file(id), { force: true });
  }

  private soon() {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      for (const id of this.used()) if (this.o.servers.connected(id)) void this.inTurn(id, () => this.tellOthers(id)).catch((e: unknown) => this.log(e instanceof Error ? e.message : String(e)));
    }, this.waits.gatherMs);
    this.timer.unref?.();
  }
  /** The person's bots that live elsewhere, by name and face, for a computer that has a phone; only when they are others than it heard of. */
  private async tellOthers(id: string, first = false) {
    if (!first && !this.of(id).phones.length) return;
    const { store } = this.o;
    const bots = store.bots.filter((b) => !b.retired && !b.hidden && b.lives?.on !== id).map((b) => ({ id: b.id, name: b.name, face: { shape: b.face.shape, tint: b.face.tint } }));
    const say = { bots, language: store.settings.language ?? ("en" as const), computer: this.server(id).name };
    const is = JSON.stringify(say);
    if (this.told.get(id) === is) return;
    await this.call(id, "phone.others", say);
    this.told.set(id, is);
  }
}

/** Phones as another computer says them, each part looked at. */
const phonesOf = (x: unknown): Phone[] =>
  (Array.isArray(x) ? x : []).slice(0, PHONES_MAX).flatMap((p: Partial<Phone> | null) => (p && typeof p.id === "string" && /^[\w-]{1,80}$/.test(p.id) && typeof p.name === "string" && typeof p.addedAt === "number" ? [{ id: p.id, name: p.name.replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, 60), addedAt: p.addedAt, ...(typeof p.seenAt === "number" ? { seenAt: p.seenAt } : {}) }] : []));
