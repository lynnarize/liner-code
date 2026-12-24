/*
  The person's Composio account, in Settings › MCP and add-ons: how it stands, the apps that came through it and which bots use each, and
  Sign out, which says what stops. Apps are connected, allowed and taken out from a bot's own settings (AppsGroup.tsx), which this
  says, so nothing is done in two places. Only a sign-in that ended can be put right from here too, as it is the account's.
*/
import { useState } from "react";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import { Dialog } from "../../system";
import { Row, RowMore, Section, SubRow } from "../../settings/parts";
import { AppLogo } from "./AppLogo";
import { accountWords, signOutWords, whoWords } from "./app-words";
import { ConnectApps } from "./Connect";
import "./apps.css";

export function ComposioRow() {
  const s = useEngine((x) => x.apps);
  const bots = useEngine((x) => x.bots);
  const [leaving, setLeaving] = useState(false);
  const [open, setOpen] = useState(false);
  const has = s.account === "on" || s.account === "out";
  return (
    <Section>
      <Row
        lead={
          <span className="lc-st-mark">
            <I.plug size={16} />
          </span>
        }
        title="Composio"
        note={s.trouble ?? accountWords(s)}
      >
        {(s.account === "out" || s.account === "waiting") && (
          <button type="button" className="lc-btn" data-kind="plain" data-size="sm" aria-haspopup="dialog" onClick={() => setOpen(true)}>
            {s.account === "out" ? "Sign in again" : "Go on"}
          </button>
        )}
        {has && (
          <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" aria-haspopup="dialog" onClick={() => setLeaving(true)}>
            Sign out
          </button>
        )}
      </Row>
      {s.apps.length > 0 && (
        <RowMore>
          {s.apps.map((a) => (
            <SubRow
              key={a.slug}
              title={
                <span className="lc-app-of">
                  <AppLogo app={a} size={16} />
                  {a.name}
                </span>
              }
            >
              {whoWords(a, bots)}
            </SubRow>
          ))}
        </RowMore>
      )}
      {open && <ConnectApps onClose={() => setOpen(false)} />}
      {leaving && <SignOut words={signOutWords(s)} onClose={() => setLeaving(false)} />}
    </Section>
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
        <p className="lc-bs-err" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
