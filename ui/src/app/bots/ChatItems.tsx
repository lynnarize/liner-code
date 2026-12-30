/*
  What a bot's chat draws its own way, in the timeline's place (Timeline's `draw`): your messages as bubbles in the bot's tint,
  a day line between days, the work it started as a row that opens its session, what came back from that work as a card that
  says it isn't from you, and the changes it made to its own job, its memory or its answers for customers, each with Undo. The bot's own words are the
  timeline's answers, drawn as grey bubbles by bots.css.
  A group chat (GroupChat.tsx) draws its work and what came back with these too: each with the face of the bot that does it,
  the helper's with its tool's logo in its maker's colours (it has no face), and its work's words as groups.ts says them.
  Bots waking by themselves (step 4) add a routine the bot offers, with Add routine and Not now, a wait it set with the command that ends
  it, and a small label over each turn it woke for.
*/
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { StreamedMarkdown } from "@liner/pro/ai-kit/streamed";
import type { Bot, Item } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { useFreshPress } from "../fresh-press";
import { rpc, threadOf, useEngine } from "../engine";
import { shownWords } from "../chat-cards.ts";
import { I, StateMark } from "../icons";
import { CopyIcon, Lines } from "../ui";
import { Attachments } from "../Timeline";
import { BotFace } from "./Face";
import { Cut } from "./Cut";
import { FoldsAway, useGrow } from "./leaving";
import { botById, copyNote, taskMark, taskWords } from "./words";
import { againOn, groupTaskWords } from "./groups";
import { clockOf, commandLine, offerLines, routineIcon, waitWords, whenWords, type WakeLabel as WakeLabelOf } from "./wake-words";
import { onWords, serverName } from "./server-words";
import { appZone } from "./zone";
import { PushedLine } from "./BotWork";
import { FactsLine } from "./Safety";
import { testWords } from "./safety-words";
import { Message, Quoted } from "./MessageActions";
import "./settings/settings.css";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
const open = (id: string) => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id } }));

/** A day line, between messages of different days. */
export const DayLine = ({ words }: { words: string }) => (
  <p className="lc-bc-day" role="separator">
    {words}
  </p>
);

/** Your message, at the right in the bot's tint. Liner Code's own wake words are never shown, nor a brief another bot sent. */
export function YouBubble({ it, answer }: { it: Extract<Item, { kind: "user" }>; /** Your answer to its question, said alone: never the question over it. */ answer?: string }) {
  const typed = it.files?.length ? it.text.replace(/\n*I attached: [^\n]*$/, "") : it.text;
  const words = answer ?? (it.shown ? shownWords(it) : typed);
  return (
    <Message it={it} className="lc-bc-you" words={words}>
      {it.reply && <Quoted reply={it.reply} />}
      {it.files && it.files.length > 0 && <Attachments files={it.files} />}
      {words.trim() && <p className="lc-bc-yb">{words}</p>}
    </Message>
  );
}

/**
  A piece of work the bot started, or that waits in line: its mark, the bot's face, its title, how it stands, opening its session.
  In a group chat (`group`) a piece shows the face of the bot that does it (`bot` is the lead's, for a piece with no bot left),
  the helper's work the helper's logo (`helper`), and its words are the group's; Stop all work in the group's menu stops its
  work, so the only button of its own there is Try again on a failure (groups.ts againOn), as the plan card shows only the
  newest plan and the lead usually makes a new one right after a failure.
*/
export function WorkRow({ it, bot, group, helper }: { it: Extract<Item, { kind: "work" }>; bot: Bot | undefined; group?: boolean; /** The helper's logo, for its work. */ helper?: ReactNode }) {
  const task = useEngine((s) => s.botTasks.find((t) => t.id === it.taskId));
  const thread = useEngine((s) => (task?.threadId ? threadOf(s, task.threadId) : undefined));
  const project = useEngine((s) => s.projects.find((p) => p.id === it.projectId)?.name);
  const doer = useEngine((s) => (group && task && !task.helper ? botById(s.bots, task.botId) : undefined)) ?? bot;
  const owner = useEngine((s) => (group && task?.groupId ? s.botGroups.find((g) => g.id === task.groupId) : undefined));
  const [taking, setTaking] = useState(false);
  // Its session stayed on the computer the bot moved from: said so, rather than a row that opens nothing.
  const words = task?.on && !thread ? onWords(task.on) : task ? (group ? groupTaskWords(task, thread, undefined, doer) : taskWords(task, thread)) : "Gone";
  const again = group ? againOn(task, owner) : undefined;
  const tryAgain = () => {
    if (!task || !owner || again?.off) return;
    setTaking(true);
    void rpc("botGroups.again", { id: owner.id, taskId: task.id })
      .catch(fail)
      .finally(() => setTaking(false));
  };
  const note = task && (task.state === "line" || task.state === "working") ? copyNote(task) : undefined;
  const body = (
    <>
      <StateMark state={task ? taskMark(task, thread) : "stopped"} size={14} />
      {task?.helper && helper ? <span className="lc-bc-wh">{helper}</span> : <BotFace face={doer?.face} size={20} />}
      <span className="lc-bc-wt">
        <span className="lc-bc-wn">{task?.title ?? it.title}</span>
        {project && <span className="lc-bc-wp">{project}</span>}
      </span>
      <span className="lc-bc-ws" title={words}>
        {words}
      </span>
      {thread && <I.chevR size={12} className="lc-bc-wc" />}
    </>
  );
  return (
    <div className="lc-ccard lc-bc-work">
      {thread ? (
        <button type="button" className="lc-bc-wrow l-focus" aria-label={`${task?.title ?? it.title}: ${words}. Open its session`} onClick={() => open(thread.id)}>
          {body}
        </button>
      ) : (
        <div className="lc-bc-wrow">{body}</div>
      )}
      {task?.pushed && <PushedLine task={task} />}
      {(note || (task?.state === "line" && !group) || again) && (
        <div className="lc-bc-wfoot">
          {note && <span className="lc-bc-wnote">{note}</span>}
          <span className="lc-grow" />
          {again && (
            <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={taking} aria-disabled={again.off ? true : undefined} title={again.off} onClick={tryAgain}>
              Try again
            </button>
          )}
          {task?.state === "line" && !group && (
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={taking} onClick={() => (setTaking(true), void rpc("bots.stopTask", { taskId: task.id }).catch(fail).finally(() => setTaking(false)))}>
              Take it out
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const RESULT_WORDS: Record<Extract<Item, { kind: "result" }>["state"], string> = { done: "Done", failed: "Failed", stopped: "Stopped", gone: "Its session was deleted" };
/** How tall what came back shows before Show all: about eight lines. */
const CUT_PX = 184;

/**
  What came back from the work, put in the chat once: its head says it came from the work, never a message of yours. In a group
  chat (`who`) it says whose work it was, the face and name of the bot that did it or the helper's logo and "Helper".
*/
export function ResultCard({ it, who, bot }: { it: Extract<Item, { kind: "result" }>; /** Whose chat it is in, for a second look at what Liner saw. */ bot?: Bot; who?: { mark: ReactNode; name: string } }) {
  const threadId = useEngine((s) => s.botTasks.find((t) => t.id === it.taskId)?.threadId);
  const there = useEngine((s) => Boolean(threadId && threadOf(s, threadId)));
  const [all, setAll] = useState(false);
  // Cut by height with a fade, never through the words: Show all appears only when the words run past the cut.
  const body = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => setLong(el.scrollHeight > CUT_PX + 2);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [it.text]);
  useGrow(() => body.current, String(all));
  return (
    <section className="lc-ccard lc-bc-res" aria-label={`${who ? `From ${who.name}'s work` : "From the work"}: ${it.title}`} data-state={it.state}>
      <div className="lc-bc-rh">
        {who ? <span className="lc-bc-rw">{who.mark}</span> : <I.carry size={14} className="lc-ccard-ic" />}
        <span className="lc-bc-rk">{who ? who.name : "From the work"}</span>
        <span className="lc-bc-rsep" aria-hidden>
          ·
        </span>
        <b className="lc-bc-rt">{it.title}</b>
        <span className="lc-grow" />
        <span className="lc-bc-rs" data-state={it.state}>
          {RESULT_WORDS[it.state]}
        </span>
      </div>
      {it.text.trim() && (
        <div className="lc-bc-rb">
          <div ref={body} className="lc-bc-rx" data-cut={(long && !all) || undefined} style={{ "--lc-cut": `${CUT_PX}px` } as CSSProperties}>
            <StreamedMarkdown className="lc-md" text={it.text} streaming={false} animate={false} />
          </div>
          {long && (
            <button type="button" className="lc-bc-more l-focus" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? "Show less" : "Show all"}
            </button>
          )}
        </div>
      )}
      {it.facts && it.facts.length > 0 && <FactsLine facts={it.facts} threadId={threadId} bot={bot} item={it.id} />}
      {(it.files || there) && (
        <div className="lc-bc-rf">
          {it.files && it.files.count > 0 && (
            <span className="lc-bc-rfiles">
              <I.changes size={14} />
              {it.files.count} {it.files.count === 1 ? "file" : "files"}
              <Lines added={it.files.added} removed={it.files.removed} />
            </span>
          )}
          <span className="lc-grow" />
          {there && threadId && (
            <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" onClick={() => open(threadId)}>
              Open
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** The bot changed its own job, what it remembers or what it tells customers: the new words, and Undo; one undone says so. */
export function BotChange({ it, botId, newestJob }: { it: Extract<Item, { kind: "botchange" }>; botId: string; /** The chat's newest change to its job, worked out once by the chat, not by each row on every update. */ newestJob?: string }) {
  const bot = useEngine((s) => botById(s.bots, botId));
  const [busy, setBusy] = useState(false);
  // The job's Undo stands while the bot still has what it said before, and this is its newest change.
  const lastJob = newestJob;
  if (it.what === "name") return <p className="lc-bk-line">Renamed to {it.after}</p>;
  if (it.what === "answer") return <KeptAnswer it={it} bot={bot} />;
  const canUndo = !it.undone && Boolean(bot) && !bot?.retired && (it.what === "memory" || (Boolean(bot?.jobBefore !== undefined) && lastJob === it.id));
  const undo = () => {
    if (!bot) return;
    setBusy(true);
    const call = it.what === "job" ? rpc("bots.undoJob", { id: bot.id, item: it.id }) : rpc("bots.undoMemory", { id: bot.id, change: it.change });
    void call.catch(fail).finally(() => setBusy(false));
  };
  const head = it.what === "job" ? (it.before.trim() ? "Changed its job" : "Its job now") : it.op === "add" ? "Will remember" : "Forgot";
  const words = it.what === "job" ? it.after : it.text;
  return (
    <div className="lc-bc-chg" data-undone={it.undone || undefined}>
      <I.edit size={14} className="lc-bc-ci" />
      <p className="lc-bc-ct">
        <span className="lc-bc-ck">{head}:</span> {words}
      </p>
      {it.undone ? (
        <span className="lc-bc-cu">Undone</span>
      ) : (
        canUndo && (
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={busy} onClick={undo}>
            Undo
          </button>
        )
      )}
    </div>
  );
}

/** It kept what you told it as an answer for its customers, new or over an older one (`before`), which Undo brings back: the question, the words they will get, and Undo. */
function KeptAnswer({ it, bot }: { it: Extract<Item, { kind: "botchange"; what: "answer" }>; bot: Bot | undefined }) {
  const [busy, setBusy] = useState(false);
  const undo = () => {
    if (!bot) return;
    setBusy(true);
    void rpc("bots.undoAnswer", { id: bot.id, item: it.id }).catch(fail).finally(() => setBusy(false));
  };
  return (
    <div className="lc-sko-done lc-cu-line lc-cu-kept">
      {it.undone ? <I.undo size={14} /> : <I.check size={14} />}
      <p>
        {it.undone ? (it.before ? "Its answer is as it was" : "Taken out of its answers") : it.before ? "Changed its answer" : "Saved to its answers"}: {it.q}
        {!it.undone && <span className="lc-cu-ka">{it.a}</span>}
      </p>
      {!it.undone && bot && !bot.retired && !bot.lives && (
        <button type="button" className="lc-bs-ul lc-cu-ul l-focus" aria-label={`Undo: ${it.before ? "bring back its older answer to" : "take out its answer to"} “${it.q}”`} disabled={busy} onClick={undo}>
          Undo
        </button>
      )}
    </div>
  );
}

/** A question it asks, as its own bubble; once answered while no turn waited, your answer follows as yours (BotChat's draw). */
export function AskBubble({ it, echo }: { it: Extract<Item, { kind: "question" }>; /** Your answer, when no message of yours carries it already. */ echo?: string }) {
  const q = it.questions[0];
  return (
    <>
      <div className="lc-bc-say">
        <div className="lc-md lc-bc-b1">
          <p>{q.question}</p>
        </div>
      </div>
      {echo && (
        <div className="lc-bc-you">
          <p className="lc-bc-yb">{echo}</p>
        </div>
      )}
    </>
  );
}

/** Whether a question shows the chat's way: one question with one answer to pick. More, or several to pick, keep the app's card. */
export const plainAsk = (it: Item): it is Extract<Item, { kind: "question" }> => it.kind === "question" && it.questions.length === 1 && !it.questions[0].multiSelect;

/**
  The question it asks, docked over the box: the question, its answers as pills (one press answers), and a small Skip; the box
  under it says "Or say it your way", and what you send there answers it in your words (BotChat). Esc skips from the pills.
*/
export function ChatAsk({ threadId, it }: { threadId: string; it: Extract<Item, { kind: "question" }> }) {
  const q = it.questions[0];
  const [busy, setBusy] = useState(false);
  const answer = (answers?: Record<string, string>) => {
    setBusy(true);
    void rpc("question.answer", { threadId, itemId: it.id, ...(answers ? { answers } : {}) })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <section className="lc-bc-ask" aria-label={q.question} onKeyDown={(e) => e.key === "Escape" && !busy && (e.preventDefault(), answer())}>
      <div className="lc-bc-aq">
        <h3>{q.question}</h3>
        <button type="button" className="lc-bc-skip l-focus" disabled={busy} onClick={() => answer()}>
          Skip
        </button>
      </div>
      {q.options.length > 0 && (
        <div className="lc-bc-pills" role="group" aria-label="Answers">
          {q.options.map((o) => (
            <button key={o.label} type="button" className="lc-bc-pick l-focus" disabled={busy} title={o.description} onClick={() => answer({ [q.question]: o.label })}>
              {o.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/**
  A routine the bot offers (bot_routine), kept small: its title, when it runs, the first lines of what it does and, for a check, the
  exact command Liner will run, with Test. Nothing runs before Add routine. For a change to one it has, only what changes, beside
  what it was, struck out. Answered, one quiet line says how.
*/
export function RoutineOffer({ it, threadId, bot }: { it: Extract<Item, { kind: "routineoffer" }>; threadId: string; bot: Bot | undefined }) {
  const project = useEngine((s) => (it.draft.projectId ? s.projects.find((p) => p.id === it.draft.projectId)?.name : undefined));
  const runsOn = useEngine((s) => serverName(s));
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const card = useRef<HTMLElement>(null);
  const fresh = useFreshPress(it.id);
  // Answered while it shows, the line that says so comes in as the card goes.
  const [asked] = useState(it.state === "asking");
  const d = it.draft;
  const was = d.changes?.was;
  const projects = useEngine((s) => s.projects);
  const Icon = routineIcon(d.when) === "eye" ? I.eye : I.clock;
  const retimed = !was || JSON.stringify(was.when) !== JSON.stringify(d.when);
  const [test, setTest] = useState<{ busy?: boolean; said?: string }>({});
  useGrow(() => card.current, `${all} ${test.said ?? ""}`);
  const testNow = () => {
    if (d.when.kind !== "check" || !bot) return;
    const watch = d.when.once === true;
    setTest({ busy: true });
    void rpc("bots.testCheck", { botId: bot.id, command: d.when.command, ...(d.projectId ? { projectId: d.projectId } : {}) }).then(
      (said) => setTest({ said: testWords(said, bot.name, watch) }),
      (e: Error) => setTest({ said: e.message }),
    );
  };
  const answer = (yes: boolean) => {
    setBusy(true);
    // A daily time made from the offer is read at the person's own clock, wherever the bot lives.
    void rpc("bots.answerRoutine", { threadId, item: it.id, yes, zone: appZone() })
      .catch(fail)
      .finally(() => setBusy(false));
  };
  if (it.state !== "asking")
    return (
      <p className="lc-sko-done" data-came={asked || undefined}>
        <Icon size={14} />
        <span>
          {d.title}: {it.state === "added" ? (was ? "routine changed" : "routine added") : "you said no"}
        </span>
      </p>
    );
  return (
    <section ref={card} {...fresh} className="lc-ccard lc-sko lc-bc-offer" aria-label={was ? `${bot?.name ?? "It"} wants to change a routine: ${was.title}` : `${bot?.name ?? "It"} offers a routine: ${d.title}`}>
      <div className="lc-bc-ob">
        <Icon size={16} />
        <h3>
          {d.title}
          {was && was.title !== d.title && <Was>{was.title}</Was>}
        </h3>
        <p>
          {whenWords(d.when)}
          {was && retimed && <Was>{whenWords(was.when)}</Was>}
        </p>
        {offerLines(d, (id) => projects.find((p) => p.id === id)?.name).map((l) => (
          <p key={l}>{l}</p>
        ))}
      </div>
      {(!was || was.what !== d.what) && <Cut text={d.what} lines={2} tight all={all} onAll={setAll} />}
      {d.when.kind === "check" && retimed && (
        <p className="lc-bc-ocmd">
          <span>
            {runsOn ? `Runs on ${runsOn}` : "It runs"}
            {project ? ` in ${project}` : ""}, without a model:
          </span>
          <code className="lc-mono">{commandLine(d.when.command)}</code>
          {test.said && <span role="status">{test.said}</span>}
        </p>
      )}
      <div className="lc-sko-a">
        <button type="button" className="lc-btn l-focus" data-kind="ink" data-size="lg" disabled={busy} onClick={() => answer(true)}>
          {was ? "Change routine" : "Add routine"}
        </button>
        <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="lg" disabled={busy} onClick={() => answer(false)}>
          Not now
        </button>
        {d.when.kind === "check" && retimed && (
          <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="lg" disabled={busy || test.busy} onClick={testNow}>
            {test.busy ? "Checking…" : "Test"}
          </button>
        )}
      </div>
      <FoldsAway of={card} />
    </section>
  );
}

/** What a change takes the place of, struck out beside the new words, and said as such to a screen reader. */
const Was = ({ children }: { children: string }) => (
  <>
    {" "}
    <span className="l-sr-only">Was: </span>
    <s>{children}</s>
  </>
);

/** A wait the bot set (bot_wait): what it waits for, the command that ends it with Copy, how it stands now, and Drop while it waits. */
export function WaitRow({ it }: { it: Extract<Item, { kind: "botwait" }> }) {
  const wait = useEngine((s) => s.botWaits.find((w) => w.id === it.waitId));
  const runsOn = useEngine((s) => serverName(s));
  const [busy, setBusy] = useState(false);
  if (!wait) return <p className="lc-bc-wake">This wait is gone.</p>;
  const words = waitWords(wait);
  return (
    <section className="lc-ccard lc-bc-bw" aria-label={words.title} data-state={wait.state}>
      <div className="lc-bc-rh">
        <I.clock size={14} className="lc-ccard-ic" />
        <span className="lc-bc-rk">{words.title}</span>
        <span className="lc-grow" />
        <span className="lc-bc-rs">{words.state ?? words.until}</span>
      </div>
      <div className="lc-bc-wcmd">
        <code className="lc-mono">{wait.command}</code>
        <CopyIcon text={wait.command} label="Copy the command" title={`Copy it, to put after your command on ${runsOn ?? "this Mac"}`} />
      </div>
      {wait.state === "waiting" && (
        <div className="lc-bc-rf">
          <span>{runsOn ? `Its command runs on ${runsOn}.` : "Running it on this Mac wakes it once."}</span>
          <span className="lc-grow" />
          {/* On a server you can't run the command yourself from here: End it now ends the wait as the command would. */}
          {runsOn && (
            <button type="button" className="lc-btn l-focus" data-kind="plain" data-size="sm" disabled={busy} onClick={() => (setBusy(true), void rpc("bots.endWait", { id: wait.id }).catch(fail).finally(() => setBusy(false)))}>
              End it now
            </button>
          )}
          <button type="button" className="lc-btn l-focus" data-kind="ghost" data-size="sm" disabled={busy} onClick={() => (setBusy(true), void rpc("bots.dropWait", { id: wait.id }).catch(fail).finally(() => setBusy(false)))}>
            Drop
          </button>
        </div>
      )}
    </section>
  );
}

/** Over a turn the bot woke for by itself: the routine's title (or the wait's), and the time, so it never reads as an answer to you. */
export function WakeLabel({ label }: { label: WakeLabelOf }) {
  const routineId = useEngine((s) => label.routineId ?? s.wakeRuns.find((r) => r.id === label.runId)?.routineId);
  const routine = useEngine((s) => (routineId ? s.botRoutines.find((r) => r.id === routineId) : undefined));
  const wait = useEngine((s) => (label.waitId ? s.botWaits.find((w) => w.id === label.waitId) : undefined));
  const Icon = routine && routineIcon(routine.when) === "eye" ? I.eye : I.clock;
  const title = routine ? routine.title : wait ? `Wait: ${wait.for}` : label.waitId ? "A wait" : "A routine";
  return (
    <p className="lc-bc-wake">
      <Icon size={14} />
      <span className="lc-bc-wkt">{title}</span>
      <span>{clockOf(label.at)}</span>
    </p>
  );
}
