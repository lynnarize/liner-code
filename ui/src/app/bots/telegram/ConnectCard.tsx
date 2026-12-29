/*
  Telegram in a bot's own chat, at its end: the card that offers to connect it, until you do or say Not now; the same card where
  connecting stopped halfway, to go on from there; and once it is connected with nothing to answer from, where to give it that. It
  holds the pop-up too (Connect.tsx), which goes on after the card is gone and opens from elsewhere as well (open-part.ts), so the
  chat always draws this: it is nothing by itself. TroubleCard stands apart, last in the chat: what stopped, once Telegram did.
*/
import { useEffect, useRef, useState } from "react";
import type { Bot } from "@contracts";
import { rpc } from "../../engine";
import { toast } from "@liner/components/toast/toast";
import { I } from "../../icons";
import { FoldsAway } from "../leaving";
import { Connect } from "./Connect";
import { onConnect, openBotPart } from "./open-part";
import { TelegramMark } from "./TelegramMark";
import { connectWords, offersConnect, toFinish, troubleIn } from "./telegram-words";
import { TokenField } from "./TokenField";
import "../settings/settings.css";
import "./connect.css";

export function ConnectCard({ bot }: { bot: Bot }) {
  const [open, setOpen] = useState(false);
  const t = bot.telegram;
  const connected = Boolean(t && !t.needs.length);
  const blank = useBlank(bot, connected);
  // The Customers tab says when it isn't finished too, and goes on from there.
  useEffect(() => onConnect(bot.id, () => setOpen(true)), [bot.id]);
  // Connected, the button that opened it is gone with its card: the focus goes on to the next thing here, or to the message box.
  const shut = () => (setOpen(false), onward());
  return (
    <>
      {/* A token that stopped working comes first, on a card of its own. */}
      {offersConnect(bot) ? <Offer bot={bot} onOpen={() => setOpen(true)} /> : connected && blank && !open ? <Teach bot={bot} /> : null}
      {open && <Connect bot={bot} onClose={shut} />}
    </>
  );
}

/** The focus went with what it was on: to the next card here, or to the message box. */
const onward = () => void requestAnimationFrame(() => document.activeElement === document.body && document.querySelector<HTMLElement>(".lc-tg-card .lc-btn, .lc-botchat .lc-composer textarea.lc-field")?.focus());

/** Whether it has nothing a customer could be answered from: no file a reply can use and no answer of yours. Unset until that is known. */
function useBlank(bot: Bot, ask: boolean): boolean | undefined {
  const [blank, setBlank] = useState<boolean>();
  useEffect(() => {
    if (!ask) return setBlank(undefined);
    let on = true;
    // Without an answer nothing is offered: its settings say what is wrong.
    void rpc("bots.knowledge", { id: bot.id }).then((k) => on && setBlank(!k.answers.length && !k.files.some((f) => f.customers === "yes")), () => {});
    return () => void (on = false);
  }, [bot.id, bot.kitAt, ask]);
  return blank;
}

function Offer({ bot, onOpen }: { bot: Bot; onOpen: () => void }) {
  const card = useRef<HTMLElement>(null);
  const [error, setError] = useState<string | null>(null);
  const t = bot.telegram;
  return (
    <section ref={card} className="lc-ccard lc-sko lc-tg-card" aria-label={t ? "Connecting Telegram isn’t finished" : "Connect Telegram?"}>
      <div className="lc-sko-h">
        <TelegramMark size={16} />
        <h3>Connect Telegram</h3>
      </div>
      <p className="lc-sko-w">{connectWords(bot)}</p>
      {error && (
        <p className="lc-bs-err" role="alert">
          {error}
        </p>
      )}
      <div className="lc-sko-a">
        <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" aria-haspopup="dialog" onClick={onOpen}>
          {t ? "Go on" : "Connect"}
        </button>
        {toFinish(bot) ? (
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => void rpc("telegram.update", { botId: bot.id, mode: "show" }).catch((e: Error) => setError(e.message))}>
            Keep showing me first
          </button>
        ) : (
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => void rpc("telegram.later", { botId: bot.id }).catch((e: Error) => setError(e.message))}>
            Not now
          </button>
        )}
      </div>
      <FoldsAway of={card} />
    </section>
  );
}

function Teach({ bot }: { bot: Bot }) {
  const card = useRef<HTMLElement>(null);
  const t = bot.telegram!;
  return (
    <section ref={card} className="lc-ccard lc-sko lc-tg-card" aria-label="What it answers customers from">
      <div className="lc-sko-h">
        <TelegramMark size={16} />
        <h3>{t.way === "account" ? "Connected to your Telegram account" : `Connected as @${t.username}`}</h3>
      </div>
      <p className="lc-sko-w">It knows nothing to tell customers yet. Give it your prices, shipping times and common questions.</p>
      <div className="lc-sko-a">
        <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" onClick={() => openBotPart(bot.id, "files")}>
          Add what it knows
        </button>
      </div>
      <FoldsAway of={card} />
    </section>
  );
}

/**
  Telegram stopped, said last in the chat, where it can't be missed. A token Telegram refuses is a card with its field, as only a new
  one helps; for the rest one line says it, with the way to its settings when something can be done there. A connection that is only
  out for a while isn't said here: the bot's row does, and it comes back by itself.
*/
export function TroubleCard({ bot }: { bot: Bot }) {
  const card = useRef<HTMLElement>(null);
  const t = bot.telegram;
  const said = troubleIn(t);
  if (!t || !said) return null;
  if (said.as === "line")
    return (
      <p className="lc-sko-done lc-tg-line" role="status">
        <I.info size={14} />
        <span>{said.text}</span>
        {said.settings && (
          <button type="button" className="lc-bs-ul l-focus" onClick={() => openBotPart(bot.id, "telegram")}>
            Paste a new token
          </button>
        )}
      </p>
    );
  return (
    <section ref={card} className="lc-ccard lc-sko lc-tg-card" aria-label="Telegram doesn’t take the token any more" role="status">
      <div className="lc-sko-h">
        <TelegramMark size={16} />
        <h3>Telegram doesn’t take the token any more</h3>
      </div>
      <p className="lc-sko-w">{said.text}</p>
      <TokenField botId={bot.id} way={t.way} words="Paste a new token" onDone={() => (toast("The new token works", { duration: 3000 }), window.setTimeout(onward, 100))} />
      <FoldsAway of={card} />
    </section>
  );
}
