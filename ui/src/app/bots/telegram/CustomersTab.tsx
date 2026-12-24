/*
  The Customers tab of a bot's profile, while it has Telegram (BotPage.tsx): who wrote, by day, with whether their reply is ready or
  needs yours, and one customer's chat in its place once you press them (CustomerChat.tsx). While connecting isn't finished it says what
  is left on top, and nothing of customers who can't write yet. It reads them again whenever the bot's
  record says that one changed (Bot.customersAt), and keeps showing what it had meanwhile.
*/
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Bot, Customer } from "@contracts";
import { rpc } from "../../engine";
import { I } from "../../icons";
import { openConnect } from "./open-part";
import { needsToken, needWords, offersConnect } from "./telegram-words";
import { useEvery } from "../../mirror";
import { dayWords } from "../words";
import { Circle, Name, useOfCustomers } from "./CustomerParts";
import { CustomerChat } from "./CustomerChat";
import { customerDays, customerLine, nameOf } from "./customer-words.ts";

/** What was read last, by bot and by when it was connected, so the tab is there at once when you come back to it, and never with the customers of a Telegram that was taken out. */
const last = new Map<string, Customer[]>();
/** The most rows drawn at once: a shop can have two thousand customers. */
const STEP = 60;

export function CustomersTab({ bot, customer, onCustomer, onShow }: { bot: Bot; /** Whose chat shows, in the list's place. */ customer: string | null; onCustomer: (id: string | null) => void; /** Leads to the card a customer waits on, in the bot's chat. */ onShow: (customer: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  // Back from a chat, the keyboard is on the row it was opened by.
  const from = useRef<string | null>(null);
  useEffect(() => {
    if (customer) return void (from.current = customer);
    const row = from.current && list.current?.querySelector<HTMLElement>(`[data-customer="${CSS.escape(from.current)}"]`);
    from.current = null;
    if (row) row.focus();
  }, [customer]);
  return customer ? <CustomerChat key={customer} bot={bot} id={customer} onBack={() => onCustomer(null)} onShow={onShow} /> : <List bot={bot} box={list} onCustomer={onCustomer} />;
}

function List({ bot, box, onCustomer }: { bot: Bot; box: RefObject<HTMLDivElement | null>; onCustomer: (id: string) => void }) {
  const now = useEvery(60_000);
  const key = `${bot.id}:${bot.telegram?.since ?? 0}`;
  const { now: list, failed, again } = useOfCustomers(bot, key, () => rpc("telegram.customers", { botId: bot.id }).then((l) => (last.set(key, l), l)), last.get(key));
  const [most, setMost] = useState(STEP);
  if (!list)
    return failed ? (
      <div className="lc-pf-empty lc-cu-none" role="alert">
        <p>{failed}</p>
        <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={again}>
          Try again
        </button>
      </div>
    ) : (
      <div className="lc-cu-wait" role="status" aria-label="Reading the customers" />
    );
  const t = bot.telegram;
  // A token it needs is the trouble card's to say, and while the chat's card has Go on it is there and not here too (ConnectCard.tsx).
  const left = t && t.needs.length > 0 && !needsToken(t) && (
    <div className="lc-cu-left">
      <p>
        <b>Not finished yet</b>
        <span>{needWords(t.needs[0], t.username)}</span>
      </p>
      {!offersConnect(bot) && (
        <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" aria-haspopup="dialog" onClick={() => openConnect(bot.id)}>
          Go on
        </button>
      )}
    </div>
  );
  if (t?.needs.length && !list.length) return left || <p className="lc-pf-empty">Nobody wrote yet.</p>;
  if (!list.length) return <p className="lc-pf-empty">{bot.telegram?.way === "bot" ? `Nobody wrote yet. Share t.me/${bot.telegram.username} with your customers.` : "Nobody wrote yet. Whoever writes to you in Telegram shows here."}</p>;
  return (
    <div ref={box}>
      {left}
      {customerDays(list.slice(0, most), (at, n) => dayWords(at, n), now).map((d) => (
        <section key={d.name} className="lc-pf-part" aria-label={d.name}>
          <div className="lc-pf-h">
            <h3>{d.name}</h3>
          </div>
          <div className="lc-pf-card">
            {d.rows.map((c) => {
              const line = customerLine(c, t?.way);
              return (
                <button key={c.id} type="button" className="lc-pf-row l-focus" data-two="" data-customer={c.id} aria-label={`${nameOf(c.name)}. ${line.theirs ? "They wrote: " : ""}${line.text}. Open the chat`} onClick={() => onCustomer(c.id)}>
                  <Circle id={c.id} name={c.name} />
                  <span className="lc-pf-tw">
                    <span className="lc-pf-t">
                      <Name name={c.name} />
                    </span>
                    <span className="lc-pf-s" data-tone={line.tone}>
                      <bdi>{line.text}</bdi>
                    </span>
                  </span>
                  <I.chevR size={12} className="lc-pf-ic" />
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {list.length > most && (
        <button type="button" className="lc-pf-row lc-pf-more lc-cu-older l-focus" onClick={() => setMost(most + STEP)}>
          Show older ones
        </button>
      )}
    </div>
  );
}
