/*
  What went between bots, in a bot's own chat (item `botline`): "Messaged Keel" and "Message from Keel", each a centred line with
  the bot's face that opens what was said beside the chat (Chain.tsx), and quiet notes. A plan's briefs are one line naming all it
  went to, and what comes back from another bot's part is a line too ("Message from Pilot"), whose report opens under it.
  TalkBar is the one place with Stop, and Go on, for messages between bots when no plan's card has them.
*/
import { useRef, useState } from "react";
import type { Bot, Item } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { ColourMark } from "../colour-logos";
import { Unfold } from "../ui";
import { ResultCard } from "./ChatItems";
import { openTalk, useTalk } from "./Chain";
import { BotFace, helperMark } from "./Face";
import { joinNames } from "./groups";
import { FoldsAway } from "./leaving";
import { Newest } from "./Opening";
import { chainOthers, goingPlan, heldNote, sentState, talking, waitingFor } from "./plan-words";
import { botById } from "./words";
import "./team.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));

type Line = Extract<Item, { kind: "botline" }>;

/** Faces, then names: "[..] Pilot, Keel and Quill". */
function Who({ ids }: { ids: readonly string[] }) {
  const bots = useEngine((s) => s.bots);
  const list = ids.map((id) => botById(bots, id));
  return (
    <>
      {list.map((b, i) => (
        <BotFace key={ids[i]} face={b?.face} size={16} />
      ))}
      <b>{joinNames(list.map((b) => b?.name ?? "A bot you deleted"))}</b>
    </>
  );
}

export function BotLine({ it, botId }: { it: Line; /** The bot whose chat this is. */ botId: string }) {
  const asks = useEngine((s) => s.botAsks);
  const ask = it.askId ? asks.find((a) => a.id === it.askId) : undefined;
  const to = useEngine((s) => botById(s.bots, it.bots?.[0]));
  const held = useEngine((s) => Boolean(ask?.origin && s.botTalks.find((t) => t.botId === ask.origin)?.heldBy));
  const talk = useTalk(botId);
  // The one line with no words of its own: the last in the chat that stands in for its page there (always-words.ts withArrival).
  if (it.what === "note")
    return it.text === undefined ? (
      <Newest />
    ) : (
      <p className="lc-tm-line" data-tone={it.tone}>
        {it.text}
      </p>
    );
  const ids = it.bots ?? [];
  // The answer to a message other bots were asked for too: who sorted it out, opening the whole chain.
  const others = it.what === "got" && ask?.from === botId ? chainOthers(asks, ask.id, botId) : [];
  const chain = others.length > 1;
  const state = it.what === "sent" && it.askId ? sentState(ask, to, held) : "";
  const body = chain ? (
    <>
      <Who ids={others} />
      <span>talked it over</span>
    </>
  ) : (
    <>
      <span>{it.what === "sent" ? "Messaged" : "Message from"}</span>
      <Who ids={ids} />
      {state && <span className="lc-tm-ls">{state}</span>}
    </>
  );
  // The briefs a plan's Start sent: the card over it has them.
  if (!it.askId) return <p className="lc-tm-line">{body}</p>;
  const on = talk?.askId === it.askId && talk.line === it.id;
  return (
    <p className="lc-tm-line">
      <button type="button" className="lc-tm-lb l-focus" aria-expanded={on} aria-controls={on ? "lc-talk" : undefined} onClick={(e) => openTalk(on ? null : { botId, askId: it.askId!, line: it.id, chain, from: e.currentTarget })}>
        {body}
        <I.chevR size={11} />
      </button>
    </p>
  );
}

/** What came back: a plan's part another bot did is a line that opens its report; anything else is the card it always was. */
export function CameBack({ it, bot }: { it: Extract<Item, { kind: "result" }>; bot: Bot }) {
  const botId = bot.id;
  const task = useEngine((s) => s.botTasks.find((t) => t.id === it.taskId));
  const doer = useEngine((s) => botById(s.bots, task?.botId));
  const lead = useEngine((s) => botById(s.bots, botId));
  const [open, setOpen] = useState(false);
  if (!task?.planIn || (task.botId === botId && !task.helper)) return <ResultCard it={it} bot={bot} />;
  // Only a piece that ended by itself said something: one that failed, was stopped or went is told as that, never as a message from its bot.
  const ended = it.state === "done" ? "" : it.state === "failed" ? "failed" : it.state === "stopped" ? "was stopped" : "is gone: its session was deleted";
  const name = task.helper ? "the helper" : (doer?.name ?? "a bot you deleted");
  return (
    <div className="lc-tm-back">
      <p className="lc-tm-line">
        <button type="button" className="lc-tm-lb l-focus" aria-expanded={open} title={it.title} onClick={() => setOpen(!open)}>
          {!ended && <span>Message from</span>}
          {task.helper ? <ColourMark kind={helperMark(lead)} size={14} /> : <BotFace face={doer?.face} size={16} />}
          <b>{ended ? `${name.replace(/^[a-z]/, (c) => c.toUpperCase())}'s part` : name}</b>
          {ended && (
            <span className="lc-tm-end" data-tone={it.state === "failed" || it.state === "gone" ? "warn" : undefined}>
              {ended}
            </span>
          )}
          <I.chevR size={11} data-open={open || undefined} />
        </button>
      </p>
      <Unfold open={open}>
        <ResultCard it={it} />
      </Unfold>
    </div>
  );
}

/** Over the box: whom it waits for, with Stop; or that it is stopped, with Go on. Nothing while a plan's card has them. */
export function TalkBar({ botId }: { botId: string }) {
  const asks = useEngine((s) => s.botAsks);
  const bots = useEngine((s) => s.bots);
  const plan = useEngine((s) => goingPlan(botId, s.botPlans));
  const talk = useEngine((s) => s.botTalks.find((t) => t.botId === botId));
  const work = useEngine((s) => s.botTasks.some((t) => t.held && t.chain?.origin === botId));
  const [busy, setBusy] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const held = talk?.heldBy;
  const out = talking(botId, asks).length > 0;
  if (plan || botById(bots, botId)?.lives || (!held && !out)) return null;
  const press = () => {
    setBusy(true);
    void rpc(held ? "bots.talk.goOn" : "bots.talk.stop", { id: botId })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  return (
    <section ref={bar} className="lc-tm-bar" aria-label="Messages between bots">
      <span role="status">{held ? heldNote(talk) || (out || work ? "Stopped. What bots were saying to each other waits." : "Bots don't write to each other from here until you go on.") : `Waiting for ${waitingFor(botId, asks, bots) || "an answer"}`}</span>
      <button type="button" className="lc-btn l-focus" data-kind={held ? "ink" : "plain"} data-size="sm" disabled={busy} onClick={press}>
        {held ? "Go on" : "Stop"}
      </button>
      <FoldsAway of={bar} />
    </section>
  );
}
