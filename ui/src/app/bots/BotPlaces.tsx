/*
  Where bots live: one dialog in the one-card shape, opened from the Bots + and from a bot's switch. Each computer is one card: its name, how
  it stands in a few words, and the bots on it by face and name. Under them two rows: Backups on this Mac, which says when they were last
  backed up here and opens the page about it (Backups.tsx), and Sign-ins and keys, whose line says only whether
  something is missing that a bot there needs, and which opens all that server says of itself (ServerTools.tsx): its tools with Sign in, a
  key of its own, which of your keys it may use, and its room. A computer at Instabox that pauses though the plan lets it stay on has a row
  with what that costs. Behind a server's ··· are Update (an older Liner Code than this Mac's) or Start (while it doesn't answer), making it
  the one bots go to where there are two, and Forget. Then This Mac, your phone (AddPhone.tsx), and Add a computer, which asks first which
  kind (KeepOn.tsx Ways): one at Instabox has a pop-up of its own, and a server turns this one to its hosts (your SSH config) and then the
  six steps, live, with the one fix each problem has, as Add an environment does; Update shows its run the same way. Every call is the Mac's
  own engine's (rpcMac), also from a server's window. Words: always-words.ts and server-words.ts.
*/
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Bot, BotServer, ServerRun, SshHost } from "@contracts";
import { SERVER_STEPS } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { readServerBots, rpcMac, takeAlwaysOn, useEngine } from "../engine";
import { I } from "../icons";
import * as os from "../os";
import { closeSheet, openSheet, useSheetParting } from "../sheet";
import { ConfirmDialog } from "../system";
import { CopyIcon, Pop, Row, Sep } from "../ui";
import { hostLine, pickerHosts, typedTarget, type ProblemAct } from "../settings/environments";
import { openEnvPage } from "../EnvModel";
import { BackupsPage, BackupsRow, useWhoIsThere } from "./Backups";
import { BotFace } from "./Face";
import { ForgetServer } from "./ForgetServer";
import { useGrow } from "./leaving";
import { liveBots } from "./words";
import { RunFoot, RunSteps } from "../settings/RunSteps";
import { ServerTools, useServerSaid } from "./ServerTools";
import { BotsFree, useBox, useWarnBots } from "../settings/InstaboxParts";
import { elsewhere } from "../settings/instabox-words.ts";
import { computerOfServer } from "../settings/environments.ts";
import { couldBeHome, goesAlong, hereLine, isHome, keepsThere, napsRow, needsLine, saysGo, standsLine } from "./always-words";
import { PhoneRow } from "./AddPhone";
import { GoThere } from "./GoThere";
import { Ways } from "./KeepOn";
import { keepThere } from "./keep-there";
import { openBotPlaces } from "./places-nav";
import { bringUp, factsLine, forgetFirst, forgetWords, nowFace, serverBehind, serverProblemWords, serverStepNote, serverStepWords } from "./server-words";
import "../settings/environments.css";
import "./bots.css";
import "./always.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** How often a run is read while it goes. */
const RUN_EVERY_MS = 400;

type Mode = { kind: "places" } | { kind: "ways" } | { kind: "tools"; id: string; name: string } | { kind: "backups"; id: string; name: string } | { kind: "add"; /** Which kind was asked first: Back goes there. */ asked?: true } | { kind: "update"; id: string; name: string; runId: string; /** Only started again, on the version it has. */ start?: boolean };

export function BotPlaces({ add, onClose }: { /** Open on Add a server, or on which kind of computer to add. */ add?: boolean | "ways"; onClose: () => void }) {
  const [told, setTold] = useState(true);
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [mode, setMode] = useState<Mode>(add === "ways" ? { kind: "ways" } : add ? { kind: "add" } : { kind: "places" });
  // The add run under way, so closing the dialog stops it. An update goes on by itself: it waits for the bots' turns there.
  const live = useRef<string | null>(null);
  const stop = () => {
    if (live.current) void rpcMac("servers.cancel", { runId: live.current }).catch(() => {});
    live.current = null;
  };
  useEffect(() => {
    openSheet(ref.current);
    return stop;
  }, []);
  // Set while it closes by our own hand, so the close event that follows isn't taken for one the browser made by itself.
  const ours = useRef(false);
  const leave = (then?: () => void) => {
    stop();
    ours.current = true;
    closeSheet(ref.current, () => (onClose(), then?.()));
  };
  const closedByBrowser = () => {
    if (ours.current) return void (ours.current = false);
    stop();
    onClose();
  };
  const pressedOutside = useRef(false);
  useSheetParting(ref);
  // From the cards to adding one and back, the pop-up goes from one height to the other.
  useGrow(() => ref.current?.querySelector<HTMLElement>(".lc-sheet-frame") ?? null, mode.kind);
  // What had the keyboard went with the page before: it goes on at the way back, or, back at the cards, at what opened the other page.
  const was = useRef<Mode>(mode);
  useEffect(() => {
    const [d, from, a] = [ref.current, was.current, document.activeElement];
    was.current = mode;
    if (!d || from.kind === mode.kind || (a && a !== document.body && a !== d)) return;
    const at = mode.kind !== "places" ? d.querySelector<HTMLElement>(".lc-pl-back") : from.kind === "tools" || from.kind === "backups" ? d.querySelector<HTMLElement>(`section[aria-label="${CSS.escape(from.name)}"] button.lc-pl-hr[data-to="${from.kind}"]`) : null;
    (at ?? d.querySelector<HTMLElement>(".lc-pl-add button"))?.focus({ preventScroll: true });
  }, [mode.kind]);
  const back = () => (stop(), setMode(mode.kind === "add" && mode.asked ? { kind: "ways" } : { kind: "places" }));
  const done = () => (stop(), setMode({ kind: "places" }));
  return (
    <dialog
      ref={ref}
      className="lc-sheet lc-env-dlg lc-add-dlg lc-pl-dlg"
      aria-labelledby={`${id}-t`}
      // Another pop-up over this one closes by itself: React hands its events on to this one too, which has to stay as it is.
      onClose={(e) => e.target === e.currentTarget && closedByBrowser()}
      onCancel={(e) => e.target === e.currentTarget && (e.preventDefault(), mode.kind === "places" ? leave() : back())}
      onPointerDown={(e) => (pressedOutside.current = e.target === ref.current)}
      onClick={(e) => e.target === ref.current && pressedOutside.current && leave()}
    >
      <div className="lc-sheet-frame lc-env-frame">
        <div className="lc-env-head">
          {mode.kind !== "places" && (
            <button type="button" className="lc-ib l-focus lc-pl-back" aria-label="Back to where bots live" title="Back" onClick={back}>
              <I.back size={16} />
            </button>
          )}
          <h2 id={`${id}-t`}>{mode.kind === "add" ? "Add a server" : mode.kind === "ways" ? "Add a computer" : mode.kind === "tools" ? `Sign-ins and keys on ${mode.name}` : mode.kind === "backups" ? `Backups of bots on ${mode.name}` : mode.kind === "update" ? (mode.start ? `Start Liner Code on ${mode.name}` : `Update ${mode.name}`) : "Where bots live"}</h2>
          <span className="lc-env-head-d">{mode.kind === "add" ? "Any Linux machine you can reach over SSH" : mode.kind === "update" ? (mode.start ? "The bots there wake with it" : "It switches over once no bot's turn runs there") : ""}</span>
          <span className="lc-grow" />
          <button type="button" className="lc-ib l-focus" aria-label="Close" onClick={() => leave()}>
            <I.close size={16} />
          </button>
        </div>
        <div className="lc-env-body">
          {mode.kind === "places" ? (
            <PlacesList onSettings={() => leave(() => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "computers" })))} onTools={(s) => setMode({ kind: "tools", id: s.id, name: s.name })} onBackups={(s) => setMode({ kind: "backups", id: s.id, name: s.name })} onAdd={() => setMode({ kind: "ways" })} onOwn={() => setMode({ kind: "add" })} onUpdate={(s, runId, start) => setMode({ kind: "update", id: s.id, name: s.name, runId, start })} />
          ) : mode.kind === "ways" ? (
            <div className="lc-ka">
              <p>One that is on day and night. Your bots live there, and you talk to them here as always.</p>
              <Ways onInstabox={() => leave(() => openBotPlaces({ add: "instabox" }))} onOwn={() => setMode({ kind: "add", asked: true })} />
            </div>
          ) : mode.kind === "tools" ? (
            <Tools id={mode.id} onKeys={() => leave(() => openEnvPage(mode.id, "keys"))} />
          ) : mode.kind === "backups" ? (
            <BackupsPage id={mode.id} name={mode.name} />
          ) : mode.kind === "add" ? (
            <AddServer live={live} told={told} onTold={setTold} onDone={done} />
          ) : (
            <UpdateRun key={mode.runId} id={mode.id} name={mode.name} runId={mode.runId} start={mode.start} onDone={done} />
          )}
        </div>
      </div>
    </dialog>
  );
}

/** The cards: each server, This Mac, your phone, and Add a computer under them. */
function PlacesList({ onAdd, onOwn, onUpdate, onSettings, onTools, onBackups }: { onAdd: () => void; /** Add a server at once, from the warning about bots on Instabox's free plan. */ onOwn: () => void; onSettings: () => void; onTools: (s: BotServer) => void; onBackups: (s: BotServer) => void; onUpdate: (s: BotServer, runId: string, start: boolean) => void }) {
  const servers = useEngine((s) => s.servers);
  const links = useEngine((s) => s.serverLinks);
  const all = useEngine((s) => s.bots);
  const always = useEngine((s) => s.alwaysOn);
  // This Mac's own version, to say a server is behind.
  const version = useEngine((s) => s.version);
  const bots = useMemo(() => liveBots(all), [all]);
  const macBots = useMemo(() => bots.filter((b) => !b.lives), [bots]);
  return (
    <>
      {servers.map((s) => (
        <ServerCard key={s.id} server={s} link={links[s.id]?.resting ? undefined : links[s.id]?.state} error={links[s.id]?.error} version={version} onUpdate={onUpdate} onOwn={onOwn} onSettings={onSettings} onTools={() => onTools(s)} onBackups={() => onBackups(s)} />
      ))}
      <section className="lc-pl-home" aria-label={os.Here}>
        <div className="lc-pl-hr">
          <span className="lc-ka-ic">
            <I.laptop size={20} />
          </span>
          <span className="lc-ka-tw">
            <b>{os.Here}</b>
            <small>{hereLine(macBots.length, always, os.here)}</small>
          </span>
        </div>
        <Residents bots={macBots} />
      </section>
      <PhoneRow />
      <div className="lc-pl-add">
        <button type="button" className="lc-btn l-focus" data-kind="ghost" onClick={onAdd}>
          <I.plus size={16} />
          Add a computer
        </button>
      </div>
    </>
  );
}

/** Who lives there, each by face and name; nothing where nobody does. */
function Residents({ bots }: { bots: { id: string; name: string; face: Bot["face"]; state?: ReturnType<typeof nowFace> }[] }) {
  if (!bots.length) return null;
  return (
    <ul className="lc-pl-res" aria-label="Its bots">
      {bots.map((b) => (
        <li key={b.id}>
          <BotFace face={b.face} who={b.id} state={b.state} size={32} />
          <span title={b.name}>{b.name}</span>
        </li>
      ))}
    </ul>
  );
}

/**
  A server's card. Its facts are read as it opens (servers.facts: now, or the last kept and how old); its bots from the server
  (servers.bots), or, while it can't say, what it listed last and this side's records of the bots that moved there. One it doesn't have any more isn't among them: the row of the backups says so (backup-words.ts whoIsThere).
*/
function ServerCard({ server, link, error, version, onUpdate, onOwn, onSettings, onTools, onBackups }: { onOwn: () => void; /** What it can work with, in this pop-up. */ onTools: () => void; /** What this Mac has of its bots, in this pop-up too. */ onBackups: () => void; /** Its own page in Settings, for one made at Instabox. */ onSettings: () => void; server: BotServer; link: "connected" | "connecting" | "offline" | undefined; error?: string; version: string; onUpdate: (s: BotServer, runId: string, start: boolean) => void }) {
  const read = useServerSaid(server.id, link).said;
  const box = useBox(server.id);
  const warn = useWarnBots(server.id);
  const instabox = useEngine((s) => s.instabox);
  const servers = useEngine((s) => s.servers);
  const always = useEngine((s) => s.alwaysOn);
  const own = useEngine((s) => s.bots);
  const keeps = useEngine((s) => keepsThere(server, computerOfServer(server, s.computers, s.instabox?.boxes)));
  const { live, gone } = useWhoIsThere(server.id);
  // Which pop-up asks, as it stood at the press: while it forgets the bots wake one by one, and it must not turn into the other.
  const [forgetting, setForgetting] = useState<false | "picks" | "emptied" | "plain">(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => readServerBots(server.id), [server.id, link]);
  // Nothing is left to sign in to on one that was deleted at Instabox, and one of another account can't be reached.
  const lost = box?.stands === "gone" || elsewhere(box);
  const facts = lost ? undefined : (read?.facts ?? server.facts);
  const bots = live.map((b) => ({ id: b.id, name: b.name, face: b.face, ...(b.now ? { state: nowFace(b.now) } : {}) }));
  // It answers, runs none, and this Mac still has some that were there: each is picked for, as with one that is lost.
  const emptied = link === "connected" && !bots.length && gone.length > 0;
  // Those that must move or go before it can be forgotten, while it answers. One that can't be reached is forgotten all the same (ForgetServer.tsx).
  const staying = bots.map((b) => b.name);
  const up = bringUp(link, Boolean(version) && serverBehind({ version: server.version, facts }, version));
  const update = () =>
    void rpcMac("servers.update", { id: server.id }).then((r) => onUpdate(server, r.runId, up === "start"), fail);
  const forget = () => {
    setForgetting(false);
    void rpcMac("servers.forget", { id: server.id }).then(() => toast(`${server.name} forgotten`, { description: "Nothing on it was removed." }), fail);
  };
  const press = (work: () => Promise<unknown>) => {
    setBusy(true);
    void work().catch(fail).finally(() => setBusy(false));
  };
  const stands = standsLine({ link, error, box, facts, free: warn });
  const naps = napsRow(box, instabox);
  const home = isHome(always, server.id);
  // Who lives there with what it thinks with, as this Mac last knew it, and who waits here for a sign-in there.
  const needs = needsLine(server.name, bots.map((b) => ({ name: b.name, agent: own.find((x) => x.id === b.id)?.agent })), facts, home ? (always?.bots ?? []).flatMap((b) => (b.is === "waits" && b.wait === "signin" && b.tool ? [{ name: own.find((x) => x.id === b.id)?.name ?? "A bot", tool: b.tool.label }] : [])) : []);
  return (
    <section className="lc-pl-home" aria-label={server.name}>
      <div className="lc-pl-hr">
        <span className="lc-ka-ic">{box ? <I.cloud size={20} /> : <I.server size={20} />}</span>
        <span className="lc-ka-tw">
          <b>{server.name}</b>
          <small data-tone={stands.tone} role={stands.tone && "status"}>
            {stands.text}
          </small>
        </span>
        <Pop label={`${server.name}'s menu`} menu align="end" triggerClass="lc-ib" triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
          {(close) => (
            <>
              {up === "update" && <Row title="Update Liner there" end={version} icon={<I.download size={16} />} onPick={() => (close(), update())} />}
              {up === "start" && <Row title="Start Liner there" note={`Starts Liner Code on ${server.name}`} icon={<I.play size={16} />} onPick={() => (close(), update())} />}
              {!lost && couldBeHome(always, server, servers, instabox) && <Row title="My bots go here" note="New ones, and those on this Mac. Those that live elsewhere stay there" icon={<I.cloud size={16} />} onPick={() => (close(), press(() => rpcMac("alwaysOn.set", { auto: true, serverId: server.id }).then(takeAlwaysOn)))} />}
              {(up || (!lost && couldBeHome(always, server, servers, instabox))) && <Sep />}
              {box?.stands === "gone" ? <Row title={`Forget ${server.name}`} icon={<I.trash size={16} />} forGood onPick={() => (close(), setForgetting("picks"))} /> : box ? <Row title="Sleep, size and Delete" icon={<I.settings size={16} />} onPick={() => (close(), onSettings())} /> : <Row title={`Forget ${server.name}`} icon={<I.trash size={16} />} forGood onPick={() => (close(), link === "connected" && staying.length ? toast.error(forgetFirst(server.name, staying)) : setForgetting(link !== "connected" ? "picks" : emptied ? "emptied" : "plain"))} />}
            </>
          )}
        </Pop>
      </div>
      <Residents bots={bots} />
      {warn && bots.length > 0 && !lost && (
        <div className="lc-pl-say">
          <BotsFree quiet onOwn={onOwn} />
        </div>
      )}
      {home && always?.lacks === "told" && own.some((b) => !b.retired && !b.lives && !b.staysHere) && (
        <div className="lc-pl-hr" data-row="">
          <I.cloud size={18} className="lc-pl-ri" />
          <span className="lc-ka-tw">
            <b>Your bots can live here</b>
            <small>{`With ${goesAlong(own.some((b) => !b.retired && !b.lives && Boolean(b.telegram)), keeps)}.`}</small>
          </span>
          <button type="button" className="lc-btn l-focus" data-kind="plain" disabled={busy} onClick={() => press(() => keepThere(server.id))}>
            Keep on
          </button>
        </div>
      )}
      {naps && box && (
        <div className="lc-pl-hr" data-row="">
          <I.snooze size={18} className="lc-pl-ri" />
          <span className="lc-ka-tw">
            <b>{naps.title}</b>
            <small>{naps.note}</small>
          </span>
          <button type="button" className="lc-btn l-focus" data-kind="plain" disabled={busy} onClick={() => press(() => rpcMac("instabox.staysOn", { id: box.id, on: true }))}>
            Keep it on day and night
          </button>
        </div>
      )}
      <BackupsRow server={server} onOpen={onBackups} />
      {!lost && (
        <button type="button" className="lc-pl-hr l-focus" data-row="" data-to="tools" onClick={onTools}>
          <I.key size={18} className="lc-pl-ri" />
          <span className="lc-ka-tw">
            <b>Sign-ins and keys</b>
            <small data-tone={needs.tone}>{needs.text}</small>
          </span>
          <I.chevR size={14} />
        </button>
      )}
      {(forgetting === "picks" || forgetting === "emptied") && <ForgetServer server={server} box={box} answers={forgetting === "emptied" || undefined} onClose={() => setForgetting(false)} />}
      {forgetting === "plain" && (
        <ConfirmDialog
          title={`Forget ${server.name}?`}
          description={forgetWords(server.name, facts, bots.map((b) => b.name))}
          confirm="Forget"
          onConfirm={forget}
          onClose={() => setForgetting(false)}
        />
      )}
    </section>
  );
}

/** All that a server says of itself: how long it is up and its memory, then what it can work with (ServerTools.tsx). */
function Tools({ id, onKeys }: { id: string; onKeys: () => void }) {
  const server = useEngine((s) => s.servers.find((x) => x.id === id));
  const link = useEngine((s) => (s.serverLinks[id]?.resting ? undefined : s.serverLinks[id]?.state));
  const has = useServerSaid(id, link);
  if (!server) return null;
  return (
    <>
      <p className="lc-pl-none">{factsLine(has.said?.facts ?? server.facts, has.said ? has.said.stale : true, has.said?.at ?? server.factsAt, Date.now())}</p>
      <ServerTools server={server} onKeys={onKeys} {...has} />
    </>
  );
}

/**
  Reads a run of adding or updating a server a few times a second until it has the server or a problem (and hears it from the
  Mac's `server.run` events too). A count moves with each start: carried on after Fetch Node, the engine answers with the same id.
*/
function useRun(poll: { runId: string; n: number } | null, target: string) {
  const runId = poll?.runId ?? null;
  const heard = useEngine((s) => (runId ? s.serverRuns[runId] : undefined));
  const [run, setRun] = useState<ServerRun | null>(null);
  useEffect(() => {
    if (!runId) return void setRun(null);
    let on = true;
    const read = () =>
      void rpcMac("servers.run", { runId })
        .then((r) => {
          if (!on) return;
          setRun(r);
          if (r.serverId || r.problem) clearInterval(t);
        })
        .catch((e: unknown) => {
          if (!on) return;
          clearInterval(t);
          // No step is at work once the run can't be read: the one that was reads as failed beside the reason.
          setRun((r) => ({ id: runId, target: r?.target || target, steps: (r?.steps ?? []).map((s) => (s.state === "working" ? { ...s, state: "failed" as const } : s)), problem: { kind: "other", message: e instanceof Error ? e.message : String(e) } }));
        });
    const t = window.setInterval(read, RUN_EVERY_MS);
    read();
    return () => ((on = false), clearInterval(t));
  }, [poll?.n]);
  // The event may be newer than the last read; once the read has an end, it stands.
  return run?.serverId || run?.problem ? run : (heard ?? run);
}

/** The six steps of a run, each as it stands, with its short fact once done. */
function Steps({ run, target, first, onCancel }: { run: ServerRun | null; target: string; first: boolean; /** Shows Cancel under the steps while they go. */ onCancel?: () => void }) {
  const steps = SERVER_STEPS.map((key, i) => run?.steps.find((s) => s.key === key) ?? { key, state: first && !run && i === 0 ? ("working" as const) : ("waiting" as const) }).map((s) => ({ key: s.key, state: s.state, title: serverStepWords(s.key, target, s.state), note: serverStepNote(s.key, s.state, s.fact) }));
  return (
    <>
      <RunSteps label={`Setting up ${target}`} steps={steps} />
      {onCancel && !run?.problem && !run?.serverId && <RunFoot steps={steps} onCancel={onCancel} />}
    </>
  );
}

/** A problem that stopped a run: a medium line, a sentence, the command to run when there is one, and its two ways on. */
function Problem({ run, target, onAct }: { run: ServerRun; target: string; onAct: (a: ProblemAct) => void }) {
  if (!run.problem) return null;
  const p = serverProblemWords(run.problem, target);
  return (
    <div className="lc-env-panel" role="alert">
      <b>{p.title}</b>
      {p.line && <p>{p.line}</p>}
      {p.command && (
        <span className="lc-env-cmd">
          <code title={p.command}>{p.command}</code>
          <CopyIcon text={p.command} label="Copy the command" />
        </span>
      )}
      <div className="lc-env-panel-foot">
        <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={() => onAct(p.quiet.act)}>
          {p.quiet.label}
        </button>
        <span className="lc-grow" />
        <button type="button" className="lc-btn" data-kind="ink" data-size="lg" onClick={() => onAct(p.main.act)}>
          {p.main.label}
        </button>
      </div>
    </div>
  );
}

/**
  Add a server (Where bots live, and Settings' Add a computer): `target` starts with that computer at once, the one picked for
  sessions a moment ago or a row's own; `bringing`: opened from Import bots, by someone who wants the bots there here. The hosts in your SSH config (or user@host typed), then the six steps until it is linked or a problem stops them.
*/
export function AddServer({ live, onDone, onCancel, target: first, bringing, told, onTold }: { target?: string; bringing?: boolean; /** Whether it was said, and left on, that bots go to live there by themselves (GoThere.tsx); `onTold`: it is said here, over the hosts. */ told?: boolean; onTold?: (on: boolean) => void; live: { current: string | null }; onDone: () => void; /** Settings' pop-up has a Cancel under the steps; here the head's back arrow stops them. */ onCancel?: () => void }) {
  const servers = useEngine((s) => s.servers);
  // Said only to someone with bots, and while none is their home yet: what isn't said is never sent as a yes.
  const says = useEngine((s) => saysGo(s.alwaysOn, liveBots(s.bots).length)) && !bringing;
  const goes = says && told === true;
  // What went with the call: once it is there it is their home, and nothing is said of it any more.
  const sent = useRef(false);
  const [hosts, setHosts] = useState<SshHost[] | null>(null);
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState<string | null>(null);
  const [poll, setPoll] = useState<{ runId: string; n: number } | null>(null);
  const run = useRun(poll, target ?? "");
  const field = useRef<HTMLInputElement>(null);
  const gone = useRef(false);
  useEffect(() => {
    let on = true;
    gone.current = false;
    // No engine to answer yet reads as no hosts: a typed user@host still works.
    void rpcMac("servers.hosts", {}).then((h) => on && setHosts(h)).catch(() => on && setHosts([]));
    return () => {
      on = false;
      gone.current = true;
    };
  }, []);
  useEffect(() => {
    if (run?.serverId || run?.problem) live.current = null;
  }, [run?.serverId, run?.problem]);
  useEffect(() => {
    // A moment later, so a view made twice while developing starts one run, not two.
    const t = first ? window.setTimeout(() => void start(first), 0) : 0;
    return () => clearTimeout(t);
  }, []);
  const start = async (t: string, fetchNode = false) => {
    setTarget(t);
    if (!fetchNode) setPoll(null);
    sent.current = goes;
    try {
      const r = await rpcMac("servers.add", { target: t, ...(fetchNode ? { fetchNode } : {}), ...(goes ? { told: true as const } : {}) });
      if (gone.current) return void rpcMac("servers.cancel", { runId: r.runId }).catch(() => {});
      live.current = r.runId;
      setPoll((p) => ({ runId: r.runId, n: (p?.n ?? 0) + 1 }));
    } catch (e) {
      fail(e);
      setTarget(null);
    }
  };
  const back = () => {
    setTarget(null);
    setPoll(null);
    window.setTimeout(() => field.current?.focus(), 0);
  };
  const act = (a: ProblemAct) => (a === "pick" || a === "self" ? back() : a === "fetch" ? void start(target!, true) : void start(target!));

  if (!target) {
    // A server is added by its target, as an environment is: pickerHosts leaves out those added already.
    const shown = pickerHosts(hosts ?? [], servers.map((s) => ({ ssh: { target: s.target } as never })), query);
    const keys = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
      if (e.target === field.current && query) return;
      const h = shown[Number(e.key) - 1];
      if (!h) return;
      e.preventDefault();
      void start(h.alias);
    };
    return (
      <div className="lc-env-pick" onKeyDown={keys}>
        <label className="lc-env-label" htmlFor="lc-pl-q">
          Server
        </label>
        <span className="lc-env-field">
          <I.search size={14} />
          <input
            ref={field}
            id="lc-pl-q"
            autoFocus
            value={query}
            spellCheck={false}
            autoComplete="off"
            placeholder="A host from your SSH config, or user@host"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              const t = typedTarget(query, shown);
              if (t) void start(t);
            }}
          />
        </span>
        {/* Over the hosts, however many: a press on one of them is the yes it says. */}
        {says && onTold && <GoThere on={told === true} onChange={onTold} />}
        {hosts === null ? null : shown.length ? (
          <div className="lc-env-hosts" role="list">
            {shown.map((h) => (
              <button key={h.alias} type="button" role="listitem" className="lc-env-host l-focus" onClick={() => void start(h.alias)}>
                <I.server size={16} />
                <b>{h.alias}</b>
                <span className="lc-env-host-l">{hostLine(h)}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="lc-env-none">{query.trim() ? "No host in your SSH config by that name. Press Enter to use it as typed." : "No hosts in your SSH config yet. Type user@host."}</p>
        )}
        <p className="lc-env-hint">This way Liner Code signs in with the keys your SSH already uses and never asks for a password. It opens no port on the server and gives out no address of this Mac. Claude Code and Codex there are signed in by you, on the server.</p>
      </div>
    );
  }
  const shownTarget = run?.target || target;
  const added = run?.serverId ? servers.find((s) => s.id === run.serverId) : undefined;
  return (
    <>
      <Steps run={run} target={shownTarget} first onCancel={onCancel} />
      {run?.problem && <Problem run={run} target={shownTarget} onAct={act} />}
      {run?.serverId && (
        <div className="lc-env-panel">
          <b>{added?.name ?? shownTarget} is ready</b>
          <p>{bringing ? `Its bots can come here now: press Done and pick ${added?.name ?? shownTarget} in the list.` : sent.current ? `Your bots go to live there now, one at a time, and carry on with ${os.here} closed. One that thinks with Claude Code or Codex goes once you sign in there: no sign-in of ${os.here}’s is copied.` : `Sign in there next, or let its bots use your API keys on its page in Settings. Each tool signs in there itself: no sign-in of ${os.here}'s is copied. Then turn on Always on in a bot's settings, and it carries on there with ${os.here} closed.`}</p>
          {added && !bringing && <Signs server={added} />}
          <div className="lc-env-panel-foot">
            <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={back}>
              Add another
            </button>
            <span className="lc-grow" />
            <button type="button" className="lc-btn" data-kind="ink" data-size="lg" autoFocus onClick={onDone}>
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** What the server just added has, and its sign-ins. */
function Signs({ server }: { server: BotServer }) {
  return <ServerTools server={server} {...useServerSaid(server.id)} />;
}

/** An update of a server, or its start again: its run, the same six steps, then back to the cards. */
function UpdateRun({ id, name, runId, start, onDone }: { id: string; name: string; runId: string; start?: boolean; onDone: () => void }) {
  const [poll, setPoll] = useState({ runId, n: 1 });
  const run = useRun(poll, name);
  const again = () => void rpcMac("servers.update", { id }).then((r) => setPoll((p) => ({ runId: r.runId, n: p.n + 1 })), fail);
  // An update has no Fetch Node of its own (servers.update takes none, and Node was there when it was added): it tries again.
  const act = (a: ProblemAct) => (a === "pick" || a === "self" ? onDone() : again());
  return (
    <>
      <Steps run={run} target={name} first />
      {run?.problem && <Problem run={run} target={name} onAct={act} />}
      {run?.serverId && (
        <div className="lc-env-panel">
          <b>{start ? `${name} is running again` : `${name} has the new Liner Code`}</b>
          <p>Its bots carry on where they were.</p>
          <div className="lc-env-panel-foot">
            <span className="lc-grow" />
            <button type="button" className="lc-btn" data-kind="ink" data-size="lg" autoFocus onClick={onDone}>
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
