/*
  An agent asking for a secret by name (secret_ask, engine/src/vault.ts), at the message box where every ask waits (board
  SVaultAsk): who asks and which name, the agent's own words as its words, a field when Vault has none yet, and how it is allowed.
  The value goes to the engine and nowhere else: not to the chat, a draft or the agent, which hears only that it is there.
  Answered, it is a quiet row of the work (SecretRow).
*/
import { useState, type KeyboardEvent, type MouseEvent } from "react";
import type { Item, SecretAsk } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { pressTooSoon } from "./ask-text";
import { notYet } from "./fresh-press";
import { BotFace } from "./bots/Face";
import { rpc, useEngine } from "./engine";
import { I } from "./icons";
import { projectSaid } from "./no-project";
import { answeredWords, askWords } from "./settings/vault-words";
import { SecretField } from "./settings/Vault";
import "./vault.css";

type Ask = Extract<Item, { kind: "approval" }>;

export function SecretAskCard({ threadId, it, secret, who }: { threadId: string; it: Ask; secret: SecretAsk; who: string }) {
  const bot = useEngine((s) => s.bots.find((b) => b.id === secret.botId));
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const [shownAt] = useState(() => Date.now());
  const name = bot?.name ?? who;
  const w = askWords(secret, name);
  const ready = (secret.have || Boolean(value.trim())) && !busy;
  const answer = (how: "save" | "once" | "no") => {
    if (busy || (how !== "no" && !ready)) return;
    setBusy(true);
    setWrong("");
    rpc("vault.answer", { threadId, itemId: it.id, how, ...(how !== "no" && !secret.have ? { value } : {}) }).then(
      () => setValue(""),
      (e: unknown) => (setBusy(false), how === "no" ? toast.error(String(e)) : setWrong(e instanceof Error ? e.message : String(e))),
    );
  };
  // A key pressed as the card came was meant for what stood there before it (ask-text.ts pressTooSoon).
  const press = (how: "save" | "once" | "no") => ({
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void (e.repeat && (e.key === "Enter" || e.key === " ") && e.preventDefault()),
    onClick: (e: MouseEvent<HTMLButtonElement>) => void (pressTooSoon(e.detail, Date.now(), shownAt) ? notYet(e.currentTarget) : answer(how)),
  });
  const main = secret.onceOnly ? "once" : "save";
  return (
    <section className="lc-dask lc-vask" aria-label={`${name} asks for ${secret.name}`} tabIndex={-1}>
      <div className="lc-dask-top">
        <span className="l-sr-only">Waiting for you: </span>
        {bot && <BotFace face={bot.face} who={bot.id} state="needs" size={18} />}
        <h3 className="lc-dask-h">
          {w.title} <code>{secret.name}</code>
        </h3>
        <span className="lc-grow" />
        <span className="lc-vask-stands">{w.stands}</span>
      </div>
      <div className="lc-dask-body">
        {secret.reason && (
          <p className="lc-vask-why">
            {name} says: <q>{secret.reason}</q>
          </p>
        )}
        <p className="lc-dask-who">{w.line}</p>
        {!secret.have && <SecretField label={`Value of ${secret.name}`} value={value} onChange={(v) => (setValue(v), setWrong(""))} onEnter={() => answer(main)} invalid={Boolean(wrong)} />}
        {wrong && (
          <p className="lc-vlt-wrong" role="alert">
            {wrong}
          </p>
        )}
      </div>
      <div className="lc-dask-acts">
        <span className="lc-grow" />
        <button type="button" className="lc-btn l-focus" data-kind="plain" disabled={busy} {...press("no")}>
          Not now
        </button>
        {!secret.onceOnly && (
          <button type="button" className="lc-btn l-focus" data-kind="plain" disabled={!ready} {...press("once")}>
            Allow once
          </button>
        )}
        <button type="button" className="lc-btn l-focus" data-kind="accent" disabled={!ready} {...press(main)}>
          {secret.onceOnly ? "Allow once" : secret.have ? `Allow for ${projectSaid(secret.project)}` : `Save and allow for ${projectSaid(secret.project)}`}
        </button>
      </div>
    </section>
  );
}

/** An answered (or still waiting) ask for a secret among the work's rows: "You allowed STRIPE_TEST_KEY once". */
export function SecretRow({ it, secret, fresh }: { it: Ask; secret: SecretAsk; fresh: boolean }) {
  const w = answeredWords(it.state, secret);
  return (
    <li className="lc-wk-row lc-vrow" data-state={it.state === "asking" ? "wait" : it.state === "approved" ? "done" : "no"} data-new={fresh || undefined}>
      <span className="lc-wk-ln">
        <span className="lc-wk-ic" aria-hidden>
          <I.lock size={14} />
        </span>
        <span className="lc-wk-verb">
          {w.before} <code>{secret.name}</code> {w.after}
        </span>
        {it.reason && <span className="lc-wk-r">“{it.reason}”</span>}
      </span>
    </li>
  );
}
