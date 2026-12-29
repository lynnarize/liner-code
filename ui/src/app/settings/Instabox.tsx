/*
  Instabox in Settings › Computers and devices (contracts/src/instabox.ts): the pop-up that connects an account, adds a computer the person has there
  already or makes one, and shows it being set up until its tools can be signed in to; the account's own menu; and the parts of a computer's page that only one made there
  has (Computers.tsx MachinePage draws them among the parts every computer has).

  The engine does the work and keeps the run, so the pop-up can be closed while a computer is made and opened again on it. Making one costs
  the person money at Instabox: only their press on Make it does it, once for each. Words and rules: instabox-words.ts.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { BotServer, Computer, InstaboxAccount, InstaboxBox, InstaboxOther, InstaboxRpc, InstaboxRun, InstaboxSize } from "@contracts";
import { INSTABOX_HOME, INSTABOX_KEY, INSTABOX_KEYS, INSTABOX_SIZES, INSTABOX_STEPS } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { ServerTools, useServerSaid } from "../bots/ServerTools";
import { useWhoIsThere } from "../bots/Backups";
import { ForgetServer } from "../bots/ForgetServer";
import { saysGo } from "../bots/always-words";
import { GoThere } from "../bots/GoThere";
import { liveBots } from "../bots/words";
import { askMove, type MoveAsk } from "../bots/MoveBot";
import { BotFace } from "../bots/Face";
import { useSheetGrow } from "../bots/leaving";
import { bridge } from "../bridge";
import { confirmPress } from "../confirm";
import { InstaboxMark } from "../colour-logos";
import { getState, readInstabox, rpcMac, takeInstabox, useEngine } from "../engine";
import { I, StepMark } from "../icons";
import { tr } from "../lang.ts";
import { clockAt } from "../mirror";
import * as os from "../os";
import { Dialog, type Done } from "../system";
import { ConfirmRow, Pop, Row as MenuRow, Sep, StillRow, useConfirm } from "../ui";
import { apartWords, boxLine, boxName, boxState, canSize, deleteLine, elsewhere, ELSEWHERE_FORGET, endsLine, firstForm, fixFor, forgetKeys, freshName, fullLine, halfWay, idleHint, idleLine, isSetUp, keysGiven, lateLine, makeWords, money, otherLine, priceLine, rests, runMode, SHARED_OPEN, sizeWords, sleeps, specWords, TIERS, withStays, yoursLine } from "./instabox-words.ts";
import { CommandBox } from "./AddEnvironment";
import { mayUseNames } from "./environments.ts";
import { BotsFree, useWarnBots } from "./InstaboxParts";
import { ActionRow, ChoiceRow, FactRow, Row, Section, SmallButton } from "./parts";
import { fail } from "./shared";
import "./instabox.css";

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const openHome = () => bridge.openExternal(INSTABOX_HOME);

/* ---------- The pop-up ---------- */

type Mode = "connect" | "yours" | "new" | "making" | "stopped" | "ready";
/** What it opens on: the run under way (or one that ended and wasn't put away), else the computers the account has that can be added, else the form, else connecting. */
function opensOn(): Mode {
  const s = getState().instabox;
  const run = runMode(s?.run);
  return run !== "none" ? run : !s?.account ? "connect" : s.others.length ? "yours" : "new";
}

/** `onOwn` opens Add over SSH in its place; `onOpenBox` the page of a computer, by its id here. */
export function InstaboxDialog({ onClose, onOwn, onOpenBox, stays }: { onClose: () => void; onOwn: () => void; onOpenBox: (id: string) => void; /** It was asked for as a computer that never sleeps, for bots: a new one starts so where the plan has it, with what that costs in the foot. */ stays?: boolean }) {
  const [mode, setMode] = useState<Mode>(opensOn);
  const at = useRef(mode);
  at.current = mode;
  const state = useEngine((s) => s.instabox);
  const starts = (a: Pick<InstaboxAccount, "sizes" | "staysOn"> = { sizes: [], staysOn: false }) => (stays ? withStays(firstForm(a), true, a) : firstForm(a));
  const [form, setForm] = useState({ name: "", ...starts(state?.account) });
  // The run as its call answered, until the engine's own word on it comes.
  const [begun, setBegun] = useState<InstaboxRun>();
  const run = state?.run && (!begun || state.run.id === begun.id) ? state.run : begun;
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string>();
  // The dialog's own way out, with its fade, which anything in here closes it by.
  const out = useRef<Done>(undefined);
  const inside = useRef<HTMLDivElement>(null);
  const account = state?.account;
  // That bots go to live there by themselves (bots/GoThere.tsx): said before the press that makes or adds one, and sent only as it was said.
  const [told, setTold] = useState(true);
  const says = useEngine((s) => saysGo(s.alwaysOn, liveBots(s.bots).length));
  const yes = says && told ? { told: true as const } : {};
  const problem = mode === "making" ? run?.problem : undefined;
  useSheetGrow(inside, `${mode} ${Boolean(problem)}`);
  const over = mode === "making" && Boolean(run?.done);
  useEffect(() => {
    if (over) setMode("ready");
  }, [over]);
  // The account came (its own sign-in page answered) or went (disconnected in another window).
  const known = Boolean(account);
  useEffect(() => {
    if (known && mode === "connect") connected();
    if (!known && (mode === "new" || mode === "yours")) setMode("connect");
  }, [known]);
  // Back from Instabox's page, where a card was added or a plan changed: it is asked again.
  useEffect(() => {
    const look = () => getState().instabox?.account && readInstabox(true);
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, []);
  // The step before took the control with the keyboard on it along: it goes to this one's.
  useEffect(() => {
    const d = inside.current?.closest("dialog");
    const has = document.activeElement;
    if (d && (!has || has === document.body || has === d)) (d.querySelector<HTMLElement>("[data-autofocus]") ?? d.querySelector<HTMLElement>(".lc-dlg-foot .lc-st-btn:not(:disabled)"))?.focus({ preventScroll: true });
  }, [mode, Boolean(problem)]);
  // The plan changed while the form is open: what it hasn't got any more is no pick.
  useEffect(() => {
    if (account && (!canSize(account, form.size) || (form.staysOn && !account.staysOn))) setForm((f) => ({ ...f, ...starts(account) }));
  }, [account?.sizes.join(), account?.staysOn]);
  const taken = () => [...(getState().instabox?.boxes ?? []), ...(getState().instabox?.others ?? []), ...getState().computers, ...getState().servers].map((x) => x.name);
  useEffect(() => {
    if (mode === "new" && !form.name) setForm((f) => ({ ...f, name: freshName(taken()) }));
  }, [mode]);
  const toForm = () => {
    const a = getState().instabox?.account;
    setForm({ name: freshName(taken()), ...starts(a) });
    setWrong(undefined);
    setBegun(undefined);
    setMode("new");
  };
  // The computers there are come first: a person who has one means that one, and a full plan makes no other.
  const toStart = () => (getState().instabox?.others.length ? (setWrong(undefined), setBegun(undefined), setMode("yours")) : toForm());
  // The last of them went while they are shown (deleted there, or added in another window): there is one to make.
  const others = state?.others ?? [];
  const none = mode === "yours" && known && !others.length && !busy;
  useEffect(() => {
    if (!none) return;
    // Why the last press on it came to nothing stays to be read.
    const why = wrong;
    toForm();
    setWrong(why);
  }, [none]);
  const leave = (then?: () => void) => out.current?.(then);
  // Ready was read, so the run has nothing more to say. One still going, or stopped by a problem, is found here again.
  const closed = () => {
    if (mode === "ready") void rpcMac("instabox.putAway", {}).catch(() => {});
    onClose();
  };
  // One call at a time, held by a ref: a second press comes before the first has drawn anything, and each one made costs money.
  const calling = useRef(false);
  // One gone on with from elsewhere never showed the sentence: then nothing is said for the person.
  const saidFor = useRef(false);
  if (mode === "yours" || mode === "new") saidFor.current = true;
  const start = (call: () => Promise<InstaboxRun>) => {
    if (calling.current) return;
    calling.current = true;
    setBusy(true);
    setWrong(undefined);
    void call().then((r) => (setBegun(r), setMode(r.done ? "ready" : "making")), (e: unknown) => setWrong(said(e))).finally(() => ((calling.current = false), setBusy(false)));
  };
  const full = account && fullLine(account);
  // Enter in the name asks for it too, so what takes Make it away holds here as well.
  const make = () => form.name && !full && !account?.needsCard && start(() => rpcMac("instabox.make", { name: form.name, size: form.size, staysOn: form.staysOn, ...yes }));
  // Stopped while the computer was still being asked for, it may be made all the same: that is said here before the pop-up goes, since it can cost money.
  const [left, setLeft] = useState("");
  const stop = () => {
    const name = run?.name ?? form.name;
    void (async () => {
      await rpcMac("instabox.stop", {});
      // What it came to is asked for: it may have been made, or first been asked for, while the press was on its way.
      const { run: ended } = await rpcMac("instabox.state", {});
      const put = rpcMac("instabox.putAway", {}).catch(() => {});
      if (ended?.problem?.maybe) return (setLeft(name), setBegun(undefined), setMode("stopped"));
      if (ended?.problem?.boxId) toast(ended.there ? `${name} is in your list` : `${name} was made, and is in your list`, { description: ended.there ? "Finish setting it up there, or forget it." : "Finish setting it up there, or delete it." });
      // Done just before the press: it is ready, and says so.
      else if (ended?.done) return (setBegun(ended), setMode("ready"));
      await put;
      leave();
    })().catch(fail);
  };
  // Back to the form as it was filled in (another name for one that is taken); opened anew since, or with one made, to a new one; and from one that was there already to where it was picked.
  const back = () => {
    const kept = begun && !problem?.boxId;
    void rpcMac("instabox.putAway", {}).then(() => (run?.there ? toStart() : kept ? (setWrong(undefined), setBegun(undefined), setMode("new")) : toForm()), fail);
  };
  const finish = (id: string, take = false) => start(() => rpcMac("instabox.finish", { id, ...(take ? { take: true as const } : {}), ...(saidFor.current ? yes : {}) }));
  const [using, setUsing] = useState<string>();
  const use = (id: string) => (setUsing(id), start(() => rpcMac("instabox.use", { id, ...yes })));
  // Connected (again): one that waits for the rest of its set-up goes on with it, else the account's own are shown, or there is one to make. Heard twice, from the call and
  // from the engine's event, and done once: the second would empty a form already being filled in.
  const onward = useRef(false);
  if (mode !== "connect") onward.current = false;
  const connected = () => {
    if (onward.current || at.current !== "connect") return;
    onward.current = true;
    const box = getState().instabox?.run?.problem?.boxId;
    if (box) finish(box);
    else toStart();
  };

  const fix = problem && fixFor(problem, run!.name, run!.there);
  const act = () => {
    if (!fix || !problem) return;
    if (fix.do === "card" || fix.do === "open") openHome();
    else if (fix.do === "key") setMode("connect");
    else if (fix.do === "finish" || fix.do === "take") finish(problem.boxId!, fix.do === "take");
    else if (fix.do === "none") leave();
    // Nothing was made: the same form again, or, opened anew since, the form to fill in.
    else if (begun && !begun.there) make();
    else back();
  };
  // A plan that is full is no dead end while there is a computer to use: one that can be added, or one whose set-up stopped.
  const half = full ? halfWay(state?.boxes ?? []) : undefined;
  const box = state?.boxes.find((b) => b.id === run?.boxId);

  const titles: Record<Mode, string> = { connect: "Connect Instabox", yours: "Your computers", new: "New computer", making: !run ? "New computer" : problem ? `${run.name} isn’t ready` : run.there ? `Adding ${run.name}` : `Making ${run.name}`, stopped: "Stopped", ready: run ? `${run.name} is ready` : "Ready" };
  const foot: Record<Mode, { summary?: ReactNode; aside?: ReactNode; actions: ReactNode }> = {
    connect: { actions: null },
    yours: { actions: full ? null : <SmallButton onClick={toForm}>Make a new one</SmallButton> },
    new: {
      summary: account && !full && !account.needsCard ? priceLine(account.tier, form.size, form.staysOn) : undefined,
      aside: full ? <span className="lc-ibx-say">{full}</span> : account?.needsCard ? <span className="lc-ibx-say">Instabox asks for a card first. That costs nothing.</span> : undefined,
      actions: full && others.length ? (
        <SmallButton main onClick={toStart}>
          Use yours
        </SmallButton>
      ) : full && half ? (
        <SmallButton main busy={busy} disabled={busy} onClick={() => finish(half.id)}>
          Finish setting up
        </SmallButton>
      ) : full ? (
        <SmallButton onClick={openHome}>Open Instabox</SmallButton>
      ) : account?.needsCard ? (
        <SmallButton main onClick={openHome}>
          Add a card
        </SmallButton>
      ) : (
        <SmallButton main disabled={!form.name || busy} busy={busy} onClick={make}>
          Make it
        </SmallButton>
      ),
    },
    making: problem
      ? {
          aside: (
            <button type="button" className="lc-btn" data-kind="ghost" onClick={back}>
              Back
            </button>
          ),
          actions: (
            <SmallButton main busy={busy} disabled={busy} onClick={act}>
              {fix!.label}
            </SmallButton>
          ),
        }
      : { summary: "You can close this. It goes on.", actions: <SmallButton onClick={stop}>Stop</SmallButton> },
    stopped: { actions: <SmallButton onClick={() => leave()}>Close</SmallButton> },
    ready: {
      actions: (
        <SmallButton main onClick={() => leave()}>
          Done
        </SmallButton>
      ),
    },
  };
  return (
    <Dialog
      onClose={closed}
      width={mode === "new" ? 500 : mode === "ready" ? 480 : 420}
      className={`lc-ibx-dlg lc-ibx-${mode}${foot[mode].actions ? "" : " lc-ibx-footless"}`}
      title={
        <span className="lc-ibx-t">
          <InstaboxMark size={26} />
          {titles[mode]}
        </span>
      }
      {...foot[mode]}
    >
      {(done) => {
        out.current = done;
        return (
          <div ref={inside} className="lc-ibx-in">
            {mode === "connect" ? (
              <Connect signIn={state?.signIn === true} again={account !== undefined} onIn={connected} />
            ) : mode === "yours" && account ? (
              <Yours account={account} others={others} busy={busy ? using : undefined} onUse={use} onOwn={() => leave(onOwn)} go={says && <GoThere on={told} onChange={setTold} there={account.tier === "free" ? "free" : others.every((o) => o.staysOn) ? "always" : "sleeps"} />} />
            ) : mode === "new" && account ? (
              <NewComputer account={account} form={form} setForm={setForm} onMake={make} onOwn={() => leave(onOwn)} go={says && <GoThere on={told} onChange={setTold} there={account.tier === "free" ? "free" : form.staysOn ? "always" : "sleeps"} />} />
            ) : mode === "making" ? (
              <Steps run={run} />
            ) : mode === "stopped" ? (
              <p className="lc-ibx-p" role="status">
                Instabox was already asked for {left}, so it may still be made. If it is, it shows in your list, where you can finish it or delete it.
              </p>
            ) : (
              mode === "ready" && <Ready box={box} onKeys={box?.computerId ? () => leave(() => onOpenBox(box.computerId!)) : undefined} />
            )}
            {wrong && (
              <p className="lc-ibx-wrong" role="alert">
                {wrong}
              </p>
            )}
            {fix && (
              <p className="lc-ibx-wrong" role="alert">
                {fix.line}
                {fix.made && <small>{fix.made}</small>}
              </p>
            )}
            {problem?.command && <CommandBox text={problem.command} />}
          </div>
        );
      }}
    </Dialog>
  );
}

/** Its own sign-in page where this build has one, or a key: the way there is when it hasn't. */
function Connect({ signIn, again, onIn }: { signIn: boolean; again: boolean; onIn: () => void }) {
  const [keyed, setKeyed] = useState(!signIn);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<"key" | "page">();
  const [wrong, setWrong] = useState<string>();
  const waits = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (keyed) field.current?.focus({ preventScroll: true });
  }, [keyed]);
  // A sign-in still waited for ends with the pop-up: its answer would come to nobody.
  useEffect(() => () => void (waits.current && rpcMac("instabox.signInCancel", {}).catch(() => {})), []);
  // The account came: the pop-up is on its way to the form, and there is nothing to cancel.
  const came = useEngine((s) => s.instabox?.account?.by === "signin" && !s.instabox.account.error);
  const error = useEngine((s) => s.instabox?.account?.error);
  // Its page answered no, or took too long: said here, with the button back.
  const refused = tr(useEngine((s) => s.instabox?.signInError));
  useEffect(() => {
    if (refused && waits.current) ((waits.current = false), setBusy(undefined), setWrong(refused));
  }, [refused]);
  useEffect(() => {
    if (came && waits.current) ((waits.current = false), onIn());
  }, [came]);
  const save = async () => {
    const k = key.trim();
    if (!k || busy) return;
    setBusy("key");
    setWrong(undefined);
    try {
      // Tried by the engine first, and kept only when it is good.
      const s = await rpcMac("instabox.key", { key: k });
      // It works now all the same where it couldn't be kept: that is said by itself, over the form that follows.
      await bridge.keychainSet(`key:${INSTABOX_KEY}`, k).catch(fail);
      takeInstabox(s);
      setKey("");
      onIn();
    } catch (e) {
      setWrong(said(e));
      field.current?.focus();
    } finally {
      setBusy(undefined);
    }
  };
  const page = () => {
    setBusy("page");
    setWrong(undefined);
    void rpcMac("instabox.signIn", {}).then(({ url }) => ((waits.current = true), bridge.openExternal(url)), (e: unknown) => (setBusy(undefined), setWrong(said(e))));
  };
  const cancel = () => {
    waits.current = false;
    setBusy(undefined);
    void rpcMac("instabox.signInCancel", {}).catch(() => {});
  };
  return (
    <>
      <p className="lc-ibx-p">A Linux computer in the cloud, on your own Instabox account. Agents and bots go on there while {os.here} sleeps.</p>
      {again && error && <p className="lc-ibx-wrong">{error}</p>}
      <div className="lc-ibx-ways">
        {signIn &&
          (busy === "page" ? (
            <span className="lc-ibx-waits" role="status">
              <StepMark state="working" size={14} live />
              Waiting for you in the browser
              <button type="button" className="lc-ibx-link l-focus" onClick={cancel}>
                Cancel
              </button>
            </span>
          ) : (
            <button type="button" className="lc-btn l-focus" data-kind="accent" data-size="lg" data-autofocus onClick={page}>
              Sign in with Instabox
              <I.external size={14} />
            </button>
          ))}
        {signIn && !keyed && busy !== "page" && (
          <button type="button" className="lc-ibx-quiet l-focus" onClick={() => setKeyed(true)}>
            Use an API key instead
          </button>
        )}
        {keyed && (
          <form className="lc-ibx-key" onSubmit={(e) => (e.preventDefault(), void save())}>
            <span className="lc-st-input">
              <I.key size={15} />
              <input ref={field} type="password" value={key} placeholder="ibk_…" aria-label="Instabox API key" aria-invalid={wrong ? true : undefined} spellCheck={false} autoComplete="off" onChange={(e) => setKey(e.target.value)} />
            </span>
            <button type="submit" className="lc-btn l-focus" data-kind={signIn ? "box" : "accent"} disabled={!key.trim() || busy !== undefined} aria-busy={busy === "key" || undefined}>
              {busy === "key" ? "Trying it" : "Save"}
            </button>
          </form>
        )}
        {keyed && (
          <p className="lc-ibx-n">
            Kept in {os.keyStore("your keychain")}.{" "}
            <button type="button" className="lc-ibx-link l-focus" onClick={() => bridge.openExternal(INSTABOX_KEYS)}>
              Get a key
            </button>
          </p>
        )}
      </div>
      {wrong && (
        <p className="lc-ibx-wrong" role="alert">
          {wrong}
        </p>
      )}
    </>
  );
}

/** The account's computers that aren't in the list here: each what it has and how it stands, and one press that wakes it and sets it up. */
function Yours({ account: a, others, busy, onUse, onOwn, go }: { /** That bots go to live there, with its tick. */ go: ReactNode; account: InstaboxAccount; others: InstaboxOther[]; /** The one that was just pressed. */ busy?: string; onUse: (id: string) => void; onOwn: () => void }) {
  return (
    <>
      <p className="lc-ibx-p">{yoursLine(others.length, a.shared)}</p>
      <ul className="lc-ibx-have">
        {others.map((o) => (
          <li key={o.id}>
            <span>
              <b title={o.name}>{o.name}</b>
              <small>{otherLine(o, a.shared)}</small>
              {a.tier !== "free" && <small>{priceLine(a.tier, o.spec, o.staysOn)}</small>}
              {o.endsAt !== undefined && <small data-tone="warn">{endsLine(o.endsAt)}</small>}
              {o.keys && <small data-tone="warn">Your keys are still on it: {o.keys.join(", ")}</small>}
              {o.why && <small data-tone="warn">{o.until ? `${o.why} It can wake at ${clockAt(o.until)}.` : o.why}</small>}
            </span>
            <SmallButton label={`Use it: ${o.name}`} main={others.length === 1 && !o.why} busy={busy === o.id} disabled={Boolean(busy) || Boolean(o.why)} onClick={() => onUse(o.id)}>
              Use it
            </SmallButton>
          </li>
        ))}
      </ul>
      {a.shared && others.some((o) => !o.private) && <p className="lc-ibx-p">{SHARED_OPEN}</p>}
      {go}
      {a.tier === "free" && <BotsFree onOwn={onOwn} />}
    </>
  );
}

type NewForm = { name: string } & ReturnType<typeof firstForm>;
/** Its name, its size and what it does when nothing runs. What the plan hasn't got says Pro and can't be picked. */
function NewComputer({ account: a, form, setForm, onMake, onOwn, go }: { /** That bots go to live there, with its tick. */ go: ReactNode; account: InstaboxAccount; form: NewForm; setForm: (f: NewForm) => void; onMake: () => void; onOwn: () => void }) {
  return (
    <form className="lc-ibx-form" onSubmit={(e) => (e.preventDefault(), onMake())}>
      <label className="lc-ibx-l" htmlFor="lc-ibx-name">
        Name
      </label>
      <span className="lc-st-input">
        <input id="lc-ibx-name" data-autofocus value={form.name} spellCheck={false} autoComplete="off" onChange={(e) => setForm({ ...form, name: boxName(e.target.value) })} />
      </span>
      <span className="lc-ibx-l" id="lc-ibx-size">
        Size
      </span>
      <Tiles by="lc-ibx-size" n={3}>
        {INSTABOX_SIZES.map(({ id }) => {
          const w = sizeWords(id);
          return <Tile key={id} name="lc-ibx-size" title={w.cores} note={w.memory} on={form.size === id} off={!canSize(a, id)} onPick={() => setForm({ ...form, size: id, sized: true })} />;
        })}
      </Tiles>
      <span className="lc-ibx-l" id="lc-ibx-idle">
        When nothing runs
      </span>
      <Tiles by="lc-ibx-idle" n={2}>
        <Tile name="lc-ibx-idle" title="It sleeps" note={`After 30 minutes. Bots’ routines need ${os.here} awake to wake it.`} on={!form.staysOn} onPick={() => setForm({ ...form, ...withStays(form, false, a) })} />
        <Tile name="lc-ibx-idle" title="It stays on" note="Bots’ routines run day and night." on={form.staysOn} off={!a.staysOn} onPick={() => setForm({ ...form, ...withStays(form, true, a) })} />
      </Tiles>
      {a.shared && <p className="lc-ibx-p">{SHARED_OPEN}</p>}
      {go}
      {a.tier === "free" && <BotsFree onOwn={onOwn} />}
      {/* Enter in the name makes it, as the button does. */}
      <button type="submit" hidden />
    </form>
  );
}
const Tiles = ({ by, n, children }: { by: string; n: number; children: ReactNode }) => (
  <div className="lc-ibx-tiles" role="radiogroup" aria-labelledby={by} style={{ "--n": n } as React.CSSProperties}>
    {children}
  </div>
);
/** One to pick, ringed when it is the pick: a radio, so the arrows walk them. `off`: the plan hasn't got it. */
const Tile = ({ name, title, note, on, off, onPick }: { name: string; title: string; note: string; on: boolean; off?: boolean; onPick: () => void }) => (
  <label className="lc-ibx-tile" data-on={on || undefined} data-off={off || undefined}>
    <input type="radio" name={name} checked={on} disabled={off} onChange={onPick} />
    <b>{title}</b>
    <small>{note}</small>
    {off && <span className="lc-ibx-pro">Pro</span>}
  </label>
);

/** The four steps, each as it stands. */
function Steps({ run }: { run?: InstaboxRun }) {
  return (
    <ul className="lc-ibx-steps">
      {INSTABOX_STEPS.map((key, i) => {
        const s = run?.steps.find((x) => x.key === key) ?? { key, state: !run && i === 0 ? ("working" as const) : ("waiting" as const) };
        return (
          <li key={key} data-state={s.state} aria-current={s.state === "working" ? "step" : undefined}>
            <span className="lc-ibx-sm">{s.state === "waiting" ? <i role="img" aria-label="Not started" /> : <StepMark state={s.state} size={16} live={s.state === "working"} tone={s.state === "done" ? "ok" : undefined} />}</span>
            {makeWords(key, os.here, run?.there)}
            {/* Its size was just picked, or read in the list: that fact would only say it back. */}
            {s.fact && key !== "make" && <small>{s.fact}</small>}
          </li>
        );
      })}
    </ul>
  );
}

/** Ready: the keys of yours it may use, and Claude Code and Codex there, signed in to as any server's are. Its sessions and its bots both go by either. */
function Ready({ box, onKeys }: { box?: InstaboxBox; onKeys?: () => void }) {
  const server = useEngine((s) => s.servers.find((x) => x.id === box?.serverId));
  // One made here starts with them. One of the person's own has what they put on it.
  const bare = box?.yours && server?.facts && !server.facts.tools.some((t) => t.installed);
  return (
    <>
      <p className="lc-ibx-p">{bare ? "It has no agent tools yet. Install one below." : "Its agent tools are there already."}</p>
      {box?.computerId && (
        <div className="lc-ibx-part">
          <h3>Keys it may use</h3>
          <KeysRow id={box.computerId} onKeys={onKeys} />
        </div>
      )}
      {server && (
        <div className="lc-ibx-part">
          <h3>Signed in there</h3>
          <SignedIn server={server} />
        </div>
      )}
    </>
  );
}
const SignedIn = ({ server }: { server: BotServer }) => <ServerTools server={server} {...useServerSaid(server.id)} />;
/** Which of your keys its sessions and bots may use, in one row; they are picked on the computer's page. */
function KeysRow({ id, onKeys }: { id: string; onKeys?: () => void }) {
  const c = useEngine((s) => s.computers.find((x) => x.id === id));
  const endpoints = useEngine((s) => s.settings.endpoints) ?? [];
  if (!c) return null;
  return (
    <div className="lc-ibx-keys">
      <I.key size={16} />
      <b>Your API keys</b>
      <span>{mayUseNames(c, endpoints)}</span>
      {onKeys && (
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={onKeys}>
          Pick keys
        </button>
      )}
    </div>
  );
}

/* ---------- The account ---------- */

/** Your account, from Instabox's card: its plan, what this month cost, its own page, and Disconnect. */
export function AccountMenu({ account: a }: { account: InstaboxAccount }) {
  const off = () =>
    void rpcMac("instabox.key", { key: null }).then(
      (s) => (takeInstabox(s), void bridge.keychainSet(`key:${INSTABOX_KEY}`, null).catch(fail), toast("Instabox is disconnected", { description: "Its computers stay in your account there, and are still billed." })),
      fail,
    );
  return (
    <Pop label="Your Instabox account" menu align="center" triggerClass="lc-ways-l" trigger="Your account">
      {(close) => (
        <>
          <StillRow title={TIERS[a.tier]} icon={<InstaboxMark size={16} />} end={a.name} />
          {a.month !== undefined && <StillRow title="This month" icon={<I.usage size={16} />} end={money(a.month)} />}
          <MenuRow title="Open Instabox" icon={<I.external size={16} />} onPick={() => (close(), openHome())} />
          <Sep />
          <ConfirmRow title="Disconnect" sure="Disconnect it?" sureNote="Its computers stay there" icon={<I.close size={16} />} onConfirm={() => (close(), off())} />
        </>
      )}
    </Pop>
  );
}

/* ---------- A computer's page ---------- */

type BoxCall = { [M in keyof InstaboxRpc]: InstaboxRpc[M] extends [infer P, InstaboxBox] ? (P extends { id: string } ? M : never) : never }[keyof InstaboxRpc];
/** A press on its page that takes a while: which one is under way, and one at a time. */
function useDoing(b: InstaboxBox) {
  const [doing, setDoing] = useState<string>();
  const run = (what: string, call: () => Promise<unknown>) => {
    if (doing) return;
    setDoing(what);
    void call().catch(fail).finally(() => setDoing(undefined));
  };
  const box = <M extends BoxCall>(method: M, more: Omit<InstaboxRpc[M][0], "id">) => run(method, () => rpcMac(method, { id: b.id, ...more } as never));
  return { doing, run, box };
}

/** Now: whether it is awake, its screen, and what the account cost this month. One left half way says so, with the way to go on. */
export function BoxNow({ box: b, working, onFinish }: { box: InstaboxBox; working: number; onFinish: () => void }) {
  const account = useEngine((s) => s.instabox?.account);
  const month = account?.month;
  // Said for as long as this page is open: opening it is what tells the engine that the person knows of it.
  const [late] = useState(b.late === true);
  useEffect(() => {
    if (late) void rpcMac("instabox.seen", { id: b.id }).catch(() => {});
  }, []);
  const { doing, run, box } = useDoing(b);
  const asleep = sleeps(b);
  const held = rests(b);
  const still = b.stands === "making" || b.stands === "gone" || elsewhere(b);
  return (
    <Section title="Now">
      {late && <FactRow title="Made after you stopped" note={<span className="lc-st-whole" data-tone="warn">{lateLine(b, account)}</span>} />}
      <Row title={boxState(b).word} note={<span className="lc-st-whole">{held ? `${boxLine(b, working)} It can wake at ${clockAt(b.until!)}.` : boxLine(b, working)}</span>} words="instabox sleep wake asleep awake">
        {!still && (asleep || b.stands === "waking" ? (
          <SmallButton disabled={held || Boolean(doing) || b.stands === "waking"} busy={doing === "instabox.wake" || b.stands === "waking"} onClick={() => box("instabox.wake", {})}>
            Wake it
          </SmallButton>
        ) : (
          <SmallButton disabled={Boolean(doing)} busy={doing === "instabox.sleep"} onClick={() => box("instabox.sleep", {})}>
            Let it sleep
          </SmallButton>
        ))}
      </Row>
      {b.apart && !still && <ActionRow title={apartWords(b.apart, os.here).line} note={apartWords(b.apart, os.here).note} action={apartWords(b.apart, os.here).action} disabled={held || Boolean(doing)} onAct={onFinish} />}
      {b.endsAt !== undefined && !still && <FactRow title={endsLine(b.endsAt)} note="It was set so when it was made." />}
      {!isSetUp(b) && !still && <ActionRow title="Not set up yet" note="Its set-up stopped before the end." action="Finish setting up" onAct={onFinish} />}
      {!still && <ActionRow title="See its screen" note={asleep ? "Opening it wakes it." : "Watch the agent’s browser, or take over."} words="instabox screen browser watch" action="Open" busy={doing === "instabox.screen"} disabled={held || Boolean(doing)} onAct={() => run("instabox.screen", () => rpcMac("instabox.screen", { id: b.id }).then(({ url }) => bridge.openExternal(url)))} />}
      {/* The cost is the connected account's, which isn't the one that pays for this computer when it stands elsewhere. */}
      {month !== undefined && !elsewhere(b) && <FactRow title="Used this month" note="Your whole account, billed by Instabox." fact={money(month)} />}
    </Section>
  );
}

/** Its size and what it does when nothing runs, inside The computer (Computers.tsx). What the plan hasn't got says Pro. */
export function BoxRows({ box: b }: { box: InstaboxBox }) {
  const a = useEngine((s) => s.instabox?.account);
  const { doing, box } = useDoing(b);
  const can = Boolean(a) && b.stands !== "gone" && b.stands !== "making" && !elsewhere(b) && !doing;
  return (
    <>
      {/* A size of the person's own, made at Instabox's page, is said as it is, over those there are here. */}
      <ChoiceRow<InstaboxSize | "own"> title="Size" note={doing === "instabox.size" ? "Restarting it." : b.spec.gpus ? "It goes with its GPU." : "It restarts to change."} words="instabox cores memory" value={b.size ?? "own"} disabled={!can || Boolean(b.spec.gpus)} options={[...(b.size ? [] : [{ value: "own" as const, label: specWords(b.spec).short }]), ...INSTABOX_SIZES.map(({ id }) => ({ value: id, label: sizeWords(id).short, disabled: id !== b.size && !(a && canSize(a, id)), ...(a && !canSize(a, id) ? { end: "Pro" } : {}) }))]} onPick={(size) => size !== "own" && size !== b.size && box("instabox.size", { size })} />
      <ChoiceRow title="When nothing runs" note={idleLine(b.staysOn, os.here)} words="instabox sleep stays on" value={b.staysOn ? "on" : "sleeps"} disabled={!can} options={[{ value: "sleeps", label: "It sleeps", hint: idleHint(b.idle) }, { value: "on", label: "It stays on", disabled: !b.staysOn && !a?.staysOn, ...(a?.staysOn ? {} : { end: "Pro" }) }]} onPick={(v) => (v === "on") !== b.staysOn && box("instabox.staysOn", { on: v === "on" })} />
    </>
  );
}

/** Claude Code and Codex there, for its sessions and its bots, with a word where signing in wakes it. */
export function BoxSigns({ box, server }: { box: InstaboxBox; server: BotServer }) {
  return (
    <div className="lc-ibx-tools">
      {sleeps(box) && <p className="lc-pl-none">{box.name} is asleep. Signing in wakes it.</p>}
      <SignedIn server={server} />
    </div>
  );
}

/** Who lives there, each with the way home. */
export function BoxBots({ box, server, lives, onOwn }: { box: InstaboxBox; server?: BotServer; lives: MoveAsk["bot"][]; onOwn: () => void }) {
  const warn = useWarnBots(server?.id);
  if (!server) return null;
  // Deleted at Instabox: nothing there can be signed in to, or asked to give a bot back. What becomes of the bots is asked by Forget.
  if (box.stands === "gone")
    return lives.length ? (
      <Section title="Lived there">
        {lives.map((bot) => (
          <Row key={bot.id} lead={<BotFace face={bot.face} who={bot.id} state="asleep" size={26} />} title={bot.name} />
        ))}
      </Section>
    ) : null;
  // Another account's: who lives there is still true, and nothing there can be reached.
  if (elsewhere(box))
    return lives.length ? (
      <Section title="Lives there">
        {lives.map((bot) => (
          <Row key={bot.id} lead={<BotFace face={bot.face} who={bot.id} state="asleep" size={26} />} title={bot.name} />
        ))}
      </Section>
    ) : null;
  return (
    <Section title="Lives there">
      {lives.map((bot) => (
        <Row key={bot.id} lead={<BotFace face={bot.face} who={bot.id} size={26} />} title={bot.name}>
          <SmallButton label={`Move home: ${bot.name}`} onClick={() => askMove({ bot, serverId: server.id, dir: "from" })}>
            Move home
          </SmallButton>
        </Row>
      ))}
      {!lives.length && <FactRow title="No bots yet" note="Turn on Always on in a bot’s settings." />}
      {warn && lives.length > 0 && <BotsFree quiet onOwn={onOwn} />}
    </Section>
  );
}

/**
  Forget it here, which leaves it running up a bill, and Delete, which ends it. Each asks before it acts, and neither goes while bots live
  there. One that was deleted at Instabox has only Forget, which asks what becomes here of each bot that lived there, as for any server
  that is gone (ForgetServer.tsx). Forget takes the person's keys off one that is awake. One that sleeps keeps them, so it says which, and offers to wake it for that.
*/
export function BoxLeaving({ box: b, computer, server, lives: listed }: { box: InstaboxBox; computer?: Computer; server?: BotServer; lives: string[] }) {
  const [asking, setAsking] = useState(false);
  // Those it doesn't have any more don't hold it: each is picked for as it is forgotten, as at any other server (ForgetServer.tsx).
  const { live, gone } = useWhoIsThere(server?.id ?? "");
  const lives = gone.length ? live.map((x) => x.name) : listed;
  const forget = useConfirm();
  const [sure, setSure] = useState<number | null>(null);
  const del = useConfirm();
  const { doing, run } = useDoing(b);
  const endpoints = useEngine((s) => s.settings.endpoints) ?? [];
  const keys = computer && b.apart !== "taken" && b.stands !== "gone" ? keysGiven(computer, endpoints) : [];
  // Still on it once it is forgotten here: nothing reaches one that isn't awake, and only a press may wake it.
  const kept = keys.length > 0 && b.stands !== "awake";
  const wakes = kept && sleeps(b) && !rests(b);
  const drop = (wake?: true) =>
    run("instabox.forget", () =>
      rpcMac("instabox.forget", { id: b.id, ...(wake ? { wake } : {}) }).then(() => {
        const where = b.stands === "gone" ? "" : elsewhere(b) ? "It is still in the account it belongs to." : "It is still in your Instabox account.";
        // Nor where it was awake and couldn't be reached: the engine says what is still on it.
        const has = (kept && !wake) || getState().instabox?.others.some((o) => o.id === b.id && o.keys) ? forgetKeys(keys, true, false) : "";
        toast(`${b.name} is forgotten`, where ? { description: [where, has].filter(Boolean).join(" "), ...(has ? { duration: 12_000 } : {}) } : undefined);
      }),
    );
  if (b.stands === "gone" && server)
    return (
      <Section title="Leaving">
        <ActionRow title="Forget it here" note={lives.length ? "You pick what becomes of its bots." : "Nothing is left of it there."} action="Forget…" onAct={() => setAsking(true)} />
        {asking && <ForgetServer server={server} box={b} onClose={() => setAsking(false)} />}
      </Section>
    );
  const stays = elsewhere(b) ? "It stays in that account, and is still billed." : "It stays in your Instabox account, and is still billed.";
  // With keys to say, it waits for as long as they take to read, as the Forget of any other computer does.
  const sured = (act: () => void) => () => confirmPress(sure, performance.now(), undefined, Infinity) === "do" && (setSure(null), act());
  return (
    <Section title="Leaving">
      {sure !== null && keys.length > 0 ? (
        <Row title="Forget it here" note={<span className="lc-st-whole" role="alert">{forgetKeys(keys, kept, wakes)}</span>}>
          {!wakes && <SmallButton onClick={() => setSure(null)}>Keep it</SmallButton>}
          <SmallButton danger={!wakes} disabled={Boolean(doing)} onClick={sured(() => drop())}>
            Forget it
          </SmallButton>
          {wakes && (
            <SmallButton main asked disabled={Boolean(doing)} onClick={sured(() => drop(true))}>
              Wake it and remove them
            </SmallButton>
          )}
        </Row>
      ) : (
        <ActionRow title="Forget it here" note={<span className="lc-st-whole">{b.stands === "gone" ? "Nothing is left of it there." : elsewhere(b) && lives.length ? ELSEWHERE_FORGET : stays}</span>} action={forget.asked ? "Forget it" : "Forget"} danger={forget.asked} disabled={lives.length > 0 || Boolean(doing)} busy={doing === "instabox.forget"} onBlur={forget.reset} onAct={() => (gone.length && !live.length ? setAsking(true) : keys.length ? setSure(performance.now()) : forget.press(() => drop()))} />
      )}
      {asking && server && <ForgetServer server={server} box={b} answers also={[stays, keys.length ? forgetKeys(keys, kept, false) : ""].filter(Boolean).join(" ")} onClose={() => setAsking(false)} />}
      {b.stands !== "gone" && !elsewhere(b) && <ActionRow title="Delete the computer" note={<span className="lc-st-whole">{deleteLine(lives, b.yours)}</span>} words="instabox remove" action={del.asked ? "Delete it for good" : "Delete"} danger disabled={lives.length > 0 || Boolean(doing)} busy={doing === "instabox.delete"} onBlur={del.reset} onAct={() => del.press(() => run("instabox.delete", () => rpcMac("instabox.delete", { id: b.id, name: b.name }).then(() => toast(`${b.name} is deleted`))))} />}
    </Section>
  );
}
