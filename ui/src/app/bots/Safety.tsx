/*
  What keeps bots in hand, in a bot's chat: the strip while all are paused, with Resume; a turn Liner stopped because nothing came
  from it, with Try again; a bot waiting for the Browser or a folder another one has; the line where it went on with its backup, or
  came back; the facts Liner saw beside its words; and its week's part of the plan used up. All in Liner's plain words, never as a
  message of the bot's (safety-words.ts). Amber edges are for what waits on the person.
*/
import { useRef, useState, type ReactNode } from "react";
import type { Bot, Item } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, threadOf, useEngine } from "../engine";
import { tr } from "../lang.ts";
import { I } from "../icons";
import { modelLabel, toolMarkOn } from "../model";
import { ColourMark } from "../colour-logos";
import { Unfold } from "../ui";
import { FoldsAway } from "./leaving";
import { pauseAllBots, useBotsPause } from "./pause-all";
import { capCard, holdCard, movedWords, pauseWords, stuckCard } from "./safety-words";
import "./safety.css";

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));
const openSession = (id: string) => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id } }));
/** A press that is off until it has been answered. */
function usePress() {
  const [busy, setBusy] = useState(false);
  return [busy, (p: Promise<unknown>) => (setBusy(true), void p.catch(fail).finally(() => setBusy(false)))] as const;
}

/** One card of these: its icon and head, a quiet word at the right, a sentence, and its presses. */
function Card({ icon, head, side, text, ask, children, below, label }: { icon: ReactNode; head: string; side?: string; text: string; ask?: boolean; children?: ReactNode; below?: ReactNode; label?: string }) {
  const card = useRef<HTMLElement>(null);
  return (
    <section ref={card} className="lc-sf-card" data-ask={ask || undefined} aria-label={label ?? head}>
      <div className="lc-sf-h">
        {icon}
        <b>{head}</b>
        <span className="lc-grow" />
        {side && <span className="lc-sf-side">{side}</span>}
      </div>
      <p className="lc-sf-t">{text}</p>
      {children && <div className="lc-sf-acts">{children}</div>}
      {below}
      <FoldsAway of={card} />
    </section>
  );
}

/** The strip while all bots are paused; nothing otherwise. It unrolls at the chat's end as they are paused, and folds as they go on. */
export function PauseLine() {
  const pause = useBotsPause();
  const bots = useEngine((s) => s.bots);
  const [busy, press] = usePress();
  return (
    <Unfold open={Boolean(pause)}>
      {pause && (
        <div className="lc-sf-pause" role="status">
          <I.pause size={14} />
          <span>{pauseWords(pause, bots)}</span>
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => press(Promise.resolve(pauseAllBots(false)))}>
            Resume
          </button>
        </div>
      )}
    </Unfold>
  );
}

/** A turn of the bot that Liner stopped because nothing came from it. Tried again, one quiet line says so. */
export function StuckCard({ it, bot }: { it: Extract<Item, { kind: "botstuck" }>; bot: Bot }) {
  const there = useEngine((s) => Boolean(threadOf(s, it.threadId)));
  const [busy, press] = usePress();
  const [shown, setShown] = useState(false);
  const w = stuckCard(it, bot.name);
  // It waits on the person only while the bot still says so: one they wrote after, or tried again, is a record.
  const open = bot.stuck?.item === it.id;
  return (
    <Card icon={<I.clock size={16} />} head={w.head} side={w.side} text={w.text} ask={open} below={it.command ? <Unfold open={shown}><code className="lc-sf-cmd lc-mono">{it.command}</code></Unfold> : undefined}>
      {it.again ? (
        <span className="lc-sf-side">You had it try again.</span>
      ) : (
        <button type="button" className="lc-btn l-focus" data-kind={open ? "ink" : "plain"} data-size="sm" disabled={busy} onClick={() => press(rpc("bots.tryAgain", { botId: bot.id, item: it.id }))}>
          Try again
        </button>
      )}
      {it.title && there && (
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" onClick={() => openSession(it.threadId)}>
          Open the session
        </button>
      )}
      <span className="lc-grow" />
      {it.command && (
        <button type="button" className="lc-sf-link l-focus" aria-expanded={shown} onClick={() => setShown(!shown)}>
          See exactly what it ran
          <I.chevR size={12} data-open={shown || undefined} />
        </button>
      )}
    </Card>
  );
}

/** What the bot waits for that another one has, at the end of its chat while it waits. */
export function HoldCards({ bot }: { bot: Bot }) {
  const holds = useEngine((s) => s.botHolds);
  const bots = useEngine((s) => s.bots);
  const [busy, press] = usePress();
  const mine = holds.filter((h) => h.botId === bot.id);
  return (
    <>
      {mine.map((h) => {
        const w = holdCard(h, bots);
        return (
          <Card key={h.id} icon={h.what === "browser" ? <I.page size={16} /> : <I.folder size={16} />} head={w.head} side={w.side} text={w.text}>
            {w.first && (
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => press(rpc("bots.hold", { id: h.id, do: "first" }))}>
                {w.first}
              </button>
            )}
            <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => press(rpc("bots.hold", { id: h.id, do: "stop" }))}>
              Stop waiting
            </button>
          </Card>
        );
      })}
    </>
  );
}

/** Where the bot went on with its backup model, or came back to its own. */
export function BackupLine({ it }: { it: Extract<Item, { kind: "botbackup" }> }) {
  const providers = useEngine((s) => s.providers);
  return (
    <p className="lc-sf-line">
      <span>{movedWords(it, providers)}</span>
      <span className="lc-sf-model">
        <ColourMark kind={toolMarkOn(it.to)} size={14} />
        {modelLabel(it.to, providers)}
      </span>
    </p>
  );
}

/** Beside a bot's words, what Liner saw that doesn't fit them: its steps to read, and a turn to look again, only on the person's press. */
export function FactsLine({ facts, threadId, bot, item, asked }: { facts: readonly string[]; threadId?: string; bot: Bot | undefined; item: string; asked?: boolean }) {
  const there = useEngine((s) => Boolean(threadId && threadOf(s, threadId)));
  const [busy, press] = usePress();
  return (
    <p className="lc-sf-facts">
      <I.alert size={14} />
      <span>Liner saw: {facts.map((f) => tr(f)).join(" ")}</span>
      {there && threadId && (
        <button type="button" className="lc-sf-link l-focus" onClick={() => openSession(threadId)}>
          See its steps
        </button>
      )}
      {asked ? (
        <span className="lc-sf-said">You asked it to look again.</span>
      ) : (
        bot && (
          <button type="button" className="lc-sf-link l-focus" disabled={busy} onClick={() => press(rpc("bots.lookAgain", { botId: bot.id, item }))}>
            Look again
          </button>
        )
      )}
    </p>
  );
}

/** Its wakes used what the person allowed for a week: wait until Monday, or go on this week. Never decided for them. */
export function CapCard({ bot }: { bot: Bot }) {
  const [busy, press] = usePress();
  const routines = useEngine((s) => s.botRoutines);
  const w = capCard(bot, routines);
  if (!w) return null;
  const say = (goOn: boolean) => press(rpc("bots.capAnswer", { id: bot.id, goOn }));
  return (
    <Card icon={<I.effort size={16} />} head={w.head} side={w.side} text={w.text} ask>
      <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy} onClick={() => say(false)}>
        Wait until Monday
      </button>
      <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => say(true)}>
        Let it go on this week
      </button>
    </Card>
  );
}
