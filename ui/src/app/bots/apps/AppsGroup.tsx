/*
  Apps, the first group of Tools and keys in a bot's settings: a row for each app the person connected, with a switch for this bot, and
  one button that connects another. Pressed, a row opens what is done with a change, which holds for every bot that uses the app, and
  Disconnect, which takes it out for all of them. Reading is always done and sending always asks: neither is a choice, so both are
  said and not offered. What is waited for in the browser has a row too, which opens the pop-up where that stands.
*/
import { useState } from "react";
import type { Bot, ConnectedApp } from "@contracts";
import { Segmented } from "@liner/components/segmented/segmented";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import { TwoPress } from "../../system";
import { NamedSwitch, Unfold, UnfoldRows } from "../../ui";
import { joinNames } from "../server-words";
import { AppLogo } from "./AppLogo";
import { appLine, botsFor, CHANGES, flipBot, hadWords } from "./app-words";
import { openApps } from "./open-apps";
import "../settings/settings.css";
import "../telegram/connect.css";
import "./apps.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

export function AppsGroup({ bot }: { bot: Bot }) {
  const s = useEngine((x) => x.apps);
  const [open, setOpen] = useState<string | null>(null);
  const out = s.account === "out";
  const waits = s.account === "waiting" ? "Composio" : s.pending?.name;
  const had = hadWords(s, bot);
  const some = s.apps.length > 0 || out || Boolean(waits);
  return (
    <>
      <div className="lc-bs-sl">
        <h3 id="lc-bs-apps">Apps</h3>
        {/* Signed out there is one thing to do, and its row has the button. */}
        {some && !out && (
          <button type="button" className="lc-bs-act l-focus" data-apps-open aria-haspopup="dialog" onClick={() => openApps(bot.id, { settings: true })}>
            <I.plus size={12} />
            Connect an app
          </button>
        )}
      </div>
      {some ? (
        <ul className="lc-bs-card lc-apps-mine" aria-labelledby="lc-bs-apps">
          {out && (
            <li className="lc-bs-row">
              <span className="lc-bs-ic">
                <I.alert size={16} />
              </span>
              <span className="lc-bs-tx">
                <span className="lc-bs-nm">Signed out of Composio</span>
                <span className="lc-bs-ln">Your apps wait until you sign in again</span>
              </span>
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-haspopup="dialog" onClick={() => openApps(bot.id, { settings: true })}>
                Sign in
              </button>
            </li>
          )}
          <UnfoldRows>
            {s.apps.map((a) => (
              <li key={a.slug}>
                <AppRow a={a} bot={bot} open={open === a.slug} onOpen={() => setOpen(open === a.slug ? null : a.slug)} />
              </li>
            ))}
          </UnfoldRows>
          {waits && (
            <li>
              <button type="button" className="lc-bs-row lc-app-main l-focus" aria-haspopup="dialog" onClick={() => openApps(bot.id, { settings: true })}>
                <span className="lc-bs-ic">
                  <span className="lc-tg-spin" aria-hidden />
                </span>
                <span className="lc-bs-tx">
                  <span className="lc-bs-nm">{waits}</span>
                  <span className="lc-bs-ln">Waiting for you to finish in your browser</span>
                </span>
                <I.chevR size={12} className="lc-bs-go" />
              </button>
            </li>
          )}
        </ul>
      ) : (
        <section className="lc-bs-card lc-bs-pad">
          <p className="lc-bs-ln">{had ?? "Mail, calendar, documents and more, with your own accounts."}</p>
          <button type="button" className="lc-btn l-focus" data-apps-open data-kind="plain" data-size="sm" aria-haspopup="dialog" onClick={() => openApps(bot.id, { settings: true })}>
            Connect an app
          </button>
        </section>
      )}
      {some && had && <p className="lc-bs-ln lc-bs-under">{had}</p>}
    </>
  );
}

function AppRow({ a, bot, open, onOpen }: { a: ConnectedApp; bot: Bot; open: boolean; onOpen: () => void }) {
  const s = useEngine((x) => x.apps);
  const bots = useEngine((x) => x.bots);
  const line = appLine(s, a, bot.id);
  const others = botsFor(bots).filter((b) => b.id !== bot.id && a.bots.includes(b.id)).map((b) => b.name);
  const id = `lc-app-${a.slug}`;
  return (
    <>
      <div className="lc-bs-row">
        <button type="button" className="lc-bs-main lc-app-main l-focus" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onOpen}>
          <span className="lc-bs-ic">
            <AppLogo app={a} size={18} />
          </span>
          <span className="lc-bs-tx">
            <span className="lc-bs-nm">{a.name}</span>
            <span className="lc-bs-ln" data-tone={line.tone}>
              {line.text}
            </span>
          </span>
          <I.chevD size={12} className="lc-bs-go lc-app-chev" />
        </button>
        {a.trouble && s.account === "on" ? (
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" aria-haspopup="dialog" aria-label={`Connect ${a.name} again`} onClick={() => openApps(bot.id, { app: { slug: a.slug, name: a.name }, go: true, settings: true })}>
            Connect
          </button>
        ) : (
          <NamedSwitch name={`${bot.name} may use ${a.name}`} checked={a.bots.includes(bot.id)} onCheckedChange={(on) => void rpc("apps.set", { slug: a.slug, bots: flipBot(a.bots, bot.id, on) }).catch(fail)} />
        )}
      </div>
      <Unfold open={open}>
        <div id={id} className="lc-app-how">
          <span aria-hidden>When it adds or changes something</span>
          <Segmented size="sm" aria-label={`When it adds or changes something in ${a.name}`} value={a.changes} onValueChange={(changes) => changes !== a.changes && void rpc("apps.set", { slug: a.slug, changes }).catch(fail)} options={CHANGES} />
          <p className="lc-bs-ln">
            Reading it does by itself, and it always asks before it sends or deletes.{others.length > 0 && ` The same holds for ${joinNames(others)}.`}
          </p>
          <TwoPress size="sm" sure={others.length ? "Disconnect for every bot?" : `Disconnect ${a.name}?`} onConfirm={() => void rpc("apps.disconnect", { slug: a.slug }).catch(fail)}>
            Disconnect
          </TwoPress>
        </div>
      </Unfold>
    </>
  );
}
