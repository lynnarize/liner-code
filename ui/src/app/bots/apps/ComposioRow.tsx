/*
  Settings › MCP and add-ons, Apps for bots: each app that came through the person's Composio account, with the bots that use it (its row opens the rows the list
  under the bots has for it, AppsPill.tsx), the way to connect another (Connect.tsx), and the account itself, with Sign out, which says what stops.
*/
import { useState } from "react";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import { Dialog } from "../../system";
import { ActionRow, Row, SmallButton } from "../../settings/parts";
import { Pop } from "../../ui";
import { AppLogo } from "./AppLogo";
import { OneApp } from "./AppsPill";
import { accountWords, botsFor, signOutWords, whoWords } from "./app-words";
import { ConnectApps } from "./Connect";
import type { AppsAsk } from "./open-apps";
import "./apps.css";

export function ComposioRow() {
  const s = useEngine((x) => x.apps);
  const bots = useEngine((x) => x.bots);
  const [leaving, setLeaving] = useState(false);
  const [ask, setAsk] = useState<AppsAsk | null>(null);
  const has = s.account === "on" || s.account === "out";
  // With no bot here there is nobody to use an app.
  const any = botsFor(bots).length > 0;
  return (
    <>
      {s.apps.map((a) => (
        <Row key={a.slug} lead={<AppLogo app={a} size={18} />} title={a.name} note={a.trouble ? <span className="lc-st-whole" data-tone="warn">{a.trouble}</span> : whoWords(a, bots)} words="composio disconnect">
          {a.trouble && s.account === "on" ? (
            <SmallButton label={`Sign in to ${a.name} again`} onClick={() => setAsk({ app: { slug: a.slug, name: a.name }, go: true })}>
              Sign in again
            </SmallButton>
          ) : (
            <Pop menu keep align="end" label={`${a.name}: who uses it, and what it may change`} triggerClass="lc-st-link l-focus" triggerAttrs={{ "data-row": true }} trigger={<I.chevR size={14} />}>
              {(close) => <OneApp a={a} close={close} />}
            </Pop>
          )}
        </Row>
      ))}
      <ActionRow lead={<I.plus size={18} />} title="Connect an app" note={any ? "Gmail, Drive and many more." : "Once you have a bot to use it."} words="composio google calendar docs sheets outlook slack notion" action="Connect" disabled={!any} onAct={() => setAsk({})} />
      {s.account !== "none" && (
        <Row lead={<I.plug size={18} />} title="Composio" note={s.trouble || s.account === "out" ? <span className="lc-st-whole" data-tone="warn">{s.trouble ?? accountWords(s)}</span> : `${accountWords(s)}. Your apps go through it.`} words="account key sign out">
          {(s.account === "out" || s.account === "waiting") && <SmallButton onClick={() => setAsk({})}>{s.account === "out" ? "Sign in again" : "Go on"}</SmallButton>}
          {has && <SmallButton onClick={() => setLeaving(true)}>Sign out</SmallButton>}
        </Row>
      )}
      {ask && <ConnectApps ask={ask} onClose={() => setAsk(null)} />}
      {leaving && <SignOut words={signOutWords(s)} onClose={() => setLeaving(false)} />}
    </>
  );
}

function SignOut({ words, onClose }: { words: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      onClose={onClose}
      title="Sign out of Composio?"
      description={words}
      cancel="Stay signed in"
      primary={{
        label: "Sign out",
        danger: true,
        disabled: busy,
        onClick: (done) => {
          setBusy(true);
          setError(null);
          void rpc("apps.signOut", {}).then(() => done(), (e: unknown) => (setBusy(false), setError(e instanceof Error ? e.message : String(e))));
        },
      }}
    >
      {error && (
        <p className="lc-apps-err" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
