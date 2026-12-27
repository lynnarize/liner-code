/*
  Where bots live: one dialog in the one-card shape (the Add an environment dialog's head row and body), opened from the Bots +
  and from a bot's home line. A card for each of your servers: its name, "Your server. Up 12 days, 3.1 of 8 GB in use." (or
  when it was last seen, while it can't be reached), the faces of the bots on it, Claude Code and Codex as signed in there by
  you or not, with Sign in, an API key of its own, which of your keys it may use and its room for bots, as it says itself (ServerTools.tsx), and a ··· with Update (when it runs an older
  Liner Code than this Mac's) or Start (while it doesn't answer) and Forget. A card for This Mac, awake while it's open, with its bots. Add a server turns the
  dialog to its hosts (your SSH config) and then the six steps, live, with the one fix each problem has, as Add an
  environment does; Update shows its run the same way. Every call is the Mac's own engine's (rpcMac), also from a server's
  window. Words: server-words.ts.
*/
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Bot, BotServer, ServerRun, SshHost } from "@contracts";
import { SERVER_STEPS } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { readServerBots, rpcMac, useEngine } from "../engine";
import { I } from "../icons";
import * as os from "../os";
import { closeSheet, openSheet, useSheetParting } from "../sheet";
import { ConfirmDialog } from "../system";
import { CopyIcon, Pop, Row, Sep } from "../ui";
import { hostLine, pickerHosts, typedTarget, type ProblemAct } from "../settings/environments";
import { openEnvPage } from "../EnvModel";
import { BotFace } from "./Face";
import { ForgetServer } from "./ForgetServer";
import { useGrow } from "./leaving";
import { liveBots } from "./words";
import { RunFoot, RunSteps } from "../settings/RunSteps";
import { ServerTools, useServerSaid } from "./ServerTools";
import { InstaboxMark } from "../colour-logos";
import { BotsFree, useBox, useWarnBots } from "../settings/InstaboxParts";
import { boxLine, boxState, elsewhere } from "../settings/instabox-words.ts";
import { bringUp, factsLine, forgetFirst, forgetWords, nowFace, serverBehind, serverProblemWords, serverStepNote, serverStepWords } from "./server-words";
import "../settings/environments.css";
import "./bots.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** How often a run is read while it goes. */
const RUN_EVERY_MS = 400;

type Mode = { kind: "places" } | { kind: "add" } | { kind: "update"; id: string; name: string; runId: string; /** Only started again, on the version it has. */ start?: boolean };

export function BotPlaces({ add, onClose }: { /** Open on Add a server. */ add?: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [mode, setMode] = useState<Mode>(add ? { kind: "add" } : { kind: "places" });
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
  const back = () => (stop(), setMode({ kind: "places" }));
  return (
    <dialog
      ref={ref}
      className="lc-sheet lc-env-dlg lc-pl-dlg"
      aria-labelledby={`${id}-t`}
      onClose={closedByBrowser}
      onCancel={(e) => (e.preventDefault(), mode.kind === "places" ? leave() : back())}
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
          <h2 id={`${id}-t`}>{mode.kind === "add" ? "Add a server" : mode.kind === "update" ? (mode.start ? `Start Liner Code on ${mode.name}` : `Update ${mode.name}`) : "Where bots live"}</h2>
          <span className="lc-env-head-d">{mode.kind === "add" ? "Any Linux machine you can reach over SSH" : mode.kind === "update" ? (mode.start ? "The bots there wake with it" : "It switches over once no bot's turn runs there") : "This Mac, and your servers"}</span>
          <span className="lc-grow" />
          <button type="button" className="lc-ib l-focus" aria-label="Close" onClick={() => leave()}>
            <I.close size={16} />
          </button>
        </div>
        <div className="lc-env-body">
          {mode.kind === "places" ? (
            <PlacesList onSettings={() => leave(() => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "computers" })))} onKeys={(s) => leave(() => openEnvPage(s.id, "keys"))} onAdd={() => setMode({ kind: "add" })} onUpdate={(s, runId, start) => setMode({ kind: "update", id: s.id, name: s.name, runId, start })} />
          ) : mode.kind === "add" ? (
            <AddServer live={live} onDone={back} />
          ) : (
            <UpdateRun key={mode.runId} id={mode.id} name={mode.name} runId={mode.runId} start={mode.start} onDone={back} />
          )}
        </div>
      </div>
    </dialog>
  );
}

/** The cards: each server, then This Mac, and Add a server under them. */
function PlacesList({ onAdd, onUpdate, onSettings, onKeys }: { onAdd: () => void; onSettings: () => void; onKeys: (s: BotServer) => void; onUpdate: (s: BotServer, runId: string, start: boolean) => void }) {
  const servers = useEngine((s) => s.servers);
  const links = useEngine((s) => s.serverLinks);
  const all = useEngine((s) => s.bots);
  // This Mac's own version, to say a server is behind.
  const version = useEngine((s) => s.version);
  const bots = useMemo(() => liveBots(all), [all]);
  const macBots = useMemo(() => bots.filter((b) => !b.lives), [bots]);
  return (
    <>
      {servers.map((s) => (
        <ServerCard key={s.id} server={s} link={links[s.id]?.resting ? undefined : links[s.id]?.state} error={links[s.id]?.error} version={version} kept={bots.filter((b) => b.lives?.on === s.id)} onUpdate={onUpdate} onAdd={onAdd} onSettings={onSettings} onKeys={() => onKeys(s)} />
      ))}
      <section className="lc-pl-card" aria-label="This Mac">
        <div className="lc-pl-h">
          <I.laptop size={16} className="lc-pl-i" />
          <b>This Mac</b>
          <span className="lc-pl-d">Awake while it's open</span>
          <span className="lc-grow" />
        </div>
        <Faces bots={macBots} none="No bots live here" />
      </section>
      <div className="lc-pl-add">
        <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={onAdd}>
          <I.plus size={14} />
          Add a server
        </button>
        <span className="lc-pl-d">{servers.length ? "Another machine you reach over SSH." : "Any Linux machine you reach over SSH, where bots carry on with this Mac closed."}</span>
      </div>
    </>
  );
}

/** A row of bots' faces with their names as tips, or a quiet line when there are none. */
function Faces({ bots, none }: { bots: { id: string; name: string; face: Bot["face"]; state?: ReturnType<typeof nowFace> }[]; none: string }) {
  if (!bots.length) return <p className="lc-pl-none">{none}</p>;
  return (
    <p className="lc-pl-faces" aria-label={bots.map((b) => b.name).join(", ")}>
      {bots.map((b) => (
        <span key={b.id} className="lc-pl-face" title={b.name}>
          <BotFace face={b.face} who={b.id} state={b.state} size={22} />
        </span>
      ))}
    </p>
  );
}

/**
  A server's card. Its facts are read as it opens (servers.facts: now, or the last kept and how old); its bots from the server
  (servers.bots), or, while it can't say, this side's records of the bots that moved there.
*/
function ServerCard({ server, link, error, version, kept, onUpdate, onAdd, onSettings, onKeys }: { onAdd: () => void; /** Its page in Settings, at the keys it may use. */ onKeys: () => void; /** Its own page in Settings, for one made at Instabox. */ onSettings: () => void; server: BotServer; link: "connected" | "connecting" | "offline" | undefined; error?: string; version: string; kept: Bot[]; onUpdate: (s: BotServer, runId: string, start: boolean) => void }) {
  const has = useServerSaid(server.id, link);
  const read = has.said;
  const box = useBox(server.id);
  const warn = useWarnBots(server.id);
  const there = useEngine((s) => s.serverBots[server.id]);
  const [forgetting, setForgetting] = useState(false);
  useEffect(() => readServerBots(server.id), [server.id, link]);
  // Nothing is left to sign in to on one that was deleted at Instabox, and one of another account can't be reached.
  const facts = box?.stands === "gone" || elsewhere(box) ? undefined : (read?.facts ?? server.facts);
  const stale = read ? read.stale : true;
  const at = read?.at ?? server.factsAt;
  const bots = there?.length ? there.map((b) => ({ id: b.id, name: b.name, face: b.face, state: nowFace(b.now) })) : kept;
  // Those that must move or go before it can be forgotten, while it answers. One that can't be reached is forgotten all the same (ForgetServer.tsx).
  const staying = bots.map((b) => b.name);
  const up = bringUp(link, Boolean(version) && serverBehind({ version: server.version, facts }, version));
  const update = () =>
    void rpcMac("servers.update", { id: server.id }).then((r) => onUpdate(server, r.runId, up === "start"), fail);
  const forget = () => {
    setForgetting(false);
    void rpcMac("servers.forget", { id: server.id }).then(() => toast(`${server.name} forgotten`, { description: "Nothing on it was removed." }), fail);
  };
  return (
    <section className="lc-pl-card" aria-label={`${server.name}, your server`}>
      <div className="lc-pl-h">
        {box ? <InstaboxMark size={16} /> : <I.server size={16} className="lc-pl-i" />}
        <b>{server.name}</b>
        <span className="lc-pl-d">{box ? `${boxState(box).word}. ${boxLine(box, bots.filter((b) => "state" in b && b.state === "working").length)}` : factsLine(facts, stale, at, Date.now())}</span>
        <span className="lc-grow" />
        <Pop label={`${server.name}'s menu`} menu align="end" triggerClass="lc-ib" triggerAttrs={{ title: "More" }} trigger={<I.more size={16} />}>
          {(close) => (
            <>
              {up === "update" && <Row title="Update Liner there" end={version} icon={<I.download size={16} />} onPick={() => (close(), update())} />}
              {up === "start" && <Row title="Start Liner there" note={`Starts Liner Code on ${server.name}`} icon={<I.play size={16} />} onPick={() => (close(), update())} />}
              {up && <Sep />}
              {box?.stands === "gone" ? <Row title={`Forget ${server.name}`} icon={<I.trash size={16} />} forGood onPick={() => (close(), setForgetting(true))} /> : box ? <Row title="Sleep, size and Delete" icon={<I.settings size={16} />} onPick={() => (close(), onSettings())} /> : <Row title={`Forget ${server.name}`} icon={<I.trash size={16} />} forGood onPick={() => (close(), link === "connected" && staying.length ? toast.error(forgetFirst(server.name, staying)) : setForgetting(true))} />}
            </>
          )}
        </Pop>
      </div>
      {(link === "offline" || (link === "connecting" && error)) && <p className="lc-pl-warn">{error ?? `${server.name} can't be reached now. Liner Code tries again by itself.`}</p>}
      {facts?.restarting && <p className="lc-pl-none">Switching to the new Liner Code once no bot's turn runs.</p>}
      <Faces bots={bots} none="No bots live here yet. Move one from its page." />
      {warn && bots.length > 0 && box?.stands !== "gone" && !elsewhere(box) && <BotsFree quiet onOwn={onAdd} />}
      {facts && <ServerTools server={server} onKeys={onKeys} {...has} />}
      {forgetting && link !== "connected" && <ForgetServer server={server} box={box} onClose={() => setForgetting(false)} />}
      {forgetting && link === "connected" && (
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
export function AddServer({ live, onDone, onCancel, target: first, bringing }: { target?: string; bringing?: boolean; live: { current: string | null }; onDone: () => void; /** Settings' pop-up has a Cancel under the steps; here the head's back arrow stops them. */ onCancel?: () => void }) {
  const servers = useEngine((s) => s.servers);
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
    try {
      const r = await rpcMac("servers.add", { target: t, ...(fetchNode ? { fetchNode } : {}) });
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
        <p className="lc-env-hint">Liner Code signs in with the keys your SSH already uses and never asks for a password. It opens no port on the server and gives out no address of this Mac. Claude Code and Codex there are signed in by you, on the server.</p>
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
          <p>{bringing ? `Its bots can come here now: press Done and pick ${added?.name ?? shownTarget} in the list.` : `Sign in there next, or let its bots use your API keys on its page in Settings. Each tool signs in there itself: no sign-in of ${os.here}'s is copied. Then move a bot from its page, and it carries on there with ${os.here} closed.`}</p>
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
