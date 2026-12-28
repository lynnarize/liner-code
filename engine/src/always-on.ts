/*
  Always on, on this Mac (contracts/src/always-on.ts): keeps the person's bots on a computer of theirs that stays awake, moving each
  there by itself once there is one, by the moves servers.ts drives. Never made in a server's own engine.

  Nothing goes before the person was told (BotServer.told), and a bot goes only where it loses nothing: what would be missing there keeps
  it here, with one sentence why. Bots go one at a time, and never while any other move goes. The move is the person's own in every rule
  (Servers.bySelf); this only says when. What the person does by hand wins: one they switch off, bring back or keep here stays (Bot.staysHere),
  and that is written down here as well (`off`), since the bot's record is made anew from what another computer gives as it comes back.

  Looking costs little. What tells of a change (a bot, a server's facts, the Instabox plan, a setting, a move's end) has it looked at again;
  time alone does so only for a bot that waits for a quiet moment or for a computer that doesn't answer, about once a minute, and about once
  an hour for what nobody tells of (a project given a remote). A bot that isn't quiet is told from this Mac alone, so no computer is asked or
  woken for one that can't go. With no server in the list nothing is asked, timed or told at all. A move that failed is tried again after 1, 5,
  15 and 60 minutes, then hourly, or once something changed that bears on it.

  A computer at Instabox is woken for a bot only on a paid plan, and never one the person let sleep (Instabox.rouse). Each time costs them, so
  while it sleeps a bot is judged by what it last said (Servers.glance), one it said no to waits until it is awake for something else or something
  changed, and after a few failed tries so does any.

  Messages written to a bot on its way are kept here (`held`), in files only this account can read, and sent in order once it has arrived, or
  here if the move failed. Each is marked before it leaves, so one whose answer was lost, or that this engine stopped in the middle of, is
  shown as not sent and never goes twice by itself.
*/
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { AddonInfo, AlwaysOn, AlwaysOnBot, AlwaysOnLacks, AlwaysOnPlan, AlwaysOnWait, AppsStatus, Bot, BotRoutine, BotServer, EngineEvent, MovePlan, MoveState, Project } from "../../contracts/src/index.ts";
import type { Bots } from "./bots.ts";
import type { Instabox } from "./instabox/boxes.ts";
import { Lost, type Servers } from "./servers.ts";
import { DRAINING } from "./server-mode.ts";
import type { Store } from "./store.ts";
import { plainError, writePrivate } from "./telegram/private-file.ts";
import { VERSION } from "./version.ts";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** How often a day a sleeping computer is woken for one bot by itself, whatever changed meanwhile: each time costs the person. Their own press isn't counted. */
export const WAKES_DAY = 4;
/** The most messages kept for one bot on its way. */
export const HELD_MAX = 20;
/** `quietMs`: how long after the person's last message, or the bot's last turn, it may go. `lookMs`: how often a wait that passes is looked at. `hourMs`: one that nobody tells of. `againMs`: after a move that failed, in turn. */
export type AlwaysOnWaits = { quietMs: number; lookMs: number; hourMs: number; againMs: number[]; soonMs: number };
const WAITS: AlwaysOnWaits = { quietMs: 30_000, lookMs: MINUTE_MS, hourMs: 60 * MINUTE_MS, againMs: [1, 5, 15, 60].map((m) => m * MINUTE_MS), soonMs: 50 };

export type AlwaysOnOptions = { store: Store; servers: Servers; bots: Bots; boxes?: () => Instabox | undefined; now?: () => number; log?: (line: string) => void; waits?: Partial<AlwaysOnWaits> };

type Tool = NonNullable<AlwaysOnBot["tool"]>;
/** Why a bot doesn't go now. */
type Against = { wait: AlwaysOnWait; why: string; tool?: Tool };
/** The same as it is kept while the engine runs: not looked at again before `until`. */
type Wait = Against & { until: number };
type Held = { id: string; botId: string; text: string; at: number; /** Its files are in a file of their own (fileOf). */ files?: true; /** On its way: whether it arrived isn't known until it is answered. */ going?: true; failed?: string };
/**
  `no`: what a bot's computer said against it itself, which holds until something that bears on it changed, also over a restart and while the bot is
  busy. `woken`: when a computer was woken for a bot by itself in the last day, and it still isn't there.
  `home`: the computer bots went to by themselves, which stays the one. `off`: switched off, by hand, wherever the bot is now. `asked`: the person pressed Keep on for them, so they go whatever Settings says, and their arrival is no news.
*/
type Kept = { v: 1; home?: string; went?: AlwaysOn["went"]; held: Held[]; tries: Record<string, { n: number; until: number; wait: AlwaysOnWait; why: string }>; no: Record<string, Against>; woken: Record<string, number[]>; off: string[]; asked: string[] };
/** The computer bots live on, as it stands. */
type Home = { s?: BotServer; box?: NonNullable<ReturnType<Instabox["home"]>>; lacks?: AlwaysOnLacks };

/** The events that may change something here. Every other one, the pieces of an answer above all, is let by at once. */
const HEARD = new Set<EngineEvent["type"]>(["server.move", "servers", "instabox", "settings", "keys", "addons", "apps", "project", "bot", "bot.removed", "bot.routine", "bot.routine.removed", "bot.wait", "bots.pause"]);

const words = (e: unknown) => plainError(e, "That didn't work.").split("\n")[0].slice(0, 300);
const listed = (l: readonly string[]) => (l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);

/** The first sentence of a refusal, which says why; what follows it says what to press in the Move pop-up. A full stop in a name, or inside “…”, ends none. */
export function firstSentence(text: string, names: readonly string[] = []): string {
  let quoted = 0;
  for (let i = 0; i < text.length; i++) {
    const name = names.find((n) => n && text.startsWith(n, i));
    if (name) {
      i += name.length - 1;
      continue;
    }
    if (text[i] === "“") quoted++;
    else if (text[i] === "”") quoted = Math.max(0, quoted - 1);
    else if (!quoted && /[.!?]/.test(text[i]) && /^\s+\S/.test(text.slice(i + 1))) return text.slice(0, i + 1);
  }
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

export class AlwaysOnKeeper {
  private o: AlwaysOnOptions;
  private now: () => number;
  private w: AlwaysOnWaits;
  private file: string;
  private folder: string;
  private data: Kept;
  private waits = new Map<string, Wait>();
  /** When the person pressed the switch of a bot that isn't where it is to be yet: as their own press it wakes the computer once, also one they let sleep. */
  private pressed = new Map<string, number>();
  private sending = new Set<string>();
  /** Computers a held message woke, or tried to: when it may again, and how often it failed. */
  private woke = new Map<string, { n: number; until: number }>();
  private unhear?: () => void;
  private timer?: NodeJS.Timeout;
  private timerAt = Infinity;
  private looking?: Promise<void>;
  private again = false;
  /** How often something changed that bears on a bot's going, and how often it had as the look at one began: what changed meanwhile isn't slept through. */
  private stirs = 0;
  private began = 0;
  private running = false;
  private told?: string;
  /** The app was last told that there is no computer, or was never told a thing. */
  private none = true;
  /** What was last known of what bears on a bot's going: its own record, the home, the settings. */
  private known = { bots: new Map<string, string>(), names: "", routines: new Map<string, string>(), lists: new Map<string, string>(), able: new Set<string>(), up: false, box: "", settings: "" };
  /** Since when nobody lists a bot that something is kept for here. */
  private unseen = new Map<string, number>();

  constructor(o: AlwaysOnOptions) {
    this.o = o;
    this.now = o.now ?? Date.now;
    this.w = { ...WAITS, ...o.waits };
    this.file = join(o.store.home, "always-on.json");
    this.folder = join(o.store.home, "always-on");
    this.data = this.read();
    o.servers.byHand = (ids, want) => this.byHand(ids, want);
  }

  private log(line: string) {
    (this.o.log ?? ((l: string) => console.error(l)))(`[always on] ${line}`);
  }

  /* ---------------------------------------------------------------- what is kept */

  private read(): Kept {
    let j: Partial<Kept> = {};
    try {
      j = JSON.parse(readFileSync(this.file, "utf8")) as Partial<Kept>;
    } catch {
      // none yet
    }
    const ids = (x: unknown) => (Array.isArray(x) ? x.filter((i): i is string => typeof i === "string") : []);
    const held = (Array.isArray(j.held) ? j.held : []).filter((h) => h && typeof h.id === "string" && /^hm_[a-f0-9]{12}$/.test(h.id) && typeof h.botId === "string" && typeof h.text === "string");
    return { v: 1, ...(typeof j.home === "string" ? { home: j.home } : {}), ...(j.went && Array.isArray(j.went.bots) ? { went: j.went } : {}), held, tries: j.tries && typeof j.tries === "object" ? j.tries : {}, no: j.no && typeof j.no === "object" ? j.no : {}, woken: j.woken && typeof j.woken === "object" ? j.woken : {}, off: ids(j.off), asked: ids(j.asked) };
  }
  private save() {
    writePrivate(this.file, `${JSON.stringify(this.data, null, 2)}\n`, { sync: true });
  }
  /** Saved where nobody waits to hear that it couldn't be. */
  private keep(): boolean {
    try {
      this.save();
      return true;
    } catch (e) {
      this.log(words(e));
      return false;
    }
  }
  private fileOf(id: string) {
    return join(this.folder, `${id}.json`);
  }

  /* ---------------------------------------------------------------- start, stop, and what is heard */

  start() {
    if (this.running) return;
    this.running = true;
    let changed = false;
    for (const h of this.data.held)
      if (h.going) {
        delete h.going;
        h.failed = "Liner Code stopped while this was on its way, so it may have arrived.";
        changed = true;
      }
    // Files of a message that went or was taken out as the engine stopped.
    if (existsSync(this.folder)) for (const f of readdirSync(this.folder)) if (!this.data.held.some((h) => f === `${h.id}.json`)) rmSync(join(this.folder, f), { force: true });
    const off = this.o.store.bots.filter((b) => b.staysHere && !b.retired && !this.data.off.includes(b.id)).map((b) => b.id);
    if (off.length) (this.data.off.push(...off), (changed = true));
    if (changed) this.keep();
    for (const id of this.data.off) this.mark(id);
    this.unhear = this.o.store.on((e) => this.hears(e));
    if (!this.servers().length) return;
    // As it was when this engine stopped, so none of it is news: a move that failed then still waits its time.
    for (const b of this.o.store.bots) this.known.bots.set(b.id, this.printOf(b));
    this.known.names = this.namesNow();
    for (const r of this.o.store.botRoutines) this.known.routines.set(r.id, this.printOfRoutine(r));
    for (const p of this.o.store.projects) this.known.lists.set(`project ${p.id}`, this.printOfProject(p));
    const { addons, apps } = this.o.bots.move.usable();
    if (addons) this.known.lists.set("addons", this.printOfAddons(addons));
    this.known.lists.set("apps", this.printOfApps(apps));
    this.learn(true);
    this.tell();
    for (const id of new Set(this.data.held.map((h) => h.botId))) void this.deliver(id);
    this.soon();
  }
  stop() {
    this.running = false;
    this.unhear?.();
    clearTimeout(this.timer);
    this.timerAt = Infinity;
  }

  private servers(): BotServer[] {
    return this.o.servers.list().servers;
  }

  private hears(e: EngineEvent) {
    if (!HEARD.has(e.type) || !this.running) return;
    // Nowhere to go and nothing that waits: said once, as the last computer went, and then nothing is worked out for whatever a bot does.
    if (this.none && !this.data.held.length && !this.servers().length) return;
    switch (e.type) {
      case "server.move":
        this.moved(e.move);
        break;
      case "bot": {
        const b = e.bot;
        if (this.data.off.includes(b.id) && !b.retired) this.mark(b.id);
        if (b.retired) this.gone(b.id);
        const is = this.printOf(b);
        if (this.known.bots.get(b.id) !== is) (this.known.bots.set(b.id, is), this.stir((id) => id === b.id));
        // Another's name may be what kept one, too: two of one name can't live on one computer.
        const names = this.namesNow();
        if (this.known.names !== names) ((this.known.names = names), this.stir((id, w) => w?.wait === "cant" && !this.data.tries[id]));
        break;
      }
      case "bot.removed":
        this.gone(e.id);
        break;
      case "bot.routine": {
        // Each run writes its next time on it: only what bears on the bot's going counts, or a stuck bot would be tried anew at every run.
        const is = this.printOfRoutine(e.routine);
        if (this.known.routines.get(e.routine.id) !== is) (this.known.routines.set(e.routine.id, is), this.stir((id) => id === e.routine.botId));
        break;
      }
      case "bot.routine.removed":
        if (this.known.routines.delete(e.id)) this.stir();
        break;
      case "bot.wait":
        this.stir((id) => id === e.wait.botId);
        break;
      case "bots.pause":
        for (const w of this.waits.values()) if (w.wait === "quiet") w.until = 0;
        break;
      // Told also where nothing of it changed, as a page of theirs is opened.
      case "keys":
        this.news("keys", JSON.stringify([...e.keys].sort()));
        break;
      case "addons":
        this.news("addons", this.printOfAddons(e));
        break;
      case "apps":
        this.news("apps", this.printOfApps(e.status));
        break;
      case "project":
        this.news(`project ${e.project.id}`, this.printOfProject(e.project));
        break;
      case "servers":
      case "instabox":
      case "settings":
        this.learn();
        break;
      default:
    }
    if (e.type === "servers" || e.type === "instabox" || e.type === "server.move" || e.type === "bot") for (const id of new Set(this.data.held.filter((h) => !h.failed).map((h) => h.botId))) void this.deliver(id);
    this.tell();
    this.soon();
  }

  /** Something that is told whole each time: looked at again only where it isn't as it was. */
  private news(what: string, print: string) {
    if (this.known.lists.get(what) === print) return;
    this.known.lists.set(what, print);
    this.stir();
  }
  private printOfAddons(a: { off: boolean; addons: AddonInfo[] }) {
    return JSON.stringify([a.off, ...a.addons.map((x) => [x.id, x.enabled, x.removed !== undefined])]);
  }
  private printOfApps(a: AppsStatus) {
    return JSON.stringify([a.account, a.how, a.apps.map((x) => x.slug).sort()]);
  }
  private printOfProject(p: Project) {
    return JSON.stringify([p.path, p.missing]);
  }
  private namesNow() {
    return JSON.stringify(this.o.store.bots.filter((b) => !b.retired).map((b) => b.name).sort());
  }
  private printOfRoutine(r: BotRoutine) {
    return JSON.stringify([r.botId, r.on, Boolean(r.stopped), r.when.kind === "check", r.projectId]);
  }
  /** What of a bot's record bears on whether it can go: where it is, and what a turn or a move writes there, isn't among it. */
  private printOf(b: Bot) {
    return JSON.stringify([b.name, b.agent, b.onBackup?.model, b.backup, b.work?.agent, b.strong?.agent, b.telegram && [b.telegram.username, b.telegram.needs.length], b.connectionsOff, b.folders, b.paused, b.staysHere]);
  }
  /**
    The home, the plan and the settings as they are now, and whether that is better than it was. Only what came to be there counts, as a tool
    signed in: a move that failed for a model that can't run there changes the server's word on that model each time, and would be tried for ever.
  */
  private learn(first = false) {
    const { s, box } = this.where();
    const t = this.o.store.settings;
    const settings = JSON.stringify([t.alwaysOn, (t.endpoints ?? []).map((e) => [e.id, e.url])]);
    const able = new Set<string>(s ? [s.id, `v ${s.version ?? ""}`, ...(s.told ? ["told"] : []), ...(s.facts?.kit ? ["kit"] : []), ...(box?.staysOn ? ["stays on"] : []), ...(s.facts?.tools ?? []).flatMap((x) => (x.installed ? [x.id, ...(x.signedIn !== false || x.key ? [`${x.id} in`] : [])] : [])), ...(s.facts?.models ?? []).flatMap((x) => (!x.why || x.why === "refused" ? [`m ${x.id}`] : []))] : []);
    const is = `${box?.plan ?? ""} ${box?.why ?? ""}`;
    const up = Boolean(s && this.o.servers.takes(s.id));
    const more = settings !== this.known.settings || [...able].some((x) => !this.known.able.has(x)) || (box?.plan === "paid" && !this.known.box.startsWith("paid"));
    if (more && !first) this.stir();
    else if ((up && !this.known.up) || (this.known.box !== is && !box?.why)) this.stir((_, w) => w?.wait === "away" && !this.data.tries[_]);
    Object.assign(this.known, { able, up, box: is, settings });
  }
  /** These are looked at again at the next look, whatever they waited for. */
  private stir(which: (id: string, w?: Against) => boolean = () => true) {
    this.stirs++;
    for (const [id, w] of this.waits) if (which(id, w)) w.until = 0;
    const no = Object.keys(this.data.no).filter((id) => which(id, this.data.no[id]));
    for (const id of no) delete this.data.no[id];
    // What its own move changes as it goes is no news to it: counted, one that fails each time would be tried each minute for ever.
    const tried = Object.keys(this.data.tries).filter((id) => which(id, this.waits.get(id)) && !this.o.servers.moveOfBot(id));
    if (!tried.length && !no.length) return;
    for (const id of tried) delete this.data.tries[id];
    this.keep();
  }

  /**
    A bot was deleted: nothing here is about it any more. One that only leaves this Mac's records isn't: a move here that was undone takes out what had
    arrived of it (bot-move.ts letGo), and it lives on where it was, with what the person wrote to it, and what they switched off, still to be done.
  */
  private gone(id: string) {
    if (this.o.servers.moveOfBot(id) || this.servers().some((s) => s.bots?.some((b) => b.id === id))) return;
    this.forgets(id);
  }
  /** What is kept for a bot that nobody has listed for an hour goes too: one deleted there, where only the list tells of it. */
  private tidy() {
    const d = this.data;
    for (const id of new Set([...d.off, ...d.asked, ...d.held.map((h) => h.botId), ...Object.keys(d.tries), ...Object.keys(d.no)])) {
      if (this.o.store.bots.some((b) => b.id === id && !b.retired) || this.o.servers.moveOfBot(id) || this.servers().some((s) => s.bots?.some((b) => b.id === id))) this.unseen.delete(id);
      else if (!this.unseen.has(id)) this.unseen.set(id, this.now());
      else if (Math.abs(this.now() - this.unseen.get(id)!) > this.w.hourMs) this.forgets(id);
    }
  }
  private forgets(id: string) {
    this.unseen.delete(id);
    this.waits.delete(id);
    this.known.bots.delete(id);
    const d = this.data;
    const mine = d.held.filter((h) => h.botId === id);
    if (!mine.length && !d.tries[id] && !d.no[id] && !d.woken[id] && !d.off.includes(id) && !d.asked.includes(id) && !d.went?.bots.some((b) => b.id === id)) return;
    for (const h of mine) rmSync(this.fileOf(h.id), { force: true });
    d.held = d.held.filter((h) => h.botId !== id);
    delete d.tries[id];
    delete d.no[id];
    delete d.woken[id];
    d.off = d.off.filter((x) => x !== id);
    d.asked = d.asked.filter((x) => x !== id);
    this.unwent([id]);
    this.keep();
  }
  private unwent(ids: string[]) {
    const { went } = this.data;
    if (!went) return;
    went.bots = went.bots.filter((b) => !ids.includes(b.id));
    if (!went.bots.length) delete this.data.went;
  }

  /** A move went a step on, whoever began it. */
  private moved(m: MoveState) {
    const d = this.data;
    // Switched on again while it came home, and it never left: it is where they want it, and that press is done with.
    if (m.step === "failed" && m.dir === "from" && d.asked.some((id) => m.botIds.includes(id))) {
      d.asked = d.asked.filter((id) => !m.botIds.includes(id));
      this.keep();
    }
    if (m.step === "done") {
      for (const id of m.botIds) (this.waits.delete(id), delete d.tries[id], delete d.no[id], delete d.woken[id], this.pressed.delete(id));
      if (m.dir === "to") {
        // The home stays the one from here on. One the person moved elsewhere by hand says nothing of where the others go.
        if (m.byItself) d.home = m.serverId;
        const news = m.byItself ? (m.bots ?? []).filter((b) => !d.asked.includes(b.id) && !d.off.includes(b.id)) : [];
        d.asked = d.asked.filter((id) => !m.botIds.includes(id));
        if (news.length) {
          const name = this.servers().find((s) => s.id === m.serverId)?.name ?? "";
          const had = d.went?.serverId === m.serverId ? d.went.bots.filter((b) => !m.botIds.includes(b.id)) : [];
          d.went = { serverId: m.serverId, name, bots: [...had, ...news.map((b) => ({ id: b.id, name: b.name, face: b.face }))], at: this.now() };
        }
      } else {
        this.unwent(m.botIds);
        // Brought back, by the switch or by hand: it stays, unless they switched it on again while it came. Then it sets out anew.
        this.stays(m.botIds.filter((id) => !d.asked.includes(id)), true);
      }
      this.keep();
    } else if (m.step === "failed" && m.byItself) {
      for (const id of m.botIds) {
        if (m.dir === "to" ? d.off.includes(id) : !d.off.includes(id)) continue;
        // The person spoke to it while its project was being got ready: nothing is wrong, and it goes at the next quiet moment.
        const b = this.o.store.bots.find((x) => x.id === id);
        const busy = m.dir === "to" && b && !b.lives ? this.restless(b) : undefined;
        if (busy) this.waits.set(id, busy);
        else this.missed(id, "cant", new Error(firstSentence(m.error ?? "The move didn't work.", this.names(m.bots ?? []))));
      }
    }
    if (m.dir === "from") for (const id of m.botIds) if (d.off.includes(id)) this.mark(id);
  }
  /** What the person settled by hand (servers.ts): these bots are to live here, or there. */
  private byHand(ids: string[], want: "here" | "there") {
    this.stays(ids, want === "here");
    this.data.asked = this.data.asked.filter((id) => !ids.includes(id));
    for (const id of ids) (this.waits.delete(id), delete this.data.tries[id], delete this.data.no[id]);
    this.keep();
    if (!this.running) return;
    this.tell();
    this.soon();
  }
  /** Whether these are to stay on this Mac, wherever they are now. */
  private stays(ids: string[], on: boolean) {
    this.data.off = on ? [...new Set([...this.data.off, ...ids])] : this.data.off.filter((id) => !ids.includes(id));
    for (const id of ids) this.mark(id);
  }
  /** Its record says what `off` says: one that came back was made anew from what the other computer gave. */
  private mark(id: string) {
    const on = this.data.off.includes(id);
    const b = this.o.store.bots.find((x) => x.id === id && !x.retired);
    if (!b || Boolean(b.staysHere) === on) return;
    const { staysHere: _s, ...rest } = b;
    this.o.store.putBot(on ? { ...b, staysHere: true } : (rest as Bot));
  }

  /* ---------------------------------------------------------------- the home, and how each bot stands */

  /**
    The computer bots live on: the person's pick, else the one they went to by themselves before, else the first that suits, one that has
    bots already before the others. One that doesn't suit is named only while there is no better, with what it lacks.
  */
  private where(): Home {
    const all = this.servers().sort((a, b) => a.addedAt - b.addedAt);
    if (!all.length) return { lacks: "none" };
    const boxes = this.o.boxes?.();
    const box = new Map(all.map((s) => [s.id, boxes?.home(s.id)]));
    const plan = (s: BotServer) => box.get(s.id)?.plan ?? "paid";
    const used = (s: BotServer) => this.o.store.bots.some((b) => !b.retired && b.lives?.state === "gone" && b.lives.on === s.id);
    const { alwaysOn } = this.o.store.settings;
    const s = all.find((x) => x.id === alwaysOn?.serverId) ?? all.find((x) => x.id === this.data.home) ?? all.find((x) => plan(x) === "paid" && used(x)) ?? all.find((x) => plan(x) === "paid") ?? all.find((x) => used(x)) ?? all.find((x) => plan(x) === "unknown") ?? all[0];
    const is = box.get(s.id);
    const lacks = plan(s) === "free" ? "plan" : alwaysOn?.auto === false ? "off" : !s.told ? "told" : undefined;
    return { s, ...(is ? { box: is } : {}), ...(lacks ? { lacks } : {}) };
  }
  /** Whether a bot that lives here is to go to the home. One the person pressed Keep on for goes also where the others don't by themselves, but never to a computer they weren't told of. */
  private goes(id: string, { s, lacks }: Home) {
    return !this.data.off.includes(id) && (!lacks || (lacks === "off" && Boolean(s?.told) && this.data.asked.includes(id)));
  }
  /** The server a bot of the person's lives on: by its record here, or, for one made there, by that server's list. */
  private livesOn(id: string): BotServer | undefined {
    const b = this.o.store.bots.find((x) => x.id === id && !x.retired);
    if (b && b.lives?.state !== "gone") return undefined;
    const all = this.servers();
    return b ? all.find((s) => s.id === b.lives!.on) : all.find((s) => s.bots?.some((x) => x.id === id));
  }

  state(): AlwaysOn {
    const home = this.where();
    const { s, box, lacks } = home;
    const going = new Map(this.o.servers.moves().flatMap((m) => (["done", "failed", "forced"].includes(m.step) ? [] : m.botIds.map((id) => [id, m] as const))));
    const all = this.servers();
    const here = this.o.store.bots.filter((b) => !b.retired);
    const one = (id: string, name: string, on: "here" | "there" | "nowhere" | "way"): AlwaysOnBot => {
      const m = going.get(id);
      if (m) return { id, is: "moving", ...(m.dir === "from" ? { why: `${name} is coming back to this Mac.` } : {}) };
      if (on === "way") return { id, is: "moving" };
      const w = this.waits.get(id);
      const said = (x: Against | undefined) => (x ? { wait: x.wait, why: x.why, ...(x.tool ? { tool: x.tool } : {}) } : {});
      if (on === "there") return this.data.off.includes(id) ? { id, is: "moving", wait: "quiet", why: `${name} comes back to this Mac as soon as it can.`, ...said(w) } : { id, is: "on" };
      if (on === "nowhere" || !this.goes(id, home)) return { id, is: "here" };
      const t = this.data.tries[id];
      return { id, is: "waits", wait: "quiet", ...said(w ?? t ?? this.data.no[id]) };
    };
    return {
      ...(lacks ? { lacks } : {}),
      ...(s ? { home: { serverId: s.id, name: s.name, staysOn: box ? box.staysOn : true, ...(box ? { box: box.id } : {}) } } : {}),
      bots: [
        ...here.map((b) => one(b.id, b.name, !b.lives ? "here" : b.lives.state !== "gone" ? "way" : all.some((x) => x.id === b.lives!.on) ? "there" : "nowhere")),
        ...[...new Map(all.flatMap((x) => (x.bots ?? []).map((b) => [b.id, b.name] as const)))].filter(([id]) => !here.some((b) => b.id === id)).map(([id, name]) => one(id, name, "there")),
      ],
      held: this.data.held.map(({ id, botId, text, at, failed }) => ({ id, botId, text, at, ...(failed ? { failed } : {}) })),
      ...(this.data.went ? { went: structuredClone(this.data.went) } : {}),
    };
  }
  /** Told to the app when it isn't what it was told last. */
  private tell() {
    if (!this.running) return;
    const state = this.state();
    const key = JSON.stringify(state);
    if (key === this.told) return;
    this.told = key;
    this.none = state.lacks === "none";
    this.o.store.emit({ type: "alwaysOn", state });
  }

  /* ---------------------------------------------------------------- looking, and going */

  private soon(ms = this.w.soonMs) {
    if (!this.running) return;
    if (this.looking) return void (this.again = true);
    // By the clock timers go by, which nobody puts back.
    const at = performance.now() + ms;
    if (this.timer && this.timerAt <= at) return;
    clearTimeout(this.timer);
    this.timerAt = at;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.timerAt = Infinity;
      void this.look();
    }, ms);
    this.timer.unref?.();
  }
  private look(): Promise<void> {
    this.looking ??= this.looks()
      .catch((e: unknown) => this.log(words(e)))
      .finally(() => {
        this.looking = undefined;
        if (!this.running) return;
        this.tell();
        if (this.again) {
          this.again = false;
          return this.soon();
        }
        this.next();
      });
    return this.looking;
  }
  /** The next look time alone asks for: none while nothing waits, nor while a move goes, whose end looks again. */
  private next() {
    if (this.o.servers.anyMoving()) return;
    const home = this.where();
    const waits = [...this.waits].filter(([id]) => (this.data.off.includes(id) ? this.livesOn(id) : this.goes(id, home))).map(([, w]) => w.until);
    const held = this.data.held.filter((h) => !h.failed).flatMap((h) => ((w) => (w && w.n < this.w.againMs.length ? [w.until] : []))(this.woke.get(this.livesOn(h.botId)?.id ?? "")));
    const at = Math.min(...[...waits, ...held].map((x) => this.left(x)));
    // Node takes a wait past 24 days as none at all.
    if (Number.isFinite(at)) this.soon(Math.min(this.w.hourMs, Math.max(this.w.soonMs, at)));
  }

  /** How long until a time that was set here. One further off than the longest wait there is was set by a clock that has been put back since: it is due. */
  private left(until: number) {
    const ms = until - this.now();
    return ms > Math.max(this.w.hourMs, ...this.w.againMs) ? 0 : ms;
  }
  private async looks() {
    if (!this.servers().length) return void this.waits.clear();
    this.tidy();
    for (const id of new Set(this.data.held.filter((h) => !h.failed).map((h) => h.botId))) void this.deliver(id);
    // One move at a time, whoever began it: its end looks again.
    if (this.o.servers.anyMoving()) return;
    const due = (id: string) => {
      const t = this.data.tries[id];
      if (t && !this.waits.has(id)) this.waits.set(id, { wait: t.wait, why: t.why, until: t.until });
      return this.left(this.waits.get(id)?.until ?? 0) <= 0;
    };
    // First those the person wants back.
    for (const id of [...this.data.off]) {
      const s = this.livesOn(id);
      if (!s) (this.o.store.bots.some((b) => b.id === id && b.lives) ? undefined : this.waits.delete(id));
      else if (due(id) && (await this.brings(id, s))) return;
      if (!this.running || this.o.servers.anyMoving()) return;
    }
    for (const { id } of this.o.store.bots.filter((b) => !b.retired && !b.lives)) {
      const home = this.where();
      if (!home.s) return;
      if (!this.goes(id, home)) {
        this.waits.delete(id);
        continue;
      }
      if (due(id) && (await this.sends(id, home as Home & { s: BotServer }))) return;
      if (!this.running || this.o.servers.anyMoving()) return;
    }
  }

  private wait(id: string, x: Against, there = false): false {
    this.waits.set(id, { ...x, until: this.stirs !== this.began ? 0 : this.now() + (x.wait === "quiet" || x.wait === "away" ? this.w.lookMs : this.w.hourMs), });
    if (there && x.wait !== "quiet" && this.stirs === this.began) {
      this.data.no[id] = x;
      this.keep();
    }
    return false;
  }
  /** Whether a computer at Instabox that sleeps is left asleep though a bot waits for it: it said no itself, or it was tried often enough, and nothing changed since, or it was woken for that bot as often as a day has. */
  private rests(id: string, { s, box }: Home): boolean {
    if (!box || this.pressedNow(id)) return false;
    const tried = this.data.tries[id];
    const had = this.data.no[id] ?? (tried && tried.n >= this.w.againMs.length ? tried : undefined) ?? (this.wokenToday(id) >= WAKES_DAY ? { wait: "away" as const, why: `${s?.name ?? "That computer"} sleeps, and was woken for ${this.o.store.bots.find((b) => b.id === id)?.name ?? "this bot"} often enough today.` } : undefined);
    if (!had) return false;
    this.waits.set(id, { wait: had.wait, why: had.why, ...("tool" in had && had.tool ? { tool: had.tool } : {}), until: this.now() + this.w.hourMs });
    return true;
  }
  private wokenToday(id: string) {
    return (this.data.woken[id] ?? []).filter((at) => Math.abs(this.now() - at) < DAY_MS).length;
  }
  /** A move that failed, or a computer that didn't wake: tried again later and later. */
  private missed(id: string, wait: AlwaysOnWait, e: unknown): false {
    const n = (this.data.tries[id]?.n ?? 0) + 1;
    const until = this.now() + this.w.againMs[Math.min(n, this.w.againMs.length) - 1];
    const why = firstSentence(words(e), this.names([]));
    this.data.tries[id] = { n, until, wait, why };
    this.keep();
    this.waits.set(id, { wait, why, until });
    return false;
  }
  private names(bots: { name: string }[]) {
    return [...bots.map((b) => b.name), ...this.o.store.bots.map((b) => b.name), ...this.servers().map((s) => s.name)];
  }

  /** What only time or the bot's own work mends, told from this Mac alone: it speaks, was spoken to a moment ago, or waits for something here. */
  private restless(b: Bot): Wait | undefined {
    const now = this.now();
    const quiet = (why: string, ms = this.w.lookMs): Wait => ({ wait: "quiet", why, until: now + ms });
    if (this.o.bots.pause.on) return quiet("All your bots are paused.", this.w.hourMs);
    const chat = this.o.store.threads.find((t) => t.id === b.threadId);
    if (this.o.bots.a.working(b.threadId)) return quiet(chat?.status === "waiting" ? `${b.name} waits for your answer.` : `${b.name} is speaking now.`);
    const rests = (chat?.updatedAt ?? 0) + this.w.quietMs - now;
    if (rests > 0) return quiet(`${b.name} goes as soon as your chat with it pauses.`, Math.min(rests, this.w.quietMs) + 10);
    // Its command runs on this Mac, and a move would end it.
    const wait = this.o.store.botWaits.find((w) => w.botId === b.id && w.state === "waiting");
    return wait && quiet(`${b.name} is waiting for “${wait.for}” on this Mac.`);
  }

  /** What a plan says against a bot's going by itself: what it would lose there, or would lack. */
  private against(b: Bot, plan: MovePlan, { s, box }: Home & { s: BotServer }): Against | undefined {
    const first = (t: string) => firstSentence(t, this.names(plan.bots));
    // What goes along beside the bundle isn't settled in a plan that can't go now (move-along.ts), so what it says of the rest is for a quiet moment.
    if (!plan.can) return { wait: plan.passes ? "quiet" : "cant", why: first(plan.why ?? `${b.name} can't go to ${s.name} now.`) };
    const stay = plan.bots.find((x) => x.id !== b.id && this.data.off.includes(x.id));
    if (stay) return { wait: "lose", why: `${b.name} is in a group with ${stay.name}, which stays on this Mac.` };
    // An add-on that is on and that it doesn't use (`connections`) is nothing to lose: each is on for every bot.
    const lost = [plan.stays?.telegram, plan.stays?.apps, plan.stays?.used].flatMap((l) => l ?? []);
    if (lost.length) return { wait: "lose", why: first(plan.staysWhy ?? `${b.name} uses ${listed(lost)}, which would stay on this Mac.`) };
    // Nobody reads Telegram while such a computer sleeps, so its customers would get no answer.
    if (b.telegram && box && !box.staysOn) return { wait: "lose", why: `${s.name} sleeps when nothing runs, and ${b.name}'s customers on Telegram would wait.` };
    if (plan.kitStays) return { wait: "lose", why: `Liner Code on ${s.name} is too old to take ${b.name}'s skills and files.` };
    // It comes in switched off there, until the person has seen what it would run.
    const check = this.o.store.botRoutines.find((r) => plan.botIds.includes(r.botId) && r.on && !r.stopped && r.when.kind === "check");
    if (check) return { wait: "lose", why: `${b.name}'s check “${check.title}” runs a command on this Mac.` };
    const sign = plan.signIn?.[0];
    if (sign) {
      const id = s.facts?.tools.find((t) => t.label === sign.tool)?.id ?? (/codex/i.test(sign.tool) ? "codex" : "claude");
      return { wait: "signin", why: `${sign.tool} isn't signed in on ${s.name} yet.`, tool: { id, label: sign.tool } };
    }
    return undefined;
  }

  /** One bot goes to the home, if nothing speaks against it: true once its move has begun. */
  private async sends(id: string, home: Home & { s: BotServer }): Promise<boolean> {
    const { servers, store } = this.o;
    const { s } = home;
    const now = () => store.bots.find((b) => b.id === id && !b.retired && !b.lives);
    const b = now();
    if (!b) return false;
    this.began = this.stirs;
    const busy = this.restless(b);
    if (busy) return (this.waits.set(id, busy), false);
    const shut = this.shut(id, home);
    if (shut) return this.wait(id, shut);
    if (!servers.takes(s.id)) {
      if (this.rests(id, home)) return false;
      try {
        // By what this Mac knows and that computer last said: none is woken for a bot that can't go.
        const no = this.against(b, await servers.glance({ botId: id, serverId: s.id }), home);
        if (no && !(home.box && this.pressedNow(id))) return this.wait(id, no);
      } catch (e) {
        return this.wait(id, { wait: "cant", why: firstSentence(words(e), this.names([b])) });
      }
      if (!(await this.reached(id, home))) return false;
      if (!this.running) return false;
    }
    try {
      const r = await servers.bySelf({ botId: id, serverId: s.id, dir: "to" }, (plan, begun): Wait | Against | "over" | undefined => {
        // As it is right before it goes: the person may have switched it off, or spoken to it, while its computer was asked.
        const is = this.where();
        const b = now();
        if (!b || is.s?.id !== s.id || !this.goes(id, is) || (!begun && servers.anyMoving())) return "over";
        return this.restless(b) ?? this.against(b, plan, is as Home & { s: BotServer });
      });
      if ("move" in r) return (this.waits.delete(id), true);
      if (r.no === "over") return ((this.again = true), false);
      if ("until" in r.no) return (this.waits.set(id, r.no), false);
      return this.wait(id, r.no, true);
    } catch (e) {
      if (e instanceof Lost) return this.wait(id, { wait: "away", why: `${s.name} can't be reached right now.` });
      return this.missed(id, "cant", e);
    }
  }
  /** Whether the person's press on a bot's switch still counts as one: a computer they let sleep since isn't woken by it days later. */
  private pressedNow(id: string) {
    return this.now() - (this.pressed.get(id) ?? -Infinity) < 10 * MINUTE_MS;
  }
  /** The same, and it counts no more after this. */
  private presses(id: string) {
    const is = this.pressedNow(id);
    this.pressed.delete(id);
    return is;
  }
  /** Why a computer can't be asked now, told without asking it; undefined for one that answers, or that sleeps and may be woken. */
  private shut(id: string, { s, box }: Home & { s: BotServer }): Against | undefined {
    if (this.o.servers.takes(s.id)) return undefined;
    if (!box) return { wait: "away", why: `${s.name} can't be reached right now.` };
    if (box.why && !(box.slept && this.pressedNow(id))) return { wait: "away", why: firstSentence(box.why, [s.name]) };
    return box.plan === "paid" ? undefined : { wait: "away", why: `Liner Code can't tell how ${s.name} is now.` };
  }
  /** Whether a computer at Instabox answers, woken for this where it sleeps. */
  private async reached(id: string, home: Home & { s: BotServer }): Promise<boolean> {
    const { servers } = this.o;
    const { s } = home;
    const shut = this.shut(id, home);
    if (shut) return this.wait(id, shut);
    if (servers.takes(s.id)) return true;
    const press = this.presses(id);
    // Written down before it is woken: a Mac that quits here has counted it.
    if (!press && home.box && !home.box.awake) {
      this.data.woken[id] = [...(this.data.woken[id] ?? []).filter((at) => Math.abs(this.now() - at) < DAY_MS), this.now()];
      if (!this.keep()) return this.wait(id, { wait: "away", why: `${s.name} can't be woken now.` });
    }
    try {
      await (press ? this.o.boxes!()!.wakeFor(s.id) : this.o.boxes!()!.rouse(s.id));
    } catch (e) {
      return this.missed(id, "away", e);
    }
    return servers.takes(s.id) || this.missed(id, "away", new Error(`${s.name} can't be reached right now.`));
  }

  /** One bot comes back to this Mac: true once its move has begun. The person's press wakes its computer, once; after that it is woken as for one that goes. */
  private async brings(id: string, s: BotServer): Promise<boolean> {
    const { servers } = this.o;
    const boxes = this.o.boxes?.();
    const box = boxes?.home(s.id);
    const name = this.o.store.bots.find((b) => b.id === id)?.name ?? s.bots?.find((b) => b.id === id)?.name ?? "It";
    this.began = this.stirs;
    if (!servers.takes(s.id)) {
      if (this.rests(id, { s, box })) return false;
      if (!box) return this.wait(id, { wait: "away", why: `${name} comes back to this Mac once ${s.name} answers.` });
      // On the free plan too, where nothing but the press wakes it.
      if (box.plan !== "paid") {
        if (!this.presses(id)) return this.wait(id, { wait: "away", why: `${name} comes back to this Mac once ${s.name} is awake.` });
        try {
          await boxes!.wakeFor(s.id);
        } catch (e) {
          return this.missed(id, "away", e);
        }
      } else if (!(await this.reached(id, { s, box }))) return false;
    }
    try {
      const r = await servers.bySelf({ botId: id, serverId: s.id, dir: "from" }, (plan, begun): Against | "over" | undefined => {
        if (!this.data.off.includes(id) || (!begun && servers.anyMoving())) return "over";
        // The switch was one bot's. A computer that isn't what it was could name one of its own here, with a job and routines nobody saw: that is for Import bots, where they are read first.
        if (!plan.botIds.includes(id) || plan.botIds.some((x) => x !== id && !(this.o.bots.groupsOn && this.o.store.bots.some((b) => b.id === x && b.lives?.on === s.id)))) return { wait: "cant", why: `${s.name} says that other bots come along with ${name}, so nothing moved.` };
        if (plan.can) return undefined;
        // An engine from before it said so doesn't say that a reason passes.
        return plan.passes || s.version !== VERSION ? { wait: "quiet", why: `${name} comes back to this Mac once it has finished what it does now.` } : { wait: "cant", why: firstSentence(plan.why ?? `${name} can't come back now.`, this.names(plan.bots)) };
      });
      if ("move" in r) return (this.waits.delete(id), true);
      return r.no === "over" ? ((this.again = true), false) : this.wait(id, r.no, true);
    } catch (e) {
      if (e instanceof Lost) return this.wait(id, { wait: "away", why: `${name} comes back to this Mac once ${s.name} answers.` });
      return this.missed(id, "cant", e);
    }
  }

  /* ---------------------------------------------------------------- the person's presses */

  private bot(id: unknown): Bot | undefined {
    const b = this.o.store.bots.find((x) => x.id === id && !x.retired);
    if (!b && !this.servers().some((s) => s.bots?.some((x) => x.id === id))) throw new Error("There's no such bot.");
    return b;
  }

  /** alwaysOn.plan: told without waking a computer that sleeps, by what it last said. */
  async plan(p: { botId?: string }): Promise<AlwaysOnPlan> {
    const only = p?.botId === undefined ? undefined : this.bot(p.botId);
    const home = this.where();
    const { s, box, lacks } = home;
    const leaves = new Set<string>();
    const out: AlwaysOnPlan = { ...(s ? { home: { serverId: s.id, name: s.name } } : {}), ...(lacks ? { lacks } : {}), go: [], stay: [], gives: [] };
    if (!s) return out;
    // The press may wake it. One that can't be woken, or that doesn't answer, is what keeps them all.
    const away = this.o.servers.takes(s.id) ? undefined : box ? (box.slept ? undefined : box.why) : `${s.name} can't be reached right now.`;
    for (const b of p?.botId === undefined ? this.o.store.bots.filter((x) => !x.retired && !x.lives) : only && !only.lives ? [only] : []) {
      const { id, name, face } = b;
      let no: Against | undefined;
      let left: string[] = [];
      try {
        const plan = await this.o.servers.glance({ botId: id, serverId: s.id });
        // A press takes away what keeps the others of its group here too.
        no = this.against(b, plan, home as Home & { s: BotServer });
        left = plan.stays?.connections ?? [];
        if (!no || no.wait === "quiet") for (const g of plan.gives ?? []) if (!out.gives.includes(g)) out.gives.push(g);
      } catch (e) {
        no = { wait: e instanceof Lost ? "away" : "cant", why: firstSentence(words(e), this.names([b])) };
      }
      if ((!no || no.wait === "quiet") && away) no = { wait: "away", why: firstSentence(away, [s.name]) };
      if (no && no.wait !== "quiet") out.stay.push({ id, name, face, why: no.why, wait: no.wait, ...(no.tool ? { tool: no.tool } : {}) });
      else {
        out.go.push({ id, name, face });
        for (const x of left) leaves.add(x);
        // Mended since it was looked at, and nothing told of it: it goes from here.
        if (this.waits.get(id) && !["quiet", "away"].includes(this.waits.get(id)!.wait)) (this.stir((x) => x === id), this.soon());
      }
    }
    return leaves.size ? { ...out, leaves: [...leaves] } : out;
  }

  /**
    alwaysOn.on. For one bot of several, on a computer the person was never told of, only that one goes: the others go by themselves only once
    they say so for all, so Settings then says that they don't.
  */
  async on(p: { botId?: string; serverId?: string }): Promise<AlwaysOn> {
    const { store, servers } = this.o;
    const only = p?.botId;
    if (only !== undefined) this.bot(only);
    if (p?.serverId !== undefined) {
      if (!servers.has(p.serverId)) throw new Error("That computer isn't in Liner Code's list any more.");
      // The one there is already isn't picked by being named: the pop-up names it each time.
      if (this.where().s?.id !== p.serverId) store.setSettings({ alwaysOn: { ...(store.settings.alwaysOn ?? {}), serverId: p.serverId } });
    }
    const { s } = this.where();
    if (!s) throw new Error("You have no computer yet that stays on.");
    const ids = only !== undefined ? [only] : store.bots.filter((b) => !b.retired).map((b) => b.id);
    const { auto, ...rest } = store.settings.alwaysOn ?? {};
    if (only === undefined && auto === false) store.setSettings({ alwaysOn: Object.keys(rest).length ? rest : undefined });
    else if (only !== undefined && !s.told && auto !== false && store.bots.some((b) => !b.retired && !b.lives && b.id !== only)) store.setSettings({ alwaysOn: { ...rest, auto: false } });
    // On its way back, with nothing held yet: it stays there. The same for all of them.
    for (const id of ids) {
      const m = servers.moveOfBot(id);
      if (m?.dir === "from" && m.step === "prepare") await servers.keepHere({ id: m.id });
    }
    this.stays(ids, false);
    // One that is coming home sets out again once it is here: the later press wins.
    this.data.asked = [...new Set([...this.data.asked, ...ids.filter((id) => !this.livesOn(id) || servers.moveOfBot(id)?.dir === "from")])];
    for (const id of ids) (this.waits.delete(id), delete this.data.tries[id], delete this.data.no[id], this.pressed.set(id, this.now()));
    this.keep();
    // Last, as it is what lets them go: by now everything else of the press is written down.
    servers.tell(s.id);
    this.tell();
    this.soon();
    return this.state();
  }

  /** alwaysOn.off. */
  async off(p: { botId: string }): Promise<AlwaysOn> {
    this.bot(p?.botId);
    const id = p.botId;
    this.stays([id], true);
    this.data.asked = this.data.asked.filter((x) => x !== id);
    this.waits.delete(id);
    delete this.data.tries[id];
    delete this.data.no[id];
    this.unwent([id]);
    this.keep();
    // Its going has held nothing yet, however long its project or its model takes there: it ends here. Any later, it arrives first and then comes back.
    const m = this.o.servers.moveOfBot(id);
    if (m?.dir === "to" && m.step === "prepare") await this.o.servers.keepHere({ id: m.id });
    if (this.livesOn(id) || (m && m.step !== "prepare")) this.pressed.set(id, this.now());
    this.tell();
    this.soon();
    return this.state();
  }

  /** alwaysOn.set: bots that live on a computer already stay on it, whichever is picked for the others. */
  set(p: { auto?: boolean; serverId?: string }): AlwaysOn {
    const next: NonNullable<Store["settings"]["alwaysOn"]> = { ...(this.o.store.settings.alwaysOn ?? {}) };
    if (p?.auto !== undefined) {
      if (typeof p.auto !== "boolean") throw new Error("Bots go by themselves or not.");
      if (p.auto) delete next.auto;
      else {
        next.auto = false;
        // One that gets ready to go with nobody's press on it goes no further. It isn't kept here by that: it goes as soon as they do again.
        for (const m of this.o.servers.moves())
          if (m.byItself && m.dir === "to" && m.step === "prepare" && !m.botIds.some((id) => this.data.asked.includes(id))) {
            this.o.servers.callOff(m.id);
            for (const id of m.botIds) (this.waits.delete(id), delete this.data.tries[id]);
          }
        this.data.asked = this.data.asked.filter((id) => this.o.servers.moveOfBot(id));
      }
    }
    if (p?.serverId !== undefined) {
      if (p.serverId && !this.o.servers.has(p.serverId)) throw new Error("That computer isn't in Liner Code's list any more.");
      if (p.serverId) next.serverId = p.serverId;
      else delete next.serverId;
    }
    this.keep();
    this.o.store.setSettings({ alwaysOn: Object.keys(next).length ? next : undefined });
    this.tell();
    this.soon();
    return this.state();
  }

  seen(): null {
    if (!this.data.went) return null;
    delete this.data.went;
    this.keep();
    this.tell();
    return null;
  }

  /* ---------------------------------------------------------------- messages to a bot on its way */

  /** alwaysOn.hold. A bot that has arrived by the time this is asked, or never went, is written to at once: the words are never handed back for a moment's difference. */
  hold(p: { botId: string; text: string; files?: { name: string; data: string }[] }): { id: string } {
    const b = this.bot(p?.botId);
    const name = b?.name ?? "it";
    const files = p.files ?? [];
    if (typeof p.text !== "string" || !Array.isArray(files) || files.some((f) => typeof f?.name !== "string" || typeof f.data !== "string")) throw new Error("That isn't a message.");
    if (!p.text.trim() && !files.length) throw new Error("There's nothing to send.");
    if (this.data.held.filter((h) => h.botId === p.botId).length >= HELD_MAX) throw new Error(`${HELD_MAX} messages wait for ${name} already. They go once it has arrived.`);
    const h: Held = { id: `hm_${randomBytes(6).toString("hex")}`, botId: p.botId, text: p.text, at: this.now(), ...(files.length ? { files: true as const } : {}) };
    // Written before it is answered: what the box lets go of is on the disk by then.
    try {
      if (files.length) writePrivate(this.fileOf(h.id), JSON.stringify(files.map((f) => ({ name: f.name, data: f.data }))), { folder: true, sync: true });
      this.data.held.push(h);
      this.save();
    } catch (e) {
      this.data.held = this.data.held.filter((x) => x !== h);
      rmSync(this.fileOf(h.id), { force: true });
      throw e;
    }
    this.tell();
    const at = this.livesOn(h.botId);
    if (at) this.woke.delete(at.id);
    void this.deliver(h.botId);
    return { id: h.id };
  }

  /** alwaysOn.held. */
  held(p: { id: string; do: "drop" | "send" }): null {
    const h = this.data.held.find((x) => x.id === p?.id);
    if (!h) throw new Error("That message doesn't wait any more.");
    if (h.going) throw new Error("It is on its way now.");
    if (p.do === "drop") this.drop(h);
    else if (p.do === "send") {
      delete h.failed;
      this.keep();
      void this.deliver(h.botId);
    } else throw new Error("Take it out, or send it.");
    this.tell();
    return null;
  }
  private drop(h: Held) {
    this.data.held = this.data.held.filter((x) => x !== h);
    this.keep();
    rmSync(this.fileOf(h.id), { force: true });
  }

  /** Where a bot can be written to now: nowhere yet, while it is held on both computers or a move of it waits for the person. */
  private reads(id: string): { threadId: string; s?: BotServer } | "way" | undefined {
    const m = this.o.servers.moveOfBot(id);
    const b = this.o.store.bots.find((x) => x.id === id && !x.retired);
    // While its project is got ready it still lives where it was, and answers there.
    if ((b?.lives && b.lives.state !== "gone") || (m && m.step !== "prepare")) return "way";
    if (b && !b.lives) return { threadId: b.threadId };
    const s = this.livesOn(id);
    const threadId = b?.threadId ?? s?.bots?.find((x) => x.id === id)?.threadId;
    // One that nobody lists right now, as after a move here that was undone: its server says so at its next look.
    if (!b && !(s && threadId)) return "way";
    return s && threadId ? { threadId, s } : undefined;
  }

  /** What waits for a bot sent to it, in order, one at a time. */
  private async deliver(id: string) {
    if (this.sending.has(id) || !this.running) return;
    this.sending.add(id);
    try {
      for (;;) {
        const h = this.data.held.find((x) => x.botId === id && !x.failed);
        const to = h && this.running ? this.reads(id) : undefined;
        if (!h || !this.running || to === "way") return;
        const fails = (why: string) => {
          delete h.going;
          h.failed = why;
          this.keep();
          this.tell();
        };
        if (!to) {
          fails("This bot is on none of your computers now.");
          continue;
        }
        // A computer that answers no more is waited for: nothing left yet, so nothing is lost.
        if (to.s && !this.o.servers.takes(to.s.id)) {
          if (!(await this.wakes(to.s))) return;
          continue;
        }
        let files: { name: string; data: string }[] | undefined;
        try {
          if (h.files) files = JSON.parse(readFileSync(this.fileOf(h.id), "utf8")) as typeof files;
        } catch {
          fails("Its files couldn't be read any more.");
          continue;
        }
        h.going = true;
        // Not on the disk, nothing goes: after a crash it would go a second time.
        if (!this.keep()) return void delete h.going;
        const send = { id: to.threadId, text: h.text, ...(files ? { files } : {}) };
        try {
          if (to.s) await this.o.servers.rpcVia(to.s.id, "thread.send", send);
          else await this.o.bots.a.call("thread.send", send);
          this.drop(h);
          this.tell();
        } catch (e) {
          // It goes down for a moment, and took nothing: it is sent again once that server answers as before.
          if (to.s && e instanceof Error && e.message === DRAINING) {
            delete h.going;
            return void this.keep();
          }
          fails(e instanceof Lost ? `${to.s?.name ?? "It"} didn't say whether it got this.` : words(e));
        }
      }
    } finally {
      this.sending.delete(id);
    }
  }
  /** A computer at Instabox that went to sleep before a message reached it: woken for the person's own words, and again only later and later where that fails. */
  private async wakes(s: BotServer): Promise<boolean> {
    const boxes = this.o.boxes?.();
    const had = this.woke.get(s.id);
    // After a few tries that came to nothing it waits until that computer is awake for something else, or for the next words: each try costs the person.
    if (!boxes?.home(s.id) || (had && (had.n >= this.w.againMs.length || this.left(had.until) > 0))) return false;
    try {
      await boxes.wakeFor(s.id);
    } catch (e) {
      this.log(`${s.name}: ${words(e)}`);
    }
    if (this.o.servers.takes(s.id)) return (this.woke.delete(s.id), true);
    const n = (had?.n ?? 0) + 1;
    this.woke.set(s.id, { n, until: this.now() + this.w.againMs[Math.min(n, this.w.againMs.length) - 1] });
    this.next();
    return false;
  }
}
