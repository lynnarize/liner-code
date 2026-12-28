/*
  The apps at the foot of the bots: one button that says how they stand (nothing connected, your own logos, a page that is waited for,
  one that needs you again) and opens a list of them, in the app's one pop-up shape. A new app picked there goes on in the pop-up that
  connects it (Connect.tsx), which this draws, so nobody has to find a bot's settings first. One that is there opens its own few rows
  in the list's place: who uses it, what is done with a change, and the way out. The bots' settings (AppsGroup.tsx) say the same of one bot.
*/
import { useEffect, useRef, useState } from "react";
import type { AppChanges, Bot, ConnectedApp } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../../bridge";
import { goPlace, rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import { ConfirmRow, MenuFind, MenuFoot, PanelHead, Pop, Row, Sep, SubMenu } from "../../ui";
import { BotFace } from "../Face";
import { APP_SITES } from "./app-list";
import { AppLogo } from "./AppLogo";
import { botsFor, CHANGES, CHANGES_SAID, newOf, pillOf, popRows, sinceWords, THEY, useWords, waitName, type App } from "./app-words";
import { ConnectApps } from "./Connect";
import type { AppsAsk } from "./open-apps";
import { useLook, useWho, wordsOf } from "./use-apps";
import "../telegram/connect.css";
import "./apps.css";

const fail = (e: unknown) => toast.error(wordsOf(e));

export function AppsPill() {
  const s = useEngine((x) => x.apps);
  const bots = useEngine((x) => x.bots);
  const [ask, setAsk] = useState<AppsAsk | null>(null);
  const away = bots.filter((b) => !b.retired && b.lives?.state === "gone");
  // With no bot there is nobody to use an app. With all of them on another computer, the way to theirs stays here.
  if (!botsFor(bots).length) return away.length ? <AppsAway bots={away} /> : null;
  const p = pillOf(s);
  return (
    <>
      <Pop
        menu
        keep
        side="top"
       
        label={p.state === "some" ? `Apps: ${s.apps.map((a) => a.name).join(", ")}` : p.words}
        className="lc-apps-foot"
        triggerClass="lc-apps-pill"
        triggerAttrs={{ "data-is": p.state }}
        trigger={
          <>
            {p.state === "waits" && <span className="lc-tg-spin lc-apps-spin" aria-hidden />}
            <span className="lc-apps-pw">{p.words}</span>
            {/* Beside Update there may be no room for all of that (updates.css): one word then, never half of one. */}
            {p.state === "none" && <span className="lc-apps-pw lc-apps-short">Apps</span>}
            {p.logos.length > 0 && (
              <span className="lc-apps-ls" aria-hidden>
                {p.logos.map((a) => (
                  <AppLogo key={a.slug} app={a} size={15} />
                ))}
                {p.more > 0 && <span className="lc-apps-n">+{p.more}</span>}
              </span>
            )}
          </>
        }
      >
        {(close) => <AppsMenu onAsk={(a) => (close(), setAsk(a))} close={close} />}
      </Pop>
      {ask && <ConnectApps ask={ask} onClose={() => setAsk(null)} />}
    </>
  );
}

/** All your bots live on another computer, and use the apps that are connected there: each one's own settings have them, which its row opens the chat of. */
function AppsAway({ bots }: { bots: Bot[] }) {
  return (
    <Pop menu side="top" label="Apps" className="lc-apps-foot" triggerClass="lc-apps-pill" triggerAttrs={{ "data-is": "none" }} trigger={<span className="lc-apps-pw">Connect apps</span>}>
      {(close) => (
        <>
          <PanelHead>In a bot’s settings</PanelHead>
          {bots.map((b) => (
            <Row key={b.id} icon={<BotFace face={b.face} who={b.id} size={16} />} title={b.name} end={b.lives!.name} label={`${b.name}, on ${b.lives!.name}. Open its chat`} onPick={() => (close(), goPlace(b.lives!.on, { kind: "bot", id: b.id }))} />
          ))}
          <MenuFoot>They use the apps connected on the computer they live on.</MenuFoot>
        </>
      )}
    </Pop>
  );
}

/** The list, or the one app that was pressed in it, in its place. */
function AppsMenu({ onAsk, close }: { onAsk: (a: AppsAsk) => void; close: () => void }) {
  const [at, setAt] = useState<string | null>(null);
  const app = useEngine((x) => x.apps.apps.find((a) => a.slug === at));
  const box = useRef<HTMLDivElement>(null);
  // What had the keyboard went with the list, or with the app: it goes on at the first row of what took its place. As the menu opens the menu does it.
  const first = useRef(true);
  const shown = app ? app.slug : "";
  useEffect(() => {
    if (first.current) return void (first.current = false);
    box.current?.querySelector<HTMLElement>("[data-autofocus], button")?.focus({ preventScroll: true });
  }, [shown]);
  const back = () => setAt(null);
  return (
    <div
      ref={box}
      role="none"
      className="lc-apps-m"
      onKeyDown={(e) => {
        // One step at a time: from an app back to the list, and from there out.
        if (!app || (e.key !== "Escape" && e.key !== "ArrowLeft")) return;
        e.preventDefault();
        e.stopPropagation();
        back();
      }}
    >
      {app ? <OneApp a={app} onBack={back} close={close} /> : <List onAsk={onAsk} onOpen={setAt} />}
    </div>
  );
}

function List({ onAsk, onOpen }: { onAsk: (a: AppsAsk) => void; onOpen: (slug: string) => void }) {
  const s = useEngine((x) => x.apps);
  const bots = useEngine((x) => x.bots);
  const [typed, setTyped] = useState("");
  const q = typed.trim();
  const { looked, seek } = useLook(q);
  const list = useRef<HTMLDivElement>(null);
  const waits = waitName(s);
  const { mine, more } = popRows(s, typed);
  const found = looked?.found ? newOf(looked.found, { mine, kinds: [{ apps: more }] }) : [];
  // The one that is waited for has its row on top.
  const rest = [...more, ...found].filter((a) => a.slug !== s.pending?.slug);
  const none = !mine.length && !rest.length;
  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
  /** Composio is asked only once the person is signed in there: before, the pop-up signs them in first and then looks for what was typed. */
  const look = () => (s.account === "on" ? seek() : onAsk({ look: q }));
  const enter = () => {
    if (!q) return;
    if (none) look();
    else rows()[0]?.click();
  };
  const go = (a: App) => onAsk({ app: { slug: a.slug, name: a.name }, go: true });
  const last = none ? (looked?.busy ? `Looking for “${q}”…` : looked?.error ?? (looked?.found ? "Composio has no app by that name." : undefined)) : looked?.error;
  return (
    <>
      <MenuFind label="Find an app" value={typed} onChange={setTyped} onEnter={enter} />
      <Sep />
      <div ref={list} role="none">
        {!q && waits && <Row icon={<span className="lc-tg-spin" aria-hidden />} title={`Waiting for ${waits}…`} chevron onPick={() => onAsk({ app: s.pending && { slug: s.pending.slug, name: s.pending.name } })} />}
        {!q && s.account === "out" && <Row icon={<I.alert size={16} />} title="Composio" label="Sign in to Composio again" end={<span className="lc-apps-again">Sign in again</span>} onPick={() => onAsk({})} />}
        {!q && (waits || s.account === "out") && <Sep />}
        {mine.map((a) => (
          <Row key={a.slug} icon={<AppLogo app={a} size={16} />} title={a.name} end={a.trouble ? <span className="lc-apps-again">Sign in again</span> : useWords(a, bots)} onPick={() => (a.trouble && s.account === "on" ? go(a) : onOpen(a.slug))} />
        ))}
        {mine.length > 0 && rest.length > 0 && <Sep />}
        {rest.map((a) => (
          <Row key={a.slug} icon={<AppLogo app={a} size={16} />} title={a.name} label={`Connect ${a.name}`} end={<span className="lc-apps-do">Connect</span>} onPick={() => go(a)} />
        ))}
      </div>
      {none && !looked ? (
        <button type="button" role="menuitem" className="lc-pop-foot lc-apps-all l-focus" onClick={look}>
          Not in this list. Press Return to look among every app Composio has.
        </button>
      ) : (
        <MenuFoot>{last ?? "Any other app: type its name"}</MenuFoot>
      )}
      <p className="l-sr-only" role="status">
        {q ? (last ?? `${mine.length + rest.length} ${mine.length + rest.length === 1 ? "app" : "apps"}`) : ""}
      </p>
    </>
  );
}

/** One of yours (also in Settings, from its own row there, with no list to go back to): since when, which bots use it, what is done with a change, and the way out. Reading is always done and sending always asks, so neither is a choice. */
export function OneApp({ a, onBack, close }: { a: ConnectedApp; onBack?: () => void; close: () => void }) {
  const all = useEngine((x) => x.bots);
  const bots = botsFor(all);
  const { on, flip } = useWho(a.slug, (e) => e && toast.error(e));
  const using = bots.filter((b) => on.includes(b.id)).length;
  const site = APP_SITES[a.slug];
  return (
    <>
      {onBack ? (
        <div className="lc-apps-h" role="none">
          <Row icon={<><AppLogo app={a} size={16} /><I.chevL size={16} /></>} title={a.name} label={`${a.name}. Back to your apps`} end={sinceWords(a.since)} onPick={onBack} />
        </div>
      ) : (
        <PanelHead end={sinceWords(a.since)}>{a.name}</PanelHead>
      )}
      <Sep />
      <SubMenu icon={<I.agents size={16} />} title="Used by" label={`Bots that use ${a.name}`} value={useWords({ ...a, bots: [...on] }, all)}>
        {() => bots.map((b) => <Row key={b.id} icon={<BotFace face={b.face} who={b.id} size={16} />} title={b.name} on={on.includes(b.id)} onPick={() => flip(b.id, !on.includes(b.id))} />)}
      </SubMenu>
      <SubMenu icon={<I.hand size={16} />} title="Changes" label={`When a bot changes something in ${a.name}`} value={CHANGES_SAID[a.changes]}>
        {(done) => <Changes a={a} done={done} />}
      </SubMenu>
      <Sep />
      {site && <Row icon={<I.external size={16} />} title={`Open ${a.name}`} onPick={() => (close(), bridge.openExternal(site))} />}
      <ConfirmRow icon={<I.unplug size={16} />} red title="Disconnect" sure={using > 1 ? "Disconnect for every bot?" : `Disconnect ${a.name}?`} sureNote="At Composio it stays connected." onConfirm={() => void rpc("apps.disconnect", { slug: a.slug }).then(onBack ?? close, fail)} />
    </>
  );
}

function Changes({ a, done }: { a: ConnectedApp; done: () => void }) {
  const pick = (changes: AppChanges) => {
    if (changes !== a.changes) void rpc("apps.set", { slug: a.slug, changes }).catch(fail);
    done();
  };
  return (
    <>
      {CHANGES.map((c) => (
        <Row key={c.value} title={CHANGES_SAID[c.value]} on={c.value === a.changes} onPick={() => pick(c.value)} />
      ))}
      <Sep />
      <MenuFoot>{THEY[a.changes]}</MenuFoot>
    </>
  );
}
