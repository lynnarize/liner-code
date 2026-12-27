/*
  The bots another one makes at your word (bot_make), as one card in its chat, in the look of a bot's question: who they are, each with its
  whole About a press away, and what they should think with, in lettered rows (make-bots.ts). Nothing is made before a row is pressed, and
  that press makes them all there and then on that model, with no other question. Another model opens the app's own picker on the last
  row, and what was picked there goes with the button at the foot, so its effort can be picked too. Where they can't be made (a name taken
  meanwhile, a tool that went) the foot says why and the card goes on asking. The bot may change an open card, so what is on it is read
  anew each time. Answered, it is one quiet line that opens the new bots' chats; the page stays on this one.
*/
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import type { Bot, BotPick, Item } from "@contracts";
import { BOT_LIMITS, ownPick, roleOf, runsBots, toolWord } from "@contracts";
import { ColourMark } from "../colour-logos";
import { rpc, useEngine } from "../engine";
import { dropSecond } from "../ask-text";
import { useFreshPress } from "../fresh-press";
import { I } from "../icons";
import { giveLetters, lettersOn } from "../letter-keys";
import { andList } from "../list-words.ts";
import { effortsFor, levelName, levelWord, markOf, modelLabel } from "../model";
import { ModelPicker } from "../Models";
import { pickCloses, pickSends } from "../picker";
import { Pop, Unfold } from "../ui";
import { byLetter } from "./BotCards";
import { ComesWith } from "./ComesWith";
import { BotFace } from "./Face";
import { markColour } from "./faces";
import { FoldsAway } from "./leaving";
import { madeNow, modelRows } from "./make-bots";
import { letterOf, pickSaid } from "./page-words";

const open = (id: string) => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id } }));
const refOf = (p: BotPick) => p.agent.replace(/^@/, "");
/** A pick as one word: which row it is, whatever letter that row has now. */
const said = (p: BotPick) => `${p.agent} ${p.effort ?? ""}`;
/** And the button that uses a model of your own, which can be the same as a row's. */
const OWN = "@";
type Make = Extract<Item, { kind: "botmake" }>;

export function MakeCard({ it, threadId, bot, again, away }: { it: Make; threadId: string; /** The bot that makes them, whose chat this is. */ bot: Bot; /** A later card has the bots of this dropped one (make-bots.ts putAgain). */ again?: boolean; /** It lives on another computer, and is answered there: here the card is only to read. */ away?: boolean }) {
  const bots = useEngine((s) => s.bots);
  const providers = useEngine((s) => s.providers);
  // Answered while it shows, the line that says so comes in as the card goes.
  const [asked] = useState(it.state === "asking");
  if (it.state === "dropped" && again) return null;
  if (it.state === "dropped") return <p className="lc-bk-line" data-came={asked || undefined}>Not now to {it.drafts.map((d) => d.name).join(", ")}</p>;
  if (it.state === "made")
    return (
      <p className="lc-bk-line" data-came={asked || undefined}>
        <span>Made</span>
        {madeNow(it.made ?? [], bots).map(({ id, name, bot: b }) =>
          b ? (
            <button key={id} type="button" className="lc-bk-who l-focus" data-tint="" style={{ "--lc-who": markColour(b.face.tint) } as CSSProperties} aria-label={`Open ${name}'s chat`} onClick={() => open(b.threadId)}>
              <BotFace face={b.face} who={id} size={16} />
              {name}
            </button>
          ) : (
            <span key={id}>{name}</span>
          ),
        )}
        {it.pick && <span>{pickSaid(it.pick, providers)}</span>}
      </p>
    );
  return <Asks it={it} threadId={threadId} bot={bot} away={away} />;
}

function Asks({ it, threadId, bot, away }: { it: Make; threadId: string; bot: Bot; away?: boolean }) {
  const providers = useEngine((s) => s.providers);
  const keys = useEngine((s) => s.keys);
  // What was pressed, while the engine answers: a row by its pick, OWN the button of a model of your own, "" Not now.
  const [pressed, setPressed] = useState<string | null>(null);
  const [mine, setMine] = useState<BotPick | null>(null);
  const [failed, setFailed] = useState("");
  const card = useRef<HTMLElement>(null);
  const now = JSON.stringify([it.id, it.drafts.map((d) => [d.name, d.job])]);
  const rows = modelRows({ suggested: it.suggested, maker: ownPick(bot), providers, keys });
  // A press here makes bots, which cost a turn each: one meant for what stood in this place before isn't it, nor one for the bots that
  // were on the card until this moment, nor for the model a row had until a tool came or went.
  const fresh = useFreshPress(JSON.stringify([now, rows.map((r) => said(r.pick))]));
  useEffect(() => setFailed(""), [now]);
  // What was pressed with the keyboard on the card is off while it sends: turned down, it has the keyboard again, and the card its letters.
  const from = useRef<{ el: HTMLButtonElement; letters: boolean } | null>(null);
  useEffect(() => {
    const was = from.current;
    const at = document.activeElement;
    if (!failed || !was) return;
    from.current = null;
    if (at && at !== document.body && !card.current?.contains(at)) return;
    (was.el.isConnected && !was.el.disabled ? was.el : card.current?.querySelector<HTMLElement>("button[data-letter]:not(:disabled)"))?.focus({ preventScroll: true });
    if (was.letters && card.current) giveLetters(card.current);
  }, [failed]);
  const last = letterOf(rows.length);
  const question = `What should ${andList(it.drafts.map((d) => d.name))} think with?`;
  const busy = pressed !== null || Boolean(away);
  const answer = (e: MouseEvent<HTMLButtonElement>, what: string, pick?: BotPick) => {
    // The second click of a double one was for the card that stood here a moment ago, or for this row's first.
    if (e.detail > 1) return;
    from.current = card.current?.contains(document.activeElement) ? { el: e.currentTarget, letters: lettersOn(card.current) } : null;
    dropSecond();
    setPressed(what);
    setFailed("");
    void rpc("bots.pickModel", { threadId, item: it.id, ...(it.rev ? { rev: it.rev } : {}), ...(pick ? { pick } : {}) }).catch((e: unknown) => (setPressed(null), setFailed(e instanceof Error ? e.message : String(e))));
  };
  return (
    <section ref={card} {...fresh} className="lc-bk lc-bk-q lc-bk-make" data-letters="" data-now data-answered={(pressed !== null && pressed !== "") || undefined} aria-label={question} onKeyDown={byLetter}>
      {it.drafts.map((d) => (
        <Draft key={d.name} d={d} />
      ))}
      <p className="lc-bk-ask">{question}</p>
      {rows.map(({ pick, same }, i) => (
        <button key={said(pick)} type="button" className="lc-bk-opt l-focus" data-letter={letterOf(i)} data-picked={pressed === said(pick) || undefined} disabled={busy} onClick={(e) => answer(e, said(pick), pick)}>
          <span className="lc-bk-ltr" aria-hidden>
            {letterOf(i)}
          </span>
          <Model pick={pick} />
          <span className="lc-bk-on">{same ? `Same as ${bot.name}` : toolWord(pick, providers)}</span>
        </button>
      ))}
      <Pop
        label={mine ? `Another model: ${pickSaid(mine, providers)}. Change it` : "Another model"}
        bare
        align="end"
        disabled={busy}
        triggerClass="lc-bk-opt"
        triggerAttrs={{ "data-letter": last, "data-picked": pressed === OWN || (pressed === null && mine !== null) || undefined }}
        trigger={
          <>
            <span className="lc-bk-ltr" aria-hidden>
              {last}
            </span>
            {mine ? <Model pick={mine} /> : <span className="lc-bk-ol">Another model</span>}
            {mine && <span className="lc-bk-on">{toolWord(mine, providers)}</span>}
            <I.chevD size={12} className="lc-bk-ch" />
          </>
        }
      >
        {(close) => (
          <ModelPicker
            value={mine ? refOf(mine) : undefined}
            only={runsBots}
            autoFocus
            side="foot"
            onClose={close}
            effort={{ of: (r) => (mine?.effort && r === refOf(mine) ? mine.effort : ""), held: (r) => Boolean(mine?.effort) && r === refOf(mine!), pick: (r, id) => setMine({ agent: `@${r}`, ...(id ? { effort: id } : {}) }) }}
            onPick={(r, how) => (pickSends(how) && r !== (mine && refOf(mine)) && setMine({ agent: `@${r}` }), pickCloses(how) && close())}
          />
        )}
      </Pop>
      {!away && (
        <div className="lc-bk-foot">
          {failed && (
            <span className="lc-bk-fail" role="alert">
              {failed}
            </span>
          )}
          <span className="lc-grow" />
          <button type="button" className="lc-btn l-focus" data-kind="ghost" disabled={busy} onClick={(e) => answer(e, "")}>
            Not now
          </button>
          {mine && (
            <button type="button" className="lc-btn l-focus" data-kind="ink" disabled={busy} onClick={(e) => answer(e, OWN, mine)}>
              Use {pickSaid(mine, providers)}
            </button>
          )}
        </div>
      )}
      <FoldsAway of={card} />
    </section>
  );
}

/** One bot being made: its face, its name, and the whole of what it will be told, to read before a model is picked. */
function Draft({ d }: { d: Make["drafts"][number] }) {
  const [about, setAbout] = useState(false);
  const role = roleOf(d.role);
  return (
    <div className="lc-bk-new">
      <div className="lc-bk-nh">
        <BotFace face={d.face} size={32} />
        <b>{d.name}</b>
        <button type="button" className="lc-bk-link l-focus" aria-expanded={about} aria-label={`Its About: ${d.name}`} onClick={() => setAbout(!about)}>
          Its About
          <I.chevR size={11} />
        </button>
      </div>
      <Unfold open={about}>
        <div className="lc-bk-ab">
          <p className="lc-bk-job">{d.job}</p>
          {role && <ComesWith role={role} />}
          {d.limit === "reads" && <p className="lc-bk-n">{BOT_LIMITS.reads.name}</p>}
        </div>
      </Unfold>
    </div>
  );
}

/** A model on a row: its maker's mark in colour, its short name, and in grey the effort, where one goes with it. */
function Model({ pick }: { pick: BotPick }) {
  const providers = useEngine((s) => s.providers);
  const ref = refOf(pick);
  const level = pick.effort ? effortsFor(ref, providers).list.find((e) => e.id === pick.effort) : undefined;
  return (
    <span className="lc-bk-ol lc-bk-mo">
      <ColourMark kind={markOf(ref)} size={16} />
      {modelLabel(ref, providers)}
      {pick.effort && <span className="lc-pc-e">{level ? levelName(level.label) : levelWord(pick.effort)}</span>}
    </span>
  );
}
