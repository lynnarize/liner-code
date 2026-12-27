/*
  The cards of a bot's own chat, on the one card look: the sessions it started together (WorkCard), with the ask for a stronger
  model on the row that waits for it; its questions with lettered answers, a page each (QuestionCard); what its work waits on you for (WorkAsks); your main bot's two cards, the bots it
  suggested before bots made them at your word (ProposalCard; now MakeCard.tsx) and the projects it may work in (FoldersCard); and the quiet centred line of what came of one. A card
  that waits for you looks like any other (the owner, 2026-12-23: no orange edge on a bot's things): its question in full ink and
  answers to press say it, against grey once it is settled. What each button says is all it does. Only these presses do it: no
  agent can (engine/src/bot-main.ts).
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { Bot, BotPick, BotTask, Item, Thread } from "@contracts";
import { BOT_LIMITS, isOwnProject, pickWords, roleOf, strongerThan } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { EngineAway, getState, loadItems, rpc, RpcError, threadOf, useEngine, useItemsWhere } from "../engine";
import { NO_WORD } from "../ask-words";
import { isAskItem, type CardCall } from "../card-live-logic";
import { rowAskOf } from "../inbox-list";
import { tw } from "../lang.ts";
import { ColourMark } from "../colour-logos";
import { I, StateMark } from "../icons";
import { NotSent } from "../key-gate";
import { giveLetters, lettersOn } from "../letter-keys";
import { toolMarkOn } from "../model";
import * as os from "../os";
import { useFreshPress } from "../fresh-press";
import { useGlide } from "../glide";
import { MOTION } from "../motion";
import { Unfold, usePresence } from "../ui";
import { LoginAskCard } from "../VaultLogin";
import { PushedLine } from "./BotWork";
import { ComesWith } from "./ComesWith";
import { BotFace } from "./Face";
import { FoldsAway } from "./leaving";
import { answerFailed, answersFrom, askButtons, firstAnswers, firstPage, foldersAfter, foldersWith, goneNote, hasPick, leavePage, letterOf, madeNames, partialOf, pickedOf, pressOn, questionRows, SKIP_PAGE, strongerNote, workAskWords, workHead, workLine, writeOn, type Picked } from "./page-words";
import { PickChip } from "./PickChip";
import { serverName } from "./server-words";
import { copyNote, taskMark, workAsks } from "./words";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const open = (id: string) => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id } }));
type Of<K extends Item["kind"]> = Extract<Item, { kind: K }>;

/* ---------- The sessions it started ---------- */

export function WorkCard({ rows, bot }: { rows: Of<"work">[]; bot: Bot }) {
  const all = useEngine((s) => s.botTasks);
  const project = useEngine((s) => s.projects.find((p) => p.id === rows[0].projectId)?.name);
  const tasks = rows.map((r) => all.find((t) => t.id === r.taskId));
  const first = tasks.find((t) => t?.ask?.why === "first");
  const asks = tasks.some((t) => t?.ask);
  const fresh = useFreshPress(tasks.map((t) => t?.ask?.why ?? "").join());
  // Its first question stands alone: the work it is for shows once you answered.
  if (first?.ask) return <FirstPick key={first.id} task={first} ask={first.ask} bot={bot} />;
  return (
    <section {...fresh} className="lc-bk lc-bk-work" data-now={asks || undefined} aria-label={workHead(tasks)}>
      <div className="lc-bk-h">
        {asks ? <I.play size={13} /> : <I.carry size={13} />}
        <span>{workHead(tasks)}</span>
        <span className="lc-grow" />
        {project && <span className="lc-bk-p">{project}</span>}
      </div>
      {rows.map((r, i) => (
        <WorkLine key={r.id} it={r} task={tasks[i]} bot={bot} chips={asks} note={noteOf(tasks[i]) === noteOf(tasks[i - 1]) ? undefined : noteOf(tasks[i])} />
      ))}
    </section>
  );
}

/** What a piece of work's copy left out, while it still matters; the same words on the row above are said once. */
const noteOf = (t: BotTask | undefined) => (t && (t.state === "line" || t.state === "working") ? copyNote(t) : undefined);

/** One session of the card: its mark, title and tool, how it stands when there is more to say, and what only you can do about it. */
function WorkLine({ it, task, bot, chips, note }: { it: Of<"work">; task: BotTask | undefined; bot: Bot; /** The card asks about a model: each row says its own. */ chips: boolean; note?: string }) {
  const thread = useEngine((s) => (task?.threadId ? threadOf(s, task.threadId) : undefined));
  const providers = useEngine((s) => s.providers);
  const settings = useEngine((s) => s.settings);
  const [busy, setBusy] = useState(false);
  const ask = task?.ask && task.ask.why !== "first" ? task.ask : undefined;
  // The model the chip shows: what the bot asks for, until you pick another. The button says it, and it is all the press allows.
  const [pick, setPick] = useState<BotPick | undefined>();
  const want = pick ?? ask?.want;
  const title = task?.title ?? it.title;
  // Its session stayed on the computer the bot moved from: said so, rather than a row that opens nothing.
  const line = task?.on && !thread ? { text: `On ${task.on}` } : task ? workLine(task, thread) : { text: "Gone" };
  const answer = (o: { pick?: BotPick; always?: boolean }) => {
    if (!task) return;
    setBusy(true);
    void rpc("bots.answerModel", { taskId: task.id, ...o })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  const b = ask && want ? askButtons(ask, want, { name: bot.name, settings, providers }) : undefined;
  const ran = task?.pick?.agent ?? (task && !task.ask ? (thread?.agent ?? bot.agent) : undefined);
  // Waiting, for its turn or for your answer, it can still be called off.
  const out = task?.state === "line" && (
    <button type="button" className="lc-bk-out l-focus" disabled={busy} aria-label={`Take ${title} out`} title="It doesn’t start" onClick={() => (setBusy(true), void rpc("bots.stopTask", { taskId: task.id }).catch(fail).finally(() => setBusy(false)))}>
      Take it out
    </button>
  );
  const body = (
    <>
      <span className="lc-bk-k">
        <StateMark state={task ? (task.ask ? "needs" : taskMark(task, thread)) : "stopped"} size={14} />
      </span>
      <span className="lc-bk-t">{title}</span>
    </>
  );
  return (
    <div className="lc-bk-row">
      <div className="lc-bk-l">
        {thread ? (
          <button type="button" className="lc-bk-go l-focus" aria-label={`${title}${line ? `: ${line.text}` : ": working"}. Open its session`} onClick={() => open(thread.id)}>
            {body}
          </button>
        ) : (
          <span className="lc-bk-go">{body}</span>
        )}
        {ask && want ? (
          <PickChip label={`The model for ${title}`} value={want} lit onPick={setPick} />
        ) : ran?.startsWith("@") ? (
          <span className="lc-bk-m" title={`Runs on ${pickWords(task?.pick ?? { agent: ran }, providers)}`}>
            <ColourMark kind={toolMarkOn(ran.replace(/^@/, ""))} size={14} />
            {chips && task?.pick ? pickWords(task.pick, providers) : null}
          </span>
        ) : null}
      </div>
      {line && (
        <p className="lc-bk-s" data-tone={line.tone}>
          {line.text}
        </p>
      )}
      {note && <p className="lc-bk-s">{note}</p>}
      {b && want && (
        <>
          {ask!.why === "stronger" && (
            <p className="lc-bk-s">
              {strongerNote(want)}
              {b.always ? ` Always means ${bot.name} uses it for tricky jobs without asking.` : ""}
            </p>
          )}
          {ask!.why === "gone" && <p className="lc-bk-s">{goneNote(ask!, providers)}</p>}
          <div className="lc-bk-acts">
            <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy} onClick={() => answer({ pick: want })}>
              {b.yes}
            </button>
            {b.no && (
              <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => answer({})}>
                {b.no}
              </button>
            )}
            {b.always && (
              <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={busy} title={b.always.note} onClick={() => answer({ pick: want, always: true })}>
                {b.always.label}
              </button>
            )}
            <span className="lc-grow" />
            {out}
          </div>
        </>
      )}
      {task?.pushed && <PushedLine task={task} />}
      {!b && out}
    </div>
  );
}

/** The one question a new bot asks before its first session: which model its sessions use, kept from then on. */
function FirstPick({ task, ask, bot }: { task: BotTask; ask: NonNullable<BotTask["ask"]>; bot: Bot }) {
  const providers = useEngine((s) => s.providers);
  const settings = useEngine((s) => s.settings);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<BotPick | null>(null);
  const answers = firstAnswers(bot, ask, settings, providers);
  const [pressed, setPressed] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);
  const say = (pick: BotPick, label: string) => {
    setBusy(true);
    setPressed(label);
    void rpc("bots.answerModel", { taskId: task.id, pick })
      .catch((e: unknown) => (setPressed(null), fail(e)))
      .finally(() => setBusy(false));
  };
  return (
    <section ref={card} className="lc-bk lc-bk-q" data-letters="" data-now data-answered={pressed !== null || undefined} aria-label="Which model should my sessions use?" onKeyDown={byLetter}>
      <p className="lc-bk-ask">Which model should my sessions use?</p>
      {answers.map((a, i) => (
        <button key={a.label} type="button" className="lc-bk-opt l-focus" data-letter={letterOf(i)} data-picked={pressed === a.label || undefined} disabled={busy} aria-expanded={a.pick ? undefined : mine !== null} onClick={() => (a.pick ? say(a.pick, a.label) : setMine(mine ? null : ask.usual))}>
          <span className="lc-bk-ltr" aria-hidden>
            {letterOf(i)}
          </span>
          <span className="lc-bk-ol">{a.label}</span>
          {a.best && <span className="lc-bk-rec">Recommended</span>}
        </button>
      ))}
      <Unfold open={mine !== null}>
        {mine && (
          <div className="lc-bk-mine">
            <PickChip label="Its sessions' model" value={mine} align="start" onPick={setMine} />
            <span className="lc-grow" />
            <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy} onClick={() => say(mine, answers.find((a) => !a.pick)?.label ?? "")}>
              Use {pickWords(mine, providers)}
            </button>
          </div>
        )}
      </Unfold>
      <p className="lc-bk-n">{answers.some((a) => a.pick && strongerThan(a.pick, ask.usual, providers)) ? `${strongerNote(ask.usual)} ` : ""}You can change it later in my profile.</p>
      <div className="lc-bk-foot">
        <span className="lc-grow" />
        <button type="button" className="lc-btn l-focus" data-kind="ghost" disabled={busy} title={`“${task.title}” doesn't start`} onClick={() => (setBusy(true), void rpc("bots.stopTask", { taskId: task.id }).catch(fail).finally(() => setBusy(false)))}>
          Not now
        </button>
      </div>
      <FoldsAway of={card} />
    </section>
  );
}

/* ---------- Its question ---------- */

/** A row of a question: it folds away once another one was picked. The row you picked stays. */
const Answer = ({ stays, children }: { stays: boolean; children: ReactNode }) => (
  <div className="lc-bk-ans" data-open={stays || undefined}>
    <div className="lc-fold">
      <div>{children}</div>
    </div>
  </div>
);

/** Once the keyboard went to a card by itself (letter-focus.ts), a letter presses the answer it stands for, on the page that shows. A held one answers once. */
export const byLetter = (e: KeyboardEvent<HTMLElement>) => {
  const card = e.currentTarget;
  if (!lettersOn(e.currentTarget) || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || (e.target as HTMLElement).closest("input, textarea, [role=dialog]")) return;
  const b = (card.querySelector('.lc-bk-page[data-at="now"]') ?? card).querySelector<HTMLButtonElement | HTMLInputElement>(`:is(button, input)[data-letter="${CSS.escape(e.key.toUpperCase())}"]:not(:disabled)`);
  if (!b) return;
  e.preventDefault();
  // The last letter is your own answer's: it puts the caret there rather than answering, and the card keeps its letters for the page after.
  if (b instanceof HTMLInputElement) (b.focus(), giveLetters(card));
  else b.click();
};

/** The page a card was left on, so a chat you come back to finds it there. After a reload it is the first page with nothing said (page-words.ts firstPage). */
const leftOn = new Map<string, number>();
/** How long the row you pressed shows its mark before the next question takes its place. */
const BEAT = 180;
/** How long after your last letter your own words are kept with the card. */
const KEEP = 400;
/** The cards that ask now, each with a way to have what is on it kept at once. */
const keeping = new Map<string, () => Promise<unknown>>();
/** What the chat waits for before it sends anything while a card asks (BotChat's send): the engine answers the card with what it has of it, so the word you just typed there must be in. */
export const cardKept = (itemId: string): Promise<unknown> => keeping.get(itemId)?.() ?? Promise.resolve();

/**
  What it asks: one question, or up to four on one card, a page each (the owner's picture, 2026-12-23). A question that takes one
  answer is answered by the press; one that takes several has rows that turn on and off, and Done. The last row is always your own
  answer, and the box under the chat takes your words too (BotChat). Pages lie on one another, so the card is as high as the
  tallest and nothing under it moves as you go through them; what you picked so far is kept with the card (question.partial), and all
  of it goes back at the end. Settled, the question turns grey and only what you picked stays, the pages still there to read.
*/
export function QuestionCard({ it, threadId, away }: { it: Of<"question">; threadId: string; /** Its bot lives on another computer, and is answered there: here the card is only to read. */ away?: boolean }) {
  const n = it.questions.length;
  const many = n > 1;
  const asking = it.state === "asking" && !away;
  const [picks, setPicks] = useState<readonly Picked[]>(() => it.questions.map((q) => pickedOf(q, it.partial?.[q.question])));
  const [page, setPage] = useState(() => (asking ? Math.min(leftOn.get(it.id) ?? firstPage(it), n - 1) : 0));
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState("");
  // While it asks, and while the rows you didn't pick fold away.
  const life = usePresence(asking, MOTION.fold);
  const card = useRef<HTMLElement>(null);
  const shownAt = useRef(0);
  const turns = useRef<number>(undefined);
  const keeps = useRef<number>(undefined);
  const now = useRef(picks);
  // One after the other, so an older one never lands on a newer.
  const saved = useRef<Promise<unknown>>(Promise.resolve());
  const keep = () => {
    window.clearTimeout(keeps.current);
    keeps.current = undefined;
    const answers = partialOf(it.questions, now.current);
    return (saved.current = saved.current.then(() => rpc("question.partial", { threadId, itemId: it.id, answers })).catch(() => {}));
  };
  useEffect(() => {
    if (!asking) return;
    keeping.set(it.id, () => (keeps.current !== undefined ? keep() : saved.current));
    return () => void keeping.delete(it.id);
  }, [asking]);
  // The chat left in the middle of a word: what is typed so far is kept all the same.
  useEffect(() => () => (window.clearTimeout(turns.current), void (keeps.current !== undefined && keep())), []);
  const take = (p: Picked, at = page) => (now.current = now.current.map((x, i) => (i === at ? p : x)));
  /** Shows what is picked, and keeps it with the card: at once for a press, a moment after the last letter for words. */
  const show = (typing?: boolean) => {
    setPicks(now.current);
    setFailed("");
    window.clearTimeout(keeps.current);
    if (typing) keeps.current = window.setTimeout(keep, KEEP);
    else keep();
  };
  const inside = () => Boolean(card.current?.contains(document.activeElement));
  const sentHere = useRef(false);
  const send = () => {
    window.clearTimeout(keeps.current);
    keeps.current = undefined;
    sentHere.current = inside();
    setPicks(now.current);
    setSending(true);
    setFailed("");
    const answers = answersFrom(it.questions, now.current);
    void rpc("question.answer", { threadId, itemId: it.id, ...(answers ? { answers } : {}) })
      // Its foot says why, and its button sends the same again: turned down by the engine (its bot is paused), or held back for a key in your words (key-gate.ts).
      .catch((e: unknown) => (setSending(false), setFailed(answerFailed(e, e instanceof NotSent || (e instanceof RpcError && !(e instanceof EngineAway)))), keep()));
  };
  // Turned on again, the bot takes answers: what a press said while it was paused is over.
  const paused = useEngine((s) => Boolean(s.bots.find((b) => b.threadId === threadId)?.paused));
  useEffect(() => {
    if (!paused) setFailed("");
  }, [paused]);
  // What it was on is off while it sends: the keyboard goes to the button that tries again.
  useEffect(() => {
    if (failed && sentHere.current) card.current?.querySelector<HTMLElement>('[data-foot="next"]')?.focus({ preventScroll: true });
  }, [failed]);
  // Settled, here or from the box under the chat: nothing of the asking runs on.
  useEffect(() => {
    if (asking) return;
    window.clearTimeout(turns.current);
    window.clearTimeout(keeps.current);
    keeps.current = undefined;
    leftOn.delete(it.id);
    setSending(false);
    setFailed("");
  }, [asking]);
  // The keyboard goes along with the page: to its question when what it was on is out of sight, and with the card's letters if it had them.
  const had = useRef<{ letters: boolean } | null>(null);
  const go = (to: number) => {
    window.clearTimeout(turns.current);
    had.current = card.current && inside() ? { letters: lettersOn(card.current) } : null;
    if (asking) leftOn.set(it.id, to);
    setPage(to);
  };
  useLayoutEffect(() => {
    shownAt.current = Date.now();
    const was = had.current;
    had.current = null;
    const el = card.current;
    if (!was || !el) return;
    // Reading a settled card you stay on Back or Next, unless it has just gone off.
    const on = document.activeElement;
    if (!asking && on instanceof HTMLButtonElement && el.contains(on) && !on.disabled) return;
    el.querySelector<HTMLElement>('.lc-bk-page[data-at="now"] > .lc-bk-ask')?.focus({ preventScroll: true });
    if (was.letters) giveLetters(el);
  }, [page]);
  /** On from this page: to the next one, or off with all of them. */
  const on = () => (page === n - 1 ? send() : (show(), go(page + 1)));
  /** The second press of a double click was meant for the page before. */
  const second = (e: MouseEvent) => many && e.detail > 1 && Date.now() - shownAt.current < 500;
  const press = (label: string) => {
    window.clearTimeout(turns.current);
    const q = it.questions[page];
    take(pressOn(q, picks[page], label));
    if (q.multiSelect) return show();
    if (!many) return send();
    show();
    if (page === n - 1) return send();
    turns.current = window.setTimeout(() => go(page + 1), BEAT);
  };
  const next = () => (take(leavePage(picks[page])), on());
  const rows = questionRows(away && it.state === "asking" ? { ...it, state: "expired" } : it);
  const several = Boolean(it.questions[page].multiSelect);
  const some = hasPick(picks[page]);
  // One question that takes one answer needs no foot until there are words in its own row to send, or a press that didn't go through.
  const foot = many || (asking && (several || Boolean(picks[0].own.trim()) || failed !== ""));
  const answered = sending ? picks.some(hasPick) : life.mounted && it.state === "answered";
  return (
    <section ref={card} className="lc-bk lc-bk-q" data-letters="" data-now={asking || undefined} data-answered={answered || undefined} aria-label={it.questions[page].question} onKeyDown={asking ? byLetter : undefined}>
      <div className="lc-bk-pages">
        {it.questions.map((q, i) => (
          <QuestionPage
            key={q.question}
            q={q}
            row={rows[i]}
            at={i === page ? "now" : i < page ? "before" : "after"}
            pick={picks[i]}
            asking={asking}
            going={life.mounted}
            away={away}
            busy={sending || !asking}
            onPress={(e, label) => !second(e) && press(label)}
            onWrite={(own) => (window.clearTimeout(turns.current), take(writeOn(q, picks[i], own), i), show(true))}
            onEnter={() => hasPick(picks[i]) && next()}
          />
        ))}
      </div>
      <Unfold open={foot}>
        <Foot marks={`${asking} ${page} ${failed}`}>
          {failed ? (
            <span className="lc-bk-fail" role="alert">
              {failed}
            </span>
          ) : many ? (
            <>
              <span className="lc-bk-dots" aria-hidden>
                {it.questions.map((q, i) => (
                  <i key={q.question} data-on={i === page || undefined} />
                ))}
              </span>
              <span className="l-sr-only" role="status">
                Question {page + 1} of {n}
              </span>
            </>
          ) : null}
          <span className="lc-grow" />
          {many && (page > 0 || !asking) && (
            <button type="button" className="lc-btn l-focus" data-foot="back" data-kind="plain" disabled={sending || page === 0} onClick={() => go(page - 1)}>
              Back
            </button>
          )}
          {many && asking && (
            <button type="button" className="lc-btn l-focus" data-foot="skip" data-kind="ghost" disabled={sending} onClick={(e) => !second(e) && (take(SKIP_PAGE), on())}>
              Skip
            </button>
          )}
          {asking ? (
            <button type="button" className="lc-btn l-focus" data-foot="next" data-kind="ink" disabled={sending || (!many && !some)} onClick={(e) => !second(e) && next()}>
              {!many ? (several ? "Done" : "Submit") : page < n - 1 ? "Next" : "Done"}
            </button>
          ) : (
            many && (
              <button type="button" className="lc-btn l-focus" data-foot="next" data-kind="plain" disabled={page === n - 1} onClick={() => go(page + 1)}>
                Next
              </button>
            )
          )}
        </Foot>
      </Unfold>
    </section>
  );
}

/** One question of the card, with its answers. Only the page that shows can be reached or heard; the others keep their room. */
function QuestionPage({ q, row, at, pick, asking, going, away, busy, onPress, onWrite, onEnter }: { q: Of<"question">["questions"][number]; row: ReturnType<typeof questionRows>[number]; at: "before" | "now" | "after"; pick: Picked; asking: boolean; /** It asks, or its rows still fold away. */ going: boolean; away?: boolean; busy: boolean; onPress: (e: MouseEvent, label: string) => void; onWrite: (own: string) => void; onEnter: () => void }) {
  const stays = (label: string) => asking || row.options.some((o) => o.label === label);
  return (
    <div className="lc-bk-page" data-at={at} data-none={row.none} data-alone={row.said ? "" : undefined} role="group" aria-label={q.question} aria-hidden={at !== "now" || undefined} inert={at !== "now" || undefined}>
      <p className="lc-bk-ask" tabIndex={-1}>
        {q.question}
        {row.none && !away && <span className="l-sr-only"> Skipped</span>}
      </p>
      {q.multiSelect && going && (
        <Answer stays={asking}>
          <p className="lc-bk-n">Choose all that apply</p>
        </Answer>
      )}
      {going
        ? q.options.map((o, i) => {
            const on = asking && pick.on.includes(o.label);
            return (
              <Answer key={o.label} stays={stays(o.label)}>
                <button type="button" className="lc-bk-opt l-focus" data-letter={letterOf(i)} data-picked={on ? "" : !asking && !row.none && stays(o.label) ? "kept" : undefined} aria-pressed={q.multiSelect || on ? on : undefined} disabled={busy} title={o.description} onClick={(e) => onPress(e, o.label)}>
                  <span className="lc-bk-ltr" aria-hidden>
                    {letterOf(i)}
                  </span>
                  <span className="lc-bk-ol">{o.label}</span>
                  {on && q.multiSelect && <I.check size={16} />}
                </button>
              </Answer>
            );
          })
        : row.options.map((o) => <Kept key={o.label} {...o} label={tw(o.label)} none={row.none} />)}
      {row.own ? (
        <Kept {...row.own} />
      ) : (
        going && (
          <Answer stays={asking}>
            <OwnAnswer letter={letterOf(q.options.length)} question={q.question} busy={busy} text={pick.own} onWrite={onWrite} onEnter={onEnter} />
          </Answer>
        )
      )}
    </div>
  );
}

/** An answer of a settled card, only to read. */
const Kept = ({ label, letter, none }: { label: string; letter: string; none?: boolean }) => (
  <p className="lc-bk-opt">
    <span className="lc-bk-ltr" aria-hidden>
      {letter}
    </span>
    <span className="lc-bk-ol">
      {!none && <span className="l-sr-only">You picked </span>}
      {label}
    </span>
  </p>
);

/** The foot of a question's card. Its buttons go to their new places as one comes or goes. */
function Foot({ marks, children }: { marks: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useGlide(() => box.current, () => ({ pick: "[data-foot]", key: (e) => e.dataset.foot }), [marks]);
  return (
    <div ref={box} className="lc-bk-foot">
      {children}
    </div>
  );
}

/** Your own answer, the last row of a question: a line to type in with the next letter. Enter takes it, as the card's main button does. */
function OwnAnswer({ letter, question, busy, text, onWrite, onEnter }: { letter: string; question: string; busy: boolean; text: string; onWrite: (text: string) => void; onEnter: () => void }) {
  return (
    <label className="lc-bk-opt lc-bk-own" data-picked={text.trim() ? "" : undefined}>
      <span className="lc-bk-ltr" aria-hidden>
        {letter}
      </span>
      <input
        className="lc-bk-own-in"
        data-letter={letter}
        value={text}
        maxLength={500}
        disabled={busy}
        placeholder="Something else"
        aria-label={`Your own answer to: ${question}`}
        onChange={(e) => onWrite(e.target.value)}
        onKeyDown={(e) => {
          // The Enter that confirms an IME composition is not the end of the answer.
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === "Enter") (e.preventDefault(), onEnter());
          else if (e.key === "Escape" && text) (e.preventDefault(), e.stopPropagation(), onWrite(""));
        }}
      />
    </label>
  );
}

/* ---------- What its work asks ---------- */

/**
  Its sessions that wait on you, asked here as well, at the chat's end: the answers are the session's own, sent as its own buttons
  send them, so nothing here allows more than a plain yes there does. What would run is one press away, whole, and is open by
  itself where it can't be undone. Anything one press can't answer opens its session.
*/
export function WorkAsks({ bot }: { bot: Bot }) {
  const tasks = useEngine((s) => s.botTasks);
  const threads = useEngine((s) => s.threads);
  const list = useMemo(() => workAsks(bot, tasks, threads), [bot, tasks, threads]);
  return (
    <>
      {list.map(({ task, thread }) => (
        <WorkAsk key={task.id} bot={bot} task={task} thread={thread} />
      ))}
    </>
  );
}

const sendCall = (c: CardCall) => (c.method === "approval.answer" ? rpc("approval.answer", c.params) : c.method === "question.answer" ? rpc("question.answer", c.params) : rpc("proposal.answer", c.params));

function WorkAsk({ bot, task, thread }: { bot: Bot; task: BotTask; thread: Thread }) {
  const items = useItemsWhere(thread.id, isAskItem);
  useEffect(() => {
    if (!getState().items[thread.id]) void loadItems(thread.id).catch(() => {});
  }, [thread.id]);
  const ask = useMemo(() => rowAskOf(thread, items), [thread, items]);
  const card = useRef<HTMLElement>(null);
  const [sent, setSent] = useState<{ item: string; label: string } | null>(null);
  const [seen, setSeen] = useState<{ id: string; open: boolean } | null>(null);
  const fresh = useFreshPress(ask?.itemId ?? "");
  if (!ask) return null;
  // A sign-in is its own card here too (board SVaultLogin): which login, for which site, and Fill, the only press that gives a yes.
  const it = items.find((x) => x.id === ask.itemId);
  if (it?.kind === "approval" && it.login)
    return (
      <div className="lc-bk lc-bk-login" data-now>
        <LoginAskCard key={it.id} threadId={thread.id} it={it} login={it.login} who={bot.name} />
        <FoldsAway />
      </div>
    );
  const words = workAskWords(task.title, ask, thread.asking?.text);
  const shown = seen?.id === ask.itemId ? seen.open : Boolean(ask.high);
  const busy = sent?.item === ask.itemId;
  const press = ({ label, call }: { label: string; call: CardCall }) => {
    setSent({ item: ask.itemId, label });
    void sendCall(call).catch((e: unknown) => (setSent(null), fail(e)));
  };
  // A no is there whatever the ask is; a yes only where the row could show all of it (inbox-list.ts).
  const no: CardCall = { method: "approval.answer", params: { threadId: thread.id, itemId: ask.itemId, allow: false } };
  const answers = ask.kind === "approval" ? [...ask.choices, { label: NO_WORD, call: no }] : ask.choices;
  const more = ask.command !== undefined || ask.facts.length > 0 || Boolean(ask.why);
  return (
    <section ref={card} {...fresh} className="lc-bk lc-bk-q lc-bk-asks" data-letters="" data-now data-answered={busy || undefined} aria-label={words.question} onKeyDown={byLetter}>
      <p className="lc-bk-ask">{words.question}</p>
      {ask.says && <p className="lc-bk-n">It says: {ask.says}</p>}
      {answers.map((a, i) => (
        <button key={a.label} type="button" className="lc-bk-opt l-focus" data-letter={letterOf(i)} data-picked={(busy && sent?.label === a.label) || undefined} disabled={busy} onClick={() => press(a)}>
          <span className="lc-bk-ltr" aria-hidden>
            {letterOf(i)}
          </span>
          <span className="lc-bk-ol">{a.label}</span>
        </button>
      ))}
      {/* By its ask, so the next one's is drawn as it stands and not folded into this one's place. */}
      <Unfold key={ask.itemId} open={Boolean(words.see && more && shown)}>
        <div className="lc-bk-runs" id={`runs-${ask.itemId}`}>
          {ask.command !== undefined && (
            <pre className="lc-mono" tabIndex={0} aria-label="The command">
              {ask.command}
            </pre>
          )}
          {ask.facts.map((f) => (
            <p key={f.label} className="lc-bk-n">
              {f.label}: <span className="lc-mono">{f.value}</span>
            </p>
          ))}
          {ask.why && (
            <p className="lc-bk-n" data-tone={ask.high ? "warn" : undefined}>
              {ask.why}
            </p>
          )}
        </div>
      </Unfold>
      <div className="lc-bk-see">
        {words.see && more && (
          <button type="button" className="lc-bk-link l-focus" aria-expanded={shown} aria-controls={shown ? `runs-${ask.itemId}` : undefined} onClick={() => setSeen({ id: ask.itemId, open: !shown })}>
            {words.see}
            <I.chevR size={11} />
          </button>
        )}
        <span className="lc-grow" />
        <button type="button" className="lc-bk-link l-focus" onClick={() => open(thread.id)}>
          Open its session
        </button>
      </div>
      <FoldsAway of={card} />
    </section>
  );
}

/* ---------- The bots your main bot suggested, in a chat from before bot_make (MakeCard.tsx) ---------- */

export function ProposalCard({ it, threadId, bot }: { it: Of<"botproposal">; threadId: string; bot: Bot }) {
  const bots = useEngine((s) => s.bots);
  const providers = useEngine((s) => s.providers);
  const [out, setOut] = useState<Set<number>>(() => new Set());
  const [models, setModels] = useState<Record<number, BotPick>>({});
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLElement>(null);
  // Answered while it shows, the line that says so comes in as the card goes.
  const [asked] = useState(it.state !== "declined" && it.state !== "made");
  if (it.state === "declined") return <p className="lc-bk-line" data-came={asked || undefined}>Not now to {it.drafts.map((d) => d.name).join(", ")}</p>;
  if (it.state === "made") {
    return (
      <p className="lc-bk-line" data-came={asked || undefined}>
        <span>Made</span>
        {madeNames(it, bots).map(({ id, name, bot: b }) =>
          !b || b.retired ? (
            <span key={id}>{name}</span>
          ) : (
            <button key={id} type="button" className="lc-bk-who l-focus" aria-label={`Open ${name}'s chat`} onClick={() => open(b.threadId)}>
              <BotFace face={b.face} who={id} size={16} />
              {name}
            </button>
          ),
        )}
      </p>
    );
  }
  const make = it.drafts.map((_, at) => at).filter((at) => !out.has(at));
  const go = (rows: { at: number; pick?: BotPick }[]) => {
    setBusy(true);
    void rpc("bots.answerProposal", { threadId, item: it.id, make: rows })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  const flip = (at: number) => setOut((was) => (was.has(at) ? new Set([...was].filter((x) => x !== at)) : new Set([...was, at])));
  return (
    <section ref={card} className="lc-bk lc-bk-team" data-now aria-label={`${bot.name} suggests ${it.drafts.length === 1 ? "a bot" : `${it.drafts.length} bots`}`}>
      <div className="lc-bk-h">
        <I.agents size={13} />
        <span>
          {bot.name} suggests {it.drafts.length === 1 ? "a bot" : `${it.drafts.length} bots`}
        </span>
      </div>
      {it.drafts.map((d, at) => {
        const off = out.has(at);
        const role = roleOf(d.role);
        const pick: BotPick = models[at] ?? { agent: d.agent, ...(d.effort ? { effort: d.effort } : {}) };
        return (
          <div key={d.name} className="lc-bk-draft" data-out={off || undefined}>
            <BotFace face={d.face} size={32} />
            <div className="lc-bk-dt">
              <div className="lc-bk-dh">
                <b>{d.name}</b>
                <span className="lc-grow" />
                {!off && <PickChip label={`${d.name}'s model`} value={pick} onPick={(p) => setModels((m) => ({ ...m, [at]: p }))} />}
                {it.drafts.length > 1 && (
                  <button type="button" className="lc-ib l-focus" aria-label={off ? `Bring ${d.name} back` : `Leave ${d.name} out`} title={off ? "Bring it back" : "Leave it out"} onClick={() => flip(at)}>
                    {off ? <I.undo size={16} /> : <I.close size={16} />}
                  </button>
                )}
              </div>
              {/* The job whole, as it is all the new bot is told: nothing it will do is hidden behind a cut. */}
              <p className="lc-bk-job">{d.job}</p>
              {/* Its skills are told to it too, so they can be read here before Make. */}
              {role && !off && <ComesWith role={role} />}
              <p className="lc-bk-n">
                {BOT_LIMITS[d.limit].name}
                {strongerThan({ agent: pick.agent }, { agent: bot.agent }, providers) ? `. A stronger model than ${bot.name}’s` : ""}
              </p>
            </div>
          </div>
        );
      })}
      <p className="lc-bk-s">Nothing is made until you press Make. A bot you make then says hello in its own chat.</p>
      <div className="lc-bk-acts">
        <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="sm" disabled={busy || !make.length} onClick={() => go(make.map((at) => ({ at, ...(models[at] ? { pick: models[at] } : {}) })))}>
          {make.length === 1 ? `Make ${it.drafts[make[0]].name}` : `Make ${make.length} bots`}
        </button>
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => go([])}>
          Not now
        </button>
      </div>
      <FoldsAway of={card} />
    </section>
  );
}

/* ---------- The projects your main bot may work in ---------- */

/** Your projects, each a pill to tick. A press counts at once, and only for this bot. `old`: a newer card is in the chat, so this is one line. */
export function FoldersCard({ bot, old }: { bot: Bot; old?: boolean }) {
  const all = useEngine((s) => s.projects);
  // In a server's window these are the server's folders.
  const server = useEngine((s) => serverName(s));
  const [busy, setBusy] = useState(false);
  const mine = all.filter((p) => isOwnProject(p) && !p.missing);
  const ids = mine.map((p) => p.id);
  const may = (id: string) => !bot.folders || bot.folders.includes(id);
  const n = ids.filter(may).length;
  if (old) return <p className="lc-bk-line">Asked which projects it may look at</p>;
  const save = (folders: string[]) => {
    setBusy(true);
    return rpc("bots.update", { id: bot.id, folders }).finally(() => setBusy(false));
  };
  const add = async () => {
    const path = await bridge.pickFolder();
    if (!path) return;
    const p = await rpc("project.add", { path });
    const next = foldersWith(bot.folders, p.id);
    if (next) await save(next);
  };
  return (
    <section className="lc-bk lc-bk-folders" aria-label={`Projects ${bot.name} may work in`}>
      <div className="lc-bk-fh">
        <span className="lc-bk-fi">
          <I.folderOpen size={20} />
        </span>
        <span className="lc-bk-ft">
          <b>Projects</b>
          <span>{n === ids.length ? `${n} ${n === 1 ? "folder" : "folders"}` : `${n} of ${ids.length} folders`} on {server ?? os.here}</span>
        </span>
        <span className="lc-grow" />
        <button type="button" className="lc-bk-mg l-focus" onClick={() => window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "projects" }))}>
          Manage
        </button>
      </div>
      <div className="lc-bk-pills">
        {mine.map((p) => (
          <button key={p.id} type="button" className="lc-bk-cp l-focus" aria-pressed={may(p.id)} disabled={busy} title={may(p.id) ? `${bot.name} may start work here. Press to stop that` : `${bot.name} starts nothing here. Press to let it`} onClick={() => void save(foldersAfter(ids, bot.folders, p.id, !may(p.id))).catch(fail)}>
            {p.name}
            {may(p.id) && <I.check size={12} />}
          </button>
        ))}
        <button type="button" className="lc-bk-cp lc-bk-add l-focus" disabled={busy} onClick={() => void add().catch(fail)}>
          <I.plus size={12} />
          Add a folder
        </button>
      </div>
    </section>
  );
}
