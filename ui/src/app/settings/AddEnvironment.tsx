/*
  Add a computer (Settings › Computers and devices, and Home's place chip for one that has only bots yet): a pop-up of its own. It asks first where the
  computer is: one made at Instabox (its own pop-up, Instabox.tsx), or a VPS the person has, added with its address, username and password (AddVps.tsx).
  Under Other ways are the two there were before, for someone with an SSH config and for a computer SSH can't reach. Over SSH lists the hosts in your SSH config (or takes user@host) and, once one is picked, shows this Mac setting it up
  step by step until it is paired or a problem stops it, with the one fix that problem has. With bots, it first asks what the
  computer is for: your sessions (environments.add and environments.run, read a few times a second), bots, who live there and
  carry on with this Mac closed (bots/BotPlaces.tsx AddServer, the same steps for a whole Liner Code of its own), or both, one
  after the other on the same computer. With a code is
  the pairing for a computer SSH can't reach: a one-time code and the message for a bot, its time left, and the wait for the
  other computer to call. The engine does the work (engine/src/ssh-env.ts, servers.ts, computers.ts); the words are
  environments.ts's, so a test can read them.
*/
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { Computer, ComputerPairing, SshHost, SshRun } from "@contracts";
import { PACKAGE_PATH, SSH_STEPS } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { PLAN_MONTH, saysGo } from "../bots/always-words";
import { AddServer } from "../bots/BotPlaces";
import { GoThere } from "../bots/GoThere";
import { liveBots } from "../bots/words";
import { rpc, rpcMac, useEngine } from "../engine";
import { I, StepMark } from "../icons";
import { accessOf } from "../model";
import * as os from "../os";
import { closeSheet, openSheet, useSheetParting } from "../sheet";
import { copyText, saidCopied } from "../ui";
import { useNow } from "./LinerMcp";
import { type ComputerFor, commandLine, hostLine, lostRun, pickerHosts, problemWords, reachHow, resumed, stepNote, stepWords, typedTarget, type ProblemAct } from "./environments.ts";
import { AddVps, Screen } from "./AddVps";
import { CommandBox, RunFoot, RunSteps } from "./RunSteps";
import "./liner-mcp.css";
import "./environments.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const copy = (text: string, said?: string) => void copyText(text).then((ok) => ok && saidCopied(said));
const openPlace = (place: string) => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: place }));
/** How often a run is read while it goes. */
const RUN_EVERY_MS = 400;

/** The two under Other ways. */
export type Way = "ssh" | "code";
/** What the pop-up shows: which kind of computer, the VPS's own screens, or the other ways. */
type At = "kind" | "vps" | "others";

/**
  The dialog. `onOpenEnv` opens an environment's own settings on the page (the Done panel's Change); `onClose` runs once it
  has faded out, and the browser gives the focus back to what opened it (the Add a computer button). `start` is the way Other ways
  opens on: with a code asked for, or a `target`, it is there from the start, else it first asks which kind. `onInstabox` opens the pop-up that makes one there, once this one has gone.
  `bots`: opened for a computer whose bots come here (Import bots), so it is for bots unless the person says otherwise.
  `target`: a computer already in the list that gets its other part (`use`), set up at once with nothing to pick.
*/
export function AddEnvironment({ onClose, onOpenEnv, onInstabox, start = "ssh", bots, target, use: asked }: { onClose: () => void; onOpenEnv: (id: string) => void; onInstabox: () => void; start?: Way; bots?: true; target?: string; use?: "sessions" | "bots" }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const straight = Boolean(target || asked || start === "code");
  const [at, setAt] = useState<At>(straight ? "others" : "kind");
  const [way, setWay] = useState<Way>(start);
  // What it is for is asked only of someone with bots, or with a server already: bots are never pushed on anyone else.
  const canBots = useEngine((x) => liveBots(x.bots).length > 0 || x.servers.length > 0) || bots === true;
  const [use, setUse] = useState<ComputerFor>(asked ?? (bots ? "bots" : "both"));
  // That bots go to live there by themselves, said under what it's for, where they can (bots/GoThere.tsx).
  const [told, setTold] = useState(true);
  const says = useEngine((x) => saysGo(x.alwaysOn, liveBots(x.bots).length)) && !bots;
  // For both, sessions come first; then the same computer gets the part where bots live.
  const [then, setThen] = useState<string | null>(null);
  const forBots = asked === "bots" || (canBots && (use === "bots" || (use === "both" && then !== null)));
  // The run under way, so closing the dialog can stop it: an environment's, or a server's for bots (this Mac's own engine's).
  const live = useRef<string | null>(null);
  const server = useRef<string | null>(null);
  const stop = () => {
    if (live.current) void rpc("environments.cancel", { runId: live.current }).catch(() => {});
    if (server.current) void rpcMac("servers.cancel", { runId: server.current }).catch(() => {});
    live.current = null;
    server.current = null;
  };
  useEffect(() => {
    openSheet(ref.current);
    return stop;
  }, []);
  useSheetParting(ref);
  // The two kinds have no box to type in: the pop-up's name has the keyboard as it opens, and the row pressed has it on the way back.
  const kinds = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const came = useRef<At>("kind");
  useEffect(() => {
    if (at === "kind") (came.current === "vps" ? kinds.current?.querySelector<HTMLElement>("[data-vps]") : heading.current)?.focus({ preventScroll: true });
    came.current = at;
  }, [at]);
  // Set while it closes by our own hand, so the close event that follows isn't taken for one the browser made by itself.
  const ours = useRef(false);
  const leave = (then?: () => void) => {
    stop();
    ours.current = true;
    closeSheet(ref.current, () => (onClose(), then?.()));
  };
  // A second Escape soon after one held back closes the dialog without asking: then it is told here, and a run stops.
  const closedByBrowser = () => {
    if (ours.current) return void (ours.current = false);
    stop();
    onClose();
  };
  const pressedOutside = useRef(false);
  return (
    <dialog
      ref={ref}
      className="lc-sheet lc-env-dlg lc-add-dlg"
      aria-labelledby={`${id}-t`}
      onClose={closedByBrowser}
      onCancel={(e) => (e.preventDefault(), leave())}
      onPointerDown={(e) => (pressedOutside.current = e.target === ref.current)}
      onClick={(e) => e.target === ref.current && pressedOutside.current && leave()}
    >
      <div className="lc-sheet-frame lc-env-frame">
        {at === "vps" ? (
          <AddVps titleId={`${id}-t`} bringing={bots} onBack={() => setAt("kind")} onLeave={() => leave()} />
        ) : at === "kind" ? (
          <Screen
            id={`${id}-t`}
            title="Add a computer"
            heading={heading}
            onClose={() => leave()}
            foot={
              <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={() => setAt("others")}>
                Other ways
              </button>
            }
          >
            <p>{canBots ? `A place where your sessions and bots work while ${os.here} is off.` : `A place where your sessions work while ${os.here} is off.`}</p>
            <Kinds list={kinds} onInstabox={() => leave(onInstabox)} onVps={() => setAt("vps")} />
          </Screen>
        ) : (
        <>
        <div className="lc-env-head">
          {!straight && (
            <button type="button" className="lc-ib l-focus lc-vps-back" aria-label="Back" onClick={() => (stop(), setThen(null), setAt("kind"))}>
              <I.chevL size={16} />
            </button>
          )}
          <h2 id={`${id}-t`}>Add a computer</h2>
          <span className="lc-grow" />
          <button type="button" className="lc-ib l-focus" aria-label="Close" onClick={() => leave()}>
            <I.close size={16} />
          </button>
        </div>
        <div className="lc-env-body">
          {!target && !then && <Segmented<Way> size="sm" value={way} onValueChange={(v) => (stop(), setWay(v))} options={[{ value: "ssh", label: "Over SSH" }, { value: "code", label: "With a code" }]} aria-label="How to add it" />}
          {way === "ssh" && canBots && !target && !then && (
            <div className="lc-env-for">
              <span className="lc-env-label">What it's for</span>
              <Segmented<ComputerFor> size="sm" value={use} onValueChange={(v) => (stop(), setUse(v))} options={[{ value: "both", label: "Sessions and bots" }, { value: "sessions", label: "Your sessions" }, { value: "bots", label: "Bots" }]} aria-label="What it's for" />
              <p className="lc-env-hint">{use === "bots" ? `Bots live there and carry on with ${os.here} closed.` : use === "both" ? `You pick it for a session, bots can live there, and both carry on with ${os.here} closed.` : "You pick it under the message box when you start a session."}</p>
              {says && use !== "sessions" && <GoThere on={told} onChange={setTold} />}
            </div>
          )}
          {then && <p className="lc-env-hint" role="status">Your sessions can run on {then} now. Next, the part where bots live.</p>}
          {way === "code" ? (
            <WithCode onPaired={(c) => leave(() => toast.success(`${c.name} paired`, { description: "Its sessions show in the sidebar under its name." }))} />
          ) : forBots ? (
            <AddServer key={then ?? "pick"} live={server} target={then ?? target} bringing={bots} told={!target && told} onDone={() => leave()} onCancel={() => leave()} />
          ) : (
            <OverSsh live={live} target={target} onReady={canBots && use === "both" && !target ? setThen : undefined} onOpenEnv={(c) => leave(() => onOpenEnv(c))} onDone={() => leave()} onCancel={() => leave()} />
          )}
        </div>
        </>
        )}
      </div>
    </dialog>
  );
}

/** The two kinds, each a row that leads to its own way. From Windows a server can't be set up with a password yet, so there it is not offered. */
function Kinds({ list, onInstabox, onVps }: { list: { current: HTMLDivElement | null }; onInstabox: () => void; onVps: () => void }) {
  const account = useEngine((s) => s.instabox?.account);
  const theirs = useEngine((s) => (s.instabox?.others.length ?? 0) > 0);
  return (
    <div className="lc-vps-ways" ref={list}>
      <button type="button" className="lc-vps-way l-focus" onClick={onInstabox}>
        <span className="lc-vps-ic" aria-hidden>
          <I.cloud size={20} />
        </span>
        <span className="lc-vps-tx">
          <b>{theirs ? "Use yours at Instabox" : "Make one at Instabox"}</b>
          <small>{account && account.tier !== "free" ? "Nothing to set up. It's on the plan you have there." : `Nothing to set up. About ${PLAN_MONTH} a month.`}</small>
        </span>
        <I.chevR size={14} />
      </button>
      {!os.windows && (
        <button type="button" className="lc-vps-way l-focus" data-vps="" onClick={onVps}>
          <span className="lc-vps-ic" aria-hidden>
            <I.server size={20} />
          </span>
          <span className="lc-vps-tx">
            <b>I have a VPS</b>
            <small>You need its address, username and password.</small>
          </span>
          <I.chevR size={14} />
        </button>
      )}
    </div>
  );
}

/**
  Over SSH: the hosts to pick from, then the run. A run is read until it has the computer it paired or a problem; a problem
  offers its one fix (try again, fetch Node) or a way back to the hosts.
*/
function OverSsh({ live, target: first, onReady, onOpenEnv, onDone, onCancel }: { /** Started with at once. */ target?: string; /** Takes over once the computer is ready for sessions, with its target. */ onReady?: (target: string) => void; live: { current: string | null }; onOpenEnv: (id: string) => void; onDone: () => void; onCancel: () => void }) {
  const list = useEngine((x) => x.computers);
  const [hosts, setHosts] = useState<SshHost[] | null>(null);
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState<string | null>(null);
  /*
    The run being read, and a count that moves with each start: the engine answers a run it carries on (Fetch Node) with
    the same id, so the id alone would never read it again once its problem had stopped the reading.
  */
  const [poll, setPoll] = useState<{ runId: string; n: number } | null>(null);
  const runId = poll?.runId ?? null;
  const [run, setRun] = useState<SshRun | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // Set once this way has gone (the dialog closed, or With a code picked): a run the engine names after that is stopped as it is named.
  const gone = useRef(false);
  useEffect(() => {
    let on = true;
    // Here again (development runs a new view's effects twice): only the cleanup that is last says it went.
    gone.current = false;
    // No engine to answer yet reads as no hosts: a typed user@host still works.
    void rpc("environments.hosts", {}).then((h) => on && setHosts(h)).catch(() => on && setHosts([]));
    return () => {
      on = false;
      gone.current = true;
      // Turning to With a code leaves this way: a run still going stops with it.
      if (live.current) void rpc("environments.cancel", { runId: live.current }).catch(() => {});
      live.current = null;
    };
  }, []);
  useEffect(() => {
    // A moment later, so a view made twice while developing starts one run, not two.
    const t = first ? window.setTimeout(() => void start(first), 0) : 0;
    return () => clearTimeout(t);
  }, []);
  const ready = run?.computerId;
  useEffect(() => {
    if (ready && target) onReady?.(target);
  }, [ready]);
  const start = async (t: string, fetchNode = false) => {
    setTarget(t);
    // Carried on, the steps already done stay on screen and the one that stopped is in work again; a new run starts blank.
    setRun((r) => (fetchNode ? resumed(r) : null));
    try {
      const r = await rpc("environments.add", { target: t, ...(fetchNode ? { fetchNode } : {}) });
      if (gone.current) return void rpc("environments.cancel", { runId: r.runId }).catch(() => {});
      live.current = r.runId;
      setPoll((p) => ({ runId: r.runId, n: (p?.n ?? 0) + 1 }));
    } catch (e) {
      fail(e);
      setTarget(null);
    }
  };
  useEffect(() => {
    if (!runId) return;
    let on = true;
    const read = () =>
      void rpc("environments.run", { runId })
        .then((r) => {
          if (!on) return;
          setRun(r);
          if (r.computerId || r.problem) {
            clearInterval(t);
            if (live.current === runId) live.current = null;
          }
        })
        .catch((e) => {
          if (!on) return;
          clearInterval(t);
          if (live.current === runId) live.current = null;
          // No step is at work once the run can't be read: the one that was reads as failed beside the problem.
          setRun((r) => lostRun(r, runId, target ?? "", e instanceof Error ? e.message : String(e)));
        });
    const t = window.setInterval(read, RUN_EVERY_MS);
    read();
    return () => ((on = false), clearInterval(t));
  }, [poll?.n]);
  const back = () => {
    setTarget(null);
    setPoll(null);
    setRun(null);
    window.setTimeout(() => field.current?.focus(), 0);
  };
  const act = (a: ProblemAct) => (a === "pick" || a === "self" ? back() : a === "fetch" ? void start(target!, true) : void start(target!));

  if (!target) {
    const shown = pickerHosts(hosts ?? [], list, query);
    // 1 to 9 pick a host while the field is empty, or from anywhere else in the list; typed into a target they are its digits.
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
        <label className="lc-env-label" htmlFor="lc-env-q">
          Computer
        </label>
        <span className="lc-env-field">
          <I.search size={14} />
          <input
            ref={field}
            id="lc-env-q"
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
        <p className="lc-env-hint">This way Liner Code signs in with the keys your SSH already uses. It never asks for the server's password here, and opens no port on the server. The keys of your API endpoints go to it over SSH; change which on its page.</p>
      </div>
    );
  }

  const shownTarget = run?.target || target;
  const steps = SSH_STEPS.map((key, i) => run?.steps.find((s) => s.key === key) ?? { key, state: !run && i === 0 ? ("working" as const) : ("waiting" as const) }).map((s) => ({ key: s.key, state: s.state, title: stepWords(s.key, shownTarget, s.state), note: stepNote(s.key, s.state, s.fact) }));
  const problem = run?.problem ? problemWords(run.problem, shownTarget) : null;
  const host = hosts?.find((h) => h.alias === target);
  return (
    <>
      <div className="lc-env-pick">
        <span className="lc-env-label">Computer</span>
        <span className="lc-env-field" data-still>
          <I.server size={14} />
          <b>{shownTarget}</b>
          {host && <span className="lc-env-host-l">{hostLine(host)}</span>}
        </span>
      </div>
      <RunSteps label={`Adding ${shownTarget}`} steps={steps} />
      {!problem && !run?.computerId && <RunFoot steps={steps} onCancel={onCancel} />}
      {problem && (
        <div className="lc-env-panel" role="alert">
          <b>{problem.title}</b>
          {problem.line && <p>{problem.line}</p>}
          {problem.command && <CommandBox text={problem.command} />}
          <div className="lc-env-panel-foot">
            <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={() => act(problem.quiet.act)}>
              {problem.quiet.label}
            </button>
            <span className="lc-grow" />
            <button type="button" className="lc-btn" data-kind="ink" data-size="lg" onClick={() => act(problem.main.act)}>
              {problem.main.label}
            </button>
          </div>
        </div>
      )}
      {run?.computerId && !onReady && <Ready id={run.computerId} target={shownTarget} list={list} onChange={onOpenEnv} onAnother={back} onDone={onDone} />}
    </>
  );
}

/** The panel once it paired: it is ready, what it may use and where its sessions start, each with Change, and Add another or Done. */
function Ready({ id, target, list, onChange, onAnother, onDone }: { id: string; target: string; list: Computer[]; onChange: (id: string) => void; onAnother: () => void; onDone: () => void }) {
  const endpoints = useEngine((x) => x.settings.endpoints) ?? [];
  const c = list.find((x) => x.id === id);
  const name = c?.name ?? target;
  const uses = c ? [...(c.opencodeGo ? ["OpenCode Go"] : []), ...c.endpoints.map((e) => endpoints.find((x) => x.id === e)?.label ?? e)] : [];
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => done.current?.focus(), []);
  return (
    <div className="lc-env-panel">
      <b>{name} is ready</b>
      <p>Pick it under the message box when you start a session. Work goes on there while {os.here} sleeps, and catches up here when it wakes.</p>
      <div className="lc-env-facts">
        <span className="lc-env-fact">
          <span>May use</span>
          <b>{uses.length ? uses.join(" · ") : "Nothing yet"}</b>
          <button type="button" className="lc-btn" data-kind="ghost" onClick={() => onChange(id)}>
            Change
          </button>
        </span>
        <span className="lc-env-fact">
          <span>Its sessions start at</span>
          <b>{c ? accessOf(c.access).label : "Ask first"}</b>
          <button type="button" className="lc-btn" data-kind="ghost" onClick={() => onChange(id)}>
            Change
          </button>
        </span>
      </div>
      <div className="lc-env-panel-foot">
        <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={onAnother}>
          Add another
        </button>
        <span className="lc-grow" />
        <button ref={done} type="button" className="lc-btn" data-kind="ink" data-size="lg" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

const minutes = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
  With a code: a one-time code and the message the bot needs, with Copy and the code's time left. First a line on whether
  the other computer can call this Mac: green with how, or, while Liner MCP's listener is off or has no address from the
  internet, the amber words with the way to fix it. When a computer this dialog hadn't seen pairs, it gives way to its row.
*/
function WithCode({ onPaired }: { onPaired: (c: Computer) => void }) {
  const outside = useEngine((x) => x.settings.outside === true);
  const reach = useEngine((x) => x.settings.mcpReach);
  const list = useEngine((x) => x.computers);
  const [p, setP] = useState<ComputerPairing | null>(null);
  const [busy, setBusy] = useState(false);
  const before = useRef<Set<string>>(new Set());
  const make = async () => {
    setBusy(true);
    try {
      before.current = new Set(list.map((c) => c.id));
      setP(await rpc("computers.pair", {}));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  // A code as it opens, and again once apps are let in (it waited on that).
  useEffect(() => {
    if (outside && !p && !busy) void make();
  }, [outside]);
  useEffect(() => {
    const c = p && list.find((x) => !before.current.has(x.id));
    if (c) onPaired(c);
  }, [list, p]);
  const now = useNow(Boolean(p));
  const left = p ? Math.max(0, p.expiresAt - now) : 0;
  const local = p ? /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(p.to) : false;
  const how = reachHow(reach);
  if (!outside)
    return (
      <div className="lc-mcp-fix lc-env-fix" data-tone="warn">
        <span>The other computer reaches {os.here} through Liner MCP, so let apps outside Liner Code in first.</span>
        <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => openPlace("mcp")}>
          Open Liner MCP
        </button>
      </div>
    );
  // The one-paste message names the package this Mac hands out; one without it (a build with no package) is shown whole.
  const oneLine = p ? p.message.includes(PACKAGE_PATH) : true;
  return (
    <div className="lc-env-code">
      {p && local ? (
        <div className="lc-mcp-fix lc-env-fix" data-tone="warn">
          <span>No address from the internet yet, so only {os.here} can reach this one. Turn on From the internet in Liner MCP, then make a new code.</span>
          <span className="lc-mcp-acts">
            <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => openPlace("mcp")}>
              Open Liner MCP
            </button>
            <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" disabled={busy} onClick={() => void make()}>
              Make a new code
            </button>
          </span>
        </div>
      ) : (
        how && (
          <p className="lc-env-ok">
            <I.checkPassed size={16} />
            The other computer calls {os.here}, and {os.here} can be reached: {how}.
          </p>
        )
      )}
      {!p ? (
        <div className="lc-mcp-step">
          <p>{busy ? "Making a code" : "No code yet."}</p>
          {!busy && (
            <button type="button" className="lc-btn" data-kind="ink" data-size="sm" onClick={() => void make()}>
              Make a code
            </button>
          )}
        </div>
      ) : !left ? (
        <div className="lc-mcp-step">
          <p>The code ran out. Make a new one and send the bot the new message.</p>
          <button type="button" className="lc-btn" data-kind="ink" data-size="sm" disabled={busy} onClick={() => void make()}>
            Make a new code
          </button>
        </div>
      ) : (
        <>
          <span className="lc-env-label">Paste this on the other computer</span>
          {oneLine ? <CommandBox text={commandLine(p.message)} copies={p.message} said="Message copied" /> : (
            <>
              <pre className="lc-mcp-msg">{p.message}</pre>
              <button type="button" className="lc-btn" data-kind="plain" data-size="sm" onClick={() => copy(p.message, "Message copied")}>
                <I.copy size={13} />
                Copy the message
              </button>
            </>
          )}
          <p className="lc-env-hint">
            {oneLine ? "One line installs it and pairs." : "Send the bot the package file too."} The code works once and runs out in {minutes(left)}.
          </p>
          <span className="lc-env-wait">
            <StepMark state="working" size={14} live />
            Waiting for it to call. This turns into its row once it pairs.
          </span>
        </>
      )}
    </div>
  );
}
