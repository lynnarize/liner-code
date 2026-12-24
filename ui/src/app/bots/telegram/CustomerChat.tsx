/*
  One customer's chat, in the Customers tab's place: their words at the left, what went to them at the right in the bot's colour, and
  under each of those that the bot wrote, that it did and who sent it. At its end, Leave this chat to me: the bot writes no replies here
  any more (not where they write to the bot itself: there it would leave nobody). It is only to read: you answer on the card in the bot's
  chat, which the line at its foot leads to while they wait, or in Telegram. All of it is plain text, with no live links, since most of it
  is a stranger's.
*/
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Bot, CustomerLine } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc } from "../../engine";
import { I } from "../../icons";
import { useEvery } from "../../mirror";
import { NamedSwitch } from "../../ui";
import { dayWords } from "../words";
import { Circle, Name, useOfCustomers } from "./CustomerParts";
import { aboutLine, byWords, mediaWords, seen, shortName, WAITS } from "./customer-words.ts";
import { locale } from "../../lang.ts";

/** How near its end the chat has to be for a new line to bring it along. */
const NEAR = 80;

export function CustomerChat({ bot, id, onBack, onShow }: { bot: Bot; id: string; onBack: () => void; /** Leads to the card this customer waits on, in the bot's chat. */ onShow: (customer: string) => void }) {
  const now = useEvery(60_000);
  const { now: chat, failed, again } = useOfCustomers(bot, `${bot.id}:${id}`, () => rpc("telegram.chat", { botId: bot.id, customer: id }));
  const [turning, setTurning] = useState<boolean | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);
  // It opens at its end, and stays there as lines come, unless you scrolled up to read.
  const atEnd = useRef(true);
  const count = chat?.lines.length ?? 0;
  useEffect(() => {
    const box = root.current?.closest<HTMLElement>(".lc-pf-scroll");
    if (!box) return;
    const on = () => (atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR);
    box.addEventListener("scroll", on, { passive: true });
    return () => box.removeEventListener("scroll", on);
  }, []);
  useLayoutEffect(() => {
    const box = root.current?.closest<HTMLElement>(".lc-pf-scroll");
    if (box && count && atEnd.current) box.scrollTop = box.scrollHeight;
  }, [count, chat?.customer.waits]);
  const c = chat?.customer;
  const mine = turning ?? Boolean(c?.mine);
  const leave = (on: boolean) => {
    setTurning(on);
    void rpc("telegram.mine", { botId: bot.id, customer: id, mine: on })
      .then(again, (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e)))
      .finally(() => setTurning(null));
  };
  return (
    <div ref={root} className="lc-cu-conv">
      <div className="lc-cu-ch">
        <button ref={back} type="button" className="lc-ib l-focus" aria-label="All customers" title="All customers" onClick={onBack}>
          <I.chevL size={16} />
        </button>
        {c && (
          <>
            <Circle id={c.id} name={c.name} />
            <h3>
              <Name name={c.name} />
            </h3>
          </>
        )}
      </div>
      {!chat ? (
        failed && (
          <div className="lc-pf-empty lc-cu-none" role="alert">
            <p>{failed}</p>
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={again}>
              Try again
            </button>
          </div>
        )
      ) : (
        <>
          {chat.cut && <p className="lc-cu-day">Older messages are only in Telegram</p>}
          <ChatLines lines={chat.lines} name={c!.name} now={now} />
          {c!.waits && (
            <p className="lc-cu-waits">
              <span>{WAITS[c!.waits].text}</span>
              <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" onClick={() => onShow(id)}>
                {WAITS[c!.waits].show}
              </button>
            </p>
          )}
          {/* One left to you before customers were given the bot itself can still be given back. */}
          {(bot.telegram?.way !== "bot" || mine) && (
            <div className="lc-bs-card lc-cu-mine">
              <div className="lc-bs-row lc-cu-mr">
                <span className="lc-bs-tx">
                  <span className="lc-bs-nm">Leave this chat to me</span>
                  <span className="lc-bs-ln">It stops drafting here</span>
                </span>
                <NamedSwitch name={`Leave the chat with ${shortName(c!.name)} to me`} size="md" checked={mine} disabled={turning !== null} onCheckedChange={leave} />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** What was said, under its days; with all of it today no day is named. */
export function ChatLines({ lines, name, now }: { lines: readonly CustomerLine[]; name: string; now: number }) {
  return lines.map((l, i) => {
    const day = dayWords(l.at, now);
    return (
      <Fragment key={l.id}>
        {(i === 0 ? day !== "Today" : day !== dayWords(lines[i - 1].at, now)) && (
          <p className="lc-cu-day" role="separator">
            {day}
          </p>
        )}
        <Line l={l} who={shortName(name)} last={lines[i + 1]?.by !== l.by} />
      </Fragment>
    );
  });
}

/** One message. `last`: the last of a run by the same hand, which says once whose words they were. */
function Line({ l, who, last }: { l: CustomerLine; who: string; last: boolean }) {
  const theirs = l.by === "customer";
  const by = last ? byWords(l.by) : undefined;
  const at = new Date(l.at).toLocaleTimeString(locale("en-GB"), { hour: "2-digit", minute: "2-digit" });
  return (
    <>
      <div className="lc-cu-m" data-me={theirs ? undefined : ""} data-gone={l.gone || undefined} title={at}>
        <span className="l-sr-only">{theirs ? `${who}, ${at}: ` : `You, ${at}: `}</span>
        {l.gone ? (
          <span className="lc-cu-note">{theirs ? "They deleted this" : "Deleted in Telegram"}</span>
        ) : (
          <>
            {l.about && (
              <span className="lc-cu-note lc-cu-about" title={l.about.text && aboutLine(l.about)}>
                <I.reply size={14} />
                <span dir="auto">{aboutLine(l.about)}</span>
              </span>
            )}
            {l.media && (
              <span className="lc-cu-note">
                <I.attach size={14} />
                Sent {mediaWords([l.media])}
              </span>
            )}
            {/* What was sent from here stands exactly as it went; a stranger's words without what hides in them. */}
            {l.text.trim() && (
              <span className="lc-cu-mt" dir="auto">
                {theirs ? seen(l.text) : l.text}
              </span>
            )}
          </>
        )}
      </div>
      {(by || (l.edited && !l.gone)) && (
        <span className="lc-cu-by" data-me={theirs ? undefined : ""}>
          {[by, l.edited && !l.gone ? "Changed later" : undefined].filter(Boolean).join(" · ")}
        </span>
      )}
    </>
  );
}
