/*
  An agent asking to sign in on the page its session's Browser shows (browser_login, engine/src/vault-login.ts), at the message box
  where every ask waits (board SVaultLogin): who asks and which site, which login, and that a yes is for this once. With no login for the
  site it says so and takes one, as a secret's card does. What is typed goes to the engine and nowhere else.
  Answered, it is a quiet row of the work (LoginRow).
*/
import { useState, type KeyboardEvent, type MouseEvent } from "react";
import type { Item, LoginAsk } from "@contracts";
import { passwordProblem, siteOf } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { pressTooSoon } from "./ask-text";
import { notYet } from "./fresh-press";
import { BotFace } from "./bots/Face";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { loginAnswered, loginWords } from "./settings/vault-words";
import { MadeUp, SecretField } from "./settings/Vault";
import "./vault.css";

type Ask = Extract<Item, { kind: "approval" }>;

export function LoginAskCard({ threadId, it, login, who }: { threadId: string; it: Ask; login: LoginAsk; who: string }) {
  const bot = useEngine((s) => s.bots.find((b) => b.id === login.botId));
  const [picked, setPicked] = useState(login.logins[0]?.id);
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const [shownAt] = useState(() => Date.now());
  const have = login.logins.length > 0;
  const name = bot?.name ?? who;
  const w = loginWords(login, name, login.logins.find((l) => l.id === picked)?.user);
  const site = siteOf(login.origin);
  const ready = (have ? Boolean(picked) : Boolean(user.trim() && password)) && !busy;
  const answer = (yes: boolean) => {
    if (busy || (yes && !ready)) return;
    const problem = yes && !have ? passwordProblem(password) : undefined;
    if (problem) return setWrong(problem);
    setBusy(true);
    setWrong("");
    rpc("vault.answer", { threadId, itemId: it.id, ...(!yes ? { how: "no" as const } : have ? { how: "once" as const, login: picked } : { how: "save" as const, user, password }) }).then(
      () => setPassword(""),
      (e: unknown) => (setBusy(false), yes ? setWrong(e instanceof Error ? e.message : String(e)) : toast.error(String(e))),
    );
  };
  // A key pressed as the card came was meant for what stood there before it (ask-text.ts pressTooSoon).
  const press = (yes: boolean) => ({
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void (e.repeat && (e.key === "Enter" || e.key === " ") && e.preventDefault()),
    onClick: (e: MouseEvent<HTMLButtonElement>) => void (pressTooSoon(e.detail, Date.now(), shownAt) ? notYet(e.currentTarget) : answer(yes)),
  });
  return (
    <section className="lc-dask lc-vask" aria-label={`${name} wants to sign in to ${site}`} tabIndex={-1}>
      <div className="lc-dask-top">
        <span className="l-sr-only">Waiting for you: </span>
        {bot && <BotFace face={bot.face} who={bot.id} state="needs" size={18} />}
        <h3 className="lc-dask-h">
          {w.title} {site}
        </h3>
        <span className="lc-grow" />
        <span className="lc-vask-stands">{w.stands}</span>
      </div>
      <div className="lc-dask-body">
        {login.reason && (
          <p className="lc-vask-why">
            {name} says: <q>{login.reason}</q>
          </p>
        )}
        <p className="lc-dask-who">{w.line}</p>
        {w.here && <p className="lc-dask-who">{w.here}</p>}
        {login.logins.length > 1 && (
          <span className="lc-vlt-picks" role="group" aria-label="Which login">
            {login.logins.map((l) => (
              <button key={l.id} type="button" className="lc-vlt-pick l-focus" aria-pressed={picked === l.id} onClick={() => setPicked(l.id)}>
                {l.user}
                {picked === l.id && <I.check size={12} />}
              </button>
            ))}
          </span>
        )}
        {!have && (
          <span className="lc-vask-new">
            <input className="lc-input" value={user} placeholder="User name or email" aria-label={`User name for ${site}`} autoComplete="off" autoCapitalize="off" spellCheck={false} data-1p-ignore data-lpignore="true" onChange={(e) => (setUser(e.target.value), setWrong(""))} />
            <SecretField label={`Password for ${site}`} placeholder="Password" value={password} onChange={(v) => (setPassword(v), setWrong(""))} onEnter={() => answer(true)} invalid={Boolean(wrong)} />
          </span>
        )}
        {!have && <MadeUp value={password} onMake={(v) => (setPassword(v), setWrong(""))} />}
        {wrong && (
          <p className="lc-vlt-wrong" role="alert">
            {wrong}
          </p>
        )}
      </div>
      <div className="lc-dask-acts">
        <span className="lc-grow" />
        <button type="button" className="lc-btn l-focus" data-kind="plain" disabled={busy} {...press(false)}>
          Not now
        </button>
        <button type="button" className="lc-btn l-focus" data-kind="accent" disabled={!ready} {...press(true)}>
          {have ? "Fill" : "Save and fill"}
        </button>
      </div>
    </section>
  );
}

/** An answered (or still waiting) sign-in among the work's rows. */
export function LoginRow({ it, login, fresh }: { it: Ask; login: LoginAsk; fresh: boolean }) {
  const w = loginAnswered(it.state, login);
  return (
    <li className="lc-wk-row lc-vrow" data-state={it.state === "asking" ? "wait" : it.state === "approved" ? "done" : "no"} data-new={fresh || undefined}>
      <span className="lc-wk-ln">
        <span className="lc-wk-ic" aria-hidden>
          <I.lock size={14} />
        </span>
        <span className="lc-wk-verb">
          {w.before} {siteOf(login.origin)}
          {w.after && `, ${w.after}`}
        </span>
        {it.reason && <span className="lc-wk-r">“{it.reason}”</span>}
      </span>
    </li>
  );
}
