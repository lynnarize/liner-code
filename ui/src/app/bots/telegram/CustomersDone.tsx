/*
  What the bot answered by itself, on one card in its chat (item "customersdone"): each customer's words, and the reply that went, the
  newest last as in the chat, with the ones before them behind a row on top.
  A row opens that customer's chat beside this one. It asks nothing of you, and its words never reach the bot.
*/
import { useState } from "react";
import { I } from "../../icons";
import { Unfold } from "../../ui";
import { Circle, Name } from "./CustomerParts";
import { doneNote, doneWords, seen, shortName, type Done } from "./customer-words.ts";

/** The newest, shown at once; the ones before them unroll over them. */
const SHOWN = 5;

export function CustomersDone({ it, onOpen }: { it: Done; /** None once Telegram was taken out: the rows are only to read then. */ onOpen?: (customer: string) => void }) {
  const [all, setAll] = useState(false);
  const row = (x: Done["list"][number], i: number) => {
    const note = doneNote(x);
    return (
      <button key={`${x.customer}:${x.at}:${i}`} type="button" className="lc-cu-did l-focus" title={onOpen && "Open the chat"} disabled={!onOpen} aria-label={`${shortName(x.name)}: ${seen(x.said)}. Answered: ${x.sent}. ${note ? `${note}. ` : ""}${onOpen ? "Open the chat" : ""}`} onClick={() => onOpen?.(x.customer)}>
        <Circle id={x.customer} name={x.name} />
        <span className="lc-cu-dt">
          <span className="lc-cu-dq">
            <Name name={x.name} short />: <bdi>{seen(x.said).replace(/\n/g, " ")}</bdi>
          </span>
          <span className="lc-cu-da" dir="auto">
            {x.sent}
          </span>
          {note && (
            <span className="lc-cu-src">
              <I.shield size={14} />
              <span>{note}</span>
            </span>
          )}
        </span>
      </button>
    );
  };
  const more = Math.max(0, it.list.length - SHOWN);
  return (
    <section className="lc-bk lc-cu-dids" aria-label={doneWords(it)}>
      <div className="lc-bk-h">
        <I.check size={13} />
        <span>{doneWords(it)}</span>
      </div>
      {more > 0 && !all && (
        <button type="button" className="lc-pf-row lc-pf-more l-focus" onClick={() => setAll(true)}>
          Show {more} earlier
        </button>
      )}
      {all && it.count > it.list.length && <p className="lc-cu-src lc-cu-rest">Only the newest {it.list.length} are here. Customers has every chat</p>}
      {more > 0 && <Unfold open={all} className="lc-cu-rows">{it.list.slice(0, more).map(row)}</Unfold>}
      {it.list.slice(more).map((x, i) => row(x, i + more))}
    </section>
  );
}
