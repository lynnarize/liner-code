/*
  Connecting an app for your bots, in one pop-up from start to end: Composio's sign-in the first time, the app's own, and who may use it.
  In the app's own window each sign-in page shows right here (SignInFrame.tsx), so nobody has to leave; Google's, which signs nobody in
  there, and every one in a page of a browser open in the person's browser, and this waits for them. The apps come through the person's
  own Composio account. Where it stands is the engine's to say (AppsStatus): what is waited for in the browser goes on when this is
  closed, and opened again it shows that. This page opens addresses the engine gave and answers with presses; no key and no address with
  one in it is ever in its state.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AppsStatus, Bot } from "@contracts";
import { mainBot } from "@contracts";
import { bridge } from "../../bridge";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import * as os from "../../os";
import { Dialog, type Done } from "../../system";
import { NamedSwitch } from "../../ui";
import { BotFace } from "../Face";
import { useSheetGrow } from "../leaving";
import { serverName } from "../server-words";
import { jobLine } from "../words";
import { AppLogo } from "./AppLogo";
import { askWords, botsFor, flipBot, headOf, isIn, KEY_PAGE, leftWords, listFor, newOf, offersLook, pageNote, stepOf, THEY, viaGoogle, waitName, whoWords, type App, type At } from "./app-words";
import type { AppsAsk } from "./open-apps";
import { SignInFrame } from "./SignInFrame";
import { useLook, useWho, wordsOf } from "./use-apps";
import "../bots.css";
import "../newbot.css";
import "../settings/settings.css";
import "../telegram/connect.css";
import "./apps.css";

export function ConnectApps({ bot, ask = {}, onClose }: { /** The bot it was opened from, which may use what is connected here. */ bot?: Bot; ask?: AppsAsk; onClose: () => void }) {
  const s = useEngine((x) => x.apps);
  const main = useEngine((x) => mainBot(x.bots)?.id);
  const [at, setAt] = useState<At>({ app: ask.app });
  const [busy, setBusy] = useState(false);
  // What went wrong with a press. It stays through whatever step that leads back to, until the person does something else or the thing works after all: a step that
  // changed used to take it along, and one that failed puts its page away, which is a step, so nothing was said at all.
  const [error, setError] = useState<string | null>(null);
  // Whether a sign-in page can show in here: in the app's own window alone (bridge.ts).
  const inside = bridge.signIn.can();
  // The page asked for, by what it is for. Open the page again opens this one, and asks the engine for it when this pop-up has none.
  const page = useRef<{ of: string; url: string } | null>(null);
  // Whether that page is open in the browser: a sign-in that began in here and went on to Google, or couldn't show here, is only once the person says so.
  const [opened, setOpened] = useState(true);
  const [why, setWhy] = useState<"google" | "failed" | null>(null);
  // Whose page is on screen in here, for the line under it that says so.
  const [whose, setWhose] = useState({ host: "", nameless: false });
  // An app that isn't waited for any more, with nothing connected and no Cancel of yours: its page was closed, or it took too long.
  const [missed, setMissed] = useState<string | null>(null);
  // The one Cancel was pressed for: the news that it isn't waited for comes after the answer to the press as often as before it.
  const stopped = useRef<string | null>(null);
  // Connected here and now with no bot it was for: who may use it is picked below and said with Done, so till then nobody may.
  const [draft, setDraft] = useState<string[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const step = stepOf(s, at);
  const app = step === "opening" ? s.pending : at.app;

  /** Opens the page the engine gave: in here, or in the browser. */
  const open = (of: string, url: string | undefined, here: boolean) => {
    if (!url) return setAt(({ here: _, ...a }) => a);
    page.current = { of, url };
    if (!here) (setOpened(true), bridge.openExternal(url));
  };
  /** Runs one press: the buttons are off while it is on its way, and what went wrong is said here. */
  const press = (what: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    void what().then(() => setBusy(false), (e: unknown) => (setBusy(false), setError(wordsOf(e)), setAt(({ here: _, ...a }) => a)));
  };
  const fresh = () => ((page.current = null), setWhy(null));
  const signIn = () => {
    fresh();
    setAt((a) => ({ app: a.app, first: true, ...(inside ? { here: "" } : {}) }));
    press(async () => open("", (await rpc("apps.signIn", {})).url, inside));
  };
  const connect = (a: App) => {
    const here = inside && !viaGoogle(a.slug);
    fresh();
    setAt((x) => ({ app: a, ...(x.first ? { first: true as const } : {}), ...(here ? { here: a.slug } : {}) }));
    setMissed(null);
    stopped.current = null;
    press(async () => open(a.slug, (await rpc("apps.connect", { slug: a.slug, name: a.name, ...(bot ? { botId: bot.id } : {}) })).url, here));
  };
  /** The same page in the browser: again, or in place of the one that showed here. */
  const inBrowser = () => {
    setAt(({ here: _, ...a }) => a);
    const of = s.pending?.slug ?? "";
    if (page.current?.of === of) return (setError(null), setOpened(true), bridge.openExternal(page.current.url));
    // One that was opened by another window, or before this was closed: the engine gives the page it waits on again.
    press(async () => open(of, (await (s.pending ? rpc("apps.connect", { slug: s.pending.slug, name: s.pending.name }) : rpc("apps.signIn", {}))).url, false));
  };
  const cancel = (done: () => void) =>
    press(async () => {
      stopped.current = s.pending?.slug ?? null;
      await rpc("apps.cancel", {});
      page.current = null;
      setMissed(null);
      // Opened for one app alone, there is nothing left to do here.
      if (ask.app) return done();
      setAt({});
    });

  // The press that opened this was the yes already: with the account there, the page opens at once. Google's opens in the browser, which this says first.
  const began = useRef(false);
  useEffect(() => {
    if (began.current) return;
    began.current = true;
    if (ask.go && ask.app && step === "ready" && !(inside && viaGoogle(ask.app.slug))) connect(ask.app);
  }, []);
  // A page that shows in here goes with this, and so does one that was to go on in the browser and wasn't opened there yet: nothing is waited for that nobody can finish. One that is open in the browser goes on.
  const mine = useRef(false);
  mine.current = at.here !== undefined || (why !== null && !opened);
  useEffect(() => () => void (mine.current && rpc("apps.cancel", {}).catch(() => {})), []);
  // Signed in to Composio, it goes straight on to the app, where that can show in here; else the next page waits for a press, as two pages opening by themselves are one too many.
  const account = useRef(s.account);
  useEffect(() => {
    const was = account.current;
    account.current = s.account;
    if (was === s.account) return;
    if (s.account === "on") {
      setError(null);
      if (was === "waiting" && at.here === undefined && opened) bridge.comeForward();
      if (at.app && inside && !viaGoogle(at.app.slug) && !isIn(s, at.app.slug)) return connect(at.app);
    }
    if (was === "waiting" || s.account === "on") (fresh(), setAt(({ here: _, ...a }) => a));
  }, [s.account]);
  // What was waited for ended: connected, it goes on to who may use it, wherever it was begun; else it says that it isn't.
  const waited = useRef<App | undefined>(undefined);
  useEffect(() => {
    const was = waited.current;
    waited.current = s.pending;
    if (!was || s.pending) return;
    if (isIn(s, was.slug)) {
      if (at.here === undefined && opened) bridge.comeForward();
      if (!bot && !s.apps.find((a) => a.slug === was.slug)?.bots.length) setDraft(main ? [main] : []);
      return setAt({ app: was });
    }
    if (stopped.current !== was.slug) (setAt({ app: was }), setMissed(was.slug));
  }, [s]);

  // Into a step the focus goes to what it is for. As the pop-up opens the dialog does it.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    // It is connected after all, by whichever try or window.
    if (step === "who") setError(null);
    box.current?.closest("dialog")?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
  }, [step]);
  const wrong = error ?? s.trouble ?? null;
  // Said by the engine when it knows why, and here when it doesn't.
  const gone = step === "ready" && missed === at.app?.slug;
  const waits = step === "signing" || step === "opening";
  useSheetGrow(box, `${step} ${wrong ?? ""} ${gone} ${waits && opened} ${why}`);

  const { title, count, line } = headOf(step, s, app, { inside, first: at.first });
  const foot = (done: Done): ReactNode => {
    const quiet = (label: string, act: () => void) => (
      <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" disabled={busy} onClick={() => act()}>
        {label}
      </button>
    );
    const go = (label: string, act: () => void, out?: boolean) => (
      <button type="button" className="lc-btn" data-kind="accent" data-size="lg" data-autofocus disabled={busy} onClick={() => act()}>
        {label}
        {out && <I.external size={15} />}
      </button>
    );
    switch (step) {
      case "about":
        return s.browser ? go(s.account === "out" ? "Sign in" : "Continue", signIn, !inside) : <>{quiet("Cancel", done)}{go("Paste a key", () => (setError(null), setAt({ ...at, key: true })))}</>;
      case "key":
        return quiet("Back", () => (setError(null), setAt({ app: at.app })));
      case "page":
        return <></>;
      case "signing":
      case "opening":
        return <>{quiet("Cancel", () => cancel(done))}{go(opened ? "Open the page again" : why === "google" ? "Open Google" : "Open in your browser", inBrowser, true)}</>;
      case "ready":
        return <>{quiet(ask.app ? "Cancel" : "Back", () => (ask.app ? done() : (setMissed(null), setError(null), setAt({}))))}{go(gone ? "Try again" : viaGoogle(at.app!.slug) ? "Open Google" : `Connect ${at.app!.name}`, () => connect(at.app!), !inside || viaGoogle(at.app!.slug))}</>;
      case "who":
        return <>{!ask.app && quiet("Back", () => (setError(null), setDraft(null), setAt({})))}{go("Done", () => (draft ? press(async () => (await rpc("apps.set", { slug: at.app!.slug, bots: draft }), done())) : done()))}</>;
      case "list":
        return quiet("Close", done);
    }
  };
  /** What stands at the foot's left: another way, or what holds for what is picked. */
  const aside = (): ReactNode => {
    if (step === "about" && s.browser) return quietly("Paste a key instead", () => (setError(null), setAt({ ...at, key: true })));
    if (step === "page") return <p className="lc-apps-note">{pageNote(s, at.app, whose.host, whose.nameless)}</p>;
    if (step === "who") return <p className="lc-apps-they">{THEY[s.apps.find((a) => a.slug === at.app!.slug)?.changes ?? "asks"]}</p>;
    return undefined;
  };
  const quietly = (label: string, act: () => void) => (
    <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" disabled={busy} onClick={act}>
      {label}
    </button>
  );
  const logo = step !== "key" && app;
  return (
    <Dialog
      onClose={onClose}
      title={
        <span className="lc-apps-t">
          {logo && <AppLogo app={logo} size={20} />}
          {title}
          {count && <small className="lc-apps-count">{count}</small>}
        </span>
      }
      description={waits && why ? leftWords(why, step === "signing" ? "Composio" : app!.name) : line}
      width={460}
      className={step === "page" ? "lc-apps lc-apps-in" : "lc-apps"}
      summary={step === "list" && s.who ? `Signed in as ${s.who}` : undefined}
      aside={aside()}
      actions={foot}
    >
      <div ref={box} className="lc-nb lc-apps-b">
        <p className="l-sr-only" role="status">
          {title}
        </p>
        {step === "about" && <About app={at.app} again={s.account === "out"} />}
        {step === "key" && <Key />}
        {step === "page" && <SignInFrame key={at.here} name={at.here === "" ? "Composio" : at.app!.name} page={page.current && page.current.of === at.here ? () => page.current!.url : undefined} onHost={(host, nameless) => setWhose({ host, nameless })} onBrowser={inBrowser} onLeft={(x) => (setWhy(x), setOpened(false), setAt(({ here: _, ...a }) => a))} />}
        {waits && opened && <Waits name={waitName(s)!} />}
        {gone && !wrong && (
          <p className="lc-apps-p" role="status">
            {at.app!.name} isn’t connected yet. Its page was closed, or it took too long.
          </p>
        )}
        {step === "list" && <List s={s} busy={busy} from={ask.look} onConnect={connect} onWho={(a) => (setError(null), setAt({ app: a }))} />}
        {step === "who" && <Who slug={at.app!.slug} first={bot?.id ?? main} draft={draft} onDraft={setDraft} onError={setError} />}
        {wrong && (
          <p className="lc-apps-err" role="alert">
            {wrong}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/** The first time: the two sign-ins in their order, with what each one means for the person, before anything is signed in to. */
function About({ app, again }: { app?: App; again: boolean }) {
  const onServer = useEngine((s) => serverName(s));
  const browser = useEngine((s) => s.apps.browser);
  const row = (n: number, name: string, line: string) => (
    <li>
      <span className="lc-tg-n" aria-hidden>
        {n}
      </span>
      <span className="lc-apps-x">
        {name}
        <small>{line}</small>
      </span>
    </li>
  );
  return (
    <>
      {!again && (
        <ol className="lc-apps-steps">
          {row(1, "Composio, the service that links apps", "Your own account there. Heavy use may be billed by them.")}
          {row(2, app?.name ?? "Then the app you pick", "What your bots read and send passes through Composio.")}
        </ol>
      )}
      {!again && <p className="lc-nb-hint lc-apps-asks">{askWords(app)}</p>}
      {!browser && <p className="lc-nb-hint">{onServer ?? "This computer"} has no browser of yours to sign in with, so it takes a key.</p>}
    </>
  );
}

/**
  The key is read from the field once, handed to the engine, and wiped from the field in the same moment: it is never in this page's
  state, so nothing that draws, keeps or logs the page can hold it.
*/
function Key() {
  const onServer = useEngine((s) => serverName(s));
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const take = () => {
    const el = field.current;
    const key = el?.value.trim();
    if (!el || busy || !key) return;
    el.value = "";
    setBusy(true);
    setError(null);
    // Taken, the step goes on by itself. Refused, the field was off while it was asked, and the next thing is another paste.
    void rpc("apps.key", { key }).then(() => setBusy(false), (e: unknown) => (setBusy(false), setError(wordsOf(e)), requestAnimationFrame(() => field.current?.focus())));
  };
  const step = (n: number, name: string, line: string, end?: ReactNode) => (
    <li className="lc-nb-row lc-tg-todo">
      <span className="lc-tg-n" aria-hidden>
        {n}
      </span>
      <span className="lc-bp-tw">
        <span className="lc-bp-tn">{name}</span>
        <span className="lc-bp-ts">{line}</span>
      </span>
      {end}
    </li>
  );
  return (
    <ol className="lc-nb-box lc-tg-list">
      {step(1, "Open your keys at Composio", "Sign in there, or make an account", <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-label="Open your keys at Composio, in your browser" onClick={() => bridge.openExternal(KEY_PAGE)}>Open<I.external size={12} /></button>)}
      {step(2, "Copy the key for AI clients", "A long line made only for this")}
      {step(3, "Paste it here", `Kept ${onServer ? `on ${onServer}` : `in Vault on ${os.here}`}, never in a chat`)}
      <li className="lc-tg-in">
        <div className="lc-tg-token">
          <input
            ref={field}
            className="lc-nb-in l-focus"
            type="password"
            aria-label="Your Composio key"
            aria-invalid={error ? true : undefined}
            placeholder={busy ? "Asking Composio…" : "Paste the key"}
            disabled={busy}
            autoComplete="off"
            spellCheck={false}
            data-autofocus
            data-1p-ignore
            data-lpignore="true"
            // A paste or a drop is all there is to come, and is tried at once; typed by hand it goes at Enter.
            onChange={(e) => (setError(null), /^insertFrom(Paste|Drop)/.test((e.nativeEvent as InputEvent).inputType ?? "") && take())}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), take())}
          />
          {error && (
            <p className="lc-bs-err lc-tg-err" role="alert">
              {error}
            </p>
          )}
        </div>
      </li>
    </ol>
  );
}

const Waits = ({ name }: { name: string }) => (
  <p className="lc-apps-wait">
    <span className="lc-tg-spin lc-apps-spin" aria-hidden />
    <span>Waiting for {name}…</span>
  </p>
);

/** What to pick from: the apps that are there, then the well-known ones by kind, and by name any other Composio has. */
function List({ s, busy, from = "", onConnect, onWho }: { s: AppsStatus; busy: boolean; /** What was typed before this opened (AppsPill.tsx): looked for at once, as that was asked for. */ from?: string; onConnect: (a: App) => void; onWho: (a: App) => void }) {
  const bots = useEngine((x) => x.bots);
  const [typed, setTyped] = useState(from);
  const list = useRef<HTMLDivElement>(null);
  const shown = listFor(s, typed);
  const q = typed.trim();
  const { looked, seek } = useLook(q);
  const found = looked?.found && newOf(looked.found, shown);
  const sought = useRef(false);
  useEffect(() => {
    if (sought.current) return;
    sought.current = true;
    if (offersLook(s, from)) seek();
  }, []);
  // The arrows walk the rows from the field and back into it, and Enter in the field takes the row when there is only one.
  const field = useRef<HTMLInputElement>(null);
  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>("[data-go]") ?? [])];
  const walk = (e: React.KeyboardEvent) => {
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const all = rows();
    const to = all.indexOf(document.activeElement as HTMLElement) + by;
    if (to < 0) field.current?.focus();
    else all[Math.min(all.length - 1, to)]?.focus();
  };
  const enter = () => {
    const all = rows();
    if (q && all.length === 1) all[0].click();
  };
  const group = (title: string, items: ReactNode[]) => (
    <section key={title} aria-label={title}>
      <h3 className="lc-apps-g">{title}</h3>
      <ul className="lc-nb-box lc-tg-list">{items}</ul>
    </section>
  );
  const row = (a: App, line: string | undefined, label: string, said: string, go: () => void) => (
    <li key={a.slug} className="lc-nb-row lc-apps-r">
      <AppLogo app={a} size={18} />
      <span className="lc-bp-tw">
        <span className="lc-bp-tn">{a.name}</span>
        {line && <span className="lc-bp-ts">{line}</span>}
      </span>
      <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" data-go aria-label={said} disabled={busy} onClick={go}>
        {label}
      </button>
    </li>
  );
  const fresh = (a: App & { line?: string }) => row(a, a.line, "Connect", `Connect ${a.name}`, () => onConnect({ slug: a.slug, name: a.name }));
  const n = shown.mine.length + shown.kinds.reduce((x, k) => x + k.apps.length, 0) + (found?.length ?? 0);
  return (
    <div className="lc-apps-l" onKeyDown={walk}>
      <label className="lc-rl-s lc-apps-q">
        <I.search size={14} />
        <input ref={field} value={typed} autoComplete="off" spellCheck={false} data-autofocus aria-label="Search apps" placeholder="Search apps" onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), enter())} />
      </label>
      <div ref={list} className="lc-apps-s">
        {shown.mine.length > 0 && group("Connected", shown.mine.map((a) => (a.trouble ? row(a, whoWords(a, bots), "Connect", `Connect ${a.name} again`, () => onConnect({ slug: a.slug, name: a.name })) : row(a, whoWords(a, bots), "Change", `Change who may use ${a.name}`, () => onWho({ slug: a.slug, name: a.name })))))}
        {shown.kinds.map((k) => group(k.kind, k.apps.map(fresh)))}
        {found && found.length > 0 && group("On Composio", found.map(fresh))}
        {found?.length === 0 && <p className="lc-apps-p">Composio has no {n ? "other " : ""}app by that name.</p>}
        {looked?.error && (
          <p className="lc-bs-err" role="alert">
            {looked.error}
          </p>
        )}
        {offersLook(s, typed) && !found && (
          <button type="button" className="lc-btn l-focus lc-apps-look" data-kind="plain" data-go disabled={Boolean(looked?.busy)} onClick={seek}>
            {looked?.busy ? <span className="lc-tg-spin" aria-hidden /> : <I.search size={14} />}
            <span>{looked?.busy ? `Looking for “${q}”…` : `Look for “${q}” on Composio`}</span>
          </button>
        )}
      </div>
      <p className="l-sr-only" role="status">
        {q ? `${n} ${n === 1 ? "app" : "apps"}` : ""}
      </p>
    </div>
  );
}

/** Who may use it: each of the person's bots with a switch, the one this was opened from first, else their main one. `draft`: picked here and said with Done, for an app that is new and was connected for no bot. */
function Who({ slug, first, draft, onDraft, onError }: { slug: string; first?: string; draft: string[] | null; onDraft: (bots: string[]) => void; onError: (e: string | null) => void }) {
  const app = useEngine((s) => s.apps.apps.find((a) => a.slug === slug));
  const all = useEngine((s) => s.bots);
  const { on, flip } = useWho(slug, onError);
  if (!app) return null;
  const has = draft ?? on;
  return (
    <ul className="lc-apps-who" aria-label={`Who may use ${app.name}`}>
      {botsFor(all, first).map((b) => (
        <li key={b.id}>
          <BotFace face={b.face} who={b.id} size={28} />
          <span className="lc-apps-x">
            {b.name}
            <small>{b.main ? "Your main bot" : jobLine(b.job)}</small>
          </span>
          <NamedSwitch name={`${b.name} may use ${app.name}`} checked={has.includes(b.id)} onCheckedChange={(yes) => (draft ? onDraft(flipBot(draft, b.id, yes)) : flip(b.id, yes))} />
        </li>
      ))}
    </ul>
  );
}
