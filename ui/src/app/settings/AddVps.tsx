/*
  "I have a VPS" in Add a computer (AddEnvironment.tsx; contracts/src/vps.ts): a server of the person's own from its address, username and
  password, with no terminal. The form, or one line to paste in the provider's web console for a server with no password; its fingerprint, asked
  about once; the six steps as they go; and the server ready, with an answer a model gave from there, whether bots go to live on it, and Make it safer.

  The password is held in this view's state alone. It goes to the engine once, with the call that starts the run or goes on with it, and is
  emptied as soon as that call has answered, and with the pop-up. The words and which screen comes when are vps-words.ts's, so a test can read them.
*/
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import type { VpsLook, VpsRun } from "@contracts";
import { Checkbox } from "@liner/components/checkbox/checkbox";
import { toast } from "@liner/components/toast/toast";
import { saysGo } from "../bots/always-words";
import { useSheetGrow } from "../bots/leaving";
import { liveBots } from "../bots/words";
import { ColourMark } from "../colour-logos";
import { EngineAway, rpcMac, useEngine } from "../engine";
import { I, StepMark } from "../icons";
import { markOf } from "../model";
import * as os from "../os";
import { CommandBox, RunSteps } from "./RunSteps";
import { atOnce, botsGo, formOf, goesOn, leftLine, lostSafer, lostVps, noHello, saferGoes, saferWords, screenAfter, screenOf, serverLine, stopWords, vpsSteps, wrongOf, type FieldWrong, type VpsAt, type VpsWay } from "./vps-words.ts";
import { saferWatch } from "./vps-watch.ts";
import "./vps.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** How often a run is read while it goes, and while the server is made safer, which takes minutes. */
const RUN_EVERY_MS = 400;
const SAFER_EVERY_MS = 1500;
/** An end that was on screen for less than this as the pop-up went wasn't read by anyone. */
const UNREAD_MS = 1000;
/** Says how Make it safer ended once the pop-up it was pressed in is gone. A failure stays until it is put away: it may end while nobody looks. */
const watch = saferWatch({
  read: (runId) => rpcMac("vps.run", { runId }),
  again: (runId) => rpcMac("vps.safer", { runId }),
  say: (w, retry) => void (w.bad ? toast.error : toast.success)(w.title, { description: w.line, duration: w.bad ? Infinity : 12_000, ...(retry ? { action: { label: "Try again", onClick: retry } } : {}) }),
  away: (e) => e instanceof EngineAway,
  every: SAFER_EVERY_MS,
});

/** One screen of the pop-up: its name between Back and Close, what it says, and its foot. Its name takes the keyboard as it comes, so nothing on it is pressed by an Enter meant for the one before. */
export function Screen({ id, title, heading, onBack, onClose, foot, children }: { /** The pop-up's name is this one's. */ id: string; title: string; heading?: RefObject<HTMLHeadingElement | null>; onBack?: () => void; onClose: () => void; foot?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="lc-env-head">
        {onBack && (
          <button type="button" className="lc-ib l-focus lc-vps-back" aria-label="Back" onClick={onBack}>
            <I.chevL size={16} />
          </button>
        )}
        <h2 id={id} ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <span className="lc-grow" />
        <button type="button" className="lc-ib l-focus" aria-label="Close" onClick={onClose}>
          <I.close size={16} />
        </button>
      </div>
      <div className="lc-vps-body">{children}</div>
      {foot && <div className="lc-vps-foot">{foot}</div>}
    </>
  );
}

/** `onLeave` closes the pop-up with its fade; `bringing`: opened to bring bots here, so nothing is said of bots going there. */
export function AddVps({ titleId, bringing, onBack, onLeave }: { titleId: string; bringing?: boolean; onBack: () => void; onLeave: () => void }) {
  const [at, setAt] = useState<VpsAt>("form");
  const [way, setWay] = useState<VpsWay>("password");
  const [address, setAddress] = useState("");
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [wrong, setWrong] = useState<FieldWrong | null>(null);
  const [busy, setBusy] = useState(false);
  const [look, setLook] = useState<VpsLook | null>(null);
  const [run, setRun] = useState<VpsRun | null>(null);
  // The run being read, and a count that moves each time it is to be read again: Try again answers with the same id.
  const [poll, setPoll] = useState<{ runId: string; n: number } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const inside = useRef<HTMLDivElement>(null);
  const fields = { address: useRef<HTMLInputElement>(null), user: useRef<HTMLInputElement>(null), password: useRef<HTMLInputElement>(null) };
  // The run still going, which stops with the pop-up; and one that is ready, which hears of the bots once.
  const live = useRef<string | null>(null);
  const ready = useRef<string | null>(null);
  const told = useRef(false);
  // Make it safer as it goes here: its press while that is on its way, and when its end came on screen. The pop-up may go before either was seen.
  const safer = useRef<{ runId: string; address: string; press: Promise<unknown>; taken?: true; endedAt?: number } | null>(null);
  const gone = useRef(false);
  // Each press on Connect has a number: an answer that comes after Back, or after another press, is for nobody.
  const asked = useRef(0);
  // What the run was started with: with another address or username typed since, Connect starts a new one.
  const started = useRef("");
  const typed = `${user.trim()}@${address.trim()}`;
  const stopped = Boolean(run?.problem);
  useSheetGrow(inside, `${at} ${stopped} ${Boolean(wrong)}`);
  useEffect(() => {
    // Here again (development runs a new view's effects twice): only the cleanup that is last says it went.
    gone.current = false;
    return () => {
      gone.current = true;
      if (live.current) void rpcMac("vps.cancel", { runId: live.current }).catch(() => {});
      // Closed another way than by Done: as with its box not ticked.
      if (ready.current) void rpcMac("vps.done", { runId: ready.current, bots: false }).catch(() => {});
      const s = safer.current;
      if (s && (s.endedAt === undefined || Date.now() - s.endedAt < UNREAD_MS)) void s.press.then(() => watch.watch({ runId: s.runId, address: s.address }), fail);
      live.current = ready.current = safer.current = null;
    };
  }, []);
  // The keyboard goes to the box that is wrong, else to the first empty one; on a screen with no boxes, to its name. Only as a screen comes or something
  // is found wrong: a word typed that clears what was wrong leaves it where it is.
  const shown = useRef<VpsAt | null>(null);
  useEffect(() => {
    const came = shown.current !== at;
    shown.current = at;
    if (!came && !wrong) return;
    const boxes = at === "form" ? (["address", "user", "password"] as const) : at === "line" && wrong ? (["address", "user"] as const) : [];
    const to = boxes.find((f) => f === wrong?.field) ?? boxes.find((f) => !fields[f].current?.value);
    (to ? fields[to].current : heading.current)?.focus({ preventScroll: true });
  }, [at, wrong]);

  const show = (next: VpsAt) => {
    asked.current++;
    setBusy(false);
    setWrong(null);
    setAt(next);
  };
  /** Shows what stopped it: under its box, or on a screen of its own. A password the server didn't take is emptied. */
  const stop = (p: NonNullable<VpsRun["problem"]>, by: VpsWay, done?: number) => {
    const next = screenOf(p, by, done);
    setBusy(false);
    setAt(next);
    setWrong(next === "form" || next === "line" ? wrongOf(p) : null);
    if (p.kind === "password" || p.kind === "root-password") setPassword("");
  };

  /** Starts it, on the person's yes to the fingerprint or one said before. The password is gone from here once the engine has answered. */
  const start = async (l: VpsLook, by: VpsWay) => {
    const n = ++asked.current;
    started.current = typed;
    setRun(null);
    setPoll(null);
    setBusy(true);
    setWrong(null);
    setAt("run");
    try {
      const r = await rpcMac("vps.start", { lookId: l.lookId, ...(by === "password" ? { password } : {}) });
      if (gone.current) return void rpcMac("vps.cancel", { runId: r.runId }).catch(() => {});
      live.current = r.runId;
      setPoll((p) => ({ runId: r.runId, n: (p?.n ?? 0) + 1 }));
    } catch (e) {
      if (gone.current || n !== asked.current) return;
      setAt(formOf(by));
      setWrong({ field: "all", text: said(e) });
    } finally {
      setPassword("");
      setBusy(false);
    }
  };
  /** Goes on with the run that stopped, from its step. `anew`: with the password typed again. */
  const again = async (r: VpsRun, anew: boolean) => {
    setBusy(true);
    setWrong(null);
    try {
      const next = await rpcMac("vps.again", { runId: r.id, ...(anew ? { password } : {}) });
      if (gone.current) return void rpcMac("vps.cancel", { runId: next.runId }).catch(() => {});
      live.current = next.runId;
      setRun(goesOn(r));
      setAt("run");
      setPoll((p) => ({ runId: next.runId, n: (p?.n ?? 0) + 1 }));
    } catch (e) {
      if (gone.current) return;
      // The engine doesn't know the run any more: Connect starts a new one.
      if (!(e instanceof EngineAway)) setRun(null);
      setAt(formOf(r.way));
      setWrong({ field: "all", text: said(e) });
    } finally {
      setPassword("");
      setBusy(false);
    }
  };
  const connect = async (by: VpsWay) => {
    if (busy) return;
    if (by === "password" && run?.problem && run.needsPassword && started.current === typed) return void again(run, true);
    const n = ++asked.current;
    setWay(by);
    setBusy(true);
    setWrong(null);
    try {
      const l = await rpcMac("vps.look", { address: address.trim(), user: user.trim() });
      if (gone.current || n !== asked.current) return;
      if ("problem" in l) return stop(l.problem, by);
      setLook(l);
      setBusy(false);
      if (l.known) void start(l, by);
      else setAt("sure");
    } catch (e) {
      if (gone.current || n !== asked.current) return;
      setBusy(false);
      setWrong({ field: "all", text: said(e) });
    }
  };
  // Pressed again after a stop: at once with the key, or once the password was typed again.
  const retry = () => {
    if (!run || busy) return;
    if (run.needsPassword) return (setAt("form"), setWrong(null));
    void again(run, false);
  };

  const goes = saferGoes(run?.ready?.safer);
  useEffect(() => {
    if (!poll) return;
    let on = true;
    let over = false;
    const read = () =>
      void rpcMac("vps.run", { runId: poll.runId }).then(
        (r) => {
          // Read before the press on Make it safer was taken, it still stands as it did, which is no end.
          if (!on || over || (safer.current && !safer.current.taken)) return;
          setRun(r);
          if (r.ready && !told.current) ready.current = r.id;
          if (r.ready || r.problem) live.current = null;
          if (safer.current && !saferGoes(r.ready?.safer)) safer.current.endedAt ??= Date.now();
          if (r.problem) stop(r.problem, r.way, r.steps.filter((s) => s.state === "done").length);
          else setAt(screenAfter(r));
          if (r.problem || (r.ready && !saferGoes(r.ready.safer))) ((over = true), clearInterval(t));
        },
        (e) => {
          // The engine away for a moment: the run goes on, and is read again.
          if (!on || over || e instanceof EngineAway) return;
          ((over = true), clearInterval(t));
          live.current = null;
          setRun((r) => (r?.ready ? lostSafer(r) : lostVps(r ?? { id: poll.runId, address: address.trim(), user: user.trim(), way, steps: [] }, said(e))));
        },
      );
    const t = window.setInterval(read, goes ? SAFER_EVERY_MS : RUN_EVERY_MS);
    read();
    return () => ((on = false), clearInterval(t));
  }, [poll?.n, goes]);

  const makeSafer = () => {
    const r = run?.ready;
    if (!run || !r?.safer) return;
    const was = r.safer;
    // At work from the press on, so a second one finds no button.
    setRun({ ...run, ready: { ...r, safer: { ...was, at: was.keysOnly ? "updates" : "keys", problem: undefined, returning: undefined, unsure: undefined } } });
    const press = rpcMac("vps.safer", { runId: run.id });
    const mine: NonNullable<typeof safer.current> = { runId: run.id, address: run.address, press };
    safer.current = mine;
    void press.then(() => void (mine.taken = true), (e) => {
      // Said by whoever watches it then.
      if (gone.current) return;
      safer.current = null;
      fail(e);
      setRun((x) => (x?.ready ? { ...x, ready: { ...x.ready, safer: was } } : x));
    });
  };
  const finish = (bots: boolean) => {
    const id = ready.current;
    // Said once: it is read on while the pop-up fades, and its going must not say it again.
    told.current = true;
    ready.current = null;
    if (id) void rpcMac("vps.done", { runId: id, bots }).catch(fail);
    onLeave();
  };

  const submit = (e: FormEvent, by: VpsWay) => (e.preventDefault(), void connect(by));
  const edit = (set: (v: string) => void) => (v: string) => (set(v), setWrong(null));
  const boxes = (
    <>
      <Field label="Address" value={address} onChange={edit(setAddress)} input={fields.address} placeholder="203.0.113.25" wrong={wrong?.field === "address" ? wrong.text : undefined} />
      <Field label="Username" value={user} onChange={edit(setUser)} input={fields.user} placeholder="root or ubuntu" wrong={wrong?.field === "user" ? wrong.text : undefined} />
    </>
  );
  const whole = wrong?.field === "all" && <Wrong text={wrong.text} />;
  const screen = { id: titleId, heading, onClose: onLeave };

  return (
    <div ref={inside} className="lc-vps" data-at={at}>
      {at === "form" ? (
        <form className="lc-vps-form" autoComplete="off" onSubmit={(e) => submit(e, "password")}>
          <Screen
            {...screen}
            title="Your VPS"
            onBack={onBack}
            foot={
              <>
                <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={() => (setPassword(""), show("line"))}>
                  I don't have a password
                </button>
                <span className="lc-grow" />
                <button type="submit" className="lc-btn" data-kind="ink" data-size="lg" disabled={busy || !address.trim() || !user.trim() || !password}>
                  {busy ? "Reaching it…" : "Connect"}
                </button>
              </>
            }
          >
            <p>Copy these from your provider's page for the server.</p>
            <div className="lc-vps-fields">
              {boxes}
              <Field label="Password" value={password} onChange={edit(setPassword)} input={fields.password} type="password" placeholder="The one you set for the server" wrong={wrong?.field === "password" ? wrong.text : undefined} hint={!wrong && run?.needsPassword && started.current === typed ? "It stopped while it still needed the password, which isn't kept. Type it again to go on." : undefined} />
              {whole}
            </div>
            <WhereToFind />
            <p className="lc-vps-safe">
              <I.lock size={14} />
              <span>Liner uses the password once, to switch to a key of its own. It's never saved.</span>
            </p>
          </Screen>
        </form>
      ) : at === "line" ? (
        <form className="lc-vps-form" autoComplete="off" onSubmit={(e) => submit(e, "key")}>
          <Screen
            {...screen}
            title="Add it without a password"
            onBack={() => show("form")}
            foot={
              <>
                <span className="lc-grow" />
                <button type="submit" className="lc-btn" data-kind="ink" data-size="lg" disabled={busy || !address.trim() || !user.trim()}>
                  {busy ? "Reaching it…" : "Connect"}
                </button>
              </>
            }
          >
            <ol className="lc-vps-ol">
              <li>
                <span>
                  Open the <b>web console</b> on your provider's page and sign in. Some call it Terminal or VNC.
                </span>
              </li>
              <li>
                <span>Paste this line there and press Enter. It lets {os.here} in, and nothing else.</span>
                <KeyLine />
              </li>
              <li>
                <span>Type where the server is.</span>
                <div className="lc-vps-two">{boxes}</div>
              </li>
            </ol>
            {whole}
          </Screen>
        </form>
      ) : at === "keys" ? (
        <Screen
          {...screen}
          title="Your VPS"
          onBack={() => show("form")}
          foot={
            <>
              <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={() => show("form")}>
                Go back
              </button>
              <span className="lc-grow" />
              <button type="button" className="lc-btn" data-kind="ink" data-size="lg" onClick={() => show("line")}>
                Show me how
              </button>
            </>
          }
        >
          <Notice icon={<I.key size={20} />} title="This server takes no passwords">
            That's a safe way to have it. Paste one line in your provider's web console instead, and Liner does the rest.
          </Notice>
        </Screen>
      ) : at === "expired" || at === "changed" ? (
        <Screen
          {...screen}
          title="Your VPS"
          onBack={() => show(formOf(way))}
          foot={
            <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={() => show(formOf(way))}>
              Go back
            </button>
          }
        >
          {at === "expired" ? (
            <Notice icon={<I.key size={20} />} title="The server wants a new password first">
              Sign in once in your provider's web console and set the new password it asks for. Then come back and type that one here.
            </Notice>
          ) : (
            <Notice icon={<I.alert size={20} />} title="This isn't the server you said yes to">
              Another fingerprint answers at this address now. Someone may stand between {os.here} and your server, or it was reinstalled. Liner won't connect to it. If you reinstalled it yourself, take it off your list if it's there, then add it again. If not, ask your provider.
            </Notice>
          )}
        </Screen>
      ) : at === "sure" && look ? (
        <Screen
          {...screen}
          title="Is this your server?"
          onBack={() => show(formOf(way))}
          foot={
            <>
              <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={() => show(formOf(way))}>
                Go back
              </button>
              <span className="lc-grow" />
              <button type="button" className="lc-btn" data-kind="ink" data-size="lg" disabled={busy} onClick={() => void start(look, way)}>
                Yes, it's mine
              </button>
            </>
          }
        >
          <p>{os.Here} hasn't connected to it before. If you copied the address from your provider's page, it's yours.</p>
          <dl className="lc-vps-facts">
            <div>
              <dt>Address</dt>
              <dd>{look.address}</dd>
            </div>
            <div>
              <dt>Its fingerprint</dt>
              <dd className="lc-vps-mono">{look.fingerprint}</dd>
            </div>
          </dl>
          <p className="lc-vps-small">To be extra sure, compare the fingerprint with the one in your provider's web console.</p>
        </Screen>
      ) : at === "ready" && run?.ready ? (
        <Ready screen={screen} run={run} bringing={bringing} onSafer={makeSafer} onDone={finish} />
      ) : (
        <Going screen={screen} run={run} way={way} user={run?.user ?? user.trim()} address={run?.address ?? look?.address ?? address.trim()} busy={busy} onAgain={retry} />
      )}
    </div>
  );
}

/** What a screen of these hands to its frame. */
type Frame = { id: string; heading: RefObject<HTMLHeadingElement | null>; onClose: () => void };

/** One box of the form, with what is wrong with it said under it. */
function Field({ label, value, onChange, input, type = "text", placeholder, wrong, hint }: { label: string; value: string; onChange: (v: string) => void; input: RefObject<HTMLInputElement | null>; type?: "text" | "password"; placeholder: string; wrong?: string; hint?: string }) {
  const id = useId();
  return (
    <div className="lc-vps-field">
      <label htmlFor={id}>{label}</label>
      <input ref={input} id={id} type={type} value={value} placeholder={placeholder} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={wrong ? true : undefined} aria-describedby={wrong || hint ? `${id}-w` : undefined} onChange={(e) => onChange(e.target.value)} />
      {wrong ? <Wrong id={`${id}-w`} text={wrong} /> : hint && <p id={`${id}-w`} className="lc-vps-small" role="status">{hint}</p>}
    </div>
  );
}
const Wrong = ({ id, text }: { id?: string; text: string }) => (
  <p id={id} className="lc-vps-bad" role="alert">
    <I.alert size={14} />
    <span>{text}</span>
  </p>
);

/** Where a provider's page shows the two, as a picture of one. */
function WhereToFind() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="lc-vps-how l-focus" aria-expanded={open} onClick={() => setOpen(!open)}>
        <I.help size={14} />
        Where do I find them?
      </button>
      {open && (
        <div className="lc-vps-pic" role="img" aria-label="A provider's page with the public IP address and the username marked">
          <span className="lc-vps-pic-h">
            Your server <i>Running</i>
          </span>
          <span className="lc-vps-pic-r" data-hit="">
            <small>Public IP or IPv4</small>
            <b>203.0.113.25</b>
            <em>Address</em>
          </span>
          <span className="lc-vps-pic-r">
            <small>Private IP</small>
            <b>10.0.0.4</b>
          </span>
          <span className="lc-vps-pic-r" data-hit="">
            <small>User or login</small>
            <b>ubuntu</b>
            <em>Username</em>
          </span>
        </div>
      )}
    </>
  );
}

/** The line that lets this Mac's key in, asked for as it is shown: the key is made by then. */
function KeyLine() {
  const [line, setLine] = useState<string | null>(null);
  const [wrong, setWrong] = useState("");
  useEffect(() => {
    let on = true;
    void rpcMac("vps.line", {}).then((r) => on && setLine(r.line), (e) => on && setWrong(said(e)));
    return () => void (on = false);
  }, []);
  return wrong ? <Wrong text={wrong} /> : line ? <CommandBox text={line} said="Line copied" /> : <span className="lc-env-cmd lc-vps-cmd-wait" aria-busy="true" />;
}

const Notice = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) => (
  <div className="lc-vps-notice">
    <span className="lc-vps-ic" aria-hidden>
      {icon}
    </span>
    <b>{title}</b>
    <p>{children}</p>
  </div>
);

/** The six steps as they go, or where they stopped, with what the person can do about it. */
function Going({ screen, run, way, user, address, busy, onAgain }: { screen: Frame; run: VpsRun | null; way: VpsWay; user: string; address: string; busy: boolean; onAgain: () => void }) {
  const steps = vpsSteps(run, way, user, address, os.here);
  const stop = run?.problem && stopWords(run.problem);
  return (
    <Screen
      {...screen}
      title="Setting up your VPS"
      foot={
        <>
          <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" onClick={screen.onClose}>
            Cancel
          </button>
          <span className="lc-grow" />
          {stop ? (
            <button type="button" className="lc-btn" data-kind="ink" data-size="lg" disabled={busy} onClick={onAgain}>
              Try again
            </button>
          ) : (
            <span className="lc-env-going" role="status">
              {leftLine(steps)}
            </span>
          )}
        </>
      }
    >
      <RunSteps label="Setting up your VPS" steps={steps} />
      {stop && (
        <div className="lc-env-panel lc-vps-stop" role="alert">
          <b>{stop.title}</b>
          <p>{stop.line}</p>
          {stop.how && <p>{stop.how}</p>}
          {run?.problem?.command && <CommandBox text={run.problem.command} />}
        </div>
      )}
    </Screen>
  );
}

/** Whose model it is, by its id with the tool before it or by its own alone. */
const makerIn = (model: string) => ((kind) => (kind === "other" ? markOf(`@opencode:${model}`) : kind))(markOf(model));

/** It is ready: what a model said from there, what the server is, whether bots go to live on it, and Make it safer. */
function Ready({ screen, run, bringing, onSafer, onDone }: { screen: Frame; run: VpsRun; bringing?: boolean; onSafer: () => void; onDone: (bots: boolean) => void }) {
  const r = run.ready!;
  const withBots = useEngine((s) => liveBots(s.bots).length > 0);
  // Said only to someone with bots, while none is their home yet; they go on the press on Done, never by the server being there.
  const says = useEngine((s) => saysGo(s.alwaysOn, liveBots(s.bots).length)) && !bringing;
  const customers = useEngine((s) => s.bots.some((b) => !b.retired && !b.lives && Boolean(b.telegram)));
  const [go, setGo] = useState(true);
  const once = atOnce(r, withBots);
  const safer = r.safer && saferWords(r.safer, os.here, run.way);
  return (
    <Screen
      {...screen}
      title="Your VPS is ready"
      foot={
        <>
          <span className="lc-grow" />
          <button type="button" className="lc-btn" data-kind="ink" data-size="lg" onClick={() => onDone(says && go)}>
            Done
          </button>
        </>
      }
    >
      {"none" in r.hello ? (
        <p>{noHello(r.hello)}</p>
      ) : (
        <div className="lc-vps-ans">
          <p className="lc-vps-bub">{r.hello.text}</p>
          <small>
            <ColourMark kind={makerIn(r.hello.model)} size={14} />
            {r.hello.label} answered from there
          </small>
        </div>
      )}
      <dl className="lc-vps-facts">
        <div>
          <dt>Server</dt>
          <dd>{serverLine(r)}</dd>
        </div>
        {once && (
          <div>
            <dt>At work at once</dt>
            <dd>{once}</dd>
          </div>
        )}
      </dl>
      {says && <Checkbox className="lc-gothere lc-vps-go" checked={go} onCheckedChange={setGo} label="My bots go to live there" description={botsGo(customers)} />}
      {safer && (
        <div className="lc-vps-safer">
          <span className="lc-vps-ic" aria-hidden>
            <I.shield size={20} />
          </span>
          <span className="lc-vps-tx" role={safer.bad ? "alert" : "status"}>
            <b>{safer.title}</b>
            <small>{safer.line}</small>
            {safer.more && <small>{safer.more}</small>}
          </span>
          {safer.button ? (
            <button type="button" className="lc-btn" data-kind="plain" data-size="lg" onClick={onSafer}>
              {safer.button}
            </button>
          ) : (
            <StepMark state={safer.good ? "done" : "working"} size={16} live={!safer.good} tone={safer.good ? "ok" : undefined} />
          )}
          {r.safer?.problem?.command && <CommandBox text={r.safer.problem.command} />}
        </div>
      )}
    </Screen>
  );
}
