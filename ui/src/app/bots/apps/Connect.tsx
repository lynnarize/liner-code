/*
  Connecting an app for a bot, in a pop-up: a list to pick from, the browser, and who may use it. The apps come through the person's
  own Composio account, so the first time it says what that is and signs in there, or takes a key. Where it stands is the engine's to
  say (AppsStatus): what is waited for in the browser goes on when this is closed, and opened again it shows that. This page opens
  addresses the engine gave and answers with presses; no key and no address with one in it is ever in its state.
*/
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AppsStatus, Bot } from "@contracts";
import { bridge } from "../../bridge";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import * as os from "../../os";
import { Dialog } from "../../system";
import { NamedSwitch } from "../../ui";
import { BotFace } from "../Face";
import { useSheetGrow } from "../leaving";
import { serverName } from "../server-words";
import { AppLogo } from "./AppLogo";
import { botsFor, flipBot, headOf, isIn, KEY_PAGE, listFor, newOf, offersLook, stepOf, THEY, whoWords, type App, type At } from "./app-words";
import type { AppsAsk } from "./open-apps";
import "../bots.css";
import "../newbot.css";
import "../settings/settings.css";
import "../telegram/connect.css";
import "./apps.css";

const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ConnectApps({ bot, ask = {}, onClose }: { /** The bot it was opened from, which may use what is connected here. */ bot?: Bot; ask?: AppsAsk; onClose: () => void }) {
  const s = useEngine((x) => x.apps);
  const [at, setAt] = useState<At>({ app: ask.app });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The page in the browser, by what it is for: Open the page again opens this one, and asks the engine for it when this pop-up has none.
  const page = useRef<{ of: string; url: string } | null>(null);
  // An app that isn't waited for any more, with nothing connected and no Cancel of yours: its page was closed, or it took too long.
  const [missed, setMissed] = useState<string | null>(null);
  // The one Cancel was pressed for: the news that it isn't waited for comes after the answer to the press as often as before it.
  const stopped = useRef<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const step = stepOf(s, at);
  const app = step === "opening" ? s.pending : at.app;

  const open = (of: string, url: string | undefined) => {
    if (!url) return;
    page.current = { of, url };
    bridge.openExternal(url);
  };
  /** Runs one press: the buttons are off while it is on its way, and what went wrong is said here. */
  const press = (what: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    void what().then(() => setBusy(false), (e: unknown) => (setBusy(false), setError(words(e))));
  };
  const signIn = () => press(async () => open("", (await rpc("apps.signIn", {})).url));
  const connect = (a: App) => {
    setAt({ app: a });
    setMissed(null);
    stopped.current = null;
    press(async () => open(a.slug, (await rpc("apps.connect", { slug: a.slug, name: a.name, ...(bot ? { botId: bot.id } : {}) })).url));
  };
  const again = () => {
    const of = s.pending?.slug ?? "";
    if (page.current?.of === of) return bridge.openExternal(page.current.url);
    if (s.pending) connect(s.pending);
    else signIn();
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

  // The press that opened this was the yes already: with the account there, the browser opens at once.
  const began = useRef(false);
  useEffect(() => {
    if (began.current) return;
    began.current = true;
    if (ask.go && ask.app && step === "ready") connect(ask.app);
  }, []);
  // What was waited for ended: connected, it goes on to who may use it, wherever it was begun; else it says that it isn't.
  const waited = useRef<App | undefined>(undefined);
  useEffect(() => {
    const was = waited.current;
    waited.current = s.pending;
    if (!was || s.pending) return;
    if (isIn(s, was.slug)) return setAt({ app: was });
    if (stopped.current !== was.slug) (setAt({ app: was }), setMissed(was.slug));
  }, [s]);

  // Into a step the focus goes to what it is for. As the pop-up opens the dialog does it.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    setError(null);
    box.current?.closest("dialog")?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
  }, [step]);
  const wrong = error ?? s.trouble ?? null;
  // Said by the engine when it knows why, and here when it doesn't.
  const gone = step === "ready" && missed === at.app?.slug;
  useSheetGrow(box, `${step} ${wrong ?? ""} ${gone}`);

  const { title, line } = headOf(step, s, app);
  const foot = (done: () => void): ReactNode => {
    const quiet = (label: string, act: () => void) => (
      <button type="button" className="lc-btn" data-kind="ghost" data-size="lg" disabled={busy} onClick={() => act()}>
        {label}
      </button>
    );
    const main = (label: string, act: () => void, icon?: boolean) => (
      <button type="button" className="lc-btn" data-kind="accent" data-size="lg" data-autofocus disabled={busy} onClick={() => act()}>
        {label}
        {icon && <I.external size={14} />}
      </button>
    );
    switch (step) {
      case "about":
        return <>{quiet("Cancel", done)}{s.browser ? main("Sign in with Composio", signIn, true) : main("Paste a key", () => setAt({ ...at, key: true }))}</>;
      case "key":
        return quiet("Back", () => (setError(null), setAt({ app: at.app })));
      case "signing":
      case "opening":
        return (
          <>
            {quiet("Cancel", () => cancel(done))}
            <button type="button" className="lc-btn" data-kind="plain" data-size="lg" data-autofocus disabled={busy} onClick={again}>
              Open the page again
              <I.external size={14} />
            </button>
          </>
        );
      case "ready":
        return <>{quiet(ask.app ? "Cancel" : "Back", () => (ask.app ? done() : (setMissed(null), setError(null), setAt({}))))}{main(gone ? "Try again" : `Connect ${at.app!.name}`, () => connect(at.app!), true)}</>;
      case "who":
        return <>{!ask.app && quiet("Back", () => setAt({}))}{main("Done", done)}</>;
      case "list":
        return quiet("Close", done);
    }
  };
  const logo = step !== "key" && step !== "signing" && app;
  return (
    <Dialog
      onClose={onClose}
      title={
        <span className="lc-tg-t">
          {logo && <AppLogo app={logo} size={20} />}
          {title}
        </span>
      }
      description={line}
      className="lc-tg lc-apps"
      summary={step === "list" && s.who ? `Signed in as ${s.who}` : undefined}
      actions={foot}
    >
      <div ref={box} className="lc-nb lc-apps-b">
        <p className="l-sr-only" role="status">
          {title}
        </p>
        {step === "about" && <About onKey={s.browser ? () => (setError(null), setAt({ ...at, key: true })) : undefined} again={s.account === "out"} />}
        {step === "key" && <Key />}
        {step === "signing" && <Waits name="Composio" line="You can close this. You’re signed in here as soon as you finish there." />}
        {step === "opening" && <Waits name={app!.name} line={`You can close this. ${app!.name} is connected as soon as you finish there.`} />}
        {gone && !wrong && (
          <p className="lc-apps-p" role="status">
            {at.app!.name} isn’t connected yet. Its page was closed, or it took too long.
          </p>
        )}
        {step === "list" && <List s={s} busy={busy} onConnect={connect} onWho={(a) => setAt({ app: a })} />}
        {step === "who" && <Who slug={at.app!.slug} first={bot?.id} onError={setError} />}
        {wrong && (
          <p className="lc-bs-err" role="alert">
            {wrong}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/** The first time: what Composio is, in three plain lines, before anything is signed in to. */
function About({ onKey, again }: { /** To paste a key in place of signing in; none where a key is the only way, as the button below says it. */ onKey?: () => void; again: boolean }) {
  const onServer = useEngine((s) => serverName(s));
  const row = (icon: ReactNode, text: string) => (
    <li className="lc-nb-row">
      <span className="lc-wr-ic">{icon}</span>
      <span>{text}</span>
    </li>
  );
  return (
    <>
      {!again && (
        <ul className="lc-nb-box lc-tg-list lc-apps-say">
          {row(<I.person size={16} />, "It’s your account. Composio may bill heavy use.")}
          {row(<I.eye size={16} />, "What bots read and send passes through Composio.")}
          {row(<I.globe size={16} />, "Apps show the name Composio when you sign in.")}
        </ul>
      )}
      {onKey ? (
        <p className="lc-nb-hint">
          <button type="button" className="lc-bs-ul l-focus" onClick={onKey}>
            Paste a key instead
          </button>
        </p>
      ) : (
        <p className="lc-nb-hint">{onServer ?? "This computer"} has no browser of yours to sign in with, so it takes a key.</p>
      )}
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
    void rpc("apps.key", { key }).then(() => setBusy(false), (e: unknown) => (setBusy(false), setError(words(e)), requestAnimationFrame(() => field.current?.focus())));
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

const Waits = ({ name, line }: { name: string; line: string }) => (
  <>
    <div className="lc-nb-box">
      <p className="lc-nb-row lc-apps-wait">
        <span className="lc-tg-spin" aria-hidden />
        <span>Waiting for {name}…</span>
      </p>
    </div>
    <p className="lc-nb-hint">{line}</p>
  </>
);

/** What to pick from: the apps that are there, then the well-known ones by kind, and by name any other Composio has. */
function List({ s, busy, onConnect, onWho }: { s: AppsStatus; busy: boolean; onConnect: (a: App) => void; onWho: (a: App) => void }) {
  const bots = useEngine((x) => x.bots);
  const [typed, setTyped] = useState("");
  const [look, setLook] = useState<{ for: string; busy?: true; found?: App[]; error?: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const shown = listFor(s, typed);
  const q = typed.trim();
  const looked = look?.for === q ? look : null;
  const found = looked?.found && newOf(looked.found, shown);
  const seek = () => {
    if (looked?.busy) return;
    setLook({ for: q, busy: true });
    const put = (r: { found: App[] } | { error: string }) => setLook((l) => (l?.for === q ? { for: q, ...r } : l));
    void rpc("apps.look", { text: q }).then((r) => put({ found: r }), (e: unknown) => put({ error: words(e) }));
  };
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

/** Who may use it: each of the person's bots with a switch, the one this was opened from first. */
function Who({ slug, first, onError }: { slug: string; first?: string; onError: (e: string | null) => void }) {
  const app = useEngine((s) => s.apps.apps.find((a) => a.slug === slug));
  const all = useEngine((s) => s.bots);
  // What was pressed shows at once, and two quick presses are two bots: the second is counted from the first, not from what the engine said before it.
  const [mine, setMine] = useState<string[] | null>(null);
  const going = useRef(0);
  if (!app) return null;
  const bots = botsFor(all, first);
  const on = mine ?? app.bots;
  const flip = (id: string, yes: boolean) => {
    const next = flipBot(on, id, yes);
    const n = ++going.current;
    setMine(next);
    onError(null);
    void rpc("apps.set", { slug, bots: next }).then(() => n === going.current && setMine(null), (e: unknown) => (setMine(null), onError(words(e))));
  };
  return (
    <>
      <ul className="lc-nb-box lc-tg-list" aria-label={`Who may use ${app.name}`}>
        {bots.map((b) => (
          <li key={b.id} className="lc-nb-row lc-apps-r">
            <BotFace face={b.face} who={b.id} size={24} />
            <span className="lc-bp-tw">
              <span className="lc-bp-tn">{b.name}</span>
            </span>
            <NamedSwitch name={`${b.name} may use ${app.name}`} checked={on.includes(b.id)} onCheckedChange={(yes) => flip(b.id, yes)} />
          </li>
        ))}
      </ul>
      <p className="lc-nb-hint">{THEY[app.changes]}</p>
    </>
  );
}
