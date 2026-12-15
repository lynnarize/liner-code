/*
  Add an environment (Settings › Environments, and Home's place chip through it): one dialog in the one-card shape, a head
  row with its name and what it is for, then two ways to pick from. Over SSH lists the hosts in your SSH config (or takes
  user@host) and, once one is picked, shows this Mac setting it up step by step (environments.add, then environments.run
  read a few times a second) until it is paired or a problem stops it, with the one fix that problem has. With a code is
  the pairing the page had before, moved in here: a one-time code and the message for a bot, its time left, and the wait
  for the other computer to call. The engine does the work (engine/src/ssh-env.ts, computers.ts); the words are
  environments.ts's, so a test can read them.
*/
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Computer, ComputerPairing, SshHost, SshRun } from "@contracts";
import { PACKAGE_PATH, SSH_STEPS } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I, StepMark } from "../icons";
import { accessOf } from "../model";
import * as os from "../os";
import { closeSheet, openSheet } from "../sheet";
import { useNow } from "./LinerMcp";
import { commandLine, hostLine, lostRun, pickerHosts, problemWords, reachHow, resumed, stepWords, typedTarget, type ProblemAct } from "./environments.ts";
import "./liner-mcp.css";
import "./environments.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const copy = (text: string, said = "Copied") => void navigator.clipboard.writeText(text).then(() => toast(said));
const openPlace = (place: string) => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: place }));
/** How often a run is read while it goes. */
const RUN_EVERY_MS = 400;

type Way = "ssh" | "code";

/**
  The dialog. `onOpenEnv` opens an environment's own settings on the page (the Done panel's Change); `onClose` runs once it
  has faded out, and the browser gives the focus back to what opened it (the Add environment button).
*/
export function AddEnvironment({ onClose, onOpenEnv }: { onClose: () => void; onOpenEnv: (id: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [way, setWay] = useState<Way>("ssh");
  // The run under way, so closing the dialog can stop it.
  const live = useRef<string | null>(null);
  useEffect(() => {
    openSheet(ref.current);
    return () => {
      if (live.current) void rpc("environments.cancel", { runId: live.current }).catch(() => {});
    };
  }, []);
  // Set while it closes by our own hand, so the close event that follows isn't taken for one the browser made by itself.
  const ours = useRef(false);
  const leave = (then?: () => void) => {
    if (live.current) void rpc("environments.cancel", { runId: live.current }).catch(() => {});
    live.current = null;
    ours.current = true;
    closeSheet(ref.current, () => (onClose(), then?.()));
  };
  // A second Escape soon after one held back closes the dialog without asking: then it is told here, and a run stops.
  const closedByBrowser = () => {
    if (ours.current) return void (ours.current = false);
    if (live.current) void rpc("environments.cancel", { runId: live.current }).catch(() => {});
    live.current = null;
    onClose();
  };
  const pressedOutside = useRef(false);
  // The two ways are a radio pair: the arrows move between them, as any radio group's do.
  const ways = useRef<(HTMLButtonElement | null)[]>([]);
  const arrows = (e: KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const next: Way = way === "ssh" ? "code" : "ssh";
    setWay(next);
    ways.current[next === "ssh" ? 0 : 1]?.focus();
  };
  return (
    <dialog
      ref={ref}
      className="lc-sheet lc-env-dlg"
      aria-labelledby={`${id}-t`}
      onClose={closedByBrowser}
      onCancel={(e) => (e.preventDefault(), leave())}
      onPointerDown={(e) => (pressedOutside.current = e.target === ref.current)}
      onClick={(e) => e.target === ref.current && pressedOutside.current && leave()}
    >
      <div className="lc-sheet-frame lc-env-frame">
        <div className="lc-env-head">
          <h2 id={`${id}-t`}>Add an environment</h2>
          <span className="lc-env-head-d">Another computer your sessions can run on</span>
          <span className="lc-grow" />
          <button type="button" className="lc-ib l-focus" aria-label="Close" onClick={() => leave()}>
            <I.close size={16} />
          </button>
        </div>
        <div className="lc-env-body">
          <div className="lc-env-ways" role="radiogroup" aria-label="How to add it" onKeyDown={arrows}>
            <WayCard at={0} refs={ways} on={way === "ssh"} onPick={() => setWay("ssh")} icon={<I.terminal size={16} />} title="Over SSH" note="For your own server. Liner Code sets it up and pairs by itself." />
            <WayCard at={1} refs={ways} on={way === "code"} onPick={() => setWay("code")} icon={<I.key size={16} />} title="With a code" note={`For a bot's computer, or one you can't reach over SSH.`} />
          </div>
          {way === "ssh" ? <OverSsh live={live} onOpenEnv={(c) => leave(() => onOpenEnv(c))} onDone={() => leave()} /> : <WithCode onPaired={(c) => leave(() => toast.success(`${c.name} paired`, { description: "Its sessions show in the sidebar under its name." }))} />}
        </div>
      </div>
    </dialog>
  );
}

function WayCard({ at, refs, on, onPick, icon, title, note }: { at: number; refs: { current: (HTMLButtonElement | null)[] }; on: boolean; onPick: () => void; icon: ReactNode; title: string; note: string }) {
  return (
    <button ref={(el) => void (refs.current[at] = el)} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className="lc-env-way l-focus" data-on={on || undefined} onClick={onPick}>
      <span className="lc-env-way-i">{icon}</span>
      <span className="lc-env-way-t">
        <b>{title}</b>
        <small>{note}</small>
      </span>
    </button>
  );
}

/**
  Over SSH: the hosts to pick from, then the run. A run is read until it has the computer it paired or a problem; a problem
  offers its one fix (try again, fetch Node) or a way back to the hosts.
*/
function OverSsh({ live, onOpenEnv, onDone }: { live: { current: string | null }; onOpenEnv: (id: string) => void; onDone: () => void }) {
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
          Server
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
            {shown.map((h, i) => (
              <button key={h.alias} type="button" role="listitem" className="lc-env-host l-focus" onClick={() => void start(h.alias)}>
                <I.server size={16} />
                <b>{h.alias}</b>
                <span className="lc-env-host-l">{hostLine(h)}</span>
                <span className="lc-grow" />
                {i < 9 && <kbd className="lc-env-kbd">{i + 1}</kbd>}
              </button>
            ))}
          </div>
        ) : (
          <p className="lc-env-none">{query.trim() ? "No host in your SSH config by that name. Press Enter to use it as typed." : "No hosts in your SSH config yet. Type user@host."}</p>
        )}
        <p className="lc-env-hint">Liner Code signs in with the keys your SSH already uses. It never asks for a server's password, and opens no port on the server. The keys of your API endpoints go to it over SSH; change which under May use.</p>
      </div>
    );
  }

  const steps = SSH_STEPS.map((key, i) => run?.steps.find((s) => s.key === key) ?? { key, state: !run && i === 0 ? ("working" as const) : ("waiting" as const) });
  const shownTarget = run?.target || target;
  const problem = run?.problem ? problemWords(run.problem, shownTarget) : null;
  return (
    <>
      <div className="lc-env-steps" role="list" aria-label={`Adding ${shownTarget}`}>
        {steps.map((s) => (
          <div key={s.key} role="listitem" className="lc-env-step" data-state={s.state}>
            <StepMark state={s.state} size={16} live={s.state === "working"} />
            <span className="lc-env-step-t">{stepWords(s.key, shownTarget)}</span>
            {s.state === "done" && s.fact && <span className="lc-env-step-f">{s.fact}</span>}
          </div>
        ))}
      </div>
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
      {run?.computerId && <Ready id={run.computerId} target={shownTarget} list={list} onChange={onOpenEnv} onAnother={back} onDone={onDone} />}
    </>
  );
}

/** A command in the mono box, with Copy at its end. */
function CommandBox({ text, copies, said }: { text: string; copies?: string; said?: string }) {
  return (
    <span className="lc-env-cmd">
      <code title={text}>{text}</code>
      <button type="button" className="lc-btn" data-kind="plain" onClick={() => copy(copies ?? text, said)}>
        <I.copy size={14} />
        Copy
      </button>
    </span>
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
