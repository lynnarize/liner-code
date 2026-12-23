/*
  Settings › Computers and devices (it was Environments; the place keeps its id, "computers"): where your sessions and bots run.
  One list: This Mac, where sessions run unless you pick another place under the message box; and your other computers, one row for
  each machine, whether your sessions can run on it (contracts/src/computers.ts), bots live on it (contracts/src/servers.ts,
  whose own pop-up opens from there) or both; one that has one of the two offers the other. Under it the ways to add one, and where
  new sessions run and new bots live. Each
  computer's row: how it is reached (over SSH, which this Mac set up and keeps a
  tunnel to, or paired with a code, which calls this Mac through Liner MCP's listener) and the Liner Code it runs, what it
  is or is doing, and how it stands; a press opens its settings under it (which of your API endpoints it may use, whether a
  bot may answer asks, whether it keeps the keys and where its sessions start). Add a computer opens a pop-up of its own
  (AddEnvironment.tsx). Under the list the map of where sessions run (Liner Code on this Mac on the left, a card per
  computer on the right, a line between them that says how it reaches this Mac and whether it is in use, on standby or
  offline), and where sessions apps start through Liner MCP run. The engine holds the rest (engine/src/computers.ts,
  ssh-env.ts). Each environment's sessions show in the sidebar as a project of their own.
*/
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Access, BotServer, Computer, Endpoint, EndpointProtocol, GoKeySource, McpReach, SshLink, Thread } from "@contracts";
import { endpointKey, GO_KEY } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { Segmented } from "@liner/components/segmented/segmented";
import { openBotPlaces } from "../bots/places-nav";
import { joinNames } from "../bots/server-words";
import { liveBots } from "../bots/words";
import { thereOnly } from "../bots/server-page";
import { rpc, useEngine } from "../engine";
import { AWAKE_MS, clockAt, useEvery } from "../mirror";
import { I, StateMark } from "../icons";
import { accessOf, ago, plural } from "../model";
import * as os from "../os";
import { copyText, NamedSwitch, Pop, Row as MenuRow, saidCopied, Tag, Unfold, UnfoldRows } from "../ui";
import { Choice } from "./LinerMcp";
import { Box, Boxes, HostTile, Row, RowMore, Section, SubRow } from "./parts";
import { AddEnvironment, type Way } from "./AddEnvironment";
import { useLinks } from "./env-links";
import { ADD_ENV_KEY, oneEach, envState, factsLine, osName, RUNNERS, isBehind, lineState, reachLine, serverState, sessionsLine, thisMacLine, workingOn, type LineState } from "./environments.ts";
import "./liner-mcp.css";
import "./computers.css";
import "./environments.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const copy = (text: string, said?: string) => void copyText(text).then((ok) => ok && saidCopied(said));
/** Another place in Settings, opened over this one (Liner MCP, Agent tools). */
const openPlace = (place: string) => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: place }));
const NONE: never[] = [];

/** The levels a computer's sessions may start at, by the names the rest of the app gives them, lowest first. */
const LEVELS = (["read", "ask", "edits", "auto", "review", "full"] as const).map(accessOf);
/** Each protocol by the name Agent tools gives it; Responses runs through Codex, which that computer doesn't fetch yet. */
const PROTOCOL: Record<EndpointProtocol, string> = { anthropic: "Anthropic Messages", responses: "OpenAI Responses", chat: "OpenAI Chat Completions" };
/** What a computer is (factsLine), its system's short name and its tools' names: environments.ts, so a test reads them. */
export { factsLine };
/** Awake, or asleep since it was last heard from. */
export function stateLine(seenAt: number | undefined, now: number) {
  if (seenAt && now - seenAt < AWAKE_MS) return "Awake";
  if (!seenAt) return "Asleep · not heard from yet";
  const when = ago(seenAt, now);
  return `Asleep · last seen ${/^\d+[mh]$/.test(when) ? `${when} ago` : when}`;
}


/**
  Where the Go key a computer would get comes from (one pasted into Liner Code, or OpenCode's own sign-in here once you
  agreed to its being read), asked again whenever a key or that agreement changes.
*/
function useGoSource(keys: string[]) {
  const readGoKey = useEngine((x) => x.settings.readGoKey === true);
  const pasted = keys.includes(GO_KEY);
  const [go, setGo] = useState<GoKeySource["source"] | null>(null);
  useEffect(() => {
    let live = true;
    void rpc("computers.goSource", {}).then((r) => live && setGo(r.source)).catch(() => live && setGo("none"));
    return () => void (live = false);
  }, [readGoKey, pasted]);
  return go;
}

export function ComputersPlace() {
  const list = useEngine((x) => x.computers);
  const threads = useEngine((x) => x.threads);
  const endpoints = useEngine((x) => x.settings.endpoints) ?? NONE;
  const keys = useEngine((x) => x.keys);
  const version = useEngine((x) => x.version);
  const go = useGoSource(keys);
  const links = useLinks(list);
  const servers = useEngine((x) => x.servers);
  const serverBots = useEngine((x) => x.serverBots);
  const serverLinks = useEngine((x) => x.serverLinks);
  const all = useEngine((x) => x.bots);
  const usual = useEngine((x) => x.settings.newSessionsOn);
  const bots = liveBots(all);
  // The pop-up, by the way it opens on.
  const [adding, setAdding] = useState<{ way: Way; target?: string; use?: "sessions" | "bots" } | null>(null);
  const now = useEvery(15_000);
  // Home's place chip asks for the dialog as it opens Settings here (environments.ts ADD_ENV_KEY): taken once.
  useEffect(() => {
    const asked = sessionStorage.getItem(ADD_ENV_KEY);
    if (!asked) return;
    sessionStorage.removeItem(ADD_ENV_KEY);
    setAdding({ way: "ssh", ...(asked === "1" ? {} : { target: asked, use: "sessions" as const }) });
  }, []);
  // The environment whose settings are open under its row; a card on the map, or Change in the dialog, opens one and brings it up.
  const [open, setOpen] = useState<string | null>(null);
  const [toward, setToward] = useState<string | null>(null);
  useEffect(() => {
    if (!toward) return;
    document.querySelector(`[data-computer="${CSS.escape(toward)}"]`)?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    setToward(null);
  }, [toward]);
  const openEnv = (id: string) => (setOpen(id), setToward(id));
  const others = list.length + servers.length > 0;
  // Who lives on a server: this Mac's record of those that moved there, and those made there.
  const livesOn = (id: string) => [...bots.filter((b) => b.lives?.on === id).map((b) => b.name), ...thereOnly({ bots: all, servers, serverBots }).filter((b) => b.lives?.on === id).map((b) => b.name)];
  const rows = oneEach(list, servers);
  const add = (target: string, use: "sessions" | "bots") => setAdding({ way: "ssh", target, use });
  return (
    <>
      <Section
        title="Your computers"
        anchor="computers"
        note={sessionsLine(list.find((c) => c.id === usual)?.name, os.here)}
        end={
          others && (
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => setAdding({ way: "ssh" })}>
              <I.plus size={14} />
              Add a computer
            </button>
          )
        }
      >
        <Row lead={<span className="lc-st-mark"><I.laptop size={16} /></span>} title={os.Here} note={thisMacLine(bots.filter((b) => !b.lives).map((b) => b.name), threads)}>
          <span className="lc-quiet">Here</span>
        </Row>
        <UnfoldRows className="lc-st-unrows">{rows.map(({ computer: c, server: s }) => c ? (
          <div key={c.id} className="lc-cmp-one" data-computer={c.id}>
            <ComputerRow c={c} server={s} lives={s ? livesOn(s.id) : undefined} onBots={c.ssh && (bots.length > 0 || servers.length > 0) ? () => add(c.ssh!.target, "bots") : undefined} now={now} endpoints={endpoints} keys={keys} go={go} link={links[c.id]} working={workingOn(c.id, threads)} here={version} open={open === c.id} onOpen={() => setOpen(open === c.id ? null : c.id)} />
          </div>
        ) : s ? (
          <ServerRow key={s.id} s={s} link={serverLinks[s.id]?.state} error={serverLinks[s.id]?.error} bots={livesOn(s.id)} onSessions={() => add(s.target, "sessions")} />
        ) : null)}</UnfoldRows>
      </Section>
      <Section title="Ways to add one" anchor="add" bare>
        <Boxes>
          <Box
            lead={<HostTile><I.terminal size={16} /></HostTile>}
            title="Your own server"
            note="Any Linux machine you reach over SSH: a VPS, a box at home. Liner Code sets itself up there and links back privately, with no open port."
            foot={
              <span className="lc-cmp-ways">
                <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => setAdding({ way: "ssh" })}>
                  Add over SSH
                </button>
                <button type="button" className="lc-linkbtn l-focus" title={`For one you can't reach over SSH, such as the computer a cloud bot runs on: it calls ${os.here} with a one-time code`} onClick={() => setAdding({ way: "code" })}>
                  or pair with a code
                </button>
              </span>
            }
          />
          <Box lead={<HostTile><I.bolt size={16} /></HostTile>} title="Make me a server" note="Liner makes one on your own hosting account and sets it up. You pay the host directly." foot={<Tag tone="muted">Soon</Tag>} />
          <Box
            lead={<HostTile><I.cloud size={16} /></HostTile>}
            title="Liner Cloud"
            note="A computer from us, with models included. Nothing to set up or look after."
            foot={
              <span className="lc-cmp-ways">
                <Tag tone="muted">Soon</Tag>
                <button type="button" className="lc-linkbtn l-focus" onClick={() => openPlace("plan")}>
                  See plans
                </button>
              </span>
            }
          />
        </Boxes>
      </Section>
      <NewOnes list={list} servers={servers} hasBots={bots.length > 0 || servers.length > 0} />
      {list.length > 0 && (
        <Section title="Where sessions run" anchor="map" note={`Liner Code on ${os.here}, and the computers that report to it. Each one's sessions show in the sidebar as a project of their own.`} flush>
          <ComputerMap list={list} links={links} threads={threads} now={now} onOpen={openEnv} onAdd={() => setAdding({ way: "ssh" })} />
        </Section>
      )}
      <AppSessions list={list} />
      {adding && <AddEnvironment start={adding.way} target={adding.target} use={adding.use} onClose={() => setAdding(null)} onOpenEnv={openEnv} />}
    </>
  );
}

/** Where new ones go: Home starts on the computer named here, and New bot on the server. Each is changed there for one. With one place there is nothing to pick. */
function NewOnes({ list, servers, hasBots }: { list: Computer[]; servers: BotServer[]; hasBots: boolean }) {
  const sessions = useEngine((x) => x.settings.newSessionsOn);
  const botsOn = useEngine((x) => x.settings.newBotsOn);
  // "" is this Mac: the engine reads it as no choice.
  const pick = (patch: { newSessionsOn: string } | { newBotsOn: string }) => void rpc("settings.save", patch).catch(fail);
  const place = (label: string, value: string | undefined, all: { id: string; name: string }[], on: (id: string) => void) => (all.length ? <Choice label={label} value={all.some((x) => x.id === value) ? value! : ""} options={[{ value: "", label: os.Here }, ...all.map((x) => ({ value: x.id, label: x.name }))]} onPick={on} /> : <span className="lc-quiet">{os.Here}</span>);
  return (
    <Section title={hasBots ? "New sessions and bots" : "New sessions"} anchor="new-on">
      <Row title="New sessions run on" note="Pick another for one session under the message box.">
        {place("Where new sessions run", sessions, list, (id) => pick({ newSessionsOn: id }))}
      </Row>
      {hasBots && (
        <Row title="New bots live on" note={`A server keeps them going with ${os.here} closed. Pick another for one bot in New bot, under Advanced.`}>
          {place("Where new bots live", botsOn, servers, (id) => pick({ newBotsOn: id }))}
        </Row>
      )}
    </Section>
  );
}

/**
  One of your servers, where bots live: who is on it and how its link stands. A press opens Where bots live, the pop-up that has its
  facts, its tools' sign-ins, Update and Forget (bots/BotPlaces.tsx), so nothing about a server is set in two places.
*/
function ServerRow({ s, link, error, bots, onSessions }: { s: BotServer; link?: SshLink["state"]; error?: string; bots: string[]; /** Sets it up for your sessions too. */ onSessions: () => void }) {
  const state = serverState(link);
  return (
    <div className="lc-st-row lc-env-row">
      <button type="button" className="lc-env-main l-focus" title="Open where bots live" onClick={() => openBotPlaces()}>
        <span className="lc-st-mark">
          <I.server size={16} />
        </span>
        <span className="lc-st-t">
          <b>{s.name}</b>
          <small>
            <span>{`Your server · keeps going with ${os.here} closed · ${bots.length ? joinNames(bots) : "no bots on it yet"}`}</span>
          </small>
        </span>
      </button>
      <span className="lc-st-c">
        <span className="lc-env-state" title={error}>
          <StateMark state={state.mark} size={14} />
          {state.word}
        </span>
        <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" title={`Your sessions can't run on ${s.name} yet`} onClick={onSessions}>
          Let sessions run there
        </button>
        <I.chevR size={14} className="lc-env-go" />
      </span>
    </div>
  );
}

/** How a computer reaches this Mac, as its line's label says it: the way in Liner MCP has from the internet. */
function reachWord(outside: boolean, reach: McpReach | undefined) {
  if (!outside) return "Liner MCP off";
  return reach === "tailscale" ? "Funnel" : reach === "cloudflare" ? "Cloudflare" : reach === "own" ? "own address" : `${os.here} only`;
}
/**
  A line's look, from the one state the list's row says (environments.ts envState): offline (dashed) while it sleeps or its
  tunnel is down, whatever its sessions last said (a mirror keeps the state it had when the computer went quiet); else in use
  while one of its sessions runs or waits on you, and on standby while it is idle.
*/
const lineOf = (c: Computer, link: SshLink | undefined, threads: Thread[], now: number): LineState => lineState(envState(c, link, workingOn(c.id, threads), now));
const LINE_SAID: Record<LineState, string> = { use: "In use", standby: "Standby", off: "Offline" };
/** A computer's card's quiet line: its system, and the ways it works (OpenCode Go, the tools it fetched). */
const cardLine = (c: Computer) => [c.facts ? osName(c.facts) : "Not heard from yet", ...(c.opencodeGo ? ["OpenCode Go"] : []), ...(c.facts?.runners ?? []).filter((r) => !(c.opencodeGo && r === "opencode")).map((r) => RUNNERS[r] ?? r)].join(" · ");

/**
  The map: Liner Code on this Mac as a pill on the left, a card per computer on the right, and a line from the pill to each
  card, drawn where the cards really are (measured, so a long name or a narrow window keeps them joined). On each line a
  small label says how that computer reaches this Mac; the line's look says whether it is in use, on standby or offline,
  as the legend at the foot says. A card opens that computer's settings in the list.
*/
function ComputerMap({ list, links, threads, now, onOpen, onAdd }: { list: Computer[]; links: Record<string, SshLink>; threads: Thread[]; now: number; onOpen: (id: string) => void; onAdd: () => void }) {
  const outside = useEngine((x) => x.settings.outside === true);
  const reach = useEngine((x) => x.settings.mcpReach);
  const canvas = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<{ id: string; d: string; x: number; y: number }[]>([]);
  const ids = list.map((c) => c.id).join(",");
  useLayoutEffect(() => {
    const box = canvas.current;
    if (!box) return;
    const draw = () => {
      const b = box.getBoundingClientRect();
      const node = box.querySelector(".lc-cmp-node")?.getBoundingClientRect();
      if (!node) return;
      const x1 = node.right - b.left;
      const y1 = node.top + node.height / 2 - b.top;
      setLines(
        [...box.querySelectorAll<HTMLElement>("[data-card]")].map((el) => {
          const r = el.getBoundingClientRect();
          const x2 = r.left - b.left;
          const y2 = r.top + r.height / 2 - b.top;
          const mid = (x1 + x2) / 2;
          return { id: el.dataset.card!, d: `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`, x: mid, y: (y1 + y2) / 2 };
        }),
      );
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(box);
    return () => ro.disconnect();
  }, [ids]);
  const word = reachWord(outside, reach);
  return (
    <div className="lc-cmp-map">
      <div ref={canvas} className="lc-cmp-canvas">
        <svg className="lc-cmp-lines" aria-hidden>
          {lines.map((l) => {
            const c = list.find((x) => x.id === l.id);
            return <path key={l.id} d={l.d} data-state={c ? lineOf(c, links[c.id], threads, now) : "off"} />;
          })}
        </svg>
        <div className="lc-cmp-col">
          <span className="lc-cmp-colh">This app</span>
          <span className="lc-cmp-node">
            <I.laptop size={14} />
            Liner Code on {os.here}
          </span>
        </div>
        <div className="lc-cmp-col" data-right>
          <span className="lc-cmp-colh">Computers</span>
          {list.map((c) => {
            const state = lineOf(c, links[c.id], threads, now);
            const said = envState(c, links[c.id], workingOn(c.id, threads), now).word;
            return (
              <button key={c.id} type="button" className="lc-cmp-card l-focus" data-card={c.id} title="Open its settings" onClick={() => onOpen(c.id)}>
                <span className="lc-cmp-card-i">
                  <I.server size={14} />
                </span>
                <span className="lc-cmp-card-t">
                  <span className="lc-cmp-card-n">
                    <b>{c.name}</b>
                    <i className="lc-cmp-dot" data-state={state} aria-label={said} />
                  </span>
                  <small>{`${cardLine(c)} · ${said === "Asleep" && c.seenAt ? `Asleep since ${clockAt(c.seenAt, now)}` : said}`}</small>
                </span>
              </button>
            );
          })}
          {!list.length && (
            <button type="button" className="lc-cmp-card l-focus" data-none onClick={onAdd}>
              <span className="lc-cmp-card-i">
                <I.plus size={14} />
              </span>
              <span className="lc-cmp-card-t">
                <b>No other computer yet</b>
                <small>Add one to send its bot a code</small>
              </span>
            </button>
          )}
        </div>
        {lines.map((l) => (
          <span key={l.id} className="lc-cmp-via" style={{ left: l.x, top: l.y }}>
            {/* One added over SSH reaches this Mac through the tunnel this Mac keeps, not through Liner MCP. */}
            {list.find((x) => x.id === l.id)?.ssh ? "SSH" : word}
          </span>
        ))}
      </div>
      <div className="lc-cmp-legend">
        <span className="lc-cmp-keys">
          {(["use", "standby", "off"] as const).map((k) => (
            <span key={k} className="lc-cmp-key">
              <svg width="22" height="6" aria-hidden>
                <path d="M 1 3 H 21" data-state={k} />
              </svg>
              {LINE_SAID[k]}
            </span>
          ))}
        </span>
        <span>{plural(list.length, "machine")}</span>
      </div>
    </div>
  );
}

/**
  Where a session an app starts through Liner MCP runs (Settings.appSessionsOn): this Mac, a paired computer, or, while one
  is paired, ask each time (the bot asks in its chat). Once a computer is paired and nothing was picked yet, a one-time word
  offers the three: any answer picks, so it is not asked again.
*/
function AppSessions({ list }: { list: Computer[] }) {
  const on = useEngine((x) => x.settings.appSessionsOn);
  const pick = (appSessionsOn: string) => void rpc("settings.save", { appSessionsOn }).catch(fail);
  const value = on && (list.some((c) => c.id === on) || (on === "ask" && list.length > 0)) ? on : "mac";
  const options = [{ value: "mac", label: os.Here }, ...list.map((c) => ({ value: c.id, label: c.name })), ...(list.length ? [{ value: "ask", label: "Ask me each time" }] : [])];
  const first = list[0];
  return (
    <Section title="Sessions from apps" anchor="app-sessions">
      {first && on === undefined && (
        <div className="lc-mcp-fix lc-cmp-offer" data-tone="warn">
          <span>
            {first.name} is paired. Sessions that apps start through Liner MCP can run there instead of on {os.here}.
          </span>
          <span className="lc-mcp-acts">
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => pick(first.id)}>
              Run them on {first.name}
            </button>
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => pick("ask")}>
              Ask me each time
            </button>
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => pick("mac")}>
              Keep {os.here}
            </button>
          </span>
        </div>
      )}
      <Row title="Sessions apps start through Liner MCP run on" note={value === "ask" ? "The bot asks you in its chat where each session should run." : `Pick the bot's computer to keep its work off ${os.here}.`}>
        {options.length < 2 ? (
          <span className="lc-quiet">{os.Here}</span>
        ) : options.length > 3 ? (
          <Choice label="Sessions apps start run on" value={value} options={options} onPick={pick} />
        ) : (
          <Segmented size="sm" value={value} onValueChange={pick} options={options} aria-label="Sessions apps start run on" />
        )}
      </Row>
    </Section>
  );
}

/** A name over a quiet line (and a second when `n2` says more), for a sub-row whose switch needs a word on what it does. */
const Said = ({ t, n, n2 }: { t: ReactNode; n: ReactNode; n2?: ReactNode }) => (
  <span className="lc-cmp-said">
    <span>{t}</span>
    <small>{n}</small>
    {n2 && <small>{n2}</small>}
  </span>
);

/** Names in a sentence: "A", "A and B", "A, B and C". */
const listed = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/** Said with Forget, the first time and once it's done: what a computer could still have a copy of, and that only you can revoke it. */
const REVOKE = "Forget stops it fetching them again. If you think that computer was misused, revoke these at each provider too.";
/** A key used from two places within this long is still news on the row. */
const TWO_COPIES_MS = 24 * 3600_000;

/**
  One environment: its name (rename), how it is reached and the Liner Code it runs, what it is or is doing, how it stands
  as a mark and a word, Update when it runs an older Liner Code than this Mac, and its menu (Rename, Forget). A press on it
  opens under it what it may use and do. One added over SSH says how it is reached there, and has no bot to answer asks.
*/
function ComputerRow({ c, server, lives, onBots, now, endpoints, keys, go, link, working, here, open, onOpen }: { c: Computer; /** The same machine as a server bots live on, and who does. */ server?: BotServer; lives?: string[]; /** Sets it up for bots too, when you have any. */ onBots?: () => void; now: number; endpoints: Endpoint[]; keys: string[]; go: GoKeySource["source"] | null; link?: SshLink; working: number; here: string; open: boolean; onOpen: () => void }) {
  const state = envState(c, link, working, now);
  // Paired with a code, the word's tip says since when it sleeps; over SSH, the link's own sentence while it isn't connected.
  const tip = c.ssh ? state.tip : stateLine(c.seenAt, now);
  const behind = isBehind(c.facts?.version, here);
  // The change comes back as a `computers` event with the whole list (engine.ts keeps it), so nothing is held here.
  const update = (patch: { name?: string; endpoints?: string[]; botAnswers?: boolean; keepKeys?: boolean; access?: Access; opencodeGo?: boolean }) => void rpc("computers.update", { id: c.id, ...patch }).catch(fail);
  const [naming, setNaming] = useState<string | null>(null);
  // Escape drops the name; the field's blur as it goes away mustn't save it after all. React runs no blur for a field it
  // takes away, so the flag can outlive that Escape: Rename clears it as it starts, or the next name would be dropped too.
  const dropped = useRef(false);
  const rename = () => {
    if (dropped.current) return void ((dropped.current = false), setNaming(null));
    const n = naming?.trim();
    setNaming(null);
    if (n && n !== c.name) update({ name: n });
  };
  /*
    Forget can't be undone (its key stops working and its sessions here go), so it asks first, and says what that computer
    was given: it may still hold copies of those keys, which only their providers can take back. The toast after says it
    again and stays long enough to read the list.
  */
  const [sure, setSure] = useState(false);
  const held = [...c.endpoints.map((id) => endpoints.find((e) => e.id === id)?.label ?? id), ...(c.opencodeGo ? ["your OpenCode Go key"] : [])];
  const heldLine = held.length ? `It was given ${listed(held)}. ${REVOKE}` : "It was given no keys.";
  const forget = () =>
    void rpc("computers.forget", { id: c.id })
      .then(() => (toast(`${c.name} is forgotten`, held.length ? { description: `It was given ${listed(held)}. ${REVOKE}`, duration: 12_000 } : { description: "Its key stopped working, and its sessions here are gone." })))
      .catch(fail);
  const twice = c.twoCopiesAt && now - c.twoCopiesAt < TWO_COPIES_MS ? c.twoCopiesAt : 0;
  const using = new Set(c.endpoints);
  const use = (id: string, on: boolean) => update({ endpoints: on ? [...c.endpoints.filter((x) => x !== id), id] : c.endpoints.filter((x) => x !== id) });
  return (
    <>
      <div className="lc-st-row lc-env-row" data-open={open || undefined}>
        {naming !== null ? (
          <span className="lc-env-main">
            <span className="lc-st-mark">
              <I.server size={16} />
            </span>
            <span className="lc-st-input lc-mcp-rename">
              <input autoFocus value={naming} maxLength={60} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? rename() : e.key === "Escape" ? ((dropped.current = true), setNaming(null)) : undefined)} onBlur={rename} aria-label={`A name for ${c.name}`} />
            </span>
          </span>
        ) : (
          <button type="button" className="lc-env-main l-focus" aria-expanded={open} title={open ? "Close its settings" : "Open its settings"} onClick={onOpen}>
            <span className="lc-st-mark">
              <I.server size={16} />
            </span>
            <span className="lc-st-t">
              <b>{c.name}</b>
              <small>
                <span>{reachLine(c)}</span>
                <span>{[working ? `${plural(working, "session")} working` : factsLine(c.facts), ...(lives?.length ? [joinNames(lives)] : [])].join(" · ")}</span>
              </small>
            </span>
          </button>
        )}
        <span className="lc-st-c">
          <span className="lc-env-state" title={tip}>
            <StateMark state={state.mark} size={14} />
            {state.word}
          </span>
          {behind && (
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" title={`It runs Liner Code ${c.facts?.version}, and ${os.here} ${here}. Copies the command that updates it from ${os.here}.`} onClick={() => copy("liner update", `Copied: run liner update on ${c.name}`)}>
              Update
            </button>
          )}
          {/* Rename and Forget sit in its menu, as an app's do in Liner MCP; Forget opens its question under the row. */}
          <Pop label={`More for ${c.name}`} menu align="end" width={220} triggerClass="lc-ib" triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
            {(close) => (
              <>
                {/* The field takes the keyboard once the menu has given it back to its button. */}
                <MenuRow title="Rename" icon={<I.edit size={16} />} onPick={() => (close(), window.setTimeout(() => ((dropped.current = false), setNaming(c.name)), 0))} />
                <MenuRow title="Forget" note="Asks first" icon={<I.trash size={16} />} red onPick={() => (close(), setSure(true))} />
              </>
            )}
          </Pop>
        </span>
      </div>
      <Unfold open={twice > 0 && !sure}>
        <div className="lc-mcp-fix lc-cmp-note lc-cmp-two" data-tone="warn">
          <span>Its key was used from two places at once at {clockAt(twice, now)}. If that wasn't you, Forget it and revoke its keys.</span>
          <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => setSure(true)}>
            Forget
          </button>
        </div>
      </Unfold>
      <Unfold open={sure}>
        <div className="lc-mcp-fix lc-cmp-note" role="alert">
          <span>
            <b>Forget {c.name}?</b> Its key stops working and its sessions here go. {heldLine}
          </span>
          <span className="lc-mcp-acts">
            <button type="button" className="lc-btn" data-kind="danger" data-size="sm" onClick={forget}>
              Forget it and its sessions
            </button>
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => setSure(false)}>
              Keep it
            </button>
          </span>
        </div>
      </Unfold>
      <Unfold open={open}>
      <RowMore>
        {server ? (
          <SubRow title={<Said t={lives?.length ? "Bots live here too" : "Bots can live here too"} n={lives?.length ? `${joinNames(lives)}. They carry on with ${os.here} closed.` : "Move one from its page. None does yet."} />}>
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => openBotPlaces()}>
              Where bots live
            </button>
          </SubRow>
        ) : (
          onBots && (
            <SubRow title={<Said t="Bots" n={`Set it up once more for them, and they can live here with ${os.here} closed.`} />}>
              <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={onBots}>
                Let bots live here
              </button>
            </SubRow>
          )
        )}
        {c.ssh && (
          <SubRow title={<Said t="Reached over SSH" n={link?.state === "offline" ? (link.error ?? `${os.Here} can't reach it now.`) : `Through a tunnel ${os.here} keeps open itself. No port is open on that computer.`} />}>
            <code className="lc-st-code">ssh {c.ssh.target}</code>
          </SubRow>
        )}
        <SubRow
          title={
            <Said
              t={
                <>
                  OpenCode Go <span className="lc-cmp-quiet">· your Go plan</span>
                </>
              }
              n={go === "liner" ? "With the Go key you gave Liner Code" : go === "opencode" ? `With the key OpenCode signed in with on ${os.here}` : go === "none" ? "No Go key here yet" : "Looking for a Go key"}
              n2={c.opencodeGo ? "Your plan's own key; it can't be capped." : undefined}
            />
          }
        >
          {/* With no key to send, the engine refuses to turn it on: the switch says so before it is pressed. One already on stays switchable, to turn off. */}
          <NamedSwitch name={`${c.name} may use OpenCode Go`} checked={c.opencodeGo} disabled={!c.opencodeGo && go !== "liner" && go !== "opencode"} onCheckedChange={(opencodeGo) => update({ opencodeGo })} />
        </SubRow>
        {go === "none" && <GoKey />}
        <SubRow title={<Said t="API endpoints it may use" n="Their keys go to it, and no others." />}>{endpoints.length ? `${endpoints.filter((e) => using.has(e.id)).length} of ${endpoints.length}` : null}</SubRow>
        {endpoints.length ? (
          <div className="lc-cmp-eps">
            {endpoints.map((e) => {
              // Responses runs through Codex, which that computer can't run yet: one already on stays switchable, to turn off.
              const later = e.protocol === "responses";
              const keyless = !keys.includes(endpointKey(e.id));
              return (
                <SubRow key={e.id} title={<Said t={e.label} n={`${PROTOCOL[e.protocol]}${later ? " · not on that computer yet" : keyless ? ` · no key on ${os.here}` : ""}`} />}>
                  <NamedSwitch name={`${c.name} may use ${e.label}`} checked={using.has(e.id)} disabled={later && !using.has(e.id)} onCheckedChange={(on) => use(e.id, on)} />
                </SubRow>
              );
            })}
          </div>
        ) : (
          // With Go on it works through your plan, so no endpoint is no warning: it is only said that none was given.
          <SubRow title={c.opencodeGo ? <Said t="No API endpoints given to it" n="Add one in Agent tools to give it more models." /> : <Said t="No API endpoints yet" n="A computer works only through API endpoints you added, with their keys." />}>
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => openPlace("tools")}>
              Open Agent tools
            </button>
          </SubRow>
        )}
        {/* A server added over SSH has no bot on it to answer. */}
        {!c.ssh && (
          <SubRow title={<Said t="Let the bot answer asks" n="Off: every ask its agents make waits for you here." />}>
            <NamedSwitch name={`Let the bot on ${c.name} answer asks`} checked={c.botAnswers} onCheckedChange={(botAnswers) => update({ botAnswers })} />
          </SubRow>
        )}
        <SubRow title={<Said t="Keep keys on that computer" n={`On: kept in a file only its user can read, not encrypted, so it works while ${os.here} is off. Off: held in its memory only, and fetched again from ${os.here} when it starts.`} />}>
          <NamedSwitch name={`Keep keys on ${c.name}`} checked={c.keepKeys} onCheckedChange={(keepKeys) => update({ keepKeys })} />
        </SubRow>
        <SubRow title={<Said t="Its sessions start at" n={`A higher level lets it work on while ${os.here} is off.`} />}>
          <Choice label={`Where ${c.name}'s sessions start`} value={c.access} options={LEVELS.map((l) => ({ value: l.id, label: l.label, note: l.note }))} onPick={(access) => update({ access })} />
        </SubRow>
      </RowMore>
      </Unfold>
    </>
  );
}

/**
  No Go key yet: a field to paste one, kept the way an endpoint's key is (the app's keychain, then the engine's memory),
  or, while Liner Code may not read OpenCode's sign-in, the way to agree to that, in the words the app already asks with.
*/
function GoKey() {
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
      toast.success("Go key saved", { description: `Kept in ${os.keyStore()}.` });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="lc-cmp-go">
      <span className="lc-cmp-go-row">
        <span className="lc-st-input lc-cmp-go-in">
          <I.lock size={14} />
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void keep()} placeholder="Paste your OpenCode Go key" spellCheck={false} autoComplete="off" aria-label="Your OpenCode Go key" />
        </span>
        <button type="button" className="lc-btn" data-kind="plain" data-size="sm" disabled={!key.trim() || busy} onClick={() => void keep()}>
          Save
        </button>
      </span>
      {readGoKey ? (
        <small className="lc-cmp-quiet">OpenCode on {os.here} isn't signed in to Go, so there is no key to read.</small>
      ) : asking ? (
        <small className="lc-cmp-quiet">
          Liner Code can read the Go key OpenCode saved on {os.here}, and send it only to opencode.ai, to ask what's left, and to a computer you let use Go. It doesn't read that sign-in until you agree.{" "}
          <button type="button" className="lc-btn" data-kind="ink" data-size="sm" onClick={() => void rpc("settings.save", { readGoKey: true }).catch(fail)}>
            Read the Go key
          </button>
        </small>
      ) : (
        <button type="button" className="lc-linkbtn l-focus" onClick={() => setAsking(true)}>
          Or use OpenCode's sign-in on {os.here}
        </button>
      )}
    </div>
  );
}
