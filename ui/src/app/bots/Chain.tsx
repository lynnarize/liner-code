/*
  What bots said to each other, beside a bot's chat: between two of them ("Pilot and Keel"), each message with who said it and the
  work one started for it; or the whole chain a message set off ("How they sorted it out"), who wrote to whom, in order, with how
  far it was handed on. Only to read: to join in, you write to one of them. It takes the place of the bot's page while it is open;
  the arrow goes back to the page, the × closes it.
*/
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Bot, BotAsk } from "@contracts";
import { betweenMax } from "@contracts";
import { useEngine } from "../engine";
import { I, StateMark } from "../icons";
import { andList } from "../list-words";
import { BotFace } from "./Face";
import { chainOf, chainOthers, handOns, handOnWords, pairSaid } from "./plan-words";
import { markColour } from "./faces";
import { botById, taskMark, taskWords } from "./words";
import "./team.css";

/** Which talk is open beside a chat: the bot whose chat it is, the message pressed and its line, and whether as the chain. `from`: what the focus goes back to. */
type Talk = { botId: string; askId: string; line: string; chain: boolean; from?: HTMLElement };
let now: Talk | null = null;
const hear = new Set<() => void>();
/** `back`: closed, the focus goes back to the line it was opened from; not when something else is to stand in its place, which has the focus then. */
export function openTalk(next: Talk | null, back = true) {
  const was = now;
  now = next;
  for (const fn of hear) fn();
  if (!next && back && was?.from?.isConnected) requestAnimationFrame(() => was.from?.focus());
}
/** The talk open beside this bot's chat, if one is. */
export function useTalk(botId: string): Talk | null {
  const t = useSyncExternalStore(
    (fn) => (hear.add(fn), () => void hear.delete(fn)),
    () => now,
    () => now,
  );
  return t?.botId === botId ? t : null;
}

export function TalkPanel({ talk, onPage }: { talk: Talk; /** Back to the bot's page. */ onPage: () => void }) {
  const asks = useEngine((s) => s.botAsks);
  const bots = useEngine((s) => s.bots);
  const ask = asks.find((a) => a.id === talk.askId);
  const shut = useRef<HTMLButtonElement>(null);
  useEffect(() => shut.current?.focus(), []);
  const pair = ask ? [ask.from, ask.to].map((id) => botById(bots, id)) : [];
  const more = ask && !talk.chain && chainOthers(asks, ask.id, talk.botId).length > 1;
  const title = talk.chain ? "How they sorted it out" : andList(pair.map((b) => b?.name ?? "A bot you deleted")) || "What they said";
  return (
    <aside id="lc-talk" className="lc-botpage lc-tk" aria-label={title} onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && (e.stopPropagation(), openTalk(null))}>
      <div className="lc-tk-top">
        <button type="button" className="lc-ib l-focus" aria-label="Back to its page" title="Back to its page" onClick={() => (openTalk(null), onPage())}>
          <I.back size={16} />
        </button>
        {!talk.chain && pair.map((b, i) => <BotFace key={i} face={b?.face} size={18} />)}
        <h2>{title}</h2>
        <span className="lc-grow" />
        <button ref={shut} type="button" className="lc-ib l-focus" aria-label="Close" title="Close" onClick={() => openTalk(null)}>
          <I.close size={16} />
        </button>
      </div>
      <div className="lc-tk-scroll">
        {!ask ? <p className="lc-tk-foot">What was said is no longer kept.</p> : talk.chain ? <Hops asks={asks} id={ask.id} bots={bots} /> : <Pair asks={asks} a={ask.from} b={ask.to} bots={bots} />}
        {more && (
          <button type="button" className="lc-btn l-focus lc-tk-more" data-kind="ghost" onClick={() => openTalk({ ...talk, chain: true })}>
            How they sorted it out
            <I.chevR size={12} />
          </button>
        )}
      </div>
    </aside>
  );
}

const nameOf = (bots: readonly Bot[], id: string) => botById(bots, id)?.name ?? "A bot you deleted";

function Pair({ asks, a, b, bots }: { asks: readonly BotAsk[]; a: string; b: string; bots: readonly Bot[] }) {
  return (
    <>
      <ol className="lc-tk-said">
        {pairSaid(asks, a, b).map((x) => {
          const bot = botById(bots, x.by);
          return (
            <li key={x.id}>
              <span className="lc-tk-face">
                <BotFace face={bot?.face} size={20} />
              </span>
              <div>
                <b style={bot ? { color: markColour(bot.face.tint) } : undefined}>{nameOf(bots, x.by)}</b>
                <p>{x.text}</p>
                {!x.answer && <Started ask={x.ask} />}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="lc-tk-foot">
        This is just between {nameOf(bots, a)} and {nameOf(bots, b)}. To join in, write to either of them.
      </p>
    </>
  );
}

/** The work the asked bot started to answer, opening its session, or why there is no answer. */
function Started({ ask }: { ask: BotAsk }) {
  const task = useEngine((s) => s.botTasks.find((t) => t.askId === ask.id));
  const thread = useEngine((s) => (task?.threadId ? s.threads.find((t) => t.id === task.threadId) : undefined));
  const bots = useEngine((s) => s.bots);
  if (ask.state === "dropped") return <div className="lc-tk-none">No answer: {ask.why ?? "it couldn't be asked"}.</div>;
  if (!task) return null;
  const words = taskWords(task, thread);
  const body = (
    <>
      <StateMark state={taskMark(task, thread)} size={14} />
      <span className="lc-tm-t">{task.title}</span>
      <span className="lc-tm-s">{words}</span>
    </>
  );
  return (
    <div className="lc-tk-work">
      <span>
        <I.carry size={13} />
        {nameOf(bots, ask.to)} started a session
      </span>
      {thread ? (
        <button type="button" className="l-focus" aria-label={`${task.title}: ${words}. Open its session`} onClick={() => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id: thread.id } }))}>
          {body}
        </button>
      ) : (
        <div>{body}</div>
      )}
    </div>
  );
}

function Hops({ asks, id, bots }: { asks: readonly BotAsk[]; id: string; bots: readonly Bot[] }) {
  const most = useEngine((e) => betweenMax(e.settings.botDefaults));
  return (
    <>
      <ol className="lc-tk-hops">
        {chainOf(asks, id).map((x) => (
          <li key={x.id}>
            <span className="lc-tk-who">
              <BotFace face={botById(bots, x.from)?.face} size={18} />
              <b>{nameOf(bots, x.from)}</b>
              <span className="lc-tk-to" role="img" aria-label="to">
                <I.back size={12} />
              </span>
              <BotFace face={botById(bots, x.to)?.face} size={18} />
              <b>{nameOf(bots, x.to)}</b>
            </span>
            <p>“{x.text}”</p>
          </li>
        ))}
      </ol>
      <p className="lc-tk-foot">
        {handOnWords(handOns(asks, id))}
        <br />
        If they go back and forth {most} times without you, they stop and ask you.
      </p>
    </>
  );
}
