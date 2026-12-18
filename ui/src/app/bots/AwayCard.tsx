/*
  While you were away: one card at the end of a bot chat, above the message box, after a time away (away-time.ts). It says
  when you were away and how many tokens the bots' wakes used (Liner's count), draws a lane for each bot with a bar for each
  wake on an hour scale, in the bot's tint, then the rows worth reading, each opening where it happened. It shows once per
  time away, in the first bot chat opened, until its × is pressed. A group chat can show it the same way (`chatId` its own).
*/
import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { AwayView } from "@contracts";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { BotFace } from "./Face";
import { tintColour } from "./faces";
import { botById } from "./words";
import { awayFor, claim, hereNow, seen, setHere, subscribeHere } from "./away-time";
import { awayIcon, awayRange, awayTokens, barOf, clockOf, hourTicks } from "./wake-words";

/** Opens where a row happened: its chat, and the item in it once the chat has drawn it. */
function openRow(threadId: string | undefined, itemId: string | undefined) {
  if (!threadId) return;
  window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id: threadId } }));
  if (!itemId) return;
  // The chat may still be opening: look for the item a few times, then let it be.
  for (const ms of [60, 400, 1200]) setTimeout(() => document.querySelector(`[data-item="${CSS.escape(itemId)}"]`)?.scrollIntoView({ block: "center" }), ms);
}

export function AwayCard({ chatId }: { chatId: string }) {
  const here = useSyncExternalStore(subscribeHere, hereNow, hereNow);
  const away = here ? awayFor(here, chatId) : undefined;
  const bots = useEngine((s) => s.bots);
  const [view, setView] = useState<{ since: number; v: AwayView } | null>(null);
  useEffect(() => {
    if (!away) return;
    // This chat is the first opened since you came back: the card is its, and no other chat shows it.
    if (!away.chat) setHere(claim(hereNow()!, chatId));
    if (view?.since === away.since) return;
    let live = true;
    void rpc("bots.away", { since: away.since }).then(
      (v) => {
        if (!live) return;
        // Nothing happened while you were away: nothing to show, and nothing waits for the next chat either.
        if (!v.rows.length && !v.lanes.some((l) => l.runs.length)) setHere(seen(hereNow()!));
        else setView({ since: away.since, v });
      },
      // An engine that can't say leaves the card out; the next chat opened asks again.
      () => {},
    );
    return () => {
      live = false;
    };
  }, [away?.since, chatId]);
  if (!away || !view || view.since !== away.since) return null;
  const { v } = view;
  const close = () => (setHere(seen(hereNow()!)), setView(null));
  const ticks = hourTicks(v.from, v.to);
  const lanes = v.lanes.filter((l) => l.runs.length > 0);
  const tokens = awayTokens(v.tokens);
  return (
    <section className="lc-ccard lc-aw" aria-label="While you were away">
      <div className="lc-ccard-h lc-aw-h">
        <I.snooze size={14} className="lc-ccard-ic" />
        <b>While you were away</b>
        <span className="lc-aw-when">{awayRange(v.from, v.to)}</span>
        <span className="lc-grow" />
        <button type="button" className="lc-ib l-focus" aria-label="Close" title="Close" onClick={close}>
          <I.close size={16} />
        </button>
      </div>
      <div className="lc-aw-body">
        {tokens && <p className="lc-aw-tok">{tokens}</p>}
        {lanes.length > 0 && (
          <div className="lc-aw-lanes" role="img" aria-label={lanes.map((l) => `${botById(bots, l.botId)?.name ?? "A bot"} woke ${l.runs.length} ${l.runs.length === 1 ? "time" : "times"}`).join(", ")}>
            {lanes.map((l) => {
              const bot = botById(bots, l.botId);
              return (
                <div key={l.botId} className="lc-aw-lane" style={{ "--lc-aw-tint": tintColour(bot?.face.tint) } as CSSProperties}>
                  <BotFace face={bot?.face} size={16} />
                  <span className="lc-aw-track">
                    {l.runs.map((r, i) => {
                      const b = barOf(r, v.from, v.to);
                      return <i key={i} data-state={r.state} style={{ left: `${b.left}%`, width: `${b.width}%` }} />;
                    })}
                  </span>
                </div>
              );
            })}
            {ticks.length > 0 && (
              <div className="lc-aw-scale" aria-hidden>
                {ticks.map((t) => (
                  <span key={t.at} style={{ left: `${t.left}%` }}>
                    {t.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
        {v.rows.length > 0 && (
          <ul className="lc-aw-rows">
            {v.rows.map((r, i) => {
              const icon = awayIcon(r.kind);
              const Icon = icon === "alert" ? I.alert : icon === "ask" ? I.ask : I.check;
              const detail = `${botById(bots, r.botId)?.name ?? "A bot"}, ${clockOf(r.at)}`;
              const body = (
                <>
                  <Icon size={14} className="lc-aw-ic" data-k={icon} />
                  <span className="lc-aw-rw">
                    <b>{r.text}</b>
                    <span>{detail}</span>
                  </span>
                  {r.threadId && <I.chevR size={12} className="lc-aw-c" />}
                </>
              );
              return (
                <li key={`${r.at}-${i}`}>
                  {r.threadId ? (
                    <button type="button" className="lc-aw-row l-focus" onClick={() => openRow(r.threadId, r.itemId)}>
                      {body}
                    </button>
                  ) : (
                    <div className="lc-aw-row">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
