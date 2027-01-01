/*
  Settings › Computers and devices (it was Environments; the place keeps its id, "computers"): where your sessions and bots run.
  A picture has a card for each computer there is: This Mac, where sessions run unless you pick another place under the message box; and your other
  computers, one card for each machine, whether your sessions can run on it (contracts/src/computers.ts), bots live on it
  (contracts/src/servers.ts, whose own pop-up opens from its page) or both. The card new work starts on is ringed, each says how many of its sessions and bots
  are at work and who lives there, and the way between them moves while one is in use. Under it, picked by hand: where new sessions start, where
  bots live, and where sessions that apps start through Liner MCP run. Then the ways to add one: Add a computer opens a pop-up of its own (AddEnvironment.tsx).
  A card opens its computer's page: how it is reached (over SSH, which this Mac set up and keeps a tunnel to, or paired with a code, which calls this
  Mac through Liner MCP's listener) and the Liner Code it runs (LinerRow.tsx), Claude Code and Codex signed in there, which of your keys it may
  use, both for its sessions and its bots alike, whether a bot may answer asks, who lives there, and Forget. The message box and a stopped
  session's card open it at its keys or its sign-ins (ENV_PART_KEY). The engine holds the rest (engine/src/computers.ts, ssh-env.ts, servers.ts).
  A computer at Instabox (Instabox.tsx), made here or there, is one of these too: its card has Instabox's mark, and its page can wake it, let it sleep, resize and delete it.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Access, Bot, BotServer, Computer, ComputerTool, Endpoint, EndpointProtocol, GoKeySource, InstaboxBox, McpReach, ServerMayUse } from "@contracts";
import { ENDPOINT_TOOL, endpointKey, GO_KEY, LINER_CLI_PROVIDER, linerCliFits, tripsAsk } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { BotFace } from "../bots/Face";
import { confirmPress } from "../confirm";
import { goesAlong, homeOf, keepsThere, stillThere } from "../bots/always-words";
import { keepThere } from "../bots/keep-there";
import { openBotPlaces } from "../bots/places-nav";
import { ServerTools, SignsThere, useServerSaid } from "../bots/ServerTools";
import { joinNames } from "../bots/server-words";
import { liveBots } from "../bots/words";
import { botRows, ofRow, thereOnly } from "../bots/server-page";
import { InstaboxMark } from "../colour-logos";
import { readInstabox, rpc, rpcMac, takeAlwaysOn, useEngine } from "../engine";
import { useEnvTools } from "../EnvModel";
import { AWAKE_MS, clockAt, useEvery } from "../mirror";
import { I } from "../icons";
import { accessOf, agoSaid, plural } from "../model";
import { andList as listed } from "../list-words";
import * as os from "../os";
import { Tag } from "../ui";
import { useSetting } from "./defaults";
import { ActionRow, ChoiceRow, FactRow, Mono, OpenRow, Picture, Row, Section, SmallButton, SwitchRow, useInsideName, useInsidePage } from "./parts";
import { strayWords } from "../trip-card";
import { AddEnvironment, type Way } from "./AddEnvironment";
import { useLinks } from "./env-links";
import { ADD_ENV_KEY, cardFoot, computerOfServer, ENV_PART_KEY, forWhom, givable, keepKeysLine, keyTrouble, mayUse, REVOKE, oneEach, envState, factsLine, lineState, serverState, workingHere, workingOn } from "./environments.ts";
import { AccountMenu, BoxBots, BoxLeaving, BoxNow, BoxRows, BoxSigns, InstaboxDialog } from "./Instabox";
import { BotsEnd, BotsFree, useWarnBots } from "./InstaboxParts";
import { apartWords, boxFoot, boxState, elsewhere, isSetUp, keysGiven, withBoxes } from "./instabox-words.ts";
import { LinerRow } from "./LinerRow";
import { calm, fail, NONE, save } from "./shared";
import "./pictures.css";
import "./computers.css";

/** Another place in Settings, opened over this one (Liner MCP, Agent tools). */
const openPlace = (place: string) => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: place }));

/** The levels a computer's sessions may start at, by the names the rest of the app gives them, lowest first. */
const LEVELS = (["read", "ask", "edits", "auto", "review", "full"] as const).map(accessOf);
/** Each protocol by the name Agent tools gives it. That computer runs all three through the OpenCode it fetches. */
const PROTOCOL: Record<EndpointProtocol, string> = { anthropic: "Anthropic Messages", responses: "OpenAI Responses", chat: "OpenAI Chat Completions" };
/** What a computer is (factsLine), its system's short name and its tools' names: environments.ts, so a test reads them. */
export { factsLine };
/** Awake, or asleep since it was last heard from. */
export function stateLine(seenAt: number | undefined, now: number) {
  if (seenAt && now - seenAt < AWAKE_MS) return "Awake";
  if (!seenAt) return "Asleep · not heard from yet";
  return `Asleep · last seen ${agoSaid(seenAt, now, "now")}`;
}

/**
  Where the Go key a computer would get comes from (one pasted into Liner Code, or OpenCode's own sign-in here once you
  agreed to its being read), and whether opencode.ai turned it away, asked again whenever a key or that agreement changes (`again`, for a new
  key in the place of the old one).
*/
function useGoSource(keys: string[]) {
  const readGoKey = useEngine((x) => x.settings.readGoKey === true);
  const [go, setGo] = useState<GoKeySource | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    void rpc("computers.goSource", {}).then((r) => live && setGo(r)).catch(() => live && setGo({ source: "none" }));
    return () => void (live = false);
  }, [readGoKey, keys, n]);
  return { go: go?.source ?? null, refused: go?.refused === true, again: () => setN((x) => x + 1) };
}

/** A computer to show: a machine your sessions run on, a server bots live on, or both in one (environments.ts oneEach). Its page goes by its id. */
type Machine = { id: string; name: string; computer?: Computer; server?: BotServer; /** Set for one made at Instabox. */ box?: InstaboxBox };
/** Who lives somewhere: this Mac's record of the bots that moved there, and those made there. */
type Dweller = Pick<Bot, "id" | "name" | "face">;

/** The machines there are beside this one, how each stands now and who lives on each. */
function useMachines() {
  const list = useEngine((x) => x.computers);
  const servers = useEngine((x) => x.servers);
  const serverBots = useEngine((x) => x.serverBots);
  const serverLinks = useEngine((x) => x.serverLinks);
  const threads = useEngine((x) => x.threads);
  const trips = useEngine((x) => x.trips);
  const all = useEngine((x) => x.bots);
  const boxes = useEngine((x) => x.instabox?.boxes) ?? NONE;
  const links = useLinks(list);
  const now = useEvery(15_000);
  const bots = liveBots(all);
  const machines: Machine[] = withBoxes(oneEach(list, servers), boxes).map(({ computer, server, box }) => ({ id: (computer ?? server ?? box)!.id, name: (computer ?? server ?? box)!.name, computer, server, box }));
  const there = thereOnly({ bots: all, servers, serverBots });
  const lives = (m: Machine): Dweller[] => (m.server ? [...bots, ...there].filter((b) => b.lives?.on === m.server!.id) : []);
  const stands = (m: Machine) => {
    const working = (m.computer ? workingOn(m.computer.id, threads) : 0) + (m.server ? (serverBots[m.server.id] ?? []).filter((b) => b.now === "working").length + trips.filter((t) => t.serverId === m.server!.id && t.step === "away" && !t.there?.ended).length : 0);
    // One made at Instabox stands as Instabox says: its link is down whenever it sleeps, which is no fault to show.
    if (m.box) return { ...boxState(m.box), tip: m.box.why, working: Math.max(working, m.box.working ? 1 : 0) };
    const state = m.computer ? envState(m.computer, links[m.id], working, now) : serverState(serverLinks[m.server!.id]?.state);
    // Paired with a code, it says since when it sleeps; over SSH, the link's own sentence while it isn't connected.
    const tip = m.computer ? (m.computer.ssh ? state.tip : state.mark === "stopped" ? stateLine(m.computer.seenAt, now) : undefined) : serverLinks[m.server!.id]?.error;
    return { ...state, tip, working };
  };
  return { list, servers, machines, lives, stands, bots, now };
}

export function ComputersPlace() {
  const { open, onOpen } = useInsidePage();
  const m = useMachines();
  // The pop-up, by the way it opens on.
  const [adding, setAdding] = useState<{ way: Way; target?: string; use?: "sessions" | "bots" } | null>(null);
  const [instabox, setInstabox] = useState(false);
  // Asked again as the page opens and now and then while it is up. Asking never wakes a computer.
  const account = useEngine((x) => x.instabox?.account);
  const known = Boolean(account);
  useEffect(() => {
    if (!known) return;
    const look = () => document.visibilityState === "visible" && readInstabox(true);
    look();
    const t = window.setInterval(look, LOOK_EVERY_MS);
    return () => clearInterval(t);
  }, [known]);
  const run = useEngine((x) => x.instabox?.run);
  // Computers the person has there that aren't in the list yet: those come before making another.
  const theirs = useEngine((x) => (x.instabox?.others.length ?? 0) > 0);
  // Home's place chip asks for a computer's part for sessions as it opens Settings here (environments.ts ADD_ENV_KEY): taken once.
  useEffect(() => {
    const asked = sessionStorage.getItem(ADD_ENV_KEY);
    if (!asked) return;
    sessionStorage.removeItem(ADD_ENV_KEY);
    setAdding({ way: "ssh", target: asked, use: "sessions" });
  }, []);
  const dialog = adding && <AddEnvironment start={adding.way} target={adding.target} use={adding.use} onInstabox={() => setInstabox(true)} onClose={() => setAdding(null)} onOpenEnv={(id) => onOpen(id)} />;
  const toOwn = () => setAdding({ way: "ssh" });
  const making = instabox && <InstaboxDialog onClose={() => setInstabox(false)} onOwn={toOwn} onOpenBox={(id) => onOpen(id)} />;
  // One whose set-up stopped is gone on with where making one is shown, and so is one that has to be linked again. Its page said that another computer's sessions there end by it.
  const finish = (b: InstaboxBox) => void rpcMac("instabox.finish", { id: b.id, ...(b.apart === "taken" ? { take: true as const } : {}) }).then(() => setInstabox(true), fail);
  // One forgotten while its page was open (here or in another window) is no page: back to the picture.
  // By any of its ids: one made at Instabox gets its parts while its page is open.
  const machine = open ? m.machines.find((x) => x.id === open || x.server?.id === open || x.box?.id === open) : undefined;
  const gone = Boolean(open) && !machine;
  useEffect(() => {
    if (gone) onOpen(null);
  }, [gone]);
  if (machine)
    return (
      <>
        <MachinePage m={machine} stands={m.stands(machine)} lives={m.lives(machine)} hasBots={m.bots.length > 0 || m.servers.length > 0} now={m.now} onAdd={(target, use) => setAdding({ way: "ssh", target, use })} onOwn={toOwn} onFinish={finish} />
        {dialog}
        {making}
      </>
    );
  return (
    <>
      <Section title="Where work runs" anchor="computers">
        <Map m={m} onOpen={onOpen} />
        <Automatic servers={m.servers} />
        <Strays />
        <ByHand list={m.list} servers={m.servers} hasBots={m.bots.length > 0 || m.servers.length > 0} onOwn={toOwn} />
      </Section>
      <Section title="Add a computer" anchor="add">
        <Picture className="lc-ways">
          <WayCard icon={<InstaboxMark size={30} />} name="Instabox" note="A computer in the cloud, made for you" link={account && <AccountMenu account={account} />}>
            {run && !run.done ? (
              <SmallButton main={!run.problem} onClick={() => setInstabox(true)}>
                {run.problem ? "See what stopped" : "See how it goes"}
              </SmallButton>
            ) : (
              <SmallButton main={!account || (theirs && !m.machines.some((x) => x.box))} onClick={() => setInstabox(true)}>
                {!account ? "Connect" : theirs ? "Use yours" : m.machines.some((x) => x.box) ? "Make another" : "Make one"}
              </SmallButton>
            )}
          </WayCard>
          <WayCard
            icon={<I.server size={24} />}
            name="Your own server"
            note="One you already have"
            link={
              <button type="button" className="lc-ways-l l-focus" title={`For one you can’t reach over SSH, such as the computer a cloud bot runs on: it calls ${os.here} with a one-time code`} onClick={() => setAdding({ way: "code" })}>
                Or pair with a code
              </button>
            }
          >
            <SmallButton onClick={() => setAdding({ way: "ssh" })}>
              Add yours
            </SmallButton>
          </WayCard>
          <WayCard
            icon={<I.cloud size={24} />}
            name="Liner Cloud"
            note="Nothing to set up"
            link={
              <button type="button" className="lc-ways-l l-focus" onClick={() => openPlace("plan")}>
                See plans
              </button>
            }
          >
            <Tag tone="muted">Soon</Tag>
          </WayCard>
        </Picture>
      </Section>
      {dialog}
      {making}
    </>
  );
}

/** How often Instabox is asked how its computers stand while this page is up. */
const LOOK_EVERY_MS = 20_000;

/** One way to add a computer, as a card: its icon in a round, its name, what it is, its button or when it comes, and a link under that. Each part is always there, as the cards share their lines (computers.css). */
const WayCard = ({ icon, name, note, link, children }: { icon: ReactNode; name: string; note: string; link?: ReactNode; children: ReactNode }) => (
  <div className="lc-node">
    <span className="lc-node-i" aria-hidden>
      {icon}
    </span>
    <b>{name}</b>
    <small>{note}</small>
    <span className="lc-ways-b">{children}</span>
    <span className="lc-ways-f">{link}</span>
  </div>
);

const Laptop = () => (
  <svg viewBox="0 0 116 76" aria-hidden>
    <rect x="20" y="6" width="76" height="50" rx="6" />
    <path d="M8 62h100l-5 7H13z" strokeLinejoin="round" />
  </svg>
);
const Server = () => (
  <svg viewBox="0 0 116 76" aria-hidden>
    <rect x="26" y="8" width="64" height="26" rx="6" />
    <rect x="26" y="42" width="64" height="26" rx="6" />
    <path d="M36 21h16M36 55h16" />
    <circle cx="79" cy="21" r="2.4" />
    <circle cx="79" cy="55" r="2.4" />
  </svg>
);

/** How many faces a card has room for. */
const FACES = 4;
/** What a card says inside: its drawing, its name, that new work starts there (or that something is wrong), who lives there, and what is at work. */
function Inside({ picture, name, first, wrong, stands, lives, foot, small }: { picture: ReactNode; name: string; first: boolean; wrong?: string; /** Said under its name where nothing else is: Awake or Asleep. */ stands?: string; lives: Dweller[]; foot: string; /** One of many: a line under its name, no more. */ small?: boolean }) {
  return (
    <>
      <span className="lc-map-d">{picture}</span>
      <b>{name}</b>
      {small ? <small data-tone={wrong && "warn"}>{wrong ?? foot}</small> : wrong ? <small data-tone="warn">{wrong}</small> : (first && <small>New work starts here</small>) || (stands && <small>{stands}</small>)}
      <span className="lc-map-f">
        {lives.slice(0, FACES).map((b) => (
          <BotFace key={b.id} face={b.face} who={b.id} size={small ? 18 : 24} />
        ))}
        {lives.length > FACES && <small>+{lives.length - FACES}</small>}
      </span>
      {!small && <small>{foot}</small>}
    </>
  );
}

/** From this many cards on they stand in rows, smaller and with no way drawn between them: one after another would read as a chain, and run down the page. */
export const MANY = 5;
/** The picture: a card for each computer, the way from this one to each, and Add one. */
function Map({ m, onOpen }: { m: ReturnType<typeof useMachines>; onOpen: (id: string) => void }) {
  // The one a run is at work on now: not a computer left half way.
  const making = useEngine((x) => (x.instabox?.run && !x.instabox.run.done && !x.instabox.run.problem ? x.instabox.run.boxId : undefined));
  const usual = useEngine((x) => x.settings.newSessionsOn);
  const here = useEngine((x) => workingHere(x.threads) + workingHere(x.chats));
  const start = m.machines.some((x) => x.computer && x.id === usual) ? usual : undefined;
  const cards = m.machines.length + 1;
  const many = cards >= MANY;
  return (
    <Picture className={many ? "lc-map lc-map-many" : cards === MANY - 1 ? "lc-map lc-map-four" : "lc-map"}>
      <span className="lc-map-c" data-now={!start || undefined}>
        <Inside small={many} picture={<Laptop />} name={os.Here} first={!start} lives={m.bots.filter((b) => !b.lives)} foot={cardFoot(undefined, here)} />
      </span>
      {m.machines.map((x) => {
        const s = m.stands(x);
        const lives = m.lives(x);
        const line = lineState(s);
        const twice = Boolean(x.computer?.twoCopiesAt && m.now - x.computer.twoCopiesAt < TWO_COPIES_MS);
        const foot = cardFoot(s, s.working);
        // One made at Instabox says over the faces whether it is awake, so a big card's foot has room for what wakes it.
        const says = x.box && !many ? boxFoot(x.box, s.working) : foot;
        return (
          <span key={x.id} className="lc-map-u">
            {!many && (
              <span className="lc-map-w" data-state={line} title={s.tip ?? s.word} aria-hidden>
                <i />
              </span>
            )}
            <button type="button" className="lc-map-c l-focus" data-now={start === x.id || undefined} data-off={line === "off" || undefined} title={s.tip} aria-label={[x.name, start === x.id ? "New work starts here" : "", x.box ? s.word : "", lives.length ? joinNames(lives.map((b) => b.name)) : "", says].filter(Boolean).join(", ")} onClick={() => onOpen(x.id)}>
              <Inside small={many} picture={x.box ? <><Server /><InstaboxMark size={22} /></> : <Server />} name={x.name} first={start === x.id} stands={x.box && s.word} wrong={twice ? "Look at its key" : x.box?.late ? "Made after you stopped" : x.box?.apart ? apartWords(x.box.apart, os.here).short : x.box && !isSetUp(x.box) && x.box.stands !== "making" && x.box.id !== making ? "Not set up yet" : undefined} lives={lives} foot={says} />
            </button>
          </span>
        );
      })}
      {/* With three on it the picture is full, and the ways to add one are right under it. */}
      {m.machines.length < 2 && (
        <button type="button" className="lc-map-c l-focus" data-add onClick={() => document.querySelector('.lc-st-sheet [data-anchor="add"]')?.scrollIntoView({ block: "start", behavior: calm() ? "auto" : "smooth" })}>
          <span className="lc-map-d">
            <I.plus size={26} />
          </span>
          <b>Add one</b>
          <small className="lc-map-why">{m.machines.length ? "Or Liner Cloud, soon" : `Work there goes on while ${os.here} sleeps`}</small>
        </button>
      )}
    </Picture>
  );
}

/** Where new ones go, picked by hand: Home starts on the computer named here, bots live on the server and new ones are made there, and sessions an app starts through Liner MCP where the third says. Each can be changed for one where it is made. With one place there is nothing to pick. */
function ByHand({ list, servers, hasBots, onOwn }: { list: Computer[]; servers: BotServer[]; hasBots: boolean; onOwn: () => void }) {
  // "" is this Mac: the engine reads it as no choice. A computer that is gone reads as this Mac too.
  const sessions = useSetting("newSessionsOn", (s) => (list.some((c) => c.id === s.newSessionsOn) ? s.newSessionsOn! : ""));
  // The computer bots live on, day and night: new ones are made there, and those here go there by themselves (bots/always-words.ts). One picked before there was such a thing is still where new ones are made.
  const always = useEngine((x) => x.alwaysOn);
  const usual = useEngine((x) => x.settings.newBotsOn);
  const lives = homeOf(always)?.serverId ?? (servers.some((c) => c.id === usual) ? usual! : "");
  const customers = useEngine((x) => x.bots.some((b) => !b.retired && !b.lives && Boolean(b.telegram)));
  const kept = servers.every((s) => keepsThere(s, computerOfServer(s, list)));
  const live = async (id: string) => {
    const r = takeAlwaysOn(await rpcMac("alwaysOn.set", id ? { auto: true, serverId: id } : { auto: false }));
    save({ newBotsOn: id });
    if (id && r.lacks === "told") await keepThere(id);
  };
  // This Mac picked: those that live elsewhere go on there, so that is said, with the one press that brings them back.
  const own = useEngine((x) => x.bots);
  const lists = useEngine((x) => x.serverBots);
  const there = botRows({ bots: own, servers, serverBots: lists }).flatMap((b) => ((on) => (!b.retired && on ? [{ id: ofRow(b.id).id, name: b.name, on: on.name }] : []))(b.lives?.state === "gone" ? servers.find((s) => s.id === b.lives!.on) : undefined));
  const still = lives ? undefined : stillThere(there);
  const [bringing, setBringing] = useState(false);
  const bring = () => {
    setBringing(true);
    void (async () => {
      for (const b of there) takeAlwaysOn(await rpcMac("alwaysOn.off", { botId: b.id }));
    })().catch(fail).finally(() => setBringing(false));
  };
  const asked = useEngine((x) => x.settings.appSessionsOn);
  const apps = useSetting("appSessionsOn", (s) => (s.appSessionsOn && (s.appSessionsOn === "ask" || list.some((c) => c.id === s.appSessionsOn)) ? s.appSessionsOn : "mac"));
  const here = { value: "", label: os.Here };
  const warn = useWarnBots(lives || undefined);
  return (
    <>
      {list.length > 0 && <ChoiceRow title="New sessions" note="Where they start." words="new sessions run on default" value={sessions.value} options={[here, ...list.map((c) => ({ value: c.id, label: c.name }))]} onPick={sessions.set} back={sessions.back} />}
      {hasBots && servers.length > 0 && <ChoiceRow title="Bots live on" note={<span className="lc-st-whole">{lives ? "They go there by themselves." : still ? `New ones are made here, and stop when ${os.here} is off.` : `They stop when ${os.here} is off. On a server of yours they go on, and go there by themselves with ${goesAlong(customers, kept)}.`}</span>} words="always on new bots live on default cloud" value={lives} options={[{ ...here, hint: "While it is open" }, ...servers.map((s) => ({ value: s.id, label: s.name, hint: `Always on, also with ${os.here} off` }))]} onPick={(id) => id !== lives && void live(id).catch(fail)} />}
      {still && <ActionRow title={still.title} note={still.note} action={still.act} busy={bringing} disabled={bringing} onAct={bring} />}
      {hasBots && warn && <BotsFree onOwn={onOwn} />}
      {hasBots && <BotsEnd serverId={lives || undefined} />}
      {/* Paired and nothing picked yet, it says so: they run here until you pick, and picking anything answers it. */}
      {list.length > 0 && <ChoiceRow title="From other apps" note={apps.value === "ask" ? "The bot asks you in its chat." : asked === undefined ? "Not picked yet, so they run here." : "Sessions another app starts."} words="sessions apps start through liner mcp run on ask me each time" value={apps.value} options={[{ value: "mac", label: os.Here }, ...list.map((c) => ({ value: c.id, label: c.name })), { value: "ask", label: "Ask me each time" }]} onPick={apps.set} back={apps.back} />}
    </>
  );
}

/** Sessions a server of yours holds that this computer knows nothing of, its Liner Code having been put back from a backup: kept there until you bring one home. */
function Strays() {
  const strays = useEngine((x) => x.tripStrays);
  return (
    <>
      {strays.filter((x) => !x.here).map((x) => {
        const w = strayWords(x, os.Here);
        return <ActionRow key={x.id} title={w.title} note={w.line} words="session server backup bring back" action="Bring it back" disabled={!x.project} onAct={() => void rpc("trips.stray", { id: x.id, do: "bring" }).catch(fail)} />;
      })}
    </>
  );
}

/**
  Work that goes on on a server while this computer sleeps and comes back as it wakes (contracts/src/trips.ts): there once there is a
  server for it and this Liner Code has it on (TRIPS_ON), and the two choices under it only while it is.
*/
function Automatic({ servers }: { servers: BotServer[] }) {
  const on = useEngine((x) => x.tripsOn);
  const trips = useEngine((x) => x.settings.trips);
  const auto = useSetting("trips", (s) => s.trips?.auto !== false, (v) => ({ trips: { ...trips, auto: v } }));
  const sleep = useSetting("trips", (s) => s.trips?.sleep ?? "go", (v: "go" | "wait") => ({ trips: { ...trips, sleep: v } }));
  const ask = useSetting("trips", tripsAsk, (v) => ({ trips: { ...trips, ask: v } }));
  if (!on || !servers.length) return null;
  const off = !auto.value;
  // Of all there are, none with a tool to work on: said where the choice is, with the way to sign in there.
  const out = servers.every((s) => s.facts !== undefined && !s.facts.tools.some((t) => t.installed && (t.signedIn !== false || t.key)));
  const names = joinNames(servers.map((s) => s.name));
  return (
    <>
      <SwitchRow title="Automatic" note="Liner picks. You never switch." words="work goes on while this mac sleeps server" checked={auto.value} onChange={auto.set} back={auto.back} />
      {!off && (
        <ChoiceRow
          title={`When ${os.here} sleeps`}
          note={
            out ? (
              <>
                No tool is signed in on {names} yet.{" "}
                <button type="button" className="lc-ways-l l-focus" onClick={() => openBotPlaces()}>
                  Sign in there
                </button>
              </>
            ) : (
              "And back here when it wakes."
            )
          }
          words="lid closed sleep go on there wait"
          value={sleep.value}
          options={[
            { value: "go", label: "Go on there" },
            { value: "wait", label: `Wait for ${os.here}` },
          ]}
          onPick={sleep.set}
          back={sleep.back}
        />
      )}
      {!off && <SwitchRow title={`Ask before code leaves ${os.here}`} note="Once for each project." words="privacy project copied server" checked={ask.value} onChange={ask.set} back={ask.back} />}
    </>
  );
}

/** How a computer paired with a code reaches this Mac: the way in Liner MCP has from the internet. */
function reachSaid(outside: boolean, reach: McpReach | undefined) {
  if (!outside) return "It can’t call: Liner MCP is off.";
  return reach === "tailscale" ? `It calls ${os.here} through Tailscale.` : reach === "cloudflare" ? `It calls ${os.here} through Cloudflare.` : reach === "own" ? `It calls ${os.here} at your own address.` : `Only from ${os.here}: no way in from the internet.`;
}

/** What a person does to a page that is theirs to move from then on. */
const MOVES = ["wheel", "pointerdown", "keydown"] as const;
/** A key used from two places within this long is still news. */
const TWO_COPIES_MS = 24 * 3600_000;

/**
  Brings up the part of a computer's page that was asked for (ENV_PART_KEY), once the page is drawn and Settings put it at its top. The word is taken,
  so it is done once.
*/
function bringPart() {
  const part = sessionStorage.getItem(ENV_PART_KEY);
  if (!part) return;
  sessionStorage.removeItem(ENV_PART_KEY);
  const bring = () => document.querySelector(`.lc-st-sheet [data-anchor="there-${part}"]`)?.scrollIntoView({ block: "start" });
  requestAnimationFrame(() => {
    bring();
    // What stands over it can still be on its way from that computer (its sign-ins): it is held at the top as that comes, until the person moves the page.
    const page = document.querySelector(".lc-st-sheet .lc-st-group")?.parentElement;
    if (!page) return;
    const grows = new ResizeObserver(bring);
    const stop = () => (grows.disconnect(), clearTimeout(t), MOVES.forEach((m) => window.removeEventListener(m, stop, true)));
    const t = window.setTimeout(stop, 2500);
    grows.observe(page);
    MOVES.forEach((m) => window.addEventListener(m, stop, true));
  });
}

/** One computer's page: how it stands, how it is reached and the Liner Code it runs; then, by what it is for, its sessions, its bots and the keys it may use; and Forget. */
function MachinePage({ m, stands, lives, hasBots, now, onAdd, onOwn, onFinish }: { m: Machine; stands: ReturnType<ReturnType<typeof useMachines>["stands"]>; lives: Dweller[]; hasBots: boolean; now: number; /** Sets it up for its other part too: the same machine, by its SSH target. */ onAdd: (target: string, use: "sessions" | "bots") => void; /** Add over SSH, from the warning about bots on Instabox's free plan. */ onOwn: () => void; onFinish: (b: InstaboxBox) => void }) {
  useInsideName(m.name);
  const { server, box } = m;
  // Deleted at Instabox, or another account's, it has nothing to set: its page says so, who lives there, and Forget.
  const gone = box?.stands === "gone" || elsewhere(box);
  const c = gone ? undefined : m.computer;
  const tools = useEnvTools(c?.id);
  const outside = useEngine((x) => x.settings.outside === true);
  const reach = useEngine((x) => x.settings.mcpReach);
  // Forget, once it is pressed, and when: the row then says what goes and what that computer was given.
  const [sure, setSure] = useState<number | null>(null);
  // One made at Instabox is set up through its own steps, never through the person's ssh.
  const target = box ? undefined : (c?.ssh?.target ?? server?.target);
  const version = c ? c.facts?.version : server?.version;
  const twice = c?.twoCopiesAt && now - c.twoCopiesAt < TWO_COPIES_MS ? c.twoCopiesAt : 0;
  // The change comes back as a `computers` event with the whole list (engine.ts keeps it), so nothing is held here.
  const update: Update = (patch) => c && void rpc("computers.update", { id: c.id, ...patch }).catch(fail);
  const word = stands.tip ? stands.tip.replace(/\.?$/, ".") : "";
  // Its keys and its sign-ins are its sessions' and its bots' alike. The part for sessions of an older Liner Code runs on the keys alone.
  const bots = gone ? undefined : server;
  const signed = tools?.tools.filter((t) => t.kind === "signin") ?? NONE;
  const older = Boolean(tools && !tools.switches);
  // Asked for at one of its parts, as the page opens or while it is open already.
  useEffect(() => {
    bringPart();
    window.addEventListener("lc:open-settings", bringPart);
    return () => window.removeEventListener("lc:open-settings", bringPart);
  }, []);
  return (
    <>
      {box && <BoxNow key={box.id} box={box} working={stands.working} onFinish={() => onFinish(box)} />}
      {!gone && (
        <Section title={box && "The computer"}>
          {twice > 0 && <ActionRow title="Its key was used twice" note={<span className="lc-st-whole" data-tone="warn">From two places at once at {clockAt(twice, now)}. If that wasn’t you, forget it and revoke its keys.</span>} action="Forget…" onAct={() => (box ? document.querySelector('[data-title="Leaving"]')?.scrollIntoView({ block: "center" }) : setSure(performance.now()))} />}
          {!box && <FactRow title={stands.word} note={<span className="lc-st-whole">{word || (c ? factsLine(c.facts) : `Your server. It keeps going with ${os.here} closed.`)}</span>} fact={stands.working ? `${stands.working} running` : undefined} />}
          {c && <NameRow name={c.name} onName={(name) => update({ name })} />}
          {box ? <BoxRows box={box} /> : target ? <FactRow title="Reached over SSH" note="A private tunnel. No port is open there." fact={<Mono>ssh {target}</Mono>} /> : <FactRow title="Paired with a code" note={reachSaid(outside, reach)} />}
          <LinerRow id={m.id} name={m.name} computer={c} server={bots} tools={tools} version={version} />
        </Section>
      )}

      {(bots || signed.length > 0) && (
        <Section title="Signed in there" anchor="there-sign-ins" note={bots && c && older ? "For your bots there. Your sessions can use them once Liner Code there is updated." : forWhom(Boolean(c), Boolean(bots))}>
          {bots && box ? <BoxSigns box={box} server={bots} /> : <div className="lc-ibx-tools">{bots ? <OwnSigns server={bots} /> : <SignsThere computer={c!} tools={signed} />}</div>}
        </Section>
      )}
      {(c || bots) && <MayUse c={mayUse(c, bots)} update={c ? update : (patch) => void rpcMac("servers.mayUse", { id: bots!.id, ...patch }).catch(fail)} who={bots?.facts && !bots.facts.models ? (c ? "For your sessions there. Its bots can use them once Liner Code there is updated." : "Its bots can use them once Liner Code there is updated, in Where bots live.") : forWhom(Boolean(c), Boolean(bots))} there={[...(tools?.tools ?? []), ...(bots?.facts?.models ?? [])]} sessions={Boolean(c)} bots={Boolean(bots)} codex={(c?.facts?.platform ?? "linux") === "linux" && (Boolean(bots?.facts?.tools.some((t) => t.id === "codex" && t.installed)) || signed.some((t) => t.id === "codex"))} />}
      {(c || bots) && <CliThere name={m.name} on={mayUse(c, bots).linerCli === true} there={[...(tools?.tools ?? []), ...(bots?.facts?.models ?? [])]} fits={c?.facts ? linerCliFits(c.facts.platform, c.facts.arch) : bots?.facts ? linerCliFits("linux", bots.facts.arch) : true} update={c ? update : (patch) => void rpcMac("servers.mayUse", { id: bots!.id, ...patch }).catch(fail)} />}

      {c ? (
        <Section title="Its sessions">
          <ChoiceRow<Access> title="Start at" note={`Higher lets it work on while ${os.here} is off.`} words="access level permissions" value={c.access} options={LEVELS.map((l) => ({ value: l.id, label: l.label, hint: l.note }))} onPick={(access) => update({ access })} />
          {/* A server added over SSH has no bot on it to answer. */}
          {!c.ssh && <SwitchRow title="Let the bot answer asks" note={c.botAnswers ? "It decides, not you." : "Every ask waits for you here."} checked={c.botAnswers} onChange={(botAnswers) => update({ botAnswers })} />}
        </Section>
      ) : (
        target && (
          <Section title="Its sessions">
            <ActionRow title="Let sessions run there" note="Yours can’t yet. Set it up for them too." action="Set up" onAct={() => onAdd(target, "sessions")} />
          </Section>
        )
      )}

      {box ? <BoxBots box={box} server={server} lives={lives} onOwn={onOwn} /> : server ? (
        <Section title="Its bots">
          <OpenRow title="Where bots live" note={lives.length ? `${joinNames(lives.map((b) => b.name))}. Update and Forget are there too.` : "None yet. Turn on Always on in a bot’s settings."} value={lives.length || undefined} onOpen={() => openBotPlaces()} />
        </Section>
      ) : (
        target &&
        hasBots && (
          <Section title="Its bots">
            <ActionRow title="Let bots live there" note={`They go on with ${os.here} closed.`} action="Set up" onAct={() => onAdd(target, "bots")} />
          </Section>
        )
      )}

      {box ? <BoxLeaving box={box} computer={m.computer} server={server} lives={lives.map((b) => b.name)} /> : c && <Forget c={c} sure={sure} setSure={setSure} />}
    </>
  );
}

type Update = (patch: { name?: string; endpoints?: string[]; botAnswers?: boolean; keepKeys?: boolean; access?: Access; opencodeGo?: boolean; linerCli?: boolean }) => void;

/** Its name, changed in place: kept as you leave the field or press Enter, dropped by Escape. */
function NameRow({ name, onName }: { name: string; onName: (name: string) => void }) {
  const dropped = useRef(false);
  const keep = (el: HTMLInputElement) => {
    const n = el.value.trim();
    if (dropped.current || !n) el.value = name;
    else if (n !== name) onName(n);
    dropped.current = false;
  };
  return (
    <Row title="Name" note="In lists and menus." words="rename">
      <input className="lc-input lc-cmp-name" key={name} defaultValue={name} maxLength={60} aria-label={`A name for ${name}`} onBlur={(e) => keep(e.currentTarget)} onKeyDown={(e) => (e.key === "Enter" ? e.currentTarget.blur() : e.key === "Escape" ? (e.preventDefault(), (dropped.current = true), e.currentTarget.blur()) : undefined)} />
    </Row>
  );
}

/**
  Liner Code Cli there: put on that computer by its own Liner Code at a press, with no terminal, and taken off again. It runs the models of the endpoints
  above. `there`: what its sessions and its bots each say of it. `fits`: there is a build for that computer, as far as it is known.
*/
function CliThere({ name, on, there, fits, update }: { name: string; on: boolean; there: readonly ComputerTool[]; fits: boolean; update: (patch: { linerCli: boolean }) => void }) {
  const said = there.filter((t) => t.id === LINER_CLI_PROVIDER);
  const failed = said.find((t) => t.why === "failed");
  const ready = said.find((t) => !t.why);
  // Said to be there once it runs, or once it only wants for a key: its program is there then.
  const stands = failed ? <Trouble tone="warn">{failed.detail ?? "It couldn’t be installed there."}</Trouble> : ready ? `Installed. ${plural(ready.models.length, "model")}.` : said.some((t) => t.why === "no-key") ? "Let it use an API endpoint above, and it runs its models." : said.some((t) => t.why === "refused") ? "Its key was refused." : "Being installed.";
  return (
    <Section title="Tools on it" anchor="there-tools">
      {!on && !fits ? (
        <FactRow title="Liner Code Cli" note={`It can’t run on ${name}’s processor yet.`} />
      ) : (
        <ActionRow title="Liner Code Cli" note={on ? stands : "Runs on the API endpoints above."} words="cli terminal agent install vps server" action={on ? "Remove" : "Install"} onAct={() => update({ linerCli: !on })} />
      )}
    </Section>
  );
}

const OwnSigns = ({ server }: { server: BotServer }) => <ServerTools server={server} {...useServerSaid(server.id)} />;

/**
  Which of your keys go to it: OpenCode Go's, each API endpoint's, and whether they stay there. One set of switches for its sessions and its bots
  (`who` says which it has), and each says in its own row when that computer can't run on it now (`there`: what its sessions and its bots each say).
*/
function MayUse({ c, update, who, there, sessions, bots, codex }: { c: ServerMayUse; /** Sessions run there. */ sessions: boolean; update: (patch: Partial<ServerMayUse>) => void; who: string; there: readonly ComputerTool[]; /** Bots can live there. */ bots: boolean; /** Codex is installed there, on Linux. */ codex: boolean }) {
  const all: Endpoint[] = useEngine((x) => x.settings.endpoints) ?? NONE;
  const endpoints = givable(all, sessions);
  const keys = useEngine((x) => x.keys);
  const { go, refused, again } = useGoSource(keys);
  const using = new Set(c.endpoints);
  const use = (id: string, on: boolean) => update({ endpoints: on ? [...c.endpoints.filter((x) => x !== id), id] : c.endpoints.filter((x) => x !== id) });
  // Turned away as opencode.ai says of the key itself, or as that computer met it at work.
  const goTrouble = refused ? keyTrouble([{ id: GO_KEY, kind: "go", label: "", models: [], why: "refused" }], "opencode.ai") : c.opencodeGo ? keyTrouble(there.filter((t) => t.id === GO_KEY), "opencode.ai") : undefined;
  return (
    <Section title="Keys it may use" anchor="there-keys" note={who}>
      {/* With no key to send, the engine refuses to turn it on: the switch says so before it is pressed. One already on stays switchable, to turn off. */}
      <SwitchRow title="OpenCode Go" note={goTrouble ? <Trouble tone={goTrouble.tone}>{goTrouble.line}</Trouble> : c.opencodeGo ? "Your plan’s own key. It can’t be capped." : go === "liner" ? "With the Go key you gave Liner." : go === "opencode" ? `With OpenCode’s sign-in on ${os.here}.` : go === "none" ? "No Go key here yet." : "Looking for a Go key."} checked={c.opencodeGo} disabled={!c.opencodeGo && go !== "liner" && go !== "opencode"} onChange={(opencodeGo) => update({ opencodeGo })} />
      {(go === "none" || goTrouble?.refused) && <GoKey instead={goTrouble?.refused} onSaved={again} />}
      {endpoints.map((e) => {
        const keyless = !keys.includes(endpointKey(e.id));
        const trouble = using.has(e.id) ? keyTrouble(there.filter((t) => t.id === e.id), e.label) : undefined;
        const note = trouble ? (
          <Trouble tone={trouble.tone}>
            {trouble.line}
            {/* An endpoint's key is one for every computer, on its own page: a new one goes to each by itself. */}
            {trouble.refused && (
              <button type="button" className="lc-ways-l l-focus" onClick={() => openPlace(`tool:${ENDPOINT_TOOL[e.protocol]}.${e.id}`)}>
                Put a new one in
              </button>
            )}
          </Trouble>
        ) : (
          `${PROTOCOL[e.protocol]}.${keyless ? ` No key on ${os.here}.` : ""}`
        );
        return <SwitchRow key={e.id} title={e.label} note={note} checked={using.has(e.id)} onChange={(on) => use(e.id, on)} />;
      })}
      {/* With Go on it works through your plan, so no endpoint is no warning: it is only said that none was given. */}
      {!endpoints.length && <OpenRow title="No API endpoints yet" note={c.opencodeGo ? "Add one to give it more models." : "Add one, and it can run its models."} value="Agent tools" onOpen={() => openPlace("tools")} />}
      <SwitchRow title="Keep keys there" note={<span className="lc-st-whole">{keepKeysLine(c.keepKeys, os.here, { bots, codex })}</span>} checked={c.keepKeys} onChange={(keepKeys) => update({ keepKeys })} />
    </Section>
  );
}

/** Why a key isn't at work there, in its row's line, whole. */
const Trouble = ({ tone, children }: { tone?: "warn"; children: ReactNode }) => (
  <span className="lc-st-whole" data-tone={tone} role="status">
    {children}
  </span>
);

/*
  Forget can't be undone (its key stops working and its sessions here go), so it asks first, and says what that computer
  was given: it may still hold copies of those keys, which only their providers can take back. The toast after says it
  again and stays long enough to read the list.
*/
function Forget({ c, sure, setSure }: { c: Computer; sure: number | null; setSure: (at: number | null) => void }) {
  const endpoints = useEngine((x) => x.settings.endpoints) ?? NONE;
  const held = keysGiven(c, endpoints);
  const heldLine = held.length ? `It was given ${listed(held)}. ${REVOKE}` : "It was given no keys.";
  // The second click of a double-click lands where Forget it has just come up, and never counts (confirm.ts). It waits as long as the list takes to read.
  const press = () => confirmPress(sure, performance.now(), undefined, Infinity) === "do" && forget();
  const forget = () =>
    void rpc("computers.forget", { id: c.id })
      .then(() => (toast(`${c.name} is forgotten`, held.length ? { description: `It was given ${listed(held)}. ${REVOKE}`, duration: 12_000 } : { description: "Its key stopped working, and its sessions here are gone." })))
      .catch(fail);
  const box = useRef<HTMLDivElement>(null);
  // Asked for from the warning at the page's top, the question is brought up.
  useEffect(() => {
    if (sure !== null) box.current?.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" });
  }, [sure]);
  return (
    <div ref={box}>
      <Section>
        {sure !== null ? (
          <Row title={`Forget ${c.name}?`} note={<span className="lc-st-whole" role="alert">Its key stops working and its sessions here go. {heldLine}</span>}>
            <SmallButton onClick={() => setSure(null)}>Keep it</SmallButton>
            <SmallButton danger onClick={press}>
              Forget it and its sessions
            </SmallButton>
          </Row>
        ) : (
          <ActionRow title={`Forget ${c.name}`} note="Its key stops working and its sessions here go." action="Forget…" onAct={() => setSure(performance.now())} />
        )}
      </Section>
    </div>
  );
}

/**
  No Go key yet, or one that was turned away (`instead`): a field to paste one, kept the way an endpoint's key is (the app's keychain, then the
  engine's memory), or, with none yet and while Liner Code may not read OpenCode's sign-in, the way to agree to that, in the words the app
  already asks with. One pasted here goes before OpenCode's own.
*/
function GoKey({ instead, onSaved }: { instead?: boolean; onSaved: () => void }) {
  const readGoKey = useEngine((x) => x.settings.readGoKey === true);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const keep = async () => {
    const k = key.trim();
    if (!k) return;
    setBusy(true);
    try {
      await bridge.keychainSet(`key:${GO_KEY}`, k);
      await rpc("keys.set", { provider: GO_KEY, key: k });
      setKey("");
      onSaved();
      toast.success("Go key saved", { description: `Kept in ${os.keyStore()}.` });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Row title={instead ? "A new Go key" : "Go key"} note={`Kept in ${os.keyStore()}.`}>
        <input className="lc-input lc-cmp-key" type="password" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void keep()} placeholder="Paste your OpenCode Go key" spellCheck={false} autoComplete="off" aria-label="Your OpenCode Go key" />
        <SmallButton disabled={!key.trim() || busy} onClick={() => void keep()}>
          Save
        </SmallButton>
      </Row>
      {instead ? null : readGoKey ? (
        <FactRow title="OpenCode’s sign-in" note={`OpenCode on ${os.here} isn’t signed in to Go.`} />
      ) : asking ? (
        <ActionRow title="OpenCode’s sign-in" note={<span className="lc-st-whole">Liner Code can read the Go key OpenCode saved on {os.here}, and send it only to opencode.ai, to ask what’s left, and to a computer you let use Go. It doesn’t read that sign-in until you agree.</span>} action="Read the Go key" onAct={() => save({ readGoKey: true })} />
      ) : (
        <ActionRow title="OpenCode’s sign-in" note={`Or use the one on ${os.here}.`} action="Use it…" onAct={() => setAsking(true)} />
      )}
    </>
  );
}
