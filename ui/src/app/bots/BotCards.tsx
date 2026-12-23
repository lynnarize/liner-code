/*
  The cards of a bot's own chat, on the one card look: the sessions it started together (WorkCard), with the ask for a stronger
  model on the row that waits for it; a question with lettered answers (QuestionCard); what its work waits on you for (WorkAsks); your main bot's two cards, the bots it
  suggests (ProposalCard) and the projects it may work in (FoldersCard); and the quiet centred line of what came of one. A card
  that waits for you has an amber edge, and what each button says is all it does. Only these presses do it: no agent can
  (engine/src/bot-main.ts).
*/
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Bot, BotPick, BotTask, Item, Thread } from "@contracts";
import { BOT_LIMITS, isOwnProject, pickWords, strongerThan } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { bridge } from "../bridge";
import { getState, loadItems, rpc, threadOf, useEngine, useItemsWhere } from "../engine";
import { NO_WORD } from "../ask-words";
import { isAskItem, type CardCall } from "../card-live-logic";
import { rowAskOf } from "../inbox-list";
import { ColourMark } from "../colour-logos";
import { I, StateMark } from "../icons";
import { lettersOn } from "../letter-keys";
import { toolMarkOn } from "../model";
import * as os from "../os";
import { useFreshPress } from "../fresh-press";
import { useGlide } from "../glide";
import { MOTION } from "../motion";
import { Unfold, usePresence } from "../ui";
import { LoginAskCard } from "../VaultLogin";
import { PushedLine } from "./BotWork";
import { BotFace } from "./Face";
import { FoldsAway } from "./leaving";
import { askButtons, firstAnswers, foldersAfter, foldersWith, letterOf, goneNote, questionRows, strongerNote, workAskWords, workHead, workLine } from "./page-words";
import { PickChip } from "./PickChip";
import { serverName } from "./server-words";
import { botById, copyNote, taskMark, workAsks } from "./words";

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
      <p className="lc-bk-n">{answers.some((a) => a.label.includes("stronger")) ? `${strongerNote(ask.usual)} ` : ""}You can change it later in my profile.</p>
      <button type="button" className="lc-bk-skip l-focus" disabled={busy} title={`“${task.title}” doesn't start`} onClick={() => (setBusy(true), void rpc("bots.stopTask", { taskId: task.id }).catch(fail).finally(() => setBusy(false)))}>
        Not now
      </button>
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

/** Once the keyboard went to a card by itself (letter-focus.ts), a letter presses the answer it stands for. A held one answers once. */
const byLetter = (e: KeyboardEvent<HTMLElement>) => {
  if (!lettersOn(e.currentTarget) || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || (e.target as HTMLElement).closest("input, textarea, [role=dialog]")) return;
  const b = e.currentTarget.querySelector<HTMLButtonElement | HTMLInputElement>(`:is(button, input)[data-letter="${CSS.escape(e.key.toUpperCase())}"]:not(:disabled)`);
  // The last letter is your own answer's: it puts the caret there rather than answering.
  if (b) (e.preventDefault(), b instanceof HTMLInputElement ? b.focus() : b.click());
};

/**
  A question it asks. One: its answers in rows with their letters. Two on one card: each with its answers as pills, sent together
  once both have one. The last answer is always your own, typed in its row (the owner's ask, 2026-12-23); the box under the chat takes
  your own words too (BotChat). Answered, only what you picked stays: the row you press is marked at once, and once the engine has it
  the others fold away under it. One that was answered before the chat opened is drawn with that row alone.
*/
export function QuestionCard({ it, threadId }: { it: Of<"question">; threadId: string }) {
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const asking = it.state === "asking";
  const rows = questionRows(it);
  // The row that was pressed, before the engine has said yes: an option's words, or your own.
  const [pressed, setPressed] = useState<string | null>(null);
  // While it asks, and while the rows you didn't pick fold away.
  const life = usePresence(asking, MOTION.fold);
  const answer = (answers?: Record<string, string>) => {
    setBusy(true);
    if (it.questions.length === 1) setPressed(answers ? Object.values(answers)[0] : "");
    void rpc("question.answer", { threadId, itemId: it.id, ...(answers ? { answers } : {}) })
      .catch((e: unknown) => (setPressed(null), fail(e)))
      .finally(() => setBusy(false));
  };
  const skip = life.mounted && (
    <button type="button" className="lc-bk-skip l-focus" data-gone={!asking || undefined} disabled={busy || !asking} onClick={() => answer()}>
      Skip
    </button>
  );
  if (rows.length > 1)
    return (
      <section className="lc-bk lc-bk-two" data-now={asking || undefined} aria-label={rows.map((r) => r.question).join(" ")}>
        {rows.map((r) => (
          <div key={r.question} className="lc-bk-two-q" role="group" aria-label={r.question}>
            <p>{r.question}</p>
            <Pills asking={asking}>
              {r.options.map((o) => {
                const on = asking ? picked[r.question] === o.label : true;
                return (
                  <button
                    key={o.label}
                    type="button"
                    className="lc-bk-pill l-focus"
                    data-pill={o.label}
                    aria-pressed={on}
                    disabled={busy || !asking}
                    onClick={() => {
                      const next = { ...picked, [r.question]: o.label };
                      setPicked(next);
                      if (rows.every((x) => next[x.question])) answer(next);
                    }}
                  >
                    {o.label}
                    {on && <I.check size={12} />}
                  </button>
                );
              })}
              {asking && <OwnPill busy={busy} said={r.options.some((o) => o.label === picked[r.question]) ? undefined : picked[r.question]} onSay={(text) => {
                const next = { ...picked, [r.question]: text };
                setPicked(next);
                if (rows.every((x) => next[x.question])) answer(next);
              }} />}
              {r.said && <span className="lc-bk-said" data-pill={r.said}>{r.said}</span>}
            </Pills>
          </div>
        ))}
        {skip}
      </section>
    );
  const [q] = rows;
  // All its answers while the others leave, not only the one it keeps.
  const all = life.mounted ? it.questions[0].options.map((o, i) => ({ label: o.label, letter: letterOf(i), note: o.description })) : [];
  return (
    <section className="lc-bk lc-bk-q" data-letters="" data-now={asking || undefined} data-answered={(life.mounted && pressed !== null) || undefined} aria-label={q.question} onKeyDown={asking ? byLetter : undefined}>
      <p className="lc-bk-ask">{q.question}</p>
      {life.mounted
        ? all.map((o) => (
            <Answer key={o.label} stays={asking || q.options.some((x) => x.label === o.label)}>
              <button type="button" className="lc-bk-opt l-focus" data-letter={o.letter} data-picked={pressed !== o.label ? undefined : asking ? "" : "kept"} disabled={busy || !asking} title={o.note} onClick={() => answer({ [q.question]: o.label })}>
                <span className="lc-bk-ltr" aria-hidden>
                  {o.letter}
                </span>
                <span className="lc-bk-ol">{o.label}</span>
              </button>
            </Answer>
          ))
        : q.options.map((o) => (
            <p key={o.label} className="lc-bk-opt">
              <span className="lc-bk-ltr" aria-hidden>
                {o.letter}
              </span>
              <span className="lc-bk-ol">
                <span className="l-sr-only">You picked </span>
                {o.label}
              </span>
            </p>
          ))}
      {life.mounted && (
        <Answer stays={asking}>
          <OwnAnswer letter={letterOf(all.length)} question={q.question} busy={busy || !asking} picked={asking && pressed !== null && pressed !== "" && !all.some((o) => o.label === pressed)} onSay={(text) => answer({ [q.question]: text })} />
        </Answer>
      )}
      {it.state === "skipped" && <p className="lc-bk-n">Skipped</p>}
      {skip}
    </section>
  );
}

/** One question's pills. Answered, the ones you didn't pick fade where they were and yours go to the front of the row. */
function Pills({ asking, children }: { asking: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // Looked at each time they are drawn: a pick widens its pill, and they set off from where they stood last.
  useGlide(() => box.current, () => ({ pick: "[data-pill]", key: (e) => e.dataset.pill, still: asking, came: false, went: { most: 8 } }), [asking, children]);
  return (
    <div ref={box} className="lc-bk-pills">
      {children}
    </div>
  );
}

/** Your own answer, the last row of a question: a line to type in with the next letter, sent by Enter or the arrow that comes with your words. */
function OwnAnswer({ letter, question, busy, picked, onSay }: { letter: string; question: string; busy: boolean; /** It was sent, and the engine has it soon. */ picked: boolean; onSay: (text: string) => void }) {
  const [text, setText] = useState("");
  const say = () => text.trim() && !busy && onSay(text.trim());
  return (
    <label className="lc-bk-opt lc-bk-own" data-picked={picked || undefined}>
      <span className="lc-bk-ltr" aria-hidden>
        {letter}
      </span>
      <input
        className="lc-bk-own-in"
        data-letter={letter}
        value={text}
        maxLength={500}
        disabled={busy}
        placeholder="Type your own answer"
        aria-label={`Your own answer to: ${question}`}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // The Enter that confirms an IME composition is not the end of the answer.
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === "Enter") (e.preventDefault(), say());
          else if (e.key === "Escape" && text) (e.preventDefault(), e.stopPropagation(), setText(""));
        }}
      />
      {text.trim() && (
        <button type="button" className="lc-bk-own-go l-focus" aria-label="Send your answer" disabled={busy} onClick={(e) => (e.preventDefault(), say())}>
          <I.up size={16} />
        </button>
      )}
    </label>
  );
}
/** The same beside pills: "Your own" becomes a small field, and what you typed stands as the picked pill. */
function OwnPill({ said, busy, onSay }: { said?: string; busy: boolean; onSay: (text: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  if (text === null)
    return (
      <button type="button" className="lc-bk-pill l-focus" data-pill={said ?? "own"} aria-pressed={said !== undefined} disabled={busy} title="Type your own answer" onClick={() => setText(said ?? "")}>
        {said ?? "Your own"}
        {said !== undefined && <I.check size={12} />}
      </button>
    );
  const done = () => (text.trim() && onSay(text.trim()), setText(null));
  return (
    <input
      className="lc-bk-pill lc-bk-pill-in"
      data-pill="own"
      autoFocus
      value={text}
      maxLength={500}
      disabled={busy}
      placeholder="Your own answer"
      aria-label="Your own answer"
      onChange={(e) => setText(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") (e.preventDefault(), e.currentTarget.blur());
        else if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), setText(null));
      }}
    />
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

/* ---------- The bots your main bot suggests ---------- */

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
    const made = (it.made ?? []).map((id) => botById(bots, id)).filter((b): b is Bot => Boolean(b));
    return (
      <p className="lc-bk-line" data-came={asked || undefined}>
        <span>Made</span>
        {made.map((b) =>
          b.retired ? (
            <span key={b.id}>{b.name}</span>
          ) : (
            <button key={b.id} type="button" className="lc-bk-who l-focus" aria-label={`Open ${b.name}'s chat`} onClick={() => open(b.threadId)}>
              <BotFace face={b.face} who={b.id} size={16} />
              {b.name}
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
              <p className="lc-bk-n">
                {BOT_LIMITS[d.limit].name}
                {strongerThan({ agent: pick.agent }, { agent: bot.agent }, providers) ? `. A stronger model than ${bot.name}’s` : ""}
              </p>
            </div>
          </div>
        );
      })}
      <p className="lc-bk-s">Nothing is made until you press Make, and none of them starts anything by itself.</p>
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
